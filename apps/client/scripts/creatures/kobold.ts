/** Kobold: small red-scaled miner with a pickaxe, a patched vest and a brass lantern. */
import type { CreatureSource, Texel } from '../lib/creature/bake.ts';
import { armShapes, bipedBones, blend, both, chain, eyeSwatch, foot, hand, hornSwatch, ironTexel, leatherTexel, legShapes, loft, onSurface, scaleTexel, SIDES, skirt, thorns, woodTexel, type Biped } from '../lib/creature/kit.ts';
import { add, ball, capsule, ellipsoid, fbm, fieldOf, mirror, mix3, mul, norm, sculpt, smooth, spike, tube, type Chart, type Shape, type V3 } from '../lib/creature/sculpt.ts';

const b: Biped = {
  hips: [0, 0.42, -0.02], spine: [0, 0.49, -0.01], chest: [0, 0.59, 0.01], neck: [0, 0.7, 0.05], head: [0, 0.8, 0.11], jaw: [0, 0.795, 0.13],
  shoulder: [0.125, 0.67, 0.02], elbow: [0.185, 0.51, -0.015], wrist: [0.2, 0.37, 0.065],
  hip: [0.07, 0.4, -0.01], knee: [0.115, 0.245, 0.075], ankle: [0.125, 0.085, -0.03],
};
const TAIL: V3[] = [[0, 0.385, -0.09], [0, 0.29, -0.17], [0, 0.185, -0.235], [0, 0.1, -0.33], [0, 0.05, -0.45]];
const END: V3 = [0, 0.03, -0.6];
const head: Shape[] = [
  ellipsoid('head', [0, 0.85, 0.105], [0.068, 0.062, 0.08], 0.03),
  capsule('head', [0, 0.84, 0.15], [0, 0.815, 0.265], 0.052, 0.031, 0.03),
  ellipsoid('head', [0, 0.829, 0.268], [0.03, 0.019, 0.022], 0.015),
  ...both((_, m) => [
    capsule('head', m([0.056, 0.883, 0.105]), m([0.034, 0.863, 0.2]), 0.0185, 0.0125, 0.012),
    ellipsoid('head', m([0.052, 0.815, 0.1]), [0.032, 0.036, 0.05], 0.025),
    ellipsoid('head', m([0.066, 0.854, 0.16]), [0.02, 0.0135, 0.022], 0.008, m([0, 0.35, 0.15]), true),
    ellipsoid('head', m([0.017, 0.84, 0.288]), [0.0065, 0.005, 0.008], 0.004, [0, 0, 0], true),
  ]),
];
const jaw: Shape[] = [
  capsule('jaw', [0, 0.788, 0.12], [0, 0.782, 0.25], 0.034, 0.02, 0.02),
  ...both((_, m) => [capsule('jaw', m([0.045, 0.805, 0.1]), m([0.018, 0.787, 0.24]), 0.021, 0.0165, 0.018)]),
];
const limbs = { arm: [0.042, 0.031, 0.024, 0.036, 0.034], leg: [0.062, 0.042, 0.028, 0.056, 0.036], k: 0.025 } as const;
const body: Shape[] = [
  ellipsoid('hips', [0, 0.42, -0.02], [0.092, 0.07, 0.078], 0.03),
  capsule('spine', [0, 0.45, -0.01], [0, 0.55, 0.005], 0.078, 0.084, 0.04),
  ellipsoid('chest', [0, 0.62, 0.01], [0.105, 0.09, 0.08], 0.04, [0.2, 0, 0]),
  capsule('neck', [0, 0.67, 0.03], [0, 0.82, 0.095], 0.063, 0.053, 0.04),
  ...armShapes(b, limbs),
  ...legShapes(b, limbs),
  ...TAIL.map((p, i) => capsule(`tail${i}`, p, TAIL[i + 1] ?? END, 0.056 - i * 0.0098, i === 4 ? 0.006 : 0.0465 - i * 0.0098, 0.02)),
  capsule('hips', [0, 0.42, -0.04], TAIL[0], 0.07, 0.058, 0.03),
];
const vest: Shape[] = [
  ellipsoid('chest', [0, 0.625, 0.008], [0.124, 0.1, 0.1], 0.03, [0.2, 0, 0]),
  capsule('spine', [0, 0.52, 0.0], [0, 0.56, 0.0], 0.1, 0.105, 0.04),
  ...both((_, m) => [ellipsoid('chest', m([0.095, 0.69, 0.015]), [0.05, 0.028, 0.058], 0.025, m([0, 0, -0.35]))]),
  ...both((s, m) => [ellipsoid(`arm${s}`, m([0.165, 0.655, 0.02]), [0.04, 0.052, 0.052], 0.008, [0, 0, 0], true)]),
  // open front, wider at the neck, cut hem
  ellipsoid('chest', [0, 0.6, 0.12], [0.032, 0.2, 0.06], 0.006, [0.1, 0, 0], true),
  ellipsoid('chest', [0, 0.735, 0.085], [0.062, 0.075, 0.075], 0.01, [0, 0, 0], true),
  ellipsoid('spine', [0, 0.4, 0], [0.3, 0.075, 0.3], 0.004, [0, 0, 0], true),
];
const crumple = (x: number, y: number, z: number): number => (fbm(x * 24, y * 11, z * 24, 3) - 0.5) * 0.014;
const field = fieldOf(body);
const headField = fieldOf(head);

const charts: Chart[] = [
  ...sculpt(body, { piece: 'scale', cell: 0.0095, tris: 2050, soft: 0.02 }),
  ...sculpt(head, { piece: 'head', cell: 0.0058, tris: 800, soft: 0.02, density: 1.5 }),
  ...sculpt(jaw, { piece: 'head', cell: 0.006, tris: 200, soft: 0.01, density: 1.3 }),
  ...sculpt(vest, { piece: 'vest', cell: 0.0095, tris: 620, soft: 0.04, bump: crumple }),
  ...SIDES.map(([, m]) => ball(m([0.0485, 0.853, 0.156]), 0.0145, m([1, 0.02, 0.62]) as V3, [['head', 1]], 'eye', { seg: 8, rings: 6 })),
];
// ridge from the crown to the tail
const ridge = [
  ...[0.905, 0.87, 0.825, 0.78, 0.735].map((y, i) => ({ from: [0, y + 0.06, 0.02 - i * 0.012 - 0.12] as V3, to: [0, y - 0.04, 0.09 - i * 0.012] as V3, size: 0.026, lean: [0, 0.2, -0.6] as V3 })),
  ...[0.36, 0.31, 0.255, 0.2, 0.15].map((y, i) => ({ from: [0, y + 0.2, -0.24 - i * 0.045] as V3, to: [0, y - 0.05, -0.115 - i * 0.045] as V3, size: 0.026 - i * 0.002, lean: [0, 0.1, -0.7] as V3 })),
];
charts.push(...thorns(field, body, ridge.filter((r) => r.from[1] < 0.96 && r.to[1] < 0.8), 'thorn', 0.02));
charts.push(...thorns(headField, head, [{ from: [0, 1.0, 0.07], to: [0, 0.85, 0.1], size: 0.022, lean: [0, 0, -0.8] }, { from: [0, 1.0, 0.03], to: [0, 0.84, 0.08], size: 0.024, lean: [0, 0, -0.8] }], 'thorn', 0.02));
for (const [s, m] of SIDES) {
  const H1 = [['head', 1]] as const;
  charts.push(spike(m([0.043, 0.892, 0.075]), m([0.072, 0.99, -0.045]), 0.0185, H1, 'horn', { sides: 7, steps: 5, bend: m([0.018, -0.022, -0.018]) }));
  for (const [y, z, l] of [[0.852, 0.075, 0.042], [0.822, 0.07, 0.05], [0.795, 0.085, 0.036]] as const) {
    const p = onSurface(headField, m([0.2, y, z]), [0, y, z]);
    charts.push(spike(p, m(add(m(p), [l * 0.75, 0.006, -l * 0.7])), 0.0105, H1, 'thorn', { sides: 4, flat: 0.5 }));
  }
  for (let i = 0; i < 4; i++) {
    const x = 0.013 + i * 0.0042;
    charts.push(spike(m([x + 0.006, 0.803, 0.262 - i * 0.032]), m([x + 0.007, 0.79, 0.263 - i * 0.032]), 0.0042, H1, 'tooth', { sides: 3 }));
  }
  for (const t of [0.2, 0.42, 0.62]) {
    const p = mix3(b.elbow, b.wrist, t);
    charts.push(spike(m(add(p, [0.012, 0, -0.022])), m(add(p, [0.026, 0.02, -0.056])), 0.0095, [[`forearm${s}`, 1]], 'thorn', { sides: 4, flat: 0.5 }));
  }
  charts.push(...hand(s, m, b.wrist, { size: 0.135, thick: 0.0115, curl: s === 'R' ? 0.95 : 0.4, claw: 0.026, fingers: 3, tris: 230, dir: [0.05, -0.95, 0.3] }));
  charts.push(...foot(s, m, b.ankle, { length: 0.19, width: 0.1, toes: 3, thick: 0.023, ankle: 0.029, claw: 0.032, out: 0.25, tris: 230 }));
}
// belt, loin flap, lacing
const belt = (y: number, tilt: number, r: number): Chart => loft('leather', Array.from({ length: 15 }, (_, i) => {
  const a = (i / 14) * Math.PI * 2;
  return { at: [Math.sin(a) * (0.1 + r), y + Math.sin(a) * tilt, -0.01 + Math.cos(a) * (0.09 + r)] as V3, w: 0.0135, h: 0.004, skin: [['hips', 1]] as const };
}), [0, 1, 0], { density: 0.7 });
charts.push(belt(0.468, 0.006, 0), belt(0.445, -0.018, 0.006));
charts.push(loft('brass', [-0.018, 0.018].map((x) => ({ at: [x, 0.468, 0.086] as V3, w: 0.017, h: 0.004, skin: [['hips', 1]] as const })), [0, 1, 0]));
charts.push(...skirt({ piece: 'vest', top: { y: 0.45, z: -0.012, rx: 0.1, rz: 0.088 }, bottom: { y: 0.385, z: -0.012, rx: 0.12, rz: 0.1 }, jag: 0.022, cols: 14, rows: 2, follow: 0.5 }));
for (const [a, c] of [[0.64, 0.6], [0.6, 0.64]] as const) charts.push(tube([[-0.032, a, 0.1], [0, (a + c) / 2, 0.108], [0.032, c, 0.1]].map((at) => ({ at: at as unknown as V3, r: 0.0032, skin: [['chest', 1]] as const })), 3, { piece: 'leather', density: 0.6 }));
// lantern on the left hip
const L: V3 = [0.125, 0.36, 0.055];
const K = [['hips', 1]] as const;
charts.push(
  tube(([[-0.05, 0.026], [-0.036, 0.027], [-0.032, 0.0185]] as const).map(([y, r]) => ({ at: add(L, [0, y, 0]), r, skin: K })), 8, { piece: 'brass' }),
  tube(([[-0.032, 0.0165], [-0.014, 0.0225], [0.006, 0.0225], [0.022, 0.015]] as const).map(([y, r]) => ({ at: add(L, [0, y, 0]), r, skin: K })), 8, { piece: 'flame' }),
  tube(([[0.02, 0.02], [0.03, 0.021], [0.043, 0.012], [0.055, 0.0125]] as const).map(([y, r]) => ({ at: add(L, [0, y, 0]), r, skin: K })), 8, { piece: 'brass' }),
  tube([[-0.028, -0.036], [-0.031, 0.01], [-0.018, 0.062], [0, 0.076], [0.018, 0.062], [0.031, 0.01], [0.028, -0.036]].map(([z, y]) => ({ at: add(L, [0, y, z]), r: 0.0032, skin: K })), 4, { piece: 'brass', density: 0.6 }),
  tube([[0, 0.073, 0], [-0.012, 0.1, -0.012]].map((d) => ({ at: add(L, d as unknown as V3), r: 0.0028, skin: K })), 4, { piece: 'brass', density: 0.6 }),
);
// pickaxe in the right hand, head towards the ground in front
const grip = mirror(add(b.wrist, [-0.012, -0.05, 0.028]));
const dir = norm([-0.12, -0.42, 0.9]);
const P = [['handR', 1]] as const;
const at = (d: number): V3 => add(grip, mul(dir, d));
charts.push(tube([-0.17, -0.06, 0.12, 0.3].map((d, i) => ({ at: at(d), r: 0.0125 + i * 0.0012, skin: P })), 6, { piece: 'wood' }));
const cross: V3 = norm([0, 0.9, 0.42]);
charts.push(loft('iron', [-0.2, -0.14, -0.07, -0.02, 0.02, 0.07, 0.14, 0.2].map((t, i) => ({ at: add(at(0.265 - t * t * 1.25), mul(cross, t)), w: [0.0015, 0.0085, 0.012, 0.019, 0.019, 0.012, 0.0085, 0.0015][i], h: [0.0015, 0.0095, 0.014, 0.021, 0.021, 0.014, 0.0095, 0.0015][i], skin: P })), norm([1, 0, 0.12]), { density: 1.1 }));

const RED: [V3, V3] = [[0.6, 0.245, 0.165], [0.3, 0.1, 0.07]];
const scales = (piece: string, p: V3, n: V3, size: number): Texel => {
  const red = scaleTexel(p, RED[0], RED[1], size);
  // pale belly, throat and inner limbs
  const front = piece === 'head' ? 0 : smooth(0.35, 0.75, n[2]) * smooth(0.075, 0.045, Math.abs(p[0])) * smooth(0.36, 0.42, p[1]);
  const inner = piece === 'head' ? 0 : smooth(0.35, 0.8, -Math.sign(p[0]) * n[0]) * smooth(0.06, 0.09, Math.abs(p[0])) * 0.65;
  const under = p[2] < -0.1 ? smooth(0.3, 0.7, -n[1]) * 0.8 : 0;
  const plates = 0.5 + 0.5 * Math.abs(Math.sin(p[1] * 150));
  const pale: Texel = { c: mul(mix3([0.5, 0.36, 0.23], [0.72, 0.58, 0.4], plates), 0.82 + 0.3 * fbm(p[0] * 40, p[1] * 40, p[2] * 40, 3)), rough: 0.62, h: plates * 0.0012 };
  return blend(red, pale, Math.max(front, inner, under));
};

export const kobold: CreatureSource = {
  id: 'kobold',
  height: 1,
  far: ['skin'],
  bones: [...bipedBones(b), ...chain('tail', 'hips', TAIL)],
  charts,
  occluders: [field, headField, fieldOf(vest)],
  aoReach: 0.07,
  glow: [1.15, 0.6, 0.13],
  paint: ({ piece, p, n }) => {
    if (piece === 'vest') {
      const t = leatherTexel(p, mix3([0.36, 0.25, 0.16], [0.44, 0.31, 0.19], smooth(0.45, 0.55, fbm(p[0] * 13 + 5, p[1] * 13, p[2] * 13, 2))));
      const seam = Math.abs(fbm(p[0] * 13 + 5, p[1] * 13, p[2] * 13, 2) - 0.5);
      return { ...t, c: mul(t.c, 0.55 + 0.45 * smooth(0, 0.018, seam)) };
    }
    if (piece === 'leather') return leatherTexel(p, [0.27, 0.17, 0.1]);
    if (piece === 'wood') return woodTexel(p, dir, [0.46, 0.33, 0.2], [0.22, 0.14, 0.08]);
    if (piece === 'iron') return ironTexel(p, 0.4);
    if (piece === 'brass') return { c: mul([0.62, 0.46, 0.2], 0.6 + 0.6 * fbm(p[0] * 70, p[1] * 70, p[2] * 70, 3)), rough: 0.38, metal: 0.75 };
    if (piece === 'flame') return { c: [0.95, 0.75, 0.4], rough: 0.15, glow: 0.55 + 0.45 * smooth(0.03, 0, Math.abs(p[1] - L[1] + 0.006)) };
    let t = scales(piece, p, n, piece === 'head' ? 0.0125 : 0.021);
    if (piece === 'head') {
      const pale = smooth(0.822, 0.8, p[1]);
      t = blend(t, { c: mul([0.7, 0.55, 0.38], 0.85 + 0.3 * fbm(p[0] * 60, p[1] * 60, p[2] * 60, 2)), rough: 0.6 }, pale * 0.8);
      const eye = Math.hypot(Math.abs(p[0]) - 0.06, p[1] - 0.854, p[2] - 0.16);
      t = { ...t, c: mul(t.c, 0.35 + 0.65 * smooth(0.012, 0.026, eye)) };
    }
    return t;
  },
  swatches: {
    claw: hornSwatch([0.3, 0.24, 0.19], [0.12, 0.1, 0.09]),
    horn: hornSwatch([0.33, 0.28, 0.23], [0.16, 0.14, 0.12], 9),
    thorn: hornSwatch([0.45, 0.14, 0.09], [0.68, 0.42, 0.28]),
    tooth: hornSwatch([0.7, 0.6, 0.42], [0.9, 0.85, 0.7]),
    eye: eyeSwatch([0.03, 0.02, 0.01], [0.9, 0.55, 0.1], [0.3, 0.13, 0.05], 0.13, 0.42),
  },
};
