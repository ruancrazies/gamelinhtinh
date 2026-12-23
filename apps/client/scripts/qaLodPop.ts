/**
 * LOD popping check while the camera moves: dollies forward in small steps and compares every frame with the previous one.
 * A swap (mesh LOD, imposter, grass ring) that is visible shows up as a spike over the steady parallax difference.
 *
 *   tsx apps/client/scripts/qaLodPop.ts --out=dir [--regions=R1,R18] [--tier=medium] [--steps=48] [--step=0.5]
 *
 * Measured on the whole frame and per 40 px tile: a tile pops when its change exceeds 3x its own median over the run.
 *
 * Props are refilled every 12 m like in the game; terrain and lighting are frozen. The worst pair of frames is saved.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

const require = createRequire(resolve('package.json'));
const { chromium } = require('playwright-core') as typeof import('playwright-core');
const sharp = require('sharp') as (input: Buffer) => { removeAlpha(): { raw(): { toBuffer(): Promise<Buffer> } } };

const arg = (n: string) => process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3);
const START: Record<string, [number, number]> = {
  R1: [2690, 1549], R2: [-6288, -2062], R7: [-9266, 13210], R15: [16922, 1306], R18: [-9420, 8525], R19: [2177, 6067], R13: [8602, 13518], R9: [-7680, -7605], R6: [-14916, -20],
};

const TX = 32;
const TY = 18;

async function main(): Promise<void> {
  const out = resolve(arg('out') ?? 'lod_pop');
  mkdirSync(out, { recursive: true });
  const tier = arg('tier') ?? 'high';
  const steps = Number(arg('steps') ?? 48);
  const step = Number(arg('step') ?? 0.5);
  const port = 5194;
  const proc = spawn(process.execPath, [resolve('node_modules/vite/bin/vite.js'), 'preview', 'apps/client', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { stdio: 'ignore' });
  for (let i = 0; i < 80; i++) {
    try { if ((await fetch(`http://127.0.0.1:${port}`)).ok) break; } catch { /* starting */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  const chrome = [process.env.CHROME_PATH, 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'].find((p) => p && existsSync(p));
  const browser = await chromium.launch({ executablePath: chrome, headless: true, args: ['--ignore-gpu-blocklist', '--use-gl=angle', '--use-angle=d3d11', '--headless=new'] });
  const report: Record<string, unknown> = {};
  try {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
    page.on('pageerror', (e) => console.error('[PAGEERROR]', e.message));
    await page.goto(`http://127.0.0.1:${port}/?shot=S1&tier=${tier}&freeze=1&hud=0`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction('Boolean(window.__HUB_CITY__ && window.__HUB_CITY__.isReady())', undefined, { timeout: 90000 });
    for (const region of (arg('regions') ?? 'R1,R7,R15,R18').split(',')) {
      const [x, z] = START[region];
      await page.evaluate(`(async () => { const a = window.__HUB_CITY__; a.setQuality('${tier}'); a.setToD('noon'); await a.jumpToPoint(${x}, ${z}, 2, ${x}, ${z - 100}, 5); })()`);
      let prevPng: Buffer | null = null;
      let prev: Buffer | null = null;
      const diffs: number[] = [];
      const tiles: Float32Array[] = [];
      const pngs: Buffer[] = [];
      let worst = { at: 0, ratio: 0, a: null as Buffer | null, b: null as Buffer | null };
      for (let i = 0; i <= steps; i++) {
        await page.evaluate(`window.__HUB_CITY__.dollyTo(${x}, ${z - i * step}, 2)`);
        await page.evaluate('(async () => { for (let k = 0; k < 3; k++) await new Promise((r) => requestAnimationFrame(r)); })()');
        const png = await page.screenshot({ type: 'png' });
        const raw = await sharp(png).removeAlpha().raw().toBuffer();
        if (prev) {
          let s = 0;
          const tile = new Float32Array(TX * TY);
          for (let p = 0, px = 0; p < raw.length; p += 3, px++) {
            const e = Math.abs(raw[p + 1] - prev[p + 1]);
            s += e;
            tile[Math.floor(Math.floor(px / 1280) / 40) * TX + Math.floor((px % 1280) / 40)] += e / 1600;
          }
          tiles.push(tile);
          const d = s / (raw.length / 3);
          const recent = diffs.slice(-5);
          const base = recent.length ? [...recent].sort((p, q) => p - q)[Math.floor(recent.length / 2)] : d;
          if (i > 3 && d / base > worst.ratio) worst = { at: i * step, ratio: d / base, a: prevPng, b: png };
          diffs.push(d);
        }
        prev = raw;
        prevPng = png;
        pngs.push(png);
      }
      // Per tile: steps whose change is far above what parallax alone does to that tile
      const popped = tiles.map(() => 0);
      for (let t = 0; t < TX * TY; t++) {
        const series = tiles.map((f) => f[t]);
        const med = [...series].sort((a, b) => a - b)[series.length >> 1];
        series.forEach((v, i) => {
          const near = Math.max(series[i - 1] ?? 0, series[i + 1] ?? 0); // a moving object stays for several steps, a swap does not
          if (v > 10 && v > med * 3 && v > near * 2) popped[i]++;
        });
      }
      const popAt = popped.indexOf(Math.max(...popped));
      writeFileSync(join(out, `${region}_${tier}_tile_a.png`), pngs[popAt]);
      writeFileSync(join(out, `${region}_${tier}_tile_b.png`), pngs[popAt + 1]);
      const sorted = [...diffs].sort((a, b) => a - b);
      report[region] = { tier, medianDiff: +sorted[sorted.length >> 1].toFixed(2), maxDiff: +sorted[sorted.length - 1].toFixed(2), worstRatio: +worst.ratio.toFixed(2), worstAtM: worst.at, poppedTiles: popped, tilesTotal: TX * TY, popAtM: (popAt + 1) * step, diffs: diffs.map((d) => +d.toFixed(2)) };
      console.log(region, JSON.stringify({ ...(report[region] as object), diffs: undefined }));
      if (worst.a && worst.b) {
        writeFileSync(join(out, `${region}_${tier}_pop_a.png`), worst.a);
        writeFileSync(join(out, `${region}_${tier}_pop_b.png`), worst.b);
      }
    }
    writeFileSync(join(out, `lod_pop_${tier}.json`), JSON.stringify(report, null, 2));
  } finally {
    await browser.close();
    proc.kill();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
