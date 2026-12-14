/**
 * Phase 1C terrain baker (`npm run build:terrain`):
 * Bakes the approved Phase 1C world (WORLD_SCALE = 7.68, 46.08 x 46.08 km fragmented archipelago,
 * per-region signature landforms, deterministic 4x hydraulic + thermal erosion = 1,280,000 droplets,
 * flow-routed rivers + tributaries, and flow-derived moisture) into Option C format:
 *   - 8 m tiles (`12 x 12 = 144` tiles of `3840 x 3840 m`, row-delta Uint16 height + Uint8 region + Uint8 moisture, gzipped)
 *   - 32 m macro map (`1441 x 1441` vertices covering TERRAIN_BOUNDS, gzipped)
 *   - `rivers.json` (resolved monotonic spline rivers + tributaries carved analytically on top of the 8 m grid!)
 *   - `manifest.json` (including precomputed Phase 1C analytic site pad heights & riversFile)
 *
 * Uses tile-scoped spatial AABB culling (`WorldShapeV2.createTileSampler` + `filterLandformSiteGuards`)
 * and multi-core `worker_threads` sharing read-only `SharedArrayBuffer` erosion/moisture grids.
 * Output directory: `public/data/terrain/` (override with `--out=<dir>`).
 * NEVER reads previously baked tiles!
 */
import { existsSync, mkdirSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { join, resolve } from 'node:path';
import { Worker } from 'node:worker_threads';
import { gzipSync } from 'node:zlib';
import { DEFAULT_SEED } from '../src/shared/constants.ts';
import { REGION_LIST, type RegionId } from '../src/shared/regions.ts';
import { TERRAIN_BOUNDS, WORLD_SCALE } from '../src/shared/worldGrid.ts';
import { WORLD_SITES } from '../src/shared/worldSites.ts';
import { getWorldShapeV2 } from '../src/shared/worldShapeV2.ts';
import { applySignatureLandformsV2 } from '../src/shared/worldLandformsV2.ts';
import { verifyRiverMonotonicity } from '../src/shared/worldRivers.ts';
import { getHubTerrainHeight, getTerrainHeight } from '../src/shared/terrainMath.ts';
import {
  encodeTerrainGrid,
  quantizeHeight,
  terrainData,
  type TerrainManifest,
} from '../src/shared/worldTerrainData.ts';
import {
  buildGlobalPhase1CField,
  sampleGlobalBicubic,
  type GlobalPhase1CField,
} from './worldErosion.ts';
import { loadBakedTerrainNode } from './terrainNodeLoader.ts';
import type { TileJob, TileJobResult } from './buildTerrainWorker.ts';

const SEED = DEFAULT_SEED;
const TILE_METERS = 3840; // 16 x 16 terrain chunks (240 m) -> 480 cells @ 8 m
const TILE_STEP = 8;
const MACRO_STEP = 32;
const MIN_HEIGHT = -160;
const MAX_HEIGHT = 1280; // 16-bit quantization step = 1440 / 65535 = 0.02197 m (2.2 cm)
const DROPLETS_4X = 1_280_000;
const THERMAL_ITERS = 8;

const REGION_PALETTE: RegionId[] = REGION_LIST.map((r) => r.id);
const REGION_TO_IDX = new Map<RegionId, number>(REGION_PALETTE.map((id, i) => [id, i]));

async function runTileWorkers(
  field: GlobalPhase1CField,
  jobs: TileJob[],
  outDir: string,
  workerCount: number,
): Promise<{ totalRaw: number; totalGz: number; minH: number; maxH: number }> {
  const erosionSab = new SharedArrayBuffer(field.erosionDelta.byteLength);
  new Float32Array(erosionSab).set(field.erosionDelta);
  const moistureSab = new SharedArrayBuffer(field.moisture.byteLength);
  new Float32Array(moistureSab).set(field.moisture);

  const workerScript = resolve(import.meta.dirname, 'buildTerrainWorker.ts');
  const count = Math.max(1, Math.min(workerCount, jobs.length));
  const queue = jobs.slice();
  let completed = 0;
  let totalRaw = 0;
  let totalGz = 0;
  let minH = Infinity;
  let maxH = -Infinity;
  const tStart = performance.now();

  await new Promise<void>((resolveAll, rejectAll) => {
    let activeWorkers = count;
    let failed = false;

    for (let w = 0; w < count; w++) {
      const worker = new Worker(workerScript, {
        execArgv: process.execArgv,
        workerData: {
          seed: SEED,
          outDir,
          minHeight: MIN_HEIGHT,
          maxHeight: MAX_HEIGHT,
          fieldWidth: field.width,
          fieldHeight: field.height,
          fieldMinX: field.minX,
          fieldMinZ: field.minZ,
          fieldStep: field.step,
          erosionSab,
          moistureSab,
        },
      });

      const dispatch = (): void => {
        if (failed) return;
        const next = queue.shift();
        if (next) {
          worker.postMessage(next);
        } else {
          worker.postMessage('exit');
        }
      };

      worker.on('message', (res: TileJobResult) => {
        completed++;
        totalRaw += res.rawBytes;
        totalGz += res.gzBytes;
        if (res.minSampled < minH) minH = res.minSampled;
        if (res.maxSampled > maxH) maxH = res.maxSampled;
        if (completed % 24 === 0 || completed === jobs.length) {
          console.log(
            `[Phase 1C Bake] Tiles progress: ${completed}/${jobs.length} ` +
              `(${((performance.now() - tStart) / 1000).toFixed(1)} s elapsed, last=${res.tileName} ${res.ms.toFixed(0)}ms)`,
          );
        }
        dispatch();
      });

      worker.on('error', (err) => {
        if (!failed) {
          failed = true;
          rejectAll(err);
        }
      });

      worker.on('exit', (code) => {
        if (code !== 0 && !failed) {
          failed = true;
          rejectAll(new Error(`Tile worker exited with code ${code}`));
          return;
        }
        activeWorkers--;
        if (activeWorkers === 0 && !failed) {
          resolveAll();
        }
      });

      dispatch();
    }
  });

  return { totalRaw, totalGz, minH, maxH };
}

async function main(): Promise<void> {
  const onlyArg = process.argv.find((a) => a.startsWith('--only-tiles='));
  const onlySet = onlyArg ? new Set(onlyArg.slice('--only-tiles='.length).split(',')) : null;
  const outArg = process.argv.find((a) => a.startsWith('--out='));
  const outDir = resolve(outArg ? outArg.slice('--out='.length) : 'public/data/terrain');
  const workersArg = process.argv.find((a) => a.startsWith('--workers='));
  const workerCount = workersArg ? Number(workersArg.slice('--workers='.length)) : Math.max(1, Math.min(7, cpus().length - 1));

  // Strictly ensure generator NEVER reads previously baked tiles!
  terrainData.reset();
  mkdirSync(outDir, { recursive: true });
  if (!onlySet && existsSync(outDir)) {
    for (const f of readdirSync(outDir)) {
      if (f.endsWith('.atrn') || f === 'manifest.json' || f === 'rivers.json') {
        unlinkSync(join(outDir, f));
      }
    }
  }

  const t0 = performance.now();
  const { minX, maxX, minZ, maxZ } = TERRAIN_BOUNDS;
  const spanX = maxX - minX;
  const spanZ = maxZ - minZ;
  const tileCols = Math.ceil(spanX / TILE_METERS);
  const tileRows = Math.ceil(spanZ / TILE_METERS);

  console.log(
    `[Phase 1C Bake] Starting 4x erosion (${DROPLETS_4X.toLocaleString()} droplets, ${THERMAL_ITERS} thermal passes, ${workerCount} tile workers) ` +
      `for Aurelia ${spanX / 1000}x${spanZ / 1000} km (WORLD_SCALE=${WORLD_SCALE}, seed=${SEED})...`,
  );

  // 1. Run global 1441 x 1441 (32 m/px) seamless erosion + flow-routed rivers + moisture
  const field = buildGlobalPhase1CField(SEED, { droplets: DROPLETS_4X, thermalIterations: THERMAL_ITERS });
  const mono = verifyRiverMonotonicity(field.rivers);
  console.log(
    `[Phase 1C Bake] Global 4x erosion + hydrology done in ${(field.timingsMs.total / 1000).toFixed(2)} s ` +
      `(maxErode=${field.stats.maxErodeM.toFixed(1)}m, maxDep=+${field.stats.maxDepositM.toFixed(1)}m, ` +
      `mean|d|=${field.stats.meanAbsDeltaM.toFixed(2)}m, steep>46: ${field.stats.steepOver46CellsBefore} -> ${field.stats.steepOver46CellsAfter})`,
  );
  console.log(
    `[Phase 1C Bake] Rivers: ${mono.mainCount} main + ${mono.tributaryCount} tributaries = ${field.rivers.length} splines ` +
      `(uphillSegments=${mono.uphillSegments}, maxUphill=${mono.maxUphillMeters.toFixed(4)}m, minWaterW=${mono.minWaterWidthM.toFixed(1)}m)`,
  );
  if (!mono.ok) {
    console.error('FAIL: River monotonicity violated!');
    process.exit(1);
  }

  // Write rivers.json
  const riversJson = JSON.stringify(field.rivers);
  writeFileSync(join(outDir, 'rivers.json'), riversJson);
  const riversBytes = Buffer.byteLength(riversJson);

  // 2. Encode 32 m macro map directly from the already-computed global 1441 x 1441 arrays!
  const tMacro0 = performance.now();
  const macroW = field.width;
  const macroH = field.height;
  const shape = getWorldShapeV2(SEED);
  const macroHeights = new Uint16Array(macroW * macroH);
  const macroRegions = new Uint8Array(macroW * macroH);
  const macroMoisture = new Uint8Array(macroW * macroH);
  let minH = Infinity;
  let maxH = -Infinity;

  for (let r = 0; r < macroH; r++) {
    const z = minZ + r * MACRO_STEP;
    const rowBase = r * macroW;
    for (let c = 0; c < macroW; c++) {
      const x = minX + c * MACRO_STEP;
      const k = rowBase + c;
      const h = field.erodedHeight[k];
      if (h < minH) minH = h;
      if (h > maxH) maxH = h;
      macroHeights[k] = quantizeHeight(h, MIN_HEIGHT, MAX_HEIGHT);
      // Reuse already-computed field.coastGrid[k] instead of calling getCoastDistance a second time!
      const reg = field.coastGrid[k] >= 0 ? shape.getDominantLandRegion(x, z) : shape.getSeaRegionAt(x, z);
      macroRegions[k] = reg ? (REGION_TO_IDX.get(reg) ?? 255) : 255;
      macroMoisture[k] = Math.max(0, Math.min(255, Math.round(field.moisture[k] * 255)));
    }
  }
  const macroRaw = encodeTerrainGrid({
    width: macroW,
    height: macroH,
    stepMeters: MACRO_STEP,
    heights: macroHeights,
    regionIndices: macroRegions,
    moisture: macroMoisture,
  });
  const macroGz = gzipSync(macroRaw, { level: 6 });
  writeFileSync(join(outDir, 'macro.atrn'), macroGz);
  console.log(
    `[Phase 1C Bake] Macro ${macroW}x${macroH} @ ${MACRO_STEP}m: ${(macroGz.byteLength / 1024).toFixed(1)} KB gz ` +
      `(raw ${(macroRaw.byteLength / 1024 / 1024).toFixed(2)} MB) in ${((performance.now() - tMacro0) / 1000).toFixed(2)} s`,
  );

  // 3. Bake 12 x 12 = 144 tiles @ 8 m/px in parallel across worker threads!
  const tTiles0 = performance.now();
  const jobs: TileJob[] = [];
  for (let tz = 0; tz < tileRows; tz++) {
    const z0 = minZ + tz * TILE_METERS;
    const z1 = Math.min(maxZ, z0 + TILE_METERS);
    const th = Math.round((z1 - z0) / TILE_STEP) + 1;
    for (let tx = 0; tx < tileCols; tx++) {
      const tileName = `t_${tx}_${tz}`;
      if (onlySet && !onlySet.has(tileName)) continue;
      const x0 = minX + tx * TILE_METERS;
      const x1 = Math.min(maxX, x0 + TILE_METERS);
      const tw = Math.round((x1 - x0) / TILE_STEP) + 1;
      jobs.push({ tileName, originX: x0, originZ: z0, width: tw, height: th, stepMeters: TILE_STEP });
    }
  }
  const tileRes = await runTileWorkers(field, jobs, outDir, workerCount);
  if (tileRes.minH < minH) minH = tileRes.minH;
  if (tileRes.maxH > maxH) maxH = tileRes.maxH;
  const totalTileRaw = tileRes.totalRaw;
  const totalTileGz = tileRes.totalGz;
  const tileSec = (performance.now() - tTiles0) / 1000;

  // 4. Compute exact Phase 1C site pad target heights (using eroded + landform height!)
  const sitePadHeights: Record<string, number> = {};
  for (const s of WORLD_SITES) {
    if (!s.flatRadius) continue;
    const sample = shape.sampleAll(s.x, s.z);
    const blend =
      sample.coast >= 0
        ? shape.getRegionBlend(s.x, s.z)
        : {
            ids: ['6', '6', '6', '6'] as [RegionId, RegionId, RegionId, RegionId],
            w: [1, 0, 0, 0] as [number, number, number, number],
          };
    let h = applySignatureLandformsV2(s.x, s.z, sample.height, sample.coast, blend, SEED);
    h += sampleGlobalBicubic(field.erosionDelta, field.width, field.height, field.minX, field.minZ, field.step, s.x, s.z);
    sitePadHeights[s.id] = h + (s.flatOffset ?? 0);
  }

  const manifest: TerrainManifest = {
    version: 1,
    seed: SEED,
    worldScale: WORLD_SCALE,
    bounds: { minX, maxX, minZ, maxZ },
    minHeight: MIN_HEIGHT,
    maxHeight: MAX_HEIGHT,
    tileMeters: TILE_METERS,
    tileStep: TILE_STEP,
    macroStep: MACRO_STEP,
    tileCols,
    tileRows,
    regionPalette: REGION_PALETTE,
    macroFile: 'macro.atrn',
    tilePattern: 't_{tx}_{tz}.atrn',
    riversFile: 'rivers.json',
    sitePadHeights,
    bakedAt: new Date().toISOString(),
  };
  writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');

  const totalGzMB = (macroGz.byteLength + totalTileGz + riversBytes) / 1024 / 1024;
  console.log(
    `[Phase 1C Bake] Finished ${jobs.length} tiles in ${tileSec.toFixed(1)} s (${workerCount} workers) | Total time: ${((performance.now() - t0) / 1000).toFixed(1)} s`,
  );
  console.log(
    `[Phase 1C Bake] Disk size: ${totalGzMB.toFixed(2)} MB ` +
      `(macro ${(macroGz.byteLength / 1024).toFixed(0)} KB + ${jobs.length} tiles ${(totalTileGz / 1024 / 1024).toFixed(2)} MB + ` +
      `rivers.json ${(riversBytes / 1024).toFixed(0)} KB; raw ${(totalTileRaw / 1024 / 1024).toFixed(1)} MB) | ` +
      `height range [${minH.toFixed(1)}, ${maxH.toFixed(1)}] m`,
  );

  // 5. Round-trip reload & verification (Hub 0.0000 m + tile seam 0.0000 m!)
  const stats = loadBakedTerrainNode(outDir);
  let maxHubDiff = 0;
  for (let x = -320; x <= 320; x += 8) {
    for (let z = -470; z <= 370; z += 8) {
      maxHubDiff = Math.max(maxHubDiff, Math.abs(getTerrainHeight(x, z, SEED) - getHubTerrainHeight(x, z, SEED)));
    }
  }
  let maxSeamDiff = 0;
  for (let ti = 1; ti < tileCols; ti++) {
    const bx = minX + ti * TILE_METERS;
    for (let z = minZ + 128; z < maxZ - 128; z += 128) {
      const hL = getTerrainHeight(bx - 0.01, z, SEED);
      const hR = getTerrainHeight(bx + 0.01, z, SEED);
      maxSeamDiff = Math.max(maxSeamDiff, Math.abs(hR - hL));
    }
  }
  console.log(
    `[Phase 1C Bake] Reload verified in ${stats.totalLoadMs.toFixed(0)} ms | ` +
      `Hub max diff = ${maxHubDiff.toFixed(4)} m | Tile-border 0.02m delta = ${maxSeamDiff.toFixed(4)} m`,
  );
  if (maxHubDiff > 1e-4) {
    console.error('FAIL: Hub exactness broken!');
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Phase 1C bake failed:', err);
  process.exit(1);
});
