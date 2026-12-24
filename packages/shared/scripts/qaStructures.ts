/**
 * Walks around every region structure with the real movement code (no jumping) and checks that players can get to:
 *  - every cave room and every hall,
 *  - every raised surface you are meant to stand on (stairs, decks, spiral ramps, hanging bridges),
 *  - both ends of every bridge, crossing it in both directions;
 * and that nobody arrives (site arrival, region spawn) inside something solid.
 *
 * The sites are shared out over a few processes: one after another takes minutes.
 *
 * Usage: tsx packages/shared/scripts/qaStructures.ts [site_id,site_id...]
 */
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ColliderGrid } from '../src/collision.ts';
import { DEFAULT_SEED } from '../src/constants.ts';
import { PLAYER_SIM_CONSTANTS } from '../src/playerSim.ts';
import { REGION_LIST } from '../src/regions.ts';
import { compiledStructure, isUnderground, STRUCTURE_SITES, structureArrival, type StructureSite } from '../src/structurePlans.ts';
import { sampleSurface, toLocal, toWorld, type SurfaceSample } from '../src/structures.ts';
import { getWalkableSurfaceHeight } from '../src/terrainMath.ts';
import { moveHorizontal, stepVertical, supportHeight, type WalkerState } from '../src/walkPhysics.ts';
import { buildWorldColliders, findRegionSpawn } from '../src/worldQueries.ts';
import { bridgeDeckHeight, WORLD_BRIDGES } from '../src/worldSites.ts';
import { getWaterDepthAtHeight, MAX_WADE_DEPTH } from '../src/worldWater.ts';
import { loadBakedTerrainNode } from './terrainNodeLoader.ts';

const seed = DEFAULT_SEED;
const { radius: RADIUS, height: HEIGHT } = PLAYER_SIM_CONSTANTS;
const SUB = 0.2;
const DT = 1 / 30;
const WORKERS = 4;
const only = process.argv[2]?.split(',');

if (!only) {
  const t0 = Date.now();
  const jobs = [...STRUCTURE_SITES].sort((a, b) => b.reach - a.reach).map((s) => s.site.id);
  jobs.push('ends');
  let bad = 0;
  await Promise.all(
    Array.from({ length: WORKERS }, async () => {
      for (let id = jobs.shift(); id; id = jobs.shift()) {
        const code = await new Promise<number>((done) => {
          spawn(process.execPath, [...process.execArgv, fileURLToPath(import.meta.url), id!], { stdio: 'inherit' }).on('close', (c) => done(c ?? 1));
        });
        if (code !== 0) bad++;
      }
    }),
  );
  console.log(`${bad === 0 ? 'OK' : `${bad} site(s) FAILED`} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
  process.exit(bad === 0 ? 0 : 1);
}

loadBakedTerrainNode();
const grid = new ColliderGrid(buildWorldColliders(seed));
let failures = 0;
const fail = (msg: string): void => {
  failures++;
  console.error(`  FAIL ${msg}`);
};

/** Off on sites without deep water: looking up the water is most of the work. */
let water = true;
const dry = (w: WalkerState) => (x: number, z: number): boolean =>
  !water || getWaterDepthAtHeight(x, z, supportHeight(x, z, w.y, seed)) <= MAX_WADE_DEPTH;

/** Walks `dist` metres towards (dx, dz) and waits until the walker lands. */
function walk(w: WalkerState, dx: number, dz: number, dist: number): void {
  const ok = dry(w);
  for (let d = 0; d < dist; d += SUB) {
    moveHorizontal(w, dx * SUB, dz * SUB, RADIUS, HEIGHT, seed, grid, ok);
    stepVertical(w, DT, seed, HEIGHT);
  }
  for (let i = 0; i < 90 && !w.grounded; i++) stepVertical(w, DT, seed, HEIGHT);
}

const startAt = (x: number, z: number): WalkerState => ({ x, z, y: supportHeight(x, z, getWalkableSurfaceHeight(x, z, seed) + 1.5, seed), vy: 0, grounded: true });

/** Distance colliders push somebody who stands at (x, z). */
function pushed(x: number, z: number): number {
  const p = startAt(x, z);
  grid.resolveHorizontal(p, RADIUS, HEIGHT);
  return Math.hypot(p.x - x, p.z - z);
}

function checkSite(s: StructureSite): void {
  const c = compiledStructure(s, seed)!;
  // plans without an arrival point (0, 0) are never travelled to: start from the first free spot in front
  let a: { x: number; z: number } = structureArrival(s);
  if (s.plan.arrival.x === 0 && s.plan.arrival.z === 0) {
    for (let z = 12; z < s.reach + 10 && (pushed(a.x, a.z) > 0.01 || !dry(startAt(a.x, a.z))(a.x, a.z)); z += 3) a = toWorld(c.pose, 0, z);
  }
  if (pushed(a.x, a.z) > 0.01) fail(`${s.site.id}: arrival is inside something solid`);
  const limit = Math.max(s.reach, Math.hypot(a.x - s.site.x, a.z - s.site.z)) + 12;
  water = false;
  for (let i = -limit; i <= limit && !water; i += 4) {
    for (let j = -limit; j <= limit && !water; j += 4) {
      const x = s.site.x + i;
      const z = s.site.z + j;
      water = getWaterDepthAtHeight(x, z, getWalkableSurfaceHeight(x, z, seed)) > MAX_WADE_DEPTH * 0.6;
    }
  }
  const seen = new Set<string>();
  const queue: WalkerState[] = [startAt(a.x, a.z)];
  const reached = new Set<number>();
  const rooms = new Set<string>();
  const halls = new Set<number>();
  const buf: SurfaceSample[] = [];
  /** Open ground, nothing to bump into or to climb nearby: long strides will do. */
  const open = (w: WalkerState): boolean => {
    if (grid.query(w.x, w.z, 1).some((k) => Math.hypot(k.x - w.x, k.z - w.z) < 5 + (k.kind === 'box' ? Math.hypot(k.halfW, k.halfD) : k.radius))) return false;
    return !c.surfaces.some((f) => Math.hypot(f.cx - w.x, f.cz - w.z) < f.r + 5) && !isUnderground(w.x, w.z);
  };
  const add = (w: WalkerState): boolean => {
    const cell = open(w) ? 4 : 1;
    const key = `${cell}:${Math.round(w.x / cell)},${Math.round(w.z / cell)},${Math.round(w.y / 1.5)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    c.surfaces.forEach((f, i) => {
      if (reached.has(i) || !f.stand) return;
      buf.length = 0;
      sampleSurface(f, w.x, w.z, buf);
      if (buf.some((b) => Math.abs(b.top - w.y) < 0.4)) reached.add(i);
    });
    const l = toLocal(c.pose, w.x, w.z);
    for (const g of c.caves) {
      const r = g.roomAt(l.x, l.z);
      if (r && w.y < c.pose.y + (g.floorAt(l.x, l.z) ?? 0) + 3) rooms.add(r.id);
    }
    s.plan.modules.forEach((m, i) => {
      if (m.k !== 'hall') return;
      const h = toLocal({ x: m.x, y: 0, z: m.z, ry: m.ry ?? 0 }, l.x, l.z);
      if (Math.abs(h.x) < m.w / 2 - m.th - 0.6 && Math.abs(h.z) < m.d / 2 - m.th - 0.6) halls.add(i);
    });
    return true;
  };
  add(queue[0]);
  for (let i = 0; i < queue.length; i++) {
    const stride = open(queue[i]) ? 4 : 1;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const w: WalkerState = { ...queue[i] };
      walk(w, dx, dz, stride);
      if (!w.grounded || Math.hypot(w.x - s.site.x, w.z - s.site.z) > limit) continue;
      if (add(w)) queue.push(w);
    }
  }
  const missing: string[] = [];
  c.surfaces.forEach((f, i) => {
    if (!f.stand || reached.has(i)) return;
    const l = toLocal(c.pose, f.cx, f.cz);
    const top = f.t === 'rect' ? Math.max(f.yA, f.yB) : f.t === 'disc' ? f.top : f.y1;
    missing.push(`${f.t} at (${l.x.toFixed(1)}, ${l.z.toFixed(1)}) top ${(top - c.pose.y).toFixed(1)} m [${f.id}]`);
  });
  const allRooms = c.caves.flatMap((g) => g.cave.rooms.map((r) => r.id));
  const nHalls = s.plan.modules.filter((m) => m.k === 'hall').length;
  console.log(`${s.site.id}: ${seen.size} spots, surfaces ${reached.size}/${c.surfaces.filter((f) => f.stand).length}, rooms ${rooms.size}/${allRooms.length}, halls ${halls.size}/${nHalls}`);
  for (const m of missing) fail(`${s.site.id}: cannot reach ${m}`);
  for (const r of allRooms) if (!rooms.has(r)) fail(`${s.site.id}: cannot reach room ${r}`);
  s.plan.modules.forEach((m, i) => {
    if (m.k === 'hall' && !halls.has(i)) fail(`${s.site.id}: cannot enter hall at (${m.x}, ${m.z})`);
  });
}

function checkBridges(): void {
  for (const b of WORLD_BRIDGES) {
    const [ax, az] = b.axis === 'x' ? [1, 0] : [0, 1];
    for (const dir of b.arch === 0 ? [1] : [1, -1]) {
      const from = -(b.halfLength + 4) * dir;
      const w = startAt(b.x + ax * from, b.z + az * from);
      walk(w, ax * dir, az * dir, 2 * b.halfLength + (b.arch === 0 ? 4 : 8));
      const u = ((w.x - b.x) * ax + (w.z - b.z) * az) * dir;
      const far = u > b.halfLength - 1.5;
      if (!far) fail(`${b.id}: walker heading ${dir > 0 ? '+' : '-'}${b.axis} stopped at ${u.toFixed(1)} of ${b.halfLength.toFixed(1)} m (deck ${bridgeDeckHeight(b, Math.max(-1, Math.min(1, u / b.halfLength))).toFixed(2)}, feet ${w.y.toFixed(2)})`);
      else console.log(`${b.id} ${dir > 0 ? '+' : '-'}${b.axis}: crossed`);
    }
  }
}

const t0 = Date.now();
for (const s of STRUCTURE_SITES) if (only.includes(s.site.id)) checkSite(s);
if (only.includes('ends')) {
  water = true;
  checkBridges();
  for (const r of REGION_LIST) {
    const p = findRegionSpawn(r.id, seed);
    if (pushed(p.x, p.z) > 0.01) fail(`region ${r.id}: spawn is inside something solid`);
    if (isUnderground(p.x, p.z)) fail(`region ${r.id}: spawn is under a hill`);
  }
}
console.log(`  ${only.join()}: ${failures} failure(s), ${((Date.now() - t0) / 1000).toFixed(1)} s`);
process.exit(failures === 0 ? 0 : 1);
