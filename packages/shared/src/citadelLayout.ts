/**
 * Shared deterministic landmark-local layout anchors for Nghịch Thiên thành (Phase 7C).
 *
 * Pure data/math module (zero Three.js) imported by both the offline GLB generator
 * (`apps/client/scripts/lib/citadelBlockout.ts`) and client runtime effects/foliage (`FloatingIslandEffects.ts`,
 * `FloatingIslandFoliage.ts`) so chains, reverse waterfalls, glowing rune rings and courtyard trees
 * align accurately with the cliff walls, satellite rock shards and walkable decks.
 */

export interface Vec3Tuple {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface SatelliteChainAnchor {
  /** Anchor embedded into the main island cliff face (local metres). */
  readonly cliff: Vec3Tuple;
  /** Anchor embedded into the satellite floating rock shard (local metres). */
  readonly shard: Vec3Tuple;
  /** Catenary sag in metres (positive = downward droop). */
  readonly sag: number;
}

export interface ReverseWaterfallAnchor {
  /** Lower cliff grotto / rock ledge where the water begins rising (local metres). */
  readonly base: Vec3Tuple;
  /** Outward unit-ish horizontal direction away from the island centre. */
  readonly dirX: number;
  readonly dirZ: number;
  /** Vertical rise height in metres (water flows UPWARD from base.y to base.y + height). */
  readonly height: number;
  /** Ribbon width in metres. */
  readonly width: number;
}

export interface IslandGardenZone {
  /** Centre of open walkable courtyard terrace patch (local metres). */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Elliptical footprint radii (m) guaranteed clear of walls, stairs and buildings. */
  readonly rx: number;
  readonly rz: number;
  /** Number of Phase 4 trees to place in this terrace garden. */
  readonly trees: number;
  /** Number of woodland grass / fern clusters to scatter around the trees and border. */
  readonly grass: number;
  readonly seed: number;
}

/**
 * 5 major satellite rock shard anchors (placed identically by `buildSeededSatellites` in
 * `apps/client/scripts/lib/citadelBlockout.ts`) and their corresponding main-island cliff anchor points
 * for heavy stone-and-iron chains.
 */
export const CITADEL_MAJOR_SATELLITES: readonly {
  readonly x: number;
  readonly topY: number;
  readonly z: number;
  readonly rad: number;
  readonly depth: number;
  readonly hasRuin: boolean;
  readonly cliffAnchor: Vec3Tuple;
}[] = [
  // 0: South-East dramatic foreground shard (visible in hero & 2 km shots; cliffAnchor embedded deep in rock)
  { x: 326, topY: -58, z: 168, rad: 31, depth: 82, hasRuin: true, cliffAnchor: { x: 186, y: -42, z: 96 } },
  // 1: South-West foreground shard
  { x: -268, topY: -40, z: 238, rad: 29, depth: 76, hasRuin: true, cliffAnchor: { x: -156, y: -36, z: 138 } },
  // 2: East-North-East mid shard
  { x: 316, topY: -78, z: -56, rad: 26, depth: 68, hasRuin: false, cliffAnchor: { x: 196, y: -50, z: -36 } },
  // 3: North-West high Abbey shard
  { x: -252, topY: -22, z: -224, rad: 32, depth: 84, hasRuin: true, cliffAnchor: { x: -166, y: -32, z: -148 } },
  // 4: North-East deep crag shard
  { x: 236, topY: -98, z: -228, rad: 25, depth: 64, hasRuin: false, cliffAnchor: { x: 146, y: -58, z: -142 } },
];

export const CITADEL_CHAIN_ANCHORS: readonly SatelliteChainAnchor[] = CITADEL_MAJOR_SATELLITES.map((s, i) => ({
  cliff: s.cliffAnchor,
  shard: { x: s.x, y: s.topY - s.rad * 0.28, z: s.z },
  sag: 14 + (i % 3) * 4,
}));

/**
 * 5 "Nghịch Thiên" reverse waterfalls flowing UPWARD from lower cliff ledges past the jagged rim
 * into luminous mist plumes above the outer parapet.
 */
export const CITADEL_REVERSE_WATERFALLS: readonly ReverseWaterfallAnchor[] = [
  // Front South-East cascade (hero & 2 km signature!)
  { base: { x: 132, y: -96, z: 174 }, dirX: 0.60, dirZ: 0.80, height: 158, width: 14 },
  // Front South-West cascade beside approach bridge
  { base: { x: -124, y: -88, z: 182 }, dirX: -0.56, dirZ: 0.83, height: 146, width: 13 },
  // East cliff promontory upward fall
  { base: { x: 244, y: -112, z: 44 }, dirX: 0.98, dirZ: 0.18, height: 168, width: 15 },
  // West cliff fractured bay upward fall
  { base: { x: -232, y: -94, z: -26 }, dirX: -0.99, dirZ: -0.11, height: 152, width: 13 },
  // North-East rear apse cascade
  { base: { x: 148, y: -102, z: -176 }, dirX: 0.64, dirZ: -0.77, height: 154, width: 12 },
];

/**
 * Open walkable courtyard garden patches on Tier 1, East Mid-Terrace, and Tier 2 where
 * Phase 4 trees & woodland grass/ferns grow without blocking stairs, portals or halls.
 */
export const CITADEL_GARDEN_ZONES: readonly IslandGardenZone[] = [
  // Tier 1 South-West garden flanking Main Gate plaza (y = 0)
  { x: -40, y: 0, z: 166, rx: 11, rz: 10, trees: 2, grass: 14, seed: 7101 },
  // Tier 1 South-East garden flanking Main Gate plaza (y = 0)
  { x: 38, y: 0, z: 166, rx: 11, rz: 10, trees: 2, grass: 14, seed: 7109 },
  // Tier 1 South Forecourt flanking gardens (y = 0)
  { x: -20, y: 0, z: 294, rx: 6, rz: 10, trees: 2, grass: 12, seed: 7121 },
  { x: 20, y: 0, z: 294, rx: 6, rz: 10, trees: 2, grass: 12, seed: 7127 },
  // Tier 1 Outer East garden near ramp foot (y = 0)
  { x: 112, y: 0, z: 102, rx: 10, rz: 10, trees: 2, grass: 14, seed: 7151 },
  // Tier 1 West lawn near Abbey cliff (y = 0)
  { x: -164, y: 0, z: 14, rx: 10, rz: 16, trees: 3, grass: 18, seed: 7177 },
  // Tier 2 Cloister South-West garden above Main Stair (y = +22 m)
  { x: -42, y: 22, z: 82, rx: 14, rz: 12, trees: 3, grass: 20, seed: 7207 },
  // Tier 2 Cloister South-East garden above Main Stair (y = +22 m)
  { x: 32, y: 22, z: 92, rx: 10, rz: 10, trees: 2, grass: 16, seed: 7219 },
  // Tier 2 West Abbey quiet terrace (y = +22 m)
  { x: -64, y: 22, z: 30, rx: 10, rz: 12, trees: 2, grass: 16, seed: 7243 },
  // East Mid-Terrace courtyard strips (y = +12 m)
  { x: 124, y: 12, z: 22, rx: 6, rz: 14, trees: 2, grass: 14, seed: 7253 },
  // Tier 3 Cathedral Forecourt ceremonial planters (y = +46 m, flanking Grand Stair arrival)
  { x: -40, y: 46, z: 28, rx: 8, rz: 10, trees: 2, grass: 14, seed: 7283 },
  { x: 26, y: 46, z: 28, rx: 8, rz: 10, trees: 2, grass: 14, seed: 7297 },
];

/**
 * Shared macro-shape of the Nghịch Thiên thành Mana Cloud Shell (Phase 7C rev2):
 *  - Bounding box spans ~1.28 km wide x ~0.92 km tall (cloud body ~1.12 km wide, ~820 m tall),
 *    completely enclosing the citadel (+362 m spire), mountain fangs (-328 m), satellite shards and orbiting debris.
 *  - 10 asymmetric sculpted cumulus lobes (5 broad flat-bottomed base pillows + 5 towering cauliflower domes)
 *    shared identically by the volumetric raymarcher (`ManaCloudShell.ts`) and the ground shadow (`SceneMaterialPatcher.ts`).
 */
export const MANA_CLOUD_CENTER_Y = 25;
export const MANA_CLOUD_HALF_EXTENTS: readonly [number, number, number] = [820, 460, 820];
/** Hard cloud-free Eye-of-the-Storm sanctuary cavity (horizontal radius & floor Y, island-local metres). */
export const MANA_CLOUD_EYE_CLEAR_RADIUS = 475;
export const MANA_CLOUD_EYE_FLOOR_Y = -95;
/** Horizontal normalization radius for camera entry metric `dEntry` (keeps walkable maxR 311 m + 14 m zoom at dEntry <= 0.53). */
export const MANA_CLOUD_ENTRY_RADIUS_H = 620;

/**
 * 10 primary macro cumulus footprint lobes shared with the ground shadow projector (`SceneMaterialPatcher.ts`).
 * `ManaCloudShell.ts` expands these into a wide flat-bottomed 26-lobe Cumulus Congestus volume (`~1.34 km` wide
 * x `~760 m` tall — genuinely wider than tall, flat base, uneven stepped summits) baked into a `64x40x64` 3D SDF.
 */
export const MANA_CLOUD_LOBES: readonly [number, number, number, number][] = [
  // Unified wide flat-bottomed cumulus deck (~1.34 km wide, clearly wider than tall!)
  [ -20, -155,  -15, 365],
  [ 320, -180,  110, 295],
  [-325, -175,  135, 290],
  [ 255, -185, -245, 275],
  [-270, -170, -210, 305],
  [  35, -180,  295, 265],
  // Cascading asymmetric cumulus congestus body & uneven multi-summit crown (NO round sphere / NO twin eye pits!)
  [ -45,   80,  -35, 295],
  [ 215,   15,   45, 235],
  [-210,   35,   25, 230],
  [ -85,  240,  -55, 215],
];
