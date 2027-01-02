/**
 * World events on one shard (`apps/server/src/worldEvents.ts`): brings the events stored by the World Service to life
 * when players come near, plays them in detail, reports how they ended and tells players what is going on.
 *
 * An event is leased from the database (`claim`), checkpointed every few seconds and given back once nobody is
 * around. A shard that lost its lease drops its copy; only the holder's report counts, and only once.
 */
import { randomUUID } from 'node:crypto';
import type { DamageResult, HitReaction } from '@shared/combat';
import { gangById, travellerById } from '@shared/livingWorld/cast';
import { predecessorOf, successionTalk, type LineNews } from '@shared/livingWorld/succession';
import { eventPosition, headline, type EventState } from '@shared/livingWorld/convoy';
import { answerOffer, type PlayerStanding } from '@shared/livingWorld/eventDirector';
import type { RoadMemory } from '@shared/livingWorld/memory';
import { hashSeed } from '@shared/livingWorld/npcBrain';
import { EventSim, type EventPlayer, type NpcSimEvent } from '@shared/npcSim';
import type { NpcSide, NpcSnapshot, NpcTopic } from '@shared/protocol';
import type { LiveEvent } from '@shared/quests/worldWork';
import { isInTerritory } from '@shared/shardMap';
import type { HorizontalResolver } from '@shared/walkPhysics';
import { worldTime } from '@shared/worldClock';
import type { WorldEvent, WorldStore } from './db/worldStore.ts';
import { horizontalDistance, type PlayerEntry, type ShardHost } from './host.ts';
import { errorText, log } from './log.ts';
import type { PersistQueue } from './persistQueue.ts';

const POLL_SECONDS = 2;
const CHECKPOINT_SECONDS = 3;
const ROADS_SECONDS = 30;
const CLAIM_RADIUS = 200;
const RELEASE_RADIUS = 260;
const RELEASE_SECONDS = 10;
/** The survivors stay in sight this long after the end. */
const EPILOGUE_SECONDS = 20;
const TALK_RADIUS = 6;

interface Running {
  readonly id: string;
  readonly version: number;
  readonly sim: EventSim;
  nextCheckpoint: number;
  checkpointing: boolean;
  /** Since when nobody is near (shard time). */
  emptySince: number | null;
  /** When the ending was handed to the database (shard time). */
  endedAt: number | null;
}

/** Live view of a player for the event simulation; one object per entry so it can be kept as a target. */
class PlayerView implements EventPlayer {
  readonly kind = 'player' as const;
  constructor(private readonly entry: PlayerEntry) {}
  get id() {
    return this.entry.id;
  }
  get name() {
    return this.entry.name;
  }
  get characterId() {
    return this.entry.owner?.characterId ?? null;
  }
  get x() {
    return this.entry.sim.x;
  }
  get y() {
    return this.entry.sim.y;
  }
  get z() {
    return this.entry.sim.z;
  }
  get radius() {
    return this.entry.sim.radius;
  }
  get height() {
    return this.entry.sim.height;
  }
  get alive() {
    return this.entry.sim.alive;
  }
  get invulnerable() {
    return this.entry.sim.invulnerable;
  }
  get defense() {
    return this.entry.sim.defense;
  }
  get reduction() {
    return this.entry.sim.reduction;
  }
  get vitals() {
    return this.entry.sim.vitals;
  }
}

export interface WorldEventHost extends ShardHost {
  /** Adds experience and tells the player. */
  grantExp(entry: PlayerEntry, amount: number): void;
  /** The player had a part in saving a traveller. */
  onRescue(entry: PlayerEntry, travellerId: string): void;
  /** An event is over and stored, wherever it was played. */
  onEventEnded(eventId: string, travellerId: string | null): void;
}

export class WorldEventManager {
  private readonly running = new Map<string, Running>();
  /** Events of the whole world as of the last poll. */
  private known: WorldEvent[] = [];
  /** What players were last told about each event. */
  private readonly told = new Map<string, { text: string; x: number; z: number; travellerId: string | null; camp: boolean }>();
  private roadMemory: readonly RoadMemory[] = [];
  /** Who holds each traveller's part, for people to talk about. */
  private lines: readonly LineNews[] = [];
  private nextRoads = 0;
  private readonly views = new WeakMap<PlayerEntry, PlayerView>();
  private readonly claiming = new Set<string>();
  private nextPoll = 0;
  private polling = false;
  private stopped = false;

  constructor(
    private readonly host: WorldEventHost,
    private readonly store: WorldStore,
    private readonly queue: PersistQueue,
    private readonly colliders: HorizontalResolver | null,
  ) {}

  /** Number of events played in detail here. */
  get liveCount(): number {
    return this.running.size;
  }

  sims(): EventSim[] {
    return [...this.running.values()].map((r) => r.sim);
  }

  private viewOf(entry: PlayerEntry): PlayerView {
    let v = this.views.get(entry);
    if (!v) this.views.set(entry, (v = new PlayerView(entry)));
    return v;
  }

  // ------------------------------------------------------------------------- simulation

  targets() {
    return this.sims().flatMap((s) => s.targets());
  }

  *snapshots(): Iterable<NpcSnapshot> {
    for (const r of this.running.values()) yield* r.sim.snapshots();
  }

  find(npcId: string) {
    for (const event of this.running.values()) {
      const npc = event.sim.get(npcId);
      if (npc) return { npc, event };
    }
    return null;
  }

  hit(npcId: string, damage: number, reaction: HitReaction | null, attackerId: string): DamageResult | null {
    const player = this.host.players.get(attackerId);
    return player ? (this.find(npcId)?.event.sim.hit(npcId, damage, reaction, this.viewOf(player)) ?? null) : null;
  }

  /** Advances the live events by one tick. */
  step(dt: number): NpcSimEvent[] {
    const { now } = this.host.world;
    if (now >= this.nextPoll) this.poll();
    const out: NpcSimEvent[] = [];
    for (const r of this.running.values()) {
      const near = [...this.host.players.values()].filter((p) => horizontalDistance(p.sim, r.sim.center) <= RELEASE_RADIUS);
      out.push(...r.sim.step(dt, worldTime(), near.map((p) => this.viewOf(p))));
      if (r.endedAt !== null) {
        if (now - r.endedAt >= EPILOGUE_SECONDS) this.running.delete(r.id);
        continue;
      }
      if (r.sim.result) {
        r.endedAt = now;
        this.report(r);
        continue;
      }
      if (near.length > 0) r.emptySince = null;
      else r.emptySince ??= now;
      if (r.emptySince !== null && now - r.emptySince >= RELEASE_SECONDS) this.release(r);
      else if (now >= r.nextCheckpoint && !r.checkpointing) this.checkpoint(r);
    }
    return out;
  }

  // ------------------------------------------------------------------------- the database side

  private poll(): void {
    this.nextPoll = this.host.world.now + POLL_SECONDS;
    if (this.polling || this.stopped) return;
    this.polling = true;
    this.refresh()
      .catch((err: unknown) => {
        if (!this.stopped) log('warn', 'world events unavailable', { error: errorText(err) });
      })
      .finally(() => {
        this.polling = false;
      });
  }

  private async refresh(): Promise<void> {
    if (this.host.world.now >= this.nextRoads) {
      this.nextRoads = this.host.world.now + ROADS_SECONDS;
      [this.roadMemory, this.lines] = await Promise.all([this.store.roads(), this.store.lines()]);
    }
    this.known = await this.store.activeEvents();
    const gone = [...this.told.keys()].filter((id) => !this.known.some((e) => e.id === id));
    if (gone.length > 0) for (const e of await this.store.epilogues(gone)) this.tellEnd(e.eventId, e.text);
    for (const e of this.known) {
      if (!e.held && !this.running.has(e.id) && !this.claiming.has(e.id) && this.wants(this.whereIs(e.state))) void this.claim(e.id);
    }
    this.tellNews();
  }

  private whereIs(s: EventState): { x: number; z: number } {
    const [vip] = s.members;
    // The members of a camp wander, the camp does not.
    return s.travellerId && vip.x !== undefined && vip.z !== undefined ? { x: vip.x, z: vip.z } : eventPosition(s, worldTime());
  }

  private wants(at: { x: number; z: number }): boolean {
    if (this.stopped || !isInTerritory(this.host.config.territory, at.x, at.z)) return false;
    for (const p of this.host.players.values()) if (p.online && horizontalDistance(p.sim, at) <= CLAIM_RADIUS) return true;
    return false;
  }

  private async claim(id: string): Promise<void> {
    this.claiming.add(id);
    const { shardId, seed } = this.host.config;
    try {
      const e = await this.store.claim(id, shardId);
      if (!e) return;
      const { state, version } = e;
      if (this.stopped) {
        await this.store.release(id, shardId, version, state);
        return;
      }
      const sim = new EventSim(state, state.travellerId ? travellerById(state.travellerId)! : null, state.gangId ? gangById(state.gangId)! : null, seed, this.colliders, worldTime());
      const nextCheckpoint = this.host.world.now + CHECKPOINT_SECONDS;
      this.running.set(id, { id, version, sim, nextCheckpoint, checkpointing: false, emptySince: null, endedAt: null });
      log('info', 'world event claimed', { eventId: id, version });
    } catch (err) {
      log('warn', 'world event claim failed', { eventId: id, error: errorText(err) });
    } finally {
      this.claiming.delete(id);
    }
  }

  private checkpoint(r: Running): void {
    r.checkpointing = true;
    this.store
      .checkpoint(r.id, this.host.config.shardId, r.version, r.sim.export())
      .then((kept) => {
        if (kept || r.endedAt !== null || this.running.get(r.id) !== r) return;
        log('warn', 'world event lost to another owner', { eventId: r.id, version: r.version });
        this.running.delete(r.id);
      })
      .catch((err: unknown) => log('warn', 'world event checkpoint failed', { eventId: r.id, error: errorText(err) }))
      .finally(() => {
        r.checkpointing = false;
        r.nextCheckpoint = this.host.world.now + CHECKPOINT_SECONDS;
      });
  }

  private release(r: Running): void {
    this.running.delete(r.id);
    const state = r.sim.export();
    this.queue
      .run(`event:${r.id}`, () => this.store.release(r.id, this.host.config.shardId, r.version, state))
      .catch((err: unknown) => log('warn', 'world event release failed', { eventId: r.id, error: errorText(err) }));
  }

  private report(r: Running): void {
    const reportId = randomUUID();
    const state = r.sim.export();
    const result = r.sim.result!;
    const { shardId, worldEventGapSeconds: gapSeconds } = this.host.config;
    this.queue
      .run(`event:${r.id}`, () => this.store.report(reportId, r.id, shardId, r.version, state, result, worldTime(), { gapSeconds }))
      .then((res) => {
        if (!res.accepted) {
          log('warn', 'world event report refused', { eventId: r.id, version: r.version });
          return;
        }
        this.tellEnd(r.id, res.text);
        for (const reward of res.rewards) {
          const entry = [...this.host.players.values()].find((p) => p.owner?.characterId === reward.characterId);
          if (!entry) continue;
          if (reward.exp > 0) this.host.grantExp(entry, reward.exp);
          for (const rep of reward.reputation) this.host.send(entry.id, { kind: 'reputation', ...rep });
          if (result.outcome === 'saved' && state.travellerId) this.host.onRescue(entry, state.travellerId);
        }
      })
      .catch((err: unknown) => log('error', 'world event report failed', { eventId: r.id, reportId, error: errorText(err) }));
  }

  /** Hands every live event back; call before the queue is drained. */
  stop(): void {
    this.stopped = true;
    for (const r of [...this.running.values()]) if (r.endedAt === null) this.release(r);
    this.running.clear();
  }

  /** Forgets everything at once, as a killed process would. */
  crash(): void {
    this.stopped = true;
    this.running.clear();
  }

  // ------------------------------------------------------------------------- news

  private tellNews(): void {
    for (const e of this.known) {
      const sim = this.running.get(e.id)?.sim;
      if (sim?.result) continue;
      const at = sim?.center ?? this.whereIs(e.state);
      const news = { text: headline(sim?.state ?? e.state), x: Math.round(at.x), z: Math.round(at.z), travellerId: e.state.travellerId, camp: e.state.kind !== 'convoy' };
      const before = this.told.get(e.id);
      if (before && before.text === news.text && horizontalDistance(before, news) < 30) continue;
      this.told.set(e.id, news);
      for (const p of this.host.players.values()) this.host.send(p.id, { kind: 'worldNews', eventId: e.id, text: news.text, x: news.x, z: news.z, over: false, camp: news.camp });
    }
  }

  private tellEnd(eventId: string, text: string): void {
    this.known = this.known.filter((e) => e.id !== eventId);
    const told = this.told.get(eventId);
    if (!told) return;
    this.told.delete(eventId);
    // The road just became safer or worse.
    this.nextRoads = 0;
    this.host.onEventEnded(eventId, told.travellerId);
    for (const p of this.host.players.values()) this.host.send(p.id, { kind: 'worldNews', eventId, text, over: true });
  }

  /** Brings someone who just connected up to date. */
  brief(entry: PlayerEntry): void {
    for (const [eventId, { text, x, z, camp }] of this.told) this.host.send(entry.id, { kind: 'worldNews', eventId, text, x, z, over: false, camp });
  }

  /** What people everywhere are talking about. */
  rumours(): string[] {
    return [...[...this.told.values()].map((n) => n.text), ...successionTalk(this.lines, (road) => this.roadMemory.find((r) => r.road === road)?.danger ?? 0)];
  }

  /** Events going on anywhere, as far as known here. */
  live(): LiveEvent[] {
    return this.known.flatMap((e) => {
      const sim = this.running.get(e.id)?.sim;
      return sim?.result ? [] : [{ id: e.id, state: sim?.state ?? e.state }];
    });
  }

  roads(): readonly RoadMemory[] {
    return this.roadMemory;
  }

  /** A hideout was tracked down. False when nobody is there any more. */
  async exposeCamp(found: { gangId: string; road: string; at: number }, spot: { x: number; z: number }): Promise<boolean> {
    const id = await this.store.exposeCamp(found, spot, worldTime());
    if (id) this.nextPoll = 0;
    return id !== null;
  }

  // ------------------------------------------------------------------------- talking

  talk(entry: PlayerEntry, npcId: string, topic: NpcTopic): string | null {
    const found = this.find(npcId);
    if (!found || !found.npc.alive || found.event.endedAt !== null) return 'Không có ai ở đây';
    const { npc, event } = found;
    if (!entry.sim.alive || horizontalDistance(entry.sim, npc) > TALK_RADIUS) return 'Hãy lại gần hơn';
    const say = (text: string, accepted: boolean | null) => this.host.send(entry.id, { kind: 'npcSpeech', npcId, name: npc.name, text, accepted });
    if (topic === 'news') say(this.smallTalk(event.sim, npc.side), null);
    else if (event.sim.allyOf(this.viewOf(entry)) === npc.side) say('Chúng ta đã cùng phe rồi, giữ vững vị trí!', true);
    else void this.negotiate(entry, event, npc.side, say);
    return null;
  }

  private smallTalk(sim: EventSim, side: NpcSide): string {
    const { kind, travellerId } = sim.state;
    if (kind === 'camp') return 'Đây là chỗ của bọn ta. Biết điều thì cút!';
    const who = travellerById(travellerId!)!;
    const before = predecessorOf(who);
    if (side === 'gang') return sim.underAttack ? 'Khôn hồn thì tránh ra, chuyện này không phải của ngươi!' : 'Ngươi chưa thấy gì hết, đi chỗ khác.';
    if (kind === 'rescue') return 'Làm ơn, đưa tôi ra khỏi đây!';
    return sim.underAttack ? 'Bọn cướp tấn công! Ai giúp được thì cầm vũ khí lên!' : `Đoàn này đưa ${who.name} tới ${who.to}.${before ? ` Trước đây là ${before.name}, tiếc là không còn nữa.` : ''}`;
  }

  /** The player offers to fight for a side; the leader weighs what is known about them. */
  private async negotiate(entry: PlayerEntry, event: Running, side: NpcSide, say: (text: string, accepted: boolean) => void): Promise<void> {
    const { sim } = event;
    const traveller = sim.state.travellerId ? travellerById(sim.state.travellerId)! : null;
    const leader = side === 'convoy' && traveller ? { id: traveller.id, faction: traveller.nation, ...traveller.personality } : { ...gangById(sim.state.gangId!)!.personality, id: sim.state.gangId!, faction: sim.state.gangId! };
    const characterId = entry.owner?.characterId ?? null;
    try {
      const past = characterId ? await this.store.standing(characterId, traveller?.id ?? '', leader.faction) : { reputation: 0, saved: false, wronged: false };
      if (event.endedAt !== null || this.host.players.get(entry.id) !== entry) return;
      const standing = {
        reputation: past.reputation,
        // A gang is not grateful for a rescue: it holds it against the rescuer.
        saved: side === 'convoy' && past.saved,
        wronged: sim.hasHurt(entry.id, side) || (side === 'convoy' ? past.wronged : past.saved),
        ...(side === 'convoy' && past.kin && { kin: past.kin }),
      };
      const decision = answerOffer(leader, side, standing, side === 'convoy' && sim.underAttack, hashSeed(sim.state.seed, characterId ?? entry.id));
      const accepted = decision.choice === 'accept';
      if (accepted) sim.ally(this.viewOf(entry), side);
      say(this.answer(side, accepted, standing), accepted);
      await this.store.logDecision({
        shard: this.host.config.shardId,
        characterId,
        eventId: event.id,
        worldTime: worldTime(),
        data: { npc: leader.id, about: 'join', standing, ...decision },
      });
    } catch (err) {
      log('warn', 'npc talk failed', { eventId: event.id, error: errorText(err) });
    }
  }

  private answer(side: NpcSide, accepted: boolean, s: PlayerStanding): string {
    if (side === 'gang') return accepted ? 'Được, theo bọn ta. Đừng giở trò.' : s.wronged ? 'Ngươi còn dám vác mặt tới đây sao?' : 'Bọn ta không cần kẻ lạ.';
    if (s.kin && !s.saved && !s.wronged) {
      const { name, wronged } = s.kin;
      if (accepted) return wronged ? `Ta biết chuyện của ngươi với ${name}. Đừng để ta hối hận.` : `Ngươi từng cứu ${name}, ta có nghe kể. Có ngươi thì tốt quá.`;
      if (wronged) return `Ta có nghe chuyện của ngươi với ${name}. Xin thứ lỗi, ta không dám liều.`;
    }
    if (accepted) return s.saved ? 'Là ngươi! Có ngươi đi cùng, ta yên tâm rồi.' : 'Cảm ơn. Hãy đi sát đoàn xe.';
    return s.wronged ? 'Ta không quên những gì ngươi đã làm. Tránh xa ra!' : 'Ta chưa thể tin một người lạ, xin thứ lỗi.';
  }
}
