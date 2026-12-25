/**
 * Building blocks of the region structures (cities, temples, caves...). One plan per site (`structurePlans.ts`) lists
 * modules in site-local coordinates; this file turns them into what gameplay needs:
 *   - box / cylinder colliders for `ColliderGrid` (walls, towers, houses),
 *   - analytic walking surfaces and ceilings (stairs, decks, spiral ramps, cave roofs), read through `meshLandmarks`,
 *   - cave floor cells, for monsters (spawning, sight, path finding) and for the dark inside.
 * The client draws the same modules, so what you see is what you bump into. Pure TS: no 'three' / DOM.
 *
 * Local axes: +z is the front of the site, `ry` follows Three.js (`group.rotation.y`), y = 0 is the ground at the site.
 */
import { CaveField, type CaveShape } from './caveField.ts';
import type { ColliderPrimitive } from './types.ts';

// ------------------------------------------------------------------------------------------------ modules

interface Base {
  x: number;
  z: number;
  /** Base height above the site ground (default 0). */
  y?: number;
  ry?: number;
  /** `y` counts from the terrain under the module instead of the site ground (uneven sites). */
  ground?: boolean;
  /** Free style tag for the client. */
  look?: string;
  /** Drawn only, no collision. */
  ghost?: boolean;
}

export type RoofKind = 'cone' | 'spike' | 'dome' | 'crenel' | 'palace' | 'gable' | 'hip' | 'flat' | 'pagoda' | 'none';

export interface WallModule {
  k: 'wall';
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  h: number;
  th: number;
  y?: number;
  look?: string;
  /** Has a walkway on top. */
  walk?: boolean;
}
export interface TowerModule extends Base { k: 'tower'; r: number; h: number; sides?: number; roof: RoofKind }
export interface BlockModule extends Base { k: 'block'; w: number; d: number; h: number; roof: RoofKind; walk?: boolean }
export interface HouseModule extends Base { k: 'house'; w: number; d: number; floors: number; seed: number }
export interface HallDoor { side: 'n' | 's' | 'e' | 'w'; w: number; h: number; at?: number }
/** A building you can walk into: walls with door gaps, a ceiling, and the ground as its floor. */
export interface HallModule extends Base { k: 'hall'; w: number; d: number; h: number; th: number; doors: HallDoor[]; roof: RoofKind }
export interface ColumnModule extends Base { k: 'column'; r: number; h: number }
/** Stairs climb along local +z from (x, z); the last `landing` metres (0.6) are level with the top. `open`: one leaves the landing sideways. */
export interface StairsModule extends Base { k: 'stairs'; w: number; run: number; rise: number; landing?: number; open?: boolean }
/** Flat floor you stand on. `bottom` is the underside; a floor whose bottom is at or below 0.3 m is solid to the ground. */
export interface DeckModule extends Base { k: 'deck'; w: number; d: number; top: number; bottom: number; rail?: boolean }
export interface DiscModule extends Base { k: 'disc'; r: number; ri?: number; top: number; bottom: number; rail?: boolean }
/** Spiral ramp around (x, z). Angles in radians, measured from +x towards +z. */
export interface HelixModule extends Base { k: 'helix'; ri: number; ro: number; y0: number; y1: number; a0: number; turns: number }
/** Hanging bridge between two points. */
export interface SpanModule { k: 'span'; x0: number; z0: number; y0: number; x1: number; z1: number; y1: number; w: number; sag: number; look?: string }
export interface RockModule extends Base { k: 'rock'; r: number; h: number; seed: number }
export interface TreeModule extends Base { k: 'tree'; r: number; h: number; seed: number }
/** Anything else that is solid as a cylinder; `kind` tells the client what to draw. */
export interface PropModule extends Base { k: 'prop'; kind: string; r: number; h: number; s?: number }

export interface CaveRoom {
  id: string;
  /** Integer cell bounds: x0 <= x < x1, z0 <= z < z1. Rooms with a `shape` only lie somewhere inside them. */
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  /** Ceiling height above the floor. */
  h: number;
  /** Natural chamber or tunnel. Either all rooms of a cave have one or none; without, rooms are boxes on level ground. */
  shape?: CaveShape;
  /** Monsters stay out (doorway, trading post). */
  safe?: boolean;
  /** Who lives here (dungeons only): always the same species, back `respawnSeconds` after they were killed. */
  dens?: CaveDenPlan[];
  /** Boss room: doorways that close during the fight (normal pointing inwards) and the place of the reward. */
  arena?: { gates: Array<{ x: number; z: number; nx: number; nz: number; half: number; h: number }>; chest: { x: number; z: number } };
}
export interface CaveDenPlan {
  monster: string;
  count: number;
  /** Local position; anywhere in the room when absent. */
  at?: { x: number; z: number };
}
export interface CaveModule {
  k: 'cave';
  look?: string;
  rooms: CaveRoom[];
  /** Columns of rock left standing in natural caves. */
  pillars?: Array<{ x: number; z: number; r: number }>;
  /** Openings to the outside: a stretch of the front edge (z = const, facing +z). */
  mouths: Array<{ x0: number; x1: number; z: number }>;
  /** Hill (or building) covering the rooms: a rounded rectangle. */
  mound: { x: number; z: number; rx: number; rz: number; h: number };
  /** Draw the hill? `false` when another module covers the rooms (pyramid, mountain gate). */
  hill: boolean;
  /** Monsters live here; they use the region's table and ignore day and night. */
  dungeon?: boolean;
}

export type StructureModule =
  | WallModule | TowerModule | BlockModule | HouseModule | HallModule | ColumnModule | StairsModule | DeckModule | DiscModule
  | HelixModule | SpanModule | RockModule | TreeModule | PropModule | CaveModule;

export interface StructurePlan {
  siteId: string;
  modules: StructureModule[];
  /** Radius (m) around the site kept free of trees, rocks and bushes. */
  clear: number;
  /** Radius (m) monsters neither enter nor spawn in (inhabited places). 0 = wild. */
  safe: number;
  /** Where travellers arrive, in local coordinates (used when the region's arrival point is at this site). */
  arrival: { x: number; z: number };
}

export interface StructurePose {
  x: number;
  y: number;
  z: number;
  ry: number;
}

// ------------------------------------------------------------------------------------------------ walking surfaces

/** Analytic surface in world space. `stand = false` is a roof you cannot stand on: only its underside counts. */
export type Surface =
  | { t: 'rect'; id: string; cx: number; cz: number; cos: number; sin: number; hw: number; hd: number; yA: number; yB: number; thick: number; bottom: number; sag: number; stand: boolean; r: number }
  | { t: 'disc'; id: string; cx: number; cz: number; ri: number; r: number; top: number; bottom: number; stand: boolean }
  /** Ceiling of a natural cave (its floor is part of the ground, see `setCaveFloor`). */
  | { t: 'vault'; id: string; cx: number; cz: number; r: number; field: CaveField; pose: StructurePose; stand: false }
  | { t: 'helix'; id: string; cx: number; cz: number; ri: number; r: number; a0: number; turns: number; y0: number; y1: number; thick: number; stand: boolean };

export interface SurfaceSample {
  top: number;
  bottom: number;
  stand: boolean;
}

const TAU = Math.PI * 2;

/** Adds every layer of surface `s` over world (x, z) to `out`. */
export function sampleSurface(s: Surface, x: number, z: number, out: SurfaceSample[]): void {
  const dx = x - s.cx;
  const dz = z - s.cz;
  if (s.t === 'rect') {
    const lx = dx * s.cos - dz * s.sin;
    const lz = dx * s.sin + dz * s.cos;
    if (Math.abs(lx) > s.hw || Math.abs(lz) > s.hd) return;
    const t = (lz + s.hd) / (2 * s.hd);
    const top = s.yA + (s.yB - s.yA) * t - s.sag * 4 * t * (1 - t);
    out.push({ top, bottom: Number.isNaN(s.bottom) ? top - s.thick : s.bottom, stand: s.stand });
    return;
  }
  if (s.t === 'vault') {
    const l = toLocal(s.pose, x, z);
    const y = s.field.ceilingAt(l.x, l.z);
    if (y !== null) out.push({ top: s.pose.y + y + 1.5, bottom: s.pose.y + y, stand: false });
    return;
  }
  const d = Math.hypot(dx, dz);
  if (d > s.r || d < s.ri) return;
  if (s.t === 'disc') {
    out.push({ top: s.top, bottom: s.bottom, stand: s.stand });
    return;
  }
  let a = (Math.atan2(dz, dx) - s.a0) % TAU;
  if (a < 0) a += TAU;
  for (let u = a / TAU; u <= s.turns; u++) {
    const top = s.y0 + ((s.y1 - s.y0) * u) / s.turns;
    out.push({ top, bottom: top - s.thick, stand: s.stand });
  }
}

// ------------------------------------------------------------------------------------------------ caves

export interface CaveWallRun {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  /** Unit normal pointing into the room. */
  nx: number;
  nz: number;
  h: number;
}

/** Distance (m) the walkers of a cave keep from furniture. */
const CAVE_ELBOW_ROOM = 0.6;

const cellKey = (x: number, z: number): number => (x + 512) * 1024 + (z + 512);

/** Floor cells of a cave (1 m), its wall runs, and distance fields for path finding. Local coordinates. */
export class CaveGrid {
  /** Ceiling height by cell. */
  private readonly cells = new Map<number, number>();
  /** Cells with a full ring of floor around them: a monster fits there without scraping the wall. */
  private readonly roomy = new Set<number>();
  /** Cells taken by a column, a coffin, a heap of ore... */
  private readonly blocked = new Set<number>();
  readonly walls: CaveWallRun[] = [];
  private readonly fields = new Map<number, Map<number, number>>();
  private roomyList: Array<{ x: number; z: number }> | null = null;
  /** Set for natural caves. */
  readonly field: CaveField | null;

  /** `ground` = terrain height at a local point, relative to the site. */
  constructor(readonly cave: CaveModule, ground: (x: number, z: number) => number) {
    this.field = cave.rooms.some((r) => r.shape) ? new CaveField(cave, ground) : null;
    if (this.field) {
      const f = this.field;
      for (let x = f.x0; x < f.x0 + f.nx - 1; x++) for (let z = f.z0; z < f.z0 + f.nz - 1; z++) if (f.open(x + 0.5, z + 0.5) > 0.2) this.cells.set(cellKey(x, z), f.ceilingAt(x + 0.5, z + 0.5)!);
    } else for (const r of cave.rooms) for (let x = r.x0; x < r.x1; x++) for (let z = r.z0; z < r.z1; z++) this.cells.set(cellKey(x, z), r.h);
    for (const k of this.cells.keys()) {
      const x = Math.floor(k / 1024) - 512;
      const z = (k % 1024) - 512;
      let ok = true;
      for (let i = -1; i <= 1 && ok; i++) for (let j = -1; j <= 1; j++) if (!this.cells.has(cellKey(x + i, z + j)) && !this.isMouth(x + i, z + j)) ok = false;
      if (ok) this.roomy.add(k);
    }
    if (this.field) this.walls.push(...this.field.walls.flat());
    else this.buildWalls();
  }

  /** Something solid stands here: `inside` tells whether a local point is too close to it to walk there. */
  block(lx: number, lz: number, reach: number, inside: (x: number, z: number) => boolean): void {
    for (let x = Math.floor(lx - reach); x <= lx + reach; x++) {
      for (let z = Math.floor(lz - reach); z <= lz + reach; z++) {
        const k = cellKey(x, z);
        if (!this.cells.has(k) || !inside(x + 0.5, z + 0.5)) continue;
        this.blocked.add(k);
        this.roomy.delete(k);
      }
    }
  }

  private isMouth(x: number, z: number): boolean {
    return this.cave.mouths.some((m) => z >= m.z && z < m.z + 2 && x >= m.x0 && x < m.x1);
  }

  /** Ceiling height at a local point, 0 = not a floor cell. */
  heightAt(lx: number, lz: number): number {
    // walls of natural caves cut through cells
    if (this.field) return this.field.open(lx, lz) > -0.3 ? this.field.ceilingAt(lx, lz)! : 0;
    return this.cells.get(cellKey(Math.floor(lx), Math.floor(lz))) ?? 0;
  }

  /** Floor height above the site ground at a local point; null where the terrain is the floor. */
  floorAt(lx: number, lz: number): number | null {
    return this.field?.floorAt(lx, lz) ?? null;
  }

  roomAt(lx: number, lz: number): CaveRoom | null {
    if (this.field) return this.field.roomAt(lx, lz);
    return this.cave.rooms.find((r) => lx >= r.x0 && lx < r.x1 && lz >= r.z0 && lz < r.z1) ?? null;
  }

  insideMound(lx: number, lz: number, margin = 0): boolean {
    const m = this.cave.mound;
    return moundDistance(m, lx, lz) > -margin;
  }

  private buildWalls(): void {
    const { rooms } = this.cave;
    const minX = Math.min(...rooms.map((r) => r.x0));
    const maxX = Math.max(...rooms.map((r) => r.x1));
    const minZ = Math.min(...rooms.map((r) => r.z0));
    const maxZ = Math.max(...rooms.map((r) => r.z1));
    const run = (along: 'x' | 'z', fixed: number, from: number, to: number, side: 1 | -1): void => {
      // `side`: the floor lies on the positive (1) or negative (-1) side of the line
      let start: number | null = null;
      let h = 0;
      const flush = (end: number): void => {
        if (start === null) return;
        this.walls.push(
          along === 'x'
            ? { x0: start, z0: fixed, x1: end, z1: fixed, nx: 0, nz: side, h }
            : { x0: fixed, z0: start, x1: fixed, z1: end, nx: side, nz: 0, h },
        );
        start = null;
      };
      for (let i = from; i <= to; i++) {
        const inX = along === 'x' ? i : side === 1 ? fixed : fixed - 1;
        const inZ = along === 'x' ? (side === 1 ? fixed : fixed - 1) : i;
        const outX = along === 'x' ? i : side === 1 ? fixed - 1 : fixed;
        const outZ = along === 'x' ? (side === 1 ? fixed - 1 : fixed) : i;
        const ch = i < to ? (this.cells.get(cellKey(inX, inZ)) ?? 0) : 0;
        const wall = ch > 0 && !this.cells.has(cellKey(outX, outZ)) && !(along === 'x' && side === -1 && this.isMouth(outX, outZ));
        if (!wall || ch !== h) flush(i);
        if (wall && start === null) {
          start = i;
          h = ch;
        }
      }
    };
    for (let z = minZ; z <= maxZ; z++) {
      run('x', z, minX, maxX, 1);
      run('x', z, minX, maxX, -1);
    }
    for (let x = minX; x <= maxX; x++) {
      run('z', x, minZ, maxZ, 1);
      run('z', x, minZ, maxZ, -1);
    }
  }

  /** Can (x1, z1) be seen from (x0, z0)? Rock between them blocks the view; open air outside the hill does not. */
  sees(x0: number, z0: number, x1: number, z1: number): boolean {
    const d = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.ceil(d / 0.5);
    for (let i = 1; i < n; i++) {
      const x = x0 + ((x1 - x0) * i) / n;
      const z = z0 + ((z1 - z0) * i) / n;
      if (!this.heightAt(x, z) && this.insideMound(x, z)) return false;
    }
    return true;
  }

  /** Can somebody walk straight from (x0, z0) to (x1, z1), with neither rock nor furniture in the way? */
  isOpen(x0: number, z0: number, x1: number, z1: number): boolean {
    if (!this.sees(x0, z0, x1, z1)) return false;
    const from = cellKey(Math.floor(x0), Math.floor(z0));
    const to = cellKey(Math.floor(x1), Math.floor(z1));
    const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.3);
    for (let i = 1; i < n; i++) {
      const k = cellKey(Math.floor(x0 + ((x1 - x0) * i) / n), Math.floor(z0 + ((z1 - z0) * i) / n));
      // whoever leans against a coffin may leave it, or be reached there
      if (k !== from && k !== to && this.blocked.has(k)) return false;
    }
    return true;
  }

  /** Next point on the way to (tx, tz) for a walker at (x, z) in the cave; null when there is no way or no need. */
  next(x: number, z: number, tx: number, tz: number): { x: number; z: number } | null {
    let gx = Math.floor(tx);
    let gz = Math.floor(tz);
    if (this.field && !this.cells.has(cellKey(gx, gz)) && this.field.open(tx, tz) > -1) {
      // leaning on a wall: walk to the nearest cell
      let best = Infinity;
      const [ox, oz] = [gx, gz];
      for (let i = -2; i <= 2; i++) {
        for (let j = -2; j <= 2; j++) {
          const d = Math.hypot(ox + i + 0.5 - tx, oz + j + 0.5 - tz);
          if (d < best && this.cells.has(cellKey(ox + i, oz + j))) [best, gx, gz] = [d, ox + i, oz + j];
        }
      }
    }
    if (!this.cells.has(cellKey(gx, gz))) {
      // target outside: head for the nearest mouth
      const m = [...this.cave.mouths].sort((a, b) => Math.hypot((a.x0 + a.x1) / 2 - tx, a.z - tz) - Math.hypot((b.x0 + b.x1) / 2 - tx, b.z - tz))[0];
      if (!m) return null;
      gx = Math.floor((m.x0 + m.x1) / 2);
      gz = m.z - 1;
    }
    const field = this.wayTo(gx, gz);
    const cx = Math.floor(x);
    const cz = Math.floor(z);
    let best = field.get(cellKey(cx, cz)) ?? Infinity;
    let out: { x: number; z: number } | null = null;
    // look two cells ahead for a smoother path
    for (let i = -2; i <= 2; i++) {
      for (let j = -2; j <= 2; j++) {
        const v = field.get(cellKey(cx + i, cz + j));
        if (v === undefined || v >= best) continue;
        const px = cx + i + 0.5;
        const pz = cz + j + 0.5;
        if (!this.isOpen(x, z, px, pz)) continue;
        best = v;
        out = { x: px, z: pz };
      }
    }
    return out;
  }

  private wayTo(gx: number, gz: number): Map<number, number> {
    const key = cellKey(gx, gz);
    const hit = this.fields.get(key);
    if (hit) return hit;
    if (this.fields.size >= 24) this.fields.delete(this.fields.keys().next().value!);
    // Dial's algorithm with small integer costs: hugging a wall costs three times as much, and squeezing past
    // furniture so much that it only happens to somebody who starts or ends there
    const dist = new Map<number, number>([[key, 0]]);
    const buckets: number[][] = [[key]];
    for (let d = 0; d < buckets.length; d++) {
      const list = buckets[d];
      if (!list) continue;
      for (const k of list) {
        if (dist.get(k)! < d) continue;
        for (const step of [1024, -1024, 1, -1]) {
          const n = k + step;
          if (!this.cells.has(n)) continue;
          const nd = d + (this.roomy.has(n) ? 1 : this.blocked.has(n) ? 25 : 3);
          if (nd >= (dist.get(n) ?? Infinity)) continue;
          dist.set(n, nd);
          (buckets[nd] ??= []).push(n);
        }
      }
    }
    this.fields.set(key, dist);
    return dist;
  }

  /** The closest cell with room to stand that can be reached in a straight line: the way out of a corner. */
  nearestRoomy(lx: number, lz: number): { x: number; z: number } | null {
    let best: { x: number; z: number } | null = null;
    let bestD = 0.25;
    let reach = Infinity;
    for (let x = Math.floor(lx) - 3; x <= lx + 3; x++) {
      for (let z = Math.floor(lz) - 3; z <= lz + 3; z++) {
        if (!this.roomy.has(cellKey(x, z))) continue;
        const d = Math.hypot(x + 0.5 - lx, z + 0.5 - lz);
        if (d < bestD || d >= reach || !this.isOpen(lx, lz, x + 0.5, z + 0.5)) continue;
        [best, reach] = [{ x: x + 0.5, z: z + 0.5 }, d];
      }
    }
    return best;
  }

  /** Is there room to stand here, away from the walls? */
  isRoomy(lx: number, lz: number): boolean {
    return this.roomy.has(cellKey(Math.floor(lx), Math.floor(lz)));
  }

  /** Floor cells with room to stand, for spawning (deterministic order). */
  roomyCells(): ReadonlyArray<{ x: number; z: number }> {
    return (this.roomyList ??= [...this.roomy].sort((a, b) => a - b).map((k) => ({ x: Math.floor(k / 1024) - 512 + 0.5, z: (k % 1024) - 512 + 0.5 })));
  }

  /** Is every room reachable from the first mouth? (QA) */
  unreachableRooms(): string[] {
    const m = this.cave.mouths[0];
    const f = this.wayTo(Math.floor((m.x0 + m.x1) / 2), m.z - 1);
    if (this.field) {
      const met = new Set([...f.keys()].map((k) => this.roomAt(Math.floor(k / 1024) - 512 + 0.5, (k % 1024) - 512 + 0.5)));
      return this.cave.rooms.filter((r) => !met.has(r)).map((r) => r.id);
    }
    return this.cave.rooms.filter((r) => !f.has(cellKey(Math.floor((r.x0 + r.x1) / 2), Math.floor((r.z0 + r.z1) / 2)))).map((r) => r.id);
  }
}

/** Signed distance (approx. metres, > 0 inside) to the rounded footprint of a hill. */
export function moundDistance(m: CaveModule['mound'], lx: number, lz: number): number {
  const u = Math.abs(lx - m.x) / m.rx;
  const v = Math.abs(lz - m.z) / m.rz;
  const q = (u ** 4 + v ** 4) ** 0.25;
  return (1 - q) * Math.min(m.rx, m.rz);
}

/** Radius of the hill footprint in direction `a` from its centre. */
export function moundRadius(m: CaveModule['mound'], a: number): number {
  const c = Math.abs(Math.cos(a)) / m.rx;
  const s = Math.abs(Math.sin(a)) / m.rz;
  return 1 / (c ** 4 + s ** 4) ** 0.25;
}

// ------------------------------------------------------------------------------------------------ compiling a plan

export interface CompiledStructure {
  plan: StructurePlan;
  pose: StructurePose;
  colliders: ColliderPrimitive[];
  surfaces: Surface[];
  caves: CaveGrid[];
}

/** Stairs colliders stay this far under the steps, so a walker's body never catches on the next step. */
const STEP_CLEARANCE = 0.45;
const LANDING = 0.6;

export function toWorld(p: StructurePose, lx: number, lz: number): { x: number; z: number } {
  const c = Math.cos(p.ry);
  const s = Math.sin(p.ry);
  return { x: p.x + lx * c + lz * s, z: p.z - lx * s + lz * c };
}

export function toLocal(p: StructurePose, wx: number, wz: number): { x: number; z: number } {
  const c = Math.cos(p.ry);
  const s = Math.sin(p.ry);
  const dx = wx - p.x;
  const dz = wz - p.z;
  return { x: dx * c - dz * s, z: dx * s + dz * c };
}

/** Door gaps of a hall wall: [from, to] along the wall, plus the solid stretches between them. */
export function hallWallPieces(m: HallModule, side: HallDoor['side']): { len: number; solid: Array<[number, number]>; doors: Array<{ from: number; to: number; h: number }> } {
  const len = side === 'n' || side === 's' ? m.w : m.d;
  const doors = m.doors
    .filter((d) => d.side === side)
    .map((d) => ({ from: (d.at ?? 0) - d.w / 2, to: (d.at ?? 0) + d.w / 2, h: d.h }))
    .sort((a, b) => a.from - b.from);
  const solid: Array<[number, number]> = [];
  let c = -len / 2;
  for (const d of doors) {
    if (d.from > c) solid.push([c, d.from]);
    c = d.to;
  }
  if (c < len / 2) solid.push([c, len / 2]);
  return { len, solid, doors };
}

/** Centre of a hall wall in hall-local coordinates and the rotation that turns local +x along it. */
export function hallSide(m: HallModule, side: HallDoor['side']): { x: number; z: number; ry: number } {
  const hz = m.d / 2 - m.th / 2;
  const hx = m.w / 2 - m.th / 2;
  if (side === 's') return { x: 0, z: hz, ry: 0 };
  if (side === 'n') return { x: 0, z: -hz, ry: Math.PI };
  if (side === 'e') return { x: hx, z: 0, ry: Math.PI / 2 };
  return { x: -hx, z: 0, ry: -Math.PI / 2 };
}

export function compileStructure(plan: StructurePlan, pose: StructurePose, terrain: (x: number, z: number) => number): CompiledStructure {
  const colliders: ColliderPrimitive[] = [];
  const surfaces: Surface[] = [];
  const caves: CaveGrid[] = [];
  let n = 0;
  const id = (): string => `col_st_${plan.siteId}_${n++}`;
  const sid = (): string => `sf_${plan.siteId}_${surfaces.length}`;

  const localGround = (x: number, z: number): number => {
    const p = toWorld(pose, x, z);
    return terrain(p.x, p.z) - pose.y;
  };
  // caves first: what stands in a natural one stands on its floor
  const caveGrids = new Map<CaveModule, CaveGrid>();
  for (const m of plan.modules) if (m.k === 'cave') caveGrids.set(m, new CaveGrid(m, localGround));
  caves.push(...caveGrids.values());
  /** World height of the floor of a cave (the site ground elsewhere). */
  const floorY = (x: number, z: number): number => {
    for (const c of caves) {
      const y = c.floorAt(x, z);
      if (y !== null) return pose.y + y;
    }
    return pose.y;
  };

  /** Furniture as the walkers of a cave see it: local centre, reach and shape. */
  const solids: Array<{ x: number; z: number; reach: number; inside: (x: number, z: number) => boolean }> = [];
  /** Too low to stop anybody, or overhead. */
  const underfoot = (y: number, h: number, floor: number): boolean => y + h < floor + 0.3 || y > floor + 2.5;

  /** Solid box: local centre, sizes, world base height `y`. */
  const box = (lx: number, lz: number, w: number, d: number, y: number, h: number, ry: number, tag = 'structure'): void => {
    if (tag !== 'cave' && !underfoot(y, h, floorY(lx, lz))) {
      const inside = (x: number, z: number): boolean => {
        const q = toLocal({ x: lx, y: 0, z: lz, ry }, x, z);
        return Math.abs(q.x) < w / 2 + CAVE_ELBOW_ROOM && Math.abs(q.z) < d / 2 + CAVE_ELBOW_ROOM;
      };
      solids.push({ x: lx, z: lz, reach: Math.hypot(w, d) / 2 + CAVE_ELBOW_ROOM, inside });
    }
    const p = toWorld(pose, lx, lz);
    // ColliderGrid turns boxes the opposite way to Three.js
    colliders.push({ id: id(), kind: 'box', x: p.x, y: y + h / 2, z: p.z, halfW: w / 2, halfH: h / 2, halfD: d / 2, rotationY: -(pose.ry + ry), tag });
  };
  const cyl = (lx: number, lz: number, r: number, y: number, h: number, tag = 'structure'): void => {
    if (!underfoot(y, h, floorY(lx, lz))) solids.push({ x: lx, z: lz, reach: r + CAVE_ELBOW_ROOM, inside: (x, z) => Math.hypot(x - lx, z - lz) < r + CAVE_ELBOW_ROOM });
    const p = toWorld(pose, lx, lz);
    colliders.push({ id: id(), kind: 'cylinder', x: p.x, y: y + h / 2, z: p.z, radius: r, halfH: h / 2, tag });
  };
  const rect = (lx: number, lz: number, w: number, d: number, ry: number, yA: number, yB: number, opt: { thick?: number; bottom?: number; sag?: number; stand?: boolean } = {}): void => {
    const p = toWorld(pose, lx, lz);
    const a = pose.ry + ry;
    surfaces.push({
      t: 'rect', id: sid(), cx: p.x, cz: p.z, cos: Math.cos(a), sin: Math.sin(a), hw: w / 2, hd: d / 2, yA, yB,
      thick: opt.thick ?? 0.4, bottom: opt.bottom ?? NaN, sag: opt.sag ?? 0, stand: opt.stand ?? true, r: Math.hypot(w, d) / 2,
    });
  };
  const baseY = (m: { x: number; z: number; y?: number; ground?: boolean }): number => {
    if (!m.ground) return floorY(m.x, m.z) + (m.y ?? 0);
    const p = toWorld(pose, m.x, m.z);
    return terrain(p.x, p.z) + (m.y ?? 0);
  };

  for (const m of plan.modules) {
    if ('ghost' in m && m.ghost) continue;
    switch (m.k) {
      case 'wall': {
        const len = Math.hypot(m.x1 - m.x0, m.z1 - m.z0);
        const ry = Math.atan2(-(m.z1 - m.z0), m.x1 - m.x0);
        const cx = (m.x0 + m.x1) / 2;
        const cz = (m.z0 + m.z1) / 2;
        const y = pose.y + (m.y ?? 0);
        box(cx, cz, len, m.th, y - 2, m.h + 2 - 0.06, ry);
        if (m.walk) rect(cx, cz, len, m.th, ry, y + m.h, y + m.h, { bottom: y });
        break;
      }
      case 'tower':
        cyl(m.x, m.z, m.r, baseY(m) - 2, m.h + 2);
        break;
      case 'column':
      case 'rock':
      case 'tree':
        cyl(m.x, m.z, m.k === 'rock' ? m.r * 0.82 : m.r, baseY(m) - 2, m.h + 2);
        break;
      case 'prop':
        cyl(m.x, m.z, m.r, baseY(m) - 1, m.h + 1);
        break;
      case 'block': {
        const y = baseY(m);
        box(m.x, m.z, m.w, m.d, y - 2, m.h + 2 - 0.06, m.ry ?? 0);
        if (m.walk) rect(m.x, m.z, m.w, m.d, m.ry ?? 0, y + m.h, y + m.h, { bottom: y });
        break;
      }
      case 'house':
        box(m.x, m.z, m.w, m.d, baseY(m) - 1, m.floors * 3.2 + 2.6, m.ry ?? 0);
        break;
      case 'hall': {
        const y = baseY(m);
        const ry = m.ry ?? 0;
        const c = Math.cos(ry);
        const s = Math.sin(ry);
        for (const side of ['n', 's', 'e', 'w'] as const) {
          const at = hallSide(m, side);
          const put = (from: number, to: number, y0: number, h: number): void => {
            const u = (from + to) / 2;
            const lx = at.x + u * Math.cos(at.ry);
            const lz = at.z - u * Math.sin(at.ry);
            box(m.x + lx * c + lz * s, m.z - lx * s + lz * c, to - from, m.th, y0, h, ry + at.ry);
          };
          const pieces = hallWallPieces(m, side);
          for (const [a, b] of pieces.solid) put(a, b, y - 2, m.h + 2);
          for (const d of pieces.doors) if (d.h < m.h - 0.2) put(d.from, d.to, y + d.h, m.h - d.h);
        }
        rect(m.x, m.z, m.w, m.d, ry, y + m.h + 1, y + m.h + 1, { bottom: y + m.h, stand: false });
        break;
      }
      case 'stairs': {
        const y = baseY(m);
        const ry = m.ry ?? 0;
        const c = Math.cos(ry);
        const s = Math.sin(ry);
        const landing = m.landing ?? LANDING;
        const slope = m.run - landing;
        rect(m.x + s * (slope / 2), m.z + c * (slope / 2), m.w, slope, ry, y, y + m.rise, { bottom: y - 1 });
        rect(m.x + s * (slope + landing / 2), m.z + c * (slope + landing / 2), m.w, landing + 0.02, ry, y + m.rise, y + m.rise, { bottom: y - 1 });
        const steps = Math.max(1, Math.ceil(m.rise / 0.8));
        for (let i = 1; i < steps; i++) {
          const from = (slope * i) / steps;
          const top = (m.rise * i) / steps - STEP_CLEARANCE;
          if (top <= 0.1) continue;
          const mid = (from + m.run) / 2;
          // each box reaches from its step to the far end: together they fill the stair body
          box(m.x + s * mid, m.z + c * mid, m.w, m.run - from, y - 1, top + 1, ry);
        }
        break;
      }
      case 'deck': {
        const y = baseY(m);
        rect(m.x, m.z, m.w, m.d, m.ry ?? 0, y + m.top, y + m.top, { bottom: y + m.bottom });
        if (m.bottom <= 0.3 && m.top > 0.7) box(m.x, m.z, m.w, m.d, y + m.bottom - 1, m.top - m.bottom + 1 - 0.06, m.ry ?? 0);
        break;
      }
      case 'disc': {
        const p = toWorld(pose, m.x, m.z);
        const y = baseY(m);
        surfaces.push({ t: 'disc', id: sid(), cx: p.x, cz: p.z, ri: m.ri ?? 0, r: m.r, top: y + m.top, bottom: y + m.bottom, stand: true });
        if (m.bottom <= 0.3 && m.top > 0.7 && !m.ri) cyl(m.x, m.z, m.r, y + m.bottom - 1, m.top - m.bottom + 1 - 0.06);
        break;
      }
      case 'helix': {
        const p = toWorld(pose, m.x, m.z);
        const y = baseY(m);
        surfaces.push({ t: 'helix', id: sid(), cx: p.x, cz: p.z, ri: m.ri, r: m.ro, a0: m.a0 - pose.ry, turns: m.turns, y0: y + m.y0, y1: y + m.y1, thick: 0.5, stand: true });
        break;
      }
      case 'span': {
        const len = Math.hypot(m.x1 - m.x0, m.z1 - m.z0);
        rect((m.x0 + m.x1) / 2, (m.z0 + m.z1) / 2, m.w, len, Math.atan2(m.x1 - m.x0, m.z1 - m.z0), pose.y + m.y0, pose.y + m.y1, { thick: 0.25, sag: m.sag });
        break;
      }
      case 'cave': {
        const grid = caveGrids.get(m)!;
        const TH = 1.4;
        if (grid.field) {
          for (const w of grid.walls) {
            const len = Math.hypot(w.x1 - w.x0, w.z1 - w.z0);
            box((w.x0 + w.x1) / 2 - (w.nx * TH) / 2, (w.z0 + w.z1) / 2 - (w.nz * TH) / 2, len + 0.1, TH, pose.y - 6, w.h + 8, Math.atan2(-(w.z1 - w.z0), w.x1 - w.x0), 'cave');
          }
          const c = toWorld(pose, m.mound.x, m.mound.z);
          surfaces.push({ t: 'vault', id: sid(), cx: c.x, cz: c.z, r: Math.hypot(m.mound.rx, m.mound.rz), field: grid.field, pose, stand: false });
        }
        for (const w of grid.field ? [] : grid.walls) {
          const cx = (w.x0 + w.x1) / 2 - (w.nx * TH) / 2;
          const cz = (w.z0 + w.z1) / 2 - (w.nz * TH) / 2;
          const len = Math.hypot(w.x1 - w.x0, w.z1 - w.z0);
          box(cx, cz, w.nx ? TH : len, w.nx ? len : TH, pose.y - 6, w.h + 8, 0, 'cave');
        }
        for (const r of grid.field ? [] : m.rooms) {
          rect((r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2, r.x1 - r.x0, r.z1 - r.z0, 0, pose.y + r.h + 1.5, pose.y + r.h + 1.5, { bottom: pose.y + r.h, stand: false });
        }
        if (m.hill) {
          // Outer skin: a ring of boxes with a gap at every mouth, too high to jump
          const N = 40;
          for (let i = 0; i < N; i++) {
            const a0 = (i / N) * TAU;
            const a1 = ((i + 1) / N) * TAU;
            const r0 = moundRadius(m.mound, a0) - 1;
            const r1 = moundRadius(m.mound, a1) - 1;
            const ax = m.mound.x + Math.cos(a0) * r0;
            const az = m.mound.z + Math.sin(a0) * r0;
            const bx = m.mound.x + Math.cos(a1) * r1;
            const bz = m.mound.z + Math.sin(a1) * r1;
            const mx = (ax + bx) / 2;
            const mz = (az + bz) / 2;
            const half = Math.hypot(bx - ax, bz - az) / 2;
            if (m.mouths.some((q) => Math.abs(mz - q.z) < 9 && mx + half > q.x0 - 0.5 && mx - half < q.x1 + 0.5)) continue;
            box(mx, mz, half * 2 + 0.6, 2, pose.y - 6, 6 + Math.min(9, m.mound.h), Math.atan2(-(bz - az), bx - ax), 'cave');
          }
        }
        break;
      }
    }
  }
  for (const c of caves) for (const s of solids) c.block(s.x, s.z, s.reach, s.inside);
  return { plan, pose, colliders, surfaces, caves };
}
