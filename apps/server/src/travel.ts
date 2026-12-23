/**
 * Leaving this shard's territory (`apps/server/src/travel.ts`): ferries and walking across the border.
 *
 * A character changes shards in two steps so it can never be in two worlds: this shard takes it out of its world,
 * then writes its final state together with "in transit to X" in one transaction; only then is the client told
 * where to go, and only X may claim it. If anything dies in between, the character is still stored exactly once.
 */
import { randomUUID } from 'node:crypto';
import { distanceOutside, ferryAt, isInTerritory, territoryAt } from '@shared/shardMap';
import { getWalkableSurfaceHeight } from '@shared/terrainMath';
import type { CharacterState, GameStore } from './db/gameStore.ts';
import type { ShardDirectory } from './db/shardDirectory.ts';
import type { PlayerEntry, ShardHost } from './host.ts';
import { errorText, log } from './log.ts';
import type { PersistQueue } from './persistQueue.ts';

/** How far past the border a player gets before being handed over, so nobody bounces back and forth (m). */
const BORDER_MARGIN = 15;
const CHECK_SECONDS = 0.5;
const RETRY_SECONDS = 8;

export interface TravelHost extends ShardHost {
  /** Hit by or hitting another player a moment ago. */
  inFight(entry: PlayerEntry): boolean;
  stateOf(entry: PlayerEntry): CharacterState;
  /** Takes the character out of the world without saving and returns how to reach its client. */
  extract(entry: PlayerEntry): Departure;
}

export interface Departure {
  /** Points the client at its new shard and closes the connection. */
  sendTo(url: string): void;
  /** Closes the connection; the client will try to come back here. */
  fail(): void;
}

export interface Destination {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
}

export class TravelManager {
  /** Players being handed over, or waiting before the next attempt (shard time). */
  private readonly busyUntil = new Map<string, number>();
  private nextCheck = 0;
  /** Characters handed to other shards since start. */
  departures = 0;

  constructor(
    private readonly host: TravelHost,
    private readonly store: GameStore | null,
    private readonly directory: ShardDirectory | null,
    private readonly queue: PersistQueue,
  ) {}

  /** Hands over whoever has walked out of the territory. Call once per tick. */
  update(): void {
    const { now } = this.host.world;
    if (now < this.nextCheck) return;
    this.nextCheck = now + CHECK_SECONDS;
    for (const [id, until] of this.busyUntil) if (until <= now) this.busyUntil.delete(id);
    const { territory } = this.host.config;
    for (const p of this.host.players.values()) {
      const { x, y, z, yaw, alive } = p.sim;
      if (!p.online || !alive || this.busyUntil.has(p.id) || distanceOutside(territory, x, z) <= BORDER_MARGIN) continue;
      if (!this.host.inFight(p)) this.depart(p, { x, y, z, yaw });
    }
  }

  ferry(entry: PlayerEntry): string | null {
    const trip = ferryAt(entry.sim.x, entry.sim.z);
    if (!trip) return 'Hãy ra bến phà';
    if (!entry.sim.alive) return 'Bạn đã gục';
    if (this.host.inFight(entry)) return 'Không thể lên phà khi đang giao tranh';
    if (this.busyUntil.has(entry.id)) return 'Phà sắp chạy, chờ một chút';
    const { x, z, yaw } = trip.to.arrive;
    if (isInTerritory(this.host.config.territory, x, z)) {
      entry.sim.spawnAt(x, z, yaw);
      return null;
    }
    if (!entry.owner) return 'Khách chơi thử chưa thể sang khu khác';
    this.depart(entry, { x, y: getWalkableSurfaceHeight(x, z, this.host.config.seed), z, yaw });
    return null;
  }

  private depart(entry: PlayerEntry, to: Destination): void {
    const { owner } = entry;
    const { store, directory } = this;
    if (!owner || !store || !directory) return;
    this.busyUntil.set(entry.id, Infinity);
    const stay = (why: string) => {
      this.busyUntil.set(entry.id, this.host.world.now + RETRY_SECONDS);
      this.host.send(entry.id, { kind: 'notice', text: why });
    };
    const transferId = randomUUID();
    /** Set once the character has left this world; a retried write must send the same state. */
    let left: { readonly state: CharacterState; readonly client: Departure } | null = null;
    directory
      .place(territoryAt(to.x, to.z))
      .then((target) => {
        if (!target || target.id === owner.shardId) {
          stay('Khu bên kia đang đầy hoặc chưa mở, hãy thử lại sau');
          return;
        }
        return this.queue.run(owner.characterId, async () => {
          if (!left) {
            // Died, disconnected or got into a fight while waiting.
            if (this.host.players.get(entry.id) !== entry || !entry.online || !entry.sim.alive || this.host.inFight(entry)) {
              this.busyUntil.delete(entry.id);
              return;
            }
            left = { state: { ...this.host.stateOf(entry), ...to }, client: this.host.extract(entry) };
            this.busyUntil.delete(entry.id);
          }
          await store.beginTransfer(owner, transferId, target.id, left.state);
          this.departures++;
          left.client.sendTo(target.url);
        });
      })
      .catch((err: unknown) => {
        log('error', 'transfer failed', { characterId: owner.characterId, transferId, error: errorText(err) });
        if (left) left.client.fail();
        else stay('Chưa sang được khu bên kia, hãy thử lại sau');
      });
  }
}
