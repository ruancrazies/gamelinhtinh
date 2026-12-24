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
}

function post(s: StructureSite): Settlement {
  const pose = { x: s.site.x, y: 0, z: s.site.z, ry: s.ry };
  /** Local place and heading (0 = towards the entrance). */
  const spot = (lx: number, lz: number, heading: number, activity: Activity): Spot => ({ ...toWorld(pose, lx, lz), yaw: heading + s.ry, activity });
  const spots: Record<JobKind, Spot[]> = {
    blacksmith: [], farmer: [], herder: [], innkeeper: [], patron: [], priest: [],
    // behind the two stalls
    merchant: [spot(-7.7, -12, Math.PI / 2, 'sell'), spot(7.7, -16, -Math.PI / 2, 'sell')],
    // either side of the way down
    guard: [spot(-4.2, -19.6, Math.PI, 'guard'), spot(4.2, -19.6, Math.PI, 'guard')],
    villager: [spot(-2.6, -12.4, -Math.PI / 2, 'idle'), spot(2.6, -15.4, Math.PI / 2, 'idle'), spot(3.2, -9.6, 1.2, 'tend'), spot(-1.5, -17.5, 0, 'idle')],
  };
  const middle = toWorld(pose, 0, -14);
  return {
    site: { ...s.site, id: `${s.site.id}_post`, ...middle, flatRadius: 0, town: { nation: '', size: 'village', style: 'goblin' } },
    life: {
      roles: new Map(), props: [], spots, seats: [], homes: [spot(0, -14, 0, 'idle')], farms: [], gates: [],
      population: [{ job: 'merchant', count: 2 }, { job: 'guard', count: 2 }, { job: 'villager', count: 2 }],
    },
    waypoints: [{ id: `${s.site.id}_post_0`, x: middle.x, y: 0, z: middle.z, neighbors: [] }],
    sleepless: true,
  };
}

export const TRADING_POSTS: readonly Settlement[] = STRUCTURE_SITES.filter((s) => s.site.id === 'site_goblin_entrance').map(post);
