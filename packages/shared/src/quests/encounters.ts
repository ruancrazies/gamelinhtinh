/**
 * Work that finds the player (`packages/shared/src/quests/encounters.ts`): a passer-by asks a favour, a chest holds a map,
 * a trail leads off the road. Same promises as `questRules.ts`: pure, seeded, and only about what is really there.
 * An encounter is an invitation, never forced; it is handed in to the nearest person who pays. Numbers are provisional (tạm).
 */
import { MONSTERS } from '../gameData.ts';
import { travellerById } from '../livingWorld/cast.ts';
import { pointAlong } from '../livingWorld/convoy.ts';
import type { RoadMemory } from '../livingWorld/memory.ts';
import { hashSeed } from '../livingWorld/npcBrain.ts';
import { SeededRNG } from '../rng.ts';
import { isInTown } from '../worldTowns.ts';
import { QUEST_GIVERS, type QuestGiver } from './givers.ts';
import { huntExp, objectiveKey, questOffers, withinReach, whereFrom, type ClueLook, type HuntRecord, type Prey, type QuestDraft } from './questRules.ts';
import type { Tuning } from './tuning.ts';
import { say, type Facts, type LineBook, type OccasionId } from './wording.ts';
import { eventDraft, FIGHTER_LEVEL, roadCase, type LiveEvent } from './worldWork.ts';

/** What the player just did. */
export type Moment =
  /** Talked to someone living in a town. */
  | { readonly kind: 'folk' }
  /** Asked a convoy how things are. */
  | { readonly kind: 'convoy'; readonly travellerId: string }
  /** Helped to save a traveller. */
  | { readonly kind: 'rescue'; readonly travellerId: string }
  /** Killed several of one kind in a row. */
  | { readonly kind: 'hunt'; readonly monster: string }
  /** Was struck down by one. */
  | { readonly kind: 'defeat'; readonly monster: string }
  /** Opened a boss chest. */
  | { readonly kind: 'chest' }
  /** Walked far through the wild. */
  | { readonly kind: 'trail' }
  /** Promised to protect a convoy, and its traveller was carried off. */
  | { readonly kind: 'aftermath'; readonly travellerId: string };

export type EncounterSource = Moment['kind'];

/** How likely each moment is to lead to something, when nothing did lately. */
export const ENCOUNTER_CHANCE: Readonly<Record<EncounterSource, number>> = { folk: 0.5, convoy: 0.6, rescue: 1, hunt: 0.5, defeat: 0.4, chest: 0.8, trail: 0.35, aftermath: 1 };
/** Kills of one kind in a row that count as a hunt. */
export const HUNT_STREAK = 6;
/** Distance on foot (m) after which the wild may show a trail. */
export const TRAIL_METRES = 600;
/** Time to answer (s). */
export const ENCOUNTER_SECONDS = 60;
/** How close to the spot counts as having been there (m). */
export const VISIT_RADIUS = 25;
/** How far from a robbery its signs may be noticed (m). */
const ROBBERY_RANGE = 700;
const ERRAND_RANGE: readonly [number, number] = [600, 4500];

interface Point {
  readonly x: number;
  readonly z: number;
}

const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.z - b.z);

/** Where townspeople walk (the streets of Hub City, or a town and its farms), so a talk with one of them is plausible there. */
export const amongFolk = (x: number, z: number): boolean => (x > -210 && x < 140 && Math.abs(z) < 255) || isInTown(x, z, 1.6);

const PEOPLE = QUEST_GIVERS.filter((g) => g.trades);

/** Who pays for work found at a spot. `served` leaves out those across the sea. */
export function nearestPayer(at: Point, served: (g: QuestGiver) => boolean = () => true): QuestGiver | null {
  let best: QuestGiver | null = null;
  for (const g of PEOPLE) if (served(g) && (!best || distance(g, at) < distance(best, at))) best = g;
  return best;
}

/** "Quản sự thị trấn Mercato", without saying the place twice. */
export const nameWithPlace = (g: QuestGiver): string => (g.name.includes(g.place) ? g.name : `${g.name} ${g.place.replace(/^Thị trấn /, '')}`);

export interface EncounterSituation {
  readonly moment: Moment;
  readonly at: Point;
  readonly payer: QuestGiver;
  /** What lives around the spot this is about. */
  readonly prey: readonly Prey[];
  readonly preyOf: (giver: QuestGiver) => readonly Prey[];
  readonly served: (g: QuestGiver) => boolean;
  /** Can be walked to. */
  readonly dry: (x: number, z: number) => boolean;
  readonly level: number;
  readonly seed: number;
  readonly recent: ReadonlySet<string>;
  readonly hunts: (region: string, monster: string) => HuntRecord;
  readonly stock: (item: string) => number;
  readonly tuning?: Tuning;
  readonly lines?: LineBook;
  /** What the world is up to, see `worldWork.ts`. */
  readonly events?: readonly LiveEvent[];
  readonly roads?: readonly RoadMemory[];
  /** World time (s). */
  readonly now?: number;
}

export interface Encounter {
  readonly giverId: string;
  readonly draft: QuestDraft;
  /** The words that start it, without the directions. */
  readonly line: string;
}

const HOURS_24 = 24 * 3600;

/** Pay for going somewhere: a small coin for the walk, and EXP like a few of the monsters along the way. */
export function walkReward(s: { readonly level: number }, metres: number, prey: readonly Prey[], nation: string, generosity = 1): QuestDraft['reward'] {
  const met = withinReach(prey, s.level)[0];
  return {
    exp: met ? huntExp(s.level, met, 2 + metres / 500) : 10 + s.level,
    gold: Math.round(Math.min(150, 10 + metres / 30) * generosity),
    items: [],
    reputation: nation ? Math.round(5 * generosity) : 0,
  };
}

/** Carry word to another town and be paid there. */
function errand(s: EncounterSituation, to: QuestGiver, line: string, because: string, generosity = 1): Encounter | null {
  const objective = { kind: 'visit', x: to.x, z: to.z, count: 1, found: `Tới nơi rồi. Hãy trao thư cho ${nameWithPlace(to)}.` } as const;
  const metres = distance(s.at, to);
  if (metres < 300 || s.recent.has(objectiveKey(objective))) return null;
  const prey = s.preyOf(to);
  const risky = withinReach(prey, s.level).length === 0;
  return {
    giverId: to.id,
    line,
    draft: {
      objective,
      title: `Đưa thư tới ${to.place}`,
      text: `${line} ${to.place} ở ${whereFrom(s.at, to)}.${risky ? ' Quái quanh đó mạnh hơn bạn nhiều, hãy đi theo đường lớn.' : ''}`,
      reward: walkReward(s, metres, prey, to.nation, generosity),
      seconds: HOURS_24,
      x: to.x,
      z: to.z,
      region: prey[0]?.region ?? '',
      because: [because],
      scores: {},
    },
  };
}

interface Story {
  readonly title: string;
  readonly line: string;
  readonly found: string;
  readonly look: ClueLook;
}

const tell = (s: EncounterSituation, id: OccasionId, facts: Facts = {}, monster?: string): string => say(s.lines, id, { ...facts, ...(monster ? { monster: MONSTERS.get(monster)!.nameVi } : {}) }, s.seed, monster);

/** Trails in the wild. `monster` really lives where the trail ends. */
function trailStory(s: EncounterSituation, id: string, deaths: number, rng: SeededRNG): Story {
  const monster = MONSTERS.get(id)!.nameVi;
  const stories: Array<() => Story> = [
    ...(deaths > 0
      ? [() => ({ title: 'Người không trở về', line: `Bên đường có một túi hành lý rách, cạnh đó là dấu chân ${monster}. Gần đây đã có ${deaths} người gục ở vùng này.`, found: `Dấu vết dừng ở đây. Bạn nhặt được vài món đồ của người xấu số, quanh đó đầy dấu chân ${monster}.`, look: 'pack' as const })]
      : []),
    () => ({ title: 'Vệt bánh xe lạ', line: tell(s, 'trail.cart'), found: tell(s, 'found.cart', {}, id), look: 'cart' }),
    () => ({ title: 'Cột khói phía xa', line: tell(s, 'trail.smoke'), found: tell(s, 'found.fire', {}, id), look: 'fire' }),
    () => ({ title: 'Dấu chân lạ', line: tell(s, 'trail.tracks', {}, id), found: tell(s, 'found.tracks', {}, id), look: 'tracks' }),
  ];
  return rng.pick(stories)();
}

/** Go and look at a spot, then report. */
function visit(s: EncounterSituation, storyOf: (monster: string, deaths: number, rng: SeededRNG) => Story, because: string): Encounter | null {
  const rng = new SeededRNG(hashSeed(s.seed, 'visit'));
  const spots = withinReach(s.prey, s.level).flatMap((prey) => prey.spots.map((spot) => ({ prey, ...spot })));
  const open = spots.filter((p) => s.dry(p.x, p.z) && !s.recent.has(`visit:${p.x}:${p.z}`));
  if (open.length === 0) return null;
  const { prey, x, z } = rng.pick(open);
  const story = storyOf(prey.monster, s.hunts(prey.region, prey.monster).deaths, rng);
  return {
    giverId: s.payer.id,
    line: story.line,
    draft: {
      objective: { kind: 'visit', x, z, count: 1, found: story.found, look: story.look },
      title: story.title,
      text: `${story.line} Tìm ở ${whereFrom(s.at, { x, z })}. Xem xong thì báo cho ${nameWithPlace(s.payer)}.`,
      reward: walkReward(s, distance(s.at, { x, z }) + distance({ x, z }, s.payer), [prey], s.payer.nation),
      seconds: HOURS_24,
      x,
      z,
      region: prey.region,
      because: [because],
      scores: {},
    },
  };
}

/** Hunting or gathering as `questRules.ts` would offer it here, in someone else's words. */
function work(s: EncounterSituation, prey: readonly Prey[], kinds: ReadonlyArray<'kill' | 'gather'>, voice: { readonly kill?: OccasionId; readonly gather?: OccasionId }, because: string): Encounter | null {
  const offers = questOffers({ ...s, prey, giver: { ...s.payer, x: s.at.x, z: s.at.z }, kinds, voice });
  if (offers.length === 0) return null;
  const draft = new SeededRNG(hashSeed(s.seed, 'work')).pick(offers);
  const line = draft.text.slice(0, draft.text.indexOf(' Tìm ở '));
  return { giverId: s.payer.id, line, draft: { ...draft, text: `${draft.text} Xong thì tới gặp ${nameWithPlace(s.payer)}.`, because: [because, ...draft.because] } };
}

/** Work out of `worldWork.ts`, told where the player stands. */
function fromWorld(s: EncounterSituation, draft: QuestDraft | null, because: string, opening = ''): Encounter | null {
  if (!draft || s.recent.has(objectiveKey(draft.objective))) return null;
  const text = opening ? `${opening} ${draft.text}` : draft.text;
  return { giverId: s.payer.id, line: opening || draft.title, draft: { ...draft, text: `${text} Xong thì tới gặp ${nameWithPlace(s.payer)}.`, because: [because, ...draft.because] } };
}

/** The payer, as if they stood beside the player. */
const here = (s: EncounterSituation): QuestGiver => ({ ...s.payer, x: s.at.x, z: s.at.z });

function eventOf(s: EncounterSituation, travellerId: string, kind: 'convoy' | 'rescue'): QuestDraft | null {
  const e = s.events?.find((x) => x.state.travellerId === travellerId && x.state.kind === kind);
  return e && s.level >= FIGHTER_LEVEL ? eventDraft(e, here(s), s.now ?? 0, s.lines) : null;
}

/** Signs of a robbery, for someone walking near a road where it happened. */
function robbery(s: EncounterSituation): Encounter | null {
  const { events = [], roads = [], now = 0 } = s;
  for (const road of roads) {
    if (!road.last || distance(s.at, pointAlong(road.road, road.last.at)) > ROBBERY_RANGE) continue;
    const found = fromWorld(s, roadCase({ ...s, giver: here(s), events, roads, now }, road), 'đi ngang qua chỗ bị cướp', 'Bạn thấy đồ đạc vương vãi bên đường.');
    if (found) return found;
  }
  return null;
}

const only = (s: EncounterSituation, monster: string): readonly Prey[] => s.prey.filter((p) => p.monster === monster);

function folkFavour(s: EncounterSituation): Encounter | null {
  const rng = new SeededRNG(hashSeed(s.seed, 'folk'));
  const favour = () =>
    work(s, s.prey, ['kill', 'gather'], { kill: 'folk.hunt', gather: 'folk.gather' }, 'người dân nhờ');
  const letter = () => {
    const [near, far] = ERRAND_RANGE;
    const towns = PEOPLE.filter((g) => s.served(g) && distance(g, s.at) >= near && distance(g, s.at) <= far && withinReach(s.preyOf(g), s.level).length > 0);
    return towns.length > 0 ? errand(s, rng.pick(towns), tell(s, 'folk.letter'), 'người dân nhờ') : null;
  };
  return rng.next() < 0.35 ? (letter() ?? favour()) : (favour() ?? letter());
}

/** The payer in the town a traveller is bound for. */
export function destinationOf(travellerId: string): QuestGiver | null {
  const town = /town_\w+$/.exec(travellerById(travellerId)?.road ?? '')?.[0];
  return PEOPLE.find((g) => g.id === `giver_${town}`) ?? null;
}

/** What comes of a moment; null when nothing here suits the player. */
export function encounter(s: EncounterSituation): Encounter | null {
  const { moment } = s;
  switch (moment.kind) {
    case 'folk':
      return folkFavour(s);
    case 'convoy':
    case 'rescue': {
      const to = destinationOf(moment.travellerId);
      if (!to || !s.served(to)) return null;
      const { name } = travellerById(moment.travellerId)!;
      if (moment.kind === 'convoy' && s.seed % 2 === 0) {
        const escort = fromWorld(s, eventOf(s, moment.travellerId, 'convoy'), 'đoàn xe nhờ', 'Đường này không yên đâu. Bạn đi cùng chúng tôi được không?');
        if (escort) return escort;
      }
      return moment.kind === 'convoy'
        ? errand(s, to, tell(s, 'convoy.news', { who: name }), 'đoàn xe nhờ')
        : errand(s, to, `${name} nắm tay bạn: "Ta nợ bạn một mạng. Hãy mang tin ta còn sống về ${to.place}, họ sẽ hậu tạ."`, 'người được cứu nhờ', 2);
    }
    case 'hunt':
      return work(s, only(s, moment.monster), ['kill'], { kill: 'hunt.streak' }, 'vừa săn liên tiếp');
    case 'defeat':
      return work(s, only(s, moment.monster), ['kill'], { kill: 'defeat.debt' }, 'vừa bị đánh gục');
    case 'chest':
      return visit(s, (m) => ({ title: 'Bản đồ dưới đáy rương', line: tell(s, 'chest.map'), found: `Chỗ đánh dấu là một hố đất đã bị đào bới, quanh đó có dấu chân ${MONSTERS.get(m)!.nameVi}. Có người đến trước bạn rồi.`, look: 'pack' }), 'vừa mở rương');
    case 'aftermath':
      return fromWorld(s, eventOf(s, moment.travellerId, 'rescue'), 'đoàn xe thất thủ', 'Chưa muộn đâu, vẫn còn cứu được!');
    case 'trail':
      return robbery(s) ?? visit(s, (m, deaths, rng) => trailStory(s, m, deaths, rng), 'đi ngang qua dấu lạ');
  }
}

/** What a passer-by says when they want nothing: true things first. */
export function gossip(facts: { readonly payer: QuestGiver | null; readonly hunts: ReadonlyArray<{ readonly monster: string } & HuntRecord>; readonly news: readonly string[]; readonly lines?: LineBook }, seed: number): string {
  const lines = [
    ...facts.news.map((n) => `Bạn nghe tin chưa? ${n}`),
    ...facts.hunts.flatMap((h) => {
      const name = MONSTERS.get(h.monster)?.nameVi;
      if (!name) return [];
      if (h.deaths > 0) return [`Dạo này ${name} hung lắm, hai ngày qua đã có ${h.deaths} người gục vì chúng.`];
      return h.kills >= 20 ? [`Nhờ có người săn ${name} mà đường sá yên hơn hẳn.`] : [];
    }),
  ];
  const rng = new SeededRNG(hashSeed(seed, 'gossip'));
  if (lines.length > 0 && rng.next() < 0.75) return rng.pick(lines);
  return facts.payer && rng.next() < 0.3 ? `Cần việc làm thì hỏi ${nameWithPlace(facts.payer)} xem.` : say(facts.lines, 'folk.smalltalk', {}, seed);
}
