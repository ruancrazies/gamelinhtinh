/** Ogre lưu vong: huge belly, warty grey-green hide, broken shackle on his left wrist, stone-studded club. */
import type { CreatureSource } from '../lib/creature/bake.ts';
import { faceEyes, faceShapes, faceTint, sweep } from '../lib/creature/face.ts';
import { armShapes, bipedBones, both, eyeSwatch, foot, hand, headPoint, hornSwatch, ironTexel, legShapes, onSurface, rock, SIDES, skinTexel, skirt, tufts, woodTexel, type Biped, type HeadFrame, tilt } from '../lib/creature/kit.ts';
import { add, ball, capsule, cross, ellipsoid, fbm, fieldOf, gradient, mirror, mix3, mul, norm, rng, sculpt, skinFrom, smooth, spike, tube, type Chart, type Shape, type V3 } from '../lib/creature/sculpt.ts';

const b: Biped = {
  hips: [0, 1.2, 0], spine: [0, 1.36, 0], chest: [0, 1.66, 0], neck: [0, 2.0, 0.08], head: [0, 2.17, 0.17], jaw: [0, 2.27, 0.2],
  shoulder: [0.5, 1.9, 0], elbow: [0.66, 1.45, -0.05], wrist: [0.71, 1.07, 0.12],
  hip: [0.23, 1.12, 0], knee: [0.3, 0.65, 0.08], ankle: [0.31, 0.16, -0.03],
};
const H: HeadFrame = { at: [0, 2.355, 0.27], size: 0.455 };
const limbs = { arm: [0.185, 0.125, 0.092, 0.182, 0.152], leg: [0.235, 0.155, 0.105, 0.225, 0.155], k: 0.09 } as const;
const { head, jaw } = faceShapes(H, { brow: 1.7, jaw: 1.35, nose: 1.45, snub: true, cheeks: 1.25 });
const body: Shape[] = [
  ellipsoid('hips', [0, 1.22, 0], [0.37, 0.21, 0.3], 0.1),
  ellipsoid('spine', [0, 1.47, 0.095], [0.45, 0.32, 0.4], 0.1),
  ellipsoid('chest', [0, 1.8, 0], [0.45, 0.27, 0.285], 0.12),
  ellipsoid('chest', [0, 1.93, -0.09], [0.36, 0.2, 0.22], 0.1),
  ...both((s, m) => [
    ellipsoid('chest', m([0.2, 1.81, 0.25]), [0.215, 0.125, 0.1], 0.06, tilt(m, [0.1, 0.25, 0.12])),
    capsule('chest', m([0.08, 2.05, 0.02]), m([0.44, 1.96, -0.02]), 0.14, 0.15, 0.1),
    ellipsoid(`arm${s}`, m([0.52, 1.88, 0]), [0.2, 0.21, 0.195], 0.09),
  ]),
  capsule('neck', [0, 1.98, 0.02], [0, 2.23, 0.2], 0.185, 0.155, 0.1),
  ellipsoid('spine', [0, 1.4, 0.5], [0.022, 0.026, 0.04], 0.03, [0, 0, 0], true),
  ...armShapes(b, limbs),
  ...legShapes(b, limbs),
];
const [field, headField, jawField] = [fieldOf(body), fieldOf(head), fieldOf(jaw)];
const charts: Chart[] = [
  ...sculpt(body, { piece: 'body', cell: 0.034, tris: 1650, soft: 0.08 }),
  ...sculpt(head, { piece: 'face', cell: 0.0135, tris: 640, soft: 0.03, density: 1.7 }),
  ...sculpt(jaw, { piece: 'face', cell: 0.016, tris: 160, soft: 0.03, density: 1.4 }),
  ...faceEyes(H, 0.05),
];
const r = rng(33);
// warts on shoulders, arms and back
for (let i = 0; i < 26; i++) {
  const a = r() * 6.28;
  const y = 1.35 + r() * 0.75;
  const c: V3 = i % 2 ? [Math.sign(Math.sin(a)) * 0.56, y, 0] : [0, y, 0];
  const p = onSurface(field, add(c, [Math.sin(a) * 1.2, 0.1, Math.cos(a) * 1.2]), c);
  const n = gradient(field, p);
  if (n[2] > 0.75 && Math.abs(p[0]) < 0.35) continue;
  charts.push(ball(add(p, mul(n, -0.006)), 0.016 + r() * 0.018, n, skinFrom(body, p, 0.08), 'wart', { seg: 5, rings: 3 }));
}
for (const [s, m] of SIDES) {
  charts.push(...hand(s, m, b.wrist, { size: 0.41, thick: 0.034, curl: s === 'R' ? 0.95 : 0.45, claw: 0.022, tris: 220, dir: [0.03, -0.95, 0.3] }));
  charts.push(...foot(s, m, b.ankle, { length: 0.46, width: 0.25, toes: 5, thick: 0.075, ankle: 0.105, claw: 0.025, out: 0.3, tris: 230 }));
  charts.push(spike(m(headPoint(H, [0.095, -0.265, 0.295])), m(headPoint(H, [0.125, -0.09, 0.375])), 0.025, [['jaw', 1]], 'tusk', { sides: 6, steps: 3, bend: m([0.012, 0, 0.02]) }));
  for (const x of [0.03, 0.062]) charts.push(spike(m(headPoint(H, [x, -0.265, 0.33])), m(headPoint(H, [x, -0.222, 0.335])), 0.0085, [['jaw', 1]], 'tusk', { sides: 4 }));
  charts.push(...sculpt([
    capsule('head', m(headPoint(H, [0.27, 0, 0])), m(headPoint(H, [0.42, 0.06, -0.08])), 0.038, 0.026, 0.02),
    capsule('head', m(headPoint(H, [0.42, 0.06, -0.08])), m(headPoint(H, [0.56, 0.15, -0.16])), 0.025, 0.007, 0.02),
    ellipsoid('head', m(headPoint(H, [0.4, 0.05, -0.01])), [0.062, 0.022, 0.024], 0.01, tilt(m, [0, 0.6, 0.4]), true),
  ], { piece: 'face', cell: 0.013, tris: 64, soft: 0.02 }));
}
// matted hair down to the shoulders, beard
charts.push(...tufts({
  field: headField, shapes: head, count: 62, seed: 5, soft: 0.03, swatch: 'hair',
  from: (k) => {
    const a = k() * Math.PI * 2;
    const y = k();
    return { from: add(H.at, [Math.sin(a) * 0.6 * (1 - y * 0.75), 0.02 + y * 0.6, Math.cos(a) * 0.6 * (1 - y * 0.75)]), to: add(H.at, [0, 0.05, -0.02]) };
  },
  hair: (p, n, k) => {
    const [y, z] = [(p[1] - H.at[1]) / H.size, (p[2] - H.at[2]) / H.size];
    if (y < (z > 0.1 ? 0.31 : z > 0.0 ? 0.12 : -0.1)) return null;
    return { dir: add([p[0] * 1.6, -0.6 - Math.max(0, 0.35 - y) * 4, -0.6], mul(n, 0.25)), length: 0.13 + k() * 0.1, width: 0.045 };
  },
}));
for (const [, m] of SIDES) for (let i = 0; i < 6; i++) charts.push(spike(m([0.1 - i * 0.012, 2.45, 0.25 - i * 0.035]), m([0.175 + r() * 0.04 - i * 0.018, 2.0 + r() * 0.1, 0.19 - i * 0.05]), 0.05, [['head', 1]], 'hair', { sides: 4, steps: 3, flat: 0.5, tint: r(), bend: m([0.05, 0, 0]) }));
charts.push(...tufts({
  field: jawField, shapes: jaw, count: 34, seed: 6, soft: 0.03, swatch: 'hair',
  from: (k) => { const a = (k() - 0.5) * 2.7; return { from: headPoint(H, [Math.sin(a) * 0.7, -0.75, 0.1 + Math.cos(a) * 0.6]), to: headPoint(H, [Math.sin(a) * 0.12, -0.36, 0.12]) }; },
  hair: (_, n, k) => ({ dir: add([0, -1, 0.05], mul(n, 0.35)), length: 0.07 + k() * 0.06, width: 0.02 }),
}));
// club: grip behind, knotted head in front, bound stones
const grip = mirror(add(b.wrist, [-0.035, -0.2, 0.075]));
const dir = norm([0.12, -0.5, 0.86]);
const P = [['handR', 1]] as const;
const at = (d: number): V3 => add(grip, mul(dir, d));
charts.push(tube([[-0.36, 0.05], [-0.3, 0.043], [0.1, 0.05], [0.45, 0.085], [0.62, 0.12], [0.85, 0.135], [0.93, 0.115]].map(([d, w], i) => ({ at: add(at(d), [0.008 * Math.sin(i * 2), 0.01 * Math.cos(i * 3), 0]), r: w, skin: P })), 10, { piece: 'wood' }));
for (const d of [0.5, 0.71]) charts.push(tube([-0.02, 0.02].map((k) => ({ at: at(d + k), r: d > 0.6 ? 0.138 : 0.103, skin: P })), 10, { piece: 'rope', density: 0.8 }));
const u = norm(cross([0, 1, 0], dir));
const v = cross(dir, u);
for (let i = 0; i < 11; i++) {
  const a = i * 2.4;
  const d = 0.55 + (i / 10) * 0.33;
  const o = add(mul(u, Math.cos(a)), mul(v, Math.sin(a)));
  const w = 0.1 + (d - 0.5) * 0.1;
  charts.push(spike(add(at(d), mul(o, w * 0.85)), add(at(d + 0.02), mul(o, w + 0.085)), 0.034, P, 'stone', { sides: 5, tint: r() }));
}
charts.push(rock('handR', add(at(0.92), mul(dir, 0.0)), dir, [0.055, 0.05, 0.05], 4));
// shackle and broken chain
const L = [['forearmL', 1]] as const;
const cuff = mix3(b.elbow, b.wrist, 0.86);
const arm = norm(add(b.wrist, mul(b.elbow, -1)));
charts.push(tube([[-0.06, 0.118], [-0.055, 0.13], [0.055, 0.125], [0.06, 0.112]].map(([d, w]) => ({ at: add(cuff, mul(arm, d)), r: w, skin: L })), 11, { piece: 'iron' }));
for (let i = 0; i < 5; i++) {
  const c = add(cuff, [0.135 + (i ? 0.012 : 0), -0.035 - i * 0.07, 0.03]);
  charts.push(sweep(Array.from({ length: 7 }, (_, k): V3 => { const a = (k / 6) * Math.PI * 2; const [x, y] = [Math.sin(a) * 0.026, Math.cos(a) * 0.046]; return add(c, i % 2 ? [x, y, 0] : [0, y, x]); }), 0.0115, 0.0115, 'forearmL', 'iron', 3));
}
// layered hides and a rope belt
charts.push(...skirt({ piece: 'pelt', top: { y: 1.3, z: 0.03, rx: 0.4, rz: 0.385 }, bottom: { y: 0.84, z: 0.02, rx: 0.45, rz: 0.4 }, jag: 0.12, cols: 22, rows: 3, follow: 0.6, longer: (a) => 0.12 * Math.max(0, Math.cos(a)) }));
charts.push(...skirt({ piece: 'hide', top: { y: 1.325, z: 0.035, rx: 0.415, rz: 0.405 }, bottom: { y: 1.06, z: 0.03, rx: 0.475, rz: 0.45 }, jag: 0.09, cols: 18, rows: 2, follow: 0.35, seed: 9 }));
charts.push(sweep(Array.from({ length: 15 }, (_, i): V3 => { const a = (i / 14) * Math.PI * 2; return [Math.sin(a) * 0.428, 1.285 - 0.03 * Math.cos(a), 0.035 + Math.cos(a) * 0.418]; }), 0.024, 0.024, 'hips', 'rope', 4));

export const lesserOgre: CreatureSource = {
  id: 'lesser_ogre',
  height: 2.6,
  far: ['skin'],
  bones: bipedBones(b),
  charts,
  occluders: [field, headField, jawField],
  aoReach: 0.24,
  paint: ({ piece, p, n }) => {
    if (piece === 'wood') return woodTexel(p, dir, [0.5, 0.36, 0.23], [0.24, 0.15, 0.09]);
    if (piece === 'rope') return { c: mul([0.46, 0.35, 0.22], 0.55 + 0.5 * Math.abs(Math.sin((p[0] + p[1] + p[2]) * 95))), rough: 0.92 };
    if (piece === 'iron') return ironTexel(p, 0.45);
    if (piece === 'rock') return { c: mul([0.45, 0.44, 0.43], 0.6 + 0.6 * fbm(p[0] * 20, p[1] * 20, p[2] * 20, 3)), rough: 0.9 };
    if (piece === 'pelt' || piece === 'hide') {
      const g = fbm(p[0] * 26, p[1] * 5, p[2] * 26, 3);
      const base: [V3, V3] = piece === 'pelt' ? [[0.19, 0.125, 0.08], [0.47, 0.34, 0.22]] : [[0.28, 0.23, 0.17], [0.56, 0.48, 0.37]];
      return { c: mix3(base[0], base[1], g), rough: 0.95, h: g * 0.012 };
    }
    const f = fbm(p[0] * 5, p[1] * 5, p[2] * 5, 4);
    const t = skinTexel(p, mix3([0.5, 0.485, 0.385], [0.4, 0.4, 0.3], f), [0.36, 0.31, 0.24], 0.6);
    const pimple = smooth(0.66, 0.78, fbm(p[0] * 34, p[1] * 34, p[2] * 34, 2));
    const belly = smooth(0.4, 0.9, n[2]) * smooth(0.4, 0.25, Math.abs(p[0])) * smooth(1.25, 1.4, p[1]) * smooth(1.8, 1.6, p[1]);
    const sore = smooth(0.6, 0.72, fbm(p[0] * 7 + 9, p[1] * 7, p[2] * 7, 3));
    let c = mix3(mix3(t.c, [0.6, 0.56, 0.44], belly * 0.5), [0.5, 0.27, 0.21], sore * 0.4);
    if (piece === 'hand' || piece === 'foot') c = mul(c, 0.85);
    const out = { ...t, c: mul(c, 1 - pimple * 0.25), h: (t.h ?? 0) + pimple * 0.006 };
    if (piece !== 'face') return out;
    const [y, z] = [(p[1] - H.at[1]) / H.size, (p[2] - H.at[2]) / H.size];
    const s = faceTint(H, p, out, [0.33, 0.2, 0.16], [0.16, 0.13, 0.1]);
    return { ...s, c: mix3(s.c, [0.12, 0.095, 0.075], smooth(0, 0.05, y - (z > 0.1 ? 0.31 : z > 0 ? 0.12 : -0.1))) };
  },
  swatches: {
    wart: (u) => ({ c: mul([0.44, 0.38, 0.29], 0.8 + u * 0.4), rough: 0.6 }),
    claw: hornSwatch([0.3, 0.26, 0.2], [0.18, 0.15, 0.12]),
    tusk: hornSwatch([0.5, 0.4, 0.25], [0.86, 0.79, 0.62]),
    stone: (u, v) => ({ c: mul(mix3([0.33, 0.32, 0.31], [0.6, 0.59, 0.57], v), 0.75 + u * 0.4), rough: 0.88 }),
    hair: (u, v) => ({ c: mul(mix3([0.07, 0.055, 0.045], [0.2, 0.155, 0.115], v), 0.75 + u * 0.55), rough: 0.88 }),
    eye: eyeSwatch([0.02, 0.015, 0.01], [0.72, 0.46, 0.12], [0.66, 0.55, 0.42], 0.12, 0.33),
  },
};
