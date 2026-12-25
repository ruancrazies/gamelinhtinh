/**
 * Mạnh Chương's head: a long wedge of a face covered in jade meanders, amber eyes under flowing orange brows, a crown of
 * gilded roots out of which the emerald antlers grow back along the neck, and a great white mane behind.
 * Head space: the roots of the antlers at the origin, nose at z = 1, looking along +Z.
 */
import type { Texel } from '../lib/creature/bake.ts';
import { facet, frame, horn, lock, strand } from '../lib/creature/dragon.ts';
import { ball, capsule, ellipsoid, fbm, mix3, mul, noise, norm, rng, sculpt, smooth, spike, type Chart, type Shape, type SkinWeight, type V3 } from '../lib/creature/sculpt.ts';

export const FACE = 0.28;
const S = FACE;
/** How far open the mouth is sculpted. */
const GAPE = 0.6;
/** Square scrolls, 1 on the line, one per unit of `u` and `v`; neighbours mirror each other so that the lines run on. */
export function meander(u: number, v: number, w = 0.27): number {
  const [i, j] = [Math.floor(u), Math.floor(v)];
  const x = (u - i - 0.5) * (i & 1 ? 1 : -1);
  const y = (v - j - 0.5) * (j & 1 ? 1 : -1);
  const d = (Math.abs(x) ** 4 + Math.abs(y) ** 4) ** 0.25;
  const turn = (((d * 5 - Math.atan2(y, x) / (2 * Math.PI)) % 1) + 1) % 1;
  return smooth(w + 0.05, w - 0.05, Math.abs(turn - 0.5));
}

/** A number in 0..1 that belongs to a cell. */
const cell = (i: number, j: number): number => (((Math.sin(i * 127.1 + j * 311.7) * 43758.5453) % 1) + 1) % 1;
const stroke = (turn: number, w: number): number => smooth(w + 0.07, w - 0.07, Math.abs((((turn % 1) + 1) % 1) - 0.5));
/** Rounded square distance. */
const box = (a: number, b: number): number => (Math.abs(a) ** 3.2 + Math.abs(b) ** 3.2) ** (1 / 3.2);

/**
 * Seal-script panels along a band, `v` 0..1 across it: 1 on the line. Panels are long and short in turn; each holds a scroll,
 * two hooks back to back, or nested frames. `eye` marks the jewel in the middle of a panel.
 */
export function glyph(u: number, v: number, w = 0.27): { line: number; eye: number } {
  // cells of 0.6 to 1.4 units
  const at = u + 0.24 * Math.sin(u * 2.3) + 0.1 * Math.sin(u * 5.1 + 1);
  const i = Math.floor(at);
  const pick = cell(i, 3);
  const flip = cell(i, 8) > 0.5 ? 1 : -1;
  const x = (at - i - 0.5) * 2 * flip;
  const y = (v - 0.5) * 2;
  // a frame open on one side, so that neighbours run into each other
  const open = smooth(0.35, 0.5, Math.abs(y + 0.25 * flip)) + smooth(0.2, 0, x);
  const frame = smooth(0.8, 0.85, box(x, y)) * smooth(1.02, 0.95, Math.abs(x)) * Math.min(1, open);
  const [a, b] = [x / 0.8, y / 0.8];
  if (box(a, b) > 1) return { line: frame, eye: 0 };
  if (pick < 0.36) return { line: Math.max(frame, stroke(box(a, b) * 2.1 - Math.atan2(b, a) / (2 * Math.PI) + 0.1, w)), eye: 0 };
  if (pick < 0.74) {
    // two hooks that share a stem
    const s = b > 0 ? 1 : -1;
    const [c, d] = [a * s, Math.abs(b) * 2 - 1];
    return { line: Math.max(frame, stroke(box(c, d) * 1.65 - Math.atan2(d, c) / (2 * Math.PI) + 0.25, w)), eye: 0 };
  }
  const q = box(a * 0.95, b * 1.1);
  return { line: Math.max(frame, smooth(0.42, 0.5, q) * smooth(0.8, 0.72, q)), eye: smooth(0.4, 0.3, q) };
}

/** Looser marks above the panels: bars across the body of uneven length, some of them ending in a hook. */
export function comb(u: number, v: number): number {
  const at = u + 0.2 * Math.sin(u * 1.7);
  const i = Math.floor(at);
  const x = at - i - 0.5;
  const long = 0.45 + 0.55 * cell(i, 5);
  const bar = smooth(0.24, 0.15, Math.abs(x)) * smooth(long, long - 0.06, v) * smooth(0.0, 0.05, v);
  // every other bar curls over its neighbour
  const s = cell(i >> 1, 11);
  const [a, b] = [(at - (i & ~1) - 1) * 0.62, (v - 0.3 - 0.35 * s) * 2.6];
  const curl = s > 0.45 ? smooth(1, 0.9, box(a * 1.5, b)) : 0;
  return curl > 0 ? Math.max(bar * (1 - curl), curl * stroke(box(a * 1.5, b) * 2 - Math.atan2(b, a) / (2 * Math.PI), 0.25)) : bar;
}

export function mengzhangHead(at: V3) {
  const { P, local } = frame(at, S, 0.06);
  type T3 = [number, number, number];
  const E = (b: string, c: T3, r: V3, k: number, rot: V3 = [0, 0, 0], carve = false): Shape => ellipsoid(b, P(...c), mul(r, S), k * S, rot, carve);
  const C = (b: string, a: T3, d: T3, ra: number, rb: number, k: number): Shape => capsule(b, P(...a), P(...d), ra * S, rb * S, k * S);
  const both = [1, -1];

  const skull: Shape[] = [
    E('head', [0, -0.02, 0.02], [0.3, 0.22, 0.34], 0.08),
    C('head', [0, 0.06, 0.12], [0, 0.03, 0.55], 0.17, 0.125, 0.07),
    C('head', [0, -0.01, 0.55], [0, -0.03, 0.88], 0.13, 0.105, 0.05),
    E('head', [0, -0.01, 0.94], [0.15, 0.1, 0.1], 0.04),
    // two ridges from the brow to the nose with a groove between them
    ...both.flatMap((d) => [
      C('head', [d * 0.075, 0.11, 0.52], [d * 0.06, 0.05, 0.86], 0.055, 0.045, 0.03),
      C('head', [d * 0.12, 0.18, 0.12], [d * 0.1, 0.16, 0.46], 0.08, 0.06, 0.04),
      // brow, cheekbone, lip
      C('head', [d * 0.14, 0.18, 0.51], [d * 0.3, 0.165, 0.27], 0.045, 0.06, 0.03),
      C('head', [d * 0.17, 0.0, 0.56], [d * 0.31, -0.02, 0.22], 0.045, 0.07, 0.04),
      C('head', [d * 0.11, -0.095, 0.92], [d * 0.18, -0.1, 0.6], 0.04, 0.045, 0.03),
      C('head', [d * 0.18, -0.1, 0.6], [d * 0.275, -0.13, 0.12], 0.045, 0.06, 0.03),
      E('head', [d * 0.27, 0.0, 0.05], [0.1, 0.17, 0.2], 0.05),
      // nostrils: raised rims around deep holes
      E('head', [d * 0.1, 0.055, 0.95], [0.058, 0.045, 0.065], 0.02),
      E('head', [d * 0.108, 0.05, 1.005], [0.028, 0.024, 0.04], 0.008, [0, d * 0.4, 0], true),
      E('head', [d * 0.245, 0.08, 0.465], [0.075, 0.04, 0.1], 0.012, [0, d * -0.5, d * 0.35], true),
      // eyelids
      C('head', [d * 0.17, 0.112, 0.54], [d * 0.285, 0.13, 0.37], 0.02, 0.024, 0.01),
      C('head', [d * 0.18, 0.038, 0.53], [d * 0.29, 0.05, 0.37], 0.016, 0.018, 0.01),
    ]),
    E('head', [0, -0.24, 0.48], [0.15, 0.11, 0.42], 0.025, [0, 0, 0], true),
  ];
  const jaw: Shape[] = [
    ...both.flatMap((d) => [
      C('jaw', [d * 0.24, -0.16, 0.06], [d * 0.18, -0.38, 0.38], 0.08, 0.068, 0.05),
      C('jaw', [d * 0.18, -0.38, 0.38], [d * 0.085, -0.57, 0.68], 0.07, 0.055, 0.04),
      facet('jaw', P(d * 0.27, -0.08, 0.0), P(d * 0.255, -0.12, 0.16), P(d * 0.2, -0.36, 0.3), 0.045 * S, 0.05 * S),
    ]),
    E('jaw', [0, -0.42, 0.34], [0.2, 0.07, 0.42], 0.05, [GAPE, 0, 0]),
    E('jaw', [0, -0.2, 0.05], [0.22, 0.11, 0.16], 0.06),
    E('jaw', [0, -0.605, 0.71], [0.115, 0.075, 0.085], 0.04, [GAPE, 0, 0]),
    // tongue
    C('jaw', [0, -0.27, 0.2], [0, -0.42, 0.5], 0.075, 0.06, 0.02),
    C('jaw', [0, -0.42, 0.5], [0, -0.455, 0.64], 0.06, 0.03, 0.02),
  ];

  const H: SkinWeight = [['head', 1]];
  const J: SkinWeight = [['jaw', 1]];
  const r = rng(53);
  const charts: Chart[] = [
    ...sculpt(skull, { piece: 'head', cell: 0.0052, tris: 5200, soft: 0.01, density: 2.6, sparse: true }),
    ...sculpt(jaw, { piece: 'jaw', cell: 0.0054, tris: 1900, soft: 0.01, density: 2, sparse: true }),
  ];
  const tooth = (skin: SkinWeight, a: T3, d: T3, w: number, bend: V3 = [0, 0, 0]): void =>
    void charts.push(spike(P(...a), P(...d), w * S, skin, 'tooth', { sides: 6, steps: 3, bend: mul(bend, S), tint: r() }));

  for (const d of both) {
    const s = d > 0 ? 'L' : 'R';
    const Q = (x: number, y: number, z: number): V3 => P(d * x, y, z);
    // needles above and below, tusks that stick out at the corner, curled canines in front
    for (let i = 0; i < 10; i++) {
      const t = i / 9;
      const long = (i === 1 ? 0.15 : 0.075 + 0.02 * ((i * 7) % 3)) * (1 - 0.25 * t);
      tooth(H, [d * (0.085 + 0.15 * t), -0.125 - 0.02 * t, 0.94 - 0.66 * t], [d * (0.1 + 0.15 * t), -0.14 - long, 0.94 - 0.67 * t], 0.018, [0, 0, 0.01]);
      const [y, z] = [-0.545 + 0.27 * t, 0.735 - 0.42 * t];
      const low = (i === 1 ? 0.17 : 0.07 + 0.02 * ((i * 5) % 3)) * (1 - 0.2 * t);
      tooth(J, [d * (0.06 + 0.13 * t), y, z], [d * (0.075 + 0.135 * t), y + low * 0.85, z + low * 0.5], 0.018, [0, 0, 0.01]);
    }
    charts.push(
      horn([Q(0.2, -0.13, 0.5), Q(0.29, -0.2, 0.52), Q(0.36, -0.17, 0.55)], [0.034 * S, 0.026 * S, 0], H, { piece: 'ivory', steps: 7, sides: 8 }),
      horn([Q(0.13, -0.52, 0.66), Q(0.21, -0.47, 0.72), Q(0.22, -0.36, 0.76)], [0.03 * S, 0.023 * S, 0], J, { piece: 'ivory', steps: 7, sides: 8 }),
      ball(Q(0.206, 0.076, 0.45), 0.046 * S, [d * 0.6, 0.08, 0.8], H, 'eye', { seg: 14, rings: 9 }),
    );

    // crown of roots: ribbed, twisting strands of gilded wood that close over the forehead
    const root = (pts: T3[], w: number[], steps = 10, flat = 1): void =>
      void charts.push(horn(pts.map(([x, y, z]) => Q(x, y, z)), w.map((v) => v * S), H, { piece: 'root', steps: steps + 3, sides: 9, flat, density: 1.8, collars: 4 + Math.floor(r() * 2), lip: 0.34 }));
    // a stout finger beside the parting, the great root of the antler, one that swings out sideways, and broken stubs
    root([[0.05, 0.13, 0.14], [0.1, 0.25, 0.02], [0.17, 0.35, -0.12], [0.12, 0.46, -0.3], [0.15, 0.52, -0.44]], [0.055, 0.085, 0.07, 0.055, 0.02], 14);
    root([[0.17, 0.12, 0.16], [0.27, 0.23, 0.0], [0.33, 0.31, -0.2], [0.38, 0.33, -0.44], [0.42, 0.36, -0.6]], [0.06, 0.1, 0.125, 0.115, 0.06], 15);
    root([[0.25, 0.08, 0.14], [0.36, 0.16, -0.02], [0.42, 0.21, -0.22], [0.5, 0.25, -0.4], [0.62, 0.24, -0.5]], [0.05, 0.08, 0.08, 0.062, 0.045], 12);
    root([[0.3, 0.33, -0.16], [0.3, 0.45, -0.24], [0.36, 0.53, -0.38]], [0.05, 0.04, 0.012], 7);
    root([[0.37, 0.14, -0.08], [0.54, 0.12, -0.12], [0.62, 0.2, -0.2], [0.74, 0.21, -0.26]], [0.055, 0.05, 0.04, 0.012], 10);
    // thorns down the cheek
    for (const [x, y, z, l] of [[0.31, 0.0, 0.03, 0.2], [0.31, -0.09, 0.0, 0.17], [0.29, -0.17, 0.0, 0.13], [0.28, 0.12, 0.2, 0.12]]) root([[x, y, z], [x + l * 0.6, y - 0.01, z - l * 0.35], [x + l, y + 0.03, z - l * 0.95]], [0.045, 0.034, 0.003], 7);

    // antlers: slender emerald beams with blunt, finger-like ends, hooks that curl inwards and small nubs
    const antler = (pts: T3[], w: number[], steps = 14): void =>
      void charts.push(horn(pts.map(([x, y, z]) => Q(x, y, z)), w.map((v) => v * S * 1.12), H, { piece: 'antler', steps, sides: 9, density: 1.3 }));
    antler([[0.33, 0.27, -0.3], [0.42, 0.34, -0.7], [0.49, 0.39, -1.08], [0.7, 0.47, -1.24], [0.94, 0.55, -1.31], [1.18, 0.6, -1.48], [1.4, 0.68, -1.88], [1.5, 0.82, -2.36]], [0.05, 0.105, 0.1, 0.088, 0.076, 0.07, 0.056, 0.026], 30);
    antler([[0.46, 0.37, -0.98], [0.4, 0.46, -1.26], [0.4, 0.54, -1.48], [0.52, 0.6, -1.66], [0.58, 0.68, -1.78]], [0.06, 0.082, 0.07, 0.052, 0.026], 15);
    antler([[0.82, 0.51, -1.27], [0.86, 0.59, -1.46], [0.95, 0.66, -1.62], [0.94, 0.74, -1.8]], [0.045, 0.058, 0.044, 0.022], 11);
    antler([[1.14, 0.59, -1.44], [1.12, 0.68, -1.6], [1.16, 0.74, -1.76]], [0.04, 0.042, 0.02], 7);
    antler([[1.3, 0.64, -1.68], [1.46, 0.64, -1.76], [1.56, 0.68, -1.92]], [0.038, 0.036, 0.018], 7);
    antler([[0.44, 0.21, -0.26], [0.66, 0.26, -0.62], [0.94, 0.3, -0.7], [1.12, 0.35, -0.88], [1.24, 0.4, -1.12], [1.42, 0.48, -1.28], [1.48, 0.58, -1.5]], [0.03, 0.07, 0.066, 0.06, 0.05, 0.04, 0.022], 24);
    antler([[0.74, 0.27, -0.64], [0.78, 0.35, -0.82], [0.9, 0.42, -0.94], [0.9, 0.5, -1.1]], [0.04, 0.05, 0.038, 0.018], 9);
    antler([[1.1, 0.34, -0.86], [1.26, 0.33, -0.88], [1.36, 0.36, -1.0]], [0.036, 0.034, 0.016], 6);
    // a splinter where gold turns to green
    antler([[0.46, 0.35, -0.72], [0.58, 0.43, -0.82], [0.64, 0.52, -0.98]], [0.06, 0.036, 0.004], 7);

    // brows: thick orange strands that start over the eye and stream back past the roots
    for (let i = 0; i < 9; i++) {
      const f = i / 8;
      const l = 0.75 + 0.35 * r();
      charts.push(lock([
        Q(0.11 + 0.05 * f, 0.225 - 0.05 * f, 0.5 - 0.02 * i), Q(0.2 + 0.04 * f, 0.27 - 0.07 * f, 0.4), Q(0.33 + 0.05 * f, 0.31 - 0.1 * f, 0.26),
        Q(0.42 + 0.12 * l, 0.25 - 0.1 * f + 0.06 * r(), 0.14 - 0.14 * l), Q(0.45 + 0.27 * l, 0.27 - 0.12 * f + 0.12 * r(), 0.1 - 0.34 * l), Q(0.44 + 0.34 * l + 0.05 * r(), 0.4 - 0.12 * f + 0.14 * r(), 0.08 - 0.62 * l),
      ], [0.02, 0.034, 0.034, 0.028, 0.02, 0.004].map((w) => w * S), [0.2, 0.9, 0.5], H, 'brow', { steps: 12, thick: 0.6, tint: r() }));
    }
    // green tufts where the whiskers grow
    for (let i = 0; i < 6; i++) {
      const a = -0.9 + i * 0.42;
      charts.push(lock([Q(0.12, -0.01, 0.86), Q(0.2, 0.0 + 0.05 * Math.sin(a), 0.86 - 0.02 * i), Q(0.24 + 0.1 * Math.cos(a), 0.02 + 0.13 * Math.sin(a), 0.82 - 0.03 * i)], [0.012, 0.03, 0.002].map((w) => w * S), [0, 1, 0.3], H, 'leaf', { steps: 5, tint: r() }));
    }
    // beard
    for (let i = 0; i < 6; i++) charts.push(lock([P(d * (0.02 + 0.014 * i), -0.66, 0.72 - 0.05 * i), P(d * (0.05 + 0.03 * i), -0.79, 0.6 - 0.05 * i), P(d * (0.1 + 0.05 * i), -0.86 - 0.05 * r(), 0.38 - 0.06 * i), P(d * (0.13 + 0.07 * i), -0.84 - 0.12 * r(), 0.1 + 0.14 * r() - 0.06 * i)], [0.02, 0.034, 0.028, 0.003].map((w) => w * S), [1, 0, 0.2], J, 'mane', { steps: 8, tint: r() * 0.4 }));

    // mane: a full teardrop of hair. Broad strands close over the neck, finer ones lie on top, loose wisps stand out at the end
    for (const [count, deep, wide, loose] of [[15, 0.62, 0.13, 0], [24, 0.86, 0.085, 0.35], [27, 1, 0.05, 0.8]]) for (let i = 0; i < count; i++) {
      const a = -1.0 + 2.62 * ((i + 0.5 * r()) / count); // from under the cheek to the top of the head
      const [c, sn] = [Math.cos(a), Math.sin(a)];
      const top = smooth(-0.5, 0.9, sn);
      const full = 0.95 + 1.15 * top; // short at the cheek, long over the crown
      const long = full * (deep < 0.7 ? 0.78 + 0.16 * r() : 0.6 + 0.5 * r());
      const start = -0.04 - 0.16 * r() * (loose ? 1 : 0.3) - (loose > 0.5 ? 0.3 * r() * full : 0);
      const turn = 0.22 * (r() - 0.5);
      const kick = loose * (r() < 0.45 ? 0.2 + 0.16 * (1 - top) : 0.04);
      const at = (q: number): V3 => {
        const z = start - long * q;
        const f = Math.min(1.1, (-z - 0.04) / full); // how far down the whole mane
        const swell = (0.5 + 1.5 * smooth(0, 0.62, f) - 0.25 * smooth(0.7, 1.1, f)) * deep;
        const b = a + turn * q;
        const e = kick * q ** 3;
        return Q(Math.cos(b) * (0.2 + 0.3 * swell + e), 0.0 + Math.sin(b) * (0.19 + 0.2 * swell + e) + 0.05 * f, z);
      };
      const bone: SkinWeight = deep < 0.7 ? [['head', 0.7], [`mane${s}`, 0.3]] : [[`mane${s}`, 0.75], ['head', 0.25]];
      const w = wide * S * (0.75 + 0.5 * r());
      charts.push(strand([0, 0.25, 0.5, 0.75, 1].map(at), [0.5 * w, w, 1.1 * w, 0.95 * w, (loose ? 0.45 : 0.6) * w], [-sn * d, c, 0.2 * (r() - 0.5)], norm([c * d, sn, 0.25]), bone, 'mane', { steps: loose ? 7 : 6, cut: 1.8 * (r() - 0.5), tint: r(), cup: 0.2 }));
      // seen from afar the broad strands are enough
      if (loose) charts[charts.length - 1] = { ...charts[charts.length - 1]!, piece: 'wisp' };
    }
  }

  /** Colours of the face, over the scales `t`. */
  const paint = (p: V3, n: V3, isJaw: boolean, t: Texel): Texel => {
    const l = local(p);
    const a = Math.abs(l[0]);
    const grain = noise(p[0] * 260, p[1] * 260, p[2] * 160);
    // jade lines on deep blue-green, wound tight between the brows and looser on the snout
    const over = a + Math.max(0, 0.16 - l[1]) * 0.85;
    const bend = 0.35 * (fbm(l[0] * 6, l[1] * 6, l[2] * 6, 2) - 0.5);
    const line = meander(l[2] / 0.115 + bend, over / 0.105 + 0.02 + bend, 0.32);
    const light = mix3([0.07, 0.72, 0.8], [0.24, 0.93, 0.94], smooth(0.2, 0.8, grain));
    const deep: V3 = [0.02, 0.17, 0.23];
    let c = mix3(deep, light, line);
    let h = line * 0.0011;
    // a gold seam down the middle, gold around the eyes
    const seam = smooth(0.012, 0.005, a) * smooth(0.02, 0.05, l[1]) * smooth(0.55, 0.48, l[2]);
    const lid = smooth(0.034, 0.014, Math.abs(Math.hypot((a - 0.25) * 0.9, (l[1] - 0.07) * 1.5, (l[2] - 0.455) * 0.62) - 0.07));
    c = mix3(c, mul([0.9, 0.6, 0.18], 0.75 + 0.4 * grain), isJaw ? 0 : Math.max(seam * 0.8, lid * 0.8));
    const socket = isJaw ? 0 : smooth(0.075, 0.045, Math.hypot((a - 0.24) * 0.8, (l[1] - 0.078) * 1.5, (l[2] - 0.46) * 0.6));
    c = mul(c, 1 - 0.85 * socket);
    const hole = smooth(0.05, 0.03, Math.hypot(a - 0.108, l[1] - 0.05, (l[2] - 1.0) * 0.8));
    c = mul(c, 1 - 0.85 * hole);
    // jaw and throat: pale lilac scales
    const pale = isJaw ? smooth(0.2, -0.1, n[1] * Math.cos(GAPE) + n[2] * Math.sin(GAPE)) : smooth(-0.2, -0.3, l[1]);
    const lilac = mix3(mix3(t.c, [0.36, 0.55, 0.62], 0.6), mul([0.74, 0.75, 0.86], 0.8 + 0.25 * grain), smooth(-0.22, -0.46, l[1]));
    if (isJaw) c = lilac; else c = mix3(c, lilac, pale);
    if (isJaw) h = t.h ?? 0;
    // mouth: wet red, darker down the throat
    const up = isJaw ? n[1] * Math.cos(GAPE) + n[2] * Math.sin(GAPE) : -n[1];
    const roof = smooth(-0.115, -0.15, l[1]) * smooth(0.21, 0.15, a - Math.max(0, 0.5 - l[2]) * 0.16) * smooth(0.97, 0.88, l[2]);
    const floor = smooth(0.1, 0.5, up) * smooth(0.24, 0.18, a + Math.max(0, l[2] - 0.2) * 0.2) * smooth(0.76, 0.68, l[2]) * smooth(0.02, 0.12, l[2]);
    const mouth = isJaw ? floor : roof * smooth(-0.1, 0.3, up);
    c = mix3(c, mul(mix3([0.4, 0.05, 0.07], [0.86, 0.25, 0.24], smooth(0.1, 0.55, l[2])), 0.8 + 0.35 * grain), mouth);
    return { c, rough: 0.36 - 0.08 * mouth, metal: 0.1 * (1 - mouth), h: h * (1 - mouth) };
  };
  return { P, local, charts, skull, jawAt: P(0, -0.15, 0.04), paint };
}
/** Gilded wood: long ridges, red-brown in the cracks. */
export const rootTexel = (uv: readonly [number, number], p: V3): Texel => {
  const ridge = fbm(uv[0] * 260, uv[1] * 24, 1, 3);
  const k = smooth(0.36, 0.53, ridge);
  const blaze = smooth(0.5, 0.75, fbm(p[0] * 22, p[1] * 22, p[2] * 22, 2)) * 0.5;
  return { c: mix3(mix3([0.42, 0.17, 0.04], [0.93, 0.66, 0.2], k), [0.9, 0.4, 0.1], blaze * k), rough: 0.42, metal: 0.25, h: (ridge - 0.5) * 0.005 };
};
