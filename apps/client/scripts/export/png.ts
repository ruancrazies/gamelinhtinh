/** Greyscale PNG, 8 or 16 bits, written and read without dependencies (what UE5 imports as height and weight maps). */
import { promisify } from 'node:util';
import { crc32, deflate, inflateSync } from 'node:zlib';

const deflateAsync = promisify(deflate);
const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function chunk(type: string, data: Buffer): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'latin1');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

/** `row(y, line)` fills one line; samples are big-endian when 16 bits deep. `channels` 1 = grey, 3 = RGB. */
export async function encodePng(width: number, height: number, bits: 8 | 16, row: (y: number, line: Buffer) => void, channels: 1 | 3 = 1): Promise<Buffer> {
  const bpp = (bits / 8) * channels;
  const stride = width * bpp;
  const raw = Buffer.alloc((stride + 1) * height);
  let prev = Buffer.alloc(stride);
  let line = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    row(y, line);
    const o = y * (stride + 1);
    raw[o] = 2; // each line as the difference from the one above
    for (let i = 0; i < stride; i++) raw[o + 1 + i] = line[i] - prev[i];
    [prev, line] = [line, prev];
  }
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head[8] = bits;
  head[9] = channels === 3 ? 2 : 0;
  return Buffer.concat([SIGNATURE, chunk('IHDR', head), chunk('IDAT', await deflateAsync(raw, { level: 3 })), chunk('IEND', Buffer.alloc(0))]);
}

/** Reads back what `encodePng` wrote. */
export function decodePng(file: Buffer): { width: number; height: number; bits: number; data: Buffer } {
  if (!file.subarray(0, 8).equals(SIGNATURE)) throw new Error('not a PNG');
  const width = file.readUInt32BE(16);
  const height = file.readUInt32BE(20);
  const bits = file[24];
  const parts: Buffer[] = [];
  for (let o = 8; o < file.length; ) {
    const len = file.readUInt32BE(o);
    if (file.readUInt32BE(o + 8 + len) !== crc32(file.subarray(o + 4, o + 8 + len))) throw new Error('bad PNG checksum');
    if (file.toString('latin1', o + 4, o + 8) === 'IDAT') parts.push(file.subarray(o + 8, o + 8 + len));
    o += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(parts));
  const stride = (width * bits * (file[25] === 2 ? 3 : 1)) / 8;
  const data = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const o = y * (stride + 1);
    if (raw[o] !== 2) throw new Error('unexpected PNG filter');
    for (let i = 0; i < stride; i++) data[y * stride + i] = raw[o + 1 + i] + (y ? data[(y - 1) * stride + i] : 0);
  }
  return { width, height, bits, data };
}
