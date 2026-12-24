/** Rương bẫy: an iron-bound chest; opened, it is all gums, fangs, eyes and tongue on four stubby legs. */
import type { CreatureSource, Texel } from '../lib/creature/bake.ts';
import { blend, board, chain, eyeSwatch, foot, hornSwatch, ironTexel, loft, scaleTexel, woodTexel, type Place } from '../lib/creature/kit.ts';
import { add, ball, capsule, ellipsoid, fbm, fieldOf, mirror, mix3, mul, rng, sculpt, smooth, spike, tube, type BoneDef, type Chart, type Shape, type V3 } from '../lib/creature/sculpt.ts';

const [X, Z] = [0.4, 0.27]; // half width and depth
const [Y0, Y1] = [0.17, 0.53]; // chest body, standing on its legs
const HINGE: V3 = [0, Y1, -Z];
const RISE = 0.25; // lid
const LEGS: ReadonlyArray<readonly [string, Place, number]> = [['FL', (p) => p, 1], ['FR', mirror, 1], ['BL', (p) => p, -1], ['BR', mirror, -1]];
const hip = (f: number): V3 => [0.27, 0.215, 0.15 * f];
const knee = (f: number): V3 => [0.335, 0.14, 0.19 * f + 0.045];
const ankle = (f: number): V3 => [0.335, 0.06, 0.19 * f - 0.005];
const TONGUE: V3[] = [[0, 0.47, -0.06], [0.01, 0.555, 0.06], [0.02, 0.605, 0.17], [0.01, 0.615, 0.28], [-0.03, 0.57, 0.37], [-0.09, 0.49, 0.415]];
const TIP: V3 = [-0.17, 0.46, 0.44];
const bones: BoneDef[] = [
  { name: 'root', parent: null, at: [0, 0, 0] },
  { name: 'body', parent: 'root', at: [0, Y0, 0] },
  { name: 'lid', parent: 'body', at: HINGE },
  ...chain('tongue', 'body', TONGUE),
  ...LEGS.flatMap(([s, m, f]): BoneDef[] => [
    { name: `thigh${s}`, parent: 'body', at: m(hip(f)) },
    { name: `shin${s}`, parent: `thigh${s}`, at: m(knee(f)) },
    { name: `foot${s}`, parent: `shin${s}`, at: m(ankle(f)) },
  ]),
];
const B = [['body', 1]] as const;
const LID = [['lid', 1]] as const;
const charts: Chart[] = [];

// ---- wooden body, walls 25 mm thick
const T = 0.0125;
charts.push(
  board('woodX', 'body', [-X, (Y0 + Y1) / 2, Z - T], [X, (Y0 + Y1) / 2, Z - T], [0, 1, 0], (Y1 - Y0) / 2, T),
  board('woodX', 'body', [-X, (Y0 + Y1) / 2, -Z + T], [X, (Y0 + Y1) / 2, -Z + T], [0, 1, 0], (Y1 - Y0) / 2, T),
  board('woodZ', 'body', [-X + T, (Y0 + Y1) / 2, -Z], [-X + T, (Y0 + Y1) / 2, Z], [0, 1, 0], (Y1 - Y0) / 2, T),
  board('woodZ', 'body', [X - T, (Y0 + Y1) / 2, -Z], [X - T, (Y0 + Y1) / 2, Z], [0, 1, 0], (Y1 - Y0) / 2, T),
  board('woodX', 'body', [-X, Y0 + T, 0], [X, Y0 + T, 0], [0, 0, 1], Z, T),
);
// ---- barrel lid: cross-section in the y-z plane
const SEG = 9;
const arc = (i: number, grow = 0): V3 => {
  const a = Math.PI * (i / SEG);
  return [0, Y1 + 0.035 + Math.sin(a) * (RISE - 0.035 + grow), Math.cos(a) * (Z + grow)];
};
const lidPath = (x: number, grow: number): V3[] => [[x, Y1 + 0.004, Z + grow], ...Array.from({ length: SEG + 1 }, (_, i) => add(arc(i, grow), [x, 0, 0])), [x, Y1 + 0.004, -Z - grow]];
charts.push(loft('lid', lidPath(0, -0.01).map((at) => ({ at, w: X, h: 0.01, skin: LID })), [1, 0, 0]));
for (const side of [-1, 1]) {
  // round end wall: a fan of boards from the middle of the rim
  const x = side * (X - T);
  const rim = lidPath(x, -0.012);
  const c: V3 = [x, Y1 + 0.004, 0];
  const chart: Chart = { verts: [], tris: [], piece: 'lidEnd', material: 'skin', density: 1 };
  const inner: Chart = { verts: [], tris: [], piece: 'lidEnd', material: 'skin', density: 0.5 };
  for (const [ch, d] of [[chart, 1], [inner, -1]] as const) {
    ch.verts.push(...[c, ...rim].map((p) => ({ p: add(p, [side * d * T, 0, 0]), n: [side * d, 0, 0] as V3, skin: LID, uv: [p[2], -p[1]] as [number, number] })));
    for (let i = 1; i < rim.length; i++) ch.tris.push(0, i, i + 1);
    charts.push(ch);
  }
}
// ---- iron: bands, rims, corners, rivets
const G = 0.006;
const rivets: Array<readonly [V3, V3, typeof B | typeof LID]> = [];
for (const x of [-X + 0.028, -0.17, 0.17, X - 0.028]) {
  charts.push(loft('iron', lidPath(x, G - 0.002).map((at) => ({ at, w: 0.028, h: G, skin: LID })), [1, 0, 0], { density: 0.8 }));
  for (const z of [Z + G - 0.002, -Z - G + 0.002]) charts.push(board('iron', 'body', [x, Y0, z], [x, Y1, z], [1, 0, 0], 0.028, G, 0.8));
  for (const y of [0.24, 0.33, 0.42]) rivets.push([[x, y, Z + G * 2 - 0.002], [0, 0, 1], B]);
  for (const i of [1, 3, 5]) {
    const p = arc(i, G * 2 - 0.004);
    rivets.push([[x, p[1], p[2]], [0, Math.sin((Math.PI * i) / SEG), Math.cos((Math.PI * i) / SEG)], LID]);
  }
}
const hoop = (y: number, h: number, bone: 'body' | 'lid', out: number): void => {
  for (const z of [Z + out, -Z - out]) charts.push(board('iron', bone, [-X - out, y, z], [X + out, y, z], [0, 1, 0], h, G, 0.8));
  for (const x of [X + out, -X - out]) charts.push(board('iron', bone, [x, y, -Z - out], [x, y, Z + out], [0, 1, 0], h, G, 0.8));
};
hoop(Y0 + 0.024, 0.024, 'body', 0.007);
hoop(Y1 - 0.024, 0.024, 'body', 0.007);
hoop(Y1 + 0.027, 0.023, 'lid', 0.007);
for (const x of [-X - 0.008, X + 0.008]) charts.push(loft('iron', lidPath(x, -0.02).slice(1, -1).map((at) => ({ at, w: G, h: 0.022, skin: LID })), [1, 0, 0], { density: 0.7 }));
for (const x of [-0.3, -0.09, 0.09, 0.3]) for (const [y, s] of [[Y0 + 0.024, B], [Y1 - 0.024, B], [Y1 + 0.027, LID]] as const) rivets.push([[x, y, Z + 0.013], [0, 0, 1], s]);
for (const x of [-1, 1]) for (const z of [-0.18, 0, 0.18]) for (const [y, s] of [[Y0 + 0.024, B], [Y1 - 0.024, B], [Y1 + 0.027, LID]] as const) rivets.push([[x * (X + 0.013), y, z], [x, 0, 0], s]);
for (const [p, d, s] of rivets) charts.push(ball(p, 0.0095, d, s, 'iron', { seg: 5, rings: 3, squash: 0.6 }));
// lock plate and hasp, ring handles
charts.push(board('iron', 'body', [0, 0.38, Z + 0.016], [0, 0.505, Z + 0.016], [1, 0, 0], 0.05, 0.007), board('hole', 'body', [0, 0.415, Z + 0.024], [0, 0.45, Z + 0.024], [1, 0, 0], 0.0055, 0.001));
charts.push(board('iron', 'lid', [0, Y1 - 0.03, Z + 0.029], [0, Y1 + 0.055, Z + 0.029], [1, 0, 0], 0.021, 0.006));
for (const s of [-1, 1]) charts.push(tube(Array.from({ length: 9 }, (_, i) => {
  const a = (i / 8) * Math.PI;
  return { at: [s * (X + 0.022 + Math.sin(a) * 0.012), 0.4 - Math.sin(a) * 0.075, Math.cos(a) * 0.07] as V3, r: 0.0095, skin: B };
}), 5, { piece: 'iron', density: 0.7 }), board('iron', 'body', [s * (X + 0.014), 0.4, -0.085], [s * (X + 0.014), 0.4, 0.085], [0, 1, 0], 0.018, 0.008));

// ---- mouth
const r = rng(5);
const rimPath = (n: number, inset: number): Array<readonly [number, number]> => {
  // from the back left corner around the front to the back right corner: [x, z]
  const [x, z] = [X - inset, Z - inset];
  const total = 2 * (z * 2 - 0.1) + 2 * x;
  return Array.from({ length: n }, (_, i) => {
    let d = ((i + 0.5) / n) * total;
    const side = z * 2 - 0.1;
    if (d < side) return [-x, -z + 0.1 + d] as const;
    d -= side;
    if (d < 2 * x) return [-x + d, z] as const;
    return [x, z - (d - 2 * x)] as const;
  });
};
const N = 24;
const lower: Shape[] = rimPath(N, 0.05).map(([x, z]) => ellipsoid('body', [x, Y1 - 0.018, z], [0.032, 0.028 + r() * 0.012, 0.032], 0.022));
const upper: Shape[] = rimPath(N, 0.052).map(([x, z]) => ellipsoid('lid', [x, Y1 + 0.045, z], [0.034, 0.03 + r() * 0.012, 0.034], 0.022));
// throat and face at the back, stretching between body and lid
const flesh: Shape[] = [
  ellipsoid('body', [0, 0.4, -0.05], [0.345, 0.085, 0.2], 0.05),
  ellipsoid('body', [0, 0.56, -0.19], [0.27, 0.13, 0.045], 0.06),
  ...[-1, 1].flatMap((s) => [
    capsule('body', [s * 0.02, 0.6, -0.14], [s * 0.15, 0.645, -0.15], 0.021, 0.018, 0.02),
    ellipsoid('body', [s * 0.105, 0.6, -0.14], [0.04, 0.022, 0.03], 0.015, [0, 0, s * 0.25], true),
    ellipsoid('body', [s * 0.205, 0.56, -0.145], [0.03, 0.017, 0.025], 0.012, [0, 0, s * 0.25], true),
  ]),
  ellipsoid('body', [0, 0.5, -0.12], [0.12, 0.05, 0.08], 0.03, [0, 0, 0], true),
];
const roof: Shape[] = [ellipsoid('lid', [0, Y1 + 0.13, -0.02], [0.35, 0.085, 0.19], 0.05), ellipsoid('lid', [0, Y1 + 0.03, -0.02], [0.3, 0.11, 0.15], 0.04, [0, 0, 0], true)];
charts.push(
  ...sculpt([...lower, ...flesh], { piece: 'flesh', cell: 0.014, tris: 920, soft: 0.02 }),
  ...sculpt([...upper, ...roof], { piece: 'flesh', cell: 0.0145, tris: 560, soft: 0.02 }),
);
for (const s of [-1, 1]) charts.push(ball([s * 0.1, 0.603, -0.155], 0.026, [s * 0.1, 0.1, 1], B, 'eye', { seg: 8, rings: 6 }), ball([s * 0.2, 0.562, -0.158], 0.019, [s * 0.15, 0.1, 1], B, 'eye', { seg: 7, rings: 5 }));
for (const up of [true, false]) {
  const pts = rimPath(17, 0.056);
  pts.forEach(([x, z], i) => {
    const big = up ? i === 6 || i === 10 : i === 5 || i === 11;
    const l = (big ? 0.115 : 0.052 + r() * 0.028) * (up ? 1 : 0.9);
    const y = up ? Y1 + 0.03 : Y1 - 0.005;
    const from: V3 = [x, y, z];
    const lean: V3 = [-Math.sign(x) * (Math.abs(x) > 0.33 ? 0.02 : 0), 0, z > 0.2 ? 0.012 : 0];
    charts.push(spike(from, add(from, add(lean, [0, up ? -l : l, 0])), big ? 0.0235 : 0.0155, up ? LID : B, 'tooth', { sides: 5, steps: 3, bend: [0, 0, 0.006], tint: r() }));
  });
}
const all = [...TONGUE, TIP];
charts.push(tube(all.map((at, i) => ({ at, r: [0.055, 0.058, 0.056, 0.05, 0.04, 0.026, 0.005][i], flat: 0.45, skin: i === 0 ? ([['tongue0', 1]] as const) : i > 5 ? ([['tongue5', 1]] as const) : ([[`tongue${i - 1}`, 0.5], [`tongue${i}`, 0.5]] as const) })), 8, { piece: 'tongue' }));

// ---- legs
const legs: Shape[] = LEGS.flatMap(([s, m, f]) => [
  capsule(`thigh${s}`, m(hip(f)), m(knee(f)), 0.05, 0.036, 0.02),
  capsule(`shin${s}`, m(knee(f)), m(ankle(f)), 0.036, 0.027, 0.02),
]);
charts.push(...sculpt(legs, { piece: 'leg', cell: 0.012, tris: 360, soft: 0.02 }));
for (const [s, m, f] of LEGS) charts.push(...foot(s, m, ankle(f), { length: 0.14, width: 0.085, toes: 3, thick: 0.02, ankle: 0.027, claw: 0.026, tris: 110, piece: 'leg', out: 0.3 }), spike(m(add(knee(f), [0.01, 0, 0.02])), m(add(knee(f), [0.03, 0.03, 0.055])), 0.013, [[`shin${s}`, 1]], 'claw', { sides: 4 }));

const planks = (p: V3, across: number, dir: V3): Texel => {
  const t = woodTexel(p, dir, [0.47, 0.32, 0.2], [0.2, 0.125, 0.075]);
  const k = across / 0.088;
  const gap = Math.abs(k - Math.round(k)) * 0.088;
  const tone = 0.82 + 0.3 * fbm(Math.floor(k + 0.5) * 7.3, 0.5, 0.5, 1);
  return { ...t, c: mul(t.c, tone * (0.25 + 0.75 * smooth(0.001, 0.006, gap))), h: (t.h ?? 0) - 0.004 * (1 - smooth(0.001, 0.005, gap)) };
};

export const mimic: CreatureSource = {
  id: 'mimic',
  height: 1,
  far: ['skin'],
  bones,
  charts,
  occluders: [fieldOf([...lower, ...flesh]), fieldOf([...upper, ...roof]), fieldOf(legs)],
  aoReach: 0.1,
  glow: [1.5, 0.5, 0.06],
  paint: ({ piece, p, n }) => {
    if (piece === 'woodX') return planks(p, p[1] - Y0 - 0.044 + 0.088, [1, 0, 0]);
    if (piece === 'woodZ') return planks(p, p[1] - Y0 - 0.044 + 0.088, [0, 0, 1]);
    if (piece === 'lid') return planks(p, Math.atan2(p[1] - Y1, p[2]) * 0.26, [1, 0, 0]);
    if (piece === 'lidEnd') return planks(p, p[1] - Y1 - 0.02, [0, 0, 1]);
    if (piece === 'iron') return ironTexel(p, 0.62);
    if (piece === 'hole') return { c: [0.02, 0.015, 0.01], rough: 1 };
    if (piece === 'leg') return scaleTexel(p, [0.4, 0.37, 0.31], [0.2, 0.18, 0.15], 0.02);
    const f = fbm(p[0] * 26, p[1] * 26, p[2] * 26, 4);
    const vein = smooth(0.86, 0.98, 1 - Math.abs(Math.sin(p[0] * 38 + Math.sin(p[1] * 41 + p[2] * 29) * 1.7)));
    if (piece === 'tongue') return { c: mul(mix3([0.42, 0.11, 0.2], [0.62, 0.24, 0.33], smooth(-0.3, 0.8, n[1]) * (0.5 + f)), 0.85 + f * 0.25), rough: 0.22, h: f * 0.003 };
    const deep = smooth(0.1, -0.17, p[2]) * smooth(X - 0.03, X - 0.12, Math.abs(p[0]));
    const gum: Texel = { c: mul(mix3([0.62, 0.27, 0.34], [0.46, 0.14, 0.22], vein * 0.6 + f * 0.4), 0.8 + f * 0.35), rough: 0.27, h: f * 0.003 };
    return blend(gum, { c: mul([0.3, 0.08, 0.13], 0.7 + f * 0.6), rough: 0.35, h: f * 0.004 }, deep * 0.85);
  },
  swatches: {
    iron: (u, v) => ironTexel([u * 0.05 + 2, v * 0.05, 0.3], 0.55),
    tooth: hornSwatch([0.62, 0.47, 0.3], [0.93, 0.87, 0.7]),
    claw: hornSwatch([0.26, 0.23, 0.19], [0.11, 0.1, 0.09]),
    eye: (u, v) => ({ ...eyeSwatch([1, 0.9, 0.5], [1, 0.55, 0.1], [0.5, 0.15, 0.04], 0.12, 0.36)(u, v), glow: v < 0.36 ? 1 : 0.15 }),
  },
};
