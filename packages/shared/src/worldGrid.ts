/**
 * Layout and world-scale constants of the continent/archipelago Aurelia (Phase 1B).
 *
 * Phase 1B upgrades Aurelia from the 4x5 grid (WORLD_SCALE = 3.2, 205 km² land) to a
 * 46.08 x 46.08 km fragmented archipelago (WORLD_SCALE = 7.68, ~972 km² dry land, 4.75x area).
 * Horizontal coordinates scale with WORLD_SCALE while Hub City stays real-size at (0, 0)
 * and elevation palettes/snow-lines keep HEIGHT_SCALE = 3.2 so alpine peaks stay realistic.
 *
 * +X east, +Z south (north = -Z), 1 unit = 1 m. Pure TypeScript.
 */
import type { RegionId } from './regions.ts';

/** Horizontal world scale (Phase 1B: 7.68 = 2.4x Phase 1A's 3.2 -> ~972 km² dry land). */
export const WORLD_SCALE = 7.68;

/** Reference vertical scale for legacy design-space palette thresholds (snow lines, bridge decks). */
export const HEIGHT_SCALE = 3.2;

/** Design-space cell size (m). */
export const DESIGN_CELL = 1000;
/** Real cell size (m). */
export const CELL = DESIGN_CELL * WORLD_SCALE;
export const GRID_COLS = 4;
export const GRID_ROWS = 5;

/** Design-space z of region [1]'s centre (the Hub sits 55 m south of it). */
const DESIGN_CENTER_Z = -55;

/** Legacy grid origin kept for compatibility with design-space conversions. */
export const GRID_X0 = -1.5 * CELL;
export const GRID_Z0 = DESIGN_CENTER_Z - 2.5 * CELL;

/** Design-space (1000 m cells) -> world coordinates. Region [1]'s centre is the fixed point. */
export function fromDesign(dx: number, dz: number): { x: number; z: number } {
  return { x: dx * WORLD_SCALE, z: (dz - DESIGN_CENTER_Z) * WORLD_SCALE + DESIGN_CENTER_Z };
}
/** World coordinates -> design space. */
export function toDesign(x: number, z: number): { x: number; z: number } {
  return { x: x / WORLD_SCALE, z: (z - DESIGN_CENTER_Z) / WORLD_SCALE + DESIGN_CENTER_Z };
}
/** Scales a design-space height above sea level (-0.6 m) using HEIGHT_SCALE. */
export function scaleHeight(h: number): number {
  return -0.6 + (h + 0.6) * HEIGHT_SCALE;
}
/** Inverse of scaleHeight: world height -> design-space height (for palettes / spawn tables). */
export function unscaleHeight(h: number): number {
  return -0.6 + (h + 0.6) / HEIGHT_SCALE;
}

export const GRID: readonly (readonly RegionId[])[] = [
  ['17', '17', '17', '17'],
  ['9', '5', '4', '12'],
  ['2', '1', '11', '15'],
  ['18', '19', '20', '21'],
  ['7', '8', '13', '10'],
];

/** Nominal continent span around the archipelago. */
export const CONTINENT = {
  minX: GRID_X0,
  maxX: GRID_X0 + GRID_COLS * CELL,
  minZ: GRID_Z0,
  maxZ: GRID_Z0 + GRID_ROWS * CELL,
} as const;

/**
 * Terrain bounds covering the full 46.08 x 46.08 km archipelago + surrounding ocean.
 * Exact 12 x 12 tiles of 3840 m and exact 192 x 192 chunks of 240 m.
 */
export const CHUNK_SIZE = 240;
export const TERRAIN_BOUNDS = {
  minX: -18432,
  maxX: 27648,
  minZ: -23040,
  maxZ: 23040,
} as const;

/** Cell lookup that clamps outside the grid to the nearest edge cell. */
export function cellRegion(col: number, row: number): RegionId {
  const c = Math.max(0, Math.min(GRID_COLS - 1, col));
  const r = Math.max(0, Math.min(GRID_ROWS - 1, row));
  return GRID[r][c];
}

/**
 * Representative dry-land world-space centres for every region in Phase 1B (Variant B).
 * Used for world map labels, fast-travel tile preloading, and `findRegionSpawn`.
 * Sea regions [6] and [6b] map to dry coastal overlooks on the nearest western shore;
 * underground regions [3] and [16] map to their surface cave entrances.
 */
const REGION_CENTERS_V2: Record<RegionId, { x: number; z: number }> = {
  '1': { x: 0, z: 0 },
  '2': { x: -7800, z: -300 },
  '3': fromDesign(-720, 260),
  '4': { x: 7800, z: -6100 },
  '5': { x: 200, z: -7700 },
  '6': { x: -12450, z: -650 }, // western beach overlook of Biển Lam Ngọc [6]
  '6b': { x: -9400, z: 13600 }, // SW shore overlook of Vịnh Đá Ngầm Ca [6b]
  '7': { x: -7700, z: 14700 },
  '8': { x: -300, z: 14800 },
  '9': { x: -8500, z: -7400 },
  '10': { x: 14600, z: 14900 },
  '11': { x: 7600, z: 100 },
  '12': { x: 14900, z: -7200 },
  '13': { x: 7600, z: 14900 },
  '14': fromDesign(2965, -215), // main volcanic island of Quần Đảo Hồng Nguyệt [14]
  '15': { x: 16200, z: 400 },
  '16': fromDesign(-640, 1690),
  '17': { x: 3200, z: -18400 }, // main Polar Continent L2 (189.6 km²)
  '18': { x: -7900, z: 7600 },
  '19': { x: 400, z: 7700 },
  '20': { x: 7500, z: 7600 },
  '21': { x: 16000, z: 7500 },
};

/** World-space centre of a region (guaranteed near dry land for fast-travel preloading). */
export function regionCenter(id: RegionId): { x: number; z: number } {
  return REGION_CENTERS_V2[id] ?? { x: 0, z: 0 };
}
