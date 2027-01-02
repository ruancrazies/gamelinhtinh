/**
 * Generated quests, gold and NPC trade over real sockets (`npm run qa:quests`, second half).
 * Done criteria: progress is counted by the server and survives a restart, and a reward is paid exactly once.
 */
import assert from 'node:assert/strict';
import { ITEMS } from '../../../packages/shared/src/gameData.ts';
import { addExp } from '../../../packages/shared/src/leveling.ts';
import { buyTotal, sellTotal } from '../../../packages/shared/src/quests/economy.ts';
import { giverById } from '../../../packages/shared/src/quests/givers.ts';
import { MAX_ACTIVE_QUESTS, type QuestDraft, type QuestObjective } from '../../../packages/shared/src/quests/questRules.ts';
import type { BotClient } from '../src/botClient.ts';
import { QuestStore } from '../src/db/questStore.ts';
import type { PlayerEntry } from '../src/host.ts';
import { connect, IDLE, newCharacter, sleep, startServer, suite, testDatabase, until, yawTo, type Login } from './lib/onlineHarness.ts';

const { test, done } = suite('Quests and economy QA');
const db = await testDatabase();
let app = await startServer(db.url);

const MARKET = giverById('hub_market')!;
const BOARD = giverById('hub_job_board')!;
const MERCATO = giverById('giver_town_mercato')!;
const WILD = { x: 0, z: 330 };

type Player = { bot: BotClient; entry: PlayerEntry; login: Login };
const player = async (name: string, at: { x: number; z: number } = MARKET): Promise<Player> => {
  const login = await newCharacter(app, name);
  const p = { ...(await connect(app, { login })), login };
  p.entry.sim.spawnAt(at.x, at.z, 0);
  await until('bag shown', () => p.bot.eventsOf('inventory').length > 0);
  return p;
};
const rejoin = async (login: Login): Promise<Player> => {
  const p = { ...(await connect(app, { login })), login };
  await until('bag shown', () => p.bot.eventsOf('inventory').length > 0);
  return p;
};
const go = (p: Player, to: { x: number; z: number }) => p.entry.sim.spawnAt(to.x, to.z, 0);
const last = <T>(list: T[]): T => list[list.length - 1];

const count = async (sql: string, params: unknown[] = []): Promise<number> => Number((await app.db!.query<{ n: string | number }>(sql, params)).rows[0].n);
const goldInDb = (p: Player) => count('select gold as n from characters where id = $1', [p.login.characterId]);
const ledger = (p: Player) => count('select coalesce(sum(delta), 0) as n from gold_ledger where character_id = $1', [p.login.characterId]);
const statusOf = async (questId: string): Promise<string> => (await app.db!.query<{ status: string }>('select status from character_quests where id = $1', [questId])).rows[0].status;
const bag = (p: Player, item: string) => last(p.bot.eventsOf('inventory')).items.reduce((n, i) => n + (i.loc === 'bag' && i.defId === item ? i.count : 0), 0);
/** Lets every queued write finish and the resulting events arrive. */
const settle = async () => {
  await app.server.queue.drain();
  await sleep(120);
};
const refused = async (p: Player, act: () => void, why: RegExp) => {
  const n = p.bot.eventsOf('error').length;
  act();
  await until('refused', () => p.bot.eventsOf('error').length > n);
  assert.match(last(p.bot.eventsOf('error')).message, why);
};

/** Puts a chosen piece of work on a giver's list; the player still asks for and accepts it over the socket. */
async function take(p: Player, giverId: string, objective: QuestObjective, over: Partial<QuestDraft> = {}): Promise<string> {
  const draft: QuestDraft = {
    objective, title: 'QA', text: 'QA', seconds: 3600, x: 0, z: 0, region: '1', because: ['qa'], scores: {},
    reward: { exp: 250, gold: 40, items: [{ item: 'loi_ma_cap_1', count: 1 }], reputation: 0 }, ...over,
  };
  const [offer] = (await new QuestStore(app.db!, app.server.store!).offers(p.entry.owner!, giverId, 1, () => [draft])).offers;
  const asked = p.bot.eventsOf('questOffers').length;
  p.bot.act({ kind: 'questAsk', giverId });
  await until('offered', () => p.bot.eventsOf('questOffers').length > asked);
  assert.equal(last(p.bot.eventsOf('questOffers')).offers[0].id, offer.id);
  p.bot.act({ kind: 'questAccept', questId: offer.id });
  await until('accepted', () => last(p.bot.eventsOf('quests')).quests.some((q) => q.id === offer.id));
  return offer.id;
}
/** Kills one monster with the sword, the way a player does. */
async function slay(p: Player, defId: string): Promise<void> {
  const { sim } = p.entry;
  const { monster } = app.server.world.monsters.spawnQaMonster(defId, sim.x, sim.z - 1.6, 0, 1);
  for (let swings = 0; monster!.alive; swings++) {
    assert.ok(swings < 15, 'monster killed');
    p.bot.sendInput({ ...IDLE, camYaw: yawTo(sim, monster!), attackPressed: true, attackReleased: true });
    await sleep(300);
  }
}
const grant = async (p: Player, item: string, n: number) => {
  const before = bag(p, item);
  app.server.inventory.grantLoot(p.entry, [{ item, count: n }], 'event', {});
  await until('granted', () => bag(p, item) === before + n);
};

await test('Work comes only from a giver within reach, and only for stored characters', async () => {
  const guest = await connect(app, { name: 'Khách' });
  guest.entry.sim.spawnAt(MARKET.x, MARKET.z, 0);
  await refused({ ...guest, login: { token: '', characterId: '' } }, () => guest.bot.act({ kind: 'questAsk', giverId: MARKET.id }), /đăng nhập/);
  await guest.bot.leave();
  const p = await player('Đứng Xa', WILD);
  await refused(p, () => p.bot.act({ kind: 'questAsk', giverId: MARKET.id }), /Hãy tới gặp/);
  await refused(p, () => p.bot.act({ kind: 'questAsk', giverId: 'nobody' }), /Không có ai/);
  await p.bot.leave();
});

await test('Asking gives real offers, asking again does not reroll them, nobody else can take them', async () => {
  const p = await player('Hỏi Việc');
  p.bot.act({ kind: 'questAsk', giverId: MARKET.id });
  await until('offers', () => p.bot.eventsOf('questOffers').length === 1);
  const { offers } = last(p.bot.eventsOf('questOffers'));
  assert.ok(offers.length >= 2 && offers.every((o) => o.reward.gold > 0 && o.giverId === MARKET.id));
  p.bot.act({ kind: 'questAsk', giverId: MARKET.id });
  await until('asked twice', () => p.bot.eventsOf('questOffers').length === 2);
  assert.deepEqual(new Set(last(p.bot.eventsOf('questOffers')).offers.map((o) => o.id)), new Set(offers.map((o) => o.id)));
  const thief = await player('Cướp Việc');
  await refused(thief, () => thief.bot.act({ kind: 'questAccept', questId: offers[0].id }), /không còn/);
  await assert.rejects(new QuestStore(app.db!, app.server.store!).accept(thief.entry.owner!, offers[0].id), /quest_gone/);
  p.bot.act({ kind: 'questAccept', questId: offers[0].id });
  p.bot.act({ kind: 'questAccept', questId: offers[0].id });
  await settle();
  assert.equal(last(p.bot.eventsOf('quests')).quests.length, 1);
  await p.bot.leave();
  await thief.bot.leave();
});

await test('Kills are counted by the server, survive a restart, and pay EXP, gold, items and reputation once', async () => {
  let p = await player('Thợ Săn', MERCATO);
  const reward = { exp: 250, gold: 40, items: [{ item: 'loi_ma_cap_1', count: 1 }], reputation: 7 };
  const id = await take(p, MERCATO.id, { kind: 'kill', monster: 'slime', count: 3 }, { reward });
  await refused(p, () => p.bot.act({ kind: 'questTurnIn', questId: id }), /chưa xong \(0\/3\)/);
  go(p, WILD);
  await slay(p, 'slime');
  await slay(p, 'giant_rat');
  await slay(p, 'slime');
  await until('two counted', () => p.bot.eventsOf('questProgress').length === 2);
  await app.stop();

  app = await startServer(db.url);
  p = await rejoin(p.login);
  await until('journal resent', () => p.bot.eventsOf('quests').length > 0);
  assert.deepEqual(p.bot.eventsOf('quests')[0].quests.map((q) => [q.id, q.progress]), [[id, 2]]);
  await slay(p, 'slime');
  await until('done', () => p.bot.eventsOf('questProgress').at(-1)?.progress === 3);
  await refused(p, () => p.bot.act({ kind: 'questTurnIn', questId: id }), /Hãy tới gặp/);

  go(p, MERCATO);
  await app.server.queue.drain();
  await sleep(100);
  const cores = bag(p, 'loi_ma_cap_1');
  const expected = { ...p.entry.sim.progress };
  addExp(expected, reward.exp);
  for (let i = 0; i < 5; i++) p.bot.act({ kind: 'questTurnIn', questId: id });
  await until('paid', () => p.bot.eventsOf('questEnded').length > 0);
  await settle();
  assert.deepEqual({ ...p.entry.sim.progress }, expected);
  assert.equal(p.bot.eventsOf('questEnded').length, 1);
  assert.equal(last(p.bot.eventsOf('questEnded')).outcome, 'claimed');
  assert.equal(last(p.bot.eventsOf('gold')).gold, 40);
  assert.equal(bag(p, 'loi_ma_cap_1'), cores + 1);
  assert.deepEqual(p.bot.eventsOf('reputation').map((r) => [r.faction, r.change, r.total]), [['Mercato', 7, 7]]);
  assert.equal(await goldInDb(p), 40);
  assert.equal(await ledger(p), 40);

  // A process killed right afterwards loses none of it.
  await app.server.crash();
  await app.stop();
  app = await startServer(db.url);
  p = await rejoin(p.login);
  assert.deepEqual({ ...p.entry.sim.progress }, expected);
  await until('purse shown', () => p.bot.eventsOf('gold').length > 0);
  assert.equal(p.bot.eventsOf('gold')[0].gold, 40);
  assert.equal(last(p.bot.eventsOf('quests')).quests.length, 0);
  await p.bot.leave();
});

await test('A reply lost after the reward was stored does not pay twice, even when the player has left', async () => {
  const p = await player('Mất Mạng');
  const id = await take(p, MARKET.id, { kind: 'gather', item: 'sat', count: 4 });
  await grant(p, 'sat', 5);
  const expected = { ...p.entry.sim.progress };
  addExp(expected, 250);
  const real = app.db!.tx;
  let lost = 0;
  app.db!.tx = async (fn) => {
    const out = await real(fn);
    if (lost++ < 2) throw Object.assign(new Error('connection terminated'), { code: 'ECONNRESET' });
    return out;
  };
  p.bot.act({ kind: 'questTurnIn', questId: id });
  await until('first reply lost', () => lost > 0);
  await p.bot.leave();
  await until('gone', () => app.server.players.get(p.entry.id) === undefined);
  await app.server.queue.drain();
  app.db!.tx = real;
  assert.ok(lost > 2, 'the claim was repeated');
  const back = await rejoin(p.login);
  assert.deepEqual({ ...back.entry.sim.progress }, expected);
  assert.equal(bag(back, 'sat'), 1);
  assert.equal(bag(back, 'loi_ma_cap_1'), 1);
  assert.equal(await goldInDb(back), 40);
  await back.bot.leave();
});

await test('Gathered goods come out of the bag, not the stash, and fill the trader\'s store', async () => {
  const p = await player('Gom Hàng');
  const id = await take(p, MARKET.id, { kind: 'gather', item: 'dong', count: 6 });
  await grant(p, 'dong', 6);
  p.bot.act({ kind: 'moveItems', itemIds: [last(p.bot.eventsOf('inventory')).items.find((i) => i.defId === 'dong')!.id], to: 'stash' });
  await until('stashed', () => bag(p, 'dong') === 0);
  await refused(p, () => p.bot.act({ kind: 'questTurnIn', questId: id }), /chưa xong \(0\/6\)/);
  await grant(p, 'dong', 8);
  const stock = async () => (await new QuestStore(app.db!, app.server.store!).stockOf(MARKET.id))('dong');
  const before = await stock();
  p.bot.act({ kind: 'questTurnIn', questId: id });
  await until('paid', () => p.bot.eventsOf('questEnded').length === 1);
  await settle();
  assert.equal(bag(p, 'dong'), 2);
  assert.ok(Math.abs((await stock()) - before - 6) < 0.1);
  await p.bot.leave();
});

await test('An open trade and an exchange with an NPC exclude each other', async () => {
  const [a, b] = [await player('Đang Đổi'), await player('Bên Kia')];
  await grant(a, 'sat', 10);
  b.bot.act({ kind: 'tradeRequest', targetId: a.entry.id });
  await until('invited', () => a.bot.eventsOf('tradeInvited').length === 1);
  a.bot.act({ kind: 'tradeAnswer', fromId: b.entry.id, accept: true });
  await until('open', () => a.bot.eventsOf('trade').length === 1);
  await refused(a, () => a.bot.act({ kind: 'marketDeal', giverId: MARKET.id, side: 'sell', item: 'sat', count: 1, total: 0 }), /kết thúc giao dịch/);
  a.bot.act({ kind: 'tradeCancel' });
  await a.bot.leave();
  await b.bot.leave();
});

await test('Selling and buying move goods, gold and prices together', async () => {
  const p = await player('Con Buôn');
  await grant(p, 'da_thuoc', 40);
  p.bot.act({ kind: 'marketAsk', giverId: MARKET.id });
  await until('goods shown', () => p.bot.eventsOf('market').length === 1);
  const stockOf = (item: string) => last(p.bot.eventsOf('market')).goods.find((g) => g.item === item)!.stock;
  const before = stockOf('da_thuoc');
  const quote = sellTotal('da_thuoc', 30, before);
  await refused(p, () => p.bot.act({ kind: 'marketDeal', giverId: MARKET.id, side: 'sell', item: 'da_thuoc', count: 41, total: 0 }), /không có đủ/);
  await refused(p, () => p.bot.act({ kind: 'marketDeal', giverId: MARKET.id, side: 'sell', item: 'da_thuc_tinh', count: 1, total: 0 }), /không mua bán/);
  // Two clicks in a row: the second finds the first one still being written.
  p.bot.act({ kind: 'marketDeal', giverId: MARKET.id, side: 'sell', item: 'da_thuoc', count: 30, total: quote });
  p.bot.act({ kind: 'marketDeal', giverId: MARKET.id, side: 'sell', item: 'da_thuoc', count: 30, total: quote });
  await until('sold', () => p.bot.eventsOf('market').length === 2);
  await settle();
  assert.equal(bag(p, 'da_thuoc'), 10);
  const { gold } = last(p.bot.eventsOf('gold'));
  assert.ok(Math.abs(gold - quote) <= 1, `${gold} for a quote of ${quote}`);
  assert.ok(Math.abs(stockOf('da_thuoc') - before - 30) < 0.1);

  // Too dear for what was agreed: nothing changes.
  const notices = p.bot.eventsOf('notice').length;
  p.bot.act({ kind: 'marketDeal', giverId: MARKET.id, side: 'buy', item: 'da_thuoc', count: 5, total: 1 });
  await until('price refused', () => p.bot.eventsOf('notice').length > notices);
  assert.match(last(p.bot.eventsOf('notice')).text, /Giá vừa thay đổi/);
  const cost = buyTotal('da_thuoc', 5, stockOf('da_thuoc'));
  p.bot.act({ kind: 'marketDeal', giverId: MARKET.id, side: 'buy', item: 'da_thuoc', count: 5, total: cost });
  await until('bought', () => bag(p, 'da_thuoc') === 15);
  await settle();
  assert.equal(await goldInDb(p), last(p.bot.eventsOf('gold')).gold);
  assert.equal(await ledger(p), await goldInDb(p));
  assert.ok((await goldInDb(p)) >= gold - cost - 1);

  await refused(p, () => p.bot.act({ kind: 'marketDeal', giverId: MARKET.id, side: 'buy', item: 'thien_thach', count: 1, total: 99999 }), /không đủ vàng/);
  // A modified client that lies about its purse is stopped by the database.
  const store = new QuestStore(app.db!, app.server.store!);
  await assert.rejects(store.deal(app.server.store!.newOpId(), p.entry.owner!, MARKET.id, 'buy', { item: 'thien_thach', count: 1 }, 99999), /not_enough_gold/);
  await assert.rejects(store.deal(app.server.store!.newOpId(), p.entry.owner!, MARKET.id, 'buy', { item: 'thien_thach', count: 900 }, 1e12), /out_of_stock/);
  assert.equal(bag(p, 'thien_thach'), 0);
  go(p, BOARD);
  await refused(p, () => p.bot.act({ kind: 'marketAsk', giverId: BOARD.id }), /không mua bán/);
  await p.bot.leave();
});

await test('The journal holds three quests; giving up and running out are recorded without a reward', async () => {
  const p = await player('Ôm Việc');
  const ids: string[] = [];
  for (const monster of ['slime', 'imp', 'kobold']) {
    ids.push(await take(p, MARKET.id, { kind: 'kill', monster, count: 2 }, monster === 'imp' ? { seconds: 2 } : {}));
  }
  assert.equal(ids.length, MAX_ACTIVE_QUESTS);
  p.bot.act({ kind: 'questAsk', giverId: MARKET.id });
  await until('more offers', () => last(p.bot.eventsOf('questOffers')).offers.some((o) => !ids.includes(o.id)));
  const extra = last(p.bot.eventsOf('questOffers')).offers[0].id;
  if (last(p.bot.eventsOf('quests')).quests.length === MAX_ACTIVE_QUESTS) {
    await refused(p, () => p.bot.act({ kind: 'questAccept', questId: extra }), /chỉ nhận được 3 việc/);
  }
  p.bot.act({ kind: 'questAbandon', questId: ids[0] });
  await until('both ended', () => p.bot.eventsOf('questEnded').length === 2, 10000);
  assert.deepEqual(new Set(p.bot.eventsOf('questEnded').map((e) => `${e.questId}:${e.outcome}`)), new Set([`${ids[0]}:abandoned`, `${ids[1]}:expired`]));
  assert.deepEqual([await statusOf(ids[0]), await statusOf(ids[1]), await statusOf(ids[2])], ['abandoned', 'expired', 'active']);
  await refused(p, () => p.bot.act({ kind: 'questTurnIn', questId: ids[1] }), /không làm việc này/);
  assert.equal(await goldInDb(p), 0);
  await p.bot.leave();
});

await test('Kills and deaths are remembered per region, across shards and restarts', async () => {
  const p = await player('Nhân Chứng', WILD);
  const id = await take((go(p, MARKET), p), MARKET.id, { kind: 'kill', monster: 'killer_bee', count: 5 });
  go(p, WILD);
  await slay(p, 'killer_bee');
  const { monster } = app.server.world.monsters.spawnQaMonster('killer_bee', WILD.x, WILD.z - 30);
  p.entry.sim.receiveHit(1e9, 1, 0);
  app.server.quests!.onDeath(p.entry, WILD, monster!.def.id);
  await settle();
  const row = (await app.db!.query<{ progress: number; deaths: number }>('select progress, deaths from character_quests where id = $1', [id])).rows[0];
  assert.equal(row.progress, 1);
  assert.ok(row.deaths >= 1);
  await app.stop();
  app = await startServer(db.url);
  const seen = await new QuestStore(app.db!, app.server.store!).recentHunts();
  const bee = seen.find((h) => h.monster === 'killer_bee')!;
  assert.deepEqual([bee.region, bee.kills], ['1', 1]);
  assert.ok(bee.deaths >= 1);
});

// ------------------------------------------------------------------ work that comes up by itself
await app.stop();
/** Every moment leads to something, at once. */
const EAGER = { encounterChance: 100, encounterGapSeconds: 0 };
app = await startServer(db.url, EAGER);
const found = (p: Player) => p.bot.eventsOf('questFound');
const journal = (p: Player) => last(p.bot.eventsOf('quests')).quests;
const sourceOf = async (id: string): Promise<string> => (await app.db!.query<{ source: string }>('select source from character_quests where id = $1', [id])).rows[0].source;

await test('Someone in town asks a favour; it is accepted on the spot, away from any giver, and kept', async () => {
  let p = await player('Bắt Chuyện', { x: 0, z: 7 });
  p.bot.act({ kind: 'folkTalk', npcId: 'npc_3' });
  await until('asked', () => found(p).length === 1 && p.bot.eventsOf('folkSpeech').length === 1);
  const { quest, answerSeconds } = found(p)[0];
  assert.ok(answerSeconds > 10 && quest.text.startsWith(last(p.bot.eventsOf('folkSpeech')).text));
  assert.equal(await sourceOf(quest.id), 'folk');
  const thief = await player('Nghe Lén', { x: 0, z: 7 });
  await refused(thief, () => thief.bot.act({ kind: 'questAccept', questId: quest.id }), /không còn/);
  await thief.bot.leave();
  // The same person has nothing new to ask.
  p.bot.act({ kind: 'folkTalk', npcId: 'npc_3' });
  await until('small talk', () => p.bot.eventsOf('folkSpeech').length === 2);
  assert.equal(found(p).length, 1);
  p.bot.act({ kind: 'questAccept', questId: quest.id });
  await until('accepted', () => journal(p).some((q) => q.id === quest.id));
  await p.bot.leave();
  p = await rejoin(p.login);
  await until('journal resent', () => p.bot.eventsOf('quests').length > 0);
  assert.deepEqual(journal(p).map((q) => q.id), [quest.id]);
  go(p, WILD);
  await refused(p, () => p.bot.act({ kind: 'folkTalk', npcId: 'npc_3' }), /Không có ai/);
  await p.bot.leave();
});

await test('Guests get small talk only', async () => {
  const { bot, entry } = await connect(app, { name: 'Khách' });
  entry.sim.spawnAt(0, 7, 0);
  bot.act({ kind: 'folkTalk', npcId: 'npc_1' });
  await until('answered', () => bot.eventsOf('folkSpeech').length === 1);
  await sleep(150);
  assert.equal(bot.eventsOf('questFound').length, 0);
  await bot.leave();
});

await test('A trail in the wild leads to a spot; being there counts once, and the nearest person pays', async () => {
  const p = await player('Lạc Đường', WILD);
  app.server.quests!.onMoment(p.entry, { kind: 'trail' });
  await until('found', () => found(p).length === 1);
  const { quest } = found(p)[0];
  assert.ok(quest.objective.kind === 'visit');
  p.bot.act({ kind: 'questAccept', questId: quest.id });
  await until('accepted', () => journal(p).length === 1);
  const giver = giverById(quest.giverId)!;
  go(p, giver);
  await refused(p, () => p.bot.act({ kind: 'questTurnIn', questId: quest.id }), /chưa xong \(0\/1\)/);
  go(p, quest.objective);
  await until('seen', () => p.bot.eventsOf('questProgress').length === 1);
  await sleep(1300);
  assert.equal(p.bot.eventsOf('questProgress').length, 1);
  assert.ok(p.bot.eventsOf('notice').some((n) => quest.objective.kind === 'visit' && n.text === quest.objective.found));
  go(p, giver);
  for (let i = 0; i < 3; i++) p.bot.act({ kind: 'questTurnIn', questId: quest.id });
  await until('paid', () => p.bot.eventsOf('questEnded').length === 1);
  await settle();
  assert.equal(await goldInDb(p), quest.reward.gold);
  await p.bot.leave();
});

await test('Being killed calls for revenge once back on one\'s feet; walking far, not being carried, shows a trail', async () => {
  const p = await player('Phục Thù', WILD);
  p.entry.sim.receiveHit(1e9, 1, 0);
  app.server.quests!.onDeath(p.entry, WILD, 'slime');
  await until('back', () => p.entry.sim.alive);
  await until('revenge', () => found(p).length === 1);
  const { quest } = found(p)[0];
  assert.deepEqual([await sourceOf(quest.id), 'monster' in quest.objective && quest.objective.monster], ['defeat', 'slime']);
  p.bot.act({ kind: 'questDecline', questId: quest.id });
  await settle();
  // 600 m in steps a runner could take; the jumps to and fro count for nothing.
  const wander = async (step: number, seconds: number) => {
    for (let i = 0; i < seconds; i++) {
      p.entry.sim.spawnAt(WILD.x + (i % 2) * step, WILD.z, 0);
      await sleep(1050);
    }
  };
  await wander(700, 3);
  assert.equal(found(p).length, 1);
  (app.server.quests as unknown as { wandererOf(e: PlayerEntry): { walked: number } }).wandererOf(p.entry).walked = 570;
  await wander(20, 4);
  await until('trail', () => found(p).length === 2);
  assert.equal(await sourceOf(found(p)[1].quest.id), 'trail');
  await p.bot.leave();
});

await test('Killing one kind in a row leads to more of the same; turning it down is remembered', async () => {
  const p = await player('Hiếu Chiến', WILD);
  for (let i = 0; i < 6; i++) await slay(p, 'slime');
  await until('hunt', () => found(p).length === 1);
  const hunt = found(p)[0].quest;
  assert.deepEqual([hunt.objective.kind, 'monster' in hunt.objective && hunt.objective.monster, await sourceOf(hunt.id)], ['kill', 'slime', 'hunt']);
  p.bot.act({ kind: 'questDecline', questId: hunt.id });
  await settle();
  assert.equal(await statusOf(hunt.id), 'declined');
  await refused(p, () => p.bot.act({ kind: 'questAccept', questId: hunt.id }), /không còn/);
  app.server.quests!.onMoment(p.entry, { kind: 'hunt', monster: 'slime' });
  await settle();
  assert.equal(found(p).length, 1, 'not asked again');
  assert.equal(p.bot.eventsOf('error').length, 1);
  await p.bot.leave();
});

await test('An unanswered one lapses when the next comes up, and never mixes with a giver\'s own list', async () => {
  const p = await player('Lơ Đãng', MARKET);
  const { quests } = app.server;
  p.bot.act({ kind: 'folkTalk', npcId: 'npc_1' });
  await until('first', () => found(p).length === 1);
  const [first] = found(p);
  p.bot.act({ kind: 'questAsk', giverId: MARKET.id });
  await until('list', () => p.bot.eventsOf('questOffers').length === 1);
  assert.ok(last(p.bot.eventsOf('questOffers')).offers.every((o) => o.id !== first.quest.id));
  // Still open: nothing else may come up meanwhile.
  quests!.onMoment(p.entry, { kind: 'chest' });
  await settle();
  assert.equal(found(p).length, 1);
  await p.bot.leave();
  await until('gone', () => app.server.players.get(p.entry.id) === undefined);
  const back = await rejoin(p.login);
  await settle();
  assert.equal(await statusOf(first.quest.id), 'declined');
  await back.bot.leave();
});

await test('With the default gap a player is left in peace afterwards; a full journal is never asked', async () => {
  await app.stop();
  app = await startServer(db.url, { encounterChance: 100 });
  const p = await player('Yên Thân', WILD);
  app.server.quests!.onMoment(p.entry, { kind: 'trail' });
  await until('found', () => found(p).length === 1);
  p.bot.act({ kind: 'questDecline', questId: found(p)[0].quest.id });
  await settle();
  app.server.quests!.onMoment(p.entry, { kind: 'trail' });
  await settle();
  assert.equal(found(p).length, 1);
  await p.bot.leave();
  const busy = await player('Kín Việc', MARKET);
  for (const monster of ['slime', 'imp', 'kobold']) await take(busy, MARKET.id, { kind: 'kill', monster, count: 2 });
  app.server.quests!.onMoment(busy.entry, { kind: 'rescue', travellerId: 'x' });
  busy.bot.act({ kind: 'folkTalk', npcId: 'npc_1' });
  await until('small talk', () => busy.bot.eventsOf('folkSpeech').length === 1);
  assert.equal(found(busy).length, 0);
  await busy.bot.leave();
});

await test('Books balance: every purse equals its ledger, which cannot be rewritten', async () => {
  const off = await count(
    `select count(*) as n from characters c where gold <> (select coalesce(sum(delta), 0) from gold_ledger l where l.character_id = c.id)`,
  );
  assert.equal(off, 0);
  assert.ok((await count('select count(*) as n from gold_ledger')) > 3);
  await assert.rejects(app.db!.query('update gold_ledger set delta = 1'), /append-only/);
  assert.equal(await count(`select count(*) as n from items where not (def_id = any($1::text[]))`, [[...ITEMS.keys()]]), 0);
  assert.equal(app.server.queue.failures, 0);
});

await app.stop();
db.cleanUp();
done();
