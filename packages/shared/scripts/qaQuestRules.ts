/** Rules of generated quests and of NPC prices (`npm run qa:quests`, first half). */
import assert from 'node:assert/strict';
import { generateCityLayout } from '../src/cityGenerator.ts';
import { buildCollisionData, ColliderGrid } from '../src/collision.ts';
import { DEFAULT_SEED as SEED } from '../src/constants.ts';
import { GAME_DATA, ITEMS, MONSTERS } from '../src/gameData.ts';
import { expToNext } from '../src/leveling.ts';
import { buyTotal, MAX_TRADE_COUNT, sellTotal, STOCK_HALF_LIFE, stockAfter, stockCapacity, TRADABLE_ITEMS, usualStock } from '../src/quests/economy.ts';
import { amongFolk, destinationOf, encounter, ENCOUNTER_CHANCE, gossip, nearestPayer, type EncounterSituation, type EncounterSource, type Moment } from '../src/quests/encounters.ts';
import { QUEST_GIVERS, type QuestGiver } from '../src/quests/givers.ts';
import { objectiveKey, OFFERS_PER_ASK, questOffers, surveyPrey, whereFrom, type HuntRecord, type QuestDraft, type QuestSituation } from '../src/quests/questRules.ts';
import { getWalkableSurfaceHeight } from '../src/terrainMath.ts';
import { buildWorldColliders } from '../src/worldQueries.ts';
import { isDeepWater } from '../src/worldWater.ts';
import { TRAVELLERS } from '../src/livingWorld/cast.ts';

let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed++;
  console.log(`  ok  ${name}`);
}

console.log('Quest rules QA');

const LEVELS = [1, 5, 12, 30, 60, 110, 180, 300, 450, 600, 1000];
const prey = new Map(QUEST_GIVERS.map((g) => [g.id, surveyPrey(g, SEED)]));
const situation = (giver: QuestGiver, level: number, over: Partial<QuestSituation> = {}): QuestSituation => ({
  giver,
  prey: prey.get(giver.id)!,
  level,
  seed: 7,
  recent: new Set(),
  hunts: () => ({ kills: 0, deaths: 0 }),
  stock: (item) => usualStock(giver.id, item),
  ...over,
});
const everyOffer: Array<{ giver: QuestGiver; level: number; offer: QuestDraft }> = [];
for (const giver of QUEST_GIVERS) for (const level of LEVELS) for (const seed of [1, 2, 3]) for (const offer of questOffers(situation(giver, level, { seed }))) everyOffer.push({ giver, level, offer });

test(`Every goal exists and lives near its giver (${everyOffer.length} offers checked)`, () => {
  assert.ok(everyOffer.length > 500);
  for (const { giver, offer } of everyOffer) {
    const o = offer.objective;
    assert.ok(o.count >= 2 && o.count <= 30, `${offer.title}`);
    const hunted = o.kind !== 'gather' ? ['monster' in o ? o.monster : ''] : prey.get(giver.id)!.filter((p) => GAME_DATA.drops.some((d) => d.table === MONSTERS.get(p.monster)!.dropTable && d.item === o.item)).map((p) => p.monster);
    assert.ok(prey.get(giver.id)!.some((p) => hunted.includes(p.monster)), offer.title);
    assert.ok(Math.hypot(offer.x - giver.x, offer.z - giver.z) < 1300, offer.title);
    assert.ok(offer.because.length > 0 && offer.text.length < 400 && !/undefined|null|NaN/.test(offer.title + offer.text), offer.text);
  }
});

test('Nobody is sent after monsters far above their level', () => {
  for (const { giver, level, offer } of everyOffer) {
    const { objective: o } = offer;
    if (o.kind !== 'kill') continue;
    assert.ok(prey.get(giver.id)!.find((p) => p.monster === o.monster)!.levelMin <= level + 3 + level * 0.12, `${offer.title} at level ${level}`);
  }
});

test('A new player finds work in Hub City; a town in dangerous land has none for them', () => {
  for (const giver of QUEST_GIVERS.filter((g) => g.id.startsWith('hub_'))) assert.ok(questOffers(situation(giver, 1)).length >= 2, giver.id);
  assert.equal(questOffers(situation(QUEST_GIVERS.find((g) => g.id === 'giver_town_luc_bao')!, 1)).length, 0);
});

test('Rewards are positive whole numbers and never worth more than half a level', () => {
  for (const { level, offer } of everyOffer) {
    const { exp, gold, reputation, items } = offer.reward;
    for (const n of [exp, gold, reputation, ...items.map((i) => i.count)]) assert.ok(Number.isSafeInteger(n) && n >= 0, offer.title);
    assert.ok(exp >= 1 && exp <= Math.ceil(expToNext(level) * 0.5), `${offer.title}: ${exp}`);
    assert.ok(gold >= 1 && items.every((i) => ITEMS.has(i.item)));
  }
});

test('Offers repeat for the same seed, differ from each other and skip recent goals', () => {
  const giver = QUEST_GIVERS.find((g) => g.id === 'giver_town_khazdur')!;
  const first = questOffers(situation(giver, 30));
  assert.deepEqual(questOffers(situation(giver, 30)), first);
  assert.equal(first.length, OFFERS_PER_ASK);
  assert.equal(new Set(first.map((o) => objectiveKey(o.objective))).size, first.length);
  const recent = new Set(first.map((o) => objectiveKey(o.objective)));
  for (const o of questOffers(situation(giver, 30, { recent }))) assert.ok(!recent.has(objectiveKey(o.objective)));
});

test('The state of the world changes what is asked for', () => {
  const giver = QUEST_GIVERS.find((g) => g.id === 'giver_town_khazdur')!;
  const share = (hunts: QuestSituation['hunts'], stock?: QuestSituation['stock']): Map<string, number> => {
    const n = new Map<string, number>();
    for (let seed = 1; seed <= 60; seed++) for (const o of questOffers(situation(giver, 30, { seed, hunts, ...(stock ? { stock } : {}) }))) n.set(objectiveKey(o.objective), (n.get(objectiveKey(o.objective)) ?? 0) + 1);
    return n;
  };
  const quiet: QuestSituation['hunts'] = () => ({ kills: 0, deaths: 0 });
  const only = (monster: string, r: HuntRecord): QuestSituation['hunts'] => (_, m) => (m === monster ? r : { kills: 0, deaths: 0 });
  const base = share(quiet);
  const hunted = [...base].filter(([k]) => k.startsWith('kill:')).sort((a, b) => b[1] - a[1])[0][0];
  assert.ok((share(only(hunted.slice(5), { kills: 500, deaths: 0 })).get(hunted) ?? 0) < base.get(hunted)! / 2, 'less work against a thinned-out monster');
  const rare = [...base].filter(([k]) => k.startsWith('kill:')).sort((a, b) => a[1] - b[1])[0][0];
  assert.ok(share(only(rare.slice(5), { kills: 5, deaths: 4 })).get(rare)! > base.get(rare)!, 'more work against a killer');
  const wanted = [...base.keys()].find((k) => k.startsWith('gather:'))!.slice(7);
  const holding = (amount: number) => (i: string) => (i === wanted ? amount : usualStock(giver.id, i));
  assert.ok((share(quiet, holding(0)).get(`gather:${wanted}`) ?? 0) > (share(quiet, holding(1e6)).get(`gather:${wanted}`) ?? 0), 'a full store asks for less');
});

test('Directions read the way the map does', () => {
  const at = { x: 0, z: 0 };
  assert.match(whereFrom(at, { x: 0, z: -500 }), /^phía bắc, cách chừng 500 m$/);
  assert.match(whereFrom(at, { x: 500, z: 500 }), /^phía đông nam,/);
  assert.match(whereFrom(at, { x: -300, z: 0 }), /^phía tây,/);
});

test('Traders cannot be milked: selling always pays less than a quest, a quest less than buying', () => {
  assert.ok(TRADABLE_ITEMS.length > 20);
  for (const { id, price } of TRADABLE_ITEMS) {
    const full = stockCapacity(id);
    // empty: the best price to sell at; full: the best price to buy at
    assert.ok(sellTotal(id, 100, 0) < price * 100 && buyTotal(id, 1, full * 9) > price, id);
    for (const stock of [0, full * 0.3, full]) assert.ok(sellTotal(id, 1, stock) >= 1, `${id} is worth something`);
    // buying some and selling them straight back
    const n = Math.floor(full / 2);
    assert.ok(sellTotal(id, n, full - n) < buyTotal(id, n, full), id);
    // many small sales are no better than one big one
    let small = 0;
    for (let i = 0; i < 20; i++) small += sellTotal(id, 1, i);
    assert.ok(small <= sellTotal(id, 20, 0), id);
  }
  assert.ok(sellTotal('sat', 200, 0) < sellTotal('sat', 100, 0) * 2, 'a flooded market pays less');
  assert.ok(Number.isSafeInteger(buyTotal('loi_ma_cap_8', MAX_TRADE_COUNT, 0)));
});

test('A surplus fades and never overshoots what a place usually holds', () => {
  const usual = usualStock('hub_market', 'sat');
  assert.ok(usual > 0 && usual < stockCapacity('sat'));
  assert.equal(stockAfter('hub_market', 'sat', usual + 100, 0), usual + 100);
  assert.ok(Math.abs(stockAfter('hub_market', 'sat', usual + 100, STOCK_HALF_LIFE) - usual - 50) < 1e-6);
  assert.ok(stockAfter('hub_market', 'sat', 0, 1e9) <= usual + 1e-6);
});

test('Every giver stands in the open', () => {
  const { colliders } = buildCollisionData(generateCityLayout(SEED), SEED);
  const grid = new ColliderGrid([...colliders, ...buildWorldColliders(SEED)]);
  const stuck: string[] = [];
  for (const g of QUEST_GIVERS) {
    // Boards are solid themselves: the player stands in front of them, well within reach.
    const free = [0, 1, 2, 3].some((d) =>
      [0, 1, 2, 3, 4, 5, 6, 7].some((i) => {
        const p = { x: g.x + Math.sin((i * Math.PI) / 4) * d, y: 0, z: g.z + Math.cos((i * Math.PI) / 4) * d };
        p.y = getWalkableSurfaceHeight(p.x, p.z, SEED);
        const from = { ...p };
        grid.resolveHorizontal(p, 0.4, 1.8);
        return Math.hypot(p.x - from.x, p.z - from.z) < 0.01;
      }),
    );
    if (!free) stuck.push(g.id);
  }
  assert.deepEqual(stuck, []);
});

const dry = (x: number, z: number): boolean => !isDeepWater(x, z, SEED);
const around = new Map<string, ReturnType<typeof surveyPrey>>();
const preyAt = (p: { x: number; z: number }) => {
  const key = `${p.x}|${p.z}`;
  if (!around.has(key)) around.set(key, surveyPrey(p, SEED));
  return around.get(key)!;
};
const meet = (moment: Moment, at: { x: number; z: number }, level: number, seed: number, over: Partial<EncounterSituation> = {}): EncounterSituation => ({
  moment, at, payer: nearestPayer(at)!, prey: preyAt(at), preyOf: (g) => prey.get(g.id)!, served: () => true, dry, level, seed,
  recent: new Set(), hunts: () => ({ kills: 0, deaths: 0 }), stock: () => 0, ...over,
});
/** Spots in and out of town. */
const PLACES = [{ x: 0, z: 0 }, { x: 0, z: 330 }, ...QUEST_GIVERS.filter((g) => g.trades).flatMap((g) => [{ x: g.x, z: g.z }, { x: g.x + 420, z: g.z - 380 }])];
const momentsAt = (at: { x: number; z: number }): Moment[] => {
  const monster = preyAt(at)[0]?.monster ?? 'slime';
  return [
    { kind: 'folk' }, { kind: 'chest' }, { kind: 'trail' }, { kind: 'hunt', monster }, { kind: 'defeat', monster },
    ...TRAVELLERS.flatMap((t): Moment[] => [{ kind: 'convoy', travellerId: t.id }, { kind: 'rescue', travellerId: t.id }]),
  ];
};
const seen = new Map<EncounterSource, number>();
const met = PLACES.flatMap((at) => LEVELS.flatMap((level) => momentsAt(at).flatMap((moment) => {
  const s = meet(moment, at, level, level * 31 + at.x);
  const found = encounter(s);
  if (!found) return [];
  seen.set(moment.kind, (seen.get(moment.kind) ?? 0) + 1);
  return [{ s, found }];
})));

test(`Work that comes up by itself is about real places and monsters (${met.length} checked)`, () => {
  // An aftermath needs a rescue going on: qaWorldMemory.ts.
  for (const kind of (Object.keys(ENCOUNTER_CHANCE) as EncounterSource[]).filter((k) => k !== 'aftermath')) assert.ok((seen.get(kind) ?? 0) > 0, `${kind} never leads to anything`);
  for (const { s, found } of met) {
    const { draft, giverId, line } = found;
    const o = draft.objective;
    const said = `${draft.title} ${draft.text} ${line} ${o.kind === 'visit' ? o.found : ''}`;
    assert.ok(line.length > 0 && draft.text.startsWith(line) && draft.text.length < 400 && !/undefined|null|NaN/.test(said), said);
    assert.ok(QUEST_GIVERS.some((g) => g.id === giverId && g.trades), giverId);
    assert.ok(draft.reward.exp > 0 && draft.reward.gold >= 0 && draft.because.length > 0 && draft.seconds > 0, said);
    if (o.kind !== 'visit') assert.ok(giverId === s.payer.id && s.prey.length > 0, said);
    else if (giverId === s.payer.id && s.moment.kind !== 'convoy' && s.moment.kind !== 'rescue') assert.ok(dry(o.x, o.z), said);
    if (s.moment.kind === 'hunt' || s.moment.kind === 'defeat') assert.ok(o.kind === 'kill' && o.monster === s.moment.monster, said);
  }
});

test('The same moment gives the same work, and what was done or turned down does not come back', () => {
  for (const { s, found } of met.filter((_, i) => i % 7 === 0)) {
    assert.deepEqual(encounter(s), found);
    const again = encounter({ ...s, recent: new Set([objectiveKey(found.draft.objective)]) });
    assert.notEqual(again && objectiveKey(again.draft.objective), objectiveKey(found.draft.objective));
  }
});

test('Walking pays less than fighting, and the saved are more grateful than the hurried', () => {
  for (const { found } of met) if (found.draft.objective.kind === 'visit') assert.ok(found.draft.reward.gold <= 300 && found.draft.reward.items.length === 0);
  const at = { x: 0, z: 330 };
  for (const t of TRAVELLERS) {
    assert.ok(destinationOf(t.id), `${t.name} is bound for a town`);
    const [convoy, rescue] = (['convoy', 'rescue'] as const).map((kind) => encounter(meet({ kind, travellerId: t.id }, at, 60, 5)));
    if (convoy && rescue) assert.ok(rescue.draft.reward.gold > convoy.draft.reward.gold && rescue.giverId === convoy.giverId);
  }
});

test('People are found where people live, and gossip only tells what happened', () => {
  for (const g of QUEST_GIVERS) assert.ok(amongFolk(g.x, g.z), g.id);
  for (const w of generateCityLayout(SEED).waypoints) assert.ok(amongFolk(w.x, w.z), w.id);
  assert.ok(!amongFolk(0, 330));
  const facts = { payer: nearestPayer({ x: 0, z: 0 }), hunts: [{ monster: 'kobold', kills: 3, deaths: 2 }, { monster: 'slime', kills: 1, deaths: 0 }], news: [] };
  const lines = new Set(Array.from({ length: 60 }, (_, i) => gossip(facts, i)));
  assert.ok([...lines].some((l) => l.includes('Kobold') && l.includes('2 người')));
  assert.ok([...lines].every((l) => !l.includes('Slime') && !/undefined|null/.test(l)));
});

console.log(`\n${passed} checks passed.`);
