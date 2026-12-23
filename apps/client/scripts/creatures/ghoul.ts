/** Quỷ ăn xác: starved, stooped, arms past the knees, rake-like claws. */
import type { CreatureSource, Texel } from '../lib/creature/bake.ts';
import { armShapes, bipedBones, blend, both, clothTexel, eyeSwatch, foot, hand, headEyes, headPoint, hornSwatch, legShapes, onSurface, SIDES, skinTexel, skirt, skullShapes, skullTeeth, type Biped, type HeadFrame } from '../lib/creature/kit.ts';
import { add, ball, capsule, ellipsoid, fieldOf, mul, sculpt, smooth, type Chart, type Shape, type V3 } from '../lib/creature/sculpt.ts';

const b: Biped = {
  hips: [0, 0.92, 0], spine: [0, 1.06, 0.03], chest: [0, 1.22, 0.1], neck: [0, 1.4, 0.22], head: [0, 1.47, 0.33], jaw: [0, 1.5, 0.37],
  shoulder: [0.185, 1.34, 0.17], elbow: [0.27, 1.02, 0.12], wrist: [0.31, 0.74, 0.28],
  hip: [0.09, 0.9, 0], knee: [0.145, 0.52, 0.09], ankle: [0.16, 0.1, -0.03],
};
const H: HeadFrame = { at: [0, 1.545, 0.4], size: 0.265 };
const limbs = { arm: [0.05, 0.033, 0.024, 0.043, 0.036], leg: [0.068, 0.043, 0.03, 0.062, 0.042], k: 0.03 } as const;
const { head, jaw } = skullShapes(H, 0.35, { ears: true });

const body: Shape[] = [
  ellipsoid('hips', [0, 0.92, 0], [0.13, 0.09, 0.09], 0.03),
  capsule('spine', [0, 0.95, 0.0], [0, 1.1, 0.03], 0.082, 0.085, 0.05),
  // rib cage over a hollow belly
  ellipsoid('chest', [0, 1.25, 0.085], [0.145, 0.165, 0.115], 0.05, [0.35, 0, 0]),
  ellipsoid('spine', [0, 1.05, 0.125], [0.09, 0.075, 0.05], 0.05, [0, 0, 0], true),
  ...both((s, m) => [
    capsule('chest', m([0.03, 1.35, 0.17]), m(b.shoulder), 0.042, 0.045, 0.05),
    ellipsoid('chest', m([0.1, 1.33, 0.03]), [0.075, 0.09, 0.05], 0.04, [0.3, 0, 0]),
    ellipsoid(`arm${s}`, m(add(b.shoulder, [0.012, -0.01, 0])), [0.055, 0.06, 0.055], 0.03),
    ellipsoid('chest', m([0.07, 1.3, 0.175]), [0.065, 0.045, 0.03], 0.03, [-0.3, 0, 0]),
  ]),
  capsule('neck', [0, 1.36, 0.17], [0, 1.47, 0.32], 0.05, 0.042, 0.04),
  ...armShapes(b, limbs),
  ...legShapes(b, limbs),
  ...both((s, m) => [ellipsoid(`shin${s}`, m(add(b.knee, [0, 0.005, 0.02])), [0.034, 0.04, 0.034], 0.02), ellipsoid(`forearm${s}`, m(add(b.elbow, [0, 0, -0.018])), [0.026, 0.03, 0.026], 0.02)]),
];
const flat = fieldOf(body);
body.push(...Array.from({ length: 11 }, (_, i) => {
  const y = 0.98 + i * 0.041;
  return ellipsoid(i < 3 ? 'hips' : i < 6 ? 'spine' : 'chest', onSurface(flat, [0, y, -0.4], [0, y, 0.1]), [0.013, 0.015, 0.014], 0.014);
}));
/** Ribs, sternum hollow, stringy muscle. */
const ribs = (x: number, y: number, z: number): number => {
  if (y < 1.05 || y > 1.4 || Math.abs(x) > 0.17) return 0;
  const slope = y + Math.abs(x) * 0.32 - (z - 0.08) * 0.25;
  const band = smooth(1.08, 1.13, y) * smooth(1.36, 1.3, y) * smooth(0.015, 0.05, Math.abs(x));
  return Math.sin(slope * 190) * 0.0045 * band;
};
const field = fieldOf(body, ribs);
const charts: Chart[] = [
  ...sculpt(body, { piece: 'body', cell: 0.0125, tris: 2350, soft: 0.03, bump: ribs }),
  ...sculpt(head, { piece: 'body', cell: 0.0075, tris: 850, soft: 0.02, density: 1.4 }),
  ...sculpt(jaw, { piece: 'jaw', cell: 0.008, tris: 240, soft: 0.02 }),
  ...skullTeeth(H, { long: 0.085, count: 9 }),
  ...headEyes(H, 0.048, 0.24),
  ball(headPoint(H, [0, -0.25, 0.12]), 0.05, [0, 0, 1], [['head', 1]], 'gum', { seg: 6, rings: 4 }),
  ...skirt({ piece: 'cloth', top: { y: 0.965, z: 0, rx: 0.135, rz: 0.108 }, bottom: { y: 0.72, z: 0, rx: 0.17, rz: 0.13 }, jag: 0.07, cols: 20, longer: (a) => 0.12 * Math.max(0, Math.cos(a * 2)) }),
];
for (const [s, m] of SIDES) {
  charts.push(...hand(s, m, b.wrist, { size: 0.24, thick: 0.0135, curl: 0.42, claw: 0.07, tris: 300, dir: [0.05, -0.95, 0.3] }));
  charts.push(...foot(s, m, b.ankle, { length: 0.25, width: 0.1, toes: 4, thick: 0.027, ankle: 0.031, claw: 0.026, out: 0.18, tris: 230 }));
}

const flesh = (p: V3, raw: number): Texel => {
  const t = skinTexel(p, [0.66, 0.62, 0.57], [0.52, 0.45, 0.43], 1);
  const vein = smooth(0.86, 0.97, 1 - Math.abs(Math.sin(p[0] * 60 + Math.sin(p[1] * 24) * 2.2 + p[2] * 33))) * 0.18;
  return blend({ ...t, c: mul(t.c, 1 - vein) }, { ...t, c: mul([0.6, 0.4, 0.38], 0.9) }, raw);
};

export const ghoul: CreatureSource = {
  id: 'ghoul',
  height: 1.7,
  far: ['skin'],
  bones: bipedBones(b),
  charts,
  occluders: [field, fieldOf(head), fieldOf(jaw)],
  aoReach: 0.13,
  glow: [1.3, 0.85, 0.1],
  paint: ({ piece, p, uv }) => {
    if (piece === 'cloth') return clothTexel(p, [0.24, 0.23, 0.19], [0.13, 0.12, 0.1], uv);
    if (piece === 'hand' || piece === 'foot') return flesh(p, 0.55);
    const near = (q: V3, r: number): number => smooth(r, r * 0.4, Math.min(...SIDES.map(([, m]) => Math.hypot(...(add(p, mul(m(q), -1)) as [number, number, number])))));
    const raw = Math.max(near(b.knee, 0.08), near(b.elbow, 0.08), near(b.wrist, 0.12), near(b.ankle, 0.12), near(b.shoulder, 0.09) * 0.6);
    const mouth = smooth(0.09, 0.045, Math.hypot(p[0] * 0.8, p[1] - 1.475, p[2] - 0.455)) * (p[1] < 1.49 || piece === 'jaw' ? 1 : 0.3);
    let t = flesh(p, raw * 0.8);
    if (p[2] > 0.4) {
      const socket = Math.min(...SIDES.map(([, m]) => Math.hypot(...(add(p, mul(headPoint(H, m([0.112, 0, 0.28])), -1)) as [number, number, number]))));
      t = { ...t, c: mul(t.c, 0.22 + 0.78 * smooth(0.012, 0.028, socket)) };
    }
    return blend(t, { c: [0.38, 0.13, 0.12], rough: 0.45 }, mouth * 0.6);
  },
  swatches: {
    claw: hornSwatch([0.2, 0.16, 0.14], [0.07, 0.06, 0.06]),
    tooth: hornSwatch([0.5, 0.36, 0.2], [0.85, 0.76, 0.56]),
    gum: () => ({ c: [0.13, 0.03, 0.03], rough: 0.5 }),
    eye: (u, v) => ({ ...eyeSwatch([0.05, 0.03, 0], [1, 0.82, 0.15], [0.35, 0.22, 0.05], 0.1, 0.36)(u, v), glow: v < 0.1 ? 0 : v < 0.36 ? 1 : 0 }),
  },
};
