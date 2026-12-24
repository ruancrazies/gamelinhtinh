/** Read-only damage what-if table; this script never writes game data or workbook files. */
import { BASIC_COMBO, computeDamage } from '../src/combat.ts';
import { elementMultiplier, MONSTERS } from '../src/gameData.ts';
import { damageReduction, monsterStatsAtLevel, scaleWeaponDamage, statsAtLevel } from '../src/leveling.ts';
import { SPELL_BOOK, spellDamageAtAttack } from '../src/spells.ts';

const references = [[1, 'slime'], [10, 'slime'], [50, 'dire_wolf'], [180, 'ghoul'], [250, 'cockatrice'], [400, 'onryo']] as const;
const scenarios = [1, 2, 3, 5] as const;

console.log('Balance what-if (read-only): tier 1–3 standard damage scaled; tier 4 held at ×1.');
console.log('Level | Tier | Monster | HP | Sword hits | Fireball casts | Mob hits ×1 | ×2 | ×3 | ×5');

for (const [level, speciesId] of references) {
  const species = MONSTERS.get(speciesId);
  if (!species) throw new Error(`Missing reference species ${speciesId}`);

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
  const monsterHits = scenarios.map((scenario) => {
    const factor = species.tier <= 3 ? scenario : 1;
    const attack = Math.max(1, Math.round(monster.atk * factor));
    const damageTaken = attack * (1 - damageReduction(player.def, level));
    return Math.ceil(player.maxHp / damageTaken);
  });

  console.log(`${level} | ${species.tier} | ${species.nameVi} Lv.${monsterLevel} | ${monster.maxHp} | ${swordHits} | ${fireballCasts} | ${monsterHits.join(' | ')}`);
}
