/**
 * Which work a quest giver offers (`packages/shared/src/quests/questRules.ts`). Pure and seeded: the same situation gives
 * the same offers. Goals come only from what really lives around the giver, each with the reasons that made it win, which
 * are shown to the player and stored for later learning. All numbers are provisional (tạm).
 */
import { GAME_DATA, isActiveNow, isBoss, ITEMS, MAX_SPAWN_TIER, MONSTERS, spawnTable, type MonsterDef } from '../gameData.ts';
import { expToNext, monsterExpReward } from '../leveling.ts';
import type { EventKind } from '../livingWorld/convoy.ts';
import { decide, hashSeed, type Option } from '../livingWorld/npcBrain.ts';
import { REGIONS } from '../regions.ts';
import { SeededRNG } from '../rng.ts';
import { starterZoneAt, starterZoneLevelCap } from '../starterZones.ts';
import { getHubMask, getRegionAt } from '../worldTerrain.ts';
import { isInTown } from '../worldTowns.ts';
import { isTradable, stockCapacity } from './economy.ts';
import type { QuestGiver } from './givers.ts';
import { EXPLORE, levelBand, tuned, UNTUNED, type Tuning } from './tuning.ts';
import { say, type LineBook, type OccasionId } from './wording.ts';

export type QuestObjective =
  | { readonly kind: 'kill'; readonly monster: string; readonly count: number }
  | { readonly kind: 'gather'; readonly item: string; readonly count: number }
  /** Go to a spot (`encounters.ts`); `count` is 1, `found` is what one sees there. */
  | { readonly kind: 'visit'; readonly x: number; readonly z: number; readonly count: number; readonly found: string; readonly look?: ClueLook }
  /**
   * Follow clues from spot to spot (`worldWork.ts`), then deal with the culprit if there is one. `count` is the number
   * of spots plus the kills. Players are only sent the clues they have found.
   */
  | {
      readonly kind: 'trace';
      /** What is being looked into; the same case is not opened twice. */
      readonly about: string;
      readonly stops: readonly Clue[];
      readonly steps: number;
      readonly culprit: { readonly monster: string; readonly count: number } | null;
      /** The trail ends at this gang's hideout. */
      readonly camp: { readonly gangId: string; readonly road: string; readonly at: number } | null;
      readonly count: number;
    }
  /** Help the convoy's side, or beat the gang, in a world event; `count` is 1. The event's end decides. */
  | { readonly kind: 'event'; readonly eventId: string; readonly event: EventKind; readonly count: number };

export type ClueLook = 'cart' | 'fire' | 'pack' | 'tracks';

export interface Clue {
  readonly x: number;
  readonly z: number;
  readonly found: string;
  readonly look: ClueLook;
}

export interface QuestReward {
  readonly exp: number;
  readonly gold: number;
  readonly items: ReadonlyArray<{ readonly item: string; readonly count: number }>;
  /** Standing gained with the giver's nation. */
  readonly reputation: number;
}

/** A piece of work before it is stored and gets an id. */
export interface QuestDraft {
  readonly objective: QuestObjective;
  readonly title: string;
  readonly text: string;
  readonly reward: QuestReward;
  /** Time to finish it once accepted (s). */
  readonly seconds: number;
  /** Where to look for it. */
  readonly x: number;
  readonly z: number;
  readonly region: string;
  readonly because: readonly string[];
  readonly scores: Readonly<Record<string, number>>;
  /** The part of a longer tale this is (`tales.ts`). */
  readonly tale?: TalePart;
}

export interface TalePart {
  readonly id: string;
  /** From 0. */
  readonly step: number;
}

export const MAX_ACTIVE_QUESTS = 3;
export const OFFERS_PER_ASK = 3;
/** An offer nobody took is withdrawn after this long (s), and the giver thinks again. */
export const OFFER_SECONDS = 600;
const QUEST_SECONDS = 24 * 3600;
/** A quest is as hard as its monster's level; this far above the player is refused outright. */
const levelMargin = (level: number): number => 3 + level * 0.12;
/** What a player of this level can be sent after. */
export const withinReach = (prey: readonly Prey[], level: number): Prey[] => prey.filter((p) => p.levelMin <= level + levelMargin(level));

/** Something to hunt near a giver: the nearest places it lives, and the levels it has there. */
export interface Prey {
  readonly monster: string;
  readonly region: string;
  /** All at `distance` from the giver, in different directions. */
  readonly spots: ReadonlyArray<{ readonly x: number; readonly z: number }>;
  readonly distance: number;
  readonly levelMin: number;
  readonly levelMax: number;
}

const SURVEY_RADII = [300, 700, 1200] as const;
const SURVEY_DIRECTIONS = 12;

/** Looks around a giver the way the monster spawner does. Boss monsters are left out: they deserve quests of their own. */
export function surveyPrey(giver: Pick<QuestGiver, 'x' | 'z'>, seed: number): Prey[] {
  const found = new Map<string, Prey & { readonly spots: Array<{ x: number; z: number }> }>();
  for (const distance of SURVEY_RADII) {
    for (let i = 0; i < SURVEY_DIRECTIONS; i++) {
      const a = (i / SURVEY_DIRECTIONS) * Math.PI * 2;
      const x = Math.round(giver.x + Math.sin(a) * distance);
      const z = Math.round(giver.z + Math.cos(a) * distance);
      if (getHubMask(x, z) > 0.05 || isInTown(x, z, 1.6)) continue;
      const ground = getRegionAt(x, z, seed);
      if (!ground) continue;
      const zone = starterZoneAt(x, z);
      const region = zone?.region ?? ground;
      const cap = zone ? starterZoneLevelCap(zone, x, z) : Infinity;
      for (const night of [false, true]) {
        for (const s of spawnTable(region, night, zone !== null)) {
          const def = MONSTERS.get(s.monster)!;
          if (isBoss(def) || def.tier > MAX_SPAWN_TIER || def.levelMin > cap) continue;
          const known = found.get(def.id);
          if (!known) {
            found.set(def.id, { monster: def.id, region, spots: [{ x, z }], distance, levelMin: def.levelMin, levelMax: Math.max(def.levelMin, Math.min(def.levelMax, Math.floor(cap))) });
          } else if (known.distance === distance && known.region === region && known.spots.at(-1)!.x !== x) {
            known.spots.push({ x, z });
          }
        }
      }
    }
  }
  return [...found.values()];
}

/** What happened to one kind of monster in one region lately. */
export interface HuntRecord {
  readonly kills: number;
  /** Players it killed. */
  readonly deaths: number;
}

export interface QuestSituation {
  readonly giver: QuestGiver;
  readonly prey: readonly Prey[];
  readonly level: number;
  readonly seed: number;
  /** Goals (`objectiveKey`) this character has now or had lately: not offered again. */
  readonly recent: ReadonlySet<string>;
  hunts(region: string, monster: string): HuntRecord;
  /** What the giver has in store. */
  stock(item: string): number;
  /** -1 (hunted out) to 1 (monsters are taking over), see `livingWorld/memory.ts`. */
  readonly pressure?: (region: string) => number;
  /** What was learned from how such work turned out, and what this player tends to take (`tuning.ts`). */
  readonly tuning?: Tuning;
  readonly taste?: Readonly<Record<string, number>>;
  /** At most this many offers. */
  readonly limit?: number;
  /** Only this sort of work. */
  readonly kinds?: ReadonlyArray<QuestObjective['kind']>;
  /** Said instead of the giver's usual words. */
  readonly voice?: { readonly kill?: OccasionId; readonly gather?: OccasionId };
  /** More ways to say things. */
  readonly lines?: LineBook;
}

export function objectiveKey(o: QuestObjective): string {
  switch (o.kind) {
    case 'kill':
      return `kill:${o.monster}`;
    case 'gather':
      return `gather:${o.item}`;
    case 'visit':
      return `visit:${o.x}:${o.z}`;
    case 'trace':
      return `trace:${o.about}`;
    case 'event':
      return `event:${o.eventId}`;
  }
}

/** What its owner may see of a goal: clues found so far, and the culprit once all of them are. */
export function visibleGoal(o: QuestObjective, progress: number): QuestObjective {
  if (o.kind !== 'trace') return o;
  const solved = progress >= o.steps;
  return { ...o, about: '', stops: o.stops.slice(0, progress), culprit: solved ? o.culprit : null, camp: solved ? o.camp : null };
}

/** The clue to look for next, if the goal has one. */
export const nextClue = (o: QuestObjective, progress: number): Clue | null => (o.kind === 'trace' ? (o.stops[progress] ?? null) : null);

const DIRECTIONS = ['nam', 'đông nam', 'đông', 'đông bắc', 'bắc', 'tây bắc', 'tây', 'tây nam'];

/** "phía đông bắc, cách chừng 700 m". North is -Z. */
export function whereFrom(from: { x: number; z: number }, to: { x: number; z: number }): string {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const i = Math.round(Math.atan2(dx, dz) / (Math.PI / 4));
  return `phía ${DIRECTIONS[(i + 8) % 8]}, cách chừng ${Math.max(100, Math.round(Math.hypot(dx, dz) / 100) * 100)} m`;
}

/** Average list price of what a monster drops, treasures aside. */
export function dropValue(def: MonsterDef): number {
  let sum = 0;
  for (const d of GAME_DATA.drops) {
    if (d.table === def.dropTable && isTradable(d.item) && d.rate >= 0.1) sum += (d.rate * (d.min + d.max) * ITEMS.get(d.item)!.price) / 2;
  }
  return sum;
}

/** Kills asked for before anything was learned, least and most. */
export const KILLS_BY_TIER: Readonly<Record<number, readonly [number, number]>> = { 1: [6, 10], 2: [5, 8], 3: [4, 7], 4: [3, 6], 5: [2, 4] };
/** Share of the hunted monsters' own EXP a quest adds on top, at most this part of a level. */
const EXP_SHARE = 0.5;
const EXP_LEVEL_CAP = 0.5;
/** Share of the usual drops' list price paid in gold for a hunt. */
const HUNT_GOLD = 0.6;

export const huntExp = (level: number, prey: Prey, kills: number): number =>
  Math.max(1, Math.round(Math.min(monsterExpReward(prey.monster, Math.round((prey.levelMin + prey.levelMax) / 2)) * kills * EXP_SHARE, expToNext(level) * EXP_LEVEL_CAP)));

interface Candidate {
  readonly objective: QuestObjective;
  readonly prey: Prey;
  readonly option: Option<string>;
  readonly line: () => string;
  /** How much it is of the least ever asked for before anything was learned, at most 1. */
  readonly share: number;
  /** What was learned about it: liked (+) or passed over (-). */
  readonly learned: number;
}

type Drop = (typeof GAME_DATA.drops)[number];
/** Goods to ask for, about as many as that many kills leave behind. */
const goodsFrom = (d: Drop, kills: number): number => Math.max(2, Math.round((kills * d.rate * (d.min + d.max)) / 2));
/** What a monster drops often enough to be sent for. */
const goodsOf = (def: MonsterDef): Drop[] => GAME_DATA.drops.filter((d) => d.table === def.dropTable && d.rate >= 0.3 && isTradable(d.item));

/** How many kills, and how many of each of its goods, may be asked for: least and most. */
export function usualWork(monster: string): { readonly kill: readonly [number, number]; readonly goods: ReadonlyArray<{ readonly item: string; readonly count: readonly [number, number] }> } {
  const def = MONSTERS.get(monster)!;
  const [lo, hi] = KILLS_BY_TIER[def.tier] ?? [2, 3];
  return { kill: [lo, hi], goods: goodsOf(def).map((d) => ({ item: d.item, count: [goodsFrom(d, lo), goodsFrom(d, hi)] })) };
}

/** 1 when the player is within the monster's levels, falling to 0 as they outgrow it. */
function levelFit(level: number, p: Prey): number {
  if (level < p.levelMin) return 1 - (0.6 * (p.levelMin - level)) / levelMargin(level);
  if (level <= p.levelMax) return 1;
  return Math.max(0, 1 - (level - p.levelMax) / Math.max(20, p.levelMax));
}

function candidates(s: QuestSituation): Candidate[] {
  const out: Candidate[] = [];
  const { tuning = UNTUNED, taste = {} } = s;
  /** The usual count, adjusted by what was learned. */
  const amount = (key: string, usual: number): number => Math.max(2, Math.round(usual * tuned(tuning, 'amount', `${key}|${levelBand(s.level)}`)));
  const learned = (kind: string, key: string): number => tuned(tuning, 'appeal', key) + (taste[kind] ?? 0);
  const wanted = (kind: QuestObjective['kind']): boolean => !s.kinds || s.kinds.includes(kind);
  for (const prey of withinReach(s.prey, s.level)) {
    const def = MONSTERS.get(prey.monster)!;
    const fit = levelFit(s.level, prey);
    const near: readonly [string, number] = ['ở gần đây', 0.2 * (1 - prey.distance / 1500)];
    const rng = new SeededRNG(hashSeed(s.seed, 'count', def.id));

    const [lo, hi] = KILLS_BY_TIER[def.tier] ?? [2, 3];
    const usual = rng.int(lo, hi);
    const hunt = { kind: 'kill', monster: def.id, count: amount(`kill:${def.id}`, usual) } as const;
    if (wanted('kill') && !s.recent.has(objectiveKey(hunt))) {
      const { kills, deaths } = s.hunts(prey.region, def.id);
      const pressure = s.pressure?.(prey.region) ?? 0;
      const occasion = s.voice?.kill ?? (deaths > 0 ? 'giver.deaths' : pressure > 0.4 ? 'giver.overrun' : kills === 0 ? 'giver.idle' : 'giver.still');
      const facts = { deaths, monster: def.nameVi, region: REGIONS[prey.region as keyof typeof REGIONS].name, place: s.giver.place };
      out.push({
        objective: hunt,
        prey,
        line: () => say(s.lines, occasion, facts, s.seed, def.id),
        share: Math.min(1, hunt.count / lo),
        learned: learned('kill', objectiveKey(hunt)),
        option: {
          choice: objectiveKey(hunt),
          reasons: [
            ['vừa sức người nhận', fit],
            near,
            ['đang giết người qua đường', Math.min(0.6, deaths * 0.2)],
            ['lâu không ai săn', kills === 0 ? 0.25 : 0],
            ['đã bị săn nhiều', -Math.min(0.5, kills / 200)],
            ['quái đang lấn tới', Math.max(0, pressure) * 0.3],
            ['vùng này đã yên', Math.min(0, pressure) * 0.3],
          ],
        },
      });
    }

    for (const d of wanted('gather') ? goodsOf(def) : []) {
      const gather = { kind: 'gather', item: d.item, count: amount(`gather:${d.item}`, goodsFrom(d, usual)) } as const;
      const key = objectiveKey(gather);
      if (s.recent.has(key)) continue;
      const shortage = 1 - Math.min(1, s.stock(d.item) / stockCapacity(d.item));
      const candidate: Candidate = {
        objective: gather,
        prey,
        share: Math.min(1, gather.count / goodsFrom(d, lo)),
        learned: learned('gather', key),
        line: () => say(s.lines, s.voice?.gather ?? (shortage > 0.6 ? 'giver.empty' : 'giver.short'), { item: ITEMS.get(d.item)!.name, monster: def.nameVi }, s.seed, d.item),
        option: { choice: key, reasons: [['vừa sức người nhận', fit * 0.9], near, ['kho đang thiếu', shortage * 0.5]] },
      };
      // the same material from several monsters: keep the one that suits the player best
      const same = out.findIndex((c) => c.option.choice === key);
      if (same < 0) out.push(candidate);
      else if (levelFit(s.level, out[same].prey) < fit) out[same] = candidate;
    }
  }
  return out;
}

function draft(s: Pick<QuestSituation, 'giver' | 'level' | 'seed' | 'tuning'>, c: Pick<Candidate, 'objective' | 'prey' | 'line' | 'share'>, because: readonly string[], scores: Readonly<Record<string, number>>): QuestDraft {
  const { objective: o, prey } = c;
  const def = MONSTERS.get(prey.monster)!;
  const spot = new SeededRNG(hashSeed(s.seed, 'spot', def.id)).pick(prey.spots);
  const nightOnly = isActiveNow(def.activeTime, true) && !isActiveNow(def.activeTime, false);
  const where = `Tìm ở ${whereFrom(s.giver, spot)}${nightOnly ? ', chúng chỉ ra vào ban đêm' : ''}.`;
  const common = { objective: o, text: `${c.line()} ${where}`, seconds: Math.round(QUEST_SECONDS * tuned(s.tuning ?? UNTUNED, 'time', o.kind)), x: spot.x, z: spot.z, region: prey.region, because, scores };
  // Less work than was ever asked for pays no more for each piece of it.
  const reputation = s.giver.nation ? Math.floor((5 + def.tier * 2) * c.share) : 0;
  if (o.kind === 'kill') {
    const core = `loi_ma_cap_${def.tier}`;
    return {
      ...common,
      title: `Diệt ${o.count} ${def.nameVi}`,
      reward: {
        exp: huntExp(s.level, prey, o.count),
        gold: Math.max(5, Math.round(dropValue(def) * o.count * HUNT_GOLD)),
        items: ITEMS.has(core) && c.share >= 1 ? [{ item: core, count: 1 }] : [],
        reputation,
      },
    };
  }
  if (o.kind !== 'gather') throw new Error('Only hunting and gathering are drafted here');
  const item = ITEMS.get(o.item)!;
  const rate = Math.max(0.3, GAME_DATA.drops.find((d) => d.table === def.dropTable && d.item === o.item)?.rate ?? 0.3);
  return {
    ...common,
    title: `Mang về ${o.count} ${item.name}`,
    // Exactly the list price: more than a trader pays, less than a trader asks.
    reward: { exp: huntExp(s.level, prey, o.count / rate), gold: item.price * o.count, items: [], reputation },
  };
}

/** Hunting or gathering with the amount already settled. The line may be empty. */
export const settledWork = (s: Pick<QuestSituation, 'giver' | 'level' | 'seed'>, objective: Extract<QuestObjective, { kind: 'kill' | 'gather' }>, prey: Prey, line: string, because: readonly string[]): QuestDraft =>
  draft(s, { objective, prey, line: () => line, share: 1 }, because, {});

/** Up to `OFFERS_PER_ASK` different pieces of work, best first. Empty when everything around is too strong. */
export function questOffers(s: QuestSituation): QuestDraft[] {
  let pool = candidates(s);
  const out: QuestDraft[] = [];
  while (out.length < (s.limit ?? OFFERS_PER_ASK) && pool.length > 0) {
    const last = out.at(-1)?.objective.kind;
    const explore = new SeededRNG(hashSeed(s.seed, 'explore', out.length)).next() < EXPLORE;
    const options = pool.map((c) => ({
      ...c.option,
      reasons: [
        ...c.option.reasons,
        // three hunts in a row would be dull
        ...(c.objective.kind === last ? [['vừa đưa việc cùng loại', -0.35] as const] : []),
        ...(c.learned === 0 ? [] : [explore ? (['thử đổi món', -c.learned] as const) : ([c.learned > 0 ? 'hay được nhận' : 'hay bị bỏ qua', c.learned] as const)]),
      ],
    }));
    const decision = decide(options, hashSeed(s.seed, 'offer', out.length));
    const chosen = pool.find((c) => c.option.choice === decision.choice)!;
    out.push(draft(s, chosen, decision.because, decision.scores));
    pool = pool.filter((c) => c !== chosen && c.prey.monster !== chosen.prey.monster);
  }
  return out;
}
