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
 *  - Vertical altitude `y` rides over a slope-limited conical `C²` terrain envelope:
 *    1) Each node on a world-aligned lattice (`ISLAND_TERRAIN_SMOOTH_STEP = 1536 m`) evaluates
 *       `E(p) = max_{|q - p| <= R} (ground(q) - k * |q - p|)` (`k = 0.115 m/m`, `R = 8192 m`,
 *       clamped at `SEA_LEVEL`), preserving peak heights while guaranteeing a Lipschitz spatial
 *       slope so the island starts rising kilometres before tall peaks without inflating plains.
 *    2) A 4x4 uniform cubic B-spline turns the conical lattice into a `C²` reference surface.
 *    This keeps vertical speed `|vy| <= 1.0 m/s` and vertical acceleration `|ay| <= 0.02 m/s²`
 *    at all times, centres median clearance in `1100–1200 m` with `>= 80%` of time inside
 *    `[900, 1500] m`, may temporarily exceed `1500 m` over valleys while clearing mountain ranges,
 *    and NEVER drops below `900 m`.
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
 * Never drops below `ISLAND_ALTITUDE_MIN`; may temporarily rise above `ISLAND_ALTITUDE_MAX`
 * over valleys/foothills while smoothly clearing tall mountain ranges.
 */
export const ISLAND_ALTITUDE_MIN = 900;
export const ISLAND_ALTITUDE_MAX = 1500;

/** Strict vertical kinematics budgets (m/s and m/s²). */
export const ISLAND_MAX_VERTICAL_SPEED = 1.0;
export const ISLAND_MAX_VERTICAL_ACCEL = 0.02;

/** Minimum horizontal clearance from `TERRAIN_BOUNDS` edges (m). */
export const ISLAND_BOUNDARY_MARGIN = 4000;

/** Base yaw rotation rate (rad/s, ~0.18 deg/s -> ~33 min per revolution). */
export const ISLAND_ROTATION_SPEED = 0.0032;

/** World-aligned lattice spacing (m) for the C² terrain envelope (exact multiple of 32 m macro step). */
export const ISLAND_TERRAIN_SMOOTH_STEP = 1536;
/** Slope limit (m/m) of the conical terrain envelope: guarantees |vy| <= k * v_h + |wave'| <= 1.0 m/s. */
export const ISLAND_ENVELOPE_SLOPE = 0.115;
/** Search radius (m) of the conical envelope: 1000 m peak / 0.115 ~= 8.7 km (clamped to 8192 m). */
export const ISLAND_ENVELOPE_RADIUS = 8192;
/** Sampling spacing (m) inside the conical envelope search disc (exact multiple of 32 m macro step). */
const ENVELOPE_SAMPLE_STEP = 256;
/** Base clearance above the smoothed conical envelope (m), tuned for 1100-1200 m median & >= 900 m floor. */
const ISLAND_ENVELOPE_CLEARANCE = 1105;
/** Gentle altitude wave half-amplitude (m, <= 0.035 m/s vertical contribution). */
const ISLAND_ALT_WAVE_AMP = 50;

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

const ALT_WAVE_W1 = 0.00047;
const ALT_WAVE_W2 = 0.00079;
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

// Pure memoized cache of lattice nodes keyed by (seed, terrainData.isActive).
// Holds ~300 floats across the entire 46 km world; invalidated automatically if seed or terrain source changes.
let envCacheSeed = NaN;
let envCacheBaked = false;
const rawPeakCache = new Map<string, number>();

function ensureEnvCache(seed: number): void {
  const baked = terrainData.isActive;
  if (envCacheSeed === seed && envCacheBaked === baked) return;
  envCacheSeed = seed;
  envCacheBaked = baked;
  rawPeakCache.clear();
}

function sampleRawTerrain(wx: number, wz: number, seed: number): number {
  const cx = Math.max(TERRAIN_BOUNDS.minX, Math.min(TERRAIN_BOUNDS.maxX, wx));
  const cz = Math.max(TERRAIN_BOUNDS.minZ, Math.min(TERRAIN_BOUNDS.maxZ, wz));
  const h = terrainData.isActive
    ? terrainData.sampleMacroHeight(cx, cz)
    : getAnalyticNaturalHeight(cx, cz, seed);
  return h > SEA_LEVEL ? h : SEA_LEVEL;
}

/**
 * Slope-limited conical envelope at lattice node `(ix, iz)`:
 *   E(p) = max_{|q - p| <= R} (ground(q) - ISLAND_ENVELOPE_SLOPE * |q - p|)
 * Preserves sharp peak heights while guaranteeing a Lipschitz spatial slope <= `ISLAND_ENVELOPE_SLOPE`,
 * so the island rises early before tall peaks without inflating plains/foothills.
 */
function rawPeakNode(ix: number, iz: number, seed: number): number {
  const key = `${ix},${iz}`;
  const hit = rawPeakCache.get(key);
  if (hit !== undefined) return hit;

  const cx = ix * ISLAND_TERRAIN_SMOOTH_STEP;
  const cz = iz * ISLAND_TERRAIN_SMOOTH_STEP;
  const r = ISLAND_ENVELOPE_RADIUS;
  const r2 = r * r;
  const slope = ISLAND_ENVELOPE_SLOPE;
  let env = sampleRawTerrain(cx, cz, seed);
  for (let dz = -r; dz <= r; dz += ENVELOPE_SAMPLE_STEP) {
    const rem = r2 - dz * dz;
    const maxDx = Math.floor(Math.sqrt(rem) / ENVELOPE_SAMPLE_STEP) * ENVELOPE_SAMPLE_STEP;
    for (let dx = -maxDx; dx <= maxDx; dx += ENVELOPE_SAMPLE_STEP) {
      const dist = Math.hypot(dx, dz);
      const h = sampleRawTerrain(cx + dx, cz + dz, seed) - slope * dist;
      if (h > env) env = h;
    }
  }
  rawPeakCache.set(key, env);
  return env;
}

/**
 * C²-continuous multi-kilometre terrain envelope elevation at `(x, z)` via 4x4 tensor-product
 * uniform cubic B-spline over the local-peak lattice.
 */
export function smoothGroundElevation(x: number, z: number, seed: number): number {
  ensureEnvCache(seed);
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
    let rowSum = 0;
    for (let dx = -1; dx <= 2; dx++) {
      rowSum += wx[dx + 1] * rawPeakNode(ix0 + dx, iz0 + dz, seed);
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

  // Gentle altitude wave (<= 0.04 m/s vertical contribution) keeping median clearance in 1100-1200 m
  // and >= 80% of 24 h inside [900, 1500] m while never dropping below 900 m over peaks.
  const altWave = ISLAND_ALT_WAVE_AMP * (0.68 * Math.sin(ALT_WAVE_W1 * t + p.phiY1) + 0.32 * Math.sin(ALT_WAVE_W2 * t + p.phiY2));
  const y = smoothGroundElevation(x, z, seed) + ISLAND_ENVELOPE_CLEARANCE + altWave;

  const rotationY = p.rot0 + p.rotDir * (ISLAND_ROTATION_SPEED * t) + ROT_WAVE_AMP * Math.sin(ROT_WAVE_W * t + p.phiRot);

  return { x, y, z, rotationY };
}
