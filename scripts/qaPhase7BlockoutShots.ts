/**
 * Phase 7B rev2 — Captures 10 block-out review screenshots of Nghịch Thiên thành into `docs/phase7_shots/`:
 *   1. `blockout_ground_median.png`         — from ground (+2 m, 550 m horiz offset) at median clearance (~1173 m)
 *   2. `blockout_ground_1500m.png`          — from ground (+2 m, 550 m horiz offset) at ~1500 m clearance
 *   3. `blockout_ground_horizon_median.png` — from ground (+2.5 m, ~2 km horiz, horizon + island) at median clearance
 *   4. `blockout_ground_horizon_1500m.png`  — from ground (+2.5 m, ~2 km horiz, horizon + island) at ~1500 m clearance
 *   5. `blockout_hero_ref_match.png`        — ground-level daylight 3/4 hero shot matching `upf78ydl55l51.jpg`
 *   6. `blockout_far_2km.png`               — 2 km 3/4 view at dawn (LOD1 + uprooted mountain underside + Gothic spires)
 *   7. `blockout_far_4km.png`               — 4 km 3/4 view at dawn (LOD2 silhouette)
 *   8. `blockout_far_6km.png`               — 6 km 3/4 view at dawn (imposter silhouette)
 *   9. `blockout_on_island_gate.png`        — player eye-level on South Forecourt looking across Bridge -> Gate -> Cathedral
 *  10. `blockout_on_island_overview.png`    — elevated 3/4 overview of the full 480 m asymmetric Gothic citadel
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { DEFAULT_SEED } from '../src/shared/constants.ts';
import { islandPose } from '../src/shared/floatingIsland.ts';
import { landmarkToWorld } from '../src/shared/meshLandmarks.ts';
import { getTerrainHeight } from '../src/shared/terrainMath.ts';
import { getRegionAt } from '../src/shared/worldTerrain.ts';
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

/**
 * Finds a flat dry ground camera spot at a 3/4 local angle (lx, lz) from the island
 * for the daylight reference-match hero shot (`upf78ydl55l51.jpg` framing).
 */
function findHeroRefSpot(
  targetClearance: number,
  localCamX: number,
  localCamZ: number,
): { t: number; clearance: number; camX: number; camY: number; camZ: number } {
  let best = { t: 0, err: Infinity, clearance: 0, camX: 0, camY: 0, camZ: 0 };
  for (let t = 0; t <= 86400; t += 30) {
    const p = islandPose(DEFAULT_SEED, t);
    const gIsland = getTerrainHeight(p.x, p.z, DEFAULT_SEED);
    if (gIsland < 4 || gIsland > 160) continue;
    const camW = landmarkToWorld(p, localCamX, 0, localCamZ);
    const gCam = getTerrainHeight(camW.x, camW.z, DEFAULT_SEED);
    if (gCam < 3 || gCam > 140 || Math.abs(gCam - gIsland) > 45) continue;
    // Check midpoint terrain so no tall mountain blocks the horizon strip
    const midX = (p.x + camW.x) * 0.5;
    const midZ = (p.z + camW.z) * 0.5;
    const gMid = getTerrainHeight(midX, midZ, DEFAULT_SEED);
    if (gMid > gCam + 45) continue;
    const clearance = p.y - gCam;
    const err = Math.abs(clearance - targetClearance);
    if (err < best.err) best = { t, err, clearance, camX: camW.x, camY: gCam, camZ: camW.z };
  }
  return best;
}

async function main(): Promise<void> {
  mkdirSync(OUT_DIR, { recursive: true });
  loadBakedTerrainNode();
  const is7c = process.argv.includes('--7c');
  const only45 = process.argv.includes('--only-45');
  const prefix = is7c ? '7c_' : 'blockout_';

  const medianSpot = findTimestampAtClearance(1173);
  const highSpot = findTimestampAtClearance(1500);
  // Find a 3/4 South-East ground vantage (~2.25 km horiz, clearance ~960 m) so the elevation angle is ~20 deg
  // and both the soaring white Gothic pyramid (+348 m) and the 5 uprooted mountain fangs (-328 m) read together.
  const heroSpot = findHeroRefSpot(960, 1280, 1850);
  console.log(`Median clearance spot: t=${medianSpot.t}s, clearance=${medianSpot.clearance.toFixed(1)} m (ground ${medianSpot.groundY.toFixed(1)} m)`);
  console.log(`1500 m clearance spot: t=${highSpot.t}s, clearance=${highSpot.clearance.toFixed(1)} m (ground ${highSpot.groundY.toFixed(1)} m)`);
  console.log(`Hero ref-match spot:   t=${heroSpot.t}s, clearance=${heroSpot.clearance.toFixed(1)} m (cam ground ${heroSpot.camY.toFixed(1)} m)`);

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
      tod: 'golden_hour' | 'dawn' | 'noon',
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
    const pHero = islandPose(DEFAULT_SEED, heroSpot.t);

    if (!only45) {
      // 1. From ground (+2 m, 550 m horiz offset, looking up at uprooted mountain underside) at median altitude (~1173 m)
      await capture(
        `${prefix}ground_median.png`,
        medianSpot.t,
        'golden_hour',
        [pMed.x - 350, medianSpot.camGroundY + 2, pMed.z + 425],
        [pMed.x, pMed.y - 80, pMed.z],
        48,
      );

      // 2. From ground (+2 m, same ~550 m horiz offset) at ~1500 m altitude (clear open side, no rock/tree occlusion)
      const gHighClear = getTerrainHeight(pHigh.x + 350, pHigh.z + 425, DEFAULT_SEED);
      await capture(
        `${prefix}ground_1500m.png`,
        highSpot.t,
        'golden_hour',
        [pHigh.x + 350, gHighClear + 2, pHigh.z + 425],
        [pHigh.x, pHigh.y - 80, pHigh.z],
        48,
      );

      // 2b/2c. Ground-level horizon-framed comparison (~2.0 km horiz on dry ground, +2.5 m eye height,
      // framing both ground/horizon at the bottom edge and the 480 m island overhead at median vs 1500 m!)
      const gHorizMed = getTerrainHeight(pMed.x - 1350, pMed.z + 1500, DEFAULT_SEED);
      await capture(
        `${prefix}ground_horizon_median.png`,
        medianSpot.t,
        'golden_hour',
        [pMed.x - 1350, Math.max(gHorizMed, 0) + 2.5, pMed.z + 1500],
        [pMed.x, pMed.y - 360, pMed.z],
        48,
      );
      const gHorizHigh = getTerrainHeight(pHigh.x - 1350, pHigh.z + 1500, DEFAULT_SEED);
      await capture(
        `${prefix}ground_horizon_1500m.png`,
        highSpot.t,
        'golden_hour',
        [pHigh.x - 1350, Math.max(gHorizHigh, 0) + 2.5, pHigh.z + 1500],
        [pHigh.x, pHigh.y - 440, pHigh.z],
        48,
      );

      // 2d. Hero reference-match shot: ground-level daylight (+3 m), island centered with ~35 deg 3/4 turn,
      // ground horizon strip along the bottom edge, matching `upf78ydl55l51.jpg` framing.
      const heroCamY = heroSpot.camY + 3.0;
      const heroHorizDist = Math.hypot(pHero.x - heroSpot.camX, pHero.z - heroSpot.camZ);
      const heroTgtY = heroCamY + heroHorizDist * Math.tan((15.5 * Math.PI) / 180);
      await capture(
        `${prefix}hero_ref_match.png`,
        heroSpot.t,
        'noon',
        [heroSpot.camX, heroCamY, heroSpot.camZ],
        [pHero.x, heroTgtY, pHero.z],
        36,
      );

      // Helper: offset in island-local frame so distant shots show the dramatic 3/4 South-East front facade + bridge + underside
      const localW = (p: ReturnType<typeof islandPose>, lx: number, ly: number, lz: number): [number, number, number] => {
        const w = landmarkToWorld(p, lx, ly, lz);
        return [w.x, w.y, w.z];
      };

      // 3. Far 2 km at dawn (3/4 front-low angle, seeing uprooted mountain underside, bridge, main gate & spires)
      const cam2k = localW(pMed, 1150, -450, 1630); // ~2000 m horizontal, looking up ~12 deg
      await capture(`${prefix}far_2km.png`, medianSpot.t, 'dawn', cam2k, localW(pMed, 0, -5, 0), 46);

      // 4. Far 4 km at dawn (LOD2)
      const cam4k = localW(pMed, 2300, -760, 3270); // ~4000 m horizontal
      await capture(`${prefix}far_4km.png`, medianSpot.t, 'dawn', cam4k, localW(pMed, 0, -5, 0), 46);

      // 5. Far 6 km at dawn (Imposter!)
      const cam6k = localW(pMed, 3450, -900, 4910); // ~6000 m horizontal
      await capture(`${prefix}far_6km.png`, medianSpot.t, 'dawn', cam6k, localW(pMed, 0, -5, 0), 46);

      // 6. On-island eye-level at South Forecourt looking across Stone Bridge -> Main Gate -> Grand Stair -> Cathedral
      await capture(
        `${prefix}on_island_gate.png`,
        medianSpot.t,
        'golden_hour',
        localW(pMed, 0, 5.0, 294),
        localW(pMed, 0, 92, -45),
        52,
      );

      // 7. On-island elevated 3/4 overview of the full asymmetric Gothic citadel
      await capture(
        `${prefix}on_island_overview.png`,
        medianSpot.t,
        'golden_hour',
        localW(pMed, 435, 325, 460),
        localW(pMed, -10, 62, -18),
        48,
      );
    }

    if (is7c) {
      // 11. NEW Phase 7C ground shot at ~4.5 km horizontal distance from open non-forest ground (zero tree occlusion!)
      // Check candidate timestamps where the observer at 4.5 km stands in open plains/steppe/desert (NOT dense forest [2],[13],[20],[8])
      // Strictly pick Region [11] (Red-Earth Steppe — guaranteed ZERO trees!) at ~4.25 km horizontal -> ~4.4 km slant (LOD2!)
      let spot45 = { t: medianSpot.t, camX: pMed.x - 2800, camY: 10, camZ: pMed.z + 3200, err: Infinity };
      for (let t = 0; t <= 86400; t += 180) {
        const p = islandPose(DEFAULT_SEED, t);
        const gI = getTerrainHeight(p.x, p.z, DEFAULT_SEED);
        if (gI < 5 || gI > 220) continue;
        for (let deg = 0; deg < 360; deg += 30) {
          const rad = (deg * Math.PI) / 180;
          const cx = p.x + Math.cos(rad) * 4250;
          const cz = p.z + Math.sin(rad) * 4250;
          const reg = getRegionAt(cx, cz, DEFAULT_SEED);
          if (reg !== '11') continue;
          const gC = getTerrainHeight(cx, cz, DEFAULT_SEED);
          if (gC < 8 || gC > 140) continue;
          const midG = getTerrainHeight((p.x + cx) * 0.5, (p.z + cz) * 0.5, DEFAULT_SEED);
          if (midG > gC + 50) continue;
          const err = Math.abs((p.y - gC) - 1150);
          if (err < spot45.err) spot45 = { t, camX: cx, camY: gC, camZ: cz, err };
        }
      }
      const p45 = islandPose(DEFAULT_SEED, spot45.t);
      const cam45Y = spot45.camY + 3.5;
      const horiz45 = Math.hypot(p45.x - spot45.camX, p45.z - spot45.camZ);
      const tgt45Y = cam45Y + horiz45 * Math.tan((12.0 * Math.PI) / 180);
      await capture(
        `${prefix}ground_4_5km.png`,
        spot45.t,
        'noon',
        [spot45.camX, cam45Y, spot45.camZ],
        [p45.x, tgt45Y, p45.z],
        34,
      );

      // 12. Noon ground-shadow check: aim directly at the exact sun-projected island shadow centre on dry plains!
      // At noon, sunDir = normalize(0.32, 0.87, -0.37) -> shadow shifts by (-0.368, +0.425) * dy.
      const gSh = getTerrainHeight(pHero.x, pHero.z, DEFAULT_SEED);
      const dySh = pHero.y - gSh;
      const shX = pHero.x - (0.32 / 0.87) * dySh;
      const shZ = pHero.z - (-0.37 / 0.87) * dySh;
      const gShCenter = getTerrainHeight(shX, shZ, DEFAULT_SEED);
      await capture(
        `${prefix}ground_shadow.png`,
        heroSpot.t,
        'noon',
        [shX + 760, gShCenter + 480, shZ + 820],
        [shX, gShCenter + 8, shZ],
        52,
      );
    }

    // Quick browser walk verification across all 4 ceremonial tiers via teleportOnto()
    const walkTests = await page.evaluate(async () => {
      const h = (window as unknown as Record<string, any>).__HUB_CITY__;
      const spots: Array<{ name: string; lx: number; lz: number }> = [
        { name: 'Forecourt', lx: 0, lz: 285 },
        { name: 'Tier1_Outer', lx: 0, lz: 155 },
        { name: 'Tier2_Mid', lx: 0, lz: 88 },
        { name: 'Tier3_Cathedral', lx: 0, lz: 28 },
      ];
      const out = [];
      for (const s of spots) {
        const res = await h.island.teleportOnto(s.lx, s.lz);
        for (let i = 0; i < 4; i++) await new Promise((r) => requestAnimationFrame(r));
        out.push({
          name: s.name,
          deckOffset: h.combat.player.y - res.pose.y,
        });
      }
      return out;
    });
    for (const wt of walkTests) {
      console.log(`  teleportOnto ${wt.name}: deck offset=${wt.deckOffset.toFixed(3)} m`);
    }
  } finally {
    await browser.close();
    server.proc.kill();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
