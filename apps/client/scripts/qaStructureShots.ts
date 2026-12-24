/**
 * Screenshots of every region structure from local viewpoints (needs a built client).
 *
 *   tsx apps/client/scripts/qaStructureShots.ts --out=dir [--only=id,id] [--tod=noon] [--tier=high] [--views=near|all] [--profile=dir]
 *
 * `--perf` measures instead: frame cost at the front view with and without the structures.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { STRUCTURE_SITES } from '../../../packages/shared/src/structurePlans.ts';

const require = createRequire(resolve('package.json'));
const { chromium } = require('playwright-core') as typeof import('playwright-core');
const arg = (n: string): string | undefined => process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3);

async function main(): Promise<void> {
  const out = resolve(arg('out') ?? 'structure_shots');
  mkdirSync(out, { recursive: true });
  const only = arg('only')?.split(',');
  const port = 5196;
  const proc = spawn(process.execPath, [resolve('node_modules/vite/bin/vite.js'), 'preview', 'apps/client', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { stdio: 'ignore' });
  for (let i = 0; i < 80; i++) {
    try { if ((await fetch(`http://127.0.0.1:${port}`)).ok) break; } catch { /* starting */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  const chrome = [process.env.CHROME_PATH, 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'].find((p) => p && existsSync(p));
  // a kept profile folder keeps compiled shaders: the first start takes a minute, later ones seconds
  const browser = await chromium.launchPersistentContext(arg('profile') ?? '', { viewport: { width: 1280, height: 720 }, executablePath: chrome, headless: true, args: ['--ignore-gpu-blocklist', '--use-gl=angle', '--use-angle=d3d11', '--headless=new'] });
  try {
    const page = await browser.newPage();
    page.on('pageerror', (e) => console.error('[PAGEERROR]', e.message));
    page.on('console', (m) => { if (m.type() === 'error') console.error('[console]', m.text().slice(0, 300)); });
    await page.goto(`http://127.0.0.1:${port}/?shot=S1&tier=${arg('tier') ?? 'high'}&freeze=1&hud=0`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction('Boolean(window.__HUB_CITY__ && window.__HUB_CITY__.isReady())', undefined, { timeout: 180000, polling: 500 });
    await page.evaluate(`window.__HUB_CITY__.setToD('${arg('tod') ?? 'noon'}')`);
    for (const s of STRUCTURE_SITES) {
      const id = s.site.id.replace('site_', '');
      if (only && !only.includes(id)) continue;
      const world = (lx: number, lz: number): [number, number] => [s.site.x + lx * Math.cos(s.ry) + lz * Math.sin(s.ry), s.site.z - lx * Math.sin(s.ry) + lz * Math.cos(s.ry)];
      const R = Math.min(s.reach, 150);
      // [name, camera x, z, height above ground, target x, z, target height]
      const views: Array<[string, number, number, number, number, number, number]> = [
        ['truoc', R * 0.25, R * 1.25 + 14, 14, 0, 0, 9],
        ['tren', -R * 0.9, R * 0.95, R * 0.75 + 12, 0, 0, 3],
      ];
      if (arg('views') === 'near') views.length = 0;
      if (arg('views')) {
        const a = s.plan.arrival;
        const l = Math.hypot(a.x, a.z) || 1;
        views.push(['gan', a.x, a.z, 2.2, a.x - (a.x / l) * 20, a.z - (a.z / l) * 20, 4]);
        for (const m of s.plan.modules) {
          if (m.k !== 'cave') continue;
          for (const r of m.rooms) {
            const [W, D] = [r.x1 - r.x0, r.z1 - r.z0];
            if (Math.min(W, D) < 9) continue;
            views.push([`phong_${r.id}`, r.x0 + W * 0.2, r.z1 - 1.6, Math.min(4, r.h * 0.55), r.x0 + W * 0.6, r.z0 + D * 0.2, 1.5]);
          }
        }
      }
      for (const [name, x, z, h, tx, tz, th] of views) {
        const [cx, cz] = world(x, z);
        const [gx, gz] = world(tx, tz);
        await page.evaluate(`(async () => {
          await window.__HUB_CITY__.jumpToPoint(${cx}, ${cz}, ${h}, ${gx}, ${gz}, ${th});
          for (let k = 0; k < 12; k++) await new Promise((r) => requestAnimationFrame(r));
        })()`);
        if (process.argv.includes('--perf')) {
          if (name !== 'truoc') continue;
          for (const on of [true, false]) {
            const r = await page.evaluate(`(async () => {
              window.__HUB_CITY__.setStructuresVisible(${on});
              const r = await window.__HUB_CITY__.measurePerf({ rafSampleFrames: 60, gpuSampleRuns: 2, gpuSampleFramesPerRun: 8, warmupFrames: 20 });
              window.__HUB_CITY__.setStructuresVisible(true);
              const s = window.__HUB_CITY__.getState();
              const t = r.timing;
              return 'gpu ' + t.gpuAvgMs.toFixed(2) + ' ms, cpu ' + t.cpuAvgMs.toFixed(2) + ' ms, frame ' + t.rafAvgMs.toFixed(1) + ' ms (p95 ' + t.rafP95Ms.toFixed(1) + '), ' + r.totalCalls + ' calls, ' + Math.round(r.totalTriangles / 1000) + 'k tris, scene ' + s.calls;
            })()`);
            console.log(id, on ? 'with   ' : 'without', r);
          }
          continue;
        }
        await page.screenshot({ path: join(out, `${id}_${name}.jpg`), type: 'jpeg', quality: 85 });
      }
      console.log(id);
    }
  } finally {
    await browser.close();
    proc.kill();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
