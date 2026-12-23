/**
 * Deterministic world heightfield for the archipelago Aurelia — pure TypeScript (no 'three' / DOM / I/O).
 *
 * Phase 1B (approved Variant B — 46.08 x 46.08 km fragmented archipelago, ~972 km² dry land):
 *   1. region blend  — multi-octave domain-warped Voronoi with curved ridge-following borders
 *                      (blend width 700 m per side in world space);
 *   2. world shape   — continuous spline mountain ranges, walkable passes, broad basins,
 *                      fractal archipelago coastline & sea straits, smooth [14]/[6b] islands,
 *                      and reserved 60-120 m submarine trench at S3 (-16100, -180) in [6];
 *   3. sites         — analytic flat pads applied cleanly on top of the baked height grid;
 *   4. hub mask      — exact Hub City core preservation at (0, 0) (0.0000 m difference).
 *
 * Runtime contract (Phase 1A/1B):
 *   - `getRegionalHeight` / `getRegionAt` ALWAYS read from loaded gameplay tiles when baked data is
 *     active and throw `TerrainTileMissingError` if a tile is unloaded (NEVER fall back to macro).
 *   - `getVisualRegionalHeight` is for far visual chunks only; `getMacroRegionalHeight` /
 *     `getMacroRegionAt` are for WorldMapUI / MiniMap only.
 *   - `getAnalyticNaturalHeight` / `getAnalyticRegionAt` ALWAYS evaluate the pure procedural
 *     generator (`WorldShapeV2`) and NEVER read previously baked tiles.
 */
import type { RegionId } from './regions.ts';
import { WORLD_SITES, type WorldSite } from './worldSites.ts';
import { terrainData } from './worldTerrainData.ts';
import { getWorldShapeV2, type RegionBlendV2 } from './worldShapeV2.ts';
import { getLandformSiteMask } from './worldLandformsV2.ts';
import { getActiveRiverField } from './worldRivers.ts';

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function ss(a: number, b: number, x: number): number {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export const SEA_LEVEL = -0.6;

// ---------------------------------------------------------------------------------------------
// Hub mask (UNCHANGED — guarantees exact 0.0000 m Hub City heightfield preservation)
// ---------------------------------------------------------------------------------------------

/**
 * 1 inside the hand-authored Hub City area, fading to 0 outside the Hub border.
 */
export function getHubMask(x: number, z: number): number {
  const mx = 1 - ss(330, 480, Math.abs(x));
  if (mx <= 0) return 0;
  const mn = ss(-545, -480, z);
  if (mn <= 0) return 0;
  const ms = 1 - ss(400, 445, z);
  return mx * mn * ms;
}

// ---------------------------------------------------------------------------------------------
// Region blend
// ---------------------------------------------------------------------------------------------

export type RegionBlend = RegionBlendV2;

/** Dominant region of a RegionBlend. */
export function dominantOf(b: RegionBlend): RegionId {
  let best = 0;
  for (let i = 1; i < 4; i++) if (b.w[i] > b.w[best]) best = i;
  return b.ids[best];
}

/** Weight of a specific region inside a RegionBlend (0 if absent). */
export function weightOf(b: RegionBlend, id: RegionId): number {
  for (let i = 0; i < 4; i++) if (b.ids[i] === id) return b.w[i];
  return 0;
}

// ---------------------------------------------------------------------------------------------
// Analytic site pads (applied on top of baked height grid; never reads baked tiles to compute)
// ---------------------------------------------------------------------------------------------

const siteBaseCache = new Map<string, number>();

// Spatial hash grid for `WORLD_SITES` flat pads so `applySitesAnalyticWorld` is O(1) everywhere
// outside site pad footprints while preserving exact `WORLD_SITES` traversal order on overlaps.
const SITE_GRID_CELL = 500;
const INV_SITE_GRID_CELL = 1 / SITE_GRID_CELL;
const SITE_GRID_OFFSET = 65536;
const SITE_GRID_STRIDE = 131072;
let sitePadGrid: Map<number, WorldSite[]> | null = null;

function getSitePadGrid(): Map<number, WorldSite[]> {
  if (sitePadGrid) return sitePadGrid;
  const grid = new Map<number, WorldSite[]>();
  for (let i = 0; i < WORLD_SITES.length; i++) {
    const s = WORLD_SITES[i];
    if (!s.flatRadius) continue;
    const maxR = s.flatRadius * 1.7;
    const minCx = Math.floor((s.x - maxR) * INV_SITE_GRID_CELL);
    const maxCx = Math.floor((s.x + maxR) * INV_SITE_GRID_CELL);
    const minCz = Math.floor((s.z - maxR) * INV_SITE_GRID_CELL);
    const maxCz = Math.floor((s.z + maxR) * INV_SITE_GRID_CELL);
    for (let cx = minCx; cx <= maxCx; cx++) {
      const rowBase = (cx + SITE_GRID_OFFSET) * SITE_GRID_STRIDE + SITE_GRID_OFFSET;
      for (let cz = minCz; cz <= maxCz; cz++) {
        const key = rowBase + cz;
        let bucket = grid.get(key);
        if (!bucket) {
          bucket = [];
          grid.set(key, bucket);
        }
        bucket.push(s);
      }
    }
  }
  sitePadGrid = grid;
  return grid;
}

function analyticSiteTargetHeight(siteId: string, x: number, z: number, flatOffset: number, seed: number): number {
  const key = `${seed}:${siteId}`;
  let v = siteBaseCache.get(key);
  if (v === undefined) {
    const nat = getWorldShapeV2(seed).getNaturalHeight(x, z);
    v = nat + flatOffset;
    siteBaseCache.set(key, v);
  }
  return v;
}

/** Computes world-space pad target heights for all sites with `flatRadius` (saved in manifest.json). */
export function computeAnalyticSitePadHeights(seed: number): Record<string, number> {
  const out: Record<string, number> = {};
  for (const s of WORLD_SITES) {
    if (!s.flatRadius) continue;
    out[s.id] = analyticSiteTargetHeight(s.id, s.x, s.z, s.flatOffset ?? 0, seed);
  }
  return out;
}

/**
 * Applies `WORLD_SITES` flat pads analytically in WORLD space on top of the baked height grid.
 * Modulates coastal harbor pads (e.g. `site_east_port`) cleanly at the shoreline so `pier_east_port`
 * continues to reach over deep harbor bay water, while island pads (`[14]`) flatten directly.
 */
function applySitesAnalyticWorld(h: number, x: number, z: number, seed: number): number {
  const cx = Math.floor(x * INV_SITE_GRID_CELL);
  const cz = Math.floor(z * INV_SITE_GRID_CELL);
  const bucket = getSitePadGrid().get((cx + SITE_GRID_OFFSET) * SITE_GRID_STRIDE + (cz + SITE_GRID_OFFSET));
  if (!bucket) return h;

  let coastWorld: number | null = null;
  for (let i = 0; i < bucket.length; i++) {
    const s = bucket[i];
    const flatR = s.flatRadius!;
    const dist = Math.hypot(x - s.x, z - s.z);
    if (dist >= flatR * 1.7) continue;

    let coastMask = 1;
    if (s.region !== '14') {
      if (coastWorld === null) {
        coastWorld = getWorldShapeV2(seed).getCoastDistance(x, z);
      }
      coastMask = coastWorld <= -5 ? 0 : ss(-5, 65, coastWorld);
      if (coastMask <= 0) continue;
    }

    const padMask = (1 - ss(flatR, flatR * 1.7, dist)) * coastMask;
    const target =
      terrainData.getSitePadHeight(s.id) ??
      analyticSiteTargetHeight(s.id, s.x, s.z, s.flatOffset ?? 0, seed);
    h = lerp(h, target, padMask);
  }
  return h;
}

// ---------------------------------------------------------------------------------------------
// World API (world coordinates, metres)
// ---------------------------------------------------------------------------------------------

/** Smoothly weighted regions at a world point (weights sum to 1). */
export function getRegionBlend(x: number, z: number, seed: number): RegionBlend {
  return getWorldShapeV2(seed).getRegionBlend(x, z);
}

/** Signed distance (real metres) from the coastline: positive = inland, negative = at sea. */
export function getCoastDistance(x: number, z: number, seed: number): number {
  return getWorldShapeV2(seed).getCoastDistance(x, z);
}

/** Offshore region at a world point outside the continent (null = open sea / internal straits). */
export function getSeaRegionAt(x: number, z: number, seed = 42): RegionId | null {
  return getWorldShapeV2(seed).getSeaRegionAt(x, z);
}

/** Analytic height WITH applySites (pure procedural — NEVER reads baked tiles). */
export function getAnalyticRegionalHeight(x: number, z: number, seed: number): number {
  const nat = getWorldShapeV2(seed).getNaturalHeight(x, z);
  return applySitesAnalyticWorld(nat, x, z, seed);
}

/** Analytic height WITHOUT applySites (sampled into tiles & macro map by buildTerrain.ts). */
export function getAnalyticNaturalHeight(x: number, z: number, seed: number): number {
  return getWorldShapeV2(seed).getNaturalHeight(x, z);
}

/** Baseline moisture estimate (0..1) for Phase 1B baking (replaced by hydraulic flow in Phase 1C). */
export function getAnalyticMoisture(x: number, z: number, seed: number, worldHeight: number, region: RegionId | null): number {
  if (worldHeight <= SEA_LEVEL) return 1.0;
  const coast = getCoastDistance(x, z, seed);
  let m = 0.45;
  switch (region) {
    case '8':
    case '13':
    case '18':
    case '20':
      m = 0.85;
      break;
    case '2':
    case '15':
    case '17':
      m = 0.65;
      break;
    case '19':
    case '10':
      m = 0.1;
      break;
    case '11':
    case '12':
      m = 0.25;
      break;
    default:
      m = 0.45;
      break;
  }
  if (coast >= 0 && coast < 220) m = Math.max(m, 0.75 * (1 - coast / 220));
  return clamp(m, 0, 1);
}

/** Applies active Phase 1C analytic river carving (infinite horizontal resolution + wadeable fords). */
function applyAnalyticRivers(h: number, x: number, z: number): number {
  const rf = getActiveRiverField();
  if (!rf) return h;
  const hm = getHubMask(x, z);
  if (hm >= 0.999) return h;
  return rf.carveHeight(x, z, h, hm, getLandformSiteMask(x, z));
}

/**
 * STRICT gameplay height of the archipelago / sea floor at a world point (ignoring Hub).
 * When baked terrain data is active, reads from the loaded gameplay tile (throws
 * `TerrainTileMissingError` if the tile is not loaded — NEVER falls back to macro),
 * carves active analytic spline rivers, and applies `applySites` analytically.
 */
export function getRegionalHeight(x: number, z: number, seed: number): number {
  if (terrainData.isActive) {
    const h = applyAnalyticRivers(terrainData.sampleGameplayHeight(x, z), x, z);
    return applySitesAnalyticWorld(h, x, z, seed);
  }
  return getAnalyticRegionalHeight(x, z, seed);
}

/**
 * Visual-only regional height: uses gameplay tile when loaded, otherwise explicitly uses macro map.
 * For far terrain chunks only — NEVER call from gameplay (player, NPC, collider, spawn, road, server).
 */
export function getVisualRegionalHeight(x: number, z: number, seed: number): number {
  if (terrainData.isActive) {
    const h = applyAnalyticRivers(terrainData.sampleVisualHeight(x, z), x, z);
    return applySitesAnalyticWorld(h, x, z, seed);
  }
  return getAnalyticRegionalHeight(x, z, seed);
}

/**
 * Macro-only regional height (32 m grid): for world map UI and minimap ONLY.
 * NEVER call from gameplay.
 */
export function getMacroRegionalHeight(x: number, z: number, seed: number): number {
  if (terrainData.isActive) {
    const h = applyAnalyticRivers(terrainData.sampleMacroHeight(x, z), x, z);
    return applySitesAnalyticWorld(h, x, z, seed);
  }
  return getAnalyticRegionalHeight(x, z, seed);
}

/** Analytic region lookup (used by buildTerrain.ts and when baked data is not loaded). */
export function getAnalyticRegionAt(x: number, z: number, seed: number): RegionId | null {
  return getWorldShapeV2(seed).getRegionAt(x, z);
}

/** STRICT gameplay region query: reads from loaded gameplay tile when baked data is active. */
export function getRegionAt(x: number, z: number, seed: number): RegionId | null {
  if (terrainData.isActive) {
    return terrainData.sampleGameplayRegion(x, z);
  }
  return getAnalyticRegionAt(x, z, seed);
}

/** Macro-only region lookup (32 m grid): for world map UI and minimap ONLY. */
export function getMacroRegionAt(x: number, z: number, seed: number): RegionId | null {
  if (terrainData.isActive) {
    return terrainData.sampleMacroRegion(x, z);
  }
  return getAnalyticRegionAt(x, z, seed);
}
