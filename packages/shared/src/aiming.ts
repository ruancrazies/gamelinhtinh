/**
 * Ranged targeting in 3D (Phase 6 follow-up: combat over a multi-layer world).
 *
 * When a spell is cast, the caster's aim is "located" on a target instead of firing a flat line:
 *  - candidates are living targets within range, within `halfYaw` of where the caster looks horizontally and within
 *    `maxPitchOff` of the look pitch vertically (wide on purpose: from a floating platform you can lock on to an
 *    enemy far below while the camera looks ahead);
 *  - the line from the muzzle to the target's chest must be clear of terrain, landmark bodies and colliders;
 *  - the best one (smallest horizontal angle first, then vertical angle, then distance) gives the aim direction,
 *    a full 3D unit vector the projectile flies along.
 * With no candidate the shot follows the look direction (yaw + pitch), so looking down fires downwards.
 *
 * Pure TypeScript: an authoritative server resolves the same aim from the same inputs.
 */
import { chestOf, type CombatTarget } from './combat.ts';
import { segmentClear } from './walkPhysics.ts';

export interface AimRequest {
  /** Muzzle position (the caster's hand). */
  x: number;
  y: number;
  z: number;
  /** Look direction: yaw (0 = +Z, Three.js `atan2(dx, dz)`) and pitch (radians, positive = up). */
  yaw: number;
  pitch: number;
  range: number;
  /** Horizontal half-angle of the lock-on cone (rad). */
  halfYaw: number;
  /** Largest vertical angle between look pitch and target (rad). */
  maxPitchOff: number;
}

export interface AimSolution {
  yaw: number;
  pitch: number;
  /** Unit direction of the shot. */
  dirX: number;
  dirY: number;
  dirZ: number;
  /** Locked target, or null for a free shot along the look direction. */
  target: CombatTarget | null;
  /** Point aimed at (the target's chest, or `range` metres along the look direction). */
  pointX: number;
  pointY: number;
  pointZ: number;
}

/** Hand height of a cast (m): projectiles leave from here, and the aim is solved from here. */
export const MUZZLE_HEIGHT = 1.3;
/** How far in front of the body a projectile appears (m). */
export const MUZZLE_FORWARD = 0.8;

/** Default lock-on cone for projectile spells: 22° either side, up to 65° above or below the look pitch. */
export const PROJECTILE_AIM = { halfYaw: 0.38, maxPitchOff: 1.13 } as const;

function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

function freeShot(req: AimRequest): AimSolution {
  const cp = Math.cos(req.pitch);
  const dirX = Math.sin(req.yaw) * cp;
  const dirY = Math.sin(req.pitch);
  const dirZ = Math.cos(req.yaw) * cp;
  return {
    yaw: req.yaw, pitch: req.pitch, dirX, dirY, dirZ, target: null,
    pointX: req.x + dirX * req.range, pointY: req.y + dirY * req.range, pointZ: req.z + dirZ * req.range,
  };
}

/**
 * Picks the aim for a ranged cast. `blocked(x, y, z)` adds collider checks to the line of sight (terrain and mesh
 * landmarks are always checked through `seed`).
 */
export function solveAim(
  req: AimRequest,
  targets: readonly CombatTarget[],
  seed: number,
  blocked?: (x: number, y: number, z: number) => boolean,
): AimSolution {
  let best: { t: CombatTarget; yaw: number; pitch: number; score: number; dist: number; cx: number; cy: number; cz: number } | null = null;
  for (const t of targets) {
    if (!t.alive) continue;
    const c = chestOf(t);
    const dx = c.x - req.x;
    const dy = c.y - req.y;
    const dz = c.z - req.z;
    const h = Math.hypot(dx, dz);
    const dist = Math.hypot(h, dy);
    if (dist - t.radius > req.range || dist < 0.3) continue;
    const yaw = Math.atan2(dx, dz);
    const pitch = Math.atan2(dy, h);
    // The body widens the cone, so big or close targets are easier to lock
    const body = Math.asin(Math.min(1, t.radius / Math.max(h, t.radius)));
    const yawOff = Math.max(0, Math.abs(wrapAngle(yaw - req.yaw)) - body);
    const pitchOff = Math.abs(pitch - req.pitch);
    if (yawOff > req.halfYaw || pitchOff > req.maxPitchOff) continue;
    const score = yawOff / req.halfYaw + 0.35 * (pitchOff / req.maxPitchOff) + 0.25 * (dist / req.range);
    if (best && score >= best.score) continue;
    // Stop the sight line just short of the target's surface (its own capsule is not an obstacle)
    const k = Math.max(0, (dist - t.radius) / dist);
    if (!segmentClear(req.x, req.y, req.z, req.x + dx * k, req.y + dy * k, req.z + dz * k, seed, blocked)) continue;
    best = { t, yaw, pitch, score, dist, cx: c.x, cy: c.y, cz: c.z };
  }
  if (!best) return freeShot(req);
  const cp = Math.cos(best.pitch);
  return {
    yaw: best.yaw,
    pitch: best.pitch,
    dirX: Math.sin(best.yaw) * cp,
    dirY: Math.sin(best.pitch),
    dirZ: Math.cos(best.yaw) * cp,
    target: best.t,
    pointX: best.cx,
    pointY: best.cy,
    pointZ: best.cz,
  };
}

/** Camera pitch (rad) below which the player is looking up on purpose. */
const SKY_PITCH = -0.15;

/**
 * Free-aim pitch from the third-person camera: the camera's rest pitch fires level, tilting it down fires down.
 * Once the camera looks at the sky (below `SKY_PITCH`) the shot follows it up.
 */
export function lookPitchFromCamera(camPitch: number, restPitch = 0.28): number {
  const level = Math.max(-1.1, Math.min(0.45, -(camPitch - restPitch) * 1.15));
  return camPitch < SKY_PITCH ? Math.min(1.1, level + (SKY_PITCH - camPitch) * 0.7) : level;
}
