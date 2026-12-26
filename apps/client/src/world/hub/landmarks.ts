/**
 * The hand-composed landmarks of Hub City, drawn with the structure writer in their own coordinates (+z = front).
 * Footprints follow the colliders of `@shared/collision`: change them together.
 */
import * as THREE from 'three';
import { SeededRNG } from '@shared/rng';
import type { LandmarkSpec } from '@shared/types';
import { HALF, TAU, archFrame, hash, ring, type Writer } from '../structures/kit';
import {
  C, archWindow, band, banner, barrel, clockFace, column, coneRoof, crate, crenels, dormer, flowers, hedge, lantern, longRoof,
  portal, quoins, scaffold, sector, steepHip, tubTree, turret, type V3,
} from './parts';

type Draw = (w: Writer, lm: LandmarkSpec) => void;

// ------------------------------------------------------------------------------------------------ plaza

/** One feather: a closed blade from the origin along -y, `lean` turned in the x-y plane. */
function feather(w: Writer, x: number, y: number, z: number, len: number, W: number, lean: number, tone: number): void {
  w.slab([[-W * 0.22, 0], [W * 0.22, 0], [W * 0.5, -len * 0.3], [W * 0.46, -len * 0.74], [W * 0.12, -len], [-W * 0.2, -len * 0.94], [-W * 0.48, -len * 0.68], [-W * 0.46, -len * 0.28]], 0.07, 'plaster', tone, x, y, z, { rz: lean, dirt: 0 });
}

function wing(w: Writer, q: number): void {
  // the arm of the wing rises from the shoulder blade, bends at the wrist and falls outwards
  const arm: V3[] = [[0.25, 0, 0], [1.2, 1.5, -0.5], [2.5, 2.5, -0.75], [3.6, 2.2, -0.7]];
  const curve = new THREE.CatmullRomCurve3(arm.map((p) => new THREE.Vector3(...p)));
  w.tube(arm.map(([x, y, z]): V3 => [q * x, y, z]), [0.24, 0.1], 'plaster', C.marble, 14, 8);
  const p = new THREE.Vector3();
  const rows: Array<[n: number, len: number, wide: number, z: number, from: number, tone: number]> = [
    [15, 4.3, 0.5, -0.1, 0.02, 0xe9e2d2], [13, 2.7, 0.46, 0.02, 0.04, 0xf2ecde], [12, 1.5, 0.42, 0.13, 0.03, 0xfaf6ec],
  ];
  for (const [n, len, wide, dz, from, tone] of rows) for (let i = 0; i < n; i++) {
    const t = from + (i / (n - 1)) * (1 - from);
    curve.getPointAt(Math.min(1, t), p);
    // short near the back, longest two thirds out, the last ones point sideways
    const k = 0.5 + 0.62 * Math.sin(Math.min(1, t * 1.15) * HALF) - (t > 0.9 ? 0.12 : 0);
    feather(w, q * p.x, p.y + 0.06, p.z + dz, len * k, wide, q * (0.04 + t ** 2.2 * 1.08), tone);
  }
}

/** The angel of the plaza: 8.6 m from the hem to the raised star. */
function angel(w: Writer): void {
  const M = C.marble;
  // robe: folds that deepen towards the hem and trail behind
  w.surface(56, 14, (u, v) => {
    const a = -u * TAU;
    const r = 1.38 * (1 - v) ** 1.5 + 0.62 + 0.08 * Math.sin(v * 9);
    const fold = 1 + (0.13 * (1 - v) + 0.02) * Math.sin(a * 13 + v * 1.4) + 0.05 * (1 - v) * Math.sin(a * 5 + 1);
    const back = Math.max(0, -Math.sin(a)) * (1 - v) ** 2 * 0.7;
    return [Math.cos(a) * r * fold, v * 4.5, Math.sin(a) * (r * 0.86 * fold + back)];
  }, 'plaster', M, { tint: (u, v) => 0.84 + 0.16 * v + 0.07 * Math.sin(-u * TAU * 13 + v * 1.4) });
  // sash, bodice, shoulders
  w.lathe([[0.7, 0], [0.74, 0.12], [0.7, 0.34], [0.62, 0.42]], 'metal', C.gold, 0, 4.3, 0, 18, { sz: 0.8, dirt: 0 });
  w.lathe([[0.62, 0], [0.6, 0.3], [0.78, 0.95], [0.8, 1.3], [0.62, 1.66], [0.27, 1.9]], 'plaster', M, 0, 4.6, 0, 18, { sz: 0.7, dirt: 0 });
  for (const q of [-1, 1]) w.ball(0.29, 'plaster', M, q * 0.3, 5.5, 0.34, { sz: 0.7 }, 2).ball(0.3, 'plaster', M, q * 0.78, 6.12, 0, {}, 2);
  w.tube([[0, 4.5, 0.62], [0.12, 2.6, 1.02], [-0.1, 0.5, 1.6]], [0.16, 0.3], 'plaster', 0xe9e2d2, 12, 7);
  // head, hair, halo
  w.cyl(0.17, 0.22, 0.5, 'plaster', M, 0, 6.35, 0.02, 12, { dirt: 0 }).ball(0.42, 'plaster', M, 0, 7.12, 0.08, { sx: 0.82, sy: 1.1, sz: 0.92 }, 3);
  w.slab([[-0.05, -0.12], [0.05, -0.12], [0.03, 0.12], [-0.03, 0.12]], 0.14, 'plaster', M, 0, 7.1, 0.46, { dirt: 0 });
  for (const q of [-1, 1]) {
    w.ball(0.055, 'plaster', 0x9a9080, q * 0.14, 7.2, 0.4, { sy: 0.45 }, 1).tube([[q * 0.05, 7.28, 0.46], [q * 0.15, 7.32, 0.44], [q * 0.25, 7.26, 0.36]], 0.022, 'plaster', 0xd8cdb8, 5, 4);
    for (let i = 0; i < 4; i++) w.tube([[q * 0.06, 7.58 - i * 0.02, 0.1 - i * 0.1], [q * (0.4 + i * 0.03), 7.3, 0.02 - i * 0.12], [q * (0.42 - i * 0.05), 6.7, -0.16 - i * 0.09], [q * (0.34 - i * 0.08), 5.9 - i * 0.2, -0.4]], [0.13, 0.05], 'plaster', 0xe6dcc6, 10, 6);
  }
  w.ball(0.045, 'plaster', 0xc8a898, 0, 6.92, 0.44, { sx: 1.9, sy: 0.6 }, 1);
  w.torus(0.62, 0.05, 'metal', C.gold, 0, 7.75, -0.12, { rx: HALF - 0.25, seg: 32 }).torus(0.5, 0.02, 'glow', 0xfff0b8, 0, 7.75, -0.12, { rx: HALF - 0.25, seg: 32 });
  // left hand blesses the square, right hand raises a star
  w.tube([[-0.78, 6.12, 0], [-1.2, 5.3, 0.3], [-1.55, 4.75, 0.95]], [0.22, 0.12], 'plaster', M, 10, 8).ball(0.15, 'plaster', M, -1.6, 4.72, 1.08, { sz: 1.4, sy: 0.6 }, 2);
  w.tube([[0.78, 6.12, 0], [1.32, 6.7, 0.3], [1.38, 7.9, 0.42]], [0.22, 0.11], 'plaster', M, 10, 8).ball(0.15, 'plaster', M, 1.38, 8.02, 0.42, {}, 2);
  for (const [x, y, z] of [[-1.2, 5.3, 0.3], [1.32, 6.7, 0.3]] as V3[]) w.tube([[x * 0.75, y + (x < 0 ? 0.5 : -0.4), 0.1], [x, y, z], [x * 1.04, y - 0.9, z - 0.1]], [0.3, 0.16], 'plaster', 0xe9e2d2, 8, 7);
  const star = Array.from({ length: 16 }, (_, i): [number, number] => { const a = (i / 16) * TAU; const r = i % 2 ? 0.2 : i % 4 ? 0.42 : 0.72; return [Math.sin(a) * r, Math.cos(a) * r]; });
  w.slab(star, 0.12, 'glow', 0xffe9a8, 1.38, 8.75, 0.42).light(1.38, 8.75, 1.2, 0xffe2a0);
  for (const q of [-1, 1]) w.at(q * 0.3, 5.75, -0.42, q * -0.16, () => wing(w, q));
}

const angelStatue: Draw = (w) => {
  // octagonal steps, a drum with laurel and four little fountains of stone
  for (const [r, y, h] of [[5.0, 0, 0.22], [4.5, 0.22, 0.22], [4.0, 0.44, 0.24]]) w.cyl(r, r + 0.08, h, 'stone', y ? C.trim : C.dark, 0, y, 0, 8, { ry: Math.PI / 8 });
  w.lathe([[3.3, 0], [3.3, 0.3], [2.9, 0.5], [2.75, 0.8], [2.7, 2.1], [2.95, 2.3], [3.05, 2.6], [2.7, 2.75], [2.3, 2.9], [2.2, 3.3], [1.9, 3.36], [0.01, 3.36]], 'stone', C.trim, 0, 0.68, 0, 32);
  w.torus(2.76, 0.1, 'metal', C.gold, 0, 2.62, 0, { rx: HALF, seg: 40 }).torus(2.8, 0.07, 'metal', C.gold, 0, 1.44, 0, { rx: HALF, seg: 40 });
  w.on('detail', () => {
    ring(24, 2.78, (x, z, i, ry) => w.at(x, 2.04, z, ry, () => { for (const q of [-1, 1]) w.ball(0.15, 'metal', C.gold, q * 0.13, (i % 2) * 0.05, 0, { sy: 0.45, sz: 0.4, rz: q * 0.7 }, 1); }));
    ring(8, 2.85, (x, z, _i, ry) => w.at(x, 0.95, z, ry, () => { w.box(0.5, 2.1, 0.3, 'stone', C.stone, 0, 0.1, 0, 0, { dirt: 0 }).ball(0.24, 'stone', C.trim, 0, 2.36, 0.06, {}, 2); }), Math.PI / 8);
  });
  w.at(0, 3.95, 0, 0, () => angel(w));
  // the respawn shrine: a scallop of stone that cradles the mana crystal
  w.at(0, 0, 4.3, 0, () => {
    w.lathe([[1.1, 0], [1.1, 0.24], [0.62, 0.42], [0.42, 0.7], [0.62, 0.98], [0.98, 1.14], [1.02, 1.26], [0.7, 1.2], [0.01, 1.12]], 'stone', C.trim, 0, 0.2, 0, 20);
    w.torus(0.84, 0.05, 'glow', 0x7af0ff, 0, 1.44, 0, { rx: HALF });
    ring(5, 0.94, (x, z, _i, ry) => w.at(x, 1.3, z, ry, () => w.tube([[0, 0, 0], [0, 0.7, 0.24], [0, 1.4, 0.02]], [0.1, 0.02], 'metal', C.gold, 6, 5)), HALF + Math.PI / 5);
  });
  ring(4, 7.2, (x, z, i) => w.at(x, 0.02, z, 0, () => tubTree(w, 3.1, i * 5, true)), Math.PI / 4);
};

const roundaboutFountain: Draw = (w) => {
  // eight-lobed basin, two shells, a finial of dolphins
  w.lathe([[5.5, 0], [5.5, 0.22], [4.95, 0.3], [4.85, 0.8], [5.05, 0.96], [5.05, 1.12], [4.6, 1.12], [4.5, 0.4], [0.01, 0.4]], 'stone', C.trim, 0, 0, 0, 40);
  w.cyl(4.55, 4.55, 0.05, 'water', C.water, 0, 0.82, 0, 40);
  w.lathe([[1.5, 0], [1.2, 0.5], [0.7, 0.9], [0.6, 1.7], [0.9, 2], [2.3, 2.5], [2.55, 2.75], [2.35, 2.78], [0.01, 2.5]], 'stone', C.stone, 0, 0.4, 0, 28).cyl(2.2, 2.2, 0.05, 'water', C.water, 0, 3.05, 0, 28);
  w.lathe([[0.6, 0], [0.34, 0.4], [0.3, 1.1], [0.5, 1.3], [1.2, 1.6], [1.32, 1.76], [1.16, 1.78], [0.01, 1.6]], 'stone', C.trim, 0, 2.95, 0, 24).cyl(1.1, 1.1, 0.05, 'water', C.water, 0, 4.62, 0, 20);
  w.lathe([[0.3, 0], [0.42, 0.24], [0.16, 0.5], [0.3, 0.8], [0.02, 1.4]], 'metal', C.gold, 0, 4.6, 0, 12);
  ring(4, 1.42, (x, z, _i, ry) => w.at(x, 0.8, z, ry, () => {
    w.tube([[0, 1.5, -0.4], [0, 1.1, 0.3], [0, 0.42, 0.55], [0, 0.2, 1.05]], [0.12, 0.3], 'metal', 0x6f9c8c, 12, 8).ball(0.32, 'metal', 0x6f9c8c, 0, 0.26, 1.15, { sz: 1.35, sy: 0.8 }, 2);
    for (const q of [-1, 1]) w.slab([[0, 0], [0.42, 0.24], [0.1, 0.3]], 0.05, 'metal', 0x6f9c8c, q * 0.06, 1.46, -0.44, { ry: q > 0 ? 0 : Math.PI, dirt: 0 });
    w.tube([[0, 0.3, 1.5], [0, 0.7, 2.1], [0, 0.05, 2.9]], [0.05, 0.12], 'ice', C.spray, 8, 6);
  }), Math.PI / 4);
  w.on('detail', () => {
    ring(16, 2.42, (x, z, _i, ry) => w.at(x, 3.1, z, ry, () => w.tube([[0, 0, 0], [0, -0.3, 0.24], [0, -2.2, 0.5]], [0.04, 0.1], 'ice', C.spray, 6, 5)));
    ring(10, 1.24, (x, z, _i, ry) => w.at(x, 4.66, z, ry, () => w.tube([[0, 0, 0], [0, -0.2, 0.2], [0, -1.56, 0.42]], [0.03, 0.08], 'ice', C.spray, 6, 5)));
    ring(16, 4.92, (x, z, _i, ry) => w.ball(0.17, 'metal', C.gold, x, 0.62, z, { ry, sz: 0.5 }, 1));
    ring(6, 1.0, (x, z, _i, ry) => w.at(x * 0.15, 5.7, z * 0.15, ry, () => w.tube([[0, 0, 0], [0, 0.5, 0.35], [0, -0.9, 0.85]], [0.03, 0.08], 'ice', C.spray, 7, 5)));
  });
  for (let i = 0; i < 4; i++) w.at(0, 0, 0, (i + 0.5) * HALF, () => { w.at(0, 0.02, 7.9, 0, () => flowers(w, 4.6, 1.3, [0xe8566e, 0xffd24a, 0xfaf4ea], i)); hedge(w, -2.5, 8.8, 2.5, 8.8, 0.7, 0.5); });
};

// ------------------------------------------------------------------------------------------------ castle

const FLAG = 0x7a3fb0;

const castleKeep: Draw = (w) => {
  const front = -4; // plane of the facade
  // ---- palace block: 44 x 24, eaves at 21 m
  w.at(0, 0, -16, 0, () => {
    w.box(45.4, 2.2, 25.4, 'stone', C.dark, 0, -0.8, 0).box(44, 21, 24, 'stone', C.stone);
    for (const y of [1.6, 10.6, 20.4]) band(w, 44, 24, y, 0.5, 0.35);
    quoins(w, 44, 24, 2.2, 20);
    // buttresses with pinnacles between tall windows, front and back
    for (const s of [-1, 1]) w.at(0, 0, s * 12, s > 0 ? 0 : Math.PI, () => {
      for (let i = 0; i < 8; i++) {
        const x = -19.25 + i * 5.5;
        if (s > 0 && Math.abs(x) < 6) continue;
        w.box(1.1, 13, 1.5, 'stone', C.trim, x, 0, 0.4).box(0.86, 6.6, 0.9, 'stone', C.trim, x, 13, 0.2, 0, { dirt: 0 });
        w.cone(0.72, 2.4, 'roof', C.violet, x, 20.9, 0.4, 4, { ry: Math.PI / 4 });
      }
      for (let i = 0; i < 7; i++) {
        const x = -16.5 + i * 5.5;
        if (s > 0 && Math.abs(x) < 5) continue;
        w.at(x, 3.2, 0.02, 0, () => archWindow(w, 1.9, 5.8)).at(x, 12.4, 0.02, 0, () => archWindow(w, 1.9, 6.4));
        w.on('detail', () => w.torus(0.5, 0.12, 'stone', C.trim, x, 19.3, 0.1).cyl(0.46, 0.46, 0.12, 'glow', C.glow, x, 19.3, 0, 16, { rx: HALF }));
      }
    });
    for (const s of [-1, 1]) w.at(s * 22, 0, 0, s * HALF, () => { for (const x of [-2.6, 2.6]) w.at(x, 12.4, 0.02, 0, () => archWindow(w, 1.8, 6)); });
    w.at(0, 21, 0, 0, () => longRoof(w, 44, 24, 13, C.violet, { over: 0.9, trim: C.gold, trimSlot: 'metal' }));
    for (const s of [-1, 1]) w.at(s * 22.3, 24.2, 0, s * HALF, () => { w.cyl(1.9, 1.9, 0.2, 'glow', C.glow, 0, 2, 0, 24, { rx: HALF }).torus(2, 0.26, 'stone', C.trim, 0, 2, 0.16); for (let i = 0; i < 4; i++) w.box(0.14, 3.8, 0.16, 'stone', C.trim, Math.sin((i / 4) * Math.PI) * 1.9, 2 - Math.cos((i / 4) * Math.PI) * 1.9, 0.2, 0, { rz: (i / 4) * Math.PI, dirt: 0 }); });
    for (const s of [-1, 1]) for (const x of [-17, -12.6, 12.6, 17]) w.at(x, 23.2, s * 10.4, s > 0 ? 0 : Math.PI, () => dormer(w, 2.1, C.violet));
    // ---- the upper keep and the hero spire that rises through it
    w.box(22, 13, 17, 'stone', C.stone, 0, 21, 0, 0, { dirt: 0 });
    for (const y of [27.4, 33.6]) band(w, 22, 17, y, 0.45, 0.35);
    quoins(w, 22, 17, 21.5, 33.4);
    for (const s of [-1, 1]) for (const x of [-7.8, -4.4, 0, 4.4, 7.8]) w.at(x, 28.2, s * 8.52, s > 0 ? 0 : Math.PI, () => archWindow(w, 1.5, 4.6));
    w.at(0, 34, 0, 0, () => steepHip(w, 22, 17, 12, C.violet, 0.9, 0.36));
    for (const s of [-1, 1]) for (const x of [-6, 0, 6]) w.at(x, 35.6, s * 7.4, s > 0 ? 0 : Math.PI, () => dormer(w, 1.7, C.violet));
    w.lathe([[5.4, 30], [5.1, 46], [5.3, 46.4], [6.4, 48.2], [6.4, 49.4]], 'stone', C.stone, 0, 0, 0, 24, { dirt: 0 });
    ring(20, 6.2, (x, z, _i, ry) => w.box(1.1, 0.9, 0.5, 'stone', C.stone, x, 49.4, z, ry, { dirt: 0 }));
    ring(20, 5.9, (x, z, _i, ry) => w.box(0.42, 1.1, 0.8, 'stone', C.trim, x, 47, z, ry, { dirt: 0 }));
    ring(8, 5.06, (x, z, _i, ry) => w.at(x, 41, z, ry, () => archWindow(w, 1.05, 3.8)), Math.PI / 8);
    w.lathe([[4.5, 0], [4.4, 5.6], [4.9, 6], [4.9, 6.5], [4.3, 6.5]], 'stone', C.stone, 0, 49.2, 0, 20, { dirt: 0 });
    ring(10, 4.42, (x, z, _i, ry) => w.at(x, 50.4, z, ry, () => archWindow(w, 1.15, 4)));
    ring(4, 6.3, (x, z) => w.at(x, 45.6, z, 0, () => { w.lathe([[0.1, 0], [1, 2], [1, 6.2], [1.2, 6.5]], 'stone', C.stone, 0, 0, 0, 12, { dirt: 0 }); ring(4, 0.98, (a, b, _i, ry) => w.box(0.34, 1.5, 0.12, 'glow', C.glow, a, 3.6, b, ry)); w.at(0, 6.4, 0, 0, () => coneRoof(w, 1.05, 5, C.slate, 12)); }), Math.PI / 4);
    w.at(0, 55.7, 0, 0, () => coneRoof(w, 4.8, 15, C.violet, 20, FLAG));
  });
  // ---- turrets of different heights around the block
  const towers: Array<[x: number, z: number, r: number, h: number, roof: number, color: number]> = [
    [-22.6, -27, 4.1, 32, 12, C.violet], [22.6, -27, 4.1, 30, 11.5, C.slate], [-22.6, -5, 3.9, 28, 11, C.violet], [22.6, -5, 3.8, 25, 10.5, C.violet],
    [-11.6, -26.6, 3, 41, 11, C.slate], [11.6, -26.6, 3, 43, 11.5, C.violet], [-8.6, -4.6, 2.7, 34, 10, C.violet], [8.6, -4.6, 2.7, 34, 10, C.violet],
  ];
  for (const [i, [x, z, r, h, roof, color]] of towers.entries()) w.at(x, 0, z, i, () => turret(w, r, h, roof, color, { flag: i % 3 === 0 ? FLAG : 0 }));
  // ---- the porch: deep arch, balcony of the lord, rose window
  w.at(0, 0, front, 0, () => {
    w.box(12.4, 12.6, 3.4, 'stone', C.stone, 0, -0.6, 1.6);
    w.at(0, 0.6, 3.34, 0, () => portal(w, 4.6, 7.4));
    for (const s of [-1, 1]) for (const q of [4, 5.4]) column(w, s * q, 0, 3.7, 0.42, 9.4);
    band(w, 12.6, 3.6, 0, 0.1, 0.1);
    w.box(13.6, 1, 5, 'stone', C.trim, 0, 9.4, 2, 0, { dirt: 0 });
    for (let i = 0; i <= 14; i++) w.lathe([[0.16, 0], [0.09, 0.2], [0.19, 0.55], [0.09, 0.9], [0.15, 1]], 'stone', C.trim, -6.3 + i * 0.9, 10.4, 4.2, 8, { dirt: 0 });
    w.box(13.4, 0.2, 0.42, 'stone', C.trim, 0, 11.4, 4.2, 0, { dirt: 0 });
    for (const s of [-1, 1]) w.box(0.42, 0.2, 4, 'stone', C.trim, s * 6.5, 11.4, 2.2, 0, { dirt: 0 });
    w.at(0, 11.4, 0.1, 0, () => { w.cyl(2.9, 2.9, 0.2, 'glow', C.glow, 0, 4, 0, 32, { rx: HALF }).torus(3.05, 0.34, 'stone', C.trim, 0, 4, 0.2, { seg: 36 }).torus(1.1, 0.13, 'stone', C.trim, 0, 4, 0.24); ring(12, 1.95, (x, y) => w.box(0.13, 1.9, 0.2, 'stone', C.trim, x * 0.56, 4 + y * 0.56, 0.24, 0, { rz: Math.atan2(-x, y), dirt: 0 })); ring(12, 2.28, (x, y) => w.torus(0.46, 0.08, 'stone', C.trim, x, 4 + y, 0.24, { seg: 12 }), Math.PI / 12); });
    for (const s of [-1, 1]) w.at(s * 4.7, 9.2, 4.6, 0, () => banner(w, 1.7, 6.6, FLAG));
    for (let i = 0; i < 4; i++) w.box(11 + i * 1.6, 0.2, 1.4, 'stone', i % 2 ? C.dark : C.trim, 0, 0.52 - i * 0.18, 4.6 + i * 0.8, 0, { dirt: 0 });
  });
  // ---- unfinished east wing: walls of uneven height under scaffolds, a hoist, blocks waiting to be laid
  w.at(30, 0, -15, 0, () => {
    const course = (x: number, z: number, ry: number, L: number, seed: number): Writer => w.at(x, 0, z, ry, () => {
      const n = Math.round(L / 1.4);
      for (let i = 0; i < n; i++) {
        const h = 8 + 4.5 * hash(seed + i * 0.37) + (i / n) * 3.5 * (seed % 2 ? 1 : -1);
        const x0 = -L / 2 + ((i + 0.5) * L) / n;
        w.box(L / n + 0.02, Math.round(h / 0.7) * 0.7 + 0.6, 1.1, 'stone', C.stone, x0, -0.6, 0);
      }
    });
    course(0, 8.4, 0, 13, 1);
    course(6.4, 0, HALF, 16, 4);
    course(0, -8.4, 0, 13, 3);
    for (const x of [-3.4, 1.4]) w.at(x, 1.6, 8.98, 0, () => { w.shape(archFrame(1.7, 5, 0.32), 0.5, 'stone', C.trim); w.box(1.7, 4.7, 0.1, 'cloth', 0x2c2a30); });
    w.box(12.4, 0.2, 16, 'wood', C.oak, 0, 6.2, 0);
    w.at(0, 0, 9.6, 0, () => scaffold(w, 13.4, 13));
    w.at(7.5, 0, 0, HALF, () => scaffold(w, 16, 12.4));
    w.at(3.4, 6.4, 3, 0.4, () => { w.box(0.34, 9.5, 0.34, 'wood', C.wood).box(7, 0.3, 0.3, 'wood', C.wood, 2, 9.2, 0, 0, { rz: 0.08 }).box(0.2, 4, 0.2, 'wood', C.oak, 1.3, 6.6, 0, 0, { rz: -0.72 }); w.cyl(0.03, 0.03, 4.4, 'wood', 0xc0a878, 5.2, 5, 0, 5).box(1, 0.7, 0.7, 'stone', C.trim, 5.2, 4.3, 0); });
    w.on('detail', () => {
      for (let i = 0; i < 16; i++) w.box(1.1, 0.6, 0.7, 'stone', i % 3 ? C.stone : C.trim, -5.4 + (i % 4) * 1.2, Math.floor(i / 8) * 0.6, 13.4 + (Math.floor(i / 4) % 2) * 0.85, (hash(i) - 0.5) * 0.16);
      for (let i = 0; i < 7; i++) w.box(5, 0.16, 0.3, 'wood', i % 2 ? C.oak : C.wood, 3.4, (i % 3) * 0.17, 13 + Math.floor(i / 3) * 0.36, 0.05);
      crate(w, 0.9, 1.2, 0, 15, 0.3);
      barrel(w, 0.2, 0, 15.2, 1, true);
    });
  });
  // ---- forecourt
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++) w.at(s * 8.4, 0.05, 10 + i * 10, 0, () => tubTree(w, 3.8, i + s));
    for (let i = 0; i < 2; i++) w.at(s * 17, 0.05, 16 + i * 14, 0, () => {
      flowers(w, 9, 6, i ? [0x9a6ed8, 0xf5f0e6, 0x7a4fc0] : [0xe8566e, 0xffd24a, 0xf5f0e6], i * 9 + s);
      for (const q of [-1, 1]) { hedge(w, -5, q * 3.6, 5, q * 3.6, 0.65); hedge(w, q * 5, -3.6, q * 5, 3.6, 0.65); }
    });
    for (let i = 0; i < 3; i++) w.at(s * 6.6, 0, 14 + i * 12, s * -HALF, () => { w.cyl(0.09, 0.15, 7.4, 'wood', C.wood).ball(0.22, 'metal', C.gold, 0, 7.5, 0, {}, 1); w.at(0, 7, 0.06, 0, () => banner(w, 1.3, 3.8, i % 2 ? 0x2f5f9a : FLAG)); });
  }
  // ---- gatehouse over the ramp and round towers along the terrace wall (their feet stand 13.5 m lower)
  for (const s of [-1, 1]) w.at(s * 11.8, 0, 52, 0, () => turret(w, 3.1, 15.5, 8.5, C.violet, { foot: 13.6, flag: FLAG }));
  const arch = new THREE.Shape();
  arch.moveTo(-9.4, 0);
  arch.lineTo(-8.3, 0);
  arch.lineTo(-8.3, 4);
  arch.absellipse(0, 4, 8.3, 5.2, Math.PI, 0, true);
  arch.lineTo(8.3, 0);
  arch.lineTo(9.4, 0);
  arch.lineTo(9.4, 12.4);
  arch.lineTo(-9.4, 12.4);
  arch.closePath();
  w.shape(arch, 3.4, 'stone', C.stone, 0, 0, 52, { curve: 20 });
  w.at(0, 12.2, 52, 0, () => crenels(w, 18.6, 3.6, 0));
  for (const s of [-1, 1]) w.at(s * 5.6, 11.4, 53.8, 0, () => banner(w, 1.5, 3.4, FLAG));
  w.slab([[-1.3, 2.2], [1.3, 2.2], [1.3, 0.8], [0, -0.6], [-1.3, 0.8]], 0.3, 'metal', C.gold, 0, 9.8, 53.8, { dirt: 0 }).slab([[-1, 1.95], [1, 1.95], [1, 0.9], [0, -0.2], [-1, 0.9]], 0.36, 'cloth', FLAG, 0, 9.8, 53.82, { dirt: 0 });
  for (let i = 1; i < 8; i++) if (i !== 4) w.at(Math.sin((i / 8) * TAU + Math.PI) * -60, 0, Math.cos((i / 8) * TAU + Math.PI) * -60, i, () => turret(w, 3, 7.4, 6.5, i % 2 ? C.slate : C.violet, { foot: 13.6 }));
};

/** Sky vine: three stems wound around each other, thorns, tendrils and leaves as large as sails. */
const beanstalk: Draw = (w, lm) => {
  const H = lm.height ?? 150;
  const r = new SeededRNG(Math.round(H * 7));
  const path = (t: number, k: number): V3 => {
    const a = t * Math.PI * 5 + lm.rotationY + (k * TAU) / 3;
    const wide = 2.4 + Math.sin(t * Math.PI) * 3.2;
    const twist = 1.5 * (1 - t * 0.75);
    const b = t * 34 + (k * TAU) / 3;
    return [Math.cos(t * Math.PI * 5 + lm.rotationY) * wide + Math.cos(b) * twist + Math.cos(a) * 0.2, t * H - 1, Math.sin(t * Math.PI * 5 + lm.rotationY) * wide + Math.sin(b) * twist];
  };
  const green = [0x4f8a3c, 0x5c9644, 0x447a38];
  for (let k = 0; k < 3; k++) w.tube(Array.from({ length: 61 }, (_, i) => path(i / 60, k)), [1.25 - k * 0.16, 0.22], 'cloth', green[k], 96, 7);
  const leaf = (x: number, y: number, z: number, yaw: number, L: number, droop: number, tone: number): void => {
    w.at(x, y, z, yaw, () => {
      w.surface(6, 6, (u, v) => {
        const half = L * 0.4 * Math.sin(Math.min(1, v * 1.25) * Math.PI * (v < 0.8 ? 0.62 : 0.62)) ** 0.8 * (1 - v ** 3.2);
        const s = u * 2 - 1;
        return [s * half, L * (0.34 * v - droop * v * v) + Math.abs(s) * half * 0.36 + Math.sin(v * 14 + Math.abs(s) * 3) * 0.05 * L * 0.12, v * L];
      }, 'cloth', tone, { tint: (u, v) => (Math.abs(u - 0.5) < 0.07 ? 1.35 : 0.86 + 0.16 * Math.sin(v * 26 + Math.abs(u - 0.5) * 9)) });
      w.tube([[0, 0, -0.6], [0, L * 0.09, L * 0.3], [0, L * (0.2 - droop * 0.42), L * 0.65]], [L * 0.03, L * 0.008], 'cloth', 0x7fae54, 6, 5);
    });
  };
  const n = Math.round(H / 3.6);
  for (let i = 0; i < n; i++) {
    const t = 0.05 + (i / n) * 0.93;
    const [x, y, z] = path(t, i % 3);
    leaf(x, y, z, i * 2.4 + r.range(-0.4, 0.4), (12 - 5.5 * t) * r.range(0.75, 1.15), r.range(0.5, 0.8), r.pick([0x6fae4a, 0x5f9f44, 0x7dba52, 0x558f3e]));
  }
  for (let i = 0; i < Math.round(H / 9); i++) {
    const [x, y, z] = path(0.08 + (i / (H / 9)) * 0.85, (i + 1) % 3);
    const a = r.range(0, TAU);
    w.tube(Array.from({ length: 16 }, (_, k): V3 => { const s = k / 15; const c = 0.9 * (1 - s) + 0.2; return [x + Math.cos(a) * s * 4 + Math.cos(s * 16) * c * s, y + s * 1.6 - s * s * 2.6, z + Math.sin(a) * s * 4 + Math.sin(s * 16) * c * s]; }), [0.14, 0.03], 'cloth', 0x86b85a, 26, 4);
  }
  w.on('detail', () => {
    for (let i = 0; i < 40; i++) { const [x, y, z] = path(0.01 + i * 0.006, i % 3); w.cone(0.2, 1, 'wood', 0x6a7a3c, x, y, z, 5, { rx: Math.cos(i * 2) * 1.4, rz: Math.sin(i * 2) * 1.4 }); }
  });
  // roots that broke through the ground
  ring(9, 1, (x, z, i) => { const q = 7 + hash(i + H) * 5; w.tube([[x * 0.8, 5.4, z * 0.8], [x * 2.6, 2.1, z * 2.6], [x * q * 0.6, 0.8, z * q * 0.6 + 0.8], [x * q, -0.9, z * q]], [1, 0.24], 'wood', 0x6f7a42, 14, 7); });
  for (let i = 0; i < 9; i++) { const a = i * 2.4; const q = 5 + hash(i) * 5; w.rock(0.7 + hash(i + 3) * 1.2, 0.8 + hash(i) * 1.1, 'rock', 0x8c8474, Math.cos(a) * q, -0.2, Math.sin(a) * q, i, { detail: 2 }); }
};

// ------------------------------------------------------------------------------------------------ towers

const clockTower: Draw = (w, lm) => {
  const H = lm.height ?? 30;
  const id = Number(lm.id.slice(-1));
  const W = 6;
  const roof = [C.violet, C.terracotta, C.copper][id % 3];
  const body = H - 5.6; // floor of the belfry
  w.box(W + 1.3, 1.6, W + 1.3, 'stone', C.dark, 0, -0.6, 0).box(W + 0.7, 3.6, W + 0.7, 'stone', C.stone, 0, 0, 0).box(W, body, W, 'stone', C.stone);
  band(w, W + 0.7, W + 0.7, 3.5, 0.34, 0.22);
  for (const t of [0.36, 0.62]) band(w, W, W, body * t, 0.34, 0.24);
  band(w, W, W, body - 0.2, 0.5, 0.55);
  quoins(w, W, W, 4, body - 0.6);
  w.at(0, 0, W / 2 + 0.36, 0, () => portal(w, 1.7, 2.9));
  for (let i = 0; i < 4; i++) w.at(0, 0, 0, i * HALF, () => {
    w.at(0, body * 0.8, W / 2 + 0.06, 0, () => clockFace(w, 1.85, id));
    w.on('detail', () => {
      w.at(0, body * 0.4, W / 2 + 0.02, 0, () => archWindow(w, 1, Math.min(3.4, body * 0.15)));
      if (i) w.at(0, 1.2, W / 2 + 0.36, 0, () => archWindow(w, 0.8, 1.6));
      for (let k = 0; k < 7; k++) w.box(0.34, 0.5, 0.6, 'stone', C.trim, -W / 2 + ((k + 0.5) * W) / 7, body - 0.95, W / 2 + 0.24, 0, { dirt: 0 });
      // balustrade of the belfry
      for (let k = 0; k < 9; k++) w.cyl(0.07, 0.1, 0.8, 'stone', C.trim, -2.4 + k * 0.6, body + 0.3, W / 2 + 0.1, 6, { dirt: 0 });
      w.box(5.6, 0.16, 0.3, 'stone', C.trim, 0, body + 1.08, W / 2 + 0.1, 0, { dirt: 0 });
    });
    // open arches on four piers
    const s = new THREE.Shape();
    s.moveTo(-W / 2, 0);
    s.lineTo(-1.6, 0);
    s.lineTo(-1.6, 2.6);
    s.absarc(0, 2.6, 1.6, Math.PI, 0, true);
    s.lineTo(1.6, 0);
    s.lineTo(W / 2, 0);
    s.lineTo(W / 2, 5.2);
    s.lineTo(-W / 2, 5.2);
    s.closePath();
    w.shape(s, 0.7, 'stone', C.stone, 0, body + 0.2, W / 2 - 0.35, { dirt: 0 });
    w.at(0, body + 0.2, W / 2 + 0.02, 0, () => w.shape(archFrame(3.2, 4.2, 0.24), 0.2, 'stone', C.trim, 0, 0, 0, { dirt: 0 }));
  });
  // the bell in its yoke
  w.lathe([[0.95, 0], [0.86, 0.14], [0.66, 0.6], [0.56, 1.1], [0.4, 1.36], [0.01, 1.44]], 'metal', 0xb8863a, 0, body + 1.9, 0, 18).ball(0.17, 'metal', C.iron, 0, body + 1.85, 0, {}, 1).box(W - 0.8, 0.3, 0.3, 'wood', C.wood, 0, body + 3.4, 0);
  band(w, W, W, H - 0.4, 0.5, 0.5);
  w.at(0, H, 0, 0, () => {
    if (id % 3 === 1) {
      steepHip(w, W, W, 8.6, roof, 0.6, 0.05);
      for (let i = 0; i < 4; i++) w.at(0, 0, 0, i * HALF, () => w.at(0, 1, W / 2 - 0.1, 0, () => dormer(w, 1.1, roof)));
    } else if (id % 3 === 2) {
      w.lathe([[4.3, 0], [4.35, 0.3], [3.7, 1], [3.1, 2.2], [2.5, 3.2], [1.5, 3.8]], 'roof', roof, 0, 0, 0, 8, { flat: true, dirt: 0, ry: Math.PI / 8 });
      ring(8, 1.2, (x, z) => w.cyl(0.1, 0.12, 1.9, 'stone', C.trim, x, 3.7, z, 6));
      w.at(0, 5.5, 0, 0, () => coneRoof(w, 1.35, 5, roof, 8));
    } else w.at(0, 0, 0, Math.PI / 8, () => coneRoof(w, 3.6, 10.5, roof, 8, id > 4 ? FLAG : 0));
    ring(4, W * 0.7, (x, z) => w.lathe([[0.42, 0], [0.34, 0.3], [0.34, 1.2], [0.5, 1.36], [0.5, 1.56], [0.02, 3.2]], 'stone', C.trim, x, 0, z, 8, { dirt: 0 }), Math.PI / 4);
  });
};

// ------------------------------------------------------------------------------------------------ civic buildings

const glassHall: Draw = (w, lm) => {
  const [W, D] = [(lm.width ?? 18) - 0.6, (lm.depth ?? 24) - 0.6];
  const GLASS = 0x9fd0de;
  const FRAME = 0xe9efe8;
  const eave = 5.6;
  const R = W / 2;
  const rise = 6.2;
  const arch = (a: number, k = 1): [number, number] => [Math.cos(a) * R * k, eave + Math.sin(a) * rise * k];
  w.box(W + 0.5, 1.7, D + 0.5, 'stone', C.dark, 0, -0.7, 0).box(W + 0.7, 0.2, D + 0.7, 'stone', C.trim, 0, 1, 0);
  w.box(W - 0.3, eave - 1, D - 0.3, 'water', GLASS, 0, 1, 0, 0, { dirt: 0 });
  // vault of glass: curved sheets, ribs, purlins and a ridge lantern
  w.surface(24, 1, (u, v) => { const [x, y] = arch(u * Math.PI, 0.99); return [x, y, (0.5 - v) * (D - 0.2)]; }, 'water', GLASS, { tint: (u) => 0.82 + 0.26 * Math.sin(u * Math.PI) });
  // panes catch the sky differently
  w.on('detail', () => {
    for (let i = 0; i < 16; i++) for (let k = 0; k < 10; k++) {
      const c = new THREE.Color(0xb9e2ea).multiplyScalar(0.62 + 0.62 * hash(i * 7 + k * 3.3)).getHex();
      const z = D / 2 - ((i + 0.5) * D) / 16;
      const [a, b] = [arch((k / 10) * Math.PI, 0.996), arch(((k + 1) / 10) * Math.PI, 0.996)];
      w.box(Math.hypot(b[0] - a[0], b[1] - a[1]) - 0.1, 0.05, D / 16 - 0.14, 'water', c, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, z, 0, { rz: Math.atan2(b[1] - a[1], b[0] - a[0]), dirt: 0 });
      if (k < 3) for (const s of [-1, 1]) w.box(0.05, 1.25, D / 16 - 0.16, 'water', c, s * (R - 0.13), 1.12 + k * 1.45, z, 0, { dirt: 0 });
    }
  });
  const bays = 8;
  for (let i = 0; i <= bays; i++) {
    const z = -D / 2 + (i * D) / bays;
    w.tube(Array.from({ length: 17 }, (_, k): V3 => { const [x, y] = arch((k / 16) * Math.PI); return [x, y, z]; }), i % 4 ? 0.1 : 0.17, 'metal', FRAME, 24, 5);
    for (const s of [-1, 1]) w.box(0.3, eave, 0.36, 'stone', C.trim, s * R, 0, z, 0, { dirt: 0 }).lathe([[0.2, 0], [0.3, 0.2], [0.12, 0.5], [0.02, 1.1]], 'metal', C.gold, s * (R + 0.02), eave + 0.3, z, 8);
  }
  for (let k = 1; k < 10; k++) { const [x, y] = arch((k / 10) * Math.PI); w.box(0.08, 0.1, D, 'metal', FRAME, x, y - 0.02, 0, 0, { dirt: 0 }); }
  for (const s of [-1, 1]) {
    w.box(0.4, 0.3, D + 0.4, 'metal', FRAME, s * R, eave, 0, 0, { dirt: 0 });
    for (const y of [2.4, 3.8]) w.box(0.1, 0.09, D, 'metal', FRAME, s * (R - 0.12), y, 0, 0, { dirt: 0 });
    for (let i = 0; i < bays * 3; i++) w.box(0.09, eave - 1.1, 0.07, 'metal', FRAME, s * (R - 0.12), 1.1, -D / 2 + ((i + 0.5) * D) / (bays * 3), 0, { dirt: 0 });
  }
  w.box(1.8, 0.9, D * 0.86, 'water', GLASS, 0, eave + rise - 0.1, 0, 0, { dirt: 0 });
  w.at(0, eave + rise + 0.8, 0, HALF, () => longRoof(w, D * 0.88, 2, 0.8, C.copper, { over: 0.2, trimSlot: 'metal', trim: FRAME }));
  // both ends: fan of mullions, clock-like rose, portal
  for (const s of [-1, 1]) w.at(0, 0, (s * D) / 2, s > 0 ? 0 : Math.PI, () => {
    const fan = new THREE.Shape();
    fan.absellipse(0, 0, R, rise, 0, Math.PI, false);
    fan.closePath();
    w.shape(fan, 0.12, 'water', GLASS, 0, eave, -0.1, { dirt: 0 });
    for (let k = 1; k < 9; k++) { const a = (k / 9) * Math.PI; const [x, y] = arch(a); w.tube([[Math.cos(a) * 1.7, eave + Math.sin(a) * 1.7, 0.04], [x, y, 0.04]], 0.06, 'metal', FRAME, 2, 5); }
    w.tube(Array.from({ length: 13 }, (_, k): V3 => [Math.cos((k / 12) * Math.PI) * 1.7, eave + Math.sin((k / 12) * Math.PI) * 1.7, 0.06]), 0.1, 'metal', C.gold, 16, 5);
    w.tube(Array.from({ length: 13 }, (_, k): V3 => { const [x, y] = arch((k / 12) * Math.PI, 0.62); return [x, y - eave * -0.0, 0.06]; }), 0.06, 'metal', FRAME, 16, 5);
    w.box(W + 0.4, 0.34, 0.4, 'metal', FRAME, 0, eave, 0, 0, { dirt: 0 });
    // single panes in the fan and under it
    w.on('detail', () => {
      const pane = (i: number): number => new THREE.Color(0xc4e8ee).multiplyScalar(0.6 + 0.66 * hash(i * 5.7 + s)).getHex();
      for (let k = 0; k < 9; k++) for (const [r0, r1, q] of [[0.2, 0.61, 0], [0.63, 0.97, 1]]) {
        const [a0, a1] = [(k / 9) * Math.PI + 0.02, ((k + 1) / 9) * Math.PI - 0.02];
        w.slab([[a0, r0], [a0, r1], [a1, r1], [a1, r0]].map(([a, r]): [number, number] => [Math.cos(a) * R * r, Math.sin(a) * rise * r]), 0.05, 'water', pane(k * 2 + q), 0, eave, -0.02, { dirt: 0 });
      }
      for (let i = 0; i < 12; i++) for (let k = 0; k < 3; k++) { const x = -R + ((i + 0.5) * W) / 12; if (Math.abs(x) > 2.4) w.box(W / 12 - 0.12, 1.36, 0.05, 'water', pane(i * 3 + k + 40), x, 1.12 + k * 1.48, 0, 0, { dirt: 0 }); }
    });
    for (let i = 0; i < 13; i++) { const x = -R + (i * W) / 12; if (Math.abs(x) > 1.9) w.box(0.09, eave - 1, 0.1, 'metal', FRAME, x, 1, -0.04, 0, { dirt: 0 }); }
    w.box(5, 5.2, 0.7, 'stone', C.trim, 0, 0, -0.1);
    w.at(0, 0, 0.26, 0, () => portal(w, 2.4, 3.9, C.trim, 'stone', 0x3f6f68));
    for (const q of [-1, 1]) w.at(q * 4.4, 0, 0.9, 0, () => tubTree(w, 2.8, q + s * 3, true));
  });
  w.light(0, 3, D / 2 + 1.6);
};

const vaultBank: Draw = (w, lm) => {
  const [W, D] = [lm.width ?? 22, lm.depth ?? 26];
  const body = D - 6; // the portico takes the front six metres
  const H = 9.4;
  w.box(W, 1.5, D, 'stone', C.dark, 0, -0.5, 0);
  for (let i = 0; i < 5; i++) w.box(13 + i * 0.3, 0.2, 0.6 * (5 - i), 'stone', i % 2 ? C.trim : C.stone, 0, i * 0.2, D / 2 + 0.3 * (5 - i) - 0.1, 0, { dirt: 0 });
  w.at(0, 1, -3, 0, () => {
    w.box(W - 1, H, body, 'stone', C.stone);
    band(w, W - 1, body, 0.5, 0.5, 0.25);
    band(w, W - 1, body, H - 0.9, 0.5, 0.35);
    quoins(w, W - 1, body, 0.9, H - 1.4);
    for (const s of [-1, 1]) for (let i = 0; i < 4; i++) w.at((s * (W - 1)) / 2, 2.2, -body / 2 + 2.6 + i * 4.9, s * HALF, () => {
      archWindow(w, 1.5, 4.2);
      w.on('detail', () => { for (let k = -2; k <= 2; k++) w.cyl(0.035, 0.035, 3.7, 'metal', C.iron, k * 0.3, 0.1, 0.24, 5); });
      w.box(0.8, H - 1.6, 0.4, 'stone', C.trim, 2.45, -1.6, 0.1, 0, { dirt: 0 });
    });
  });
  // colonnade and pediment
  for (let i = 0; i < 6; i++) column(w, -8.6 + i * 3.44, 1, D / 2 - 1.3, 0.62, H - 0.2);
  for (const s of [-1, 1]) column(w, s * 8.6, 1, D / 2 - 4.6, 0.62, H - 0.2);
  w.box(W - 1.4, 1.2, 6.4, 'stone', C.trim, 0, H + 0.8, D / 2 - 3.2, 0, { dirt: 0 });
  w.on('detail', () => { for (let i = 0; i < 26; i++) w.box(0.36, 0.34, 0.5, 'stone', C.trim, -9.9 + i * 0.79, H + 1.94, D / 2 + 0.02, 0, { dirt: 0 }); });
  w.at(0, H + 2.3, -0.1, HALF, () => longRoof(w, D - 0.4, W - 1.2, 4, C.slate, { over: 0.5, gable: C.stone, trim: C.trim, trimSlot: 'stone' }));
  w.at(0, H + 3.7, D / 2 - 0.2, 0, () => {
    w.cyl(1.15, 1.15, 0.2, 'metal', C.gold, 0, 0, 0, 24, { rx: HALF }).torus(1.2, 0.12, 'metal', 0xc08a2c, 0, 0, 0.18);
    w.slab([[-0.2, -0.75], [0.2, -0.75], [0.2, -0.2], [0.55, 0.2], [0.4, 0.62], [0, 0.78], [-0.4, 0.62], [-0.55, 0.2], [-0.2, -0.2]], 0.12, 'metal', 0xb8842a, 0, 0, 0.24, { dirt: 0 });
    for (const s of [-1, 1]) w.tube([[s * 1.4, -0.7, 0.05], [s * 2.8, -0.3, 0.12], [s * 4.4, -0.95, 0.05], [s * 6, -0.9, 0.05]], [0.24, 0.08], 'stone', C.trim, 12, 6);
  });
  // the great round door of bronze
  w.at(0, 1, D / 2 - 5.9, 0, () => {
    w.cyl(3.4, 3.4, 0.4, 'stone', C.trim, 0, 3.6, 0, 40, { rx: HALF, dirt: 0 }).cyl(2.8, 2.8, 0.5, 'metal', 0xa87a3a, 0, 3.6, 0.06, 40, { rx: HALF }).torus(2.8, 0.24, 'metal', C.iron, 0, 3.6, 0.5, { seg: 40 }).torus(1.7, 0.1, 'metal', C.gold, 0, 3.6, 0.58, { seg: 32 });
    ring(16, 2.3, (x, y) => w.ball(0.15, 'metal', C.gold, x, 3.6 + y, 0.56, {}, 1));
    ring(3, 0.55, (x, y) => w.tube([[-x * 2, 3.6 - y * 2, 0.86], [x * 2, 3.6 + y * 2, 0.86]], 0.09, 'metal', C.iron, 2, 6));
    w.cyl(0.42, 0.42, 0.44, 'metal', C.gold, 0, 3.6, 0.56, 16, { rx: HALF });
    for (const s of [-1, 1]) { w.at(s * 6, 2.6, 0.1, 0, () => archWindow(w, 1.6, 4)); lantern(w, s * 4.1, 4, 0.3); }
  });
  // dome over the counting hall
  w.at(0, H + 4.9, -5, 0, () => {
    w.lathe([[4.1, -2.6], [4.1, 1.8], [4.5, 2], [4.5, 2.5], [3.9, 2.6]], 'stone', C.stone, 0, 0, 0, 28, { dirt: 0 });
    ring(10, 4.08, (x, z, _i, ry) => w.at(x, 0.1, z, ry, () => archWindow(w, 0.95, 1.6)));
    w.lathe([[4.1, 0], [3.95, 1], [3.4, 2.1], [2.4, 3.1], [1.1, 3.7], [0.8, 3.8]], 'metal', C.copper, 0, 2.55, 0, 28, { dirt: 0 });
    ring(10, 1, (x, z) => w.tube([[x * 4.12, 2.55, z * 4.12], [x * 3.98, 3.55, z * 3.98], [x * 3.42, 4.65, z * 3.42], [x * 2.42, 5.65, z * 2.42], [x * 1.1, 6.25, z * 1.1]], [0.11, 0.06], 'metal', C.gold, 10, 5));
    w.lathe([[0.8, 0], [0.7, 1], [0.95, 1.1], [0.5, 1.6], [0.12, 1.9], [0.02, 3.2]], 'metal', C.gold, 0, 6.3, 0, 14);
  });
  for (const s of [-1, 1]) w.at(s * 9, 0, D / 2 + 1.6, 0, () => tubTree(w, 3.2, s, true));
};

const guildHall: Draw = (w, lm) => {
  const [W, D] = [lm.width ?? 20, lm.depth ?? 16];
  const [G, H] = [4.4, 8.4];
  const T = C.wood;
  w.box(W - 0.2, G + 0.8, D - 0.2, 'stone', 0xc9bba2, 0, -0.8, 0).box(W + 0.2, 0.9, D + 0.2, 'stone', C.dark, 0, -0.3, 0);
  quoins(w, W - 0.2, D - 0.2, 0.7, G - 0.1);
  w.box(W + 0.1, H - G, D + 0.1, 'plaster', C.plaster, 0, G, 0, 0, { dirt: 0.1 });
  // half timber: posts, rails and St Andrew's crosses on all sides
  for (let i = 0; i < 4; i++) {
    const [len, off] = i % 2 ? [D, W / 2 + 0.08] : [W, D / 2 + 0.08];
    w.at(0, G, 0, i * HALF, () => {
      const n = Math.round(len / 2.5);
      for (const y of [0, (H - G) * 0.48, H - G - 0.28]) w.box(len + 0.3, 0.28, 0.2, 'wood', T, 0, y, off, 0, { dirt: 0 });
      for (let k = 0; k <= n; k++) {
        const x = -len / 2 + (k * len) / n;
        w.box(0.26, H - G, 0.22, 'wood', T, x, 0, off, 0, { dirt: 0 });
        w.on('detail', () => w.slab([[-0.16, 0], [0.16, 0], [0.16, 0.5], [0.7, 1], [-0.16, 1]], 0.2, 'wood', C.oak, x, -1, off - 0.02, { ry: -HALF, dirt: 0 }));
        if (k < n) {
          const bay = len / n;
          if (k % 3 === 1) w.at(x + bay / 2, 0.7, off - 0.06, 0, () => { w.box(bay * 0.72, 1.9, 0.12, 'glow', C.glow).box(bay * 0.78, 0.14, 0.34, 'wood', C.oak, 0, -0.1, 0.06); for (const q of [-0.24, 0, 0.24]) w.box(0.08, 1.9, 0.2, 'wood', T, q * bay, 0, 0); w.box(bay * 0.72, 0.08, 0.2, 'wood', T, 0, 1, 0); });
          else for (const q of [-1, 1]) w.box(0.18, Math.hypot(bay, (H - G) * 0.48), 0.16, 'wood', T, x + (q > 0 ? 0 : bay), 0.14, off - 0.02, 0, { rz: -q * Math.atan2(bay, (H - G) * 0.48), dirt: 0 });
        }
      }
    });
  }
  w.at(0, H, 0, 0, () => longRoof(w, W, D, 7.6, C.terracotta, { over: 1.2, gable: C.plaster, gableSlot: 'plaster' }));
  // cross gable with the great door
  w.at(0, 0, D / 2 + 0.05, 0, () => {
    w.box(7.6, H + 0.6, 1.5, 'stone', 0xd5c7ad, 0, -0.4, 0.1);
    w.at(0, H, -3.4, HALF, () => longRoof(w, 9, 7.6, 5, C.terracotta, { over: 0.7, gable: C.plaster, gableSlot: 'plaster' }));
    w.at(0, 0.1, 0.86, 0, () => portal(w, 3, 4.2));
    for (const s of [-1, 1]) w.at(s * 2.4, 5.1, 0.86, 0, () => archWindow(w, 1.1, 2.6));
    w.on('detail', () => { for (const s of [-1, 1]) w.box(0.2, 5.6, 0.16, 'wood', T, s * 1.6, H + 0.1, 1.14, 0, { rz: s * 0.62, dirt: 0 }); w.box(7.4, 0.26, 0.2, 'wood', T, 0, H, 1.12, 0, { dirt: 0 }); });
    // shield and crossed swords of the adventurers
    w.at(0, H + 1.9, 1.3, 0, () => {
      for (const s of [-1, 1]) w.at(0, 0, 0.04, 0, () => { w.slab([[-0.13, -1.6], [0.13, -1.6], [0.13, 1.4], [0, 1.8], [-0.13, 1.4]], 0.09, 'metal', 0xc2c8d0, 0, 0, 0, { dirt: 0 }).box(0.9, 0.16, 0.16, 'metal', C.gold, 0, -1.7, 0).cyl(0.08, 0.08, 0.6, 'wood', T, 0, -2.3, 0, 6); }, 1, 0, s * 0.8);
      w.slab([[-0.95, 0.9], [0.95, 0.9], [0.95, -0.1], [0, -1.2], [-0.95, -0.1]], 0.24, 'metal', C.gold, 0, 0, 0.08, { dirt: 0 }).slab([[-0.75, 0.72], [0.75, 0.72], [0.75, -0.04], [0, -0.92], [-0.75, -0.04]], 0.3, 'cloth', 0x8a2f2a, 0, 0, 0.1, { dirt: 0 });
    });
  });
  for (const s of [-1, 1]) {
    w.at(s * 6.7, G - 0.2, D / 2 + 0.4, 0, () => banner(w, 1.4, 3.6, s > 0 ? 0x8a2f2a : 0x2f5f9a));
    for (const x of [5.5, 8]) w.at(s * x, 1.2, D / 2 - 0.08, 0, () => archWindow(w, 1.1, 2));
    w.at(s * 7, H + 1.7, D / 2 - 1.6, 0, () => dormer(w, 1.6, C.terracotta, C.plaster, 'plaster'));
    w.box(1.3, 6.4, 1.3, 'stone', 0x9a8c7a, s * 6.4, H + 2.4, -3.4).box(1.6, 0.3, 1.6, 'stone', C.dark, s * 6.4, H + 8.6, -3.4, 0, { dirt: 0 });
    for (const q of [-1, 1]) w.cyl(0.2, 0.25, 0.6, 'plaster', 0xb0583a, s * 6.4 + q * 0.32, H + 8.9, -3.4, 8);
    w.at(s * (W / 2 - 0.08), 1.2, 0, s * HALF, () => { for (const x of [-4, 0, 4]) w.at(x, 0, 0, 0, () => archWindow(w, 1.1, 2)); });
  }
  w.on('detail', () => {
    barrel(w, 9, 0, D / 2 + 0.7);
    barrel(w, 9.9, 0, D / 2 + 0.6, 0.85);
    crate(w, 0.8, -9.2, 0, D / 2 + 0.7, 0.3);
    // a bench on each side of the door
    for (const s of [-1, 1]) w.box(2.4, 0.09, 0.45, 'wood', C.oak, s * 6.3, 0.46, D / 2 + 0.6).box(0.12, 0.46, 0.4, 'wood', T, s * 6.3 - 0.9, 0, D / 2 + 0.6).box(0.12, 0.46, 0.4, 'wood', T, s * 6.3 + 0.9, 0, D / 2 + 0.6);
  });
};

const guardBarracks: Draw = (w, lm) => {
  const [W, D] = [(lm.width ?? 16) - 0.4, (lm.depth ?? 12) - 0.4];
  const H = 7.2;
  const S = 0xcfc3ae;
  w.box(W + 0.7, 1.8, D + 0.7, 'stone', C.dark, 0, -0.8, 0).box(W, H, D, 'stone', S);
  band(w, W, D, 3.6, 0.3, 0.22);
  crenels(w, W, D, H, S);
  for (const x of [-1, 1]) for (const z of [-1, 1]) w.at((x * W) / 2, 0, (z * D) / 2, 0, () => {
    w.lathe([[1.5, -0.6], [1.4, 0.8], [1.24, 1.4], [1.2, H], [1.5, H + 0.6], [1.5, H + 1.7]], 'stone', S, 0, 0, 0, 14);
    ring(5, 1.46, (a, b, _i, ry) => w.box(0.26, 0.7, 0.1, 'glow', C.glow, a, H + 0.8, b, ry));
    w.at(0, H + 1.7, 0, 0, () => coneRoof(w, 1.4, 3.8, C.slate, 14, x * z > 0 ? 0x2f5f9a : 0));
  });
  // keep with a watch platform behind the front
  w.at(-2.6, H, -1.6, 0, () => { w.box(6.6, 3.4, 5.6, 'stone', S, 0, 0, 0, 0, { dirt: 0 }); for (const x of [-1.8, 0, 1.8]) w.at(x, 0.9, 2.82, 0, () => archWindow(w, 0.7, 1.7)); w.at(0, 3.4, 0, 0, () => steepHip(w, 6.6, 5.6, 4.2, C.slate, 0.5, 0.1)); });
  w.at(0, 0.05, D / 2 + 0.04, 0, () => {
    w.box(4.8, 5.2, 0.7, 'stone', C.trim, 0, -0.3, 0);
    w.at(0, 0, 0.36, 0, () => portal(w, 2.4, 3.6, C.trim, 'stone', 0x4a3424));
    w.slab([[-0.8, 0.8], [0.8, 0.8], [0.8, 0], [0, -0.9], [-0.8, 0]], 0.2, 'metal', 0x9aa2ac, 0, 5.7, 0.3, { dirt: 0 }).slab([[-0.62, 0.64], [0.62, 0.64], [0.62, 0.06], [0, -0.66], [-0.62, 0.06]], 0.26, 'cloth', 0x2f5f9a, 0, 5.7, 0.32, { dirt: 0 });
    for (const s of [-1, 1]) w.at(s * 3.5, 6.5, 0.1, 0, () => banner(w, 1, 3, 0x2f5f9a, 0xe8ecf2));
  });
  for (let i = 0; i < 4; i++) {
    const [len, off] = i % 2 ? [D, W / 2] : [W, D / 2];
    w.at(0, 0, 0, i * HALF, () => { for (const t of [-0.32, 0.32]) { w.at(len * t, 4.5, off + 0.02, 0, () => archWindow(w, 0.8, 1.7)); w.at(len * t, 1.3, off + 0.03, 0, () => { w.box(0.2, 1.5, 0.12, 'cloth', 0x24222a).box(0.8, 0.18, 0.13, 'cloth', 0x24222a, 0, 0.7, 0).box(0.5, 1.8, 0.06, 'stone', C.trim, 0, -0.15, -0.02); }); } });
  }
  w.on('detail', () => {
    // spears, shields and practice dummies along the front
    w.at(-5.6, 0, D / 2 + 1, 0, () => { for (const x of [-1, 1]) w.box(0.12, 1.5, 0.12, 'wood', C.wood, x, 0, 0); for (const y of [0.5, 1.3]) w.box(2.2, 0.1, 0.12, 'wood', C.wood, 0, y, 0); for (let i = 0; i < 6; i++) w.cyl(0.03, 0.03, 2.4, 'wood', C.oak, -0.8 + i * 0.32, 0, 0.16, 5, { rx: -0.1 }).cone(0.07, 0.4, 'metal', 0xb8c0ca, -0.8 + i * 0.32, 2.38, -0.08, 4); });
    for (const [x, z] of [[5.4, D / 2 + 1.6], [7, D / 2 + 2.6]]) w.at(x, 0, z, x, () => { w.cyl(0.07, 0.09, 1.9, 'wood', C.wood, 0, 0, 0, 6).box(1.3, 0.1, 0.1, 'wood', C.wood, 0, 1.36, 0).lathe([[0.2, 0], [0.3, 0.2], [0.33, 0.6], [0.2, 0.84]], 'cloth', 0xc8a868, 0, 0.84, 0, 10).ball(0.2, 'cloth', 0xc8a868, 0, 1.94, 0, {}, 2); });
  });
};

const smithy: Draw = (w, lm) => {
  const [W, D] = [(lm.width ?? 15) - 0.6, (lm.depth ?? 12) - 0.6];
  const H = 4.4;
  const S = 0xa89c8c;
  w.box(W + 0.5, 1.4, D + 0.5, 'stone', 0x83796c, 0, -0.7, 0);
  // the workshop is open to the street between two solid wings
  w.box(W, H, D - 3.6, 'stone', S, 0, 0, -1.8);
  for (const s of [-1, 1]) {
    w.box(3.6, H, 3.6, 'stone', S, s * (W / 2 - 1.8), 0, D / 2 - 1.8);
    w.at(s * (W / 2 - 1.8), 1.1, D / 2 + 0.02, 0, () => archWindow(w, 1.2, 2.1));
    w.at((s * W) / 2, 1.1, -1.4, s * HALF, () => archWindow(w, 1.2, 2.1));
    w.box(0.5, H, 0.5, 'wood', C.wood, s * 3.4, 0, D / 2 - 0.2);
    w.box(0.3, 1.5, 0.3, 'wood', C.wood, s * 3.3, H - 1.4, D / 2 - 0.2, 0, { rz: s * 0.78 });
  }
  w.box(7.4, 0.6, 0.6, 'wood', C.wood, 0, H - 0.5, D / 2 - 0.2);
  quoins(w, W, D, 0.2, H - 0.1, 0xc4b8a4);
  w.at(0, H, 0, 0, () => longRoof(w, W, D, 4.4, 0x9a4a30, { over: 0.9, gable: S }));
  for (const x of [-4.4, 4.6]) w.at(x, H + 1, D / 2 - 1.5, 0, () => dormer(w, 1.3, 0x9a4a30, S));
  // chimneys
  w.box(2.6, 6.6, 2.6, 'stone', 0x8f8477, -4.5, 3.2, -2.5).box(3, 0.4, 3, 'stone', 0x7a7064, -4.5, 9.6, -2.5, 0, { dirt: 0 }).box(2.2, 0.9, 2.2, 'stone', 0x8f8477, -4.5, 10, -2.5, 0, { dirt: 0 }).box(1.5, 0.1, 1.5, 'fire', 0xc8481a, -4.5, 10.86, -2.5);
  // hearth: stone hood over the coals (the living flame is a mesh of its own)
  w.at(0, 0, 3.4, 0, () => {
    w.box(4, 1, 2.6, 'stone', 0x857a6c, 0, 0, 0).box(3.2, 0.16, 1.8, 'fire', 0xff5a14, 0, 0.94, 0.2);
    for (let i = 0; i < 14; i++) w.ball(0.2, 'rock', i % 3 ? 0x2a2320 : 0xc8481a, (hash(i) - 0.5) * 3, 1.08, 0.2 + (hash(i + 9) - 0.5) * 1.6, {}, 0);
    w.cyl(0.9, 2.3, 1.5, 'stone', 0x8f8477, 0, 2.7, -0.4, 4, { ry: Math.PI / 4 });
    for (const s of [-1, 1]) w.box(0.4, 1.8, 0.4, 'stone', 0x8f8477, s * 1.7, 0.95, 0.9);
  });
  w.on('detail', () => {
    // bellows, anvil, racks of finished work, quenching barrel, ingots
    w.at(3, 0, 4.6, -0.5, () => { w.cyl(0.5, 0.6, 0.6, 'wood', C.wood, 0, 0, 0, 9).box(0.5, 0.26, 0.36, 'metal', C.iron, 0, 0.6, 0).box(1.1, 0.24, 0.46, 'metal', 0x6a6a70, 0, 0.86, 0).cone(0.18, 0.6, 'metal', 0x6a6a70, 0.52, 0.98, 0, 8, { rz: -HALF }).box(0.5, 0.14, 0.14, 'metal', C.iron, -0.1, 1.12, 0.1, 0.4).cyl(0.03, 0.03, 0.8, 'wood', C.oak, 0.1, 1.16, 0.2, 5, { rz: -1.4 }); });
    w.at(-2.9, 0, 3.6, 0.5, () => { w.box(0.9, 0.12, 1.4, 'wood', C.oak, 0, 0.7, 0).box(0.9, 0.12, 1.4, 'wood', C.oak, 0, 1.3, 0.1, 0, { rx: -0.2 }).box(0.8, 0.5, 1.2, 'cloth', 0x5a3424, 0, 0.8, 0).box(0.7, 0.7, 1.1, 'wood', C.wood, 0, 0, 0); });
    w.at(-3, 0, 6, 0, () => barrel(w, 0, 0, 0, 1.05, true));
    w.at(W / 2 - 1.8, 0, D / 2 + 0.5, 0, () => { for (let i = 0; i < 5; i++) w.at(-0.9 + i * 0.45, 0.2, 0, 0, () => w.slab([[-0.05, 0.4], [0.05, 0.4], [0.06, 1.5], [0, 1.7], [-0.06, 1.5]], 0.03, 'metal', 0xc2c8d0).box(0.32, 0.06, 0.08, 'metal', C.gold, 0, 0.36, 0).cyl(0.03, 0.03, 0.3, 'wood', C.wood, 0, 0.06, 0, 5), 1, -0.14); w.box(2.4, 0.1, 0.4, 'wood', C.wood, 0, 0.14, 0); });
    for (let i = 0; i < 6; i++) w.box(0.7, 0.16, 0.26, 'metal', 0x8a8f98, -W / 2 + 1.4 + (i % 2) * 0.76, Math.floor(i / 2) * 0.17, D / 2 + 0.6);
    // the sign: an anvil on a bracket
    w.at(-3.6, H - 1.7, D / 2, 0, () => { w.box(0.1, 0.1, 1.6, 'metal', C.iron, 0, 0.6, 0.8).slab([[-0.5, 0.2], [0.55, 0.2], [0.3, -0.04], [0.16, -0.1], [0.16, -0.36], [0.36, -0.5], [-0.36, -0.5], [-0.16, -0.36], [-0.16, -0.1], [-0.42, -0.02]], 0.1, 'metal', C.gold, 0, 0.1, 1.2, { ry: HALF, dirt: 0 }); });
  });
};

// ------------------------------------------------------------------------------------------------ arena, harbour, farmland

const duelArena: Draw = (w, lm) => {
  const r = lm.radius ?? 15;
  const S = 0xdccfb6;
  w.cyl(r + 0.2, r + 0.2, 0.14, 'earth', 0xe2c890, 0, -0.03, 0, 48, { dirt: 0 });
  sector(w, r * 0.44, r * 0.47, 0.1, 0.03, 0, TAU - 0.001, 'cloth', 0xb8502f, 40);
  const gap = 0.31; // half angle of the gates, north and south
  for (const side of [0, 1]) {
    const [a0, a1] = [side * Math.PI - HALF + gap, side * Math.PI + HALF - gap];
    sector(w, r + 0.1, r + 0.5, -0.3, 2.3, a0, a1, 'stone', S, 28);
    sector(w, r, r + 0.6, 1.9, 0.22, a0, a1, 'stone', C.trim, 28);
    for (let i = 0; i < 3; i++) {
      sector(w, r + 0.5 + i * 0.9, r + 1.42 + i * 0.9, -0.3, 1.5 + i * 0.62, a0, a1, 'stone', i % 2 ? C.stone : S, 28);
      sector(w, r + 0.54 + i * 0.9, r + 1.1 + i * 0.9, 1.16 + i * 0.62, 0.1, a0, a1, 'wood', C.oak, 28);
    }
    sector(w, r + 3.2, r + 3.8, -0.3, 4.4, a0, a1, 'stone', S, 28);
    sector(w, r + 3.1, r + 3.95, 4, 0.3, a0, a1, 'stone', C.trim, 28);
    const n = 13;
    for (let i = 0; i <= n; i++) {
      const a = a0 + ((a1 - a0) * i) / n;
      w.at(Math.cos(a) * (r + 3.7), 0, Math.sin(a) * (r + 3.7), HALF - a, () => {
        w.box(0.8, 4.2, 0.9, 'stone', C.trim, 0, -0.3, 0.2);
        if (i % 2 === 0) {
          w.cyl(0.07, 0.1, 5.4, 'wood', C.wood, 0, 3.8, -0.1, 6).ball(0.14, 'metal', C.gold, 0, 9.3, -0.1, {}, 1);
          w.surface(5, 2, (u, v) => [u * 2, 9 - v * 1.1 * (1 - u * 0.8) - u * 0.15, -0.1 + Math.sin(u * 6) * 0.16], 'cloth', i % 4 ? 0xd8a03a : 0xb8382e);
        } else w.at(0, 0, -0.62, Math.PI, () => w.at(0, 3.7, 0, 0, () => banner(w, 1.1, 1.9, 0xb8382e)));
        if (i < n) w.on('detail', () => w.at(0, 0, 0, -(a1 - a0) / n / 2, () => { w.shape(archFrame(1.3, 2.4, 0.18), 0.3, 'stone', C.trim, -1.7, 0, 0.14).box(1.3, 2.2, 0.14, 'cloth', 0x4a3f38, -1.7, 0, 0.08); }));
      });
    }
  }
  // gates of the champions
  for (const s of [-1, 1]) w.at(0, 0, s * (r + 1.8), s > 0 ? 0 : Math.PI, () => {
    for (const q of [-1, 1]) w.at(q * 4.5, 0, 0, 0, () => {
      w.box(2, 7, 4.2, 'stone', S, 0, -0.3, 0);
      w.box(2.4, 0.4, 4.6, 'stone', C.trim, 0, 6.6, 0, 0, { dirt: 0 });
      w.at(0, 7, 0, 0, () => steepHip(w, 2, 4.2, 2.6, C.terracotta, 0.3));
      w.at(0, 5.4, 2.14, 0, () => banner(w, 1.1, 3, 0xb8382e));
      w.on('detail', () => lantern(w, -q * 0.6, 2.3, 2.2));
    });
    const a = new THREE.Shape();
    a.moveTo(-3.6, 3.4);
    a.quadraticCurveTo(-3.2, 5.6, 0, 5.7);
    a.quadraticCurveTo(3.2, 5.6, 3.6, 3.4);
    a.lineTo(3.6, 6.8);
    a.lineTo(-3.6, 6.8);
    a.closePath();
    w.shape(a, 2.2, 'stone', C.stone).box(7.4, 0.36, 2.7, 'stone', C.trim, 0, 6.8, 0, 0, { dirt: 0 });
    w.at(0, 7.2, 0, 0, () => { for (const q of [-1, 1]) w.at(0, 0.9, 0.2, 0, () => w.slab([[-0.14, -1.3], [0.14, -1.3], [0.12, 1.2], [0, 1.6], [-0.12, 1.2]], 0.1, 'metal', 0xc2c8d0).box(0.9, 0.18, 0.18, 'metal', C.gold, 0, -0.9, 0), 1, 0, q * 0.7); });
  });
  w.on('detail', () => {
    for (const [x, z] of [[-9.5, 5], [9.5, -5]]) w.at(x, 0.08, z, x, () => { for (const q of [-1, 1]) w.box(0.12, 1.4, 0.12, 'wood', C.wood, q * 0.8, 0, 0); w.box(1.9, 0.1, 0.12, 'wood', C.wood, 0, 1.1, 0); for (let i = 0; i < 4; i++) w.box(0.07, 1.6, 0.03, 'metal', 0xb8c0ca, -0.6 + i * 0.4, 0, 0.14, 0, { rx: -0.1 }); });
  });
};

const eastHarbor: Draw = (w) => {
  // world coordinates: the quay runs along x = 120, three piers reach 18 m into the river
  for (const pz of [-10, 6, 22]) {
    for (let i = 0; i < 40; i++) w.box(0.42, 0.12, 7 + hash(i + pz) * 0.3, 'wood', [0x9a7850, 0x8a6a44, 0xa5835a][i % 3], 120.2 + i * 0.45, 0.25, pz + (hash(i * 3 + pz) - 0.5) * 0.12, 0, { dirt: 0 });
    for (const s of [-1, 1]) w.box(18, 0.34, 0.3, 'wood', C.wood, 129, -0.08, pz + s * 3);
    for (let px = 122; px <= 137; px += 5) for (const s of [-1, 1]) {
      w.cyl(0.24, 0.3, 4.4, 'wood', 0x5a4030, px, -3.3, pz + s * 3.4, 8).lathe([[0.2, 0], [0.3, 0.1], [0.3, 0.24], [0.02, 0.36]], 'wood', 0x7a5a3c, px, 1.06, pz + s * 3.4, 8);
      w.on('detail', () => { for (const y of [0.52, 0.64, 0.76]) w.torus(0.3, 0.055, 'cloth', 0xd6ba85, px, y, pz + s * 3.4, { rx: HALF, seg: 10 }); });
      w.box(0.16, 0.16, 5, 'wood', 0x5a4030, px, -1.6, pz, 0, { rx: s * 0.5 });
    }
    w.at(137, 0.36, pz - 3, 0, () => { w.cyl(0.07, 0.1, 3, 'wood', C.wood, 0, 0, 0, 6); lantern(w, 0, 2.6, 0.3); }).light(137, 3.2, pz - 2.4);
    w.on('detail', () => {
      w.at(134.4, 0.37, pz + 1.9, hash(pz) * 2, () => { for (let k = 0; k < 4; k++) w.torus(0.5 - k * 0.1, 0.06, 'cloth', 0xd6ba85, 0, 0.05 + k * 0.03, 0, { rx: HALF, seg: 14 }); });
      crate(w, 0.9, 126, 0.37, pz + 2.2, 0.2);
      crate(w, 0.7, 126.9, 0.37, pz + 2.3, -0.4);
      barrel(w, 128, 0.37, pz - 2.4, 0.95);
      // nets hung out to dry
      w.surface(8, 4, (u, v) => [130 + u * 3, 1.7 - v * 1.2 + Math.sin(u * Math.PI) * -0.3, pz + 2.9 + v * 0.3], 'cloth', 0x9a9070, { tint: (u, v) => (Math.floor(u * 8) + Math.floor(v * 4)) % 2 ? 0.7 : 1.1 });
      for (const x of [130, 133]) w.box(0.1, 1.5, 0.1, 'wood', C.wood, x, 0.36, pz + 2.9);
    });
  }
  // quay crane with a treadwheel
  w.at(119, 0, -8, 0, () => {
    w.cyl(1.5, 1.7, 0.7, 'stone', C.dark, 0, -0.1, 0, 12).box(0.62, 7.4, 0.62, 'wood', C.wood, 0, 0.5, 0);
    w.tube([[-1.6, 6.4, 0], [3.4, 8.1, 0], [8.4, 9.6, 0]], [0.3, 0.18], 'wood', C.oak, 6, 6).tube([[0, 2.6, 0], [2, 5.2, 0], [4.4, 8.2, 0]], 0.18, 'wood', C.oak, 5, 6);
    w.at(-0.1, 2.4, 0.85, 0, () => { w.torus(1.5, 0.12, 'wood', C.wood, 0, 0, 0, { seg: 20 }).torus(1.5, 0.12, 'wood', C.wood, 0, 0, 0.8, { seg: 20 }); ring(12, 1.46, (x, y) => w.box(0.16, 0.1, 0.9, 'wood', C.oak, x, y - 0.05, 0.4)); for (let i = 0; i < 3; i++) w.box(0.1, 2.9, 0.1, 'wood', C.wood, Math.sin((i / 3) * Math.PI) * 1.45, -Math.cos((i / 3) * Math.PI) * 1.45, 0.82, 0, { rz: (i / 3) * Math.PI }); });
    w.cyl(0.035, 0.035, 5.6, 'cloth', 0xc0a878, 8.3, 3.9, 0, 5).tube([[-0.6, 3.2, 0.6], [2, 6.6, 0.2], [8.3, 9.6, 0]], 0.035, 'cloth', 0xc0a878, 8, 4);
    crate(w, 1.3, 8.3, 2.2, 0, 0.4);
    for (const q of [-1, 1]) w.tube([[8.3, 4, 0], [8.3 + q * 0.62, 3.5, 0.3 * q]], 0.03, 'cloth', 0xc0a878, 2, 4);
  });
};

/** The four sails, turning around z; the axle is the origin. */
export function windmillSails(w: Writer): void {
  w.cyl(0.34, 0.42, 0.9, 'wood', C.wood, 0, 0, -0.55, 10, { rx: HALF }).ball(0.36, 'metal', C.iron, 0, 0, 0.36, {}, 1);
  for (let i = 0; i < 4; i++) w.at(0, 0, 0, 0, () => {
    w.box(0.26, 8, 0.2, 'wood', C.wood, 0, 0, 0);
    for (let k = 0; k < 11; k++) w.box(1.95, 0.06, 0.06, 'wood', C.oak, 0.82, 1.7 + k * 0.6, 0.06);
    for (const x of [0.95, 1.75]) w.box(0.07, 6.1, 0.07, 'wood', C.oak, x, 1.65, 0.06);
    w.surface(4, 10, (u, v) => [0.14 + u * 1.6, 1.8 + v * 5.8, 0.13 + 0.12 * Math.sin(v * Math.PI * 5) ** 2 * Math.sin(u * Math.PI)], 'cloth', 0xf0e6cf);
  }, 1, 0, (i / 4) * TAU);
}

const windmill: Draw = (w) => {
  w.lathe([[4.7, -0.8], [4.6, 0.4], [4.2, 0.8], [4, 3.4], [4.2, 3.6]], 'stone', 0xb8aa94, 0, 0, 0, 20);
  w.lathe([[3.9, 3.4], [3.3, 7], [2.75, 12], [3, 12.4], [3, 12.7]], 'plaster', C.plaster, 0, 0, 0, 20, { dirt: 0.12 });
  for (const [y, r] of [[7.4, 3.26], [11.8, 2.8]]) w.torus(r, 0.12, 'wood', C.wood, 0, y, 0, { rx: HALF });
  // gallery on braces
  ring(16, 4.7, (x, z, _i, ry) => { w.box(2.1, 0.12, 1.7, 'wood', C.oak, x * 0.95, 4.3, z * 0.95, ry, { dirt: 0 }).box(0.1, 1, 0.1, 'wood', C.wood, x * 1.1, 4.4, z * 1.1); });
  ring(8, 4.1, (x, z, _i, ry) => w.box(0.16, 1.9, 0.16, 'wood', C.wood, x, 2.8, z, ry, { rx: 0.72 }));
  w.torus(5.18, 0.07, 'wood', C.wood, 0, 5.4, 0, { rx: HALF, seg: 32 }).torus(5.18, 0.05, 'wood', C.wood, 0, 4.9, 0, { rx: HALF, seg: 32 });
  w.at(0, 0, 4.06, 0, () => portal(w, 1.6, 2.5, 0xc4b69e));
  for (const [y, r, n] of [[1.4, 4.12, 3], [5.6, 3.5, 4], [9.4, 3.04, 4]]) ring(n, r, (x, z, i, ry) => { if (y > 2 || i !== 0) w.at(x, y, z, ry, () => archWindow(w, 0.8, 1.4, C.wood, 'wood')); }, HALF + (y > 6 ? 0.6 : 0.3));
  // cap that turns with the wind: boat-shaped, shingled, with a tail pole
  w.at(0, 12.7, 0, 0, () => {
    w.surface(18, 10, (u, v) => { const a = u * Math.PI; const l = Math.sin(v * Math.PI) ** 0.45; return [Math.cos(a) * 3.25 * l, Math.sin(a) * 3.4 * l, (0.5 - v) * 7.4]; }, 'roof', C.terracotta, { tint: (_u, v) => (Math.floor(v * 20) % 2 ? 0.94 : 1.05) });
    w.cyl(3.15, 3.15, 0.2, 'wood', C.wood, 0, -0.06, 0, 20, { dirt: 0 });
    w.tube([[0, 0.6, -3.1], [0, -3, -5.4], [0, -8, -7.6]], 0.13, 'wood', C.wood, 6, 6);
    w.lathe([[0.1, 0], [0.24, 0.3], [0.02, 1.4]], 'metal', C.gold, 0, 3.3, 0, 8);
  });
  w.on('detail', () => {
    // sacks of flour and a hand cart by the door
    for (let i = 0; i < 6; i++) w.lathe([[0.32, 0], [0.42, 0.25], [0.36, 0.66], [0.12, 0.8], [0.2, 0.94]], 'cloth', i % 2 ? 0xe0d2ae : 0xcfbf98, 2.6 + (i % 3) * 0.72, Math.floor(i / 3) * 0.6, 4.6 - (i % 2) * 0.2, 9);
    barrel(w, -2.6, 0, 4.8);
  });
};

// ------------------------------------------------------------------------------------------------ south park

const southGate: Draw = (w) => {
  const S = 0xddcfb6;
  for (const s of [-1, 1]) w.at(s * 8.4, 0, 0, 0, () => {
    w.box(8.2, 2.2, 7.6, 'stone', C.dark, 0, -0.8, 0).box(7.4, 13.4, 6.8, 'stone', S);
    for (const y of [5, 9.6]) band(w, 7.4, 6.8, y, 0.34, 0.24);
    quoins(w, 7.4, 6.8, 1.5, 12.8);
    crenels(w, 7.4, 6.8, 13.4, S);
    w.at(0, 13.8, 0, 0, () => { w.box(5.6, 1.8, 5, 'stone', S, 0, 0, 0, 0, { dirt: 0 }); w.at(0, 1.8, 0, 0, () => steepHip(w, 5.6, 5, 6, C.violet, 0.7)); });
    for (const q of [-1, 1]) w.at(0, 0, q * 3.4, q > 0 ? 0 : Math.PI, () => {
      for (const x of [-1.6, 1.6]) w.at(x, 10.4, 0.02, 0, () => archWindow(w, 0.9, 2));
      w.at(0, 5.8, 0.02, 0, () => archWindow(w, 1.2, 2.8));
      w.at(0, 1.4, 0.03, 0, () => w.box(0.24, 2.4, 0.12, 'cloth', 0x24222a).box(0.6, 2.8, 0.06, 'stone', C.trim, 0, -0.2, -0.02));
      w.at(0, 5.1, 0.3, 0, () => banner(w, 1.6, 3.9, FLAG));
    });
    w.at(s * 3.7, 0, 0, s * HALF, () => { for (const y of [6, 10.4]) w.at(0, y, 0.02, 0, () => archWindow(w, 0.9, 2)); });
  });
  const a = new THREE.Shape();
  a.moveTo(-4.9, 4);
  a.absellipse(0, 4.6, 4.7, 3.7, Math.PI, 0, true);
  a.lineTo(4.9, 4);
  a.lineTo(4.9, 12.4);
  a.lineTo(-4.9, 12.4);
  a.closePath();
  w.shape(a, 5.2, 'stone', S, 0, 0, 0, { curve: 20 });
  w.at(0, 12.4, 0, 0, () => crenels(w, 9.4, 5.2, 0, S));
  w.on('detail', () => {
    // teeth of the raised portcullis
    for (let i = 0; i < 9; i++) { const x = -3.8 + i * 0.95; w.cyl(0.08, 0.08, 2.2, 'metal', C.iron, x, 6.4 - (x / 4.6) ** 2 * 2.1, 0, 5).cone(0.13, 0.4, 'metal', C.iron, x, 6.4 - (x / 4.6) ** 2 * 2.1, 0, 5, { rx: Math.PI }); }
    for (const q of [-1, 1]) for (const s of [-1, 1]) { w.at(0, 0, q > 0 ? 0 : 0, q > 0 ? 0 : Math.PI, () => lantern(w, s * 5.4, 4.4, 3.6)); w.light(s * 5.4, 4.6, q * 4.4); }
  });
  // two lions on plinths keep the road
  for (const s of [-1, 1]) w.at(s * 6.2, 0, -5.6, Math.PI, () => {
    w.box(1.5, 1.2, 2.6, 'stone', C.trim, 0, -0.1, 0).box(1.7, 0.16, 2.8, 'stone', C.trim, 0, 1.06, 0, 0, { dirt: 0 });
    w.ball(0.5, 'stone', C.stone, 0, 1.76, -0.4, { sx: 0.95, sy: 1.1, sz: 1.5 }, 2).ball(0.52, 'stone', C.stone, 0, 2.1, 0.3, { sy: 1.25 }, 2).ball(0.52, 'stone', 0xd2c09c, 0, 2.8, 0.36, { sz: 0.75 }, 2).ball(0.33, 'stone', C.stone, 0, 2.8, 0.68, {}, 2).ball(0.18, 'stone', C.stone, 0, 2.68, 0.98, { sy: 0.75 }, 1);
    for (const q of [-1, 1]) w.tube([[q * 0.3, 2.1, 0.5], [q * 0.32, 1.6, 0.7], [q * 0.32, 1.28, 0.86]], [0.2, 0.15], 'stone', C.stone, 5, 7).ball(0.19, 'stone', C.stone, q * 0.32, 1.32, 1, { sy: 0.7, sz: 1.3 }, 1).ball(0.1, 'stone', 0xd2c09c, q * 0.36, 3.18, 0.4, {}, 1).ball(0.3, 'stone', C.stone, q * 0.42, 1.5, -0.6, { sz: 1.5 }, 2);
    w.tube([[0, 1.5, -1.1], [0.5, 1.4, -1.2], [0.7, 2, -1]], [0.09, 0.06], 'stone', C.stone, 7, 5);
  });
};

const rotunda: Draw = (w) => {
  for (const [r, y] of [[8.9, 0], [8.4, 0.2], [7.9, 0.4]]) w.cyl(r, r, 0.22, 'stone', y === 0.2 ? C.dark : C.trim, 0, y, 0, 40, { dirt: 0 });
  w.cyl(3, 3, 0.02, 'stone', C.stone, 0, 0.625, 0, 32, { dirt: 0 });
  sector(w, 4.6, 4.9, 0.62, 0.02, 0, TAU - 0.001, 'metal', C.gold, 40);
  ring(12, 6.7, (x, z) => column(w, x, 0.6, z, 0.38, 5.2), Math.PI / 12);
  w.lathe([[7.2, 0], [7.2, 0.7], [7.5, 0.84], [7.6, 1.1], [7.1, 1.16], [6.2, 1.16], [6.2, 0]], 'plaster', C.marble, 0, 5.8, 0, 48, { dirt: 0 });
  w.on('detail', () => { ring(48, 7.24, (x, z, _i, ry) => w.box(0.3, 0.24, 0.3, 'plaster', C.marble, x, 6.5, z, ry, { dirt: 0 })); ring(12, 7.22, (x, z, _i, ry) => w.torus(0.24, 0.05, 'metal', C.gold, x, 6.14, z, { ry, seg: 12 })); });
  const dome = Array.from({ length: 12 }, (_, i): [number, number] => { const a = (i / 11) * 1.42; return [Math.cos(a) * 6.9, Math.sin(a) * 4.9]; });
  w.lathe(dome, 'metal', C.copper, 0, 6.94, 0, 48, { dirt: 0 });
  w.lathe([...dome].reverse().map(([r, y]): [number, number] => [r * 0.95, y * 0.95]), 'plaster', 0x9fc0dc, 0, 6.94, 0, 36, { dirt: 0 });
  ring(12, 1, (x, z) => w.tube(dome.map(([r, y]): V3 => [x * (r + 0.05), 6.94 + y, z * (r + 0.05)]), [0.14, 0.08], 'metal', C.gold, 14, 5));
  w.lathe([[1.1, 0], [1.15, 0.2], [0.8, 0.4], [0.8, 1.5], [1.05, 1.6], [0.6, 2.2], [0.14, 2.6], [0.02, 4]], 'metal', C.gold, 0, 11.7, 0, 16);
  // a muse on a pedestal under the dome, benches between the columns
  w.lathe([[1.2, 0], [1.2, 0.2], [0.8, 0.4], [0.74, 1.2], [0.95, 1.4], [0.95, 1.55], [0.01, 1.55]], 'stone', C.trim, 0, 0.62, 0, 20);
  w.at(0, 2.14, 0, 0, () => {
    w.surface(28, 8, (u, v) => { const a = -u * TAU; const r = (0.42 * (1 - v) ** 1.4 + 0.24) * (1 + 0.1 * (1 - v) * Math.sin(a * 9)); return [Math.cos(a) * r, v * 1.5, Math.sin(a) * r * 0.85]; }, 'plaster', C.marble, { tint: (_u, v) => 0.86 + 0.14 * v });
    w.lathe([[0.25, 0], [0.31, 0.3], [0.27, 0.52], [0.09, 0.64]], 'plaster', C.marble, 0, 1.46, 0, 12, { sz: 0.7, dirt: 0 }).cyl(0.07, 0.08, 0.16, 'plaster', C.marble, 0, 2.08, 0, 8).ball(0.17, 'plaster', C.marble, 0, 2.36, 0.02, { sy: 1.15 }, 2).ball(0.13, 'plaster', 0xe6dcc6, 0, 2.44, -0.13, {}, 1);
    w.tube([[-0.28, 1.95, 0], [-0.46, 1.6, 0.18], [-0.1, 1.5, 0.42]], [0.08, 0.05], 'plaster', C.marble, 7, 6).tube([[0.28, 1.95, 0], [0.5, 1.66, 0.2], [0.34, 1.86, 0.46]], [0.08, 0.05], 'plaster', C.marble, 7, 6);
    w.tube([[0.1, 1.3, 0.42], [-0.26, 1.7, 0.46], [-0.1, 2.16, 0.44], [0.2, 2.06, 0.44], [0.42, 1.7, 0.46], [0.1, 1.3, 0.42]], 0.035, 'metal', C.gold, 20, 5);
  });
  w.on('detail', () => ring(6, 5.5, (x, z, _i, ry) => w.at(x, 0.62, z, ry + Math.PI, () => { w.box(2, 0.12, 0.6, 'stone', C.trim, 0, 0.42, 0); for (const q of [-1, 1]) w.box(0.2, 0.42, 0.5, 'stone', C.stone, q * 0.75, 0, 0); })));
};

const parterre: Draw = (w, lm) => {
  const [W, D] = [lm.width ?? 56, lm.depth ?? 36];
  w.box(W - 0.4, 0.06, D - 0.4, 'earth', 0xe0cfa8, 0, 0, 0, 0, { dirt: 0 });
  // iron railings between stone posts; an arch of roses in the middle of the long sides
  for (let i = 0; i < 4; i++) {
    const [len, off] = i % 2 ? [D, W / 2] : [W, D / 2];
    w.at(0, 0, 0, i * HALF, () => {
      const n = Math.round(len / 7);
      for (let k = 0; k <= n; k++) {
        const x = -len / 2 + (k * len) / n;
        if (k < n || i % 2) w.box(0.6, 1.3, 0.6, 'stone', C.trim, x, 0, off).lathe([[0.4, 0], [0.42, 0.14], [0.16, 0.24], [0.26, 0.5], [0.02, 0.76]], 'stone', C.trim, x, 1.3, off, 8, { dirt: 0 });
        if (k === n) continue;
        const [a, b] = [x + 0.3, x + len / n - 0.3];
        const open = i % 2 === 0 && a < 0 && b > 0;
        const spans: Array<[number, number]> = open ? [[a, -1.7], [1.7, b]] : [[a, b]];
        for (const [s0, s1] of spans) {
          for (const y of [0.24, 0.98]) w.box(s1 - s0, 0.06, 0.06, 'metal', C.iron, (s0 + s1) / 2, y, off);
          w.on('detail', () => { const m = Math.round((s1 - s0) / 0.3); for (let j = 1; j < m; j++) w.box(0.035, 1.1, 0.035, 'metal', C.iron, s0 + ((s1 - s0) * j) / m, 0.1, off).cone(0.05, 0.16, 'metal', C.gold, s0 + ((s1 - s0) * j) / m, 1.2, off, 4); });
        }
        if (open) w.at(0, 0, off, 0, () => {
          for (const q of [-0.4, 0.4]) w.tube(Array.from({ length: 13 }, (_, j): V3 => { const t = (j / 12) * Math.PI; return [Math.cos(t) * 1.7, 1.6 + Math.sin(t) * 1.7, q]; }), 0.06, 'metal', C.iron, 20, 5);
          for (const q of [-0.4, 0.4]) for (const s of [-1, 1]) w.box(0.1, 1.7, 0.1, 'metal', C.iron, s * 1.7, 0, q);
          for (let j = 0; j < 17; j++) { const t = (j / 16) * (Math.PI + 1.4) - 0.7; const [x1, y1] = [Math.cos(THREE.MathUtils.clamp(t, 0, Math.PI)) * 1.72, 1.6 + (t < 0 ? t * 2 : t > Math.PI ? (Math.PI - t) * 2 : Math.sin(t) * 1.75)]; w.crown(0.5, 0x4d7f38, x1, y1, 0, 12, j, { size: 0.5 }).crown(0.46, j % 2 ? 0xe8566e : 0xf7b8c4, x1, y1 + 0.06, 0, 8, j + 40, { size: 0.3 }); }
        });
      }
    });
  }
  const palettes = [[0xe8566e, 0xf7b8c4], [0xf5bd3a, 0xffe08a], [0x9a6ed8, 0xd8c4f4], [0xf0783c, 0xffc07a], [0x5a9ae0, 0xcfe4fa], [0xe070b0, 0xfaf0f4]];
  let i = 0;
  for (const bx of [-18, -6, 6, 18]) for (const bz of [-10, 0, 10]) {
    const p = palettes[i % 6];
    const seed = i++;
    w.at(bx, 0.05, bz, 0, () => {
      hedge(w, -4.8, -3.6, 4.8, -3.6, 0.55, 0.55);
      hedge(w, -4.8, 3.6, 4.8, 3.6, 0.55, 0.55);
      hedge(w, -4.6, -3.3, -4.6, 3.3, 0.55, 0.55);
      hedge(w, 4.6, -3.3, 4.6, 3.3, 0.55, 0.55);
      if (seed % 2) {
        // four quarters around a clipped cone
        for (const x of [-1, 1]) for (const z of [-1, 1]) w.at(x * 2.2, 0, z * 1.65, 0, () => flowers(w, 3.7, 2.5, x * z > 0 ? p : [p[1], 0xffffff], seed * 7 + x + z * 2));
        for (let k = 0; k < 4; k++) w.crown(0.95 - k * 0.2, k % 2 ? 0x4a7a38 : C.hedge, 0, 0.5 + k * 0.6, 0, 30 - k * 5, seed + k, { flat: 1, size: 0.8 - k * 0.12 });
      } else {
        w.at(0, 0, 0, 0, () => flowers(w, 8.2, 2, p, seed)).at(0, 0, 2.2, 0, () => flowers(w, 8.2, 1.4, [p[1], 0xffffff], seed + 50)).at(0, 0, -2.2, 0, () => flowers(w, 8.2, 1.4, [p[1], 0xffffff], seed + 90));
      }
    });
  }
  for (const s of [-1, 1]) for (const z of [-13, 0, 13]) w.at(s * 25.4, 0, z, 0, () => {
    w.lathe([[0.55, 0], [0.55, 0.16], [0.3, 0.3], [0.24, 0.8], [0.5, 1.1], [0.72, 1.5], [0.8, 1.56], [0.7, 1.6], [0.01, 1.4]], 'stone', C.trim, 0, 0, 0, 16);
    w.crown(0.62, 0x568a3c, 0, 1.75, 0, 16, z, { flat: 0.6, size: 0.6 }).crown(0.6, 0xe8566e, 0, 1.95, 0, 14, z + 5, { flat: 0.6, size: 0.36 });
  });
};

/** Stone rim, urns and statues around the lake. The jets themselves are animated meshes. */
const fountainLake: Draw = (w, lm) => {
  const [a, b] = [(lm.width ?? 90) / 2, (lm.depth ?? 45) / 2];
  const c = 8;
  const pts: Array<[number, number]> = [];
  for (const [x, z, t] of [[a - c, b - c, 0], [-a + c, b - c, 1], [-a + c, -b + c, 2], [a - c, -b + c, 3]] as const) for (let i = 0; i <= 7; i++) { const q = (t + i / 7) * HALF; pts.push([x + Math.cos(q) * c, z + Math.sin(q) * c]); }
  for (let i = 0; i < pts.length; i++) {
    const [x0, z0] = pts[i];
    const [x1, z1] = pts[(i + 1) % pts.length];
    const len = Math.hypot(x1 - x0, z1 - z0);
    w.at((x0 + x1) / 2, 0, (z0 + z1) / 2, Math.atan2(-(z1 - z0), x1 - x0), () => {
      w.box(len + 0.3, 2, 1.1, 'stone', C.stone, 0, -1.7, 0).box(len + 0.36, 0.24, 1.5, 'stone', C.trim, 0, 0.26, 0, 0, { dirt: 0 });
      const n = Math.floor(len / 9);
      for (let k = 1; k < n; k++) w.at(-len / 2 + (k * len) / n, 0.5, 0, 0, () => {
        w.box(0.9, 0.7, 0.9, 'stone', C.trim).lathe([[0.3, 0], [0.2, 0.2], [0.44, 0.5], [0.56, 0.86], [0.62, 0.92], [0.5, 0.95], [0.01, 0.8]], 'stone', C.stone, 0, 0.7, 0, 14);
        w.on('detail', () => w.crown(0.5, 0x568a3c, 0, 1.75, 0, 12, k + i, { flat: 0.6, size: 0.5 }).crown(0.48, [0xe8566e, 0xf5bd3a, 0xfaf4ea][(k + i) % 3], 0, 1.92, 0, 10, k * 3 + i, { flat: 0.6, size: 0.3 }));
      });
    });
  }
  // sea horses rear at the four ends of the row of jets, bronze nozzles stand in the water
  for (const s of [-1, 1]) for (const z of [-9, 9]) w.at(s * 36, -0.4, z, s * -HALF, () => {
    w.rock(1.9, 1.5, 'rock', 0x9a917f, 0, -1, 0, s + z, { detail: 2 });
    w.tube([[0, 0.4, -1.4], [0, 1.1, -0.6], [0, 2.4, 0], [0, 3.4, 0.3]], [0.62, 0.36], 'metal', C.copper, 14, 9).ball(0.42, 'metal', C.copper, 0, 3.7, 0.62, { sz: 1.5, sy: 0.85, rx: 0.5 }, 2);
    w.tube([[0, 0.6, -1.3], [0.5, 0.3, -2.2], [0, 1.4, -2.7], [-0.4, 1.9, -2.2]], [0.5, 0.1], 'metal', C.copper, 14, 7);
    for (const q of [-1, 1]) w.tube([[q * 0.36, 2.2, 0.2], [q * 0.5, 2.2, 1.1], [q * 0.46, 1.6, 1.5]], [0.2, 0.1], 'metal', C.copper, 7, 6).cone(0.1, 0.3, 'metal', C.copper, q * 0.18, 3.98, 0.4, 5);
    for (let i = 0; i < 6; i++) w.slab([[0, 0], [0.5, 0.24], [0.06, 0.42]], 0.07, 'metal', C.gold, 0, 1.7 + i * 0.36, -0.36 + i * 0.09, { ry: HALF, dirt: 0 });
  });
};

export const LANDMARKS: Record<string, Draw> = {
  angel_statue: angelStatue, roundabout_fountain: roundaboutFountain, castle_keep: castleKeep, beanstalk, clock_tower: clockTower, glass_hall: glassHall,
  vault_bank: vaultBank, guild_hall: guildHall, guard_barracks: guardBarracks, smithy, duel_arena: duelArena, east_harbor: eastHarbor, windmill,
  south_gate: southGate, rotunda, parterre_garden: parterre, fountain_lake: fountainLake,
};
