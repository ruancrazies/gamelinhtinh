/**
 * Refreshes the Excel workbook from the game data, so the design can be browsed in Excel.
 * The game never reads the workbook: change data/game_data.json, then run this.
 *
 *   npm run export:excel              update docs/du_lieu_game_gamelinhtinh_hoan_thien.xlsx
 *   npm run export:excel -- --check   change nothing; exit 1 when the workbook differs from the game data
 *
 * Only the columns listed below are written. Formulas, notes, charts, formatting and the sheets the game
 * does not use yet (gods, nations, equipment, ...) stay as they are. Rows follow the order of the game data;
 * columns that exist only in Excel move along with their row, matched by `key`.
 */
import { GAME_DATA, type DropEntry, type ItemDef, type MonsterDef, type MonsterSkillDef, type RegionTierRange, type SpawnEntry, type TierDef } from '../src/gameData.ts';
import { XlsxFile, type Cell, type SheetRow } from './xlsxFile.ts';

const FILE = 'docs/du_lieu_game_gamelinhtinh_hoan_thien.xlsx';
const HEADER_ROW = 3;

interface Column<T> {
  header: string;
  get: (row: T) => Cell;
  /** Value an empty Excel cell stands for, so blanks that already mean the same are left alone. */
  blank?: Cell;
  /** The cell holds a comma-separated list; spacing and separators do not count as a difference. */
  list?: boolean;
}
interface SheetSpec<T> {
  sheet: string;
  rows: readonly T[];
  columns: Column<T>[];
  /** Headers that identify a row, used to carry Excel-only columns along. */
  key: string[];
}

const col = <T>(header: string, get: (row: T) => Cell, blank: Cell = ''): Column<T> => ({ header, get, blank });
const listCol = <T>(header: string, get: (row: T) => string[]): Column<T> => ({ header, get: (r) => get(r).join(', '), blank: '', list: true });
const range = (min: number, max: number): string => `${min}–${max}`;

const tiers: SheetSpec<TierDef> = {
  sheet: 'Cấp Bậc', rows: GAME_DATA.tiers, key: ['Cấp bậc'],
  columns: [
    col('Cấp bậc', (t) => t.tier), col('Danh hiệu', (t) => t.title), col('Máu chuẩn', (t) => t.hp), col('Sát thương chuẩn', (t) => t.damage),
    col('EXP chuẩn', (t) => t.exp), col('DEF chuẩn', (t) => t.def),
    col('Khoảng Level quái', (t) => range(t.levelMin, t.levelMax)), col('Cấp người chơi phù hợp', (t) => range(t.playerLevelMin, t.playerLevelMax)),
  ],
};
const regions: SheetSpec<RegionTierRange> = {
  sheet: 'Vùng Đất', rows: GAME_DATA.regions, key: ['Mã vùng'],
  columns: [col('Mã vùng', (r) => r.region), col('Tên vùng', (r) => r.name), col('Cấp quái thấp nhất', (r) => r.minTier, 1), col('Cấp quái cao nhất', (r) => r.maxTier, 9)],
};
const monsters: SheetSpec<MonsterDef> = {
  sheet: 'Quái Vật', rows: GAME_DATA.monsters, key: ['ID'],
  columns: [
    col('STT', (m) => GAME_DATA.monsters.indexOf(m) + 1),
    col('ID', (m) => m.id), col('Tên', (m) => m.name), col('Tên tiếng Việt', (m) => m.nameVi),
    col('Cấp Bậc', (m) => m.tier), col('Chủng Loại', (m) => m.category), col('Loại ma pháp', (m) => m.magicType), col('Hệ', (m) => m.element),
    listCol('Vùng xuất hiện', (m) => m.regions), col('Hành vi', (m) => m.behavior, 'Hung hăng'), col('Ngày/Đêm', (m) => m.activeTime, 'Cả hai'),
    col('Chiều cao (m)', (m) => m.height, 1.5), col('Hệ số Máu', (m) => m.hpMult, 1), col('Hệ số Sát thương', (m) => m.damageMult, 1),
    col('Giảm sát thương', (m) => m.reduction, 0), col('Tốc độ (m/s)', (m) => m.speed, 4), col('Tầm phát hiện (m)', (m) => m.detectRange, 20),
    listCol('Kháng', (m) => m.resist), listCol('Yếu', (m) => m.weak), listCol('Kỹ năng (ID)', (m) => m.skills), col('Bảng rơi đồ (ID)', (m) => m.dropTable),
    col('Hồi sinh (giây)', (m) => m.respawnSeconds, 120), col('Mô tả', (m) => m.description),
    col('Level thấp nhất', (m) => m.levelMin), col('Level cao nhất', (m) => m.levelMax),
  ],
};
const skills: SheetSpec<MonsterSkillDef> = {
  sheet: 'Kỹ Năng Quái', rows: GAME_DATA.skills, key: ['ID'],
  columns: [
    col('ID', (s) => s.id), col('Tên', (s) => s.name),
    listCol('Quái sử dụng (ID)', (s) => GAME_DATA.monsters.filter((m) => m.skills.includes(s.id)).map((m) => m.id)), col('Dạng', (s) => s.kind), col('Hệ', (s) => s.element), col('Hệ số sát thương', (s) => s.damageMult, 1),
    col('Tầm (m)', (s) => s.range, 0), col('Góc (độ) / Bán kính (m)', (s) => s.area), col('Thời gian vung (giây)', (s) => s.windup, 0.6),
    col('Hồi chiêu (giây)', (s) => s.cooldown, 3), col('Phản ứng gây ra', (s) => s.reaction, 'Khựng'), col('Đẩy lùi (m/s)', (s) => s.knockback, 0),
    col('Hiệu ứng', (s) => s.effect), col('Thời gian hiệu ứng (giây)', (s) => s.effectSeconds, 0), col('Cách phản công', (s) => s.counter), col('Mô tả', (s) => s.description),
  ],
};
const items: SheetSpec<ItemDef> = {
  sheet: 'Vật Phẩm', rows: GAME_DATA.items, key: ['ID'],
  columns: [
    col('ID', (i) => i.id), col('Tên', (i) => i.name), col('Loại', (i) => i.type), col('Độ hiếm', (i) => i.rarity, 'Thường'), col('Xếp chồng tối đa', (i) => i.maxStack, 99),
    col('Giá bán', (i) => i.price, 0), col('Rơi khi chết?', (i) => (i.dropsOnDeath ? 'Có' : 'Không'), 'Có'),
    col('Công dụng', (i) => i.use), col('Nguồn có được', (i) => i.source), col('Mô tả', (i) => i.description),
  ],
};
const drops: SheetSpec<DropEntry> = {
  sheet: 'Bảng Rơi Đồ', rows: GAME_DATA.drops, key: ['ID bảng', 'ID vật phẩm'],
  columns: [
    col('ID bảng', (d) => d.table), col('ID vật phẩm', (d) => d.item), col('Tỉ lệ', (d) => d.rate), col('Số lượng tối thiểu', (d) => d.min, 1),
    col('Số lượng tối đa', (d) => d.max), col('Điều kiện', (d) => d.condition),
  ],
};
const spawns: SheetSpec<SpawnEntry> = {
  sheet: 'Sinh Quái', rows: GAME_DATA.spawns, key: ['Vùng', 'Khu vực trong vùng', 'ID quái', 'Ngày/Đêm'],
  columns: [
    col('Vùng', (s) => s.region), col('Khu vực trong vùng', (s) => s.area), col('ID quái', (s) => s.monster), col('Trọng số', (s) => s.weight, 1),
    col('Bầy tối thiểu', (s) => s.packMin, 1), col('Bầy tối đa', (s) => s.packMax), col('Mật độ', (s) => s.density, 'Vừa'), col('Ngày/Đêm', (s) => s.activeTime, 'Cả hai'),
  ],
};

const normalize = (v: Cell): string => String(v ?? '').normalize('NFC').trim();
const isFormula = (xml: string | undefined): boolean => !!xml && /<f[\s>/]/.test(xml);
const isExampleId = (v: string): boolean => v.startsWith('vd_');

function sameValue(cell: Cell, wanted: Cell, column: { blank?: Cell; list?: boolean }): boolean {
  const have = normalize(cell) === '' ? column.blank ?? '' : cell;
  if (column.list) {
    const parse = (v: Cell) => normalize(v).split(/[,;]/).map((x) => x.trim()).filter(Boolean).join(',');
    return parse(have) === parse(wanted);
  }
  return typeof wanted === 'number' ? normalize(have) !== '' && Number(have) === wanted : normalize(have) === normalize(wanted);
}

/** Moves a raw cell to another row. Formulas in this workbook only use relative references inside their own row. */
const moveCell = (xml: string, from: number, to: number): string =>
  from === to
    ? xml
    : xml
        .replace(`${from}"`, `${to}"`)
        .replace(/<f([^>]*)>([\s\S]*?)<\/f>/, (_, attrs: string, f: string) => {
          const shift = (s: string) => s.replace(new RegExp(`(?<![$A-Za-z0-9_])([A-Z]{1,3})${from}(?!\\d)`, 'g'), `$1${to}`);
          return `<f${shift(attrs)}>${shift(f)}</f>`;
        });

function exportSheet<T>(book: XlsxFile, spec: SheetSpec<T>, changes: string[]): void {
  const rows = book.readRows(spec.sheet);
  const letters = new Map<string, string>();
  for (const [letter, xml] of rows.get(HEADER_ROW)?.cells ?? []) letters.set(normalize(book.value(xml)).toLowerCase(), letter);
  const letterOf = (header: string): string => {
    const letter = letters.get(header.toLowerCase());
    if (!letter) throw new Error(`Sheet "${spec.sheet}" thiếu cột "${header}"`);
    return letter;
  };
  const columns = spec.columns.map((c) => ({ ...c, letter: letterOf(c.header) }));
  const keyColumns = spec.key.map((h) => columns.find((c) => c.header === h)!);
  const keyOfRow = (row: SheetRow): string => keyColumns.map((c) => normalize(book.value(row.cells.get(c.letter)))).join('|');

  // Rows in use: every key cell is filled in. Example rows (vd_...) are kept below the data.
  const used: number[] = [];
  const oldByKey = new Map<string, number>();
  const examples: number[] = [];
  for (const [r, row] of rows) {
    if (r <= HEADER_ROW || normalize(book.value(row.cells.get(keyColumns[0].letter))) === '') continue;
    used.push(r);
    const key = keyOfRow(row);
    if (isExampleId(key)) examples.push(r);
    else if (!oldByKey.has(key)) oldByKey.set(key, r);
  }
  const first = HEADER_ROW + 1;
  const template = rows.get(first);
  if (!template) throw new Error(`Sheet "${spec.sheet}" không có dòng dữ liệu nào để lấy mẫu định dạng.`);
  // Keep the example rows where they are when the data around them already matches the game's order.
  const positions: number[] = [];
  const keepExamplesInPlace = examples.every((r) => r < first + spec.rows.length + examples.length);
  for (let r = first; positions.length < spec.rows.length; r++) if (!keepExamplesInPlace || !examples.includes(r)) positions.push(r);

  const next = new Map(rows);
  spec.rows.forEach((record, i) => {
    const r = positions[i];
    const key = keyColumns.map((c) => normalize(c.get(record))).join('|');
    const from = oldByKey.get(key);
    oldByKey.delete(key);
    const source = from === undefined ? null : rows.get(from)!;
    const label = `${spec.sheet} dòng ${r} (${key})`;
    if (from === undefined) changes.push(`${label}: dòng mới`);
    else if (from !== r) changes.push(`${label}: chuyển từ dòng ${from}`);
    const target = rows.get(r);
    const cells = new Map<string, string>();
    for (const letter of new Set([...template.cells.keys(), ...(source?.cells.keys() ?? [])])) {
      const style = source?.cells.get(letter) ?? template.cells.get(letter);
      if (source) cells.set(letter, moveCell(source.cells.get(letter) ?? book.cell(`${letter}${from}`, null, style), from!, r));
      else cells.set(letter, isFormula(style) ? moveCell(style!, first, r) : book.cell(`${letter}${r}`, null, style));
    }
    for (const c of columns) {
      const current = cells.get(c.letter);
      if (isFormula(current)) throw new Error(`${label}: cột "${c.header}" chứa công thức, không ghi đè.`);
      const wanted = c.get(record);
      // New rows spell every value out; in existing rows a blank that already means the same is left alone.
      if (source ? sameValue(book.value(current), wanted, c) : wanted === '') continue;
      if (source) changes.push(`${label}: ${c.header} "${normalize(book.value(current))}" → "${normalize(wanted)}"`);
      cells.set(c.letter, book.cell(`${c.letter}${r}`, wanted, current));
    }
    next.set(r, { attrs: target?.attrs ?? template.attrs, cells });
  });

  for (const key of oldByKey.keys()) changes.push(`${spec.sheet} (${key}): bỏ, không còn trong game`);
  // Clear rows that are no longer used, then put moved example rows back below the data.
  const taken = new Set(positions);
  const clearRow = (r: number) => {
    const cells = new Map<string, string>();
    for (const [letter, xml] of rows.get(r)!.cells) cells.set(letter, isFormula(xml) ? xml : book.cell(`${letter}${r}`, null, xml));
    next.set(r, { attrs: rows.get(r)!.attrs, cells });
  };
  for (const r of used) if (!taken.has(r) && !(keepExamplesInPlace && examples.includes(r))) clearRow(r);
  if (!keepExamplesInPlace) {
    examples.forEach((from, i) => {
      const to = first + spec.rows.length + i;
      const cells = new Map([...rows.get(from)!.cells].map(([letter, xml]) => [letter, moveCell(xml, from, to)]));
      next.set(to, { attrs: rows.get(from)!.attrs, cells });
    });
  }
  book.writeRows(spec.sheet, next);
}

/** Player curves live in fixed cells of their own sheet. */
function exportCurves(book: XlsxFile, changes: string[]): void {
  const sheet = 'Đường Cong Chỉ Số';
  const { hp, mp, atk, def, exp } = GAME_DATA.leveling;
  const rows = book.readRows(sheet);
  const set = (letter: string, r: number, wanted: number) => {
    const row = rows.get(r)!;
    const current = row.cells.get(letter);
    if (sameValue(book.value(current), wanted, {})) return;
    if (isFormula(current)) throw new Error(`${sheet} ô ${letter}${r} chứa công thức, không ghi đè.`);
    changes.push(`${sheet} ô ${letter}${r}: ${normalize(book.value(current))} → ${wanted}`);
    row.cells.set(letter, book.cell(`${letter}${r}`, wanted, current));
  };
  [hp, mp, atk, def].forEach((c, i) => {
    set('B', 6 + i, c.base);
    set('C', 6 + i, c.linear);
    set('D', 6 + i, c.quadratic);
  });
  set('B', 10, exp.base);
  set('C', 10, exp.exponent);
  book.writeRows(sheet, rows);
}

const args = process.argv.slice(2);
const check = args.includes('--check');
const file = args.find((a) => !a.startsWith('--')) ?? FILE;
const book = new XlsxFile(file);
const changes: string[] = [];
exportCurves(book, changes);
exportSheet(book, tiers, changes);
exportSheet(book, regions, changes);
exportSheet(book, monsters, changes);
exportSheet(book, skills, changes);
exportSheet(book, items, changes);
exportSheet(book, drops, changes);
exportSheet(book, spawns, changes);

if (changes.length === 0) {
  console.log(`${file} đã khớp với dữ liệu game.`);
} else {
  for (const c of changes.slice(0, 40)) console.log('  - ' + c);
  if (changes.length > 40) console.log(`  … và ${changes.length - 40} thay đổi khác`);
  if (check) {
    console.log(`${file} lệch với dữ liệu game ở ${changes.length} chỗ. Chạy: npm run export:excel`);
    process.exit(1);
  }
  try {
    book.save();
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code !== 'EBUSY' && code !== 'EPERM') throw e;
    console.error(`Không ghi được ${file}: hãy đóng file trong Excel / WPS rồi chạy lại.`);
    process.exit(1);
  }
  console.log(`Đã cập nhật ${file}: ${changes.length} thay đổi.`);
}
