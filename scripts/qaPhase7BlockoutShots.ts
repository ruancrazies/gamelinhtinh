/**
 * Phase 7B — Captures block-out review screenshots of Nghịch Thiên thành into `docs/phase7_shots/`:
 *   1. `blockout_ground_median.png`    — from ground (+2 m, 550 m horiz offset) when island is at median clearance (~1173 m)
 *   2. `blockout_ground_1500m.png`     — from ground (+2 m, 550 m horiz offset) when island is at ~1500 m clearance
 *   3. `blockout_far_2km.png`          — 2 km view at dawn (LOD1/2 + inverted stalactite underside + citadel silhouette)
 *   4. `blockout_far_4km.png`          — 4 km view at dawn (LOD2 silhouette)
 *   5. `blockout_far_6km.png`          — 6 km view at dawn (imposter silhouette)
 *   6. `blockout_on_island_gate.png`   — player eye-level on South Forecourt looking across Stone Bridge -> Main Gate -> Sanctum
 *   7. `blockout_on_island_overview.png` — elevated 3/4 overview of the full 480 m tiered citadel layout
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { DEFAULT_SEED } from '../src/shared/constants.ts';
import { islandPose } from '../src/shared/floatingIsland.ts';
import { landmarkToWorld } from '../src/shared/meshLandmarks.ts';
import { getTerrainHeight } from '../src/shared/terrainMath.ts';
import { loadBakedTerrainNode } from './terrainNodeLoader.ts';

const OUT_DIR = resolve('docs/phase7_shots');
const WIDTH = 1920;
const HEIGHT = 1080;

function findChrome(): string {
  const pf = process.env.ProgramFiles ?? 'C:\\Program Files';
  const pf86 = process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)';
  const local = process.env.LOCALAPPDATA ?? '';
  const candidates = [
    process.env.CHROME_PATH ?? '',
    join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    join(local, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
  ];
  for (const c of candidates) if (c && existsSync(c)) return c;
  throw new Error('Could not find Chrome/Edge executable');
}

async function waitForHttp(url: string, timeoutMs = 20000): Promise<void> {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try {
      const r = await fetch(url);
      if (r.ok) return;
    } catch {
      /* starting */
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

function startPreview(port: number): { proc: ChildProcess; url: string } {
  const viteBin = resolve('node_modules/vite/bin/vite.js');
  const proc = spawn(process.execPath, [viteBin, 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
    stdio: 'ignore',
  });
  return { proc, url: `http://127.0.0.1:${port}` };
}

/** Finds a timestamp in [0, 86400] where the island flies over dry land near `targetClearance` metres above ground. */
function findTimestampAtClearance(targetClearance: number): { t: number; clearance: number; groundY: number; camGroundY: number } {
  let best = { t: 0, err: Infinity, clearance: 0, groundY: 0, camGroundY: 0 };
  for (let t = 0; t <= 86400; t += 15) {
    const p = islandPose(DEFAULT_SEED, t);
    const g = getTerrainHeight(p.x, p.z, DEFAULT_SEED);
    if (g < 5 || g > 250) continue; // prefer open dry plains/hills so ground view is natural
    // Also make sure a ground observer 550 m south-west stands on dry land at similar elevation
    const gCam = getTerrainHeight(p.x - 350, p.z + 425, DEFAULT_SEED);
    if (gCam < 2 || Math.abs(gCam - g) > 80) continue;
    const clearance = p.y - g;
    const err = Math.abs(clearance - targetClearance);
    if (err < best.err) best = { t, err, clearance, groundY: g, camGroundY: gCam };
  }
  return best;
}

async function main(): Promise<void> {
  mkdirSync(OUT_DIR, { recursive: true });
  loadBakedTerrainNode();

  const medianSpot = findTimestampAtClearance(1173);
  const highSpot = findTimestampAtClearance(1500);
  console.log(`Median clearance spot: t=${medianSpot.t}s, clearance=${medianSpot.clearance.toFixed(1)} m (ground ${medianSpot.groundY.toFixed(1)} m)`);
  console.log(`1500 m clearance spot: t=${highSpot.t}s, clearance=${highSpot.clearance.toFixed(1)} m (ground ${highSpot.groundY.toFixed(1)} m)`);

  const port = 4179;
  const server = startPreview(port);
  await waitForHttp(server.url);

  const browser = await chromium.launch({
    executablePath: findChrome(),
    headless: true,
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
    const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1 });
    page.on('pageerror', (e) => console.error('[pageerror]', e));
    page.on('console', (m) => { if (m.type() === 'error') console.error('[console.error]', m.text()); });
    await page.goto(`${server.url}/?ml=citadel&tier=high&tod=golden_hour&freeze=1&hud=0`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => Boolean((window as unknown as { __HUB_CITY__?: { isReady?: () => boolean } }).__HUB_CITY__?.isReady?.()), undefined, { timeout: 90000 });

    const capture = async (
      file: string,
      t: number,
      tod: 'golden_hour' | 'dawn',
      cam: [number, number, number],
      tgt: [number, number, number],
      fov = 46,
    ): Promise<void> => {
      const info = await page.evaluate(
        async ({ t, tod, cam, tgt, fov }) => {
          const h = (window as unknown as Record<string, any>).__HUB_CITY__;
          h.setToD(tod);
          h.island.freeze(true);
          h.island.setTime(t);
          await h.jumpToWorld(cam[0], cam[1], cam[2], tgt[0], tgt[1], tgt[2], fov);
          // Wait for wanted LOD GLB to finish streaming in
          const deadline = performance.now() + 10000;
          while (h.meshLandmarks.isLoading() && performance.now() < deadline) {
            await new Promise((r) => setTimeout(r, 40));
            h.meshLandmarks.update();
          }
          h.meshLandmarks.update();
          for (let i = 0; i < 8; i++) await new Promise((r) => requestAnimationFrame(r));
          return { stats: h.island.stats(), pose: h.island.pose() };
        },
        { t, tod, cam, tgt, fov },
      );
      const outPath = join(OUT_DIR, file);
      await page.screenshot({ path: outPath });
      console.log(`  saved ${file} | level=${info.stats?.level} dist=${info.stats?.distance?.toFixed(0)} m tris=${info.stats?.triangles}`);
    };

    const pMed = islandPose(DEFAULT_SEED, medianSpot.t);
    const pHigh = islandPose(DEFAULT_SEED, highSpot.t);

    // 1. From ground (+2 m, 550 m horiz offset, looking up at underside) at median altitude (~1173 m)
    await capture(
      'blockout_ground_median.png',
      medianSpot.t,
      'golden_hour',
      [pMed.x - 350, medianSpot.camGroundY + 2, pMed.z + 425],
      [pMed.x, pMed.y - 30, pMed.z],
      46,
    );

    // 2. From ground (+2 m, same 550 m horiz offset) at ~1500 m altitude (shifted 30 m clear of roadside tree)
    const gHighClear = getTerrainHeight(pHigh.x - 320, pHigh.z + 445, DEFAULT_SEED);
    await capture(
      'blockout_ground_1500m.png',
      highSpot.t,
      'golden_hour',
      [pHigh.x - 320, gHighClear + 2, pHigh.z + 445],
      [pHigh.x, pHigh.y - 30, pHigh.z],
      46,
    );

    // 2b/2c. Ground-level horizon-framed comparison (~2.0 km horiz on dry ground, +2 m eye height,
    // framing both ground/trees at the bottom edge and the 480 m island overhead at median vs 1500 m!)
    const gHorizMed = getTerrainHeight(pMed.x - 1350, pMed.z + 1500, DEFAULT_SEED);
    await capture(
      'blockout_ground_horizon_median.png',
      medianSpot.t,
      'golden_hour',
      [pMed.x - 1350, Math.max(gHorizMed, 0) + 2.5, pMed.z + 1500],
      [pMed.x, pMed.y - 360, pMed.z],
      48,
    );
    const gHorizHigh = getTerrainHeight(pHigh.x - 1350, pHigh.z + 1500, DEFAULT_SEED);
    await capture(
      'blockout_ground_horizon_1500m.png',
      highSpot.t,
      'golden_hour',
      [pHigh.x - 1350, Math.max(gHorizHigh, 0) + 2.5, pHigh.z + 1500],
      [pHigh.x, pHigh.y - 440, pHigh.z],
      48,
    );

    // Helper: offset in island-local frame so distant shots show the dramatic 3/4 South-East front facade + bridge + underside
    const localW = (p: ReturnType<typeof islandPose>, lx: number, ly: number, lz: number): [number, number, number] => {
      const w = landmarkToWorld(p, lx, ly, lz);
      return [w.x, w.y, w.z];
    };

    // 3. Far 2 km at dawn (3/4 front-low angle, seeing underside stalactites, bridge, main gate & spires)
    const cam2k = localW(pMed, 1150, -480, 1630); // ~2000 m horizontal, looking up ~13 deg
    await capture('blockout_far_2km.png', medianSpot.t, 'dawn', cam2k, localW(pMed, 0, -10, 0), 46);

    // 4. Far 4 km at dawn (LOD2)
    const cam4k = localW(pMed, 2300, -760, 3270); // ~4000 m horizontal
    await capture('blockout_far_4km.png', medianSpot.t, 'dawn', cam4k, localW(pMed, 0, -10, 0), 46);

    // 5. Far 6 km at dawn (Imposter!)
    const cam6k = localW(pMed, 3450, -900, 4910); // ~6000 m horizontal
    await capture('blockout_far_6km.png', medianSpot.t, 'dawn', cam6k, localW(pMed, 0, -10, 0), 46);

    // 6. On-island eye-level at South Forecourt looking across Stone Bridge -> Main Gate -> Grand Stair -> Sanctum
    await capture(
      'blockout_on_island_gate.png',
      medianSpot.t,
      'golden_hour',
      localW(pMed, 0, 4.5, 296),
      localW(pMed, 0, 52, -40),
      50,
    );

    // 7. On-island elevated 3/4 overview of the full tiered citadel
    await capture(
      'blockout_on_island_overview.png',
      medianSpot.t,
      'golden_hour',
      localW(pMed, 330, 235, 360),
      localW(pMed, 0, 20, -10),
      48,
    );

    // Quick browser walk verification on the citadel via teleportOnto()
    const walkTest = await page.evaluate(async () => {
      const h = (window as unknown as Record<string, any>).__HUB_CITY__;
      const res = await h.island.teleportOnto(0, 285);
      for (let i = 0; i < 6; i++) await new Promise((r) => requestAnimationFrame(r));
      return {
        playerY: h.combat.player.y,
        islandY: res.pose.y,
        diffFromDeck: h.combat.player.y - res.pose.y,
      };
    });
    console.log(`  teleportOnto check: playerY=${walkTest.playerY.toFixed(3)} m, islandY=${walkTest.islandY.toFixed(3)} m, deck offset=${walkTest.diffFromDeck.toFixed(3)} m`);
  } finally {
    await browser.close();
    server.proc.kill();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
