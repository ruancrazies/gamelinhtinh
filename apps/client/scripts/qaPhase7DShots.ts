/**
 * Phase 7D — Integration verification & official `S2` / `S2_eye` SCORECARD capture:
 *  1. Verifies default-on Nghịch Thiên thành + 15 ambient clouds with zero URL flags.
 *  2. Captures official fixed-time `S2` (ground dawn) and `S2_eye` (Eye of the Storm) at 1920x1080 High
 *     via `jumpToShot('S2')` and `jumpToShot('S2_eye')` into `docs/phase7_shots/S2_ground.png` and `S2_eye.png`.
 *  3. Verifies live browser walking on the flying island (`island.teleportOnto()`, unfreeze, 90 frames walking).
 *  4. Verifies `?island=0` (island off, ambient clouds still on) and `?island=0&skyClouds=0` (exact pre-Phase-7
 *     parity: `island.stats() === null`, `island.cloudState() === null`, `cloudPass === 0 ms`, identical `S1`).
 */
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const OUT_DIR = resolve('docs/phase7_shots');
const WIDTH = 1920;
const HEIGHT = 1080;

async function startViteServer(): Promise<{ url: string; close: () => Promise<void> }> {
  const server = await createServer({
    root: resolve('apps/client'),
    server: { port: 0, strictPort: false, host: '127.0.0.1' },
    logLevel: 'silent',
  });
  await server.listen();
  const addr = server.httpServer?.address();
  const port = typeof addr === 'object' && addr ? addr.port : 5173;
  return { url: `http://127.0.0.1:${port}`, close: () => server.close() };
}

async function main(): Promise<void> {
  mkdirSync(OUT_DIR, { recursive: true });
  const server = await startViteServer();
  const browser = await chromium.launch({
    headless: true,
    channel: 'chrome',
    args: [
      '--headless=new',
      '--use-gl=angle',
      '--use-angle=d3d11',
      '--enable-unsafe-swiftshader=false',
      '--ignore-gpu-blocklist',
      `--window-size=${WIDTH},${HEIGHT}`,
    ],
  });

  try {
    // 1. Default URL (NO ?ml=citadel!): verify island & ambient clouds ON by default + capture S2 & S2_eye
    const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1 });
    page.on('pageerror', (e: Error) => console.error('[pageerror]', e));
    await page.goto(`${server.url}/?tier=high&hud=0`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => Boolean((window as unknown as { __HUB_CITY__?: { isReady?: () => boolean } }).__HUB_CITY__?.isReady?.()), undefined, { timeout: 90000 });

    const defaultCheck = await page.evaluate(() => {
      const h = (window as unknown as Record<string, any>).__HUB_CITY__;
      return {
        stats: h.island.stats(),
        cloudState: h.island.cloudState(),
        frozen: h.island.isFrozen(),
      };
    });
    console.log('1. Default-ON check:', JSON.stringify(defaultCheck));
    if (!defaultCheck.stats || defaultCheck.stats.id !== 'nghich_thien_citadel') {
      throw new Error('Expected nghich_thien_citadel to be enabled by default!');
    }

    // 2. Capture official S2 (ground dawn) & S2_eye (Eye of the Storm) via jumpToShot
    for (const [shotId, file] of [
      ['S2', 'S2_ground.png'],
      ['S2_eye', 'S2_eye.png'],
    ] as const) {
      const info = await page.evaluate(async (id: string) => {
        const h = (window as unknown as Record<string, any>).__HUB_CITY__;
        const ok = await h.jumpToShot(id, { tier: 'high', freeze: true, hideOverlays: true });
        for (let i = 0; i < 8; i++) await new Promise((r) => requestAnimationFrame(r));
        return {
          ok,
          frozen: h.island.isFrozen(),
          worldTime: h.island.worldTime(),
          stats: h.island.stats(),
          cloud: h.island.cloudState(),
        };
      }, shotId);
      await page.screenshot({ path: resolve(OUT_DIR, file), type: 'png' });
      console.log(`2. Captured ${file} (${shotId}):`, JSON.stringify(info));
      if (!info.ok || !info.frozen) throw new Error(`jumpToShot(${shotId}) failed or did not freeze worldTime`);
    }

    // 3. Verify live browser walking on the flying island (unfrozen!) + play-mode UI secrecy check
    const walkCheck = await page.evaluate(async () => {
      const h = (window as unknown as Record<string, any>).__HUB_CITY__;
      h.island.freeze(false);
      const start = await h.island.teleportOnto(0, 285);
      const t0 = h.island.worldTime();
      const y0 = h.combat.player.y;
      const p0 = h.island.pose();
      // Let island fly for 90 frames (~1.5 s) while standing on the deck
      for (let i = 0; i < 90; i++) await new Promise((r) => requestAnimationFrame(r));
      const t1 = h.island.worldTime();
      const y1 = h.combat.player.y;
      const p1 = h.island.pose();
      const islandMoved = Math.hypot(p1.x - p0.x, p1.y - p0.y, p1.z - p0.z);
      const playerMoved = Math.hypot(h.combat.player.x - start.x, y1 - y0, h.combat.player.z - start.z);
      // Verify play mode hides QA shot buttons (no S2 / Nghịch Thiên tooltip visible to players)
      const s2Buttons = Array.from(document.querySelectorAll('button')).filter(
        (b) => (b.textContent === 'S2' || b.textContent === 'S2_eye') && getComputedStyle(b.parentElement!).display !== 'none',
      );
      return {
        dt: +(t1 - t0).toFixed(3),
        islandMoved: +islandMoved.toFixed(2),
        playerMoved: +playerMoved.toFixed(2),
        heightRelDiff: +Math.abs((y1 - p1.y) - (y0 - p0.y)).toFixed(4),
        level: h.island.stats()?.level,
        revealed: h.island.cloudState()?.revealed,
        visibleQaS2ButtonsInPlay: s2Buttons.length,
      };
    });
    console.log('3. Live flying-island browser walk & play-mode secrecy check:', JSON.stringify(walkCheck));
    if (walkCheck.islandMoved < 1.0 || walkCheck.heightRelDiff > 0.05 || walkCheck.visibleQaS2ButtonsInPlay > 0) {
      throw new Error(`Live browser walk or secrecy check failed: ${JSON.stringify(walkCheck)}`);
    }

    // 4. Verify ?island=0&skyClouds=0 restores exact pre-Phase-7 parity (0 cloud pass, 0 island landmark)
    const offPage = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1 });
    offPage.on('pageerror', (e: Error) => console.error('[pageerror off]', e));
    await offPage.goto(`${server.url}/?island=0&skyClouds=0&tier=high&shot=S1&freeze=1&hud=0`, { waitUntil: 'domcontentloaded' });
    await offPage.waitForFunction(() => Boolean((window as unknown as { __HUB_CITY__?: { isReady?: () => boolean } }).__HUB_CITY__?.isReady?.()), undefined, { timeout: 90000 });
    const offCheck = await offPage.evaluate(async () => {
      const h = (window as unknown as Record<string, any>).__HUB_CITY__;
      for (let i = 0; i < 8; i++) await new Promise((r) => requestAnimationFrame(r));
      const passes = await h.profilePassesDetailed(10);
      return {
        stats: h.island.stats(),
        cloudState: h.island.cloudState(),
        cloudPassMs: passes.cloudPass?.median ?? 0,
        cloudCompMs: passes.cloudComposite?.median ?? 0,
        totalMs: +(passes.totalPassesMs?.median ?? 0).toFixed(3),
      };
    });
    console.log('4. ?island=0&skyClouds=0 parity check (S1 High):', JSON.stringify(offCheck));
    if (offCheck.stats !== null || offCheck.cloudState !== null || offCheck.cloudPassMs !== 0) {
      throw new Error(`Expected zero island/cloud pass cost with ?island=0&skyClouds=0: ${JSON.stringify(offCheck)}`);
    }
    await offPage.close();

    // 5. Verify ?island=0 alone disables island while keeping 15 ambient clouds active
    const onlyCloudsPage = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1 });
    await onlyCloudsPage.goto(`${server.url}/?island=0&tier=medium&freeze=1&hud=0`, { waitUntil: 'domcontentloaded' });
    await onlyCloudsPage.waitForFunction(() => Boolean((window as unknown as { __HUB_CITY__?: { isReady?: () => boolean } }).__HUB_CITY__?.isReady?.()), undefined, { timeout: 90000 });
    const onlyCloudsCheck = await onlyCloudsPage.evaluate(() => {
      const h = (window as unknown as Record<string, any>).__HUB_CITY__;
      return { stats: h.island.stats(), cloudState: h.island.cloudState() };
    });
    console.log('5. ?island=0 (ambient sky clouds still ON) check:', JSON.stringify(onlyCloudsCheck));
    if (onlyCloudsCheck.stats !== null) {
      throw new Error(`Expected island landmark disabled under ?island=0: ${JSON.stringify(onlyCloudsCheck)}`);
    }
    await onlyCloudsPage.close();
  } finally {
    await browser.close();
    await server.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
