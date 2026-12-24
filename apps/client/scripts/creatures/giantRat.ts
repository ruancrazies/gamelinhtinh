/** Chuột khổng lồ: hunched, mangy, bare paws and tail. Proportions read off the approved concept sheet. */
import type { CreatureSource, Texel } from '../lib/creature/bake.ts';
import {
  add, ball, capsule, clamp, ellipsoid, fbm, fieldOf, gradient, mirror, mix3, mul, noise, norm, rng, sculpt, skinFrom, smooth, spike, streaks, tube,
  type BoneDef, type Chart, type Shape, type V3,
} from '../lib/creature/sculpt.ts';

const both = (name: string, parent: string, at: V3): BoneDef[] => {
  const side = (s: string): string => (/^(arm|forearm|hand|thigh|shin|foot|ear)$/.test(parent) ? parent + s : parent);
  return [
    { name: `${name}L`, parent: side('L'), at },
    { name: `${name}R`, parent: side('R'), at: mirror(at) },
  ];
};

/** The head is modelled at neutral size, then enlarged about the neck. */
const HEAD = 1.3;
const NECK: V3 = [0, 0.415, 0.2];
const hp = (p: V3): V3 => add(NECK, mul([p[0], p[1] - 0.42, p[2] - 0.2], HEAD));
const hEll = (bone: string, c: V3, size: V3, k: number, rot?: V3, carve?: boolean): Shape => ellipsoid(bone, hp(c), mul(size, HEAD), k * HEAD, rot, carve);
const hCap = (bone: string, a: V3, b: V3, ra: number, rb: number, k: number): Shape => capsule(bone, hp(a), hp(b), ra * HEAD, rb * HEAD, k * HEAD);

const TAIL: V3[] = [[0, 0.3, -0.37], [0, 0.2, -0.45], [0, 0.1, -0.53], [0.01, 0.045, -0.64], [0.03, 0.026, -0.77], [0.02, 0.02, -0.9], [-0.03, 0.014, -1.03]];

const bones: BoneDef[] = [
  { name: 'root', parent: null, at: [0, 0, 0] },
  { name: 'hips', parent: 'root', at: [0, 0.38, -0.24] },
  { name: 'spine', parent: 'hips', at: [0, 0.42, -0.1] },
  { name: 'chest', parent: 'spine', at: [0, 0.4, 0.05] },
  { name: 'neck', parent: 'chest', at: [0, 0.42, 0.15] },
  { name: 'head', parent: 'neck', at: [0, 0.42, 0.23] },
  { name: 'jaw', parent: 'head', at: hp([0, 0.362, 0.27]) },
  ...both('ear', 'head', hp([0.066, 0.47, 0.235])),
  ...both('arm', 'chest', [0.085, 0.31, 0.04]),
  ...both('forearm', 'arm', [0.112, 0.19, 0.01]),
  ...both('hand', 'forearm', [0.112, 0.07, 0.05]),
  ...both('thigh', 'hips', [0.1, 0.32, -0.27]),
  ...both('shin', 'thigh', [0.145, 0.2, -0.17]),
  ...both('foot', 'shin', [0.15, 0.095, -0.32]),
  ...TAIL.slice(0, 6).map((at, i): BoneDef => ({ name: `tail${i}`, parent: i ? `tail${i - 1}` : 'hips', at })),
];

const pair = (make: (side: 'L' | 'R', m: (p: V3) => V3) => Shape[]): Shape[] => [...make('L', (p) => p), ...make('R', mirror)];

const body: Shape[] = [
  // hunched back: rump, high middle, deep chest
  ellipsoid('hips', [0, 0.375, -0.27], [0.148, 0.155, 0.155], 0.02),
  ellipsoid('spine', [0, 0.425, -0.07], [0.165, 0.17, 0.2], 0.08, [0.1, 0, 0]),
  ellipsoid('chest', [0, 0.395, 0.06], [0.15, 0.16, 0.155], 0.08),
  ellipsoid('spine', [0, 0.32, -0.08], [0.12, 0.1, 0.2], 0.06),
  capsule('neck', [0, 0.425, 0.12], [0, 0.42, 0.24], 0.125, 0.1, 0.06),
  // skull, muzzle, cheeks
  hEll('head', [0, 0.422, 0.25], [0.072, 0.062, 0.092], 0.04),
  hCap('head', [0, 0.41, 0.3], [0, 0.37, 0.414], 0.052, 0.022, 0.04),
  hEll('head', [0, 0.357, 0.424], [0.0145, 0.012, 0.012], 0.01),
  ...pair((_, m) => [
    hEll('head', m([0.04, 0.39, 0.285]), [0.036, 0.04, 0.055], 0.03),
    hEll('head', m([0.016, 0.352, 0.396]), [0.02, 0.018, 0.036], 0.015),
    // brow ridge over a sunken eye
    hEll('head', m([0.043, 0.447, 0.3]), [0.026, 0.014, 0.036], 0.012, m([0.45, 0.25, 0]) as V3),
    hEll('head', m([0.056, 0.422, 0.318]), [0.016, 0.015, 0.017], 0.01, [0, 0, 0], true),
  ]),
  // front legs
  ...pair((s, m) => [
    ellipsoid(`arm${s}`, m([0.095, 0.33, 0.045]), [0.062, 0.095, 0.075], 0.04),
    capsule(`arm${s}`, m([0.1, 0.28, 0.04]), m([0.114, 0.19, 0.012]), 0.062, 0.046, 0.035),
    capsule(`forearm${s}`, m([0.114, 0.19, 0.012]), m([0.112, 0.075, 0.05]), 0.045, 0.026, 0.025),
  ]),
  // haunches
  ...pair((s, m) => [
    ellipsoid(`thigh${s}`, m([0.108, 0.3, -0.245]), [0.07, 0.12, 0.105], 0.045, [0.35, 0, 0]),
    capsule(`thigh${s}`, m([0.12, 0.27, -0.22]), m([0.145, 0.2, -0.175]), 0.07, 0.048, 0.04),
    capsule(`shin${s}`, m([0.145, 0.2, -0.18]), m([0.15, 0.1, -0.315]), 0.045, 0.021, 0.025),
  ]),
  capsule('tail0', [0, 0.33, -0.34], [0, 0.27, -0.405], 0.045, 0.027, 0.035),
];
/** Shaggy silhouette. */
const shag = (x: number, y: number, z: number): number => (z > 0.26 || y < 0.17 ? 0 : (fbm(x * 26, y * 26 + 4, z * 13, 3) - 0.5) * 0.024 * smooth(0.17, 0.28, y) * smooth(0.26, 0.16, z));

const jaw: Shape[] = [
  hCap('jaw', [0, 0.352, 0.27], [0, 0.312, 0.375], 0.034, 0.016, 0.02),
  hEll('jaw', [0, 0.353, 0.3], [0.03, 0.02, 0.05], 0.02),
];

const paw = (s: 'L' | 'R', m: (p: V3) => V3, hind: boolean): { shapes: Shape[]; claws: Array<[V3, V3]> } => {
  const bone = `${hind ? 'foot' : 'hand'}${s}`;
  const ankle: V3 = hind ? [0.15, 0.1, -0.318] : [0.112, 0.08, 0.05];
  const heel: V3 = hind ? [0.153, 0.032, -0.27] : [0.115, 0.028, 0.07];
  const ball0: V3 = hind ? [0.158, 0.022, -0.2] : [0.118, 0.022, 0.1];
  const shapes: Shape[] = [capsule(bone, m(ankle), m(heel), 0.022, 0.022, 0.015), capsule(bone, m(heel), m(ball0), 0.023, 0.026, 0.015)];
  const claws: Array<[V3, V3]> = [];
  for (let i = 0; i < 4; i++) {
    const a = (i - 1.5) * 0.4 + 0.1;
    const dir: V3 = [Math.sin(a), 0, Math.cos(a)];
    const reach = (hind ? 0.062 : 0.056) * (1 - Math.abs(i - 1.5) * 0.07);
    const from = add(ball0, [Math.sin(a) * 0.02, 0, 0]);
    const knuckle = add(add(from, mul(dir, reach * 0.55)), [0, 0.006, 0]);
    const tip = add(add(from, mul(dir, reach)), [0, -0.009, 0]);
    shapes.push(capsule(bone, m(from), m(knuckle), 0.013, 0.0115, 0.008), capsule(bone, m(knuckle), m(tip), 0.0115, 0.009, 0.005));
    claws.push([m(add(tip, [0, 0.002, 0])), m(add(add(tip, mul(dir, 0.027)), [0, -0.012, 0]))]);
  }
  return { shapes, claws };
};

const ear = (s: 'L' | 'R', m: (p: V3) => V3): Shape[] => {
  const tilt = m([0.1, 0, 0]);
  const yaw = s === 'L' ? 0.5 : -0.5;
  const lean = s === 'L' ? -0.5 : 0.5;
  return [
    hEll(`ear${s}`, m([0.098, 0.505, 0.215]), [0.047, 0.057, 0.0105], 0.01, [tilt[0], yaw, lean]),
    hEll(`ear${s}`, m([0.103, 0.508, 0.226]), [0.037, 0.047, 0.012], 0.006, [tilt[0], yaw, lean], true),
    // torn notches
    hEll(`ear${s}`, m([0.146, 0.522, 0.21]), [0.017, 0.009, 0.04], 0.002, [0, 0, 0.4], true),
    hEll(`ear${s}`, m([0.118, 0.566, 0.21]), [0.008, 0.017, 0.04], 0.002, [0, 0, 0], true),
  ];
};

const bodyField = fieldOf(body, shag);
const charts: Chart[] = [
  ...sculpt(body, { piece: 'body', cell: 0.0095, tris: 2500, soft: 0.022, bump: shag }),
  ...sculpt(jaw, { piece: 'jaw', cell: 0.006, tris: 170, soft: 0.02 }),
];
for (const [s, m] of [['L', (p: V3) => p], ['R', mirror]] as const) {
  charts.push(...sculpt(ear(s, m), { piece: 'ear', cell: 0.004, tris: 170, soft: 0.02, density: 1.2 }));
  for (const hind of [false, true]) {
    const { shapes, claws } = paw(s, m, hind);
    charts.push(...sculpt(shapes, { piece: 'paw', cell: 0.0042, tris: 260, soft: 0.02, density: 1.1 }));
    for (const [a, b] of claws) charts.push(spike(a, b, 0.0062, [[`${hind ? 'foot' : 'hand'}${s}`, 1]], 'claw', { sides: 4 }));
  }
}
// tail: ringed, two rings per bone
charts.push(
  tube(
    TAIL.flatMap((at, i) => {
      const next = TAIL[i + 1];
      const r = (t: number): number => 0.03 * Math.pow(1 - t / 6.4, 0.75) + 0.002;
      const here = `tail${Math.min(i, 5)}`;
      const ring = { at, r: r(i), skin: i ? ([[here, 0.5], [`tail${i - 1}`, 0.5]] as const) : ([['tail0', 1]] as const) };
      return next ? [ring, { at: mix3(at, next, 0.5), r: r(i + 0.5), skin: [[here, 1]] as const }] : [ring];
    }),
    8,
    { piece: 'tail', density: 0.8 },
  ),
);
// teeth: long yellow incisors above and below
for (const x of [-0.0072, 0.0072]) {
  charts.push(spike(hp([x, 0.345, 0.412]), hp([x * 0.9, 0.296, 0.416]), 0.0111, [['head', 1]], 'tooth', { sides: 4, bend: [0, 0, 0.006], steps: 2, tint: x > 0 ? 0.3 : 0.6 }));
  charts.push(spike(hp([x, 0.318, 0.368]), hp([x * 0.9, 0.345, 0.388]), 0.0097, [['jaw', 1]], 'tooth', { sides: 4, bend: [0, 0, 0.004], steps: 2, tint: x > 0 ? 0.5 : 0.8 }));
}
for (const side of [1, -1]) {
  charts.push(ball(hp([side * 0.0525, 0.4225, 0.3125]), 0.0165, [side * 0.75, 0.1, 0.65], [['head', 1]], 'eye', { seg: 10, rings: 6 }));
  const rnd = rng(side > 0 ? 5 : 6);
  for (let i = 0; i < 6; i++) {
    const a = hp([side * 0.032, 0.352 + (i % 3) * 0.008, 0.388 - (i >> 1) * 0.008]);
    charts.push(spike(a, add(a, [side * (0.09 + rnd() * 0.03), -0.012 + (i % 3) * 0.024, -0.035 + rnd() * 0.02]), 0.0011, [['head', 1]], 'whisker'));
  }
}
// tufts along the spine, neck and haunches break up the outline
const rnd = rng(77);
const skinShapes = body;
for (let i = 0, made = 0; i < 1600 && made < 340; i++) {
  const z = -0.43 + rnd() * 0.68;
  const a = (rnd() - 0.5) * 2;
  const spread = a * Math.abs(a) * 2.3;
  // march from outside onto the fur
  const dir = norm([Math.sin(spread), Math.cos(spread), 0]);
  let t = 0.4;
  const from: V3 = [0, 0.38, z];
  for (let k = 0; k < 40; k++) t -= Math.max(0.0005, bodyField(...(add(from, mul(dir, t)) as [number, number, number])) * 0.8);
  if (t < 0.05) continue;
  const p = add(from, mul(dir, t));
  if (p[1] < 0.2 || bald(p) > 0.5) continue;
  const n = gradient(bodyField, p);
  const back = norm(add([0, -0.12, -1], mul(n, 0.35 + rnd() * 0.3 + 0.55 * smooth(0.44, 0.56, p[1]))));
  const l = (0.05 + rnd() * 0.05) * (0.45 + 0.55 * smooth(0.27, 0.08, z));
  charts.push(spike(add(p, mul(n, -0.004)), add(p, mul(back, l)), 0.013, skinFrom(skinShapes, p, 0.022), 'tuft', { tint: rnd(), flat: 0.25, normal: norm(add(n, mul(back, 0.4))) }));
  made++;
}

/** Mangy patches: 0 = fur, 1 = bare skin. */
function bald(p: V3): number {
  const v = fbm(p[0] * 17 + 3.1, p[1] * 13 + 8.4, p[2] * 13 + 1.7, 3) + (noise(p[0] * 150, p[1] * 60, p[2] * 60) - 0.5) * 0.12;
  return 0.75 * smooth(0.6, 0.7, v) * smooth(0.2, 0.12, p[2]) * smooth(0.22, 0.28, p[1]);
}

const skinTone = (p: V3): V3 => mix3([0.66, 0.5, 0.47], [0.52, 0.37, 0.35], fbm(p[0] * 40, p[1] * 40, p[2] * 40, 3));

function fur(p: V3, n: V3): Texel {
  // Hair lies backwards and slightly down: noise stretched along that direction
  const flow = norm(p[2] > 0.27 ? [0, 0.3, -1] : [0, -0.35, -1]);
  const tangent = norm(add(flow, mul(n, -(flow[0] * n[0] + flow[1] * n[1] + flow[2] * n[2]))));
  const strand = streaks(p, tangent, 300, 0.022) * 0.6 + streaks(p, tangent, 110, 0.04, 5) * 0.4;
  const back = smooth(0.36, 0.56, p[1]);
  const base = mix3([0.47, 0.435, 0.4], [0.345, 0.32, 0.29], back);
  const c = mix3(mul(base, 0.62), mul(base, 1.42), clamp(strand * 1.5 - 0.25));
  const blotch = 0.86 + 0.28 * fbm(p[0] * 9, p[1] * 9, p[2] * 9, 2);
  return { c: mul(c, blotch), rough: 0.93, h: strand * 0.0042 };
}

function skin(p: V3, wrinkle: number): Texel {
  const f = fbm(p[0] * 90, p[1] * 90, p[2] * 90, 3);
  return { c: mul(skinTone(p), 0.85 + f * 0.3), rough: 0.62, h: f * 0.0012 + wrinkle };
}

const blend = (a: Texel, b: Texel, t: number): Texel => ({
  c: mix3(a.c, b.c, t),
  rough: a.rough + (b.rough - a.rough) * t,
  h: (a.h ?? 0) + ((b.h ?? 0) - (a.h ?? 0)) * t,
});

export const giantRat: CreatureSource = {
  id: 'giant_rat',
  height: 0.6,
  far: ['skin'],
  bones,
  charts,
  occluders: [bodyField, fieldOf(jaw)],
  aoReach: 0.075,
  paint: ({ piece, p, n, uv }) => {
    if (piece === 'tail') {
      const ring = Math.abs(Math.sin(uv[1] * 260));
      const t = skin(p, ring * 0.0016);
      return { ...t, c: mul(t.c, 0.72 + ring * 0.33) };
    }
    if (piece === 'paw') {
      const t = skin(p, Math.abs(Math.sin(p[2] * 300)) * 0.0006);
      return { ...t, c: mul(t.c, 0.72 + smooth(0, 0.04, p[1]) * 0.3) };
    }
    if (piece === 'ear') {
      const inside = smooth(0.1, 0.5, n[2]);
      return blend(fur(p, n), skin(p, 0), 0.45 + inside * 0.55);
    }
    // body and jaw; the head's features are placed in its own neutral-size space
    const h = p[2] > 0.24 ? add([0, 0.42, 0.2], mul(add(p, mul(NECK, -1)), 1 / HEAD)) : p;
    const nose = smooth(0.0185, 0.0145, Math.hypot(h[0], (h[1] - 0.359) * 1.25, h[2] - 0.432));
    const nostril = smooth(0.0045, 0.002, Math.hypot(Math.abs(h[0]) - 0.0065, h[1] - 0.357, (h[2] - 0.435) * 0.6));
    const lips = piece === 'jaw' ? smooth(0.2, 0.7, n[1]) : smooth(0.33, 0.4, h[2]) * smooth(-0.35, -0.8, n[1]);
    const muzzle = smooth(0.36, 0.42, h[2]) * 0.5;
    const wrists = smooth(0.135, 0.095, p[1]);
    const bare = Math.max(bald(p), muzzle, wrists);
    let t = blend(fur(p, n), skin(p, 0), bare);
    // darker rim where the fur gives way to skin
    const rim = 1 - Math.abs(bald(p) - 0.5) * 2;
    if (rim > 0) t = { ...t, c: mul(t.c, 1 - rim * 0.25) };
    if (lips > 0) t = blend(t, { c: [0.33, 0.12, 0.12], rough: 0.4 }, lips * 0.9);
    if (nose > 0) t = blend(t, { c: [0.58, 0.36, 0.34], rough: 0.38 }, nose);
    t = { ...t, c: mul(t.c, 1 - nostril * 0.85) };
    const socket = Math.min(...[1, -1].map((s) => Math.hypot(h[0] - s * 0.054, h[1] - 0.4225, h[2] - 0.314)));
    return { ...t, c: mul(t.c, 0.35 + 0.65 * smooth(0.014, 0.026, socket)) };
  },
  swatches: {
    claw: (_, v) => ({ c: mix3([0.3, 0.22, 0.17], [0.66, 0.57, 0.44], v), rough: 0.4 }),
    tooth: (u, v) => ({ c: mul(mix3([0.6, 0.4, 0.16], [0.9, 0.79, 0.5], smooth(0, 0.6, v)), 0.9 + u * 0.15), rough: 0.3 }),
    whisker: () => ({ c: [0.62, 0.58, 0.52], rough: 0.7 }),
    tuft: (u, v) => ({ c: mul(mix3([0.29, 0.265, 0.24], [0.5, 0.46, 0.41], v), 0.7 + u * 0.5), rough: 0.95 }),
    eye: (_, v) => ({ c: v < 0.2 ? [0.012, 0.01, 0.01] : v < 0.33 ? [0.24, 0.13, 0.06] : [0.05, 0.035, 0.03], rough: 0.06 }),
  },
};
