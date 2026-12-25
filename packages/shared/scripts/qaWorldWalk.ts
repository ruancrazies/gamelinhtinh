/**
 * Headless QA of the Aurelia archipelago (Phase 1B+):
 *  0. Strict tile-missing contract (gameplay must NEVER silently fall back to the 32 m macro map);
 *  1. Hub City core heights are exact (0.0000 m diff);
 *  2. Connected walkable landmass analysis (slope <= 46 deg):
 *     - Lists every distinct sea-separated landmass and which regions sit on each landmass;
 *     - Verifies every region is walkable within its own landmass (no unwalkable walled-off splits);
 *     - Verifies every major landmass has at least one valid dry fast-travel teleport point;
 *  3. Verifies all 22 regions have a valid dry fast-travel spawn.
 *
 * Usage: tsx packages/shared/scripts/qaWorldWalk.ts [cellMeters; default 24]
 */
import { DEFAULT_SEED } from '../src/constants.ts';
import { getHubTerrainHeight, getTerrainHeight, getWalkableSurfaceHeight } from '../src/terrainMath.ts';
import { REGIONS, REGION_LIST, type RegionId } from '../src/regions.ts';
import { TERRAIN_BOUNDS, WORLD_SCALE } from '../src/worldGrid.ts';
import { findRegionSpawn } from '../src/worldQueries.ts';
import { BREATH_PEARLS, PEARL_REACH } from '../src/undersea.ts';
import { WORLD_SITES } from '../src/worldSites.ts';
import { getRegionAt, getHubMask } from '../src/worldTerrain.ts';
import { TerrainTileMissingError } from '../src/worldTerrainData.ts';
import { getWaterDepthAtHeight, MAX_WADE_DEPTH } from '../src/worldWater.ts';
import { loadBakedTerrainNode } from './terrainNodeLoader.ts';

const seed = DEFAULT_SEED;
const cell = Number(process.argv[2] ?? 24);
const LAND_REGIONS: readonly RegionId[] = [
  '1', '2', '4', '5', '7', '8', '9', '10', '11', '12', '13', '14', '15', '17', '18', '19', '20', '21',
];

// 0. Strict tile-missing contract (gameplay must NEVER silently fall back to macro map) ---------
loadBakedTerrainNode(undefined, { loadAllTiles: false });
let threwOnMissingTile = false;
try {
  getTerrainHeight(7600, 100, seed);
} catch (err) {
  if (err instanceof TerrainTileMissingError) threwOnMissingTile = true;
}
if (!threwOnMissingTile) {
  console.error('FAIL: getTerrainHeight did NOT throw TerrainTileMissingError when gameplay tile was unloaded!');
  process.exit(1);
}
const bakedStats = loadBakedTerrainNode();
console.log(
  `0. baked terrain (${bakedStats.tilesLoaded} tiles + macro): strict-tile guard OK; loaded in ${bakedStats.totalLoadMs.toFixed(1)} ms`,
);

// 1. Hub core exactness -------------------------------------------------------------------------
let maxDiff = 0;
let n = 0;
for (let x = -320; x <= 320; x += 7) {
  for (let z = -470; z <= 370; z += 7) {
    const d = Math.abs(getTerrainHeight(x, z, seed) - getHubTerrainHeight(x, z, seed));
    maxDiff = Math.max(maxDiff, d);
    n++;
  }
}
console.log(`1. hub core (${n} samples): max |world - hub| height difference = ${maxDiff.toFixed(4)} m (z<=375 exact)`);
if (maxDiff > 1e-4) {
  console.error('FAIL: Hub core height changed!');
  process.exit(1);
}

// 2. Full connected-landmass walkability analysis (<= 46 deg, wadeable depth <= 0.8 m) ----------
const TAN = Math.tan(((40 + 6) * Math.PI) / 180);
const { minX, maxX, minZ, maxZ } = TERRAIN_BOUNDS;
const W = Math.floor((maxX - minX) / cell);
const H = Math.floor((maxZ - minZ) / cell);
const hs = new Float32Array(W * H);
const walkableMask = new Uint8Array(W * H); // 1 = dry or wadeable (<= MAX_WADE_DEPTH 0.8 m)
const regIdxGrid = new Int16Array(W * H).fill(-1);
const regIndexById = new Map<string, number>();
REGION_LIST.forEach((r, idx) => regIndexById.set(r.id, idx));

const t0 = Date.now();
for (let j = 0; j < H; j++) {
  const z = minZ + (j + 0.5) * cell;
  const row = j * W;
  for (let i = 0; i < W; i++) {
    const x = minX + (i + 0.5) * cell;
    const h = getWalkableSurfaceHeight(x, z, seed);
    hs[row + i] = h;
    const depth = getWaterDepthAtHeight(x, z, h);
    if (depth <= MAX_WADE_DEPTH) {
      walkableMask[row + i] = 1;
      const rid = getRegionAt(x, z, seed);
      if (rid) regIdxGrid[row + i] = regIndexById.get(rid) ?? -1;
    }
  }
}
console.log(`   WORLD_SCALE = ${WORLD_SCALE} (${((maxX - minX) / 1000).toFixed(2)} x ${((maxZ - minZ) / 1000).toFixed(2)} km)`);
console.log(`2. sampled ${W * H} cells at ${cell} m in ${((Date.now() - t0) / 1000).toFixed(1)} s`);

const dryCompId = new Int32Array(W * H).fill(-1);
const walkCompId = new Int32Array(W * H).fill(-1);
const stack = new Int32Array(W * H);
const dirs: readonly [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const cellKm2 = (cell * cell) / 1e6;

const hubStart = findRegionSpawn('1', seed);
const hubCell = Math.floor((hubStart.z - minZ) / cell) * W + Math.floor((hubStart.x - minX) / cell);

interface LandmassInfo {
  dryCid: number;
  mainWalkCid: number;
  label: string;
  hasHub: boolean;
  areaKm2: number;
  walkableAreaKm2: number;
  cx: number;
  cz: number;
  regions: RegionId[];
  regDryCells: Map<RegionId, number>;
  regWalkCells: Map<RegionId, number>;
  teleports: RegionId[];
}

// 2a. Flood-fill physical sea-separated dry landmasses (h > MIN_WATER)
const dryStats: {
  cid: number;
  cells: number;
  hasHub: boolean;
  sumX: number;
  sumZ: number;
  regCounts: Uint32Array;
}[] = [];

let nextDryCid = 0;
for (let start = 0; start < W * H; start++) {
  if (dryCompId[start] >= 0 || !walkableMask[start]) continue;
  const cid = nextDryCid++;
  let sp = 0;
  dryCompId[start] = cid;
  stack[sp++] = start;

  let cells = 0;
  let hasHub = false;
  let sumX = 0;
  let sumZ = 0;
  const regCounts = new Uint32Array(REGION_LIST.length);

  while (sp > 0) {
    const k = stack[--sp];
    if (k === hubCell) hasHub = true;
    cells++;
    const i = k % W;
    const j = (k - i) / W;
    sumX += minX + (i + 0.5) * cell;
    sumZ += minZ + (j + 0.5) * cell;
    const rIdx = regIdxGrid[k];
    if (rIdx >= 0) regCounts[rIdx]++;

    for (let d = 0; d < 4; d++) {
      const a = i + dirs[d][0];
      const b = j + dirs[d][1];
      if (a < 1 || b < 1 || a >= W - 1 || b >= H - 1) continue;
      const kk = b * W + a;
      if (dryCompId[kk] >= 0 || !walkableMask[kk]) continue;
      dryCompId[kk] = cid;
      stack[sp++] = kk;
    }
  }
  dryStats.push({ cid, cells, hasHub, sumX, sumZ, regCounts });
}

// 2b. Flood-fill walkable connected components (slope <= 46 deg, depth <= 0.8 m)
const walkCompCells: number[] = [];
const walkCompDryCid: number[] = [];
const walkCompRegCounts: Uint32Array[] = [];
const dryBestWalkCid = new Int32Array(nextDryCid).fill(-1);
const dryBestWalkCells = new Uint32Array(nextDryCid);

let nextWalkCid = 0;
for (let start = 0; start < W * H; start++) {
  if (walkCompId[start] >= 0 || !walkableMask[start]) continue;
  const wcid = nextWalkCid++;
  const dcid = dryCompId[start];
  let sp = 0;
  walkCompId[start] = wcid;
  stack[sp++] = start;

  let cells = 0;
  const regCounts = new Uint32Array(REGION_LIST.length);

  while (sp > 0) {
    const k = stack[--sp];
    cells++;
    const rIdx = regIdxGrid[k];
    if (rIdx >= 0) regCounts[rIdx]++;

    const i = k % W;
    const j = (k - i) / W;
    const h0 = hs[k];

    for (let d = 0; d < 4; d++) {
      const a = i + dirs[d][0];
      const b = j + dirs[d][1];
      if (a < 1 || b < 1 || a >= W - 1 || b >= H - 1) continue;
      const kk = b * W + a;
      if (walkCompId[kk] >= 0 || !walkableMask[kk]) continue;
      const h1 = hs[kk];
      if (Math.abs(h1 - h0) / cell > TAN) continue;
      walkCompId[kk] = wcid;
      stack[sp++] = kk;
    }
  }

  walkCompCells.push(cells);
  walkCompDryCid.push(dcid);
  walkCompRegCounts.push(regCounts);
  if (cells > dryBestWalkCells[dcid]) {
    dryBestWalkCells[dcid] = cells;
    dryBestWalkCid[dcid] = wcid;
  }
}

// Build major landmasses (>= 5 km² dry land)
const majorLandmasses: LandmassInfo[] = [];
const majorByDryCid = new Map<number, LandmassInfo>();
for (const ds of dryStats) {
  const areaKm2 = ds.cells * cellKm2;
  if (areaKm2 < 5.0) continue;
  const mainWcid = dryBestWalkCid[ds.cid];
  const mainRegWalk = mainWcid >= 0 ? walkCompRegCounts[mainWcid] : new Uint32Array(REGION_LIST.length);
  const regions: RegionId[] = [];
  const regDryCells = new Map<RegionId, number>();
  const regWalkCells = new Map<RegionId, number>();
  for (let rIdx = 0; rIdx < REGION_LIST.length; rIdx++) {
    const rKm2 = ds.regCounts[rIdx] * cellKm2;
    const rid = REGION_LIST[rIdx].id;
    if (rKm2 >= 2.0 && LAND_REGIONS.includes(rid)) {
      regions.push(rid);
      regDryCells.set(rid, ds.regCounts[rIdx]);
      regWalkCells.set(rid, mainRegWalk[rIdx]);
    }
  }
  if (regions.length > 0) {
    const info: LandmassInfo = {
      dryCid: ds.cid,
      mainWalkCid: mainWcid,
      label: '',
      hasHub: ds.hasHub,
      areaKm2,
      walkableAreaKm2: dryBestWalkCells[ds.cid] * cellKm2,
      cx: ds.sumX / ds.cells,
      cz: ds.sumZ / ds.cells,
      regions,
      regDryCells,
      regWalkCells,
      teleports: [],
    };
    majorLandmasses.push(info);
    majorByDryCid.set(ds.cid, info);
  }
}

majorLandmasses.sort((a, b) => (b.hasHub ? 1 : 0) - (a.hasHub ? 1 : 0) || b.areaKm2 - a.areaKm2);
majorLandmasses.forEach((lm, idx) => {
  lm.label = lm.hasHub ? `L${idx + 1} (Hub Mainland)` : `L${idx + 1}`;
});

// 3. Fast-travel spawns & landmass teleport coverage --------------------------------------------
let badSpawns = 0;
const spawnReport: string[] = [];
for (const r of REGION_LIST) {
  const rid = r.id as RegionId;
  const sp = findRegionSpawn(rid, seed);
  const h = getWalkableSurfaceHeight(sp.x, sp.z, seed);
  const si = Math.max(0, Math.min(W - 1, Math.floor((sp.x - minX) / cell)));
  const sj = Math.max(0, Math.min(H - 1, Math.floor((sp.z - minZ) / cell)));
  const k = sj * W + si;
  // [6] arrives afloat beside a Pearl of Breath; everywhere else a traveller needs dry feet
  const afloat = rid === '6' && getWaterDepthAtHeight(sp.x, sp.z, h) > 3 && BREATH_PEARLS.some((p) => Math.hypot(p.x - sp.x, p.z - sp.z) < PEARL_REACH);
  const ok = afloat || getWaterDepthAtHeight(sp.x, sp.z, h) <= MAX_WADE_DEPTH;
  const lm = majorByDryCid.get(dryCompId[k]);
  const onMainWalk = ok && lm !== undefined && walkCompId[k] === lm.mainWalkCid;
  if (onMainWalk && lm) lm.teleports.push(rid);
  if (!ok) badSpawns++;
  const lmTag = lm ? (onMainWalk ? lm.label : `${lm.label} (NOT main walkable!)`) : 'minor isle';
  spawnReport.push(
    `  [${rid.padEnd(2)}] ${REGIONS[rid].name.padEnd(26)} (${sp.x.toFixed(0).padStart(6)}, ${sp.z.toFixed(0).padStart(6)}) h=${h.toFixed(1).padStart(5)} ${ok ? 'land' : 'WATER!'} -> ${lmTag}`,
  );
}

console.log(`\n2a. major landmasses (sea-separated, area >= 5 km²): ${majorLandmasses.length} landmasses`);
let landmassWithoutTeleport = 0;
for (const lm of majorLandmasses) {
  const tpStr = lm.teleports.length > 0 ? lm.teleports.map((id) => `[${id}]`).join(',') : 'NONE!';
  if (lm.teleports.length === 0) landmassWithoutTeleport++;
  const walkPct = (lm.walkableAreaKm2 / lm.areaKm2) * 100;
  const regStr = lm.regions.map((id) => `[${id}]`).join(', ');
  console.log(
    `  ${lm.label.padEnd(18)} ${lm.areaKm2.toFixed(1).padStart(6)} km² (walk ${walkPct.toFixed(0).padStart(3)}%, ctr ${lm.cx.toFixed(0)},${lm.cz.toFixed(0)}) | regions: ${regStr.padEnd(36)} | teleports: ${tpStr}`,
  );
}

// Per-region intra-landmass walkability: across all islands/landmasses holding this region (>= 0.5 km²),
// what % of the region's dry land is walkable within its own landmass's main walkable component?
console.log('\n2b. per-region intra-landmass walkability (<= 46 deg within each island/landmass)');
console.log('region  intra-walk%  primary landmass    landmasses containing region         name');
let badRegionWalk = 0;
for (const rid of LAND_REGIONS) {
  const rIdx = regIndexById.get(rid)!;
  let drySum = 0;
  let walkSum = 0;
  let bestDry = 0;
  let bestLmLabel = 'minor';
  const lmTags: string[] = [];

  for (const ds of dryStats) {
    const dc = ds.regCounts[rIdx];
    if (dc === 0) continue;
    drySum += dc;
    const wcid = dryBestWalkCid[ds.cid];
    const wc = wcid >= 0 ? walkCompRegCounts[wcid][rIdx] : 0;
    walkSum += wc;
    if (dc > bestDry) {
      bestDry = dc;
      const lm = majorByDryCid.get(ds.cid);
      bestLmLabel = lm ? lm.label : 'minor isle';
    }
  }
  for (const lm of majorLandmasses) {
    if (lm.regDryCells.has(rid)) lmTags.push(lm.label.split(' ')[0]);
  }
  if (drySum === 0) continue;
  const pct = (walkSum / drySum) * 100;
  if (pct < 90) badRegionWalk++;
  console.log(
    `${rid.padEnd(6)} ${pct.toFixed(1).padStart(10)}%   ${bestLmLabel.padEnd(18)}  ${lmTags.join(',').padEnd(34)} ${REGIONS[rid].name}`,
  );
}

// Verify dry WORLD_SITES sit on the main walkable component of their landmass
let unreachableSites = 0;
for (const s of WORLD_SITES) {
  if (s.region === '6' || s.region === '6b') continue;
  const si = Math.max(0, Math.min(W - 1, Math.floor((s.x - minX) / cell)));
  const sj = Math.max(0, Math.min(H - 1, Math.floor((s.z - minZ) / cell)));
  const k = sj * W + si;
  const dcid = dryCompId[k];
  const ok = Boolean(walkableMask[k]) && dcid >= 0 && walkCompId[k] === dryBestWalkCid[dcid];
  if (!ok) {
    console.error(`  FAIL site ${s.id} (${s.x.toFixed(0)}, ${s.z.toFixed(0)}) is not on its landmass main walkable component!`);
    unreachableSites++;
  }
}

// 4. Height-discontinuity QA check (flags any sudden vertical step outside Hub walls!)
let discontinuityCount = 0;
let maxJumpPerMeter = 0;
let worstJumpLoc = '';
for (let j = 1; j < H - 1; j++) {
  const z = minZ + (j + 0.5) * cell;
  const row = j * W;
  for (let i = 1; i < W - 1; i++) {
    const k = row + i;
    if (!walkableMask[k]) continue;
    const x = minX + (i + 0.5) * cell;
    if (getHubMask(x, z) > 0.05) continue;
    const h0 = hs[k];
    const d1 = Math.abs(hs[k + 1] - h0) / cell;
    const d2 = Math.abs(hs[k + W] - h0) / cell;
    const mx = Math.max(d1, d2);
    if (mx > maxJumpPerMeter) {
      maxJumpPerMeter = mx;
      worstJumpLoc = `(${x.toFixed(0)}, ${z.toFixed(0)})`;
    }
    if (mx > 3.5) discontinuityCount++;
  }
}
console.log(
  `\n4. height continuity check (non-Hub): max |dh|/ds = ${maxJumpPerMeter.toFixed(2)} at ${worstJumpLoc}, ` +
    `discontinuities(>3.5 m/m)=${discontinuityCount}`,
);

console.log('\n3. fast-travel spawns (all 22 regions)');
for (const line of spawnReport) console.log(line);

const failed =
  badSpawns > 0 ||
  landmassWithoutTeleport > 0 ||
  badRegionWalk > 0 ||
  unreachableSites > 0 ||
  discontinuityCount > 0;
console.log(
  `\nSummary: landmasses=${majorLandmasses.length}, teleportsMissing=${landmassWithoutTeleport}, ` +
    `badSpawns=${badSpawns}, badRegionWalk=${badRegionWalk}, unreachableSites=${unreachableSites}, ` +
    `discontinuities=${discontinuityCount} -> ${failed ? 'FAIL' : 'OK'}`,
);
process.exit(failed ? 1 : 0);
