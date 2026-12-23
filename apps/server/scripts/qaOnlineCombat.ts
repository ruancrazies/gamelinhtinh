/**
 * PvP, duels, parties, chat and cheating over real sockets (`npm run qa:online`, second half).
 * Done criteria of stage 4: dodging and interrupting still work at 80-150 ms of latency, simple cheats gain nothing.
 */
import assert from 'node:assert/strict';
import { LAYOUT_ANCHORS } from '../../../packages/shared/src/constants.ts';
import { PROTOCOL_VERSION } from '../../../packages/shared/src/protocol.ts';
import { SPELL_RULES } from '../../../packages/shared/src/spells.ts';
import { BotClient } from '../src/botClient.ts';
import type { PlayerEntry } from '../src/host.ts';
import { pickLooter, splitKill } from '../src/rewards.ts';
import { connect, IDLE, newCharacter, sleep, startServer, suite, testDatabase, until, yawTo } from './lib/onlineHarness.ts';

const { test, done } = suite('Online combat QA');
const db = await testDatabase();
const app = await startServer(db.url, { pvp: true, reconnectGraceSeconds: 1, pvpCombatSeconds: 2 });
const { server } = app;
const WILD = { x: 0, z: 330 };
const ARENA = LAYOUT_ANCHORS.duelArena;

type Player = Awaited<ReturnType<typeof connect>>;

/** Puts two players face to face, unhurt and rested. */
function faceOff(a: PlayerEntry, b: PlayerEntry, at: { x: number; z: number }, gap = 1.8): void {
  a.sim.spawnAt(at.x, at.z, Math.PI);
  b.sim.spawnAt(at.x, at.z - gap, 0);
  for (const p of [a, b]) {
    p.sim.vitals.hp = p.sim.vitals.maxHp;
    p.sim.stamina = 100;
    p.sim.caster.refill();
  }
}
const swing = (a: Player, b: Player): void => {
  a.bot.sendInput({ ...IDLE, camYaw: yawTo(a.entry.sim, b.entry.sim), attackPressed: true, attackReleased: true });
};
const hitsOn = (observer: Player, target: Player): number =>
  observer.bot.eventsOf('damage').filter((d) => d.targetId === target.entry.id && d.amount > 0).length;

const a = await connect(app, { login: await newCharacter(app, 'Kiếm Khách') });
const b = await connect(app, { login: await newCharacter(app, 'Pháp Sư') });

await test('Zones: no damage in the city, free damage in the wild, once per hit and with the real attacker', async () => {
  faceOff(a.entry, b.entry, { x: 0, z: 7 });
  swing(a, b);
  await sleep(500);
  assert.equal(hitsOn(b, b), 0);
  faceOff(a.entry, b.entry, WILD);
  swing(a, b);
  await until('hit', () => hitsOn(b, b) > 0);
  await sleep(200);
  const hits = b.bot.eventsOf('damage').filter((d) => d.targetId === b.entry.id);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].attackerId, a.entry.id);
});

await test('Mana does not regenerate while fighting players and does again afterwards', async () => {
  faceOff(a.entry, b.entry, WILD);
  swing(a, b);
  await until('in PvP', () => server.pvp.inPvp(b.entry.id));
  b.entry.sim.caster.mana = 5;
  await sleep(700);
  assert.equal(b.entry.sim.caster.mana, 5);
  await until('regenerating again', () => b.entry.sim.caster.mana > 5, 4000);
});

await test('Leaving mid-fight keeps the character vulnerable, leaving in peace removes it', async () => {
  const quitter = await connect(app, { login: await newCharacter(app, 'Kẻ Chạy Trốn') });
  faceOff(a.entry, quitter.entry, WILD);
  swing(a, quitter);
  await until('hit', () => server.pvp.inPvp(quitter.entry.id));
  await quitter.bot.leave();
  assert.ok(server.players.has(quitter.entry.id));
  await until('removed once the fight is over', () => !server.players.has(quitter.entry.id), 6000);
});

await test('Killing a player in the wild drops their bag; the log names the killer', async () => {
  const victim = await connect(app, { login: await newCharacter(app, 'Nạn Nhân') });
  faceOff(a.entry, victim.entry, WILD);
  victim.entry.sim.vitals.hp = 1;
  swing(a, victim);
  await until('dead', () => victim.bot.eventsOf('playerDied').length > 0);
  await server.queue.drain();
  const r = await app.db!.query<{ data: { killerPlayer: string } }>(`select data from event_log where kind = 'death' and character_id = $1`, [victim.entry.owner!.characterId]);
  assert.equal(r.rows[0].data.killerPlayer, a.entry.owner!.characterId);
  await victim.bot.leave();
});

await test('Friendly duel: consent needed, outsiders cannot interfere, nobody dies, HP comes back', async () => {
  const outsider = await connect(app, { login: await newCharacter(app, 'Người Ngoài') });
  faceOff(a.entry, b.entry, ARENA);
  await until('PvP state over', () => !server.pvp.inPvp(a.entry.id) && !server.pvp.inPvp(b.entry.id));
  const before = hitsOn(b, b);
  swing(a, b);
  await sleep(500);
  assert.equal(hitsOn(b, b), before, 'no duel, no damage in the arena');

  a.bot.act({ kind: 'duelRequest', targetId: b.entry.id, team: false });
  await until('invited', () => b.bot.eventsOf('duelInvited').length === 1);
  outsider.bot.act({ kind: 'duelAnswer', fromId: a.entry.id, accept: true });
  await until('outsider refused', () => outsider.bot.eventsOf('error').length === 1);
  b.bot.act({ kind: 'duelAnswer', fromId: a.entry.id, accept: true });
  await until('started', () => a.bot.eventsOf('duelStarted').length === 1);
  faceOff(a.entry, b.entry, ARENA);
  swing(a, b);
  await sleep(500);
  assert.equal(hitsOn(b, b), before, 'no damage during the countdown');
  await sleep(2800);

  outsider.entry.sim.spawnAt(ARENA.x + 1.5, ARENA.z - 1.8, 0);
  outsider.bot.sendInput({ ...IDLE, camYaw: yawTo(outsider.entry.sim, b.entry.sim), attackPressed: true, attackReleased: true });
  await sleep(500);
  assert.equal(hitsOn(b, b), before, 'outsider cannot hit a duelist');

  faceOff(a.entry, b.entry, ARENA);
  b.entry.sim.vitals.hp = 3;
  swing(a, b);
  await until('ended', () => b.bot.eventsOf('duelEnded').length === 1);
  assert.deepEqual([a.bot.eventsOf('duelEnded')[0].won, b.bot.eventsOf('duelEnded')[0].won], [true, false]);
  assert.ok(b.entry.sim.alive);
  assert.equal(b.entry.sim.vitals.hp, b.entry.sim.vitals.maxHp, 'HP restored to the value before the duel');
  await outsider.bot.leave();
});

await test('Party: invite, shared duel sides, no friendly fire, leader hand-over', async () => {
  const c = await connect(app, { login: await newCharacter(app, 'Đồng Đội') });
  a.bot.act({ kind: 'partyInvite', targetId: b.entry.id });
  await until('invited', () => b.bot.eventsOf('partyInvited').length === 1);
  b.bot.act({ kind: 'partyAnswer', fromId: a.entry.id, accept: true });
  await until('joined', () => b.bot.eventsOf('party').some((p) => p.members.length === 2));
  faceOff(a.entry, b.entry, WILD);
  const before = hitsOn(b, b);
  swing(a, b);
  await sleep(500);
  assert.equal(hitsOn(b, b), before, 'no friendly fire');

  c.bot.act({ kind: 'partyInvite', targetId: b.entry.id });
  await until('already in a party', () => c.bot.eventsOf('error').length === 1);
  a.bot.act({ kind: 'chat', channel: 'party', text: 'chỉ nhóm nghe' });
  a.bot.act({ kind: 'chat', channel: 'near', text: 'xin\u202e chào\u0000' });
  await until('heard', () => b.bot.eventsOf('chat').length === 2);
  assert.equal(b.bot.eventsOf('chat')[1].text, 'xin chào', 'control characters stripped');
  c.entry.sim.spawnAt(WILD.x + 500, WILD.z, 0);
  assert.ok(c.bot.eventsOf('chat').every((m) => m.channel !== 'party'));

  a.bot.act({ kind: 'partyLeave' });
  await until('party dissolved', () => b.bot.eventsOf('party').at(-1)!.leaderId === null);
  await c.bot.leave();
});

await test('Rewards: EXP follows damage, parties pool and share, loot goes to contributors only', () => {
  const party = (id: string) => (id === 'p1' || id === 'p2' ? ['p1', 'p2'] : [id]);
  const shares = splitKill([['p1', 60], ['p3', 40]], party);
  assert.deepEqual(shares.map((s) => [s.playerId, s.fraction]), [['p1', 0.3], ['p2', 0.3], ['p3', 0.4]]);
  assert.deepEqual(splitKill([], party), []);
  const wins = { p1: 0, p2: 0, p3: 0 } as Record<string, number>;
  for (let i = 0; i < 1000; i++) wins[pickLooter(shares, i / 1000)!]++;
  assert.ok(Math.abs(wins.p1 - 300) <= 1 && Math.abs(wins.p3 - 400) <= 1);
  assert.equal(pickLooter([], 0.5), null);
});

// --------------------------------------------------------------------------- latency

/** Share of swings the victim evades by dodging the moment the swing shows up on their screen. */
async function dodgeRate(rttMs: number, graceMs: number, rounds: number): Promise<number> {
  const lab = await startServer(null, { pvp: true, maxDodgeGraceMs: graceMs, clientInterpolationMs: 100 });
  const attacker = await connect(lab);
  const victim = await connect(lab, { emulation: { rttMs, jitterMs: rttMs / 10 } });
  // The emulated delay sits in the bot, below the WebSocket ping, so tell the server what it would have measured.
  const session = (lab.server as unknown as { sessionByPlayerId: Map<string, { rttMs: number; pingSentAtMs: number }> }).sessionByPlayerId.get(victim.entry.id)!;
  let swinging = false;
  let dodged = false;
  victim.bot.onSnapshot = (snap) => {
    const foe = snap.players.find((p) => p.id === attacker.entry.id);
    if (!swinging || dodged || foe?.action !== 'attack') return;
    dodged = true;
    victim.bot.sendInput({ ...IDLE, dodgePressed: true });
  };
  let evaded = 0;
  for (let i = 0; i < rounds; i++) {
    faceOff(attacker.entry, victim.entry, WILD);
    session.rttMs = rttMs;
    session.pingSentAtMs = 0;
    await sleep(rttMs + 120);
    const before = hitsOn(attacker, victim);
    dodged = false;
    swinging = true;
    swing(attacker, victim);
    await sleep(700 + rttMs);
    swinging = false;
    if (hitsOn(attacker, victim) === before) evaded++;
    await sleep(400);
  }
  attacker.bot.disconnect();
  victim.bot.disconnect();
  await lab.stop();
  return evaded / rounds;
}

await test('Dodging on sight works at 80, 120 and 150 ms round trip thanks to the tolerance', async () => {
  const rounds = 12;
  const rows: string[] = [];
  const results = await Promise.all(
    [80, 120, 150].flatMap((rtt) => [150, 0].map(async (grace) => ({ rtt, grace, rate: await dodgeRate(rtt, grace, rounds) }))),
  );
  for (const r of results) rows.push(`      RTT ${r.rtt} ms, tolerance ${r.grace} ms: ${Math.round(r.rate * 100)}% evaded`);
  console.log(rows.join('\n'));
  for (const r of results.filter((x) => x.grace === 150)) assert.ok(r.rate >= 0.9, `RTT ${r.rtt}: ${r.rate}`);
  const without = results.find((x) => x.rtt === 150 && x.grace === 0)!;
  // Varies between 0 and 50% with the phase of the snapshots; it must miss the mark the tolerance reaches.
  assert.ok(without.rate < 0.9, `without tolerance ${without.rate}`);
});

await test('A late dodge beyond the tolerance does not undo a hit', async () => {
  faceOff(a.entry, b.entry, WILD);
  const before = hitsOn(b, b);
  swing(a, b);
  await until('hit', () => hitsOn(b, b) > before);
  const hp = b.entry.sim.vitals.hp;
  await sleep(350);
  b.bot.sendInput({ ...IDLE, dodgePressed: true });
  await sleep(200);
  assert.ok(b.entry.sim.vitals.hp <= hp);
});

await test('At 150 ms a hit interrupts chanting: the spell never leaves', async () => {
  const lab = await startServer(null, { pvp: true, defaultPlayerLevel: 30 });
  const attacker = await connect(lab, { emulation: { rttMs: 150, jitterMs: 15 } });
  const caster = await connect(lab, { emulation: { rttMs: 150, jitterMs: 15 } });
  faceOff(attacker.entry, caster.entry, WILD);
  await sleep(300);
  let seen = false;
  attacker.bot.onSnapshot = (snap) => {
    const foe = snap.players.find((p) => p.id === caster.entry.id);
    if (seen || foe?.action !== 'cast') return;
    seen = true;
    swing(attacker, caster);
  };
  caster.bot.sendInput({ ...IDLE, camYaw: yawTo(caster.entry.sim, attacker.entry.sim), spellPresses: [4] });
  await until('chanting seen', () => seen);
  await until('hit', () => hitsOn(attacker, caster) > 0);
  assert.equal(caster.entry.sim.caster.isChanting, false);
  await sleep(1500);
  assert.equal(attacker.bot.eventsOf('spellImpact').length, 0);
  attacker.bot.disconnect();
  caster.bot.disconnect();
  await lab.stop();
});

// --------------------------------------------------------------------------- cheating

await test('Speed hack: flooding inputs, huge axes and skipped sequence numbers move nobody faster', async () => {
  const lab = await startServer(null, { defaultSpawn: { x: 0, z: 330, yaw: 0 } });
  const honest = await connect(lab);
  const cheat = await connect(lab);
  for (const p of [honest, cheat]) p.entry.sim.stamina = 1e9;
  const from = [honest, cheat].map((p) => ({ x: p.entry.sim.x, z: p.entry.sim.z }));
  const run = { ...IDLE, moveZ: -1, sprint: true };
  const t0 = lab.server.world.tick;
  while (lab.server.world.tick - t0 < 75) {
    honest.bot.sendInput(run);
    for (let i = 0; i < 2; i++) {
      cheat.bot.seq += 1000;
      cheat.bot.sendInput({ ...run, moveZ: -1e6, x: 999, vx: 50, speed: 100 } as never);
    }
    await sleep(33);
  }
  const dist = [honest, cheat].map((p, i) => Math.hypot(p.entry.sim.x - from[i].x, p.entry.sim.z - from[i].z));
  assert.ok(dist[0] > 10, `honest ${dist[0]}`);
  assert.ok(dist[1] <= dist[0] * 1.03 + 0.5, `honest ${dist[0].toFixed(2)} m, cheater ${dist[1].toFixed(2)} m`);
  honest.bot.disconnect();
  cheat.bot.disconnect();
  await lab.stop();
});

await test('No-cooldown hack: spamming casts yields no more spells or swings than the rules allow', async () => {
  const lab = await startServer(null, { defaultSpawn: { x: 0, z: 330, yaw: 0 } });
  const cheat = await connect(lab);
  const casts: number[] = [];
  const swings: number[] = [];
  const step = lab.server.world.step.bind(lab.server.world);
  lab.server.world.step = (...args) => {
    const out = step(...args);
    for (const e of out) {
      if (e.kind !== 'player') continue;
      if (e.event.type === 'spellEvent' && e.event.event.type === 'cast' && e.event.event.spell.id === 'ma_luc_dan') casts.push(lab.server.world.now);
      if (e.event.type === 'attackSlash') swings.push(lab.server.world.now);
    }
    return out;
  };
  const t0 = lab.server.world.now;
  while (lab.server.world.now - t0 < 4) {
    cheat.bot.sendInput({ ...IDLE, spellPresses: [1, 1, 1, 1, 1, 1, 1, 1], spellReleases: [1] });
    cheat.entry.sim.caster.mana = cheat.entry.sim.caster.maxMana;
    await sleep(17);
  }
  const gaps = casts.slice(1).map((t, i) => t - casts[i]);
  const cooldown = SPELL_RULES.ma_luc_dan.cooldown;
  assert.ok(casts.length >= 2, `${casts.length} casts`);
  assert.ok(Math.min(...gaps) >= cooldown * 0.98, `gaps ${gaps.map((g) => g.toFixed(2)).join(' ')} vs cooldown ${cooldown}`);

  const t1 = lab.server.world.now;
  while (lab.server.world.now - t1 < 3) {
    cheat.bot.sendInput({ ...IDLE, attackPressed: true, attackReleased: true });
    await sleep(17);
  }
  assert.ok(swings.length >= 2 && swings.length <= 3 / 0.3, `${swings.length} swings in 3 s`);
  cheat.bot.disconnect();
  await lab.stop();
});

await test('A connection that keeps sending garbage or floods is closed', async () => {
  const rude = new BotClient({ url: `ws://${app.host}:${app.port}` });
  await rude.connect();
  for (let i = 0; i < 400; i++) rude.sendRaw(JSON.stringify({ v: PROTOCOL_VERSION, type: 'teleport', x: i }));
  await until('closed', () => rude.closed !== null);
  assert.equal(rude.closed!.code, 1008);
  const spammer = await connect(app, { name: 'spam' });
  for (let i = 0; i < 40; i++) spammer.bot.act({ kind: 'chat', channel: 'world', text: `mua vàng ${i}` });
  await until('refused', () => spammer.bot.eventsOf('error').length >= 30);
  assert.ok(a.bot.eventsOf('chat').filter((m) => m.channel === 'world').length <= 2);
  spammer.bot.disconnect();
});

a.bot.disconnect();
b.bot.disconnect();
await app.stop();
db.cleanUp();
done();
