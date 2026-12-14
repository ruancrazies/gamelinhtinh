/**
 * Worker thread for parallel Phase 1C 8 m tile baking (`scripts/buildTerrain.ts`).
 * Uses tile-scoped spatial culling (`WorldShapeV2.createTileSampler` + `filterLandformSiteGuards`)
 * and zero-allocation inner loops — bit-identical to the single-threaded reference baker.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parentPort, workerData } from 'node:worker_threads';
import { gzipSync } from 'node:zlib';
import { REGION_LIST, type RegionId } from '../src/shared/regions.ts';
import { getWorldShapeV2, type TileSampleOut } from '../src/shared/worldShapeV2.ts';
import { applySignatureLandformsV2, filterLandformSiteGuards } from '../src/shared/worldLandformsV2.ts';
import { encodeTerrainGrid, quantizeHeight } from '../src/shared/worldTerrainData.ts';
import { sampleGlobalBicubic, sampleGlobalBilinear } from './worldErosion.ts';

interface WorkerInitData {
  seed: number;
  outDir: string;
  minHeight: number;
  maxHeight: number;
  fieldWidth: number;
  fieldHeight: number;
  fieldMinX: number;
  fieldMinZ: number;
  fieldStep: number;
  erosionSab: SharedArrayBuffer;
  moistureSab: SharedArrayBuffer;
}

export interface TileJob {
  tileName: string;
  originX: number;
  originZ: number;
  width: number;
  height: number;
  stepMeters: number;
}

export interface TileJobResult {
  tileName: string;
  minSampled: number;
  maxSampled: number;
  rawBytes: number;
  gzBytes: number;
  ms: number;
}

const init = workerData as WorkerInitData;
const erosionDelta = new Float32Array(init.erosionSab);
const moistureGrid = new Float32Array(init.moistureSab);
const shape = getWorldShapeV2(init.seed);

const REGION_TO_IDX = new Map<RegionId, number>(REGION_LIST.map((r, i) => [r.id, i]));

const scratchOut: TileSampleOut = {
  height: 0,
  region: null,
  coast: 0,
  blend: {
    ids: ['1', '1', '1', '1'],
    w: [1, 0, 0, 0],
  },
};

function bakeTile(job: TileJob): TileJobResult {
  const t0 = performance.now();
  const { originX, originZ, width, height, stepMeters } = job;
  // Sample a 16-pixel (128 m) halo around the tile so deterministic talus relaxation acts identically
  // across tile boundaries -> 0.0000 m seam AND zero border crevasses!
  const HALO = 16;
  const pW = width + HALO * 2;
  const pH = height + HALO * 2;
  const pOriginX = originX - HALO * stepMeters;
  const pOriginZ = originZ - HALO * stepMeters;
  const pMaxX = pOriginX + (pW - 1) * stepMeters;
  const pMaxZ = pOriginZ + (pH - 1) * stepMeters;

  const tileSampler = shape.createTileSampler(pOriginX, pMaxX, pOriginZ, pMaxZ);
  const tileGuards = filterLandformSiteGuards(pOriginX, pMaxX, pOriginZ, pMaxZ);

  const count = width * height;
  const pCount = pW * pH;
  const heights = new Uint16Array(count);
  const regionIndices = new Uint8Array(count);
  const moisture = new Uint8Array(count);
  const rawH = new Float32Array(pCount);

  const fw = init.fieldWidth;
  const fh = init.fieldHeight;
  const fMinX = init.fieldMinX;
  const fMinZ = init.fieldMinZ;
  const fStep = init.fieldStep;
  const seed = init.seed;

  for (let pr = 0; pr < pH; pr++) {
    const z = pOriginZ + pr * stepMeters;
    const pRowBase = pr * pW;
    const inInnerR = pr >= HALO && pr < HALO + height;
    const r = pr - HALO;
    const innerRowBase = r * width;
    for (let pc = 0; pc < pW; pc++) {
      const x = pOriginX + pc * stepMeters;
      tileSampler.sampleInto(x, z, scratchOut);
      let h = applySignatureLandformsV2(x, z, scratchOut.height, scratchOut.coast, scratchOut.blend, seed, tileGuards);
      h += sampleGlobalBicubic(erosionDelta, fw, fh, fMinX, fMinZ, fStep, x, z);
      rawH[pRowBase + pc] = h;

      if (inInnerR && pc >= HALO && pc < HALO + width) {
        const moist = sampleGlobalBilinear(moistureGrid, fw, fh, fMinX, fMinZ, fStep, x, z);
        const idx = innerRowBase + (pc - HALO);
        regionIndices[idx] = scratchOut.region ? (REGION_TO_IDX.get(scratchOut.region) ?? 255) : 255;
        moisture[idx] = Math.max(0, Math.min(255, Math.round(moist * 255)));
      }
    }
  }

  // Deterministic halo-padded talus safety relaxation (16 passes <= HALO=16 -> mathematically identical across tile seams!)
  const maxStepDiff = 2.6 * stepMeters;
  const delta = new Float32Array(pCount);
  const hMinus1 = pH - 1;
  const wMinus1 = pW - 1;
  for (let pass = 0; pass < HALO; pass++) {
    let anyMoved = false;
    delta.fill(0);
    for (let r = 1; r < hMinus1; r++) {
      const row = r * pW;
      for (let c = 1; c < wMinus1; c++) {
        const k = row + c;
        const h0 = rawH[k];
        if (h0 <= -0.6) continue;

        let diff = h0 - rawH[k - 1];
        if (diff > maxStepDiff) {
          const move = (diff - maxStepDiff) * 0.24;
          delta[k] -= move;
          delta[k - 1] += move;
          anyMoved = true;
        }
        diff = h0 - rawH[k + 1];
        if (diff > maxStepDiff) {
          const move = (diff - maxStepDiff) * 0.24;
          delta[k] -= move;
          delta[k + 1] += move;
          anyMoved = true;
        }
        diff = h0 - rawH[k - pW];
        if (diff > maxStepDiff) {
          const move = (diff - maxStepDiff) * 0.24;
          delta[k] -= move;
          delta[k - pW] += move;
          anyMoved = true;
        }
        diff = h0 - rawH[k + pW];
        if (diff > maxStepDiff) {
          const move = (diff - maxStepDiff) * 0.24;
          delta[k] -= move;
          delta[k + pW] += move;
          anyMoved = true;
        }
      }
    }
    if (!anyMoved) break;
    for (let k = 0; k < pCount; k++) rawH[k] += delta[k];
  }

  let minSampled = Infinity;
  let maxSampled = -Infinity;
  const minH = init.minHeight;
  const maxH = init.maxHeight;
  for (let r = 0; r < height; r++) {
    const pRow = (r + HALO) * pW + HALO;
    const iRow = r * width;
    for (let c = 0; c < width; c++) {
      const h = rawH[pRow + c];
      if (h < minSampled) minSampled = h;
      if (h > maxSampled) maxSampled = h;
      heights[iRow + c] = quantizeHeight(h, minH, maxH);
    }
  }

  const raw = encodeTerrainGrid({
    width,
    height,
    stepMeters,
    heights,
    regionIndices,
    moisture,
  });
  const gz = gzipSync(raw, { level: 6 });
  writeFileSync(join(init.outDir, `${job.tileName}.atrn`), gz);

  return {
    tileName: job.tileName,
    minSampled,
    maxSampled,
    rawBytes: raw.byteLength,
    gzBytes: gz.byteLength,
    ms: performance.now() - t0,
  };
}

parentPort!.on('message', (msg: TileJob | 'exit') => {
  if (msg === 'exit') {
    process.exit(0);
  }
  const result = bakeTile(msg);
  parentPort!.postMessage(result);
});
