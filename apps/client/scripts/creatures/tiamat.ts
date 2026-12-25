/**
 * Tiamat: mother of the degenerate dragons, a winged colossus gone mad. She hangs upright in the air on wings far wider
 * than she is tall, small clawed arms held before her chest, long legs and a hooked tail trailing under her. Deep-sea blue
 * hide run through with veins of gold, gold on every spine, and wings speckled like a night sky.
 * Sculpted in flight, one metre from the toes to the horns.
 */
import type { CreatureSource, Texel } from '../lib/creature/bake.ts';
import { horn } from '../lib/creature/dragon.ts';
import { cells, chain, foot, hand, hornSwatch, onSurface, pairBones, SIDES, type Place } from '../lib/creature/kit.ts';
import { flames, scaled } from '../lib/creature/quad.ts';
import {
  add, capsule, dot, ellipsoid, fbm, fieldOf, len, mix3, mul, noise, norm, sculpt, sheet, smooth, spike, sub, tube,
  type BoneDef, type Chart, type Ring, type Shape, type SheetPoint, type SkinWeight, type V3,
} from '../lib/creature/sculpt.ts';
import { headAt, headCharts, headShapes, jawAt, paintHead, webTexel } from './tiamatHead.ts';

const HIPS: V3 = [0, 0.43, -0.045];
const SPINE: V3 = [0, 0.51, -0.03];
const CHEST: V3 = [0, 0.595, 0.01];
const NECK: V3[] = [[0, 0.685, 0.05], [0, 0.755, 0.082], [0, 0.825, 0.07]];
const HEAD: V3 = [0, 0.882, 0.07];
const ARM = { shoulder: [0.104, 0.632, 0.045], elbow: [0.17, 0.545, 0.035], wrist: [0.18, 0.585, 0.15] } as const satisfies Record<string, V3>;
const LEG = { hip: [0.048, 0.42, -0.045], knee: [0.082, 0.285, 0.04], hock: [0.078, 0.14, -0.05], toe: [0.08, 0.042, -0.012] } as const satisfies Record<string, V3>;
const TAIL: V3[] = [[0, 0.395, -0.095], [0, 0.335, -0.16], [0, 0.27, -0.225], [0, 0.205, -0.295], [0, 0.145, -0.375], [0, 0.1, -0.47], [0, 0.08, -0.575], [0, 0.09, -0.68]];
const END: V3 = [0, 0.13, -0.77];
const tailGirth = (i: number): number => 0.056 * (1 - i / 9) ** 1.15 + 0.006;

const body: Shape[] = [
  ellipsoid('chest', [0, 0.61, 0.025], [0.1, 0.105, 0.098], 0.03, [0.3, 0, 0]),
  ellipsoid('chest', [0, 0.578, 0.062], [0.078, 0.07, 0.06], 0.02),
  ellipsoid('spine', [0, 0.51, -0.02], [0.05, 0.08, 0.05], 0.05),
  ellipsoid('hips', [0, 0.435, -0.045], [0.06, 0.062, 0.06], 0.045),
  // keel of the breast, flight muscles and the hump they pull on
  capsule('chest', [0, 0.56, 0.097], [0, 0.65, 0.108], 0.026, 0.034, 0.02),
  ...SIDES.flatMap(([, m]) => [
    ellipsoid('chest', m([0.052, 0.632, 0.082]), [0.058, 0.05, 0.04], 0.012, m([0, 0.35, 0.2]) as V3),
    ellipsoid('chest', m([0.044, 0.565, 0.088]), [0.044, 0.034, 0.032], 0.01, m([0.2, 0.4, 0.1]) as V3),
    ellipsoid('chest', m([0.052, 0.655, -0.035]), [0.044, 0.06, 0.042], 0.02),
    // ribs show on the flank
    ...[0, 1, 2, 3].map((i) => capsule('chest', m([0.086 - i * 0.006, 0.595 - i * 0.02, -0.03]), m([0.072 - i * 0.007, 0.56 - i * 0.02, 0.06 - i * 0.012]), 0.011, 0.007, 0.012)),
    capsule('spine', m([0.05, 0.56, 0.02]), m([0.032, 0.47, 0.0]), 0.024, 0.018, 0.02),
    // cords of the neck
    capsule('neck', m([0.045, 0.668, 0.055]), m([0.022, 0.755, 0.1]), 0.018, 0.015, 0.012),
    capsule('neck1', m([0.022, 0.755, 0.1]), m([0.016, 0.845, 0.088]), 0.015, 0.013, 0.012),
    capsule('neck', m([0.05, 0.675, 0.0]), m([0.026, 0.76, 0.055]), 0.018, 0.013, 0.012),
  ]),
  capsule('neck', [0, 0.65, 0.03], NECK[1], 0.066, 0.039, 0.035),
  capsule('neck1', NECK[1], NECK[2], 0.036, 0.031, 0.02),
  capsule('neck2', NECK[2], headAt(0, -0.08, -0.3), 0.031, 0.031, 0.02),
  ...SIDES.flatMap(([s, m]) => [
    ellipsoid(`arm${s}`, m([0.114, 0.628, 0.045]), [0.042, 0.05, 0.046], 0.014),
    ellipsoid(`arm${s}`, m([0.145, 0.592, 0.05]), [0.029, 0.046, 0.031], 0.01, m([0, 0, 0.45]) as V3),
    capsule(`arm${s}`, m(ARM.shoulder), m(ARM.elbow), 0.034, 0.026, 0.014),
    capsule(`forearm${s}`, m(ARM.elbow), m(ARM.wrist), 0.028, 0.0165, 0.01),
    ellipsoid(`forearm${s}`, m([0.178, 0.555, 0.066]), [0.029, 0.031, 0.044], 0.01),
    ellipsoid(`forearm${s}`, m([0.158, 0.565, 0.08]), [0.019, 0.02, 0.04], 0.008),
    // thigh: a slab of muscle with a hard edge in front
    ellipsoid(`thigh${s}`, m([0.064, 0.372, -0.012]), [0.044, 0.092, 0.058], 0.025, [-0.5, 0, 0]),
    ellipsoid(`thigh${s}`, m([0.074, 0.34, 0.026]), [0.026, 0.07, 0.026], 0.01, [-0.55, 0, 0]),
    ellipsoid(`thigh${s}`, m([0.066, 0.345, -0.035]), [0.03, 0.058, 0.028], 0.012, [-0.5, 0, 0]),
    capsule(`thigh${s}`, m(LEG.hip), m(LEG.knee), 0.046, 0.029, 0.025),
    ellipsoid(`shin${s}`, m([0.083, 0.284, 0.048]), [0.022, 0.026, 0.02], 0.008),
    capsule(`shin${s}`, m(LEG.knee), m(LEG.hock), 0.027, 0.0155, 0.012),
    ellipsoid(`shin${s}`, m([0.085, 0.235, -0.002]), [0.024, 0.05, 0.026], 0.01, [0.55, 0, 0]),
    capsule(`foot${s}`, m(LEG.hock), m(LEG.toe), 0.0165, 0.018, 0.008),
  ]),
  capsule('hips', [0, 0.435, -0.06], TAIL[0], 0.058, tailGirth(0), 0.03),
  ...TAIL.map((p, i) => capsule(`tail${i}`, p, TAIL[i + 1] ?? END, tailGirth(i), tailGirth(i + 1), 0.015)),
];
const [field, headField] = [fieldOf(body), fieldOf(headShapes)];

const charts: Chart[] = [
  ...sculpt(body, { piece: 'body', cell: 0.005, tris: 7000, soft: 0.014, sparse: true, density: 1.25 }),
  ...headCharts,
  ...flames('spit', headAt(0, -0.62, 0.5), [0, -0.12, 1], 0.24, 12, 71, 0.3),
];

/** Blades crowd down the neck, stand tall on the back and run on to the end of the tail, where two rows of scutes join them. */
const blade = (bone: string, from: V3, to: V3, way: V3, r: number): void => {
  const p = onSurface(field, from, to);
  const base = add(p, mul(norm(sub(to, p)), r * 0.7));
  const tip = add(p, way);
  const mid = add(mix3(base, tip, 0.45), mul(norm(sub(p, to)), len(way) * 0.17));
  charts.push(horn([base, mid, tip], [r, r * 0.72, 0], [[bone, 1]], { piece: 'blade', steps: 4, sides: 6, flat: 2.3, density: 0.8 }));
};
for (let i = 0; i < 13; i++) {
  const t = i / 12;
  const to = t < 0.5 ? mix3(headAt(0, 0, -0.35), NECK[1], t * 2) : mix3(NECK[1], [0, 0.66, 0.0], t * 2 - 1);
  const l = 0.034 + 0.022 * Math.sin(Math.PI * Math.min(1, t * 1.1));
  blade(t < 0.28 ? 'neck2' : t < 0.6 ? 'neck1' : 'neck', add(to, [0, 0.05, -0.2]), to, [0, -l * 0.25, -l], 0.0065 + 0.002 * t);
}
for (let i = 0; i < 9; i++) {
  const to = mix3([0, 0.635, 0.0], [0, 0.415, -0.06], i / 8);
  blade(i < 4 ? 'chest' : i < 7 ? 'spine' : 'hips', add(to, [0, 0.05, -0.2]), to, [0, -0.022, -0.043 + 0.001 * i], 0.009);
}
for (let i = 0; i < 22; i++) {
  const at = (i / 22) * 7.7;
  const k = Math.min(7, Math.floor(at));
  const to = mix3(TAIL[k], TAIL[k + 1] ?? END, at - k);
  const g = tailGirth(at);
  const l = 0.012 + g * 0.55;
  const back = norm(sub(TAIL[k + 1] ?? END, TAIL[k]));
  for (const x of i < 19 ? [-0.55, 0, 0.55] : [0]) {
    const out: V3 = norm([x, 0.8, -0.55]);
    const size = x ? l * 0.72 : l;
    blade(`tail${k}`, add(to, mul(out, 0.2)), to, add(mul(out, size * 0.6), mul(back, size * 0.85)), (0.004 + g * 0.1) * (x ? 0.8 : 1));
  }
}
// the tail ends in a gold anchor: a long hook up, a shorter one down
const T7: SkinWeight = [['tail7', 1]];
charts.push(
  horn([add(END, [0, -0.004, 0.05]), add(END, [0, 0.01, -0.02]), add(END, [0, 0.055, -0.05]), add(END, [0, 0.125, -0.03])], [0.009, 0.016, 0.012, 0], T7, { piece: 'bone', steps: 14, sides: 9, flat: 1.6 }),
  horn([add(END, [0, 0.0, 0.03]), add(END, [0, -0.02, -0.03]), add(END, [0, -0.055, -0.05]), add(END, [0, -0.105, -0.03])], [0.008, 0.014, 0.01, 0], T7, { piece: 'bone', steps: 12, sides: 9, flat: 1.6 }),
);

// --------------------------------------------------------------------------- wings

const ROOT: V3 = [0.055, 0.665, -0.045];
const ELBOW: V3 = [0.25, 0.7, -0.1];
const WRIST: V3 = [0.47, 0.775, -0.03];
const FLANK: V3 = [0.045, 0.45, -0.085];
/** Finger tips, outermost first: the wing hangs back and down from its leading edge. */
const TIPS: V3[] = [[1.2, 0.835, -0.24], [1.06, 0.6, -0.4], [0.84, 0.45, -0.47], [0.6, 0.38, -0.45], [0.37, 0.37, -0.36]];
const finger = (k: number, t: number): V3 => {
  const d = sub(TIPS[k], WRIST);
  const arch = len(d) * Math.sin(Math.PI * t);
  return add(add(WRIST, mul(d, t)), [0.05 * arch, (0.17 - k * 0.012) * arch, 0.06 * arch]);
};
/** The wing bends at the shoulder, elbow, wrist and halfway along the fingers. `web` ties the inner edge to the flank. */
const wingSkin = (s: string, p: V3, web = false): SkinWeight => {
  const x = Math.abs(p[0]);
  const step = (a: string, b: string, at: number, w: number): SkinWeight | null => {
    if (x > at + w) return null;
    const f = smooth(at - w, at + w, x);
    return f <= 0 ? [[a, 1]] : [[a, 1 - f], [b, f]];
  };
  return (web && x < 0.14 ? step(p[1] > 0.53 ? 'chest' : 'hips', `wing${s}`, 0.085, 0.05) : null)
    ?? step(`wing${s}`, `wingmid${s}`, ELBOW[0], 0.05) ?? step(`wingmid${s}`, `wingtip${s}`, WRIST[0], 0.045) ?? step(`wingtip${s}`, `wingend${s}`, 0.79, 0.13) ?? [[`wingend${s}`, 1]];
};

function wing(s: 'L' | 'R', m: Place): Chart[] {
  const out: Chart[] = [];
  const ring = (at: V3, r: number, flat = 1): Ring => ({ at: m(at), r, flat, skin: wingSkin(s, at) });
  // arm: a thick shoulder, a corded forearm, a knuckled wrist
  out.push(tube([
    ring(add(ROOT, [-0.02, -0.01, 0.01]), 0.036), ring(mix3(ROOT, ELBOW, 0.2), 0.034), ring(mix3(ROOT, ELBOW, 0.5), 0.024), ring(mix3(ROOT, ELBOW, 0.85), 0.02), ring(ELBOW, 0.025),
    ring(mix3(ELBOW, WRIST, 0.09), 0.029), ring(mix3(ELBOW, WRIST, 0.2), 0.03), ring(mix3(ELBOW, WRIST, 0.35), 0.0265), ring(mix3(ELBOW, WRIST, 0.55), 0.021), ring(mix3(ELBOW, WRIST, 0.75), 0.018), ring(mix3(ELBOW, WRIST, 0.9), 0.022), ring(WRIST, 0.029), ring(add(WRIST, [0.018, 0.008, 0.002]), 0.023), ring(add(WRIST, [0.034, 0.013, 0.004]), 0.012),
  ], 16, { piece: 'wingbone', density: 1 }));
  TIPS.forEach((tip, k) => {
    const r = k === 0 ? 0.016 : 0.012;
    // fleshy at the root, a knuckle halfway
    out.push(tube(Array.from({ length: 12 }, (_, i) => i / 11).map((t) => ring(finger(k, t), r * (1.25 - t * 0.95) * (1 + 0.35 * Math.exp(-(((t - 0.44) / 0.06) ** 2))))), 9, { piece: 'wingbone', density: 0.8 }));
    // every finger runs on past the skin as a gold thorn, the first one as a scythe
    const dir = norm(sub(finger(k, 1), finger(k, 0.8)));
    const long = k === 0 ? 0.27 : 0.12 - k * 0.008;
    const from = finger(k, 0.93);
    const end = add(finger(k, 1), mul(add(dir, [0, 0.3, 0]), long));
    out.push(horn([m(from), m(add(mix3(from, end, 0.5), [0.006, -long * 0.14, -0.004])), m(end)], [r * 0.5, r * 0.42, 0], wingSkin(s, tip), { piece: 'bone', steps: 8, sides: 7 }));
  });
  // claws along the leading edge, two great hooks at the wrist
  for (let i = 0; i < 6; i++) {
    const p = mix3(ELBOW, WRIST, 0.3 + i * 0.12);
    const l = 0.034 + 0.008 * i;
    out.push(horn([m(add(p, [0, 0.004, 0.008])), m(add(p, [0.006, 0.012, 0.016 + l * 0.5])), m(add(p, [0.022, -0.002, 0.014 + l]))], [0.0125, 0.009, 0], wingSkin(s, p), { piece: 'bone', steps: 5, sides: 6 }));
  }
  for (const [mid, to, r] of [[[0.012, 0.075, 0.05], [0.07, 0.15, 0.05], 0.019], [[0.05, 0.05, 0.06], [0.13, 0.06, 0.08], 0.015], [[0.0, 0.02, 0.07], [0.04, 0.0, 0.125], 0.015]] as ReadonlyArray<readonly [V3, V3, number]>) {
    out.push(horn([m(WRIST), m(add(WRIST, mid)), m(add(WRIST, to))], [r, r * 0.8, 0], wingSkin(s, WRIST), { piece: 'bone', steps: 9, sides: 9 }));
  }
  // thorns standing on the first finger
  for (let i = 0; i < 4; i++) {
    const p = finger(0, 0.2 + i * 0.17);
    out.push(horn([m(p), m(add(p, [0.016, 0.034 - i * 0.004, -0.006])), m(add(p, [0.05, 0.062 - i * 0.007, -0.012]))], [0.0105, 0.0075, 0], wingSkin(s, p), { piece: 'bone', steps: 5, sides: 7 }));
  }

  // skin between the fingers, the flank and the arm; it bellies out behind the leading edge
  const spokes: Array<(t: number) => V3> = [
    ...TIPS.map((_, k) => (t: number): V3 => finger(k, t)),
    (t) => mix3(WRIST, FLANK, t),
    (t) => (t < 0.5 ? mix3(WRIST, ELBOW, t * 2) : mix3(ELBOW, ROOT, t * 2 - 1)),
  ];
  const [parts, rows] = [6, 13];
  const grid: SheetPoint[][] = Array.from({ length: rows }, (_, j) => {
    const v = 0.03 + (j / (rows - 1)) * 0.97;
    return Array.from({ length: (spokes.length - 1) * parts + 1 }, (_, i) => {
      const k = Math.min(spokes.length - 2, Math.floor(i / parts));
      const f = i / parts - k;
      const bay = Math.sin(Math.PI * f);
      const cut = k === spokes.length - 2 ? 0 : (k === spokes.length - 3 ? 0.12 : 0.2) * bay * v ** 3;
      const [a, b] = [spokes[k](v), spokes[k + 1](v)];
      // folds fan out from the wrist
      const fold = 0.0035 * Math.sin(f * Math.PI * 4) * smooth(0.1, 0.5, v) * bay;
      const p = add(add(mix3(mix3(a, b, f), WRIST, cut), mul([0, -0.35, -0.6], len(sub(a, b)) * 0.13 * bay)), [0, fold * 0.5, fold]);
      return { p: m(p), skin: wingSkin(s, p, true) };
    });
  });
  out.push(...sheet(grid, { piece: 'wing', density: 0.62, thick: 0.003 }));
  return out;
}

// --------------------------------------------------------------------------- claws, spurs, plates

/** Where the claws of a left hand and foot begin and which way they point: read off the ends of the fingers. */
function talons(): Array<[V3, V3]> {
  const probe = (parts: Chart[], swatch: string): Array<[V3, V3]> => parts.filter((c) => c.swatch === swatch).map((c) => {
    const tip = c.verts[c.verts.length - 1].p;
    const n = (c.verts.length - 1) / 2;
    const root = mul(c.verts.slice(0, n).reduce((a: V3, v) => add(a, v.p), [0, 0, 0]), 1 / n);
    return [root, sub(tip, root)];
  });
  const left: Place = (p) => p;
  return [
    ...probe(hand('L', left, ARM.wrist, { size: 0.108, thick: 0.0125, curl: 0.3, claw: 0.042, fingers: 3, tris: 20, dir: [0.12, 0.5, 0.85] }), 'claw'),
    ...probe(foot('L', left, LEG.toe, { length: 0.108, width: 0.082, toes: 3, thick: 0.0165, claw: 0.04, ankle: 0.0185, out: 0.1, tris: 20, bone: 'toe' }), 'claw'),
  ];
}

for (const [s, m] of SIDES) {
  const thorn = (bone: string, pts: readonly V3[], radius: number, flat = 1): void =>
    void charts.push(horn(pts.map((p) => m(p)), [radius, radius * 0.78, 0], [[bone, 1]], { piece: 'bone', steps: 8, sides: 8, flat }));
  charts.push(...wing(s, m));
  charts.push(...hand(s, m, ARM.wrist, { size: 0.108, thick: 0.0125, curl: 0.3, claw: 0, fingers: 3, tris: 850, piece: 'paw', dir: [0.12, 0.5, 0.85] }));
  charts.push(...foot(s, m, LEG.toe, { length: 0.108, width: 0.082, toes: 3, thick: 0.0165, claw: 0, ankle: 0.0185, out: 0.1, tris: 750, piece: 'paw', bone: 'toe' }));
  for (const [root, way] of talons()) charts.push(horn([m(root), m(add(add(root, mul(way, 0.55)), [0, len(way) * 0.13, 0])), m(add(root, way))], [0.0098, 0.0085, 0], [[root[1] > 0.3 ? `hand${s}` : `toe${s}`, 1]], { piece: 'claw', steps: 6, sides: 8, density: 1.2 }));
  // heel spur, a great spike on the elbow with two beside it, a horn on the knee
  thorn(`foot${s}`, [add(LEG.hock, [0, 0.004, -0.006]), add(LEG.hock, [0.004, 0.012, -0.04]), add(LEG.hock, [0.006, 0.036, -0.07])], 0.0105);
  thorn(`forearm${s}`, [add(ARM.elbow, [0.004, 0.0, -0.006]), add(ARM.elbow, [0.014, -0.02, -0.05]), add(ARM.elbow, [0.03, -0.05, -0.09])], 0.0165);
  thorn(`forearm${s}`, [add(ARM.elbow, [0.014, 0.008, 0.01]), add(ARM.elbow, [0.036, 0.006, -0.012]), add(ARM.elbow, [0.052, -0.006, -0.045])], 0.009);
  thorn(`forearm${s}`, [add(ARM.elbow, [0.016, 0.014, 0.036]), add(ARM.elbow, [0.036, 0.016, 0.018]), add(ARM.elbow, [0.05, 0.008, -0.012])], 0.0085);
  thorn(`thigh${s}`, [add(LEG.knee, [0.004, 0.004, 0.01]), add(LEG.knee, [0.008, 0.012, 0.045]), add(LEG.knee, [0.012, 0.05, 0.068])], 0.0125);
  for (let i = 0; i < 4; i++) thorn('chest', [[0.05 + i * 0.013, 0.69 - i * 0.004, 0.03 + i * 0.006], [0.056 + i * 0.015, 0.712 - i * 0.005, 0.038 + i * 0.006], [0.062 + i * 0.019, 0.73 - i * 0.006, 0.03 + i * 0.006]], 0.0068);
  // gilded plates overlap from the collar over the shoulder and down the thigh
  const plate = (bone: string, from: V3, to: V3, way: V3, r: number, tint: number): void => {
    const p = onSurface(field, m(from), m(to));
    const q = norm(sub(m(to), p));
    charts.push(spike(add(p, mul(q, r * 0.35)), add(p, m(way)), r, [[bone, 1]], 'plate', { sides: 8, flat: 0.42, steps: 4, bend: mul(q, -r * 0.45), tint }));
  };
  for (let i = 0; i < 3; i++) plate(`arm${s}`, [0.3, 0.69 - i * 0.03, 0.05], [0.07, 0.655 - i * 0.03, 0.045], [0.035, 0.022 - i * 0.014, -0.035], 0.021 - i * 0.002, 0.2 + i * 0.25);
  for (let i = 0; i < 4; i++) plate(`thigh${s}`, [0.3, 0.45 - i * 0.04, 0.0], [0.05, 0.43 - i * 0.04, -0.01 + i * 0.006], [0.02, -0.045, -0.012], 0.021 - i * 0.002, 0.15 + i * 0.2);
}

// --------------------------------------------------------------------------- paint

const sea: V3 = [0.08, 0.26, 0.31];
const abyss: V3 = [0.012, 0.035, 0.06];
const gold: V3 = [0.86, 0.7, 0.42];
const gild = (t: Texel, k: number, lift = 0.0016): Texel => ({ ...t, c: mix3(t.c, mul(gold, 0.8 + 0.35 * k), k), rough: t.rough + (0.36 - t.rough) * k, metal: (t.metal ?? 0) + 0.55 * k, h: (t.h ?? 0) * (1 - k) + lift * k });
/** Hide: dark sinew, streaked along the body, with small worn scales over it and violet in the hollows. */
const hide = (p: V3, size: number, long = 0.35): Texel => {
  const cell = cells(p[0] / size, (p[1] / size) * 0.7, p[2] / size);
  const f = fbm(p[0] * 11 + 3, p[1] * 11, p[2] * 11, 3);
  const fibre = fbm(p[0] * 150, p[1] * 150 * long, p[2] * 150, 3);
  const k = smooth(0.32, 0.72, fibre * 0.65 + f * 0.45);
  const seam = smooth(0.0, 0.16, cell.edge);
  let c = mix3(abyss, mix3(sea, [0.17, 0.42, 0.45], cell.tone * 0.5), k * (0.45 + 0.55 * seam));
  c = mix3(c, [0.1, 0.09, 0.26], smooth(0.52, 0.72, fbm(p[0] * 14 + 9, p[1] * 14, p[2] * 14 + 4, 2)) * 0.5);
  return { c, rough: 0.46, metal: 0.12, h: seam * size * 0.05 + (fibre - 0.5) * size * 0.09 };
};
/** Distance from a wing point (left side) to the nearest finger or arm bone, and how far out along it. */
const ribs = TIPS.map((_, k) => Array.from({ length: 9 }, (_, i) => finger(k, i / 8)));
/** Finer veins fork off halfway between the fingers. */
const veins = TIPS.slice(1).map((_, k) => Array.from({ length: 9 }, (_, i) => {
  const t = 0.3 + (i / 8) * 0.62;
  const [a, b] = [finger(k, t), finger(k + 1, t)];
  return add(mix3(a, b, 0.34 + 0.2 * Math.min(1, i / 3)), mul([0, -0.35, -0.6], len(sub(a, b)) * 0.12));
}));
const ribDistance = (p: V3, from = ribs): number => {
  let best = 9;
  for (const rib of from) for (let i = 0; i < rib.length - 1; i++) {
    const [a, b] = [rib[i], rib[i + 1]];
    const ab = sub(b, a);
    const t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / dot(ab, ab)));
    best = Math.min(best, len(sub(p, add(a, mul(ab, t)))));
  }
  return best;
};
/** Scattered round specks, 1 in the middle; `n` per metre. */
const specks = (p: V3, n: number, share: number): number => {
  const q = mul(p, n);
  const [i, j, k] = [Math.floor(q[0]), Math.floor(q[1]), Math.floor(q[2])];
  const h = (o: number): number => noise(i * 7.3 + o * 13.7 + 0.5, j * 5.9 + o * 3.1 + 0.5, k * 9.7 + o * 6.3 + 0.5);
  if (h(1) > share) return 0;
  const r = 0.14 + 0.2 * h(2);
  return smooth(r, r * 0.4, Math.hypot(q[0] - i - 0.35 - 0.3 * h(3), q[1] - j - 0.35 - 0.3 * h(4), q[2] - k - 0.35 - 0.3 * h(5)));
};

const bones: BoneDef[] = [
  { name: 'root', parent: null, at: [0, 0, 0] },
  { name: 'hips', parent: 'root', at: HIPS }, { name: 'spine', parent: 'hips', at: SPINE }, { name: 'chest', parent: 'spine', at: CHEST },
  { name: 'neck', parent: 'chest', at: NECK[0] }, { name: 'neck1', parent: 'neck', at: NECK[1] }, { name: 'neck2', parent: 'neck1', at: NECK[2] },
  { name: 'head', parent: 'neck2', at: HEAD }, { name: 'jaw', parent: 'head', at: jawAt }, { name: 'spit', parent: 'head', at: headAt(0, -0.62, 0.5) },
  ...pairBones('fin', 'head', headAt(0.5, 0.05, -0.2)),
  ...pairBones('arm', 'chest', ARM.shoulder), ...pairBones('forearm', 'arm*', ARM.elbow), ...pairBones('hand', 'forearm*', ARM.wrist),
  ...pairBones('thigh', 'hips', LEG.hip), ...pairBones('shin', 'thigh*', LEG.knee), ...pairBones('foot', 'shin*', LEG.hock), ...pairBones('toe', 'foot*', LEG.toe),
  ...chain('tail', 'hips', TAIL),
  ...pairBones('wing', 'chest', ROOT), ...pairBones('wingmid', 'wing*', ELBOW), ...pairBones('wingtip', 'wingmid*', WRIST), ...pairBones('wingend', 'wingtip*', finger(0, 0.44)),
];

export const tiamat: CreatureSource = scaled({
  id: 'tiamat',
  height: 40,
  far: ['skin'],
  farTriangles: 8000,
  nearOnly: ['fire', 'tooth'],
  textureSize: 2048,
  bones,
  charts,
  occluders: [field, headField],
  aoReach: 0.05,
  glow: [2.4, 1.25, 0.3],
  paint: ({ piece, p, n, uv }) => {
    if (piece === 'web') return webTexel(p);
    if (piece === 'ringed' || piece === 'bone' || piece === 'claw' || piece === 'crest' || piece === 'violet' || piece === 'blade') {
      // horn: long grain with dark cracks along it, a little worn; `uv` runs around and along
      const grain = fbm(uv[0] * 330, uv[1] * 42, p[0] * 30, 3);
      const crack = smooth(0.035, 0.0, Math.abs(fbm(uv[0] * 260 + 5, uv[1] * 26, 2, 2) - 0.47)) * 0.8;
      const old = mul(mix3([0.6, 0.46, 0.28], [0.97, 0.88, 0.68], smooth(0.3, 0.62, grain)), 1 - 0.5 * crack);
      const dark = mul(mix3([0.025, 0.08, 0.11], [0.15, 0.34, 0.37], smooth(0.35, 0.7, grain)), 1 - 0.4 * crack);
      const base: V3 = piece === 'ringed' ? mix3(dark, old, smooth(0.95, 0.978, p[1] + (grain - 0.5) * 0.02))
        : piece === 'crest' ? mix3(dark, [0.24, 0.48, 0.52], smooth(0.45, 0.75, grain) * 0.6)
        : piece === 'violet' ? mix3([0.05, 0.06, 0.13], [0.22, 0.24, 0.4], smooth(0.35, 0.7, grain))
        : piece === 'blade' ? mix3(dark, old, smooth(0.012, 0.045, uv[1] + (grain - 0.5) * 0.03) * 0.85) : old;
      return { c: base, rough: 0.52, h: (grain - 0.5) * 0.0012 - crack * 0.0005, metal: 0.08 };
    }
    if (piece === 'wing') {
      const q: V3 = [Math.abs(p[0]), p[1], p[2]];
      const f = fbm(q[0] * 6, q[1] * 6, q[2] * 6, 4);
      const near = ribDistance(q);
      // periwinkle in the middle of each bay, sea blue against the bones
      let c = mix3([0.05, 0.2, 0.27], mix3([0.13, 0.29, 0.42], [0.36, 0.5, 0.68], smooth(0.35, 0.7, f)), smooth(0.0, 0.08, near));
      c = mul(c, 0.7 + 0.55 * f);
      // leather: a net of fine dark creases
      const net = cells(q[0] * 115, q[1] * 115, q[2] * 115);
      const crease = smooth(0.16, 0.02, net.edge);
      const t: Texel = { c: mul(c, (0.86 + 0.26 * net.tone) * (1 - 0.5 * crease)), rough: 0.55, h: -crease * 0.0007 };
      const vein = smooth(0.0062, 0.0025, ribDistance(add(q, mul([1, 1, 1], (fbm(q[0] * 14, q[1] * 14, q[2] * 14, 2) - 0.5) * 0.03)), veins)) * 0.75;
      const star = Math.max(specks(q, 48, 0.55), specks(add(q, [0.31, 0.17, 0]), 90, 0.55) * 0.85) * smooth(0.36, 0.62, fbm(q[0] * 4 + 9, q[1] * 4, q[2] * 4, 2)) * smooth(0.012, 0.03, near);
      return gild({ ...t, c: mix3(t.c, [0.93, 0.86, 0.78], star * 0.95), glow: star * 0.2 }, Math.max(vein, smooth(0.0125, 0.006, near) * 0.9), 0.0012);
    }
    if (piece === 'wingbone') {
      const q: V3 = [Math.abs(p[0]), p[1], p[2]];
      return gild(hide(q, 0.009, 1), Math.max(smooth(0.6, 0.7, fbm(q[0] * 12, q[1] * 80, q[2] * 80, 3)) * 0.8, smooth(0.45, 0.95, n[1]) * smooth(0.2, 0.32, q[0]) * 0.5 * fbm(q[0] * 40, q[1] * 90, q[2] * 90, 2) * 1.6, smooth(0.5, 0.58, q[0]) * (0.5 + 0.4 * fbm(q[0] * 30, q[1] * 90, q[2] * 90, 2))));
    }
    if (piece === 'head' || piece === 'jaw') return paintHead(p, n, piece === 'jaw', hide(p, 0.0045, 0.5));
    const a = Math.abs(p[0]);
    const limbs = Math.max(smooth(0.05, 0.068, a) * smooth(0.45, 0.41, p[1]), smooth(0.108, 0.12, a));
    const onTail = smooth(-0.1, -0.13, p[2]);
    const t = hide(p, piece === 'paw' ? 0.0065 : 0.0085);
    // neck: gold lines run its whole length, forking here and there
    const onNeck = smooth(0.672, 0.7, p[1] + a * 0.25) * (1 - limbs);
    const y = Math.max(0, Math.min(1, (p[1] - 0.685) / 0.14));
    const axis = y < 0.5 ? mix3(NECK[0], NECK[1], y * 2) : mix3(NECK[1], NECK[2], y * 2 - 1);
    const turn = Math.atan2(a, p[2] - axis[2]) + 0.55 * (fbm(p[0] * 26, p[1] * 34, p[2] * 26, 3) - 0.5);
    const cord = smooth(0.05 + 0.07 * fbm(p[0] * 50, p[1] * 40 + 3, p[2] * 50, 2), 0.02, Math.abs((((turn / 0.42) % 1) + 1) % 1 - 0.5)) * onNeck * smooth(0.25, 0.42, fbm(p[0] * 60, p[1] * 18, p[2] * 60, 2));
    // elsewhere veins wind along the muscles
    const strand = fbm(p[0] * 75, p[1] * 11 + p[2] * 6, p[2] * 60 + 5, 3);
    const vein = smooth(0.6, 0.7, strand) * (1 - onNeck) * smooth(0.42, 0.6, fbm(p[0] * 16 + 2, p[1] * 12, p[2] * 16, 2)) * 0.8;
    // tail: rings of broad scales, pale at the edge
    const ring = (((p[2] + a * 0.5) / 0.0155) % 1 + 1) % 1;
    const scute = onTail * smooth(0.82, 0.97, ring) * 0.55;
    // collar of gold from shoulder to shoulder with a shield in the middle, two thin lines below it
    const front = smooth(0.1, 0.4, n[2]) * smooth(0.0, 0.03, p[2]) * smooth(0.118, 0.102, a) * (piece === 'paw' ? 0 : 1);
    const worn = fbm(p[0] * 120, p[1] * 120, p[2] * 120, 3);
    const chevron = p[1] - 0.638 - a * 0.42 + 0.01 * smooth(0.024, 0.0, a);
    const edge = (w: number, off: number): number => smooth(w, w * 0.75, Math.abs(chevron + off) + (worn - 0.5) * 0.004);
    const crest = front * Math.max(edge(0.021, 0), edge(0.0035, 0.034) * 0.8, edge(0.003, 0.066) * 0.7, smooth(0.0028, 0.0014, a) * smooth(0.62, 0.6, p[1]) * smooth(0.5, 0.52, p[1]) * 0.7);
    const cracked = crest * (0.7 + 0.5 * worn) * (1 - 0.6 * smooth(0.04, 0.0, Math.abs(worn - 0.42)));
    return gild(t, Math.min(1, Math.max(vein * 0.85, cord * 0.95, scute, cracked)), 0.0014);
  },
  swatches: {
    claw: hornSwatch([0.32, 0.24, 0.14], [0.94, 0.86, 0.64]),
    tooth: hornSwatch([0.6, 0.5, 0.34], [0.95, 0.91, 0.78]),
    horn: hornSwatch([0.44, 0.31, 0.15], [0.97, 0.85, 0.58]),
    dark: hornSwatch([0.03, 0.05, 0.11], [0.2, 0.26, 0.46]),
    plate: (u, v) => ({ c: mul(mix3([0.05, 0.16, 0.23], gold, smooth(0.35, 0.8, v)), 0.85 + u * 0.3), rough: 0.38, metal: 0.45 }),
    fire: (u, v) => ({ c: mix3([0.6, 0.9, 1], [0.1, 0.16, 0.6], v), rough: 1, glow: 0.7 - v * (0.3 + 0.2 * u) }),
    eye: (_, v) => ({ c: mix3([1, 0.9, 0.62], [0.85, 0.34, 0.05], smooth(0.08, 0.4, v)), rough: 0.15, glow: 0.7 - smooth(0.05, 0.45, v) * 0.55 }),
  },
}, 36);
