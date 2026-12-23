/**
 * Region [2] canopy QA: named screenshots + canopy luminance statistics.
 *
 *   tsx apps/client/scripts/qaForestCanopy.ts --shots=R2_aerial_noon,R2_noon [--out=dir] [--prefix=before_]
 *   tsx apps/client/scripts/qaForestCanopy.ts --metrics [--region=R13] [--tier=medium] [--out=dir]
 *   --dist=path serves another build (before / after pairs), --pose=name,tier,tod,x,z,go,tx,tz,to[;...] shoots custom cameras
 *
 * Metrics (aerial camera of the region, High by default, noon + twilight): every pixel is classified by tree LOD with the QA mask, then the same
 * frame is re-rendered with the hero (near) mesh forced out to 260 m. Mid / imposter canopy luma is compared with the hero
 * canopy on the SAME pixels, so distance haze, framing and sun angle cancel out. "Black" = luma < 8 inside the tree mask.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import type { Page } from 'playwright-core';

const require = createRequire(resolve('package.json'));
const { chromium } = require('playwright-core') as typeof import('playwright-core');
const sharp = require('sharp') as (input: Buffer) => {
  removeAlpha(): { raw(): { toBuffer(): Promise<Buffer> } };
};

type Pose = [number, number, number, number, number, number];
const AERIAL: Pose = [-6288, -1930, 115.0, -6298, -2180, 6.0];
const STREET: Pose = [-6288, -2062, 2.0, -6298, -2167, 10.0];
const ACROSS: Pose = [-6400, -2000, 2.0, -6298, -2100, 7.0];
const R10_STREET: Pose = [14592, 13979, 2.0, 14592, 13884, 10.0];
const R10_AERIAL: Pose = [14592, 14079.75, 94.75, 14592, 13892.75, 30.0];
// Stage 2 regions: same framing rule as every Phase 3C region shot (2 m eye level, 95 m south of the village centre)
const village = (x: number, z: number): Pose => [x, z + 95, 2.0, x, z, 7.2];
const aerial = (x: number, z: number): Pose => [x + 10, z + 237, 115.0, x, z - 13, 6.0];
const R13 = [8602, 13423] as const;
const R20 = [6374, 6511] as const;
const R8 = [-1306, 14038] as const;
// Stage 3 highlands: fixed eye-level and oblique poses (the original Phase 3C cameras were never recorded)
const HIGHLANDS: Record<string, { eye: Pose; air: Pose }> = {
  R4: { eye: [8560, -6640, 2.0, 8832, -6560, 9.0], air: aerial(8832, -6545) },
  R5: { eye: village(1306, -8695), air: aerial(1306, -8695) },
  R9: { eye: [-7680, -7605, 2.0, -7680, -7480, 4.0], air: aerial(-7680, -7480) },
  R12: { eye: [13900, -6300, 2.0, 14040, -6391, 9.0], air: aerial(14054, -6391) },
  R17: { eye: village(2534, -15069), air: aerial(2534, -15069) },
  R21: { eye: village(14054, 8508), air: aerial(14054, 8508) },
};
// Stage 4: plains, coast, desert and the two coral seas (R6/R6b eye poses stand on the sea floor)
const LOWLANDS: Record<string, { eye: Pose; air: Pose }> = {
  R1: { eye: [2690, 1549, 2.0, 2690, 1449, 5.0], air: aerial(2690, 1430) },
  R7: { eye: [-9266, 13210, 2.0, -9266, 13110, 5.0], air: aerial(-9266, 13100) },
  R14: { eye: [23232, -1748, 2.0, 23232, -1843, 7.2], air: aerial(23232, -1843) },
  R15: { eye: [16922, 1306, 2.0, 16922, 1206, 5.0], air: aerial(16922, 1200) },
  R18: { eye: [-9420, 8525, 2.0, -9420, 8425, 5.0], air: aerial(-9420, 8420) },
  R19: { eye: [2177, 6067, 2.0, 2177, 5967, 5.0], air: aerial(2177, 5960) },
  R6: { eye: [-14916, -55, 2.2, -14976, -55, 2.0], air: [-14780, -55, 45, -14976, -55, 2.0] },
  R6b: { eye: [-12535, 15881, 2.0, -12595, 15881, 2.0], air: [-12400, 15881, 40, -12595, 15881, 4.0] },
};
// Phase 5 water: lake, beach, rivers, swamp, bridge, reef from above, open sea from the air, Hub bay
const WATER: Record<string, Pose> = {
  W_lake: [-7260, 8352, 3.0, -7480, 8020, 24],
  W_beach: [17116, 301, 2.0, 16990, 295, 9],
  W_shallow: [17112, 301, 4.0, 17090, 299, 0],
  W_river: [10041, -2871, 2.0, 10110, -2870, 2],
  W_rapid: [1172, -4990, 6.0, 1195, -4950, 0],
  W_forest_river: [9784, 5503, 2.0, 9705, 5480, 1],
  W_swamp: [-1409, 14424, 2.0, -1500, 14500, 12],
  W_troll: [7985, 16905, 5.6, 7930, 16840, 3],
  W_reef: [-14900, -120, 22.0, -14935, -175, 0],
  W_sea_aerial: [16950, 301, 110, 16700, 150, 0],
  W_oni_aerial: [23560, -1600, 120, 23760, -1800, 0],
  W_hub: [185, 30, 2.5, 90, -10, 3],
};
const CLOSEUP: Pose = [-6278, -2049, 2.0, -6292.8, -2060.3, 6.0];

const SHOTS: Record<string, { tier: 'low' | 'medium' | 'high'; tod: string; pose: Pose }> = {
  R2_aerial_noon: { tier: 'high', tod: 'noon', pose: AERIAL },
  R2_aerial_twilight: { tier: 'high', tod: 'twilight', pose: AERIAL },
  R2_noon: { tier: 'high', tod: 'noon', pose: STREET },
  R2_twilight: { tier: 'high', tod: 'twilight', pose: STREET },
  R2_medium_2m: { tier: 'medium', tod: 'noon', pose: STREET },
  R2_medium_aerial: { tier: 'medium', tod: 'noon', pose: AERIAL },
  // Street-level look across the forest: the village edge and the trees around it stand ~120 m away
  R2_street_120m: { tier: 'high', tod: 'noon', pose: ACROSS },
  R2_street_120m_medium: { tier: 'medium', tod: 'noon', pose: ACROSS },
  // Region [10] (town_tro_den), poses recovered from the committed Stage 1 shots
  R10_noon: { tier: 'high', tod: 'noon', pose: R10_STREET },
  R10_twilight: { tier: 'high', tod: 'twilight', pose: R10_STREET },
  R10_aerial: { tier: 'high', tod: 'noon', pose: R10_AERIAL },
  R13_noon: { tier: 'high', tod: 'noon', pose: village(...R13) },
  R13_twilight: { tier: 'high', tod: 'twilight', pose: village(...R13) },
  R13_medium_2m: { tier: 'medium', tod: 'noon', pose: village(...R13) },
  R13_aerial_noon: { tier: 'high', tod: 'noon', pose: aerial(...R13) },
  R13_aerial_twilight: { tier: 'high', tod: 'twilight', pose: aerial(...R13) },
  R20_noon: { tier: 'high', tod: 'noon', pose: village(...R20) },
  R20_twilight: { tier: 'high', tod: 'twilight', pose: village(...R20) },
  R20_medium_2m: { tier: 'medium', tod: 'noon', pose: village(...R20) },
  R20_aerial_noon: { tier: 'high', tod: 'noon', pose: aerial(...R20) },
  R20_aerial_twilight: { tier: 'high', tod: 'twilight', pose: aerial(...R20) },
  R8_noon: { tier: 'high', tod: 'noon', pose: village(...R8) },
  R8_twilight: { tier: 'high', tod: 'twilight', pose: village(...R8) },
  R8_medium_2m: { tier: 'medium', tod: 'noon', pose: village(...R8) },
  R8_aerial_noon: { tier: 'high', tod: 'noon', pose: aerial(...R8) },
  R8_aerial_twilight: { tier: 'high', tod: 'twilight', pose: aerial(...R8) },
  closeup_tree_r2: { tier: 'high', tod: 'noon', pose: CLOSEUP },
};

for (const [r, { eye, air }] of Object.entries({ ...HIGHLANDS, ...LOWLANDS })) {
  SHOTS[`${r}_noon`] = { tier: 'high', tod: 'noon', pose: eye };
  SHOTS[`${r}_twilight`] = { tier: 'high', tod: 'twilight', pose: eye };
  SHOTS[`${r}_medium_2m`] = { tier: 'medium', tod: 'noon', pose: eye };
  SHOTS[`${r}_aerial_noon`] = { tier: 'high', tod: 'noon', pose: air };
  SHOTS[`${r}_aerial_twilight`] = { tier: 'high', tod: 'twilight', pose: air };
}

for (const [name, pose] of Object.entries(WATER)) {
  SHOTS[`${name}_noon`] = { tier: 'high', tod: 'noon', pose };
  SHOTS[`${name}_twilight`] = { tier: 'high', tod: 'twilight', pose };
  SHOTS[`${name}_medium`] = { tier: 'medium', tod: 'noon', pose };
  SHOTS[`${name}_low`] = { tier: 'low', tod: 'noon', pose };
}

const arg = (name: string): string | undefined =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);

async function frames(page: Page, n: number): Promise<void> {
  await page.evaluate(`(async () => { for (let k = 0; k < ${n}; k++) await new Promise((r) => requestAnimationFrame(() => r())); })()`);
}

async function go(page: Page, tier: string, tod: string, pose: Pose): Promise<void> {
  await page.evaluate(
    `(async () => { const a = window.__HUB_CITY__; a.setQuality('${tier}'); a.setToD('${tod}'); await a.jumpToPoint(${pose.join(',')}); })()`,
  );
  await frames(page, 8);
}

const luma = (d: Buffer, i: number) => 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];

/** 0 none, 1 near canopy, 2 mid canopy, 3 imposter, 4 bark (from the flat QA mask colours after post-processing). */
function classify(m: Buffer, i: number): number {
  const r = m[i], g = m[i + 1], b = m[i + 2];
  const hi = Math.max(r, g, b);
  if (hi < 130) return 0;
  const on = [r > hi * 0.75, g > hi * 0.75, b > hi * 0.75];
  const off = [r < hi * 0.35, g < hi * 0.35, b < hi * 0.35];
  if (on[0] && off[1] && off[2]) return 1;
  if (on[1] && off[0] && off[2]) return 2;
  if (on[2] && off[0] && off[1]) return 3;
  if (on[0] && on[1] && off[2]) return 4;
  return 0;
}

async function main(): Promise<void> {
  const outDir = resolve(arg('out') ?? 'docs/qa_shots');
  mkdirSync(outDir, { recursive: true });
  const prefix = arg('prefix') ?? '';
  const port = 5198;
  const proc = spawn(process.execPath, [resolve('node_modules/vite/bin/vite.js'), 'preview', 'apps/client', '--host', '127.0.0.1', '--port', String(port), '--strictPort', ...(arg('dist') ? ['--outDir', resolve(arg('dist')!)] : [])], { stdio: 'ignore' });
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 80; i++) {
    try { if ((await fetch(url)).ok) break; } catch { /* starting */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  const chrome = [process.env.CHROME_PATH, 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'].find((p) => p && existsSync(p));
  const browser = await chromium.launch({
    executablePath: chrome, headless: true,
    args: ['--ignore-gpu-blocklist', '--use-gl=angle', '--use-angle=d3d11', '--headless=new', '--window-size=1920,1080'],
  });
  try {
    const page = await (await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 })).newPage();
    page.on('pageerror', (e) => console.error('[PAGEERROR]', e.message));
    page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.error(`[${m.type()}]`, m.text().slice(0, 1800)); });
    await page.goto(`${url}/?shot=S1&tier=high&freeze=1&hud=0`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction('Boolean(window.__HUB_CITY__ && window.__HUB_CITY__.isReady())', undefined, { timeout: 90000 });

    const custom = arg('pose');
    const shots = { ...SHOTS };
    for (const one of custom?.split(';') ?? []) {
      const [name, tier, tod, ...nums] = one.split(',');
      shots[name] = { tier: tier as 'low' | 'medium' | 'high', tod, pose: nums.map(Number) as Pose };
    }
    const wanted = custom ? custom.split(';').map((c) => c.split(',')[0]) : (arg('shots') ?? '').split(',').filter(Boolean);
    for (const name of wanted) {
      const s = shots[name];
      if (!s) throw new Error(`Unknown shot ${name}`);
      await go(page, s.tier, s.tod, s.pose);
      writeFileSync(join(outDir, `${prefix}${name}.png`), await page.screenshot({ type: 'png' }));
      console.log(`${prefix}${name}`, await page.evaluate('JSON.stringify({ ...window.__HUB_CITY__.getFoliageStats(), waterCopies: window.__HUB_CITY__.getWaterCopies?.() })'));
    }

    if (process.argv.includes('--metrics')) {
      const report: Record<string, unknown> = {};
      const grab = async () => sharp(await page.screenshot({ type: 'png' })).removeAlpha().raw().toBuffer();
      const mask = async () => {
        await page.evaluate('window.__HUB_CITY__.setTreeMask(true)');
        await frames(page, 6);
        const m = await grab();
        await page.evaluate('window.__HUB_CITY__.setTreeMask(false)');
        await frames(page, 6);
        return m;
      };
      const tier = (arg('tier') ?? 'high');
      const region = arg('region') ?? 'R2';
      const aerialPose = SHOTS[`${region}_aerial_noon`].pose;
      for (const tod of ['noon', 'twilight']) {
        await go(page, tier, tod, aerialPose);
        const img = await grab();
        const cls = await mask();
        await page.evaluate('window.__HUB_CITY__.setTreeNearLodDist(260)');
        await frames(page, 6);
        const hero = await grab();
        const heroCls = await mask();
        await page.evaluate('window.__HUB_CITY__.setTreeNearLodDist(null)');

        const acc: Record<string, { n: number; lod: number; hero: number }> = {
          mid: { n: 0, lod: 0, hero: 0 }, imposter: { n: 0, lod: 0, hero: 0 },
        };
        let treePx = 0, black = 0, heroPx = 0, heroBlack = 0;
        for (let i = 0; i < img.length; i += 3) {
          const c = classify(cls, i);
          const h = classify(heroCls, i);
          if (c > 0) { treePx++; if (luma(img, i) < 8) black++; }
          if (h === 1) { heroPx++; if (luma(hero, i) < 8) heroBlack++; }
          if (h !== 1 || (c !== 2 && c !== 3)) continue;
          const a = c === 2 ? acc.mid : acc.imposter;
          a.n++; a.lod += luma(img, i); a.hero += luma(hero, i);
        }
        const fmt = (a: { n: number; lod: number; hero: number }) => ({
          pixels: a.n, lumaLod: +(a.lod / a.n).toFixed(2), lumaHero: +(a.hero / a.n).toFixed(2), deltaPct: +((a.lod / a.hero - 1) * 100).toFixed(1),
        });
        report[tod] = {
          mid: fmt(acc.mid), imposterTo260m: fmt(acc.imposter),
          treePixels: treePx, blackPct: +((black / treePx) * 100).toFixed(2), heroBlackPct: +((heroBlack / heroPx) * 100).toFixed(2),
        };
      }
      console.log(JSON.stringify(report, null, 2));
      writeFileSync(join(outDir, `${prefix}canopy_luminance_${region === 'R2' ? '' : `${region}_`}${tier}.json`), JSON.stringify(report, null, 2));
    }
  } finally {
    await browser.close();
    proc.kill();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
