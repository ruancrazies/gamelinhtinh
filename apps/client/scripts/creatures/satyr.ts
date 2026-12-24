/** Thần dê: grey-skinned man on goat legs, dark ram horns, blue sash edged with gold, pan flute in his right hand, a rune-stone maul on his back. */
import type { CreatureSource } from '../lib/creature/bake.ts';
import { faceEyes, faceShapes, faceTint, sweep } from '../lib/creature/face.ts';
import { armShapes, bipedBones, both, chain, clothTexel, eyeSwatch, furTexel, hand, headPoint, leatherTexel, legShapes, loft, rock, SIDES, skinTexel, skirt, tufts, woodTexel, type Biped, type HeadFrame, tilt } from '../lib/creature/kit.ts';
import { add, box, capsule, ellipsoid, fbm, fieldOf, mirror, mix3, mul, norm, rng, sculpt, smooth, spike, tube, ball, type Chart, type Shape, type V3 } from '../lib/creature/sculpt.ts';

const b: Biped = {
  hips: [0, 0.85, 0], spine: [0, 0.94, 0], chest: [0, 1.06, 0], neck: [0, 1.245, 0.005], head: [0, 1.315, 0.02], jaw: [0, 1.36, 0.03],
  shoulder: [0.195, 1.185, 0], elbow: [0.27, 0.93, -0.025], wrist: [0.295, 0.71, 0.05],
  hip: [0.095, 0.82, 0], knee: [0.15, 0.5, 0.11], ankle: [0.145, 0.265, -0.085],
};
const H: HeadFrame = { at: [0, 1.405, 0.045], size: 0.27 };
const TAIL: V3[] = [[0, 0.84, -0.1], [0, 0.87, -0.17]];
const limbs = { arm: [0.058, 0.04, 0.029, 0.055, 0.045], leg: [0.105, 0.068, 0.04, 0.105, 0.052], k: 0.035 } as const;
const { head, jaw } = faceShapes(H, { brow: 1.1, nose: 1.05 });
const body: Shape[] = [
  ellipsoid('hips', [0, 0.84, 0], [0.135, 0.095, 0.1], 0.03),
  capsule('spine', [0, 0.9, 0], [0, 1.0, 0], 0.105, 0.112, 0.05),
  ellipsoid('chest', [0, 1.1, -0.002], [0.158, 0.14, 0.1], 0.05, [0.1, 0, 0]),
  ...both((s, m) => [
    ellipsoid('chest', m([0.07, 1.135, 0.062]), [0.075, 0.05, 0.035], 0.03, tilt(m, [-0.15, 0.2, 0.1])),
    capsule('chest', m([0.04, 1.225, -0.01]), m([0.17, 1.2, 0]), 0.042, 0.048, 0.04),
    ellipsoid(`arm${s}`, m([0.205, 1.175, 0]), [0.062, 0.068, 0.062], 0.03),
    ...[0.93, 0.985, 1.04].map((y) => ellipsoid('spine', m([0.032, y, 0.093]), [0.028, 0.024, 0.02], 0.014)),
  ]),
  capsule('neck', [0, 1.2, -0.005], [0, 1.34, 0.02], 0.056, 0.052, 0.04),
  ...armShapes(b, limbs),
  ...legShapes(b, limbs),
  ...both((s, m) => [
    capsule(`foot${s}`, m(b.ankle), m([0.15, 0.09, -0.025]), 0.04, 0.032, 0.02),
    ellipsoid(`foot${s}`, m([0.15, 0.085, -0.018]), [0.043, 0.035, 0.043], 0.02),
  ]),
];
const vest: Shape[] = [
  ellipsoid('chest', [0, 1.1, -0.004], [0.182, 0.17, 0.124], 0.03, [0.1, 0, 0]),
  capsule('spine', [0, 0.96, -0.002], [0, 1.02, -0.002], 0.128, 0.132, 0.05),
  ...both((s, m) => [
    capsule('chest', m([0.05, 1.235, -0.012]), m([0.18, 1.222, -0.003]), 0.047, 0.05, 0.03),
    ellipsoid(`arm${s}`, m([0.25, 1.15, 0]), [0.052, 0.11, 0.085], 0.01, [0, 0, 0], true),
    ellipsoid('chest', m([0.08, 1.135, 0.082]), [0.09, 0.066, 0.04], 0.04),
    // two chest pockets
    ellipsoid('chest', m([0.095, 1.055, 0.107]), [0.032, 0.03, 0.02], 0.008),
  ]),
  ellipsoid('chest', [0, 1.02, 0.15], [0.05, 0.3, 0.12], 0.008, [0, 0, 0], true),
  ellipsoid('chest', [0, 1.26, 0.06], [0.082, 0.1, 0.12], 0.012, [0, 0, 0], true),
  ellipsoid('spine', [0, 0.83, 0], [0.4, 0.105, 0.4], 0.004, [0, 0, 0], true),
];
const crumple = (x: number, y: number, z: number): number => (fbm(x * 15, y * 7, z * 15, 3) - 0.5) * 0.018;
const [field, headField] = [fieldOf(body), fieldOf(head)];
const charts: Chart[] = [
  ...sculpt(body, { piece: 'body', cell: 0.0135, tris: 1390, soft: 0.03 }),
  ...sculpt(head, { piece: 'face', cell: 0.0072, tris: 760, soft: 0.02, density: 1.6 }),
  ...sculpt(jaw, { piece: 'face', cell: 0.0085, tris: 190, soft: 0.02, density: 1.3 }),
  ...sculpt(vest, { piece: 'vest', cell: 0.0135, tris: 410, soft: 0.04, bump: crumple }),
  ...faceEyes(H),
];
const grip = mirror(add(b.wrist, [-0.022, -0.105, 0.04]));
const down = norm([0.1, -0.86, 0.5]);
const row = norm([0.0, 0.5, 0.86]);
const R = [['handR', 1]] as const;
for (let i = 0; i < 9; i++) {
  const c = add(grip, mul(row, (i - 3) * 0.0215));
  charts.push(tube([add(c, mul(down, -0.05)), add(c, mul(down, 0.155 - i * 0.0115))].map((at) => ({ at, r: 0.0112, skin: R })), 6, { piece: 'reed' }));
}
for (const d of [-0.012, 0.045]) charts.push(loft('leather', [-3.6, 5.6].map((i) => ({ at: add(add(grip, mul(row, i * 0.0215)), mul(down, d)), w: 0.0085, h: 0.0145, skin: R })), down, { density: 0.8 }));

const rnd = rng(9);
const W0 = [['hips', 0.6], ['spine', 0.4]] as const;
for (const [s, m] of SIDES) {
  charts.push(...hand(s, m, b.wrist, { size: 0.185, thick: 0.0115, curl: s === 'R' ? 0.85 : 0.35, tris: 200, dir: [0.02, -0.96, 0.28] }));
  // cloven hoof
  charts.push(...sculpt([-1, 1].flatMap((k) => [
    capsule(`foot${s}`, m([0.151 + k * 0.021, 0.062, -0.004]), m([0.151 + k * 0.023, 0.026, 0.038]), 0.027, 0.0265, 0.004),
    capsule(`foot${s}`, m([0.151 + k * 0.021, 0.028, -0.01]), m([0.151 + k * 0.023, 0.024, 0.036]), 0.027, 0.025, 0.006),
  ]), { piece: 'hoof', cell: 0.009, tris: 110, soft: 0.01 }));
  // ram horn: up, back, down and round to the front
  const spiral = Array.from({ length: 15 }, (_, i): V3 => {
    const t = i / 14;
    const a = 0.75 - t * 4.9;
    const r = 0.128 * (1 - t * 0.3);
    return m([0.055 + 0.1 * Math.pow(t, 0.8) + 0.075 * t * t * t, 1.418 + r * Math.cos(a) - 0.012 * t, 0.0 + r * Math.sin(a)]);
  });
  charts.push(sweep(spiral, 0.041, 0.007, 'head', 'horn', 8, 1.15));
  // pointed ear
  charts.push(...sculpt([
    capsule('head', m([0.075, 1.4, 0.03]), m([0.118, 1.42, -0.005]), 0.022, 0.017, 0.012),
    capsule('head', m([0.118, 1.42, -0.005]), m([0.158, 1.462, -0.035]), 0.016, 0.004, 0.012),
    ellipsoid('head', m([0.115, 1.42, 0.02]), [0.034, 0.013, 0.014], 0.006, tilt(m, [0, 0.6, 0.55]), true),
  ], { piece: 'face', cell: 0.007, tris: 70, soft: 0.01 }));
  // brows
  for (let i = 0; i < 6; i++) {
    const p = m(headPoint(H, [0.045 + i * 0.03, 0.1 + i * 0.008, 0.352 - i * 0.02]));
    charts.push(spike(p, add(p, m([0.016, 0.006, 0.002])), 0.0055, [['head', 1]], 'hair', { tint: rnd() * 0.4 }));
  }
}
// hair swept back, goatee, sideburns
charts.push(...tufts({
  field: headField, shapes: head, count: 95, seed: 5, soft: 0.02, swatch: 'hair',
  from: (r) => {
    const a = r() * Math.PI * 2;
    const y = r();
    return { from: add(H.at, [Math.sin(a) * 0.4 * (1 - y * 0.8), 0.05 + y * 0.35, Math.cos(a) * 0.4 * (1 - y * 0.8)]), to: add(H.at, [0, 0.03, -0.01]) };
  },
  hair: (p, n, r) => {
    const [y, z] = [(p[1] - H.at[1]) / H.size, (p[2] - H.at[2]) / H.size];
    if (y < (z > 0.0 ? 0.29 : -0.12)) return null;
    return { dir: add([0, 0.2, -1], mul(n, 0.5)), length: 0.05 + r() * 0.035, width: 0.017 };
  },
}));
const jawField = fieldOf(jaw);
charts.push(...tufts({
  field: jawField, shapes: jaw, count: 34, seed: 6, soft: 0.02, swatch: 'hair',
  from: (r) => ({ from: headPoint(H, [(r() - 0.5) * 0.3, -0.75, 0.55 + r() * 0.3]), to: headPoint(H, [(r() - 0.5) * 0.12, -0.36, 0.2]) }),
  hair: (p, _n, r) => ({ dir: [p[0] * -4, -1, 0.35 + r() * 0.2], length: 0.045 + r() * 0.035, width: 0.0085 }),
}));
// shaggy legs and a flicking tail
charts.push(...tufts({
  field, shapes: body, count: 112, seed: 7, soft: 0.03, swatch: 'fur',
  from: (r) => {
    const s = r() < 0.5 ? 1 : -1;
    const a = r() * Math.PI * 2;
    const y = 0.1 + r() * 0.72;
    return { from: [s * 0.14 + Math.sin(a) * 0.4, y, Math.cos(a) * 0.4], to: [s * 0.13, y - 0.02, y < 0.35 ? -0.04 : 0.03] };
  },
  hair: (p, n, r) => (Math.abs(p[0]) < 0.03 || (p[0] ** 2 > 0.052 && p[1] > 0.52) ? null : { dir: add([0, -1, -0.25], mul(n, 0.45)), length: 0.05 + r() * 0.045, width: 0.013 }),
}));
for (let i = 0; i < 12; i++) {
  const t = i / 11;
  const p = mix3(TAIL[0], [0, 0.89, -0.21], t);
  charts.push(spike(p, add(p, [(rnd() - 0.5) * 0.05, 0.035 + rnd() * 0.02, -0.075]), 0.018, [[t < 0.45 ? 'tail0' : 'tail1', 1]], 'fur', { tint: rnd(), flat: 0.5 }));
}
// sash from the left shoulder to the right hip, gold along its edges
const C1 = [['chest', 1]] as const;
const path = ([[0.155, 1.262, -0.03], [0.135, 1.235, 0.09], [0.075, 1.15, 0.142], [0.0, 1.06, 0.145], [-0.075, 0.97, 0.135], [-0.135, 0.9, 0.08]] as const).map((at, i) => ({ at: at as unknown as V3, skin: i > 3 ? W0 : C1 }));
const across = norm([0.78, -0.62, 0]);
charts.push(loft('sash', path.map(({ at, skin }) => ({ at, w: 0.05, h: 0.006, skin })), across, { density: 0.9 }));
for (const d of [1, -1]) charts.push(loft('brass', path.map(({ at, skin }) => ({ at: add(at, add(mul(across, d * 0.05), [0, 0, 0.003])), w: 0.007, h: 0.007, skin })), across, { density: 0.6 }));
charts.push(...[1, -1].map((d) => ball([d * 0.165, 1.245, 0.045], 0.026, [d * 0.3, 0.2, 1], C1, 'brass', { seg: 7, rings: 4, squash: 0.5 })));
// maul slung across the back: shaft from the left hip to the right shoulder
const shaft: [V3, V3] = [[0.2, 0.87, -0.165], [-0.2, 1.36, -0.185]];
charts.push(tube([0, 0.5, 1].map((t) => ({ at: mix3(shaft[0], shaft[1], t), r: 0.0145, skin: C1 })), 6, { piece: 'reed' }));
for (const [k, o] of [[0, [0.035, 0.015, 0]], [1, [-0.035, -0.02, 0]], [2, [0, 0, -0.01]]] as const) charts.push(rock('chest', add(shaft[1], o as unknown as V3), k === 2 ? [0, 0, -1] : [k ? -0.8 : 0.8, k ? -0.6 : 0.6, 0], [0.085, 0.085, 0.075], 31 + k, 'maul'));
// belt, buckle, pouches, fur loincloth
const W = [['hips', 1]] as const;
charts.push(loft('leather', Array.from({ length: 17 }, (_, i) => {
  const a = (i / 16) * Math.PI * 2;
  return { at: [Math.sin(a) * 0.138, 0.888 + Math.cos(a) * -0.006, Math.cos(a) * 0.116] as V3, w: 0.021, h: 0.006, skin: W };
}), [0, 1, 0], { density: 0.8 }));
charts.push(loft('brass', [-0.02, 0.02].map((x) => ({ at: [x, 0.882, 0.123] as V3, w: 0.022, h: 0.005, skin: W })), [0, 1, 0]));
for (const [, m] of SIDES) charts.push(...sculpt([box('hips', m([0.132, 0.835, 0.065]), [0.04, 0.042, 0.022], 0.012, 0.01, m([0, 0.8, 0])), box('hips', m([0.137, 0.86, 0.072]), [0.044, 0.02, 0.025], 0.008, 0.004, m([0, 0.8, 0]))], { piece: 'leather', cell: 0.012, tris: 90, soft: 0.01 }));
charts.push(...skirt({ piece: 'pelt', top: { y: 0.88, z: 0, rx: 0.14, rz: 0.118 }, bottom: { y: 0.7, z: 0.005, rx: 0.2, rz: 0.165 }, jag: 0.045, cols: 18, rows: 3, follow: 0.55, longer: (a) => 0.1 * Math.max(0, Math.cos(a)) }));

const SKIN: [V3, V3] = [[0.5, 0.45, 0.43], [0.36, 0.31, 0.31]];
export const satyr: CreatureSource = {
  id: 'satyr',
  height: 1.6,
  far: ['skin'],
  bones: [...bipedBones(b), ...chain('tail', 'hips', TAIL)],
  charts,
  occluders: [field, headField, jawField, fieldOf(vest)],
  aoReach: 0.11,
  glow: [0.2, 0.7, 1.7],
  paint: ({ piece, p, n, uv }) => {
    if (piece === 'sash') return clothTexel(p, [0.1, 0.25, 0.45], [0.05, 0.12, 0.24], uv);
    if (piece === 'maul') {
      const f = fbm(p[0] * 30, p[1] * 30, p[2] * 30, 4);
      const rune = smooth(0.03, 0.012, Math.abs(fbm(p[0] * 11 + 3, p[1] * 11, p[2] * 11, 2) - 0.5));
      return { c: mix3(mul([0.3, 0.31, 0.36], 0.55 + f * 0.8), [0.35, 0.7, 1], rune * 0.8), rough: 0.85, h: f * 0.004, glow: rune * 0.6 };
    }
    if (piece === 'vest') return leatherTexel(p, [0.33, 0.2, 0.125]);
    if (piece === 'leather') return leatherTexel(p, [0.27, 0.155, 0.09]);
    if (piece === 'brass') return { c: [0.55, 0.42, 0.2], rough: 0.4, metal: 0.7 };
    if (piece === 'reed') return woodTexel(p, down, [0.78, 0.58, 0.32], [0.45, 0.3, 0.15]);
    if (piece === 'hoof') return { c: mul([0.15, 0.115, 0.09], 0.7 + 0.6 * fbm(p[0] * 40, p[1] * 90, p[2] * 40, 3)), rough: 0.45 };
    if (piece === 'horn') {
      const c = [Math.abs(p[0]) - 0.1, p[1] - 1.415, p[2]];
      const ring = Math.abs(Math.sin(Math.atan2(c[2], c[1]) * 15));
      const g = fbm(p[0] * 40, p[1] * 40, p[2] * 40, 3);
      return { c: mul(mix3([0.13, 0.115, 0.12], [0.4, 0.36, 0.35], ring * 0.7 + g * 0.3), 0.8 + g * 0.35), rough: 0.6, h: ring * 0.004 };
    }
    if (piece === 'pelt') {
      // blue cloth, gold hem that follows the torn edge
      const t = clothTexel(p, [0.1, 0.25, 0.45], [0.05, 0.12, 0.24], uv);
      const hem = smooth(0.022, 0.016, Math.abs(p[1] - 0.735 + 0.07 * Math.max(0, p[2] * 6)));
      return { ...t, c: mix3(t.c, [0.66, 0.5, 0.22], hem * 0.85) };
    }
    const skin = skinTexel(p, SKIN[0], SKIN[1], 1.2);
    if (piece === 'face') {
      const [y, z] = [(p[1] - H.at[1]) / H.size, (p[2] - H.at[2]) / H.size];
      const t = faceTint(H, p, skin, [0.36, 0.2, 0.19], [0.13, 0.1, 0.1]);
      const scalp = smooth(0.0, 0.05, y - (z > -0.05 ? 0.27 + 0.05 * Math.sin(p[0] * 90) : -0.1)) * (Math.abs(p[0]) > 0.095 && y < 0.2 ? 0 : 1);
      return { ...t, c: mix3(t.c, mul([0.14, 0.095, 0.07], 0.7 + 0.6 * fbm(p[0] * 120, p[1] * 30, p[2] * 30, 2)), scalp) };
    }
    if (piece === 'body') {
      const fur = smooth(0.9, 0.85, p[1] + (fbm(p[0] * 30, 1, p[2] * 30, 2) - 0.5) * 0.05) * (Math.abs(p[0]) < 0.24 || p[1] < 0.6 ? 1 : 0);
      if (fur > 0.5) return furTexel(p, n, [0, -1, -0.15], mul([0.31, 0.27, 0.26], p[1] < 0.3 ? 0.62 : 1), [0.1, 0.085, 0.085], 150);
      const chest = smooth(0.06, 0.02, Math.abs(p[0])) * smooth(0.95, 1.0, p[1]) * smooth(0.6, 0.9, n[2]) * fbm(p[0] * 200, p[1] * 90, 1, 2);
      return { ...skin, c: mix3(skin.c, [0.25, 0.16, 0.11], chest * 0.6) };
    }
    return skin;
  },
  swatches: {
    brass: (u, v) => ({ c: mul(mix3([0.45, 0.32, 0.13], [0.74, 0.58, 0.28], v), 0.85 + u * 0.2), rough: 0.4, metal: 0.6 }),
    hair: (u, v) => ({ c: mul(mix3([0.09, 0.06, 0.045], [0.24, 0.16, 0.11], v), 0.75 + u * 0.6), rough: 0.85 }),
    fur: (u, v) => ({ c: mul(mix3([0.13, 0.11, 0.11], [0.38, 0.33, 0.31], v), 0.7 + u * 0.45), rough: 0.94 }),
    eye: eyeSwatch([0.02, 0.015, 0.01], [0.62, 0.4, 0.1], [0.78, 0.7, 0.6], 0.13, 0.34),
  },
};
