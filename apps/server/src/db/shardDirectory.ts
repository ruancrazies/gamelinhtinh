/**
 * Which server processes are up and where a character should go (`apps/server/src/db/shardDirectory.ts`).
 *
 * Every process keeps one row in `shards` fresh. Several processes may serve the same territory (layers): the
 * fullest one below its soft cap is filled first, so players meet each other; past that the emptiest one is used.
 */
import { randomUUID } from 'node:crypto';
import { territoryAt, WHOLE_WORLD } from '@shared/shardMap';
import type { Db } from './db.ts';
import { SHARD_DEAD_SECONDS, StoreError, type GameStore } from './gameStore.ts';

export interface ShardInfo {
  readonly id: string;
  readonly territory: string;
  readonly url: string;
}

export interface ShardLimits {
  readonly softCap: number;
  readonly hardCap: number;
}

export class ShardDirectory {
  private readonly instance = randomUUID();

  constructor(private readonly db: Db) {}

  /** Announces this process, replacing an earlier one with the same id. */
  async register(shard: ShardInfo, limits: ShardLimits): Promise<void> {
    await this.db.query(
      `insert into shards (id, territory, public_url, soft_cap, hard_cap, instance) values ($1, $2, $3, $4, $5, $6)
       on conflict (id) do update set territory = excluded.territory, public_url = excluded.public_url, players = 0,
         soft_cap = excluded.soft_cap, hard_cap = excluded.hard_cap, instance = excluded.instance, heartbeat_at = now()`,
      [shard.id, shard.territory, shard.url, limits.softCap, limits.hardCap, this.instance],
    );
    // Rows of processes that died long ago.
    await this.db.query(`delete from shards where heartbeat_at < now() - interval '1 day'`);
  }

  /** False when a newer process has taken this id over: this one must stop. */
  async heartbeat(shardId: string, players: number): Promise<boolean> {
    const r = await this.db.query('update shards set heartbeat_at = now(), players = $3 where id = $1 and instance = $2 returning id', [shardId, this.instance, players]);
    return r.rows.length > 0;
  }

  async unregister(shardId: string): Promise<void> {
    await this.db.query('delete from shards where id = $1 and instance = $2', [shardId, this.instance]);
  }

  /** The shard to send someone to who heads for `territory`; null when all are down or full. */
  async place(territory: string): Promise<ShardInfo | null> {
    const r = await this.db.query<{ id: string; territory: string; public_url: string }>(
      `select id, territory, public_url from shards
       where territory in ($1, $2) and heartbeat_at > now() - make_interval(secs => $3) and players < hard_cap
       order by (players < soft_cap) desc, case when players < soft_cap then -players else players end, id limit 1`,
      [territory, WHOLE_WORLD, SHARD_DEAD_SECONDS],
    );
    const s = r.rows[0];
    return s ? { id: s.id, territory: s.territory, url: s.public_url } : null;
  }

  private async alive(shardId: string): Promise<ShardInfo | null> {
    const r = await this.db.query<{ id: string; territory: string; public_url: string }>(
      'select id, territory, public_url from shards where id = $1 and heartbeat_at > now() - make_interval(secs => $2)',
      [shardId, SHARD_DEAD_SECONDS],
    );
    const s = r.rows[0];
    return s ? { id: s.id, territory: s.territory, url: s.public_url } : null;
  }

  /** Where a character should connect: where it already is or is heading, else the territory it was saved in. */
  async locate(store: GameStore, accountId: string, characterId: string): Promise<ShardInfo | null> {
    const c = await store.getCharacter(accountId, characterId);
    if (!c) throw new StoreError('not_found');
    const bound = c.transferTo ?? c.ownerShard;
    return (bound ? await this.alive(bound) : null) ?? (await this.place(territoryAt(c.x ?? 0, c.z ?? 0)));
  }
}
