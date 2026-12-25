/**
 * World queries: solid colliders for the large landmarks (cylinders) and safe spawn points per region.
 * Hub City colliders stay in collision.ts.
 */
import type { RegionId } from './regions.ts';
import type { ColliderPrimitive } from './types.ts';
import { getTerrainHeight } from './terrainMath.ts';
import { WORLD_SCALE, regionCenter } from './worldGrid.ts';
import { meshLandmarks } from './meshLandmarks.ts';
import { STRUCTURE_SITES, compiledStructure, isStructureGround, structureArrival } from './structurePlans.ts';
import { WORLD_SITES } from './worldSites.ts';
import { getCoastDistance } from './worldTerrain.ts';
import { REGIONS } from './regions.ts';
import { structureColliders, townColliders } from './worldTowns.ts';
import { lifeColliders } from './worldTownLife.ts';
import { terrainData } from './worldTerrainData.ts';
import { BREATH_PEARLS } from './undersea.ts';
import { getTerrainWaterDepth, getWaterSurfaceHeight } from './worldWater.ts';

const STRUCTURE_IDS = new Set(STRUCTURE_SITES.map((s) => s.site.id));

/**
 * Solid colliders of everything outside Hub City. Also registers the walking surfaces of the region structures
 * (stairs, decks, cave roofs) in `meshLandmarks`. Safe to call again whenever more terrain is loaded.
 */
export function buildWorldColliders(seed: number, onlyLoaded = false): ColliderPrimitive[] {
  const out: ColliderPrimitive[] = [];
  for (const s of WORLD_SITES) {
    if (!s.colliderRadius || s.colliderRadius <= 0 || STRUCTURE_IDS.has(s.id)) continue;
    if (onlyLoaded && terrainData.isActive && !terrainData.hasTileAtWorld(s.x, s.z)) continue;
    const h = s.colliderHeight ?? 20;
    const y = getTerrainHeight(s.x, s.z, seed);
    out.push({ id: `col_${s.id}`, kind: 'cylinder', x: s.x, y: y + h / 2, z: s.z, radius: s.colliderRadius, halfH: h / 2, tag: s.kind });
  }
  for (const s of STRUCTURE_SITES) {
    const c = compiledStructure(s, seed);
    if (!c) continue;
    meshLandmarks.addSurfaces(c.surfaces);
    out.push(...c.colliders);
  }
  out.push(...townColliders(seed, onlyLoaded), ...structureColliders(seed, onlyLoaded), ...lifeColliders(seed, onlyLoaded));
  return out;
}

/** Fast-travel / spawn points. */
export interface RegionSpawn {
  x: number;
  z: number;
  yaw: number;
}

/**
 * A safe land point for a region: in front of its cave entrance for underground regions, the Hub City arrival for
 * region [1], otherwise the first flat dry spot found spiralling out from the region centre (offshore sea
 * regions [6] / [6b] start at their western shore overlook so they always land on a dry beach within loaded tiles).
 */
export function findRegionSpawn(id: RegionId, seed: number): RegionSpawn {
  if (id === '1') return { x: 0, z: 18, yaw: Math.PI };
  const own = STRUCTURE_SITES.find((s) => s.site.region === id);
  // the coral city: afloat beside the Pearl of Breath, which opens the sea to everybody
  if (id === '6' && own) return { x: BREATH_PEARLS[0].x - 4, z: BREATH_PEARLS[0].z, yaw: Math.atan2(own.site.x - BREATH_PEARLS[0].x, own.site.z - BREATH_PEARLS[0].z) };
  if (own?.site.kind === 'cave_entrance') return structureArrival(own);

  const c = regionCenter(id);
  const beachOnly = REGIONS[id].layer === 'sea' && id !== '14';
  const solid = WORLD_SITES.filter((s) => (s.colliderRadius ?? 0) > 0);
  const ok = (x: number, z: number, free = false): boolean => {
    if (terrainData.isActive && !terrainData.hasTileAtWorld(x, z)) return false;
    const h = getTerrainHeight(x, z, seed);
    if (h < 1.2) return false;
    // Reject spots submerged in sea, lakes, or elevated rivers above sea level
    if (getTerrainWaterDepth(x, z, seed) > 0 || h < getWaterSurfaceHeight(x, z) + 0.6) return false;
    if (beachOnly && getCoastDistance(x, z, seed) < 40) return false;
    const hx = getTerrainHeight(x + 3, z, seed) - h;
    const hz = getTerrainHeight(x, z + 3, seed) - h;
    if (Math.hypot(hx, hz) / 3 > 0.35) return false;
    for (const s of solid) if (Math.hypot(x - s.x, z - s.z) < (s.colliderRadius as number) + 6) return false;
    if (!free && isStructureGround(x, z)) return false;
    return true;
  };
  const maxR = 600 * WORLD_SCALE;
  for (let r = 0; r <= maxR; r += 24) {
    const n = Math.max(1, Math.round(r / 16));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const x = c.x + Math.cos(a) * r;
      const z = c.z + Math.sin(a) * r;
      // inside the region's own city or shrine: arrive in front of it
      if (own && Math.hypot(x - own.site.x, z - own.site.z) < own.plan.clear) {
        const a = structureArrival(own);
        if (ok(a.x, a.z, true)) return a;
      }
      if (ok(x, z)) return { x, z, yaw: Math.atan2(c.x - x, c.z - z) };
    }
  }
  return { x: c.x, z: c.z, yaw: 0 };
}
