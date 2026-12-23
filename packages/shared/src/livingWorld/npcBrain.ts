/**
 * How a story NPC makes up its mind (`packages/shared/src/livingWorld/npcBrain.ts`): every option is scored from named
 * reasons, a little seeded wavering is added, the best one wins. The result can be replayed from its seed and
 * explained afterwards, which is why the reasons are kept.
 */
import { SeededRNG } from '../rng.ts';

/** Temperament, each 0..1. */
export interface Personality {
  readonly trust: number;
  readonly greed: number;
  readonly courage: number;
  readonly cruelty: number;
}

export interface Option<T extends string> {
  readonly choice: T;
  /** What speaks for (+) and against (-) it. */
  readonly reasons: ReadonlyArray<readonly [why: string, weight: number]>;
}

export interface Decision<T extends string> {
  readonly choice: T;
  readonly score: number;
  /** The considerations behind the choice, strongest first. */
  readonly because: readonly string[];
  /** Every option's score, for the log. */
  readonly scores: Readonly<Record<string, number>>;
}

const WAVERING = 0.15;

export function hashSeed(...parts: ReadonlyArray<string | number>): number {
  let h = 2166136261;
  for (const c of parts.join('|')) {
    h ^= c.codePointAt(0)!;
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function decide<T extends string>(options: ReadonlyArray<Option<T>>, seed: number): Decision<T> {
  if (options.length === 0) throw new Error('decide needs at least one option');
  const rng = new SeededRNG(seed);
  const scores: Record<string, number> = {};
  let best = options[0];
  for (const o of options) {
    const sum = o.reasons.reduce((s, [, w]) => s + w, 0) + (rng.next() - 0.5) * 2 * WAVERING;
    scores[o.choice] = Math.round(sum * 100) / 100;
    if (scores[o.choice] > scores[best.choice]) best = o;
  }
  const because = [...best.reasons]
    .filter(([, w]) => w > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([why]) => why);
  return { choice: best.choice, score: scores[best.choice], because, scores };
}
