/** Lines and tales from a language model, against a stand-in for the model and a real database (`npm run qa:quests`). */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { DEFAULT_SEED } from '../../../packages/shared/src/constants.ts';
import { giverById } from '../../../packages/shared/src/quests/givers.ts';
import { surveyPrey, usualWork } from '../../../packages/shared/src/quests/questRules.ts';
import { WriterStore } from '../src/db/writerStore.ts';
import { api, connect, newCharacter, startServer, suite, testDatabase, until } from './lib/onlineHarness.ts';

const { test, done } = suite('Quest writer QA');
const TOKEN = 'qa-admin-token-qa-admin-token';
const KEY = 'qa-not-a-real-key';
const market = giverById('hub_market')!;
const prey = surveyPrey(market, DEFAULT_SEED).sort((a, b) => a.levelMin - b.levelMin);

// ------------------------------------------------------------------------- the stand-in

interface Asked {
  readonly model: string;
  readonly store: boolean;
  readonly input: string;
  readonly key: string | undefined;
}
const asked: Asked[] = [];
type Answer = { readonly status?: number; readonly json?: unknown; readonly state?: string; readonly raw?: string } | 'silence';
let answer: (a: Asked) => Answer = () => ({ json: { lines: [] } });
const model = createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    const a = { ...(JSON.parse(body) as Asked), key: req.headers['x-goog-api-key'] as string | undefined };
    asked.push(a);
    const say = answer(a);
    if (say === 'silence') return;
    res.writeHead(say.status ?? 200, { 'content-type': 'application/json' });
    if ((say.status ?? 200) >= 400) return res.end(JSON.stringify({ error: { status: 'QA_ERROR', message: `echo ${KEY}` } }));
    res.end(
      say.raw ??
        JSON.stringify({
          status: say.state ?? 'completed',
          steps: [{ type: 'thought' }, { type: 'model_output', content: [{ type: 'text', text: JSON.stringify(say.json) }] }],
          usage: { total_input_tokens: 1000, total_output_tokens: 300, total_thought_tokens: 100 },
        }),
    );
  });
});
await new Promise<void>((r) => model.listen(0, '127.0.0.1', r));
const geminiUrl = `http://127.0.0.1:${(model.address() as AddressInfo).port}/`;

const database = await testDatabase();
const start = (over = {}) => startServer(database.url, { learnSeconds: 0, adminToken: TOKEN, geminiKey: KEY, geminiUrl, taleSeconds: 0, ...over });
let app = await start();
let store = new WriterStore(app.db!);
const admin = (body?: unknown) => api(app, body ? 'POST' : 'GET', body ? '/admin/api/writer' : '/admin/api/overview', body, { authorization: `Bearer ${TOKEN}` });
const state = async () => (await store.overview());
/** Has the writer take a turn and waits for its end. */
async function turn(): Promise<void> {
  await until('the writer is idle', async () => !(await state()).busy);
  await app.db!.query('update writer_state set last_error = null');
  const calls = asked.length;
  assert.equal((await admin({ action: 'hurry' })).status, 200);
  await until('a call', () => asked.length > calls);
  await until('the end of the turn', async () => !(await state()).busy);
}
const wish = async (key: string) => {
  await app.db!.query('delete from quest_line_wishes');
  await store.addUses(new Map([[key, 3]]));
};
const SLIME = 'giver.idle|slime';

await test('Good lines are kept, bad ones are not; the model gets no player names and nothing is stored there', async () => {
  const who = await newCharacter(app, 'Tên Riêng Tư');
  await app.db!.query('update characters set level = 12 where id = $1', [who.characterId]);
  await wish(SLIME);
  answer = () => ({ json: { lines: ['{monster} bò đầy ngoài ruộng, chẳng ai dám ra gặt lúa nữa.', 'Diệt 5 {monster} giúp tôi, tôi thưởng vàng.', 'Chúng bò khắp nơi rồi, giúp tôi với!', 7, '<b>{monster}</b> kìa, mau dọn đi giúp tôi.'] } });
  await turn();
  const s = await state();
  assert.deepEqual(s.lines.map((l) => l.body), ['{monster} bò đầy ngoài ruộng, chẳng ai dám ra gặt lúa nữa.']);
  assert.equal(s.error, null);
  assert.ok(Math.abs(s.spent - (1000 * 0.3 + 400 * 2.5) / 1e6) < 1e-9, `${s.spent}`);
  const [a] = asked;
  assert.equal(a.key, KEY);
  assert.equal(a.store, false);
  assert.equal(a.model, 'gemini-3.5-flash-lite');
  assert.ok(!asked.some((x) => x.input.includes('Tên Riêng Tư') || x.input.includes(KEY)));
});

await test('The game uses them, and what players hear decides what is written next', async () => {
  await app.db!.query('delete from quest_line_wishes');
  const { bot, entry } = await connect(app, { login: await newCharacter(app, 'Người nghe') });
  entry.sim.spawnAt(market.x, market.z, 0);
  bot.act({ kind: 'questAsk', giverId: market.id });
  await until('offers', () => bot.eventsOf('questOffers').length > 0);
  for (const o of bot.eventsOf('questOffers')[0].offers) assert.doesNotMatch(o.title + o.text, /[{}]|undefined/);
  await bot.leave();
  app.server.quests!.stop();
  await until('uses', async () => (await store.wishes(10)).length > 0);
  assert.ok((await store.wishes(10)).every((w) => /^giver\.\w+\|/.test(w.key)));
});

await test('A full set gives way to new lines slowly; a removed line never comes back', async () => {
  const many = (n: number) => Array.from({ length: 6 }, (_, i) => `{monster} lại tới, ${'rất '.repeat(n * 6 + i + 1)}đông, làm ơn giúp.`);
  for (let n = 0; n < 3; n++) await store.addLines(SLIME, 'qa', many(n));
  const live = (await state()).lines.filter((l) => l.key === SLIME);
  assert.equal(live.length, 12);
  assert.equal((await admin({ action: 'remove', id: live[0].id })).status, 200);
  assert.equal((await admin({ action: 'remove', id: live[0].id })).status, 400);
  assert.equal(await store.addLines(SLIME, 'qa', [live[0].body]), 0);
  await store.addUses(new Map([[SLIME, 5]]));
  assert.ok(!(await store.wishes(10)).some((w) => w.key === SLIME), 'enough lines, hardly used');
});

await test('Errors, nonsense and cut answers change nothing in the game; a refusal costs nothing and is not repeated at once', async () => {
  const before = (await state()).lineCount;
  for (const [say, error] of [[{ status: 400 }, /400 QA_ERROR/], [{ status: 429 }, /429/], [{ status: 503 }, /503/]] as const) {
    await wish('giver.idle|kobold');
    const { spent } = await state();
    answer = () => say;
    await turn();
    const s = await state();
    assert.match(s.error!, error);
    assert.ok(!s.error!.includes(KEY));
    assert.ok(s.resting);
    assert.equal(s.spent, spent, 'errors are not charged');
    assert.equal(await store.take(1), false, 'resting');
  }
  for (const say of [{ raw: 'not json' }, { raw: '[]' }, { json: { lines: 'x' } }, { json: { lines: ['{monster} đông quá rồi, giúp tôi một tay với.'] }, state: 'incomplete' }]) {
    await wish('giver.idle|kobold');
    answer = () => say;
    await turn();
    assert.equal((await state()).error, null);
  }
  assert.equal((await state()).lineCount, before);
});

await test('The monthly limit holds, also when several want to spend at once', async () => {
  const { spent } = await state();
  const got = await Promise.all(Array.from({ length: 10 }, () => store.reserve('lines', 'gemini-helium', 1, spent + 3.5)));
  assert.equal(got.filter((x) => x !== null).length, 3);
  await app.db!.query(`update writer_calls set called_at = now() - interval '32 days' where cost_usd = 1`);
  assert.ok(Math.abs((await state()).spent - spent) < 1e-9, 'a new month starts at nothing');
  await app.db!.query(`insert into writer_calls (purpose, model, cost_usd) values ('lines', 'qa', 5)`);
  await wish('giver.idle|kobold');
  await until('idle', async () => !(await state()).busy);
  const calls = asked.length;
  await admin({ action: 'hurry' });
  await until('the reason', async () => /mức chi/.test((await state()).error ?? ''));
  assert.equal(asked.length, calls, 'nobody was asked');
  await app.db!.query(`delete from writer_calls where model = 'qa'`);
});

await test('One process writes at a time, and a pause stops all of them', async () => {
  await store.hurry();
  await until('idle', async () => !(await state()).busy);
  const got = await Promise.all(Array.from({ length: 5 }, () => new WriterStore(app.db!).take(60)));
  assert.equal(got.filter(Boolean).length, 1);
  await store.release(null);
  await admin({ action: 'pause' });
  assert.equal(await store.take(60), false);
  await admin({ action: 'resume' });
  assert.equal(await store.take(1), true);
  await store.release(null);
});

// ------------------------------------------------------------------------- tales

const LINE = 'Người gác cổng kể rằng đêm qua có tiếng động lạ ngoài đồng, hãy ra xem giúp tôi.';
/** A tale out of the places the request names. */
function taleFor(input: string, monsters = 2): unknown {
  const { noi } = JSON.parse(input) as { noi?: Array<{ giverId: string; monsters: Array<{ id: string; kill: { min: number } }> }> };
  if (!noi) return { lines: [] };
  const place = noi[0];
  return {
    giverId: place.giverId,
    title: 'Tiếng động trong đêm',
    because: 'Vùng này lâu rồi không ai săn.',
    steps: place.monsters.slice(0, monsters).map((m) => ({ kind: 'kill', monster: m.id, item: '', count: m.kill.min, look: 'tracks', title: 'Dọn đường về', line: LINE, found: '' })),
  };
}

await test('A tale waits for the administrator; an impossible one never gets that far', async () => {
  await app.stop();
  app = await start({ taleSeconds: 3600 });
  store = new WriterStore(app.db!);
  await until('idle', async () => !(await state()).busy);
  await app.db!.query('delete from quest_line_wishes');
  await app.db!.query('delete from tales');
  answer = (a) => ({ json: taleFor(a.input, 1) });
  await turn();
  assert.equal((await state()).tales.length, 0);
  answer = () => ({ status: 429 });
  await turn();
  assert.ok(await store.taleDue(3600), 'a busy model is asked again, not a day later');
  answer = (a) => ({ json: taleFor(a.input) });
  await turn();
  assert.equal(asked.at(-1)!.model, 'gemini-4-hydrogen');
  const [t] = (await state()).tales;
  assert.equal(t.status, 'proposed');
  assert.equal((await store.load()).tales.length, 0, 'not in the game yet');
  assert.equal((await admin({ action: 'reject', id: t.id })).status, 200);
  assert.equal((await admin({ action: 'approve', id: t.id })).status, 409);
  assert.equal((await admin({ action: 'approve', id: 'x' })).status, 400);
  assert.equal((await api(app, 'POST', '/admin/api/writer', { action: 'hurry' })).status, 401);
  await turn();
  assert.ok((JSON.parse(asked.at(-1)!.input) as { da_co: Array<{ status: string }> }).da_co.some((x) => x.status === 'rejected'));
});

await test('An approved tale is played step by step, survives a restart, and ends when withdrawn', async () => {
  await app.db!.query('delete from tales');
  const [a, b] = prey;
  const steps = [a, b].map((p) => ({ goal: { kind: 'kill' as const, monster: p.monster, count: usualWork(p.monster).kill[0] }, title: 'Dọn đường về', line: LINE }));
  const id = await store.propose({ title: 'Đường về làng', giverId: market.id, level: Math.max(a.levelMin, b.levelMin), steps }, 'qa', 'qa');
  assert.equal((await admin({ action: 'approve', id })).status, 200);
  const login = await newCharacter(app, 'Người kể');
  await app.db!.query('update characters set level = 15 where id = $1', [login.characterId]);
  let { bot, entry } = await connect(app, { login });
  const ask = async () => {
    entry.sim.spawnAt(market.x, market.z, 0);
    const n = bot.eventsOf('questOffers').length;
    bot.act({ kind: 'questAsk', giverId: market.id });
    await until('offers', () => bot.eventsOf('questOffers').length > n);
    return bot.eventsOf('questOffers').at(-1)!.offers.filter((o) => /^Dọn đường về/.test(o.title));
  };
  const finish = async (questId: string) => {
    bot.act({ kind: 'questAccept', questId });
    await until('it is taken on', () => bot.eventsOf('quests').at(-1)?.quests.some((q) => q.id === questId) ?? false);
    assert.equal((await ask()).length, 0, 'no second part meanwhile');
    const { objective } = bot.eventsOf('quests').at(-1)!.quests.find((q) => q.id === questId)!;
    assert.equal(objective.kind, 'kill');
    for (let i = 0; i < objective.count; i++) app.server.quests!.onKill([entry.id], { x: 0, z: 0, def: { id: (objective as { monster: string }).monster } });
    bot.act({ kind: 'questTurnIn', questId });
    await until('paid', () => bot.eventsOf('questEnded').some((e) => e.questId === questId && e.outcome === 'claimed'));
  };
  const [one] = await ask();
  assert.equal(one.title, 'Dọn đường về (1/2)');
  assert.ok(one.text.startsWith(LINE));
  await finish(one.id);

  await bot.leave();
  await app.stop();
  app = await start();
  store = new WriterStore(app.db!);
  ({ bot, entry } = await connect(app, { login }));
  const [two] = await ask();
  assert.equal(two.title, 'Dọn đường về (2/2)', 'at once, not after the old offers lapse');
  await finish(two.id);
  assert.equal((await ask()).length, 0, 'told once');
  const [t] = (await state()).tales;
  assert.deepEqual([t.begun, t.ended], [1, 1]);
  await bot.leave();

  const other = await newCharacter(app, 'Người đến sau');
  await app.db!.query('update characters set level = 15 where id = $1', [other.characterId]);
  ({ bot, entry } = await connect(app, { login: other }));
  assert.equal((await ask()).length, 1);
  assert.equal((await admin({ action: 'withdraw', id })).status, 200);
  assert.equal((await ask()).length, 0, 'gone at once');
  await bot.leave();
});

await test('A silent model does not hold up the game or the shutdown; without a key nobody is asked', async () => {
  await wish('giver.idle|kobold');
  answer = () => 'silence';
  await until('idle', async () => !(await state()).busy);
  const calls = asked.length;
  await admin({ action: 'hurry' });
  await until('a call', () => asked.length > calls);
  const { spent } = await state();
  const t0 = performance.now();
  await app.stop();
  assert.ok(performance.now() - t0 < 5000);
  app = await start({ geminiKey: null });
  store = new WriterStore(app.db!);
  const page = (await admin()).body;
  assert.equal(page.writer.setup, null);
  assert.equal(page.writer.busy, false, 'the turn was given back');
  assert.ok(spent > 0 && page.writer.spent === spent, 'what an unanswered call may have cost stays counted');
  assert.ok(!JSON.stringify(page).includes(KEY));
  assert.equal(asked.length, calls + 1);
});

await app.stop();
model.closeAllConnections();
model.close();
database.cleanUp();
done();
