/** Lửng chó tinh: round-bellied tanuki thief with a leaf on its head, a straw hat and a patched sack on its back. */
import type { CreatureSource } from '../lib/creature/bake.ts';
import { sweep } from '../lib/creature/face.ts';
import { armShapes, bipedBones, both, chain, clothTexel, eyeSwatch, foot, furTexel, hand, legShapes, SIDES, tufts, type Biped, tilt } from '../lib/creature/kit.ts';
import { scaled } from '../lib/creature/quad.ts';
import { add, ball, capsule, clamp, ellipsoid, fbm, fieldOf, mix3, mul, norm, sculpt, sheet, smooth, spike, tube, type Chart, type Shape, type SheetPoint, type V3 } from '../lib/creature/sculpt.ts';

const b: Biped = {
  hips: [0, 0.3, 0], spine: [0, 0.37, 0], chest: [0, 0.5, -0.01], neck: [0, 0.64, 0], head: [0, 0.7, 0.01], jaw: [0, 0.755, 0.05],
  shoulder: [0.155, 0.6, 0], elbow: [0.235, 0.47, -0.02], wrist: [0.255, 0.355, 0.045],
  hip: [0.095, 0.27, 0], knee: [0.125, 0.165, 0.04], ankle: [0.125, 0.065, -0.01],
};
const TAIL: V3[] = [[0, 0.25, -0.15], [0, 0.17, -0.26], [0, 0.15, -0.37], [0, 0.17, -0.47]];
const HEAD: V3 = [0, 0.815, 0.02];
const body: Shape[] = [
  ellipsoid('hips', [0, 0.31, -0.005], [0.165, 0.11, 0.15], 0.04),
  ellipsoid('spine', [0, 0.41, 0.025], [0.185, 0.145, 0.17], 0.05),
  ellipsoid('chest', [0, 0.545, 0], [0.155, 0.11, 0.125], 0.06),
  capsule('neck', [0, 0.6, -0.005], [0, 0.735, 0], 0.142, 0.108, 0.05),
  ...both((s, m) => [ellipsoid(`arm${s}`, m([0.16, 0.585, 0]), [0.058, 0.065, 0.06], 0.04), ellipsoid(`hand${s}`, m(add(b.wrist, [0, -0.01, 0.003])), [0.028, 0.03, 0.028], 0.02)]),
  ...armShapes(b, { arm: [0.054, 0.044, 0.03, 0.052, 0.045], leg: [0.09, 0.062, 0.042, 0.09, 0.052], k: 0.03 }),
  ...legShapes(b, { arm: [0.054, 0.044, 0.03, 0.052, 0.045], leg: [0.09, 0.062, 0.042, 0.09, 0.052], k: 0.03 }),
  capsule('hips', [0, 0.28, -0.08], TAIL[0], 0.05, 0.05, 0.04),
  capsule('tail0', TAIL[0], TAIL[1], 0.055, 0.075, 0.03),
  capsule('tail1', TAIL[1], TAIL[2], 0.075, 0.078, 0.03),
  capsule('tail2', TAIL[2], TAIL[3], 0.078, 0.062, 0.03),
  capsule('tail3', TAIL[3], [0, 0.215, -0.55], 0.062, 0.02, 0.03),
];
const head: Shape[] = [
  ellipsoid('head', HEAD, [0.128, 0.108, 0.11], 0.02),
  ...both((_, m) => [
    ellipsoid('head', m([0.09, 0.785, 0.03]), [0.062, 0.06, 0.065], 0.05),
    capsule('head', m([0.03, 0.85, 0.105]), m([0.085, 0.862, 0.075]), 0.021, 0.018, 0.02),
    ellipsoid('head', m([0.058, 0.822, 0.122]), [0.024, 0.018, 0.02], 0.012, tilt(m, [0, 0.4, 0]), true),
    // ears
    ellipsoid('head', m([0.1, 0.918, 0]), [0.047, 0.05, 0.024], 0.018, tilt(m, [0.1, 0.35, -0.35])),
    ellipsoid('head', m([0.103, 0.92, 0.024]), [0.03, 0.033, 0.016], 0.008, tilt(m, [0.1, 0.35, -0.35]), true),
    ellipsoid('head', m([0.03, 0.77, 0.165]), [0.034, 0.028, 0.045], 0.02),
  ]),
  capsule('head', [0, 0.8, 0.1], [0, 0.785, 0.205], 0.045, 0.026, 0.03),
];
const jaw: Shape[] = [capsule('jaw', [0, 0.742, 0.07], [0, 0.744, 0.165], 0.042, 0.023, 0.02), ...both((_, m) => [capsule('jaw', m([0.055, 0.752, 0.05]), m([0.022, 0.746, 0.15]), 0.026, 0.018, 0.02)])];
const lumps = (x: number, y: number, z: number): number => (fbm(x * 9, y * 7, z * 9, 3) - 0.5) * 0.05;
const sack: Shape[] = [
  ellipsoid('chest', [0.105, 0.42, -0.215], [0.135, 0.15, 0.12], 0.03, [0.15, 0, 0.15]),
  ellipsoid('chest', [0.09, 0.33, -0.2], [0.125, 0.075, 0.105], 0.04),
  capsule('chest', [0.115, 0.55, -0.16], [0.13, 0.645, -0.045], 0.052, 0.027, 0.03),
  capsule('chest', [0.13, 0.645, -0.045], [0.14, 0.62, 0.075], 0.027, 0.023, 0.02),
];
const gourd: Shape[] = [ellipsoid('hips', [0.135, 0.235, 0.135], [0.048, 0.047, 0.048], 0.01), ellipsoid('hips', [0.133, 0.295, 0.133], [0.027, 0.028, 0.027], 0.018), capsule('hips', [0.132, 0.315, 0.13], [0.13, 0.335, 0.128], 0.011, 0.012, 0.006)];
const [field, headField, sackField] = [fieldOf(body), fieldOf(head), fieldOf(sack, lumps)];
const charts: Chart[] = [
  ...sculpt(body, { piece: 'fur', cell: 0.0145, tris: 1450, soft: 0.03 }),
  ...sculpt(head, { piece: 'head', cell: 0.0098, tris: 850, soft: 0.02, density: 1.5 }),
  ...sculpt(jaw, { piece: 'head', cell: 0.009, tris: 130, soft: 0.02, density: 1.2 }),
  ...sculpt(sack, { piece: 'sack', cell: 0.016, tris: 420, soft: 0.02, bump: lumps }),
  ...sculpt(gourd, { piece: 'gourd', cell: 0.01, tris: 150, soft: 0.01 }),
  ball([0, 0.796, 0.222], 0.0215, [0, 0.3, 1], [['head', 1]], 'nose', { seg: 8, rings: 5, squash: 0.8 }),
  ball([0, 0.762, 0.13], 0.022, [0, 0, 1], [['jaw', 1]], 'tongue', { seg: 6, rings: 4 }),
];

for (const [s, m] of SIDES) {
  charts.push(ball(m([0.057, 0.822, 0.1]), 0.0215, m([0.45, 0.05, 1]), [['head', 1]], 'eye', { seg: 9, rings: 6 }));
  charts.push(...hand(s, m, add(b.wrist, [0, -0.012, 0.005]), { size: 0.12, thick: 0.0125, curl: 0.45, claw: 0.018, tris: 210, piece: 'paw', dir: [0.02, -0.95, 0.3] }));
  charts.push(...foot(s, m, b.ankle, { length: 0.185, width: 0.1, toes: 4, thick: 0.03, ankle: 0.042, claw: 0.018, out: 0.3, tris: 190, piece: 'paw' }));
  for (const [x, z] of [[0.02, 0.196], [0.031, 0.172]] as const) charts.push(spike(m([x, 0.768, z]), m([x, 0.747, z + 0.002]), 0.0048, [['head', 1]], 'tooth', { sides: 4 }));
  for (let i = 0; i < 4; i++) charts.push(spike(m([0.032, 0.785 - i * 0.006, 0.19 - i * 0.008]), m([0.115, 0.8 - i * 0.022, 0.175 - i * 0.012]), 0.0016, [['head', 1]], 'whisker', { sides: 3 }));
}
const around = (c: V3, r: number, low: number, high = 1) => (q: () => number): { from: V3; to: V3 } => {
  const a = q() * Math.PI * 2;
  const y = low + q() * (high - low);
  const w = Math.sqrt(Math.max(0, 1 - y * y));
  return { from: add(c, mul([Math.sin(a) * w, y, Math.cos(a) * w], r)), to: c };
};
const belly = (p: V3): number => smooth(0.135, 0.1, Math.hypot(p[0], (p[1] - 0.45) * 0.62)) * smooth(0, 0.05, p[2]);
charts.push(
  ...tufts({ field, shapes: body, count: 95, seed: 3, soft: 0.03, from: around([0, 0.44, 0], 0.7, -0.6, 0.75), hair: (p, n, r) => (belly(p) > 0.4 ? null : { dir: add([0, -0.9, -0.15], mul(n, 0.5)), length: 0.045 + r() * 0.03, width: 0.013 }) }),
  ...tufts({ field, shapes: body, count: 75, seed: 4, soft: 0.03, swatch: 'dark', from: (r) => { const t = r(); const c = mix3(TAIL[0], [0, 0.2, -0.52], t); const a = r() * 6.28; return { from: add(c, [Math.sin(a) * 0.3, Math.cos(a) * 0.3, 0]), to: c }; }, hair: (p, n, r) => (Math.sin((p[2] + 0.17) * 62) < 0.1 ? null : { dir: add([0, 0.1, -1], mul(n, 0.5)), length: 0.045 + r() * 0.025, width: 0.013 }) }),
  ...tufts({ field: headField, shapes: head, count: 46, seed: 5, soft: 0.02, from: around(HEAD, 0.4, -0.75, 0.55), hair: (p, n, r) => (p[2] > 0.05 ? null : { dir: add([Math.sign(p[0]) * 0.3, -0.35, -0.6], mul(n, 0.5)), length: 0.035 + r() * 0.025, width: 0.011 }) }),
);
// straw hat hanging on the back: a cone with its brim towards the neck
const axis = norm([0, 0.32, -1]);
const hat = (d: number): V3 => add([-0.02, 0.655, -0.115], mul(axis, d));
const C = [['chest', 1]] as const;
charts.push(tube([[0, 0.17], [0.012, 0.18], [0.09, 0.092], [0.165, 0.005]].map(([d, r]) => ({ at: hat(d), r, skin: C })), 16, { piece: 'straw', density: 0.9 }));
// ropes: belt, chest cord to the hat, sack string
const ring = (y: number, rx: number, rz: number, z: number, bone: string, r: number, tilt = 0): Chart => sweep(Array.from({ length: 17 }, (_, i): V3 => { const a = (i / 16) * Math.PI * 2; return [Math.sin(a) * rx, y + Math.sin(a) * tilt, z + Math.cos(a) * rz]; }), r, r, bone, 'rope', 5);
charts.push(ring(0.305, 0.172, 0.166, 0.005, 'hips', 0.0085, -0.012), ring(0.632, 0.143, 0.138, -0.003, 'chest', 0.007), sweep([[0.03, 0.628, 0.135], [-0.05, 0.57, 0.14], [-0.13, 0.47, 0.13], [-0.175, 0.4, 0.05]], 0.006, 0.006, 'chest', 'rope', 4), sweep([[0, 0.63, 0.135], [0.012, 0.59, 0.148], [0.004, 0.555, 0.152]], 0.006, 0.004, 'chest', 'rope', 4));
charts.push(tube([[0.1, 0.572, -0.148], [0.108, 0.583, -0.135]].map((q) => ({ at: q as unknown as V3, r: 0.053, skin: C })), 9, { piece: 'rope' }));
// keys on the other hip
for (const k of [-1, 1]) charts.push(sweep([[-0.125, 0.3, 0.135], [-0.13 + k * 0.008, 0.265, 0.145], [-0.13 + k * 0.014, 0.215, 0.14]], 0.004, 0.006, 'hips', 'iron', 4));
// oak leaf on the forehead
const half = [0.004, 0.03, 0.022, 0.044, 0.028, 0.038, 0.004];
charts.push(...sheet(half.map((w, i): SheetPoint[] => [-1, 0, 1].map((k) => ({ p: [k * w * 1.25 + 0.012 - i * 0.004, 0.887 + 0.058 * Math.sin((i / 6) * Math.PI * 0.5) - Math.abs(k) * w * 0.22, 0.118 - i * 0.022] as V3, skin: [['head', 1]] as const }))), { piece: 'leaf', density: 1.2, thick: 0.003 }));
charts.push(sweep([[-0.012, 0.944, -0.012], [-0.022, 0.96, -0.035], [-0.036, 0.982, -0.045]], 0.0045, 0.003, 'head', 'stem', 4));

export const lesserTanuki: CreatureSource = scaled({
  id: 'lesser_tanuki',
  height: 0.8,
  far: ['skin'],
  bones: [...bipedBones(b), ...chain('tail', 'hips', TAIL)],
  charts,
  occluders: [field, headField, sackField],
  aoReach: 0.09,
  nearOnly: ['stem', 'iron'],
  paint: ({ piece, p, n }) => {
    if (piece === 'sack') {
      const t = clothTexel(p, [0.56, 0.5, 0.41], [0.36, 0.31, 0.25]);
      const patch = Math.max(Math.abs(p[0] - 0.19), Math.abs(p[1] - 0.4) * 0.9, Math.abs(p[2] + 0.24) * 0.6);
      return { ...t, c: mul(patch < 0.05 ? mix3(t.c, [0.36, 0.24, 0.2], 0.75) : t.c, Math.abs(patch - 0.05) < 0.004 ? 0.45 : 1) };
    }
    if (piece === 'gourd') return { c: mul([0.6, 0.38, 0.18], 0.7 + 0.5 * fbm(p[0] * 25, p[1] * 25, p[2] * 25, 3)), rough: 0.35 };
    if (piece === 'straw') {
      const d = [p[0] + 0.02, p[1] - 0.655, p[2] + 0.115];
      const a = Math.atan2(d[0], d[1]);
      const h = d[1] * axis[1] + d[2] * axis[2];
      const weave = 0.5 + 0.5 * Math.sin(h * 420) * Math.sin(a * 42);
      return { c: mul(mix3([0.45, 0.33, 0.17], [0.8, 0.64, 0.37], weave), h < 0.012 ? 0.6 : 0.95), rough: 0.88, h: weave * 0.002 };
    }
    if (piece === 'rope') return { c: mul([0.5, 0.37, 0.22], 0.6 + 0.5 * Math.abs(Math.sin((p[0] + p[1] + p[2]) * 260))), rough: 0.9 };
    if (piece === 'iron') return { c: [0.3, 0.28, 0.26], rough: 0.5, metal: 0.6 };
    if (piece === 'stem') return { c: [0.3, 0.42, 0.15], rough: 0.7 };
    if (piece === 'leaf') {
      const v = Math.min(Math.abs(p[0] - 0.012 + (0.118 - p[2]) * 0.18), Math.abs(Math.sin((p[2] * 1.2 + Math.abs(p[0]) * 0.7) * 95)) * 0.03);
      return { c: mul(mix3([0.55, 0.66, 0.3], [0.24, 0.42, 0.12], smooth(0, 0.006, v)), 0.8 + 0.3 * fbm(p[0] * 40, 1, p[2] * 40, 2)), rough: 0.55 };
    }
    const BROWN: V3 = [0.47, 0.33, 0.215];
    const CREAM: V3 = [0.79, 0.68, 0.52];
    const BLACK: V3 = [0.14, 0.105, 0.085];
    const flow: V3 = piece === 'head' ? [Math.sign(p[0]) * 0.6, 0.1, -1] : [0, -1, -0.1];
    let c: V3 = BROWN;
    if (piece === 'head') {
      const [x, y, z] = [Math.abs(p[0]), p[1], p[2]];
      if (z > 0.005) {
        const mask = Math.hypot((x - 0.066) / 1.55, (y - 0.812 + (x - 0.06) * 0.45) / 0.92);
        const brow = smooth(0.835, 0.848, y - (x - 0.05) * 0.12) * smooth(0.9, 0.885, y) * smooth(0.018, 0.04, x);
        const muzzle = Math.max(smooth(0.085, 0.12, z) * smooth(0.815, 0.8, y), smooth(0.8, 0.77, y));
        c = mix3(c, CREAM, Math.max(brow, muzzle) * 0.95);
        c = mix3(c, BLACK, smooth(0.047, 0.037, mask) * (z > 0.13 ? 0 : 1));
        c = mix3(c, BLACK, smooth(0.014, 0.008, x) * smooth(0.8, 0.83, y) * 0.6);
      }
      const ear = smooth(0.885, 0.9, y) * smooth(0.055, 0.07, x);
      c = mix3(c, z > 0.012 ? [0.27, 0.2, 0.16] : CREAM, ear * 0.75);
    } else if (piece === 'paw') c = BLACK;
    else {
      const limb = Math.max(smooth(0.19, 0.225, Math.abs(p[0])) * smooth(0.56, 0.46, p[1]), smooth(0.2, 0.13, p[1]) * (p[2] > -0.12 ? 1 : 0));
      const tail = smooth(-0.17, -0.2, p[2]);
      c = mix3(mix3(c, CREAM, belly(p) * 0.95), BLACK, limb * 0.85);
      if (tail > 0) c = mix3(c, Math.sin((p[2] + 0.17) * 62) > 0 ? BLACK : [0.66, 0.52, 0.36], tail * (0.6 + 0.4 * clamp(Math.abs(Math.sin((p[2] + 0.17) * 62)) * 3)));
    }
    return furTexel(p, n, flow, mul(c, 1.2), mul(c, 0.52), 170);
  },
  swatches: {
    nose: () => ({ c: [0.05, 0.04, 0.04], rough: 0.2 }),
    tongue: () => ({ c: [0.55, 0.2, 0.2], rough: 0.4 }),
    tooth: () => ({ c: [0.9, 0.86, 0.75], rough: 0.35 }),
    whisker: () => ({ c: [0.75, 0.7, 0.6], rough: 0.6 }),
    claw: (_, v) => ({ c: mix3([0.25, 0.2, 0.17], [0.1, 0.08, 0.07], v), rough: 0.4 }),
    eye: eyeSwatch([0.015, 0.01, 0.01], [0.38, 0.2, 0.07], [0.2, 0.13, 0.08], 0.17, 0.4),
    tuft: (u, v) => ({ c: mul(mix3([0.27, 0.18, 0.115], [0.62, 0.46, 0.31], v), 0.7 + u * 0.45), rough: 0.94 }),
    dark: (u, v) => ({ c: mul(mix3([0.09, 0.065, 0.05], [0.25, 0.18, 0.13], v), 0.75 + u * 0.4), rough: 0.94 }),
  },
}, 0.8);

