/** Xà vương: a five metre ember-red serpent, front reared up, crown of bone, spined frill and a pair of wings. Bound with the body stretched out straight. */
import type { CreatureSource, Texel } from '../lib/creature/bake.ts';
import { batWing, chain, hornSwatch, pairBones, scaleTexel, SIDES } from '../lib/creature/kit.ts';
import { fin } from '../lib/creature/fins.ts';
import { beastHead, headTint } from '../lib/creature/quad.ts';
import { add, fbm, fieldOf, mix3, mul, noise, norm, sculpt, smooth, spike, tube, type Chart, type Ring, type SkinWeight, type V3 } from '../lib/creature/sculpt.ts';

const JOINTS = 16;
const LINK = 0.26;
const FLAT = 0.86;
const S = 0.45;
const head = beastHead({ at: [0, 0.985, 0.31], size: S, long: 0.34, wide: 0.165, skull: 0.23, tall: 0.165, teeth: 0.19, molars: 2, snout: 0.55, eye: 0.045, eyeAt: [0.16, 0.055, 0.175], frown: 1.2, pitch: 0.1 });
/** Girth `s` metres behind the base of the neck. */
const girth = (s: number): number => {
  const t = s / (JOINTS * LINK);
  return t < 0.3 ? 0.142 + 0.02 * Math.sin((t / 0.3) * Math.PI * 0.5) : Math.max(0.007, 0.162 * (1 - ((t - 0.3) / 0.7) ** 1.35));
};
const BASE: V3 = [0, girth(0) * FLAT, 0];
const neck: V3[] = [BASE, [0, 0.2, 0.22], [0, 0.42, 0.33], [0, 0.68, 0.27], [0, 0.875, 0.165], [0, 0.965, 0.235]];
const NECK_R = [0.142, 0.133, 0.122, 0.112, 0.106, 0.09];
/** Smooth curve through the neck joints; `t` counts joints. */
const curve = (t: number): V3 => {
  const i = Math.min(neck.length - 2, Math.floor(t));
  const f = t - i;
  const at = (j: number): V3 => (j < 0 ? [0, BASE[1], -0.2] : neck[Math.min(j, neck.length - 1)]);
  const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
  return [0, 1, 2].map((x) => 0.5 * (2 * b[x] + (c[x] - a[x]) * f + (2 * a[x] - 5 * b[x] + 4 * c[x] - d[x]) * f * f + (3 * b[x] - a[x] - 3 * c[x] + d[x]) * f * f * f)) as unknown as V3;
};
const NECK_BONES = ['neck0', 'neck1', 'neck2', 'neck3', 'head'];
const rings: Ring[] = [];
/** Weight shared across the joint before and after, so bends stay round. */
const share = (names: readonly string[], i: number, f: number, first: string): SkinWeight => {
  const here = names[Math.min(i, names.length - 1)];
  if (f < 0.5) { const w = 0.5 + f; const prev = i ? names[Math.min(i, names.length) - 1] : first; return prev === here ? [[here, 1]] : [[here, w], [prev, 1 - w]]; }
  const next = names[Math.min(i + 1, names.length - 1)];
  const w = 1.5 - f;
  return next === here ? [[here, 1]] : [[here, w], [next, 1 - w]];
};
const SEGS = Array.from({ length: JOINTS }, (_, i) => `seg${i}`);
for (let i = JOINTS * 3; i > 0; i--) {
  const s = (i / 3) * LINK;
  const r = girth(s);
  rings.push({ at: [0, Math.max(r * FLAT, 0.007), -s], r, flat: FLAT, skin: share(SEGS, Math.floor(i / 3), (i % 3) / 3, 'neck0') });
}
for (let i = 0; i <= 15; i++) {
  const t = i / 3;
  const j = Math.min(4, Math.floor(t));
  rings.push({ at: curve(t), r: NECK_R[j] + (NECK_R[j + 1] - NECK_R[j]) * (t - j), flat: FLAT + 0.1 * Math.min(1, t / 2), skin: share(NECK_BONES, Math.floor(t), t - Math.floor(t), 'seg0') });
}
/** Unit vector out of the back of the neck at `t`. */
const spine = (t: number): V3 => { const [a, b] = [curve(Math.max(0, t - 0.1)), curve(Math.min(4.99, t + 0.1))]; const d = norm([0, b[1] - a[1], b[2] - a[2]]); return [0, d[2], -d[1]]; };
const radius = (t: number): number => NECK_R[Math.min(4, Math.floor(t))];

const charts: Chart[] = [
  tube(rings, 16, { piece: 'snake', density: 0.8 }),
  ...sculpt(head.head, { piece: 'head', cell: 0.0086, tris: 860, soft: 0.02, density: 1.5 }),
  ...sculpt(head.jaw, { piece: 'jaw', cell: 0.0088, tris: 200, soft: 0.02, density: 1.2 }),
  ...head.parts,
];
// row of spines down the neck and along the back
for (let i = 0; i < 24; i++) {
  const onNeck = i < 13;
  const t = 4.75 - i * 0.37;
  const s = (i - 13) * 0.14;
  const out: V3 = onNeck ? spine(t) : [0, 1, 0];
  const p: V3 = onNeck ? add(curve(t), mul(out, radius(t) * 0.86)) : [0, girth(s) * FLAT * 1.93, -s];
  const back: V3 = onNeck ? [0, -out[2], out[1]] : [0, 0, 1];
  const size = onNeck ? 0.12 * Math.sin(((i + 3) / 16) * Math.PI) + 0.035 : 0.05 - (i - 13) * 0.002;
  const skin = onNeck ? share(NECK_BONES, Math.floor(t), t % 1, 'seg0') : share(SEGS, Math.floor(s / LINK), (s / LINK) % 1, 'neck0');
  charts.push(spike(p, add(add(p, mul(out, size)), mul(back, -size * 0.75)), 0.02 + size * 0.09, skin, 'spine', { sides: 4, flat: 0.45, steps: 2, bend: mul(out, size * 0.12), tint: (i * 0.37) % 1 }));
}
for (const d of [1, -1]) {
  const s = d > 0 ? 'L' : 'R';
  const H = [['head', 1]] as const;
  // crown: a long pair and shorter ones around the back of the skull
  for (const [x, y, z, tx, ty, tz, r] of [
    [0.115, 0.12, -0.03, 0.21, 0.4, -0.3, 0.05], [0.18, 0.07, -0.08, 0.36, 0.22, -0.34, 0.04], [0.05, 0.15, 0.03, 0.085, 0.31, -0.13, 0.032],
    [0.21, -0.02, -0.08, 0.42, 0.02, -0.28, 0.034], [0.2, -0.1, 0.0, 0.33, -0.17, -0.18, 0.028], [0.15, 0.12, 0.13, 0.2, 0.22, 0.03, 0.022],
  ]) charts.push(spike(head.P(d * x, y, z), head.P(d * tx, ty, tz), r * S, H, 'horn', { sides: 5, steps: 3, bend: [0, 0.018, 0.01], tint: 0.5 + y }));
  charts.push(spike(head.P(d * 0.012, -0.15, 0.36), head.P(d * 0.055, -0.19, 0.78), 0.008, [['tongue', 1]], 'tongue', { sides: 3, steps: 3, bend: [0, 0.012, 0] }));
  // frill: webbing between long spines, hinged along the side of the neck
  const F: SkinWeight = [[`frill${s}`, 1]];
  const N = 7;
  const root = (c: number): V3 => { const t = 4.75 - c * 1.45; return add(curve(t), [d * radius(t) * 0.8, 0, -0.01]); };
  const edge = (c: number, k: number): V3 => {
    const a = 1.05 - c * 2.0;
    const long = (0.2 + 0.1 * Math.sin(c * Math.PI * 0.9 + 0.25)) * k;
    return add(root(c), [d * Math.cos(a) * long * 0.86, Math.sin(a) * long, -Math.cos(a) * long * 0.5]);
  };
  const at = Array.from({ length: N }, (_, i) => i / (N - 1));
  charts.push(...fin(at.map(root), at.map((c) => edge(c, 1)), F, { piece: 'frill', swatch: 'spine', r: 0.011 }));
}

const WING = { root: [0.09, 0.52, 0.26], elbow: [0.27, 0.78, 0.1], wrist: [0.44, 1.06, 0.12], tips: [[1.12, 0.78, -0.12], [0.94, 0.52, -0.28], [0.62, 0.36, -0.3]], trail: [0.1, 0.32, 0.16], r: 0.024, thumb: 0.07, claws: 0.05, scallop: 0.3, tris: 110 } as const;
for (const [s, m] of SIDES) charts.push(...batWing(m, { arm: `wing${s}`, tip: `wingtip${s}`, ...WING }));

const glare: V3 = [0.6, 1, 0.15];
const scales = (p: V3, size: number, belly: number): Texel => {
  const t = scaleTexel(p, [0.56, 0.15, 0.09], [0.2, 0.045, 0.04], size);
  const blotch = smooth(0.47, 0.56, fbm(p[0] * 5 + 2, p[1] * 5, p[2] * 4, 3));
  return { ...t, rough: 0.45, c: mix3(mul(t.c, 1 - blotch * 0.55), [0.82, 0.66, 0.46], belly) };
};

export const basilisk: CreatureSource = {
  id: 'basilisk',
  height: 1.2,
  far: ['skin'],
  bones: [
    { name: 'root', parent: null, at: [0, 0, 0] }, { name: 'base', parent: 'root', at: BASE },
    ...chain('seg', 'base', SEGS.map((_, i): V3 => [0, Math.max(0.01, girth(i * LINK) * FLAT), -i * LINK])),
    ...chain('neck', 'base', neck.slice(0, 4)), { name: 'head', parent: 'neck3', at: neck[4] }, { name: 'jaw', parent: 'head', at: head.jawAt },
    { name: 'tongue', parent: 'jaw', at: head.P(0, -0.15, 0.36) },
    ...[1, -1].map((d) => ({ name: d > 0 ? 'frillL' : 'frillR', parent: 'neck3', at: [d * 0.09, 0.84, 0.19] as V3 })),
    ...pairBones('wing', 'neck1', WING.root), ...pairBones('wingtip', 'wing*', WING.wrist),
  ],
  charts,
  occluders: [fieldOf(head.head)],
  aoReach: 0.12,
  glow: [0.8, 1.5, 0.12],
  paint: ({ piece, p, n, uv }) => {
    if (piece === 'wingbone') { const f = fbm(p[0] * 40, p[1] * 40, p[2] * 40, 3); return { c: mul([0.26, 0.075, 0.055], 0.6 + f * 0.8), rough: 0.5, h: f * 0.002 }; }
    if (piece === 'wing') {
      const f = fbm(p[0] * 9, p[1] * 9, p[2] * 9, 4);
      const vein = smooth(0.035, 0.01, Math.abs(fbm(p[0] * 7 + 3, p[1] * 7, p[2] * 7, 3) - 0.5));
      const heat = smooth(0.95, 0.35, p[1]);
      return { c: mul(mix3(mix3([0.5, 0.09, 0.04], [0.86, 0.36, 0.08], heat), [0.95, 0.62, 0.2], vein * heat * 0.6), 0.6 + f * 0.7), rough: 0.6 };
    }
    if (piece === 'frill') {
      const f = fbm(p[0] * 30, p[1] * 30, p[2] * 30, 3);
      const rim = smooth(0.1, 0.34, uv[1]);
      return { c: mul(mix3([0.42, 0.09, 0.05], [0.82, 0.4, 0.1], rim), 0.65 + f * 0.7), rough: 0.7, h: f * 0.002 };
    }
    if (piece === 'snake') {
      const a = smooth(0.12, 0.42, p[1]) * smooth(-0.1, 0.12, p[2]) * 1.65;
      const under = -n[1] * Math.cos(a) + n[2] * Math.sin(a);
      const belly = smooth(0.42, 0.62, under + 0.12 * (noise(p[0] * 40, p[1] * 40, p[2] * 40) - 0.5));
      const t = scales(p, 0.03, belly);
      const band = Math.abs(((uv[1] / 0.055) % 1) - 0.5) * 2;
      const groove = smooth(0.78, 1, band) * belly;
      return { ...t, c: mul(t.c, 1 - groove * 0.5), h: (t.h ?? 0) * (1 - belly) - groove * 0.006 };
    }
    const t = scales(p, 0.02, piece === 'jaw' ? 0.55 : 0.1 * smooth(0, 0.4, head.local(p)[2]));
    return headTint(head, t, p, n, piece === 'jaw', [0.16, 0.05, 0.04], [0.28, 0.42, 0.1]).t;
  },
  swatches: {
    claw: hornSwatch([0.2, 0.09, 0.06], [0.75, 0.6, 0.42]),
    tooth: hornSwatch([0.66, 0.54, 0.33], [0.95, 0.91, 0.78]),
    horn: hornSwatch([0.2, 0.1, 0.07], [0.72, 0.58, 0.4], 5),
    spine: hornSwatch([0.34, 0.07, 0.04], [0.9, 0.5, 0.14]),
    tongue: () => ({ c: [0.45, 0.07, 0.1], rough: 0.35 }),
    eye: (_, v) => ({ c: v < 0.1 ? [0.02, 0.03, 0] : v < 0.45 ? glare : [0.18, 0.06, 0.04], rough: 0.15, glow: v < 0.1 ? 0 : v < 0.45 ? 0.65 : 0.08 }),
  },
};
