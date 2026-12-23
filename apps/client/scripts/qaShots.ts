/**
 * Automated baseline screenshot capture & performance measurement script (`npm run qa:shots`).
 *
 * Uses `playwright-core` driving an installed Chromium/Chrome/Edge browser with hardware GPU.
 * Renderer-agnostic: communicates exclusively through URL parameters (`?shot=...&tier=...&freeze=1&hud=0`)
 * and the public `window.__HUB_CITY__` QA interface so it survives the rendering rebuild.
 *
 * Usage:
 *   npm run qa:shots
 *   tsx apps/client/scripts/qaShots.ts [--out=docs/baseline] [--width=1920] [--height=1080] [--skip-perf] [--url=http://...]
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { cpus, platform, release, totalmem } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium, type Browser, type Page } from 'playwright-core';
import { SHOT_BOOKMARKS, type ShotQualityTier } from '../src/qa/shotBookmarks.ts';
import type { FramePerfReport, GpuInfo } from '../src/qa/perfProbe.ts';

interface QaHubHandle {
  isReady(): boolean;
  getGpuInfo(): GpuInfo;
  getTerrainLoadStats?(): {
    macroLoadMs: number;
    macroCompressedBytes: number;
    tilesLoaded: number;
    tilesCompressedBytes: number;
    totalTileLoadMs: number;
    avgTileLoadMs: number;
  };
  getState(): {
    bookmark: string;
    quality: string;
    tod: string;
    loadedChunks: number;
    frozen: boolean;
    cameraPos: number[];
    targetPos: number[];
  };
  measurePerf(opts?: {
    rafSampleFrames?: number;
    gpuSampleRuns?: number;
    gpuSampleFramesPerRun?: number;
    warmupFrames?: number;
  }): Promise<FramePerfReport>;
}

interface ForegroundLumaMetric {
  shotId: string;
  tod?: string;
  band: 'bottom_13pct';
  meanLuma255: number;
  p10Luma255: number;
  p50Luma255: number;
  p90Luma255: number;
  meanSrgbR: number;
  meanSrgbG: number;
  meanSrgbB: number;
  srgbRedGreenRatio: number;
}

interface DeterminismCheck {
  shotId: string;
  identicalBytes: boolean;
  meanAbsDiff: number;
  maxAbsDiff: number;
  pctPixelsDiffGt1: number;
}

interface ShotTierMeasurement {
  shotId: string;
  tier: ShotQualityTier;
  state: ReturnType<QaHubHandle['getState']>;
  perf: FramePerfReport;
}

const TIERS: readonly ShotQualityTier[] = ['low', 'medium', 'high'];

function parseArgs(): {
  outDir: string;
  width: number;
  height: number;
  skipPerf: boolean;
  url: string | null;
} {
  let outDir = 'docs/baseline';
  let width = 1920;
  let height = 1080;
  let skipPerf = false;
  let url: string | null = null;
  for (const arg of process.argv.slice(2)) {
    if (arg.startsWith('--out=')) outDir = arg.slice(6);
    else if (arg.startsWith('--width=')) width = Number(arg.slice(8));
    else if (arg.startsWith('--height=')) height = Number(arg.slice(9));
    else if (arg === '--skip-perf') skipPerf = true;
    else if (arg.startsWith('--url=')) url = arg.slice(6);
  }
  return { outDir, width, height, skipPerf, url };
}

function findChromeExecutable(): string {
  const candidates: string[] = [];
  if (process.env.CHROME_PATH) candidates.push(process.env.CHROME_PATH);
  if (process.platform === 'win32') {
    const pf = process.env.ProgramFiles ?? 'C:\\Program Files';
    const pf86 = process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)';
    const local = process.env.LOCALAPPDATA ?? '';
    candidates.push(
      join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      join(local, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    );
  } else if (process.platform === 'darwin') {
    candidates.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    );
  } else {
    candidates.push('/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser');
  }
  for (const p of candidates) {
    if (p && existsSync(p)) return p;
  }
  throw new Error(
    `Could not find installed Chrome/Edge executable. Checked:\n${candidates.join('\n')}\nSet CHROME_PATH env var to override.`,
  );
}

async function waitForHttp(url: string, timeoutMs = 20000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      /* server starting */
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for dev server at ${url}`);
}

async function startViteServer(port: number): Promise<{ proc: ChildProcess; baseUrl: string }> {
  const usePreview = existsSync(resolve('apps/client/dist/index.html'));
  const viteBin = resolve('node_modules/vite/bin/vite.js');
  const viteArgs = usePreview
    ? [viteBin, 'preview', 'apps/client', '--host', '127.0.0.1', '--port', String(port), '--strictPort']
    : [viteBin, 'apps/client', '--host', '127.0.0.1', '--port', String(port), '--strictPort'];

  const proc = spawn(process.execPath, viteArgs, {
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const logs: string[] = [];
  proc.stdout?.on('data', (d) => logs.push(String(d)));
  proc.stderr?.on('data', (d) => logs.push(String(d)));

  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    await waitForHttp(baseUrl, 20000);
  } catch (err) {
    proc.kill();
    throw new Error(`${String(err)}\nVite output:\n${logs.join('')}`);
  }
  console.log(`Server ready (${usePreview ? 'vite preview' : 'vite dev'}): ${baseUrl}`);
  return { proc, baseUrl };
}

async function openShotPage(page: Page, baseUrl: string, shotId: string, tier: ShotQualityTier): Promise<void> {
  const targetUrl = `${baseUrl}/?shot=${encodeURIComponent(shotId)}&tier=${tier}&freeze=1&hud=0`;
  await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(
    () => {
      const h = (window as unknown as { __HUB_CITY__?: QaHubHandle }).__HUB_CITY__;
      return Boolean(h && h.isReady());
    },
    undefined,
    { timeout: 60000 },
  );
  // Wait a few animation frames so GPU buffers & shadow maps settle cleanly
  await page.evaluate(
    `(async () => {
      for (let i = 0; i < 6; i++) {
        await new Promise((r) => requestAnimationFrame(() => r()));
      }
    })()`,
  );
}

async function comparePngBuffersInPage(page: Page, a: Buffer, b: Buffer): Promise<Omit<DeterminismCheck, 'shotId'>> {
  const identicalBytes = a.equals(b);
  if (identicalBytes) {
    return { identicalBytes: true, meanAbsDiff: 0, maxAbsDiff: 0, pctPixelsDiffGt1: 0 };
  }
  const b64A = a.toString('base64');
  const b64B = b.toString('base64');
  const diff = await page.evaluate(
    async ([s1, s2]) => {
      const imgs: ImageData[] = [];
      for (const b64 of [s1, s2]) {
        const res = await fetch(`data:image/png;base64,${b64}`);
        const blob = await res.blob();
        const bmp = await createImageBitmap(blob);
        const c = document.createElement('canvas');
        c.width = bmp.width;
        c.height = bmp.height;
        const ctx = c.getContext('2d')!;
        ctx.drawImage(bmp, 0, 0);
        imgs.push(ctx.getImageData(0, 0, bmp.width, bmp.height));
        bmp.close();
      }
      const [i1, i2] = imgs;
      const len = Math.min(i1.data.length, i2.data.length);
      let sumAbs = 0;
      let maxAbs = 0;
      let diffPx = 0;
      const pixels = len / 4;
      for (let i = 0; i < len; i += 4) {
        const dr = Math.abs(i1.data[i] - i2.data[i]);
        const dg = Math.abs(i1.data[i + 1] - i2.data[i + 1]);
        const db = Math.abs(i1.data[i + 2] - i2.data[i + 2]);
        sumAbs += (dr + dg + db) / 3;
        const m = Math.max(dr, dg, db);
        if (m > maxAbs) maxAbs = m;
        if (m > 1) diffPx++;
      }
      return {
        meanAbsDiff: Math.round((sumAbs / Math.max(1, pixels)) * 10000) / 10000,
        maxAbsDiff: maxAbs,
        pctPixelsDiffGt1: Math.round((diffPx / Math.max(1, pixels)) * 10000) / 100,
      };
    },
    [b64A, b64B] as const,
  );
  return { identicalBytes: false, ...diff };
}

/** Measures Rec.709 sRGB luminance (0..255) and sRGB R/G ratio across the bottom 13% foreground band. */
async function measureForegroundLuminanceInPage(page: Page, png: Buffer): Promise<Omit<ForegroundLumaMetric, 'shotId' | 'tod'>> {
  const b64 = png.toString('base64');
  return await page.evaluate(async (src) => {
    const res = await fetch(`data:image/png;base64,${src}`);
    const blob = await res.blob();
    const bmp = await createImageBitmap(blob);
    const c = document.createElement('canvas');
    c.width = bmp.width;
    c.height = bmp.height;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(bmp, 0, 0);
    const yStart = Math.floor(bmp.height * 0.87);
    const img = ctx.getImageData(0, yStart, bmp.width, bmp.height - yStart).data;
    bmp.close();
    const hist = new Uint32Array(256);
    let sum = 0;
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    const n = img.length / 4;
    for (let i = 0; i < img.length; i += 4) {
      const r = img[i];
      const g = img[i + 1];
      const b = img[i + 2];
      const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      sum += l;
      sumR += r;
      sumG += g;
      sumB += b;
      hist[Math.max(0, Math.min(255, Math.round(l)))]++;
    }
    let acc = 0;
    let p10 = 0;
    let p50 = 0;
    let p90 = 0;
    for (let v = 0; v < 256; v++) {
      acc += hist[v];
      if (!p10 && acc >= n * 0.1) p10 = v;
      if (!p50 && acc >= n * 0.5) p50 = v;
      if (!p90 && acc >= n * 0.9) p90 = v;
    }
    const meanR = sumR / Math.max(1, n);
    const meanG = sumG / Math.max(1, n);
    const meanB = sumB / Math.max(1, n);
    return {
      band: 'bottom_13pct' as const,
      meanLuma255: Math.round((sum / Math.max(1, n)) * 100) / 100,
      p10Luma255: p10,
      p50Luma255: p50,
      p90Luma255: p90,
      meanSrgbR: Math.round(meanR * 100) / 100,
      meanSrgbG: Math.round(meanG * 100) / 100,
      meanSrgbB: Math.round(meanB * 100) / 100,
      srgbRedGreenRatio: Math.round((meanR / Math.max(0.01, meanG)) * 1000) / 1000,
    };
  }, b64);
}

async function main(): Promise<void> {
  const opts = parseArgs();
  const outAbs = resolve(opts.outDir);
  mkdirSync(outAbs, { recursive: true });

  const chromePath = findChromeExecutable();
  console.log(`Browser executable: ${chromePath}`);

  const port = 5179;
  const server = opts.url ? null : await startViteServer(port);
  const baseUrl = opts.url ?? server!.baseUrl;

  const gpuLaunchArgs = [
    '--ignore-gpu-blocklist',
    '--enable-webgl',
    '--enable-webgl2',
    '--use-gl=angle',
    process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=default',
    '--disable-gpu-vsync',
    '--disable-frame-rate-limit',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
    '--no-first-run',
    '--no-default-browser-check',
  ];

  let browser: Browser | null = null;
  // Prefer --headless=new with real hardware GPU (avoids Windows DWM off-screen compositor stalls)
  browser = await chromium.launch({
    executablePath: chromePath,
    headless: true,
    args: [...gpuLaunchArgs, '--headless=new', `--window-size=${opts.width},${opts.height}`],
  });

  try {
    const context = await browser.newContext({
      viewport: { width: opts.width, height: opts.height },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();

    const pageErrors: string[] = [];
    page.on('pageerror', (err) => {
      const msg = String(err);
      pageErrors.push(msg);
      console.error(`[pageerror] ${msg}`);
    });
    page.on('console', (msg) => {
      if (msg.type() === 'error') pageErrors.push(`console.error: ${msg.text()}`);
    });

    // Verify real GPU on first navigation — FAIL LOUDLY on SwiftShader / software renderer
    await openShotPage(page, baseUrl, SHOT_BOOKMARKS[0].id, 'high');
    const gpuInfo = await page.evaluate(() => {
      const h = (window as unknown as { __HUB_CITY__: QaHubHandle }).__HUB_CITY__;
      return h.getGpuInfo();
    });

    console.log('\n=== WebGL Hardware Check ===');
    console.log(`Vendor:   ${gpuInfo.vendor}`);
    console.log(`Renderer: ${gpuInfo.renderer}`);
    console.log(`WebGL:    ${gpuInfo.version}`);
    console.log(`Buffer:   ${gpuInfo.drawingBufferWidth}x${gpuInfo.drawingBufferHeight} (dpr=${gpuInfo.devicePixelRatio})`);
    const terrainStats = await page.evaluate(() => {
      const h = (window as unknown as { __HUB_CITY__: QaHubHandle }).__HUB_CITY__;
      return h.getTerrainLoadStats?.() ?? null;
    });
    if (terrainStats) {
      console.log(
        `Terrain:  macro=${terrainStats.macroLoadMs} ms (${(terrainStats.macroCompressedBytes / 1024).toFixed(0)} KB), ` +
          `${terrainStats.tilesLoaded} tiles=${terrainStats.totalTileLoadMs} ms ` +
          `(avg ${terrainStats.avgTileLoadMs} ms/tile, ${(terrainStats.tilesCompressedBytes / 1024).toFixed(0)} KB)`,
      );
    }

    if (gpuInfo.isSoftwareRenderer) {
      throw new Error(
        `FATAL: Software WebGL renderer detected ("${gpuInfo.renderer}"). ` +
          `Baseline capture requires a real hardware GPU and refuses SwiftShader/software rendering.`,
      );
    }

    // 1. Capture baseline PNGs at High tier + run consecutive determinism verification + foreground luminance
    const determinism: DeterminismCheck[] = [];
    const foregroundLuminance: ForegroundLumaMetric[] = [];
    console.log('\n=== Capturing High-tier baseline PNGs (2 consecutive runs for determinism) ===');
    for (const shot of SHOT_BOOKMARKS) {
      await openShotPage(page, baseUrl, shot.id, 'high');
      const png1 = await page.screenshot({ type: 'png' });
      const outFile = join(outAbs, `${shot.id}.png`);
      writeFileSync(outFile, png1);
      const fgLuma = await measureForegroundLuminanceInPage(page, png1);
      foregroundLuminance.push({ shotId: shot.id, tod: shot.timeOfDay, ...fgLuma });

      // Run 2: reload cleanly and capture again
      await openShotPage(page, baseUrl, shot.id, 'high');
      const png2 = await page.screenshot({ type: 'png' });
      const cmp = await comparePngBuffersInPage(page, png1, png2);
      determinism.push({ shotId: shot.id, ...cmp });
      console.log(
        `  ${shot.id.padEnd(6)} -> ${outFile} (${(png1.byteLength / 1024).toFixed(1)} KB) | ` +
          `fgLuma13%=${fgLuma.meanLuma255.toFixed(1)} (p50=${fgLuma.p50Luma255}, R/G=${fgLuma.srgbRedGreenRatio.toFixed(2)}) | ` +
          `run1 vs run2: ${cmp.identicalBytes ? 'EXACT MATCH' : `MAE=${cmp.meanAbsDiff}, maxDiff=${cmp.maxAbsDiff}, >1px=${cmp.pctPixelsDiffGt1}%`}`,
      );

      // Always verify S1 at noon alongside twilight so albedo & red/green identity are checked together every run
      if (shot.id === 'S1') {
        const noonUrl = `${baseUrl}/?shot=S1&tier=high&tod=noon&freeze=1&hud=0`;
        await page.goto(noonUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
        await page.waitForFunction(
          () => Boolean((window as unknown as { __HUB_CITY__?: { isReady(): boolean } }).__HUB_CITY__?.isReady()),
          undefined,
          { timeout: 60000 },
        );
        await page.evaluate(`(async () => { for (let i = 0; i < 6; i++) await new Promise((r) => requestAnimationFrame(() => r())); })()`);
        const pngNoon = await page.screenshot({ type: 'png' });
        const noonFile = join(outAbs, 'S1_noon.png');
        writeFileSync(noonFile, pngNoon);
        const noonFg = await measureForegroundLuminanceInPage(page, pngNoon);
        foregroundLuminance.push({ shotId: 'S1_noon', tod: 'noon', ...noonFg });
        console.log(
          `  S1_nn  -> ${noonFile} (${(pngNoon.byteLength / 1024).toFixed(1)} KB) | ` +
            `fgLuma13%=${noonFg.meanLuma255.toFixed(1)} (p50=${noonFg.p50Luma255}, R/G=${noonFg.srgbRedGreenRatio.toFixed(2)})`,
        );
      }
    }

    // 2. Measure every shot x every quality tier
    const measurements: ShotTierMeasurement[] = [];
    if (!opts.skipPerf) {
      console.log('\n=== Measuring Performance (all shots x low/medium/high, 3 runs each) ===');
      console.log(
        'shot   tier    method        rAF FPS  gpuAvg ms  ±std(CV%)  uncap FPS  totalCalls  totalTris   estVRAM(MB)',
      );
      for (const shot of SHOT_BOOKMARKS) {
        for (const tier of TIERS) {
          await openShotPage(page, baseUrl, shot.id, tier);
          const result = await page.evaluate(async () => {
            const h = (window as unknown as { __HUB_CITY__: QaHubHandle }).__HUB_CITY__;
            const state = h.getState();
            const perf = await h.measurePerf({
              warmupFrames: 8,
              rafSampleFrames: 45,
              gpuSampleRuns: 3,
              gpuSampleFramesPerRun: 16,
            });
            return { state, perf };
          });
          measurements.push({ shotId: shot.id, tier, state: result.state, perf: result.perf });
          const p = result.perf;
          const t = p.timing;
          const mTag = t.gpuTimerMethod === 'EXT_disjoint_timer_query_webgl2' ? 'timerQuery' : 'readPixels';
          console.log(
            `${shot.id.padEnd(6)} ${tier.padEnd(6)}  ` +
              `${mTag.padEnd(12)}  ` +
              `${t.rafFps.toFixed(1).padStart(7)}  ${t.gpuAvgMs.toFixed(2).padStart(9)}  ` +
              `${(`${t.gpuStdDevAcrossRunsMs.toFixed(2)}(${t.gpuCvAcrossRunsPct.toFixed(1)}%)`).padStart(10)}  ` +
              `${t.uncappedEstimatedFps.toFixed(1).padStart(9)}  ` +
              `${String(p.totalCalls).padStart(10)}  ` +
              `${String(p.totalTriangles).padStart(10)}  ${p.vram.totalEstimatedMB.toFixed(1).padStart(11)}`,
          );
        }
      }
    }

    const report = {
      capturedAt: new Date().toISOString(),
      resolution: { width: opts.width, height: opts.height },
      browser: {
        executablePath: chromePath,
        version: browser.version(),
      },
      host: {
        platform: `${platform()} ${release()}`,
        cpu: cpus()[0]?.model ?? 'unknown',
        cpuCores: cpus().length,
        totalRamGB: Math.round((totalmem() / (1024 ** 3)) * 10) / 10,
      },
      gpu: gpuInfo,
      pageErrors,
      foregroundLuminance,
      determinism,
      measurements,
    };

    const metricsPath = join(outAbs, 'baseline_metrics.json');
    writeFileSync(metricsPath, JSON.stringify(report, null, 2));
    console.log(`\nSaved metrics JSON -> ${metricsPath}`);

    if (pageErrors.length > 0) {
      console.warn(`\nPage errors encountered (${pageErrors.length}):\n${pageErrors.join('\n')}`);
    }
  } finally {
    await browser?.close();
    if (server) {
      server.proc.kill();
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
