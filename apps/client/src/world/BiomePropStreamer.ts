/**
 * Phase 4A — Deterministic Chunk-Cached, Globally Pooled Instanced Prop Streamer for every region outside the Hub:
 * - Region [11] (Red-Earth Steppe) and the closed forests [2], [13], [20], [8];
 * - open country (`OPEN_LOOKS`): highlands [4] [5] [9] [12] [17] [21], plains [1] [7], lake [18], coast [15], desert [19],
 *   volcanic islands [14] and [10];
 * - the coral seas [6] and [6b], the only props drawn while the camera is under water.
 *
 * Design highlights:
 * - Zero per-instance CPU animation (all wind runs in vertex shader).
 * - Fixed reusable GPU InstancedMesh pools (~26 draw calls max across a 1.4 km forest vista,
 *   0 draw calls and 0 active instances when outside [11]/[2] -> zero VRAM creep across 20-region teleports!).
 * - Exact seeded cell alignment with `WorldScatter.ts` so rock formations preserve S1 composition
 *   and Region [2] trees sit physically on top of `sampleTreeCanopyDensity` leaf-litter pads.
 * - Radial distance LOD (`Near < 55-75 m`, `Mid`, `Far`) with smooth shader dither dissolve.
 */
import * as THREE from 'three';
import { fbm2D } from '@shared/rng';
import { getTerrainHeight, getVisualTerrainHeight } from '@shared/terrainMath';
import { CHUNK_SIZE, regionCenter, TERRAIN_BOUNDS } from '@shared/worldGrid';
import { SEA_LEVEL, dominantOf, getHubMask, getRegionBlend, weightOf } from '@shared/worldTerrain';
import { terrainData } from '@shared/worldTerrainData';
import { getWaterDepthAtHeight, getWaterSurfaceHeight } from '@shared/worldWater';
import { isStructureGround } from '@shared/structurePlans';
import { REGIONS, type RegionId } from '@shared/regions';
import { findRegionSpawn } from '@shared/worldQueries';
import { isNearRoad } from '@shared/worldRoads';
import { WORLD_SITES } from '@shared/worldSites';
import { isFarmland } from '@shared/worldTowns';
import { isFarmyard } from '@shared/worldTownLife';
import { V2_SHOT_ANCHORS } from '@shared/worldShapeV2';
import type { QualityTier } from '../core/QualityManager';
import { collectSpawns, offshoreRegionAt, sampleTreeCanopyDensity, type OpenRegion, type SpawnPlacement, type SpawnRegion } from './WorldScatter';
import { TREE_SPECIES_INFO, type TreeSpecies } from './ForestTreeBuilder';
import type { FoliageAssetPack, PropLod } from './FoliageAssets';

export interface PropInstanceRec {
  x: number;
  y: number;
  z: number;
  rotY: number;
  tiltX: number;
  tiltZ: number;
  scale: number;
  scaleX?: number;
  scaleY?: number;
  scaleZ?: number;
  variant: number;
  tintIdx: number;
  /** Deterministic 0..1 threshold for smooth quality-tier density scaling. */
  prio: number;
  /** Overrides the pool's default tint table. */
  tint?: THREE.Color;
  /** Trees of open country stay visible further than closed forests. */
  reach?: 'open' | 'wooded';
  /** Instance matrix, filled on first use: records never move, so pool refills only copy it. */
  mat?: Float32Array;
}

/** Plants set by hand (the parks and avenues of Hub City), drawn by the same pools as the regions. */
export interface StaticPlants {
  x: number;
  z: number;
  /** Radius around (x, z) that holds every plant. */
  reach: number;
  trees: Array<{ sp: TreeSpecies; r: PropInstanceRec }>;
  shrubs: PropInstanceRec[];
  /** Short tufts. */
  turf: PropInstanceRec[];
  /** Tall grass and grain. */
  grass: PropInstanceRec[];
  reeds: PropInstanceRec[];
}

interface ChunkPropCache {
  key: string;
  cx: number;
  cz: number;
  hasR11: boolean;
  hasForest: boolean;
  hasOpen: boolean;
  hasReef: boolean;
  /** Trees, rocks and spires placed. Far chunks outside the highlands stop at the cheap region probe. */
  spawnsBuilt: boolean;
  /** Ground cover (grass, ferns, litter, scrub): expensive, so only built near the camera, a few rows per frame. */
  coverBuilt: boolean;
  coverJob: Generator<void, void, void> | null;
  // Region [11]
  rockFormations: PropInstanceRec[];
  boulders: PropInstanceRec[];
  steppeShrubs: PropInstanceRec[];
  steppeGrassShort: PropInstanceRec[];
  steppeGrassMid: PropInstanceRec[];
  steppeGrassTall: PropInstanceRec[];
  deadBranches: PropInstanceRec[];
  // Forest regions [2], [13], [20], [8]
  trees: Record<TreeSpecies, PropInstanceRec[]>;
  // Open country (OPEN_LOOKS)
  stones: Record<'stone' | 'snow', { boulders: PropInstanceRec[]; formations: PropInstanceRec[] }>;
  iceSpires: PropInstanceRec[];
  openGrass: PropInstanceRec[];
  openTurf: PropInstanceRec[];
  openScrub: PropInstanceRec[];
  leafShrubs: PropInstanceRec[];
  cacti: PropInstanceRec[];
  // Coral seas [6], [6b]
  corals: PropInstanceRec[];
  seaFans: PropInstanceRec[];
  seaGrass: PropInstanceRec[];
  mossBoulders: PropInstanceRec[];
  reeds: PropInstanceRec[];
  sedges: PropInstanceRec[];
  taros: PropInstanceRec[];
  ferns: PropInstanceRec[];
  woodlandGrass: PropInstanceRec[];
  fallenLogs: PropInstanceRec[];
  mushrooms: PropInstanceRec[];
  leafDecals: PropInstanceRec[];
}

const ALL_TREE_SPECIES = Object.keys(TREE_SPECIES_INFO) as TreeSpecies[];
interface OpenLook {
  readonly rock: 'stone' | 'snow';
  /** Linear multiplier on neutral grey rock. */
  readonly stone: THREE.Color;
  /** Conifer tint; red above 1 = snow amount (see CROWN_TINT_GLSL). Regions without conifers leave it empty. */
  readonly spruce: THREE.Color[];
  /** Species a legacy `broadleaf` placement turns into: cumulative probability, species, size and optional tints. */
  readonly broadleaf?: ReadonlyArray<{ upTo: number; sp: TreeSpecies; size: number; tint?: THREE.Color[] }>;
  readonly deadwood?: THREE.Color[];
  readonly bush?: THREE.Color[];
  /** Grass tufts tried per 8 m cell (default 6) and their size range. */
  readonly tufts?: number;
  readonly tuftSize?: [number, number];
  /** 0..1: minimum cover between the grass patches. */
  readonly evenness?: number;
  /** Woodland seen across open water: far reach, thinned towards the horizon like the forests. */
  readonly wooded?: boolean;
  /** Grass tufts and shrubs per 8 m cell (probability) and their tints. */
  readonly grass: number;
  /** Living turf tufts instead of dry steppe straw. */
  readonly greenGrass?: boolean;
  readonly grassTint: THREE.Color[];
  readonly shrub: number;
  readonly shrubTint: THREE.Color[];
}
const lin = (r: number, g: number, b: number) => new THREE.Color().setRGB(r, g, b);
const OPEN_LOOKS: Record<OpenRegion, OpenLook> = {
  '4': { rock: 'stone', stone: lin(0.92, 0.95, 1.06), spruce: [lin(0.56, 0.54, 0.58), lin(0.64, 0.59, 0.56)], grass: 0.16, grassTint: [lin(0.62, 0.58, 0.46), lin(0.50, 0.54, 0.42)], shrub: 0.05, shrubTint: [lin(0.42, 0.46, 0.36)] },
  '5': { rock: 'snow', stone: lin(0.98, 1.06, 1.24), spruce: [lin(1.85, 1.85, 1.85), lin(1.70, 1.70, 1.70)], grass: 0, grassTint: [], shrub: 0, shrubTint: [] },
  '9': { rock: 'stone', stone: lin(2.65, 2.05, 1.18), spruce: [lin(0.70, 0.62, 0.50), lin(0.80, 0.67, 0.50)], grass: 0.80, grassTint: [lin(1.05, 0.82, 0.46), lin(0.92, 0.76, 0.42), lin(1.15, 0.94, 0.54)], shrub: 0.10, shrubTint: [lin(0.62, 0.54, 0.34), lin(0.50, 0.50, 0.30)] },
  '12': { rock: 'stone', stone: lin(2.75, 2.35, 1.85), spruce: [lin(0.70, 0.64, 0.58)], grass: 0.20, grassTint: [lin(0.98, 0.88, 0.66), lin(0.84, 0.78, 0.58)], shrub: 0.07, shrubTint: [lin(0.60, 0.54, 0.42)] },
  '17': { rock: 'snow', stone: lin(0.98, 1.04, 1.16), spruce: [lin(1.92, 1.92, 1.92), lin(1.80, 1.80, 1.80), lin(1.66, 1.66, 1.66)], grass: 0, grassTint: [], shrub: 0, shrubTint: [] },
  '21': { rock: 'stone', stone: lin(1.16, 1.08, 0.90), spruce: [lin(0.62, 0.58, 0.52), lin(0.72, 0.63, 0.52)], grass: 0.70, greenGrass: true, grassTint: [lin(0.80, 0.82, 0.50), lin(0.95, 0.88, 0.52), lin(0.68, 0.76, 0.46)], shrub: 0.12, shrubTint: [lin(0.38, 0.50, 0.28), lin(0.48, 0.50, 0.30)] },
  // ---- Stage 4
  '1': {
    rock: 'stone', stone: lin(1.70, 1.46, 1.08), spruce: [], evenness: 0.55, tufts: 16, tuftSize: [0.85, 1.75],
    broadleaf: [
      { upTo: 0.72, sp: 'oak', size: 0.80, tint: [lin(0.56, 0.62, 0.28), lin(0.48, 0.56, 0.26), lin(0.64, 0.66, 0.30)] },
      { upTo: 1, sp: 'birch', size: 0.74, tint: [lin(0.72, 0.78, 0.32), lin(0.80, 0.80, 0.32)] },
    ],
    bush: [lin(0.92, 0.92, 0.34), lin(1.08, 0.96, 0.34), lin(0.80, 0.86, 0.32)],
    grass: 0.92, grassTint: [lin(1.75, 1.85, 0.80), lin(1.55, 1.60, 0.66), lin(1.95, 2.10, 0.95), lin(1.40, 1.50, 0.62)], shrub: 0.03, shrubTint: [lin(1.50, 1.40, 0.70)],
  },
  '7': {
    rock: 'stone', stone: lin(1.40, 1.32, 1.12), spruce: [], evenness: 0.45, tufts: 14, tuftSize: [0.70, 1.50],
    broadleaf: [{ upTo: 0.80, sp: 'acacia', size: 1.10, tint: [lin(1.0, 1.0, 0.62), lin(0.92, 0.98, 0.58)] }, { upTo: 1, sp: 'oak', size: 0.95, tint: [lin(0.52, 0.62, 0.28)] }],
    bush: [lin(0.84, 0.92, 0.36), lin(0.96, 0.96, 0.38)],
    grass: 0.85, greenGrass: true, grassTint: [lin(1.30, 1.30, 0.50), lin(1.55, 1.42, 0.56), lin(1.15, 1.20, 0.46)], shrub: 0.04, shrubTint: [lin(1.20, 1.20, 0.64)],
  },
  '10': {
    rock: 'stone', stone: lin(0.46, 0.41, 0.39), spruce: [],
    deadwood: [lin(0.070, 0.064, 0.060), lin(0.100, 0.090, 0.084), lin(0.052, 0.048, 0.047)],
    grass: 0, grassTint: [], shrub: 0, shrubTint: [],
  },
  '14': {
    rock: 'stone', stone: lin(0.46, 0.43, 0.46), spruce: [],
    grass: 0.42, greenGrass: true, grassTint: [lin(0.80, 0.92, 0.44), lin(0.95, 0.96, 0.50)], shrub: 0.06, shrubTint: [lin(0.90, 1.00, 0.56)],
  },
  '15': {
    rock: 'stone', stone: lin(2.30, 1.96, 1.48), spruce: [],
    broadleaf: [{ upTo: 1, sp: 'acacia', size: 1.0, tint: [lin(0.74, 0.90, 0.56), lin(0.66, 0.84, 0.50)] }],
    bush: [lin(0.92, 0.98, 0.52), lin(1.08, 1.08, 0.60)],
    grass: 0.36, grassTint: [lin(1.90, 2.30, 1.70), lin(1.60, 2.10, 1.40)], shrub: 0.03, shrubTint: [lin(1.70, 1.75, 1.30)],
  },
  '18': {
    rock: 'stone', stone: lin(1.20, 1.26, 1.26), spruce: [], evenness: 0.40, tufts: 11, tuftSize: [0.65, 1.35], wooded: true,
    broadleaf: [
      { upTo: 0.48, sp: 'birch', size: 0.80, tint: [lin(0.64, 0.76, 0.36), lin(0.72, 0.80, 0.36)] },
      { upTo: 0.72, sp: 'willow', size: 0.88, tint: [lin(0.88, 1.00, 0.66), lin(0.80, 0.94, 0.62)] },
      { upTo: 1, sp: 'oak', size: 0.80, tint: [lin(0.44, 0.58, 0.32), lin(0.40, 0.52, 0.28)] },
    ],
    bush: [lin(0.70, 0.92, 0.42), lin(0.80, 0.98, 0.44)],
    grass: 0.85, greenGrass: true, grassTint: [lin(1.78, 1.95, 1.70), lin(1.98, 2.06, 1.75), lin(1.62, 1.80, 1.52)], shrub: 0, shrubTint: [],
  },
  '19': {
    rock: 'stone', stone: lin(3.00, 1.50, 0.82), spruce: [], deadwood: [lin(0.95, 0.80, 0.66), lin(1.0, 0.88, 0.74)],
    grass: 0.14, grassTint: [lin(2.00, 1.90, 1.10), lin(1.75, 1.60, 0.90)], shrub: 0.16, shrubTint: [lin(2.00, 1.80, 1.10), lin(1.60, 1.60, 1.00)],
  },
  '6b': { rock: 'stone', stone: lin(0.72, 0.76, 0.74), spruce: [], grass: 0, grassTint: [], shrub: 0, shrubTint: [] },
};
/** Living coral hues (linear). Neighbouring colonies share a hue more often than not. */
const CORAL_TINTS = [lin(0.46, 0.13, 0.17), lin(0.52, 0.23, 0.08), lin(0.24, 0.13, 0.36), lin(0.36, 0.32, 0.12), lin(0.44, 0.38, 0.29), lin(0.10, 0.28, 0.27)];
const SEA_FAN_TINTS = [lin(0.62, 0.16, 0.34), lin(0.80, 0.44, 0.14), lin(0.42, 0.22, 0.62), lin(0.78, 0.66, 0.40)];
const SEA_GRASS_TINTS = [lin(0.62, 0.86, 0.48), lin(0.52, 0.72, 0.36), lin(0.70, 0.72, 0.34)];
const STAGE4_REGIONS: ReadonlySet<SpawnRegion> = new Set<SpawnRegion>(['1', '7', '10', '14', '15', '18', '19', '6', '6b']);
const OPEN_REGIONS = Object.keys(OPEN_LOOKS) as OpenRegion[];
const FOREST_REGIONS: readonly SpawnRegion[] = ['2', '13', '20', '8'];

// Exact same hash as WorldScatter.ts so spires & trees preserve 100% deterministic coordinates!
function scatterHash(ix: number, iz: number, k: number, seed: number): number {
  let h = (ix * 374761393 + iz * 668265263 + k * 1442695041 + seed * 1274126177) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function insideSitePad(x: number, z: number, marginScale = 1.0): boolean {
  if (isStructureGround(x, z)) return true;
  for (let i = 0; i < WORLD_SITES.length; i++) {
    const s = WORLD_SITES[i];
    if (!s.flatRadius) continue;
    const r = s.flatRadius * marginScale;
    const dx = x - s.x;
    const dz = z - s.z;
    if (dx * dx + dz * dz < r * r) return true;
  }
  return false;
}

function approxSlopeAndNormal(x: number, z: number, seed: number, outN: THREE.Vector3): number {
  const e = 3.5;
  const hx = (getVisualTerrainHeight(x + e, z, seed) - getVisualTerrainHeight(x - e, z, seed)) / (2 * e);
  const hz = (getVisualTerrainHeight(x, z + e, seed) - getVisualTerrainHeight(x, z - e, seed)) / (2 * e);
  outN.set(-hx, 1, -hz).normalize();
  return Math.atan(Math.hypot(hx, hz)) * (180 / Math.PI);
}

interface TierBudgets {
  treeNearDist: number;
  treeMidDist: number;
  treeFarDist: number;
  rockNearDist: number;
  rockMidDist: number;
  rockFarDist: number;
  boulderNearDist: number;
  boulderFarDist: number;
  scrubDist: number;
  /** Leafy bushes of open country. */
  leafShrubDist: number;
  grassDist: number;
  fernDist: number;
  /** Reeds and taro clumps are waist to head high, so they reach further than ferns. */
  reedDist: number;
  decalDist: number;
  understoryKeepFrac: number;
  chunkRadius: number;
  /** Open highlands see much further than forests: own chunk radius and tree distance. */
  openChunkRadius: number;
  openTreeFarDist: number;
  /** Far reach of `wooded` open regions (dense trees: costs as much as a forest). */
  woodedFarDist: number;
  castTreeShadows: boolean;
  /** Fraction of ordinary trees kept at the horizon (thinned linearly from 220 m to 480 m). */
  farTreeKeepFrac: number;
}

const TIER_BUDGETS: Record<QualityTier, TierBudgets> = {
  low: {
    treeNearDist: 42,
    treeMidDist: 95,
    treeFarDist: 540,
    rockNearDist: 90,
    rockMidDist: 260,
    rockFarDist: 1050,
    boulderNearDist: 55,
    boulderFarDist: 220,
    scrubDist: 95,
    leafShrubDist: 180,
    grassDist: 38,
    fernDist: 42,
    reedDist: 60,
    decalDist: 36,
    understoryKeepFrac: 0.42,
    chunkRadius: 4,
    openChunkRadius: 4,
    openTreeFarDist: 800,
    woodedFarDist: 540,
    castTreeShadows: false,
    farTreeKeepFrac: 0.45,
  },
  medium: {
    treeNearDist: 38,
    treeMidDist: 92,
    treeFarDist: 860,
    rockNearDist: 115,
    rockMidDist: 340,
    rockFarDist: 1420,
    boulderNearDist: 75,
    boulderFarDist: 320,
    scrubDist: 195,
    leafShrubDist: 300,
    grassDist: 54,
    fernDist: 46,
    reedDist: 78,
    decalDist: 40,
    understoryKeepFrac: 0.72,
    chunkRadius: 4,
    openChunkRadius: 6,
    openTreeFarDist: 1400,
    woodedFarDist: 860,
    castTreeShadows: true,
    farTreeKeepFrac: 0.60,
  },
  high: {
    treeNearDist: 85,
    treeMidDist: 200,
    treeFarDist: 1100,
    rockNearDist: 150,
    rockMidDist: 420,
    rockFarDist: 1600,
    boulderNearDist: 95,
    boulderFarDist: 390,
    scrubDist: 230,
    leafShrubDist: 400,
    grassDist: 92,
    fernDist: 92,
    reedDist: 108,
    decalDist: 72,
    understoryKeepFrac: 1.0,
    chunkRadius: 5,
    openChunkRadius: 8,
    openTreeFarDist: 1900,
    woodedFarDist: 1900,
    castTreeShadows: true,
    farTreeKeepFrac: 0.80,
  },
};

const treeReach = (r: PropInstanceRec, b: TierBudgets): number =>
  r.reach === 'open' ? b.openTreeFarDist : r.reach === 'wooded' ? b.woodedFarDist : b.treeFarDist;

const OAK_TINTS = [
  new THREE.Color(0x96a884),
  new THREE.Color(0x889e76),
  new THREE.Color(0xa6b286),
  new THREE.Color(0x7e946e),
];
const BIRCH_TINTS = [
  new THREE.Color(0xb2be88),
  new THREE.Color(0xa6b680),
  new THREE.Color(0xc2c88e),
  new THREE.Color(0x9cb07c),
];
/** Leaf instance tints. Means must stay close to `TREE_SPECIES_INFO[sp].meanTint` (linear) so imposter bark keeps its hue. */
const TREE_TINTS: Record<TreeSpecies, THREE.Color[]> = {
  oak: OAK_TINTS,
  birch: BIRCH_TINTS,
  elder: OAK_TINTS,
  mistoak: [0xf0faf0, 0xfcfff0, 0xe6f6f0, 0xfffff6].map((h) => new THREE.Color(h)),
  spruce: [0xf0fff2, 0xfaffee, 0xe6faf6, 0xfffff0].map((h) => new THREE.Color(h)),
  rainforest: [0xbccab0, 0xaec6a2, 0xcad0aa, 0xb2c2b4].map((h) => new THREE.Color(h)),
  willow: [0xced6bc, 0xdad8b6, 0xc2d0ba, 0xd6dcc6].map((h) => new THREE.Color(h)),
  snag: [0xd8dcd2, 0xccd6ca, 0xe0decf, 0xd2d8d4].map((h) => new THREE.Color(h)),
  palm: [0xeef4de, 0xe6f0d6, 0xf6f2dc, 0xe2eedc].map((h) => new THREE.Color(h)),
  acacia: [0xe8ead0, 0xdfe6c8, 0xf0ead0, 0xe2e4cc].map((h) => new THREE.Color(h)),
  dead: [0xe8e4de, 0xe2e0da, 0xeee8e0, 0xe4e0dc].map((h) => new THREE.Color(h)),
};
const TREE_BARK_TINTS = Object.fromEntries(
  ALL_TREE_SPECIES.map((sp) => [sp, new THREE.Color().setRGB(...TREE_SPECIES_INFO[sp].barkTint)]),
) as Record<TreeSpecies, THREE.Color>;
/** A dead tree is all wood: its bark follows the instance tint (charred in [10], bleached in [19]) exactly like its imposter. */
const DEAD_BARK_SCALE = new THREE.Color().setRGB(
  ...(TREE_SPECIES_INFO.dead.barkTint.map((v, i) => v / TREE_SPECIES_INFO.dead.meanTint[i]) as [number, number, number]),
);
const WET_PLANT_TINTS = [new THREE.Color(0xffffff), new THREE.Color(0xe6ecd8), new THREE.Color(0xf0e8cc)];

// Dry rust and straw: the leaf atlas is green, so red is lifted past 1 and green held back.
const STEPPE_SCRUB_TINTS = [
  new THREE.Color(1.2, 0.6, 0.62),
  new THREE.Color(1.04, 0.54, 0.58),
  new THREE.Color(1.32, 0.72, 0.62),
  new THREE.Color(0.94, 0.54, 0.58),
];
const STEPPE_GRASS_TINTS = [
  new THREE.Color(1.22, 0.68, 0.66),
  new THREE.Color(1.02, 0.56, 0.58),
  new THREE.Color(1.4, 0.84, 0.72),
  new THREE.Color(0.92, 0.52, 0.56),
];
const FERN_TINTS = [
  new THREE.Color(0x8ca67c),
  new THREE.Color(0x7e986e),
  new THREE.Color(0x9ab284),
];
const WOOD_GRASS_TINTS = [
  new THREE.Color(0x8fa67a),
  new THREE.Color(0x9eb282),
  new THREE.Color(0x7e966c),
];
const NEUTRAL_WHITE = new THREE.Color(0xffffff);

/** Re-uploads only the first `count` instances of a pooled attribute. */
/** Records may sit a little outside their chunk (wide formations, jitter): keep this margin when pruning by chunk. */
const CHUNK_PRUNE_MARGIN = 60;
/** Lower bound of the distance from the camera to any record of chunk `c`. */
function chunkNearDist(c: { cx: number; cz: number }, camX: number, camZ: number): number {
  const x0 = c.cx * CHUNK_SIZE;
  const z0 = c.cz * CHUNK_SIZE;
  const ex = Math.max(0, x0 - camX, camX - x0 - CHUNK_SIZE);
  const ez = Math.max(0, z0 - camZ, camZ - z0 - CHUNK_SIZE);
  return Math.max(0, Math.hypot(ex, ez) - CHUNK_PRUNE_MARGIN);
}

/** Returns `buf` if it holds `need` floats, else a larger copy of it (doubling, so a refill reallocates rarely). */
function growScratch(buf: Float32Array | undefined, need: number): Float32Array {
  if (buf && buf.length >= need) return buf;
  const next = new Float32Array(Math.max(need, (buf?.length ?? 0) * 2, 1024));
  if (buf) next.set(buf);
  return next;
}

const recDummy = new THREE.Object3D();
/** Same transform the pools always used (position, XYZ Euler tilt/yaw, per-axis scale), computed once per record. */
function recMatrix(r: PropInstanceRec): Float32Array {
  recDummy.position.set(r.x, r.y, r.z);
  recDummy.rotation.set(r.tiltX, r.rotY, r.tiltZ);
  recDummy.scale.set(r.scaleX ?? r.scale, r.scaleY ?? r.scale, r.scaleZ ?? r.scale);
  recDummy.updateMatrix();
  r.mat = new Float32Array(recDummy.matrix.elements);
  return r.mat;
}

function uploadUsed(attr: THREE.InstancedBufferAttribute, count: number): void {
  attr.clearUpdateRanges();
  attr.addUpdateRange(0, count * attr.itemSize);
  attr.needsUpdate = true;
}

function makePool(
  name: string,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  maxCount: number,
  castShadow: boolean,
  receiveShadow: boolean,
): THREE.InstancedMesh {
  const m = new THREE.InstancedMesh(geo, mat, maxCount);
  m.name = name;
  m.count = 0;
  m.castShadow = castShadow;
  m.receiveShadow = receiveShadow;
  m.frustumCulled = false;
  // Allocate the (white) per-instance colour now: `setColorAt` would add it on the first tinted refill,
  // which changes the shader program right when the props come into view
  m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(maxCount * 3).fill(1), 3);
  const customDepth = (mat as unknown as { userData?: { customDepthMaterial?: THREE.Material } }).userData?.customDepthMaterial;
  if (castShadow && customDepth) {
    m.customDepthMaterial = customDepth;
  }
  return m;
}

/** The camera never gets further than this from the player (m), and the list of rocks holds until they walked `ROCK_LIST_STEP`. */
const ROCK_CAMERA_REACH = 24;
const ROCK_LIST_STEP = 6;
/** Free ground around an arrival point (m). */
const ARRIVAL_CLEAR = 2;

export class BiomePropStreamer {
  public readonly group = new THREE.Group();
  private readonly seed: number;
  private readonly assets: FoliageAssetPack;
  private readonly chunkCache = new Map<string, ChunkPropCache>();

  private tier: QualityTier = 'high';
  private lastCamX = Number.NaN;
  private lastCamZ = Number.NaN;
  private dirty = true;
  private qaNearLodDist: number | null = null;

  // Pooled GPU InstancedMeshes
  private readonly rockPools: Array<Record<PropLod, THREE.InstancedMesh>> = [];
  private readonly boulderPools: Array<{ near: THREE.InstancedMesh; far: THREE.InstancedMesh }> = [];
  private readonly scrubNearPool: THREE.InstancedMesh;
  private readonly scrubFarPool: THREE.InstancedMesh;
  private readonly steppeGrassShortPool: THREE.InstancedMesh;
  private readonly steppeGrassMidPool: THREE.InstancedMesh;
  private readonly steppeGrassTallPool: THREE.InstancedMesh;
  private readonly deadBranchPool: THREE.InstancedMesh;

  private readonly treePools: Record<TreeSpecies, { trunk: { near: THREE.InstancedMesh; mid: THREE.InstancedMesh }; canopy: { near: THREE.InstancedMesh; mid: THREE.InstancedMesh } }>;
  /** Per leaf atlas: one draw call (2 tris/tree) for all far trees, also the shadow caster of mid + far trees. */
  private readonly imposterPools: ReadonlyArray<{
    pool: THREE.InstancedMesh;
    /** x = species index inside the system, y = 1 for shadow-only instances standing in for a mid-LOD mesh, z = horizon distance factor. */
    attr: THREE.InstancedBufferAttribute;
  }>;
  private readonly imposterIndex: Record<TreeSpecies, number>;
  private readonly fernNearPool: THREE.InstancedMesh;
  private readonly fernFarPool: THREE.InstancedMesh;
  private readonly woodGrassPool: THREE.InstancedMesh;
  private readonly fallenLogPool: THREE.InstancedMesh;
  private readonly mushroomPool: THREE.InstancedMesh;
  private readonly leafDecalPool: THREE.InstancedMesh;
  private readonly stonePools: Record<'stone' | 'snow', {
    boulders: ReadonlyArray<{ near: THREE.InstancedMesh; far: THREE.InstancedMesh }>;
    formations: ReadonlyArray<Record<PropLod, THREE.InstancedMesh>>;
  }>;
  private readonly icePools: ReadonlyArray<Record<PropLod, THREE.InstancedMesh>>;
  private readonly leafShrubPools: { near: THREE.InstancedMesh; far: THREE.InstancedMesh };
  private readonly cactusPools: ReadonlyArray<{ near: THREE.InstancedMesh; far: THREE.InstancedMesh }>;
  private readonly coralPools: ReadonlyArray<{ near: THREE.InstancedMesh; far: THREE.InstancedMesh }>;
  private readonly seaFanPool: THREE.InstancedMesh;
  private readonly seaGrassPool: THREE.InstancedMesh;
  private readonly openGrassPool: THREE.InstancedMesh;
  private readonly openTurfPool: THREE.InstancedMesh;
  private readonly mossBoulderPools: ReadonlyArray<{ near: THREE.InstancedMesh; far: THREE.InstancedMesh }>;
  private readonly reedNearPool: THREE.InstancedMesh;
  private readonly reedFarPool: THREE.InstancedMesh;
  private readonly sedgePool: THREE.InstancedMesh;
  private readonly taroNearPool: THREE.InstancedMesh;
  private readonly taroFarPool: THREE.InstancedMesh;

  private readonly allPools: THREE.InstancedMesh[] = [];
  /** Instances written per pool during a refill, indexed by `pool.userData.poolIdx`. */
  private poolCounts = new Int32Array(0);

  private static readonly MAX_FAR_IMPOSTERS = 14000;

  // Rocks around the player, for the camera
  private readonly rocks: Array<{ geo: THREE.BufferGeometry; mat: Float32Array }> = [];
  private rocksX = Number.NaN;
  private rocksZ = Number.NaN;
  private rocksAge = 0;
  private readonly arrivalOf = new Map<RegionId, { x: number; z: number }>();
  private readonly rockProbe = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  private readonly rockRay = new THREE.Raycaster();

  constructor(seed: number, assets: FoliageAssetPack) {
    this.seed = seed;
    this.assets = assets;
    this.group.name = 'BiomePropStreamer_Stage1';

    const add = (m: THREE.InstancedMesh) => {
      m.userData.poolIdx = this.allPools.length;
      this.allPools.push(m);
      this.group.add(m);
      return m;
    };

    // Region [11] pools (6 distinct rock formation silhouettes v0..v5!)
    for (let v = 0; v < 6; v++) {
      this.rockPools.push({
        near: add(makePool(`R11_RockForm_v${v}_near`, assets.rockFormations[v].near, assets.rockFormationMat, 60, true, true)),
        mid: add(makePool(`R11_RockForm_v${v}_mid`, assets.rockFormations[v].mid, assets.rockFormationMat, 140, true, true)),
        far: add(makePool(`R11_RockForm_v${v}_far`, assets.rockFormations[v].far, assets.rockFormationMat, 460, false, true)),
      });
    }
    for (let v = 0; v < 2; v++) {
      this.boulderPools.push({
        near: add(makePool(`R11_Boulder_v${v}_near`, assets.boulders[v].near, assets.rockFormationMat, 360, true, true)),
        far: add(makePool(`R11_Boulder_v${v}_far`, assets.boulders[v].far, assets.rockFormationMat, 1400, false, true)),
      });
    }
    this.scrubNearPool = add(makePool('R11_SteppeShrub_near', assets.steppeShrub.near, assets.scrubMat, 1200, true, true));
    this.scrubFarPool = add(makePool('R11_SteppeShrub_far', assets.steppeShrub.far, assets.scrubMat, 3000, false, true));
    this.steppeGrassShortPool = add(makePool('R11_SteppeGrass_short', assets.steppeGrass.short, assets.grassMat, 2600, false, true));
    this.steppeGrassMidPool = add(makePool('R11_SteppeGrass_mid', assets.steppeGrass.mid, assets.grassMat, 1900, false, true));
    this.steppeGrassTallPool = add(makePool('R11_SteppeGrass_tall', assets.steppeGrass.tall, assets.grassMat, 1100, false, true));
    this.deadBranchPool = add(makePool('R11_DeadBranch', assets.deadBranch, assets.barkDeadWoodMat, 260, false, true));

    // Near & Mid 3D tree pools (mid meshes cast their shadow through the 2-tri imposter instead)
    const caps: Record<TreeSpecies, { near: number; mid: number }> = {
      oak: { near: 700, mid: 680 },
      birch: { near: 560, mid: 560 },
      elder: { near: 60, mid: 240 },
      mistoak: { near: 700, mid: 900 },
      spruce: { near: 420, mid: 520 },
      rainforest: { near: 900, mid: 1100 },
      willow: { near: 260, mid: 420 },
      snag: { near: 160, mid: 260 },
      palm: { near: 220, mid: 420 },
      acacia: { near: 120, mid: 260 },
      dead: { near: 180, mid: 320 },
    };
    const makeSpeciesPools = (sp: TreeSpecies) => {
      const info = TREE_SPECIES_INFO[sp];
      const bark = info.bark === 'birch' ? assets.barkBirchMat : assets.barkOakMat;
      const geo = assets.trees[sp];
      const set = info.set - 1;
      return {
        trunk: {
          near: add(makePool(`Tree_${sp}_trunk_near`, geo.trunk.near, bark, caps[sp].near, true, true)),
          mid: add(makePool(`Tree_${sp}_trunk_mid`, geo.trunk.mid, bark, caps[sp].mid, false, true)),
        },
        canopy: {
          near: add(makePool(`Tree_${sp}_canopy_near`, geo.canopy.near, assets.canopyMats[set], caps[sp].near, true, true)),
          mid: add(makePool(`Tree_${sp}_canopy_mid`, geo.canopy.mid, assets.canopyMidMats[set], caps[sp].mid, false, false)),
        },
      };
    };
    this.treePools = Object.fromEntries(ALL_TREE_SPECIES.map((sp) => [sp, makeSpeciesPools(sp)])) as typeof this.treePools;

    this.imposterPools = assets.treeImposters.map((imp, i) => {
      const attr = new THREE.InstancedBufferAttribute(new Float32Array(BiomePropStreamer.MAX_FAR_IMPOSTERS * 3), 3);
      imp.geometry.setAttribute('aImp', attr);
      const pool = add(makePool(`TreeImposters_set${i + 1}`, imp.geometry, imp.material, BiomePropStreamer.MAX_FAR_IMPOSTERS, true, false));
      pool.setColorAt(0, NEUTRAL_WHITE); // allocates instanceColor
      return { pool, attr };
    });
    this.imposterIndex = Object.fromEntries(
      ALL_TREE_SPECIES.map((sp) => [sp, ALL_TREE_SPECIES.filter((o) => TREE_SPECIES_INFO[o].set === TREE_SPECIES_INFO[sp].set).indexOf(sp)]),
    ) as Record<TreeSpecies, number>;

    // Trees cover much of a forest frame: drawing them (near -> far) before the terrain saves its expensive splat shader
    for (const sp of ALL_TREE_SPECIES) {
      const t = this.treePools[sp];
      t.trunk.near.renderOrder = t.canopy.near.renderOrder = -3;
      t.trunk.mid.renderOrder = t.canopy.mid.renderOrder = -2;
    }
    for (const { pool } of this.imposterPools) pool.renderOrder = -1;

    this.fernNearPool = add(makePool('R2_Fern_near', assets.fern.near, assets.fernMat, 2000, false, true));
    this.fernFarPool = add(makePool('R2_Fern_far', assets.fern.far, assets.fernMat, 2800, false, true));
    this.woodGrassPool = add(makePool('R2_WoodlandGrass', assets.woodlandGrass, assets.woodGrassMat, 2200, false, true));
    this.fallenLogPool = add(makePool('R2_FallenLog', assets.fallenLog, assets.barkDeadWoodMat, 260, true, true));
    this.mushroomPool = add(makePool('R2_Mushrooms', assets.mushroomCluster, assets.mushroomMat, 520, false, true));
    this.leafDecalPool = add(makePool('R2_LeafLitterDecals', assets.leafLitterDecal, assets.leafLitterDecalMat, 900, false, true));
    this.mossBoulderPools = assets.boulders.map((geo, v) => ({
      near: add(makePool(`Forest_MossBoulder_v${v}_near`, geo.near, assets.mossBoulderMat, 220, true, true)),
      far: add(makePool(`Forest_MossBoulder_v${v}_far`, geo.far, assets.mossBoulderMat, 700, false, true)),
    }));
    const formationPools = (tag: string, geos: ReadonlyArray<Record<PropLod, THREE.BufferGeometry>>, mat: THREE.Material) =>
      geos.map((geo, v) => ({
        near: add(makePool(`Highland_${tag}_v${v}_near`, geo.near, mat, 120, true, true)),
        mid: add(makePool(`Highland_${tag}_v${v}_mid`, geo.mid, mat, 260, true, true)),
        far: add(makePool(`Highland_${tag}_v${v}_far`, geo.far, mat, 900, false, true)),
      }));
    const stoneSet = (tag: 'stone' | 'snow', mat: THREE.Material) => ({
      boulders: assets.boulders.map((geo, v) => ({
        near: add(makePool(`Highland_${tag}Boulder_v${v}_near`, geo.near, mat, 420, true, true)),
        far: add(makePool(`Highland_${tag}Boulder_v${v}_far`, geo.far, mat, 2600, false, true)),
      })),
      formations: formationPools(`${tag}Formation`, assets.highlandFormations, mat),
    });
    this.stonePools = { stone: stoneSet('stone', assets.stoneMat), snow: stoneSet('snow', assets.snowStoneMat) };
    this.icePools = formationPools('Ice', assets.iceClusters, assets.iceMat);
    this.leafShrubPools = {
      near: add(makePool('Open_LeafShrub_near', assets.leafShrub.near, assets.leafShrubMat, 260, false, true)),
      far: add(makePool('Open_LeafShrub_far', assets.leafShrub.far, assets.leafShrubMat, 1600, false, true)),
    };
    const twoLodPools = (tag: string, geos: ReadonlyArray<Record<'near' | 'far', THREE.BufferGeometry>>, mat: THREE.Material, near: number, far: number, shadow: boolean) =>
      geos.map((geo, v) => ({
        near: add(makePool(`${tag}_v${v}_near`, geo.near, mat, near, shadow, true)),
        far: add(makePool(`${tag}_v${v}_far`, geo.far, mat, far, false, true)),
      }));
    this.cactusPools = twoLodPools('R19_Cactus', assets.cacti, assets.cactusMat, 80, 700, true);
    this.coralPools = twoLodPools('Reef_Coral', assets.corals, assets.coralMat, 90, 420, true);
    this.seaFanPool = add(makePool('Reef_SeaFan', assets.seaFan, assets.seaFanMat, 420, false, true));
    this.seaGrassPool = add(makePool('Reef_SeaGrass', assets.sedge, assets.wetPlantMat, 1600, false, true));
    this.openGrassPool = add(makePool('Highland_Grass', assets.steppeGrass.mid, assets.woodGrassMat, 6500, false, true));
    this.openTurfPool = add(makePool('Highland_Turf', assets.woodlandGrass, assets.woodGrassMat, 6500, false, true));
    this.reedNearPool = add(makePool('R8_Reed_near', assets.reed.near, assets.wetPlantMat, 900, false, true));
    this.reedFarPool = add(makePool('R8_Reed_far', assets.reed.far, assets.wetPlantMat, 1600, false, true));
    this.sedgePool = add(makePool('Forest_Sedge', assets.sedge, assets.wetPlantMat, 3200, false, true));
    this.taroNearPool = add(makePool('R20_Taro_near', assets.taro.near, assets.wetPlantMat, 700, false, true));
    this.taroFarPool = add(makePool('R20_Taro_far', assets.taro.far, assets.wetPlantMat, 1400, false, true));
  }

  public setQualityTier(tier: QualityTier): void {
    this.tier = tier;
    const b = TIER_BUDGETS[tier];
    for (const sp of ALL_TREE_SPECIES) {
      this.treePools[sp].trunk.near.castShadow = b.castTreeShadows;
      this.treePools[sp].trunk.mid.receiveShadow = tier === 'high';
      this.treePools[sp].canopy.near.castShadow = b.castTreeShadows;
    }
    for (const { pool } of this.imposterPools) pool.castShadow = b.castTreeShadows;
    // Just past the tier's last shadow cascade (QualityManager.shadowMaxFar: 340 m Medium, 750 m High)
    for (const imp of this.assets.treeImposters) imp.shadowDist.value = tier === 'high' ? 800 : 390;
    this.fallenLogPool.castShadow = tier === 'high';
    this.scrubNearPool.castShadow = tier === 'high';
    this.assets.windUniforms.uImposterFade.value.set(b.treeFarDist * 0.80, b.treeFarDist * 1.00);
    this.dirty = true;
  }

  /** QA only: draw the hero (near) tree mesh out to `dist` metres, to compare mid/far LOD brightness against it. */
  public setQaNearLodDist(dist: number | null): void {
    this.qaNearLodDist = dist;
    this.dirty = true;
  }

  /** QA only: flat class colours (near = red, mid = green, imposter = blue, bark = yellow) for per-LOD pixel statistics. */
  public setQaTreeMask(on: boolean): void {
    const a = this.assets;
    const classes: Array<[THREE.Material, string]> = [
      ...a.canopyMats.map((m): [THREE.Material, string] => [m, 'vec3(1.0, 0.0, 0.0)']),
      ...a.canopyMidMats.map((m): [THREE.Material, string] => [m, 'vec3(0.0, 1.0, 0.0)']),
      ...a.treeImposters.map((t): [THREE.Material, string] => [t.material, 'vec3(0.0, 0.0, 1.0)']),
      [a.barkOakMat, 'vec3(1.0, 1.0, 0.0)'],
      [a.barkBirchMat, 'vec3(1.0, 1.0, 0.0)'],
    ];
    for (const [mat, color] of classes) {
      mat.defines = mat.defines ?? {};
      if (on) mat.defines.QA_TREE_MASK = color;
      else delete mat.defines.QA_TREE_MASK;
      mat.needsUpdate = true;
    }
  }

  /** Teleports, tier changes and QA shots: build everything in range now. */
  public forceRebuild(cameraPos: THREE.Vector3): void {
    this.dirty = true;
    this.diving = cameraPos.y < SEA_LEVEL - 1.5;
    this.streamChunks(cameraPos, Infinity);
    this.refill(cameraPos);
    this.runRefill(Infinity);
  }

  /** Per-frame: streams missing chunks inside a small time budget, refills the GPU pools after 12 m or when chunks arrived. */
  public update(cameraPos: THREE.Vector3): void {
    const diving = cameraPos.y < SEA_LEVEL - 1.5;
    if (diving !== this.diving) this.dirty = true;
    this.diving = diving;
    const moved = Number.isFinite(this.lastCamX) ? Math.hypot(cameraPos.x - this.lastCamX, cameraPos.z - this.lastCamZ) : Infinity;
    if (this.pending || moved >= 12 || this.dirty) {
      const wasPending = this.pending;
      this.streamChunks(cameraPos, BiomePropStreamer.STREAM_BUDGET_MS);
      if (wasPending && !this.pending) this.dirty = true;
    }
    if (moved >= 12 || this.dirty) this.refill(cameraPos);
    if (this.refillJob) this.runRefill(BiomePropStreamer.REFILL_BUDGET_MS);
  }

  private static readonly STREAM_BUDGET_MS = 3;
  /** A pool refill walks ~30k records in a forest (~13 ms on a laptop i5): it is spread over frames in slices this long. */
  private static readonly REFILL_BUDGET_MS = 2;
  /** Refill in progress; the pools keep showing the previous one until it commits. */
  private refillJob: Generator<void, void, void> | null = null;
  /** Refill output per pool (indexed by `pool.userData.poolIdx`), copied into the pools in one go when complete. */
  private scratchMat: Float32Array[] = [];
  private scratchCol: Float32Array[] = [];
  /** Per imposter set: the `aImp` attribute. */
  private scratchImpAttr: Float32Array[] = [];

  /** QA: commit a refill that is still being spread over frames. */
  public flushRefill(): void {
    this.runRefill(Infinity);
  }

  private runRefill(budgetMs: number): void {
    const job = this.refillJob;
    if (!job) return;
    const t0 = performance.now();
    while (!job.next().done) {
      if (performance.now() - t0 > budgetMs) return;
    }
    this.refillJob = null;
  }
  private pending = false;
  /** Camera under water: only the coral seas are streamed and drawn. */
  private diving = false;

  /** Builds missing chunk records nearest first until `budgetMs` is spent; `pending` tells whether work is left. */
  private streamChunks(cameraPos: THREE.Vector3, budgetMs: number): void {
    this.pending = false;
    const b = TIER_BUDGETS[this.tier];
    const camCx = Math.floor(cameraPos.x / CHUNK_SIZE);
    const camCz = Math.floor(cameraPos.z / CHUNK_SIZE);
    const R = Math.max(b.chunkRadius, b.openChunkRadius);
    const t0 = performance.now();
    const todo: Array<{ rec: ChunkPropCache; dist: number; cover: boolean }> = [];

    for (let dz = -R; dz <= R; dz++) {
      for (let dx = -R; dx <= R; dx++) {
        const cx = camCx + dx;
        const cz = camCz + dz;
        const x0 = cx * CHUNK_SIZE;
        const z0 = cz * CHUNK_SIZE;
        if (x0 + CHUNK_SIZE < TERRAIN_BOUNDS.minX || x0 > TERRAIN_BOUNDS.maxX) continue;
        if (z0 + CHUNK_SIZE < TERRAIN_BOUNDS.minZ || z0 > TERRAIN_BOUNDS.maxZ) continue;
        const key = `${cx},${cz}`;
        let rec = this.chunkCache.get(key);
        if (!rec) {
          rec = this.probeChunk(cx, cz);
          this.chunkCache.set(key, rec);
        }
        if (!this.inRange(rec, cameraPos, b)) continue;
        // Distance to the nearest point of the chunk
        const ex = Math.max(0, x0 - cameraPos.x, cameraPos.x - x0 - CHUNK_SIZE);
        const ez = Math.max(0, z0 - cameraPos.z, cameraPos.z - z0 - CHUNK_SIZE);
        const dist = Math.hypot(ex, ez);
        if (!rec.spawnsBuilt) todo.push({ rec, dist, cover: false });
        if (!rec.coverBuilt && dist < b.scrubDist + 30) todo.push({ rec, dist: dist + 60, cover: true });
      }
    }
    todo.sort((p, q) => p.dist - q.dist);
    for (const { rec, cover } of todo) {
      if (!cover) {
        this.buildSpawns(rec);
        this.clearArrivals(rec);
      } else {
        rec.coverJob ??= this.growCover(rec);
        while (!rec.coverJob.next().done) {
          if (performance.now() - t0 > budgetMs) { this.pending = true; return; }
        }
        rec.coverJob = null;
        rec.coverBuilt = true;
      }
      if (performance.now() - t0 > budgetMs) { this.pending = true; return; }
    }
  }

  private inRange(rec: ChunkPropCache, cam: THREE.Vector3, b: TierBudgets): boolean {
    if (this.diving ? !rec.hasReef : !rec.hasR11 && !rec.hasForest && !rec.hasOpen && !rec.hasReef) return false;
    const ring = Math.max(Math.abs(rec.cx - Math.floor(cam.x / CHUNK_SIZE)), Math.abs(rec.cz - Math.floor(cam.z / CHUNK_SIZE)));
    const d = Math.hypot((rec.cx + 0.5) * CHUNK_SIZE - cam.x, (rec.cz + 0.5) * CHUNK_SIZE - cam.z);
    if (this.diving || (rec.hasReef && !rec.hasOpen)) return ring <= 1;
    if (ring <= b.chunkRadius && d <= b.rockFarDist + CHUNK_SIZE * 0.85) return true;
    return rec.hasOpen && ring <= b.openChunkRadius && d <= b.openTreeFarDist + CHUNK_SIZE * 0.75;
  }

  private refill(cameraPos: THREE.Vector3): void {
    this.lastCamX = cameraPos.x;
    this.lastCamZ = cameraPos.z;
    this.dirty = false;
    const b = TIER_BUDGETS[this.tier];
    const active: ChunkPropCache[] = [];
    for (const [key, rec] of this.chunkCache) {
      const mx = (rec.cx + 0.5) * CHUNK_SIZE;
      const mz = (rec.cz + 0.5) * CHUNK_SIZE;
      // Evict stale CPU records so 20-region teleports keep bounded RAM
      if (Math.hypot(mx - cameraPos.x, mz - cameraPos.z) > Math.max(1850, b.openTreeFarDist + 900)) this.chunkCache.delete(key);
      else if (rec.spawnsBuilt && this.inRange(rec, cameraPos, b)) active.push(rec);
    }
    if (active.length === 0 && !this.plantsInRange(cameraPos.x, cameraPos.z, b)) {
      this.refillJob = null;
      this.clearAllCounts();
      return;
    }
    active.sort((p, q) => p.cz - q.cz || p.cx - q.cx); // stable instance order regardless of build order
    this.refillJob = this.fillInstancePools(active, cameraPos.x, cameraPos.z, b);
  }

  private plants: StaticPlants | null = null;

  public setStaticPlants(plants: StaticPlants): void {
    this.plants = plants;
    this.dirty = true;
  }

  private plantsInRange(x: number, z: number, b: TierBudgets): boolean {
    const p = this.plants;
    return !!p && !this.diving && Math.hypot(p.x - x, p.z - z) < p.reach + b.openTreeFarDist;
  }

  private clearAllCounts(): void {
    for (let i = 0; i < this.allPools.length; i++) {
      this.allPools[i].count = 0;
    }
  }

  /** Empty record with region flags only (5 blend lookups). */
  private probeChunk(cx: number, cz: number): ChunkPropCache {
    const x0 = cx * CHUNK_SIZE;
    const z0 = cz * CHUNK_SIZE;
    const rec: ChunkPropCache = {
      key: `${cx},${cz}`,
      cx,
      cz,
      hasR11: false,
      hasForest: false,
      hasOpen: false,
      hasReef: false,
      spawnsBuilt: false,
      coverBuilt: false,
      coverJob: null,
      stones: { stone: { boulders: [], formations: [] }, snow: { boulders: [], formations: [] } },
      iceSpires: [],
      openGrass: [],
      openTurf: [],
      openScrub: [],
      leafShrubs: [],
      cacti: [],
      corals: [],
      seaFans: [],
      seaGrass: [],
      rockFormations: [],
      boulders: [],
      steppeShrubs: [],
      steppeGrassShort: [],
      steppeGrassMid: [],
      steppeGrassTall: [],
      deadBranches: [],
      trees: Object.fromEntries(ALL_TREE_SPECIES.map((sp) => [sp, [] as PropInstanceRec[]])) as Record<TreeSpecies, PropInstanceRec[]>,
      mossBoulders: [],
      reeds: [],
      sedges: [],
      taros: [],
      ferns: [],
      woodlandGrass: [],
      fallenLogs: [],
      mushrooms: [],
      leafDecals: [],
    };

    // Fast coarse check on 5 points (4 corners + center) of chunk: skip chunks with zero [11] or [2]
    const probes: Array<[number, number]> = [
      [x0 + 120, z0 + 120],
      [x0 + 10, z0 + 10],
      [x0 + 230, z0 + 10],
      [x0 + 10, z0 + 230],
      [x0 + 230, z0 + 230],
    ];
    for (const [px, pz] of probes) {
      const offshore = offshoreRegionAt(px, pz, this.seed);
      if (offshore !== undefined) {
        if (offshore === '6' || offshore === '6b') rec.hasReef = true;
        if (offshore !== null && offshore in OPEN_LOOKS) rec.hasOpen = true;
        continue;
      }
      const bl = getRegionBlend(px, pz, this.seed);
      if (weightOf(bl, '11') > 0.20) rec.hasR11 = true;
      if (FOREST_REGIONS.some((id) => weightOf(bl, id) > 0.20)) rec.hasForest = true;
      if (OPEN_REGIONS.some((id) => weightOf(bl, id) > 0.20)) rec.hasOpen = true;
    }
    if (!rec.hasR11 && !rec.hasForest && !rec.hasOpen && !rec.hasReef) rec.spawnsBuilt = rec.coverBuilt = true;
    return rec;
  }

  private buildSpawns(rec: ChunkPropCache): void {
    const { cx, cz } = rec;
    const x0 = cx * CHUNK_SIZE;
    const z0 = cz * CHUNK_SIZE;
    rec.spawnsBuilt = true;
    const tmpN = new THREE.Vector3();
    // 1. Primary 14 m deterministic grid (exact total count & clearances matching WorldScatter.ts for [11] and [2]!)
    const legacySpawns = collectSpawns(cx, cz, this.seed);
    const r11LegacySpires: Array<{ sp: SpawnPlacement; idx: number; slope: number; ridgeScore: number; isS1Hero: boolean }> = [];

    // Stage 1 and Stage 2 regions count separately, so [11]/[2] chunks keep their approved per-index hashes at borders
    let stage1Idx = 0;
    let stage2Idx = 5000;
    let stage4Idx = 9000;
    for (const sp of legacySpawns) {
      const idx = sp.region === '11' || sp.region === '2' ? stage1Idx++ : STAGE4_REGIONS.has(sp.region) ? stage4Idx++ : stage2Idx++;
      const ix = Math.floor(sp.x / 14);
      const iz = Math.floor(sp.z / 14);
      const h0 = scatterHash(ix, iz, 100 + idx, this.seed);
      const h1 = scatterHash(ix, iz, 200 + idx, this.seed);

      if (sp.region === '11') {
        if (sp.kind === 'spire') {
          const slope = approxSlopeAndNormal(sp.x, sp.z, this.seed, tmpN);
          const ridgeN = fbm2D(sp.x * 0.0044, sp.z * 0.0044, this.seed + 911, 2);
          const ridgeScore = ridgeN + Math.min(1, slope / 20) * 0.34;
          const isS1Hero = Math.hypot(sp.x - V2_SHOT_ANCHORS.s1Cam.x, sp.z - V2_SHOT_ANCHORS.s1Cam.z) < 115;
          r11LegacySpires.push({ sp, idx, slope, ridgeScore, isS1Hero });
        } else if (sp.kind === 'rock') {
          rec.boulders.push({
            x: sp.x, y: sp.y, z: sp.z, rotY: sp.rot, tiltX: 0, tiltZ: 0,
            scale: sp.scale, variant: Math.floor(h0 * 2) % 2, tintIdx: 0, prio: h1,
          });
        } else if (sp.kind === 'bush') {
          rec.steppeShrubs.push({
            x: sp.x, y: sp.y, z: sp.z, rotY: sp.rot, tiltX: 0, tiltZ: 0,
            scale: sp.scale * 1.15, variant: 0,
            tintIdx: Math.floor(h0 * STEPPE_SCRUB_TINTS.length), prio: h1,
          });
        }
      } else if (sp.region === '2') {
        if (sp.kind === 'broadleaf') {
          if (sp.isElder) {
            rec.trees.elder.push({
              x: sp.x, y: sp.y, z: sp.z, rotY: sp.rot, tiltX: 0, tiltZ: 0,
              scale: sp.scale, variant: 0,
              tintIdx: Math.floor(h0 * OAK_TINTS.length), prio: 0,
            });
          } else {
            // Cluster Birch/Willow vs Ancient Oak softly by grove noise so [2] has distinct natural stands!
            const groveN = fbm2D(sp.x * 0.0085, sp.z * 0.0085, this.seed + 311, 2);
            const isBirch = groveN + (h0 - 0.5) * 0.36 > 0.54;
            const targetArr = isBirch ? rec.trees.birch : rec.trees.oak;
            targetArr.push({
              x: sp.x, y: sp.y, z: sp.z, rotY: sp.rot, tiltX: 0, tiltZ: 0,
              scale: sp.scale, variant: 0,
              tintIdx: Math.floor(h1 * 4), prio: h0,
            });
          }
        } else if (sp.kind === 'mushroom') {
          rec.mushrooms.push({
            x: sp.x, y: sp.y, z: sp.z, rotY: sp.rot, tiltX: 0, tiltZ: 0,
            scale: sp.scale * 1.35, variant: 0, tintIdx: 0, prio: h1,
          });
        }
      } else if (sp.kind === 'coral') {
        this.placeReef(rec, sp, idx, h0, h1);
      } else if (sp.region in OPEN_LOOKS) {
        this.placeOpenSpawn(rec, sp, idx, h0, h1);
      } else {
        const base = { x: sp.x, y: sp.y, z: sp.z, rotY: sp.rot, tiltX: 0, tiltZ: 0, variant: 0, tintIdx: Math.floor(h1 * 4), prio: h0 };
        switch (sp.kind) {
          case 'darkleaf': rec.trees.mistoak.push({ ...base, scale: sp.scale }); break;
          case 'conifer': rec.trees.spruce.push({ ...base, scale: sp.scale * 0.98 }); break;
          case 'jungle': rec.trees.rainforest.push({ ...base, scale: sp.scale }); break;
          case 'broadleaf': rec.trees.oak.push({ ...base, scale: sp.scale * 0.92 }); break;
          case 'swamptree': rec.trees.willow.push({ ...base, scale: sp.scale }); break;
          case 'deadtree': rec.trees.snag.push({ ...base, scale: sp.scale }); break;
          case 'reed': rec.reeds.push({ ...base, scale: sp.scale * 0.92 }); break;
          case 'bush': rec.taros.push({ ...base, scale: sp.scale * 1.05 }); break;
          case 'mushroom': rec.mushrooms.push({ ...base, scale: sp.scale * 1.35 }); break;
          case 'rock': rec.mossBoulders.push({ ...base, y: sp.y - 0.10 * sp.scale, scale: sp.scale, variant: Math.floor(h1 * 2) % 2 }); break;
          default: break;
        }
      }
    }

    // 1b. Region [11] slope/ridge clustering of rock formations:
    // Preserves exact total spire count per chunk & keeps S1 right-hand hero crag anchored,
    // while pulling open-flat "gravestone" spires into multi-variant ridge clusters with clear open gaps!
    if (r11LegacySpires.length > 0) {
      const anchors = r11LegacySpires.filter((s) => !s.isS1Hero && s.ridgeScore >= 0.57);
      // Fallback: if chunk is a gentle slope without high ridgeScore, pick top 35% highest-scoring spots as cluster hubs
      if (anchors.length === 0) {
        const nonHero = r11LegacySpires.filter((s) => !s.isS1Hero).sort((a, b) => b.ridgeScore - a.ridgeScore);
        const keepN = Math.max(1, Math.ceil(nonHero.length * 0.35));
        for (let k = 0; k < Math.min(keepN, nonHero.length); k++) anchors.push(nonHero[k]);
      }
      const anchorSet = new Set(anchors);
      let orphanCounter = 0;

      for (const item of r11LegacySpires) {
        const sp = item.sp;
        const ix = Math.floor(sp.x / 14);
        const iz = Math.floor(sp.z / 14);
        const hVar = scatterHash(ix, iz, 501 + item.idx, this.seed);
        const hSx = scatterHash(ix, iz, 502 + item.idx, this.seed);
        const hSy = scatterHash(ix, iz, 503 + item.idx, this.seed);
        const hSz = scatterHash(ix, iz, 504 + item.idx, this.seed);
        const hTx = scatterHash(ix, iz, 505 + item.idx, this.seed);
        const hTz = scatterHash(ix, iz, 506 + item.idx, this.seed);

        let rx = sp.x;
        let ry = sp.y;
        let rz = sp.z;

        if (!item.isS1Hero && !anchorSet.has(item) && anchors.length > 0) {
          const hub = anchors[orphanCounter % anchors.length].sp;
          orphanCounter++;
          // Try deterministic ridge-cluster offsets (11..28 m from hub) avoiding roads, pads, farms & water
          for (let attempt = 0; attempt < 6; attempt++) {
            const ang = scatterHash(ix, iz, 520 + attempt * 3 + item.idx, this.seed) * Math.PI * 2;
            const dist = 10.5 + scatterHash(ix, iz, 521 + attempt * 3 + item.idx, this.seed) * 18.5;
            const cx2 = hub.x + Math.cos(ang) * dist;
            const cz2 = hub.z + Math.sin(ang) * dist;
            if (cx2 < x0 || cx2 >= x0 + CHUNK_SIZE || cz2 < z0 || cz2 >= z0 + CHUNK_SIZE) continue;
            if (getHubMask(cx2, cz2) > 0.05 || isNearRoad(cx2, cz2) || insideSitePad(cx2, cz2, 0.96)) continue;
            if (isFarmland(cx2, cz2, this.seed) || isFarmyard(cx2, cz2, this.seed)) continue;
            const cy2 = getVisualTerrainHeight(cx2, cz2, this.seed);
            if (cy2 < SEA_LEVEL + 1.0 || getWaterDepthAtHeight(cx2, cz2, cy2) > 0.02) continue;
            rx = cx2;
            ry = cy2;
            rz = cz2;
            break;
          }
        }

        // Preserve S1 hero right-hand monolith silhouette class (v0 stepped twin crag, clean broken top);
        // distribute all other formations across all 6 distinct geological silhouettes with non-uniform scale!
        const variant = item.isS1Hero ? 0 : Math.floor(hVar * 6) % 6;
        const scaleX = item.isS1Hero ? sp.scale : sp.scale * (0.80 + hSx * 0.44);
        const scaleY = item.isS1Hero ? sp.scale : sp.scale * (0.68 + hSy * 0.48);
        const scaleZ = item.isS1Hero ? sp.scale : sp.scale * (0.80 + hSz * 0.44);
        const tiltX = item.isS1Hero ? 0 : (hTx - 0.5) * 0.11;
        const tiltZ = item.isS1Hero ? 0 : (hTz - 0.5) * 0.11;

        rec.rockFormations.push({
          x: rx, y: ry, z: rz,
          rotY: sp.rot,
          tiltX, tiltZ,
          scale: sp.scale,
          scaleX, scaleY, scaleZ,
          variant,
          tintIdx: 0,
          prio: 0,
        });
      }
    }

  }

  /** Biome-driven ground cover on 8 m sub-cells. Yields after every column so it can be spread over frames. */
  private *growCover(rec: ChunkPropCache): Generator<void, void, void> {
    const x0 = rec.cx * CHUNK_SIZE;
    const z0 = rec.cz * CHUNK_SIZE;
    const tmpN = new THREE.Vector3();
    const subCell = 8;
    for (let gx = x0 + subCell * 0.5; gx < x0 + CHUNK_SIZE; gx += subCell) {
      yield;
      for (let gz = z0 + subCell * 0.5; gz < z0 + CHUNK_SIZE; gz += subCell) {
        const sx = Math.floor(gx / subCell);
        const sz = Math.floor(gz / subCell);
        const x = gx + (scatterHash(sx, sz, 201, this.seed) - 0.5) * subCell * 0.88;
        const z = gz + (scatterHash(sx, sz, 202, this.seed) - 0.5) * subCell * 0.88;

        if (getHubMask(x, z) > 0.05) continue;
        if (isNearRoad(x, z)) continue;
        if (insideSitePad(x, z, 0.92)) continue;

        const blend = getRegionBlend(x, z, this.seed);
        const offshore = offshoreRegionAt(x, z, this.seed);
        if (offshore === null) continue;
        const reg = offshore ?? dominantOf(blend);
        const highland = reg in OPEN_LOOKS;
        if (reg !== '11' && !highland && !(FOREST_REGIONS as readonly string[]).includes(reg)) continue;
        if (highland && OPEN_LOOKS[reg as OpenRegion].grass === 0) continue;

        const hasTile = !terrainData.isActive || terrainData.hasTileAtWorld(x, z);
        const y = hasTile ? getTerrainHeight(x, z, this.seed) : getVisualTerrainHeight(x, z, this.seed);
        const waterY = getWaterSurfaceHeight(x, z);
        if (y < SEA_LEVEL + 0.5 || y < waterY + 0.15) continue;

        const slope = approxSlopeAndNormal(x, z, this.seed, tmpN);
        const moist = hasTile && terrainData.isActive ? terrainData.sampleGameplayMoisture(x, z) : 0.25;
        const clusterN = fbm2D(x * 0.032, z * 0.032, this.seed + 709, 2);
        const nearVerge = isNearRoad(x + 9, z) || isNearRoad(x - 9, z) || isNearRoad(x, z + 9) || isNearRoad(x, z - 9);

        if (reg === '11') {
          // Steppe clustering rules: soil flats, road verges & slight moisture hollows favor scrub & dry grass tufts; steep gravel ridges stay bare!
          if (slope > 26) continue;
          const patchWeight = Math.max(0, Math.min(1, (clusterN - 0.14) * 2.0 + (nearVerge ? 0.48 : 0) + moist * 0.52 - Math.max(0, slope - 10) * 0.028));
          const uRoll = scatterHash(sx, sz, 205, this.seed);

          // Richer multi-shrub steppe clusters along hillfoots, soil hollows & verges (visible through mid-distance!)
          // Keep flat compacted gravel right beside S1's foreground opening sparser so open red earth & gravel read cleanly.
          const distToS1Fg = Math.hypot(x - V2_SHOT_ANCHORS.s1Cam.x, z - V2_SHOT_ANCHORS.s1Cam.z);
          const fgSparse = distToS1Fg < 28 ? 0.45 : 1.0;
          if (patchWeight > 0.30 && slope < 22 && uRoll < 0.44 * patchWeight * fgSparse) {
            const clumpN = distToS1Fg < 28 ? 1 : patchWeight > 0.60 ? 3 : patchWeight > 0.40 ? 2 : 1;
            for (let k = 0; k < clumpN; k++) {
              const ox = k === 0 ? 0 : (scatterHash(sx, sz, 210 + k * 5, this.seed) - 0.5) * 4.2;
              const oz = k === 0 ? 0 : (scatterHash(sx, sz, 211 + k * 5, this.seed) - 0.5) * 4.2;
              const bx = x + ox;
              const bz = z + oz;
              if (k > 0 && (isNearRoad(bx, bz) || insideSitePad(bx, bz, 0.92))) continue;
              const by = k === 0 ? y : (hasTile ? getTerrainHeight(bx, bz, this.seed) : getVisualTerrainHeight(bx, bz, this.seed));
              rec.steppeShrubs.push({
                x: bx, y: by, z: bz,
                rotY: scatterHash(sx, sz, 206 + k * 5, this.seed) * Math.PI * 2,
                tiltX: 0, tiltZ: 0,
                scale: (distToS1Fg < 24 ? 0.52 : 0.72) + scatterHash(sx, sz, 207 + k * 5, this.seed) * (distToS1Fg < 24 ? 0.36 : 0.88),
                variant: 0,
                tintIdx: Math.floor(scatterHash(sx, sz, 208 + k * 5, this.seed) * STEPPE_SCRUB_TINTS.length),
                prio: scatterHash(sx, sz, 209 + k * 5, this.seed),
              });
            }
          }

          // Sparse weathered dead branches on arid red earth
          if (slope < 16 && scatterHash(sx, sz, 220, this.seed) < 0.055) {
            rec.deadBranches.push({
              x, y: y - 0.02, z,
              rotY: scatterHash(sx, sz, 221, this.seed) * Math.PI * 2,
              tiltX: Math.atan2(tmpN.z, tmpN.y) * 0.65,
              tiltZ: -Math.atan2(tmpN.x, tmpN.y) * 0.65,
              scale: 0.72 + scatterHash(sx, sz, 222, this.seed) * 0.68,
              variant: 0, tintIdx: 0, prio: scatterHash(sx, sz, 223, this.seed),
            });
          }

          // 3-height dry steppe grass tuft clumps (spawn 1-3 tufts tightly grouped inside favorable patches)
          if (patchWeight > 0.20) {
            const clumpCount = patchWeight > 0.62 ? 6 : patchWeight > 0.40 ? 4 : 2;
            for (let k = 0; k < clumpCount; k++) {
              const pRoll = scatterHash(sx, sz, 240 + k * 7, this.seed);
              if (pRoll > 0.3 + 0.62 * patchWeight) continue;
              const ox = (scatterHash(sx, sz, 241 + k * 7, this.seed) - 0.5) * 6.4;
              const oz = (scatterHash(sx, sz, 242 + k * 7, this.seed) - 0.5) * 6.4;
              const tx = x + ox;
              const tz = z + oz;
              if (isNearRoad(tx, tz)) continue;
              const ty = hasTile ? getTerrainHeight(tx, tz, this.seed) : getVisualTerrainHeight(tx, tz, this.seed);
              const hPick = scatterHash(sx, sz, 243 + k * 7, this.seed);
              const targetGrass =
                hPick < 0.50 || distToS1Fg < 6 ? rec.steppeGrassShort
                : hPick < 0.84 ? rec.steppeGrassMid
                : rec.steppeGrassTall;
              targetGrass.push({
                x: tx, y: ty, z: tz,
                rotY: scatterHash(sx, sz, 244 + k * 7, this.seed) * Math.PI * 2,
                tiltX: 0, tiltZ: 0,
                scale: 0.78 + scatterHash(sx, sz, 245 + k * 7, this.seed) * 0.46,
                variant: 0,
                tintIdx: Math.floor(scatterHash(sx, sz, 246 + k * 7, this.seed) * STEPPE_GRASS_TINTS.length),
                prio: scatterHash(sx, sz, 247 + k * 7, this.seed),
              });
            }
          }
        } else if (highland) {
          this.growOpenCover(rec, reg as OpenRegion, sx, sz, x, z, slope, clusterN, hasTile);
        } else if (reg !== '2') {
          this.growWetForestFloor(rec, reg as '13' | '20' | '8', { sx, sz, x, y, z, slope, n: tmpN, moist, clusterN, hasTile });
        } else {
          // Woodland understory driven by real `sampleTreeCanopyDensity`, moisture, slope & glades!
          if (slope > 28) continue;
          const canopyDens = sampleTreeCanopyDensity(x, z, this.seed, '2');

          // 1. Leaf-litter ground decals under trees (reinforces existing PBR `forest_leaves_03` rule!)
          if (canopyDens > 0.14 && slope < 18 && scatterHash(sx, sz, 301, this.seed) < 0.58 * Math.min(1, canopyDens + 0.22)) {
            rec.leafDecals.push({
              x, y, z,
              rotY: scatterHash(sx, sz, 302, this.seed) * Math.PI * 2,
              tiltX: Math.atan2(tmpN.z, tmpN.y),
              tiltZ: -Math.atan2(tmpN.x, tmpN.y),
              scale: 0.95 + scatterHash(sx, sz, 303, this.seed) * 0.85,
              variant: 0, tintIdx: 0, prio: scatterHash(sx, sz, 304, this.seed),
            });
          }

          // 2. Lush woodland ferns clustering beneath shaded trees & moist hollows
          const fernChance = (0.28 + canopyDens * 0.62 + moist * 0.35) * Math.max(0.35, clusterN);
          if (slope < 22 && scatterHash(sx, sz, 310, this.seed) < fernChance * 0.82) {
            const count = canopyDens > 0.35 ? 2 : 1;
            for (let k = 0; k < count; k++) {
              const ox = (scatterHash(sx, sz, 311 + k * 5, this.seed) - 0.5) * 2.4;
              const oz = (scatterHash(sx, sz, 312 + k * 5, this.seed) - 0.5) * 2.4;
              const fx = x + ox;
              const fz = z + oz;
              if (isNearRoad(fx, fz)) continue;
              const fy = hasTile ? getTerrainHeight(fx, fz, this.seed) : getVisualTerrainHeight(fx, fz, this.seed);
              rec.ferns.push({
                x: fx, y: fy, z: fz,
                rotY: scatterHash(sx, sz, 313 + k * 5, this.seed) * Math.PI * 2,
                tiltX: 0, tiltZ: 0,
                scale: 0.82 + scatterHash(sx, sz, 314 + k * 5, this.seed) * 0.68,
                variant: 0,
                tintIdx: Math.floor(scatterHash(sx, sz, 315 + k * 5, this.seed) * FERN_TINTS.length),
                prio: scatterHash(sx, sz, 316 + k * 5, this.seed),
              });
            }
          }

          // 3. Woodland grass & sedge tufts (flourish in sunlit glades & along path verges)
          const gladeFactor = 1.0 - Math.min(0.65, canopyDens * 0.72) + (nearVerge ? 0.35 : 0);
          if (slope < 24 && scatterHash(sx, sz, 330, this.seed) < 0.64 * gladeFactor) {
            const tufts = gladeFactor > 0.70 ? 2 : 1;
            for (let k = 0; k < tufts; k++) {
              const ox = (scatterHash(sx, sz, 331 + k * 5, this.seed) - 0.5) * 2.6;
              const oz = (scatterHash(sx, sz, 332 + k * 5, this.seed) - 0.5) * 2.6;
              const tx = x + ox;
              const tz = z + oz;
              if (isNearRoad(tx, tz)) continue;
              const ty = hasTile ? getTerrainHeight(tx, tz, this.seed) : getVisualTerrainHeight(tx, tz, this.seed);
              rec.woodlandGrass.push({
                x: tx, y: ty, z: tz,
                rotY: scatterHash(sx, sz, 333 + k * 5, this.seed) * Math.PI * 2,
                tiltX: 0, tiltZ: 0,
                scale: 0.72 + scatterHash(sx, sz, 334 + k * 5, this.seed) * 0.55,
                variant: 0,
                tintIdx: Math.floor(scatterHash(sx, sz, 335 + k * 5, this.seed) * WOOD_GRASS_TINTS.length),
                prio: scatterHash(sx, sz, 336 + k * 5, this.seed),
              });
            }
          }

          // 4. Fallen mossy logs on gentle forest floor
          if (slope < 15 && canopyDens > 0.16 && scatterHash(sx, sz, 350, this.seed) < 0.058) {
            rec.fallenLogs.push({
              x, y: y - 0.04, z,
              rotY: scatterHash(sx, sz, 351, this.seed) * Math.PI * 2,
              tiltX: Math.atan2(tmpN.z, tmpN.y) * 0.85,
              tiltZ: -Math.atan2(tmpN.x, tmpN.y) * 0.85,
              scale: 0.78 + scatterHash(sx, sz, 352, this.seed) * 0.55,
              variant: 0, tintIdx: 0, prio: scatterHash(sx, sz, 353, this.seed),
            });
          }

          // 5. Small organic woodland mushroom clusters nestled in moist shade
          if (slope < 18 && canopyDens > 0.18 && scatterHash(sx, sz, 360, this.seed) < 0.14) {
            rec.mushrooms.push({
              x, y, z,
              rotY: scatterHash(sx, sz, 361, this.seed) * Math.PI * 2,
              tiltX: 0, tiltZ: 0,
              scale: 0.85 + scatterHash(sx, sz, 362, this.seed) * 0.65,
              variant: 0, tintIdx: 0, prio: scatterHash(sx, sz, 363, this.seed),
            });
          }
        }
      }
    }

  }

  /** Stage 3: one legacy low-poly placement -> real conifer, boulder, rock formation or ice cluster of its region. */
  private placeOpenSpawn(rec: ChunkPropCache, sp: SpawnPlacement, idx: number, h0: number, h1: number): void {
    const look = OPEN_LOOKS[sp.region as OpenRegion];
    const ix = Math.floor(sp.x / 14);
    const iz = Math.floor(sp.z / 14);
    const h = (k: number) => scatterHash(ix, iz, k + idx, this.seed);
    const base = { x: sp.x, y: sp.y, z: sp.z, rotY: sp.rot, tiltX: 0, tiltZ: 0, variant: 0, tintIdx: Math.floor(h1 * 12), prio: h0, reach: look.wooded ? ('wooded' as const) : ('open' as const) };
    const pickTint = (arr: THREE.Color[]) => arr[base.tintIdx % arr.length];
    const stones = rec.stones[look.rock];
    switch (sp.kind) {
      case 'conifer':
      case 'snowpine':
        rec.trees.spruce.push({ ...base, scale: sp.scale * 0.92, tint: look.spruce[base.tintIdx % look.spruce.length] });
        break;
      case 'broadleaf':
        if (look.broadleaf) {
          const pick = look.broadleaf.find((e) => h(631) <= e.upTo)!;
          rec.trees[pick.sp].push({ ...base, scale: sp.scale * pick.size, tint: pick.tint && pickTint(pick.tint) });
        } else {
          rec.trees[h0 < 0.5 ? 'birch' : 'oak'].push({ ...base, scale: sp.scale * 0.80 });
        }
        break;
      case 'palm':
        rec.trees.palm.push({ ...base, scale: sp.scale * (0.86 + h(632) * 0.30) });
        break;
      case 'cactus':
        rec.cacti.push({ ...base, scale: sp.scale, variant: h(633) < 0.5 ? 0 : h(633) < 0.75 ? 1 : 2, tint: NEUTRAL_WHITE });
        break;
      case 'bush':
        rec.leafShrubs.push({ ...base, scale: sp.scale * (0.62 + h(634) * 0.42), tint: look.bush ? pickTint(look.bush) : NEUTRAL_WHITE });
        break;
      case 'deadtree':
        if (look.deadwood) rec.trees.dead.push({ ...base, scale: sp.scale, tint: pickTint(look.deadwood) });
        else rec.trees.snag.push({ ...base, scale: sp.scale * 0.85 });
        break;
      case 'rock':
        stones.boulders.push({
          ...base, y: sp.y - 0.12 * sp.scale, scale: sp.scale,
          scaleX: sp.scale * (0.85 + h(601) * 0.45), scaleY: sp.scale * (0.75 + h(602) * 0.55), scaleZ: sp.scale * (0.85 + h(603) * 0.45),
          tiltX: (h(604) - 0.5) * 0.34, tiltZ: (h(605) - 0.5) * 0.34, variant: Math.floor(h0 * 2) % 2, tint: look.stone,
        });
        break;
      case 'spire':
        stones.formations.push({
          ...base, scale: sp.scale,
          scaleX: sp.scale * (0.80 + h(611) * 0.40), scaleY: sp.scale * (0.62 + h(612) * 0.46), scaleZ: sp.scale * (0.80 + h(613) * 0.40),
          tiltX: (h(614) - 0.5) * 0.10, tiltZ: (h(615) - 0.5) * 0.10, variant: Math.floor(h(616) * 6) % 6, tint: look.stone,
        });
        break;
      case 'icespire':
        rec.iceSpires.push({
          ...base, scale: sp.scale, scaleX: sp.scale * 0.92, scaleY: sp.scale * (0.72 + h(621) * 0.42), scaleZ: sp.scale * 0.92,
          tiltX: (h(622) - 0.5) * 0.08, tiltZ: (h(623) - 0.5) * 0.08, variant: Math.floor(h0 * 2) % 2,
        });
        break;
      default:
        break;
    }
  }

  /** One coral head with the sea fans and sea grass that grow around it. */
  private placeReef(rec: ChunkPropCache, sp: SpawnPlacement, idx: number, h0: number, h1: number): void {
    const ix = Math.floor(sp.x / 14);
    const iz = Math.floor(sp.z / 14);
    const h = (k: number) => scatterHash(ix, iz, k + idx, this.seed);
    const rec0 = (x: number, y: number, z: number, scale: number, tint: THREE.Color): PropInstanceRec => ({
      x, y, z, rotY: h0 * 6.28 + x, tiltX: 0, tiltZ: 0, scale, variant: 0, tintIdx: 0, prio: h1, tint,
    });
    const patchHue = Math.floor(fbm2D(sp.x * 0.03, sp.z * 0.03, this.seed + 1601, 2) * 12) % CORAL_TINTS.length;
    const hue = h(641) < 0.45 ? patchHue : Math.floor(h(642) * CORAL_TINTS.length);
    const v = h(643);
    rec.corals.push({
      ...rec0(sp.x, sp.y - 0.05, sp.z, sp.scale * 0.82, CORAL_TINTS[hue]), rotY: sp.rot, variant: v < 0.42 ? 0 : v < 0.70 ? 1 : 2,
      tiltX: (h(644) - 0.5) * 0.20, tiltZ: (h(645) - 0.5) * 0.20,
    });
    const around = (k: number, r0: number, r1: number): [number, number, number] => {
      const a = h(650 + k) * Math.PI * 2;
      const d = sp.scale * (r0 + h(660 + k) * r1);
      const x = sp.x + Math.cos(a) * d;
      const z = sp.z + Math.sin(a) * d;
      return [x, getVisualTerrainHeight(x, z, this.seed), z];
    };
    if (h(646) < 0.45) rec.seaFans.push(rec0(...around(0, 0.7, 0.6), 0.8 + h(647) * 1.1, SEA_FAN_TINTS[Math.floor(h(648) * SEA_FAN_TINTS.length)]));
    if (h(649) < 0.55) for (let k = 1; k < 5; k++) rec.seaGrass.push(rec0(...around(k, 0.8, 1.6), 0.9 + h(670 + k) * 1.0, SEA_GRASS_TINTS[Math.floor(h(680 + k) * SEA_GRASS_TINTS.length)]));
  }

  /** Wind-cropped grass tufts and low shrubs of one 8 m cell, gathered in patches and kept off steep rock. */
  private growOpenCover(rec: ChunkPropCache, reg: OpenRegion, sx: number, sz: number, cx: number, cz: number, slope: number, clusterN: number, hasTile: boolean): void {
    if (slope > 26) return;
    const look = OPEN_LOOKS[reg];
    const h = (k: number) => scatterHash(sx, sz, k, this.seed);
    const patch = Math.max(look.evenness ?? 0, Math.min(1, (clusterN - 0.26) * 3.4)) * (1 - Math.max(0, slope - 14) / 12);
    const put = (arr: PropInstanceRec[], salt: number, tints: THREE.Color[], size: [number, number], spread: number) => {
      const x = cx + (h(salt) - 0.5) * spread;
      const z = cz + (h(salt + 1) - 0.5) * spread;
      if (isNearRoad(x, z)) return;
      const y = hasTile ? getTerrainHeight(x, z, this.seed) : getVisualTerrainHeight(x, z, this.seed);
      arr.push({
        x, y: y - 0.03, z, rotY: h(salt + 2) * Math.PI * 2, tiltX: 0, tiltZ: 0, scale: size[0] + h(salt + 3) * (size[1] - size[0]),
        variant: 0, tintIdx: 0, prio: h(salt + 4), tint: tints[Math.floor(h(salt + 5) * tints.length) % tints.length],
      });
    };
    for (let k = 0; k < (look.tufts ?? 6); k++) {
      const salt = k < 6 ? 700 + k * 8 : 2000 + k * 8;
      if (h(salt) < look.grass * patch) put(look.greenGrass ? rec.openTurf : rec.openGrass, salt + 1, look.grassTint, look.tuftSize ?? [0.65, 1.45], look.tufts ? 8 : 6.5);
    }
    if (h(760) < look.shrub * patch * 1.6) put(rec.openScrub, 761, look.shrubTint, [0.55, 1.15], 4.0);
  }

  /** Understory of one 8 m cell in the Stage 2 forests: ferns, sedge, taro, logs, mushrooms and litter per biome. */
  private growWetForestFloor(
    rec: ChunkPropCache,
    reg: '13' | '20' | '8',
    c: { sx: number; sz: number; x: number; y: number; z: number; slope: number; n: THREE.Vector3; moist: number; clusterN: number; hasTile: boolean },
  ): void {
    if (c.slope > 28) return;
    const h = (k: number) => scatterHash(c.sx, c.sz, k, this.seed);
    const canopy = sampleTreeCanopyDensity(c.x, c.z, this.seed, reg);
    const scatter = (arr: PropInstanceRec[], salt: number, count: number, chance: number, spread: number, size: [number, number]) => {
      for (let k = 0; k < count; k++) {
        const s0 = salt + k * 7;
        if (h(s0) > chance) continue;
        const x = c.x + (h(s0 + 1) - 0.5) * spread;
        const z = c.z + (h(s0 + 2) - 0.5) * spread;
        if (isNearRoad(x, z)) continue;
        const y = c.hasTile ? getTerrainHeight(x, z, this.seed) : getVisualTerrainHeight(x, z, this.seed);
        arr.push({
          x, y, z, rotY: h(s0 + 3) * Math.PI * 2, tiltX: 0, tiltZ: 0,
          scale: size[0] + h(s0 + 4) * (size[1] - size[0]), variant: 0, tintIdx: Math.floor(h(s0 + 5) * 12), prio: h(s0 + 6),
        });
      }
    };
    const groundTilt = { tiltX: Math.atan2(c.n.z, c.n.y), tiltZ: -Math.atan2(c.n.x, c.n.y) };

    const litter = reg === '13' ? 0.62 : reg === '20' ? 0.30 : 0.16;
    if (canopy > 0.14 && c.slope < 18 && h(401) < litter * Math.min(1, canopy + 0.25)) {
      rec.leafDecals.push({ x: c.x, y: c.y, z: c.z, rotY: h(402) * Math.PI * 2, ...groundTilt, scale: 0.95 + h(403) * 0.85, variant: 0, tintIdx: 0, prio: h(404) });
    }
    if (reg === '13') {
      scatter(rec.ferns, 410, 4, (0.30 + canopy * 0.45) * Math.max(0.45, c.clusterN * 1.5), 6.0, [0.75, 1.45]);
      scatter(rec.sedges, 440, 2, 0.26 + c.moist * 0.30, 5.5, [0.60, 1.10]);
    } else if (reg === '20') {
      scatter(rec.ferns, 410, 4, (0.42 + canopy * 0.42) * Math.max(0.55, c.clusterN * 1.6), 7.0, [0.90, 1.75]);
      scatter(rec.taros, 440, 3, (0.15 + canopy * 0.20 + c.moist * 0.16) * Math.max(0.45, c.clusterN * 1.6), 7.0, [0.65, 1.45]);
      scatter(rec.sedges, 490, 1, 0.22, 6.0, [0.60, 1.05]);
    } else {
      scatter(rec.sedges, 430, 4, (0.40 + c.moist * 0.36) * Math.max(0.5, c.clusterN * 1.6), 7.0, [0.65, 1.45]);
      scatter(rec.ferns, 410, 1, canopy * 0.35, 4.0, [0.70, 1.10]);
    }
    const logChance = reg === '8' ? 0.040 : 0.060;
    if (c.slope < 15 && h(470) < logChance && (reg === '8' || canopy > 0.16)) {
      rec.fallenLogs.push({ x: c.x, y: c.y - 0.04, z: c.z, rotY: h(471) * Math.PI * 2, tiltX: groundTilt.tiltX * 0.85, tiltZ: groundTilt.tiltZ * 0.85, scale: 0.85 + h(472) * 0.70, variant: 0, tintIdx: 0, prio: h(473) });
    }
    if (c.slope < 18 && canopy > 0.18) scatter(rec.mushrooms, 480, 1, 0.16, 3.0, [0.85, 1.60]);
  }

  /** Writes the pools' next contents into scratch buffers, yielding between chunks, then commits them all at once. */
  private *fillInstancePools(
    chunks: ChunkPropCache[],
    camX: number,
    camZ: number,
    b: TierBudgets,
  ): Generator<void, void, void> {
    if (this.poolCounts.length !== this.allPools.length) this.poolCounts = new Int32Array(this.allPools.length);
    const counts = this.poolCounts;
    counts.fill(0);

    const push = (pool: THREE.InstancedMesh, r: PropInstanceRec, tint: THREE.Color | null) => {
      const pi = pool.userData.poolIdx as number;
      const idx = counts[pi];
      if (idx >= pool.instanceMatrix.count) return;
      const mat = (this.scratchMat[pi] = growScratch(this.scratchMat[pi], (idx + 1) * 16));
      mat.set(r.mat ?? recMatrix(r), idx * 16);
      const col = (this.scratchCol[pi] = growScratch(this.scratchCol[pi], (idx + 1) * 3));
      (tint ?? NEUTRAL_WHITE).toArray(col, idx * 3);
      counts[pi] = idx + 1;
    };

    // Thousands per rebuild: write yaw + uniform scale straight into the buffers instead of going through Object3D
    const impOut = this.imposterPools.map(({ pool }) => ({ pi: pool.userData.poolIdx as number, n: 0 }));
    const pushImposter = (sp: TreeSpecies, r: PropInstanceRec, tint: THREE.Color, shadowOnly: boolean) => {
      const set = TREE_SPECIES_INFO[sp].set - 1;
      const o = impOut[set];
      if (o.n >= BiomePropStreamer.MAX_FAR_IMPOSTERS) return;
      const c = Math.cos(r.rotY) * r.scale;
      const sn = Math.sin(r.rotY) * r.scale;
      const m = o.n * 16;
      const a = (this.scratchMat[o.pi] = growScratch(this.scratchMat[o.pi], m + 16));
      const col = (this.scratchCol[o.pi] = growScratch(this.scratchCol[o.pi], (o.n + 1) * 3));
      const attr = (this.scratchImpAttr[set] = growScratch(this.scratchImpAttr[set], (o.n + 1) * 3));
      a[m] = c; a[m + 1] = 0; a[m + 2] = -sn; a[m + 3] = 0;
      a[m + 4] = 0; a[m + 5] = r.scale; a[m + 6] = 0; a[m + 7] = 0;
      a[m + 8] = sn; a[m + 9] = 0; a[m + 10] = c; a[m + 11] = 0;
      a[m + 12] = r.x; a[m + 13] = r.y; a[m + 14] = r.z; a[m + 15] = 1;
      tint.toArray(col, o.n * 3);
      attr[o.n * 3] = this.imposterIndex[sp];
      attr[o.n * 3 + 1] = shadowOnly ? 1 : 0;
      attr[o.n * 3 + 2] = treeReach(r, b) / b.treeFarDist;
      o.n++;
    };

    const nearDist = this.qaNearLodDist ?? b.treeNearDist;
    const deadBark = new THREE.Color();
    const pushTree = (sp: TreeSpecies, r: PropInstanceRec, dist: number) => {
      const tints = TREE_TINTS[sp];
      const tint = r.tint ?? tints[r.tintIdx % tints.length];
      // Elder World-Trees are ~5x larger on screen at the same distance, so their mesh LODs reach further
      const reach = sp === 'elder' ? 3.2 : 1.0;
      if (dist < Math.max(b.treeMidDist, nearDist) * reach) {
        const near = dist < nearDist * reach;
        const lod: 'near' | 'mid' = near ? 'near' : 'mid';
        push(this.treePools[sp].trunk[lod], r, sp === 'dead' && r.tint ? deadBark.copy(r.tint).multiply(DEAD_BARK_SCALE) : TREE_BARK_TINTS[sp]);
        push(this.treePools[sp].canopy[lod], r, tint);
        if (!near && b.castTreeShadows) pushImposter(sp, r, tint, true);
        return;
      }
      if (sp !== 'elder' && r.reach !== 'open') {
        // Thin the hazy horizon gradually; crowns overlap there, so the canopy stays closed
        const keep = 1 - (1 - b.farTreeKeepFrac) * Math.min(1, Math.max(0, (dist - 220) / 260));
        if (r.prio > keep) return;
      }
      pushImposter(sp, r, tint, false);
    };

    const trees: Array<{ sp: TreeSpecies; r: PropInstanceRec; d: number }> = [];
    for (let ci = 0; ci < chunks.length; ci++) {
      const c = chunks[ci];
      // Nothing in this chunk is closer than `near`: skip whole lists whose reach ends before it
      const chunkNear = chunkNearDist(c, camX, camZ);

      if (c.hasR11) {
        if (chunkNear <= b.rockFarDist) for (const r of c.rockFormations) {
          const d = Math.hypot(r.x - camX, r.z - camZ);
          if (d > b.rockFarDist) continue;
          const lod: PropLod = d < b.rockNearDist ? 'near' : d < b.rockMidDist ? 'mid' : 'far';
          push(this.rockPools[r.variant % 6][lod], r, null);
        }
        if (chunkNear <= b.boulderFarDist) for (const r of c.boulders) {
          const d = Math.hypot(r.x - camX, r.z - camZ);
          if (d > b.boulderFarDist) continue;
          const pool = d < b.boulderNearDist ? this.boulderPools[r.variant % 2].near : this.boulderPools[r.variant % 2].far;
          push(pool, r, null);
        }
        if (chunkNear <= b.scrubDist) for (const r of c.steppeShrubs) {
          if (r.prio > b.understoryKeepFrac) continue;
          const d = Math.hypot(r.x - camX, r.z - camZ);
          if (d > b.scrubDist) continue;
          const pool = d < 46 ? this.scrubNearPool : this.scrubFarPool;
          push(pool, r, STEPPE_SCRUB_TINTS[r.tintIdx % STEPPE_SCRUB_TINTS.length]);
        }
        if (chunkNear <= b.grassDist) for (const r of c.steppeGrassShort) {
          if (r.prio > b.understoryKeepFrac) continue;
          const d = Math.hypot(r.x - camX, r.z - camZ);
          if (d > b.grassDist) continue;
          push(this.steppeGrassShortPool, r, STEPPE_GRASS_TINTS[r.tintIdx % STEPPE_GRASS_TINTS.length]);
        }
        if (chunkNear <= b.grassDist) for (const r of c.steppeGrassMid) {
          if (r.prio > b.understoryKeepFrac) continue;
          const d = Math.hypot(r.x - camX, r.z - camZ);
          if (d > b.grassDist) continue;
          push(this.steppeGrassMidPool, r, STEPPE_GRASS_TINTS[r.tintIdx % STEPPE_GRASS_TINTS.length]);
        }
        if (chunkNear <= b.grassDist) for (const r of c.steppeGrassTall) {
          if (r.prio > b.understoryKeepFrac) continue;
          const d = Math.hypot(r.x - camX, r.z - camZ);
          if (d > b.grassDist) continue;
          push(this.steppeGrassTallPool, r, STEPPE_GRASS_TINTS[r.tintIdx % STEPPE_GRASS_TINTS.length]);
        }
        if (chunkNear <= 88) for (const r of c.deadBranches) {
          if (r.prio > b.understoryKeepFrac) continue;
          const d = Math.hypot(r.x - camX, r.z - camZ);
          if (d > 88) continue;
          push(this.deadBranchPool, r, NEUTRAL_WHITE);
        }
      }

      if (c.hasOpen) {
        for (const kind of ['stone', 'snow'] as const) {
          const pools = this.stonePools[kind];
          for (const r of c.stones[kind].boulders) {
            const d = Math.hypot(r.x - camX, r.z - camZ);
            const size = r.scale / 2;
            if (d > b.boulderFarDist * Math.max(0.7, size)) continue;
            push(d < b.boulderNearDist * size ? pools.boulders[r.variant].near : pools.boulders[r.variant].far, r, r.tint!);
          }
          for (const r of c.stones[kind].formations) this.pushFormation(push, pools.formations[r.variant], r, camX, camZ, b);
        }
        for (const r of c.iceSpires) this.pushFormation(push, this.icePools[r.variant], r, camX, camZ, b);
        if (chunkNear <= b.grassDist) for (const r of c.openGrass) {
          if (r.prio > b.understoryKeepFrac) continue;
          if (Math.hypot(r.x - camX, r.z - camZ) <= b.grassDist) push(this.openGrassPool, r, r.tint!);
        }
        if (chunkNear <= b.grassDist) for (const r of c.openTurf) {
          if (r.prio > b.understoryKeepFrac) continue;
          if (Math.hypot(r.x - camX, r.z - camZ) <= b.grassDist) push(this.openTurfPool, r, r.tint!);
        }
        if (chunkNear <= b.scrubDist) for (const r of c.openScrub) {
          if (r.prio > b.understoryKeepFrac) continue;
          const d = Math.hypot(r.x - camX, r.z - camZ);
          if (d <= b.scrubDist) push(d < 46 ? this.scrubNearPool : this.scrubFarPool, r, r.tint!);
        }
      }

      if (c.hasOpen) {
        if (chunkNear <= b.leafShrubDist) for (const r of c.leafShrubs) {
          const d = Math.hypot(r.x - camX, r.z - camZ);
          if (d <= b.leafShrubDist) push(d < 40 ? this.leafShrubPools.near : this.leafShrubPools.far, r, r.tint!);
        }
        if (chunkNear <= b.boulderFarDist * 2) for (const r of c.cacti) {
          const d = Math.hypot(r.x - camX, r.z - camZ);
          if (d <= b.boulderFarDist * 2) push(d < 60 ? this.cactusPools[r.variant].near : this.cactusPools[r.variant].far, r, r.tint!);
        }
      }
      if (c.hasReef) {
        if (chunkNear <= 190) for (const r of c.corals) {
          const d = Math.hypot(r.x - camX, r.z - camZ);
          if (d <= 190) push(d < 34 ? this.coralPools[r.variant].near : this.coralPools[r.variant].far, r, r.tint!);
        }
        if (chunkNear <= 100) for (const [recs, pool] of [[c.seaFans, this.seaFanPool], [c.seaGrass, this.seaGrassPool]] as const) {
          for (const r of recs) {
            if (r.prio <= b.understoryKeepFrac && Math.hypot(r.x - camX, r.z - camZ) <= 100) push(pool, r, r.tint!);
          }
        }
      }

      if (c.hasForest || c.hasOpen) {
        for (const sp of ALL_TREE_SPECIES) {
          for (const r of c.trees[sp]) {
            const d = Math.sqrt((r.x - camX) ** 2 + (r.z - camZ) ** 2);
            if (d <= treeReach(r, b)) trees.push({ sp, r, d });
          }
        }
        if (chunkNear <= b.boulderFarDist) for (const r of c.mossBoulders) {
          const d = Math.hypot(r.x - camX, r.z - camZ);
          if (d > b.boulderFarDist) continue;
          const pools = this.mossBoulderPools[r.variant % 2];
          push(d < b.boulderNearDist ? pools.near : pools.far, r, null);
        }
        for (const [recs, near, far, reach] of [
          [c.reeds, this.reedNearPool, this.reedFarPool, b.reedDist],
          [c.taros, this.taroNearPool, this.taroFarPool, b.reedDist],
          [c.sedges, this.sedgePool, this.sedgePool, b.grassDist],
        ] as const) {
          if (chunkNear > reach) continue;
          for (const r of recs) {
            if (r.prio > b.understoryKeepFrac) continue;
            const d = Math.hypot(r.x - camX, r.z - camZ);
            if (d > reach) continue;
            push(d < 32 ? near : far, r, WET_PLANT_TINTS[r.tintIdx % WET_PLANT_TINTS.length]);
          }
        }

        if (chunkNear <= b.fernDist) for (const r of c.ferns) {
          if (r.prio > b.understoryKeepFrac) continue;
          const d = Math.hypot(r.x - camX, r.z - camZ);
          if (d > b.fernDist) continue;
          const pool = d < 36 ? this.fernNearPool : this.fernFarPool;
          push(pool, r, FERN_TINTS[r.tintIdx % FERN_TINTS.length]);
        }
        if (chunkNear <= b.grassDist) for (const r of c.woodlandGrass) {
          if (r.prio > b.understoryKeepFrac) continue;
          const d = Math.hypot(r.x - camX, r.z - camZ);
          if (d > b.grassDist) continue;
          push(this.woodGrassPool, r, WOOD_GRASS_TINTS[r.tintIdx % WOOD_GRASS_TINTS.length]);
        }
        if (chunkNear <= 125) for (const r of c.fallenLogs) {
          if (r.prio > b.understoryKeepFrac) continue;
          const d = Math.hypot(r.x - camX, r.z - camZ);
          if (d > 125) continue;
          push(this.fallenLogPool, r, NEUTRAL_WHITE);
        }
        if (chunkNear <= 58) for (const r of c.mushrooms) {
          if (r.prio > b.understoryKeepFrac) continue;
          const d = Math.hypot(r.x - camX, r.z - camZ);
          if (d > 58) continue;
          push(this.mushroomPool, r, null);
        }
        if (chunkNear <= b.decalDist) for (const r of c.leafDecals) {
          if (r.prio > b.understoryKeepFrac) continue;
          const d = Math.hypot(r.x - camX, r.z - camZ);
          if (d > b.decalDist) continue;
          push(this.leafDecalPool, r, null);
        }
      }
      yield;
    }

    const plants = this.plantsInRange(camX, camZ, b) ? this.plants : null;
    if (plants) {
      for (const { sp, r } of plants.trees) {
        const d = Math.hypot(r.x - camX, r.z - camZ);
        if (d <= treeReach(r, b)) trees.push({ sp, r, d });
      }
      for (const [recs, near, far, split, reach, keep] of [
        [plants.shrubs, this.leafShrubPools.near, this.leafShrubPools.far, 40, b.leafShrubDist, 1],
        [plants.turf, this.openTurfPool, this.openTurfPool, 0, b.grassDist, b.understoryKeepFrac],
        [plants.grass, this.openGrassPool, this.openGrassPool, 0, b.grassDist, b.understoryKeepFrac],
        [plants.reeds, this.reedNearPool, this.reedFarPool, 32, b.reedDist, b.understoryKeepFrac],
      ] as const) {
        for (const r of recs) {
          if (r.prio > keep) continue;
          const d = Math.hypot(r.x - camX, r.z - camZ);
          if (d <= reach) push(d < split ? near : far, r, r.tint ?? WET_PLANT_TINTS[r.tintIdx % WET_PLANT_TINTS.length]);
        }
      }
      yield;
    }

    // Nearest first: alpha-tested crowns then reject most of the overdraw behind them in the depth test
    trees.sort((a, b2) => a.d - b2.d);
    yield;
    for (let i = 0; i < trees.length; i++) {
      const t = trees[i];
      pushTree(t.sp, t.r, t.d);
      if ((i & 1023) === 1023) yield;
    }
    for (const o of impOut) counts[o.pi] = o.n;

    // Commit: copy every pool's scratch into its GPU buffers in one frame, so no pool ever shows half a refill
    for (const imp of this.assets.treeImposters) imp.camXZ.value.set(camX, camZ);
    for (const pool of this.allPools) {
      const pi = pool.userData.poolIdx as number;
      const cnt = counts[pi];
      pool.count = cnt;
      if (cnt > 0) {
        (pool.instanceMatrix.array as Float32Array).set(this.scratchMat[pi].subarray(0, cnt * 16));
        uploadUsed(pool.instanceMatrix, cnt);
        if (pool.instanceColor) {
          (pool.instanceColor.array as Float32Array).set(this.scratchCol[pi].subarray(0, cnt * 3));
          uploadUsed(pool.instanceColor, cnt);
        }
      }
    }
    this.imposterPools.forEach(({ pool, attr }, i) => {
      if (pool.count === 0) return;
      (attr.array as Float32Array).set(this.scratchImpAttr[i].subarray(0, pool.count * 3));
      uploadUsed(attr, pool.count);
    });
  }

  /** LOD by apparent size: highland formations range from 20 m crags to 60 m pillars. */
  private pushFormation(
    push: (pool: THREE.InstancedMesh, r: PropInstanceRec, tint: THREE.Color | null) => void,
    pools: Record<PropLod, THREE.InstancedMesh>,
    r: PropInstanceRec,
    camX: number,
    camZ: number,
    b: TierBudgets,
  ): void {
    const d = Math.hypot(r.x - camX, r.z - camZ);
    if (d > Math.max(b.rockFarDist, b.openTreeFarDist)) return;
    const size = Math.max(1, r.scale / 2.5);
    push(d < b.rockNearDist * size ? pools.near : d < b.rockMidDist * size ? pools.mid : pools.far, r, r.tint ?? NEUTRAL_WHITE);
  }

  /**
   * Distance (m) from `from` along the unit vector `dir` to the first rock that is drawn there; Infinity when nothing is in the way
   * before `reach`. Scattered rocks have no colliders, so this looks at their real shape. From inside a rock it finds the way out:
   * a camera that stays inside sees straight through it, because the inner faces are not drawn.
   */
  public rockDistance(from: THREE.Vector3, dir: THREE.Vector3, reach: number): number {
    // chunks appear while the world streams in, so the list is also refreshed when standing still
    if (!(Math.hypot(from.x - this.rocksX, from.z - this.rocksZ) < ROCK_LIST_STEP) || ++this.rocksAge > 120) this.listRocks(from.x, from.z);
    this.rockRay.set(from, dir);
    this.rockRay.far = reach;
    const hits: THREE.Intersection[] = [];
    for (const r of this.rocks) {
      this.rockProbe.geometry = r.geo;
      this.rockProbe.matrixWorld.fromArray(r.mat);
      this.rockProbe.raycast(this.rockRay, hits);
    }
    return hits.reduce((d, h) => Math.min(d, h.distance), Infinity);
  }

  /** Where travellers arrive, for every region whose land has streamed in. */
  private arrivals(): Array<{ x: number; z: number }> {
    for (const id of Object.keys(REGIONS) as RegionId[]) {
      if (this.arrivalOf.has(id)) continue;
      const c = regionCenter(id);
      if (terrainData.isActive && !terrainData.hasTileAtWorld(c.x, c.z)) continue;
      this.arrivalOf.set(id, findRegionSpawn(id, this.seed));
    }
    return [...this.arrivalOf.values()];
  }

  /** Nobody should arrive inside a rock. */
  private clearArrivals(rec: ChunkPropCache): void {
    const spots = this.arrivals().filter((p) => chunkNearDist(rec, p.x, p.z) === 0);
    if (spots.length === 0) return;
    const { rockFormations, highlandFormations, iceClusters, boulders } = this.assets;
    const keep = (geo: (variant: number) => THREE.BufferGeometry) => (r: PropInstanceRec): boolean => {
      const g = geo(r.variant);
      if (!g.boundingBox) g.computeBoundingBox();
      const { min, max } = g.boundingBox!;
      const wide = Math.max(-min.x, max.x, -min.z, max.z) * Math.max(r.scaleX ?? r.scale, r.scaleZ ?? r.scale);
      return spots.every((p) => Math.hypot(r.x - p.x, r.z - p.z) > wide + ARRIVAL_CLEAR);
    };
    rec.rockFormations = rec.rockFormations.filter(keep((v) => rockFormations[v % 6].near));
    rec.iceSpires = rec.iceSpires.filter(keep((v) => iceClusters[v].near));
    for (const s of [rec.stones.stone, rec.stones.snow]) {
      s.formations = s.formations.filter(keep((v) => highlandFormations[v].near));
      s.boulders = s.boulders.filter(keep((v) => boulders[v].near));
    }
    rec.boulders = rec.boulders.filter(keep((v) => boulders[v % 2].near));
    rec.mossBoulders = rec.mossBoulders.filter(keep((v) => boulders[v % 2].near));
  }

  private listRocks(x: number, z: number): void {
    this.rocks.length = 0;
    this.rocksX = x;
    this.rocksZ = z;
    this.rocksAge = 0;
    const add = (recs: readonly PropInstanceRec[], geo: (variant: number) => THREE.BufferGeometry) => {
      for (const r of recs) {
        const g = geo(r.variant);
        if (!g.boundingSphere) g.computeBoundingSphere();
        const size = Math.max(r.scaleX ?? r.scale, r.scaleY ?? r.scale, r.scaleZ ?? r.scale);
        const wide = (g.boundingSphere!.radius + g.boundingSphere!.center.length()) * size;
        if (Math.hypot(r.x - x, r.z - z) < wide + ROCK_LIST_STEP + ROCK_CAMERA_REACH) this.rocks.push({ geo: g, mat: r.mat ?? recMatrix(r) });
      }
    };
    const { rockFormations, highlandFormations, iceClusters, boulders } = this.assets;
    for (const c of this.chunkCache.values()) {
      if (chunkNearDist(c, x, z) > ROCK_CAMERA_REACH) continue;
      add(c.rockFormations, (v) => rockFormations[v % 6].mid);
      add(c.iceSpires, (v) => iceClusters[v].mid);
      for (const s of [c.stones.stone, c.stones.snow]) {
        add(s.formations, (v) => highlandFormations[v].mid);
        add(s.boulders, (v) => boulders[v].near);
      }
      add(c.boulders, (v) => boulders[v % 2].near);
      add(c.mossBoulders, (v) => boulders[v % 2].near);
    }
  }

  public getStats(): { cachedChunks: number; activeInstances: number; activePools: number } {
    let activeInstances = 0;
    let activePools = 0;
    for (const p of this.allPools) {
      if (p.count > 0) {
        activePools++;
        activeInstances += p.count;
      }
    }
    return { cachedChunks: this.chunkCache.size, activeInstances, activePools };
  }

  public dispose(): void {
    this.chunkCache.clear();
    for (const p of this.allPools) p.dispose();
  }
}
