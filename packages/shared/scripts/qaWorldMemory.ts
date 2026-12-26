/** What the world remembers, and the work that follows from it: pure rules (`npm run qa:world-events`, first part). */
import assert from 'node:assert/strict';
import { DEFAULT_SEED as SEED } from '../src/constants.ts';
import { GANGS, travellerById, TRAVELLERS } from '../src/livingWorld/cast.ts';
import { advanceUnattended, CONVOY, eventPosition, headline, keptPromise, startCamp, startConvoy, startRescue, type EventState } from '../src/livingWorld/convoy.ts';
import { answerOffer, chooseCamp, chooseTraveller, gangRecovery } from '../src/livingWorld/eventDirector.ts';
import { comeForward, predecessorOf, successionTalk, successorOf, WAIT_HOURS, type Vacancy } from '../src/livingWorld/succession.ts';
import {
  attitude, crowding, DANGEROUS, extraGuards, greeting, isConfidant, NO_DEALINGS, offersFor, regionPressure, rememberRoads, type Dealings, type PastEvent,
} from '../src/livingWorld/memory.ts';
import { MonsterSim } from '../src/monsterSim.ts';
import { EventSim, type EventPlayer } from '../src/npcSim.ts';
import { destinationOf, encounter, nearestPayer, type EncounterSituation } from '../src/quests/encounters.ts';
import { giverById, QUEST_GIVERS } from '../src/quests/givers.ts';
import { nextClue, objectiveKey, questOffers, surveyPrey, visibleGoal, type QuestDraft } from '../src/quests/questRules.ts';
import { beastCase, eventWork, FIGHTER_LEVEL, roadCase, roadTalk, stillTrue, worldWork, type WorldSituation } from '../src/quests/worldWork.ts';
import { getWalkableSurfaceHeight } from '../src/terrainMath.ts';
import { isDeepWater } from '../src/worldWater.ts';
import { isInTown } from '../src/worldTowns.ts';

let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed++;
  console.log(`  ok  ${name}`);
}

console.log('World memory rules QA');

const [elira] = TRAVELLERS;
const [crows, fangs] = GANGS;
const robbery = (over: Partial<PastEvent> = {}): PastEvent => ({ kind: 'convoy', road: elira.road, gangId: crows.id, travellerId: elira.id, outcome: 'captured', costly: true, at: 900, hoursAgo: 1, ...over });
const cleared: PastEvent = robbery({ kind: 'camp', travellerId: null, outcome: 'saved', costly: false, hoursAgo: 0.2 });
const roadAfter = (...events: PastEvent[]) => rememberRoads(events).find((r) => r.road === elira.road)!;

test('Robberies make a road dangerous; peace, time and a cleared camp make it safe again', () => {
  const peaceful = roadAfter(robbery({ gangId: null, outcome: 'arrived', costly: false }));
  assert.deepEqual([peaceful.danger, peaceful.last], [0, null]);
  const once = roadAfter(robbery());
  const often = roadAfter(robbery(), robbery({ hoursAgo: 3 }), robbery({ hoursAgo: 5 }));
  assert.ok(once.danger >= DANGEROUS && often.danger > once.danger && often.danger <= 1);
  assert.equal(often.attacks, 3);
  assert.ok(roadAfter(robbery({ hoursAgo: 40 })).danger < 0.15, 'memories fade');
  assert.deepEqual(rememberRoads([robbery({ hoursAgo: 100 })]), []);
  const safe = roadAfter(robbery(), robbery({ hoursAgo: 3 }), cleared);
  assert.ok(safe.danger < often.danger / 1.5 && safe.danger < DANGEROUS);
  assert.equal(safe.last, null, 'the case is closed');
  assert.ok(roadAfter(cleared, robbery({ hoursAgo: 0.1 })).last, 'until they strike again');
  assert.ok(roadAfter(robbery({ outcome: 'saved', costly: false })).danger < once.danger);
});

test('A dangerous road means more guards, wary travellers and camps, and people say so', () => {
  assert.equal(extraGuards(0), 0);
  assert.ok(extraGuards(DANGEROUS) >= 1 && extraGuards(1) <= 4);
  const guarded = startConvoy('e', elira, crows, 1, 5, 0, CONVOY.guards + 3);
  assert.equal(guarded.members.filter((m) => m.role === 'guard').length, CONVOY.guards + 3);
  assert.match(headline(guarded), /thuê thêm 3 hộ vệ/);
  assert.doesNotMatch(headline(startConvoy('e', elira, crows, 1, 5, 0)), /thuê thêm/);
  const wins = (guards: number) => Array.from({ length: 200 }, (_, seed) => {
    const s = startConvoy('e', elira, crows, 1, seed, 0, guards);
    return (advanceUnattended(s, 9e4, crows.personality, elira.personality) ?? advanceUnattended(s, 9e4, crows.personality, elira.personality))!.outcome === 'saved';
  }).filter(Boolean).length;
  assert.ok(wins(8) > wins(5) + 20, `${wins(8)} against ${wins(5)}`);

  const all = TRAVELLERS.map((who) => ({ who, status: 'alive' as const, lastTripAt: 0 }));
  const caelis = TRAVELLERS[1];
  const trips = (danger: number) => Array.from({ length: 200 }, (_, i) => chooseTraveller(all, 9e4, i, (r) => (r === caelis.road ? danger : 0))!.facts.who.id).filter((id) => id === caelis.id).length;
  assert.ok(trips(1) < trips(0));

  const gangs = GANGS.map((who) => ({ who, strength: 1 }));
  const hot = [roadAfter(robbery(), robbery({ hoursAgo: 2 }))];
  const camps = Array.from({ length: 200 }, (_, i) => chooseCamp(gangs, hot, i)).filter(Boolean);
  assert.ok(camps.length > 20 && camps.length < 180, `${camps.length} of 200`);
  assert.ok(camps.every((c) => c!.gang.who.id === crows.id && c!.road.road === elira.road));
  assert.equal(chooseCamp(gangs, [roadAfter(robbery(), cleared)], 1), null);
  assert.equal(chooseCamp(gangs.map((g) => ({ ...g, strength: 0.3 })), hot, 1), null);
  assert.ok(gangRecovery(0.3) > 0.3 && gangRecovery(1.4) === 1.4);
  assert.match(roadTalk(hot)[0], /Hub City – Valdor.*2 vụ cướp.*Quạ Đen/);
  assert.deepEqual(roadTalk([roadAfter(robbery(), cleared)]), []);
});

test('Only ground that used to be hunted in can be neglected; the effect stays small', () => {
  assert.equal(regionPressure({ recent: 0, usual: 0, deaths: 0 }), 0);
  assert.equal(regionPressure({ recent: 0, usual: 20, deaths: 0 }), 0);
  assert.equal(regionPressure({ recent: 0, usual: 400, deaths: 0 }), 1);
  assert.ok(regionPressure({ recent: 300, usual: 400, deaths: 0 }) < 0.3);
  assert.ok(regionPressure({ recent: 900, usual: 100, deaths: 0 }) <= -1);
  assert.ok(regionPressure({ recent: 100, usual: 100, deaths: 6 }) > 0.2);
  for (const p of [-1, 0, 1]) assert.ok(crowding(p) >= 0.75 && crowding(p) <= 1.25);

  // The same walk through a neglected, an ordinary and a hunted-out region.
  const spots = [[1800, 1800], [-1800, 1500], [1500, -2000], [-1600, -1700]];
  const crowd = (factor: number): number => {
    let sum = 0;
    for (const [x, z] of spots) {
      const sim = new MonsterSim(SEED, null, { crowding: () => factor });
      const player = { id: 'p', x, y: 0, z, radius: 0.4, height: 1.8, alive: true, defense: 10 };
      for (let i = 0; i < 900; i++) sim.step(1 / 30, i / 30, [player], false);
      sum += sim.monsters.filter((m) => m.alive && !m.summoned).length;
    }
    return sum / spots.length;
  };
  const [few, usual, many] = [0.75, 1, 1.25].map(crowd);
  console.log(`      monsters around one player: ${few}, ${usual}, ${many}`);
  assert.ok(few < usual && usual < many);
});

test('People remember who keeps their word, and a betrayal can be made good', () => {
  const d = (over: Partial<Dealings>): Dealings => ({ ...NO_DEALINGS, ...over });
  assert.equal(attitude(NO_DEALINGS), 'neutral');
  assert.equal(greeting(NO_DEALINGS), '');
  assert.equal(attitude(d({ kept: 4 })), 'trusted');
  assert.equal(attitude(d({ kept: 1, broken: 1 })), 'neutral', 'one slip is forgiven');
  assert.equal(attitude(d({ kept: 1, broken: 3 })), 'wary');
  assert.equal(attitude(d({ kept: 9, broken: 2 })), 'trusted');
  assert.equal(attitude(d({ kept: 9, betrayed: true, amends: 1 })), 'betrayed');
  assert.equal(attitude(d({ kept: 9, betrayed: true, amends: 3 })), 'trusted');
  assert.match(greeting(d({ betrayed: true, amends: 1 })), /còn 2 việc/);
  assert.match(greeting(d({ broken: 3 })), /bỏ dở 3 việc/);
  for (const a of ['betrayed', 'wary', 'neutral', 'trusted'] as const) assert.ok(offersFor(a) >= 1, 'nobody is shut out');
  assert.ok(!isConfidant('betrayed') && !isConfidant('wary') && isConfidant('neutral'));
});

test('The dead are followed by somebody else, always the same one, with a name and temper of their own', () => {
  for (const first of TRAVELLERS) {
    const line = [first];
    for (let i = 0; i < 14; i++) line.push(successorOf(line[line.length - 1]));
    assert.equal(new Set(line.map((t) => t.name)).size, line.length, 'no name comes twice');
    for (const [i, t] of line.entries()) {
      assert.deepEqual(travellerById(t.id), t);
      assert.deepEqual([t.generation, t.road, t.nation, t.line, t.role], [i + 1, first.road, first.nation, first.id, first.role]);
      assert.equal(predecessorOf(t)?.id, line[i - 1]?.id);
      assert.ok(Object.values(t.personality).every((v) => v >= 0 && v <= 1));
      assert.ok(destinationOf(t.id), 'work about them still finds their town');
    }
    assert.ok(line.slice(1).some((t) => Math.abs(t.personality.courage - first.personality.courage) > 0.05));
  }
  for (const id of ['npc_princess_elira.1', 'npc_princess_elira.0', 'npc_princess_elira.x', 'nobody.2', '']) assert.equal(travellerById(id), undefined, id);
});

test('Who comes forward, and when, depends on the part they play and on the road', () => {
  const [royal, envoy, merchant] = TRAVELLERS;
  const v = (after: typeof royal, hours: number, over: Partial<Vacancy> = {}): Vacancy => ({ after, hours, cleared: false, danger: 0, ...over });
  const who = (list: Vacancy[], anyoneLeft = true) => comeForward(list, anyoneLeft).map((s) => s.who.id);
  assert.ok(WAIT_HOURS.merchant < WAIT_HOURS.envoy && WAIT_HOURS.envoy < WAIT_HOURS.royal);
  for (const t of TRAVELLERS) {
    const wait = WAIT_HOURS[t.role];
    assert.deepEqual(who([v(t, wait - 0.1)]), []);
    assert.deepEqual(who([v(t, wait)]), [`${t.id}.2`]);
    assert.deepEqual(who([v(t, wait * 3, { danger: DANGEROUS })]), [], 'nobody dares');
    assert.deepEqual(who([v(t, wait * 0.5, { cleared: true })]), [`${t.id}.2`], 'players made it safe');
    assert.deepEqual(who([v(t, wait * 0.5 - 0.1, { cleared: true })]), []);
  }
  // With nobody left at all, the one due first goes, danger or not; the others still wait.
  assert.deepEqual(who([v(royal, 60), v(envoy, 1), v(merchant, 0, { danger: 1 })], false), [`${merchant.id}.2`]);
  assert.deepEqual(who([v(royal, 160), v(envoy, 1), v(merchant, 0)], false), [`${royal.id}.2`]);
  assert.deepEqual(who([], false), []);
});

test('A successor has heard of what was done to the one before, but it weighs less than their own memories', () => {
  const accepts = (p: Partial<Parameters<typeof answerOffer>[2]>) => Array.from({ length: 400 }, (_, i) => answerOffer(elira.personality, 'convoy', { reputation: 0, saved: false, wronged: false, ...p }, false, i)).filter((d) => d.choice === 'accept').length;
  const kin = (saved: boolean, wronged: boolean) => ({ kin: { name: 'x', saved, wronged } });
  const [betrayer, kinWronged, stranger, kinSaved] = [accepts({ wronged: true }), accepts(kin(false, true)), accepts({}), accepts(kin(true, false))];
  console.log(`      taken along of 400: betrayer ${betrayer}, wronged the one before ${kinWronged}, stranger ${stranger}, saved the one before ${kinSaved}`);
  assert.ok(betrayer === 0 && kinWronged > 20 && kinWronged < stranger && stranger < kinSaved && kinSaved < accepts({ saved: true }));

  const heir = successorOf(TRAVELLERS[2]);
  const talk = successionTalk([{ who: elira, dead: true, hours: 5 }, { who: heir, dead: false, hours: 3 }, { who: TRAVELLERS[1], dead: false, hours: null }], (road) => (road === elira.road ? 1 : 0));
  assert.equal(talk.length, 2);
  assert.match(talk[0], /để tang Công chúa Elira\. Đường Hub City – Valdor còn cướp/);
  assert.match(talk[1], /Thương nhân Doran vừa tiếp quản tuyến buôn của Đại thương Bastian/);
  assert.deepEqual(successionTalk([{ who: heir, dead: false, hours: 100 }], () => 0), [], 'old news');
});

// --------------------------------------------------------------------------- work

const dry = (x: number, z: number): boolean => !isDeepWater(x, z, SEED);
const NOW = 10_000;
const board = giverById('hub_bounty_board')!;
const preyOf = new Map(QUEST_GIVERS.map((g) => [g.id, surveyPrey(g, SEED)]));
const world = (over: Partial<WorldSituation> = {}): WorldSituation => {
  const giver = over.giver ?? board;
  return { giver, prey: preyOf.get(giver.id)!, level: 40, seed: 3, recent: new Set(), hunts: () => ({ kills: 0, deaths: 0 }), events: [], roads: [], now: NOW, dry, ...over };
};
const camp = startCamp('c', elira.road, crows, 1, 900, 4, NOW - 10);
const captive = startRescue('r', elira, crows, 1, 900, 4, NOW - 10);
const convoy = startConvoy('v', elira, crows, 1, 4, NOW - 60);
const clean = (d: QuestDraft) => assert.ok(!/undefined|null|NaN/.test(`${d.title} ${d.text} ${JSON.stringify(d.reward)}`) && d.text.length < 420, d.text);

test('Event work is offered only while the event runs, to those who can fight, by those who care', () => {
  const all = [{ id: 'v', state: convoy }, { id: 'c', state: camp }, { id: 'r', state: captive }];
  const offers = eventWork(world({ events: all }));
  assert.deepEqual(offers.map((o) => objectiveKey(o.objective)), ['event:r', 'event:c', 'event:v']);
  for (const o of offers) {
    clean(o);
    assert.ok(o.reward.gold > 0 && o.objective.count === 1);
  }
  assert.doesNotMatch(offers[2].text, /Quạ Đen/, 'an ambush is not given away');
  assert.deepEqual(eventWork(world({ events: all, level: FIGHTER_LEVEL - 1 })), []);
  assert.deepEqual(eventWork(world({ events: all, now: NOW + 9e4 })).filter((o) => o.objective.kind === 'event' && o.objective.event !== 'convoy'), []);
  assert.ok(!eventWork(world({ events: all, recent: new Set(['event:r']) })).some((o) => objectiveKey(o.objective) === 'event:r'));
  const far = QUEST_GIVERS.filter((g) => g.trades && g.nation !== elira.nation).sort((a, b) => Math.hypot(b.x, b.z) - Math.hypot(a.x, a.z))[0];
  assert.deepEqual(eventWork(world({ giver: far, events: all })), []);
  assert.ok(eventWork(world({ giver: destinationOf(elira.id)!, events: [{ id: 'r', state: captive }] })).length === 1);

  const s = world({ events: all });
  assert.ok(stillTrue(offers.slice(0, 1), s) && !stillTrue([], s) && !stillTrue(offers.slice(1, 2), s));
  assert.ok(stillTrue([], world()) && !stillTrue(offers.slice(0, 1), world()));
});

const traces: QuestDraft[] = [];
test('A robbery can be traced from the road to the hideout, on land one can walk', () => {
  for (const t of TRAVELLERS) {
    for (const gang of GANGS) {
      for (let seed = 1; seed <= 12; seed++) {
        const road = rememberRoads([robbery({ road: t.road, travellerId: t.id, gangId: gang.id, at: 700 + seed * 60 })])[0];
        const found = roadCase(world({ roads: [road], seed }), road);
        if (!found) continue;
        assert.ok(found.objective.kind === 'trace' && found.objective.camp?.gangId === gang.id);
        const { stops } = found.objective;
        assert.equal(stops.length, 3);
        assert.equal(found.objective.count, 3);
        for (const [i, s] of stops.entries()) {
          assert.ok(dry(s.x, s.z) && !isInTown(s.x, s.z, 1.5));
          if (i > 0) assert.ok(Math.hypot(s.x - stops[i - 1].x, s.z - stops[i - 1].z) > 100);
        }
        clean(found);
        traces.push(found);
      }
    }
  }
  assert.ok(traces.length > 40, `${traces.length} of 72`);
  const [road] = rememberRoads([robbery()]);
  const s = world({ roads: [road] });
  assert.deepEqual(roadCase(s, road), roadCase(s, road));
  assert.equal(roadCase({ ...s, events: [{ id: 'c', state: camp }] }, road), null, 'the hideout is known');
  assert.equal(roadCase({ ...s, level: 3 }, road), null);
  assert.equal(roadCase({ ...s, recent: new Set([`trace:road:${road.road}`]) }, road), null);
  const [closed] = rememberRoads([robbery(), cleared]);
  assert.equal(roadCase({ ...s, roads: [closed] }, closed), null);
});

test('Deaths in one region lead to a trail and the beasts behind them, within reach of the player', () => {
  const giver = giverById('hub_market')!;
  let found = 0;
  for (const level of [1, 8, 25, 60, 120]) {
    for (const g of [giver, giverById('giver_town_khazdur')!]) {
      const s = world({ giver: g, level, hunts: () => ({ kills: 0, deaths: 3 }) });
      const d = beastCase(s);
      if (!d) continue;
      found++;
      assert.ok(d.objective.kind === 'trace' && d.objective.culprit && d.objective.count === 2 + d.objective.culprit.count);
      assert.ok(d.reward.exp > 0);
      clean(d);
    }
  }
  assert.ok(found >= 6, `${found} of 10`);
  assert.equal(beastCase(world({ giver, hunts: () => ({ kills: 9, deaths: 1 }) })), null);
});

test('A player is shown only the clues they have found', () => {
  const { objective: o } = traces[0];
  assert.ok(o.kind === 'trace');
  const seen = (n: number) => visibleGoal(o, n) as typeof o;
  assert.equal(seen(0).stops.length, 0);
  assert.ok(seen(0).camp === null && seen(0).about === '');
  assert.deepEqual(seen(2).stops, o.stops.slice(0, 2));
  assert.ok(seen(2).camp === null && seen(3).camp !== null);
  assert.deepEqual([nextClue(o, 0), nextClue(o, 3)], [o.stops[0], null]);
});

test('What happened does not raise the pay', () => {
  const [once] = rememberRoads([robbery()]);
  const [often] = rememberRoads([robbery(), ...[2, 3, 4, 5].map((hoursAgo) => robbery({ hoursAgo }))]);
  assert.deepEqual(roadCase(world({ roads: [often] }), often)!.reward, roadCase(world({ roads: [once] }), once)!.reward);
  const giver = giverById('giver_town_khazdur')!;
  const offers = (pressure: number) => questOffers({ ...world({ giver }), stock: () => 50, pressure: () => pressure });
  const pay = new Map(offers(0).map((o) => [JSON.stringify(o.objective), o.reward]));
  let same = 0;
  for (const p of [-1, 1]) for (const o of offers(p)) if (pay.has(JSON.stringify(o.objective))) (assert.deepEqual(o.reward, pay.get(JSON.stringify(o.objective))), same++);
  assert.ok(same > 0);
  assert.ok(offers(1).some((o) => o.because.includes('quái đang lấn tới') || /tràn ra khắp nơi/.test(o.text)));
  assert.equal(questOffers({ ...world({ giver }), stock: () => 50, limit: 1 }).length, 1);
  assert.ok(worldWork(world({ roads: [once], events: [{ id: 'r', state: captive }] })).length <= 2);
});

test('Those who failed a convoy hear of the rescue; walkers notice signs of a robbery', () => {
  const at = { x: Math.round(eventPosition(camp, NOW).x), z: Math.round(eventPosition(camp, NOW).z) };
  const roads = rememberRoads([robbery()]);
  const s = (over: Partial<EncounterSituation>): EncounterSituation => ({
    moment: { kind: 'trail' }, at, payer: nearestPayer(at)!, prey: surveyPrey(at, SEED), preyOf: (g) => preyOf.get(g.id)!, served: () => true, dry, level: 40, seed: 2,
    recent: new Set(), hunts: () => ({ kills: 0, deaths: 0 }), stock: () => 0, now: NOW, roads, events: [], ...over,
  });
  const signs = encounter(s({}))!;
  assert.ok(signs.draft.objective.kind === 'trace' && signs.draft.text.startsWith(signs.line));
  const next = encounter(s({ moment: { kind: 'aftermath', travellerId: elira.id }, events: [{ id: 'r', state: captive }] }))!;
  assert.equal(objectiveKey(next.draft.objective), 'event:r');
  assert.ok(next.draft.text.startsWith(next.line));
  assert.equal(encounter(s({ moment: { kind: 'aftermath', travellerId: elira.id } })), null);
  const escort = encounter(s({ moment: { kind: 'convoy', travellerId: elira.id }, events: [{ id: 'v', state: convoy }] }))!;
  assert.equal(objectiveKey(escort.draft.objective), 'event:v');
});

// --------------------------------------------------------------------------- camps

test('A camp is fought over like any event, and moves on richer when nobody comes', () => {
  assert.equal(advanceUnattended(startCamp('c', elira.road, fangs, 1, 900, 4, 0), CONVOY.campSeconds - 1, fangs.personality, null), null);
  assert.equal(advanceUnattended(startCamp('c', elira.road, fangs, 1, 900, 4, 0), CONVOY.campSeconds, fangs.personality, null)?.outcome, 'left');
  assert.match(headline(camp), /cắm trại gần đường Hub City – Valdor/);

  const spot = { x: 1000, z: 1000 };
  const state: EventState = startCamp('c', elira.road, crows, 1, 900, 4, 0, spot);
  const sim = new EventSim(state, null, crows, SEED, null, 1);
  assert.deepEqual({ ...sim.center }, spot);
  assert.ok(sim.fighters.every((f) => f.side === 'gang' && Math.hypot(f.x - spot.x, f.z - spot.z) < 8));
  const hero: EventPlayer = {
    kind: 'player', id: 'p1', characterId: 'hero', name: 'Hero', x: spot.x + 3, y: getWalkableSurfaceHeight(spot.x + 3, spot.z, SEED), z: spot.z, radius: 0.4, height: 1.8, alive: true, invulnerable: false, defense: 0, reduction: 0, vitals: { hp: 1e6, maxHp: 1e6 },
  } as EventPlayer;
  let struck = false;
  for (let i = 1; i < 300; i++) for (const e of sim.step(1 / 30, 1 + i / 30, [hero])) struck ||= e.type === 'npcHitPlayer';
  assert.ok(struck, 'the gang defends itself');
  assert.equal(keptPromise(state, 'hero'), false);
  const stored = JSON.parse(JSON.stringify(sim.export())) as EventState;
  const again = new EventSim(stored, null, crows, SEED, null, 12);
  for (const f of again.fighters) again.hit(f.id, 1e6, null, hero);
  again.step(1 / 30, 12, [hero]);
  assert.equal(again.result?.outcome, 'saved');
  assert.equal(keptPromise(stored, 'hero'), true);
});

console.log(`\n${passed} checks passed.`);
