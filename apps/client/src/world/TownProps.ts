/**
 * Things that stand in the towns of the regions: the props of worldTownLife.ts (tavern, forge, temple, barracks, farm),
 * market stalls, the well, flagpoles, the towers and gates of the city wall, the mill. Drawn with a `Writer`, so a whole town
 * is one mesh per material; positions and sizes follow the shared plans (and colliders).
 */
import * as THREE from 'three';
import type { Prop } from '@shared/worldTownLife';
import type { PropSpec } from '@shared/types';
import type { TownWalls } from '@shared/worldTowns';
import { HALF, TAU, archFrame, hash, ring, type Writer } from './structures/kit';
import { C, band, barrel, crate, crenels, lantern, longRoof, turret } from './hub/parts';
import { drawHubProp } from './hub/props';

const HAY = 0xd9b75a;
const STEEL = 0x8f98a2;
const BARN = 0xa04434;

const asHub = (w: Writer, kind: PropSpec['kind'], seed: number): void => drawHubProp(w, { id: kind, kind, x: 0, y: 0, z: 0, rotationY: 0 } as unknown as PropSpec, seed);

/** Board on an iron bracket; the wall is at z = 0 and the board hangs across the street. */
function sign(w: Writer, color: number, icon: () => void): void {
  w.box(0.1, 0.1, 1.5, 'metal', C.iron, 0, 3.16, 0.7).tube([[0, 2.6, 0.06], [0, 2.75, 0.4], [0, 3.14, 0.75]], 0.03, 'metal', C.iron, 8, 5).ball(0.07, 'metal', C.gold, 0, 3.2, 1.46, {}, 1);
  for (const z of [0.72, 1.32]) w.torus(0.06, 0.015, 'metal', C.iron, 0, 3.08, z, { ry: HALF, seg: 8 });
  w.at(0, 2.68, 1.02, HALF, () => {
    w.box(0.98, 0.7, 0.07, 'wood', C.wood, 0, -0.35, 0, 0, { dirt: 0 }).box(0.84, 0.56, 0.1, 'wood', color, 0, -0.28, 0, 0, { dirt: 0 });
    for (const s of [0, 1]) w.at(0, 0, 0, s * Math.PI, () => w.at(0, 0, 0.07, 0, icon));
  });
}

type Draw = (w: Writer, p: Prop, seed: number) => void;

const table: Draw = (w, _p, seed) => {
  for (let i = 0; i < 4; i++) w.box(0.25, 0.07, 1.96, 'wood', i % 2 ? C.oak : 0x8f6a42, -0.39 + i * 0.26, 0.75, 0, 0, { dirt: 0 });
  for (const z of [-0.72, 0.72]) for (const s of [-1, 1]) w.box(0.09, 0.98, 0.09, 'wood', C.wood, s * 0.2, -0.05, z, 0, { rz: s * 0.5 });
  w.box(0.08, 0.1, 1.5, 'wood', C.wood, 0, 0.34, 0);
  w.on('detail', () => {
    for (const [x, z] of [[0.24, -0.5], [-0.26, 0.52], [0.1, 0.66]]) w.lathe([[0.055, 0], [0.065, 0.02], [0.055, 0.15], [0.065, 0.17]], 'wood', C.oak, x, 0.82, z, 9).torus(0.045, 0.012, 'metal', C.iron, x + 0.07, 0.9, z, { seg: 8 }).ball(0.055, 'cloth', 0xfbf3e0, x, 0.985, z, { sy: 0.5, dirt: 0 }, 1);
    w.lathe([[0.08, 0], [0.17, 0.03], [0.18, 0.045]], 'plaster', C.trim, 0, 0.82, 0.05, 12).ball(0.1, 'cloth', 0xb97a3e, -0.03, 0.88, 0.05, { sy: 0.6, dirt: 0 }, 1).ball(0.045, 'cloth', 0xc8402f, 0.08, 0.88, 0.1, { dirt: 0 }, 1);
    w.cyl(0.03, 0.035, 0.16, 'plaster', 0xf6efd8, -0.1, 0.82, -0.3, 7).cone(0.022, 0.07, 'glow', 0xffc870, -0.1, 0.98, -0.3, 6);
    if (hash(seed) > 0.5) w.lathe([[0.07, 0], [0.11, 0.1], [0.05, 0.22], [0.06, 0.28]], 'stone', 0x7a5a48, 0.2, 0.82, 0.24, 9);
  });
};

const furnace: Draw = (w) => {
  w.box(2, 0.3, 1.6, 'stone', C.dark, 0, -0.1, 0).box(1.8, 0.9, 1.4, 'stone', 0x9a9086, 0, 0.15, 0).box(1.95, 0.14, 1.55, 'stone', C.stone, 0, 1.02, 0, 0, { dirt: 0 });
  w.box(1.4, 0.12, 0.95, 'glow', 0xff7a26, 0, 1.1, 0.14);
  w.shape(archFrame(1.1, 0.72, 0.18), 0.3, 'stone', C.stone, 0, 0.16, 0.68).box(1, 0.6, 0.06, 'cave', 0x18120e, 0, 0.18, 0.7);
  // hood on two posts, and the chimney
  for (const s of [-1, 1]) w.box(0.2, 1.2, 0.2, 'stone', C.stone, s * 0.8, 1.14, 0.55).box(0.22, 1.3, 1.2, 'stone', 0x9a9086, s * 0.8, 1.14, -0.1);
  w.lathe([[1.38, 0], [1.4, 0.16], [0.68, 0.95], [0.6, 1]], 'stone', 0x9a9086, 0, 2.3, 0, 4, { ry: Math.PI / 4, sz: 0.8, flat: true }).box(0.86, 1.7, 0.8, 'stone', 0x9a9086, 0, 3.1, -0.05).box(1.06, 0.2, 1, 'stone', C.stone, 0, 4.7, -0.05, 0, { dirt: 0 });
  w.on('detail', () => {
    for (let i = 0; i < 16; i++) w.ball(0.09 + hash(i) * 0.05, i % 3 ? 'earth' : 'glow', i % 3 ? 0x2a2220 : 0xffa040, (hash(i * 3) - 0.5) * 1.2, 1.24, 0.14 + (hash(i * 7) - 0.5) * 0.8, { dirt: 0 }, 0);
    // bellows and tongs
    w.at(1.25, 0.5, 0.1, -HALF, () => { w.slab([[-0.3, 0], [0.3, 0], [0.12, 0.8], [-0.12, 0.8]], 0.06, 'wood', C.oak, 0, 0.3, 0, { rx: -HALF }).slab([[-0.3, 0], [0.3, 0], [0.12, 0.8], [-0.12, 0.8]], 0.06, 'wood', C.oak, 0, 0, 0, { rx: -HALF - 0.12 }).slab([[-0.26, 0.02], [0.26, 0.02], [0.1, 0.74], [-0.1, 0.74]], 0.24, 'cloth', 0x6a4630, 0, 0.16, 0, { rx: -HALF }); });
    w.box(0.04, 0.9, 0.03, 'metal', C.iron, -1, 0.2, 0.62, 0, { rx: -0.2 }).box(0.04, 0.9, 0.03, 'metal', C.iron, -0.94, 0.2, 0.62, 0, { rx: -0.2, rz: 0.08 });
  });
};

const weaponRack: Draw = (w) => {
  for (const s of [-1, 1]) w.box(0.11, 1.62, 0.11, 'wood', C.wood, s * 0.84, 0, 0).box(0.1, 0.1, 0.72, 'wood', C.wood, s * 0.84, 0, 0).cone(0.09, 0.14, 'wood', C.wood, s * 0.84, 1.62, 0, 4);
  for (const y of [0.42, 1.36]) w.box(1.7, 0.09, 0.12, 'wood', C.oak, 0, y, 0, 0, { dirt: 0 });
  w.on('detail', () => {
    // two swords, an axe, a spear
    for (const x of [-0.6, -0.26]) w.box(0.075, 0.95, 0.02, 'metal', STEEL, x, 0.14, 0.11).box(0.26, 0.045, 0.05, 'metal', C.gold, x, 1.09, 0.11).box(0.04, 0.2, 0.04, 'wood', 0x4a3020, x, 1.13, 0.11).ball(0.035, 'metal', C.gold, x, 1.36, 0.11, {}, 1);
    w.cyl(0.025, 0.028, 1.5, 'wood', C.oak, 0.16, 0.1, 0.11, 6).slab([[0, 0], [0.24, -0.1], [0.28, 0.14], [0.24, 0.36], [0, 0.22]], 0.03, 'metal', STEEL, 0.17, 1.26, 0.11);
    w.cyl(0.022, 0.025, 1.95, 'wood', C.oak, 0.56, 0.04, 0.11, 6).cone(0.06, 0.3, 'metal', STEEL, 0.56, 1.98, 0.11, 4, { sz: 0.4 });
    w.lathe([[0.3, 0], [0.24, 0.05], [0.08, 0.09], [0.001, 0.12]], 'metal', 0x4a6284, 0.16, 0.42, 0.2, 16, { rx: HALF - 0.12 });
  });
};

const grindstone: Draw = (w) => {
  w.cyl(0.46, 0.46, 0.16, 'stone', 0xa8a298, -0.08, 0.82, 0, 20, { rz: -HALF, dirt: 0 }).cyl(0.05, 0.05, 0.7, 'metal', C.iron, -0.35, 0.82, 0, 7, { rz: -HALF });
  for (const s of [-1, 1]) for (const q of [-1, 1]) w.box(0.09, 0.98, 0.09, 'wood', C.wood, s * 0.22, -0.03, q * 0.24, 0, { rx: -q * 0.27 });
  w.box(0.34, 0.2, 0.9, 'wood', C.oak, 0, 0.26, 0);
  w.on('detail', () => { w.box(0.04, 0.26, 0.05, 'metal', C.iron, 0.36, 0.6, 0).cyl(0.03, 0.03, 0.16, 'wood', C.oak, 0.36, 0.6, 0, 6, { rz: -HALF }); });
};

const dummy: Draw = (w) => {
  w.cyl(0.07, 0.08, 1.5, 'wood', C.wood, 0, -0.1, 0, 8).box(0.9, 0.09, 0.12, 'wood', C.wood, 0, 0, 0).box(0.12, 0.09, 0.9, 'wood', C.wood, 0, 0, 0);
  w.lathe([[0.16, 0], [0.24, 0.08], [0.22, 0.34], [0.29, 0.66], [0.2, 0.82], [0.09, 0.88]], 'cloth', 0xcaa870, 0, 0.96, 0, 12).ball(0.19, 'cloth', 0xd2b27a, 0, 1.98, 0, { sy: 1.12 }, 1);
  w.cyl(0.055, 0.055, 1.44, 'wood', C.wood, -0.72, 1.56, 0, 7, { rz: -HALF });
  for (const s of [-1, 1]) w.cyl(0.1, 0.085, 0.42, 'cloth', 0xcaa870, s * 0.28, 1.56, 0, 8, { rz: -s * HALF });
  w.on('detail', () => {
    for (const [y, r] of [[1.1, 0.25], [1.36, 0.25], [1.82, 0.14]]) w.torus(r, 0.02, 'cloth', 0x6a4a2c, 0, y, 0, { rx: HALF, seg: 12 });
    w.torus(0.13, 0.022, 'cloth', 0xb03a30, 0, 1.52, 0.27, { seg: 14 }).torus(0.055, 0.022, 'cloth', 0xb03a30, 0, 1.52, 0.29, { seg: 10 });
    w.lathe([[0.23, 0], [0.21, 0.1], [0.12, 0.2], [0.001, 0.23]], 'metal', STEEL, 0, 2.04, 0, 12);
    w.lathe([[0.27, 0], [0.22, 0.05], [0.001, 0.1]], 'wood', C.oak, 0.66, 1.5, 0.08, 14, { rx: HALF });
    for (let i = 0; i < 8; i++) w.cone(0.012, 0.18, 'cloth', HAY, Math.sin(i * 0.8) * 0.17, 0.98, Math.cos(i * 0.8) * 0.17, 4, { rx: Math.PI + Math.cos(i * 0.8) * 0.5, rz: -Math.sin(i * 0.8) * 0.5 });
  });
};

const altar: Draw = (w) => {
  w.box(2.2, 0.16, 1.4, 'stone', C.dark, 0, -0.04, 0).box(1.4, 0.66, 0.74, 'stone', C.stone, 0, 0.12, 0).box(1.6, 0.13, 0.94, 'stone', C.trim, 0, 0.78, 0, 0, { dirt: 0 }).box(1.52, 0.1, 0.86, 'stone', C.trim, 0, 0.12, 0);
  for (const s of [-1, 1]) w.lathe([[0.09, 0], [0.07, 0.08], [0.07, 0.5], [0.1, 0.56]], 'plaster', C.marble, s * 0.62, 0.22, 0.37, 9);
  w.surface(8, 3, (u, v) => [(u - 0.5) * 0.62, 0.92 - Math.max(0, v - 0.34) * 0.72, v < 0.34 ? 0.1 + v * 1.12 : 0.485 + 0.012 * Math.sin(u * 22)], 'cloth', 0x8a2f3a);
  w.on('detail', () => {
    for (const s of [-1, 1]) w.lathe([[0.1, 0], [0.04, 0.05], [0.03, 0.22], [0.08, 0.28]], 'metal', C.gold, s * 0.56, 0.91, 0, 9).cyl(0.035, 0.04, 0.24, 'plaster', 0xf6efd8, s * 0.56, 1.18, 0, 7).cone(0.03, 0.11, 'glow', 0xffc060, s * 0.56, 1.42, 0, 6);
    w.torus(0.17, 0.028, 'metal', C.gold, 0, 1.4, -0.16, { seg: 18 }).cyl(0.03, 0.06, 0.32, 'metal', C.gold, 0, 0.91, -0.16, 7);
    ring(8, 0.24, (x, y, _i, a) => w.box(0.025, 0.12, 0.02, 'metal', C.gold, x, 1.34 + y, -0.16, 0, { rz: -a }));
    w.lathe([[0.06, 0], [0.16, 0.06], [0.18, 0.1]], 'metal', C.gold, 0.2, 0.91, 0.16, 12);
  });
};

/** A robed saint with folded hands on a plinth. */
const statue: Draw = (w) => {
  w.box(1, 0.16, 1, 'stone', C.dark, 0, -0.04, 0).box(0.78, 0.42, 0.78, 'stone', C.stone, 0, 0.12, 0).box(0.92, 0.1, 0.92, 'stone', C.trim, 0, 0.54, 0, 0, { dirt: 0 });
  w.surface(26, 10, (u, v) => {
    const a = u * TAU;
    const r = 0.17 + 0.17 * (1 - v) ** 1.4 + (v > 0.72 ? 0.05 * Math.sin(((v - 0.72) / 0.28) * Math.PI) : 0);
    const fold = 1 + 0.07 * (1 - v) * Math.cos(a * 9);
    return [Math.sin(a) * r * fold, 0.64 + v * 1.22, Math.cos(a) * r * fold * 0.82];
  }, 'plaster', C.marble);
  w.ball(0.13, 'plaster', C.marble, 0, 2.03, 0.02, { sy: 1.2, dirt: 0 }, 2).lathe([[0.2, 0], [0.17, 0.12], [0.165, 0.28], [0.1, 0.4], [0.001, 0.43]], 'plaster', C.marble, 0, 1.83, -0.075, 14, { dirt: 0 });
  for (const s of [-1, 1]) w.tube([[s * 0.2, 1.74, 0], [s * 0.27, 1.5, 0.06], [s * 0.15, 1.42, 0.2], [0, 1.52, 0.26]], [0.085, 0.045], 'plaster', C.marble, 9, 7);
  w.on('detail', () => { w.torus(0.2, 0.018, 'metal', C.gold, 0, 2.12, -0.13, { seg: 20 }).ball(0.055, 'plaster', C.marble, 0, 1.57, 0.27, { sy: 1.5 }, 1); });
};

const barn: Draw = (w, p) => {
  const [W, D, H] = [p.w ?? 10, p.d ?? 8, 4.2];
  w.box(W + 0.3, 0.9, D + 0.3, 'stone', C.dark, 0, -0.4, 0).box(W, H - 0.4, D, 'wood', BARN, 0, 0.4, 0);
  w.at(0, H, 0, 0, () => longRoof(w, W, D, D * 0.36, 0x7a4636, { over: 0.55, gable: BARN, gableSlot: 'wood', trim: 0xf0e6d0 }));
  for (const x of [-1, 1]) for (const z of [-1, 1]) w.box(0.26, H, 0.26, 'wood', 0xf0e6d0, x * (W / 2), 0.3, z * (D / 2), 0, { dirt: 0 });
  band(w, W, D, H - 0.2, 0.2, 0.08, 0xf0e6d0, 'wood');
  // double door with crossed braces, hayloft above, small windows
  w.at(0, 0.3, D / 2 + 0.02, 0, () => {
    w.box(3.7, 3.3, 0.12, 'wood', 0xf0e6d0, 0, 0, 0, 0, { dirt: 0 });
    for (const s of [-1, 1]) w.at(s * 0.85, 0.05, 0.08, 0, () => {
      w.box(1.62, 3.1, 0.1, 'wood', 0x8a3a2c);
      for (const y of [0, 1.48, 2.94]) w.box(1.62, 0.16, 0.08, 'wood', 0xf0e6d0, 0, y, 0.08, 0, { dirt: 0 });
      for (const y of [0.82, 2.29]) for (const q of [-1, 1]) w.at(0, y, 0.075, 0, () => w.box(0.12, 1.9, 0.05, 'wood', 0xf0e6d0, 0, -0.95, 0, 0, { dirt: 0 }), 1, 0, q * 0.82);
    });
    w.box(3.9, 0.12, 0.12, 'metal', C.iron, 0, 3.34, 0.12);
  });
  for (const s of [-1, 1]) {
    w.at(s * W * 0.36, 1.9, D / 2 + 0.02, 0, () => { w.box(0.8, 0.9, 0.08, 'glow', C.glow).box(0.07, 0.9, 0.12, 'wood', 0xf0e6d0).box(0.8, 0.07, 0.12, 'wood', 0xf0e6d0, 0, 0.42, 0); for (const x of [-0.45, 0.45]) w.box(0.1, 1.1, 0.14, 'wood', 0xf0e6d0, x, -0.1, 0); });
    w.at(s * (W / 2 + 0.02), H + 0.3, 0, s * HALF, () => { w.box(1.5, 1.5, 0.1, 'wood', 0x3a2a20).box(1.7, 0.12, 0.16, 'wood', 0xf0e6d0, 0, 1.5, 0); for (const x of [-0.8, 0.8]) w.box(0.12, 1.5, 0.16, 'wood', 0xf0e6d0, x, 0, 0); });
  }
  w.on('detail', () => {
    w.at(W / 2 + 1.1, 0, D * 0.2, 0.5, () => { for (const [y, z] of [[0.4, 0], [0.4, 1], [1.12, 0.5]]) w.cyl(0.42, 0.42, 1.1, 'cloth', HAY, -0.55, y, z, 14, { rz: -HALF }); });
    barrel(w, -W / 2 + 0.7, 0, D / 2 + 0.6);
    for (let i = 0; i < 9; i++) for (const s of [-1, 1]) w.box(0.04, H - 0.7, 0.04, 'wood', 0x7e3226, -W / 2 + ((i + 0.5) * W) / 9, 0.5, s * (D / 2 + 0.01));
  });
};

const fence: Draw = (w, p) => {
  const [W, D] = [p.w ?? 12, p.d ?? 10];
  const rail = (x0: number, z0: number, x1: number, z1: number): void => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.ceil(len / 2.5);
    w.at(x0, 0, z0, Math.atan2(-(z1 - z0), x1 - x0), () => {
      for (let i = 0; i <= n; i++) { const x = (i * len) / n; const k = hash(i * 3.1 + x0 + z1); w.cyl(0.075, 0.095, 1.24 + k * 0.1, 'wood', k > 0.5 ? C.wood : C.oak, x, -0.1, 0, 7, { rz: (k - 0.5) * 0.08 }); }
      for (let i = 0; i < n; i++) for (const y of [0.42, 0.9]) { const k = hash(i * 1.7 + y * 9 + z0) - 0.5; w.cyl(0.045, 0.06, len / n + 0.24, 'wood', C.oak, (i * len) / n - 0.12, y + k * 0.06, 0.07 * (i % 2 ? 1 : -1), 6, { rz: -HALF + k * 0.05 }); }
    });
  };
  rail(-W / 2, -D / 2, W / 2, -D / 2);
  rail(W / 2, -D / 2, W / 2, D / 2);
  rail(W / 2, D / 2, 1.5, D / 2);
  rail(-1.5, D / 2, -W / 2, D / 2);
  rail(-W / 2, D / 2, -W / 2, -D / 2);
  // gate that stands open
  w.at(1.5, 0, D / 2, -1.9, () => { for (const y of [0.2, 0.56, 0.92]) w.box(2.7, 0.1, 0.05, 'wood', C.oak, -1.4, y, 0); w.box(0.1, 0.95, 0.06, 'wood', C.oak, -2.7, 0.14, 0).box(2.72, 0.09, 0.04, 'wood', C.wood, -1.4, 0.55, 0.03, 0, { rz: -0.26 }); });
};

const scarecrow: Draw = (w) => {
  w.cyl(0.05, 0.06, 2.1, 'wood', C.wood, 0, -0.1, 0, 7).cyl(0.04, 0.04, 1.7, 'wood', C.wood, -0.85, 1.6, 0, 6, { rz: -HALF });
  w.lathe([[0.34, 0], [0.24, 0.4], [0.23, 0.6], [0.09, 0.72]], 'cloth', 0x6a5a86, 0, 1, 0, 10).ball(0.17, 'cloth', 0xdcc08a, 0, 1.94, 0, { sy: 1.1 }, 1);
  for (const s of [-1, 1]) w.cyl(0.13, 0.085, 0.6, 'cloth', 0x6a5a86, s * 0.12, 1.6, 0, 8, { rz: -s * HALF });
  w.lathe([[0.38, 0], [0.18, 0.04], [0.15, 0.1], [0.05, 0.38], [0.001, 0.4]], 'cloth', 0x7a5a34, 0, 2.05, 0, 12, { rz: 0.08 });
  w.on('detail', () => {
    for (const s of [-1, 1]) { w.ball(0.022, 'cloth', 0x2a2018, s * 0.06, 1.98, 0.155, {}, 1); for (let i = 0; i < 5; i++) w.cone(0.012, 0.26, 'cloth', HAY, s * 0.7, 1.6, 0, 4, { rz: -s * (HALF + (i - 2) * 0.22), rx: (i % 2) * 0.3 }); }
    for (let i = 0; i < 9; i++) w.cone(0.014, 0.3, 'cloth', HAY, Math.sin(i * 0.7) * 0.24, 1.03, Math.cos(i * 0.7) * 0.24, 4, { rx: Math.PI });
    w.box(0.16, 0.16, 0.03, 'cloth', 0xc07a3a, 0.09, 1.26, 0.25, 0, { rx: -0.22 }).torus(0.12, 0.03, 'cloth', 0xb03a30, 0, 1.74, 0, { rx: HALF, seg: 10 });
  });
};

const PROPS: Record<Prop['kind'], Draw> = {
  table, furnace, weapon_rack: weaponRack, grindstone, dummy, altar, statue, barn, fence, scarecrow,
  bench: (w) => { for (const s of [-1, 1]) w.box(0.17, 0.07, 1.9, 'wood', s > 0 ? C.oak : 0x8f6a42, s * 0.095, 0.42, 0, 0, { dirt: 0 }).box(0.32, 0.43, 0.09, 'wood', C.wood, 0, 0, s * 0.72); w.box(0.06, 0.1, 1.4, 'wood', C.wood, 0, 0.2, 0); },
  barrel: (w, _p, seed) => barrel(w, 0, 0, 0, 0.95 + hash(seed) * 0.12),
  crates: (w) => { crate(w, 0.8, 0, 0, 0, 0.2); crate(w, 0.7, 0.8, 0, 0.2, -0.3); crate(w, 0.6, 0.3, 0.8, 0.1, 0.6); },
  anvil: (w, _p, seed) => asHub(w, 'anvil', seed),
  haystack: (w, _p, seed) => asHub(w, 'haystack', seed),
  trough: (w, _p, seed) => asHub(w, 'water_trough', seed),
  tavern_sign: (w) => sign(w, 0xb98232, () => w.cyl(0.11, 0.12, 0.26, 'metal', C.gold, -0.03, -0.17, 0, 10).torus(0.075, 0.02, 'metal', C.gold, 0.12, -0.04, 0, { seg: 10 }).ball(0.1, 'plaster', C.trim, -0.03, 0.1, 0, { sy: 0.5 }, 1)),
  forge_sign: (w) => sign(w, 0x4a5160, () => { for (const s of [-1, 1]) w.at(0, 0, 0, 0, () => w.box(0.045, 0.44, 0.03, 'wood', C.oak, 0, -0.24, 0).box(0.2, 0.11, 0.05, 'metal', STEEL, 0, 0.13, 0), 1, 0, s * 0.7); }),
  shop_sign: (w) => sign(w, 0x3f6f96, () => { w.lathe([[0.1, 0], [0.16, 0.08], [0.13, 0.22], [0.05, 0.28], [0.1, 0.35]], 'cloth', 0xe0c080, 0, -0.18, 0, 10, { sz: 0.5 }).torus(0.055, 0.016, 'metal', C.gold, 0, 0.1, 0, { rx: HALF, seg: 10 }); }),
};

export function drawTownProp(w: Writer, p: Prop, y: number, seed: number): void {
  w.at(p.x, y, p.z, p.rot, () => PROPS[p.kind](w, p, seed));
}

/** Stall of the hub market with an awning in the colour of the plan. */
export function drawTownStall(w: Writer, x: number, y: number, z: number, rot: number, color: number, seed: number): void {
  const variant = [0xc9483b, 0xe8a33a, 0x3f7fb3, 0x5aa070, 0xd9c27e, 0x8a5ab3].indexOf(color);
  w.at(x, y, z, rot, () => drawHubProp(w, { id: 'stall', kind: 'market_stall', x: 0, y: 0, z: 0, rotationY: 0, scale: 0.86, colorVariant: Math.max(0, variant) } as unknown as PropSpec, seed));
}

/** Round basin with a pillar, four spouts and falling water in the middle of the plaza. */
export function drawTownWell(w: Writer): void {
  w.cyl(2.9, 3, 0.16, 'stone', C.dark, 0, -0.02, 0, 24).lathe([[2.42, 0], [2.42, 0.16], [2.24, 0.26], [2.22, 0.66], [2.44, 0.78], [2.44, 0.94], [1.96, 0.94], [1.94, 0.3]], 'stone', C.stone, 0, 0.1, 0, 28);
  w.cyl(1.98, 1.98, 0.04, 'water', 0x3f86a8, 0, 0.74, 0, 24);
  w.lathe([[0.62, 0], [0.62, 0.8], [0.44, 0.96], [0.32, 1.2], [0.28, 2], [0.4, 2.14], [0.4, 2.34], [0.2, 2.5], [0.34, 2.72], [0.3, 2.98], [0.02, 3.3]], 'stone', C.trim, 0, 0.1, 0, 14);
  ring(4, 0.3, (x, z, _i, ry) => w.at(x, 1.86, z, ry, () => {
    w.tube([[0, 0, 0], [0, 0.03, 0.28], [0, -0.05, 0.4]], 0.045, 'metal', C.copper, 6, 6);
    w.on('detail', () => w.tube([[0, -0.06, 0.4], [0, -0.28, 0.58], [0, -1.08, 0.78]], [0.03, 0.055], 'water', 0xcfeaf2, 8, 5));
  }));
  w.on('detail', () => { ring(12, 2.24, (x, z, _i, ry) => w.box(0.12, 0.4, 0.08, 'stone', C.trim, x, 0.36, z, ry, { dirt: 0 })); w.at(2.7, 0.14, 0.7, 0, () => { w.lathe([[0.15, 0], [0.2, 0.32], [0.17, 0.32]], 'wood', C.oak, 0, 0, 0, 10).torus(0.19, 0.015, 'metal', C.iron, 0, 0.22, 0, { rx: HALF, seg: 12 }).torus(0.19, 0.012, 'metal', C.iron, 0, 0.32, 0, { arc: Math.PI, seg: 10 }); }); });
}

/** Flagpole with a swallow-tailed banner in the colour of the nation. */
export function drawFlagpole(w: Writer, x: number, y: number, z: number, yaw: number, color: number, height: number): void {
  w.at(x, y, z, yaw, () => {
    w.lathe([[0.42, -0.1], [0.42, 0.18], [0.24, 0.32], [0.16, 0.5]], 'stone', C.stone, 0, 0, 0, 8).cyl(0.06, 0.1, height, 'wood', C.wood, 0, 0.1, 0, 8).lathe([[0.08, 0], [0.18, 0.12], [0.05, 0.26], [0.09, 0.34], [0.01, 0.62]], 'metal', C.gold, 0, height + 0.06, 0, 8);
    w.cyl(0.045, 0.045, 1.7, 'wood', C.wood, -0.05, height - 0.5, 0, 6, { rz: -HALF }).ball(0.08, 'metal', C.gold, 1.65, height - 0.5, 0, {}, 1);
    const H = height * 0.42;
    w.surface(8, 10, (u, v) => [0.16 + u * 1.34, height - 0.56 - v * H + (v > 0.99 ? (0.5 - Math.abs(u - 0.5)) * 0.8 : 0), Math.sin(v * 5 + u * 3) * 0.09 * v], 'cloth', color);
    for (const s of [-1, 1]) w.torus(0.3, 0.05, 'cloth', C.gold, 0.83, height - 0.56 - H * 0.42, 0.09 * s + 0.02, { seg: 14 }).ball(0.13, 'cloth', C.gold, 0.83, height - 0.56 - H * 0.42, 0.09 * s + 0.02, { sz: 0.3 }, 1);
  });
}

/** Towers, gatehouses and buttresses; the curtain wall itself is a mesh of its own (`TownsAndRoads.townWall`). */
export function drawTownWalls(w: Writer, plan: TownWalls, ground: (x: number, z: number) => number, flag: number): void {
  for (const t of plan.towers) w.at(t.x, ground(t.x, t.z), t.z, 0, () => turret(w, t.radius, t.height, t.radius * 2.3, C.terracotta, { foot: 2.4, seg: 14, flag }));
  for (const s of plan.segments) w.at(s.x, ground(s.x, s.z), s.z, s.rot, () => {
    const face = plan.thickness / 2;
    w.box(1.1, plan.height * 0.74, 0.8, 'stone', C.stone, 0, -1.2, face + 0.3).slab([[0, 0], [0.8, 0], [0, 0.8]], 1.1, 'stone', C.trim, 0, plan.height * 0.74 - 1.2, face - 0.1, { ry: -HALF, dirt: 0 });
    w.on('detail', () => w.box(s.length, 0.3, 0.2, 'stone', C.trim, 0, plan.height - 0.75, face + 0.06, 0, { dirt: 0 }));
  });
  for (const g of plan.gates) w.at(g.x, ground(g.x, g.z), g.z, g.rot, () => {
    const H = plan.height;
    const s = new THREE.Shape();
    s.moveTo(-6.6, -2);
    s.lineTo(-5.5, -2);
    s.lineTo(-5.5, H - 3.4);
    s.bezierCurveTo(-5.3, H - 1.2, -2.8, H - 0.3, 0, H - 0.3);
    s.bezierCurveTo(2.8, H - 0.3, 5.3, H - 1.2, 5.5, H - 3.4);
    s.lineTo(5.5, -2);
    s.lineTo(6.6, -2);
    s.lineTo(6.6, H + 1.4);
    s.lineTo(-6.6, H + 1.4);
    s.closePath();
    w.shape(s, 2.6, 'stone', C.stone, 0, 0, 0, { curve: 12 });
    band(w, 13.2, 2.6, H + 1.2, 0.34, 0.3);
    crenels(w, 13.2, 2.7, H + 1.5);
    // portcullis drawn up under the arch
    for (let x = -4.4; x <= 4.4; x += 0.8) w.box(0.12, 1.5, 0.12, 'metal', C.iron, x, H - 1.5 - Math.abs(x) * 0.3, 0).cone(0.1, 0.26, 'metal', C.iron, x, H - 1.5 - Math.abs(x) * 0.3, 0, 4, { rx: Math.PI });
    w.on('detail', () => {
      for (const q of [0, 1]) w.at(0, 0, 0, q * Math.PI, () => w.at(0, 0, 1.32, 0, () => {
        w.slab([[-0.7, 0.8], [0.7, 0.8], [0.7, 0], [0, -0.8], [-0.7, 0]], 0.2, 'cloth', flag, 0, H + 0.55, 0.05, { dirt: 0 }).torus(0.32, 0.06, 'metal', C.gold, 0, H + 0.65, 0.2, { seg: 14 });
        for (const x of [-6.05, 6.05]) lantern(w, x, 2.6, 0.35);
      }));
    });
  });
}
