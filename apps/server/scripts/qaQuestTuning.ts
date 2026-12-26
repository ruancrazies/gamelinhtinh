/** Learning from finished quests against a real database, and the administrator's page (`npm run qa:quests`). */
import assert from 'node:assert/strict';
import { giverById } from '../../../packages/shared/src/quests/givers.ts';
import { TuningStore } from '../src/db/tuningStore.ts';
import { api, connect, newCharacter, startServer, suite, testDatabase, until, type Login } from './lib/onlineHarness.ts';

const { test, done } = suite('Quest tuning QA');
const database = await testDatabase();
const TOKEN = 'qa-admin-token-qa-admin-token';
// Learning is asked for by the checks, never by the clock.
const start = () => startServer(database.url, { learnSeconds: 0, adminToken: TOKEN });
let app = await start();
let tuning = new TuningStore(app.db!);

const people: Login[] = [];
for (let i = 0; i < 12; i++) people.push(await newCharacter(app, `Người ${i}`));

interface Past {
  readonly status: 'claimed' | 'abandoned' | 'expired' | 'declined';
  readonly level?: number;
  readonly deaths?: number;
  readonly progress?: number;
  readonly revision?: number;
  readonly source?: string;
  readonly daysAgo?: number;
  readonly monster?: string;
}
/** A finished quest, as the game would have left it. */
const past = (who: Login, p: Past) =>
  app.db!.query(
    `insert into character_quests (character_id, giver_id, source, status, objective, title, body, reward, x, z, region, because, scores, seconds, level, progress, deaths, tuning_revision,
       offered_at, accepted_at, expires_at, finished_at, claim_op)
     select $1, 'hub_market', $2, $3, $4, 'QA', 'QA', '{"exp":1,"gold":1,"items":[],"reputation":0}', 0, 0, '1', '["qa"]', '{}', 3600, $5, $6, $7, $8,
       t.at, case when $3 <> 'declined' then t.at end, case when $3 <> 'declined' then t.at + interval '1 hour' end, t.at + interval '30 minutes', case when $3 = 'claimed' then gen_random_uuid() end
     from (select now() - make_interval(days => $9) as at) t`,
    [who.characterId, p.source ?? 'giver', p.status, JSON.stringify({ kind: 'kill', monster: p.monster ?? 'slime', count: 8 }), p.level ?? 12, p.progress ?? 3, p.deaths ?? 1, p.revision ?? 0, p.daysAgo ?? 0],
  );
const forget = () => app.db!.query('delete from character_quests');
const learn = async () => (await tuning.learn(0)).map((l) => [l.key, l.after]);
const value = async (key: string) => (await tuning.load()).values.get(key);
const SLIME = 'amount|kill:slime|10';
const admin = (method: 'GET' | 'POST', path: string, body?: unknown, token = TOKEN) => api(app, method, `/admin/api/${path}`, body, { authorization: `Bearer ${token}` });

await test('One account, old quests, quests given up unseen and too few people teach nothing', async () => {
  for (let i = 0; i < 60; i++) await past(people[0], { status: 'abandoned' });
  assert.deepEqual(await learn(), []);
  await forget();
  for (const p of people) {
    await past(p, { status: 'abandoned', daysAgo: 20 });
    await past(p, { status: 'abandoned', deaths: 0, progress: 0 });
  }
  assert.deepEqual(await learn(), []);
  await forget();
});

await test('When most fail, less is asked, once per change however many processes learn; it waits for new evidence', async () => {
  for (const [i, p] of people.entries()) await past(p, { status: i < 4 ? 'claimed' : 'abandoned' });
  await app.db!.query('update tuning_state set learned_at = null');
  const other = new TuningStore(app.db!);
  const lessons = (await Promise.all([tuning.learn(900), other.learn(900), tuning.learn(900)])).flat();
  assert.deepEqual(lessons.map((l) => [l.key, l.before, l.after]), [[SLIME, 1, 0.9]]);
  assert.match(lessons[0].because, /Chỉ 33% trong 12 người làm xong/);
  assert.deepEqual(await learn(), [], 'the same quests are not counted twice');
  const { revision } = await tuning.load();
  for (const p of people) await past(p, { status: 'abandoned', revision: revision - 1 });
  assert.deepEqual(await learn(), [], 'offered before the change was known');
  for (const p of people) await past(p, { status: 'abandoned', revision });
  assert.deepEqual(await learn(), [[SLIME, 0.7]]);
});

await test('What was learned survives a restart and shapes what a player is offered', async () => {
  await forget();
  await app.stop();
  app = await start();
  tuning = new TuningStore(app.db!);
  assert.equal(await value(SLIME), 0.7);
  const { revision } = await tuning.load();
  await app.db!.query('update characters set level = 12');
  const market = giverById('hub_market')!;
  const { bot, entry } = await connect(app, { login: people[0] });
  entry.sim.spawnAt(market.x, market.z, 0);
  bot.act({ kind: 'questAsk', giverId: market.id });
  await until('offers', () => bot.eventsOf('questOffers').length > 0);
  const rows = (await app.db!.query<{ tuning_revision: string | number }>('select tuning_revision from character_quests')).rows;
  assert.ok(rows.length > 0 && rows.every((r) => Number(r.tuning_revision) === revision));
  await bot.leave();
  await forget();
});

await test('The page needs the key, gives nothing away without it, and is absent when no key is set', async () => {
  const page = await fetch(`http://${app.host}:${app.port}/admin`);
  const html = await page.text();
  const nonce = /script-src 'nonce-([^']+)'/.exec(page.headers.get('content-security-policy') ?? '')?.[1];
  assert.ok(page.status === 200 && nonce && html.includes(`<script nonce="${nonce}">`) && !html.includes('{{') && !html.includes(TOKEN));
  for (const token of ['', 'wrong', `${TOKEN}x`]) assert.equal((await admin('GET', 'overview', undefined, token)).status, 401);
  assert.equal((await admin('POST', 'tuning', { action: 'pause' }, 'wrong')).status, 401);
  assert.equal((await api(app, 'GET', '/admin/api/overview', undefined, { authorization: `Bearer ${people[0].token}` })).status, 401, 'a player is no administrator');
  const cross = await fetch(`http://${app.host}:${app.port}/admin/api/overview`, { headers: { authorization: `Bearer ${TOKEN}`, origin: 'http://localhost:9999' } });
  assert.equal(cross.headers.get('access-control-allow-origin'), null);
  await cross.text();
  const closed = await startServer(null);
  for (const path of ['/admin', '/admin/api/overview']) assert.equal((await api(closed, 'GET', path, undefined, { authorization: `Bearer ${TOKEN}` })).status, 404);
  await closed.stop();
});

await test('The administrator sees why, and can lock, reset, pause and go back; all of it is written down', async () => {
  const seen = await admin('GET', 'overview');
  assert.equal(seen.status, 200);
  assert.ok(seen.body.tuning.values.some((v: { key: string; name: string; value: number }) => v.key === SLIME && v.value === 0.7 && /^Số lượng: Diệt .+, từ cấp 10$/.test(v.name)));
  assert.match(seen.body.tuning.changes[0].because, /người làm xong/);
  assert.ok(!JSON.stringify(seen.body).includes('Người 0'), 'no names of players');
  const [second, first] = seen.body.tuning.changes.map((c: { revision: number }) => c.revision);

  const act = async (body: Record<string, unknown>, status = 200) => assert.equal((await admin('POST', 'tuning', body)).status, status, JSON.stringify(body));
  await act({ action: 'lock', key: SLIME });
  const failing = async () => {
    const { revision } = await tuning.load();
    for (const p of people) await past(p, { status: 'abandoned', revision });
  };
  await failing();
  assert.deepEqual(await learn(), [], 'locked');
  await act({ action: 'revert', revision: 0 });
  assert.equal(await value(SLIME), 0.7, 'a lock also holds against going back');
  await act({ action: 'unlock', key: SLIME });
  await act({ action: 'pause' });
  assert.deepEqual(await learn(), [], 'paused');
  await act({ action: 'resume' });
  await act({ action: 'revert', revision: first });
  assert.equal(await value(SLIME), 0.9);
  assert.deepEqual(await learn(), [], 'going back asks for new evidence');
  await act({ action: 'revert', revision: second });
  assert.equal(await value(SLIME), 0.7);
  await act({ action: 'reset', key: SLIME });
  assert.equal(await value(SLIME), 1);

  for (const bad of [{ action: 'lock', key: 'reward|kill:slime' }, { action: 'lock' }, { action: 'reset', key: { a: 1 } }, { action: 'revert', revision: 1e9 }, { action: 'revert', revision: -1 }, { action: 'revert' }, { action: 'set', key: SLIME }, {}]) await act(bad, 400);
  const log = (await tuning.changes(50)).map((c) => `${c.author} ${c.action}`).reverse();
  assert.deepEqual(log, ['server learn', 'server learn', 'admin lock', 'admin unlock', 'admin pause', 'admin resume', 'admin revert', 'admin revert', 'admin reset']);
  await assert.rejects(app.db!.query('delete from quest_tuning_log'), /append-only/);
});

await test('Late quests get more time, disliked work is offered less, unwanted invitations come less often', async () => {
  await forget();
  const { revision } = await tuning.load();
  for (const p of people) {
    await past(p, { status: 'expired', revision, level: 25 });
    await past(p, { status: 'declined', revision, source: 'trail' });
    for (const status of ['declined', 'declined', 'declined'] as const) await past(p, { status, revision, monster: 'giant_rat' });
  }
  assert.deepEqual(Object.fromEntries(await learn()), { 'amount|kill:slime|20': 0.8, 'appeal|kill:giant_rat': -0.1, 'appeal|kill:slime': 0.1, 'chance|trail': 0.8, 'time|kill': 1.25 });
  await forget();
});

await test('Learning and the page stay quick with a season of quests', async () => {
  await app.db!.query(
    `insert into character_quests (character_id, giver_id, status, objective, title, body, reward, x, z, region, because, scores, seconds, level, offered_at, finished_at)
     select c.id, 'hub_market', 'declined', '{"kind":"kill","monster":"slime","count":8}', 'QA', 'QA', '{"exp":1,"gold":1,"items":[],"reputation":0}', 0, 0, '1', '["qa"]', '{}', 3600, 12, now(), now()
     from characters c, generate_series(1, 4000)`,
  );
  const t0 = performance.now();
  await tuning.learn(0);
  const learned = performance.now() - t0;
  const t1 = performance.now();
  assert.equal((await admin('GET', 'overview')).status, 200);
  console.log(`      48,000 quests: learning ${Math.round(learned)} ms, page ${Math.round(performance.now() - t1)} ms`);
  assert.ok(learned < 5000);
});

await test('Guessing the key is slowed down', async () => {
  const tries = await Promise.all(Array.from({ length: 80 }, (_, i) => admin('GET', 'overview', undefined, `guess-${i}`)));
  assert.ok(tries.some((r) => r.status === 429) && tries.every((r) => r.status === 429 || r.status === 401));
});

await app.stop();
database.cleanUp();
done();
