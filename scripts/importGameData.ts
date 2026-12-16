/**
 * Imports the designer workbook (data/du_lieu_game_mau.xlsx) into data/game_data.json, which the game reads.
 *
 *   npm run import:data                 (default workbook)
 *   npm run import:data -- path/to.xlsx
 *
 * Columns are found by their header text (row 3), so inserting or reordering columns in Excel is fine.
 * Formula columns ("tự tính") are ignored: the game recomputes them from the raw inputs.
 * Problems in the data (unknown IDs, missing numbers) are printed as warnings; the import still succeeds
 * so a half-finished sheet never blocks the game.
 *
 * No dependencies: .xlsx is a zip of XML files, read here with node:zlib.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import path from 'node:path';
import type {
  DropEntry,
  GameData,
  ItemDef,
  MonsterDef,
  MonsterSkillDef,
  RegionTierRange,
  SpawnEntry,
  TierDef,
} from '../src/shared/gameData.ts';

const SRC = process.argv[2] ?? 'docs/du_lieu_game_gamelinhtinh_hoan_thien.xlsx';
const OUT = 'data/game_data.json';

// ------------------------------------------------------------------------------------------ zip + xml
function unzip(buf: Buffer): Map<string, Buffer> {
  let eocd = buf.length - 22;
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  if (eocd < 0) throw new Error('Không phải file .xlsx hợp lệ (không tìm thấy mục lục zip).');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const files = new Map<string, Buffer>();
  for (let i = 0; i < count; i++) {
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    const lNameLen = buf.readUInt16LE(local + 26);
    const lExtraLen = buf.readUInt16LE(local + 28);
    const start = local + 30 + lNameLen + lExtraLen;
    const raw = buf.subarray(start, start + csize);
    files.set(name, method === 0 ? Buffer.from(raw) : inflateRawSync(raw));
    p += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

const unescapeXml = (s: string): string =>
  s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');

/** Text of all <t> runs inside an element (handles rich text). */
const runsText = (xml: string): string => [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => unescapeXml(m[1])).join('');

type Cell = string | number | boolean | null;
type Grid = Map<number, Map<number, Cell>>; // row -> col -> value

function colIndex(ref: string): number {
  let n = 0;
  for (const ch of ref.replace(/\d+/g, '')) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}

function readWorkbook(file: string): Map<string, Grid> {
  const files = unzip(readFileSync(file));
  const text = (name: string) => files.get(name)?.toString('utf8') ?? '';
  const shared = [...text('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => runsText(m[1]));
  const rels = new Map<string, string>();
  for (const m of text('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\b[^>]*>/g)) {
    const id = /Id="([^"]+)"/.exec(m[0])?.[1];
    const target = /Target="([^"]+)"/.exec(m[0])?.[1];
    if (id && target) rels.set(id, target.replace(/^\/?xl\//, '').replace(/^\//, ''));
  }
  const sheets = new Map<string, Grid>();
  for (const m of text('xl/workbook.xml').matchAll(/<sheet\b[^>]*>/g)) {
    const name = unescapeXml(/name="([^"]+)"/.exec(m[0])![1]);
    const rid = /r:id="([^"]+)"/.exec(m[0])![1];
    const xml = text('xl/' + rels.get(rid)!);
    const grid: Grid = new Map();
    for (const c of xml.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = c[1];
      const body = c[2] ?? '';
      const ref = /\br="([A-Z]+\d+)"/.exec(attrs)?.[1];
      if (!ref) continue;
      const type = /\bt="([^"]+)"/.exec(attrs)?.[1] ?? 'n';
      const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
      let value: Cell = null;
      if (type === 's' && v !== undefined) value = shared[Number(v)] ?? null;
      else if (type === 'inlineStr') value = runsText(body);
      else if (type === 'str') value = v !== undefined ? unescapeXml(v) : null; // formula with cached text
      else if (type === 'b') value = v === '1';
      else if (v !== undefined) value = Number(v);
      if (/<f[\s>]/.test(body)) continue; // formula cell: computed by the game instead
      const row = Number(ref.replace(/[A-Z]+/g, ''));
      if (!grid.has(row)) grid.set(row, new Map());
      grid.get(row)!.set(colIndex(ref), value);
    }
    sheets.set(name, grid);
  }
  return sheets;
}

// ------------------------------------------------------------------------------------------ rows by header
const warnings: string[] = [];
const warn = (msg: string) => warnings.push(msg);
const norm = (s: string) => s.normalize('NFC').trim().toLowerCase();

/** Rows of a sheet as objects keyed by header (row 3). Empty rows are skipped. */
function rows(book: Map<string, Grid>, sheet: string, required: string[]): Array<Record<string, Cell>> {
  const grid = book.get(sheet);
  if (!grid) {
    warn(`Không có sheet "${sheet}"`);
    return [];
  }
  const header = grid.get(3) ?? new Map();
  const cols = new Map<string, number>();
  for (const [c, v] of header) if (typeof v === 'string') cols.set(norm(v), c);
  for (const r of required) if (!cols.has(norm(r))) warn(`Sheet "${sheet}" thiếu cột "${r}"`);
  const out: Array<Record<string, Cell>> = [];
  const last = Math.max(0, ...grid.keys());
  for (let r = 4; r <= last; r++) {
    const row = grid.get(r);
    if (!row) continue;
    const obj: Record<string, Cell> = { __row: r };
    let any = false;
    for (const [name, c] of cols) {
      const v = row.get(c) ?? null;
      obj[name] = typeof v === 'string' ? v.trim() : v;
      if (v !== null && v !== '') any = true;
    }
    if (any) out.push(obj);
  }
  return out;
}

const str = (r: Record<string, Cell>, k: string): string => {
  const v = r[norm(k)];
  return v === null || v === undefined ? '' : String(v).trim();
};
function num(r: Record<string, Cell>, k: string, fallback: number, where: string): number {
  const v = r[norm(k)];
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v.replace(',', '.').replace(/[^\d.\-]/g, ''));
    if (Number.isFinite(n) && /\d/.test(v)) return n;
  }
  if (v !== null && v !== undefined && v !== '') warn(`${where}: "${k}" = "${v}" không phải số, dùng ${fallback}`);
  return fallback;
}
const list = (s: string): string[] => s.split(/[,;]/).map((x) => x.trim()).filter(Boolean);

// ------------------------------------------------------------------------------------------ build
const book = readWorkbook(SRC);

function cell(sheet: string, address: string): Cell {
  const grid = book.get(sheet);
  const row = Number(address.replace(/[A-Z]+/g, ''));
  return grid?.get(row)?.get(colIndex(address)) ?? null;
}
function cellNumber(sheet: string, address: string): number {
  const value = cell(sheet, address);
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Number(value.trim().replace(',', '.'));
    if (Number.isFinite(parsed)) return parsed;
  }
  throw new Error(`Thiếu tham số số tại sheet "${sheet}" ô ${address}.`);
}
function percentAt(sheet: string, address: string): number {
  const value = cell(sheet, address);
  const match = typeof value === 'string' ? /([+-]?\d+(?:[.,]\d+)?)\s*%/.exec(value) : null;
  if (!match) throw new Error(`Không đọc được phần trăm tại sheet "${sheet}" ô ${address}.`);
  return Number(match[1].replace(',', '.')) / 100;
}
function levelRange(r: Record<string, Cell>, key: string, where: string): [number, number] {
  const value = str(r, key);
  const match = /^(\d+)\s*[–—-]\s*(\d+)$/.exec(value);
  if (!match) {
    warn(`${where}: khoảng Level "${key}" không hợp lệ: "${value}"`);
    return [0, 0];
  }
  return [Number(match[1]), Number(match[2])];
}
const curve = (row: number) => ({
  base: cellNumber('Đường Cong Chỉ Số', `B${row}`),
  linear: cellNumber('Đường Cong Chỉ Số', `C${row}`),
  quadratic: cellNumber('Đường Cong Chỉ Số', `D${row}`),
});
const levelCells = book.get('Đường Cong Chỉ Số');
if (!levelCells) throw new Error('Workbook thiếu sheet "Đường Cong Chỉ Số".');
const maxLevel = Math.max(...[...levelCells.values()].map((r) => r.get(1)).filter((v): v is number => typeof v === 'number'));
const reductionFormula = String(cell('Đường Cong Chỉ Số', 'E9') ?? '');
const reductionMatch = /DEF\s*\/\s*\(\s*DEF\s*\+\s*(\d+(?:\.\d+)?)\s*\+\s*(\d+(?:\.\d+)?)\s*\*\s*L/i.exec(reductionFormula);
if (!reductionMatch) throw new Error('Không đọc được công thức giảm sát thương từ ô E9.');
const leveling: GameData['leveling'] = {
  maxLevel,
  hp: curve(6), mp: curve(7), atk: curve(8), def: curve(9),
  exp: { base: cellNumber('Đường Cong Chỉ Số', 'B10'), exponent: cellNumber('Đường Cong Chỉ Số', 'C10') },
  monsterGrowth: {
    hp: percentAt('Đường Cong Chỉ Số', 'H5'), atk: percentAt('Đường Cong Chỉ Số', 'H6'),
    def: percentAt('Đường Cong Chỉ Số', 'H7'), exp: percentAt('Đường Cong Chỉ Số', 'H8'),
  },
  damageReduction: { flat: Number(reductionMatch[1]), levelFactor: Number(reductionMatch[2]) },
};
if (!Number.isFinite(maxLevel) || maxLevel < 1) throw new Error('Không xác định được level tối đa từ bảng mốc.');

const tiers: TierDef[] = rows(book, 'Cấp Bậc', ['Cấp bậc', 'Máu chuẩn', 'Sát thương chuẩn', 'DEF chuẩn', 'EXP chuẩn', 'Cấp người chơi phù hợp', 'Khoảng Level quái']).map((r) => {
  const where = `Cấp Bậc dòng ${r.__row}`;
  const [levelMin, levelMax] = levelRange(r, 'Khoảng Level quái', where);
  const [playerLevelMin, playerLevelMax] = levelRange(r, 'Cấp người chơi phù hợp', where);
  return {
    tier: num(r, 'Cấp bậc', 0, where),
    title: str(r, 'Danh hiệu'),
    hp: num(r, 'Máu chuẩn', 0, where),
    damage: num(r, 'Sát thương chuẩn', 0, where),
    def: num(r, 'DEF chuẩn', 0, where),
    exp: num(r, 'EXP chuẩn', 0, where),
    levelMin, levelMax, playerLevelMin, playerLevelMax,
  };
});
for (const t of tiers) if (!t.hp || !t.damage) warn(`Cấp ${t.tier} chưa có máu hoặc sát thương chuẩn`);

const regions: RegionTierRange[] = rows(book, 'Vùng Đất', ['Mã vùng', 'Cấp quái thấp nhất', 'Cấp quái cao nhất']).map((r) => ({
  region: str(r, 'Mã vùng'),
  name: str(r, 'Tên vùng'),
  minTier: num(r, 'Cấp quái thấp nhất', 1, `Vùng Đất dòng ${r.__row}`),
  maxTier: num(r, 'Cấp quái cao nhất', 9, `Vùng Đất dòng ${r.__row}`),
}));

const monsters: MonsterDef[] = [];
for (const r of rows(book, 'Quái Vật', ['ID', 'Tên', 'Cấp Bậc', 'Hệ số Máu', 'Hệ số Sát thương', 'Level thấp nhất', 'Level cao nhất'])) {
  const id = str(r, 'ID');
  const where = `Quái Vật dòng ${r.__row} (${id || str(r, 'Tên')})`;
  if (!id || id.startsWith('vd_')) {
    // A row with only a tier filled in is a placeholder for a monster not designed yet: skip it quietly.
    if (!id && str(r, 'Tên')) warn(`${where}: thiếu ID, bỏ qua`);
    continue;
  }
  const monster: MonsterDef = {
    id,
    name: str(r, 'Tên'),
    nameVi: str(r, 'Tên tiếng Việt') || str(r, 'Tên'),
    tier: num(r, 'Cấp Bậc', 1, where),
    levelMin: num(r, 'Level thấp nhất', 0, where),
    levelMax: num(r, 'Level cao nhất', 0, where),
    category: str(r, 'Chủng Loại'),
    magicType: str(r, 'Loại ma pháp'),
    element: str(r, 'Hệ'),
    regions: list(str(r, 'Vùng xuất hiện')),
    behavior: str(r, 'Hành vi') || 'Hung hăng',
    activeTime: str(r, 'Ngày/Đêm') || 'Cả hai',
    height: num(r, 'Chiều cao (m)', 1.5, where),
    hpMult: num(r, 'Hệ số Máu', 1, where),
    damageMult: num(r, 'Hệ số Sát thương', 1, where),
    reduction: num(r, 'Giảm sát thương', 0, where),
    speed: num(r, 'Tốc độ (m/s)', 4, where),
    detectRange: num(r, 'Tầm phát hiện (m)', 20, where),
    resist: list(str(r, 'Kháng')),
    weak: list(str(r, 'Yếu')),
    skills: list(str(r, 'Kỹ năng (ID)')),
    dropTable: str(r, 'Bảng rơi đồ (ID)'),
    respawnSeconds: num(r, 'Hồi sinh (giây)', 120, where),
    description: str(r, 'Mô tả'),
  };
  if (monster.levelMin < 1 || monster.levelMax < monster.levelMin) warn(`${where}: khoảng level không hợp lệ`);
  monsters.push(monster);
}

const skills: MonsterSkillDef[] = [];
for (const r of rows(book, 'Kỹ Năng Quái', ['ID', 'Dạng', 'Hệ số sát thương'])) {
  const id = str(r, 'ID');
  if (!id || id.startsWith('vd_')) continue;
  const where = `Kỹ Năng Quái dòng ${r.__row} (${id})`;
  skills.push({
    id,
    name: str(r, 'Tên'),
    kind: str(r, 'Dạng'),
    element: str(r, 'Hệ'),
    damageMult: num(r, 'Hệ số sát thương', 1, where),
    range: num(r, 'Tầm (m)', 0, where),
    area: str(r, 'Góc (độ) / Bán kính (m)'),
    windup: num(r, 'Thời gian vung (giây)', 0.6, where),
    cooldown: num(r, 'Hồi chiêu (giây)', 3, where),
    reaction: str(r, 'Phản ứng gây ra') || 'Khựng',
    knockback: num(r, 'Đẩy lùi (m/s)', 0, where),
    effect: str(r, 'Hiệu ứng'),
    effectSeconds: num(r, 'Thời gian hiệu ứng (giây)', 0, where),
    counter: str(r, 'Cách phản công'),
    description: str(r, 'Mô tả'),
  });
}

const items: ItemDef[] = [];
for (const r of rows(book, 'Vật Phẩm', ['ID', 'Tên'])) {
  const id = str(r, 'ID');
  if (!id || id.startsWith('vd_')) continue;
  const where = `Vật Phẩm dòng ${r.__row} (${id})`;
  items.push({
    id,
    name: str(r, 'Tên'),
    type: str(r, 'Loại'),
    rarity: str(r, 'Độ hiếm') || 'Thường',
    maxStack: Math.max(1, num(r, 'Xếp chồng tối đa', 99, where)),
    price: num(r, 'Giá bán', 0, where),
    dropsOnDeath: norm(str(r, 'Rơi khi chết?')) !== 'không',
    description: str(r, 'Mô tả'),
  });
}

const drops: DropEntry[] = [];
for (const r of rows(book, 'Bảng Rơi Đồ', ['ID bảng', 'ID vật phẩm', 'Tỉ lệ'])) {
  const table = str(r, 'ID bảng');
  if (!table || table.startsWith('vd_')) continue;
  const where = `Bảng Rơi Đồ dòng ${r.__row}`;
  let rate = num(r, 'Tỉ lệ', 0, where);
  if (rate > 1) rate /= 100; // "25" typed as a percent
  const min = num(r, 'Số lượng tối thiểu', 1, where);
  drops.push({ table, item: str(r, 'ID vật phẩm'), rate, min, max: Math.max(min, num(r, 'Số lượng tối đa', min, where)), condition: str(r, 'Điều kiện') });
}

// Some workbook versions intentionally leave item/drop tabs blank. Preserve the last imported
// definitions until those tabs contain real rows so inventory and monster loot keep working.
let previousData: Partial<GameData> = {};
try {
  previousData = JSON.parse(readFileSync(OUT, 'utf8')) as Partial<GameData>;
} catch {
  // First import: there is no previous generated dataset to retain.
}
const resolvedItems = items.length > 0 ? items : previousData.items ?? [];
const resolvedDrops = drops.length > 0 ? drops : previousData.drops ?? [];

const spawns: SpawnEntry[] = [];
for (const r of rows(book, 'Sinh Quái', ['Vùng', 'ID quái'])) {
  const monster = str(r, 'ID quái');
  if (!monster || monster.startsWith('vd_')) continue;
  const where = `Sinh Quái dòng ${r.__row}`;
  const min = Math.max(1, num(r, 'Bầy tối thiểu', 1, where));
  spawns.push({
    region: str(r, 'Vùng'),
    monster,
    area: str(r, 'Khu vực trong vùng'),
    weight: Math.max(0, num(r, 'Trọng số', 1, where)),
    packMin: min,
    packMax: Math.max(min, num(r, 'Bầy tối đa', min, where)),
    density: str(r, 'Mật độ') || 'Vừa',
    activeTime: str(r, 'Ngày/Đêm') || 'Cả hai',
  });
}

// ------------------------------------------------------------------------------------------ cross-checks
const monsterIds = new Set(monsters.map((m) => m.id));
const skillIds = new Set(skills.map((s) => s.id));
const itemIds = new Set(resolvedItems.map((i) => i.id));
const tableIds = new Set(resolvedDrops.map((d) => d.table));
const tierIds = new Set(tiers.map((t) => t.tier));
const regionIds = new Set(regions.map((r) => r.region));
const seen = new Set<string>();
for (const m of monsters) {
  if (seen.has(m.id)) warn(`Quái Vật: ID "${m.id}" bị trùng`);
  seen.add(m.id);
  if (!tierIds.has(m.tier)) warn(`Quái "${m.id}": cấp ${m.tier} không có trong sheet Cấp Bậc`);
  for (const s of m.skills) if (!skillIds.has(s)) warn(`Quái "${m.id}": kỹ năng "${s}" không có trong Kỹ Năng Quái`);
  if (m.dropTable && !tableIds.has(m.dropTable)) warn(`Quái "${m.id}": bảng rơi đồ "${m.dropTable}" không có`);
}
for (const d of resolvedDrops) if (!itemIds.has(d.item)) warn(`Bảng "${d.table}": vật phẩm "${d.item}" không có trong Vật Phẩm`);
for (const s of spawns) {
  if (!monsterIds.has(s.monster)) warn(`Sinh Quái: quái "${s.monster}" không có trong Quái Vật`);
  if (!regionIds.has(s.region)) warn(`Sinh Quái: vùng "${s.region}" không có trong Vùng Đất`);
}

const data: GameData = {
  source: path.basename(SRC),
  importedAt: new Date().toISOString(),
  tiers,
  leveling,
  regions,
  monsters,
  skills,
  items: resolvedItems,
  drops: resolvedDrops,
  spawns,
};
writeFileSync(OUT, JSON.stringify(data, null, 1) + '\n');
console.log(
  `Đã nhập ${SRC} -> ${OUT}: ${monsters.length} quái, ${skills.length} kỹ năng, ${resolvedItems.length} vật phẩm, ` +
  `${resolvedDrops.length} dòng rơi đồ, ${spawns.length} dòng sinh quái, ${tiers.length} cấp bậc.`,
);
if (warnings.length) {
  console.log(`\n${warnings.length} cảnh báo (game vẫn chạy, dòng lỗi bị bỏ qua hoặc dùng giá trị mặc định):`);
  for (const w of warnings) console.log('  - ' + w);
}
