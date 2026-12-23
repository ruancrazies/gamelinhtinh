/**
 * Fixed GPU Measurement Protocol (`npm run qa:perf`) — documented in `docs/PERF_BASELINE.md` Section 6.
 *
 * Protocol rules:
 * 1. Fixed hardware & viewport: 1920x1080, dpr=1, ?freeze=1&hud=0, real GPU only (fail on SwiftShader),
 *    measured via `EXT_disjoint_timer_query_webgl2`.
 * 2. Fixed order every run: [11] S1 (twilight) -> [2] Forest (noon) -> [9] Cliffs (noon),
 *    Medium before High at each region.
 * 3. Warm-up: 45 frames at each (region, tier) pose before starting timer queries.
 * 4. Cool-down gap: 10 s GPU-idle pause (`setRenderPaused(true)`) between every (region, tier),
 *    plus 4 s GPU-idle pause between each of the 3 repeats.
 * 5. Repeats & reporting: 3 independent repeats x 10 timed frames -> reports MEDIAN, [min, max],
 *    spread (max - min), calls, triangles, VRAM, and per-pass breakdown.
 *
 * Optional flag `--capture-r2` also captures updated [2] screenshots & checks restored [2] noon targets
 * (`luma 70-98`, `R/G 0.72-1.02`) and twilight targets (`luma 32-48`, `R/G 0.95-1.35`).
 */
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { createRequire } from 'node:module';

import { DEFAULT_SEED } from '../../../packages/shared/src/constants.ts';
import { islandPose } from '../../../packages/shared/src/floatingIsland.ts';
import { landmarkToWorld } from '../../../packages/shared/src/meshLandmarks.ts';

const require = createRequire(resolve('package.json'));
const { chromium } = require('playwright-core') as typeof import('playwright-core');
const sharp = require('sharp') as (input?: unknown) => {
  extract(r: { left: number; top: number; width: number; height: number }): {
    removeAlpha(): { raw(): { toBuffer(o: { resolveWithObject: true }): Promise<{ data: Buffer; info: { width: number; height: number } }> } };
  };
};

function findChrome(): string {
  const pf = process.env.ProgramFiles ?? 'C:\\Program Files';
  const pf86 = process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)';
  const local = process.env.LOCALAPPDATA ?? '';
  for (const p of [
    process.env.CHROME_PATH ?? '',
    join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    join(local, 'Google', 'Chrome', 'Application', 'chrome.exe'),
  ]) {
    if (p && existsSync(p)) return p;
  }
  throw new Error('Chrome executable not found');
}

async function waitHttp(url: string, timeoutMs = 15000): Promise<void> {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try {
      const r = await fetch(url);
      if (r.ok) return;
    } catch { /* wait */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timeout waiting for ${url}`);
}

async function sleep(ms: number): Promise<void> {
  await new Promise((r) => setTimeout(r, ms));
}

function median3(vals: number[]): number {
  const s = [...vals].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

async function measureBottom13(png: Buffer) {
  const top = Math.floor(1080 * 0.87);
  const height = 1080 - top;
  const { data } = await sharp(png).extract({ left: 0, top, width: 1920, height }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let rSum = 0, gSum = 0, bSum = 0;
  const n = data.length / 3;
  for (let i = 0; i < data.length; i += 3) {
    rSum += data[i]; gSum += data[i + 1]; bSum += data[i + 2];
  }
  const r = rSum / n, g = gSum / n, b = bSum / n;
  const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const rg = r / Math.max(1e-3, g);
  return { r: +r.toFixed(1), g: +g.toFixed(1), b: +b.toFixed(1), luma: +luma.toFixed(2), rg: +rg.toFixed(3) };
}

interface Spot {
  id: string;
  label: string;
  mode: 'shot' | 'point' | 'world';
  shotId?: string;
  x?: number;
  y?: number;
  z?: number;
  tx?: number;
  ty?: number;
  tz?: number;
  to?: number;
  fov?: number;
  islandTime?: number;
  tod: string;
  medLimitMs: number;
  highLimitMs: number;
}

// Fixed canonical order: [11] -> [2] -> [9]
function readNvidiaTelemetry(): string {
  try {
    const out = execFileSync(
      'nvidia-smi',
      ['--query-gpu=pstate,temperature.gpu,clocks.gr', '--format=csv,noheader'],
      { encoding: 'utf8', timeout: 2000 },
    ).trim();
    return out.replace(/\s+/g, ' ');
  } catch {
    return 'n/a';
  }
}

const PROTOCOL_SPOTS: readonly Spot[] = [
  { id: '11', label: 'S1 Thảo Nguyên Huyết Nguyệt', mode: 'shot', shotId: 'S1', tod: 'twilight', medLimitMs: 14.0, highLimitMs: 33.3 },
  { id: '2',  label: 'Rừng Thế Giới Thụ', mode: 'point', x: -6288, z: -2062, tx: -6298, tz: -2167, to: 10.0, tod: 'noon', medLimitMs: 14.5, highLimitMs: 33.3 },
  { id: '9',  label: 'Vách Gió Hú', mode: 'point', x: -7680, z: -7605, tx: -7680, tz: -7480, to: 4.0, tod: 'noon', medLimitMs: 13.5, highLimitMs: 20.0 },
];

/** `--stage2`: the three Phase 4A Stage 2 forest regions instead of the canonical order (report: stage2_perf_report.json). */
const STAGE2_SPOTS: readonly Spot[] = [
  { id: '13', label: 'Rừng Sương Mù', mode: 'point', x: 8602, z: 13518, tx: 8602, tz: 13423, to: 10.0, tod: 'noon', medLimitMs: 14.5, highLimitMs: 33.3 },
  { id: '20', label: 'Rừng Mưa Lục Bảo', mode: 'point', x: 6374, z: 6606, tx: 6374, tz: 6511, to: 10.0, tod: 'noon', medLimitMs: 14.5, highLimitMs: 33.3 },
  { id: '8', label: 'Đầm Lầy Vảy Xanh', mode: 'point', x: -1306, z: 14133, tx: -1306, tz: 14038, to: 10.0, tod: 'noon', medLimitMs: 14.5, highLimitMs: 33.3 },
];

/** `--stage3`: the six highland regions (report: stage3_perf_report.json). */
const STAGE3_SPOTS: readonly Spot[] = [
  { id: '4', label: 'Thiết Sơn', mode: 'point', x: 8560, z: -6640, tx: 8832, tz: -6560, to: 9, tod: 'noon', medLimitMs: 14.0, highLimitMs: 33.3 },
  { id: '5', label: 'Đỉnh Thiên Trụ', mode: 'point', x: 1306, z: -8600, tx: 1306, tz: -8695, to: 7.2, tod: 'noon', medLimitMs: 14.0, highLimitMs: 33.3 },
  { id: '9', label: 'Vách Gió Hú', mode: 'point', x: -7680, z: -7605, tx: -7680, tz: -7480, to: 4, tod: 'noon', medLimitMs: 13.5, highLimitMs: 20.0 },
  { id: '12', label: 'Cao Nguyên Đá Vụn', mode: 'point', x: 13900, z: -6300, tx: 14040, tz: -6391, to: 9, tod: 'noon', medLimitMs: 14.0, highLimitMs: 33.3 },
  { id: '17', label: 'Băng Nguyên Cực Bắc', mode: 'point', x: 2534, z: -14974, tx: 2534, tz: -15069, to: 7.2, tod: 'noon', medLimitMs: 14.0, highLimitMs: 33.3 },
  { id: '21', label: 'Bán Đảo Kiếm Gãy', mode: 'point', x: 14054, z: 8603, tx: 14054, tz: 8508, to: 7.2, tod: 'noon', medLimitMs: 14.0, highLimitMs: 33.3 },
];

/** `--stage4`: plains, coast, desert, volcano, coral seas and the Hub plaza, which looks out over [1] (report: stage4_perf_report.json). */
const STAGE4_SPOTS: readonly Spot[] = [
  { id: '1', label: 'Đồng Bằng Hoàng Kim', mode: 'point', x: 2690, z: 1549, tx: 2690, tz: 1449, to: 5, tod: 'noon', medLimitMs: 14.0, highLimitMs: 33.3 },
  { id: '7', label: 'Thảo Nguyên Hoang Dã', mode: 'point', x: -9266, z: 13210, tx: -9266, tz: 13110, to: 5, tod: 'noon', medLimitMs: 14.0, highLimitMs: 33.3 },
  { id: '10', label: 'Vùng Đất Cháy', mode: 'point', x: 14592, z: 13979, tx: 14592, tz: 13884, to: 10, tod: 'noon', medLimitMs: 14.0, highLimitMs: 33.3 },
  { id: '14', label: 'Quần Đảo Hồng Nguyệt', mode: 'point', x: 23232, z: -1748, tx: 23232, tz: -1843, to: 7.2, tod: 'noon', medLimitMs: 14.0, highLimitMs: 33.3 },
  { id: '15', label: 'Bờ Đông', mode: 'point', x: 16922, z: 1306, tx: 16922, tz: 1206, to: 5, tod: 'noon', medLimitMs: 14.0, highLimitMs: 33.3 },
  { id: '18', label: 'Hồ Gương Bạc', mode: 'point', x: -9420, z: 8525, tx: -9420, tz: 8425, to: 5, tod: 'noon', medLimitMs: 14.0, highLimitMs: 33.3 },
  { id: '19', label: 'Sa Mạc Cát Đỏ', mode: 'point', x: 2177, z: 6067, tx: 2177, tz: 5967, to: 5, tod: 'noon', medLimitMs: 14.0, highLimitMs: 33.3 },
  { id: '6', label: 'Biển Lam Ngọc', mode: 'point', x: -14916, z: -55, tx: -14976, tz: -55, to: 2, tod: 'noon', medLimitMs: 14.0, highLimitMs: 33.3 },
  { id: '6b', label: 'Vịnh Đá Ngầm Ca', mode: 'point', x: -12535, z: 15881, tx: -12595, tz: 15881, to: 2, tod: 'noon', medLimitMs: 14.0, highLimitMs: 33.3 },
  { id: 'hub', label: 'Hub City', mode: 'point', x: 0, z: 60, tx: 0, tz: -60, to: 8, tod: 'noon', medLimitMs: 14.0, highLimitMs: 33.3 },
];

/** `--water`: Phase 5 water views (report: water_perf_report.json). */
const WATER_SPOTS: readonly Spot[] = [
  { id: 'lake', label: 'Hồ Gương Bạc', mode: 'point', x: -7260, z: 8352, tx: -7480, tz: 8020, to: 24, tod: 'noon', medLimitMs: 14.0, highLimitMs: 33.3 },
  { id: 'beach', label: 'Bờ Đông', mode: 'point', x: 17116, z: 301, tx: 16990, tz: 295, to: 9, tod: 'noon', medLimitMs: 14.0, highLimitMs: 33.3 },
  { id: 'river', label: 'Sông Đế Quốc', mode: 'point', x: 10041, z: -2871, tx: 10110, tz: -2870, to: 2, tod: 'noon', medLimitMs: 14.0, highLimitMs: 33.3 },
  { id: 'swamp', label: 'Cửa sông đầm lầy', mode: 'point', x: -1409, z: 14424, tx: -1500, tz: 14500, to: 12, tod: 'noon', medLimitMs: 14.5, highLimitMs: 33.3 },
  { id: 'hub', label: 'Hub City, sông', mode: 'point', x: 185, z: 30, tx: 90, tz: -10, to: 3, tod: 'noon', medLimitMs: 14.0, highLimitMs: 33.3 },
];

/**
 * `--landmark`: Phase 6 test platform (`?ml=test`) seen at 90 m (LOD0 + shadows) and from 2 km (imposter).
 * Add `--no-ml` for the same views without the landmark (A/B). Report: docs/phase6_shots.
 */
const LANDMARK_SPOTS: readonly Spot[] = [
  { id: 'ml_near', label: 'Bệ thử 90 m (LOD0)', mode: 'point', x: 777, z: -209, tx: 857, tz: -249, to: 8, tod: 'noon', medLimitMs: 14.0, highLimitMs: 33.3 },
  { id: 'ml_far', label: 'Bệ thử 2 km (imposter)', mode: 'point', x: -943, z: 621, tx: 857, tz: -249, to: 8, tod: 'noon', medLimitMs: 14.0, highLimitMs: 33.3 },
];

/**
 * `--citadel`: Phase 7C rev2 Nghịch Thiên thành (`?ml=citadel`) at fixed worldTime t=72135 s (median clearance ~1173 m):
 *   - `cit_cloud30`: outside Mana Cloud Shell at ~1.23 km (~30% of 1080p viewport; budget Med <= +1.5 ms, High <= +2.5 ms)
 *   - `cit_near`:    inside Eye of the Storm on South Forecourt (LOD0 + effects + Phase 4 foliage + eye cloud walls)
 *   - `cit_far`:     6 km outside cloud shell (cloud shell only, 0 citadel triangles / draw calls)
 * Add `--no-ml` for the exact same cameras WITHOUT the island (A/B). Report: docs/phase7_shots/perf_*.
 */
function buildCitadelSpots(): Spot[] {
  const t = 72135;
  const p = islandPose(DEFAULT_SEED, t);
  const w = (lx: number, ly: number, lz: number) => landmarkToWorld(p, lx, ly, lz);
  const cloud30Cam = w(750, -180, 960);
  const nearCam = w(0, 5.0, 294);
  const nearTgt = w(0, 92, -45);
  const farCam = w(3450, -900, 4910);
  const ctrTgt = w(0, -5, 0);
  return [
    { id: 'cit_cloud30', label: 'Vỏ mây ~30% màn hình (1.23 km)', mode: 'world', x: cloud30Cam.x, y: cloud30Cam.y, z: cloud30Cam.z, tx: ctrTgt.x, ty: ctrTgt.y, tz: ctrTgt.z, fov: 46, islandTime: t, tod: 'golden_hour', medLimitMs: 14.0, highLimitMs: 33.3 },
    { id: 'cit_near', label: 'Trong mắt bão (LOD0, 286 m)', mode: 'world', x: nearCam.x, y: nearCam.y, z: nearCam.z, tx: nearTgt.x, ty: nearTgt.y, tz: nearTgt.z, fov: 52, islandTime: t, tod: 'golden_hour', medLimitMs: 14.0, highLimitMs: 33.3 },
    { id: 'cit_far', label: 'Vỏ mây xa 6 km', mode: 'world', x: farCam.x, y: farCam.y, z: farCam.z, tx: ctrTgt.x, ty: ctrTgt.y, tz: ctrTgt.z, fov: 46, islandTime: t, tod: 'dawn', medLimitMs: 14.0, highLimitMs: 33.3 },
  ];
}

const WARMUP_FRAMES = 60;
const INTER_REPEAT_WARMUP_FRAMES = 25;
const COOLDOWN_BETWEEN_SPOTS_MS = 12000;
const COOLDOWN_BETWEEN_REPEATS_MS = 3000;
const REPEATS = 3;
const FRAMES_PER_REPEAT = 10;

function readNvidiaTempC(): number | null {
  try {
    const out = execFileSync(
      'nvidia-smi',
      ['--query-gpu=temperature.gpu', '--format=csv,noheader'],
      { encoding: 'utf8', timeout: 2000 },
    ).trim();
    const v = Number.parseFloat(out);
    return Number.isFinite(v) ? v : null;
  } catch {
    return null;
  }
}

/** Highest of a few samples taken before the test browser starts. */
function readGpuUtilization(): number | null {
  try {
    let max = 0;
    for (let i = 0; i < 4; i++) {
      max = Math.max(max, Number.parseFloat(execFileSync('nvidia-smi', ['--query-gpu=utilization.gpu', '--format=csv,noheader,nounits'], { encoding: 'utf8', timeout: 2000 })));
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 700);
    }
    return Number.isFinite(max) ? max : null;
  } catch {
    return null;
  }
}

async function waitThermalCooldown(minWaitMs: number, maxTempC = 72, maxWaitMs = 55000): Promise<void> {
  const t0 = Date.now();
  await sleep(minWaitMs);
  while (Date.now() - t0 < maxWaitMs) {
    const tc = readNvidiaTempC();
    if (tc === null || tc <= maxTempC) break;
    await sleep(3000);
  }
}

async function main() {
  const captureStage1 = process.argv.includes('--capture-stage1');
  const captureR2 = process.argv.includes('--capture-r2') || captureStage1;
  const shotsOnly = process.argv.includes('--shots-only');
  const stage2 = process.argv.includes('--stage2');
  const stage3 = process.argv.includes('--stage3');
  const stage4 = process.argv.includes('--stage4');
  const outArg = process.argv.find((a) => a.startsWith('--out='))?.slice(6);
  // --regions=18,10 measures a subset; --dist=path serves another build (A/B runs); both need --out to keep the full report
  const only = process.argv.find((a) => a.startsWith('--regions='))?.slice(10).split(',');
  const distArg = process.argv.find((a) => a.startsWith('--dist='))?.slice(7);
  if ((only || distArg) && !outArg) throw new Error('--regions / --dist need --out=dir');
  const water = process.argv.includes('--water');
  const landmark = process.argv.includes('--landmark');
  const citadel = process.argv.includes('--citadel');
  const mlParam = process.argv.includes('--no-ml') ? '&island=0&skyClouds=0' : citadel ? '&ml=citadel' : landmark ? '&ml=test' : '';
  const allSpots = citadel ? buildCitadelSpots() : landmark ? LANDMARK_SPOTS : water ? WATER_SPOTS : stage4 ? STAGE4_SPOTS : stage3 ? STAGE3_SPOTS : stage2 ? STAGE2_SPOTS : PROTOCOL_SPOTS;
  const outDir = resolve(outArg ?? (citadel ? `docs/phase7_shots/perf_${mlParam ? 'with_island' : 'no_island'}` : landmark ? `docs/phase6_shots/${mlParam ? 'with_ml' : 'no_ml'}` : water ? 'docs/phase5_shots' : `docs/phase4a_stage${stage4 ? 4 : stage3 ? 3 : stage2 ? 2 : 1}_shots`));
  mkdirSync(outDir, { recursive: true });
  const spots = only ? allSpots.filter((s) => only.includes(s.id)) : allSpots;
  const otherGpuLoad = readGpuUtilization();
  if (otherGpuLoad !== null && otherGpuLoad > 12) console.warn(`[WARN] GPU already ${otherGpuLoad}% busy with other programs: absolute results will be too slow.`);

  const port = 5197;
  // Resolved like a module import, so it also works from a git worktree without its own node_modules
  const viteBin = join(dirname(require.resolve('vite/package.json')), 'bin', 'vite.js');
  const proc: ChildProcess = spawn(
    process.execPath,
    [viteBin, 'preview', 'apps/client', '--host', '127.0.0.1', '--port', String(port), '--strictPort', ...(distArg ? ['--outDir', resolve(distArg)] : [])],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
  const baseUrl = `http://127.0.0.1:${port}`;
  await waitHttp(baseUrl);

  const browser = await chromium.launch({
    executablePath: findChrome(),
    headless: true,
    args: [
      '--ignore-gpu-blocklist',
      '--enable-webgl',
      '--enable-webgl2',
      '--use-gl=angle',
      '--use-angle=d3d11',
      '--disable-gpu-vsync',
      '--disable-frame-rate-limit',
      '--headless=new',
      '--window-size=1920,1080',
    ],
  });

  try {
    const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    page.on('pageerror', (err) => console.error('[PAGEERROR]', err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error' || /context/i.test(msg.text())) console.error('[CONSOLE ERROR]', msg.text());
    });

    await page.goto(`${baseUrl}/?shot=S1&tier=medium&freeze=1&hud=0${mlParam}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForFunction(() => Boolean((window as unknown as { __HUB_CITY__?: { isReady(): boolean } }).__HUB_CITY__?.isReady()), undefined, { timeout: 60000 });

    const gpuInfo = await page.evaluate(() => (window as unknown as { __HUB_CITY__: { getGpuInfo(): { renderer: string; isSoftwareRenderer: boolean } } }).__HUB_CITY__.getGpuInfo());
    if (gpuInfo.isSoftwareRenderer) throw new Error(`Software renderer rejected: ${gpuInfo.renderer}`);

    console.log('=== Fixed GPU Measurement Protocol ===');
    console.log(`GPU: ${gpuInfo.renderer}`);
    console.log(`Order: [11] -> [2] -> [9] | Tiers: Medium -> High | Warmup: ${WARMUP_FRAMES}f | Cooldown: ${COOLDOWN_BETWEEN_SPOTS_MS / 1000}s / ${COOLDOWN_BETWEEN_REPEATS_MS / 1000}s | Repeats: ${REPEATS}x${FRAMES_PER_REPEAT}f\n`);

    const results: Array<Record<string, unknown>> = [];

    for (const spot of (shotsOnly ? [] : spots)) {
      for (const tier of ['medium', 'high'] as const) {
        // 1. Cool down GPU at 0% load before each (region, tier) until >=12s elapsed AND temp <= 64°C (eliminates GPU Boost thermal drift!)
        await page.evaluate(() => (window as unknown as { __HUB_CITY__: { setRenderPaused(v: boolean): void } }).__HUB_CITY__.setRenderPaused(true));
        await waitThermalCooldown(COOLDOWN_BETWEEN_SPOTS_MS, 64, 65000);
        await page.evaluate(() => (window as unknown as { __HUB_CITY__: { setRenderPaused(v: boolean): void } }).__HUB_CITY__.setRenderPaused(false));

        // 2. Move camera & set tier
        await page.evaluate(async ({ s, t }) => {
          const api = (window as unknown as {
            __HUB_CITY__: {
              setQuality(q: string): void;
              setToD(t: string): void;
              jumpToShot(id: string, o: unknown): Promise<boolean>;
              jumpToPoint(x: number, z: number, go: number, tx: number, tz: number, to: number): Promise<void>;
              jumpToWorld(x: number, y: number, z: number, tx: number, ty: number, tz: number, fov?: number): Promise<unknown>;
              island?: { freeze(v: boolean): void; setTime(t: number): void };
              meshLandmarks?: { isLoading(): boolean; update(): void };
            };
          }).__HUB_CITY__;
          if (s.mode === 'shot') {
            await api.jumpToShot(s.shotId!, { tier: t, tod: s.tod, freeze: true, hideOverlays: true });
          } else if (s.mode === 'world') {
            api.setQuality(t);
            api.setToD(s.tod);
            if (s.islandTime !== undefined && api.island) {
              api.island.freeze(true);
              api.island.setTime(s.islandTime);
            }
            await api.jumpToWorld(s.x!, s.y!, s.z!, s.tx!, s.ty!, s.tz!, s.fov);
            if (api.meshLandmarks) {
              const deadline = performance.now() + 10000;
              while (api.meshLandmarks.isLoading() && performance.now() < deadline) {
                await new Promise((r) => setTimeout(r, 40));
                api.meshLandmarks.update();
              }
              api.meshLandmarks.update();
            }
          } else {
            api.setQuality(t);
            api.setToD(s.tod);
            await api.jumpToPoint(s.x!, s.z!, 2.0, s.tx!, s.tz!, s.to!);
          }
        }, { s: spot, t: tier });

        // 3. Fixed warm-up (60 frames -> exits NVIDIA P8 idle clock cleanly into P0!)
        await page.evaluate(`(async () => { for (let k = 0; k < ${WARMUP_FRAMES}; k++) await new Promise((r) => requestAnimationFrame(() => r())); })()`);
        const gpuStateBefore = readNvidiaTelemetry();

        // 4. 3 independent repeats with 3 s GPU-idle cool-down + 25-frame P0 wake-up between repeats
        const repeatMeans: number[] = [];
        let calls = 0;
        let tris = 0;
        let vramMB = 0;
        let foliageStats: unknown = null;

        for (let r = 0; r < REPEATS; r++) {
          if (r > 0) {
            await page.evaluate(() => (window as unknown as { __HUB_CITY__: { setRenderPaused(v: boolean): void } }).__HUB_CITY__.setRenderPaused(true));
            await sleep(COOLDOWN_BETWEEN_REPEATS_MS);
            await page.evaluate(() => (window as unknown as { __HUB_CITY__: { setRenderPaused(v: boolean): void } }).__HUB_CITY__.setRenderPaused(false));
            await page.evaluate(`(async () => { for (let k = 0; k < ${INTER_REPEAT_WARMUP_FRAMES}; k++) await new Promise((r) => requestAnimationFrame(() => r())); })()`);
          }
          const m = await page.evaluate(async (nFrames) => {
            const api = (window as unknown as {
              __HUB_CITY__: {
                getFoliageStats(): unknown;
                measurePerf(o: unknown): Promise<{
                  totalCalls: number;
                  totalTriangles: number;
                  vram: { totalEstimatedMB: number };
                  timing: { gpuAvgMs: number };
                }>;
              };
            }).__HUB_CITY__;
            const p = await api.measurePerf({ rafSampleFrames: 6, gpuSampleRuns: 1, gpuSampleFramesPerRun: nFrames, warmupFrames: 3 });
            return {
              gpuAvgMs: p.timing.gpuAvgMs,
              calls: p.totalCalls,
              tris: p.totalTriangles,
              vramMB: p.vram.totalEstimatedMB,
              foliage: api.getFoliageStats(),
            };
          }, FRAMES_PER_REPEAT);
          repeatMeans.push(m.gpuAvgMs);
          calls = m.calls;
          tris = m.tris;
          vramMB = m.vramMB;
          foliageStats = m.foliage;
        }

        // A lost WebGL context renders nothing and would report a perfect 0 ms
        if (calls === 0) throw new Error(`[${spot.id}] ${tier}: 0 draw calls - WebGL context lost, measurement invalid`);

        // 5. Per-pass breakdown right after repeats
        const breakdown = await page.evaluate(async () => {
          const api = (window as unknown as { __HUB_CITY__: { profileMediumBreakdown(): Promise<unknown> } }).__HUB_CITY__;
          return await api.profileMediumBreakdown();
        });

        const med = +median3(repeatMeans).toFixed(2);
        const minV = +Math.min(...repeatMeans).toFixed(2);
        const maxV = +Math.max(...repeatMeans).toFixed(2);
        const spread = +(maxV - minV).toFixed(2);
        const limit = tier === 'medium' ? spot.medLimitMs : spot.highLimitMs;
        const pass = med <= limit;

        const row = {
          region: spot.id,
          label: spot.label,
          tier,
          gpuTelemetry: gpuStateBefore,
          repeatMeansMs: repeatMeans,
          medianMs: med,
          minMs: minV,
          maxMs: maxV,
          spreadMs: spread,
          fpsMedian: +(1000 / Math.max(0.01, med)).toFixed(1),
          limitMs: limit,
          pass,
          calls,
          tris,
          vramMB,
          foliage: foliageStats,
          breakdown,
        };
        results.push(row);
        const brk = breakdown as { scatterDeltaMs: number; shadowsDeltaMs: number; terrainDeltaMs: number };
        console.log(
          `[${spot.id.padEnd(2)}] ${tier.toUpperCase().padEnd(6)} | median=${med.toFixed(2)} ms [${minV.toFixed(2)}..${maxV.toFixed(2)}, spread=${spread.toFixed(2)}] | ${row.fpsMedian} fps | calls=${calls} tris=${tris} | scat=${brk.scatterDeltaMs}ms shad=${brk.shadowsDeltaMs}ms terr=${brk.terrainDeltaMs}ms | (${gpuStateBefore}) | <=${limit}ms ${pass ? 'PASS' : 'FAIL'}`,
        );
      }
    }

    // Optional: Capture updated [2] before/after screenshots & verify restored original [2] noon targets
    let r2Check: Record<string, unknown> | null = null;
    if (captureR2) {
      console.log('[Capture] Capturing Region [2] shots...');
      await page.evaluate(() => (window as unknown as { __HUB_CITY__: { setRenderPaused(v: boolean): void } }).__HUB_CITY__.setRenderPaused(false));

      // Capture both Medium and High 2 m + aerial shots of [2]
      await page.evaluate(async () => {
        const api = (window as unknown as { __HUB_CITY__: { setQuality(q: string): void; setToD(t: string): void; jumpToPoint(x: number, z: number, go: number, tx: number, tz: number, to: number): Promise<void> } }).__HUB_CITY__;
        api.setQuality('high');
        api.setToD('noon');
        await api.jumpToPoint(-6288, -2062, 2.0, -6298, -2167, 10.0);
      });
      console.log('[Capture] Jumped to [2] 2m High, taking screenshot...');
      await page.evaluate(`(async () => { for (let k = 0; k < 8; k++) await new Promise((r) => requestAnimationFrame(() => r())); })()`);
      const r2NnHigh = await page.screenshot({ type: 'png' });
      writeFileSync(join(outDir, 'R2_noon.png'), r2NnHigh);
      const nnM = await measureBottom13(r2NnHigh);

      await page.evaluate(() => (window as unknown as { __HUB_CITY__: { setToD(t: string): void } }).__HUB_CITY__.setToD('twilight'));
      await page.evaluate(`(async () => { for (let k = 0; k < 6; k++) await new Promise((r) => requestAnimationFrame(() => r())); })()`);
      const r2TwHigh = await page.screenshot({ type: 'png' });
      writeFileSync(join(outDir, 'R2_twilight.png'), r2TwHigh);
      const twM = await measureBottom13(r2TwHigh);

      // Medium 2 m & Medium aerial shots (specifically to verify Medium far-imposter visual quality!)
      await page.evaluate(async () => {
        const api = (window as unknown as { __HUB_CITY__: { setQuality(q: string): void; setToD(t: string): void; jumpToPoint(x: number, z: number, go: number, tx: number, tz: number, to: number): Promise<void> } }).__HUB_CITY__;
        api.setQuality('medium');
        api.setToD('noon');
        await api.jumpToPoint(-6288, -2062, 2.0, -6298, -2167, 10.0);
      });
      await page.evaluate(`(async () => { for (let k = 0; k < 6; k++) await new Promise((r) => requestAnimationFrame(() => r())); })()`);
      writeFileSync(join(outDir, 'R2_medium_2m.png'), await page.screenshot({ type: 'png' }));

      await page.evaluate(async () => {
        const api = (window as unknown as { __HUB_CITY__: { setQuality(q: string): void; setToD(t: string): void; jumpToPoint(x: number, z: number, go: number, tx: number, tz: number, to: number): Promise<void> } }).__HUB_CITY__;
        api.setQuality('medium');
        api.setToD('noon');
        await api.jumpToPoint(-6288, -1930, 115.0, -6298, -2180, 6.0);
      });
      await page.evaluate(`(async () => { for (let k = 0; k < 6; k++) await new Promise((r) => requestAnimationFrame(() => r())); })()`);
      writeFileSync(join(outDir, 'R2_medium_aerial.png'), await page.screenshot({ type: 'png' }));

      // High aerial noon & twilight + close-up tree
      await page.evaluate(async () => {
        const api = (window as unknown as { __HUB_CITY__: { setQuality(q: string): void; setToD(t: string): void; jumpToPoint(x: number, z: number, go: number, tx: number, tz: number, to: number): Promise<void> } }).__HUB_CITY__;
        api.setQuality('high');
        api.setToD('noon');
        await api.jumpToPoint(-6288, -1930, 115.0, -6298, -2180, 6.0);
      });
      await page.evaluate(`(async () => { for (let k = 0; k < 6; k++) await new Promise((r) => requestAnimationFrame(() => r())); })()`);
      writeFileSync(join(outDir, 'R2_aerial_noon.png'), await page.screenshot({ type: 'png' }));

      await page.evaluate(() => (window as unknown as { __HUB_CITY__: { setToD(t: string): void } }).__HUB_CITY__.setToD('twilight'));
      await page.evaluate(`(async () => { for (let k = 0; k < 6; k++) await new Promise((r) => requestAnimationFrame(() => r())); })()`);
      writeFileSync(join(outDir, 'R2_aerial_twilight.png'), await page.screenshot({ type: 'png' }));

      await page.evaluate(async () => {
        const api = (window as unknown as { __HUB_CITY__: { setToD(t: string): void; jumpToPoint(x: number, z: number, go: number, tx: number, tz: number, to: number): Promise<void> } }).__HUB_CITY__;
        api.setToD('noon');
        await api.jumpToPoint(-6278, -2049, 2.0, -6292.8, -2060.3, 6.0);
      });
      await page.evaluate(`(async () => { for (let k = 0; k < 6; k++) await new Promise((r) => requestAnimationFrame(() => r())); })()`);
      writeFileSync(join(outDir, 'closeup_tree_r2.png'), await page.screenshot({ type: 'png' }));

      const nnLumaPass = nnM.luma >= 70 && nnM.luma <= 98;
      const nnRgPass = nnM.rg >= 0.72 && nnM.rg <= 1.02;
      const twLumaPass = twM.luma >= 32 && twM.luma <= 48;
      const twRgPass = twM.rg >= 0.95 && twM.rg <= 1.35;

      r2Check = {
        noon: { ...nnM, targetLuma: [70, 98], targetRG: [0.72, 1.02], lumaPass: nnLumaPass, rgPass: nnRgPass },
        twilight: { ...twM, targetLuma: [32, 48], targetRG: [0.95, 1.35], lumaPass: twLumaPass, rgPass: twRgPass },
      };
      console.log('\n=== Region [2] Restored Target Verification ===');
      console.log(JSON.stringify(r2Check, null, 2));
    }

    let s1Check: Record<string, unknown> | null = null;
    if (captureStage1) {
      await page.evaluate(async () => {
        const api = (window as unknown as { __HUB_CITY__: { jumpToShot(id: string, o: unknown): Promise<boolean> } }).__HUB_CITY__;
        await api.jumpToShot('S1', { tier: 'high', tod: 'twilight', freeze: true, hideOverlays: true });
      });
      await page.evaluate(`(async () => { for (let k = 0; k < 8; k++) await new Promise((r) => requestAnimationFrame(() => r())); })()`);
      const s1Tw = await page.screenshot({ type: 'png' });
      writeFileSync(join(outDir, 'S1_twilight.png'), s1Tw);
      const s1TwM = await measureBottom13(s1Tw);

      await page.evaluate(async () => {
        const api = (window as unknown as { __HUB_CITY__: { jumpToShot(id: string, o: unknown): Promise<boolean> } }).__HUB_CITY__;
        await api.jumpToShot('S1', { tier: 'high', tod: 'noon', freeze: true, hideOverlays: true });
      });
      await page.evaluate(`(async () => { for (let k = 0; k < 8; k++) await new Promise((r) => requestAnimationFrame(() => r())); })()`);
      const s1Nn = await page.screenshot({ type: 'png' });
      writeFileSync(join(outDir, 'S1_noon.png'), s1Nn);
      const s1NnM = await measureBottom13(s1Nn);

      await page.evaluate(async () => {
        const api = (window as unknown as { __HUB_CITY__: { jumpToShot(id: string, o: unknown): Promise<boolean> } }).__HUB_CITY__;
        await api.jumpToShot('S1_19', { tier: 'high', freeze: true, hideOverlays: true });
      });
      await page.evaluate(`(async () => { for (let k = 0; k < 8; k++) await new Promise((r) => requestAnimationFrame(() => r())); })()`);
      writeFileSync(join(outDir, 'S1_19.png'), await page.screenshot({ type: 'png' }));

      s1Check = {
        twilight: { ...s1TwM, targetLuma: [40, 55], targetRG: [2.0, 2.3], lumaPass: s1TwM.luma >= 40 && s1TwM.luma <= 55, rgPass: s1TwM.rg >= 2.0 && s1TwM.rg <= 2.3 },
        noon: { ...s1NnM, targetLuma: [75, 100], targetRGMin: 1.3, lumaPass: s1NnM.luma >= 75 && s1NnM.luma <= 100, rgPass: s1NnM.rg >= 1.3 },
      };
      console.log('\n=== Region [11] S1 Target Verification ===');
      console.log(JSON.stringify(s1Check, null, 2));
    }

    if (!shotsOnly) {
      writeFileSync(join(outDir, water ? 'water_perf_report.json' : stage4 ? 'stage4_perf_report.json' : stage3 ? 'stage3_perf_report.json' : stage2 ? 'stage2_perf_report.json' : 'perf_protocol_report.json'), JSON.stringify({ gpu: gpuInfo, otherGpuLoadPct: otherGpuLoad, protocol: { warmupFrames: WARMUP_FRAMES, cooldownBetweenSpotsMs: COOLDOWN_BETWEEN_SPOTS_MS, cooldownBetweenRepeatsMs: COOLDOWN_BETWEEN_REPEATS_MS, repeats: REPEATS, framesPerRepeat: FRAMES_PER_REPEAT, order: spots.map((s) => s.id) }, results, r2Check, s1Check }, null, 2));
    }
  } finally {
    await browser.close();
    proc.kill();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
