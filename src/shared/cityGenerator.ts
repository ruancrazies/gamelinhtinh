/**
 * Deterministic generator for Hub City layout, districts, buildings, landmarks,
 * props, plots, trees, NPC waypoints, and spawns/bookmarks.
 * Pure TypeScript — zero Three.js or DOM imports.
 */
import { LAYOUT_ANCHORS, MAX_PLAYERS_PER_ZONE, PALETTE } from './constants.ts';
import { SeededRNG } from './rng.ts';
import { getRiverBankSignedDistance, getTerrainHeight, getWalkableSurfaceHeight } from './terrainMath.ts';
import type {
  BuildingParams,
  BuildingStyle,
  BuntingSpec,
  CityLayoutData,
  DistrictSpec,
  LandmarkSpec,
  PlotSpec,
  PropSpec,
  RoofType,
  SpawnsData,
  TreeSpec,
  WaypointNode,
} from './types.ts';

interface Footprint {
  x: number;
  z: number;
  r: number;
}

function overlapsAny(x: number, z: number, r: number, list: Footprint[]): boolean {
  for (const f of list) {
    if (Math.hypot(x - f.x, z - f.z) < r + f.r) return true;
  }
  return false;
}

function isClearOfRoadsAndWater(x: number, z: number, margin: number): boolean {
  if (getRiverBankSignedDistance(x, z) < margin + 3) return false;
  // Keep Grand Avenue & Castle Ramp clear
  if (Math.abs(x) < LAYOUT_ANCHORS.avenueWidth * 0.5 + margin && z <= 40 && z >= -235) return false;
  // Keep Angel Plaza clear
  if (Math.hypot(x, z) < LAYOUT_ANCHORS.plazaRadius + margin) return false;
  // Keep Roundabout clear
  if (Math.hypot(x, z - LAYOUT_ANCHORS.roundaboutZ) < LAYOUT_ANCHORS.roundaboutRadius + margin) return false;
  // Keep South Bridge road approach clear
  if (Math.abs(x) < 10 + margin && z >= 35 && z <= 110) return false;
  // Keep West & East cross streets to bridges clear
  if (Math.abs(z - LAYOUT_ANCHORS.westBridge.z) < 5 + margin && x < -42) return false;
  if (Math.abs(z - LAYOUT_ANCHORS.eastBridge.z) < 5 + margin && x > 42) return false;
  // Keep Castle Terrace clear for landmark
  if (Math.hypot(x - LAYOUT_ANCHORS.castleCenter.x, z - LAYOUT_ANCHORS.castleCenter.z) < LAYOUT_ANCHORS.castleRadius + 6) return false;
  return true;
}

export function generateCityLayout(seed: number): CityLayoutData {
  const rng = new SeededRNG(seed);
  const occupied: Footprint[] = [];

  const districts: DistrictSpec[] = [
    { id: 'angel_plaza', name: 'Angel Plaza', description: 'Grand central cobblestone circle & Respawn Shrine', center: { x: 0, y: 0, z: 0 }, radius: 45, color: '#FFE7B3' },
    { id: 'grand_avenue', name: 'Grand Avenue', description: 'Ceremonial boulevard lined with Capital townhouses & bell towers', center: { x: 0, y: 0, z: -128 }, radius: 32, color: '#F2E3C6' },
    { id: 'castle_precinct', name: 'Castle Precinct', description: 'Guild Hall / Lord Keep on +13.5m terrace with scaffolding wing', center: { x: 0, y: 13.5, z: -270 }, radius: 60, color: '#7B5AB8' },
    { id: 'craft_quarter', name: 'Craft Quarter', description: 'Dwarf-built Smithy, Apothecary, Tavern, Carpenter & Stonemason', center: { x: -68, y: 0, z: -110 }, radius: 44, color: '#E07A5F' },
    { id: 'market_trade', name: 'Market & Trade', description: 'Bustling stalls, 12 player shop plots & Trade Post', center: { x: 40, y: 0, z: 42 }, radius: 42, color: '#E9A93B' },
    { id: 'quest_service', name: 'Quest & Service', description: 'Adventurer Guild Job Board & South Bridge Guard Barracks', center: { x: -30, y: 0, z: -52 }, radius: 24, color: '#5FA052' },
    { id: 'vault_bank', name: 'The Vault (Kho đồ)', description: 'Fortified safe-storage stone bank on Angel Plaza', center: { x: 60, y: 0, z: 0 }, radius: 18, color: '#BDB6A8' },
    { id: 'build_manage', name: 'Build & Manage', description: '12 numbered housing plots & 3 active construction sites', center: { x: -100, y: 0, z: 5 }, radius: 42, color: '#A8C94D' },
    { id: 'duel_arena', name: 'Duel Arena', description: '30m open-air PvP sparring ring with spectator tiers', center: { x: 110, y: 0, z: -90 }, radius: 18, color: '#D98AA0' },
    { id: 'embassy_row', name: 'Embassy Row', description: 'Elf, Orc, and Goblin cultural enclaves', center: { x: 62, y: 0, z: -172 }, radius: 30, color: '#A58BC2' },
    { id: 'east_harbor', name: 'East Harbor', description: 'Inter-zone ferry dock ("To other regions")', center: { x: 124, y: 0, z: 5 }, radius: 26, color: '#3E8E8A' },
    { id: 'west_farmland', name: 'West Farmland', description: 'Golden wheat hills & rotating windmill', center: { x: -195, y: 0, z: -40 }, radius: 48, color: '#E0B73C' },
    { id: 'south_park', name: 'South Bank Park', description: 'Fountain lake, rotunda gazebo & parterre flower garden', center: { x: 0, y: 0, z: 170 }, radius: 95, color: '#7DB84A' },
    { id: 'wilderness', name: 'Wilderness (Free PvP)', description: 'Meadow & forest outside South Gate — Free PvP', center: { x: 0, y: 0, z: 320 }, radius: 85, color: '#C8643A' },
  ];

  // --- LANDMARKS ---
  const landmarks: LandmarkSpec[] = [
    { id: 'lm_angel_statue', kind: 'angel_statue', x: 0, y: 0, z: 0, rotationY: 0, radius: 4.5, height: 12.5, label: 'Angel Statue & Respawn Shrine', element_tags: ['Thuy'] },
    { id: 'lm_roundabout_fountain', kind: 'roundabout_fountain', x: 0, y: 0, z: LAYOUT_ANCHORS.roundaboutZ, rotationY: 0, radius: 5, height: 5.5, label: 'Avenue Fountain Roundabout', element_tags: ['Thuy'] },
    { id: 'lm_castle_keep', kind: 'castle_keep', x: 0, y: LAYOUT_ANCHORS.castleElevation, z: LAYOUT_ANCHORS.castleCenter.z, rotationY: 0, radius: 58, height: 60, label: 'Guild Hall / Lord Keep', element_tags: ['Loi', 'Hoa', 'Tho'] },
    { id: 'lm_beanstalk_1', kind: 'beanstalk', x: -58, y: 0, z: -348, rotationY: 0.4, radius: 4, height: 155, label: 'Giant Sky Vine West', element_tags: ['Phong'] },
    { id: 'lm_beanstalk_2', kind: 'beanstalk', x: 18, y: 0, z: -365, rotationY: 1.9, radius: 4.5, height: 175, label: 'Giant Sky Vine Center', element_tags: ['Phong'] },
    { id: 'lm_beanstalk_3', kind: 'beanstalk', x: 74, y: 0, z: -342, rotationY: 3.1, radius: 3.5, height: 140, label: 'Giant Sky Vine East', element_tags: ['Phong'] },
    { id: 'lm_duel_arena', kind: 'duel_arena', x: LAYOUT_ANCHORS.duelArena.x, y: 0, z: LAYOUT_ANCHORS.duelArena.z, rotationY: 0, radius: 15, height: 4.5, label: 'Duel Arena (PvP giao hữu)', element_tags: ['Tho', 'Phong'] },
    { id: 'lm_vault_bank', kind: 'vault_bank', x: 60, y: 0, z: 0, rotationY: -Math.PI * 0.5, width: 22, depth: 26, height: 14, label: 'The Vault (Kho đồ)', element_tags: ['Tho'] },
    { id: 'lm_guild_hall', kind: 'guild_hall', x: -34, y: 0, z: -56, rotationY: Math.PI * 0.15, width: 20, depth: 16, height: 12, label: "Adventurer's Guild", element_tags: ['Hoa'] },
    { id: 'lm_guard_barracks', kind: 'guard_barracks', x: -24, y: 0, z: 56, rotationY: Math.PI * 0.5, width: 16, depth: 12, height: 9, label: 'Guard Barracks', element_tags: ['Tho'] },
    { id: 'lm_smithy', kind: 'smithy', x: -46, y: 0, z: -85, rotationY: Math.PI * 0.5, width: 15, depth: 12, height: 7.5, label: 'Dwarf Forge & Smithy', element_tags: ['Hoa', 'Loi'] },
    { id: 'lm_glass_hall', kind: 'glass_hall', x: 34, y: 0, z: -78, rotationY: -Math.PI * 0.5, width: 18, depth: 24, height: 12, label: 'Crystal Arcade Hall', element_tags: [] },
    { id: 'lm_windmill', kind: 'windmill', x: LAYOUT_ANCHORS.windmill.x, y: getTerrainHeight(LAYOUT_ANCHORS.windmill.x, LAYOUT_ANCHORS.windmill.z, seed), z: LAYOUT_ANCHORS.windmill.z, rotationY: 0.35, radius: 4.5, height: 17, label: 'West Farmland Windmill', element_tags: ['Phong'] },
    { id: 'lm_east_harbor', kind: 'east_harbor', x: 120, y: 0, z: 7, rotationY: 0, width: 20, depth: 50, height: 8, label: 'East Harbor Ferry Dock', element_tags: ['Thuy', 'Loi'] },
    { id: 'lm_fountain_lake', kind: 'fountain_lake', x: LAYOUT_ANCHORS.fountainLake.x, y: 0, z: LAYOUT_ANCHORS.fountainLake.z, rotationY: 0, width: 90, depth: 45, height: 25, label: 'South Park Fountain Lake', element_tags: ['Thuy'] },
    { id: 'lm_rotunda', kind: 'rotunda', x: LAYOUT_ANCHORS.rotunda.x, y: 0, z: LAYOUT_ANCHORS.rotunda.z, rotationY: 0, radius: 9, height: 10, label: 'Park Rotunda Gazebo', element_tags: ['Tho'] },
    { id: 'lm_parterre', kind: 'parterre_garden', x: LAYOUT_ANCHORS.parterreGarden.x, y: 0, z: LAYOUT_ANCHORS.parterreGarden.z, rotationY: 0, width: 56, depth: 36, height: 2, label: 'Parterre Flower Garden', element_tags: ['Loi'] },
    { id: 'lm_south_gate', kind: 'south_gate', x: 0, y: 0, z: LAYOUT_ANCHORS.southGateZ, rotationY: 0, width: 24, depth: 7, height: 14, label: 'South Gate Arch', element_tags: ['Tho'] },
  ];

  // 6+ varied Clock & Bell Towers along Avenue & Plaza skyline
  const towerPositions = [
    { id: 'lm_tower_1', x: -24, z: -102, h: 31, rot: 0, label: 'West Bell Tower' },
    { id: 'lm_tower_2', x: 24, z: -115, h: 35, rot: Math.PI, label: 'East Clock Tower' },
    { id: 'lm_tower_3', x: -25, z: -168, h: 28, rot: 0, label: 'North-West Spire' },
    { id: 'lm_tower_4', x: 25, z: -175, h: 33, rot: Math.PI, label: 'North-East Spire' },
    { id: 'lm_tower_5', x: -46, z: -22, h: 26, rot: 0.4, label: 'Plaza West Watchtower' },
    { id: 'lm_tower_6', x: 46, z: -38, h: 29, rot: -0.4, label: 'Plaza East Chime Tower' },
    { id: 'lm_tower_7', x: -78, z: -175, h: 24, rot: 0, label: 'Old Town Belfry' },
  ];
  for (const t of towerPositions) {
    landmarks.push({
      id: t.id,
      kind: 'clock_tower',
      x: t.x,
      y: 0,
      z: t.z,
      rotationY: t.rot,
      radius: 4.2,
      height: t.h,
      label: t.label,
      element_tags: ['Loi'],
    });
    occupied.push({ x: t.x, z: t.z, r: 7 });
  }

  for (const lm of landmarks) {
    const r = lm.radius ?? Math.max(lm.width ?? 10, lm.depth ?? 10) * 0.55;
    occupied.push({ x: lm.x, z: lm.z, r: r + 2 });
  }

  // --- BUILDINGS ---
  const buildings: BuildingParams[] = [];
  let bIdx = 0;

  const makeBuilding = (
    district: string,
    style: BuildingStyle,
    x: number,
    z: number,
    rotationY: number,
    width: number,
    depth: number,
    floors: number,
    forcedRoof?: RoofType
  ): BuildingParams => {
    const prevRoof = buildings.length > 0 ? buildings[buildings.length - 1].roofColor : -1;
    let roofColor: number = rng.pick(PALETTE.roofTerracotta);
    if (roofColor === prevRoof) {
      roofColor = rng.pick(PALETTE.roofTerracotta);
    }
    if (style === 'capital' && rng.chance(0.22)) {
      roofColor = rng.pick(PALETTE.roofCastleViolet);
    } else if (style === 'elf') {
      roofColor = 0xd9c27e;
    } else if (style === 'orc') {
      roofColor = 0x6b472b;
    } else if (style === 'goblin') {
      roofColor = 0x708256;
    }

    const prevWall = buildings.length > 0 ? buildings[buildings.length - 1].wallColor : -1;
    let wallColor: number = rng.pick(PALETTE.plasterColors);
    if (wallColor === prevWall) {
      wallColor = rng.pick(PALETTE.plasterColors);
    }
    if (style === 'dwarf') wallColor = 0xb4aa99;
    if (style === 'elf') wallColor = 0xf5efe2;
    if (style === 'orc') wallColor = 0x7c5838;
    if (style === 'goblin') wallColor = 0x9b9272;

    const roofTypes: RoofType[] = style === 'capital' ? ['gable', 'mansard', 'hip'] : ['gable', 'hip', 'shed'];
    const roofType = forcedRoof ?? rng.pick(roofTypes);
    const y = getTerrainHeight(x, z, seed);

    return {
      id: `bldg_${++bIdx}`,
      district,
      style,
      x: Number(x.toFixed(2)),
      y: Number(y.toFixed(2)),
      z: Number(z.toFixed(2)),
      rotationY: Number(rotationY.toFixed(3)),
      width: Number(width.toFixed(2)),
      depth: Number(depth.toFixed(2)),
      floors,
      wallColor,
      roofType,
      roofColor,
      shutterColor: rng.pick(PALETTE.shutters),
      shutters: style !== 'orc' && rng.chance(0.82),
      balcony: floors >= 2 && rng.chance(0.45),
      chimney: rng.chance(0.72),
      archDoor: style === 'dwarf' || (style === 'capital' && rng.chance(0.5)),
      arcade: style === 'capital' && floors >= 3 && rng.chance(0.55),
      dormers: roofType !== 'shed' && floors >= 2 && rng.chance(0.6),
      awning: rng.chance(0.42),
      awningColor: rng.chance(0.5) ? 0xe89c31 : 0xc9483b,
      signboard: rng.chance(0.45),
      seed: rng.int(1, 999999),
      element_tags: rng.chance(0.35) ? ['Hoa'] : [],
    };
  };

  const tryPlaceBuilding = (
    district: string,
    style: BuildingStyle,
    x: number,
    z: number,
    rotY: number,
    w: number,
    d: number,
    floors: number,
    forcedRoof?: RoofType
  ): boolean => {
    const rad = Math.max(w, d) * 0.5 + 0.35;
    if (!isClearOfRoadsAndWater(x, z, rad * 0.68)) return false;
    if (overlapsAny(x, z, rad, occupied)) return false;
    occupied.push({ x, z, r: rad });
    buildings.push(makeBuilding(district, style, x, z, rotY, w, d, floors, forcedRoof));
    return true;
  };

  // 1) Grand Avenue Unified Capital Skyline (3-5 floors, snug continuous frontage)
  for (let z = -52; z >= -198; z -= 11.2) {
    // West Avenue Frontage (facing +X)
    if (Math.abs(z - LAYOUT_ANCHORS.roundaboutZ) > 15) {
      tryPlaceBuilding('grand_avenue', 'capital', -22.5, z, Math.PI * 0.5, rng.range(9.2, 11.5), rng.range(8.5, 10.5), rng.int(3, 5));
    }
    // East Avenue Frontage (facing -X)
    if (Math.abs(z - LAYOUT_ANCHORS.roundaboutZ) > 15) {
      tryPlaceBuilding('grand_avenue', 'capital', 22.5, z, -Math.PI * 0.5, rng.range(9.2, 11.5), rng.range(8.5, 10.5), rng.int(3, 5));
    }
  }

  // 2) Angel Plaza Ring Buildings (Capital 3-4 floors around perimeter r ≈ 56..62)
  for (let i = 0; i < 18; i++) {
    const angle = (i / 18) * Math.PI * 2;
    const px = Math.sin(angle) * 58;
    const pz = Math.cos(angle) * 58;
    // Leave avenue north (-Z), south bridge (+Z), and east vault (+X) open
    if (pz < -38 && Math.abs(px) < 24) continue;
    if (pz > 38 && Math.abs(px) < 18) continue;
    if (px > 38 && Math.abs(pz) < 22) continue;
    tryPlaceBuilding('angel_plaza', 'capital', px, pz, angle + Math.PI, rng.range(9, 12), rng.range(8, 10.5), rng.int(3, 4));
  }

  // 3) Craft Quarter (Dwarf-influenced thick stone buildings, round doors)
  tryPlaceBuilding('craft_quarter', 'dwarf', -82, -90, 0, 11, 9, 2);   // Apothecary
  tryPlaceBuilding('craft_quarter', 'dwarf', -48, -126, Math.PI * 0.5, 12, 9.5, 2); // Tavern/Kitchen
  tryPlaceBuilding('craft_quarter', 'dwarf', -85, -130, 0.2, 11, 8.5, 2); // Carpenter
  tryPlaceBuilding('craft_quarter', 'dwarf', -68, -148, 0, 12, 9, 2);   // Stonemason
  tryPlaceBuilding('craft_quarter', 'dwarf', -102, -108, Math.PI * 0.5, 10, 8, 2);
  tryPlaceBuilding('craft_quarter', 'dwarf', -102, -74, Math.PI * 0.5, 9.5, 8, 2);
  tryPlaceBuilding('craft_quarter', 'dwarf', -68, -72, 0, 9, 8, 2);

  // 4) Embassy Row (Elf, Orc, Goblin) at (+45..+88, -192..-152)
  tryPlaceBuilding('embassy_row', 'elf', 54, -184, -0.3, 11, 9, 2, 'hip');
  tryPlaceBuilding('embassy_row', 'orc', 76, -172, -0.8, 10, 8.5, 1, 'shed');
  tryPlaceBuilding('embassy_row', 'goblin', 56, -156, 0.4, 8, 7, 1, 'gable');

  // 5) East & West Peninsula Residential & Riverfront Capital Blocks
  const candidateGrid: Array<{ x: number; z: number; style: BuildingStyle; minF: number; maxF: number }> = [];
  for (let gx = -124; gx <= 124; gx += 12.5) {
    for (let gz = -200; gz <= 55; gz += 12.5) {
      // Skip Build & Manage plot zone on west embankment
      if (gx >= -128 && gx <= -68 && gz >= -48 && gz <= 58) continue;
      // Skip Market East River plot zone
      if (gx >= 68 && gx <= 128 && gz >= 12 && gz <= 62) continue;
      // Skip Duel Arena zone
      if (Math.hypot(gx - LAYOUT_ANCHORS.duelArena.x, gz - LAYOUT_ANCHORS.duelArena.z) < 22) continue;

      const jx = gx + rng.range(-2.0, 2.0);
      const jz = gz + rng.range(-2.0, 2.0);
      const isRiverfront = Math.abs(jx) > 95 || jz > 35;
      const style: BuildingStyle = isRiverfront ? (rng.chance(0.55) ? 'capital' : 'rustic') : 'capital';
      const minF = style === 'capital' ? 3 : 2;
      const maxF = style === 'capital' ? 4 : 3;
      candidateGrid.push({ x: jx, z: jz, style, minF, maxF });
    }
  }

  for (const c of candidateGrid) {
    const rot = c.x < 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
    const rotJitter = rot + rng.pick([0, Math.PI * 0.5, -Math.PI * 0.5]) * (rng.chance(0.35) ? 1 : 0);
    tryPlaceBuilding(
      c.x < 0 ? 'west_residential' : 'east_residential',
      c.style,
      c.x,
      c.z,
      rotJitter,
      rng.range(7.2, 10.2),
      rng.range(6.8, 9.5),
      rng.int(c.minF, c.maxF)
    );
  }

  // 6) West Farmland Rustic Farmhouses
  tryPlaceBuilding('west_farmland', 'rustic', -182, -72, 0.4, 8.5, 7, 2);
  tryPlaceBuilding('west_farmland', 'rustic', -216, -24, 1.1, 7.8, 6.8, 2);
  tryPlaceBuilding('west_farmland', 'rustic', -186, 12, -0.6, 8.0, 6.5, 2);

  // 7) South Park Edge Townhouses (framing the bridge approach on bottom-left as in reference_capital.jpg)
  tryPlaceBuilding('south_park_edge', 'capital', -66, 114, 0.25, 11, 8.5, 3);
  tryPlaceBuilding('south_park_edge', 'capital', -84, 118, 0.2, 10, 8, 3);
  tryPlaceBuilding('south_park_edge', 'capital', -102, 122, 0.15, 10, 8, 3);
  tryPlaceBuilding('south_park_edge', 'capital', -138, 134, 1.5, 11, 8.5, 3);

  // --- PLOTS (12 empty housing plots + 3 construction sites + 12 empty player shop plots) ---
  const plots: PlotSpec[] = [];
  let pNum = 1;
  // 12 Housing Plots along West Embankment (-116..-76, z=-38..+48)
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 3; col++) {
      const px = -114 + col * 17;
      const pz = -36 + row * 22;
      plots.push({
        id: `housing_plot_${pNum}`,
        plotNumber: pNum,
        kind: 'housing_plot',
        x: px,
        y: 0,
        z: pz,
        rotationY: Math.PI * 0.5,
        width: 11,
        depth: 12,
        label: `Housing Plot #${pNum}`,
        element_tags: ['Tho'],
      });
      pNum++;
    }
  }

  // 3 Active Construction Sites with scaffolding along West Embankment edge
  const siteCoords = [
    { x: -124, z: -12, label: 'Construction Site A' },
    { x: -124, z: 14, label: 'Construction Site B' },
    { x: -120, z: 42, label: 'Construction Site C' },
  ];
  siteCoords.forEach((s, idx) => {
    plots.push({
      id: `construction_site_${idx + 1}`,
      plotNumber: idx + 1,
      kind: 'construction_site',
      x: s.x,
      y: 0,
      z: s.z,
      rotationY: Math.PI * 0.5,
      width: 10,
      depth: 11,
      label: s.label,
      element_tags: ['Hoa', 'Tho'],
    });
  });

  // 12 Numbered Empty Player-Shop Stall Plots along East Riverside Embankment
  for (let i = 0; i < 12; i++) {
    const col = i % 3;
    const row = Math.floor(i / 3);
    plots.push({
      id: `shop_plot_${i + 1}`,
      plotNumber: i + 1,
      kind: 'shop_stall_plot',
      x: 76 + col * 13,
      y: 0,
      z: 20 + row * 12,
      rotationY: -Math.PI * 0.5,
      width: 5.2,
      depth: 4.5,
      label: `Player Shop Plot #${i + 1}`,
      element_tags: [],
    });
  }

  // --- PROPS & ELEMENTAL AFFORDANCES ---
  const props: PropSpec[] = [];
  let propIdx = 0;
  const addProp = (
    kind: PropSpec['kind'],
    x: number,
    z: number,
    rotY: number,
    element_tags: PropSpec['element_tags'],
    extra?: Partial<PropSpec>
  ) => {
    const y = getWalkableSurfaceHeight(x, z, seed);
    props.push({
      id: `prop_${++propIdx}`,
      kind,
      x: Number(x.toFixed(2)),
      y: Number(y.toFixed(2)),
      z: Number(z.toFixed(2)),
      rotationY: Number(rotY.toFixed(3)),
      element_tags,
      ...extra,
    });
  };

  // 16 Market Stalls around Angel Plaza south ring (r = 36..41m, avoiding bridge road |x|<12)
  let stallCount = 0;
  for (let i = 0; i < 18; i++) {
    const angle = -Math.PI * 0.44 + (i / 17) * Math.PI * 0.88; // south semicircle around +Z
    const sx = Math.sin(angle) * 38;
    const sz = Math.cos(angle) * 38;
    if (Math.abs(sx) < 12 && sz > 20) continue; // keep South Bridge avenue open
    stallCount++;
    addProp('market_stall', sx, sz, angle + Math.PI, ['Hoa'], {
      colorVariant: stallCount % 2,
      label: `Market Stall ${stallCount}`,
    });
    if (stallCount % 2 === 0) {
      addProp('barrel', sx + Math.cos(angle) * 2.4, sz - Math.sin(angle) * 2.4, rng.range(0, 6), ['Hoa']);
    } else {
      addProp('crate', sx + Math.cos(angle) * 2.4, sz - Math.sin(angle) * 2.4, rng.range(0, 6), ['Hoa']);
    }
  }

  // Trade Post cargo carts near (+86, +42)
  addProp('horse_cart_parked', 98, 16, 0.3, ['Hoa']);
  addProp('horse_cart_parked', 105, 22, -0.4, ['Hoa']);
  addProp('crate', 112, 12, 0.2, ['Hoa']);
  addProp('barrel', 114, 15, 0.5, ['Thuy']);

  // East Harbor Props (crane, bollards, crates, barrels, boats, "To other regions" signpost)
  addProp('crane', 119, -8, -Math.PI * 0.5, ['Loi', 'Hoa'], { label: 'Harbor Cargo Crane' });
  addProp('signpost', 118, 6, -Math.PI * 0.5, ['Hoa'], { label: 'To other regions (Ferry Dock)' });
  addProp('boat', 132, -10, 0.05, ['Thuy', 'Phong']);
  addProp('boat', 133, 6, -0.08, ['Thuy', 'Phong']);
  addProp('boat', 132, 22, 0.12, ['Thuy', 'Phong']);
  for (let bz = -14; bz <= 26; bz += 8) {
    addProp('barrel', 123, bz + 2, rng.range(0, 6), ['Hoa']);
    addProp('crate', 126, bz - 2, rng.range(0, 6), ['Hoa']);
  }

  // Quest & Service Boards
  addProp('job_board', -24, -42, 0.4, ['Hoa'], { label: "Adventurer's Job Board" });
  addProp('bounty_board', -14, 58, 0.3, ['Hoa'], { label: 'Wanted / Bounty Board' });

  // Craft Quarter Props (forge brazier, anvil, herb beds, ore cart, stone pile, rain barrels, water trough)
  addProp('brazier', -38, -85, 0, ['Hoa'], { label: 'Smithy Forge Brazier' });
  addProp('anvil', -40, -88, 0.4, ['Loi'], { label: 'Master Anvil' });
  addProp('water_trough', -42, -82, 0, ['Thuy'], { label: 'Quench Trough' });
  addProp('herb_bed', -82, -81, 0, ['Phong'], { label: 'Apothecary Herb Bed' });
  addProp('herb_bed', -78, -81, 0, ['Phong'], { label: 'Apothecary Herb Bed' });
  addProp('ore_cart', -64, -142, 0.5, ['Tho'], { label: 'Stonemason Ore Cart' });
  addProp('stone_pile', -72, -143, 0.2, ['Tho'], { label: 'Quarry Stone Pile' });
  addProp('rain_barrel', -50, -121, 0, ['Thuy']);
  addProp('rain_barrel', -88, -125, 0, ['Thuy']);

  // Grand Avenue & Plaza Lamp Posts + Benches + Planters
  for (let z = -52; z >= -202; z -= 22) {
    addProp('lamp_post', -12.5, z, 0, ['Hoa']);
    addProp('lamp_post', 12.5, z, Math.PI, ['Hoa']);
    if (z % 44 === -52) {
      addProp('bench', -10.5, z + 6, Math.PI * 0.5, ['Hoa']);
      addProp('bench', 10.5, z + 6, -Math.PI * 0.5, ['Hoa']);
    }
  }
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    addProp('lamp_post', Math.sin(a) * 42, Math.cos(a) * 42, a, ['Hoa']);
  }

  // West Farmland Haystacks & Water Troughs
  addProp('haystack', -188, -56, 0.2, ['Hoa']);
  addProp('haystack', -208, -48, 1.1, ['Hoa']);
  addProp('haystack', -202, -12, 0.7, ['Hoa']);
  addProp('water_trough', -188, -32, 0.3, ['Thuy']);

  // South Park Pergolas & Benches
  addProp('pergola', -20, 174, 0, ['Hoa', 'Phong']);
  addProp('pergola', 20, 148, Math.PI * 0.5, ['Hoa', 'Phong']);
  addProp('pergola', -38, 152, 0.35, ['Hoa', 'Phong']);
  addProp('bench', -12, 182, 0.4, ['Hoa']);
  addProp('bench', 52, 160, Math.PI * 0.5, ['Hoa']);

  // South Gate Warning Signpost & Torches
  addProp('signpost', 6.5, LAYOUT_ANCHORS.southGateZ + 3, Math.PI, ['Hoa'], {
    label: 'End of safe zone, free PvP ahead',
  });
  addProp('torch', -4.8, LAYOUT_ANCHORS.southGateZ - 2, 0, ['Hoa']);
  addProp('torch', 4.8, LAYOUT_ANCHORS.southGateZ - 2, 0, ['Hoa']);

  // Wilderness Rock Outcrops
  for (let i = 0; i < 18; i++) {
    const rx = rng.range(-120, 120);
    const rz = rng.range(260, 380);
    if (Math.abs(rx) < 12) continue;
    addProp('rock_outcrop', rx, rz, rng.range(0, 6.28), ['Tho'], { scale: rng.range(0.8, 1.8) });
  }

  // --- BUNTING FLAGS (overhead street garlands) ---
  const buntings: BuntingSpec[] = [];
  let buntIdx = 0;
  for (let z = -58; z >= -190; z -= 26) {
    buntings.push({
      id: `bunting_${++buntIdx}`,
      x1: -14, y1: 6.8, z1: z,
      x2: 14, y2: 6.8, z2: z,
      element_tags: ['Phong', 'Hoa'],
    });
  }
  // Craft quarter & market buntings
  buntings.push(
    { id: `bunting_${++buntIdx}`, x1: -52, y1: 5.5, z1: -85, x2: -76, y2: 5.5, z2: -92, element_tags: ['Phong'] },
    { id: `bunting_${++buntIdx}`, x1: -50, y1: 5.5, z1: -122, x2: -78, y2: 5.5, z2: -128, element_tags: ['Phong'] },
    { id: `bunting_${++buntIdx}`, x1: 24, y1: 5.2, z1: 30, x2: 44, y2: 5.2, z2: 36, element_tags: ['Phong'] },
    { id: `bunting_${++buntIdx}`, x1: 112, y1: 4.8, z1: -8, x2: 122, y2: 4.8, z2: 14, element_tags: ['Phong'] }
  );

  // --- TREES (Avenue rows, Castle forecourt, Plaza hero tree, South Park, Wilderness) ---
  const trees: TreeSpec[] = [];
  let tIdx = 0;
  const addTree = (x: number, z: number, variant: 0 | 1 | 2 | 3, scale: number, isHero = false) => {
    const y = getTerrainHeight(x, z, seed);
    trees.push({
      id: `tree_${++tIdx}`,
      x: Number(x.toFixed(2)),
      y: Number(y.toFixed(2)),
      z: Number(z.toFixed(2)),
      variant,
      scale: Number(scale.toFixed(2)),
      isHero,
    });
  };

  // Large foreground tree framing Angel Plaza edge (matches reference_town.jpg / prompt)
  addTree(36, 30, 0, 1.55, true);

  // Grand Avenue promenade rows
  for (let z = -56; z >= -196; z -= 18) {
    addTree(-11.5, z, (tIdx % 3) as 0 | 1 | 2, rng.range(0.85, 1.05));
    addTree(11.5, z, ((tIdx + 1) % 3) as 0 | 1 | 2, rng.range(0.85, 1.05));
  }

  // Castle Forecourt ring of trees
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    if (Math.abs(Math.sin(a)) < 0.25 && Math.cos(a) > 0) continue; // gate entrance
    const tx = Math.sin(a) * 44;
    const tz = LAYOUT_ANCHORS.castleCenter.z + Math.cos(a) * 44;
    if (tz < LAYOUT_ANCHORS.castleCenter.z - 12) continue;
    addTree(tx, tz, (i % 4) as 0 | 1 | 2 | 3, rng.range(0.85, 1.1));
  }

  // South Bank Park dense clusters (avoiding road, fountain lake, parterre, rotunda)
  for (let i = 0; i < 95; i++) {
    const tx = rng.range(-155, 155);
    const tz = rng.range(108, 232);
    if (Math.abs(tx) < 13) continue;
    if (Math.hypot(tx - LAYOUT_ANCHORS.rotunda.x, tz - LAYOUT_ANCHORS.rotunda.z) < 16) continue;
    const fl = LAYOUT_ANCHORS.fountainLake;
    if (Math.abs(tx - fl.x) < fl.width * 0.5 + 9 && Math.abs(tz - fl.z) < fl.depth * 0.5 + 9) continue;
    const pg = LAYOUT_ANCHORS.parterreGarden;
    if (Math.abs(tx - pg.x) < pg.width * 0.5 + 6 && Math.abs(tz - pg.z) < pg.depth * 0.5 + 6) continue;
    if (tz < 128 && tx < -55) continue; // keep parterre edge townhouses clear
    addTree(tx, tz, rng.int(0, 3) as 0 | 1 | 2 | 3, rng.range(0.9, 1.45));
  }

  // Wilderness forest patches
  for (let i = 0; i < 110; i++) {
    const tx = rng.range(-165, 165);
    const tz = rng.range(254, 385);
    if (Math.abs(tx + Math.sin(tz * 0.03) * 14) < 8) continue; // keep trail open
    addTree(tx, tz, rng.int(0, 3) as 0 | 1 | 2 | 3, rng.range(0.95, 1.65));
  }

  // West Farmland windbreak trees
  for (let i = 0; i < 18; i++) {
    const tx = rng.range(-240, -172);
    const tz = rng.range(-110, 45);
    if (Math.hypot(tx - LAYOUT_ANCHORS.windmill.x, tz - LAYOUT_ANCHORS.windmill.z) < 16) continue;
    addTree(tx, tz, rng.int(0, 2) as 0 | 1 | 2, rng.range(0.9, 1.3));
  }

  // --- NPC WAYPOINT GRAPH ---
  const rawNodes: Array<{ id: string; x: number; z: number; neighbors: string[]; waitHere?: boolean }> = [
    { id: 'wp_plaza_n', x: 0, z: -26, neighbors: ['wp_plaza_e', 'wp_plaza_w', 'wp_ave_1'] },
    { id: 'wp_plaza_e', x: 24, z: 0, neighbors: ['wp_plaza_n', 'wp_plaza_s', 'wp_vault', 'wp_harbor_approach'] },
    { id: 'wp_plaza_s', x: 0, z: 26, neighbors: ['wp_plaza_e', 'wp_plaza_w', 'wp_market_w', 'wp_market_e', 'wp_bridge_n'] },
    { id: 'wp_plaza_w', x: -24, z: 0, neighbors: ['wp_plaza_n', 'wp_plaza_s', 'wp_west_bridge_e'] },
    { id: 'wp_vault', x: 46, z: 0, neighbors: ['wp_plaza_e'], waitHere: true },
    { id: 'wp_guild', x: -22, z: -44, neighbors: ['wp_plaza_n', 'wp_ave_1'], waitHere: true },
    { id: 'wp_ave_1', x: -5, z: -65, neighbors: ['wp_plaza_n', 'wp_guild', 'wp_ave_2', 'wp_craft_1'] },
    { id: 'wp_ave_2', x: 5, z: -110, neighbors: ['wp_ave_1', 'wp_ave_3', 'wp_arena_gate'] },
    { id: 'wp_ave_3', x: 0, z: -158, neighbors: ['wp_ave_2', 'wp_ave_4', 'wp_embassy'] },
    { id: 'wp_ave_4', x: 0, z: -195, neighbors: ['wp_ave_3', 'wp_castle_court'] },
    { id: 'wp_castle_court', x: 0, z: -232, neighbors: ['wp_ave_4'], waitHere: true },
    { id: 'wp_craft_1', x: -42, z: -80, neighbors: ['wp_ave_1', 'wp_craft_2'], waitHere: true },
    { id: 'wp_craft_2', x: -68, z: -115, neighbors: ['wp_craft_1', 'wp_ave_2'], waitHere: true },
    { id: 'wp_arena_gate', x: 92, z: -90, neighbors: ['wp_ave_2'], waitHere: true },
    { id: 'wp_embassy', x: 44, z: -170, neighbors: ['wp_ave_3'], waitHere: true },
    { id: 'wp_market_w', x: -26, z: 32, neighbors: ['wp_plaza_s', 'wp_guard'], waitHere: true },
    { id: 'wp_market_e', x: 28, z: 32, neighbors: ['wp_plaza_s', 'wp_harbor_approach'], waitHere: true },
    { id: 'wp_guard', x: -14, z: 54, neighbors: ['wp_market_w', 'wp_bridge_n'], waitHere: true },
    { id: 'wp_harbor_approach', x: 112, z: 6, neighbors: ['wp_plaza_e', 'wp_market_e'], waitHere: true },
    { id: 'wp_west_bridge_e', x: -120, z: -25, neighbors: ['wp_plaza_w', 'wp_farmland'] },
    { id: 'wp_farmland', x: -185, z: -34, neighbors: ['wp_west_bridge_e'], waitHere: true },
    { id: 'wp_bridge_n', x: 0, z: 62, neighbors: ['wp_plaza_s', 'wp_guard', 'wp_bridge_s'] },
    { id: 'wp_bridge_s', x: 0, z: 108, neighbors: ['wp_bridge_n', 'wp_park_center', 'wp_lake_w'] },
    { id: 'wp_park_center', x: 0, z: 165, neighbors: ['wp_bridge_s', 'wp_rotunda', 'wp_south_gate'] },
    { id: 'wp_rotunda', x: -20, z: 182, neighbors: ['wp_park_center'], waitHere: true },
    { id: 'wp_lake_w', x: 42, z: 160, neighbors: ['wp_bridge_s', 'wp_park_center'], waitHere: true },
    { id: 'wp_south_gate', x: 0, z: 230, neighbors: ['wp_park_center'], waitHere: true },
  ];

  const waypoints: WaypointNode[] = rawNodes.map((n) => ({
    ...n,
    y: Number(getWalkableSurfaceHeight(n.x, n.z, seed).toFixed(2)),
  }));

  return {
    seed,
    maxPlayersPerZone: MAX_PLAYERS_PER_ZONE,
    districts,
    buildings,
    landmarks,
    props,
    plots,
    buntings,
    trees,
    waypoints,
  };
}

export function buildSpawnsData(seed: number): SpawnsData {
  return {
    spawns: [
      { id: 'spawn_city_default', label: 'Angel Plaza South Arrival', x: 0, y: getWalkableSurfaceHeight(0, 18, seed), z: 18, rotationY: Math.PI },
      { id: 'spawn_respawn_shrine', label: 'Respawn Shrine (Mana Crystal)', x: 0, y: getWalkableSurfaceHeight(0, 7, seed), z: 7, rotationY: Math.PI },
      { id: 'spawn_harbor_arrival', label: 'East Harbor Ferry Arrival', x: 122, y: getWalkableSurfaceHeight(122, 6, seed), z: 6, rotationY: -Math.PI * 0.5 },
      { id: 'spawn_south_gate', label: 'South Gate Entrance', x: 0, y: getWalkableSurfaceHeight(0, 232, seed), z: 232, rotationY: Math.PI },
    ],
    bookmarks: [
      { index: 1, name: 'Capital Hero Shot', position: { x: 0, y: 92, z: 222 }, target: { x: 0, y: 16, z: -155 }, fov: 46 },
      { index: 2, name: 'Ground Hero (Bridge & Market)', position: { x: -12, y: 5.5, z: 68 }, target: { x: 10, y: 12, z: -105 }, fov: 50 },
      { index: 3, name: 'Avenue Walk', position: { x: 0, y: 4.5, z: -32 }, target: { x: 0, y: 18, z: -245 }, fov: 52 },
      { index: 4, name: 'Castle Forecourt', position: { x: 24, y: 20, z: -220 }, target: { x: 0, y: 34, z: -282 }, fov: 52 },
      { index: 5, name: 'Craft Quarter Street', position: { x: -34, y: 4.2, z: -74 }, target: { x: -72, y: 5, z: -120 }, fov: 52 },
      { index: 6, name: 'East Harbor', position: { x: 102, y: 8.5, z: 32 }, target: { x: 132, y: 3, z: -6 }, fov: 50 },
      { index: 7, name: 'Park Fountain Lake', position: { x: 35, y: 14, z: 205 }, target: { x: 96, y: 10, z: 158 }, fov: 50 },
      { index: 8, name: 'Riverfront Promenade', position: { x: -136, y: 12, z: 42 }, target: { x: -165, y: 5, z: -32 }, fov: 50 },
      { index: 9, name: 'Top-Down Full Map', position: { x: 0, y: 480, z: 10 }, target: { x: 0, y: 0, z: -40 }, fov: 55 },
    ],
  };
}
