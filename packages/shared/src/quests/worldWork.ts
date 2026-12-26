/**
 * Work that follows from what happens in the world (`packages/shared/src/quests/worldWork.ts`): escorts, rescues and camps
 * to clear while the event really runs, and investigations of robberies and deaths that really happened. Pure and seeded
 * like `questRules.ts`. Rewards are fixed per kind of work and never depend on what the world remembers (tạm).
 */
import { MONSTERS } from '../gameData.ts';
import { factionName, gangById, travellerById } from '../livingWorld/cast.ts';
import { eventPosition, pointAlong, roadName, type EventKind, type EventState } from '../livingWorld/convoy.ts';
import { DANGEROUS, type PastEvent, type RoadMemory } from '../livingWorld/memory.ts';
import { hashSeed } from '../livingWorld/npcBrain.ts';
import { REGIONS } from '../regions.ts';
import { SeededRNG } from '../rng.ts';
import { isInTown } from '../worldTowns.ts';
import type { QuestGiver } from './givers.ts';
import { say, type LineBook } from './wording.ts';
import { huntExp, objectiveKey, withinReach, whereFrom, type Clue, type ClueLook, type HuntRecord, type Prey, type QuestDraft, type QuestReward } from './questRules.ts';

export interface LiveEvent {
  readonly id: string;
  readonly state: EventState;
}

export interface WorldSituation {
  readonly giver: QuestGiver;
  readonly prey: readonly Prey[];
  readonly level: number;
  readonly seed: number;
  readonly recent: ReadonlySet<string>;
  readonly hunts: (region: string, monster: string) => HuntRecord;
  readonly events: readonly LiveEvent[];
  readonly roads: readonly RoadMemory[];
  /** World time (s). */
  readonly now: number;
  /** Can be walked to. */
  readonly dry: (x: number, z: number) => boolean;
  readonly lines?: LineBook;
}

/** Robbers hit as hard as monsters of this level; nobody weaker is sent against them. */
export const FIGHTER_LEVEL = 10;
/** Givers hear of a camp or of what happened on a road within this distance (m). */
const NEWS_RANGE = 3500;
/** An event about to end is not worth setting out for (s). */
const LEAST_TIME = 120;
const EVENT_SECONDS = 2 * 3600;
const TRACE_SECONDS = 24 * 3600;

const EVENT_PAY: Readonly<Record<EventKind, number>> = { convoy: 70, rescue: 110, camp: 130 };

interface Point {
  readonly x: number;
  readonly z: number;
}
const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.z - b.z);

const isHub = (g: QuestGiver): boolean => g.id.startsWith('hub_');

/** Whether word of this event reaches a giver. */
function concerns(g: QuestGiver, s: EventState, at: Point): boolean {
  const nation = s.travellerId ? travellerById(s.travellerId)!.nation : '';
  return isHub(g) || (nation !== '' && g.nation === nation) || distance(g, at) <= NEWS_RANGE;
}

export function eventDraft(e: LiveEvent, from: QuestGiver, now: number, lines?: LineBook): QuestDraft | null {
  const { state } = e;
  if (state.deadline !== null && state.deadline - now < LEAST_TIME) return null;
  const at = eventPosition(state, now);
  const where = `${state.kind === 'convoy' ? 'Đoàn xe đang' : 'Chỗ đó'} ở ${whereFrom(from, at)}.`;
  const gang = state.gangId ? gangById(state.gangId)!.name : '';
  const who = state.travellerId ? travellerById(state.travellerId)! : null;
  const seed = hashSeed(now, e.id);
  const common = {
    objective: { kind: 'event', eventId: e.id, event: state.kind, count: 1 } as const,
    reward: { exp: 0, gold: EVENT_PAY[state.kind], items: [], reputation: from.nation ? 10 : 0 },
    seconds: EVENT_SECONDS,
    x: Math.round(at.x),
    z: Math.round(at.z),
    region: '',
    scores: {},
  };
  switch (state.kind) {
    case 'convoy': {
      // Who lies in wait is the gang's secret until it strikes.
      const attacked = state.deadline !== null;
      const line = attacked ? say(lines, 'convoy.attacked', { who: who!.name, gang }, seed) : say(lines, 'convoy.escort', { who: who!.name, to: who!.to }, seed);
      return { ...common, title: attacked ? `Cứu đoàn xe của ${who!.name}` : `Hộ tống ${who!.name}`, text: `${line} ${where}`, because: [attacked ? 'đoàn xe đang bị tấn công' : 'đoàn xe đang đi'] };
    }
    case 'rescue':
      return { ...common, title: `Giải cứu ${who!.name}`, text: `${say(lines, 'rescue.captive', { who: who!.name, gang }, seed)} ${where}`, because: ['có người bị bắt'] };
    case 'camp':
      return { ...common, title: `Dẹp trại ${gang}`, text: `${say(lines, 'camp.clear', { gang, road: roadName(state.road) }, seed)} ${where}`, because: ['có trại cướp gần đường'] };
  }
}

/** Events this giver sends people to, the most urgent first. */
export function eventWork(s: WorldSituation): QuestDraft[] {
  if (s.level < FIGHTER_LEVEL) return [];
  const urgency = (e: EventState): number => (e.kind === 'convoy' && e.deadline !== null ? 3 : e.kind === 'rescue' ? 2 : e.kind === 'camp' ? 1 : 0);
  return [...s.events]
    .sort((a, b) => urgency(b.state) - urgency(a.state))
    .filter((e) => concerns(s.giver, e.state, eventPosition(e.state, s.now)) && !s.recent.has(`event:${e.id}`))
    .flatMap((e) => eventDraft(e, s.giver, s.now, s.lines) ?? []);
}

// --------------------------------------------------------------------------- investigations

/** Up to `n` spots that lead away from `from`, each reachable and out in the wild. Fewer when the land does not allow it. */
function trailFrom(from: Point, heading: number, n: number, step: readonly [number, number], dry: WorldSituation['dry'], rng: SeededRNG): Point[] {
  const out: Point[] = [];
  let at = from;
  for (let i = 0; i < n; i++) {
    let next: Point | null = null;
    for (let attempt = 0; attempt < 10 && !next; attempt++) {
      const a = heading + rng.range(-0.5, 0.5) * (1 + attempt * 0.4);
      const d = rng.range(step[0], step[1]);
      const p = { x: Math.round(at.x + Math.sin(a) * d), z: Math.round(at.z + Math.cos(a) * d) };
      if (dry(p.x, p.z) && !isInTown(p.x, p.z, 1.8)) next = p;
    }
    if (!next) return out;
    out.push(next);
    at = next;
  }
  return out;
}

function pathLength(points: readonly Point[]): number {
  let sum = 0;
  for (let i = 1; i < points.length; i++) sum += distance(points[i - 1], points[i]);
  return sum;
}

/** A coin for the walk, more than a letter pays because the way has to be found; EXP as for what lives along it. */
function traceReward(s: WorldSituation, metres: number, met: Prey | undefined, kills: number): QuestReward {
  return {
    exp: met ? huntExp(s.level, met, 3 + metres / 400 + kills) : 15 + s.level,
    gold: Math.round(Math.min(200, 30 + metres / 25 + kills * 6)),
    items: [],
    reputation: s.giver.nation ? 12 : 0,
  };
}

function traceDraft(s: WorldSituation, about: string, clues: readonly Clue[], more: Pick<Extract<QuestDraft['objective'], { kind: 'trace' }>, 'culprit' | 'camp'>, words: { title: string; line: string; because: string }, region: string, met: Prey | undefined): QuestDraft {
  const kills = more.culprit?.count ?? 0;
  const metres = pathLength([s.giver, ...clues, s.giver]);
  return {
    objective: { kind: 'trace', about, stops: clues, steps: clues.length, ...more, count: clues.length + kills },
    title: words.title,
    text: `${words.line} Bắt đầu từ ${whereFrom(s.giver, clues[0])}.`,
    reward: traceReward(s, metres, met, kills),
    seconds: TRACE_SECONDS,
    x: clues[0].x,
    z: clues[0].z,
    region,
    because: [words.because],
    scores: {},
  };
}

function whatHappened(e: PastEvent): string {
  const who = e.travellerId ? travellerById(e.travellerId)!.name : '';
  return e.outcome === 'captured' ? `${who} bị bắt đi ngay trên đường` : e.outcome === 'killed' ? `${who} bị sát hại ngay trên đường` : `Đoàn xe của ${who} bị phục kích trên đường`;
}

/** Tracks a gang from where it struck to where it hides. Finding the hideout brings it out into the open. */
export function roadCase(s: WorldSituation, road: RoadMemory): QuestDraft | null {
  const { last } = road;
  const about = `road:${road.road}`;
  if (!last?.gangId || s.level < FIGHTER_LEVEL || s.recent.has(`trace:${about}`)) return null;
  // Nobody has to look for a gang whose hideout is known.
  if (s.events.some((e) => e.state.gangId === last.gangId && e.state.kind !== 'convoy')) return null;
  const p = pointAlong(road.road, last.at);
  if (!isHub(s.giver) && distance(s.giver, p) > NEWS_RANGE) return null;
  const gang = gangById(last.gangId)!.name;
  const rng = new SeededRNG(hashSeed(s.seed, 'road', road.road));
  const start = { x: Math.round(p.x), z: Math.round(p.z) };
  if (!s.dry(start.x, start.z)) return null;
  for (const side of rng.next() < 0.5 ? [1, -1] : [-1, 1]) {
    const [hollow, den] = trailFrom(start, p.yaw + (Math.PI / 2) * side, 2, [130, 220], s.dry, rng);
    if (!den) continue;
    const clue = (at: Point, look: ClueLook, found: string): Clue => ({ ...at, look, found });
    const clues = [
      clue(start, 'cart', `Vết máu khô và nan hoa gãy: đúng là chỗ này. Một lối mòn mới bị giẫm nát rẽ khỏi đường.`),
      clue(hollow, 'pack', `Một túi hàng bị vứt lại, bên trong có dấu của ${gang}. Dấu chân còn đi tiếp.`),
      clue(den, 'fire', `Khói bếp, tiếng cười nói: đây là chỗ ẩn náu của ${gang}. Hãy về báo tin, hoặc gọi thêm người dẹp chúng.`),
    ];
    const times = road.attacks > 1 ? ` Đoạn đường này đã bị cướp ${road.attacks} lần trong ba ngày qua.` : '';
    return traceDraft(
      s,
      about,
      clues,
      { culprit: null, camp: { gangId: last.gangId, road: road.road, at: last.at } },
      {
        title: `Dấu vết trên đường ${roadName(road.road)}`,
        line: `${whatHappened(last)} ${roadName(road.road)}.${times} Hãy lần theo xem bọn cướp trốn ở đâu, đừng một mình lao vào.`,
        because: road.danger >= DANGEROUS ? 'đường hay bị cướp' : 'vừa có vụ cướp',
      },
      '',
      withinReach(s.prey, s.level)[0],
    );
  }
  return null;
}

/** Deaths in one region that are worth asking about. */
const CASE_DEATHS = 2;

/** Follows up on people killed by monsters: where they fell, where the tracks lead, then the beasts themselves. */
export function beastCase(s: WorldSituation): QuestDraft | null {
  const killers = withinReach(s.prey, s.level)
    .map((prey) => ({ prey, deaths: s.hunts(prey.region, prey.monster).deaths }))
    .filter((k) => k.deaths >= CASE_DEATHS && !s.recent.has(`trace:beast:${k.prey.region}:${k.prey.monster}`))
    .sort((a, b) => b.deaths - a.deaths);
  for (const { prey, deaths } of killers) {
    const def = MONSTERS.get(prey.monster)!;
    const rng = new SeededRNG(hashSeed(s.seed, 'beast', prey.monster));
    const start = prey.spots.filter((p) => s.dry(p.x, p.z));
    if (start.length === 0) continue;
    const first = rng.pick(start);
    const [lair] = trailFrom(first, Math.atan2(first.x - s.giver.x, first.z - s.giver.z), 1, [120, 200], s.dry, rng);
    if (!lair) continue;
    const region = REGIONS[prey.region as keyof typeof REGIONS].name;
    return traceDraft(
      s,
      `beast:${prey.region}:${prey.monster}`,
      [
        { ...first, look: 'pack', found: `Túi hành lý của một người xấu số. Vết cào quanh đó không lẫn vào đâu được: ${def.nameVi}.` },
        { ...lair, look: 'tracks', found: `Dấu chân ${def.nameVi} chồng lên nhau, chúng hay tụ về đây. Phải dẹp bớt thì mới yên.` },
      ],
      { culprit: { monster: prey.monster, count: def.tier <= 2 ? 5 : 3 }, camp: null },
      { title: 'Những người không trở về', line: `Hai ngày qua đã có ${deaths} người gục ở ${region}. Hãy tìm xem vì sao, rồi chấm dứt chuyện này.`, because: 'nhiều người gục ở cùng một vùng' },
      prey.region,
      prey,
    );
  }
  return null;
}

/** At most one event and one investigation: they are what makes the day, not the daily bread. */
export function worldWork(s: WorldSituation): QuestDraft[] {
  const robbed = [...s.roads].sort((a, b) => b.danger - a.danger);
  let trace: QuestDraft | null = null;
  for (const road of robbed) if ((trace = roadCase(s, road))) break;
  return [...eventWork(s).slice(0, 1), ...[trace ?? beastCase(s)].flatMap((d) => d ?? [])];
}

/** Whether offers made a while ago still fit what is going on: nothing that ended, nothing new left out. */
export function stillTrue(standing: ReadonlyArray<Pick<QuestDraft, 'objective'>>, s: WorldSituation): boolean {
  const wanted = eventWork(s)[0];
  const shown = standing.filter((d) => d.objective.kind === 'event').map((d) => objectiveKey(d.objective));
  return wanted ? shown.includes(objectiveKey(wanted.objective)) : shown.length === 0;
}

/** What people say about the roads. */
export function roadTalk(roads: readonly RoadMemory[]): string[] {
  return roads.flatMap((r) => (r.danger >= DANGEROUS && r.attacks > 0 ? [`Đường ${roadName(r.road)} dạo này nguy hiểm lắm, ba ngày đã ${r.attacks} vụ cướp${r.last?.gangId ? `, nghe nói là ${factionName(r.last.gangId)}` : ''}.`] : []));
}
