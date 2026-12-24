/** Lion frame shared by the manticore and the chimera, one metre from the ground to the top of the mane being about 0.8. */
import { add, capsule, ellipsoid, mul, smooth, type Chart, type Field, type Shape, type V3 } from './sculpt.ts';
import { tufts } from './kit.ts';
import { beastHead, quadLegs, roundEar, type BuiltHead, type Quad } from './quad.ts';

export const lionHead = (at: V3, size: number, o: { yaw?: number; bone?: string; jawBone?: string } = {}): BuiltHead => {
  const h = beastHead({ at, size, long: 0.15, wide: 0.15, skull: 0.215, tall: 0.215, teeth: 0.14, snout: 0.95, eye: 0.034, pitch: 0.06, eyeAt: [0.108, 0.062, 0.225], drop: 0.06, frown: 1, ...o });
  // broad cheeks and chin
  for (const d of [1, -1]) h.head.push(ellipsoid(o.bone ?? 'head', h.P(d * 0.082, -0.075, 0.3), [0.078 * size, 0.062 * size, 0.07 * size], 0.03 * size));
  h.jaw.push(ellipsoid(o.jawBone ?? 'jaw', h.P(0, -0.215, 0.275), [0.07 * size, 0.04 * size, 0.05 * size], 0.03 * size));
  h.head.push(...roundEar(h, size, [0.2, 0.17, -0.05], 0.08, o.bone));
  return h;
};

export const lionQuad = (jaw: V3, tail: readonly V3[]): Quad => ({
  hips: [0, 0.52, -0.31], spine: [0, 0.53, -0.12], chest: [0, 0.54, 0.07], neck: [0, 0.58, 0.2], head: [0, 0.59, 0.31], jaw,
  shoulder: [0.105, 0.52, 0.17], elbow: [0.13, 0.32, 0.1], wrist: [0.125, 0.07, 0.165],
  hip: [0.085, 0.5, -0.32], knee: [0.11, 0.33, -0.22], hock: [0.105, 0.175, -0.4], toe: [0.105, 0.055, -0.35],
  tail,
});

export const lionBody = (q: Quad): Shape[] => [
  ellipsoid('chest', [0, 0.515, 0.12], [0.14, 0.165, 0.185], 0.05),
  ellipsoid('spine', [0, 0.515, -0.1], [0.115, 0.12, 0.24], 0.09),
  ellipsoid('hips', [0, 0.51, -0.3], [0.11, 0.115, 0.135], 0.07),
  capsule('neck', [0, 0.57, 0.14], [0, 0.59, 0.32], 0.135, 0.11, 0.07),
  ...quadLegs(q, { front: [0.076, 0.058, 0.041], blade: [0.058, 0.14, 0.095], hind: [0.085, 0.06, 0.036, 0.032], haunch: [0.066, 0.15, 0.115], k: 0.034 }),
];

/** Mass of the mane under its locks: collar round the head and a bib between the forelegs; `x` shifts the collar towards an off-centre head. */
export const maneShapes = (x = 0): Shape[] => [
  ellipsoid('neck', [x, 0.585, 0.235], [0.172, 0.19, 0.12], 0.04),
  ellipsoid('chest', [0, 0.46, 0.215], [0.12, 0.14, 0.105], 0.05),
  ellipsoid('chest', [0, 0.65, 0.1], [0.1, 0.075, 0.13], 0.05),
];

/** How much of a point on the body belongs to the mane, 0..1. */
export const inMane = (p: V3): number => smooth(0.03, 0.09, p[2] + (p[1] - 0.6) * 0.35) * smooth(0.3, 0.37, p[1]) * smooth(0.6, 0.45, Math.abs(p[0]) * 2.6 + Math.max(0, 0.45 - p[1]));

/** Locks: a sunburst around the face, then long hanging ones down to the shoulders. */
export function mane(field: Field, shapes: readonly Shape[], count: number, x = 0): Chart[] {
  const at: V3 = [x, 0.585, 0.24];
  return [
    ...tufts({
      field, shapes, count: Math.round(count * 0.42), seed: 4, soft: 0.02,
      from: (r) => { const a = r() * 6.28; const c: V3 = [x, at[1], 0.27 + r() * 0.06]; return { from: add(c, [Math.sin(a) * 0.5, Math.cos(a) * 0.5, 0.02]), to: c }; },
      hair: (p, n, r) => ({ dir: add([(p[0] - x) * 5, (p[1] - at[1]) * 5 - 0.1, -0.35], mul(n, 0.4)), length: 0.08 + r() * 0.045, width: 0.028 }),
    }),
    ...tufts({
      field, shapes, count: Math.round(count * 0.58), seed: 8, soft: 0.03,
      from: (r) => { const z = 0.05 + r() * 0.23; const a = r() * 6.28; const c: V3 = [0, 0.56, z]; return { from: add(c, [Math.sin(a) * 0.6, Math.cos(a) * 0.6, 0]), to: c }; },
      hair: (p, n, r) => {
        if (inMane(p) < 0.6) return null;
        const top = smooth(0.62, 0.74, p[1]);
        return { dir: add([0, -0.8 + top * 0.8, -0.8], mul(n, 0.4)), length: 0.08 + r() * 0.055, width: 0.029 };
      },
    }),
  ];
}
