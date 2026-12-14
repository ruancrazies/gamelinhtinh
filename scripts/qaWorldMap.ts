/**
 * Renders a top-down map of the world heightfield (hill-shaded, region-tinted) to a PPM so the macro layout
 * can be checked without a GPU. Usage: tsx scripts/qaWorldMap.ts out.ppm [metersPerPixel; default 8 x WORLD_SCALE]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DEFAULT_SEED } from '../src/shared/constants.ts';
import { getTerrainHeight } from '../src/shared/terrainMath.ts';
import { getRegionAt } from '../src/shared/worldTerrain.ts';
import { REGIONS, REGION_LIST } from '../src/shared/regions.ts';
import { TERRAIN_BOUNDS } from '../src/shared/worldGrid.ts';
import { computeAxisAlignedBorderMetric, runSyntheticBorderValidation } from './worldBorderMetrics.ts';
import { loadBakedTerrainNode } from './terrainNodeLoader.ts';

loadBakedTerrainNode();
const arg2 = process.argv[2];
const arg2IsNumber = arg2 !== undefined && /^\d+(\.\d+)?$/.test(arg2);
const out = !arg2 || arg2IsNumber ? join(tmpdir(), 'world.ppm') : arg2;
const mpp = Number((arg2IsNumber ? arg2 : process.argv[3]) ?? 16);
const seed = DEFAULT_SEED;
const { minX, maxX, minZ, maxZ } = TERRAIN_BOUNDS;
const W = Math.ceil((maxX - minX) / mpp);
const H = Math.ceil((maxZ - minZ) / mpp);

const t0 = Date.now();
const hs = new Float32Array((W + 1) * (H + 1));
for (let j = 0; j <= H; j++) for (let i = 0; i <= W; i++) hs[j * (W + 1) + i] = getTerrainHeight(minX + i * mpp, minZ + j * mpp, seed);
console.log(`sampled ${(W + 1) * (H + 1)} heights in ${Date.now() - t0} ms (${((Date.now() - t0) * 1000 / ((W + 1) * (H + 1))).toFixed(1)} µs each)`);

const buf = Buffer.alloc(W * H * 3);
let minH = Infinity, maxH = -Infinity;
for (let j = 0; j < H; j++) {
  for (let i = 0; i < W; i++) {
    const h = hs[j * (W + 1) + i];
    minH = Math.min(minH, h); maxH = Math.max(maxH, h);
    const hx = hs[j * (W + 1) + Math.min(i + 1, W)] - hs[j * (W + 1) + Math.max(i - 1, 0)];
    const hz = hs[Math.min(j + 1, H) * (W + 1) + i] - hs[Math.max(j - 1, 0) * (W + 1) + i];
    const shade = Math.max(0.35, Math.min(1.4, 1 - (hx * 0.6 + hz * 0.8) / (2 * mpp) * 2.2));
    const x = minX + i * mpp, z = minZ + j * mpp;
    let r: number, g: number, b: number;
    if (h < -0.55) {
      const dpt = Math.min(1, -h / 30);
      r = 30 - dpt * 15; g = 110 - dpt * 50; b = 190 - dpt * 60;
    } else {
      const id = getRegionAt(x, z, seed);
      const c = id ? REGIONS[id].accent : 0x888888;
      r = (c >> 16) & 255; g = (c >> 8) & 255; b = c & 255;
      const k = Math.min(1, h / 120) * 0.25;
      r = r * shade + k * 255; g = g * shade + k * 255; b = b * shade + k * 255;
    }
    const o = (j * W + i) * 3;
    buf[o] = Math.max(0, Math.min(255, r)); buf[o + 1] = Math.max(0, Math.min(255, g)); buf[o + 2] = Math.max(0, Math.min(255, b));
  }
}

// Slope & area statistics per region + land region grid for border orientation metric (±5°)
const regionIndexById = new Map<string, number>();
REGION_LIST.forEach((r, idx) => regionIndexById.set(r.id, idx));
const regionGrid = new Int16Array(W * H).fill(-1);

const stats = new Map<string, number[]>();
let totalLandSamples = 0;
for (let j = 0; j < H; j++) {
  for (let i = 0; i < W; i++) {
    const h = hs[j * (W + 1) + i];
    if (h < -0.55) continue;
    const x = minX + i * mpp, z = minZ + j * mpp;
    const id = getRegionAt(x, z, seed);
    if (!id) continue;
    regionGrid[j * W + i] = regionIndexById.get(id) ?? -1;
    totalLandSamples++;
    if (j >= 1 && j < H - 1 && i >= 1 && i < W - 1) {
      const gx = (hs[j * (W + 1) + i + 1] - hs[j * (W + 1) + i - 1]) / (2 * mpp);
      const gz = (hs[(j + 1) * (W + 1) + i] - hs[(j - 1) * (W + 1) + i]) / (2 * mpp);
      const deg = (Math.atan(Math.hypot(gx, gz)) * 180) / Math.PI;
      if (!stats.has(id)) stats.set(id, []);
      stats.get(id)!.push(deg);
    }
  }
}

const cellAreaKm2 = (mpp * mpp) / 1e6;
const totalAreaKm2 = totalLandSamples * cellAreaKm2;
console.log('region  samples   area(km²)  share%  p50°  p95°  max°  (walkable limit 40°)');
for (const [id, arr] of [...stats].sort((a, b) => Number(a[0].replace('b', '.5')) - Number(b[0].replace('b', '.5')))) {
  arr.sort((a, b) => a - b);
  const q = (p: number) => arr[Math.min(arr.length - 1, Math.floor(arr.length * p))].toFixed(1);
  const area = arr.length * cellAreaKm2;
  const share = (arr.length / Math.max(1, totalLandSamples)) * 100;
  console.log(
    `${id.padEnd(6)} ${String(arr.length).padStart(7)}  ${area.toFixed(2).padStart(9)}  ${share.toFixed(1).padStart(5)}%  ${q(0.5).padStart(4)}  ${q(0.95).padStart(4)}  ${q(0.999).padStart(4)}  ${REGIONS[id as keyof typeof REGIONS].name}`,
  );
}
console.log(`total land: ${totalLandSamples} samples (${totalAreaKm2.toFixed(2)} km²)`);

const synth = runSyntheticBorderValidation();
console.log(
  `border metric synthetic self-test (±5°): grid=${synth.gridPct.toFixed(1)}% (exp ~100%), circle=${synth.circlePct.toFixed(1)}% (exp ~11.1%), diag45=${synth.diagonalPct.toFixed(1)}% (exp ~0%) -> ${synth.passed ? 'OK' : 'FAIL'}`,
);
if (!synth.passed) {
  throw new Error('Border orientation synthetic self-test failed');
}
const border = computeAxisAlignedBorderMetric(regionGrid, W, H, mpp, { toleranceDeg: 5, windowHalfSteps: 6 });
console.log(
  `current map axis-aligned borders (±${border.toleranceDeg}°): ${border.axisAlignedPct.toFixed(1)}% ` +
    `(${(border.axisAlignedLengthMeters / 1000).toFixed(2)} / ${(border.totalBorderLengthMeters / 1000).toFixed(2)} km, ` +
    `${border.polylineCount} polylines, ${border.sampleCount} samples; Phase 1B target: < 15%)`,
);
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, Buffer.concat([Buffer.from(`P6\n${W} ${H}\n255\n`), buf]));
console.log(`wrote ${out} ${W}x${H}; height range ${minH.toFixed(1)}..${maxH.toFixed(1)}`);
