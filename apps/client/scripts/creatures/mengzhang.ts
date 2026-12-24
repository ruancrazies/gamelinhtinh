/**
 * Mạnh Chương, the Azure Dragon of the East: a long wingless body that swims through the air. White mane, emerald
 * antlers over a gilded brow, whiskers that end in vermilion ribbons, gold meanders down the throat and flanks, a fan of
 * green and gold for a tail, and a glowing pearl kept before the throat. Bound stretched out straight; sculpted about one metre to the antlers
 * when coiled at rest.
 */
import type { CreatureSource, Texel } from '../lib/creature/bake.ts';
import { along, horn, lock, ramp } from '../lib/creature/dragon.ts';
import { chain, hand, hornSwatch, pairBones, scaleTexel, SIDES } from '../lib/creature/kit.ts';
import { scaled } from '../lib/creature/quad.ts';
import {
  ball, capsule, ellipsoid, fbm, fieldOf, mix3, mul, noise, rng, sculpt, smooth, tube,
  type Chart, type Ring, type Shape, type SkinWeight, type V3,
} from '../lib/creature/sculpt.ts';
import { FACE, comb, glyph, mengzhangHead, rootTexel } from './mengzhangHead.ts';

const JOINTS = 20;
const LINK = 0.17;
const NECK = 8;
const NLINK = 0.15;
const Y = 0.5;
const HEAD_Z = NECK * NLINK;
const head = mengzhangHead([0, Y, HEAD_Z + 0.055]);

/** Girth at `z`: slim neck, deepest behind the shoulders, long taper. */
const girth = (z: number): number => {
  if (z >= 0) return 0.079 - 0.024 * smooth(0.0, 1, z / HEAD_Z);
  const t = -z / (JOINTS * LINK);
  return t < 0.25 ? 0.079 + 0.007 * Math.sin((t / 0.25) * Math.PI * 0.5) : Math.max(0.01, 0.086 * (1 - ((t - 0.25) / 0.75) ** 1.7) + 0.011);
};
const bonesAlong: Array<{ name: string; z: number }> = [
  ...Array.from({ length: JOINTS }, (_, i) => ({ name: `seg${JOINTS - 1 - i}`, z: -(JOINTS - 1 - i + 0.5) * LINK })),
  ...Array.from({ length: NECK }, (_, i) => ({ name: `neck${i}`, z: (i + 0.5) * NLINK })),
];
/** Smooth skinning along the body: three bones share every ring, so that tight bends stay round. */
const skinAt = (z: number): SkinWeight => {
  const i = bonesAlong.findIndex((b, k) => k === bonesAlong.length - 1 || z < (b.z + bonesAlong[k + 1].z) / 2);
  const [a, b, c] = [bonesAlong[i - 1], bonesAlong[i], bonesAlong[i + 1]];
  if (!a || !c) return [[b.name, 1]];
  const [from, to] = [(a.z + b.z) / 2, (b.z + c.z) / 2];
  const f = (z - from) / (to - from);
  return [[a.name, (1 - f) ** 2 / 2], [b.name, 0.5 + f - f * f], [c.name, f * f / 2]];
};
const rings: Ring[] = [];
for (let i = JOINTS * 3; i >= -NECK * 3; i--) {
  const z = (-i / 3) * (i > 0 ? LINK : NLINK);
  rings.push({ at: [0, Y, z], r: girth(z), flat: 1.06, skin: skinAt(z) });
}

/** Legs: front pair just behind the shoulders, hind pair well down the body. */
const LEGS = [{ tag: '', seg: 0, z: -0.07, k: 1 }, { tag: 'b', seg: 9, z: -9.45 * LINK, k: 0.94 }] as const;
const charts: Chart[] = [
  // the painted front is textured twice as finely as the tail
  tube(rings.slice(0, (JOINTS - 9) * 3 + 1), 26, { piece: 'body', density: 0.85 }),
  tube(rings.slice((JOINTS - 9) * 3), 26, { piece: 'body', density: 2 }),
  ...head.charts,
];
const legField: Shape[] = [];
for (const L of LEGS) for (const [s, m] of SIDES) {
  const side = `${L.tag}${s}`;
  const at = (x: number, y: number, z: number): V3 => m([x * L.k, Y + y * L.k, L.z + z * L.k]);
  const shapes: Shape[] = [
    ellipsoid(`seg${L.seg}`, at(0.064, -0.014, 0), mul([0.04, 0.056, 0.066], L.k), 0.02),
    ellipsoid(`arm${side}`, at(0.1, -0.052, -0.03), mul([0.036, 0.05, 0.048], L.k), 0.012),
    capsule(`arm${side}`, at(0.07, -0.03, 0), at(0.145, -0.09, -0.065), 0.036 * L.k, 0.025 * L.k, 0.02),
    capsule(`forearm${side}`, at(0.145, -0.09, -0.065), at(0.17, -0.185, 0.02), 0.025 * L.k, 0.0165 * L.k, 0.012),
    ellipsoid(`forearm${side}`, at(0.15, -0.115, -0.048), mul([0.024, 0.035, 0.025], L.k), 0.015),
  ];
  legField.push(...shapes);
  charts.push(...sculpt(shapes, { piece: 'leg', cell: 0.005, tris: 850, soft: 0.012, sparse: true }));
  charts.push(...hand(side, (p) => m(p), [0.17 * L.k, Y - 0.185 * L.k, L.z + 0.02 * L.k], { size: 0.13 * L.k, thick: 0.0135, curl: 0.12, claw: 0.05, tris: 750, piece: 'leg', dir: [0.05, -0.62, 0.78] }));
  // ridges of plates down the shoulder and the outside of the arm
  for (let i = 0; i < 7; i++) {
    const t = i / 6;
    const root = t < 0.5 ? [0.1 + 0.07 * t, -0.01 - 0.09 * t, -0.03 - 0.05 * t] : [0.135 + 0.05 * (t - 0.5), -0.055 - 0.19 * (t - 0.5), -0.055 + 0.1 * (t - 0.5)];
    const bone = t < 0.5 ? `arm${side}` : `forearm${side}`;
    const l = 0.05 - 0.02 * t;
    charts.push(horn([at(root[0], root[1], root[2]), at(root[0] + l * 0.6, root[1] + l * 0.35, root[2] - l * 0.5), at(root[0] + l * 0.8, root[1] + l * 0.3, root[2] - l * 1.3)], [0.017 * L.k, 0.013 * L.k, 0.0005], [[bone, 1]], { piece: 'plate', steps: 3, sides: 6, flat: 0.6 }));
  }
  // leaf-green tufts at the elbow, streaming back
  for (let i = 0; i < 6; i++) {
    const f = (i % 3) - 1;
    const l = 0.13 + 0.05 * ((i * 5) % 4) / 3;
    charts.push(lock([at(0.142, -0.085 - i * 0.003, -0.075), at(0.15 + f * 0.018, -0.082 - i * 0.006, -0.075 - l * 0.45), at(0.152 + f * 0.04, -0.1 - i * 0.01, -0.08 - l)], [0.009, 0.018, 0.0005], [1, 0.2 * f, 0], [[`forearm${side}`, 1]], 'leaf', { steps: 5, tint: i / 6 }));
  }
}
const r = rng(41);
// ragged fins down the back in clumps, pale at the tips, with a lower row on either side
const crest = 42;
for (let i = 0; i < crest; i++) {
  const t = i / (crest - 1);
  const z = HEAD_Z - 0.22 - t * (HEAD_Z + JOINTS * LINK - 0.75);
  const g = girth(z);
  const big = (i % 4 ? 0.05 : 0.085) * (1 - 0.6 * smooth(0.45, 1, t)) * smooth(-0.05, 0.12, t) * (0.85 + r() * 0.3);
  for (const x of t < 0.62 ? [-1, 0, 1] : [0]) {
    const size = big * (x ? 0.6 : 1);
    const a = x * (0.34 + 0.1 * r());
    const out = (h: number, dz: number): V3 => [Math.sin(a) * h, Y + Math.cos(a) * h * (x ? 1 : 1.04), z + dz];
    charts.push(horn([out(g * 0.9, 0.018), out(g + size * 0.55, -size * 0.12), out(g + size * (0.9 + 0.15 * r()), -size * 0.95)], [size * 0.1, size * 0.085, 0.0004], skinAt(z), { piece: 'blade', steps: 3, sides: 6, flat: 4.2 }));
  }
}
// tail opens into a fan of long leaves, with golden streamers trailing out of it
const END = -JOINTS * LINK;
const LAST: SkinWeight = [[`seg${JOINTS - 1}`, 1]];
for (let i = 0; i < 30; i++) {
  const row = i % 3;
  const a = ((Math.floor(i / 3) + row / 3) / 9.7 - 0.5) * 2.5;
  const long = (0.46 - row * 0.09) * (0.8 + 0.35 * r()) * (0.68 + 0.32 * Math.cos(a));
  const [z0, x0] = [END + 0.24 - 0.12 * Math.cos(a) + row * 0.05, Math.sin(a) * 0.016];
  const lie = (row - 1) * 0.045 + (r() - 0.5) * 0.03;
  const curl = Math.sin(a) * 0.03;
  charts.push(lock([
    [x0, Y + (row - 1) * 0.014, z0], [x0 + Math.sin(a) * long * 0.42 - curl, Y + (row - 1) * 0.03, z0 - 0.04 - Math.cos(a) * long * 0.36],
    [x0 + Math.sin(a) * long * 0.8, Y + lie, z0 - 0.08 - Math.cos(a) * long * 0.75], [x0 + Math.sin(a) * long * 0.95 + curl, Y + lie * 1.6, z0 - 0.12 - Math.cos(a) * long * 1.1],
  ], [0.02, 0.036, 0.03, 0.0008], [Math.cos(a), 0.25 * (r() - 0.5), -Math.sin(a)], LAST, 'leaf', { steps: 7, thick: 0.12, tint: r() }));
}
const STREAM = [0, 1, 2, 3].map((i): V3 => [0.05 + i * 0.1, Y + 0.01 * i, END + 0.05 - i * 0.24]);
for (const [s, m] of SIDES) for (let k = 0; k < 3; k++) {
  const path = Array.from({ length: 21 }, (_, i): V3 => {
    const t = i / 20;
    return [0.02 + (0.1 + 0.2 * k) * t ** 0.8 + 0.05 * Math.sin(t * 5 + k * 2), Y + (k - 1) * 0.13 * t + 0.05 * Math.sin(t * 6 + k), END + 0.08 - t * (1.0 - 0.1 * k)];
  });
  charts.push(tube(path.map((p, i): Ring => {
    const at = (i / 20) * 4;
    const j = Math.min(3, Math.floor(at));
    const f = at - j;
    return { at: m(p), r: 0.0066 - 0.0036 * (i / 20), skin: j === 0 ? [[LAST[0][0], 1 - f], [`stream0${s}`, f]] : j === 3 ? [[`stream2${s}`, 1]] : [[`stream${j - 1}${s}`, 1 - f], [`stream${j}${s}`, f]] };
  }), 5, { piece: 'streamer', density: 0.25 }));
}
const WHISK: V3[] = [];
for (const [s] of SIDES) {
  const d = s === 'L' ? 1 : -1;
  const P = (x: number, y: number, z: number): V3 => head.P(d * x, y, z);
  // whiskers from the nose: a long stem, first out to the side, then up in a sweep that ends as a vermilion ribbon
  const w: V3[] = [P(0.13, -0.01, 0.86), P(0.65, 0.02, 0.92), P(1.3, 0.18, 0.72), P(1.85, 0.5, 0.2), P(2.1, 1.0, -0.5), P(2.0, 1.5, -1.2), P(1.7, 1.85, -1.95)];
  if (d > 0) WHISK.push(...w);
  const name = (k: number): string => (k < 1 ? 'head' : `whisk${k - 1}${s}`);
  const n = 36;
  charts.push(tube(Array.from({ length: n + 1 }, (_, i): Ring => {
    const t = (i / n) * 6;
    const j = Math.min(5, Math.floor(t));
    const f = t - j;
    const ribbon = smooth(3, 4.6, t);
    return { at: along(w, t / 6), r: (ramp([0.0085, 0.0068, 0.0058, 0.0052, 0.005, 0.005, 0.004], t / 6) + 0.02 * ribbon) * (1 - 0.8 * smooth(5.6, 6, t)), flat: 1 - 0.86 * ribbon, skin: j === 5 ? [[name(5), 1]] : [[name(j), 1 - f], [name(j + 1), f]] };
  }), 8, { piece: 'whisker', density: 0.6 }));
}
const PEARL: V3 = head.P(0, -1.15, 0.35);
charts.push(ball(PEARL, 0.036, [0, 0.3, 1], [['pearl', 1]], 'pearl', { seg: 14, rings: 10 }));

const jadeScales = (p: V3, size: number, belly: number, along: number): Texel => {
  const t = scaleTexel(p, [0.07, 0.5, 0.56], [0.015, 0.14, 0.23], size);
  const cloud = smooth(0.44, 0.62, fbm(p[0] * 7 + 5, p[1] * 7, p[2] * 5, 3));
  const c = mix3(t.c, mul([0.1, 0.52, 0.42], 0.55 + 0.6 * (t.h ?? 0) / (size * 0.09)), cloud * 0.3);
  const groove = smooth(0.8, 1, Math.abs(((along / 0.03) % 1) - 0.5) * 2) * belly;
  return { ...t, rough: 0.34 + belly * 0.15, metal: 0.25 * (1 - belly), c: mix3(c, mul([0.76, 0.72, 0.86], 1 - groove * 0.45), belly), h: (t.h ?? 0) * (1 - belly) - groove * 0.003 };
};

const gold: V3 = [0.96, 0.73, 0.14];
export const mengzhang: CreatureSource = scaled({
  id: 'mengzhang',
  height: 40,
  far: ['skin'],
  farTriangles: 12000,
  farWhole: ['body', 'whisker'],
  nearOnly: ['tooth', 'streamer', 'wisp'],
  textureSize: 2048,
  bones: [
    { name: 'root', parent: null, at: [0, 0, 0] }, { name: 'base', parent: 'root', at: [0, Y, 0] },
    ...chain('seg', 'base', Array.from({ length: JOINTS }, (_, i): V3 => [0, Y, -i * LINK])),
    ...chain('neck', 'base', Array.from({ length: NECK }, (_, i): V3 => [0, Y, i * NLINK])),
    { name: 'head', parent: `neck${NECK - 1}`, at: [0, Y, HEAD_Z] }, { name: 'jaw', parent: 'head', at: head.jawAt },
    ...pairBones('mane', 'head', head.P(0.2, 0.05, -0.15)),
    ...[1, 2, 3, 4, 5].flatMap((i) => pairBones(`whisk${i - 1}`, i === 1 ? 'head' : `whisk${i - 2}*`, WHISK[i])),
    ...[1, 2, 3].flatMap((i) => pairBones(`stream${i - 1}`, i === 1 ? `seg${JOINTS - 1}` : `stream${i - 2}*`, STREAM[i])),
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
  occluders: [fieldOf(head.skull), fieldOf(legField)],
  aoReach: 0.05,
  glow: [0.75, 2.1, 1.7],
  paint: ({ piece, p, n, uv }) => {
    if (piece === 'root') return rootTexel(uv, p);
    if (piece === 'ivory') return { c: mul(mix3([0.72, 0.6, 0.4], [0.98, 0.95, 0.87], smooth(0, 0.03, uv[1])), 0.92 + 0.12 * noise(uv[0] * 300, uv[1] * 40, 1)), rough: 0.3 };
    if (piece === 'antler') {
      const l = head.local(p);
      const gem = fbm(p[0] * 26, p[1] * 26, p[2] * 26, 3);
      // threads of gold wind along each branch
      const wind = uv[0] / 0.085 + 0.55 * Math.sin(uv[1] * 13 + p[1] * 9) + 0.6 * gem;
      const vein = smooth(0.075, 0.035, Math.abs((((wind % 1) + 1) % 1) - 0.5));
      // gold climbs up from the roots and thins into veins
      const gilt = smooth(-0.86, -0.6, l[2] + (gem - 0.5) * 0.5);
      const green = mix3([0.01, 0.62, 0.36], [0.1, 0.95, 0.52], smooth(0.3, 0.6, gem * 0.7 + 0.3 * noise(p[0] * 70, p[1] * 70, p[2] * 70)));
      return { c: mix3(mix3(green, [0.84, 0.72, 0.2], vein * 0.85), rootTexel(uv, p).c, gilt), rough: 0.3, h: gem * 0.001 + vein * 0.0008, metal: 0.06 + 0.2 * Math.max(gilt, vein) };
    }
    if (piece === 'blade' || piece === 'plate') {
      const f = fbm(uv[0] * 130, uv[1] * 60, p[2] * 40, 2);
      const tip = smooth(0.02, 0.085, uv[1] + (f - 0.5) * 0.05);
      return { c: mix3(mix3([0.01, 0.12, 0.2], [0.05, 0.42, 0.5], smooth(0.3, 0.65, f)), [0.62, 0.9, 0.88], tip * (piece === 'plate' ? 0.4 : 0.85)), rough: 0.42, h: f * 0.001 };
    }
    if (piece === 'whisker') {
      const t = Math.hypot(Math.abs(p[0]) - WHISK[0][0], p[1] - WHISK[0][1], p[2] - WHISK[0][2]) / FACE;
      const c = mix3(mix3([0.2, 0.68, 0.66], [0.72, 0.55, 0.42], smooth(1.9, 2.4, t)), [0.86, 0.27, 0.11], smooth(2.3, 2.9, t));
      return { c: mul(c, 0.72 + 0.5 * noise(p[0] * 190, p[1] * 60, p[2] * 190)), rough: 0.5 };
    }
    if (piece === 'streamer') return { c: mix3([0.9, 0.62, 0.24], [0.62, 0.36, 0.18], smooth(END - 0.45, END - 0.95, p[2])), rough: 0.45, metal: 0.2 };
    if (piece === 'head' || piece === 'jaw') return head.paint(p, n, piece === 'jaw', jadeScales(p, 0.0085, 0, 0));
    if (piece === 'leg') return jadeScales(p, 0.011, 0, 0);
    // round the body: 0 under the belly, 1 along the back
    const round = Math.acos(Math.max(-1, Math.min(1, -(p[1] - Y) / Math.hypot(p[0], p[1] - Y, 1e-6)))) / Math.PI;
    const mottle = noise(p[0] * 60, p[1] * 60, p[2] * 60);
    const cloud = (n: number, o: number): number => fbm(p[0] * n + o, p[1] * n, p[2] * n * 0.7, 2);
    // how far back each kind of ornament reaches: gold to the middle of the body, jade a little further
    const gilded = smooth(-7.6 * LINK, -5.4 * LINK, p[2]);
    const jade = smooth(-11.5 * LINK, -8.5 * LINK, p[2]);
    const breast = smooth(-4.6 * LINK, -3.2 * LINK, p[2]);
    const wobble = 0.02 * (cloud(16, 2) - 0.5);
    const lane = round + wobble;
    const belly = smooth(0.225, 0.19, lane) * (1 - breast);
    const t = jadeScales(p, 0.0165, belly, p[2]);
    const arc = girth(p[2]) * Math.PI; // metres from belly to back
    const lines = (at: number, w: number): number => smooth(w, w * 0.55, Math.abs(lane - at));
    // hues of the painted breast: turquoise drifting into lilac, gold into orange
    const pale = mix3(mix3([0.1, 0.62, 0.76], [0.36, 0.82, 0.88], mottle), [0.76, 0.7, 0.93], smooth(0.5, 0.62, cloud(11, 5)));
    const warm = mix3(gold, [0.94, 0.52, 0.2], smooth(0.42, 0.6, cloud(7, 3)));
    const dark: V3 = [0.02, 0.25, 0.33];

    // middle of the breast: long stripes of orange, lilac and turquoise
    const s1 = smooth(0.36, 0.26, Math.abs((((round * arc) / 0.019 + 0.5) % 1) - 0.5));
    const middle = smooth(0.105, 0.09, lane) * breast;
    // beside it panels of gold seal script on turquoise, each stroke edged in dark
    const warp = 0.45 * (cloud(9, 8) - 0.5);
    const [gu, gv] = [p[2] / 0.098 + warp, (lane - 0.105) / 0.225 + 0.25 * warp];
    const goldLane = smooth(0.095, 0.107, lane) * smooth(0.342, 0.33, lane) * Math.max(breast, smooth(0.19, 0.225, lane)) * gilded;
    const thick = 0.22 + 0.1 * cloud(14, 1);
    const { line: g1, eye } = glyph(gu, gv, thick);
    const g2 = Math.max(g1, glyph(gu, gv, thick + 0.12).line);
    // above it narrower panels in jade on near black, which die away into the scales
    const [ju, jv] = [p[2] / 0.026 + 2 * warp, (lane - 0.335) / 0.2];
    const jadeLane = smooth(0.325, 0.337, lane) * smooth(0.57, 0.5, lane + 0.09 * (cloud(20, 4) - 0.5)) * jade;
    const j1 = comb(ju, jv);
    const rim = Math.max(lines(0.335, 0.011) * gilded, lines(0.1, 0.008) * breast);

    // back: deep blue, combed with fibres, pale squiggles standing out of it
    const back = smooth(0.52, 0.72, round) * (0.35 + 0.65 * jade);
    const fibre = fbm(p[0] * 60, p[1] * 60, p[2] * 16, 3);
    const curl = smooth(0.045, 0.012, Math.abs(fbm(p[0] * 17, p[1] * 17, p[2] * 12 + 7, 3) - 0.5));
    const hide = mix3(mix3([0.01, 0.07, 0.2], [0.04, 0.45, 0.58], smooth(0.4, 0.6, fibre)), [0.45, 0.76, 0.8], curl * 0.7);

    let c = mix3(t.c, mix3(hide, t.c, 0.25), back);
    c = mix3(c, mix3(dark, mix3([0.05, 0.62, 0.72], [0.16, 0.86, 0.9], mottle), j1), jadeLane);
    c = mix3(c, mix3(mix3(mix3(pale, [0.72, 0.68, 0.95], eye * 0.8), dark, (g2 - g1) * 0.7), warm, g1), goldLane);
    c = mix3(c, mix3(pale, mix3(warm, [0.96, 0.62, 0.42], 0.4), s1), middle);
    c = mix3(c, gold, rim);
    const drawn = Math.max(g1 * goldLane, j1 * jadeLane, s1 * middle, rim);
    const flat = Math.max(goldLane, jadeLane, middle);
    return { c, rough: 0.38, metal: 0.1 * (1 - belly) + 0.12 * drawn, h: (t.h ?? 0) * (1 - 0.85 * flat) * (1 - 0.4 * back) + 0.0012 * drawn + (0.0014 * curl + 0.0012 * fibre) * back };
  },
  swatches: {
    claw: hornSwatch([0.48, 0.3, 0.08], [0.98, 0.78, 0.36]),
    tooth: hornSwatch([0.66, 0.56, 0.36], [0.97, 0.94, 0.84]),
    brow: (u, v) => ({ c: mul(mix3([0.9, 0.48, 0.14], [1, 0.72, 0.34], smooth(0.05, 0.6, v)), 0.72 + 0.4 * noise(u * 26, v * 2, 5)), rough: 0.5, h: noise(u * 26, v * 2, 5) * 0.002 }),
    // fine hairs, white with a breath of rose and lilac at the root and in the gaps
    mane: (u, v) => {
      const hair = noise(u * 60, v * 1.2, 3) * 0.65 + noise(u * 24, v * 2, 9) * 0.35;
      return { c: mix3(mix3([0.7, 0.62, 0.7], [0.8, 0.78, 0.87], smooth(0, 0.5, v)), [1, 0.995, 0.985], smooth(0.3, 0.64, hair + 0.12 * smooth(0, 0.4, v))), rough: 0.75, h: hair * 0.002 };
    },
    // green blade veined with gold, brightest along the ragged edge
    leaf: (u, v) => {
      const edge = Math.abs(u - 0.5) * 2;
      const vein = smooth(0.5, 0.62, noise(u * 9, v * 2, 7)) * smooth(0.05, 0.2, v) * smooth(1, 0.6, v);
      return { c: mix3(mix3([0.05, 0.6, 0.5], [0.24, 0.95, 0.62], smooth(0.1, 0.75, v + edge * 0.3)), [0.98, 0.85, 0.38], Math.max(vein, smooth(0.3, 0, edge) * smooth(0.75, 0.3, v)) * 0.6), rough: 0.5 };
    },
    pearl: (_, v) => ({ c: mix3([0.6, 0.95, 0.82], [0.12, 0.5, 0.45], v), rough: 0.1, glow: 0.42 - v * 0.2 }),
    eye: (_, v) => ({ c: v < 0.11 ? [0.06, 0.02, 0] : mix3([1, 0.8, 0.2], [0.35, 0.1, 0.02], smooth(0.16, 0.34, v)), rough: 0.12 }),
  },
}, 27);
