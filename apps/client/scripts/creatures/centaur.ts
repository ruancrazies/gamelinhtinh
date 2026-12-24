/** Centaur chiến binh: exiled archer, scarred torso on a grey-white horse, braids, gilded cuirass, a torn red cape. */
import type { CreatureSource } from '../lib/creature/bake.ts';
import { faceEyes, faceShapes, faceTint } from '../lib/creature/face.ts';
import { both, clothTexel, eyeSwatch, furTexel, hand, headPoint, leatherTexel, loft, pairBones, SIDES, skinTexel, skirt, tufts, woodTexel, type HeadFrame, tilt } from '../lib/creature/kit.ts';
import { hooves, quadBones, quadLegs, type Quad } from '../lib/creature/quad.ts';
import { add, capsule, ellipsoid, fbm, fieldOf, mix3, mul, norm, rng, sculpt, sheet, smooth, spike, tube, type Chart, type Shape, type V3 } from '../lib/creature/sculpt.ts';

const q: Quad = {
  hips: [0, 1.06, -0.5], spine: [0, 1.08, -0.25], chest: [0, 1.08, 0.08], neck: [0, 1.27, 0.23], head: [0, 1.94, 0.27], jaw: [0, 2.0, 0.285],
  shoulder: [0.16, 0.95, 0.21], elbow: [0.175, 0.5, 0.26], wrist: [0.175, 0.14, 0.2],
  hip: [0.14, 0.99, -0.52], knee: [0.17, 0.75, -0.43], hock: [0.17, 0.5, -0.66], toe: [0.17, 0.14, -0.6],
  tail: [[0, 1.17, -0.77], [0, 1.0, -0.88], [0, 0.78, -0.92], [0, 0.56, -0.92]],
};
/** Arms of the human half, left side. */
const A = { shoulder: [0.245, 1.775, 0.215], elbow: [0.345, 1.49, 0.185], wrist: [0.375, 1.235, 0.29] } as const;
const H: HeadFrame = { at: [0, 2.14, 0.29], size: 0.285 };
const { head, jaw } = faceShapes(H, { brow: 1.2, jaw: 1.1, nose: 1.05 });

const horse: Shape[] = [
  capsule('spine', [0, 1.03, -0.42], [0, 1.02, 0.1], 0.225, 0.225, 0.06),
  ellipsoid('spine', [0, 0.93, -0.16], [0.21, 0.19, 0.33], 0.08),
  ellipsoid('hips', [0, 1.06, -0.54], [0.215, 0.215, 0.24], 0.08),
  ellipsoid('chest', [0, 1.02, 0.17], [0.215, 0.27, 0.2], 0.08),
  ...both((_, m) => [ellipsoid('chest', m([0.085, 0.94, 0.33]), [0.1, 0.12, 0.07], 0.05)]),
  capsule('chest', [0, 1.1, 0.19], [0, 1.28, 0.23], 0.21, 0.17, 0.09),
  ...quadLegs(q, { front: [0.105, 0.058, 0.036], blade: [0.09, 0.18, 0.13], hind: [0.13, 0.092, 0.046, 0.036], haunch: [0.125, 0.23, 0.2], k: 0.05 }),
  ...both((s, m) => [
    ellipsoid(`forearm${s}`, m(q.elbow), [0.052, 0.06, 0.052], 0.03),
    ellipsoid(`hand${s}`, m(q.wrist), [0.046, 0.045, 0.05], 0.02),
    ellipsoid(`toe${s}`, m(q.toe), [0.046, 0.045, 0.05], 0.02),
  ]),
];
const torso: Shape[] = [
  capsule('neck', [0, 1.24, 0.23], [0, 1.45, 0.235], 0.155, 0.142, 0.05),
  ellipsoid('neck', [0, 1.65, 0.225], [0.2, 0.185, 0.128], 0.07),
  capsule('neck', [0, 1.74, 0.2], [0, 1.99, 0.265], 0.084, 0.066, 0.06),
  ...both((s, m) => [
    ellipsoid('neck', m([0.095, 1.7, 0.315]), [0.1, 0.066, 0.05], 0.035, tilt(m, [-0.15, 0.25, 0.1])),
    capsule('neck', m([0.05, 1.85, 0.21]), m([0.215, 1.8, 0.21]), 0.055, 0.062, 0.05),
    ...[1.36, 1.44, 1.52].map((y) => ellipsoid('neck', m([0.043, y, 0.358]), [0.038, 0.033, 0.026], 0.018)),
    ellipsoid(`arm${s}U`, m(A.shoulder), [0.082, 0.09, 0.082], 0.04),
    capsule(`arm${s}U`, m(A.shoulder), m(A.elbow), 0.075, 0.053, 0.04),
    capsule(`arm${s}U`, m([0.275, 1.69, 0.21]), m([0.31, 1.6, 0.215]), 0.074, 0.068, 0.04),
    capsule(`fore${s}`, m(A.elbow), m(A.wrist), 0.052, 0.036, 0.03),
    capsule(`fore${s}`, m([0.352, 1.45, 0.2]), m([0.362, 1.37, 0.235]), 0.06, 0.05, 0.03),
  ]),
];
const armor: Shape[] = [
  ellipsoid('neck', [0, 1.64, 0.223], [0.222, 0.19, 0.15], 0.05),
  capsule('neck', [0, 1.42, 0.235], [0, 1.6, 0.23], 0.158, 0.172, 0.06),
  ...both((s, m) => [
    ellipsoid('neck', m([0.1, 1.695, 0.32]), [0.112, 0.078, 0.064], 0.03, tilt(m, [-0.15, 0.25, 0.1])),
    capsule('neck', m([0.1, 1.86, 0.2]), m([0.13, 1.72, 0.32]), 0.035, 0.035, 0.02),
    ellipsoid(`arm${s}U`, m([0.31, 1.7, 0.2]), [0.082, 0.17, 0.13], 0.015, [0, 0, 0], true),
  ]),
  ellipsoid('neck', [0, 1.36, 0.23], [0.4, 0.085, 0.4], 0.01, [0, 0, 0], true),
  ellipsoid('neck', [0, 1.87, 0.33], [0.1, 0.12, 0.14], 0.015, [0, 0, 0], true),
];
const pauldron: Shape[] = [0, 1, 2].map((i) => ellipsoid('armLU', [0.262 + i * 0.026, 1.83 - i * 0.062, 0.215], [0.115, 0.07, 0.118], 0.004, [0, 0, -0.55]));
const [horseField, torsoField, headField, jawField, armorField] = [fieldOf(horse), fieldOf(torso), fieldOf(head), fieldOf(jaw), fieldOf(armor)];

const rename = (c: Chart): Chart => ({ ...c, verts: c.verts.map((v) => ({ ...v, skin: v.skin.map(([b, w]) => [b.replace(/^hand([LR])U$/, 'grip$1'), w] as const) })) });
const charts: Chart[] = [
  ...sculpt(horse, { piece: 'horse', cell: 0.021, tris: 1030, soft: 0.05 }),
  ...sculpt(torso, { piece: 'torso', cell: 0.017, tris: 540, soft: 0.04, density: 1.2 }),
  ...sculpt(head, { piece: 'face', cell: 0.0082, tris: 560, soft: 0.02, density: 1.8 }),
  ...sculpt(jaw, { piece: 'face', cell: 0.01, tris: 125, soft: 0.02, density: 1.5 }),
  ...sculpt(armor, { piece: 'armor', cell: 0.0175, tris: 330, soft: 0.04 }),
  ...sculpt(pauldron, { piece: 'bronze', cell: 0.018, tris: 130, soft: 0.02 }),
  ...faceEyes(H),
  ...hooves(q, 0.15, false, true, 76),
];
for (const [s, m] of SIDES) {
  charts.push(...hand(`${s}U`, m, A.wrist, { size: 0.195, thick: 0.0135, curl: s === 'L' ? 0.9 : 0.4, tris: 130, dir: [0.02, -0.95, 0.3] }).map(rename));
  // laced bracers
  const F = [[`fore${s}`, 1]] as const;
  charts.push(tube([0.3, 0.42, 0.86, 0.95].map((t, i) => ({ at: m(mix3(A.elbow, A.wrist, t)), r: [0.064, 0.063, 0.045, 0.05][i], skin: F })), 9, { piece: 'armor', density: 0.9 }));
}
// belts and straps
const W = [['neck', 1]] as const;
const band = (y: number, tilt: number, rx: number, rz: number, w: number): Chart => loft('leather', Array.from({ length: 13 }, (_, i) => {
  const a = (i / 12) * Math.PI * 2;
  return { at: [Math.sin(a) * rx, y + Math.sin(a) * tilt, 0.232 + Math.cos(a) * rz] as V3, w, h: 0.008, skin: W };
}), [0, 1, 0], { density: 0.8 });
charts.push(band(1.375, 0.012, 0.158, 0.158, 0.026), band(1.315, -0.02, 0.172, 0.174, 0.02));
charts.push(loft('bronze', [-0.03, 0.03].map((x) => ({ at: [x, 1.375, 0.395] as V3, w: 0.032, h: 0.007, skin: W })), [0, 1, 0]));
charts.push(loft('leather', [[-0.2, 1.845, 0.2], [-0.135, 1.785, 0.37], [-0.07, 1.72, 0.412], [0, 1.66, 0.405], [0.07, 1.59, 0.412], [0.14, 1.52, 0.375], [0.205, 1.45, 0.24]].map((at) => ({ at: at as unknown as V3, w: 0.022, h: 0.007, skin: W })), norm([0.55, 0.8, 0]), { density: 0.9 }));
// torn sash from the left shoulder to the right hip, rags over the chest of the horse
charts.push(loft('sash', [[0.17, 1.875, 0.18], [0.14, 1.79, 0.385], [0.075, 1.71, 0.43], [0, 1.62, 0.425], [-0.08, 1.53, 0.42], [-0.18, 1.38, 0.3]].map((at, i) => ({ at: at as unknown as V3, w: 0.045 + (i % 2) * 0.012, h: 0.006, skin: W })), norm([0.6, 0.75, 0]), { density: 0.9 }));
const rag = { top: 'neck', left: 'armL', right: 'armR' };
charts.push(...skirt({ piece: 'sash', top: { y: 1.33, z: 0.23, rx: 0.178, rz: 0.18 }, bottom: { y: 1.06, z: 0.225, rx: 0.262, rz: 0.275 }, jag: 0.07, cols: 18, rows: 3, follow: 0.35, bones: rag, longer: (a) => 0.24 * Math.max(0, Math.cos(a)) ** 3 }));
charts.push(...skirt({ piece: 'leather', top: { y: 1.34, z: 0.23, rx: 0.183, rz: 0.186 }, bottom: { y: 1.17, z: 0.226, rx: 0.25, rz: 0.262 }, jag: 0.035, cols: 14, rows: 2, follow: 0.25, seed: 8, bones: rag }));
// cape from both shoulders down over the back of the horse
const drape: ReadonlyArray<readonly [y: number, z: number, half: number, onHorse: number]> = [[1.87, 0.13, 0.17, 0], [1.72, 0.03, 0.235, 0], [1.52, -0.07, 0.27, 0.3], [1.355, -0.22, 0.29, 0.8], [1.33, -0.42, 0.3, 1], [1.33, -0.62, 0.29, 1]];
charts.push(...sheet(drape.map(([y, z, half, k], j) => Array.from({ length: 8 }, (_, i) => {
  const x = (i / 7) * 2 - 1;
  const jag = j === 5 ? ((i * 0.618) % 1) * 0.13 : 0;
  return { p: [x * half, y - Math.abs(x) ** 2.4 * (0.05 + 0.2 * k) + 0.014 * Math.sin(i * 2.3 + j), z + jag - 0.02 * Math.cos(i * 1.9) * (1 - k)] as V3, skin: k >= 1 ? ([['spine', 1]] as const) : k ? ([['neck', 1 - k], ['spine', k]] as const) : W };
})), { piece: 'cape', density: 0.8 }));
// circlet
charts.push(tube(Array.from({ length: 13 }, (_, i) => { const a = (i / 12) * Math.PI * 2; return { at: add(H.at, [Math.sin(a) * 0.092, 0.062, -0.002 + Math.cos(a) * 0.112]), r: 0.0095, skin: [['head', 1]] as const }; }), 4, { piece: 'bronze', density: 0.8 }));
// bow in the left hand, string towards the archer
const g = add(A.wrist, [-0.012, -0.095, 0.035]);
const B = [['gripL', 1]] as const;
const bow = (t: number): V3 => add(g, [0, t * 0.66, 0.05 - 0.26 * t * t + 0.07 * Math.pow(Math.abs(t), 6)]);
charts.push(tube(Array.from({ length: 9 }, (_, i) => { const t = i / 4 - 1; return { at: add(bow(t), [0, 0, -0.05]), r: 0.019 - 0.012 * Math.abs(t) ** 1.5, skin: B }; }), 6, { piece: 'wood', density: 0.9 }));
charts.push(tube([-0.97, 0, 0.97].map((t) => ({ at: add(g, [0, t * 0.66, -0.17]), r: 0.0032, skin: B })), 3, { piece: 'string', density: 0.4 }));
charts.push(tube([-0.09, 0.09].map((y) => ({ at: add(g, [0, y, 0]), r: 0.0235, skin: B })), 7, { piece: 'leather', density: 0.8 }));
// quiver across the back, arrows over the right shoulder
const qa: V3 = [0.06, 1.46, 0.045];
const qb: V3 = [-0.15, 1.93, 0.015];
charts.push(tube([0, 0.04, 0.5, 0.94, 0.96, 1].map((t, i) => ({ at: mix3(qa, qb, t), r: [0.045, 0.056, 0.062, 0.066, 0.075, 0.074][i], skin: W })), 9, { piece: 'armor', density: 0.9 }));
const along = norm(add(qb, mul(qa, -1)));
for (const [x, z, l] of [[0, 0, 0.17], [0.032, 0.014, 0.14], [-0.03, 0.02, 0.15], [0.01, -0.032, 0.155], [-0.022, -0.022, 0.13]] as const) {
  const a = add(qb, [x, -0.02, z]);
  const e = add(a, mul(along, l + 0.02));
  charts.push(tube([a, e].map((at) => ({ at, r: 0.0052, skin: W })), 4, { piece: 'wood', density: 0.6 }));
  for (const k of [-1, 1]) charts.push(spike(add(e, mul(along, -0.075)), add(e, [k * 0.022, 0.002, k * 0.01]), 0.011, W, 'feather', { sides: 3, flat: 0.3, tint: (x * 20 + 1) % 1 }));
}
// long hair with braids, short beard
const r = rng(12);
charts.push(...tufts({
  field: headField, shapes: head, count: 68, seed: 5, soft: 0.02, swatch: 'hair',
  from: (k) => {
    const a = k() * Math.PI * 2;
    const y = k();
    return { from: add(H.at, [Math.sin(a) * 0.4 * (1 - y * 0.75), -0.02 + y * 0.42, Math.cos(a) * 0.4 * (1 - y * 0.75)]), to: add(H.at, [0, 0.03, -0.01]) };
  },
  hair: (p, n, k) => {
    const [y, z] = [(p[1] - H.at[1]) / H.size, (p[2] - H.at[2]) / H.size];
    if (y < (z > 0.12 ? 0.27 : z > 0.02 ? 0.05 : -0.2)) return null;
    return { dir: add([p[0] * 2.5, -0.35 - Math.max(0, 0.25 - y) * 5, -0.75], mul(n, 0.25)), length: 0.08 + k() * 0.05, width: 0.027 };
  },
}));
const strand = (a: V3, c: V3, w: number, bend: V3): void => void charts.push(spike(a, c, w, [['head', 1]], 'hair', { sides: 4, steps: 3, flat: 0.5, bend, tint: r() }));
for (const [, m] of SIDES) for (let i = 0; i < 8; i++) {
  const z = 0.275 - i * 0.022;
  strand(m([0.074 - Math.max(0, i - 4) * 0.016, 2.18, z]), m([0.098 + r() * 0.025 - Math.max(0, i - 4) * 0.022, 1.83 + r() * 0.07, z - 0.045 + r() * 0.03]), 0.03, m([0.035, 0, -0.01]));
}
for (const [, m] of SIDES) {
  charts.push(tube(Array.from({ length: 14 }, (_, i) => ({ at: m([0.083 + 0.003 * i, 2.15 - i * 0.0245, 0.335 + 0.002 * i]), r: i === 13 ? 0.002 : (i % 2 ? 0.0165 : 0.0105) * (1 - i * 0.025), skin: [['head', 1]] as const })), 5, { piece: 'braids', density: 0.8 }));
}
charts.push(...tufts({
  field: jawField, shapes: jaw, count: 34, seed: 6, soft: 0.02, swatch: 'hair',
  from: (k) => { const a = (k() - 0.5) * 2.6; return { from: headPoint(H, [Math.sin(a) * 0.6, -0.62, 0.1 + Math.cos(a) * 0.6]), to: headPoint(H, [Math.sin(a) * 0.1, -0.34, 0.12]) }; },
  hair: (_, n, k) => ({ dir: add([0, -0.8, 0.1], mul(n, 0.4)), length: 0.025 + k() * 0.018, width: 0.011 }),
}));
// tail
for (let i = 0; i < 15; i++) {
  const a = r() * 6.28;
  const root: V3 = [Math.sin(a) * 0.028, 1.18 - r() * 0.12, -0.75 - r() * 0.06];
  const end: V3 = [Math.sin(a) * (0.05 + r() * 0.07), 0.38 + r() * 0.32, -0.95 + Math.cos(a) * 0.08];
  const pts = [root, add(mix3(root, end, 0.3), [0, 0.05, -0.05]), add(mix3(root, end, 0.65), [0, 0.02, -0.04]), end];
  charts.push(tube(pts.map((at, k) => ({ at, r: [0.03, 0.036, 0.028, 0.003][k], skin: [[`tail${k}`, 1]] as const })), 3, { piece: 'mane', density: 0.35 }));
}

const scar = (p: V3): number => {
  let d = 9;
  for (const [a, b, c, e] of [[0.02, 1.56, 0.12, 1.45], [-0.13, 1.5, -0.05, 1.42], [-0.33, 1.68, -0.28, 1.6], [0.33, 1.62, 0.3, 1.55]]) {
    const [ux, uy] = [c - a, e - b];
    const t = Math.max(0, Math.min(1, ((p[0] - a) * ux + (p[1] - b) * uy) / (ux * ux + uy * uy)));
    d = Math.min(d, Math.hypot(p[0] - a - ux * t, p[1] - b - uy * t));
  }
  return smooth(0.008, 0.004, d) * (p[2] > 0.22 ? 1 : 0);
};

export const centaur: CreatureSource = {
  id: 'centaur_chien_binh',
  height: 2.3,
  far: ['skin'],
  bones: [...quadBones(q), ...pairBones('arm', 'neck', A.shoulder).map((b) => ({ ...b, name: `${b.name}U` })), ...pairBones('fore', 'arm*U', A.elbow), ...pairBones('grip', 'fore*', A.wrist)],
  charts,
  occluders: [horseField, torsoField, headField, armorField],
  aoReach: 0.15,
  nearOnly: ['string'],
  paint: ({ piece, p, n, uv }) => {
    if (piece === 'horse') {
      const dark = Math.max(smooth(0.55, 0.3, p[1]), smooth(0.7, 0.3, n[1] + 0.4) * 0.15);
      const t = furTexel(p, n, [0, -0.7, -0.5], mix3([0.8, 0.77, 0.72], [0.4, 0.37, 0.35], dark), mix3([0.6, 0.57, 0.53], [0.2, 0.18, 0.17], dark), 260);
      return { ...t, rough: 0.6, c: mul(t.c, 0.9 + 0.2 * fbm(p[0] * 4, p[1] * 4, p[2] * 4, 2)) };
    }
    if (piece === 'hoof') return { c: mul([0.13, 0.1, 0.085], 0.7 + 0.6 * fbm(p[0] * 30, p[1] * 70, p[2] * 30, 3)), rough: 0.45 };
    if (piece === 'cape') return clothTexel(p, [0.56, 0.085, 0.065], [0.27, 0.05, 0.05], uv);
    if (piece === 'mane') return { c: mul([0.86, 0.82, 0.74], 0.5 + fbm(p[0] * 90, p[1] * 7, p[2] * 90, 2)), rough: 0.8 };
    if (piece === 'braids') return { c: mul([0.1, 0.065, 0.05], 0.5 + fbm(p[0] * 90, p[1] * 7, p[2] * 90, 2)), rough: 0.8 };
    if (piece === 'armor' || piece === 'bronze') {
      // gilded plate, engraved, darkened in the hollows
      const f = fbm(p[0] * 25, p[1] * 25, p[2] * 25, 4);
      const line = smooth(0.03, 0.012, Math.abs(fbm(p[0] * 13 + 4, p[1] * 13, p[2] * 13, 2) - 0.5));
      return { c: mul(mix3([0.74, 0.54, 0.24], [0.34, 0.24, 0.12], Math.max(smooth(0.5, 0.7, f), line * 0.8)), 0.75 + f * 0.45), rough: 0.36, metal: 0.6, h: f * 0.002 - line * 0.002 };
    }
    if (piece === 'leather') return leatherTexel(p, [0.24, 0.14, 0.085]);
    if (piece === 'sash') return clothTexel(p, [0.8, 0.75, 0.64], [0.5, 0.43, 0.33], uv);
    if (piece === 'wood') return woodTexel(p, [0, 1, 0], [0.5, 0.31, 0.17], [0.25, 0.14, 0.08]);
    if (piece === 'string') return { c: [0.7, 0.65, 0.55], rough: 0.8 };
    const skin = skinTexel(p, [0.7, 0.46, 0.33], [0.6, 0.36, 0.26], 1);
    if (piece === 'face') {
      const [y, z] = [(p[1] - H.at[1]) / H.size, (p[2] - H.at[2]) / H.size];
      const t = faceTint(H, p, skin, [0.48, 0.25, 0.2], [0.13, 0.085, 0.065]);
      const scalp = smooth(0, 0.05, y - (z > 0.12 ? 0.27 : z > 0.02 ? 0.05 : -0.2));
      const brow = smooth(0.045, 0.03, Math.abs(y - 0.105 - 0.1 * Math.abs(p[0]) / H.size)) * smooth(0.03, 0.05, Math.abs(p[0]) / H.size) * smooth(0.22, 0.2, Math.abs(p[0]) / H.size) * smooth(0.15, 0.22, z);
      const cut = smooth(0.008, 0.004, Math.abs(p[0] - 0.036 + (p[1] - 2.14) * 0.2)) * smooth(0.06, 0.05, Math.abs(p[1] - 2.14)) * (z > 0.2 ? 1 : 0);
      return { ...t, c: mix3(mix3(t.c, [0.12, 0.08, 0.06], Math.max(scalp, brow * 0.85)), [0.5, 0.2, 0.16], cut * 0.7) };
    }
    return { ...skin, c: mix3(skin.c, [0.5, 0.2, 0.16], piece === 'torso' ? scar(p) * 0.8 : 0) };
  },
  swatches: {
    hair: (u, v) => ({ c: mul(mix3([0.08, 0.055, 0.042], [0.21, 0.14, 0.1], v), 0.75 + u * 0.55), rough: 0.75 }),
    feather: (u, v) => ({ c: mul(mix3([0.6, 0.52, 0.42], [0.4, 0.32, 0.24], v), 0.8 + u * 0.3), rough: 0.9 }),
    eye: eyeSwatch([0.02, 0.015, 0.01], [0.42, 0.26, 0.1], [0.78, 0.7, 0.62], 0.13, 0.33),
  },
};
