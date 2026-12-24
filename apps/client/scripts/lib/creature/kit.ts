/** Parts shared by several creatures: two-legged frames, hands and feet, fur, common surfaces. */
import type { Texel } from './bake.ts';
import {
  add, ball, cross, len, sub, capsule, clamp, ellipsoid, fbm, gradient, mirror, mix3, mul, noise, norm, rng, sculpt, sheet, skinFrom, smooth, spike, streaks, tube,
  type BoneDef, type Chart, type Field, type Shape, type SheetPoint, type SkinWeight, type V3,
} from './sculpt.ts';

export type Side = string;
/** Places a point on the creature's left or right. */
export type Place = (p: V3) => V3;
export const SIDES: ReadonlyArray<readonly ['L' | 'R', Place]> = [['L', (p) => p], ['R', mirror]];
/** Mirrors the angles of a tilted shape along with its place. */
export const tilt = (m: Place, r: V3): V3 => {
  const s = m([1, 0, 0])[0];
  return [r[0], r[1] * s, r[2] * s];
};
export const both = (make: (s: 'L' | 'R', m: Place) => Shape[]): Shape[] => SIDES.flatMap(([s, m]) => make(s, m));

/** Left and right bones; a parent ending in `*` means the bone of the same side. */
export const pairBones = (name: string, parent: string, at: V3): BoneDef[] =>
  SIDES.map(([s, m]) => ({ name: name + s, parent: parent.replace('*', s), at: m(at) }));

export const chain = (name: string, parent: string, at: readonly V3[]): BoneDef[] =>
  at.map((p, i) => ({ name: `${name}${i}`, parent: i ? `${name}${i - 1}` : parent, at: p }));

// --------------------------------------------------------------------------- two-legged frame

export interface Biped {
  readonly hips: V3;
  readonly spine: V3;
  readonly chest: V3;
  readonly neck: V3;
  readonly head: V3;
  readonly jaw: V3;
  /** Left side. */
  readonly shoulder: V3;
  readonly elbow: V3;
  readonly wrist: V3;
  readonly hip: V3;
  readonly knee: V3;
  readonly ankle: V3;
}

export const bipedBones = (b: Biped): BoneDef[] => [
  { name: 'root', parent: null, at: [0, 0, 0] },
  { name: 'hips', parent: 'root', at: b.hips },
  { name: 'spine', parent: 'hips', at: b.spine },
  { name: 'chest', parent: 'spine', at: b.chest },
  { name: 'neck', parent: 'chest', at: b.neck },
  { name: 'head', parent: 'neck', at: b.head },
  { name: 'jaw', parent: 'head', at: b.jaw },
  ...pairBones('arm', 'chest', b.shoulder),
  ...pairBones('forearm', 'arm*', b.elbow),
  ...pairBones('hand', 'forearm*', b.wrist),
  ...pairBones('thigh', 'hips', b.hip),
  ...pairBones('shin', 'thigh*', b.knee),
  ...pairBones('foot', 'shin*', b.ankle),
];

export interface Limbs {
  /** Radii at shoulder, elbow, wrist, and of the upper-arm and forearm muscles. */
  readonly arm: readonly [number, number, number, number, number];
  /** Radii at hip, knee, ankle, and of the thigh and calf muscles. */
  readonly leg: readonly [number, number, number, number, number];
  readonly k: number;
}

export const armShapes = (b: Biped, l: Limbs): Shape[] =>
  both((s, m) => [
    capsule(`arm${s}`, m(b.shoulder), m(b.elbow), l.arm[0], l.arm[1], l.k),
    capsule(`arm${s}`, m(mix3(b.shoulder, b.elbow, 0.35)), m(mix3(b.shoulder, b.elbow, 0.6)), l.arm[3], l.arm[3] * 0.95, l.k),
    capsule(`forearm${s}`, m(b.elbow), m(b.wrist), l.arm[1] * 0.95, l.arm[2], l.k * 0.7),
    capsule(`forearm${s}`, m(mix3(b.elbow, b.wrist, 0.18)), m(mix3(b.elbow, b.wrist, 0.45)), l.arm[4], l.arm[4] * 0.85, l.k),
  ]);

export const legShapes = (b: Biped, l: Limbs): Shape[] =>
  both((s, m) => {
    const back = (p: V3, d: number): V3 => m(add(p, [0, 0, -d]));
    return [
      capsule(`thigh${s}`, m(b.hip), m(b.knee), l.leg[0], l.leg[1], l.k),
      capsule(`thigh${s}`, m(mix3(b.hip, b.knee, 0.25)), m(mix3(b.hip, b.knee, 0.6)), l.leg[3], l.leg[3] * 0.85, l.k),
      capsule(`shin${s}`, m(b.knee), m(b.ankle), l.leg[1] * 0.95, l.leg[2], l.k * 0.7),
      capsule(`shin${s}`, back(mix3(b.knee, b.ankle, 0.2), l.leg[4] * 0.35), back(mix3(b.knee, b.ankle, 0.5), l.leg[4] * 0.2), l.leg[4], l.leg[4] * 0.8, l.k),
    ];
  });

export interface HandOptions {
  /** Hand length, wrist to fingertip. */
  readonly size: number;
  readonly fingers?: number;
  /** Finger radius. */
  readonly thick: number;
  /** 0 straight, 1 fist. */
  readonly curl: number;
  readonly claw?: number;
  readonly swatch?: string;
  readonly tris?: number;
  readonly piece?: string;
  /** Direction from wrist to knuckles (left hand). */
  readonly dir?: V3;
}

/** Hand hanging from the wrist, palm facing the body, fingers curling forwards and in. */
export function hand(s: Side, m: Place, wrist: V3, o: HandOptions): Chart[] {
  const bone = `hand${s}`;
  const n = o.fingers ?? 4;
  const down = norm(o.dir ?? [0.05, -1, 0.12]);
  const side = norm(add([0, 0, 1], mul(down, -down[2]))); // across the knuckles
  const palm: V3 = [-1, 0, 0];
  const L = o.size;
  const at = (d: number, a: number, inwards: number): V3 => add(wrist, add(mul(down, d), add(mul(side, a), mul(palm, inwards))));
  const width = L * 0.2;
  const shapes: Shape[] = [
    ellipsoid(bone, m(at(L * 0.24, 0, 0)), [o.thick * 1.5, L * 0.26, width * 1.15], o.thick),
    capsule(bone, m(wrist), m(at(L * 0.15, 0, 0)), o.thick * 1.45, o.thick * 1.6, o.thick),
  ];
  const claws: Chart[] = [];
  const c = o.curl;
  for (let i = 0; i <= n; i++) {
    const thumb = i === n;
    const a = thumb ? width * 1.05 : ((i / Math.max(1, n - 1)) * 2 - 1) * width * 0.95;
    const long = thumb ? 0.36 : 0.56 * (1 - Math.abs(i / Math.max(1, n - 1) - 0.55) * 0.28);
    const pts: V3[] = [at(thumb ? L * 0.14 : L * 0.42, thumb ? a * 0.7 : a, 0)];
    let ang = thumb ? 0.15 : c * 0.5;
    let p = pts[0];
    for (let j = 0; j < 3; j++) {
      const step = L * long * (j === 0 ? 0.42 : j === 1 ? 0.33 : 0.25);
      const splay = thumb ? 0.75 - j * 0.25 : ((i / Math.max(1, n - 1)) * 2 - 1) * 0.12 * (1 - c);
      const d = norm(add(add(mul(down, Math.cos(ang)), mul(palm, Math.sin(ang))), mul(side, splay)));
      p = add(p, mul(d, step));
      pts.push(p);
      ang += thumb ? c * 0.5 : c * 1.25;
    }
    for (let j = 0; j < 3; j++) shapes.push(capsule(bone, m(pts[j]), m(pts[j + 1]), o.thick * (1 - j * 0.12), o.thick * (0.9 - j * 0.13), o.thick * 0.5));
    if (o.claw) {
      const d = norm(add(pts[3], mul(pts[2], -1)));
      const tip = add(pts[3], mul(d, o.claw));
      claws.push(spike(m(add(pts[3], mul(d, -o.thick * 0.5))), m(tip), o.thick * 0.72, [[bone, 1]], o.swatch ?? 'claw', { sides: 4, steps: 2, bend: m(mul(down, -o.claw * 0.12)) as V3 }));
    }
  }
  return [...sculpt(shapes, { piece: o.piece ?? 'hand', cell: o.thick * 0.5, tris: o.tris ?? 260, soft: o.thick, density: 1.15 }), ...claws];
}

export interface FootOptions {
  /** Heel to toe tip. */
  readonly length: number;
  readonly width: number;
  readonly toes: number;
  readonly thick: number;
  readonly claw?: number;
  readonly swatch?: string;
  readonly tris?: number;
  readonly piece?: string;
  /** Turned outwards, radians. */
  readonly out?: number;
  /** Ankle radius. */
  readonly ankle: number;
  /** Bone it hangs from, without the side; `foot` by default. */
  readonly bone?: string;
}

/** Foot flat on the ground under the ankle. */
export function foot(s: Side, m: Place, ankle: V3, o: FootOptions): Chart[] {
  const bone = `${o.bone ?? 'foot'}${s}`;
  const out = o.out ?? 0.15;
  const f: V3 = [Math.sin(out), 0, Math.cos(out)];
  const r: V3 = [Math.cos(out), 0, -Math.sin(out)];
  const at = (forward: number, across: number, y: number): V3 => add([ankle[0], y, ankle[2]], add(mul(f, forward), mul(r, across)));
  const { length: L, width: W, thick: t } = o;
  const shapes: Shape[] = [
    capsule(bone, m(ankle), m(at(-L * 0.08, 0, t * 1.2)), o.ankle, t * 1.15, t),
    capsule(bone, m(at(-L * 0.12, 0, t * 1.05)), m(at(L * 0.38, 0, t * 0.95)), t * 1.05, t * 0.95, t),
    capsule(bone, m(ankle), m(at(L * 0.36, 0, t * 1.1)), o.ankle * 0.85, t, t * 1.2),
    capsule(bone, m(at(L * 0.4, -W * 0.3, t * 0.85)), m(at(L * 0.4, W * 0.3, t * 0.85)), t * 0.85, t * 0.85, t * 0.8),
  ];
  const claws: Chart[] = [];
  for (let i = 0; i < o.toes; i++) {
    const a = o.toes === 1 ? 0 : (i / (o.toes - 1)) * 2 - 1;
    const reach = L * (0.76 - Math.abs(a - 0.1) * 0.08);
    const rt = Math.min(t * 0.8, (W / o.toes) * 0.52);
    const k1 = at(L * 0.58, a * W * 0.42, rt * 1.35);
    const k2 = at(reach, a * W * 0.5, rt);
    shapes.push(capsule(bone, m(at(L * 0.4, a * W * 0.34, rt)), m(k1), rt, rt, rt * 0.6), capsule(bone, m(k1), m(k2), rt, rt * 0.92, rt * 0.4));
    if (o.claw) {
      const d = add(f, mul(r, a * 0.12));
      claws.push(spike(m(add(k2, mul(d, rt * 0.4))), m(add(add(k2, mul(d, rt + o.claw)), [0, -rt * 0.75, 0])), rt * 0.75, [[bone, 1]], o.swatch ?? 'claw', { sides: 4, steps: 2, bend: [0, o.claw * 0.14, 0] }));
    }
  }
  return [...sculpt(shapes, { piece: o.piece ?? 'foot', cell: Math.max(0.004, t * 0.32), tris: o.tris ?? 240, soft: t, density: 1 }), ...claws];
}

// --------------------------------------------------------------------------- hair

export interface TuftOptions {
  readonly field: Field;
  readonly shapes: readonly Shape[];
  readonly count: number;
  readonly seed: number;
  /** Random point to march from, and where to march to. */
  readonly from: (r: () => number) => { from: V3; to: V3 } | null;
  /** Length, thickness and direction at a surface point; null leaves it bare. */
  readonly hair: (p: V3, n: V3, r: () => number) => { dir: V3; length: number; width: number } | null;
  readonly soft: number;
  readonly swatch?: string;
}

/** Scatters flat spikes over a surface. */
export function tufts(o: TuftOptions): Chart[] {
  const r = rng(o.seed);
  const out: Chart[] = [];
  for (let i = 0; i < o.count * 6 && out.length < o.count; i++) {
    const ray = o.from(r);
    if (!ray) continue;
    const d = norm(add(ray.to, mul(ray.from, -1)));
    let p = ray.from;
    let hit = false;
    for (let k = 0; k < 60; k++) {
      const v = o.field(p[0], p[1], p[2]);
      if (v < 0.0012) {
        hit = true;
        break;
      }
      p = add(p, mul(d, v * 0.8));
    }
    if (!hit) continue;
    const n = gradient(o.field, p);
    const h = o.hair(p, n, r);
    if (!h) continue;
    const dir = norm(h.dir);
    out.push(
      spike(add(p, mul(n, -h.width * 0.3)), add(p, mul(dir, h.length)), h.width, skinFrom(o.shapes, p, o.soft), o.swatch ?? 'tuft', {
        tint: r(), flat: 0.25, normal: norm(add(n, mul(dir, 0.35))),
      }),
    );
  }
  return out;
}

// --------------------------------------------------------------------------- surfaces

export const blend = (a: Texel, b: Texel, t: number): Texel =>
  t <= 0 ? a : t >= 1 ? b : {
    c: mix3(a.c, b.c, t),
    rough: a.rough + (b.rough - a.rough) * t,
    metal: (a.metal ?? 0) + ((b.metal ?? 0) - (a.metal ?? 0)) * t,
    h: (a.h ?? 0) + ((b.h ?? 0) - (a.h ?? 0)) * t,
  };

/** Projects a direction onto the surface. */
export const along = (dir: V3, n: V3): V3 => {
  const d = dir[0] * n[0] + dir[1] * n[1] + dir[2] * n[2];
  return norm(add(dir, mul(n, -d)));
};

/** Cell pattern: distance to the nearest border between random cells (0 on the border), and the cell's random tone. */
export function cells(x: number, y: number, z: number): { edge: number; tone: number } {
  const [i, j, k] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  let a = 9;
  let b = 9;
  let tone = 0;
  for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) for (let w = -1; w <= 1; w++) {
    const [ci, cj, ck] = [i + u, j + v, k + w];
    const q = (s: number): number => noise(ci * 7.13 + s * 31.7 + 0.5, cj * 5.77 + s * 17.3 + 0.5, ck * 6.41 + s * 11.9 + 0.5);
    const d = Math.hypot(ci + 0.15 + 0.7 * q(1) - x, cj + 0.15 + 0.7 * q(2) - y, ck + 0.15 + 0.7 * q(3) - z);
    if (d < a) {
      b = a;
      a = d;
      tone = q(4);
    } else if (d < b) b = d;
  }
  return { edge: b - a, tone };
}

export function furTexel(p: V3, n: V3, flow: V3, light: V3, dark: V3, freq = 220): Texel {
  const t = along(flow, n);
  const s = streaks(p, t, freq, 6.6 / freq) * 0.6 + streaks(p, t, freq * 0.37, 4.4 / freq * 2, 5) * 0.4;
  const blotch = 0.86 + 0.28 * fbm(p[0] * 7, p[1] * 7, p[2] * 7, 2);
  return { c: mul(mix3(dark, light, clamp(s * 1.5 - 0.25)), blotch), rough: 0.93, h: (s * 1.1) / freq };
}

/** Bare skin with blotches, pores and fine wrinkles. */
export function skinTexel(p: V3, base: V3, blotch: V3, scale: number): Texel {
  const f = fbm(p[0] * 9 * scale, p[1] * 9 * scale, p[2] * 9 * scale, 4);
  const g = fbm(p[0] * 60 * scale, p[1] * 40 * scale, p[2] * 60 * scale, 3);
  return { c: mul(mix3(base, blotch, smooth(0.42, 0.68, f)), 0.84 + g * 0.32), rough: 0.66, h: (g * 0.05) / scale / 20 };
}

/** Overlapping scales. */
export function scaleTexel(p: V3, light: V3, dark: V3, size: number): Texel {
  const { edge, tone } = cells(p[0] / size, p[1] / size, p[2] / size);
  const up = smooth(0, 0.35, edge);
  return { c: mul(mix3(dark, light, 0.25 + 0.75 * up), 0.82 + tone * 0.36), rough: 0.55, h: up * size * 0.09 };
}

/** Weathered rock with cracks. `crack` is 1 in the deepest cracks. */
export function stoneTexel(p: V3, light: V3, dark: V3, size: number): Texel & { crack: number } {
  const w = 0.35;
  const q: V3 = [p[0] / size + w * fbm(p[0] * 3 / size, p[1] * 3 / size, p[2] * 3 / size, 2), p[1] / size + w * fbm(p[1] * 3 / size + 9, p[2] * 3 / size, p[0] * 3 / size, 2), p[2] / size];
  const { edge, tone } = cells(q[0], q[1], q[2]);
  const f = fbm((p[0] * 5) / size, (p[1] * 5) / size, (p[2] * 5) / size, 4);
  const crack = 1 - smooth(0.012, 0.07, edge);
  return { c: mul(mix3(dark, light, clamp(f * 1.3 - 0.15 + (tone - 0.5) * 0.25)), 1 - crack * 0.6), rough: 0.88, h: (f * 0.04 - crack * 0.05) * size, crack };
}

/** Rough cloth: weave, folds and grime. `v` runs down the cloth in metres. */
export function clothTexel(p: V3, base: V3, grime: V3, uv: readonly [number, number] | null = null): Texel {
  const [u, v] = uv ?? [p[0] + p[2], p[1]];
  const weave = Math.sin(u * 1500) * Math.sin(v * 1500);
  const fold = fbm(u * 26, v * 4.5, 3, 3);
  const dirt = fbm(p[0] * 8 + 2, p[1] * 8, p[2] * 8, 4);
  return { c: mul(mix3(base, grime, smooth(0.45, 0.72, dirt)), 0.68 + fold * 0.6 + weave * 0.04), rough: 0.95, h: fold * 0.006 + weave * 0.0002 };
}

/** Wood with the grain along `dir`. */
export function woodTexel(p: V3, dir: V3, light: V3, dark: V3): Texel {
  const s = streaks(p, dir, 160, 0.09, 9) * 0.55 + streaks(p, dir, 48, 0.2, 7) * 0.45;
  const split = smooth(0.24, 0.14, s);
  return { c: mul(mix3(dark, light, s), 1 - split * 0.55), rough: 0.86, h: s * 0.0022 - split * 0.0015 };
}

/** Old iron: dark metal eaten by rust. */
export function ironTexel(p: V3, rust = 0.5): Texel {
  const f = fbm(p[0] * 22, p[1] * 22, p[2] * 22, 4);
  const g = noise(p[0] * 240, p[1] * 240, p[2] * 240);
  const r = smooth(0.62 - rust * 0.3, 0.8 - rust * 0.3, f);
  return { c: mul(mix3([0.46, 0.44, 0.42], mix3([0.36, 0.2, 0.12], [0.52, 0.32, 0.19], g), r), 0.75 + g * 0.3), rough: 0.44 + r * 0.42, metal: 0.45 * (1 - r), h: r * 0.0008 + g * 0.0003 };
}

export const leatherTexel = (p: V3, base: V3): Texel => {
  const f = fbm(p[0] * 45, p[1] * 45, p[2] * 45, 4);
  const w = fbm(p[0] * 9, p[1] * 9, p[2] * 9, 3);
  return { c: mul(base, 0.6 + f * 0.45 + w * 0.35), rough: 0.74, h: f * 0.0012 };
};

/** Common strips for claws, horns, teeth and hair. */
export const hornSwatch = (root: V3, tip: V3, rings = 0) => (u: number, v: number): Texel => {
  const ring = rings ? Math.abs(Math.sin(v * Math.PI * rings)) : 1;
  return { c: mul(mix3(root, tip, smooth(0, 0.9, v)), (0.75 + ring * 0.25) * (0.9 + u * 0.2)), rough: 0.45, h: rings ? ring * 0.0015 : 0 };
};
export const eyeSwatch = (pupil: V3, iris: V3, white: V3, a = 0.17, b = 0.32) => (_: number, v: number): Texel => ({ c: v < a ? pupil : v < b ? iris : white, rough: 0.08 });

// --------------------------------------------------------------------------- human-like heads, skirts

export interface HeadFrame {
  /** Middle of the skull. */
  readonly at: V3;
  /** Chin to crown, metres. */
  readonly size: number;
}
export const headPoint = (h: HeadFrame, p: V3): V3 => add(h.at, mul(p, h.size));

/** Gaunt human head; `flesh` 0 = bare skull, 1 = living. The jaw is a separate piece. */
export function skullShapes(h: HeadFrame, flesh: number, o: { nose?: boolean; ears?: boolean; neckless?: boolean } = {}): { head: Shape[]; jaw: Shape[] } {
  const P = (x: number, y: number, z: number): V3 => headPoint(h, [x, y, z]);
  const S = (x: number, y: number, z: number): V3 => mul([x, y, z], h.size);
  const k = h.size;
  const head: Shape[] = [
    ellipsoid('head', P(0, 0.17, -0.06), S(0.31, 0.33, 0.4), 0.05 * k),
    ellipsoid('head', P(0, -0.04, 0.13), S(0.225 + flesh * 0.03, 0.26, 0.2), 0.12 * k),
    ellipsoid('head', P(0, -0.2, 0.2), S(0.14 + flesh * 0.02, 0.09, 0.13), 0.08 * k),
    ...both((_, m) => [
      capsule('head', m(P(0.03, 0.085, 0.315)), m(P(0.2, 0.09, 0.22)), 0.045 * k, 0.04 * k, 0.05 * k),
      ellipsoid('head', m(P(0.195, -0.075, 0.17)), S(0.06, 0.05, 0.11), 0.06 * k, m([0, 0.5, 0])),
      ellipsoid('head', m(P(0.112, 0.0, 0.32)), S(0.078, 0.066, 0.1), 0.03 * k, [0, 0, 0], true),
      ellipsoid('head', m(P(0.21, -0.2, 0.2)), S(0.06, 0.09, 0.12), 0.08 * k * (1.2 - flesh * 0.5), [0, 0, 0], true),
    ]),
  ];
  if (o.nose) head.push(capsule('head', P(0, 0.03, 0.33), P(0, -0.095, 0.4), 0.025 * k, 0.038 * k, 0.04 * k));
  else head.push(ellipsoid('head', P(0, -0.085, 0.35), S(0.036, 0.06, 0.08), 0.015 * k, [0.2, 0, 0], true));
  if (o.ears) head.push(...both((_, m) => [ellipsoid('head', m(P(0.325, 0.0, -0.03)), S(0.03, 0.1, 0.065), 0.02 * k, m([0, 0.5, -0.2])), ellipsoid('head', m(P(0.35, 0.01, -0.005)), S(0.025, 0.06, 0.035), 0.01 * k, [0, 0, 0], true)]));
  const r = 0.045 + flesh * 0.018;
  const jaw: Shape[] = both((_, m) => [
    capsule('jaw', m(P(0.2, -0.1, 0.02)), m(P(0.17, -0.3, 0.05)), 0.035 * k, r * k, 0.03 * k),
    capsule('jaw', m(P(0.17, -0.3, 0.05)), m(P(0.06, -0.41, 0.25)), r * k, r * 1.1 * k, 0.04 * k),
  ]);
  jaw.push(capsule('jaw', P(-0.05, -0.41, 0.26), P(0.05, -0.41, 0.26), 0.055 * k, 0.055 * k, 0.05 * k));
  if (flesh > 0) jaw.push(ellipsoid('jaw', P(0, -0.38, 0.12), S(0.14, 0.05, 0.15), 0.05 * k));
  return { head, jaw };
}

/** Rows of teeth for `skullShapes`. */
export function skullTeeth(h: HeadFrame, o: { long: number; count?: number; width?: number }): Chart[] {
  const out: Chart[] = [];
  const n = o.count ?? 8;
  const r = rng(11);
  for (const upper of [true, false]) for (let i = 0; i < n; i++) {
    const a = ((i + 0.5) / n) * 2 - 1;
    const x = Math.sin(a * 1.25) * (upper ? 0.125 : 0.115);
    const z = (upper ? 0.17 : 0.155) + Math.cos(a * 1.25) * (upper ? 0.155 : 0.145);
    const y = upper ? -0.25 : -0.365;
    const l = o.long * (0.75 + r() * 0.5) * (Math.abs(Math.abs(a) - 0.4) < 0.15 ? 1.35 : 1);
    const from = headPoint(h, [x, y, z]);
    out.push(spike(from, add(from, [0, (upper ? -1 : 1) * l * h.size, 0]), (o.width ?? 0.022) * h.size, [[upper ? 'head' : 'jaw', 1]], 'tooth', { sides: 4, tint: r() }));
  }
  return out;
}

export const headEyes = (h: HeadFrame, r = 0.052, z = 0.236): Chart[] =>
  SIDES.map(([, m]) => ball(m(headPoint(h, [0.112, 0.0, z])) as V3, r * h.size, m([0.12, -0.05, 1]) as V3, [['head', 1]], 'eye', { seg: 8, rings: 6 }));

export interface SkirtOptions {
  readonly piece: string;
  readonly top: { readonly y: number; readonly z: number; readonly rx: number; readonly rz: number };
  readonly bottom: { readonly y: number; readonly z: number; readonly rx: number; readonly rz: number };
  /** Raggedness of the hem, metres. */
  readonly jag: number;
  readonly cols?: number;
  readonly rows?: number;
  readonly seed?: number;
  /** Lets the hem follow the legs, 0..1. */
  readonly follow?: number;
  /** Extra length by angle (0 = front, ±PI = back). */
  readonly longer?: (angle: number) => number;
  readonly bones?: { readonly top: string; readonly left: string; readonly right: string };
}

/** Ragged cloth hanging around the hips. */
export function skirt(o: SkirtOptions): Chart[] {
  const cols = o.cols ?? 18;
  const rows = o.rows ?? 4;
  const r = rng(o.seed ?? 3);
  const b = o.bones ?? { top: 'hips', left: 'thighL', right: 'thighR' };
  const hem = Array.from({ length: cols }, (_, i) => (i % 2 ? 1 : -0.35) * o.jag * (0.4 + r() * 0.9));
  const wave = Array.from({ length: cols }, () => 0.94 + r() * 0.14);
  return sheet(
    Array.from({ length: rows }, (_, j) => {
      const v = j / (rows - 1);
      return Array.from({ length: cols }, (_, i) => {
        const a = (i / cols) * Math.PI * 2;
        const fold = 1 + (wave[i] - 1) * v;
        const rx = (o.top.rx + (o.bottom.rx - o.top.rx) * v) * fold;
        const rz = (o.top.rz + (o.bottom.rz - o.top.rz) * v) * fold;
        const turn = a > Math.PI ? a - Math.PI * 2 : a;
        const y = o.top.y + (o.bottom.y - (o.longer?.(turn) ?? 0) - o.top.y) * v - (j === rows - 1 ? hem[i] : 0);
        const x = Math.sin(a) * rx;
        const side = smooth(-0.6, 0.6, Math.sin(a));
        const f = (o.follow ?? 0.7) * v;
        return { p: [x, y, o.top.z + (o.bottom.z - o.top.z) * v + Math.cos(a) * rz] as V3, skin: [[b.top, 1 - f], [b.left, f * side], [b.right, f * (1 - side)]].filter((s) => (s[1] as number) > 0.001) as Array<[string, number]> };
      });
    }),
    { piece: o.piece, closed: true, density: 0.8 },
  );
}

// --------------------------------------------------------------------------- hard-edged parts, wings

export interface Section {
  readonly at: V3;
  /** Half width along `wide`, half height across it. */
  readonly w: number;
  readonly h: number;
  readonly skin: SkinWeight;
}

/** Solid with crisp edges swept through the sections: boards, straps, blades (`diamond`). `wide` stays fixed. */
export function loft(piece: string, sections: readonly Section[], wide: V3, o: { diamond?: boolean; density?: number; caps?: boolean } = {}): Chart {
  const chart: Chart = { verts: [], tris: [], piece, material: 'skin', density: o.density ?? 1 };
  const n = sections.length;
  const corners = sections.map((s, i) => {
    const t = norm(sub(sections[Math.min(i + 1, n - 1)].at, sections[Math.max(i - 1, 0)].at));
    const h = norm(cross(t, wide));
    const at = (a: number, b: number): V3 => add(s.at, add(mul(wide, a * s.w), mul(h, b * s.h)));
    return o.diamond ? [at(1, 0), at(0, 1), at(-1, 0), at(0, -1)] : [at(1, -1), at(1, 1), at(-1, 1), at(-1, -1)];
  });
  let u0 = 0;
  for (let f = 0; f < 4; f++) {
    const g = (f + 1) % 4;
    let v = 0;
    const wide1 = Math.max(...corners.map((c) => len(sub(c[f], c[g]))));
    for (let i = 0; i < n - 1; i++) {
      const [a, b, c, d] = [corners[i][f], corners[i][g], corners[i + 1][g], corners[i + 1][f]];
      let nn = cross(sub(c, a), sub(d, b));
      if (len(nn) < 1e-12) nn = cross(sub(b, a), sub(d, a));
      const mid = mul(add(add(a, b), add(c, d)), 0.25);
      const from = mul(add(sections[i].at, sections[i + 1].at), 0.5);
      nn = norm(nn);
      if (nn[0] * (mid[0] - from[0]) + nn[1] * (mid[1] - from[1]) + nn[2] * (mid[2] - from[2]) < 0) nn = mul(nn, -1);
      const step = len(sub(sections[i + 1].at, sections[i].at));
      const k = chart.verts.length;
      const half = len(sub(a, b)) / 2;
      const half2 = len(sub(c, d)) / 2;
      const uc = u0 + wide1 / 2;
      chart.verts.push({ p: a, n: nn, skin: sections[i].skin, uv: [uc - half, v] }, { p: b, n: nn, skin: sections[i].skin, uv: [uc + half, v] }, { p: c, n: nn, skin: sections[i + 1].skin, uv: [uc + half2, v + step] }, { p: d, n: nn, skin: sections[i + 1].skin, uv: [uc - half2, v + step] });
      chart.tris.push(k, k + 1, k + 2, k, k + 2, k + 3);
      v += step;
    }
    u0 += wide1 + 0.004;
  }
  if (o.caps !== false) for (const i of [0, n - 1]) {
    const c = corners[i];
    if (len(sub(c[0], c[2])) < 1e-4) continue;
    const t = norm(sub(sections[i].at, sections[i ? n - 2 : 1].at));
    const k = chart.verts.length;
    const x = norm(sub(c[1], c[0]));
    const y = cross(t, x);
    const uv = c.map((p) => {
      const d = sub(p, c[0]);
      return [d[0] * x[0] + d[1] * x[1] + d[2] * x[2], d[0] * y[0] + d[1] * y[1] + d[2] * y[2]] as const;
    });
    const [mu, mv] = [Math.min(...uv.map((q) => q[0])), Math.min(...uv.map((q) => q[1]))];
    c.forEach((p, j) => chart.verts.push({ p, n: t, skin: sections[i].skin, uv: [u0 + uv[j][0] - mu, uv[j][1] - mv] }));
    u0 += Math.max(...uv.map((q) => q[0])) - mu + 0.004;
    chart.tris.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  return chart;
}

/** Loft between two points with constant section. */
export const board = (piece: string, bone: string, a: V3, b: V3, wide: V3, w: number, h: number, density = 1): Chart =>
  loft(piece, [{ at: a, w, h, skin: [[bone, 1]] }, { at: b, w, h, skin: [[bone, 1]] }], wide, { density });

export interface WingOptions {
  /** Bone of the arm part and of the part beyond the wrist. */
  readonly arm: string;
  readonly tip: string;
  readonly root: V3;
  readonly elbow: V3;
  readonly wrist: V3;
  /** Finger tips, outermost first. */
  readonly tips: readonly V3[];
  /** Where the membrane meets the body. */
  readonly trail: V3;
  /** Bone radius at the wrist. */
  readonly r: number;
  /** How deep the edge curves in between the fingers, 0..1. */
  readonly scallop?: number;
  readonly thumb?: number;
  readonly piece?: { readonly bone: string; readonly skin: string };
  readonly claws?: number;
  readonly tris?: number;
}

/** Bat wing: arm, fingers fanning out from the wrist, membrane between them. */
export function batWing(m: Place, o: WingOptions): Chart[] {
  const names = o.piece ?? { bone: 'wingbone', skin: 'wing' };
  const out: Chart[] = [];
  const r = o.r;
  out.push(...sculpt([
    capsule(o.arm, m(o.root), m(o.elbow), r * 1.5, r * 1.15, r),
    capsule(o.arm, m(o.elbow), m(o.wrist), r * 1.15, r, r),
    ellipsoid(o.arm, m(o.wrist), [r * 1.35, r * 1.35, r * 1.35], r),
  ], { piece: names.bone, cell: r * 0.55, tris: o.tris ?? 160, soft: r }));
  const bow = (p: V3, t: number): V3 => {
    const d = sub(p, o.wrist);
    const l = len(d);
    return add(add(o.wrist, mul(d, t)), mul([Math.sign(o.wrist[0]) * 0.6, 0.45, -0.25], l * 0.12 * Math.sin(Math.PI * t)));
  };
  for (const tip of o.tips) {
    out.push(tube([0, 0.3, 0.62, 0.95].map((t, i) => ({ at: m(bow(tip, t)), r: r * (0.75 - i * 0.15), skin: [[o.tip, 1]] as const })), 5, { piece: names.bone, density: 0.8 }));
    if (o.claws) out.push(spike(m(bow(tip, 0.93)), m(add(bow(tip, 1), [0, -o.claws, 0])), r * 0.4, [[o.tip, 1]], 'claw', { sides: 4 }));
  }
  if (o.thumb) out.push(spike(m(add(o.wrist, [0, r * 0.5, 0])), m(add(o.wrist, [o.thumb * 0.1, o.thumb, o.thumb * 0.55])), r, [[o.arm, 1]], 'claw', { sides: 5, steps: 3, bend: m([o.thumb * 0.1, o.thumb * 0.16, -o.thumb * 0.12]) }));
  const spokes: Array<{ at: (t: number) => V3; tip: number }> = [
    ...o.tips.map((tip) => ({ at: (t: number): V3 => bow(tip, t * 0.97), tip: 1 })),
    { at: (t: number): V3 => mix3(o.wrist, o.trail, t), tip: 0 },
    { at: (t: number): V3 => (t < 0.5 ? mix3(o.wrist, o.elbow, t * 2) : mix3(o.elbow, o.root, t * 2 - 1)), tip: 0 },
  ];
  const parts = 3;
  const cols = (spokes.length - 1) * parts + 1;
  const rows = 5;
  const grid: SheetPoint[][] = Array.from({ length: rows }, (_, j) => {
    const v = 0.04 + (j / (rows - 1)) * 0.96;
    return Array.from({ length: cols }, (_, i) => {
      const s = Math.min(spokes.length - 2, Math.floor(i / parts));
      const f = i / parts - s;
      const cut = s === spokes.length - 2 ? 0 : (o.scallop ?? 0.22) * Math.sin(Math.PI * f) * v;
      const p = mix3(mix3(spokes[s].at(v), spokes[s + 1].at(v), f), o.wrist, cut);
      const w = spokes[s].tip + (spokes[s + 1].tip - spokes[s].tip) * f;
      return { p: m(p), skin: (w > 0.99 ? [[o.tip, 1]] : w < 0.01 ? [[o.arm, 1]] : [[o.tip, w], [o.arm, 1 - w]]) as SkinWeight };
    });
  });
  out.push(...sheet(grid, { piece: names.skin, density: 0.6 }));
  return out;
}

/** First point of the surface between `from` and `to`. */
export function onSurface(field: Field, from: V3, to: V3): V3 {
  const d = norm(sub(to, from));
  let p = from;
  for (let i = 0; i < 80; i++) {
    const v = field(p[0], p[1], p[2]);
    if (v < 0.0008) break;
    p = add(p, mul(d, v * 0.8));
  }
  return p;
}

/** Row of thorns along a line on the surface. */
export function thorns(field: Field, shapes: readonly Shape[], points: ReadonlyArray<{ from: V3; to: V3; size: number; lean?: V3 }>, swatch: string, soft: number, flat = 0.45): Chart[] {
  return points.map(({ from, to, size, lean }) => {
    const p = onSurface(field, from, to);
    const out = norm(add(norm(sub(from, to)), lean ?? [0, 0, 0]));
    return spike(add(p, mul(out, -size * 0.25)), add(p, mul(out, size)), size * 0.42, skinFrom(shapes, p, soft), swatch, { sides: 4, flat });
  });
}

/** Rough block of stone sitting on a surface: flat faces, leaning top. `out` points away from the body. */
export function rock(bone: string, at: V3, out: V3, size: V3, seed: number, piece = 'rock'): Chart {
  const r = rng(seed);
  const n = norm(out);
  const u = norm(cross(Math.abs(n[1]) > 0.9 ? [0, 0, 1] : [0, 1, 0], n));
  const v = cross(n, u);
  const sides = 5 + Math.floor(r() * 2);
  const spin = r() * 6;
  const lean: V3 = add(mul(u, (r() - 0.5) * size[0] * 0.5), mul(v, (r() - 0.5) * size[1] * 0.5));
  const corner = Array.from({ length: sides }, (_, i) => {
    const a = spin + ((i + (r() - 0.5) * 0.6) / sides) * Math.PI * 2;
    return { p: add(mul(u, Math.cos(a) * size[0]), mul(v, Math.sin(a) * size[1])), top: 0.45 + r() * 0.3, h: 0.7 + r() * 0.5 };
  });
  const base = corner.map((c) => add(add(at, c.p), mul(n, -size[2] * 0.5)));
  const top = corner.map((c) => add(add(add(at, mul(c.p, c.top)), lean), mul(n, size[2] * c.h)));
  const chart: Chart = { verts: [], tris: [], piece, material: 'skin', density: 0.8 };
  let shift = 0;
  const face = (pts: readonly V3[]): void => {
    let m = norm(cross(sub(pts[1], pts[0]), sub(pts[2], pts[0])));
    const mid = mul(pts.reduce((a, b) => add(a, b)), 1 / pts.length);
    const flip = m[0] * (mid[0] - at[0]) + m[1] * (mid[1] - at[1]) + m[2] * (mid[2] - at[2]) < 0;
    if (flip) m = mul(m, -1);
    const x = norm(sub(pts[1], pts[0]));
    const y = cross(m, x);
    const uv = pts.map((p) => {
      const d = sub(p, pts[0]);
      return [d[0] * x[0] + d[1] * x[1] + d[2] * x[2], d[0] * y[0] + d[1] * y[1] + d[2] * y[2]] as const;
    });
    const [lu, lv] = [Math.min(...uv.map((q) => q[0])), Math.min(...uv.map((q) => q[1]))];
    const k = chart.verts.length;
    pts.forEach((p, i) => chart.verts.push({ p, n: m, skin: [[bone, 1]], uv: [shift + uv[i][0] - lu, uv[i][1] - lv] }));
    shift += Math.max(...uv.map((q) => q[0])) - lu + 0.006;
    for (let i = 1; i < pts.length - 1; i++) chart.tris.push(k, ...(flip ? [k + i + 1, k + i] : [k + i, k + i + 1]));
  };
  for (let i = 0; i < sides; i++) face([base[i], base[(i + 1) % sides], top[(i + 1) % sides], top[i]]);
  face(top);
  return chart;
}

/** Band of armour lying over a body: follows the surface from one flank to the other at `z`, `from`..`to` in radians off the top. */
export function plateOver(field: Field, shapes: readonly Shape[], o: { z: number; y: number; from: number; to: number; w: number; lift?: number; thick?: number; piece?: string; steps?: number; slant?: number }): Chart {
  const n = o.steps ?? 8;
  return loft(o.piece ?? 'steel', Array.from({ length: n + 1 }, (_, i) => {
    const a = o.from + ((o.to - o.from) * i) / n;
    const z = o.z + (o.slant ?? 0) * Math.abs(a);
    const c: V3 = [0, o.y, z];
    const p = onSurface(field, add(c, [Math.sin(a) * 0.8, Math.cos(a) * 0.8, 0]), c);
    const edge = i === 0 || i === n ? 0.45 : 1;
    return { at: add(p, mul(norm([Math.sin(a), Math.cos(a), 0]), o.lift ?? 0.01)), w: o.w * edge, h: o.thick ?? 0.009, skin: skinFrom(shapes, p, 0.03) };
  }), [0, 0, 1], { density: 0.9 });
}
