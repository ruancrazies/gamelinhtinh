/**
 * Roads between the towns, capitals and landmarks of the continent.
 * The links are listed here; the paths themselves are precomputed by `npm run build:roads`
 * (A* over the terrain avoiding steep slopes and water) into data/world_roads.json.
 * Pure TS: no 'three' / DOM.
 */
import raw from '../../../data/world_roads.json';
import { WORLD_SITES } from './worldSites.ts';
import { setActiveRiverCrossings, type RiverRoadCrossing } from './worldRivers.ts';

export interface RoadNode {
  id: string;
  x: number;
  z: number;
}

/** Hub City gates (real-size Hub around the origin). */
export const HUB_GATES: readonly RoadNode[] = [
  { id: 'hub_n', x: 0, z: -575 },
  { id: 'hub_s', x: 0, z: 470 },
  { id: 'hub_w', x: -510, z: 0 },
  { id: 'hub_e', x: 510, z: 0 },
];

/** [from, to] by site id or Hub gate id. Main roads first (drawn wider). */
export const ROAD_LINKS: ReadonlyArray<readonly [string, string, 'main' | 'trail']> = [
  ['hub_n', 'town_valdor', 'main'],
  ['hub_w', 'town_lumen', 'main'],
  ['hub_s', 'town_mercato', 'main'],
  ['hub_e', 'town_lua_vang', 'main'],
  ['town_lumen', 'town_elarion', 'main'],
  ['town_lumen', 'town_guong_bac', 'main'],
  ['town_mercato', 'town_oc_dao', 'main'],
  ['town_oc_dao', 'site_fang_city', 'main'],
  ['town_lua_vang', 'town_thao_nguyen', 'main'],
  ['town_thao_nguyen', 'site_east_port', 'main'],
  ['site_east_port', 'town_kiem_gay', 'main'],
  ['town_valdor', 'town_khazdur', 'main'],
  ['town_khazdur', 'site_dwarf_gate', 'main'],
  ['town_elarion', 'site_world_tree', 'trail'],
  ['town_guong_bac', 'site_lake_shrine', 'trail'],
  ['town_oc_dao', 'site_desert_pyramid', 'trail'],
  ['town_mercato', 'town_dam_lay', 'trail'],
  ['town_dam_lay', 'site_lizard_temple', 'trail'],
  ['town_thao_nguyen', 'site_orc_camp', 'trail'],
  ['town_kiem_gay', 'site_broken_sword', 'trail'],
  ['town_khazdur', 'town_mo_ogre', 'trail'],
  ['town_mo_ogre', 'site_ogre_den', 'trail'],
  ['town_lua_vang', 'site_treehouse', 'trail'],
  ['site_treehouse', 'site_troll_bridge', 'trail'],
  ['site_troll_bridge', 'site_ashkar', 'trail'],
  ['town_valdor', 'site_harpy_nests', 'trail'],
  ['town_lumen', 'town_nga_tu', 'main'],
  ['town_nga_tu', 'town_mercato', 'main'],
  ['site_east_port', 'town_bo_dong', 'main'],
  ['site_ashkar', 'town_tro_den', 'main'],
  ['town_valdor', 'town_coi_xay', 'trail'],
  ['town_coi_xay', 'town_lua_vang', 'trail'],
  ['town_elarion', 'town_tinh_linh', 'trail'],
  ['town_valdor', 'town_hoi_the', 'trail'],
  ['town_hoi_the', 'town_bang_ha', 'trail'],
  ['site_ice_spires', 'town_bang_ha', 'trail'],
  ['site_fang_city', 'town_tho_san', 'trail'],
  ['site_harpy_nests', 'town_vach_gio', 'trail'],
  ['site_troll_bridge', 'town_suong_mu', 'trail'],
  ['site_treehouse', 'town_luc_bao', 'trail'],
  ['town_guong_bac', 'town_ho_bac', 'trail'],
  ['town_oc_dao', 'town_cat_do', 'trail'],
  ['town_kiem_gay', 'town_mo_bien', 'trail'],
  ['site_orc_camp', 'town_chien_ma', 'trail'],
];

export function roadNode(id: string): RoadNode | null {
  const gate = HUB_GATES.find((g) => g.id === id);
  if (gate) return gate;
  const s = WORLD_SITES.find((x) => x.id === id);
  return s ? { id: s.id, x: s.x, z: s.z } : null;
}

export interface RoadPath {
  id: string;
  from: string;
  to: string;
  kind: 'main' | 'trail';
  /** Polyline [x, z] in world metres. */
  points: Array<[number, number]>;
}

export const WORLD_ROADS: readonly RoadPath[] = (raw as unknown as { roads: RoadPath[] }).roads;

/** Auto-detected river bridges & shallow gravel fords along WORLD_ROADS (Phase 1C+). */
export const WORLD_ROAD_CROSSINGS: readonly RiverRoadCrossing[] =
  (raw as unknown as { crossings?: RiverRoadCrossing[] }).crossings ?? [];

setActiveRiverCrossings(WORLD_ROAD_CROSSINGS);

export function roadWidth(kind: 'main' | 'trail'): number {
  return kind === 'main' ? 5.5 : 3.2;
}

// --- coarse "is this on a road" mask (for keeping trees off the roads) ---
const MASK_CELL = 8;
let mask: Set<number> | null = null;
const key = (i: number, j: number) => i * 100003 + j;

function buildMask(): Set<number> {
  const m = new Set<number>();
  for (const r of WORLD_ROADS) {
    const half = roadWidth(r.kind) * 0.5 + 2;
    for (let k = 1; k < r.points.length; k++) {
      const [x0, z0] = r.points[k - 1];
      const [x1, z1] = r.points[k];
      const len = Math.hypot(x1 - x0, z1 - z0);
      const n = Math.max(1, Math.ceil(len / (MASK_CELL * 0.5)));
      for (let s = 0; s <= n; s++) {
        const x = x0 + ((x1 - x0) * s) / n;
        const z = z0 + ((z1 - z0) * s) / n;
        for (let di = -1; di <= 1; di++) {
          for (let dj = -1; dj <= 1; dj++) {
            const cx = x + di * half;
            const cz = z + dj * half;
            m.add(key(Math.floor(cx / MASK_CELL), Math.floor(cz / MASK_CELL)));
          }
        }
      }
    }
  }
  return m;
}

export function isNearRoad(x: number, z: number): boolean {
  if (!mask) mask = buildMask();
  return mask.has(key(Math.floor(x / MASK_CELL), Math.floor(z / MASK_CELL)));
}
