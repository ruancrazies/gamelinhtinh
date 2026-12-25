/**
 * Tiamat's head. A steep armoured forehead: two tall plates sweep up from the bridge of the nose to the feet of thick,
 * forked horns, a finned crest between them. Gold runs under the eyes and back along cheeks that flare into long spikes
 * with skin between them. A short hooked muzzle with a horn on it, mouth agape, and a pair of pincers below the jaw.
 * Head space: middle of the skull at the origin, looking along +Z, unit size about the length of the face.
 */
import type { Texel } from '../lib/creature/bake.ts';
import { facet, frame, horn, nearest } from '../lib/creature/dragon.ts';
import { ball, capsule, ellipsoid, fbm, mix3, mul, noise, sculpt, sheet, smooth, spike, type Chart, type Shape, type SkinWeight, type V3 } from '../lib/creature/sculpt.ts';

export const TIAMAT_HEAD = 0.1;
const S = TIAMAT_HEAD;
const { P, local } = frame([0, 0.898, 0.1], S);
export const headAt = P;
export const jawAt = P(0, -0.42, -0.12);
/** The mouth is sculpted open by this much. */
const GAPE = 0.67;

const E = (b: string, c: V3, r: V3, k: number, rot: V3 = [0, 0, 0], carve = false): Shape => ellipsoid(b, P(...(c as [number, number, number])), mul(r, S), k * S, rot, carve);
const C = (b: string, a: V3, d: V3, ra: number, rb: number, k: number): Shape => capsule(b, P(...(a as [number, number, number])), P(...(d as [number, number, number])), ra * S, rb * S, k * S);
const F = (b: string, a: V3, d: V3, c: V3, r: number, k: number): Shape => facet(b, P(...(a as [number, number, number])), P(...(d as [number, number, number])), P(...(c as [number, number, number])), r * S, k * S);
const run = (b: string, pts: readonly V3[], r: readonly number[], k: number): Shape[] => pts.slice(1).map((p, i) => C(b, pts[i], p, r[i], r[i + 1], k));
const X = (d: number, p: V3): V3 => [p[0] * d, p[1], p[2]];
const pair = [1, -1] as const;

/** Forehead plates, each folded along a line from its inner edge to its outer corner. */
const plates = pair.flatMap((d) => {
  const [a, b, c, o, e] = ([[0.045, -0.27, 0.56], [0.13, 0.0, 0.42], [0.46, 0.52, 0.17], [0.49, 0.06, 0.2], [0.34, -0.14, 0.37]] as V3[]).map((p) => X(d, p));
  return [F('head', a, b, e, 0.028, 0.02), F('head', b, c, o, 0.026, 0.02), F('head', b, o, e, 0.028, 0.02)];
});
const rims = pair.flatMap((d) => [
  ...run('head', ([[0.07, -0.385, 0.6], [0.24, -0.39, 0.45], [0.4, -0.35, 0.27], [0.47, -0.19, 0.12], [0.55, -0.1, -0.2], [0.68, -0.12, -0.6], [0.8, -0.2, -0.95]] as V3[]).map((p) => X(d, p)), [0.018, 0.028, 0.032, 0.03, 0.034, 0.044, 0.034], 0.03),
  ...run('head', ([[0.485, 0.0, 0.08], [0.56, 0.13, -0.25], [0.68, 0.25, -0.62], [0.78, 0.34, -0.95]] as V3[]).map((p) => X(d, p)), [0.012, 0.026, 0.04, 0.03], 0.03),
]);
export const headShapes: Shape[] = [
  E('head', [0, -0.02, -0.14], [0.31, 0.29, 0.42], 0.08),
  C('head', [0, 0.18, -0.28], [0, -0.06, 0.36], 0.21, 0.1, 0.07),
  C('head', [0, 0.36, -0.12], [0, 0.08, 0.3], 0.1, 0.05, 0.05),
  C('head', [0, -0.2, 0.3], [0, -0.35, 0.58], 0.15, 0.075, 0.07),
  E('head', [0, -0.4, 0.62], [0.1, 0.062, 0.07], 0.035),
  // hooked lip
  C('head', [0, -0.42, 0.66], [0, -0.5, 0.68], 0.045, 0.012, 0.03),
  ...pair.flatMap((d) => [
    C('head', X(d, [0.13, -0.37, 0.3]), X(d, [0.055, -0.43, 0.6]), 0.085, 0.05, 0.04),
    C('head', X(d, [0.3, -0.33, 0.05]), X(d, [0.17, -0.41, 0.4]), 0.12, 0.06, 0.05),
    E('head', X(d, [0.27, 0.1, 0.05]), [0.2, 0.3, 0.2], 0.06),
    C('head', X(d, [0.33, 0.12, -0.06]), X(d, [0.44, 0.38, -0.04]), 0.15, 0.13, 0.05),
    // cheeks flare back
    F('head', X(d, [0.45, -0.17, 0.1]), X(d, [0.4, 0.14, 0.0]), X(d, [0.74, 0.29, -0.86]), 0.04, 0.05),
    F('head', X(d, [0.45, -0.17, 0.1]), X(d, [0.74, 0.29, -0.86]), X(d, [0.77, -0.17, -0.86]), 0.035, 0.05),
    F('head', X(d, [0.26, 0.28, -0.1]), X(d, [0.5, 0.14, -0.05]), X(d, [0.5, 0.42, -0.8]), 0.03, 0.05),
    F('head', X(d, [0.28, -0.35, 0.0]), X(d, [0.5, -0.14, -0.05]), X(d, [0.5, -0.24, -0.6]), 0.05, 0.08),
  ]),
  ...plates,
  ...rims,
  ...pair.flatMap((d) => [
    E('head', X(d, [0.235, -0.262, 0.455]), [0.105, 0.042, 0.1], 0.02, [0, d * 0.75, d * 0.42], true),
    C('head', X(d, [0.13, -0.245, 0.49]), X(d, [0.32, -0.18, 0.375]), 0.022, 0.024, 0.012),
    C('head', X(d, [0.14, -0.305, 0.475]), X(d, [0.31, -0.27, 0.36]), 0.016, 0.016, 0.012),
    E('head', X(d, [0.05, -0.375, 0.68]), [0.02, 0.018, 0.035], 0.006, [0, 0, 0], true),
  ]),
  E('head', [0, -0.56, 0.32], [0.14, 0.11, 0.36], 0.02, [0, 0, 0], true),
];
export const jawShapes: Shape[] = [
  ...pair.flatMap((d) => [
    C('jaw', X(d, [0.27, -0.44, -0.12]), X(d, [0.23, -0.66, 0.14]), 0.115, 0.075, 0.05),
    C('jaw', X(d, [0.23, -0.66, 0.14]), X(d, [0.085, -0.85, 0.43]), 0.075, 0.045, 0.04),
    F('jaw', X(d, [0.29, -0.42, 0.02]), X(d, [0.3, -0.3, -0.08]), X(d, [0.24, -0.62, 0.12]), 0.03, 0.04),
  ]),
  E('jaw', [0, -0.75, 0.16], [0.2, 0.06, 0.34], 0.05, [GAPE, 0, 0]),
  E('jaw', [0, -0.6, -0.1], [0.24, 0.14, 0.16], 0.07),
  C('jaw', [0, -0.87, 0.44], [0, -1.06, 0.41], 0.055, 0.01, 0.04),
  // tongue
  C('jaw', [0, -0.6, 0.06], [0, -0.74, 0.32], 0.06, 0.045, 0.02),
  C('jaw', [0, -0.74, 0.32], [0, -0.74, 0.42], 0.045, 0.02, 0.02),
];

const H: SkinWeight = [['head', 1]];
const J: SkinWeight = [['jaw', 1]];
export const headCharts: Chart[] = [
  ...sculpt(headShapes, { piece: 'head', cell: 0.0018, tris: 6000, soft: 0.004, sparse: true, density: 3.4 }),
  ...sculpt(jawShapes, { piece: 'jaw', cell: 0.0018, tris: 1700, soft: 0.004, sparse: true, density: 3 }),
  // horn on the nose, fins on the crest
  horn([P(0, -0.34, 0.6), P(0, -0.22, 0.67), P(0, -0.1, 0.655), P(0, 0.05, 0.7)], [0.05 * S, 0.036 * S, 0.026 * S, 0], H, { piece: 'bone', steps: 10, sides: 8, density: 2.4 }),
  horn([P(0, 0.2, 0.26), P(0, 0.42, 0.24), P(0, 0.64, 0.06)], [0.1 * S, 0.085 * S, 0], H, { piece: 'crest', steps: 8, sides: 10, flat: 0.55, density: 2 }),
  horn([P(0, 0.0, 0.4), P(0, 0.17, 0.4), P(0, 0.35, 0.29)], [0.075 * S, 0.055 * S, 0], H, { piece: 'crest', steps: 8, sides: 10, flat: 0.6, density: 2 }),
  horn([P(0, 0.36, 0.0), P(0, 0.52, -0.12), P(0, 0.62, -0.36)], [0.09 * S, 0.07 * S, 0], H, { piece: 'crest', steps: 8, sides: 10, flat: 0.6, density: 2 }),
];
/** Tooth at `a` towards `d`. */
const tooth = (skin: SkinWeight, a: V3, d: V3, r: number, bend: V3 = [0, 0, 0]): void =>
  void headCharts.push(spike(P(...(a as [number, number, number])), P(...(d as [number, number, number])), r * S, skin, 'tooth', { sides: 7, steps: 4, bend: mul(bend, S), tint: (a[0] * 7 + a[2] * 3 + 9) % 1 }));

for (const [s, d] of [['L', 1], ['R', -1]] as const) {
  const Q = (x: number, y: number, z: number): V3 => P(d * x, y, z);
  const fin: SkinWeight = [['head', 0.45], [`fin${s}`, 0.55]];
  // horns: a dark foot, a knuckle, then two prongs of old bone thrown back
  headCharts.push(
    horn([Q(0.38, 0.25, -0.05), Q(0.48, 0.45, -0.02), Q(0.6, 0.66, 0.04), Q(0.66, 0.82, -0.02), Q(0.66, 0.91, -0.24), Q(0.65, 1.0, -0.56), Q(0.66, 1.09, -0.9), Q(0.72, 1.23, -1.3)], [0.125, 0.12, 0.125, 0.142, 0.132, 0.112, 0.08, 0].map((r) => r * S), H, { piece: 'ringed', steps: 34, sides: 14, collars: 6, lip: 0.15, density: 1.7 }),
    horn([Q(0.66, 0.82, -0.12), Q(0.63, 0.8, -0.42), Q(0.6, 0.78, -0.72), Q(0.6, 0.88, -1.08)], [0.1, 0.085, 0.06, 0].map((r) => r * S), H, { piece: 'ringed', steps: 16, sides: 12, collars: 3, lip: 0.14, density: 1.7 }),
    // spikes of the cheek
    horn([Q(0.67, 0.25, -0.6), Q(0.78, 0.34, -0.92), Q(0.87, 0.41, -1.2), Q(1.02, 0.36, -1.7)], [0.034 * S, 0.058 * S, 0.045 * S, 0], fin, { piece: 'bone', steps: 14, sides: 9, density: 1.8 }),
    horn([Q(0.67, -0.12, -0.6), Q(0.79, -0.2, -0.92), Q(0.9, -0.3, -1.22), Q(1.12, -0.26, -1.7)], [0.038 * S, 0.062 * S, 0.05 * S, 0], fin, { piece: 'bone', steps: 14, sides: 9, density: 1.8 }),
    horn([Q(0.46, 0.38, -0.7), Q(0.5, 0.47, -1.05), Q(0.55, 0.62, -1.5)], [0.05 * S, 0.035 * S, 0], fin, { piece: 'crest', steps: 10, sides: 8, density: 1.6 }),
    // pincers hang from behind the jaw
    horn([Q(0.36, -0.4, -0.42), Q(0.52, -0.45, -0.6), Q(0.63, -0.6, -0.56), Q(0.61, -0.78, -0.4), Q(0.48, -0.98, -0.2)], [0.05, 0.065, 0.09, 0.075, 0].map((r) => r * S), H, { piece: 'violet', steps: 18, sides: 10, flat: 1.5, density: 1.8 }),
    // leaf on the cheek, frill under the jaw
    horn([Q(0.38, -0.42, -0.02), Q(0.52, -0.33, -0.18), Q(0.6, -0.42, -0.42)], [0.03 * S, 0.075 * S, 0], H, { piece: 'violet', steps: 10, sides: 8, flat: 1.4, density: 1.6 }),
  );
  for (const [x, y, z, tx, ty, tz, r] of [
    [0.3, -0.54, -0.04, 0.5, -0.66, -0.2, 0.06], [0.27, -0.66, 0.08, 0.42, -0.83, -0.05, 0.055], [0.21, -0.76, 0.2, 0.32, -0.95, 0.1, 0.05], [0.13, -0.84, 0.32, 0.2, -1.04, 0.24, 0.042],
  ]) headCharts.push(spike(Q(x, y, z), Q(tx, ty, tz), r * S, J, 'dark', { sides: 7, steps: 4, flat: 0.5, bend: mul([d * 0.03, 0.02, 0.02], S), tint: 0.5 }));
  // skin between the spikes, cut out in a bow
  const rows = Array.from({ length: 5 }, (_, i) => Array.from({ length: 9 }, (_, j) => {
    const c = j / 8;
    const root = mix3(Q(0.75, 0.3, -0.84), Q(0.77, -0.17, -0.84), c);
    const tip = mix3(Q(0.87, 0.37, -1.35), Q(0.94, -0.28, -1.38), c);
    return { p: mix3(root, tip, (i / 4) * (1 - 0.72 * Math.sin(Math.PI * c))), skin: fin };
  }));
  headCharts.push(...sheet(rows, { piece: 'web', density: 1.5, thick: 0.0012 }));
  // teeth: short and crowded, a fang in front above and below
  for (let i = 0; i < 7; i++) {
    const t = i / 6;
    const long = i === 1 ? 0.17 : 0.1 - 0.035 * t;
    tooth(H, [d * (0.05 + 0.17 * t), -0.455, 0.63 - 0.36 * t], [d * (0.055 + 0.175 * t), -0.47 - long, 0.63 - 0.38 * t], 0.026 - 0.006 * t, [0, 0, 0.012]);
    const low = i === 1 ? 0.2 : i === 2 ? 0.15 : 0.1 - 0.03 * t;
    const [y, z] = [-0.82 + 0.2 * t, 0.46 - 0.3 * t];
    tooth(J, [d * (0.045 + 0.165 * t), y, z], [d * (0.055 + 0.175 * t), y + low * 0.85, z + low * 0.5], 0.026 - 0.006 * t, [0, -0.01, 0.012]);
  }
  headCharts.push(ball(Q(0.212, -0.25, 0.402), 0.05 * S, [d * 0.5, -0.05, 0.85], H, 'eye', { seg: 12, rings: 8 }));
}

const gold: V3 = [0.86, 0.7, 0.44];
/** Colours the head over the hide `t`. */
export function paintHead(p: V3, n: V3, jaw: boolean, t: Texel): Texel {
  const l = local(p);
  const a = Math.abs(l[0]);
  const grain = fbm(p[0] * 260, p[1] * 260, p[2] * 260, 3);
  const plate = jaw ? 0 : smooth(0.03 * S, 0.006 * S, nearest(plates, p));
  const rim = jaw ? 0 : smooth(0.02 * S, 0.002 * S, nearest(rims, p)) * (0.75 + 0.5 * grain) * (1 - plate);
  let out = t;
  // fine ribs of gold run back over the flaring cheeks, dying away into the dark
  const ribs = jaw ? 0 : smooth(0.34, 0.42, a) * smooth(0.12, 0.0, l[2]) * smooth(0.6, 0.92, Math.sin(((l[1] - 0.05) / (0.12 + 0.34 * smooth(0.1, -0.9, l[2]))) * 38 + 3 * fbm(l[0] * 4, l[1] * 4, l[2] * 7, 2)) * 0.5 + 0.5) * smooth(0.28, 0.5, fbm(l[0] * 9, l[1] * 16, l[2] * 5, 2));
  out = { ...out, c: mix3(out.c, mul(gold, 0.85), Math.min(0.8, ribs * 0.75)), h: (out.h ?? 0) + ribs * 0.0005 };
  // plates: worn teal, lighter towards the edges, scored across with pale cracks
  const across = l[1] * 0.75 - a * 1.0;
  const alongPlate = l[1] + a;
  const stroke = fbm(across * 26 + 7, alongPlate * 4, 3, 3);
  const score = smooth(0.6, 0.72, stroke);
  const teal = mix3([0.05, 0.15, 0.2], [0.34, 0.6, 0.6], smooth(0.32, 0.62, stroke * 0.8 + grain * 0.2));
  out = { c: mix3(out.c, mix3(teal, [0.74, 0.76, 0.62], score * 0.65), plate), rough: out.rough + (0.6 - out.rough) * plate, metal: 0.05, h: (out.h ?? 0) * (1 - plate) + plate * (0.0007 + (grain - 0.5) * 0.0006 - score * 0.0005) };
  out = { ...out, c: mix3(out.c, mul(gold, 0.45 + 0.95 * grain), Math.min(1, rim)), rough: 0.45, metal: 0.12 + 0.2 * rim, h: (out.h ?? 0) + rim * (grain - 0.4) * 0.0006 };
  // muzzle pales to teal at the nose; black around the eyes
  const nose = jaw ? 0 : smooth(0.48, 0.62, l[2]) * smooth(-0.5, -0.4, l[1]) * (1 - rim) * 0.7;
  out = { ...out, c: mix3(out.c, mul([0.3, 0.52, 0.6], 0.5 + 0.8 * grain), nose) };
  const socket = jaw ? 0 : smooth(0.17, 0.07, Math.hypot((a - 0.24) * 0.8, (l[1] + 0.25) * 1.5, l[2] - 0.44)) * (1 - plate) * (1 - 0.75 * rim);
  out = { ...out, c: mul(out.c, 1 - 0.9 * socket) };
  // the inside of the mouth, blood red
  const up = jaw ? n[1] * Math.cos(GAPE) + n[2] * Math.sin(GAPE) : -n[1];
  const wide = jaw ? smooth(0.26, 0.2, a + Math.max(0, l[2]) * 0.32) : smooth(0.24, 0.18, a + Math.max(0, l[2]) * 0.2);
  const mouth = jaw ? smooth(0.05, 0.45, up) * wide * smooth(-0.28, -0.12, l[2]) * smooth(-0.36, -0.45, l[1]) : smooth(-0.1, 0.35, up) * wide * smooth(-0.4, -0.455, l[1]) * smooth(-0.3, -0.1, l[2]);
  const gum = jaw ? smooth(0.02, 0.14, a - 0.14) * smooth(0.3, 0.1, Math.abs(l[2])) * 0.35 : 0;
  const inside = jaw ? smooth(0.42, 0.34, l[2]) : smooth(0.6, 0.5, l[2]);
  out = { ...out, c: mix3(out.c, mul([0.72, 0.13, 0.15], 0.75 + 0.5 * grain), Math.max(mouth, gum) * inside), rough: 0.35, metal: (out.metal ?? 0) * (1 - mouth) };
  return out;
}
export const webTexel = (p: V3): Texel => ({ c: mix3([0.18, 0.24, 0.42], [0.55, 0.64, 0.86], smooth(0.3, 0.7, fbm(p[0] * 90, p[1] * 90, p[2] * 25, 3))), rough: 0.7, h: noise(p[0] * 300, p[1] * 300, p[2] * 90) * 0.0003 });
