/** Lợn rừng khổng lồ: heavy front, dark bristle ridge, two pairs of chipped tusks. Sculpted one metre tall. */
import type { CreatureSource, Texel } from '../lib/creature/bake.ts';
import { add, capsule, ellipsoid, fbm, fieldOf, mix3, mul, sculpt, smooth, spike, tube, type Chart, type Ring, type Shape, type V3 } from '../lib/creature/sculpt.ts';
import { blend, eyeSwatch, furTexel, hornSwatch, tufts } from '../lib/creature/kit.ts';
import { beastHead, hooves, pointedEar, quadBones, quadLegs, scaled, type Quad } from '../lib/creature/quad.ts';

const SIZE = 0.6;
const head = beastHead({ at: [0, 0.64, 0.38], size: SIZE, long: 0.35, wide: 0.1, skull: 0.215, tall: 0.21, teeth: 0.04, eye: 0.02, pitch: 0.42, snout: 1.6 });
const Q: Quad = {
  hips: [0, 0.6, -0.34], spine: [0, 0.62, -0.13], chest: [0, 0.62, 0.08], neck: [0, 0.64, 0.22], head: [0, 0.64, 0.31], jaw: head.jawAt,
  shoulder: [0.125, 0.56, 0.13], elbow: [0.14, 0.34, 0.06], wrist: [0.13, 0.085, 0.115],
  hip: [0.11, 0.56, -0.36], knee: [0.135, 0.37, -0.29], hock: [0.12, 0.215, -0.46], toe: [0.12, 0.08, -0.43],
  tail: [[0, 0.69, -0.52], [0, 0.6, -0.57], [0, 0.49, -0.585]],
};
const body: Shape[] = [
  ellipsoid('chest', [0, 0.615, 0.08], [0.19, 0.255, 0.23], 0.05),
  ellipsoid('spine', [0, 0.59, -0.15], [0.17, 0.215, 0.28], 0.1),
  ellipsoid('hips', [0, 0.6, -0.35], [0.155, 0.185, 0.19], 0.08),
  capsule('neck', [0, 0.64, 0.16], [0, 0.645, 0.31], 0.2, 0.135, 0.08),
  ...quadLegs(Q, { front: [0.09, 0.066, 0.037], blade: [0.075, 0.18, 0.12], hind: [0.11, 0.07, 0.04, 0.034], haunch: [0.075, 0.17, 0.14], k: 0.045 }),
  capsule('tail0', [0, 0.7, -0.5], [0, 0.6, -0.57], 0.022, 0.015, 0.02),
  capsule('tail1', [0, 0.6, -0.57], [0, 0.49, -0.585], 0.015, 0.012, 0.01),
  capsule('tail2', [0, 0.49, -0.585], [0, 0.4, -0.59], 0.012, 0.011, 0.01),
];
const shag = (x: number, y: number, z: number): number => (fbm(x * 22, y * 22 + 4, z * 13, 3) - 0.5) * 0.02 * smooth(0.2, 0.36, y);
const field = fieldOf(body, shag);
const headField = fieldOf(head.head);

/** Curved tusk, chipped near the tip. */
const tusk = (side: number, bone: string, pts: readonly V3[], r: number): Chart[] => {
  const p = pts.map((q) => head.P(side * q[0], q[1], q[2]));
  const rings: Ring[] = p.slice(0, -1).map((at, i) => ({ at, r: r * SIZE * [1, 0.95, 0.78, 0.55][i], skin: [[bone, 1]] }));
  const last = rings.length - 1;
  return [tube(rings, 7, { piece: 'tusk', density: 1.1 }), spike(p[last], p[last + 1], rings[last].r, [[bone, 1]], 'tusk', { sides: 7, tint: 0.5 })];
};

const charts: Chart[] = [
  ...sculpt(body, { piece: 'body', cell: 0.0155, tris: 2050, soft: 0.028, bump: shag }),
  ...sculpt(head.head, { piece: 'head', cell: 0.008, tris: 950, soft: 0.02, density: 1.5 }),
  ...sculpt(head.jaw, { piece: 'jaw', cell: 0.008, tris: 200, soft: 0.02, density: 1.2 }),
  ...hooves(Q, 0.105),
  ...head.parts,
  ...[1, -1].flatMap((s) => [
    ...pointedEar(head, SIZE, s, { at: [0.16, 0.12, -0.05], tip: [0.34, 0.35, -0.04], wide: 0.1 }),
    ...tusk(s, 'jaw', [[0.05, -0.16, 0.4], [0.12, -0.16, 0.425], [0.17, -0.08, 0.44], [0.18, 0.03, 0.425], [0.155, 0.13, 0.38]], 0.031),
    ...tusk(s, 'head', [[0.06, -0.08, 0.3], [0.11, -0.1, 0.315], [0.14, -0.06, 0.33], [0.15, 0.0, 0.325], [0.14, 0.055, 0.3]], 0.022),
  ]),
  // bristle ridge from brow to rump
  ...tufts({
    field, shapes: body, count: 210, seed: 41, soft: 0.028,
    from: (r) => {
      const z = -0.36 + r() * 0.74;
      return { from: [(r() - 0.5) * 0.2, 1.5, z], to: [0, 0.6, z] };
    },
    hair: (p, n, r) => {
      const high = smooth(-0.4, 0, p[2]);
      return { dir: add([(r() - 0.5) * 0.5, 0.2, -1.1], mul(n, 0.5 + 0.35 * high)), length: (0.06 + r() * 0.05) * (0.7 + 1.0 * high), width: 0.017 };
    },
    swatch: 'bristle',
  }),
  ...tufts({
    field: headField, shapes: head.head, count: 26, seed: 4, soft: 0.02, swatch: 'bristle',
    from: (r) => ({ from: head.P((r() - 0.5) * 0.14, 0.8, -0.2 + r() * 0.2), to: head.P(0, 0, -0.08) }),
    hair: (_, n, r) => ({ dir: add([0, 0.4, -0.7], mul(n, 0.7)), length: 0.075 + r() * 0.05, width: 0.015 }),
  }),
  // coarse coat on the flanks, longer under chest and cheeks
  ...tufts({
    field, shapes: body, count: 190, seed: 6, soft: 0.028,
    from: (r) => {
      const z = -0.48 + r() * 0.86;
      const a = 0.7 + r() * 2.44;
      const c: V3 = [0, 0.6, z];
      return { from: add(c, [(r() < 0.5 ? 1 : -1) * Math.sin(a) * 0.7, Math.cos(a) * 0.7, 0]), to: c };
    },
    hair: (p, n, r) => (p[1] < 0.3 ? null : { dir: add([0, -0.7, -0.8], mul(n, 0.35)), length: (0.045 + r() * 0.035) * (1 + smooth(0.45, 0.35, p[1])), width: 0.016 }),
  }),
  ...tufts({
    field, shapes: body, count: 18, seed: 9, soft: 0.02, swatch: 'bristle',
    from: (r) => {
      const a = r() * 6.28;
      return { from: [Math.sin(a) * 0.2, 0.42 + r() * 0.05, -0.59 + Math.cos(a) * 0.2], to: [0, 0.42, -0.59] };
    },
    hair: (_, n, r) => ({ dir: add([0, -1, 0], mul(n, 0.35)), length: 0.09 + r() * 0.05, width: 0.013 }),
  }),
];

const LIGHT: V3 = [0.56, 0.45, 0.34];
const DARK: V3 = [0.22, 0.16, 0.115];
const mudAt = (p: V3): number => smooth(0.3, 0.12, p[1] + 0.12 * (fbm(p[0] * 16, p[1] * 16, p[2] * 16, 3) - 0.5));

export const giantBoar: CreatureSource = scaled({
  id: 'giant_boar',
  height: 1.3,
  far: ['skin'],
  bones: quadBones(Q),
  charts,
  occluders: [field, headField, fieldOf(head.jaw)],
  aoReach: 0.1,
  paint: ({ piece, p, n, uv }) => {
    const grain = fbm(p[0] * 70, p[1] * 70, p[2] * 70, 3);
    if (piece === 'tusk') return { c: mul(mix3([0.5, 0.37, 0.2], [0.86, 0.77, 0.58], smooth(0.01, 0.07, uv[1])), 0.75 + grain * 0.45), rough: 0.4, h: grain * 0.001 };
    if (piece === 'hoof') {
      const hoof = smooth(0.075, 0.06, p[1]);
      const mud: Texel = { c: mul([0.33, 0.24, 0.15], 0.7 + grain * 0.6), rough: 0.95, h: grain * 0.002 };
      return blend(blend(furTexel(p, n, [0, -1, 0], LIGHT, DARK, 170), { c: mul([0.21, 0.17, 0.14], 0.8 + grain * 0.4), rough: 0.55 }, hoof), mud, smooth(0.5, 0.65, grain) * 0.8);
    }
    const onHead = piece === 'head' || piece === 'jaw';
    let t: Texel = furTexel(p, n, onHead ? [0, 0.4, -1] : p[1] < 0.42 ? [0, -1, -0.1] : [0, -0.55, -1], LIGHT, DARK, onHead ? 230 : 160);
    // faint dark stripes down the flank
    t = { ...t, c: mul(t.c, 1 - 0.28 * smooth(0.5, 0.7, fbm(p[2] * 15, p[1] * 3, 2, 3)) * (onHead ? 0 : 1)) };
    if (onHead) {
      const k = head.marks(p, n, piece === 'jaw');
      const q = head.local(p);
      t = blend(t, { c: mul([0.5, 0.36, 0.3], 0.7 + grain * 0.6), rough: 0.75, h: grain * 0.001 }, smooth(0.36, 0.54, q[2]) * 0.75);
      t = blend(t, { c: [0.4, 0.15, 0.14], rough: 0.4 }, k.mouth);
      const nostril = Math.min(...[1, -1].map((s) => Math.hypot(q[0] - s * 0.04, (q[1] + 0.03) * 0.8)));
      t = blend(t, { c: mul([0.6, 0.38, 0.35], 0.8 + grain * 0.4), rough: 0.45 }, k.nose);
      t = { ...t, c: mul(t.c, 1 - 0.85 * smooth(0.027, 0.016, nostril) * smooth(0.56, 0.6, q[2])) };
      return { ...t, c: mul(t.c, 1 - 0.8 * k.socket) };
    }
    return blend(t, { c: mul([0.35, 0.26, 0.165], 0.65 + grain * 0.7), rough: 0.96, h: grain * 0.003 }, mudAt(p) * 0.75);
  },
  swatches: {
    tusk: (u, v) => ({ c: mul(mix3([0.8, 0.7, 0.52], [0.93, 0.88, 0.74], v), 0.9 + u * 0.1), rough: 0.38 }),
    claw: hornSwatch([0.2, 0.17, 0.15], [0.4, 0.35, 0.3]),
    tooth: (u, v) => ({ c: mul(mix3([0.6, 0.46, 0.28], [0.88, 0.8, 0.62], v), 0.9 + u * 0.12), rough: 0.35 }),
    tuft: (u, v) => ({ c: mul(mix3(DARK, LIGHT, 0.25 + v * 0.55), 0.75 + u * 0.45), rough: 0.95 }),
    bristle: (u, v) => ({ c: mul(mix3([0.1, 0.09, 0.08], [0.29, 0.26, 0.23], v), 0.75 + u * 0.55), rough: 0.9 }),
    ear: (u, v) => ({ c: mul(mix3(LIGHT, DARK, 0.3 + v * 0.5), 0.8 + u * 0.3), rough: 0.95 }),
    earIn: (_, v) => ({ c: mix3([0.22, 0.13, 0.11], [0.42, 0.29, 0.23], v), rough: 0.9 }),
    eye: eyeSwatch([0.02, 0.01, 0.01], [0.45, 0.2, 0.08], [0.1, 0.05, 0.04], 0.15, 0.36),
  },
}, 1.3);
