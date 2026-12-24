/** Ác thú: half great cat, half hyena; violet crystals break out of its shoulders and spine. Sculpted one metre tall. */
import type { CreatureSource } from '../lib/creature/bake.ts';
import { blend, furTexel, hornSwatch, onSurface, tufts } from '../lib/creature/kit.ts';
import { beastHead, cracksAt, headTint, paws, quadBones, quadLegs, roundEar, scaled, type Quad } from '../lib/creature/quad.ts';
import { add, capsule, ellipsoid, fbm, fieldOf, gradient, mix3, mul, norm, rng, sculpt, skinFrom, smooth, spike, type Chart, type Shape, type V3 } from '../lib/creature/sculpt.ts';

const S = 0.43;
const head = beastHead({ at: [0, 0.7, 0.46], size: S, long: 0.2, wide: 0.145, skull: 0.225, tall: 0.2, teeth: 0.17, snout: 0.9, eye: 0.034, pitch: 0.12, eyeAt: [0.115, 0.055, 0.225], drop: 0.05, frown: 1.1 });
head.head.push(...roundEar(head, S, [0.19, 0.19, -0.06], 0.09));
const q: Quad = {
  hips: [0, 0.59, -0.33], spine: [0, 0.63, -0.13], chest: [0, 0.67, 0.08], neck: [0, 0.72, 0.27], head: [0, 0.7, 0.4], jaw: head.jawAt,
  shoulder: [0.125, 0.66, 0.2], elbow: [0.15, 0.4, 0.13], wrist: [0.145, 0.08, 0.21],
  hip: [0.1, 0.57, -0.34], knee: [0.13, 0.38, -0.24], hock: [0.125, 0.2, -0.43], toe: [0.125, 0.065, -0.375],
  tail: [[0, 0.6, -0.46], [0, 0.49, -0.53], [0, 0.38, -0.57], [0, 0.29, -0.6]],
};
const body: Shape[] = [
  ellipsoid('chest', [0, 0.645, 0.13], [0.165, 0.22, 0.21], 0.05),
  ellipsoid('chest', [0, 0.76, 0.12], [0.1, 0.11, 0.17], 0.06),
  ellipsoid('spine', [0, 0.605, -0.1], [0.135, 0.15, 0.24], 0.1),
  ellipsoid('hips', [0, 0.575, -0.32], [0.125, 0.125, 0.15], 0.08),
  capsule('neck', [0, 0.72, 0.2], [0, 0.7, 0.41], 0.155, 0.125, 0.08),
  ...quadLegs(q, { front: [0.095, 0.072, 0.05], blade: [0.072, 0.18, 0.115], hind: [0.1, 0.07, 0.042, 0.037], haunch: [0.075, 0.17, 0.13], k: 0.04 }),
  capsule('tail0', [0, 0.61, -0.42], q.tail[1], 0.045, 0.036, 0.04),
  capsule('tail1', q.tail[1], q.tail[2], 0.036, 0.034, 0.02),
  capsule('tail2', q.tail[2], q.tail[3], 0.034, 0.026, 0.02),
];
const shag = (x: number, y: number, z: number): number => (fbm(x * 20, y * 20, z * 12, 3) - 0.5) * 0.018 * smooth(0.3, 0.5, y);
const [field, headField] = [fieldOf(body, shag), fieldOf(head.head)];
const charts: Chart[] = [
  ...sculpt(body, { piece: 'body', cell: 0.0135, tris: 2300, soft: 0.03, bump: shag }),
  ...sculpt(head.head, { piece: 'head', cell: 0.0078, tris: 950, soft: 0.02, density: 1.5 }),
  ...sculpt(head.jaw, { piece: 'jaw', cell: 0.0085, tris: 170, soft: 0.02, density: 1.2 }),
  ...paws(q, { length: 0.2, width: 0.13, toes: 4, thick: 0.034, claw: 0.034, ankle: 0.044, out: 0.08, tris: 180 }),
  ...head.parts,
  // ragged crest from brow to loins
  ...tufts({
    field, shapes: body, count: 150, seed: 3, soft: 0.03,
    from: (r) => { const z = -0.3 + r() * 0.68; const a = (r() - 0.5) * 1.1; return { from: [Math.sin(a) * 0.6, 0.65 + Math.cos(a) * 0.6, z], to: [0, 0.65, z] }; },
    hair: (p, n, r) => { const mid = smooth(0.09, 0, Math.abs(p[0])) * smooth(-0.3, 0.1, p[2]); return { dir: add([0, 0.15, -0.8], mul(n, 0.3 + mid)), length: 0.045 + r() * 0.03 + mid * 0.045, width: 0.017 }; },
  }),
  ...tufts({
    field: headField, shapes: head.head, count: 44, seed: 9, soft: 0.02,
    from: (r) => { const d = r() < 0.5 ? 1 : -1; return { from: head.P(d * 0.7, -0.25 + r() * 0.35, -0.15 + r() * 0.15), to: head.P(0, -0.03, -0.02) }; },
    hair: (_, n, r) => ({ dir: add([0, -0.35, -1], mul(n, 0.5)), length: 0.05 + r() * 0.03, width: 0.015 }),
  }),
  ...tufts({
    field, shapes: body, count: 42, seed: 12, soft: 0.02,
    from: (r) => { const t = r(); const a = r() * 6.28; const c = mix3(q.tail[0], q.tail[3], t); return { from: add(c, [Math.sin(a) * 0.2, 0, Math.cos(a) * 0.2]), to: c }; },
    hair: (_, n, r) => ({ dir: add([0, -1, -0.4], mul(n, 0.35)), length: 0.065 + r() * 0.04, width: 0.018 }),
  }),
];
// crystals: clusters on both shoulders, single ones along the spine
const r = rng(14);
const crystal = (from: V3, to: V3, out: V3, size: number, n: number): void => {
  const c = onSurface(field, from, to);
  const g = gradient(field, c);
  for (let i = 0; i < n; i++) {
    const p = add(c, [(r() - 0.5) * size * 0.5, (r() - 0.5) * size * 0.5, (r() - 0.5) * size * 0.8]);
    const dir = norm(add(add(out, mul(g, 0.5)), [(r() - 0.5) * 0.7, (r() - 0.5) * 0.5, (r() - 0.5) * 0.9]));
    const long = size * (i ? 0.45 + r() * 0.35 : 1);
    const w = long * 0.17;
    const skin = skinFrom(body, c, 0.03);
    // prism with a pointed end
    charts.push(spike(add(p, mul(dir, -0.02)), add(p, mul(dir, long)), w, skin, 'crystal', { sides: 5, steps: 2, bend: [0.0001, 0, 0], tint: r() }));
  }
};
for (const d of [1, -1]) {
  crystal([d * 0.8, 0.95, 0.12], [d * 0.05, 0.66, 0.14], [d * 0.45, 0.9, -0.1], 0.2, 5);
  crystal([d * 0.8, 0.75, 0.2], [0, 0.62, 0.18], [d * 0.8, 0.5, -0.1], 0.12, 4);
  crystal([d * 0.5, 0.9, -0.12], [0, 0.6, -0.12], [d * 0.4, 0.9, -0.3], 0.08, 2);
}
crystal([0.03, 1.4, 0.02], [0, 0.6, 0.02], [0.05, 1, -0.25], 0.13, 3);
crystal([-0.02, 1.4, -0.13], [0, 0.6, -0.13], [-0.1, 1, -0.3], 0.09, 2);

export const direBeast: CreatureSource = scaled({
  id: 'dire_beast',
  height: 1.8,
  far: ['skin'],
  bones: quadBones(q),
  charts,
  occluders: [field, headField, fieldOf(head.jaw)],
  aoReach: 0.1,
  glow: [0.95, 0.28, 1.7],
  paint: ({ piece, p, n }) => {
    const onHead = piece === 'head' || piece === 'jaw';
    const leg = Math.max(smooth(0.36, 0.12, p[1]), piece === 'paw' ? 1 : 0);
    const under = smooth(-0.1, -0.7, n[1]) * smooth(0.4, 0.5, p[1]);
    let t = furTexel(p, n, onHead ? [0, 0.15, -1] : leg > 0.2 ? [0, -1, -0.2] : [0, -0.4, -1], mix3([0.62, 0.47, 0.34], [0.68, 0.56, 0.43], under), [0.27, 0.185, 0.13], 200);
    // spots and bald, scabby patches
    const spot = smooth(0.6, 0.65, fbm(p[0] * 17 + 3, p[1] * 17, p[2] * 17, 2)) * smooth(0.25, 0.4, p[1]) * (onHead ? 0.25 : 1);
    const mange = smooth(0.63, 0.7, fbm(p[0] * 6, p[1] * 6 + 8, p[2] * 6, 3)) * (onHead ? 0 : 1);
    t = { ...t, c: mul(mix3(t.c, [0.34, 0.21, 0.18], mange * 0.6), (1 - 0.62 * spot) * (1 - 0.45 * leg) * (1 - 0.3 * smooth(0.72, 0.85, p[1]))) };
    if (onHead) {
      const h = headTint(head, t, p, n, piece === 'jaw');
      if (h.bare > 0.3) return h.t;
      const l = head.local(p);
      t = { ...h.t, c: mul(h.t.c, 1 + 0.35 * smooth(0.25, 0.36, l[2]) * smooth(0.02, -0.06, l[1])) };
    }
    const zone = smooth(0.42, 0.52, fbm(p[0] * 5 + 2, p[1] * 5, p[2] * 5 + 1, 2)) * (piece === 'paw' || piece === 'jaw' ? 0 : onHead ? 0.8 * smooth(0.0, 0.1, head.local(p)[1]) : smooth(-0.2, 0.05, p[2]));
    const vein = cracksAt(p, 0.17, 0.03) * zone;
    return vein > 0.02 ? { ...blend(t, { c: [0.72, 0.4, 0.95], rough: 0.5, h: -0.001 }, vein), glow: vein * 0.85 } : t;
  },
  swatches: {
    claw: hornSwatch([0.13, 0.11, 0.1], [0.34, 0.29, 0.24]),
    tooth: hornSwatch([0.62, 0.5, 0.32], [0.93, 0.88, 0.74]),
    tuft: (u, v) => ({ c: mul(mix3([0.17, 0.115, 0.08], [0.4, 0.29, 0.2], v), 0.6 + u * 0.6), rough: 0.95 }),
    crystal: (u, v) => ({ c: mul(mix3([0.33, 0.13, 0.52], [0.78, 0.55, 0.98], v), 0.8 + u * 0.35), rough: 0.18, glow: 0.12 + v * 0.35 }),
    eye: (_, v) => ({ c: v < 0.13 ? [0.05, 0.01, 0.08] : v < 0.42 ? [0.8, 0.5, 1] : [0.12, 0.07, 0.12], rough: 0.1, glow: v > 0.13 && v < 0.42 ? 0.7 : 0 }),
  },
}, 1.8);
