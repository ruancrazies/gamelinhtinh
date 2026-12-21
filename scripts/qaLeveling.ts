import assert from 'node:assert/strict';
import { elementMultiplier, GAME_DATA, MONSTERS } from '../src/shared/gameData.ts';
import { BASIC_COMBO, computeDamage } from '../src/shared/combat.ts';
import { addExp, damageReduction, expLevelModifier, expToNext, levelUpRestore, MAX_LEVEL, monsterExpReward, monsterStatsAtLevel, scaleWeaponDamage, statsAtLevel, type PlayerProgress } from '../src/shared/leveling.ts';
import { parsePlayerProgress, serializePlayerProgress } from '../src/shared/playerProgress.ts';
import { SPELL_BOOK, SPELL_POWER, spellDamage, spellDamageAtAttack } from '../src/shared/spells.ts';

let passed = 0;
function test(name: string, fn: () => void): void { fn(); passed++; console.log(`  ok  ${name}`); }

console.log(`Leveling QA (${GAME_DATA.source})`);

test('Player stat and EXP curves match workbook acceptance rows', () => {
  const expected = [
    [1, 1000, 100, 24, 10, 100],
    [10, 3189, 214, 53, 21, 4467],
    [105, 73717, 2213, 791, 287, 216253],
    [1000, 4991205, 91928, 46015, 16079, 8912509],
  ];
  for (const [level, hp, mp, atk, def, exp] of expected) {
    const s = statsAtLevel(level);
    assert.deepEqual([s.maxHp, s.maxMp, s.atk, s.def, expToNext(level)], [hp, mp, atk, def, exp], `Level ${level}`);
  }
});

test('Damage reduction follows the workbook formula', () => {
  assert.ok(Math.abs(damageReduction(10, 1) - 0.02) < 1e-12);
  assert.ok(Math.abs(damageReduction(16079, 1000) - 0.3965717104) < 1e-9);
});

test('EXP level modifier remains neutral and level-up restoration is enabled', () => {
  assert.equal(expLevelModifier(1, 1000), 1.0);
  assert.equal(levelUpRestore, true);
});

test('Level 1 preserves weapon and spell baselines; both scale with ATK', () => {
  const baseWeapon = 26;
  assert.equal(scaleWeaponDamage(baseWeapon, 1), baseWeapon);
  assert.equal(SPELL_POWER, GAME_DATA.leveling.atk.base);
  const fireball = SPELL_BOOK.hoa_cau;
  assert.equal(spellDamageAtAttack(fireball, statsAtLevel(1).atk, 0), spellDamage(fireball, 0));
  assert.ok(scaleWeaponDamage(baseWeapon, 10) > baseWeapon);
  assert.ok(spellDamageAtAttack(fireball, statsAtLevel(10).atk, 0) > spellDamage(fireball, 0));
});

test('No player curve produces invalid or negative results from 1 to max level', () => {
  for (let level = 1; level <= MAX_LEVEL; level++) {
    const s = statsAtLevel(level);
    for (const n of [s.maxHp, s.maxMp, s.atk, s.def, s.damageReduction, expToNext(level)]) {
      assert.ok(Number.isFinite(n) && n >= 0, `Level ${level}: ${n}`);
    }
  }
});

test('Slime rewards apply level growth to tier EXP', () => {
  const slime = MONSTERS.get('slime');
  assert.ok(slime, 'slime species exists');
  assert.equal(monsterStatsAtLevel('slime', 1)?.maxHp, 96);
  assert.equal(monsterExpReward('slime', 1), 18);
  assert.equal(monsterExpReward('slime', 3), 21);
});

test('All supported monster species and level ranges produce valid values', () => {
  for (const m of GAME_DATA.monsters) {
    if (m.tier < 1 || m.tier > 8) {
      assert.equal(monsterStatsAtLevel(m.id, m.levelMin), null, `${m.id} unsupported tier`);
      continue;
    }
    for (const level of [m.levelMin, Math.floor((m.levelMin + m.levelMax) / 2), m.levelMax]) {
      const stats = monsterStatsAtLevel(m.id, level);
      assert.ok(stats, `${m.id} at ${level}`);
      for (const n of [stats.maxHp, stats.atk, stats.def, stats.exp]) assert.ok(Number.isFinite(n) && n >= 1, `${m.id} at ${level}: ${n}`);
    }
  }
});

test('Experience carries overflow across multiple levels', () => {
  const progress: PlayerProgress = { level: 1, exp: 0 };
  const result = addExp(progress, expToNext(1) + expToNext(2) + 5);
  assert.equal(progress.level, 3);
  assert.equal(progress.exp, 5);
  assert.deepEqual(result.levels, [2, 3]);
});

test('Experience stops at level 1000 and discards progress overflow', () => {
  const capped: PlayerProgress = { level: MAX_LEVEL - 1, exp: 0 };
  const final = addExp(capped, expToNext(MAX_LEVEL - 1) + 999);
  assert.equal(capped.level, MAX_LEVEL);
  assert.equal(capped.exp, 0);
  assert.equal(final.gainedLevels, 1);
  assert.equal(addExp(capped, 50).acceptedExp, 0);
});

test('Versioned progress save round-trips level EXP and lifetime Inventory EXP', () => {
  const progress: PlayerProgress = { level: 42, exp: expToNext(42) - 11 };
  const parsed = parsePlayerProgress(serializePlayerProgress(progress, 987654));
  assert.deepEqual(parsed, { version: 1, progress, lifetimeExp: 987654 });
});

test('Progress save rejects corrupt or missing fields and clamps out-of-range values', () => {
  assert.equal(parsePlayerProgress('not-json'), null);
  assert.equal(parsePlayerProgress('{"version":1,"level":4}'), null);
  assert.equal(parsePlayerProgress('{"version":8,"level":4,"exp":0}'), null);
  assert.equal(parsePlayerProgress('{"version":1,"level":"4","exp":0}'), null);
  assert.deepEqual(parsePlayerProgress('{"version":1,"level":5000,"exp":999999999,"lifetimeExp":-9}'), {
    version: 1,
    progress: { level: MAX_LEVEL, exp: 0 },
    lifetimeExp: 0,
  });
  assert.deepEqual(parsePlayerProgress('{"version":1,"level":-25,"exp":-10}'), {
    version: 1,
    progress: { level: 1, exp: 0 },
    lifetimeExp: 0,
  });
});

console.log('\nReference TTK: representative species per tier; monster level is clamped to the species range around player level.');
console.log('Level | Tier | Monster | Monster HP | Sword hits | Fireball casts | Monster hits to down player');
const referenceSpecies = new Map([[1, 'slime'], [2, 'ghoul'], [3, 'cockatrice'], [4, 'onryo']]);
for (const level of [1, 10, 30, 55]) {
  const tier = GAME_DATA.tiers.find((t) => level >= t.playerLevelMin && level <= t.playerLevelMax);
  assert.ok(tier, `no recommended tier for player level ${level}`);
  const speciesId = referenceSpecies.get(tier.tier);
  assert.ok(speciesId, `no reference species for tier ${tier.tier}`);
  const species = MONSTERS.get(speciesId);
  assert.ok(species, `missing reference species ${speciesId}`);
  const monsterLevel = Math.max(species.levelMin, Math.min(species.levelMax, level));
  const monster = monsterStatsAtLevel(speciesId, monsterLevel);
  assert.ok(monster, `invalid reference species stats for ${speciesId}`);
  const player = statsAtLevel(level);
  const swordDamage = BASIC_COMBO.map((attack) => computeDamage({
    base: scaleWeaponDamage(26, level) * attack.damageMult,
    targetDef: monster.def,
    reduction: species.reduction,
    elementMult: elementMultiplier(species, ''),
  }).amount);
  const cycleDamage = swordDamage.reduce((sum, d) => sum + d, 0);
  let swordHitsText = '∞';
  if (cycleDamage > 0) {
    let remaining = monster.maxHp;
    let swordHits = 0;
    while (remaining > 0) {
      for (const damage of swordDamage) {
        remaining -= damage;
        swordHits++;
        if (remaining <= 0) break;
      }
    }
    swordHitsText = String(swordHits);
  }
  const fireball = SPELL_BOOK.hoa_cau;
  const fireballDamage = spellDamageAtAttack(fireball, player.atk, monster.def, elementMultiplier(species, fireball.element), species.reduction);
  const fireballCastsText = fireballDamage > 0 ? String(Math.ceil(monster.maxHp / fireballDamage)) : '∞';
  const takenPerHit = computeDamage({ base: monster.atk, targetDef: player.def }).amount;
  const monsterHitsText = takenPerHit > 0 ? String(Math.ceil(player.maxHp / takenPerHit)) : '∞';
  console.log(`${level} | ${tier.tier} | ${species.nameVi} Lv.${monsterLevel} | ${monster.maxHp} | ${swordHitsText} | ${fireballCastsText} | ${monsterHitsText}`);
}

console.log(`\n${passed} tests passed.`);
