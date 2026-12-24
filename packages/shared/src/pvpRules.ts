/**
 * Who may damage whom between players (GDD Ch.4 "PvP") — pure rules shared by server and client prediction.
 *
 *   - safe ground (city, towns): never, duels included;
 *   - duel arena (`consensual`): only the two sides of an accepted duel;
 *   - everywhere else (`free`): anyone except party members, plus duels.
 */
import { buildZonesData, queryZoneAt } from './zones.ts';
import type { ZoneVolume } from './types.ts';
import { isInSafeStructure } from './structurePlans.ts';
import { getHubMask } from './worldTerrain.ts';
import { isInTown } from './worldTowns.ts';

export type PvpMode = ZoneVolume['pvpMode'];

const ZONES = buildZonesData().zones;

/** PvP rule at a point: explicit zone first, then the city and towns are safe, the wild is free. */
export function pvpModeAt(x: number, y: number, z: number): PvpMode {
  const zone = queryZoneAt(x, y, z, ZONES);
  if (zone) return zone.pvpMode;
  return getHubMask(x, z) > 0.05 || isInTown(x, z, 1) || isInSafeStructure(x, z) ? 'none' : 'free';
}

export interface PvpPair {
  readonly attackerMode: PvpMode;
  readonly targetMode: PvpMode;
  readonly sameParty: boolean;
  /** On opposite sides of the same running duel. */
  readonly duelOpponents: boolean;
}

export function playersMayFight(p: PvpPair): boolean {
  if (p.attackerMode === 'none' || p.targetMode === 'none') return false;
  if (p.duelOpponents) return true;
  return !p.sameParty && p.attackerMode === 'free' && p.targetMode === 'free';
}
