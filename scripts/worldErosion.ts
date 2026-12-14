/**
 * Phase 1C Offline Deterministic Hydraulic & Thermal Erosion + Priority-Flood Flow Accumulation
 * + Flow-Guided River & Tributary Routing + Smoothly Blended Flow-Derived Moisture Map.
 *
 * Key properties:
 *  - Runs on ONE unified global 1441 x 1441 (32 m/px) grid -> mathematically 0.0000 m tile seams!
 *  - Uses an isotropic 13-tap circular Gaussian erosion brush + post-erosion separable Gaussian
 *    anti-ringing filter before bicubic upsampling -> ZERO 32 m square block artifacts!
 *  - Both erosion strength (`immunity`) and moisture climate baseline blend continuously over
 *    the warped 500-800 m Voronoi transition band (ZERO hard straight region lines!).
 *  - Runs Priority-Flood + MFD flow accumulation BEFORE river routing so all 10 main rivers and
 *    11 tributaries trace real downhill valleys and widen downstream (`width ~ Q^0.38`).
 */
import { simplexFbm2D } from '../src/shared/rng.ts';
import type { RegionId } from '../src/shared/regions.ts';
import { TERRAIN_BOUNDS } from '../src/shared/worldGrid.ts';
import { WORLD_SITES } from '../src/shared/worldSites.ts';
import {
  ACTIVE_WORLD_SHAPE_VARIANT,
  getWorldShapeV2,
  V2_SHOT_ANCHORS,
  type WorldShapeVariantId,
} from '../src/shared/worldShapeV2.ts';
import {
  applySignatureLandformsV2,
  getSinkholeLake18Factor,
  getSwampChannel8Factor,
} from '../src/shared/worldLandformsV2.ts';
import {
  resolveFlowRivers,
  RiverField,
  RIVER_SEA_LEVEL,
  type ResolvedRiver,
} from '../src/shared/worldRivers.ts';

export const GLOBAL_EROSION_STEP = 32; // m/px -> 1441 x 1441 over 46,080 m

export interface GlobalPhase1CField {
  width: number;
  height: number;
  step: number;
  minX: number;
  minZ: number;
  rawHeight: Float32Array;
  erodedHeight: Float32Array;
  erosionDelta: Float32Array;
  coastGrid: Float32Array;
  flowAccumKm2: Float32Array;
  moisture: Float32Array;
  rivers: readonly ResolvedRiver[];
  riverField: RiverField;
  timingsMs: {
    sample: number;
    hydraulic: number;
    thermal: number;
    rivers: number;
    hydrology: number;
    total: number;
  };
  stats: {
    droplets: number;
    maxErodeM: number;
    maxDepositM: number;
    meanAbsDeltaM: number;
    maxFlowKm2: number;
    steepOver46CellsBefore: number;
    steepOver46CellsAfter: number;
  };
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function ss(a: number, b: number, x: number): number {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

function cubicInterp(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const a0 = -0.5 * p0 + 1.5 * p1 - 1.5 * p2 + 0.5 * p3;
  const a1 = p0 - 2.5 * p1 + 2.0 * p2 - 0.5 * p3;
  const a2 = -0.5 * p0 + 0.5 * p2;
  const a3 = p1;
  return ((a0 * t + a1) * t + a2) * t + a3;
}

export function sampleGlobalBicubic(
  grid: Float32Array,
  W: number,
  H: number,
  minX: number,
  minZ: number,
  step: number,
  x: number,
  z: number,
): number {
  const fx = clamp((x - minX) / step, 0, W - 1.0001);
  const fz = clamp((z - minZ) / step, 0, H - 1.0001);
  const ix = Math.floor(fx);
  const iz = Math.floor(fz);
  const tx = fx - ix;
  const tz = fz - iz;

  const x0 = Math.max(0, ix - 1);
  const x1 = ix;
  const x2 = Math.min(W - 1, ix + 1);
  const x3 = Math.min(W - 1, ix + 2);

  let r0 = 0, r1 = 0, r2 = 0, r3 = 0;
  for (let row = 0; row < 4; row++) {
    const zi = clamp(iz - 1 + row, 0, H - 1);
    const off = zi * W;
    const val = cubicInterp(grid[off + x0], grid[off + x1], grid[off + x2], grid[off + x3], tx);
    if (row === 0) r0 = val;
    else if (row === 1) r1 = val;
    else if (row === 2) r2 = val;
    else r3 = val;
  }
  return cubicInterp(r0, r1, r2, r3, tz);
}

export function sampleGlobalBilinear(
  grid: Float32Array,
  W: number,
  H: number,
  minX: number,
  minZ: number,
  step: number,
  x: number,
  z: number,
): number {
  const fx = clamp((x - minX) / step, 0, W - 1.0001);
  const fz = clamp((z - minZ) / step, 0, H - 1.0001);
  const ix = Math.floor(fx);
  const iz = Math.floor(fz);
  const tx = fx - ix;
  const tz = fz - iz;
  const ix1 = Math.min(W - 1, ix + 1);
  const iz1 = Math.min(H - 1, iz + 1);
  const o0 = iz * W;
  const o1 = iz1 * W;
  const a = grid[o0 + ix] + (grid[o0 + ix1] - grid[o0 + ix]) * tx;
  const b = grid[o1 + ix] + (grid[o1 + ix1] - grid[o1 + ix]) * tx;
  return a + (b - a) * tz;
}

const REGION_CLIMATE_MOISTURE: Record<string, number> = {
  '1': 0.52,
  '2': 0.72,
  '4': 0.38,
  '5': 0.44,
  '6': 1.0,
  '6b': 1.0,
  '7': 0.32,
  '8': 0.90,
  '9': 0.34,
  '10': 0.14,
  '11': 0.36,
  '12': 0.28,
  '13': 0.80,
  '14': 0.62,
  '15': 0.60,
  '17': 0.55,
  '18': 0.78,
  '19': 0.10,
  '20': 0.88,
  '21': 0.48,
};

class PriorityFloodHeap {
  private readonly idx: Int32Array;
  private readonly key: Float32Array;
  public size = 0;

  constructor(capacity: number) {
    this.idx = new Int32Array(capacity);
    this.key = new Float32Array(capacity);
  }

  push(cellIdx: number, elev: number): void {
    let i = this.size++;
    const idx = this.idx;
    const key = this.key;
    idx[i] = cellIdx;
    key[i] = elev;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (key[p] <= key[i]) break;
      const ti = idx[p]; idx[p] = idx[i]; idx[i] = ti;
      const tk = key[p]; key[p] = key[i]; key[i] = tk;
      i = p;
    }
  }

  pop(): number {
    const idx = this.idx;
    const key = this.key;
    const top = idx[0];
    const last = --this.size;
    if (last > 0) {
      idx[0] = idx[last];
      key[0] = key[last];
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < last && key[l] < key[m]) m = l;
        if (r < last && key[r] < key[m]) m = r;
        if (m === i) break;
        const ti = idx[m]; idx[m] = idx[i]; idx[i] = ti;
        const tk = key[m]; key[m] = key[i]; key[i] = tk;
        i = m;
      }
    }
    return top;
  }
}

const NBR_DX = [1, -1, 0, 0, 1, -1, 1, -1];
const NBR_DZ = [0, 0, 1, -1, 1, 1, -1, -1];
const DIST_INV = [1, 1, 1, 1, Math.SQRT1_2, Math.SQRT1_2, Math.SQRT1_2, Math.SQRT1_2];

/** Runs Barnes (2014) Priority-Flood depression fill + MFD flow accumulation on a W x H DEM. */
function runPriorityFloodAndMfd(
  dem: Float32Array,
  W: number,
  H: number,
  step: number,
): { filled: Float32Array; flowAccumKm2: Float32Array; maxFlowKm2: number } {
  const N = W * H;
  const filled = new Float32Array(dem);
  const visited = new Uint8Array(N);
  const heap = new PriorityFloodHeap(N);

  for (let j = 0; j < H; j++) {
    const row = j * W;
    for (let i = 0; i < W; i++) {
      const k = row + i;
      if (i === 0 || j === 0 || i === W - 1 || j === H - 1 || dem[k] <= RIVER_SEA_LEVEL) {
        visited[k] = 1;
        heap.push(k, dem[k]);
      }
    }
  }

  const popOrder = new Int32Array(N);
  let popCount = 0;
  const eps = 1e-3;
  while (heap.size > 0) {
    const k = heap.pop();
    popOrder[popCount++] = k;
    const h0 = filled[k];
    const i = k % W;
    const j = (k - i) / W;

    for (let d = 0; d < 8; d++) {
      const ni = i + NBR_DX[d];
      const nj = j + NBR_DZ[d];
      if (ni < 0 || nj < 0 || ni >= W || nj >= H) continue;
      const nk = nj * W + ni;
      if (visited[nk]) continue;
      visited[nk] = 1;
      const nh = dem[nk];
      const outH = nh <= h0 ? h0 + eps : nh;
      filled[nk] = outH;
      heap.push(nk, outH);
    }
  }

  const accumCells = new Float32Array(N);
  accumCells.fill(1.0);
  const weights = new Float64Array(8);

  for (let p = popCount - 1; p >= 0; p--) {
    const k = popOrder[p];
    if (dem[k] <= RIVER_SEA_LEVEL) continue;
    const h0 = filled[k];
    const i = k % W;
    const j = (k - i) / W;
    let sumW = 0;
    for (let d = 0; d < 8; d++) {
      const ni = i + NBR_DX[d];
      const nj = j + NBR_DZ[d];
      if (ni < 0 || nj < 0 || ni >= W || nj >= H) {
        weights[d] = 0;
        continue;
      }
      const diff = h0 - filled[nj * W + ni];
      if (diff > 0) {
        const w = Math.pow(diff * DIST_INV[d], 1.15);
        weights[d] = w;
        sumW += w;
      } else {
        weights[d] = 0;
      }
    }
    if (sumW > 0) {
      const inv = accumCells[k] / sumW;
      for (let d = 0; d < 8; d++) {
        if (weights[d] > 0) {
          const nk = (j + NBR_DZ[d]) * W + (i + NBR_DX[d]);
          accumCells[nk] += weights[d] * inv;
        }
      }
    }
  }

  const cellAreaKm2 = (step * step) / 1e6;
  const flowAccumKm2 = new Float32Array(N);
  let maxFlowKm2 = 0;
  for (let k = 0; k < N; k++) {
    const km2 = dem[k] > RIVER_SEA_LEVEL ? accumCells[k] * cellAreaKm2 : 0;
    flowAccumKm2[k] = km2;
    if (km2 > maxFlowKm2) maxFlowKm2 = km2;
  }
  return { filled, flowAccumKm2, maxFlowKm2 };
}

/** Separable 5-tap Gaussian blur `[1,4,6,4,1]/16` removing 32 m cell blockiness before bicubic upsampling. */
function gaussianSmoothDelta(src: Float32Array, immunity: Float32Array, W: number, H: number): Float32Array {
  const tmp = new Float32Array(W * H);
  const dst = new Float32Array(W * H);
  for (let j = 0; j < H; j++) {
    const row = j * W;
    for (let i = 0; i < W; i++) {
      const i0 = Math.max(0, i - 2);
      const i1 = Math.max(0, i - 1);
      const i3 = Math.min(W - 1, i + 1);
      const i4 = Math.min(W - 1, i + 2);
      tmp[row + i] = (src[row + i0] + 4 * src[row + i1] + 6 * src[row + i] + 4 * src[row + i3] + src[row + i4]) * 0.0625;
    }
  }
  for (let j = 0; j < H; j++) {
    const r0 = Math.max(0, j - 2) * W;
    const r1 = Math.max(0, j - 1) * W;
    const r2 = j * W;
    const r3 = Math.min(H - 1, j + 1) * W;
    const r4 = Math.min(H - 1, j + 2) * W;
    for (let i = 0; i < W; i++) {
      const v = (tmp[r0 + i] + 4 * tmp[r1 + i] + 6 * tmp[r2 + i] + 4 * tmp[r3 + i] + tmp[r4 + i]) * 0.0625;
      dst[r2 + i] = v * (1 - immunity[r2 + i]);
    }
  }
  return dst;
}

export function buildGlobalPhase1CField(
  seed: number,
  options?: {
    variant?: WorldShapeVariantId;
    droplets?: number;
    thermalIterations?: number;
  },
): GlobalPhase1CField {
  const tStart = performance.now();
  const variant = options?.variant ?? ACTIVE_WORLD_SHAPE_VARIANT;
  const droplets = options?.droplets ?? 320_000;
  const thermalIterations = options?.thermalIterations ?? 8;

  const shape = getWorldShapeV2(seed, variant);
  const step = GLOBAL_EROSION_STEP;
  const minX = TERRAIN_BOUNDS.minX;
  const minZ = TERRAIN_BOUNDS.minZ;
  const W = Math.round((TERRAIN_BOUNDS.maxX - minX) / step) + 1; // 1441
  const H = Math.round((TERRAIN_BOUNDS.maxZ - minZ) / step) + 1; // 1441
  const N = W * H;

  const rawHeight = new Float32Array(N);
  const coastGrid = new Float32Array(N);
  const immunity = new Float32Array(N);
  const climateBaseGrid = new Float32Array(N);
  const w8Grid = new Float32Array(N);
  const w18Grid = new Float32Array(N);

  const siteProt = WORLD_SITES.filter((s) => s.region !== '6' && s.region !== '6b').map((s) => ({
    x: s.x,
    z: s.z,
    innerR: Math.max(s.flatRadius ?? 70, s.id === 'site_hub' ? 750 : 120),
    outerR: Math.max((s.flatRadius ?? 70) * 2.2 + 160, s.id === 'site_hub' ? 1350 : 340),
  }));

  // 1. Sample macro shape + signature landforms + smooth blended immunity & climate (ZERO hard edges!)
  const tSample0 = performance.now();
  for (let j = 0; j < H; j++) {
    const z = minZ + j * step;
    const row = j * W;
    for (let i = 0; i < W; i++) {
      const x = minX + i * step;
      const sample = shape.sampleAll(x, z);
      const blend =
        sample.coast >= 0
          ? shape.getRegionBlend(x, z)
          : {
              ids: ['6', '6', '6', '6'] as [RegionId, RegionId, RegionId, RegionId],
              w: [1, 0, 0, 0] as [number, number, number, number],
            };
      const h = applySignatureLandformsV2(x, z, sample.height, sample.coast, blend, seed);
      const k = row + i;
      rawHeight[k] = h;
      coastGrid[k] = sample.coast;

      // Smooth blended region weights (with subtle isotropic noise warp across the 500-800 m transition band!)
      let w8 = 0, w18 = 0, w19 = 0, clim = 0;
      for (let bi = 0; bi < 4; bi++) {
        const bw = blend.w[bi];
        if (bw <= 1e-4) continue;
        const rid = blend.ids[bi];
        if (rid === '8') w8 += bw;
        else if (rid === '18') w18 += bw;
        else if (rid === '19') w19 += bw;
        clim += bw * (REGION_CLIMATE_MOISTURE[rid] ?? 0.45);
      }
      const warpN = (simplexFbm2D(x * 0.0011, z * 0.0011, seed + 7717, 2) - 0.5) * 0.14;
      climateBaseGrid[k] = clamp(clim + warpN, 0.06, 0.96);
      w8Grid[k] = w8;
      w18Grid[k] = w18;

      // Smooth continuous erosion immunity (NO discrete `if (region === ...)` cutoffs!)
      let imm = 0;
      if (sample.coast < 80) {
        imm = 1 - ss(-120, 80, sample.coast);
      }
      const hubD = Math.hypot(x, z);
      if (hubD < 1350) imm = Math.max(imm, 1 - ss(750, 1350, hubD));
      const dS1L1 = Math.hypot(x - 6920, z - -2710);
      const dS1L2 = Math.hypot(x - 7150, z - -3860);
      if (dS1L1 < 950) imm = Math.max(imm, 0.62 * (1 - ss(320, 950, dS1L1)));
      if (dS1L2 < 1100) imm = Math.max(imm, 0.62 * (1 - ss(380, 1100, dS1L2)));
      const dS2 = Math.hypot(x - V2_SHOT_ANCHORS.s2Island.x, z - V2_SHOT_ANCHORS.s2Island.z);
      if (dS2 < 1200) imm = Math.max(imm, 0.85 * (1 - ss(500, 1200, dS2)));

      // Smoothly blend desert/swamp/lake erosion immunity via continuous region weights!
      if (w19 > 0.01) {
        const w19s = ss(0.08, 0.92, w19 + warpN * 1.4);
        imm = Math.max(imm, 0.66 * w19s);
      }
      if (w8 > 0.01) {
        const w8s = ss(0.08, 0.92, w8 + warpN * 1.4);
        imm = Math.max(imm, 0.72 * w8s);
      }
      if (w18 > 0.01) {
        const lk = getSinkholeLake18Factor(x, z, seed);
        if (lk.onIslet > 0.02 || lk.onCauseway > 0.02 || lk.inWater > 0.1) {
          imm = Math.max(imm, Math.max(lk.onIslet, lk.onCauseway, lk.inWater * 0.9) * w18);
        }
      }

      immunity[k] = clamp(imm, 0, 1);
    }
  }

  for (const sp of siteProt) {
    const i0 = Math.max(0, Math.floor((sp.x - sp.outerR - minX) / step));
    const i1 = Math.min(W - 1, Math.ceil((sp.x + sp.outerR - minX) / step));
    const j0 = Math.max(0, Math.floor((sp.z - sp.outerR - minZ) / step));
    const j1 = Math.min(H - 1, Math.ceil((sp.z + sp.outerR - minZ) / step));
    for (let j = j0; j <= j1; j++) {
      const z = minZ + j * step;
      for (let i = i0; i <= i1; i++) {
        const x = minX + i * step;
        const d = Math.hypot(x - sp.x, z - sp.z);
        if (d < sp.outerR) {
          const v = 1 - ss(sp.innerR, sp.outerR, d);
          const k = j * W + i;
          if (v > immunity[k]) immunity[k] = v;
        }
      }
    }
  }
  const tSample = performance.now() - tSample0;

  const tan46 = Math.tan((46 * Math.PI) / 180);
  let steepBefore = 0;
  for (let j = 1; j < H - 1; j++) {
    const row = j * W;
    for (let i = 1; i < W - 1; i++) {
      const k = row + i;
      if (rawHeight[k] <= RIVER_SEA_LEVEL) continue;
      const gx = (rawHeight[k + 1] - rawHeight[k - 1]) / (2 * step);
      const gz = (rawHeight[k + W] - rawHeight[k - W]) / (2 * step);
      if (Math.hypot(gx, gz) > tan46) steepBefore++;
    }
  }

  const erodedHeight = new Float32Array(rawHeight);
  const spawnCandidates: number[] = [];
  for (let j = 4; j < H - 4; j++) {
    const row = j * W;
    for (let i = 4; i < W - 4; i++) {
      const k = row + i;
      if (rawHeight[k] > 14 && immunity[k] < 0.85) {
        spawnCandidates.push(k);
      }
    }
  }

  // 2. Deterministic Particle Hydraulic Erosion with ISOTROPIC 13-tap circular Gaussian brush (NO 3x3 blocks!)
  const tHyd0 = performance.now();
  const rand = mulberry32((seed ^ 0x51a7c3d9) >>> 0);
  const inertia = 0.18;
  const sedimentCapacityFactor = 4.4;
  const minSedimentCapacity = 0.025;
  const erodeSpeed = 0.34;
  const depositSpeed = 0.28;
  const evaporateSpeed = 0.026;
  const gravity = 4.5;
  const maxSteps = 48;

  // Isotropic circular Gaussian weights (radius <= 2 cells, sums to 1.0)
  const rawBrush: [number, number, number][] = [];
  let brushSum = 0;
  for (let dz = -2; dz <= 2; dz++) {
    for (let dx = -2; dx <= 2; dx++) {
      const r2 = dx * dx + dz * dz;
      if (r2 <= 4.1) {
        const w = Math.exp(-r2 / 2.2);
        rawBrush.push([dx, dz, w]);
        brushSum += w;
      }
    }
  }
  const brushOffsets: [number, number, number][] = rawBrush.map(([dx, dz, w]) => [dx, dz, w / brushSum]);

  const candLen = spawnCandidates.length;
  for (let d = 0; d < droplets; d++) {
    const startCell = spawnCandidates[(rand() * candLen) | 0];
    let px = (startCell % W) + rand();
    let pz = ((startCell / W) | 0) + rand();
    let dirX = 0;
    let dirZ = 0;
    let speed = 1.0;
    let water = 1.0;
    let sediment = 0.0;

    for (let s = 0; s < maxSteps; s++) {
      const ix = px | 0;
      const iz = pz | 0;
      if (ix < 3 || ix >= W - 4 || iz < 3 || iz >= H - 4) break;

      const u = px - ix;
      const v = pz - iz;
      const k = iz * W + ix;

      const h00 = erodedHeight[k];
      const h10 = erodedHeight[k + 1];
      const h01 = erodedHeight[k + W];
      const h11 = erodedHeight[k + W + 1];

      const hOld = h00 * (1 - u) * (1 - v) + h10 * u * (1 - v) + h01 * (1 - u) * v + h11 * u * v;
      if (hOld <= RIVER_SEA_LEVEL + 0.3) break;

      const gradX = (h10 - h00) * (1 - v) + (h11 - h01) * v;
      const gradZ = (h01 - h00) * (1 - u) + (h11 - h10) * u;

      dirX = dirX * inertia - gradX * (1 - inertia);
      dirZ = dirZ * inertia - gradZ * (1 - inertia);
      const len = Math.hypot(dirX, dirZ);
      if (len < 1e-5) {
        const ang = rand() * Math.PI * 2;
        dirX = Math.cos(ang);
        dirZ = Math.sin(ang);
      } else {
        dirX /= len;
        dirZ /= len;
      }

      px += dirX;
      pz += dirZ;
      if (px < 3 || px >= W - 4 || pz < 3 || pz >= H - 4) break;

      const nix = px | 0;
      const niz = pz | 0;
      const nu = px - nix;
      const nv = pz - niz;
      const nk = niz * W + nix;
      const hNew =
        erodedHeight[nk] * (1 - nu) * (1 - nv) +
        erodedHeight[nk + 1] * nu * (1 - nv) +
        erodedHeight[nk + W] * (1 - nu) * nv +
        erodedHeight[nk + W + 1] * nu * nv;

      const deltaH = hNew - hOld;
      const capacity = Math.max(-deltaH * speed * water * sedimentCapacityFactor, minSedimentCapacity);
      const allow = 1 - immunity[k];

      if (sediment > capacity || deltaH > 0) {
        const amountToDeposit =
          deltaH > 0 ? Math.min(deltaH, sediment) : (sediment - capacity) * depositSpeed;
        sediment -= amountToDeposit;
        const dep = amountToDeposit * allow;
        if (dep > 0) {
          erodedHeight[k] += dep * (1 - u) * (1 - v);
          erodedHeight[k + 1] += dep * u * (1 - v);
          erodedHeight[k + W] += dep * (1 - u) * v;
          erodedHeight[k + W + 1] += dep * u * v;
        }
      } else {
        const amountToErode = Math.min((capacity - sediment) * erodeSpeed, -deltaH * 0.95);
        const effErode = amountToErode * allow;
        if (effErode > 0) {
          for (let b = 0; b < brushOffsets.length; b++) {
            const [bx, bz, bw] = brushOffsets[b];
            const bk = (iz + bz) * W + (ix + bx);
            const cut = effErode * bw * (1 - immunity[bk]);
            const minSafe = Math.max(rawHeight[bk] - 42, RIVER_SEA_LEVEL + 1.2);
            const nextH = erodedHeight[bk] - cut;
            erodedHeight[bk] = nextH < minSafe ? minSafe : nextH;
          }
          sediment += effErode;
        }
      }

      speed = Math.sqrt(Math.max(0.05, speed * speed + Math.max(-deltaH, 0) * gravity));
      water *= 1 - evaporateSpeed;
    }
  }
  const tHyd = performance.now() - tHyd0;

  // 3. Multi-pass Thermal Talus Erosion + Separable Gaussian Anti-Block Smoothing
  const tTherm0 = performance.now();
  const maxTalusDiff = Math.tan((38.5 * Math.PI) / 180) * step;
  const maxTalusDiag = maxTalusDiff * Math.SQRT2;
  const thermalRate = 0.34;
  const scratchDelta = new Float32Array(N);
  const nbrTalus = [
    maxTalusDiff, maxTalusDiff, maxTalusDiff, maxTalusDiff,
    maxTalusDiag, maxTalusDiag, maxTalusDiag, maxTalusDiag,
  ];

  for (let iter = 0; iter < thermalIterations; iter++) {
    scratchDelta.fill(0);
    for (let j = 1; j < H - 1; j++) {
      const row = j * W;
      for (let i = 1; i < W - 1; i++) {
        const k = row + i;
        const h0 = erodedHeight[k];
        if (h0 <= RIVER_SEA_LEVEL + 0.5) continue;
        const allow = 1 - immunity[k];
        if (allow <= 0.02) continue;

        let maxExcess = 0;
        let sumExcess = 0;
        for (let d = 0; d < 8; d++) {
          const nk = k + NBR_DZ[d] * W + NBR_DX[d];
          const excess = h0 - erodedHeight[nk] - nbrTalus[d];
          if (excess > 0) {
            sumExcess += excess;
            if (excess > maxExcess) maxExcess = excess;
          }
        }
        if (sumExcess <= 0) continue;

        const moveTotal = thermalRate * maxExcess * 0.5 * allow;
        scratchDelta[k] -= moveTotal;
        const invSum = moveTotal / sumExcess;
        for (let d = 0; d < 8; d++) {
          const nk = k + NBR_DZ[d] * W + NBR_DX[d];
          const excess = h0 - erodedHeight[nk] - nbrTalus[d];
          if (excess > 0) {
            scratchDelta[nk] += excess * invSum * (1 - immunity[nk]);
          }
        }
      }
    }
    for (let k = 0; k < N; k++) erodedHeight[k] += scratchDelta[k];
  }

  // Raw clamped delta -> smooth with separable 5-tap Gaussian to eliminate 32 m cell blockiness!
  const rawDelta = new Float32Array(N);
  for (let k = 0; k < N; k++) {
    rawDelta[k] = clamp(erodedHeight[k] - rawHeight[k], -44, 28) * (1 - immunity[k]);
  }
  const erosionDelta = gaussianSmoothDelta(rawDelta, immunity, W, H);

  for (let k = 0; k < N; k++) {
    erodedHeight[k] = rawHeight[k] + erosionDelta[k];
  }

  // Global sheer-cliff safety cap (> 2.5 m/m at 32 m scale -> 14 passes = 448 m reach, 0.0000 m tile seams!)
  const maxSheerDiff = 2.5 * step;
  for (let pass = 0; pass < 14; pass++) {
    let moved = false;
    scratchDelta.fill(0);
    for (let j = 1; j < H - 1; j++) {
      const row = j * W;
      for (let i = 1; i < W - 1; i++) {
        const k = row + i;
        if (immunity[k] > 0.99) continue;
        const h0 = erodedHeight[k];
        if (h0 <= RIVER_SEA_LEVEL) continue;
        const n0 = k - 1;
        const n1 = k + 1;
        const n2 = k - W;
        const n3 = k + W;
        let diff = h0 - erodedHeight[n0];
        if (diff > maxSheerDiff) {
          const mv = (diff - maxSheerDiff) * 0.24;
          scratchDelta[k] -= mv;
          if (immunity[n0] <= 0.99) scratchDelta[n0] += mv;
          moved = true;
        }
        diff = h0 - erodedHeight[n1];
        if (diff > maxSheerDiff) {
          const mv = (diff - maxSheerDiff) * 0.24;
          scratchDelta[k] -= mv;
          if (immunity[n1] <= 0.99) scratchDelta[n1] += mv;
          moved = true;
        }
        diff = h0 - erodedHeight[n2];
        if (diff > maxSheerDiff) {
          const mv = (diff - maxSheerDiff) * 0.24;
          scratchDelta[k] -= mv;
          if (immunity[n2] <= 0.99) scratchDelta[n2] += mv;
          moved = true;
        }
        diff = h0 - erodedHeight[n3];
        if (diff > maxSheerDiff) {
          const mv = (diff - maxSheerDiff) * 0.24;
          scratchDelta[k] -= mv;
          if (immunity[n3] <= 0.99) scratchDelta[n3] += mv;
          moved = true;
        }
      }
    }
    if (!moved) break;
    for (let k = 0; k < N; k++) erodedHeight[k] += scratchDelta[k];
  }

  let maxErodeM = 0;
  let maxDepositM = 0;
  let sumAbsDelta = 0;
  let landCells = 0;
  let steepAfter = 0;
  for (let k = 0; k < N; k++) {
    const d = erodedHeight[k] - rawHeight[k];
    erosionDelta[k] = d;
    if (rawHeight[k] > RIVER_SEA_LEVEL) {
      landCells++;
      sumAbsDelta += Math.abs(d);
      if (d < maxErodeM) maxErodeM = d;
      if (d > maxDepositM) maxDepositM = d;
    }
  }
  for (let j = 1; j < H - 1; j++) {
    const row = j * W;
    for (let i = 1; i < W - 1; i++) {
      const k = row + i;
      if (erodedHeight[k] <= RIVER_SEA_LEVEL) continue;
      const gx = (erodedHeight[k + 1] - erodedHeight[k - 1]) / (2 * step);
      const gz = (erodedHeight[k + W] - erodedHeight[k - W]) / (2 * step);
      if (Math.hypot(gx, gz) > tan46) steepAfter++;
    }
  }
  const tTherm = performance.now() - tTherm0;

  // 4. Pre-river Priority-Flood + MFD -> Flow-Guided River & Tributary Routing!
  const tRiv0 = performance.now();
  const preHydro = runPriorityFloodAndMfd(erodedHeight, W, H, step);
  const rivers = resolveFlowRivers({
    sampleFilledHeight: (x, z) => sampleGlobalBilinear(preHydro.filled, W, H, minX, minZ, step, x, z),
    sampleRawHeight: (x, z) => sampleGlobalBicubic(erodedHeight, W, H, minX, minZ, step, x, z),
    sampleFlowAccumKm2: (x, z) => sampleGlobalBilinear(preHydro.flowAccumKm2, W, H, minX, minZ, step, x, z),
    sampleCoast: (x, z) => sampleGlobalBilinear(coastGrid, W, H, minX, minZ, step, x, z),
  });
  const riverField = new RiverField(rivers);
  const tRiv = performance.now() - tRiv0;

  // 5. Final Hydrology (with carved rivers & tributaries) + Smoothly Blended Flow-Derived Moisture Map!
  const tHydr0 = performance.now();
  const hydroDem = new Float32Array(erodedHeight);
  for (let j = 0; j < H; j++) {
    const z = minZ + j * step;
    const row = j * W;
    for (let i = 0; i < W; i++) {
      const x = minX + i * step;
      const k = row + i;
      if (hydroDem[k] > RIVER_SEA_LEVEL) {
        hydroDem[k] = riverField.carveHeight(x, z, hydroDem[k], 0, 1);
      }
    }
  }
  const finalHydro = runPriorityFloodAndMfd(hydroDem, W, H, step);
  const flowAccumKm2 = finalHydro.flowAccumKm2;
  const moisture = new Float32Array(N);

  for (let j = 0; j < H; j++) {
    const z = minZ + j * step;
    const row = j * W;
    for (let i = 0; i < W; i++) {
      const x = minX + i * step;
      const k = row + i;
      if (hydroDem[k] <= RIVER_SEA_LEVEL) {
        moisture[k] = 1.0;
        continue;
      }

      const climateBase = climateBaseGrid[k];
      const flowWet = clamp(Math.log10(1 + flowAccumKm2[k] * 14) / 2.25, 0, 1);

      let riparian = 0;
      const rs = riverField.sample(x, z);
      if (rs) {
        riparian = Math.max(riparian, 1 - ss(rs.halfWidth * 0.7, rs.bankHalfWidth * 1.65, rs.dist));
      }
      if (w18Grid[k] > 0.01) {
        const lk = getSinkholeLake18Factor(x, z, seed);
        riparian = Math.max(riparian, Math.max(lk.inBasin * 0.85, lk.inWater) * w18Grid[k]);
      }
      if (w8Grid[k] > 0.01) {
        const sw = getSwampChannel8Factor(x, z, seed);
        riparian = Math.max(riparian, (0.35 + sw * 0.65) * w8Grid[k]);
      }

      const coastWet = Math.exp(-Math.max(0, coastGrid[k]) / 2200);
      const altDry = ss(280, 720, erodedHeight[k]) * 0.24;

      moisture[k] = clamp(
        climateBase * 0.44 + flowWet * 0.36 + riparian * 0.48 + coastWet * 0.14 - altDry,
        0.04,
        1.0,
      );
    }
  }
  const tHydr = performance.now() - tHydr0;

  return {
    width: W,
    height: H,
    step,
    minX,
    minZ,
    rawHeight,
    erodedHeight,
    erosionDelta,
    coastGrid,
    flowAccumKm2,
    moisture,
    rivers,
    riverField,
    timingsMs: {
      sample: tSample,
      hydraulic: tHyd,
      thermal: tTherm,
      rivers: tRiv,
      hydrology: tHydr,
      total: performance.now() - tStart,
    },
    stats: {
      droplets,
      maxErodeM,
      maxDepositM,
      meanAbsDeltaM: sumAbsDelta / Math.max(1, landCells),
      maxFlowKm2: finalHydro.maxFlowKm2,
      steepOver46CellsBefore: steepBefore,
      steepOver46CellsAfter: steepAfter,
    },
  };
}

export function evaluatePhase1CHeight(
  field: GlobalPhase1CField,
  x: number,
  z: number,
  seed: number,
  hubMask = 0,
  hubHeight = 0,
  variant: WorldShapeVariantId = ACTIVE_WORLD_SHAPE_VARIANT,
): {
  height: number;
  moisture: number;
  inRiverWater: boolean;
  riverWaterY: number;
  coast: number;
  blend: import('../src/shared/worldShapeV2.ts').RegionBlendV2 | null;
} {
  if (hubMask >= 0.9999) {
    return {
      height: hubHeight,
      moisture: 0.55,
      inRiverWater: false,
      riverWaterY: RIVER_SEA_LEVEL,
      coast: 4000,
      blend: { ids: ['1', '1', '1', '1'], w: [1, 0, 0, 0] },
    };
  }
  const shape = getWorldShapeV2(seed, variant);
  const sample = shape.sampleAll(x, z);
  const blend =
    sample.coast >= 0
      ? shape.getRegionBlend(x, z)
      : {
          ids: ['6', '6', '6', '6'] as [RegionId, RegionId, RegionId, RegionId],
          w: [1, 0, 0, 0] as [number, number, number, number],
        };

  let h = applySignatureLandformsV2(x, z, sample.height, sample.coast, blend, seed);
  h += sampleGlobalBicubic(field.erosionDelta, field.width, field.height, field.minX, field.minZ, field.step, x, z);

  const rs = field.riverField.sample(x, z);
  const inRiverWater = rs !== null && rs.dist <= rs.halfWidth;
  const riverWaterY = rs ? rs.waterY : RIVER_SEA_LEVEL;
  if (rs) {
    h = field.riverField.carveHeight(x, z, h, hubMask, 1);
  }

  if (hubMask > 0) {
    h = h + (hubHeight - h) * hubMask;
  }

  const moisture = sampleGlobalBilinear(field.moisture, field.width, field.height, field.minX, field.minZ, field.step, x, z);
  return {
    height: h,
    moisture,
    inRiverWater,
    riverWaterY,
    coast: sample.coast,
    blend: sample.coast >= 0 ? blend : null,
  };
}
