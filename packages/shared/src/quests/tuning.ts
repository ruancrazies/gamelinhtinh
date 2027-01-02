/**
 * What the server learns from how quests turned out (`packages/shared/src/quests/tuning.ts`): plain statistics, so every
 * change can be explained. It moves a few numbers inside fixed limits, one small step at a time. Rewards are not among
 * them: pay per monster or item never rises because people gave up. Every account has one vote however often it plays,
 * and nothing moves before enough accounts voted since the last change. All numbers are provisional (tạm).
 */
import { ITEMS, MONSTERS } from '../gameData.ts';

export type TuningKind =
  /** Times the usual number of monsters or items: `amount|kill:slime|10`, the last part being the level band. */
  | 'amount'
  /** Added to a goal's score when a giver picks work: `appeal|gather:nhua_slime`. */
  | 'appeal'
  /** Times the usual time to finish: `time|kill`. */
  | 'time'
  /** Times the usual likelihood that a moment leads to work: `chance|trail`. */
  | 'chance';

export const TUNING_LIMITS: Readonly<Record<TuningKind, { readonly neutral: number; readonly min: number; readonly max: number; readonly step: number }>> = {
  amount: { neutral: 1, min: 0.6, max: 1.3, step: 0.1 },
  appeal: { neutral: 0, min: -0.3, max: 0.3, step: 0.1 },
  time: { neutral: 1, min: 1, max: 2, step: 0.25 },
  chance: { neutral: 1, min: 0.4, max: 1.2, step: 0.2 },
};

/** Where level bands begin. */
export const LEVEL_BANDS = [1, 10, 20, 40, 70, 100, 200, 500] as const;
export const levelBand = (level: number): number => LEVEL_BANDS.filter((b) => b <= level).at(-1) ?? 1;
/** Moments whose likelihood may be learned; the others belong to a story under way. */
export const TUNED_MOMENTS = ['folk', 'convoy', 'hunt', 'defeat', 'chest', 'trail'] as const;

export interface Tuning {
  /** Of the newest change included. */
  readonly revision: number;
  readonly values: ReadonlyMap<string, number>;
}

export const UNTUNED: Tuning = { revision: 0, values: new Map() };

/** The kind of a key, or null when it means nothing. */
export function tuningKind(key: string): TuningKind | null {
  const [kind, subject = '', band, ...rest] = key.split('|');
  const goal = /^(kill|gather):(.+)$/.exec(subject);
  const isGoal = goal !== null && (goal[1] === 'kill' ? MONSTERS.has(goal[2]) : ITEMS.has(goal[2]));
  if (rest.length > 0) return null;
  if (kind === 'amount') return isGoal && LEVEL_BANDS.some((b) => String(b) === band) ? kind : null;
  if (band !== undefined) return null;
  if (kind === 'appeal') return isGoal ? kind : null;
  if (kind === 'time') return subject === 'kill' || subject === 'gather' ? kind : null;
  if (kind === 'chance') return TUNED_MOMENTS.some((m) => m === subject) ? kind : null;
  return null;
}

/** Never outside its limits, whatever is stored. */
function within(kind: TuningKind, value: number): number {
  const { min, max } = TUNING_LIMITS[kind];
  return Math.round(Math.min(max, Math.max(min, value)) * 100) / 100;
}

export function tuned(t: Tuning, kind: TuningKind, subject: string): number {
  return within(kind, t.values.get(`${kind}|${subject}`) ?? TUNING_LIMITS[kind].neutral);
}

// ------------------------------------------------------------------------- learning

/** Fewer accounts than this say nothing. */
export const MIN_ACCOUNTS = 8;
export const LEARN_DAYS = 14;

/** What happened under one key since it last changed. */
export interface Evidence {
  readonly key: string;
  readonly accounts: number;
  /** Mean over accounts of each one's share of good outcomes: finished (amount), in time (time), accepted (appeal, chance). */
  readonly rate: number;
  /** Mean over accounts of times struck down per quest. */
  readonly deaths: number;
}

export interface Lesson {
  readonly key: string;
  readonly before: number;
  readonly after: number;
  readonly because: string;
  readonly evidence: Evidence;
}

const percent = (x: number): string => `${Math.round(x * 100)}%`;

/** A careful reading of a share: pulled towards one half while few have voted, with its standard error. */
function reading(e: Evidence): { low: number; high: number } {
  const n = e.accounts + 2;
  const p = (e.rate * e.accounts + 1) / n;
  const error = Math.sqrt((p * (1 - p)) / n);
  return { low: p - error, high: p + error };
}

/** What to change, given how things went. `average` acceptance is what appeal is measured against. */
export function lessons(evidence: readonly Evidence[], valueOf: (key: string) => number | undefined): Lesson[] {
  const known = evidence.filter((e) => e.accounts >= MIN_ACCOUNTS && tuningKind(e.key));
  const appeals = known.filter((e) => tuningKind(e.key) === 'appeal');
  const voters = appeals.reduce((n, e) => n + e.accounts, 0);
  const average = appeals.reduce((s, e) => s + e.rate * e.accounts, 0) / Math.max(1, voters);
  const out: Lesson[] = [];
  for (const e of known) {
    const kind = tuningKind(e.key)!;
    const { neutral, step } = TUNING_LIMITS[kind];
    const before = within(kind, valueOf(e.key) ?? neutral);
    const [steps, because] = verdict(kind, e, before, average);
    const after = within(kind, before + steps * step);
    if (after !== before) out.push({ key: e.key, before, after, because, evidence: e });
  }
  return out;
}

function verdict(kind: TuningKind, e: Evidence, value: number, average: number): readonly [steps: number, because: string] {
  const { low, high } = reading(e);
  const who = `trong ${e.accounts} người`;
  switch (kind) {
    case 'amount':
      if (high < 0.4) return [-2, `Chỉ ${percent(e.rate)} ${who} làm xong`];
      if (high < 0.7) return [-1, `Chỉ ${percent(e.rate)} ${who} làm xong`];
      if (e.deaths > 2) return [-1, `Mỗi việc gục trung bình ${e.deaths.toFixed(1)} lần, tính ${who}`];
      return low > 0.9 && e.deaths < 0.5 ? [1, `${percent(e.rate)} ${who} làm xong, gần như không ai gục`] : [0, ''];
    case 'time':
      return high < 0.75 ? [1, `${percent(1 - e.rate)} số việc quá hạn, tính ${who}`] : [0, ''];
    case 'appeal':
      // Coming back to the middle takes less than moving away from it.
      if (high < average * (value > 0 ? 1 : 0.6)) return [-1, `Chỉ ${percent(e.rate)} ${who} nhận, trung bình là ${percent(average)}`];
      return low > average * (value < 0 ? 1 : 1.5) ? [1, `${percent(e.rate)} ${who} nhận, trung bình là ${percent(average)}`] : [0, ''];
    case 'chance':
      if (high < 0.3) return [-1, `Chỉ ${percent(e.rate)} ${who} nhận lời`];
      return low > 0.6 ? [1, `${percent(e.rate)} ${who} nhận lời`] : [0, ''];
  }
}

// ------------------------------------------------------------------------- one player's taste

/** Share of offers that go against what was learned, so nobody sees the same kind forever and tastes may change. */
export const EXPLORE = 0.12;
const TASTE_OFFERS = 6;

export interface KindRecord {
  readonly offered: number;
  readonly accepted: number;
}

/** How much more than other work this player likes a kind, -0.2 to 0.2; empty until they turned down or took enough of both. */
export function tasteOf(kill: KindRecord, gather: KindRecord): Readonly<Record<string, number>> {
  if (kill.offered < TASTE_OFFERS || gather.offered < TASTE_OFFERS) return {};
  const lean = Math.min(0.2, Math.max(-0.2, 0.4 * (kill.accepted / kill.offered - gather.accepted / gather.offered)));
  return { kill: lean, gather: 0 - lean };
}
