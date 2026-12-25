/** Samples rows of the world's height and region weights into shared memory (see `sampleWorld` in exportEngine.ts). */
import { parentPort, workerData } from 'node:worker_threads';
import { loadBakedTerrainNode } from '../../../../packages/shared/scripts/terrainNodeLoader.ts';
import { DEFAULT_SEED } from '../../../../packages/shared/src/constants.ts';
import { REGION_LIST } from '../../../../packages/shared/src/regions.ts';
import { getTerrainHeight } from '../../../../packages/shared/src/terrainMath.ts';
import { TERRAIN_BOUNDS } from '../../../../packages/shared/src/worldGrid.ts';
import { getRegionAt, getRegionBlend, getSeaRegionAt } from '../../../../packages/shared/src/worldTerrain.ts';
import { packWeights, quantize } from './frames.ts';

const { size, heights, weights } = workerData as { size: number; heights: SharedArrayBuffer; weights: SharedArrayBuffer };
loadBakedTerrainNode();
const H = new Uint16Array(heights);
const W = new Uint32Array(weights);
const index = new Map<string, number>(REGION_LIST.map((r, i) => [r.id, i]));
const step = (TERRAIN_BOUNDS.maxX - TERRAIN_BOUNDS.minX) / (size - 1);
const port = parentPort!;

port.on('message', (rows: [number, number] | null) => {
  if (!rows) {
    port.close();
    return;
  }
  for (let j = rows[0]; j < rows[1]; j++) {
    const z = TERRAIN_BOUNDS.minZ + j * step;
    for (let i = 0; i < size; i++) {
      const x = TERRAIN_BOUNDS.minX + i * step;
      H[j * size + i] = quantize(getTerrainHeight(x, z, DEFAULT_SEED));
      // the blend only knows the continent: islands and the sea have their own lookup
      const id = getRegionAt(x, z, DEFAULT_SEED) ?? getSeaRegionAt(x, z);
      if (id === '6' || id === '6b' || id === '14') {
        W[j * size + i] = packWeights([index.get(id)!, 0, 0], [1, 0, 0]);
      } else {
        const b = getRegionBlend(x, z, DEFAULT_SEED);
        W[j * size + i] = packWeights(b.ids.map((r) => index.get(r)!), b.w);
      }
    }
  }
  port.postMessage(rows[1] - rows[0]);
});
port.postMessage(0);
