/** Bọ khổng lồ: rhinoceros beetle, dark green shell worn to bronze, acid glowing between its plates. */
import type { CreatureSource, Texel } from '../lib/creature/bake.ts';
import { add, ball, capsule, ellipsoid, fbm, fieldOf, mix3, mul, noise, norm, sculpt, smooth, spike, sub, tube, type BoneDef, type Chart, type Shape, type V3 } from '../lib/creature/sculpt.ts';
import { both, pairBones, SIDES } from '../lib/creature/kit.ts';

/** Hip, knee, ankle and foot on the left, front to back. */
const LEGS: ReadonlyArray<readonly [V3, V3, V3, V3]> = [
  [[0.12, 0.29, 0.2], [0.245, 0.36, 0.34], [0.3, 0.13, 0.43], [0.33, 0.012, 0.5]],
  [[0.15, 0.27, 0.03], [0.32, 0.36, 0.05], [0.39, 0.12, 0.03], [0.435, 0.012, 0.05]],
  [[0.13, 0.27, -0.13], [0.285, 0.35, -0.26], [0.345, 0.12, -0.39], [0.375, 0.012, -0.46]],
];

const bones: BoneDef[] = [
  { name: 'root', parent: null, at: [0, 0, 0] },
  { name: 'body', parent: 'root', at: [0, 0.38, 0] },
  { name: 'head', parent: 'body', at: [0, 0.42, 0.2] },
  { name: 'abdomen', parent: 'body', at: [0, 0.36, 0] },
  ...pairBones('shell', 'body', [0.06, 0.54, 0.05]),
  ...pairBones('mandible', 'head', [0.045, 0.34, 0.37]),
  ...pairBones('antenna', 'head', [0.07, 0.36, 0.38]),
  ...LEGS.flatMap(([a, b, c], i) => [...pairBones(`leg${i}`, 'body', a), ...pairBones(`knee${i}`, `leg${i}*`, b), ...pairBones(`ankle${i}`, `knee${i}*`, c)]),
];

const shellOf = (s: 'L' | 'R', m: (p: V3) => V3): Shape[] => [
  ellipsoid(`shell${s}`, m([0.082, 0.415, -0.155]), [0.142, 0.18, 0.29], 0.01, [0.12, 0, 0]),
  // cut flat underneath, along the flank
  ellipsoid(`shell${s}`, m([0.1, 0.21, -0.17]), [0.3, 0.16, 0.36], 0.02, [0.12, 0, 0], true),
  // and along the seam in the middle
  ellipsoid(`shell${s}`, m([-0.2, 0.42, -0.15]), [0.196, 0.6, 0.6], 0.012, [0, 0, 0], true),
];
const shells = SIDES.map(([s, m]) => shellOf(s, m));
const under: Shape[] = [
  ellipsoid('abdomen', [0, 0.35, -0.16], [0.192, 0.13, 0.265], 0.02, [0.1, 0, 0]),
  ellipsoid('body', [0, 0.32, 0.08], [0.17, 0.11, 0.18], 0.06),
  ...both((_, m) => LEGS.map(([hip]) => ellipsoid('body', m([hip[0] * 0.92, hip[1], hip[2]]), [0.052, 0.05, 0.05], 0.02))),
];
const shield: Shape[] = [
  ellipsoid('head', [0, 0.425, 0.155], [0.208, 0.155, 0.15], 0.02, [0.25, 0, 0]),
  ellipsoid('head', [0, 0.5, 0.17], [0.12, 0.11, 0.1], 0.06, [0.4, 0, 0]),
  ellipsoid('head', [0, 0.26, 0.16], [0.24, 0.1, 0.2], 0.02, [0, 0, 0], true),
  // thorn over the head
  capsule('head', [0, 0.57, 0.18], [0, 0.645, 0.275], 0.05, 0.014, 0.05),
  capsule('head', [0, 0.645, 0.275], [0, 0.652, 0.315], 0.014, 0.005, 0.01),
];
const head: Shape[] = [
  ellipsoid('head', [0, 0.375, 0.315], [0.085, 0.068, 0.085], 0.02, [0.3, 0, 0]),
  ellipsoid('head', [0, 0.345, 0.37], [0.058, 0.032, 0.04], 0.03, [0.4, 0, 0]),
  // the horn, thick at the root
  capsule('head', [0, 0.4, 0.33], [0, 0.44, 0.43], 0.055, 0.037, 0.03),
  capsule('head', [0, 0.44, 0.43], [0, 0.53, 0.505], 0.037, 0.03, 0.02),
  capsule('head', [0, 0.53, 0.505], [0, 0.65, 0.53], 0.03, 0.027, 0.02),
  ...both((_, m) => [
    capsule('head', m([0, 0.645, 0.53]), m([0.055, 0.7, 0.52]), 0.026, 0.021, 0.015),
    capsule('head', m([0.055, 0.7, 0.52]), m([0.052, 0.77, 0.495]), 0.02, 0.006, 0.008),
    capsule('head', m([0.055, 0.7, 0.52]), m([0.108, 0.742, 0.5]), 0.02, 0.006, 0.008),
  ]),
];
const [shellField, underField, shieldField, headField] = [fieldOf(shells.flat()), fieldOf(under), fieldOf(shield), fieldOf(head)];

const charts: Chart[] = [
  ...shells.flatMap((s) => sculpt(s, { piece: 'shell', cell: 0.014, tris: 480, soft: 0.01 })),
  ...sculpt(under, { piece: 'under', cell: 0.015, tris: 650, soft: 0.03 }),
  ...sculpt(shield, { piece: 'shell', cell: 0.013, tris: 700, soft: 0.02 }),
  ...sculpt(head, { piece: 'head', cell: 0.0095, tris: 950, soft: 0.02, density: 1.2 }),
];
const joints: V3[] = [];
for (const [s, m] of SIDES) {
  charts.push(ball(m([0.072, 0.38, 0.355]), 0.027, m([0.85, 0.2, 0.5]), [['head', 1]], 'eye', { seg: 9, rings: 6 }));
  const jaw = [[`mandible${s}`, 1]] as const;
  charts.push(
    spike(m([0.045, 0.335, 0.375]), m([0.018, 0.27, 0.455]), 0.019, jaw, 'claw', { sides: 5, steps: 3, bend: m([0.028, 0, 0.01]) }),
    spike(m([0.055, 0.3, 0.41]), m([0.022, 0.292, 0.418]), 0.009, jaw, 'claw', { sides: 4 }),
  );
  // clubbed feelers
  const feeler = [[0.07, 0.36, 0.38], [0.115, 0.385, 0.42], [0.13, 0.35, 0.475], [0.128, 0.325, 0.5], [0.125, 0.305, 0.515]] as const;
  charts.push(tube(feeler.map((p, i) => ({ at: m(p), r: [0.007, 0.0075, 0.007, 0.016, 0.009][i], skin: [[`antenna${s}`, 1]] as const })), 5, { piece: 'leg', density: 0.8 }));
  LEGS.forEach((pts, i) => {
    const [a, b, c, d] = pts.map(m);
    const [n0, n1, n2] = [`leg${i}${s}`, `knee${i}${s}`, `ankle${i}${s}`];
    joints.push(b, c);
    const seg = (p: V3, q: V3, ra: number, rb: number, bone: string, from: string) => [
      { at: mix3(p, q, 0.02), r: ra * 0.65, skin: [[from, 0.5], [bone, 0.5]] as const },
      { at: mix3(p, q, 0.22), r: ra * 1.12, skin: [[bone, 1]] as const },
      { at: mix3(p, q, 0.6), r: (ra + rb) / 2, skin: [[bone, 1]] as const },
      { at: mix3(p, q, 0.92), r: rb * 1.2, skin: [[bone, 1]] as const },
    ];
    charts.push(tube([...seg(a, b, 0.043, 0.032, n0, 'body'), ...seg(b, c, 0.034, 0.028, n1, n0), ...seg(c, d, 0.02, 0.012, n2, n1)], 7, { piece: 'leg', density: 0.8 }));
    const run = norm([d[0] - c[0], 0, d[2] - c[2]]);
    const side: V3 = [run[2], 0, -run[0]];
    for (const k of [-1, 1]) charts.push(spike(d, add(d, add(mul(run, 0.045), add(mul(side, k * 0.026), [0, -0.01, 0]))), 0.009, [[n2, 1]], 'claw', { sides: 4, steps: 2, bend: [0, 0.01, 0] }));
    // spurs down the back of the shin
    for (const t of [0.3, 0.55, 0.8]) {
      const at = mix3(b, c, t);
      const o = norm(add(m([1, 0, 0]), mul(norm(sub(c, b)), 0.8)));
      charts.push(spike(add(at, mul(o, 0.015)), add(at, mul(o, 0.062)), 0.011, [[n1, 1]], 'claw', { sides: 4 }));
    }
  });
  for (const [x, y, z, r] of [[0.17, 0.225, -0.1, 0.012], [0.155, 0.205, -0.22, 0.015], [0.15, 0.165, -0.215, 0.008]] as const) charts.push(ball(m([x, y, z]), r, [0, 1, 0], [['abdomen', 1]], 'acid', { seg: 6, rings: 4 }));
}

const plate = (p: V3, base: V3, worn: number): Texel => {
  const f = fbm(p[0] * 12, p[1] * 12, p[2] * 12, 4);
  const g = fbm(p[0] * 75, p[1] * 75, p[2] * 75, 3);
  const scratch = smooth(0.62, 0.72, noise(p[0] * 34, p[1] * 90, p[2] * 16)) * 0.5;
  const w = Math.min(1, smooth(0.6 - worn * 0.35, 0.78 - worn * 0.3, f) + scratch * worn);
  return { c: mul(mix3(base, [0.42, 0.27, 0.16], w), 0.7 + g * 0.6), rough: 0.26 + g * 0.2 + w * 0.14, metal: 0.25, h: g * 0.0014 - w * 0.0008 };
};
const GREEN: V3 = [0.085, 0.2, 0.115];
const BRONZE: V3 = [0.27, 0.17, 0.115];

export const giantInsect: CreatureSource = {
  id: 'giant_insect',
  height: 0.8,
  far: ['skin'],
  bones,
  charts,
  occluders: [shellField, underField, shieldField, headField],
  aoReach: 0.1,
  glow: [0.35, 1.15, 0.08],
  paint: ({ piece, p, n }) => {
    if (piece === 'leg') {
      const near = Math.min(...joints.map((j) => Math.hypot(p[0] - j[0], p[1] - j[1], p[2] - j[2])));
      const t = plate(p, BRONZE, 0.4);
      return { ...t, c: mul(t.c, 0.5 + 0.6 * smooth(0.012, 0.05, near)) };
    }
    if (piece === 'head') {
      const up = smooth(0.44, 0.6, p[1]);
      const t = plate(p, mix3([0.17, 0.115, 0.085], [0.3, 0.19, 0.125], up), 0.25);
      const ring = 0.5 + 0.5 * Math.sin((p[1] + p[2]) * 120);
      return { ...t, c: mul(t.c, 0.85 + 0.2 * ring * up), h: (t.h ?? 0) + ring * 0.0008 };
    }
    if (piece === 'under') {
      const t = plate(p, [0.19, 0.14, 0.09], 0.3);
      const ring = Math.abs(Math.sin((p[2] + 0.02) * 42));
      const cell = fbm(p[0] * 22, p[1] * 22, p[2] * 22, 3);
      // acid shows along the flank, between the rings of the abdomen
      const flank = smooth(0.09, 0.15, Math.abs(p[0])) * smooth(0.12, 0.02, p[2]) * smooth(0.22, 0.27, p[1]) * smooth(-0.45, -0.36, p[2]);
      const acid = flank * smooth(0.25, 0.6, ring) * smooth(0.3, 0.55, cell);
      return { c: mix3(mul(t.c, 0.5 + 0.55 * ring), [0.42, 0.85, 0.12], acid * 0.9), rough: 0.35 - acid * 0.2, metal: 0.2 * (1 - acid), h: ring * 0.004, glow: acid * 0.8 };
    }
    // wing cases and shield: fine grooves along the body, bronze rims
    const back = p[2] < 0.06;
    const t = plate(p, GREEN, 0.06);
    const groove = back ? Math.pow(Math.abs(Math.cos(Math.atan2(p[0], p[1] - 0.2) * 17)), 16) * smooth(0.02, 0.06, Math.abs(p[0])) : 0;
    const rim = back
      ? Math.max(smooth(0.018, 0.006, Math.abs(p[0])), smooth(0.345, 0.325, p[1]) * smooth(0.4, 0.2, Math.abs(n[1])))
      : Math.max(smooth(0.09, 0.07, p[2]), smooth(0.355, 0.335, p[1]), smooth(0.6, 0.64, p[1]));
    const g = fbm(p[0] * 60, p[1] * 60, p[2] * 60, 2);
    return { ...t, c: mul(mix3(t.c, mul([0.46, 0.3, 0.18], 0.7 + g * 0.6), rim * 0.85), 1 - groove * 0.45), h: (t.h ?? 0) - groove * 0.003 };
  },
  swatches: {
    eye: () => ({ c: [0.2, 0.035, 0.02], rough: 0.1 }),
    claw: (_, v) => ({ c: mix3([0.28, 0.18, 0.12], [0.07, 0.05, 0.04], v), rough: 0.28 }),
    acid: () => ({ c: [0.5, 0.95, 0.18], rough: 0.08, glow: 0.8 }),
  },
};
