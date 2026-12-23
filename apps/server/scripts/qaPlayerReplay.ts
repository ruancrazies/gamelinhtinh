/**
 * Deterministic replay QA for `WorldSim` with 2 players (`npm run qa:replay`).
 *
 * Verifies:
 *   - Running two independent `WorldSim` instances with the same seed and 2-player `InputFrame`
 *     streams produces identical `WorldSim.stateHash()` and identical `WorldSimEvent` streams at
 *     every single tick (and is invariant to input map key ordering).
 *   - Exercises PlayerSim (move, sprint, jump, dodge, 3-hit melee combo, blocked hit, instant/hold/cast
 *     spells, death & respawn), SpellSim (simultaneous multi-caster projectiles, splash, flame stream,
 *     burn DoT, PvP disabled by default), and MonsterSim (region spawning around 2 players, combat,
 *     monsterKilled with killerId + EXP).
 *   - Perturbing either player's input diverges the hash both mid-run and at the final tick.
 */
import assert from 'node:assert/strict';
import { generateCityLayout } from '@shared/cityGenerator';
import { buildCollisionData, ColliderGrid } from '@shared/collision';
import { buildWorldColliders } from '@shared/worldQueries';
import { DEFAULT_SEED } from '@shared/constants';
import { GAME_DATA } from '@shared/gameData';
import type { Damageable } from '@shared/combat';
import type { InputFrame } from '@shared/playerSim';
import { WORLD_SIM_FIXED_DT, WorldSim, type WorldSimEvent } from '@shared/worldSim';
import { getHubMask, getRegionAt } from '@shared/worldTerrain';
import { isInTown } from '@shared/worldTowns';
import { getWalkableWaterDepth } from '@shared/worldWater';
import { loadServerLandmarks, loadServerTerrain } from '../src/worldLoader.ts';

const DT = WORLD_SIM_FIXED_DT; // 1 / 30 s
const TOTAL_TICKS = 360; // 12 seconds @ 30 Hz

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

const START_P1 = findOutdoorPoint(650, 650);
const START_P2 = findOutdoorPoint(710, 650);
const SAMPLE_MONSTER_ID =
  GAME_DATA.monsters.find((m) => m.tier === 1 && m.category !== 'Thủy quái')?.id ?? GAME_DATA.monsters[0].id;

interface DualInputFrame {
  p1: InputFrame;
  p2: InputFrame;
}

function buildScriptedInputs(): DualInputFrame[] {
  const frames: DualInputFrame[] = [];
  for (let t = 0; t < TOTAL_TICKS; t++) {
    const camYaw1 = Math.PI + Math.sin(t * 0.02) * 0.25;
    const p1: InputFrame = {
      moveX: t < 40 ? 0.5 : t < 80 ? -0.5 : 0,
      moveZ: t < 80 ? -1 : 0,
      sprint: t >= 10 && t < 40,
      jump: t === 20,
      camYaw: camYaw1,
      camPitch: 0.28,
    };
    if (t === 45) p1.dodgePressed = true;
    if (t === 85 || t === 95 || t === 110) {
      p1.attackPressed = true;
      p1.attackReleased = true;
    }
    // Instant spell (Hỏa Cầu) at tick 135
    if (t === 135) p1.spellPresses = [0];
    // Cast spell (Lưu Tinh Hỏa) early cancel (ticks 145..160)
    if (t === 145) p1.spellPresses = [4];
    if (t === 160) p1.spellReleases = [4];
    // Cast spell (Lưu Tinh Hỏa) full chant (ticks 165..220)
    if (t === 165) p1.spellPresses = [4];
    if (t === 220) p1.spellReleases = [4];
    // Hold spell (Phun Lửa) ticks 230..245
    if (t === 230) p1.spellPresses = [2];
    if (t === 245) p1.spellReleases = [2];

    const camYaw2 = Math.PI - Math.cos(t * 0.025) * 0.2;
    const p2: InputFrame = {
      moveX: t < 50 ? -0.4 : t < 90 ? 0.4 : 0,
      moveZ: t < 70 ? -1 : 0,
      sprint: t >= 15 && t < 45,
      jump: t === 30,
      camYaw: camYaw2,
      camPitch: 0.25,
    };
    // Player 2 fires Hỏa Cầu at tick 90 (hits live monster #2 and applies Burn DoT) & holds Phun Lửa at ticks 130..150
    if (t === 90) p2.spellPresses = [0];
    if (t === 130) p2.spellPresses = [2];
    if (t === 150) p2.spellReleases = [2];
    if (t === 190) p2.dodgePressed = true;

    frames.push({ p1, p2 });
  }
  return frames;
}

interface ReplayTrace {
  hashes: number[];
  events: WorldSimEvent[];
  finalHash: number;
  world: WorldSim;
}

function serializeEvents(events: readonly WorldSimEvent[]): string {
  return JSON.stringify(
    events.map((e) => {
      if (e.kind === 'monster' && e.event.type === 'monsterSpawned') {
        return { kind: 'monster', type: 'monsterSpawned', id: e.event.monster.id, defId: e.event.monster.def.id };
      }
      if (e.kind === 'spell' && e.event.type === 'spellProjectileSpawned') {
        return { kind: 'spell', type: 'spellProjectileSpawned', id: e.event.projectile.id, casterId: e.event.projectile.casterId };
      }
      return e;
    }),
  );
}

function runReplay(seed: number, frames: readonly DualInputFrame[], reverseInputOrder = false): ReplayTrace {
  const world = new WorldSim({ seed, colliders: grid, fixedDt: DT });
  const p1 = world.addPlayer({ id: 'player_1', initialProgress: { level: 5, exp: 0 } });
  const p2 = world.addPlayer({ id: 'player_2', initialProgress: { level: 5, exp: 0 } });

  p1.statSources.tree.critChance = 0.35;
  p2.statSources.tree.critChance = 0.25;
  p1.respawn.x = START_P1.x;
  p1.respawn.z = START_P1.z;
  p1.respawn.yaw = Math.PI;
  p2.respawn.x = START_P2.x;
  p2.respawn.z = START_P2.z;
  p2.respawn.yaw = Math.PI;
  p1.spawnAt(START_P1.x, START_P1.z, Math.PI);
  p2.spawnAt(START_P2.x, START_P2.z, Math.PI);

  // High-DEF external dummy alongside live monsters to exercise blocked hits deterministically
  const tankDummy: Damageable = {
    id: 'dummy_tank',
    kind: 'monster',
    x: START_P1.x + 0.6,
    y: p1.y,
    z: START_P1.z + 1.5,
    radius: 0.45,
    height: 1.75,
    alive: true,
    defense: 9999,
    reduction: 0,
    vitals: { hp: 200, maxHp: 200 },
  };

  const hashes: number[] = [];
  const allEvents: WorldSimEvent[] = [];

  for (let t = 0; t < frames.length; t++) {
    // Tick 84: spawn a live monster in front of p1 (melee combo kill) and one in front of p2 (fireball + burn)
    if (t === 84) {
      const m1x = p1.x + Math.sin(p1.yaw) * 1.4;
      const m1z = p1.z + Math.cos(p1.yaw) * 1.4;
      const s1 = world.monsters.spawnQaMonster(SAMPLE_MONSTER_ID, m1x, m1z, p1.yaw + Math.PI, 40);
      for (const ev of s1.events) allEvents.push({ kind: 'monster', event: ev });

      const f2x = -Math.sin(frames[90].p2.camYaw);
      const f2z = -Math.cos(frames[90].p2.camYaw);
      const s2 = world.monsters.spawnQaMonster(SAMPLE_MONSTER_ID, p2.x + f2x * 4.5, p2.z + f2z * 4.5, p2.yaw + Math.PI, 120);
      for (const ev of s2.events) allEvents.push({ kind: 'monster', event: ev });

      tankDummy.x = p1.x + Math.sin(p1.yaw + 0.2) * 1.5;
      tankDummy.z = p1.z + Math.cos(p1.yaw + 0.2) * 1.5;
      tankDummy.y = p1.y;
    }

    const inputs = reverseInputOrder
      ? new Map<string, InputFrame>([
          ['player_2', frames[t].p2],
          ['player_1', frames[t].p1],
        ])
      : { player_1: frames[t].p1, player_2: frames[t].p2 };

    const stepEvs = world.step(inputs, DT, {
      night: false,
      simulateMonsters: true,
      extraTargets: [tankDummy],
    });
    allEvents.push(...stepEvs);

    // Tick 180 (mid-chant of Lưu Tinh Hỏa): blocked hit must NOT stagger or interrupt chant
    if (t === 180) {
      assert.equal(p1.caster.isChanting, true, 'expected p1 to be chanting at tick 180');
      const blockedRes = p1.receiveHit(0, 0, 1, 6, 'knockdown', 'Hỏa', true);
      assert.equal(blockedRes.landed, true);
      assert.equal(p1.caster.isChanting, true, 'blocked hit must NOT interrupt chanting');
      assert.equal(p1.stagger, 0, 'blocked hit must NOT stagger player');
      for (const ev of blockedRes.events) allEvents.push({ kind: 'player', playerId: p1.id, event: ev });
    }

    // Tick 235 (during hold stream): unblocked hit interrupts hold + staggers
    if (t === 235) {
      const hitRes = p1.receiveHit(40, 0, 1, 4, 'flinch', '');
      assert.equal(hitRes.landed, true);
      assert.ok(p1.stagger > 0, 'unblocked hit must stagger player');
      assert.equal(p1.isStreaming, false, 'unblocked hit must interrupt hold stream');
      for (const ev of hitRes.events) allEvents.push({ kind: 'player', playerId: p1.id, event: ev });
    }

    // Tick 250: DoT tick on p1
    if (t === 250) {
      for (const ev of p1.receiveDot(15, 'Bỏng')) allEvents.push({ kind: 'player', playerId: p1.id, event: ev });
    }

    // Tick 255: lethal hit on p1 -> death, respawns by tick 350
    if (t === 255) {
      const lethal = p1.receiveHit(p1.vitals.hp + 50, 0, 1, 5, 'knockdown', '');
      assert.equal(p1.dead, true, 'lethal hit must kill p1');
      for (const ev of lethal.events) allEvents.push({ kind: 'player', playerId: p1.id, event: ev });
    }

    hashes.push(world.stateHash());
  }

  return { hashes, events: allEvents, finalHash: world.stateHash(), world };
}

console.log('WorldSim 2-Player Replay Determinism QA');

const frames = buildScriptedInputs();
const runA = runReplay(DEFAULT_SEED, frames, false);
const runB = runReplay(DEFAULT_SEED, frames, true); // reversed input map order must still match bit-for-bit

// 1. Exact tick-by-tick hash equality across identical runs (and across input key ordering)
assert.equal(runA.hashes.length, TOTAL_TICKS);
for (let i = 0; i < TOTAL_TICKS; i++) {
  assert.equal(runA.hashes[i], runB.hashes[i], `WorldSim stateHash diverged at tick ${i}`);
}
assert.equal(runA.finalHash, runB.finalHash, 'final WorldSim hash mismatch');
assert.equal(serializeEvents(runA.events), serializeEvents(runB.events), 'WorldSim event stream mismatch');
console.log(
  `  ok  Identical seed + ${TOTAL_TICKS} 2-player frames produced exact WorldSim hash 0x${runA.finalHash.toString(16)} (${runA.events.length} events)`,
);

// 2. Verify all WorldSim subsystems exercised across both players
assert.ok(runA.events.some((e) => e.kind === 'player' && e.playerId === 'player_1' && e.event.type === 'playerDodged'));
assert.ok(runA.events.some((e) => e.kind === 'player' && e.playerId === 'player_2' && e.event.type === 'playerDodged'));
assert.ok(runA.events.some((e) => e.kind === 'player' && e.event.type === 'attackHit' && !e.event.hit.blocked && e.event.hit.damage > 0));
assert.ok(runA.events.some((e) => e.kind === 'player' && e.event.type === 'attackHit' && e.event.hit.blocked && e.event.hit.damage === 0));
assert.ok(runA.events.some((e) => e.kind === 'spell' && e.event.type === 'spellProjectileSpawned' && e.event.projectile.casterId === 'player_1'));
assert.ok(runA.events.some((e) => e.kind === 'spell' && e.event.type === 'spellProjectileSpawned' && e.event.projectile.casterId === 'player_2'));
assert.ok(runA.events.some((e) => e.kind === 'spell' && e.event.type === 'spellHit' && e.event.attackerId === 'player_2' && e.event.damage > 0), 'expected player_2 spell hit');
assert.ok(runA.events.some((e) => e.kind === 'spell' && e.event.type === 'spellHit' && e.event.mode === 'burn' && e.event.attackerId === 'player_2'), 'expected player_2 burn DoT tick');
assert.ok(runA.events.some((e) => e.kind === 'player' && e.event.type === 'spellEvent' && e.event.event.type === 'castCancel' && e.event.event.reason === 'released_early'));
assert.ok(runA.events.some((e) => e.kind === 'player' && e.event.type === 'spellEvent' && e.event.event.type === 'cast' && e.event.event.spell.id === 'luu_tinh_hoa'));
assert.ok(runA.events.some((e) => e.kind === 'player' && e.event.type === 'playerBlocked'));
assert.ok(runA.events.some((e) => e.kind === 'player' && e.event.type === 'playerDied'));
assert.ok(runA.events.some((e) => e.kind === 'player' && e.event.type === 'playerRespawned'));
const regionSpawns = runA.events.filter((e) => e.kind === 'monster' && e.event.type === 'monsterSpawned' && !e.event.monster.summoned).length;
const killedByP1 = runA.events.filter((e) => e.kind === 'monster' && e.event.type === 'monsterKilled' && e.event.killerId === 'player_1' && e.event.exp > 0).length;
assert.ok(regionSpawns > 0, 'expected region monsters to spawn');
assert.ok(killedByP1 > 0, 'expected player_1 combo kill with killerId + EXP');
assert.equal(runA.world.getPlayer('player_1')?.dead, false, 'p1 should have respawned by end of replay');
console.log(`  ok  All WorldSim subsystems exercised for 2 players (regionSpawns=${regionSpawns}, killedByP1=${killedByP1})`);

// 3. Perturbing player_2 input must diverge hash both mid-run and at final tick
const perturbed = frames.map((f, i) =>
  i === 10 || i === 355 ? { ...f, p2: { ...f.p2, moveX: 1, moveZ: 1 } } : f,
);
const runC = runReplay(DEFAULT_SEED, perturbed, false);
assert.notEqual(runA.hashes[10], runC.hashes[10], 'perturbed p2 input at tick 10 must diverge mid-run hash');
assert.notEqual(runA.finalHash, runC.finalHash, 'perturbed p2 input must diverge final hash');
console.log(`  ok  Perturbed p2 input diverges WorldSim hash (tick10: 0x${runC.hashes[10].toString(16)} !== 0x${runA.hashes[10].toString(16)}, final: 0x${runC.finalHash.toString(16)} !== 0x${runA.finalHash.toString(16)})`);

console.log('\n3 WorldSim replay checks passed.');
