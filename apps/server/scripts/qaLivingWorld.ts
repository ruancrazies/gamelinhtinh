/**
 * Living world QA (`npm run qa:world-events`): pure rules, the World Service on a real database, and convoys
 * played by server processes with players on both sides.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { App } from '../src/app.ts';
import type { BotClient } from '../src/botClient.ts';
import { openDb } from '../src/db/db.ts';
import { GameStore } from '../src/db/gameStore.ts';
import { migrate } from '../src/db/migrate.ts';
import { WorldStore } from '../src/db/worldStore.ts';
import type { PlayerEntry } from '../src/host.ts';
import { GANGS, TRAVELLERS } from '../../../packages/shared/src/livingWorld/cast.ts';
import { isHit } from '../../../packages/shared/src/combat.ts';
import {
  advanceUnattended,
  CONVOY,
  eventPosition,
  pointAlong,
  sharesFor,
  startConvoy,
  type EventResult,
  type EventState,
} from '../../../packages/shared/src/livingWorld/convoy.ts';
import { answerOffer } from '../../../packages/shared/src/livingWorld/eventDirector.ts';
import { decide } from '../../../packages/shared/src/livingWorld/npcBrain.ts';
import { EventSim } from '../../../packages/shared/src/npcSim.ts';
import { worldTime } from '../../../packages/shared/src/worldClock.ts';
import { api, connect, newCharacter, sleep, startServer, suite, testDatabase, until, yawTo, type Login } from './lib/onlineHarness.ts';

const { test, done } = suite('Living world QA');
const elira = TRAVELLERS[0];
const crows = GANGS[0];
const PACE = { gapSeconds: 600 };
const SEED = 1;

const freshConvoy = (seed: number, now: number, strength = 1): EventState => startConvoy('e', elira, crows, strength, seed, now);

// --------------------------------------------------------------------------- pure rules

await test('Decisions replay from their seed and explain themselves', () => {
  const options = [
    { choice: 'a' as const, reasons: [['gần', 0.5], ['nguy hiểm', -0.1]] as const },
    { choice: 'b' as const, reasons: [['giàu', 0.45]] as const },
  ];
  assert.deepEqual(decide(options, 7), decide(options, 7));
  const picks = new Set(Array.from({ length: 40 }, (_, i) => decide(options, i).choice));
  assert.equal(picks.size, 2, 'close calls go either way');
  const d = decide(options, 1);
  assert.ok(d.because.length > 0 && !d.because.includes('nguy hiểm'));
  const stranger = { reputation: 0, saved: false, wronged: false };
  const accepts = (p: typeof stranger) => Array.from({ length: 50 }, (_, i) => answerOffer(elira.personality, 'convoy', p, false, i)).filter((x) => x.choice === 'accept').length;
  assert.ok(accepts({ ...stranger, reputation: 80 }) > accepts(stranger) || accepts(stranger) === 50);
  assert.equal(accepts({ ...stranger, wronged: true }), 0, 'a traitor is never taken back');
});

await test('An unattended convoy ends the same however often it is looked at', () => {
  const outcomes = new Map<string, number>();
  for (let seed = 1; seed <= 200; seed++) {
    const run = (every: number): EventResult => {
      const s = freshConvoy(seed, 0);
      for (let t = 0; ; t += every) {
        const r = advanceUnattended(s, t, crows.personality, elira.personality);
        if (r) return r;
        assert.ok(t < 5000, 'an event always ends');
      }
    };
    const often = run(5);
    assert.equal(run(60).outcome, often.outcome);
    // One look long after everything is over, as after a night without any server running.
    const late = freshConvoy(seed, 0);
    let r = advanceUnattended(late, 90_000, crows.personality, elira.personality);
    r ??= advanceUnattended(late, 90_000, crows.personality, elira.personality);
    assert.equal(r?.outcome, often.outcome);
    outcomes.set(often.outcome, (outcomes.get(often.outcome) ?? 0) + 1);
  }
  console.log(`      200 convoys nobody came to: ${[...outcomes].map(([k, n]) => `${k} ${n}`).join(', ')}`);
  assert.ok((outcomes.get('saved') ?? 0) > 20 && (outcomes.get('captured') ?? 0) > 20, 'neither side always wins');
});

await test('Detailed fights end, replay exactly and survive being stored half way', () => {
  const play = (seed: number, breakAt: number | null): { result: EventResult; ticks: number } => {
    let state = freshConvoy(seed, 0);
    let now = state.ambushAt / CONVOY.speed - 15;
    let sim = new EventSim(state, elira, crows, SEED, null, now);
    for (let i = 1; i < 30 * 600; i++) {
      now += 1 / 30;
      sim.step(1 / 30, now, []);
      if (sim.result) return { result: sim.result, ticks: i };
      if (i === breakAt) {
        state = JSON.parse(JSON.stringify(sim.export())) as EventState;
        sim = new EventSim(state, elira, crows, SEED, null, now);
      }
    }
    throw new Error(`fight ${seed} never ended`);
  };
  const tally = new Map<string, number>();
  for (let seed = 1; seed <= 25; seed++) {
    const a = play(seed, null);
    tally.set(a.result.outcome, (tally.get(a.result.outcome) ?? 0) + 1);
    if (seed <= 5) assert.deepEqual(play(seed, null), a);
    if (seed <= 10) assert.ok(play(seed, 900).result, 'a stored fight goes on to an end');
  }
  console.log(`      25 fights without players: ${[...tally].map(([k, n]) => `${k} ${n}`).join(', ')}`);
  assert.ok(tally.size >= 2, 'the outcome is open');
});

await test('Rewards follow effort: turncoats and bystanders get nothing', () => {
  const c = { a: { name: 'A', convoy: 900, gang: 0 }, b: { name: 'B', convoy: 100, gang: 0 }, c: { name: 'C', convoy: 200, gang: 500 }, d: { name: 'D', convoy: 3, gang: 0 } };
  const shares = sharesFor(c, 'convoy');
  assert.deepEqual(shares.map((s) => s.characterId), ['a', 'b']);
  assert.ok(Math.abs(shares[0].fraction - 0.897) < 0.01);
  assert.deepEqual(sharesFor(c, 'gang').map((s) => s.characterId), ['c']);
});

// --------------------------------------------------------------------------- World Service

const database = await testDatabase();

/** Empties the world's story between tests. */
async function resetWorld(url: string): Promise<void> {
  const db = await openDb(url);
  await migrate(db);
  await db.script(`
    delete from npcs where arrived_at is not null;
    update npcs set event_id = null, status = 'alive', recovers_at = null, last_trip_at = 0;
    delete from event_reports; delete from world_events; delete from character_reputation; delete from character_flags;
    update factions set strength = 1; update world_state set next_event_at = 0, turn = 0;`);
  await db.close();
}

await test('The storyteller starts one convoy at a time, keeps its pace and settles it alone', async () => {
  await resetWorld(database.url);
  const db = await openDb(database.url);
  try {
    const world = new WorldStore(db, new GameStore(db));
    await world.seed();
    await world.seed();
    let now = 100_000;
    await Promise.all([world.turn(now, PACE), world.turn(now, PACE), world.turn(now, PACE)]);
    assert.equal((await world.activeEvents()).length, 1, 'simultaneous turns start one event');
    const [first] = await world.activeEvents();
    let turns = 0;
    let sawRescue = false;
    const kinds = new Set<string>();
    while (now < 100_000 + 40_000) {
      now += 60;
      turns++;
      await world.turn(now, PACE);
      const active = await world.activeEvents();
      assert.ok(active.length <= 1, 'one story at a time');
      for (const e of active) {
        kinds.add(e.id);
        sawRescue ||= e.kind === 'rescue';
      }
    }
    assert.ok(!(await world.activeEvents()).some((e) => e.id === first.id));
    const history = await world.history(100);
    const resolved = history.filter((h) => h.kind === 'world_event_resolved').length;
    assert.ok(resolved >= 3 && history.every((h) => h.text.length > 0));
    // A story every ten minutes at most, not one per turn.
    assert.ok(kinds.size <= 40_000 / PACE.gapSeconds + 2, `${kinds.size} events in ${turns} turns`);
    const npcs = await db.query<{ id: string; status: string }>('select id, status from npcs order by id');
    console.log(`      ${kinds.size} events, rescue seen: ${sawRescue}, now: ${npcs.rows.map((n) => `${n.id.split('_').at(-1)} ${n.status}`).join(', ')}`);
  } finally {
    await db.close();
  }
});

await test('Only the holder of an event may report it, and a repeated report changes nothing', async () => {
  await resetWorld(database.url);
  const db = await openDb(database.url);
  try {
    const store = new GameStore(db);
    const world = new WorldStore(db, store);
    await world.seed();
    const name = `qa_${randomUUID().slice(0, 8)}`;
    const hero = await store.createCharacter(await store.register(name, 'password-1'), name);
    const id = await world.start((e) => startConvoy(e, elira, crows, 1, 5, 0), 0);

    const claims = await Promise.all(['s1', 's2', 's3'].map((s) => world.claim(id, s)));
    const won = claims.findIndex((c) => c !== null);
    assert.equal(claims.filter(Boolean).length, 1, 'one shard gets the event');
    const holder = `s${won + 1}`;
    const { version, state } = claims[won]!;
    state.contributions[hero.id] = { name, convoy: 500, gang: 0 };
    assert.equal(await world.checkpoint(id, holder, version, state), true);
    assert.equal(await world.checkpoint(id, 'intruder', version, state), false);
    await world.turn(90_000, PACE);
    assert.equal((await world.activeEvents()).length, 1, 'the storyteller leaves a leased event alone');

    // The holder goes silent, another shard takes over from the checkpoint, then the first one wakes up.
    await db.query(`update world_events set lease_until = now() - interval '1 second' where id = $1`, [id]);
    const second = (await world.claim(id, 'later'))!;
    assert.equal(second.version, version + 1);
    assert.equal(second.state.contributions[hero.id].convoy, 500);
    const saved: EventResult = { outcome: 'saved', costly: false, killer: null, reason: 'test' };
    const stale = await world.report(randomUUID(), id, holder, version, state, { ...saved, outcome: 'killed' }, 100, PACE);
    assert.equal(stale.accepted, false);

    const reportId = randomUUID();
    const answers = await Promise.all(Array.from({ length: 6 }, () => world.report(reportId, id, 'later', second.version, second.state, saved, 100, PACE)));
    for (const a of answers) assert.deepEqual(a, answers[0]);
    assert.equal(answers[0].accepted, true);
    assert.equal(answers[0].rewards[0].exp, CONVOY.expPool);
    assert.equal((await world.report(randomUUID(), id, 'later', second.version, second.state, saved, 100, PACE)).accepted, false, 'an ended event stays ended');

    const count = async (sql: string, ...params: unknown[]) => Number((await db.query<{ n: string | number }>(sql, params)).rows[0].n);
    assert.equal(await count(`select count(*) as n from event_log where kind = 'world_event_resolved' and subject_id = $1`, id), 1);
    assert.equal(await count('select score as n from character_reputation where character_id = $1 and faction_id = $2', hero.id, 'valdoria'), CONVOY.reputationPool);
    assert.equal(await count('select count(*) as n from character_flags where character_id = $1 and flag = $2', hero.id, `saved:${elira.id}`), 1);
    assert.deepEqual(await world.standing(hero.id, elira.id, 'valdoria'), { reputation: CONVOY.reputationPool, saved: true, wronged: false });
  } finally {
    await db.close();
  }
});

await test('Robbing a convoy no gang was after is saved and remembered like any other robbery', async () => {
  await resetWorld(database.url);
  const db = await openDb(database.url);
  try {
    const store = new GameStore(db);
    const world = new WorldStore(db, store);
    await world.seed();
    const name = `qa_${randomUUID().slice(0, 8)}`;
    const robber = await store.createCharacter(await store.register(name, 'password-1'), name);
    const id = await world.start((e) => startConvoy(e, elira, null, 1, 5, 0), 0);
    const { version, state } = (await world.claim(id, 's1'))!;
    assert.equal(state.gangId, null);
    state.contributions[robber.id] = { name, convoy: 0, gang: 500 };

    const killed: EventResult = { outcome: 'killed', costly: true, killer: robber.id, reason: 'test' };
    const answer = await world.report(randomUUID(), id, 's1', version, state, killed, 100, PACE);
    assert.equal(answer.accepted, true);
    assert.deepEqual((await db.query('select status, outcome from world_events where id = $1', [id])).rows[0], { status: 'resolved', outcome: 'killed' });
    assert.deepEqual((await db.query('select status from npcs where id = $1', [elira.id])).rows[0], { status: 'dead' });
    // Only the traveller's nation has an opinion: there is no gang to be pleased.
    const rep = await db.query('select faction_id, score from character_reputation where character_id = $1', [robber.id]);
    assert.deepEqual(rep.rows, [{ faction_id: 'valdoria', score: -CONVOY.reputationPool - 100 }]);
    assert.equal((await world.standing(robber.id, elira.id, 'valdoria')).wronged, true);
  } finally {
    await db.close();
  }
});

// --------------------------------------------------------------------------- on a running server

const LIVE = { worldEvents: true, worldEventGapSeconds: 1e6, pvp: true, defaultPlayerLevel: 40 } as const;

/** Puts a scripted convoy on the road shortly before its ambush. */
async function stageConvoy(app: App, secondsToAmbush: number, seed = 5): Promise<{ id: string; at: { x: number; z: number } }> {
  const world = new WorldStore(app.db!, app.server.store!);
  const probe = startConvoy('probe', elira, crows, 1, seed, 0);
  const now = worldTime();
  const id = await world.start((e) => startConvoy(e, elira, crows, 1, seed, now - probe.ambushAt / CONVOY.speed + secondsToAmbush), now);
  return { id, at: pointAlong(probe.road, probe.ambushAt) };
}

const simOf = (app: App): EventSim | undefined => app.server.worldEvents!.sims()[0];

/** Reach of the widest player swing, a little generous: whoever stands inside may be hit. */
const SWING = { range: 3.4, arc: Math.PI * 0.9 };

/**
 * Heading for a swing that strikes more of `side` than of everyone else, or null. A swing hits friend and foe
 * alike, so in a brawl a bot that swings blindly earns as much with one side as with the other.
 */
function cleanSwing(sim: EventSim, from: PlayerEntry['sim'], side: 'convoy' | 'gang'): number | null {
  let best: number | null = null;
  let bestScore = 0;
  for (let i = 0; i < 24; i++) {
    const yaw = (i / 24) * Math.PI * 2;
    const score = sim.fighters
      .filter((f) => isHit(from, yaw, SWING, f))
      .reduce((sum, f) => sum + (f.side === side && f.role !== 'vip' ? 1 : -1), 0);
    if (score > bestScore) [best, bestScore] = [yaw, score];
  }
  return best;
}

/** Keeps a bot fighting the nearest living NPC of one side, dodging nothing and sparing the others where it can. */
function fight(app: App, bot: BotClient, entry: PlayerEntry, side: 'convoy' | 'gang'): () => void {
  let cleanAt = performance.now();
  const timer = setInterval(() => {
    const sim = simOf(app);
    const foe = sim?.fighters
      .filter((f) => f.alive && f.side === side && f.role !== 'vip')
      .sort((a, b) => Math.hypot(a.x - entry.sim.x, a.z - entry.sim.z) - Math.hypot(b.x - entry.sim.x, b.z - entry.sim.z))[0];
    if (!sim || !foe) return;
    entry.sim.vitals.hp = entry.sim.vitals.maxHp; // this is about the event, not about surviving it
    const d = Math.hypot(foe.x - entry.sim.x, foe.z - entry.sim.z);
    const yaw = d < 3 ? cleanSwing(sim, entry.sim, side) : null;
    if (yaw !== null || d >= 3) cleanAt = performance.now();
    // Without a clean swing, walk around the foe; in a dense crowd there may never be one, so strike all the same.
    const swing = yaw !== null || performance.now() - cleanAt > 700;
    const camYaw = yaw !== null ? yaw + Math.PI : yawTo(entry.sim, foe);
    bot.sendInput({ moveX: !swing && d <= 1.8 ? 1 : 0, moveZ: d > 1.8 ? -1 : 0, sprint: d > 6, jump: false, camYaw, camPitch: 0.2, attackPressed: swing, attackReleased: swing });
  }, 33);
  return () => clearInterval(timer);
}

/** One player needs minutes to wear down a whole gang; where only the ending matters, this brings it close. */
function exhaustGang(sim: EventSim): void {
  for (const f of sim.fighters) if (f.side === 'gang') f.vitals.hp = Math.min(f.vitals.hp, 100);
}

async function enter(app: App, login: Login, at: { x: number; z: number }): Promise<{ bot: BotClient; entry: PlayerEntry }> {
  const joined = await connect(app, { login });
  joined.entry.sim.spawnAt(at.x, at.z, 0);
  return joined;
}

const fresh = async (config = {}) => {
  await resetWorld(database.url);
  const app = await startServer(database.url, { ...LIVE, ...config });
  // The director's first turn may have started a story of its own.
  await until('first turn', async () => Number((await app.db!.query<{ turn: string }>('select turn from world_state')).rows[0].turn) > 0);
  await app.db!.script(`update npcs set event_id = null; delete from world_events; update world_state set next_event_at = 1e12;`);
  await sleep(100);
  return app;
};

await test('Two players on opposite sides decide a convoy; the ending is written once and both are remembered', async () => {
  // Whoever has a part in a story hears of work from it (quests/encounters.ts).
  const app = await fresh({ encounterChance: 100, encounterGapSeconds: 0 });
  try {
    const [friend, foe] = [await newCharacter(app, `Hiệp ${process.pid}`), await newCharacter(app, `Cướp ${process.pid}`)];
    const { id, at } = await stageConvoy(app, 16);
    const a = await enter(app, friend, { x: at.x + 30, z: at.z + 10 });
    const b = await enter(app, foe, { x: at.x - 30, z: at.z + 10 });
    await until('the event comes to life', () => simOf(app) !== undefined);
    await until('news reaches the players', () => a.bot.events.some((e) => e.kind === 'worldNews' && e.eventId === id && e.x !== undefined));
    await until('NPCs in the snapshot', () => (a.bot.latestSnapshot?.npcs.length ?? 0) === simOf(app)!.fighters.length);

    const sim = simOf(app)!;
    const boss = sim.fighters.find((f) => f.role === 'boss')!;
    const vip = sim.fighters.find((f) => f.role === 'vip')!;
    b.entry.sim.spawnAt(boss.x + 2, boss.z, 0);
    b.bot.act({ kind: 'npcTalk', npcId: boss.id, topic: 'news' });
    await until('small talk', () => b.bot.events.some((e) => e.kind === 'npcSpeech' && e.accepted === null));
    b.bot.act({ kind: 'npcTalk', npcId: vip.id, topic: 'join' });
    await until('too far to talk', () => b.bot.events.some((e) => e.kind === 'error' && e.code === 'action_failed'));
    await app.server.queue.drain();
    assert.equal(b.bot.eventsOf('questFound').length, 0, 'a gang asks no favours');
    b.entry.sim.spawnAt(vip.x + 2, vip.z, 0);
    b.bot.act({ kind: 'npcTalk', npcId: vip.id, topic: 'news' });
    await until('an errand from the convoy', () => b.bot.eventsOf('questFound').length === 1);
    assert.match(b.bot.eventsOf('questFound')[0].quest.objective.kind, /^(visit|event)$/);

    // The convoy walks into the ambush.
    const start = { ...sim.center };
    await until('the ambush', () => sim.underAttack, 40_000);
    assert.ok(Math.hypot(sim.center.x - start.x, sim.center.z - start.z) > 5, 'the convoy was moving');
    a.entry.sim.spawnAt(vip.x + 3, vip.z, 0);
    a.bot.act({ kind: 'npcTalk', npcId: vip.id, topic: 'join' });
    await until('an answer', () => a.bot.events.some((e) => e.kind === 'npcSpeech' && e.accepted !== null));

    const stopA = fight(app, a.bot, a.entry, 'gang');
    const stopB = fight(app, b.bot, b.entry, 'convoy');
    await until('both have fought', () => {
      const c = sim.state.contributions;
      return (c[friend.characterId]?.convoy ?? 0) > 50 && (c[foe.characterId]?.gang ?? 0) - (c[foe.characterId]?.convoy ?? 0) > 300;
    }, 40_000);
    stopB();
    exhaustGang(sim);
    await until('an ending', () => sim.result !== null, 90_000);
    stopA();
    await until('the ending is announced', () => a.bot.events.some((e) => e.kind === 'worldNews' && e.eventId === id && e.over));
    await app.server.queue.drain();

    const q = <T>(sql: string, ...p: unknown[]) => app.db!.query<T>(sql, p).then((r) => r.rows);
    const [event] = await q<{ status: string; outcome: string }>('select status, outcome from world_events where id = $1', id);
    assert.equal(event.status, 'resolved');
    assert.equal(event.outcome, sim.result!.outcome);
    assert.equal((await q(`select 1 from event_log where kind = 'world_event_resolved' and subject_id = $1`, id)).length, 1);
    assert.equal((await q(`select 1 from event_log where kind = 'npc_decision' and subject_id = $1`, id)).length, 1);
    const rep = new Map((await q<{ character_id: string; score: number }>(`select character_id, score from character_reputation where faction_id = 'valdoria'`)).map((r) => [r.character_id, r.score]));
    assert.ok((rep.get(foe.characterId) ?? 0) < 0, 'the attacker is remembered');
    if (event.outcome === 'saved') {
      assert.ok(rep.get(friend.characterId)! > 0);
      assert.ok(a.bot.events.some((e) => e.kind === 'expGained') && a.bot.events.some((e) => e.kind === 'reputation'));
      await until('the saved ask one more thing', () => a.bot.eventsOf('questFound').length > 0);
    }
    const { body } = await api(app, 'GET', '/api/world/history?limit=5');
    assert.ok(body.events.length >= 2 && body.events.length <= 5);
    console.log(`      ${event.outcome}: "${(body.events as Array<{ kind: string; text: string }>).find((e) => e.kind === 'world_event_resolved')!.text}"`);
    a.bot.disconnect();
    b.bot.disconnect();
  } finally {
    await app.stop();
  }
});

await test('A crash in the middle of a fight resumes it from the last checkpoint', async () => {
  let app = await fresh();
  const hero = await newCharacter(app, `Bền ${process.pid}`);
  const { id, at } = await stageConvoy(app, 8, 9);
  const one = await enter(app, hero, { x: at.x + 20, z: at.z });
  await until('the ambush', () => simOf(app)?.underAttack ?? false, 30_000);
  const stop = fight(app, one.bot, one.entry, 'gang');
  await until('blood is drawn', () => (simOf(app)!.state.contributions[hero.characterId]?.convoy ?? 0) > 300, 30_000);
  await sleep(3500); // one checkpoint
  stop();
  const before = simOf(app)!;
  assert.equal(before.result, null, 'the fight is still on');
  const lostGang = before.fighters.reduce((s, f) => s + (f.side === 'gang' ? f.vitals.maxHp - f.vitals.hp : 0), 0);
  one.bot.disconnect();
  await app.server.crash();
  await app.db!.close();

  app = await startServer(database.url, LIVE);
  try {
    const [stored] = await new WorldStore(app.db!, app.server.store!).activeEvents();
    assert.equal(stored.id, id);
    assert.ok(stored.state.contributions[hero.characterId].convoy > 300);
    // Within the old lease the same shard id may take its event straight back.
    const two = await enter(app, hero, { x: at.x + 20, z: at.z });
    await until('the fight is back', () => simOf(app) !== undefined, 25_000);
    const again = simOf(app)!;
    const lostAfter = again.fighters.reduce((s, f) => s + (f.side === 'gang' ? f.vitals.maxHp - f.vitals.hp : 0), 0);
    assert.ok(again.underAttack && lostAfter > 0 && lostAfter >= lostGang * 0.4, `wounds persist (${Math.round(lostGang)} before, ${Math.round(lostAfter)} after)`);
    const stopTwo = fight(app, two.bot, two.entry, 'gang');
    exhaustGang(again);
    await until('an ending', () => again.result !== null, 90_000);
    stopTwo();
    await app.server.queue.drain();
    const n = await app.db!.query(`select 1 from event_log where kind = 'world_event_resolved' and subject_id = $1`, [id]);
    assert.equal(n.rows.length, 1);
    two.bot.disconnect();
  } finally {
    await app.stop();
  }
});

await test('An abandoned event goes back to the storyteller and carries on alone', async () => {
  const app = await fresh();
  try {
    const hero = await newCharacter(app, `Xa ${process.pid}`);
    const { id, at } = await stageConvoy(app, 300, 3);
    const world = new WorldStore(app.db!, app.server.store!);
    const [stored] = await world.activeEvents();
    const { bot, entry } = await enter(app, hero, eventPosition(stored.state, worldTime()));
    await until('claimed', () => simOf(app) !== undefined);
    const seen = { ...simOf(app)!.center };
    entry.sim.spawnAt(at.x + 3000, at.z, 0);
    await until('released', () => app.server.worldEvents!.liveCount === 0, 20_000);
    await app.server.queue.drain();
    const [after] = await world.activeEvents();
    assert.equal(after.id, id);
    assert.equal(after.held, false);
    const now = eventPosition(after.state, worldTime());
    const walked = Math.hypot(now.x - seen.x, now.z - seen.z);
    assert.ok(walked > 15 && walked < 80, `the convoy kept walking (${walked.toFixed(1)} m)`);
    bot.disconnect();
  } finally {
    await app.stop();
  }
});

database.cleanUp();
done();
process.exit(0);
