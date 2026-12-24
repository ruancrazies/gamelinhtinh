/** Mandragora: a screaming root shaped like a person, leaves and flowers for hair. Sculpted one metre tall. */
import type { CreatureSource, Texel } from '../lib/creature/bake.ts';
import { armShapes, bipedBones, both, legShapes, onSurface, SIDES, type Biped, tilt } from '../lib/creature/kit.ts';
import { scaled } from '../lib/creature/quad.ts';
import { add, ball, capsule, cross, ellipsoid, fbm, fieldOf, gradient, mix3, mul, norm, rng, sculpt, sheet, skinFrom, smooth, spike, tube, type BoneDef, type Chart, type Shape, type SheetPoint, type SkinWeight, type V3 } from '../lib/creature/sculpt.ts';

const b: Biped = {
  hips: [0, 0.265, 0], spine: [0, 0.32, 0], chest: [0, 0.41, 0], neck: [0, 0.475, 0.01], head: [0, 0.53, 0.02], jaw: [0, 0.57, 0.04],
  shoulder: [0.135, 0.445, 0], elbow: [0.215, 0.34, -0.01], wrist: [0.25, 0.235, 0.05],
  hip: [0.07, 0.25, 0], knee: [0.105, 0.15, 0.04], ankle: [0.11, 0.055, -0.005],
};
const LEAVES = 6;
const CROWN: V3 = [0, 0.755, 0.0];
const bones: BoneDef[] = [
  ...bipedBones(b),
  ...Array.from({ length: LEAVES }, (_, i): BoneDef => ({ name: `leaf${i}`, parent: 'head', at: CROWN })),
];
const body: Shape[] = [
  ellipsoid('hips', [0, 0.285, 0.005], [0.125, 0.085, 0.1], 0.03),
  ellipsoid('spine', [0, 0.34, 0.015], [0.128, 0.085, 0.108], 0.04),
  ellipsoid('chest', [0, 0.42, 0], [0.125, 0.085, 0.092], 0.05),
  ...both((_, m) => [ellipsoid('chest', m([0.055, 0.42, 0.065]), [0.055, 0.035, 0.03], 0.03, tilt(m, [0, 0.3, -0.2]))]),
  capsule('neck', [0, 0.45, -0.005], [0, 0.55, -0.03], 0.08, 0.065, 0.03),
  ...armShapes(b, { arm: [0.045, 0.031, 0.026, 0.041, 0.038], leg: [0.058, 0.045, 0.036, 0.06, 0.046], k: 0.03 }),
  ...legShapes(b, { arm: [0.045, 0.031, 0.026, 0.041, 0.038], leg: [0.058, 0.045, 0.036, 0.06, 0.046], k: 0.03 }),
  ...both((s, m) => [
    ellipsoid(`shin${s}`, m(add(b.knee, [0, 0, 0.012])), [0.046, 0.04, 0.042], 0.02),
    ellipsoid(`foot${s}`, m([0.112, 0.032, 0.012]), [0.05, 0.032, 0.058], 0.03),
    ellipsoid(`hand${s}`, m(add(b.wrist, [0.004, -0.025, 0.01])), [0.025, 0.035, 0.034], 0.02),
  ]),
];
const head: Shape[] = [
  ellipsoid('head', [0, 0.645, 0.002], [0.12, 0.128, 0.108], 0.02),
  ellipsoid('head', [0, 0.75, 0], [0.055, 0.03, 0.055], 0.05),
  // brow drawn together, long upper lip, cheeks
  ...both((_, m) => [
    capsule('head', m([0.012, 0.655, 0.115]), m([0.078, 0.692, 0.078]), 0.018, 0.017, 0.02),
    ellipsoid('head', m([0.043, 0.643, 0.108]), [0.031, 0.022, 0.034], 0.012, tilt(m, [0, 0.35, 0.3]), true),
    capsule('head', m([0.03, 0.618, 0.112]), m([0.072, 0.545, 0.075]), 0.015, 0.018, 0.02),
    ellipsoid('head', m([0.082, 0.605, 0.06]), [0.035, 0.04, 0.035], 0.03),
  ]),
  capsule('head', [0, 0.652, 0.115], [0, 0.612, 0.132], 0.015, 0.02, 0.016),
  ellipsoid('head', [0, 0.535, 0.11], [0.056, 0.062, 0.095], 0.014, [0, 0, 0], true),
  ellipsoid('head', [0, 0.49, 0.1], [0.09, 0.035, 0.09], 0.02, [0, 0, 0], true),
];
const jaw: Shape[] = [
  ...both((_, m) => [capsule('jaw', m([0.084, 0.55, 0.04]), m([0.042, 0.478, 0.108]), 0.024, 0.021, 0.02)]),
  capsule('jaw', [-0.035, 0.474, 0.11], [0.035, 0.474, 0.11], 0.022, 0.022, 0.02),
  ellipsoid('jaw', [0, 0.485, 0.05], [0.065, 0.03, 0.06], 0.02),
];
/** Rings of folded bark. */
const folds = (x: number, y: number, z: number): number => (Math.pow(fbm(x * 6 + 4, y * 34 + x * 9, z * 6, 3), 2) - 0.25) * 0.03;
const field = fieldOf(body, folds);
const headField = fieldOf(head);
const jawField = fieldOf(jaw);
const charts: Chart[] = [
  ...sculpt(body, { piece: 'root', cell: 0.0115, tris: 1750, soft: 0.03, bump: folds }),
  ...sculpt(head, { piece: 'face', cell: 0.0078, tris: 900, soft: 0.02, density: 1.5 }),
  ...sculpt(jaw, { piece: 'face', cell: 0.0085, tris: 220, soft: 0.02, density: 1.2 }),
];

charts.push(ball([0, 0.56, 0.0], 0.072, [0, 0, 1], [['head', 1]], 'throat', { seg: 8, rings: 6 }));
const r = rng(41);
const twig = (at: V3, to: V3, w: number, skin: SkinWeight, steps = 2): void => {
  const d = to.map((v, i) => v - at[i]) as unknown as V3;
  const l = Math.hypot(...(d as [number, number, number]));
  charts.push(spike(at, to, w, skin, 'twig', { sides: 4, steps, tint: r(), bend: [(r() - 0.5) * l * 0.35, (r() - 0.3) * l * 0.3, (r() - 0.5) * l * 0.35] }));
};
// hair roots all over
for (let i = 0; i < 44; i++) {
  const a = r() * Math.PI * 2;
  const y = 0.08 + r() * 0.42;
  const p = onSurface(field, [Math.sin(a) * 0.6, y, Math.cos(a) * 0.6], [Math.sin(a) * 0.09, y - 0.02, Math.cos(a) * 0.02]);
  if (Math.hypot(p[0], p[2]) > 0.34) continue;
  const n = gradient(field, p);
  const l = 0.035 + r() * 0.055;
  twig(add(p, mul(n, -0.004)), add(p, add(mul(n, l * 0.7), [0, -l * (0.2 + r() * 0.8), 0])), 0.0045 + r() * 0.003, skinFrom(body, p, 0.03));
}
for (let i = 0; i < 9; i++) {
  const a = Math.PI + (r() - 0.5) * 4.2;
  const y = 0.58 + r() * 0.14;
  const p = onSurface(headField, [Math.sin(a) * 0.5, y, Math.cos(a) * 0.5], [0, y, 0]);
  twig(p, add(p, [Math.sin(a) * 0.045, -0.03 - r() * 0.04, Math.cos(a) * 0.045]), 0.005, [['head', 1]]);
}
for (const [s, m] of SIDES) {
  const H = [[`hand${s}`, 1]] as const;
  // long root fingers, spread toes gripping the ground
  for (const [x, z, l] of [[0.018, 0.055, 0.1], [0.028, 0.022, 0.12], [0.022, -0.008, 0.105], [-0.018, 0.05, 0.065]] as const) {
    const k = add(b.wrist, [x * 0.5, -0.045, z * 0.6 + 0.005]);
    const q = add(k, [x * 1.1, -l * 0.62, z * 0.6 + 0.012]);
    charts.push(tube([{ at: m(k), r: 0.0135, skin: H }, { at: m(mix3(k, q, 0.55)), r: 0.0105, skin: H }, { at: m(q), r: 0.0085, skin: H }], 5, { piece: 'root', density: 0.8 }));
    charts.push(spike(m(q), m(add(q, [-x * 0.4, -l * 0.5, 0.022])), 0.0085, H, 'twig', { sides: 4, tint: 0.3 }));
  }
  const F = [[`foot${s}`, 1]] as const;
  for (const [a, l] of [[-0.55, 0.1], [0.05, 0.12], [0.6, 0.115], [1.35, 0.085], [2.7, 0.07]] as const) {
    const d: V3 = [Math.sin(a), 0, Math.cos(a)];
    const c: V3 = [0.112, 0.03, 0.012];
    const pts = [add(c, mul(d, 0.03)), add(add(c, mul(d, 0.075)), [0, -0.006, 0])];
    charts.push(tube(pts.map((q, i) => ({ at: m(q), r: 0.021 - i * 0.007, skin: F })), 5, { piece: 'root', density: 0.8 }));
    charts.push(spike(m(pts[1]), m(add(c, [d[0] * (0.05 + l), -0.026, d[2] * (0.05 + l)])), 0.0135, F, 'twig', { sides: 5, steps: 2, bend: [0, 0.006, 0], tint: 0.4 }));
  }
}

// crown: broad leaves arching outwards, upright ones in the middle, star flowers between
const leaf = (i: number, a: number, long: number, rise: number, droop: number, wide: number): void => {
  const out: V3 = [Math.sin(a), 0, Math.cos(a)];
  const side = norm(cross([0, 1, 0], out));
  const bone = [[`leaf${i % LEAVES}`, 1]] as const;
  const at = (t: number): V3 => add(CROWN, [out[0] * (0.02 + long * t), long * (rise * t - droop * t * t) - 0.012, out[2] * (0.02 + long * t)]);
  const half = (t: number): number => wide * (t < 0.18 ? 0.16 : Math.pow(Math.max(0, Math.sin(Math.PI * Math.pow((t - 0.18) / 0.82, 0.75))), 0.85) + 0.1 * (1 - t));
  const rows: SheetPoint[][] = [0, 0.18, 0.34, 0.52, 0.7, 0.86, 1].map((t, j) => [-1, 0, 1].map((k) => {
    const h = half(t) * (1 + 0.14 * ((j + (k > 0 ? 1 : 0)) % 2));
    return { p: add(at(t), add(mul(side, k * h), [0, Math.abs(k) * h * 0.32, 0])), skin: bone };
  }));
  charts.push(...sheet(rows, { piece: 'leaf', density: 0.75, thick: 0.003 }));
  charts.push(tube([0, 0.4, 0.95].map((t, k) => ({ at: add(at(t), [0, -0.002, 0]), r: 0.0075 - k * 0.0028, skin: bone })), 4, { piece: 'rib', density: 0.5 }));
};
for (let i = 0; i < 7; i++) leaf(i, (i / 7) * Math.PI * 2 + 0.35, 0.29 + (i % 3) * 0.02, 0.62, 0.72 + (i % 2) * 0.22, 0.07);
for (let i = 0; i < 5; i++) leaf(i + 2, (i / 5) * Math.PI * 2 + 0.1, 0.18 + (i % 2) * 0.03, 1.55, 0.35, 0.056);
for (let i = 0; i < 6; i++) {
  const a = (i / 6) * Math.PI * 2 + 0.7;
  const bone = [[`leaf${i}`, 1]] as const;
  const top: V3 = add(CROWN, [Math.sin(a) * 0.14, 0.13 + (i % 3) * 0.035, Math.cos(a) * 0.14]);
  charts.push(tube([CROWN, add(CROWN, [Math.sin(a) * 0.05, 0.085, Math.cos(a) * 0.05]), top].map((p, k) => ({ at: p, r: 0.0055 - k * 0.001, skin: bone })), 4, { piece: 'rib', density: 0.5 }));
  const face = norm([Math.sin(a), 0.55, Math.cos(a)]);
  const x = norm(cross([0, 1, 0], face));
  const y = cross(face, x);
  for (let k = 0; k < 5; k++) {
    const q = (k / 5) * Math.PI * 2;
    const d = add(mul(x, Math.cos(q)), mul(y, Math.sin(q)));
    charts.push(spike(top, add(top, add(mul(d, 0.034), mul(face, 0.012))), 0.0105, bone, 'petal', { sides: 4, flat: 0.3, normal: face, tint: r() }));
  }
  charts.push(spike(top, add(top, mul(face, 0.02)), 0.005, bone, 'pollen', { sides: 4 }));
}

const bark = (p: V3): Texel => {
  const wrinkle = fbm(p[0] * 10 + 3, p[1] * 75 + p[0] * 22, p[2] * 10, 4);
  const g = fbm(p[0] * 55, p[1] * 55, p[2] * 55, 3);
  const dirt = smooth(0.52, 0.72, fbm(p[0] * 8 + 7, p[1] * 8, p[2] * 8, 3));
  const c = mix3([0.29, 0.19, 0.105], [0.68, 0.5, 0.3], smooth(0.28, 0.66, wrinkle));
  return { c: mul(mix3(c, [0.17, 0.115, 0.075], dirt * 0.7), 0.7 + g * 0.55), rough: 0.88, h: wrinkle * 0.011 + g * 0.002 };
};

export const mandragora: CreatureSource = scaled({
  id: 'mandragora',
  height: 0.4,
  far: ['skin'],
  bones,
  charts,
  occluders: [field, headField, jawField],
  aoReach: 0.08,
  paint: ({ piece, p, n }) => {
    if (piece === 'leaf') {
      const g = fbm(p[0] * 14, p[1] * 14, p[2] * 14, 3);
      const v = Math.abs(Math.sin((Math.hypot(p[0], p[2]) * 1.2 + p[1]) * 95));
      const under = smooth(0, -0.5, n[1]);
      return { c: mul(mix3(mix3([0.11, 0.22, 0.075], [0.3, 0.43, 0.15], g), [0.42, 0.5, 0.27], under * 0.55), 0.82 + 0.25 * smooth(0, 0.35, v)), rough: 0.6, h: v * 0.0015 };
    }
    if (piece === 'rib') return { c: mul([0.5, 0.56, 0.27], 0.8 + 0.4 * fbm(p[0] * 40, p[1] * 40, p[2] * 40, 2)), rough: 0.65 };
    const t = bark(p);
    if (piece === 'face') {
      const eye = Math.hypot((Math.abs(p[0]) - 0.043) / 0.031, (p[1] - 0.644 - (Math.abs(p[0]) - 0.043) * 0.3) / 0.021);
      const mouth = Math.hypot(p[0] / 0.052, (p[1] - 0.545) / 0.056);
      const inside = p[2] > 0.03 ? Math.max(smooth(1.1, 0.75, eye), smooth(1.0, 0.82, mouth) * smooth(0.105, 0.085, p[2])) : 0;
      return { ...t, c: mul(mix3(t.c, [0.045, 0.02, 0.012], inside * 0.96), 0.95) };
    }
    return t;
  },
  swatches: {
    throat: () => ({ c: [0.05, 0.022, 0.014], rough: 0.9 }),
    twig: (u, v) => ({ c: mul(mix3([0.42, 0.29, 0.17], [0.6, 0.44, 0.27], v), 0.7 + u * 0.5), rough: 0.9 }),
    petal: (u, v) => ({ c: mul(mix3([0.36, 0.16, 0.48], [0.68, 0.44, 0.8], v), 0.85 + u * 0.3), rough: 0.6 }),
    pollen: () => ({ c: [0.85, 0.65, 0.2], rough: 0.6 }),
  },
}, 0.4);
