/**
 * Nhện hang chúa, mother of the maze: purple-black armour edged with bone, a crown of horns, a face of red eyes over long
 * jaws, and a pale swollen abdomen carried high, with veins of venom and clutches of glowing eggs.
 * Sculpted small and scaled up by the game, like every creature whose data height differs from the model's.
 */
import type { CreatureSource, Texel } from '../lib/creature/bake.ts';
import { loft } from '../lib/creature/kit.ts';
import {
  add, ball, capsule, clamp, cross, ellipsoid, fbm, fieldOf, gradient, mirror, mix3, mul, norm, rng, sculpt, smooth, spike, sub, tube,
  type BoneDef, type Chart, type Field, type Ring, type Shape, type SkinWeight, type V3,
} from '../lib/creature/sculpt.ts';

const BODY: V3 = [0, 0.74, 0.14];
const ABDOMEN: V3 = [0, 1.02, -0.62];
/** Hip and foot of each leg on the left side, front to back. */
const LEGS: ReadonlyArray<readonly [hip: V3, foot: V3]> = [
  [[0.18, 0.66, 0.31], [0.62, 0, 1.2]],
  [[0.23, 0.65, 0.2], [1.12, 0, 0.66]],
  [[0.23, 0.65, 0.06], [1.14, 0, -0.34]],
  [[0.18, 0.66, -0.06], [0.78, 0, -1.12]],
];
const SIDES = [['L', (p: V3): V3 => p], ['R', mirror]] as const;

const legPoints = (i: number): V3[] => {
  const [hip, foot] = LEGS[i];
  const at = (t: number, y: number): V3 => [hip[0] + (foot[0] - hip[0]) * t, y, hip[2] + (foot[2] - hip[2]) * t];
  return [hip, at(0.36, [1.12, 1.04, 1.06, 1.16][i]), at(0.7, 0.52), foot];
};

const bones: BoneDef[] = [
  { name: 'root', parent: null, at: [0, 0, 0] },
  { name: 'body', parent: 'root', at: BODY },
  { name: 'abdomen', parent: 'body', at: [0, 0.76, -0.16] },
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
  ellipsoid('body', [0, 0.74, 0.1], [0.27, 0.165, 0.28], 0.02),
  // armoured hump behind the head, where the crown grows
  ellipsoid('body', [0, 0.85, 0.1], [0.17, 0.1, 0.18], 0.06),
  // skull: high brow, cheeks, narrow chin
  ellipsoid('body', [0, 0.79, 0.36], [0.155, 0.125, 0.14], 0.06),
  ellipsoid('body', [0, 0.86, 0.42], [0.13, 0.045, 0.07], 0.03, [0.35, 0, 0]),
  ...SIDES.flatMap(([, m]) => [
    ellipsoid('body', m([0.105, 0.725, 0.42]), [0.05, 0.05, 0.07], 0.035),
    // brow ridges sweeping up and out: the angry look
    capsule('body', m([0.022, 0.835, 0.5]), m([0.15, 0.91, 0.4]), 0.02, 0.028, 0.02),
    // shoulder plates over the legs
    ellipsoid('body', m([0.2, 0.79, 0.2]), [0.09, 0.05, 0.13], 0.02, [0, 0, -0.5]),
    ellipsoid('body', m([0.2, 0.78, -0.03]), [0.085, 0.045, 0.11], 0.02, [0, 0, -0.5]),
  ]),
  ellipsoid('body', [0, 0.65, 0.12], [0.2, 0.09, 0.24], 0.05),
  capsule('body', [0, 0.75, -0.1], [0, 0.79, -0.26], 0.09, 0.07, 0.05),
  ...SIDES.flatMap(([, m]) => LEGS.map(([hip]) => ellipsoid('body', m([hip[0] * 0.93, hip[1], hip[2]]), [0.08, 0.072, 0.075], 0.02))),
];
const abdomen: Shape[] = [
  ellipsoid('abdomen', ABDOMEN, [0.46, 0.44, 0.56], 0.02, [0.3, 0, 0]),
  ellipsoid('abdomen', [0, 0.84, -0.3], [0.2, 0.18, 0.2], 0.1),
  ellipsoid('abdomen', [0, 0.86, -1.1], [0.14, 0.12, 0.14], 0.12),
  // folds of stretched skin
  ...[-0.3, -0.12, 0.06, 0.24].map((z, i): Shape => ellipsoid('abdomen', add(ABDOMEN, [0, 0.03 - i * 0.02, z]), [0.475 - Math.abs(z + 0.03) * 0.42, 0.455 - Math.abs(z + 0.03) * 0.4, 0.045], 0.05, [0.3, 0, 0])),
];
const jaws = SIDES.map(([s, m]): Shape[] => [
  ellipsoid(`fang${s}`, m([0.066, 0.665, 0.5]), [0.062, 0.115, 0.07], 0.01, [-0.2, 0, 0]),
  ellipsoid(`fang${s}`, m([0.06, 0.565, 0.52]), [0.042, 0.055, 0.045], 0.03),
]);

const headField = fieldOf(head);
const abdomenField = fieldOf(abdomen);
const jawField = fieldOf(jaws.flat());

const charts: Chart[] = [
  ...sculpt(head, { piece: 'head', cell: 0.0135, tris: 2100, soft: 0.02, density: 1.5 }),
  ...sculpt(abdomen, { piece: 'abdomen', cell: 0.024, tris: 1700, soft: 0.02, density: 0.9 }),
  ...jaws.flatMap((j) => sculpt(j, { piece: 'jaw', cell: 0.01, tris: 240, soft: 0.02 })),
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
      ...segment(hip, knee, 0.066, 0.06, b0, [['body', 0.5], [b0, 0.5]]),
      ...segment(knee, patella, 0.068, 0.058, b1, [[b0, 0.5], [b1, 0.5]]).filter((_r, k) => k !== 2),
      ...segment(patella, ankle, 0.058, 0.04, b1, [[b1, 1]]),
      { at: mix3(ankle, foot, 0.04), r: 0.044, skin: [[b2, 1]] },
      { at: mix3(ankle, foot, 0.14), r: 0.024, skin: [[b2, 1]] },
    ];
    charts.push(tube(rings, 9, { piece: 'leg', density: 0.75 }));
    const out = norm([foot[0] - ankle[0], 0, foot[2] - ankle[2]]);
    const side: V3 = [out[2], 0, -out[0]];
    // sickle: bows outwards, edge on the inside, point on the ground
    const down = norm(sub(foot, ankle));
    const wide = norm(cross(side, down));
    charts.push(loft('blade', [[0, 0.035], [0.12, 0.066], [0.3, 0.078], [0.5, 0.07], [0.7, 0.052], [0.88, 0.026], [1, 0.001]].map(([t, w]) => ({ at: add(mix3(ankle, foot, t), mul(out, 0.13 * Math.sin(Math.PI * t))), w, h: 0.015 * (1 - t * 0.8), skin: [[b2, 1]] as const })), wide, { diamond: true, density: 1.1 }));
    charts.push(spike(add(ankle, mul(out, 0.02)), add(ankle, add(mul(out, 0.13), [0, 0.17, 0])), 0.028, [[b1, 1]], 'claw', { sides: 5 }));
    // bone spurs along the upper leg, the longest at the knee
    for (const [t, l] of [[0.35, 0.09], [0.62, 0.13], [0.94, 0.21]] as const) {
      const p = mix3(hip, knee, t);
      charts.push(spike(add(p, [0, 0.045, 0]), add(p, add(mul(out, 0.35 * l), [0, l, 0])), 0.026, [[b0, 1]], 'horn', { sides: 5, steps: 2 }));
    }
    for (const [a, b, n, bone, r] of [[hip, knee, 5, b0, 0.06], [patella, ankle, 5, b1, 0.05]] as const) {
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
  const palp = [m([0.15, 0.66, 0.43]), m([0.23, 0.72, 0.58]), m([0.22, 0.56, 0.7]), m([0.17, 0.42, 0.72])];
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
  charts.push(spike(palp[3], m([0.14, 0.34, 0.68]), 0.018, b, 'claw', { sides: 4 }));
  // fang: thick, black, curving inwards and back
  charts.push(spike(m([0.06, 0.56, 0.535]), m([0.016, 0.335, 0.49]), 0.034, [[`fang${s}`, 1]], 'fang', { sides: 7, bend: [0, 0, 0.05], steps: 5 }));
  charts.push(spike(m([0.04, 0.82, -1.18]), m([0.06, 0.76, -1.32]), 0.03, [['abdomen', 1]], 'claw', { sides: 5 }));
}

const surface = (f: Field, from: V3, dir: V3): V3 => {
  let p = from;
  for (let i = 0; i < 60; i++) p = add(p, mul(dir, Math.max(-0.02, f(p[0], p[1], p[2])) * 0.8));
  return p;
};
// eight eyes under the brow: two great ones that glare, the others trailing back over the cheeks
for (const side of [1, -1]) {
  for (const [x, y, r] of [[0.046, 0.795, 0.036], [0.103, 0.815, 0.022], [0.028, 0.735, 0.017], [0.075, 0.742, 0.02]] as const) {
    const p = surface(headField, [side * x, y, 0.75], [0, 0, -1]);
    const n = gradient(headField, p);
    charts.push(ball(add(p, mul(n, r * 0.2)), r, n, [['body', 1]], 'eye', { seg: 10, rings: 6, material: 'eye' }));
  }
  // small teeth between the jaws
  for (let i = 0; i < 3; i++) charts.push(spike([side * (0.018 + i * 0.02), 0.69 - i * 0.004, 0.53 - i * 0.012], [side * (0.014 + i * 0.022), 0.63 + i * 0.008, 0.555 - i * 0.012], 0.01, [['body', 1]], 'horn', { sides: 4 }));
}
// the crown: a fan of horns, tallest in the middle, swept back
for (let i = -3; i <= 3; i++) {
  const a = i * 0.36;
  const l = 0.44 - Math.abs(i) * 0.055;
  const root: V3 = [Math.sin(a) * 0.15, 0.9 - Math.abs(i) * 0.013, 0.24 - Math.abs(i) * 0.035];
  charts.push(spike(root, add(root, [Math.sin(a) * l * 0.95, Math.cos(a) * l, -0.12]), 0.034 - Math.abs(i) * 0.002, [['body', 1]], 'horn', { sides: 7, bend: [0, 0, 0.07], steps: 5 }));
}
for (const side of [1, -1]) for (const [z, l] of [[0.24, 0.17], [0.1, 0.2], [-0.05, 0.16]] as const) {
  charts.push(spike([side * 0.24, 0.8, z], [side * (0.3 + l * 0.7), 0.82 + l, z - 0.07], 0.026, [['body', 1]], 'horn', { sides: 5, steps: 3, bend: [0, 0.02, 0] }));
}
// ruff between head and abdomen
for (let i = 0; i < 84; i++) {
  const a = (i / 64) * Math.PI * 2 + rnd() * 0.1;
  const z = -0.08 - rnd() * 0.12;
  const o: V3 = [Math.sin(a), Math.cos(a), 0];
  const p = surface(headField, add([0, 0.75, z], mul(o, 0.6)), mul(o, -1));
  charts.push(spike(add(p, mul(o, -0.01)), add(p, add(mul(o, 0.12 + rnd() * 0.07), [0, -0.02, 0.05 - rnd() * 0.09])), 0.024, [['body', 1]], 'fur', { sides: 3, flat: 0.5, tint: rnd() }));
}
const onAbdomen = (dir: V3): V3 => surface(abdomenField, add(ABDOMEN, mul(norm(dir), 1)), mul(norm(dir), -1));
// a ridge of spines along the back, bent like a saw
for (let i = 0; i < 6; i++) {
  const p = onAbdomen([0, 1, 0.55 - i * 0.36]);
  const n = gradient(abdomenField, p);
  charts.push(spike(add(p, mul(n, -0.015)), add(p, add(mul(n, 0.2 - Math.abs(i - 2) * 0.025), [0, 0, -0.1])), 0.034, [['abdomen', 1]], 'horn', { sides: 5, steps: 3 }));
}
// clutches of eggs on the flanks
for (const side of [1, -1]) {
  for (const [cx, cy, cz, n] of [[0.95, -0.12, -0.35, 7], [0.8, -0.55, 0.3, 5], [0.55, 0.1, -1, 5]] as const) {
    for (let i = 0; i < n; i++) {
      const a = i * 2.4;
      const q = Math.sqrt(i / n) * 0.34;
      const p = onAbdomen([side * cx, cy + Math.cos(a) * q, cz + Math.sin(a) * q]);
      const g = gradient(abdomenField, p);
      const r = 0.062 - q * 0.05 + rnd() * 0.012;
      charts.push(ball(add(p, mul(g, r * 0.35)), r, g, [['abdomen', 1]], 'egg', { seg: 8, rings: 5 }));
    }
  }
}

const chitin = (p: V3, base: V3): Texel => {
  const blotch = fbm(p[0] * 9, p[1] * 9, p[2] * 9, 4);
  const grain = fbm(p[0] * 70, p[1] * 70, p[2] * 70, 3);
  return { c: mul(base, 0.55 + blotch * 0.65 + grain * 0.3), rough: 0.2 + grain * 0.25, h: grain * 0.0025 };
};
/** The smooth egg under the folds. */
const egg = fieldOf([abdomen[0]]);
const SHELL: V3 = [0.115, 0.07, 0.135];
/** Colour of the venom. */
const VENOM: V3 = [0.42, 0.95, 0.2];

export const spiderQueen: CreatureSource = {
  id: 'spider_queen',
  height: 1.66,
  far: ['skin'],
  bones,
  charts,
  occluders: [headField, abdomenField, jawField],
  aoReach: 0.14,
  glow: [0.35, 1.35, 0.12],
  materials: { eye: { color: [0.3, 0.01, 0.01], emissive: [0.75, 0.02, 0.01], rough: 0.08 } },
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
      const t = chitin(p, [0.2, 0.05, 0.075]);
      return { ...t, c: mul(t.c, 0.7 + smooth(0.5, 0.66, p[1]) * 0.45), rough: 0.25 };
    }
    if (piece === 'abdomen') {
      // pale skin over dark flesh, veins of venom in the folds, a blood-red mark on the back
      const t = chitin(p, [0.62, 0.53, 0.44]);
      const fold = smooth(0.03, 0.0, egg(p[0], p[1], p[2]));
      const q = sub(p, ABDOMEN);
      const vein = Math.pow(1 - Math.abs(2 * fbm(p[0] * 5 + 3, p[1] * 5, p[2] * 5, 4) - 1), 9);
      const back = smooth(0.35, 0.75, n[1]);
      const mark = back * smooth(0.012, -0.012, Math.abs(q[0]) - 0.045 - 0.16 * Math.abs(Math.sin(q[2] * 7.5)) * smooth(0.5, 0.2, Math.abs(q[2])));
      const shade = mix3(t.c, [0.17, 0.09, 0.13], clamp(fold * 0.55 + smooth(0.1, -0.7, n[1]) * 0.6));
      const skin = mix3(shade, [0.34, 0.02, 0.03], mark * 0.9);
      const lit = vein * (1 - mark) * (0.2 + 0.7 * fold);
      return { c: mix3(skin, VENOM, lit * 0.8), rough: 0.38 + (t.rough ?? 0) * 0.3, h: (t.h ?? 0) + vein * 0.006, glow: lit * 0.55 };
    }
    // carapace: grooves fanning out from a pit in the middle
    const t = chitin(p, SHELL);
    const [dx, dz] = [p[0], p[2] - 0.04];
    const r = Math.hypot(dx, dz);
    const ray = Math.pow(Math.abs(Math.cos(Math.atan2(dx, dz) * 4)), 14) * smooth(0.02, 0.06, r) * smooth(0.24, 0.15, r) * smooth(0.1, 0.5, n[1]);
    const pit = smooth(0.035, 0.01, r) * smooth(0.3, 0.7, n[1]);
    const edge = smooth(0.62, 0.6, p[1]) * 0.35;
    // worn bone where the plates and the brow stand out
    const ridge = smooth(0.62, 0.74, fbm(p[0] * 13, p[1] * 13, p[2] * 13, 3)) * smooth(0.2, 0.8, n[1]);
    const brow = smooth(0.4, 0.46, p[2]) * smooth(0.825, 0.86, p[1]);
    const base = mix3(t.c, [0.5, 0.42, 0.32], clamp(ridge * 0.5 + brow * 0.55));
    // dark sockets around the eyes
    const socket = smooth(0.075, 0.04, Math.hypot(Math.abs(p[0]) - 0.055, p[1] - 0.79)) * smooth(0.4, 0.45, p[2]);
    return { ...t, c: mul(base, clamp(1.08 - ray * 0.45 - pit * 0.6 - edge) * (1 - socket * 0.75)), h: (t.h ?? 0) - ray * 0.01 - pit * 0.01 };
  },
  swatches: {
    horn: (u, v) => ({ c: mul(mix3([0.17, 0.11, 0.12], [0.86, 0.76, 0.58], smooth(0.05, 0.75, v)), 0.8 + 0.3 * u), rough: 0.42 }),
    egg: (u, v) => ({ c: mix3([0.62, 0.72, 0.38], [0.3, 0.36, 0.2], v * 0.8 + u * 0.1), rough: 0.22, glow: 0.32 * (1 - v * 0.6) }),
    claw: (_, v) => ({ c: mix3([0.1, 0.1, 0.11], [0.2, 0.42, 0.14], v), rough: 0.2 }),
    fang: (_, v) => ({ c: mix3([0.12, 0.05, 0.05], VENOM, smooth(0.45, 1, v)), rough: 0.16, glow: smooth(0.5, 1, v) * 0.6 }),
    bristle: (u, v) => ({ c: mul(mix3([0.05, 0.05, 0.055], [0.2, 0.19, 0.2], v), 0.8 + u * 0.4), rough: 0.8 }),
    fur: (u, v) => ({ c: mul(mix3([0.2, 0.08, 0.12], [0.62, 0.5, 0.5], v), 0.75 + u * 0.3), rough: 0.95 }),
    eye: () => ({ c: [0.9, 0.5, 0.1], rough: 0.2 }),
  },
};
