/**
 * End-to-end WebSocket server integration test + 2-bot / 10-bot benchmark (`npm run qa:server`).
 *
 * Verifies:
 *   1. Protocol parser & anti-cheat (oversized frames, bad JSON, version mismatch, debug commands,
 *      NaN/Infinity inputs, invalid slots, rate limiting, input before join).
 *   2. SparseInterestGrid sparsity + spatial isolation on live server (distant players/entities/events
 *      are never leaked outside `interestRadius`).
 *   3. Full 2-bot cooperative integration scenario over real WebSockets on localhost:
 *      - Server starts on `127.0.0.1` ephemeral port (30 Hz sim, 15 Hz snapshot).
 *      - 2 bots join, see each other in snapshots, receive advancing `lastInputSeq`.
 *      - Natural region monsters spawn (no debug commands); both bots attack the SAME monster until killed.
 *      - Both bots' hits register; server awards EXP to `killerId`; PvP stays disabled.
 *      - One bot leaves; remaining bot receives `playerLeft` and stops seeing it in snapshots.
 *   4. Benchmarks tick duration (p50 / p99 / max ms) and outbound bytes/sec per player for 2 bots and 10 bots.
 */
import assert from 'node:assert/strict';
import { generateCityLayout } from '@shared/cityGenerator';
import { buildCollisionData, ColliderGrid } from '@shared/collision';
import { buildWorldColliders } from '@shared/worldQueries';
import { DEFAULT_SEED } from '@shared/constants';
import { parseClientMessage, PROTOCOL_VERSION, type InputTickEntry, type MonsterSnapshot, type SnapshotMessage } from '@shared/protocol';
import { PlayerSim, stripEdgeInputs, type InputFrame } from '@shared/playerSim';
import { CAVE_DENS, caveAt } from '@shared/structurePlans';
import { toWorld } from '@shared/structures';
import { WorldSim } from '@shared/worldSim';
import { getHubMask, getRegionAt } from '@shared/worldTerrain';
import { isInTown } from '@shared/worldTowns';
import { getWalkableWaterDepth } from '@shared/worldWater';
import { BotClient, buildBotHunterInput } from '../src/botClient.ts';
import { GameServer, type ServerMetrics } from '../src/gameServer.ts';
import { SparseInterestGrid } from '../src/interestGrid.ts';
import { loadServerLandmarks, loadServerTerrain } from '../src/worldLoader.ts';

loadServerTerrain();
const landmarkColliders = loadServerLandmarks();
const layout = generateCityLayout(DEFAULT_SEED);
const collision = buildCollisionData(layout, DEFAULT_SEED);
const grid = new ColliderGrid([...collision.colliders, ...landmarkColliders, ...buildWorldColliders(DEFAULT_SEED)]);

function findOutdoorPoint(startX: number, startZ: number): { x: number; z: number } {
  for (let r = 0; r <= 600; r += 30) {
    for (let a = 0; a < 12; a++) {
      const ang = (a / 12) * Math.PI * 2;
      const x = startX + Math.sin(ang) * r;
      const z = startZ + Math.cos(ang) * r;
      if (getHubMask(x, z) > 0.05 || isInTown(x, z, 2.5)) continue;
      if (!getRegionAt(x, z, DEFAULT_SEED)) continue;
      if (getWalkableWaterDepth(x, z, DEFAULT_SEED) > 0.05) continue;
      return { x, z };
    }
  }
  throw new Error(`Could not find outdoor spawn point near (${startX}, ${startZ})`);
}

const OUTDOOR_SPAWN = findOutdoorPoint(650, 650);

let passed = 0;
async function test(name: string, fn: () => Promise<void> | void): Promise<void> {
  await fn();
  passed++;
  console.log(`  ok  ${name}`);
}

async function runBenchmark(botCount: number, durationSec = 3.0): Promise<{ metrics: ServerMetrics; avgBotRxBytesPerSec: number }> {
  const server = new GameServer(grid, {
    host: '127.0.0.1',
    port: 0,
    tickHz: 30,
    snapshotHz: 15,
    maxPlayers: Math.max(16, botCount + 2),
    defaultSpawn: { x: OUTDOOR_SPAWN.x, z: OUTDOOR_SPAWN.z, yaw: Math.PI },
    defaultPlayerLevel: 10,
  });
  const addr = await server.start();
  const url = `ws://${addr.host}:${addr.port}`;
  const bots: BotClient[] = [];
  try {
    for (let i = 0; i < botCount; i++) {
      const bot = new BotClient({ url, name: `bench_${i + 1}` });
      await bot.connect();
      await bot.join();
      bots.push(bot);
    }

    const ticks = Math.round(durationSec * 30);
    for (let t = 0; t < ticks; t++) {
      for (let i = 0; i < bots.length; i++) {
        const bot = bots[i];
        const self = bot.selfSnapshot;
        const alive = (bot.latestSnapshot?.monsters ?? []).filter((m) => m.alive);
        let nearest: MonsterSnapshot | null = null;
        if (self && alive.length > 0) {
          let bestD = Infinity;
          for (const m of alive) {
            const d = Math.hypot(m.x - self.x, m.z - self.z);
            if (d < bestD) {
              bestD = d;
              nearest = m;
            }
          }
        }
        bot.sendInput(buildBotHunterInput(self, nearest, t, (i / botCount) * Math.PI * 2));
      }
      await new Promise((r) => setTimeout(r, 33));
    }

    const metrics = server.getMetrics();
    const avgBotRxBytesPerSec = bots.reduce((sum, b) => sum + b.bytesPerSec, 0) / bots.length;
    return { metrics, avgBotRxBytesPerSec };
  } finally {
    for (const b of bots) b.disconnect();
    await server.stop();
  }
}

async function main(): Promise<void> {
  console.log('Server Protocol, Interest Management, Integration & Benchmark QA');

  // 1. Pure protocol validation & SparseInterestGrid unit checks
  await test('Protocol strictly validates version, size, input bounds, and rejects debug commands', () => {
    assert.equal(parseClientMessage('not-json').ok, false);
    assert.equal(parseClientMessage(JSON.stringify({ v: 999, type: 'join' })).ok, false);
    assert.equal(parseClientMessage(JSON.stringify({ v: PROTOCOL_VERSION, type: 'teleport', x: 100, z: 100 })).ok, false);
    assert.equal(parseClientMessage(JSON.stringify({ v: PROTOCOL_VERSION, type: 'spawnQaMonster', defId: 'slime' })).ok, false);
    assert.equal(parseClientMessage('x'.repeat(3000), 2048).ok, false);

    // Rejects NaN / Infinity / invalid slot / negative seq
    assert.equal(
      parseClientMessage(
        JSON.stringify({
          v: PROTOCOL_VERSION,
          type: 'input',
          seq: -1,
          input: { moveX: 0, moveZ: 0, sprint: false, jump: false, camYaw: 0, camPitch: 0 },
        }),
      ).ok,
      false,
    );
    assert.equal(
      parseClientMessage(
        JSON.stringify({
          v: PROTOCOL_VERSION,
          type: 'input',
          seq: 1,
          input: { moveX: 0, moveZ: 0, sprint: false, jump: false, camYaw: 0, camPitch: 0, spellPresses: [99] },
        }),
      ).ok,
      false,
    );

    // Clamps moveX/moveZ cleanly on valid input
    const ok = parseClientMessage(
      JSON.stringify({
        v: PROTOCOL_VERSION,
        type: 'input',
        seq: 5,
        input: { moveX: 50, moveZ: -99, sprint: true, jump: false, camYaw: 1, camPitch: 10 },
      }),
    );
    assert.equal(ok.ok, true);
    if (ok.ok && ok.message.type === 'input') {
      assert.equal(ok.message.input.moveX, 1);
      assert.equal(ok.message.input.moveZ, -1);
      assert.equal(ok.message.input.camPitch, 1.5);
    }
  });

  await test('SparseInterestGrid stays sparse and filters strictly by radius', () => {
    const sg = new SparseInterestGrid<{ id: string; x: number; z: number }>(100);
    sg.insert({ id: 'a', x: 10, z: 10 });
    sg.insert({ id: 'b', x: 80, z: 40 });
    sg.insert({ id: 'far', x: 5000, z: -4000 });
    assert.equal(sg.occupiedCellCount, 2, 'only 2 cells should be allocated across 9 km');
    const nearA = sg.queryRadius(10, 10, 150).map((e) => e.id).sort();
    assert.deepEqual(nearA, ['a', 'b']);
    const nearFar = sg.queryRadius(5000, -4000, 150).map((e) => e.id);
    assert.deepEqual(nearFar, ['far']);
  });

  // 1a. Pure synchronous tick-by-tick reconciliation (no timers, no packet loss -> exact 0 m error)
  await test('Synchronous tick-by-tick reconciliation (no timers) has exact 0.000 m error at 0/2/5-tick pipeline delay', () => {
    const dt = 1 / 30;
    for (const delayTicks of [0, 2, 5]) {
      const world = new WorldSim({ seed: DEFAULT_SEED, colliders: grid, fixedDt: dt });
      const serverP = world.addPlayer({ id: 'p_1' });
      serverP.spawnAt(OUTDOOR_SPAWN.x, OUTDOOR_SPAWN.z, Math.PI);

      const clientP = new PlayerSim({ seed: DEFAULT_SEED, id: 'p_1' });
      clientP.restoreState(serverP.exportState());

      const pending: Array<{ seq: number; input: InputFrame }> = [];
      const pipe: Array<{ deliverAt: number; lastInputSeq: number; selfState: ReturnType<PlayerSim['exportState']> }> = [];
      let maxErr = 0;

      for (let t = 0; t < 120; t++) {
        const seq = t + 1;
        const input: InputFrame = {
          moveX: t % 40 < 20 ? 0.35 : -0.35,
          moveZ: -1,
          sprint: t >= 15 && t < 60,
          jump: t === 25,
          camYaw: Math.PI + Math.sin(t * 0.06) * 0.4,
          camPitch: 0.25,
          dodgePressed: t === 50,
          attackPressed: t === 70 || t === 80,
          attackReleased: t === 70 || t === 80,
          spellPresses: t === 90 ? [0] : t === 95 ? [4] : undefined,
          spellReleases: t === 115 ? [4] : undefined,
        };
        pending.push({ seq, input });
        clientP.step(input, dt, { colliders: grid, targets: [] });

        world.step({ p_1: input }, dt, { simulateMonsters: false });
        if (world.tick % 2 === 0) {
          pipe.push({ deliverAt: t + delayTicks, lastInputSeq: seq, selfState: serverP.exportState() });
        }
        while (pipe.length > 0 && pipe[0].deliverAt <= t) {
          const snap = pipe.shift()!;
          const px = clientP.x;
          const py = clientP.y;
          const pz = clientP.z;
          clientP.restoreState(snap.selfState);
          while (pending.length > 0 && pending[0].seq <= snap.lastInputSeq) pending.shift();
          for (const e of pending) clientP.step(e.input, dt, { colliders: grid, targets: [] });
          const err = Math.hypot(px - clientP.x, py - clientP.y, pz - clientP.z);
          if (err > maxErr) maxErr = err;
        }
      }
      assert.equal(maxErr, 0, `synchronous reconciliation (delayTicks=${delayTicks}) must have exact 0 error`);
    }
  });

  // 1b. Snapshot restore & reconciliation parity (including delayed input & burst queue compaction)
  await test('Snapshot selfState restore + inputTickLog replay matches server bit-exact (delayed + burst inputs)', async () => {
    assert.equal(PROTOCOL_VERSION, 5);
    const server = new GameServer(grid, {
      host: '127.0.0.1',
      port: 0,
      tickHz: 30,
      snapshotHz: 15,
      maxInputQueue: 3,
      maxInputsPerSecond: 120,
      maxInputBurst: 30,
      simulateMonsters: false,
      defaultSpawn: { x: OUTDOOR_SPAWN.x, z: OUTDOOR_SPAWN.z, yaw: Math.PI },
    });
    // Start WS listener only, then drive deterministic ticks via tickOnce() after stopping the auto timer?
    // Even better: test over REAL live WebSocket with real 30 Hz server ticks!
    const addr = await server.start();
    const url = `ws://${addr.host}:${addr.port}`;
    const bot = new BotClient({ url, name: 'ReconBot' });
    const other = new BotClient({ url, name: 'OtherBot' });
    try {
      await bot.connect();
      await other.connect();
      const botId = await bot.join();
      await other.join();

      // Wait for initial snapshot containing selfState
      await bot.waitUntil(() => bot.latestSnapshot?.selfState !== undefined && bot.latestSnapshot.players.length === 2, 3000, 'initial selfState snapshot');
      const snap0 = bot.latestSnapshot!;
      assert.ok(snap0.selfState, 'recipient snapshot must carry selfState');
      // Compact players[] entries must NOT embed heavy selfState fields
      const otherEntry = snap0.players.find((p) => p.id !== botId)!;
      assert.equal('caster' in otherEntry, false, 'other players must remain compact PlayerSnapshot');

      // Record all inputs sent by seq and every snapshot received after snap0
      const sentBySeq = new Map<number, InputFrame>();
      const snapshots: SnapshotMessage[] = [snap0];
      bot.onSnapshot = (snap) => {
        if (snap.tick > snapshots[snapshots.length - 1].tick) snapshots.push(snap);
      };

      const sendTracked = (input: InputFrame): number => {
        const seq = bot.sendInput(input);
        sentBySeq.set(seq, input);
        return seq;
      };

      // Phase A: normal movement + jump + dodge
      const script: InputFrame[] = [
        { moveX: 0.4, moveZ: -1, sprint: true, jump: false, camYaw: Math.PI, camPitch: 0.25 },
        { moveX: 0.4, moveZ: -1, sprint: true, jump: true, camYaw: Math.PI, camPitch: 0.25 },
        { moveX: 0.2, moveZ: -1, sprint: false, jump: false, camYaw: Math.PI, camPitch: 0.25 },
        { moveX: 0, moveZ: -1, sprint: false, jump: false, camYaw: Math.PI, camPitch: 0.25, dodgePressed: true },
        { moveX: 0, moveZ: -1, sprint: false, jump: false, camYaw: Math.PI, camPitch: 0.25 },
      ];
      for (const f of script) {
        sendTracked(f);
        await new Promise((r) => setTimeout(r, 34));
      }
      // Deliberate delay to trigger multi-tick hold repetition on server AND let dodge (320 ms) finish
      // cleanly on both Linux (exact 34 ms timers) and Windows before Phase B combat/spell inputs.
      await new Promise((r) => setTimeout(r, 140));
      await bot.waitUntil(
        () => (server.world.getPlayer(botId)?.dodgeTime ?? 0) === 0,
        2000,
        'dodge finishes before Phase B',
      );

      // Phase B: melee combo + instant spell + start chanting Lưu Tinh Hỏa (slot 4)
      const combatFrames: InputFrame[] = [
        { moveX: 0, moveZ: 0, sprint: false, jump: false, camYaw: Math.PI, camPitch: 0.25, attackPressed: true, attackReleased: true },
        { moveX: 0, moveZ: 0, sprint: false, jump: false, camYaw: Math.PI, camPitch: 0.25 },
        { moveX: 0, moveZ: 0, sprint: false, jump: false, camYaw: Math.PI, camPitch: 0.25, spellPresses: [0] },
        { moveX: 0, moveZ: 0, sprint: false, jump: false, camYaw: Math.PI, camPitch: 0.25, spellPresses: [4] },
        { moveX: 0, moveZ: 0, sprint: false, jump: false, camYaw: Math.PI, camPitch: 0.25 },
      ];
      for (const f of combatFrames) {
        sendTracked(f);
        await new Promise((r) => setTimeout(r, 34));
      }

      const lastSeq = bot.seq;
      await bot.waitUntil(() => (bot.latestSnapshot?.lastInputSeq ?? -1) >= lastSeq, 4000, 'all tracked inputs acked');
      bot.onSnapshot = null;

      // Reconstruct the exact sequence of [seq, ticks] between snap0 and the latest snapshot
      // Verify at least one seq ran for >1 tick due to the 140 ms gap
      const allLogEntries: InputTickEntry[] = [];
      for (let i = 1; i < snapshots.length; i++) {
        const log = snapshots[i].inputTickLog;
        if (log) allLogEntries.push(...log);
      }
      assert.ok(allLogEntries.some(([, ticks]) => ticks >= 2), 'delayed input must produce >1 tick count in inputTickLog');

      // Reconcile from snap0.selfState using ONLY the snapshot log & local sent inputs — must match final snapshot!
      const finalSnap = snapshots[snapshots.length - 1];
      assert.ok(finalSnap.selfState, 'final snapshot must carry selfState');

      const reconSim = new PlayerSim({ seed: DEFAULT_SEED, id: botId });
      reconSim.restoreState(snap0.selfState);

      const dt = 1 / 30;
      const seenSeq = new Set<number>();
      for (const [seq, ticks] of allLogEntries) {
        if (seq < 0) {
          for (let k = 0; k < ticks; k++) {
            reconSim.step(
              { moveX: 0, moveZ: 0, sprint: false, jump: false, camYaw: reconSim.camYaw, camPitch: reconSim.camPitch },
              dt,
              { colliders: grid, targets: [] },
            );
          }
          continue;
        }
        const original = sentBySeq.get(seq);
        assert.ok(original, `missing local sent input for seq ${seq}`);
        for (let k = 0; k < ticks; k++) {
          const isFirstUseOfSeq = k === 0 && !seenSeq.has(seq);
          seenSeq.add(seq);
          reconSim.step(isFirstUseOfSeq ? original : stripEdgeInputs(original), dt, {
            colliders: grid,
            targets: [],
          });
        }
      }

      const expectedSim = new PlayerSim({ seed: DEFAULT_SEED, id: botId });
      expectedSim.restoreState(finalSnap.selfState);

      assert.equal(
        reconSim.stateHash(),
        expectedSim.stateHash(),
        `Reconciled PlayerSim stateHash must match server snapshot bit-exact (got pos=(${reconSim.x.toFixed(4)},${reconSim.y.toFixed(4)},${reconSim.z.toFixed(4)}) vs server=(${expectedSim.x.toFixed(4)},${expectedSim.y.toFixed(4)},${expectedSim.z.toFixed(4)}))`,
      );
      assert.ok(reconSim.caster.cooldownLeft(0) > 0, 'restored/replayed spell cooldown must be active');
      assert.equal(reconSim.caster.isChanting, true, 'restored/replayed Lưu Tinh Hỏa chant must be active');

      // Phase C: burst > maxInputQueue (3) with a one-shot dodge on the oldest frame -> dodge must NOT be lost!
      const dodgeBefore = server.world.getPlayer(botId)!.dodgeTime;
      assert.equal(dodgeBefore, 0, 'player should not already be dodging');
      // Cancel chant first with a quick release, wait 1 tick, then send 5 bundled frames with dodge on frame #1
      bot.sendInput({ moveX: 0, moveZ: 0, sprint: false, jump: false, camYaw: Math.PI, camPitch: 0.25, spellReleases: [4] });
      await new Promise((r) => setTimeout(r, 70));
      const tickBeforeBurst = server.world.tick;
      for (let i = 0; i < 6; i++) {
        bot.sendInput({
          moveX: 0,
          moveZ: -1,
          sprint: false,
          jump: false,
          camYaw: Math.PI,
          camPitch: 0.25,
          dodgePressed: i === 0, // oldest frame in burst!
        });
      }
      await bot.waitUntil(() => (server.world.getPlayer(botId)?.dodgeTime ?? 0) > 0, 2000, 'one-shot dodge preserved on burst compaction');
      const ticksElapsed = server.world.tick - tickBeforeBurst;
      assert.ok(ticksElapsed >= 1 && ticksElapsed < 60, 'server must keep ticking at 30 Hz without speed-up');
    } finally {
      bot.disconnect();
      other.disconnect();
      await server.stop();
    }
  });

  // 2. Live server anti-cheat & interest isolation
  await test('Live server rejects bad payloads/rate floods cleanly and isolates distant players via interest grid', async () => {
    const server = new GameServer(grid, {
      host: '127.0.0.1',
      port: 0,
      tickHz: 30,
      snapshotHz: 15,
      maxInputsPerSecond: 10,
      maxInputBurst: 3,
      interestCellSize: 100,
      interestRadius: 150,
      simulateMonsters: false,
      defaultSpawn: { x: OUTDOOR_SPAWN.x, z: OUTDOOR_SPAWN.z, yaw: Math.PI },
    });
    const addr = await server.start();
    const url = `ws://${addr.host}:${addr.port}`;
    const b1 = new BotClient({ url, name: 'NearBot' });
    const b2 = new BotClient({ url, name: 'FarBot' });
    try {
      await b1.connect();
      // Input before join -> not_joined error
      b1.sendInput({ moveX: 0, moveZ: 0, sprint: false, jump: false, camYaw: 0, camPitch: 0 });
      // Unknown debug command -> invalid_message error
      b1.sendRaw(JSON.stringify({ v: PROTOCOL_VERSION, type: 'teleport', x: 999, z: 999 }));
      // Oversized payload -> payload_too_large error
      b1.sendRaw('a'.repeat(3000));
      await b1.waitUntil(
        () => b1.events.filter((e) => e.kind === 'error').length >= 3,
        3000,
        '3 protocol error responses',
      );
      const errCodes = b1.events.filter((e) => e.kind === 'error').map((e) => (e.kind === 'error' ? e.code : ''));
      assert.ok(errCodes.includes('not_joined'));
      assert.ok(errCodes.includes('invalid_message'));
      assert.ok(errCodes.includes('payload_too_large'));

      // Join b1 and trigger rate limit with burst > maxInputBurst
      await b1.join();
      for (let i = 0; i < 8; i++) {
        b1.sendInput({ moveX: 0, moveZ: 0, sprint: false, jump: false, camYaw: 0, camPitch: 0 });
      }
      await b1.waitUntil(
        () => b1.events.some((e) => e.kind === 'error' && e.code === 'rate_limited'),
        3000,
        'rate_limited error',
      );

      // Join b2, then move b2 600 m away server-side (simulating two players in different zones)
      await b2.connect();
      const b2Id = await b2.join();
      const p2 = server.world.getPlayer(b2Id)!;
      p2.spawnAt(OUTDOOR_SPAWN.x + 600, OUTDOOR_SPAWN.z, 0);

      // Wait for fresh snapshots after moving b2 away
      const snapBefore1 = b1.snapshotCount;
      const snapBefore2 = b2.snapshotCount;
      await b1.waitUntil(() => b1.snapshotCount >= snapBefore1 + 2, 3000, 'b1 fresh snapshot');
      await b2.waitUntil(() => b2.snapshotCount >= snapBefore2 + 2, 3000, 'b2 fresh snapshot');

      assert.deepEqual(b1.latestSnapshot!.players.map((p) => p.id), [b1.playerId]);
      assert.deepEqual(b2.latestSnapshot!.players.map((p) => p.id), [b2.playerId]);

      // Bring b2 back within near radius: it is sent whole once, then nothing while it stands still.
      const frames: import('@shared/snapshotCodec').FrameSummary[] = [];
      b1.onFrame = (f) => frames.push(f);
      p2.spawnAt(OUTDOOR_SPAWN.x + 15, OUTDOOR_SPAWN.z, 0);
      await b1.waitUntil(() => b1.latestSnapshot!.players.length === 2, 3000, 'b1 sees b2 re-enter');
      assert.equal(frames.filter((f) => f.entered.includes(b2Id)).length, 1, 'an entity is sent whole exactly once');
      const enteredAt = frames.length;
      await b1.waitUntil(() => frames.length >= enteredAt + 4, 3000, '4 idle follow-up snapshots');
      const followUps = frames.slice(enteredAt);
      assert.ok(followUps.every((f) => !f.entered.includes(b2Id) && !f.selfWhole), 'follow-up frames carry differences only');
      assert.ok(followUps.every((f) => f.bytes < 200), `idle frames stay small: ${followUps.map((f) => f.bytes).join(', ')} bytes`);
      b1.onFrame = null;
    } finally {
      b1.disconnect();
      b2.disconnect();
      await server.stop();
    }
  });

  // 3. Full 2-bot cooperative integration scenario
  await test('2 bots join localhost server, see each other, kill a shared monster together (server EXP), and 1 leaves cleanly', async () => {
    const server = new GameServer(grid, {
      host: '127.0.0.1',
      port: 0,
      tickHz: 30,
      snapshotHz: 15,
      defaultSpawn: { x: OUTDOOR_SPAWN.x, z: OUTDOOR_SPAWN.z, yaw: Math.PI },
      // Level 30 lets 2 bots defeat Region 1's Tier-3 Cockatrice (1800 HP) in ~5s without 1-shotting it
      defaultPlayerLevel: 30,
    });
    const addr = await server.start();
    assert.equal(addr.host, '127.0.0.1', 'server must bind to localhost by default');
    const url = `ws://${addr.host}:${addr.port}`;

    const bot1 = new BotClient({ url, name: 'BotAlpha' });
    const bot2 = new BotClient({ url, name: 'BotBeta' });
    try {
      await bot1.connect();
      await bot2.connect();
      const id1 = await bot1.join();
      const id2 = await bot2.join();
      assert.notEqual(id1, id2);

      // Both bots see each other in snapshots
      await bot1.waitUntil(
        () => (bot1.latestSnapshot?.players.length ?? 0) === 2,
        4000,
        'bot1 sees both players',
      );
      await bot2.waitUntil(
        () => (bot2.latestSnapshot?.players.length ?? 0) === 2,
        4000,
        'bot2 sees both players',
      );

      // Wait for natural outdoor monsters to spawn around the 2 bots
      await bot1.waitUntil(
        () => (bot1.latestSnapshot?.monsters.filter((m) => m.alive).length ?? 0) > 0,
        6000,
        'natural monster spawn',
      );

      // Pick the nearest living monster as the shared target for both bots
      const self1 = bot1.selfSnapshot!;
      const candidates = bot1.latestSnapshot!.monsters.filter((m) => m.alive);
      candidates.sort(
        (a, b) => Math.hypot(a.x - self1.x, a.z - self1.z) - Math.hypot(b.x - self1.x, b.z - self1.z),
      );
      const sharedTargetId = candidates[0].id;

      // Drive both bots to converge on and attack `sharedTargetId` until it dies.
      // Coordinate fire briefly so the first bot to hit waits for its partner to also land a hit
      // before finishing a low-HP target (eliminates OS timer race flakiness).
      let killed = false;
      let t = 0;
      const maxTicks = 750; // up to 25 seconds headroom
      while (!killed && t < maxTicks) {
        const m1 = bot1.latestSnapshot?.monsters.find((m) => m.id === sharedTargetId) ?? null;
        const m2 = bot2.latestSnapshot?.monsters.find((m) => m.id === sharedTargetId) ?? null;
        const b1Hit = bot1.events.some(
          (e) => e.kind === 'damage' && e.attackerId === id1 && e.targetId === sharedTargetId,
        );
        const b2Hit = bot1.events.some(
          (e) => e.kind === 'damage' && e.attackerId === id2 && e.targetId === sharedTargetId,
        );
        const lowHp = (m1?.hp ?? 999) <= (m1?.maxHp ?? 999) * 0.5;
        const b1CanAttack = !b1Hit || b2Hit || !lowHp;
        const b2CanAttack = !b2Hit || b1Hit || !lowHp;

        bot1.sendInput(buildBotHunterInput(bot1.selfSnapshot, m1, t, 0, b1CanAttack));
        bot2.sendInput(buildBotHunterInput(bot2.selfSnapshot, m2, t, 0.4, b2CanAttack));
        killed = bot1.events.some((e) => e.kind === 'monsterKilled' && e.monsterId === sharedTargetId);
        t++;
        await new Promise((r) => setTimeout(r, 33));
      }

      assert.equal(killed, true, `expected 2 bots to kill shared monster ${sharedTargetId}`);
      assert.ok((bot1.latestSnapshot?.lastInputSeq ?? -1) > 0, 'bot1 lastInputSeq must advance');
      assert.ok((bot2.latestSnapshot?.lastInputSeq ?? -1) > 0, 'bot2 lastInputSeq must advance');

      // Verify BOTH bots damaged the shared target and PvP remained disabled
      const dmgEvents = bot1.events.filter((e) => e.kind === 'damage');
      const bot1HitShared = dmgEvents.some(
        (e) => e.kind === 'damage' && e.attackerId === id1 && e.targetId === sharedTargetId,
      );
      const bot2HitShared = dmgEvents.some(
        (e) => e.kind === 'damage' && e.attackerId === id2 && e.targetId === sharedTargetId,
      );
      assert.ok(bot1HitShared && bot2HitShared, `expected both bots to hit ${sharedTargetId} (b1=${bot1HitShared}, b2=${bot2HitShared})`);

      const pvpDmg = dmgEvents.some(
        (e) => e.kind === 'damage' && (e.attackerId === id1 || e.attackerId === id2) && (e.targetId === id1 || e.targetId === id2),
      );
      assert.equal(pvpDmg, false, 'PvP must remain disabled');

      // Verify server awarded EXP to killerId
      const killEv = bot1.events.find(
        (e): e is Extract<typeof e, { kind: 'monsterKilled' }> =>
          e.kind === 'monsterKilled' && e.monsterId === sharedTargetId,
      )!;
      assert.ok(killEv.killerId === id1 || killEv.killerId === id2, `unexpected killerId=${killEv.killerId}`);
      const killerBot = killEv.killerId === id1 ? bot1 : bot2;
      await killerBot.waitUntil(
        () => killerBot.events.some((e) => e.kind === 'expGained' && e.playerId === killEv.killerId && e.amount > 0),
        2000,
        'killer expGained event',
      );
      const expEv = killerBot.events.find(
        (e): e is Extract<typeof e, { kind: 'expGained' }> =>
          e.kind === 'expGained' && e.playerId === killEv.killerId,
      )!;
      assert.ok(expEv.amount > 0 && (expEv.exp > 0 || expEv.gainedLevels > 0), 'server must apply EXP to killer');

      // Bot 2 leaves -> Bot 1 receives `playerLeft` and stops seeing Bot 2 in snapshots
      await bot2.leave();
      await bot1.waitUntil(
        () => bot1.events.some((e) => e.kind === 'playerLeft' && e.playerId === id2),
        3000,
        'bot1 receives playerLeft',
      );
      const snapAfterLeave = bot1.snapshotCount;
      await bot1.waitUntil(() => bot1.snapshotCount >= snapAfterLeave + 2, 3000, 'bot1 post-leave snapshot');
      assert.deepEqual(
        bot1.latestSnapshot!.players.map((p) => p.id),
        [id1],
        'leaving bot must disappear from remaining player snapshots',
      );
    } finally {
      bot1.disconnect();
      bot2.disconnect();
      await server.stop();
    }
  });

  await test('2 bots enter the Wild Maze together: same monsters, nothing from the surface, one kill for both', async () => {
    const den = CAVE_DENS.find((d) => d.monster === 'giant_rat')!;
    const pose = { x: den.site.site.x, y: 0, z: den.site.site.z, ry: den.site.ry };
    // side by side in the passage before the crossroads, looking into the maze
    const at = toWorld(pose, 0, -26.5);
    const server = new GameServer(grid, {
      host: '127.0.0.1', port: 0, tickHz: 30, snapshotHz: 15, defaultPlayerLevel: 30, defaultSpawn: { x: at.x, z: at.z, yaw: Math.PI + den.site.ry },
    });
    const addr = await server.start();
    const bots = ['MazeA', 'MazeB'].map((name) => new BotClient({ url: `ws://${addr.host}:${addr.port}`, name }));
    try {
      const seen = bots.map(() => new Map<number, string>());
      const ids: string[] = [];
      for (const [i, bot] of bots.entries()) {
        await bot.connect();
        ids.push(await bot.join());
        bot.onSnapshot = (snap) => {
          const near = snap.monsters.filter((m) => m.alive && Math.hypot(m.x - at.x, m.z - at.z) < 40);
          seen[i].set(snap.tick, near.map((m) => `${m.id}:${m.defId}:${m.level}:${m.hp}:${m.aiState}`).sort().join());
        };
      }
      const rats = (bot: BotClient): MonsterSnapshot[] => (bot.latestSnapshot?.monsters ?? []).filter((m) => m.alive && m.defId === 'giant_rat' && caveAt(m.x, m.z));
      for (const bot of bots) await bot.waitUntil(() => rats(bot).length > 0, 6000, `${bot.name} sees rats in the maze`);

      const target = rats(bots[0]).sort((a, b) => Math.hypot(a.x - at.x, a.z - at.z) - Math.hypot(b.x - at.x, b.z - at.z))[0].id;
      const dead = (bot: BotClient): boolean => bot.events.some((e) => e.kind === 'monsterKilled' && e.monsterId === target);
      for (let t = 0; t < 750 && !dead(bots[0]); t++) {
        for (const [i, bot] of bots.entries()) {
          bot.sendInput(buildBotHunterInput(bot.selfSnapshot, bot.latestSnapshot?.monsters.find((m) => m.id === target) ?? null, t, i * 0.4, true));
        }
        await new Promise((r) => setTimeout(r, 33));
      }
      for (const bot of bots) await bot.waitUntil(() => dead(bot), 2000, `${bot.name} sees the kill`);

      const shared = [...seen[0]].filter(([tick]) => seen[1].has(tick));
      assert.ok(shared.length > 10, `only ${shared.length} snapshots to compare`);
      for (const [tick, list] of shared) assert.equal(list, seen[1].get(tick), `the bots see different monsters at tick ${tick}`);
      for (const m of bots[0].latestSnapshot!.monsters) {
        const spot = caveAt(m.x, m.z);
        assert.ok(!spot?.room.safe, `${m.defId} in the trading post`);
        if (spot) assert.ok(CAVE_DENS.some((d) => d.monster === m.defId), `${m.defId} does not belong in the maze`);
      }
    } finally {
      for (const bot of bots) bot.disconnect();
      await server.stop();
    }
  });

  // 4. Performance & bandwidth benchmarks (2 bots & 10 bots)
  await test('Benchmark 2 bots & 10 bots stays well within 30 Hz tick budget (p99 < 33.3 ms)', async () => {
    const b2 = await runBenchmark(2, 3.0);
    const b10 = await runBenchmark(10, 3.0);
    assert.ok(b2.metrics.tickP99Ms < 33.3, `2-bot p99 too high: ${b2.metrics.tickP99Ms.toFixed(2)} ms`);
    assert.ok(b10.metrics.tickP99Ms < 33.3, `10-bot p99 too high: ${b10.metrics.tickP99Ms.toFixed(2)} ms`);
    console.log(
      `      [2 bots]  ticks=${b2.metrics.tickCount} | p50=${b2.metrics.tickP50Ms.toFixed(3)} ms | p99=${b2.metrics.tickP99Ms.toFixed(3)} ms | max=${b2.metrics.tickMaxMs.toFixed(3)} ms | tx=${b2.metrics.avgBytesPerPlayerPerSec.toFixed(0)} B/s/player (rx=${b2.avgBotRxBytesPerSec.toFixed(0)} B/s) | monsters=${b2.metrics.activeMonsters}`,
    );
    console.log(
      `      [10 bots] ticks=${b10.metrics.tickCount} | p50=${b10.metrics.tickP50Ms.toFixed(3)} ms | p99=${b10.metrics.tickP99Ms.toFixed(3)} ms | max=${b10.metrics.tickMaxMs.toFixed(3)} ms | tx=${b10.metrics.avgBytesPerPlayerPerSec.toFixed(0)} B/s/player (rx=${b10.avgBotRxBytesPerSec.toFixed(0)} B/s) | monsters=${b10.metrics.activeMonsters}`,
    );
  });

  // 5. Prediction / reconciliation drift benchmark under 0 ms, 80 ms, and 150 ms dev latency + jitter
  await test('Prediction error measured under 0 ms, 80 ms, and 150 ms simulated RTT + jitter (30 Hz drift-compensated)', async () => {
    const scenarios = [
      { label: '0ms (0ms jitter)', rttMs: 0, jitterMs: 0 },
      { label: '80ms (±12ms jitter)', rttMs: 80, jitterMs: 12 },
      { label: '150ms (±25ms jitter)', rttMs: 150, jitterMs: 25 },
    ];
    const pct = (sorted: readonly number[], p: number) =>
      sorted.length === 0 ? 0 : sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))];

    for (const sc of scenarios) {
      const server = new GameServer(grid, {
        host: '127.0.0.1',
        port: 0,
        tickHz: 30,
        snapshotHz: 15,
        simulateMonsters: false,
        defaultSpawn: { x: OUTDOOR_SPAWN.x, z: OUTDOOR_SPAWN.z, yaw: Math.PI },
      });
      const addr = await server.start();
      const url = `ws://${addr.host}:${addr.port}`;
      const bot = new BotClient({
        url,
        name: 'PredBot',
        emulation: { rttMs: sc.rttMs, jitterMs: sc.jitterMs, seed: 4242 + sc.rttMs },
      });
      try {
        await bot.connect();
        const pid = await bot.join();
        await bot.waitUntil(() => bot.latestSnapshot?.selfState !== undefined, 4000, 'initial selfState');

        const localSim = new PlayerSim({ seed: DEFAULT_SEED, id: pid });
        localSim.restoreState(bot.latestSnapshot!.selfState!);
        const exactCheckSim = new PlayerSim({ seed: DEFAULT_SEED, id: pid });
        exactCheckSim.restoreState(bot.latestSnapshot!.selfState!);
        const sentBySeq = new Map<number, InputFrame>();
        const seenSeq = new Set<number>();

        const pending: Array<{ seq: number; input: InputFrame }> = [];
        const errors: number[] = [];
        let maxSameTickErr = 0;
        let repeatedTicks = 0;
        let lastServerTick = bot.latestSnapshot!.tick;
        let activelySending = true;
        const fixedDt = 1 / 30;

        bot.onSnapshot = (snap) => {
          if (!snap.selfState || snap.tick <= lastServerTick) return;
          lastServerTick = snap.tick;

          // Verify exact same-seq/same-tick parity against server via inputTickLog
          for (const [seq, ticks] of snap.inputTickLog ?? []) {
            if (seq < 0) {
              for (let k = 0; k < ticks; k++) {
                exactCheckSim.step(
                  { moveX: 0, moveZ: 0, sprint: false, jump: false, camYaw: exactCheckSim.camYaw, camPitch: exactCheckSim.camPitch },
                  fixedDt,
                  { colliders: grid, targets: [] },
                );
              }
            } else {
              const orig = sentBySeq.get(seq)!;
              for (let k = 0; k < ticks; k++) {
                const first = k === 0 && !seenSeq.has(seq);
                seenSeq.add(seq);
                if (!first) repeatedTicks++;
                exactCheckSim.step(first ? orig : stripEdgeInputs(orig), fixedDt, { colliders: grid, targets: [] });
              }
            }
          }
          const sameTickErr = Math.hypot(
            exactCheckSim.x - snap.selfState.x,
            exactCheckSim.y - snap.selfState.y,
            exactCheckSim.z - snap.selfState.z,
          );
          if (sameTickErr > maxSameTickErr) maxSameTickErr = sameTickErr;

          const predX = localSim.x;
          const predY = localSim.y;
          const predZ = localSim.z;
          localSim.restoreState(snap.selfState);
          while (pending.length > 0 && pending[0].seq <= snap.lastInputSeq) pending.shift();
          for (const entry of pending) {
            localSim.step(entry.input, fixedDt, { colliders: grid, targets: [] });
          }
          // Sample ONLY while actively sending AND after server has acknowledged >= 1 input
          if (activelySending && snap.lastInputSeq >= 1) {
            errors.push(Math.hypot(predX - localSim.x, predY - localSim.y, predZ - localSim.z));
          }
        };

        // Drift-compensated 30 Hz accumulator loop (matches OnlineSession fixed-dt client cadence)
        const totalTicks = 120; // 4 seconds @ 30 Hz
        const periodMs = 1000 / 30;
        let sent = 0;
        let accumMs = 0;
        let prevMs = performance.now();
        while (sent < totalTicks) {
          const now = performance.now();
          accumMs += Math.min(now - prevMs, periodMs * 4);
          prevMs = now;
          while (accumMs >= periodMs && sent < totalTicks) {
            accumMs -= periodMs;
            const input: InputFrame = {
              moveX: sent % 40 < 20 ? 0.35 : -0.35,
              moveZ: -1,
              sprint: sent >= 15 && sent < 60,
              jump: sent === 25,
              camYaw: Math.PI + Math.sin(sent * 0.06) * 0.4,
              camPitch: 0.25,
              dodgePressed: sent === 50,
            };
            const seq = bot.sendInput(input);
            sentBySeq.set(seq, input);
            pending.push({ seq, input });
            localSim.step(input, fixedDt, { colliders: grid, targets: [] });
            sent++;
          }
          if (sent < totalTicks) await new Promise((r) => setTimeout(r, 8));
        }
        activelySending = false;
        await new Promise((r) => setTimeout(r, sc.rttMs + 100));
        bot.onSnapshot = null;

        assert.equal(maxSameTickErr, 0, `${sc.label}: same-seq/same-tick error must be exact 0`);
        assert.ok(errors.length >= 20, `${sc.label}: expected >= 20 active reconciliation samples (got ${errors.length})`);
        const sorted = [...errors].sort((a, b) => a - b);
        const mean = sorted.reduce((a, b) => a + b, 0) / sorted.length;
        const p50 = pct(sorted, 50);
        const p95 = pct(sorted, 95);
        const max = sorted[sorted.length - 1];
        assert.ok(p95 < 1.0, `${sc.label}: p95 prediction error too high (${p95.toFixed(3)} m)`);
        console.log(
          `      [Pred ${sc.label.padEnd(20)}] samples=${errors.length} | repeat=${repeatedTicks} | sameTick=${maxSameTickErr.toFixed(4)}m | mean=${mean.toFixed(4)}m | p50=${p50.toFixed(4)}m | p95=${p95.toFixed(4)}m | max=${max.toFixed(4)}m`,
        );
      } finally {
        bot.disconnect();
        await server.stop();
      }
    }
  });

  console.log(`\n${passed} server integration & benchmark tests passed.`);
}

void main();
