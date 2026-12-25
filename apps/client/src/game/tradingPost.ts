/**
 * The goblin trading post in the first hall of the Wild Maze: a tiny "town" of traders and guards that never
 * goes home, because it is always dark down there. Monsters stay out of the hall (`safe` in structurePlans.ts).
 */
import { STRUCTURE_SITES, type StructureSite } from '@shared/structurePlans';
import { toWorld } from '@shared/structures';
import type { WaypointNode } from '@shared/types';
import type { WorldSite } from '@shared/worldSites';
import type { Activity, JobKind, Spot, TownLife } from '@shared/worldTownLife';

export interface Settlement {
  site: WorldSite;
  life: TownLife;
  waypoints: WaypointNode[];
  /** Work goes on day and night. */
  sleepless: boolean;
  /** People of their own kind, whatever the style of the houses. */
  folk?: 'merfolk';
}

function post(s: StructureSite): Settlement {
  const pose = { x: s.site.x, y: 0, z: s.site.z, ry: s.ry };
  /** Local place and heading (0 = towards the entrance). */
  const spot = (lx: number, lz: number, heading: number, activity: Activity): Spot => ({ ...toWorld(pose, lx, lz), yaw: heading + s.ry, activity });
  const spots: Record<JobKind, Spot[]> = {
    blacksmith: [], farmer: [], herder: [], innkeeper: [], patron: [], priest: [],
    // behind the two stalls
    merchant: [spot(-5.7, -17, Math.PI / 2, 'sell'), spot(11.6, -20, -Math.PI / 2, 'sell')],
    // either side of the way down
    guard: [spot(-4.6, -20, -2.4, 'guard'), spot(1.4, -23.4, -2.4, 'guard')],
    villager: [spot(-0.8, -16.6, -Math.PI / 2, 'idle'), spot(6.6, -20.4, Math.PI / 2, 'idle'), spot(6.6, -14.8, 1.2, 'tend'), spot(2, -19.5, 0, 'idle')],
  };
  const middle = toWorld(pose, 3, -17.5);
  return {
    site: { ...s.site, id: `${s.site.id}_post`, ...middle, flatRadius: 0, town: { nation: '', size: 'village', style: 'goblin' } },
    life: {
      roles: new Map(), props: [], spots, seats: [], homes: [spot(3, -17.5, 0, 'idle')], farms: [], gates: [],
      population: [{ job: 'merchant', count: 2 }, { job: 'guard', count: 2 }, { job: 'villager', count: 2 }],
    },
    waypoints: [{ id: `${s.site.id}_post_0`, x: middle.x, y: 0, z: middle.z, neighbors: [] }],
    sleepless: true,
  };
}

/** The merfolk of the Sea Palace: they walk under the dome of air as anybody does. */
function palace(s: StructureSite): Settlement {
  const pose = { x: s.site.x, y: 0, z: s.site.z, ry: s.ry };
  const spot = (lx: number, lz: number, heading: number, activity: Activity): Spot => ({ ...toWorld(pose, lx, lz), yaw: heading + s.ry, activity });
  const H = Math.PI / 2;
  const spots: Record<JobKind, Spot[]> = {
    blacksmith: [], farmer: [], herder: [], innkeeper: [], priest: [],
    // behind the four stalls of the square
    merchant: [-1, 1].flatMap((q) => [spot(q * 20.4, 46.5, q * -H, 'sell'), spot(q * 14.5, 55, q * -H - q * 0.7, 'sell')]),
    // the gate, the foot of the stairs, the doors of the hall
    guard: [spot(-4, 65, 0, 'guard'), spot(4, 65, 0, 'guard'), spot(-8.5, 36.5, 0, 'guard'), spot(8.5, 36.5, 0, 'guard')],
    patron: [spot(-9, 41, H, 'idle'), spot(9, 48, -H, 'idle')],
    villager: [spot(-5, 57, 0.4, 'idle'), spot(12, 34, 2.4, 'idle'), spot(-22, 38, -2, 'tend'), spot(26, 32, 2, 'tend'), spot(-3, 38, 3, 'idle'), spot(-30, 44, 1, 'idle')],
  };
  const lanes: Array<[number, number]> = [[0, 58], [12, 52], [12, 37], [0, 37], [-12, 37], [-12, 52], [30, 40], [-30, 40]];
  const next = [[1, 5], [0, 2, 6], [1, 3], [2, 4], [3, 5], [4, 0, 7], [1], [5]];
  const id = (i: number): string => `${s.site.id}_way_${i}`;
  return {
    site: { ...s.site, id: `${s.site.id}_folk`, ...toWorld(pose, 0, 44), flatRadius: 0, town: { nation: '', size: 'village', style: 'capital' } },
    folk: 'merfolk',
    life: {
      roles: new Map(), props: [], spots, seats: [], homes: [spot(0, 58, 0, 'idle'), spot(-30, 40, 0, 'idle'), spot(30, 40, 0, 'idle')], farms: [], gates: [],
      population: [{ job: 'merchant', count: 4 }, { job: 'guard', count: 4 }, { job: 'patron', count: 2 }, { job: 'villager', count: 5 }],
    },
    waypoints: lanes.map(([x, z], i) => ({ id: id(i), ...toWorld(pose, x, z), y: 0, neighbors: next[i].map(id) })),
    sleepless: true,
  };
}

export const TRADING_POSTS: readonly Settlement[] = STRUCTURE_SITES.flatMap((s) => (s.site.id === 'site_goblin_entrance' ? [post(s)] : s.site.id === 'site_sea_palace' ? [palace(s)] : []));
