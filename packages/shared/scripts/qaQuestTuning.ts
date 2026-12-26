/** What the server learns from quests, tried on simulated players (`npm run qa:quests`). */
import assert from 'node:assert/strict';
import { DEFAULT_SEED as SEED } from '../src/constants.ts';
import { MONSTERS } from '../src/gameData.ts';
import { usualStock } from '../src/quests/economy.ts';
import { giverById, QUEST_GIVERS } from '../src/quests/givers.ts';
import { KILLS_BY_TIER, questOffers, surveyPrey, type QuestDraft, type QuestSituation } from '../src/quests/questRules.ts';
import { LEVEL_BANDS, levelBand, lessons, MIN_ACCOUNTS, tasteOf, tuned, TUNING_LIMITS, tuningKind, UNTUNED, type Evidence, type Tuning } from '../src/quests/tuning.ts';
import { SeededRNG } from '../src/rng.ts';

let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed++;
  console.log(`  ok  ${name}`);
}

console.log('Quest tuning QA');

const KEY = 'amount|kill:slime|10';
const tuning = (values: Record<string, number>): Tuning => ({ revision: 1, values: new Map(Object.entries(values)) });
const prey = new Map(QUEST_GIVERS.map((g) => [g.id, surveyPrey(g, SEED)]));
const situation = (giverId: string, level: number, over: Partial<QuestSituation> = {}): QuestSituation => ({
  giver: giverById(giverId)!, prey: prey.get(giverId)!, level, seed: 7, recent: new Set(), hunts: () => ({ kills: 0, deaths: 0 }), stock: (item) => usualStock(giverId, item), ...over,
});

/** Accounts turn up one after another and do the quest once each; the server looks after each of them. `chance` is how likely one succeeds at this amount. */
function live(chance: (amount: number) => number, accounts: number, seed: number, deaths = 0): { value: number; moves: number[] } {
  const rng = new SeededRNG(seed);
  let value = 1;
  let votes: number[] = [];
  const moves: number[] = [];
  for (let i = 0; i < accounts; i++) {
    votes.push(rng.next() < chance(value) ? 1 : 0);
    const e: Evidence = { key: KEY, accounts: votes.length, rate: votes.reduce((a, b) => a + b, 0) / votes.length, deaths };
    for (const l of lessons([e], () => value)) {
      assert.ok(l.because.length > 0);
      value = l.after;
      moves.push(value);
      votes = [];
    }
  }
  return { value, moves };
}
const many = Array.from({ length: 200 }, (_, i) => i + 1);
const mean = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;

test('Too hard becomes easier until most people manage; easy work grows; both stay within their limits', () => {
  // The more there is to kill, the more people fail: 40% manage the usual number, 80% manage 60% of it.
  const hard = many.map((s) => live((a) => 1.4 - a, 150, s));
  const managed = mean(hard.map((r) => 1.4 - r.value));
  const easy = many.map((s) => live(() => 0.995, 150, s));
  const hopeless = many.map((s) => live(() => 0.02, 150, s));
  console.log(`      hard: amount ${mean(hard.map((r) => r.value)).toFixed(2)}, done by 40% -> ${Math.round(managed * 100)}%; easy: amount ${mean(easy.map((r) => r.value)).toFixed(2)}; hopeless: ${mean(hopeless.map((r) => r.value)).toFixed(2)}`);
  assert.ok(managed > 0.6);
  assert.ok(mean(easy.map((r) => r.value)) > 1.2);
  assert.ok(hopeless.every((r) => r.value === TUNING_LIMITS.amount.min));
  for (const r of [...hard, ...easy, ...hopeless]) assert.ok(r.moves.every((v) => v >= TUNING_LIMITS.amount.min && v <= TUNING_LIMITS.amount.max));
  assert.ok(live(() => 0.85, 150, 1, 3).value < 1, 'dying again and again counts, even when they finish');
});

test('Work that suits people is mostly left alone', () => {
  const runs = many.map((s) => live(() => 0.82, 150, s));
  const share = runs.filter((r) => r.moves.length === 0).length / runs.length;
  console.log(`      done by 82%: untouched in ${Math.round(share * 100)}% of ${runs.length} worlds, never further than ${Math.max(...runs.map((r) => Math.abs(r.value - 1))).toFixed(1)}`);
  assert.ok(share > 0.8);
});

test('A few people cannot talk the server into anything', () => {
  for (const accounts of [1, 3, MIN_ACCOUNTS - 1]) assert.deepEqual(lessons([{ key: KEY, accounts, rate: 0, deaths: 5 }], () => 1), []);
  // 3 of 30 give up on purpose where 85% would manage.
  assert.deepEqual(lessons([{ key: KEY, accounts: 30, rate: 0.85 * 0.9, deaths: 0 }], () => 1), []);
});

test('Time, liking and chance move the right way, and come back', () => {
  const one = (key: string, rate: number, now: number, accounts = 40) => lessons([{ key, accounts, rate, deaths: 0 }], () => now)[0]?.after;
  assert.equal(one('time|kill', 0.5, 1), 1.25);
  assert.equal(one('time|kill', 0.5, 2), undefined, 'at its limit');
  assert.equal(one('time|kill', 1, 1.5), undefined, 'nobody gets less time for being quick');
  assert.equal(one('chance|trail', 0.1, 1), 0.8);
  assert.equal(one('chance|trail', 0.9, 0.8), 1);
  assert.equal(one('chance|trail', 0.45, 0.8), undefined);
  const market = (slime: number, wolf: number, was: Record<string, number> = {}) =>
    Object.fromEntries(lessons([['kill:slime', slime], ['kill:dire_wolf', wolf], ['kill:kobold', 0.33]].map(([g, rate]) => ({ key: `appeal|${g}`, accounts: 60, rate: rate as number, deaths: 0 })), (k) => was[k]).map((l) => [l.key, l.after]));
  assert.deepEqual(market(0.05, 0.8), { 'appeal|kill:slime': -0.1, 'appeal|kill:dire_wolf': 0.1 });
  assert.deepEqual(market(0.33, 0.33), {});
  assert.deepEqual(market(0.45, 0.2, { 'appeal|kill:slime': -0.2, 'appeal|kill:dire_wolf': 0.2 }), { 'appeal|kill:slime': -0.1, 'appeal|kill:dire_wolf': 0.1 });
});

test('Only keys that mean something count, and stored nonsense stays within limits', () => {
  for (const key of ['amount|kill:slime|10', 'appeal|kill:slime', 'time|gather', 'chance|folk']) assert.ok(tuningKind(key), key);
  for (const key of ['', 'amount', 'amount|kill:slime', 'amount|kill:slime|11', 'amount|kill:slime|10|1', 'amount|kill:nobody|10', 'reward|kill:slime', 'time|visit', 'chance|rescue', 'appeal|kill:slime|10']) assert.equal(tuningKind(key), null, key);
  assert.deepEqual([tuned(tuning({ [KEY]: 99 }), 'amount', 'kill:slime|10'), tuned(tuning({ [KEY]: -4 }), 'amount', 'kill:slime|10'), tuned(UNTUNED, 'amount', 'kill:slime|10')], [1.3, 0.6, 1]);
  assert.deepEqual([1, 9, 10, 39, 5000].map(levelBand), [1, 1, 10, 20, 500]);
});

test('Learning changes how much is asked, never what a piece of work pays', () => {
  /** Best pay for one monster or item, over many seeds. */
  const perPiece = (t: Tuning): Map<string, { gold: number; reputation: number; cores: number; least: number; most: number }> => {
    const out = new Map<string, { gold: number; reputation: number; cores: number; least: number; most: number }>();
    for (const giver of ['hub_market', 'hub_job_board', 'giver_town_mercato']) {
      for (const level of [5, 12, 30, 60, 110, 300]) {
        for (let seed = 1; seed <= 40; seed++) {
          for (const { objective: o, reward } of questOffers(situation(giver, level, { seed, tuning: t }))) {
            const key = `${giver}|${level}|${o.kind === 'kill' ? o.monster : 'item' in o ? o.item : ''}`;
            const p = out.get(key) ?? { gold: 0, reputation: 0, cores: 0, least: Infinity, most: 0 };
            out.set(key, {
              gold: Math.max(p.gold, reward.gold / o.count), reputation: Math.max(p.reputation, reward.reputation / o.count), cores: Math.max(p.cores, reward.items.length / o.count),
              least: Math.min(p.least, o.count), most: Math.max(p.most, o.count),
            });
          }
        }
      }
    }
    return out;
  };
  const all = (v: number): Tuning => tuning(Object.fromEntries([...new Set([...prey.values()].flat().map((p) => p.monster))].flatMap((m) => LEVEL_BANDS.map((b) => [`amount|kill:${m}|${b}`, v]))));
  const [usual, less, more] = [perPiece(UNTUNED), perPiece(all(0.6)), perPiece(all(1.3))];
  let [fewer, greater] = [0, 0];
  for (const [key, u] of usual) {
    for (const t of [less.get(key), more.get(key)]) {
      if (!t) continue;
      // Gold is rounded to whole coins and never below five, which weighs more on two monsters than on six.
      assert.ok(t.gold <= u.gold + 5 / t.least, `${key} gold ${t.gold} > ${u.gold}`);
      // The best that was ever paid for one: a whole reward for the smallest hunt, whether or not these seeds drew it.
      const def = MONSTERS.get(key.split('|')[2]);
      const least = def ? KILLS_BY_TIER[def.tier][0] : u.least;
      const whole = def ? 5 + def.tier * 2 : u.reputation * u.least;
      assert.ok(t.reputation <= whole / least + 1e-9 && t.cores <= 1 / least + 1e-9, key);
    }
    if ((less.get(key)?.least ?? Infinity) < u.least) fewer++;
    if ((more.get(key)?.most ?? 0) > u.most) greater++;
  }
  assert.ok(fewer > 10 && greater > 10, `${fewer} smaller, ${greater} bigger`);
});

test('What people pass over is offered less but never disappears; a player sees more of what they like', () => {
  const share = (over: Partial<QuestSituation>, is: (d: QuestDraft) => boolean): number => {
    const first = Array.from({ length: 600 }, (_, i) => questOffers(situation('hub_market', 12, { seed: i, limit: 1, ...over }))[0]);
    return first.filter(is).length / first.length;
  };
  const top = questOffers(situation('hub_market', 12, { seed: 1, limit: 1 }))[0].objective;
  const key = top.kind === 'kill' ? `kill:${top.monster}` : top.kind === 'gather' ? `gather:${top.item}` : '';
  const same = (d: QuestDraft) => (d.objective.kind === 'kill' ? `kill:${d.objective.monster}` : d.objective.kind === 'gather' ? `gather:${d.objective.item}` : '') === key;
  const [before, after] = [share({}, same), share({ tuning: tuning({ [`appeal|${key}`]: -0.3 }) }, same)];
  const hunts = (d: QuestDraft) => d.objective.kind === 'kill';
  const [hunter, gatherer] = [share({ taste: tasteOf({ offered: 20, accepted: 16 }, { offered: 20, accepted: 1 }) }, hunts), share({ taste: tasteOf({ offered: 20, accepted: 1 }, { offered: 20, accepted: 16 }) }, hunts)];
  console.log(`      ${key}: first offer ${Math.round(before * 100)}% -> ${Math.round(after * 100)}%; hunts offered first to a hunter ${Math.round(hunter * 100)}%, to a gatherer ${Math.round(gatherer * 100)}%`);
  assert.ok(after < before && after > 0);
  assert.ok(hunter > gatherer && gatherer > 0 && hunter < 1);
  assert.deepEqual(tasteOf({ offered: 5, accepted: 5 }, { offered: 30, accepted: 0 }), {}, 'too early to tell');
});

console.log(`\n${passed} checks passed.`);
