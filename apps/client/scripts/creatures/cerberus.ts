/** Chó ba đầu: black mastiff with three necks, spiked bronze collars and snapped chains. Sculpted one metre to the ears. */
import type { CreatureSource } from '../lib/creature/bake.ts';
import { links, sweep } from '../lib/creature/face.ts';
import { blend, furTexel, hornSwatch } from '../lib/creature/kit.ts';
import { beastHead, fireSwatch, flames, headTint, paws, pointedEar, quadBones, quadLegs, scaled, type Quad } from '../lib/creature/quad.ts';
import { add, capsule, cross, ellipsoid, fbm, fieldOf, mix3, mul, norm, sculpt, smooth, spike, sub, type BoneDef, type Chart, type Shape, type V3 } from '../lib/creature/sculpt.ts';

const S = 0.32;
const LOOK = { size: S, long: 0.18, wide: 0.15, skull: 0.215, tall: 0.18, teeth: 0.15, molars: 2, snout: 0.9, eye: 0.034, eyeAt: [0.12, 0.05, 0.215], drop: 0.045, frown: 1.1 } as const;
/** Suffix of the bones, middle of the skull, where the neck leaves the shoulders, turn to the left. */
const HEADS = ([['', [0, 0.855, 0.33], [0, 0.66, 0.15], 0], ['L', [0.215, 0.755, 0.33], [0.075, 0.6, 0.15], 0.42], ['R', [-0.215, 0.755, 0.33], [-0.075, 0.6, 0.15], -0.42]] as const).map(([s, at, from, yaw]) => {
  const h = beastHead({ ...LOOK, at, yaw, pitch: 0.14, bone: `head${s}`, jawBone: `jaw${s}` });
  // broad jowls
  for (const d of [1, -1]) h.head.push(ellipsoid(`head${s}`, h.P(d * 0.13, -0.08, 0.2), [0.085 * S, 0.095 * S, 0.12 * S], 0.05 * S));
  return { s, h, from: from as V3, nape: h.P(0, -0.03, -0.12), yaw };
});
const q: Quad = {
  hips: [0, 0.57, -0.28], spine: [0, 0.59, -0.1], chest: [0, 0.6, 0.07], neck: HEADS[0].from, head: HEADS[0].h.P(0, 0, -0.1), jaw: HEADS[0].h.jawAt,
  shoulder: [0.125, 0.55, 0.16], elbow: [0.152, 0.35, 0.09], wrist: [0.145, 0.07, 0.165],
  hip: [0.09, 0.55, -0.28], knee: [0.125, 0.37, -0.2], hock: [0.115, 0.2, -0.4], toe: [0.115, 0.065, -0.355],
  tail: [[0, 0.59, -0.4], [0, 0.52, -0.485], [0, 0.42, -0.53], [0, 0.31, -0.565], [0, 0.22, -0.63]],
};
const END: V3 = [0, 0.18, -0.735];
const body: Shape[] = [
  ellipsoid('chest', [0, 0.52, 0.1], [0.165, 0.185, 0.185], 0.05),
  ellipsoid('spine', [0, 0.56, -0.1], [0.118, 0.115, 0.22], 0.08),
  ellipsoid('hips', [0, 0.555, -0.27], [0.108, 0.105, 0.125], 0.06),
  // breast and withers
  ...[1, -1].flatMap((d) => [ellipsoid('chest', [d * 0.065, 0.46, 0.225], [0.075, 0.095, 0.06], 0.025), ellipsoid('chest', [d * 0.07, 0.665, 0.05], [0.06, 0.045, 0.12], 0.04)]),
  ...[0, 1, 2].flatMap((i) => [1, -1].map((d) => capsule('spine', [d * 0.09, 0.62, -0.03 - i * 0.05], [d * 0.135, 0.5, 0.0 - i * 0.05], 0.01, 0.009, 0.014))),
  ...HEADS.map(({ s, from, nape }) => capsule(`neck${s}`, from, nape, s ? 0.092 : 0.1, 0.07, 0.045)),
  ...quadLegs(q, { front: [0.085, 0.062, 0.04], blade: [0.066, 0.155, 0.1], hind: [0.095, 0.06, 0.034, 0.033], haunch: [0.07, 0.15, 0.12], k: 0.03 }),
  capsule('hips', [0, 0.59, -0.34], q.tail[0], 0.05, 0.034, 0.03),
  ...q.tail.map((p, i) => capsule(`tail${i}`, p, q.tail[i + 1] ?? END, 0.031 - i * 0.0045, 0.0265 - i * 0.0045, 0.012)),
];
const field = fieldOf(body);
const charts: Chart[] = [
  ...sculpt(body, { piece: 'body', cell: 0.0122, tris: 1530, soft: 0.028 }),
  ...paws(q, { length: 0.17, width: 0.112, toes: 4, thick: 0.028, claw: 0.03, ankle: 0.038, out: 0.07, tris: 118 }),
];
const bones: BoneDef[] = [];
for (const { s, h, from, nape, yaw } of HEADS) {
  const [neck, head] = [[[`neck${s}`, 1]] as const, `head${s}`];
  charts.push(
    ...sculpt(h.head, { piece: `head${s}`, cell: 0.0074, tris: 440, soft: 0.02, density: 1.5 }),
    ...sculpt(h.jaw, { piece: `jaw${s}`, cell: 0.0076, tris: 96, soft: 0.02, density: 1.2 }),
    ...h.parts,
    ...[1, -1].flatMap((d) => pointedEar(h, S, d, { at: [0.13, 0.14, -0.05], tip: [0.225, 0.4, -0.1], wide: 0.085, bone: head })),
  );
  const mouth = h.P(0, -0.14, 0.24);
  const forward = norm(sub(h.P(0, -0.1, 1), h.P(0, 0, 0)));
  charts.push(...flames(`spit${s}`, mouth, forward, 0.17, 5, 40 + yaw * 10, 0.3));
  // collar, square to the neck
  const axis = norm(sub(nape, from));
  const side = norm(cross([0, 1, 0], [Math.sin(yaw), 0, Math.cos(yaw)]));
  const out = norm(cross(side, axis));
  const c = mix3(from, nape, 0.62);
  const r = 0.098;
  const at = (a: number, k: number): V3 => add(c, add(mul(side, Math.sin(a) * k), mul(out, Math.cos(a) * k)));
  charts.push(sweep(Array.from({ length: 11 }, (_, i) => at((i / 10) * Math.PI * 2, r)), 0.017, 0.017, `neck${s}`, 'bronze', 4));
  for (let i = 0; i < 8; i++) { const a = ((i + 0.5) / 8) * Math.PI * 2; charts.push(spike(at(a, r + 0.008), at(a, r + 0.052), 0.0115, neck, 'spike', { sides: 4 })); }
  // three links and a broken one, hanging from the front
  const hang = at(0, r + 0.014)[2] > c[2] ? at(0, r + 0.014) : at(Math.PI, r + 0.014);
  charts.push(...links(`chain${s}`, add(hang, [0, -0.008, 0.006]), 4, 0.046));
  if (s) bones.push({ name: `neck${s}`, parent: 'chest', at: from }, { name: head, parent: `neck${s}`, at: h.P(0, 0, -0.1) }, { name: `jaw${s}`, parent: head, at: h.jawAt });
  bones.push({ name: `spit${s}`, parent: head, at: mouth }, { name: `chain${s}`, parent: `neck${s}`, at: hang });
}

export const cerberus: CreatureSource = scaled({
  id: 'cerberus',
  height: 2,
  far: ['skin'],
  bones: [...quadBones(q), ...bones],
  charts,
  occluders: [field, ...HEADS.map(({ h }) => fieldOf(h.head))],
  aoReach: 0.09,
  glow: [2, 0.6, 0.08],
  paint: ({ piece, p, n }) => {
    if (piece === 'bronze' || piece === 'chain') {
      const f = fbm(p[0] * 50, p[1] * 50, p[2] * 50, 3);
      const base: V3 = piece === 'bronze' ? [0.5, 0.33, 0.17] : [0.38, 0.29, 0.2];
      return { c: mul(mix3(base, [0.2, 0.17, 0.11], smooth(0.45, 0.65, f)), 0.6 + f * 0.7), rough: 0.5, metal: 0.65, h: f * 0.002 };
    }
    const built = HEADS.find(({ s }) => piece === `head${s}` || piece === `jaw${s}`)?.h;
    const flow: V3 = built ? [0, 0.15, -1] : p[1] < 0.35 ? [0, -1, -0.2] : [0, -0.4, -1];
    const t = furTexel(p, n, flow, [0.29, 0.265, 0.25], [0.095, 0.083, 0.08], 300);
    const worn = smooth(0.55, 0.75, fbm(p[0] * 9, p[1] * 9, p[2] * 9, 3));
    let c = mul(mix3(t.c, [0.27, 0.19, 0.155], worn * 0.5), 0.8 + 0.4 * fbm(p[0] * 5, p[1] * 5, p[2] * 5, 3));
    if (!built) {
      // old claw marks on flank and shoulder
      let scar = 0;
      for (const [z, y] of [[-0.02, 0.62], [0.0, 0.6], [0.02, 0.585], [-0.3, 0.57], [-0.28, 0.55]]) {
        const d = Math.abs(p[2] - z + (p[1] - y) * 0.45);
        scar = Math.max(scar, smooth(0.0065, 0.002, d) * smooth(0.075, 0.05, Math.abs(p[1] - y)));
      }
      return blend({ ...t, c }, { c: [0.42, 0.2, 0.16], rough: 0.6, h: -0.002 }, scar * 0.85);
    }
    const l = built.local(p);
    c = mix3(c, [0.3, 0.2, 0.16], smooth(0.24, 0.36, l[2]) * 0.35);
    return headTint(built, { ...t, c }, p, n, piece.startsWith('jaw'), [0.035, 0.03, 0.03], [0.45, 0.13, 0.11]).t;
  },
  swatches: {
    claw: hornSwatch([0.1, 0.08, 0.075], [0.34, 0.28, 0.23]),
    tooth: hornSwatch([0.62, 0.5, 0.32], [0.94, 0.89, 0.75]),
    spike: (u, v) => ({ c: mul(mix3([0.4, 0.27, 0.14], [0.72, 0.56, 0.34], v), 0.85 + u * 0.2), rough: 0.4, metal: 0.65 }),
    ear: (u, v) => ({ c: mul(mix3([0.17, 0.15, 0.145], [0.08, 0.07, 0.07], v), 0.8 + u * 0.3), rough: 0.9 }),
    earIn: (_, v) => ({ c: mix3([0.34, 0.17, 0.14], [0.14, 0.09, 0.08], v), rough: 0.9 }),
    fire: fireSwatch,
    eye: (_, v) => ({ c: v < 0.13 ? [0.3, 0.05, 0] : v < 0.42 ? [1, 0.42, 0.08] : [0.16, 0.05, 0.03], rough: 0.2, glow: v < 0.13 ? 0.2 : v < 0.42 ? 1 : 0.05 }),
  },
}, 2);
