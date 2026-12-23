/**
 * Zone volume definitions and point-in-zone queries.
 * Pure TypeScript — shared between client HUD and future authoritative server.
 */
import { LAYOUT_ANCHORS, MAX_PLAYERS_PER_ZONE } from './constants.ts';
import type { ZoneVolume, ZonesData } from './types.ts';

export function buildZonesData(): ZonesData {
  const zones: ZoneVolume[] = [
    {
      id: 'zone_safe_peninsula',
      name: 'Hub City — Capital Peninsula',
      hudLabel: 'Hub City: Safe Zone',
      type: 'safe_city',
      pvpMode: 'none',
      priority: 10,
      shape: 'box',
      x: 0,
      y: 0,
      z: -120,
      width: 340,
      height: 140,
      depth: 420,
    },
    {
      id: 'zone_safe_south_park',
      name: 'South Bank Park',
      hudLabel: 'South Bank Park: Safe Zone',
      type: 'safe_city',
      pvpMode: 'none',
      priority: 10,
      shape: 'box',
      x: 0,
      y: 0,
      z: 165,
      width: 360,
      height: 80,
      depth: 150,
    },
    {
      id: 'zone_safe_west_farmland',
      name: 'West Farmland',
      hudLabel: 'West Farmland: Safe Zone',
      type: 'safe_city',
      pvpMode: 'none',
      priority: 10,
      shape: 'box',
      x: -215,
      y: 0,
      z: -40,
      width: 110,
      height: 80,
      depth: 200,
    },
    {
      id: 'zone_duel_arena',
      name: 'Duel Arena',
      hudLabel: 'Duel Arena: Consensual PvP',
      type: 'duel_arena',
      pvpMode: 'consensual',
      priority: 30,
      shape: 'cylinder',
      x: LAYOUT_ANCHORS.duelArena.x,
      y: 0,
      z: LAYOUT_ANCHORS.duelArena.z,
      radius: LAYOUT_ANCHORS.duelArena.radius + 1.5,
      height: 40,
    },
    {
      id: 'zone_east_harbor_transfer',
      name: 'East Harbor Ferry Dock',
      hudLabel: 'East Harbor: Zone Transfer Dock',
      type: 'zone_transfer',
      pvpMode: 'none',
      priority: 25,
      shape: 'box',
      x: 127,
      y: 0,
      z: 7,
      width: 24,
      height: 30,
      depth: 56,
    },
    {
      id: 'zone_no_build_plaza',
      name: 'Angel Plaza & Avenue (No Build)',
      hudLabel: 'Hub City: Safe Zone',
      type: 'no_build',
      pvpMode: 'none',
      priority: 5,
      shape: 'cylinder',
      x: 0,
      y: 0,
      z: 0,
      radius: LAYOUT_ANCHORS.plazaRadius + 5,
      height: 80,
    },
    {
      id: 'zone_build_west_embankment',
      name: 'West Embankment Build District',
      hudLabel: 'Build Quarter: Safe Zone',
      type: 'build_plot',
      pvpMode: 'none',
      priority: 20,
      shape: 'box',
      x: -100,
      y: 0,
      z: 5,
      width: 58,
      height: 50,
      depth: 108,
    },
    {
      id: 'zone_wild_free_pvp',
      name: 'Southern Wilderness',
      hudLabel: 'Wilderness: Free PvP',
      type: 'wild_free_pvp',
      pvpMode: 'free',
      priority: 40,
      shape: 'box',
      x: 0,
      y: 0,
      z: 325,
      width: 480,
      height: 120,
      depth: 170,
    },
  ];

  return {
    maxPlayersPerZone: MAX_PLAYERS_PER_ZONE,
    zones,
  };
}

export function isPointInZone(x: number, y: number, z: number, zone: ZoneVolume): boolean {
  if (Math.abs(y - zone.y) > zone.height) return false;
  if (zone.shape === 'cylinder') {
    const r = zone.radius ?? 0;
    return Math.hypot(x - zone.x, z - zone.z) <= r;
  }
  const hw = (zone.width ?? 0) * 0.5;
  const hd = (zone.depth ?? 0) * 0.5;
  return Math.abs(x - zone.x) <= hw && Math.abs(z - zone.z) <= hd;
}

export function queryZoneAt(x: number, y: number, z: number, zones: ZoneVolume[]): ZoneVolume | null {
  let best: ZoneVolume | null = null;
  for (const zone of zones) {
    if (isPointInZone(x, y, z, zone)) {
      if (!best || zone.priority > best.priority) {
        best = zone;
      }
    }
  }
  return best;
}
