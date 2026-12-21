/**
 * Pure-logic QA tests for the Combat Feel layer (`npm run qa:feel`).
 *
 * Verifies:
 *   - HITSTOP_AFFECTS_GAMEPLAY_TIMERS === false (presentation-only freeze)
 *   - Hit-stop terminates accurately for every HitFeelKind
 *   - Anti-stacking cap (20 simultaneous hits never exceed MAX_HITSTOP_MS = 150 ms)
 *   - Camera shake decays to exact 0 and is suppressed outside Play mode (allowCameraShake = false)
 *   - spell_big distance falloff toward the player
 *   - shakeScale = 0 disables shake cleanly
 *   - enabled = false (?feel=0) turns off the entire layer cleanly
 *   - Low quality tier suppresses target flash / screen flash, lowers sparks, keeps hit-stop & gentle shake
 *   - Target flash lifecycle and slot recycling (>48 targets)
 *   - Audio hook invocation
 */
import * as THREE from 'three';
import {
  COMBAT_FEEL,
  CombatFeel,
  HITSTOP_AFFECTS_GAMEPLAY_TIMERS,
  MAX_HITSTOP_MS,
  type HitFeelKind,
} from '../src/client/game/CombatFeel.ts';
import type { Combatant } from '../src/client/game/CombatWorld.ts';
import type { CombatFx } from '../src/client/game/CombatFx.ts';

let passed = 0;
let failed = 0;

function check(name: string, fn: () => void): void {
  try {
    fn();
    console.log(`  ok  ${name}`);
    passed++;
  } catch (err) {
    console.error(`  FAIL ${name}:`, err instanceof Error ? err.message : err);
    failed++;
  }
}

function assert(cond: unknown, msg: string): void {
  if (!cond) throw new Error(msg);
}

interface MockTarget extends Combatant {
  flashIntensity: number;
  flashCalls: number;
}

function makeTarget(id: string, x = 2, z = 0): MockTarget {
  const t: MockTarget = {
    id,
    x,
    y: 0,
    z,
    radius: 0.4,
    height: 1.75,
    alive: true,
    defense: 0,
    reduction: 0,
    vitals: { hp: 100, maxHp: 100 },
    flashIntensity: 0,
    flashCalls: 0,
    setHitFlash(intensity: number) {
      t.flashIntensity = intensity;
      t.flashCalls++;
    },
  };
  return t;
}

function makeMockFx() {
  const bursts: Array<{ count: number; color: number }> = [];
  const fx = {
    spawnSparks(_x: number, _y: number, _z: number, _dx: number, _dy: number, _dz: number, count: number, color: number) {
      bursts.push({ count, color });
    },
  } as unknown as CombatFx;
  return { fx, bursts };
}

console.log('Combat Feel QA');

check('HITSTOP_AFFECTS_GAMEPLAY_TIMERS is strictly false', () => {
  assert(HITSTOP_AFFECTS_GAMEPLAY_TIMERS === false, 'HITSTOP_AFFECTS_GAMEPLAY_TIMERS must be false');
  const feel = new CombatFeel(null, null, { shakeScale: 1 });
  const target = makeTarget('m1');
  feel.onHit({ kind: 'heavy', at: { x: 1, y: 1, z: 0 }, target });
  assert(feel.playerAnimScale === 0, 'playerAnimScale should be 0 during hit-stop');
  assert(feel.isTargetFrozen(target), 'hit target should be frozen during hit-stop');
  assert(feel.fxTimeScale < 0.2, 'fxTimeScale should slow during hit-stop');
  assert(feel.getDebugState().hitStopAffectsGameplayTimers === false, 'debug state must report false');
});

check('Hit-stop ends on exact schedule for every HitFeelKind', () => {
  const kinds: HitFeelKind[] = ['light', 'finisher', 'heavy', 'kill', 'spell_small', 'spell_big', 'taken'];
  for (const kind of kinds) {
    const feel = new CombatFeel(null, null, { shakeScale: 1 });
    const target = makeTarget(`t_${kind}`);
    const spec = COMBAT_FEEL[kind];
    feel.onHit({ kind, at: { x: 0, y: 1, z: 0 }, target, viewerPos: { x: 0, y: 1, z: 0 } });
    const expectedSec = spec.hitStopMs / 1000;
    assert(Math.abs(feel.hitStopSeconds - expectedSec) < 1e-6, `${kind}: expected ${expectedSec}s, got ${feel.hitStopSeconds}s`);

    // Step half-way: still frozen
    feel.update(expectedSec * 0.5, null, true);
    assert(feel.hitStopSeconds > 0 && feel.playerAnimScale === 0, `${kind}: should still be frozen mid-way`);

    // Step past the remaining duration: cleanly unfrozen
    feel.update(expectedSec * 0.5 + 0.002, null, true);
    assert(feel.hitStopSeconds === 0, `${kind}: hitStopSeconds should reach 0`);
    assert(feel.playerAnimScale === 1, `${kind}: playerAnimScale should return to 1`);
    assert(!feel.isTargetFrozen(target), `${kind}: target should be released when hit-stop ends`);
  }
});

check('Hit-stop and shake do not stack infinitely on 20 simultaneous hits (capped <= MAX_HITSTOP_MS)', () => {
  const feel = new CombatFeel(null, null, { shakeScale: 1 });
  const targets = Array.from({ length: 20 }, (_, i) => makeTarget(`crowd_${i}`, i * 0.5, 0));
  for (const t of targets) {
    feel.onHit({ kind: 'heavy', at: { x: t.x, y: 1, z: 0 }, target: t, viewerPos: { x: 0, y: 1, z: 0 } });
  }
  assert(feel.hitStopSeconds * 1000 <= MAX_HITSTOP_MS + 1e-6, `hit-stop ${feel.hitStopSeconds * 1000}ms exceeded cap ${MAX_HITSTOP_MS}ms`);
  assert(feel.hitStopSeconds * 1000 === COMBAT_FEEL.heavy.hitStopMs, `expected 100ms, got ${feel.hitStopSeconds * 1000}ms`);

  // Upgrading to kill still stays <= MAX_HITSTOP_MS
  feel.onHit({ kind: 'kill', at: { x: 0, y: 1, z: 0 }, target: targets[0], viewerPos: { x: 0, y: 1, z: 0 } });
  assert(feel.hitStopSeconds * 1000 <= MAX_HITSTOP_MS + 1e-6, `kill hit-stop exceeded ${MAX_HITSTOP_MS}ms`);
  assert(feel.currentShakeAmplitude <= 0.35 + 1e-6, `shake amplitude ${feel.currentShakeAmplitude} exceeded safety clamp`);

  // Stepping frame-by-frame past MAX_HITSTOP_MS clears freeze completely
  for (let i = 0; i < 10; i++) feel.update(1 / 60, null, true);
  assert(feel.hitStopSeconds === 0, 'hit-stop must finish after MAX_HITSTOP_MS');
  assert(targets.every((t) => !feel.isTargetFrozen(t)), 'all 20 targets must unfreeze');
});

check('Camera shake decays cleanly to 0 and respects allowCameraShake = false (Orbit/Fly/QA)', () => {
  const feel = new CombatFeel(null, null, { shakeScale: 1 });
  const cam = new THREE.PerspectiveCamera(55, 16 / 9, 0.5, 1000);
  cam.position.set(0, 2, 6);
  cam.lookAt(0, 1.5, 0);

  feel.onHit({ kind: 'heavy', at: { x: 0, y: 1, z: 0 }, viewerPos: { x: 0, y: 1, z: 0 } });
  const initPos = cam.position.clone();
  // Orbit / Fly / QA mode: camera MUST NOT move
  feel.update(1 / 60, cam, false);
  assert(cam.position.distanceTo(initPos) === 0, 'camera moved while allowCameraShake=false');

  // Play mode: camera receives small offset
  feel.onHit({ kind: 'heavy', at: { x: 0, y: 1, z: 0 }, viewerPos: { x: 0, y: 1, z: 0 } });
  feel.update(1 / 60, cam, true);
  assert(feel.currentShakeOffset.length() > 0, 'expected non-zero shake offset in play mode');
  assert(feel.currentShakeOffset.length() < 0.2, `shake offset too large (${feel.currentShakeOffset.length()} m)`);

  // Step 0.6 s: shake must decay to exact 0
  for (let i = 0; i < 40; i++) feel.update(1 / 60, null, true);
  assert(feel.currentShakeAmplitude === 0, `shake did not decay to 0 (left=${feel.currentShakeAmplitude})`);
  assert(feel.currentShakeOffset.length() === 0 && feel.currentShakeRoll === 0, 'shake offset/roll must be exact 0 after decay');
});

check('spell_big shake falls off with distance to player', () => {
  const fNear = new CombatFeel(null, null, { shakeScale: 1 });
  const fMid = new CombatFeel(null, null, { shakeScale: 1 });
  const fFar = new CombatFeel(null, null, { shakeScale: 1 });
  const viewer = { x: 0, y: 0, z: 0 };
  fNear.onHit({ kind: 'spell_big', at: { x: 0, y: 0, z: 0 }, viewerPos: viewer });
  fMid.onHit({ kind: 'spell_big', at: { x: 11, y: 0, z: 0 }, viewerPos: viewer });
  fFar.onHit({ kind: 'spell_big', at: { x: 30, y: 0, z: 0 }, viewerPos: viewer });
  assert(fNear.currentShakeAmplitude > fMid.currentShakeAmplitude, 'near blast should shake more than mid blast');
  assert(fMid.currentShakeAmplitude > 0, 'mid blast within radius should shake');
  assert(fFar.currentShakeAmplitude === 0, 'far blast beyond falloffRadius should have 0 shake');
});

check('shakeScale = 0 disables camera shake while keeping hit-stop and target flash', () => {
  const feel = new CombatFeel(null, null, { shakeScale: 0 });
  const target = makeTarget('t_noshake');
  feel.onHit({ kind: 'heavy', at: { x: 0, y: 1, z: 0 }, target, viewerPos: { x: 0, y: 1, z: 0 } });
  assert(feel.currentShakeAmplitude === 0, 'shakeAmplitude must be 0 when shakeScale=0');
  assert(feel.hitStopSeconds > 0, 'hit-stop should still work when shakeScale=0');
  assert(target.flashIntensity === 1, 'target flash should still work when shakeScale=0');
  feel.update(1 / 60, null, true);
  assert(feel.currentShakeOffset.length() === 0, 'shake offset must remain 0');
});

check('enabled = false (?feel=0) turns off the entire CombatFeel layer', () => {
  const { fx, bursts } = makeMockFx();
  let soundCalls = 0;
  const feel = new CombatFeel(null, fx, { enabled: false, shakeScale: 1, onSound: () => soundCalls++ });
  const target = makeTarget('t_disabled');
  feel.onHit({ kind: 'kill', at: { x: 0, y: 1, z: 0 }, target, viewerPos: { x: 0, y: 1, z: 0 } });
  feel.onHit({ kind: 'taken', at: { x: 0, y: 1, z: 0 }, viewerPos: { x: 0, y: 1, z: 0 } });
  feel.update(1 / 60, null, true);
  assert(feel.hitStopSeconds === 0, 'hit-stop must be 0 when disabled');
  assert(feel.playerAnimScale === 1 && feel.fxTimeScale === 1, 'anim/fx scales must be 1 when disabled');
  assert(feel.currentShakeAmplitude === 0 && feel.currentShakeOffset.length() === 0, 'shake must be 0 when disabled');
  assert(target.flashCalls === 0, 'target flash must not trigger when disabled');
  assert(bursts.length === 0, 'sparks must not spawn when disabled');
  assert(soundCalls === 0, 'sound hook must not fire when disabled');
});

check('Low quality tier disables target flash, lowers sparks, keeps hit-stop & gentler shake', () => {
  const { fx: fxLow, bursts: burstsLow } = makeMockFx();
  const { fx: fxHigh, bursts: burstsHigh } = makeMockFx();
  const low = new CombatFeel(null, fxLow, { qualityTier: 'low', shakeScale: 1 });
  const high = new CombatFeel(null, fxHigh, { qualityTier: 'high', shakeScale: 1 });
  const tLow = makeTarget('t_low');
  const tHigh = makeTarget('t_high');

  for (let i = 0; i < 10; i++) {
    low.onHit({ kind: 'heavy', at: { x: 0, y: 1, z: 0 }, target: tLow, viewerPos: { x: 0, y: 1, z: 0 } });
    high.onHit({ kind: 'heavy', at: { x: 0, y: 1, z: 0 }, target: tHigh, viewerPos: { x: 0, y: 1, z: 0 } });
  }
  assert(low.suppressTargetFlash === true, 'low tier must suppress target flash');
  assert(tLow.flashCalls === 0, 'low tier must not flash targets');
  assert(tHigh.flashCalls > 0, 'high tier must flash targets');
  assert(low.hitStopSeconds > 0, 'low tier must keep hit-stop');
  assert(low.currentShakeAmplitude > 0 && low.currentShakeAmplitude < high.currentShakeAmplitude, 'low tier must keep gentler shake');
  const avgLow = burstsLow.reduce((s, b) => s + b.count, 0) / burstsLow.length;
  const avgHigh = burstsHigh.reduce((s, b) => s + b.count, 0) / burstsHigh.length;
  assert(avgLow < avgHigh, `low tier sparks (${avgLow}) should be fewer than high tier (${avgHigh})`);
});

check('Target flash decays cleanly to 0 and recycles slots beyond 48 concurrent targets', () => {
  const feel = new CombatFeel(null, null, { shakeScale: 1 });
  const targets = Array.from({ length: 60 }, (_, i) => makeTarget(`f_${i}`));
  for (const t of targets) {
    feel.onHit({ kind: 'light', at: { x: 0, y: 1, z: 0 }, target: t });
  }
  assert(feel.getDebugState().activeFlashes === 48, 'activeFlashes must be bounded by MAX_FLASH_SLOTS=48');
  // Evicted oldest targets must have had their flash cleanly reset to 0
  assert(targets[0].flashIntensity === 0, 'evicted target flash must reset to 0');
  // Remaining targets still bright
  assert(targets[59].flashIntensity === 1, 'newest target flash must start at 1');
  // After flashMs expires, every target is back to 0
  feel.update(0.08, null, true);
  assert(feel.getDebugState().activeFlashes === 0, 'all flashes must expire after 80ms');
  assert(targets.every((t) => t.flashIntensity === 0), 'every target must end with flashIntensity=0');
});

check('Audio hook fires on each hit with matching kind', () => {
  const heard: HitFeelKind[] = [];
  const feel = new CombatFeel(null, null, { onSound: (k) => heard.push(k) });
  feel.onHit({ kind: 'light', at: { x: 0, y: 1, z: 0 } });
  feel.onHit({ kind: 'finisher', at: { x: 0, y: 1, z: 0 } });
  feel.onHit({ kind: 'spell_big', at: { x: 0, y: 1, z: 0 } });
  assert(heard.join(',') === 'light,finisher,spell_big', `unexpected sound events: ${heard.join(',')}`);
});

console.log(`\n${passed} tests passed${failed ? `, ${failed} failed` : ''}`);
if (failed > 0) process.exit(1);
