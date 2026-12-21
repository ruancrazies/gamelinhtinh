/** Read-only combat curve report; no source data or balancing values are modified. */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { BASIC_COMBO, computeDamage } from '../src/shared/combat.ts';
import { elementMultiplier, GAME_DATA } from '../src/shared/gameData.ts';
import { LEVELING, damageReduction, monsterStatsAtLevel, scaleWeaponDamage, statsAtLevel } from '../src/shared/leveling.ts';

function parseTargets(): number[] {
  const inline = process.argv.find((arg) => arg.startsWith('--targets='));
  const index = process.argv.indexOf('--targets');
  const raw = inline ? inline.slice('--targets='.length) : index >= 0 ? process.argv[index + 1] ?? '' : '';
  const values = raw ? raw.split(',').map((value) => Number(value.trim())) : [40, 30, 22, 16, 12, 10, 8, 6];
  if (values.length !== 8 || values.some((value) => !Number.isFinite(value) || value < 1)) {
    throw new Error('--targets must contain 8 positive numbers, e.g. 40,30,22,16,12,10,8,6.');
  }
  return values;
}

const targets = parseTargets();
const tiers = GAME_DATA.tiers.filter((tier) => tier.tier >= 1 && tier.tier <= 8).sort((a, b) => a.tier - b.tier);
const results = tiers.map((tier, index) => {
  const validSpecies = GAME_DATA.monsters.filter((species) =>
    species.tier === tier.tier && species.levelMin >= tier.levelMin && species.levelMax <= tier.levelMax,
  );
  if (!validSpecies.length) throw new Error(`Tier ${tier.tier} has no species fully inside its monster-level range.`);
  const tierMidpoint = (tier.levelMin + tier.levelMax) / 2;
  const species = validSpecies.reduce((best, candidate) => {
    const candidateMid = (candidate.levelMin + candidate.levelMax) / 2;
    const bestMid = (best.levelMin + best.levelMax) / 2;
    return Math.abs(candidateMid - tierMidpoint) < Math.abs(bestMid - tierMidpoint) ? candidate : best;
  });
  const monsterLevel = Math.round((species.levelMin + species.levelMax) / 2);
  const playerLevel = Math.round((tier.playerLevelMin + tier.playerLevelMax) / 2);
  const player = statsAtLevel(playerLevel);
  const monster = monsterStatsAtLevel(species.id, monsterLevel);
  if (!monster) throw new Error(`Could not calculate ${species.id} at level ${monsterLevel}.`);

  const swordHitsDamage = BASIC_COMBO.map((attack) => computeDamage({
    base: scaleWeaponDamage(26, playerLevel) * attack.damageMult,
    reduction: species.reduction,
    elementMult: elementMultiplier(species, ''),
    model: 'legacyPercent',
  }).amount);
  let hpLeft = monster.maxHp;
  let swordHits = 0;
  const cycleDmg = swordHitsDamage.reduce((s, d) => s + d, 0);
  if (cycleDmg > 0) {
    while (hpLeft > 0) {
      for (const damage of swordHitsDamage) {
        hpLeft -= damage;
        swordHits++;
        if (hpLeft <= 0) break;
      }
    }
  }

  const currentDamagePerHit = monster.atk * (1 - damageReduction(player.def, playerLevel));
  const currentMonsterHits = Math.ceil(player.maxHp / currentDamagePerHit);
  const target = targets[index];
  const speciesLevelGrowth = 1 + LEVELING.monsterGrowth.atk * (monsterLevel - species.levelMin);
  const requiredBaseDamage = player.maxHp / target / (1 - player.damageReduction) / species.damageMult / speciesLevelGrowth;
  const proposedBaseDamage = Math.max(1, Math.ceil(requiredBaseDamage));
  const proposedAttack = Math.max(1, Math.round(proposedBaseDamage * species.damageMult * speciesLevelGrowth));
  const proposedHits = Math.ceil(player.maxHp / (proposedAttack * (1 - player.damageReduction)));

  return {
    tier: tier.tier,
    title: tier.title,
    species: species.nameVi,
    speciesId: species.id,
    playerLevel,
    monsterLevel,
    monsterHp: monster.maxHp,
    swordHits,
    currentMonsterHits,
    ratio: currentMonsterHits / swordHits,
    target,
    currentBaseDamage: tier.damage,
    proposedBaseDamage,
    factor: proposedBaseDamage / tier.damage,
    proposedHits,
  };
});

const nonIncreasing = results.filter((row, index) => index > 0 && row.proposedBaseDamage <= results[index - 1].proposedBaseDamage);
const warning = nonIncreasing.length
  ? `WARNING: đề xuất không tăng dần tại bậc ${nonIncreasing.map((row) => row.tier).join(', ')}.`
  : 'Không có cảnh báo: Sát thương chuẩn đề xuất tăng dần qua cả 8 bậc.';

const lines = results.map((row) =>
  `| ${row.tier} ${row.title} | ${row.playerLevel} | ${row.species} (${row.speciesId}) Lv.${row.monsterLevel} | ${row.monsterHp.toLocaleString('vi-VN')} | ${row.swordHits} | ${row.currentMonsterHits} | ${row.ratio.toFixed(3)}× | ${row.target} | ${row.proposedBaseDamage.toLocaleString('vi-VN')} | ${row.factor.toFixed(2)}× | ${row.proposedHits} |`,
);

const markdown = [
  '# Monster damage curve report',
  '',
  '- Read-only calculation from `data/game_data.json`; no workbook or JSON is written.',
  '- Representative species: among species fully inside each tier monster-level range, choose the one whose level-range midpoint is closest to the tier-range midpoint; ties keep data order. Monster level is the rounded species midpoint.',
  '- Sword count repeats the current three-hit combo and includes species reduction/physical resistance. Monster attacks use scaled ATK and player DEF reduction.',
  `- Target list: **${targets.join(', ')} attacks** for tiers 1–8. Defaults are starting values only and are adjustable with \`--targets\`.`,
  '- These estimates do not count dodge, healing, or monster groups.',
  '',
  '| Bậc | Player Lv | Quái tham chiếu | HP quái | Nhát kiếm | Đòn quái hiện tại | Tỷ lệ đòn quái/nhát kiếm | Mục tiêu | Sát thương chuẩn đề xuất | Hệ số hiện tại | Đòn sau đề xuất |',
  '|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|',
  ...lines,
  '',
  `**${warning}**`,
  '',
  'Sát thương đề xuất là giá trị nguyên nhỏ nhất theo công thức hiện hành để số đòn quái không vượt mục tiêu; phép tính làm tròn ATK loài như runtime.',
].join('\n');

console.log(markdown);
const reportPath = path.resolve(process.cwd(), 'docs', 'balance', 'qa-balance-curve.md');
mkdirSync(path.dirname(reportPath), { recursive: true });
writeFileSync(reportPath, `${markdown}\n`, 'utf8');
console.log(`\nMarkdown report written: ${path.relative(process.cwd(), reportPath)}`);
