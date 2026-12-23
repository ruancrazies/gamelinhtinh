/** Nhện khổng lồ: brown chitin, bristles, eight amber eyes, a swollen abdomen above the head. */
import type { CreatureSource, Texel } from '../lib/creature/bake.ts';
import {
  add, ball, capsule, clamp, ellipsoid, fbm, fieldOf, gradient, mirror, mix3, mul, noise, norm, rng, sculpt, smooth, spike, sub, tube,
  type BoneDef, type Chart, type Field, type Ring, type Shape, type SkinWeight, type V3,
} from '../lib/creature/sculpt.ts';

const BODY: V3 = [0, 0.7, 0.14];
const ABDOMEN: V3 = [0, 0.845, -0.49];
/** Hip and foot of each leg on the left side, front to back. */
const LEGS: ReadonlyArray<readonly [hip: V3, foot: V3]> = [
  [[0.15, 0.62, 0.29], [0.52, 0, 1.1]],
  [[0.19, 0.61, 0.2], [0.98, 0, 0.6]],
  [[0.19, 0.61, 0.08], [1.0, 0, -0.28]],
  [[0.15, 0.62, -0.02], [0.66, 0, -0.98]],
];
const SIDES = [['L', (p: V3): V3 => p], ['R', mirror]] as const;

const legPoints = (i: number): V3[] => {
  const [hip, foot] = LEGS[i];
  const at = (t: number, y: number): V3 => [hip[0] + (foot[0] - hip[0]) * t, y, hip[2] + (foot[2] - hip[2]) * t];
  return [hip, at(0.36, [0.9, 0.86, 0.88, 0.95][i]), at(0.83, 0.25), foot];
};

const bones: BoneDef[] = [
  { name: 'root', parent: null, at: [0, 0, 0] },
  { name: 'body', parent: 'root', at: BODY },
  { name: 'abdomen', parent: 'body', at: [0, 0.71, -0.13] },
  ...SIDES.flatMap(([s, m]): BoneDef[] => [
    { name: `fang${s}`, parent: 'body', at: m([0.052, 0.64, 0.42]) },
    { name: `palp${s}`, parent: 'body', at: m([0.12, 0.62, 0.37]) },
  ]),
  ...SIDES.flatMap(([s, m]) =>
    LEGS.flatMap((_, i): BoneDef[] => {
      const p = legPoints(i);
      return [
        { name: `leg${i}${s}`, parent: 'body', at: m(p[0]) },
        { name: `knee${i}${s}`, parent: `leg${i}${s}`, at: m(p[1]) },
        { name: `ankle${i}${s}`, parent: `knee${i}${s}`, at: m(p[2]) },
      ];
    }),
  ),
];

const head: Shape[] = [
  ellipsoid('body', [0, 0.7, 0.1], [0.215, 0.135, 0.235], 0.02),
  // raised head with the eyes
  ellipsoid('body', [0, 0.735, 0.3], [0.13, 0.105, 0.125], 0.07),
  ellipsoid('body', [0, 0.62, 0.12], [0.17, 0.08, 0.2], 0.05),
  capsule('body', [0, 0.71, -0.08], [0, 0.72, -0.2], 0.07, 0.06, 0.04),
  // hip sockets
  ...SIDES.flatMap(([, m]) => LEGS.map(([hip]) => ellipsoid('body', m([hip[0] * 0.93, hip[1], hip[2]]), [0.062, 0.055, 0.058], 0.018))),
];
const abdomen: Shape[] = [
  ellipsoid('abdomen', ABDOMEN, [0.315, 0.33, 0.4], 0.02, [0.12, 0, 0]),
  ellipsoid('abdomen', [0, 0.76, -0.24], [0.17, 0.15, 0.16], 0.08),
  ellipsoid('abdomen', [0, 0.66, -0.8], [0.09, 0.07, 0.09], 0.09),
];
const jaws = SIDES.map(([s, m]): Shape[] => [
  ellipsoid(`fang${s}`, m([0.053, 0.6, 0.43]), [0.05, 0.095, 0.058], 0.01, [-0.15, 0, 0]),
  ellipsoid(`fang${s}`, m([0.05, 0.52, 0.442]), [0.034, 0.045, 0.036], 0.03),
]);

const headField = fieldOf(head);
const abdomenField = fieldOf(abdomen);
const jawField = fieldOf(jaws.flat());

const charts: Chart[] = [
  ...sculpt(head, { piece: 'head', cell: 0.014, tris: 850, soft: 0.02 }),
  ...sculpt(abdomen, { piece: 'abdomen', cell: 0.022, tris: 800, soft: 0.02, density: 0.8 }),
  ...jaws.flatMap((j) => sculpt(j, { piece: 'jaw', cell: 0.009, tris: 110, soft: 0.02 })),
];

/** Every place two leg segments meet: painted lighter, like the soft skin between plates. */
const joints: V3[] = [];
const segment = (a: V3, b: V3, ra: number, rb: number, bone: string, from: SkinWeight): Ring[] => {
  joints.push(a);
  const own: SkinWeight = [[bone, 1]];
  return [
    { at: mix3(a, b, 0.02), r: ra * 0.74, skin: from },
    { at: mix3(a, b, 0.14), r: ra * 1.08, skin: own },
    { at: mix3(a, b, 0.55), r: (ra + rb) / 2, skin: own },
    { at: mix3(a, b, 0.9), r: rb * 1.16, skin: own },
  ];
};
const rnd = rng(12);
const bristle = (a: V3, dir: V3, l: number, skin: SkinWeight): void => void charts.push(spike(a, add(a, mul(dir, l)), 0.0042, skin, 'bristle', { tint: rnd() }));

for (const [s, m] of SIDES) {
  LEGS.forEach((_, i) => {
    const [hip, knee, ankle, foot] = legPoints(i).map(m);
    const [b0, b1, b2] = [`leg${i}${s}`, `knee${i}${s}`, `ankle${i}${s}`];
    const patella = mix3(knee, ankle, 0.2);
    const meta = mix3(ankle, foot, 0.62);
    const rings = [
      ...segment(hip, knee, 0.05, 0.047, b0, [['body', 0.5], [b0, 0.5]]),
      ...segment(knee, patella, 0.052, 0.045, b1, [[b0, 0.5], [b1, 0.5]]).filter((_r, k) => k !== 2),
      ...segment(patella, ankle, 0.045, 0.033, b1, [[b1, 1]]),
      ...segment(ankle, meta, 0.032, 0.024, b2, [[b1, 0.5], [b2, 0.5]]).filter((_r, k) => k !== 2),
      ...segment(meta, add(foot, [0, 0.022, 0]), 0.021, 0.015, b2, [[b2, 1]]).filter((_r, k) => k !== 2),
    ];
    charts.push(tube(rings, 7, { piece: 'leg', density: 0.75 }));
    const out = norm([foot[0] - ankle[0], 0, foot[2] - ankle[2]]);
    const side: V3 = [out[2], 0, -out[0]];
    for (const k of [-1, 1]) {
      const root = add(foot, [0, 0.022, 0]);
      charts.push(spike(root, add(root, add(mul(out, 0.05), add(mul(side, k * 0.026), [0, -0.02, 0]))), 0.011, [[b2, 1]], 'claw', { sides: 4, bend: [0, 0.01, 0], steps: 2 }));
    }
    for (const [a, b, n, bone, r] of [[hip, knee, 6, b0, 0.045], [patella, ankle, 11, b1, 0.037], [ankle, meta, 4, b2, 0.026]] as const) {
      const t = norm(sub(b, a));
      for (let k = 0; k < n; k++) {
        const ang = rnd() * Math.PI * 2;
        const u = norm([t[2], 0, -t[0]]);
        const v = norm([-t[0] * t[1], t[0] * t[0] + t[2] * t[2], -t[2] * t[1]]);
        const n3 = add(mul(u, Math.cos(ang)), mul(v, Math.sin(ang)));
        bristle(add(mix3(a, b, 0.15 + (k + rnd() * 0.7) / n * 0.8), mul(n3, r * 0.8)), norm(add(n3, mul(t, 0.9))), 0.05 + rnd() * 0.035, [[bone, 1]]);
      }
    }
  });
  // feelers
  const palp = [m([0.12, 0.62, 0.37]), m([0.17, 0.66, 0.49]), m([0.165, 0.53, 0.58]), m([0.135, 0.42, 0.59])];
  const b: SkinWeight = [[`palp${s}`, 1]];
  charts.push(
    tube(
      [
        ...segment(palp[0], palp[1], 0.033, 0.03, `palp${s}`, [['body', 0.5], [`palp${s}`, 0.5]]),
        ...segment(palp[1], palp[2], 0.031, 0.026, `palp${s}`, b),
        ...segment(palp[2], palp[3], 0.025, 0.018, `palp${s}`, b),
      ],
      6,
      { piece: 'leg', density: 0.75 },
    ),
  );
  charts.push(spike(palp[3], m([0.115, 0.375, 0.56]), 0.013, b, 'claw', { sides: 4 }));
  // fang: thick, black, curving inwards and back
  charts.push(spike(m([0.05, 0.515, 0.45]), m([0.022, 0.38, 0.415]), 0.024, [[`fang${s}`, 1]], 'fang', { sides: 6, bend: [0, 0, 0.032], steps: 4 }));
  charts.push(spike(m([0.028, 0.63, -0.84]), m([0.036, 0.575, -0.915]), 0.02, [['abdomen', 1]], 'claw', { sides: 5 }));
}

const surface = (f: Field, from: V3, dir: V3): V3 => {
  let p = from;
  for (let i = 0; i < 60; i++) p = add(p, mul(dir, Math.max(-0.02, f(p[0], p[1], p[2])) * 0.8));
  return p;
};
// eight eyes in two rows
for (const side of [1, -1]) {
  for (const [x, y, r] of [[0.03, 0.772, 0.017], [0.075, 0.785, 0.013], [0.028, 0.728, 0.015], [0.07, 0.74, 0.012]] as const) {
    const p = surface(headField, [side * x, y, 0.6], [0, 0, -1]);
    const n = gradient(headField, p);
    charts.push(ball(add(p, mul(n, r * 0.25)), r, n, [['body', 1]], 'eye', { seg: 7, rings: 4, material: 'eye' }));
  }
}
for (let i = 0; i < 90; i++) {
  const dir = norm([(rnd() - 0.5) * 2, rnd() * 1.5 - 0.35, (rnd() - 0.6) * 2]);
  const p = surface(abdomenField, add(ABDOMEN, mul(dir, 0.8)), mul(dir, -1));
  if (p[2] > -0.22) continue;
  const n = gradient(abdomenField, p);
  bristle(add(p, mul(n, -0.004)), norm(add(n, [0, 0.1, -0.9])), 0.06 + rnd() * 0.04, [['abdomen', 1]]);
}

const chitin = (p: V3, base: V3): Texel => {
  const blotch = fbm(p[0] * 9, p[1] * 9, p[2] * 9, 4);
  const grain = fbm(p[0] * 70, p[1] * 70, p[2] * 70, 3);
  return { c: mul(base, 0.55 + blotch * 0.65 + grain * 0.3), rough: 0.36 + grain * 0.3, h: grain * 0.0035 };
};
const BROWN: V3 = [0.285, 0.215, 0.172];

export const giantSpider: CreatureSource = {
  id: 'giant_spider',
  height: 1.2,
  far: ['skin'],
  bones,
  charts,
  occluders: [headField, abdomenField, jawField],
  aoReach: 0.14,
  materials: { eye: { color: [0.4, 0.12, 0.01], emissive: [0.62, 0.17, 0.012], rough: 0.12 } },
  paint: ({ piece, p, n }) => {
    if (piece === 'leg') {
      const near = Math.min(...joints.map((j) => Math.hypot(p[0] - j[0], p[1] - j[1], p[2] - j[2])));
      const t = chitin(p, BROWN);
      const rim = smooth(0.062, 0.05, near) * smooth(0.026, 0.045, near);
      const crease = smooth(0.034, 0.02, near);
      return { ...t, c: mul(mix3(t.c, [0.45, 0.33, 0.25], rim * 0.55), 1 - crease * 0.55) };
    }
    if (piece === 'jaw') {
      const t = chitin(p, [0.26, 0.125, 0.095]);
      return { ...t, c: mul(t.c, 0.7 + smooth(0.5, 0.66, p[1]) * 0.45), rough: 0.25 };
    }
    if (piece === 'abdomen') {
      const t = chitin(p, [0.24, 0.18, 0.148]);
      // broken red bands mirrored about the spine, strongest on the back
      const [x, z] = [Math.abs(p[0]), p[2] + 0.49];
      const wob = (fbm(x * 8 + 2, p[1] * 8, z * 8, 3) - 0.5) * 0.2;
      const band = Math.max(...[-0.24, -0.09, 0.06, 0.19].map((c) => smooth(0.04, 0.016, Math.abs(z + x * 0.55 - c + wob))));
      const mark = band * smooth(0.02, 0.07, x) * smooth(0.36, 0.24, x) * smooth(-0.35, 0.1, n[1]) * smooth(0.28, 0.42, noise(x * 24, p[1] * 24, z * 24));
      const spine = smooth(0.02, 0.006, x + wob * 0.05) * smooth(0.2, 0.7, n[1]);
      return { ...t, c: mul(mix3(t.c, [0.36, 0.06, 0.055], mark * 0.85), 1 - spine * 0.35), h: (t.h ?? 0) - spine * 0.004 };
    }
    // carapace: grooves fanning out from a pit in the middle
    const t = chitin(p, BROWN);
    const [dx, dz] = [p[0], p[2] - 0.04];
    const r = Math.hypot(dx, dz);
    const ray = Math.pow(Math.abs(Math.cos(Math.atan2(dx, dz) * 4)), 14) * smooth(0.02, 0.06, r) * smooth(0.24, 0.15, r) * smooth(0.1, 0.5, n[1]);
    const pit = smooth(0.035, 0.01, r) * smooth(0.3, 0.7, n[1]);
    const edge = smooth(0.62, 0.6, p[1]) * 0.35;
    return { ...t, c: mul(t.c, clamp(1.08 - ray * 0.45 - pit * 0.6 - edge)), h: (t.h ?? 0) - ray * 0.008 - pit * 0.008 };
  },
  swatches: {
    claw: (_, v) => ({ c: mix3([0.17, 0.12, 0.1], [0.05, 0.04, 0.035], v), rough: 0.3 }),
    fang: (_, v) => ({ c: mix3([0.2, 0.08, 0.06], [0.035, 0.025, 0.025], smooth(0, 0.4, v)), rough: 0.16 }),
    bristle: (u, v) => ({ c: mul(mix3([0.13, 0.09, 0.07], [0.33, 0.25, 0.19], v), 0.8 + u * 0.4), rough: 0.8 }),
    eye: () => ({ c: [0.9, 0.5, 0.1], rough: 0.2 }),
  },
};
