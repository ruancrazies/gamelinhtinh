/**
 * Phase 1C Flow-Guided Analytic Spline Rivers, Tributaries & Road-Crossing (Bridge/Ford) System
 * (pure TypeScript — zero Three.js / DOM / I/O).
 *
 * Key guarantees:
 *  - Every river starts at a believable geological source (mountain cirque, upland spring, mesa spring,
 *    or karst lake) and terminates in the sea, a lake, or a confluence with a parent river.
 *  - Rivers and tributaries are routed along the Priority-Flood + MFD flow-accumulation field and
 *    widen naturally downstream (`width ~ Q^0.38`).
 *  - Strict monotonic non-increasing water elevation (`waterY[i] <= waterY[i-1]`) -> 0 uphill segments.
 *  - Analytic spline carving on top of the 8 m baked heightfield renders cleanly down to:
 *      MIN_CLEAN_WATER_WIDTH_M = 16 m (24 m bank-to-bank) on TerrainBuilder's 5 m LOD0 mesh,
 *      versus >= 40 m bank-to-bank if baked solely into an 8 m raster grid.
 */
import { streamCenterZ } from './worldSites.ts';
import type { RoadPath } from './worldRoads.ts';

export const RIVER_SEA_LEVEL = -0.6;

/** Minimum channel widths that render cleanly at TerrainBuilder's 5 m LOD0 mesh step. */
export const RIVER_WIDTH_LIMITS = {
  analyticMinWaterWidthM: 16,
  analyticMinBankWidthM: 24,
  bakedOnly8mMinBankWidthM: 40,
} as const;

export interface ResolvedRiverNode {
  x: number;
  z: number;
  /** Monotonic non-increasing water surface elevation (m). */
  waterY: number;
  /** Riverbed elevation at centerline = waterY - depth (m). */
  bedY: number;
  /** Water surface half-width (m). */
  halfWidth: number;
  /** Outer bank/valley half-width (m). */
  bankHalfWidth: number;
  /** Water depth (m). */
  depth: number;
  /** Cumulative distance from source (m). */
  s: number;
}

export interface ResolvedRiver {
  id: string;
  name: string;
  landmass: string;
  sourceKind: 'mountain' | 'spring' | 'lake' | 'hub_outflow' | 'tributary';
  isTributary: boolean;
  parentRiverId?: string;
  connectsToHub: boolean;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  nodes: readonly ResolvedRiverNode[];
}

export interface RiverSample {
  riverId: string;
  dist: number;
  halfWidth: number;
  bankHalfWidth: number;
  waterY: number;
  bedY: number;
  depth: number;
  inWater: number;
  inValley: number;
  flowX: number;
  flowZ: number;
  connectsToHub: boolean;
}

export interface RiverRoadCrossing {
  id: string;
  roadId: string;
  roadKind: 'main' | 'trail';
  riverId: string;
  riverName: string;
  x: number;
  z: number;
  /** Angle (rad) along the crossing road direction. */
  roadYaw: number;
  waterWidth: number;
  waterY: number;
  depth: number;
  crossingKind: 'bridge' | 'ford';
  /** Walkable bridge deck height (m) or ford bed height (m). */
  deckY: number;
  /** Bridge span length (m) bank-to-bank, or ford crossing width. */
  bridgeLength: number;
  /** Half-width of walkable bridge deck (m). */
  halfWidth: number;
}

/** Flow-field sampling callbacks used offline to trace downhill valleys & widen by drainage area Q. */
export interface FlowFieldSampler {
  sampleFilledHeight: (x: number, z: number) => number;
  sampleRawHeight: (x: number, z: number) => number;
  sampleFlowAccumKm2: (x: number, z: number) => number;
  sampleCoast: (x: number, z: number) => number;
}

export interface FlowRiverSeed {
  id: string;
  name: string;
  landmass: string;
  sourceKind: 'mountain' | 'spring' | 'lake' | 'hub_outflow' | 'tributary';
  /** Start coordinates (upstream source). */
  startX: number;
  startZ: number;
  /** Optional intermediate/target guide points (used for Hub bay, Troll bridges, or valley steering). */
  waypoints?: readonly { x: number; z: number; lock?: boolean }[];
  /** Base headwater half-width (m) — widens automatically downstream with drainage area Q^0.38! */
  startHalfWidth: number;
  maxHalfWidth: number;
  startDepth: number;
  maxDepth: number;
  /** If true, water stays at SEA_LEVEL (-0.6 m) (lowland Hub outflow / Lake 18 outflow). */
  seaLevel?: boolean;
  connectsToHub?: boolean;
  isTributary?: boolean;
  parentRiverId?: string;
  /** Max trace length in metres (safety cap). */
  maxLengthM?: number;
  /** How strongly to steer toward waypoints vs pure flow-field gradient (0 = pure flow, 1 = tight pin). */
  guideWeight?: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function ss(a: number, b: number, x: number): number {
  if (Math.abs(b - a) < 1e-9) return x >= b ? 1 : 0;
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Curated geological river & tributary seeds across Aurelia's landmasses L1-L5:
 *  - Every main river begins at a real mountain cirque, canyon spring, or lake and drains into the sea.
 *  - [13] Troll Stream starts at an inland eastern highland spring (NOT east coast!), passes cleanly
 *    under bridge_troll_2 (x=9677) and bridge_troll_1 (x=6144), and drains west into the Central Gulf.
 *  - [19] Desert River starts at a visible recessed sandstone-mesa spring at (2380, 8820) (>1.35 km
 *    clear of site_desert_pyramid!) and flows SSW into [8] Swamp wetlands and the Southern Sea.
 *  - 11 tributaries feed major stems along real MFD flow valleys and widen rivers downstream.
 */
export function getFlowRiverSeedsV2(): readonly FlowRiverSeed[] {
  const trollPts: { x: number; z: number; lock?: boolean }[] = [];
  // Flows EAST (inland mountain spring at x=10450) -> WEST under bridge_troll_2 & bridge_troll_1 -> West Sea!
  for (const x of [9677, 8900, 8100, 7300, 6600, 6144, 5400]) {
    trollPts.push({ x, z: streamCenterZ(x), lock: x === 9677 || x === 6144 });
  }

  return [
    // ================= MAIN RIVERS =================
    // R1: [5] Đỉnh Thiên Trụ mountain cirque -> Hub Northern Bay (L1)
    {
      id: 'river_hub_north',
      name: 'Sông Hoàng Kim Bắc',
      landmass: 'L1',
      sourceKind: 'mountain',
      startX: 1480,
      startZ: -5250,
      waypoints: [
        { x: 1020, z: -3300 },
        { x: 520, z: -1500 },
        { x: 155, z: -455, lock: true }, // Hub North Bay east entry (keeps Hub core 0.0000 m!)
      ],
      startHalfWidth: 10,
      maxHalfWidth: 28,
      startDepth: 1.6,
      maxDepth: 3.4,
      connectsToHub: true,
      guideWeight: 0.65,
    },
    // R2: Hub Southern U-River -> Central Gulf (L1)
    {
      id: 'river_hub_south',
      name: 'Sông Hoàng Kim Nam',
      landmass: 'L1',
      sourceKind: 'hub_outflow',
      startX: -120,
      startZ: 430,
      waypoints: [
        { x: -580, z: 1750 },
        { x: -1350, z: 3650 },
      ],
      startHalfWidth: 18,
      maxHalfWidth: 46,
      startDepth: 2.8,
      maxDepth: 5.0,
      seaLevel: true,
      connectsToHub: true,
      guideWeight: 0.55,
    },
    // R3: [4] Thiết Sơn alpine cirque (inland!) -> [11]/[15] valley -> Eastern Gulf (L1)
    {
      id: 'river_imperial_east',
      name: 'Sông Thiết Sơn',
      landmass: 'L1',
      sourceKind: 'mountain',
      startX: 8850,
      startZ: -5850,
      waypoints: [
        { x: 10250, z: -2650 },
        { x: 11750, z: 1100 },
        { x: 13200, z: 3450 },
      ],
      startHalfWidth: 10,
      maxHalfWidth: 46,
      startDepth: 1.6,
      maxDepth: 5.0,
      guideWeight: 0.42,
    },
    // R4: [13] Suối Rừng Sương Mù — Eastern highland spring -> bridge_troll_2 -> bridge_troll_1 -> West Sea (L1)
    {
      id: 'river_troll_13',
      name: 'Suối Rừng Sương Mù',
      landmass: 'L1',
      sourceKind: 'spring',
      startX: 10420,
      startZ: 15550,
      waypoints: trollPts,
      startHalfWidth: 9,
      maxHalfWidth: 23, // keeps site_troll_bridge (30 m north of bridge_troll_1) cleanly on dry north bank!
      startDepth: 1.5,
      maxDepth: 4.2,
      guideWeight: 0.85,
    },
    // R5: [20] Rừng Mưa Lục Bảo highland spring (inland!) -> Eastern Gulf (L1)
    {
      id: 'river_emerald_20',
      name: 'Sông Lục Bảo',
      landmass: 'L1',
      sourceKind: 'spring',
      startX: 6950,
      startZ: 4750,
      waypoints: [
        { x: 8950, z: 5850 },
        { x: 11550, z: 4450 },
      ],
      startHalfWidth: 9,
      maxHalfWidth: 40,
      startDepth: 1.5,
      maxDepth: 4.5,
      guideWeight: 0.42,
    },
    // R6: [9] Vách Gió Hú alpine canyon -> [2] Rừng Thế Giới Thụ -> Great Rift Sea (L3)
    {
      id: 'river_sylvaris_2',
      name: 'Sông Thế Giới Thụ',
      landmass: 'L3',
      sourceKind: 'mountain',
      startX: -8550,
      startZ: -6100,
      waypoints: [
        { x: -8350, z: -1500 },
        { x: -6750, z: 2250 },
        { x: -4600, z: 3550 },
      ],
      startHalfWidth: 10,
      maxHalfWidth: 50,
      startDepth: 1.7,
      maxDepth: 5.2,
      guideWeight: 0.30,
    },
    // R7: [18] Hồ Gương Bạc karst lake outlet -> Biển Lam Ngọc [6] (L3)
    {
      id: 'river_mirror_18',
      name: 'Sông Gương Bạc',
      landmass: 'L3',
      sourceKind: 'lake',
      startX: -8750,
      startZ: 7750,
      waypoints: [
        { x: -10850, z: 8050 },
        { x: -12950, z: 8250 },
      ],
      startHalfWidth: 20,
      maxHalfWidth: 48,
      startDepth: 3.6,
      maxDepth: 5.8,
      seaLevel: true,
      guideWeight: 0.35,
    },
    // R8: [19] Eastern Sandstone Mesa Spring (>1.35 km clear of Pyramid!) -> meandering braided [8] Swamp -> Southern Sea (L4)
    {
      id: 'river_desert_marsh',
      name: 'Sông Suối Đá Đỏ – Vảy Xanh',
      landmass: 'L4',
      sourceKind: 'spring',
      startX: 2380,
      startZ: 8820, // visible recessed canyon spring at foot of eastern sandstone mesa!
      waypoints: [
        { x: 1920, z: 10250 },
        { x: 1480, z: 11750 },
        { x: 350, z: 12950 },  // bold westward meander entering [8] wetlands
        { x: 1180, z: 14350 }, // sweeping eastward S-bend east of site_lizard_temple (0, 15305)
        { x: 620, z: 15850 },  // curving back SW around southern marsh hummocks
        { x: 1250, z: 17150 }, // meandering delta reach to Southern Sea
        { x: 850, z: 18450 },
      ],
      startHalfWidth: 9,
      maxHalfWidth: 26, // narrower main channel because flow splits into braided distributaries in [8]!
      startDepth: 1.5,
      maxDepth: 3.4,
      guideWeight: 0.52,
    },
    // R8b: Western braided distributary splitting off river_desert_marsh inside [8] Swamp!
    {
      id: 'braid_marsh_w',
      name: 'Nhánh Đầm Lầy Tây',
      landmass: 'L4',
      sourceKind: 'spring',
      startX: 460,
      startZ: 12950,
      waypoints: [
        { x: -620, z: 13650 },
        { x: -1150, z: 14850 }, // skirts east of town_dam_lay (-1306, 14038), west of lizard temple!
        { x: -420, z: 16250 },
        { x: -850, z: 17550 },
        { x: -250, z: 18650 },
      ],
      startHalfWidth: 11,
      maxHalfWidth: 20,
      startDepth: 1.6,
      maxDepth: 2.6,
      seaLevel: true,
      guideWeight: 0.62,
    },
    // R8c: Eastern braided distributary fanning through [8] wetlands!
    {
      id: 'braid_marsh_e',
      name: 'Nhánh Đầm Lầy Đông',
      landmass: 'L4',
      sourceKind: 'spring',
      startX: 1150,
      startZ: 14350,
      waypoints: [
        { x: 1880, z: 15250 },
        { x: 1450, z: 16550 },
        { x: 2050, z: 17850 },
      ],
      startHalfWidth: 10,
      maxHalfWidth: 19,
      startDepth: 1.5,
      maxDepth: 2.4,
      seaLevel: true,
      guideWeight: 0.62,
    },
    // R9: [17] Polar Glacial Peak -> Arctic Strait (L2)
    {
      id: 'river_polar_17',
      name: 'Sông Băng Hà Cực Bắc',
      landmass: 'L2',
      sourceKind: 'mountain',
      startX: 4350,
      startZ: -19250,
      waypoints: [
        { x: 1200, z: -17100 },
        { x: -1650, z: -14400 },
        { x: -2450, z: -12600 },
      ],
      startHalfWidth: 10,
      maxHalfWidth: 48,
      startDepth: 1.6,
      maxDepth: 5.2,
      guideWeight: 0.30,
    },
    // R10: [12] Cao Nguyên Đá Vụn plateau peak (south of divide -> flows cleanly SW down terraced canyon to NE Strait!)
    {
      id: 'river_crag_12',
      name: 'Hẻm Sông Đá Vụn',
      landmass: 'L5',
      sourceKind: 'mountain',
      startX: 16250,
      startZ: -7750,
      waypoints: [
        { x: 15350, z: -6550 },
        { x: 14100, z: -5350 },
        { x: 12950, z: -4450 },
      ],
      startHalfWidth: 9,
      maxHalfWidth: 34,
      startDepth: 1.6,
      maxDepth: 4.4,
      guideWeight: 0.55,
    },

    // ================= FLOW-ROUTED TRIBUTARIES (join parent main stems!) =================
    // T1: Tributary from [5] west ridge -> river_hub_north
    {
      id: 'trib_hub_north_w',
      name: 'Suối Thiên Trụ Tây',
      landmass: 'L1',
      sourceKind: 'tributary',
      isTributary: true,
      parentRiverId: 'river_hub_north',
      startX: -1250,
      startZ: -4850,
      startHalfWidth: 8,
      maxHalfWidth: 16,
      startDepth: 1.2,
      maxDepth: 2.2,
      guideWeight: 0.18,
    },
    // T2: Tributary from [4] high alpine flank -> river_imperial_east
    {
      id: 'trib_imperial_n',
      name: 'Suối Thiết Sơn Đông',
      landmass: 'L1',
      sourceKind: 'tributary',
      isTributary: true,
      parentRiverId: 'river_imperial_east',
      startX: 10650,
      startZ: -4450,
      startHalfWidth: 8,
      maxHalfWidth: 16,
      startDepth: 1.2,
      maxDepth: 2.3,
      guideWeight: 0.28,
    },
    // T3: Tributary from [11] hills -> river_imperial_east
    {
      id: 'trib_imperial_w',
      name: 'Suối Huyết Nguyệt',
      landmass: 'L1',
      sourceKind: 'tributary',
      isTributary: true,
      parentRiverId: 'river_imperial_east',
      startX: 9350,
      startZ: -650,
      startHalfWidth: 8,
      maxHalfWidth: 16,
      startDepth: 1.2,
      maxDepth: 2.2,
      guideWeight: 0.22,
    },
    // T4: Tributary from [13] northern misty hills -> river_troll_13 (between bridge_troll_1 & 2)
    {
      id: 'trib_troll_n',
      name: 'Suối Sương Mù Bắc',
      landmass: 'L1',
      sourceKind: 'tributary',
      isTributary: true,
      parentRiverId: 'river_troll_13',
      startX: 8350,
      startZ: 12150,
      startHalfWidth: 8,
      maxHalfWidth: 15,
      startDepth: 1.2,
      maxDepth: 2.2,
      guideWeight: 0.20,
    },
    // T5: Tributary from [21] Broken Sword ridge -> river_emerald_20
    {
      id: 'trib_emerald_e',
      name: 'Suối Kiếm Gãy',
      landmass: 'L1',
      sourceKind: 'tributary',
      isTributary: true,
      parentRiverId: 'river_emerald_20',
      startX: 13200,
      startZ: 6850,
      startHalfWidth: 8,
      maxHalfWidth: 16,
      startDepth: 1.2,
      maxDepth: 2.3,
      guideWeight: 0.22,
    },
    // T6: Tributary from [9] NW terraced canyon -> river_sylvaris_2
    {
      id: 'trib_sylvaris_nw',
      name: 'Suối Vách Gió',
      landmass: 'L3',
      sourceKind: 'tributary',
      isTributary: true,
      parentRiverId: 'river_sylvaris_2',
      startX: -10200,
      startZ: -4400,
      startHalfWidth: 8,
      maxHalfWidth: 17,
      startDepth: 1.2,
      maxDepth: 2.4,
      guideWeight: 0.18,
    },
    // T7: Tributary from [2] west forest ridge -> river_sylvaris_2
    {
      id: 'trib_sylvaris_w',
      name: 'Suối Tán Lá',
      landmass: 'L3',
      sourceKind: 'tributary',
      isTributary: true,
      parentRiverId: 'river_sylvaris_2',
      startX: -10450,
      startZ: 1450,
      startHalfWidth: 8,
      maxHalfWidth: 16,
      startDepth: 1.2,
      maxDepth: 2.3,
      guideWeight: 0.22,
    },
    // T8: Tributary from [19] southern sandstone mesa spring -> river_desert_marsh (clear of pyramid!)
    {
      id: 'trib_desert_mesa',
      name: 'Suối Bàn Thạch Nam',
      landmass: 'L4',
      sourceKind: 'tributary',
      isTributary: true,
      parentRiverId: 'river_desert_marsh',
      startX: 1180,
      startZ: 9950,
      startHalfWidth: 8,
      maxHalfWidth: 14,
      startDepth: 1.1,
      maxDepth: 2.0,
      guideWeight: 0.25,
    },
    // T9: Tributary from [7] wild steppe hills -> [8] river_desert_marsh
    {
      id: 'trib_steppe_7',
      name: 'Suối Thảo Nguyên Nam',
      landmass: 'L4',
      sourceKind: 'tributary',
      isTributary: true,
      parentRiverId: 'river_desert_marsh',
      startX: -4850,
      startZ: 14650,
      startHalfWidth: 8,
      maxHalfWidth: 16,
      startDepth: 1.2,
      maxDepth: 2.2,
      guideWeight: 0.25,
    },
    // T10: Polar eastern glacier tributary -> river_polar_17 (L2)
    {
      id: 'trib_polar_e',
      name: 'Suối Băng Đông',
      landmass: 'L2',
      sourceKind: 'tributary',
      isTributary: true,
      parentRiverId: 'river_polar_17',
      startX: 7850,
      startZ: -17850,
      startHalfWidth: 8,
      maxHalfWidth: 18,
      startDepth: 1.2,
      maxDepth: 2.4,
      guideWeight: 0.20,
    },
    // T11: Polar western glacier tributary -> river_polar_17 (L2)
    {
      id: 'trib_polar_w',
      name: 'Suối Băng Tây',
      landmass: 'L2',
      sourceKind: 'tributary',
      isTributary: true,
      parentRiverId: 'river_polar_17',
      startX: -4150,
      startZ: -17650,
      startHalfWidth: 8,
      maxHalfWidth: 17,
      startDepth: 1.2,
      maxDepth: 2.3,
      guideWeight: 0.20,
    },
  ];
}

/**
 * Traces a single river or tributary downhill through the Priority-Flood + MFD flow-accumulation field,
 * steered gently by optional waypoints or parent-river confluence, and computes strictly monotonic
 * downhill water elevations & hydraulic-geometry widths (`halfWidth ~ Q^0.38`).
 */
function traceOneFlowRiver(
  seed: FlowRiverSeed,
  flow: FlowFieldSampler,
  existingMainRivers: readonly ResolvedRiver[],
): ResolvedRiver | null {
  const stepM = 85;
  const maxSteps = Math.ceil((seed.maxLengthM ?? 18000) / stepM);
  const parent = seed.parentRiverId
    ? existingMainRivers.find((r) => r.id === seed.parentRiverId) ?? null
    : null;

  // Build ordered steering target list
  const waypoints = seed.waypoints ?? [];
  let wpIdx = 0;

  // For tributaries without explicit waypoints, find the nearest downstream point on parent river
  let parentTarget: { x: number; z: number; nodeIdx: number } | null = null;
  if (parent && waypoints.length === 0) {
    let bestD = Infinity;
    let bestI = 0;
    const startH = flow.sampleRawHeight(seed.startX, seed.startZ);
    for (let i = 1; i < parent.nodes.length - 1; i++) {
      const nd = parent.nodes[i];
      // Prefer points on parent strictly lower than startH
      if (nd.waterY > startH + 8) continue;
      const d = Math.hypot(nd.x - seed.startX, nd.z - seed.startZ);
      if (d < bestD) {
        bestD = d;
        bestI = i;
      }
    }
    const pn = parent.nodes[bestI];
    parentTarget = { x: pn.x, z: pn.z, nodeIdx: bestI };
  }

  const pts: { x: number; z: number; accum: number; locked?: boolean }[] = [
    { x: seed.startX, z: seed.startZ, accum: Math.max(0.2, flow.sampleFlowAccumKm2(seed.startX, seed.startZ)) },
  ];

  let x = seed.startX;
  let z = seed.startZ;
  let prevDirX = 0;
  let prevDirZ = 0;
  let joinedParentWaterY: number | null = null;
  const guideW = seed.guideWeight ?? 0.32;

  for (let step = 0; step < maxSteps; step++) {
    // Advance waypoint if close
    while (wpIdx < waypoints.length) {
      const wp = waypoints[wpIdx];
      const distWp = Math.hypot(wp.x - x, wp.z - z);
      if (distWp < stepM * 1.15) {
        if (wp.lock) {
          x = wp.x;
          z = wp.z;
          pts.push({ x, z, accum: Math.max(0.2, flow.sampleFlowAccumKm2(x, z)), locked: true });
        }
        wpIdx++;
      } else {
        break;
      }
    }

    // Stop cleanly when reaching final locked waypoint (e.g., Hub North Bay)
    if (seed.connectsToHub && seed.id === 'river_hub_north' && wpIdx >= waypoints.length) {
      break;
    }

    // Stop cleanly if tributary joins parent river channel!
    if (parent && step >= 3) {
      let minD = Infinity;
      let hitNode: ResolvedRiverNode | null = null;
      for (let i = 0; i < parent.nodes.length; i++) {
        const nd = parent.nodes[i];
        const d = Math.hypot(nd.x - x, nd.z - z);
        if (d < minD) {
          minD = d;
          hitNode = nd;
        }
      }
      if (hitNode && minD < hitNode.halfWidth + stepM * 0.95) {
        pts.push({ x: hitNode.x, z: hitNode.z, accum: Math.max(0.2, flow.sampleFlowAccumKm2(hitNode.x, hitNode.z)) });
        joinedParentWaterY = hitNode.waterY;
        break;
      }
    }

    // Stop cleanly once main river enters the sea (coast < -60 m) — prevents rivers ever dipping into sea & looping back!
    if (!seed.isTributary && !(seed.connectsToHub && seed.id === 'river_hub_north') && step >= 4 && flow.sampleCoast(x, z) < -60) {
      break;
    }
    // Also stop any tributary immediately if it hits open sea before reaching parent
    if (seed.isTributary && step >= 3 && flow.sampleCoast(x, z) < -40) {
      break;
    }

    // Determine active steering target
    let targetX: number | null = null;
    let targetZ: number | null = null;
    let targetLocked = false;
    if (wpIdx < waypoints.length) {
      targetX = waypoints[wpIdx].x;
      targetZ = waypoints[wpIdx].z;
      targetLocked = Boolean(waypoints[wpIdx].lock);
    } else if (parentTarget) {
      targetX = parentTarget.x;
      targetZ = parentTarget.z;
    }

    // Evaluate 16 candidate directions around (x, z) using MFD flow accumulation + downhill gradient + steering
    const hHere = flow.sampleFilledHeight(x, z);
    let bestScore = -Infinity;
    let bestNx = x;
    let bestNz = z;
    let bestDx = 0;
    let bestDz = 0;

    let tdx = 0;
    let tdz = 0;
    if (targetX !== null && targetZ !== null) {
      const td = Math.max(1e-6, Math.hypot(targetX - x, targetZ - z));
      tdx = (targetX - x) / td;
      tdz = (targetZ - z) / td;
    }

    const effGuide = targetLocked ? Math.max(guideW, 0.85) : guideW;

    for (let a = 0; a < 16; a++) {
      const ang = (a / 16) * Math.PI * 2;
      const dx = Math.cos(ang);
      const dz = Math.sin(ang);
      // Prevent sharp >110 deg reversals
      if (step > 0 && dx * prevDirX + dz * prevDirZ < -0.35) continue;

      const nx = x + dx * stepM;
      const nz = z + dz * stepM;
      const nh = flow.sampleFilledHeight(nx, nz);
      const drop = clamp((hHere - nh) / 14, -0.5, 2.2);
      const acc = flow.sampleFlowAccumKm2(nx, nz);
      const flowPull = Math.log10(1 + acc * 12) * 0.95;
      const smoothPull = step > 0 ? (dx * prevDirX + dz * prevDirZ) * 0.42 : 0;
      const guidePull = targetX !== null ? (dx * tdx + dz * tdz) * (effGuide * 2.8) : 0;
      const coastPull =
        !seed.isTributary && wpIdx >= waypoints.length
          ? clamp((flow.sampleCoast(x, z) - flow.sampleCoast(nx, nz)) / 180, -0.5, 1.2) * 0.85
          : 0;

      const score = drop * (1 - effGuide * 0.55) + flowPull * (1 - effGuide * 0.5) + smoothPull + guidePull + coastPull;
      if (score > bestScore) {
        bestScore = score;
        bestNx = nx;
        bestNz = nz;
        bestDx = dx;
        bestDz = dz;
      }
    }

    // Avoid stalling or looping
    if (bestScore === -Infinity) break;
    x = bestNx;
    z = bestNz;
    prevDirX = bestDx;
    prevDirZ = bestDz;
    pts.push({ x, z, accum: Math.max(0.2, flow.sampleFlowAccumKm2(x, z)) });
  }

  if (pts.length < 3) return null;

  // Chaikin-like gentle smoothing (2 passes) keeping endpoints & locked bridge/Hub points exact!
  for (let pass = 0; pass < 2; pass++) {
    const sx = new Float64Array(pts.length);
    const sz = new Float64Array(pts.length);
    for (let i = 0; i < pts.length; i++) {
      if (i === 0 || i === pts.length - 1 || pts[i].locked) {
        sx[i] = pts[i].x;
        sz[i] = pts[i].z;
      } else {
        sx[i] = 0.25 * pts[i - 1].x + 0.5 * pts[i].x + 0.25 * pts[i + 1].x;
        sz[i] = 0.25 * pts[i - 1].z + 0.5 * pts[i].z + 0.25 * pts[i + 1].z;
      }
    }
    for (let i = 0; i < pts.length; i++) {
      pts[i].x = sx[i];
      pts[i].z = sz[i];
    }
  }

  // Compute cumulative distance s, raw ground heights & monotonic drainage accumulation Q(s)
  const n = pts.length;
  const sArr = new Float64Array(n);
  const rawG = new Float64Array(n);
  const coastArr = new Float64Array(n);
  const qArr = new Float64Array(n);

  for (let i = 0; i < n; i++) {
    if (i > 0) sArr[i] = sArr[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
    rawG[i] = flow.sampleRawHeight(pts[i].x, pts[i].z);
    coastArr[i] = flow.sampleCoast(pts[i].x, pts[i].z);
    // Monotonic cumulative drainage proxy Q(s) ensures rivers ALWAYS widen downstream!
    const localAcc = Math.max(0.2, flow.sampleFlowAccumKm2(pts[i].x, pts[i].z));
    qArr[i] = i === 0 ? localAcc : Math.max(qArr[i - 1] + 0.14, localAcc);
  }

  // Smooth ground profile over local window before monotonic waterY projection
  const smoothG = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    let cnt = 0;
    for (let k = Math.max(0, i - 3); k <= Math.min(n - 1, i + 3); k++) {
      sum += rawG[k];
      cnt++;
    }
    smoothG[i] = sum / cnt;
  }

  // Strictly monotonic non-increasing waterY(s)!
  const waterY = new Float64Array(n);
  const endWaterTarget = joinedParentWaterY !== null ? joinedParentWaterY : RIVER_SEA_LEVEL;

  if (seed.seaLevel) {
    waterY.fill(RIVER_SEA_LEVEL);
  } else {
    for (let i = 0; i < n; i++) {
      const seaFade = seed.isTributary ? 1 : ss(-40, 460, coastArr[i]);
      const naturalTarget = Math.max(
        endWaterTarget,
        (smoothG[i] - 3.2) * seaFade + endWaterTarget * (1 - seaFade),
      );
      if (i === 0) {
        waterY[i] = Math.max(endWaterTarget, naturalTarget);
      } else {
        const ds = Math.max(1, sArr[i] - sArr[i - 1]);
        const minDrop = waterY[i - 1] > endWaterTarget + 0.05 ? ds * 0.0003 : 0;
        waterY[i] = Math.max(endWaterTarget, Math.min(waterY[i - 1] - minDrop, naturalTarget));
      }
    }

    // Special deck-clearance clamp for [13] Troll Stream so BOTH bridge_troll_2 (x=9677) & bridge_troll_1 (x=6144)
    // sit cleanly at deckY = 5.0 m above water (waterY <= -0.6 m from bridge_troll_2 downstream to the West Sea!)
    if (seed.id === 'river_troll_13') {
      for (let i = 0; i < n; i++) {
        if (pts[i].x <= 9750) {
          waterY[i] = RIVER_SEA_LEVEL;
        } else {
          // Smooth cascade from eastern spring down to bridge_troll_2 gorge
          const t = clamp((pts[i].x - 9750) / Math.max(1, seed.startX - 9750), 0, 1);
          waterY[i] = lerp(RIVER_SEA_LEVEL, Math.min(waterY[i], 38), t * t);
        }
      }
    }

    // Smooth tail into endWaterTarget (sea or parent river confluence)
    const tailLen = Math.min(n, Math.max(4, Math.floor(n * 0.16)));
    if (waterY[n - 1] > endWaterTarget) {
      for (let i = n - tailLen; i < n; i++) {
        const t = (i - (n - tailLen)) / Math.max(1, tailLen - 1);
        waterY[i] = lerp(waterY[i], endWaterTarget, t * t);
      }
      waterY[n - 1] = endWaterTarget;
    }

    // Absolute invariant pass: waterY[i] <= waterY[i-1] everywhere!
    for (let i = 1; i < n; i++) {
      if (waterY[i] > waterY[i - 1]) waterY[i] = waterY[i - 1];
    }
  }

  // Hydraulic-geometry downstream widening: halfWidth(s) grows with Q(s)^0.38 + smooth progress u!
  const totalS = Math.max(1, sArr[n - 1]);
  const qMax = Math.max(1, qArr[n - 1]);
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  const nodes: ResolvedRiverNode[] = [];

  for (let i = 0; i < n; i++) {
    const u = sArr[i] / totalS;
    const qNorm = Math.pow(qArr[i] / qMax, 0.38);
    const widen = clamp(0.45 * u + 0.55 * qNorm, 0, 1);
    const hw = lerp(seed.startHalfWidth, seed.maxHalfWidth, widen);
    const depth = lerp(seed.startDepth, seed.maxDepth, widen);
    const bankHw = hw * (seed.isTributary ? 2.2 : 2.55) + 18;
    const pad = bankHw + 40;
    if (pts[i].x - pad < minX) minX = pts[i].x - pad;
    if (pts[i].x + pad > maxX) maxX = pts[i].x + pad;
    if (pts[i].z - pad < minZ) minZ = pts[i].z - pad;
    if (pts[i].z + pad > maxZ) maxZ = pts[i].z + pad;

    nodes.push({
      x: pts[i].x,
      z: pts[i].z,
      waterY: waterY[i],
      bedY: waterY[i] - depth,
      halfWidth: hw,
      bankHalfWidth: bankHw,
      depth,
      s: sArr[i],
    });
  }

  return {
    id: seed.id,
    name: seed.name,
    landmass: seed.landmass,
    sourceKind: seed.sourceKind,
    isTributary: Boolean(seed.isTributary),
    parentRiverId: seed.parentRiverId,
    connectsToHub: Boolean(seed.connectsToHub),
    minX,
    maxX,
    minZ,
    maxZ,
    nodes,
  };
}

/**
 * Resolves the entire flow-guided network (main rivers first, then tributaries that merge into
 * parent stems and widen them below confluences!).
 */
export function resolveFlowRivers(
  flow: FlowFieldSampler,
  seeds: readonly FlowRiverSeed[] = getFlowRiverSeedsV2(),
): ResolvedRiver[] {
  const mainSeeds = seeds.filter((s) => !s.isTributary);
  const tribSeeds = seeds.filter((s) => s.isTributary);

  const resolvedMain: ResolvedRiver[] = [];
  for (const ms of mainSeeds) {
    const r = traceOneFlowRiver(ms, flow, resolvedMain);
    if (r) resolvedMain.push(r);
  }

  const resolvedTribs: ResolvedRiver[] = [];
  for (const ts of tribSeeds) {
    const r = traceOneFlowRiver(ts, flow, resolvedMain);
    if (r) resolvedTribs.push(r);
  }

  // Boost main-river width gently downstream of every tributary confluence (+12% per tributary!)
  for (const tr of resolvedTribs) {
    if (!tr.parentRiverId) continue;
    const parent = resolvedMain.find((m) => m.id === tr.parentRiverId);
    if (!parent) continue;
    const end = tr.nodes[tr.nodes.length - 1];
    let hitIdx = 0;
    let bestD = Infinity;
    for (let i = 0; i < parent.nodes.length; i++) {
      const d = Math.hypot(parent.nodes[i].x - end.x, parent.nodes[i].z - end.z);
      if (d < bestD) {
        bestD = d;
        hitIdx = i;
      }
    }
    const mutableNodes = parent.nodes as ResolvedRiverNode[];
    for (let i = hitIdx; i < mutableNodes.length; i++) {
      const ramp = ss(hitIdx, Math.min(mutableNodes.length - 1, hitIdx + 4), i);
      mutableNodes[i] = {
        ...mutableNodes[i],
        halfWidth: mutableNodes[i].halfWidth * (1 + 0.14 * ramp),
        bankHalfWidth: mutableNodes[i].bankHalfWidth * (1 + 0.12 * ramp),
      };
    }
  }

  return [...resolvedMain, ...resolvedTribs];
}

/** Verifies the strict non-uphill invariant across all resolved rivers & tributaries. */
export function verifyRiverMonotonicity(rivers: readonly ResolvedRiver[]): {
  ok: boolean;
  uphillSegments: number;
  maxUphillMeters: number;
  minWaterWidthM: number;
  minBankWidthM: number;
  mainCount: number;
  tributaryCount: number;
} {
  let uphillSegments = 0;
  let maxUphillMeters = 0;
  let minWaterWidthM = Infinity;
  let minBankWidthM = Infinity;
  let mainCount = 0;
  let tributaryCount = 0;

  for (const r of rivers) {
    if (r.isTributary) tributaryCount++;
    else mainCount++;
    for (let i = 0; i < r.nodes.length; i++) {
      const n = r.nodes[i];
      minWaterWidthM = Math.min(minWaterWidthM, n.halfWidth * 2);
      minBankWidthM = Math.min(minBankWidthM, n.bankHalfWidth * 2);
      if (i > 0) {
        const diff = n.waterY - r.nodes[i - 1].waterY;
        if (diff > 1e-6) {
          uphillSegments++;
          maxUphillMeters = Math.max(maxUphillMeters, diff);
        }
      }
    }
  }
  return {
    ok: uphillSegments === 0,
    uphillSegments,
    maxUphillMeters,
    minWaterWidthM,
    minBankWidthM,
    mainCount,
    tributaryCount,
  };
}

interface SegBox {
  startIdx: number;
  endIdx: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

interface IndexedRiver {
  river: ResolvedRiver;
  boxes: readonly SegBox[];
  hasElevatedWater: boolean;
}

/** Fast O(1)-rejected spatial query & analytic carving engine for resolved rivers & tributaries. */
export class RiverField {
  private readonly indexed: readonly IndexedRiver[];
  // 256 m uniform 2D spatial grid (CSR format) for O(1) river segment lookup
  private readonly gridMinX: number;
  private readonly gridMinZ: number;
  private readonly gridCols: number;
  private readonly gridRows: number;
  private readonly invCellSize: number;
  private readonly cellOffsets: Int32Array;
  private readonly cellEntries: Int32Array;

  constructor(public readonly rivers: readonly ResolvedRiver[]) {
    const CHUNK = 10;
    let gMinX = Infinity, gMaxX = -Infinity, gMinZ = Infinity, gMaxZ = -Infinity;

    this.indexed = rivers.map((rawRiver) => {
      // Ensure mountain river valley banks have generous slope width (>= hw*3.6 + 140 m) so canyon walls stay <= 2.2 m/m!
      const nodes = rawRiver.nodes.map((nd) => ({
        ...nd,
        bankHalfWidth: Math.max(nd.bankHalfWidth, nd.halfWidth * 3.6 + 140),
      }));
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      let hasElevatedWater = false;
      for (let i = 0; i < nodes.length; i++) {
        const nd = nodes[i];
        if (nd.waterY > RIVER_SEA_LEVEL + 0.15) hasElevatedWater = true;
        const p = nd.bankHalfWidth + 16;
        if (nd.x - p < minX) minX = nd.x - p;
        if (nd.x + p > maxX) maxX = nd.x + p;
        if (nd.z - p < minZ) minZ = nd.z - p;
        if (nd.z + p > maxZ) maxZ = nd.z + p;
      }
      if (minX < gMinX) gMinX = minX;
      if (maxX > gMaxX) gMaxX = maxX;
      if (minZ < gMinZ) gMinZ = minZ;
      if (maxZ > gMaxZ) gMaxZ = maxZ;
      const river: ResolvedRiver = { ...rawRiver, minX, maxX, minZ, maxZ, nodes };
      const boxes: SegBox[] = [];
      for (let i = 0; i < nodes.length - 1; i += CHUNK) {
        const end = Math.min(nodes.length - 1, i + CHUNK);
        let bMinX = Infinity, bMaxX = -Infinity, bMinZ = Infinity, bMaxZ = -Infinity;
        for (let k = i; k <= end; k++) {
          const nd = nodes[k];
          const p = nd.bankHalfWidth + 10;
          if (nd.x - p < bMinX) bMinX = nd.x - p;
          if (nd.x + p > bMaxX) bMaxX = nd.x + p;
          if (nd.z - p < bMinZ) bMinZ = nd.z - p;
          if (nd.z + p > bMaxZ) bMaxZ = nd.z + p;
        }
        boxes.push({ startIdx: i, endIdx: end, minX: bMinX, maxX: bMaxX, minZ: bMinZ, maxZ: bMaxZ });
      }
      return { river, boxes, hasElevatedWater };
    });

    const CELL = 256;
    if (!Number.isFinite(gMinX)) {
      this.gridMinX = 0;
      this.gridMinZ = 0;
      this.gridCols = 0;
      this.gridRows = 0;
      this.invCellSize = 1 / CELL;
      this.cellOffsets = new Int32Array(1);
      this.cellEntries = new Int32Array(0);
      return;
    }
    this.gridMinX = Math.floor(gMinX / CELL) * CELL;
    this.gridMinZ = Math.floor(gMinZ / CELL) * CELL;
    this.gridCols = Math.max(1, Math.ceil((gMaxX - this.gridMinX) / CELL) + 1);
    this.gridRows = Math.max(1, Math.ceil((gMaxZ - this.gridMinZ) / CELL) + 1);
    this.invCellSize = 1 / CELL;
    const totalCells = this.gridCols * this.gridRows;
    const counts = new Int32Array(totalCells);

    // Pass 1: count segment overlaps per 256 m cell
    for (let ri = 0; ri < this.indexed.length; ri++) {
      const nodes = this.indexed[ri].river.nodes;
      for (let si = 0; si < nodes.length - 1; si++) {
        const a = nodes[si];
        const c = nodes[si + 1];
        const pad = Math.max(a.bankHalfWidth, c.bankHalfWidth) + 2;
        const c0 = Math.max(0, Math.floor((Math.min(a.x, c.x) - pad - this.gridMinX) * this.invCellSize));
        const c1 = Math.min(this.gridCols - 1, Math.floor((Math.max(a.x, c.x) + pad - this.gridMinX) * this.invCellSize));
        const r0 = Math.max(0, Math.floor((Math.min(a.z, c.z) - pad - this.gridMinZ) * this.invCellSize));
        const r1 = Math.min(this.gridRows - 1, Math.floor((Math.max(a.z, c.z) + pad - this.gridMinZ) * this.invCellSize));
        for (let r = r0; r <= r1; r++) {
          const rowBase = r * this.gridCols;
          for (let col = c0; col <= c1; col++) counts[rowBase + col]++;
        }
      }
    }

    // Build prefix offsets (CSR)
    const offsets = new Int32Array(totalCells + 1);
    let totalEntries = 0;
    for (let i = 0; i < totalCells; i++) {
      offsets[i] = totalEntries;
      totalEntries += counts[i];
    }
    offsets[totalCells] = totalEntries;
    const entries = new Int32Array(totalEntries);
    const cursor = offsets.slice(0, totalCells);

    // Pass 2: fill entries in strictly ascending (ri, si) order so tie-breaking is bit-identical to linear scan
    for (let ri = 0; ri < this.indexed.length; ri++) {
      const nodes = this.indexed[ri].river.nodes;
      for (let si = 0; si < nodes.length - 1; si++) {
        const a = nodes[si];
        const c = nodes[si + 1];
        const pad = Math.max(a.bankHalfWidth, c.bankHalfWidth) + 2;
        const c0 = Math.max(0, Math.floor((Math.min(a.x, c.x) - pad - this.gridMinX) * this.invCellSize));
        const c1 = Math.min(this.gridCols - 1, Math.floor((Math.max(a.x, c.x) + pad - this.gridMinX) * this.invCellSize));
        const r0 = Math.max(0, Math.floor((Math.min(a.z, c.z) - pad - this.gridMinZ) * this.invCellSize));
        const r1 = Math.min(this.gridRows - 1, Math.floor((Math.max(a.z, c.z) + pad - this.gridMinZ) * this.invCellSize));
        const packed = (ri << 16) | si;
        for (let r = r0; r <= r1; r++) {
          const rowBase = r * this.gridCols;
          for (let col = c0; col <= c1; col++) {
            const idx = rowBase + col;
            entries[cursor[idx]++] = packed;
          }
        }
      }
    }
    this.cellOffsets = offsets;
    this.cellEntries = entries;
  }

  /** Fast AABB test: does a terrain chunk intersect any elevated river (`waterY > SEA_LEVEL`)? */
  intersectsElevatedBox(minX: number, maxX: number, minZ: number, maxZ: number): boolean {
    for (let ri = 0; ri < this.indexed.length; ri++) {
      const ir = this.indexed[ri];
      if (!ir.hasElevatedWater) continue;
      const r = ir.river;
      if (maxX < r.minX || minX > r.maxX || maxZ < r.minZ || minZ > r.maxZ) continue;
      return true;
    }
    return false;
  }

  /** Returns closest river sample if (x, z) lies inside any river's bank/valley envelope, else null. */
  sample(x: number, z: number): RiverSample | null {
    const col = Math.floor((x - this.gridMinX) * this.invCellSize);
    if (col < 0 || col >= this.gridCols) return null;
    const row = Math.floor((z - this.gridMinZ) * this.invCellSize);
    if (row < 0 || row >= this.gridRows) return null;
    const cellIdx = row * this.gridCols + col;
    const start = this.cellOffsets[cellIdx];
    const end = this.cellOffsets[cellIdx + 1];
    if (start === end) return null;

    let best: RiverSample | null = null;
    let bestNormDist = 1.0001;
    const entries = this.cellEntries;

    for (let ei = start; ei < end; ei++) {
      const packed = entries[ei];
      const ri = packed >>> 16;
      const i = packed & 0xffff;
      const r = this.indexed[ri].river;
      const nodes = r.nodes;
      const a = nodes[i];
      const c = nodes[i + 1];
      const dx = c.x - a.x;
      const dz = c.z - a.z;
      const lenSq = dx * dx + dz * dz;
      const t = lenSq > 1e-6 ? clamp(((x - a.x) * dx + (z - a.z) * dz) / lenSq, 0, 1) : 0;
      const px = a.x + dx * t;
      const pz = a.z + dz * t;
      const dist = Math.hypot(x - px, z - pz);
      const bankHalfWidth = lerp(a.bankHalfWidth, c.bankHalfWidth, t);
      if (dist >= bankHalfWidth) continue;

      const normDist = dist / bankHalfWidth;
      if (normDist < bestNormDist) {
        bestNormDist = normDist;
        const halfWidth = lerp(a.halfWidth, c.halfWidth, t);
        const waterY = lerp(a.waterY, c.waterY, t);
        const bedY = lerp(a.bedY, c.bedY, t);
        const depth = lerp(a.depth, c.depth, t);
        const invLen = lenSq > 1e-6 ? 1 / Math.sqrt(lenSq) : 0;
        const inWater = 1 - ss(halfWidth * 0.65, halfWidth * 1.08, dist);
        const inValley = 1 - ss(halfWidth * 0.9, bankHalfWidth, dist);
        best = {
          riverId: r.id,
          dist,
          halfWidth,
          bankHalfWidth,
          waterY,
          bedY,
          depth,
          inWater,
          inValley,
          flowX: dx * invLen,
          flowZ: dz * invLen,
          connectsToHub: r.connectsToHub,
        };
      }
    }

    return best;
  }

  /** Analytically carves riverbeds & walkable banks on top of `baseH`, protecting Hub core (0.0000 m). */
  carveHeight(x: number, z: number, baseH: number, hubMask = 0, siteMask = 1): number {
    if (hubMask >= 0.999) return baseH;
    const s = this.sample(x, z);
    if (!s) return baseH;

    const guard = (1 - hubMask) * (s.connectsToHub ? 1 : 0.25 + 0.75 * siteMask);
    if (guard <= 0.001) return baseH;

    const channelT = clamp(s.dist / Math.max(1, s.halfWidth), 0, 1);
    // If (x, z) lies inside a designated shallow gravel ford, limit water depth to ~0.42 m (<= MAX_WADE_DEPTH 0.8 m!)
    let effBedY = s.bedY;
    if (activeCrossings.length > 0 && s.dist <= s.halfWidth * 1.15) {
      for (let ci = 0; ci < activeCrossings.length; ci++) {
        const cr = activeCrossings[ci];
        if (cr.crossingKind !== 'ford' || cr.riverId !== s.riverId) continue;
        const dFord = Math.hypot(x - cr.x, z - cr.z);
        const fordR = Math.max(18, cr.waterWidth * 0.75);
        if (dFord < fordR * 1.6) {
          const fm = 1 - ss(fordR * 0.55, fordR * 1.6, dFord);
          const fordBedY = s.waterY - 0.42;
          if (fordBedY > effBedY) effBedY = lerp(effBedY, fordBedY, fm);
        }
      }
    }
    const channelBed = effBedY + (s.waterY + 1.2 - effBedY) * (0.5 - 0.5 * Math.cos(channelT * Math.PI));
    const bankEdgeH = Math.min(baseH, s.waterY + 2.2 + (baseH - s.waterY) * 0.25);
    const crossH =
      s.dist <= s.halfWidth
        ? channelBed
        : lerp(s.waterY + 1.2, Math.max(s.waterY + 1.2, bankEdgeH), ss(s.halfWidth, s.bankHalfWidth, s.dist));

    if (crossH >= baseH) return baseH;
    const blend = Math.max(s.inWater, s.inValley * 0.92) * guard;
    return lerp(baseH, crossH, blend);
  }
}

// ---------------------------------------------------------------------------------------------
// Runtime active RiverField & road-crossing bridges (pure TS injection — zero I/O in packages/shared/src)
// ---------------------------------------------------------------------------------------------

let activeRiverField: RiverField | null = null;
let activeCrossings: readonly RiverRoadCrossing[] = [];

export function setActiveRivers(rivers: readonly ResolvedRiver[] | null): void {
  activeRiverField = rivers && rivers.length > 0 ? new RiverField(rivers) : null;
}

export function getActiveRiverField(): RiverField | null {
  return activeRiverField;
}

export function setActiveRiverCrossings(crossings: readonly RiverRoadCrossing[] | null): void {
  activeCrossings = crossings ?? [];
}

export function getActiveRiverCrossings(): readonly RiverRoadCrossing[] {
  return activeCrossings;
}

/** Approach ramp length (m) added beyond bridgeLength/2 on both ends so bridge decks meet terrain smoothly. */
export const BRIDGE_RAMP_EXTRA = 14;

/**
 * Evaluates the smooth bridge deck profile (crown arch + gentle approach ramps down to banks)
 * at longitudinal offset `along` (m) from the bridge center. Returns null outside the bridge + ramp span.
 */
export function evalRiverBridgeDeckProfile(c: RiverRoadCrossing, along: number): number | null {
  const halfL = c.bridgeLength * 0.5;
  const totalHalfL = halfL + BRIDGE_RAMP_EXTRA;
  const a = Math.abs(along);
  if (a > totalHalfL) return null;
  const spanHalf = halfL * 0.65;
  if (a <= spanHalf) {
    const arch = Math.cos((a / Math.max(1, spanHalf)) * Math.PI * 0.5) * 0.85;
    return c.deckY + arch;
  }
  const t = (a - spanHalf) / Math.max(1, totalHalfL - spanHalf);
  const s = t * t * (3 - 2 * t);
  return lerp(c.deckY, c.waterY - 0.6, s);
}

/**
 * Evaluates walkable deck height (m) if (x, z) stands on an auto-generated river road bridge.
 * Returns null if not on any auto-generated bridge.
 */
export function sampleRiverBridgeDeckHeight(x: number, z: number): number | null {
  if (activeCrossings.length === 0) return null;
  let bestY: number | null = null;
  for (let i = 0; i < activeCrossings.length; i++) {
    const c = activeCrossings[i];
    if (c.crossingKind !== 'bridge') continue;
    const totalHalfL = c.bridgeLength * 0.5 + BRIDGE_RAMP_EXTRA;
    const dx = x - c.x;
    const dz = z - c.z;
    if (Math.abs(dx) > totalHalfL + c.halfWidth + 2 || Math.abs(dz) > totalHalfL + c.halfWidth + 2) continue;
    // Rotate into bridge local frame (roadYaw = atan2(dx, dz))
    const sinY = Math.sin(c.roadYaw);
    const cosY = Math.cos(c.roadYaw);
    const along = dx * sinY + dz * cosY;
    const across = Math.abs(dx * cosY - dz * sinY);
    if (Math.abs(along) <= totalHalfL && across <= c.halfWidth + 0.35) {
      const y = evalRiverBridgeDeckProfile(c, along);
      if (y !== null && (bestY === null || y > bestY)) bestY = y;
    }
  }
  return bestY;
}

/**
 * Detects every intersection between precomputed roads (`WORLD_ROADS`) and resolved rivers,
 * classifying each crossing as a stone bridge (wide/deep) or walkable gravel ford (shallow trail).
 */
export function detectRoadRiverCrossings(
  roads: readonly RoadPath[],
  riverField: RiverField,
): RiverRoadCrossing[] {
  const crossings: RiverRoadCrossing[] = [];
  const riverNames = new Map(riverField.rivers.map((r) => [r.id, r.name]));

  for (const road of roads) {
    let inRiverId: string | null = null;
    let bestSample: RiverSample | null = null;
    let bestX = 0;
    let bestZ = 0;
    let bestYaw = 0;

    for (let i = 1; i < road.points.length; i++) {
      const [x0, z0] = road.points[i - 1];
      const [x1, z1] = road.points[i];
      const segLen = Math.hypot(x1 - x0, z1 - z0);
      const steps = Math.max(1, Math.ceil(segLen / 12));
      const yaw = Math.atan2(x1 - x0, z1 - z0);

      for (let k = 0; k <= steps; k++) {
        const t = k / steps;
        const x = lerp(x0, x1, t);
        const z = lerp(z0, z1, t);
        const s = riverField.sample(x, z);
        const wet = s !== null && s.dist <= s.halfWidth * 1.15;

        if (wet && s) {
          if (inRiverId === s.riverId) {
            if (!bestSample || s.dist < bestSample.dist) {
              bestSample = s;
              bestX = x;
              bestZ = z;
              bestYaw = yaw;
            }
          } else {
            if (inRiverId && bestSample) {
              pushCrossing(crossings, road, riverNames, bestSample, bestX, bestZ, bestYaw);
            }
            inRiverId = s.riverId;
            bestSample = s;
            bestX = x;
            bestZ = z;
            bestYaw = yaw;
          }
        } else if (inRiverId && bestSample) {
          pushCrossing(crossings, road, riverNames, bestSample, bestX, bestZ, bestYaw);
          inRiverId = null;
          bestSample = null;
        }
      }
    }
    if (inRiverId && bestSample) {
      pushCrossing(crossings, road, riverNames, bestSample, bestX, bestZ, bestYaw);
    }
  }
  return crossings;
}

function pushCrossing(
  out: RiverRoadCrossing[],
  road: RoadPath,
  riverNames: Map<string, string>,
  s: RiverSample,
  x: number,
  z: number,
  yaw: number,
): void {
  // Skip duplicate crossings within 120 m on the same river (even from overlapping roads!) or on top of Troll bridges
  for (const prev of out) {
    if (prev.riverId === s.riverId && Math.hypot(prev.x - x, prev.z - z) < 140) {
      return;
    }
  }
  if (s.riverId === 'river_troll_13' && (Math.hypot(x - 6144, z - 15532) < 160 || Math.hypot(x - 9677, z - 16330) < 160)) {
    return;
  }
  const waterWidth = s.halfWidth * 2;
  // Rustic trails crossing moderate reaches (<= 58 m, depth <= 3.2 m) become shallow wadeable stone fords (depth 0.42 m <= 0.8 m);
  // Main roads and wider/deeper rivers get arched stone bridges spanning bank-to-bank!
  const isFord = road.kind === 'trail' && waterWidth <= 58 && s.depth <= 3.2;
  out.push({
    id: `crossing_${out.length + 1}_${s.riverId}`,
    roadId: road.id,
    roadKind: road.kind,
    riverId: s.riverId,
    riverName: riverNames.get(s.riverId) ?? s.riverId,
    x,
    z,
    roadYaw: yaw,
    waterWidth,
    waterY: s.waterY,
    depth: s.depth,
    crossingKind: isFord ? 'ford' : 'bridge',
    deckY: isFord ? s.waterY - 0.42 : s.waterY + 2.2,
    bridgeLength: isFord ? Math.ceil(waterWidth + 14) : Math.ceil(waterWidth * 1.45 + 24),
    halfWidth: road.kind === 'main' ? 4.4 : 3.2,
  });
}
