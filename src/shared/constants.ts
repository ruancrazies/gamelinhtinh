/**
 * Shared constants for Hub City.
 * Pure TypeScript — must NOT import 'three' or DOM APIs so Node servers can reuse it.
 */

export const DEFAULT_SEED = 20261201;

/** Undecided prototype config constant (GDD Ch.2) */
export const MAX_PLAYERS_PER_ZONE = 100;

/** Coordinate convention: 1 unit = 1 meter, +X east, +Z south, +Y up, North = -Z */
export const WORLD_BOUNDS = {
  minX: -400,
  maxX: 400,
  minZ: -520,
  maxZ: 410,
  walkableMinX: -245,
  walkableMaxX: 215,
  walkableMinZ: -340,
  walkableMaxZ: 395,
} as const;

/** Real-scale architectural & gameplay rules (meters / degrees) */
export const SCALE_RULES = {
  humanHeight: 1.75,
  dwarfHeight: 1.30,
  goblinHeight: 1.15,
  elfHeight: 1.85,
  orcHeight: 2.20,
  ogreHeight: 3.00,
  giantHeight: 6.00,

  floorHeight: 3.2,
  doorWidth: 1.0,
  doorHeight: 2.1,
  windowWidth: 0.9,
  windowHeight: 1.3,
  eavesOverhang: 0.4,
  stairRiser: 0.18,
  stairTread: 0.30,
  railingHeight: 1.0,
  gateMinWidth: 5.0,
  gateMinHeight: 6.0,

  avenueWidth: 28,
  mainStreetWidth: 7,
  sideStreetWidth: 4.2,
  alleyWidth: 2.5,

  maxWalkableSlopeDeg: 40,
  stepUpHeight: 0.4,
  walkSpeed: 4.0,
  runSpeed: 6.5,
  jumpHeight: 1.1,
  gravity: 22.0,
} as const;

/** Key Landmark & District Coordinates */
export const LAYOUT_ANCHORS = {
  plazaCenter: { x: 0, y: 0, z: 0 },
  plazaRadius: 45,

  avenueWidth: 28,
  avenueStartZ: -45,
  avenueEndZ: -210,
  roundaboutZ: -150,
  roundaboutRadius: 16,

  castleCenter: { x: 0, y: 13.5, z: -270 },
  castleRadius: 60,
  castleElevation: 13.5,
  castleRampStartZ: -198,
  castleRampEndZ: -228,
  castleRampHalfWidth: 11,

  riverWidth: 30,
  riverWestX: -150,
  riverEastX: 150,
  riverSouthZ: 85,
  riverBendRadius: 50,
  waterLevel: -0.6,
  riverBedY: -2.5,

  harborQuayX: 120,
  harborMinZ: -18,
  harborMaxZ: 32,

  mainBridge: { x: 0, z: 85, width: 10, length: 35 },
  westBridge: { x: -150, z: -25, width: 7, length: 36 },
  eastBridge: { x: 150, z: -35, width: 5, length: 36 },

  fountainLake: { x: 95, z: 160, width: 90, depth: 45 },
  rotunda: { x: -20, z: 190, radius: 9 },
  parterreGarden: { x: -110, z: 130, width: 56, depth: 36 },
  southGateZ: 240,
  wildernessEndZ: 395,

  windmill: { x: -195, z: -40 },
  duelArena: { x: 110, z: -90, radius: 15 },
  vault: { x: 60, z: 0 },
  guildHall: { x: -34, z: -54 },
  guardBarracks: { x: -24, z: 56 },

  bayStartZ: -415,
  bayEndZ: -470,
} as const;

/** Art Direction Palette (Hex colors) */
export const PALETTE = {
  sunGold: 0xffe7b3,
  shadowViolet: 0x6a5bb5,
  hemiSky: 0x8ec8ff,
  hemiGround: 0xe8d9b0,

  skyZenith: 0x2a6fd6,
  skyHorizon: 0xd9c7f2,

  waterDeep: 0x2e7bd8,
  waterShallow: 0x45b8d4,

  roofTerracotta: [0xdf6f3c, 0xc54e32, 0xf2b43e, 0xe07d45],
  roofCastleViolet: [0x7b5ab8, 0x6a4ba3, 0x5c6f8e],
  plasterColors: [0xf0c26b, 0xed977b, 0xe8a6ba, 0xc8b4e3, 0xf5e9d3, 0xf0d8ab],
  shutters: [0x5fa052, 0x3e8e8a],
  wood: 0x8b5a33,
  stone: 0xbdb6a8,
  creamStone: 0xf0e6d2,
  grass: [0x7db84a, 0xa8c94d],
  wheat: 0xe0b73c,
} as const;
