/**
 * Read-only immunity & flat-DEF imbalance report across all monsters in data/game_data.json.
 * Always exits with code 0 (never breaks build); writes docs/DAMAGE_IMMUNITY_REPORT.md.
 * Run: npm run qa:immunity
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { BASIC_COMBO, computeDamage } from '../src/shared/combat.ts';
import { elementMultiplier, GAME_DATA, TIERS, type MonsterDef } from '../src/shared/gameData.ts';
import { monsterStatsAtLevel, statsAtLevel, TEMP_MONSTER_ATK_MULT, useTempMonsterTuning } from '../src/shared/leveling.ts';

interface PointEval {
  species: MonsterDef;
  level: number;
  playerAtk: number;
  playerDef: number;
  monsterHp: number;
  monsterAtk: number;
  monsterDef: number;
  physMult: number;
  speciesReduction: number;
  /** Damage of each hit in BASIC_COMBO (slash_1, slash_2, slash_3). */
  comboDamages: number[];
  /** Number of hits in BASIC_COMBO that deal 0 damage. */
  zeroComboHits: number;
  /** True when EVERY hit in BASIC_COMBO deals 0 damage (cannot kill with basic attacks). */
  allZero: boolean;
  /** Hits needed to kill the monster using repeating BASIC_COMBO, or null if impossible. */
  hitsToKill: number | null;
  /** Monster's average basic hit (1.0× ATK) against a same-level baseline player. */
  monsterDamageToPlayer: number;
  /** True when the monster's average hit deals 0 damage to a same-level baseline player. */
  monsterDealsZero: boolean;
}

function hitsToKillWithCombo(maxHp: number, comboDamages: readonly number[]): number | null {
  const cycleDamage = comboDamages.reduce((s, d) => s + d, 0);
  if (cycleDamage <= 0) return null;
  const fullCycles = Math.floor(maxHp / cycleDamage);
  let remaining = maxHp - fullCycles * cycleDamage;
  let hits = fullCycles * comboDamages.length;
  if (remaining <= 1e-12) {
    // Rewind trailing 0-damage hits if the kill actually happened earlier in the last cycle
    if (fullCycles > 0) {
      remaining = maxHp - (fullCycles - 1) * cycleDamage;
      hits = (fullCycles - 1) * comboDamages.length;
    } else {
      return 0;
    }
  }
  for (const d of comboDamages) {
    hits++;
    remaining -= d;
    if (remaining <= 1e-12) break;
  }
  return hits;
}

function evaluateMonsterAt(species: MonsterDef, level: number): PointEval | null {
  const monster = monsterStatsAtLevel(species.id, level);
  if (!monster) return null;
  const player = statsAtLevel(level);
  const physMult = elementMultiplier(species, '');
  const comboDamages = BASIC_COMBO.map((atk) =>
    computeDamage({
      base: player.atk * atk.damageMult,
      elementMult: physMult,
      targetDef: monster.def,
      armorPenetration: player.armorPenetration,
      critChance: player.critChance,
      critDamage: player.critDamage,
      reduction: species.reduction,
    }).amount,
  );
  const zeroComboHits = comboDamages.filter((d) => d <= 0).length;
  const allZero = zeroComboHits === comboDamages.length;
  const hitsToKill = hitsToKillWithCombo(monster.maxHp, comboDamages);
  const monsterDamageToPlayer = computeDamage({
    base: monster.atk,
    targetDef: player.def,
  }).amount;

  return {
    species,
    level,
    playerAtk: player.atk,
    playerDef: player.def,
    monsterHp: monster.maxHp,
    monsterAtk: monster.atk,
    monsterDef: monster.def,
    physMult,
    speciesReduction: species.reduction,
    comboDamages,
    zeroComboHits,
    allZero,
    hitsToKill,
    monsterDamageToPlayer,
    monsterDealsZero: monsterDamageToPlayer <= 0,
  };
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function fmtNum(n: number | null): string {
  if (n === null) return '—';
  return n.toLocaleString('en-US', { maximumFractionDigits: 1 });
}

const minEvals: PointEval[] = [];
const maxEvals: PointEval[] = [];
const skipped: MonsterDef[] = [];

for (const species of GAME_DATA.monsters) {
  const lo = evaluateMonsterAt(species, species.levelMin);
  const hi = evaluateMonsterAt(species, species.levelMax);
  if (!lo || !hi) {
    skipped.push(species);
    continue;
  }
  minEvals.push(lo);
  maxEvals.push(hi);
}

const totalMonsters = GAME_DATA.monsters.length;
const evaluatedCount = minEvals.length;

// Per-species aggregate counts (at min level, at max level, and at either endpoint)
const speciesAllZeroMin = minEvals.filter((e) => e.allZero).length;
const speciesAllZeroMax = maxEvals.filter((e) => e.allZero).length;
const speciesAllZeroEither = minEvals.filter((e, i) => e.allZero || maxEvals[i].allZero).length;
const speciesAnyZeroMin = minEvals.filter((e) => e.zeroComboHits > 0).length;
const speciesAnyZeroMax = maxEvals.filter((e) => e.zeroComboHits > 0).length;
const speciesAnyZeroEither = minEvals.filter((e, i) => e.zeroComboHits > 0 || maxEvals[i].zeroComboHits > 0).length;

const monsterZeroMin = minEvals.filter((e) => e.monsterDealsZero).length;
const monsterZeroMax = maxEvals.filter((e) => e.monsterDealsZero).length;
const monsterZeroEither = minEvals.filter((e, i) => e.monsterDealsZero || maxEvals[i].monsterDealsZero).length;

// Distribution by tier
const tierNumbers = [...new Set(minEvals.map((e) => e.species.tier))].sort((a, b) => a - b);
const tierRows = tierNumbers.map((tier) => {
  const title = TIERS.get(tier)?.title ?? '';
  const lo = minEvals.filter((e) => e.species.tier === tier);
  const hi = maxEvals.filter((e) => e.species.tier === tier);
  const loKillHits = lo.map((e) => e.hitsToKill).filter((h): h is number => h !== null);
  const hiKillHits = hi.map((e) => e.hitsToKill).filter((h): h is number => h !== null);
  const fmtHits = (arr: number[]) =>
    arr.length ? `${fmtNum(Math.min(...arr))} / ${fmtNum(median(arr))} / ${fmtNum(Math.max(...arr))}` : '∞';
  return (
    `| Bậc ${tier} (${title}) | ${lo.length} | ` +
    `${lo.filter((e) => e.allZero).length} (${lo.filter((e) => e.zeroComboHits > 0).length}) | ` +
    `${hi.filter((e) => e.allZero).length} (${hi.filter((e) => e.zeroComboHits > 0).length}) | ` +
    `${fmtHits(loKillHits)} | ${fmtHits(hiKillHits)} | ` +
    `${lo.filter((e) => e.monsterDealsZero).length} / ${hi.filter((e) => e.monsterDealsZero).length} |`
  );
});

// Detail table for all species that have ANY 0-damage hit on either side (or all species compactly)
const detailRows: string[] = [];
for (let i = 0; i < minEvals.length; i++) {
  const lo = minEvals[i];
  const hi = maxEvals[i];
  if (!lo.zeroComboHits && !hi.zeroComboHits && !lo.monsterDealsZero && !hi.monsterDealsZero) continue;
  const fmtCombo = (e: PointEval) => e.comboDamages.map((d) => (d === 0 ? '0' : d.toFixed(1))).join('/');
  detailRows.push(
    `| ${lo.species.nameVi} (\`${lo.species.id}\`) | ${lo.species.tier} | ` +
    `Lv.${lo.level}: ${fmtCombo(lo)} (${lo.hitsToKill === null ? '∞' : fmtNum(lo.hitsToKill)} đòn) | ` +
    `Lv.${hi.level}: ${fmtCombo(hi)} (${hi.hitsToKill === null ? '∞' : fmtNum(hi.hitsToKill)} đòn) | ` +
    `Lv.${lo.level}: ${lo.monsterDamageToPlayer === 0 ? '0' : lo.monsterDamageToPlayer.toFixed(1)} · ` +
    `Lv.${hi.level}: ${hi.monsterDamageToPlayer === 0 ? '0' : hi.monsterDamageToPlayer.toFixed(1)} |`,
  );
}

const runDate = new Date().toISOString().slice(0, 10);
const skippedNote = skipped.length
  ? skipped.map((m) => `\`${m.id}\` (${m.nameVi}, Bậc ${m.tier})`).join(', ')
  : 'không có';

const tempTuningNote = useTempMonsterTuning
  ? `Bật (\`TEMP_MONSTER_ATK_MULT\` tạm theo bậc 1–8: ${Object.entries(TEMP_MONSTER_ATK_MULT).map(([t, m]) => `B${t} ×${m}`).join(', ')})`
  : 'Tắt (dữ liệu gốc chưa nhân tạm)';

const markdown = [
  '# Báo cáo miễn nhiễm sát thương (Flat DEF vs dữ liệu hiện tại)',
  '',
  `- **Ngày chạy:** ${runDate}`,
  `- **Nguồn dữ liệu:** \`data/game_data.json\` (${GAME_DATA.source})`,
  `- **Công thức:** GDD Ch.4 (\`DAMAGE_MODEL = 'flatDef'\`, \`applyDefToMonsters = true\`, không có sàn sát thương).`,
  `- **Hệ số tăng sức mạnh quái tạm:** ${tempTuningNote}.`,
  `- **Giả định người chơi:** ATK & DEF nền theo \`statsAtLevel(level)\` ở đúng cấp của quái, **không có cây thuộc tính hay trang bị** (\`critChance = 0\`, \`armorPenetration = 0\`). Đánh thường dùng 3 đòn \`BASIC_COMBO\` (×1.0 / ×1.1 / ×1.9), gồm hệ số khắc/kháng vật lý và \`reduction\` loài.`,
  `- **Phạm vi:** ${evaluatedCount}/${totalMonsters} loài quái (Bậc 1–8) đánh giá tại cả \`levelMin\` và \`levelMax\`. Loài bỏ qua (ngoài bậc 1–8, chưa sinh trong game): ${skippedNote}.`,
  '',
  '## Tóm tắt nhanh',
  '',
  '| Chỉ tiêu | Tại `levelMin` | Tại `levelMax` | Tại ít nhất 1 trong 2 mốc |',
  '|---|---:|---:|---:|',
  `| Quái mà **cả 3 đòn** đánh thường gây 0 (không đánh nổi) | ${speciesAllZeroMin}/${evaluatedCount} | ${speciesAllZeroMax}/${evaluatedCount} | ${speciesAllZeroEither}/${evaluatedCount} |`,
  `| Quái có **ít nhất 1 đòn** trong chuỗi đánh thường gây 0 | ${speciesAnyZeroMin}/${evaluatedCount} | ${speciesAnyZeroMax}/${evaluatedCount} | ${speciesAnyZeroEither}/${evaluatedCount} |`,
  `| Quái có **đòn trung bình (1.0× ATK) gây 0** lên người chơi cùng cấp | ${monsterZeroMin}/${evaluatedCount} | ${monsterZeroMax}/${evaluatedCount} | ${monsterZeroEither}/${evaluatedCount} |`,
  '',
  '## Phân bố theo cấp bậc quái',
  '',
  '> Cột "0 cả 3 (≥1 đòn)" hiển thị: số loài bị 0 sát thương trên cả 3 đòn đánh thường, và trong ngoặc là số loài có ít nhất 1 đòn bị 0. Cột số đòn hạ quái hiển thị `min / trung vị / max` trong các loài hạ được.',
  '',
  '| Bậc | Số loài | 0 cả 3 (≥1 đòn) @Min | 0 cả 3 (≥1 đòn) @Max | Đòn hạ quái @Min (min/med/max) | Đòn hạ quái @Max (min/med/max) | Quái gây 0 lên người chơi (Min / Max) |',
  '|---|---:|---:|---:|---:|---:|---:|',
  ...tierRows,
  '',
  `## Chi tiết các loài có đòn 0 sát thương (${detailRows.length}/${evaluatedCount} loài)`,
  '',
  detailRows.length
    ? [
        '| Loài | Bậc | Đánh thường @Min (đòn 1/2/3 & tổng đòn hạ) | Đánh thường @Max (đòn 1/2/3 & tổng đòn hạ) | Đòn quái lên người chơi (Min · Max) |',
        '|---|---:|---|---|---|',
        ...detailRows,
      ].join('\n')
    : 'Không có loài nào có đòn 0 sát thương ở cả hai chiều.',
  '',
  '> Lưu ý: Báo cáo này chỉ dùng để đo độ lệch giữa công thức trừ DEF theo số mới và bảng số liệu cũ trước khi cân bằng lại; script luôn thoát mã 0.',
  '',
].join('\n');

const reportPath = path.resolve(process.cwd(), 'docs', 'DAMAGE_IMMUNITY_REPORT.md');
mkdirSync(path.dirname(reportPath), { recursive: true });
writeFileSync(reportPath, markdown, 'utf8');

console.log(`Immunity QA report (${runDate})`);
console.log(`  Evaluated: ${evaluatedCount}/${totalMonsters} monsters (skipped: ${skippedNote})`);
console.log(`  Player basic combo all-zero (cannot kill): min=${speciesAllZeroMin}, max=${speciesAllZeroMax}, either=${speciesAllZeroEither}`);
console.log(`  Player basic combo any-hit-zero:           min=${speciesAnyZeroMin}, max=${speciesAnyZeroMax}, either=${speciesAnyZeroEither}`);
console.log(`  Monster avg hit = 0 vs same-level player:  min=${monsterZeroMin}, max=${monsterZeroMax}, either=${monsterZeroEither}`);
console.log(`  Report written: ${path.relative(process.cwd(), reportPath)}`);
process.exit(0);
