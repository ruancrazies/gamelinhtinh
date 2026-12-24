/** Gargoyle: living statue, cracked grey stone with embers inside, moss on the shoulders, bat wings. */
import type { CreatureSource, Texel } from '../lib/creature/bake.ts';
import { armShapes, batWing, bipedBones, blend, both, chain, eyeSwatch, foot, hand, hornSwatch, legShapes, pairBones, SIDES, stoneTexel, thorns, type Biped } from '../lib/creature/kit.ts';
import { add, ball, capsule, ellipsoid, fbm, fieldOf, mix3, mul, sculpt, smooth, spike, type Chart, type Shape, type V3 } from '../lib/creature/sculpt.ts';

const b: Biped = {
  hips: [0, 0.66, -0.01], spine: [0, 0.77, 0], chest: [0, 0.92, 0.005], neck: [0, 1.09, 0.02], head: [0, 1.17, 0.06], jaw: [0, 1.185, 0.09],
  shoulder: [0.2, 1.045, 0.0], elbow: [0.29, 0.81, -0.03], wrist: [0.315, 0.605, 0.07],
  hip: [0.105, 0.63, 0], knee: [0.155, 0.365, 0.075], ankle: [0.17, 0.115, -0.035],
};
const TAIL: V3[] = [[0, 0.6, -0.11], [0, 0.44, -0.2], [0.01, 0.27, -0.25], [0.04, 0.12, -0.34], [0.12, 0.05, -0.47]];
const END: V3 = [0.25, 0.03, -0.56];
export const head: Shape[] = [
  ellipsoid('head', [0, 1.265, 0.065], [0.098, 0.098, 0.105], 0.04),
  ellipsoid('head', [0, 1.2, 0.135], [0.068, 0.052, 0.06], 0.035),
  ellipsoid('head', [0, 1.232, 0.192], [0.026, 0.017, 0.017], 0.014),
  capsule('head', [0, 1.29, 0.145], [0, 1.24, 0.185], 0.022, 0.02, 0.025),
  ...both((_, m) => [
    capsule('head', m([0.018, 1.283, 0.162]), m([0.082, 1.312, 0.118]), 0.019, 0.02, 0.016),
    ellipsoid('head', m([0.07, 1.225, 0.115]), [0.034, 0.026, 0.045], 0.025, m([0, 0.4, 0])),
    ellipsoid('head', m([0.047, 1.268, 0.166]), [0.024, 0.014, 0.022], 0.008, m([0, 0.3, 0.25]), true),
    ellipsoid('head', m([0.012, 1.229, 0.208]), [0.0065, 0.0055, 0.008], 0.004, [0, 0, 0], true),
    // ears
    ellipsoid('head', m([0.125, 1.285, 0.035]), [0.062, 0.034, 0.016], 0.018, m([0.2, 0.35, 0.65])),
    capsule('head', m([0.13, 1.29, 0.03]), m([0.188, 1.35, 0.0]), 0.02, 0.005, 0.015),
    ellipsoid('head', m([0.135, 1.292, 0.052]), [0.044, 0.02, 0.012], 0.008, m([0.2, 0.35, 0.65]), true),
  ]),
];
export const jaw: Shape[] = [
  ellipsoid('jaw', [0, 1.152, 0.135], [0.056, 0.026, 0.05], 0.02),
  ...both((_, m) => [capsule('jaw', m([0.07, 1.19, 0.07]), m([0.035, 1.153, 0.14]), 0.025, 0.023, 0.02)]),
];
const limbs = { arm: [0.075, 0.054, 0.042, 0.07, 0.062], leg: [0.1, 0.067, 0.05, 0.095, 0.064], k: 0.03 } as const;
const body: Shape[] = [
  ellipsoid('hips', [0, 0.66, -0.01], [0.135, 0.095, 0.1], 0.04),
  capsule('spine', [0, 0.7, 0], [0, 0.84, 0.0], 0.115, 0.125, 0.05),
  ellipsoid('chest', [0, 0.965, -0.005], [0.175, 0.13, 0.11], 0.05, [0.1, 0, 0]),
  capsule('neck', [0, 1.05, 0.0], [0, 1.2, 0.05], 0.085, 0.072, 0.05),
  ...both((s, m) => [
    ellipsoid('chest', m([0.082, 0.985, 0.075]), [0.085, 0.058, 0.045], 0.02, m([-0.15, 0.25, 0.12])),
    ellipsoid(`arm${s}`, m(add(b.shoulder, [0.012, 0, 0])), [0.085, 0.085, 0.082], 0.035),
    capsule('chest', m([0.05, 1.1, -0.01]), m([0.16, 1.075, -0.01]), 0.052, 0.05, 0.04),
    // abdomen
    ...[0.72, 0.785, 0.85].map((y) => ellipsoid(y > 0.83 ? 'chest' : 'spine', m([0.036, y, 0.1]), [0.034, 0.029, 0.03], 0.012)),
    ellipsoid(`shin${s}`, m(add(b.knee, [0, 0.005, 0.03])), [0.047, 0.05, 0.045], 0.025),
    ellipsoid('chest', m([0.09, 1.0, -0.085]), [0.065, 0.09, 0.035], 0.03),
  ]),
  ...armShapes(b, limbs),
  ...legShapes(b, limbs),
  capsule('hips', [0, 0.65, -0.05], TAIL[0], 0.08, 0.066, 0.04),
  ...TAIL.map((p, i) => capsule(`tail${i}`, p, TAIL[i + 1] ?? END, 0.063 - i * 0.0105, i === 4 ? 0.009 : 0.0525 - i * 0.0105, 0.02)),
];
/** Chiselled planes. */
const chip = (x: number, y: number, z: number): number => (fbm(x * 9, y * 9, z * 9, 3) - 0.5) * 0.02;
const field = fieldOf(body, chip);
const headField = fieldOf(head);

const charts: Chart[] = [
  ...sculpt(body, { piece: 'stone', cell: 0.0135, tris: 2150, soft: 0.03, bump: chip }),
  ...sculpt(head, { piece: 'stone', cell: 0.0078, tris: 900, soft: 0.02, density: 1.4 }),
  ...sculpt(jaw, { piece: 'stone', cell: 0.0085, tris: 130, soft: 0.02, density: 1.2 }),
  ...SIDES.map(([, m]) => ball(m([0.045, 1.2665, 0.147]), 0.0165, m([0.25, -0.02, 1]) as V3, [['head', 1]], 'eye', { seg: 8, rings: 6 })),
  ...thorns(field, body, [1.13, 1.07, 1.0, 0.93, 0.6, 0.5, 0.4, 0.3].map((y) => ({ from: [0, y + 0.08, -0.6] as V3, to: [0, y, y > 0.7 ? 0 : -0.17] as V3, size: 0.034, lean: [0, 0.55, 0] as V3 })), 'chip', 0.03, 0.6),
];
for (const [s, m] of SIDES) {
  charts.push(spike(m([0.05, 1.335, 0.075]), m([0.088, 1.505, 0.055]), 0.0285, [['head', 1]], 'horn', { sides: 7, steps: 6, bend: m([0.045, -0.012, -0.05]) }));
  charts.push(spike(m(add(b.elbow, [0.01, -0.01, -0.03])), m(add(b.elbow, [0.045, 0.075, -0.1])), 0.027, [[`forearm${s}`, 1]], 'chip', { sides: 5, flat: 0.7 }));
  for (const t of [0.35, 0.6]) charts.push(spike(m(add(mix3(b.elbow, b.wrist, t), [0.03, 0, -0.025])), m(add(mix3(b.elbow, b.wrist, t), [0.065, 0.035, -0.055])), 0.016, [[`forearm${s}`, 1]], 'chip', { sides: 4 }));
  charts.push(...hand(s, m, b.wrist, { size: 0.19, thick: 0.0185, curl: 0.5, claw: 0.034, tris: 240, piece: 'stone', dir: [0.03, -0.96, 0.26] }));
  charts.push(...foot(s, m, b.ankle, { length: 0.245, width: 0.14, toes: 4, thick: 0.034, ankle: 0.05, claw: 0.035, tris: 220, piece: 'stone', out: 0.22 }));
  charts.push(...batWing(m, {
    arm: `wing${s}`, tip: `wingtip${s}`, root: [0.075, 1.05, -0.095], elbow: [0.23, 1.16, -0.18], wrist: [0.34, 1.4, -0.16],
    tips: [[0.68, 0.58, -0.2], [0.53, 0.74, -0.25], [0.37, 0.82, -0.26]], trail: [0.11, 0.86, -0.13], r: 0.0215, scallop: 0.2, thumb: 0.1, claws: 0.05, tris: 150,
  }));
}

/** Shared by the grown gargoyle. */
export const gargoyleStone = (p: V3, n: V3, size: number, light: V3, dark: V3, heat: number, moss: number): Texel => {
  const { crack, ...t } = stoneTexel(p, light, dark, size);
  const hot = smooth(0.35, 0.95, crack) * smooth(0.57, 0.66, fbm(p[0] * 3.2 / size * 0.1 + 11, p[1] * 0.32 / size, p[2] * 0.32 / size, 2)) * heat;
  const m = smooth(0.45, 0.85, n[1]) * smooth(0.44, 0.56, fbm(p[0] * 15, p[1] * 15, p[2] * 15 + 3, 3)) * moss;
  const g = fbm(p[0] * 130, p[1] * 130, p[2] * 130, 2);
  const stone: Texel = { ...t, c: mix3(t.c, [0.35, 0.92, 1], hot), glow: hot };
  return m > 0.05 ? { ...blend(stone, { c: mul([0.33, 0.39, 0.14], 0.55 + g * 0.8), rough: 0.98, h: 0.004 + g * 0.004 }, m), glow: hot * (1 - m) } : stone;
};

export const gargoyle: CreatureSource = {
  id: 'gargoyle',
  height: 1.5,
  far: ['skin'],
  bones: [...bipedBones(b), ...chain('tail', 'hips', TAIL), ...pairBones('wing', 'chest', [0.075, 1.05, -0.095]), ...pairBones('wingtip', 'wing*', [0.34, 1.4, -0.16])],
  charts,
  occluders: [field, headField],
  aoReach: 0.1,
  glow: [0.12, 1.05, 1.35],
  paint: ({ piece, p, n }) => {
    if (piece === 'wing') {
      const t = gargoyleStone(p, n, 0.17, [0.36, 0.42, 0.5], [0.2, 0.235, 0.29], 1, 0);
      return { ...t, c: mul(t.c, 0.9) };
    }
    const t = gargoyleStone(p, n, piece === 'wingbone' ? 0.08 : 0.115, [0.48, 0.55, 0.64], [0.24, 0.285, 0.35], piece === 'wingbone' ? 0.3 : 1, 0.45);
    const eye = Math.hypot(Math.abs(p[0]) - 0.047, p[1] - 1.268, p[2] - 0.16);
    return { ...t, c: mul(t.c, 0.35 + 0.65 * smooth(0.014, 0.03, eye)) };
  },
  swatches: {
    claw: hornSwatch([0.32, 0.37, 0.43], [0.14, 0.16, 0.2]),
    horn: hornSwatch([0.36, 0.41, 0.48], [0.16, 0.19, 0.24], 10),
    chip: hornSwatch([0.36, 0.42, 0.5], [0.58, 0.66, 0.75]),
    eye: (u, v) => ({ ...eyeSwatch([0.02, 0.2, 0.25], [0.4, 0.95, 1], [0.05, 0.2, 0.26], 0.11, 0.4)(u, v), glow: v < 0.11 ? 0.1 : v < 0.4 ? 0.75 : 0 }),
  },
};
