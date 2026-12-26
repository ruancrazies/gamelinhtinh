/** Rules for lines and tales that somebody else wrote (`npm run qa:quests`). */
import assert from 'node:assert/strict';
import { DEFAULT_SEED as SEED } from '../src/constants.ts';
import { ITEMS, MONSTERS } from '../src/gameData.ts';
import { giverById, QUEST_GIVERS } from '../src/quests/givers.ts';
import { questOffers, surveyPrey, type Prey, type QuestSituation } from '../src/quests/questRules.ts';
import { readTale, taleStillTrue, taleWork, type Tale, type TaleSituation } from '../src/quests/tales.ts';
import { usualWork } from '../src/quests/questRules.ts';
import { lineKey, lineProblem, OCCASIONS, proseProblem, readLineKey, say, type OccasionId } from '../src/quests/wording.ts';

let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed++;
  console.log(`  ok  ${name}`);
}
console.log('Quest writing QA');

const market = giverById('hub_market')!;
const prey = surveyPrey(market, SEED);
const preyOf = (): readonly Prey[] => prey;

test('The built-in lines pass the rules set for others', () => {
  for (const [id, o] of Object.entries(OCCASIONS)) for (const line of o.lines) assert.equal(lineProblem(id as OccasionId, line), null, `${id}: ${line}`);
});

test('A line may not bring numbers, rewards, directions, names, links or markup, nor lose a name', () => {
  const good = 'Trời ơi, {monster} lại mò tới sát hàng rào rồi, ai đó giúp với!';
  assert.equal(lineProblem('giver.idle', good), null);
  const bad = [
    'Trời ơi, chúng lại mò tới sát hàng rào rồi, ai đó giúp với!',
    `${good} {gold}`, `{monster} ${good}`, `${good} Diệt 5 con nhé.`, `${good} Tôi thưởng hậu hĩnh.`, `${good} Có vàng cho bạn.`, `${good} Chúng ở phía bắc.`,
    `${good} Hãy hỏi Công chúa Elira.`, `${good} Elira đang chờ.`, `${good} Nhà bà Hạnh sợ lắm.`, `${good} Nhớ tới gặp Giáo sứ Serafina.`, `${good} Cả Mandragora nữa.`, `${good} <b>Nhanh</b>`, `${good} http://a.b`, `${good} 快点`, `${good}\nNhanh lên.`, `${good} `, '{monster}!', `${good} ${'Nhanh lên. '.repeat(30)}`.trim(),
  ];
  for (const line of bad) assert.notEqual(lineProblem('giver.idle', line), null, line);
  assert.equal(lineProblem('camp.clear', '{gang} dựng trại sát đường {road}, đi một mình không ổn đâu.'), null);
  assert.notEqual(lineProblem('camp.clear', 'Lũ {gang} dựng trại sát đường {road}, đi một mình không ổn đâu.'), null);
  assert.equal(proseProblem('Cánh đồng vắng lặng, chẳng còn tiếng chim nào nữa.', [10, 100]), null);
});

test('Written lines are used next to the built-in ones, with the facts filled in, the same for the same seed', () => {
  const said: string[] = [];
  const key = lineKey('giver.idle', 'slime');
  const book = { linesFor: (k: string) => (k === key ? ['{monster} bò đầy ngoài ruộng kìa.'] : []), said: (k: string) => void said.push(k) };
  const seen = new Set<string>();
  for (let seed = 0; seed < 40; seed++) {
    const line = say(book, 'giver.idle', { monster: 'Chất nhờn' }, seed, 'slime');
    assert.equal(line, say(book, 'giver.idle', { monster: 'Chất nhờn' }, seed, 'slime'));
    assert.doesNotMatch(line, /[{}]|undefined/);
    seen.add(line);
  }
  assert.equal(seen.size, 2);
  assert.ok(said.every((k) => k === key));
  assert.equal(readLineKey('giver.idle|nobody'), null);
  assert.equal(readLineKey('toString'), null);
  assert.equal(readLineKey('folk.letter|slime'), null);
});

test('Lines change words only: goal, reward, place and time stay the same', () => {
  const s: QuestSituation = { giver: market, prey, level: 12, seed: 5, recent: new Set(), hunts: () => ({ kills: 0, deaths: 0 }), stock: () => 0 };
  const said: string[] = [];
  const book = { linesFor: (k: string) => Array.from({ length: 50 }, (_, i) => `${readLineKey(k)!.occasion.lines[0]} ${'a'.repeat(i + 1)}`), said: (k: string) => void said.push(k) };
  for (let seed = 0; seed < 30; seed++) {
    said.length = 0;
    const plain = questOffers({ ...s, seed });
    const worded = questOffers({ ...s, seed, lines: book });
    assert.deepEqual(worded.map((d) => ({ ...d, text: '' })), plain.map((d) => ({ ...d, text: '' })));
    assert.equal(said.length, worded.length, 'only what is said counts');
  }
});

const near = [...prey].sort((a, b) => a.levelMin - b.levelMin);
const [first, second] = near;
const goods = near.find((p) => usualWork(p.monster).goods.length > 0)!;
const thing = usualWork(goods.monster).goods[0];
const LINE = 'Người gác cổng kể rằng đêm qua có tiếng động lạ ngoài đồng, hãy ra xem giúp tôi.';
const raw = () => ({
  giverId: market.id,
  title: 'Tiếng động trong đêm',
  steps: [
    { kind: 'visit', monster: first.monster, item: '', count: 1, look: 'tracks', title: 'Ra xem ngoài đồng', line: LINE, found: 'Cỏ rạp xuống thành một vệt dài, bùn còn ướt nguyên.' },
    { kind: 'gather', monster: goods.monster, item: thing.item, count: thing.count[0], look: 'tracks', title: 'Lấy mẫu về soi', line: LINE, found: '' },
    { kind: 'kill', monster: second.monster, item: '', count: usualWork(second.monster).kill[1], look: 'tracks', title: 'Trả lại yên bình', line: LINE, found: '' },
  ] as Array<Record<string, unknown>>,
});
const read = (change: (t: ReturnType<typeof raw>) => void) => {
  const t = raw();
  change(t);
  return readTale(t, preyOf);
};

test('A tale about real things is accepted; anything invented, too much or out of place is turned down', () => {
  const ok = readTale(raw(), preyOf);
  assert.ok('plan' in ok, JSON.stringify(ok));
  assert.equal(ok.plan.level, Math.max(1, first.levelMin, goods.levelMin, second.levelMin));
  const stranger = [...MONSTERS.keys()].find((m) => !prey.some((p) => p.monster === m))!;
  const other = [...ITEMS.keys()].find((i) => !usualWork(goods.monster).goods.some((g) => g.item === i))!;
  const wrong: Array<(t: ReturnType<typeof raw>) => void> = [
    (t) => (t.giverId = 'giver_nowhere'), (t) => (t.giverId = 'hub_job_board'), (t) => t.steps.splice(1), (t) => t.steps.push(...raw().steps), (t) => (t.steps[0].monster = stranger), (t) => (t.steps[2].monster = 7),
    (t) => (t.steps[1].item = other), (t) => (t.steps[1].count = 9999), (t) => (t.steps[2].count = 0), (t) => (t.steps[2].count = 2.5), (t) => (t.steps[2].kind = 'event'), (t) => (t.steps[0].look = 'gold'),
    (t) => (t.steps[0].found = ''), (t) => (t.steps[1] = { ...t.steps[2] }), (t) => (t.title = 'X'), (t) => (t.title = '<script>alert</script>'), (t) => (t.steps[0].line = `${LINE} Tôi sẽ thưởng lớn.`), (t) => (t.steps[0].line = `${LINE} ${MONSTERS.get(stranger)!.nameVi} đấy.`),
  ];
  for (const [i, change] of wrong.entries()) assert.ok('problem' in read(change), `case ${i}`);
  for (const junk of [null, 1, 'x', [], {}, { steps: [null, 1] }, { giverId: market.id, steps: [null, {}] }]) assert.ok('problem' in readTale(junk, preyOf));
});

test('A tale is told step by step, once, to those strong enough, and pays like other quests', () => {
  const ok = readTale(raw(), preyOf);
  assert.ok('plan' in ok);
  const tale: Tale = { ...ok.plan, id: 't1' };
  const at = (over: Partial<TaleSituation> = {}): TaleSituation => ({ giver: market, prey, level: Math.max(12, tale.level), seed: 3, recent: new Set(), dry: () => true, tales: [tale], told: new Map(), ...over });
  const step = (n: number) => taleWork(at({ told: new Map([['t1', n]]) }));
  const parts = [step(0)!, step(1)!, step(2)!];
  assert.deepEqual(parts.map((p) => p.tale), [0, 1, 2].map((s) => ({ id: 't1', step: s })));
  assert.deepEqual(parts.map((p) => p.objective.kind), ['visit', 'gather', 'kill']);
  for (const p of parts) assert.ok(p.text.startsWith(LINE) && p.text.includes('Tìm ở ') && p.reward.exp > 0 && p.reward.gold > 0 && !/undefined|\s{2}/.test(p.text), p.text);
  assert.match(parts[2].text, /Diệt \d+ /);
  assert.equal(step(3), null, 'told');
  assert.equal(step(-1), null, 'busy with a part of it');
  assert.equal(taleWork(at({ level: tale.level * 2 + 21 })), null, 'too simple for them');
  assert.equal(taleWork(at({ giver: QUEST_GIVERS.find((g) => g.id !== market.id && g.trades)! })), null);
  assert.ok(taleStillTrue([parts[0]], at()));
  assert.ok(!taleStillTrue([parts[0]], at({ told: new Map([['t1', 1]]) })), 'the next part is due');
  assert.ok(!taleStillTrue([], at()) && !taleStillTrue([parts[0]], at({ tales: [] })), 'new or withdrawn');
  // No better paid than the same hunt out of the daily work.
  const hunt = parts[2];
  assert.equal(hunt.objective.kind, 'kill');
  for (let seed = 0; seed < 200; seed++) {
    const same = questOffers({ giver: market, prey, level: at().level, seed, recent: new Set(), hunts: () => ({ kills: 0, deaths: 0 }), stock: () => 0, kinds: ['kill'] }).find((d) => d.objective.kind === 'kill' && d.objective.monster === second.monster && d.objective.count === hunt.objective.count);
    if (same) return assert.deepEqual(hunt.reward, same.reward);
  }
  assert.fail('no such hunt came up');
});

console.log(`\n${passed} checks passed.`);
