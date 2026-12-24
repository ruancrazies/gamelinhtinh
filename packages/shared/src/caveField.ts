/**
 * Natural caves: chambers and winding tunnels melted into one hollow. For every point the field knows how far the rock
 * is, how high the floor lies and where the ceiling hangs, so passages can climb, dip and change size. Collision,
 * walking, path finding and drawing all read the same field. One floor per point: passages never cross over each other.
 * Local site coordinates; heights count from the site ground. Pure TS: no 'three' / DOM.
 */
import type { CaveModule, CaveRoom, CaveWallRun } from './structures.ts';

/** Way point of a tunnel; without `y` the floor runs evenly between its neighbours (the ends take it from the chambers). */
export interface TunnelPoint {
  x: number;
  z: number;
  /** Half width (m). */
  w: number;
  y?: number;
}
export type CaveShape =
  /** Oval chamber; the floor lies at `y` in the middle and rises by `tx`, `tz` metres per metre along the axes. */
  | { k: 'chamber'; x: number; z: number; rx: number; rz: number; y: number; tx?: number; tz?: number }
  | { k: 'tunnel'; path: TunnelPoint[] };

/** How far (m) neighbouring shapes melt into each other. */
const BLEND = 1.6;
/** The floor and the ceiling are known this far into the rock. */
const RIM = 1.6;
/** Wall lines may be simplified by this much (m). */
const WALL_TOLERANCE = 0.14;

const smooth = (t: number): number => {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
};
/** Gentle unevenness, about -1..1. */
const wobble = (x: number, z: number): number =>
  0.5 * Math.sin(x * 0.46 + 1.7 * Math.sin(z * 0.23)) + 0.32 * Math.sin(z * 0.61 + 1.3 * Math.sin(x * 0.31) + 2) + 0.18 * Math.sin((x + z) * 1.05);

interface Dense { x: number; z: number; w: number; y: number }

/** Catmull-Rom curve through the way points, about one point per metre. */
function curve(path: readonly TunnelPoint[]): Array<{ x: number; z: number; w: number; at: number }> {
  const out: Array<{ x: number; z: number; w: number; at: number }> = [];
  const p = (i: number): TunnelPoint => path[Math.max(0, Math.min(path.length - 1, i))];
  for (let i = 0; i < path.length - 1; i++) {
    const [a, b, c, d] = [p(i - 1), p(i), p(i + 1), p(i + 2)];
    const n = Math.max(2, Math.ceil(Math.hypot(c.x - b.x, c.z - b.z)));
    for (let j = 0; j < n; j++) {
      const t = j / n;
      const f = (k: 'x' | 'z'): number => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t ** 3);
      out.push({ x: f('x'), z: f('z'), w: b.w + (c.w - b.w) * smooth(t), at: i + t });
    }
  }
  const e = path[path.length - 1];
  out.push({ x: e.x, z: e.z, w: e.w, at: path.length - 1 });
  return out;
}

export class CaveField {
  readonly x0: number;
  readonly z0: number;
  /** Number of nodes (1 m apart) along x and z. */
  readonly nx: number;
  readonly nz: number;
  /** Distance to the rock by node: > 0 in the open. */
  private readonly d: Float32Array;
  private readonly floor: Float32Array;
  private readonly ceil: Float32Array;
  private readonly tunnels = new Map<CaveRoom, Dense[]>();
  /** Wall lines with the open cave on the side of the normal, joined end to end. */
  readonly walls: CaveWallRun[][];

  /** `ground` = terrain height at a local point, relative to the site. */
  constructor(readonly cave: CaveModule, ground: (x: number, z: number) => number) {
    for (const r of cave.rooms) if (r.shape?.k === 'tunnel') this.tunnels.set(r, this.lay(r.shape.path));
    this.x0 = Math.min(...cave.rooms.map((r) => r.x0)) - 3;
    this.z0 = Math.min(...cave.rooms.map((r) => r.z0)) - 3;
    // the field ends at the mouth, where the terrain takes over
    const front = cave.mouths[0].z;
    this.nx = Math.max(...cave.rooms.map((r) => r.x1)) + 3 - this.x0 + 1;
    this.nz = front - this.z0 + 1;
    const n = this.nx * this.nz;
    this.d = new Float32Array(n);
    this.floor = new Float32Array(n);
    this.ceil = new Float32Array(n);
    for (let j = 0; j < this.nz; j++) {
      for (let i = 0; i < this.nx; i++) {
        const x = this.x0 + i;
        const z = this.z0 + j;
        const k = j * this.nx + i;
        const e = this.evaluate(x, z);
        this.d[k] = e.d;
        if (e.d < -RIM - 3) continue;
        const g = ground(x, z);
        const inside = smooth((front - z) / 6);
        this.floor[k] = Math.max(g + 0.04, g + 0.04 + (e.floor - g) * inside);
        this.ceil[k] = this.floor[k] + e.h;
      }
    }
    this.walls = this.trace();
  }

  /** Tunnel curve with a floor height at every point. */
  private lay(path: readonly TunnelPoint[]): Dense[] {
    const pts = curve(path);
    const run = [0];
    for (let i = 1; i < pts.length; i++) run.push(run[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
    const chamberFloor = (p: TunnelPoint): number => {
      let best = -Infinity;
      let y = 0;
      for (const r of this.cave.rooms) {
        if (r.shape?.k !== 'chamber') continue;
        const c = this.chamber(r.shape, p.x, p.z);
        if (c.d > best) [best, y] = [c.d, c.y];
      }
      return best > -1 ? y : 0;
    };
    const knots = path.flatMap((p, i) => {
      const end = i === 0 || i === path.length - 1;
      return p.y !== undefined || end ? [{ s: run[pts.findIndex((q) => q.at >= i)], y: p.y ?? chamberFloor(p) }] : [];
    });
    return pts.map((p, i) => {
      const j = Math.max(1, knots.findIndex((k) => k.s >= run[i]));
      const [a, b] = [knots[j - 1], knots[j]];
      const t = b.s > a.s ? (run[i] - a.s) / (b.s - a.s) : 0;
      // half way between an even ramp and one with level ends
      return { x: p.x, z: p.z, w: p.w, y: a.y + (b.y - a.y) * (0.6 * t + 0.4 * smooth(t)) };
    });
  }

  private chamber(s: Extract<CaveShape, { k: 'chamber' }>, x: number, z: number): { d: number; y: number } {
    const dx = x - s.x;
    const dz = z - s.z;
    const q = Math.hypot(dx / s.rx, dz / s.rz);
    // distance along the ray from the middle, good enough on either side of the wall
    const d = q < 1e-6 ? Math.min(s.rx, s.rz) : Math.min((Math.hypot(dx, dz) / q) * (1 - q), Math.min(s.rx, s.rz));
    const k = Math.max(1, q);
    return { d, y: s.y + ((s.tx ?? 0) * dx + (s.tz ?? 0) * dz) / k };
  }

  /** Distance to the wall of one room, with its floor height there. */
  private part(r: CaveRoom, x: number, z: number): { d: number; y: number; size: number } {
    const s = r.shape!;
    if (s.k === 'chamber') {
      const size = Math.min(s.rx, s.rz);
      return { ...this.chamber(s, x, z), size };
    }
    const pts = this.tunnels.get(r)!;
    const best = { d: -Infinity, y: 0, size: 1 };
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const ux = b.x - a.x;
      const uz = b.z - a.z;
      const t = Math.max(0, Math.min(1, ((x - a.x) * ux + (z - a.z) * uz) / (ux * ux + uz * uz || 1)));
      const w = a.w + (b.w - a.w) * t;
      const d = w - Math.hypot(x - a.x - ux * t, z - a.z - uz * t);
      if (d > best.d) [best.d, best.y, best.size] = [d, a.y + (b.y - a.y) * t, w];
    }
    return best;
  }

  private evaluate(x: number, z: number): { d: number; floor: number; h: number } {
    let d = -9;
    let sum = 0;
    let floor = 0;
    let h = 0;
    let near = { d: -Infinity, y: 0, h: 0 };
    for (const r of this.cave.rooms) {
      if (x < r.x0 - 5 || x > r.x1 + 5 || z < r.z0 - 5 || z > r.z1 + 5) continue;
      const p = this.part(r, x, z);
      const pd = p.d + wobble(x + r.x0, z) * Math.min(1.1, p.size * 0.12);
      d = Math.max(d, pd);
      // vaulted: half the height at the wall, all of it once far enough in
      const u = 1 - Math.max(0, Math.min(1, pd / Math.min(p.size, r.h * 0.8)));
      const y = p.y + (r.shape!.k === 'chamber' ? 0.14 * wobble(z * 1.3, x * 1.3) : 0);
      const ph = Math.max(2.5, r.h * (0.5 + 0.5 * Math.sqrt(1 - u * u)));
      if (pd > near.d) near = { d: pd, y, h: ph };
      const w = Math.min(3, Math.max(0, pd + BLEND)) ** 2;
      sum += w;
      floor += w * y;
      h += w * ph;
    }
    if (sum > 0) [floor, h] = [floor / sum, h / sum];
    else [floor, h] = [near.y, near.h];
    for (const p of this.cave.pillars ?? []) d = Math.min(d, Math.hypot(x - p.x, z - p.z) - p.r * (1 + 0.16 * wobble(x * 2, z * 2)));
    return { d, floor, h };
  }

  private lerp(a: Float32Array, x: number, z: number): number {
    const fx = Math.max(0, Math.min(this.nx - 1.001, x - this.x0));
    const fz = Math.max(0, Math.min(this.nz - 1.001, z - this.z0));
    const i = Math.floor(fx);
    const j = Math.floor(fz);
    const u = fx - i;
    const v = fz - j;
    const k = j * this.nx + i;
    return (a[k] * (1 - u) + a[k + 1] * u) * (1 - v) + (a[k + this.nx] * (1 - u) + a[k + this.nx + 1] * u) * v;
  }

  private covers(x: number, z: number): boolean {
    return x >= this.x0 && z >= this.z0 && x <= this.x0 + this.nx - 1 && z <= this.z0 + this.nz - 1;
  }

  /** Distance to the nearest rock (m), negative inside it. */
  open(x: number, z: number): number {
    return this.covers(x, z) ? this.lerp(this.d, x, z) : -99;
  }

  /** Floor height, or null in the rock and outside. */
  floorAt(x: number, z: number): number | null {
    return this.open(x, z) > -RIM ? this.lerp(this.floor, x, z) : null;
  }

  ceilingAt(x: number, z: number): number | null {
    return this.open(x, z) > -RIM ? this.lerp(this.ceil, x, z) : null;
  }

  /** The room a point belongs to; walkers leaning on a wall still count as inside. */
  roomAt(x: number, z: number): CaveRoom | null {
    if (this.open(x, z) < -0.7) return null;
    let best: CaveRoom | null = null;
    let score = -Infinity;
    for (const r of this.cave.rooms) {
      if (x < r.x0 - 2 || x > r.x1 + 2 || z < r.z0 - 2 || z > r.z1 + 2) continue;
      // a tunnel that ends inside a chamber leaves the ground there to the chamber
      const s = this.part(r, x, z).d + (r.shape!.k === 'chamber' ? 100 : 0);
      if (s > (r.shape!.k === 'chamber' ? 100 : -3) && s > score) [score, best] = [s, r];
    }
    if (best) return best;
    for (const r of this.cave.rooms) {
      const s = this.part(r, x, z).d;
      if (s > score) [score, best] = [s, r];
    }
    return best;
  }

  /** Marching squares over the distance field, joined to lines and simplified. */
  private trace(): CaveWallRun[][] {
    type P = { x: number; z: number; key: string };
    const next = new Map<string, { a: P; b: P }>();
    const ends = new Set<string>();
    const val = (i: number, j: number): number => this.d[j * this.nx + i];
    for (let j = 0; j < this.nz - 1; j++) {
      for (let i = 0; i < this.nx - 1; i++) {
        const c: Array<[number, number]> = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]];
        const v = c.map(([a, b]) => val(a, b));
        if (v.every((q) => q > 0) || v.every((q) => q <= 0)) continue;
        const cross = (e: number): P => {
          const f = (e + 1) % 4;
          const t = v[e] / (v[e] - v[f]);
          const lo = Math.min(c[e][0] + c[e][1] * this.nx, c[f][0] + c[f][1] * this.nx);
          return { x: this.x0 + c[e][0] + (c[f][0] - c[e][0]) * t, z: this.z0 + c[e][1] + (c[f][1] - c[e][1]) * t, key: `${lo}${e % 2 ? 'v' : 'h'}` };
        };
        for (let e = 0; e < 4; e++) {
          if (!(v[e] > 0 && v[(e + 1) % 4] <= 0)) continue;
          // leaving the open part here; it is entered again at the next crossing, and lies left of the line between
          let f = (e + 1) % 4;
          while (!(v[f] <= 0 && v[(f + 1) % 4] > 0)) f = (f + 1) % 4;
          const a = cross(e);
          const b = cross(f);
          next.set(a.key, { a, b });
          ends.add(b.key);
        }
      }
    }
    const lines: CaveWallRun[][] = [];
    const follow = (from: string): void => {
      const pts: P[] = [];
      let s = next.get(from);
      while (s) {
        next.delete(s.a.key);
        if (!pts.length) pts.push(s.a);
        pts.push(s.b);
        s = next.get(s.b.key);
      }
      const line = this.straighten(pts);
      const runs: CaveWallRun[] = [];
      for (let i = 1; i < line.length; i++) {
        const [a, b] = [line[i - 1], line[i]];
        const len = Math.hypot(b.x - a.x, b.z - a.z);
        if (len < 1e-3) continue;
        const mx = (a.x + b.x) / 2;
        const mz = (a.z + b.z) / 2;
        runs.push({ x0: a.x, z0: a.z, x1: b.x, z1: b.z, nx: -(b.z - a.z) / len, nz: (b.x - a.x) / len, h: this.lerp(this.ceil, mx, mz) });
      }
      if (runs.length) lines.push(runs);
    };
    // open lines start at the mouth, the others are closed
    for (const k of [...next.keys()]) if (!ends.has(k)) follow(k);
    for (const k of [...next.keys()]) if (next.has(k)) follow(k);
    return lines;
  }

  /** Douglas-Peucker. */
  private straighten<P extends { x: number; z: number }>(pts: readonly P[]): P[] {
    const keep = new Set([0, pts.length - 1, Math.floor(pts.length / 2)]);
    const split = (a: number, b: number): void => {
      let far = 0;
      let at = -1;
      const [p, q] = [pts[a], pts[b]];
      const len = Math.hypot(q.x - p.x, q.z - p.z);
      for (let i = a + 1; i < b; i++) {
        const e = len < 1e-6 ? Math.hypot(pts[i].x - p.x, pts[i].z - p.z) : Math.abs((q.x - p.x) * (pts[i].z - p.z) - (q.z - p.z) * (pts[i].x - p.x)) / len;
        if (e > far) [far, at] = [e, i];
      }
      if (at < 0 || far <= WALL_TOLERANCE) return;
      keep.add(at);
      split(a, at);
      split(at, b);
    };
    const mid = Math.floor(pts.length / 2);
    split(0, mid);
    split(mid, pts.length - 1);
    return [...keep].sort((a, b) => a - b).map((i) => pts[i]);
  }
}
