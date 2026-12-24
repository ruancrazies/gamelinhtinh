/** Nhện khổng lồ: black glossy chitin, a blistered red abdomen, a pale ruff and legs that end in glowing green sickles. */
import type { CreatureSource, Texel } from '../lib/creature/bake.ts';
import { loft } from '../lib/creature/kit.ts';
import {
  add, ball, capsule, clamp, cross, ellipsoid, fbm, fieldOf, gradient, mirror, mix3, mul, norm, rng, sculpt, smooth, spike, sub, tube,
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
  return [hip, at(0.36, [0.9, 0.86, 0.88, 0.95][i]), at(0.68, 0.45), foot];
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
  // blisters over the back
  ...Array.from({ length: 21 }, (_, i): Shape => {
    const a = i * 2.4;
    const up = 1 - (i + 0.5) / 24;
    const r = Math.sqrt(1 - up * up);
    const s = 0.075 + 0.035 * ((i * 0.618) % 1);
    return ellipsoid('abdomen', add(ABDOMEN, [Math.sin(a) * r * 0.285, up * 0.3, Math.cos(a) * r * 0.36]), [s, s, s], 0.022);
  }),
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
  ...sculpt(abdomen, { piece: 'abdomen', cell: 0.02, tris: 1150, soft: 0.02, density: 0.8 }),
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
    const rings: Ring[] = [
      ...segment(hip, knee, 0.05, 0.047, b0, [['body', 0.5], [b0, 0.5]]),
      ...segment(knee, patella, 0.052, 0.045, b1, [[b0, 0.5], [b1, 0.5]]).filter((_r, k) => k !== 2),
      ...segment(patella, ankle, 0.045, 0.033, b1, [[b1, 1]]),
      { at: mix3(ankle, foot, 0.04), r: 0.036, skin: [[b2, 1]] },
      { at: mix3(ankle, foot, 0.14), r: 0.024, skin: [[b2, 1]] },
    ];
    charts.push(tube(rings, 7, { piece: 'leg', density: 0.75 }));
    const out = norm([foot[0] - ankle[0], 0, foot[2] - ankle[2]]);
    const side: V3 = [out[2], 0, -out[0]];
    // sickle: bows outwards, edge on the inside, point on the ground
    const down = norm(sub(foot, ankle));
    const wide = norm(cross(side, down));
    charts.push(loft('blade', [[0, 0.03], [0.18, 0.052], [0.42, 0.058], [0.68, 0.045], [0.88, 0.022], [1, 0.001]].map(([t, w]) => ({ at: add(mix3(ankle, foot, t), mul(out, 0.13 * Math.sin(Math.PI * t))), w, h: 0.015 * (1 - t * 0.8), skin: [[b2, 1]] as const })), wide, { diamond: true, density: 1.1 }));
    charts.push(spike(add(ankle, mul(out, 0.02)), add(ankle, add(mul(out, 0.09), [0, 0.11, 0])), 0.02, [[b1, 1]], 'claw', { sides: 4 }));
    for (const [a, b, n, bone, r] of [[hip, knee, 6, b0, 0.045], [patella, ankle, 6, b1, 0.037]] as const) {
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
// ruff between head and abdomen
for (let i = 0; i < 64; i++) {
  const a = (i / 64) * Math.PI * 2 + rnd() * 0.1;
  const z = -0.05 - rnd() * 0.09;
  const o: V3 = [Math.sin(a), Math.cos(a), 0];
  const p = surface(headField, add([0, 0.7, z], mul(o, 0.5)), mul(o, -1));
  charts.push(spike(add(p, mul(o, -0.01)), add(p, add(mul(o, 0.075 + rnd() * 0.04), [0, -0.02, 0.05 - rnd() * 0.07])), 0.017, [['body', 1]], 'fur', { sides: 3, flat: 0.5, tint: rnd() }));
}
for (let i = 0; i < 34; i++) {
  const dir = norm([(rnd() - 0.5) * 2, rnd() * 1.5 - 0.35, (rnd() - 0.6) * 2]);
  const p = surface(abdomenField, add(ABDOMEN, mul(dir, 0.8)), mul(dir, -1));
  if (p[2] > -0.22) continue;
  const n = gradient(abdomenField, p);
  bristle(add(p, mul(n, -0.004)), norm(add(n, [0, 0.1, -0.9])), 0.06 + rnd() * 0.04, [['abdomen', 1]]);
}

const chitin = (p: V3, base: V3): Texel => {
  const blotch = fbm(p[0] * 9, p[1] * 9, p[2] * 9, 4);
  const grain = fbm(p[0] * 70, p[1] * 70, p[2] * 70, 3);
  return { c: mul(base, 0.55 + blotch * 0.65 + grain * 0.3), rough: 0.2 + grain * 0.25, h: grain * 0.0025 };
};
/** How far a point stands out of the smooth egg under the blisters. */
const egg = fieldOf([abdomen[0]]);
const abdomenLump = (p: V3): number => egg(p[0], p[1], p[2]);
const SHELL: V3 = [0.085, 0.08, 0.095];
/** Colour of the venom. */
const VENOM: V3 = [0.42, 0.95, 0.2];

export const giantSpider: CreatureSource = {
  id: 'giant_spider',
  height: 1.2,
  far: ['skin'],
  bones,
  charts,
  occluders: [headField, abdomenField, jawField],
  aoReach: 0.14,
  glow: [0.35, 1.35, 0.12],
  materials: { eye: { color: [0.1, 0.32, 0.03], emissive: [0.2, 0.75, 0.05], rough: 0.12 } },
  paint: ({ piece, p, n }) => {
    if (piece === 'blade') {
      const g = smooth(0.4, 0.12, p[1]);
      const f = fbm(p[0] * 40, p[1] * 25, p[2] * 40, 3);
      return { c: mix3(mul([0.07, 0.12, 0.07], 0.6 + f), mul(VENOM, 0.6 + f * 0.6), g), rough: 0.18, glow: g * (0.25 + f * 0.5) };
    }
    if (piece === 'leg') {
      const near = Math.min(...joints.map((j) => Math.hypot(p[0] - j[0], p[1] - j[1], p[2] - j[2])));
      const t = chitin(p, SHELL);
      const rim = smooth(0.062, 0.05, near) * smooth(0.026, 0.045, near);
      const crease = smooth(0.034, 0.02, near);
      return { ...t, c: mul(mix3(t.c, [0.2, 0.36, 0.16], rim * 0.6), 1 - crease * 0.55) };
    }
    if (piece === 'jaw') {
      const t = chitin(p, [0.15, 0.045, 0.05]);
      return { ...t, c: mul(t.c, 0.7 + smooth(0.5, 0.66, p[1]) * 0.45), rough: 0.25 };
    }
    if (piece === 'abdomen') {
      const t = chitin(p, [0.5, 0.085, 0.06]);
      // blisters glow warm at the top, black net in the folds between them
      const lump = abdomenLump(p);
      const net = smooth(0.0, 0.02, lump);
      const hot = smooth(0.02, 0.055, lump) * smooth(-0.2, 0.5, n[1]);
      return { ...t, c: mix3(mix3([0.06, 0.03, 0.035], t.c, 0.25 + 0.75 * net), [0.78, 0.2, 0.08], hot * 0.5) };
    }
    // carapace: grooves fanning out from a pit in the middle
    const t = chitin(p, SHELL);
    const [dx, dz] = [p[0], p[2] - 0.04];
    const r = Math.hypot(dx, dz);
    const ray = Math.pow(Math.abs(Math.cos(Math.atan2(dx, dz) * 4)), 14) * smooth(0.02, 0.06, r) * smooth(0.24, 0.15, r) * smooth(0.1, 0.5, n[1]);
    const pit = smooth(0.035, 0.01, r) * smooth(0.3, 0.7, n[1]);
    const edge = smooth(0.62, 0.6, p[1]) * 0.35;
    return { ...t, c: mul(t.c, clamp(1.08 - ray * 0.45 - pit * 0.6 - edge)), h: (t.h ?? 0) - ray * 0.008 - pit * 0.008 };
  },
  swatches: {
    claw: (_, v) => ({ c: mix3([0.1, 0.1, 0.11], [0.2, 0.42, 0.14], v), rough: 0.2 }),
    fang: (_, v) => ({ c: mix3([0.12, 0.05, 0.05], VENOM, smooth(0.45, 1, v)), rough: 0.16, glow: smooth(0.5, 1, v) * 0.6 }),
    bristle: (u, v) => ({ c: mul(mix3([0.05, 0.05, 0.055], [0.2, 0.19, 0.2], v), 0.8 + u * 0.4), rough: 0.8 }),
    fur: (u, v) => ({ c: mul(mix3([0.5, 0.47, 0.42], [0.86, 0.83, 0.76], v), 0.75 + u * 0.3), rough: 0.95 }),
    eye: () => ({ c: [0.9, 0.5, 0.1], rough: 0.2 }),
  },
};
