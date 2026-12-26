/** What the client concludes from quest, gold and market messages (`npm run qa:quests`, last part). */
import assert from 'node:assert/strict';
import type { ItemView, QuestView, ServerGameEvent } from '../../../packages/shared/src/protocol.ts';
import { MAX_ACTIVE_QUESTS, OFFER_SECONDS } from '../../../packages/shared/src/quests/questRules.ts';
import { OnlineState } from '../src/net/OnlineState.ts';

let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed++;
  console.log(`  ok  ${name}`);
}

console.log('Quest state QA');

const GIVER = 'hub_market';
const quest = (id: string, over: Partial<QuestView> = {}): QuestView => ({
  id, giverId: GIVER, title: id, text: '', objective: { kind: 'kill', monster: 'slime', count: 3 },
  reward: { exp: 1, gold: 1, items: [], reputation: 0 }, x: 0, z: 0, seconds: 100, progress: 0, ...over,
});
const gather = quest('g', { objective: { kind: 'gather', item: 'sat', count: 4 } });
const item = (id: string, defId: string, count: number, loc: ItemView['loc']) => ({ id, defId, count, loc }) as ItemView;
const joined = { kind: 'joined', playerId: 'me', persistent: true, pvp: true } as unknown as ServerGameEvent;
const fresh = (): OnlineState => {
  const s = new OnlineState();
  s.apply(joined, 0);
  return s;
};

test('Kills come from the server, goods from the bag alone, and neither shows more than asked', () => {
  const s = fresh();
  s.apply({ kind: 'quests', quests: [quest('k'), gather] }, 10);
  assert.equal(s.quests[0].until, 110);
  s.apply({ kind: 'questProgress', questId: 'k', progress: 2, count: 3 }, 11);
  s.apply({ kind: 'inventory', items: [item('a', 'sat', 3, 'bag'), item('b', 'sat', 9, 'stash')] }, 11);
  assert.deepEqual(s.quests.map((q) => [s.doneOf(q), s.isReady(q)]), [[2, false], [3, false]]);
  s.apply({ kind: 'inventory', items: [item('a', 'sat', 3, 'bag'), item('c', 'sat', 5, 'bag')] }, 12);
  assert.deepEqual([s.doneOf(s.quests[1]), s.isReady(s.quests[1])], [4, true]);
});

test('The mark over a giver says what they want', () => {
  const s = fresh();
  assert.equal(s.markOf(GIVER, 0), 'work');
  s.apply({ kind: 'questOffers', giverId: GIVER, text: '', offers: [] }, 0);
  assert.equal(s.markOf(GIVER, 1), null, 'nothing to do here for now');
  assert.equal(s.markOf('hub_job_board', 1), 'work', 'others still have work');
  assert.equal(s.markOf(GIVER, OFFER_SECONDS + 1), 'work', 'worth asking again later');
  s.apply({ kind: 'quests', quests: [quest('k')] }, 1);
  assert.equal(s.markOf(GIVER, 2), 'waiting');
  s.apply({ kind: 'questProgress', questId: 'k', progress: 3, count: 3 }, 2);
  assert.equal(s.markOf(GIVER, 2), 'handIn');
  s.apply({ kind: 'quests', quests: Array.from({ length: MAX_ACTIVE_QUESTS }, (_, i) => quest(`q${i}`)) }, 3);
  assert.equal(s.markOf('hub_job_board', 3), null, 'a full journal takes no more');
});

test('An accepted offer leaves the list for good', () => {
  const s = fresh();
  s.apply({ kind: 'questOffers', giverId: GIVER, text: 'hi', offers: [quest('a'), quest('b')] }, 0);
  s.apply({ kind: 'quests', quests: [quest('a')] }, 1);
  s.apply({ kind: 'quests', quests: [] }, 2);
  assert.deepEqual(s.offers.get(GIVER)!.quests.map((q) => q.id), ['b']);
});

test('Joining again forgets the old journal, purse and prices; guests see no marks', () => {
  const s = fresh();
  s.apply({ kind: 'quests', quests: [quest('a')] }, 0);
  s.apply({ kind: 'gold', gold: 70, change: 70 }, 0);
  s.apply({ kind: 'market', giverId: GIVER, goods: [{ item: 'sat', stock: 5 }] }, 0);
  assert.deepEqual([s.gold, s.market?.stock.get('sat')], [70, 5]);
  s.apply({ ...joined, persistent: false } as ServerGameEvent, 1);
  assert.deepEqual([s.gold, s.quests.length, s.offers.size, s.market, s.markOf(GIVER, 1)], [0, 0, 0, null, null]);
});

test('Work that comes up by itself is answered with yes or no, and only the latest stays open', () => {
  const s = fresh();
  const comes = (id: string, now: number) => s.apply({ kind: 'questFound', quest: quest(id), answerSeconds: 60 }, now);
  comes('a', 0);
  comes('b', 5);
  assert.deepEqual(s.invitations.map((i) => i.fromId), ['b']);
  assert.deepEqual(s.answer(true), { kind: 'questAccept', questId: 'b' });
  comes('c', 6);
  assert.deepEqual(s.answer(false), { kind: 'questDecline', questId: 'c' });
  comes('d', 10);
  s.apply({ kind: 'quests', quests: [quest('d')] }, 11);
  assert.equal(s.invitations.length, 0, 'taken');
  comes('e', 20);
  s.dropExpired(81);
  assert.equal(s.invitations.length, 0, 'too late');
});

test('A spot to visit is done once the server says so', () => {
  const s = fresh();
  s.apply({ kind: 'quests', quests: [quest('v', { objective: { kind: 'visit', x: 1, z: 2, count: 1, found: 'x' } })] }, 0);
  assert.equal(s.isReady(s.quests[0]), false);
  s.apply({ kind: 'questProgress', questId: 'v', progress: 1, count: 1 }, 1);
  assert.equal(s.isReady(s.quests[0]), true);
});

console.log(`\n${passed} checks passed.`);
