/**
 * Phase 7C rev3 — Captures all review screenshots into `docs/phase7_shots/7c3_*.png`:
 *   - Ground views (`noon`, `dawn`, `sunset`, `night`) — each framing the giant Mana Cloud Shell + >= 1 drifting ambient cumulus cloud
 *   - Far views (`2 km`, `4 km`, `6 km`) — each framing the giant Mana Cloud Shell + >= 1 ambient cumulus cloud
 *   - Straight up from underneath (`7c3_ground_underneath.png`) — verifying crisp cumulus underside structure + ambient cloud
 *   - Entry emerging (`7c3_entry_4_emerging.png`) — verifying zero woven-grid artifacts & depth-aware spire edge preservation
 *   - Inside gate & cathedral (`7c3_inside_gate.png`) — verifying sharp two-centered pointed Gothic arches & 12-spoke cathedral rose windows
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

function findOpenPlainsSpot(targetClearance: number): { t: number; clearance: number; groundY: number; camX: number; camZ: number; camY: number } {
  let best = { t: 0, err: Infinity, clearance: 0, groundY: 0, camX: 0, camZ: 0, camY: 0 };
  for (let t = 0; t <= 86400; t += 60) {
    const p = islandPose(DEFAULT_SEED, t);
    const gI = getTerrainHeight(p.x, p.z, DEFAULT_SEED);
    if (gI < 6 || gI > 180) continue;
    const regI = getRegionAt(p.x, p.z, DEFAULT_SEED);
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

async function main(): Promise<void> {
  mkdirSync(OUT_DIR, { recursive: true });
  loadBakedTerrainNode();

  const filter = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const want = (name: string): boolean => filter.length === 0 || filter.some((f) => name.includes(f));

  const spot = findOpenPlainsSpot(1170);
  const tNight = findRunePulseTime(spot.t);
  console.log(`Open-plains spot: t=${spot.t}s (night rune peak t=${tNight.toFixed(2)}s), clearance=${spot.clearance.toFixed(1)} m`);

  const port = 4184;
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

    type Tod = 'noon' | 'dawn' | 'sunset' | 'dusk' | 'golden_hour';
    const capture = async (
      file: string,
      t: number,
      tod: Tod,
      cam: [number, number, number],
      tgt: [number, number, number],
      fov = 56,
    ): Promise<void> => {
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
          return { level: stats?.level ?? 'none', tris: stats?.triangles ?? 0, rev: Boolean(cs?.revealed), dE: Number(cs?.dEntry ?? 99) };
        },
        { t, tod, cam, tgt, fov },
      );
      await page.screenshot({ path: join(OUT_DIR, file) });
      console.log(`  saved ${file.padEnd(28)} | level=${info.level.padEnd(11)} tris=${String(info.tris).padStart(5)} rev=${info.rev ? 'Y' : 'N'} dE=${info.dE.toFixed(2)}`);
    };

    const pMed = islandPose(DEFAULT_SEED, spot.t);
    const pNight = islandPose(DEFAULT_SEED, tNight);
    const localW = (p: ReturnType<typeof islandPose>, lx: number, ly: number, lz: number): [number, number, number] => {
      const w = landmarkToWorld(p, lx, ly, lz);
      return [w.x, w.y, w.z];
    };

    // 1..4. Ground views (noon, dawn, sunset, night) — EXACT same camera as 7c2 for side-by-side comparison + nearby ambient clouds!
    const groundCam: [number, number, number] = [spot.camX, spot.camY + 3.0, spot.camZ];
    const groundTgt: [number, number, number] = [pMed.x + 180, pMed.y - 260, pMed.z - 120];
    if (want('ground_noon')) await capture('7c3_ground_noon.png', spot.t, 'noon', groundCam, groundTgt, 56);
    if (want('ground_dawn')) await capture('7c3_ground_dawn.png', spot.t, 'dawn', groundCam, groundTgt, 56);
    if (want('ground_sunset')) await capture('7c3_ground_sunset.png', spot.t, 'sunset', groundCam, groundTgt, 56);
    if (want('ground_night')) {
      const nightTgt: [number, number, number] = [pNight.x + 180, pNight.y - 260, pNight.z - 120];
      await capture('7c3_ground_night.png', tNight, 'dusk', groundCam, nightTgt, 56);
    }

    // 5..7. Far 2 km, 4 km, 6 km (EXACT same cameras as 7c2 for side-by-side comparison + ambient clouds!)
    if (want('far_2km')) await capture('7c3_far_2km.png', spot.t, 'golden_hour', localW(pMed, 1180, -320, 1620), localW(pMed, 0, 20, 0), 50);
    if (want('far_4km')) await capture('7c3_far_4km.png', spot.t, 'golden_hour', localW(pMed, 2360, -560, 3240), localW(pMed, 0, 20, 0), 50);
    if (want('far_6km')) await capture('7c3_far_6km.png', spot.t, 'golden_hour', localW(pMed, 3540, -720, 4860), localW(pMed, 0, 20, 0), 50);

    // 8. Straight up from underneath (wider fov=68 so both structured island cloud belly + drifting ambient cumulus cloud appear!)
    if (want('underneath')) {
      const gUnder = getTerrainHeight(pMed.x + 40, pMed.z + 60, DEFAULT_SEED);
      await capture('7c3_ground_underneath.png', spot.t, 'noon', [pMed.x + 40, gUnder + 2.5, pMed.z + 60], [pMed.x - 60, pMed.y, pMed.z - 40], 68);
    }

    // 9. Entry frame 4 emerging (verifies ZERO woven-grid artifacts & clean depth-aware bilateral upsample around spires!)
    if (want('entry_4')) {
      const dirX = 0.52;
      const dirZ = 0.854;
      // Step cleanly inside first so hysteresis enters identically to live flight
      await capture('7c3_entry_4_emerging.png', spot.t, 'golden_hour', localW(pMed, dirX * 406, 72, dirZ * 406), localW(pMed, -12, 92, -32), 52);
    }

    // 10. Inside Gate & Cathedral close-up (verifies sharp pointed Gothic ogive arches & 12-spoke cathedral rose windows!)
    if (want('inside_gate')) {
      await capture('7c3_inside_gate.png', spot.t, 'golden_hour', localW(pMed, 0, 5.5, 292), localW(pMed, 0, 92, -45), 52);
    }

    console.log('Phase 7C rev3 screenshot capture complete.');
  } finally {
    await browser.close();
    server.proc.kill();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
