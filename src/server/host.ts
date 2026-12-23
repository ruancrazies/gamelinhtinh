/** What the per-feature managers (inventory, parties, PvP...) may see and do on the running shard. */
import type { ServerPlayerEvent } from '@shared/protocol';
import type { PlayerSim } from '@shared/playerSim';
import type { WorldSim } from '@shared/worldSim';
import type { ServerConfig } from './config.ts';
import type { Ownership } from './db/gameStore.ts';

/** One player present in the world, online or lingering after a dropped connection. */
export interface PlayerEntry {
  readonly id: string;
  readonly name: string;
  readonly sim: PlayerSim;
  /** Null for guests, whose progress is not stored. */
  readonly owner: Ownership | null;
  readonly accountId: string | null;
  online: boolean;
  /** World time (s) after which a disconnected player is removed. */
  lingerUntil: number;
  /** World time (s) of the last save and the state it wrote (JSON), to skip saves that change nothing. */
  savedAt: number;
  savedState: string;
  savePending: boolean;
}

export interface ShardHost {
  readonly config: ServerConfig;
  readonly world: WorldSim;
  readonly players: ReadonlyMap<string, PlayerEntry>;
  /** Queues an event for one player; dropped silently when they are offline. */
  send(playerId: string, event: ServerPlayerEvent): void;
  /** Another process took the character over: drop it here without saving. */
  evict(entry: PlayerEntry): void;
}

export function horizontalDistance(a: { x: number; z: number }, b: { x: number; z: number }): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}
