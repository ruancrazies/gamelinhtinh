/** Gà quỷ: ragged red and black rooster with a toothed beak and a serpent for a tail. */
import type { CreatureSource, Texel } from '../lib/creature/bake.ts';
import { bipedBones, blend, both, chain, hornSwatch, scaleTexel, SIDES, skinTexel, tilt, tufts, type Biped } from '../lib/creature/kit.ts';
import { add, ball, capsule, ellipsoid, fbm, fieldOf, mix3, mul, noise, norm, rng, sculpt, smooth, spike, tube, type Chart, type Ring, type Shape, type V3 } from '../lib/creature/sculpt.ts';

const b: Biped = {
  hips: [0, 0.44, -0.06], spine: [0, 0.46, -0.02], chest: [0, 0.52, 0.04], neck: [0, 0.6, 0.1], head: [0, 0.765, 0.15], jaw: [0, 0.79, 0.175],
  shoulder: [0.115, 0.565, 0.075], elbow: [0.117, 0.563, 0.073], wrist: [0.17, 0.4, -0.05],
  hip: [0.072, 0.4, -0.03], knee: [0.105, 0.295, 0.045], ankle: [0.11, 0.175, -0.055],
};
const TAIL: V3[] = [[0, 0.43, -0.17], [0, 0.31, -0.29], [0, 0.17, -0.37], [0, 0.075, -0.48], [0, 0.05, -0.62], [0, 0.043, -0.76], [0, 0.035, -0.9], [0, 0.026, -1.03]];
const END: V3 = [0, 0.02, -1.17];
const body: Shape[] = [
  ellipsoid('hips', [0, 0.45, -0.07], [0.118, 0.115, 0.15], 0.05, [0.35, 0, 0]),
  ellipsoid('chest', [0, 0.51, 0.045], [0.118, 0.13, 0.115], 0.05, [-0.2, 0, 0]),
  capsule('neck', [0, 0.57, 0.07], [0, 0.74, 0.135], 0.088, 0.055, 0.05),
  ...both((s, m) => [
    ellipsoid(`thigh${s}`, m([0.085, 0.36, -0.005]), [0.052, 0.082, 0.062], 0.03, tilt(m, [-0.5, 0, 0.15])),
    capsule(`shin${s}`, m(b.knee), m(b.ankle), 0.033, 0.016, 0.02),
    capsule(`foot${s}`, m(b.ankle), m([0.112, 0.03, 0.005]), 0.0155, 0.0135, 0.008),
    ellipsoid(`foot${s}`, m(b.ankle), [0.019, 0.02, 0.019], 0.008),
  ]),
];
const head: Shape[] = [
  ellipsoid('head', [0, 0.81, 0.165], [0.05, 0.053, 0.062], 0.02),
  ...both((_, m) => [
    capsule('head', m([0.014, 0.832, 0.215]), m([0.05, 0.847, 0.16]), 0.0125, 0.011, 0.008),
    ellipsoid('head', m([0.043, 0.82, 0.187]), [0.018, 0.0155, 0.018], 0.005, [0, 0, 0], true),
  ]),
];
// hooked beak in two halves
const upper: Shape[] = [
  capsule('head', [0, 0.812, 0.21], [0, 0.808, 0.262], 0.025, 0.017, 0.015),
  capsule('head', [0, 0.808, 0.262], [0, 0.775, 0.292], 0.016, 0.004, 0.012),
  ellipsoid('head', [0, 0.778, 0.23], [0.04, 0.0165, 0.052], 0.004, [0.1, 0, 0], true),
];
const lower: Shape[] = [capsule('jaw', [0, 0.783, 0.195], [0, 0.768, 0.262], 0.021, 0.0075, 0.012), ellipsoid('jaw', [0, 0.803, 0.225], [0.03, 0.018, 0.06], 0.004, [0.15, 0, 0], true)];
const [field, headField] = [fieldOf(body), fieldOf(head)];
const charts: Chart[] = [
  ...sculpt(body, { piece: 'body', cell: 0.0105, tris: 1250, soft: 0.025 }),
  ...sculpt(head, { piece: 'face', cell: 0.0052, tris: 330, soft: 0.01, density: 1.7 }),
  ...sculpt(upper, { piece: 'beak', cell: 0.0044, tris: 130, soft: 0.01, density: 1.6 }),
  ...sculpt(lower, { piece: 'beak', cell: 0.0044, tris: 80, soft: 0.01, density: 1.5 }),
  // comb with torn points, two wattles
  ...sculpt([
    capsule('head', [0, 0.858, 0.215], [0, 0.885, 0.11], 0.02, 0.026, 0.014),
    ...([[0.215, 0.905, 0.235], [0.195, 0.955, 0.21], [0.165, 0.985, 0.16], [0.135, 0.965, 0.1], [0.11, 0.92, 0.055]] as const).map(([z, y, tz]) => capsule('head', [0, 0.87, z * 0.8 + 0.035], [(y * 700) % 1 * 0.012 - 0.006, y, tz], 0.0185, 0.0065, 0.014)),
  ], { piece: 'comb', cell: 0.0056, tris: 210, soft: 0.01, density: 1.4 }),
  ...sculpt(both((_, m) => [capsule('jaw', m([0.014, 0.77, 0.215]), m([0.02, 0.725, 0.213]), 0.0095, 0.013, 0.01), ellipsoid('jaw', m([0.02, 0.713, 0.213]), [0.0125, 0.024, 0.016], 0.01)]), { piece: 'comb', cell: 0.0056, tris: 120, soft: 0.01, density: 1.2 }),
];
// serpent tail
const rings: Ring[] = [{ at: [0, 0.445, -0.1], r: 0.066, skin: [['hips', 1]] }];
for (let i = 0; i < TAIL.length; i++) {
  const next = TAIL[i + 1] ?? END;
  const r = [0.063, 0.057, 0.054, 0.05, 0.045, 0.037, 0.028, 0.018][i];
  rings.push({ at: TAIL[i], r, skin: i ? [[`tail${i - 1}`, 0.5], [`tail${i}`, 0.5]] : [['hips', 0.5], ['tail0', 0.5]] }, { at: mix3(TAIL[i], next, 0.5), r: r * 0.95, skin: [[`tail${i}`, 1]] });
}
rings.push({ at: END, r: 0.006, skin: [['tail7', 1]] });
charts.push(tube(rings, 11, { piece: 'snake' }));

const r = rng(21);
for (const [s, m] of SIDES) {
  const [HEAD, F] = [[['head', 1]] as const, [[`foot${s}`, 1]] as const];
  charts.push(ball(m([0.034, 0.82, 0.183]), 0.0145, m([0.85, 0.05, 0.55]), HEAD, 'eye', { seg: 8, rings: 5 }));
  for (let i = 0; i < 3; i++) {
    charts.push(spike(m([0.0165 - i * 0.0012, 0.792, 0.225 + i * 0.013]), m([0.0165 - i * 0.0012, 0.778, 0.226 + i * 0.013]), 0.0036, HEAD, 'tooth'));
    charts.push(spike(m([0.0145 - i * 0.002, 0.782, 0.215 + i * 0.014]), m([0.0145 - i * 0.002, 0.796, 0.217 + i * 0.014]), 0.0034, [['jaw', 1]], 'tooth'));
  }
  // feet: three toes forward, one back, a spur above
  const toes: Shape[] = [];
  for (const [a, l] of [[-0.5, 0.082], [0, 0.098], [0.5, 0.082], [Math.PI, 0.045]]) {
    const d: V3 = [Math.sin(a), 0, Math.cos(a)];
    const c: V3 = [0.112, 0.016, 0.008];
    const [k1, k2] = [add(c, add(mul(d, l * 0.55), [0, 0.006, 0])), add(c, add(mul(d, l), [0, -0.004, 0]))];
    toes.push(capsule(`foot${s}`, m(add(c, [0, 0.008, 0])), m(k1), 0.0135, 0.0115, 0.006), capsule(`foot${s}`, m(k1), m(k2), 0.0115, 0.0095, 0.003));
    charts.push(spike(m(add(k2, mul(d, -0.003))), m(add(k2, [d[0] * 0.034, -0.0095, d[2] * 0.034])), 0.0082, F, 'claw', { sides: 4, steps: 2, bend: [0, 0.006, 0] }));
  }
  charts.push(...sculpt(toes, { piece: 'leg', cell: 0.0054, tris: 150, soft: 0.01 }));
  charts.push(spike(m([0.112, 0.085, -0.03]), m([0.108, 0.1, -0.075]), 0.0075, F, 'claw', { sides: 4 }));
  // wing folded against the flank: rows of quills over a flat pad, three claws at the bend
  const W = [[`forearm${s}`, 1]] as const;
  const along = norm([0.12, -0.62, -0.78]);
  const across = norm([0.05, 0.78, -0.62]);
  const at = (d: number, e: number, out: number): V3 => m(add(add(add([0.118, 0.565, 0.075], mul(along, d)), mul(across, e)), [out, 0, 0]));
  charts.push(...sculpt([
    ellipsoid(`forearm${s}`, at(0.07, 0.0, 0.012), [0.026, 0.066, 0.078], 0.02, tilt(m, [0.6, 0, 0.1])),
    capsule(`forearm${s}`, at(0.0, -0.01, 0.0), at(0.17, -0.045, 0.024), 0.026, 0.0165, 0.02),
  ], { piece: 'body', cell: 0.0105, tris: 110, soft: 0.02 }));
  for (const [count, d0, d1, e0, e1, long, width, lift, sw] of [
    [9, 0.1, 0.17, 0.075, -0.05, 0.245, 0.021, 0.006, 'black'], [8, 0.07, 0.15, 0.075, -0.05, 0.135, 0.021, 0.016, 'red'], [7, 0.02, 0.1, 0.055, -0.045, 0.095, 0.022, 0.026, 'mixed'], [5, -0.02, 0.04, 0.035, -0.035, 0.07, 0.021, 0.03, 'black'],
  ] as const) for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    const from = at(d0 + (d1 - d0) * t, e0 + (e1 - e0) * t, lift);
    const l = long * (0.85 + 0.25 * r()) * (0.78 + 0.3 * t);
    const dir = norm(add(along, mul(across, 0.42 - 0.5 * t)));
    charts.push(spike(from, add(from, m(add(mul(dir, l), [0.008, 0, 0]))), width, W, sw === 'mixed' ? (r() < 0.6 ? 'red' : 'black') : sw, { sides: 4, steps: 2, flat: 0.18, bend: m([0.012, 0, 0]), tint: r(), normal: m([0.95, 0.2, 0.1]) }));
  }
  for (let i = 0; i < 3; i++) charts.push(spike(at(0.17, -0.045 + i * 0.012, 0.03), at(0.215, -0.075 + i * 0.022, 0.034), 0.0065, W, 'claw', { sides: 4, steps: 2, bend: m([0.006, -0.004, 0.004]) }));
}
const plume = (count: number, seed: number, swatch: string, from: (k: () => number) => { from: V3; to: V3 } | null, hair: (p: V3, n: V3, k: () => number) => { dir: V3; length: number; width: number } | null): Chart[] => tufts({ field, shapes: body, count, seed, soft: 0.025, swatch, from, hair });
const ray = (c: V3, a: number): { from: V3; to: V3 } => ({ from: add(c, [Math.sin(a) * 0.4, 0.05, Math.cos(a) * 0.4]), to: c });
charts.push(
  ...plume(105, 3, 'red', (k) => { const t = k(); return ray([0, 0.56 + t * 0.2, 0.07 + t * 0.075], k() * 6.28); }, (_, n, k) => ({ dir: add([0, -1, -0.12], mul(n, 0.35)), length: 0.05 + k() * 0.045, width: 0.017 })),
  ...plume(115, 5, 'mixed', (k) => { const z = -0.17 + k() * 0.3; const a = k() * 6.28; const c: V3 = [0, 0.45 + z * 0.3, z]; return { from: add(c, [Math.sin(a) * 0.4, Math.cos(a) * 0.4, 0]), to: c }; }, (_, n, k) => ({ dir: add([0, -0.55, -0.8], mul(n, 0.28)), length: 0.055 + k() * 0.045, width: 0.024 })),
  ...plume(56, 7, 'black', (k) => { const d = k() < 0.5 ? 1 : -1; return ray([d * 0.09, 0.3 + k() * 0.11, 0.005], k() * 6.28); }, (_, n, k) => ({ dir: add([0, -1, -0.15], mul(n, 0.3)), length: 0.045 + k() * 0.035, width: 0.018 })),
  ...plume(26, 9, 'black', (k) => { const a = (k() - 0.5) * 2.4; return { from: [Math.sin(a) * 0.4, 0.43 + Math.cos(a) * 0.4, -0.24], to: [0, 0.43, -0.15] }; }, (_, n, k) => ({ dir: add([0, -0.35, -1], mul(n, 0.25)), length: 0.1 + k() * 0.07, width: 0.021 })),
);

const down = (p: V3): V3 => mix3([0.23, 0.055, 0.04], [0.075, 0.06, 0.06], smooth(0.42, 0.55, fbm(p[0] * 16, p[1] * 16, p[2] * 16, 3)));
export const cockatrice: CreatureSource = {
  id: 'cockatrice',
  height: 1,
  far: ['skin'],
  bones: [...bipedBones(b), ...chain('tail', 'hips', TAIL)],
  charts,
  occluders: [field, headField],
  aoReach: 0.08,
  glow: [1.5, 1.05, 0.1],
  paint: ({ piece, p, n }) => {
    const leg = (): Texel => { const t = scaleTexel(p, [0.55, 0.42, 0.3], [0.24, 0.17, 0.12], 0.012); return { ...t, rough: 0.6 }; };
    if (piece === 'leg') return leg();
    if (piece === 'beak') return { c: mul(mix3([0.62, 0.48, 0.26], [0.24, 0.18, 0.12], smooth(0.255, 0.292, p[2])), 0.75 + 0.45 * fbm(p[0] * 90, p[1] * 90, p[2] * 40, 3)), rough: 0.4 };
    if (piece === 'comb') { const t = skinTexel(p, [0.53, 0.09, 0.075], [0.3, 0.04, 0.045], 5); return { ...t, rough: 0.5 }; }
    if (piece === 'face') {
      const t = skinTexel(p, [0.45, 0.095, 0.075], [0.23, 0.045, 0.045], 6);
      const socket = smooth(0.034, 0.018, Math.hypot(Math.abs(p[0]) - 0.043, p[1] - 0.82, p[2] - 0.187));
      const back = smooth(0.165, 0.135, p[2]);
      return { ...t, c: mix3(mul(t.c, 1 - 0.75 * socket), down(p), back) };
    }
    if (piece === 'snake') {
      const t = scaleTexel(p, [0.36, 0.42, 0.26], [0.12, 0.17, 0.11], 0.015);
      const blotch = smooth(0.5, 0.58, fbm(p[0] * 15, p[1] * 15, p[2] * 9, 3));
      const under = -n[1] * 0.8 - (p[1] > 0.1 ? n[2] * -0.6 : 0);
      const belly = smooth(0.45, 0.7, under + 0.1 * (noise(p[0] * 90, p[1] * 90, p[2] * 90) - 0.5));
      return blend({ ...t, rough: 0.45, c: mix3(mul(t.c, 1 - blotch * 0.55), [0.62, 0.58, 0.41], belly) }, { c: down(p), rough: 0.9 }, smooth(-0.2, -0.13, p[2]));
    }
    // bare scaly shanks below the plumage
    const bare = p[1] < 0.3 && Math.abs(p[0]) > 0.05 ? smooth(0.29, 0.235, p[1]) : 0;
    const f = fbm(p[0] * 40, p[1] * 40, p[2] * 40, 3);
    return blend({ c: mul(down(p), 0.65 + f * 0.7), rough: 0.9, h: f * 0.003 }, leg(), bare);
  },
  swatches: {
    claw: hornSwatch([0.36, 0.28, 0.2], [0.12, 0.09, 0.08]),
    tooth: hornSwatch([0.75, 0.66, 0.46], [0.94, 0.9, 0.78]),
    red: (u, v) => ({ c: mul(mix3([0.21, 0.04, 0.032], [0.52, 0.135, 0.07], v), 0.7 + u * 0.55), rough: 0.75 }),
    black: (u, v) => ({ c: mul(mix3([0.055, 0.047, 0.05], [0.175, 0.145, 0.14], v), 0.7 + u * 0.6), rough: 0.7 }),
    mixed: (u, v) => ({ c: u < 0.42 ? mul(mix3([0.2, 0.04, 0.032], [0.46, 0.12, 0.065], v), 0.75 + u * 0.6) : mul(mix3([0.055, 0.047, 0.05], [0.18, 0.145, 0.135], v), 0.7 + u * 0.5), rough: 0.75 }),
    eye: (_, v) => ({ c: v < 0.12 ? [0.05, 0.02, 0] : v < 0.5 ? [1, 0.75, 0.12] : [0.25, 0.08, 0.04], rough: 0.15, glow: v < 0.12 ? 0 : v < 0.5 ? 0.7 : 0.05 }),
  },
};
