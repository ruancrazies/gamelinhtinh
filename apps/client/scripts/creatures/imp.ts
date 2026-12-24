/** Tiểu quỷ and Đại tiểu quỷ: grinning red demons with bat wings, arrow tail and a flame in the hand. Sculpted one metre tall. */
import type { CreatureSource } from '../lib/creature/bake.ts';
import { faceShapes, faceTint, sweep } from '../lib/creature/face.ts';
import { armShapes, batWing, bipedBones, both, chain, clothTexel, foot, hand, headPoint, hornSwatch, leatherTexel, legShapes, pairBones, SIDES, skinTexel, skirt, type Biped, type HeadFrame, tilt } from '../lib/creature/kit.ts';
import { cracksAt, scaled } from '../lib/creature/quad.ts';
import { add, ball, capsule, ellipsoid, fbm, fieldOf, mix3, mul, norm, sculpt, smooth, spike, tube, type Chart, type Shape, type V3 } from '../lib/creature/sculpt.ts';

function imp(big: boolean): CreatureSource {
  const b: Biped = big
    ? { hips: [0, 0.4, 0], spine: [0, 0.465, 0], chest: [0, 0.55, 0], neck: [0, 0.675, 0.025], head: [0, 0.725, 0.055], jaw: [0, 0.755, 0.065], shoulder: [0.13, 0.65, 0], elbow: [0.19, 0.5, -0.02], wrist: [0.215, 0.365, 0.045], hip: [0.062, 0.385, 0], knee: [0.098, 0.225, 0.045], ankle: [0.105, 0.06, -0.022] }
    : { hips: [0, 0.35, 0], spine: [0, 0.405, 0], chest: [0, 0.49, 0], neck: [0, 0.6, 0.025], head: [0, 0.65, 0.05], jaw: [0, 0.7, 0.065], shoulder: [0.105, 0.585, 0], elbow: [0.165, 0.46, -0.02], wrist: [0.195, 0.345, 0.04], hip: [0.062, 0.335, 0], knee: [0.1, 0.2, 0.05], ankle: [0.107, 0.055, -0.02] };
  const H: HeadFrame = big ? { at: [0, 0.8, 0.085], size: 0.19 } : { at: [0, 0.765, 0.08], size: 0.27 };
  const P = (x: number, y: number, z: number): V3 => headPoint(H, [x, y, z]);
  const TAIL: V3[] = [[0, b.hips[1] - 0.03, -0.055], [0, b.hips[1] - 0.12, -0.12], [0.01, b.hips[1] - 0.19, -0.2], [0.035, b.hips[1] - 0.2, -0.29], [0.07, b.hips[1] - 0.13, -0.355]];
  const END: V3 = [0.095, b.hips[1] - 0.03, -0.37];
  const { head, jaw } = faceShapes(H, { brow: 1.5, jaw: 1.0, nose: 1.35, cheeks: 1.35 });
  // room for the grin
  head.push(ellipsoid('head', P(0, -0.235, 0.3), mul([0.15, 0.045, 0.13], H.size), 0.012 * H.size, [0, 0, 0], true));
  const h = b.hips[1];
  const limbs = big
    ? ({ arm: [0.047, 0.031, 0.022, 0.043, 0.035], leg: [0.06, 0.039, 0.026, 0.057, 0.037], k: 0.016 } as const)
    : ({ arm: [0.036, 0.025, 0.018, 0.03, 0.026], leg: [0.048, 0.033, 0.022, 0.043, 0.03], k: 0.014 } as const);
  const wide = big ? 1 : 0.84;
  const body: Shape[] = [
    ellipsoid('hips', [0, h, 0], [0.082 * (big ? 1 : 0.95), 0.05, 0.06], 0.025),
    big ? capsule('spine', [0, h + 0.03, 0], [0, h + 0.12, 0], 0.064, 0.07, 0.03) : ellipsoid('spine', [0, h + 0.075, 0.028], [0.09, 0.075, 0.085], 0.03),
    ellipsoid('chest', [0, b.shoulder[1] - 0.055, 0], [0.115 * wide, 0.075, 0.066], 0.03),
    capsule('neck', [0, b.shoulder[1] - 0.01, 0], [0, b.head[1] + 0.02, 0.05], 0.045 * wide, 0.038 * wide, 0.03),
    ...both((s, m) => [
      ellipsoid('chest', m([0.052 * wide, b.shoulder[1] - 0.045, 0.045]), [0.053 * wide, 0.034, 0.025], 0.012, tilt(m, [-0.15, 0.25, 0.12])),
      ellipsoid(`arm${s}`, m(add(b.shoulder, [0.006, 0, 0])), [0.047 * wide, 0.047 * wide, 0.046 * wide], 0.018),
      capsule('chest', m([0.03, b.shoulder[1] + 0.022, -0.005]), m([0.1 * wide, b.shoulder[1] + 0.012, -0.005]), 0.03 * wide, 0.03 * wide, 0.02),
      ellipsoid('chest', m([0.055, b.shoulder[1] - 0.04, -0.05]), [0.042, 0.055, 0.022], 0.018),
      ...(big ? [0.045, 0.085, 0.125].map((y) => ellipsoid(y > 0.1 ? 'chest' : 'spine', m([0.021, h + y, 0.062]), [0.02, 0.018, 0.016], 0.006)) : [
        // ribs above the belly
        ...[0.0, 0.025].map((y) => capsule('chest', m([0.02, h + 0.135 + y, 0.058]), m([0.075, h + 0.125 + y, 0.02]), 0.008, 0.008, 0.008)),
      ]),
      ellipsoid(`shin${s}`, m(add(b.knee, [0, 0.003, 0.018])), [0.027, 0.029, 0.024], 0.014),
    ]),
    ...(big ? [] : [ellipsoid('spine', [0, h + 0.068, 0.112], [0.007, 0.009, 0.012], 0.008, [0, 0, 0], true)]),
    ...armShapes(b, limbs),
    ...legShapes(b, limbs),
    capsule('hips', [0, h, -0.02], TAIL[0], 0.04, 0.026, 0.02),
    ...TAIL.map((p, i) => capsule(`tail${i}`, p, TAIL[i + 1] ?? END, 0.024 - i * 0.0032, 0.0208 - i * 0.0032, 0.01)),
  ];
  const [field, headField, jawField] = [fieldOf(body), fieldOf(head), fieldOf(jaw)];
  const charts: Chart[] = [
    ...sculpt(body, { piece: 'body', cell: 0.0082, tris: big ? 1580 : 1700, soft: 0.02 }),
    ...sculpt(head, { piece: 'face', cell: 0.024 * H.size + 0.0004, tris: big ? 560 : 800, soft: 0.012, density: 1.7 }),
    ...sculpt(jaw, { piece: 'face', cell: 0.034 * H.size, tris: 170, soft: 0.012, density: 1.4 }),
    ball(P(0, -0.225, 0.13), 0.13 * H.size, [0, 0, 1], [['head', 1]], 'gum', { seg: 7, rings: 4 }),
    // arrow head of the tail
    spike(add(END, [-0.006, -0.02, 0.002]), add(END, [0.022, 0.085, 0.0]), 0.034, [['tail4', 1]], 'claw', { sides: 4, flat: 0.35 }),
  ];
  const W = [['hips', 1]] as const;
  const wing = big
    ? { root: [0.05, 0.63, -0.055], elbow: [0.15, 0.71, -0.11], wrist: [0.235, 0.87, -0.1], tips: [[0.37, 0.45, -0.12], [0.285, 0.47, -0.15], [0.2, 0.5, -0.155]], trail: [0.075, 0.5, -0.07], r: 0.0125, thumb: 0.045, claws: 0.02 }
    : { root: [0.045, 0.56, -0.05], elbow: [0.13, 0.62, -0.1], wrist: [0.215, 0.73, -0.1], tips: [[0.32, 0.5, -0.115], [0.25, 0.485, -0.135], [0.175, 0.49, -0.135]], trail: [0.065, 0.47, -0.06], r: 0.0105, thumb: 0.035, claws: 0.015 };
  for (const [s, m] of SIDES) {
    charts.push(ball(m(P(0.115, 0.012, 0.243)), 0.063 * H.size, m([0.1, -0.02, 1]), [['head', 1]], 'eye', { seg: 8, rings: 5 }));
    // teeth above and below
    for (let i = 0; i < 5; i++) {
      const a = 0.14 + i * 0.27;
      const at = (r: number, y: number, z: number): V3 => m(P(Math.sin(a) * r, y, 0.12 + Math.cos(a) * z));
      const long = i === 2 ? 0.085 : 0.055;
      charts.push(spike(at(0.125, -0.192, 0.2), at(0.122, -0.2 - long, 0.2), 0.021 * H.size, [['head', 1]], 'tooth', { sides: 4 }));
      charts.push(spike(at(0.112, -0.285, 0.185), at(0.115, -0.28 + long * 0.85, 0.19), 0.02 * H.size, [['jaw', 1]], 'tooth', { sides: 4 }));
    }
    // ears
    charts.push(...sculpt([
      ellipsoid('head', m(P(0.29, 0.03, 0)), mul([0.075, 0.07, 0.04], H.size), 0.03 * H.size),
      ellipsoid('head', m(P(0.42, 0.13, -0.05)), mul([0.17, 0.085, 0.026], H.size), 0.03 * H.size, tilt(m, [0, 0.35, 0.65])),
      capsule('head', m(P(0.48, 0.19, -0.08)), m(P(0.7, 0.4, -0.17)), 0.045 * H.size, 0.006 * H.size, 0.04 * H.size),
      ellipsoid('head', m(P(0.44, 0.145, -0.012)), mul([0.15, 0.05, 0.03], H.size), 0.015 * H.size, tilt(m, [0, 0.35, 0.65]), true),
    ], { piece: 'face', cell: 0.03 * H.size, tris: 90, soft: 0.01 }));
    // horns
    const horn = (pts: V3[], r: number): Chart => sweep(pts.map((p) => m(P(...(p as [number, number, number])))), r * H.size, 0.006 * H.size, 'head', 'horn', 6, 1.2);
    if (big) {
      charts.push(horn([[0.13, 0.42, 0.08], [0.22, 0.56, 0.04], [0.29, 0.74, 0.0], [0.27, 0.92, 0.0], [0.2, 1.05, 0.05]], 0.07));
      charts.push(horn([[0.2, 0.36, -0.1], [0.32, 0.47, -0.17], [0.42, 0.62, -0.2], [0.43, 0.76, -0.17]], 0.052));
    } else charts.push(horn([[0.15, 0.4, 0.08], [0.215, 0.54, 0.05], [0.235, 0.69, 0.045], [0.195, 0.83, 0.085]], 0.07));
    const claws = { size: big ? 0.125 : 0.125, thick: big ? 0.0125 : 0.0115, claw: 0.02, tris: big ? 160 : 190 };
    charts.push(...hand(s, m, b.wrist, { ...claws, curl: 0.45, dir: [0.03, -0.95, 0.3] }));
    charts.push(...foot(s, m, b.ankle, { length: big ? 0.16 : 0.15, width: big ? 0.085 : 0.08, toes: 4, thick: 0.02, ankle: 0.027, claw: 0.02, out: 0.3, tris: big ? 140 : 170 }));
    charts.push(...batWing(m, { arm: `wing${s}`, tip: `wingtip${s}`, ...(wing as unknown as { root: V3; elbow: V3; wrist: V3; tips: V3[]; trail: V3; r: number; thumb: number; claws: number }), scallop: 0.26, tris: 130 }));
    // flame held over the palm, folded away until the spell is cast
    if (big || s === 'R') {
      const at = m(add(b.wrist, [-0.035, -0.105, 0.045]));
      const F = [[`flame${s}`, 1]] as const;
      const R = big ? 0.045 : 0.05;
      charts.push(ball(at, R, [0, 0, 1], F, 'fire', { seg: 7, rings: 4 }));
      for (let i = 0; i < 9; i++) {
        const a = i * 2.4;
        const o: V3 = [Math.cos(a) * R * 0.62, 0.012 * (i % 3), Math.sin(a) * R * 0.62];
        // flames stream away from the fingers when the hand points forwards
        charts.push(spike(add(at, o), add(at, [o[0] * 0.9, -0.085 - (i % 3) * 0.04, o[2] * 0.9 + 0.03]), R * 0.52, F, 'fire', { sides: 4, steps: 2, bend: [o[0] * 0.4, 0, 0], tint: (i * 0.37) % 1 }));
      }
    }
    if (big) {
      // spiked bracers
      const [F, d] = [[[`forearm${s}`, 1]] as const, norm(add(b.wrist, mul(b.elbow, -1)))];
      charts.push(tube([0.32, 0.38, 0.88, 0.94].map((t, i) => ({ at: m(mix3(b.elbow, b.wrist, t)), r: [0.034, 0.037, 0.029, 0.026][i], skin: F })), 9, { piece: 'leather' }));
      for (const [t, a] of [[0.42, 0.2], [0.6, 0.5], [0.78, 0.1], [0.45, 1.7], [0.63, 1.5], [0.8, 1.8], [0.55, -1.0], [0.75, -0.9]]) {
        const o: V3 = [Math.cos(a), 0, -Math.sin(a)];
        const c = mix3(b.elbow, b.wrist, t);
        charts.push(spike(m(add(c, mul(o, 0.026))), m(add(add(c, mul(o, 0.068)), mul(d, -0.012))), 0.0095, F, 'claw', { sides: 4 }));
      }
      // black thorns along the shoulders
      for (let i = 0; i < 4; i++) charts.push(spike(m([0.075 + i * 0.026, 0.69 - i * 0.008, -0.012]), m([0.085 + i * 0.034, 0.728 - i * 0.01, -0.035]), 0.01, [[i > 1 ? `arm${s}` : 'chest', 1]], 'claw', { sides: 4 }));
    }
  }
  const cy = h + 0.022;
  charts.push(...skirt({ piece: 'cloth', top: { y: cy, z: 0.004, rx: 0.086, rz: 0.068 }, bottom: { y: h - 0.095, z: 0.0, rx: 0.108, rz: 0.086 }, jag: 0.035, cols: 18, rows: 3, follow: 0.55, longer: (a) => 0.06 * Math.max(0, Math.cos(a)) ** 2 }));
  charts.push(...skirt({ piece: 'cloth', top: { y: cy + 0.004, z: 0.004, rx: 0.089, rz: 0.071 }, bottom: { y: h - 0.03, z: 0.002, rx: 0.103, rz: 0.083 }, jag: 0.02, cols: 14, rows: 2, follow: 0.3, seed: 8 }));
  const belt = (y: number, tilt: number, r: number): Chart => sweep(Array.from({ length: 13 }, (_, i): V3 => { const a = (i / 12) * Math.PI * 2; return [Math.sin(a) * 0.09, y + tilt * Math.sin(a), 0.004 + Math.cos(a) * 0.072]; }), r, r, 'hips', 'leather', 5);
  charts.push(belt(cy, 0, 0.0065));
  if (big) {
    charts.push(belt(cy - 0.012, 0.014, 0.0065));
    for (const [a, l] of [[-0.75, 0.05], [-0.45, 0.04], [0.4, 0.045], [0.7, 0.055], [1.1, 0.04]]) {
      const c: V3 = [Math.sin(a) * 0.097, cy - 0.014, 0.004 + Math.cos(a) * 0.08];
      charts.push(tube([[0, 0.0055], [0.2, 0.003], [0.8, 0.003], [1, 0.0055]].map(([t, r]) => ({ at: add(c, [0, -t * l, 0]), r, skin: W })), 4, { piece: 'bone', density: 0.8 }));
    }
  }

  const src: CreatureSource = {
    id: big ? 'greater_imp' : 'imp',
    height: big ? 1.2 : 0.8,
    far: ['skin'],
    bones: [
      ...bipedBones(b), ...chain('tail', 'hips', TAIL), ...pairBones('wing', 'chest', wing.root as unknown as V3), ...pairBones('wingtip', 'wing*', wing.wrist as unknown as V3),
      ...pairBones('flame', 'hand*', add(b.wrist, [-0.035, -0.105, 0.045])),
    ],
    charts,
    occluders: [field, headField, jawField],
    aoReach: 0.075,
    glow: [1.9, 0.62, 0.08],
    paint: ({ piece, p, uv }) => {
      if (piece === 'cloth') return clothTexel(p, [0.33, 0.27, 0.19], [0.17, 0.13, 0.09], uv);
      if (piece === 'leather') return leatherTexel(p, [0.25, 0.17, 0.11]);
      if (piece === 'bone') return { c: mul([0.72, 0.65, 0.5], 0.7 + 0.5 * fbm(p[0] * 60, p[1] * 60, p[2] * 60, 2)), rough: 0.7 };
      if (piece === 'horn') {
        const ring = 0.5 + 0.5 * Math.sin(p[1] * (big ? 300 : 260));
        return { c: mul([0.27, 0.2, 0.17], 0.55 + ring * 0.6), rough: 0.6, h: ring * 0.0012 };
      }
      const red: V3 = big ? [0.3, 0.095, 0.08] : [0.42, 0.14, 0.11];
      const t = skinTexel(p, red, big ? [0.27, 0.085, 0.07] : [0.37, 0.125, 0.1], 2.2);
      if (piece === 'wing') return { ...t, c: mul(t.c, 0.72) };
      if (piece === 'wingbone') return { ...t, c: mul(t.c, 0.6) };
      let c = t.c;
      if (big) c = mix3(c, [0.085, 0.045, 0.045], smooth(0.46, 0.6, fbm(p[0] * 26, p[1] * 26, p[2] * 26, 3)) * smooth(b.shoulder[1] - 0.06, b.shoulder[1] + 0.03, p[1]) * smooth(0.06, 0.0, p[2] - (p[1] > 0.7 ? 0.02 : 0)) * 0.9);
      // dark hands, feet and tail end
      const limb = Math.max(smooth(0.45, 0.3, p[1]) * smooth(0.14, 0.18, Math.abs(p[0])), smooth(0.12, 0.02, p[1]), smooth(-0.15, -0.33, p[2]));
      c = mix3(c, mul(c, 0.42), limb);
      const hot = cracksAt(p, 0.075, 0.075) * smooth(0.5, 0.62, fbm(p[0] * 7, p[1] * 7, p[2] * 7, 2)) * (big ? 1 : 0.6);
      if (piece !== 'face') return { ...t, c: mix3(c, [1, 0.45, 0.1], hot), glow: hot };
      const s = faceTint(H, p, { ...t, c }, [0.2, 0.04, 0.035]);
      const wart = smooth(0.62, 0.72, fbm(p[0] * 60 / H.size * 0.27, p[1] * 60 / H.size * 0.27, p[2] * 60 / H.size * 0.27, 2));
      return { ...s, c: mul(s.c, 1 - wart * 0.35), h: (s.h ?? 0) + wart * 0.0015 };
    },
    swatches: {
      claw: hornSwatch([0.2, 0.12, 0.1], [0.07, 0.05, 0.05]),
      tooth: hornSwatch([0.6, 0.5, 0.33], [0.9, 0.84, 0.68]),
      gum: () => ({ c: [0.09, 0.02, 0.02], rough: 0.7 }),
      fire: (u, v) => ({ c: mix3([1, 0.72, 0.25], [0.9, 0.22, 0.03], v), rough: 1, glow: 0.95 - v * (0.55 + 0.3 * u) }),
      eye: (_, v) => ({ c: v < 0.1 ? [0.35, 0.12, 0.01] : v < 0.42 ? [1, 0.78, 0.15] : [0.5, 0.28, 0.06], rough: 0.2, glow: v < 0.1 ? 0.15 : v < 0.42 ? 0.6 : 0.12 }),
    },
  };
  return scaled(src, big ? 1.2 : 0.8);
}

export const lesserImp = imp(false);
export const greaterImp = imp(true);
