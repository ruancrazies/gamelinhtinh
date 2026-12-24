/** Chimera: golden winged lion and black goat side by side on one body, a green serpent for a tail. Sculpted one metre to the top of the snake. */
import type { CreatureSource, Texel } from '../lib/creature/bake.ts';
import { sweep } from '../lib/creature/face.ts';
import { eyeSwatch, furTexel, hornSwatch, scaleTexel, tufts } from '../lib/creature/kit.ts';
import { inMane, lionBeard, lionBody, lionFace, lionHead, lionQuad, lionWingBones, lionWings, mane, maneShapes } from '../lib/creature/lion.ts';
import { beastHead, fireSwatch, flames, headTint, paws, pointedEar, quadBones, scaled } from '../lib/creature/quad.ts';
import { add, capsule, fbm, fieldOf, mix3, mul, sculpt, smooth, spike, tube, type Chart, type Shape, type V3 } from '../lib/creature/sculpt.ts';

const lion = lionHead([-0.068, 0.605, 0.355], 0.385, { yaw: -0.12 });
const GS = 0.3;
const goat = beastHead({ at: [0.17, 0.655, 0.32], size: GS, yaw: 0.24, pitch: 0.42, bone: 'headG', jawBone: 'jawG', long: 0.4, wide: 0.1, skull: 0.165, tall: 0.17, teeth: 0.045, molars: 2, snout: 1.1, eye: 0.034, eyeAt: [0.125, 0.045, 0.14], frown: 0.8 });
const SS = 0.17;
const snake = beastHead({ at: [0, 0.945, -0.275], size: SS, pitch: 0.3, bone: 'snake', jawBone: 'jawS', long: 0.34, wide: 0.17, skull: 0.24, tall: 0.15, teeth: 0.24, molars: 1, snout: 0.5, eye: 0.045, eyeAt: [0.17, 0.07, 0.16], frown: 0.9 });
const TAIL: V3[] = [[0, 0.53, -0.405], [0, 0.6, -0.5], [0, 0.7, -0.57], [0, 0.81, -0.585], [0, 0.905, -0.54], [0, 0.96, -0.455], [0, 0.968, -0.37]];
const q = lionQuad(lion.jawAt, TAIL);
const body: Shape[] = [
  ...lionBody(q), ...maneShapes(-0.045),
  capsule('neckG', [0.07, 0.6, 0.16], [0.16, 0.65, 0.3], 0.1, 0.072, 0.05),
];
const [field, lionField, goatField] = [fieldOf(body), fieldOf(lion.head), fieldOf(goat.head)];
const inLion = [...mane(field, body, 62, -0.045), ...lionBeard(lion, 0.385, lionField, 40)];
const charts: Chart[] = [
  ...sculpt(body, { piece: 'body', cell: 0.0122, tris: 800, soft: 0.03 }),
  ...sculpt(lion.head, { piece: 'lion', cell: 0.0076, tris: 600, soft: 0.02, density: 1.5 }),
  ...sculpt(lion.jaw, { piece: 'lionJaw', cell: 0.0084, tris: 120, soft: 0.02, density: 1.2 }),
  ...sculpt(goat.head, { piece: 'goat', cell: 0.0066, tris: 370, soft: 0.02, density: 1.4 }),
  ...sculpt(goat.jaw, { piece: 'goatJaw', cell: 0.0072, tris: 90, soft: 0.02, density: 1.2 }),
  ...sculpt(snake.head, { piece: 'snake', cell: 0.0048, tris: 270, soft: 0.02, density: 1.8 }),
  ...sculpt(snake.jaw, { piece: 'snakeJaw', cell: 0.0048, tris: 90, soft: 0.02, density: 1.4 }),
  ...paws(q, { length: 0.165, width: 0.108, toes: 4, thick: 0.028, claw: 0.024, ankle: 0.036, out: 0.08, tris: 120 }),
  ...lion.parts, ...goat.parts, ...snake.parts,
  ...[1, -1].flatMap((d) => pointedEar(goat, GS, d, { at: [0.14, 0.09, -0.02], tip: [0.42, 0.06, -0.09], wide: 0.09, bone: 'headG' })),
  ...inLion,
  ...lionWings(),
  // locks filling the gap between the two necks
  ...tufts({
    field, shapes: body, count: 34, seed: 31, soft: 0.03,
    from: (r) => { const a = -0.9 + r() * 2.6; const c: V3 = [0.03 + r() * 0.05, 0.56 + r() * 0.05, 0.24]; return { from: add(c, [0, Math.sin(a) * 0.5, Math.cos(a) * 0.5]), to: c }; },
    hair: (_, n, r) => ({ dir: add([0.1, -0.85, 0.05], mul(n, 0.45)), length: 0.1 + r() * 0.05, width: 0.032 }),
  }),
  // black locks on the goat's neck
  ...tufts({
    field, shapes: body, count: 28, seed: 19, soft: 0.03, swatch: 'black',
    from: (r) => { const t = r(); const a = r() * 6.28; const c = add([0.07, 0.6, 0.16], mul([0.09, 0.05, 0.14], 0.4 + t * 0.6)); return { from: add(c, [0.15 + Math.sin(a) * 0.4, Math.cos(a) * 0.4, 0]), to: c }; },
    hair: (p, n, r) => (p[0] < 0.1 ? null : { dir: add([0.1, -0.9, -0.45], mul(n, 0.4)), length: 0.065 + r() * 0.04, width: 0.021 }),
  }),
  // shaggy hind legs
  ...tufts({
    field, shapes: body, count: 26, seed: 23, soft: 0.02, swatch: 'black',
    from: (r) => { const d = r() < 0.5 ? 1 : -1; const y = 0.14 + r() * 0.3; const a = r() * 6.28; const c: V3 = [d * 0.107, y, y > 0.33 ? -0.26 : -0.4 + (y - 0.17) * 0.9]; return { from: add(c, [Math.sin(a) * 0.3, 0, Math.cos(a) * 0.3]), to: c }; },
    hair: (p, n, r) => (p[2] > -0.12 ? null : { dir: add([0, -1, -0.25], mul(n, 0.35)), length: 0.05 + r() * 0.035, width: 0.017 }),
  }),
  ...flames('spit', lion.P(0, -0.15, 0.3), [-0.14, -0.1, 1], 0.2, 9, 40, 0.3),
];
// goat's horns sweep up and back; beard
for (const d of [1, -1]) {
  const pts = ([[0.065, 0.15, 0.02], [0.1, 0.36, 0.0], [0.15, 0.58, -0.1], [0.2, 0.74, -0.28], [0.235, 0.78, -0.5], [0.255, 0.72, -0.7]] as const).map(([x, y, z]) => goat.P(d * x, y, z));
  charts.push(sweep(pts, 0.021, 0.004, 'headG', 'horn', 7, 1.3));
}
for (let i = 0; i < 9; i++) charts.push(spike(goat.P((i % 3 - 1) * 0.03, -0.215, 0.5 - i * 0.03), goat.P((i % 3 - 1) * 0.04, -0.48 - (i % 2) * 0.06, 0.4 - i * 0.03), 0.011, [['jawG', 1]], 'black', { tint: (i * 0.4) % 1 }));
// serpent: thick at the root, thinnest behind the head
const rings: Array<{ at: V3; r: number; skin: ReadonlyArray<readonly [string, number]> }> = [];
for (let i = 0; i < TAIL.length; i++) {
  const next = TAIL[i + 1] ?? snake.P(0, -0.02, -0.12);
  const w = 0.049 - i * 0.0032;
  rings.push({ at: i ? TAIL[i] : [0, 0.51, -0.36], r: w, skin: i ? [[`tail${i - 1}`, 0.5], [`tail${i}`, 0.5]] : [['tail0', 1]] });
  rings.push({ at: mix3(TAIL[i], next, 0.5), r: w - 0.0016, skin: [[`tail${i}`, 1]] });
}
rings.push({ at: snake.P(0, -0.02, -0.12), r: 0.028, skin: [['snake', 1]] });
charts.push(tube(rings, 9, { piece: 'serpent', density: 1.3 }));
charts.push(spike(snake.P(0, -0.17, 0.4), snake.P(0, -0.2, 0.85), 0.005, [['jawS', 1]], 'tongue', { sides: 3, steps: 2, bend: [0, 0.01, 0] }));

const scales = (p: V3, belly: number): Texel => {
  const t = scaleTexel(p, [0.33, 0.47, 0.27], [0.1, 0.19, 0.12], 0.016);
  const band = smooth(0.52, 0.6, fbm(p[0] * 12, p[1] * 18, p[2] * 18, 2));
  return { ...t, rough: 0.45, c: mix3(mul(t.c, 1 - band * 0.4), [0.66, 0.63, 0.43], belly) };
};

export const chimera: CreatureSource = scaled({
  id: 'chimera',
  height: 2,
  far: ['skin'],
  bones: [
    ...quadBones(q), ...lionWingBones(), { name: 'snake', parent: 'tail6', at: snake.P(0, 0, -0.1) }, { name: 'jawS', parent: 'snake', at: snake.jawAt },
    { name: 'neckG', parent: 'chest', at: [0.08, 0.59, 0.17] }, { name: 'headG', parent: 'neckG', at: goat.P(0, 0, -0.1) }, { name: 'jawG', parent: 'headG', at: goat.jawAt },
    { name: 'spit', parent: 'head', at: lion.P(0, -0.15, 0.3) },
  ],
  charts,
  occluders: [field, lionField, goatField],
  aoReach: 0.09,
  glow: [2, 0.72, 0.1],
  paint: ({ piece, p, n }) => {
    if (piece === 'horn') { const ring = 0.5 + 0.5 * Math.sin((p[1] - p[2] * 0.8) * 420); return { c: mul([0.34, 0.25, 0.18], 0.5 + ring * 0.6), rough: 0.7, h: ring * 0.0018 }; }
    if (piece === 'wing') { const f = fbm(p[0] * 14, p[1] * 14, p[2] * 14, 3); return { c: mul(mix3([0.42, 0.1, 0.075], [0.26, 0.055, 0.05], smooth(0.5, 0.9, p[1])), 0.6 + f * 0.8), rough: 0.6, h: f * 0.002 }; }
    if (piece === 'wingbone') { const f = fbm(p[0] * 50, p[1] * 50, p[2] * 50, 3); return { c: mul([0.27, 0.17, 0.12], 0.7 + f * 0.7), rough: 0.6, h: f * 0.002 }; }
    if (piece === 'serpent') {
      // belly on the inside of the curve
      const inside = p[2] > -0.5 && p[1] > 0.85 ? -n[1] : n[2];
      return scales(p, smooth(0.35, 0.75, inside));
    }
    if (piece === 'snake' || piece === 'snakeJaw') return headTint(snake, scales(p, piece === 'snakeJaw' ? 0.6 : 0), p, n, piece === 'snakeJaw', [0.08, 0.13, 0.08], [0.62, 0.22, 0.24]).t;
    const black = (flow: V3): Texel => furTexel(p, n, flow, [0.2, 0.17, 0.155], [0.05, 0.04, 0.04], 260);
    if (piece === 'goat' || piece === 'goatJaw') return headTint(goat, black([0, 0.2, -1]), p, n, piece === 'goatJaw', [0.05, 0.04, 0.045]).t;
    const onHead = piece === 'lion' || piece === 'lionJaw';
    const hind = onHead ? 0 : smooth(0.4, 0.28, p[1]) * smooth(-0.14, -0.2, p[2]);
    const leg = Math.max(smooth(0.3, 0.1, p[1]), piece === 'paw' ? 1 : 0);
    const under = smooth(-0.1, -0.7, n[1]) * smooth(0.33, 0.42, p[1]);
    const flow: V3 = onHead ? [0, 0.15, -1] : leg > 0.2 ? [0, -1, -0.2] : [0, -0.4, -1];
    const t = furTexel(p, n, flow, mix3([0.72, 0.54, 0.33], [0.8, 0.68, 0.5], under), mix3([0.47, 0.32, 0.18], [0.24, 0.14, 0.095], leg * 0.7), 240);
    let c = mul(t.c, 0.86 + 0.3 * fbm(p[0] * 5, p[1] * 5, p[2] * 5, 3));
    if (hind > 0) c = mix3(c, black(flow).c, hind);
    if (!onHead) {
      const dark = piece === 'body' ? Math.max(inMane(p), smooth(0.1, 0.14, p[0]) * smooth(0.12, 0.2, p[2]) * smooth(0.5, 0.56, p[1])) : 0;
      return { ...t, c: mix3(c, mul([0.3, 0.255, 0.215], 0.6 + 0.8 * fbm(p[0] * 60, p[1] * 14, p[2] * 30, 2)), dark) };
    }
    return lionFace(lion, { ...t, c }, p, n, piece === 'lionJaw', [0.9, 0.82, 0.68], [0.1, 0.055, 0.045]);
  },
  swatches: {
    claw: hornSwatch([0.16, 0.12, 0.1], [0.42, 0.34, 0.26]),
    tooth: hornSwatch([0.62, 0.5, 0.32], [0.93, 0.88, 0.74]),
    tongue: () => ({ c: [0.35, 0.05, 0.08], rough: 0.4 }),
    tuft: (u, v) => ({ c: mul(mix3([0.24, 0.2, 0.165], [0.64, 0.57, 0.48], v), 0.6 + u * 0.55), rough: 0.95 }),
    black: (u, v) => ({ c: mul(mix3([0.05, 0.042, 0.04], [0.17, 0.14, 0.125], v), 0.65 + u * 0.6), rough: 0.95 }),
    ear: (u, v) => ({ c: mul(mix3([0.13, 0.11, 0.1], [0.06, 0.05, 0.05], v), 0.8 + u * 0.3), rough: 0.95 }),
    earIn: (_, v) => ({ c: mix3([0.3, 0.2, 0.18], [0.12, 0.09, 0.085], v), rough: 0.9 }),
    fire: fireSwatch,
    eye: eyeSwatch([0.03, 0.02, 0], [0.92, 0.68, 0.18], [0.14, 0.08, 0.05], 0.15, 0.42),
  },
}, 2);
