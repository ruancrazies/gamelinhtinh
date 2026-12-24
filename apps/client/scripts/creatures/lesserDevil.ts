/** Tiểu ác ma hoang: stooped demon gone wild, skin charred black over live embers, scraps of black and gold court armour, a torn slave collar. */
import type { CreatureSource, Texel } from '../lib/creature/bake.ts';
import { faceShapes, faceTint, links, sweep } from '../lib/creature/face.ts';
import { armShapes, batWing, bipedBones, blend, both, chain, clothTexel, hand, headPoint, hornSwatch, ironTexel, leatherTexel, legShapes, loft, onSurface, pairBones, SIDES, skinTexel, skirt, tilt, tufts, type Biped, type HeadFrame } from '../lib/creature/kit.ts';
import { cracksAt, fireSwatch } from '../lib/creature/quad.ts';
import { add, ball, capsule, ellipsoid, fbm, fieldOf, mix3, mul, norm, sculpt, smooth, spike, type Chart, type Shape, type V3 } from '../lib/creature/sculpt.ts';

const b: Biped = {
  hips: [0, 0.93, -0.03], spine: [0, 1.03, -0.03], chest: [0, 1.16, -0.02], neck: [0, 1.36, 0.045], head: [0, 1.425, 0.115], jaw: [0, 1.47, 0.14],
  shoulder: [0.215, 1.315, 0], elbow: [0.31, 1.045, -0.045], wrist: [0.35, 0.8, 0.075],
  hip: [0.1, 0.9, -0.02], knee: [0.165, 0.57, 0.125], ankle: [0.165, 0.29, -0.12],
};
const H: HeadFrame = { at: [0, 1.525, 0.17], size: 0.265 };
const P = (x: number, y: number, z: number): V3 => headPoint(H, [x, y, z]);
const TAIL: V3[] = [[0, 0.88, -0.12], [0, 0.72, -0.2], [0, 0.55, -0.27], [0.01, 0.4, -0.37], [0.04, 0.31, -0.51]];
const END: V3 = [0.09, 0.29, -0.67];
const limbs = { arm: [0.066, 0.046, 0.034, 0.063, 0.052], leg: [0.092, 0.06, 0.037, 0.092, 0.05], k: 0.03 } as const;
const { head, jaw } = faceShapes(H, { brow: 1.6, jaw: 1.05, nose: 1.15, cheeks: 1.3 });
// open snarl
head.push(ellipsoid('head', P(0, -0.24, 0.3), mul([0.13, 0.05, 0.13], H.size), 0.012 * H.size, [0, 0, 0], true));
const trunk: Shape[] = [
  ellipsoid('hips', [0, 0.92, -0.025], [0.128, 0.085, 0.092], 0.035),
  capsule('spine', [0, 0.97, -0.02], [0, 1.09, -0.015], 0.092, 0.1, 0.05),
  ellipsoid('chest', [0, 1.225, -0.01], [0.168, 0.135, 0.108], 0.05, [0.25, 0, 0]),
  capsule('neck', [0, 1.33, 0.0], [0, 1.47, 0.13], 0.07, 0.056, 0.04),
  ...both((s, m) => [
    ellipsoid('chest', m([0.077, 1.245, 0.083]), [0.08, 0.055, 0.035], 0.018, tilt(m, [-0.05, 0.25, 0.12])),
    capsule('chest', m([0.05, 1.36, -0.01]), m([0.18, 1.34, 0]), 0.045, 0.05, 0.035),
    ellipsoid('chest', m([0.09, 1.27, -0.085]), [0.065, 0.095, 0.035], 0.025),
    ...[0.985, 1.045, 1.105].map((y) => ellipsoid('spine', m([0.031, y, 0.07]), [0.029, 0.026, 0.02], 0.009)),
    ...[0, 1, 2].map((i) => capsule('chest', m([0.055, 1.165 - i * 0.03, 0.085 - i * 0.006]), m([0.145, 1.185 - i * 0.03, 0.02]), 0.011, 0.01, 0.012)),
    ellipsoid(`arm${s}`, m([0.225, 1.31, 0]), [0.068, 0.072, 0.068], 0.025),
  ]),
];
const body: Shape[] = [
  ...trunk, ...armShapes(b, limbs), ...legShapes(b, limbs),
  ...both((s, m) => [
    capsule(`foot${s}`, m(b.ankle), m([0.17, 0.1, -0.045]), 0.037, 0.034, 0.018),
    ellipsoid(`shin${s}`, m(add(b.knee, [0, 0.005, 0.03])), [0.042, 0.05, 0.036], 0.02),
  ]),
  capsule('hips', [0, 0.92, -0.06], TAIL[0], 0.055, 0.034, 0.03),
  ...TAIL.map((p, i) => capsule(`tail${i}`, p, TAIL[i + 1] ?? END, 0.031 - i * 0.0045, 0.0265 - i * 0.0045, 0.012)),
];
const [field, trunkField, headField, jawField] = [fieldOf(body), fieldOf(trunk), fieldOf(head), fieldOf(jaw)];
const charts: Chart[] = [
  ...sculpt(body, { piece: 'body', cell: 0.0148, tris: 1390, soft: 0.03 }),
  ...sculpt(head, { piece: 'face', cell: 0.0072, tris: 640, soft: 0.02, density: 1.7 }),
  ...sculpt(jaw, { piece: 'face', cell: 0.0088, tris: 160, soft: 0.02, density: 1.4 }),
  ball(P(0, -0.23, 0.13), 0.125 * H.size, [0, 0, 1], [['head', 1]], 'gum', { seg: 7, rings: 4 }),
  spike(add(END, [-0.02, -0.005, 0.02]), add(END, [0.05, 0.03, -0.11]), 0.035, [['tail4', 1]], 'claw', { sides: 4, flat: 0.35 }),
  // mane: down the back of the head, neck and between the shoulders
  ...tufts({
    field: (x, y, z) => Math.min(field(x, y, z), headField(x, y, z)), shapes: [...body, ...head], count: 96, seed: 12, soft: 0.03,
    from: (r) => { const a = (r() - 0.5) * 2.6; const y = 1.27 + r() * 0.36; const c: V3 = [0, y, y > 1.42 ? 0.13 : 0.02]; return { from: add(c, [Math.sin(a) * 0.6, 0.12, -Math.cos(a) * 0.6]), to: c }; },
    hair: (p, n, r) => (p[2] > 0.12 && p[1] < 1.56 ? null : { dir: add([p[0] * 2.5, -0.55 + r() * 0.3, -0.75], mul(n, 0.35)), length: 0.11 + r() * 0.12, width: 0.021 }),
  }),
];
const WING = { root: [0.075, 1.29, -0.1], elbow: [0.27, 1.42, -0.2], wrist: [0.42, 1.72, -0.2], tips: [[0.66, 0.99, -0.22], [0.52, 1.0, -0.28], [0.36, 1.05, -0.29]], trail: [0.1, 1.06, -0.13], r: 0.021, thumb: 0.075, claws: 0.05, scallop: 0.36, tris: 104 } as const;
const PALM = add(b.wrist, [-0.05, -0.165, 0.07]);
for (const [s, m] of SIDES) {
  charts.push(ball(m(P(0.115, 0.012, 0.243)), 0.06 * H.size, m([0.1, -0.02, 1]), [['head', 1]], 'eye', { seg: 8, rings: 5 }));
  for (let i = 0; i < 4; i++) {
    const a = 0.16 + i * 0.32;
    const at = (r: number, y: number, z: number): V3 => m(P(Math.sin(a) * r, y, 0.12 + Math.cos(a) * z));
    const long = i === 1 ? 0.12 : 0.06;
    charts.push(spike(at(0.118, -0.195, 0.2), at(0.115, -0.205 - long, 0.205), 0.02 * H.size, [['head', 1]], 'tooth', { sides: 4 }));
    charts.push(spike(at(0.105, -0.295, 0.185), at(0.108, -0.285 + long * 0.75, 0.19), 0.019 * H.size, [['jaw', 1]], 'tooth', { sides: 4 }));
  }
  charts.push(...sculpt([
    capsule('head', m(P(0.24, 0.02, 0)), m(P(0.42, 0.1, -0.08)), 0.07 * H.size, 0.06 * H.size, 0.03 * H.size),
    capsule('head', m(P(0.42, 0.1, -0.08)), m(P(0.78, 0.36, -0.24)), 0.055 * H.size, 0.008 * H.size, 0.03 * H.size),
    ellipsoid('head', m(P(0.45, 0.13, -0.02)), mul([0.17, 0.045, 0.04], H.size), 0.015 * H.size, tilt(m, [0, 0.4, 0.6]), true),
  ], { piece: 'face', cell: 0.03 * H.size, tris: 64, soft: 0.01 }));
  charts.push(sweep(([[0.14, 0.4, 0.1], [0.23, 0.58, 0.05], [0.33, 0.84, -0.08], [0.36, 1.12, -0.25], [0.3, 1.38, -0.38], [0.22, 1.56, -0.36]] as const).map(([x, y, z]) => m(P(x, y, z))), 0.031, 0.004, 'head', 'horn', 8, 1.25));
  charts.push(...hand(s, m, b.wrist, { size: 0.225, thick: 0.0135, curl: 0.42, claw: 0.04, tris: 210, dir: [0.03, -0.95, 0.3] }));
  // elbow barbs
  charts.push(spike(m(add(b.elbow, [0.01, 0.0, -0.03])), m(add(b.elbow, [0.03, 0.05, -0.13])), 0.021, [[`forearm${s}`, 1]], 'claw', { sides: 4 }));
  charts.push(...sculpt([-1, 1].flatMap((k) => [
    capsule(`foot${s}`, m([0.171 + k * 0.022, 0.07, -0.025]), m([0.171 + k * 0.026, 0.03, 0.035]), 0.031, 0.029, 0.004),
    capsule(`foot${s}`, m([0.171 + k * 0.022, 0.032, -0.03]), m([0.171 + k * 0.026, 0.028, 0.032]), 0.032, 0.028, 0.006),
  ]), { piece: 'hoof', cell: 0.0105, tris: 100, soft: 0.01 }));
  charts.push(...batWing(m, { arm: `wing${s}`, tip: `wingtip${s}`, ...WING }));
}
// fire gathers over the right palm
const F = [['flameR', 1]] as const;
const palm = SIDES[1][1](PALM);
charts.push(ball(palm, 0.06, [0, 0, 1], F, 'fire', { seg: 7, rings: 4 }));
for (let i = 0; i < 9; i++) {
  const o: V3 = [Math.cos(i * 2.4) * 0.037, 0.015 * (i % 3), Math.sin(i * 2.4) * 0.037];
  charts.push(spike(add(palm, o), add(palm, [o[0] * 0.9, -0.12 - (i % 3) * 0.05, o[2] * 0.9 + 0.04]), 0.031, F, 'fire', { sides: 4, steps: 2, bend: [o[0] * 0.4, 0, 0], tint: (i * 0.37) % 1 }));
}
// left shoulder still armoured: three lames, a plate slung across the breast
for (let i = 0; i < 3; i++) charts.push(...sculpt([
  ellipsoid('armL', [0.235 + i * 0.035, 1.395 - i * 0.055, 0.0], [0.105 - i * 0.008, 0.06, 0.108 - i * 0.006], 0.006, [0, 0, -0.55]),
  ellipsoid('armL', [0.21 + i * 0.035, 1.34 - i * 0.055, 0.0], [0.105, 0.06, 0.098], 0.004, [0, 0, -0.55], true),
], { piece: 'plate', cell: 0.0145, tris: 56, soft: 0.02 }));
charts.push(spike([0.25, 1.43, -0.02], [0.3, 1.52, -0.06], 0.024, [['armL', 1]], 'gold', { sides: 4 }), spike([0.3, 1.41, 0.03], [0.37, 1.48, 0.03], 0.019, [['armL', 1]], 'gold', { sides: 4 }));
charts.push(...sculpt([
  ellipsoid('chest', [0.02, 1.22, 0.0], [0.172, 0.135, 0.124], 0.02, [0.25, 0, 0]),
  ellipsoid('chest', [0.082, 1.25, 0.085], [0.087, 0.062, 0.045], 0.02, [0, 0.25, 0.1]),
  ellipsoid('chest', [0.0, 1.19, -0.09], [0.4, 0.3, 0.13], 0.006, [0, 0, 0], true),
  // broken off along a jagged line
  ellipsoid('chest', [-0.14, 1.27, 0.08], [0.115, 0.2, 0.2], 0.003, [0, 0, 0.35], true), ellipsoid('chest', [-0.02, 1.15, 0.12], [0.045, 0.03, 0.1], 0.003, [0, 0, 0.5], true), ellipsoid('chest', [0.06, 1.1, 0.12], [0.05, 0.035, 0.1], 0.003, [0, 0, -0.3], true),
  ellipsoid('armL', [0.235, 1.3, 0], [0.07, 0.12, 0.11], 0.006, [0, 0, 0], true), ellipsoid('chest', [0, 1.4, 0.1], [0.085, 0.09, 0.14], 0.008, [0, 0, 0], true),
], { piece: 'plate', cell: 0.0105, tris: 150, soft: 0.02 }));
const around = (y: number, a: number, lift: number, slope = 0): V3 => {
  const o = onSurface(trunkField, [Math.sin(a) * 0.5, y + slope * Math.sin(a), Math.cos(a) * 0.5 - 0.02], [0, y + slope * Math.sin(a), -0.02]);
  return add(o, mul(norm([Math.sin(a), 0, Math.cos(a)]), lift));
};
const strap = (y: number, slope: number, w: number, lift: number, bone: string, n = 15): Chart => loft('leather', Array.from({ length: n }, (_, i) => ({ at: around(y, (i / (n - 1)) * Math.PI * 2, lift, slope), w, h: 0.006, skin: [[bone, 1]] as const })), [0, 1, 0], { density: 0.8 });
charts.push(strap(1.115, -0.02, 0.013, 0.004, 'chest'), strap(0.965, 0, 0.02, 0.006, 'hips'));
// tassets: pointed plates over a torn skirt
charts.push(...skirt({ piece: 'cloth', top: { y: 0.965, z: -0.02, rx: 0.135, rz: 0.105 }, bottom: { y: 0.68, z: -0.015, rx: 0.185, rz: 0.15 }, jag: 0.075, cols: 18, rows: 3, follow: 0.55, longer: (a) => 0.1 * Math.max(0, Math.cos(a)) ** 2 }));
for (const [a, l] of [[0, 0.13], [0.72, 0.17], [-0.72, 0.17], [1.45, 0.18], [-1.45, 0.18], [2.3, 0.15], [-2.3, 0.15]]) {
  const o: V3 = [Math.sin(a), 0, Math.cos(a)];
  const c = add([0, 0.975, -0.02], [o[0] * 0.142, 0, o[2] * 0.113]);
  const leg = Math.abs(a) > 0.5 && Math.abs(a) < 2 ? (a > 0 ? 'thighL' : 'thighR') : 'hips';
  charts.push(loft('plate', [[0, 0.05, 0], [0.55, 0.062, 0.3], [1, 0.006, 0.42]].map(([t, w, k], i) => ({ at: add(c, [o[0] * l * k, -t * l, o[2] * l * k]), w, h: 0.007, skin: i ? ([[leg, 0.6], ['hips', 0.4]] as const) : ([['hips', 1]] as const) })), [Math.cos(a), 0, -Math.sin(a)]));
}
// collar and torn chain
const ring = (a: number, r: number): V3 => add([0, 1.385, 0.05], add(mul([Math.sin(a), 0, 0], r), mul(norm([0, 0.62, 0.78]), Math.cos(a) * r * -1)));
charts.push(sweep(Array.from({ length: 13 }, (_, i) => ring((i / 12) * Math.PI * 2, 0.079)), 0.014, 0.014, 'neck', 'iron', 4));
const HANG: V3 = [0, 1.315, 0.115];
charts.push(...links('chain', HANG, 5, 0.043, 'iron'));

export const lesserDevil: CreatureSource = {
  id: 'lesser_devil',
  height: 1.9,
  far: ['skin'],
  bones: [
    ...bipedBones(b), ...chain('tail', 'hips', TAIL), ...pairBones('wing', 'chest', WING.root), ...pairBones('wingtip', 'wing*', WING.wrist),
    { name: 'flameR', parent: 'handR', at: palm }, { name: 'chain', parent: 'chest', at: HANG },
  ],
  charts,
  occluders: [field, headField, jawField],
  aoReach: 0.13,
  glow: [2.1, 0.6, 0.08],
  paint: ({ piece, p, uv }) => {
    if (piece === 'cloth') return clothTexel(p, [0.3, 0.24, 0.17], [0.14, 0.11, 0.08], uv);
    if (piece === 'leather') return leatherTexel(p, [0.26, 0.17, 0.11]);
    if (piece === 'iron') return ironTexel(p, 0.45);
    if (piece === 'plate') {
      // black lacquer worn to the steel, traced with gold
      const f = fbm(p[0] * 40, p[1] * 40, p[2] * 40, 4);
      const vine = smooth(0.035, 0.015, Math.abs(fbm(p[0] * 17 + 4, p[1] * 17, p[2] * 17, 2) - 0.5));
      const t: Texel = { c: mix3([0.065, 0.062, 0.066], [0.24, 0.22, 0.2], smooth(0.5, 0.75, f)), rough: 0.42, metal: 0.4, h: f * 0.003 };
      return blend(t, { c: mul([0.56, 0.4, 0.18], 0.6 + f * 0.7), rough: 0.4, metal: 0.6, h: 0.002 }, vine * smooth(0.36, 0.46, f));
    }
    if (piece === 'horn') { const r = 0.5 + 0.5 * Math.sin(p[1] * 230 + p[2] * 90); return { c: mul(mix3([0.42, 0.34, 0.25], [0.2, 0.16, 0.13], smooth(1.68, 1.95, p[1])), 0.55 + r * 0.55), rough: 0.6, h: r * 0.002 }; }
    if (piece === 'hoof') return { c: mul([0.16, 0.135, 0.12], 0.6 + 0.7 * fbm(p[0] * 40, p[1] * 90, p[2] * 40, 3)), rough: 0.6 };
    const t = skinTexel(p, [0.2, 0.165, 0.17], [0.1, 0.08, 0.085], 1.3);
    const RED: V3 = [0.27, 0.07, 0.055];
    if (piece === 'wing') return { ...t, c: mul(mix3(RED, [0.085, 0.045, 0.05], fbm(p[0] * 9, p[1] * 9, p[2] * 9, 3)), 0.75 + 0.4 * fbm(p[0] * 60, p[1] * 60, p[2] * 60, 2)), rough: 0.6 };
    if (piece === 'wingbone') return { ...t, c: mul(t.c, 0.55) };
    const ragged = 0.09 * (fbm(p[0] * 22, p[1] * 22, p[2] * 22, 3) - 0.5);
    const arm = Math.abs(p[0]) > 0.24 && p[1] > 0.4 ? smooth(1.06, 0.93, p[1] + ragged * 1.6) : 0;
    const leg = p[2] > -0.2 || p[1] > 0.6 ? smooth(0.62, 0.44, p[1] + ragged * 1.6) * (Math.abs(p[0]) > 0.09 ? 1 : 0) : 0;
    const tail = p[2] < -0.14 && Math.abs(p[0]) < 0.12 ? smooth(0.75, 0.5, p[1]) : 0;
    const red = Math.max(arm, leg, tail, piece === 'hand' ? 1 : 0);
    const c = mix3(t.c, mul(RED, 0.65 + 0.7 * fbm(p[0] * 30, p[1] * 30, p[2] * 30, 3)), red * 0.7);
    // embers between burnt plates, hottest on the breast and down the limbs
    const zone = piece === 'face' ? 0.25 : Math.max(0.75 * red, smooth(0.2, 0.02, Math.abs(p[0])) * smooth(1.0, 1.1, p[1]) * smooth(1.42, 1.3, p[1]), smooth(0.46, 0.6, fbm(p[0] * 6, p[1] * 6, p[2] * 6, 2)));
    const hot = cracksAt(p, 0.085, 0.07) * zone;
    const skin: Texel = { ...t, c: mix3(c, [1, 0.42, 0.08], hot), h: (t.h ?? 0) - cracksAt(p, 0.085, 0.09) * 0.003 };
    if (piece === 'face') return { ...faceTint(H, p, skin, [0.16, 0.05, 0.05]), glow: hot * 0.8 };
    return { ...skin, glow: hot };
  },
  swatches: {
    claw: hornSwatch([0.22, 0.11, 0.09], [0.06, 0.045, 0.045]),
    gold: (u, v) => ({ c: mul(mix3([0.42, 0.29, 0.12], [0.72, 0.56, 0.3], v), 0.85 + u * 0.2), rough: 0.4, metal: 0.6 }),
    tooth: hornSwatch([0.6, 0.5, 0.33], [0.92, 0.87, 0.72]),
    gum: () => ({ c: [0.13, 0.025, 0.025], rough: 0.6 }),
    tuft: (u, v) => ({ c: mul(mix3([0.05, 0.043, 0.042], [0.17, 0.145, 0.135], v), 0.65 + u * 0.6), rough: 0.9 }),
    fire: fireSwatch,
    eye: (_, v) => ({ c: v < 0.1 ? [0.3, 0.1, 0.01] : v < 0.42 ? [1, 0.68, 0.14] : [0.42, 0.2, 0.06], rough: 0.2, glow: v < 0.1 ? 0.15 : v < 0.42 ? 0.65 : 0.1 }),
  },
};
