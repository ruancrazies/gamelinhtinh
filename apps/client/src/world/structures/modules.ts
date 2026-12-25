/** Draws the solid modules of a structure plan (walls, towers, houses, halls, stairs, decks, trees, rocks). */
import * as THREE from 'three';
import {
  hallSide, hallWallPieces,
  type BlockModule, type ColumnModule, type DeckModule, type DiscModule, type HallModule, type HelixModule, type HouseModule,
  type RockModule, type SpanModule, type StairsModule, type TowerModule, type TreeModule, type WallModule,
} from '@shared/structures';
import { HALF, TAU, archFrame, hash, noise3, ring, type Slot, type Writer } from './kit';
import { lookOf, type Look } from './looks';

/** Places where a railing must stay open (stairs, bridges), site-local. */
export interface Opening { x: number; z: number; y: number; r: number }

// ------------------------------------------------------------------------------------------------ roofs

/** Triangular prism roof over w (x) by d (z), ridge along z, eaves at y = 0. Two thick slabs plus the gable walls. */
export function gableRoof(w: Writer, W: number, D: number, h: number, look: Look, over = 0.7, th = 0.28, gableSlot: Slot = look.wallSlot, slot: Slot = look.roofSlot): void {
  const a = Math.atan2(h, W / 2);
  const hw = W / 2 + over;
  const drop = over * Math.tan(a);
  const t = th / Math.cos(a);
  w.slab([[-W / 2, 0], [W / 2, 0], [0, h]], D - 0.1, gableSlot, look.wall, 0, 0, 0, { dirt: 0 });
  w.slab([[-hw, -drop], [0, h], [hw, -drop], [hw, -drop + t], [0, h + t], [-hw, -drop + t]], D + over * 2, slot, look.roof, 0, 0.02, 0, { dirt: 0 });
  w.box(0.32, 0.3, D + over * 2 + 0.3, 'wood', look.wood, 0, h + t - 0.08, 0);
}

function hipRoof(w: Writer, W: number, D: number, h: number, look: Look, over = 0.8): void {
  w.box(W + over * 2, 0.35, D + over * 2, 'wood', look.wood, 0, -0.1, 0);
  const g = new THREE.CylinderGeometry(0.06, Math.SQRT1_2, 1, 4, 1).rotateY(Math.PI / 4).translate(0, 0.5, 0);
  w.add(g, 'roof', look.roof, 0, 0.25, 0, { sx: W + over * 2, sy: h, sz: D + over * 2, flat: true, dirt: 0 });
  w.lathe([[0.3, 0], [0.16, 0.5], [0.3, 0.8], [0.02, 1.9]], 'metal', look.trim, 0, h + 0.2, 0, 8);
}

/** Swept Asian roof: a square skirt whose edges curve down and whose corners lift. */
function pagodaRoof(w: Writer, half: number, inner: number, h: number, look: Look): void {
  const N = 12;
  for (let s = 0; s < 4; s++) {
    w.at(0, 0, 0, s * HALF, () => {
      const f = (u: number, v: number, off: number): [number, number, number] => {
        // v = 0 at the eave, 1 at the top; u across
        const r = half + (inner - half) * v;
        const x = (u * 2 - 1) * r;
        const lift = Math.abs(u * 2 - 1) ** 3 * (1 - v) ** 2 * half * 0.16;
        return [x, h * (0.25 * v + 0.75 * v * v) + lift + off, r];
      };
      w.surface(N, 6, (u, v) => f(u, v, 0.22), 'roof', look.roof);
      w.surface(N, 6, (u, v) => f(1 - u, v, 0), 'wood', look.trim);
      w.surface(N, 1, (u, v) => f(u, 0, v * 0.22), 'metal', 0xc79a3a);
      // corner ribs
      w.tube([0, 0.2, 0.5, 1].map((v) => f(1, v, 0.26)), 0.16, 'roof', look.roof, 6, 5);
    });
  }
}

export function onion(w: Writer, r: number, look: Look, color = look.roof, seg = 24, slot: Slot = 'metal'): void {
  if (look.bell !== undefined) {
    // bell roof, open lantern, spirelet
    w.lathe([[r * 1.16, 0], [r * 1.12, r * 0.16], [r * 0.98, r * 0.34], [r * 0.9, r * 0.7], [r * 0.66, r * 1.08], [r * 0.44, r * 1.24]], 'roof', look.bell, 0, 0, 0, seg, { dirt: 0 });
    w.lathe([[r * 0.42, 0], [r * 0.38, r * 0.62], [r * 0.52, r * 0.7], [r * 0.52, r * 0.78]], look.wallSlot, look.wall, 0, r * 1.2, 0, 12, { dirt: 0 });
    ring(6, r * 0.4, (x, z, _i, ry) => w.box(r * 0.17, r * 0.42, 0.08, 'glow', look.glow, x, r * 1.28, z, ry));
    w.lathe([[r * 0.54, 0], [r * 0.4, r * 0.24], [r * 0.16, r * 0.5], [0.04, r * 1.5]], 'roof', look.bell, 0, r * 1.96, 0, 12, { dirt: 0 });
    w.torus(r * 1.14, r * 0.04, 'metal', look.roof, 0, r * 0.08, 0, { rx: HALF }).ball(r * 0.12, 'metal', look.roof, 0, r * 3.42, 0, {}, 1);
    w.box(r * 0.07, r * 0.62, r * 0.07, 'metal', look.roof, 0, r * 3.5, 0).box(r * 0.36, r * 0.07, r * 0.07, 'metal', look.roof, 0, r * 3.84, 0);
    return;
  }
  w.lathe([[r * 1.04, 0], [r * 1.08, r * 0.12], [r * 0.98, r * 0.2], [r * 1.1, r * 0.5], [r * 1.08, r * 0.8], [r * 0.86, r * 1.16], [r * 0.5, r * 1.46], [r * 0.2, r * 1.66], [r * 0.09, r * 1.86], [0.001, r * 2.2]], slot, color, 0, 0, 0, seg, { dirt: 0.1 });
  w.ball(r * 0.1, 'metal', look.trim, 0, r * 2.16, 0, {}, 1);
}

function spire(w: Writer, r: number, h: number, look: Look, sides = 8): void {
  w.lathe([[r * 1.16, 0], [r * 1.16, 0.4], [r * 0.92, 0.7], [r * 0.62, h * 0.24], [r * 0.34, h * 0.55], [0.05, h]], 'roof', look.roof, 0, 0, 0, sides, { flat: true, dirt: 0 });
  w.lathe([[0.1, 0], [0.26, 0.4], [0.06, 0.8], [0.02, 2]], 'metal', look.trim, 0, h - 0.4, 0, 6);
}

/** Royal roof: steep slate with dormers, corner turrets and one great tower that rises through it. */
function palaceRoof(w: Writer, W: number, D: number, look: Look): void {
  const GOLD = 0xe0ae3e;
  const h = W * 0.8;
  const cap = (r: number, H: number, seg: number): void => {
    w.lathe([[r * 1.3, 0], [r * 1.24, 0.25], [r * 0.72, H * 0.3], [r * 0.32, H * 0.65], [0.04, H]], 'roof', look.roof, 0, 0, 0, seg, { dirt: 0 });
    w.lathe([[0.1, 0], [r * 0.12, 0.3], [0.06, 0.7], [0.02, r * 0.8 + 0.6]], 'metal', GOLD, 0, H - 0.3, 0, 8);
  };
  w.box(W + 1, 0.7, D + 1, look.wallSlot, look.trim, 0, -0.4, 0);
  gableRoof(w, W, D, h, look, 0.6, 0.35);
  w.box(0.5, 0.4, D + 1.4, 'metal', GOLD, 0, h + 0.55, 0);
  // rose window and crest on both gables
  for (const s of [-1, 1]) w.at(0, h * 0.3, (s * D) / 2, s > 0 ? 0 : Math.PI, () => {
    w.cyl(2, 2, 0.3, 'glow', look.glow, 0, 0, 0, 24, { rx: HALF }).torus(2.1, 0.28, look.wallSlot, look.trim, 0, 0, 0.3);
    for (let i = 0; i < 4; i++) w.box(0.16, 4, 0.2, look.wallSlot, look.trim, Math.sin((i / 4) * Math.PI) * 2, -Math.cos((i / 4) * Math.PI) * 2, 0.35, 0, { rz: (i / 4) * Math.PI, dirt: 0 });
    w.lathe([[0.3, 0], [0.5, 0.5], [0.14, 1], [0.02, 2.6]], 'metal', GOLD, 0, h * 0.7 + 0.4, 0.4, 8);
  });
  for (const s of [-1, 1]) for (const z of [-D * 0.3, 0, D * 0.3]) w.at(s * W * 0.33, h * 0.2, z, s * HALF, () => {
    w.box(1.9, 2.3, 3.4, look.wallSlot, look.wall);
    w.shape(archFrame(0.9, 1.6, 0.16), 0.3, look.wallSlot, look.trim, 0, 0.35, 1.7).box(0.9, 1.5, 0.2, 'glow', look.glow, 0, 0.35, 1.66);
    w.at(0, 2.3, 0, 0, () => gableRoof(w, 1.9, 3.4, 1.7, look, 0.25, 0.16));
  });
  for (const x of [-1, 1]) for (const z of [-1, 1]) w.at((x * W) / 2, 0, (z * D) / 2, 0, () => {
    w.lathe([[0.1, -7], [1.35, -4.6], [1.35, 3.4], [1.6, 3.8], [1.6, 4.3], [0.2, 4.3]], look.wallSlot, look.wall, 0, 0, 0, 14, { dirt: 0 });
    ring(4, 1.32, (a, b, _i, ry) => w.box(0.45, 1.5, 0.16, 'glow', look.glow, a, 0.9, b, ry), Math.PI / 4);
    w.at(0, 4.2, 0, 0, () => cap(1.4, 7, 14));
  });
  // the great tower, a little behind the middle
  w.at(0, 0, -D * 0.2, 0, () => {
    const R = 3.3;
    const g = h + 9; // gallery
    w.lathe([[R * 1.05, 0], [R, g - 2], [R * 1.42, g], [R * 1.42, g + 0.9]], look.wallSlot, look.wall, 0, 0, 0, 20, { dirt: 0 });
    w.lathe([[R, 0], [R * 1.1, 0.2], [R * 1.1, 0.7], [R, 0.9]], look.wallSlot, look.trim, 0, h + 1.6, 0, 20, { dirt: 0 });
    w.at(0, g + 0.9, 0, 0, () => merlons(w, R * 1.38, look, 1));
    for (const y of [h - 2.6, h + 3.4]) ring(8, R * 0.98, (x, z, _i, ry) => w.at(x, y, z, ry, () => { w.box(0.75, 2.2, 0.2, 'glow', look.glow); w.shape(archFrame(0.75, 2.3, 0.2), 0.4, look.wallSlot, look.trim); }));
    ring(4, R * 1.4, (x, z) => w.at(x, g - 2.4, z, 0, () => { w.lathe([[0.1, 0], [0.8, 1.6], [0.8, 5.4], [0.95, 5.7]], look.wallSlot, look.wall, 0, 0, 0, 10, { dirt: 0 }); w.at(0, 5.6, 0, 0, () => cap(0.85, 4.6, 10)); }), Math.PI / 4);
    w.lathe([[R * 0.88, 0], [R * 0.86, 5.6], [R * 1, 6]], look.wallSlot, look.wall, 0, g + 0.6, 0, 20, { dirt: 0 });
    ring(8, R * 0.88, (x, z, _i, ry) => w.box(0.6, 2.6, 0.2, 'glow', look.glow, x, g + 2.4, z, ry));
    w.at(0, g + 6.5, 0, 0, () => {
      cap(R, 17, 20);
      w.cyl(0.07, 0.09, 4, 'metal', GOLD, 0, 16.6, 0, 6).surface(6, 3, (u, v) => [u * 3.4, 20.2 - v * 1.5 - u * 0.2, Math.sin(u * 6) * 0.22], 'cloth', look.cloth);
    });
  });
}

function merlons(w: Writer, r: number, look: Look, h = 1.1): void {
  const n = Math.max(6, Math.round((TAU * r) / 2));
  w.lathe([[r - 0.1, 0], [r + 0.35, 0], [r + 0.35, 0.5], [r - 0.25, 0.5]], look.wallSlot, look.trim, 0, -0.05, 0, 24);
  ring(n, r + 0.05, (x, z, _i, ry) => w.box(((TAU * r) / n) * 0.56, h, 0.55, look.wallSlot, look.wall, x, 0.4, z, ry));
}

// ------------------------------------------------------------------------------------------------ walls and towers

export function drawWall(w: Writer, m: WallModule): void {
  if (m.look === 'none') return;
  const look = lookOf(m.look);
  const len = Math.hypot(m.x1 - m.x0, m.z1 - m.z0);
  const ry = Math.atan2(-(m.z1 - m.z0), m.x1 - m.x0);
  w.at((m.x0 + m.x1) / 2, m.y ?? 0, (m.z0 + m.z1) / 2, ry, () => {
    if (m.look === 'orc') {
      const n = Math.round(len / 0.95);
      for (let i = 0; i < n; i++) {
        const x = -len / 2 + ((i + 0.5) * len) / n;
        const h = m.h + (hash(i + m.x0) - 0.4) * 1.1;
        w.cyl(0.46, 0.52, h + 1, 'wood', look.wood, x, -1, 0, 7, { rz: (hash(i * 3 + m.z0) - 0.5) * 0.05 });
        w.cone(0.46, 1.1, 'wood', 0xb08a5a, x, h - 0.02, 0, 7);
      }
      for (const y of [1.6, m.h - 1.4]) for (const s of [-1, 1]) w.box(len, 0.3, 0.16, 'wood', look.trim, 0, y, s * 0.56);
      return;
    }
    w.box(len, m.h * 0.14 + 1, m.th + 0.7, look.wallSlot, look.trim, 0, -1, 0);
    w.box(len, m.h + 0.8, m.th, look.wallSlot, look.wall, 0, -0.8, 0);
    if (!m.walk) {
      w.box(len + 0.2, 0.45, m.th + 0.4, look.wallSlot, look.trim, 0, m.h - 0.3, 0);
      return;
    }
    // string course, corbelled parapet, merlons
    w.box(len, 0.4, m.th + 0.5, look.wallSlot, look.trim, 0, m.h * 0.72, 0);
    // the parapet stands on the outer side only: stairs come up on the inner one
    const inner = Math.sin(ry) * (m.x0 + m.x1) + Math.cos(ry) * (m.z0 + m.z1) > 0 ? -1 : 1;
    for (const s of [-1, 1]) {
      w.box(len, 0.6, 0.5, look.wallSlot, look.trim, 0, m.h - 0.5, s * (m.th / 2 + 0.1));
      if (s === inner) continue;
      w.box(len, 0.55, 0.45, look.wallSlot, look.wall, 0, m.h + 0.08, s * (m.th / 2 + 0.05));
      const n = Math.max(2, Math.round(len / 2.4));
      for (let i = 0; i < n; i++) {
        const x = -len / 2 + ((i + 0.5) * len) / n;
        w.box(1.25, 0.9, 0.45, look.wallSlot, look.wall, x, m.h + 0.6, s * (m.th / 2 + 0.05));
        if (look.pointed) w.cone(0.62, 0.9, look.wallSlot, look.trim, x, m.h + 1.48, s * (m.th / 2 + 0.05), 4, { ry: Math.PI / 4 });
      }
    }
    const b = Math.floor(len / 9);
    for (let i = 1; i < b; i++) {
      const x = -len / 2 + (i * len) / b;
      for (const s of [-1, 1]) w.slab([[0, -1], [1.4, -1], [0.75, m.h * 0.55], [0, m.h * 0.7]], 1.3, look.wallSlot, look.trim, x, 0, (s * m.th) / 2, { ry: s > 0 ? -HALF : HALF });
    }
  });
}

export function drawTower(w: Writer, m: TowerModule, y: number): void {
  const look = lookOf(m.look);
  const { r, h } = m;
  w.at(m.x, y, m.z, m.ry ?? 0, () => {
    if (m.look === 'lighthouse') {
      w.lathe([[r * 1.2, -4], [r * 1.2, 1.4], [r, 1.6], [r * 0.66, h - 3], [r * 0.95, h - 2.4], [r * 0.95, h - 1.8]], 'plaster', look.wall, 0, 0, 0, 24);
      for (const t of [0.24, 0.5, 0.76]) {
        const rr = r * (1 - 0.34 * t);
        w.lathe([[rr + 0.06, 0], [rr - 0.12, 3.2]], 'plaster', look.trim, 0, 1.6 + (h - 4.6) * t, 0, 24, { dirt: 0 });
      }
      w.cyl(r * 0.5, r * 0.5, 3, 'glow', look.glow, 0, h - 1.8, 0, 10).light(0, h, 0, 0xfff0c0);
      ring(8, r * 0.56, (x, z) => w.cyl(0.1, 0.1, 3, 'metal', 0x4a4a4a, x, h - 1.8, z, 6));
      ring(16, r * 0.9, (x, z) => w.cyl(0.05, 0.05, 1, 'metal', 0x4a4a4a, x, h - 1.8, z, 5));
      w.torus(r * 0.9, 0.06, 'metal', 0x4a4a4a, 0, h - 0.8, 0, { rx: HALF });
      w.lathe([[r * 0.78, 0], [r * 0.5, 1.2], [0.2, 2], [0.03, 3.4]], 'roof', look.roof, 0, h + 1.2, 0, 16, { dirt: 0 });
      return;
    }
    if (m.sides === 4) {
      const W = r * 2;
      w.box(W + 0.6, 2, W + 0.6, look.wallSlot, look.trim, 0, -1, 0).box(W, h + 0.5, W, look.wallSlot, look.wall, 0, -0.5, 0);
      for (const t of [0.42, 0.72, 0.99]) w.box(W + 0.5, 0.4, W + 0.5, look.wallSlot, look.trim, 0, h * t, 0);
      for (let i = 0; i < 4; i++) {
        w.at(0, h * 0.84, 0, i * HALF, () => {
          w.cyl(1.7, 1.7, 0.2, 'glow', 0xffe9b8, 0, 0, W / 2, 20, { rx: HALF }).torus(1.75, 0.16, 'metal', 0xc79a3a, 0, 0, W / 2 + 0.2);
          w.box(0.14, 1.3, 0.08, 'metal', 0x2a2a2a, 0, 0, W / 2 + 0.24).box(0.9, 0.14, 0.08, 'metal', 0x2a2a2a, 0.4, -0.07, W / 2 + 0.24);
        });
      }
      w.at(0, h, 0, 0, () => hipRoof(w, W, W, r * 2.4, look, 0.7));
      return;
    }
    const seg = m.sides ?? (look.pointed ? 8 : 18);
    const flat = seg <= 8;
    const o = { flat };
    w.lathe([[r * 1.2, -2], [r * 1.18, 0.6], [r * 1.02, h * 0.12 + 0.6], [r * 0.96, h * 0.78]], look.wallSlot, look.wall, 0, 0, 0, seg, o);
    w.lathe([[r * 0.96, h * 0.78], [r * 1.1, h * 0.78 + r * 0.24], [r * 1.1, h]], look.wallSlot, look.wall, 0, 0, 0, seg, o);
    w.lathe([[r * 0.9, 0], [r * 1.04, 0], [r * 1.04, 0.5], [r * 0.9, 0.5]], look.wallSlot, look.trim, 0, h * 0.5, 0, seg, o);
    w.lathe([[r, 0], [r * 1.2, 0.2], [r * 1.2, 0.7], [r * 0.2, 0.7]], look.wallSlot, look.trim, 0, h - 0.6, 0, seg, o);
    // windows
    const rows = Math.max(1, Math.floor(h / 8));
    w.on('detail', () => {
      for (let j = 0; j < rows; j++) {
        const yy = h * 0.22 + (j / rows) * h * 0.62;
        ring(4, r * 0.97, (x, z, _i, ry) => {
          w.at(x, yy, z, ry, () => {
            w.shape(archFrame(0.7, 1.8, 0.22, look.pointed), 0.5, look.wallSlot, look.trim);
            w.box(0.7, 1.7, 0.36, 'glow', look.glow);
          });
        }, j * 0.6 + 0.4);
      }
    });
    w.at(0, h, 0, 0, () => {
      if (m.roof === 'cone') w.lathe([[r * 1.34, 0], [r * 1.3, 0.2], [r * 0.8, r * 1.1], [r * 0.38, r * 2.4], [0.04, r * 4]], 'roof', look.roof, 0, 0.1, 0, seg, { dirt: 0 }).ball(r * 0.1, 'metal', 0xe8c868, 0, r * 4, 0, {}, 1);
      else if (m.roof === 'spike') {
        spire(w, r, r * 4.2, look);
        ring(4, r * 1.02, (x, z) => w.at(x, -0.4, z, 0, () => { w.cyl(0.36, 0.5, 2.6, look.wallSlot, look.trim, 0, 0, 0, 6); w.cone(0.5, 2.8, 'roof', look.roof, 0, 2.5, 0, 6); }), Math.PI / 4);
      } else if (m.roof === 'dome') onion(w, r * 0.94, look);
      else if (m.roof === 'crenel') merlons(w, r, look);
    });
  });
}

export function drawBlock(w: Writer, m: BlockModule, y: number): void {
  if (m.look === 'none') return;
  const look = lookOf(m.look);
  w.at(m.x, y, m.z, m.ry ?? 0, () => {
    w.box(m.w, m.h + 1, m.d, look.wallSlot, look.wall, 0, -1, 0).box(m.w + 0.4, 0.4, m.d + 0.4, look.wallSlot, look.trim, 0, m.h - 0.4, 0);
  });
}

// ------------------------------------------------------------------------------------------------ houses

function window_(w: Writer, look: Look, ww: number, wh: number): void {
  w.box(ww + 0.3, wh + 0.3, 0.16, 'wood', look.wood, 0, -0.15, 0);
  w.box(ww, wh, 0.2, 'glow', look.glow);
  w.box(0.09, wh, 0.26, 'wood', look.wood).box(ww, 0.09, 0.26, 'wood', look.wood, 0, wh * 0.5, 0);
}

export function drawHouse(w: Writer, m: HouseModule, y: number): void {
  const look = lookOf(m.look);
  const H = m.floors * 3.2;
  const { w: W, d: D } = m;
  const pick = hash(m.seed);
  const tint = (c: number, k: number): number => new THREE.Color(c).multiplyScalar(k).getHex();
  const wall = tint(look.wall, 0.86 + pick * 0.24);
  w.at(m.x, y, m.z, m.ry ?? 0, () => {
    w.box(W + 0.35, 1.5, D + 0.35, 'stone', tint(look.trim, 0.8), 0, -1, 0);
    w.box(W, H, D, look.wallSlot, wall);
    if (m.look === 'nanhvang') {
      // flat roof with parapet; every third house gets a dome, others a shade cloth
      w.box(W + 0.5, 0.35, D + 0.5, look.wallSlot, look.trim, 0, H - 0.1, 0);
      for (const s of [-1, 1]) w.box(W, 0.8, 0.3, look.wallSlot, wall, 0, H + 0.2, (s * D) / 2 - s * 0.15).box(0.3, 0.8, D - 0.6, look.wallSlot, wall, (s * W) / 2 - s * 0.15, H + 0.2, 0);
      if (pick < 0.3) w.at(0, H + 0.2, 0, 0, () => { w.cyl(2, 2.1, 1, look.wallSlot, look.trim, 0, 0, 0, 14); w.at(0, 1, 0, 0, () => onion(w, 1.9, look, look.roof, 16)); });
      else if (pick < 0.65) {
        w.on('detail', () => {
          const c = [0xb0301e, 0xd99a2b, 0x2f6a8a][(m.seed % 3) | 0];
          for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) w.cyl(0.08, 0.08, 2.4, 'wood', look.wood, x * 1.9, H + 0.2, z * 1.5, 5);
          w.surface(6, 4, (u, v) => [(u - 0.5) * 4.6, H + 2.6 - Math.sin(u * Math.PI) * Math.sin(v * Math.PI) * 0.45, (0.5 - v) * 3.8], 'cloth', c);
        });
      } else w.box(W * 0.45, 2.4, D * 0.5, look.wallSlot, wall, W * 0.2, H + 0.2, -D * 0.12).box(W * 0.45 + 0.4, 0.3, D * 0.5 + 0.4, look.wallSlot, look.trim, W * 0.2, H + 2.5, -D * 0.12);
    } else if (m.look === 'ashkar') {
      w.at(0, H, 0, pick < 0.5 ? 0 : HALF, () => gableRoof(w, pick < 0.5 ? W : D, pick < 0.5 ? D : W, 6.4, look, 0.35, 0.3));
      for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) w.at((x * W) / 2, 0, (z * D) / 2, 0, () => { w.cyl(0.35, 0.5, H + 1.6, look.wallSlot, look.trim, 0, 0, 0, 6); w.cone(0.5, 2.2, 'roof', look.roof, 0, H + 1.5, 0, 6); });
    } else {
      const turned = pick < 0.5;
      w.at(0, H, 0, turned ? HALF : 0, () => gableRoof(w, turned ? D : W, turned ? W : D, (turned ? D : W) * 0.48, { ...look, roof: tint(look.roof, 0.85 + hash(m.seed + 1) * 0.35) }));
      // timber frame
      for (const s of [-1, 1]) {
        for (const x of [-W / 2, W / 2]) w.box(0.26, H, 0.26, 'wood', look.wood, x, 0, (s * D) / 2);
        for (let f = 1; f <= m.floors; f++) w.box(W + 0.1, 0.24, 0.18, 'wood', look.wood, 0, f * 3.2 - 0.24, (s * (D + 0.06)) / 2);
      }
      const cx = turned ? W * 0.28 : W * 0.22;
      w.box(0.9, H * 0.35 + 4.4, 0.9, 'stone', 0x9a7a66, cx, H * 0.75, -D * 0.2).box(1.15, 0.3, 1.15, 'stone', 0x7a6a5e, cx, H * 1.1 + 4.3, -D * 0.2);
    }
    w.on('detail', () => {
      // door and windows
      w.at(0, 0, D / 2, 0, () => {
        w.shape(archFrame(1.3, 2.4, 0.25, look.pointed), 0.4, 'stone', look.trim);
        w.box(1.3, 2.35, 0.24, 'wood', look.wood).ball(0.09, 'metal', 0xc79a3a, 0.42, 1.1, 0.16, {}, 1);
        w.box(2, 0.25, 1, 'stone', look.trim, 0, -0.08, 0.5);
      });
      for (let f = 0; f < m.floors; f++) {
        const n = Math.max(2, Math.round(W / 3));
        for (let i = 0; i < n; i++) {
          const x = -W / 2 + ((i + 0.5) * W) / n;
          if (f > 0 || Math.abs(x) > 1.6) w.at(x, f * 3.2 + 1.1, D / 2 + 0.02, 0, () => window_(w, look, 0.95, 1.35));
          w.at(x, f * 3.2 + 1.1, -D / 2 - 0.02, Math.PI, () => window_(w, look, 0.95, 1.35));
        }
        for (const s of [-1, 1]) w.at((s * W) / 2 + s * 0.02, f * 3.2 + 1.1, D * 0.18, s * HALF, () => window_(w, look, 0.95, 1.35));
      }
      if (hash(m.seed + 5) < 0.35) w.at(1.25, 2.1, D / 2 + 0.35, 0, () => { w.cyl(0.14, 0.18, 0.4, 'glow', look.glow, 0, 0, 0, 6).box(0.08, 0.08, 0.5, 'metal', 0x3a3a3a, 0, 0.5, -0.2); }).light(1.25, 2.4, D / 2 + 1);
      if (m.look === 'port' && hash(m.seed + 8) < 0.3) w.surface(6, 3, (u, v) => [(u - 0.5) * 3, 2.75 - v * 0.7, D / 2 + v * 1.5], 'cloth', hash(m.seed * 1.37) < 0.5 ? look.cloth : 0xc2402e);
    });
  });
}

// ------------------------------------------------------------------------------------------------ halls

export function drawHall(w: Writer, m: HallModule, y: number): void {
  const look = lookOf(m.look);
  const { w: W, d: D, h: H, th } = m;
  w.at(m.x, y, m.z, m.ry ?? 0, () => {
    for (const side of ['s', 'n', 'e', 'w'] as const) {
      const at = hallSide(m, side);
      const ns = side === 's' || side === 'n';
      const len = ns ? W : D - th * 2;
      const { doors } = hallWallPieces(m, side);
      w.at(at.x, 0, at.z, at.ry, () => {
        // the opening goes to the floor: carve it out of the outline instead of leaving a sill
        if (doors.length) {
          const s = new THREE.Shape();
          s.moveTo(-len / 2, -0.8);
          for (const d of doors) {
            const hw = (d.to - d.from) / 2;
            const c = (d.from + d.to) / 2;
            const spring = d.h - hw * (look.pointed ? 1.5 : 1);
            s.lineTo(d.from, -0.8);
            s.lineTo(d.from, spring);
            if (look.pointed) {
              s.quadraticCurveTo(d.from, spring + hw * 0.9, c, d.h);
              s.quadraticCurveTo(d.to, spring + hw * 0.9, d.to, spring);
            } else s.absarc(c, spring, hw, Math.PI, 0, true);
            s.lineTo(d.to, -0.8);
          }
          s.lineTo(len / 2, -0.8);
          s.lineTo(len / 2, H);
          s.lineTo(-len / 2, H);
          s.closePath();
          w.shape(s, th, look.wallSlot, look.wall);
        } else {
          w.slab([[-len / 2, -0.8], [len / 2, -0.8], [len / 2, H], [-len / 2, H]], th, look.wallSlot, look.wall);
        }
        for (const d of doors) {
          const c = (d.from + d.to) / 2;
          w.shape(archFrame(d.to - d.from, d.h, 0.5, look.pointed), th + 0.5, look.wallSlot === 'wood' ? 'wood' : 'stone', look.trim, c, 0, 0);
          w.on('detail', () => {
            for (const s of [-1, 1]) {
              const x = c + s * ((d.to - d.from) / 2 + 1.1);
              w.at(x, Math.min(3, d.h * 0.6), th / 2 + 0.2, 0, () => { w.box(0.12, 0.7, 0.12, 'metal', 0x3a3232).cyl(0.22, 0.1, 0.35, 'metal', 0x3a3232, 0, 0.5, 0.2, 6).cone(0.2, 0.6, look.cold ? 'glow' : 'fire', look.cold ? look.glow : 0xffa030, 0, 0.8, 0.2, 5); }).light(x, 3.6, th / 2 + 1, look.cold ? look.glow : undefined);
            }
          });
        }
        // blind windows between the doors, bright from inside and out
        const n = Math.max(1, Math.floor(len / 6));
        w.on('detail', () => {
          for (let i = 0; i < n; i++) {
            const x = -len / 2 + ((i + 0.5) * len) / n;
            if (doors.some((d) => x > d.from - 1.6 && x < d.to + 1.6)) continue;
            const wh = Math.min(4, H * 0.42);
            w.at(x, H * 0.38, 0, 0, () => { w.shape(archFrame(1.2, wh, 0.28, look.pointed), th + 0.3, look.wallSlot, look.trim); w.box(1.2, wh * 0.93, th + 0.12, 'glow', look.glow); });
          }
        });
        if (ns) for (const s of [-1, 1]) w.box(1.4, H + 0.9, 1.4, look.wallSlot, look.trim, (s * W) / 2 - s * 0.4, -0.8, th / 2 - 0.4);
      });
    }
    w.box(W - 0.02, 0.5, D - 0.02, look.wallSlot === 'plaster' ? 'wood' : look.wallSlot, look.floor, 0, H, 0, 0, { dirt: 0 });
    w.box(W - th, 0.1, D - th, 'stone', look.hallFloor ?? look.floor, 0, -0.06, 0, 0, { dirt: 0 });
    w.on('detail', () => {
      const s = m.doors.find((d) => d.side === 's');
      if (s && D >= 20) w.box(Math.min(3, s.w * 0.6), 0.06, D * 0.86, 'cloth', look.cloth, 0, 0.03, 0, 0, { dirt: 0 });
      if (Math.min(W, D) > 9) {
        const cy = H - 2.4;
        w.torus(1.3, 0.09, 'metal', 0x8a6a30, 0, cy, 0, { rx: HALF }).cyl(0.04, 0.04, 2.4, 'metal', 0x4a3a28, 0, cy, 0, 4);
        ring(8, 1.3, (x, z) => w.cone(0.12, 0.4, look.cold ? 'glow' : 'fire', look.cold ? look.glow : 0xffb850, x, cy + 0.08, z, 5));
        w.light(0, cy - 0.6, 0, look.cold ? look.glow : undefined);
      }
    });
    w.at(0, H + 0.45, 0, 0, () => {
      if (m.roof === 'gable') {
        const turned = W > D;
        w.at(0, 0, 0, turned ? HALF : 0, () => gableRoof(w, turned ? D : W, turned ? W : D, (turned ? D : W) * 0.5, look, 1.1, 0.35, look.wallSlot, look.roofSlot === 'cloth' ? 'wood' : look.roofSlot));
        if (m.look === 'orc') for (const s of [-1, 1]) w.at(0, W * 0.5 + 0.4, (s * D) / 2 + s * 1.1, 0, () => { for (const q of [-1, 1]) w.tube([[0, 0, 0], [q * 1.4, 0.7, 0], [q * 2, 2.6, 0.2]], [0.36, 0.06], 'plaster', 0xe4d8ba, 8, 6); w.ball(0.7, 'plaster', 0xe4d8ba, 0, 0, 0.1, { sy: 0.9 }, 2); });
      } else if (m.roof === 'hip') hipRoof(w, W, D, Math.min(W, D) * 0.42, look);
      else if (m.roof === 'dome') {
        const R = Math.min(W, D) * (m.look === 'ice' ? 0.5 : 0.34);
        if (m.look === 'ice') w.lathe([[R * 1.12, -1], [R * 1.05, R * 0.2], [R * 0.86, R * 0.55], [R * 0.45, R * 0.84], [0.01, R * 0.92]], 'ice', look.roof, 0, 0, 0, 18, { flat: true });
        else {
          w.box(W + 0.8, 0.7, D + 0.8, look.wallSlot, look.trim, 0, -0.3, 0);
          w.cyl(R * 1.08, R * 1.14, 3.6, look.wallSlot, look.wall, 0, 0.3, 0, 28);
          ring(12, R * 1.1, (x, z, _i, ry) => w.at(x, 0.8, z, ry, () => { w.box(1, 2.2, 0.3, 'glow', look.glow); w.shape(archFrame(1, 2.3, 0.2), 0.4, look.wallSlot, look.trim); }));
          w.at(0, 3.9, 0, 0, () => onion(w, R, look, look.roof, 36));
          for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) w.at(x * (W / 2 - 1.8), 0.3, z * (D / 2 - 1.8), 0, () => { w.cyl(1.3, 1.4, 2, look.wallSlot, look.trim, 0, 0, 0, 14); w.at(0, 2, 0, 0, () => onion(w, 1.25, look, look.roof, 14)); });
        }
      } else if (m.roof === 'palace') palaceRoof(w, W, D, look);
      else if (m.roof === 'spike') {
        const h = W * 0.86;
        gableRoof(w, W, D, h, look, 0.5, 0.5);
        for (const s of [-1, 1]) {
          for (let i = 0; i < 5; i++) {
            const z = -D / 2 + 2 + (i * (D - 4)) / 4;
            // flying buttress and pinnacle
            w.at((s * W) / 2, -0.4, z, 0, () => {
              w.box(1.4, 6, 1.4, look.wallSlot, look.trim, s * 0.8, -4, 0);
              w.cone(1, 5.4, 'roof', look.roof, s * 0.8, 1.9, 0, 6);
            });
          }
          w.at(0, h - 0.4, (s * D) / 2, 0, () => spire(w, 1.1, 9, look, 6));
        }
        w.at(0, h * 0.86, 0, 0, () => { w.cyl(2.1, 2.6, 6, look.wallSlot, look.wall, 0, -1.4, 0, 8); ring(8, 2.25, (x, z, _i, ry) => w.box(0.6, 2.4, 0.3, 'glow', look.glow, x, 1, z, ry), Math.PI / 8); w.at(0, 4.5, 0, 0, () => spire(w, 2.4, 17, look)); });
        // rose window over the door
        w.at(0, h * 0.34, D / 2 + 0.1, 0, () => { w.cyl(2.3, 2.3, 0.3, 'glow', look.glow, 0, 0, 0, 20, { rx: HALF }); w.torus(2.4, 0.3, look.wallSlot, look.trim, 0, 0, 0.3); for (let i = 0; i < 6; i++) w.box(0.2, 4.6, 0.3, look.wallSlot, look.trim, Math.sin((i / 6) * Math.PI) * 2.3, -Math.cos((i / 6) * Math.PI) * 2.3, 0.35, 0, { rz: (i / 6) * Math.PI, dirt: 0 }); });
      } else if (m.roof === 'pagoda') {
        let half = W / 2 + 2.6;
        let yy = -0.6;
        for (let i = 0; i < 5; i++) {
          const inner = half * 0.42;
          w.at(0, yy, 0, 0, () => {
            pagodaRoof(w, half, inner, half * 0.34, look);
            const next = half * 0.86;
            if (i < 4) {
              const b = next - 2.3;
              w.box(b * 2, 3.2, b * 2, 'plaster', look.wall, 0, half * 0.12, 0);
              for (let s = 0; s < 4; s++) w.at(0, half * 0.12, 0, s * HALF, () => {
                for (const x of [-1, -0.33, 0.33, 1]) w.box(0.3, 3.2, 0.3, 'wood', look.trim, x * b, 0, b);
                w.box(b * 2 + 1.5, 0.16, 0.7, 'wood', look.trim, 0, 1.2 + half * 0.1, b + 0.35);
                w.box(b * 0.5, 1.2, 0.12, 'glow', look.glow, 0, 1.7 + half * 0.06, b + 0.02);
              });
            } else {
              w.lathe([[0.5, 0], [0.7, 0.3], [0.25, 0.7], [0.25, 1], [0.6, 1.2], [0.2, 1.5], [0.5, 1.8], [0.16, 2.1], [0.4, 2.4], [0.1, 2.7], [0.02, 5]], 'metal', 0xd9a83a, 0, half * 0.3, 0, 10);
            }
            half = next;
          });
          yy += 3.2 + half * 0.1;
        }
      } else if (m.roof === 'crenel') {
        w.box(W + 1, 0.8, D + 1, look.wallSlot, look.trim, 0, -0.3, 0).box(W * 0.62, 2.4, D * 0.62, look.wallSlot, look.wall, 0, 0.4, 0).box(W * 0.7, 0.5, D * 0.7, look.wallSlot, look.trim, 0, 2.8, 0);
        w.lathe([[1.3, 0], [1.5, 0.5], [0.9, 1.1]], 'metal', 0xc79a3a, 0, 3.3, 0, 12).lathe([[0.8, 0], [1, 0.9], [0.4, 2.2], [0.02, 3.4]], 'fire', look.glow, 0, 4.2, 0, 8).light(0, 6, 0, look.glow);
      }
    });
  });
}

// ------------------------------------------------------------------------------------------------ columns, stairs, floors

export function drawColumn(w: Writer, m: ColumnModule, y: number): void {
  if (m.look === 'none') return;
  const { r, h } = m;
  w.at(m.x, y, m.z, m.ry ?? 0, () => {
    if (m.look === 'stake') {
      w.cyl(r * 0.8, r, h, 'wood', 0x654628, 0, -0.4, 0, 6, { rz: (hash(m.x) - 0.5) * 0.16 }).cone(r * 0.8, 0.8, 'wood', 0xb08a5a, 0, h - 0.42, 0, 6);
      return;
    }
    if (m.look === 'watchpost') {
      const k = lookOf('orc');
      w.cyl(r * 0.8, r, h + 1, 'wood', k.wood, 0, -1, 0, 8).cone(r * 0.9, 2.4, 'wood', k.trim, 0, h, 0, 8);
      w.at(0, h * 0.62, r, 0, () => { w.ball(0.7, 'plaster', 0xe4d8ba, 0, 0, 0.3, { sy: 1.1 }, 2); for (const s of [-1, 1]) w.tube([[s * 0.5, 0.3, 0.3], [s * 1.3, 0.6, 0.4], [s * 1.5, 1.6, 0.5]], [0.2, 0.03], 'plaster', 0xe4d8ba, 6, 5); });
      return;
    }
    if (m.look === 'obelisk') {
      const k = lookOf('catdo');
      w.box(r * 2.6, 1.6, r * 2.6, 'stone', k.trim, 0, -0.6, 0).add(new THREE.CylinderGeometry(0.62, 1, 1, 4).rotateY(Math.PI / 4).translate(0, 0.5, 0), 'stone', k.wall, 0, 1, 0, { sx: r * 1.3, sy: h - 2.6, sz: r * 1.3, flat: true });
      w.cone(r * 0.82, 1.6, 'metal', 0xe8b44a, 0, h - 1.6, 0, 4, { ry: Math.PI / 4 });
      w.on('detail', () => { for (let i = 0; i < 4; i++) for (let j = 0; j < 6; j++) w.at(0, 2.4 + j * 1.9, 0, i * HALF, () => w.box(0.5 + hash(i * 7 + j) * 0.5, 0.5, 0.1, 'glow', k.glow, 0, 0, r * (0.9 - j * 0.045), 0, { rx: -0.02 })); });
      return;
    }
    if (m.look === 'storm') {
      const k = lookOf('storm');
      w.rock(r * 1.25, h * 0.34, 'rock', 0x4e5664, 0, -5, 0, m.x, { rough: 0.3 });
      w.add(new THREE.CylinderGeometry(0.8, 1, 1, 6, 1).translate(0, 0.5, 0), 'stone', k.wall, 0, -4, 0, { sx: r * 0.86, sy: h + 4, sz: r * 0.86, flat: true });
      for (const t of [0.34, 0.6, 0.86]) w.cyl(r * 0.92, r * 0.98, 1.5, 'metal', 0xb58a3c, 0, h * t, 0, 6);
      for (let i = 0; i < 6; i++) w.at(0, 0, 0, ((i + 0.5) / 6) * TAU, () => { for (let j = 0; j < 5; j++) w.box(0.7, 2.2 + hash(i + j * 9) * 2.4, 0.3, 'glow', k.glow, 0, h * (0.4 + j * 0.105), r * (0.71 - j * 0.014)); });
      w.cyl(r * 1.1, r * 0.8, 2, 'stone', k.trim, 0, h, 0, 6);
      ring(5, r * 0.8, (x, z, _i, ry) => w.at(x, h + 1.6, z, ry, () => w.tube([[0, 0, 0], [0, 4, 0.8], [0, 8, -r * 0.5]], [0.7, 0.08], 'metal', 0xb58a3c, 8, 6)));
      w.ball(r * 0.36, 'glow', 0xd8f2ff, 0, h + 6, 0, {}, 2).light(0, h + 6, 0, 0x9fd8ff);
      return;
    }
    const k = lookOf(m.look);
    const dk = m.look === 'maze' || m.look === 'drow';
    const slot: Slot = k.wallSlot === 'plaster' ? 'stone' : k.wallSlot;
    const seg = k.pointed || dk ? 8 : 16;
    w.box(r * 2.7, r * 0.5 + 0.4, r * 2.7, slot, k.trim, 0, -0.4, 0);
    w.lathe([[r * 1.3, r * 0.5], [r * 1.34, r * 0.72], [r * 1.06, r * 0.95], [r, r * 1.2], [r * 0.86, h - r * 1.5], [r * 0.96, h - r * 1.35], [r * 0.9, h - r * 1.1], [r * 1.36, h - r * 0.5]], slot, k.wall, 0, 0, 0, seg, { flat: seg <= 8 });
    w.box(r * 2.9, r * 0.5, r * 2.9, slot, k.trim, 0, h - r * 0.5, 0);
    if (m.look === 'dwarf') w.on('inside', () => { for (let i = 0; i < 4; i++) w.at(0, h * 0.28, 0, i * HALF, () => { w.box(0.5, 2.6, 0.1, 'glow', k.glow, 0, 0, r * 0.99).box(r * 1.5, 0.4, r * 2.05, 'metal', k.trim, 0, 3.2, 0); }); });
  });
}

export function drawStairs(w: Writer, m: StairsModule, y: number): void {
  const look = lookOf(m.look);
  const run = m.run - (m.landing ?? 0.6);
  const n = Math.max(2, Math.round(m.rise / 0.32));
  const deep = Math.min(1.2, m.rise * 0.4);
  w.at(m.x, y, m.z, m.ry ?? 0, () => {
    for (let i = 0; i < n; i++) {
      const z0 = (run * i) / n;
      const top = (m.rise * (i + 0.65)) / n;
      const h = i ? Math.min(top + 0.6, m.rise * 0.5 + deep) : top + 0.6;
      w.box(m.w, h, m.run - z0 > run / n + 0.4 ? run / n + 0.4 : m.run - z0, 'stone', i % 2 ? look.floor : look.trim, 0, top - h, (z0 + Math.min(m.run, z0 + run / n + 0.4)) / 2, 0, { dirt: 0 });
    }
    w.box(m.w, 0.5, m.run - run, 'stone', look.floor, 0, m.rise - 0.5, run + (m.run - run) / 2, 0, { dirt: 0 });
    // solid cheeks on both sides
    for (const s of [-1, 1]) {
      const end = m.rise + (m.open ? -0.05 : 0.5);
      w.slab([[0, -0.8], [m.run, -0.8], [m.run, end], [run, end], [0, m.open ? 0 : 0.55]], 0.5, 'stone', look.wall, (s * (m.w + 0.5)) / 2, 0, 0, { ry: -HALF });
    }
  });
}

/** Posts and rail along a list of points; skips the openings. `y` = floor height. */
function railing(w: Writer, look: Look, pts: Array<[number, number]>, y: number, gaps: readonly Opening[], ox: number, oz: number, ry: number): void {
  const wood = look.wallSlot === 'wood' || look === lookOf('sylvaris') || look === lookOf('oni');
  const c = Math.cos(ry);
  const s = Math.sin(ry);
  const free = (x: number, z: number): boolean => {
    const gx = ox + x * c + z * s;
    const gz = oz - x * s + z * c;
    return !gaps.some((g) => Math.abs(g.y - y) < 1.5 && Math.hypot(g.x - gx, g.z - gz) < g.r);
  };
  for (let i = 0; i < pts.length; i++) {
    const [x, z] = pts[i];
    if (!free(x, z)) continue;
    if (wood) w.box(0.16, 1.05, 0.16, 'wood', look.wood, x, y - 0.02, z);
    else w.lathe([[0.22, 0], [0.22, 0.12], [0.1, 0.24], [0.17, 0.5], [0.1, 0.78], [0.2, 0.9]], 'stone', look.trim, x, y - 0.02, z, 6, { dirt: 0 });
    const q = pts[i + 1];
    if (!q || !free(q[0], q[1])) continue;
    const len = Math.hypot(q[0] - x, q[1] - z);
    if (len > 3.5) continue;
    w.box(len + 0.08, wood ? 0.13 : 0.2, wood ? 0.2 : 0.42, wood ? 'wood' : 'stone', look.trim, (x + q[0]) / 2, y + (wood ? 0.96 : 0.86), (z + q[1]) / 2, Math.atan2(-(q[1] - z), q[0] - x), { dirt: 0 });
  }
}

export function drawDeck(w: Writer, m: DeckModule, y: number, gaps: readonly Opening[]): void {
  const look = lookOf(m.look);
  const { w: W, d: D, top } = m;
  const low = m.bottom <= 0.3 ? m.bottom - 1 : m.bottom;
  w.at(m.x, y, m.z, m.ry ?? 0, () => {
    w.box(W, top - low - 0.3, D, 'stone', look.wall, 0, low, 0);
    w.box(W + (top > 0.5 ? 0.6 : 0), 0.32, D + (top > 0.5 ? 0.6 : 0), 'stone', look.floor, 0, top - 0.32, 0, 0, { dirt: 0 });
    if (top > 2) {
      w.box(W + 0.5, 0.5, D + 0.5, 'stone', look.trim, 0, 0, 0);
      if (m.look === 'vayxanh') {
        // carved band of scales and creeping vines
        w.on('detail', () => {
          const n = Math.round(W / 2.6);
          for (let s = 0; s < 4; s++) w.at(0, top - 2.4, 0, s * HALF, () => {
            for (let i = 0; i < n; i++) {
              const x = -W / 2 + ((i + 0.5) * W) / n;
              if (Math.abs(x) < 4.6 && s % 2 === 0) continue;
              w.cyl(1, 1, 0.3, 'stone', look.trim, x, 0.6, W / 2, 6, { rx: HALF });
              if (hash(i * 3.1 + s + top) < 0.4) w.crown(1, 0x5f8a3a, x, 1.4, W / 2 + 0.2, 14, i + top, { flat: 1, size: 0.9 });
            }
          });
        });
      }
    }
  });
  if (m.rail) {
    const pts = (x0: number, z0: number, x1: number, z1: number): Array<[number, number]> => {
      const n = Math.max(1, Math.round(Math.hypot(x1 - x0, z1 - z0) / 2));
      return Array.from({ length: n + 1 }, (_, i) => [x0 + ((x1 - x0) * i) / n, z0 + ((z1 - z0) * i) / n]);
    };
    const a = W / 2 - 0.1;
    const b = D / 2 - 0.1;
    w.at(m.x, y, m.z, m.ry ?? 0, () => w.on('detail', () => {
      for (const q of [pts(-a, b, a, b), pts(a, b, a, -b), pts(a, -b, -a, -b), pts(-a, -b, -a, b)]) railing(w, look, q, top, gaps, m.x, m.z, m.ry ?? 0);
    }));
  }
}

export function drawDisc(w: Writer, m: DiscModule, y: number, gaps: readonly Opening[]): void {
  const look = lookOf(m.look);
  const wood = look.wallSlot === 'wood' || m.look === 'sylvaris';
  const ri = m.ri ?? 0;
  const seg = Math.max(24, Math.round(m.r * 2));
  w.at(m.x, y, m.z, 0, () => {
    const t = Math.min(0.5, m.top - m.bottom);
    if (wood) {
      w.lathe([[ri || 0.01, m.top - t], [m.r - 0.3, m.top - t], [m.r, m.top - t + 0.12], [m.r, m.top]], 'wood', look.wood, 0, 0, 0, seg, { dirt: 0 });
      // radial planks
      const n = Math.round(m.r * 2.4);
      const g = new THREE.RingGeometry(ri || 0.01, m.r, seg, 1).rotateX(-HALF);
      w.add(g, 'wood', look.floor, 0, m.top - 0.005, 0, { dirt: 0 });
      w.on('detail', () => { for (let i = 0; i < n; i++) w.at(0, m.top, 0, (i / n) * TAU, () => w.box(0.07, 0.03, m.r - ri - 0.1, 'wood', look.wood, 0, -0.01, (ri + m.r) / 2)); });
      // brackets down to the trunk
      const b = Math.max(5, Math.round(m.r / 2));
      const inner = ri ? ri * 0.72 : 1.8;
      for (let i = 0; i < b; i++) w.at(0, 0, 0, (i / b) * TAU, () => w.tube([[0, m.top - m.r * 0.42 - 1, inner], [0, m.top - m.r * 0.18 - 0.6, inner + (m.r - inner) * 0.45], [0, m.top - t, m.r - 0.6]], [0.42, 0.2], 'wood', look.wood, 6, 6));
    } else if (ri) {
      // gallery around a tower: corbelled ring with a low kerb
      w.lathe([[ri, m.top - 2.6], [m.r - 0.7, m.top - 0.9], [m.r, m.top - 0.7], [m.r, m.top + 0.22], [m.r - 0.3, m.top + 0.22], [m.r - 0.3, m.top + 0.01], [ri, m.top + 0.01]], look.wallSlot, look.trim, 0, 0, 0, seg, { flat: true });
    } else {
      const low = m.bottom - 0.5;
      w.lathe([[m.r + 0.4, low], [m.r + 0.4, m.top - 0.5], [m.r + 0.7, m.top - 0.4], [m.r + 0.7, m.top - 0.1], [m.r, m.top]], 'stone', look.wall, 0, 0, 0, seg);
      w.add(new THREE.CircleGeometry(m.r + 0.05, seg).rotateX(-HALF), 'stone', look.floor, 0, m.top, 0, { dirt: 0 });
      w.on('detail', () => { for (const k of [0.4, 0.72]) w.add(new THREE.RingGeometry(m.r * k, m.r * k + 0.35, seg).rotateX(-HALF), 'stone', look.trim, 0, m.top + 0.015, 0, { dirt: 0 }); });
    }
    if (m.rail) {
      const n = Math.round((TAU * m.r) / 1.9);
      const pts = Array.from({ length: n + 1 }, (_, i): [number, number] => [Math.cos((i / n) * TAU) * (m.r - 0.2), Math.sin((i / n) * TAU) * (m.r - 0.2)]);
      w.on('detail', () => railing(w, look, pts, m.top, gaps, m.x, m.z, 0));
    }
  });
}

/** `exits`: heights where the ramp meets a platform and its railing stays open. */
export function drawHelix(w: Writer, m: HelixModule, y: number, exits: readonly number[]): void {
  const look = lookOf(m.look);
  const mid = (m.ri + m.ro) / 2;
  const n = Math.round((TAU * m.turns * mid) / 0.85);
  const at = (t: number): { a: number; y: number } => ({ a: m.a0 + t * m.turns * TAU, y: m.y0 + (m.y1 - m.y0) * t });
  w.at(m.x, y, m.z, 0, () => {
    for (let i = 0; i < n; i++) {
      const p = at((i + 0.5) / n);
      const dw = ((TAU * m.turns * mid) / n) * 0.93;
      // plank that widens outwards
      const s = new THREE.Shape([new THREE.Vector2(m.ri - 0.3, (-dw / 2) * (m.ri / mid)), new THREE.Vector2(m.ro, (-dw / 2) * (m.ro / mid)), new THREE.Vector2(m.ro, (dw / 2) * (m.ro / mid)), new THREE.Vector2(m.ri - 0.3, (dw / 2) * (m.ri / mid))]);
      const g = new THREE.ExtrudeGeometry(s, { depth: 0.16, bevelEnabled: false }).rotateX(-HALF);
      w.add(g, 'wood', i % 2 ? look.floor : look.trim, 0, p.y - 0.17, 0, { ry: -p.a, dirt: 0 });
    }
    const line = (r: number, dy: number, k: number, c: number): void => {
      const pts = Array.from({ length: Math.round(m.turns * 14) + 1 }, (_, i): [number, number, number] => {
        const p = at(i / Math.round(m.turns * 14));
        return [Math.cos(p.a) * r, p.y + dy, Math.sin(p.a) * r];
      });
      w.tube(pts, k, 'wood', c, Math.round(m.turns * 56), 5);
    };
    line(m.ro - 0.15, -0.42, 0.24, look.wood);
    line(m.ri + 0.6, -0.42, 0.2, look.wood);
    w.on('detail', () => {
      const posts = Math.round((TAU * m.turns * m.ro) / 2.2);
      for (let i = 0; i <= posts; i++) {
        const p = at(i / posts);
        if (exits.some((e) => Math.abs(e - p.y) < 1.2)) continue;
        const q = at((i + 1) / posts);
        if (i < posts && !exits.some((e) => Math.abs(e - q.y) < 1.2)) {
          const r = m.ro - 0.08;
          w.tube([[Math.cos(p.a) * r, p.y + 0.98, Math.sin(p.a) * r], [Math.cos((p.a + q.a) / 2) * r, (p.y + q.y) / 2 + 0.98, Math.sin((p.a + q.a) / 2) * r], [Math.cos(q.a) * r, q.y + 0.98, Math.sin(q.a) * r]], 0.08, 'wood', look.trim, 2, 5);
        }
        w.box(0.13, 1.3, 0.13, 'wood', look.wood, Math.cos(p.a) * (m.ro - 0.08), p.y - 0.3, Math.sin(p.a) * (m.ro - 0.08), -p.a);
        if (i % 6 === 3) {
          const x = Math.cos(p.a) * (m.ro - 0.08);
          const z = Math.sin(p.a) * (m.ro - 0.08);
          w.cyl(0.13, 0.17, 0.4, 'glow', look.glow, x, p.y + 1.04, z, 6);
          if (i % 12 === 3) w.light(x, p.y + 1.6, z, look.glow);
        }
      }
    });
  });
}

export function drawSpan(w: Writer, m: SpanModule): void {
  const look = lookOf(m.look);
  const len = Math.hypot(m.x1 - m.x0, m.z1 - m.z0);
  const ry = Math.atan2(m.x1 - m.x0, m.z1 - m.z0);
  const h = (t: number): number => m.y0 + (m.y1 - m.y0) * t - m.sag * 4 * t * (1 - t);
  w.at((m.x0 + m.x1) / 2, 0, (m.z0 + m.z1) / 2, ry, () => {
    const n = Math.round(len / 0.42);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      const slope = Math.atan2(h(t + 0.01) - h(t - 0.01), len * 0.02);
      w.box(m.w, 0.09, 0.34, 'wood', i % 3 ? look.floor : look.wood, 0, h(t) - 0.09, (t - 0.5) * len, 0, { rx: -slope, rz: (hash(i) - 0.5) * 0.03, dirt: 0 });
    }
    for (const s of [-1, 1]) {
      const line = (dy: number, r: number): void => { w.tube(Array.from({ length: 9 }, (_, i): [number, number, number] => [(s * m.w) / 2, h(i / 8) + dy, (i / 8 - 0.5) * len]), r, 'wood', 0xb59a68, 20, 5); };
      line(-0.12, 0.07);
      line(1, 0.05);
      w.on('detail', () => { for (let i = 1; i < 12; i++) w.cyl(0.025, 0.025, 1.1, 'wood', 0xb59a68, (s * m.w) / 2, h(i / 12) - 0.12, (i / 12 - 0.5) * len, 4); });
    }
  });
}

// ------------------------------------------------------------------------------------------------ rocks and trees

export function crystal(w: Writer, r: number, h: number, color: number, seed: number, slot: Slot = 'ice'): void {
  const spike = (x: number, z: number, rr: number, hh: number, rx: number, rz: number): void => {
    w.at(x, -0.6, z, hash(seed + x) * 3, () => {
      w.cyl(rr * 0.82, rr, hh * 0.72 + 0.6, slot, color, 0, 0, 0, 6, { dirt: 0.35 });
      w.cone(rr * 0.82, hh * 0.3, slot, color, 0, hh * 0.72 + 0.59, 0, 6, { dirt: 0 });
    }, 1, rx, rz);
  };
  spike(0, 0, r * 0.52, h, (hash(seed) - 0.5) * 0.12, (hash(seed + 1) - 0.5) * 0.12);
  const n = 4 + (seed % 3);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + hash(seed + i);
    const k = 0.32 + hash(seed * 3 + i) * 0.36;
    spike(Math.cos(a) * r * 0.56, Math.sin(a) * r * 0.56, r * 0.3, h * k, Math.sin(a) * 0.32, -Math.cos(a) * 0.32);
  }
}

export function drawRock(w: Writer, m: RockModule, y: number): void {
  const { r, h, seed } = m;
  w.at(m.x, y, m.z, 0, () => {
    switch (m.look) {
      case 'ice_crystal':
        crystal(w, r * 1.2, h, [0xa8dcf4, 0xc4ecfa, 0x8fc8ea][seed % 3], seed);
        return;
      case 'sea_stack':
        w.rock(r * 1.15, h + 8, 'rock', 0x6e6a66, 0, -8, 0, seed, { rough: 0.34, taper: 0.34, top: 0x6f8a4a });
        for (let i = 0; i < 4; i++) { const a = i * 1.7 + seed; w.rock(r * 0.5, r * 0.7, 'rock', 0x5e5a56, Math.cos(a) * r * 1.2, -1, Math.sin(a) * r * 1.2, seed + i, { detail: 2 }); }
        return;
      case 'needle':
        w.rock(r * 1.15, h + 8, 'rock', 0xb48a66, 0, -8, 0, seed, { rough: 0.32, taper: 0.3, top: 0xa8a070 });
        for (let i = 0; i < 3; i++) { const a = i * 2.2 + seed; w.rock(r * 0.55, h * (0.22 + 0.12 * i) + 6, 'rock', 0xa67c5a, Math.cos(a) * r * 0.95, -6, Math.sin(a) * r * 0.95, seed + i, { taper: 0.6 }); }
        return;
      case 'storm':
        w.rock(r * 1.1, h, 'rock', 0x545c6a, 0, -1, 0, seed, { rough: 0.36, top: 0xd8e4ee });
        w.on('detail', () => crystal(w, r * 0.4, h * 0.8, 0x8fd0ff, seed, 'ice'));
        return;
      case 'menhir':
        w.rock(r * 0.86, h + 1, 'rock', 0x7e7a6c, 0, -1, 0, seed, { rough: 0.2, taper: 0.5, top: 0x6d7a48 });
        w.on('detail', () => { for (let i = 0; i < 3; i++) w.box(0.5, 0.12, 0.2, 'glow', 0x9affc0, (i % 2) * 0.2 - 0.1, h * 0.35 + i * 0.5, r * 0.74, 0, { rz: i * 0.8 }); });
        return;
      case 'pillar':
        w.rock(r * 1.1, h * 0.62, 'rock', 0x7c684c, 0, -0.5, 0, seed, { taper: 0.55 });
        w.at(0, h + 0.4, 0, 1, () => w.rock(r * 1.3, h * 0.62, 'rock', 0x7c684c, 0, 0, 0, seed + 5, { taper: 0.55 }), 1, Math.PI);
        return;
      default:
        w.rock(r, h, 'rock', 0x8e887e, 0, -0.3, 0, seed);
    }
  });
}

function trunk(w: Writer, r: number, h: number, color: number, flare: number, taper: number, seed: number): void {
  const N = 40;
  const M = Math.max(10, Math.round(h / 3));
  const g = new THREE.CylinderGeometry(1, 1, 1, N, M, true).translate(0, 0.5, 0);
  const p = g.attributes.position;
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const t = p.getY(i);
    const a = Math.atan2(p.getZ(i), p.getX(i));
    // deep vertical ridges that twist a little and widen into the roots
    const ridge = Math.abs(Math.sin(a * 4.5 + t * 2.2 + seed)) * 0.6 + Math.abs(Math.sin(a * 9 - t * 3 + seed * 2)) * 0.4;
    const low = Math.exp((-t * h) / (r * 1.1));
    const k = (1 - taper * t) * (0.9 + 0.12 * ridge + flare * low * (0.55 + 0.75 * ridge)) + 0.03 * noise3(a * 3, t * h * 0.2, seed);
    p.setXYZ(i, Math.cos(a) * r * k, t * h, Math.sin(a) * r * k);
    const c = 0.62 + 0.46 * ridge + 0.1 * noise3(a * 6, t * h * 0.5, seed);
    col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = c;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  w.add(g, 'wood', color, 0, -3, 0, { uv: [TAU * r, h] });
}

export function drawTree(w: Writer, m: TreeModule, y: number): void {
  const { r, h, seed } = m;
  w.at(m.x, y, m.z, 0, () => {
    if (m.look === 'sakura') {
      const lean = (hash(seed) - 0.5) * 1.6;
      w.tube([[0, -0.5, 0], [lean * 0.4, h * 0.3, 0.2], [lean, h * 0.62, -0.2]], [r * 0.6, r * 0.32], 'wood', 0x5a4038, 10, 8);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * TAU + seed;
        const x = lean + Math.cos(a) * h * 0.36;
        const z = Math.sin(a) * h * 0.36;
        const yy = h * (0.74 + 0.16 * hash(seed + i));
        w.tube([[lean * 0.8, h * 0.5, 0], [(lean + x) / 2, yy * 0.86, z / 2], [x, yy, z]], [r * 0.26, 0.05], 'wood', 0x5a4038, 6, 5);
        w.crown(h * 0.3, i % 2 ? 0xf6b8c8 : 0xf09ab4, x, yy + 0.4, z, 60, seed + i, { flat: 0.62, size: h * 0.2 });
      }
      w.crown(h * 0.34, 0xfacad6, lean, h * 1.02, 0, 70, seed + 9, { flat: 0.6, size: h * 0.2 });
      return;
    }
    const world = m.look === 'world';
    const bark = world ? 0x9a7a58 : 0x86664a;
    const leaf = world ? [0x4fa85a, 0x6cc06a, 0x3f9a62, 0x8fd078] : [0x4f8f3a, 0x6aa848, 0x3f7f3c, 0x86b850];
    trunk(w, r, h * 0.82 + 3, bark, 0.42, 0.42, seed);
    // roots
    const roots = world ? 9 : 6;
    for (let i = 0; i < roots; i++) {
      const a = (i / roots) * TAU + seed + 0.3;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const q = r * (0.9 + hash(seed + i) * 0.55);
      w.tube([[c * r * 0.75, r * 0.6, s * r * 0.75], [c * (r + q * 0.35), r * 0.2, s * (r + q * 0.35)], [c * (r + q * 0.8), -0.6, s * (r + q * 0.8)], [c * (r + q), -2.6, s * (r + q)]], [r * 0.24, r * 0.05], 'wood', bark, 12, 7);
    }
    // limbs and crowns
    const limbs = world ? 13 : 7;
    const cr = world ? 25 : h * 0.17;
    for (let i = 0; i < limbs; i++) {
      const a = i * 2.39996 + seed;
      const t = 0.62 + (i / limbs) * 0.36;
      const reach = (world ? 48 : h * 0.3) * (1.12 - (t - 0.62)) * (0.8 + hash(seed + i * 3) * 0.4);
      const c = Math.cos(a);
      const s = Math.sin(a);
      const y0 = h * (t - 0.12);
      const y1 = h * (t + 0.04) + hash(i + seed) * h * 0.05;
      const rr = r * 0.55;
      w.tube([[c * rr * 0.4, y0, s * rr * 0.4], [c * reach * 0.4, y0 + (y1 - y0) * 0.35, s * reach * 0.4], [c * reach * 0.95, y1, s * reach * 0.95]], [r * 0.3, r * 0.05], 'wood', bark, 10, 7);
      w.crown(cr * (0.85 + hash(seed + i * 7) * 0.4), leaf[i % leaf.length], c * reach, y1 + cr * 0.25, s * reach, world ? 210 : 100, seed + i, { flat: 0.6, size: cr * 0.52 });
    }
    w.crown(cr * 1.5, leaf[1], 0, h * 1.0, 0, world ? 320 : 150, seed + 50, { flat: 0.62, size: cr * 0.55 });
    if (world) {
      // motes of light and hanging vines
      for (let i = 0; i < 26; i++) {
        const a = i * 2.4;
        const q = 20 + hash(i) * 34;
        const yy = h * (0.44 + hash(i * 3) * 0.3);
        w.ball(0.55, 'glow', 0xcaffd8, Math.cos(a) * q, yy, Math.sin(a) * q, {}, 1);
        w.cyl(0.05, 0.05, h * 0.78 - yy, 'wood', 0x6a8a4a, Math.cos(a) * q, yy, Math.sin(a) * q, 4);
      }
    }
  });
}
