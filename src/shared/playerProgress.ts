/** Versioned, runtime-independent serialization for player progression saves. */
import { MAX_LEVEL, expToNext, normalizePlayerProgress, type PlayerProgress } from './leveling.ts';

export const PLAYER_PROGRESS_SAVE_VERSION = 1;

export interface PlayerProgressSave {
  version: number;
  progress: PlayerProgress;
  /** Lifetime EXP shown by Inventory; kept separate from current-level EXP. */
  lifetimeExp: number;
}

export function defaultPlayerProgressSave(): PlayerProgressSave {
  return { version: PLAYER_PROGRESS_SAVE_VERSION, progress: { level: 1, exp: 0 }, lifetimeExp: 0 };
}

export function serializePlayerProgress(progress: PlayerProgress, lifetimeExp = 0): string {
  const safeProgress = normalizePlayerProgress(progress);
  const safeLifetimeExp = Math.max(0, Math.floor(Number.isFinite(lifetimeExp) ? lifetimeExp : 0));
  return JSON.stringify({
    version: PLAYER_PROGRESS_SAVE_VERSION,
    level: safeProgress.level,
    exp: safeProgress.exp,
    lifetimeExp: safeLifetimeExp,
  });
}

/** Returns null for malformed or unsupported data; numeric fields are clamped to valid bounds. */
export function parsePlayerProgress(raw: string): PlayerProgressSave | null {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  if (record.version !== PLAYER_PROGRESS_SAVE_VERSION) return null;
  if (typeof record.level !== 'number' || !Number.isFinite(record.level)) return null;
  if (typeof record.exp !== 'number' || !Number.isFinite(record.exp)) return null;
  if (record.lifetimeExp !== undefined && (typeof record.lifetimeExp !== 'number' || !Number.isFinite(record.lifetimeExp))) return null;

  const level = Math.max(1, Math.min(MAX_LEVEL, Math.floor(record.level)));
  const maxExp = level >= MAX_LEVEL ? 0 : Math.max(0, expToNext(level) - 1);
  const progress = normalizePlayerProgress({
    level,
    exp: Math.max(0, Math.min(maxExp, Math.floor(record.exp))),
  });
  return {
    version: PLAYER_PROGRESS_SAVE_VERSION,
    progress,
    lifetimeExp: Math.max(0, Math.floor(typeof record.lifetimeExp === 'number' ? record.lifetimeExp : 0)),
  };
}
