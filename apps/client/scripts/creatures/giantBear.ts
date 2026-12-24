/** Gấu đá: brown bear with mossy rock along its back, golden runes burning in chest and shoulders, vines and bark round the forelegs. Sculpted one metre tall. */
import type { CreatureSource, Texel } from '../lib/creature/bake.ts';
import { add, capsule, ellipsoid, fbm, fieldOf, gradient, mix3, mul, rng, sculpt, skinFrom, smooth, spike, tube, type Chart, type Shape, type V3 } from '../lib/creature/sculpt.ts';
import { blend, both, eyeSwatch, furTexel, hornSwatch, onSurface, rock, stoneTexel, tufts } from '../lib/creature/kit.ts';
import { beastHead, paws, quadBones, quadLegs, scaled, type Quad } from '../lib/creature/quad.ts';

const head = beastHead({ at: [0, 0.725, 0.42], size: 0.58, long: 0.19, wide: 0.115, skull: 0.27, tall: 0.235, teeth: 0.075, eye: 0.023, pitch: 0.15, snout: 1.15 });
const Q: Quad = {
  hips: [0, 0.6, -0.3], spine: [0, 0.64, -0.12], chest: [0, 0.64, 0.08], neck: [0, 0.69, 0.23], head: [0, 0.71, 0.34], jaw: head.jawAt,
  shoulder: [0.16, 0.6, 0.17], elbow: [0.19, 0.35, 0.1], wrist: [0.18, 0.085, 0.175],
  hip: [0.13, 0.54, -0.33], knee: [0.175, 0.34, -0.23], hock: [0.165, 0.165, -0.42], toe: [0.165, 0.075, -0.385],
  tail: [[0, 0.62, -0.5]],
};
const body: Shape[] = [
  ellipsoid('chest', [0, 0.62, 0.1], [0.205, 0.245, 0.24], 0.05),
  ellipsoid('chest', [0, 0.78, 0.03], [0.15, 0.12, 0.2], 0.12),
  ellipsoid('spine', [0, 0.62, -0.11], [0.2, 0.225, 0.26], 0.09),
  ellipsoid('hips', [0, 0.6, -0.31], [0.19, 0.205, 0.21], 0.09),
  capsule('neck', [0, 0.69, 0.16], [0, 0.71, 0.34], 0.185, 0.135, 0.08),
  ...quadLegs(Q, { front: [0.115, 0.095, 0.07], blade: [0.085, 0.19, 0.13], hind: [0.13, 0.095, 0.066, 0.062], haunch: [0.09, 0.19, 0.16], k: 0.05 }),
  ellipsoid('tail0', [0, 0.6, -0.52], [0.035, 0.05, 0.035], 0.03),
];
const shag = (x: number, y: number, z: number): number => (fbm(x * 20, y * 20 + 4, z * 12, 3) - 0.5) * 0.024 * smooth(0.12, 0.3, y);
const field = fieldOf(body, shag);
const headField = fieldOf(head.head);
const ears: Shape[] = both((_, m) => {
  const side = m([1, 0, 0])[0];
  return [
    ellipsoid('head', head.P(side * 0.215, 0.215, -0.03), mul([0.082, 0.088, 0.038], 0.58), 0.004, [0, side * 0.35, -side * 0.4]),
    ellipsoid('head', head.P(side * 0.225, 0.22, 0.01), mul([0.055, 0.06, 0.033], 0.58), 0.003, [0, side * 0.35, -side * 0.4], true),
  ];
});

const rocks: Chart[] = [];
{
  const r = rng(19);
  const put = (from: V3, to: V3, size: V3, lean: V3 = [0, 0, 0], sink = 0.15): void => {
    const p = onSurface(field, from, to);
    const n = add(gradient(field, p), lean);
    const bone = skinFrom(body, p, 0.01)[0][0];
    rocks.push(rock(bone, add(p, mul(gradient(field, p), -size[2] * sink)), n, size, rocks.length + 5));
  };
  // ridge of slabs down the back, overlapping like tiles
  for (let i = 0; i < 6; i++) {
    const z = 0.2 - i * 0.115;
    put([(r() - 0.5) * 0.04, 1.4, z], [0, 0.5, z], [0.12 - i * 0.007, 0.1, 0.06 - i * 0.004], [0, 0, -0.45]);
    for (const s of [1, -1]) put([s * (0.42 + r() * 0.05), 1.2, z - 0.05], [s * 0.05, 0.6, z - 0.05], [0.1, 0.09, 0.045], [0, 0, -0.5]);
  }
  for (const s of [1, -1]) {
    // shoulders
    for (const [y, z, a] of [[0.74, 0.12, 0.1]] as const) put([s * 0.8, y + 0.08, z], [0, y, z], [a, a * 0.8, 0.055], [0, 0.35, -0.15]);
    // forearms: long blades pointing back and up
    for (const [y, a] of [[0.3, 0.07]] as const) put([s * 0.7, y, 0.13], [s * 0.1, y, 0.13], [a, a * 1.35, 0.055], [0, 0.5, -0.35]);
    put([s * 0.45, 0.3, 0.6], [s * 0.18, 0.28, 0.1], [0.05, 0.06, 0.035]);
    // flank and haunch
    put([s * 0.8, 0.5, -0.33], [0, 0.48, -0.33], [0.06, 0.075, 0.03]);
    put([s * 0.8, 0.36, -0.27], [0, 0.36, -0.27], [0.04, 0.05, 0.025]);
  }
}

// vines wound round the forelegs from paw to shoulder, leaves along them
const vines: Chart[] = [];
{
  const r = rng(44);
  for (const d of [1, -1]) for (const turn of [0, 2.6]) {
    const pts = Array.from({ length: 17 }, (_, i) => {
      const t = i / 16;
      const y = 0.14 + t * 0.5;
      const a = turn + t * 8.5;
      const c: V3 = y < 0.35 ? mix3([d * 0.18, 0.085, 0.175], [d * 0.19, 0.35, 0.1], (y - 0.085) / 0.265) : mix3([d * 0.19, 0.35, 0.1], [d * 0.14, 0.66, 0.15], (y - 0.35) / 0.31);
      const o: V3 = [Math.sin(a), 0, Math.cos(a)];
      const p = onSurface(field, add(c, mul(o, y < 0.5 ? 0.13 : 0.24)), c);
      return { p: add(p, mul(o, 0.008)), o, skin: skinFrom(body, p, 0.03) };
    });
    vines.push(tube(pts.map(({ p, skin }, i) => ({ at: p, r: 0.017 * (1 - i / 24), skin })), 5, { piece: 'bark', density: 0.9 }));
    for (let i = 2; i < 16; i += 2) {
      const { p, o, skin } = pts[i];
      vines.push(spike(p, add(p, add(mul(o, 0.055 + r() * 0.02), [(r() - 0.5) * 0.06, 0.03 + r() * 0.03, (r() - 0.5) * 0.06])), 0.024, skin, 'leaf', { sides: 4, flat: 0.2, steps: 2, tint: r() }));
    }
  }
}
/** Golden signs: nested chevrons down the breast, broken rings on the shoulders. */
const runeAt = (p: V3, n: V3): number => {
  const ax = Math.abs(p[0]);
  const line = (d: number): number => smooth(0.013, 0.006, Math.abs(d));
  const front = smooth(0.25, 0.5, n[2]) * smooth(0.14, 0.12, ax) * smooth(0.18, 0.24, p[2]);
  const chevron = Math.max(...[0.62, 0.55, 0.48].map((y, i) => line((p[1] - y - ax * 0.8) * 0.78) * smooth(0.014 + i * 0.008, 0.022 + i * 0.008, ax + (i === 1 ? 0.05 : 0))));
  const r = Math.hypot(p[1] - 0.58, p[2] - 0.17);
  const a = Math.atan2(p[1] - 0.58, p[2] - 0.17);
  const side = smooth(0.3, 0.6, Math.abs(n[0]));
  const ring = Math.max(line(r - 0.095) * (Math.sin(a * 3) > -0.6 ? 1 : 0), line(r - 0.05) * (Math.sin(a * 2 + 1) > -0.3 ? 1 : 0), line(p[1] - 0.58 + (p[2] - 0.17) * 0.6) * smooth(0.055, 0.04, r));
  return Math.max(front * chevron, side * ring);
};

const charts: Chart[] = [
  ...vines,
  ...sculpt(body, { piece: 'body', cell: 0.0165, tris: 1740, soft: 0.03, bump: shag }),
  ...sculpt(head.head, { piece: 'head', cell: 0.0066, tris: 760, soft: 0.02, density: 1.6 }),
  ...sculpt(head.jaw, { piece: 'jaw', cell: 0.0066, tris: 180, soft: 0.02, density: 1.2 }),
  ...sculpt(ears, { piece: 'ear', cell: 0.005, tris: 200, soft: 0.02 }),
  ...paws(Q, { length: 0.2, width: 0.155, toes: 5, thick: 0.038, claw: 0.055, ankle: 0.068, out: 0.05, tris: 200 }),
  ...head.parts,
  ...rocks,
  ...tufts({
    field, shapes: body, count: 150, seed: 8, soft: 0.03,
    from: (r) => {
      const z = -0.48 + r() * 0.86;
      const a = (r() - 0.5) * 4.6;
      const c: V3 = [0, 0.62, z];
      return { from: add(c, [Math.sin(a) * 0.7, Math.cos(a) * 0.7, 0]), to: c };
    },
    hair: (p, n, r) => (p[1] < 0.2 || (p[2] > 0.02 && p[1] > 0.4 && p[1] < 0.72) ? null : { dir: add([0, -0.75, -0.7], mul(n, 0.4)), length: 0.06 + r() * 0.045, width: 0.022 }),
  }),
  // ruff around the face
  ...tufts({
    field: headField, shapes: head.head, count: 60, seed: 3, soft: 0.02,
    from: (r) => {
      const a = (r() - 0.5) * 5;
      return { from: head.P(Math.sin(a) * 0.7, Math.cos(a) * 0.7, -0.14 + r() * 0.1), to: head.P(0, 0, -0.06) };
    },
    hair: (_, n, r) => ({ dir: add([0, -0.2, -0.9], mul(n, 0.7)), length: 0.05 + r() * 0.03, width: 0.02 }),
  }),
];

const LIGHT: V3 = [0.55, 0.445, 0.345];
const DARK: V3 = [0.23, 0.17, 0.125];

export const giantBear: CreatureSource = scaled({
  id: 'giant_bear',
  height: 2.6,
  far: ['skin'],
  bones: quadBones(Q),
  charts,
  occluders: [field, headField, fieldOf(head.jaw)],
  aoReach: 0.12,
  glow: [2, 1.15, 0.2],
  paint: ({ piece, p, n }) => {
    const moss = (amount: number): number => amount * smooth(0.5, 0.62, fbm(p[0] * 11, p[1] * 11 + 3, p[2] * 11, 4)) * smooth(-0.1, 0.5, n[1]);
    const green: Texel = { c: mul([0.33, 0.37, 0.19], 0.6 + 0.8 * fbm(p[0] * 90, p[1] * 90, p[2] * 90, 2)), rough: 0.97, h: 0.004 };
    if (piece === 'rock') return blend(stoneTexel(p, [0.64, 0.635, 0.61], [0.33, 0.33, 0.33], 0.13), green, moss(1));
    if (piece === 'bark') { const f = fbm(p[0] * 60, p[1] * 25, p[2] * 60, 3); return blend({ c: mul([0.34, 0.23, 0.14], 0.5 + f), rough: 0.9, h: f * 0.006 }, green, moss(0.9)); }
    if (piece === 'ear') {
      const inner = smooth(0.2, 0.7, n[2]);
      return blend(furTexel(p, n, [0, 1, 0], LIGHT, DARK, 160), { c: [0.25, 0.16, 0.12], rough: 0.9 }, inner);
    }
    const onHead = piece === 'head' || piece === 'jaw';
    const flow: V3 = onHead ? [0, 0.25, -1] : p[1] < 0.45 ? [0, -1, -0.15] : [0, -0.6, -1];
    let t: Texel = furTexel(p, n, flow, LIGHT, DARK, onHead ? 230 : 150);
    t = { ...t, c: mul(t.c, 0.72 + 0.3 * smooth(0.08, 0.35, p[1])) };
    if (onHead) {
      const k = head.marks(p, n, piece === 'jaw');
      t = blend(t, { ...t, c: mul([0.58, 0.45, 0.34], 0.7 + 0.5 * fbm(p[0] * 80, p[1] * 80, p[2] * 40, 3)) }, k.muzzle * 0.6);
      // stone breaking through the brow
      const plate = smooth(0.54, 0.6, fbm(p[0] * 13 + 5, p[1] * 13, p[2] * 13, 3)) * smooth(0.0, 0.09, head.local(p)[1]);
      t = blend(t, stoneTexel(p, [0.6, 0.6, 0.58], [0.34, 0.34, 0.34], 0.07), plate);
      t = blend(t, { c: [0.36, 0.13, 0.12], rough: 0.4 }, k.mouth);
      t = blend(t, { c: [0.055, 0.05, 0.05], rough: 0.35 }, k.nose);
      return { ...t, c: mul(t.c, 1 - 0.75 * k.socket) };
    }
    const rune = piece === 'body' ? runeAt(p, n) : 0;
    if (rune > 0.02) return { ...blend(t, { c: [1, 0.76, 0.3], rough: 0.5, h: -0.002 }, rune), glow: rune * 0.8 };
    return blend(t, green, moss(0.75) * smooth(0.6, 0.75, p[1]) * smooth(0.26, 0.16, p[2]));
  },
  swatches: {
    leaf: (u, v) => ({ c: mul(mix3([0.16, 0.27, 0.07], [0.42, 0.56, 0.16], v), 0.75 + u * 0.5), rough: 0.8 }),
    claw: hornSwatch([0.24, 0.2, 0.17], [0.62, 0.55, 0.45]),
    tooth: (u, v) => ({ c: mul(mix3([0.66, 0.53, 0.34], [0.93, 0.88, 0.74], smooth(0, 0.5, v)), 0.9 + u * 0.12), rough: 0.3 }),
    tuft: (u, v) => ({ c: mul(mix3(DARK, LIGHT, 0.2 + v * 0.6), 0.75 + u * 0.45), rough: 0.95 }),
    eye: eyeSwatch([0.02, 0.012, 0.01], [0.36, 0.2, 0.08], [0.08, 0.05, 0.04], 0.16, 0.34),
  },
}, 2.6);
