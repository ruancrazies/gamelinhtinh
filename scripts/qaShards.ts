/**
 * Several shards QA (`npm run qa:shards`): placement, ferries, walking across the border, and 1,000 hand-overs
 * with nothing lost, nothing copied and nobody in two worlds. `--transfers=N` changes the number.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { App } from '../src/server/app.ts';
import type { BotClient } from '../src/server/botClient.ts';
import { openDb, type Db } from '../src/server/db/db.ts';
import { GameStore } from '../src/server/db/gameStore.ts';
import { migrate } from '../src/server/db/migrate.ts';
import { ShardDirectory } from '../src/server/db/shardDirectory.ts';
import type { PlayerEntry } from '../src/server/host.ts';
import { distanceOutside, ferryAt, territoryAt } from '../src/shared/shardMap.ts';
import { api, connect, IDLE, newCharacter, sleep, startServer, suite, testDatabase, until, yawTo, type Login } from './lib/onlineHarness.ts';

const { test, done } = suite('Several shards QA');
const TRANSFERS = Number(process.argv.find((a) => a.startsWith('--transfers='))?.slice(12)) || 1000;
const HUB_DOCK = { x: 122, z: 7 };
const EAST_DOCK = { x: 17702, z: -55 };

const database = await testDatabase();
/** One database for every shard, as in production. */
const db: Db = await openDb(database.url);
await migrate(db);

const twoShards = async (config = {}): Promise<[App, App]> => {
  await db.query('delete from shards');
  return [
    await startServer(db, { shardId: 'hub-1', territory: 'hub', ...config }),
    await startServer(db, { shardId: 'east-1', territory: 'east', ...config }),
  ];
};

interface Traveler {
  readonly login: Login;
  bot: BotClient;
  entry: PlayerEntry;
  app: App;
}

/** Goes through the front door: asks any shard where the character lives and connects there. */
async function enterWorld(apps: readonly App[], login: Login): Promise<Traveler> {
  const res = await api(apps[0], 'POST', '/api/enter', { characterId: login.characterId }, { authorization: `Bearer ${login.token}` });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const app = apps.find((a) => a.server.config.shardId === res.body.shardId)!;
  return { login, app, ...(await connect(app, { login })) };
}

/** Waits for the hand-over and follows it. */
async function follow(apps: readonly App[], t: Traveler): Promise<void> {
  await until('the transfer notice', () => t.bot.eventsOf('transfer').length > 0);
  const { url } = t.bot.eventsOf('transfer')[0];
  t.bot.disconnect();
  t.app = apps.find((a) => url === `ws://${a.host}:${a.port}`)!;
  Object.assign(t, await connect(t.app, { login: t.login }));
}

await test('The map: territories, border depth and ferry stops', () => {
  assert.equal(territoryAt(0, 7), 'hub');
  assert.equal(territoryAt(EAST_DOCK.x, EAST_DOCK.z), 'east');
  assert.equal(distanceOutside('hub', 11_990, 0), 0);
  assert.equal(distanceOutside('hub', 12_020, 0), 20);
  assert.equal(distanceOutside('east', 11_980, 0), 20);
  assert.equal(distanceOutside('*', 12_020, 0), 0);
  const out = ferryAt(HUB_DOCK.x, HUB_DOCK.z)!;
  assert.equal(territoryAt(out.to.arrive.x, out.to.arrive.z), 'east');
  assert.equal(territoryAt(ferryAt(EAST_DOCK.x, EAST_DOCK.z)!.to.arrive.x, 7), 'hub');
  assert.equal(ferryAt(0, 0), null);
});

await test('Placement fills one layer first, overflows to the emptiest, and skips full and dead shards', async () => {
  await db.query('delete from shards');
  const dir = new ShardDirectory(db);
  const add = (id: string, players: number, territory = 'hub') =>
    dir.register({ id, territory, url: `ws://${id}` }, { softCap: 10, hardCap: 20 }).then(() => dir.heartbeat(id, players));
  await add('a', 3);
  await add('b', 7);
  await add('c', 12);
  await add('e', 0, 'east');
  const where = async (t: string) => (await dir.place(t))?.id ?? null;
  assert.equal(await where('hub'), 'b');
  await dir.heartbeat('b', 10);
  assert.equal(await where('hub'), 'a');
  await dir.heartbeat('a', 15);
  assert.equal(await where('hub'), 'b', 'all above the soft cap: the emptiest');
  for (const id of ['a', 'b', 'c']) await dir.heartbeat(id, 20);
  assert.equal(await where('hub'), null, 'a full world refuses instead of overfilling');
  assert.equal(await where('east'), 'e');
  await db.query(`update shards set heartbeat_at = now() - interval '1 minute' where id = 'e'`);
  assert.equal(await where('east'), null);
  // A second process under the same id takes over; the first finds out at its next heartbeat.
  await new ShardDirectory(db).register({ id: 'a', territory: 'hub', url: 'ws://new' }, { softCap: 10, hardCap: 20 });
  assert.equal(await dir.heartbeat('a', 1), false);
  await dir.unregister('a');
  assert.equal((await dir.place('hub'))?.url, 'ws://new', 'the old process cannot remove the new one');
  await db.query('delete from shards');
});

await test('A hand-over written twice, even after the target claimed it, happens once', async () => {
  const store = new GameStore(db);
  const name = `qa_${randomUUID().slice(0, 8)}`;
  const accountId = await store.register(name, 'password-1');
  const c = await store.createCharacter(accountId, name);
  await new ShardDirectory(db).register({ id: 'x', territory: 'hub', url: 'ws://x' }, { softCap: 1, hardCap: 1 });
  await new ShardDirectory(db).register({ id: 'y', territory: 'east', url: 'ws://y' }, { softCap: 1, hardCap: 1 });
  const { owner } = await store.claimCharacter(accountId, c.id, 'x');
  const state = { level: 4, exp: 7, hp: 50, mp: 5, x: 17_000, y: 1, z: 2, yaw: 0 };
  const id = randomUUID();
  await store.beginTransfer(owner, id, 'y', state);
  await store.beginTransfer(owner, id, 'y', state);
  await assert.rejects(store.claimCharacter(accountId, c.id, 'x'), /in transit/);
  await assert.rejects(store.saveCharacter(owner, state), /ownership_lost/);
  const there = await store.claimCharacter(accountId, c.id, 'y');
  assert.equal(there.character.x, 17_000);
  await store.beginTransfer(owner, id, 'y', state);
  await store.saveCharacter(there.owner, { ...state, level: 5 });
  await assert.rejects(store.beginTransfer(owner, randomUUID(), 'y', state), /ownership_lost/);
  assert.equal((await store.getCharacter(accountId, c.id))!.level, 5);
  // The target died before anyone arrived: the character is not stuck.
  await store.beginTransfer(there.owner, randomUUID(), 'x', state);
  await db.query(`update shards set heartbeat_at = now() - interval '1 minute' where id = 'x'`);
  assert.equal((await new ShardDirectory(db).locate(store, accountId, c.id))!.id, 'y');
  await store.claimCharacter(accountId, c.id, 'y');
});

await test('Ferry and border: same character, items and wounds on the other side; /api/enter knows where', async () => {
  const apps = await twoShards();
  try {
    const login = await newCharacter(apps[0], `Khách ${process.pid}`);
    const t = await enterWorld(apps, login);
    assert.equal(t.app, apps[0]);
    t.bot.act({ kind: 'ferry' });
    await until('refused away from the dock', () => t.bot.eventsOf('error').some((e) => /bến phà/.test(e.message)));
    t.app.server.inventory.grantLoot(t.entry, [{ item: 'gel_chat_nhon', count: 7 }], 'event', {});
    t.entry.sim.spawnAt(HUB_DOCK.x, HUB_DOCK.z, 0);
    t.entry.sim.vitals.hp = 321;
    t.bot.act({ kind: 'ferry' });
    await follow(apps, t);
    assert.equal(t.app, apps[1]);
    assert.ok(Math.hypot(t.entry.sim.x - EAST_DOCK.x, t.entry.sim.z - EAST_DOCK.z) < 2);
    assert.ok(Math.abs(t.entry.sim.vitals.hp - 321) < 40, `HP ${t.entry.sim.vitals.hp}`);
    await until('the bag', () => t.bot.eventsOf('inventory').some((e) => e.items.some((i) => i.count === 7)));
    assert.equal(apps[0].server.playerCount, 0);

    // Dying in the east wakes up in the east, not in Hub City.
    assert.equal(territoryAt(t.entry.sim.respawn.x, t.entry.sim.respawn.z), 'east');

    // Walk west across the border.
    t.entry.sim.spawnAt(12_004, 500, 0);
    const walk = setInterval(() => t.bot.sendInput({ ...IDLE, moveZ: -1, sprint: true, camYaw: yawTo({ x: 1, z: 0 }, { x: 0, z: 0 }) }), 33);
    await until('the border', () => t.bot.eventsOf('transfer').length > 0, 20_000);
    clearInterval(walk);
    await follow(apps, t);
    assert.equal(t.app, apps[0]);
    assert.ok(t.entry.sim.x < 12_000 - 14 && t.entry.sim.x > 11_950, `x = ${t.entry.sim.x}`);

    t.entry.sim.spawnAt(12_000 + 40, 500, 0);
    await follow(apps, t);
    await t.bot.leave();
    await until('gone', () => apps[1].server.playerCount === 0);
    await apps[1].server.queue.drain();
    const back = await enterWorld(apps, login);
    assert.equal(back.app, apps[1], 'logging in again leads to the shard of the last position');
    back.bot.disconnect();
  } finally {
    for (const a of apps) await a.stop();
  }
});

await test('When the other side is closed, players stay where they are', async () => {
  const hub = await startServer(db, { shardId: 'hub-1', territory: 'hub' });
  try {
    const t = await enterWorld([hub], await newCharacter(hub, `Chờ ${process.pid}`));
    t.entry.sim.spawnAt(HUB_DOCK.x, HUB_DOCK.z, 0);
    t.bot.act({ kind: 'ferry' });
    await until('told so', () => t.bot.eventsOf('notice').some((e) => /chưa mở/.test(e.text)));
    assert.equal(hub.server.players.get(t.entry.id), t.entry);
    t.bot.disconnect();
  } finally {
    await hub.stop();
  }
});

await test(`${TRANSFERS} hand-overs lose nothing, copy nothing and never show a character in two worlds`, async () => {
  const apps = await twoShards({ maxActionsPerSecond: 1000, maxActionBurst: 1000 });
  const bots = 20;
  const directory = new ShardDirectory(db);
  try {
    const travelers: Traveler[] = [];
    for (let i = 0; i < bots; i++) travelers.push(await enterWorld(apps, await newCharacter(apps[0], `Lữ ${process.pid} ${i}`)));
    const granted = new Map(travelers.map((t) => [t.login.characterId, 0]));

    let doubles = 0;
    const watch = setInterval(() => {
      const seen = new Set<string>();
      for (const a of apps) {
        for (const p of a.server.players.values()) {
          if (seen.has(p.owner!.characterId)) doubles++;
          seen.add(p.owner!.characterId);
        }
      }
    }, 1);

    let left = TRANSFERS;
    let retries = 0;
    const startedAt = performance.now();
    await Promise.all(
      travelers.map(async (t, n) => {
        for (let round = 0; left > 0; round++) {
          left--;
          const from = t.app;
          const dock = from === apps[0] ? HUB_DOCK : EAST_DOCK;
          t.entry.sim.spawnAt(dock.x, dock.z, 0);
          // Loot written right before leaving must arrive too.
          from.server.inventory.grantLoot(t.entry, [{ item: 'gel_chat_nhon', count: 1 }], 'event', { round });
          granted.set(t.login.characterId, granted.get(t.login.characterId)! + 1);
          t.bot.act({ kind: 'ferry' });
          if (round % 3 === 0) t.bot.act({ kind: 'ferry' });
          if ((round + n) % 7 === 0) {
            // The client dies on the way and comes back through the front door.
            await until('left the shard', () => from.server.players.get(t.entry.id) !== t.entry);
            t.bot.disconnect();
            for (let attempt = 0; ; attempt++) {
              try {
                // Straight from the directory: twenty players behind one address would trip the HTTP rate limit.
                const store = from.server.store!;
                const shard = await directory.locate(store, (await store.authenticate(t.login.token))!, t.login.characterId);
                t.app = apps.find((x) => x.server.config.shardId === shard!.id)!;
                Object.assign(t, await connect(t.app, { login: t.login }));
                break;
              } catch (err) {
                if (attempt > 50) throw err;
                retries++;
                await sleep(20);
              }
            }
          } else await follow(apps, t);
          assert.notEqual(t.app, from);
        }
      }),
    );
    const seconds = (performance.now() - startedAt) / 1000;
    clearInterval(watch);
    for (const a of apps) await a.server.queue.drain();

    assert.equal(doubles, 0, 'nobody was in two worlds');
    const stacks = await db.query<{ character_id: string; n: string | number }>(`select character_id, sum(count) as n from items where def_id = 'gel_chat_nhon' and character_id = any($1::uuid[]) group by character_id`, [[...granted.keys()]]);
    for (const s of stacks.rows) assert.equal(Number(s.n), granted.get(s.character_id), 'every item arrived exactly once');
    assert.equal(stacks.rows.length, bots);
    const logged = await db.query<{ n: string | number }>(`select count(*) as n from event_log where kind = 'transfer' and character_id = any($1::uuid[])`, [[...granted.keys()]]);
    assert.equal(Number(logged.rows[0].n), TRANSFERS);
    assert.equal(apps[0].server.queue.failures + apps[1].server.queue.failures, 0);
    console.log(`      ${TRANSFERS} hand-overs by ${bots} players in ${seconds.toFixed(1)} s, ${retries} retries at the front door`);
    for (const t of travelers) t.bot.disconnect();
  } finally {
    for (const a of apps) await a.stop();
  }
});

await db.close();
database.cleanUp();
done();
process.exit(0);
