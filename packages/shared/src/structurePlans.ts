/**
 * Plans of the region structures: one list of modules per site (see structures.ts). Positions are site-local metres,
 * +z is the front. The client draws every module and adds loose decoration; the server only needs the solid parts.
 * Pure TS: no 'three' / DOM.
 */
import { SeededRNG } from './rng.ts';
import {
  compileStructure, moundDistance, toLocal, toWorld,
  type CaveGrid, type CompiledStructure, type CaveRoom, type HallDoor, type PropModule, type RoofKind, type StructureModule, type StructurePlan, type StructurePose,
} from './structures.ts';
import type { CaveShape, TunnelPoint } from './caveField.ts';
import { clearCaveFloors, getTerrainHeight, setCaveFloor } from './terrainMath.ts';
import { isNearRoad } from './worldRoads.ts';
import { PALACES, WORLD_BRIDGES, WORLD_SITES, type WorldSite } from './worldSites.ts';
import { terrainData } from './worldTerrainData.ts';

const TAU = Math.PI * 2;
const HALF = Math.PI / 2;

/** Site rotation; the port follows the coast, which runs along the world axes. */
export function siteRotation(s: WorldSite): number {
  return s.kind === 'east_port' ? 0 : (s.rotationY ?? 0);
}

class Plan {
  readonly modules: StructureModule[] = [];
  readonly rng: SeededRNG;
  private readonly pose: StructurePose;

  constructor(readonly site: WorldSite, seed: number) {
    this.rng = new SeededRNG(seed);
    this.pose = { x: site.x, y: 0, z: site.z, ry: siteRotation(site) };
  }

  add(...m: StructureModule[]): this {
    this.modules.push(...m);
    return this;
  }

  /** Is a local point (with some room around it) clear of the roads? */
  offRoad(x: number, z: number, r = 0): boolean {
    for (const [i, j] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]]) {
      const p = toWorld(this.pose, x + i, z + j);
      if (isNearRoad(p.x, p.z)) return false;
    }
    return true;
  }

  prop(kind: string, x: number, z: number, r: number, h: number, o: Partial<PropModule> = {}): this {
    return this.add({ k: 'prop', kind, x, z, r, h, ...o });
  }

  /** Drawn only. */
  decor(kind: string, x: number, z: number, o: Partial<PropModule> = {}): this {
    return this.add({ k: 'prop', kind, x, z, r: 1, h: 1, ghost: true, ...o });
  }

  /** Stairs that end at (x, z), climbing in direction `dir` (radians, 0 = +z). */
  stairsTo(x: number, z: number, dir: number, w: number, rise: number, run: number, y = 0, landing?: number, open = false): this {
    return this.add({ k: 'stairs', x: x - Math.sin(dir) * run, z: z - Math.cos(dir) * run, ry: dir, w, rise, run, y, landing, open });
  }

  /** City wall: a regular polygon with towers on its corners and gates in the middle of some sides. */
  cityWall(sides: number, r: number, h: number, th: number, tower: { r: number; h: number; roof: RoofKind }, gates: number[], gateW: number, look: string, walk = true): this {
    const at = (a: number): { x: number; z: number } => ({ x: Math.cos(a) * r, z: Math.sin(a) * r });
    for (let i = 0; i < sides; i++) {
      const a0 = ((i - 0.5) / sides) * TAU;
      const a1 = ((i + 0.5) / sides) * TAU;
      const p = at(a0);
      const q = at(a1);
      this.add({ k: 'tower', x: p.x, z: p.z, r: tower.r, h: tower.h, roof: tower.roof, look });
      // a gallery around the corner tower joins the walks of the two walls
      if (walk) this.add({ k: 'disc', x: p.x, z: p.z, ri: tower.r - 0.3, r: tower.r + 2, top: h, bottom: h - 0.7, look });
      if (gates.includes(i)) {
        const len = Math.hypot(q.x - p.x, q.z - p.z);
        const ux = (q.x - p.x) / len;
        const uz = (q.z - p.z) / len;
        const mx = (p.x + q.x) / 2;
        const mz = (p.z + q.z) / 2;
        const t = gateW / 2 + tower.r * 0.85;
        for (const s of [-1, 1]) this.add({ k: 'tower', x: mx + ux * t * s, z: mz + uz * t * s, r: tower.r * 0.85, h: tower.h * 0.92, roof: tower.roof, look });
        this.add({ k: 'wall', x0: p.x, z0: p.z, x1: mx - ux * t, z1: mz - uz * t, h, th, look, walk });
        this.add({ k: 'wall', x0: mx + ux * t, z0: mz + uz * t, x1: q.x, z1: q.z, h, th, look, walk });
        // local +z of the gate points outwards
        this.decor('gate', mx, mz, { ry: Math.atan2(mx, mz), r: gateW / 2, h, s: th, look });
      } else {
        this.add({ k: 'wall', x0: p.x, z0: p.z, x1: q.x, z1: q.z, h, th, look, walk });
      }
    }
    return this;
  }

  /** Rings of houses facing the centre, skipping roads and whatever `free` rejects. */
  houses(rings: Array<{ r: number; n: number }>, look: string, floors: [number, number], free: (x: number, z: number) => boolean): this {
    for (const [ri, ring] of rings.entries()) {
      for (let i = 0; i < ring.n; i++) {
        const a = ((i + (ri % 2) * 0.5) / ring.n) * TAU;
        const r = ring.r + this.rng.range(-2, 2);
        const x = Math.cos(a) * r;
        const z = Math.sin(a) * r;
        const w = this.rng.range(7.5, 10.5);
        const d = this.rng.range(7, 9);
        const f = this.rng.range(floors[0], floors[1] + 0.999) | 0;
        const seed = (this.rng.range(0, 1) * 1e6) | 0;
        if (!free(x, z) || !this.offRoad(x, z, w / 2 + 1)) continue;
        this.add({ k: 'house', x, z, w, d, floors: f, seed, ry: Math.atan2(-x, -z) + this.rng.range(-0.12, 0.12), look });
      }
    }
    return this;
  }
}

const door = (side: HallDoor['side'], w: number, h: number, at = 0): HallDoor => ({ side, w, h, at });
const near = (x: number, z: number, cx: number, cz: number, r: number): boolean => Math.hypot(x - cx, z - cz) < r;

type Build = (p: Plan) => Omit<StructurePlan, 'siteId' | 'modules'>;

// ------------------------------------------------------------------------------------------------ cities and camps

/** [7] Capital of the beastfolk kingdom: honey sandstone, golden domes, lion statues. */
const fangCity: Build = (p) => {
  const L = 'nanhvang';
  p.cityWall(16, 125, 10, 4, { r: 5.2, h: 17, roof: 'dome' }, [0, 4, 8], 11, L);
  // stairs up to the wall walk, beside the south and east gates (the gates split the walk in three)
  p.stairsTo(-16.8, 120.6, 0, 3, 10, 17).stairsTo(16.8, 120.6, 0, 3, 10, 17).stairsTo(120.6, 16.8, HALF, 3, 10, 17).stairsTo(120.6, -16.8, HALF, 3, 10, 17);
  // palace on its terrace
  p.add({ k: 'deck', x: 0, z: -12, w: 64, d: 50, top: 3, bottom: 0, look: L, rail: true });
  p.stairsTo(0, 13, Math.PI, 16, 3, 7).stairsTo(32, -12, -HALF, 10, 3, 7).stairsTo(-32, -12, HALF, 10, 3, 7);
  p.add({ k: 'hall', x: 0, z: -14, y: 3, w: 36, d: 30, h: 13, th: 1.6, doors: [door('s', 6, 8), door('e', 4, 6), door('w', 4, 6)], roof: 'dome', look: L });
  for (const [x, z] of [[-23, -32], [23, -32], [-23, 6], [23, 6]]) p.add({ k: 'tower', x, z, y: 3, r: 3.4, h: 25, roof: 'dome', look: L });
  for (const x of [-10, 10]) for (const z of [-22, -14, -6]) p.add({ k: 'column', x, z, y: 3, r: 0.9, h: 13, look: L });
  p.prop('throne', 0, -25, 2.2, 4, { y: 3, look: L });
  for (const x of [-12, 12]) p.prop('lion', x, 17, 2.4, 6, { look: L });
  p.prop('fountain', 0, 48, 6.5, 1.4, { look: L });
  // market around the fountain
  for (let i = 0; i < 10; i++) {
    const a = ((i + 0.5) / 10) * TAU;
    const x = Math.cos(a) * 17;
    const z = 48 + Math.sin(a) * 17;
    if (Math.abs(x) > 6 && p.offRoad(x, z, 2)) p.prop('stall', x, z, 1.7, 2.4, { ry: Math.atan2(-x, 48 - z), s: i });
  }
  // arena in the west quarter
  p.decor('arena', -76, 46, { r: 17, look: L });
  for (let i = 0; i < 16; i++) {
    const a0 = (i / 16) * TAU;
    const a1 = ((i + 1) / 16) * TAU;
    if (i === 14 || i === 6) continue; // gates
    p.add({ k: 'wall', x0: -76 + Math.cos(a0) * 18, z0: 46 + Math.sin(a0) * 18, x1: -76 + Math.cos(a1) * 18, z1: 46 + Math.sin(a1) * 18, h: 4.5, th: 2.4, look: L });
  }
  p.houses([{ r: 62, n: 24 }, { r: 82, n: 32 }, { r: 102, n: 40 }], L, [1, 3], (x, z) =>
    !(Math.abs(x) < 11 && z > 0) && !(Math.abs(z) < 11 && Math.abs(x) > 0) && !near(x, z, 0, 48, 27) && !near(x, z, -76, 46, 27) && !(Math.abs(x) < 44 && z < 20 && z > -44) && !(z > 92 && Math.abs(x) < 27) && !(x > 92 && Math.abs(z) < 27));
  for (let i = 0; i < 16; i++) {
    const a = ((i + 0.5) / 16) * TAU;
    p.decor('banner', Math.cos(a) * 45, 8 + Math.sin(a) * 45, { h: 9, look: L, ry: -a });
  }
  return { clear: 150, safe: 160, arrival: { x: 0, z: 150 } };
};

/** [10] Citadel of the demons: obsidian Gothic over a ring of lava. */
const ashkar: Build = (p) => {
  const L = 'ashkar';
  p.cityWall(8, 86, 14, 5, { r: 7, h: 40, roof: 'spike' }, [2], 13, L);
  p.stairsTo(-22, 77, 0, 3, 14, 24).stairsTo(22, 77, 0, 3, 14, 24);
  for (let q = 0; q < 6; q++) p.decor('lava_ring', 0, 0, { r: 108, h: 98, s: q }); // six arcs
  p.add({ k: 'deck', x: 0, z: -10, w: 62, d: 62, top: 4, bottom: 0, look: L, rail: true });
  p.stairsTo(0, 21, Math.PI, 16, 4, 9);
  p.add({ k: 'hall', x: 0, z: -12, y: 4, w: 34, d: 46, h: 20, th: 2, doors: [door('s', 7, 11)], roof: 'spike', look: L });
  for (const [x, z] of [[-24, -34], [24, -34], [-24, 12], [24, 12]]) p.add({ k: 'tower', x, z, y: 4, r: 4.2, h: 48, roof: 'spike', look: L });
  for (const x of [-9, 9]) for (const z of [-26, -17, -8, 1]) p.add({ k: 'column', x, z, y: 4, r: 1, h: 20, look: L });
  p.prop('throne', 0, -29, 2.6, 6, { y: 4, look: L });
  p.prop('altar', 0, 44, 2.2, 1.4, { look: L });
  for (const [x, z] of [[-10, 34], [10, 34], [-10, 54], [10, 54]]) p.prop('brazier', x, z, 1, 2.6, { look: L });
  for (let i = 0; i < 10; i++) {
    const a = -0.35 - (i / 9) * (Math.PI - 0.7);
    const x = Math.cos(a) * 60;
    const z = -4 + Math.sin(a) * 60;
    if (p.offRoad(x, z, 6)) p.add({ k: 'house', x, z, w: 9, d: 8, floors: 2, seed: 900 + i, ry: Math.atan2(-x, -z), look: L });
  }
  for (const x of [-46, 46]) for (const z of [6, 26]) p.add({ k: 'house', x, z, w: 9, d: 9, floors: 2, seed: 950 + x + z, ry: x < 0 ? HALF : -HALF, look: L });
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * TAU;
    if (Math.abs(a - HALF) < 0.25) continue;
    p.decor('spike', Math.cos(a) * 116, Math.sin(a) * 116, { ground: true, h: 5 + (i % 4) * 2.4, ry: a, s: i });
  }
  return { clear: 126, safe: 120, arrival: { x: 0, z: 130 } };
};

/** [1] Palace of the Valdorian emperors: white stone and blue slate, a throne hall on a terrace behind a curtain wall. */
const valdorPalace: Build = (p) => {
  const L = 'valdoria';
  const H = 8;
  const TH = 2.6;
  const T = 4; // terrace
  const outline = PALACES.find((s) => s.id === p.site.id)!.outline;
  outline.forEach(([x, z], i) => {
    const gate = i < 2;
    const r = gate ? 2.7 : 2.9;
    p.add({ k: 'tower', x, z, r, h: gate ? 17 : 14, roof: 'cone', look: L });
    // a gallery around the tower joins the walks of the two walls
    p.add({ k: 'disc', x, z, ri: r - 0.3, r: r + 2, top: H, bottom: H - 0.7, look: L });
    const [x1, z1] = outline[(i + 1) % outline.length];
    if (i > 0) p.add({ k: 'wall', x0: x, z0: z, x1, z1, h: H, th: TH, look: L, walk: true });
  });
  p.decor('gate', 0, 28, { r: 3.8, h: H, s: TH, look: L });
  // up to the wall walk, behind the terrace
  for (const s of [-1, 1]) p.stairsTo(s * 22, -29.1, s * HALF, 3, H, 14, 0, 3, true);

  // forecourt
  p.decor('palace_court', 0, 0, { look: L });
  for (const s of [-1, 1]) {
    p.prop('knight', s * 10, 14.5, 1.7, 5, { look: L });
    p.decor('banner', s * 5.2, 22, { h: 8, look: L, ry: s < 0 ? Math.PI : 0 });
    for (const [x, z] of [[8.6, 20], [14, 10.5], [18.5, 8.5], [24.4, -2], [26, -11], [27.5, -20]]) p.prop('topiary', s * x, z, 0.55, 4.4, { s: x });
  }

  // terrace, throne hall, two wings and the tall towers behind them
  p.add({ k: 'deck', x: 0, z: -10, w: 42, d: 30, top: T, bottom: 0, look: L, rail: true });
  p.stairsTo(0, 5, Math.PI, 12, T, 9);
  p.add({ k: 'hall', x: 0, z: -13, y: T, w: 18, d: 20, h: 14, th: 1.4, doors: [door('s', 5, 7.5)], roof: 'palace', look: L });
  for (const s of [-1, 1]) {
    p.add({ k: 'hall', x: s * 15.5, z: -11, y: T, w: 10, d: 14, h: 8, th: 0.9, doors: [door('s', 3, 4.4)], roof: 'gable', look: L });
    p.add({ k: 'tower', x: s * 15.5, z: -21.4, y: T, r: 2.9, h: s < 0 ? 34 : 27, roof: 'cone', look: L });
    p.add({ k: 'tower', x: s * 19.4, z: 3.4, y: T, r: 1.5, h: 7.5, roof: 'cone', look: L });
    for (const z of [-7.5, -12.5, -17.5]) p.add({ k: 'column', x: s * 5, z, y: T, r: 0.6, h: 14, look: L });
    p.prop('brazier', s * 3.4, -17.5, 0.6, 1.8, { y: T, look: L });
  }
  p.prop('throne', 0, -20.2, 1.9, 5, { y: T, look: L });
  for (const s of [-1, 1]) {
    p.decor('drape', s * 3, -21.5, { y: T + 4.6, r: 0.9, h: 6.5, look: L });
    p.decor('drape', s * 7.5, -13, { y: T + 4.6, r: 1.1, h: 6.5, ry: -s * HALF, look: L });
    p.prop('brazier', s * 7, -5.6, 0.6, 1.8, { y: T, look: L });
  }
  // west wing: chapel; east wing: armoury
  p.prop('altar', -15.5, -15.6, 1.5, 1.3, { y: T, look: L });
  p.prop('rack', 12.6, -14.8, 0.9, 1.8, { y: T, look: L }).prop('rack', 18.4, -14.8, 0.9, 1.8, { y: T, look: L }).prop('chest', 15.5, -16, 0.8, 1, { y: T, look: L });
  return { clear: 47, safe: 0, arrival: { x: 0, z: 40 } };
};

/** [1] Cathedral of Lumen, seat of the Pope: a domed nave with two domed wings behind a garden with pools. */
const lumenCathedral: Build = (p) => {
  const L = 'lumen';
  const T = 2.4; // terrace
  const H = 16; // nave
  const outline = PALACES.find((s) => s.id === p.site.id)!.outline;
  outline.forEach(([x, z], i) => {
    if (i < 2) p.add({ k: 'tower', x, z, r: 1.3, h: 8, roof: 'dome', look: L });
    else p.add({ k: 'column', x, z, r: 0.7, h: 3.4, look: L });
    const [x1, z1] = outline[(i + 1) % outline.length];
    if (i > 0) p.add({ k: 'wall', x0: x, z0: z, x1, z1, h: 2.2, th: 0.8, look: L });
  });
  p.decor('sun_arch', 0, 28, { r: 5, h: 6.6, look: L });

  // garden
  p.decor('lumen_court', 0, 0, { look: L });
  for (const s of [-1, 1]) {
    p.add({ k: 'block', x: s * 13, z: 20, w: 10, d: 9, h: 0.9, roof: 'none', look: 'none' });
    p.decor('long_pool', s * 13, 20, { r: 5, h: 4.5, look: L });
    p.prop('angel', s * 9.4, 11, 1.4, 5.4, { s: 1, look: L });
    for (const z of [25.6, 14.2]) for (const x of [7, 13, 19]) p.prop('topiary', s * x, z, 0.5, 3.4, { s: x });
    for (const z of [22, 14, 6, -4, -13]) p.prop('topiary', s * 27.4, z, 0.5, 4.4, { s: z });
  }

  // terrace, portico, nave
  p.add({ k: 'deck', x: 0, z: -10.5, w: 46, d: 35, top: T, bottom: 0, look: L, rail: true });
  p.stairsTo(0, 7, Math.PI, 14, T, 6);
  p.add({ k: 'hall', x: 0, z: -12, y: T, w: 20, d: 30, h: H, th: 1.4, doors: [door('s', 5, 7.4), door('e', 4, 5.6), door('w', 4, 5.6)], roof: 'none', look: L });
  p.decor('basilica', 0, -12, { y: T + H, r: 10, h: 15, look: L });
  for (const x of [-8, -4.2, 4.2, 8]) p.add({ k: 'column', x, z: 5.4, y: T, r: 0.55, h: 9, look: L });
  p.decor('portico', 0, 4.4, { y: T + 9, r: 9.4, h: 3.2, look: L });
  for (const s of [-1, 1]) {
    p.add({ k: 'tower', x: s * 14.4, z: 0, y: T, r: 2.7, h: 29, roof: 'dome', look: L });
    p.add({ k: 'tower', x: s * 13.6, z: -24, y: T, r: 2.2, h: 21, roof: 'dome', look: L });
    // wing: its inner door meets the side door of the nave
    p.add({ k: 'hall', x: s * 16, z: -12, y: T, w: 12, d: 12, h: 9, th: 0.9, doors: [door(s > 0 ? 'w' : 'e', 4, 5.6)], roof: 'dome', look: L });
    for (const z of [-3, -8, -16, -20.5]) p.add({ k: 'column', x: s * 6.8, z, y: T, r: 0.55, h: H, look: L });
    for (const z of [-3.5, -5.7, -7.9, -15.2]) {
      p.add({ k: 'block', x: s * 3.7, z, y: T, w: 3.4, d: 0.8, h: 1, roof: 'none', look: 'none' });
      p.decor('pew', s * 3.7, z, { y: T, r: 1.7, look: L });
    }
    p.prop('brazier', s * 3, -18.6, 0.5, 1.7, { y: T, look: L });
  }
  // the five gods behind the altar: fire, water, earth, lightning, wind
  p.prop('altar', 0, -19.6, 1.5, 1.3, { y: T, look: L });
  for (const [i, x] of [-7, -3.6, 0, 3.6, 7].entries()) p.prop('god', x, -24, 1.1, i === 2 ? 8 : 6.8, { y: T, s: i, look: L });
  // west wing: archive; east wing: font
  for (const z of [-15.6, -13.4, -10.6, -8.4]) p.prop('bookcase', -20.4, z, 0.8, 3.6, { y: T, ry: HALF, look: L });
  p.prop('stele', -15.4, -16, 0.9, 2.6, { y: T, look: L });
  p.prop('pool', 16.6, -12, 2.3, 0.6, { y: T, look: L });
  p.prop('angel', 19.9, -12, 0.8, 3.6, { y: T, ry: -HALF, s: 1, look: L });
  return { clear: 47, safe: 0, arrival: { x: 0, z: 36 } };
};

/** [11] Orc war camp: palisade, hide tents, the chief's great hall. */
const orcCamp: Build = (p) => {
  const L = 'orc';
  const N = 28;
  const R = 90;
  for (let i = 0; i < N; i++) {
    const a0 = (i / N) * TAU;
    const a1 = ((i + 1) / N) * TAU;
    const mx = Math.cos((a0 + a1) / 2) * R;
    const mz = Math.sin((a0 + a1) / 2) * R;
    if (!p.offRoad(mx, mz, 8)) {
      p.decor('gate', mx, mz, { ry: Math.atan2(mx, mz), r: 6, h: 8, look: L });
      for (const s of [-1, 1]) p.add({ k: 'column', x: mx + Math.cos(Math.atan2(mx, mz)) * 8 * s, z: mz - Math.sin(Math.atan2(mx, mz)) * 8 * s, r: 1.3, h: 11, look: 'watchpost' });
      continue;
    }
    p.add({ k: 'wall', x0: Math.cos(a0) * R, z0: Math.sin(a0) * R, x1: Math.cos(a1) * R, z1: Math.sin(a1) * R, h: 7, th: 1.2, look: L });
  }
  p.add({ k: 'hall', x: -38, z: -18, w: 16, d: 34, h: 7, th: 1, doors: [door('s', 5, 5.4), door('n', 4, 5)], roof: 'gable', look: L, ry: HALF * 0.8 });
  p.prop('bonfire', 0, 0, 3.6, 2.2);
  for (const [x, z] of [[-14, 14], [14, 14], [-14, -14], [14, -14]]) p.prop('totem', x, z, 1.1, 12, { ry: Math.atan2(-x, -z) });
  for (let i = 0; i < 22; i++) {
    const outer = i >= 9;
    const a = outer ? ((i - 9) / 13) * TAU + 0.2 : (i / 9) * TAU;
    const r = outer ? 68 : 40;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (!p.offRoad(x, z, 6) || near(x, z, -38, -18, 27) || near(x, z, 40, -30, 20) || (Math.abs(x) < 9 && z > 0)) continue;
    p.prop('tent', x, z, 4.4, 6, { ry: Math.atan2(-x, -z), s: i, look: L });
  }
  // fighting pit
  p.decor('pit', 40, -30, { r: 12 });
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * TAU;
    if (i === 8 || i === 9) continue;
    p.add({ k: 'column', x: 40 + Math.cos(a) * 13, z: -30 + Math.sin(a) * 13, r: 0.45, h: 3.2, look: 'stake' });
  }
  p.prop('forge', 24, 34, 2.2, 3, { ry: Math.PI }).prop('drum', -9, 24, 1.4, 2).prop('drum', 9, 24, 1.4, 2);
  for (const [x, z] of [[20, -4], [-20, 6], [48, 16]]) if (p.offRoad(x, z, 2)) p.prop('rack', x, z, 1.1, 1.8, { ry: x });
  for (let i = 0; i < 5; i++) {
    const a = 0.5 + i * 1.25;
    const x = Math.cos(a) * 80;
    const z = Math.sin(a) * 80;
    if (p.offRoad(x, z, 5)) p.prop('watchtower', x, z, 2.2, 13, { ry: a, look: L });
  }
  return { clear: 108, safe: 110, arrival: { x: 0, z: 112 } };
};

/** [15] East port: quay, warehouses, lighthouse, ships at the pier. World axes; the sea is east (+x). */
const eastPort: Build = (p) => {
  const L = 'port';
  p.add({ k: 'deck', x: 34, z: 0, w: 28, d: 190, top: 0.02, bottom: -7, look: L });
  p.add({ k: 'wall', x0: 47.6, z0: 95, x1: 47.6, z1: 4, y: -7, h: 7, th: 0.8, look: 'none' }, { k: 'wall', x0: 47.6, z0: -4, x1: 47.6, z1: -95, y: -7, h: 7, th: 0.8, look: 'none' });
  p.add({ k: 'hall', x: 0, z: -34, w: 20, d: 14, h: 9, th: 0.8, doors: [door('s', 3, 4.2), door('e', 2.4, 3.4)], roof: 'hip', look: L });
  p.add({ k: 'tower', x: 0, z: -43, r: 2.8, h: 21, roof: 'hip', sides: 4, look: 'port_clock' });
  for (const z of [30, 54, 78]) p.add({ k: 'hall', x: 2, z, w: 26, d: 16, h: 7, th: 0.7, doors: [door('e', 5, 5), door('w', 4, 4.6)], roof: 'gable', look: 'warehouse' });
  p.add({ k: 'tower', x: 34, z: -112, y: -1, r: 5, h: 34, roof: 'none', look: 'lighthouse' });
  p.add({ k: 'disc', x: 34, z: -112, r: 10, top: 0.4, bottom: -6, look: L });
  p.add({ k: 'deck', x: 34, z: -99, w: 5, d: 10, top: 0.21, bottom: -6, look: L });
  for (const z of [-60, -22, 22, 60]) p.prop('crane', 42, z, 1.5, 9, { ry: 0 });
  for (let i = 0; i < 12; i++) {
    const x = -36 + (i % 4) * 7;
    const z = -9 + ((i / 4) | 0) * 9;
    if (p.offRoad(x, z, 2)) p.prop('stall', x, z, 1.7, 2.4, { ry: ((i / 4) | 0) === 1 ? Math.PI : 0, s: i });
  }
  p.prop('fountain', -46, 0, 3.6, 1.2, { look: L });
  for (let row = 0; row < 5; row++) {
    for (let i = 0; i < 15; i++) {
      const x = -58 - row * 16 + p.rng.range(-1, 1);
      const z = -98 + i * 14 + p.rng.range(-1, 1);
      const w = p.rng.range(8, 10.5);
      const seed = (p.rng.range(0, 1) * 1e6) | 0;
      const floors = p.rng.range(1.4, 3.99) | 0;
      if (!p.offRoad(x, z, 6.5) || Math.hypot(x, z) > 128 || Math.abs(z) < 5) continue;
      p.add({ k: 'house', x, z, w, d: 8.5, floors, seed, ry: row % 2 ? -HALF : HALF, look: L });
    }
  }
  for (const [x, z] of [[24, -14], [26, 12], [28, 40], [24, -48], [30, 74], [28, -76]]) p.prop('cargo', x, z, 2, 2.4, { s: x + z });
  // ships and boats float at sea level; the pier runs along z = 0 from x = 40 to 180
  p.decor('ship', 92, -13, { ry: HALF, s: 1 }).decor('ship', 128, 14, { ry: -HALF, s: 0.85 }).decor('ship', 172, -15, { ry: HALF, s: 1.15 });
  for (const [x, z, a] of [[60, 24, 0.4], [66, 44, 2], [60, -36, 1], [70, -58, 2.6], [82, 62, 0.2]]) p.decor('boat', x, z, { ry: a });
  return { clear: 140, safe: 145, arrival: { x: -60, z: 5 } };
};

/** [17] Camp of the yeti under the ice colossus of Ymir. */
const iceSpires: Build = (p) => {
  const L = 'ice';
  p.prop('ymir', 0, -34, 8, 38, { look: L });
  p.add({ k: 'hall', x: 34, z: -6, w: 18, d: 24, h: 8, th: 1.6, doors: [door('w', 4, 5)], roof: 'dome', look: L, ry: 0.15 });
  p.prop('bonfire', 0, 10, 2.8, 2);
  for (let i = 0; i < 9; i++) {
    const a = 0.15 + (i / 9) * TAU;
    const x = Math.cos(a) * (28 + (i % 2) * 14);
    const z = 8 + Math.sin(a) * (28 + (i % 2) * 14);
    if (!p.offRoad(x, z, 6) || near(x, z, 34, -6, 20) || near(x, z, 0, -34, 16) || Math.hypot(x, z) > 56) continue;
    p.prop('yurt', x, z, 4.6, 5.4, { ry: Math.atan2(-x, 10 - z), s: i });
  }
  // ring of ice, open where the road comes in and to the south
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * TAU;
    const r = 62 + (i % 3) * 3;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (!p.offRoad(x, z, 7) || (Math.abs(x) < 9 && z > 0)) continue;
    const big = i % 5 === 0;
    p.add({ k: 'rock', x, z, r: big ? 5.4 : 3.2 + (i % 4) * 0.5, h: big ? 26 + (i % 3) * 7 : 8 + ((i * 7) % 5) * 2.4, seed: i, look: 'ice_crystal', ground: true });
  }
  p.decor('ribs', 0, 60, { h: 11 }).decor('ribs', -55, 9, { h: 9, ry: HALF });
  for (const [x, z] of [[-12, 24], [12, 24], [-18, -14], [16, 26]]) p.prop('brazier', x, z, 0.8, 1.8, { look: L });
  p.prop('rack', -8, -8, 1.1, 1.8, { ry: 0.6 });
  return { clear: 74, safe: 85, arrival: { x: 0, z: 84 } };
};

/** [20] Village in the giant trees: a spiral ramp and hanging bridges link the decks. */
const treehouse: Build = (p) => {
  const L = 'lucbao';
  const y1 = 14;
  p.add({ k: 'tree', x: 0, z: 0, r: 6.2, h: 70, seed: 1, look: L });
  p.add({ k: 'helix', x: 0, z: 0, ri: 6, ro: 9.8, y0: 0, y1: 28, a0: HALF, turns: 2, look: L });
  p.add({ k: 'disc', x: 0, z: 0, ri: 9.7, r: 15.5, top: y1, bottom: y1 - 0.6, look: L, rail: true });
  p.add({ k: 'disc', x: 0, z: 0, ri: 9.7, r: 14.5, top: 28, bottom: 27.4, look: L, rail: true });
  for (const a of [0.4, 2.2, 3.9]) p.prop('hut', Math.cos(a) * 13, Math.sin(a) * 13, 1.5, 4, { y: 28, look: L, ry: -a + HALF, s: 0.62 });
  for (let i = 0; i < 4; i++) {
    const a = 0.35 + (i / 4) * TAU;
    const cx = Math.cos(a);
    const cz = Math.sin(a);
    const x = cx * 38;
    const z = cz * 38;
    p.add({ k: 'tree', x, z, r: 2.6, h: 40, seed: 2 + i, look: L, ground: true });
    p.add({ k: 'disc', x, z, r: 7.6, top: y1, bottom: y1 - 0.6, look: L, rail: true });
    p.prop('hut', x, z, 4.4, 4.2, { y: y1, look: L, ry: Math.atan2(-cx, -cz), s: 1.5 });
    p.add({ k: 'span', x0: cx * 15.2, z0: cz * 15.2, y0: y1, x1: cx * 30.8, z1: cz * 30.8, y1, w: 2.2, sag: 1.1, look: L });
  }
  p.prop('bonfire', 14, 24, 1.8, 1.4);
  for (const [x, z] of [[9, 20], [19, 30], [-20, 10], [22, -14]]) if (p.offRoad(x, z, 2)) p.prop('totem', x, z, 0.9, 7, { ry: x, look: L });
  for (const [x, z, s] of [[-16, 20, 1], [26, 4, 3], [-4, -24, 6]]) if (p.offRoad(x, z, 2.4)) p.prop('stall', x, z, 1.7, 2.4, { ry: Math.atan2(-x, -z), s });
  return { clear: 52, safe: 62, arrival: { x: 0, z: 56 } };
};

// ------------------------------------------------------------------------------------------------ wonders

/** [2] The World Tree: three rings of elven houses on a spiral ramp around the trunk. */
const worldTree: Build = (p) => {
  const L = 'sylvaris';
  p.add({ k: 'tree', x: 0, z: 0, r: 13.4, h: 130, seed: 7, look: 'world' });
  p.add({ k: 'helix', x: 0, z: 0, ri: 13, ro: 18.2, y0: 0, y1: 57, a0: HALF, turns: 3, look: L });
  for (const [i, y] of [19, 38, 57].entries()) {
    p.add({ k: 'disc', x: 0, z: 0, ri: 18.1, r: 27 - i, top: y, bottom: y - 0.8, look: L, rail: true });
    for (let j = 0; j < 5; j++) {
      const a = HALF + 0.75 + j * 1.18 + i * 0.3;
      p.prop('hut', Math.cos(a) * 23.6, Math.sin(a) * 23.6, 2.3, 6, { y, look: L, ry: Math.atan2(-Math.cos(a), -Math.sin(a)), s: 1 });
    }
  }
  p.prop('moonwell', 17, 40, 4.2, 1.2, { ground: true });
  p.decor('root_arch', 0, 26, { h: 9 });
  for (const x of [-7, 7]) for (const z of [30, 38, 46]) p.prop('lantern', x, z, 0.4, 4.2, { ground: true, look: L });
  return { clear: 40, safe: 60, arrival: { x: 0, z: 56 } };
};

/** [5] Throne of the giants among pillars that draw lightning. */
const thunderPillars: Build = (p) => {
  p.prop('colossus', 0, 0, 10, 52, { ground: true });
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * TAU + 0.2;
    const r = 78 + (i % 2) * 22;
    p.add({ k: 'column', x: Math.cos(a) * r, z: Math.sin(a) * r, r: 6, h: 56 + (i % 3) * 14, look: 'storm', ground: true });
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + 0.5;
    p.add({ k: 'rock', x: Math.cos(a) * 34, z: Math.sin(a) * 34, r: 4 + (i % 3), h: 9 + (i % 2) * 5, seed: i, look: 'storm', ground: true });
  }
  return { clear: 24, safe: 0, arrival: { x: 0, z: 0 } };
};

/** [6] Coral city of the merfolk, on the sea floor 12 m down; its spires break the surface. */
const coralTowers: Build = (p) => {
  p.prop('coral_palace', 0, 0, 15, 46);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * TAU;
    p.prop('coral_spire', Math.cos(a) * 44, Math.sin(a) * 44, 5, 22 + ((i * 5) % 4) * 5, { s: i, ground: true });
  }
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * TAU + 0.15;
    const r = 66 + (i % 3) * 7;
    p.prop('coral_dome', Math.cos(a) * r, Math.sin(a) * r, 5.4, 7, { s: i, ground: true });
  }
  for (let i = 0; i < 28; i++) {
    const a = i * 2.4;
    const r = 24 + ((i * 13) % 74);
    p.decor('coral_fan', Math.cos(a) * r, Math.sin(a) * r, { s: i, ground: true, h: 4 + (i % 4) * 1.6, ry: a });
  }
  return { clear: 90, safe: 0, arrival: { x: 0, z: 0 } };
};

/**
 * [6] The Sea Palace under its dome of air (radius 80, see undersea.ts): a gate of coral, a square with a fountain, two
 * round terraces, the council hall of the seven elders under a crown of shells, four towers and a ring of shell houses.
 * The front (+z) faces east, where the current arrives.
 */
const seaPalace: Build = (p) => {
  const L = 'lamngoc';
  const HOUSES = 13;
  p.add({ k: 'disc', x: 0, z: 0, r: 72, top: 0.35, bottom: -1.5, look: L });
  p.decor('sea_mosaic', 0, 0, { y: 0.35, look: L }).decor('sea_garden', 0, 0, { look: L });
  p.decor('sea_gate', 0, 68, { r: 5, h: 12, look: L });
  for (const x of [-8, 8]) p.add({ k: 'column', x, z: 68, r: 1.6, h: 9, look: 'none', ghost: false });
  // lamps on the seabed show the way from the end of the current
  for (const z of [88, 99, 110, 121]) for (const x of [-6, 6]) p.decor('clam_lamp', x, z, { h: 3.4, look: L, ground: true, ry: x > 0 ? -HALF : HALF });
  // terraces, one on the other
  p.add({ k: 'disc', x: 0, z: -10, r: 36, top: 4, bottom: 0, look: L, rail: true }, { k: 'disc', x: 0, z: -12, r: 25, top: 7.5, bottom: 4, look: L, rail: true });
  p.stairsTo(0, 25.4, Math.PI, 14, 3.65, 10, 0.35, 1.8).stairsTo(0, 12.6, Math.PI, 11, 3.5, 8, 4, 1.4);
  p.stairsTo(35.4, -10, -HALF, 8, 3.65, 10, 0.35, 1.8).stairsTo(-35.4, -10, HALF, 8, 3.65, 10, 0.35, 1.8);
  // the council hall
  p.add({ k: 'hall', x: 0, z: -13, y: 7.5, w: 30, d: 30, h: 13, th: 1.4, doors: [door('s', 6, 9), door('e', 3.6, 6), door('w', 3.6, 6)], roof: 'none', look: L });
  p.decor('sea_crown', 0, -13, { y: 21, r: 14, h: 32, look: L });
  p.decor('sea_ribs', 0, -13, { y: 7.5, r: 13.6, h: 13, look: L });
  p.prop('sea_throne', 0, -24, 2.4, 6, { y: 7.5, look: L });
  // seven seats for seven elders, in a horseshoe before the throne
  for (let i = 0; i < 7; i++) {
    const a = HALF + ((i - 3) / 3) * 1.75;
    p.prop('sea_seat', Math.cos(a) * 8.4, -14.5 - Math.sin(a) * 6.5 + 4, 1, 3, { y: 7.5, look: L, s: i, ry: Math.atan2(-Math.cos(a), Math.sin(a)) });
  }
  for (const x of [-12, 12]) for (const z of [-22, -13, -4]) p.prop('clam_lamp', x, z, 0.5, 3.4, { y: 7.5, look: L, ry: x > 0 ? -HALF : HALF });
  // towers on the lower terrace
  for (const [i, [x, z]] of [[-24, 11], [24, 11], [-26, -29], [26, -29]].entries()) p.add({ k: 'tower', x, z, y: 4, r: 3.4, h: i < 2 ? 24 : 31, roof: 'dome', look: L });
  // square
  p.prop('sea_fountain', 0, 44, 6, 6, { look: L, y: 0.35 });
  for (const x of [-7.5, 7.5]) for (const z of [60, 53, 33]) p.prop('clam_lamp', x, z, 0.6, 4.4, { y: 0.35, look: L, ry: x > 0 ? -HALF : HALF });
  for (let i = 0; i < 6; i++) {
    const a = HALF + (i - 2.5) * 0.42;
    if (Math.abs(i - 2.5) > 1) p.prop('stall', Math.cos(a) * 19, 41 + Math.sin(a) * 13, 1.7, 2.4, { y: 0.35, ry: Math.atan2(-Math.cos(a), -Math.sin(a)), s: i });
  }
  // houses along the foot of the dome; the way in stays open
  for (let i = 0; i < HOUSES; i++) {
    const a = HALF + 0.52 + (i / (HOUSES - 1)) * (TAU - 1.04);
    const r = i % 2 ? 63 : 57;
    p.prop('sea_house', Math.cos(a) * r, Math.sin(a) * r, 4.6, 9 + (i % 3) * 1.6, { y: 0.35, look: L, s: i, ry: Math.atan2(-Math.cos(a), -Math.sin(a)) });
  }
  for (let i = 0; i < 12; i++) {
    const a = HALF + 0.75 + (i / 11) * (TAU - 1.5);
    p.decor('sea_banner', Math.cos(a) * 45, Math.sin(a) * 45, { y: 0.35, h: 7, look: L, s: i, ry: Math.atan2(-Math.cos(a), -Math.sin(a)) });
    if (i < 11) p.prop('sea_tree', Math.cos(a + 0.27) * 50.5, Math.sin(a + 0.27) * 50.5, 0.6, 5.4 + (i % 3) * 1.3, { y: 0.35, look: L, s: i });
    p.prop('anemones', Math.cos(a + 0.12) * 47.5, Math.sin(a + 0.12) * 47.5, 1.8, 1.2, { y: 0.35, s: i });
  }
  return { clear: 92, safe: 96, arrival: { x: 0, z: 62 } };
};

/** [6b] Rocks of the sirens: sea stacks, a natural arch, a harpist statue and the wrecks she caused. */
const sirenRocks: Build = (p) => {
  for (const [i, [x, z, r, h]] of [[0, 0, 11, 24], [-34, 16, 7, 38], [30, -14, 8, 46], [12, 40, 6, 30], [-22, -30, 6, 27], [48, 26, 5, 22], [-54, -12, 5, 25], [20, -48, 5, 20]].entries()) {
    p.add({ k: 'rock', x, z, r, h, seed: 20 + i, look: 'sea_stack', ground: true });
  }
  p.prop('siren', 0, 0, 2, 12, { y: 21, ground: true });
  p.decor('sea_arch', -8, 66, { r: 15, h: 26, ground: true });
  p.decor('wreck', 34, 62, { ry: 0.7, s: 1, ground: true }).decor('wreck', -52, 44, { ry: 2.2, s: 0.8, ground: true });
  return { clear: 40, safe: 0, arrival: { x: 0, z: 0 } };
};

/** [8] Stepped temple of the lizardfolk: climb it from the south or the north. */
const lizardTemple: Build = (p) => {
  const L = 'vayxanh';
  const half = [27, 21, 15, 9];
  for (const [i, h] of half.entries()) {
    const top = (i + 1) * 3.6;
    p.add({ k: 'deck', x: 0, z: 0, w: h * 2, d: h * 2, top, bottom: 0, look: L });
    const run = i === 0 ? 7.5 : 5.8;
    p.stairsTo(0, h, Math.PI, 8 - i * 0.8, 3.6, run, top - 3.6).stairsTo(0, -h, 0, 8 - i * 0.8, 3.6, run, top - 3.6);
  }
  p.add({ k: 'hall', x: 0, z: 0, y: 14.4, w: 12, d: 12, h: 6.4, th: 1.2, doors: [door('s', 3.4, 4.4), door('n', 3.4, 4.4)], roof: 'crenel', look: L });
  for (const z of [38, -38]) for (const x of [-7.5, 7.5]) p.prop('serpent', x, z, 1.8, 7, { ry: z > 0 ? 0 : Math.PI });
  for (const [x, z] of [[-24, -24], [24, -24], [-24, 24], [24, 24]]) p.prop('brazier', x, z, 0.9, 2.2, { y: 3.6, look: L });
  for (const x of [-38, 38]) p.decor('pool', x, 0, { r: 7 });
  for (const [x, z] of [[-40, 26], [41, 22], [36, -34], [-34, 40]]) if (p.offRoad(x, z, 4)) p.prop('stele', x, z, 1.4, 5, { ry: x, look: L });
  return { clear: 56, safe: 0, arrival: { x: 0, z: 58 } };
};

/** [9] Nests of the harpies on wind-carved needles, tied together with ropes and feathers. */
const harpyNests: Build = (p) => {
  const at: Array<[number, number, number, number]> = [[46, -30, 9, 52], [-52, -38, 8, 60], [72, 34, 8, 44], [-78, 22, 9, 66], [18, -82, 8, 48], [-24, 78, 8, 58], [44, 86, 7, 40]];
  for (const [i, [x, z, r, h]] of at.entries()) {
    p.add({ k: 'rock', x, z, r, h, seed: 40 + i, look: 'needle', ground: true });
    p.decor('nest', x, z, { r: r * 0.95, h, ground: true, s: i });
  }
  for (const [x, z] of [[-6, 22], [12, 30], [-2, 48]]) if (p.offRoad(x, z, 1.5)) p.prop('windpole', x, z, 0.6, 11, { ground: true });
  return { clear: 20, safe: 0, arrival: { x: 0, z: 0 } };
};

/** [18] White tower over the Silver Mirror lake. */
const lakeShrine: Build = (p) => {
  const L = 'guongbac';
  p.add({ k: 'disc', x: 0, z: 0, r: 14, top: 2.4, bottom: -5, look: L, rail: true });
  for (let i = 0; i < 4; i++) p.stairsTo(Math.sin(i * HALF) * 13.4, Math.cos(i * HALF) * 13.4, i * HALF + Math.PI, 5, 4.4, 8.6, -2, 1.6);
  p.add({ k: 'tower', x: 0, z: 0, y: 2.4, r: 4.6, h: 30, sides: 16, roof: 'cone', look: L });
  for (let i = 0; i < 12; i++) {
    const a = ((i + 0.5) / 12) * TAU;
    p.add({ k: 'column', x: Math.cos(a) * 10.4, z: Math.sin(a) * 10.4, y: 2.4, r: 0.5, h: 6.4, look: L });
  }
  p.decor('moonring', 0, 0, { y: 2.4, h: 30 });
  return { clear: 24, safe: 0, arrival: { x: 0, z: 26 } };
};

/** [21] The broken sword of a fallen giant, now a war memorial. */
const brokenSword: Build = (p) => {
  p.add({ k: 'disc', x: 0, z: 0, r: 15, top: 0.5, bottom: -2, look: 'kiemgay' });
  p.add({ k: 'block', x: 0, z: 0, w: 7, d: 3.4, h: 36, roof: 'none', look: 'none', ry: 0.25 });
  p.decor('greatblade', 0, 0, { h: 38, ry: 0.25 });
  // the hilt half lies to the east
  p.add({ k: 'block', x: 33, z: 17, w: 31, d: 5, h: 4, roof: 'none', look: 'none', ry: -0.5 });
  p.decor('greathilt', 33, 17, { ry: -0.5 });
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * TAU + 0.15;
    const x = Math.cos(a) * 8.6;
    const z = Math.sin(a) * 8.6;
    p.add({ k: 'rock', x, z, r: 1.3 + (i % 3) * 0.5, h: 1.6 + (i % 3) * 0.7, seed: 60 + i, look: 'granite' });
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + 0.5;
    const x = Math.cos(a) * 24;
    const z = Math.sin(a) * 24;
    if (p.offRoad(x, z, 2) && !near(x, z, 33, 17, 18)) p.prop('knight', x, z, 1.5, 6.4, { ry: Math.atan2(-x, -z) });
  }
  for (let i = 0; i < 34; i++) {
    const a = i * 2.399;
    const r = 30 + ((i * 7) % 18);
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (p.offRoad(x, z, 1) && !near(x, z, 33, 17, 20)) p.decor('gravesword', x, z, { ry: a, s: i });
  }
  return { clear: 56, safe: 0, arrival: { x: 0, z: 40 } };
};

/** [14] Shrine of the Oni: torii path, five-storey pagoda, bell and cherry trees. */
const oniShrine: Build = (p) => {
  const L = 'oni';
  p.add({ k: 'deck', x: 0, z: -12, w: 28, d: 26, top: 2.4, bottom: 0, look: L, rail: true });
  p.stairsTo(0, 1, Math.PI, 8, 2.4, 6);
  p.add({ k: 'hall', x: 0, z: -14, y: 2.4, w: 14, d: 14, h: 5, th: 0.7, doors: [door('s', 3.6, 3.6)], roof: 'pagoda', look: L });
  p.prop('altar', 0, -18.6, 1.5, 1.4, { y: 2.4, look: L });
  for (const [i, z] of [38, 31, 24, 17].entries()) {
    for (const x of [-4.4, 4.4]) p.add({ k: 'column', x, z, r: 0.42, h: 7.4 - i * 0.3, look: 'none' });
    p.decor('torii', 0, z, { r: 4.4, h: 7.4 - i * 0.3 });
  }
  for (const z of [34.5, 27.5, 20.5, 13.5]) for (const x of [-6.4, 6.4]) p.prop('lantern', x, z, 0.5, 2.4, { look: L });
  p.decor('bellhouse', 20, 6, { ry: -0.4 });
  for (const [x, z] of [[18, 4.4], [22, 4.4], [18, 7.6], [22, 7.6]]) p.add({ k: 'column', x, z, r: 0.35, h: 4, look: 'none' });
  for (const [i, [x, z]] of [[-19, 14], [-23, -3], [23, -14], [-16, 28], [17, 24]].entries()) p.add({ k: 'tree', x, z, r: 0.7, h: 6.5 + (i % 2), seed: 70 + i, look: 'sakura' });
  p.decor('pool', -15, 6, { r: 4.6, look: L });
  return { clear: 44, safe: 46, arrival: { x: 0, z: 41 } };
};

/** [13] Hut of the troll who keeps the stone bridges. */
const trollBridge: Build = (p) => {
  p.add({ k: 'hall', x: -15, z: -4, w: 12, d: 10, h: 6, th: 1, doors: [door('e', 3.6, 4.6)], roof: 'gable', look: 'troll' });
  p.prop('cauldron', -3, -12, 1.4, 1.8).prop('tollsign', -8.6, 1, 0.4, 4, { ry: Math.PI + 0.3 }).prop('bones', -14, 6, 1.4, 1);
  for (const [i, [x, z]] of [[10, 9], [-26, 8], [13, -16], [-22, -17], [-9, 24]].entries()) if (p.offRoad(x, z, 1.6)) p.add({ k: 'rock', x, z, r: 1.7, h: 4.6 + (i % 3), seed: 80 + i, look: 'menhir', ground: true });
  return { clear: 30, safe: 0, arrival: { x: 2, z: -20 } };
};

// ------------------------------------------------------------------------------------------------ caves and halls

const room = (id: string, x0: number, x1: number, z0: number, z1: number, h: number): CaveRoom => ({ id, x0, x1, z0, z1, h });
/** Natural oval chamber: middle, radii, floor height, ceiling height, and how the floor slopes along x and z. */
const chamber = (id: string, x: number, z: number, rx: number, rz: number, y: number, h: number, tx = 0, tz = 0): CaveRoom => {
  const shape: CaveShape = { k: 'chamber', x, z, rx, rz, y, tx, tz };
  return { id, x0: Math.floor(x - rx) - 1, x1: Math.ceil(x + rx) + 1, z0: Math.floor(z - rz) - 1, z1: Math.ceil(z + rz) + 1, h, shape };
};
/** Winding tunnel through [x, z, half width, floor height?]; it takes the floor of the chambers it ends in. */
const tunnel = (id: string, h: number, ...way: Array<[number, number, number, number?]>): CaveRoom => {
  const path: TunnelPoint[] = way.map(([x, z, w, y]) => ({ x, z, w, y }));
  const reach = (k: 'x' | 'z', s: 1 | -1): number => s * Math.ceil(Math.max(...path.map((q) => s * q[k] + q.w)) + 2);
  return { id, x0: reach('x', -1), x1: reach('x', 1), z0: reach('z', -1), z1: reach('z', 1), h, shape: { k: 'tunnel', path } };
};

/** [3] Gate to the Twilight Chasm: a hall of the dark elves behind a carved front, ending at a sealed gate. */
const darkElfGate: Build = (p) => {
  const L = 'drow';
  p.add({
    k: 'cave', look: L, hill: true, mound: { x: 0, z: -25, rx: 27, rz: 26, h: 15 }, mouths: [{ x0: -3, x1: 3, z: 0 }],
    rooms: [room('porch', -3, 3, -8, 0, 6), room('hall', -11, 11, -32, -8, 10), room('sanctum', -7, 7, -44, -32, 8)],
  });
  for (const x of [-6, 6]) for (const z of [-13, -20, -27]) p.add({ k: 'column', x, z, r: 0.9, h: 10, look: L });
  p.decor('front', 0, 0, { look: L, r: 3, h: 6 }).decor('voidgate', 0, -43.4, { h: 7 });
  for (const x of [-9, 9]) p.prop('drow_statue', x, 3, 1.5, 7, { look: L });
  for (const [x, z] of [[-9.6, -9.6], [9.6, -9.6], [-9.6, -30.4], [9.6, -30.4], [-5.6, -42], [5.6, -42]]) p.prop('crystal', x, z, 0.8, 2.6, { look: L, s: x * z });
  return { clear: 34, safe: 0, arrival: { x: 0, z: 18 } };
};

/**
 * [16] The Wild Maze, a natural cave that climbs and dips: up to the trading post, down to the crossroads; the low slime
 * hollow, the kobold mine half way up the hill, the sunken crypt, the hall of statues, the treasury near the top and the
 * great cavern at the bottom, with a way back up through a small cave.
 */
const wildMaze: Build = (p) => {
  const L = 'maze';
  p.add({
    k: 'cave', look: L, hill: true, dungeon: true, mound: { x: 0, z: -54, rx: 47, rz: 56, h: 27 }, mouths: [{ x0: -3, x1: 3, z: 0 }],
    rooms: [
      { ...tunnel('cua', 5, [0, 3, 3, 0], [0, -4, 3, 0.5], [3, -9, 2.6], [4, -14, 3]), safe: true },
      { ...chamber('tram_buon', 3, -18, 11, 7.5, 2.8, 7, 0.03), safe: true },
      tunnel('loi_1', 4.2, [-1, -21, 2.6], [-6, -26, 2], [-11, -28, 1.8], [-11, -33, 2.1], [-6, -36, 2.6]),
      { ...chamber('nga_ba', -4, -38, 8.5, 6.5, 0.5, 6), dens: [{ monster: 'giant_rat', count: 4 }] },
      // west: a squeeze over a hump into a wide, low hollow
      tunnel('loi_nhot', 3.4, [-10, -39, 2], [-16, -43, 1.6, 2.6], [-21, -41, 1.6, 2.4], [-25, -36, 2.2]),
      { ...chamber('hang_nhot', -28, -30, 12, 8, 0.9, 4.4, -0.05, 0.04), dens: [{ monster: 'slime', count: 5 }] },
      tunnel('ngach_nhot', 3.2, [-31, -24, 1.9], [-33, -18, 1.5], [-28, -14, 1.7]), chamber('hoc_nhot', -23, -13.5, 5, 3.8, 3, 3.8),
      // east: climbing to the mine
      tunnel('loi_mo', 4.4, [2, -37, 2.4], [9, -33, 2.1], [13, -37, 2.2], [20, -36, 2.6]),
      { ...chamber('mo_kobold', 28, -33, 10.5, 9.5, 4.6, 8.5, 0.05), dens: [{ monster: 'kobold', count: 5 }] },
      tunnel('loi_mo_2', 4, [31, -40, 2.4], [35, -45, 1.8], [31, -49, 1.9], [31, -54, 2.4]),
      {
        ...chamber('ham_mo', 30, -62, 9, 10, 0.8, 5.6),
        // the ghoul keeps to the far corner: strong enough to be a choice, not an ambush
        dens: [{ monster: 'skeleton', count: 3 }, { monster: 'zombie', count: 2 }, { monster: 'ghoul', count: 1, at: { x: 33.5, z: -68.5 } }],
      },
      // north: a long bend up to the statues
      tunnel('loi_2', 4.4, [-5, -42, 2.6], [-11, -47, 2.1], [-11, -53, 2], [-5, -57, 2.6]),
      { ...chamber('sanh_tuong', 2, -63, 10.5, 12, 5.4, 10.5, 0, -0.04), dens: [{ monster: 'gargoyle', count: 2 }] },
      tunnel('loi_mo_3', 3.8, [24, -60, 2.2], [18.5, -56, 1.8], [15.5, -61, 1.9], [10, -62, 2.4]),
      tunnel('loi_kho', 3.4, [-6, -66, 2.2], [-13, -70, 1.6], [-19, -67, 1.5], [-22, -61, 1.6], [-28, -59, 2]),
      { ...chamber('kho_bau', -32, -58, 7, 6.5, 8.4, 5), dens: [{ monster: 'mimic', count: 2 }] },
      // down a wide ramp to the bottom
      tunnel('loi_trum', 6, [5, -72, 3.2], [13, -76, 2.8], [21, -81, 2.8], [17, -89, 3.6]),
      {
        ...chamber('dai_dong', 0, -92.5, 19, 12, 1.1, 13, 0.05, 0.03),
        dens: [{ monster: 'giant_spider', count: 4 }, { monster: 'spider_queen', count: 1, at: { x: 0, z: -92.5 } }],
        arena: { gates: [{ x: 19, z: -85, nx: -4, nz: -8, half: 4.4, h: 7 }, { x: -20.8, z: -92, nx: 1, nz: 0, half: 3, h: 4 }], chest: { x: 3, z: -89 } },
      },
      // the back way, from the cavern up to the treasury
      tunnel('loi_tat', 3.2, [-16, -92, 2.2], [-24, -92, 1.6], [-29, -87, 1.5], [-28, -81, 1.8]), chamber('hoc_toi', -29, -78, 5.2, 4.4, 4.2, 4.2),
      tunnel('loi_tat_2', 3.2, [-31, -75, 1.7], [-37, -71, 1.5], [-37, -65, 1.5], [-34, -61, 1.9]),
    ],
    pillars: [{ x: -8, z: -87, r: 2.1 }, { x: 7, z: -98, r: 1.6 }, { x: -7, z: -99, r: 1.2 }, { x: 26, z: -36, r: 1.3 }, { x: -31, z: -32, r: 1.2 }],
  });
  p.decor('front', 0, 0, { look: L, r: 3, h: 5 });
  // trading post
  p.prop('stall', -3.6, -17, 1.7, 2.4, { ry: HALF, s: 2 }).prop('stall', 9.6, -20, 1.7, 2.4, { ry: -HALF, s: 5 }).prop('cargo', 9, -14.6, 1.4, 2, { s: 3 });
  // slime hollow, next to the crossroads: only easy monsters for whoever takes the wrong turn
  for (const [i, [x, z, r]] of [[-34, -34, 1.9], [-35, -27, 1.5], [-21, -26, 1.3], [-22.5, -13, 1.2]].entries()) p.prop('ooze', x, z, r * 0.7, 1.1, { s: i });
  for (const [i, [x, z, r]] of [[-26, -31, 2.4], [-20, -31.5, 1.4], [-31, -27.5, 1.3]].entries()) p.decor('puddle', x, z, { r, s: i });
  p.decor('drips', -27, -30, { r: 7, h: 4.3 });
  // mine
  p.prop('orecart', 24, -29, 1.1, 1.5, { ry: 0.6 }).prop('orepile', 34.5, -30, 1.8, 1.8).prop('orepile', 33, -38, 1.4, 1.4);
  for (const [x, z, ry] of [[24, -34, 0.3], [31, -29, -0.7]]) p.decor('mineprop', x, z, { h: 8.5, ry });
  // crypt
  for (const [x, z, ry] of [[25, -57, 0.3], [34.5, -57, -0.2], [23.8, -64, 0.1], [36, -63.5, -0.1], [28, -69, 0.5]]) p.prop('coffin', x, z, 1.1, 1.1, { ry });
  // statue hall
  for (const [x, z] of [[-5.6, -61.5], [0, -53.6], [6.6, -54.6], [9, -67.5], [-3, -72.2]]) p.prop('gargoyle', x, z, 1.2, 4.4, { ry: Math.atan2(2 - x, -63 - z) });
  // treasury
  p.prop('gold', -35, -57, 1.8, 1.4).prop('gold', -30, -55, 1.1, 0.9).prop('chest', -33, -54.6, 0.9, 1, { ry: 0.3 }).prop('chest', -29, -62, 0.9, 1, { ry: 2.8 });
  p.prop('bones', -30, -78, 1.4, 0.9, { s: 4 });
  // great cavern
  p.prop('eggs', -13, -98, 1.4, 2, { s: 7 }).prop('eggs', 12, -99.5, 1.4, 2, { s: 8 }).prop('eggs', -14, -86, 1.1, 1.6, { s: 1 }).prop('eggs', 1, -102, 1.1, 1.6, { s: 3 }).prop('bones', 9.5, -86.5, 1.8, 1.2, { s: 2 }).decor('webs', 1, -92, { r: 15, h: 9 });
  return { clear: 36, safe: 0, arrival: { x: 0, z: 18 } };
};

/** [4] Gate of the mountain city: a carved front between two kings, a great hall, forge and vault. */
const dwarfGate: Build = (p) => {
  const L = 'dwarf';
  p.add({
    k: 'cave', look: L, hill: true, mound: { x: 0, z: -45, rx: 47, rz: 35, h: 46 }, mouths: [{ x0: -6, x1: 6, z: -10 }],
    rooms: [
      room('cong', -6, 6, -22, -10, 14), room('dai_sanh', -16, 16, -56, -22, 17), room('ngai', -9, 9, -70, -56, 12),
      room('loi_lo_ren', 16, 21, -42, -36, 6), room('lo_ren', 21, 36, -50, -30, 9),
      room('loi_kho', -21, -16, -42, -36, 6), room('kho', -36, -21, -50, -30, 9),
    ],
  });
  p.decor('front', 0, -10, { look: L, r: 6, h: 14 });
  for (const x of [-23, 23]) p.prop('dwarf_king', x, -3, 5, 27);
  for (const x of [-10, 10]) for (const z of [-27, -35, -43, -51]) p.add({ k: 'column', x, z, r: 1.5, h: 17, look: L });
  p.prop('throne', 0, -67, 2.4, 5, { look: L });
  p.prop('greatforge', 32, -40, 3, 7, { ry: -HALF }).prop('anvil', 26.5, -44, 0.8, 1.1).prop('anvil', 26.5, -36, 0.8, 1.1).prop('rack', 24, -31.4, 1.1, 1.8);
  p.prop('gold', -32, -44, 2.4, 1.7).prop('gold', -29, -33, 1.6, 1.1).prop('chest', -25, -47, 0.9, 1).prop('chest', -33, -36, 0.9, 1, { ry: 1.2 });
  for (const x of [-9, 9]) for (const z of [4, 16, 28]) if (p.offRoad(x, z, 1)) p.prop('brazier', x, z, 1.1, 3, { look: L });
  return { clear: 66, safe: 90, arrival: { x: 0, z: 40 } };
};

/** [12] Den of the ogres: one big cave full of bones, and a larder. */
const ogreDen: Build = (p) => {
  const L = 'ogre';
  p.add({
    k: 'cave', look: L, hill: true, mound: { x: 0, z: -25, rx: 32, rz: 27, h: 22 }, mouths: [{ x0: -5, x1: 5, z: 0 }],
    rooms: [room('cua', -5, 5, -8, 0, 8), room('hang', -14, 14, -36, -8, 11), room('kho_thit', -23, -14, -28, -18, 6)],
  });
  p.decor('front', 0, 0, { look: L, r: 5, h: 8 });
  p.prop('bonfire', 0, -20, 2, 1.6).prop('cauldron', 7, -27, 1.6, 2).prop('bones', -9, -32, 2, 1.4, { s: 1 }).prop('bones', 11, -12, 1.4, 1, { s: 2 });
  p.prop('cage', -19, -25.4, 1.4, 2.6).prop('cage', 10.6, -33, 1.4, 2.6).decor('furs', -8, -15, { ry: 0.4 }).decor('furs', 6, -33, { ry: 1.4 });
  for (const [x, z] of [[-11, 8], [12, 9]]) p.prop('totem', x, z, 1.1, 9, { ry: x > 0 ? -0.3 : 0.3, look: L });
  p.prop('bones', 15, 16, 1.8, 1.2, { s: 4 }).decor('ribs', 0, 14, { h: 10 });
  for (const [i, [x, z]] of [[-22, 20], [24, 22], [-34, 6]].entries()) if (p.offRoad(x, z, 3)) p.add({ k: 'rock', x, z, r: 3, h: 4 + i, seed: 100 + i, look: 'granite' });
  return { clear: 58, safe: 0, arrival: { x: 0, z: 34 } };
};

/** [19] Red sand pyramid: a causeway of obelisks, and a tomb you can enter. */
const desertPyramid: Build = (p) => {
  const L = 'catdo';
  const H = 50;
  p.add({
    k: 'cave', look: L, hill: false, mound: { x: 0, z: 0, rx: H, rz: H, h: 60 }, mouths: [{ x0: -4, x1: 4, z: H }],
    rooms: [
      room('hanh_lang', -4, 4, 24, 50, 7), room('tien_sanh', -14, 14, 4, 24, 9), room('loi_mo', -3, 3, -6, 4, 5.5), room('lang_mo', -16, 16, -34, -6, 12),
      room('loi_dong', 16, 22, -23, -17, 5), room('kho_dong', 22, 34, -29, -11, 7), room('loi_tay', -22, -16, -23, -17, 5), room('kho_tay', -34, -22, -29, -11, 7),
    ],
  });
  p.decor('pyramid', 0, 0, { r: H, h: 62, look: L });
  for (const [x0, z0, x1, z1] of [[-H, H, -4, H], [4, H, H, H], [H, H, H, -H], [H, -H, -H, -H], [-H, -H, -H, H]]) p.add({ k: 'wall', x0, z0, x1, z1, h: 9, th: 2, look: 'none' });
  p.decor('front', 0, H, { look: L, r: 4, h: 7 });
  for (const z of [62, 76, 90]) for (const x of [-10, 10]) p.add({ k: 'column', x, z, r: 1.5, h: 17, look: 'obelisk' });
  for (const x of [-17, 17]) p.prop('sphinx', x, 60, 4, 7);
  for (const x of [-9, 9]) for (const z of [9, 19]) p.add({ k: 'column', x, z, r: 1.1, h: 9, look: L });
  for (const x of [-10, 10]) for (const z of [-12, -20, -28]) p.add({ k: 'column', x, z, r: 1.2, h: 12, look: L });
  p.prop('sarcophagus', 0, -25, 2, 1.8);
  p.prop('gold', 29, -21, 2.4, 1.6).prop('chest', 25, -13, 0.9, 1).prop('gold', -29, -17, 2, 1.4).prop('stele', -31, -25, 1, 4, { look: L, ry: 0.7 });
  return { clear: 104, safe: 0, arrival: { x: 0, z: 104 } };
};

const BUILDERS: Partial<Record<string, Build>> = {
  palace_valdor: valdorPalace,
  palace_lumen: lumenCathedral,
  site_world_tree: worldTree,
  site_dark_elf_entrance: darkElfGate,
  site_dwarf_gate: dwarfGate,
  site_thunder_pillars: thunderPillars,
  site_coral_towers: coralTowers,
  site_sea_palace: seaPalace,
  site_siren_rocks: sirenRocks,
  site_fang_city: fangCity,
  site_goblin_entrance: wildMaze,
  site_lizard_temple: lizardTemple,
  site_harpy_nests: harpyNests,
  site_ashkar: ashkar,
  site_orc_camp: orcCamp,
  site_ogre_den: ogreDen,
  site_troll_bridge: trollBridge,
  site_oni_shrine: oniShrine,
  site_east_port: eastPort,
  site_ice_spires: iceSpires,
  site_lake_shrine: lakeShrine,
  site_desert_pyramid: desertPyramid,
  site_treehouse: treehouse,
  site_broken_sword: brokenSword,
};

export interface StructureSite {
  site: WorldSite;
  plan: StructurePlan;
  ry: number;
  /** Everything solid lies within this distance of the site (m). */
  reach: number;
}

function moduleReach(m: StructureModule): number {
  switch (m.k) {
    case 'wall':
    case 'span':
      return Math.max(Math.hypot(m.x0, m.z0), Math.hypot(m.x1, m.z1)) + 3;
    case 'cave':
      return Math.hypot(Math.abs(m.mound.x) + m.mound.rx, Math.abs(m.mound.z) + m.mound.rz);
    case 'stairs':
      return Math.hypot(m.x, m.z) + m.run + m.w;
    case 'disc':
    case 'tower':
    case 'column':
    case 'rock':
    case 'tree':
    case 'prop':
      return Math.hypot(m.x, m.z) + m.r;
    case 'helix':
      return Math.hypot(m.x, m.z) + m.ro;
    default:
      return Math.hypot(m.x, m.z) + Math.hypot(m.w, m.d) / 2;
  }
}

/** Every site with a plan, in WORLD_SITES order, then the palaces of the towns. */
export const STRUCTURE_SITES: readonly StructureSite[] = [...WORLD_SITES, ...PALACES].flatMap((site, i) => {
  const build = BUILDERS[site.id];
  if (!build) return [];
  const p = new Plan(site, 7001 + i * 131);
  const plan: StructurePlan = { siteId: site.id, ...build(p), modules: p.modules };
  return [{ site, plan, ry: siteRotation(site), reach: Math.max(...p.modules.map(moduleReach)) }];
});

const compiled = new Map<string, CompiledStructure>();
let compiledFor = '';

/** Plan of a site turned into colliders and surfaces, or null while its terrain tiles are not loaded. */
export function compiledStructure(s: StructureSite, seed: number): CompiledStructure | null {
  // heights change when the baked terrain replaces the analytic one
  const world = `${seed}:${terrainData.isActive}`;
  if (compiledFor !== world) {
    compiled.clear();
    caveGrids.clear();
    clearCaveFloors();
    compiledFor = world;
  }
  const hit = compiled.get(s.site.id);
  if (hit) return hit;
  if (terrainData.isActive && !terrainData.getTilesInRadius(s.site.x, s.site.z, Math.max(150, s.reach)).every(({ tx, tz }) => terrainData.hasTile(tx, tz))) return null;
  const pose: StructurePose = { x: s.site.x, y: getTerrainHeight(s.site.x, s.site.z, seed), z: s.site.z, ry: s.ry };
  const c = compileStructure(s.plan, pose, (x, z) => getTerrainHeight(x, z, seed));
  compiled.set(s.site.id, c);
  for (const g of c.caves) {
    if (!g.field) continue;
    setCaveFloor(s.site.id, {
      x: pose.x, z: pose.z, r: s.reach,
      heightAt: (x, z) => {
        const l = toLocal(pose, x, z);
        const y = g.floorAt(l.x, l.z);
        return y === null ? null : pose.y + y;
      },
    });
  }
  return c;
}

// ------------------------------------------------------------------------------------------------ queries

const poseOf = (s: StructureSite): StructurePose => ({ x: s.site.x, y: 0, z: s.site.z, ry: s.ry });

/** Inhabited structures (cities, camps): monsters neither spawn nor walk in. */
export function isInSafeStructure(x: number, z: number): boolean {
  for (const s of STRUCTURE_SITES) if (s.plan.safe > 0 && Math.hypot(x - s.site.x, z - s.site.z) < s.plan.safe) return true;
  return false;
}

/** Ground taken by a structure (`margin` m wider for big things): no trees, rocks or bushes, and nobody arrives there by travelling. */
export function isStructureGround(x: number, z: number, margin = 0): boolean {
  for (const b of WORLD_BRIDGES) {
    const [l, w] = b.axis === 'z' ? [z - b.z, x - b.x] : [x - b.x, z - b.z];
    if (Math.abs(l) < b.halfLength + 4 + margin && Math.abs(w) < b.halfWidth + 2 + margin) return true;
  }
  for (const s of STRUCTURE_SITES) {
    const d = Math.hypot(x - s.site.x, z - s.site.z);
    if (d < s.plan.clear + margin) return true;
    if (d > s.reach + margin) continue;
    const l = toLocal(poseOf(s), x, z);
    for (const m of s.plan.modules) if (m.k === 'cave' && m.hill && moundDistance(m.mound, l.x, l.z) > -3 - margin) return true;
  }
  return false;
}

/** Is this ground covered by the hill or building over a cave? (Roads and pebbles stop there.) */
export function isUnderground(x: number, z: number): boolean {
  for (const s of CAVE_SITES) {
    if (Math.abs(x - s.site.x) > s.reach || Math.abs(z - s.site.z) > s.reach) continue;
    const l = toLocal(poseOf(s), x, z);
    if (s.plan.modules.some((m) => m.k === 'cave' && moundDistance(m.mound, l.x, l.z) > 1)) return true;
  }
  return false;
}

export interface CaveSpot {
  site: StructureSite;
  grid: CaveGrid;
  /** Local position. */
  x: number;
  z: number;
  room: CaveRoom;
}

const CAVE_SITES = STRUCTURE_SITES.filter((s) => s.plan.modules.some((m) => m.k === 'cave'));
const caveGrids = new Map<string, CaveGrid>();

function gridOf(s: StructureSite): CaveGrid | null {
  let g = caveGrids.get(s.site.id);
  if (!g) {
    const c = compiled.get(s.site.id);
    if (!c?.caves[0]) return null;
    g = c.caves[0];
    caveGrids.set(s.site.id, g);
  }
  return g;
}

/** The cave room at a world point (null outdoors, or before its site is loaded). */
export function caveAt(x: number, z: number): CaveSpot | null {
  for (const s of CAVE_SITES) {
    if (Math.abs(x - s.site.x) > s.reach || Math.abs(z - s.site.z) > s.reach) continue;
    const grid = gridOf(s);
    if (!grid) continue;
    const l = toLocal(poseOf(s), x, z);
    const r = grid.roomAt(l.x, l.z);
    if (r) return { site: s, grid, x: l.x, z: l.z, room: r };
  }
  return null;
}

/** The region of the dungeon at a world point, null outside dungeons. */
export function dungeonRegionAt(x: number, z: number): WorldSite['region'] | null {
  const c = caveAt(x, z);
  return c?.grid.cave.dungeon ? c.site.site.region : null;
}

/** Can something at A see B, as far as cave walls go? */
export function caveSight(ax: number, az: number, bx: number, bz: number): boolean {
  const c = caveAt(ax, az) ?? caveAt(bx, bz);
  if (!c) return true;
  const pose = poseOf(c.site);
  const a = toLocal(pose, ax, az);
  const b = toLocal(pose, bx, bz);
  return c.grid.sees(a.x, a.z, b.x, b.z);
}

/** Where to walk next (world) to get from A to B through a cave; null = straight on. */
export function cavePath(ax: number, az: number, bx: number, bz: number): { x: number; z: number } | null {
  let c = caveAt(ax, az);
  const pose = c ? poseOf(c.site) : null;
  if (c && pose) {
    const b = toLocal(pose, bx, bz);
    if (c.grid.isOpen(c.x, c.z, b.x, b.z)) return null;
    const n = c.grid.next(c.x, c.z, b.x, b.z);
    return n ? toWorld(pose, n.x, n.z) : null;
  }
  // outside, target inside: go to the mouth first
  c = caveAt(bx, bz);
  if (!c) return null;
  const q = poseOf(c.site);
  const a = toLocal(q, ax, az);
  if (c.grid.sees(a.x, a.z, c.x, c.z)) return null;
  const m = c.grid.cave.mouths[0];
  return toWorld(q, (m.x0 + m.x1) / 2, m.z - (Math.abs(a.x - (m.x0 + m.x1) / 2) < 2 ? 2 : -3));
}

/** Where to step (world) to get away from the wall somebody is caught on. */
export function caveWayOut(x: number, z: number): { x: number; z: number } | null {
  const c = caveAt(x, z);
  const p = c?.grid.nearestRoomy(c.x, c.z);
  return c && p ? toWorld(poseOf(c.site), p.x, p.z) : null;
}

/** World points inside the cave where a monster can stand, away from walls and safe rooms. */
export function caveSpawnPoint(c: CaveSpot, rand: () => number): { x: number; z: number; sees: boolean; dist: number } | null {
  const cells = c.grid.roomyCells();
  const q = cells[Math.floor(rand() * cells.length)];
  if (!q || c.grid.roomAt(q.x, q.z)?.safe) return null;
  return { ...toWorld(poseOf(c.site), q.x, q.z), sees: c.grid.sees(c.x, c.z, q.x, q.z), dist: Math.hypot(q.x - c.x, q.z - c.z) };
}

/** May a monster stand at this world point as far as caves go: not in the rock, not in a safe room. */
export function caveFloorOk(x: number, z: number): boolean {
  const c = caveAt(x, z);
  return !!c && !c.room.safe && c.grid.isRoomy(c.x, c.z);
}

export interface CaveDen {
  site: StructureSite;
  room: CaveRoom;
  monster: string;
  at: { x: number; z: number } | null;
}

/** One entry for every monster that lives in a dungeon room. */
export const CAVE_DENS: readonly CaveDen[] = CAVE_SITES.flatMap((site) =>
  site.plan.modules.flatMap((m) =>
    m.k === 'cave' && m.dungeon
      ? m.rooms.flatMap((room) => (room.dens ?? []).flatMap((d) => Array.from({ length: d.count }, () => ({ site, room, monster: d.monster, at: d.at ?? null }))))
      : [],
  ),
);

/** World position of the middle of a den's room. */
export function denCentre(d: CaveDen): { x: number; z: number } {
  return toWorld(poseOf(d.site), (d.room.x0 + d.room.x1) / 2, (d.room.z0 + d.room.z1) / 2);
}

/** A world point in a den's room with room to stand; null when the random pick was no good or the terrain is not loaded yet. */
export function denSpot(d: CaveDen, rand: () => number): { x: number; z: number } | null {
  const grid = gridOf(d.site);
  if (!grid) return null;
  const { room } = d;
  const p = d.at ?? { x: room.x0 + rand() * (room.x1 - room.x0), z: room.z0 + rand() * (room.z1 - room.z0) };
  return grid.isRoomy(p.x, p.z) && grid.roomAt(p.x, p.z) === room ? toWorld(poseOf(d.site), p.x, p.z) : null;
}

/** World point in front of a site where travellers arrive, looking at it. */
export function structureArrival(s: StructureSite): { x: number; z: number; yaw: number } {
  const p = toWorld(poseOf(s), s.plan.arrival.x, s.plan.arrival.z);
  return { ...p, yaw: Math.atan2(s.site.x - p.x, s.site.z - p.z) };
}
