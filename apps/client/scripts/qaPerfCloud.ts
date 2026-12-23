/**
 * Phase 7C rev3 — Reliable Interleaved A/B/A/B GPU Timer-Query Profiler (`EXT_disjoint_timer_query_webgl2`).
 *
 * Eliminates cross-session thermal/boost-clock drift (which caused negative A/B deltas in whole-frame runs)
 * by running interleaved `Warmup -> A -> B -> A -> B -> A -> B` rounds inside ONE browser session and
 * measuring EVERY GPU pass directly on the hardware command queue (`sceneRender`, `cloudPass`, `cloudComposite`,
 * `gtao`, `dof`, `bloom`, `output`, `smaa`, `film`), plus component-isolated breakdown inside the Eye of the Storm
 * (`citadelMesh`, `islandEffects`, `islandFoliage`, `eyeCloudWall`).
 *
 * Usage:
 *   npx tsx apps/client/scripts/qaPerfCloud.ts
 * Output:
 *   `docs/phase7_shots/perf_cloud_rev3.json`
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { DEFAULT_SEED } from '../../../packages/shared/src/constants.ts';
import { islandPose } from '../../../packages/shared/src/floatingIsland.ts';
import { landmarkToWorld } from '../../../packages/shared/src/meshLandmarks.ts';
import { loadBakedTerrainNode } from '../../../packages/shared/scripts/terrainNodeLoader.ts';

const OUT_JSON = resolve(process.argv.includes('--rev4') ? 'docs/phase7_shots/perf_cloud_rev4.json' : 'docs/phase7_shots/perf_cloud_rev3.json');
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
  const proc = spawn(process.execPath, [viteBin, 'preview', 'apps/client', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
    stdio: 'ignore',
  });
  return { proc, url: `http://127.0.0.1:${port}` };
}

type PassStats = { median: number; iqr: number; min: number; max: number; n: number };
type DetailedReport = Record<string, PassStats>;

function statsOf(vals: number[]): { median: number; spread: number; min: number; max: number } {
  const s = vals.slice().sort((a, b) => a - b);
  if (s.length === 0) return { median: 0, spread: 0, min: 0, max: 0 };
  const med = s.length % 2 === 1 ? s[(s.length - 1) >> 1] : 0.5 * (s[(s.length >> 1) - 1] + s[s.length >> 1]);
  return {
    median: Number(med.toFixed(3)),
    spread: Number((s[s.length - 1] - s[0]).toFixed(3)),
    min: Number(s[0].toFixed(3)),
    max: Number(s[s.length - 1].toFixed(3)),
  };
}

interface DebugMask {
  mesh: boolean;
  effects: boolean;
  foliage: boolean;
  islandCloud: boolean;
  ambientClouds: boolean;
  shadow: boolean;
}

const MASK_ALL_OFF: DebugMask = { mesh: false, effects: false, foliage: false, islandCloud: false, ambientClouds: false, shadow: false };
const MASK_ALL_ON: DebugMask = { mesh: true, effects: true, foliage: true, islandCloud: true, ambientClouds: true, shadow: true };

async function main(): Promise<void> {
  mkdirSync(resolve('docs/phase7_shots'), { recursive: true });
  loadBakedTerrainNode();

  const t = 72135;
  const p = islandPose(DEFAULT_SEED, t);
  const w = (lx: number, ly: number, lz: number): [number, number, number] => {
    const pt = landmarkToWorld(p, lx, ly, lz);
    return [pt.x, pt.y, pt.z];
  };

  const spots = {
    cit_cloud30: {
      label: 'Vỏ mây ~30% màn hình + 6 mây thường (1.23 km)',
      cam: w(750, -180, 960),
      tgt: w(0, -5, 0),
      fov: 46,
      tod: 'golden_hour' as const,
    },
    cit_near: {
      label: 'Trong mắt bão (LOD0, 286 m)',
      cam: w(0, 5.0, 294),
      tgt: w(0, 92, -45),
      fov: 52,
      tod: 'golden_hour' as const,
    },
    cit_far: {
      label: 'Vỏ mây xa 6 km + mây thường',
      cam: w(3450, -900, 4910),
      tgt: w(0, -5, 0),
      fov: 46,
      tod: 'dawn' as const,
    },
  };

  const port = 4183;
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
    await page.goto(`${server.url}/?tier=medium&tod=golden_hour&freeze=1&hud=0`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => Boolean((window as unknown as { __HUB_CITY__?: { isReady?: () => boolean } }).__HUB_CITY__?.isReady?.()), undefined, { timeout: 90000 });

    const gpu = await page.evaluate(() => (window as unknown as Record<string, any>).__HUB_CITY__.getGpuInfo());
    console.log(`=== Phase 7 Interleaved A/B/A/B GPU Timer-Query Profiling ===`);
    console.log(`GPU: ${gpu.renderer}`);

    const setSpot = async (tier: 'medium' | 'high', spot: { cam: [number, number, number]; tgt: [number, number, number]; fov: number; tod: string }) => {
      await page.evaluate(
        async ({ tier, spot, t }) => {
          const h = (window as unknown as Record<string, any>).__HUB_CITY__;
          h.setQuality(tier);
          h.setToD(spot.tod);
          h.island.freeze(true);
          h.island.setTime(t);
          h.island.setDebugMask({ mesh: true, effects: true, foliage: true, islandCloud: true, ambientClouds: true, shadow: true });
          await h.jumpToWorld(spot.cam[0], spot.cam[1], spot.cam[2], spot.tgt[0], spot.tgt[1], spot.tgt[2], spot.fov);
          const deadline = performance.now() + 10000;
          while (h.meshLandmarks.isLoading() && performance.now() < deadline) {
            await new Promise((r) => setTimeout(r, 40));
            h.meshLandmarks.update();
          }
          h.meshLandmarks.update();
          for (let i = 0; i < 20; i++) await new Promise((r) => requestAnimationFrame(r));
        },
        { tier, spot, t },
      );
    };

    const measureMask = async (mask: DebugMask, frames = 14): Promise<{ passes: DetailedReport; calls: number; tris: number }> => {
      return await page.evaluate(
        async ({ mask, frames }) => {
          const h = (window as unknown as Record<string, any>).__HUB_CITY__;
          h.island.setDebugMask(mask);
          // Warm-up GPU pipeline & caches for this configuration
          for (let i = 0; i < 8; i++) await new Promise((r) => requestAnimationFrame(r));
          const passes = await h.profilePassesDetailed(frames);
          const st = h.getState();
          return { passes, calls: st.calls ?? 0, tris: st.tris ?? 0 };
        },
        { mask, frames },
      );
    };

    const runInterleavedAB = async (
      name: string,
      tier: 'medium' | 'high',
      spot: { cam: [number, number, number]; tgt: [number, number, number]; fov: number; tod: string },
      rounds = 3,
    ) => {
      await setSpot(tier, spot);
      const aTotal: number[] = [];
      const bTotal: number[] = [];
      const bCloud: number[] = [];
      const bCompDelta: number[] = [];
      const deltaTotal: number[] = [];
      const bScene: number[] = [];
      const aScene: number[] = [];
      let aCalls = 0, bCalls = 0, aTris = 0, bTris = 0;

      for (let r = 0; r < rounds; r++) {
        const resA = await measureMask(MASK_ALL_OFF, 12);
        const resB = await measureMask(MASK_ALL_ON, 12);
        aTotal.push(resA.passes.totalPassesMs.median);
        bTotal.push(resB.passes.totalPassesMs.median);
        bCloud.push(resB.passes.cloudPass.median);
        const compB = resB.passes.cloudComposite.median + resB.passes.gtao.median;
        const compA = resA.passes.cloudComposite.median + resA.passes.gtao.median;
        bCompDelta.push(Math.max(0, compB - compA));
        deltaTotal.push(resB.passes.totalPassesMs.median - resA.passes.totalPassesMs.median);
        aScene.push(resA.passes.sceneRender.median);
        bScene.push(resB.passes.sceneRender.median);
        aCalls = resA.calls; bCalls = resB.calls; aTris = resA.tris; bTris = resB.tris;
      }

      const out = {
        tier,
        spot: name,
        rounds,
        offTotal: statsOf(aTotal),
        onTotal: statsOf(bTotal),
        deltaTotal: statsOf(deltaTotal),
        cloudPass: statsOf(bCloud),
        cloudCompDelta: statsOf(bCompDelta),
        cloudBudgetSumMs: Number((statsOf(bCloud).median + statsOf(bCompDelta).median).toFixed(3)),
        sceneOff: statsOf(aScene),
        sceneOn: statsOf(bScene),
        callsOff: aCalls,
        callsOn: bCalls,
        trisOff: aTris,
        trisOn: bTris,
      };
      console.log(
        `[${name} ${tier.toUpperCase()}] OFF=${out.offTotal.median}ms -> ON=${out.onTotal.median}ms | Δtotal=${out.deltaTotal.median >= 0 ? '+' : ''}${out.deltaTotal.median}ms (spread ${out.deltaTotal.spread}) | cloudPass=${out.cloudPass.median}ms (spread ${out.cloudPass.spread}) + compΔ=${out.cloudCompDelta.median}ms = ${out.cloudBudgetSumMs}ms`,
      );
      return out;
    };

    const runEyeBreakdown = async (tier: 'medium' | 'high', rounds = 3) => {
      await setSpot(tier, spots.cit_near);
      const modes: Array<{ key: string; mask: DebugMask }> = [
        { key: 'baseline', mask: MASK_ALL_OFF },
        { key: 'plusMesh', mask: { ...MASK_ALL_OFF, mesh: true } },
        { key: 'plusMeshEffects', mask: { ...MASK_ALL_OFF, mesh: true, effects: true } },
        { key: 'plusMeshEffectsFoliage', mask: { ...MASK_ALL_OFF, mesh: true, effects: true, foliage: true } },
        { key: 'allOn', mask: MASK_ALL_ON },
      ];
      const byMode: Record<string, { total: number[]; scene: number[]; cloud: number[]; comp: number[] }> = {};
      for (const m of modes) byMode[m.key] = { total: [], scene: [], cloud: [], comp: [] };

      for (let r = 0; r < rounds; r++) {
        for (const m of modes) {
          const res = await measureMask(m.mask, 12);
          byMode[m.key].total.push(res.passes.totalPassesMs.median);
          byMode[m.key].scene.push(res.passes.sceneRender.median);
          byMode[m.key].cloud.push(res.passes.cloudPass.median);
          byMode[m.key].comp.push(res.passes.cloudComposite.median);
        }
      }

      const med = (k: string, f: 'total' | 'scene' | 'cloud' | 'comp') => statsOf(byMode[k][f]).median;
      const breakdown = {
        tier,
        rounds,
        baselineTotal: statsOf(byMode.baseline.total),
        allOnTotal: statsOf(byMode.allOn.total),
        citadelMeshDeltaMs: Number((med('plusMesh', 'total') - med('baseline', 'total')).toFixed(3)),
        citadelMeshSceneMs: Number((med('plusMesh', 'scene') - med('baseline', 'scene')).toFixed(3)),
        effectsDeltaMs: Number((med('plusMeshEffects', 'total') - med('plusMesh', 'total')).toFixed(3)),
        foliageDeltaMs: Number((med('plusMeshEffectsFoliage', 'total') - med('plusMeshEffects', 'total')).toFixed(3)),
        eyeCloudPassMs: statsOf(byMode.allOn.cloud),
        eyeCloudCompDeltaMs: Number(Math.max(0, med('allOn', 'comp') - med('plusMeshEffectsFoliage', 'comp')).toFixed(3)),
        eyeCloudTotalDeltaMs: Number((med('allOn', 'total') - med('plusMeshEffectsFoliage', 'total')).toFixed(3)),
        totalDeltaMs: Number((med('allOn', 'total') - med('baseline', 'total')).toFixed(3)),
      };
      console.log(
        `[cit_near ${tier.toUpperCase()} BREAKDOWN] base=${breakdown.baselineTotal.median}ms -> allOn=${breakdown.allOnTotal.median}ms (Δ=${breakdown.totalDeltaMs}ms) | mesh=+${breakdown.citadelMeshDeltaMs}ms | effects=+${breakdown.effectsDeltaMs}ms | foliage=+${breakdown.foliageDeltaMs}ms | eyeCloudPass=${breakdown.eyeCloudPassMs.median}ms + compΔ=${breakdown.eyeCloudCompDeltaMs}ms (Δ=${breakdown.eyeCloudTotalDeltaMs}ms)`,
      );
      return breakdown;
    };

    const results = {
      gpu: gpu.renderer,
      timestamp: new Date().toISOString(),
      cloud30_medium: await runInterleavedAB('cit_cloud30', 'medium', spots.cit_cloud30, 3),
      cloud30_high: await runInterleavedAB('cit_cloud30', 'high', spots.cit_cloud30, 3),
      far_medium: await runInterleavedAB('cit_far', 'medium', spots.cit_far, 3),
      far_high: await runInterleavedAB('cit_far', 'high', spots.cit_far, 3),
      eye_medium: await runEyeBreakdown('medium', 3),
      eye_high: await runEyeBreakdown('high', 3),
    };

    writeFileSync(OUT_JSON, JSON.stringify(results, null, 2));
    console.log(`Saved ${OUT_JSON}`);
  } finally {
    await browser.close();
    server.proc.kill();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
