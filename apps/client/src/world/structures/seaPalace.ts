/** Furniture of the Sea Palace: scallop shells, pearls and living coral. Local +z is the front. */
import { Color } from 'three';
import type { PropModule } from '@shared/structures';
import { HALF, TAU, archFrame, hash, ring, type Slot, type Writer } from './kit';
import type { Look } from './looks';

const PEARL = 0xf6f0ea;
const CORAL = [0xf28a86, 0xf6b08a, 0xd86a9a, 0x8a6ad0, 0x46b8b0];

/**
 * Scallop shell standing on its hinge: R = width/2, H = height, `cup` how deep it is bowed, opening towards +z.
 * Drawn from both sides.
 */
export function scallop(w: Writer, R: number, H: number, cup: number, color: number, o: { ribs?: number; slot?: Slot; rx?: number; y?: number; z?: number } = {}): void {
  const ribs = o.ribs ?? 11;
  const small = R < 1.6;
  const nu = ribs * (small ? 2 : 4);
  const nv = small ? 5 : 12;
  const at = (u: number, v: number, off: number): [number, number, number] => {
    const a = (u - 0.5) * 2.5;
    const rib = Math.abs(Math.cos(u * ribs * Math.PI));
    const edge = v * (1 + 0.06 * rib * v);
    const bow = Math.sin(Math.min(1, v * 0.96) * Math.PI * 0.62);
    return [Math.sin(a) * edge * R * 1.05, (Math.cos(a) * 0.62 + 0.38 * v) * edge * H, -cup * bow * (1 - 0.35 * Math.abs(a / 1.25) ** 2) + rib * 0.07 * R * v + off];
  };
  const tint = (u: number, v: number): number => 0.72 + 0.28 * Math.abs(Math.cos(u * ribs * Math.PI)) - 0.1 * Math.sin(v * 26) ** 2 * v;
  w.at(0, o.y ?? 0, o.z ?? 0, 0, () => {
    w.surface(nu, nv, (u, v) => at(u, v, 0.04), o.slot ?? 'ice', color, { tint });
    w.surface(nu, nv, (u, v) => at(1 - u, v, -0.04), o.slot ?? 'ice', color, { tint: (u, v) => tint(1 - u, v) });
  }, 1, o.rx ?? 0);
}

function branch(w: Writer, x: number, y: number, z: number, h: number, tone: number, seed: number): void {
  // the light down here has little red in it: pale corals keep their colour
  const color = new Color(tone).lerp(new Color(0xffffff), 0.4).getHex();
  const grow = (px: number, py: number, pz: number, dir: number, lean: number, len: number, r: number, depth: number): void => {
    const ex = px + Math.cos(dir) * Math.sin(lean) * len;
    const ey = py + Math.cos(lean) * len;
    const ez = pz + Math.sin(dir) * Math.sin(lean) * len;
    w.tube([[px, py, pz], [(px + ex) / 2 + 0.05 * len, (py + ey) / 2, (pz + ez) / 2], [ex, ey, ez]], [r, r * 0.62], 'plaster', color, 4, 5);
    if (depth === 0) {
      w.ball(r * 0.95, 'glow', 0xbff8ff, ex, ey, ez, {}, 0);
      return;
    }
    const n = depth > 1 ? 3 : 2;
    for (let i = 0; i < n; i++) {
      const s = seed + i * 3.7 + depth * 11 + px;
      grow(ex, ey, ez, dir + (i / n) * TAU + hash(s) * 1.2, 0.35 + hash(s + 1) * 0.45, len * (0.62 + hash(s + 2) * 0.2), r * 0.62, depth - 1);
    }
  };
  grow(x, y, z, hash(seed) * TAU, 0.08, h * 0.42, h * 0.055, 2);
}

/** Clam lamp on a stem: every one is a light. */
function clamLamp(w: Writer, h: number, look: Look): void {
  w.lathe([[0.7, -0.2], [0.55, 0.15], [0.2, 0.5], [0.13, h * 0.5], [0.2, h * 0.84], [0.5, h * 0.9]], 'plaster', look.trim, 0, 0, 0, 10);
  w.at(0, h * 0.88, 0, 0, () => {
    scallop(w, 0.75, 1, 0.45, PEARL, { ribs: 7, rx: -0.5, z: -0.1 });
    scallop(w, 0.75, 1, 0.45, PEARL, { ribs: 7, rx: 1.75, z: -0.1 });
    w.ball(0.36, 'glow', 0xfff0dc, 0, 0.42, 0.2, {}, 2);
  });
  w.light(0, h + 0.8, 0.6, 0xffd8bc);
}

type Draw = (w: Writer, m: PropModule, look: Look) => void;

export const SEA_PALACE_PROPS: Record<string, Draw> = {
  /** The great dome: three rings of shells closing over each other and a spire of spiralling shell. */
  sea_crown(w, m, look) {
    const R = m.r;
    w.lathe([[R * 1.12, -0.6], [R * 1.16, 0.2], [R * 1.02, 0.9], [R * 0.98, 3.2], [R * 1.05, 3.8]], 'plaster', look.trim, 0, 0, 0, 40);
    ring(16, R * 1, (x, z, _i, ry) => w.at(x, 1, z, ry, () => { w.box(1.1, 2, 0.3, 'glow', look.glow); w.shape(archFrame(1.1, 2.1, 0.25, true), 0.5, 'plaster', PEARL); }));
    const dome: Array<[number, number]> = Array.from({ length: 15 }, (_, i) => { const a = (i / 14) * HALF; return [Math.cos(a) * R * 0.94, Math.sin(a) * R * 0.92]; });
    w.lathe(dome, 'ice', look.roof, 0, 3.6, 0, 40, { dirt: 0 });
    for (const [n, r, y, size, lean, c] of [[12, 0.9, 3.4, 0.52, 0.16, PEARL], [10, 0.7, 7.2, 0.46, 0.34, 0xf7d3c6], [8, 0.46, 11, 0.4, 0.52, PEARL]] as const) {
      ring(n, R * r, (x, z, i, ry) => w.at(x, y, z, ry, () => scallop(w, R * size * 0.62, R * size, -R * 0.12, i % 2 ? c : 0xeec6d2, { ribs: 9, rx: -lean })), (n % 4) * 0.13);
    }
    // the spire: a horn shell wound around itself
    const top = m.h - 3.6;
    const y0 = 3.6 + R * 0.78;
    w.lathe([[R * 0.3, 0], [R * 0.24, (top - y0) * 0.3], [R * 0.13, (top - y0) * 0.68], [0.12, top - y0]], 'ice', 0xeadfe8, 0, y0, 0, 24, { dirt: 0 });
    const turns = 6;
    const pts: Array<[number, number, number]> = Array.from({ length: turns * 9 + 1 }, (_, i) => {
      const t = i / (turns * 9);
      const r = R * 0.3 * (1 - t) ** 0.85 + 0.15;
      return [Math.cos(t * turns * TAU) * r, y0 + (top - y0) * t ** 0.92, Math.sin(t * turns * TAU) * r];
    });
    w.tube(pts, [R * 0.085, 0.08], 'plaster', look.trim, turns * 12, 7);
    w.ball(R * 0.085, 'glow', 0xe8feff, 0, top + 1.4, 0, {}, 3).light(0, top + 1.4, 0, 0x9feaff);
    w.light(R * 0.9, 6, 0, 0x7fe6ff).light(-R * 0.9, 6, 0, 0x7fe6ff);
  },
  /** Paving of the square: bands of pearl and coral, coloured fields between rays, three waves running round. */
  sea_mosaic(w, _m, look) {
    const band = (r0: number, r1: number, y: number, c: number): void => { w.lathe([[r1, -0.05], [r1, y], [r0, y], [r0, -0.05]], 'plaster', c, 0, 0, 0, 120, { dirt: 0 }); };
    const field = (r0: number, r1: number, n: number, y: number, colors: readonly number[]): void => {
      for (let i = 0; i < n; i++) {
        const a0 = (i / n) * TAU;
        const at = (u: number, v: number): [number, number, number] => { const a = a0 + u * (TAU / n); const r = r0 + (r1 - r0) * v; return [Math.sin(a) * r, y, Math.cos(a) * r]; };
        w.surface(4, 3, (u, v) => at(u, 1 - v), 'stone', colors[i % colors.length], { tint: (u, v) => 0.82 + 0.18 * Math.sin(Math.PI * u) + 0.08 * v });
      }
    };
    field(38, 49, 30, 0.03, [0xffeef0, 0xc4ecf2]);
    field(50, 65, 48, 0.03, [0xb0e2ec, 0xfffaf4, 0xffd2c8, 0xfffaf4]);
    field(66.4, 70.4, 90, 0.03, [0x6cc0d6, 0xffffff]);
    for (const [r0, r1, c] of [[37, 38, PEARL], [49, 50, look.trim], [65, 66.4, PEARL], [70.4, 71.9, look.trim]] as const) band(r0, r1, 0.06, c);
    for (const [k, c] of [0x2f8fa6, PEARL, 0xd86a9a].entries()) {
      const N = 224;
      w.surface(N, 1, (u, v) => { const a = u * TAU; const r = 57.5 + Math.sin(a * 16 + k * 0.7) * 3.4 + (0.5 - v) * 0.8; return [Math.sin(a) * r, 0.09 + k * 0.01, Math.cos(a) * r]; }, 'plaster', c, { dirt: 0 });
    }
    // sun of the tides round the fountain
    w.at(0, 0, 44, 0, () => { band(7.6, 8.2, 0.07, PEARL); ring(16, 9.7, (x, z, i, ry) => w.at(x, 0.05, z, ry, () => { w.box(i % 2 ? 0.5 : 0.9, 0.03, i % 2 ? 2 : 3, 'plaster', i % 2 ? 0x2f8fa6 : look.trim); })); });
  },
  /** Bank of pale sand along the foot of the dome with rocks and sea grass; its corals are planted by UnderseaLife. */
  sea_garden(w, _m, _look) {
    const lift = (a: number, r: number): number => 0.25 + 0.75 * Math.max(0, Math.sin(((r - 72) / 8) * Math.PI)) * (0.55 + 0.45 * Math.sin(a * 23) * Math.sin(a * 9 + 1));
    const open = (a: number): number => Math.min(1, Math.max(0, (Math.abs(a) - 0.1) / 0.06));
    w.surface(300, 5, (u, v) => { const a = (u - 0.5) * TAU; const r = 80.2 - v * 8.4; return [Math.sin(a) * r, (lift(a, r) - 0.1) * open(a) + 0.04, Math.cos(a) * r]; }, 'plaster', 0xfff2d4, { dirt: 0, tint: (u, v) => 0.84 + 0.16 * Math.sin(u * 900 + v * 14) * Math.sin(u * 340) });
    for (let i = 0; i < 116; i++) {
      const a = -Math.PI + 0.2 + ((i + hash(i) * 0.7) / 116) * (TAU - 0.4);
      if (Math.abs(a) < 0.18) continue;
      const r = 74 + hash(i + 40) * 4.2;
      const [x, z] = [Math.sin(a) * r, Math.cos(a) * r];
      const y = lift(a, r) - 0.15;
      const c = CORAL[(i * 3) % 5];
      const kind = i % 5;
      if (kind === 0) continue;
      if (kind === 1) w.rock(0.9 + hash(i + 9) * 1.3, 0.9 + hash(i + 5) * 1.4, 'rock', 0x8a9aa0, x, y - 0.2, z, i, { detail: 1 });
      else if (kind < 4) for (let j = 0; j < 9; j++) { const b = j * 2.4 + i; const h = 1.2 + hash(i * 9 + j) * 1.9; w.tube([[x + Math.cos(b) * 0.3, y, z + Math.sin(b) * 0.3], [x + Math.cos(b) * 0.55, y + h * 0.6, z + Math.sin(b) * 0.55], [x + Math.cos(b + 0.5) * 1.1, y + h, z + Math.sin(b + 0.5) * 1.1]], [0.09, 0.02], 'plaster', j % 2 ? 0x4fae7a : 0x86c860, 4, 4); }
      else { w.ball(0.7 + hash(i) * 0.6, 'plaster', c, x, y, z, { sy: 0.72 }, 2); w.ball(0.45, 'glow', 0x8fe0ff, x + 1.1, y + 0.2, z + 0.4, { sy: 0.5 }, 1); }
    }
  },
  /** Tree of coral with lights at its tips, in a shell-edged bed. */
  sea_tree(w, m) {
    const s = m.s ?? 0;
    w.lathe([[2.3, -0.05], [2.3, 0.45], [2, 0.55], [1.9, 0.3], [0.02, 0.42]], 'plaster', PEARL, 0, 0, 0, 20);
    branch(w, 0, 0.2, 0, m.h, CORAL[s % 5], s * 13 + 2);
    branch(w, 0.5, 0.2, 0.3, m.h * 0.62, CORAL[(s + 1) % 5], s * 17 + 5);
    ring(6, 1.35, (x, z, i) => w.ball(0.3 + hash(i + s) * 0.2, 'plaster', CORAL[(i + s) % 5], x, 0.4, z, { sy: 0.7 }, 1));
  },
  /** Two tusks of coral meeting over the way in, a shell between them. */
  sea_gate(w, m, look) {
    for (const q of [-1, 1]) {
      w.tube([[q * (m.r + 3), -1.5, 0], [q * (m.r + 3.6), m.h * 0.35, 0], [q * (m.r + 1.4), m.h * 0.75, 0], [q * 1.2, m.h, 0]], [1.7, 0.5], 'plaster', look.trim, 22, 10);
      w.tube([[q * (m.r + 3), -1.5, 1], [q * (m.r + 4.2), m.h * 0.38, 0.8], [q * (m.r + 2.2), m.h * 0.7, 0.4]], [0.55, 0.2], 'plaster', PEARL, 14, 6);
      for (let i = 0; i < 5; i++) branch(w, q * (m.r + 3 + (i % 2) * 1.6), -0.3, (i - 2) * 1.5, 3 + hash(i) * 3, CORAL[i % 5], i * 7 + q);
      w.at(q * (m.r + 0.7), 0, 2.4, 0, () => clamLamp(w, 4.2, look));
    }
    w.at(0, m.h - 0.6, 0, 0, () => { scallop(w, 3.4, 4.6, 1, 0xf7d3c6, { ribs: 11 }); w.ball(0.9, 'glow', 0xe8feff, 0, 1.4, 0.6, {}, 2).light(0, 1, 2, 0xffb8a8); });
  },
  /** Inside of the council hall: ribs of coral rising into the vault, a frieze of shells and light. */
  sea_ribs(w, m, look) {
    const R = m.r;
    for (let side = 0; side < 4; side++) w.at(0, 0, 0, side * HALF, () => {
      for (const x of [-1, -0.62, 0.62, 1]) {
        const q = Math.sign(x);
        w.tube([[x * R, 0, R], [x * R, m.h * 0.55, R], [x * R * 0.92, m.h * 0.86, R * 0.86], [x * R * 0.5, m.h - 0.5, R * 0.45]], [0.55, 0.22], 'plaster', look.trim, 16, 8);
        w.lathe([[0.95, 0], [0.9, 0.5], [0.6, 0.8]], 'plaster', 0xd86a9a, x * R, 0, R, 12);
        w.ball(0.26, 'glow', 0xffe0c4, x * R - q * 0.1, m.h * 0.55, R - 0.55, {}, 1);
      }
      for (let i = -4; i <= 4; i++) if (side || Math.abs(i) > 1) w.at(i * 2.9, m.h * 0.78, R + 0.1, Math.PI, () => scallop(w, 1.2, 1.7, 0.3, i % 2 ? 0xf0a6a0 : 0x9fd8dc, { ribs: 9 }));
      w.box(R * 2, 0.22, 0.2, 'glow', 0xffd9b4, 0, m.h * 0.75, R + 0.1);
    });
    // mosaic of the tides on the floor
    for (const [k, c] of [[0.86, 0x2f8fa6], [0.7, 0xf0aa9c], [0.42, 0x2f8fa6]] as const) w.torus(R * k, 0.16, 'plaster', c, 0, 0.0, 0, { rx: HALF, sz: 0.3, seg: 48 });
    w.light(0, m.h * 0.7, 4, 0xffd2b0).light(0, m.h * 0.7, -6, 0xffd2b0);
  },
  clam_lamp: (w, m, look) => clamLamp(w, m.h, look),
  sea_throne(w, _m, look) {
    w.lathe([[2.6, 0], [2.6, 0.5], [2.1, 0.6], [2.1, 1]], 'plaster', look.trim, 0, 0, 0, 24);
    w.at(0, 1, 0, 0, () => {
      scallop(w, 2.4, 5, 0.9, 0xf4cfd6, { ribs: 13, z: -0.7, rx: -0.12 });
      w.lathe([[1.2, 0], [1.35, 0.7], [1.2, 0.95], [0.02, 1.02]], 'cloth', look.cloth, 0, 0, 0.1, 18);
      for (const q of [-1, 1]) w.tube([[q * 1.2, 0, -0.5], [q * 1.7, 0.8, 0], [q * 1.4, 1.5, 0.8], [q * 1.75, 1.2, 1.3]], [0.24, 0.14], 'plaster', PEARL, 10, 7);
      for (let i = -2; i <= 2; i++) w.ball(0.2, 'glow', 0xdffcff, i * 0.75, 4.5 - Math.abs(i) * 0.45, -1.1, {}, 1);
    });
    w.light(0, 5, 2, 0xffc4b8);
  },
  sea_seat(w, m, look) {
    w.lathe([[1, 0], [1.05, 0.3], [0.7, 0.45], [0.7, 0.8]], 'plaster', look.trim, 0, 0, 0, 16);
    w.at(0, 0.8, 0, 0, () => { scallop(w, 1.1, 2.1, 0.45, [0xbfe4e6, 0xf4cfd6, 0xf7e0c4][(m.s ?? 0) % 3], { ribs: 9, z: -0.45, rx: -0.15 }); w.cyl(0.62, 0.66, 0.16, 'cloth', look.cloth, 0, 0, 0, 14); });
  },
  /** House grown from a turban shell. */
  sea_house(w, m, look) {
    const s = m.s ?? 0;
    const r = m.r;
    const c = [PEARL, 0xf7d3c6, 0xcfe8ea, 0xe6d4ee][s % 4];
    w.lathe([[r * 1.02, -1], [r * 1.05, 0.6], [r * 1.08, m.h * 0.24], [r * 0.86, m.h * 0.46], [r * 0.7, m.h * 0.5]], 'plaster', c, 0, 0, 0, 26);
    for (const [y, k, h] of [[0.46, 0.82, 0.2], [0.62, 0.58, 0.17], [0.76, 0.36, 0.14], [0.87, 0.2, 0.13]] as const) w.lathe([[r * k, 0], [r * k * 1.08, m.h * h * 0.35], [r * k * 0.8, m.h * h * 0.9], [r * k * 0.5, m.h * h]], 'ice', [look.roof, 0xe58a92, 0x7a86d8, 0x3fb2a2][(s >> 1) % 4], 0, m.h * y, 0, 24, { dirt: 0 });
    w.shape(archFrame(1.7, 2.7, 0.45, true), 0.9, 'plaster', look.trim, 0, 0, r * 1.02).box(1.7, 2.6, 0.5, 'glow', 0x58c8dc, 0, 0, r * 0.94);
    for (const a of [0.9, -0.9, 2.2, -2.2]) w.at(Math.sin(a) * r * 1.06, m.h * 0.24, Math.cos(a) * r * 1.06, a, () => { w.cyl(0.62, 0.62, 0.24, 'glow', look.glow, 0, 0, 0, 14, { rx: HALF }).torus(0.68, 0.14, 'plaster', look.trim, 0, 0, 0.12, { seg: 14 }); });
    w.on('detail', () => { for (let i = 0; i < 3; i++) branch(w, Math.cos(i * 2.1 + s) * r * 1.35, -0.2, Math.sin(i * 2.1 + s) * r * 1.35, 1.8 + hash(i + s) * 1.6, CORAL[(i + s) % 5], s * 5 + i); });
    if (s % 2 === 0) w.light(0, 2.4, r + 1.4, [0x7fe6ff, 0xffb0a0, 0xc8a0ff][(s >> 1) % 3]);
  },
  /** Bed of anemones and brain coral. */
  anemones(w, m) {
    const s = m.s ?? 0;
    for (let i = 0; i < 7; i++) {
      const a = i * 2.4 + s;
      const d = m.r * Math.sqrt(i / 7);
      const [x, z] = [Math.cos(a) * d, Math.sin(a) * d];
      const c = CORAL[(i + s) % 5];
      if (i % 3 === 2) w.ball(0.55 + hash(i + s) * 0.4, 'plaster', c, x, 0.15, z, { sy: 0.7 }, 2);
      else w.at(x, 0, z, a, () => {
        w.lathe([[0.42, -0.1], [0.36, 0.5], [0.5, 0.62], [0.1, 0.6]], 'plaster', c, 0, 0, 0, 10);
        for (let j = 0; j < 9; j++) { const b = (j / 9) * TAU; const l = 0.5 + hash(i * 9 + j + s) * 0.4; w.tube([[Math.cos(b) * 0.3, 0.58, Math.sin(b) * 0.3], [Math.cos(b) * 0.55, 0.58 + l * 0.6, Math.sin(b) * 0.55], [Math.cos(b + 0.4) * 0.6, 0.58 + l, Math.sin(b + 0.4) * 0.6]], [0.075, 0.05], j % 2 ? 'glow' : 'plaster', j % 2 ? 0x8fe0d8 : c, 4, 4); }
      });
    }
  },
  /** Ribbon of glowing kelp between two poles. */
  sea_banner(w, m, look) {
    w.tube([[0, -0.3, 0], [0.1, m.h * 0.5, 0], [0, m.h, 0.3], [0, m.h * 1.02, 1.1]], [0.2, 0.08], 'plaster', look.trim, 14, 6);
    w.surface(4, 16, (u, v) => [(u - 0.5) * (1.5 - v * 0.7), m.h * 1.02 - v * m.h * 0.72, 1.1 + Math.sin(v * 9 + (m.s ?? 0)) * 0.16 * v], 'cloth', (m.s ?? 0) % 2 ? look.cloth : 0xd8728a);
    w.ball(0.2, 'glow', look.glow, 0, m.h * 1.02, 1.1, {}, 1);
  },
  /** Basin with a jet of light, a pearl on top. */
  sea_fountain(w, m, look) {
    const r = m.r;
    w.lathe([[r * 1.08, -0.6], [r * 1.08, 0.7], [r * 0.96, 0.8], [r * 0.9, 0.35], [0.1, 0.3]], 'plaster', look.trim, 0, 0, 0, 36).cyl(r * 0.9, r * 0.9, 0.08, 'water', 0x2aa0c0, 0, 0.5, 0, 36, { dirt: 0 });
    for (const [y, k] of [[0.5, 0.46], [2.6, 0.28]] as const) { w.lathe([[r * 0.09, 0], [r * 0.07, 1.4], [r * k, 2.1], [r * k * 0.96, 2.2], [r * 0.08, 1.8]], 'plaster', PEARL, 0, y, 0, 28); }
    ring(8, r * 0.7, (x, z, i, ry) => w.at(x, 0.5, z, ry + Math.PI, () => scallop(w, 0.7, 1.1, 0.3, i % 2 ? 0xf7d3c6 : 0xbfe4e6, { ribs: 7, rx: -0.5 })));
    w.ball(0.8, 'glow', 0xfff0dc, 0, 5.4, 0, {}, 3).light(0, 6.6, 0, 0xffe2cc);
  },
};
