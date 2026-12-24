/** Lion frame shared by the manticore and the chimera, one metre from the ground to the top of the mane being about 0.8. */
import { add, capsule, ellipsoid, fbm, mirror, mix3, mul, smooth, type BoneDef, type Chart, type Field, type Shape, type V3 } from './sculpt.ts';
import type { Texel } from './bake.ts';
import { batWing, blend, pairBones, tufts } from './kit.ts';
import { beastHead, headTint, quadLegs, roundEar, type BuiltHead, type Quad } from './quad.ts';

export const lionHead = (at: V3, size: number, o: { yaw?: number; bone?: string; jawBone?: string } = {}): BuiltHead => {
  const h = beastHead({ at, size, long: 0.15, wide: 0.165, skull: 0.2, tall: 0.205, teeth: 0.13, snout: 0.6, eye: 0.03, pitch: 0.1, eyeAt: [0.1, 0.05, 0.215], drop: 0.02, frown: 0.9, ...o });
  // flat bridge running straight from the brow to the nose
  h.head.push(capsule(o.bone ?? 'head', h.P(0, 0.075, 0.17), h.P(0, -0.005, 0.345), 0.066 * size, 0.074 * size, 0.03 * size));
  // broad whisker pads, cheeks and a square chin
  for (const d of [1, -1]) h.head.push(ellipsoid(o.bone ?? 'head', h.P(d * 0.074, -0.088, 0.35), [0.085 * size, 0.068 * size, 0.078 * size], 0.016 * size));
  for (const d of [1, -1]) h.head.push(ellipsoid(o.bone ?? 'head', h.P(d * 0.105, -0.06, 0.2), [0.09 * size, 0.085 * size, 0.1 * size], 0.03 * size));
  h.jaw.push(ellipsoid(o.jawBone ?? 'jaw', h.P(0, -0.22, 0.295), [0.09 * size, 0.055 * size, 0.06 * size], 0.03 * size));
  h.head.push(...roundEar(h, size, [0.175, 0.155, -0.06], 0.062, o.bone));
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
  ellipsoid('neck', [x, 0.585, 0.24], [0.165, 0.18, 0.115], 0.04),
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
      from: (r) => { const a = r() * 6.28; const c: V3 = [x, at[1], 0.285 + r() * 0.06]; return { from: add(c, [Math.sin(a) * 0.5, Math.cos(a) * 0.5, 0.02]), to: c }; },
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

/** Beard and crown: locks rooted on the head itself, framing the face. */
export function lionBeard(h: BuiltHead, size: number, field: Field, count: number, bone = 'head'): Chart[] {
  return tufts({
    field, shapes: h.head, count, seed: 21, soft: 0.02,
    from: (r) => { const a = r() * 6.28; const z = -0.1 + r() * 0.17; return { from: h.P(Math.sin(a) * 0.7, Math.cos(a) * 0.7, z), to: h.P(0, -0.02, z) }; },
    hair: (p, n, r) => {
      const l = h.local(p);
      if (l[2] > 0.09 - 0.25 * Math.max(0, l[1])) return null;
      return { dir: add([0, l[1] < 0 ? -0.7 : 0.25, -0.15], mul(n, 1)), length: (0.2 + r() * 0.13) * size, width: 0.072 * size };
    },
  }).map((c) => ({ ...c, verts: c.verts.map((v) => ({ ...v, skin: [[bone, 1]] as const })) }));
}
/** Face paint over the fur: pale muzzle and brows, dark lids and lips, whisker spots, flat triangular nose. */
export function lionFace(h: BuiltHead, fur: Texel, p: V3, n: V3, jaw: boolean, pale: V3, dark: V3): Texel {
  const [x, y, z] = h.local(p);
  const ax = Math.abs(x);
  const white = Math.max(smooth(0.24, 0.32, z) * smooth(0.005, -0.045, y), jaw ? smooth(0.12, 0.2, z) : 0, 0.8 * smooth(0.05, 0.025, Math.hypot(ax - 0.1, y - 0.005, (z - 0.24) * 0.6)));
  let t: Texel = { ...fur, c: mix3(fur.c, mul(pale, 0.85 + 0.3 * fbm(p[0] * 60, p[1] * 60, p[2] * 60, 2)), white * 0.85) };
  t = headTint(h, t, p, n, jaw, mix3(fur.c, pale, white * 0.6), [0.36, 0.1, 0.1]).t;
  if (jaw) return t;
  const lid = smooth(0.062, 0.036, Math.hypot(ax - 0.1, y - 0.05, z - 0.215)) + smooth(0.012, 0.004, Math.abs(ax - 0.078 + (y - 0.02) * 0.5)) * smooth(-0.05, 0, y) * smooth(0.05, 0.03, y) * smooth(0.2, 0.24, z);
  const nose = smooth(0.012, 0.0, ax - 0.062 * smooth(-0.095, -0.03, y)) * smooth(0.012, -0.002, y) * smooth(-0.095, -0.08, y) * smooth(0.34, 0.38, z);
  const lip = smooth(0.008, 0.003, ax) * smooth(-0.075, -0.09, y) * smooth(0.34, 0.38, z);
  const spots = z > 0.3 && ax > 0.05 ? smooth(0.86, 0.95, Math.sin(y * 210) * Math.sin(z * 170)) * smooth(-0.03, -0.05, y) : 0;
  return blend(t, { c: dark, rough: 0.45 }, Math.min(1, lid * 0.8 + nose + lip * 0.8 + spots * 0.6));
}

/** Bat wings on the shoulders of a lion, half open; bones `wing*` and `wingtip*`. */
const WING = { root: [0.06, 0.63, 0.06], elbow: [0.19, 0.79, -0.08], wrist: [0.33, 0.93, -0.06], tips: [[0.8, 0.62, -0.42], [0.66, 0.53, -0.58], [0.45, 0.47, -0.62]], trail: [0.075, 0.57, -0.24], r: 0.02, thumb: 0.055, claws: 0.035, scallop: 0.3, tris: 96 } as const;
export const lionWings = (): Chart[] => [['L', (p: V3): V3 => p] as const, ['R', mirror] as const].flatMap(([s, m]) => batWing(m, { arm: `wing${s}`, tip: `wingtip${s}`, ...WING }));
export const lionWingBones = (): BoneDef[] => [...pairBones('wing', 'chest', WING.root), ...pairBones('wingtip', 'wing*', WING.wrist)];
