/**
 * Who takes part in the first living-world slice. Names, temperaments and routes are provisional (tạm):
 * the GDD only fixes the princess, her guards and a gang. The database holds what became of them.
 */
import { NATIONS } from '../regions.ts';
import { hashSeed, type Personality } from './npcBrain.ts';
import { SeededRNG } from '../rng.ts';

/** What a traveller is to the world: decides who follows them, and when (`succession.ts`). */
export type TravellerRole = 'merchant' | 'envoy' | 'royal';

export interface Traveller {
  readonly id: string;
  readonly name: string;
  readonly role: TravellerRole;
  /** Id of the first one in this part; their successors are `<line>.2`, `<line>.3`... */
  readonly line: string;
  readonly generation: number;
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

/** Those the world started with, one for each road. */
export const TRAVELLERS: readonly Traveller[] = [
  {
    id: 'npc_princess_elira',
    name: 'Công chúa Elira',
    role: 'royal',
    line: 'npc_princess_elira',
    generation: 1,
    nation: 'valdoria',
    personality: { trust: 0.7, greed: 0.1, courage: 0.7, cruelty: 0 },
    road: 'road_hub_n_town_valdor',
    from: 'Hub City',
    to: 'Valdor',
  },
  {
    id: 'npc_envoy_caelis',
    name: 'Giáo sứ Caelis',
    role: 'envoy',
    line: 'npc_envoy_caelis',
    generation: 1,
    nation: 'lumen',
    personality: { trust: 0.4, greed: 0.1, courage: 0.5, cruelty: 0.1 },
    road: 'road_hub_w_town_lumen',
    from: 'Hub City',
    to: 'Lumen',
  },
  {
    id: 'npc_merchant_bastian',
    name: 'Đại thương Bastian',
    role: 'merchant',
    line: 'npc_merchant_bastian',
    generation: 1,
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

/** Those who may follow, in this order; after the last the names come round again with a number. */
const SUCCESSOR_NAMES: Readonly<Record<TravellerRole, readonly string[]>> = {
  royal: ['Hoàng tử Alaric', 'Công chúa Maelis', 'Hoàng tử Theron', 'Quận chúa Isolde', 'Hoàng tử Cedric', 'Quận chúa Rowena'],
  envoy: ['Giáo sứ Serafina', 'Giáo sứ Aurel', 'Giáo sứ Lucian', 'Giáo sứ Celeste', 'Giáo sứ Matthias', 'Giáo sứ Evara'],
  merchant: ['Thương nhân Doran', 'Thương nhân Mirella', 'Thương nhân Osric', 'Thương nhân Vanessa', 'Thương nhân Tobias', 'Thương nhân Carmine'],
};

/** Somebody else in the same part: own name, and a temperament somewhere around that of the first. */
function successor(first: Traveller, generation: number): Traveller {
  const id = `${first.id}.${generation}`;
  const names = SUCCESSOR_NAMES[first.role];
  const round = Math.floor((generation - 2) / names.length);
  const rng = new SeededRNG(hashSeed(id, 'personality'));
  const near = (v: number): number => Math.round(Math.min(0.95, Math.max(0, v + rng.range(-0.3, 0.3))) * 100) / 100;
  const { trust, greed, courage, cruelty } = first.personality;
  return {
    ...first,
    id,
    generation,
    name: `${names[(generation - 2) % names.length]}${round > 0 ? ` đời thứ ${round + 1}` : ''}`,
    personality: { trust: near(trust), greed: near(greed), courage: near(courage), cruelty: near(cruelty) },
  };
}

export function travellerById(id: string): Traveller | undefined {
  const [line, generation] = id.split('.');
  const first = TRAVELLERS.find((t) => t.id === line);
  if (generation === undefined) return first;
  return first && /^[1-9]\d{0,5}$/.test(generation) && Number(generation) > 1 ? successor(first, Number(generation)) : undefined;
}
export const gangById = (id: string): Gang | undefined => GANGS.find((g) => g.id === id);

const NATION_NAMES: Readonly<Record<string, string>> = { valdoria: 'Valdoria', lumen: 'Lumen', mercato: 'Mercato' };
export const factionName = (id: string): string => NATION_NAMES[id] ?? gangById(id)?.name ?? NATIONS[id]?.name ?? id;
