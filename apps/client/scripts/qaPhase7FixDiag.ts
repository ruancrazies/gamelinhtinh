/**
 * Phase 7 On-Island Rendering Fix — Comprehensive Diagnostic, Reproduction & Before/After Verification Script.
 *
 * Usage:
 *   npx tsx apps/client/scripts/qaPhase7FixDiag.ts --before
 *   npx tsx apps/client/scripts/qaPhase7FixDiag.ts --after
 *
 * Runs at Medium tier (1920x1080) in real Chrome GPU (`play` mode):
 *  1. Captures 7 real play-mode walkaround frames (forecourt, bridge, gate, courtyard trees 10-20m, grand stair,
 *     cathedral plaza, outer cliff edge near chains) + ground tree A/B reference.
 *  2. Captures 6 times of day on the Grand Stair (dawn, 09h, noon, 15h, sunset, night) and measures exact
 *     floor vs wall mean luminance + lighting/shadow state.
 *  3. Runs the full 360-degree camera rotation sweep across 5 walkable spots x 36 yaw (10 deg) x 3 pitch x 3 zoom
 *     (3 / 6.5 / 14 m), recording cloudState, LOD visibility, loadedLods, renderer.info tris, and center cloud alpha.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { FLOATING_ISLAND_ID } from '../../../packages/shared/src/floatingIsland.ts';
import { EMPTY_Q } from '../../../packages/shared/src/meshLandmarks.ts';
import { loadMeshLandmarksNode, readLandmarkManifest } from '../../../packages/shared/scripts/meshLandmarkNodeLoader.ts';
import { loadBakedTerrainNode } from '../../../packages/shared/scripts/terrainNodeLoader.ts';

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

/** Finds exact walkable extents & farthest walkable point from the real baked `.walk.bin`. */
function analyzeWalkGrid(): {
  walkCount: number;
  maxR: number;
  farthestPoint: { lx: number; lz: number; ly: number; r: number };
  samplePoints: Array<{ lx: number; lz: number; ly: number; r: number }>;
} {
  loadBakedTerrainNode();
  loadMeshLandmarksNode([FLOATING_ISLAND_ID]);
  const manifest = readLandmarkManifest();
  const asset = manifest.landmarks.find((l) => l.id === FLOATING_ISLAND_ID)!;
  const binPath = resolve('apps/client/public/data/landmarks', asset.walkFile!);
  const buf = new Uint8Array(readFileSync(binPath));
  let walkCount = 0;
  let maxR = 0;
  let farthestPoint = { lx: 0, lz: 0, ly: 0, r: 0 };
  const samplePoints: Array<{ lx: number; lz: number; ly: number; r: number }> = [];

  for (const layer of asset.layers) {
    const n = layer.cols * layer.rows;
    const walkTop = new Uint16Array(buf.buffer, buf.byteOffset + layer.byteOffset, n);
    for (let r = 0; r < layer.rows; r++) {
      for (let c = 0; c < layer.cols; c++) {
        const q = walkTop[r * layer.cols + c];
        if (q === EMPTY_Q) continue;
        walkCount++;
        const lx = layer.originX + c * layer.cell;
        const lz = layer.originZ + r * layer.cell;
        const ly = layer.yMin + q * layer.yStep;
        const rad = Math.hypot(lx, lz);
        if (rad > maxR) {
          maxR = rad;
          farthestPoint = { lx, lz, ly, r: rad };
        }
        if (r % 8 === 0 && c % 8 === 0) {
          samplePoints.push({ lx, lz, ly, r: rad });
        }
      }
    }
  }
  return { walkCount, maxR, farthestPoint, samplePoints };
}

async function main(): Promise<void> {
  const isAfter = process.argv.includes('--after');
  const tag = isAfter ? 'fix_after' : 'fix_before';
  mkdirSync(OUT_DIR, { recursive: true });

  const walkInfo = analyzeWalkGrid();
  console.log(
    `Walk grid: ${walkInfo.walkCount} cells, maxR=${walkInfo.maxR.toFixed(1)} m, farthest=(${walkInfo.farthestPoint.lx.toFixed(1)}, ${walkInfo.farthestPoint.ly.toFixed(1)}, ${walkInfo.farthestPoint.lz.toFixed(1)})`,
  );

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
    const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1 });
    page.on('pageerror', (e: Error) => console.error('[pageerror]', e));
    page.on('console', (msg) => {
      if (msg.type() === 'error') console.error('[console.error]', msg.text());
    });

    // Open at MEDIUM tier (exact tier where owner playtested!) and freeze at t = 0 (open ocean underneath!)
    await page.goto(`${server.url}/?tier=medium&tod=noon&hud=1`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(
      () => Boolean((window as unknown as { __HUB_CITY__?: { isReady?: () => boolean } }).__HUB_CITY__?.isReady?.()),
      undefined,
      { timeout: 90000 },
    );

    const report: Record<string, unknown> = { tag, walkGrid: { walkCount: walkInfo.walkCount, maxR: +walkInfo.maxR.toFixed(1), farthest: walkInfo.farthestPoint } };

    // Use t = 1200 s (or 0 s where ground below may be sea -> tests "Biển cả" banner bug directly!)
    const testTime = 0;
    await page.evaluate(async (t: number) => {
      const h = (window as unknown as Record<string, any>).__HUB_CITY__;
      h.setQuality('medium');
      h.setToD('noon');
      h.island.freeze(true);
      h.island.setTime(t);
      await h.island.teleportOnto(0, 285);
      const deadline = performance.now() + 10000;
      while (h.meshLandmarks.isLoading() && performance.now() < deadline) {
        await new Promise((r) => setTimeout(r, 30));
        h.meshLandmarks.update();
      }
      for (let i = 0; i < 12; i++) await new Promise((r) => requestAnimationFrame(r));
    }, testTime);

    const meshInfo = await page.evaluate(() => (window as unknown as Record<string, any>).__HUB_CITY__.island.inspectMeshes());
    report.meshes = meshInfo;
    console.log('Loaded LOD0 meshes:', JSON.stringify(meshInfo));

    // --- 1. Play-mode walkaround 7 spots (Medium, HUD ON so mini-map + region banner are visible!) ---
    const playSpots: Array<{
      name: string;
      lx: number;
      lz: number;
      camYawOffset: number; // relative to island rotationY
      camPitch: number;
      camDist: number;
      tod?: string;
    }> = [
      { name: 'play_1_forecourt', lx: 0, lz: 285, camYawOffset: 0.0, camPitch: 0.14, camDist: 6.5, tod: 'noon' },
      { name: 'play_2_bridge', lx: 0, lz: 235, camYawOffset: 0.0, camPitch: 0.16, camDist: 6.5, tod: 'noon' },
      { name: 'play_3_gate', lx: 0, lz: 185, camYawOffset: 0.0, camPitch: 0.14, camDist: 6.5, tod: 'noon' },
      { name: 'play_4_trees', lx: -24, lz: 166, camYawOffset: 1.55, camPitch: 0.08, camDist: 5.0, tod: 'golden_hour' },
      { name: 'play_5_stair', lx: 0, lz: 118, camYawOffset: 0.0, camPitch: 0.22, camDist: 6.5, tod: 'noon' },
      { name: 'play_6_plaza', lx: 0, lz: 38, camYawOffset: 0.0, camPitch: 0.12, camDist: 7.5, tod: 'noon' },
      { name: 'play_7_edge', lx: 172, lz: 92, camYawOffset: -1.1, camPitch: 0.18, camDist: 7.5, tod: 'noon' },
    ];

    const playResults: Record<string, unknown> = {};
    for (const sp of playSpots) {
      const res = await page.evaluate(async (s) => {
        const h = (window as unknown as Record<string, any>).__HUB_CITY__;
        if (s.tod) h.setToD(s.tod);
        const p = h.island.pose();
        await h.island.teleportOnto(s.lx, s.lz);
        const pl = h.combat.player;
        pl.camYaw = p.rotationY + s.camYawOffset;
        pl.camPitch = s.camPitch;
        pl.camDistance = s.camDist;
        for (let i = 0; i < 8; i++) {
          h.combat.stepCombatFrame(1 / 60);
          h.meshLandmarks.update();
        }
        for (let i = 0; i < 4; i++) await new Promise((r) => requestAnimationFrame(r));
        const bannerEl = Array.from(document.querySelectorAll('div')).find((d) => d.style.zIndex === '30');
        const miniLabel = Array.from(document.querySelectorAll('div')).find(
          (d) => d.style.zIndex === '21',
        )?.textContent?.trim();
        return {
          cloudState: h.island.cloudState(),
          cloudCov: h.island.readCloudCoverage(),
          stats: h.island.stats(),
          playerY: +pl.y.toFixed(2),
          bannerText: bannerEl?.textContent?.trim() ?? '',
          miniMapLabel: miniLabel ?? '',
        };
      }, sp);
      await page.screenshot({ path: resolve(OUT_DIR, `${tag}_${sp.name}.png`), type: 'png' });
      playResults[sp.name] = res;
      console.log(`  [${sp.name}] level=${res.stats?.level} dE=${res.cloudState?.dEntry?.toFixed(3)} cloudOp=${(res.cloudCov.meanOpacity * 100).toFixed(1)}% mini="${res.miniMapLabel}"`);
    }
    report.playWalk = playResults;

    // --- 2. Ground Tree A/B at ~14 m (Region [2] Rừng Thế Giới Thụ, Medium, golden_hour) ---
    await page.evaluate(async () => {
      const h = (window as unknown as Record<string, any>).__HUB_CITY__;
      h.setToD('golden_hour');
      h.setCameraMode('fly');
      await h.jumpToPoint(-7800, -300, 3.0, -7815, -312, 5.5);
      for (let i = 0; i < 10; i++) await new Promise((r) => requestAnimationFrame(r));
    });
    await page.screenshot({ path: resolve(OUT_DIR, `${tag}_tree_ground.png`), type: 'png' });

    // --- 3. Issue 2: 6 Times of Day on Grand Stair (Medium) + Floor vs Wall Luminance ---
    const todCases: Array<{
      id: string;
      preset: string;
      customSun?: [number, number, number, number];
    }> = [
      { id: 'dawn', preset: 'dawn' },
      { id: '09h', preset: 'golden_hour', customSun: [34, 72, 0xfff0d4, 3.1] },
      { id: 'noon', preset: 'noon' },
      { id: '15h', preset: 'golden_hour', customSun: [36, -68, 0xffe4be, 3.2] },
      { id: 'sunset', preset: 'sunset' },
      { id: 'night', preset: 'dusk' },
    ];

    const todResults: Record<string, unknown> = {};
    for (const tc of todCases) {
      const info = await page.evaluate(async (c) => {
        const h = (window as unknown as Record<string, any>).__HUB_CITY__;
        h.setToD(c.preset);
        if (c.customSun) h.island.setCustomSun(c.customSun[0], c.customSun[1], c.customSun[2], c.customSun[3]);
        const p = h.island.pose();
        await h.island.teleportOnto(0, 118);
        const pl = h.combat.player;
        pl.camYaw = p.rotationY;
        pl.camPitch = 0.20;
        pl.camDistance = 6.5;
        for (let i = 0; i < 6; i++) {
          h.combat.stepCombatFrame(1 / 60);
          h.meshLandmarks.update();
        }
        for (let i = 0; i < 4; i++) await new Promise((r) => requestAnimationFrame(r));

        // Sample floor/stair patch (lower center: y 74%..90%, x 38%..62%) vs sunlit wall patch (y 34%..50%, x 20%..36%)
        const gl = document.querySelector('canvas')!.getContext('webgl2')!;
        const w = gl.drawingBufferWidth;
        const ht = gl.drawingBufferHeight;
        const patches = [
          [0.38, 0.62, 0.74, 0.90],
          [0.20, 0.36, 0.34, 0.50],
        ] as const;
        const resPatches: Array<{ r: number; g: number; b: number; luma: number }> = [];
        for (const [xFrac0, xFrac1, yTopFrac0, yTopFrac1] of patches) {
          const x0 = Math.floor(w * xFrac0);
          const pw = Math.max(1, Math.floor(w * (xFrac1 - xFrac0)));
          const y0 = Math.floor(ht * (1 - yTopFrac1));
          const ph = Math.max(1, Math.floor(ht * (yTopFrac1 - yTopFrac0)));
          const px = new Uint8Array(pw * ph * 4);
          gl.readPixels(x0, y0, pw, ph, gl.RGBA, gl.UNSIGNED_BYTE, px);
          let r = 0, g = 0, b = 0;
          const cnt = pw * ph;
          for (let i = 0; i < cnt; i++) {
            r += px[i * 4];
            g += px[i * 4 + 1];
            b += px[i * 4 + 2];
          }
          r /= cnt; g /= cnt; b /= cnt;
          const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
          resPatches.push({ r: +r.toFixed(1), g: +g.toFixed(1), b: +b.toFixed(1), luma: +luma.toFixed(1) });
        }
        const [floor, wall] = resPatches;
        return {
          floor,
          wall,
          ratio: +(floor.luma / Math.max(1, wall.luma)).toFixed(3),
          lighting: h.island.inspectLighting(),
        };
      }, tc);
      await page.screenshot({ path: resolve(OUT_DIR, `${tag}_tod_${tc.id}.png`), type: 'png' });
      todResults[tc.id] = info;
      console.log(
        `  [ToD ${tc.id.padEnd(6)}] floorRGB=(${info.floor.r},${info.floor.g},${info.floor.b}) luma=${info.floor.luma} | wallRGB=(${info.wall.r},${info.wall.g},${info.wall.b}) luma=${info.wall.luma} | floor/wall=${info.ratio} | uTerrainSh=${info.lighting.uTerrainShadowStrength.toFixed(2)}`,
      );
    }
    report.todLighting = todResults;

    // --- 4. Issue 6: Full 360-degree Camera Rotation Sweep (5 spots x 36 yaw x 3 pitch x 3 zoom) ---
    const sweepSpots: Array<{ name: string; lx: number; lz: number }> = [
      { name: 'forecourt', lx: 0, lz: 285 },
      { name: 'bridge', lx: 0, lz: 235 },
      { name: 'gate', lx: 0, lz: 190 },
      { name: 'stair_top', lx: 0, lz: 42 },
      { name: 'farthest_edge', lx: walkInfo.farthestPoint.lx, lz: walkInfo.farthestPoint.lz },
    ];
    const pitches = [-0.12, 0.28, 0.95];
    const dists = [3.0, 6.5, 14.0];

    const sweepSummary = await page.evaluate(
      async ({ spots, pitches, dists }) => {
        const h = (window as unknown as Record<string, any>).__HUB_CITY__;
        h.setToD('noon');
        const p = h.island.pose();
        let totalChecks = 0;
        let hiddenCount = 0;
        let lowTrisCount = 0;
        let floorCloudOver10Count = 0;
        let maxDEntry = 0;
        let minEyeOpen = 1;
        let maxFloorCloudOpacity = 0;
        let maxAnyCloudOpacity = 0;
        let minTris = Infinity;
        const failures: Array<Record<string, unknown>> = [];
        const perSpot: Record<string, Record<string, unknown>> = {};

        for (const sp of spots) {
          await h.island.teleportOnto(sp.lx, sp.lz);
          const pl = h.combat.player;
          let spotHidden = 0;
          let spotLowTris = 0;
          let spotFloorCloudOver10 = 0;
          let spotMaxDE = 0;
          let spotMaxFloorOp = 0;
          let spotMinTris = Infinity;

          for (const dist of dists) {
            for (const pitch of pitches) {
              for (let deg = 0; deg < 360; deg += 10) {
                totalChecks++;
                pl.camYaw = p.rotationY + (deg * Math.PI) / 180;
                pl.camPitch = pitch;
                pl.camDistance = dist;
                h.combat.stepCombatFrame(1 / 60);
                h.meshLandmarks.update();
                // Render one more step so post.render() reflects updated LOD & cloudRt!
                h.combat.stepCombatFrame(1 / 60);

                const cs = h.island.cloudState();
                const st = h.island.stats();
                const cov = h.island.readCloudCoverage();
                const light = h.island.inspectLighting();
                const tris = light.renderTris as number;

                if (cs.dEntry > maxDEntry) maxDEntry = cs.dEntry;
                if (cs.dEntry > spotMaxDE) spotMaxDE = cs.dEntry;
                if (cs.eyeOpen < minEyeOpen) minEyeOpen = cs.eyeOpen;
                if (cov.meanOpacity > maxAnyCloudOpacity) maxAnyCloudOpacity = cov.meanOpacity;
                if (pitch >= 0.20) {
                  if (cov.meanOpacity > maxFloorCloudOpacity) maxFloorCloudOpacity = cov.meanOpacity;
                  if (cov.meanOpacity > spotMaxFloorOp) spotMaxFloorOp = cov.meanOpacity;
                }
                if (tris < minTris) minTris = tris;
                if (tris < spotMinTris) spotMinTris = tris;

                const isHidden = !cs.revealed || !st || st.level === 'hidden' || st.level === 'cloud_shell';
                const isLowTris = tris < 5000;
                const isFloorCloudy = pitch >= 0.20 && cov.meanOpacity >= 0.10;
                if (isHidden) { hiddenCount++; spotHidden++; }
                if (isLowTris) { lowTrisCount++; spotLowTris++; }
                if (isFloorCloudy) { floorCloudOver10Count++; spotFloorCloudOver10++; }

                if ((isHidden || isLowTris || isFloorCloudy) && failures.length < 30) {
                  failures.push({
                    spot: sp.name,
                    deg,
                    pitch,
                    dist,
                    dEntry: +cs.dEntry.toFixed(3),
                    revealed: cs.revealed,
                    eyeOpen: +cs.eyeOpen.toFixed(3),
                    wallClose: +cs.wallClose.toFixed(3),
                    level: st?.level,
                    loadedLods: st?.loadedLods,
                    tris,
                    cloudOp: +cov.meanOpacity.toFixed(3),
                  });
                }
              }
            }
          }
          perSpot[sp.name] = {
            lx: +sp.lx.toFixed(1),
            lz: +sp.lz.toFixed(1),
            hidden: spotHidden,
            lowTris: spotLowTris,
            floorCloudOver10: spotFloorCloudOver10,
            maxDEntry: +spotMaxDE.toFixed(3),
            maxFloorCloudOp: +spotMaxFloorOp.toFixed(3),
            minTris: spotMinTris,
          };
        }
        return {
          totalChecks,
          hiddenCount,
          lowTrisCount,
          floorCloudOver10Count,
          maxDEntry: +maxDEntry.toFixed(3),
          minEyeOpen: +minEyeOpen.toFixed(3),
          maxFloorCloudOpacity: +maxFloorCloudOpacity.toFixed(3),
          maxAnyCloudOpacity: +maxAnyCloudOpacity.toFixed(3),
          minTris,
          perSpot,
          sampleFailures: failures,
        };
      },
      { spots: sweepSpots, pitches, dists },
    );
    report.cameraSweep = sweepSummary;
    console.log('=== 360° Camera Sweep Summary ===');
    console.log(JSON.stringify(sweepSummary, null, 2));

    const outJson = resolve(OUT_DIR, `fix_diag_${isAfter ? 'after' : 'before'}.json`);
    writeFileSync(outJson, JSON.stringify(report, null, 2));
    console.log(`Saved diagnostic report -> ${outJson}`);
  } finally {
    await browser.close();
    await server.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
