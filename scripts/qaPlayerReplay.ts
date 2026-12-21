/**
 * Deterministic replay QA for `PlayerSim` + `MonsterSim` (`npm run qa:replay`).
 *
 * Verifies:
 *   - Running two independent `PlayerSim` + `MonsterSim` pairs with the same seed and `InputFrame[]`
 *     produces identical combined state hashes and identical event streams at every single tick.
 *   - Covers walking, sprinting, jumping, dodging, 3-hit melee combo (including crit, blocked, and
 *     killing a live `MonsterSim` monster with `killerId` + loot + EXP), instant/hold/cast spells,
 *     live monster AI / combat / DoT / death, and player death + respawn.
 *   - Changing input diverges the combined hash both mid-run and at the final tick.
 */
import assert from 'node:assert/strict';
import { generateCityLayout } from '@shared/cityGenerator';
import { buildCollisionData, ColliderGrid } from '@shared/collision';
import { DEFAULT_SEED } from '@shared/constants';
import { GAME_DATA } from '@shared/gameData';
import { MonsterSim, type MonsterSimEvent } from '@shared/monsterSim';
import { PlayerSim, type InputFrame, type PlayerSimEnv, type SimCombatTarget, type SimEvent } from '@shared/playerSim';
import { getHubMask, getRegionAt } from '@shared/worldTerrain';
import { isInTown } from '@shared/worldTowns';
import { getWalkableWaterDepth } from '@shared/worldWater';
import { loadServerLandmarks, loadServerTerrain } from '../src/server/worldLoader.ts';

const DT = 1 / 30;
const TOTAL_TICKS = 360; // 12 seconds @ 30 Hz

loadServerTerrain();
const landmarkColliders = loadServerLandmarks();
const layout = generateCityLayout(DEFAULT_SEED);
const collision = buildCollisionData(layout, DEFAULT_SEED);
const grid = new ColliderGrid([...collision.colliders, ...landmarkColliders]);

function findOutdoorStart(): { x: number; z: number } {
  for (let r = 0; r <= 600; r += 30) {
    for (let a = 0; a < 12; a++) {
      const ang = (a / 12) * Math.PI * 2;
      const x = 650 + Math.sin(ang) * r;
      const z = 650 + Math.cos(ang) * r;
      if (getHubMask(x, z) > 0.05 || isInTown(x, z, 2.5)) continue;
      if (!getRegionAt(x, z, DEFAULT_SEED)) continue;
      if (getWalkableWaterDepth(x, z, DEFAULT_SEED) > 0.05) continue;
      return { x, z };
    }
  }
  throw new Error('Could not find outdoor spawn point for replay QA');
}

const OUTDOOR = findOutdoorStart();
const SAMPLE_MONSTER_ID =
  GAME_DATA.monsters.find((m) => m.tier === 1 && m.category !== 'Thủy quái')?.id ?? GAME_DATA.monsters[0].id;

function mixHashes(a: number, b: number): number {
  let h = (2166136261 ^ a) >>> 0;
  h = Math.imul(h, 16777619) >>> 0;
  h = (h ^ b) >>> 0;
  return Math.imul(h, 16777619) >>> 0;
}

function buildScriptedInputs(): InputFrame[] {
  const frames: InputFrame[] = [];
  for (let t = 0; t < TOTAL_TICKS; t++) {
    const camYaw = Math.PI + Math.sin(t * 0.02) * 0.25;
    const frame: InputFrame = {
      moveX: t < 40 ? 0.5 : t < 80 ? -0.5 : 0,
      moveZ: t < 80 ? -1 : 0,
      sprint: t >= 10 && t < 40,
      jump: t === 20,
      camYaw,
      camPitch: 0.28,
    };
    // Dodge at tick 45
    if (t === 45) frame.dodgePressed = true;
    // 3-hit basic combo against live monster + armored dummy (ticks 85, 95, 110)
    if (t === 85 || t === 95 || t === 110) {
      frame.attackPressed = true;
      frame.attackReleased = true;
    }
    // Instant spell (slot 0: Hỏa Cầu) at tick 135
    if (t === 135) frame.spellPresses = [0];
    // Cast spell (slot 4: Lưu Tinh Hỏa) — early release cancel (ticks 145..160 = 0.5s < 1.6s)
    if (t === 145) frame.spellPresses = [4];
    if (t === 160) frame.spellReleases = [4];
    // Cast spell (slot 4: Lưu Tinh Hỏa) — full chant (ticks 165..220 = 1.83s >= 1.6s) then release
    if (t === 165) frame.spellPresses = [4];
    if (t === 220) frame.spellReleases = [4];
    // Hold spell (slot 2: Phun Lửa) ticks 230..245
    if (t === 230) frame.spellPresses = [2];
    if (t === 245) frame.spellReleases = [2];
    frames.push(frame);
  }
  return frames;
}

interface ReplayTrace {
  hashes: number[];
  playerEvents: SimEvent[];
  monsterEvents: MonsterSimEvent[];
  finalHash: number;
  sim: PlayerSim;
  monsterSim: MonsterSim;
}

function runReplay(seed: number, frames: readonly InputFrame[]): ReplayTrace {
  const sim = new PlayerSim({ seed, id: 'player_1', combatRngSeed: seed ^ 0x9e3779b9, initialProgress: { level: 5, exp: 0 } });
  // Give small critChance so seeded crit RNG is exercised too
  sim.statSources.tree.critChance = 0.35;
  sim.respawn.x = OUTDOOR.x;
  sim.respawn.z = OUTDOOR.z;
  sim.respawn.yaw = Math.PI;
  sim.spawnAt(OUTDOOR.x, OUTDOOR.z, Math.PI);

  const monsterSim = new MonsterSim(seed, grid);

  // High-DEF dummy alongside live MonsterSim monsters to exercise blocked melee hits deterministically
  const tankTarget: SimCombatTarget = {
    id: 'dummy_tank',
    kind: 'monster',
    x: OUTDOOR.x + 0.6,
    y: sim.y,
    z: OUTDOOR.z + 1.5,
    radius: 0.45,
    height: 1.75,
    alive: true,
    defense: 9999,
    reduction: 0,
    vitals: { hp: 200, maxHp: 200 },
  };

  const hashes: number[] = [];
  const playerEvents: SimEvent[] = [];
  const monsterEvents: MonsterSimEvent[] = [];

  for (let t = 0; t < frames.length; t++) {
    const now = t * DT;

    // Right before the 3-hit combo window, place a live QA monster and the high-DEF dummy in front of the player
    if (t === 84) {
      const mx = sim.x + Math.sin(sim.yaw) * 1.4;
      const mz = sim.z + Math.cos(sim.yaw) * 1.4;
      const spawned = monsterSim.spawnQaMonster(SAMPLE_MONSTER_ID, mx, mz, sim.yaw + Math.PI, 40);
      monsterEvents.push(...spawned.events);
      tankTarget.x = sim.x + Math.sin(sim.yaw + 0.2) * 1.5;
      tankTarget.z = sim.z + Math.cos(sim.yaw + 0.2) * 1.5;
      tankTarget.y = sim.y;
    }

    const env: PlayerSimEnv = {
      colliders: grid,
      targets: [...monsterSim.monsters, tankTarget],
      elementMult: (targetId, element) => {
        const m = monsterSim.getMonster(targetId);
        return m ? monsterSim.elementMult(m, element) : 1;
      },
    };

    const stepEvents = sim.step(frames[t], DT, env);
    playerEvents.push(...stepEvents);

    // Route PlayerSim melee hits into MonsterSim
    for (const ev of stepEvents) {
      if (ev.type === 'attackHit') {
        const h = ev.hit;
        const m = monsterSim.getMonster(h.targetId);
        if (m) {
          const hitRes = monsterSim.applyHit(m, h.damage, h.reaction, h.dirX, h.dirZ, h.knockback, now, h.attackerId, h.blocked);
          monsterEvents.push(...hitRes.events);
        }
      }
    }

    // Step MonsterSim with the live PlayerSim as player target
    const mEvents = monsterSim.step(DT, now, [sim], false, true);
    monsterEvents.push(...mEvents);
    for (const ev of mEvents) {
      if (ev.type === 'monsterHitPlayer' && ev.playerId === sim.id) {
        const res = sim.receiveHit(ev.damage, ev.dirX, ev.dirZ, ev.knockback, ev.reaction, ev.element, ev.blocked);
        playerEvents.push(...res.events);
      } else if (ev.type === 'monsterDotPlayer' && ev.playerId === sim.id) {
        playerEvents.push(...sim.receiveDot(ev.damage, ev.label));
      }
    }

    // Tick 180 (mid-chant of Lưu Tinh Hỏa): incoming BLOCKED hit -> must NOT stagger or interrupt chant!
    if (t === 180) {
      assert.equal(sim.caster.isChanting, true, 'expected player to be chanting at tick 180');
      const blockedRes = sim.receiveHit(0, 0, 1, 6, 'knockdown', 'Hỏa', true);
      assert.equal(blockedRes.landed, true);
      assert.equal(sim.caster.isChanting, true, 'blocked hit must NOT interrupt chanting');
      assert.equal(sim.stagger, 0, 'blocked hit must NOT stagger player');
      assert.equal(sim.kx, 0, 'blocked hit must NOT knock back player');
      playerEvents.push(...blockedRes.events);
    }

    // Tick 235 (during hold stream): incoming unblocked hit -> interrupts hold + staggers
    if (t === 235) {
      const hitRes = sim.receiveHit(40, 0, 1, 4, 'flinch', '');
      assert.equal(hitRes.landed, true);
      assert.ok(sim.stagger > 0, 'unblocked hit must stagger player');
      assert.equal(sim.isStreaming, false, 'unblocked hit must interrupt hold stream');
      playerEvents.push(...hitRes.events);
    }

    // Tick 250: DoT tick
    if (t === 250) {
      playerEvents.push(...sim.receiveDot(15, 'Bỏng'));
    }

    // Tick 255: lethal hit -> death, then respawns after 3s (90 ticks, by tick 350)
    if (t === 255) {
      const lethal = sim.receiveHit(sim.vitals.hp + 50, 0, 1, 5, 'knockdown', '');
      assert.equal(sim.dead, true, 'lethal hit must kill player');
      playerEvents.push(...lethal.events);
    }

    hashes.push(mixHashes(sim.stateHash(), monsterSim.stateHash()));
  }

  return {
    hashes,
    playerEvents,
    monsterEvents,
    finalHash: mixHashes(sim.stateHash(), monsterSim.stateHash()),
    sim,
    monsterSim,
  };
}

console.log('PlayerSim + MonsterSim Replay Determinism QA');

const frames = buildScriptedInputs();
const runA = runReplay(DEFAULT_SEED, frames);
const runB = runReplay(DEFAULT_SEED, frames);

// 1. Exact tick-by-tick combined hash equality across identical runs
assert.equal(runA.hashes.length, TOTAL_TICKS);
for (let i = 0; i < TOTAL_TICKS; i++) {
  assert.equal(runA.hashes[i], runB.hashes[i], `combined state hash diverged at tick ${i}`);
}
assert.equal(runA.finalHash, runB.finalHash, 'final combined hash mismatch');
assert.equal(JSON.stringify(runA.playerEvents), JSON.stringify(runB.playerEvents), 'PlayerSim event stream mismatch');
assert.equal(
  JSON.stringify(runA.monsterEvents.map((e) => (e.type === 'monsterSpawned' ? { type: e.type, id: e.monster.id } : e))),
  JSON.stringify(runB.monsterEvents.map((e) => (e.type === 'monsterSpawned' ? { type: e.type, id: e.monster.id } : e))),
  'MonsterSim event stream mismatch',
);
console.log(
  `  ok  Identical seed + ${TOTAL_TICKS} InputFrames produced exact combined hash 0x${runA.finalHash.toString(16)} (${runA.playerEvents.length} player events, ${runA.monsterEvents.length} monster events)`,
);

// 2. Verify all major simulation paths (PlayerSim + MonsterSim) actually fired during the replay
const hasPlayerEv = (type: SimEvent['type']) => runA.playerEvents.some((e) => e.type === type);
assert.ok(hasPlayerEv('playerDodged'), 'expected dodge event');
assert.ok(hasPlayerEv('attackSlash'), 'expected attackSlash event');
assert.ok(runA.playerEvents.some((e) => e.type === 'attackHit' && !e.hit.blocked && e.hit.damage > 0), 'expected unblocked melee hit');
assert.ok(runA.playerEvents.some((e) => e.type === 'attackHit' && e.hit.blocked && e.hit.damage === 0), 'expected blocked melee hit');
assert.ok(runA.playerEvents.some((e) => e.type === 'spellEvent' && e.event.type === 'castCancel' && e.event.reason === 'released_early'), 'expected early cast cancel');
assert.ok(runA.playerEvents.some((e) => e.type === 'spellEvent' && e.event.type === 'cast' && e.event.spell.id === 'luu_tinh_hoa'), 'expected completed Lưu Tinh Hỏa cast');
assert.ok(hasPlayerEv('playerBlocked'), 'expected playerBlocked event');
assert.ok(hasPlayerEv('playerHit'), 'expected playerHit event');
assert.ok(hasPlayerEv('playerDot'), 'expected playerDot event');
assert.ok(hasPlayerEv('playerDied'), 'expected playerDied event');
assert.ok(hasPlayerEv('playerRespawned'), 'expected playerRespawned event');
assert.equal(runA.sim.dead, false, 'player should have respawned by end of replay');

const regionSpawns = runA.monsterEvents.filter((e) => e.type === 'monsterSpawned' && !e.monster.summoned).length;
const killedByPlayer = runA.monsterEvents.filter((e) => e.type === 'monsterKilled' && e.killerId === 'player_1' && e.exp > 0).length;
assert.ok(regionSpawns > 0, 'expected region monsters to spawn during outdoor replay');
assert.ok(killedByPlayer > 0, 'expected player combo to kill live monster and emit monsterKilled with killerId + EXP');
console.log(`  ok  All PlayerSim + MonsterSim subsystems exercised (regionSpawns=${regionSpawns}, killedByPlayer=${killedByPlayer})`);

// 3. Perturbed input must diverge hash both mid-run (before respawn) and at final tick
const perturbed = frames.map((f, i) => (i === 10 || i === 355 ? { ...f, moveX: -1, moveZ: -1 } : f));
const runC = runReplay(DEFAULT_SEED, perturbed);
assert.notEqual(runA.hashes[10], runC.hashes[10], 'perturbed InputFrame at tick 10 should diverge mid-run hash');
assert.notEqual(runA.finalHash, runC.finalHash, 'perturbed InputFrame after respawn should diverge final state hash');
console.log(`  ok  Perturbed input diverges combined hash (tick10: 0x${runC.hashes[10].toString(16)} !== 0x${runA.hashes[10].toString(16)}, final: 0x${runC.finalHash.toString(16)} !== 0x${runA.finalHash.toString(16)})`);

console.log('\n3 replay checks passed.');
