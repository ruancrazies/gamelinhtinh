/** Read-only EXP farming simulation; only its Markdown report is written. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import path from 'node:path';
import { GAME_DATA } from '../src/shared/gameData.ts';
import { expLevelModifier, expToNext, monsterExpReward } from '../src/shared/leveling.ts';

type Cell = string | number | boolean | null;
type Grid = Map<number, Map<number, Cell>>;

interface ZipEntry {
  method: number;
  compressedSize: number;
  start: number;
}

function indexZip(buffer: Buffer): Map<string, ZipEntry> {
  let end = buffer.length - 22;
  while (end >= 0 && buffer.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error('Workbook is not a valid .xlsx archive.');
  const count = buffer.readUInt16LE(end + 10);
  let cursor = buffer.readUInt32LE(end + 16);
  const entries = new Map<string, ZipEntry>();
  for (let i = 0; i < count; i++) {
    const method = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const local = buffer.readUInt32LE(cursor + 42);
    const name = buffer.toString('utf8', cursor + 46, cursor + 46 + nameLength);
    const localNameLength = buffer.readUInt16LE(local + 26);
    const localExtraLength = buffer.readUInt16LE(local + 28);
    const start = local + 30 + localNameLength + localExtraLength;
    entries.set(name, { method, compressedSize, start });
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

function readZipText(buffer: Buffer, entries: Map<string, ZipEntry>, filename: string): string {
  const entry = entries.get(filename);
  if (!entry) return '';
  const data = buffer.subarray(entry.start, entry.start + entry.compressedSize);
  return (entry.method === 0 ? data : inflateRawSync(data)).toString('utf8');
}

const unescapeXml = (text: string): string => text
  .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
  .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
  .replace(/&apos;/g, "'").replace(/&amp;/g, '&');

const richText = (xml: string): string => [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)]
  .map((match) => unescapeXml(match[1])).join('');

function columnIndex(ref: string): number {
  let result = 0;
  for (const char of ref.replace(/\d+/g, '')) result = result * 26 + char.charCodeAt(0) - 64;
  return result;
}

function readWorkbookSheet(filename: string, requestedSheet: string): Grid {
  const buffer = readFileSync(filename);
  const entries = indexZip(buffer);
  const workbookXml = readZipText(buffer, entries, 'xl/workbook.xml');
  const relationshipsXml = readZipText(buffer, entries, 'xl/_rels/workbook.xml.rels');
  const sharedStringsXml = readZipText(buffer, entries, 'xl/sharedStrings.xml');
  const shared = [...sharedStringsXml.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => richText(m[1]));
  const relationships = new Map<string, string>();
  for (const match of relationshipsXml.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = /Id="([^"]+)"/.exec(match[0])?.[1];
    const target = /Target="([^"]+)"/.exec(match[0])?.[1];
    if (id && target) relationships.set(id, target.replace(/^\/?xl\//, '').replace(/^\//, ''));
  }

  const sheetMatch = [...workbookXml.matchAll(/<sheet\b[^>]*>/g)].find((match) =>
    unescapeXml(/name="([^"]+)"/.exec(match[0])?.[1] ?? '') === requestedSheet,
  );
  if (!sheetMatch) throw new Error(`Workbook is missing the "${requestedSheet}" sheet.`);
  const relId = /r:id="([^"]+)"/.exec(sheetMatch[0])?.[1];
  const target = relId ? relationships.get(relId) : undefined;
  if (!target) throw new Error(`Workbook has no worksheet relationship for "${requestedSheet}".`);
  const sheetPath = `xl/${target.replace(/^\/?xl\//, '').replace(/^\//, '')}`;
  const sheetXml = readZipText(buffer, entries, sheetPath);
  const grid: Grid = new Map();
  for (const cell of sheetXml.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const attrs = cell[1];
    const body = cell[2] ?? '';
    const ref = /\br="([A-Z]+\d+)"/.exec(attrs)?.[1];
    if (!ref) continue;
    const type = /\bt="([^"]+)"/.exec(attrs)?.[1] ?? 'n';
    const raw = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
    let value: Cell = null;
    if (type === 's' && raw !== undefined) value = shared[Number(raw)] ?? null;
    else if (type === 'inlineStr') value = richText(body);
    else if (type === 'str' && raw !== undefined) value = unescapeXml(raw);
    else if (type === 'b') value = raw === '1';
    else if (raw !== undefined && raw !== '') {
      const parsed = Number(raw);
      value = Number.isFinite(parsed) ? parsed : null;
    }
    const row = Number(ref.replace(/[A-Z]+/g, ''));
    if (!grid.has(row)) grid.set(row, new Map());
    grid.get(row)!.set(columnIndex(ref), value);
  }
  return grid;
}

function normalize(text: string): string {
  return text.normalize('NFC').trim().toLocaleLowerCase('vi-VN');
}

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

const workbookPath = path.resolve(process.cwd(), 'docs', GAME_DATA.source);
const curve = readWorkbookSheet(workbookPath, 'Đường Cong Chỉ Số');
const referenceHeader = [...curve].flatMap(([rowNumber, row]) => [...row].map(([column, value]) => ({ rowNumber, column, value })))
  .find(({ value }) => typeof value === 'string' && normalize(value).includes(normalize('Số quái cùng cấp để lên cấp')));
if (!referenceHeader) {
  const textCells = [...curve.values()].flatMap((row) => [...row.values()]).filter((value): value is string => typeof value === 'string');
  throw new Error(`Workbook is missing the "Số quái cùng cấp để lên cấp" column. Text cells include: ${textCells.slice(0, 40).join(' | ')}`);
}

const sheetKills = new Map<number, number>();
for (const [rowNumber, row] of curve) {
  const level = row.get(1);
  const value = row.get(referenceHeader.column);
  if (rowNumber > referenceHeader.rowNumber && typeof level === 'number' && typeof value === 'number' && value > 0) sheetKills.set(level, value);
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
    if (species.tier < 1 || species.tier > 8) continue;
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
for (let level = 1; level <= 500; level++) scan.set(level, bestFarm(level));

const reportLevels = [...Array.from({ length: 60 }, (_, index) => index + 1), 70, 85, 105, 125, 155, 185, 220, 260, 300, 400, 500];
const tableRows = reportLevels.map((level) => {
  const choice = scan.get(level) ?? null;
  const baseline = sheetKills.get(level);
  const delta = baseline && choice ? choice.killsToNext - baseline : null;
  const roundedDelta = delta === null ? null : Math.round(delta);
  const deltaText = roundedDelta === null ? '—' : roundedDelta === 0 ? '0' : `${roundedDelta > 0 ? '+' : ''}${formatNumber(roundedDelta)}`;
  const comparison = baseline && choice
    ? `${formatNumber(baseline)}; ${deltaText} (${(choice.killsToNext / baseline).toFixed(2)}×)`
    : baseline ? `${formatNumber(baseline)}; —` : '—';
  return `| ${level} | ${choice ? `${choice.monsterName} (${choice.monsterId})` : '—'} | ${choice ? choice.monsterLevel : '—'} | ${choice ? choice.expPerKill : '—'} | ${choice ? choice.killsToNext : '—'} | ${comparison} |`;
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
  `- Nguồn dữ liệu: \`${GAME_DATA.source}\` và \`data/game_data.json\`.`,
  `- Tốc độ farm: **${killsPerMinute} kill/phút — GIẢ ĐỊNH** (đổi bằng \`--kills-per-min\`).`,
  '- Cửa sổ farm: loài có khoảng level giao với [L−3, L+3]; chọn level cao nhất của loài không vượt L+3.',
  '- Chỉ dùng loài bậc 1–8 vì các bậc 9–10 hiện không được spawn trong game. EXP gồm tăng trưởng +8% mỗi level từ level thấp nhất của loài; hệ số chênh level hiện là 1.0.',
  '- So sánh sheet lấy giá trị số đã lưu trong ô Excel; ô trống hoặc công thức không có cached value được hiển thị là —.',
  '',
  '## Farm tối ưu tại các mốc',
  '',
  '| Player Lv | Loài farm tối ưu | Monster Lv | EXP/kill | Kill lên level kế | Sheet “Số quái cùng cấp” (chênh lệch) |',
  '|---:|---|---:|---:|---:|---:|',
  ...tableRows,
  '',
  '## Khoảng trống và tốc độ lên cấp',
  '',
  `- Không có loài farm phủ cửa sổ ở các level trong phạm vi 1–500: **${compressLevels(gapLevels)}**.`,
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
