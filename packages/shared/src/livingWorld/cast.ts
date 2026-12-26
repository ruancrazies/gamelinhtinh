/**
 * Who takes part in the first living-world slice. Names, temperaments and routes are provisional (tạm):
 * the GDD only fixes the princess, her guards and a gang. The database holds what became of them.
 */
import { NATIONS } from '../regions.ts';
import type { Personality } from './npcBrain.ts';

export interface Traveller {
  readonly id: string;
  readonly name: string;
  readonly nation: string;
  readonly personality: Personality;
  /** Main road they travel, from `data/world_roads.json`. */
  readonly road: string;
  readonly from: string;
  readonly to: string;
}

export interface Gang {
  readonly id: string;
  readonly name: string;
  readonly boss: string;
  readonly personality: Personality;
}

export const TRAVELLERS: readonly Traveller[] = [
  {
    id: 'npc_princess_elira',
    name: 'Công chúa Elira',
    nation: 'valdoria',
    personality: { trust: 0.7, greed: 0.1, courage: 0.7, cruelty: 0 },
    road: 'road_hub_n_town_valdor',
    from: 'Hub City',
    to: 'Valdor',
  },
  {
    id: 'npc_envoy_caelis',
    name: 'Giáo sứ Caelis',
    nation: 'lumen',
    personality: { trust: 0.4, greed: 0.1, courage: 0.5, cruelty: 0.1 },
    road: 'road_hub_w_town_lumen',
    from: 'Hub City',
    to: 'Lumen',
  },
  {
    id: 'npc_merchant_bastian',
    name: 'Đại thương Bastian',
    nation: 'mercato',
    personality: { trust: 0.3, greed: 0.9, courage: 0.4, cruelty: 0.1 },
    road: 'road_hub_s_town_mercato',
    from: 'Hub City',
    to: 'Mercato',
  },
];

export const GANGS: readonly Gang[] = [
  { id: 'gang_black_crow', name: 'Băng Quạ Đen', boss: 'Đầu lĩnh Khoan', personality: { trust: 0.3, greed: 0.9, courage: 0.6, cruelty: 0.2 } },
  { id: 'gang_sand_fang', name: 'Hội Nanh Cát', boss: 'Mụ Sẹo', personality: { trust: 0.2, greed: 0.5, courage: 0.8, cruelty: 0.8 } },
];

export const travellerById = (id: string): Traveller | undefined => TRAVELLERS.find((t) => t.id === id);
export const gangById = (id: string): Gang | undefined => GANGS.find((g) => g.id === id);

const NATION_NAMES: Readonly<Record<string, string>> = { valdoria: 'Valdoria', lumen: 'Lumen', mercato: 'Mercato' };
export const factionName = (id: string): string => NATION_NAMES[id] ?? gangById(id)?.name ?? NATIONS[id]?.name ?? id;
