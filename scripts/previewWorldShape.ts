/**
 * Phase 1B Checkpoint Preview & Quantitative Verification Script — 4x-6x Fragmented Archipelago Edition.
 *
 * Evaluates the OLD Phase 1A analytic heightfield (19.2 x 18.5 km, WORLD_SCALE = 3.2, 4x5 grid)
 * and the NEW Phase 1B WorldShapeV2 variants (46.08 x 46.08 km, WORLD_SCALE_V2 = 7.68, fragmented
 * archipelago) strictly from pure generators (NEVER reads previously baked terrain tiles).
 *
 * Outputs:
 *   - docs/phase1b_preview/old_vs_variantA.png
 *   - docs/phase1b_preview/old_vs_variantB.png
 *   - docs/phase1b_preview/old_vs_variantC.png
 *   - docs/phase1b_preview/report.json
 *
 * Usage:
 *   tsx scripts/previewWorldShape.ts [--metrics-only] [--variants=variantA,variantB,variantC]
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { DEFAULT_SEED } from '../src/shared/constants.ts';
import { REGIONS, REGION_LIST, type RegionId } from '../src/shared/regions.ts';
import { getTerrainHeight } from '../src/shared/terrainMath.ts';
import { TERRAIN_BOUNDS, WORLD_SCALE } from '../src/shared/worldGrid.ts';
import { WORLD_SITES, streamCenterDesignZ, type WorldSite } from '../src/shared/worldSites.ts';
import {
  SEA_LEVEL,
  getAnalyticNaturalHeight,
  getAnalyticRegionAt,
  getCoastDistance,
  getHubMask,
} from '../src/shared/worldTerrain.ts';
import { terrainData } from '../src/shared/worldTerrainData.ts';
import {
  TERRAIN_BOUNDS_V2,
  V2_SHOT_ANCHORS,
  WORLD_SCALE_V2,
  WORLD_SHAPE_VARIANTS,
  WorldShapeV2,
  type WorldShapeVariantId,
} from '../src/shared/worldShapeV2.ts';
import {
  computeAxisAlignedBorderMetric,
  runSyntheticBorderValidation,
} from './worldBorderMetrics.ts';

const SURFACE_LAND_REGIONS: readonly RegionId[] = [
  '1', '2', '4', '5', '7', '8', '9', '10', '11', '12', '13', '15', '17', '18', '19', '20', '21',
];

const OLD_SHOT_ANCHORS = {
  s1Cam: { x: 2900, z: -500, groundOffset: 2.0 },
  s1Tgt: { x: 2816, z: -711, groundOffset: 36.0 },
  s2Cam: { x: 420, z: -980, groundOffset: 28.0 },
  s2Island: { x: 850, z: -2650, absY: 1100.0 },
  s3Cam: { x: -7035, z: -140, waterOffset: -58.0 },
  s3Palace: { x: -7150, z: -180 },
} as const;

interface Bounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

interface ShotAnchors {
  s1Cam: { x: number; z: number; groundOffset: number };
  s1Tgt: { x: number; z: number; groundOffset: number };
  s2Cam: { x: number; z: number; groundOffset: number };
  s2Island: { x: number; z: number; absY: number };
  s3Cam: { x: number; z: number; waterOffset: number };
  s3Palace: { x: number; z: number };
}

interface ScaledSite {
  id: string;
  region: RegionId;
  kind: WorldSite['kind'];
  label: string;
  icon: WorldSite['icon'];
  x: number;
  z: number;
  isTown: boolean;
}

interface Evaluator {
  id: string;
  label: string;
  description: string;
  scale: number;
  bounds: Bounds;
  sites: readonly ScaledSite[];
  anchors: ShotAnchors;
  pierStart: { x: number; z: number };
  pierTip: { x: number; z: number };
  fineMpp: number;
  coarseMpp: number;
  renderMpp: number;
  height(x: number, z: number): number;
  region(x: number, z: number): RegionId | null;
  dryRegionFast(x: number, z: number): RegionId | null;
}

interface SiteCheck {
  id: string;
  label: string;
  expectedRegion: RegionId;
  actualRegion: RegionId | null;
  x: number;
  z: number;
  height: number;
  slopeDeg: number;
  ok: boolean;
  issue?: string;
}

interface S1LayerReport {
  camY: number;
  visiblePeakCount: number;
  layers: { distM: number; heightM: number; elevDeg: number; rayOffsetDeg: number }[];
  hasTwoDistinctLayers: boolean;
}

interface LandmassCluster {
  id: number;
  hasHub: boolean;
  areaKm2: number;
  regions: RegionId[];
}

interface EvalMetrics {
  id: string;
  label: string;
  description: string;
  scale: number;
  boundsKm: string;
  borderFinePct: number;
  borderFineMpp: number;
  borderFineKm: number;
  borderCoarsePct: number;
  borderCoarseMpp: number;
  totalLandAreaKm2: number;
  landScaleVsOld?: number;
  areaKm2ByRegion: Record<string, number>;
  normalizedShareRatioVsOld?: Record<string, number>;
  areaOutOfRangeRegions?: string[];
  siteChecks: SiteCheck[];
  siteFailures: SiteCheck[];
  landmassCount: number;
  landmasses: LandmassCluster[];
  intraLandmassSitesWalkablePct: number;
  hubMaxDiffM: number;
  s1Layers: S1LayerReport;
  s2GroundY: number;
  s2ClearanceM: number;
  s2SkyClear: boolean;
  s3PalaceHeight: number;
  s3PalaceDepthM: number;
  s3CamSeabedY: number;
  s3Region: RegionId | null;
  coralTowersHeight: number;
  pierStartH: number;
  pierTipH: number;
  region14MaxStep4m: number;
  region14MaxSlopeDeg: number;
  region6bMaxStep4m: number;
  region6bMaxSlopeDeg: number;
  minHeight: number;
  maxHeight: number;
  regionCentroids: Record<string, { x: number; z: number }>;
}

interface MapRenderData {
  W: number;
  H: number;
  mpp: number;
  bounds: Bounds;
  rgbBase64: string;
  centroids: Record<string, { x: number; z: number }>;
  sites: readonly ScaledSite[];
  anchors: ShotAnchors;
}

function buildSitesForScale(scale: number): {
  sites: ScaledSite[];
  pierStart: { x: number; z: number };
  pierTip: { x: number; z: number };
} {
  const sites: ScaledSite[] = WORLD_SITES.map((s) => {
    if (s.id === 'site_hub') {
      return { id: s.id, region: s.region, kind: s.kind, label: s.label, icon: s.icon, x: 0, z: 0, isTown: false };
    }
    if (s.id === 'site_troll_bridge') {
      const bx = 800 * scale;
      const bz = streamCenterDesignZ(800) * scale;
      return {
        id: s.id,
        region: s.region,
        kind: s.kind,
        label: s.label,
        icon: s.icon,
        x: bx,
        z: bz - 30,
        isTown: false,
      };
    }
    return {
      id: s.id,
      region: s.region,
      kind: s.kind,
      label: s.label,
      icon: s.icon,
      x: s.dx * scale,
      z: s.dz * scale,
      isTown: s.kind === 'town',
    };
  });
  const port = sites.find((s) => s.id === 'site_east_port')!;
  return {
    sites,
    pierStart: { x: port.x + 40, z: port.z },
    pierTip: { x: port.x + 180, z: port.z },
  };
}

function makeOldEvaluator(seed: number): Evaluator {
  const { sites, pierStart, pierTip } = buildSitesForScale(WORLD_SCALE);
  return {
    id: 'old',
    label: 'Bản đồ CŨ (Phase 1A — Lưới 4×5)',
    description: 'Bản đồ gốc 19,2 × 18,5 km (WORLD_SCALE = 3,2), đất liền 204,7 km².',
    scale: WORLD_SCALE,
    bounds: TERRAIN_BOUNDS,
    sites,
    anchors: OLD_SHOT_ANCHORS,
    pierStart,
    pierTip,
    fineMpp: 8,
    coarseMpp: 32,
    renderMpp: 20,
    height: (x, z) => getTerrainHeight(x, z, seed),
    region: (x, z) => getAnalyticRegionAt(x, z, seed),
    dryRegionFast: (x, z) => {
      if (getHubMask(x, z) > 0) {
        return getTerrainHeight(x, z, seed) >= -0.55 ? '1' : null;
      }
      const coast = getCoastDistance(x, z, seed);
      if (coast < -60 && x > -3500 && x < 7400) return null;
      const h = getAnalyticNaturalHeight(x, z, seed);
      if (h < -0.55) return null;
      return getAnalyticRegionAt(x, z, seed);
    },
  };
}

function makeV2Evaluator(variant: WorldShapeVariantId, seed: number): Evaluator {
  const shape = new WorldShapeV2(variant, seed);
  const { sites, pierStart, pierTip } = buildSitesForScale(WORLD_SCALE_V2);
  return {
    id: variant,
    label: shape.config.label,
    description: shape.config.description,
    scale: WORLD_SCALE_V2,
    bounds: TERRAIN_BOUNDS_V2,
    sites,
    anchors: V2_SHOT_ANCHORS,
    pierStart,
    pierTip,
    fineMpp: 16,
    coarseMpp: 64,
    renderMpp: 48,
    height: (x, z) => {
      const m = getHubMask(x, z);
      if (m >= 1) return getTerrainHeight(x, z, seed);
      const nat = shape.getNaturalHeight(x, z);
      if (m <= 0) return nat;
      const hubH = getTerrainHeight(x, z, seed);
      return nat * (1 - m) + hubH * m;
    },
    region: (x, z) => shape.getRegionAt(x, z),
    dryRegionFast: (x, z) => {
      if (getHubMask(x, z) > 0) {
        return getTerrainHeight(x, z, seed) >= -0.55 ? '1' : null;
      }
      return shape.getDryRegionFast(x, z, -0.55);
    },
  };
}

function localSlopeDeg(ev: Evaluator, x: number, z: number, step = 8): number {
  const gx = (ev.height(x + step, z) - ev.height(x - step, z)) / (2 * step);
  const gz = (ev.height(x, z + step) - ev.height(x, z - step)) / (2 * step);
  return (Math.atan(Math.hypot(gx, gz)) * 180) / Math.PI;
}

function evaluateSites(ev: Evaluator): SiteCheck[] {
  const checks: SiteCheck[] = [];
  for (const s of ev.sites) {
    const h = ev.height(s.x, s.z);
    const actualRegion = ev.region(s.x, s.z);
    const slopeDeg = localSlopeDeg(ev, s.x, s.z, 8);
    let ok = true;
    const issues: string[] = [];

    if (s.id === 'site_dark_elf_entrance') {
      if (actualRegion !== '2') {
        ok = false;
        issues.push(`region=${actualRegion} (cần '2')`);
      }
      if (h < 0.4) {
        ok = false;
        issues.push(`ngập nước h=${h.toFixed(1)}m`);
      }
    } else if (s.id === 'site_goblin_entrance') {
      if (actualRegion !== '7') {
        ok = false;
        issues.push(`region=${actualRegion} (cần '7')`);
      }
      if (h < 0.4) {
        ok = false;
        issues.push(`ngập nước h=${h.toFixed(1)}m`);
      }
    } else if (s.id === 'site_coral_towers') {
      if (actualRegion !== '6') {
        ok = false;
        issues.push(`region=${actualRegion} (cần '6')`);
      }
      if (h > -2.0 || h < -40) {
        ok = false;
        issues.push(`độ sâu san hô bất thường h=${h.toFixed(1)}m`);
      }
    } else if (s.id === 'site_siren_rocks') {
      if (actualRegion !== '6b') {
        ok = false;
        issues.push(`region=${actualRegion} (cần '6b')`);
      }
    } else if (s.region === '14') {
      if (actualRegion !== '14') {
        ok = false;
        issues.push(`region=${actualRegion} (cần '14')`);
      }
      if (h < 2.0) {
        ok = false;
        issues.push(`ngập nước h=${h.toFixed(1)}m`);
      }
    } else {
      if (actualRegion !== s.region) {
        ok = false;
        issues.push(`region=${actualRegion} (cần '${s.region}')`);
      }
      const minDryH = s.id === 'site_hub' ? -0.2 : 0.4;
      if (h < minDryH) {
        ok = false;
        issues.push(`ngập nước h=${h.toFixed(1)}m`);
      }
    }

    checks.push({
      id: s.id,
      label: s.label,
      expectedRegion: s.region,
      actualRegion,
      x: Math.round(s.x),
      z: Math.round(s.z),
      height: Math.round(h * 10) / 10,
      slopeDeg: Math.round(slopeDeg * 10) / 10,
      ok,
      issue: issues.length > 0 ? issues.join('; ') : undefined,
    });
  }
  return checks;
}

function checkS1MountainLayers(ev: Evaluator): S1LayerReport {
  const { s1Cam, s1Tgt } = ev.anchors;
  const camGround = ev.height(s1Cam.x, s1Cam.z);
  const camY = camGround + s1Cam.groundOffset;
  const baseAngle = Math.atan2(s1Tgt.z - s1Cam.z, s1Tgt.x - s1Cam.x);

  let bestLayers: S1LayerReport['layers'] = [];

  for (const offsetDeg of [-14, -8, -3, 0, 3, 8, 14]) {
    const ang = baseAngle + (offsetDeg * Math.PI) / 180;
    const dx = Math.cos(ang);
    const dz = Math.sin(ang);

    const step = 45;
    const maxDist = 5600;
    const samples: { d: number; h: number; elev: number }[] = [];
    for (let d = 240; d <= maxDist; d += step) {
      const h = ev.height(s1Cam.x + dx * d, s1Cam.z + dz * d);
      const elev = (Math.atan2(h - camY, d) * 180) / Math.PI;
      samples.push({ d, h, elev });
    }

    const found: S1LayerReport['layers'] = [];
    let runningHorizon = -90;
    let i = 0;
    while (i < samples.length) {
      if (samples[i].elev > runningHorizon + 0.35 && samples[i].h > camGround + 90 && samples[i].d >= 900) {
        let peakIdx = i;
        while (peakIdx + 1 < samples.length && samples[peakIdx + 1].elev >= samples[peakIdx].elev - 0.12) {
          peakIdx++;
        }
        const pk = samples[peakIdx];
        const prev = found[found.length - 1];
        if (!prev || pk.d - prev.distM >= 750) {
          found.push({
            distM: pk.d,
            heightM: Math.round(pk.h * 10) / 10,
            elevDeg: Math.round(pk.elev * 100) / 100,
            rayOffsetDeg: offsetDeg,
          });
        }
        runningHorizon = Math.max(runningHorizon, pk.elev);
        i = peakIdx + 1;
      } else {
        runningHorizon = Math.max(runningHorizon, samples[i].elev);
        i++;
      }
    }

    if (found.length > bestLayers.length || (found.length === bestLayers.length && offsetDeg === 0)) {
      bestLayers = found;
    }
  }

  return {
    camY: Math.round(camY * 10) / 10,
    visiblePeakCount: bestLayers.length,
    layers: bestLayers,
    hasTwoDistinctLayers: bestLayers.length >= 2,
  };
}

function checkHubExactness(ev: Evaluator, seed: number): number {
  let maxDiff = 0;
  for (let x = -330; x <= 330; x += 22) {
    for (let z = -480; z <= 400; z += 22) {
      if (getHubMask(x, z) < 1) continue;
      const d = Math.abs(ev.height(x, z) - getTerrainHeight(x, z, seed));
      if (d > maxDiff) maxDiff = d;
    }
  }
  return maxDiff;
}

function checkDiscontinuityBox(
  ev: Evaluator,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  sampleStride: number,
): { maxStep4m: number; maxSlopeDeg: number } {
  let maxStep4m = 0;
  let maxSlopeDeg = 0;
  for (let z = minZ; z <= maxZ; z += sampleStride) {
    for (let x = minX; x <= maxX; x += sampleStride) {
      const h0 = ev.height(x, z);
      const hx = ev.height(x + 4, z);
      const hz = ev.height(x, z + 4);
      const step = Math.max(Math.abs(hx - h0), Math.abs(hz - h0));
      if (step > maxStep4m) maxStep4m = step;
      const deg = (Math.atan(Math.hypot(hx - h0, hz - h0) / 4) * 180) / Math.PI;
      if (deg > maxSlopeDeg) maxSlopeDeg = deg;
    }
  }
  return {
    maxStep4m: Math.round(maxStep4m * 100) / 100,
    maxSlopeDeg: Math.round(maxSlopeDeg * 10) / 10,
  };
}

/**
 * Finds connected walkable landmass components (slope <= 46 deg) across the archipelago
 * and checks that all dry sites sharing a sea-separated island can walk to each other.
 */
function analyzeArchipelagoWalkability(
  ev: Evaluator,
  heights: Float32Array,
  regions: Int16Array,
  W: number,
  H: number,
  mpp: number,
): { landmasses: LandmassCluster[]; intraLandmassSitesWalkablePct: number } {
  const maxTan = Math.tan((46 * Math.PI) / 180);
  const compId = new Int32Array(W * H).fill(-1);
  const queue = new Int32Array(W * H);
  const dirs = [
    [-1, 0, mpp],
    [1, 0, mpp],
    [0, -1, mpp],
    [0, 1, mpp],
    [-1, -1, mpp * Math.SQRT2],
    [1, -1, mpp * Math.SQRT2],
    [-1, 1, mpp * Math.SQRT2],
    [1, 1, mpp * Math.SQRT2],
  ] as const;

  const hubI = Math.round((0 - ev.bounds.minX) / mpp);
  const hubJ = Math.round((0 - ev.bounds.minZ) / mpp);
  const hubCell = hubJ * W + hubI;
  const cellKm2 = (mpp * mpp) / 1e6;

  let nextComp = 0;
  const clusters: LandmassCluster[] = [];

  for (let start = 0; start < W * H; start++) {
    if (compId[start] >= 0 || heights[start] < SEA_LEVEL || regions[start] < 0) continue;
    const cid = nextComp++;
    let head = 0;
    let tail = 0;
    compId[start] = cid;
    queue[tail++] = start;

    const regCounts = new Uint32Array(REGION_LIST.length);
    let hasHub = false;
    let cells = 0;

    while (head < tail) {
      const idx = queue[head++];
      if (idx === hubCell) hasHub = true;
      const rIdx = regions[idx];
      if (rIdx >= 0) regCounts[rIdx]++;
      cells++;

      const i = idx % W;
      const j = Math.floor(idx / W);
      const h0 = heights[idx];

      for (let d = 0; d < 8; d++) {
        const ni = i + dirs[d][0];
        const nj = j + dirs[d][1];
        if (ni < 0 || ni >= W || nj < 0 || nj >= H) continue;
        const nIdx = nj * W + ni;
        if (compId[nIdx] >= 0) continue;
        const nh = heights[nIdx];
        if (nh < SEA_LEVEL) continue;
        if (Math.abs(nh - h0) / dirs[d][2] > maxTan) continue;
        compId[nIdx] = cid;
        queue[tail++] = nIdx;
      }
    }

    const areaKm2 = Math.round(cells * cellKm2 * 100) / 100;
    if (areaKm2 < 4.0) continue; // ignore tiny offshore skerries
    const regs: RegionId[] = [];
    for (let rIdx = 0; rIdx < REGION_LIST.length; rIdx++) {
      if (regCounts[rIdx] * cellKm2 >= 2.0) {
        const rid = REGION_LIST[rIdx].id;
        if (SURFACE_LAND_REGIONS.includes(rid)) regs.push(rid);
      }
    }
    if (regs.length > 0) {
      clusters.push({ id: cid, hasHub, areaKm2, regions: regs });
    }
  }

  clusters.sort((a, b) => (b.hasHub ? 1 : 0) - (a.hasHub ? 1 : 0) || b.areaKm2 - a.areaKm2);

  // Check how many dry surface sites sit on a major walkable component (>= 4 km²)
  let totalDrySites = 0;
  let walkableSites = 0;
  const majorIds = new Set(clusters.map((c) => c.id));
  for (const s of ev.sites) {
    if (s.region === '6' || s.region === '6b' || s.region === '14') continue;
    totalDrySites++;
    const si = Math.max(0, Math.min(W - 1, Math.round((s.x - ev.bounds.minX) / mpp)));
    const sj = Math.max(0, Math.min(H - 1, Math.round((s.z - ev.bounds.minZ) / mpp)));
    if (majorIds.has(compId[sj * W + si])) walkableSites++;
  }

  return {
    landmasses: clusters,
    intraLandmassSitesWalkablePct: Math.round((walkableSites / Math.max(1, totalDrySites)) * 1000) / 10,
  };
}

function evaluateWorld(
  ev: Evaluator,
  seed: number,
  buildRender: boolean,
): { metrics: EvalMetrics; render?: MapRenderData } {
  const { minX, maxX, minZ, maxZ } = ev.bounds;
  const regionIndexById = new Map<string, number>();
  REGION_LIST.forEach((r, idx) => regionIndexById.set(r.id, idx));

  // 1) Fine pass (8 m/px for OLD, 16 m/px for V2) for border metric & exact area per region
  const mppFine = ev.fineMpp;
  const Wf = Math.ceil((maxX - minX) / mppFine);
  const Hf = Math.ceil((maxZ - minZ) / mppFine);
  const gridFine = new Int16Array(Wf * Hf).fill(-1);
  const counts = new Uint32Array(REGION_LIST.length);
  const sumX = new Float64Array(REGION_LIST.length);
  const sumZ = new Float64Array(REGION_LIST.length);
  let totalLand = 0;

  for (let j = 0; j < Hf; j++) {
    const z = minZ + j * mppFine;
    const row = j * Wf;
    for (let i = 0; i < Wf; i++) {
      const x = minX + i * mppFine;
      const rid = ev.dryRegionFast(x, z);
      if (!rid) continue;
      const rIdx = regionIndexById.get(rid);
      if (rIdx === undefined) continue;
      gridFine[row + i] = rIdx;
      counts[rIdx]++;
      sumX[rIdx] += x;
      sumZ[rIdx] += z;
      totalLand++;
    }
  }

  const borderFine = computeAxisAlignedBorderMetric(gridFine, Wf, Hf, mppFine, {
    toleranceDeg: 5,
    windowHalfSteps: 6,
  });

  const cellKm2 = (mppFine * mppFine) / 1e6;
  const areaKm2ByRegion: Record<string, number> = {};
  const regionCentroids: Record<string, { x: number; z: number }> = {};
  for (let idx = 0; idx < REGION_LIST.length; idx++) {
    const rid = REGION_LIST[idx].id;
    if (counts[idx] > 0) {
      areaKm2ByRegion[rid] = Math.round(counts[idx] * cellKm2 * 100) / 100;
      regionCentroids[rid] = {
        x: Math.round(sumX[idx] / counts[idx]),
        z: Math.round(sumZ[idx] / counts[idx]),
      };
    }
  }

  // 2) Coarse pass (32 m/px for OLD, 64 m/px for V2) for macro border check & archipelago walkability BFS
  const mppCoarse = ev.coarseMpp;
  const Wc = Math.ceil((maxX - minX) / mppCoarse);
  const Hc = Math.ceil((maxZ - minZ) / mppCoarse);
  const heightsC = new Float32Array(Wc * Hc);
  const gridC = new Int16Array(Wc * Hc).fill(-1);
  let minHeight = Infinity;
  let maxHeight = -Infinity;

  for (let j = 0; j < Hc; j++) {
    const z = minZ + j * mppCoarse;
    const row = j * Wc;
    for (let i = 0; i < Wc; i++) {
      const x = minX + i * mppCoarse;
      const h = ev.height(x, z);
      heightsC[row + i] = h;
      if (h < minHeight) minHeight = h;
      if (h > maxHeight) maxHeight = h;
      if (h >= -0.55) {
        const rid = ev.region(x, z);
        if (rid) gridC[row + i] = regionIndexById.get(rid) ?? -1;
      }
    }
  }

  const borderCoarse = computeAxisAlignedBorderMetric(gridC, Wc, Hc, mppCoarse, {
    toleranceDeg: 5,
    windowHalfSteps: 6,
  });

  const { landmasses, intraLandmassSitesWalkablePct } = analyzeArchipelagoWalkability(
    ev,
    heightsC,
    gridC,
    Wc,
    Hc,
    mppCoarse,
  );

  // 3) Sites, Hub, S1, S2, S3, Pier, and [14]/[6b] discontinuity checks
  const siteChecks = evaluateSites(ev);
  const siteFailures = siteChecks.filter((c) => !c.ok);
  const hubMaxDiffM = checkHubExactness(ev, seed);
  const s1Layers = checkS1MountainLayers(ev);

  const { s2Cam, s2Island, s3Cam, s3Palace } = ev.anchors;
  const s2GroundY = Math.round(ev.height(s2Island.x, s2Island.z) * 10) / 10;
  const s2ClearanceM = Math.round((s2Island.absY - s2GroundY) * 10) / 10;
  const s2CamY = ev.height(s2Cam.x, s2Cam.z) + s2Cam.groundOffset;
  let s2SkyClear = s2ClearanceM >= 450;
  for (let t = 0.25; t <= 0.95; t += 0.05) {
    const lx = s2Cam.x + (s2Island.x - s2Cam.x) * t;
    const lz = s2Cam.z + (s2Island.z - s2Cam.z) * t;
    const rayY = s2CamY + (s2Island.absY - 125 - s2CamY) * t;
    if (ev.height(lx, lz) > rayY - 40) {
      s2SkyClear = false;
      break;
    }
  }

  const s3PalaceHeight = Math.round(ev.height(s3Palace.x, s3Palace.z) * 100) / 100;
  const s3PalaceDepthM = Math.round((SEA_LEVEL - s3PalaceHeight) * 100) / 100;
  const s3CamSeabedY = Math.round(ev.height(s3Cam.x, s3Cam.z) * 100) / 100;
  const s3Region = ev.region(s3Palace.x, s3Palace.z);
  const coralSite = ev.sites.find((s) => s.id === 'site_coral_towers')!;
  const coralTowersHeight = Math.round(ev.height(coralSite.x, coralSite.z) * 100) / 100;

  const pierStartH = Math.round(ev.height(ev.pierStart.x, ev.pierStart.z) * 10) / 10;
  const pierTipH = Math.round(ev.height(ev.pierTip.x, ev.pierTip.z) * 10) / 10;

  const sc = ev.scale / WORLD_SCALE;
  const disc14 = checkDiscontinuityBox(ev, 8300 * sc, 11100 * sc, -3200 * sc, 2600 * sc, Math.round(45 * sc));
  const disc6b = checkDiscontinuityBox(ev, -7200 * sc, -3400 * sc, 4700 * sc, 8600 * sc, Math.round(45 * sc));

  // 4) Optional hill-shade RGB buffer for side-by-side preview PNG
  let render: MapRenderData | undefined;
  if (buildRender) {
    const mpp = ev.renderMpp;
    const W = Math.ceil((maxX - minX) / mpp);
    const H = Math.ceil((maxZ - minZ) / mpp);
    const hs = new Float32Array((W + 1) * (H + 1));
    const reg = new Int16Array(W * H).fill(-1);

    for (let j = 0; j <= H; j++) {
      const z = minZ + j * mpp;
      for (let i = 0; i <= W; i++) {
        hs[j * (W + 1) + i] = ev.height(minX + i * mpp, z);
      }
    }
    for (let j = 0; j < H; j++) {
      const z = minZ + j * mpp;
      for (let i = 0; i < W; i++) {
        if (hs[j * (W + 1) + i] < SEA_LEVEL) continue;
        const rid = ev.region(minX + i * mpp, z);
        if (rid) reg[j * W + i] = regionIndexById.get(rid) ?? -1;
      }
    }

    const rgba = Buffer.alloc(W * H * 4);
    for (let j = 0; j < H; j++) {
      for (let i = 0; i < W; i++) {
        const h = hs[j * (W + 1) + i];
        const hx = hs[j * (W + 1) + Math.min(i + 1, W)] - hs[j * (W + 1) + Math.max(i - 1, 0)];
        const hz = hs[Math.min(j + 1, H) * (W + 1) + i] - hs[Math.max(j - 1, 0) * (W + 1) + i];
        const nx = (-hx / (2 * mpp)) * 1.45;
        const nz = (-hz / (2 * mpp)) * 1.45;
        const len = Math.sqrt(nx * nx + nz * nz + 1);
        const ndl = (nx * -0.58 + nz * -0.58 + 0.57) / len;
        const shade = Math.max(0.32, Math.min(1.44, 0.48 + ndl * 1.15));

        let r: number;
        let g: number;
        let b: number;
        const rIdx = reg[j * W + i];
        const isLand = h >= SEA_LEVEL;

        if (!isLand) {
          const depth = Math.max(0, SEA_LEVEL - h);
          const dT = Math.min(1, depth / 115);
          r = (28 - dT * 21) * (0.78 + 0.32 * shade);
          g = (122 - dT * 82) * (0.78 + 0.32 * shade);
          b = (182 - dT * 88) * (0.78 + 0.32 * shade);
          if (Math.abs((depth % 25) - 12.5) > 11.7) {
            r *= 0.88;
            g *= 0.9;
            b *= 0.94;
          }
        } else {
          const rid = rIdx >= 0 ? REGION_LIST[rIdx].id : null;
          const hex = rid ? REGIONS[rid].accent : 0x888888;
          const cr = (hex >> 16) & 255;
          const cg = (hex >> 8) & 255;
          const cb = hex & 255;
          const elevT = Math.min(1, Math.max(0, h / 580));
          const topoR = 115 + elevT * 135;
          const topoG = 132 + elevT * 116;
          const topoB = 98 + elevT * 148;
          r = (cr * 0.62 + topoR * 0.38) * shade;
          g = (cg * 0.62 + topoG * 0.38) * shade;
          b = (cb * 0.62 + topoB * 0.38) * shade;

          if (h > 40 && Math.abs((h % 100) - 50) > 47.2) {
            r *= 0.86;
            g *= 0.86;
            b *= 0.86;
          }
        }

        let isCoastEdge = false;
        let isRegionEdge = false;
        if (i > 0 && i < W - 1 && j > 0 && j < H - 1) {
          const nLand =
            (hs[j * (W + 1) + i - 1] >= SEA_LEVEL ? 1 : 0) +
            (hs[j * (W + 1) + i + 1] >= SEA_LEVEL ? 1 : 0) +
            (hs[(j - 1) * (W + 1) + i] >= SEA_LEVEL ? 1 : 0) +
            (hs[(j + 1) * (W + 1) + i] >= SEA_LEVEL ? 1 : 0);
          if (isLand && nLand < 4) isCoastEdge = true;

          if (isLand && rIdx >= 0) {
            const rl = reg[j * W + i - 1];
            const rr = reg[j * W + i + 1];
            const ru = reg[(j - 1) * W + i];
            const rd = reg[(j + 1) * W + i];
            if ((rl >= 0 && rl !== rIdx) || (rr >= 0 && rr !== rIdx) || (ru >= 0 && ru !== rIdx) || (rd >= 0 && rd !== rIdx)) {
              isRegionEdge = true;
            }
          }
        }

        if (isCoastEdge) {
          r = 12;
          g = 34;
          b = 46;
        } else if (isRegionEdge) {
          r = r * 0.25 + 18;
          g = g * 0.25 + 18;
          b = b * 0.25 + 22;
        }

        const o = (j * W + i) * 4;
        rgba[o] = Math.max(0, Math.min(255, Math.round(r)));
        rgba[o + 1] = Math.max(0, Math.min(255, Math.round(g)));
        rgba[o + 2] = Math.max(0, Math.min(255, Math.round(b)));
        rgba[o + 3] = 255;
      }
    }

    render = {
      W,
      H,
      mpp,
      bounds: ev.bounds,
      rgbBase64: rgba.toString('base64'),
      centroids: regionCentroids,
      sites: ev.sites,
      anchors: ev.anchors,
    };
  }

  return {
    metrics: {
      id: ev.id,
      label: ev.label,
      description: ev.description,
      scale: ev.scale,
      boundsKm: `${((maxX - minX) / 1000).toFixed(1)}×${((maxZ - minZ) / 1000).toFixed(1)} km`,
      borderFinePct: Math.round(borderFine.axisAlignedPct * 100) / 100,
      borderFineMpp: mppFine,
      borderFineKm: Math.round((borderFine.totalBorderLengthMeters / 1000) * 100) / 100,
      borderCoarsePct: Math.round(borderCoarse.axisAlignedPct * 100) / 100,
      borderCoarseMpp: mppCoarse,
      totalLandAreaKm2: Math.round(totalLand * cellKm2 * 100) / 100,
      areaKm2ByRegion,
      siteChecks,
      siteFailures,
      landmassCount: landmasses.length,
      landmasses,
      intraLandmassSitesWalkablePct,
      hubMaxDiffM,
      s1Layers,
      s2GroundY,
      s2ClearanceM,
      s2SkyClear,
      s3PalaceHeight,
      s3PalaceDepthM,
      s3CamSeabedY,
      s3Region,
      coralTowersHeight,
      pierStartH,
      pierTipH,
      region14MaxStep4m: disc14.maxStep4m,
      region14MaxSlopeDeg: disc14.maxSlopeDeg,
      region6bMaxStep4m: disc6b.maxStep4m,
      region6bMaxSlopeDeg: disc6b.maxSlopeDeg,
      minHeight: Math.round(minHeight * 10) / 10,
      maxHeight: Math.round(maxHeight * 10) / 10,
      regionCentroids,
    },
    render,
  };
}

function findChromeExecutable(): string {
  const candidates: string[] = [];
  if (process.env.CHROME_PATH) candidates.push(process.env.CHROME_PATH);
  if (process.platform === 'win32') {
    const pf = process.env.ProgramFiles ?? 'C:\\Program Files';
    const pf86 = process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)';
    const local = process.env.LOCALAPPDATA ?? '';
    candidates.push(
      join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      join(local, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    );
  } else {
    candidates.push('/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser');
  }
  for (const p of candidates) {
    if (p && existsSync(p)) return p;
  }
  throw new Error('Could not find Chrome/Edge executable for preview PNG rendering.');
}

async function renderSideBySidePngs(
  outDir: string,
  oldData: { metrics: EvalMetrics; render: MapRenderData },
  variants: { metrics: EvalMetrics; render: MapRenderData }[],
): Promise<void> {
  const executablePath = findChromeExecutable();
  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: ['--headless=new', '--no-sandbox'],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 2040, height: 1180 } });
    await page.setContent(`<!doctype html>
<html>
<body style="margin:0;background:#0e141b;">
<canvas id="c" width="2040" height="1180"></canvas>
<script>
window.renderSideBySide = function(payload) {
  const canvas = document.getElementById('c');
  const ctx = canvas.getContext('2d');
  const cw = canvas.width;
  const ch = canvas.height;

  ctx.fillStyle = '#0f1620';
  ctx.fillRect(0, 0, cw, ch);

  ctx.fillStyle = '#172230';
  ctx.fillRect(0, 0, cw, 96);
  ctx.fillStyle = '#e8f0f8';
  ctx.font = 'bold 24px "Segoe UI", Arial, sans-serif';
  ctx.fillText('Phase 1B (Quần Đảo 5×) — Cũ (205 km²) vs ' + payload.right.metrics.label, 28, 36);

  ctx.fillStyle = '#9bb3cc';
  ctx.font = '14px "Segoe UI", Arial, sans-serif';
  ctx.fillText(payload.right.metrics.description, 28, 62);

  const mL = payload.left.metrics;
  const mR = payload.right.metrics;
  ctx.fillStyle = '#d7e8ff';
  ctx.font = 'bold 14px Consolas, monospace';
  const summary =
    'Đất nổi: ' + mL.totalLandAreaKm2 + ' -> ' + mR.totalLandAreaKm2 + ' km² (' + mR.landScaleVsOld + '×)  |  ' +
    'Biên ±5°: Cũ ' + mL.borderFinePct + '% -> Mới ' + mR.borderFinePct + '%  |  ' +
    'Cụm đảo tách biển: ' + mR.landmassCount + '  |  Sites: ' + (49 - mR.siteFailures.length) + '/49  |  ' +
    'S1 núi: ' + mR.s1Layers.visiblePeakCount + ' lớp  |  S3 sâu: ' + mR.s3PalaceDepthM + 'm';
  ctx.fillText(summary, 28, 86);

  function decodeRgba(b64, w, h) {
    const bin = atob(b64);
    const arr = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < arr.length; i++) arr[i] = bin.charCodeAt(i);
    return new ImageData(arr, w, h);
  }

  function drawPanel(panelData, ox, oy, boxW, boxH, title, subtitle, scaleBarKm) {
    const { W, H, mpp, bounds, rgbBase64, centroids, sites, anchors } = panelData.render;
    ctx.fillStyle = '#1b2838';
    ctx.fillRect(ox, oy, boxW, 38);
    ctx.fillStyle = '#f0f6fc';
    ctx.font = 'bold 16px "Segoe UI", Arial, sans-serif';
    ctx.fillText(title, ox + 12, oy + 24);
    ctx.fillStyle = '#98b4d0';
    ctx.font = '12.5px Consolas, monospace';
    ctx.fillText(subtitle, ox + boxW - ctx.measureText(subtitle).width - 12, oy + 24);

    const mapY = oy + 38;
    const off = document.createElement('canvas');
    off.width = W;
    off.height = H;
    off.getContext('2d').putImageData(decodeRgba(rgbBase64, W, H), 0, 0);

    // Preserve aspect ratio centered inside boxW x boxH
    const scale = Math.min(boxW / W, boxH / H);
    const dw = Math.round(W * scale);
    const dh = Math.round(H * scale);
    const dx0 = ox + Math.round((boxW - dw) / 2);
    const dy0 = mapY + Math.round((boxH - dh) / 2);

    ctx.fillStyle = '#0a1626';
    ctx.fillRect(ox, mapY, boxW, boxH);
    ctx.drawImage(off, dx0, dy0, dw, dh);

    ctx.strokeStyle = '#38506b';
    ctx.lineWidth = 2;
    ctx.strokeRect(ox, mapY, boxW, boxH);

    function toPx(wx, wz) {
      return [
        dx0 + ((wx - bounds.minX) / mpp) * scale,
        dy0 + ((wz - bounds.minZ) / mpp) * scale,
      ];
    }

    // Scale bar in bottom-left corner of panel
    const barPx = ((scaleBarKm * 1000) / mpp) * scale;
    ctx.fillStyle = 'rgba(10, 18, 28, 0.8)';
    ctx.fillRect(ox + 12, mapY + boxH - 34, barPx + 22, 24);
    ctx.fillStyle = '#e8f3ff';
    ctx.fillRect(ox + 22, mapY + boxH - 17, barPx, 3);
    ctx.font = 'bold 11px Consolas, monospace';
    ctx.fillText(scaleBarKm + ' km', ox + 22, mapY + boxH - 21);

    // S1 sightline cone
    const s1 = toPx(anchors.s1Cam.x, anchors.s1Cam.z);
    const s1Ang = Math.atan2(anchors.s1Tgt.z - anchors.s1Cam.z, anchors.s1Tgt.x - anchors.s1Cam.x);
    const coneLen = (4200 / mpp) * scale;
    ctx.save();
    ctx.fillStyle = 'rgba(255, 210, 80, 0.2)';
    ctx.strokeStyle = 'rgba(255, 210, 80, 0.9)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(s1[0], s1[1]);
    ctx.arc(s1[0], s1[1], coneLen, s1Ang - 0.3, s1Ang + 0.3);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Plot sites BEFORE labels so labels stay crisp
    const failIds = new Set(panelData.metrics.siteFailures.map(function(f) { return f.id; }));
    for (const s of sites) {
      if (s.id === 'site_hub') continue;
      const p = toPx(s.x, s.z);
      if (failIds.has(s.id)) {
        ctx.strokeStyle = '#ff3344';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(p[0], p[1], 9, 0, Math.PI * 2);
        ctx.stroke();
      }
      if (s.isTown) {
        ctx.fillStyle = '#ffd166';
        ctx.strokeStyle = '#1a1204';
        ctx.lineWidth = 1.3;
        ctx.fillRect(p[0] - 3.2, p[1] - 3.2, 6.4, 6.4);
        ctx.strokeRect(p[0] - 3.2, p[1] - 3.2, 6.4, 6.4);
      } else {
        ctx.fillStyle = s.icon === 'dungeon' ? '#d07dff' : '#ffffff';
        ctx.strokeStyle = '#0d141d';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(p[0], p[1], 3.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    // Region ID badges
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const entry of Object.entries(centroids)) {
      const rid = entry[0];
      const pt = entry[1];
      if (rid === '6') continue;
      const c = toPx(pt.x, pt.z);
      ctx.font = 'bold 12px "Segoe UI", Arial, sans-serif';
      const tag = '[' + rid + ']';
      const tw = ctx.measureText(tag).width + 7;
      ctx.fillStyle = 'rgba(10, 16, 24, 0.72)';
      ctx.fillRect(c[0] - tw / 2, c[1] - 8.5, tw, 17);
      ctx.strokeStyle = 'rgba(220, 235, 255, 0.45)';
      ctx.lineWidth = 1;
      ctx.strokeRect(c[0] - tw / 2, c[1] - 8.5, tw, 17);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(tag, c[0], c[1] + 0.5);
    }
    const seaScale = panelData.metrics.scale / 3.2;
    const s6 = toPx(-6350 * seaScale, -1650 * seaScale);
    ctx.fillStyle = 'rgba(10, 28, 48, 0.8)';
    ctx.fillRect(s6[0] - 16, s6[1] - 8.5, 32, 17);
    ctx.fillStyle = '#7de2ff';
    ctx.fillText('[6]', s6[0], s6[1] + 0.5);
    const s6b = toPx(-5800 * seaScale, 6000 * seaScale);
    ctx.fillStyle = 'rgba(10, 28, 48, 0.8)';
    ctx.fillRect(s6b[0] - 20, s6b[1] - 8.5, 40, 17);
    ctx.fillStyle = '#7de2ff';
    ctx.fillText('[6b]', s6b[0], s6b[1] + 0.5);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';

    // Hub star
    const hp = toPx(0, 0);
    ctx.fillStyle = '#ffdf3c';
    ctx.strokeStyle = '#221400';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let k = 0; k < 10; k++) {
      const r = k % 2 === 0 ? 8.5 : 4;
      const a = (k * Math.PI) / 5 - Math.PI / 2;
      const xk = hp[0] + Math.cos(a) * r;
      const yk = hp[1] + Math.sin(a) * r;
      if (k === 0) ctx.moveTo(xk, yk);
      else ctx.lineTo(xk, yk);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.font = 'bold 12px "Segoe UI", Arial, sans-serif';
    ctx.fillStyle = '#ffef99';
    ctx.fillText('HUB', hp[0] + 10, hp[1] + 4);

    // Nghịch Thiên Thành
    const ip = toPx(anchors.s2Island.x, anchors.s2Island.z);
    ctx.fillStyle = '#5cf2ff';
    ctx.strokeStyle = '#052a38';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(ip[0], ip[1] - 7.5);
    ctx.lineTo(ip[0] + 7.5, ip[1]);
    ctx.lineTo(ip[0], ip[1] + 7.5);
    ctx.lineTo(ip[0] - 7.5, ip[1]);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#aef9ff';
    ctx.font = 'bold 11px "Segoe UI", Arial, sans-serif';
    ctx.fillText('Nghịch Thiên (1100m)', ip[0] + 10, ip[1] + 4);

    // Cung Đáy Biển
    const pp = toPx(anchors.s3Palace.x, anchors.s3Palace.z);
    ctx.fillStyle = '#ff66cc';
    ctx.strokeStyle = '#2a0620';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(pp[0], pp[1] - 7.5);
    ctx.lineTo(pp[0] + 7, pp[1] + 6);
    ctx.lineTo(pp[0] - 7, pp[1] + 6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffb8e8';
    ctx.fillText('Cung Đáy Biển', pp[0] + 9, pp[1] + 4);

    // S1 dot
    ctx.fillStyle = '#ff9f1c';
    ctx.strokeStyle = '#1f1000';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(s1[0], s1[1], 4.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffd580';
    ctx.fillText('S1', s1[0] + 7, s1[1] + 4);
  }

  drawPanel(
    payload.left,
    36,
    108,
    960,
    944,
    'CŨ — Lưới 4×5 (' + mL.boundsKm + ')',
    'Đất: ' + mL.totalLandAreaKm2 + ' km² | Biên ±5°: ' + mL.borderFinePct + '%',
    5,
  );
  drawPanel(
    payload.right,
    1044,
    108,
    960,
    944,
    'MỚI — ' + mR.id.toUpperCase() + ' (' + mR.boundsKm + ')',
    'Đất: ' + mR.totalLandAreaKm2 + ' km² (' + mR.landScaleVsOld + '×) | Biên ±5°: ' + mR.borderFinePct + '%',
    10,
  );

  const ly = 1112;
  ctx.fillStyle = '#15202d';
  ctx.fillRect(0, ly - 16, cw, 84);
  ctx.font = '13px "Segoe UI", Arial, sans-serif';
  const items = [
    { color: '#ffdf3c', shape: 'dot', text: 'Hub City (0,0)' },
    { color: '#ffd166', shape: 'sq', text: 'Thị trấn / Làng (28)' },
    { color: '#ffffff', shape: 'dot', text: 'Địa danh (19)' },
    { color: '#d07dff', shape: 'dot', text: 'Hầm ngục (2)' },
    { color: '#5cf2ff', shape: 'dia', text: 'Nghịch Thiên (y=1100m)' },
    { color: '#ff66cc', shape: 'tri', text: 'Cung Đáy Biển (60-120m)' },
    { color: '#ff9f1c', shape: 'dot', text: 'Camera S1 & 2 lớp núi' },
  ];
  let lx = 36;
  for (const it of items) {
    ctx.fillStyle = it.color;
    if (it.shape === 'sq') ctx.fillRect(lx, ly + 2, 10, 10);
    else if (it.shape === 'dia') {
      ctx.beginPath();
      ctx.moveTo(lx + 5, ly);
      ctx.lineTo(lx + 11, ly + 6);
      ctx.lineTo(lx + 5, ly + 12);
      ctx.lineTo(lx - 1, ly + 6);
      ctx.closePath();
      ctx.fill();
    } else if (it.shape === 'tri') {
      ctx.beginPath();
      ctx.moveTo(lx + 5, ly);
      ctx.lineTo(lx + 11, ly + 12);
      ctx.lineTo(lx - 1, ly + 12);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.arc(lx + 5, ly + 7, 5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#d6e4f2';
    ctx.fillText(it.text, lx + 17, ly + 11);
    lx += ctx.measureText(it.text).width + 44;
  }

  ctx.fillStyle = '#7e9bb8';
  ctx.font = '12px Consolas, monospace';
  ctx.fillText(
    'Lưu ý thanh tỷ lệ ở góc trái mỗi bản đồ: Bản đồ MỚI rộng 46,1 × 46,1 km (tỷ lệ tuyến tính 2,4×, diện tích đất nổi ~5× bản đồ CŨ). Sông/hồ/xói mòn sẽ đào ở Pha 1C.',
    36,
    ly + 36,
  );

  return canvas.toDataURL('image/png');
};
</script>
</body>
</html>`);

    for (const v of variants) {
      const dataUrl = await page.evaluate(
        (payload) => (window as unknown as { renderSideBySide(p: unknown): string }).renderSideBySide(payload),
        { left: oldData, right: v },
      );

      const base64Png = dataUrl.replace(/^data:image\/png;base64,/, '');
      const outPath = join(outDir, `old_vs_${v.metrics.id}.png`);
      writeFileSync(outPath, Buffer.from(base64Png, 'base64'));
      console.log(`  wrote preview image: ${outPath}`);
    }
  } finally {
    await browser.close();
  }
}

async function main(): Promise<void> {
  if (terrainData.isActive) {
    throw new Error('Phase 1B generator MUST NOT read previously baked terrain tiles!');
  }

  const metricsOnly = process.argv.includes('--metrics-only');
  const variantArg = process.argv.find((a) => a.startsWith('--variants='));
  const variantIds: WorldShapeVariantId[] = variantArg
    ? (variantArg.slice(11).split(',') as WorldShapeVariantId[])
    : (['variantA', 'variantB', 'variantC'] as const);

  const synth = runSyntheticBorderValidation();
  if (!synth.passed) {
    throw new Error(`Synthetic border metric self-test failed: ${JSON.stringify(synth)}`);
  }
  console.log(
    `Synthetic ±5° check: grid=${synth.gridPct}%, circle=${synth.circlePct}%, diag45=${synth.diagonalPct}% -> OK`,
  );

  const seed = DEFAULT_SEED;
  const outDir = resolve('docs/phase1b_preview');
  mkdirSync(outDir, { recursive: true });

  console.log('\n[1/4] Evaluating OLD analytic terrain (19.2 x 18.5 km, 4x5 grid)...');
  const t0 = Date.now();
  const oldRes = evaluateWorld(makeOldEvaluator(seed), seed, !metricsOnly);
  console.log(
    `  OLD done in ${((Date.now() - t0) / 1000).toFixed(1)}s | border ±5°: ${oldRes.metrics.borderFinePct}% (${oldRes.metrics.borderFineMpp}m) / ${oldRes.metrics.borderCoarsePct}% (${oldRes.metrics.borderCoarseMpp}m) | land: ${oldRes.metrics.totalLandAreaKm2} km²`,
  );

  const variantResults: { metrics: EvalMetrics; render?: MapRenderData }[] = [];

  for (let idx = 0; idx < variantIds.length; idx++) {
    const vid = variantIds[idx];
    console.log(`\n[${idx + 2}/4] Evaluating ${vid} (${WORLD_SHAPE_VARIANTS[vid].label})...`);
    const tv = Date.now();
    const res = evaluateWorld(makeV2Evaluator(vid, seed), seed, !metricsOnly);

    const m = res.metrics;
    const scaleFactor = m.totalLandAreaKm2 / Math.max(1, oldRes.metrics.totalLandAreaKm2);
    m.landScaleVsOld = Math.round(scaleFactor * 100) / 100;

    // Compare each region's share of total land against OLD share (50..200% relative balance)
    const shareRatios: Record<string, number> = {};
    const outOfRange: string[] = [];
    for (const rid of [...SURFACE_LAND_REGIONS, '14', '6b'] as RegionId[]) {
      const oldA = oldRes.metrics.areaKm2ByRegion[rid] ?? 0;
      const newA = m.areaKm2ByRegion[rid] ?? 0;
      if (oldA > 0) {
        const expectedScaled = oldA * scaleFactor;
        const pct = Math.round((newA / expectedScaled) * 1000) / 10;
        shareRatios[rid] = pct;
        if (pct < 50 || pct > 200) {
          outOfRange.push(`[${rid}]: ${newA} km² (tỉ trọng ${pct}% vs kỳ vọng ${expectedScaled.toFixed(1)} km²)`);
        }
      }
    }
    m.normalizedShareRatioVsOld = shareRatios;
    m.areaOutOfRangeRegions = outOfRange;

    console.log(
      `  ${vid} done in ${((Date.now() - tv) / 1000).toFixed(1)}s | land: ${m.totalLandAreaKm2} km² (${m.landScaleVsOld}× OLD) | border ±5°: ${m.borderFinePct}% (${m.borderFineMpp}m) / ${m.borderCoarsePct}% (${m.borderCoarseMpp}m)`,
    );
    console.log(
      `  Hub maxDiff=${m.hubMaxDiffM.toFixed(4)}m | Landmasses: ${m.landmassCount} (${m.landmasses.map((c) => `${c.hasHub ? 'HUB:' : ''}[${c.regions.join(',')}] ${c.areaKm2}km²`).join(' | ')})`,
    );
    console.log(`  Intra-landmass sites walkable (<=46°): ${m.intraLandmassSitesWalkablePct}%`);
    console.log(
      `  S1 layers: ${m.s1Layers.visiblePeakCount} (${m.s1Layers.hasTwoDistinctLayers ? 'OK' : 'FAIL'}) ${JSON.stringify(m.s1Layers.layers)}`,
    );
    console.log(
      `  S2 island (y=1100m): ground=${m.s2GroundY}m, clearance=${m.s2ClearanceM}m, skyClear=${m.s2SkyClear}`,
    );
    console.log(
      `  S3 palace: region=${m.s3Region}, h=${m.s3PalaceHeight}m (depth=${m.s3PalaceDepthM}m), camSeabed=${m.s3CamSeabedY}m, coralTowers=${m.coralTowersHeight}m`,
    );
    console.log(
      `  [14] maxStep4m=${m.region14MaxStep4m}m (${m.region14MaxSlopeDeg}°), [6b] maxStep4m=${m.region6bMaxStep4m}m (${m.region6bMaxSlopeDeg}°) | East Port Pier: ${m.pierStartH}m -> ${m.pierTipH}m`,
    );
    console.log(
      `  Sites: ${49 - m.siteFailures.length}/49 OK${m.siteFailures.length ? ' | FAILURES: ' + m.siteFailures.map((f) => `${f.id}(${f.issue})`).join(', ') : ''}`,
    );
    console.log(
      `  Proportional area 50..200%: ${outOfRange.length === 0 ? 'ALL OK' : 'OUT OF RANGE: ' + outOfRange.join('; ')}`,
    );

    variantResults.push(res);
  }

  writeFileSync(
    join(outDir, 'report.json'),
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        syntheticBorderCheck: synth,
        old: oldRes.metrics,
        variants: variantResults.map((v) => v.metrics),
      },
      null,
      2,
    ),
  );
  console.log(`\nWrote quantitative report: ${join(outDir, 'report.json')}`);

  if (!metricsOnly) {
    console.log('\nRendering side-by-side PNG preview maps via Playwright Chrome...');
    await renderSideBySidePngs(
      outDir,
      { metrics: oldRes.metrics, render: oldRes.render! },
      variantResults.map((v) => ({ metrics: v.metrics, render: v.render! })),
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
