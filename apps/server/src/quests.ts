/**
 * Quests and NPC trade on the running shard (`apps/server/src/quests.ts`). The database holds quests and gold; this class
 * decides who may ask for what, counts kills, and queues the writes behind the character's other ones.
 */
import { randomUUID } from 'node:crypto';
import { MONSTERS, type LootRoll } from '@shared/gameData';
import { addExp } from '@shared/leveling';
import { factionName } from '@shared/livingWorld/cast';
import { attitude, greeting, isConfidant, offersFor, regionPressure, type RoadMemory } from '@shared/livingWorld/memory';
import { hashSeed } from '@shared/livingWorld/npcBrain';
import type { QuestOutcome, QuestView } from '@shared/protocol';
import { isTradable, TRADABLE_ITEMS } from '@shared/quests/economy';
import {
  amongFolk, ENCOUNTER_CHANCE, ENCOUNTER_SECONDS, encounter, gossip, HUNT_STREAK, nearestPayer, TRAIL_METRES, VISIT_RADIUS, type Moment,
} from '@shared/quests/encounters';
import { GIVER_RADIUS, giverById, type QuestGiver } from '@shared/quests/givers';
import { MAX_ACTIVE_QUESTS, nextClue, questOffers, surveyPrey, visibleGoal, type HuntRecord, type Prey, type QuestObjective } from '@shared/quests/questRules';
import { taleStillTrue, taleWork, type TaleSituation } from '@shared/quests/tales';
import { tuned, UNTUNED, type Tuning } from '@shared/quests/tuning';
import type { LineBook } from '@shared/quests/wording';
import { stillTrue, worldWork, type LiveEvent, type WorldSituation } from '@shared/quests/worldWork';
import { isInTerritory } from '@shared/shardMap';
import { starterZoneAt } from '@shared/starterZones';
import { isDeepWater } from '@shared/worldWater';
import { worldTime } from '@shared/worldClock';
import { getRegionAt } from '@shared/worldTerrain';
import { StoreError, type CharacterState } from './db/gameStore.ts';
import type { QuestStore, StoredQuest } from './db/questStore.ts';
import type { TuningStore } from './db/tuningStore.ts';
import { NO_WRITINGS, type WriterStore, type Writings } from './db/writerStore.ts';
import { horizontalDistance, type PlayerEntry, type ShardHost } from './host.ts';
import { STORE_ERRORS } from './httpApi.ts';
import type { InventoryManager } from './inventory.ts';
import { errorText, log } from './log.ts';
import type { PersistQueue } from './persistQueue.ts';

export interface QuestHost extends ShardHost {
  stateOf(entry: PlayerEntry): CharacterState;
  grantExp(entry: PlayerEntry, amount: number): void;
  /** What people are talking about. */
  rumours(): readonly string[];
  liveEvents(): readonly LiveEvent[];
  roads(): readonly RoadMemory[];
  /** Brings a hideout that was tracked down into the world. False when nobody is there any more. */
  exposeCamp(found: { readonly gangId: string; readonly road: string; readonly at: number }, spot: Point): Promise<boolean>;
}

/** A quest in progress. */
interface Running {
  readonly quest: StoredQuest;
  /** World time (s) when it runs out. */
  readonly until: number;
  progress: number;
  deaths: number;
  savePending: boolean;
}

interface Point {
  readonly x: number;
  readonly z: number;
}

/** What may lead a player to an encounter. */
interface Wanderer {
  /** The last kind of monster killed, and how many in a row. */
  prey: string;
  streak: number;
  /** What struck them down and where, until they are back on their feet. */
  defeat: { readonly monster: string; readonly at: Point } | null;
  at: Point | null;
  /** Metres walked in the wild since the last trail. */
  walked: number;
  /** World time (s) before which nothing comes up. */
  quietUntil: number;
  folkQuietUntil: number;
  /** Townspeople already talked to lately, and until when: asking again does not change their mind. */
  readonly asked: Map<string, number>;
  /** An encounter waiting for an answer. */
  found: { readonly quest: StoredQuest; readonly until: number } | null;
  searching: boolean;
  /** A traveller they failed to protect; there may be a rescue to join until then (world time). */
  lost: { readonly travellerId: string; readonly until: number } | null;
}

const CHECK_SECONDS = 1;
const HUNT_FLUSH_SECONDS = 60;
const HUNT_KEY = 'hunt_stats';
/** Between two favours asked by townspeople, who are talked to on purpose (s). */
const FOLK_GAP_SECONDS = 60;
const FOLK_MEMORY_SECONDS = 600;
/** Faster than anyone walks (m/s): a ferry or a respawn. */
const WALK_LIMIT = 25;
/** How long to look out for a rescue after a convoy was lost (s). */
const LOST_SECONDS = 30;
/** An answer may arrive this much late (s). */
const ANSWER_GRACE = 5;
/** Surroundings are looked up once per square of this size (m), and this many squares are kept. */
const SURVEY_GRID = 200;
const SURVEY_KEPT = 300;
const NOT_STORED = 'Khách chơi thử chưa nhận việc hay buôn bán được, hãy đăng nhập';

const huntKey = (region: string, monster: string): string => `${region}|${monster}`;

export class QuestManager {
  private readonly running = new Map<string, Running[]>();
  /** What each player was last offered; only that can be accepted. */
  private readonly offered = new Map<string, readonly StoredQuest[]>();
  private readonly gold = new Map<string, number>();
  private readonly asking = new Set<string>();
  /** Overdue quests whose end is being written. */
  private readonly expiring = new WeakSet<Running>();
  private readonly prey = new Map<string, readonly Prey[]>();
  private readonly surroundings = new Map<string, readonly Prey[]>();
  private readonly wanderers = new Map<string, Wanderer>();
  /** Hunting on all shards lately, as last read, and what this shard has not written yet. */
  private recentHunts = new Map<string, HuntRecord>();
  private newHunts = new Map<string, { region: string; monster: string; kills: number; deaths: number }>();
  /** How crowded each region is, see `regionPressure`. */
  private pressures = new Map<string, number>();
  /** What was learned from how quests turn out. */
  private tuning: Tuning = UNTUNED;
  /** Lines and tales a language model wrote. */
  private writings: Writings = NO_WRITINGS;
  /** How often each occasion came up since that was last written down. */
  private uses = new Map<string, number>();
  private readonly lines: LineBook = {
    linesFor: (key) => this.writings.book.linesFor(key),
    said: (key) => void this.uses.set(key, (this.uses.get(key) ?? 0) + 1),
  };
  private nextCheck = 0;
  private nextFlush = HUNT_FLUSH_SECONDS;

  constructor(
    private readonly host: QuestHost,
    private readonly store: QuestStore,
    private readonly inventory: InventoryManager,
    private readonly queue: PersistQueue,
    private readonly tuningStore: TuningStore,
    private readonly writerStore: WriterStore,
  ) {}

  async start(): Promise<void> {
    await this.readHunts();
  }

  /** Takes over what was learned or changed by hand since. */
  async refreshTuning(): Promise<void> {
    this.tuning = await this.tuningStore.load();
  }

  /** Takes over lines and tales that were written, approved or withdrawn since. */
  async refreshWritings(): Promise<void> {
    this.writings = await this.writerStore.load();
  }

  /** Writes what is still only in memory. Call before draining the queue. */
  stop(): void {
    this.flushHunts();
  }

  attach(entry: PlayerEntry, stored: { readonly quests: readonly StoredQuest[]; readonly gold: number }): void {
    this.running.set(entry.id, stored.quests.map((q) => this.toRunning(q)));
    this.gold.set(entry.id, stored.gold);
  }

  resend(entry: PlayerEntry): void {
    if (!entry.owner) return;
    this.publish(entry);
    this.host.send(entry.id, { kind: 'gold', gold: this.gold.get(entry.id) ?? 0, change: 0 });
  }

  forget(playerId: string): void {
    this.running.delete(playerId);
    this.offered.delete(playerId);
    this.gold.delete(playerId);
    this.wanderers.delete(playerId);
  }

  private toRunning(quest: StoredQuest): Running {
    return { quest, until: this.host.world.now + quest.seconds, progress: quest.progress, deaths: quest.deaths, savePending: false };
  }

  private view(q: StoredQuest, seconds: number, progress: number): QuestView {
    const { id, giverId, title, text, reward } = q;
    const { x, z } = this.placeOf(q, progress);
    const look = nextClue(q.objective, progress)?.look;
    return { id, giverId, title, text, objective: visibleGoal(q.objective, progress), reward, x, z, seconds: Math.round(seconds), progress, ...(look ? { look } : {}) };
  }

  /** Where to go for it now. */
  private placeOf(q: StoredQuest, progress: number): Point {
    const { objective: o } = q;
    return o.kind === 'trace' ? o.stops[Math.min(progress, o.steps - 1)] : q;
  }

  private publish(entry: PlayerEntry): void {
    const quests = (this.running.get(entry.id) ?? []).map((r) => this.view(r.quest, r.until - this.host.world.now, r.progress));
    this.host.send(entry.id, { kind: 'quests', quests });
  }

  private present(entry: PlayerEntry): boolean {
    return this.host.players.get(entry.id) === entry;
  }

  /** Queues a write for the character and tells the player when it is refused. */
  private run(entry: PlayerEntry, what: string, op: () => Promise<void>): Promise<void> {
    return this.queue.run(entry.owner!.characterId, op).catch((err: unknown) => {
      if (err instanceof StoreError && err.code === 'ownership_lost') this.host.evict(entry);
      else if (err instanceof StoreError) this.host.send(entry.id, { kind: 'notice', text: STORE_ERRORS[err.code][1] });
      else {
        log('error', 'quest operation failed', { what, characterId: entry.owner!.characterId, error: errorText(err) });
        this.host.send(entry.id, { kind: 'notice', text: 'Máy chủ chưa ghi được, hãy thử lại sau' });
      }
    });
  }

  /** The giver, when the player really stands before them; otherwise what is wrong. */
  private reach(entry: PlayerEntry, giverId: string): QuestGiver | string {
    if (!entry.owner) return NOT_STORED;
    const giver = giverById(giverId);
    if (!giver) return 'Không có ai ở đây';
    if (!entry.sim.alive || horizontalDistance(entry.sim, giver) > GIVER_RADIUS) return `Hãy tới gặp ${giver.name} ở ${giver.place}`;
    return giver;
  }

  // ------------------------------------------------------------------------- asking and accepting

  ask(entry: PlayerEntry, giverId: string): string | null {
    const giver = this.reach(entry, giverId);
    if (typeof giver === 'string') return giver;
    if (this.asking.has(entry.id)) return 'Chờ một chút';
    this.asking.add(entry.id);
    const owner = entry.owner!;
    void this.run(entry, 'ask', async () => {
      if (!this.present(entry)) return;
      const { level } = entry.sim.progress;
      const { tuning } = this;
      const world = (recent: ReadonlySet<string>): WorldSituation => ({
        giver,
        prey: this.preyOf(giver),
        level,
        seed: hashSeed(owner.characterId, giver.id, Date.now()),
        recent,
        hunts: (region, monster) => this.huntsOf(region, monster),
        events: this.host.liveEvents(),
        roads: this.host.roads(),
        now: worldTime(),
        dry: this.dry,
        lines: this.lines,
      });
      const { tales } = this.writings;
      const tale = (s: WorldSituation, told: ReadonlyMap<string, number>): TaleSituation => ({ ...s, tales, told });
      const { offers, dealings } = await this.store.offers(
        owner,
        giver.id,
        level,
        ({ recent, stock, dealings, taste, told }) => {
          const s = world(recent);
          const trust = attitude(dealings);
          const part = taleWork(tale(s, told));
          const special = [...(part ? [part] : []), ...(isConfidant(trust) ? worldWork(s) : [])].slice(0, offersFor(trust));
          return [...special, ...questOffers({ ...s, stock, tuning, taste, pressure: (region) => this.pressure(region), limit: offersFor(trust) - special.length })];
        },
        (standing, { recent, told }) => stillTrue(standing, world(recent)) && taleStillTrue(standing, tale(world(recent), told)),
        tuning.revision,
      );
      if (!this.present(entry)) return;
      this.offered.set(entry.id, offers);
      const answer =
        offers.length > 0 ? 'Có mấy việc đang cần người làm.' : this.preyOf(giver).some((p) => p.levelMin <= level) ? 'Hiện chưa có việc mới, lát nữa hãy quay lại.' : 'Việc quanh đây còn quá sức bạn.';
      const text = [greeting(dealings), answer].filter(Boolean).join(' ');
      this.host.send(entry.id, { kind: 'questOffers', giverId: giver.id, text, offers: offers.map((o) => this.view(o, o.seconds, 0)) });
    }).finally(() => this.asking.delete(entry.id));
    return null;
  }

  private preyOf(giver: QuestGiver): readonly Prey[] {
    let prey = this.prey.get(giver.id);
    if (!prey) this.prey.set(giver.id, (prey = surveyPrey(giver, this.host.config.seed)));
    return prey;
  }

  accept(entry: PlayerEntry, questId: string): string | null {
    const found = this.foundBy(entry, questId);
    const offer = found ?? this.offered.get(entry.id)?.find((o) => o.id === questId);
    if (!offer) return 'Việc này không còn nữa';
    // Work that came up by itself is accepted on the spot.
    const giver = found ? null : this.reach(entry, offer.giverId);
    if (typeof giver === 'string') return giver;
    if ((this.running.get(entry.id)?.length ?? 0) >= MAX_ACTIVE_QUESTS) return `Mỗi lúc chỉ nhận được ${MAX_ACTIVE_QUESTS} việc`;
    void this.run(entry, 'accept', async () => {
      const quest = await this.store.accept(entry.owner!, questId);
      const list = this.running.get(entry.id);
      if (!list || !this.present(entry) || list.some((r) => r.quest.id === questId)) return;
      list.push(this.toRunning(quest));
      const w = this.wanderers.get(entry.id);
      if (w?.found?.quest.id === questId) w.found = null;
      this.offered.set(entry.id, (this.offered.get(entry.id) ?? []).filter((o) => o.id !== questId));
      this.publish(entry);
    });
    return null;
  }

  abandon(entry: PlayerEntry, questId: string): string | null {
    if (!this.running.get(entry.id)?.some((r) => r.quest.id === questId)) return 'Bạn không làm việc này';
    this.end(entry, questId, 'abandoned');
    return null;
  }

  // ------------------------------------------------------------------------- work that comes up by itself

  private foundBy(entry: PlayerEntry, questId: string): StoredQuest | null {
    const found = this.wanderers.get(entry.id)?.found;
    return found && found.quest.id === questId && this.host.world.now <= found.until ? found.quest : null;
  }

  decline(entry: PlayerEntry, questId: string): string | null {
    const w = this.wanderers.get(entry.id);
    // Too late to matter: it lapses by itself.
    if (w?.found?.quest.id !== questId) return null;
    w.found = null;
    void this.run(entry, 'decline', () => this.store.decline(entry.owner!, questId));
    return null;
  }

  private wandererOf(entry: PlayerEntry): Wanderer {
    let w = this.wanderers.get(entry.id);
    if (!w) this.wanderers.set(entry.id, (w = { prey: '', streak: 0, defeat: null, at: null, walked: 0, quietUntil: 0, folkQuietUntil: 0, asked: new Map(), found: null, searching: false, lost: null }));
    return w;
  }

  private readonly dry = (x: number, z: number): boolean => !isDeepWater(x, z, this.host.config.seed);
  private readonly served = (g: QuestGiver): boolean => isInTerritory(this.host.config.territory, g.x, g.z);

  private preyAround(at: Point): readonly Prey[] {
    const [x, z] = [Math.round(at.x / SURVEY_GRID) * SURVEY_GRID, Math.round(at.z / SURVEY_GRID) * SURVEY_GRID];
    const key = `${x}|${z}`;
    let prey = this.surroundings.get(key);
    if (!prey) {
      if (this.surroundings.size >= SURVEY_KEPT) this.surroundings.delete(this.surroundings.keys().next().value!);
      this.surroundings.set(key, (prey = surveyPrey({ x, z }, this.host.config.seed)));
    }
    return prey;
  }

  /** The player did something that may lead to work. `around` is where that was, if not where they stand now. */
  onMoment(entry: PlayerEntry, moment: Moment, around: Point = entry.sim): void {
    const w = this.wandererOf(entry);
    if (this.host.world.now >= w.quietUntil && this.isOpen(entry, w) && this.lucky(moment)) void this.search(entry, w, moment, around);
  }

  private lucky(moment: Moment): boolean {
    return Math.random() < ENCOUNTER_CHANCE[moment.kind] * tuned(this.tuning, 'chance', moment.kind) * this.host.config.encounterChance;
  }

  /** Has room for more work and no open question. */
  private isOpen(entry: PlayerEntry, w: Wanderer): boolean {
    if (!entry.owner || !entry.online || !entry.sim.alive || w.searching) return false;
    return (!w.found || this.host.world.now > w.found.until) && (this.running.get(entry.id)?.length ?? MAX_ACTIVE_QUESTS) < MAX_ACTIVE_QUESTS;
  }

  /** Looks for work that fits the moment and invites the player to it. Returns the words that go with it. */
  private async search(entry: PlayerEntry, w: Wanderer, moment: Moment, around: Point): Promise<string | null> {
    const owner = entry.owner!;
    const at = { x: entry.sim.x, z: entry.sim.z };
    const payer = nearestPayer(at, this.served);
    if (!payer) return null;
    let line: string | null = null;
    w.searching = true;
    await this.run(entry, 'encounter', async () => {
      if (!this.present(entry)) return;
      const { level } = entry.sim.progress;
      const { tuning } = this;
      const result = await this.store.encounter(owner, moment.kind, payer.id, level, (recent, stock) =>
        encounter({
          moment,
          at,
          payer,
          prey: this.preyAround(around),
          preyOf: (g) => this.preyOf(g),
          served: this.served,
          dry: this.dry,
          events: this.host.liveEvents(),
          roads: this.host.roads(),
          now: worldTime(),
          level,
          seed: hashSeed(owner.characterId, moment.kind, Date.now()),
          recent,
          hunts: (region, monster) => this.huntsOf(region, monster),
          stock,
          tuning,
          lines: this.lines,
        }),
        tuning.revision,
      );
      if (!result || !this.present(entry)) return;
      const { now } = this.host.world;
      w.found = { quest: result.quest, until: now + ENCOUNTER_SECONDS + ANSWER_GRACE };
      w.quietUntil = now + this.host.config.encounterGapSeconds;
      w.folkQuietUntil = now + Math.min(FOLK_GAP_SECONDS, this.host.config.encounterGapSeconds);
      line = result.line;
      this.host.send(entry.id, { kind: 'questFound', quest: this.view(result.quest, result.quest.seconds, 0), answerSeconds: ENCOUNTER_SECONDS });
    });
    w.searching = false;
    return line;
  }

  /** Small talk with someone living here. Now and then they need something. */
  talkToFolk(entry: PlayerEntry, npcId: string): string | null {
    const { sim } = entry;
    if (!sim.alive || !amongFolk(sim.x, sim.z)) return 'Không có ai ở đây';
    const { now } = this.host.world;
    const say = (text: string): void => this.host.send(entry.id, { kind: 'folkSpeech', npcId, text });
    const chat = (): void => say(this.gossipFor(entry));
    const w = this.wandererOf(entry);
    for (const [id, until] of w.asked) if (until <= now) w.asked.delete(id);
    if (w.asked.has(npcId) || now < w.folkQuietUntil || !this.isOpen(entry, w)) chat();
    else {
      w.asked.set(npcId, now + FOLK_MEMORY_SECONDS);
      if (this.lucky({ kind: 'folk' })) void this.search(entry, w, { kind: 'folk' }, sim).then((line) => (line ? say(line) : chat()));
      else chat();
    }
    return null;
  }

  private gossipFor(entry: PlayerEntry): string {
    const { x, z } = entry.sim;
    const hunts = this.preyAround(entry.sim).map((p) => ({ monster: p.monster, ...this.huntsOf(p.region, p.monster) }));
    return gossip({ payer: nearestPayer({ x, z }, this.served), hunts, news: this.host.rumours(), lines: this.lines }, hashSeed(entry.id, Date.now()));
  }

  /** Steps taken since the last look: spots reached, and trails met in the wild. */
  private follow(entry: PlayerEntry): void {
    const { x, z, alive } = entry.sim;
    const w = this.wandererOf(entry);
    const step = w.at ? Math.hypot(x - w.at.x, z - w.at.z) : 0;
    w.at = { x, z };
    if (!alive) return;
    for (const r of this.running.get(entry.id) ?? []) {
      const { objective } = r.quest;
      if (r.until <= this.host.world.now) continue;
      if (objective.kind === 'trace') this.lookForClue(entry, r, objective);
      if (objective.kind !== 'visit' || r.progress > 0 || horizontalDistance(entry.sim, objective) > VISIT_RADIUS) continue;
      r.progress = 1;
      this.host.send(entry.id, { kind: 'notice', text: objective.found });
      this.host.send(entry.id, { kind: 'questProgress', questId: r.quest.id, progress: 1, count: 1 });
      this.saveProgress(entry, r);
    }
    if (step > WALK_LIMIT * CHECK_SECONDS || amongFolk(x, z)) return;
    w.walked += step;
    if (w.walked < TRAIL_METRES) return;
    w.walked = 0;
    this.onMoment(entry, { kind: 'trail' });
  }

  private lookForClue(entry: PlayerEntry, r: Running, trace: Extract<QuestObjective, { kind: 'trace' }>): void {
    const clue = nextClue(trace, r.progress);
    if (!clue || horizontalDistance(entry.sim, clue) > VISIT_RADIUS) return;
    r.progress++;
    this.host.send(entry.id, { kind: 'notice', text: clue.found });
    // The whole list: it carries the clue and the way to the next one.
    this.publish(entry);
    this.saveProgress(entry, r);
    const { camp } = trace;
    if (!camp || r.progress < trace.steps) return;
    void this.run(entry, 'camp', async () => {
      if (!(await this.host.exposeCamp(camp, { x: clue.x, z: clue.z }))) this.host.send(entry.id, { kind: 'notice', text: 'Nhưng trại đã bỏ trống, có người tới trước bạn rồi.' });
    });
  }

  /** The end of an event has already settled the quests about it; this only finds out how. */
  onEventEnded(eventId: string, travellerId: string | null): void {
    for (const [playerId, list] of this.running) {
      const entry = this.host.players.get(playerId);
      const mine = list.filter((r) => r.quest.objective.kind === 'event' && r.quest.objective.eventId === eventId);
      if (!entry || mine.length === 0) continue;
      void this.run(entry, 'event ended', async () => {
        for (const s of await this.store.standing(mine.map((r) => r.quest.id))) {
          const r = mine.find((m) => m.quest.id === s.id)!;
          if (s.status === 'failed') {
            this.close(entry, s.id, 'failed');
            if (travellerId) this.wandererOf(entry).lost = { travellerId, until: this.host.world.now + LOST_SECONDS };
          } else if (s.status === 'active' && s.progress > r.progress) {
            r.progress = s.progress;
            this.host.send(entry.id, { kind: 'questProgress', questId: s.id, progress: r.progress, count: r.quest.objective.count });
          }
        }
      });
    }
  }

  /** A lost convoy may lead to a rescue: that is worth asking about at once. */
  private followUp(entry: PlayerEntry): void {
    const w = this.wanderers.get(entry.id);
    if (!w?.lost) return;
    const { travellerId, until } = w.lost;
    if (this.host.world.now > until) w.lost = null;
    else if (this.isOpen(entry, w) && this.host.liveEvents().some((e) => e.state.kind === 'rescue' && e.state.travellerId === travellerId)) {
      w.lost = null;
      void this.search(entry, w, { kind: 'aftermath', travellerId }, entry.sim);
    }
  }

  private end(entry: PlayerEntry, questId: string, outcome: 'abandoned' | 'expired'): void {
    void this.run(entry, outcome, async () => {
      await this.store.drop(entry.owner!, questId, outcome);
      this.close(entry, questId, outcome);
    });
  }

  private close(entry: PlayerEntry, questId: string, outcome: QuestOutcome): void {
    const list = this.running.get(entry.id);
    const i = list?.findIndex((r) => r.quest.id === questId) ?? -1;
    if (!list || i < 0) return;
    const [{ quest }] = list.splice(i, 1);
    this.host.send(entry.id, { kind: 'questEnded', questId, title: quest.title, outcome });
    this.publish(entry);
  }

  // ------------------------------------------------------------------------- progress

  /** `sharers` are the players with a share in the kill. */
  onKill(sharers: readonly string[], kill: { readonly x: number; readonly z: number; readonly def: { readonly id: string } }): void {
    if (sharers.length === 0) return;
    this.noteHunt(kill, kill.def.id, 'kills');
    for (const id of sharers) {
      this.countStreak(id, kill.def.id);
      for (const r of this.running.get(id) ?? []) {
        const { objective } = r.quest;
        const prey = objective.kind === 'kill' ? objective.monster : objective.kind === 'trace' && r.progress >= objective.steps ? objective.culprit?.monster : null;
        if (prey !== kill.def.id || r.progress >= objective.count || r.until <= this.host.world.now) continue;
        r.progress++;
        this.host.send(id, { kind: 'questProgress', questId: r.quest.id, progress: r.progress, count: objective.count });
        this.saveProgress(this.host.players.get(id)!, r);
      }
    }
  }

  private countStreak(playerId: string, monster: string): void {
    const entry = this.host.players.get(playerId);
    if (!entry?.owner) return;
    const w = this.wandererOf(entry);
    w.streak = w.prey === monster ? w.streak + 1 : 1;
    w.prey = monster;
    if (w.streak % HUNT_STREAK === 0) this.onMoment(entry, { kind: 'hunt', monster });
  }

  onRespawn(entry: PlayerEntry): void {
    const w = this.wanderers.get(entry.id);
    if (!w?.defeat) return;
    const { monster, at } = w.defeat;
    w.defeat = null;
    this.onMoment(entry, { kind: 'defeat', monster }, at);
  }

  /** `monster` is the kind that killed the player, if one did. */
  onDeath(entry: PlayerEntry, at: { readonly x: number; readonly z: number }, monster: string | null): void {
    if (monster) this.noteHunt(at, monster, 'deaths');
    if (entry.owner) this.wandererOf(entry).defeat = monster ? { monster, at: { x: at.x, z: at.z } } : null;
    for (const r of this.running.get(entry.id) ?? []) {
      r.deaths++;
      this.saveProgress(entry, r);
    }
  }

  /** Writes whatever the counters are when the write runs, so a burst of kills costs one or two writes. */
  private saveProgress(entry: PlayerEntry, r: Running): void {
    if (r.savePending) return;
    r.savePending = true;
    void this.run(entry, 'progress', async () => {
      r.savePending = false;
      await this.store.saveProgress(entry.owner!, r.quest.id, r.progress, r.deaths);
    });
  }

  /** Follows the players, ends overdue quests and writes hunting counts. Call once per tick. */
  update(): void {
    const { now } = this.host.world;
    if (now < this.nextCheck) return;
    this.nextCheck = now + CHECK_SECONDS;
    for (const entry of this.host.players.values()) {
      if (!entry.owner || !entry.online) continue;
      this.follow(entry);
      this.followUp(entry);
    }
    for (const [id, list] of this.running) {
      for (const r of list) {
        if (r.until > now) continue;
        const entry = this.host.players.get(id);
        if (entry && !this.expiring.has(r)) {
          this.expiring.add(r);
          this.end(entry, r.quest.id, 'expired');
        }
      }
    }
    if (now >= this.nextFlush) {
      this.nextFlush = now + HUNT_FLUSH_SECONDS;
      this.flushHunts();
    }
  }

  // ------------------------------------------------------------------------- handing in

  turnIn(entry: PlayerEntry, questId: string): string | null {
    const r = this.running.get(entry.id)?.find((x) => x.quest.id === questId);
    if (!r) return 'Bạn không làm việc này';
    const { quest } = r;
    const giver = this.reach(entry, quest.giverId);
    if (typeof giver === 'string') return giver;
    const { objective, reward } = quest;
    const done = objective.kind === 'gather' ? this.inventory.countInBag(entry.id, objective.item) : r.progress;
    if (done < objective.count) return `Việc này chưa xong (${done}/${objective.count})`;
    if (r.until <= this.host.world.now) return 'Việc này đã quá hạn';

    const owner = entry.owner!;
    const opId = randomUUID();
    let begun = false;
    return this.inventory.dealWithNpc(entry, 'quest', opId, async () => {
      // Left before anything was written: the quest simply stays open. After a first attempt the outcome is unknown,
      // so it must be repeated, and the EXP reach the final save, which waits behind this in the queue.
      if (!begun && !this.present(entry)) return null;
      begun = true;
      const state = this.host.stateOf(entry);
      addExp(state, reward.exp);
      const result = await this.store.claim(opId, owner, questId, r.progress, state, giver.trades, giver.nation);
      this.host.grantExp(entry, reward.exp);
      if (reward.items.length > 0) this.host.send(entry.id, { kind: 'lootGained', loot: reward.items, source: 'quest' });
      this.setGold(entry, result.gold, result.goldGained);
      if (result.reputation) this.host.send(entry.id, { kind: 'reputation', ...result.reputation, faction: factionName(result.reputation.faction) });
      this.close(entry, questId, 'claimed');
      return result.items;
    });
  }

  private setGold(entry: PlayerEntry, gold: number, change: number): void {
    if (!this.present(entry)) return;
    this.gold.set(entry.id, gold);
    this.host.send(entry.id, { kind: 'gold', gold, change });
  }

  // ------------------------------------------------------------------------- trade

  private trader(entry: PlayerEntry, giverId: string): QuestGiver | string {
    const giver = this.reach(entry, giverId);
    return typeof giver === 'string' || giver.trades ? giver : 'Ở đây không mua bán';
  }

  market(entry: PlayerEntry, giverId: string): string | null {
    const giver = this.trader(entry, giverId);
    if (typeof giver === 'string') return giver;
    void this.run(entry, 'market', () => this.sendMarket(entry, giver));
    return null;
  }

  private async sendMarket(entry: PlayerEntry, giver: QuestGiver): Promise<void> {
    const stock = await this.store.stockOf(giver.id);
    this.host.send(entry.id, { kind: 'market', giverId: giver.id, goods: TRADABLE_ITEMS.map((i) => ({ item: i.id, stock: Math.round(stock(i.id) * 100) / 100 })) });
  }

  deal(entry: PlayerEntry, giverId: string, side: 'sell' | 'buy', goods: LootRoll, total: number): string | null {
    const giver = this.trader(entry, giverId);
    if (typeof giver === 'string') return giver;
    if (!isTradable(goods.item)) return 'Thứ này không mua bán ở đây';
    if (side === 'sell' && this.inventory.countInBag(entry.id, goods.item) < goods.count) return 'Bạn không có đủ để bán';
    if (side === 'buy' && (this.gold.get(entry.id) ?? 0) < total) return 'Bạn không đủ vàng';
    const opId = randomUUID();
    return this.inventory.dealWithNpc(entry, side, opId, async () => {
      const result = await this.store.deal(opId, entry.owner!, giver.id, side, goods, total);
      this.setGold(entry, result.gold, result.change);
      await this.sendMarket(entry, giver);
      return result.items;
    });
  }

  // ------------------------------------------------------------------------- hunting counts

  private noteHunt(at: { readonly x: number; readonly z: number }, monster: string, what: 'kills' | 'deaths'): void {
    const region = starterZoneAt(at.x, at.z)?.region ?? getRegionAt(at.x, at.z, this.host.config.seed);
    if (!region || !MONSTERS.has(monster)) return;
    const key = huntKey(region, monster);
    const count = this.newHunts.get(key) ?? { region, monster, kills: 0, deaths: 0 };
    count[what]++;
    this.newHunts.set(key, count);
  }

  private huntsOf(region: string, monster: string): HuntRecord {
    const known = this.recentHunts.get(huntKey(region, monster));
    const fresh = this.newHunts.get(huntKey(region, monster));
    return { kills: (known?.kills ?? 0) + (fresh?.kills ?? 0), deaths: (known?.deaths ?? 0) + (fresh?.deaths ?? 0) };
  }

  /** From -1 (hunted out) to 1 (monsters are taking over). */
  pressure(region: string): number {
    return this.pressures.get(region) ?? 0;
  }

  private async readHunts(): Promise<void> {
    await Promise.all([this.refreshTuning(), this.refreshWritings()]);
    this.pressures = new Map((await this.store.regionHunts()).map((h) => [h.region, regionPressure(h)]));
    this.recentHunts = new Map((await this.store.recentHunts()).map((h) => [huntKey(h.region, h.monster), h]));
  }

  private flushHunts(): void {
    const counts = [...this.newHunts.values()];
    this.newHunts = new Map();
    const { uses } = this;
    this.uses = new Map();
    const opId = randomUUID();
    this.queue
      .run(HUNT_KEY, async () => {
        if (counts.length > 0) await this.store.addHunts(opId, counts);
        await this.writerStore.addUses(uses);
        await this.readHunts();
      })
      .catch((err: unknown) => log('error', 'hunting counts lost', { opId, error: errorText(err) }));
  }
}
