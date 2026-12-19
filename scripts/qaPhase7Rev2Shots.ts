/**
 * Phase 7C rev2 — Captures all 17 Mana Cloud Shell & Eye-of-the-Storm review screenshots into `docs/phase7_shots/7c2_*.png`:
 *   1. `7c2_ground_noon.png`       — ground view at noon with nearby regular sky clouds
 *   2. `7c2_ground_dawn.png`       — ground view at dawn with nearby regular sky clouds
 *   3. `7c2_ground_sunset.png`     — ground view at sunset with nearby regular sky clouds
 *   4. `7c2_ground_night.png`      — ground view at night (`dusk`, nightFactor=0.96) with faint core rune gleam
 *   5. `7c2_far_2km.png`           — 2 km outside cloud shell (verifies 0 citadel draw calls / tris)
 *   6. `7c2_far_4km.png`           — 4 km outside cloud shell (aerial haze blend)
 *   7. `7c2_far_6km.png`           — 6 km outside cloud shell (aerial haze blend)
 *   8. `7c2_ground_underneath.png` — looking straight up from ground directly beneath cloud belly
 *   9. `7c2_entry_1_outside.png`   — entry sequence frame 1/5 (outside approaching cloud wall)
 *  10. `7c2_entry_2_edge.png`      — entry sequence frame 2/5 (outer wisps, citadel still hidden)
 *  11. `7c2_entry_3_dense.png`     — entry sequence frame 3/5 (dense opaque white-out at reveal switch)
 *  12. `7c2_entry_4_emerging.png`  — entry sequence frame 4/5 (mist parting as citadel emerges)
 *  13. `7c2_entry_5_inside.png`    — entry sequence frame 5/5 (fully inside eye of the storm)
 *  14. `7c2_inside_eye_up.png`     — inside the eye looking up (open sky + towering cloud wall + spire)
 *  15. `7c2_inside_gate.png`       — on-island Forecourt -> Bridge -> Main Gate -> Cathedral (lancets & rose windows)
 *  16. `7c2_inside_overview.png`   — elevated overview inside the eye showing citadel + cloud ring
 *  17. `7c2_cloud_shadow.png`      — 420 m above open sunlit ground at noon showing full cloud-shaped shadow + soft edges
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

/** Finds an open-plains timestamp (Region 11 or low-relief dry land, no dense forests) near `targetClearance`. */
function findOpenPlainsSpot(targetClearance: number): { t: number; clearance: number; groundY: number; camX: number; camZ: number; camY: number } {
  let best = { t: 0, err: Infinity, clearance: 0, groundY: 0, camX: 0, camZ: 0, camY: 0 };
  for (let t = 0; t <= 86400; t += 60) {
    const p = islandPose(DEFAULT_SEED, t);
    const gI = getTerrainHeight(p.x, p.z, DEFAULT_SEED);
    if (gI < 6 || gI > 180) continue;
    const regI = getRegionAt(p.x, p.z, DEFAULT_SEED);
    // Prefer open steppe / plains / valley (avoid dense forests 2, 8, 13, 20)
    if (regI === '2' || regI === '8' || regI === '13' || regI === '20') continue;
    const camX = p.x - 1350;
    const camZ = p.z + 1500;
    const regC = getRegionAt(camX, camZ, DEFAULT_SEED);
    if (regC === '2' || regC === '8' || regC === '13' || regC === '20') continue;
    const gC = getTerrainHeight(camX, camZ, DEFAULT_SEED);
    if (gC < 6 || gC > 160 || Math.abs(gC - gI) > 60) continue;
    const clearance = p.y - gI;
    const err = Math.abs(clearance - targetClearance) + (regI === '11' ? 0 : 60);
    if (err < best.err) best = { t, err, clearance, groundY: gI, camX, camZ, camY: gC };
  }
  return best;
}

/** Finds a timestamp near `baseT` where the deterministic nighttime rune pulse is gently peaking (`wave > 0.90`). */
function findRunePulseTime(baseT: number): number {
  let bestT = baseT;
  let bestW = -1;
  for (let dt = 0; dt <= 180; dt += 0.25) {
    const t = baseT + dt;
    const w = Math.sin(t * 0.42) * Math.sin(t * 0.71 + 1.45);
    if (w > bestW) {
      bestW = w;
      bestT = t;
    }
  }
  return bestT;
}

/** Finds a flat open sunlit plain under the noon cloud shadow so the shadow + soft edges read with maximum clarity. */
function findShadowPlainSpot(): { t: number; shadowX: number; shadowZ: number; groundY: number } {
  // Noon sunDir in SkyAtmosphere.ts: normalize(0.32, 0.87, -0.37)
  const sunLen = Math.hypot(0.32, 0.87, -0.37);
  const sx = 0.32 / sunLen;
  const sy = 0.87 / sunLen;
  const sz = -0.37 / sunLen;

  let best = { t: 0, score: Infinity, shadowX: 0, shadowZ: 0, groundY: 0 };
  for (let t = 0; t <= 86400; t += 120) {
    const p = islandPose(DEFAULT_SEED, t);
    const g0 = getTerrainHeight(p.x, p.z, DEFAULT_SEED);
    if (g0 < 10 || g0 > 180) continue;
    const k = (p.y - g0) / sy;
    const shX = p.x - sx * k;
    const shZ = p.z - sz * k;
    const reg = getRegionAt(shX, shZ, DEFAULT_SEED);
    // Prefer open steppe / desert / bright highland plains where shadow contrast is razor clear
    if (reg !== '11' && reg !== '5' && reg !== '14') continue;
    const gS = getTerrainHeight(shX, shZ, DEFAULT_SEED);
    if (gS < 10 || gS > 180) continue;
    // Check flatness across 900 m radius so shadow lies cleanly on an open plain
    let maxSlope = 0;
    for (const [dx, dz] of [[500, 0], [-500, 0], [0, 500], [0, -500], [350, 350], [-350, -350]]) {
      maxSlope = Math.max(maxSlope, Math.abs(getTerrainHeight(shX + dx, shZ + dz, DEFAULT_SEED) - gS));
    }
    const score = maxSlope + (reg === '11' ? 0 : 25) + Math.abs((p.y - gS) - 1150) * 0.05;
    if (score < best.score) best = { t, score, shadowX: shX, shadowZ: shZ, groundY: gS };
  }
  return best;
}

async function main(): Promise<void> {
  mkdirSync(OUT_DIR, { recursive: true });
  loadBakedTerrainNode();

  const filter = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const want = (name: string): boolean => filter.length === 0 || filter.some((f) => name.includes(f));

  const spot = findOpenPlainsSpot(1170);
  const tNight = findRunePulseTime(spot.t);
  const shadowSpot = findShadowPlainSpot();
  console.log(`Open-plains spot: t=${spot.t}s (night rune peak t=${tNight.toFixed(2)}s), clearance=${spot.clearance.toFixed(1)} m`);
  console.log(`Shadow plain spot: t=${shadowSpot.t}s, shadow=(${shadowSpot.shadowX.toFixed(0)}, ${shadowSpot.shadowZ.toFixed(0)}), g=${shadowSpot.groundY.toFixed(1)} m`);

  const port = 4181;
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
    await page.goto(`${server.url}/?ml=citadel&tier=high&tod=noon&freeze=1&hud=0`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => Boolean((window as unknown as { __HUB_CITY__?: { isReady?: () => boolean } }).__HUB_CITY__?.isReady?.()), undefined, { timeout: 90000 });

    type Tod = 'noon' | 'dawn' | 'sunset' | 'dusk' | 'golden_hour' | 'twilight';

    const capture = async (
      file: string,
      t: number,
      tod: Tod,
      cam: [number, number, number],
      tgt: [number, number, number],
      fov = 48,
    ): Promise<{ level: string; triangles: number; revealed: boolean; dEntry: number; eyeOpen: number; wallClose: number }> => {
      const info = await page.evaluate(
        async ({ t, tod, cam, tgt, fov }) => {
          const h = (window as unknown as Record<string, any>).__HUB_CITY__;
          h.setToD(tod);
          h.island.freeze(true);
          h.island.setTime(t);
          await h.jumpToWorld(cam[0], cam[1], cam[2], tgt[0], tgt[1], tgt[2], fov);
          const deadline = performance.now() + 10000;
          while (h.meshLandmarks.isLoading() && performance.now() < deadline) {
            await new Promise((r) => setTimeout(r, 40));
            h.meshLandmarks.update();
          }
          h.meshLandmarks.update();
          for (let i = 0; i < 8; i++) await new Promise((r) => requestAnimationFrame(r));
          const stats = h.island.stats();
          const cs = h.island.cloudState();
          return {
            level: stats?.level ?? 'none',
            triangles: stats?.triangles ?? 0,
            revealed: Boolean(cs?.revealed),
            dEntry: Number(cs?.dEntry ?? 99),
            eyeOpen: Number(cs?.eyeOpen ?? 0),
            wallClose: Number(cs?.wallClose ?? 0),
          };
        },
        { t, tod, cam, tgt, fov },
      );
      await page.screenshot({ path: join(OUT_DIR, file) });
      console.log(
        `  saved ${file.padEnd(28)} | level=${info.level.padEnd(11)} tris=${String(info.triangles).padStart(5)} rev=${info.revealed ? 'Y' : 'N'} dE=${info.dEntry.toFixed(2)} eye=${info.eyeOpen.toFixed(2)} wall=${info.wallClose.toFixed(2)}`,
      );
      return info;
    };

    const pMed = islandPose(DEFAULT_SEED, spot.t);
    const pNight = islandPose(DEFAULT_SEED, tNight);
    const localW = (p: ReturnType<typeof islandPose>, lx: number, ly: number, lz: number): [number, number, number] => {
      const w = landmarkToWorld(p, lx, ly, lz);
      return [w.x, w.y, w.z];
    };

    // 1..4. Ground shots at noon, dawn, sunset, night — framing giant Mana Cloud Shell + nearby regular sky clouds!
    const groundCam: [number, number, number] = [spot.camX, spot.camY + 3.0, spot.camZ];
    const groundTgt: [number, number, number] = [pMed.x + 180, pMed.y - 260, pMed.z - 120];
    if (want('ground_noon')) await capture('7c2_ground_noon.png', spot.t, 'noon', groundCam, groundTgt, 56);
    if (want('ground_dawn')) await capture('7c2_ground_dawn.png', spot.t, 'dawn', groundCam, groundTgt, 56);
    if (want('ground_sunset')) await capture('7c2_ground_sunset.png', spot.t, 'sunset', groundCam, groundTgt, 56);
    if (want('ground_night')) {
      const nightCam: [number, number, number] = [spot.camX, spot.camY + 3.0, spot.camZ];
      const nightTgt: [number, number, number] = [pNight.x + 180, pNight.y - 260, pNight.z - 120];
      await capture('7c2_ground_night.png', tNight, 'dusk', nightCam, nightTgt, 56);
    }

    // 5..7. Far 2 km, 4 km, 6 km outside cloud shell (verifies 0 citadel triangles / draw calls!)
    if (want('far_2km')) {
      const st = await capture('7c2_far_2km.png', spot.t, 'golden_hour', localW(pMed, 1180, -320, 1620), localW(pMed, 0, 20, 0), 48);
      if (st.triangles !== 0 || st.revealed) throw new Error(`7c2_far_2km leaked citadel! ${JSON.stringify(st)}`);
    }
    if (want('far_4km')) {
      const st = await capture('7c2_far_4km.png', spot.t, 'golden_hour', localW(pMed, 2360, -560, 3240), localW(pMed, 0, 20, 0), 48);
      if (st.triangles !== 0 || st.revealed) throw new Error(`7c2_far_4km leaked citadel! ${JSON.stringify(st)}`);
    }
    if (want('far_6km')) {
      const st = await capture('7c2_far_6km.png', spot.t, 'golden_hour', localW(pMed, 3540, -720, 4860), localW(pMed, 0, 20, 0), 48);
      if (st.triangles !== 0 || st.revealed) throw new Error(`7c2_far_6km leaked citadel! ${JSON.stringify(st)}`);
    }

    // 8. Straight up from ground directly beneath cloud belly
    if (want('underneath')) {
      const gUnder = getTerrainHeight(pMed.x + 40, pMed.z + 60, DEFAULT_SEED);
      const st = await capture('7c2_ground_underneath.png', spot.t, 'noon', [pMed.x + 40, gUnder + 2.5, pMed.z + 60], [pMed.x, pMed.y, pMed.z], 60);
      if (st.triangles !== 0 || st.revealed) throw new Error(`7c2_ground_underneath leaked citadel! ${JSON.stringify(st)}`);
    }

    // 9..13. 5-frame horizontal entry sequence piercing the cloud wall along South-East approach into Eye of the Storm
    // Run in exact inward order so hysteresis behaves identically to live flight!
    const dirX = 0.52;
    const dirZ = 0.854;
    const entryFrames: readonly [string, number][] = [
      ['7c2_entry_1_outside.png', 670],  // dEntry = 1.29 (outside towering cloud wall)
      ['7c2_entry_2_edge.png', 512],     // dEntry = 0.98 (outer wisps, citadel still 0 tris)
      ['7c2_entry_3_dense.png', 437],    // dEntry = 0.840 (peak dense white-out cloud wall!)
      ['7c2_entry_4_emerging.png', 406], // dEntry = 0.781 (luminous mist parting around spires!)
      ['7c2_entry_5_inside.png', 305],   // dEntry = 0.587 (fully inside the Eye of the Storm!)
    ];
    for (const [fname, rad] of entryFrames) {
      if (!want('entry') && !want(fname)) continue;
      await capture(
        fname,
        spot.t,
        'golden_hour',
        localW(pMed, dirX * rad, 72, dirZ * rad),
        localW(pMed, -12, 92, -32),
        52,
      );
    }

    // Programmatic hysteresis verification (camera-driven enter < 0.82, stay revealed at 0.85, conceal > 0.88)
    if (filter.length === 0 || want('hysteresis')) {
      const hyst = await page.evaluate(async ({ pMed, tSpot }) => {
        const h = (window as unknown as Record<string, any>).__HUB_CITY__;
        h.island.freeze(true);
        h.island.setTime(tSpot);
        const c = Math.cos(pMed.rotationY);
        const s = Math.sin(pMed.rotationY);
        const radii = [490, 442, 410, 442, 475];
        const results: Array<{ revealed: boolean; dEntry: number }> = [];
        for (const r of radii) {
          const wx = pMed.x + r * s;
          const wy = pMed.y + 60;
          const wz = pMed.z + r * c;
          await h.jumpToWorld(wx, wy, wz, pMed.x, pMed.y + 60, pMed.z, 50);
          h.meshLandmarks.update();
          results.push(h.island.cloudState());
        }
        return results;
      }, { pMed, tSpot: spot.t });
      const [sOut, sMidIn, sIn, sMidOut, sExit] = hyst;
      const ok = !sOut.revealed && !sMidIn.revealed && sIn.revealed && sMidOut.revealed && !sExit.revealed;
      console.log(`  hysteresis check: ${ok ? 'OK' : 'FAIL'} (out=${sOut.revealed}, in@0.85=${sMidIn.revealed}, in@0.79=${sIn.revealed}, out@0.85=${sMidOut.revealed}, exit@0.91=${sExit.revealed})`);
      if (!ok) throw new Error('ManaCloudShell hysteresis check failed!');
    }

    // 14. Inside Eye of the Storm looking UP (open blue sky overhead ringed by towering sunlit cloud walls + Cathedral spire!)
    if (want('eye_up')) {
      await capture(
        '7c2_inside_eye_up.png',
        spot.t,
        'golden_hour',
        localW(pMed, 0, 26, 78),
        localW(pMed, -6, 290, -25),
        74,
      );
    }

    // 15. Inside on-island Gate & Cathedral close-up (verifies real carved Gothic lancets, rose windows & cornices)
    if (want('inside_gate')) {
      await capture(
        '7c2_inside_gate.png',
        spot.t,
        'golden_hour',
        localW(pMed, 0, 5.5, 292),
        localW(pMed, 0, 92, -45),
        52,
      );
    }

    // 16. Inside elevated overview (strictly inside dEntry < 0.70 so eyeOpen=1, full citadel framed by towering cloud ring!)
    if (want('inside_overview')) {
      await capture(
        '7c2_inside_overview.png',
        spot.t,
        'golden_hour',
        localW(pMed, 225, 230, 265),
        localW(pMed, -12, 68, -20),
        58,
      );
    }

    // 17. Cloud-shaped ground shadow from 480 m above open sunlit plain at noon (showing ALL edges of the multi-lobe cloud shadow)
    if (want('shadow')) {
      await capture(
        '7c2_cloud_shadow.png',
        shadowSpot.t,
        'noon',
        [shadowSpot.shadowX - 580, shadowSpot.groundY + 480, shadowSpot.shadowZ + 820],
        [shadowSpot.shadowX, shadowSpot.groundY, shadowSpot.shadowZ],
        58,
      );
    }

    console.log('Phase 7C rev2 screenshot capture complete.');
  } finally {
    await browser.close();
    server.proc.kill();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
