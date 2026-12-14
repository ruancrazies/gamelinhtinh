/**
 * Precomputes the road paths of src/shared/worldRoads.ts (ROAD_LINKS) with A* over the terrain:
 * gentle slopes are cheap, steep slopes and water are expensive, Hub City is avoided.
 *
 *   npm run build:roads     → data/world_roads.json
 *
 * Re-run after moving towns or changing the terrain generator.
 */
import { writeFileSync } from 'node:fs';
import { DEFAULT_SEED } from '../src/shared/constants.ts';
import { getTerrainHeight } from '../src/shared/terrainMath.ts';
import { TERRAIN_BOUNDS } from '../src/shared/worldGrid.ts';
import { getHubMask, SEA_LEVEL } from '../src/shared/worldTerrain.ts';
import { detectRoadRiverCrossings, getActiveRiverField } from '../src/shared/worldRivers.ts';
import { getWaterDepthAtHeight, MAX_WADE_DEPTH, queryWaterSurface } from '../src/shared/worldWater.ts';
import { ROAD_LINKS, roadNode, type RoadPath } from '../src/shared/worldRoads.ts';
import { loadBakedTerrainNode } from './terrainNodeLoader.ts';

loadBakedTerrainNode();
const seed = DEFAULT_SEED;
const CELL = 50;
const B = TERRAIN_BOUNDS;
const W = Math.ceil((B.maxX - B.minX) / CELL);
const H = Math.ceil((B.maxZ - B.minZ) / CELL);
const heights = new Float32Array(W * H).fill(NaN);
const hubCost = new Float32Array(W * H).fill(NaN);

const cx = (i: number) => B.minX + (i + 0.5) * CELL;
const cz = (j: number) => B.minZ + (j + 0.5) * CELL;
function h(i: number, j: number): number {
  const k = j * W + i;
  if (Number.isNaN(heights[k])) heights[k] = getTerrainHeight(cx(i), cz(j), seed);
  return heights[k];
}
function hub(i: number, j: number): number {
  const k = j * W + i;
  if (Number.isNaN(hubCost[k])) hubCost[k] = getHubMask(cx(i), cz(j));
  return hubCost[k];
}

/** Binary min-heap of cell indices keyed by f. */
class Heap {
  private readonly a: number[] = [];
  constructor(private readonly f: Float64Array) {}
  get size(): number {
    return this.a.length;
  }
  push(v: number): void {
    const a = this.a;
    a.push(v);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.f[a[p]] <= this.f[a[i]]) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop(): number {
    const a = this.a;
    const top = a[0];
    const last = a.pop()!;
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && this.f[a[l]] < this.f[a[m]]) m = l;
        if (r < a.length && this.f[a[r]] < this.f[a[m]]) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }
}

function stepCost(i0: number, j0: number, i1: number, j1: number): number {
  const h1 = h(i1, j1);
  const x1 = cx(i1);
  const z1 = cz(j1);
  const ws = queryWaterSurface(x1, z1);
  const depth = getWaterDepthAtHeight(x1, z1, h1);
  // Open sea / ocean straits (not a river crossing) deeper than MAX_WADE_DEPTH (0.8 m) are impassable to land roads
  if (!ws.isRiver && depth > MAX_WADE_DEPTH) return Infinity;
  const len = Math.hypot(i1 - i0, j1 - j0) * CELL;
  const grade = Math.abs(h1 - h(i0, j0)) / len;
  let c = len * (1 + 60 * grade * grade);
  if (grade > 0.45) c += len * 120;
  if (ws.isRiver && depth > MAX_WADE_DEPTH) {
    c += len * 95; // deep river crossing -> requires an auto-generated bridge (prefer narrow perpendicular crossings)
  } else if (depth > 0.05) {
    c += len * 35; // shallow wadeable water (<= 0.8 m) -> ford allowed
  } else if (h1 < SEA_LEVEL + 0.3) {
    c += len * 20;
  }
  const hm = hub(i1, j1);
  if (hm > 0.2) c += len * 8 * hm; // go around Hub City, not through it
  return c;
}

function astar(sx: number, sz: number, tx: number, tz: number): Array<[number, number]> | null {
  const si = Math.floor((sx - B.minX) / CELL);
  const sj = Math.floor((sz - B.minZ) / CELL);
  const ti = Math.floor((tx - B.minX) / CELL);
  const tj = Math.floor((tz - B.minZ) / CELL);
  const g = new Float64Array(W * H).fill(Infinity);
  const f = new Float64Array(W * H).fill(Infinity);
  const from = new Int32Array(W * H).fill(-1);
  const closed = new Uint8Array(W * H);
  const start = sj * W + si;
  const goal = tj * W + ti;
  g[start] = 0;
  f[start] = Math.hypot(ti - si, tj - sj) * CELL;
  const open = new Heap(f);
  open.push(start);
  while (open.size) {
    const cur = open.pop();
    if (cur === goal) break;
    if (closed[cur]) continue;
    closed[cur] = 1;
    const ci = cur % W;
    const cj = (cur / W) | 0;
    for (let dj = -1; dj <= 1; dj++) {
      for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const ni = ci + di;
        const nj = cj + dj;
        if (ni < 1 || nj < 1 || ni >= W - 1 || nj >= H - 1) continue;
        const n = nj * W + ni;
        if (closed[n]) continue;
        const step = stepCost(ci, cj, ni, nj);
        if (!Number.isFinite(step)) continue;
        const ng = g[cur] + step;
        if (ng < g[n]) {
          g[n] = ng;
          from[n] = cur;
          f[n] = ng + Math.hypot(ti - ni, tj - nj) * CELL;
          open.push(n);
        }
      }
    }
  }
  if (from[goal] < 0) return null;
  const path: Array<[number, number]> = [];
  for (let c = goal; c >= 0; c = from[c]) path.push([cx(c % W), cz((c / W) | 0)]);
  path.reverse();
  path[0] = [sx, sz];
  path[path.length - 1] = [tx, tz];
  return path;
}

/** Douglas–Peucker simplification. */
function simplify(pts: Array<[number, number]>, tol: number): Array<[number, number]> {
  if (pts.length < 3) return pts;
  const [ax, az] = pts[0];
  const [bx, bz] = pts[pts.length - 1];
  const len = Math.hypot(bx - ax, bz - az) || 1;
  let best = -1;
  let bestD = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = Math.abs((bx - ax) * (az - pts[i][1]) - (ax - pts[i][0]) * (bz - az)) / len;
    if (d > bestD) {
      bestD = d;
      best = i;
    }
  }
  if (bestD <= tol) return [pts[0], pts[pts.length - 1]];
  return [...simplify(pts.slice(0, best + 1), tol).slice(0, -1), ...simplify(pts.slice(best), tol)];
}

/** Chaikin corner cutting (keeps the end points). */
function smooth(pts: Array<[number, number]>, iterations: number): Array<[number, number]> {
  let p = pts;
  for (let it = 0; it < iterations; it++) {
    const out: Array<[number, number]> = [p[0]];
    for (let i = 0; i < p.length - 1; i++) {
      const [x0, z0] = p[i];
      const [x1, z1] = p[i + 1];
      out.push([x0 * 0.75 + x1 * 0.25, z0 * 0.75 + z1 * 0.25], [x0 * 0.25 + x1 * 0.75, z0 * 0.25 + z1 * 0.75]);
    }
    out.push(p[p.length - 1]);
    p = out;
  }
  return p;
}

const roads: RoadPath[] = [];
const t0 = performance.now();
for (const [a, b, kind] of ROAD_LINKS) {
  const na = roadNode(a);
  const nb = roadNode(b);
  if (!na || !nb) {
    console.log(`  bỏ qua ${a} → ${b}: không tìm thấy điểm`);
    continue;
  }
  const path = astar(na.x, na.z, nb.x, nb.z);
  if (!path) {
    console.log(`  bỏ qua ${a} → ${b}: không có đường`);
    continue;
  }
  const pts = smooth(simplify(path, 10), 2).map(([x, z]) => [Math.round(x * 10) / 10, Math.round(z * 10) / 10] as [number, number]);
  let length = 0;
  for (let i = 1; i < pts.length; i++) length += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  roads.push({ id: `road_${a}_${b}`, from: a, to: b, kind, points: pts });
  console.log(`  ${a} → ${b}: ${(length / 1000).toFixed(1)} km, ${pts.length} điểm`);
}
const rf = getActiveRiverField();
const crossings = rf ? detectRoadRiverCrossings(roads, rf) : [];
writeFileSync('data/world_roads.json', JSON.stringify({ generatedAt: new Date().toISOString(), roads, crossings }) + '\n');
console.log(
  `Đã tạo ${roads.length} con đường (${crossings.length} giao điểm cầu/ngầm) trong ${((performance.now() - t0) / 1000).toFixed(1)} s -> data/world_roads.json`,
);
