/**
 * World Service (`apps/server/src/db/worldStore.ts`): the one place where story NPCs and world events live and end.
 *
 * It runs inside every server process against the shared database instead of as a separate process: a turn is one
 * transaction holding the `world_state` row, so whichever process gets it is the storyteller for that turn, and
 * there is no extra service to keep alive. Detailed fights are played by a shard holding a lease on the event;
 * when the lease lapses the rules in `@shared/livingWorld` carry on from the last checkpoint.
 *
 * Lock order: world_state, world_events, npcs, factions, then character rows by id.
 */
import { randomUUID } from 'node:crypto';
import { isNightAt } from '@shared/dayCycle';
import { factionName, GANGS, gangById, TRAVELLERS, travellerById } from '@shared/livingWorld/cast';
import {
  advanceUnattended,
  CONVOY,
  sharesFor,
  startConvoy,
  headline,
  startRescue,
  winnerOf,
  type EventKind,
  type EventOutcome,
  type EventResult,
  type EventState,
} from '@shared/livingWorld/convoy';
import { chooseGang, chooseTraveller, gangStrengthAfter, type GangFacts, type NpcStatus, type PlayerStanding } from '@shared/livingWorld/eventDirector';
import { hashSeed } from '@shared/livingWorld/npcBrain';
import type { NpcSide } from '@shared/protocol';
import type { Db, Queryable } from './db.ts';
import type { GameStore } from './gameStore.ts';

export interface WorldEvent {
  readonly id: string;
  readonly kind: EventKind;
  readonly state: EventState;
  readonly ownerShard: string | null;
  readonly version: number;
  /** The owner's lease still runs. */
  readonly held: boolean;
}

export interface Reward {
  readonly characterId: string;
  readonly side: NpcSide;
  readonly exp: number;
  readonly reputation: ReadonlyArray<{ readonly faction: string; readonly change: number; readonly total: number }>;
}

export interface Resolution {
  /** False when the event had already ended or belongs to someone else by now. */
  readonly accepted: boolean;
  readonly outcome: EventOutcome;
  readonly text: string;
  readonly rewards: readonly Reward[];
}

export interface HistoryEntry {
  readonly at: string;
  readonly kind: string;
  readonly text: string;
}

export interface DirectorPace {
  /** Quiet time between the end of one event and the start of the next (world seconds). */
  readonly gapSeconds: number;
}

interface EventRow {
  id: string;
  kind: EventKind;
  state: EventState | string;
  owner_shard: string | null;
  version: string | number;
  held: boolean | null;
}

export const LEASE_SECONDS = 15;
/** How long a wounded traveller rests (world seconds). */
const RECOVERY_SECONDS = 3600;
const EVENT_COLUMNS = 'id, kind, state, owner_shard, version, (lease_until > now()) as held';

const toEvent = (r: EventRow): WorldEvent => ({
  id: r.id,
  kind: r.kind,
  state: typeof r.state === 'string' ? (JSON.parse(r.state) as EventState) : r.state,
  ownerShard: r.owner_shard,
  version: Number(r.version),
  held: r.held === true,
});

function epilogue(s: EventState, r: EventResult): string {
  const who = travellerById(s.travellerId)!;
  const gang = s.gangId ? gangById(s.gangId)!.name : '';
  switch (r.outcome) {
    case 'arrived':
      return `Đoàn xe của ${who.name} đã tới ${who.to} bình an.`;
    case 'saved':
      if (s.kind === 'rescue') return `${who.name} đã thoát khỏi tay ${gang}.`;
      return r.costly ? `${gang} bị đánh lui, nhưng đoàn xe của ${who.name} thiệt hại nặng.` : `${gang} bị đánh tan, ${who.name} bình an vô sự.`;
    case 'captured':
      return `${who.name} đã bị ${gang} bắt đi.`;
    case 'killed':
      return `${who.name} đã bị sát hại.`;
  }
}

export class WorldStore {
  constructor(
    private readonly db: Db,
    private readonly store: GameStore,
  ) {}

  /** Adds cast members the database does not know yet; what happened to the others is kept. */
  async seed(): Promise<void> {
    await this.db.tx(async (q) => {
      for (const id of [...new Set(TRAVELLERS.map((t) => t.nation)), ...GANGS.map((g) => g.id)]) {
        await q.query('insert into factions (id) values ($1) on conflict do nothing', [id]);
      }
      for (const t of TRAVELLERS) {
        await q.query('insert into npcs (id, name, faction_id) values ($1, $2, $3) on conflict do nothing', [t.id, t.name, t.nation]);
      }
    });
  }

  async activeEvents(): Promise<WorldEvent[]> {
    return (await this.db.query<EventRow>(`select ${EVENT_COLUMNS} from world_events where status = 'active' order by started_at`)).rows.map(toEvent);
  }

  /** The closing lines of events that have ended. */
  async epilogues(eventIds: readonly string[]): Promise<Array<{ eventId: string; text: string }>> {
    const r = await this.db.query<{ subject_id: string; text: string }>(
      `select subject_id, data ->> 'text' as text from event_log where kind = 'world_event_resolved' and subject_id = any($1::text[])`,
      [eventIds],
    );
    return r.rows.map((row) => ({ eventId: row.subject_id, text: row.text }));
  }

  async history(limit: number): Promise<HistoryEntry[]> {
    const r = await this.db.query<{ occurred_at: Date | string; kind: string; text: string }>(
      `select occurred_at, kind, data ->> 'text' as text from event_log
       where kind in ('world_event_started', 'world_event_resolved') order by occurred_at desc, id desc limit $1`,
      [limit],
    );
    return r.rows.map((row) => ({ at: new Date(row.occurred_at).toISOString(), kind: row.kind, text: row.text }));
  }

  // ------------------------------------------------------------------------- the storyteller's turn

  /** Moves the world on. Returns false when another process is having this turn. */
  async turn(now: number, pace: DirectorPace): Promise<boolean> {
    return this.db.tx(async (q) => {
      const mine = await q.query<{ next_event_at: number; turn: string | number }>('select next_event_at, turn from world_state where id = 1 for update skip locked');
      if (mine.rows.length === 0) return false;
      const { next_event_at: nextAt, turn } = mine.rows[0];
      await q.query('update world_state set turn = turn + 1 where id = 1');
      await q.query(`update npcs set status = 'alive', recovers_at = null, updated_at = now() where status = 'wounded' and recovers_at <= $1`, [now]);

      const active = (await q.query<EventRow>(`select ${EVENT_COLUMNS} from world_events where status = 'active' order by id for update`)).rows.map(toEvent);
      for (const e of active) {
        if (e.held) continue;
        const { state } = e;
        const before = JSON.stringify(state);
        const result = advanceUnattended(state, now, state.gangId ? gangById(state.gangId)!.personality : null, travellerById(state.travellerId)!.personality);
        if (result) {
          await this.end(q, e, state, result, null, now, pace);
        } else if (e.ownerShard !== null || JSON.stringify(state) !== before) {
          // An owner whose lease lapsed is locked out by the version from here on.
          await q.query('update world_events set state = $2, owner_shard = null, lease_until = null, version = version + 1 where id = $1', [e.id, JSON.stringify(state)]);
        }
      }
      // Only after a turn without any event: an ending has just pushed `next_event_at` back or led to a rescue.
      if (active.length === 0 && now >= nextAt) await this.beginNext(q, now, hashSeed('turn', Number(turn)), pace);
      return true;
    });
  }

  private async gangs(q: Queryable): Promise<GangFacts[]> {
    const r = await q.query<{ id: string; strength: number }>('select id, strength from factions order by id for update');
    return GANGS.map((who) => ({ who, strength: r.rows.find((f) => f.id === who.id)?.strength ?? 1 }));
  }

  private async beginNext(q: Queryable, now: number, seed: number, pace: DirectorPace): Promise<void> {
    // Try again later even when nobody travels, instead of on every turn.
    await q.query('update world_state set next_event_at = $1 where id = 1', [now + pace.gapSeconds]);
    const npcs = await q.query<{ id: string; status: NpcStatus; last_trip_at: number }>('select id, status, last_trip_at from npcs order by id for update');
    const facts = npcs.rows.flatMap((r) => {
      const who = travellerById(r.id);
      return who ? [{ who, status: r.status, lastTripAt: r.last_trip_at }] : [];
    });
    const trip = chooseTraveller(facts, now, seed);
    if (!trip) return;
    const { gang, decision } = chooseGang(await this.gangs(q), trip.facts.who, isNightAt(now), hashSeed(seed, 'gang'));
    const id = randomUUID();
    const state = startConvoy(id, trip.facts.who, gang?.who ?? null, gang?.strength ?? 1, seed, now);
    // The gang's plans go to the log for debugging, never into the public text.
    await this.insert(q, id, state, now, {
      traveller: trip.decision,
      gang: decision,
    });
  }

  /** Puts an event into the world. Also the entry point for scripted ones. */
  async insert(q: Queryable, id: string, state: EventState, now: number, why: Record<string, unknown>): Promise<void> {
    await q.query('insert into world_events (id, kind, state) values ($1, $2, $3)', [id, state.kind, JSON.stringify(state)]);
    await q.query('update npcs set event_id = $2, last_trip_at = $3, updated_at = now() where id = $1', [state.travellerId, id, now]);
    await this.store.log({ kind: 'world_event_started', worldTime: now, subjectId: id, data: { text: headline(state), why } }, q);
  }

  async start(state: (id: string) => EventState, now: number): Promise<string> {
    const id = randomUUID();
    await this.db.tx((q) => this.insert(q, id, state(id), now, { scripted: true }));
    return id;
  }

  // ------------------------------------------------------------------------- shards taking part

  /** Leases an event to a shard for detailed play; null when another one holds it or it is over. */
  async claim(eventId: string, shardId: string): Promise<WorldEvent | null> {
    const r = await this.db.query<EventRow>(
      `update world_events set owner_shard = $2, version = version + 1, lease_until = now() + make_interval(secs => $3)
       where id = $1 and status = 'active' and (owner_shard is null or owner_shard = $2 or lease_until <= now())
       returning ${EVENT_COLUMNS}`,
      [eventId, shardId, LEASE_SECONDS],
    );
    return r.rows[0] ? toEvent(r.rows[0]) : null;
  }

  /** Stores progress and extends the lease. False: the event belongs to someone else now. */
  async checkpoint(eventId: string, shardId: string, version: number, state: EventState): Promise<boolean> {
    const r = await this.db.query(
      `update world_events set state = $4, lease_until = now() + make_interval(secs => $5)
       where id = $1 and status = 'active' and owner_shard = $2 and version = $3 returning id`,
      [eventId, shardId, version, JSON.stringify(state), LEASE_SECONDS],
    );
    return r.rows.length > 0;
  }

  /** Gives the event back to the unattended rules. */
  async release(eventId: string, shardId: string, version: number, state: EventState): Promise<void> {
    await this.db.query(
      `update world_events set state = $4, owner_shard = null, lease_until = null, version = version + 1
       where id = $1 and status = 'active' and owner_shard = $2 and version = $3`,
      [eventId, shardId, version, JSON.stringify(state)],
    );
  }

  /**
   * A shard reports how an event ended. The same `reportId` always gets the same answer and changes nothing more;
   * a report from a shard that lost the event is refused.
   */
  async report(reportId: string, eventId: string, shardId: string, version: number, state: EventState, result: EventResult, now: number, pace: DirectorPace): Promise<Resolution> {
    return this.db.tx(async (q) => {
      const row = (await q.query<EventRow & { status: string; outcome: EventOutcome | null }>(`select ${EVENT_COLUMNS}, status, outcome from world_events where id = $1 for update`, [eventId])).rows[0];
      // Looked up after taking the event's lock, so a duplicate sent at the same moment sees the first one's row.
      const known = await q.query<{ result: Resolution | string }>('select result from event_reports where report_id = $1', [reportId]);
      if (known.rows[0]) {
        const stored = known.rows[0].result;
        return typeof stored === 'string' ? (JSON.parse(stored) as Resolution) : stored;
      }
      const event = row ? toEvent(row) : null;
      let answer: Resolution = { accepted: false, outcome: row?.outcome ?? result.outcome, text: '', rewards: [] };
      if (!event) return answer;
      if (row.status === 'active' && event.ownerShard === shardId && event.version === version) {
        answer = await this.end(q, event, state, result, shardId, now, pace);
      }
      await q.query('insert into event_reports (report_id, event_id, shard, accepted, result) values ($1, $2, $3, $4, $5)', [reportId, eventId, shardId, answer.accepted, JSON.stringify(answer)]);
      return answer;
    });
  }

  // ------------------------------------------------------------------------- endings

  /** Writes an outcome and everything that follows from it. The caller holds the event's row. */
  private async end(q: Queryable, e: WorldEvent, state: EventState, r: EventResult, shard: string | null, now: number, pace: DirectorPace): Promise<Resolution> {
    const who = travellerById(state.travellerId)!;
    const text = epilogue(state, r);
    await q.query(
      `update world_events set status = 'resolved', outcome = $2, state = $3, resolved_at = now(), owner_shard = null, lease_until = null, version = version + 1 where id = $1`,
      [e.id, r.outcome, JSON.stringify(state)],
    );

    const status: NpcStatus = r.outcome === 'killed' ? 'dead' : r.outcome === 'captured' ? 'captive' : r.costly ? 'wounded' : 'alive';
    await q.query('update npcs set status = $2, recovers_at = $3, event_id = null, updated_at = now() where id = $1', [who.id, status, status === 'wounded' ? now + RECOVERY_SECONDS : null]);

    const winner = winnerOf(r.outcome);
    if (state.gangId && winner) {
      const cur = await q.query<{ strength: number }>('select strength from factions where id = $1 for update', [state.gangId]);
      await q.query('update factions set strength = $2 where id = $1', [state.gangId, gangStrengthAfter(cur.rows[0].strength, winner === 'gang')]);
    }
    const rewards = winner ? await this.reward(q, e.id, state, r, winner) : [];
    await this.store.log(
      { kind: 'world_event_resolved', shard: shard ?? undefined, worldTime: now, subjectId: e.id, data: { text, outcome: r.outcome, costly: r.costly, killer: r.killer, reason: r.reason, rewards } },
      q,
    );

    await q.query('update world_state set next_event_at = greatest(next_event_at, $1) where id = 1', [now + pace.gapSeconds]);
    if (r.outcome === 'captured') {
      const gang = gangById(state.gangId!)!;
      const id = randomUUID();
      const strength = (await q.query<{ strength: number }>('select strength from factions where id = $1', [gang.id])).rows[0].strength;
      await this.insert(q, id, startRescue(id, who, gang, strength, state.ambushAt, hashSeed(state.seed, 'rescue'), now), now, { after: e.id });
    }
    return { accepted: true, outcome: r.outcome, text, rewards };
  }

  private async reward(q: Queryable, eventId: string, state: EventState, r: EventResult, winner: NpcSide): Promise<Reward[]> {
    const nation = travellerById(state.travellerId)!.nation;
    const changes = new Map<string, { side: NpcSide; exp: number; rep: Array<[faction: string, change: number]>; flag: string }>();
    for (const s of sharesFor(state.contributions, winner)) {
      const rep = Math.max(1, Math.round(CONVOY.reputationPool * s.fraction));
      changes.set(s.characterId, {
        side: winner,
        exp: Math.max(1, Math.round(CONVOY.expPool * s.fraction)),
        rep: winner === 'convoy' ? [[nation, rep], [state.gangId!, -Math.ceil(rep / 2)]] : [[state.gangId!, rep], [nation, -rep]],
        flag: `${winner === 'convoy' ? 'saved' : 'harmed'}:${state.travellerId}`,
      });
    }
    // Attacking the convoy is remembered even when the attack failed.
    for (const s of sharesFor(state.contributions, winner === 'convoy' ? 'gang' : 'convoy')) {
      if (s.side === 'gang') changes.set(s.characterId, { side: 'gang', exp: 0, rep: [[nation, -Math.ceil(20 * s.fraction)]], flag: `harmed:${state.travellerId}` });
    }
    if (r.killer) {
      const c = changes.get(r.killer) ?? { side: 'gang' as const, exp: 0, rep: [], flag: `harmed:${state.travellerId}` };
      changes.set(r.killer, { ...c, rep: [...c.rep, [nation, -100]] });
    }

    const out: Reward[] = [];
    // By id: two events ending at once must lock the same characters in the same order.
    for (const characterId of [...changes.keys()].sort()) {
      const c = changes.get(characterId)!;
      const byFaction = new Map<string, number>();
      for (const [faction, change] of c.rep) byFaction.set(faction, (byFaction.get(faction) ?? 0) + change);
      const reputation: Array<{ faction: string; change: number; total: number }> = [];
      for (const [faction, change] of byFaction) {
        const row = await q.query<{ score: number }>(
          `insert into character_reputation (character_id, faction_id, score) values ($1, $2, $3)
           on conflict (character_id, faction_id) do update set score = character_reputation.score + excluded.score returning score`,
          [characterId, faction, change],
        );
        reputation.push({ faction: factionName(faction), change, total: row.rows[0].score });
      }
      await q.query(
        'insert into character_flags (character_id, flag, data) values ($1, $2, $3) on conflict (character_id, flag) do update set data = excluded.data, set_at = now()',
        [characterId, c.flag, JSON.stringify({ eventId })],
      );
      out.push({ characterId, side: c.side, exp: c.exp, reputation });
    }
    return out;
  }

  /** Keeps why an NPC answered a player the way it did. */
  async logDecision(d: { shard: string; characterId: string | null; eventId: string; worldTime: number; data: Record<string, unknown> }): Promise<void> {
    await this.store.log({ kind: 'npc_decision', shard: d.shard, worldTime: d.worldTime, characterId: d.characterId, subjectId: d.eventId, data: d.data });
  }

  /** What an NPC's side knows about a character. */
  async standing(characterId: string, travellerId: string, faction: string): Promise<PlayerStanding> {
    const rep = await this.db.query<{ score: number }>('select score from character_reputation where character_id = $1 and faction_id = $2', [characterId, faction]);
    const flags = await this.db.query<{ flag: string }>('select flag from character_flags where character_id = $1 and flag = any($2::text[])', [characterId, [`saved:${travellerId}`, `harmed:${travellerId}`]]);
    const has = (f: string) => flags.rows.some((r) => r.flag === `${f}:${travellerId}`);
    return { reputation: rep.rows[0]?.score ?? 0, saved: has('saved'), wronged: has('harmed') };
  }
}
