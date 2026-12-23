/** Minimal .xlsx access without dependencies: an .xlsx is a zip of XML parts. Parts that are not edited are kept byte for byte. */
import { readFileSync, writeFileSync } from 'node:fs';
import { crc32, deflateRawSync, inflateRawSync } from 'node:zlib';

export type Cell = string | number | boolean | null;

interface Part {
  name: string;
  method: number;
  data: Buffer;
}

function unzip(buf: Buffer): Part[] {
  let eocd = buf.length - 22;
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  if (eocd < 0) throw new Error('Không phải file .xlsx hợp lệ (không tìm thấy mục lục zip).');
  const parts: Part[] = [];
  let p = buf.readUInt32LE(eocd + 16);
  for (let i = buf.readUInt16LE(eocd + 10); i > 0; i--) {
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const local = buf.readUInt32LE(p + 42);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + size);
    parts.push({ name: buf.toString('utf8', p + 46, p + 46 + nameLen), method, data: method === 0 ? Buffer.from(raw) : inflateRawSync(raw) });
    p += 46 + nameLen + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  return parts;
}

function zip(parts: readonly Part[]): Buffer {
  const files: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const part of parts) {
    const name = Buffer.from(part.name, 'utf8');
    const body = part.method === 0 ? part.data : deflateRawSync(part.data);
    // Fields shared by the local and the central header: version, UTF-8 flag, method, time, date, crc, sizes, name length.
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0);
    common.writeUInt16LE(0x800, 2);
    common.writeUInt16LE(part.method === 0 ? 0 : 8, 4);
    common.writeUInt16LE(0x21, 8); // 1980-01-01: the same data always gives the same file
    common.writeUInt32LE(crc32(part.data), 10);
    common.writeUInt32LE(body.length, 14);
    common.writeUInt32LE(part.data.length, 18);
    common.writeUInt16LE(name.length, 22);
    const local = Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), common, name, body]);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    directory.push(Buffer.concat([Buffer.from([0x50, 0x4b, 1, 2, 20, 0]), common, tail, name]));
    files.push(local);
    offset += local.length;
  }
  const central = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(parts.length, 8);
  end.writeUInt16LE(parts.length, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...files, central, end]);
}

const unescapeXml = (s: string): string =>
  s
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
const escapeXml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** Text of all <t> runs inside an element (handles rich text). */
const runsText = (xml: string): string => [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => unescapeXml(m[1])).join('');

export function columnNumber(letters: string): number {
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}

export interface SheetRow {
  attrs: string;
  /** Column letters → raw `<c>` element. */
  cells: Map<string, string>;
}

export class XlsxFile {
  private readonly parts: Part[];
  private readonly strings: string[];
  private readonly stringIndex = new Map<string, number>();
  private readonly addedStrings: string[] = [];

  constructor(readonly path: string) {
    this.parts = unzip(readFileSync(path));
    this.strings = [...this.text('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => runsText(m[1]));
  }

  private part(name: string): Part {
    const part = this.parts.find((p) => p.name === name);
    if (!part) throw new Error(`${this.path}: thiếu phần ${name}`);
    return part;
  }
  private text(name: string): string {
    return this.part(name).data.toString('utf8');
  }
  private setText(name: string, xml: string): void {
    this.part(name).data = Buffer.from(xml, 'utf8');
  }

  private sheetPart(sheet: string): string {
    const tag = [...this.text('xl/workbook.xml').matchAll(/<sheet\b[^>]*>/g)].map((m) => m[0]).find((t) => unescapeXml(/name="([^"]+)"/.exec(t)![1]) === sheet);
    if (!tag) throw new Error(`${this.path}: không có sheet "${sheet}"`);
    const rid = /r:id="([^"]+)"/.exec(tag)![1];
    const rel = [...this.text('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\b[^>]*>/g)].map((m) => m[0]).find((t) => t.includes(`Id="${rid}"`))!;
    return 'xl/' + /Target="([^"]+)"/.exec(rel)![1].replace(/^\/?xl\//, '');
  }

  readRows(sheet: string): Map<number, SheetRow> {
    const rows = new Map<number, SheetRow>();
    for (const m of this.text(this.sheetPart(sheet)).matchAll(/<row r="(\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const cells = new Map<string, string>();
      for (const c of (m[3] ?? '').matchAll(/<c r="([A-Z]+)\d+"[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g)) cells.set(c[1], c[0]);
      rows.set(Number(m[1]), { attrs: m[2], cells });
    }
    return rows;
  }

  writeRows(sheet: string, rows: ReadonlyMap<number, SheetRow>): void {
    const name = this.sheetPart(sheet);
    let lastRow = 1;
    const body = [...rows].sort((a, b) => a[0] - b[0]).map(([r, row]) => {
      if (row.cells.size === 0) return `<row r="${r}"${row.attrs}/>`;
      lastRow = r;
      const cells = [...row.cells].sort((a, b) => columnNumber(a[0]) - columnNumber(b[0])).map(([, xml]) => xml);
      return `<row r="${r}"${row.attrs}>${cells.join('')}</row>`;
    }).join('');
    this.setText(name, this.text(name)
      .replace(/<sheetData>[\s\S]*<\/sheetData>/, () => `<sheetData>${body}</sheetData>`)
      .replace(/(<dimension ref="A1:[A-Z]+)(\d+)"/, (_, head: string, old: string) => `${head}${Math.max(Number(old), lastRow)}"`));
  }

  value(xml: string | undefined): Cell {
    if (!xml) return null;
    const type = /^<c[^>]*?\bt="([^"]+)"/.exec(xml)?.[1] ?? 'n';
    if (type === 'inlineStr') return runsText(xml);
    const v = /<v>([\s\S]*?)<\/v>/.exec(xml)?.[1];
    if (v === undefined) return null;
    if (type === 's') return this.strings[Number(v)] ?? this.addedStrings[Number(v) - this.strings.length] ?? null;
    if (type === 'str') return unescapeXml(v);
    if (type === 'b') return v === '1';
    return Number(v);
  }

  /** A new cell with the style of `like` (a raw cell from the same column). */
  cell(ref: string, value: Cell, like: string | undefined): string {
    const style = /^<c[^>]*?(\ss="\d+")/.exec(like ?? '')?.[1] ?? '';
    if (value === null || value === '') return `<c r="${ref}"${style}/>`;
    if (typeof value === 'number') return `<c r="${ref}"${style}><v>${value}</v></c>`;
    return `<c r="${ref}"${style} t="s"><v>${this.sharedString(String(value))}</v></c>`;
  }

  private sharedString(text: string): number {
    if (this.stringIndex.size === 0) this.strings.forEach((s, i) => { if (!this.stringIndex.has(s)) this.stringIndex.set(s, i); });
    let i = this.stringIndex.get(text);
    if (i === undefined) {
      i = this.strings.length + this.addedStrings.length;
      this.addedStrings.push(text);
      this.stringIndex.set(text, i);
    }
    return i;
  }

  save(path = this.path): void {
    const name = 'xl/sharedStrings.xml';
    if (this.addedStrings.length) {
      const added = this.addedStrings.map((s) => `<si><t xml:space="preserve">${escapeXml(s)}</t></si>`).join('');
      this.setText(name, this.text(name)
        .replace('</sst>', () => `${added}</sst>`)
        .replace(/uniqueCount="\d+"/, `uniqueCount="${this.strings.length + this.addedStrings.length}"`));
    }
    // Formula cells keep their last results; ask Excel / WPS to recalculate them when the file is opened.
    const book = 'xl/workbook.xml';
    this.setText(book, this.text(book).replace(/<calcPr(?![^>]*fullCalcOnLoad)/, '<calcPr fullCalcOnLoad="1"'));
    writeFileSync(path, zip(this.parts));
  }
}
