/**
 * Pure headless QA for the GDD Ch.4 flat-DEF damage formula and combat stats.
 * Run: npm run qa:damage
 */
import assert from 'node:assert/strict';
import {
  applyDamage,
  BASIC_COMBO,
  canAttackTarget,
  computeDamage,
  DAMAGE_MODEL,
  DEFAULT_PVP_ENABLED,
  ENVIRONMENT_ATTACKER_ID,
  isEnvironmentAttacker,
  type Damageable,
} from '../src/shared/combat.ts';
import { PlayerSim, type InputFrame } from '../src/shared/playerSim.ts';
import {
  applyDefToMonsters,
  BASE_COMBAT_STATS,
  damageReduction,
  EMPTY_STAT_MODIFIERS,
  STAT_TREE_CAPS,
  statsAtLevel,
} from '../src/shared/leveling.ts';
import { computeSpellDamage, SPELL_BOOK, SpellCaster, spellDamage, spellDamageMultAtTier } from '../src/shared/spells.ts';

let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed++;
  console.log(`  ok  ${name}`);
}

const near = (a: number, b: number, eps = 1e-9, msg = 'approx equal') =>
  assert.ok(Math.abs(a - b) <= eps, `${msg}: ${a} vs ${b}`);

console.log('Damage Formula & Combat Stats QA');

test('Active model is flatDef and monster DEF is enabled', () => {
  assert.equal(DAMAGE_MODEL, 'flatDef');
  assert.equal(applyDefToMonsters, true);
});

test('DEF = 0 returns exact pre-DEF damage (no premature rounding)', () => {
  const res = computeDamage({ base: 24.5, bonuses: [0.1, 0.2], elementMult: 1.5, targetDef: 0 });
  // 24.5 * 1.3 * 1.5 = 47.775
  near(res.amount, 47.775, 1e-9, 'DEF=0 amount');
  assert.equal(res.isCrit, false);
});

test('DEF < pre-DEF subtracts DEF flatly: result = preDef - DEF', () => {
  const res = computeDamage({ base: 100, bonuses: [0.25], elementMult: 1, targetDef: 40 });
  // 125 - 40 = 85
  near(res.amount, 85, 1e-9, 'flat DEF subtraction');
  const fractional = computeDamage({ base: 35.75, targetDef: 10.25 });
  near(fractional.amount, 25.5, 1e-9, 'fractional flat DEF subtraction');
});

test('DEF >= pre-DEF returns exact 0 with blocked=true, never negative and no minimum floor', () => {
  const exact = computeDamage({ base: 50, targetDef: 50 });
  assert.equal(exact.amount, 0);
  assert.equal(exact.blocked, true);
  const higher = computeDamage({ base: 50, targetDef: 250 });
  assert.equal(higher.amount, 0);
  assert.equal(higher.blocked, true);
  assert.ok(higher.amount >= 0 && !Object.is(higher.amount, -0), 'must not be negative');

  // DEF < pre-DEF is not blocked
  const pierced = computeDamage({ base: 50, targetDef: 49 });
  assert.equal(pierced.amount, 1);
  assert.equal(pierced.blocked, false);

  // armorPenetration breaking through DEF clears blocked
  const arPenPierced = computeDamage({ base: 100, targetDef: 100, armorPenetration: 0.30 });
  near(arPenPierced.amount, 30, 1e-9, 'arPen breaks block');
  assert.equal(arPenPierced.blocked, false);

  // armorPenetration still insufficient keeps blocked=true
  const arPenStillBlocked = computeDamage({ base: 50, targetDef: 100, armorPenetration: 0.30 });
  assert.equal(arPenStillBlocked.amount, 0);
  assert.equal(arPenStillBlocked.blocked, true);

  // Zero pre-DEF damage (e.g. 0 base) is NOT marked blocked by DEF
  const zeroBase = computeDamage({ base: 0, targetDef: 100 });
  assert.equal(zeroBase.amount, 0);
  assert.equal(zeroBase.blocked, false);
});

test('armorPenetration reduces effective DEF proportionally (e.g. 30%)', () => {
  const res = computeDamage({ base: 100, targetDef: 100, armorPenetration: 0.30 });
  // effectiveDef = 100 * (1 - 0.30) = 70 => 100 - 70 = 30
  near(res.amount, 30, 1e-9, '30% armor penetration');

  const fullPen = computeDamage({ base: 100, targetDef: 500, armorPenetration: 1.0 });
  near(fullPen.amount, 100, 1e-9, '100% armor penetration');
});

test('isDot completely ignores DEF regardless of how large DEF is and is never blocked', () => {
  const dot = computeDamage({ base: 12.5, elementMult: 1.5, targetDef: 999999, isDot: true });
  near(dot.amount, 18.75, 1e-9, 'DoT ignores DEF');
  assert.equal(dot.blocked, false);
  const nonDot = computeDamage({ base: 12.5, elementMult: 1.5, targetDef: 999999, isDot: false });
  assert.equal(nonDot.amount, 0);
  assert.equal(nonDot.blocked, true);
});

test('Critical hits obey deterministic rand() and critChance 0 never crits', () => {
  // Crit lands: rand() < critChance
  const critHit = computeDamage({
    base: 100,
    targetDef: 40,
    critChance: 0.25,
    critDamage: 0.5,
    rand: () => 0.1,
  });
  assert.equal(critHit.isCrit, true);
  // preDef = 100 * 1.5 = 150; 150 - 40 = 110
  near(critHit.amount, 110, 1e-9, 'crit hit amount');

  // Non-crit: rand() >= critChance
  const normalHit = computeDamage({
    base: 100,
    targetDef: 40,
    critChance: 0.25,
    critDamage: 0.5,
    rand: () => 0.25,
  });
  assert.equal(normalHit.isCrit, false);
  near(normalHit.amount, 60, 1e-9, 'non-crit hit amount');

  // critChance = 0 never crits even when rand() returns 0
  const neverCrit = computeDamage({
    base: 100,
    targetDef: 0,
    critChance: 0,
    critDamage: 2.0,
    rand: () => 0,
  });
  assert.equal(neverCrit.isCrit, false);
  near(neverCrit.amount, 100, 1e-9, 'critChance=0 must never crit');
});

test('Multi-hit skill (20 hits × 65% ATK) applies DEF separately to every hit', () => {
  const atk = 100;
  const def = 50;
  const hits = 20;
  let totalMulti = 0;
  for (let i = 0; i < hits; i++) {
    totalMulti += computeDamage({ base: atk * 0.65, targetDef: def }).amount;
  }
  // Each hit: max(65 - 50, 0) = 15 => 20 * 15 = 300 (NOT 1300 - 50 = 1250)
  near(totalMulti, 300, 1e-9, '20-hit skill total with per-hit DEF');

  // When DEF >= 65, all 20 hits deal 0 even though total raw is 1300% ATK
  let blockedMulti = 0;
  for (let i = 0; i < hits; i++) {
    blockedMulti += computeDamage({ base: atk * 0.65, targetDef: 70 }).amount;
  }
  assert.equal(blockedMulti, 0);
});

test('Default new stats preserve existing results when monster DEF = 0', () => {
  const s1 = statsAtLevel(1);
  const s1WithZeroSources = statsAtLevel(1, { tree: EMPTY_STAT_MODIFIERS, equipment: EMPTY_STAT_MODIFIERS });
  assert.deepEqual(s1, s1WithZeroSources);
  assert.equal(s1.critChance, BASE_COMBAT_STATS.critChance);
  assert.equal(s1.critDamage, BASE_COMBAT_STATS.critDamage);
  assert.equal(s1.attackSpeed, BASE_COMBAT_STATS.attackSpeed);
  assert.equal(s1.castSpeed, BASE_COMBAT_STATS.castSpeed);
  assert.equal(s1.cooldownReduction, BASE_COMBAT_STATS.cooldownReduction);
  assert.equal(s1.armorPenetration, BASE_COMBAT_STATS.armorPenetration);
  assert.equal(s1.moveSpeedBonus, BASE_COMBAT_STATS.moveSpeedBonus);

  // Basic combo with default new stats vs DEF = 0 matches raw base * damageMult
  for (const atk of BASIC_COMBO) {
    const withNewStats = computeDamage({
      base: s1.atk * atk.damageMult,
      targetDef: 0,
      armorPenetration: s1.armorPenetration,
      critChance: s1.critChance,
      critDamage: s1.critDamage,
      rand: () => 0,
    });
    near(withNewStats.amount, s1.atk * atk.damageMult, 1e-9, `${atk.id} at DEF=0`);
    assert.equal(withNewStats.isCrit, false);
  }

  // Spell damage at DEF = 0 matches attack * tier-scaled damageMult
  near(spellDamage(SPELL_BOOK.hoa_cau, 0), s1.atk * spellDamageMultAtTier(SPELL_BOOK.hoa_cau, 1), 1e-9);
  near(
    computeSpellDamage(SPELL_BOOK.hoa_cau, s1.atk, {
      targetDef: 0,
      armorPenetration: s1.armorPenetration,
      critChance: s1.critChance,
      critDamage: s1.critDamage,
      rand: () => 0,
    }).amount,
    24,
    1e-9,
  );
});

test('Temporary legacyPercent model reproduces old DEF/(DEF+466+24*L) formula for QA comparison', () => {
  const level = 10;
  const def = 100;
  const legacy = computeDamage({ base: 200, targetDef: def, targetLevel: level, model: 'legacyPercent' });
  const expected = 200 * (1 - damageReduction(def, level));
  near(legacy.amount, expected, 1e-9, 'legacyPercent matches old formula');
});

test('Stat tree caps match GDD specification and cooldownReduction wires cleanly', () => {
  assert.deepEqual(STAT_TREE_CAPS, {
    critChance: 0.40,
    cooldownReduction: 0.30,
    castSpeed: 0.40,
    moveSpeedBonus: 0.20,
    attackSpeed: 0.30,
    armorPenetration: 0.30,
  });

  const baseCaster = new SpellCaster(['hoa_cau'], 100, 0);
  baseCaster.press(0);
  near(baseCaster.cooldownLeft(0), SPELL_BOOK.hoa_cau.cooldown, 1e-9, 'CDR=0 preserves cooldown');

  const cdrCaster = new SpellCaster(['hoa_cau'], 100, 0.30);
  cdrCaster.press(0);
  near(cdrCaster.cooldownLeft(0), SPELL_BOOK.hoa_cau.cooldown * 0.70, 1e-9, 'CDR=30% reduces cooldown');
});

test('Zero-damage, negative, and NaN inputs never crash or produce NaN/negative HP', () => {
  const nanRes = computeDamage({ base: Number.NaN, targetDef: Number.NaN, armorPenetration: Number.NaN });
  assert.equal(nanRes.amount, 0);
  assert.equal(nanRes.isCrit, false);

  const negRes = computeDamage({ base: -50, targetDef: -10 });
  assert.equal(negRes.amount, 0);

  const vitals = { hp: 100, maxHp: 100 };
  const r0 = applyDamage(vitals, 0);
  assert.deepEqual(r0, { damage: 0, hp: 100, killed: false });
  const rNan = applyDamage(vitals, Number.NaN);
  assert.deepEqual(rNan, { damage: 0, hp: 100, killed: false });
});

test('Damageable, attackerId helpers, and PvP path (disabled by default, opt-in when pvpEnabled)', () => {
  assert.equal(DEFAULT_PVP_ENABLED, false);
  assert.equal(isEnvironmentAttacker(ENVIRONMENT_ATTACKER_ID), true);
  assert.equal(isEnvironmentAttacker(null), true);
  assert.equal(isEnvironmentAttacker('player_1'), false);

  const p1 = new PlayerSim({ seed: 42, id: 'player_1', initialProgress: { level: 5, exp: 0 } });
  const p2 = new PlayerSim({ seed: 42, id: 'player_2', initialProgress: { level: 1, exp: 0 } });
  p1.spawnAt(0, 7, 0);
  p2.spawnAt(0, 8.6, Math.PI);
  // Align heights so both stand cleanly in melee vertical reach regardless of terrain slope
  p2.y = p1.y;

  // PlayerSim directly satisfies Damageable alongside NPC and monster shapes
  const npcDummy: Damageable = {
    id: 'npc_1',
    kind: 'npc',
    x: 0,
    y: p1.y,
    z: 8.6,
    radius: 0.38,
    height: 1.75,
    alive: true,
    defense: 0,
    reduction: 0,
    vitals: { hp: 100, maxHp: 100 },
  };
  const monsterDummy: Damageable = {
    id: 'mon_1',
    kind: 'monster',
    x: 0,
    y: p1.y,
    z: 8.6,
    radius: 0.6,
    height: 1.5,
    alive: true,
    defense: 10,
    reduction: 0,
    vitals: { hp: 120, maxHp: 120 },
  };

  // canAttackTarget rules
  assert.equal(canAttackTarget(p1.id, 'player', p1, true), false, 'never self-hit even when PvP is enabled');
  assert.equal(canAttackTarget(p1.id, 'player', p2), false, 'PvP is disabled by default');
  assert.equal(canAttackTarget(p1.id, 'player', p2, false), false, 'PvP disabled when false');
  assert.equal(canAttackTarget(p1.id, 'player', p2, true), true, 'PvP enabled when true');
  assert.equal(canAttackTarget(p1.id, 'player', npcDummy), true, 'player can hit NPC by default');
  assert.equal(canAttackTarget(p1.id, 'player', monsterDummy), true, 'player can hit monster by default');

  // Face +Z toward p2 (camYaw = PI => camFwd = (-sin(PI), -cos(PI)) = (0, +1))
  const idleFrame = (attackPressed = false): InputFrame => ({
    moveX: 0,
    moveZ: 0,
    sprint: false,
    jump: false,
    camYaw: Math.PI,
    camPitch: 0,
    attackPressed,
  });

  // 1) Default (pvpEnabled omitted/false): swinging at p2 produces zero hits on p2
  const hitsOff: string[] = [];
  for (let i = 0; i < 20; i++) {
    const evs = p1.step(idleFrame(i === 0), 1 / 60, { colliders: null, targets: [p1, p2] });
    for (const ev of evs) if (ev.type === 'attackHit') hitsOff.push(ev.hit.targetId);
  }
  assert.equal(hitsOff.length, 0, 'PvP off by default: p1 must not hit p2 or self');

  // Wait for swing to finish before testing PvP enabled
  for (let i = 0; i < 40; i++) {
    p1.step(idleFrame(false), 1 / 60, { colliders: null, targets: [p1, p2] });
  }
  p1.step({ ...idleFrame(false), attackReleased: true }, 1 / 60, { colliders: null, targets: [p1, p2] });

  // 2) PvP enabled: p1 hits p2 with attackerId = 'player_1', and applying hit reduces p2 HP
  const p2HpBefore = p2.vitals.hp;
  const pvpHits: Array<{ attackerId: string; targetId: string; damage: number; blocked: boolean }> = [];
  for (let i = 0; i < 25; i++) {
    const evs = p1.step(idleFrame(i === 0), 1 / 60, { colliders: null, targets: [p1, p2], pvpEnabled: true });
    for (const ev of evs) {
      if (ev.type === 'attackHit') {
        pvpHits.push({
          attackerId: ev.hit.attackerId,
          targetId: ev.hit.targetId,
          damage: ev.hit.damage,
          blocked: ev.hit.blocked,
        });
        if (ev.hit.targetId === p2.id) {
          p2.receiveHit(ev.hit.damage, ev.hit.dirX, ev.hit.dirZ, ev.hit.knockback, ev.hit.reaction, undefined, ev.hit.blocked);
        }
      }
    }
  }
  assert.equal(pvpHits.length, 1, 'PvP enabled: p1 hits p2 once (and never hits self)');
  assert.equal(pvpHits[0].attackerId, 'player_1');
  assert.equal(pvpHits[0].targetId, 'player_2');
  assert.ok(pvpHits[0].damage > 0 && !pvpHits[0].blocked, 'Lv5 p1 deals positive damage to Lv1 p2');
  assert.ok(p2.vitals.hp < p2HpBefore, 'p2 HP decreased after receiving PvP hit');
});

console.log(`\n${passed} tests passed`);
