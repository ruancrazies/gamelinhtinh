/**
 * Which part of the world each server process simulates, and the ferries between them (`data/shard_map.json`).
 * Pure lookups shared by the servers and the client's travel prompts.
 */
import raw from '../../../data/shard_map.json';

interface Area {
  readonly minX?: number;
  readonly maxX?: number;
  readonly minZ?: number;
  readonly maxZ?: number;
}

export interface Territory {
  readonly id: string;
  readonly name: string;
  readonly areas: readonly Area[];
  /** Where new characters appear and the dead wake up. */
  readonly spawn: { readonly x: number; readonly z: number; readonly yaw: number };
}

export interface FerryStop {
  readonly name: string;
  readonly x: number;
  readonly z: number;
  /** How close to the stop a player must stand to board (m). */
  readonly radius: number;
  readonly arrive: { readonly x: number; readonly z: number; readonly yaw: number };
}

export const TERRITORIES: readonly Territory[] = raw.territories;
const FERRIES: ReadonlyArray<{ readonly id: string; readonly stops: readonly FerryStop[] }> = raw.ferries;

/** Territory name of a server that simulates the whole world by itself. */
export const WHOLE_WORLD = '*';

/** Metres by which `(x, z)` lies inside an area; negative outside. */
const depthIn = (a: Area, x: number, z: number): number =>
  Math.min(x - (a.minX ?? -Infinity), (a.maxX ?? Infinity) - x, z - (a.minZ ?? -Infinity), (a.maxZ ?? Infinity) - z);

export function territoryAt(x: number, z: number): string {
  return (TERRITORIES.find((t) => t.areas.some((a) => depthIn(a, x, z) >= 0)) ?? TERRITORIES[0]).id;
}

export const isInTerritory = (territory: string, x: number, z: number): boolean => territory === WHOLE_WORLD || territoryAt(x, z) === territory;

/** Metres a point lies beyond the border of `territory`; 0 while inside. */
export function distanceOutside(territory: string, x: number, z: number): number {
  if (isInTerritory(territory, x, z)) return 0;
  const own = TERRITORIES.find((t) => t.id === territory);
  if (!own) return 0;
  // Beyond our own areas: how far from the nearest. The default territory has none: how deep inside a foreign one.
  if (own.areas.length > 0) return Math.min(...own.areas.map((a) => -depthIn(a, x, z)));
  return Math.max(...TERRITORIES.flatMap((t) => t.areas.map((a) => depthIn(a, x, z))));
}

/** The ferry stop a player stands at, with the stop on the other side. */
export function ferryAt(x: number, z: number): { readonly from: FerryStop; readonly to: FerryStop } | null {
  for (const { stops } of FERRIES) {
    const i = stops.findIndex((s) => Math.hypot(s.x - x, s.z - z) <= s.radius);
    if (i >= 0) return { from: stops[i], to: stops[(i + 1) % stops.length] };
  }
  return null;
}
