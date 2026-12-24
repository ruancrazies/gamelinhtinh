/**
 * Tiamat: mother of the degenerate dragons, a winged colossus gone mad. Midnight hide over a pale plated throat, bone-gold
 * horns and spines, fins of the sea she came from, and the light of the deep leaking through her cracks.
 * Sculpted one metre to the wrists of her raised wings.
 */
import type { CreatureSource, Texel } from '../lib/creature/bake.ts';
import { sweep } from '../lib/creature/face.ts';
import { fin } from '../lib/creature/fins.ts';
import { batWing, eyeSwatch, hornSwatch, onSurface, SIDES, scaleTexel, thorns } from '../lib/creature/kit.ts';
import { beastHead, cracksAt, flames, headTint, paws, quadBones, quadLegs, scaled, type Quad } from '../lib/creature/quad.ts';
import { add, capsule, ellipsoid, fbm, fieldOf, mix3, mul, norm, sculpt, smooth, spike, sub, type BoneDef, type Chart, type Shape, type V3 } from '../lib/creature/sculpt.ts';

const S = 0.31;
const head = beastHead({ at: [0, 0.84, 0.41], size: S, pitch: 0.3, long: 0.5, wide: 0.135, skull: 0.2, tall: 0.175, teeth: 0.15, molars: 5, snout: 0.8, eye: 0.036, eyeAt: [0.125, 0.06, 0.2], frown: 1.5 });
const TAIL: V3[] = [[0, 0.44, -0.4], [0, 0.4, -0.53], [0, 0.335, -0.66], [0, 0.265, -0.79], [0, 0.2, -0.92], [0, 0.15, -1.05], [0, 0.12, -1.18], [0, 0.11, -1.3]];
const END: V3 = [0, 0.125, -1.43];
const NECK: V3[] = [[0, 0.54, 0.2], [0, 0.625, 0.285], [0, 0.72, 0.325]];
const q: Quad = {
  hips: [0, 0.46, -0.25], spine: [0, 0.47, -0.08], chest: [0, 0.48, 0.08], neck: NECK[0], head: [0, 0.81, 0.36], jaw: head.jawAt,
  shoulder: [0.125, 0.455, 0.13], elbow: [0.175, 0.29, 0.04], wrist: [0.17, 0.075, 0.13],
  hip: [0.105, 0.44, -0.26], knee: [0.16, 0.29, -0.15], hock: [0.155, 0.155, -0.33], toe: [0.155, 0.05, -0.27],
  tail: TAIL,
};
const girth = (i: number): number => 0.094 * (1 - i / 9.2) ** 1.1 + 0.006;
const body: Shape[] = [
  ellipsoid('chest', [0, 0.475, 0.09], [0.135, 0.165, 0.18], 0.05),
  ellipsoid('spine', [0, 0.465, -0.09], [0.112, 0.128, 0.22], 0.08),
  ellipsoid('hips', [0, 0.455, -0.26], [0.105, 0.112, 0.14], 0.06),
  // keel of the breast, and the muscle that drives the wings
  capsule('chest', [0, 0.36, 0.1], [0, 0.46, 0.235], 0.06, 0.07, 0.05),
  ...SIDES.map(([, m]) => ellipsoid('chest', m([0.075, 0.57, 0.04]), [0.065, 0.055, 0.115], 0.04)),
  capsule('neck', [0, 0.5, 0.14], NECK[1], 0.112, 0.09, 0.05),
  capsule('neck1', NECK[1], NECK[2], 0.09, 0.076, 0.03),
  capsule('neck2', NECK[2], [0, 0.83, 0.38], 0.076, 0.062, 0.03),
  ...quadLegs(q, { front: [0.07, 0.052, 0.036], blade: [0.058, 0.115, 0.085], hind: [0.085, 0.06, 0.036, 0.033], haunch: [0.068, 0.135, 0.11], k: 0.032 }),
  capsule('hips', [0, 0.455, -0.3], TAIL[0], 0.1, girth(0), 0.05),
  ...TAIL.map((p, i) => capsule(`tail${i}`, p, TAIL[i + 1] ?? END, girth(i), girth(i + 1), 0.025)),
];
const [field, headField] = [fieldOf(body), fieldOf(head.head)];

const charts: Chart[] = [
  ...sculpt(body, { piece: 'body', cell: 0.0125, tris: 3300, soft: 0.03 }),
  ...sculpt(head.head, { piece: 'head', cell: 0.0056, tris: 1000, soft: 0.02, density: 1.9 }),
  ...sculpt(head.jaw, { piece: 'jaw', cell: 0.006, tris: 260, soft: 0.02, density: 1.5 }),
  ...head.parts,
  ...paws(q, { length: 0.16, width: 0.115, toes: 4, thick: 0.024, claw: 0.05, ankle: 0.036, out: 0.12, tris: 200 }),
  ...flames('spit', head.P(0, -0.12, 0.62), [0, -0.12, 1], 0.36, 12, 71, 0.3),
];
/** Row of blades from the skull to the end of the tail, tallest over the shoulders. */
const ridge: V3[] = [[0, 0.86, 0.33], [0, 0.8, 0.29], [0, 0.735, 0.265], [0, 0.67, 0.235], [0, 0.61, 0.19], ...Array.from({ length: 9 }, (_, i): V3 => [0, 0.5, 0.1 - i * 0.065]), ...TAIL.slice(1).flatMap((p, i): V3[] => [mix3(TAIL[i], p, 0.55), p])];
charts.push(...thorns(field, body, ridge.map((to, i) => {
  const onNeck = i < 5;
  const size = 0.036 + 0.05 * Math.exp(-(((i - 5) / 4.5) ** 2)) + (i > 14 ? (i - 14) * -0.0008 : 0);
  return { from: add(to, onNeck ? [0, 0.2, -0.24] : [0, 0.4, 0]), to, size, lean: [0, 0, -0.75] as V3 };
}), 'horn', 0.03, 0.32));
// blade at the end of the tail: a long hook and two barbs
charts.push(spike(add(END, [0, -0.01, 0.05]), add(END, [0, 0.085, -0.2]), 0.034, [['tail7', 1]], 'horn', { sides: 4, flat: 0.4, steps: 4, bend: [0, -0.035, -0.02] }));
for (const [s, m] of SIDES) {
  const H = [['head', 1]] as const;
  const d = s === 'L' ? 1 : -1;
  charts.push(spike(add(END, [0, 0, 0.07]), m([0.075, 0.165, -1.45]), 0.018, [['tail7', 1]], 'horn', { sides: 4, steps: 3, bend: m([0.012, -0.012, 0]) }));
  // great horns run back over the neck and turn up at the ends; a second pair under them, short ones along the jaw
  const horn = (pts: ReadonlyArray<readonly [number, number, number]>, r: number): void => void charts.push(sweep(pts.map(([x, y, z]) => head.P(d * x, y, z)), r, 0.0025, 'head', 'ringed', 7, 1.15));
  horn([[0.1, 0.13, 0.0], [0.19, 0.25, -0.14], [0.27, 0.33, -0.36], [0.31, 0.36, -0.6], [0.3, 0.44, -0.82], [0.26, 0.58, -0.98]], 0.0155);
  horn([[0.17, 0.05, -0.05], [0.28, 0.08, -0.2], [0.36, 0.07, -0.38], [0.38, 0.12, -0.55]], 0.0105);
  for (const [x, y, z, tx, ty, tz, r] of [[0.18, -0.07, 0.02, 0.34, -0.12, -0.16, 0.05], [0.13, -0.14, 0.16, 0.22, -0.27, 0.02, 0.034], [0.09, 0.13, 0.17, 0.14, 0.24, 0.03, 0.03], [0.055, 0.06, 0.42, 0.075, 0.135, 0.33, 0.024], [0.04, 0.035, 0.56, 0.05, 0.1, 0.49, 0.018]])
    charts.push(spike(head.P(d * x, y, z), head.P(d * tx, ty, tz), r * S, H, 'horn', { sides: 4, steps: 2, bend: [0, 0.004, 0], tint: 0.4 + y }));
  // sea fins: behind the jaw, down the neck, on the elbows
  const jawFin = [0, 0.25, 0.5, 0.75, 1];
  charts.push(...fin(
    jawFin.map((c) => head.P(d * 0.165, 0.02 - c * 0.17, -0.05 + c * 0.05)),
    jawFin.map((c) => head.P(d * (0.4 + 0.1 * Math.sin(c * 3.1)), 0.14 - c * 0.52, -0.42 + c * 0.16)),
    [[`fin${s}`, 1]], { piece: 'fin', swatch: 'horn', r: 0.0055, thick: 0.004 },
  ));
  const elbow = [0, 0.33, 0.66, 1];
  charts.push(...fin(
    elbow.map((c) => m(add(mix3(q.elbow, q.wrist, 0.05 + c * 0.55), [0.012, 0, -0.036 + c * 0.008]))),
    elbow.map((c) => m(add(mix3(q.elbow, q.wrist, c * 0.35), [0.045, 0.045, -0.15 + c * 0.075]))),
    [[`forearm${s}`, 1]], { piece: 'fin', swatch: 'horn', r: 0.006, thick: 0.004 },
  ));
  charts.push(...batWing(m, {
    arm: `wing${s}`, tip: `wingtip${s}`, root: [0.075, 0.585, 0.045], elbow: [0.27, 0.72, -0.1], wrist: [0.47, 0.965, 0.0],
    tips: [[1.5, 0.74, -0.16], [1.36, 0.42, -0.44], [1.06, 0.23, -0.64], [0.68, 0.2, -0.72]], trail: [0.055, 0.5, -0.3], r: 0.022, scallop: 0.2, thumb: 0.13, claws: 0.06, tris: 260,
  }));
  // spurs down the leading edge of the wing
  for (let i = 0; i < 5; i++) {
    const p = mix3([0.27, 0.72, -0.1], [0.47, 0.965, 0], 0.15 + i * 0.17);
    charts.push(spike(m(p), m(add(p, [0.012, 0.03 + i * 0.004, 0.062 + i * 0.006])), 0.013, [[`wing${s}`, 1]], 'horn', { sides: 4, steps: 2, bend: [0, 0.006, 0] }));
  }
  // plates over the shoulder and haunch
  for (const [bone, c, n] of [[`arm${s}`, [0.15, 0.47, 0.13], 4], [`thigh${s}`, [0.13, 0.44, -0.25], 4]] as const) for (let i = 0; i < n; i++) {
    const to = m([c[0] * 0.6, c[1] + 0.03 - i * 0.045, c[2] - 0.01]);
    const p = onSurface(field, m([0.5, c[1] + 0.08 - i * 0.045, c[2]]), to);
    charts.push(spike(add(p, mul(norm(sub(to, p)), 0.008)), add(p, m([0.028, 0.012, -0.075])), 0.026 - i * 0.003, [[bone, 1]], 'plate', { sides: 5, flat: 0.45, steps: 2, bend: m([0.012, 0.004, 0]), tint: 0.2 + i * 0.2 }));
  }
}

const deep: V3 = [0.075, 0.095, 0.155];
const night: V3 = [0.018, 0.022, 0.045];
const bone: V3 = [0.62, 0.5, 0.29];
/** Hide: small dark scales with a violet bloom, gilt along their edges on the back; `belly` turns them into plates. */
const hide = (p: V3, n: V3, size: number, belly: number, along: number): Texel => {
  const t = scaleTexel(p, deep, night, size);
  const bloom = smooth(0.45, 0.7, fbm(p[0] * 6 + 3, p[1] * 6, p[2] * 6, 3));
  const gilt = smooth(0.62, 0.78, fbm(p[0] * 17, p[1] * 17 + 4, p[2] * 17, 3)) * smooth(0.1, 0.8, n[1]);
  let c = mix3(t.c, [0.13, 0.07, 0.17], bloom * 0.45);
  c = mix3(c, bone, gilt * 0.45);
  const groove = smooth(0.8, 1, Math.abs(((along / 0.034) % 1) - 0.5) * 2) * belly;
  c = mix3(c, mul(mix3([0.42, 0.38, 0.33], [0.3, 0.27, 0.3], bloom), 1 - groove * 0.65), belly);
  return { c, rough: 0.42 + 0.15 * belly, h: (t.h ?? 0) * (1 - belly) - groove * 0.004, metal: gilt * 0.35 };
};

const bones: BoneDef[] = quadBones(q).flatMap((b) => (b.name === 'head' ? [{ name: 'neck1', parent: 'neck', at: NECK[1] }, { name: 'neck2', parent: 'neck1', at: NECK[2] }, { ...b, parent: 'neck2' }] : [b]));

export const tiamat: CreatureSource = scaled({
  id: 'tiamat',
  height: 40,
  far: ['skin'],
  textureSize: 2048,
  bones: [
    ...bones,
    ...SIDES.flatMap(([s, m]) => [
      { name: `wing${s}`, parent: 'chest', at: m([0.075, 0.585, 0.045]) }, { name: `wingtip${s}`, parent: `wing${s}`, at: m([0.47, 0.965, 0]) },
      { name: `fin${s}`, parent: 'head', at: head.P(s === 'L' ? 0.165 : -0.165, -0.06, -0.03) },
    ]),
    { name: 'spit', parent: 'head', at: head.P(0, -0.12, 0.62) },
  ],
  charts,
  occluders: [field, headField],
  aoReach: 0.08,
  glow: [0.35, 1.25, 2.3],
  paint: ({ piece, p, n }) => {
    if (piece === 'ringed') {
      const ring = 0.5 + 0.5 * Math.sin((p[2] - p[1] * 0.5) * 520);
      const tip = smooth(0.28, 0.14, p[2]);
      return { c: mul(mix3([0.27, 0.2, 0.13], [0.8, 0.67, 0.42], tip), 0.65 + ring * 0.4), rough: 0.5, h: ring * 0.0012, metal: 0.2 };
    }
    if (piece === 'wing' || piece === 'fin') {
      const f = fbm(p[0] * 7, p[1] * 7, p[2] * 7, 4);
      // veins that carry the light of the deep, faint by day
      const vein = smooth(0.032, 0.0, Math.abs(fbm(p[0] * 9 + 7, p[1] * 9, p[2] * 9, 3) - 0.5)) * smooth(0.35, 0.65, f);
      const c = mul(mix3([0.16, 0.14, 0.34], [0.34, 0.17, 0.35], smooth(0.35, 0.65, f)), 0.6 + f * 0.8);
      return { c: mix3(c, [0.12, 0.3, 0.42], vein * 0.6), rough: 0.6, h: f * 0.002, glow: vein * (piece === 'fin' ? 0.4 : 0.24) };
    }
    if (piece === 'wingbone') return { ...hide(p, n, 0.013, 0, 0), h: 0 };
    if (piece === 'head' || piece === 'jaw') {
      const l = head.local(p);
      const t = hide(p, n, 0.0085, piece === 'jaw' ? smooth(-0.1, -0.7, n[1]) : 0, l[2] * S);
      const crack = cracksAt(p, 0.055, 0.045) * smooth(0.34, 0.1, l[2]) * smooth(-0.02, -0.1, l[1]);
      const m = headTint(head, { ...t, glow: crack * 0.7 }, p, n, piece === 'jaw', [0.02, 0.02, 0.03], [0.13, 0.16, 0.3]);
      return { ...m.t, glow: (m.t.glow ?? 0) * (1 - m.bare) };
    }
    const legs = smooth(0.09, 0.125, Math.abs(p[0])) * smooth(0.5, 0.42, p[1]);
    const front = p[2] > 0.12 ? 1 : 0;
    const under = front ? n[2] * 0.75 - n[1] * 0.5 : -n[1];
    const belly = smooth(0.45, 0.68, under) * (1 - legs) * (piece === 'paw' ? 0 : 1) * smooth(0.11, 0.07, Math.abs(p[0]));
    const t = hide(p, n, 0.0165, belly, front ? p[1] + p[2] * 0.4 : p[2]);
    // old wounds along the ribs and throat never closed
    const crack = cracksAt(p, 0.13, 0.036) * smooth(-0.3, -0.1, p[2]) * (1 - legs) * smooth(0.35, -0.1, n[1]) * smooth(0.36, 0.52, fbm(p[0] * 5, p[1] * 5 + 8, p[2] * 5, 2));
    return { ...t, c: mix3(t.c, [0.2, 0.5, 0.75], crack), glow: crack * 0.85, h: (t.h ?? 0) - crack * 0.004 };
  },
  swatches: {
    claw: hornSwatch([0.12, 0.1, 0.08], [0.6, 0.5, 0.32]),
    tooth: hornSwatch([0.55, 0.47, 0.32], [0.93, 0.89, 0.76]),
    horn: hornSwatch([0.26, 0.2, 0.13], [0.86, 0.72, 0.44]),
    plate: (u, v) => ({ c: mul(mix3([0.05, 0.06, 0.11], bone, smooth(0.45, 1, v)), 0.8 + u * 0.4), rough: 0.45, metal: 0.2 }),
    fire: (u, v) => ({ c: mix3([0.6, 0.9, 1], [0.1, 0.16, 0.6], v), rough: 1, glow: 0.7 - v * (0.3 + 0.2 * u) }),
    eye: eyeSwatch([0.0, 0.02, 0.05], [0.55, 0.95, 1], [0.05, 0.08, 0.16], 0.12, 0.5),
  },
}, 36.4);
