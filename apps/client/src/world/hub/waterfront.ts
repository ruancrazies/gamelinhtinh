/** Stonework around the paved ground: river embankments, the three bridges, the castle terrace with its ramp. World coordinates. */
import * as THREE from 'three';
import { LAYOUT_ANCHORS, SCALE_RULES } from '@shared/constants';
import { HALF, archFrame, type Writer } from '../structures/kit';
import { C, lantern, tubTree } from './parts';

type WriterAt = (x: number, z: number) => Writer;
const WALL = 0xc9bca4;

/** Runs `fn` along a line; inside, +x points from the first end to the second and x = 0 is the middle. */
function along(w: Writer, x0: number, z0: number, x1: number, z1: number, fn: (len: number) => void): void {
  w.at((x0 + x1) / 2, 0, (z0 + z1) / 2, Math.atan2(-(z1 - z0), x1 - x0), () => fn(Math.hypot(x1 - x0, z1 - z0)));
}

const POST = (w: Writer, x: number, y: number, z: number, ball: boolean): void => {
  w.box(0.62, 1.12, 0.62, 'stone', C.stone, x, y, z).box(0.78, 0.16, 0.78, 'stone', C.trim, x, y + 1.12, z, 0, { dirt: 0 }).box(0.74, 0.18, 0.74, 'stone', C.trim, x, y, z, 0, { dirt: 0 });
  if (ball) w.lathe([[0.16, 0], [0.12, 0.08], [0.26, 0.26], [0.26, 0.36], [0.02, 0.58]], 'stone', C.trim, x, y + 1.28, z, 9, { dirt: 0 });
};

const baluster = (w: Writer, x: number, y: number, z: number): void => {
  w.lathe([[0.1, 0], [0.06, 0.12], [0.12, 0.3], [0.05, 0.62], [0.09, 0.72]], 'stone', C.trim, x, y, z, 5, { dirt: 0 });
};

/** Balustrade along local x on the height line `top`. */
function balustrade(w: Writer, L: number, z: number, top: (x: number) => number, ends = true): void {
  const n = Math.max(1, Math.round(L / 4));
  for (let i = 0; i <= n; i++) if (ends || i < n) POST(w, -L / 2 + (i * L) / n, top(-L / 2 + (i * L) / n), z, i % 3 === 0);
  const parts = Math.max(1, Math.round(L / 2));
  for (let i = 0; i < parts; i++) {
    const [a, b] = [-L / 2 + (i * L) / parts, -L / 2 + ((i + 1) * L) / parts];
    const [ya, yb] = [top(a), top(b)];
    const o = { rz: Math.atan2(yb - ya, b - a), dirt: 0 };
    const len = Math.hypot(b - a, yb - ya) + 0.04;
    w.box(len, 0.2, 0.44, 'stone', C.trim, (a + b) / 2, (ya + yb) / 2 + 0.9, z, 0, o).box(len, 0.16, 0.4, 'stone', C.stone, (a + b) / 2, (ya + yb) / 2 + 0.02, z, 0, o);
  }
  w.on('detail', () => {
    const m = Math.round(L / 0.58);
    for (let i = 0; i < m; i++) { const x = -L / 2 + ((i + 0.5) * L) / m; baluster(w, x, top(x) + 0.17, z); }
  });
}

function embankments(at: WriterAt): void {
  const bank = (x0: number, z0: number, x1: number, z1: number, rail = true): void => {
    const total = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.max(1, Math.round(total / 24));
    for (let i = 0; i < n; i++) {
      const [a, b] = [i / n, (i + 1) / n];
      const p = [x0 + (x1 - x0) * a, z0 + (z1 - z0) * a, x0 + (x1 - x0) * b, z0 + (z1 - z0) * b] as const;
      const w = at((p[0] + p[2]) / 2, (p[1] + p[3]) / 2);
      along(w, ...p, (L) => {
        w.box(L + 0.4, 3.2, 1.6, 'stone', WALL, 0, -2.95, 0).box(L + 0.5, 0.32, 2.1, 'stone', C.stone, 0, 0.09, 0, 0, { dirt: 0.05 });
        w.box(L + 0.44, 0.24, 1.86, 'stone', C.dark, 0, -0.62, 0, 0, { dirt: 0 });
        w.on('detail', () => {
          // mooring rings and buttresses on the water side; moss where the wall is wet
          for (let x = -L / 2 + 4; x < L / 2; x += 8) for (const s of [-1, 1]) { w.box(0.9, 2.6, 0.5, 'stone', C.dark, x, -2.9, s * 0.95); w.torus(0.2, 0.035, 'metal', C.iron, x + 2.6, -0.8, s * 0.98, { seg: 8 }); }
          for (let i = 0; i < L / 6; i++) for (const s of [-1, 1]) w.crown(0.36, 0x5f8a3c, -L / 2 + i * 6 + 1.4 * s + 2, -0.42, s * 0.98, 7, i * 3 + x0, { flat: 1.2, size: 0.46 });
        });
        if (rail) balustrade(w, L, 0, () => 0.41, i === n - 1);
      });
    }
  };
  bank(-135, -360, -135, -30);
  bank(-135, -20, -135, 35);
  bank(-100, 70, -5.5, 70);
  bank(5.5, 70, 100, 70);
  for (let i = 0; i < 8; i++) for (const s of [-1, 1]) {
    const [a, b] = [(i / 8) * HALF, ((i + 1) / 8) * HALF];
    bank(s * (100 + Math.cos(a) * 35), 35 + Math.sin(a) * 35, s * (100 + Math.cos(b) * 35), 35 + Math.sin(b) * 35);
  }
  // the harbour basin has an open quay
  bank(135, 35, 135, 32);
  bank(135, 32, 120, 32);
  bank(120, 32, 120, -18, false);
  bank(120, -18, 135, -18);
  bank(135, -18, 135, -31);
  bank(135, -39, 135, -360);
  bank(-115, 100, -5.5, 100);
  bank(5.5, 100, 115, 100);
  // stairs down to the water
  for (const x of [-42, 42]) at(x, 70).at(x, 0, 70, 0, () => {
    const w = at(x, 70);
    for (let i = 0; i < 6; i++) w.box(3.5, 0.3, 0.62, 'stone', i % 2 ? C.stone : C.trim, 0, -0.3 - i * 0.25, 1.1 + i * 0.55);
    for (const s of [-1, 1]) w.box(0.5, 2.6, 3.8, 'stone', WALL, s * 2, -2.4, 2.4);
  });
}

/** Side of an arched bridge along local x: spandrel wall with openings, ring stones, cutwaters. */
function arches(w: Writer, L: number, W: number, top: (u: number) => number, spans: readonly number[], half: number, color: number): void {
  const s = new THREE.Shape();
  s.moveTo(-L / 2, -3.4);
  const crown = (c: number): number => top((c / L) * 2) - 0.95;
  for (const c of spans) {
    s.lineTo(c - half, -3.4);
    s.lineTo(c - half, -1);
    s.bezierCurveTo(c - half, crown(c) - 0.1, c - half * 0.5, crown(c), c, crown(c));
    s.bezierCurveTo(c + half * 0.5, crown(c), c + half, crown(c) - 0.1, c + half, -1);
    s.lineTo(c + half, -3.4);
  }
  s.lineTo(L / 2, -3.4);
  for (let i = 10; i >= -10; i--) s.lineTo((i / 10) * (L / 2), top(i / 10) - 0.45);
  s.closePath();
  w.shape(s, W + 0.7, 'stone', color, 0, 0, 0, { curve: 10 });
  for (const z of [-1, 1]) for (const c of spans) {
    const pts: Array<[number, number, number]> = Array.from({ length: 13 }, (_, i) => { const a = Math.PI * (i / 12); return [c - Math.cos(a) * (half + 0.12), -1 + Math.sin(a) ** 0.8 * (crown(c) + 1.1), z * (W / 2 + 0.38)]; });
    w.tube(pts, 0.17, 'stone', C.trim, 16, 5).box(0.6, 0.72, 0.3, 'stone', C.trim, c, crown(c) - 0.12, z * (W / 2 + 0.42), 0, { dirt: 0 });
  }
  for (let i = 0; i < spans.length - 1; i++) {
    const x = (spans[i] + spans[i + 1]) / 2;
    for (const z of [-1, 1]) w.at(x, -3.4, z * (W / 2 + 0.3), 0, () => { w.cyl(0.5, 0.95, 3.2, 'stone', color, 0, 0, 0, 6).cone(0.62, 0.7, 'stone', C.trim, 0, 3.2, 0, 6); });
  }
}

function lampOn(w: Writer, x: number, y: number, z: number): void {
  w.on('detail', () => {
    w.lathe([[0.12, 0], [0.05, 0.2], [0.045, 1.3], [0.12, 1.4]], 'metal', C.iron, x, y, z, 8).cyl(0.2, 0.14, 0.42, 'glow', 0xffcc7c, x, y + 1.42, z, 6).cone(0.28, 0.32, 'metal', C.iron, x, y + 1.84, z, 6);
    w.light(x, y + 2, z);
  });
}

function bridges(at: WriterAt): void {
  const stone = (cx: number, cz: number, ry: number, L: number, W: number, rise: number, base: number, spans: readonly number[], half: number, color: number): void => {
    const w = at(cx, cz);
    const top = (u: number): number => base + rise * (1 - u * u);
    w.at(cx, 0, cz, ry, () => {
      arches(w, L, W, top, spans, half, color);
      for (const s of [-1, 1]) {
        balustrade(w, L, s * (W / 2 + 0.3), (x) => top((2 * x) / L) - 0.06);
        for (let i = 0; i < 18; i++) { const [a, b] = [-1 + i / 9, -1 + (i + 1) / 9]; w.box(L / 18 + 0.06, 0.62, 0.74, 'stone', C.stone, ((a + b) * L) / 4, (top(a) + top(b)) / 2 - 0.66, s * (W / 2 + 0.24), 0, { rz: Math.atan2(top(b) - top(a), L / 18), dirt: 0 }); }
        for (const e of [-1, 1]) { const x = (e * L) / 2; w.box(1.1, 2.1, 1.1, 'stone', C.stone, x, top(1) - 0.5, s * (W / 2 + 0.4)).box(1.3, 0.2, 1.3, 'stone', C.trim, x, top(1) + 1.6, s * (W / 2 + 0.4), 0, { dirt: 0 }); lampOn(w, x, top(1) + 1.8, s * (W / 2 + 0.4)); }
      }
    });
  };
  const { mainBridge: mb, westBridge: wb, eastBridge: eb } = LAYOUT_ANCHORS;
  stone(mb.x, mb.z, -HALF, mb.length, mb.width, 0.9, 0.25, [-mb.length * 0.27, mb.length * 0.27], mb.length * 0.2, WALL);
  stone(wb.x, wb.z, 0, wb.length, wb.width, 1.8, 0.3, [-wb.length * 0.31, 0, wb.length * 0.31], wb.length * 0.125, 0xe6dcc8);

  // trestle bridge of timber in the east
  const w = at(eb.x, eb.z);
  const top = (x: number): number => 0.25 + 0.65 * (1 - ((2 * x) / eb.length) ** 2);
  w.at(eb.x, 0, eb.z, 0, () => {
    const L = eb.length;
    const planks = Math.round(L / 0.4);
    for (let i = 0; i < planks; i++) { const x = -L / 2 + ((i + 0.5) * L) / planks; w.box(L / planks - 0.05, 0.13, eb.width + ((i * 7) % 3) * 0.1, 'wood', [0x9a7850, 0x8a6a44, 0xa5835a][i % 3], x, top(x) - 0.12, 0, 0, { rz: Math.atan2(top(x + 0.2) - top(x - 0.2), 0.4), dirt: 0 }); }
    const n = Math.round(L / 3.2);
    for (let i = 0; i <= n; i++) {
      const x = -L / 2 + (i * L) / n;
      for (const s of [-1, 1]) {
        const z = s * (eb.width / 2 + 0.12);
        w.box(0.24, 1.36, 0.24, 'wood', C.wood, x, top(x) - 0.3, z, 0, { dirt: 0 }).cone(0.2, 0.18, 'wood', C.wood, x, top(x) + 1.06, z, 4, { ry: HALF / 2 });
        if (i % 2) w.cyl(0.2, 0.26, 4, 'wood', 0x5a4030, x, top(x) - 4.1, s * eb.width * 0.4, 8, { rx: s * 0.08 }).box(0.14, 0.14, eb.width, 'wood', 0x5a4030, x, top(x) - 1.7, 0, 0, { rx: s * 0.3 });
        if (i < n) {
          const x1 = x + L / n;
          const a = Math.atan2(top(x1) - top(x), x1 - x);
          const m = (x + x1) / 2;
          const y = (top(x) + top(x1)) / 2;
          w.box(L / n + 0.1, 0.14, 0.2, 'wood', C.oak, m, y + 0.9, z, 0, { rz: a, dirt: 0 }).box(L / n, 0.4, 0.22, 'wood', C.wood, m, y - 0.54, s * eb.width * 0.42, 0, { rz: a, dirt: 0 });
          w.on('detail', () => { for (const q of [-1, 1]) w.box(0.1, Math.hypot(L / n, 0.8) - 0.1, 0.08, 'wood', C.oak, x + (q > 0 ? 0.05 : L / n - 0.05), y + 0.05, z, 0, { rz: -q * Math.atan2(L / n, 0.8), dirt: 0 }); });
        }
      }
    }
    for (const e of [-1, 1]) for (const s of [-1, 1]) w.on('detail', () => { w.at((e * L) / 2, 0, s * (eb.width / 2 + 0.12), 0, () => { w.box(0.2, 1.6, 0.2, 'wood', C.wood, 0, 1.2, 0); lantern(w, 0, 2, 0.35); }); w.light((e * L) / 2, 2.3, s * (eb.width / 2 + 0.6)); });
  });
}

function terrace(w: Writer): void {
  const { castleCenter: cc, castleRadius: R, castleElevation: H } = LAYOUT_ANCHORS;
  const n = 40;
  const chord = (2 * Math.PI * R) / n;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const [x, z] = [cc.x + Math.sin(a) * R, cc.z + Math.cos(a) * R];
    if (z > cc.z + 45 && Math.abs(x) < 11.8) continue; // the ramp comes up here
    w.at(x, 0, z, a, () => {
      w.box(chord + 0.5, H + 1.6, 3.2, 'stone', WALL, 0, -1.2, 0).box(chord + 0.7, 2.6, 3.8, 'stone', C.dark, 0, -1.2, 0.2);
      w.box(1.5, H - 0.6, 1.1, 'stone', C.stone, -chord / 2, 0, 1.75).box(1.9, 0.4, 1.4, 'stone', C.trim, -chord / 2, H - 0.8, 1.8, 0, { dirt: 0 });
      w.shape(archFrame(chord * 0.56, H * 0.66, 0.5), 0.5, 'stone', C.stone, 0, 1.4, 1.62).box(chord * 0.56, H * 0.52, 0.16, 'stone', 0xa89c86, 0, 1.4, 1.6);
      w.on('detail', () => { for (let k = 0; k < 7; k++) w.box(0.5, 0.7, 0.7, 'stone', C.trim, -chord / 2 + ((k + 0.5) * chord) / 7, H - 1.1, 1.8, 0, { dirt: 0 }); });
      w.box(chord + 0.7, 0.4, 4, 'stone', C.trim, 0, H - 0.4, 0.1, 0, { dirt: 0 });
      // parapet with a walk behind it
      w.box(chord + 0.5, 1, 0.6, 'stone', C.stone, 0, H, 1.6, 0, { dirt: 0 });
      for (let k = 0; k < 4; k++) w.box(chord / 4 - 0.95, 0.9, 0.6, 'stone', C.stone, -chord / 2 + ((k + 0.5) * chord) / 4, H + 1, 1.6, 0, { dirt: 0 }).box(chord / 4 - 0.8, 0.14, 0.76, 'stone', C.trim, -chord / 2 + ((k + 0.5) * chord) / 4, H + 1.9, 1.6, 0, { dirt: 0 });
      w.on('detail', () => { if (i % 3 === 0) for (let k = 0; k < 6; k++) w.crown(0.9, k % 2 ? 0x4f7f38 : 0x5f8f42, -chord / 2 + 0.6 + Math.sin(k * 2.2) * 0.9, 0.6 + k * 1.2, 2.3, 12, k + i, { flat: 0.9, size: 0.8 }); });
    });
  }
  // balustrades of the ramp (z -198 to -228) with the stairs outside them
  for (const s of [-1, 1]) {
    w.at(s * 8.4, 0, -213, HALF, () => { w.slab([[-15.2, -1.2], [15.2, -1.2], [15.2, H], [-15.2, 0]], 0.9, 'stone', WALL, 0, 0, 0); balustrade(w, 30, 0, (x) => H * (0.5 + x / 30)); });
    w.at(s * 12.4, 0, -213, HALF, () => { w.slab([[-15.2, -1.2], [15.2, -1.2], [15.2, H], [-15.2, 0]], 0.6, 'stone', WALL, 0, 0, 0); balustrade(w, 30, 0, (x) => H * (0.5 + x / 30)); });
    const steps = Math.round(H / SCALE_RULES.stairRiser);
    for (let i = 0; i < steps; i++) w.box(3.2, SCALE_RULES.stairRiser + 0.4, 0.5, 'stone', i % 2 ? C.stone : C.trim, s * 10.5, i * SCALE_RULES.stairRiser - 0.4, -198 - (i * 30) / steps, 0, { dirt: 0 });
    w.at(s * 10.4, 0, -195.4, 0, () => tubTree(w, 3.6, s + 2));
  }
}

export function drawWaterfront(at: WriterAt): void {
  embankments(at);
  bridges(at);
  terrace(at(0, -260));
}
