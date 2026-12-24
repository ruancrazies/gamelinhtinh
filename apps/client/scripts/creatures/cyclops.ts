/** Cự nhân một mắt: calloused giant in hides and straps, animal skulls on his chest, a boulder for whoever keeps away. Sculpted half size. */
import type { CreatureSource } from '../lib/creature/bake.ts';
import { faceShapes, faceTint, sweep } from '../lib/creature/face.ts';
import { armShapes, bipedBones, both, eyeSwatch, foot, hand, headPoint, hornSwatch, leatherTexel, legShapes, loft, onSurface, rock, SIDES, skinTexel, skirt, tufts, type Biped, type HeadFrame, tilt } from '../lib/creature/kit.ts';
import { scaled } from '../lib/creature/quad.ts';
import { add, ball, capsule, ellipsoid, fbm, fieldOf, gradient, mix3, mul, norm, rng, sculpt, skinFrom, smooth, spike, tube, type Chart, type Shape, type V3 } from '../lib/creature/sculpt.ts';

const b: Biped = {
  hips: [0, 1.02, 0], spine: [0, 1.17, 0], chest: [0, 1.4, 0], neck: [0, 1.7, 0.09], head: [0, 1.82, 0.18], jaw: [0, 1.885, 0.21],
  shoulder: [0.42, 1.62, 0], elbow: [0.58, 1.2, -0.05], wrist: [0.62, 0.84, 0.1],
  hip: [0.19, 0.97, 0], knee: [0.26, 0.55, 0.07], ankle: [0.27, 0.135, -0.03],
};
const H: HeadFrame = { at: [0, 1.955, 0.265], size: 0.385 };
const P = (x: number, y: number, z: number): V3 => headPoint(H, [x, y, z]);
const R = (x: number, y: number, z: number): V3 => mul([x, y, z], H.size);
const limbs = { arm: [0.165, 0.115, 0.085, 0.165, 0.145], leg: [0.19, 0.13, 0.09, 0.185, 0.135], k: 0.07 } as const;
const { head, jaw } = faceShapes(H, { brow: 1.2, jaw: 1.4, nose: 1.5, snub: true, cheeks: 1.3 });
head.push(
  // the two sockets close up; one large one opens above the nose
  ...both((_, m) => [ellipsoid('head', m(P(0.13, 0.03, 0.2)), R(0.085, 0.085, 0.085), 0.05 * H.size)]),
  ellipsoid('head', P(0, 0.13, 0.22), R(0.17, 0.12, 0.12), 0.06 * H.size),
  ellipsoid('head', P(0, 0.115, 0.365), R(0.108, 0.072, 0.1), 0.025 * H.size, [0, 0, 0], true),
  ...both((_, m) => [
    capsule('head', m(P(0, 0.205, 0.325)), m(P(0.17, 0.14, 0.25)), 0.042 * H.size, 0.036 * H.size, 0.02 * H.size),
    capsule('head', m(P(0, 0.045, 0.33)), m(P(0.12, 0.085, 0.275)), 0.024 * H.size, 0.02 * H.size, 0.015 * H.size),
  ]),
);
const body: Shape[] = [
  ellipsoid('hips', [0, 1.03, 0], [0.265, 0.17, 0.2], 0.08),
  ellipsoid('spine', [0, 1.21, 0.02], [0.27, 0.2, 0.215], 0.08),
  ellipsoid('chest', [0, 1.5, 0], [0.39, 0.25, 0.235], 0.1),
  ellipsoid('chest', [0, 1.62, -0.09], [0.32, 0.18, 0.19], 0.09),
  ...both((s, m) => [
    ellipsoid('chest', m([0.17, 1.52, 0.185]), [0.185, 0.115, 0.09], 0.035, tilt(m, [-0.1, 0.25, 0.12])),
    capsule('chest', m([0.08, 1.75, 0.0]), m([0.36, 1.69, -0.02]), 0.13, 0.13, 0.08),
    ellipsoid(`arm${s}`, m([0.44, 1.61, 0]), [0.18, 0.185, 0.175], 0.06),
    ...[1.16, 1.27].map((y) => ellipsoid('spine', m([0.075, y, 0.205]), [0.07, 0.055, 0.045], 0.02)),
    ellipsoid(`shin${s}`, m(add(b.knee, [0, 0, 0.065])), [0.09, 0.09, 0.07], 0.04),
  ]),
  capsule('neck', [0, 1.68, 0.03], [0, 1.88, 0.2], 0.165, 0.13, 0.08),
  ...armShapes(b, limbs),
  ...legShapes(b, limbs),
];
const [field, headField, jawField] = [fieldOf(body), fieldOf(head), fieldOf(jaw)];
/** Without the arms, for things wound around the trunk. */
const trunk = fieldOf(body.filter((s) => !/arm|hand/.test(s.bone)));
const charts: Chart[] = [
  ...sculpt(body, { piece: 'body', cell: 0.028, tris: 1780, soft: 0.07 }),
  ...sculpt(head, { piece: 'face', cell: 0.0108, tris: 700, soft: 0.03, density: 1.6 }),
  ...sculpt(jaw, { piece: 'face', cell: 0.0135, tris: 170, soft: 0.03, density: 1.3 }),
  ball(P(0, 0.115, 0.232), 0.098 * H.size, [0, -0.03, 1], [['head', 1]], 'eye', { seg: 12, rings: 8 }),
  // broken horn
  tube([[0.31, 0.105], [0.45, 0.09], [0.57, 0.066], [0.63, 0.05], [0.62, 0.0]].map(([y, r], i) => ({ at: P(0.01, y, 0.15 + (y - 0.31) * 0.42), r: r * H.size * (i === 4 ? 0.1 : 1), skin: [['head', 1]] as const })), 8, { piece: 'horn', density: 1.2 }),
];
const r = rng(21);
// plates of callus on shoulders, forearms and shins
for (let i = 0; i < 26; i++) {
  const s = i % 2 ? 1 : -1;
  const zone = i % 3;
  const c: V3 = zone === 0 ? [s * 0.45, 1.64, 0] : zone === 1 ? mix3([s * 0.58, 1.2, -0.05], [s * 0.62, 0.84, 0.1], r()) : [s * 0.26, 0.35 + r() * 0.2, 0.03];
  const a = r() * 6.28;
  const p = onSurface(field, add(c, [s * (0.4 + r()), zone === 0 ? 0.5 + r() : 0, Math.cos(a) * 0.9]), c);
  const n = gradient(field, p);
  charts.push(ball(add(p, mul(n, -0.01)), 0.022 + r() * 0.022, n, skinFrom(body, p, 0.06), 'callus', { seg: 6, rings: 3, squash: 0.65 }));
}
for (const [s, m] of SIDES) {
  charts.push(...hand(s, m, b.wrist, { size: 0.37, thick: 0.034, curl: 0.5, claw: 0.012, tris: 230, dir: [0.02, -0.95, 0.3] }));
  charts.push(...foot(s, m, b.ankle, { length: 0.4, width: 0.215, toes: 5, thick: 0.066, ankle: 0.092, claw: 0.012, out: 0.25, tris: 220 }));
  charts.push(...sculpt([
    ellipsoid('head', m(P(0.3, 0.0, -0.02)), R(0.05, 0.085, 0.055), 0.02 * H.size, tilt(m, [0, 0.4, 0])),
    ellipsoid('head', m(P(0.325, 0.005, 0.01)), R(0.03, 0.05, 0.03), 0.01 * H.size, [0, 0, 0], true),
  ], { piece: 'face', cell: 0.012, tris: 50, soft: 0.02 }));
  // lower tusks
  charts.push(spike(m(P(0.075, -0.25, 0.32)), m(P(0.085, -0.175, 0.35)), 0.0085, [['jaw', 1]], 'tooth', { sides: 4 }));
}
// short beard
charts.push(...tufts({
  field: jawField, shapes: jaw, count: 46, seed: 6, soft: 0.03, swatch: 'hair',
  from: (k) => { const a = (k() - 0.5) * 3; return { from: P(Math.sin(a) * 0.7, -0.7 + k() * 0.3, 0.1 + Math.cos(a) * 0.6), to: P(Math.sin(a) * 0.12, -0.34, 0.12) }; },
  hair: (p, n, k) => (p[1] > H.at[1] - 0.27 * H.size && Math.abs(p[0]) < 0.1 * H.size ? null : { dir: add([0, -1, 0.05], mul(n, 0.4)), length: 0.035 + k() * 0.025, width: 0.014 }),
}));
// straps over chest and waist
const strap = (pts: V3[], bone: string, w = 0.026): void => void charts.push(loft('leather', pts.map((c) => {
  const p = onSurface(trunk, c, [0, c[1], 0]);
  return { at: add(p, mul(gradient(trunk, p), 0.008)), w, h: 0.009, skin: [[bone, 1]] as const };
}), [0, 1, 0], { density: 0.7 }));
const ring = (y: number, tilt: number, bone: string): void => strap(Array.from({ length: 17 }, (_, i) => { const a = (i / 16) * Math.PI * 2; return [Math.sin(a), y + tilt * Math.sin(a), Math.cos(a)] as V3; }), bone);
ring(1.34, 0.0, 'chest');
for (const [, m] of SIDES) {
  const pts = [[0.24, 1.79, -0.2], [0.25, 1.84, 0.02], [0.2, 1.74, 0.26], [0.1, 1.6, 0.3], [0.0, 1.46, 0.31]] as const;
  charts.push(loft('leather', pts.map((c) => {
    const p = onSurface(trunk, add(c, mul(add(c, [0, -1.55, 0]), 0.6)), [0, 1.55, 0]);
    return { at: m(add(p, mul(gradient(trunk, p), 0.008))), w: 0.026, h: 0.009, skin: [['chest', 1]] as const };
  }), m(norm([0.75, 0.6, 0])), { density: 0.7 }));
}
// necklace of skulls
for (const [x, y, z, k] of [[0, 1.5, 0.315, 1.15], [0.15, 1.6, 0.285, 0.85], [-0.15, 1.6, 0.285, 0.85]] as const) {
  const c: V3 = [x, y, z];
  const q = (a: number, d: number, e: number): V3 => add(c, mul([a, d, e], k));
  charts.push(...sculpt([
    ellipsoid('chest', q(0, 0.02, 0), mul([0.048, 0.046, 0.04], k), 0.015),
    capsule('chest', q(0, 0, 0.012), q(0, -0.085, 0.015), 0.032 * k, 0.018 * k, 0.015),
    ...[-1, 1].map((d) => ellipsoid('chest', q(d * 0.026, 0.005, 0.038), mul([0.015, 0.015, 0.02], k), 0.004, [0, 0, 0], true)),
    ellipsoid('chest', q(0, -0.07, 0.036), mul([0.009, 0.018, 0.012], k), 0.004, [0, 0, 0], true),
  ], { piece: 'bone', cell: 0.0085, tris: 90, soft: 0.02, density: 1.2 }));
  for (const d of [-1, 1]) charts.push(spike(q(d * 0.036, 0.045, 0), q(d * 0.11, 0.075, 0.02), 0.014 * k, [['chest', 1]], 'claw', { sides: 5, steps: 3, bend: mul([d * 0.01, -0.02, 0], k) }));
}
charts.push(...skirt({ piece: 'pelt', top: { y: 1.09, z: 0.01, rx: 0.285, rz: 0.235 }, bottom: { y: 0.68, z: 0.0, rx: 0.345, rz: 0.275 }, jag: 0.1, cols: 22, rows: 3, follow: 0.6, longer: (a) => 0.12 * Math.max(0, Math.cos(a)) ** 2 }));
charts.push(...skirt({ piece: 'pelt2', top: { y: 1.12, z: 0.01, rx: 0.292, rz: 0.24 }, bottom: { y: 0.92, z: 0.005, rx: 0.34, rz: 0.28 }, jag: 0.07, cols: 18, rows: 2, follow: 0.35, seed: 9 }));
charts.push(sweep(Array.from({ length: 17 }, (_, i): V3 => { const a = (i / 16) * Math.PI * 2; return [Math.sin(a) * 0.3, 1.085 + 0.01 * Math.sin(a), 0.01 + Math.cos(a) * 0.25]; }), 0.019, 0.019, 'hips', 'rope', 5));
charts.push(sweep([[0.06, 1.08, 0.26], [0.07, 0.98, 0.285], [0.05, 0.86, 0.29]], 0.016, 0.012, 'hips', 'rope', 4));
// boulder overhead, folded away until he throws
charts.push(rock('boulder', [0, 2.52, 0.12], [0, 1, 0], [0.42, 0.29, 0.34], 5));

export const cyclops: CreatureSource = scaled({
  id: 'cyclops',
  height: 4.5,
  far: ['skin'],
  bones: [...bipedBones(b), { name: 'boulder', parent: 'chest', at: [0, 2.4, 0.12] }],
  charts,
  occluders: [field, headField, jawField],
  aoReach: 0.2,
  paint: ({ piece, p, n }) => {
    if (piece === 'leather') return leatherTexel(p, [0.27, 0.17, 0.11]);
    if (piece === 'rope') return { c: mul([0.45, 0.35, 0.22], 0.55 + 0.5 * Math.abs(Math.sin((p[0] + p[1] + p[2]) * 105))), rough: 0.92 };
    if (piece === 'bone') return { c: mul([0.76, 0.68, 0.52], 0.6 + 0.6 * fbm(p[0] * 40, p[1] * 40, p[2] * 40, 3)), rough: 0.75 };
    if (piece === 'rock') { const f = fbm(p[0] * 9, p[1] * 9, p[2] * 9, 4); return { c: mix3([0.27, 0.25, 0.21], [0.56, 0.52, 0.44], f), rough: 0.92, h: f * 0.02 }; }
    if (piece === 'horn') { const f = fbm(p[0] * 60, p[1] * 14, p[2] * 60, 3); return { c: mix3([0.27, 0.22, 0.17], [0.62, 0.54, 0.42], f), rough: 0.7, h: f * 0.006 }; }
    if (piece === 'pelt' || piece === 'pelt2') {
      const g = fbm(p[0] * 30, p[1] * 5, p[2] * 30, 3);
      return { c: mix3(piece === 'pelt' ? [0.13, 0.1, 0.06] : [0.2, 0.16, 0.1], piece === 'pelt' ? [0.36, 0.29, 0.18] : [0.5, 0.42, 0.28], g), rough: 0.95, h: g * 0.012 };
    }
    const t = skinTexel(p, [0.62, 0.42, 0.29], [0.5, 0.31, 0.21], 0.7);
    // cracked thick hide on shoulders, elbows and knees
    const thick = Math.max(smooth(1.62, 1.74, p[1]) * smooth(0.3, 0.42, Math.abs(p[0])), smooth(0.14, 0.05, Math.abs(p[1] - 0.56)) * smooth(0.02, 0.09, p[2]), smooth(0.14, 0.05, Math.abs(p[1] - 1.2)) * smooth(0.0, -0.08, p[2])) * smooth(0.35, 0.6, fbm(p[0] * 12, p[1] * 12, p[2] * 12, 3));
    let c = mix3(t.c, [0.5, 0.42, 0.33], thick * 0.8);
    c = mul(c, 1 - 0.22 * smooth(0.2, -0.8, n[1]));
    if (piece === 'hand' || piece === 'foot') c = mul(c, 0.82);
    const out = { ...t, c, h: (t.h ?? 0) + thick * 0.01 };
    if (piece !== 'face') return out;
    const s = faceTint(H, p, out, [0.4, 0.22, 0.17], [0.17, 0.11, 0.07], false);
    const [x, y, z] = [(p[0] - H.at[0]) / H.size, (p[1] - H.at[1]) / H.size, (p[2] - H.at[2]) / H.size];
    const lid = z > 0.1 ? smooth(0.055, 0.1, Math.hypot(x / 1.45, y - 0.115)) : 1;
    return { ...s, c: mul(s.c, 0.4 + 0.6 * lid) };
  },
  swatches: {
    callus: (u, v) => ({ c: mul(mix3([0.55, 0.47, 0.37], [0.4, 0.29, 0.2], v), 0.8 + u * 0.35), rough: 0.85 }),
    claw: hornSwatch([0.4, 0.31, 0.22], [0.2, 0.15, 0.11]),
    tooth: hornSwatch([0.5, 0.4, 0.25], [0.85, 0.78, 0.6]),
    hair: (u, v) => ({ c: mul(mix3([0.1, 0.065, 0.045], [0.24, 0.16, 0.1], v), 0.75 + u * 0.5), rough: 0.88 }),
    eye: eyeSwatch([0.02, 0.012, 0.008], [0.9, 0.48, 0.08], [0.72, 0.6, 0.46], 0.11, 0.3),
  },
}, 2);
