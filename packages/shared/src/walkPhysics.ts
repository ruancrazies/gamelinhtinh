/**
 * Vertical movement of a walking actor over the multi-layer world (Phase 6).
 *
 * Shared by the client `PlayerController` and headless servers / QA, so both compute the same height for the same
 * inputs. Horizontal pushout against box / cylinder colliders stays in `ColliderGrid`.
 */
import { SCALE_RULES } from './constants.ts';
import {
  landmarkToWorld,
  meshLandmarks,
  STEP_UP,
  worldToLandmark,
  type LandmarkPose,
  type LandmarkPoseMap,
  type SupportSurface,
} from './meshLandmarks.ts';
import { getCaveFloorHeight, getTerrainHeight, getWalkableSurfaceHeight } from './terrainMath.ts';

export { STEP_UP };

export const GRAVITY = 22;
/** Slope check: a probe this far ahead may rise at most `MAX_SLOPE_TAN * probe`. */
export const SLOPE_PROBE = 0.6;
export const MAX_SLOPE_TAN = Math.tan(((SCALE_RULES.maxWalkableSlopeDeg + 6) * Math.PI) / 180);
/** Grounded actors snap down onto a surface up to this far below their feet (walking down slopes / ramps). */
const SNAP_DOWN = 0.35;

export interface WalkerState {
  x: number;
  y: number;
  z: number;
  vy: number;
  grounded: boolean;
  /** Active mesh landmark the walker is standing on (`null` = terrain / bridge / airborne). */
  ridingLandmarkId?: string | null;
  /** Inherited horizontal world velocity carried through the air after leaving a moving platform (m/s). */
  airVx?: number;
  airVz?: number;
  /** Instantaneous 3D world velocity of the moving platform under the walker's feet (m/s, translation + rotation). */
  platformVx?: number;
  platformVy?: number;
  platformVz?: number;
}

/** Surface (height + landmark ID) an actor with feet at `footY` stands on at (x, z). */
export function supportSurface(
  x: number,
  z: number,
  footY: number,
  seed: number,
  poses?: LandmarkPoseMap,
): SupportSurface {
  return meshLandmarks.supportSurface(getWalkableSurfaceHeight(x, z, seed), x, z, footY, poses);
}

/** Surface height an actor with feet at `footY` stands on at (x, z): terrain, bridges and mesh-landmark layers. */
export function supportHeight(
  x: number,
  z: number,
  footY: number,
  seed: number,
  poses?: LandmarkPoseMap,
): number {
  return meshLandmarks.supportHeight(getWalkableSurfaceHeight(x, z, seed), x, z, footY, poses);
}

/**
 * Carries a grounded walker rigidly from landmark pose `from` to pose `to` (both translation and Y rotation),
 * and records the point's 3D world velocity (`platformVx/Vy/Vz`) when `dt > 0` so momentum is inherited if
 * the walker jumps, dodges, or steps off a ledge.
 * Returns the yaw delta `to.rotationY - from.rotationY` so callers can rotate avatar & camera facing with the island.
 */
export function carryWithPose(s: WalkerState, from: LandmarkPose, to: LandmarkPose, dt = 0): number {
  if (!s.grounded) return 0;
  if (from.x === to.x && from.y === to.y && from.z === to.z && from.rotationY === to.rotationY) {
    s.platformVx = 0;
    s.platformVy = 0;
    s.platformVz = 0;
    return 0;
  }
  const oldX = s.x;
  const oldY = s.y;
  const oldZ = s.z;
  const local = worldToLandmark(from, oldX, oldY, oldZ);
  const next = landmarkToWorld(to, local.x, local.y, local.z);
  s.x = next.x;
  s.y = next.y;
  s.z = next.z;
  if (dt > 1e-6) {
    s.platformVx = (s.x - oldX) / dt;
    s.platformVy = (s.y - oldY) / dt;
    s.platformVz = (s.z - oldZ) / dt;
  }
  return to.rotationY - from.rotationY;
}

/**
 * Carries a grounded walker by the most recent pose step (`prevPose -> pose`) of the moving landmark it stands on,
 * updating `platformVx/Vy/Vz` using the landmark's exact step duration (or `fallbackDt`).
 * Returns the yaw delta `deltaRotationY` (0 when on ground, airborne, or on a static landmark).
 */
export function carryOnMovingLandmark(s: WalkerState, fallbackDt = 0): number {
  if (!s.grounded) return 0;
  if (!s.ridingLandmarkId) {
    s.platformVx = 0;
    s.platformVy = 0;
    s.platformVz = 0;
    return 0;
  }
  const prev = meshLandmarks.prevPoseOf(s.ridingLandmarkId);
  const curr = meshLandmarks.poseOf(s.ridingLandmarkId);
  if (!prev || !curr) {
    s.platformVx = 0;
    s.platformVy = 0;
    s.platformVz = 0;
    return 0;
  }
  const poseDt = meshLandmarks.poseStepDt(s.ridingLandmarkId);
  return carryWithPose(s, prev, curr, poseDt > 1e-6 ? poseDt : fallbackDt);
}

/**
 * Applies inherited airborne horizontal velocity (`airVx`, `airVz`) when `!s.grounded`, respecting walls & colliders.
 * Call before or combined with horizontal input on ticks when the walker is already airborne.
 */
export function stepAirMomentum(
  s: WalkerState,
  dt: number,
  radius: number,
  height: number,
  seed: number,
  colliders: HorizontalResolver | null,
  canStand: (x: number, z: number) => boolean = () => true,
  poses?: LandmarkPoseMap,
): void {
  if (s.grounded) return;
  const ax = (s.airVx ?? 0) * dt;
  const az = (s.airVz ?? 0) * dt;
  if (ax === 0 && az === 0) return;
  moveHorizontal(s, ax, az, radius, height, seed, colliders, canStand, poses);
}

/**
 * Whether an actor standing at its current position may step horizontally by (dx, dz): the rise over a short probe
 * must stay within the walk limit, and the target must not be inside a landmark's body. Airborne actors only check
 * the body (they pass over slopes).
 */
export function canStep(
  s: WalkerState,
  dx: number,
  dz: number,
  height: number,
  seed: number,
  poses?: LandmarkPoseMap,
): boolean {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return true;
  if (meshLandmarks.blocks(s.x + dx, s.z + dz, s.y, height, poses)) return false;
  if (!s.grounded) return true;
  const px = s.x + (dx / len) * SLOPE_PROBE;
  const pz = s.z + (dz / len) * SLOPE_PROBE;
  if (meshLandmarks.blocks(px, pz, s.y, height, poses)) return false;
  const rise = supportHeight(px, pz, s.y, seed, poses) - supportHeight(s.x, s.z, s.y, seed, poses);
  return rise / SLOPE_PROBE <= MAX_SLOPE_TAN;
}

/**
 * True when the world point is inside solid ground: below the terrain, or inside a mesh landmark's body.
 * Bridge decks are not solid (you can shoot under a bridge). Used for projectiles and line of sight.
 */
export function isWorldSolid(
  x: number,
  y: number,
  z: number,
  seed: number,
  poses?: LandmarkPoseMap,
): boolean {
  if (y < (getCaveFloorHeight(x, z) ?? getTerrainHeight(x, z, seed)) - 0.05) return true;
  for (const s of meshLandmarks.samplesAt(x, z, poses)) {
    if (y >= s.solidBottom && y <= s.solidTop) return true;
  }
  return false;
}

/**
 * Line of sight between two points, sampled every `step` metres: false as soon as a sample is inside the world
 * (`isWorldSolid`) or `blocked(x, y, z)` (colliders) says so. The end points themselves are not tested.
 */
export function segmentClear(
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  seed: number,
  blocked?: (x: number, y: number, z: number) => boolean,
  step = 0.5,
  poses?: LandmarkPoseMap,
): boolean {
  const d = Math.hypot(bx - ax, by - ay, bz - az);
  const n = Math.max(1, Math.ceil(d / step));
  for (let i = 1; i < n; i++) {
    const k = i / n;
    const x = ax + (bx - ax) * k;
    const y = ay + (by - ay) * k;
    const z = az + (bz - az) * k;
    if (isWorldSolid(x, y, z, seed, poses) || blocked?.(x, y, z)) return false;
  }
  return true;
}

/** Anything that pushes a capsule out of solid colliders (`ColliderGrid`). */
export interface HorizontalResolver {
  resolveHorizontal(pos: { x: number; y: number; z: number }, radius: number, height: number): void;
}

/**
 * Moves an actor horizontally by (dx, dz), one axis at a time so it slides along walls, slopes and water edges.
 * `canStand` adds caller rules (world bounds, deep water); colliders then push the capsule out.
 */
export function moveHorizontal(
  s: WalkerState,
  dx: number,
  dz: number,
  radius: number,
  height: number,
  seed: number,
  colliders: HorizontalResolver | null,
  canStand: (x: number, z: number) => boolean = () => true,
  poses?: LandmarkPoseMap,
): void {
  if (canStand(s.x + dx, s.z) && canStep(s, dx, 0, height, seed, poses)) s.x += dx;
  if (canStand(s.x, s.z + dz) && canStep(s, 0, dz, height, seed, poses)) s.z += dz;
  colliders?.resolveHorizontal(s, radius, height);
}

/**
 * Advances gravity, landing, ledges and ceilings by `dt`. Set `jumpSpeed` > 0 to start a jump (only when grounded).
 * Returns the support height under the actor after the step, and updates `s.ridingLandmarkId`.
 */
export function stepVertical(
  s: WalkerState,
  dt: number,
  seed: number,
  height: number,
  jumpSpeed = 0,
  poses?: LandmarkPoseMap,
): number {
  let jumpedThisStep = false;
  if (jumpSpeed > 0 && s.grounded) {
    const pvx = s.platformVx ?? 0;
    const pvy = s.platformVy ?? 0;
    const pvz = s.platformVz ?? 0;
    // `carryOnMovingLandmark` already moved `s.y` by `pvy * dt` for this tick; subtract it once so
    // the jump integrates cleanly relative to the moving surface without double-counting `pvy * dt`.
    s.y -= pvy * dt;
    s.vy = jumpSpeed + pvy;
    s.airVx = pvx;
    s.airVz = pvz;
    s.grounded = false;
    s.ridingLandmarkId = null;
    jumpedThisStep = true;
  }
  const ground = supportSurface(s.x, s.z, s.y, seed, poses);
  if (!s.grounded) {
    s.vy -= GRAVITY * dt;
    let ny = s.y + s.vy * dt;
    if (s.vy > 0) {
      const ceil = meshLandmarks.ceiling(s.x, s.z, s.y, poses);
      if (ny + height > ceil) {
        ny = Math.max(s.y, ceil - height);
        s.vy = 0;
      }
    }
    // Landing: the highest surface we passed through or reached during this step (skip landing on the jump-off tick)
    const descending = !jumpedThisStep && s.vy <= (s.platformVy ?? 0);
    const landing = descending ? supportSurface(s.x, s.z, Math.max(s.y, ny), seed, poses) : ground;
    if (!jumpedThisStep && ny <= landing.y) {
      s.y = landing.y;
      s.vy = 0;
      s.grounded = true;
      s.ridingLandmarkId = landing.landmarkId;
      s.airVx = 0;
      s.airVz = 0;
      if (landing.landmarkId === null) {
        s.platformVx = 0;
        s.platformVy = 0;
        s.platformVz = 0;
      }
    } else {
      s.y = ny;
      s.ridingLandmarkId = null;
    }
    return landing.y;
  }
  if (ground.y < s.y - SNAP_DOWN) {
    s.grounded = false; // walked / dodged off a ledge: inherit moving-platform velocity
    s.vy = s.platformVy ?? 0;
    s.airVx = s.platformVx ?? 0;
    s.airVz = s.platformVz ?? 0;
    s.ridingLandmarkId = null;
    return ground.y;
  }
  s.y = ground.y;
  s.ridingLandmarkId = ground.landmarkId;
  s.airVx = 0;
  s.airVz = 0;
  if (ground.landmarkId === null) {
    s.platformVx = 0;
    s.platformVy = 0;
    s.platformVz = 0;
  }
  return ground.y;
}
