/**
 * Durable game state (`apps/server/src/db/gameStore.ts`): accounts, characters, items and the append-only event log.
 *
 * Invariants kept by the database, not by callers:
 *   - an item row sits in exactly one place (bag / stash / ground), so moving it can never copy it;
 *   - only the shard holding a character's current `(owner_shard, epoch)` may write that character;
 *   - every mutation that could be re-sent carries an `opId`; a repeated `opId` changes nothing.
 *
 * Lock order inside a transaction: characters (by id), then items (by id).
 */
import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual, type ScryptOptions } from 'node:crypto';
import { ITEMS, type LootRoll } from '@shared/gameData';
import { isUniqueViolation, type Db, type Queryable } from './db.ts';

export type StoreErrorCode =
  | 'username_taken'
  | 'name_taken'
  | 'bad_credentials'
  | 'too_many_characters'
  | 'not_found'
  | 'character_busy'
  | 'ownership_lost'
  | 'items_changed'
  | 'quest_gone'
  | 'quest_log_full'
  | 'quest_duplicate'
  | 'quest_not_done'
  | 'not_enough_gold'
  | 'out_of_stock'
  | 'price_changed'
  | 'overloaded';

export class StoreError extends Error {
  constructor(
    readonly code: StoreErrorCode,
    message: string = code,
  ) {
    super(message);
  }
}

export type ItemLocation = 'bag' | 'stash' | 'ground';

export interface ItemStack {
  readonly id: string;
  readonly defId: string;
  readonly count: number;
  readonly loc: ItemLocation;
}

export interface GroundItem extends ItemStack {
  readonly sackId: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** Everything about a character the simulation needs and writes back. */
export interface CharacterState {
  level: number;
  exp: number;
  hp: number | null;
  mp: number | null;
  x: number | null;
  y: number | null;
  z: number | null;
  yaw: number;
}

export interface CharacterRecord extends CharacterState {
  readonly id: string;
  readonly accountId: string;
  readonly name: string;
  readonly epoch: number;
  readonly transferTo: string | null;
}

/** Proof that a shard currently owns a character. */
export interface Ownership {
  readonly characterId: string;
  readonly shardId: string;
  readonly epoch: number;
}

export interface LogEntry {
  readonly kind: string;
  readonly shard?: string;
  readonly worldTime?: number;
  readonly characterId?: string | null;
  readonly subjectId?: string | null;
  readonly data?: Record<string, unknown>;
}

export const MAX_CHARACTERS_PER_ACCOUNT = 5;
const SESSION_DAYS = 14;
/** A shard silent for this long is considered dead and its characters may be claimed by another one. */
export const SHARD_DEAD_SECONDS = 20;

// --------------------------------------------------------------------------- password hashing

const SCRYPT: ScryptOptions = { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
let hashing = 0;
const hashWaiters: Array<() => void> = [];

/** At most two hashes at once: each needs 32 MB and a libuv thread the database driver also relies on. */
async function scryptHash(password: string, salt: Buffer): Promise<Buffer> {
  if (hashWaiters.length >= 50) throw new StoreError('overloaded');
  if (hashing >= 2) await new Promise<void>((r) => hashWaiters.push(r));
  hashing++;
  try {
    return await new Promise<Buffer>((resolve, reject) =>
      scrypt(password.normalize('NFKC'), salt, 32, SCRYPT, (err, key) => (err ? reject(err) : resolve(key))),
    );
  } finally {
    hashing--;
    hashWaiters.shift()?.();
  }
}

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString('base64')}$${(await scryptHash(password, salt)).toString('base64')}`;
}

async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [, salt, key] = stored.split('$');
  const expected = Buffer.from(key, 'base64');
  return timingSafeEqual(await scryptHash(password, Buffer.from(salt, 'base64')), expected);
}

/** Compared against when the username is unknown, so response time does not reveal which names exist. */
const DUMMY_HASH = `scrypt$${Buffer.alloc(16).toString('base64')}$${Buffer.alloc(32).toString('base64')}`;

const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex');

// --------------------------------------------------------------------------- row mapping

interface CharacterRow {
  id: string;
  account_id: string;
  name: string;
  level: number;
  exp: string | number;
  hp: number | null;
  mp: number | null;
  x: number | null;
  y: number | null;
  z: number | null;
  yaw: number;
  epoch: string | number;
  transfer_to: string | null;
}

const CHARACTER_COLUMNS = 'id, account_id, name, level, exp, hp, mp, x, y, z, yaw, epoch, transfer_to';

function toCharacter(r: CharacterRow): CharacterRecord {
  return {
    id: r.id,
    accountId: r.account_id,
    name: r.name,
    level: r.level,
    exp: Number(r.exp),
    hp: r.hp,
    mp: r.mp,
    x: r.x,
    y: r.y,
    z: r.z,
    yaw: r.yaw,
    epoch: Number(r.epoch),
    transferTo: r.transfer_to,
  };
}

interface ItemRow {
  id: string;
  def_id: string;
  count: number;
  loc: ItemLocation;
  sack_id: string | null;
  x: number | null;
  y: number | null;
  z: number | null;
}

const toStack = (r: ItemRow): ItemStack => ({ id: r.id, defId: r.def_id, count: r.count, loc: r.loc });

const toGround = (r: ItemRow): GroundItem => ({ ...toStack(r), sackId: r.sack_id!, x: r.x!, y: r.y!, z: r.z! });

const maxStackOf = (defId: string): number => Math.max(1, ITEMS.get(defId)?.maxStack ?? 1);

/** Items the designers marked as never dropping on death. Unknown items drop like ordinary ones. */
const KEPT_ON_DEATH = [...ITEMS.values()].filter((i) => !i.dropsOnDeath).map((i) => i.id);

// --------------------------------------------------------------------------- store

export class GameStore {
  constructor(readonly db: Db) {}

  /** Claims `opId`; false when the operation was already applied by an earlier attempt. */
  async claimOp(q: Queryable, opId: string): Promise<boolean> {
    return (await q.query('insert into applied_ops (op_id) values ($1) on conflict do nothing returning op_id', [opId])).rows.length > 0;
  }

  async log(entry: LogEntry, q: Queryable = this.db): Promise<void> {
    await q.query(
      'insert into event_log (kind, shard, world_time, character_id, subject_id, data) values ($1, $2, $3, $4, $5, $6)',
      [entry.kind, entry.shard ?? null, entry.worldTime ?? null, entry.characterId ?? null, entry.subjectId ?? null, JSON.stringify(entry.data ?? {})],
    );
  }

  /** Creates upcoming log partitions and removes expired sessions / old idempotency keys. */
  async maintenance(): Promise<void> {
    await this.db.query(`select ensure_event_log_partition(now()), ensure_event_log_partition(now() + interval '1 month')`);
    await this.db.query('delete from account_sessions where expires_at < now()');
    await this.db.query(`delete from applied_ops where applied_at < now() - interval '7 days'`);
  }

  // ------------------------------------------------------------------------- accounts

  async register(username: string, password: string): Promise<string> {
    const hash = await hashPassword(password);
    try {
      const r = await this.db.query<{ id: string }>('insert into accounts (username, password_hash) values ($1, $2) returning id', [username, hash]);
      return r.rows[0].id;
    } catch (err) {
      if (isUniqueViolation(err)) throw new StoreError('username_taken');
      throw err;
    }
  }

  async login(username: string, password: string): Promise<{ accountId: string; token: string }> {
    const r = await this.db.query<{ id: string; password_hash: string }>('select id, password_hash from accounts where lower(username) = lower($1)', [username]);
    const row = r.rows[0];
    const ok = await verifyPassword(password, row?.password_hash ?? DUMMY_HASH);
    if (!row || !ok) throw new StoreError('bad_credentials');
    const token = randomBytes(32).toString('base64url');
    await this.db.query(`insert into account_sessions (token_hash, account_id, expires_at) values ($1, $2, now() + make_interval(days => $3))`, [
      hashToken(token),
      row.id,
      SESSION_DAYS,
    ]);
    return { accountId: row.id, token };
  }

  async logout(token: string): Promise<void> {
    await this.db.query('delete from account_sessions where token_hash = $1', [hashToken(token)]);
  }

  /** Account id behind a session token, or null when unknown or expired. */
  async authenticate(token: string): Promise<string | null> {
    const r = await this.db.query<{ account_id: string }>('select account_id from account_sessions where token_hash = $1 and expires_at > now()', [hashToken(token)]);
    return r.rows[0]?.account_id ?? null;
  }

  // ------------------------------------------------------------------------- characters

  async createCharacter(accountId: string, name: string, level = 1): Promise<CharacterRecord> {
    try {
      return await this.db.tx(async (q) => {
        // Serializes concurrent creations for one account so the limit cannot be raced past.
        await q.query('select 1 from accounts where id = $1 for update', [accountId]);
        const n = await q.query<{ n: string | number }>('select count(*) as n from characters where account_id = $1', [accountId]);
        if (Number(n.rows[0].n) >= MAX_CHARACTERS_PER_ACCOUNT) throw new StoreError('too_many_characters');
        const r = await q.query<CharacterRow>(`insert into characters (account_id, name, level) values ($1, $2, $3) returning ${CHARACTER_COLUMNS}`, [accountId, name, level]);
        const c = toCharacter(r.rows[0]);
        await this.log({ kind: 'character_created', characterId: c.id, data: { name } }, q);
        return c;
      });
    } catch (err) {
      if (isUniqueViolation(err)) throw new StoreError('name_taken');
      throw err;
    }
  }

  async listCharacters(accountId: string): Promise<CharacterRecord[]> {
    const r = await this.db.query<CharacterRow>(`select ${CHARACTER_COLUMNS} from characters where account_id = $1 order by created_at`, [accountId]);
    return r.rows.map(toCharacter);
  }

  /** One of the account's characters, or null when it does not exist or belongs to someone else. */
  async getCharacter(accountId: string, characterId: string): Promise<(CharacterRecord & { ownerShard: string | null }) | null> {
    const r = await this.db.query<CharacterRow & { owner_shard: string | null }>(
      `select ${CHARACTER_COLUMNS}, owner_shard from characters where id = $1 and account_id = $2`,
      [characterId, accountId],
    );
    return r.rows[0] ? { ...toCharacter(r.rows[0]), ownerShard: r.rows[0].owner_shard } : null;
  }

  /**
   * Takes ownership of a character for `shardId`, bumping its epoch so any previous owner can no longer write.
   * Refused while another live shard owns it, or while it is in transit to a different shard.
   */
  async claimCharacter(accountId: string, characterId: string, shardId: string): Promise<{ character: CharacterRecord; owner: Ownership }> {
    return this.db.tx(async (q) => {
      const cur = await q.query<{ owner_shard: string | null; transfer_to: string | null }>(
        'select owner_shard, transfer_to from characters where id = $1 and account_id = $2 for update',
        [characterId, accountId],
      );
      const row = cur.rows[0];
      if (!row) throw new StoreError('not_found');
      if (row.transfer_to && row.transfer_to !== shardId && (await this.isShardAlive(q, row.transfer_to))) {
        throw new StoreError('character_busy', `in transit to ${row.transfer_to}`);
      }
      if (row.owner_shard && row.owner_shard !== shardId && (await this.isShardAlive(q, row.owner_shard))) {
        throw new StoreError('character_busy', `owned by ${row.owner_shard}`);
      }
      const r = await q.query<CharacterRow>(
        `update characters set owner_shard = $2, epoch = epoch + 1, transfer_id = null, transfer_to = null, updated_at = now()
         where id = $1 returning ${CHARACTER_COLUMNS}`,
        [characterId, shardId],
      );
      const character = toCharacter(r.rows[0]);
      return { character, owner: { characterId, shardId, epoch: character.epoch } };
    });
  }

  protected async isShardAlive(q: Queryable, shardId: string): Promise<boolean> {
    const r = await q.query('select 1 from shards where id = $1 and heartbeat_at > now() - make_interval(secs => $2)', [shardId, SHARD_DEAD_SECONDS]);
    return r.rows.length > 0;
  }

  /** Writes simulation state. Throws `ownership_lost` when another shard has taken the character over. */
  async saveCharacter(owner: Ownership, s: CharacterState, q: Queryable = this.db): Promise<void> {
    const r = await q.query(
      `update characters set level = $4, exp = $5, hp = $6, mp = $7, x = $8, y = $9, z = $10, yaw = $11, updated_at = now()
       where id = $1 and owner_shard = $2 and epoch = $3 returning id`,
      [owner.characterId, owner.shardId, owner.epoch, s.level, s.exp, s.hp, s.mp, s.x, s.y, s.z, s.yaw],
    );
    if (r.rows.length === 0) throw new StoreError('ownership_lost');
  }

  /** Final save + release when a player leaves. */
  async releaseCharacter(owner: Ownership, s: CharacterState): Promise<void> {
    await this.db.tx(async (q) => {
      await this.saveCharacter(owner, s, q);
      await q.query('update characters set owner_shard = null where id = $1', [owner.characterId]);
    });
  }

  /**
   * Final save + hand-over to another shard. From here on nobody owns the character until `toShard` claims it.
   * Repeating it with the same `transferId` changes nothing.
   */
  async beginTransfer(owner: Ownership, transferId: string, toShard: string, s: CharacterState): Promise<void> {
    await this.db.tx(async (q) => {
      const cur = await q.query<{ epoch: string | number; transfer_id: string | null }>('select epoch, transfer_id from characters where id = $1 for update', [owner.characterId]);
      // Already written by an earlier attempt, and perhaps even claimed by the target since.
      if (cur.rows[0]?.transfer_id === transferId || Number(cur.rows[0]?.epoch) > owner.epoch) {
        const sent = await q.query(`select 1 from event_log where kind = 'transfer' and subject_id = $1`, [transferId]);
        if (sent.rows.length > 0) return;
      }
      await this.saveCharacter(owner, s, q);
      await q.query('update characters set owner_shard = null, transfer_id = $2, transfer_to = $3 where id = $1', [owner.characterId, transferId, toShard]);
      await this.log({ kind: 'transfer', shard: owner.shardId, characterId: owner.characterId, subjectId: transferId, data: { to: toShard, x: s.x, z: s.z } }, q);
    });
  }

  /** Locks the character row and proves `owner` is still current. */
  async lockOwned(q: Queryable, owner: Ownership): Promise<void> {
    const r = await q.query('select 1 from characters where id = $1 and owner_shard = $2 and epoch = $3 for update', [owner.characterId, owner.shardId, owner.epoch]);
    if (r.rows.length === 0) throw new StoreError('ownership_lost');
  }

  // ------------------------------------------------------------------------- items

  async listItems(characterId: string, q: Queryable = this.db): Promise<ItemStack[]> {
    const r = await q.query<ItemRow>('select id, def_id, count, loc, sack_id, x, y, z from items where character_id = $1 order by created_at, id', [characterId]);
    return r.rows.map(toStack);
  }

  async listGroundItems(bounds?: { minX: number; maxX: number; minZ: number; maxZ: number }): Promise<GroundItem[]> {
    const b = bounds ?? { minX: -1e9, maxX: 1e9, minZ: -1e9, maxZ: 1e9 };
    const r = await this.db.query<ItemRow>(
      `select id, def_id, count, loc, sack_id, x, y, z from items
       where sack_id is not null and x between $1 and $2 and z between $3 and $4 order by dropped_at, id`,
      [b.minX, b.maxX, b.minZ, b.maxZ],
    );
    return r.rows.map(toGround);
  }

  /** Puts `count` of a stackable item into a container, topping up existing stacks before opening new ones. */
  async depositStackable(q: Queryable, characterId: string, loc: 'bag' | 'stash', defId: string, count: number): Promise<void> {
    const max = maxStackOf(defId);
    let left = count;
    const open = await q.query<{ id: string; count: number }>(
      'select id, count from items where character_id = $1 and loc = $2 and def_id = $3 and count < $4 order by id for update',
      [characterId, loc, defId, max],
    );
    for (const s of open.rows) {
      if (left <= 0) return;
      const add = Math.min(left, max - s.count);
      await q.query('update items set count = count + $2 where id = $1', [s.id, add]);
      left -= add;
    }
    while (left > 0) {
      const n = Math.min(left, max);
      await q.query('insert into items (def_id, count, loc, character_id) values ($1, $2, $3, $4)', [defId, n, loc, characterId]);
      left -= n;
    }
  }

  /** Moves already-locked rows into a character's container, keeping the ID of unstackable items. */
  private async moveInto(q: Queryable, rows: readonly ItemRow[], characterId: string, loc: 'bag' | 'stash'): Promise<void> {
    for (const r of rows) {
      if (maxStackOf(r.def_id) === 1) {
        await q.query('update items set loc = $2, character_id = $3, sack_id = null, x = null, y = null, z = null, dropped_at = null where id = $1', [r.id, loc, characterId]);
      } else {
        await q.query('delete from items where id = $1', [r.id]);
        await this.depositStackable(q, characterId, loc, r.def_id, r.count);
      }
    }
  }

  /** Adds freshly rolled loot to the bag. Returns the full item list after the change. */
  async grantLoot(opId: string, owner: Ownership, loot: readonly LootRoll[], source: Record<string, unknown>): Promise<ItemStack[]> {
    return this.db.tx(async (q) => {
      if (await this.claimOp(q, opId)) {
        await this.lockOwned(q, owner);
        for (const l of loot) await this.depositStackable(q, owner.characterId, 'bag', l.item, l.count);
        await this.log({ kind: 'loot', shard: owner.shardId, characterId: owner.characterId, data: { ...source, loot } }, q);
      }
      return this.listItems(owner.characterId, q);
    });
  }

  /** GDD Ch.1: on death the whole bag drops at the spot, except items marked as never dropping. */
  async dropBagOnDeath(opId: string, owner: Ownership, at: { x: number; y: number; z: number }, cause: Record<string, unknown>): Promise<GroundItem[]> {
    return this.db.tx(async (q) => {
      if (await this.claimOp(q, opId)) {
        await this.lockOwned(q, owner);
        // The operation id doubles as the sack id, so a retry can find the sack it already dropped.
        const r = await q.query(
          `update items set loc = 'ground', character_id = null, sack_id = $2, x = $3, y = $4, z = $5, dropped_at = now()
           where character_id = $1 and loc = 'bag' and not (def_id = any($6::text[])) returning id`,
          [owner.characterId, opId, at.x, at.y, at.z, KEPT_ON_DEATH],
        );
        await this.log({ kind: 'death', shard: owner.shardId, characterId: owner.characterId, data: { ...at, ...cause, droppedStacks: r.rows.length } }, q);
      }
      const dropped = await q.query<ItemRow>('select id, def_id, count, loc, sack_id, x, y, z from items where sack_id = $1 order by id', [opId]);
      return dropped.rows.map(toGround);
    });
  }

  /**
   * Picks up a whole sack. Row locks make this safe when two players grab it at once:
   * the loser waits, finds nothing left and gets an empty `taken`.
   */
  async pickUpSack(opId: string, owner: Ownership, sackId: string): Promise<{ taken: LootRoll[]; items: ItemStack[] }> {
    return this.db.tx(async (q) => {
      let taken: LootRoll[] = [];
      if (await this.claimOp(q, opId)) {
        await this.lockOwned(q, owner);
        const r = await q.query<ItemRow>('select id, def_id, count, loc, sack_id, x, y, z from items where sack_id = $1 order by id for update', [sackId]);
        await this.moveInto(q, r.rows, owner.characterId, 'bag');
        taken = r.rows.map((i) => ({ item: i.def_id, count: i.count }));
        if (taken.length > 0) {
          await this.log({ kind: 'pickup', shard: owner.shardId, characterId: owner.characterId, subjectId: sackId, data: { taken } }, q);
        }
      }
      return { taken, items: await this.listItems(owner.characterId, q) };
    });
  }

  /** Locks the given rows and checks they are all still in `characterId`'s container. */
  private async lockItems(q: Queryable, characterId: string, loc: 'bag' | 'stash', itemIds: readonly string[]): Promise<ItemRow[]> {
    const ids = [...new Set(itemIds)];
    const r = await q.query<ItemRow>(
      'select id, def_id, count, loc, sack_id, x, y, z from items where id = any($1::uuid[]) and character_id = $2 and loc = $3 order by id for update',
      [ids, characterId, loc],
    );
    if (r.rows.length !== ids.length) throw new StoreError('items_changed');
    return r.rows;
  }

  async moveBetweenBagAndStash(opId: string, owner: Ownership, itemIds: readonly string[], to: 'bag' | 'stash'): Promise<ItemStack[]> {
    return this.db.tx(async (q) => {
      if (await this.claimOp(q, opId)) {
        await this.lockOwned(q, owner);
        await this.moveInto(q, await this.lockItems(q, owner.characterId, to === 'bag' ? 'stash' : 'bag', itemIds), owner.characterId, to);
      }
      return this.listItems(owner.characterId, q);
    });
  }

  /** Swaps two sets of bag items atomically. Either both sides change hands or nothing does. */
  async trade(
    opId: string,
    a: { owner: Ownership; itemIds: readonly string[] },
    b: { owner: Ownership; itemIds: readonly string[] },
  ): Promise<{ a: ItemStack[]; b: ItemStack[] }> {
    return this.db.tx(async (q) => {
      if (await this.claimOp(q, opId)) {
        const [first, second] = a.owner.characterId < b.owner.characterId ? [a, b] : [b, a];
        await this.lockOwned(q, first.owner);
        await this.lockOwned(q, second.owner);
        const fromFirst = await this.lockItems(q, first.owner.characterId, 'bag', first.itemIds);
        const fromSecond = await this.lockItems(q, second.owner.characterId, 'bag', second.itemIds);
        await this.moveInto(q, fromFirst, second.owner.characterId, 'bag');
        await this.moveInto(q, fromSecond, first.owner.characterId, 'bag');
        const describe = (rows: readonly ItemRow[]) => rows.map((r) => ({ item: r.def_id, count: r.count }));
        await this.log(
          {
            kind: 'trade',
            shard: a.owner.shardId,
            characterId: first.owner.characterId,
            subjectId: second.owner.characterId,
            data: { gave: describe(fromFirst), received: describe(fromSecond) },
          },
          q,
        );
      }
      return { a: await this.listItems(a.owner.characterId, q), b: await this.listItems(b.owner.characterId, q) };
    });
  }

  newOpId(): string {
    return randomUUID();
  }
}
