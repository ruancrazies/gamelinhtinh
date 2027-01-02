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
import { factionName, GANGS, gangById, TRAVELLERS, travellerById, type Traveller } from '@shared/livingWorld/cast';
import {
  advanceUnattended,
  CONVOY,
  roadName,
  sharesFor,
  startConvoy,
  headline,
  keptPromise,
  startCamp,
  startRescue,
  winnerOf,
  type EventKind,
  type EventOutcome,
  type EventResult,
  type EventState,
} from '@shared/livingWorld/convoy';
import { chooseCamp, chooseGang, chooseTraveller, gangRecovery, gangStrengthAfter, type GangFacts, type NpcStatus, type PlayerStanding } from '@shared/livingWorld/eventDirector';
import { arrival, comeForward, predecessorOf, type LineNews, type Vacancy } from '@shared/livingWorld/succession';
import { extraGuards, rememberRoads, ROAD_MEMORY_HOURS, type RoadMemory } from '@shared/livingWorld/memory';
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
  const gang = s.gangId ? gangById(s.gangId)!.name : '';
  if (!s.travellerId) return r.outcome === 'saved' ? `Trại của ${gang} đã bị dẹp, đường ${roadName(s.road)} yên hơn rồi.` : `${gang} đã nhổ trại, đem theo cả đống của cướp được.`;
  const who = travellerById(s.travellerId)!;
  switch (r.outcome) {
    case 'arrived':
      return `Đoàn xe của ${who.name} đã tới ${who.to} bình an.`;
    case 'saved':
      if (s.kind === 'rescue') return `${who.name} đã thoát khỏi tay ${gang}.`;
      return r.costly ? `${gang} bị đánh lui, nhưng đoàn xe của ${who.name} thiệt hại nặng.` : `${gang} bị đánh tan, ${who.name} bình an vô sự.`;
    case 'captured':
      return `${who.name} đã bị ${gang} bắt đi.`;
    case 'killed':
    case 'left':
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
       where kind in ('world_event_started', 'world_event_resolved', 'npc_succeeded') order by occurred_at desc, id desc limit $1`,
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
      await this.succession(q, now);

      const active = (await q.query<EventRow>(`select ${EVENT_COLUMNS} from world_events where status = 'active' order by id for update`)).rows.map(toEvent);
      for (const e of active) {
        if (e.held) continue;
        const { state } = e;
        const before = JSON.stringify(state);
        const result = advanceUnattended(state, now, state.gangId ? gangById(state.gangId)!.personality : null, state.travellerId ? travellerById(state.travellerId)!.personality : null);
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

  // ------------------------------------------------------------------------- succession

  /** Whoever holds each part now, or held it last. */
  async lines(q: Queryable = this.db): Promise<LineNews[]> {
    const r = await q.query<{ id: string; status: NpcStatus; hours: string | number | null }>(
      `select id, status, extract(epoch from now() - case when status = 'dead' then coalesce(died_at, updated_at) else arrived_at end) / 3600 as hours from npcs order by id`,
    );
    const latest = new Map<string, LineNews>();
    for (const row of r.rows) {
      const who = travellerById(row.id);
      if (!who || who.generation < (latest.get(who.line)?.who.generation ?? 0)) continue;
      latest.set(who.line, { who, dead: row.status === 'dead', hours: row.hours === null ? null : Number(row.hours) });
    }
    return [...latest.values()];
  }

  /** Lets others take over from the dead when their time has come. */
  private async succession(q: Queryable, now: number): Promise<void> {
    const lines = await this.lines(q);
    const dead = lines.filter((l) => l.dead);
    if (dead.length === 0) return;
    const roads = await this.roads(q);
    const vacancies: Vacancy[] = [];
    for (const { who, hours } of dead) {
      const cleared = await q.query(
        `select 1 from world_events where status = 'resolved' and kind = 'camp' and outcome = 'saved' and state ->> 'road' = $1 and resolved_at > now() - make_interval(secs => $2) limit 1`,
        [who.road, Math.round(hours! * 3600)],
      );
      vacancies.push({ after: who, hours: hours!, cleared: cleared.rows.length > 0, danger: roads.find((r) => r.road === who.road)?.danger ?? 0 });
    }
    for (const { who, after, because } of comeForward(vacancies, dead.length < lines.length)) {
      await q.query('insert into npcs (id, name, faction_id, arrived_at) values ($1, $2, $3, now()) on conflict do nothing', [who.id, who.name, who.nation]);
      await this.store.log({ kind: 'npc_succeeded', worldTime: now, subjectId: who.id, data: { text: arrival(who, after), after: after.id, why: because } }, q);
    }
  }

  private async gangs(q: Queryable): Promise<GangFacts[]> {
    const r = await q.query<{ id: string; strength: number }>('select id, strength from factions order by id for update');
    return GANGS.map((who) => ({ who, strength: r.rows.find((f) => f.id === who.id)?.strength ?? 1 }));
  }

  // ------------------------------------------------------------------------- memory

  /** What the roads are like by now, from how recent events ended. */
  async roads(q: Queryable = this.db): Promise<RoadMemory[]> {
    const r = await q.query<{ kind: EventKind; state: EventState | string; outcome: EventOutcome; hours: string | number }>(
      `select kind, state, outcome, extract(epoch from now() - resolved_at) / 3600 as hours from world_events
       where status = 'resolved' and resolved_at > now() - make_interval(hours => $1)`,
      [ROAD_MEMORY_HOURS],
    );
    return rememberRoads(
      r.rows.map(({ kind, state, outcome, hours }) => {
        const s = typeof state === 'string' ? (JSON.parse(state) as EventState) : state;
        const guards = s.members.filter((m) => m.role === 'guard');
        const costly = guards.filter((m) => m.hp > 0).length * 2 < guards.length;
        return { kind, road: s.road, gangId: s.gangId, travellerId: s.travellerId, outcome, costly, at: s.ambushAt, hoursAgo: Number(hours) };
      }),
    );
  }

  /** Someone tracked a gang to its hideout. Null when it is gone by now: dealt with, or busy with a captive. */
  async exposeCamp(found: { gangId: string; road: string; at: number }, spot: { x: number; z: number }, now: number): Promise<string | null> {
    return this.db.tx(async (q) => {
      // Two players may find it at the same moment.
      await q.query('select 1 from world_state where id = 1 for update');
      const open = await q.query(`select 1 from world_events where status = 'active' and kind <> 'convoy' and state ->> 'gangId' = $1`, [found.gangId]);
      if (open.rows.length > 0 || (await this.roads(q)).find((r) => r.road === found.road)?.last?.gangId !== found.gangId) return null;
      const id = randomUUID();
      const gang = (await this.gangs(q)).find((g) => g.who.id === found.gangId)!;
      await this.insert(q, id, startCamp(id, found.road, gang.who, gang.strength, found.at, hashSeed(id), now, spot), now, { found: 'investigation' });
      return id;
    });
  }

  private async beginNext(q: Queryable, now: number, seed: number, pace: DirectorPace): Promise<void> {
    // Try again later even when nobody travels, instead of on every turn.
    await q.query('update world_state set next_event_at = $1 where id = 1', [now + pace.gapSeconds]);
    const npcs = await q.query<{ id: string; status: NpcStatus; last_trip_at: number }>('select id, status, last_trip_at from npcs order by id for update');
    const facts = npcs.rows.flatMap((r) => {
      const who = travellerById(r.id);
      return who ? [{ who, status: r.status, lastTripAt: r.last_trip_at }] : [];
    });
    const gangs = await this.gangs(q);
    for (const g of gangs) {
      const strength = gangRecovery(g.strength);
      if (strength !== g.strength) await q.query('update factions set strength = $2 where id = $1', [g.who.id, strength]);
    }
    const roads = await this.roads(q);
    const camp = chooseCamp(gangs, roads, seed);
    if (camp) {
      const id = randomUUID();
      await this.insert(q, id, startCamp(id, camp.road.road, camp.gang.who, camp.gang.strength, camp.road.last!.at, seed, now), now, { camp: camp.decision });
      return;
    }
    const danger = (road: string): number => roads.find((r) => r.road === road)?.danger ?? 0;
    const trip = chooseTraveller(facts, now, seed, danger);
    if (!trip) return;
    const { gang, decision } = chooseGang(gangs, trip.facts.who, isNightAt(now), hashSeed(seed, 'gang'));
    const id = randomUUID();
    const state = startConvoy(id, trip.facts.who, gang?.who ?? null, gang?.strength ?? 1, seed, now, CONVOY.guards + extraGuards(danger(trip.facts.who.road)));
    // The gang's plans go to the log for debugging, never into the public text.
    await this.insert(q, id, state, now, {
      traveller: trip.decision,
      gang: decision,
      danger: danger(trip.facts.who.road),
    });
  }

  /** Puts an event into the world. Also the entry point for scripted ones. */
  async insert(q: Queryable, id: string, state: EventState, now: number, why: Record<string, unknown>): Promise<void> {
    await q.query('insert into world_events (id, kind, state) values ($1, $2, $3)', [id, state.kind, JSON.stringify(state)]);
    if (state.travellerId) await q.query('update npcs set event_id = $2, last_trip_at = $3, updated_at = now() where id = $1', [state.travellerId, id, now]);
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
    const who = state.travellerId ? travellerById(state.travellerId)! : null;
    const text = epilogue(state, r);
    await q.query(
      `update world_events set status = 'resolved', outcome = $2, state = $3, resolved_at = now(), owner_shard = null, lease_until = null, version = version + 1 where id = $1`,
      [e.id, r.outcome, JSON.stringify(state)],
    );

    const status: NpcStatus = r.outcome === 'killed' ? 'dead' : r.outcome === 'captured' ? 'captive' : r.costly ? 'wounded' : 'alive';
    if (who) await q.query('update npcs set status = $2, recovers_at = $3, died_at = case when $4 then now() end, event_id = null, updated_at = now() where id = $1', [who.id, status, status === 'wounded' ? now + RECOVERY_SECONDS : null, status === 'dead']);

    const winner = winnerOf(r.outcome);
    if (state.gangId && winner) {
      const cur = await q.query<{ strength: number }>('select strength from factions where id = $1 for update', [state.gangId]);
      await q.query('update factions set strength = $2 where id = $1', [state.gangId, gangStrengthAfter(cur.rows[0].strength, winner === 'gang')]);
    }
    await this.settleQuests(q, e.id, state, r);
    const rewards = winner ? await this.reward(q, e.id, state, r, winner) : [];
    await this.store.log(
      { kind: 'world_event_resolved', shard: shard ?? undefined, worldTime: now, subjectId: e.id, data: { text, outcome: r.outcome, costly: r.costly, killer: r.killer, reason: r.reason, rewards } },
      q,
    );

    await q.query('update world_state set next_event_at = greatest(next_event_at, $1) where id = 1', [now + pace.gapSeconds]);
    if (who && r.outcome === 'captured') {
      const gang = gangById(state.gangId!)!;
      const id = randomUUID();
      const strength = (await q.query<{ strength: number }>('select strength from factions where id = $1', [gang.id])).rows[0].strength;
      await this.insert(q, id, startRescue(id, who, gang, strength, state.ambushAt, hashSeed(state.seed, 'rescue'), now), now, { after: e.id });
    }
    return { accepted: true, outcome: r.outcome, text, rewards };
  }

  /** Quests to help with this event are done or lost with it. Before the reputation rows, as when a quest is handed in. */
  private async settleQuests(q: Queryable, eventId: string, state: EventState, r: EventResult): Promise<void> {
    const mine = `status = 'active' and objective ->> 'kind' = 'event' and objective ->> 'eventId' = $1`;
    const helpers = r.outcome === 'saved' || r.outcome === 'arrived' ? Object.keys(state.contributions).filter((id) => keptPromise(state, id)) : [];
    await q.query(`update character_quests set progress = 1 where ${mine} and character_id = any($2::uuid[])`, [eventId, helpers]);
    await q.query(`update character_quests set status = 'failed', finished_at = now() where ${mine} and progress = 0`, [eventId]);
  }

  private async reward(q: Queryable, eventId: string, state: EventState, r: EventResult, winner: NpcSide): Promise<Reward[]> {
    // For a camp, whoever travels that road is grateful.
    const { nation } = state.travellerId ? travellerById(state.travellerId)! : TRAVELLERS.find((t) => t.road === state.road)!;
    const flag = (what: 'saved' | 'harmed'): string | null => (state.travellerId ? `${what}:${state.travellerId}` : null);
    // A convoy robbed by players alone has no gang to thank or anger.
    const gangRep = (change: number): Array<[faction: string, change: number]> => (state.gangId ? [[state.gangId, change]] : []);
    const changes = new Map<string, { side: NpcSide; exp: number; rep: Array<[faction: string, change: number]>; flag: string | null }>();
    for (const s of sharesFor(state.contributions, winner)) {
      const rep = Math.max(1, Math.round(CONVOY.reputationPool * s.fraction));
      changes.set(s.characterId, {
        side: winner,
        exp: Math.max(1, Math.round(CONVOY.expPool * s.fraction)),
        rep: winner === 'convoy' ? [[nation, rep], ...gangRep(-Math.ceil(rep / 2))] : [...gangRep(rep), [nation, -rep]],
        flag: flag(winner === 'convoy' ? 'saved' : 'harmed'),
      });
    }
    // Attacking the convoy is remembered even when the attack failed.
    for (const s of sharesFor(state.contributions, winner === 'convoy' ? 'gang' : 'convoy')) {
      if (s.side === 'gang') changes.set(s.characterId, { side: 'gang', exp: 0, rep: [[nation, -Math.ceil(20 * s.fraction)]], flag: flag('harmed') });
    }
    if (r.killer) {
      const c = changes.get(r.killer) ?? { side: 'gang' as const, exp: 0, rep: [], flag: flag('harmed') };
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
      if (c.flag) await q.query(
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
    // Up to three generations back: older stories are forgotten.
    const before: Traveller[] = [];
    const self = travellerById(travellerId);
    for (let t = self ? predecessorOf(self) : null; t && before.length < 3; t = predecessorOf(t)) before.push(t);
    const flags = await this.db.query<{ flag: string }>('select flag from character_flags where character_id = $1 and flag = any($2::text[])', [
      characterId,
      [travellerId, ...before.map((t) => t.id)].flatMap((id) => [`saved:${id}`, `harmed:${id}`]),
    ]);
    const has = (f: string, id = travellerId) => flags.rows.some((r) => r.flag === `${f}:${id}`);
    const kin = before.find((t) => has('saved', t.id) || has('harmed', t.id));
    return {
      reputation: rep.rows[0]?.score ?? 0,
      saved: has('saved'),
      wronged: has('harmed'),
      ...(kin && { kin: { name: kin.name, saved: has('saved', kin.id), wronged: has('harmed', kin.id) } }),
    };
  }
}
