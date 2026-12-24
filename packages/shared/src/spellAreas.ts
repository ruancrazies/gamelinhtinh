/** Geometry and timing helpers for area spells, shared by the simulation and the client's effects. */
import { DEFAULT_BODY_HEIGHT, type AttackerId, type CombatTarget } from './combat.ts';
import type { AreaDef, AreaPhase, SpellRule, SpellTier } from './spells.ts';

/** How far above or below its ground point an area reaches (m). */
const AREA_HEIGHT = 5;

export interface SpellAreaState<Stats = unknown> {
  readonly id: string;
  readonly casterId: AttackerId;
  readonly spell: SpellRule;
  readonly tier: SpellTier;
  readonly stats: Stats;
  x: number;
  y: number;
  z: number;
  readonly dirX: number;
  readonly dirZ: number;
  /** Seconds since it appeared, or since the trap was set off. */
  age: number;
  /** Traps wait until somebody steps in. */
  armed: boolean;
  trapLeft: number;
  readonly pulses: readonly { readonly at: number; readonly phase: AreaPhase }[];
  next: number;
  /** Targets already hit (`line`, `once`). */
  readonly hit: Set<string>;
  /** Seconds each target has stayed inside (`dwellStun`, `edgeStun`). */
  readonly dwell: Map<string, number>;
}

export interface SpellWallState {
  readonly id: string;
  readonly casterId: AttackerId;
  readonly spell: SpellRule;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Direction the wall faces. */
  readonly dirX: number;
  readonly dirZ: number;
  readonly halfWidth: number;
  readonly height: number;
  left: number;
  hp: number;
}

export function areaPulses(area: AreaDef): { at: number; phase: AreaPhase }[] {
  return area.phases
    .flatMap((phase) => Array.from({ length: phase.count ?? 1 }, (_, i) => ({ at: phase.at + i * (phase.every ?? 0), phase })))
    .sort((a, b) => a.at - b.at);
}

/** Seconds from the start of an area to its last effect. */
export function areaDuration(area: AreaDef): number {
  if (area.shape === 'line') return (area.length ?? 0) / (area.speed ?? 1);
  return areaPulses(area).at(-1)?.at ?? 0;
}

function heightOk(y: number, t: CombatTarget): boolean {
  const ty = t.y ?? y;
  return ty - y < AREA_HEIGHT && y - (ty + (t.height ?? DEFAULT_BODY_HEIGHT)) < AREA_HEIGHT * 0.4;
}

export function inArea(area: AreaDef, a: { x: number; y: number; z: number; dirX: number; dirZ: number }, radius: number, t: CombatTarget): boolean {
  const dx = t.x - a.x;
  const dz = t.z - a.z;
  const d = Math.hypot(dx, dz);
  if (d - t.radius > radius || !heightOk(a.y, t)) return false;
  if (area.shape !== 'cone' || d <= t.radius) return true;
  const angle = Math.acos(Math.max(-1, Math.min(1, (dx * a.dirX + dz * a.dirZ) / d)));
  return angle <= (area.arc ?? Math.PI) / 2 + Math.asin(Math.min(1, t.radius / d));
}

/** Is `t` touched by a line spell whose front moved from `from` to `to` metres? */
export function inLine(area: AreaDef, a: { x: number; y: number; z: number; dirX: number; dirZ: number }, from: number, to: number, t: CombatTarget): boolean {
  const dx = t.x - a.x;
  const dz = t.z - a.z;
  const along = dx * a.dirX + dz * a.dirZ;
  const side = Math.abs(dx * a.dirZ - dz * a.dirX);
  return along + t.radius >= from && along - t.radius <= to && side <= area.radius + t.radius && Math.abs((t.y ?? a.y) - a.y) < AREA_HEIGHT * 1.6;
}

/** Does the segment cross the wall? `y` is the height of the moving thing. */
export function crossesWall(w: SpellWallState, x0: number, z0: number, x1: number, z1: number, y: number): boolean {
  if (y > w.y + w.height || y < w.y - 1.5) return false;
  const d0 = (x0 - w.x) * w.dirX + (z0 - w.z) * w.dirZ;
  const d1 = (x1 - w.x) * w.dirX + (z1 - w.z) * w.dirZ;
  if (d0 > 0 === d1 > 0) return false;
  const k = d0 / (d0 - d1);
  const side = (x0 + (x1 - x0) * k - w.x) * w.dirZ - (z0 + (z1 - z0) * k - w.z) * w.dirX;
  return Math.abs(side) <= w.halfWidth;
}
