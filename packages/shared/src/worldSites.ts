/**
 * Points of interest (POI) of the world: one or two signature landmarks per region so every region has a
 * recognisable identity (GDD Part 2 sections 4, 6, 7). Pure data; the client builds the meshes by `kind`.
 *
 * `flatRadius` flattens the terrain around the site so buildings sit on a pad.
 * `rotationY` turns the front (+z) of the structure towards its road (see structurePlans.ts).
 * `colliderRadius` / `colliderHeight` add a cylinder collider for a site without a structure plan.
 */
import type { RegionId } from './regions.ts';
import type { BuildingStyle } from './types.ts';
import { HEIGHT_SCALE, WORLD_SCALE, fromDesign, scaleHeight, toDesign } from './worldGrid.ts';

export type SiteKind =
  | 'hub_city'
  | 'world_tree'
  | 'cave_entrance'
  | 'dwarf_gate'
  | 'thunder_pillars'
  | 'fang_city'
  | 'lizard_temple'
  | 'harpy_nests'
  | 'ashkar_citadel'
  | 'orc_camp'
  | 'ogre_den'
  | 'troll_bridge'
  | 'east_port'
  | 'ice_spires'
  | 'lake_shrine'
  | 'desert_pyramid'
  | 'treehouse_village'
  | 'broken_sword'
  | 'oni_shrine'
  | 'coral_towers'
  | 'sea_palace'
  | 'siren_rocks'
  | 'palace'
  | 'town';

export type SiteIcon = 'city' | 'landmark' | 'dungeon' | 'port' | 'camp';

export interface WorldSite {
  id: string;
  region: RegionId;
  kind: SiteKind;
  label: string;
  icon: SiteIcon;
  /** World position (m). */
  x: number;
  z: number;
  /** Position in design space (1000 m cells) — used by the terrain generator. */
  dx: number;
  dz: number;
  rotationY?: number;
  /** Terrain is flattened within this radius (m) around the site. */
  flatRadius?: number;
  /** Extra height (m) added to the flattened pad relative to the natural terrain at the site. */
  flatOffset?: number;
  colliderRadius?: number;
  colliderHeight?: number;
  /** Only for `kind: 'town'`: a settlement whose houses are generated (see worldTowns.ts). */
  town?: TownInfo;
}

export type TownSize = 'capital' | 'town' | 'village';

export interface TownInfo {
  /** Nation id (regions.ts NATIONS), '' = independent. */
  nation: string;
  size: TownSize;
  style: BuildingStyle;
}

type RawSite = Omit<WorldSite, 'dx' | 'dz'>;

/** Sites in DESIGN space (x, z in 1000 m-cell coordinates); converted to world coordinates below. */
const RAW_SITES: readonly RawSite[] = [
  { id: 'site_hub', region: '1', kind: 'hub_city', label: 'Hub City', icon: 'city', x: 0, z: 0 },

  { id: 'site_world_tree', region: '2', kind: 'world_tree', label: 'Thế Giới Thụ', icon: 'landmark', x: -1000, z: -55, rotationY: -2.72, colliderRadius: 15, colliderHeight: 140 },
  { id: 'site_dark_elf_entrance', region: '3', kind: 'cave_entrance', label: 'Lối xuống Vực Hoàng Hôn', icon: 'dungeon', x: -720, z: 260, rotationY: 0.5, flatRadius: 34 },

  { id: 'site_dwarf_gate', region: '4', kind: 'dwarf_gate', label: 'Cổng Thiết Sơn', icon: 'city', x: 1000, z: -720, rotationY: Math.PI, flatRadius: 70, colliderRadius: 0 },
  { id: 'site_thunder_pillars', region: '5', kind: 'thunder_pillars', label: 'Trụ Sấm Thiên Trụ', icon: 'landmark', x: 0, z: -1055 },

  { id: 'site_coral_towers', region: '6', kind: 'coral_towers', label: 'Thành San Hô Lam Ngọc', icon: 'city', x: -1950, z: -55 },
  { id: 'site_siren_rocks', region: '6b', kind: 'siren_rocks', label: 'Đá Ngầm Ca', icon: 'landmark', x: -1640, z: 2020 },

  { id: 'site_fang_city', region: '7', kind: 'fang_city', label: 'Thủ phủ Nanh Vàng', icon: 'city', x: -1000, z: 1945, rotationY: 0.13, flatRadius: 190, colliderRadius: 16, colliderHeight: 40 },
  { id: 'site_goblin_entrance', region: '16', kind: 'cave_entrance', label: 'Lối xuống Mê Cung Đồng Hoang', icon: 'dungeon', x: -640, z: 1690, rotationY: -0.6, flatRadius: 34 },

  { id: 'site_lizard_temple', region: '8', kind: 'lizard_temple', label: 'Đền Vảy Xanh', icon: 'landmark', x: 0, z: 1945, rotationY: -2.405, flatRadius: 55, flatOffset: 2.4, colliderRadius: 21, colliderHeight: 26 },

  { id: 'site_harpy_nests', region: '9', kind: 'harpy_nests', label: 'Tổ Người Chim', icon: 'landmark', x: -1000, z: -1055 },

  { id: 'site_ashkar', region: '10', kind: 'ashkar_citadel', label: 'Thành Ashkar', icon: 'city', x: 1700, z: 1945, flatRadius: 130, colliderRadius: 26, colliderHeight: 60 },

  { id: 'site_orc_camp', region: '11', kind: 'orc_camp', label: 'Doanh trại Huyết Nguyệt', icon: 'camp', x: 1000, z: -55, flatRadius: 100 },
  { id: 'site_ogre_den', region: '12', kind: 'ogre_den', label: 'Hang Ogre', icon: 'dungeon', x: 2000, z: -1055, rotationY: -1.986, flatRadius: 60, colliderRadius: 0 },

  { id: 'site_troll_bridge', region: '13', kind: 'troll_bridge', label: 'Cầu Troll', icon: 'landmark', x: 800, z: 0, rotationY: 0 },

  { id: 'site_oni_shrine', region: '14', kind: 'oni_shrine', label: 'Đền Hồng Nguyệt', icon: 'landmark', x: 2965, z: -215, rotationY: 0.9, flatRadius: 42 },

  { id: 'site_east_port', region: '15', kind: 'east_port', label: 'Cảng Bờ Đông', icon: 'port', x: 2305, z: -55, rotationY: -Math.PI / 2, flatRadius: 130, flatOffset: 0.8 },

  { id: 'site_ice_spires', region: '17', kind: 'ice_spires', label: 'Trại Băng Hà', icon: 'camp', x: 500, z: -2055, flatRadius: 60 },

  { id: 'site_lake_shrine', region: '18', kind: 'lake_shrine', label: 'Tháp Hồ Gương Bạc', icon: 'landmark', x: -1000, z: 945, rotationY: 2.068, colliderRadius: 8, colliderHeight: 34 },

  { id: 'site_desert_pyramid', region: '19', kind: 'desert_pyramid', label: 'Kim Tự Tháp Cát Đỏ', icon: 'landmark', x: 150, z: 1020, rotationY: -2.365, flatRadius: 110, colliderRadius: 26, colliderHeight: 34 },

  { id: 'site_treehouse', region: '20', kind: 'treehouse_village', label: 'Làng Cây Lục Bảo', icon: 'camp', x: 1000, z: 945, colliderRadius: 6, colliderHeight: 60 },

  { id: 'site_broken_sword', region: '21', kind: 'broken_sword', label: 'Thanh Kiếm Gãy', icon: 'landmark', x: 2000, z: 945, flatRadius: 55, colliderRadius: 5, colliderHeight: 70 },

  // ---- Towns and capitals of the nations (houses generated in worldTowns.ts; flatRadius = town radius) ----
  { id: 'town_valdor', region: '1', kind: 'town', label: 'Valdor (thủ đô Valdoria)', icon: 'city', x: 0, z: -380, flatRadius: 120, town: { nation: 'valdoria', size: 'capital', style: 'capital' } },
  { id: 'town_lumen', region: '1', kind: 'town', label: 'Thánh thành Lumen', icon: 'city', x: -360, z: -40, flatRadius: 105, town: { nation: 'lumen', size: 'capital', style: 'capital' } },
  { id: 'town_mercato', region: '1', kind: 'town', label: 'Mercato (thủ đô Mercato)', icon: 'city', x: 60, z: 330, flatRadius: 105, town: { nation: 'mercato', size: 'capital', style: 'capital' } },
  { id: 'town_lua_vang', region: '1', kind: 'town', label: 'Làng Lúa Vàng', icon: 'camp', x: 330, z: 190, flatRadius: 55, town: { nation: 'valdoria', size: 'village', style: 'rustic' } },
  { id: 'town_elarion', region: '2', kind: 'town', label: 'Elarion (thủ đô Sylvaris)', icon: 'city', x: -1190, z: -240, flatRadius: 95, town: { nation: 'sylvaris', size: 'capital', style: 'elf' } },
  { id: 'town_guong_bac', region: '18', kind: 'town', label: 'Thị trấn Gương Bạc', icon: 'city', x: -840, z: 790, flatRadius: 80, town: { nation: 'valdoria', size: 'town', style: 'capital' } },
  { id: 'town_oc_dao', region: '19', kind: 'town', label: 'Ốc đảo Nanh Vàng', icon: 'city', x: -230, z: 860, flatRadius: 70, town: { nation: 'nanh_vang', size: 'town', style: 'rustic' } },
  { id: 'town_kiem_gay', region: '21', kind: 'town', label: 'Pháo đài Kiếm Gãy', icon: 'city', x: 2190, z: 790, flatRadius: 85, town: { nation: 'kiem_gay', size: 'town', style: 'capital' } },
  { id: 'town_thao_nguyen', region: '11', kind: 'town', label: 'Làng Thảo Nguyên Đỏ', icon: 'camp', x: 1170, z: 190, flatRadius: 55, town: { nation: 'huyet_nguyet', size: 'village', style: 'orc' } },
  { id: 'town_mo_ogre', region: '12', kind: 'town', label: 'Làng mỏ Đá Vụn', icon: 'camp', x: 1830, z: -880, flatRadius: 55, town: { nation: 'huyet_nguyet', size: 'village', style: 'orc' } },
  { id: 'town_khazdur', region: '4', kind: 'town', label: 'Khazdur Ngoại thành', icon: 'city', x: 1150, z: -900, flatRadius: 80, town: { nation: 'thiet_son', size: 'town', style: 'dwarf' } },
  { id: 'town_dam_lay', region: '8', kind: 'town', label: 'Làng Đầm Lầy', icon: 'camp', x: -170, z: 1780, flatRadius: 50, town: { nation: '', size: 'village', style: 'rustic' } },
  // second wave: every surface region gets at least one settlement
  { id: 'town_nga_tu', region: '1', kind: 'town', label: 'Thị trấn Ngã Tư', icon: 'city', x: -260, z: 260, flatRadius: 80, town: { nation: 'lumen', size: 'town', style: 'capital' } },
  { id: 'town_coi_xay', region: '1', kind: 'town', label: 'Làng Cối Xay', icon: 'camp', x: 260, z: -260, flatRadius: 55, town: { nation: 'valdoria', size: 'village', style: 'rustic' } },
  { id: 'town_tinh_linh', region: '2', kind: 'town', label: 'Làng Tán Lá', icon: 'camp', x: -820, z: -330, flatRadius: 55, town: { nation: 'sylvaris', size: 'village', style: 'elf' } },
  { id: 'town_hoi_the', region: '5', kind: 'town', label: 'Đá Hội Thề', icon: 'camp', x: 170, z: -1180, flatRadius: 60, town: { nation: 'thien_tru', size: 'village', style: 'dwarf' } },
  { id: 'town_tho_san', region: '7', kind: 'town', label: 'Làng Thợ Săn', icon: 'camp', x: -1230, z: 1720, flatRadius: 55, town: { nation: 'nanh_vang', size: 'village', style: 'rustic' } },
  { id: 'town_vach_gio', region: '9', kind: 'town', label: 'Làng Vách Gió', icon: 'camp', x: -1170, z: -930, flatRadius: 55, town: { nation: '', size: 'village', style: 'rustic' } },
  { id: 'town_tro_den', region: '10', kind: 'town', label: 'Thị trấn Tro Đen', icon: 'city', x: 1900, z: 1760, flatRadius: 75, town: { nation: 'ashkar', size: 'town', style: 'orc' } },
  { id: 'town_suong_mu', region: '13', kind: 'town', label: 'Làng Sương Mù', icon: 'camp', x: 1120, z: 1700, flatRadius: 50, town: { nation: '', size: 'village', style: 'goblin' } },
  { id: 'town_bo_dong', region: '15', kind: 'town', label: 'Thị trấn Bờ Đông', icon: 'city', x: 2180, z: 170, flatRadius: 80, town: { nation: 'mercato', size: 'town', style: 'capital' } },
  { id: 'town_bang_ha', region: '17', kind: 'town', label: 'Làng Băng Hà', icon: 'camp', x: 330, z: -2010, flatRadius: 55, town: { nation: 'bang_ha', size: 'village', style: 'dwarf' } },
  { id: 'town_luc_bao', region: '20', kind: 'town', label: 'Làng Lục Bảo', icon: 'camp', x: 830, z: 800, flatRadius: 55, town: { nation: 'luc_bao', size: 'village', style: 'elf' } },
  { id: 'town_ho_bac', region: '18', kind: 'town', label: 'Làng Hồ Bạc', icon: 'camp', x: -1250, z: 1110, flatRadius: 55, town: { nation: 'valdoria', size: 'village', style: 'rustic' } },
  { id: 'town_cat_do', region: '19', kind: 'town', label: 'Trạm Cát Đỏ', icon: 'camp', x: 260, z: 790, flatRadius: 55, town: { nation: 'nanh_vang', size: 'village', style: 'rustic' } },
  { id: 'town_mo_bien', region: '21', kind: 'town', label: 'Làng Mỏ Biên Giới', icon: 'camp', x: 1830, z: 1060, flatRadius: 55, town: { nation: 'kiem_gay', size: 'village', style: 'orc' } },
  { id: 'town_chien_ma', region: '11', kind: 'town', label: 'Trại Chiến Mã', icon: 'camp', x: 880, z: -260, flatRadius: 55, town: { nation: 'huyet_nguyet', size: 'village', style: 'orc' } },
  { id: 'town_oni', region: '14', kind: 'town', label: 'Làng Võ Sĩ Oni', icon: 'camp', x: 3025, z: -240, flatRadius: 50, town: { nation: '', size: 'village', style: 'capital' } },
  // last in the list: the place in it seeds the details of every structure. World (-16100, -180), see undersea.ts
  { id: 'site_sea_palace', region: '6', kind: 'sea_palace', label: 'Cung điện Lam Ngọc', icon: 'city', ...toDesign(-16100, -180), rotationY: Math.PI / 2, flatRadius: 90 },
];

/** Sites in world coordinates. Hub City stays at the origin; flat radii, colliders and building sizes stay real-size. */
export const WORLD_SITES: readonly WorldSite[] = RAW_SITES.map((r) => {
  const w = r.id === 'site_hub' ? { x: 0, z: 0 } : fromDesign(r.x, r.z);
  return { ...r, x: w.x, z: w.z, dx: r.x, dz: r.z };
});

/**
 * Palace inside a generated town: a structure plan of its own (structurePlans.ts), for which worldTowns.ts keeps the
 * ground free. Not part of WORLD_SITES: it has no icon of its own on the map and no say in the baked terrain.
 */
export interface PalaceSite extends WorldSite {
  townId: string;
  /** Curtain wall, corner by corner, in site-local metres (+z is the front). The gate is in the first side. */
  outline: ReadonlyArray<readonly [number, number]>;
}

/** `ry` turns the front (+z) of the palace, as in Three.js. */
const palaceIn = (townId: string, ox: number, oz: number, ry: number, label: string, outline: PalaceSite['outline']): PalaceSite => {
  const t = WORLD_SITES.find((s) => s.id === townId)!;
  return { id: townId.replace('town_', 'palace_'), region: t.region, kind: 'palace', label, icon: 'city', x: t.x + ox, z: t.z + oz, dx: t.dx, dz: t.dz, rotationY: ry, townId, outline };
};

export const PALACES: readonly PalaceSite[] = [
  // narrow in front, where the road to Khazdur leaves the plaza
  palaceIn('town_valdor', 0, -62, 0, 'Hoàng cung Valdoria', [[-6.4, 28], [6.4, 28], [27, 5], [34, -32], [0, -32], [-34, -32], [-27, 5]]),
  // west of the plaza, facing the gate where the road from Hub City comes in
  palaceIn('town_lumen', -54, 0, Math.PI / 2, 'Đại thánh đường Lumen', [[-5, 28], [5, 28], [27, 28], [31, 18], [31, -14], [24, -31], [-24, -31], [-31, -14], [-31, 18], [-27, 28]]),
];

export const palaceOf = (townId: string): PalaceSite | undefined => PALACES.find((p) => p.townId === townId);

/** World position of a palace-local point. */
export function palacePoint(p: PalaceSite, lx: number, lz: number): { x: number; z: number } {
  const c = Math.cos(p.rotationY ?? 0);
  const s = Math.sin(p.rotationY ?? 0);
  return { x: p.x + lx * c + lz * s, z: p.z - lx * s + lz * c };
}

/** Distance (m) from a world point to the curtain wall of a palace, negative inside. */
export function palaceDistance(p: PalaceSite, x: number, z: number): number {
  const c = Math.cos(p.rotationY ?? 0);
  const s = Math.sin(p.rotationY ?? 0);
  const lx = (x - p.x) * c - (z - p.z) * s;
  const lz = (x - p.x) * s + (z - p.z) * c;
  let best = Infinity;
  let inside = false;
  p.outline.forEach(([ax, az], i) => {
    const [bx, bz] = p.outline[(i + 1) % p.outline.length];
    const u = Math.max(0, Math.min(1, ((lx - ax) * (bx - ax) + (lz - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2)));
    best = Math.min(best, Math.hypot(lx - ax - u * (bx - ax), lz - az - u * (bz - az)));
    if (az > lz !== bz > lz && lx < ((bx - ax) * (lz - az)) / (bz - az) + ax) inside = !inside;
  });
  return inside ? -best : best;
}

/** Axis-aligned walkable decks (bridges, piers). Length runs along `axis`. */
export interface WorldBridge {
  id: string;
  x: number;
  z: number;
  halfLength: number;
  halfWidth: number;
  axis: 'x' | 'z';
  /** Deck height (m) at the ends; `arch` adds a gentle rise in the middle. */
  deckY: number;
  arch: number;
}

/** Centre line of the Rừng Sương Mù stream (region [13]) in DESIGN space. */
export function streamCenterDesignZ(dx: number): number {
  const u = dx - 1000;
  return 1945 + 190 * Math.sin(u * 0.0045 + 1.3) + 55 * Math.sin(u * 0.011);
}

/** Centre line of the stream in world coordinates, as a function of world x. */
export function streamCenterZ(x: number): number {
  const dx = x / WORLD_SCALE;
  return fromDesign(dx, streamCenterDesignZ(dx)).z;
}

const B_SCALE = HEIGHT_SCALE;
const bridgeAt = (id: string, dx: number, halfLength: number): WorldBridge => {
  const w = fromDesign(dx, streamCenterDesignZ(dx));
  return {
    id,
    x: w.x,
    z: w.z,
    halfLength,
    halfWidth: 3.2 * Math.sqrt(B_SCALE),
    axis: 'z',
    deckY: scaleHeight(1.15),
    arch: 1.4 * Math.sqrt(B_SCALE),
  };
};

/** Height of the walkway at `u` = -1..1 along the bridge; the ends of an arched bridge come down to the bank. */
export function bridgeDeckHeight(b: WorldBridge, u: number): number {
  if (b.arch === 0) return b.deckY;
  const e = Math.max(0, (Math.abs(u) - 0.6) / 0.4);
  return b.deckY + b.arch * (1 - u * u) - 1.4 * e * e;
}

/** Troll stone bridges over the Rừng Sương Mù stream, and the Bờ Đông pier. */
export const WORLD_BRIDGES: readonly WorldBridge[] = [
  bridgeAt('bridge_troll_1', 800, 26), // the trail ends at its north head, by the troll's hut
  bridgeAt('bridge_troll_2', 1260, 24 * B_SCALE),
  // placed relative to the port town (real-size), reaching ~75 m out over the bay
  { id: 'pier_east_port', x: 0, z: 0, halfLength: 70, halfWidth: 3.5, axis: 'x', deckY: 1.0, arch: 0 },
];

// The Bờ Đông pier starts 40 m east of the port town centre and runs east.
const port = WORLD_SITES.find((s) => s.id === 'site_east_port');
const pier = WORLD_BRIDGES.find((b) => b.id === 'pier_east_port');
if (port && pier) {
  pier.x = port.x + 40 + pier.halfLength;
  pier.z = port.z;
}

// The troll hut stands on the north bank, beside the first bridge.
const trollSite = WORLD_SITES.find((s) => s.id === 'site_troll_bridge');
if (trollSite) {
  const b = WORLD_BRIDGES[0];
  (trollSite as { x: number; z: number }).x = b.x;
  (trollSite as { x: number; z: number }).z = b.z - 30;
}
