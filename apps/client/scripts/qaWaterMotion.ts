/**
 * Water in motion: renders consecutive animation frames (1/30 s apart, camera still) and counts pixels that flash.
 * Waves move smoothly, so a pixel that jumps up and straight back down again is aliasing, not motion.
 *
 *   tsx apps/client/scripts/qaWaterMotion.ts --out=dir [--dist=path]
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

const require = createRequire(resolve('package.json'));
const { chromium } = require('playwright-core') as typeof import('playwright-core');
const sharp = require('sharp') as (input: Buffer) => { removeAlpha(): { raw(): { toBuffer(): Promise<Buffer> } } };
const arg = (n: string) => process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3);

const VIEWS: Record<string, number[]> = {
  lake: [-7260, 8352, 3, -7480, 8020, 24], beach: [17116, 301, 2, 16990, 295, 9], river: [7985, 16905, 5.6, 7930, 16840, 3],
  aerial: [23560, -1600, 120, 23760, -1800, 0], rapid: [1172, -4990, 6, 1195, -4950, 0],
};
const FRAMES = 12;

async function main(): Promise<void> {
  const out = resolve(arg('out') ?? 'docs/phase5_shots');
  mkdirSync(out, { recursive: true });
  const port = 5193;
  const proc = spawn(process.execPath, [resolve('node_modules/vite/bin/vite.js'), 'preview', 'apps/client', '--host', '127.0.0.1', '--port', String(port), '--strictPort', ...(arg('dist') ? ['--outDir', resolve(arg('dist')!)] : [])], { stdio: 'ignore' });
  for (let i = 0; i < 80; i++) {
    try { if ((await fetch(`http://127.0.0.1:${port}`)).ok) break; } catch { /* starting */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  const chrome = [process.env.CHROME_PATH, 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'].find((p) => p && existsSync(p));
  const browser = await chromium.launch({ executablePath: chrome, headless: true, args: ['--ignore-gpu-blocklist', '--use-gl=angle', '--use-angle=d3d11', '--headless=new'] });
  const report: Record<string, unknown> = {};
  try {
    const page = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage();
    page.on('pageerror', (e) => console.error('[PAGEERROR]', e.message));
    await page.goto(`http://127.0.0.1:${port}/?shot=S1&tier=high&freeze=1&hud=0`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction('Boolean(window.__HUB_CITY__ && window.__HUB_CITY__.isReady())', undefined, { timeout: 90000 });
    await page.evaluate("window.__HUB_CITY__.setToD('noon')");
    for (const [name, pose] of Object.entries(VIEWS)) {
      await page.evaluate(`window.__HUB_CITY__.jumpToPoint(${pose.join(',')})`);
      const lum: Float32Array[] = [];
      for (let f = 0; f < FRAMES; f++) {
        await page.evaluate(`(async () => { window.__HUB_CITY__.setFrozenTime(${20 + f / 30}); for (let k = 0; k < 3; k++) await new Promise((r) => requestAnimationFrame(r)); })()`);
        const d = await sharp(await page.screenshot({ type: 'png' })).removeAlpha().raw().toBuffer();
        const l = new Float32Array(d.length / 3);
        for (let i = 0; i < l.length; i++) l[i] = 0.2126 * d[i * 3] + 0.7152 * d[i * 3 + 1] + 0.0722 * d[i * 3 + 2];
        lum.push(l);
      }
      let moving = 0;
      let flashing = 0;
      for (let i = 0; i < lum[0].length; i++) {
        let lo = 1e9;
        let hi = -1e9;
        let flips = 0;
        for (let f = 0; f < FRAMES; f++) {
          lo = Math.min(lo, lum[f][i]);
          hi = Math.max(hi, lum[f][i]);
          if (f > 0 && f < FRAMES - 1) {
            const a = lum[f][i] - lum[f - 1][i];
            const b = lum[f + 1][i] - lum[f][i];
            if (a * b < 0 && Math.min(Math.abs(a), Math.abs(b)) > 24) flips++;
          }
        }
        if (hi - lo > 4) moving++;
        if (flips >= 2) flashing++;
      }
      report[name] = { movingPct: +((moving / lum[0].length) * 100).toFixed(1), flashingPctOfMoving: +((flashing / Math.max(1, moving)) * 100).toFixed(3) };
      console.log(name, JSON.stringify(report[name]));
    }
    writeFileSync(join(out, 'water_motion.json'), JSON.stringify(report, null, 2));
  } finally {
    await browser.close();
    proc.kill();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
