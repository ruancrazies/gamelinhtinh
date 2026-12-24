/** Ong sát thủ: hovering bee, abdomen hanging down to a dripping sting. Sculpted one metre tall, wings not counted. */
import type { CreatureSource, Texel } from '../lib/creature/bake.ts';
import { add, ball, capsule, ellipsoid, fbm, fieldOf, mix3, mul, norm, sculpt, sheet, smooth, spike, sub, tube, type BoneDef, type Chart, type Shape, type SheetPoint, type V3 } from '../lib/creature/sculpt.ts';
import { chain, pairBones, SIDES, tufts } from '../lib/creature/kit.ts';
import { scaled } from '../lib/creature/quad.ts';

const LEGS: ReadonlyArray<readonly [V3, V3, V3, V3]> = [
  [[0.08, 0.74, 0.12], [0.26, 0.68, 0.3], [0.31, 0.43, 0.25], [0.34, 0.2, 0.32]],
  [[0.1, 0.73, 0.02], [0.35, 0.65, 0.02], [0.37, 0.36, -0.05], [0.42, 0.1, -0.01]],
  [[0.09, 0.74, -0.08], [0.3, 0.65, -0.2], [0.31, 0.33, -0.27], [0.34, 0.04, -0.27]],
];
/** Root, tip, half width at the widest, and lean of each wing. */
const WINGS: ReadonlyArray<{ root: V3; tip: V3; back: V3 }> = [
  { root: [0.09, 0.98, 0.04], tip: [0.8, 1.36, -0.1], back: [0.02, -0.12, -0.3] },
  { root: [0.09, 0.95, -0.06], tip: [0.6, 1.12, -0.32], back: [-0.03, -0.1, -0.24] },
];
const ABDOMEN: V3[] = [[0, 0.84, -0.15], [0, 0.7, -0.33], [0, 0.5, -0.5]];

const bones: BoneDef[] = [
  { name: 'root', parent: null, at: [0, 0, 0] },
  { name: 'body', parent: 'root', at: [0, 0.86, 0] },
  { name: 'head', parent: 'body', at: [0, 0.82, 0.16] },
  ...pairBones('mandible', 'head', [0.045, 0.69, 0.33]),
  ...pairBones('antenna', 'head', [0.045, 0.88, 0.36]),
  ...chain('abdomen', 'body', ABDOMEN),
  ...WINGS.flatMap((w, i) => pairBones(`wing${i}`, 'body', w.root)),
  ...LEGS.flatMap(([a, b, c], i) => [...pairBones(`leg${i}`, 'body', a), ...pairBones(`knee${i}`, `leg${i}*`, b), ...pairBones(`ankle${i}`, `knee${i}*`, c)]),
];

const thorax: Shape[] = [
  ellipsoid('body', [0, 0.86, 0], [0.165, 0.16, 0.18], 0.02),
  ellipsoid('body', [0, 0.78, 0.0], [0.12, 0.1, 0.15], 0.05),
  capsule('body', [0, 0.84, 0.13], [0, 0.82, 0.2], 0.07, 0.055, 0.03),
  capsule('abdomen0', [0, 0.84, -0.14], [0, 0.8, -0.22], 0.055, 0.06, 0.03),
];
const head: Shape[] = [
  ellipsoid('head', [0, 0.79, 0.28], [0.125, 0.15, 0.09], 0.02, [0.25, 0, 0]),
  ellipsoid('head', [0, 0.71, 0.32], [0.07, 0.07, 0.05], 0.04),
];
const abdomen: Shape[] = [
  ellipsoid('abdomen0', [0, 0.75, -0.28], [0.17, 0.155, 0.13], 0.02, [-0.75, 0, 0]),
  ellipsoid('abdomen1', [0, 0.64, -0.39], [0.185, 0.17, 0.13], 0.06, [-0.85, 0, 0]),
  ellipsoid('abdomen2', [0, 0.49, -0.5], [0.155, 0.14, 0.14], 0.06, [-1, 0, 0]),
  capsule('abdomen2', [0, 0.45, -0.53], [0, 0.26, -0.585], 0.115, 0.036, 0.05),
];
const [thoraxField, headField, abdomenField] = [fieldOf(thorax), fieldOf(head), fieldOf(abdomen)];

const charts: Chart[] = [
  ...sculpt(thorax, { piece: 'thorax', cell: 0.013, tris: 520, soft: 0.02 }),
  ...sculpt(head, { piece: 'head', cell: 0.01, tris: 420, soft: 0.02, density: 1.4 }),
  ...sculpt(abdomen, { piece: 'abdomen', cell: 0.014, tris: 800, soft: 0.03 }),
  spike([0, 0.28, -0.58], [0, 0.03, -0.575], 0.026, [['abdomen2', 1]], 'sting', { sides: 6, steps: 4, bend: [0, 0, -0.02] }),
  ball([0, 0.022, -0.575], 0.017, [0, 1, 0], [['abdomen2', 1]], 'venom', { seg: 6, rings: 5 }),
  ball([0, 0.075, -0.583], 0.013, [0, 1, 0], [['abdomen2', 1]], 'venom', { seg: 6, rings: 4 }),
];

for (const [s, m] of SIDES) {
  // compound eyes wrap the sides of the head
  charts.push(ball(m([0.09, 0.81, 0.305]), 0.098, m([0.82, 0.05, 0.5]), [['head', 1]], 'eye', { seg: 14, rings: 10, squash: 0.55 }));
  // elbowed feelers
  const f = [[0.045, 0.88, 0.36], [0.1, 0.99, 0.43], [0.16, 0.96, 0.53], [0.21, 0.86, 0.62]] as const;
  charts.push(tube(f.map((p, i) => ({ at: m(p as V3), r: [0.013, 0.012, 0.0145, 0.009][i], skin: [[`antenna${s}`, 1]] as const })), 5, { piece: 'leg', density: 0.8 }));
  // toothed mandibles closing towards the middle
  const jaw = [[`mandible${s}`, 1]] as const;
  charts.push(spike(m([0.055, 0.68, 0.335]), m([0.012, 0.565, 0.385]), 0.03, jaw, 'jaw', { sides: 5, steps: 3, bend: m([0.035, 0, 0.012]) }));
  charts.push(spike(m([0.06, 0.625, 0.36]), m([0.022, 0.61, 0.375]), 0.013, jaw, 'jaw', { sides: 4 }));

  LEGS.forEach((pts, i) => {
    const [a, b, c, d] = pts.map(m);
    const names = [`leg${i}${s}`, `knee${i}${s}`, `ankle${i}${s}`];
    const seg = (p: V3, q: V3, ra: number, rb: number, bone: string, from: string) => [
      { at: mix3(p, q, 0.02), r: ra * 0.7, skin: [[from, 0.5], [bone, 0.5]] as const },
      { at: mix3(p, q, 0.2), r: ra * 1.1, skin: [[bone, 1]] as const },
      { at: mix3(p, q, 0.9), r: rb * 1.12, skin: [[bone, 1]] as const },
    ];
    charts.push(tube([...seg(a, b, 0.034, 0.028, names[0], 'body'), ...seg(b, c, 0.032, 0.026, names[1], names[0]), ...seg(c, d, 0.02, 0.012, names[2], names[1]), { at: d, r: 0.01, skin: [[names[2], 1]] as const }], 6, { piece: 'leg', density: 0.8 }));
    const out = norm(sub(d, c));
    for (const k of [-1, 1]) charts.push(spike(d, add(d, [k * 0.022, -0.02, 0.03]), 0.009, [[names[2], 1]], 'jaw', { sides: 3 }));
    // stiff hairs along the shin
    for (let k = 0; k < 7; k++) {
      const at = mix3(b, c, 0.12 + k * 0.125);
      charts.push(spike(at, add(at, add(mul(out, 0.025), [m([k % 2 ? 0.05 : -0.035, 0, 0])[0], 0, k % 3 ? -0.03 : 0.035])), 0.006, [[names[1], 1]], 'hair', { tint: k / 7 }));
    }
  });

  WINGS.forEach((w, i) => {
    const bone = [[`wing${i}${s}`, 1]] as const;
    const edge = (t: number): V3 => add(mix3(w.root, w.tip, t), [0, 0.05 * Math.sin(Math.PI * t), 0.035 * Math.sin(Math.PI * t)]);
    /** Chord across the wing: narrow at the root, broad and rounded towards the tip. */
    const wide = (t: number): number => (i ? 0.95 : 0.85) * Math.pow(Math.sin(Math.PI * Math.min(1, 0.1 + t * 0.78)), 0.8) * (t > 0.86 ? 1 - smooth(0.86, 1.04, t) : 1);
    const at = (t: number, c: number): V3 => add(edge(t), mul(w.back, wide(t) * c));
    const rows: SheetPoint[][] = Array.from({ length: 9 }, (_, k) => Array.from({ length: 4 }, (_x, j) => ({ p: m(at(k / 8, j / 3)), skin: bone })));
    charts.push(...sheet(rows, { piece: 'wing', material: 'wing', density: 0.04, thick: 0.003 }));
    const vein = (pts: V3[], r: number): void => void charts.push(tube(pts.map((p, k) => ({ at: m(p), r: r * (1 - (0.6 * k) / pts.length), skin: bone })), 3, { piece: 'vein', density: 0.4 }));
    vein([0, 0.25, 0.5, 0.75, 1].map((t) => at(t, 0)), 0.011);
    vein([0.02, 0.3, 0.6, 0.93].map((t) => at(t, 0.32 + 0.1 * t)), 0.006);
    vein([0.02, 0.25, 0.5, 0.78].map((t) => at(t, 0.6 + 0.35 * t)), 0.006);
    vein([0.02, 0.2, 0.42].map((t) => at(t, 0.8 + 0.45 * t)), 0.005);
    for (const [t, a, b] of [[0.3, 0, 0.36], [0.55, 0, 0.38], [0.42, 0.35, 0.74], [0.66, 0.38, 0.85], [0.8, 0, 0.4]] as const) vein([at(t, a), at(t + 0.05, b)], 0.004);
  });
}

const around = (c: V3, r: number, low: number) => (rnd: () => number): { from: V3; to: V3 } => {
  const a = rnd() * Math.PI * 2;
  const y = low + rnd() * (1 - low);
  const w = Math.sqrt(Math.max(0, 1 - y * y));
  return { from: add(c, mul([Math.sin(a) * w, y, Math.cos(a) * w], r)), to: c };
};
charts.push(
  // golden collar and pelt of the thorax, bald shield on top
  ...tufts({
    field: thoraxField, shapes: thorax, count: 300, seed: 14, soft: 0.02,
    from: around([0, 0.85, 0], 0.5, -0.75),
    hair: (p, n, r) => {
      const shield = Math.hypot(p[0] / 0.1, (p[2] + 0.02) / 0.12);
      if (p[1] > 0.95 && shield < 1) return null;
      return { dir: add([0, -0.1, -0.35], mul(n, 0.9)), length: 0.05 + r() * 0.035, width: 0.0085 };
    },
  }),
  ...tufts({ field: headField, shapes: head, count: 45, seed: 15, soft: 0.02, swatch: 'hair', from: around([0, 0.8, 0.28], 0.4, 0.1), hair: (p, n, r) => (Math.abs(p[0]) > 0.06 ? null : { dir: add([0, 0.4, 0], n), length: 0.035 + r() * 0.03, width: 0.006 }) }),
  ...tufts({ field: abdomenField, shapes: abdomen, count: 170, seed: 16, soft: 0.03, swatch: 'hair', from: around([0, 0.6, -0.42], 0.6, -1), hair: (_, n, r) => ({ dir: add([0, -0.7, -0.35], mul(n, 0.6)), length: 0.03 + r() * 0.03, width: 0.006 }) }),
);

const horn = (p: V3, c: V3): Texel => {
  const g = fbm(p[0] * 45, p[1] * 45, p[2] * 45, 3);
  return { c: mul(c, 0.65 + g * 0.7), rough: 0.34 + g * 0.25, h: g * 0.002 };
};
const DARK: V3 = [0.15, 0.115, 0.095];

export const killerBee: CreatureSource = scaled({
  id: 'killer_bee',
  height: 0.4,
  far: ['skin'],
  bones,
  charts,
  occluders: [thoraxField, headField, abdomenField],
  aoReach: 0.09,
  glow: [0.25, 0.9, 0.06],
  materials: { wing: { color: [0.62, 0.4, 0.19], rough: 0.25, opacity: 0.42 } },
  paint: ({ piece, p, n }) => {
    if (piece === 'leg') return horn(p, [0.2, 0.135, 0.105]);
    if (piece === 'vein') return { c: [0.27, 0.155, 0.085], rough: 0.6 };
    if (piece === 'head') return horn(p, [0.19, 0.16, 0.14]);
    if (piece === 'thorax') {
      const shield = smooth(1.05, 0.9, Math.hypot(p[0] / 0.1, (p[2] + 0.02) / 0.12)) * smooth(0.5, 0.8, n[1]);
      const t = horn(p, [0.2, 0.17, 0.155]);
      return { ...t, c: mix3(mul([0.42, 0.27, 0.13], 0.6 + 0.5 * fbm(p[0] * 60, p[1] * 60, p[2] * 60, 2)), t.c, shield), rough: 0.9 - shield * 0.55 };
    }
    // abdomen: overlapping plates, amber with ragged black edges
    const d = norm([0, -0.78, -0.62]);
    const along = (p[1] - 0.84) * d[1] + (p[2] + 0.15) * d[2];
    const k = along / 0.095 + 0.35 * Math.abs(p[0]) + (fbm(p[0] * 20, p[1] * 20, p[2] * 20, 3) - 0.5) * 0.45;
    const f = k - Math.floor(k);
    const amber = smooth(0.12, 0.28, f) * smooth(0.82, 0.62, f) * smooth(6.2, 5.4, k);
    const t = horn(p, mix3(DARK, [0.86, 0.5, 0.14], amber));
    return { ...t, h: (t.h ?? 0) + f * 0.012, c: mul(t.c, 0.72 + 0.4 * smooth(-0.6, 0.6, n[1] - n[2] * 0.3)) };
  },
  swatches: {
    eye: (u, v) => ({ c: mul(mix3([0.4, 0.06, 0.06], [0.12, 0.02, 0.025], v * 1.4), 0.75 + 0.35 * Math.abs(Math.sin(u * 60) * Math.sin(v * 60))), rough: 0.14 }),
    jaw: (u, v) => ({ c: mul(mix3([0.2, 0.13, 0.1], [0.06, 0.045, 0.04], v), 0.8 + u * 0.4), rough: 0.25 }),
    sting: (_, v) => ({ c: mix3([0.17, 0.09, 0.07], [0.36, 0.08, 0.05], v), rough: 0.18 }),
    venom: () => ({ c: [0.5, 0.85, 0.2], rough: 0.08, glow: 0.8 }),
    hair: (u, v) => ({ c: mul(mix3([0.2, 0.14, 0.09], [0.5, 0.34, 0.17], v), 0.7 + u * 0.5), rough: 0.9 }),
    tuft: (u, v) => ({ c: mul(mix3([0.38, 0.23, 0.1], [0.83, 0.58, 0.27], v), 0.7 + u * 0.45), rough: 0.92 }),
  },
}, 0.4);
