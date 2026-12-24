/** Tiểu linh: child of the wind, masked face, body running out into a whirl. Sculpted one metre tall. */
import type { CreatureSource, Texel } from '../lib/creature/bake.ts';
import { armShapes, both, chain, hand, pairBones, SIDES, type Biped, tilt } from '../lib/creature/kit.ts';
import { scaled } from '../lib/creature/quad.ts';
import { add, ball, capsule, ellipsoid, fbm, fieldOf, mix3, mul, norm, rng, sculpt, sheet, smooth, spike, streaks, type BoneDef, type Chart, type Shape, type SheetPoint, type V3 } from '../lib/creature/sculpt.ts';

const TAIL: V3[] = [[0, 0.4, 0], [0, 0.29, 0], [0, 0.18, 0], [0, 0.085, 0]];
const arm = { shoulder: [0.112, 0.605, 0], elbow: [0.185, 0.46, -0.02], wrist: [0.23, 0.335, 0.04] } as const;
const bones: BoneDef[] = [
  { name: 'root', parent: null, at: [0, 0, 0] },
  { name: 'hips', parent: 'root', at: [0, 0.42, 0] },
  { name: 'chest', parent: 'hips', at: [0, 0.52, 0] },
  { name: 'head', parent: 'chest', at: [0, 0.68, 0.01] },
  ...['hair0', 'hair1', 'hair2'].map((name, i): BoneDef => ({ name, parent: 'head', at: [0, 0.83 - i * 0.06, -0.05] })),
  ...pairBones('arm', 'chest', arm.shoulder),
  ...pairBones('forearm', 'arm*', arm.elbow),
  ...pairBones('hand', 'forearm*', arm.wrist),
  ...chain('tail', 'hips', TAIL),
  { name: 'swirl0', parent: 'hips', at: [0, 0.42, 0] },
  { name: 'swirl1', parent: 'tail1', at: [0, 0.22, 0] },
  { name: 'orbit', parent: 'root', at: [0, 0.4, 0] },
];
const body: Shape[] = [
  ellipsoid('chest', [0, 0.57, 0], [0.105, 0.09, 0.066], 0.03),
  capsule('hips', [0, 0.4, 0], [0, 0.5, 0], 0.075, 0.07, 0.04),
  ...both((s, m) => [ellipsoid('chest', m([0.048, 0.585, 0.045]), [0.05, 0.034, 0.024], 0.02), ellipsoid(`arm${s}`, m([0.115, 0.6, 0]), [0.036, 0.038, 0.036], 0.025)]),
  capsule('chest', [0, 0.62, 0], [0, 0.7, 0.005], 0.034, 0.032, 0.025),
  ...armShapes({ ...arm } as unknown as Biped, { arm: [0.032, 0.022, 0.016, 0.03, 0.025], leg: [0, 0, 0, 0, 0], k: 0.02 }),
  capsule('tail0', TAIL[0], TAIL[1], 0.088, 0.098, 0.04),
  capsule('tail1', TAIL[1], TAIL[2], 0.098, 0.066, 0.03),
  capsule('tail2', TAIL[2], TAIL[3], 0.066, 0.034, 0.03),
  capsule('tail3', TAIL[3], [0.012, 0.012, 0.0], 0.034, 0.006, 0.02),
];
/** Strands of wind winding down the lower body. */
const twist = (x: number, y: number, z: number): number => {
  const low = smooth(0.46, 0.34, y);
  return low ? Math.sin(Math.atan2(x, z) * 3 + y * 46) * 0.013 * low * smooth(0.0, 0.1, y) : 0;
};
const head: Shape[] = [
  ellipsoid('head', [0, 0.815, 0], [0.093, 0.098, 0.1], 0.02),
  ellipsoid('head', [0, 0.75, 0.03], [0.068, 0.085, 0.06], 0.05),
  ellipsoid('head', [0, 0.69, 0.05], [0.026, 0.024, 0.028], 0.035),
  ellipsoid('head', [0, 0.775, 0.088], [0.012, 0.045, 0.016], 0.018),
  ...both((_, m) => [ellipsoid('head', m([0.04, 0.782, 0.1]), [0.029, 0.0145, 0.022], 0.012, tilt(m, [0, 0.4, 0.28]), true)]),
];
const [field, headField] = [fieldOf(body, twist), fieldOf(head)];
const charts: Chart[] = [
  ...sculpt(body, { piece: 'body', cell: 0.0105, tris: 1900, soft: 0.025, bump: twist }),
  ...sculpt(head, { piece: 'face', cell: 0.0082, tris: 620, soft: 0.02, density: 1.3 }),
];
for (const [s, m] of SIDES) {
  charts.push(ball(m([0.0395, 0.7815, 0.0725]), 0.0205, m([0.35, 0, 1]), [['head', 1]], 'eye', { seg: 8, rings: 5 }));
  charts.push(...hand(s, m, arm.wrist, { size: 0.125, thick: 0.0078, curl: 0.22, claw: 0.014, tris: 230, dir: [0.12, -0.95, 0.25] }));
}
// hair of streaming air
const r = rng(17);
for (let i = 0; i < 46; i++) {
  const a = (r() - 0.5) * Math.PI * 1.7;
  const y = 0.79 + r() * 0.115;
  const from: V3 = [Math.sin(a) * 0.066 * (1.35 - (y - 0.79) * 5), y - 0.012, -Math.cos(a) * 0.062];
  const l = 0.14 + r() * 0.16;
  const out = norm([from[0] * 7, 0.45 + r() * 0.75, -0.9 - r() * 0.4]);
  charts.push(spike(from, add(from, mul(out, l)), 0.0145 + r() * 0.007, [[`hair${i % 3}`, 1]], 'hair', { sides: 4, steps: 4, flat: 0.45, tint: r(), bend: [(r() - 0.5) * 0.09, (r() - 0.35) * 0.1, (r() - 0.5) * 0.05] }));
}
// ribbons of wind around the waist, the tail and the arms
const ribbon = (bone: string, y0: number, y1: number, turns: number, r0: number, r1: number, start: number, wide: number): void => {
  const n = 18;
  charts.push(...sheet(Array.from({ length: n }, (_, i): SheetPoint[] => {
    const t = i / (n - 1);
    const a = start + t * turns * Math.PI * 2;
    const rr = r0 + (r1 - r0) * t;
    const w = wide * Math.sin(Math.PI * Math.min(1, 0.04 + t * 0.92));
    return [-1, 1].map((k) => ({ p: [Math.sin(a) * (rr + k * w * 0.35), y0 + (y1 - y0) * t + k * w, Math.cos(a) * (rr + k * w * 0.35)] as V3, skin: [[bone, 1]] as const }));
  }), { piece: 'wind', material: 'wind', density: 0.05, thick: 0.002 }));
};
ribbon('swirl0', 0.5, 0.36, 1.25, 0.115, 0.15, 0.4, 0.014);
ribbon('swirl0', 0.45, 0.3, 1.3, 0.13, 0.135, 3.4, 0.017);
ribbon('swirl1', 0.36, 0.17, 1.5, 0.15, 0.09, 1.2, 0.016);
ribbon('swirl1', 0.26, 0.05, 1.6, 0.12, 0.045, 4.2, 0.012);
// leaves caught in the draught
for (let i = 0; i < 7; i++) {
  const a = i * 2.4;
  const c: V3 = [Math.sin(a) * (0.2 + (i % 3) * 0.035), 0.16 + i * 0.075, Math.cos(a) * (0.2 + (i % 3) * 0.035)];
  const d = norm([Math.cos(a), 0.7 * (i % 2 ? 1 : -1), -Math.sin(a)]);
  charts.push(spike(add(c, mul(d, -0.026)), add(c, mul(d, 0.03)), 0.014, [['orbit', 1]], 'leaf', { sides: 4, steps: 2, flat: 0.2, tint: r(), bend: [0, 0.01, 0] }));
}

const LIGHT: V3 = [0.66, 0.85, 0.8];
const DEEP: V3 = [0.2, 0.39, 0.38];
const wind = (p: V3, flow: V3): Texel => {
  const s = streaks(p, flow, 110, 0.07, 12) * 0.6 + streaks(p, flow, 45, 0.14, 14) * 0.4;
  const g = fbm(p[0] * 9, p[1] * 9, p[2] * 9, 3);
  return { c: mul(mix3(DEEP, LIGHT, smooth(0.2, 0.8, s * 0.75 + g * 0.35)), 0.95), rough: 0.55, h: s * 0.003, glow: 0.05 + 0.1 * smooth(0.55, 0.8, s) };
};
/** Rune strokes on the breastbone, in units of 1 cm: segments x0,y0,x1,y1. */
const RUNES = [[-4.2, 2, -4.2, -1.2], [-4.2, 2, -2.4, 1], [-2.4, 1, -4.2, 0.2], [0, 2.3, 0, -2.4], [0, 2.3, 1.1, 1.1], [0, -0.4, -1.1, -1.4], [2.4, 2, 4.2, 1.2], [4.2, 1.2, 2.6, 0], [2.6, 0, 4.2, -1.2]];
const rune = (x: number, y: number): number => {
  let d = 9;
  for (const [a, b, c, e] of RUNES) {
    const [ux, uy] = [c - a, e - b];
    const t = Math.max(0, Math.min(1, ((x - a) * ux + (y - b) * uy) / (ux * ux + uy * uy)));
    d = Math.min(d, Math.hypot(x - a - ux * t, y - b - uy * t));
  }
  return smooth(0.42, 0.2, d);
};

export const minorSpirit: CreatureSource = scaled({
  id: 'minor_spirit',
  height: 0.6,
  far: ['skin'],
  bones,
  charts,
  occluders: [field, headField],
  aoReach: 0.07,
  glow: [0.5, 1.25, 1.2],
  materials: { wind: { color: [0.66, 0.88, 0.84], rough: 0.5, opacity: 0.5 } },
  paint: ({ piece, p, n }) => {
    if (piece === 'face') {
      const g = fbm(p[0] * 30, p[1] * 30, p[2] * 30, 3);
      const eye = Math.hypot((Math.abs(p[0]) - 0.04) / 1.6, p[1] - 0.782);
      const front = smooth(0.0, 0.05, p[2]);
      const t = wind(p, [0, 0.2, -1]);
      return { c: mul(mix3(t.c, mix3([0.5, 0.7, 0.66], [0.72, 0.88, 0.84], g), front), 0.55 + 0.45 * smooth(0.012, 0.03, eye)), rough: 0.45, glow: 0.04 };
    }
    const a = Math.atan2(p[0], p[2]);
    const flow: V3 = p[1] < 0.42 && Math.abs(p[0]) < 0.16 ? [Math.cos(a), -0.45, -Math.sin(a)] : [0, -1, 0.1];
    const t = wind(p, flow);
    const strands = p[1] < 0.42 ? 0.5 + 0.5 * Math.sin(a * 3 + p[1] * 46) : 0.75;
    const mark = piece === 'body' && n[2] > 0.3 && Math.abs(p[0]) < 0.06 ? rune(p[0] * 100, (p[1] - 0.572) * 100) : 0;
    return { ...t, c: mix3(mul(t.c, 0.6 + 0.5 * strands), [0.85, 1, 0.97], mark), glow: Math.max(t.glow ?? 0, mark * 0.75) };
  },
  swatches: {
    eye: () => ({ c: [0.95, 1, 1], rough: 0.2, glow: 1 }),
    claw: () => ({ c: [0.5, 0.72, 0.68], rough: 0.5 }),
    hair: (u, v) => ({ c: mul(mix3([0.35, 0.56, 0.53], [0.76, 0.93, 0.89], v), 0.8 + u * 0.3), rough: 0.6, glow: 0.05 + 0.12 * v }),
    leaf: (u, v) => ({ c: mul(mix3([0.42, 0.44, 0.17], [0.33, 0.48, 0.16], v), 0.7 + u * 0.5), rough: 0.7 }),
  },
}, 0.6);
