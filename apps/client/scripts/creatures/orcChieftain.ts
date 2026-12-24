/** Thủ lĩnh Orc phản loạn: dark plate rimmed with bronze, red war kilt, wolf fur on the shoulders, clan mark struck out in red, two-handed axe. */
import type { CreatureSource, Texel } from '../lib/creature/bake.ts';
import { faceEyes, faceShapes, faceTint, sweep } from '../lib/creature/face.ts';
import { armShapes, bipedBones, both, clothTexel, eyeSwatch, hand, headPoint, hornSwatch, ironTexel, leatherTexel, legShapes, loft, SIDES, skinTexel, skirt, skullShapes, tilt, tufts, woodTexel, type Biped, type HeadFrame } from '../lib/creature/kit.ts';
import { add, capsule, cross, ellipsoid, fbm, fieldOf, mirror, mix3, mul, norm, rng, sculpt, smooth, spike, tube, type Chart, type Shape, type V3 } from '../lib/creature/sculpt.ts';

const b: Biped = {
  hips: [0, 1.0, 0], spine: [0, 1.13, 0], chest: [0, 1.34, 0], neck: [0, 1.6, 0.05], head: [0, 1.69, 0.11], jaw: [0, 1.755, 0.13],
  shoulder: [0.33, 1.52, 0], elbow: [0.45, 1.17, -0.04], wrist: [0.485, 0.875, 0.09],
  hip: [0.15, 0.95, 0], knee: [0.205, 0.53, 0.06], ankle: [0.22, 0.13, -0.03],
};
const H: HeadFrame = { at: [0, 1.82, 0.175], size: 0.32 };
const P = (x: number, y: number, z: number): V3 => headPoint(H, [x, y, z]);
const limbs = { arm: [0.12, 0.084, 0.064, 0.122, 0.106], leg: [0.155, 0.1, 0.07, 0.145, 0.1], k: 0.05 } as const;
const { head, jaw } = faceShapes(H, { brow: 1.7, jaw: 1.4, nose: 1.4, snub: true, cheeks: 1.25 });
const body: Shape[] = [
  ellipsoid('hips', [0, 1.0, 0], [0.205, 0.13, 0.155], 0.06),
  ellipsoid('spine', [0, 1.14, 0.01], [0.2, 0.16, 0.16], 0.06),
  ellipsoid('chest', [0, 1.41, 0], [0.29, 0.2, 0.175], 0.08),
  capsule('neck', [0, 1.56, 0.0], [0, 1.74, 0.12], 0.125, 0.1, 0.07),
  ...both((s, m) => [
    ellipsoid('chest', m([0.13, 1.44, 0.13]), [0.14, 0.09, 0.07], 0.03),
    capsule('chest', m([0.06, 1.62, 0]), m([0.27, 1.57, -0.01]), 0.09, 0.095, 0.06),
    ellipsoid(`arm${s}`, m([0.345, 1.51, 0]), [0.135, 0.14, 0.13], 0.05),
  ]),
  ...armShapes(b, limbs),
  ...legShapes(b, limbs),
];
const plate: Shape[] = [
  ellipsoid('chest', [0, 1.415, 0.01], [0.305, 0.2, 0.205], 0.05),
  capsule('chest', [0, 1.24, 0.02], [0, 1.36, 0.02], 0.2, 0.23, 0.05),
  ...both((_, m) => [ellipsoid('chest', m([0.125, 1.45, 0.15]), [0.145, 0.1, 0.085], 0.025, tilt(m, [-0.1, 0.25, 0.12]))]),
  ...both((s, m) => [ellipsoid(`arm${s}`, m([0.4, 1.47, 0]), [0.125, 0.24, 0.2], 0.012, [0, 0, 0], true)]),
  ellipsoid('chest', [0, 1.69, 0.1], [0.135, 0.13, 0.17], 0.015, [0, 0, 0], true),
  ellipsoid('chest', [0, 1.13, 0.02], [0.5, 0.11, 0.5], 0.01, [0, 0, 0], true),
];
/** Wolf pelt over the shoulders, thickest on the right where there is no plate. */
const mantle: Shape[] = [
  capsule('chest', [-0.36, 1.6, 0.0], [0.3, 1.625, -0.02], 0.105, 0.085, 0.05),
  ellipsoid('chest', [0, 1.6, -0.12], [0.27, 0.12, 0.09], 0.06),
  ellipsoid('chest', [-0.24, 1.59, 0.09], [0.1, 0.07, 0.085], 0.05),
];
const [field, headField, jawField, plateField, mantleField] = [fieldOf(body), fieldOf(head), fieldOf(jaw), fieldOf(plate), fieldOf(mantle)];
const charts: Chart[] = [
  ...sculpt(body, { piece: 'body', cell: 0.022, tris: 1000, soft: 0.05 }),
  ...sculpt(head, { piece: 'face', cell: 0.0094, tris: 640, soft: 0.02, density: 1.8 }),
  ...sculpt(jaw, { piece: 'face', cell: 0.0115, tris: 160, soft: 0.02, density: 1.5 }),
  ...faceEyes(H, 0.05),
  ...sculpt(plate, { piece: 'plate', cell: 0.0185, tris: 310, soft: 0.03, density: 1.2 }),
  ...sculpt(mantle, { piece: 'fur', cell: 0.024, tris: 170, soft: 0.05 }),
  ...tufts({
    field: mantleField, shapes: mantle, count: 140, seed: 5, soft: 0.05, swatch: 'fur1',
    from: (k) => { const a = k() * 6.28; const x = -0.4 + k() * 0.72; return { from: [x * 1.15, 1.6 + Math.cos(a) * 0.5, Math.sin(a) * 0.5 - 0.02], to: [x, 1.6, -0.02] }; },
    hair: (p, n, k) => ({ dir: add([p[0] * 1.2, -0.55, p[2] * 1.5], mul(n, 0.55)), length: 0.08 + k() * 0.05, width: 0.026 }),
  }),
];
const r = rng(17);
for (const [s, m] of SIDES) {
  charts.push(...hand(s, m, b.wrist, { size: 0.25, thick: 0.0235, curl: s === 'R' ? 0.95 : 0.5, claw: 0.012, tris: 170, dir: [0.02, -0.95, 0.3] }));
  // ears
  charts.push(...sculpt([
    capsule('head', m(P(0.27, 0.02, -0.02)), m(P(0.4, 0.09, -0.08)), 0.05 * H.size * 1.6, 0.05 * H.size, 0.02),
    capsule('head', m(P(0.4, 0.09, -0.08)), m(P(0.56, 0.2, -0.15)), 0.05 * H.size, 0.012 * H.size, 0.02),
    ellipsoid('head', m(P(0.4, 0.085, -0.02)), [0.045, 0.017, 0.016], 0.006, tilt(m, [0, 0.6, 0.45]), true),
  ], { piece: 'face', cell: 0.0095, tris: 56, soft: 0.02 }));
  // tusks, the right one snapped off
  const tip: V3 = s === 'L' ? [0.13, -0.075, 0.355] : [0.108, -0.185, 0.335];
  charts.push(tube([[0, 1], [0.35, 0.95], [0.7, 0.7], [1, s === 'L' ? 0.08 : 0.62], [1.01, 0.02]].map(([t, w]) => ({ at: m(add(mix3(P(0.092, -0.28, 0.29), P(...(tip as [number, number, number])), t), [0.006 * Math.sin(t * 3), 0, 0.006 * Math.sin(t * 3)])), r: 0.0145 * w, skin: [['jaw', 1]] as const })), 6, { piece: 'tusk', density: 1.2 }));
  // bracers
  const F = [[`forearm${s}`, 1]] as const;
  charts.push(tube([[0.24, 0.098], [0.27, 0.108], [0.45, 0.103], [0.88, 0.079], [0.97, 0.088], [0.98, 0.07]].map(([t, w]) => ({ at: m(mix3(b.elbow, b.wrist, t)), r: w, skin: F })), 10, { piece: s === 'R' ? 'iron' : 'plate2' }));
  // greaves and knee caps
  const G = [[`shin${s}`, 1]] as const;
  charts.push(tube([[0.12, 0.118], [0.15, 0.13], [0.4, 0.122], [0.85, 0.095], [1.0, 0.1]].map(([t, w]) => ({ at: m(mix3(b.knee, b.ankle, t)), r: w, skin: G })), 10, { piece: 'plate2' }));
  charts.push(...sculpt([ellipsoid(`shin${s}`, m(add(b.knee, [0, 0.0, 0.05])), [0.095, 0.115, 0.085], 0.02), ellipsoid(`shin${s}`, m(add(b.knee, [0, 0, -0.06])), [0.2, 0.2, 0.09], 0.008, [0, 0, 0], true)], { piece: 'iron', cell: 0.018, tris: 46, soft: 0.02 }));
  // armoured boots
  const c = b.ankle;
  charts.push(...sculpt([
    capsule(`foot${s}`, m([c[0], 0.17, c[2]]), m([c[0], 0.07, c[2] - 0.01]), 0.092, 0.085, 0.03),
    capsule(`foot${s}`, m([c[0], 0.07, c[2]]), m([c[0] + 0.035, 0.055, c[2] + 0.2]), 0.082, 0.075, 0.03),
    ellipsoid(`foot${s}`, m([c[0], -0.09, c[2]]), [0.5, 0.09, 0.5], 0.004, [0, 0, 0], true),
    // toe cap ridge
    ellipsoid(`foot${s}`, m([c[0] + 0.035, 0.06, c[2] + 0.2]), [0.083, 0.07, 0.075], 0.008),
  ], { piece: 'boot', cell: 0.017, tris: 130, soft: 0.02 }));
}
// lames over the left shoulder
for (let i = 0; i < 3; i++) charts.push(...sculpt([
  ellipsoid('armL', [0.36 + i * 0.045, 1.615 - i * 0.075, 0.0], [0.155 - i * 0.012, 0.085, 0.16 - i * 0.008], 0.01, [0, 0, -0.5]),
  ellipsoid('armL', [0.33 + i * 0.045, 1.54 - i * 0.075, 0.0], [0.15, 0.085, 0.145], 0.006, [0, 0, -0.5], true),
], { piece: 'iron', cell: 0.021, tris: 58, soft: 0.02 }));
for (const [x, z] of [[0.4, 0.09], [0.4, -0.09], [0.45, 0]]) charts.push(spike([x, 1.67 - (x - 0.4) * 0.5, z], [x + 0.05, 1.75 - (x - 0.4) * 0.6, z * 1.2], 0.02, [['armL', 1]], 'steel', { sides: 5 }));
// topknot
const K = [['head', 1]] as const;
charts.push(tube([[0.44, 0.045], [0.5, 0.06], [0.53, 0.05], [0.55, 0.05]].map(([y, w]) => ({ at: P(0, y, -0.12 - (y - 0.44) * 0.5), r: w * 0.55, skin: K })), 7, { piece: 'leather' }));
for (let i = 0; i < 15; i++) { const a = r() * 6.28; charts.push(spike(P(Math.sin(a) * 0.05, 0.54, -0.17 + Math.cos(a) * 0.05), P(Math.sin(a) * 0.28, 0.66 + r() * 0.18, -0.3 + Math.cos(a) * 0.24), 0.017, K, 'hair', { sides: 4, steps: 2, flat: 0.6, tint: r(), bend: [0, 0.03, 0] })); }
charts.push(...tufts({
  field: jawField, shapes: jaw, count: 42, seed: 6, soft: 0.02, swatch: 'hair',
  from: (k) => { const a = (k() - 0.5) * 2.7; return { from: P(Math.sin(a) * 0.7, -0.75, 0.1 + Math.cos(a) * 0.6), to: P(Math.sin(a) * 0.12, -0.36, 0.12) }; },
  hair: (_, n, k) => ({ dir: add([0, -1, 0.05], mul(n, 0.3)), length: 0.04 + k() * 0.035, width: 0.015 }),
}));
// belts, skirt of hide strips, trophy skull
const W = [['hips', 1]] as const;
charts.push(...skirt({ piece: 'cloth', top: { y: 1.06, z: 0.005, rx: 0.232, rz: 0.185 }, bottom: { y: 0.66, z: 0.0, rx: 0.285, rz: 0.235 }, jag: 0.09, cols: 20, rows: 3, follow: 0.6, longer: (a) => 0.09 * Math.max(0, Math.cos(a)) ** 2 }));
charts.push(...skirt({ piece: 'hide', top: { y: 1.075, z: 0.005, rx: 0.242, rz: 0.195 }, bottom: { y: 0.86, z: 0.0, rx: 0.29, rz: 0.24 }, jag: 0.06, cols: 16, rows: 2, follow: 0.35, seed: 9 }));
for (const [y, rx, w] of [[1.07, 0.246, 0.034], [1.135, 0.235, 0.022]]) charts.push(loft('leather', Array.from({ length: 15 }, (_, i) => { const a = (i / 14) * Math.PI * 2; return { at: [Math.sin(a) * rx, y - 0.012 * Math.cos(a), 0.008 + Math.cos(a) * (rx - 0.045)] as V3, w, h: 0.012, skin: W }; }), [0, 1, 0], { density: 0.8 }));
charts.push(loft('iron', [-0.045, 0.045].map((x) => ({ at: [x, 1.06, 0.215] as V3, w: 0.045, h: 0.012, skin: W })), [0, 1, 0]));
const TS: HeadFrame = { at: [-0.13, 0.95, 0.275], size: 0.165 };
const trophy = skullShapes(TS, 0, { neckless: true });
charts.push(...sculpt([...trophy.head, ...trophy.jaw].map((x) => ({ ...x, bone: 'hips' })), { piece: 'skull', cell: 0.0072, tris: 270, soft: 0.02, density: 1.2 }));
// strap across the chest
charts.push(loft('leather', [[-0.2, 1.68, 0.09], [-0.17, 1.58, 0.2], [-0.13, 1.46, 0.258], [-0.13, 1.34, 0.24]].map((at) => ({ at: at as unknown as V3, w: 0.026, h: 0.01, skin: [['chest', 1]] as const })), norm([1, 0.2, 0]), { density: 0.8 }));
charts.push(sweep(Array.from({ length: 9 }, (_, i): V3 => { const a = (i / 8) * 6.28; return [-0.385 + Math.sin(a) * 0.125, 1.33, Math.cos(a) * 0.125 - 0.01]; }), 0.013, 0.013, 'armR', 'leather', 4));
// axe
const grip = mirror(add(b.wrist, [-0.022, -0.125, 0.05]));
const dir = norm([0.12, -0.42, 0.9]);
const A = [['handR', 1]] as const;
const at = (d: number): V3 => add(grip, mul(dir, d));
charts.push(tube([[-0.44, 0.012], [-0.43, 0.032], [-0.38, 0.032], [-0.37, 0.023], [0.62, 0.023], [0.63, 0.034], [0.75, 0.034], [0.76, 0.01]].map(([d, w]) => ({ at: at(d), r: w, skin: A })), 7, { piece: 'wood' }));
for (const [d, l] of [[-0.05, 0.13], [0.3, 0.09]]) charts.push(tube([-l, l].map((k) => ({ at: at(d + k), r: 0.028, skin: A })), 7, { piece: 'leather' }));
const side = norm(cross(dir, [0, 1, 0]));
const down = norm(mul(cross(side, dir), -1));
const blade = (len: number, top: number, back: number, hook: number): Chart => loft('blade', [[0.0, 0.05, 0.028], [0.35, top * 0.42, 0.02], [0.7, top * 0.75, 0.012], [0.9, top, 0.006], [1.06, top * 0.62, 0.002]].map(([t, w, h]) => ({
  at: add(add(at(0.69 + hook * t * t), mul(down, back + len * t)), [0, 0, 0]), w, h, skin: A,
})), dir, { density: 1.3 });
charts.push(blade(0.25, 0.21, 0.01, -0.03));
charts.push(spike(add(at(0.69), mul(down, -0.02)), add(at(0.67), mul(down, -0.17)), 0.032, A, 'steel', { sides: 4, flat: 0.55 }));

const slash = (p: V3, a: readonly [number, number], c: readonly [number, number], w: number): number => {
  const [ux, uy] = [c[0] - a[0], c[1] - a[1]];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * ux + (p[1] - a[1]) * uy) / (ux * ux + uy * uy)));
  const ragged = w * (0.6 + 0.8 * fbm(p[0] * 50, p[1] * 50, p[2] * 50, 2));
  return smooth(ragged, ragged * 0.6, Math.hypot(p[0] - a[0] - ux * t, p[1] - a[1] - uy * t));
};
const RED: V3 = [0.5, 0.07, 0.05];
const steel = (p: V3, dark: number, rust: number): Texel => {
  const t = ironTexel(p, rust);
  const f = fbm(p[0] * 16, p[1] * 16, p[2] * 16, 4);
  return { ...t, c: mul(t.c, (0.65 + 0.7 * f) * dark) };
};

/** Bronze worked over dark steel where `k` is 1. */
const bronzed = (p: V3, t: Texel, k: number): Texel => {
  const f = fbm(p[0] * 28, p[1] * 28, p[2] * 28, 3);
  return { ...t, c: mix3(t.c, mul([0.72, 0.5, 0.22], 0.55 + f * 0.8), k), rough: (t.rough ?? 0.5) * (1 - k * 0.3), metal: 0.6 };
};

export const orcChieftain: CreatureSource = {
  id: 'orc_chieftain',
  height: 2.1,
  far: ['skin'],
  bones: bipedBones(b),
  charts,
  occluders: [field, headField, jawField, plateField],
  aoReach: 0.16,
  paint: ({ piece, p, uv }) => {
    if (piece === 'plate') {
      // bronze rim along the lower edge and the collar
      const t = bronzed(p, steel(p, 0.7, 0.2), Math.max(smooth(1.275, 1.262, p[1]), smooth(1.545, 1.56, p[1])));
      if (p[2] < 0.05) return t;
      // old clan mark: ring with three teeth, crossed out in red
      const [x, y] = [p[0], p[1] - 1.42];
      const mark = Math.max(smooth(0.012, 0.006, Math.abs(Math.hypot(x, y) - 0.075)), smooth(0.011, 0.005, Math.abs(Math.abs(x) - 0.03)) * smooth(0.05, 0.04, Math.abs(y)));
      const cross_ = Math.max(slash(p, [-0.13, 1.53], [0.13, 1.31], 0.022), slash(p, [0.13, 1.53], [-0.12, 1.3], 0.022));
      return { ...t, c: mix3(mix3(t.c, [0.07, 0.065, 0.06], mark * 0.7), RED, cross_ * 0.9), rough: t.rough + cross_ * 0.2 };
    }
    if (piece === 'iron') {
      // each shoulder lame has a bronze lip on its lower edge
      const lip = p[0] > 0.3 && p[1] > 1.3 ? smooth(0.62, 0.8, fbm(p[0] * 14, p[1] * 14, p[2] * 14, 2) + 0.35 * smooth(0.02, 0.055, Math.abs(p[2]) - 0.06)) : 0.75;
      return bronzed(p, steel(p, 0.7, 0.25), lip);
    }
    if (piece === 'plate2' || piece === 'boot') {
      const t = steel(p, 0.62, 0.55);
      const strap = piece === 'plate2' && Math.sin(p[1] * 62) > 0.8 ? 1 : 0;
      return strap ? leatherTexel(p, [0.24, 0.15, 0.09]) : t;
    }
    if (piece === 'blade') {
      const t = steel(p, 1.1, 0.25);
      const edge = smooth(0.8, 0.95, uv[0]);
      return { ...t, c: mix3(t.c, [0.72, 0.72, 0.72], edge * 0.4) };
    }
    if (piece === 'wood') return woodTexel(p, dir, [0.38, 0.26, 0.16], [0.19, 0.12, 0.07]);
    if (piece === 'leather') return leatherTexel(p, [0.27, 0.165, 0.1]);
    if (piece === 'cloth') return clothTexel(p, [0.52, 0.1, 0.07], [0.25, 0.06, 0.05], uv);
    if (piece === 'hide') { const g = fbm(p[0] * 30, p[1] * 6, p[2] * 30, 3); return { c: mix3([0.17, 0.115, 0.075], [0.42, 0.3, 0.2], g), rough: 0.95, h: g * 0.01 }; }
    if (piece === 'skull') return { c: mul([0.77, 0.69, 0.52], 0.55 + 0.65 * fbm(p[0] * 45, p[1] * 45, p[2] * 45, 3)), rough: 0.75 };
    if (piece === 'fur') { const g = fbm(p[0] * 45, p[1] * 14, p[2] * 45, 3); return { c: mix3([0.2, 0.17, 0.14], [0.5, 0.44, 0.37], g), rough: 0.96, h: g * 0.01 }; }
    if (piece === 'tusk') return { c: mul([0.82, 0.74, 0.56], 0.7 + 0.45 * fbm(p[0] * 90, p[1] * 40, p[2] * 90, 2)), rough: 0.4 };
    const belly = p[1] < 1.3 && p[1] > 1.02 ? smooth(0.17, 0.09, Math.abs(p[0])) * smooth(0.08, 0.13, p[2]) : 0;
    const t = skinTexel(p, mix3([0.3, 0.42, 0.17], [0.62, 0.6, 0.42], belly), mix3([0.2, 0.29, 0.12], [0.5, 0.48, 0.32], belly), 0.8);
    if (piece !== 'face') {
      // paint on the bare right arm
      const s = p[0] < 0 && p[1] > 1.2 ? Math.max(slash([p[2], p[1], 0], [-0.08, 1.43], [0.12, 1.5], 0.017), slash([p[2], p[1], 0], [-0.08, 1.375], [0.12, 1.44], 0.017)) : 0;
      return { ...t, c: mix3(t.c, RED, s * 0.85) };
    }
    const f = faceTint(H, p, t, [0.3, 0.2, 0.13], [0.12, 0.12, 0.08]);
    const [x, y, z] = [(p[0] - H.at[0]) / H.size, (p[1] - H.at[1]) / H.size, (p[2] - H.at[2]) / H.size];
    const front = smooth(0.0, 0.1, z);
    const stripes = Math.max(slash([x, y, 0], [-0.19, 0.36], [-0.09, 0.1], 0.03), slash([x, y, 0], [0.2, -0.04], [0.26, -0.24], 0.028), slash([x, y, 0], [-0.2, -0.05], [-0.25, -0.22], 0.028), slash([x, y, 0], [0.03, 0.42], [0.05, 0.24], 0.026)) * front;
    const scar = slash([x, y, 0], [0.16, 0.24], [0.085, -0.16], 0.014) * front;
    const scalp = smooth(0.26, 0.31, y) * smooth(0.1, 0.0, z) * smooth(0.2, 0.13, Math.abs(x));
    return { ...f, c: mix3(mix3(mix3(f.c, [0.1, 0.09, 0.06], scalp * 0.7), RED, stripes * 0.85), [0.55, 0.42, 0.31], scar * 0.9) };
  },
  swatches: {
    claw: hornSwatch([0.24, 0.21, 0.14], [0.13, 0.11, 0.08]),
    steel: (u, v) => ({ c: mul(mix3([0.2, 0.19, 0.18], [0.5, 0.49, 0.47], v), 0.8 + u * 0.3), rough: 0.45, metal: 0.6 }),
    fur1: (u, v) => ({ c: mul(mix3([0.23, 0.19, 0.155], [0.62, 0.55, 0.46], v), 0.65 + u * 0.5), rough: 0.96 }),
    hair: (u, v) => ({ c: mul(mix3([0.06, 0.05, 0.045], [0.17, 0.145, 0.12], v), 0.75 + u * 0.5), rough: 0.85 }),
    eye: eyeSwatch([0.02, 0.01, 0], [0.85, 0.6, 0.12], [0.62, 0.52, 0.4], 0.12, 0.34),
  },
};
