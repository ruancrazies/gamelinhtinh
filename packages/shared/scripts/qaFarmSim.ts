/** Read-only EXP farming simulation; only its Markdown report is written. */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { GAME_DATA, MAX_SPAWN_TIER } from '../src/gameData.ts';
import { expLevelModifier, expToNext, MAX_LEVEL, monsterExpReward } from '../src/leveling.ts';

function parseArgument(name: string, fallback: string): string {
  const prefix = `${name}=`;
  const inline = process.argv.find((arg) => arg.startsWith(prefix));
  if (inline) return inline.slice(prefix.length);
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] ?? '' : fallback;
}

const killsPerMinute = Number(parseArgument('--kills-per-min', '4'));
if (!Number.isFinite(killsPerMinute) || killsPerMinute <= 0) {
  throw new Error('--kills-per-min must be a positive number.');
}

interface FarmChoice {
  monsterId: string;
  monsterName: string;
  monsterLevel: number;
  expPerKill: number;
  killsToNext: number;
}

function bestFarm(playerLevel: number): FarmChoice | null {
  const windowMin = Math.max(1, playerLevel - 3);
  const windowMax = playerLevel + 3;
  let best: FarmChoice | null = null;
  for (const species of GAME_DATA.monsters) {
    if (species.tier < 1 || species.tier > MAX_SPAWN_TIER) continue;
    if (species.levelMin > windowMax || species.levelMax < windowMin) continue;
    const monsterLevel = Math.min(species.levelMax, windowMax);
    if (monsterLevel < windowMin) continue;
    const reward = Math.floor(monsterExpReward(species.id, monsterLevel) * expLevelModifier(playerLevel, monsterLevel));
    if (reward < 1) continue;
    const candidate: FarmChoice = {
      monsterId: species.id,
      monsterName: species.nameVi,
      monsterLevel,
      expPerKill: reward,
      killsToNext: Math.ceil(expToNext(playerLevel) / reward),
    };
    if (!best || candidate.expPerKill > best.expPerKill) best = candidate;
  }
  return best;
}

function formatNumber(value: number): string {
  return Math.round(value).toLocaleString('vi-VN');
}

function compressLevels(levels: number[]): string {
  if (!levels.length) return 'không có';
  const ranges: Array<[number, number]> = [];
  for (const level of levels) {
    const last = ranges[ranges.length - 1];
    if (last && level === last[1] + 1) last[1] = level;
    else ranges.push([level, level]);
  }
  return ranges.map(([start, end]) => start === end ? String(start) : `${start}–${end}`).join(', ');
}

function levelsMatching(predicate: (row: FarmChoice | null) => boolean, rows: Map<number, FarmChoice | null>): string {
  return compressLevels([...rows].filter(([, row]) => predicate(row)).map(([level]) => level));
}

const scan = new Map<number, FarmChoice | null>();
for (let level = 1; level <= MAX_LEVEL; level++) scan.set(level, bestFarm(level));

const reportLevels = [...Array.from({ length: 60 }, (_, index) => index + 1), 70, 85, 105, 125, 155, 185, 220, 260, 300, 400, 500, 600, 700, 800, 900, 999];
const tableRows = reportLevels.map((level) => {
  const choice = scan.get(level) ?? null;
  return `| ${level} | ${choice ? `${choice.monsterName} (${choice.monsterId})` : '—'} | ${choice ? choice.monsterLevel : '—'} | ${choice ? choice.expPerKill : '—'} | ${choice ? choice.killsToNext : '—'} |`;
});

const gapLevels = [...scan].filter(([, choice]) => choice === null).map(([level]) => level);
const heavyGrind = levelsMatching((choice) => !!choice && choice.killsToNext > 150, scan);
const tooFast = levelsMatching((choice) => !!choice && choice.killsToNext < 3, scan);

const mismatchLines = GAME_DATA.monsters.flatMap((species) => {
  const tier = GAME_DATA.tiers.find((entry) => entry.tier === species.tier);
  if (!tier) return [`| ${species.nameVi} (${species.id}) | Bậc ${species.tier} | ${species.levelMin}–${species.levelMax} | không có khoảng level của bậc |`];
  if (species.levelMin < tier.levelMin || species.levelMax > tier.levelMax) {
    return [`| ${species.nameVi} (${species.id}) | Bậc ${species.tier} | ${species.levelMin}–${species.levelMax} | ${tier.levelMin}–${tier.levelMax} |`];
  }
  return [];
});

const cumulativeTargets = [10, 30, 55, 105];
const cumulativeLines = cumulativeTargets.map((target) => {
  let totalKills = 0;
  let gap: number | null = null;
  for (let level = 1; level < target; level++) {
    const choice = scan.get(level) ?? null;
    if (!choice) { gap = level; break; }
    totalKills += choice.killsToNext;
  }
  if (gap !== null) return `| Lv.${target} | không đạt được: thiếu quái tối ưu ở Lv.${gap} | — | — |`;
  return `| Lv.${target} | ${formatNumber(totalKills)} | ${(totalKills / killsPerMinute).toFixed(1)} | ${(totalKills / killsPerMinute / 60).toFixed(2)} |`;
});

const mismatchTable = mismatchLines.length
  ? ['| Loài | Bậc | Khoảng loài | Khoảng bậc |', '|---|---:|---:|---:|', ...mismatchLines].join('\n')
  : 'Không có loài nào lệch khoảng level của bậc.';

const markdown = [
  '# Farm EXP simulation',
  '',
  '- Nguồn dữ liệu: `data/game_data.json`.',
  `- Tốc độ farm: **${killsPerMinute} kill/phút — GIẢ ĐỊNH** (đổi bằng \`--kills-per-min\`).`,
  '- Cửa sổ farm: loài có khoảng level giao với [L−3, L+3]; chọn level cao nhất của loài không vượt L+3.',
  '- Chỉ dùng loài bậc 1–9 vì bậc 10 chưa được spawn trong game. EXP của quái tăng theo EXP cần để lên cấp; hệ số chênh level hiện là 1.0.',
  '',
  '## Farm tối ưu tại các mốc',
  '',
  '| Player Lv | Loài farm tối ưu | Monster Lv | EXP/kill | Kill lên level kế |',
  '|---:|---|---:|---:|---:|',
  ...tableRows,
  '',
  '## Khoảng trống và tốc độ lên cấp',
  '',
  `- Không có loài farm phủ cửa sổ ở các level trong phạm vi 1–${MAX_LEVEL}: **${compressLevels(gapLevels)}**.`,
  `- Tường grind (>150 kill/level): **${heavyGrind}**.`,
  `- Lên cấp quá nhanh (<3 kill/level): **${tooFast}**.`,
  '',
  '### Loài lệch khoảng level của bậc',
  '',
  mismatchTable,
  '',
  '## Kill cộng dồn và thời gian',
  '',
  '| Mốc | Kill cộng dồn | Phút ở tốc độ giả định | Giờ |',
  '|---|---:|---:|---:|',
  ...cumulativeLines,
  '',
  'Cộng dồn tính mỗi level L cần lên L+1, farm loài tối ưu của level đó; không tính hồi sinh, di chuyển, thời gian tìm quái hay loot.',
].join('\n');

console.log(markdown);
const reportPath = path.resolve(process.cwd(), 'docs', 'balance', 'qa-farm-sim.md');
mkdirSync(path.dirname(reportPath), { recursive: true });
writeFileSync(reportPath, `${markdown}\n`, 'utf8');
console.log(`\nMarkdown report written: ${path.relative(process.cwd(), reportPath)}`);
