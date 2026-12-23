/**
 * Starter zones ("khu tân thủ"): the surroundings of one settlement per starting region where only
 * tier 1 monsters live. Everywhere else a region keeps its own, usually much stronger, monsters.
 * Regions 7, 11, 12 and 16 have no zone because low-level monsters already live there.
 *
 * A zone is a circle around a site (or a chosen spot) and does not follow region borders: some settlements sit right on one.
 * The monsters of each zone are the `starterZone` rows of data/game_data.json. Pure TS: no 'three' / DOM.
 */
import type { RegionId } from './regions.ts';
import { WORLD_SITES } from './worldSites.ts';

export interface StarterZone {
  readonly region: RegionId;
  readonly x: number;
  readonly z: number;
  /** Edge of the settlement (m): the weakest monsters live here. */
  readonly inner: number;
  /** Outer edge of the zone (m): the strongest ones. */
  readonly outer: number;
}

/** Highest monster level at the inner and at the outer edge of a zone. */
export const STARTER_ZONE_LEVELS = { inner: 15, outer: 70 } as const;

const zone = (region: RegionId, at: string | { x: number; z: number }, inner = 150, outer = 900): StarterZone => {
  const center = typeof at === 'string' ? WORLD_SITES.find((s) => s.id === at) : at;
  if (!center) throw new Error(`Starter zone ${region}: unknown site ${at}`);
  return { region, x: center.x, z: center.z, inner, outer };
};

export const STARTER_ZONES: readonly StarterZone[] = [
  zone('1', 'site_hub', 550, 1500),
  zone('2', 'town_elarion'),
  // Region 3 is underground and not built yet: its zone surrounds the entrance on the surface.
  zone('3', 'site_dark_elf_entrance'),
  zone('4', 'town_khazdur'),
  zone('5', 'town_hoi_the'),
  // Players cannot swim out to Thalassa: the zone is the beach where they arrive (see REGION_CENTERS_V2).
  zone('6', { x: -12600, z: -650 }),
  zone('6b', 'site_siren_rocks'),
  zone('8', 'site_lizard_temple'),
  zone('9', 'site_harpy_nests'),
  zone('10', 'site_ashkar'),
  zone('13', 'site_troll_bridge'),
  zone('14', 'town_oni'),
  zone('17', 'site_ice_spires'),
];

export function starterZoneAt(x: number, z: number): StarterZone | null {
  for (const s of STARTER_ZONES) if (Math.hypot(x - s.x, z - s.z) <= s.outer) return s;
  return null;
}

/** Highest monster level that may spawn around a point of the zone. */
export function starterZoneLevelCap(s: StarterZone, x: number, z: number): number {
  const t = (Math.hypot(x - s.x, z - s.z) - s.inner) / (s.outer - s.inner);
  const { inner, outer } = STARTER_ZONE_LEVELS;
  return inner + (outer - inner) * Math.max(0, Math.min(1, t));
}
