/** Mực khổng lồ: six metres of black-teal squid with a thorny crest and ember-red undersides, eight arms and two clubbed tentacles. Bound upright, arms hanging straight down. */
import type { CreatureSource, Texel } from '../lib/creature/bake.ts';
import { both, SIDES, tilt } from '../lib/creature/kit.ts';
import { flames } from '../lib/creature/quad.ts';
import { add, ball, capsule, clamp, dot, ellipsoid, fbm, fieldOf, mix3, mul, noise, sculpt, sheet, smooth, spike, tube, type BoneDef, type Chart, type Ring, type Shape, type SkinWeight, type V3 } from '../lib/creature/sculpt.ts';

const ARMS = 8;
const ARM_BONES = 5;
const WHIP_BONES = 6;
const ARM = 2.5;
const WHIP = 3.45;
/** Middle of the head; arms spring from a ring below it. */
const HEAD: V3 = [0, 3.45, 0];
const ROOT = 3.08;
const angle = (i: number): number => ((i + 0.5) / ARMS) * Math.PI * 2;
const outward = (i: number): V3 => [Math.sin(angle(i)), 0, Math.cos(angle(i))];
const armR = (s: number): number => 0.19 * Math.pow(1 - clamp(s / ARM), 0.75) + 0.014;

const mantle: Shape[] = [
  capsule('mantle', [0, 3.95, 0], [0, 4.7, 0], 0.55, 0.52, 0.1),
  capsule('mantle', [0, 4.7, 0], [0, 5.75, 0], 0.5, 0.14, 0.25),
  capsule('mantle', [0, 5.7, 0], [0, 6.05, 0], 0.15, 0.035, 0.1),
  // rim over the neck
  ...Array.from({ length: 10 }, (_, i) => { const a = (i / 10) * Math.PI * 2; const c = ((i + 1) / 10) * Math.PI * 2; return capsule('mantle', [Math.sin(a) * 0.5, 3.74 + 0.05 * Math.cos(a), Math.cos(a) * 0.5], [Math.sin(c) * 0.5, 3.74 + 0.05 * Math.cos(c), Math.cos(c) * 0.5], 0.085, 0.085, 0.06); }),
];
const head: Shape[] = [
  ellipsoid('body', HEAD, [0.46, 0.42, 0.43], 0.08),
  capsule('body', [0, 3.5, 0], [0, 3.85, 0], 0.4, 0.42, 0.1),
  capsule('body', [0, 3.3, 0], [0, 3.1, 0], 0.4, 0.36, 0.08),
  ...both((_, m) => [
    ellipsoid('body', m([0.4, 3.48, 0.1]), [0.17, 0.2, 0.2], 0.08),
    ellipsoid('body', m([0.55, 3.48, 0.13]), [0.1, 0.135, 0.135], 0.025, tilt(m, [0, 0.2, 0]), true),
  ]),
  // siphon
  capsule('body', [0, 3.68, -0.4], [0, 3.4, -0.58], 0.12, 0.09, 0.05), ellipsoid('body', [0, 3.33, -0.62], [0.06, 0.1, 0.06], 0.02, [0.5, 0, 0], true),
  // stumps of the arms, mouth between them
  ...Array.from({ length: ARMS }, (_, i) => capsule('body', add([0, ROOT + 0.12, 0], mul(outward(i), 0.27)), add([0, ROOT - 0.06, 0], mul(outward(i), 0.33)), 0.175, 0.18, 0.05)),
  ellipsoid('body', [0, 2.93, 0], [0.2, 0.25, 0.2], 0.05, [0, 0, 0], true),
];
const [mantleField, headField] = [fieldOf(mantle), fieldOf(head)];
const charts: Chart[] = [
  ...sculpt(mantle, { piece: 'mantle', cell: 0.06, tris: 950, soft: 0.1 }),
  ...sculpt(head, { piece: 'head', cell: 0.042, tris: 1000, soft: 0.05, density: 1.2 }),
  ...sculpt([
    capsule('beakUp', [0, 3.13, 0.05], [0, 2.93, 0.07], 0.125, 0.07, 0.03), capsule('beakUp', [0, 2.93, 0.07], [0, 2.77, -0.02], 0.065, 0.008, 0.03),
  ], { piece: 'beak', cell: 0.022, tris: 90, soft: 0.02 }),
  ...sculpt([capsule('beakLow', [0, 3.13, -0.06], [0, 2.93, -0.08], 0.115, 0.055, 0.03), capsule('beakLow', [0, 2.93, -0.08], [0, 2.83, -0.02], 0.05, 0.008, 0.03)], { piece: 'beak', cell: 0.022, tris: 80, soft: 0.02 }),
];
const bones: BoneDef[] = [
  { name: 'root', parent: null, at: [0, 0, 0] }, { name: 'body', parent: 'root', at: HEAD }, { name: 'mantle', parent: 'body', at: [0, 3.8, 0] },
  { name: 'beakUp', parent: 'body', at: [0, 3.15, 0.05] }, { name: 'beakLow', parent: 'body', at: [0, 3.15, -0.05] }, { name: 'fire0', parent: 'body', at: [0, 3.0, 0] },
];
/** Weights along a chain of bones: shared at the joints. */
const chainSkin = (name: string, t: number, count: number, first: string): SkinWeight => {
  const i = Math.min(count - 1, Math.floor(t));
  const f = t - i;
  if (f < 0.5) return f > 0.45 ? [[`${name}${i}`, 1]] : [[`${name}${i}`, 0.5 + f], [i ? `${name}${i - 1}` : first, 0.5 - f]];
  return i === count - 1 ? [[`${name}${i}`, 1]] : [[`${name}${i}`, 1.5 - f], [`${name}${i + 1}`, f - 0.5]];
};
for (let i = 0; i < ARMS; i++) {
  const at = (s: number): V3 => add([0, ROOT - s, 0], mul(outward(i), 0.33));
  for (let j = 0; j < ARM_BONES; j++) bones.push({ name: `arm${i}_${j}`, parent: j ? `arm${i}_${j - 1}` : 'body', at: at((j / ARM_BONES) * ARM) });
  const n = 11;
  const rings: Ring[] = Array.from({ length: n + 1 }, (_, k) => { const s = (k / n) * ARM; return { at: at(s), r: k === n ? 0.006 : armR(s), skin: chainSkin(`arm${i}_`, (k / n) * ARM_BONES, ARM_BONES, 'body') }; });
  charts.push(tube(rings, 8, { piece: `arm${i}` }));
}
const whipAt = (s: number, d: number): V3 => [d * 0.16, ROOT - s, -0.16];
for (const [s, m] of SIDES) {
  const d = s === 'L' ? 1 : -1;
  for (let j = 0; j < WHIP_BONES; j++) bones.push({ name: `whip${s}_${j}`, parent: j ? `whip${s}_${j - 1}` : 'body', at: whipAt((j / WHIP_BONES) * WHIP, d) });
  const n = 15;
  charts.push(tube(Array.from({ length: n + 1 }, (_, k): Ring => {
    const t = k / n;
    // slim stalk, then a broad leaf-shaped club
    const club = t > 0.76 ? Math.sin(clamp((t - 0.76) / 0.24) ** 0.8 * Math.PI) : 0;
    return { at: whipAt(t * WHIP, d), r: k === n ? 0.006 : 0.078 - 0.022 * t + club * 0.15, flat: 1 - 0.62 * club, skin: chainSkin(`whip${s}_`, t * WHIP_BONES, WHIP_BONES, 'body') };
  }), 8, { piece: 'whip' }));
  charts.push(ball(m([0.44, 3.48, 0.12]), 0.155, m([0.95, -0.05, 0.3]), [['body', 1]], 'eye', { seg: 12, rings: 8 }));
  // diamond fin
  const F: SkinWeight = [[`fin${s}`, 1]];
  bones.push({ name: `fin${s}`, parent: 'mantle', at: [d * 0.15, 5.4, 0] });
  const root: V3[] = [[0.42, 4.85, 0], [0.33, 5.2, 0], [0.2, 5.55, 0], [0.1, 5.85, 0], [0.02, 6.12, 0]].map((p) => p as unknown as V3);
  const rim: V3[] = [[0.56, 4.82, 0], [0.98, 5.0, 0.02], [0.86, 5.4, 0.0], [0.48, 5.82, 0], [0.05, 6.22, 0]].map((p) => p as unknown as V3);
  const HOLD: SkinWeight = [['mantle', 1]];
  charts.push(...sheet([0, 0.35, 0.7, 1].map((t) => root.map((p, i) => ({ p: m(add(mix3(p, rim[i], t), [0, 0, 0.05 * Math.sin(t * 3 + i * 1.7) * t])), skin: t === 0 ? HOLD : F }))), { piece: 'fin', density: 1, thick: 0.035 }));
}
// thorny crest over the mantle, a collar of spines behind the eyes
for (let i = 0; i < 11; i++) {
  const y = 4.0 + i * 0.19;
  const r = y < 4.7 ? 0.53 : 0.5 - ((y - 4.7) / 1.05) * 0.36;
  for (const x of i % 2 ? [-0.35, 0.35] : [0]) {
    const o: V3 = [Math.sin(x), 0, -Math.cos(x)];
    const at = add([0, y, 0], mul(o, r));
    charts.push(spike(at, add(at, add(mul(o, 0.3 - i * 0.012), [0, 0.2, 0])), 0.06, [['mantle', 1]], 'thorn', { sides: 5, steps: 2, bend: [0, -0.03, 0] }));
  }
}
for (let i = 0; i < 12; i++) {
  const a = ((i + 0.5) / 12) * Math.PI * 2;
  const o: V3 = [Math.sin(a), 0, Math.cos(a)];
  charts.push(spike(add([0, 3.78, 0], mul(o, 0.53)), add([0, 3.62, 0], mul(o, 0.84)), 0.065, [['mantle', 1]], 'thorn', { sides: 5, flat: 0.5, tint: (i * 0.37) % 1 }));
}
// cloud of ink, folded away until it is squirted
charts.push(...flames('fire0', [0, 3.0, 0], [0, -1, 0.05], 1.3, 14, 5, 0.32).map((c) => ({ ...c, piece: 'ink', swatch: 'ink' })));

const skin = (p: V3): Texel => {
  const f = fbm(p[0] * 4.5, p[1] * 4.5, p[2] * 4.5, 4);
  const fine = fbm(p[0] * 28, p[1] * 14, p[2] * 28, 3);
  return { c: mul(mix3([0.035, 0.07, 0.09], [0.11, 0.255, 0.28], smooth(0.32, 0.66, f)), 0.72 + fine * 0.55), rough: 0.36 + 0.2 * fine, h: fine * 0.006 };
};
/** Small lights scattered over the back. */
const lights = (t: Texel, p: V3, much: number): Texel => {
  const g = 5.5;
  const q = mul(p, g);
  const cell = q.map(Math.floor) as unknown as V3;
  let k = 0;
  if (noise(cell[0] + 0.5, cell[1] * 1.7 + 0.5, cell[2] + 0.5) > 0.56) k = smooth(0.3, 0.16, Math.hypot(q[0] - cell[0] - 0.5, q[1] - cell[1] - 0.5, q[2] - cell[2] - 0.5));
  return k * much > 0.02 ? { ...t, c: mix3(t.c, [0.3, 0.95, 1], k * much), glow: k * much * 0.7 } : t;
};
const PALE: V3 = [0.74, 0.21, 0.09];

export const giantSquid: CreatureSource = {
  id: 'giant_squid',
  height: 6,
  far: ['skin'],
  bones,
  charts,
  occluders: [mantleField, headField],
  aoReach: 0.35,
  glow: [0.25, 1.4, 1.7],
  paint: ({ piece, p, n, uv }) => {
    if (piece === 'beak') { const f = fbm(p[0] * 18, p[1] * 18, p[2] * 18, 3); return { c: mul([0.1, 0.095, 0.1], 0.6 + f), rough: 0.25 }; }
    const t = skin(p);
    const pale = (k: number): Texel => ({ ...t, c: mix3(t.c, mul(PALE, 0.8 + 0.35 * fbm(p[0] * 12, p[1] * 12, p[2] * 12, 3)), k) });
    if (piece.startsWith('arm') || piece === 'whip') {
      const i = piece === 'whip' ? 0 : Number(piece.slice(3));
      const whip = piece === 'whip';
      const inner: V3 = whip ? [0, 0, 1] : mul(outward(i), -1);
      const across = whip ? Math.abs(p[0]) - 0.16 : dot(p, [Math.cos(angle(i)), 0, -Math.sin(angle(i))]);
      const s = ROOT - p[1];
      const club = s > WHIP * 0.76;
      const r = whip ? (club ? 0.17 : 0.07) : armR(s);
      const side = dot(n, inner);
      const out = pale(smooth(0.05, 0.4, side) * (whip && !club ? 0.4 : 1));
      if (side < 0.15 || (whip && !club)) return lights(out, p, whip ? 0 : 0.6);
      // two rows of suckers, smaller towards the tip
      const v = (((whip ? s : -ARM * Math.log(1.06 - clamp(s / ARM)) * 0.9) / (whip ? 0.1 : 0.115)) % 1) - 0.5;
      const d = Math.hypot((Math.abs(across) - r * 0.42) / (r * 0.4), v * 2.1);
      const [ring, pit] = [smooth(0.28, 0.12, Math.abs(d - 0.68)), smooth(0.55, 0.35, d)];
      return { ...out, c: mix3(mix3(out.c, [0.95, 0.66, 0.42], ring * 0.85), [0.3, 0.07, 0.04], pit * 0.8), h: (t.h ?? 0) + ring * 0.02 - pit * 0.015 };
    }
    if (piece === 'head') {
      const inside = smooth(3.2, 3.0, p[1]) * smooth(0.34, 0.2, Math.hypot(p[0], p[2]));
      const socket = smooth(0.24, 0.15, Math.hypot(Math.abs(p[0]) - 0.5, p[1] - 3.48, p[2] - 0.12));
      const o = pale(smooth(0.1, -0.7, n[2]) * 0.45 * smooth(3.2, 3.5, p[1]));
      return lights({ ...o, c: mul(mix3(o.c, [0.34, 0.07, 0.04], inside), 1 - 0.55 * socket) }, p, 0.6 * (1 - inside) * (1 - socket));
    }
    const veins = smooth(0.03, 0.01, Math.abs(fbm(p[0] * 3 + 7, p[1] * 2, p[2] * 3, 3) - 0.5)) * 0.35;
    const o = pale(piece === 'mantle' ? smooth(-0.1, -0.85, n[2]) * 0.15 : 0.9 * smooth(0.08, 0.4, uv[1]));
    return lights({ ...o, c: mul(o.c, 1 - veins) }, p, piece === 'mantle' ? smooth(-0.3, 0.2, n[2]) : 0);
  },
  swatches: {
    ink: (u, v) => ({ c: mul([0.03, 0.025, 0.045], 0.7 + u + v * 0.6), rough: 0.35 }),
    thorn: (u, v) => ({ c: mul(mix3([0.1, 0.13, 0.14], [0.85, 0.3, 0.1], smooth(0.2, 0.9, v)), 0.8 + u * 0.3), rough: 0.4 }),
    eye: (_, v) => ({ c: v < 0.13 ? [0.01, 0.01, 0.015] : v < 0.36 ? mix3([0.9, 0.66, 0.16], [0.55, 0.36, 0.06], smooth(0.2, 0.36, v)) : [0.16, 0.07, 0.05], rough: 0.05 }),
  },
};
