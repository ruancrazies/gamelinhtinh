/**
 * Boss rooms of dungeons: who is inside, the gates that close behind the fighters, and the reward chest.
 * Pure TS: no 'three' / DOM. `MonsterSim` runs the fight, the client only draws what this file describes.
 */
import { MONSTERS } from './gameData.ts';
import { CAVE_DENS, caveAt, type CaveDen } from './structurePlans.ts';
import { toWorld, type CaveRoom } from './structures.ts';
import type { HorizontalResolver } from './walkPhysics.ts';

/** A closed doorway, world coordinates. The normal points into the room. */
export interface ArenaGate {
  readonly x: number;
  readonly z: number;
  readonly nx: number;
  readonly nz: number;
  /** Half width (m). */
  readonly half: number;
  readonly height: number;
}

export interface BossArena {
  /** Index of the boss in `CAVE_DENS`. */
  readonly den: number;
  readonly plan: CaveDen;
  readonly room: CaveRoom;
  readonly gates: readonly ArenaGate[];
  /** Where the reward appears. */
  readonly chest: { readonly x: number; readonly z: number };
}

/** Half the thickness of a closed gate (m). */
const GATE_HALF_DEPTH = 0.7;
/** Ground between a gate and the room proper still counts as inside. */
const GATE_LOBBY = 6;

export const BOSS_ARENAS: readonly BossArena[] = CAVE_DENS.flatMap((plan, den) => {
  const { room, site } = plan;
  if (!MONSTERS.get(plan.monster)?.boss || !room.arena) return [];
  const pose = { x: site.site.x, y: 0, z: site.site.z, ry: site.ry };
  const o = toWorld(pose, 0, 0);
  const gates = room.arena.gates.map((g): ArenaGate => {
    const p = toWorld(pose, g.x, g.z);
    const l = Math.hypot(g.nx, g.nz);
    const n = toWorld(pose, g.nx / l, g.nz / l);
    return { x: p.x, z: p.z, nx: n.x - o.x, nz: n.z - o.z, half: g.half, height: g.h };
  });
  return [{ den, plan, room, gates, chest: toWorld(pose, room.arena.chest.x, room.arena.chest.z) }];
});

/** Is this world point inside the closed part of a boss room? */
export function inArena(a: BossArena, x: number, z: number): boolean {
  for (const g of a.gates) {
    const d = (x - g.x) * g.nx + (z - g.z) * g.nz;
    const side = Math.abs((x - g.x) * g.nz - (z - g.z) * g.nx);
    if (side < g.half + 1 && Math.abs(d) < GATE_LOBBY) return d > 0;
  }
  return caveAt(x, z)?.room === a.room;
}

/** The world's colliders plus the gates that are closed right now. Client prediction and server use the same one. */
export class GatedColliders implements HorizontalResolver {
  /** Indices into `BOSS_ARENAS`. */
  readonly closed = new Set<number>();

  constructor(private readonly base: HorizontalResolver) {}

  resolveHorizontal(pos: { x: number; y: number; z: number }, radius: number, height: number): void {
    this.base.resolveHorizontal(pos, radius, height);
    for (const i of this.closed) {
      for (const g of BOSS_ARENAS[i].gates) {
        const dx = pos.x - g.x;
        const dz = pos.z - g.z;
        const d = dx * g.nx + dz * g.nz;
        const keep = GATE_HALF_DEPTH + radius;
        if (Math.abs(d) >= keep || Math.abs(dx * g.nz - dz * g.nx) > g.half + radius) continue;
        const push = (d >= 0 ? keep : -keep) - d;
        pos.x += g.nx * push;
        pos.z += g.nz * push;
      }
    }
  }
}

// ------------------------------------------------------------------------------------------------ rewards

/** Seconds a chest waits for the ones who earned it. */
export const CHEST_SECONDS = 300;
export const CHEST_REACH = 3.2;

export interface BossChest {
  readonly id: string;
  /** Species that was killed; its drop table fills the chest. */
  readonly defId: string;
  readonly level: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Who may open it: everyone who hurt the boss, and everyone alive in the room when it fell (healers, too). */
  readonly eligible: ReadonlySet<string>;
  readonly claimed: Set<string>;
  left: number;
}

/** Why this player may not open the chest; null when they may. */
export function chestRefusal(c: BossChest | undefined, playerId: string, at: { x: number; y: number; z: number; alive: boolean }): string | null {
  if (!c) return 'Rương đã biến mất';
  if (!c.eligible.has(playerId)) return 'Bạn không góp sức trong trận này';
  if (c.claimed.has(playerId)) return 'Bạn đã nhận thưởng rồi';
  if (!at.alive || Math.hypot(at.x - c.x, at.z - c.z) > CHEST_REACH || Math.abs(at.y - c.y) > 3) return 'Rương ở quá xa';
  return null;
}
