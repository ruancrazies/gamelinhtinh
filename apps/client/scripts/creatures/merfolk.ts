/** Người cá hoang: lean fishman in rope, net and shell, with a rusted cutlass. */
import type { CreatureSource, Texel } from '../lib/creature/bake.ts';
import { sweep } from '../lib/creature/face.ts';
import { fin } from '../lib/creature/fins.ts';
import { armShapes, bipedBones, blend, both, chain, clothTexel, foot, hand, hornSwatch, ironTexel, legShapes, loft, onSurface, pairBones, scaleTexel, SIDES, skirt, tilt, type Biped } from '../lib/creature/kit.ts';
import { add, ball, capsule, cross, ellipsoid, fbm, fieldOf, mirror, mix3, mul, norm, sculpt, smooth, spike, tube, type Chart, type SkinWeight, type Shape, type V3 } from '../lib/creature/sculpt.ts';

const b: Biped = {
  hips: [0, 0.86, -0.01], spine: [0, 0.95, -0.01], chest: [0, 1.07, -0.005], neck: [0, 1.26, 0.02], head: [0, 1.33, 0.06], jaw: [0, 1.405, 0.1],
  shoulder: [0.2, 1.215, 0], elbow: [0.29, 0.965, -0.03], wrist: [0.325, 0.745, 0.06],
  hip: [0.095, 0.83, -0.005], knee: [0.14, 0.47, 0.055], ankle: [0.155, 0.1, -0.035],
};
const TAIL: V3[] = [[0, 0.8, -0.12], [0, 0.69, -0.23], [0, 0.6, -0.35]];
const END: V3 = [0, 0.55, -0.46];
const limbs = { arm: [0.06, 0.043, 0.032, 0.057, 0.05], leg: [0.088, 0.057, 0.038, 0.085, 0.056], k: 0.03 } as const;
const trunk: Shape[] = [
  ellipsoid('hips', [0, 0.85, -0.005], [0.125, 0.085, 0.09], 0.035),
  capsule('spine', [0, 0.92, 0], [0, 1.0, 0], 0.095, 0.1, 0.05),
  ellipsoid('chest', [0, 1.13, 0], [0.158, 0.135, 0.105], 0.05, [0.15, 0, 0]),
  capsule('neck', [0, 1.22, 0.005], [0, 1.4, 0.05], 0.088, 0.09, 0.05),
  ...both((s, m) => [
    ellipsoid('chest', m([0.07, 1.15, 0.082]), [0.074, 0.052, 0.034], 0.018, tilt(m, [-0.05, 0.25, 0.1])),
    capsule('chest', m([0.05, 1.26, -0.01]), m([0.17, 1.235, 0]), 0.042, 0.046, 0.035),
    ...[0.905, 0.962, 1.02].map((y) => ellipsoid('spine', m([0.03, y, 0.078]), [0.027, 0.025, 0.019], 0.009)),
    ellipsoid(`arm${s}`, m([0.21, 1.21, 0]), [0.062, 0.066, 0.062], 0.025),
  ]),
];
const body: Shape[] = [
  ...trunk, ...armShapes(b, limbs), ...legShapes(b, limbs),
  capsule('hips', [0, 0.83, -0.05], TAIL[0], 0.07, 0.05, 0.035),
  ...TAIL.map((p, i) => capsule(`tail${i}`, p, TAIL[i + 1] ?? END, [0.05, 0.04, 0.03][i], [0.04, 0.03, 0.02][i], 0.015)),
];
// a big fish head: heavy brow, underslung mouth turned down at the corners
const head: Shape[] = [
  ellipsoid('head', [0, 1.485, 0.065], [0.104, 0.115, 0.145], 0.03, [0.15, 0, 0]),
  ellipsoid('head', [0, 1.455, 0.17], [0.088, 0.075, 0.085], 0.045, [0.35, 0, 0]),
  ...both((_, m) => [
    ellipsoid('head', m([0.07, 1.5, 0.14]), [0.044, 0.042, 0.05], 0.018),
    capsule('head', m([0.03, 1.535, 0.185]), m([0.1, 1.54, 0.115]), 0.016, 0.014, 0.012),
    ellipsoid('head', m([0.094, 1.5, 0.155]), [0.026, 0.031, 0.032], 0.006, tilt(m, [0, 0.9, 0]), true),
    // lip
    capsule('head', m([0, 1.422, 0.247]), m([0.077, 1.396, 0.165]), 0.013, 0.011, 0.009),
    ellipsoid('head', m([0.018, 1.462, 0.252]), [0.008, 0.006, 0.01], 0.003, [0, 0, 0], true),
  ]),
  ellipsoid('head', [0, 1.375, 0.185], [0.066, 0.04, 0.075], 0.008, [0.2, 0, 0], true),
];
const jaw: Shape[] = [
  ellipsoid('jaw', [0, 1.362, 0.13], [0.078, 0.032, 0.1], 0.02, [0.12, 0, 0]),
  ...both((_, m) => [capsule('jaw', m([0, 1.365, 0.228]), m([0.075, 1.362, 0.14]), 0.013, 0.012, 0.01)]),
  ellipsoid('jaw', [0, 1.392, 0.15], [0.058, 0.022, 0.072], 0.006, [0.12, 0, 0], true),
];
const [field, trunkField, headField, jawField] = [fieldOf(body), fieldOf(trunk), fieldOf(head), fieldOf(jaw)];
const charts: Chart[] = [
  ...sculpt(body, { piece: 'body', cell: 0.014, tris: 1550, soft: 0.03 }),
  ...sculpt(head, { piece: 'head', cell: 0.0076, tris: 600, soft: 0.02, density: 1.6 }),
  ...sculpt(jaw, { piece: 'jaw', cell: 0.0074, tris: 150, soft: 0.02, density: 1.4 }),
  ball([0, 1.39, 0.12], 0.05, [0, 0, 1], [['head', 1]], 'gum', { seg: 7, rings: 4 }),
];
const FIN = { piece: 'fin', swatch: 'spine' } as const;
/** Fin standing on the midline: roots on the surface of `f`, spines leaning by `lean`. */
const crest = (f: typeof field, pts: ReadonlyArray<readonly [from: V3, to: V3, tip: V3, skin: SkinWeight]>, r: number): Chart[] =>
  fin(pts.map(([from, to]) => { const p = onSurface(f, from, to); return add(p, mul(norm(add(to, mul(from, -1))), 0.008)); }), pts.map(([from, to, tip]) => add(onSurface(f, from, to), tip)), pts.map(([, , , s]) => s), { ...FIN, r });
const C: SkinWeight = [['crest', 1]];
const HC: V3 = [0, 1.48, 0.06];
charts.push(...crest(headField, [
  [[0, 1.8, 0.3], HC, [0, 0.05, 0.0], C], [[0, 1.95, 0.16], HC, [0, 0.105, -0.03], C], [[0, 1.95, 0.05], HC, [0, 0.115, -0.065], C], [[0, 1.9, -0.1], HC, [0, 0.085, -0.095], C], [[0, 1.7, -0.3], HC, [0, 0.035, -0.095], C],
], 0.009));
const up = (y: number, l: number, bone: string): readonly [V3, V3, V3, SkinWeight] => [[0, y, -0.5], [0, y, 0], [0, l * 0.45, -l], [[bone, 1]]];
charts.push(...crest(trunkField, [up(1.31, 0.075, 'chest'), up(1.23, 0.105, 'chest'), up(1.14, 0.11, 'chest'), up(1.05, 0.095, 'chest'), up(0.97, 0.07, 'spine')], 0.009));
// tail fluke
const T: SkinWeight = [['tail2', 1]];
charts.push(...fin(Array.from({ length: 7 }, (_, i): V3 => add(END, [0, (i - 3) * 0.008, 0.03 - Math.abs(i - 3) * 0.008])), [[0, 0.215, -0.1], [0, 0.15, -0.155], [0, 0.07, -0.15], [0, 0.0, -0.115], [0, -0.075, -0.145], [0, -0.16, -0.135], [0, -0.215, -0.07]].map((d) => add(END, d as unknown as V3)), T, { ...FIN, r: 0.008, sag: 0.1 }));
const grip = mirror(add(b.wrist, [-0.02, -0.105, 0.042]));
for (const [s, m] of SIDES) {
  charts.push(ball(m([0.083, 1.5, 0.147]), 0.031, m([0.8, 0.08, 0.6]), [['head', 1]], 'eye', { seg: 9, rings: 6 }));
  for (let i = 0; i < 6; i++) {
    const a = 0.12 + i * 0.24;
    const at = (r: number, y: number, z: number): V3 => m([Math.sin(a) * r, y - 0.026 * Math.sin(a) ** 2, 0.15 + Math.cos(a) * z]);
    charts.push(spike(at(0.068, 1.414, 0.09), at(0.064, 1.388, 0.09), 0.0052, [['head', 1]], 'tooth', { sides: 3 }));
    if (i < 5) charts.push(spike(at(0.064, 1.374, 0.078), at(0.063, 1.4, 0.08), 0.005, [['jaw', 1]], 'tooth', { sides: 3 }));
  }
  // fins where ears would be, along forearm and calf
  const G: SkinWeight = [[`gill${s}`, 1]];
  const fan = [1.15, 0.65, 0.15, -0.4, -0.95];
  charts.push(...fin(fan.map((a) => m([0.093, 1.445 + a * 0.028, 0.045])), fan.map((a) => m([0.093 + Math.cos(a) * 0.115, 1.445 + a * 0.028 + Math.sin(a) * 0.115, 0.045 - 0.06 * Math.cos(a)])), G, { ...FIN, r: 0.007 }));
  const row = (from: V3, to: V3, bone: string, n: number, long: number, push: V3): Chart[] => {
    const t = Array.from({ length: n }, (_, i) => i / (n - 1));
    return fin(t.map((k) => m(add(mix3(from, to, k), mul(push, 0.022)))), t.map((k) => m(add(add(mix3(from, to, k), mul(push, 0.03 + long * Math.sin(0.5 + k * 1.9))), [0, long * 0.55, 0]))), [[bone, 1]], { ...FIN, r: 0.007 });
  };
  charts.push(...row(mix3(b.elbow, b.wrist, 0.05), mix3(b.elbow, b.wrist, 0.8), `forearm${s}`, 4, 0.085, norm([0.55, 0, -0.85])));
  charts.push(...row(mix3(b.knee, b.ankle, 0.3), mix3(b.knee, b.ankle, 0.85), `shin${s}`, 3, 0.07, norm([0.35, 0, -0.95])));
  charts.push(...hand(s, m, b.wrist, { size: 0.205, thick: 0.0125, curl: s === 'R' ? 0.92 : 0.4, claw: 0.024, tris: 190, dir: [0.02, -0.95, 0.3] }));
  charts.push(...foot(s, m, b.ankle, { length: 0.29, width: 0.17, toes: 4, thick: 0.024, ankle: 0.038, claw: 0.026, out: 0.25, tris: 165 }));
  // gill slits are painted; spined shin guards of rope
  charts.push(sweep(Array.from({ length: 9 }, (_, i): V3 => { const a = (i / 8) * Math.PI * 2; const c = mix3(b.knee, b.ankle, 0.72); return m(add(c, [Math.sin(a) * 0.05, 0.006 * Math.cos(a * 2), Math.cos(a) * 0.05])); }), 0.009, 0.009, `shin${s}`, 'rope', 4));
}
const around = (y: number, a: number, lift: number, slope: number): V3 => {
  const h = y + slope * Math.sin(a);
  return add(onSurface(trunkField, [Math.sin(a) * 0.6, h, Math.cos(a) * 0.6], [0, h, 0]), mul([Math.sin(a), 0, Math.cos(a)], lift));
};
const loop = (y: number, slope: number, r: number, bone: string, n = 15): Chart => sweep(Array.from({ length: n }, (_, i) => around(y, (i / (n - 1)) * Math.PI * 2, r * 0.6, slope)), r, r, bone, 'rope', 5);
charts.push(loop(1.1, 0.16, 0.011, 'chest'), loop(1.13, -0.14, 0.009, 'chest'), loop(0.9, 0.012, 0.0125, 'hips'), loop(0.878, -0.016, 0.011, 'hips'));
charts.push(...skirt({ piece: 'kelp', top: { y: 0.885, z: -0.005, rx: 0.138, rz: 0.108 }, bottom: { y: 0.6, z: 0.0, rx: 0.19, rz: 0.155 }, jag: 0.09, cols: 18, rows: 3, follow: 0.55, longer: (a) => 0.09 * Math.max(0, Math.cos(a)) ** 2 }));
charts.push(...skirt({ piece: 'hide', top: { y: 0.895, z: -0.005, rx: 0.142, rz: 0.111 }, bottom: { y: 0.75, z: -0.005, rx: 0.185, rz: 0.15 }, jag: 0.045, cols: 14, rows: 2, follow: 0.4, seed: 11 }));
// scallop at the hip
const SHELL: V3 = [-0.115, 0.845, 0.115];
charts.push(...sculpt([ellipsoid('hips', SHELL, [0.05, 0.055, 0.02], 0.004, [0, -0.58, 0]), ellipsoid('hips', add(SHELL, [0, 0.05, 0]), [0.022, 0.014, 0.012], 0.006, [0, -0.58, 0])], { piece: 'shell', cell: 0.0095, tris: 70, soft: 0.01, density: 1.4 }));
// conch over the left shoulder
charts.push(...sculpt([
  ellipsoid('armL', [0.235, 1.29, 0.0], [0.108, 0.062, 0.1], 0.02, [0, 0, -0.5]),
  ellipsoid('armL', [0.285, 1.225, 0.0], [0.085, 0.05, 0.088], 0.015, [0, 0, -0.6]),
  ellipsoid('armL', [0.2, 1.335, -0.02], [0.06, 0.04, 0.055], 0.012, [0, 0, -0.4]),
  ellipsoid('armL', [0.19, 1.2, 0.0], [0.095, 0.075, 0.08], 0.004, [0, 0, -0.5], true),
], { piece: 'conch', cell: 0.0135, tris: 150, soft: 0.02, density: 1.2 }));
for (const [x, y, z, dx, dy, dz] of [[0.18, 1.365, -0.02, -0.01, 0.07, -0.02], [0.245, 1.345, 0.04, 0.04, 0.065, 0.035], [0.26, 1.34, -0.05, 0.045, 0.06, -0.045], [0.31, 1.285, 0.05, 0.07, 0.035, 0.035], [0.325, 1.28, -0.03, 0.075, 0.035, -0.02], [0.29, 1.3, 0.0, 0.055, 0.06, 0.0]]) charts.push(spike([x, y, z], [x + dx, y + dy, z + dz], 0.019, [['armL', 1]], 'barb', { sides: 5 }));
// cutlass
const dir = norm([0.1, -0.42, 0.9]);
const R = [['handR', 1]] as const;
const side = norm(cross(dir, [0, 1, 0]));
const edge = norm(mul(cross(side, dir), -1));
const on = (d: number, e = 0): V3 => add(add(grip, mul(dir, d)), mul(edge, e));
charts.push(tube([[-0.075, 0.021], [-0.06, 0.024], [-0.05, 0.015], [0.055, 0.0145], [0.06, 0.02]].map(([d, w]) => ({ at: on(d), r: w, skin: R })), 7, { piece: 'rope' }));
charts.push(loft('iron', [[-0.055, 0.009], [0, 0.013], [0.055, 0.009]].map(([e, w]) => ({ at: on(0.066, e), w, h: 0.015, skin: R })), dir));
charts.push(loft('blade', [[0.06, 0.0, 0.026], [0.2, 0.006, 0.03], [0.34, 0.0, 0.038], [0.46, -0.02, 0.041], [0.555, -0.05, 0.027], [0.62, -0.085, 0.002]].map(([d, e, w]) => ({ at: on(d, e), w, h: 0.008, skin: R })), edge, { diamond: true, density: 1.2 }));

export const merfolk: CreatureSource = {
  id: 'lesser_merfolk',
  height: 1.7,
  far: ['skin'],
  bones: [...bipedBones(b), ...chain('tail', 'hips', TAIL), ...pairBones('gill', 'head', [0.093, 1.445, 0.045]), { name: 'crest', parent: 'head', at: [0, 1.58, 0.05] }],
  charts,
  occluders: [field, headField, jawField],
  aoReach: 0.12,
  paint: ({ piece, p, n, uv }) => {
    if (piece === 'kelp') return clothTexel(p, [0.27, 0.27, 0.15], [0.13, 0.12, 0.07], uv);
    if (piece === 'hide') return clothTexel(p, [0.36, 0.29, 0.2], [0.18, 0.13, 0.09], uv);
    if (piece === 'rope') { const s = 0.5 + 0.5 * Math.sin((uv[1] + uv[0] * 0.6) * 520); return { c: mul([0.46, 0.37, 0.22], 0.45 + s * 0.65), rough: 0.95, h: s * 0.002 }; }
    if (piece === 'iron') return ironTexel(p, 0.8);
    if (piece === 'blade') { const t = ironTexel(p, 0.6); return { ...t, c: mix3(t.c, [0.6, 0.6, 0.58], 0.35 * smooth(0.55, 0.4, fbm(p[0] * 20, p[1] * 20, p[2] * 20, 3))) }; }
    if (piece === 'shell') { const a = Math.atan2(p[0] - SHELL[0], p[1] - SHELL[1] - 0.06); const s = 0.5 + 0.5 * Math.cos(a * 26); return { c: mul(mix3([0.72, 0.5, 0.38], [0.84, 0.74, 0.6], s), 0.75 + 0.3 * Math.sin(Math.hypot(p[0] - SHELL[0], p[1] - SHELL[1] - 0.06) * 330)), rough: 0.5, h: s * 0.002 }; }
    if (piece === 'conch') { const f = fbm(p[0] * 35, p[1] * 35, p[2] * 35, 4); const s = 0.5 + 0.5 * Math.sin((p[0] * 0.8 - p[1]) * 260); return { c: mul(mix3([0.52, 0.41, 0.3], [0.8, 0.71, 0.56], s * 0.6 + f * 0.4), 0.6 + f * 0.7), rough: 0.6, h: s * 0.0022 }; }
    if (piece === 'fin') {
      const f = fbm(p[0] * 34, p[1] * 34, p[2] * 34, 3);
      return { c: mul(mix3([0.2, 0.33, 0.35], [0.43, 0.47, 0.4], smooth(0.02, 0.12, uv[1])), 0.65 + f * 0.7), rough: 0.5, h: f * 0.001 };
    }
    const small = piece === 'head' || piece === 'jaw' || piece === 'hand';
    const t = scaleTexel(p, [0.235, 0.41, 0.43], [0.075, 0.16, 0.19], small ? 0.013 : 0.02);
    const mottled = smooth(0.52, 0.66, fbm(p[0] * 14, p[1] * 14, p[2] * 14, 3));
    let c = mul(mix3(t.c, [0.35, 0.43, 0.33], mottled * 0.45), 0.75 + 0.5 * fbm(p[0] * 6, p[1] * 6, p[2] * 6, 2));
    // pale belly, inner limbs and throat
    const front = piece === 'jaw' ? 0.8 : piece === 'head' ? smooth(1.45, 1.39, p[1]) * 0.7 : piece === 'body' && p[1] > 0.7 ? smooth(0.35, 0.75, n[2]) * smooth(0.17, 0.1, Math.abs(p[0])) : 0;
    c = mix3(c, mul([0.62, 0.63, 0.51], 0.8 + 0.3 * fbm(p[0] * 30, p[1] * 30, p[2] * 30, 2)), front);
    let out: Texel = { ...t, c, rough: 0.42, h: (t.h ?? 0) * (1 - front * 0.7) };
    if (piece === 'head') {
      const socket = smooth(0.062, 0.036, Math.hypot(Math.abs(p[0]) - 0.088, p[1] - 1.5, p[2] - 0.152));
      out = { ...out, c: mul(out.c, 1 - 0.7 * socket) };
      if (n[1] < -0.3 && p[2] > 0.1 && p[1] < 1.42) out = blend(out, { c: [0.3, 0.1, 0.1], rough: 0.4 }, 0.8);
    }
    if (piece === 'jaw' && n[1] > 0.35) out = blend(out, { c: [0.34, 0.12, 0.12], rough: 0.4 }, 0.85);
    if (piece === 'body') {
      // gills, then the net slung from the left shoulder across the ribs
      const g = Math.abs(p[0]) > 0.055 && p[1] > 1.29 && p[1] < 1.4 ? smooth(0.75, 0.95, Math.sin((p[2] + p[1] * 0.35) * 260)) : 0;
      out = blend(out, { c: [0.28, 0.09, 0.09], rough: 0.4, h: -0.003 }, g * 0.8);
      const on = smooth(0.0, 0.02, p[0] * 0.9 + (p[1] - 1.12)) * smooth(0.0, 0.02, 0.17 - p[0] * 0.55 - (p[1] - 1.12)) * smooth(0.185, 0.17, Math.abs(p[0])) * smooth(0.93, 0.96, p[1]);
      const around = Math.atan2(p[0], p[2]) * 0.13;
      const cord = Math.max(smooth(0.0034, 0.002, Math.abs(((((p[1] + around) / 0.036) % 1) + 1) % 1 - 0.5) * 0.036), smooth(0.0034, 0.002, Math.abs(((((p[1] - around) / 0.036) % 1) + 1) % 1 - 0.5) * 0.036));
      out = blend(out, { c: [0.4, 0.33, 0.2], rough: 0.95, h: 0.004 }, cord * on);
    }
    return out;
  },
  swatches: {
    claw: hornSwatch([0.3, 0.29, 0.22], [0.12, 0.11, 0.09]),
    spine: hornSwatch([0.23, 0.3, 0.28], [0.66, 0.6, 0.44]),
    barb: hornSwatch([0.6, 0.5, 0.36], [0.88, 0.82, 0.66]),
    tooth: hornSwatch([0.72, 0.66, 0.5], [0.93, 0.9, 0.8]),
    gum: () => ({ c: [0.17, 0.05, 0.05], rough: 0.5 }),
    eye: (_, v) => ({ c: v < 0.34 ? [0.015, 0.015, 0.02] : v < 0.4 ? [0.55, 0.45, 0.2] : [0.1, 0.12, 0.11], rough: 0.05 }),
  },
};
