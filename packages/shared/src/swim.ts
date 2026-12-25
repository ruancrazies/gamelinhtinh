/**
 * Swimming: when somebody floats instead of walking, how they move through water, and how long they can hold their
 * breath. Pure TS shared by the server, the client's prediction and QA. The land rules stay in `walkPhysics.ts`.
 */
import { SEA_LEVEL } from './worldTerrain.ts';
import { getTerrainHeight, getWalkableSurfaceHeight } from './terrainMath.ts';
import { meshLandmarks, STEP_UP } from './meshLandmarks.ts';
import { inAirDome } from './undersea.ts';
import type { HorizontalResolver, WalkerState } from './walkPhysics.ts';
import { getWaterSurfaceHeight } from './worldWater.ts';

export const SWIM = {
  /** Deeper than this (m, measured at the feet) you float; shallower than `stand` you find your feet again. */
  float: 1.32,
  stand: 1.2,
  speed: 4.2,
  sprintSpeed: 6.8,
  riseSpeed: 3.6,
  /** Drift towards the surface when idle just below it. */
  buoyancy: 0.6,
  /** Banks up to this far above the water can be climbed from it. */
  climb: 0.9,
  /** Seconds of breath, seconds to get it all back, share of max HP lost per second without. */
  breath: 60,
  recover: 4,
  drownPerSecond: 0.08,
  /** Height of the mouth above the feet. */
  mouth: 1.55,
} as const;

/** Metres of water above a point; 0 or less in the air (above the surface, or under the palace dome). */
export function waterOver(x: number, y: number, z: number): number {
  const depth = getWaterSurfaceHeight(x, z) - y;
  return depth > 0 && y < SEA_LEVEL - 10 && inAirDome(x, y, z) ? -1 : depth;
}

/** The ground under a swimmer. A bridge overhead is not ground. */
export function swimFloor(x: number, z: number, y: number, seed: number): number {
  let base = getWalkableSurfaceHeight(x, z, seed);
  if (base > y + STEP_UP) base = getTerrainHeight(x, z, seed);
  return meshLandmarks.supportHeight(base, x, z, y);
}

/** Moves a swimmer by (dx, dy, dz): stopped by cliffs, walls and roofs, lifted over the seabed, helped onto a low bank. */
export function swimBy(
  s: WalkerState, dx: number, dy: number, dz: number, radius: number, height: number, seed: number,
  colliders: HorizontalResolver | null, inBounds: (x: number, z: number) => boolean,
): void {
  for (const [mx, mz] of [[dx, 0], [0, dz]] as const) {
    if (mx === 0 && mz === 0) continue;
    const [nx, nz] = [s.x + mx, s.z + mz];
    if (!inBounds(nx, nz) || meshLandmarks.blocks(nx, nz, s.y, height)) continue;
    const floor = swimFloor(nx, nz, s.y, seed);
    const surface = getWaterSurfaceHeight(nx, nz);
    const bank = s.y > surface - SWIM.float - 0.3 && floor <= surface + SWIM.climb && surface - floor < SWIM.stand;
    if (floor > s.y + STEP_UP && !bank) continue;
    s.x = nx;
    s.z = nz;
    s.y = Math.max(s.y, floor);
  }
  colliders?.resolveHorizontal(s, radius, height);

  let ny = s.y + dy;
  if (dy > 0) {
    const roof = meshLandmarks.ceiling(s.x, s.z, s.y);
    if (ny + height > roof) ny = Math.max(s.y, roof - height);
    const top = getWaterSurfaceHeight(s.x, s.z) - SWIM.float;
    if (ny > top) ny = Math.max(Math.min(s.y, ny), top);
  }
  s.y = Math.max(ny, swimFloor(s.x, s.z, s.y, seed));
}
