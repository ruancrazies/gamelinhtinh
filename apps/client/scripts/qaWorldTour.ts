/**
 * Memory and streaming check over the whole world (High tier):
 *   1. visits all 20 surface / sea regions in one session and reports VRAM after each (perfProbe estimate + tree imposter atlases);
 *   2. walks 900 m in steps of 0.25 m through a few regions and reports the cost of `BiomePropStreamer.update` per frame.
 *
 *   tsx apps/client/scripts/qaWorldTour.ts [--out=dir]
 */
import { spawn } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

const require = createRequire(resolve('package.json'));
const { chromium } = require('playwright-core') as typeof import('playwright-core');

const TOUR: Array<[string, number, number]> = [
  ['1', 2690, 1549], ['2', -6288, -2062], ['4', 8560, -6640], ['5', 1306, -8600], ['6', -14916, -55], ['6b', -12535, 15881], ['7', -9266, 13210],
  ['8', -1306, 14133], ['9', -7680, -7605], ['10', 14592, 13979], ['11', 5376, -2304], ['12', 13900, -6300], ['13', 8602, 13518], ['14', 23232, -1748],
  ['15', 16922, 1306], ['17', 2534, -14974], ['18', -9420, 8525], ['19', 2177, 6067], ['20', 6374, 6606], ['21', 14054, 8603], ['hub', 0, 60],
];
const WALKS = ['1', '7', '15', '18', '19', '20', '6'];

async function main(): Promise<void> {
  const out = resolve(process.argv.find((a) => a.startsWith('--out='))?.slice(6) ?? 'docs/phase4a_stage4_shots');
  const port = 5195;
  const proc = spawn(process.execPath, [resolve('node_modules/vite/bin/vite.js'), 'preview', 'apps/client', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { stdio: 'ignore' });
  for (let i = 0; i < 80; i++) {
    try { if ((await fetch(`http://127.0.0.1:${port}`)).ok) break; } catch { /* starting */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  const chrome = [process.env.CHROME_PATH, 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'].find((p) => p && existsSync(p));
  const browser = await chromium.launch({ executablePath: chrome, headless: true, args: ['--ignore-gpu-blocklist', '--use-gl=angle', '--use-angle=d3d11', '--headless=new'] });
  try {
    const page = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage();
    page.on('pageerror', (e) => console.error('[PAGEERROR]', e.message));
    page.on('console', (m) => { if (/context lost/i.test(m.text())) console.error('[CONTEXT]', m.text()); });
    await page.goto(`http://127.0.0.1:${port}/?shot=S1&tier=high&freeze=1&hud=0`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction('Boolean(window.__HUB_CITY__ && window.__HUB_CITY__.isReady())', undefined, { timeout: 90000 });
    await page.evaluate("window.__HUB_CITY__.setQuality('high')");

    const vram: Array<Record<string, number | string>> = [];
    for (const [id, x, z] of TOUR) {
      const r = await page.evaluate(`(async () => {
        const a = window.__HUB_CITY__;
        await a.jumpToPoint(${x}, ${z}, 2, ${x}, ${z - 100}, 5);
        for (let k = 0; k < 6; k++) await new Promise((r) => requestAnimationFrame(r));
        const p = await a.measurePerf({ rafSampleFrames: 4, gpuSampleRuns: 1, gpuSampleFramesPerRun: 2, warmupFrames: 2 });
        return { probeMB: p.vram.totalEstimatedMB, imposterMB: a.getFoliageStats().imposterMB, calls: p.totalCalls };
      })()`) as { probeMB: number; imposterMB: number; calls: number };
      if (r.calls === 0) throw new Error(`[${id}] 0 draw calls - WebGL context lost, measurement invalid`);
      const totalMB = +(r.probeMB + r.imposterMB).toFixed(1);
      vram.push({ region: id, ...r, totalMB });
      console.log(`[${id}]`.padEnd(6), `VRAM ${totalMB} MB (probe ${r.probeMB} + imposters ${r.imposterMB}) calls ${r.calls}`);
    }
    const max = Math.max(...vram.map((v) => v.totalMB as number));
    console.log(`MAX VRAM ${max} MB ${max <= 600 ? 'PASS' : 'FAIL'} (<= 600)`);

    const walks: Array<Record<string, number | string>> = [];
    for (const id of WALKS) {
      const [, x, z] = TOUR.find((t) => t[0] === id)!;
      const w = await page.evaluate(`(async () => {
        const a = window.__HUB_CITY__;
        await a.jumpToPoint(${x}, ${z}, 2, ${x}, ${z - 100}, 5); // also sets the camera height the walk keeps
        return a.profileFoliageWalk(${x}, ${z}, ${x}, ${z - 900}, 0.25);
      })()`) as Record<string, number>;
      walks.push({ region: id, ...w });
      console.log(`walk [${id}]`, JSON.stringify(w));
    }
    writeFileSync(join(out, 'world_tour_report.json'), JSON.stringify({ vram, maxMB: max, walks }, null, 2));
  } finally {
    await browser.close();
    proc.kill();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
