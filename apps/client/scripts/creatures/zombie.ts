/** Thây ma: a dead villager in a torn tunic, one shoe lost, head lolling. */
import type { CreatureSource, Texel } from '../lib/creature/bake.ts';
import { along, armShapes, bipedBones, blend, both, clothTexel, eyeSwatch, foot, hand, headEyes, headPoint, hornSwatch, leatherTexel, SIDES, skinTexel, skirt, skullShapes, skullTeeth, tufts, type Biped, type HeadFrame } from '../lib/creature/kit.ts';
import { add, ball, capsule, ellipsoid, fbm, fieldOf, mirror, mix3, mul, sculpt, smooth, tube, type Chart, type Shape, type V3 } from '../lib/creature/sculpt.ts';

const b: Biped = {
  hips: [0, 0.93, 0], spine: [0, 1.06, 0], chest: [0, 1.22, 0.02], neck: [0, 1.43, 0.05], head: [0, 1.5, 0.1], jaw: [0, 1.555, 0.14],
  shoulder: [0.175, 1.38, 0.03], elbow: [0.255, 1.1, 0.0], wrist: [0.275, 0.86, 0.09],
  hip: [0.095, 0.92, 0], knee: [0.13, 0.51, 0.045], ankle: [0.15, 0.09, -0.02],
};
const H: HeadFrame = { at: [0, 1.605, 0.135], size: 0.265 };
const { head, jaw } = skullShapes(H, 0.75, { ears: true, nose: true });
const bareLimbs = { arm: [0.045, 0.036, 0.027, 0.042, 0.042], leg: [0.06, 0.045, 0.034, 0.06, 0.05], k: 0.03 } as const;

const skinned: Shape[] = [
  capsule('neck', [0, 1.38, 0.03], [0, 1.52, 0.1], 0.058, 0.052, 0.04),
  capsule('chest', [0, 1.36, 0.07], [0, 1.28, 0.09], 0.05, 0.04, 0.04),
  ...head,
];
const arms = armShapes(b, bareLimbs);
const calves = both((s, m) => [
  capsule(`shin${s}`, m(mix3(b.knee, b.ankle, 0.35)), m(b.ankle), 0.048, 0.033, 0.03),
  capsule(`shin${s}`, m(b.knee), m(mix3(b.knee, b.ankle, 0.4)), 0.045, 0.048, 0.03),
]);
const tunic: Shape[] = [
  ellipsoid('chest', [0, 1.27, 0.015], [0.175, 0.17, 0.125], 0.04, [0.1, 0, 0]),
  capsule('spine', [0, 1.12, 0.01], [0, 1.0, 0.0], 0.135, 0.125, 0.07),
  ...both((s, m) => [
    capsule('chest', m([0.05, 1.395, 0.02]), m([0.165, 1.385, 0.02]), 0.055, 0.062, 0.05),
    capsule(`arm${s}`, m(b.shoulder), m(mix3(b.shoulder, b.elbow, 0.75)), 0.06, 0.068, 0.045),
  ]),
  // open neck
  ellipsoid('chest', [0, 1.42, 0.13], [0.05, 0.12, 0.06], 0.02, [0.2, 0, 0], true),
];
const folds = (x: number, y: number, z: number): number => (fbm(x * 13, y * 5 + 3, z * 13, 3) - 0.5) * 0.03;
const trousers: Shape[] = [
  ellipsoid('hips', [0, 0.92, 0], [0.145, 0.1, 0.115], 0.04),
  ...both((s, m) => [
    capsule(`thigh${s}`, m(b.hip), m(b.knee), 0.088, 0.066, 0.04),
    capsule(`shin${s}`, m(b.knee), m(mix3(b.knee, b.ankle, 0.5)), 0.066, 0.062, 0.03),
  ]),
  // torn knee
  ellipsoid('shinL', add(b.knee, [0, 0.01, 0.065]), [0.04, 0.05, 0.03], 0.015, [0, 0, 0], true),
];
const all = [fieldOf(skinned), fieldOf(arms), fieldOf(tunic, folds), fieldOf(trousers, folds), fieldOf(calves)];
const headField = fieldOf(head);

const charts: Chart[] = [
  ...sculpt(skinned, { piece: 'skin', cell: 0.0095, tris: 1250, soft: 0.03, density: 1.4 }),
  ...sculpt(jaw, { piece: 'jaw', cell: 0.008, tris: 170, soft: 0.02, density: 1.2 }),
  ...sculpt(arms, { piece: 'skin', cell: 0.012, tris: 420, soft: 0.03 }),
  ...sculpt(calves, { piece: 'skin', cell: 0.014, tris: 200, soft: 0.03 }),
  ...sculpt(tunic, { piece: 'tunic', cell: 0.014, tris: 850, soft: 0.05, bump: folds }),
  ...sculpt(trousers, { piece: 'trousers', cell: 0.014, tris: 620, soft: 0.05, bump: folds }),
  ...skullTeeth(H, { long: 0.034, count: 8, width: 0.03 }),
  ...headEyes(H, 0.054, 0.238),
  ball(headPoint(H, [0, -0.27, 0.13]), 0.043, [0, 0, 1], [['head', 1]], 'gum', { seg: 6, rings: 4 }),
  ...skirt({ piece: 'tunic', top: { y: 1.035, z: 0.005, rx: 0.15, rz: 0.13 }, bottom: { y: 0.76, z: 0, rx: 0.205, rz: 0.165 }, jag: 0.05, cols: 20, rows: 4, follow: 0.65 }),
  // rope belt
  tube(Array.from({ length: 13 }, (_, i) => ({ at: [Math.sin((i / 12) * Math.PI * 2) * 0.153, 1.035 - 0.008 * Math.cos((i / 12) * Math.PI * 2), 0.005 + Math.cos((i / 12) * Math.PI * 2) * 0.135] as V3, r: 0.0115, skin: [['hips', 0.5], ['spine', 0.5]] as const })), 5, { piece: 'rope', density: 0.6 }),
  tube([[0.02, 1.03, 0.145], [0.035, 0.93, 0.17], [0.03, 0.8, 0.185]].map((at) => ({ at: at as unknown as V3, r: 0.009, skin: [['hips', 1]] as const })), 4, { piece: 'rope', density: 0.6 }),
];
for (const [s, m] of SIDES) {
  // ragged sleeve and trouser hems
  for (const [a, c, r0, r1, bone, len] of [[b.shoulder, b.elbow, 0.071, 0.082, `arm${s}`, 0.09], [b.knee, b.ankle, 0.062, 0.072, `shin${s}`, 0.1]] as const) {
    const t0 = bone.startsWith('arm') ? 0.68 : 0.42;
    const top = mix3(a, c, t0);
    charts.push(...skirt({ piece: bone.startsWith('arm') ? 'tunic' : 'trousers', top: { y: 0, z: 0, rx: r0, rz: r0 }, bottom: { y: -len, z: 0, rx: r1, rz: r1 }, jag: 0.035, cols: 10, rows: 2, seed: bone.length + (s === 'L' ? 1 : 9), bones: { top: bone, left: bone, right: bone } }).map((ch) => ({
      ...ch,
      verts: ch.verts.map((v) => {
        const at = add(mix3(top, c, (-v.p[1] / len) * 0.3), [v.p[0], v.p[1] * 0.15, v.p[2]]);
        return { ...v, p: m(at), n: m(v.n) };
      }),
    })));
  }
  charts.push(...hand(s, m, b.wrist, { size: 0.19, thick: 0.0125, curl: s === 'L' ? 0.4 : 0.22, tris: 270, dir: [0.02, -0.95, 0.3] }));
}
const shoe: Shape[] = [
  capsule('footR', mirror(add(b.ankle, [0, 0.035, 0])), mirror(add(b.ankle, [0, -0.03, 0])), 0.053, 0.05, 0.02),
  capsule('footR', mirror(add(b.ankle, [0, -0.045, -0.025])), mirror(add(b.ankle, [0.025, -0.052, 0.13])), 0.042, 0.036, 0.04),
  ellipsoid('footR', mirror(add(b.ankle, [0.022, -0.045, 0.12])), [0.05, 0.036, 0.07], 0.03),
  ellipsoid('footR', mirror(add(b.ankle, [0.01, -0.112, 0.05])), [0.12, 0.022, 0.2], 0.004, [0, 0, 0], true),
];
charts.push(...foot('L', (p) => p, b.ankle, { length: 0.255, width: 0.1, toes: 5, thick: 0.028, ankle: 0.035, out: 0.2, tris: 260 }));
charts.push(...sculpt(shoe, { piece: 'shoe', cell: 0.009, tris: 220, soft: 0.02 }));
// thin hair around a bald crown
charts.push(
  ...tufts({
    field: headField, shapes: head, count: 84, seed: 4, soft: 0.02,
    from: (r) => {
      const a = (r() - 0.5) * 4.7 + Math.PI;
      return { from: headPoint(H, [Math.sin(a) * 0.9, 0.12 + r() * 0.42, -0.06 + Math.cos(a) * 0.9]), to: headPoint(H, [0, 0.1 + r() * 0.1, -0.06]) };
    },
    hair: (_, n, r) => ({ dir: add(along([0, -1, -0.15], n), mul(n, 0.1)), length: 0.05 + r() * 0.08, width: 0.0075 }),
  }),
);

const dead = (p: V3): Texel => {
  const t = skinTexel(p, [0.37, 0.48, 0.52], [0.21, 0.28, 0.34], 1);
  const sore = smooth(0.62, 0.72, fbm(p[0] * 16 + 4, p[1] * 16, p[2] * 16, 3));
  return blend(t, { c: [0.2, 0.12, 0.17], rough: 0.5, h: -0.001 }, sore * 0.75);
};

export const zombie: CreatureSource = {
  id: 'zombie',
  height: 1.75,
  far: ['skin'],
  bones: bipedBones(b),
  charts,
  occluders: all,
  aoReach: 0.12,
  glow: [0.25, 1.1, 1.0],
  paint: ({ piece, p, uv }) => {
    if (piece === 'tunic') {
      const t = clothTexel(p, [0.25, 0.29, 0.29], [0.12, 0.14, 0.15], uv[1] > 0.6 || p[1] > 1.05 ? null : uv);
      const blood = smooth(0.66, 0.74, fbm(p[0] * 10 + 7, p[1] * 7, p[2] * 10, 4));
      return blend(t, { c: [0.24, 0.11, 0.08], rough: 0.8 }, blood * 0.7);
    }
    if (piece === 'trousers') return clothTexel(p, [0.17, 0.19, 0.21], [0.09, 0.1, 0.115]);
    if (piece === 'rope') return { c: mul([0.42, 0.33, 0.2], 0.65 + 0.4 * Math.abs(Math.sin(uv[1] * 160 + uv[0] * 90))), rough: 0.95, h: Math.abs(Math.sin(uv[1] * 160 + uv[0] * 90)) * 0.002 };
    if (piece === 'shoe') return leatherTexel(p, [0.3, 0.21, 0.14]);
    let t = dead(p);
    if (p[1] > 1.45) {
      const socket = Math.min(...SIDES.map(([, m]) => Math.hypot(...(add(p, mul(headPoint(H, m([0.112, 0, 0.29])), -1)) as [number, number, number]))));
      t = { ...t, c: mul(t.c, 0.55 + 0.45 * smooth(0.014, 0.036, socket)) };
      const lips = smooth(0.05, 0.02, Math.hypot(p[0] * 0.6, p[1] - (H.at[1] - 0.07), p[2] - 0.225));
      t = blend(t, { c: [0.24, 0.13, 0.12], rough: 0.5 }, lips * 0.45);
      const scalp = smooth(0.0, -0.1, p[2] - H.at[2] + (p[1] - H.at[1]) * 0.2) * smooth(1.6, 1.64, p[1]);
      t = { ...t, c: mul(t.c, 1 - scalp * 0.25) };
    }
    if (piece === 'hand') t = blend(t, { ...t, c: [0.19, 0.25, 0.31] }, smooth(0.8, 0.68, p[1]) * 0.7);
    return t;
  },
  swatches: {
    tooth: hornSwatch([0.4, 0.3, 0.16], [0.72, 0.62, 0.42]),
    gum: () => ({ c: [0.1, 0.04, 0.04], rough: 0.5 }),
    tuft: (u, v) => ({ c: mul(mix3([0.12, 0.14, 0.15], [0.3, 0.35, 0.36], v), 0.75 + u * 0.4), rough: 0.9 }),
    eye: (u, v) => ({ ...eyeSwatch([0.85, 1, 0.95], [0.4, 0.9, 0.82], [0.16, 0.24, 0.25], 0.12, 0.36)(u, v), glow: v < 0.36 ? 0.7 : 0 }),
  },
};
