/**
 * Persistence QA (`npm run qa:db`): schema, accounts, ownership, item moves and duplication races.
 *
 * Uses `TEST_DATABASE_URL` when set (CI runs a real Postgres, where the races are truly concurrent);
 * otherwise an in-memory embedded Postgres. Never point it at a database you care about: it drops `public`.
 */
import assert from 'node:assert/strict';
import { ITEMS } from '../src/shared/gameData';
import { openDb } from '../src/server/db/db';
import { GameStore, StoreError, type CharacterState, type ItemStack, type Ownership } from '../src/server/db/gameStore';
import { migrate } from '../src/server/db/migrate';

const url = process.env.TEST_DATABASE_URL ?? 'pglite:memory';
const db = await openDb(url);
if (url.startsWith('postgres')) {
  const name = (await db.query<{ n: string }>('select current_database() as n')).rows[0].n;
  if (!/test/.test(name)) throw new Error(`Refusing to wipe database "${name}": its name must contain "test"`);
  await db.script('drop schema public cascade; create schema public;');
}

let passed = 0;
async function test(name: string, fn: () => Promise<void>): Promise<void> {
  await fn();
  passed++;
  console.log(`  ok  ${name}`);
}
const code = (c: string) => (err: unknown) => err instanceof StoreError && err.code === c;

const store = new GameStore(db);
const STATE: CharacterState = { level: 3, exp: 17, hp: 80, mp: 20, x: 650, y: 4, z: 640, yaw: 1 };
const stackable = [...ITEMS.values()].find((i) => i.maxStack > 1 && i.dropsOnDeath)!;
const kept = [...ITEMS.values()].find((i) => !i.dropsOnDeath)!;

let n = 0;
async function newPlayer(shard = 'hub'): Promise<{ accountId: string; owner: Ownership }> {
  const id = ++n;
  const accountId = await store.register(`user_${id}`, 'mat khau dai');
  const c = await store.createCharacter(accountId, `Nhân Vật ${id}`);
  const { owner } = await store.claimCharacter(accountId, c.id, shard);
  return { accountId, owner };
}
const total = (items: readonly ItemStack[], defId: string) => items.filter((i) => i.defId === defId).reduce((s, i) => s + i.count, 0);
async function worldTotal(defId: string): Promise<number> {
  return Number((await db.query<{ n: string }>('select coalesce(sum(count), 0) as n from items where def_id = $1', [defId])).rows[0].n);
}

console.log(`Persistence QA on ${url.startsWith('postgres') ? 'Postgres' : 'embedded Postgres'}`);

await test('Migrations run once, even when two processes start together', async () => {
  const runs = await Promise.all([migrate(db), migrate(db)]);
  assert.ok(runs.flat().length >= 1);
  assert.equal(new Set(runs.flat()).size, runs.flat().length, 'no migration ran twice');
  assert.deepEqual(await migrate(db), []);
  await store.maintenance();
});

await test('Accounts: unique names, hashed passwords and tokens, wrong password rejected', async () => {
  await store.register('Alice', 'correct horse');
  await assert.rejects(store.register('alice', 'whatever1'), code('username_taken'));
  await assert.rejects(store.login('alice', 'wrong horse'), code('bad_credentials'));
  await assert.rejects(store.login('nobody', 'wrong horse'), code('bad_credentials'));
  const { accountId, token } = await store.login('ALICE', 'correct horse');
  assert.equal(await store.authenticate(token), accountId);
  assert.equal(await store.authenticate(`${token}x`), null);
  const dump = JSON.stringify([(await db.query('select * from accounts')).rows, (await db.query('select * from account_sessions')).rows]);
  assert.ok(!dump.includes('correct horse') && !dump.includes(token), 'no plaintext secret at rest');
  await store.logout(token);
  assert.equal(await store.authenticate(token), null);
});

await test('Characters: account limit holds under concurrent creation, others cannot claim them', async () => {
  const a = await store.register('limit_test', 'mat khau dai');
  const made = await Promise.allSettled(Array.from({ length: 8 }, (_, i) => store.createCharacter(a, `Giới Hạn ${i}`)));
  assert.equal(made.filter((r) => r.status === 'fulfilled').length, 5);
  const b = await store.register('limit_test2', 'mat khau dai');
  const [mine] = await store.listCharacters(a);
  await assert.rejects(store.claimCharacter(b, mine.id, 'hub'), code('not_found'));
  await assert.rejects(store.createCharacter(b, mine.name.toUpperCase()), code('name_taken'));
});

await test('Ownership: only the latest claim may write, a live foreign shard cannot be robbed', async () => {
  const { accountId, owner } = await newPlayer('hub');
  await store.saveCharacter(owner, STATE);
  const again = await store.claimCharacter(accountId, owner.characterId, 'hub');
  assert.equal(again.character.x, STATE.x);
  assert.equal(again.character.exp, STATE.exp);
  await assert.rejects(store.saveCharacter(owner, STATE), code('ownership_lost'));
  await assert.rejects(store.grantLoot(store.newOpId(), owner, [{ item: stackable.id, count: 1 }], {}), code('ownership_lost'));

  await db.query(`insert into shards (id, territory, public_url, soft_cap, hard_cap) values ('hub', 'hub', 'ws://x', 80, 100)`);
  await assert.rejects(store.claimCharacter(accountId, owner.characterId, 'east'), code('character_busy'));
  await db.query(`update shards set heartbeat_at = now() - interval '1 minute' where id = 'hub'`);
  assert.equal((await store.claimCharacter(accountId, owner.characterId, 'east')).owner.shardId, 'east');
  await db.query('delete from shards');
});

await test('Loot stacks up to maxStack and a re-sent operation is applied once', async () => {
  const { owner } = await newPlayer();
  const op = store.newOpId();
  const loot = [{ item: stackable.id, count: stackable.maxStack + 3 }];
  await store.grantLoot(op, owner, loot, { monster: 'x' });
  const items = await store.grantLoot(op, owner, loot, { monster: 'x' });
  assert.equal(total(items, stackable.id), stackable.maxStack + 3);
  assert.deepEqual(items.map((i) => i.count).sort((a, b) => a - b), [3, stackable.maxStack]);
  const more = await store.grantLoot(store.newOpId(), owner, [{ item: stackable.id, count: 2 }], {});
  assert.deepEqual(more.map((i) => i.count).sort((a, b) => a - b), [5, stackable.maxStack]);
});

await test('Death drops the bag but not the stash or bound items', async () => {
  const { owner } = await newPlayer();
  let items = await store.grantLoot(store.newOpId(), owner, [{ item: stackable.id, count: 9 }, { item: kept.id, count: 1 }], {});
  await store.moveBetweenBagAndStash(store.newOpId(), owner, [items.find((i) => i.defId === stackable.id)!.id], 'stash');
  await store.grantLoot(store.newOpId(), owner, [{ item: stackable.id, count: 4 }], {});
  const op = store.newOpId();
  const sack = await store.dropBagOnDeath(op, owner, { x: 1, y: 2, z: 3 }, { cause: 'monster' });
  assert.deepEqual(sack.map((s) => [s.defId, s.count]), [[stackable.id, 4]]);
  assert.deepEqual(await store.dropBagOnDeath(op, owner, { x: 1, y: 2, z: 3 }, {}), sack, 'retry returns the same sack');
  items = await store.listItems(owner.characterId);
  assert.deepEqual(items.map((i) => [i.defId, i.count, i.loc]).sort(), [[kept.id, 1, 'bag'], [stackable.id, 9, 'stash']].sort());
});

await test('100 sacks each grabbed by two players at once: exactly one gets it, nothing is copied', async () => {
  const [victim, a, b] = [await newPlayer(), await newPlayer(), await newPlayer()];
  const before = await worldTotal(stackable.id);
  let bothEmpty = 0;
  for (let i = 0; i < 100; i++) {
    await store.grantLoot(store.newOpId(), victim.owner, [{ item: stackable.id, count: 3 }], {});
    const sackId = store.newOpId();
    await store.dropBagOnDeath(sackId, victim.owner, { x: 0, y: 0, z: 0 }, {});
    const [ra, rb] = await Promise.all([store.pickUpSack(store.newOpId(), a.owner, sackId), store.pickUpSack(store.newOpId(), b.owner, sackId)]);
    assert.ok(ra.taken.length === 0 || rb.taken.length === 0, 'never both');
    if (ra.taken.length + rb.taken.length === 0) bothEmpty++;
  }
  assert.equal(bothEmpty, 0);
  const got = total(await store.listItems(a.owner.characterId), stackable.id) + total(await store.listItems(b.owner.characterId), stackable.id);
  assert.equal(got, 300);
  assert.equal(await worldTotal(stackable.id), before + 300);
});

await test('Trade is all-or-nothing and conflicting trades cannot spend an item twice', async () => {
  const [a, b, c] = [await newPlayer(), await newPlayer(), await newPlayer()];
  const [ia] = await store.grantLoot(store.newOpId(), a.owner, [{ item: stackable.id, count: 7 }], {});
  const [ib] = await store.grantLoot(store.newOpId(), b.owner, [{ item: kept.id, count: 1 }], {});
  const before = await worldTotal(stackable.id);
  const r = await Promise.allSettled([
    store.trade(store.newOpId(), { owner: a.owner, itemIds: [ia.id] }, { owner: b.owner, itemIds: [ib.id] }),
    store.trade(store.newOpId(), { owner: a.owner, itemIds: [ia.id] }, { owner: c.owner, itemIds: [] }),
    store.moveBetweenBagAndStash(store.newOpId(), a.owner, [ia.id], 'stash'),
  ]);
  assert.equal(r.filter((x) => x.status === 'fulfilled').length, 1, 'exactly one operation wins the item');
  assert.ok(r.filter((x) => x.status === 'rejected').every((x) => code('items_changed')((x as PromiseRejectedResult).reason)));
  assert.equal(await worldTotal(stackable.id), before);
  await assert.rejects(store.trade(store.newOpId(), { owner: b.owner, itemIds: [store.newOpId()] }, { owner: c.owner, itemIds: [] }), code('items_changed'));
});

await test('Event log is append-only and lands in a monthly partition', async () => {
  await store.log({ kind: 'qa_probe', data: { ok: true } });
  await assert.rejects(db.query(`update event_log set kind = 'x' where kind = 'qa_probe'`), /append-only/);
  await assert.rejects(db.query(`delete from event_log where kind = 'qa_probe'`), /append-only/);
  const r = await db.query<{ part: string }>(`select tableoid::regclass::text as part from event_log where kind = 'qa_probe'`);
  assert.match(r.rows[0].part, /^event_log_\d{4}_\d{2}$/);
});

console.log(`\n${passed} persistence checks passed.`);
await db.close();
