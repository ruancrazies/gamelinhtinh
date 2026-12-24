/**
 * Mạnh Chương, the Azure Dragon of the East: a long wingless body that swims through the air, jade mane and branching
 * antlers, a glowing pearl kept before the throat. Bound stretched out straight; sculpted about one metre to the antlers
 * when coiled at rest.
 */
import type { CreatureSource, Texel } from '../lib/creature/bake.ts';
import { sweep } from '../lib/creature/face.ts';
import { fin } from '../lib/creature/fins.ts';
import { chain, eyeSwatch, hand, hornSwatch, pairBones, scaleTexel, SIDES } from '../lib/creature/kit.ts';
import { beastHead, headTint, scaled } from '../lib/creature/quad.ts';
import { add, ball, capsule, ellipsoid, fbm, fieldOf, mix3, mul, noise, rng, sculpt, smooth, spike, tube, type Chart, type Ring, type Shape, type SkinWeight, type V3 } from '../lib/creature/sculpt.ts';

const JOINTS = 20;
const LINK = 0.17;
const NECK = 4;
const NLINK = 0.1;
const Y = 0.5;
const S = 0.27;
const HEAD_Z = NECK * NLINK;
const head = beastHead({ at: [0, Y + 0.022, HEAD_Z + 0.06], size: S, pitch: 0.12, long: 0.46, wide: 0.155, skull: 0.21, tall: 0.18, teeth: 0.13, molars: 5, snout: 0.95, eye: 0.042, eyeAt: [0.135, 0.075, 0.19], frown: 1.25 });

// broad muzzle with flared nostrils, heavy cheeks
for (const d of [1, -1]) {
  head.head.push(ellipsoid('head', head.P(d * 0.082, 0.012, 0.62), [0.062 * S, 0.05 * S, 0.066 * S], 0.025 * S));
  head.head.push(ellipsoid('head', head.P(d * 0.1, 0.012, 0.685), [0.022 * S, 0.02 * S, 0.026 * S], 0.008 * S, [0, 0, 0], true));
  head.head.push(capsule('head', head.P(d * 0.06, 0.055, 0.56), head.P(d * 0.075, 0.075, 0.3), 0.026 * S, 0.034 * S, 0.03 * S));
}

/** Girth at `z`: slim neck, deepest behind the shoulders, long taper. */
const girth = (z: number): number => {
  if (z >= 0) return 0.074 - 0.016 * Math.min(1, z / HEAD_Z);
  const t = -z / (JOINTS * LINK);
  return t < 0.25 ? 0.074 + 0.012 * Math.sin((t / 0.25) * Math.PI * 0.5) : Math.max(0.01, 0.086 * (1 - ((t - 0.25) / 0.75) ** 1.7) + 0.011);
};
const bonesAlong: Array<{ name: string; z: number }> = [
  ...Array.from({ length: JOINTS }, (_, i) => ({ name: `seg${JOINTS - 1 - i}`, z: -(JOINTS - 1 - i + 0.5) * LINK })),
  ...Array.from({ length: NECK }, (_, i) => ({ name: `neck${i}`, z: (i + 0.5) * NLINK })),
];
/** Smooth skinning along the body. */
const skinAt = (z: number): SkinWeight => {
  let i = bonesAlong.findIndex((b) => b.z > z);
  if (i === 0) return [[bonesAlong[0].name, 1]];
  if (i < 0) return [[`neck${NECK - 1}`, 1]];
  const [a, b] = [bonesAlong[i - 1], bonesAlong[i]];
  const f = (z - a.z) / (b.z - a.z);
  return [[a.name, 1 - f], [b.name, f]];
};
const rings: Ring[] = [];
for (let i = JOINTS * 2; i >= -NECK * 2; i--) {
  const z = i > 0 ? (-i / 2) * LINK : (-i / 2) * NLINK;
  rings.push({ at: [0, Y, z], r: girth(z), flat: 1.06, skin: skinAt(z) });
}

/** Legs: front pair just behind the shoulders, hind pair well down the body. */
const LEGS = [{ tag: '', seg: 0, z: -0.07, k: 1 }, { tag: 'b', seg: 9, z: -9.45 * LINK, k: 0.94 }] as const;
const charts: Chart[] = [
  tube(rings, 18, { piece: 'body', density: 0.8 }),
  ...sculpt(head.head, { piece: 'head', cell: 0.0052, tris: 1150, soft: 0.02, density: 1.7 }),
  ...sculpt(head.jaw, { piece: 'jaw', cell: 0.0056, tris: 260, soft: 0.02, density: 1.4 }),
  ...head.parts,
];
const legField: Shape[] = [];
for (const L of LEGS) for (const [s, m] of SIDES) {
  const side = `${L.tag}${s}`;
  const at = (x: number, y: number, z: number): V3 => m([x * L.k, Y + y * L.k, L.z + z * L.k]);
  const shapes: Shape[] = [
    ellipsoid(`seg${L.seg}`, at(0.062, -0.012, 0), mul([0.034, 0.052, 0.062], L.k), 0.02),
    capsule(`arm${side}`, at(0.07, -0.03, 0), at(0.145, -0.09, -0.065), 0.036 * L.k, 0.025 * L.k, 0.02),
    capsule(`forearm${side}`, at(0.145, -0.09, -0.065), at(0.17, -0.185, 0.02), 0.025 * L.k, 0.0165 * L.k, 0.012),
    ellipsoid(`forearm${side}`, at(0.15, -0.115, -0.048), mul([0.024, 0.035, 0.025], L.k), 0.015),
  ];
  legField.push(...shapes);
  charts.push(...sculpt(shapes, { piece: 'leg', cell: 0.0075, tris: 230, soft: 0.016 }));
  charts.push(...hand(side, (p) => m(p), [0.17 * L.k, Y - 0.185 * L.k, L.z + 0.02 * L.k], { size: 0.105 * L.k, thick: 0.0115, curl: 0.4, claw: 0.034, tris: 150, piece: 'leg', dir: [0.05, -0.62, 0.78] }));
  // tufts of mane at the elbow, streaming back
  for (let i = 0; i < 5; i++) charts.push(spike(at(0.142, -0.085 - i * 0.008, -0.07), at(0.165 + (i % 3) * 0.02, -0.05 - i * 0.022, -0.2 - (i % 2) * 0.05), 0.011, [[`forearm${side}`, 1]], 'mane', { steps: 3, bend: m([0.01, 0.018, 0]), flat: 0.5, tint: i / 5 }));
}
const r = rng(41);
// crest of mane from the brow to the tail, swept back like grass in the wind
const crest = 66;
for (let i = 0; i < crest; i++) {
  const t = i / (crest - 1);
  const z = HEAD_Z - 0.02 - t * (HEAD_Z + JOINTS * LINK - 0.1);
  const g = girth(z);
  const size = (0.075 + 0.055 * Math.exp(-((t / 0.16) ** 2)) - 0.03 * smooth(0.3, 0.95, t)) * (0.85 + r() * 0.3);
  const x = (r() - 0.5) * 0.014;
  charts.push(spike([x, Y + g * 0.92, z], [x * 2.4, Y + g + size * 0.72, z - size * 1.35], 0.0155 - 0.006 * t, skinAt(z), 'mane', { sides: 4, flat: 0.4, steps: 3, bend: [0, size * 0.16, 0], tint: r() }));
}
// mane around the back of the skull, in two layers
for (let i = 0; i < 84; i++) {
  const a = (((i * 0.618) % 1)) * 2 * Math.PI;
  const [c, s] = [Math.cos(a), Math.sin(a)];
  if (s < -0.93) continue;
  const long = (0.17 + 0.1 * Math.max(0, s) + 0.06 * Math.abs(c)) * (0.8 + r() * 0.4);
  const from = head.P(c * 0.185, 0.0 + s * 0.165, -0.03 - (i % 3) * 0.08);
  charts.push(spike(from, add(from, [c * long * 0.55, s * long * 0.5, -long]), 0.0105, i % 3 ? [[`mane${c > 0 ? 'L' : 'R'}`, 1]] : [['head', 1]], 'mane', { sides: 4, flat: 0.4, steps: 3, bend: [c * long * 0.14, s * long * 0.14, 0], tint: r() }));
}
for (let i = 0; i < 9; i++) charts.push(spike(head.P(((i % 3) - 1) * 0.045, -0.215, 0.46 - i * 0.035), head.P(((i % 3) - 1) * 0.07, -0.42 - (i % 2) * 0.07, 0.24 - i * 0.03), 0.0095, [['jaw', 1]], 'mane', { steps: 3, bend: [0, -0.004, 0.012], flat: 0.5, tint: (i * 0.37) % 1 }));
// tail ends in a flame of mane
for (let i = 0; i < 22; i++) {
  const a = i * 2.4;
  const long = 0.2 + 0.24 * r();
  const z = -JOINTS * LINK + 0.13 - i * 0.004;
  charts.push(spike([0, Y, z], [Math.cos(a) * long * 0.3, Y + Math.sin(a) * long * 0.36 + 0.02, z - long], 0.017, [[`seg${JOINTS - 1}`, 1]], 'mane', { sides: 4, flat: 0.4, steps: 4, bend: [Math.cos(a) * 0.035, Math.sin(a) * 0.04, 0], tint: r() }));
}
const WHISK: V3[] = [];
for (const [s, m] of SIDES) {
  const d = s === 'L' ? 1 : -1;
  const P = (x: number, y: number, z: number): V3 => head.P(d * x, y, z);
  // antlers: one beam, three tines
  const antler = (pts: readonly V3[], a: number, b: number): void => void charts.push(sweep(pts, a, b, 'head', 'antler', 6, 1.1));
  antler([P(0.09, 0.14, 0.0), P(0.15, 0.31, -0.08), P(0.23, 0.46, -0.22), P(0.25, 0.62, -0.4), P(0.2, 0.8, -0.53)], 0.0125, 0.003);
  antler([P(0.16, 0.33, -0.1), P(0.23, 0.42, 0.0), P(0.25, 0.54, 0.05)], 0.008, 0.002);
  antler([P(0.23, 0.47, -0.23), P(0.36, 0.55, -0.25), P(0.43, 0.67, -0.29)], 0.0075, 0.002);
  antler([P(0.25, 0.6, -0.38), P(0.33, 0.68, -0.52), P(0.35, 0.78, -0.66)], 0.006, 0.002);
  // leaf-shaped ears, spines on the brow and cheek
  charts.push(spike(P(0.17, 0.08, -0.06), P(0.42, 0.13, -0.32), 0.02, [['head', 1]], 'ear', { sides: 4, flat: 0.35, steps: 3, bend: [d * 0.01, 0.008, 0] }));
  for (const [x, y, z, tx, ty, tz, w] of [[0.12, 0.12, 0.2, 0.2, 0.24, 0.06, 0.03], [0.19, -0.05, 0.08, 0.33, -0.1, -0.1, 0.034], [0.15, -0.13, 0.16, 0.26, -0.24, 0.02, 0.028]]) charts.push(spike(P(x, y, z), P(tx, ty, tz), w * S, [['head', 1]], 'antler1', { sides: 4, steps: 2, bend: [0, 0.004, 0] }));
  // whiskers from the nose, three joints each
  const w: V3[] = [P(0.12, -0.05, 0.6), P(0.34, 0.0, 0.62), P(0.52, -0.02, 0.3), P(0.62, -0.1, -0.2), P(0.66, -0.12, -0.8)];
  if (d > 0) WHISK.push(...w);
  charts.push(tube(w.flatMap((p, i): Ring[] => {
    const skin = (j: number): SkinWeight => [[j < 1 ? 'head' : `whisk${j - 1}${s}`, 1]];
    const out: Ring[] = [{ at: p, r: 0.0052 * (1 - i / 4.6), skin: i === 0 ? skin(0) : skin(Math.min(3, i)) }];
    if (i < 4) out.push({ at: mix3(p, w[i + 1], 0.5), r: 0.0052 * (1 - (i + 0.5) / 4.6), skin: i === 0 ? skin(0) : skin(Math.min(3, i)) });
    return out;
  }), 5, { piece: 'whisker', density: 0.5 }));
  void m;
}
// low fins along the flanks of the tail
for (const [, m] of SIDES) for (let k = 0; k < 3; k++) {
  const z0 = -(13 + k * 2.1) * LINK;
  const n = [0, 1, 2, 3];
  charts.push(...fin(n.map((i) => m([girth(z0 - i * 0.045) * 0.92, Y, z0 - i * 0.045])), n.map((i) => m([girth(z0) + 0.05 + 0.025 * Math.sin(i), Y + 0.004, z0 - 0.06 - i * 0.055])), n.map((i) => skinAt(z0 - i * 0.045)), { piece: 'fin', swatch: 'antler1', r: 0.0042, thick: 0.003 }));
}
const PEARL: V3 = [0, Y - 0.135, HEAD_Z + 0.13];
charts.push(ball(PEARL, 0.036, [0, 0.3, 1], [['pearl', 1]], 'pearl', { seg: 14, rings: 10 }));

const jadeScales = (p: V3, size: number, belly: number, along: number): Texel => {
  const t = scaleTexel(p, [0.09, 0.42, 0.5], [0.02, 0.12, 0.2], size);
  const cloud = smooth(0.44, 0.62, fbm(p[0] * 7 + 5, p[1] * 7, p[2] * 5, 3));
  const c = mix3(t.c, mul([0.1, 0.52, 0.42], 0.55 + 0.6 * (t.h ?? 0) / (size * 0.09)), cloud * 0.6);
  const groove = smooth(0.8, 1, Math.abs(((along / 0.03) % 1) - 0.5) * 2) * belly;
  return { ...t, rough: 0.34 + belly * 0.15, metal: 0.25 * (1 - belly), c: mix3(c, mul([0.8, 0.74, 0.54], 1 - groove * 0.5), belly), h: (t.h ?? 0) * (1 - belly) - groove * 0.003 };
};

export const mengzhang: CreatureSource = scaled({
  id: 'mengzhang',
  height: 40,
  far: ['skin'],
  textureSize: 2048,
  bones: [
    { name: 'root', parent: null, at: [0, 0, 0] }, { name: 'base', parent: 'root', at: [0, Y, 0] },
    ...chain('seg', 'base', Array.from({ length: JOINTS }, (_, i): V3 => [0, Y, -i * LINK])),
    ...chain('neck', 'base', Array.from({ length: NECK }, (_, i): V3 => [0, Y, i * NLINK])),
    { name: 'head', parent: `neck${NECK - 1}`, at: [0, Y, HEAD_Z] }, { name: 'jaw', parent: 'head', at: head.jawAt },
    ...pairBones('mane', 'head', head.P(0.15, 0, -0.08)),
    ...[1, 2, 3].flatMap((i) => pairBones(`whisk${i - 1}`, i === 1 ? 'head' : `whisk${i - 2}*`, WHISK[i])),
    ...LEGS.flatMap((L) => SIDES.flatMap(([s, m]) => {
      const at = (x: number, y: number, z: number): V3 => m([x * L.k, Y + y * L.k, L.z + z * L.k]);
      return [
        { name: `arm${L.tag}${s}`, parent: `seg${L.seg}`, at: at(0.07, -0.03, 0) }, { name: `forearm${L.tag}${s}`, parent: `arm${L.tag}${s}`, at: at(0.145, -0.09, -0.065) },
        { name: `hand${L.tag}${s}`, parent: `forearm${L.tag}${s}`, at: at(0.17, -0.185, 0.02) },
      ];
    })),
    { name: 'pearl', parent: 'head', at: PEARL },
  ],
  charts,
  occluders: [fieldOf(head.head), fieldOf(legField)],
  aoReach: 0.05,
  glow: [0.75, 2.1, 1.7],
  paint: ({ piece, p, n }) => {
    if (piece === 'antler') {
      const ring = noise(p[0] * 160, p[1] * 90, p[2] * 160);
      return { c: mul(mix3([0.36, 0.26, 0.15], [0.86, 0.76, 0.52], smooth(Y + 0.06, Y + 0.2, p[1])), 0.75 + ring * 0.4), rough: 0.55, h: ring * 0.001, metal: 0.15 };
    }
    if (piece === 'whisker') return { c: [0.84, 0.72, 0.42], rough: 0.5 };
    if (piece === 'fin') return { c: mul([0.24, 0.62, 0.52], 0.7 + 0.6 * fbm(p[0] * 30, p[1] * 30, p[2] * 30, 2)), rough: 0.5 };
    if (piece === 'head' || piece === 'jaw') {
      const l = head.local(p);
      const pale = piece === 'jaw' ? 0.7 : smooth(0.0, -0.09, l[1]) * smooth(0.15, 0.35, l[2]) * 0.55;
      return headTint(head, jadeScales(p, 0.0085, pale, l[2] * S * 2), p, n, piece === 'jaw', [0.07, 0.3, 0.34], [0.5, 0.15, 0.17]).t;
    }
    if (piece === 'leg') return jadeScales(p, 0.011, 0, 0);
    const belly = smooth(0.5, 0.72, -n[1] + 0.1 * (noise(p[0] * 60, p[1] * 60, p[2] * 60) - 0.5));
    const t = jadeScales(p, 0.0165, belly, p[2]);
    // a line of light winds along each flank, like lightning under water
    const y = (p[1] - Y) / girth(p[2]);
    const line = smooth(0.1, 0.02, Math.abs(y - 0.1 - 0.24 * Math.sin(p[2] * 17) - 0.3 * (fbm(p[2] * 13, 3, p[0] > 0 ? 1 : 7, 3) - 0.5))) * smooth(0.36, 0.5, fbm(p[2] * 6, 5, 2, 2));
    return { ...t, c: mix3(t.c, [0.5, 0.95, 0.82], line * 0.7), glow: line * 0.6 };
  },
  swatches: {
    claw: hornSwatch([0.3, 0.24, 0.14], [0.92, 0.84, 0.6]),
    tooth: hornSwatch([0.66, 0.56, 0.36], [0.97, 0.94, 0.84]),
    antler1: hornSwatch([0.4, 0.32, 0.18], [0.9, 0.8, 0.55]),
    mane: (u, v) => ({ c: mul(mix3([0.06, 0.4, 0.38], [0.88, 0.98, 0.9], smooth(0.1, 0.85, v)), 0.75 + u * 0.4), rough: 0.7 }),
    ear: (_, v) => ({ c: mix3([0.1, 0.36, 0.4], [0.4, 0.75, 0.66], v), rough: 0.6 }),
    pearl: (_, v) => ({ c: mix3([0.6, 0.95, 0.82], [0.12, 0.5, 0.45], v), rough: 0.1, glow: 0.42 - v * 0.2 }),
    eye: eyeSwatch([0.06, 0.03, 0], [1, 0.78, 0.2], [0.35, 0.12, 0.03], 0.14, 0.45),
  },
}, 40);
