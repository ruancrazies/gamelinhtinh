/** Everything of kind `prop` in the structure plans: furniture, statues, ships, crystals, treasure... Local +z is the front. */
import * as THREE from 'three';
import type { PropModule } from '@shared/structures';
import { doorway, torch, type Ground } from './caves';
import { HALF, TAU, archFrame, hash, noise3, ring, type Slot, type Writer } from './kit';
import { lookOf, type Look } from './looks';
import { crystal, gableRoof, onion } from './modules';
import { SEA_PALACE_PROPS } from './seaPalace';

type V3 = [number, number, number];
type Draw = (w: Writer, m: PropModule, look: Look, ground: Ground) => void;

const BONE = 0xe4dac0;
const IRON = 0x4c4a4c;
const GOLD = 0xe0ae3e;
const SLIME = 0x36b8a4;

/** Shallow pool of slime: low domes, because the cave floor is not flat. */
function slimePool(w: Writer, r: number, seed: number): void {
  for (let i = 0; i < 5; i++) {
    const a = i * 2.5 + seed;
    const d = i ? r * 0.55 : 0;
    const k = r * (i ? 0.38 + 0.2 * hash(i + seed) : 0.72);
    w.ball(k, 'ice', i % 2 ? 0x1f7f78 : 0x279a8c, Math.cos(a) * d, 0.03, Math.sin(a) * d, { sy: 0.2 / k }, 3);
  }
}

function fire(w: Writer, x: number, y: number, z: number, s: number, color = 0xff8a22): void {
  for (let i = 0; i < 5; i++) {
    const a = i * 1.26;
    w.cone(0.34 * s, (1 + hash(i) * 0.7) * s, 'fire', i % 2 ? color : 0xffc04a, x + Math.cos(a) * 0.3 * s, y, z + Math.sin(a) * 0.3 * s, 5, { rx: Math.sin(a) * -0.16, rz: Math.cos(a) * 0.16 });
  }
  w.cone(0.24 * s, 1.1 * s, 'fire', 0xfff2c4, x, y, z, 5);
}

interface FigureOptions {
  /** Colours: body, trim. */
  c: number;
  t: number;
  slot?: Slot;
  robe?: boolean;
  beard?: number;
  crown?: boolean;
  horns?: boolean;
  wings?: boolean;
  /** Broad shoulders (1 = human). */
  bulk?: number;
  weapon?: 'sword' | 'axe' | 'staff' | 'hammer' | 'harp';
  sit?: boolean;
  kneel?: boolean;
  cape?: number;
  plinth?: boolean;
  eyes?: number;
}

/** Statue of a standing, sitting or kneeling figure of total height h, facing +z. */
function figure(w: Writer, h: number, o: FigureOptions): void {
  const s = o.slot ?? 'stone';
  const k = h / 8; // eight heads tall
  const b = o.bulk ?? 1;
  const flat = { dirt: 0.1 };
  const limb = (a: V3, m: V3, e: V3, r: number): void => { w.tube([a, m, e], [r * k, r * k * 0.74], s, o.c, 6, 7); };
  if (o.plinth) w.box(3.4 * k * b, 0.5 * k, 3 * k * b, 'stone', o.t, 0, -0.5 * k, 0);
  const drop = o.sit ? 1.9 * k : o.kneel ? 2 * k : 0;
  const hip = 4 * k - drop;
  if (o.robe) {
    w.lathe([[1.5 * k * b, 0], [1.36 * k * b, 0.3 * k], [0.9 * k * b, 2.6 * k], [0.72 * k * b, 4.2 * k]], s, o.c, 0, 0, 0, 14, { sz: 0.8, ...flat });
    ring(9, 1.1 * k * b, (x, z) => w.cyl(0.05 * k, 0.16 * k, 3.6 * k, s, o.t, x, 0, z * 0.82, 5));
  } else if (o.sit) {
    for (const q of [-1, 1]) {
      limb([q * 0.62 * k * b, hip, 0.1 * k], [q * 0.76 * k * b, hip + 0.1 * k, 1.1 * k], [q * 0.76 * k * b, hip, 2 * k], 0.46 * b);
      limb([q * 0.76 * k * b, hip + 0.1 * k, 1.9 * k], [q * 0.76 * k * b, hip * 0.5, 2 * k], [q * 0.76 * k * b, 0.2 * k, 1.95 * k], 0.38 * b);
      w.box(0.6 * k * b, 0.34 * k, 1.2 * k, s, o.t, q * 0.76 * k * b, 0, 2.2 * k);
    }
  } else if (o.kneel) {
    limb([0.5 * k * b, hip, 0], [0.62 * k * b, 1.9 * k, 1.2 * k], [0.62 * k * b, 1.9 * k, 1.5 * k], 0.44 * b);
    limb([0.62 * k * b, 1.9 * k, 1.5 * k], [0.62 * k * b, 1 * k, 1.55 * k], [0.62 * k * b, 0, 1.5 * k], 0.36 * b);
    limb([-0.5 * k * b, hip, 0], [-0.6 * k * b, 0.9 * k, 0.5 * k], [-0.6 * k * b, 0.25 * k, 0.6 * k], 0.44 * b);
    limb([-0.6 * k * b, 0.3 * k, 0.6 * k], [-0.6 * k * b, 0.3 * k, -0.5 * k], [-0.6 * k * b, 0.3 * k, -1.4 * k], 0.34 * b);
  } else {
    for (const q of [-1, 1]) {
      limb([q * 0.5 * k * b, hip, 0], [q * 0.62 * k * b, 2.1 * k, 0.12 * k], [q * 0.7 * k * b, 0.2 * k, 0], 0.46 * b);
      w.box(0.66 * k * b, 0.42 * k, 1.3 * k, s, o.t, q * 0.7 * k * b, 0, 0.28 * k);
    }
    w.lathe([[1.12 * k * b, 0], [0.86 * k * b, 1.3 * k]], s, o.t, 0, hip - 1 * k, 0, 12, { sz: 0.74, ...flat });
  }
  // torso, belt, shoulders, head
  w.lathe([[0.78 * k * b, 0], [0.72 * k * b, 0.7 * k], [1.08 * k * b, 1.9 * k], [0.96 * k * b, 2.5 * k], [0.34 * k, 2.86 * k]], s, o.c, 0, hip - 0.05 * k, 0, 14, { sz: 0.66, ...flat });
  w.lathe([[0.86 * k * b, 0], [0.86 * k * b, 0.28 * k]], s, o.t, 0, hip, 0, 14, { sz: 0.72, ...flat });
  const sh = hip + 2.3 * k;
  const hy = hip + 3.45 * k;
  for (const q of [-1, 1]) w.ball(0.4 * k * b, s, o.t, q * 1.16 * k * b, sh, 0, { sy: 0.85 }, 2);
  w.cyl(0.26 * k, 0.32 * k, 0.6 * k, s, o.c, 0, hip + 2.6 * k, 0, 10).ball(0.52 * k, s, o.c, 0, hy, 0.04 * k, { sy: 1.16, sx: 0.88 }, 2);
  w.box(0.12 * k, 0.26 * k, 0.16 * k, s, o.c, 0, hy - 0.16 * k, 0.5 * k).box(0.66 * k, 0.12 * k, 0.16 * k, s, o.t, 0, hy + 0.1 * k, 0.4 * k);
  if (o.eyes !== undefined) for (const q of [-1, 1]) w.ball(0.075 * k, 'glow', o.eyes, q * 0.19 * k, hy + 0.04 * k, 0.48 * k, {}, 1);
  if (o.beard !== undefined) w.lathe([[0.03 * k, -2 * k], [0.4 * k, -1 * k], [0.56 * k, -0.2 * k], [0.36 * k, 0.1 * k]], s, o.beard, 0, hy - 0.15 * k, 0.32 * k, 10, { sz: 0.55, ...flat });
  if (o.crown) { w.lathe([[0.54 * k, 0], [0.6 * k, 0.3 * k]], 'metal', GOLD, 0, hy + 0.26 * k, 0.04 * k, 14); ring(7, 0.55 * k, (x, z) => w.cone(0.13 * k, 0.5 * k, 'metal', GOLD, x, hy + 0.5 * k, z + 0.04 * k, 4)); }
  if (o.horns) for (const q of [-1, 1]) w.tube([[q * 0.34 * k, hy + 0.3 * k, 0], [q * 0.9 * k, hy + 0.6 * k, -0.1 * k], [q * 1 * k, hy + 1.3 * k, 0.2 * k]], [0.17 * k, 0.03 * k], s, o.t, 8, 6);
  if (o.wings) for (const q of [-1, 1]) {
    const root: V3 = [q * 0.4 * k, sh, -0.6 * k];
    const tip: V3[] = [[q * 2 * k, sh + 2.6 * k, -1.5 * k], [q * 3.3 * k, sh + 1 * k, -1.7 * k], [q * 2.9 * k, sh - 1 * k, -1.5 * k], [q * 1.8 * k, sh - 2.4 * k, -1.1 * k]];
    for (const e of tip) w.tube([root, [(root[0] + e[0]) / 2, (root[1] + e[1]) / 2 + 0.4 * k, (root[2] + e[2]) / 2], e], [0.2 * k, 0.04 * k], s, o.t, 6, 5);
    for (let i = 0; i < 3; i++) w.tris([root, tip[i], tip[i + 1], root, tip[i + 1], tip[i]], 'cloth', o.c);
  }
  if (o.cape !== undefined) w.surface(6, 6, (u, v) => [(u - 0.5) * (1.9 + v * 1.3) * k * b, sh + 0.3 * k - v * (sh + 0.1 * k), (-0.66 - 0.6 * v - 0.16 * Math.sin(u * 14)) * k], 'cloth', o.cape);
  // arms and what they hold
  const L: V3 = [-1.36 * k * b, sh - 2 * k, 0.8 * k];
  const R: V3 = o.weapon === 'harp' ? [0.5 * k, sh - 0.6 * k, 1.1 * k] : [1.3 * k * b, sh - 1.9 * k, 1 * k];
  const two = o.weapon === 'sword' || o.weapon === 'hammer' || o.weapon === 'axe';
  const grip: V3 = [0, o.sit ? hip + 0.9 * k : sh - 1.7 * k, (o.sit ? 2.1 : 1.35) * k];
  const hand = two ? [grip, grip] : [L, R];
  for (const [i, q] of [-1, 1].entries()) limb([q * 1.2 * k * b, sh, 0], [q * 1.62 * k * b, sh - 1.15 * k, 0.24 * k], hand[i], 0.32 * b);
  if (two) {
    const [gx, gy, gz] = grip;
    if (o.weapon === 'sword') {
      w.slab([[-0.26 * k, 0.9 * k], [-0.2 * k, gy], [0.2 * k, gy], [0.26 * k, 0.9 * k], [0, 0.1]], 0.12 * k, 'metal', 0xb8bec8, gx, 0, gz, { dirt: 0 });
      w.box(1.7 * k, 0.24 * k, 0.3 * k, 'metal', GOLD, gx, gy - 0.1 * k, gz).cyl(0.13 * k, 0.13 * k, 1.1 * k, s, o.t, gx, gy, gz, 8).ball(0.22 * k, 'metal', GOLD, gx, gy + 1.2 * k, gz, {}, 1);
    } else {
      w.cyl(0.13 * k, 0.15 * k, gy + 0.6 * k, 'wood', 0x5a4028, gx, 0, gz, 8);
      if (o.weapon === 'hammer') w.box(1.7 * k, 1 * k, 0.9 * k, 'metal', 0x8a8f98, gx, gy + 0.4 * k, gz).box(1.9 * k, 0.22 * k, 1 * k, 'metal', GOLD, gx, gy + 0.8 * k, gz);
      else for (const q of [-1, 1]) w.slab([[0, 0.5 * k], [1.2 * k, 0.9 * k], [1.4 * k, 0], [1.2 * k, -0.9 * k], [0, -0.5 * k]], 0.14 * k, 'metal', 0xaab0ba, gx, gy + 0.5 * k, gz, { ry: q > 0 ? 0 : Math.PI, dirt: 0 });
    }
  } else if (o.weapon === 'staff') {
    w.cyl(0.09 * k, 0.12 * k, 7.6 * k, 'metal', 0x6a5a88, R[0], 0, R[2], 8);
    w.torus(0.5 * k, 0.09 * k, 'metal', GOLD, R[0], 8 * k, R[2], { arc: TAU * 0.75, rz: -0.8 }).ball(0.26 * k, 'glow', o.eyes ?? 0xbf80ff, R[0], 8 * k, R[2], {}, 1);
  } else if (o.weapon === 'harp') {
    w.tube([[0.3 * k, sh - 2.2 * k, 1.1 * k], [1.7 * k, sh - 0.6 * k, 1.2 * k], [1.2 * k, sh + 1.2 * k, 1.1 * k], [0.1 * k, sh + 0.7 * k, 1.1 * k], [0.2 * k, sh - 2.2 * k, 1.1 * k]], 0.12 * k, 'metal', GOLD, 20, 6);
    for (let i = 0; i < 6; i++) w.cyl(0.02 * k, 0.02 * k, (2.6 - i * 0.24) * k, 'glow', 0xd8f4ff, (0.3 + i * 0.2) * k, sh + (-1.9 + i * 0.26) * k, 1.12 * k, 4);
  }
}

/** Crouching lion / sphinx body of length `len`, facing +z. */
function lion(w: Writer, len: number, c: number, t: number, human: boolean): void {
  const k = len / 6;
  const s: Slot = 'stone';
  w.box(2.6 * k, 0.8 * k, 6.4 * k, s, t, 0, 0, 0);
  w.at(0, 0.8 * k, 0, 0, () => {
    w.ball(k, s, c, 0, 1.05 * k, -0.6 * k, { sx: 0.95, sy: 1.02, sz: 2.2 }).ball(1.15 * k, s, c, 0, 1.3 * k, 1 * k, { sy: 1.15, sz: 0.95 });
    for (const q of [-1, 1]) {
      w.ball(0.7 * k, s, c, q * 0.8 * k, 0.75 * k, -1.7 * k, { sy: 1.1, sz: 1.35 });
      w.tube([[q * 0.8 * k, 0.8 * k, 1.1 * k], [q * 0.82 * k, 0.36 * k, 1.9 * k], [q * 0.82 * k, 0.3 * k, 3 * k]], [0.44 * k, 0.34 * k], s, c, 6, 8).ball(0.42 * k, s, t, q * 0.82 * k, 0.32 * k, 3 * k, { sy: 0.75 });
    }
    w.tube([[0, 0.8 * k, -2.6 * k], [1.2 * k, 0.4 * k, -2.8 * k], [1.4 * k, 0.3 * k, -1.6 * k]], [0.18 * k, 0.12 * k], s, c, 8, 6);
    const y = 2.85 * k;
    if (human) {
      w.slab([[-1.15 * k, -1.7 * k], [-1.2 * k, 0.2 * k], [-0.75 * k, 1 * k], [0.75 * k, 1 * k], [1.2 * k, 0.2 * k], [1.15 * k, -1.7 * k]], 0.95 * k, s, t, 0, y, 1.1 * k);
      w.ball(0.72 * k, s, c, 0, y, 1.45 * k, { sy: 1.2, sz: 0.85 }).box(0.16 * k, 0.4 * k, 0.24 * k, s, c, 0, y - 0.2 * k, 2 * k);
      w.box(1.9 * k, 0.26 * k, 0.3 * k, 'metal', GOLD, 0, y + 0.55 * k, 1.55 * k).box(0.22 * k, 1.1 * k, 0.22 * k, s, t, 0, y - 1.6 * k, 2 * k);
    } else {
      ring(12, 0.95 * k, (x, z, _i, ry) => w.at(x, y - 0.05 * k + z, 0.95 * k, 0, () => w.cone(0.34 * k, 0.95 * k, s, t, 0, 0, 0, 6, { rz: ry + Math.PI, dirt: 0 })));
      w.ball(0.84 * k, s, c, 0, y, 1.3 * k, { sz: 0.9 }).ball(0.45 * k, s, c, 0, y - 0.22 * k, 1.95 * k, { sy: 0.8 }).ball(0.13 * k, s, 0x5a4030, 0, y - 0.02 * k, 2.32 * k, {}, 1);
      for (const q of [-1, 1]) w.ball(0.24 * k, s, t, q * 0.62 * k, y + 0.75 * k, 1.2 * k, {}, 1).ball(0.1 * k, 'glow', 0xffb040, q * 0.34 * k, y + 0.16 * k, 2 * k, {}, 1);
    }
  });
}

function skull(w: Writer, s: number, x: number, y: number, z: number, ry = 0, horns = false): void {
  w.at(x, y, z, ry, () => {
    w.ball(s, 'plaster', BONE, 0, s, 0, { sy: 0.86, sz: 1.1 }, 2).box(s * 1.1, s * 0.6, s * 0.8, 'plaster', BONE, 0, s * 0.16, s * 0.72);
    for (const q of [-1, 1]) {
      w.ball(s * 0.26, 'rock', 0x1c1612, q * s * 0.42, s * 1.02, s * 0.92, {}, 1);
      if (horns) w.tube([[q * s * 0.7, s * 1.4, 0], [q * s * 1.6, s * 1.9, 0], [q * s * 1.9, s * 3, s * 0.4]], [s * 0.26, s * 0.05], 'plaster', 0xcfc09a, 8, 6);
    }
  });
}

function coins(w: Writer, r: number, h: number, seed: number): void {
  w.lathe([[r, 0], [r * 0.72, h * 0.42], [r * 0.34, h * 0.8], [0.02, h]], 'metal', GOLD, 0, -0.05, 0, 16);
  for (let i = 0; i < 26; i++) {
    const a = i * 2.4 + seed;
    const q = r * (0.35 + 0.85 * hash(i + seed));
    w.cyl(0.13, 0.13, 0.05, 'metal', i % 4 ? 0xf0c452 : 0xd8dce4, Math.cos(a) * q, Math.max(0.03, h * (1 - q / r) * 0.86 + 0.06), Math.sin(a) * q, 8, { rx: (hash(i) - 0.5) * 1.4 });
  }
  w.lathe([[0.1, 0], [0.24, 0.06], [0.07, 0.3], [0.26, 0.5], [0.3, 0.8]], 'metal', 0xf0c452, r * 0.3, h * 0.62, r * 0.2, 10, { rz: 0.4 });
  for (let i = 0; i < 4; i++) w.ball(0.16, 'glow', [0xe04058, 0x3ac0a0, 0x5a8af0, 0xc070f0][i], Math.cos(i * 1.7 + seed) * r * 0.5, h * 0.55, Math.sin(i * 1.7 + seed) * r * 0.5, {}, 0);
}

function crate(w: Writer, s: number, x: number, y: number, z: number, ry: number): void {
  w.at(x, y, z, ry, () => { w.box(s, s, s, 'wood', 0xa37a4a); for (const q of [-1, 1]) { w.box(s + 0.08, 0.14, s + 0.08, 'wood', 0x7a5632, 0, q > 0 ? s - 0.14 : 0, 0); w.box(0.14, s, s + 0.08, 'wood', 0x7a5632, (q * s) / 2 - q * 0.07, 0, 0); } });
}

function barrel(w: Writer, x: number, y: number, z: number, s = 1): void {
  w.lathe([[0.34 * s, 0], [0.45 * s, 0.35 * s], [0.45 * s, 0.75 * s], [0.34 * s, 1.1 * s], [0.02, 1.1 * s]], 'wood', 0x8f6238, x, y, z, 12);
  for (const t of [0.22, 0.84]) w.torus(0.42 * s, 0.03 * s, 'metal', IRON, x, y + t * s, z, { rx: HALF, seg: 12 });
}

/** Ship hull along +z. `s` = scale; length about 26 m. */
function ship(w: Writer, sail: number, wreck: boolean): void {
  const L = 26;
  const half = (t: number): number => 3.5 * Math.sin(Math.min(1, t * 1.45) * HALF) ** 0.7 * (t > 0.72 ? 1 - ((t - 0.72) / 0.28) ** 2.2 : 1) * (t < 0.06 ? 0.8 : 1);
  const rail = (t: number): number => 2.6 + 2.6 * (1 - t) ** 3 + 1.8 * t ** 5;
  for (const q of [-1, 1]) {
    w.surface(26, 7, (u, v) => {
      const t = q > 0 ? 1 - u : u;
      const k = Math.sin(v * HALF) ** 0.6;
      return [q * half(t) * (0.12 + 0.88 * k), -1.4 + v * (rail(t) + 1.4), (t - 0.5) * L + (t > 0.9 ? v * 1.6 * (t - 0.9) * 10 : 0)];
    }, 'wood', 0x7e5230, { tint: (_u, v) => (Math.floor(v * 7) % 2 ? 0.92 : 1.06) * (v > 0.8 ? 1.3 : 1) });
    w.surface(26, 4, (u, v) => {
      const t = q > 0 ? u : 1 - u;
      return [q * (half(t) - 0.16) , 1.5 + v * (rail(t) - 1.5), (t - 0.5) * L];
    }, 'wood', 0x94673e);
    w.tube(Array.from({ length: 12 }, (_, i): V3 => [q * half(i / 11) * 1.01, rail(i / 11), (i / 11 - 0.5) * L]), 0.16, 'wood', 0x5a3a22, 24, 6);
  }
  w.surface(1, 24, (u, v) => { const t = 1 - v; return [(u - 0.5) * 2 * (half(t) - 0.1), 1.6 + (t < 0.24 ? 1.9 : 0), (t - 0.5) * L]; }, 'wood', 0xa8804e);
  w.box(6, 3.4, 5.4, 'wood', 0x8a5e36, 0, 1.4, -L * 0.36).box(6.4, 0.3, 6, 'wood', 0x5a3a22, 0, 4.7, -L * 0.36);
  for (const x of [-1.6, 0, 1.6]) w.box(0.9, 1, 0.2, 'glow', 0xffc068, x, 2.8, -L * 0.36 - 2.75);
  const masts: Array<[number, number]> = [[-3.4, 15], [4.6, 18]];
  for (const [i, [z, h]] of masts.entries()) {
    w.at(0, 1.4, z, 0, () => {
      w.cyl(0.18, 0.34, wreck && i ? h * 0.45 : h, 'wood', 0x6a4628, 0, 0, 0, 9);
      if (wreck) {
        w.surface(5, 5, (u, v) => [(u - 0.5) * 6, h * 0.42 - v * 4 * (0.6 + hash(Math.floor(u * 5)) * 0.4), 0.4 + Math.sin(u * 6) * 0.3], 'cloth', 0x9a9284);
        return;
      }
      for (const [y, W, H] of [[h * 0.3, 9.4, 5.6], [h * 0.68, 7.2, 4.2]]) {
        w.cyl(0.13, 0.13, W, 'wood', 0x6a4628, -W / 2, y + H, 0, 7, { rz: -HALF });
        w.surface(10, 8, (u, v) => [(u - 0.5) * W * (0.94 - 0.06 * Math.sin(v * Math.PI)), y + H * (1 - v), 0.25 + Math.sin(u * Math.PI) * Math.sin((0.15 + v * 0.85) * Math.PI * 0.86) * 1.7], 'cloth', sail, { tint: (u) => (Math.floor(u * 9.99) % 2 ? 0.92 : 1.04) });
      }
      for (const q of [-1, 1]) for (const a of [-1.8, 0, 1.8]) w.tube([[0, h * 0.94, 0], [q * 1.6, h * 0.45, a * 0.5], [q * 3.2, 1.3, a]], 0.035, 'wood', 0xb59a68, 4, 4);
      w.lathe([[0.1, 0], [1, 0.5], [1.1, 1.3]], 'wood', 0x7e5230, 0, h * 0.62, 0, 10);
      w.tris([[0, h + 0.6, 0], [0, h - 0.4, 0], [0, h + 0.1, -2.6]], 'cloth', 0xc2402e);
    });
  }
  if (!wreck) {
    w.tube([[0, 4.4, L * 0.44], [0, 5.6, L * 0.56], [0, 7, L * 0.7]], [0.3, 0.1], 'wood', 0x6a4628, 6, 7);
    w.tris([[0, 14, 5], [0, 6.8, L * 0.68], [0, 4.8, L * 0.4]], 'cloth', sail);
    w.light(0, 5.6, -L * 0.36);
  }
}

function tentHide(w: Writer, m: PropModule, look: Look, r: number, h: number): void {
  const seed = m.s ?? 0;
  const c = [0x9a7a52, 0x84663f, 0xab8a5e][(seed | 0) % 3];
  const N = 14;
  // open at the front (+z): the skirt skips the doorway
  const f = (u: number, v: number): V3 => {
    const a = HALF + 0.32 + u * (TAU - 0.64);
    const fold = 1 + 0.045 * Math.cos(u * N * TAU);
    const q = r * (1 - v * 0.93) * fold * (1 - 0.1 * Math.sin(v * Math.PI));
    return [Math.cos(a) * q, v * h, Math.sin(a) * q];
  };
  w.surface(N * 2, 6, (u, v) => f(1 - u, v), 'cloth', c, { tint: (u, v) => (0.74 + 0.34 * v) * (Math.floor(u * 7) % 2 ? 0.93 : 1.05) });
  ring(7, 0.5, (x, z) => w.cyl(0.07, 0.09, 1.9, 'wood', look.wood, x * 0.6, h - 0.5, z * 0.6, 5, { rx: z * 0.6, rz: -x * 0.6 }));
  w.on('detail', () => {
    for (const q of [-1, 1]) w.tube([[q * r * 0.33, 0, r * 0.94], [q * 0.4, h * 0.55, r * 0.45]], 0.09, 'wood', look.wood, 3, 5);
    w.torus(r * 1.02, 0.09, 'wood', 0xb59a68, 0, h * 0.1, 0, { rx: HALF });
    w.tris([[-0.45, 2.1, r * 0.84], [0.45, 2.1, r * 0.84], [0, 3, r * 0.68]], 'cloth', look.cloth);
    if (seed % 3 === 0) skull(w, 0.32, 0, h * 0.56, r * 0.46, 0, true);
    w.box(r * 1.1, 0.1, r * 1.1, 'cloth', 0x6a4e34, 0, 0.02, 0);
  });
}

function dome(w: Writer, r: number, y: number, slot: Slot, color: number, seg = 18): void {
  w.lathe(Array.from({ length: 7 }, (_, i): [number, number] => [Math.cos((i / 6) * HALF) * r, Math.sin((i / 6) * HALF) * r * 0.92]), slot, color, 0, y, 0, seg);
}

function hoard(w: Writer, seed: number, n: number): void {
  for (let i = 0; i < n; i++) {
    const a = i * 2.4 + seed;
    const q = 0.3 + hash(i + seed) * 1.5;
    w.at(Math.cos(a) * q, 0.12, Math.sin(a) * q, a * 3, () => {
      w.cyl(0.07, 0.07, 1.1 + hash(i) * 0.9, 'plaster', BONE, 0, 0, 0, 6, { rz: HALF - 0.1 });
      for (const e of [0.05, -1.2]) w.ball(0.12, 'plaster', BONE, e, 0.05, 0, {}, 1);
    });
  }
  for (let i = 0; i < Math.ceil(n / 7); i++) skull(w, 0.34, Math.cos(i * 2.2 + seed) * 0.9, 0.1, Math.sin(i * 2.2 + seed) * 0.9, i * 2 + seed, i % 2 === 0);
}

const PROPS: Record<string, Draw> = {
  ...SEA_PALACE_PROPS,
  // ---------------------------------------------------------------- gates and furniture of the cities
  gate(w, m, look) {
    const W = m.r * 2;
    if (m.look === 'orc') {
      for (const y of [m.h - 0.6, m.h + 1.2]) w.cyl(0.4, 0.4, W + 7, 'wood', look.wood, -(W + 7) / 2, y, 0, 8, { rz: -HALF });
      for (let i = -3; i <= 3; i++) w.cone(0.3, 1.5, 'wood', 0xb08a5a, i * 1.7, m.h + 1.4, 0, 6);
      skull(w, 1, 0, m.h - 1.6, 0.6, 0, true);
      w.surface(4, 4, (u, v) => [(u - 0.5) * 3 - 4, m.h - 0.7 - v * 3.4, 0.5 + Math.sin(u * 6) * 0.1], 'cloth', look.cloth).surface(4, 4, (u, v) => [(u - 0.5) * 3 + 4, m.h - 0.7 - v * 3.4, 0.5 + Math.sin(u * 6) * 0.1], 'cloth', look.cloth);
      return;
    }
    // a gatehouse over the passage: it starts above head height, so nothing blocks the way
    const th = (m.s ?? 4) + 1.4;
    const top = m.h + 4.5;
    const s = doorway({ w: W - 1.6, h: m.h * 0.82, W: W + 1.4, H: top, pointed: look.pointed });
    w.shape(s, th, look.wallSlot, look.wall);
    for (const q of [-1, 1]) w.at(0, 0, (q * th) / 2, 0, () => w.shape(archFrame(W - 1.6, m.h * 0.82, 0.8, look.pointed), 0.7, look.wallSlot, look.trim));
    w.box(W + 2.2, 0.7, th + 0.8, look.wallSlot, look.trim, 0, top - 0.3, 0);
    for (let i = 0; i < 6; i++) for (const q of [-1, 1]) w.box(1.1, 1.1, 0.5, look.wallSlot, look.wall, -W / 2 + ((i + 0.5) * W) / 6, top + 0.4, (q * th) / 2);
    w.on('detail', () => {
      // raised portcullis
      for (let i = 0; i < 8; i++) w.cyl(0.09, 0.09, 2.2, 'metal', IRON, -W / 2 + 1.4 + (i * (W - 2.8)) / 7, m.h * 0.82 - 2.4 - Math.abs(i - 3.5) * 0.3, 0, 5);
      for (const q of [-1, 1]) {
        w.surface(4, 6, (u, v) => [(u - 0.5) * 2.4, top - 0.6 - v * 4.2 - (v > 0.99 ? Math.abs(u - 0.5) * -1.4 : 0), q * (th / 2 + 0.5)], 'cloth', look.cloth);
        for (const x of [-W / 2 + 0.2, W / 2 - 0.2]) w.at(x, 0, (q * th) / 2, q > 0 ? 0 : Math.PI, () => torch(w, 0, 3.4, 0.5, look.glow));
      }
      w.ball(1, 'metal', m.look === 'ashkar' ? 0x8a2a20 : GOLD, 0, m.h + 1.8, th / 2 + 0.1, { sz: 0.35 }, 2);
    });
  },
  banner(w, m, look) {
    w.cyl(0.09, 0.14, m.h, 'wood', look.wood, 0, 0, 0, 7).ball(0.24, 'metal', GOLD, 0, m.h, 0, {}, 1);
    w.surface(4, 8, (u, v) => [0.1 + u * 1.8, m.h - 0.3 - v * m.h * 0.42 - (v > 0.99 ? (0.5 - Math.abs(u - 0.5)) * 1.2 : 0), Math.sin(u * 5 + v * 3) * 0.16], 'cloth', look.cloth);
  },
  lion: (w, m, look) => lion(w, m.h * 1.02, look.trim, look.roof, false),
  sphinx: (w, m) => lion(w, m.h * 1.42, 0xd89a64, 0xecc088, true),
  throne(w, m, look) {
    const s: Slot = 'stone';
    w.box(5.4, 0.4, 4.6, s, look.trim, 0, 0, 0.6).box(4.4, 0.4, 3.8, s, look.floor, 0, 0.4, 0.3);
    w.box(2.4, 0.9, 1.9, s, look.wall, 0, 0.8, 0).box(1.9, 0.16, 1.6, 'cloth', look.cloth, 0, 1.7, 0.1);
    w.slab([[-1.3, 0], [-1.3, m.h * 0.62], [0, m.h], [1.3, m.h * 0.62], [1.3, 0]], 0.5, s, look.wall, 0, 0.8, -1);
    for (const q of [-1, 1]) w.box(0.5, 1.7, 2, s, look.trim, q * 1.35, 0.8, 0).ball(0.34, 'metal', GOLD, q * 1.35, 2.6, 0.9, {}, 1).cone(0.36, m.h * 0.5, look.pointed ? 'roof' : 'metal', look.pointed ? look.roof : GOLD, q * 1.35, 0.8 + m.h * 0.58, -1, 6);
    w.cyl(0.44, 0.44, 0.2, 'glow', look.glow, 0, 0.8 + m.h * 0.66, -0.68, 14, { rx: HALF });
  },
  fountain(w, m, look) {
    const r = m.r;
    w.lathe([[r + 0.3, -0.5], [r + 0.3, 0.3], [r, 0.5], [r + 0.15, m.h - 0.2], [r + 0.15, m.h], [r - 0.5, m.h], [r - 0.6, 0.3], [0.01, 0.3]], 'stone', look.trim, 0, 0, 0, 32);
    w.cyl(r - 0.5, r - 0.5, 0.05, 'water', 0x3a8aa4, 0, m.h - 0.4, 0, 32);
    w.lathe([[r * 0.2, 0], [r * 0.12, 1.4], [r * 0.12, 2.2], [r * 0.46, 2.9], [r * 0.48, 3.2], [r * 0.4, 3.1], [0.01, 2.9]], 'stone', look.wall, 0, 0.3, 0, 20).cyl(r * 0.42, r * 0.42, 0.05, 'water', 0x3a8aa4, 0, 3.4, 0, 20);
    w.lathe([[r * 0.07, 0], [r * 0.05, 1.2], [r * 0.2, 1.8], [r * 0.22, 2], [0.01, 1.8]], 'stone', look.trim, 0, 3.2, 0, 14);
    w.on('detail', () => {
      ring(8, r * 0.44, (x, z, _i, ry) => w.at(x, 3.35, z, ry, () => w.tube([[0, 0, 0], [0, -0.5, 0.5], [0, -2.3, 0.95]], [0.06, 0.13], 'ice', 0xbfe8f4, 6, 5)));
      ring(6, r * 0.2, (x, z, _i, ry) => w.at(x, 5.1, z, ry, () => w.tube([[0, 0, 0], [0, 0.3, 0.4], [0, -1.6, 0.9]], [0.05, 0.1], 'ice', 0xbfe8f4, 6, 5)));
    });
  },
  stall(w, m) {
    const seed = Math.abs(Math.round(m.s ?? 0));
    const c = [0xc2402e, 0xd99a2b, 0x2f7f8a, 0x5a8a3a, 0x8a4a8a][seed % 5];
    for (const x of [-1.5, 1.5]) for (const z of [-0.9, 0.9]) w.box(0.12, z > 0 ? 2.3 : 2.8, 0.12, 'wood', 0x6e4a2c, x, 0, z);
    w.surface(10, 4, (u, v) => [(u - 0.5) * 3.7, 2.9 - v * 0.8 - Math.sin(v * Math.PI) * 0.12, -1.15 + v * 2.7], 'cloth', 0xffffff, { tint: () => 1, dirt: 0 });
    for (let i = 0; i < 5; i++) w.surface(1, 4, (u, v) => [-1.85 + (i * 2 + u) * 0.41, 2.93 - v * 0.8 - Math.sin(v * Math.PI) * 0.12, -1.15 + v * 2.7], 'cloth', c);
    w.box(3.1, 0.95, 1, 'wood', 0x9a7044, 0, 0, 0.7).box(3.3, 0.1, 1.25, 'wood', 0xb58a58, 0, 0.95, 0.7);
    w.on('detail', () => {
      const goods = [0xd8602a, 0xe0b040, 0x8fb03a, 0xb03a4a, 0xd8c8a0];
      for (let i = 0; i < 4; i++) { const x = -1.2 + i * 0.8; w.box(0.66, 0.2, 0.8, 'wood', 0x7a5632, x, 1.05, 0.7); for (let j = 0; j < 7; j++) w.ball(0.13, 'plaster', goods[(seed + i) % 5], x + (hash(i * 9 + j) - 0.5) * 0.46, 1.32, 0.7 + (hash(i * 5 + j * 3) - 0.5) * 0.56, {}, 1); }
      barrel(w, -2, 0, -0.5, 0.8);
      crate(w, 0.7, 1.95, 0, -0.4, 0.3);
      w.cyl(0.12, 0.16, 0.34, 'glow', 0xffb850, 1.4, 2, 1.3, 6);
    });
  },
  arena(w, m, look) {
    w.cyl(m.r, m.r, 0.14, 'earth', 0xd8b880, 0, -0.06, 0, 32);
    ring(16, m.r + 1, (x, z, i, ry) => { if (i !== 14 && i !== 6) w.at(x, 4.5, z, ry, () => { w.cyl(0.1, 0.12, 3.4, 'wood', look.wood, 0, 0, 0, 6); w.tris([[0, 3.3, 0], [0, 1.9, 0], [1.6, 2.6, 0]], 'cloth', look.cloth); }); });
    w.on('detail', () => { ring(4, m.r * 0.6, (x, z) => { w.cyl(0.16, 0.2, 2.2, 'wood', look.wood, x, 0, z, 7).box(1.3, 0.14, 0.14, 'wood', look.wood, x, 1.5, z).ball(0.3, 'cloth', 0xc8a868, x, 2.1, z, {}, 1); }, 0.5); });
  },
  altar(w, m, look) {
    w.box(m.r * 2, 0.4, m.r * 1.3, 'stone', look.trim).box(m.r * 1.6, m.h - 0.6, m.r * 0.9, 'stone', look.wall, 0, 0.4, 0).box(m.r * 1.9, 0.25, m.r * 1.15, 'stone', look.trim, 0, m.h - 0.25, 0);
    w.box(m.r * 0.7, 0.03, m.r * 1.2, 'cloth', look.cloth, 0, m.h, 0).ball(0.34, 'glow', look.glow, 0, m.h + 0.4, 0, {}, 1);
    for (const q of [-1, 1]) w.cyl(0.1, 0.1, 0.5, 'plaster', 0xf0e8d0, q * m.r * 0.7, m.h, 0, 7).cone(0.07, 0.26, 'fire', 0xffd070, q * m.r * 0.7, m.h + 0.5, 0, 5);
    w.light(0, m.h + 1.2, 0.6, look.glow);
  },
  brazier(w, m, look) {
    w.cyl(m.r * 0.5, m.r * 0.8, 0.3, 'stone', look.trim, 0, 0, 0, 8);
    for (let i = 0; i < 3; i++) w.at(0, 0.2, 0, (i / 3) * TAU, () => w.tube([[0, 0, m.r * 0.6], [0, m.h * 0.4, m.r * 0.18], [0, m.h * 0.7, m.r * 0.6]], 0.08, 'metal', IRON, 6, 5));
    w.lathe([[m.r * 0.2, 0], [m.r * 0.72, m.h * 0.18], [m.r * 0.84, m.h * 0.34], [m.r * 0.7, m.h * 0.3], [0.01, m.h * 0.24]], 'metal', 0x6a5238, 0, m.h * 0.54, 0, 12);
    fire(w, 0, m.h * 0.8, 0, m.r * 0.9, look.glow);
    w.light(0, m.h + 1, 0, look.glow);
  },
  lava_ring(w, m, _look, ground) {
    // a moat of lava behind a crust bank, open at the causeway (+z)
    const N = 60;
    const arc = m.s ?? 0;
    for (let i = arc * 10; i < arc * 10 + 10; i++) {
      const a0 = (i / N) * TAU;
      const a1 = ((i + 1) / N) * TAU;
      const mid = (a0 + a1) / 2;
      if (Math.abs(Math.atan2(Math.sin(mid - HALF), Math.cos(mid - HALF))) < 0.13) continue;
      const p = (a: number, r: number, y: number): V3 => { const x = Math.cos(a) * r; const z = Math.sin(a) * r; return [x, ground(x, z) + y, z]; };
      w.tris([p(a0, m.h, 0.14), p(a1, m.r, 0.14), p(a0, m.r, 0.14), p(a0, m.h, 0.14), p(a1, m.h, 0.14), p(a1, m.r, 0.14)], 'fire', i % 2 ? 0xff5a14 : 0xff7a1e);
      for (const [r, k] of [[m.h, 1], [m.r, 1.25]]) {
        const q = p(mid, r, 0);
        w.rock(1.9 * k + hash(i + r) * 1.2, 1.5 + hash(i * 3 + r) * 1.4, 'rock', 0x2e262a, q[0], q[1] - 0.5, q[2], i + r, { detail: 1 });
      }
      if (hash(i * 7) < 0.6) { const q = p(mid + 0.03, m.h + (m.r - m.h) * (0.25 + hash(i) * 0.5), 0); w.rock(1 + hash(i) * 1.3, 0.5, 'rock', 0x3a2c2c, q[0], q[1] + 0.02, q[2], i, { detail: 1 }); }
      if (i % 12 === 5) { const q = p(mid, (m.h + m.r) / 2, 1.6); w.light(q[0], q[1], q[2], 0xff5a1e); }
    }
    if (arc === 0) w.box(13, 0.5, m.r - m.h + 8, 'stone', 0x4a3e48, 0, -0.42, (m.r + m.h) / 2);
  },
  spike(w, m) {
    w.rock(1.3 + m.h * 0.08, m.h, 'rock', 0x3c3238, 0, -0.6, 0, (m.s ?? 0) + 200, { taper: 0.86, rough: 0.3 });
    if ((m.s ?? 0) % 3 === 0) w.on('detail', () => w.box(0.16, m.h * 0.5, 0.1, 'glow', 0xff4a14, 0.1, 0.8, 1.1, 0, { rx: -0.1 }));
  },
  bonfire(w, m) {
    ring(11, m.r * 0.82, (x, z, i) => w.rock(m.r * 0.22, 0.7, 'rock', 0x7a7268, x, -0.1, z, i, { detail: 1 }));
    w.cyl(m.r * 0.7, m.r * 0.7, 0.1, 'earth', 0x2a2422, 0, 0, 0, 14);
    ring(6, m.r * 0.42, (x, z, _i, ry) => w.at(x, 0.05, z, ry, () => w.cyl(0.16, 0.2, m.h * 1.1, 'wood', 0x4a3222, 0, 0, 0, 7, { rx: -0.62 })));
    fire(w, 0, 0.2, 0, m.h * 0.86);
    w.light(0, m.h + 1.2, 0, 0xff9a3c);
  },
  totem(w, m, look) {
    const n = Math.max(2, Math.round(m.h / 3));
    const s = m.h / n;
    const cs = m.look === 'lucbao' ? [0x8a6844, 0x5c8a3a, 0xc79a3a, 0x3f7f8a] : [0x7a5030, 0xa02a1a, 0x5a4a3a, 0xb58a4a];
    for (let i = 0; i < n; i++) {
      const r = m.r * (0.94 - i * 0.06);
      w.at(0, i * s, 0, 0, () => {
        w.cyl(r, r * 0.92, s * 0.94, 'wood', cs[i % 4], 0, i ? 0 : -0.6, 0, 10).cyl(r * 1.12, r * 1.12, s * 0.1, 'wood', 0x4a3222, 0, s * 0.9, 0, 10);
        for (const q of [-1, 1]) w.ball(r * 0.2, 'glow', look.glow, q * r * 0.42, s * 0.62, r * 0.84, {}, 1).box(r * 0.5, r * 0.16, 0.25, 'wood', 0x2a1c14, q * r * 0.42, s * 0.75, r * 0.86, 0, { rz: q * 0.35 }).cone(r * 0.12, r * 0.45, 'plaster', BONE, q * r * 0.34, s * 0.26, r * 0.92, 5, { rx: Math.PI });
        w.box(r * 0.3, s * 0.24, r * 0.5, 'wood', 0x5a3a24, 0, s * 0.4, r * 0.9).box(r * 1.1, s * 0.09, 0.2, 'wood', 0x2a1c14, 0, s * 0.22, r * 0.9);
      });
    }
    for (const q of [-1, 1]) w.at(0, m.h * 0.8, 0, 0, () => w.slab([[0, 0], [m.r * 2.4, m.r * 1.2], [m.r * 2.6, m.r * 0.6], [m.r * 1.4, -m.r * 0.6], [0, -m.r * 0.6]], 0.2, 'wood', cs[1], 0, 0, 0, { ry: q > 0 ? 0 : Math.PI, dirt: 0 }));
  },
  tent: (w, m, look) => tentHide(w, m, look, m.r, m.h),
  yurt(w, m) {
    const c = [0xd8d2c4, 0xc4bcb0, 0xb8c4cc][(m.s ?? 0) % 3];
    w.lathe([[m.r, -0.3], [m.r * 1.03, m.h * 0.36], [m.r * 0.66, m.h * 0.74], [m.r * 0.2, m.h * 0.94], [m.r * 0.2, m.h]], 'cloth', c, 0, 0, 0, 20, { dirt: 0.3 });
    w.on('detail', () => {
      for (const y of [0.4, m.h * 0.34]) w.torus(m.r * 1.03, 0.1, 'wood', 0x7a5a3a, 0, y, 0, { rx: HALF });
      ring(10, m.r * 1.04, (x, z, _i, ry) => w.at(x, m.h * 0.36, z, ry, () => w.tube([[0, 0, 0], [0, m.h * 0.38, -m.r * 0.36], [0, m.h * 0.58, -m.r * 0.82]], 0.05, 'wood', 0x9a7a52, 5, 4)));
      w.box(1.9, 2.5, 0.4, 'wood', 0x5a4030, 0, 0, m.r * 0.98).box(1.4, 2.2, 0.5, 'cloth', 0x3f6f96, 0, 0, m.r * 0.98);
      ring(8, m.r * 0.9, (x, z) => w.ball(0.7, 'plaster', 0xf0f6fa, x, m.h * 0.42, z, { sy: 0.4 }, 1));
      w.cyl(0.14, 0.18, 0.36, 'glow', 0xffb050, 1.3, 2.2, m.r * 1.06, 6);
    });
  },
  pit(w, m) { w.cyl(m.r, m.r, 0.14, 'earth', 0xb08a5e, 0, -0.06, 0, 28); w.on('detail', () => { for (let i = 0; i < 5; i++) w.ball(0.5 + hash(i), 'earth', 0x7a3a28, Math.cos(i * 2.4) * m.r * 0.5, 0.06, Math.sin(i * 2.4) * m.r * 0.5, { sy: 0.06 }, 1); }); },
  forge(w, m, look) {
    w.box(3.2, 1.2, 2, 'stone', 0x6a625c, 0, 0, -0.4).box(2.2, 0.3, 1.2, 'fire', 0xff6a1c, 0, 1.02, -0.3).box(1.6, 5, 1.2, 'stone', 0x7a7068, 0, 1.2, -1.2);
    for (const x of [-2, 2]) for (const z of [-1.6, 1.8]) w.box(0.24, 3.2, 0.24, 'wood', look.wood, x, 0, z);
    w.at(0, 3.1, 0.1, HALF, () => gableRoof(w, 4, 5, 1.3, look, 0.3, 0.2, 'wood', 'wood'));
    w.at(1.2, 0, 1.4, 0, () => PROPS.anvil(w, m, look, () => 0));
    w.light(0, 2, 0.6, 0xff7a2c);
  },
  greatforge(w, m) {
    const s = doorway({ w: 3, h: 3.2, W: 7, H: m.h });
    w.shape(s, 3, 'stone', 0x77726c).box(7.4, 0.6, 3.4, 'stone', 0xb98d46, 0, m.h, 0).box(3, 6, 2.6, 'stone', 0x6a6460, 0, m.h + 0.5, -0.2);
    w.at(0, 0, 1.5, 0, () => w.shape(archFrame(3, 3.2, 0.5), 0.5, 'metal', 0xb98d46));
    w.box(3, 1.1, 2.6, 'fire', 0xff5a14, 0, 0, -0.1).light(0, 2.6, 2.4, 0xff7a2c);
    fire(w, 0, 1, 0, 1.5);
    for (const q of [-1, 1]) w.cyl(0.9, 0.9, 0.3, 'metal', 0x9a7a3c, q * 2.6, m.h * 0.7, 1.55, 16, { rx: HALF }).box(0.2, 1.5, 0.12, 'metal', IRON, q * 2.6, m.h * 0.7 - 0.75, 1.9);
  },
  // ---------------------------------------------------------------- cathedral of Lumen
  /** `s` = 1: kneeling in prayer. */
  angel(w, m) {
    w.box(m.r * 2, 1, m.r * 2, 'stone', 0xe6d6ae, 0, -0.1, 0);
    w.at(0, 0.9, 0, 0, () => figure(w, m.h * (m.s ? 1.15 : 1), { c: 0xf7f3ea, t: GOLD, slot: 'plaster', robe: !m.s, kneel: !!m.s, wings: true, weapon: 'sword' }));
  },
  god(w, m) {
    const i = m.s ?? 0;
    const c = [0xff6a28, 0x4ab8ff, 0xc8a050, 0xc890ff, 0x8af0c0][i];
    w.cyl(m.r * 0.95, m.r * 1.1, 1.1, 'stone', 0xe6d6ae, 0, -0.1, 0, 8);
    w.torus(m.r * 0.98, 0.09, 'glow', c, 0, 0.86, 0, { rx: HALF });
    const o: FigureOptions[] = [
      { c: 0xf2ece0, t: GOLD, crown: true, weapon: 'sword', eyes: c, cape: 0xa83a20 },
      { c: 0xf2ece0, t: 0xbfd4e4, robe: true, weapon: 'staff', eyes: c },
      { c: 0xf2ece0, t: 0xc8a468, bulk: 1.15, beard: 0xe0d4ba, weapon: 'hammer', eyes: c },
      { c: 0xf2ece0, t: GOLD, crown: true, weapon: 'axe', eyes: c, cape: 0x5a3a90 },
      { c: 0xf2ece0, t: 0xcfe8dc, robe: true, weapon: 'harp', eyes: c, cape: 0x3a9a78 },
    ];
    w.at(0, 1, 0, 0, () => figure(w, m.h, { slot: 'plaster', ...o[i] }));
    // window in the god's colour on the wall behind
    w.at(0, 2.6, -1.52, 0, () => { w.shape(archFrame(1.5, 8.4, 0.26), 0.3, 'stone', 0xe6d6ae); w.box(1.5, 7.7, 0.2, 'glow', c).cyl(0.75, 0.75, 0.2, 'glow', c, 0, 7.65, -0.1, 16, { rx: HALF }); for (let k = 1; k < 5; k++) w.box(1.5, 0.1, 0.26, 'metal', IRON, 0, k * 1.6, 0); w.box(0.1, 8.2, 0.26, 'metal', IRON); });
    w.light(0, 3, 1.4, c);
  },
  /** Everything above the nave walls: gilded gables, drum, white ribbed dome and the angel on its lantern. r = half width, h = half length. */
  basilica(w, m, look) {
    const [W, D] = [m.r * 2, m.h * 2];
    const WHITE = 0xf8f4ea;
    w.box(W - 0.02, 0.5, D - 0.02, 'stone', look.floor).box(W + 1.2, 0.8, D + 1.2, 'stone', look.trim, 0, 0.4, 0);
    w.at(0, 1.1, 0, 0, () => gableRoof(w, W, D, 6.4, { ...look, roof: 0x7f9cba, wood: GOLD }, 0.5, 0.3, 'stone', 'roof'));
    for (const s of [-1, 1]) w.at(0, 3.6, (s * D) / 2, s > 0 ? 0 : Math.PI, () => {
      w.cyl(1.5, 1.5, 0.3, 'glow', look.glow, 0, 0, 0, 24, { rx: HALF }).torus(1.6, 0.2, 'metal', GOLD, 0, 0, 0.25);
      for (let i = 0; i < 5; i++) w.box(0.12, 1.5, 0.16, 'metal', GOLD, 0, 0, 0.3, 0, { rz: (i / 5) * TAU });
      w.lathe([[0.3, 0], [0.5, 0.5], [0.14, 1], [0.02, 2.4]], 'metal', GOLD, 0, 4.2, 0.4, 8);
    });
    // statues and pinnacles along the eaves
    for (const s of [-1, 1]) for (let i = 0; i < 6; i++) w.lathe([[0.42, 0], [0.42, 1.4], [0.6, 1.6], [0.3, 2], [0.04, 4]], 'stone', WHITE, (s * W) / 2, 1.1, -D / 2 + 0.6 + (i * (D - 1.2)) / 5, 8);
    const R = 7.6;
    w.lathe([[R + 0.7, 0], [R + 0.7, 3], [R, 3.4], [R, 10], [R + 0.7, 10.4], [R + 0.7, 11.2], [R - 0.3, 11.2]], 'stone', look.wall, 0, 0.6, 0, 40, { dirt: 0 });
    w.torus(R + 0.72, 0.16, 'metal', GOLD, 0, 11.5, 0, { rx: HALF, seg: 48 });
    ring(16, R, (x, z, _i, ry) => w.at(x, 4.6, z, ry, () => { w.box(1.2, 3.8, 0.24, 'glow', look.glow); w.shape(archFrame(1.2, 4.2, 0.24), 0.5, 'stone', look.trim); }));
    ring(16, R + 0.35, (x, z) => w.cyl(0.26, 0.3, 6.6, 'stone', WHITE, x, 4.2, z, 8), Math.PI / 16);
    const dome: Array<[number, number]> = Array.from({ length: 11 }, (_, i) => { const a = (i / 10) * 1.36; return [Math.cos(a) * R, Math.sin(a) * R * 1.12]; });
    w.at(0, 11.7, 0, 0, () => {
      w.lathe(dome, 'plaster', WHITE, 0, 0, 0, 40, { dirt: 0 });
      ring(16, 1, (x, z) => w.tube(dome.map(([r, y]): V3 => [x * (r + 0.06), y, z * (r + 0.06)]), [0.2, 0.12], 'metal', GOLD, 12, 5));
      const y = dome[10][1];
      w.lathe([[2, -0.3], [2.1, 0.3], [1.5, 0.5], [1.5, 3], [1.9, 3.3], [1.9, 3.6], [1.2, 4.3], [0.8, 4.8], [0.01, 4.9]], 'stone', WHITE, 0, y, 0, 20, { dirt: 0 });
      ring(8, 1.5, (x, z, _i, ry) => w.box(0.55, 1.9, 0.14, 'glow', look.glow, x, y + 0.8, z, ry));
      w.torus(1.92, 0.12, 'metal', GOLD, 0, y + 3.5, 0, { rx: HALF });
      w.at(0, y + 4.8, 0, 0, () => figure(w, 8.5, { c: WHITE, t: GOLD, slot: 'plaster', robe: true, wings: true, weapon: 'sword' }));
      w.at(0, y + 14.4, 0, 0, () => w.torus(0.8, 0.1, 'glow', 0xffe6a0, 0, 0, 0, { rx: HALF })).light(0, y + 9, 2, 0xffe6b0);
    });
    for (const x of [-1, 1]) for (const z of [-1, 1]) w.at(x * 7.6, 0.8, z * 10.8, 0, () => {
      w.lathe([[1.7, 0], [1.6, 5.4], [1.95, 5.8], [1.95, 6.2], [1.4, 6.2]], 'stone', look.wall, 0, 0, 0, 14, { dirt: 0 });
      ring(6, 1.6, (a, b, _i, ry) => w.box(0.6, 2.6, 0.16, 'glow', look.glow, a, 2.2, b, ry));
      w.at(0, 6.1, 0, 0, () => onion(w, 1.55, look, look.roof, 16));
    });
  },
  /** Pediment on the columns in front of the door. */
  portico(w, m, look) {
    w.box(m.r * 2, 0.9, 3.4, 'stone', look.trim, 0, 0, 0);
    w.slab([[-m.r - 0.3, 0], [m.r + 0.3, 0], [0, m.h]], 3.2, 'stone', look.wall, 0, 0.9, 0, { dirt: 0 });
    for (const s of [-1, 1]) w.tube([[s * (m.r + 0.4), 0.95, 1.7], [0, m.h + 1, 1.7]], 0.16, 'metal', GOLD, 2, 6);
    w.ball(0.6, 'metal', GOLD, 0, 1.9, 1.6, { sz: 0.4 }, 2);
    ring(12, 1, (x, y) => w.tube([[x * 0.75, 1.95 + y * 0.75, 1.66], [x * 1.25, 1.95 + y * 1.25, 1.66]], [0.09, 0.02], 'metal', GOLD, 2, 5));
  },
  /** Thin gilded arch with a sun over the entrance of the garden. */
  sun_arch(w, m) {
    const pts = Array.from({ length: 13 }, (_, i): V3 => { const a = Math.PI * (1 - i / 12); return [Math.cos(a) * (m.r - 0.6), m.h + Math.sin(a) * 2.4, 0]; });
    w.tube(pts, 0.24, 'stone', 0xf5f0e4, 24, 8).tube(pts.map(([x, y]): V3 => [x * 0.9, y - 0.5, 0]), 0.1, 'metal', GOLD, 24, 6);
    w.torus(0.9, 0.12, 'metal', GOLD, 0, m.h + 3.6, 0).ball(0.5, 'glow', 0xffe6a0, 0, m.h + 3.6, 0, {}, 2);
    ring(12, 1, (x, y) => w.cone(0.14, 0.9, 'metal', GOLD, x * 0.95, m.h + 3.6 + y * 0.95, 0, 4, { rz: Math.atan2(-x, y) }));
    w.light(0, m.h + 2.6, 0.8, 0xffe0a0);
  },
  lumen_court(w, _m, look) {
    const y = 0.06;
    const o: V3[] = [[-27, y, 28], [27, y, 28], [31, y, 18], [31, y, -14], [24, y, -31], [-24, y, -31], [-31, y, -14], [-31, y, 18]];
    for (let i = 1; i < o.length - 1; i++) w.tris([o[0], o[i], o[i + 1]], 'stone', look.floor);
    for (const x of [-4.4, 4.4]) w.box(0.4, 0.02, 15, 'metal', GOLD, x, y, 20.5, 0, { dirt: 0 });
  },
  /** Reflecting pool: r, h = half sizes. */
  long_pool(w, m, look) {
    const [a, b] = [m.r, m.h];
    for (const s of [-1, 1]) w.box(a * 2, 0.8, 0.5, 'stone', look.trim, 0, 0, s * (b - 0.25)).box(0.5, 0.8, b * 2 - 1, 'stone', look.trim, s * (a - 0.25), 0, 0);
    w.box(a * 2 - 1, 0.5, b * 2 - 1, 'water', 0x4aa8c4, 0, 0.05, 0);
    w.lathe([[0.7, 0], [0.4, 0.5], [0.3, 1.5], [1.1, 1.9], [1.15, 2.05], [0.01, 1.9]], 'stone', look.wall, 0, 0.3, 0, 16);
    w.on('detail', () => ring(6, 1, (x, z, _i, ry) => w.at(x, 2.3, z, ry, () => w.tube([[0, 0, 0], [0, 0.1, 0.5], [0, -1.7, 1.1]], [0.03, 0.06], 'ice', 0xcfeef8, 6, 5))));
  },
  pew(w, m, look) {
    w.box(m.r * 2, 0.1, 0.5, 'wood', look.wood, 0, 0.5, 0.05).box(m.r * 2, 0.95, 0.1, 'wood', look.wood, 0, 0.1, 0.34);
    for (const s of [-1, 1]) w.box(0.12, 1.05, 0.7, 'wood', look.wood, s * (m.r - 0.06), 0, 0.05);
  },
  bookcase(w, m, look) {
    const W = 1.9;
    w.box(W, m.h, 0.6, 'wood', look.wood).box(W + 0.2, 0.16, 0.75, 'metal', GOLD, 0, m.h, 0);
    w.on('detail', () => {
      for (let j = 0; j < 5; j++) for (let i = 0; i < 9; i++) {
        const k = hash(i * 3.7 + j * 11 + m.z);
        w.box(0.15, 0.36 + k * 0.16, 0.16, 'cloth', [0x8a2a2a, 0x2a4a7a, 0x3a6a3a, 0x8a6a2a, 0x5a3a6a][Math.floor(k * 5)], -W / 2 + 0.2 + i * 0.19, 0.25 + j * 0.66, 0.28);
      }
    });
  },
  /** Paved court inside the curtain wall of the palace of Valdor. */
  palace_court(w, _m, look) {
    const y = 0.06;
    w.tris([[-6.4, y, 28], [6.4, y, 28], [27, y, 5], [-6.4, y, 28], [27, y, 5], [-27, y, 5]], 'stone', look.floor);
    w.tris([[-27, y, 5], [27, y, 5], [34, y, -32], [-27, y, 5], [34, y, -32], [-34, y, -32]], 'stone', look.floor);
  },
  /** Long banner hanging on a wall, facing +z; its rod is at the top. */
  drape(w, m, look) {
    const W = m.r * 2;
    w.cyl(0.07, 0.07, W + 0.5, 'metal', GOLD, -W / 2 - 0.25, m.h, 0.12, 7, { rz: -HALF });
    w.surface(6, 8, (u, v) => [(u - 0.5) * W, m.h - v * m.h * 0.86 - (v > 0.99 ? (0.5 - Math.abs(u - 0.5)) * m.h * 0.26 : 0), 0.14 + Math.sin(u * 9) * 0.05], 'cloth', look.cloth);
    // a crown for a crest
    w.at(0, m.h * 0.56, 0.24, 0, () => w.slab([[-0.5, 0], [0.5, 0], [0.62, 0.8], [0.26, 0.42], [0, 0.95], [-0.26, 0.42], [-0.62, 0.8]], 0.06, 'metal', GOLD, 0, 0, 0, { dirt: 0 }));
  },
  topiary(w, m) {
    w.cyl(0.14, 0.2, 1, 'wood', 0x5e4630, 0, -0.2, 0, 6);
    for (let i = 0; i < 4; i++) w.crown(1.05 - i * 0.22, i % 2 ? 0x4a7a38 : 0x3f6e34, 0, 1.2 + (i * (m.h - 1.6)) / 3.4, 0, 34 - i * 6, m.x + i, { flat: 1.1, size: 1 - i * 0.14 });
  },
  anvil(w) { w.cyl(0.4, 0.5, 0.5, 'wood', 0x6e4a2c, 0, 0, 0, 10).box(0.5, 0.3, 0.4, 'metal', IRON, 0, 0.5, 0).box(1.1, 0.26, 0.5, 'metal', 0x6a6a70, 0, 0.8, 0).cone(0.2, 0.6, 'metal', 0x6a6a70, 0.52, 0.93, 0, 8, { rz: -HALF }); },
  drum(w, m) { w.lathe([[m.r * 0.8, 0], [m.r, m.h * 0.5], [m.r * 0.86, m.h]], 'wood', 0x8a3a24, 0, 0, 0, 16).cyl(m.r * 0.86, m.r * 0.86, 0.08, 'plaster', 0xd8c6a0, 0, m.h, 0, 16); ring(10, m.r * 0.92, (x, z) => w.cone(0.07, 0.26, 'plaster', BONE, x, m.h - 0.3, z, 4)); },
  rack(w) { for (const x of [-1, 1]) w.box(0.14, 1.8, 0.14, 'wood', 0x654628, x, 0, 0); for (const y of [0.5, 1.4]) w.box(2.2, 0.1, 0.12, 'wood', 0x654628, 0, y, 0); for (let i = 0; i < 5; i++) { const x = -0.8 + i * 0.4; w.cyl(0.04, 0.04, 2.2, 'wood', 0x7a5a38, x, 0, 0.2, 5, { rx: -0.14 }); if (i % 2) w.cone(0.12, 0.5, 'metal', 0xaab0ba, x, 2.1, -0.1, 4); else w.slab([[0, 0.3], [0.5, 0.5], [0.5, -0.3], [0, -0.1]], 0.06, 'metal', 0xaab0ba, x, 1.7, -0.06, { dirt: 0 }); } },
  watchtower(w, m, look) {
    for (const x of [-1, 1]) for (const z of [-1, 1]) w.tube([[x * 2.2, -0.5, z * 2.2], [x * 1.8, m.h * 0.5, z * 1.8], [x * 1.5, m.h - 2.5, z * 1.5]], [0.26, 0.2], 'wood', look.wood, 4, 6);
    for (const y of [m.h * 0.25, m.h * 0.5]) for (let i = 0; i < 4; i++) w.at(0, y, 0, i * HALF, () => w.tube([[-1.9, -1, 1.95], [1.8, 1.4, 1.8]], 0.12, 'wood', look.trim, 2, 5));
    w.box(4.4, 0.3, 4.4, 'wood', look.floor, 0, m.h - 2.6, 0);
    for (let i = 0; i < 4; i++) w.at(0, m.h - 2.3, 0, i * HALF, () => w.box(4.4, 1.1, 0.14, 'wood', look.wood, 0, 0, 2.15));
    for (const x of [-1, 1]) for (const z of [-1, 1]) w.box(0.18, 2.8, 0.18, 'wood', look.wood, x * 2, m.h - 2.4, z * 2);
    w.cone(3.7, 2.4, 'cloth', look.roof, 0, m.h + 0.3, 0, 4, { ry: Math.PI / 4 }).cyl(0.16, 0.2, 0.4, 'glow', look.glow, 0, m.h - 0.4, 0, 6).light(0, m.h - 0.6, 0);
  },
  // ---------------------------------------------------------------- harbour
  crane(w, m) {
    w.cyl(m.r, m.r * 1.1, 0.6, 'stone', 0x8e8474, 0, 0, 0, 12).box(0.6, m.h, 0.6, 'wood', 0x6e4a2c, 0, 0.4, 0);
    w.tube([[0, m.h * 0.86, 0], [4, m.h * 1.06, 0], [8.4, m.h * 1.2, 0]], [0.28, 0.18], 'wood', 0x7a5632, 4, 6).tube([[0, m.h * 0.3, 0], [2, m.h * 0.66, 0], [4.2, m.h * 1.04, 0]], 0.18, 'wood', 0x7a5632, 4, 6);
    w.cyl(0.03, 0.03, m.h * 0.84, 'wood', 0xb59a68, 8.2, m.h * 0.36, 0, 4).cyl(1, 1, 0.5, 'wood', 0x8a6238, 0, m.h * 0.2, 0.55, 14, { rx: HALF });
    crate(w, 1.4, 8.2, m.h * 0.22, 0, 0.4);
  },
  cargo(w, m) {
    const s = m.s ?? 0;
    const k = m.r / 2;
    crate(w, 1.5 * k, -0.7 * k, 0, 0.2, 0.2);
    crate(w, 1.3 * k, 0.9 * k, 0, -0.4 * k, -0.3 + hash(s));
    crate(w, 1.1 * k, -0.3 * k, 1.45 * k, 0, 0.7);
    barrel(w, 0.6 * k, 0, 1.1 * k, k);
    barrel(w, 1.5 * k, 0, 0.8 * k, k * 0.9);
    w.ball(0.55 * k, 'cloth', 0xc8b48a, -1.4 * k, 0.4 * k, 1.1 * k, { sy: 0.7 }, 2).ball(0.5 * k, 'cloth', 0xb8a47a, -0.6 * k, 0.36 * k, 1.5 * k, { sy: 0.7 }, 2);
  },
  ship(w, m) { w.at(0, 0, 0, 0, () => ship(w, (m.s ?? 1) > 1 ? 0xe8d8b0 : 0xf0ece0, false), m.s ?? 1); },
  boat(w) {
    for (const q of [-1, 1]) w.surface(10, 3, (u, v) => { const t = q > 0 ? 1 - u : u; const h = 0.95 * Math.sin(Math.min(1, t * 1.6) * HALF) * (t > 0.6 ? 1 - ((t - 0.6) / 0.4) ** 2 : 1); return [q * h * (0.3 + 0.7 * v), -0.35 + v * (0.95 + 0.3 * t ** 3), (t - 0.5) * 5]; }, 'wood', 0x8a5e36);
    w.surface(1, 8, (u, v) => { const t = 1 - v; const h = 0.86 * Math.sin(Math.min(1, t * 1.6) * HALF) * (t > 0.6 ? 1 - ((t - 0.6) / 0.4) ** 2 : 1); return [(u - 0.5) * 2 * h, 0.08, (t - 0.5) * 4.9]; }, 'wood', 0xa8804e);
    w.box(1.5, 0.1, 0.4, 'wood', 0x6e4a2c, 0, 0.36, -0.6).box(1.3, 0.1, 0.4, 'wood', 0x6e4a2c, 0, 0.36, 0.7).cyl(0.05, 0.05, 3.4, 'wood', 0xb58a58, 0.6, 0.5, -1.4, 5, { rx: HALF - 0.1 });
  },
  wreck(w, m) { w.at(0, 1.2, 0, 0, () => ship(w, 0x9a9284, true), m.s ?? 1, 0.16, 0.42); },
  // ---------------------------------------------------------------- north
  ymir(w, m) {
    w.at(0, 0, 0, 0, () => {
      w.rock(m.r * 1.5, m.h * 0.2, 'rock', 0xcfe0ea, 0, -1, 0, 5, { rough: 0.35 });
      w.at(0, m.h * 0.08, 0, 0, () => figure(w, m.h * 0.94, { c: 0xb4dcf0, t: 0xe2f4fc, slot: 'ice', beard: 0xf0faff, bulk: 1.45, weapon: 'axe', eyes: 0x8fe8ff, crown: false, horns: true }));
      for (let i = 0; i < 9; i++) { const a = (i / 9) * TAU; w.at(Math.cos(a) * m.r * 1.1, 0, Math.sin(a) * m.r * 1.1, 0, () => crystal(w, 1.8, 4 + hash(i) * 6, 0xa8dcf4, i + 3)); }
      w.light(0, 9, m.r * 1.3, 0x8fe4ff);
    });
  },
  ribs(w, m) {
    for (let i = 0; i < 4; i++) w.at(0, 0, -i * 2.3, 0, () => { const h = m.h * (1 - i * 0.07); for (const q of [-1, 1]) w.tube([[q * h * 0.52, -0.8, 0], [q * h * 0.66, h * 0.42, 0], [q * h * 0.42, h * 0.86, 0.2], [q * 0.3, h, 0.4]], [0.5, 0.2], 'plaster', BONE, 12, 7); });
    w.tube([[0, m.h, 1.2], [0, m.h * 0.98, -3.5], [0, m.h * 0.8, -8]], [0.42, 0.24], 'plaster', BONE, 8, 7);
    skull(w, m.h * 0.13, 0, m.h * 0.95, 1.4, 0, true);
  },
  // ---------------------------------------------------------------- elves and beastfolk
  hut(w, m, look) {
    const k = m.s ?? 1;
    w.at(0, 0, 0, 0, () => {
      const r = 2.3;
      const elf = m.look === 'sylvaris';
      w.lathe([[r, 0], [r * 1.05, 0.2], [r * 0.98, 2.7]], elf ? 'plaster' : 'wood', look.wall, 0, 0, 0, 14).lathe(elf ? [[r * 1.45, 0], [r * 1.36, 0.16], [r * 0.7, 1.7], [r * 0.3, 3], [0.03, 5]] : [[r * 1.42, -0.1], [r * 1.3, 0.3], [r * 0.7, 1.3], [0.05, 2.3]], elf ? 'roof' : 'wood', elf ? look.roof : 0x6f8a3c, 0, 2.6, 0, 14, { dirt: 0 });
      w.shape(archFrame(1.1, 2, 0.2, look.pointed), 0.4, 'wood', look.trim, 0, 0, r).box(1.1, 1.95, 0.25, 'wood', look.wood, 0, 0, r - 0.02);
      w.on('detail', () => {
        for (const a of [-1.2, 1.2, Math.PI]) w.at(Math.sin(a) * r, 1, Math.cos(a) * r, a, () => { w.box(0.75, 1, 0.24, 'glow', look.glow); w.shape(archFrame(0.75, 1.1, 0.14, look.pointed), 0.32, 'wood', look.trim); });
        ring(8, r * 1.01, (x, z) => w.box(0.16, 2.7, 0.16, 'wood', look.wood, x, 0, z), 0.2);
        w.crown(1.1, look.roofSlot === 'leaf' ? look.roof : 0x6fae5a, r * 0.8, 3.1, -r * 0.5, 22, k * 7 + m.x, { flat: 0.6 });
        w.ball(0.17, 'glow', look.glow, 1.15, 2.4, r + 0.35, {}, 1);
      });
    }, k > 1.2 ? 1.25 : k * 1.02);
  },
  moonwell(w, m) {
    w.lathe([[m.r, -0.8], [m.r, m.h - 0.2], [m.r + 0.25, m.h - 0.1], [m.r + 0.2, m.h], [m.r - 0.6, m.h], [m.r - 0.7, m.h - 0.5], [0.01, m.h - 0.5]], 'plaster', 0xe9e2cc, 0, 0, 0, 28).cyl(m.r - 0.65, m.r - 0.65, 0.06, 'glow', 0x8ff0d8, 0, m.h - 0.34, 0, 28);
    ring(5, m.r + 0.4, (x, z, _i, ry) => w.at(x, 0, z, ry, () => { w.tube([[0, 0, 0], [0, 2.6, 0.7], [0, 4.6, -0.4], [0, 5, -1.7]], [0.3, 0.07], 'plaster', 0xd8ceb0, 10, 7).ball(0.3, 'glow', 0xc8ffe8, 0, 4.6, -1.8, {}, 1); }));
    w.light(0, 2.4, 0, 0x9ff0dc);
  },
  root_arch(w, m, _l, ground) {
    for (const [z, k] of [[0, 1], [7, 0.86]]) for (const q of [-1, 1]) w.tube([[q * 5.4 * k, ground(q * 5.4, z) - 1.4, z], [q * 5 * k, m.h * 0.55 * k, z + 0.3], [q * 2.2, m.h * 0.94 * k, z], [-q * 0.8, m.h * k, z + 0.5 * q]], [0.95, 0.4], 'wood', 0x9a7a58, 14, 8);
    for (const q of [-1, 1]) w.ball(0.35, 'glow', 0xcaffd8, q * 1.6, m.h * 0.78, 0, {}, 1);
    w.crown(1.9, 0x6cc06a, 0, m.h + 0.4, 0, 40, 3, { flat: 0.5 });
  },
  lantern(w, m, look) {
    if (m.look === 'oni') {
      w.box(0.9, 0.3, 0.9, 'stone', 0x8e877e).cyl(0.2, 0.28, 1.1, 'stone', 0x9a9288, 0, 0.3, 0, 8).box(0.8, 0.16, 0.8, 'stone', 0x8e877e, 0, 1.4, 0).box(0.5, 0.5, 0.5, 'glow', look.glow, 0, 1.56, 0);
      for (const x of [-1, 1]) for (const z of [-1, 1]) w.box(0.1, 0.5, 0.1, 'stone', 0x9a9288, x * 0.27, 1.56, z * 0.27);
      w.cone(0.76, 0.5, 'stone', 0x7a746c, 0, 2.04, 0, 4, { ry: Math.PI / 4 }).ball(0.12, 'stone', 0x9a9288, 0, 2.6, 0, {}, 1).light(0, 2.4, 0, look.glow);
      return;
    }
    w.tube([[0, -0.4, 0], [0, m.h * 0.6, 0], [0.2, m.h * 0.94, 0], [0.9, m.h, 0], [1.1, m.h * 0.9, 0]], [0.14, 0.05], 'wood', look.wood, 12, 6);
    w.lathe([[0.05, 0], [0.24, 0.16], [0.2, 0.5], [0.04, 0.7]], 'glow', look.glow, 1.1, m.h * 0.9 - 0.7, 0, 8).light(1.1, m.h * 0.8, 0, look.glow);
  },
  // ---------------------------------------------------------------- mountains, sea and wind
  colossus(w, m) {
    w.rock(m.r * 1.5, 9, 'rock', 0x545c6a, 0, -7, 0, 11, { rough: 0.3, top: 0xc8d4de });
    w.at(0, 0, 0, 0, () => {
      // throne
      const k = m.h / 8;
      w.box(4 * k, 2 * k, 3 * k, 'stone', 0x5c6472, 0, -0.1 * k, -0.6 * k).slab([[-2 * k, 0], [-2 * k, 6.4 * k], [-1.2 * k, 7.6 * k], [1.2 * k, 7.6 * k], [2 * k, 6.4 * k], [2 * k, 0]], 0.9 * k, 'stone', 0x4e5664, 0, 0, -1.9 * k);
      for (const q of [-1, 1]) w.box(0.6 * k, 3 * k, 2.6 * k, 'stone', 0x646d7c, q * 1.9 * k, 0, -0.4 * k).cone(0.5 * k, 2.4 * k, 'stone', 0x646d7c, q * 1.7 * k, 7 * k, -1.9 * k, 6);
      figure(w, m.h * 1.02, { c: 0x8a94a4, t: 0xaab4c4, sit: true, beard: 0xc8d2de, crown: true, weapon: 'hammer', bulk: 1.25, eyes: 0xaee4ff });
    });
    w.light(0, m.h * 0.6, m.r * 2, 0x9fd8ff);
  },
  coral_palace(w, m) {
    const cs = [0xf08a8a, 0xf5b49a, 0xe06a8f];
    w.lathe([[m.r * 1.2, -2], [m.r * 1.1, 1], [m.r * 0.94, 2], [m.r * 0.7, 12], [m.r * 0.78, 13]], 'plaster', 0xe8d4c8, 0, 0, 0, 24);
    for (const [y, r] of [[13, 0.8], [23, 0.56], [32, 0.36]]) w.at(0, y, 0, 0, () => { w.lathe([[m.r * r, 0], [m.r * r * 1.24, 0.8], [m.r * r * 1.2, 1.4], [m.r * r * 0.74, 1.8], [m.r * r * 0.56, 9.4]], 'plaster', cs[Math.round(y) % 3], 0, 0, 0, 22); ring(8, m.r * r * 1.1, (x, z) => w.ball(0.7, 'glow', 0x8ff4ff, x, 1.4, z, {}, 1)); });
    w.at(0, 41, 0, 0, () => onion(w, m.r * 0.24, lookOf('guongbac'), 0x5ad0d8, 18, 'ice'));
    ring(6, m.r * 0.94, (x, z, i, ry) => w.at(x, 0, z, ry, () => { w.shape(archFrame(4, 8, 1, true), 1.6, 'plaster', cs[i % 3], 0, 1, 0); w.slab([[-2, 1], [2, 1], [2, 6], [0, 9], [-2, 6]], 0.4, 'glow', 0x4ad0e0, 0, 0, 0); }));
    ring(5, m.r * 1.3, (x, z, i) => coralBranch(w, x, -1, z, 12 + i * 2, cs[i % 3], i));
    w.light(0, 47, 0, 0x7fe8ff);
  },
  coral_spire(w, m) {
    const s = m.s ?? 0;
    const c = [0xf08a8a, 0x5ac8c0, 0xf5b45a, 0xc87ad8][s % 4];
    w.lathe([[m.r * 1.1, -2], [m.r * 0.8, 2], [m.r * 0.62, m.h * 0.5], [m.r * 0.8, m.h * 0.56], [m.r * 0.5, m.h * 0.62], [m.r * 0.42, m.h * 0.86], [m.r * 0.58, m.h * 0.9]], 'plaster', c, 0, 0, 0, 14);
    w.lathe([[m.r * 0.6, 0], [m.r * 0.4, 1.4], [0.04, 6]], 'ice', 0x8fe8e8, 0, m.h * 0.9, 0, 12, { dirt: 0 });
    ring(4, m.r * 0.66, (x, z, i) => w.ball(0.8, 'glow', 0x9ff4ff, x, m.h * (0.24 + i * 0.12), z, {}, 1));
    for (let i = 0; i < 3; i++) coralBranch(w, Math.cos(i * 2.1 + s) * m.r * 1.2, -1, Math.sin(i * 2.1 + s) * m.r * 1.2, 5 + i * 2, [0xe0607a, 0xf0a060, 0xd880d0][i], s + i);
  },
  coral_dome(w, m) {
    const c = [0xf2d8c8, 0xf0b8a8, 0xbfe4dc][(m.s ?? 0) % 3];
    w.cyl(m.r, m.r * 1.1, 2, 'plaster', c, 0, -1, 0, 16);
    dome(w, m.r, 1, 'plaster', c);
    ring(9, m.r * 0.72, (x, z, _i, ry) => w.at(x, 1, z, ry, () => w.tube([[0, 0, m.r * 0.3], [0, m.r * 0.56, 0], [0, m.r * 0.9, -m.r * 0.6]], 0.2, 'plaster', 0xf8ece0, 6, 5)));
    w.shape(archFrame(1.6, 2.6, 0.4), 0.8, 'plaster', 0xf8ece0, 0, 0, m.r).box(1.6, 2.4, 0.5, 'glow', 0x5ad8e0, 0, 0, m.r - 0.1);
  },
  coral_fan(w, m) { coralBranch(w, 0, -0.5, 0, m.h, [0xe0607a, 0xf0a060, 0xd880d0, 0x5ac8c0, 0xf0d060][(m.s ?? 0) % 5], m.s ?? 0); },
  siren(w, m) {
    w.rock(2.6, 3, 'rock', 0x6e6a66, 0, -1.4, 0, 9);
    w.at(0, 1, 0, 0, () => {
      const k = m.h / 8;
      w.tube([[0, 2.2 * k, 0], [0.4 * k, 0.8 * k, 1.2 * k], [-0.8 * k, 0.3 * k, 2.2 * k], [-2.4 * k, 0.4 * k, 1.8 * k], [-3 * k, 1.2 * k, 1.2 * k]], [0.8 * k, 0.16 * k], 'metal', 0x3f9a92, 18, 9);
      w.slab([[0, 0], [1.2 * k, 1 * k], [0.4 * k, 0.5 * k], [0, 1.4 * k], [-0.4 * k, 0.5 * k], [-1.2 * k, 1 * k]], 0.12 * k, 'metal', 0x5abfb0, -3 * k, 1.1 * k, 1.2 * k, { rz: 0.7, dirt: 0 });
      w.at(0, -1.6 * k, 0, 0, () => figure(w, m.h, { c: 0xe8ddd0, t: 0xcfc0ae, robe: true, weapon: 'harp', eyes: 0x8fe8ff }));
      w.surface(6, 8, (u, v) => [(u - 0.5) * (1.1 + v) * k, (6.4 - v * 3) * k, (-0.4 - v * 0.7 + Math.sin(u * 9) * 0.08) * k], 'cloth', 0x3a7a8a);
    });
    w.light(0, 8, 3, 0x8fe8ff);
  },
  sea_arch(w, m) {
    const pts: V3[] = [[-m.r, -9, 0], [-m.r * 0.92, m.h * 0.45, 1], [-m.r * 0.4, m.h * 0.9, 0], [m.r * 0.3, m.h * 0.94, -1], [m.r * 0.95, m.h * 0.5, 0], [m.r * 1.05, -9, 0]];
    const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
    const g = new THREE.TubeGeometry(curve, 34, 5, 12);
    const p = g.attributes.position;
    const c = new THREE.Vector3();
    const v = new THREE.Vector3();
    for (let i = 0; i <= 34; i++) {
      curve.getPointAt(i / 34, c);
      for (let j = 0; j <= 12; j++) {
        const n = i * 13 + j;
        v.fromBufferAttribute(p, n).sub(c);
        v.multiplyScalar(0.8 + 0.42 * noise3(v.x * 0.3 + i * 0.4, v.y * 0.3, v.z * 0.3) + 0.3 * Math.abs(i / 17 - 1)).add(c);
        p.setXYZ(n, v.x, v.y, v.z);
      }
    }
    w.add(g, 'rock', 0x6e6a66, 0, 0, 0, { flat: true, dirt: 0 });
  },
  nest(w, m) {
    const s = m.s ?? 0;
    w.at(0, m.h - 0.8, 0, s, () => {
      for (let i = 0; i < 46; i++) {
        const a = i * 2.4 + s;
        const r = m.r * (0.72 + 0.22 * hash(i));
        w.at(Math.cos(a) * r, 0.4 + hash(i * 3) * 1.8, Math.sin(a) * r, -a + (hash(i * 5) - 0.5) * 0.9, () => w.cyl(0.08, 0.13, 3.4 + hash(i) * 2.4, 'wood', i % 3 ? 0x8a6844 : 0xa88a5c, 0, 0, -2, 5, { rx: HALF + (hash(i * 7) - 0.5) * 0.4 }));
      }
      w.lathe([[m.r * 0.3, 0.2], [m.r * 0.86, 0.5], [m.r * 1, 1.6], [m.r * 0.84, 2.1], [m.r * 0.6, 1.1], [0.01, 0.9]], 'wood', 0x7a5c3a, 0, 0, 0, 20, { flat: true });
      for (const [x, z] of [[0, 0], [1, 0.4], [-0.3, 1]]) w.ball(0.62, 'plaster', 0xe8dcc0, x, 1.7, z, { sy: 1.3 }, 2);
      w.at(-m.r * 0.3, 1, -m.r * 0.34, 0.6, () => { w.cone(2, 3.4, 'cloth', 0xb58a58, 0, 0, 0, 7, { flat: true }); });
      for (let i = 0; i < 9; i++) { const a = i * 0.7; w.at(Math.cos(a) * m.r * 0.98, 1.7, Math.sin(a) * m.r * 0.98, HALF - a, () => w.surface(2, 5, (u, v) => [(u - 0.5) * 0.6 * Math.sin((0.1 + 0.85 * v) * Math.PI), v * 2.3, v * v * 0.7], 'cloth', [0xd8c8a8, 0x7a9ab0, 0xc87a4a][i % 3])); }
    });
  },
  windpole(w, m) {
    w.tube([[0, -1, 0], [0.2, m.h * 0.5, 0], [0, m.h, 0]], [0.3, 0.14], 'wood', 0x8a6844, 6, 7);
    for (let i = 0; i < 4; i++) w.at(0, m.h - 0.6 - i * 1.7, 0, i * 1.3, () => { w.surface(2, 8, (u, v) => [v * 3.4, -v * 0.9 + Math.sin(v * 7) * 0.2, (u - 0.5) * 0.7 * (1 - v * 0.6)], 'cloth', [0xc2402e, 0xe0b040, 0x3f7f9a, 0xe8dcc0][i]); });
    for (let i = 0; i < 3; i++) w.ball(0.2, 'plaster', BONE, 0.3, 2 + i * 0.6, 0.2, {}, 1);
  },
  // ---------------------------------------------------------------- temples
  serpent(w, m) {
    const h = m.h;
    w.box(m.r * 2, 0.8, m.r * 2, 'stone', 0x74836a, 0, -0.2, 0);
    w.tube(Array.from({ length: 15 }, (_, i): V3 => { const t = i / 14; const a = t * TAU * 1.5; const r = m.r * (1 - t) * 0.72; return [Math.cos(a) * r, 0.8 + t * h * 0.5, Math.sin(a) * r]; }), [0.62, 0.5], 'stone', 0x6f9a72, 40, 9);
    w.tube([[0, 0.8 + h * 0.46, 0], [0, h * 0.72, -0.5], [0, h * 0.9, 0.2], [0, h * 0.9, 1.2]], [0.52, 0.42], 'stone', 0x6f9a72, 10, 9);
    w.ball(0.72, 'stone', 0x7fae80, 0, h * 0.92, 1.5, { sz: 1.5, sy: 0.75 });
    w.slab([[-1.5, 0], [-1, 1.5], [0, 1.9], [1, 1.5], [1.5, 0], [0, -1.1]], 0.3, 'stone', 0x9db088, 0, h * 0.82, 0.1, { dirt: 0 });
    for (const q of [-1, 1]) w.ball(0.16, 'glow', 0x7effb0, q * 0.42, h * 0.97, 2.1, {}, 1).cone(0.1, 0.55, 'plaster', BONE, q * 0.24, h * 0.88, 2.4, 5, { rx: Math.PI });
  },
  pool(w, m, look) {
    w.lathe([[m.r + 0.5, -0.4], [m.r + 0.5, 0.35], [m.r - 0.1, 0.4], [m.r - 0.3, -0.3]], 'stone', look.trim, 0, 0, 0, 28).cyl(m.r - 0.2, m.r - 0.2, 0.05, 'water', 0x2f6a5a, 0, 0.16, 0, 28);
    w.on('detail', () => { for (let i = 0; i < 7; i++) { const a = i * 2.4; const r = m.r * 0.72 * Math.sqrt((i + 0.5) / 7); w.cyl(0.5, 0.5, 0.04, 'leaf', 0x5f9a4a, Math.cos(a) * r, 0.22, Math.sin(a) * r, 9); if (i % 2) w.cone(0.24, 0.3, 'cloth', 0xf0a8c0, Math.cos(a) * r, 0.52, Math.sin(a) * r, 6, { rx: Math.PI }); } });
  },
  stele(w, m, look) {
    w.box(m.r * 2, 0.5, 1.2, 'stone', look.trim).slab([[-m.r * 0.8, 0], [-m.r * 0.72, m.h * 0.86], [0, m.h], [m.r * 0.72, m.h * 0.86], [m.r * 0.8, 0]], 0.6, 'stone', look.wall, 0, 0.4, 0);
    w.on('detail', () => { for (let i = 0; i < 9; i++) w.box(0.2 + hash(i + m.x) * 0.5, 0.16, 0.08, 'glow', look.glow, ((i % 3) - 1) * 0.5, 1 + Math.floor(i / 3) * m.h * 0.24, 0.31); });
  },
  moonring(w, m, look) {
    const y = m.h + 14;
    w.torus(5, 0.42, 'metal', 0xdfe6f2, 0, y, 0, { arc: TAU * 0.78, rz: -HALF - TAU * 0.14 + Math.PI, seg: 40 }).ball(1.3, 'glow', 0xe4f2ff, 0, y, 0, {}, 2).light(0, y, 0, 0xcfe4ff);
    w.on('detail', () => ring(12, 10.4, (x, z, _i, ry) => w.at(x, 6.4, z, ry, () => { w.box(2.2, 0.5, 1.2, 'stone', look.trim, 0, 0, 0); w.tube([[-2.6, 0.4, 0], [0, 1.6, 0], [2.6, 0.4, 0]], 0.22, 'stone', look.wall, 8, 6); }), TAU / 24));
    w.torus(10.4, 0.36, 'stone', look.trim, 0, 6.9, 0, { rx: HALF, seg: 48 });
  },
  torii(w, m, look) {
    const { r, h } = m;
    for (const q of [-1, 1]) w.cyl(0.36, 0.44, h, 'wood', look.trim, q * r, -0.3, 0, 12, { rz: q * 0.03 }).cyl(0.62, 0.66, 0.7, 'stone', 0x3a3634, q * r, -0.2, 0, 12);
    w.box(r * 2 + 1.4, 0.45, 0.5, 'wood', look.trim, 0, h * 0.74, 0).box(0.4, h * 0.2, 0.4, 'wood', look.trim, 0, h * 0.78, 0);
    const beam = (y: number, th: number, d: number, c: number, over: number): void => { w.surface(12, 1, (u, v) => { const x = (u - 0.5) * (r * 2 + over); return [x, y + Math.abs(u - 0.5) ** 2 * 1.9 + v * th, d / 2]; }, 'wood', c).surface(12, 1, (u, v) => { const x = (0.5 - u) * (r * 2 + over); return [x, y + Math.abs(u - 0.5) ** 2 * 1.9 + v * th, -d / 2]; }, 'wood', c).surface(12, 1, (u, v) => { const x = (u - 0.5) * (r * 2 + over); return [x, y + Math.abs(u - 0.5) ** 2 * 1.9 + th, (0.5 - v) * d]; }, 'wood', c).surface(12, 1, (u, v) => { const x = (u - 0.5) * (r * 2 + over); return [x, y + Math.abs(u - 0.5) ** 2 * 1.9, (v - 0.5) * d]; }, 'wood', c); };
    beam(h * 0.96, 0.5, 0.7, look.trim, 3);
    beam(h * 0.96 + 0.5, 0.34, 1, 0x2e2a2c, 3.6);
    w.on('detail', () => { w.box(0.9, 1.1, 0.12, 'wood', 0x3a2c28, 0, h * 0.8, 0.28); w.tube([[-r, h * 0.7, 0.3], [0, h * 0.6, 0.4], [r, h * 0.7, 0.3]], 0.13, 'cloth', 0xe0d0a0, 14, 6); for (const x of [-2, 0, 2]) w.tris([[x - 0.2, h * 0.62, 0.45], [x + 0.2, h * 0.52, 0.45], [x + 0.2, h * 0.62, 0.45]], 'cloth', 0xffffff); });
  },
  bellhouse(w, _m, look) {
    w.box(5.4, 0.5, 4.6, 'stone', 0x8e877e, 0, -0.2, 0);
    for (const x of [-2, 2]) for (const z of [-1.6, 1.6]) w.cyl(0.24, 0.3, 4.4, 'wood', look.trim, x, 0.2, z, 10);
    w.box(4.6, 0.36, 0.36, 'wood', look.trim, 0, 4.3, -1.6).box(4.6, 0.36, 0.36, 'wood', look.trim, 0, 4.3, 1.6).box(0.4, 0.4, 3.8, 'wood', look.wood, 0, 4.4, 0);
    w.at(0, 4.7, 0, HALF, () => gableRoof(w, 4, 5, 2, look, 1.1, 0.3, 'wood', 'roof'));
    w.lathe([[0.82, 0], [0.86, 0.2], [0.72, 0.7], [0.62, 1.5], [0.3, 1.9], [0.02, 2]], 'metal', 0x7a8a5a, 0, 2, 0, 18).cyl(0.05, 0.05, 0.6, 'metal', IRON, 0, 3.9, 0, 5).cyl(0.13, 0.13, 1.8, 'wood', 0xb58a58, 0.4, 2.7, 0.4, 7, { rx: HALF });
  },
  // ---------------------------------------------------------------- the broken sword
  greatblade(w, m) {
    const h = m.h;
    const c = 0xa8b0bc;
    const cross = (y: number, k: number): V3[] => [[-3.4 * k, y, 0], [-1.4 * k, y, 1], [0, y, 0.55], [1.4 * k, y, 1], [3.4 * k, y, 0], [1.4 * k, y, -1], [0, y, -0.55], [-1.4 * k, y, -1]];
    const rows: V3[][] = [];
    for (let i = 0; i <= 12; i++) rows.push(cross(-3 + (i / 12) * (h + 3), 1 + 0.05 * Math.sin(i * 1.9)));
    // jagged break at the top
    rows[12] = rows[12].map(([x, y, z]) => [x, y + 1.6 * Math.sin(x * 1.7) + x * 0.7, z]);
    for (let i = 0; i < 12; i++) for (let j = 0; j < 8; j++) { const a = rows[i][j]; const b = rows[i][(j + 1) % 8]; const d = rows[i + 1][(j + 1) % 8]; const e = rows[i + 1][j]; w.tris([a, b, d, a, d, e], 'metal', j % 2 ? c : 0x98a0ac, { flat: true }); }
    const top = rows[12];
    for (let j = 1; j < 7; j++) w.tris([top[0], top[j], top[j + 1]], 'metal', 0xd8dee8);
    for (let i = 0; i < 9; i++) for (const q of [-1, 1]) w.box(0.7 + hash(i) * 0.6, 1.2 + hash(i * 3) * 1, 0.12, 'glow', 0xff6a4a, 0, 5 + i * 3.1, q * 0.62, 0, { rz: hash(i * 5) - 0.5 });
    w.light(0, 6, 4, 0xff7a4a);
  },
  greathilt(w) {
    // half buried, pointing along local x
    w.at(0, 1.6, 0, 0, () => {
      w.slab([[-15.5, -0.4], [-14.4, 2.6], [-6, 2.9], [-6, -2.9], [-13.6, -2.4]], 1.5, 'metal', 0xa0a8b4, 0, 0, 0, { rx: 0.14, dirt: 0 });
      w.box(2.6, 1.6, 2.6, 'metal', 0x8a6a3a, -4.8, -0.5, 0).tube([[-4.8, 0.3, -8.4], [-4.2, 0.5, -4], [-4.8, 0.3, 0], [-4.2, 0.5, 4], [-4.8, 0.3, 8.4]], [1, 0.8], 'metal', 0x9a7a42, 18, 8);
      w.cyl(0.95, 0.95, 14, 'wood', 0x5a3a2a, -3.6, 0.3, 0, 12, { rz: -HALF });
      for (let i = 0; i < 9; i++) w.torus(1, 0.14, 'metal', 0x7a5a32, -2 + i * 1.4, 0.3, 0, { ry: HALF, seg: 14 });
      w.ball(1.9, 'metal', 0x9a7a42, 11.6, 0.4, 0).ball(0.9, 'glow', 0xff5a4a, 11.6, 1.9, 0, {}, 2);
    });
    for (let i = 0; i < 12; i++) w.rock(1 + hash(i), 1 + hash(i * 3), 'rock', 0x8a7a62, -15 + i * 2.6, -0.4, (i % 2 ? 1 : -1) * (2.4 + hash(i)), i + 40, { detail: 1 });
  },
  knight(w, m) { w.box(3.2, 0.7, 3.2, 'stone', 0x857e74, 0, -0.1, 0).at(0, 0.6, 0.1, 0, () => figure(w, m.h * 1.18, { c: 0x9c958c, t: 0xb6aea2, kneel: true, weapon: 'sword', cape: 0x7a746c })); },
  gravesword(w, m) {
    const s = m.s ?? 0;
    w.at(0, 0, 0, 0, () => {
      w.box(0.16, 1.5, 0.05, 'metal', s % 3 ? 0x9a9ea6 : 0x8a6a52, 0, -0.3, 0).box(0.66, 0.1, 0.12, 'metal', 0x7a6238, 0, 1.18, 0).cyl(0.05, 0.05, 0.4, 'wood', 0x4a3222, 0, 1.26, 0, 6).ball(0.08, 'metal', 0x7a6238, 0, 1.7, 0, {}, 1);
      if (s % 4 === 0) w.surface(2, 4, (u, v) => [0.1 + u * 0.7, 1.1 - v * 0.9, Math.sin(v * 4) * 0.1], 'cloth', 0x8a2a2a);
    }, 1 + (s % 3) * 0.18, (hash(s) - 0.5) * 0.5, (hash(s + 1) - 0.5) * 0.5);
  },
  // ---------------------------------------------------------------- trolls, ogres, monsters
  cauldron(w, m) {
    w.lathe([[m.r * 0.4, 0], [m.r * 0.92, m.h * 0.24], [m.r, m.h * 0.5], [m.r * 0.8, m.h * 0.74], [m.r * 0.92, m.h * 0.8], [m.r * 0.78, m.h * 0.78], [m.r * 0.76, m.h * 0.62], [0.01, m.h * 0.62]], 'metal', 0x3a3a3c, 0, 0.35, 0, 18).cyl(m.r * 0.76, m.r * 0.76, 0.05, 'glow', 0x8fd04a, 0, m.h * 0.62 + 0.36, 0, 16);
    ring(3, m.r * 1.3, (x, z) => w.tube([[x, -0.2, z], [x * 0.5, m.h * 1.1, z * 0.5], [0, m.h * 1.9, 0]], 0.09, 'wood', 0x5e482e, 4, 5));
    ring(6, m.r * 0.7, (x, z, i) => w.cone(0.2, 0.6, 'fire', i % 2 ? 0xff8a22 : 0xffc04a, x, 0, z, 5));
    w.light(0, 1, m.r + 0.6);
  },
  tollsign(w, m) { w.cyl(0.13, 0.16, m.h, 'wood', 0x5e482e, 0, -0.4, 0, 7).box(2.6, 1.4, 0.16, 'wood', 0x9a7a4a, 0, m.h * 0.5, 0.16, 0, { rz: 0.06 }); w.on('detail', () => { for (let i = 0; i < 3; i++) w.cyl(0.24, 0.24, 0.06, 'metal', GOLD, -0.7 + i * 0.7, m.h * 0.5 + 0.7, 0.26, 12, { rx: HALF }); }); skull(w, 0.3, 0, m.h - 0.5, 0, 0); },
  bones(w, m) { w.at(0, 0, 0, 0, () => hoard(w, m.s ?? 0, Math.round(10 * m.r)), Math.max(0.8, m.r * 0.6)); },
  crystal(w, m, look) { crystal(w, m.r, m.h, look.glow, Math.abs(Math.round(m.s ?? 1)), 'glow'); w.light(0, m.h * 0.7, 0, look.glow); },
  eggs(w, m) {
    const s = m.s ?? 0;
    for (let i = 0; i < 9; i++) { const a = i * 2.4 + s; const r = m.r * Math.sqrt((i + 0.4) / 9); w.ball(0.36 + hash(i + s) * 0.24, 'plaster', i % 4 ? 0xe6e0d2 : 0xb8d0a0, Math.cos(a) * r, 0.3 + (i < 3 ? 0.45 : 0), Math.sin(a) * r, { sy: 1.3 }, 2); }
    w.on('detail', () => { for (let i = 0; i < 6; i++) { const a = i * 1.05; w.tube([[Math.cos(a) * m.r * 1.5, 0, Math.sin(a) * m.r * 1.5], [Math.cos(a) * 0.5, m.h * 0.5, Math.sin(a) * 0.5], [0, m.h * 1.6, 0]], 0.025, 'plaster', 0xf2f2ee, 5, 3); } });
  },
  /** Heap of slime with bubbles, as the slimes leave behind. */
  ooze(w, m) {
    const s = m.s ?? 0;
    for (let i = 0; i < 7; i++) { const a = i * 2.4 + s; const r = m.r * Math.sqrt(i / 7); const k = m.r * (0.75 - 0.07 * i); w.ball(k, 'ice', i % 2 ? SLIME : 0x1f7f78, Math.cos(a) * r, k * 0.1, Math.sin(a) * r, { sy: (m.h / m.r) * 0.55 }, 2); }
    w.on('detail', () => { for (let i = 0; i < 8; i++) { const a = i * 1.9 + s; w.ball(0.07 + hash(i + s) * 0.08, 'glow', 0x8affe0, Math.cos(a) * m.r * 0.7, m.h * (0.35 + 0.3 * hash(i * 3)), Math.sin(a) * m.r * 0.7, {}, 1); } });
    slimePool(w, m.r * 1.7, s);
    w.light(0, m.h + 0.8, 0, SLIME);
  },
  puddle(w, m) { slimePool(w, m.r, m.s ?? 0); },
  /** Slime dripping from the ceiling over a circle of radius r. */
  drips(w, m) {
    for (let i = 0; i < 16; i++) {
      const a = i * 2.4 + m.x;
      const r = m.r * Math.sqrt((i + 0.5) / 16);
      const len = 0.7 + hash(i) * 1.7;
      w.lathe([[0.02, -len], [0.13, -len + 0.14], [0.05, -len * 0.6], [0.1, -len * 0.25], [0.42, 0.15]], 'ice', i % 3 ? SLIME : 0x1f7f78, Math.cos(a) * r, m.h, Math.sin(a) * r, 7);
    }
  },
  webs(w, m) {
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * TAU + m.x;
      const c = Math.cos(a) * m.r * 0.84;
      const s = Math.sin(a) * m.r * 0.72;
      w.at(c, m.h * 0.98, s, HALF - a, () => {
        const R = 2.6 + hash(i) * 1.8;
        for (let j = 0; j < 7; j++) { const b = Math.PI + (j / 6) * Math.PI; w.tube([[0, 0, 0], [Math.cos(b) * R * 0.5, Math.sin(b) * R * 0.5, 0.2], [Math.cos(b) * R, Math.sin(b) * R, 0]], 0.022, 'plaster', 0xf2f2ee, 3, 3); }
        for (const k of [0.3, 0.55, 0.8]) w.torus(R * k, 0.018, 'plaster', 0xf2f2ee, 0, 0, 0.12, { arc: Math.PI, rz: Math.PI, seg: 6 });
        if (i % 3 === 0) w.lathe([[0.05, 0], [0.4, 0.6], [0.36, 1.4], [0.05, 2]], 'plaster', 0xe0dcd0, 0, -R - 1.4, 0.2, 8).cyl(0.02, 0.02, R, 'plaster', 0xf2f2ee, 0, -R + 0.4, 0.2, 3);
      });
    }
  },
  cage(w, m) { for (const y of [0, m.h - 0.16]) w.box(m.r * 1.9, 0.16, m.r * 1.9, 'wood', 0x5e4228, 0, y, 0); for (let i = 0; i < 4; i++) w.at(0, 0, 0, i * HALF, () => { for (let j = 0; j < 5; j++) w.cyl(0.07, 0.07, m.h, 'metal', IRON, -m.r * 0.9 + (j * m.r * 1.8) / 5, 0, m.r * 0.9, 5); }); hoard(w, 3, 4); },
  furs(w) { for (let i = 0; i < 4; i++) w.at((i - 1.5) * 1.6, 0.03 + i * 0.02, (i % 2) * 1.1, i * 0.7, () => w.slab([[-1.4, -1.8], [-1, -0.6], [-1.6, 0.9], [-0.5, 0.8], [0, 1.7], [0.5, 0.8], [1.6, 0.9], [1, -0.6], [1.4, -1.8], [0, -1.2]], 0.1, 'cloth', [0x7a5a3c, 0x9a7a52, 0x5e4630, 0x8a7a68][i], 0, 0.05, 0, { rx: HALF, dirt: 0 })); },
  // ---------------------------------------------------------------- mine, crypt, treasure
  orecart(w, m) { w.lathe([[0.5, 0], [0.78, 0.8]], 'metal', 0x5a5450, 0, 0.45, 0, 4, { ry: Math.PI / 4, sz: 1.35, flat: true }); for (const x of [-0.6, 0.6]) for (const z of [-0.6, 0.6]) w.cyl(0.26, 0.26, 0.12, 'metal', IRON, x, 0.26, z, 12, { rz: HALF }); w.at(0, m.h * 0.7, 0, 0, () => ore(w, 0.6, 8, 4)); },
  orepile(w, m) { ore(w, m.r, 18, m.x); },
  rails(w, m) { for (const x of [-0.6, 0.6]) w.box(0.12, 0.12, m.r * 2, 'metal', 0x6a625c, x, 0.12, 0); for (let i = 0; i < m.r * 2; i++) w.box(1.8, 0.1, 0.3, 'wood', 0x5e4630, 0, 0.05, -m.r + i + 0.5, 0, { ry: (hash(i) - 0.5) * 0.1 }); },
  mineprop(w, m) { for (const q of [-1, 1]) w.box(0.4, m.h, 0.4, 'wood', 0x6a4a2c, q * 2, 0, 0); w.box(5, 0.44, 0.46, 'wood', 0x7a5632, 0, m.h - 0.9, 0); for (const q of [-1, 1]) w.tube([[q * 2, m.h - 2.4, 0], [q * 1.1, m.h - 0.9, 0]], 0.13, 'wood', 0x6a4a2c, 2, 5); w.cyl(0.14, 0.18, 0.4, 'fire', 0xffc060, 0, m.h - 1.5, 0, 6).light(0, m.h - 2, 0); },
  coffin(w, m) {
    w.box(2.2, 0.24, 3.2, 'stone', 0x5e564e);
    w.slab([[-0.6, -1.3], [-0.85, 0.5], [-0.5, 1.3], [0.5, 1.3], [0.85, 0.5], [0.6, -1.3]], 0.7, 'stone', 0x8a8074, 0, 0.6, 0, { rx: -HALF });
    w.slab([[-0.7, -1.4], [-0.95, 0.5], [-0.56, 1.4], [0.56, 1.4], [0.95, 0.5], [0.7, -1.4]], 0.18, 'stone', 0x9a9084, hash(m.x + m.z) * 0.5, 1.04, 0, { rx: -HALF, ry: hash(m.x * m.z) * 0.3 });
    w.box(0.16, 0.06, 1.4, 'glow', 0x8affb0, 0, 1.12, 0).box(0.7, 0.06, 0.16, 'glow', 0x8affb0, 0, 1.12, 0.3);
  },
  gargoyle(w, m) { w.box(2, 1, 2, 'stone', 0x7c684c, 0, 0, 0).at(0, 1, 0, 0, () => figure(w, m.h, { c: 0x857a6a, t: 0x9a8c74, kneel: true, horns: true, wings: true, bulk: 1.1, weapon: 'sword', eyes: 0xff6a3a })); },
  gold: (w, m) => coins(w, m.r, m.h, m.x),
  chest(w) {
    w.box(1.3, 0.6, 0.85, 'wood', 0x7a4c28).at(0, 0.6, -0.4, 0, () => w.cyl(0.42, 0.42, 1.3, 'wood', 0x8a5a30, 0.65, 0.3, 0, 12, { rz: HALF }), 1, -0.9);
    for (const x of [-0.5, 0, 0.5]) w.box(0.1, 0.64, 0.9, 'metal', 0xb58a3c, x, 0, 0);
    w.box(1.1, 0.1, 0.6, 'metal', GOLD, 0, 0.58, 0).box(0.24, 0.26, 0.1, 'metal', GOLD, 0, 0.36, 0.45);
  },
  sarcophagus(w, m) {
    w.box(3.6, 0.5, 5.6, 'stone', 0xb87c4e).box(2.4, 1.1, 4.4, 'stone', 0xe8b478, 0, 0.5, 0);
    w.at(0, 1.6, 0, 0, () => { w.lathe([[1.15, -2.1], [1, -1.5], [1.2, 0.8], [0.8, 1.5], [0.66, 2.1], [0.02, 2.3]], 'metal', GOLD, 0, 0, 0, 18, { rx: -HALF, sz: 0.5, dirt: 0 }).ball(0.5, 'metal', 0xf0c860, 0, 0.42, -1.5, { sy: 0.7 }); for (let i = 0; i < 6; i++) w.torus(1.16 - i * 0.06, 0.07, 'metal', i % 2 ? 0x2f6a8a : 0xa03a2a, 0, 0, -0.6 + i * 0.4, { sy: 0.52 }); });
    w.light(0, m.h + 1.6, 1.6, 0xffd070);
  },
  dwarf_king(w, m) { w.box(m.r * 2, 3, m.r * 1.9, 'stone', 0x77726c, 0, -1, 0).box(m.r * 2.2, 0.5, m.r * 2.1, 'stone', 0xb98d46, 0, 1.7, 0).at(0, 2.2, 0, 0, () => figure(w, m.h - 2.4, { c: 0x9a958c, t: 0xb0aaa0, beard: 0xaaa49a, crown: true, weapon: 'hammer', bulk: 1.5, eyes: 0xffb04a })); },
  drow_statue(w, m) { w.cyl(m.r * 0.9, m.r, 0.8, 'stone', 0x5e566c, 0, -0.1, 0, 8).at(0, 0.7, 0, 0, () => figure(w, m.h * 0.84, { c: 0x6a6280, t: 0x8478a4, robe: true, weapon: 'staff', eyes: 0xc88aff })); },
  voidgate(w, m) {
    w.shape(archFrame(5, m.h, 0.9, true), 1, 'stone', lookOf('drow').trim);
    w.slab([[-2.5, 0], [2.5, 0], [2.5, m.h - 3.6], [0, m.h], [-2.5, m.h - 3.6]], 0.2, 'glow', 0x5a22a8, 0, 0, -0.1);
    for (const r of [0.8, 1.5, 2.1]) w.torus(r, 0.05, 'glow', 0xd8a8ff, 0, m.h * 0.45, 0.06, { arc: TAU * 0.8, rz: r * 2 });
    for (const q of [-1, 1]) w.tube([[q * 2.6, m.h * 0.8, 0.6], [0, m.h * 0.42, 0.9], [-q * 2.6, 0.6, 0.6]], 0.16, 'metal', 0x5a5468, 14, 6);
    w.ball(0.7, 'metal', 0x7a6fa0, 0, m.h * 0.42, 0.95, { sz: 0.5 }).light(0, m.h * 0.5, 2, 0xa060ff);
  },
  // ---------------------------------------------------------------- great fronts
  front(w, m, look) {
    const W = m.r * 2;
    const face = (o: { W: number; H: number; d: number; pointed?: boolean; slot?: Slot; color?: number }): void => {
      w.shape(doorway({ w: W - 0.2, h: m.h, W: o.W, H: o.H, pointed: o.pointed, rough: o.slot === 'rock' }), o.d, o.slot ?? 'stone', o.color ?? look.wall);
    };
    if (m.look === 'maze') {
      face({ W: W + 11, H: m.h + 3.4, d: 3, slot: 'rock', color: 0x8e7656 });
      for (const q of [-1, 1]) {
        w.box(0.7, m.h + 1.2, 0.8, 'wood', look.wood, q * (m.r + 0.5), -0.4, 1.7);
        w.at(q * (m.r + 2.4), 0, 1.5, 0, () => torch(w, 0, 2.6, 0.4, look.glow));
        w.tube([[q * 7, 0, 2.6], [q * 6.4, 3, 2.2], [q * 5.4, 5.6, 2.8]], [0.4, 0.06], 'plaster', BONE, 8, 6);
      }
      w.box(W + 3.4, 0.8, 1, 'wood', look.wood, 0, m.h + 0.2, 1.7).box(3.8, 1.3, 0.2, 'wood', 0xa8804e, 0, m.h + 1, 2.2, 0, { rz: -0.05 });
      skull(w, 0.9, 0, m.h + 1.9, 1.8, 0, true);
      w.on('detail', () => { for (let i = 0; i < 5; i++) w.at(-4 + i * 2, m.h + 0.1, 2.3, 0, () => w.cyl(0.02, 0.02, 0.6, 'wood', 0xb59a68, 0, -0.6, 0, 4).cyl(0.16, 0.2, 0.34, 'glow', [0xffa042, 0x8affa0][i % 2], 0, -0.95, 0, 6)); barrel(w, -6, 0, 3.4); crate(w, 1.1, 6, 0, 3.4, 0.5); });
      return;
    }
    if (m.look === 'ogre') {
      face({ W: W + 15, H: m.h + 5, d: 3.4, slot: 'rock', color: 0x857a68 });
      for (const q of [-1, 1]) {
        for (let i = 0; i < 3; i++) w.tube([[q * (m.r + 0.4 + i * 1.5), -0.6, 2.2 + i * 0.4], [q * (m.r + 1.6 + i * 1.6), m.h * 0.6, 3 + i * 0.3], [q * (m.r - 1.2 + i * 1.6), m.h * (1.2 - i * 0.12), 2.6]], [0.75 - i * 0.12, 0.08], 'plaster', BONE, 12, 7);
        w.at(q * (m.r + 5), 0, 2, 0, () => torch(w, 0, 3.6, 0.4, look.glow));
      }
      skull(w, 2.3, 0, m.h + 0.8, 1.4, 0, true);
      return;
    }
    if (m.look === 'drow') {
      face({ W: W + 17, H: 15, d: 3, pointed: true });
      w.at(0, 0, 1.5, 0, () => { for (const [k, d] of [[0, 0.9], [0.75, 0.6], [1.5, 0.3]]) w.shape(archFrame(W - 0.2 + k * 2, m.h + k, 0.75, true), d, 'stone', k % 1.5 ? look.wall : look.trim); });
      for (const q of [-1, 1]) for (const [x, h] of [[5.6, 17], [10.6, 13.4]]) w.at(q * x, 0, 1.4, 0, () => { w.cyl(0.9, 1.3, h, 'stone', look.trim, 0, -1, 0, 8); w.cone(1.2, 5, 'roof', look.roof, 0, h - 1, 0, 8); w.box(0.2, h * 0.5, 0.16, 'glow', look.glow, 0, h * 0.25, 1.02); });
      w.slab([[-7, 0], [0, 7.4], [7, 0]], 1.6, 'stone', look.wall, 0, 15, 0.5).torus(1.9, 0.26, 'metal', 0x9a88c8, 0, 12.2, 1.8, { arc: TAU * 0.76, rz: 0.75 }).ball(0.66, 'glow', look.glow, 0, 12.2, 1.8, {}, 2).light(0, 9, 4, look.glow);
      return;
    }
    if (m.look === 'catdo') {
      // porch that sticks out of the sloping side
      face({ W: W + 9, H: m.h + 5, d: 4 });
      w.at(0, 0, 2, 0, () => w.shape(archFrame(W - 0.2, m.h, 0.8), 0.8, 'stone', look.trim));
      w.box(W + 11, 1.3, 5.4, 'stone', look.trim, 0, m.h + 4.6, 0).cyl(1.2, 1.2, 0.5, 'metal', GOLD, 0, m.h + 3, 2.1, 20, { rx: HALF });
      for (const q of [-1, 1]) { w.slab([[0, -0.4], [7, 0.7], [7.4, -0.3], [0, -1.4]], 0.4, 'metal', 0xd99a3a, 0, m.h + 3.1, 2.1, { ry: q > 0 ? 0 : Math.PI, dirt: 0 }); w.at(q * (m.r + 2.4), 0, 2.4, 0, () => figure(w, m.h + 1.6, { c: 0xd89a64, t: 0xecc088, weapon: 'sword', crown: true, plinth: true })); }
      return;
    }
    // dwarf mountain gate
    const H = 38;
    face({ W: 66, H, d: 5 });
    for (let i = 0; i < 3; i++) w.box(68 - i * 4, 1.6, 6.4 - i * 0.6, 'stone', look.trim, 0, H + i * 4.2 - 0.6, 0).box(62 - i * 9, 3.4, 5, 'stone', look.wall, 0, H + i * 4.2 + 0.6, 0);
    w.at(0, 0, 2.5, 0, () => { for (const [k, d] of [[0, 1.8], [1, 1.2], [2, 0.6]]) w.shape(archFrame(W - 0.2 + k * 2, m.h + k, 1, false), d, k === 1 ? 'metal' : 'stone', k === 1 ? look.trim : look.wall); });
    for (const q of [-1, 1]) {
      for (const x of [13, 33]) {
        w.box(3.2, H, 3.4, 'stone', look.wall, q * x, -1, 2.2).box(4, 2, 4.4, 'stone', look.trim, q * x, H - 4, 2.2).box(4, 1.6, 4.4, 'stone', look.trim, q * x, 0, 2.2);
        w.on('detail', () => { for (let i = 0; i < 7; i++) w.box(1.2, 1.7, 0.2, 'glow', look.glow, q * x, 5 + i * 3.8, 3.95, 0, { rz: (i % 2) * 0.78 }); });
      }
      // bronze doors stand open against the front
      w.at(q * 8.9, 0, 5, 0, () => { w.box(5, m.h - 1.4, 0.7, 'metal', 0x9a7238); for (let j = 0; j < 4; j++) w.box(4.2, 2.4, 0.3, 'metal', 0xc79a4a, 0, 0.6 + j * 3.1, 0.4).ball(0.3, 'metal', 0xe8c060, 0, 1.8 + j * 3.1, 0.6, {}, 1); });
    }
    // the seal: hammer and mountain
    w.at(0, 25, 2.8, 0, () => { w.cyl(6.2, 6.2, 0.8, 'metal', 0x8a6632, 0, 0, 0, 8, { rx: HALF }); w.torus(6, 0.5, 'metal', 0xd8a850, 0, 0, 0.8, { seg: 32 }); w.slab([[-4, -3], [-1.4, 2.6], [0, 0.6], [1.6, 3.4], [4, -3]], 0.5, 'stone', 0xb0aaa0, 0, 0, 0.9); w.box(0.8, 6, 0.6, 'metal', GOLD, 0, -3.6, 1.2).box(3.6, 1.8, 1, 'metal', GOLD, 0, 1.6, 1.3); });
    w.light(0, m.h + 2, 8);
  },
  pyramid(w, m, look) {
    // stepped courses with a doorway notch on the front (+z), smooth cap
    const n = 26;
    const h = m.h;
    const door = { w: 8.6, h: 12, top: 8.4 };
    for (let i = 0; i < n; i++) {
      const y = (i / n) * h * 0.92;
      const half = m.r * (1 - (i / n) * 0.92);
      const ch = (h * 0.92) / n;
      const c = new THREE.Color(look.wall).multiplyScalar(0.92 + 0.14 * hash(i)).getHex();
      const low = i ? 0 : 1;
      if (y < door.h) {
        // four strips: the rooms inside stay free
        const t = 6 + i;
        const s = (half * 2 - door.w) / 2;
        for (const q of [-1, 1]) w.box(s, ch + low, t, 'stone', c, q * (door.w / 2 + s / 2), y - low, half - t / 2, 0, { dirt: 0 }).box(t, ch + low, half * 2 - t * 2, 'stone', c, q * (half - t / 2), y - low, 0, 0, { dirt: 0 });
        w.box(half * 2, ch + low, t, 'stone', c, 0, y - low, -half + t / 2, 0, { dirt: 0 });
        if (y > door.top) w.box(door.w, ch, t, 'stone', c, 0, y, half - t / 2, 0, { dirt: 0 });
      } else w.box(half * 2, ch + 0.02, half * 2, 'stone', c, 0, y, 0, 0, { dirt: 0 });
    }
    w.box(door.w, 2, 12, 'stone', look.wall, 0, 7.3, m.r - 6.5, 0, { dirt: 0 }); // roof of the entrance passage
    w.add(new THREE.CylinderGeometry(0.001, Math.SQRT1_2, 1, 4).rotateY(Math.PI / 4).translate(0, 0.5, 0), 'metal', GOLD, 0, h * 0.92, 0, { sx: m.r * 0.18, sy: h * 0.11, sz: m.r * 0.18, flat: true, dirt: 0 });
    w.light(0, h * 0.94, 8, 0xffd070);
    // ruined casing stones at the corners
    for (let i = 0; i < 14; i++) { const a = i * 2.4; const r = m.r * 1.24 + hash(i) * 6; const x = Math.cos(a) * r; const z = Math.sin(a) * r; if (Math.abs(x) < 14 && z > 0) continue; w.box(2 + hash(i) * 2, 1.4, 2 + hash(i * 3) * 1.4, 'stone', look.trim, x, -0.3, z, a, { rx: hash(i * 5) * 0.4 }); }
  },
};

function ore(w: Writer, r: number, n: number, seed: number): void {
  for (let i = 0; i < n; i++) {
    const a = i * 2.4 + seed;
    const q = r * Math.sqrt((i + 0.4) / n);
    w.rock(r * 0.32, r * 0.42, i % 4 ? 'rock' : 'metal', i % 4 ? 0x5e564e : [0xd8a850, 0x7ab8d0, 0xc87a4a][i % 3], Math.cos(a) * q, (1 - q / r) * r * 0.6, Math.sin(a) * q, i + seed, { detail: 1 });
  }
}

function coralBranch(w: Writer, x: number, y: number, z: number, h: number, color: number, seed: number): void {
  w.at(x, y, z, seed * 1.7, () => {
    const grow = (p: V3, a: number, tilt: number, len: number, r: number, depth: number): void => {
      const e: V3 = [p[0] + Math.sin(tilt) * Math.cos(a) * len, p[1] + Math.cos(tilt) * len, p[2] + Math.sin(tilt) * Math.sin(a) * len];
      w.tube([p, [(p[0] + e[0]) / 2 + 0.06 * len, (p[1] + e[1]) / 2, (p[2] + e[2]) / 2], e], [r, r * 0.66], 'plaster', color, 3, 5);
      if (depth === 0) { w.ball(r * 0.9, 'plaster', 0xfff0e8, e[0], e[1], e[2], {}, 0); return; }
      for (let i = 0; i < 3; i++) grow(e, a + i * 2.1 + hash(seed + depth + i), 0.35 + hash(seed * 3 + i + depth) * 0.4, len * 0.68, r * 0.62, depth - 1);
    };
    grow([0, 0, 0], seed, 0.08, h * 0.42, h * 0.055, 2);
  });
}

/** `style`: the people who built the site, for props that do not name a look themselves. */
export function drawProp(w: Writer, m: PropModule, y: number, ground: Ground, style: string | undefined): void {
  const draw = PROPS[m.kind];
  if (!draw) throw new Error(`Unknown structure prop: ${m.kind}`);
  w.at(m.x, y, m.z, m.ry ?? 0, () => draw(w, m, lookOf(m.look ?? style), (lx, lz) => {
    // ground below a point given in the prop's own coordinates, relative to the prop's base
    const c = Math.cos(m.ry ?? 0);
    const s = Math.sin(m.ry ?? 0);
    return ground(m.x + lx * c + lz * s, m.z - lx * s + lz * c) - y;
  }));
}

export const PROP_KINDS: ReadonlySet<string> = new Set(Object.keys(PROPS));
