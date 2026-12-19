/**
 * Phase 7A — Deterministic motion of Nghịch Thiên thành (floating citadel).
 *
 * Pure TypeScript (no Three.js, DOM, or file I/O): a headless server and a browser client
 * compute bit-identical poses from `(seed, worldTimeSeconds)`.
 *
 * Trajectory properties:
 *  - Horizontal path `(x, z)` is a seeded sum of four circular epicycles (`C^∞` smooth:
 *    position, velocity, and acceleration are continuous everywhere) whose radii sum inside
 *    `TERRAIN_BOUNDS` with a wide safety margin and whose tangential speeds are bounded in
 *    `[ISLAND_SPEED_MIN, ISLAND_SPEED_MAX]` for every seed and every timestamp.
 *  - Vertical altitude `y` rides over a `C²`-smooth 2D uniform cubic B-spline of the
 *    world macro heightfield (clamped at `SEA_LEVEL`) plus a slow smooth altitude wave,
 *    keeping the island inside `[ISLAND_ALTITUDE_MIN, ISLAND_ALTITUDE_MAX]` above the real
 *    terrain beneath it (including high alpine peaks and deep ocean trenches).
 *  - `rotationY` turns slowly and continuously (`C^∞`), without wrapping discontinuities.
 */
import { SeededRNG } from './rng.ts';
import { TERRAIN_BOUNDS } from './worldGrid.ts';
import { getAnalyticNaturalHeight, SEA_LEVEL } from './worldTerrain.ts';
import { terrainData } from './worldTerrainData.ts';

/** Pose of the floating island in world space (`rotationY` follows Three.js convention). */
export interface IslandPose {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly rotationY: number;
}

/** Default catalog ID for Nghịch Thiên thành. */
export const FLOATING_ISLAND_ID = 'nghich_thien_citadel';

/** Nominal cruise speed (m/s). Scales all horizontal harmonic angular velocities together. */
export const ISLAND_CRUISE_SPEED = 5.4;
/** Guaranteed horizontal speed envelope (m/s). */
export const ISLAND_SPEED_MIN = 3.0;
export const ISLAND_SPEED_MAX = 8.0;

/**
 * Target altitude band above the ground beneath the island (m).
 * Matches Decision #1 (900-1500 m); kept as exported constants for easy tuning.
 */
export const ISLAND_ALTITUDE_MIN = 900;
export const ISLAND_ALTITUDE_MAX = 1500;

/** Minimum horizontal clearance from `TERRAIN_BOUNDS` edges (m). */
export const ISLAND_BOUNDARY_MARGIN = 4000;

/** Base yaw rotation rate (rad/s, ~0.18 deg/s -> ~33 min per revolution). */
export const ISLAND_ROTATION_SPEED = 0.0032;

/** World-aligned grid spacing (m) for the C² cubic B-spline terrain envelope under the island. */
export const ISLAND_TERRAIN_SMOOTH_STEP = 256;

// Four incommensurate epicycle radii (sum = 16919 m <= halfSpan - margin = 19040 m).
const EPICYCLE_RADII = [9200, 5317, 1789, 613] as const;
// Tangential speed shares relative to ISLAND_CRUISE_SPEED:
// min speed >= (1.00 - 0.23 - 0.11 - 0.05) * 5.4 = 3.294 m/s (>= 3 m/s)
// max speed <= (1.00 + 0.23 + 0.11 + 0.05) * 5.4 = 7.506 m/s (<= 8 m/s)
const EPICYCLE_SPEED_SHARE = [1.0, 0.23, 0.11, 0.05] as const;
const EPICYCLE_DIR = [1, -1, 1, -1] as const;

const WORLD_CENTER_X = (TERRAIN_BOUNDS.minX + TERRAIN_BOUNDS.maxX) * 0.5;
const WORLD_CENTER_Z = (TERRAIN_BOUNDS.minZ + TERRAIN_BOUNDS.maxZ) * 0.5;
const MAX_CENTER_OFFSET = 900; // sum(radii) + 900 = 17819 m < 19040 m (margin >= 5221 m)

const ALT_WAVE_W1 = 0.00051;
const ALT_WAVE_W2 = 0.00083;
const ROT_WAVE_W = 0.00073;
const ROT_WAVE_AMP = 0.22;

interface SeededOrbitParams {
  readonly seed: number;
  readonly centerX: number;
  readonly centerZ: number;
  readonly spinSign: number;
  readonly phi: readonly [number, number, number, number];
  readonly phiY1: number;
  readonly phiY2: number;
  readonly rot0: number;
  readonly rotDir: number;
  readonly phiRot: number;
}

let cachedParams: SeededOrbitParams | null = null;

function orbitParams(seed: number): SeededOrbitParams {
  if (cachedParams && cachedParams.seed === seed) return cachedParams;
  const rng = new SeededRNG((seed ^ 0x5f3759df) >>> 0);
  const twoPi = Math.PI * 2;
  const params: SeededOrbitParams = {
    seed,
    centerX: WORLD_CENTER_X + rng.range(-MAX_CENTER_OFFSET, MAX_CENTER_OFFSET),
    centerZ: WORLD_CENTER_Z + rng.range(-MAX_CENTER_OFFSET, MAX_CENTER_OFFSET),
    spinSign: rng.next() < 0.5 ? 1 : -1,
    phi: [
      rng.next() * twoPi,
      rng.next() * twoPi,
      rng.next() * twoPi,
      rng.next() * twoPi,
    ],
    phiY1: rng.next() * twoPi,
    phiY2: rng.next() * twoPi,
    rot0: rng.next() * twoPi,
    rotDir: rng.next() < 0.5 ? 1 : -1,
    phiRot: rng.next() * twoPi,
  };
  cachedParams = params;
  return params;
}

/** Uniform cubic B-spline basis weights for fractional coordinate `t` in `[0, 1)`. */
function bsplineWeights(t: number): readonly [number, number, number, number] {
  const t2 = t * t;
  const t3 = t2 * t;
  const omt = 1 - t;
  return [
    (omt * omt * omt) / 6,
    (3 * t3 - 6 * t2 + 4) / 6,
    (-3 * t3 + 3 * t2 + 3 * t + 1) / 6,
    t3 / 6,
  ];
}

/** Deterministic base elevation at a lattice node, using the always-loaded macro grid when active. */
function sampleLatticeGround(wx: number, wz: number, seed: number): number {
  const cx = Math.max(TERRAIN_BOUNDS.minX, Math.min(TERRAIN_BOUNDS.maxX, wx));
  const cz = Math.max(TERRAIN_BOUNDS.minZ, Math.min(TERRAIN_BOUNDS.maxZ, wz));
  const h = terrainData.isActive
    ? terrainData.sampleMacroHeight(cx, cz)
    : getAnalyticNaturalHeight(cx, cz, seed);
  return h > SEA_LEVEL ? h : SEA_LEVEL;
}

/**
 * C²-continuous terrain reference elevation at `(x, z)` via 4x4 tensor-product uniform cubic B-spline
 * on a world-aligned lattice of spacing `ISLAND_TERRAIN_SMOOTH_STEP`.
 */
export function smoothGroundElevation(x: number, z: number, seed: number): number {
  const step = ISLAND_TERRAIN_SMOOTH_STEP;
  const gx = x / step;
  const gz = z / step;
  const ix0 = Math.floor(gx);
  const iz0 = Math.floor(gz);
  const wx = bsplineWeights(gx - ix0);
  const wz = bsplineWeights(gz - iz0);

  let sum = 0;
  for (let dz = -1; dz <= 2; dz++) {
    const rowW = wz[dz + 1];
    const zPos = (iz0 + dz) * step;
    let rowSum = 0;
    for (let dx = -1; dx <= 2; dx++) {
      rowSum += wx[dx + 1] * sampleLatticeGround((ix0 + dx) * step, zPos, seed);
    }
    sum += rowW * rowSum;
  }
  return sum;
}

/**
 * Pure deterministic pose `{ x, y, z, rotationY }` of the floating island at `worldTimeSeconds`.
 * Identical bit-for-bit on client and headless server for the same `(seed, worldTimeSeconds)`.
 */
export function islandPose(seed: number, worldTimeSeconds: number): IslandPose {
  const p = orbitParams(seed);
  const t = worldTimeSeconds;

  let x = p.centerX;
  let z = p.centerZ;
  for (let i = 0; i < 4; i++) {
    const r = EPICYCLE_RADII[i];
    const w = p.spinSign * EPICYCLE_DIR[i] * ((EPICYCLE_SPEED_SHARE[i] * ISLAND_CRUISE_SPEED) / r);
    const a = w * t + p.phi[i];
    x += r * Math.cos(a);
    z += r * Math.sin(a);
  }

  const altMid = (ISLAND_ALTITUDE_MIN + ISLAND_ALTITUDE_MAX) * 0.5;
  const altHalf = (ISLAND_ALTITUDE_MAX - ISLAND_ALTITUDE_MIN) * 0.5;
  // Keep the smooth altitude wave comfortably inside the band (<= 38% of half-range) so steep peaks
  // and deep ocean trenches under the real 8 m terrain remain strictly inside [MIN, MAX].
  const altWave = altHalf * (0.26 * Math.sin(ALT_WAVE_W1 * t + p.phiY1) + 0.12 * Math.sin(ALT_WAVE_W2 * t + p.phiY2));
  const y = smoothGroundElevation(x, z, seed) + altMid + altWave;

  const rotationY = p.rot0 + p.rotDir * (ISLAND_ROTATION_SPEED * t) + ROT_WAVE_AMP * Math.sin(ROT_WAVE_W * t + p.phiRot);

  return { x, y, z, rotationY };
}
