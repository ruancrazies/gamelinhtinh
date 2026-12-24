/** Living human-like face with a closed mouth; the lower jaw is its own piece and opens. */
import type { Texel } from './bake.ts';
import { both, headPoint, SIDES, tilt, type HeadFrame } from './kit.ts';
import { add, ball, capsule, ellipsoid, fbm, mix3, mul, smooth, tube, type Chart, type Shape, type V3 } from './sculpt.ts';

export interface FaceOptions {
  /** 1 = ordinary man; higher is heavier. */
  readonly brow?: number;
  readonly jaw?: number;
  readonly nose?: number;
  /** Wrinkled, flat nose of a brute. */
  readonly snub?: boolean;
  readonly cheeks?: number;
}

export function faceShapes(h: HeadFrame, o: FaceOptions = {}): { head: Shape[]; jaw: Shape[] } {
  const P = (x: number, y: number, z: number): V3 => headPoint(h, [x, y, z]);
  const S = (x: number, y: number, z: number): V3 => mul([x, y, z], h.size);
  const k = h.size;
  const [brow, jw, ns, ck] = [o.brow ?? 1, o.jaw ?? 1, o.nose ?? 1, o.cheeks ?? 1];
  const head: Shape[] = [
    ellipsoid('head', P(0, 0.19, -0.05), S(0.29, 0.31, 0.37), 0.05 * k),
    ellipsoid('head', P(0, -0.03, 0.1), S(0.235, 0.27, 0.235), 0.1 * k),
    ellipsoid('head', P(0, -0.17, 0.2), S(0.13, 0.08, 0.135), 0.08 * k),
    ...both((_, m) => [
      ellipsoid('head', m(P(0.165, -0.07, 0.2)), S(0.07 * ck, 0.055 * ck, 0.085), 0.07 * k, tilt(m, [0, 0.5, 0.2])),
      capsule('head', m(P(0.035, 0.085, 0.31)), m(P(0.2, 0.105, 0.21)), 0.04 * brow * k, 0.038 * brow * k, 0.05 * k),
      ellipsoid('head', m(P(0.115, 0.015, 0.33)), S(0.078, 0.043, 0.075), 0.03 * k, tilt(m, [0, 0.3, -0.1]), true),
      // eyelids
      capsule('head', m(P(0.06, 0.045, 0.288)), m(P(0.165, 0.042, 0.255)), 0.02 * k, 0.018 * k, 0.015 * k),
      capsule('head', m(P(0.065, -0.03, 0.275)), m(P(0.16, -0.028, 0.245)), 0.017 * k, 0.017 * k, 0.02 * k),
      ellipsoid('head', m(P(0.04 * ns, -0.115, 0.355)), S(0.032 * ns, 0.026 * ns, 0.035), 0.02 * k),
    ]),
    capsule('head', P(0, 0.05, 0.31), P(0, o.snub ? -0.07 : -0.09, o.snub ? 0.375 : 0.41), 0.027 * ns * k, 0.036 * ns * k, 0.035 * k),
    ellipsoid('head', P(0, -0.205, 0.3), S(0.085, 0.026, 0.05), 0.035 * k),
  ];
  const jaw: Shape[] = [
    ...both((_, m) => [
      capsule('jaw', m(P(0.19, -0.08, 0.01)), m(P(0.175 * jw, -0.28, 0.06)), 0.055 * k, 0.062 * jw * k, 0.05 * k),
      capsule('jaw', m(P(0.175 * jw, -0.28, 0.06)), m(P(0.06 * jw, -0.395, 0.25)), 0.062 * jw * k, 0.06 * jw * k, 0.05 * k),
    ]),
    ellipsoid('jaw', P(0, -0.33, 0.12), S(0.17 * jw, 0.09, 0.19), 0.06 * k),
    ellipsoid('jaw', P(0, -0.4, 0.28), S(0.08 * jw, 0.055, 0.055), 0.05 * k),
    ellipsoid('jaw', P(0, -0.262, 0.295), S(0.076, 0.026, 0.045), 0.03 * k),
  ];
  return { head, jaw };
}

export const faceEyes = (h: HeadFrame, r = 0.056): Chart[] =>
  SIDES.map(([, m]) => ball(m(headPoint(h, [0.115, 0.012, 0.238])), r * h.size, m([0.1, -0.02, 1]), [['head', 1]], 'eye', { seg: 9, rings: 6 }));

/** Shades sockets (unless `eyes` is off), lips and stubble over a skin texel. `lip` is the lip colour. */
export function faceTint(h: HeadFrame, p: V3, t: Texel, lip: V3, stubble: V3 | null = null, eyes = true): Texel {
  const k = h.size;
  const [x, y, z] = [Math.abs(p[0] - h.at[0]) / k, (p[1] - h.at[1]) / k, (p[2] - h.at[2]) / k];
  if (z < -0.02) return t;
  const eye = Math.hypot((x - 0.115) / 1.5, y - 0.012);
  const mouth = smooth(0.105, 0.075, x) * smooth(0.036, 0.02, Math.abs(y + 0.235)) * smooth(0.2, 0.25, z);
  const line = smooth(0.12, 0.09, x) * smooth(0.012, 0.004, Math.abs(y + 0.233));
  let c = eyes ? mul(t.c, 0.45 + 0.55 * smooth(0.028, 0.06, eye)) : t.c;
  if (stubble) {
    const s = smooth(-0.12, -0.2, y + 0.06 * Math.abs(x - 0.1)) * (0.5 + 0.5 * fbm(p[0] * 300, p[1] * 300, p[2] * 300, 2));
    c = mix3(c, stubble, s * 0.55 * (1 - mouth));
  }
  c = mix3(c, lip, mouth * 0.6);
  return { ...t, c: mul(c, 1 - line * 0.6), rough: t.rough - mouth * 0.15 };
}

/** Ridged horn, tentacle or cord swept through points; radius from `r0` to `r1`. */
export const sweep = (points: readonly V3[], r0: number, r1: number, bone: string, piece: string, sides = 7, power = 1): Chart =>
  tube(points.map((at, i) => ({ at, r: r0 + (r1 - r0) * Math.pow(i / (points.length - 1), power), skin: [[bone, 1]] })), sides, { piece, density: 0.9 });

/** Hanging chain, the last link torn open; `size` is the length of a link. */
export const links = (bone: string, at: V3, count: number, size: number, piece = 'chain'): Chart[] =>
  Array.from({ length: count }, (_, i) => {
    const wide: V3 = i % 2 ? [0, 0, 1] : [1, 0, 0];
    const ring = ([[0, 0], [0.28, -0.26], [0.28, -0.74], [0, -1], [-0.28, -0.74], [-0.28, -0.26], [0, 0]] as const).slice(0, i === count - 1 ? 4 : 7);
    return sweep(ring.map(([x, y]) => add(add(at, [0, (y - i * 0.78) * size, 0]), mul(wide, x * size))), size * 0.105, size * 0.105, bone, piece, 3);
  });
