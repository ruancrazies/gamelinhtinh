/**
 * Four-legged frames and beast heads. Everything here is sculpted one metre tall and brought to size by `scaled`, so
 * proportions and hair stay comparable between species.
 */
import type { CreatureSource, Texel } from './bake.ts';
import { add, ball, capsule, ellipsoid, fbm, mix3, mul, rng, sculpt, smooth, spike, sub, type BoneDef, type Chart, type Shape, type V3 } from './sculpt.ts';
import { blend, both, cells, chain, foot, pairBones, SIDES, type FootOptions } from './kit.ts';

/** Joints on the midline and on the left side. */
export interface Quad {
  readonly hips: V3;
  readonly spine: V3;
  readonly chest: V3;
  readonly neck: V3;
  readonly head: V3;
  readonly jaw: V3;
  readonly shoulder: V3;
  readonly elbow: V3;
  readonly wrist: V3;
  readonly hip: V3;
  readonly knee: V3;
  readonly hock: V3;
  /** Joint just above the hind paw. */
  readonly toe: V3;
  readonly tail: readonly V3[];
}

export const quadBones = (q: Quad): BoneDef[] => [
  { name: 'root', parent: null, at: [0, 0, 0] },
  { name: 'hips', parent: 'root', at: q.hips },
  { name: 'spine', parent: 'hips', at: q.spine },
  { name: 'chest', parent: 'spine', at: q.chest },
  { name: 'neck', parent: 'chest', at: q.neck },
  { name: 'head', parent: 'neck', at: q.head },
  { name: 'jaw', parent: 'head', at: q.jaw },
  ...pairBones('arm', 'chest', q.shoulder),
  ...pairBones('forearm', 'arm*', q.elbow),
  ...pairBones('hand', 'forearm*', q.wrist),
  ...pairBones('thigh', 'hips', q.hip),
  ...pairBones('shin', 'thigh*', q.knee),
  ...pairBones('foot', 'shin*', q.hock),
  ...pairBones('toe', 'foot*', q.toe),
  ...chain('tail', 'hips', q.tail),
];

export interface QuadLegs {
  /** Radii at shoulder, elbow, wrist; half width, height and length of the shoulder muscle. */
  readonly front: readonly [number, number, number];
  readonly blade: V3;
  /** Radii at hip, knee, hock, hind paw; size of the haunch. */
  readonly hind: readonly [number, number, number, number];
  readonly haunch: V3;
  readonly k: number;
}

export const quadLegs = (q: Quad, l: QuadLegs): Shape[] =>
  both((s, m) => [
    ellipsoid(`arm${s}`, m(add(mix3(q.shoulder, q.elbow, 0.15), [0, 0.02, 0])), l.blade, l.k * 1.3, [-0.25, 0, 0]),
    capsule(`arm${s}`, m(q.shoulder), m(q.elbow), l.front[0], l.front[1], l.k),
    capsule(`forearm${s}`, m(q.elbow), m(q.wrist), l.front[1] * 0.95, l.front[2], l.k * 0.6),
    capsule(`forearm${s}`, m(mix3(q.elbow, q.wrist, 0.08)), m(mix3(q.elbow, q.wrist, 0.38)), l.front[1] * 1.08, l.front[1] * 0.8, l.k * 0.7),
    ellipsoid(`thigh${s}`, m(add(mix3(q.hip, q.knee, 0.35), [0, 0, -l.haunch[2] * 0.15])), l.haunch, l.k * 1.3, [0.3, 0, 0]),
    capsule(`thigh${s}`, m(q.hip), m(q.knee), l.hind[0], l.hind[1], l.k),
    capsule(`shin${s}`, m(q.knee), m(q.hock), l.hind[1] * 0.95, l.hind[2], l.k * 0.7),
    capsule(`shin${s}`, m(add(mix3(q.knee, q.hock, 0.2), [0, 0, -l.hind[1] * 0.3])), m(mix3(q.knee, q.hock, 0.55)), l.hind[1] * 0.85, l.hind[2] * 1.1, l.k),
    capsule(`foot${s}`, m(q.hock), m(q.toe), l.hind[2] * 0.95, l.hind[3], l.k * 0.4),
  ]);

/** Four clawed paws; hind ones slightly smaller. */
export const paws = (q: Quad, o: FootOptions): Chart[] =>
  SIDES.flatMap(([s, m]) => [
    ...foot(s, m, q.wrist, { ...o, piece: 'paw', bone: 'hand' }),
    ...foot(s, m, q.toe, { ...o, length: o.length * 0.94, width: o.width * 0.92, piece: 'paw', bone: 'toe', ankle: o.ankle * 0.95 }),
  ]);

/** Cloven hooves, wide at the ground. `size` is their length. */
export const hooves = (q: Quad, size: number, cloven = true, hands = true, tris = 120): Chart[] =>
  SIDES.flatMap(([s, m]) =>
    ([[`hand${s}`, q.wrist], [`toe${s}`, q.toe]] as const).slice(hands ? 0 : 1).flatMap(([bone, at]) => {
      const h = size;
      const halves = cloven ? [-1, 1] : [0];
      const shapes = halves.flatMap((c) => [
        capsule(bone, m(add(at, [c * h * 0.12, 0, 0])), m([at[0] + c * h * 0.2, h * 0.24, at[2] + h * 0.28]), h * 0.3, h * (cloven ? 0.24 : 0.42), h * (cloven ? 0.05 : 0.1)),
        // flat sole
        ellipsoid(bone, m([at[0], -h * 0.5, at[2] + h * 0.2]), [h * 2, h * 0.5, h * 2], 0.002, [0, 0, 0], true),
      ]);
      if (cloven) shapes.push(...[-1, 1].map((c) => capsule(bone, m([at[0] + c * h * 0.16, at[1] * 0.95, at[2] - h * 0.24]), m([at[0] + c * h * 0.2, at[1] * 0.6, at[2] - h * 0.36]), h * 0.1, h * 0.07, 0.003)));
      return sculpt(shapes, { piece: 'hoof', cell: h * 0.085, tris, soft: 0.02 });
    }),
  );

// --------------------------------------------------------------------------- heads

export interface BeastHead {
  /** Middle of the skull. */
  readonly at: V3;
  /** Skull and muzzle together are about 0.9 of this long. */
  readonly size: number;
  /** Turned to the left, radians. */
  readonly yaw?: number;
  /** Muzzle tipped down, radians. */
  readonly pitch?: number;
  readonly bone?: string;
  readonly jawBone?: string;
  /** Muzzle length and half width; half width of the skull. */
  readonly long?: number;
  readonly wide?: number;
  readonly skull?: number;
  /** Half height of the skull. */
  readonly tall?: number;
  readonly teeth?: number;
  /** Small teeth behind each canine. */
  readonly molars?: number;
  /** Size of the nose relative to the muzzle. */
  readonly snout?: number;
  readonly eye?: number;
  /** Middle of the left eye socket, head space. */
  readonly eyeAt?: V3;
  /** Lowers the muzzle below the brow, as on cats. */
  readonly drop?: number;
  /** Heavy slanted brows, 0..1. */
  readonly frown?: number;
}

export interface BuiltHead {
  /** From head space (skull at the origin, looking along +Z, unit size) to the creature. */
  readonly P: (x: number, y: number, z: number) => V3;
  readonly local: (p: V3) => V3;
  readonly jawAt: V3;
  readonly head: Shape[];
  readonly jaw: Shape[];
  /** Teeth and eyes. */
  readonly parts: Chart[];
  /** Where to paint what, each 0..1. */
  readonly marks: (p: V3, n: V3, jaw: boolean) => { nose: number; mouth: number; socket: number; muzzle: number };
}

export function beastHead(o: BeastHead): BuiltHead {
  const { at, size: S } = o;
  const [L, W, K] = [o.long ?? 0.42, o.wide ?? 0.1, o.skull ?? 0.2];
  const [bone, jb] = [o.bone ?? 'head', o.jawBone ?? 'jaw'];
  const yaw = o.yaw ?? 0;
  const pitch = o.pitch ?? 0;
  const [c, s, cp, sp] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)];
  const D = (x: number, y: number, z: number): V3 => {
    const w = y * sp + z * cp;
    return [x * c + w * s, y * cp - z * sp, -x * s + w * c];
  };
  const P = (x: number, y: number, z: number): V3 => add(at, mul(D(x, y, z), S));
  const local = (p: V3): V3 => {
    const d = mul(sub(p, at), 1 / S);
    const w = d[0] * s + d[2] * c;
    return [d[0] * c - d[2] * s, d[1] * cp + w * sp, w * cp - d[1] * sp];
  };
  const E = (b: string, x: number, y: number, z: number, r: V3, k: number, rot: V3 = [0, 0, 0], carve = false): Shape => ellipsoid(b, P(x, y, z), mul(r, S), k * S, [rot[0] + pitch, rot[1] + yaw, rot[2]], carve);
  const C = (b: string, a: V3, d: V3, ra: number, rb: number, k: number): Shape => capsule(b, P(...(a as [number, number, number])), P(...(d as [number, number, number])), ra * S, rb * S, k * S);
  const tip = 0.2 + L;
  const eye = o.eye ?? 0.032;
  const [ex, ey, ez] = o.eyeAt ?? [K * 0.62, 0.028, 0.205];
  const drop = o.drop ?? 0;
  const frown = o.frown ?? 0;
  const snout = o.snout ?? 1;
  const pair = [1, -1];
  const head: Shape[] = [
    E(bone, 0, 0, 0, [K, o.tall ?? 0.185, 0.25], 0.05),
    C(bone, [0, 0.02 - drop, 0.14], [0, -0.035 - drop * 0.5, tip], W * 1.1, W * 0.72, 0.08),
    E(bone, 0, -0.03, tip + W * 0.45, [W * 0.5 * snout, W * 0.36 * snout, W * 0.3], 0.02),
    ...pair.flatMap((d) => [
      E(bone, d * K * 0.62, -0.05, 0.07, [K * 0.5, 0.115, 0.16], 0.07),
      C(bone, [d * W * 0.55, -0.06, 0.18], [d * W * 0.42, -0.085, tip - 0.02], W * 0.56, W * 0.5, 0.03),
      E(bone, d * K * 0.5, 0.074, 0.19, [K * 0.44, 0.032, 0.08], 0.018, [0.35, d * 0.35, -d * 0.5]),
      E(bone, d * ex * 1.03, ey, ez + 0.013, [eye * 1.25, eye * 0.95, eye * 1.2], 0.018, [0, 0, 0], true),
      ...(frown ? [C(bone, [d * ex * 0.4, ey + eye * 0.75, ez + 0.055], [d * ex * 1.55, ey + eye * 1.9, ez - 0.055], 0.034 * frown, 0.03 * frown, 0.014)] : []),
      E(bone, d * W * 0.24, -0.028, tip + W * 0.72, [W * 0.13, W * 0.11, W * 0.16], 0.004, [0, 0, 0], true),
    ]),
    E(bone, 0, -0.16, 0.2 + L * 0.45, [W * 0.72, 0.062, L * 0.62], 0.012, [0, 0, 0], true),
  ];
  const jaw: Shape[] = [
    ...pair.map((d) => C(jb, [d * K * 0.55, -0.12, 0.03], [d * W * 0.32, -0.2, tip - 0.08], 0.06, 0.036, 0.03)),
    E(jb, 0, -0.195, 0.2 + L * 0.35, [W * 0.62, 0.03, L * 0.62], 0.04),
    E(jb, 0, -0.168, 0.2 + L * 0.4, [W * 0.36, 0.026, L * 0.42], 0.012),
  ];
  const parts: Chart[] = [];
  const T = o.teeth ?? 0.1;
  const tooth = (b: string, a: V3, d: V3, r: number, bend = 0): void =>
    void parts.push(spike(P(...(a as [number, number, number])), P(...(d as [number, number, number])), r * S, [[b, 1]], 'tooth', { sides: 4, tint: (a[0] * 7 + a[2] * 3 + 9) % 1, ...(bend ? { steps: 2, bend: mul(D(0, 0, bend), S) } : {}) }));
  for (const d of pair) {
    tooth(bone, [d * W * 0.6, -0.1, tip - 0.035], [d * W * 0.56, -0.12 - T, tip - 0.05], T * 0.21, 0.012);
    tooth(jb, [d * W * 0.44, -0.18, tip - 0.09], [d * W * 0.5, -0.17 + T * 0.75, tip - 0.075], T * 0.18, 0.01);
    for (let i = 0; i < (o.molars ?? 4); i++) {
      const z = tip - 0.12 - i * L * 0.17;
      tooth(bone, [d * W * (0.66 + i * 0.09), -0.1, z], [d * W * (0.64 + i * 0.09), -0.115 - T * 0.38, z - 0.008], T * 0.17);
      tooth(jb, [d * W * (0.5 + i * 0.12), -0.18, z - 0.03], [d * W * (0.52 + i * 0.12), -0.17 + T * 0.34, z - 0.035], T * 0.16);
    }
    tooth(bone, [d * W * 0.2, -0.1, tip + 0.012], [d * W * 0.2, -0.11 - T * 0.32, tip + 0.012], T * 0.15);
    parts.push(ball(P(d * ex * 0.92, ey - 0.002, ez - 0.019), eye * S, D(d * 0.62, 0.05, 0.78), [[bone, 1]], 'eye', { seg: 8, rings: 5 }));
  }
  return {
    P, local, head, jaw, parts,
    jawAt: P(0, -0.09, 0.02),
    marks: (p, n, isJaw) => {
      const q = local(p);
      const ax = Math.abs(q[0]);
      const nose = isJaw ? 0 : smooth(W * 0.78 * snout, W * 0.62 * snout, Math.hypot(q[0], (q[1] + 0.03) * 1.2, (q[2] - tip - W * 0.62) * 0.9));
      const inside = isJaw
        ? smooth(0.15, 0.6, n[1]) * smooth(0.02, 0.1, q[2]) * smooth(W * 0.95, W * 0.7, ax - Math.max(0, (tip - q[2]) * 0.15))
        : smooth(-0.35, -0.75, n[1]) * smooth(0.12, 0.2, q[2]) * smooth(-0.06, -0.085, q[1]) * smooth(W * 1.0, W * 0.75, ax);
      const socket = smooth(eye * 2.1, eye * 1.05, Math.hypot(ax - ex, q[1] - ey, q[2] - ez));
      return { nose, mouth: inside, socket, muzzle: smooth(0.22, 0.4, q[2]) };
    },
  };
}

/** Pointed ear cupped forwards: an outer leaf and a darker inner one. */
export function pointedEar(h: BuiltHead, size: number, side: number, o: { at: V3; tip: V3; wide: number; bone?: string }): Chart[] {
  const at = h.P(side * o.at[0], o.at[1], o.at[2]);
  const tip = h.P(side * o.tip[0], o.tip[1], o.tip[2]);
  const skin = [[o.bone ?? 'head', 1]] as const;
  const front = sub(h.P(0, 0, 0.022), h.P(0, 0, 0));
  const bend = mul(sub(h.P(side * 0.03, 0, -0.01), h.P(0, 0, 0)), 1);
  return [
    spike(at, tip, o.wide * size, skin, 'ear', { sides: 7, steps: 3, flat: 0.34, bend, tint: 0.4 }),
    spike(add(add(at, front), mul(sub(tip, at), 0.08)), add(mix3(at, tip, 0.86), front), o.wide * size * 0.66, skin, 'earIn', { sides: 5, steps: 3, flat: 0.3, bend }),
  ];
}

// --------------------------------------------------------------------------- size

/** Brings a creature sculpted at one height to another, relief and all. */
export function scaled(src: CreatureSource, s: number): CreatureSource {
  if (s === 1) return src;
  const field = (f: (x: number, y: number, z: number) => number) => (x: number, y: number, z: number): number => f(x / s, y / s, z / s) * s;
  return {
    ...src,
    bones: src.bones.map((b) => ({ ...b, at: mul(b.at, s) })),
    charts: src.charts.map((c) => ({
      ...c,
      field: c.field && field(c.field),
      verts: c.verts.map((v) => ({ ...v, p: mul(v.p, s), uv: c.swatch ? v.uv : ([v.uv[0] * s, v.uv[1] * s] as const) })),
    })),
    occluders: src.occluders.map(field),
    aoReach: src.aoReach * s,
    paint: (at) => {
      const t = src.paint({ ...at, p: mul(at.p, 1 / s), uv: [at.uv[0] / s, at.uv[1] / s] });
      return { ...t, h: (t.h ?? 0) * s };
    },
  };
}

// --------------------------------------------------------------------------- shared skin and fire

/** Paints nose, mouth and eye sockets of a beast head over its fur or hide. */
export function headTint(h: BuiltHead, t: Texel, p: V3, n: V3, jaw: boolean, nose: V3 = [0.05, 0.045, 0.045], mouth: V3 = [0.4, 0.13, 0.13]): { t: Texel; bare: number } {
  const k = h.marks(p, n, jaw);
  let out = { ...t, c: mul(t.c, 1 - 0.8 * k.socket) };
  out = blend(out, { c: mul(mouth, 0.8 + 0.4 * fbm(p[0] * 60, p[1] * 60, p[2] * 90, 2)), rough: 0.35 }, k.mouth);
  out = blend(out, { c: nose, rough: 0.35, h: 0.0005 }, k.nose);
  return { t: out, bare: Math.max(k.mouth, k.nose) };
}

/** Round ear cupped forwards, part of the head. */
export const roundEar = (h: BuiltHead, S: number, at: V3, r: number, bone = 'head'): Shape[] =>
  [1, -1].flatMap((d) => [
    ellipsoid(bone, h.P(d * at[0], at[1], at[2]), [r * S, r * 1.05 * S, r * 0.42 * S], 0.02 * S, [0, d * 0.35, -d * 0.35]),
    ellipsoid(bone, h.P(d * at[0], at[1], at[2] + r * 0.42), [r * 0.66 * S, r * 0.7 * S, r * 0.32 * S], 0.008 * S, [0, d * 0.35, -d * 0.35], true),
  ]);

/** Cracks between uneven plates, 1 in the middle of a crack. `size` is that of a plate. */
export function cracksAt(p: V3, size: number, width = 0.035): number {
  const q = mul(p, 1 / size);
  const w = (o: number): number => (fbm(q[0] * 1.5 + o, q[1] * 1.5, q[2] * 1.5, 3) - 0.5) * 1.1;
  return smooth(width, width * 0.2, cells(q[0] + w(1), q[1] + w(5), q[2] + w(9)).edge);
}

/** Tongues of flame from a point, swept along `dir`; colour with `fireSwatch`. */
export function flames(bone: string, at: V3, dir: V3, size: number, count: number, seed: number, spread = 0.45): Chart[] {
  const r = rng(seed);
  return Array.from({ length: count }, (_, i) => {
    const o: V3 = [(r() - 0.5) * size * spread * 1.6, (r() - 0.5) * size * 0.15, (r() - 0.5) * size * spread * 1.6];
    const long = size * (0.6 + 0.6 * r());
    const tip = add(add(at, mul(o, 1.3)), mul(dir, long));
    return spike(add(at, o), tip, size * (0.17 + 0.08 * r()), [[bone, 1]], 'fire', { sides: 4, steps: 3, flat: 0.55, bend: [(i % 2 ? 1 : -1) * size * 0.07, 0, size * 0.05], tint: r() });
  });
}
export const fireSwatch = (u: number, v: number): Texel => ({ c: mix3([1, 0.5, 0.1], [0.75, 0.13, 0.015], v), rough: 1, glow: 0.62 - v * (0.25 + 0.2 * u) });
