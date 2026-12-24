/**
 * Deterministic biome placement (trees, rocks, cacti, reeds, coral...) for the regions outside the hand-authored Hub City.
 *
 * Positions come from a hash of a 14 m cell grid + seed, blend across region borders, and avoid water, roads, farmland,
 * the Hub City and the pads under landmarks. `BiomePropStreamer` turns every placement into a real instanced model.
 */
import { hash2D } from '@shared/rng';
import type { RegionId } from '@shared/regions';
import { getVisualTerrainHeight } from '@shared/terrainMath';
import { CHUNK_SIZE, CONTINENT, WORLD_SCALE, unscaleHeight } from '@shared/worldGrid';
import { WORLD_SITES } from '@shared/worldSites';
import { isStructureGround } from '@shared/structurePlans';
import { isNearRoad } from '@shared/worldRoads';
import { isFarmland } from '@shared/worldTowns';
import { isFarmyard } from '@shared/worldTownLife';
import { SEA_LEVEL, getCoastDistance, getHubMask, getRegionBlend, getSeaRegionAt } from '@shared/worldTerrain';
import { getWaterDepthAtHeight } from '@shared/worldWater';

type KindId =
  | 'broadleaf' | 'darkleaf' | 'swamptree' | 'conifer' | 'snowpine' | 'jungle' | 'palm' | 'deadtree'
  | 'cactus' | 'rock' | 'spire' | 'icespire' | 'bush' | 'reed' | 'mushroom' | 'coral';

// ---------------------------------------------------------------------------------------------
// Per-region spawn tables (density per hectare)
// ---------------------------------------------------------------------------------------------

/** Half width (m) of one instance per unit of scale: big things keep that far from the region structures. */
const SPREAD_M: Record<KindId, number> = {
  broadleaf: 3, darkleaf: 3, swamptree: 3, conifer: 2, snowpine: 2, jungle: 3, palm: 2, deadtree: 1.5,
  cactus: 1, rock: 1.8, spire: 4.5, icespire: 3, bush: 0.8, reed: 0.5, mushroom: 0.5, coral: 0,
};

interface Spawn {
  kind: KindId;
  /** instances per hectare (10 000 m²) */
  density: number;
  scale: [number, number];
  /** allowed terrain height range */
  minH?: number;
  maxH?: number;
}

const SPAWNS: Partial<Record<RegionId, Spawn[]>> = {
  '1': [
    { kind: 'broadleaf', density: 7, scale: [0.9, 1.4] },
    { kind: 'bush', density: 14, scale: [0.7, 1.3] },
    { kind: 'rock', density: 1.5, scale: [0.6, 1.4] },
  ],
  '2': [
    { kind: 'broadleaf', density: 55, scale: [1.2, 2.1] },
    { kind: 'broadleaf', density: 0.7, scale: [5, 7.5] }, // elder trees
    { kind: 'bush', density: 45, scale: [0.8, 1.5] },
    { kind: 'mushroom', density: 4, scale: [0.8, 1.8] },
  ],
  '4': [
    { kind: 'conifer', density: 9, scale: [1, 1.6], maxH: 95 },
    { kind: 'rock', density: 22, scale: [1, 3.2] },
    { kind: 'deadtree', density: 1.2, scale: [1, 1.5] },
  ],
  '5': [
    { kind: 'rock', density: 14, scale: [1, 4] },
    { kind: 'snowpine', density: 5, scale: [1.2, 2], maxH: 150 },
    { kind: 'spire', density: 3, scale: [3, 6.5], minH: 60 },
  ],
  '6': [{ kind: 'coral', density: 55, scale: [1.2, 2.8], minH: -7.5, maxH: -1.2 }],
  '6b': [
    { kind: 'coral', density: 18, scale: [1.2, 2.4], minH: -7.5, maxH: -1.2 },
    { kind: 'rock', density: 6, scale: [1.2, 3], minH: -3, maxH: 1.2 },
  ],
  '7': [
    { kind: 'bush', density: 6, scale: [0.7, 1.3] },
    { kind: 'broadleaf', density: 1.6, scale: [1, 1.8] },
    { kind: 'rock', density: 1.2, scale: [0.7, 1.8] },
  ],
  '8': [
    { kind: 'reed', density: 100, scale: [0.8, 1.6], minH: SEA_LEVEL - 0.7, maxH: 1.5 },
    { kind: 'swamptree', density: 14, scale: [1, 1.9] },
    { kind: 'deadtree', density: 6, scale: [1, 1.7] },
    { kind: 'mushroom', density: 7, scale: [0.9, 2] },
  ],
  '9': [
    { kind: 'conifer', density: 5, scale: [1, 1.6] },
    { kind: 'rock', density: 11, scale: [1, 3.5] },
    { kind: 'spire', density: 1.2, scale: [2.5, 5] },
  ],
  '10': [
    { kind: 'deadtree', density: 9, scale: [1, 1.8] },
    { kind: 'rock', density: 26, scale: [1, 3.5] },
    { kind: 'spire', density: 4, scale: [2.5, 5.5] },
  ],
  '11': [
    { kind: 'bush', density: 7, scale: [0.7, 1.3] },
    { kind: 'rock', density: 2.6, scale: [0.8, 2.2] },
    { kind: 'spire', density: 1.2, scale: [2, 4] },
  ],
  '12': [
    { kind: 'rock', density: 24, scale: [1.5, 5] },
    { kind: 'spire', density: 4, scale: [3, 6] },
    { kind: 'deadtree', density: 0.6, scale: [1, 1.5] },
  ],
  '13': [
    { kind: 'darkleaf', density: 52, scale: [1.2, 2.2] },
    { kind: 'conifer', density: 22, scale: [1.1, 1.9] },
    { kind: 'mushroom', density: 10, scale: [1, 2.4] },
    { kind: 'rock', density: 4, scale: [1, 2.4] },
  ],
  '14': [
    { kind: 'palm', density: 11, scale: [0.9, 1.4], minH: 0.4 },
    { kind: 'rock', density: 9, scale: [1, 3], minH: 0.2 },
  ],
  '15': [
    { kind: 'palm', density: 4, scale: [0.9, 1.3] },
    { kind: 'bush', density: 7, scale: [0.7, 1.2] },
    { kind: 'broadleaf', density: 3, scale: [0.9, 1.3] },
  ],
  '17': [
    { kind: 'snowpine', density: 11, scale: [1, 1.8] },
    { kind: 'icespire', density: 6, scale: [2, 5] },
    { kind: 'rock', density: 4, scale: [1, 2.5] },
  ],
  '18': [
    { kind: 'broadleaf', density: 26, scale: [1, 1.7] },
    { kind: 'bush', density: 16, scale: [0.8, 1.4] },
  ],
  '19': [
    { kind: 'cactus', density: 6.5, scale: [0.9, 1.7] },
    { kind: 'rock', density: 4, scale: [0.8, 2.2] },
    { kind: 'deadtree', density: 0.8, scale: [0.9, 1.4] },
  ],
  '20': [
    { kind: 'jungle', density: 70, scale: [1.2, 2] },
    { kind: 'broadleaf', density: 22, scale: [1.1, 1.8] },
    { kind: 'bush', density: 45, scale: [0.9, 1.6] },
  ],
  '21': [
    { kind: 'conifer', density: 14, scale: [1, 1.6] },
    { kind: 'rock', density: 15, scale: [1, 3.2] },
    { kind: 'broadleaf', density: 6, scale: [1, 1.5] },
    { kind: 'spire', density: 1, scale: [2.5, 5] },
  ],
};

const SITES_WITH_PADS = WORLD_SITES.filter((s) => s.flatRadius);

const TREE_KINDS: ReadonlySet<KindId> = new Set([
  'broadleaf', 'darkleaf', 'swamptree', 'conifer', 'snowpine', 'jungle', 'palm', 'deadtree',
]);

/**
 * Deterministic tree-cluster canopy density (0..1) at world (x, z), matching `collectSpawns`'
 * exact 14 m cell hash positions so PBR ground leaf-litter and woodland humus accumulate physically
 * underneath real trees & groves (no pure-noise camo!). Does NOT modify scatter placement.
 */
export function sampleTreeCanopyDensity(x: number, z: number, seed: number, region: RegionId): number {
  const spawns = SPAWNS[region];
  if (!spawns) return 0;
  // Quick check whether this region actually spawns trees
  let treeDensityHa = 0;
  for (let si = 0; si < spawns.length; si++) {
    if (TREE_KINDS.has(spawns[si].kind)) treeDensityHa += spawns[si].density;
  }
  if (treeDensityHa < 2) return 0;

  const cell = 14;
  const cellHa = (cell * cell) / 10000;
  const cx = Math.floor(x / CHUNK_SIZE);
  const cz = Math.floor(z / CHUNK_SIZE);
  const x0 = cx * CHUNK_SIZE;
  const z0 = cz * CHUNK_SIZE;
  const nCells = Math.ceil(CHUNK_SIZE / cell);
  const ci0 = Math.floor((x - x0) / cell);
  const cj0 = Math.floor((z - z0) / cell);

  let canopy = 0;
  for (let dj = -1; dj <= 1; dj++) {
    const j = cj0 + dj;
    if (j < 0 || j >= nCells) continue;
    for (let di = -1; di <= 1; di++) {
      const i = ci0 + di;
      if (i < 0 || i >= nCells) continue;
      for (let si = 0; si < spawns.length; si++) {
        const sp = spawns[si];
        if (!TREE_KINDS.has(sp.kind)) continue;
        const expect = sp.density * cellHa;
        let count = Math.floor(expect);
        if (hash2D(i * 31 + si, j * 17, seed + 4) < expect - count) count++;
        for (let k = 0; k < count; k++) {
          const hx = x0 + (i + hash2D(i * 7 + k, j * 13 + si, seed + 5)) * cell;
          const hz = z0 + (j + hash2D(i * 11 + k, j * 5 + si, seed + 6)) * cell;
          const d2 = (x - hx) * (x - hx) + (z - hz) * (z - hz);
          const r = sp.scale[1] >= 4 ? 13.5 : 7.8;
          if (d2 < r * r) {
            const w = 1 - Math.sqrt(d2) / r;
            canopy += w * w * 0.95;
          }
        }
      }
    }
  }
  return Math.min(1, canopy);
}

/** Regions drawn by `BiomePropStreamer`, grouped by the Phase 4A stage that gave them real vegetation and rocks. */
export type OpenRegion = '4' | '5' | '9' | '12' | '17' | '21' | '1' | '7' | '10' | '14' | '15' | '18' | '19' | '6b';
export type SpawnRegion = '11' | '2' | '13' | '20' | '8' | '6' | OpenRegion;

/**
 * Region of an offshore point: a sea region ([6], [6b], [14]) or null for empty open sea. `undefined` means the point
 * belongs to the mainlands, where `getRegionBlend` applies.
 */
export function offshoreRegionAt(x: number, z: number, seed: number): RegionId | null | undefined {
  if (x >= CONTINENT.minX && x <= CONTINENT.maxX && z >= CONTINENT.minZ && z <= CONTINENT.maxZ) return undefined;
  return getCoastDistance(x, z, seed) / WORLD_SCALE < -5 ? getSeaRegionAt(x, z) : undefined;
}

export interface SpawnPlacement {
  region: SpawnRegion;
  kind: KindId;
  x: number;
  y: number;
  z: number;
  scale: number;
  rot: number;
  isElder: boolean;
}

/** All placements of one chunk, in a stable order. */
export function collectSpawns(cx: number, cz: number, seed: number): SpawnPlacement[] {
  const cell = 14;
  const cellHa = (cell * cell) / 10000;
  const x0 = cx * CHUNK_SIZE;
  const z0 = cz * CHUNK_SIZE;
  const nCells = Math.ceil(CHUNK_SIZE / cell);
  const salt = seed;
  const out: SpawnPlacement[] = [];

  for (let j = 0; j < nCells; j++) {
    for (let i = 0; i < nCells; i++) {
      const bx = x0 + i * cell;
      const bz = z0 + j * cell;
      const hubM = getHubMask(bx + cell / 2, bz + cell / 2);
      if (hubM > 0.4) continue;

      const px = bx + hash2D(i, j, salt + 1) * cell;
      const pz = bz + hash2D(i, j, salt + 2) * cell;
      const blend = getRegionBlend(px, pz, seed);
      let pick = hash2D(i, j, salt + 3);
      let region: RegionId = blend.ids[0];
      for (let k = 0; k < 4; k++) {
        if (pick < blend.w[k]) {
          region = blend.ids[k];
          break;
        }
        pick -= blend.w[k];
      }
      const offshore = offshoreRegionAt(px, pz, seed);
      if (offshore === null) continue;
      if (offshore !== undefined) region = offshore;
      const spawns = SPAWNS[region];
      if (!spawns) continue;
      const coast = getCoastDistance(px, pz, seed) / WORLD_SCALE;

      let blocked = false;
      for (const s of SITES_WITH_PADS) {
        if (Math.hypot(px - s.x, pz - s.z) < (s.flatRadius as number) * 0.95) {
          blocked = true;
          break;
        }
      }
      if (blocked || isNearRoad(px, pz) || isFarmland(px, pz, seed) || isFarmyard(px, pz, seed)) continue;

      for (let si = 0; si < spawns.length; si++) {
        const sp = spawns[si];
        const expect = sp.density * cellHa * (1 - hubM);
        let count = Math.floor(expect);
        if (hash2D(i * 31 + si, j * 17, salt + 4) < expect - count) count++;
        for (let k = 0; k < count; k++) {
          const hx = x0 + (i + hash2D(i * 7 + k, j * 13 + si, salt + 5)) * cell;
          const hz = z0 + (j + hash2D(i * 11 + k, j * 5 + si, salt + 6)) * cell;
          if (hx < x0 || hx >= x0 + CHUNK_SIZE || hz < z0 || hz >= z0 + CHUNK_SIZE) continue;
          const yWorld = getVisualTerrainHeight(hx, hz, seed);
          const y = unscaleHeight(yWorld);
          const waterDepth = getWaterDepthAtHeight(hx, hz, yWorld);
          if (sp.kind === 'coral') {
            if (y > (sp.maxH ?? -1.2) || y < (sp.minH ?? -8)) continue;
          } else if (sp.kind === 'reed') {
            if (waterDepth > 0.75) continue;
            if (waterDepth <= 0 && (y < (sp.minH ?? SEA_LEVEL + 0.35) || (sp.maxH !== undefined && y > sp.maxH))) continue;
          } else {
            if (waterDepth > 0.02) continue;
            if (y < (sp.minH ?? SEA_LEVEL + 0.35)) continue;
            if (sp.maxH !== undefined && y > sp.maxH) continue;
            if (coast < 6 && sp.kind !== 'palm' && sp.kind !== 'rock') continue;
          }
          const r1 = hash2D(i * 3 + k, j * 19 + si, salt + 8);
          const scale = sp.scale[0] + (sp.scale[1] - sp.scale[0]) * r1;
          if (sp.kind !== 'coral' && isStructureGround(hx, hz, Math.min(26, scale * SPREAD_M[sp.kind]))) continue;
          const rot = hash2D(i * 13 + k, j * 29 + si, salt + 10) * Math.PI * 2;
          out.push({
            region: region as SpawnRegion,
            kind: sp.kind,
            x: hx,
            y: yWorld,
            z: hz,
            scale,
            rot,
            isElder: sp.scale[0] >= 4.5,
          });
        }
      }
    }
  }
  return out;
}
