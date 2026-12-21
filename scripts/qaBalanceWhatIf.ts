/** Read-only damage what-if table; this script never writes game data or workbook files. */
import { BASIC_COMBO, computeDamage } from '../src/shared/combat.ts';
import { elementMultiplier, GAME_DATA, MONSTERS } from '../src/shared/gameData.ts';
import { damageReduction, monsterStatsAtLevel, scaleWeaponDamage, statsAtLevel } from '../src/shared/leveling.ts';
import { SPELL_BOOK, spellDamageAtAttack } from '../src/shared/spells.ts';

const referenceSpecies = new Map([[1, 'slime'], [2, 'ghoul'], [3, 'cockatrice'], [4, 'onryo']]);
const scenarios = [1, 2, 3, 5] as const;

console.log('Balance what-if (read-only): tier 1–3 standard damage scaled; tier 4 held at ×1.');
console.log('Level | Tier | Monster | HP | Sword hits | Fireball casts | Mob hits ×1 | ×2 | ×3 | ×5');

for (const level of [1, 10, 30, 55]) {
  const tier = GAME_DATA.tiers.find((row) => level >= row.playerLevelMin && level <= row.playerLevelMax);
  if (!tier) throw new Error(`No recommended tier for player level ${level}`);
  const speciesId = referenceSpecies.get(tier.tier);
  const species = speciesId ? MONSTERS.get(speciesId) : undefined;
  if (!species) throw new Error(`Missing reference species for tier ${tier.tier}`);

  const monsterLevel = Math.max(species.levelMin, Math.min(species.levelMax, level));
  const monster = monsterStatsAtLevel(species.id, monsterLevel);
  if (!monster) throw new Error(`Invalid reference stats for ${species.id} Lv.${monsterLevel}`);

  const player = statsAtLevel(level);
  const swordDamage = BASIC_COMBO.map((attack) => computeDamage({
    base: scaleWeaponDamage(26, level) * attack.damageMult,
    reduction: species.reduction,
    elementMult: elementMultiplier(species, ''),
    model: 'legacyPercent',
  }).amount);
  let remainingHp = monster.maxHp;
  let swordHits = 0;
  const cycleDmg = swordDamage.reduce((s, d) => s + d, 0);
  if (cycleDmg > 0) {
    while (remainingHp > 0) {
      for (const damage of swordDamage) {
        remainingHp -= damage;
        swordHits++;
        if (remainingHp <= 0) break;
      }
    }
  }

  const fireball = SPELL_BOOK.hoa_cau;
  const fireballDamage = spellDamageAtAttack(
    fireball,
    player.atk,
    0,
    elementMultiplier(species, fireball.element),
    species.reduction,
  );
  const fireballCasts = Math.ceil(monster.maxHp / fireballDamage);
  const delta = monsterLevel - species.levelMin;
  const monsterHits = scenarios.map((scenario) => {
    const factor = tier.tier <= 3 ? scenario : 1;
    const attack = Math.max(1, Math.round(
      tier.damage * factor * species.damageMult * (1 + GAME_DATA.leveling.monsterGrowth.atk * delta),
    ));
    const damageTaken = attack * (1 - damageReduction(player.def, level));
    return Math.ceil(player.maxHp / damageTaken);
  });

  console.log(`${level} | ${tier.tier} | ${species.nameVi} Lv.${monsterLevel} | ${monster.maxHp} | ${swordHits} | ${fireballCasts} | ${monsterHits.join(' | ')}`);
}
