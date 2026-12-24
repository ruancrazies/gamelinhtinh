/** Bộ xương: bare bones held by dark magic, notched sword, broken round shield, one rusty pauldron. */
import type { CreatureSource, Texel } from '../lib/creature/bake.ts';
import { bipedBones, blend, both, board, clothTexel, eyeSwatch, foot, hand, headEyes, headPoint, hornSwatch, ironTexel, leatherTexel, loft, SIDES, skirt, skullShapes, skullTeeth, woodTexel, type Biped, type HeadFrame, type Place } from '../lib/creature/kit.ts';
import { add, ball, capsule, ellipsoid, fbm, fieldOf, mirror, mix3, mul, norm, sculpt, smooth, spike, tube, type Chart, type Shape, type V3 } from '../lib/creature/sculpt.ts';

const b: Biped = {
  hips: [0, 0.93, 0], spine: [0, 1.03, -0.02], chest: [0, 1.17, -0.02], neck: [0, 1.37, -0.02], head: [0, 1.465, 0.015], jaw: [0, 1.545, 0.03],
  shoulder: [0.175, 1.345, -0.01], elbow: [0.235, 1.085, -0.03], wrist: [0.27, 0.85, 0.05],
  hip: [0.105, 0.905, 0], knee: [0.125, 0.495, 0.03], ankle: [0.135, 0.08, -0.015],
};
const H: HeadFrame = { at: [0, 1.575, 0.05], size: 0.25 };
const { head, jaw } = skullShapes(H, 0);

/** Shaft with swollen ends. */
const long = (bone: string, m: Place, a: V3, c: V3, r: number, ra: number, rc: number): Shape[] => {
  const across = (p: V3, d: number): V3 => m(add(p, [d, 0, 0]));
  return [
    capsule(bone, m(a), m(c), r, r, 0.012),
    capsule(bone, across(a, -ra * 0.4), across(a, ra * 0.4), ra, ra * 0.95, 0.014),
    capsule(bone, across(c, -rc * 0.6), across(c, rc * 0.6), rc, rc * 0.92, 0.014),
  ];
};
const limbs: Shape[] = both((s, m) => [
  ...long(`arm${s}`, m, b.shoulder, add(b.elbow, [0, 0.012, 0]), 0.0155, 0.028, 0.021),
  capsule(`forearm${s}`, m(add(b.elbow, [-0.012, -0.008, 0.004])), m(add(b.wrist, [-0.016, 0.014, -0.006])), 0.0125, 0.0135, 0.008),
  capsule(`forearm${s}`, m(add(b.elbow, [0.014, -0.012, 0])), m(add(b.wrist, [0.016, 0.016, 0.006])), 0.0115, 0.0145, 0.008),
  ellipsoid(`forearm${s}`, m(add(b.elbow, [0, -0.002, -0.012])), [0.024, 0.02, 0.02], 0.012),
  ...long(`thigh${s}`, m, b.hip, add(b.knee, [0, 0.022, 0]), 0.0205, 0.031, 0.031),
  ellipsoid(`shin${s}`, m(add(b.knee, [0, 0.012, 0.036])), [0.022, 0.026, 0.014], 0.008),
  capsule(`shin${s}`, m(add(b.knee, [-0.006, -0.028, 0])), m(add(b.ankle, [-0.008, 0.02, 0])), 0.019, 0.0165, 0.012),
  capsule(`shin${s}`, m(add(b.knee, [-0.022, -0.026, 0])), m(add(b.knee, [0.022, -0.026, 0])), 0.026, 0.024, 0.014),
  capsule(`shin${s}`, m(add(b.knee, [0.034, -0.045, -0.012])), m(add(b.ankle, [0.024, 0.012, -0.008])), 0.0085, 0.012, 0.008),
  // collar bone and shoulder blade
  capsule('chest', m([0.02, 1.34, 0.085]), m([0.1, 1.355, 0.065]), 0.0125, 0.0115, 0.01),
  capsule('chest', m([0.1, 1.355, 0.065]), m([0.165, 1.372, 0.0]), 0.0115, 0.014, 0.01),
  ellipsoid('chest', m([0.115, 1.285, -0.105]), [0.047, 0.078, 0.011], 0.014, m([0.12, 0.35, -0.18])),
  capsule('chest', m([0.085, 1.33, -0.115]), m([0.165, 1.37, -0.03]), 0.011, 0.014, 0.012),
]);
const vertebrae: Shape[] = Array.from({ length: 18 }, (_, i) => {
  const t = i / 17;
  const y = 0.96 + t * 0.578;
  const z = -0.035 - 0.05 * Math.sin(t * Math.PI * 0.95) + 0.035 * t * t + (t > 0.75 ? (t - 0.75) * 0.13 : 0);
  const bone = t < 0.12 ? 'hips' : t < 0.34 ? 'spine' : t < 0.74 ? 'chest' : 'neck';
  const r = 0.03 - t * 0.011;
  return [ellipsoid(bone, [0, y, z], [r, 0.0165, r * 0.9], 0.006), capsule(bone, [0, y, z - r * 0.6], [0, y - 0.014, z - r - 0.022], 0.0085, 0.0055, 0.006), capsule(bone, [-r - 0.012, y, z - r * 0.4], [r + 0.012, y, z - r * 0.4], 0.0065, 0.0065, 0.005)];
}).flat();
const pelvis: Shape[] = [
  ellipsoid('hips', [0, 0.935, -0.052], [0.042, 0.055, 0.022], 0.02, [0.3, 0, 0]),
  ...both((_, m) => [
    ellipsoid('hips', m([0.088, 0.965, -0.02]), [0.062, 0.062, 0.018], 0.02, m([0.15, 0.75, -0.35])),
    capsule('hips', m([0.105, 0.915, 0.0]), m([0.025, 0.878, 0.052]), 0.023, 0.0155, 0.018),
    capsule('hips', m([0.1, 0.9, -0.012]), m([0.05, 0.84, -0.01]), 0.02, 0.0145, 0.015),
    capsule('hips', m([0.05, 0.84, -0.01]), m([0.024, 0.872, 0.048]), 0.0135, 0.0125, 0.012),
  ]),
];
const trunk = [...vertebrae, ...pelvis, ellipsoid('chest', [0, 1.265, 0.094], [0.02, 0.085, 0.0105], 0.01, [-0.12, 0, 0])];

const ribs: Chart[] = [];
for (const [, m] of SIDES) for (let i = 0; i < 9; i++) {
  const t = i / 8;
  const y = 1.365 - t * 0.215;
  const wide = 0.078 + 0.066 * Math.sin(Math.min(1, t * 1.25 + 0.18) * Math.PI * 0.55);
  const deep = 0.085 + 0.022 * Math.sin(t * Math.PI);
  const reach = i < 7 ? 2.72 : 2.25 - (i - 7) * 0.45;
  const pts = Array.from({ length: 7 }, (_, j) => {
    const a = 0.25 + (j / 6) * (reach - 0.25);
    const drop = 0.05 * Math.sin(a * 0.62) + (a > 2.1 ? -(a - 2.1) * 0.045 : 0);
    return { at: m([Math.sin(a) * wide, y - drop, 0.0 - Math.cos(a) * deep]), r: 0.0085 - 0.0015 * Math.abs(j / 6 - 0.4), skin: [['chest', 1]] as const, flat: 1.45 };
  });
  ribs.push(tube(pts, 4, { piece: i % 3 ? 'smallRib' : 'bone', density: 0.7 }));
}

const charts: Chart[] = [
  ...sculpt(limbs, { piece: 'bone', cell: 0.0085, tris: 1230, soft: 0.004 }),
  ...sculpt(trunk, { piece: 'bone', cell: 0.0085, tris: 740, soft: 0.01 }),
  ...sculpt(head, { piece: 'skull', cell: 0.0075, tris: 640, soft: 0.02, density: 1.4 }),
  ...sculpt(jaw, { piece: 'skull', cell: 0.0075, tris: 170, soft: 0.02, density: 1.3 }),
  ...ribs,
  ...skullTeeth(H, { long: 0.055, count: 9, width: 0.02 }),
  ...headEyes(H, 0.045, 0.225),
  ...skirt({ piece: 'cloth', top: { y: 0.9, z: 0.005, rx: 0.115, rz: 0.075 }, bottom: { y: 0.72, z: 0.01, rx: 0.12, rz: 0.085 }, jag: 0.085, cols: 16, rows: 3, follow: 0.35, longer: (a) => 0.09 * Math.cos(a * 2) }),
];
for (const [s, m] of SIDES) {
  charts.push(...hand(s, m, b.wrist, { size: 0.175, thick: 0.0078, curl: s === 'R' ? 0.95 : 0.6, tris: 210, piece: 'smallBone', dir: [0.04, -0.96, 0.22] }));
  charts.push(...foot(s, m, b.ankle, { length: 0.235, width: 0.085, toes: 5, thick: 0.0165, ankle: 0.02, tris: 140, piece: 'bone', out: 0.2 }));
}

// sword: grip across the right palm, blade forward and down
const grip = mirror(add(b.wrist, [-0.012, -0.07, 0.03]));
const dir = norm([-0.06, -0.33, 0.94]);
const flat: V3 = norm([0, 0.94, 0.33]);
const along = (d: number): V3 => add(grip, mul(dir, d));
const S = [['handR', 1]] as const;
charts.push(
  tube([-0.085, -0.03, 0.03, 0.075].map((d, i) => ({ at: along(d), r: i === 1 || i === 2 ? 0.0125 : 0.0115, skin: S })), 6, { piece: 'leather' }),
  ball(along(-0.1), 0.021, dir, S, 'iron', { seg: 6, rings: 4 }),
  loft('iron', [-0.075, -0.04, 0, 0.04, 0.075].map((w, i) => ({ at: add(along(0.085 + (i === 0 || i === 4 ? 0.008 : 0)), mul(flat, w)), w: 0.0115, h: 0.009, skin: S })), [1, 0, 0]),
  loft('blade', [[0.09, 0.029], [0.22, 0.028], [0.27, 0.0245], [0.29, 0.029], [0.42, 0.029], [0.45, 0.024], [0.48, 0.03], [0.6, 0.031], [0.7, 0.019], [0.76, 0.0004]].map(([d, w]) => ({ at: along(d), w, h: d > 0.75 ? 0.0004 : 0.0065, skin: S })), flat, { diamond: true, density: 1.2 }),
);

// shield on the outside of the left forearm
const mid = add(mix3(b.elbow, b.wrist, 0.6), [0.05, -0.02, 0]);
const F = 'forearmL';
const R = 0.235;
const planks = [[-0.186, 0.7, 0.4], [-0.112, 1, 0.93], [-0.037, 1, 0.84], [0.037, 0.8, 1], [0.112, 0.62, 1], [0.186, 1, 1]] as const;
for (const [z, up, down] of planks) {
  const h = Math.sqrt(R * R - z * z);
  charts.push(loft('plank', [-1, 1].map((t) => ({ at: add(mid, [0.022 * (1 - (z * z) / (R * R)) - Math.abs(t) * 0.006, t * h * (t > 0 ? up : down), z]), w: 0.0375, h: 0.0085, skin: [[F, 1]] as const })), [0, 0, 1], { density: 0.9 }));
}
const rim = (a0: number, a1: number): Chart => {
  const n = Math.max(3, Math.round(Math.abs(a1 - a0) / 0.4));
  return tube(Array.from({ length: n + 1 }, (_, i) => {
    const a = a0 + ((a1 - a0) * i) / n;
    return { at: add(mid, [0.004, Math.cos(a) * (R + 0.004), Math.sin(a) * (R + 0.004)]), r: 0.0125, skin: [[F, 1]] as const };
  }), 4, { piece: 'rim', density: 0.7 });
};
charts.push(rim(-0.55, 0.12), rim(0.95, 3.85), rim(4.35, 5.05), ball(add(mid, [0.03, 0, 0]), 0.055, [1, 0, 0], [[F, 1]], 'iron', { seg: 9, rings: 4, squash: 0.62 }));
charts.push(board('leather', F, add(mid, [-0.014, 0.09, -0.08]), add(mid, [-0.014, 0.09, 0.08]), [0, 1, 0], 0.014, 0.004), board('leather', F, add(mid, [-0.014, -0.06, -0.08]), add(mid, [-0.014, -0.06, 0.08]), [0, 1, 0], 0.014, 0.004));

// pauldron on the right shoulder and its strap
const sh = mirror(b.shoulder);
const plate: Shape[] = [
  ellipsoid('armR', add(sh, [-0.012, 0.012, 0]), [0.082, 0.078, 0.088], 0.012),
  ellipsoid('armR', add(sh, [-0.03, -0.035, 0]), [0.082, 0.062, 0.084], 0.008),
  ellipsoid('armR', add(sh, [-0.006, -0.03, 0]), [0.07, 0.085, 0.076], 0.006, [0, 0, 0], true),
  ellipsoid('armR', add(sh, [0.005, -0.13, 0]), [0.2, 0.068, 0.2], 0.004, [0, 0, 0], true),
  ellipsoid('armR', add(sh, [0.1, -0.02, 0]), [0.07, 0.1, 0.2], 0.004, [0, 0, 0], true),
];
charts.push(...sculpt(plate, { piece: 'iron', cell: 0.0105, tris: 240, soft: 0.01 }));
for (const [x, y, l] of [[-0.02, 0.085, 0.075], [-0.065, 0.055, 0.07]]) charts.push(spike(add(sh, [x, y - 0.015, 0]), add(sh, [x * 1.9 - 0.01, y + l, -0.01]), 0.018, [['armR', 1]], 'iron', { sides: 4 }));
// collar of dark plate
charts.push(tube(Array.from({ length: 11 }, (_, i) => { const a = (i / 10) * Math.PI * 2; return { at: [Math.sin(a) * 0.085, 1.395 + 0.012 * Math.cos(a), 0.008 - Math.cos(a) * 0.075] as V3, r: 0.02, flat: 0.8, skin: [['chest', 1]] as const }; }), 5, { piece: 'iron', density: 0.8 }));
// ghost light streaming off the crown
for (let i = 0; i < 11; i++) {
  const [x, k] = [((i * 0.618) % 1) - 0.5, (i * 0.37) % 1];
  const a = headPoint(H, [x * 0.5, 0.26 - k * 0.22, -0.14 - k * 0.12]);
  charts.push(spike(a, add(a, [x * 0.07, 0.03 + 0.035 * k, -0.1 - 0.06 * ((i * 0.27) % 1)]), 0.021, [['head', 1]], 'ghost', { sides: 4, steps: 3, flat: 0.5, bend: [0, i % 2 ? 0.018 : -0.012, 0], tint: k }));
}
charts.push(loft('leather', ([[-0.15, 1.36, 0.06], [-0.1, 1.31, 0.098], [-0.03, 1.25, 0.116], [0.05, 1.19, 0.112], [0.12, 1.15, 0.06], [0.135, 1.16, -0.02], [0.08, 1.22, -0.11], [-0.02, 1.3, -0.135], [-0.12, 1.37, -0.09]] as V3[]).map((at) => ({ at, w: 0.0035, h: 0.015, skin: [['chest', 1]] as const })), [0, 0, 1], { density: 0.6 }));

const ivory = (p: V3): Texel => {
  const f = fbm(p[0] * 14, p[1] * 14, p[2] * 14, 4);
  const g = fbm(p[0] * 90, p[1] * 60, p[2] * 90, 3);
  const c = mix3([0.7, 0.7, 0.58], [0.33, 0.37, 0.3], smooth(0.4, 0.72, f));
  return { c: mul(c, 0.8 + g * 0.35), rough: 0.68, h: g * 0.0012 };
};

export const skeleton: CreatureSource = {
  id: 'skeleton',
  height: 1.7,
  far: ['skin'],
  bones: bipedBones(b),
  charts,
  occluders: [fieldOf(limbs), fieldOf(trunk), fieldOf(head), fieldOf(jaw)],
  aoReach: 0.07,
  nearOnly: ['smallRib', 'smallBone', 'rim', 'leather'],
  glow: [0.12, 1.25, 0.6],
  paint: ({ piece, p, uv }) => {
    if (piece === 'cloth') return clothTexel(p, [0.15, 0.17, 0.19], [0.07, 0.08, 0.095], uv);
    if (piece === 'leather') return leatherTexel(p, [0.3, 0.19, 0.12]);
    if (piece === 'plank') return woodTexel(p, [0, 1, 0], [0.4, 0.27, 0.17], [0.17, 0.11, 0.07]);
    if (piece === 'iron' || piece === 'rim') { const t = ironTexel(p, 0.2); return { ...t, c: mul(mix3(t.c, [0.17, 0.2, 0.27], 0.7), 0.6 + 0.8 * fbm(p[0] * 30, p[1] * 30, p[2] * 30, 3)) }; }
    if (piece === 'blade') {
      // rust over dark steel, ghost light along cracks
      const t = ironTexel(p, 0.55);
      const k = smooth(0.03, 0.01, Math.abs(fbm(p[0] * 22 + 5, p[1] * 22, p[2] * 22, 2) - 0.5));
      return { ...t, c: mix3(mul(t.c, 0.8), [0.35, 1, 0.6], k * 0.8), glow: k * 0.8 };
    }
    let t = ivory(p);
    if (piece === 'skull') {
      const socket = Math.min(...SIDES.map(([, m]) => Math.hypot(...(add(p, mul(headPoint(H, m([0.112, 0, 0.25])), -1)) as [number, number, number]))));
      t = blend({ c: [0.07, 0.05, 0.04], rough: 0.9 }, t, smooth(0.012, 0.027, socket));
      const nose = Math.hypot(p[0], (p[1] - headPoint(H, [0, -0.085, 0])[1]) * 0.7, p[2] - headPoint(H, [0, 0, 0.32])[2]);
      t = blend({ c: [0.07, 0.05, 0.04], rough: 0.9 }, t, smooth(0.006, 0.016, nose));
      // sutures
      const line = Math.abs(p[0] - 0.004 * Math.sin(p[1] * 260 + p[2] * 210));
      if (p[1] > H.at[1] + 0.03 && p[2] < H.at[2]) t = { ...t, c: mul(t.c, 0.6 + 0.4 * smooth(0, 0.0025, line)) };
    }
    return t;
  },
  swatches: {
    tooth: hornSwatch([0.6, 0.48, 0.3], [0.85, 0.78, 0.6]),
    ghost: (u, v) => ({ c: mix3([0.5, 1, 0.72], [0.06, 0.5, 0.3], v), rough: 1, glow: 0.75 - v * (0.35 + 0.3 * u) }),
    iron: (u, v) => { const t = ironTexel([u * 0.12, v * 0.12, 0.3], 0.2); return { ...t, c: mix3(t.c, [0.17, 0.2, 0.27], 0.7) }; },
    eye: (u, v) => ({ ...eyeSwatch([0.8, 1, 0.85], [0.25, 0.95, 0.5], [0.02, 0.1, 0.05], 0.14, 0.4)(u, v), glow: 1 - smooth(0.2, 0.5, v) }),
  },
};
