/** Draws caves: rooms (floor, walls, ceiling, torches) and the hill that covers them. */
import * as THREE from 'three';
import { CaveField } from '@shared/caveField';
import { CaveGrid, moundRadius, type CaveModule } from '@shared/structures';
import { TAU, hash, noise3, type Slot, type Writer } from './kit';
import { lookOf } from './looks';

export type Ground = (lx: number, lz: number) => number;

/** Hill colours: [rock, top, top slot]. */
const HILL: Record<string, [number, number, Slot]> = {
  maze: [0x8e7656, 0x6f9040, 'earth'],
  drow: [0x5e566c, 0x4f6e52, 'earth'],
  dwarf: [0x6c625e, 0x7f726c, 'rock'],
  ogre: [0x857868, 0x9a8c72, 'earth'],
};

/** Winding cave: floor and ceiling from the height field, walls along its outline. */
function* drawNatural(w: Writer, m: CaveModule, f: CaveField): Generator<void, void> {
  const look = lookOf(m.look);
  /** One layer of the field as a mesh; it runs on under the walls. */
  const sheet = (up: boolean, y: (x: number, z: number) => number, tint: (x: number, y: number, z: number) => number): void => {
    const at = new Map<number, number>();
    const pos: number[] = [];
    const col: number[] = [];
    const idx: number[] = [];
    const node = (i: number, j: number): number => {
      const k = j * f.nx + i;
      let n = at.get(k);
      if (n === undefined) {
        at.set(k, (n = pos.length / 3));
        const [x, z] = [f.x0 + i, f.z0 + j];
        const h = y(x, z);
        pos.push(x, h, z);
        const t = tint(x, h, z);
        col.push(t, t, t);
      }
      return n;
    };
    for (let j = 0; j < f.nz - 1; j++) {
      for (let i = 0; i < f.nx - 1; i++) {
        const [x, z] = [f.x0 + i, f.z0 + j];
        const corners = [f.open(x, z), f.open(x + 1, z), f.open(x, z + 1), f.open(x + 1, z + 1)];
        if (Math.max(...corners) < -0.6 || Math.min(...corners) < -1.6) continue;
        const [a, b, c, d] = [node(i, j), node(i + 1, j), node(i, j + 1), node(i + 1, j + 1)];
        if (up) idx.push(a, c, b, b, c, d);
        else idx.push(a, b, c, b, d, c);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    w.on('inside', () => w.add(g, up ? 'earth' : 'rock', up ? look.floor : look.wall, 0, 0, 0, { dirt: 0, flat: !up }));
  };
  // darker towards the walls, as if dust and shade gather there
  sheet(true, (x, z) => f.floorAt(x, z)! + 0.04, (x, _y, z) => (0.78 + 0.26 * noise3(x * 0.4, 3, z * 0.4)) * (0.72 + 0.28 * Math.min(1, Math.max(0, f.open(x, z) / 2.2))));
  yield;
  sheet(false, (x, z) => f.ceilingAt(x, z)! + 0.5 * noise3(x * 0.45, 4, z * 0.45), (x, _y, z) => 0.6 + 0.16 * noise3(x * 0.6, 9, z * 0.6));
  const bend = (x: number, y: number, z: number): [number, number, number] => [x + 0.34 * noise3(x * 0.42 + 7, y * 0.42, z * 0.42), y, z + 0.34 * noise3(x * 0.42, y * 0.42, z * 0.42 + 53)];
  for (const line of f.walls) {
    const length = line.reduce((s, q) => s + Math.hypot(q.x1 - q.x0, q.z1 - q.z0), 0);
    // the same number of rows all along, so that neighbouring pieces share their edges
    const rows = Math.max(4, Math.ceil(Math.max(...line.map((q) => q.h - f.floorAt(q.x0, q.z0)!)) / 1.3));
    let run = 0;
    let torchAt = 5;
    for (const [i, q] of line.entries()) {
      if (i % 12 === 0) yield;
      const len = Math.hypot(q.x1 - q.x0, q.z1 - q.z0);
      const at = (u: number, v: number): [number, number, number] => {
        const x = q.x0 + (q.x1 - q.x0) * u;
        const z = q.z0 + (q.z1 - q.z0) * u;
        const lo = f.floorAt(x, z)! - 0.5;
        return [x, lo + (f.ceilingAt(x, z)! + 0.7 - lo) * v, z];
      };
      w.on('inside', () => {
        w.surface(Math.max(1, Math.round(len / 1.3)), rows, (u, v) => bend(...at(u, v)), 'rock', look.wall, {
          flat: true,
          tint: (u, v) => { const [x, y, z] = at(u, v); return (0.86 + 0.2 * noise3(x * 0.7, y * 0.7, z * 0.7)) * (0.6 + 0.4 * Math.min(1, v * 3)) * (1 - 0.3 * Math.max(0, v - 0.5)); },
        });
        // torches at even distances along the wall, none on the columns
        if (length > 18 && run + len > torchAt) {
          const u = Math.max(0.1, Math.min(0.9, (torchAt - run) / len));
          const [x, , z] = at(u, 0);
          const y = f.floorAt(x, z)!;
          w.at(x, y, z, Math.atan2(q.nx, q.nz), () => torch(w, 0, Math.min(3, (f.ceilingAt(x, z)! - y) * 0.62), 0.4, look.glow));
          torchAt += 10.5;
        }
      });
      run += len;
    }
  }
  yield;
  // stalactites, and rubble along the walls
  w.on('inside', () => {
    for (let j = 1; j < f.nz - 5; j++) {
      for (let i = 1; i < f.nx - 1; i++) {
        const n = j * 131 + i * 7;
        const x = f.x0 + i + hash(n) - 0.5;
        const z = f.z0 + j + hash(n + 1) - 0.5;
        const open = f.open(x, z);
        if (open < 0) continue;
        const [lo, hi] = [f.floorAt(x, z)!, f.ceilingAt(x, z)!];
        const pick = hash(n + 2);
        if (pick < 0.075 && hi - lo > 3.4) {
          const h = (0.1 + 0.2 * hash(n + 3)) * (hi - lo);
          w.cone(0.14 + h * 0.13, h, 'rock', look.wall, x, hi + 0.35, z, 6, { rx: Math.PI });
        } else if (pick > 0.8 && open < 0.55) {
          const r = 0.22 + 0.42 * hash(n + 3);
          if (pick > 0.95 && hi - lo > 3.4) w.cone(r * 0.8, r * 3.4, 'rock', look.wall, x, lo - 0.15, z, 6);
          else w.rock(r, r * (0.9 + hash(n + 4)), 'rock', look.wall, x, lo - 0.1, z, n % 97, { detail: 1 });
        }
      }
    }
  });
}

/** `field` is set for natural caves. */
export function* drawCave(w: Writer, m: CaveModule, ground: Ground, field: CaveField | null): Generator<void, void> {
  if (field) {
    yield* drawNatural(w, m, field);
    if (m.hill) yield* hill(w, m, ground, field);
    return;
  }
  const grid = new CaveGrid(m, ground);
  const look = lookOf(m.look);
  const rough = m.look === 'maze' || m.look === 'ogre';
  const amp = rough ? 0.55 : 0;
  const slot: Slot = rough ? 'rock' : 'stone';
  // One displacement field for floor, walls and ceiling: shared edges move together, so no cracks open.
  const bend = (x: number, y: number, z: number): [number, number, number] => {
    if (!amp) return [x, y, z];
    const k = 0.42;
    return [
      x + amp * noise3(x * k + 7, y * k, z * k),
      y + amp * 0.9 * noise3(x * k, y * k + 31, z * k),
      z + amp * noise3(x * k, y * k, z * k + 53),
    ];
  };
  const shade = (x: number, y: number, z: number, h: number): number => (0.86 + 0.2 * noise3(x * 0.7, y * 0.7, z * 0.7)) * (0.66 + 0.34 * Math.min(1, y / 1.6)) * (1 - 0.32 * Math.max(0, y / h - 0.5));

  for (const [i, r] of m.rooms.entries()) {
    yield;
    w.on('inside', () => {
      const W = r.x1 - r.x0;
      const D = r.z1 - r.z0;
      const nx = Math.max(2, Math.ceil(W / 1.5));
      const nz = Math.max(2, Math.ceil(D / 1.5));
      const cx = (r.x0 + r.x1) / 2;
      const cz = (r.z0 + r.z1) / 2;
      // the floor runs under the walls (rough ones bend outwards); a hair of height difference keeps overlaps from flickering
      const over = rough ? 3.4 : 2;
      w.surface(nx, nz, (u, v) => {
        const x = cx + (u - 0.5) * (W + over);
        const z = cz + (0.5 - v) * (D + over);
        return [x, ground(x, z) + 0.075 + i * 0.002 + (rough ? 0.03 * noise3(x, 0, z) : 0), z];
      }, rough ? 'earth' : 'stone', look.floor, { tint: (u, v) => 0.78 + 0.26 * noise3((cx + (u - 0.5) * (W + over)) * 0.4, 3, (cz + (0.5 - v) * (D + over)) * 0.4) });
      w.surface(nx, nz, (u, v) => bend(r.x0 + u * W, r.h, r.z0 + v * D), slot, look.wall, { flat: rough, tint: (u, v) => 0.6 + 0.16 * noise3(u * W * 0.6, 9, v * D * 0.6) });
      if (!rough) {
        // ceiling beams
        const along = W > D;
        const n = Math.max(1, Math.floor((along ? W : D) / 5));
        for (let i = 0; i < n; i++) {
          const t = ((i + 0.5) / n - 0.5) * (along ? W : D);
          w.box(along ? 0.8 : W, 0.6, along ? D : 0.8, 'stone', look.trim, cx + (along ? t : 0), r.h - 0.55, cz + (along ? 0 : t), 0, { dirt: 0 });
        }
      } else if (W > 12) {
        for (let i = 0; i < W / 3; i++) {
          const x = r.x0 + 1.5 + hash(i * 3.7 + r.x0) * (W - 3);
          const z = r.z0 + 1.5 + hash(i * 5.1 + r.z0) * (D - 3);
          const h = 0.8 + hash(i + r.h) * r.h * 0.24;
          w.cone(0.24 + h * 0.13, h, 'rock', look.wall, x, r.h + 0.3, z, 6, { rx: Math.PI });
        }
      }
    });
  }
  for (const q of grid.walls) {
    yield;
    w.on('inside', () => {
      const len = Math.hypot(q.x1 - q.x0, q.z1 - q.z0);
      // walk along the wall so that the room is on the left of the surface normal
      const flip = q.nx > 0 || q.nz < 0;
      const [ax, az, bx, bz] = flip ? [q.x1, q.z1, q.x0, q.z0] : [q.x0, q.z0, q.x1, q.z1];
      const nu = Math.max(1, Math.ceil(len / 1.5));
      const nv = Math.max(2, Math.ceil(q.h / 1.5));
      const at = (u: number, v: number): [number, number, number] => [ax + (bx - ax) * u, v * q.h, az + (bz - az) * u];
      w.surface(nu, nv, (u, v) => bend(...at(u, v)), slot, look.wall, { flat: rough, tint: (u, v) => { const p = at(u, v); return shade(p[0], p[1], p[2], q.h); } });
      const ry = Math.atan2(q.nx, q.nz);
      const mx = (q.x0 + q.x1) / 2;
      const mz = (q.z0 + q.z1) / 2;
      if (!rough) {
        w.at(mx, 0, mz, ry, () => {
          w.box(len, 0.8, 0.5, 'stone', look.trim, 0, 0, 0, 0, { dirt: 0 }).box(len, 0.5, 0.6, 'stone', look.trim, 0, q.h - 0.9, 0, 0, { dirt: 0 });
          const n = Math.floor(len / 4.5);
          for (let i = 0; i <= n && len > 4; i++) w.box(0.7, q.h, 0.45, 'stone', look.trim, -len / 2 + (i * len) / Math.max(1, n), 0, 0);
        });
      }
      const torches = len >= 4 ? Math.max(1, Math.round(len / 9)) : 0;
      for (let i = 0; i < torches; i++) {
        const u = (i + 0.5) / torches - 0.5;
        w.at(mx, 0, mz, ry, () => torch(w, u * len, Math.min(3, q.h * 0.5), 0.55, look.glow));
      }
    });
  }
  // faces above a low passage where it meets a higher room
  for (const r of m.rooms) {
    yield;
    w.on('inside', () => {
      const step = (x: number, z: number, nx: number, nz: number): void => {
        const out = grid.heightAt(x - nx * 0.5, z - nz * 0.5);
        if (!out || out >= r.h) return;
        const tx = nz;
        const tz = -nx;
        w.surface(1, Math.max(1, Math.ceil((r.h - out) / 1.5)), (u, v) => bend(x + tx * (u - 0.5), out + (r.h - out) * v, z + tz * (u - 0.5)), slot, look.wall, { flat: rough, tint: () => 0.8 });
      };
      for (let x = r.x0; x < r.x1; x++) { step(x + 0.5, r.z0, 0, 1); step(x + 0.5, r.z1, 0, -1); }
      for (let z = r.z0; z < r.z1; z++) { step(r.x0, z + 0.5, 1, 0); step(r.x1, z + 0.5, -1, 0); }
    });
  }
  if (m.hill) yield* hill(w, m, ground, null);
}

/** Wall torch at height y, standing out along +z. */
export function torch(w: Writer, x: number, y: number, z: number, color: number): void {
  w.box(0.12, 0.7, 0.12, 'metal', 0x3a3232, x, y - 0.4, z - 0.12, 0, { rx: 0.35 }).cyl(0.2, 0.1, 0.3, 'metal', 0x4a4038, x, y + 0.2, z + 0.06, 6);
  w.cone(0.17, 0.55, 'fire', color, x, y + 0.45, z + 0.06, 5).cone(0.09, 0.32, 'fire', 0xfff0c0, x, y + 0.46, z + 0.1, 5);
  w.light(x, y + 0.7, z + 0.9, color);
}

function* hill(w: Writer, m: CaveModule, ground: Ground, field: CaveField | null): Generator<void, void> {
  const { mound } = m;
  const [rock, top, topSlot] = HILL[m.look ?? ''] ?? HILL.maze;
  const mountain = m.look === 'dwarf';
  const N = 120;
  const cliff = mountain ? 0.42 : 0.4;
  const lip = (a: number): number => mound.h * cliff * (0.9 + 0.34 * noise3(Math.cos(a) * 4, 5, Math.sin(a) * 4) + 0.12 * noise3(Math.cos(a) * 19, 8, Math.sin(a) * 19));
  const edge = (a: number, t: number): [number, number] => {
    // the cliff leans in and has ledges
    const r = moundRadius(mound, a) + 0.4 - t * 1.6 + (0.9 * noise3(Math.cos(a) * 9, t * 3, Math.sin(a) * 9) + 0.7 * noise3(Math.cos(a) * 27, t * 5, Math.sin(a) * 27)) * Math.min(1, 0.4 + t);
    return [mound.x + Math.cos(a) * r, mound.z + Math.sin(a) * r];
  };
  // a runs clockwise seen from above so that the outside is the front face
  const angle = (i: number): number => -(i / N) * TAU;
  const rows = 5;
  for (let i = 0; i < N; i++) {
    if (i % 10 === 0) yield;
    const a0 = angle(i);
    const a1 = angle(i + 1);
    const mid = edge((a0 + a1) / 2, 0);
    const door = m.mouths.find((q) => Math.abs(mid[1] - q.z) < 8 && mid[0] > q.x0 - 1.5 && mid[0] < q.x1 + 1.5);
    const doorTop = (): number => (field ? field.ceilingAt((door!.x0 + door!.x1) / 2, door!.z)! : Math.max(...m.rooms.filter((r) => r.z1 === door!.z).map((r) => r.h)));
    const from = door ? doorTop() + 1 : -99;
    w.surface(1, rows, (u, v) => {
      const a = u ? a1 : a0;
      const h = lip(a);
      const [x, z] = edge(a, v);
      const low = Math.min(h, from > -99 ? from : ground(x, z) - 2.5);
      return [x, low + (h - low) * v, z];
    }, 'rock', rock, { flat: true, tint: (_u, v) => (0.72 + 0.3 * v) * (0.88 + 0.24 * hash(i * 1.3)) });
  }
  yield;
  const R = 12;
  w.surface(N, R, (u, v) => {
    const a = -u * TAU;
    const s = 1 - v;
    const [ex, ez] = edge(a, 1);
    const x = mound.x + (ex - mound.x) * s;
    const z = mound.z + (ez - mound.z) * s;
    const h0 = lip(a);
    let y = h0 + (mound.h - h0) * (1 - s ** 3);
    if (mountain) y += (1 - s ** 6) * (9 * Math.abs(noise3(x * 0.07, 2, z * 0.07)) + 5 * noise3(x * 0.17, 2, z * 0.17) + 2 * noise3(x * 0.45, 2, z * 0.45));
    else y += (1 - s ** 8) * 0.9 * noise3(x * 0.16, 2, z * 0.16);
    return [x, y, z];
  }, topSlot, top, { flat: mountain, tint: (u, v) => 0.84 + 0.26 * noise3(u * 40, 1, v * 9) });
  // boulders at the foot, tufts on top
  const stones = Math.round((mound.rx + mound.rz) * 0.7);
  for (let i = 0; i < stones; i++) {
    if (i % 6 === 0) yield;
    const a = (i / stones) * TAU + hash(i) * 0.1;
    const r = moundRadius(mound, a) - 0.2;
    const x = mound.x + Math.cos(a) * r;
    const z = mound.z + Math.sin(a) * r;
    if (m.mouths.some((q) => Math.abs(z - q.z) < 9 && x > q.x0 - 7 && x < q.x1 + 7)) continue;
    const k = 1.1 + hash(i * 7) * (mountain ? 3.4 : 1.6);
    // every third stone is a slab as tall as the cliff behind it
    w.rock(k, i % 3 ? k * 1.3 : lip(a) * (0.7 + 0.45 * hash(i * 5)), 'rock', rock, x, ground(x, z) - 0.4, z, i + 3, { detail: 2 });
  }
  yield;
  if (!mountain) {
    w.on('detail', () => {
      for (let i = 0; i < 26; i++) {
        const a = i * 2.4;
        const s = Math.sqrt((i + 0.5) / 26) * 0.86;
        const r = moundRadius(mound, a) * s;
        const h0 = lip(a);
        w.crown(1 + hash(i) * 1.3, m.look === 'drow' ? 0x4a6a58 : m.look === 'ogre' ? 0x7a7a4c : 0x6f9a3e, mound.x + Math.cos(a) * r, h0 + (mound.h - h0) * (1 - s ** 3) + 0.7, mound.z + Math.sin(a) * r, 34, i, { flat: 0.8 });
      }
    });
  }
}

/** Slab with an arched doorway; `rough` = natural rock instead of a straight-edged wall. */
export function doorway(o: { w: number; h: number; W: number; H: number; pointed?: boolean; rough?: boolean }): THREE.Shape {
  const s = new THREE.Shape();
  const r = o.w / 2;
  const c = o.h - (o.pointed ? r * 1.5 : r);
  s.moveTo(-o.W / 2, -1);
  s.lineTo(-r, -1);
  s.lineTo(-r, c);
  if (o.pointed) {
    s.quadraticCurveTo(-r, c + r * 0.9, 0, o.h);
    s.quadraticCurveTo(r, c + r * 0.9, r, c);
  } else s.absarc(0, c, r, Math.PI, 0, true);
  s.lineTo(r, -1);
  s.lineTo(o.W / 2, -1);
  if (o.rough) {
    const n = 11;
    for (let i = 0; i <= n; i++) {
      const u = 1 - (2 * i) / n;
      const drop = Math.max(0, Math.abs(u) - 0.45) ** 1.5 * o.H * 0.75;
      s.lineTo((u * o.W) / 2, Math.max(Math.abs((u * o.W) / 2) < r + 0.8 ? o.h + 0.9 : 1, o.H - drop + (hash(i * 3.1 + o.W) - 0.4) * 1.3));
    }
  } else {
    s.lineTo(o.W / 2, o.H);
    s.lineTo(-o.W / 2, o.H);
  }
  s.closePath();
  return s;
}
