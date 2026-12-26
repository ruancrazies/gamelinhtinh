/** Street furniture and trade goods of Hub City, in their own coordinates (+z = front). */
import type { PlotSpec, PropSpec } from '@shared/types';
import { HALF, TAU, hash, ring, type Writer } from '../structures/kit';
import { C, barrel, crate, flowers, lantern, scaffold, wheel } from './parts';

type Draw = (w: Writer, p: PropSpec, seed: number) => void;

const AWNINGS: ReadonlyArray<readonly [number, number]> = [[0xe0a93a, 0xf6ead0], [0xb8433a, 0xf6ead0], [0x3f7f86, 0xf3ead6]];

/** Heap of round goods in a shallow crate. */
function heap(w: Writer, x: number, z: number, colors: readonly number[], r: number, seed: number): void {
  w.box(0.78, 0.2, 0.62, 'wood', C.oak, x, 1.02, z).box(0.68, 0.06, 0.52, 'wood', 0x4a3524, x, 1.18, z, 0, { dirt: 0 });
  w.on('detail', () => {
    for (let i = 0; i < 17; i++) {
      const [k, q] = [hash(seed + i * 3.7), hash(seed + i * 9.1)];
      const lift = i < 11 ? 0 : r * 1.3;
      w.ball(r, 'cloth', colors[i % colors.length], x + (k - 0.5) * (lift ? 0.3 : 0.54), 1.24 + lift, z + (q - 0.5) * (lift ? 0.2 : 0.4), { sy: 0.9, dirt: 0 }, 1);
    }
  });
}

const stall: Draw = (w, p, seed) => {
  const [a, b] = AWNINGS[(p.colorVariant ?? 0) % AWNINGS.length];
  // counter of boards with a cloth over the front
  w.box(3.3, 0.9, 1.4, 'wood', 0x86603a, 0, 0.04, 0).box(3.5, 0.09, 1.66, 'wood', C.oak, 0, 0.92, 0, 0, { dirt: 0 });
  w.surface(18, 2, (u, v) => [(u - 0.5) * 3.36, 0.96 - v * (0.44 + 0.07 * Math.cos(u * TAU * 7)), 0.85 + v * 0.03 + 0.02 * Math.sin(u * 40)], 'cloth', a);
  for (const x of [-1.62, 1.62]) {
    w.cyl(0.055, 0.07, 2.9, 'wood', C.wood, x, 0, -0.75, 7).cyl(0.055, 0.07, 2.35, 'wood', C.wood, x, 0, 0.95, 7);
    w.box(0.07, 0.07, 1.8, 'wood', C.wood, x, 2.52, 0.1, 0, { rx: 0.29 });
  }
  // striped awning that sags between its poles, with a scalloped valance
  const n = 8;
  const top = (u: number, v: number): number => 2.92 - v * 0.62 - Math.sin(u * Math.PI) * 0.08 - Math.sin(v * Math.PI) * 0.07;
  for (let i = 0; i < n; i++) {
    const color = i % 2 ? b : a;
    w.surface(1, 5, (u, v) => { const q = (i + u) / n; return [(q - 0.5) * 3.7, top(q, v), -0.86 + v * 2.04]; }, 'cloth', color);
    w.surface(4, 1, (u, v) => { const q = (i + u) / n; return [(q - 0.5) * 3.7, top(q, 1) - v * (0.14 + 0.12 * Math.sin(u * Math.PI)), 1.18]; }, 'cloth', color);
  }
  const goods: ReadonlyArray<readonly [readonly number[], number]> = [
    [[0xc8372c, 0xd8503a, 0xb8302a], 0.085], [[0xe2a02c, 0xeab444], 0.09], [[0x5f9a3c, 0x79ac48], 0.11], [[0xb87a48, 0xc99058], 0.1], [[0x7a4a8a, 0x8d5a9c], 0.075], [[0xe6d8b4, 0xd8c69a], 0.1],
  ];
  for (let i = 0; i < 4; i++) { const [cols, r] = goods[Math.floor(hash(seed * 1.3 + i * 5.1) * goods.length) % goods.length]; heap(w, -1.2 + i * 0.8, 0.12, cols, r, seed + i * 11); }
  w.on('detail', () => {
    // garlands and hams under the awning, sacks and baskets below
    for (let i = 0; i < 5; i++) {
      const x = -1.2 + i * 0.6;
      w.cyl(0.012, 0.012, 0.3, 'cloth', 0xcab488, x, 2.05, 0.7, 4);
      if (i % 2) w.lathe([[0.02, 0], [0.11, 0.08], [0.1, 0.22], [0.03, 0.36]], 'cloth', 0x9a4a34, x, 1.74, 0.7, 7);
      else for (let k = 0; k < 4; k++) w.ball(0.055, 'cloth', 0xe8dcc0, x + (k % 2 ? 0.05 : -0.04), 2.06 - k * 0.09, 0.7, { dirt: 0 }, 1);
    }
    w.lathe([[0.26, 0], [0.34, 0.2], [0.3, 0.5], [0.2, 0.6], [0.3, 0.68]], 'cloth', 0xcdb98c, 2.05, 0, 0.3, 9).lathe([[0.24, 0], [0.31, 0.2], [0.28, 0.44], [0.18, 0.54], [0.27, 0.62]], 'cloth', 0xbfa878, 2.1, 0, -0.4, 9);
    crate(w, 0.55, -2.1, 0, 0.2, 0.3);
  });
};

const lampPost: Draw = (w) => {
  w.lathe([[0.3, 0], [0.3, 0.12], [0.2, 0.22], [0.17, 0.62], [0.2, 0.7], [0.1, 0.84], [0.08, 2.4], [0.12, 2.48], [0.075, 2.58], [0.065, 3.62], [0.16, 3.74], [0.2, 3.8]], 'metal', C.iron, 0, 0, 0, 10);
  w.cyl(0.24, 0.16, 0.5, 'glow', 0xffd48a, 0, 3.82, 0, 6);
  w.lathe([[0.32, 0], [0.33, 0.05], [0.18, 0.2], [0.07, 0.34], [0.1, 0.42], [0.01, 0.6]], 'metal', C.iron, 0, 4.32, 0, 6, { flat: true });
  w.on('detail', () => {
    ring(6, 0.215, (x, z) => w.box(0.03, 0.5, 0.03, 'metal', C.iron, x, 3.82, z, 0));
    w.box(0.9, 0.05, 0.05, 'metal', C.iron, 0, 3.1, 0);
    for (const s of [-1, 1]) w.tube([[s * 0.06, 2.6, 0], [s * 0.3, 2.74, 0], [s * 0.36, 3, 0], [s * 0.2, 3.02, 0]], 0.02, 'metal', C.gold, 8, 4).ball(0.05, 'metal', C.gold, s * 0.46, 3.12, 0, {}, 1);
  });
};

const bench: Draw = (w) => {
  for (const x of [-0.8, 0.8]) w.slab([[-0.28, 0], [-0.18, 0], [-0.12, 0.4], [0.2, 0.4], [0.24, 0], [0.33, 0], [0.3, 0.48], [-0.12, 0.48], [-0.24, 0.98], [-0.32, 0.98]], 0.07, 'metal', C.iron, x, 0, 0, { ry: -HALF, dirt: 0 });
  for (let i = 0; i < 4; i++) w.box(2, 0.05, 0.11, 'wood', C.oak, 0, 0.48, -0.14 + i * 0.13);
  for (let i = 0; i < 3; i++) w.box(2, 0.11, 0.045, 'wood', C.oak, 0, 0.6 + i * 0.14, -0.21 - i * 0.035, 0, { rx: -0.2 });
};

const haystack: Draw = (w, _p, seed) => {
  w.lathe([[1.7, 0], [1.86, 0.3], [1.8, 0.8], [1.45, 1.35], [0.9, 1.9], [0.4, 2.22], [0.02, 2.4]], 'cloth', 0xcfa548, 0, -0.05, 0, 14);
  w.cyl(0.05, 0.06, 0.8, 'wood', C.wood, 0, 2.2, 0, 6);
  w.on('detail', () => {
    for (let i = 0; i < 110; i++) {
      const a = i * 2.4;
      const t = (i + 0.5) / 110;
      const r = 1.8 * (1 - t) ** 0.62 + 0.05;
      w.box(0.05, 0.62, 0.03, 'cloth', i % 3 ? 0xdcb457 : 0xb98f3a, Math.cos(a) * r, t * 2.15 - 0.1, Math.sin(a) * r, HALF - a, { rx: 0.55 + hash(i + seed) * 0.7, rz: (hash(i * 3 + seed) - 0.5) * 0.9 });
    }
    w.at(1.75, 0, 0.7, 0.8, () => { w.cyl(0.03, 0.03, 1.9, 'wood', C.oak, 0, 0.3, 0, 5, { rx: -0.35 }); for (const x of [-0.12, 0, 0.12]) w.cyl(0.012, 0.012, 0.42, 'metal', C.iron, x, 0, 0.12, 4, { rx: -0.35 }); });
  });
};

const anvil: Draw = (w) => {
  w.cyl(0.38, 0.46, 0.62, 'wood', C.wood, 0, 0, 0, 10).torus(0.4, 0.03, 'metal', C.iron, 0, 0.46, 0, { rx: HALF });
  w.box(0.56, 0.12, 0.4, 'metal', C.iron, 0, 0.62, 0).box(0.3, 0.16, 0.24, 'metal', C.iron, 0, 0.74, 0).box(0.86, 0.2, 0.34, 'metal', 0x6c7078, -0.06, 0.88, 0).cone(0.15, 0.5, 'metal', 0x6c7078, 0.36, 0.99, 0, 9, { rz: -HALF });
  // iron bar, red hot at the end
  w.box(0.3, 0.035, 0.05, 'glow', 0xff7a24, -0.36, 1.08, 0, 0.12).box(0.34, 0.035, 0.05, 'metal', C.iron, -0.04, 1.08, 0.04, 0.12);
};

const trough: Draw = (w) => {
  for (const z of [-0.42, 0.42]) w.box(2.3, 0.56, 0.1, 'wood', 0x86603a, 0, 0.12, z);
  for (const x of [-1.1, 1.1]) w.box(0.1, 0.56, 0.92, 'wood', 0x86603a, x, 0.12, 0);
  for (const x of [-0.8, 0.8]) w.box(0.2, 0.14, 1.1, 'wood', C.wood, x, 0, 0).box(0.07, 0.62, 1.02, 'metal', C.iron, x, 0.1, 0);
  w.box(2.1, 0.44, 0.74, 'water', C.water, 0, 0.12, 0);
  w.on('detail', () => { w.cyl(0.07, 0.09, 1.3, 'metal', C.iron, -1.35, 0, 0, 7).tube([[-1.35, 1.2, 0], [-1.1, 1.34, 0], [-0.85, 1.1, 0]], 0.05, 'metal', C.iron, 7, 6).cyl(0.025, 0.02, 0.36, 'ice', C.spray, -0.85, 0.56, 0, 5); });
};

const oreCart: Draw = (w) => {
  w.slab([[-0.75, 0], [0.75, 0], [1, 0.8], [-1, 0.8]], 1.1, 'wood', 0x6f4f34, 0, 0.5, 0).box(2.06, 0.1, 1.24, 'metal', C.iron, 0, 1.24, 0).box(1.8, 0.12, 0.8, 'wood', C.wood, 0, 0.38, 0);
  for (const x of [-0.55, 0.55]) for (const z of [-0.62, 0.62]) wheel(w, 0.3, x, 0.33, z);
  for (let i = 0; i < 12; i++) w.rock(0.26 + hash(i) * 0.14, 0.34, 'rock', i % 4 ? 0x74706c : 0xb98a3c, (hash(i * 3) - 0.5) * 1.5, 1.18 + (i > 7 ? 0.24 : 0), (hash(i * 7) - 0.5) * 0.7, i, { detail: 1 });
  w.on('detail', () => { for (const z of [-0.35, 0.35]) w.box(6, 0.09, 0.09, 'metal', C.iron, 0, 0, z); for (let i = 0; i < 7; i++) w.box(0.18, 0.06, 1.2, 'wood', C.wood, -2.7 + i * 0.9, -0.01, 0); });
};

const stonePile: Draw = (w) => {
  for (let i = 0; i < 14; i++) {
    const row = i < 6 ? 0 : i < 11 ? 1 : 2;
    const k = i - [0, 6, 11][row];
    w.box(0.66, 0.42, 0.5, 'stone', i % 3 ? C.stone : 0xcbbfa8, (k % 3) * 0.72 - 0.72 + row * 0.22, row * 0.43, (Math.floor(k / 3) - 0.5) * 0.6 * (row < 2 ? 1 : 0), (hash(i) - 0.5) * 0.24);
  }
  w.box(0.4, 0.3, 0.4, 'stone', C.stone, 1.5, 0, 0.7, 0.6);
};

const outcrop: Draw = (w, _p, seed) => {
  w.rock(1.5, 1.7, 'rock', 0x968d7e, 0, -0.3, 0, seed, { detail: 3, top: 0x7f8c58 });
  w.rock(0.9, 1.1, 'rock', 0x8a8274, 1.4, -0.25, 0.5, seed + 3, { detail: 2, top: 0x7f8c58 }).rock(0.6, 0.7, 'rock', 0x9d9485, -1.2, -0.2, 0.9, seed + 7, { detail: 2 });
  w.on('detail', () => { for (let i = 0; i < 5; i++) w.crown(0.42, 0x5f8a3c, Math.cos(i * 2.1 + seed) * 1.8, 0.16, Math.sin(i * 2.1 + seed) * 1.6, 8, i, { flat: 0.6, size: 0.5 }); });
};

const cart: Draw = (w, p, seed) => {
  w.box(3.2, 0.12, 1.5, 'wood', C.oak, 0, 0.82, 0);
  for (const z of [-0.8, 0.8]) for (let k = 0; k < 3; k++) w.box(3.3, 0.2, 0.07, 'wood', k % 2 ? 0x8a6238 : 0x9b7044, 0, 0.92 + k * 0.23, z + Math.sign(z) * k * 0.05);
  for (const x of [-1.62, 1.62]) w.box(0.08, 0.66, 1.6, 'wood', 0x8a6238, x, 0.9, 0);
  for (let i = 0; i < 4; i++) for (const z of [-0.87, 0.87]) w.box(0.08, 0.95, 0.08, 'wood', C.wood, -1.4 + i * 0.93, 0.74, z, 0, { rx: Math.sign(z) * 0.1 });
  for (const x of [-1, 1]) { w.box(0.12, 0.12, 2, 'wood', C.wood, x, 0.56, 0); for (const z of [-1, 1]) wheel(w, 0.58, x, 0.62, z); }
  for (const z of [-0.5, 0.5]) w.box(2.4, 0.09, 0.09, 'wood', C.wood, 2.8, 0.62, z, 0, { rz: -0.1 });
  if ((p.colorVariant ?? 0) % 2) for (let i = 0; i < 5; i++) barrel(w, -1.2 + i * 0.6, 0.94, i % 2 ? 0.3 : -0.3, 0.8);
  else for (let i = 0; i < 7; i++) w.lathe([[0.34, 0], [0.44, 0.22], [0.36, 0.52], [0.14, 0.64], [0.22, 0.76]], 'cloth', i % 2 ? 0xcdb98c : 0xb9a272, -1.1 + (i % 4) * 0.72, 0.94 + (i > 3 ? 0.46 : 0), i % 2 ? 0.34 : -0.34, 9, { ry: hash(i + seed) });
};

const boat: Draw = (w, _p, seed) => {
  // clinker hull along z: sheer rises to the bow (+z)
  const L = 6.4;
  const half = (v: number): number => 1.16 * Math.sin(Math.min(1, 0.22 + (1 - v) * 0.95) * HALF) ** 0.7 * (v > 0.96 ? 0.3 : 1) * (1 - v ** 5);
  const sheer = (v: number): number => 0.42 + 0.5 * (v - 0.45) ** 2 * 3;
  for (const s of [-1, 1]) for (const inner of [0, 1]) w.surface(6, 14, (u, v) => {
    const q = inner ? 1 - u : u;
    const k = Math.sin(q * HALF);
    return [s * (half(v) * k - inner * 0.06), -0.62 + (sheer(v) + 0.62) * (1 - Math.cos(q * HALF)) + inner * 0.05, (v - 0.5) * L * (s > 0 ? 1 : 1)];
  }, 'wood', inner ? 0x8a6642 : 0x7a5232, { tint: (u) => 0.8 + 0.3 * (Math.floor(u * 6) % 2) });
  for (const s of [-1, 1]) w.tube(Array.from({ length: 9 }, (_, i): [number, number, number] => { const v = i / 8; return [s * half(v), sheer(v), (v - 0.5) * L]; }), 0.06, 'wood', 0xb8432f, 16, 5);
  w.box(2 * half(0) + 0.04, 1.2, 0.08, 'wood', 0x7a5232, 0, -0.45, -L / 2).box(1.7, 0.04, 4.4, 'wood', C.oak, 0, -0.3, -0.5);
  for (const z of [-1.9, -0.4, 1.2]) w.box(2.05, 0.07, 0.32, 'wood', C.oak, 0, 0.14, z);
  w.cyl(0.06, 0.1, 4.9, 'wood', C.wood, 0, -0.3, 0.7, 8).cyl(0.045, 0.045, 2.6, 'wood', C.wood, -1.3, 4.1, 0.78, 6, { rz: -HALF });
  const color = [0xf3e8cd, 0xc9543c, 0x3f7f8c][Math.floor(hash(seed) * 3)];
  w.surface(6, 8, (u, v) => [(u - 0.5) * 2.4, 4.1 - v * 2.9, 0.84 + Math.sin(v * Math.PI) * 0.42 * (1 - (2 * u - 1) ** 2 * 0.4)], 'cloth', color, { tint: (u) => (Math.floor(u * 6) % 2 ? 1 : 0.9) });
  w.on('detail', () => {
    w.tube([[0, 4.5, 0.7], [0, 2.4, 2], [0, 0.95, 3]], 0.018, 'cloth', 0xcab488, 4, 4);
    for (const s of [-1, 1]) w.tube([[0, 4.5, 0.7], [s * 0.95, 0.5, -0.1]], 0.018, 'cloth', 0xcab488, 2, 4).at(s * 0.5, 0.22, 0, s * 0.06, () => w.cyl(0.03, 0.03, 3, 'wood', C.oak, 0, 0, -1.7, 5, { rx: HALF }).box(0.18, 0.03, 0.8, 'wood', C.oak, 0, 0, 1.5));
    for (let i = 0; i < 3; i++) w.torus(0.3 - i * 0.07, 0.045, 'cloth', 0xcab488, 0.3, -0.2 + i * 0.05, -2.5, { rx: HALF, seg: 12 });
  });
};

const pergola: Draw = (w, _p, seed) => {
  for (const x of [-2.4, 2.4]) for (const z of [-2.4, 2.4]) {
    w.box(0.6, 0.5, 0.6, 'stone', C.trim, x, 0, z).lathe([[0.2, 0.5], [0.21, 0.6], [0.17, 0.8], [0.15, 2.7], [0.24, 2.9], [0.26, 3]], 'stone', C.stone, x, 0, z, 10);
    w.on('detail', () => {
      w.tube(Array.from({ length: 10 }, (_, i): [number, number, number] => [x + Math.cos(i * 1.4) * 0.22, i * 0.34, z + Math.sin(i * 1.4) * 0.22]), [0.05, 0.025], 'wood', 0x6a5238, 26, 5);
      for (let i = 0; i < 5; i++) w.crown(0.34, 0x5c8f3e, x + Math.cos(i * 1.9) * 0.25, 0.7 + i * 0.5, z + Math.sin(i * 1.9) * 0.25, 7, i + seed, { size: 0.42 });
    });
  }
  for (const z of [-2.4, 2.4]) w.box(6, 0.24, 0.2, 'wood', C.oak, 0, 3, z);
  for (let i = 0; i < 9; i++) w.box(0.12, 0.18, 6, 'wood', C.oak, -2.6 + i * 0.65, 3.24, 0);
  for (let i = 0; i < 16; i++) {
    const [x, z] = [(hash(i * 3 + seed) - 0.5) * 5.4, (hash(i * 7 + seed) - 0.5) * 5.4];
    w.crown(0.85, i % 2 ? 0x558a3a : 0x689c46, x, 3.56, z, 16, i, { flat: 0.42, size: 0.7 });
    w.on('detail', () => { for (let k = 0; k < 4; k++) w.crown(0.2 - k * 0.035, 0xa98ae0, x, 3.1 - k * 0.2, z, 6, i + k, { size: 0.24 }); });
  }
};

const herbBed: Draw = (w, _p, seed) => {
  for (const z of [-0.7, 0.7]) w.box(2.7, 0.36, 0.1, 'wood', 0x86603a, 0, 0, z);
  for (const x of [-1.3, 1.3]) w.box(0.1, 0.36, 1.4, 'wood', 0x86603a, x, 0, 0).box(0.14, 0.5, 0.14, 'wood', C.wood, x, 0, 0.7).box(0.14, 0.5, 0.14, 'wood', C.wood, x, 0, -0.7);
  w.at(0, 0.22, 0, 0, () => flowers(w, 2.4, 1.2, [0x9a7ad8, 0x7fb04c, 0xf0e8c8], seed, 1.5));
};

const board: Draw = (w, p) => {
  const one = p.kind === 'signpost';
  for (const x of one ? [0] : [-1.15, 1.15]) w.box(0.16, 2.6, 0.16, 'wood', C.wood, x, -0.1, -0.12).cone(0.14, 0.2, 'wood', C.wood, x, 2.5, -0.12, 4, { ry: Math.PI / 4 });
  // frame around the painted panel (the panel itself is a sign with text)
  const W = one ? 2.7 : 2.5;
  w.box(W, 1.52, 0.1, 'wood', 0x6b4a30, 0, 1.0, -0.02);
  for (const y of [0.98, 2.44]) w.box(W + 0.12, 0.1, 0.17, 'wood', C.oak, 0, y, 0);
  for (const s of [-1, 1]) w.box(0.1, 1.5, 0.17, 'wood', C.oak, (s * W) / 2, 1, 0);
  if (!one) {
    for (const s of [-1, 1]) w.box(3, 0.08, 0.62, 'roof', C.terracotta, 0, 2.72, s * 0.24 - 0.06, 0, { rx: s * 0.6, dirt: 0 });
    w.on('detail', () => { for (let i = 0; i < 6; i++) w.box(0.3, 0.38, 0.015, 'cloth', i % 2 ? 0xf0e6c8 : 0xe2d3a8, -0.95 + i * 0.38, 1.12 + hash(i + W) * 0.1, 0.075, 0, { rz: (hash(i * 3) - 0.5) * 0.3 }); });
  }
};

const fireStand: Draw = (w, p) => {
  const h = p.kind === 'torch' ? 2.0 : 0.9;
  if (p.kind === 'torch') w.cyl(0.05, 0.09, h, 'wood', C.wood, 0, 0, 0, 7).lathe([[0.06, 0], [0.16, 0.12], [0.2, 0.34], [0.17, 0.34]], 'metal', C.iron, 0, h - 0.18, 0, 9);
  else { ring(3, 0.36, (x, z) => w.tube([[x * 1.2, 0, z * 1.2], [x * 0.5, 0.45, z * 0.5], [x * 1.05, h, z * 1.05]], 0.04, 'metal', C.iron, 8, 5)); w.lathe([[0.12, 0], [0.34, 0.1], [0.46, 0.32], [0.5, 0.34], [0.42, 0.3], [0.02, 0.22]], 'metal', C.iron, 0, h - 0.18, 0, 14); }
  const s = p.kind === 'torch' ? 0.5 : 1;
  for (let i = 0; i < 5; i++) { const a = i * 1.26; w.lathe([[0.02, 0], [0.13, 0.12], [0.1, 0.3], [0.01, 0.62 + hash(i) * 0.3]], 'fire', i % 2 ? 0xff8a24 : 0xffb84a, Math.cos(a) * 0.17 * s, h + 0.08, Math.sin(a) * 0.17 * s, 6, { sx: s + 0.2, sy: s + 0.2, sz: s + 0.2 }); }
  w.light(0, h + 0.7, 0, 0xff9a44);
};

const PROPS: Record<string, Draw> = {
  market_stall: stall, lamp_post: lampPost, bench, haystack, anvil, water_trough: trough, ore_cart: oreCart, stone_pile: stonePile, rock_outcrop: outcrop,
  horse_cart_parked: cart, boat, pergola, herb_bed: herbBed, job_board: board, bounty_board: board, signpost: board, brazier: fireStand, torch: fireStand,
  barrel: (w, _p, seed) => barrel(w, 0, 0, 0, 0.92 + hash(seed) * 0.12),
  rain_barrel: (w) => { barrel(w, 0, 0, 0, 1.15, true); w.on('detail', () => w.cyl(0.05, 0.05, 2.2, 'metal', C.iron, 0.2, 1.15, -0.3, 6)); },
  crate: (w, _p, seed) => { crate(w, 0.85, 0, 0, 0, 0); if (hash(seed) > 0.55) crate(w, 0.6, 0.05, 0.85, 0.02, 0.5); },
};

export function drawHubProp(w: Writer, p: PropSpec, seed: number): void {
  const draw = PROPS[p.kind];
  if (draw) w.at(p.x, p.y, p.z, p.rotationY, () => draw(w, p, seed), p.scale ?? 1);
}

/** A plot for sale (stakes and rope) or a house that is being built. */
export function drawPlot(w: Writer, p: PlotSpec): void {
  w.at(p.x, p.y, p.z, p.rotationY, () => {
    const [hw, hd] = [p.width / 2, p.depth / 2];
    for (const x of [-hw, hw]) for (const z of [-hd, hd]) w.cyl(0.08, 0.11, 1.35, 'wood', C.oak, x, -0.1, z, 7).cone(0.08, 0.14, 'wood', C.oak, x, 1.25, z, 7).torus(0.1, 0.03, 'cloth', 0xd4b679, x, 1, z, { rx: HALF, seg: 8 });
    const rope = (x0: number, z0: number, x1: number, z1: number): void => { w.tube([[x0, 1, z0], [(x0 + x1) / 2, 0.8, (z0 + z1) / 2], [x1, 1, z1]], 0.03, 'cloth', 0xd4b679, 7, 4); };
    w.on('detail', () => { rope(-hw, -hd, hw, -hd); rope(-hw, hd, hw, hd); rope(hw, -hd, hw, hd); rope(-hw, -hd, -hw, hd); });
    // sign on its post
    w.box(0.12, 2.1, 0.12, 'wood', C.wood, 0, -0.1, hd + 0.3).box(1.72, 0.75, 0.08, 'wood', C.wood, 0, 1.27, hd + 0.39);
    if (p.kind !== 'construction_site') return;
    const [W, D] = [p.width * 0.72, p.depth * 0.68];
    // ground floor of stone with door and window openings, timber frame of the next floor
    w.box(W + 0.4, 0.5, D + 0.4, 'stone', C.dark, 0, -0.25, 0);
    for (let i = 0; i < 4; i++) {
      const [len, off] = i % 2 ? [D, W / 2 - 0.2] : [W, D / 2 - 0.2];
      w.at(0, 0, 0, i * HALF, () => {
        const gap = i === 0 ? 0.75 : 0.6;
        for (const s of [-1, 1]) w.box(len / 2 - gap, 2.9 - (i === 2 ? hash(p.plotNumber + s) * 1.1 : 0), 0.4, 'stone', 0xcfc2aa, s * (len / 4 + gap / 2), 0.2, off);
        if (i !== 2) w.box(len, 0.5, 0.42, 'stone', 0xcfc2aa, 0, 2.6, off);
        if (i) w.box(gap * 2, 1, 0.4, 'stone', 0xcfc2aa, 0, 0.2, off);
        w.box(len + 0.2, 0.22, 0.26, 'wood', C.oak, 0, 3.1, off).box(len + 0.2, 0.2, 0.2, 'wood', C.oak, 0, 5.5, off);
        const n = Math.round(len / 1.4);
        for (let k = 0; k <= n; k++) w.box(0.18, 2.3, 0.18, 'wood', C.oak, -len / 2 + (k * len) / n, 3.3, off);
        w.box(0.13, 2.7, 0.12, 'wood', C.oak, -len / 2 + 0.7, 3.25, off, 0, { rz: -0.52 });
      });
    }
    w.box(W - 0.3, 0.1, D - 0.3, 'wood', 0xa67d4e, 0, 3.12, 0);
    for (let i = 0; i < 4; i++) for (const s of [-1, 1]) w.box(0.14, Math.hypot(W / 2, 2.6) + 0.3, 0.14, 'wood', C.oak, (s * W) / 2, 5.6, -D / 2 + 0.2 + (i * (D - 0.4)) / 3, 0, { rz: s * Math.atan2(W / 2, 2.6) });
    w.at(0, 0, D / 2 + 0.25, 0, () => scaffold(w, W + 1, 5.4, 1.2));
    w.on('detail', () => {
      for (let i = 0; i < 9; i++) w.box(0.6, 0.34, 0.42, 'stone', i % 2 ? C.stone : 0xcbbfa8, -hw + 0.8 + (i % 3) * 0.64, Math.floor(i / 3) * 0.35, hd - 0.6, (hash(i) - 0.5) * 0.14);
      for (let i = 0; i < 6; i++) w.box(2.6, 0.12, 0.22, 'wood', i % 2 ? C.oak : 0xa67d4e, hw - 1.6, (i % 3) * 0.13, -hd + 0.7 + Math.floor(i / 3) * 0.26, 0.04);
      barrel(w, hw - 0.6, 0, hd - 0.7, 0.9, true);
      lantern(w, -hw, 1.05, hd + 0.2);
    });
  });
}
