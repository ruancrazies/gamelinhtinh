/** Gargoyle trưởng thành: broad living statue, curled horns, tall ragged wings, cold blue light glowing through its cracks. */
import type { CreatureSource } from '../lib/creature/bake.ts';
import { armShapes, batWing, bipedBones, both, chain, eyeSwatch, foot, hand, hornSwatch, legShapes, pairBones, SIDES, thorns, type Biped, tilt } from '../lib/creature/kit.ts';
import { add, ball, capsule, ellipsoid, fbm, fieldOf, mix3, mul, sculpt, smooth, spike, tube, type Chart, type Shape, type V3 } from '../lib/creature/sculpt.ts';
import { gargoyleStone } from './gargoyle.ts';

const b: Biped = {
  hips: [0, 0.86, -0.02], spine: [0, 1.0, -0.01], chest: [0, 1.2, 0], neck: [0, 1.43, 0.05], head: [0, 1.53, 0.13], jaw: [0, 1.56, 0.17],
  shoulder: [0.31, 1.38, 0], elbow: [0.42, 1.06, -0.04], wrist: [0.45, 0.79, 0.1],
  hip: [0.15, 0.82, 0], knee: [0.22, 0.48, 0.1], ankle: [0.24, 0.15, -0.05],
};
const TAIL: V3[] = [[0, 0.79, -0.15], [0, 0.58, -0.29], [0.01, 0.35, -0.38], [0.05, 0.16, -0.52], [0.15, 0.09, -0.7]];
const END: V3 = [0.3, 0.14, -0.84];
const head: Shape[] = [
  ellipsoid('head', [0, 1.655, 0.125], [0.112, 0.105, 0.125], 0.045),
  capsule('head', [0, 1.62, 0.18], [0, 1.585, 0.285], 0.078, 0.056, 0.05),
  ellipsoid('head', [0, 1.605, 0.335], [0.042, 0.026, 0.024], 0.018),
  ...[0.215, 0.25, 0.285].map((z, i) => capsule('head', [-0.035, 1.655 - i * 0.013, z], [0.035, 1.655 - i * 0.013, z], 0.0125, 0.0125, 0.008)),
  ...both((_, m) => [
    capsule('head', m([0.018, 1.685, 0.225]), m([0.105, 1.722, 0.16]), 0.024, 0.026, 0.018),
    ellipsoid('head', m([0.088, 1.6, 0.165]), [0.042, 0.036, 0.06], 0.03, tilt(m, [0, 0.4, 0])),
    ellipsoid('head', m([0.062, 1.662, 0.222]), [0.031, 0.018, 0.028], 0.009, tilt(m, [0, 0.35, 0.3]), true),
    ellipsoid('head', m([0.02, 1.6, 0.357]), [0.0095, 0.008, 0.012], 0.005, [0, 0, 0], true),
    capsule('head', m([0.105, 1.66, 0.075]), m([0.21, 1.715, 0.01]), 0.03, 0.006, 0.02),
    ellipsoid('head', m([0.15, 1.69, 0.058]), [0.055, 0.018, 0.014], 0.01, tilt(m, [0.2, 0.45, 0.5]), true),
  ]),
  ellipsoid('head', [0, 1.535, 0.265], [0.05, 0.028, 0.09], 0.012, [0, 0, 0], true),
];
const jaw: Shape[] = [
  ...both((_, m) => [capsule('jaw', m([0.082, 1.585, 0.12]), m([0.034, 1.5, 0.275]), 0.034, 0.027, 0.03)]),
  ellipsoid('jaw', [0, 1.497, 0.235], [0.05, 0.022, 0.075], 0.025),
  capsule('jaw', [0, 1.49, 0.29], [0, 1.445, 0.305], 0.021, 0.006, 0.02),
];
const limbs = { arm: [0.12, 0.085, 0.062, 0.115, 0.1], leg: [0.15, 0.1, 0.07, 0.145, 0.1], k: 0.045 } as const;
const body: Shape[] = [
  ellipsoid('hips', [0, 0.86, -0.01], [0.185, 0.12, 0.135], 0.06),
  capsule('spine', [0, 0.92, 0], [0, 1.1, 0.0], 0.15, 0.17, 0.07),
  ellipsoid('chest', [0, 1.27, -0.01], [0.265, 0.18, 0.16], 0.07, [0.1, 0, 0]),
  capsule('neck', [0, 1.38, 0], [0, 1.6, 0.11], 0.13, 0.092, 0.07),
  ...both((s, m) => [
    ellipsoid('chest', m([0.12, 1.3, 0.115]), [0.128, 0.085, 0.066], 0.022, tilt(m, [-0.15, 0.25, 0.12])),
    ellipsoid(`arm${s}`, m(add(b.shoulder, [0.02, 0.005, 0])), [0.13, 0.13, 0.125], 0.045),
    capsule('chest', m([0.07, 1.47, -0.01]), m([0.25, 1.43, -0.01]), 0.082, 0.082, 0.06),
    ...[0.92, 1.01, 1.1].map((y) => ellipsoid(y > 1.05 ? 'chest' : 'spine', m([0.048, y, 0.142]), [0.046, 0.04, 0.04], 0.013)),
    ellipsoid('chest', m([0.18, 1.14, 0.06]), [0.05, 0.1, 0.09], 0.03),
    ellipsoid(`shin${s}`, m(add(b.knee, [0, 0.01, 0.04])), [0.068, 0.075, 0.062], 0.03),
    ellipsoid('chest', m([0.14, 1.32, -0.12]), [0.1, 0.13, 0.055], 0.04),
  ]),
  ...armShapes(b, limbs),
  ...legShapes(b, limbs),
  capsule('hips', [0, 0.86, -0.06], TAIL[0], 0.12, 0.095, 0.05),
  ...TAIL.map((p, i) => capsule(`tail${i}`, p, TAIL[i + 1] ?? END, 0.092 - i * 0.0155, i === 4 ? 0.014 : 0.0765 - i * 0.0155, 0.03)),
];
const chip = (x: number, y: number, z: number): number => (fbm(x * 7, y * 7, z * 7, 3) - 0.5) * 0.034;
const [field, headField] = [fieldOf(body, chip), fieldOf(head)];

const charts: Chart[] = [
  ...sculpt(body, { piece: 'stone', cell: 0.0185, tris: 2150, soft: 0.04, bump: chip }),
  ...sculpt(head, { piece: 'stone', cell: 0.0095, tris: 780, soft: 0.02, density: 1.4 }),
  ...sculpt(jaw, { piece: 'stone', cell: 0.0105, tris: 140, soft: 0.02, density: 1.2 }),
  ...SIDES.map(([, m]) => ball(m([0.061, 1.661, 0.2]), 0.0205, m([0.25, -0.02, 1]) as V3, [['head', 1]], 'eye', { seg: 8, rings: 5 })),
  ...thorns(field, body, [1.5, 1.42, 1.33, 1.23, 1.12, 0.74, 0.6, 0.46, 0.33].map((y) => ({ from: [0, y + 0.1, -0.9] as V3, to: [0, y, y > 0.8 ? 0 : -0.24] as V3, size: 0.05, lean: [0, 0.55, 0] as V3 })), 'chip', 0.03, 0.6),
  // arrow head of the tail
  spike(add(END, [-0.05, -0.02, 0.05]), add(END, [0.12, 0.05, -0.1]), 0.062, [['tail4', 1]], 'chip', { sides: 4, flat: 0.35 }),
];
for (const [s, m] of SIDES) {
  // horns sweep out, back and up again; a small pair behind
  const horn = [[0.06, 1.74, 0.11], [0.115, 1.8, 0.075], [0.165, 1.865, 0.035], [0.175, 1.935, 0.02], [0.145, 1.99, 0.04]].map((p) => m(p as unknown as V3));
  charts.push(tube(horn.map((at, i) => ({ at, r: [0.043, 0.037, 0.028, 0.018, 0.003][i], skin: [['head', 1]] as const })), 7, { piece: 'horn', density: 1.1 }));
  charts.push(spike(m([0.088, 1.715, 0.03]), m([0.165, 1.8, -0.075]), 0.024, [['head', 1]], 'claw', { sides: 5, steps: 3, bend: m([0.02, -0.01, -0.01]) }));
  // fangs
  charts.push(spike(m([0.036, 1.565, 0.312]), m([0.04, 1.495, 0.318]), 0.0125, [['head', 1]], 'tooth', { sides: 4 }));
  charts.push(spike(m([0.032, 1.51, 0.292]), m([0.036, 1.57, 0.3]), 0.0105, [['jaw', 1]], 'tooth', { sides: 4 }));
  for (const z of [0.28, 0.25, 0.22]) {
    charts.push(spike(m([0.047, 1.565, z]), m([0.047, 1.53, z]), 0.008, [['head', 1]], 'tooth', { sides: 3 }));
    charts.push(spike(m([0.045, 1.512, z - 0.01]), m([0.046, 1.542, z - 0.01]), 0.007, [['jaw', 1]], 'tooth', { sides: 3 }));
  }
  for (const [y, l] of [[0.02, 0.13], [-0.06, 0.1], [-0.14, 0.075]]) charts.push(spike(m(add(mix3(b.elbow, b.wrist, -y * 2), [0.03, 0, -0.04])), m(add(mix3(b.elbow, b.wrist, -y * 2), [0.05, l * 0.7, -0.05 - l])), 0.03, [[`forearm${s}`, 1]], 'chip', { sides: 4, flat: 0.6 }));
  charts.push(spike(m(add(b.shoulder, [0.04, 0.09, -0.03])), m(add(b.shoulder, [0.11, 0.23, -0.07])), 0.04, [[`arm${s}`, 1]], 'chip', { sides: 5 }));
  charts.push(spike(m(add(b.knee, [0, 0.02, 0.08])), m(add(b.knee, [0.02, 0.09, 0.14])), 0.03, [[`shin${s}`, 1]], 'chip', { sides: 4 }));
  charts.push(...hand(s, m, b.wrist, { size: 0.27, thick: 0.027, curl: 0.55, claw: 0.055, tris: 200, piece: 'stone', dir: [0.03, -0.95, 0.3] }));
  charts.push(...foot(s, m, b.ankle, { length: 0.35, width: 0.2, toes: 4, thick: 0.05, ankle: 0.07, claw: 0.055, tris: 200, piece: 'stone', out: 0.25 }));
  charts.push(...batWing(m, {
    arm: `wing${s}`, tip: `wingtip${s}`, root: [0.12, 1.4, -0.13], elbow: [0.34, 1.52, -0.25], wrist: [0.5, 1.86, -0.22],
    tips: [[1.08, 0.86, -0.28], [0.85, 0.98, -0.35], [0.6, 1.08, -0.36]], trail: [0.16, 1.12, -0.18], r: 0.032, scallop: 0.24, thumb: 0.15, claws: 0.075, tris: 150,
  }));
}

export const gargoyleElder: CreatureSource = {
  id: 'gargoyle_2',
  height: 2,
  far: ['skin'],
  bones: [...bipedBones(b), ...chain('tail', 'hips', TAIL), ...pairBones('wing', 'chest', [0.12, 1.4, -0.13]), ...pairBones('wingtip', 'wing*', [0.5, 1.86, -0.22])],
  charts,
  occluders: [field, headField],
  aoReach: 0.14,
  glow: [0.14, 1.3, 1.7],
  paint: ({ piece, p, n }) => {
    const [light, dark]: [V3, V3] = [[0.36, 0.43, 0.52], [0.16, 0.2, 0.26]];
    if (piece === 'wing') {
      const t = gargoyleStone(p, n, 0.2, [0.27, 0.32, 0.4], [0.14, 0.165, 0.21], 1, 0);
      return { ...t, c: mul(t.c, 0.9) };
    }
    if (piece === 'horn') {
      const ring = 0.5 + 0.5 * Math.sin((p[1] * 0.8 + Math.abs(p[0]) * 0.6) * 260);
      return { c: mul([0.3, 0.34, 0.4], 0.55 + ring * 0.5), rough: 0.75, h: ring * 0.004 };
    }
    const cold = piece === 'wingbone' ? 0.3 : 1 - smooth(0.2, 0.12, Math.abs(p[0])) * smooth(0.95, 0.88, p[1]) * smooth(0.55, 0.65, p[1]);
    const t = gargoyleStone(p, n, piece === 'wingbone' ? 0.1 : 0.14, light, dark, cold, 0.4);
    // one long crack down the middle of the chest
    const seam = Math.abs(p[0] + (fbm(p[1] * 14, 3, 1, 2) - 0.5) * 0.05);
    const front = piece === 'stone' && p[2] > 0.08 && p[1] < 1.4 ? smooth(0.85, 0.95, p[1]) * smooth(1.38, 1.3, p[1]) : 0;
    const hot = smooth(0.012, 0.004, seam) * front;
    const eye = Math.hypot(Math.abs(p[0]) - 0.062, p[1] - 1.662, p[2] - 0.215);
    const c = mul(t.c, 0.35 + 0.65 * smooth(0.016, 0.038, eye));
    return { ...t, c: mix3(c, [0.35, 0.92, 1], hot), glow: Math.max(t.glow ?? 0, hot) };
  },
  swatches: {
    claw: hornSwatch([0.27, 0.32, 0.38], [0.12, 0.14, 0.18]),
    tooth: hornSwatch([0.55, 0.52, 0.45], [0.82, 0.78, 0.68]),
    chip: hornSwatch([0.25, 0.3, 0.37], [0.48, 0.56, 0.66]),
    eye: (u, v) => ({ ...eyeSwatch([0.02, 0.2, 0.25], [0.4, 0.95, 1], [0.05, 0.2, 0.26], 0.11, 0.4)(u, v), glow: v < 0.11 ? 0.1 : v < 0.4 ? 0.75 : 0 }),
  },
};
