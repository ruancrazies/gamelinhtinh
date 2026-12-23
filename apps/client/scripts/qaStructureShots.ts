/**
 * Screenshots of every region structure from local viewpoints (needs a built client).
 *
 *   tsx apps/client/scripts/qaStructureShots.ts --out=dir [--only=id,id] [--tod=noon] [--tier=high]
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
  const browser = await chromium.launch({ executablePath: chrome, headless: true, args: ['--ignore-gpu-blocklist', '--use-gl=angle', '--use-angle=d3d11', '--headless=new'] });
  try {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
    page.on('pageerror', (e) => console.error('[PAGEERROR]', e.message));
    page.on('console', (m) => { if (m.type() === 'error') console.error('[console]', m.text().slice(0, 300)); });
    await page.goto(`http://127.0.0.1:${port}/?shot=S1&tier=${arg('tier') ?? 'high'}&freeze=1&hud=0`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction('Boolean(window.__HUB_CITY__ && window.__HUB_CITY__.isReady())', undefined, { timeout: 90000 });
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
      for (const [name, x, z, h, tx, tz, th] of views) {
        const [cx, cz] = world(x, z);
        const [gx, gz] = world(tx, tz);
        await page.evaluate(`(async () => {
          await window.__HUB_CITY__.jumpToPoint(${cx}, ${cz}, ${h}, ${gx}, ${gz}, ${th});
          for (let k = 0; k < 12; k++) await new Promise((r) => requestAnimationFrame(r));
        })()`);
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
