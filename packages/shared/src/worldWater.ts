/**
 * Shared authoritative water-level & wadeability queries (pure TypeScript — zero Three.js / DOM / I/O).
 *
 * Covers ALL water bodies in Aurelia:
 *  - Open sea, bays, straits, [8] swamp channels, [18] karst lake, Hub U-river & bay (`SEA_LEVEL = -0.6 m`),
 *  - Hub Fountain Lake (`-0.35 m`),
 *  - Elevated sloped spline rivers & tributaries (`waterY(s) > SEA_LEVEL`) from `worldRivers.ts`.
 *
 * Gameplay contract:
 *  - Water up to `MAX_WADE_DEPTH = 0.8 m` deep is WADEABLE (player, NPCs, land monsters, fords).
 *  - Water deeper than `0.8 m` BLOCKS NPCs, land monsters and land spawns. Players swim there (`swim.ts`).
 */
import { getFountainLakeSignedDistance, getTerrainHeight, getWalkableSurfaceHeight } from './terrainMath.ts';
import { getActiveRiverField, RIVER_SEA_LEVEL } from './worldRivers.ts';
import { inAirDome } from './undersea.ts';
import { getHubMask } from './worldTerrain.ts';

export const HUB_FOUNTAIN_LAKE_LEVEL = -0.35;

/** Maximum water depth (m) that land characters can wade through; deeper water blocks movement. */
export const MAX_WADE_DEPTH = 0.8;

export interface WaterSurfaceQuery {
  /** Local water surface elevation (m). Equal to `SEA_LEVEL` outside elevated rivers/lakes. */
  waterY: number;
  /** True if (x, z) lies inside an elevated inland water body (river / Hub fountain lake) above sea level. */
  isElevated: boolean;
  /** True if (x, z) lies inside a spline river water channel. */
  isRiver: boolean;
}

/**
 * Returns the local water surface elevation at (x, z), including elevated sloped rivers & Hub Fountain Lake.
 */
export function queryWaterSurface(x: number, z: number): WaterSurfaceQuery {
  if (getHubMask(x, z) > 0.5 && getFountainLakeSignedDistance(x, z) < 3) {
    return { waterY: HUB_FOUNTAIN_LAKE_LEVEL, isElevated: true, isRiver: false };
  }
  const rf = getActiveRiverField();
  if (rf) {
    const s = rf.sample(x, z);
    if (s && s.dist <= s.halfWidth * 1.12) {
      return {
        waterY: Math.max(RIVER_SEA_LEVEL, s.waterY),
        isElevated: s.waterY > RIVER_SEA_LEVEL + 0.05,
        isRiver: true,
      };
    }
  }
  return { waterY: RIVER_SEA_LEVEL, isElevated: false, isRiver: false };
}

/** Returns local water surface height (m) at (x, z). */
export function getWaterSurfaceHeight(x: number, z: number): number {
  return queryWaterSurface(x, z).waterY;
}

/**
 * Computes water depth (m) above a given surface height `surfaceY` (defaults to terrain height).
 * Returns `0` when dry (or standing on a bridge deck above `waterY`).
 */
export function getWaterDepthAtHeight(x: number, z: number, surfaceY: number): number {
  const ws = queryWaterSurface(x, z);
  if (ws.isRiver || ws.isElevated) {
    return Math.max(0, ws.waterY - surfaceY);
  }
  // the palace on the seabed stands in a dome of air
  if (surfaceY < -30 && inAirDome(x, surfaceY, z)) return 0;
  return Math.max(0, RIVER_SEA_LEVEL - surfaceY);
}

/** Computes natural water depth (m) over terrain ground at (x, z). */
export function getTerrainWaterDepth(x: number, z: number, seed: number): number {
  const groundY = getTerrainHeight(x, z, seed);
  return getWaterDepthAtHeight(x, z, groundY);
}

/** Computes walkable water depth (m) accounting for bridges & castle ramps at (x, z). */
export function getWalkableWaterDepth(x: number, z: number, seed: number): number {
  const walkableY = getWalkableSurfaceHeight(x, z, seed);
  return getWaterDepthAtHeight(x, z, walkableY);
}

/**
 * True if walkable surface at (x, z) is submerged deeper than `MAX_WADE_DEPTH` (0.8 m).
 * Standing on a bridge deck (`walkableY >= waterY`) or a shallow ford (`depth <= 0.8 m`) returns false!
 */
export function isDeepWater(x: number, z: number, seed: number, walkableY?: number): boolean {
  const y = walkableY ?? getWalkableSurfaceHeight(x, z, seed);
  return getWaterDepthAtHeight(x, z, y) > MAX_WADE_DEPTH;
}

/** True if terrain ground at (x, z) is completely dry (above local sea/river/lake water level). */
export function isDryLand(x: number, z: number, seed: number, margin = 0.05): boolean {
  const groundY = getTerrainHeight(x, z, seed);
  return getWaterDepthAtHeight(x, z, groundY) <= 0 && groundY >= getWaterSurfaceHeight(x, z) + margin;
}

/** Fast chunk-level check: does this world AABB intersect any elevated river above SEA_LEVEL? */
export function chunkHasElevatedWater(minX: number, maxX: number, minZ: number, maxZ: number): boolean {
  const rf = getActiveRiverField();
  return rf ? rf.intersectsElevatedBox(minX, maxX, minZ, maxZ) : false;
}
