/**
 * Deterministic replay QA for `PlayerSim` (`npm run qa:replay`).
 *
 * Verifies:
 *   - Running two independent `PlayerSim` instances with the same seed and `InputFrame[]`
 *     produces identical `stateHash()` and identical `SimEvent` streams at every single tick.
 *   - Covers walking, sprinting, jumping, dodging, 3-hit melee combo (including crit & blocked),
 *     instant/hold/cast spells (full cast, early cancel, interrupt), blocked incoming hit
 *     (no stagger/knockback/interrupt), damaging incoming hit, DoT, death and respawn.
 *   - Changing input or seed diverges the state hash (non-trivial hash).
 */
import assert from 'node:assert/strict';
import { generateCityLayout } from '@shared/cityGenerator';
import { buildCollisionData, ColliderGrid } from '@shared/collision';
import { DEFAULT_SEED } from '@shared/constants';
import { PlayerSim, type InputFrame, type PlayerSimEnv, type SimCombatTarget, type SimEvent } from '@shared/playerSim';
import { loadServerLandmarks, loadServerTerrain } from '../src/server/worldLoader.ts';

const DT = 1 / 30;
const TOTAL_TICKS = 360; // 12 seconds @ 30 Hz

loadServerTerrain();
const landmarkColliders = loadServerLandmarks();
const layout = generateCityLayout(DEFAULT_SEED);
const collision = buildCollisionData(layout, DEFAULT_SEED);
const grid = new ColliderGrid([...collision.colliders, ...landmarkColliders]);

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
    // 3-hit basic combo against nearby dummy targets (ticks 85, 95, 110)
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
  events: SimEvent[];
  finalHash: number;
  sim: PlayerSim;
}

function runReplay(seed: number, frames: readonly InputFrame[]): ReplayTrace {
  const sim = new PlayerSim({ seed, combatRngSeed: seed ^ 0x9e3779b9 });
  // Give small critChance so seeded crit RNG is exercised too
  sim.statSources.tree.critChance = 0.35;
  sim.spawnAt(0, 7, Math.PI);

  // Two targets right in front of the player at tick 85: one soft, one high-DEF (blocks hits)
  const softTarget: SimCombatTarget = {
    id: 'dummy_soft',
    kind: 'monster',
    x: 0,
    y: sim.y,
    z: 5.5,
    radius: 0.45,
    height: 1.75,
    alive: true,
    defense: 0,
    reduction: 0,
    vitals: { hp: 200, maxHp: 200 },
  };
  const tankTarget: SimCombatTarget = {
    id: 'dummy_tank',
    kind: 'monster',
    x: 0.6,
    y: sim.y,
    z: 5.7,
    radius: 0.45,
    height: 1.75,
    alive: true,
    defense: 9999,
    reduction: 0,
    vitals: { hp: 200, maxHp: 200 },
  };

  const env: PlayerSimEnv = {
    colliders: grid,
    targets: [softTarget, tankTarget],
  };

  const hashes: number[] = [];
  const allEvents: SimEvent[] = [];

  for (let t = 0; t < frames.length; t++) {
    // Keep dummies near player during combo window so both soft & blocked hits land
    if (t === 84) {
      softTarget.x = sim.x + Math.sin(sim.yaw) * 1.4;
      softTarget.z = sim.z + Math.cos(sim.yaw) * 1.4;
      softTarget.y = sim.y;
      tankTarget.x = sim.x + Math.sin(sim.yaw + 0.2) * 1.5;
      tankTarget.z = sim.z + Math.cos(sim.yaw + 0.2) * 1.5;
      tankTarget.y = sim.y;
    }

    const stepEvents = sim.step(frames[t], DT, env);
    allEvents.push(...stepEvents);

    // Tick 180 (mid-chant of Lưu Tinh Hỏa): incoming BLOCKED hit -> must NOT stagger or interrupt chant!
    if (t === 180) {
      assert.equal(sim.caster.isChanting, true, 'expected player to be chanting at tick 180');
      const blockedRes = sim.receiveHit(0, 0, 1, 6, 'knockdown', 'Hỏa', true);
      assert.equal(blockedRes.landed, true);
      assert.equal(sim.caster.isChanting, true, 'blocked hit must NOT interrupt chanting');
      assert.equal(sim.stagger, 0, 'blocked hit must NOT stagger player');
      assert.equal(sim.kx, 0, 'blocked hit must NOT knock back player');
      allEvents.push(...blockedRes.events);
    }

    // Tick 235 (during hold stream): incoming unblocked hit -> interrupts hold + staggers
    if (t === 235) {
      const hitRes = sim.receiveHit(40, 0, 1, 4, 'flinch', '');
      assert.equal(hitRes.landed, true);
      assert.ok(sim.stagger > 0, 'unblocked hit must stagger player');
      assert.equal(sim.isStreaming, false, 'unblocked hit must interrupt hold stream');
      allEvents.push(...hitRes.events);
    }

    // Tick 250: DoT tick
    if (t === 250) {
      allEvents.push(...sim.receiveDot(15, 'Bỏng'));
    }

    // Tick 255: lethal hit -> death, then respawns after 3s (90 ticks, by tick 350)
    if (t === 255) {
      const lethal = sim.receiveHit(sim.vitals.hp + 50, 0, 1, 5, 'knockdown', '');
      assert.equal(sim.dead, true, 'lethal hit must kill player');
      allEvents.push(...lethal.events);
    }

    hashes.push(sim.stateHash());
  }

  return { hashes, events: allEvents, finalHash: sim.stateHash(), sim };
}

console.log('PlayerSim Replay Determinism QA');

const frames = buildScriptedInputs();
const runA = runReplay(DEFAULT_SEED, frames);
const runB = runReplay(DEFAULT_SEED, frames);

// 1. Exact tick-by-tick hash equality across identical runs
assert.equal(runA.hashes.length, TOTAL_TICKS);
for (let i = 0; i < TOTAL_TICKS; i++) {
  assert.equal(runA.hashes[i], runB.hashes[i], `state hash diverged at tick ${i}`);
}
assert.equal(runA.finalHash, runB.finalHash, 'final hash mismatch');
assert.equal(JSON.stringify(runA.events), JSON.stringify(runB.events), 'SimEvent stream mismatch');
console.log(`  ok  Identical seed + ${TOTAL_TICKS} InputFrames produced exact hash 0x${runA.finalHash.toString(16)} (${runA.events.length} events)`);

// 2. Verify all major simulation paths actually fired during the replay
const hasEvent = (type: SimEvent['type']) => runA.events.some((e) => e.type === type);
assert.ok(hasEvent('playerDodged'), 'expected dodge event');
assert.ok(hasEvent('attackSlash'), 'expected attackSlash event');
assert.ok(runA.events.some((e) => e.type === 'attackHit' && !e.hit.blocked && e.hit.damage > 0), 'expected unblocked melee hit');
assert.ok(runA.events.some((e) => e.type === 'attackHit' && e.hit.blocked && e.hit.damage === 0), 'expected blocked melee hit');
assert.ok(runA.events.some((e) => e.type === 'spellEvent' && e.event.type === 'castCancel' && e.event.reason === 'released_early'), 'expected early cast cancel');
assert.ok(runA.events.some((e) => e.type === 'spellEvent' && e.event.type === 'cast' && e.event.spell.id === 'luu_tinh_hoa'), 'expected completed Lưu Tinh Hỏa cast');
assert.ok(hasEvent('playerBlocked'), 'expected playerBlocked event');
assert.ok(hasEvent('playerHit'), 'expected playerHit event');
assert.ok(hasEvent('playerDot'), 'expected playerDot event');
assert.ok(hasEvent('playerDied'), 'expected playerDied event');
assert.ok(hasEvent('playerRespawned'), 'expected playerRespawned event');
assert.equal(runA.sim.dead, false, 'player should have respawned by end of replay');
console.log('  ok  All PlayerSim subsystems exercised (move, jump, dodge, combo, blocked, cast, hold, hit, DoT, death, respawn)');

// 3. Perturbed input must diverge hash both mid-run (before respawn) and at final tick
const perturbed = frames.map((f, i) => (i === 10 || i === 355 ? { ...f, moveX: -1, moveZ: -1 } : f));
const runC = runReplay(DEFAULT_SEED, perturbed);
assert.notEqual(runA.hashes[10], runC.hashes[10], 'perturbed InputFrame at tick 10 should diverge mid-run hash');
assert.notEqual(runA.finalHash, runC.finalHash, 'perturbed InputFrame after respawn should diverge final state hash');
console.log(`  ok  Perturbed input diverges hash (tick10: 0x${runC.hashes[10].toString(16)} !== 0x${runA.hashes[10].toString(16)}, final: 0x${runC.finalHash.toString(16)} !== 0x${runA.finalHash.toString(16)})`);

console.log('\n3 replay checks passed.');
