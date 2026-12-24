/** Sói quỷ: gaunt wolves with a high mane. One is violet, bridled in horned steel; the night pack is blue-black, shaggier, with eyes of cold fire. */
import type { CreatureSource, Texel } from '../lib/creature/bake.ts';
import { add, capsule, ellipsoid, fbm, fieldOf, mix3, mul, sculpt, smooth, spike, tube, type Chart, type Shape, type V3 } from '../lib/creature/sculpt.ts';
import { blend, cells, eyeSwatch, furTexel, hornSwatch, ironTexel, plateOver, tufts } from '../lib/creature/kit.ts';
import { sweep } from '../lib/creature/face.ts';
import { beastHead, paws, pointedEar, quadBones, quadLegs, type Quad } from '../lib/creature/quad.ts';

export interface WolfLook {
  readonly id: string;
  readonly light: V3;
  readonly dark: V3;
  readonly legs: V3;
  readonly glow: V3;
  /** Colour of a glowing crack in daylight. */
  readonly crack: V3;
  readonly iris: V3;
  /** How much of the body is cracked, 0..1. */
  readonly cracked: number;
  /** Length of the coat against the plain one. */
  readonly shaggy: number;
  /** Steel harness with two great horns over the shoulders. */
  readonly harness?: boolean;
}

const head = beastHead({ at: [0, 0.79, 0.45], size: 0.34, long: 0.4, wide: 0.1, skull: 0.19, teeth: 0.13, eye: 0.034 });

export const WOLF: Quad = {
  hips: [0, 0.67, -0.24], spine: [0, 0.68, -0.08], chest: [0, 0.68, 0.1], neck: [0, 0.71, 0.27], head: [0, 0.78, 0.4], jaw: head.jawAt,
  shoulder: [0.085, 0.65, 0.23], elbow: [0.105, 0.46, 0.15], wrist: [0.1, 0.07, 0.245],
  hip: [0.075, 0.66, -0.25], knee: [0.105, 0.47, -0.16], hock: [0.1, 0.245, -0.36], toe: [0.1, 0.065, -0.315],
  tail: [[0, 0.7, -0.36], [0, 0.6, -0.43], [0, 0.48, -0.475], [0, 0.36, -0.5]],
};

export function wolf(look: WolfLook): CreatureSource {
  const body: Shape[] = [
    ellipsoid('chest', [0, 0.665, 0.13], [0.125, 0.175, 0.2], 0.04),
    ellipsoid('spine', [0, 0.69, -0.07], [0.098, 0.115, 0.22], 0.09),
    ellipsoid('hips', [0, 0.68, -0.25], [0.095, 0.1, 0.13], 0.07),
    capsule('neck', [0, 0.72, 0.2], [0, 0.785, 0.4], 0.135, 0.105, 0.07),
    ellipsoid('neck', [0, 0.69, 0.32], [0.09, 0.12, 0.1], 0.06),
    ...quadLegs(WOLF, { front: [0.064, 0.05, 0.03], blade: [0.05, 0.14, 0.088], hind: [0.075, 0.05, 0.026, 0.023], haunch: [0.056, 0.15, 0.105], k: 0.035 }),
    capsule('tail0', [0, 0.71, -0.33], [0, 0.6, -0.43], 0.038, 0.04, 0.04),
    capsule('tail1', [0, 0.6, -0.43], [0, 0.48, -0.475], 0.042, 0.046, 0.02),
    capsule('tail2', [0, 0.48, -0.475], [0, 0.36, -0.5], 0.046, 0.036, 0.02),
    capsule('tail3', [0, 0.36, -0.5], [0, 0.27, -0.51], 0.034, 0.012, 0.02),
  ];
  const shag = (x: number, y: number, z: number): number => (fbm(x * 24, y * 24 + 4, z * 13, 3) - 0.5) * 0.022 * smooth(0.36, 0.55, y);
  const field = fieldOf(body, shag);
  const headField = fieldOf(head.head);
  const flowAt = (p: V3): V3 => (p[1] < 0.42 && p[2] > -0.4 ? [0, -1, -0.2] : p[2] < -0.36 ? [0, -1, -0.35] : [0, -0.35, -1]);
  const charts: Chart[] = [
    ...sculpt(body, { piece: 'body', cell: 0.012, tris: look.harness ? 1800 : 2300, soft: 0.022, bump: shag }),
    ...sculpt(head.head, { piece: 'head', cell: 0.0062, tris: 900, soft: 0.02, density: 1.5 }),
    ...sculpt(head.jaw, { piece: 'jaw', cell: 0.0062, tris: 200, soft: 0.02, density: 1.2 }),
    ...paws(WOLF, { length: 0.15, width: 0.09, toes: 4, thick: 0.0235, claw: 0.03 + 0.012 * look.shaggy, ankle: 0.026, out: 0.06, tris: 170 }),
    ...head.parts,
    ...[1, -1].flatMap((s) => pointedEar(head, 0.34, s, { at: [0.125, 0.13, -0.04], tip: [0.205, 0.47, -0.05], wide: 0.135 })),
    // mane and back
    ...tufts({
      field, shapes: body, count: 230, seed: 31, soft: 0.022,
      from: (r) => {
        const z = -0.32 + r() * 0.72;
        const a = (r() - 0.5) * 2.6 * (0.5 + 0.5 * r());
        const c: V3 = [0, 0.68 + smooth(0.2, 0.4, z) * 0.07, z];
        return { from: add(c, [Math.sin(a) * 0.5, Math.cos(a) * 0.5, 0]), to: c };
      },
      hair: (p, n, r) => {
        const crest = smooth(0.1, 0, Math.abs(p[0])) * smooth(-0.2, 0.1, p[2]);
        const neck = smooth(0.05, 0.22, p[2]);
        return { dir: add([0, 0.1 * crest - 0.25, -1], mul(n, 0.4 + 0.75 * crest)), length: look.shaggy * (0.045 + r() * 0.035) * (0.8 + 0.8 * crest + 0.35 * neck), width: 0.017 * (0.6 + 0.4 * look.shaggy) };
      },
    }),
    // ruff under the neck and behind the jaw
    ...tufts({
      field, shapes: body, count: 75, seed: 7, soft: 0.022,
      from: (r) => {
        const a = (r() - 0.5) * 2.4;
        const z = 0.2 + r() * 0.22;
        return { from: [Math.sin(a) * 0.5, 0.7 - Math.cos(a) * 0.5, z], to: [0, 0.72, z] };
      },
      hair: (_, n, r) => ({ dir: add([0, -1, -0.45], mul(n, 0.5)), length: look.shaggy * (0.06 + r() * 0.045), width: 0.018 }),
    }),
    // bushy tail
    ...tufts({
      field, shapes: body, count: 80, seed: 12, soft: 0.02,
      from: (r) => {
        const y = 0.28 + r() * 0.36;
        const a = r() * Math.PI * 2;
        const c: V3 = [0, y, -0.505 + smooth(0.4, 0.7, y) * 0.12];
        return { from: add(c, [Math.sin(a) * 0.2, 0, Math.cos(a) * 0.2]), to: c };
      },
      hair: (_, n, r) => ({ dir: add([0, -1, -0.25], mul(n, 0.45)), length: look.shaggy * (0.065 + r() * 0.04), width: 0.018 }),
    }),
    // cheeks
    ...tufts({
      field: headField, shapes: head.head, count: 34, seed: 5, soft: 0.02,
      from: (r) => {
        const side = r() < 0.5 ? 1 : -1;
        return { from: head.P(side * 0.6, -0.16 + r() * 0.2, -0.08 + r() * 0.12), to: head.P(0, -0.05, 0) };
      },
      hair: (_, n, r) => ({ dir: add([0, -0.5, -1], mul(n, 0.45)), length: 0.05 + r() * 0.025, width: 0.014 }),
    }),
  ];
  if (look.harness) {
    // girth plates, a yoke, and two horns curving up and forwards
    for (const [i, z] of [0.2, 0.125, 0.05].entries()) charts.push(plateOver(field, body, { z, y: 0.66, from: -1.75 + i * 0.15, to: 1.75 - i * 0.15, w: 0.044, lift: 0.014 + (i % 2) * 0.006, slant: -0.012 }));
    for (const d of [1, -1]) {
      const at = (x: number, y: number, z: number): V3 => [d * x, y, z];
      charts.push(sweep([at(0.09, 0.81, 0.13), at(0.2, 0.88, 0.09), at(0.3, 0.93, 0.13), at(0.33, 0.975, 0.25), at(0.27, 0.985, 0.37)], 0.034, 0.004, 'chest', 'steelHorn', 7, 1.2));
      charts.push(sweep([at(0.135, 0.72, 0.17), at(0.23, 0.73, 0.15), at(0.29, 0.78, 0.2), at(0.3, 0.83, 0.29)], 0.024, 0.003, 'chest', 'steelHorn', 6, 1.2));
      const F = [[d > 0 ? 'forearmL' : 'forearmR', 1]] as const;
      charts.push(tube([[0.3, 0.041], [0.36, 0.046], [0.62, 0.038], [0.7, 0.043]].map(([t, r]) => { const c = mix3(WOLF.elbow, WOLF.wrist, t); return { at: at(c[0], c[1], c[2]), r, skin: F }; }), 7, { piece: 'steel', density: 0.9 }));
    }
    for (const z of [0.2, 0.125, 0.05]) charts.push(spike([0, 0.82, z], [0, 0.92, z - 0.03], 0.019, [['chest', 1]], 'stud', { sides: 4 }));
  }
  const crackAt = (p: V3): number => {
    const w = (o: number): number => (fbm(p[0] * 9 + o, p[1] * 9, p[2] * 9, 3) - 0.5) * 1.1;
    const { edge } = cells(p[0] * 6 + w(1), p[1] * 6 + w(5), p[2] * 6 + w(9));
    const zone = smooth(0.62 - 0.14 * look.cracked, 0.7 - 0.14 * look.cracked, fbm(p[0] * 5 + 7, p[1] * 5 + 2, p[2] * 5 + 4, 2)) * smooth(0.3, 0.42, p[1]) * smooth(-0.42, -0.3, p[2]);
    return zone * smooth(0.04, 0.008, edge);
  };
  return {
    id: look.id,
    height: 1,
    far: ['skin'],
    bones: quadBones(WOLF),
    charts,
    occluders: [field, headField, fieldOf(head.jaw)],
    aoReach: 0.09,
    glow: look.glow,
    paint: ({ piece, p, n }) => {
      if (piece === 'steel' || piece === 'steelHorn') {
        const f = fbm(p[0] * 26, p[1] * 26, p[2] * 26, 4);
        return { ...ironTexel(p, 0.1), c: mul([0.38, 0.4, 0.47], 0.35 + 1.1 * f), rough: 0.38 };
      }
      const onHead = piece === 'head' || piece === 'jaw';
      const under = smooth(-0.1, -0.7, n[1]) * smooth(0.5, 0.6, p[1]);
      const legs = Math.max(smooth(0.46, 0.3, p[1]), piece === 'paw' ? 1 : 0) * smooth(-0.44, -0.4, p[2]);
      const light = mix3(mix3(look.light, mul(look.light, 1.25), under), look.legs, legs);
      let t: Texel = furTexel(p, n, onHead ? [0, 0.15, -1] : flowAt(p), light, mix3(look.dark, mul(look.legs, 0.45), legs * 0.7), onHead ? 300 : 210);
      const back = smooth(0.7, 0.82, p[1]) * (onHead ? 0 : 1);
      t = { ...t, c: mul(t.c, 1 - back * 0.3) };
      if (onHead) {
        const k = head.marks(p, n, piece === 'jaw');
        const q = head.local(p);
        // paler muzzle sides and brow spots
        t = { ...t, c: mul(t.c, 1 + 0.3 * k.muzzle * smooth(0.03, -0.05, q[1]) + 0.35 * smooth(0.05, 0.02, Math.hypot(Math.abs(q[0]) - 0.075, q[1] - 0.13, q[2] - 0.2))) };
        t = blend(t, { c: mul([0.4, 0.13, 0.13], 0.8 + 0.4 * fbm(p[0] * 60, p[1] * 60, p[2] * 90, 2)), rough: 0.35 }, k.mouth);
        t = blend(t, { c: [0.05, 0.045, 0.045], rough: 0.35, h: 0.0005 }, k.nose);
        t = { ...t, c: mul(t.c, 1 - 0.8 * k.socket) };
        if (k.mouth > 0.3 || k.nose > 0.3) return t;
      }
      const hot = crackAt(p) * (piece === 'jaw' ? 0 : piece === 'head' ? smooth(-0.02, 0.05, head.local(p)[1]) : 1);
      if (hot > 0.02) t = { ...blend(t, { c: look.crack, rough: 0.5, h: -0.002 }, hot), glow: hot * hot };
      return t;
    },
    swatches: {
      claw: hornSwatch([0.13, 0.12, 0.11], [0.32, 0.29, 0.26]),
      stud: (u, v) => ({ c: mul(mix3([0.2, 0.21, 0.24], [0.6, 0.62, 0.68], v), 0.85 + u * 0.2), rough: 0.35, metal: 0.6 }),
      tooth: (u, v) => ({ c: mul(mix3([0.66, 0.53, 0.34], [0.93, 0.88, 0.74], smooth(0, 0.5, v)), 0.9 + u * 0.12), rough: 0.3 }),
      tuft: (u, v) => ({ c: mul(mix3(mul(look.dark, 1.1), look.light, 0.15 + v * 0.55), 0.7 + u * 0.55), rough: 0.95 }),
      ear: (u, v) => ({ c: mul(mix3(look.light, look.dark, v * 0.7), 0.8 + u * 0.3), rough: 0.95 }),
      earIn: (_, v) => ({ c: mix3([0.17, 0.12, 0.11], [0.33, 0.26, 0.23], v), rough: 0.9 }),
      eye: (u, v) => ({ ...eyeSwatch([0.03, 0.02, 0], look.iris, [0.1, 0.07, 0.05], 0.17, 0.42)(u, v), glow: v > 0.17 && v < 0.42 ? 0.6 : 0 }),
    },
  };
}

export const direWolf = wolf({
  id: 'dire_wolf', light: [0.42, 0.36, 0.5], dark: [0.12, 0.09, 0.17], legs: [0.3, 0.23, 0.38],
  glow: [1.6, 0.25, 0.4], crack: [0.9, 0.3, 0.45], iris: [1, 0.2, 0.25], cracked: 0, shaggy: 0.9, harness: true,
});
export const direWolf2 = wolf({
  id: 'dire_wolf_2', light: [0.3, 0.37, 0.56], dark: [0.05, 0.06, 0.11], legs: [0.13, 0.15, 0.24],
  glow: [0.25, 0.75, 1.6], crack: [0.45, 0.72, 0.98], iris: [0.6, 0.88, 1], cracked: 0.35, shaggy: 1.55,
});
