/** Building blocks shared by the landmarks and props of Hub City: windows, portals, turrets, roofs, hedges, lamps. */
import * as THREE from 'three';
import { HALF, TAU, archFrame, hash, ring, type Slot, type Writer } from '../structures/kit';

export type V3 = [number, number, number];

/** Colours of the capital: cream stone, terracotta over the citizens, violet slate over the crown. */
export const C = {
  stone: 0xf3d9a8, trim: 0xffedc8, dark: 0xc0a67e, marble: 0xfff4e0, plaster: 0xf6e2b6,
  terracotta: 0xbd5a36, violet: 0x6d659c, slate: 0x5d7292, copper: 0x5f9c8a,
  wood: 0x6b4a30, oak: 0x9a7046, gold: 0xe0ae3e, iron: 0x43464e, glow: 0xffcf7c,
  hedge: 0x3f6e34, leaf: 0x5c8a3e, water: 0x3a8aa4, spray: 0xc8ecf6,
};

/** Fan of points along a circle in the ground plane, as a flat ring sector with thickness. Angles run from +x towards +z. */
export function sector(w: Writer, r0: number, r1: number, y: number, h: number, a0: number, a1: number, slot: Slot, color: number, curve = 16): void {
  const s = new THREE.Shape();
  s.absarc(0, 0, r1, -a1, -a0, false);
  s.absarc(0, 0, r0, -a0, -a1, true);
  s.closePath();
  w.shape(s, h, slot, color, 0, y + h / 2, 0, { rx: -HALF, curve, dirt: 0.1 });
}

/** Arched window with a moulded frame, a sill and glazing bars; stands on y = 0, faces +z. */
export function archWindow(w: Writer, W: number, H: number, frame = C.trim, slot: Slot = 'stone', pointed = false): void {
  w.box(W, H * 0.94, 0.16, 'glow', C.glow);
  w.shape(archFrame(W, H, 0.16 + W * 0.09, pointed), 0.42, slot, frame, 0, 0, 0.06, { dirt: 0 });
  w.box(W + 0.7, 0.2, 0.6, slot, frame, 0, -0.18, 0.1, 0, { dirt: 0 });
  w.box(0.08, H * 0.94, 0.1, 'metal', C.iron, 0, 0, 0.1);
  for (let y = 0.7; y < H * 0.86; y += 0.75) w.box(W, 0.06, 0.1, 'metal', C.iron, 0, y, 0.1);
}

/** Double door of planks with iron straps under a round arch, on two steps; faces +z. */
export function portal(w: Writer, W: number, H: number, frame = C.trim, slot: Slot = 'stone', wood = C.wood): void {
  w.shape(archFrame(W, H, 0.55), 0.9, slot, frame, 0, 0, 0.1);
  w.shape(archFrame(W + 1.1, H + 0.55, 0.22), 0.55, slot, C.dark, 0, 0, 0.1, { dirt: 0 });
  const leaf = new THREE.Shape();
  leaf.moveTo(-W / 2, 0);
  leaf.lineTo(-W / 2, H - W / 2);
  leaf.absarc(0, H - W / 2, W / 2, Math.PI, 0, true);
  leaf.lineTo(W / 2, 0);
  w.shape(leaf, 0.2, 'wood', wood, 0, 0, 0.05, { dirt: 0 });
  w.box(0.07, H, 0.06, 'metal', C.iron, 0, 0, 0.17);
  w.on('detail', () => {
    for (const s of [-1, 1]) {
      for (const t of [0.14, 0.42, 0.66]) w.box(W * 0.4, 0.12, 0.06, 'metal', C.iron, s * W * 0.27, H * t, 0.17);
      w.torus(0.15, 0.035, 'metal', C.gold, s * 0.28, H * 0.4, 0.22, { seg: 12 });
      lantern(w, s * (W / 2 + 1), H * 0.62, 0.35);
    }
  });
  w.box(W + 1.8, 0.24, 1.5, slot, frame, 0, -0.06, 0.75, 0, { dirt: 0 }).box(W + 2.8, 0.2, 2.4, slot, C.dark, 0, -0.16, 1.1, 0, { dirt: 0 });
}

/** Lantern on a wall bracket. */
export function lantern(w: Writer, x: number, y: number, z: number): void {
  w.box(0.06, 0.06, 0.6, 'metal', C.iron, x, y + 0.62, z - 0.1).cyl(0.17, 0.12, 0.42, 'glow', 0xffc870, x, y, z + 0.16, 6);
  w.cone(0.24, 0.24, 'metal', C.iron, x, y + 0.42, z + 0.16, 6).cyl(0.14, 0.14, 0.05, 'metal', C.iron, x, y - 0.05, z + 0.16, 6);
}

/** Stones that dress the edges of a block of W x D from y0 to y1. */
export function quoins(w: Writer, W: number, D: number, y0: number, y1: number, color = C.trim, slot: Slot = 'stone'): void {
  for (const x of [-1, 1]) for (const z of [-1, 1]) for (let i = 0, y = y0; y < y1 - 0.4; i++, y += 0.62) {
    const [a, b] = i % 2 ? [1.05, 0.62] : [0.62, 1.05];
    w.box(a, 0.56, b, slot, color, x * (W / 2 - a / 2 + 0.09), y, z * (D / 2 - b / 2 + 0.09), 0, { dirt: 0 });
  }
}

/** Moulded band around a block. */
export function band(w: Writer, W: number, D: number, y: number, h = 0.36, out = 0.3, color = C.trim, slot: Slot = 'stone'): void {
  w.box(W + out * 2, h, D + out * 2, slot, color, 0, y, 0, 0, { dirt: 0 }).box(W + out, h * 0.6, D + out, slot, color, 0, y - h * 0.6, 0, 0, { dirt: 0 });
}

/** Battlements around a block. */
export function crenels(w: Writer, W: number, D: number, y: number, color = C.stone, slot: Slot = 'stone'): void {
  band(w, W, D, y - 0.1, 0.4, 0.4);
  for (let i = 0; i < 4; i++) {
    const [len, off] = i % 2 ? [D + 0.6, W / 2 + 0.15] : [W + 0.6, D / 2 + 0.15];
    w.at(0, y + 0.3, 0, i * HALF, () => {
      w.box(len, 0.5, 0.42, slot, color, 0, 0, off, 0, { dirt: 0 });
      const n = Math.max(2, Math.round(len / 1.9));
      for (let k = 0; k < n; k++) w.box((len / n) * 0.56, 0.8, 0.42, slot, color, -len / 2 + ((k + 0.5) * len) / n, 0.48, off, 0, { dirt: 0 });
    });
  }
}

/** Swept round roof with a rolled eave, bands of tiles and a gilded finial; `flag` adds a pennant. */
export function coneRoof(w: Writer, r: number, h: number, color: number, seg = 16, flag = 0): void {
  w.lathe([[r * 0.9, -0.12], [r * 1.24, 0], [r * 1.26, 0.16], [r * 1.02, h * 0.12], [r * 0.7, h * 0.34], [r * 0.4, h * 0.62], [0.05, h]], 'roof', color, 0, 0, 0, seg, { dirt: 0, flat: seg <= 8 });
  w.torus(r * 1.24, 0.09, 'metal', C.gold, 0, 0.06, 0, { rx: HALF, seg });
  w.lathe([[0.12, 0], [0.3, 0.3], [0.08, 0.62], [0.2, 0.84], [0.02, 1.9]], 'metal', C.gold, 0, h - 0.34, 0, 8);
  if (flag) w.surface(5, 2, (u, v) => [0.05 + u * 2.6, h + 1.4 - v * 0.95 * (1 - u * 0.75) - u * 0.2, Math.sin(u * 6) * 0.18], 'cloth', flag);
}

/** Round turret: battered foot, string courses, windows, a corbelled gallery and a cone roof. */
export function turret(w: Writer, r: number, h: number, roofH: number, roof: number, o: { foot?: number; flag?: number; seg?: number } = {}): void {
  const seg = o.seg ?? 18;
  const foot = o.foot ?? 0;
  w.lathe([[r * 1.12, -foot - 0.6], [r * 1.1, 0.8 - foot], [r, 1.6 - foot], [r * 0.95, h * 0.84]], 'stone', C.stone, 0, 0, 0, seg);
  w.lathe([[r * 0.95, 0], [r * 1.16, h * 0.05], [r * 1.16, h * 0.16]], 'stone', C.stone, 0, h * 0.84, 0, seg, { dirt: 0 });
  for (const t of [0.38, 0.62]) w.lathe([[r * 0.9, 0], [r * 1.05, 0.08], [r * 1.05, 0.34], [r * 0.9, 0.42]], 'stone', C.trim, 0, h * t, 0, seg, { dirt: 0 });
  w.lathe([[r * 1.1, 0], [r * 1.24, 0.12], [r * 1.24, 0.5], [r * 1, 0.5]], 'stone', C.trim, 0, h - 0.5, 0, seg, { dirt: 0 });
  w.on('detail', () => {
    ring(Math.round(r * 5), r * 1.06, (x, z, _i, ry) => w.box(0.26, h * 0.05, 0.4, 'stone', C.trim, x, h * 0.835, z, ry, { dirt: 0 }));
    for (const [t, k] of [[0.18, 0.2], [0.44, 1], [0.68, 0.5]] as const) ring(3, r * 0.94, (x, z, _i, ry) => w.at(x, h * t, z, ry, () => archWindow(w, r * 0.24, Math.min(2.4, h * 0.1))), k);
  });
  ring(6, r * 1.15, (x, z, _i, ry) => w.box(r * 0.22, h * 0.075, 0.14, 'glow', C.glow, x, h * 0.9, z, ry), 0.4);
  w.at(0, h, 0, 0, () => coneRoof(w, r * 1.04, roofH, roof, seg, o.flag));
}

/** Gable roof with the ridge along x: tiles in thick slabs, verge boards, ridge and gable walls. */
export function longRoof(w: Writer, W: number, D: number, h: number, color: number, o: { over?: number; gable?: number; gableSlot?: Slot; trim?: number; trimSlot?: Slot } = {}): void {
  const over = o.over ?? 0.8;
  const drop = (over * h) / (D / 2);
  const run = Math.hypot(D / 2 + over, h + drop);
  const a = Math.atan2(h + drop, D / 2 + over);
  w.slab([[-D / 2, 0], [D / 2, 0], [0, h]], W - 0.1, o.gableSlot ?? 'stone', o.gable ?? C.stone, 0, 0, 0, { ry: HALF, dirt: 0 });
  const n = Math.max(4, Math.round(run / 1.1));
  for (const s of [-1, 1]) w.at(0, -drop, s * (D / 2 + over), s > 0 ? 0 : Math.PI, () => {
    // courses that overlap like tiles do
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      const z = -t * (D / 2 + over);
      w.box(W + over * 2, 0.2, run / n + 0.2, 'roof', color, 0, t * (h + drop) + 0.06, z, 0, { rx: a - 0.07, dirt: 0 });
    }
    for (const q of [-1, 1]) w.box(0.18, 0.42, run + 0.1, o.trimSlot ?? 'wood', o.trim ?? C.wood, q * (W / 2 + over), (h + drop) / 2 - 0.06, -(D / 2 + over) / 2, 0, { rx: a, dirt: 0 });
    w.box(W + over * 2, 0.24, 0.14, o.trimSlot ?? 'wood', o.trim ?? C.wood, 0, -0.1, 0.05, 0, { dirt: 0 });
  });
  w.cyl(0.24, 0.24, W + over * 2 + 0.3, 'roof', color, -(W + over * 2 + 0.3) / 2, h + 0.24, 0, 8, { rz: -HALF, dirt: 0 });
}

/** Four-sided roof that sweeps up to a small platform with a finial. */
export function steepHip(w: Writer, W: number, D: number, h: number, color: number, over = 0.7, top = 0.08): void {
  const rows = 9;
  for (let s = 0; s < 4; s++) w.at(0, 0, 0, s * HALF, () => {
    const [a, b] = s % 2 ? [D, W] : [W, D];
    w.surface(6, rows, (u, v) => {
      const k = top + (1 - top) * (1 - v) ** 1.25;
      return [(u * 2 - 1) * (a / 2 + over) * k, v * h, (b / 2 + over) * k];
    }, 'roof', color, { tint: (_u, v) => 0.86 + 0.2 * v });
    w.box(a + over * 2, 0.26, 0.2, 'stone', C.trim, 0, -0.2, b / 2 + over - 0.1, 0, { dirt: 0 });
  });
  w.box(W + over * 2 - 0.2, 0.1, D + over * 2 - 0.2, 'wood', C.wood, 0, -0.08, 0, 0, { dirt: 0 });
  w.lathe([[0.3, -0.2], [0.42, 0.2], [0.12, 0.6], [0.3, 0.95], [0.02, 2.4]], 'metal', C.gold, 0, h, 0, 8);
}

/** Dormer window standing on a slope; faces +z. */
export function dormer(w: Writer, W: number, roof: number, wall = C.stone, slot: Slot = 'stone'): void {
  w.box(W, W * 1.25, W * 1.9, slot, wall, 0, 0, -W * 0.95, 0, { dirt: 0 });
  w.at(0, W * 0.2, 0.02, 0, () => archWindow(w, W * 0.5, W * 0.95));
  w.at(0, W * 1.25, -W * 0.9, HALF, () => longRoof(w, W * 1.9, W, W * 0.75, roof, { over: 0.22, gable: wall, gableSlot: slot }));
}

/** Clipped hedge from (x0, z0) to (x1, z1): a dark core under leaf cards. */
export function hedge(w: Writer, x0: number, z0: number, x1: number, z1: number, h: number, th = 0.7): void {
  const len = Math.hypot(x1 - x0, z1 - z0);
  w.at((x0 + x1) / 2, 0, (z0 + z1) / 2, Math.atan2(-(z1 - z0), x1 - x0), () => {
    w.box(len, h * 0.92, th * 0.86, 'cloth', 0x35592b, 0, -0.05, 0, 0, { dirt: 0.5 });
    w.on('detail', () => {
      const n = Math.max(1, Math.round(len / 0.62));
      for (let i = 0; i < n; i++) w.crown(th * 0.62, i % 3 ? 0x4d7f38 : 0x5b8f40, -len / 2 + ((i + 0.5) * len) / n, h * 0.62, 0, 9, i * 1.7 + x0, { flat: h / th * 0.62, size: 0.62 });
    });
  });
}

/** Bed of flowers of one or two colours, W by D. */
export function flowers(w: Writer, W: number, D: number, colors: readonly number[], seed: number, density = 1): void {
  const step = 0.95 / density;
  const [nx, nz] = [Math.max(1, Math.round(W / step)), Math.max(1, Math.round(D / step))];
  w.box(W, 0.16, D, 'earth', 0x6b4a34, 0, -0.04, 0, 0, { dirt: 0 });
  // from afar the bed is a carpet of the mean colour
  w.box(W * 0.96, 0.14, D * 0.96, 'cloth', new THREE.Color(colors[0]).lerp(new THREE.Color(0x3f6a30), 0.72).getHex(), 0, 0.08, 0, 0, { dirt: 0 });
  w.on('detail', () => {
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      const k = hash(i * 7.3 + j * 3.1 + seed);
      const x = -W / 2 + ((i + 0.5) * W) / nx + (k - 0.5) * 0.3;
      const z = -D / 2 + ((j + 0.5) * D) / nz + (hash(k * 91) - 0.5) * 0.3;
      w.crown(0.42, 0x568a3c, x, 0.24, z, 5, k * 20, { flat: 0.5, size: 0.55 });
      for (let q = 0; q < 4; q++) w.cone(0.11, 0.11, 'cloth', colors[Math.floor(k * 5.99) % colors.length], x + Math.cos(q * 2.4 + k * 9) * 0.11 * q ** 0.7, 0.58 + hash(k + q) * 0.12, z + Math.sin(q * 2.4 + k * 9) * 0.11 * q ** 0.7, 5, { rx: Math.PI + (hash(k * 3 + q) - 0.5) * 0.7, dirt: 0 });
    }
  });
}

/** Trimmed tree in a stone tub: `cone` or two balls. */
export function tubTree(w: Writer, h: number, seed: number, ball = false): void {
  w.lathe([[0.5, 0], [0.62, 0.1], [0.66, 0.62], [0.76, 0.7], [0.76, 0.82], [0.6, 0.82], [0.56, 0.7], [0.01, 0.7]], 'stone', C.trim, 0, 0, 0, 12);
  w.cyl(0.08, 0.1, h * 0.5, 'wood', C.wood, 0, 0.6, 0, 6);
  if (ball) {
    w.crown(0.72, C.leaf, 0, h * 0.52, 0, 30, seed, { flat: 0.95, size: 0.7 }).crown(0.5, C.leaf, 0, h * 0.86, 0, 22, seed + 3, { flat: 0.95, size: 0.55 });
  } else for (let i = 0; i < 4; i++) w.crown(0.78 - i * 0.17, i % 2 ? 0x4a7a38 : C.hedge, 0, 1.15 + (i * (h - 1.5)) / 3.4, 0, 26 - i * 5, seed + i, { flat: 1.1, size: 0.74 - i * 0.1 });
}

/** Long banner on a gilded rod, hanging from y = 0 and facing +z, with a star for a crest. */
export function banner(w: Writer, W: number, H: number, color: number, crest = C.gold): void {
  w.cyl(0.07, 0.07, W + 0.6, 'metal', C.gold, -W / 2 - 0.3, 0, 0.1, 6, { rz: -HALF });
  for (const s of [-1, 1]) w.ball(0.13, 'metal', C.gold, s * (W / 2 + 0.3), 0, 0.1, {}, 1);
  w.surface(6, 8, (u, v) => [(u - 0.5) * W, -v * H * 0.86 - (v > 0.99 ? (0.5 - Math.abs(u - 0.5)) * H * 0.26 : 0), 0.12 + Math.sin(u * 9 + v * 2) * 0.05 * v], 'cloth', color);
  const pts = Array.from({ length: 10 }, (_, i): [number, number] => { const a = HALF + (i / 10) * TAU; const r = (i % 2 ? 0.14 : 0.32) * W; return [Math.cos(a) * r, Math.sin(a) * r]; });
  w.slab(pts, 0.05, 'cloth', crest, 0, -H * 0.42, 0.24, { dirt: 0 });
}

/** Clock face of radius r with hour marks and hands; faces +z. The hands stand at a different time on every face `seed`. */
export function clockFace(w: Writer, r: number, seed: number): void {
  w.cyl(r, r, 0.14, 'glow', 0xfff0cc, 0, 0, 0, 28, { rx: HALF }).torus(r + 0.06, 0.17, 'metal', C.gold, 0, 0, 0.12, { seg: 24 }).torus(r * 0.72, 0.03, 'metal', C.iron, 0, 0, 0.16, { seg: 16 });
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU;
    w.box(i % 3 ? 0.07 : 0.13, i % 3 ? r * 0.12 : r * 0.2, 0.05, 'metal', C.iron, Math.sin(a) * r * 0.8, Math.cos(a) * r * 0.8, 0.15, 0, { rz: -a });
  }
  const hand = (a: number, len: number, th: number): void => { w.slab([[-th, -len * 0.16], [th, -len * 0.16], [th * 1.4, len * 0.6], [0, len], [-th * 1.4, len * 0.6]], 0.05, 'metal', 0x24262c, 0, 0, 0.2, { rz: -a, dirt: 0 }); };
  const minutes = hash(seed) * TAU;
  hand(minutes, r * 0.86, 0.05);
  hand((Math.floor(hash(seed + 4) * 12) / 12) * TAU + minutes / 12, r * 0.56, 0.075);
  w.ball(0.12, 'metal', C.gold, 0, 0, 0.2, { sz: 0.6 }, 1);
}

/** Turned column with base and capital. */
export function column(w: Writer, x: number, y: number, z: number, r: number, h: number, color = C.marble, slot: Slot = 'plaster'): void {
  w.box(r * 2.8, r * 0.5, r * 2.8, slot, color, x, y, z, 0, { dirt: 0.1 });
  w.lathe([[r * 1.3, r * 0.5], [r * 1.34, r * 0.8], [r * 1.02, r * 1.1], [r, r * 1.5], [r * 0.84, h - r * 1.6], [r * 0.98, h - r * 1.5], [r * 0.88, h - r * 1.2], [r * 1.36, h - r * 0.5]], slot, color, x, y, z, 14, { dirt: 0.1 });
  w.box(r * 2.9, r * 0.5, r * 2.9, slot, color, x, y + h - r * 0.5, z, 0, { dirt: 0 });
}

/** Scaffold of poles, planks and braces along x, with floors every `step` metres. */
export function scaffold(w: Writer, L: number, H: number, depth = 1.5, step = 2.6): void {
  const n = Math.max(1, Math.round(L / 2.8));
  for (let i = 0; i <= n; i++) for (const z of [0, depth]) {
    const x = -L / 2 + (i * L) / n;
    w.cyl(0.08, 0.1, H + 0.7 + hash(i * 3 + z) * 0.8, 'wood', C.oak, x, -0.2, z, 6, { rz: (hash(i + z * 7) - 0.5) * 0.02 });
  }
  for (let y = step, f = 0; y <= H; y += step, f++) {
    for (const z of [0, depth]) w.box(L + 0.6, 0.1, 0.1, 'wood', C.oak, 0, y - 0.12, z);
    for (let k = 0; k < 4; k++) w.box(L + 0.3 - hash(k + f) * 0.7, 0.07, depth / 4 - 0.04, 'wood', k % 2 ? 0xa67d4e : 0x94693e, (hash(k * 5 + f) - 0.5) * 0.3, y, ((k + 0.5) * depth) / 4);
    w.box(L, 0.07, 0.07, 'wood', C.oak, 0, y + 1, depth + 0.02);
    for (let i = f % 2; i < n; i += 2) {
      const x = -L / 2 + ((i + 0.5) * L) / n;
      w.box(0.07, Math.hypot(L / n, step), 0.07, 'wood', C.oak, x + (L / n) / 2, y - step, depth + 0.09, 0, { rz: Math.atan2(L / n, step) });
    }
  }
  w.on('detail', () => ladder(w, -L * 0.3, step, depth + 0.5));
}

export function ladder(w: Writer, x: number, h: number, z: number): void {
  w.at(x, 0, z, 0, () => {
    for (const s of [-1, 1]) w.box(0.07, h + 0.9, 0.09, 'wood', C.wood, s * 0.24, 0, 0);
    for (let y = 0.35; y < h + 0.8; y += 0.34) w.box(0.44, 0.05, 0.05, 'wood', C.oak, 0, y, 0);
  }, 1, -0.13);
}

export function barrel(w: Writer, x: number, y: number, z: number, s = 1, open = false): void {
  w.lathe([[0.32 * s, 0], [0.42 * s, 0.3 * s], [0.42 * s, 0.66 * s], [0.33 * s, 0.96 * s], [open ? 0.29 * s : 0.02, 0.96 * s], [open ? 0.32 * s : 0.02, 0.84 * s], [0.01, 0.84 * s]], 'wood', 0x8f6238, x, y, z, 12);
  for (const t of [0.12, 0.3, 0.68, 0.86]) w.torus((t > 0.2 && t < 0.8 ? 0.42 : 0.37) * s, 0.022 * s, 'metal', C.iron, x, y + t * s, z, { rx: HALF, seg: 12 });
  if (open) w.cyl(0.31 * s, 0.31 * s, 0.03, 'water', C.water, x, y + 0.86 * s, z, 12);
}

export function crate(w: Writer, s: number, x: number, y: number, z: number, ry: number): void {
  w.at(x, y, z, ry, () => {
    w.box(s * 0.94, s * 0.94, s * 0.94, 'wood', 0xa37a4a, 0, s * 0.03, 0);
    const b = s * 0.13;
    for (const a of [-1, 1]) for (const q of [-1, 1]) {
      w.box(b, s, b, 'wood', 0x7a5632, (a * (s - b)) / 2, 0, (q * (s - b)) / 2).box(s, b, b, 'wood', 0x7a5632, 0, a > 0 ? s - b : 0, (q * (s - b)) / 2).box(b, b, s, 'wood', 0x7a5632, (q * (s - b)) / 2, a > 0 ? s - b : 0, 0);
    }
    for (const q of [-1, 1]) w.box(b * 0.8, s * 1.2, 0.04, 'wood', 0x7a5632, 0.42 * s, s * 0.08, q * s * 0.485, 0, { rz: 0.78 });
  });
}

/** Spoked cart wheel in the x-y plane. */
export function wheel(w: Writer, r: number, x: number, y: number, z: number): void {
  w.torus(r, r * 0.1, 'wood', C.wood, x, y, z, { seg: 18 }).torus(r * 1.09, r * 0.035, 'metal', C.iron, x, y, z, { seg: 18 });
  for (let i = 0; i < 4; i++) w.box(r * 0.1, r * 1.96, r * 0.1, 'wood', C.oak, x + Math.sin((i / 4) * Math.PI) * r * 0.98, y - Math.cos((i / 4) * Math.PI) * r * 0.98, z, 0, { rz: (i / 4) * Math.PI });
  w.cyl(r * 0.18, r * 0.18, r * 0.34, 'wood', C.wood, x, y, z - r * 0.17, 8, { rx: HALF });
}
