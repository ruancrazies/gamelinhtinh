/**
 * World memory, investigations and event quests on a real database and server (`npm run qa:world-events`, second part).
 * Done criteria: quests end exactly as the events they are about, survive a restart, and pay once.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { GANGS, travellerById, TRAVELLERS } from '../../../packages/shared/src/livingWorld/cast.ts';
import { CONVOY, startCamp, startConvoy, type EventOutcome, type EventState } from '../../../packages/shared/src/livingWorld/convoy.ts';
import { DANGEROUS } from '../../../packages/shared/src/livingWorld/memory.ts';
import { giverById } from '../../../packages/shared/src/quests/givers.ts';
import type { QuestDraft } from '../../../packages/shared/src/quests/questRules.ts';
import { worldTime } from '../../../packages/shared/src/worldClock.ts';
import type { BotClient } from '../src/botClient.ts';
import { QuestStore } from '../src/db/questStore.ts';
import { WorldStore } from '../src/db/worldStore.ts';
import type { PlayerEntry } from '../src/host.ts';
import { connect, newCharacter, sleep, startServer, suite, testDatabase, until, type Login } from './lib/onlineHarness.ts';

const { test, done } = suite('World memory QA');
const db = await testDatabase();
const [elira] = TRAVELLERS;
const [crows] = GANGS;
const PACE = { gapSeconds: 600 };
const LIVE = { worldEvents: true, worldEventGapSeconds: 1e6, defaultPlayerLevel: 40, encounterChance: 100, encounterGapSeconds: 0 } as const;
const MARKET = giverById('hub_market')!;
const BOUNTY = giverById('hub_bounty_board')!;
const VALDOR = giverById('giver_town_valdor')!;

let app = await startServer(db.url, LIVE);
const world = () => new WorldStore(app.db!, app.server.store!);
const quests = () => new QuestStore(app.db!, app.server.store!);

type Player = { bot: BotClient; entry: PlayerEntry; login: Login };
const join = async (login: Login, at: { x: number; z: number }): Promise<Player> => {
  const p = { ...(await connect(app, { login })), login };
  p.entry.sim.spawnAt(at.x, at.z, 0);
  await until('bag shown', () => p.bot.eventsOf('inventory').length > 0);
  return p;
};
/** Someone strong enough to be sent against robbers. */
const player = async (name: string, at: { x: number; z: number }): Promise<Player> => {
  const login = await newCharacter(app, name);
  await app.db!.query('update characters set level = 40 where id = $1', [login.characterId]);
  return join(login, at);
};
const go = (p: Player, to: { x: number; z: number }) => p.entry.sim.spawnAt(to.x, to.z, 0);
const last = <T>(list: T[]): T => list[list.length - 1];
const journal = (p: Player) => last(p.bot.eventsOf('quests')).quests;
const rows = async <T>(sql: string, ...params: unknown[]): Promise<T[]> => (await app.db!.query<T>(sql, params)).rows;
const statusOf = async (id: string) => (await rows<{ status: string; progress: number }>('select status, progress from character_quests where id = $1', id))[0];
const goldOf = async (p: Player) => Number((await rows<{ gold: string }>('select gold from characters where id = $1', p.login.characterId))[0].gold);
const settle = async () => {
  await app.server.queue.drain();
  await sleep(120);
};

/** Forgets every story; the director stays quiet. */
async function calm(): Promise<void> {
  await until('first turn', async () => Number((await rows<{ turn: string }>('select turn from world_state'))[0].turn) > 0);
  await app.db!.script(`delete from npcs where arrived_at is not null; update npcs set event_id = null, status = 'alive', recovers_at = null; delete from event_reports; delete from world_events;
    update factions set strength = 1; update world_state set next_event_at = 1e12;`);
  await until('the shard knows', () => app.server.worldEvents!.live().length === 0, 10_000);
}
/** Ends an event the way a shard would report it. */
async function finish(id: string, outcome: EventOutcome, helpers: Record<string, number> = {}): Promise<void> {
  const e = (await world().claim(id, 'qa'))!;
  assert.ok(e, 'nobody else plays it');
  for (const [who, effort] of Object.entries(helpers)) e.state.contributions[who] = { name: who, convoy: effort, gang: 0 };
  const r = await world().report(randomUUID(), id, 'qa', e.version, e.state, { outcome, costly: false, killer: null, reason: 'qa' }, worldTime(), PACE);
  assert.ok(r.accepted);
}
const stage = async (make: (id: string) => EventState): Promise<string> => {
  const id = await world().start(make, worldTime());
  await until('news', () => app.server.worldEvents!.live().some((e) => e.id === id), 10_000);
  return id;
};
const stageConvoy = () => stage((id) => startConvoy(id, elira, crows, 1, 5, worldTime() - 5));
async function rob(outcome: EventOutcome = 'killed'): Promise<void> {
  await finish(await world().start((id) => startConvoy(id, elira, crows, 1, 5, worldTime()), worldTime()), outcome);
  await app.db!.script(`update npcs set status = 'alive', event_id = null;`);
}
/** What a giver offers right now. */
async function ask(p: Player, giver: { id: string; x: number; z: number }) {
  go(p, giver);
  const n = p.bot.eventsOf('questOffers').length;
  p.bot.act({ kind: 'questAsk', giverId: giver.id });
  await until('offers', () => p.bot.eventsOf('questOffers').length > n);
  return last(p.bot.eventsOf('questOffers'));
}
async function accept(p: Player, questId: string): Promise<void> {
  p.bot.act({ kind: 'questAccept', questId });
  await until('accepted', () => p.bot.eventsOf('quests').length > 0 && journal(p).some((q) => q.id === questId));
}

await test('Robberies are remembered: more guards on that road, or a camp beside it', async () => {
  await calm();
  assert.deepEqual(await world().roads(), []);
  await rob();
  await rob();
  const [road] = await world().roads();
  assert.ok(road.road === elira.road && road.danger >= DANGEROUS && road.attacks === 2 && road.last!.gangId === crows.id);

  let camps = 0;
  let guarded = 0;
  let now = worldTime() + 1e5;
  for (let i = 0; i < 60 && (camps === 0 || guarded === 0); i++) {
    await app.db!.script(`update npcs set event_id = null; delete from world_events where status = 'active'; update factions set strength = 1; update world_state set next_event_at = 0;`);
    await world().turn((now += 5000), PACE);
    const [e] = await world().activeEvents();
    if (!e) continue;
    if (e.kind === 'camp') {
      camps++;
      assert.ok(e.state.gangId === crows.id && e.state.road === elira.road && e.state.travellerId === null);
      // It moves on; the road stays dangerous, but nobody settles there again until the next robbery.
      assert.equal(camps, 1);
      await finish(e.id, 'left');
    } else {
      const guards = e.state.members.filter((m) => m.role === 'guard').length;
      assert.equal(guards > CONVOY.guards, e.state.road === elira.road, `${guards} guards on ${e.state.road}`);
      if (e.state.road === elira.road) guarded++;
    }
  }
  assert.ok(camps > 0 && guarded > 0, `${camps} camps, ${guarded} guarded convoys`);
});

await test('An investigation shows one clue at a time, survives a restart, and ends at a camp that is really there', async () => {
  await calm();
  await rob('captured');
  await finish((await world().activeEvents())[0].id, 'killed');
  await app.db!.script(`update npcs set status = 'alive';`);
  await until('the shard has heard', () => app.server.worldEvents!.roads().some((r) => r.last), 40_000);
  let p = await player('Thám Tử', BOUNTY);
  const { offers } = await ask(p, BOUNTY);
  const offer = offers.find((o) => o.objective.kind === 'trace')!;
  assert.ok(offer, 'offered');
  assert.ok(offer.look === 'cart' && offer.objective.kind === 'trace' && offer.objective.stops.length === 0 && offer.objective.camp === null, 'nothing is given away');
  await accept(p, offer.id);
  go(p, offer);
  await until('first clue', () => journal(p)[0].progress === 1);
  await settle();
  await p.bot.leave();
  await app.stop();

  app = await startServer(db.url, LIVE);
  p = await join(p.login, BOUNTY);
  await until('journal resent', () => p.bot.eventsOf('quests').length > 0);
  for (let i = 1; i < 3; i++) {
    const [q] = journal(p);
    assert.ok(q.progress === i && q.objective.kind === 'trace' && q.objective.stops.length === i, `clue ${i}`);
    assert.ok(Math.hypot(q.x - offer.x, q.z - offer.z) > 50, 'the way leads on');
    go(p, q);
    await until(`clue ${i + 1}`, () => journal(p)[0].progress === i + 1);
  }
  await until('the camp', async () => (await world().activeEvents()).length === 1);
  const [camp] = await world().activeEvents();
  const den = p.entry.sim;
  assert.ok(camp.kind === 'camp' && camp.state.gangId === crows.id && Math.hypot(camp.state.camp!.x - den.x, camp.state.camp!.z - den.z) < 30);
  assert.equal(await world().exposeCamp({ gangId: crows.id, road: elira.road, at: 1 }, den, worldTime()), null, 'only once');

  go(p, BOUNTY);
  for (let i = 0; i < 3; i++) p.bot.act({ kind: 'questTurnIn', questId: offer.id });
  await until('paid', () => p.bot.eventsOf('questEnded').length === 1);
  await settle();
  assert.equal(await goldOf(p), offer.reward.gold);

  // The board now sends people to the camp itself, without waiting for its old offers to lapse.
  await until('the shard knows', () => app.server.worldEvents!.live().length === 1, 10_000);
  const clear = (await ask(p, BOUNTY)).offers.find((o) => o.objective.kind === 'event')!;
  assert.match(clear.title, /Dẹp trại Băng Quạ Đen/);
  await accept(p, clear.id);
  go(p, { x: camp.state.camp!.x + 30, z: camp.state.camp!.z });
  await until('the camp comes to life', () => app.server.worldEvents!.sims().length === 1, 10_000);
  const sim = app.server.worldEvents!.sims()[0];
  assert.ok(sim.fighters.every((f) => f.side === 'gang'));
  await until('people in sight', () => (p.bot.latestSnapshot?.npcs.length ?? 0) === sim.fighters.length);
  for (const f of sim.fighters) app.server.worldEvents!.hit(f.id, 1e6, null, p.entry.id);
  await until('done', () => p.bot.eventsOf('questProgress').some((e) => e.questId === clear.id && e.progress === 1));
  assert.ok(p.bot.eventsOf('reputation').some((r) => r.faction === 'Valdoria' && r.change > 0), 'the road\'s nation is grateful');
  const before = await goldOf(p);
  go(p, BOUNTY);
  for (let i = 0; i < 3; i++) p.bot.act({ kind: 'questTurnIn', questId: clear.id });
  await until('paid again', () => p.bot.eventsOf('questEnded').length === 2);
  await settle();
  assert.equal((await goldOf(p)) - before, clear.reward.gold);
  const [road] = await world().roads();
  assert.ok(road.danger < DANGEROUS && road.last === null, 'the road is safer');
  await p.bot.leave();
});

await test('A convoy lost without help fails the quest and opens the rescue; that counts against nobody', async () => {
  await calm();
  const id = await stageConvoy();
  const p = await player('Đến Muộn', VALDOR);
  const offer = (await ask(p, VALDOR)).offers.find((o) => o.objective.kind === 'event')!;
  assert.match(offer.title, /Hộ tống Công chúa Elira/);
  await accept(p, offer.id);
  await finish(id, 'captured');
  await until('failed', () => p.bot.eventsOf('questEnded').length === 1, 10_000);
  assert.equal(last(p.bot.eventsOf('questEnded')).outcome, 'failed');
  assert.equal((await statusOf(offer.id)).status, 'failed');
  await until('the rescue', () => p.bot.eventsOf('questFound').length === 1, 10_000);
  const { quest } = p.bot.eventsOf('questFound')[0];
  assert.ok(quest.objective.kind === 'event' && quest.objective.event === 'rescue');
  await accept(p, quest.id);
  const { dealings } = await quests().offers(p.entry.owner!, VALDOR.id, 40, () => []);
  assert.deepEqual([dealings.kept, dealings.broken], [0, 0]);

  // Offline when it ends well: the journal is right on the next visit.
  await p.bot.leave();
  await until('gone', () => app.server.players.get(p.entry.id) === undefined);
  await finish(quest.objective.eventId, 'saved', { [p.login.characterId]: 500 });
  const back = await join(p.login, VALDOR);
  await until('journal resent', () => back.bot.eventsOf('quests').length > 0);
  assert.deepEqual(journal(back).map((q) => [q.id, q.progress]), [[quest.id, 1]]);
  await back.bot.leave();
});

await test('Only those who really helped are done; a promise made as the event ends never hangs', async () => {
  await calm();
  const id = await stageConvoy();
  const [helper, idler] = [await player('Góp Sức', VALDOR), await player('Đứng Nhìn', VALDOR)];
  const ids = [];
  for (const p of [helper, idler]) {
    const offer = (await ask(p, VALDOR)).offers.find((o) => o.objective.kind === 'event')!;
    await accept(p, offer.id);
    ids.push(offer.id);
  }
  await finish(id, 'saved', { [helper.login.characterId]: 400, [idler.login.characterId]: CONVOY.promise - 1 });
  await until('idler told', () => idler.bot.eventsOf('questEnded').length === 1, 10_000);
  await until('helper told', () => helper.bot.eventsOf('questProgress').length === 1, 10_000);
  assert.deepEqual([(await statusOf(ids[0])).status, (await statusOf(ids[1])).status], ['active', 'failed']);

  for (let i = 0; i < 6; i++) {
    const eventId = await world().start((e) => startCamp(e, elira.road, crows, 1, 900, i, worldTime()), worldTime());
    const draft: QuestDraft = {
      objective: { kind: 'event', eventId, event: 'camp', count: 1 }, title: 'QA', text: 'QA', reward: { exp: 0, gold: 1, items: [], reputation: 0 },
      seconds: 600, x: 0, z: 0, region: '', because: ['qa'], scores: {},
    };
    const { offers: [offer] } = await quests().offers(idler.entry.owner!, `qa_${i}`, 40, () => [draft]);
    const taking = quests().accept(idler.entry.owner!, offer.id).then(() => true, () => false);
    await Promise.all([taking, finish(eventId, 'left')]);
    assert.equal((await statusOf(offer.id)).status, (await taking) ? 'failed' : 'offered');
    await assert.rejects(quests().accept(idler.entry.owner!, offer.id), /quest_gone/);
  }
  await helper.bot.leave();
  await idler.bot.leave();
});

await test('A giver remembers broken promises and betrayal; a board and a stranger\'s giver do not', async () => {
  await calm();
  const p = await player('Thất Hứa', VALDOR);
  const first = await ask(p, VALDOR);
  assert.ok(first.offers.length === 3 && /^Có mấy việc/.test(first.text));
  for (let i = 0; i < 2; i++) {
    const { offers } = await ask(p, VALDOR);
    await accept(p, offers[0].id);
    p.bot.act({ kind: 'questAbandon', questId: offers[0].id });
    await until('dropped', () => p.bot.eventsOf('questEnded').length === i + 1);
  }
  const lapse = () => app.db!.query(`update character_quests set status = 'declined', finished_at = now() where character_id = $1 and status = 'offered'`, [p.login.characterId]);
  await lapse();
  const wary = await ask(p, VALDOR);
  assert.match(wary.text, /bỏ dở 2 việc/);
  assert.equal(wary.offers.length, 2);
  assert.doesNotMatch((await ask(p, BOUNTY)).text, /bỏ dở/);
  assert.doesNotMatch((await ask(p, MARKET)).text, /bỏ dở/);

  await app.db!.query(`insert into character_flags (character_id, flag, set_at) values ($1, $2, now() - interval '1 hour')`, [p.login.characterId, `harmed:${elira.id}`]);
  await lapse();
  const cold = await ask(p, VALDOR);
  assert.match(cold.text, /chưa quên bạn đã quay lưng/);
  assert.equal(cold.offers.length, 1);
  await app.db!.query(
    `insert into character_quests (character_id, giver_id, status, objective, title, body, reward, x, z, region, because, scores, seconds, level, accepted_at, expires_at, finished_at, claim_op)
     select $1, $2, 'claimed', '{"kind":"kill","monster":"slime","count":1}', '', '', '{}', 0, 0, '', '[]', '{}', 1, 1, now(), now(), now(), gen_random_uuid() from generate_series(1, 5)`,
    [p.login.characterId, VALDOR.id],
  );
  await lapse();
  const forgiven = await ask(p, VALDOR);
  assert.ok(forgiven.offers.length === 3 && !/quay lưng/.test(forgiven.text), forgiven.text);
  await p.bot.leave();
});

await test('The dead stay dead; others take over in their time, sooner once a camp is cleared, and never all at once', async () => {
  await calm();
  const T = worldTime();
  const age = (hours: number) => app.db!.query(`update npcs set died_at = now() - make_interval(hours => $1) where status = 'dead'`, [hours]);
  const ids = async () => (await rows<{ id: string }>('select id from npcs order by id')).map((r) => r.id);
  const turn = () => world().turn(T, PACE);
  const before = await ids();
  const p = await player('Người Quen', VALDOR);
  await finish(await stageConvoy(), 'killed', { [p.login.characterId]: 300 });
  await turn();
  assert.deepEqual(await ids(), before, 'a time of mourning');
  await app.db!.query(`insert into character_flags (character_id, flag) values ($1, $2)`, [p.login.characterId, `harmed:${elira.id}`]);
  await until('people mourn', () => app.server.worldEvents!.rumours().some((r) => /để tang Công chúa Elira/.test(r)), 40_000);

  // Half the time is enough once players have cleared the robbers off the road.
  await age(90);
  await turn();
  assert.deepEqual(await ids(), before);
  await finish(await world().start((id) => startCamp(id, elira.road, crows, 1, 900, 4, T), T), 'saved');
  await Promise.all([turn(), turn(), turn()]);
  const heir = travellerById(`${elira.id}.2`)!;
  assert.deepEqual((await ids()).filter((id) => !before.includes(id)), [heir.id]);
  await turn();
  assert.equal((await rows(`select 1 from event_log where kind = 'npc_succeeded' and subject_id = $1`, heir.id)).length, 1);
  assert.equal((await rows<{ status: string }>('select status from npcs where id = $1', elira.id))[0].status, 'dead');
  assert.ok((await world().history(5)).some((h) => h.text.includes(heir.name)));

  // They have heard of it, and their nation has not forgotten either.
  const standing = await world().standing(p.login.characterId, heir.id, 'valdoria');
  assert.deepEqual([standing.wronged, standing.kin], [false, { name: elira.name, saved: false, wronged: true }]);
  await app.db!.query(`update character_flags set flag = $2 where character_id = $1`, [p.login.characterId, `harmed:${heir.id}`]);
  assert.equal((await quests().offers(p.entry.owner!, VALDOR.id, 40, () => [])).dealings.betrayed, true);
  await p.bot.leave();

  // They travel like anyone else, and quests know them.
  await stage((id) => startConvoy(id, heir, crows, 1, 5, worldTime() - 5));
  const q = await player('Đi Cùng', VALDOR);
  assert.ok((await ask(q, VALDOR)).offers.some((o) => o.title === `Hộ tống ${heir.name}`));
  await q.bot.leave();

  // Everybody dead at once: one of them is replaced straight away, the others in their time.
  await app.db!.script(`update npcs set event_id = null; delete from event_reports; delete from world_events; update npcs set status = 'dead', died_at = now();`);
  const n = (await ids()).length;
  for (let i = 0; i < 3; i++) await turn();
  assert.deepEqual([(await ids()).length, (await ids()).includes('npc_merchant_bastian.2')], [n + 1, true]);
});

await test('A region that used to be hunted in and is not any more fills with monsters', async () => {
  await app.db!.script(`delete from hunt_stats;
    insert into hunt_stats (day, region, monster_id, kills) select (now() at time zone 'utc')::date - d, '2', 'slime', 200 from generate_series(3, 8) d;
    insert into hunt_stats (day, region, monster_id, kills) values ((now() at time zone 'utc')::date, '3', 'slime', 5000);`);
  await app.stop();
  app = await startServer(db.url, LIVE);
  const pressure = (r: string) => app.server.quests!.pressure(r);
  assert.ok(pressure('2') > 0.9 && pressure('3') < -0.9 && pressure('4') === 0, `${pressure('2')} ${pressure('3')}`);
  const [two] = (await quests().regionHunts()).filter((h) => h.region === '2');
  assert.ok(two.usual > 250 && two.usual <= 400, `${two.usual}`);
  assert.equal(app.server.queue.failures, 0);
});

await app.stop();
db.cleanUp();
done();
process.exit(0);
