/** Manticore: blood-red lion, ash-grey mane, ember-coloured wings and a scorpion's tail that hurls spikes. Sculpted one metre to the top of the tail. */
import type { CreatureSource } from '../lib/creature/bake.ts';
import { eyeSwatch, furTexel, hornSwatch } from '../lib/creature/kit.ts';
import { inMane, lionBeard, lionBody, lionFace, lionHead, lionQuad, lionWingBones, lionWings, mane, maneShapes } from '../lib/creature/lion.ts';
import { paws, quadBones, scaled } from '../lib/creature/quad.ts';
import { add, capsule, fbm, fieldOf, mix3, mul, norm, rng, sculpt, smooth, spike, sub, tube, type Chart, type Shape, type V3 } from '../lib/creature/sculpt.ts';

const head = lionHead([0, 0.605, 0.36], 0.41);
const TAIL: V3[] = [[0, 0.555, -0.42], [0, 0.575, -0.51], [0, 0.65, -0.575], [0, 0.745, -0.6], [0, 0.835, -0.585], [0, 0.905, -0.53]];
const BULB: V3 = [0, 0.925, -0.45];
const q = lionQuad(head.jawAt, TAIL);
const body: Shape[] = [...lionBody(q), ...maneShapes(), capsule('tail0', [0, 0.54, -0.38], TAIL[1], 0.045, 0.034, 0.04)];
const [field, headField] = [fieldOf(body), fieldOf(head.head)];
const charts: Chart[] = [
  ...sculpt(body, { piece: 'body', cell: 0.0118, tris: 1720, soft: 0.028 }),
  ...sculpt(head.head, { piece: 'head', cell: 0.0076, tris: 930, soft: 0.02, density: 1.5 }),
  ...sculpt(head.jaw, { piece: 'jaw', cell: 0.0078, tris: 170, soft: 0.02, density: 1.2 }),
  ...paws(q, { length: 0.165, width: 0.108, toes: 4, thick: 0.028, claw: 0.024, ankle: 0.036, out: 0.08, tris: 160 }),
  ...head.parts,
  ...mane(field, body, 128),
  ...lionBeard(head, 0.41, headField, 46),
  ...lionWings(),
];
// armoured segments, each flaring over the next
for (let i = 0; i < 5; i++) {
  const [a, c] = [TAIL[i], TAIL[i + 1]];
  const w = 0.047 - i * 0.0035;
  charts.push(tube([[0, 0.62], [0.12, 0.98], [0.55, 0.92], [0.95, 1.14], [1.06, 0.7]].map(([t, k]) => ({ at: add(a, mul(sub(c, a), t)), r: w * k, skin: [[`tail${i}`, 1]] as const })), 8, { piece: 'shell', density: 1 }));
  const back = norm([0, a[2] < -0.55 ? 0.1 : 0.5, -1]);
  charts.push(spike(add(add(a, mul(sub(c, a), 0.8)), mul(back, w * 0.8)), add(add(a, mul(sub(c, a), 1.15)), mul(back, w * 1.75)), 0.013, [[`tail${i}`, 1]], 'spine', { sides: 4 }));
}
const T5 = [['tail5', 1]] as const;
charts.push(tube([[0, 0.022], [0.12, 0.05], [0.45, 0.066], [0.8, 0.055], [1.05, 0.025], [1.12, 0.003]].map(([t, r]) => ({ at: add(TAIL[5], mul(sub(BULB, TAIL[5]), t * 1.35)), r, skin: T5 })), 9, { piece: 'shell', density: 1.1 }));
const c0 = add(TAIL[5], mul(sub(BULB, TAIL[5]), 0.68));
const r = rng(3);
for (let i = 0; i < 17; i++) {
  const y = 1 - (i + 0.5) / 8.5;
  const a = i * 2.4;
  const s = Math.sqrt(1 - y * y);
  const d = norm([Math.sin(a) * s, y, Math.cos(a) * s]);
  if (d[2] < -0.75) continue;
  charts.push(spike(add(c0, mul(d, 0.045)), add(c0, mul(d, 0.125 + r() * 0.045)), 0.0125, T5, 'spine', { sides: 4, tint: r() }));
}
// the sting itself curves down and forwards
charts.push(spike(add(c0, [0, 0.02, 0.05]), add(c0, [0, -0.075, 0.17]), 0.027, T5, 'spine', { sides: 6, steps: 4, bend: [0, 0.045, 0.02] }));

export const manticore: CreatureSource = scaled({
  id: 'manticore',
  height: 1.8,
  far: ['skin'],
  bones: [...quadBones(q), ...lionWingBones()],
  charts,
  occluders: [field, headField, fieldOf(head.jaw)],
  aoReach: 0.09,
  paint: ({ piece, p, n, uv }) => {
    if (piece === 'shell') {
      const f = fbm(p[0] * 40, p[1] * 40, p[2] * 40, 3);
      const band = 0.5 + 0.5 * Math.sin(uv[1] * 150);
      return { c: mul(mix3([0.36, 0.23, 0.17], [0.13, 0.085, 0.075], f), 0.8 + band * 0.25), rough: 0.38, h: band * 0.0015 + f * 0.002 };
    }
    if (piece === 'wing') {
      const f = fbm(p[0] * 14, p[1] * 14, p[2] * 14, 3);
      const ember = smooth(0.95, 0.5, p[1]);
      return { c: mul(mix3([0.5, 0.1, 0.05], [0.66, 0.24, 0.07], ember), 0.6 + f * 0.75), rough: 0.6, h: f * 0.002 };
    }
    if (piece === 'wingbone') { const f = fbm(p[0] * 50, p[1] * 50, p[2] * 50, 3); return { c: mul([0.2, 0.17, 0.175], 0.7 + f * 0.7), rough: 0.55, h: f * 0.002 }; }
    const onHead = piece === 'head' || piece === 'jaw';
    const leg = Math.max(smooth(0.3, 0.1, p[1]), piece === 'paw' ? 1 : 0);
    const under = smooth(-0.1, -0.7, n[1]) * smooth(0.33, 0.42, p[1]);
    const t = furTexel(p, n, onHead ? [0, 0.15, -1] : leg > 0.2 ? [0, -1, -0.2] : [0, -0.4, -1], mix3([0.47, 0.15, 0.115], [0.62, 0.32, 0.25], under), mix3([0.3, 0.07, 0.055], [0.17, 0.05, 0.05], leg * 0.7), 240);
    const c = mul(t.c, (1 - 0.45 * Math.max(leg, onHead ? 0 : smooth(0.5, 0.64, p[1]))) * 0.9 + 0.3 * fbm(p[0] * 5, p[1] * 5, p[2] * 5, 3));
    if (!onHead) return { ...t, c: mix3(c, mul([0.36, 0.345, 0.35], 0.6 + 0.8 * fbm(p[0] * 60, p[1] * 14, p[2] * 30, 2)), piece === 'body' ? inMane(p) : 0) };
    return lionFace(head, { ...t, c }, p, n, piece === 'jaw', [0.72, 0.5, 0.42], [0.07, 0.035, 0.035]);
  },
  swatches: {
    claw: hornSwatch([0.16, 0.12, 0.1], [0.42, 0.34, 0.26]),
    spine: hornSwatch([0.22, 0.13, 0.1], [0.62, 0.45, 0.3]),
    tooth: hornSwatch([0.62, 0.5, 0.32], [0.93, 0.88, 0.74]),
    tuft: (u, v) => ({ c: mul(mix3([0.27, 0.255, 0.265], [0.74, 0.72, 0.7], v), 0.6 + u * 0.5), rough: 0.95 }),
    eye: eyeSwatch([0.03, 0.02, 0], [0.92, 0.66, 0.2], [0.14, 0.08, 0.05], 0.15, 0.42),
  },
}, 1.8);
