/**
 * From the game's axes (right-handed, metres, +Y up, north = -Z) to the engines':
 *   UE5    left-handed, centimetres, Z up:  X = x, Y = z, Z = y
 *   Unity  left-handed, metres, Y up:       X = x, Y = y, Z = -z  (north stays north)
 * Angles come in two senses: meshes and characters turn the Three.js way, box colliders the opposite way.
 */
export type Engine = 'unreal' | 'unity';
export type Vec3 = [number, number, number];

const DEG = 180 / Math.PI;
const round = (v: number, d: number): number => Number(v.toFixed(d)) + 0;
const angle = (deg: number): number => round(((((deg + 180) % 360) + 360) % 360) - 180, 3);

export interface Frame {
  engine: Engine;
  /** Engine units per metre. */
  unit: number;
  point(x: number, y: number, z: number): Vec3;
  /** Unit vector, no scaling. */
  dir(x: number, y: number, z: number): Vec3;
  /** Yaw (degrees) of something whose Three.js `rotation.y` is `ry`. */
  yaw(ry: number): number;
  /** Yaw (degrees) of a box collider. */
  colliderYaw(ry: number): number;
  /** Half extents of a box, along the engine's axes. */
  half(w: number, h: number, d: number): Vec3;
  /** Rotation in degrees of a light shining from `toSun`: UE [pitch, yaw, roll], Unity Euler [x, y, z]. */
  light(toSun: Vec3): Vec3;
}

export const FRAMES: Record<Engine, Frame> = {
  unreal: {
    engine: 'unreal',
    unit: 100,
    point: (x, y, z) => [round(x * 100, 1), round(z * 100, 1), round(y * 100, 1)],
    dir: (x, y, z) => [round(x, 5), round(z, 5), round(y, 5)],
    yaw: (ry) => angle(-ry * DEG),
    colliderYaw: (ry) => angle(ry * DEG),
    half: (w, h, d) => [round(w * 100, 1), round(d * 100, 1), round(h * 100, 1)],
    light: ([x, y, z]) => [round(Math.asin(-y) * DEG, 3), angle(Math.atan2(-z, -x) * DEG), 0],
  },
  unity: {
    engine: 'unity',
    unit: 1,
    point: (x, y, z) => [round(x, 3), round(y, 3), round(-z, 3)],
    dir: (x, y, z) => [round(x, 5), round(y, 5), round(-z, 5)],
    yaw: (ry) => angle(-ry * DEG),
    colliderYaw: (ry) => angle(ry * DEG),
    half: (w, h, d) => [round(w, 3), round(h, 3), round(d, 3)],
    light: ([x, y, z]) => [round(Math.asin(y) * DEG, 3), angle(Math.atan2(-x, z) * DEG), 0],
  },
};

/** 16-bit heights: UE stores (v - 32768) / 128 * scaleZ cm around the actor, Unity v / 65535 of the terrain's height. */
export const HEIGHT_MIN = -160;
export const HEIGHT_MAX = 1280;
const SPAN = HEIGHT_MAX - HEIGHT_MIN;
/** Landscape Z scale and Z location (cm) which make `quantize` come out right in UE5. */
export const UE_SCALE_Z = (SPAN * 100 * 128) / 65535;
export const UE_LOCATION_Z = (HEIGHT_MIN * 100) + (32768 / 128) * UE_SCALE_Z;
export const quantize = (h: number): number => Math.max(0, Math.min(65535, Math.round(((h - HEIGHT_MIN) / SPAN) * 65535)));
export const unquantize = (v: number): number => HEIGHT_MIN + (v / 65535) * SPAN;

/** Up to three regions per sample in 32 bits: ids 5+5+5, weights of the first two 8+8 (the third is the rest of 255). */
export function packWeights(ids: readonly number[], weights: readonly number[]): number {
  const [i, j, k] = ids.map((_, n) => n).sort((m, n) => weights[n] - weights[m]);
  const sum = weights[i] + weights[j] + weights[k] || 1;
  const a = Math.round((weights[i] / sum) * 255);
  const b = Math.min(255 - a, Math.round((weights[j] / sum) * 255));
  return (ids[i] | (ids[j] << 5) | (ids[k] << 10) | (a << 15) | (b << 23)) >>> 0;
}

export function unpackWeights(p: number): { ids: [number, number, number]; w: [number, number, number] } {
  const a = (p >>> 15) & 255;
  const b = (p >>> 23) & 255;
  return { ids: [p & 31, (p >>> 5) & 31, (p >>> 10) & 31], w: [a, b, 255 - a - b] };
}
