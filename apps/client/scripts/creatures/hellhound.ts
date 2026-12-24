/** Chó địa ngục: lean hound of cracked black lava, fire along its back and at the tip of its tail. Sculpted one metre tall. */
import type { CreatureSource, Texel } from '../lib/creature/bake.ts';
import { blend, hornSwatch, onSurface } from '../lib/creature/kit.ts';
import { beastHead, cracksAt, fireSwatch, flames, headTint, paws, pointedEar, quadBones, quadLegs, scaled, type Quad } from '../lib/creature/quad.ts';
import { add, capsule, ellipsoid, fbm, fieldOf, gradient, mix3, mul, sculpt, skinFrom, smooth, spike, type Chart, type Shape, type V3 } from '../lib/creature/sculpt.ts';

const S = 0.34;
const head = beastHead({ at: [0, 0.79, 0.45], size: S, long: 0.37, wide: 0.115, skull: 0.205, teeth: 0.15, eye: 0.031, pitch: 0.12, frown: 0.9 });
const q: Quad = {
  hips: [0, 0.63, -0.27], spine: [0, 0.65, -0.1], chest: [0, 0.66, 0.08], neck: [0, 0.71, 0.25], head: [0, 0.78, 0.4], jaw: head.jawAt,
  shoulder: [0.09, 0.62, 0.2], elbow: [0.112, 0.41, 0.13], wrist: [0.105, 0.07, 0.215],
  hip: [0.08, 0.61, -0.28], knee: [0.11, 0.43, -0.18], hock: [0.105, 0.23, -0.4], toe: [0.105, 0.06, -0.345],
  tail: [[0, 0.64, -0.39], [0, 0.55, -0.47], [0, 0.45, -0.52], [0, 0.38, -0.58]],
};
const TIP: V3 = [0, 0.36, -0.66];
const body: Shape[] = [
  ellipsoid('chest', [0, 0.625, 0.1], [0.13, 0.18, 0.2], 0.04),
  ellipsoid('spine', [0, 0.655, -0.1], [0.092, 0.095, 0.22], 0.08),
  ellipsoid('hips', [0, 0.635, -0.27], [0.092, 0.095, 0.12], 0.06),
  capsule('neck', [0, 0.7, 0.18], [0, 0.785, 0.4], 0.118, 0.085, 0.06),
  // ribs
  ...[0, 1, 2, 3].flatMap((i) => [1, -1].map((d) => capsule('chest', [d * 0.07, 0.74, 0.05 - i * 0.045], [d * 0.115, 0.58, 0.075 - i * 0.045], 0.013, 0.011, 0.014))),
  ...quadLegs(q, { front: [0.068, 0.048, 0.03], blade: [0.05, 0.145, 0.09], hind: [0.078, 0.05, 0.027, 0.025], haunch: [0.058, 0.15, 0.11], k: 0.028 }),
  capsule('tail0', [0, 0.65, -0.35], q.tail[1], 0.034, 0.024, 0.03),
  capsule('tail1', q.tail[1], q.tail[2], 0.024, 0.02, 0.015),
  capsule('tail2', q.tail[2], q.tail[3], 0.02, 0.016, 0.015),
  capsule('tail3', q.tail[3], TIP, 0.016, 0.01, 0.015),
];
const plates = (x: number, y: number, z: number): number => (fbm(x * 15, y * 15, z * 15, 3) - 0.5) * 0.012;
const [field, headField] = [fieldOf(body, plates), fieldOf(head.head)];
/** Fire along the spine; each patch flickers on its own bone. */
const FIRE: ReadonlyArray<readonly [parent: string, z: number, size: number]> = [['neck', 0.3, 0.12], ['chest', 0.17, 0.17], ['chest', 0.04, 0.16], ['spine', -0.1, 0.11]];
const fireAt = FIRE.map(([, z]) => add(onSurface(field, [0, 1.6, z - 0.12], [0, 0.66, z]), [0, -0.012, 0]));
const MOUTH = head.P(0, -0.15, 0.34);
const charts: Chart[] = [
  ...sculpt(body, { piece: 'body', cell: 0.0115, tris: 2350, soft: 0.022, bump: plates }),
  ...sculpt(head.head, { piece: 'head', cell: 0.0064, tris: 900, soft: 0.02, density: 1.5 }),
  ...sculpt(head.jaw, { piece: 'jaw', cell: 0.0068, tris: 180, soft: 0.02, density: 1.2 }),
  ...paws(q, { length: 0.15, width: 0.092, toes: 4, thick: 0.024, claw: 0.032, ankle: 0.028, out: 0.06, tris: 170 }),
  ...head.parts,
  ...[1, -1].flatMap((d) => pointedEar(head, S, d, { at: [0.125, 0.13, -0.05], tip: [0.21, 0.56, -0.12], wide: 0.13 })),
  ...FIRE.flatMap(([, , size], i) => flames(`fire${i}`, fireAt[i], [0, 0.75, -0.65], size, 9, 20 + i)),
  ...flames('fire4', TIP, [0, 0.8, -0.6], 0.15, 9, 31, 0.3),
  ...flames('spit', MOUTH, [0, -0.15, 1], 0.2, 9, 40, 0.28),
];
// spines of cooled rock along the back
for (let i = 0; i < 13; i++) {
  const z = 0.36 - i * 0.055;
  const p = onSurface(field, [(i % 2 ? 1 : -1) * 0.1, 1.5, z], [0, 0.64, z]);
  charts.push(spike(add(p, mul(gradient(field, p), -0.012)), add(p, [0, 0.055 + (i % 3) * 0.012, -0.045]), 0.022, skinFrom(body, p, 0.02), 'rock', { sides: 4, flat: 0.6, tint: (i * 0.37) % 1 }));
}

export const hellhound: CreatureSource = scaled({
  id: 'hellhound',
  height: 1.2,
  far: ['skin'],
  bones: [
    ...quadBones(q), ...FIRE.map(([parent], i) => ({ name: `fire${i}`, parent, at: fireAt[i] })),
    { name: 'fire4', parent: 'tail3', at: TIP }, { name: 'spit', parent: 'head', at: MOUTH },
  ],
  charts,
  occluders: [field, headField, fieldOf(head.jaw)],
  aoReach: 0.08,
  glow: [2, 0.72, 0.1],
  paint: ({ piece, p, n }) => {
    const onHead = piece === 'head' || piece === 'jaw';
    const f = fbm(p[0] * 24, p[1] * 24, p[2] * 24, 4);
    let t: Texel = { c: mix3([0.075, 0.065, 0.065], [0.24, 0.2, 0.19], f), rough: 0.72, h: f * 0.006 };
    if (onHead) {
      const h = headTint(head, t, p, n, piece === 'jaw', [0.03, 0.025, 0.025], [0.5, 0.14, 0.06]);
      if (h.bare > 0.3) return h.t;
      t = h.t;
    }
    const zone = smooth(0.36, 0.5, fbm(p[0] * 6 + 3, p[1] * 6 + 1, p[2] * 6, 2)) * (piece === 'jaw' ? 0 : onHead ? smooth(-0.05, 0.05, head.local(p)[1]) * 0.9 : piece === 'paw' ? 0.7 : 1);
    const hot = cracksAt(p, onHead ? 0.075 : 0.12, 0.045) * zone;
    return hot > 0.02 ? { ...blend(t, { c: [1, 0.45, 0.1], rough: 0.6, h: -0.003 }, hot), glow: hot * hot } : t;
  },
  swatches: {
    claw: hornSwatch([0.09, 0.075, 0.07], [0.3, 0.25, 0.22]),
    rock: hornSwatch([0.09, 0.08, 0.08], [0.24, 0.2, 0.19]),
    tooth: hornSwatch([0.62, 0.48, 0.3], [0.93, 0.86, 0.7]),
    ear: (u, v) => ({ c: mul(mix3([0.17, 0.145, 0.14], [0.08, 0.07, 0.07], v), 0.8 + u * 0.3), rough: 0.8 }),
    earIn: (_, v) => ({ c: mix3([0.4, 0.13, 0.06], [0.16, 0.08, 0.06], v), rough: 0.8, glow: 0.12 * (1 - v) }),
    fire: fireSwatch,
    eye: (_, v) => ({ c: v < 0.12 ? [0.5, 0.15, 0] : v < 0.45 ? [1, 0.7, 0.15] : [0.2, 0.06, 0.02], rough: 0.2, glow: v < 0.12 ? 0.3 : v < 0.45 ? 0.9 : 0.1 }),
  },
}, 1.2);
