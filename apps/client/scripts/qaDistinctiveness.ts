/**
 * Region ground distinctiveness matrix (docs/REGION_DISTINCTIVENESS.md): CIE76 Delta-E between the mean colours of the
 * bottom 13% of each region's 2 m noon shot, plus the ash / ember breakdown of region [10].
 *
 *   tsx apps/client/scripts/qaDistinctiveness.ts [--r10=path/to/R10_noon.png]
 *
 * Uses the approved noon shot of every region in docs/ground_reference/. Replace a shot there when its ground shader changes.
 */
import sharp from 'sharp';
import { resolve } from 'node:path';

const r10Arg = process.argv.find((a) => a.startsWith('--r10='))?.slice(6);
const ORDER = ['1', '2', '4', '5', '6', '6b', '7', '8', '9', '10', '11', '12', '13', '14', '15', '17', '18', '19', '20', '21'];
const SHOTS = Object.fromEntries(ORDER.map((id) => [id, `docs/ground_reference/R${id}_noon.png`])) as Record<string, string>;
if (r10Arg) SHOTS['10'] = r10Arg;

type V3 = [number, number, number];

function toLab([r, g, b]: V3): V3 {
  const l = [r, g, b].map((v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124564 * l[0] + 0.3575761 * l[1] + 0.1804375 * l[2]) / 0.95047);
  const y = f(0.2126729 * l[0] + 0.7151522 * l[1] + 0.072175 * l[2]);
  const z = f((0.0193339 * l[0] + 0.119192 * l[1] + 0.9503041 * l[2]) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

async function crop(path: string, left = 0, top = 939, width = 1920, height = 141): Promise<Buffer> {
  return sharp(resolve(path)).extract({ left, top, width, height }).removeAlpha().raw().toBuffer();
}

function mean(d: Buffer, keep: (i: number) => boolean = () => true): V3 {
  const s = [0, 0, 0];
  let n = 0;
  for (let i = 0; i < d.length; i += 3) if (keep(i)) { s[0] += d[i]; s[1] += d[i + 1]; s[2] += d[i + 2]; n++; }
  return [s[0] / n, s[1] / n, s[2] / n];
}

const dE = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const fmt = (v: V3) => v.map((x) => x.toFixed(1)).join(', ');

const labs: Record<string, V3> = {};
for (const id of ORDER) {
  const m = mean(await crop(SHOTS[id]));
  labs[id] = toLab(m);
  console.log(`[${id}]`.padEnd(5), 'sRGB', fmt(m).padEnd(20), 'Lab', fmt(labs[id]));
}
console.log(`\n| Reg | ${ORDER.map((o) => `[${o}]`).join(' | ')} |`);
for (const a of ORDER) console.log(`| **[${a}]** | ${ORDER.map((b) => (a === b ? '—' : dE(labs[a], labs[b]) < 12 ? `**${dE(labs[a], labs[b]).toFixed(1)}**` : dE(labs[a], labs[b]).toFixed(1))).join(' | ')} |`);
const low: string[] = [];
for (let i = 0; i < ORDER.length; i++) for (let j = i + 1; j < ORDER.length; j++) {
  const d = dE(labs[ORDER[i]], labs[ORDER[j]]);
  if (d < 12) low.push(`[${ORDER[i]}] vs [${ORDER[j]}] = ${d.toFixed(2)}`);
}
console.log(`\nPairs below 12 (${low.length}): ${low.join('; ')}`);

// [10]: ash vs ember, leaving out the foreground boulder (x 290-620, first 115 rows of the crop)
const d = await crop(SHOTS['10']);
const ground = (i: number) => { const p = i / 3; const x = p % 1920; return !(x >= 290 && x < 620 && Math.floor(p / 1920) < 115); };
let n = 0, ember = 0;
for (let i = 0; i < d.length; i += 3) if (ground(i)) { n++; if (d[i] >= 80 && d[i] >= 1.6 * d[i + 1]) ember++; }
const ash = mean(d, (i) => ground(i) && d[i] < 1.35 * d[i + 1]);
console.log(`\n[10] ash R/G ${(ash[0] / ash[1]).toFixed(3)} (${fmt(ash)}) | ember area ${((ember / n) * 100).toFixed(1)}%`);
// The [8] crop is ~half red barn, tree shadow and reeds; x 1080-1580 is bare swamp ground
const swamp = toLab(mean(await crop(SHOTS['8'], 1080, 939, 500, 141)));
console.log(`[10] ground only vs [8] bare ground: Delta-E ${dE(toLab(mean(d, ground)), swamp).toFixed(2)}`);
