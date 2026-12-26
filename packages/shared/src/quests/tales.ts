/**
 * Tales: a few pieces of work that belong together (`packages/shared/src/quests/tales.ts`). A language model may propose
 * one, the rules here decide whether it could happen at all, and the administrator whether it does. Goals are things that
 * really live near the giver, in the usual amounts; the reward is worked out like that of any other quest. Numbers are
 * provisional (tạm).
 */
import { MONSTERS } from '../gameData.ts';
import { hashSeed } from '../livingWorld/npcBrain.ts';
import { SeededRNG } from '../rng.ts';
import { walkReward } from './encounters.ts';
import { giverById, type QuestGiver } from './givers.ts';
import { objectiveKey, settledWork, usualWork, whereFrom, withinReach, type ClueLook, type Prey, type QuestDraft } from './questRules.ts';
import { itemName, monsterName, proseProblem } from './wording.ts';

export type TaleGoal =
  | { readonly kind: 'kill'; readonly monster: string; readonly count: number }
  | { readonly kind: 'gather'; readonly monster: string; readonly item: string; readonly count: number }
  /** Go and look at a spot where that monster lives. */
  | { readonly kind: 'visit'; readonly monster: string; readonly look: ClueLook; readonly found: string };

export interface TaleStep {
  readonly goal: TaleGoal;
  readonly title: string;
  readonly line: string;
}

export interface TalePlan {
  readonly title: string;
  readonly giverId: string;
  /** For players from this level on. */
  readonly level: number;
  readonly steps: readonly TaleStep[];
}

export interface Tale extends TalePlan {
  readonly id: string;
}

export const TALE_STEPS = [2, 4] as const;
export const TITLE_LENGTH = [4, 40] as const;
export const TALE_LINE_LENGTH = [40, 280] as const;
const LOOKS: readonly ClueLook[] = ['cart', 'fire', 'pack', 'tracks'];
const HOURS_24 = 24 * 3600;
/** Players this far above a tale's level are past it. */
const outgrown = (level: number): number => level * 2 + 20;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Turns what was proposed into a plan, or says why it cannot be one. `preyOf` tells what lives around a giver. */
export function readTale(raw: unknown, preyOf: (giver: QuestGiver) => readonly Prey[]): { readonly plan: TalePlan } | { readonly problem: string } {
  const no = (problem: string) => ({ problem });
  if (!isRecord(raw) || !Array.isArray(raw.steps)) return no('không đúng định dạng');
  const giver = typeof raw.giverId === 'string' ? giverById(raw.giverId) : undefined;
  if (!giver?.trades) return no('người giao việc không có thật');
  if (raw.steps.length < TALE_STEPS[0] || raw.steps.length > TALE_STEPS[1]) return no(`phải có ${TALE_STEPS[0]} đến ${TALE_STEPS[1]} bước`);
  const prey = preyOf(giver);
  const steps: TaleStep[] = [];
  const seen = new Set<string>();
  let level = 1;
  const cast: string[] = [giver.place, giver.place.replace(/^(Thị trấn|Chợ) /i, '')];

  for (const [i, s] of raw.steps.entries()) {
    const step = `Bước ${i + 1}`;
    if (!isRecord(s) || typeof s.title !== 'string' || typeof s.line !== 'string') return no(`${step}: không đúng định dạng`);
    const { monster, item, count } = s;
    const lives = typeof monster === 'string' ? prey.find((p) => p.monster === monster) : undefined;
    if (!lives) return no(`${step}: quái không sống gần ${giver.place}`);
    level = Math.max(level, lives.levelMin);
    const usual = usualWork(lives.monster);
    const fits = (range: readonly [number, number]): boolean => typeof count === 'number' && Number.isInteger(count) && count >= range[0] && count <= range[1];
    cast.push(monsterName(lives.monster));
    let goal: TaleGoal;
    if (s.kind === 'kill') {
      if (!fits(usual.kill)) return no(`${step}: phải diệt ${usual.kill.join(' đến ')} con`);
      goal = { kind: 'kill', monster: lives.monster, count: count as number };
    } else if (s.kind === 'gather') {
      const wanted = usual.goods.find((g) => g.item === item);
      if (!wanted) return no(`${step}: ${monsterName(lives.monster)} không mang món này`);
      if (!fits(wanted.count)) return no(`${step}: phải lấy ${wanted.count.join(' đến ')} món`);
      cast.push(itemName(wanted.item));
      goal = { kind: 'gather', monster: lives.monster, item: wanted.item, count: count as number };
    } else if (s.kind === 'visit') {
      const look = LOOKS.find((l) => l === s.look);
      if (!look || typeof s.found !== 'string') return no(`${step}: thiếu cảnh vật ở nơi cần tới`);
      goal = { kind: 'visit', monster: lives.monster, look, found: s.found };
    } else return no(`${step}: không có loại việc này`);
    const key = goal.kind === 'gather' ? `gather:${goal.item}` : `${goal.kind}:${goal.monster}`;
    if (seen.has(key)) return no(`${step}: trùng với bước trước`);
    seen.add(key);
    steps.push({ goal, title: s.title, line: s.line });
  }

  if (typeof raw.title !== 'string') return no('không đúng định dạng');
  const texts: Array<readonly [string, string, readonly [number, number]]> = [['Tên chuỗi', raw.title, TITLE_LENGTH]];
  for (const [i, s] of steps.entries()) {
    texts.push([`Bước ${i + 1}, tên`, s.title, TITLE_LENGTH], [`Bước ${i + 1}, lời giao việc`, s.line, TALE_LINE_LENGTH]);
    if (s.goal.kind === 'visit') texts.push([`Bước ${i + 1}, cảnh thấy được`, s.goal.found, TALE_LINE_LENGTH]);
  }
  for (const [what, text, length] of texts) {
    const problem = proseProblem(text, length, cast);
    if (problem) return no(`${what}: ${problem}`);
  }
  return { plan: { title: raw.title, giverId: giver.id, level, steps } };
}

/** What a step asks for, in a few words. */
export function goalText(goal: TaleGoal): string {
  switch (goal.kind) {
    case 'kill':
      return `Diệt ${goal.count} ${monsterName(goal.monster)}`;
    case 'gather':
      return `Mang về ${goal.count} ${itemName(goal.item)}`;
    case 'visit':
      return `Tới xem một chỗ có ${monsterName(goal.monster)}`;
  }
}

export interface TaleSituation {
  readonly giver: QuestGiver;
  readonly prey: readonly Prey[];
  readonly level: number;
  readonly seed: number;
  readonly recent: ReadonlySet<string>;
  readonly dry: (x: number, z: number) => boolean;
  readonly tales: readonly Tale[];
  /** Steps this character has done, by tale; -1 while they are at one. */
  readonly told: ReadonlyMap<string, number>;
}

/** The tale this giver would go on with, and where: one that was begun comes before a new one. */
function nextPart(s: Omit<TaleSituation, 'seed' | 'dry' | 'recent'>): { readonly tale: Tale; readonly step: number } | null {
  const open = s.tales
    .filter((t) => t.giverId === s.giver.id)
    .map((tale) => ({ tale, step: s.told.get(tale.id) ?? 0 }))
    .filter(({ tale, step }) => step >= 0 && step < tale.steps.length && s.level >= tale.level && (step > 0 || s.level <= outgrown(tale.level)));
  return open.find((p) => p.step > 0) ?? open[0] ?? null;
}

/** The next step of a tale as work for this player; null when there is none now. */
export function taleWork(s: TaleSituation): QuestDraft | null {
  const part = nextPart(s);
  if (!part) return null;
  const { tale, step } = part;
  const { goal, title, line } = tale.steps[step];
  const prey = withinReach(s.prey, s.level).find((p) => p.monster === goal.monster);
  if (!prey) return null;
  const because = [`chuyện dài: ${tale.title}`];
  const common = { title: `${title} (${step + 1}/${tale.steps.length})`, tale: { id: tale.id, step } };
  if (goal.kind !== 'visit') {
    const objective = goal.kind === 'kill' ? ({ kind: 'kill', monster: goal.monster, count: goal.count } as const) : ({ kind: 'gather', item: goal.item, count: goal.count } as const);
    if (s.recent.has(objectiveKey(objective))) return null;
    const work = settledWork(s, objective, prey, '', because);
    return { ...work, ...common, text: `${line} ${work.title}.${work.text}` };
  }
  const spots = prey.spots.filter((p) => s.dry(p.x, p.z) && !s.recent.has(`visit:${p.x}:${p.z}`));
  if (spots.length === 0) return null;
  const spot = new SeededRNG(hashSeed(s.seed, 'tale', tale.id)).pick(spots);
  return {
    ...common,
    objective: { kind: 'visit', x: spot.x, z: spot.z, count: 1, found: goal.found, look: goal.look },
    text: `${line} Tìm ở ${whereFrom(s.giver, spot)}.`,
    reward: walkReward(s, 2 * Math.hypot(spot.x - s.giver.x, spot.z - s.giver.z), [prey], s.giver.nation),
    seconds: HOURS_24,
    x: spot.x,
    z: spot.z,
    region: prey.region,
    because,
    scores: {},
  };
}

/** Whether offers made a while ago show the part of a tale that is due, and no other. */
export function taleStillTrue(standing: ReadonlyArray<Pick<QuestDraft, 'tale'>>, s: TaleSituation): boolean {
  const due = taleWork(s)?.tale;
  const shown = standing.flatMap((d) => d.tale ?? []);
  return due ? shown.length === 1 && shown[0].id === due.id && shown[0].step === due.step : shown.length === 0;
}

/** What a tale may be made of around one giver. */
export function taleSetting(giver: QuestGiver, prey: readonly Prey[]) {
  return {
    giverId: giver.id,
    place: giver.place,
    monsters: prey.map((p) => {
      const def = MONSTERS.get(p.monster)!;
      const { kill, goods } = usualWork(p.monster);
      return {
        id: p.monster,
        name: def.nameVi,
        levels: `${p.levelMin}-${p.levelMax}`,
        about: def.description,
        active: def.activeTime,
        kill: { min: kill[0], max: kill[1] },
        goods: goods.map((g) => ({ id: g.item, name: itemName(g.item), min: g.count[0], max: g.count[1] })),
      };
    }),
  };
}
