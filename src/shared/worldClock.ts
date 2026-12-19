/**
 * Shared world clock (Phase 7A) — pure TypeScript (no Three.js, DOM, or Node I/O).
 *
 * Used by both browser clients and headless servers / QA scripts so moving landmarks
 * (such as the Nghịch Thiên floating citadel) evaluate at the exact same world time.
 * Supports freezing and setting an explicit timestamp for deterministic debugging and shots.
 */

/** Fixed UTC epoch (2026-01-01T00:00:00Z) so live clients share the same clock phase. */
export const WORLD_EPOCH_MS = 1767225600000;

let frozen = false;
let frozenSeconds = 0;
let anchorMs = WORLD_EPOCH_MS;
let offsetSeconds = 0;

/** Current world time in seconds (continuous wall-clock time unless frozen). */
export function worldTime(nowMs: number = Date.now()): number {
  if (frozen) return frozenSeconds;
  return offsetSeconds + (nowMs - anchorMs) / 1000;
}

/** Sets world time to `seconds`. Keeps the current frozen/running state without jumping. */
export function setWorldTime(seconds: number, nowMs: number = Date.now()): void {
  offsetSeconds = seconds;
  anchorMs = nowMs;
  if (frozen) frozenSeconds = seconds;
}

/** Freezes or resumes world time seamlessly from its current value. */
export function freezeWorldTime(shouldFreeze: boolean, nowMs: number = Date.now()): void {
  if (shouldFreeze === frozen) return;
  if (shouldFreeze) {
    frozenSeconds = worldTime(nowMs);
    frozen = true;
  } else {
    offsetSeconds = frozenSeconds;
    anchorMs = nowMs;
    frozen = false;
  }
}

/** Advances world time by `dtSeconds` (useful for fixed-step headless simulations while frozen). */
export function advanceWorldTime(dtSeconds: number): void {
  if (frozen) frozenSeconds += dtSeconds;
  else offsetSeconds += dtSeconds;
}

/** True when world time is currently frozen. */
export function isWorldTimeFrozen(): boolean {
  return frozen;
}

/** Restores the default live wall-clock state (epoch = WORLD_EPOCH_MS, unfrozen). */
export function resetWorldClock(): void {
  frozen = false;
  frozenSeconds = 0;
  anchorMs = WORLD_EPOCH_MS;
  offsetSeconds = 0;
}
