/**
 * Accounts, saving and reconnecting over real sockets (`npm run qa:online`, first half).
 * Done criteria of stage 3: a restart loses nothing, and two clients grabbing one sack never copy it.
 */
import assert from 'node:assert/strict';
import { ITEMS } from '../../../packages/shared/src/gameData.ts';
import type { App } from '../src/app.ts';
import { api, connect, newCharacter, sleep, startServer, suite, testDatabase, until } from './lib/onlineHarness.ts';

const { test, done } = suite('Online persistence QA');
const db = await testDatabase();
const stackable = [...ITEMS.values()].find((i) => i.maxStack > 1 && i.dropsOnDeath)!;
const gear = [...ITEMS.values()].find((i) => i.maxStack === 1 && i.dropsOnDeath);
const WILD = { x: 0, z: 330 };
const SAFE = { x: 0, z: 7 };

const itemSum = async (app: App, defId: string): Promise<number> =>
  Number((await app.db!.query<{ n: string }>('select coalesce(sum(count), 0) as n from items where def_id = $1', [defId])).rows[0].n);

let app = await startServer(db.url);

await test('HTTP accounts: register, login, character rules, wrong password, foreign origin', async () => {
  const reg = await api(app, 'POST', '/api/register', { username: 'player.one', password: 'mat khau rat dai' });
  assert.equal(reg.status, 200);
  const auth = { authorization: `Bearer ${reg.body.token}` };
  assert.equal((await api(app, 'POST', '/api/register', { username: 'Player.One', password: 'mat khau rat dai' })).status, 409);
  assert.equal((await api(app, 'POST', '/api/register', { username: 'a b', password: 'mat khau rat dai' })).body.error, 'invalid_username');
  assert.equal((await api(app, 'POST', '/api/register', { username: 'short', password: '123' })).body.error, 'invalid_password');
  assert.equal((await api(app, 'POST', '/api/login', { username: 'player.one', password: 'sai mat khau' })).status, 401);

  const made = await api(app, 'POST', '/api/characters', { name: '  Nguyễn   Ánh ' }, auth);
  assert.equal(made.body.character.name, 'Nguyễn Ánh');
  assert.equal((await api(app, 'POST', '/api/characters', { name: '<b>x</b>' }, auth)).body.error, 'invalid_name');
  assert.equal((await api(app, 'POST', '/api/characters', { name: 'Ai Đó' })).status, 401);
  const list = await api(app, 'GET', '/api/characters', undefined, auth);
  assert.deepEqual(list.body.characters.map((c: { name: string }) => c.name), ['Nguyễn Ánh']);

  assert.equal((await api(app, 'GET', '/api/characters', undefined, { ...auth, origin: 'https://evil.example' })).status, 403);
  assert.equal((await api(app, 'GET', '/__proto__')).status, 404);
  assert.equal((await api(app, 'GET', '/readyz')).status, 200);
  assert.match((await api(app, 'GET', '/metrics')).body, /game_tick_p99_ms\{shard="hub"\}/);
  await api(app, 'POST', '/api/logout', undefined, auth);
  assert.equal((await api(app, 'GET', '/api/characters', undefined, auth)).status, 401);
});

await test('HTTP password endpoints are rate limited per address', async () => {
  const statuses: number[] = [];
  for (let i = 0; i < 12; i++) statuses.push((await api(app, 'POST', '/api/login', { username: 'nobody', password: 'x' })).status);
  assert.ok(statuses.includes(429), statuses.join(','));
});

await test('Joining needs a valid token and your own character; guests can be turned off', async () => {
  const a = await newCharacter(app, 'Chủ Nhân');
  const b = await newCharacter(app, 'Kẻ Trộm');
  await assert.rejects(connect(app, { login: { token: 'x'.repeat(43), characterId: a.characterId } }), /auth_failed/);
  await assert.rejects(connect(app, { login: { token: b.token, characterId: a.characterId } }), /auth_failed/);
  await assert.rejects(connect(app, { login: { token: b.token, characterId: 'not-a-uuid' } }), /auth_failed/);
  const mine = await connect(app, { login: a });
  // Present in the world now: the path that skips the database claim must check ownership too.
  await assert.rejects(connect(app, { login: { token: b.token, characterId: a.characterId } }), /auth_failed/);
  await mine.bot.leave();
  const closed = await startServer(null, { allowGuests: false });
  await assert.rejects(connect(closed), /auth_required/);
  await closed.stop();
});

const hero = await newCharacter(app, 'Anh Hùng');

await test('Restarting the server loses nothing: level, EXP, position, HP, mana and items', async () => {
  const { bot, entry } = await connect(app, { login: hero });
  entry.sim.spawnAt(30, 340, 1);
  entry.sim.gainExperience(5000);
  entry.sim.vitals.hp = 71;
  entry.sim.caster.mana = 13;
  entry.sim.caster.setContext('pvp');
  app.server.inventory.grantLoot(entry, [{ item: stackable.id, count: stackable.maxStack + 2 }, ...(gear ? [{ item: gear.id, count: 1 }] : [])], 'event', {});
  await until('loot stored', () => bot.eventsOf('lootGained').length === 1);
  const items = bot.eventsOf('inventory').at(-1)!.items;
  const { level, exp } = entry.sim.progress;
  assert.ok(level > 1);
  await app.stop();
  assert.equal(bot.closed?.code ?? 1001, 1001);

  app = await startServer(db.url);
  const back = await connect(app, { login: hero });
  assert.equal(back.entry.sim.progress.level, level);
  assert.equal(back.entry.sim.progress.exp, exp);
  assert.ok(Math.abs(back.entry.sim.x - 30) < 0.01 && Math.abs(back.entry.sim.z - 340) < 0.01);
  assert.ok(Math.abs(back.entry.sim.vitals.hp - 71) < 1.5, `hp ${back.entry.sim.vitals.hp}`);
  assert.ok(back.entry.sim.caster.mana >= 13 && back.entry.sim.caster.mana < 20, `mana ${back.entry.sim.caster.mana}`);
  await until('inventory resent', () => back.bot.eventsOf('inventory').length > 0);
  assert.deepEqual(back.bot.eventsOf('inventory')[0].items, items);
  await back.bot.leave();
});

await test('A crash keeps items and level-ups at once and other progress up to the last autosave', async () => {
  const { bot, entry } = await connect(app, { login: hero });
  const before = await itemSum(app, stackable.id);
  app.server.inventory.grantLoot(entry, [{ item: stackable.id, count: 3 }], 'event', {});
  await until('loot stored', () => bot.eventsOf('lootGained').length === 1);
  entry.sim.gainExperience(7);
  const exp = entry.sim.progress.exp;
  await sleep(app.server.config.autosaveSeconds * 1000 + 700);
  await app.server.crash();
  await app.stop();
  app = await startServer(db.url);
  assert.equal(await itemSum(app, stackable.id), before + 3);
  // The dead process still owns the character on paper; the same shard may claim it back at once.
  const back = await connect(app, { login: hero });
  assert.equal(back.entry.sim.progress.exp, exp);
  await back.bot.leave();
});

await test('A dropped connection leaves the character in the world and a reconnect resumes it', async () => {
  const other = await connect(app, { name: 'Người xem' });
  const { bot, entry } = await connect(app, { login: hero });
  other.entry.sim.spawnAt(entry.sim.x + 5, entry.sim.z, 0);
  await until('seen', () => other.bot.latestSnapshot?.players.some((p) => p.id === entry.id) ?? false);
  bot.disconnect();
  await until('offline', () => !entry.online);
  await sleep(300);
  assert.ok(other.bot.latestSnapshot!.players.some((p) => p.id === entry.id), 'still visible while disconnected');
  const back = await connect(app, { login: hero });
  assert.equal(back.entry, entry);
  assert.equal(back.bot.playerId, entry.id);

  const second = await connect(app, { login: hero });
  await until('old connection closed', () => back.bot.closed !== null);
  assert.equal(back.bot.closed!.code, 4001);
  assert.equal(second.entry, entry);
  assert.equal(app.server.players.size, 2);
  await second.bot.leave();
  await other.bot.leave();
});

await test('Ten simultaneous joins of one character end with one player in the world', async () => {
  const joins = await Promise.allSettled(Array.from({ length: 10 }, () => connect(app, { login: hero })));
  assert.ok(joins.some((j) => j.status === 'fulfilled'));
  await sleep(200);
  assert.equal(app.server.players.size, 1);
  const [entry] = app.server.players.values();
  app.server.inventory.grantLoot(entry, [{ item: stackable.id, count: 1 }], 'event', {});
  await app.server.queue.drain();
  assert.equal(app.server.players.size, 1, 'the survivor still owns the character');
  for (const j of joins) if (j.status === 'fulfilled') j.value.bot.disconnect();
  await until('gone', () => app.server.players.size === 0, 15000);
});

await test('Death drops a sack that survives a restart; two clients grab it, one gets it', async () => {
  const victim = await connect(app, { login: hero });
  const before = await itemSum(app, stackable.id);
  assert.ok(before > 0);
  victim.entry.sim.spawnAt(WILD.x, WILD.z, 0);
  victim.entry.sim.vitals.hp = 1;
  victim.entry.sim.receiveHit(9999, 1, 0);
  // Killed outside a tick, so report it the way the simulation would.
  app.server.inventory.dropOnDeath(victim.entry, { x: WILD.x, y: victim.entry.sim.y, z: WILD.z }, { killer: 'qa' });
  await until('sack on the ground', () => app.server.inventory.sackCount === 1);
  await until('bag emptied', () => victim.bot.eventsOf('inventory').at(-1)?.items.every((i) => i.loc !== 'bag') ?? false);
  await victim.bot.leave();
  await app.stop();
  app = await startServer(db.url);
  assert.equal(app.server.inventory.sackCount, 1);

  const grabbers = [await connect(app, { login: await newCharacter(app, 'Nhặt Một') }), await connect(app, { login: await newCharacter(app, 'Nhặt Hai') })];
  for (const g of grabbers) g.entry.sim.spawnAt(WILD.x + 1, WILD.z, 0);
  await until('both see the sack', () => grabbers.every((g) => g.bot.eventsOf('sackAppeared').length === 1));
  const { sackId } = grabbers[0].bot.eventsOf('sackAppeared')[0];
  for (const g of grabbers) g.bot.act({ kind: 'pickup', sackId });
  await until('picked up', () => grabbers.some((g) => g.bot.eventsOf('lootGained').length > 0));
  await until('sack gone for both', () => grabbers.every((g) => g.bot.eventsOf('sackGone').length === 1));
  assert.equal(grabbers.filter((g) => g.bot.eventsOf('lootGained').length > 0).length, 1);
  assert.equal(await itemSum(app, stackable.id), before);
  for (const g of grabbers) await g.bot.leave();
});

await test('Quitting while dead wakes up at the respawn point with full health', async () => {
  const { bot, entry } = await connect(app, { login: hero });
  entry.sim.spawnAt(WILD.x, WILD.z, 0);
  entry.sim.receiveHit(9999, 1, 0);
  await bot.leave();
  const back = await connect(app, { login: hero });
  assert.ok(Math.hypot(back.entry.sim.x - SAFE.x, back.entry.sim.z - SAFE.z) < 0.1);
  assert.equal(back.entry.sim.vitals.hp, back.entry.sim.vitals.maxHp);
  await back.bot.leave();
});

await test('Stash opens only on safe ground; a sack out of reach cannot be taken', async () => {
  const { bot, entry } = await connect(app, { login: hero });
  app.server.inventory.grantLoot(entry, [{ item: stackable.id, count: 4 }], 'event', {});
  await until('loot', () => bot.eventsOf('lootGained').length === 1);
  const id = bot.eventsOf('inventory').at(-1)!.items.find((i) => i.loc === 'bag' && i.defId === stackable.id)!.id;
  entry.sim.spawnAt(WILD.x, WILD.z, 0);
  bot.act({ kind: 'moveItems', itemIds: [id], to: 'stash' });
  await until('refused', () => bot.eventsOf('error').length === 1);
  entry.sim.spawnAt(SAFE.x, SAFE.z, 0);
  bot.act({ kind: 'moveItems', itemIds: [id], to: 'stash' });
  await until('stashed', () => bot.eventsOf('inventory').at(-1)!.items.some((i) => i.loc === 'stash' && i.count >= 4));

  entry.sim.spawnAt(WILD.x, WILD.z, 0);
  app.server.inventory.grantLoot(entry, [{ item: stackable.id, count: 1 }], 'event', {});
  app.server.inventory.dropOnDeath(entry, { x: WILD.x + 20, y: entry.sim.y, z: WILD.z }, {});
  await until('sack', () => bot.eventsOf('sackAppeared').length === 1);
  const errors = bot.eventsOf('error').length;
  bot.act({ kind: 'pickup', sackId: bot.eventsOf('sackAppeared')[0].sackId });
  await until('too far', () => bot.eventsOf('error').length === errors + 1);
  await bot.leave();
});

await test('Trade: changing an offer voids confirmations, both sides swap at once', async () => {
  const [a, b] = [await connect(app, { login: await newCharacter(app, 'Lái Buôn') }), await connect(app, { login: await newCharacter(app, 'Khách Hàng') })];
  app.server.inventory.grantLoot(a.entry, [{ item: stackable.id, count: 6 }], 'event', {});
  await until('goods', () => a.bot.eventsOf('lootGained').length === 1);
  const goods = a.bot.eventsOf('inventory').at(-1)!.items[0].id;
  const before = await itemSum(app, stackable.id);
  b.bot.act({ kind: 'tradeRequest', targetId: a.entry.id });
  await until('invited', () => a.bot.eventsOf('tradeInvited').length === 1);
  a.bot.act({ kind: 'tradeAnswer', fromId: b.entry.id, accept: true });
  await until('open', () => b.bot.eventsOf('trade').length === 1);
  a.bot.act({ kind: 'tradeOffer', itemIds: [goods] });
  await until('offer seen', () => b.bot.eventsOf('trade').at(-1)!.theirs.length === 1);
  b.bot.act({ kind: 'tradeConfirm', revision: 1 });
  await until('b confirmed', () => a.bot.eventsOf('trade').at(-1)!.theirConfirm);
  // Classic scam: withdraw the goods right after the other side confirmed.
  a.bot.act({ kind: 'tradeOffer', itemIds: [] });
  a.bot.act({ kind: 'tradeConfirm', revision: 2 });
  await until('confirmation voided', () => b.bot.eventsOf('trade').at(-1)!.revision === 2 && !b.bot.eventsOf('trade').at(-1)!.myConfirm);
  b.bot.act({ kind: 'tradeConfirm', revision: 1 });
  await until('stale confirm refused', () => b.bot.eventsOf('error').length === 1);
  a.bot.act({ kind: 'tradeOffer', itemIds: [goods] });
  await until('offer back', () => b.bot.eventsOf('trade').at(-1)!.revision === 3);
  a.bot.act({ kind: 'tradeConfirm', revision: 3 });
  b.bot.act({ kind: 'tradeConfirm', revision: 3 });
  await until('done', () => a.bot.eventsOf('tradeEnded').length === 1 && b.bot.eventsOf('tradeEnded').length === 1);
  assert.ok(a.bot.eventsOf('tradeEnded')[0].done);
  await until('delivered', () => b.bot.eventsOf('inventory').at(-1)!.items.some((i) => i.count === 6));
  await until('taken', () => a.bot.eventsOf('inventory').at(-1)!.items.length === 0);
  assert.equal(await itemSum(app, stackable.id), before);
  await a.bot.leave();
  await b.bot.leave();
});

await test('A database outage delays writes instead of losing them, and the game keeps ticking', async () => {
  const { bot, entry } = await connect(app, { login: hero });
  const before = await itemSum(app, stackable.id);
  const real = app.db!.tx;
  let refused = 0;
  app.db!.tx = () => {
    refused++;
    return Promise.reject(Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' }));
  };
  const tick = app.server.world.tick;
  app.server.inventory.grantLoot(entry, [{ item: stackable.id, count: 5 }], 'event', {});
  await sleep(1500);
  assert.ok(refused >= 3 && bot.eventsOf('lootGained').length === 0);
  assert.ok(app.server.world.tick - tick > 30);
  app.db!.tx = real;
  await until('written after recovery', () => bot.eventsOf('lootGained').length === 1);
  assert.equal(await itemSum(app, stackable.id), before + 5);
  assert.equal(app.server.queue.failures, 0);
  await bot.leave();
});

await app.stop();
db.cleanUp();
done();
