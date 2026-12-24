/**
 * Shared deterministic terrain heightfield, river SDF, road/plaza stamping,
 * and walkable surface deck evaluation (bridges + castle ramp).
 * Used identically by TerrainBuilder (client) and CollisionSolver (shared/server).
 */
import { LAYOUT_ANCHORS } from './constants.ts';
import { fbm2D } from './rng.ts';
import {
  getAnalyticRegionalHeight,
  getHubMask,
  getMacroRegionalHeight,
  getRegionalHeight,
  getVisualRegionalHeight,
} from './worldTerrain.ts';
import { WORLD_BRIDGES, bridgeDeckHeight } from './worldSites.ts';
import { sampleRiverBridgeDeckHeight } from './worldRivers.ts';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function distToSegment(px: number, pz: number, x1: number, z1: number, x2: number, z2: number): number {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const lenSq = dx * dx + dz * dz;
  if (lenSq === 0) return Math.hypot(px - x1, pz - z1);
  const t = clamp(((px - x1) * dx + (pz - z1) * dz) / lenSq, 0, 1);
  return Math.hypot(px - (x1 + t * dx), pz - (z1 + t * dz));
}

/**
 * Signed distance to the U-shaped river channel edge.
 * Negative = inside water channel, 0 = embankment wall, Positive = land.
 */
export function getRiverBankSignedDistance(x: number, z: number): number {
  const halfW = LAYOUT_ANCHORS.riverWidth * 0.5; // 15 m
  const xWest = LAYOUT_ANCHORS.riverWestX;       // -150
  const xEast = LAYOUT_ANCHORS.riverEastX;       // +150
  const zSouth = LAYOUT_ANCHORS.riverSouthZ;     // +85
  const rBend = LAYOUT_ANCHORS.riverBendRadius;  // 50
  const zArcStart = zSouth - rBend;              // +35

  let minCenterDist = Infinity;

  // West straight channel (north to arc start)
  if (z <= zArcStart) {
    minCenterDist = Math.min(minCenterDist, Math.abs(x - xWest));
  }
  // East straight channel (north to arc start)
  if (z <= zArcStart) {
    minCenterDist = Math.min(minCenterDist, Math.abs(x - xEast));
  }
  // South straight channel between arcs
  minCenterDist = Math.min(
    minCenterDist,
    distToSegment(x, z, xWest + rBend, zSouth, xEast - rBend, zSouth)
  );

  // SW quarter arc around (-100, +35)
  if (x <= xWest + rBend && z >= zArcStart) {
    const cx = xWest + rBend;
    const cz = zArcStart;
    const d = Math.abs(Math.hypot(x - cx, z - cz) - rBend);
    minCenterDist = Math.min(minCenterDist, d);
  }
  // SE quarter arc around (+100, +35)
  if (x >= xEast - rBend && z >= zArcStart) {
    const cx = xEast - rBend;
    const cz = zArcStart;
    const d = Math.abs(Math.hypot(x - cx, z - cz) - rBend);
    minCenterDist = Math.min(minCenterDist, d);
  }

  let bankDist = minCenterDist - halfW;

  // East Harbor recessed basin along x in [120, 150], z in [-18, +32]
  if (z >= LAYOUT_ANCHORS.harborMinZ - 8 && z <= LAYOUT_ANCHORS.harborMaxZ + 8) {
    const harborBoxX = Math.max(LAYOUT_ANCHORS.harborQuayX - x, x - xEast);
    const harborBoxZ = Math.max(LAYOUT_ANCHORS.harborMinZ - z, z - LAYOUT_ANCHORS.harborMaxZ);
    const harborSdf = Math.max(harborBoxX, harborBoxZ);
    bankDist = Math.min(bankDist, harborSdf);
  }

  // Northern Bay / Lake (z < -415)
  if (z < -390) {
    const baySdf = z - LAYOUT_ANCHORS.bayStartZ; // negative when z < -415
    const northShoreSdf = LAYOUT_ANCHORS.bayEndZ - z; // negative when z > -470
    const bayChannel = Math.max(baySdf, northShoreSdf);
    bankDist = Math.min(bankDist, bayChannel);
  }

  return bankDist;
}

/**
 * Signed distance to the Fountain Lake in South Park.
 * Negative = inside lake water.
 */
export function getFountainLakeSignedDistance(x: number, z: number): number {
  const fl = LAYOUT_ANCHORS.fountainLake;
  const dx = Math.abs(x - fl.x) - fl.width * 0.5;
  const dz = Math.abs(z - fl.z) - fl.depth * 0.5;
  // Slightly rounded corners (8 m)
  const corner = 8;
  const qx = Math.max(dx + corner, 0);
  const qz = Math.max(dz + corner, 0);
  return Math.hypot(qx, qz) + Math.min(Math.max(dx + corner, dz + corner), 0) - corner;
}

/**
 * Returns true if (x, z) is on the peninsula interior (surrounded by U-river, south of bay).
 */
export function isOnPeninsula(x: number, z: number): boolean {
  if (z < -395 || z > LAYOUT_ANCHORS.riverSouthZ) return false;
  if (z <= LAYOUT_ANCHORS.riverSouthZ - LAYOUT_ANCHORS.riverBendRadius) {
    return x > LAYOUT_ANCHORS.riverWestX && x < LAYOUT_ANCHORS.riverEastX;
  }
  // Inside U-bend region
  const cx = clamp(x, LAYOUT_ANCHORS.riverWestX + LAYOUT_ANCHORS.riverBendRadius, LAYOUT_ANCHORS.riverEastX - LAYOUT_ANCHORS.riverBendRadius);
  const cz = LAYOUT_ANCHORS.riverSouthZ - LAYOUT_ANCHORS.riverBendRadius;
  return Math.hypot(x - cx, z - cz) < LAYOUT_ANCHORS.riverBendRadius;
}

/**
 * Height of the terrain surface (ground mesh height) at (x, z) for the WHOLE WORLD.
 * Inside the hand-authored Hub City area this is exactly the hub heightfield; outside it fades into the
 * regional heightfields of the continent (see worldTerrain.ts).
 * Does NOT include separate bridge deck meshes; use getWalkableSurfaceHeight for player/NPCs.
 */
export function getTerrainHeight(x: number, z: number, seed: number): number {
  const hm = getHubMask(x, z);
  if (hm <= 0) return getRegionalHeight(x, z, seed);
  // The old "containment hills" at the hub's southern edge are not needed any more: the land continues.
  let hubH = getHubTerrainHeight(x, z, seed);
  if (z > 375) hubH -= smoothstep(375, 410, z) * 14;
  if (hm >= 1) return hubH;
  const rh = getRegionalHeight(x, z, seed);
  return rh + (hubH - rh) * hm;
}

/** Original analytic world terrain height (for Phase 1A error comparison against baked 4 m tiles). */
export function getAnalyticTerrainHeight(x: number, z: number, seed: number): number {
  const hm = getHubMask(x, z);
  if (hm <= 0) return getAnalyticRegionalHeight(x, z, seed);
  let hubH = getHubTerrainHeight(x, z, seed);
  if (z > 375) hubH -= smoothstep(375, 410, z) * 14;
  if (hm >= 1) return hubH;
  const rh = getAnalyticRegionalHeight(x, z, seed);
  return rh + (hubH - rh) * hm;
}

/**
 * Visual-only terrain height (4 m tile if loaded, else 16 m macro map) + analytic Hub.
 * For far terrain chunk meshes ONLY — NEVER call from gameplay.
 */
export function getVisualTerrainHeight(x: number, z: number, seed: number): number {
  const hm = getHubMask(x, z);
  if (hm <= 0) return getVisualRegionalHeight(x, z, seed);
  let hubH = getHubTerrainHeight(x, z, seed);
  if (z > 375) hubH -= smoothstep(375, 410, z) * 14;
  if (hm >= 1) return hubH;
  const rh = getVisualRegionalHeight(x, z, seed);
  return rh + (hubH - rh) * hm;
}

/**
 * Macro-only terrain height (16 m map) + analytic Hub.
 * For WorldMapUI and MiniMap ONLY — NEVER call from gameplay.
 */
export function getMacroTerrainHeight(x: number, z: number, seed: number): number {
  const hm = getHubMask(x, z);
  if (hm <= 0) return getMacroRegionalHeight(x, z, seed);
  let hubH = getHubTerrainHeight(x, z, seed);
  if (z > 375) hubH -= smoothstep(375, 410, z) * 14;
  if (hm >= 1) return hubH;
  const rh = getMacroRegionalHeight(x, z, seed);
  return rh + (hubH - rh) * hm;
}

/** The original hand-authored Hub City heightfield (valid inside the hub area only). */
export function getHubTerrainHeight(x: number, z: number, seed: number): number {
  const bankDist = getRiverBankSignedDistance(x, z);
  const lakeDist = getFountainLakeSignedDistance(x, z);

  // Carve river & bay channels cleanly
  if (bankDist < 0) {
    const t = clamp(-bankDist / 2.2, 0, 1);
    return -t * Math.abs(LAYOUT_ANCHORS.riverBedY);
  }

  // Carve South Park Fountain Lake
  if (lakeDist < 0) {
    const t = clamp(-lakeDist / 2.0, 0, 1);
    return -t * 1.6;
  }

  // Base flat peninsula core (plaza, avenue, districts)
  let h = 0;

  // Castle circular terrace at (0, -270), radius 60 m, elevation 13.5 m
  const dCastle = Math.hypot(x - LAYOUT_ANCHORS.castleCenter.x, z - LAYOUT_ANCHORS.castleCenter.z);
  const castleMask = 1 - smoothstep(LAYOUT_ANCHORS.castleRadius - 1, LAYOUT_ANCHORS.castleRadius + 15, dCastle);
  h = Math.max(h, castleMask * LAYOUT_ANCHORS.castleElevation);

  // Castle ramp slope (x in [-11, 11], z in [-228, -198]) smoothly overrides cliff edge
  if (Math.abs(x) <= LAYOUT_ANCHORS.castleRampHalfWidth + 3 && z >= LAYOUT_ANCHORS.castleRampEndZ - 2 && z <= LAYOUT_ANCHORS.castleRampStartZ + 2) {
    const rampT = smoothstep(LAYOUT_ANCHORS.castleRampStartZ, LAYOUT_ANCHORS.castleRampEndZ, z);
    const rampH = rampT * LAYOUT_ANCHORS.castleElevation;
    const edgeBlend = 1 - smoothstep(LAYOUT_ANCHORS.castleRampHalfWidth, LAYOUT_ANCHORS.castleRampHalfWidth + 3, Math.abs(x));
    h = h * (1 - edgeBlend) + rampH * edgeBlend;
  }

  // West Farmland gentle hills outside west river (x < -168)
  if (x < -165 && z > -200 && z < 80) {
    const n = fbm2D(x * 0.012, z * 0.012, seed + 11, 3);
    const hillMask = smoothstep(-168, -200, x) * smoothstep(70, 20, z) * smoothstep(-190, -130, z);
    let farmH = (n - 0.35) * 14 * hillMask;
    // Flatten around windmill (-195, -40)
    const dMill = Math.hypot(x - LAYOUT_ANCHORS.windmill.x, z - LAYOUT_ANCHORS.windmill.z);
    const millFlat = smoothstep(14, 30, dMill);
    // Flatten road from West Bridge (-165, -25) to (-195, -40)
    const dRoad = distToSegment(x, z, -162, -25, -195, -40);
    const roadFlat = smoothstep(4, 12, dRoad);
    farmH *= millFlat * roadFlat;
    h += Math.max(0, farmH);
  }

  // Wilderness rolling meadow & forest south of South Gate (z > 245)
  if (z > 242) {
    const n = fbm2D(x * 0.015, z * 0.015, seed + 37, 4);
    const wildMask = smoothstep(242, 275, z);
    let wildH = (n - 0.32) * 18 * wildMask;
    // Keep dirt trail around x=0 gently graded
    const trailFlat = smoothstep(6, 22, Math.abs(x));
    wildH *= 0.2 + 0.8 * trailFlat;
    h += Math.max(0, wildH);
  }

  // Gentle rolling north shore beyond bay (z < -470) — distant mountain silhouettes are handled cleanly by layered ridges
  if (z < -468) {
    const n = fbm2D(x * 0.008, z * 0.008, seed + 91, 3);
    const northDist = smoothstep(-468, -515, z);
    h = Math.max(h, northDist * (6 + n * 16));
  }

  // Gentle border containment hills at far South/East/West edges
  if (z > 375) {
    h += smoothstep(375, 410, z) * 14;
  }

  // Clamp near river banks so embankment edge sits flush at y = 0
  if (bankDist >= 0 && bankDist < 3 && z > -400) {
    const bankBlend = smoothstep(0, 3, bankDist);
    h *= bankBlend;
  }

  return h;
}

/** Raised floor of a natural cave, which takes the place of the terrain; null = the terrain is the floor. */
export interface CaveFloor {
  x: number;
  z: number;
  r: number;
  heightAt(x: number, z: number): number | null;
}
const caveFloors = new Map<string, CaveFloor>();

export function setCaveFloor(id: string, f: CaveFloor): void {
  caveFloors.set(id, f);
}
export function clearCaveFloors(): void {
  caveFloors.clear();
}
/** World height of the cave floor at a point, null outside caves. */
export function getCaveFloorHeight(x: number, z: number): number | null {
  for (const f of caveFloors.values()) {
    if (Math.abs(x - f.x) > f.r || Math.abs(z - f.z) > f.r) continue;
    const y = f.heightAt(x, z);
    if (y !== null) return y;
  }
  return null;
}

/**
 * Returns the walkable surface elevation including bridges, castle ramp decks & cave floors.
 */
export function getWalkableSurfaceHeight(x: number, z: number, seed: number): number {
  const cave = getCaveFloorHeight(x, z);
  if (cave !== null) return cave;
  let h = getTerrainHeight(x, z, seed);

  // Main Stone Bridge (0, 85, 10m wide x 35m long) — gentle arch (+0.9 m at center)
  const mb = LAYOUT_ANCHORS.mainBridge;
  if (Math.abs(x - mb.x) <= mb.width * 0.5 && Math.abs(z - mb.z) <= mb.length * 0.5) {
    const u = (z - mb.z) / (mb.length * 0.5); // -1..1
    const archY = 0.25 + 0.9 * (1 - u * u);
    h = Math.max(h, archY);
  }

  // White Arched West Stone Bridge (-150, -25, 7m wide x 36m long) — stronger arch (+1.8 m)
  const wb = LAYOUT_ANCHORS.westBridge;
  if (Math.abs(z - wb.z) <= wb.width * 0.5 && Math.abs(x - wb.x) <= wb.length * 0.5) {
    const u = (x - wb.x) / (wb.length * 0.5);
    const archY = 0.3 + 1.8 * (1 - u * u);
    h = Math.max(h, archY);
  }

  // East Wooden Plank Bridge (150, -35, 5m wide x 36m long) — slight arch (+0.65 m)
  const eb = LAYOUT_ANCHORS.eastBridge;
  if (Math.abs(z - eb.z) <= eb.width * 0.5 && Math.abs(x - eb.x) <= eb.length * 0.5) {
    const u = (x - eb.x) / (eb.length * 0.5);
    const archY = 0.25 + 0.65 * (1 - u * u);
    h = Math.max(h, archY);
  }

  // East Harbor wooden piers at x in [120, 138], z in [-14, -6], [2, 10], [18, 26]
  if (x >= LAYOUT_ANCHORS.harborQuayX - 0.5 && x <= 138) {
    const onPier1 = z >= -14 && z <= -6;
    const onPier2 = z >= 2 && z <= 10;
    const onPier3 = z >= 18 && z <= 26;
    if (onPier1 || onPier2 || onPier3) {
      h = Math.max(h, 0.35);
    }
  }

  // World bridges / piers (Troll bridges over the Rừng Sương Mù stream, Bờ Đông pier)
  for (const b of WORLD_BRIDGES) {
    const along = b.axis === 'z' ? z - b.z : x - b.x;
    const across = b.axis === 'z' ? x - b.x : z - b.z;
    if (Math.abs(along) <= b.halfLength && Math.abs(across) <= b.halfWidth) {
      const u = along / b.halfLength;
      h = Math.max(h, bridgeDeckHeight(b, u));
    }
  }

  // Auto-generated river road bridges (Phase 1C+)
  const riverBridgeY = sampleRiverBridgeDeckHeight(x, z);
  if (riverBridgeY !== null && riverBridgeY > h) {
    h = riverBridgeY;
  }

  return h;
}

/**
 * Surface material classification for painterly terrain splat/vertex coloring.
 */
export type SurfaceKind = 'cobble' | 'plaza' | 'dirt' | 'grass' | 'wheat' | 'sand' | 'riverbed';

export function getSurfaceKind(x: number, z: number): SurfaceKind {
  if (getRiverBankSignedDistance(x, z) < 0 || getFountainLakeSignedDistance(x, z) < 0) {
    return 'riverbed';
  }

  // Duel Arena sand floor
  const da = LAYOUT_ANCHORS.duelArena;
  if (Math.hypot(x - da.x, z - da.z) <= da.radius - 1) {
    return 'sand';
  }

  // Angel Plaza + Grand Avenue + Castle Forecourt
  const dPlaza = Math.hypot(x, z);
  if (dPlaza <= LAYOUT_ANCHORS.plazaRadius + 2) return 'plaza';
  if (Math.abs(x) <= LAYOUT_ANCHORS.avenueWidth * 0.5 + 1 && z <= -40 && z >= -225) return 'cobble';
  if (Math.hypot(x, z - LAYOUT_ANCHORS.roundaboutZ) <= LAYOUT_ANCHORS.roundaboutRadius + 2) return 'plaza';

  const dCastle = Math.hypot(x - LAYOUT_ANCHORS.castleCenter.x, z - LAYOUT_ANCHORS.castleCenter.z);
  if (dCastle <= LAYOUT_ANCHORS.castleRadius - 3) return 'plaza';

  // Build & Manage housing plots along West Embankment -> lush grassy lots with dirt paths
  if (x >= -130 && x <= -68 && z >= -48 && z <= 58) {
    if (Math.abs(z - LAYOUT_ANCHORS.westBridge.z) < 4.5) return 'cobble';
    return Math.abs(x + 98) < 2.2 ? 'dirt' : 'grass';
  }

  // East Harbor & Trade Post yard -> weathered dirt/cobble transition
  if (x >= 72 && x <= 134 && z >= -22 && z <= 64) {
    return x > 108 ? 'cobble' : 'dirt';
  }

  // Craft Quarter courtyard -> weathered packed dirt + stone
  if (x >= -112 && x <= -28 && z >= -160 && z <= -60) {
    return Math.abs(x + 68) < 6 || Math.abs(z + 108) < 5 ? 'cobble' : 'dirt';
  }

  // Peninsula city interior = cobblestone streets / courtyards
  if (isOnPeninsula(x, z)) {
    return 'cobble';
  }

  // South Park main road + plazas around lake & rotunda
  if (z >= 100 && z <= 245) {
    if (Math.abs(x) <= 10) return 'cobble';
    if (Math.hypot(x - LAYOUT_ANCHORS.rotunda.x, z - LAYOUT_ANCHORS.rotunda.z) <= 15) return 'cobble';
    // Promenade path around fountain lake
    const fl = LAYOUT_ANCHORS.fountainLake;
    if (Math.abs(x - fl.x) <= fl.width * 0.5 + 7 && Math.abs(z - fl.z) <= fl.depth * 0.5 + 7) {
      return 'cobble';
    }
    // Winding park paths
    const pathZ1 = 135 + Math.sin(x * 0.05) * 14;
    if (Math.abs(z - pathZ1) < 3 && Math.abs(x) < 120) return 'dirt';
    return 'grass';
  }

  // Wilderness dirt trail
  if (z > 240 && Math.abs(x + Math.sin(z * 0.03) * 14) < 3.5) {
    return 'dirt';
  }

  // West Farmland wheat fields
  if (x < -172 && z > -115 && z < 45) {
    const dRoad = distToSegment(x, z, -162, -25, -195, -40);
    if (dRoad < 3.2) return 'dirt';
    if (Math.hypot(x - LAYOUT_ANCHORS.windmill.x, z - LAYOUT_ANCHORS.windmill.z) < 12) return 'dirt';
    // Patchy golden wheat fields
    if (x < -178 && z > -95 && z < 25 && (Math.floor((x + 300) / 36) + Math.floor((z + 200) / 36)) % 2 === 0) {
      return 'wheat';
    }
  }

  return 'grass';
}
