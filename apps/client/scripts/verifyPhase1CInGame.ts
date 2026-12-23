/**
 * Phase 1C Real-Game GPU Visual & Play-Mode Verification Script.
 *
 * Launches `vite preview` + real hardware-GPU Chrome (fails loudly on SwiftShader),
 * captures ground-level AND low-aerial screenshots for all 5 verification spots into
 * `docs/phase1c_verify/`, and runs real Play-Mode walk tests across 1 bridge, 1 ford,
 * and 1 deep-water (>0.8 m) boundary.
 *
 * Usage:
 *   .\node_modules\.bin\tsx.cmd apps/client/scripts/verifyPhase1CInGame.ts
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium, type Browser, type Page } from 'playwright-core';
import { DEFAULT_SEED } from '../../../packages/shared/src/constants.ts';
import { WORLD_ROAD_CROSSINGS } from '../../../packages/shared/src/worldRoads.ts';
import type { ShotBookmark } from '../src/qa/shotBookmarks.ts';

const BRIDGE_CROSSING =
  WORLD_ROAD_CROSSINGS.find((c) => c.crossingKind === 'bridge' && c.riverId === 'river_hub_north') ??
  WORLD_ROAD_CROSSINGS.find((c) => c.crossingKind === 'bridge')!;
const FORD_CROSSING =
  WORLD_ROAD_CROSSINGS.find((c) => c.crossingKind === 'ford' && c.riverId === 'river_hub_north' && c.waterWidth >= 45) ??
  WORLD_ROAD_CROSSINGS.find((c) => c.crossingKind === 'ford')!;
const bSin = Math.sin(BRIDGE_CROSSING.roadYaw);
const bCos = Math.cos(BRIDGE_CROSSING.roadYaw);
const bHalf = BRIDGE_CROSSING.bridgeLength * 0.5 + 22;
const fSin = Math.sin(FORD_CROSSING.roadYaw);
const fCos = Math.cos(FORD_CROSSING.roadYaw);
const fHalf = FORD_CROSSING.bridgeLength * 0.5 + 14;

interface SpotSpec {
  id: string;
  title: string;
  shot: ShotBookmark;
}

const OUT_DIR = resolve(process.cwd(), 'docs/phase1c_verify');
const WIDTH = 1280;
const HEIGHT = 720;

function makeShot(
  id: string,
  label: string,
  pos: { x: number; z: number; groundOffset?: number; waterOffset?: number; absY?: number },
  tgt: { x: number; z: number; groundOffset?: number; waterOffset?: number; absY?: number },
  fov = 55,
  tod: 'noon' | 'golden_hour' = 'noon',
): ShotBookmark {
  const toPoint = (p: { x: number; z: number; groundOffset?: number; waterOffset?: number; absY?: number }) => {
    if (p.absY !== undefined) return { x: p.x, z: p.z, heightMode: 'absolute' as const, heightOffset: p.absY };
    if (p.waterOffset !== undefined) return { x: p.x, z: p.z, heightMode: 'waterOffset' as const, heightOffset: p.waterOffset };
    return { x: p.x, z: p.z, heightMode: 'groundOffset' as const, heightOffset: p.groundOffset ?? 4 };
  };
  return {
    id: id as ShotBookmark['id'],
    label,
    description: label,
    region: '1',
    position: toPoint(pos),
    target: toPoint(tgt),
    fov,
    timeOfDay: tod,
    fallbackTimeOfDay: tod,
    seed: DEFAULT_SEED,
    qualityTier: 'high',
    fixedClockSeconds: 12,
  };
}

const SPOTS: readonly SpotSpec[] = [
  // --- SPOT 1a: East side of [10] volcano flank (N-S ridge crease at x=16712, z=16000..17000) ---
  {
    id: 'spot1a_east10_ground',
    title: 'Spot 1a: East [10] volcano flank (ground-level, looking along x=16712)',
    shot: makeShot(
      'spot1a_east10_ground',
      'Spot 1a East [10] ground',
      { x: 16760, z: 16820, groundOffset: 6 },
      { x: 16712, z: 16420, groundOffset: 4 },
      55,
      'noon',
    ),
  },
  {
    id: 'spot1a_east10_aerial',
    title: 'Spot 1a: East [10] volcano flank (low-aerial over x=16712)',
    shot: makeShot(
      'spot1a_east10_aerial',
      'Spot 1a East [10] aerial',
      { x: 16400, z: 17050, groundOffset: 240 },
      { x: 16712, z: 16450, groundOffset: 0 },
      55,
      'noon',
    ),
  },

  // --- SPOT 1b: Top of [12] terraced plateau (NW terraces around 14650, -7800) ---
  {
    id: 'spot1b_top12_ground',
    title: 'Spot 1b: Top [12] terraces (ground-level at 14500,-7580)',
    shot: makeShot(
      'spot1b_top12_ground',
      'Spot 1b Top [12] ground',
      { x: 14500, z: -7580, groundOffset: 5 },
      { x: 14820, z: -7980, groundOffset: 4 },
      55,
      'noon',
    ),
  },
  {
    id: 'spot1b_top12_aerial',
    title: 'Spot 1b: Top [12] terraces (low-aerial over 14800,-7950)',
    shot: makeShot(
      'spot1b_top12_aerial',
      'Spot 1b Top [12] aerial',
      { x: 14250, z: -7150, groundOffset: 240 },
      { x: 14850, z: -7950, groundOffset: 0 },
      55,
      'noon',
    ),
  },

  // --- SPOT 1c: [4] Alpine area (north of Dwarf Gate around 6700,-5600) ---
  {
    id: 'spot1c_alpine4_ground',
    title: 'Spot 1c: [4] Alpine area (ground-level at 7150,-5100)',
    shot: makeShot(
      'spot1c_alpine4_ground',
      'Spot 1c [4] Alpine ground',
      { x: 7150, z: -5100, groundOffset: 5 },
      { x: 6550, z: -5750, groundOffset: 10 },
      55,
      'noon',
    ),
  },
  {
    id: 'spot1c_alpine4_aerial',
    title: 'Spot 1c: [4] Alpine area (low-aerial over 6650,-5750)',
    shot: makeShot(
      'spot1c_alpine4_aerial',
      'Spot 1c [4] Alpine aerial',
      { x: 7250, z: -5050, groundOffset: 220 },
      { x: 6550, z: -5850, groundOffset: 0 },
      55,
      'noon',
    ),
  },

  // --- SPOT 2: [8] Swamp meandering & braided channels ---
  {
    id: 'spot2_swamp8_ground',
    title: 'Spot 2: [8] Braided swamp river (ground-level at 1210,14860)',
    shot: makeShot(
      'spot2_swamp8_ground',
      'Spot 2 [8] Swamp ground',
      { x: 1210, z: 14860, groundOffset: 3.5 },
      { x: 1420, z: 15280, waterOffset: 0.5 },
      55,
      'noon',
    ),
  },
  {
    id: 'spot2_swamp8_aerial',
    title: 'Spot 2: [8] Braided swamp river (low-aerial over 1150,14800)',
    shot: makeShot(
      'spot2_swamp8_aerial',
      'Spot 2 [8] Swamp aerial',
      { x: 520, z: 13650, waterOffset: 240 },
      { x: 1280, z: 15100, waterOffset: 0 },
      58,
      'noon',
    ),
  },

  // --- SPOT 3: SW sea [6b] thin vein-like reef strips ---
  {
    id: 'spot3_reefs6b_ground',
    title: 'Spot 3: SW sea [6b] reef strips (low sea-level at -11720,15580)',
    shot: makeShot(
      'spot3_reefs6b_ground',
      'Spot 3 [6b] Reefs ground',
      { x: -11720, z: 15580, waterOffset: 8 },
      { x: -11440, z: 15760, waterOffset: 25 },
      55,
      'noon',
    ),
  },
  {
    id: 'spot3_reefs6b_aerial',
    title: 'Spot 3: SW sea [6b] reef strips (low-aerial over -11600,15800)',
    shot: makeShot(
      'spot3_reefs6b_aerial',
      'Spot 3 [6b] Reefs aerial',
      { x: -12180, z: 15280, waterOffset: 165 },
      { x: -11580, z: 15780, waterOffset: 5 },
      58,
      'noon',
    ),
  },

  // --- SPOT 4a: Mountain river (river_hub_north elevated wy=20..40m crossing z=-3840 chunk/tile border!) ---
  {
    id: 'spot4a_mountain_river_ground',
    title: 'Spot 4a: Mountain river river_hub_north (ground-level at 1008,-3920, wy~24m)',
    shot: makeShot(
      'spot4a_mountain_river_ground',
      'Spot 4a Mountain river ground',
      { x: 1008, z: -3920, groundOffset: 3.5 },
      { x: 1063, z: -4140, groundOffset: 4 },
      55,
      'noon',
    ),
  },
  {
    id: 'spot4a_mountain_river_aerial',
    title: 'Spot 4a: Mountain river river_hub_north (low-aerial over chunk border z=-3840)',
    shot: makeShot(
      'spot4a_mountain_river_aerial',
      'Spot 4a Mountain river aerial',
      { x: 860, z: -3660, groundOffset: 155 },
      { x: 1063, z: -4060, groundOffset: 0 },
      55,
      'noon',
    ),
  },

  // --- SPOT 4b: Confluence (trib_sylvaris_nw joining river_sylvaris_2 at -8536,-3867, wy=15.1m) ---
  {
    id: 'spot4b_confluence_ground',
    title: 'Spot 4b: Confluence trib_sylvaris_nw + river_sylvaris_2 (ground-level at -8565,-3780)',
    shot: makeShot(
      'spot4b_confluence_ground',
      'Spot 4b Confluence ground',
      { x: -8565, z: -3780, groundOffset: 4.5 },
      { x: -8536, z: -3875, groundOffset: 2.0 },
      58,
      'noon',
    ),
  },
  {
    id: 'spot4b_confluence_aerial',
    title: 'Spot 4b: Confluence trib_sylvaris_nw + river_sylvaris_2 (low-aerial over -8536,-3867)',
    shot: makeShot(
      'spot4b_confluence_aerial',
      'Spot 4b Confluence aerial',
      { x: -8780, z: -3560, groundOffset: 165 },
      { x: -8536, z: -3880, groundOffset: 0 },
      55,
      'noon',
    ),
  },

  // --- SPOT 4c: Estuary (river_hub_south meeting open southern gulf at -1379,3626) ---
  {
    id: 'spot4c_estuary_ground',
    title: 'Spot 4c: Estuary river_hub_south (ground-level at -1195,3420)',
    shot: makeShot(
      'spot4c_estuary_ground',
      'Spot 4c Estuary ground',
      { x: -1195, z: 3420, groundOffset: 4 },
      { x: -1385, z: 3640, waterOffset: 1 },
      55,
      'noon',
    ),
  },
  {
    id: 'spot4c_estuary_aerial',
    title: 'Spot 4c: Estuary river_hub_south (low-aerial over -1360,3600)',
    shot: makeShot(
      'spot4c_estuary_aerial',
      'Spot 4c Estuary aerial',
      { x: -920, z: 2980, groundOffset: 195 },
      { x: -1380, z: 3650, waterOffset: 0 },
      55,
      'noon',
    ),
  },

  // --- SPOT 5a: Bridge (dynamically anchored to rebuilt WORLD_ROAD_CROSSINGS) ---
  {
    id: 'spot5a_bridge_ground',
    title: `Spot 5a: Bridge ${BRIDGE_CROSSING.id} (ground-level)`,
    shot: makeShot(
      'spot5a_bridge_ground',
      'Spot 5a Bridge ground',
      { x: Math.round(BRIDGE_CROSSING.x - bSin * (bHalf + 10)), z: Math.round(BRIDGE_CROSSING.z - bCos * (bHalf + 10)), groundOffset: 3.5 },
      { x: Math.round(BRIDGE_CROSSING.x), z: Math.round(BRIDGE_CROSSING.z), groundOffset: 2.5 },
      55,
      'noon',
    ),
  },
  {
    id: 'spot5a_bridge_aerial',
    title: `Spot 5a: Bridge ${BRIDGE_CROSSING.id} (low-aerial)`,
    shot: makeShot(
      'spot5a_bridge_aerial',
      'Spot 5a Bridge aerial',
      { x: Math.round(BRIDGE_CROSSING.x - bSin * 115 - bCos * 45), z: Math.round(BRIDGE_CROSSING.z - bCos * 115 + bSin * 45), groundOffset: 95 },
      { x: Math.round(BRIDGE_CROSSING.x), z: Math.round(BRIDGE_CROSSING.z), groundOffset: 0 },
      55,
      'noon',
    ),
  },

  // --- SPOT 5b: Ford (dynamically anchored to rebuilt WORLD_ROAD_CROSSINGS) ---
  {
    id: 'spot5b_ford_ground',
    title: `Spot 5b: Ford ${FORD_CROSSING.id} (ground-level)`,
    shot: makeShot(
      'spot5b_ford_ground',
      'Spot 5b Ford ground',
      { x: Math.round(FORD_CROSSING.x - fSin * (fHalf + 10)), z: Math.round(FORD_CROSSING.z - fCos * (fHalf + 10)), groundOffset: 3.0 },
      { x: Math.round(FORD_CROSSING.x), z: Math.round(FORD_CROSSING.z), groundOffset: 1.0 },
      55,
      'noon',
    ),
  },
  {
    id: 'spot5b_ford_aerial',
    title: `Spot 5b: Ford ${FORD_CROSSING.id} (low-aerial)`,
    shot: makeShot(
      'spot5b_ford_aerial',
      'Spot 5b Ford aerial',
      { x: Math.round(FORD_CROSSING.x - fSin * 95 - fCos * 40), z: Math.round(FORD_CROSSING.z - fCos * 95 + fSin * 40), groundOffset: 88 },
      { x: Math.round(FORD_CROSSING.x), z: Math.round(FORD_CROSSING.z), groundOffset: 0 },
      55,
      'noon',
    ),
  },
];

function findChromeExecutable(): string {
  const candidates: string[] = [];
  if (process.env.CHROME_PATH) candidates.push(process.env.CHROME_PATH);
  const pf = process.env.ProgramFiles ?? 'C:\\Program Files';
  const pf86 = process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)';
  const local = process.env.LOCALAPPDATA ?? '';
  candidates.push(
    join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    join(local, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
  );
  for (const p of candidates) {
    if (p && existsSync(p)) return p;
  }
  throw new Error(`Could not find Chrome/Edge executable. Checked:\n${candidates.join('\n')}`);
}

async function waitForHttp(url: string, timeoutMs = 20000): Promise<void> {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      /* waiting */
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function startPreviewServer(port: number): Promise<{ proc: ChildProcess; url: string }> {
  const url = `http://127.0.0.1:${port}`;
  const viteJs = resolve(process.cwd(), 'node_modules/vite/bin/vite.js');
  const proc = spawn(process.execPath, [viteJs, 'preview', 'apps/client', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
    cwd: process.cwd(),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  proc.stderr?.on('data', (chunk) => {
    const s = chunk.toString().trim();
    if (s) console.error('[vite]', s);
  });
  await waitForHttp(url, 25000);
  return { proc, url };
}

async function waitFrames(page: Page, n = 4): Promise<void> {
  await page.evaluate(async (count) => {
    for (let i = 0; i < count; i++) {
      await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
    }
  }, n);
}

async function main(): Promise<void> {
  const tAll = Date.now();
  mkdirSync(OUT_DIR, { recursive: true });
  const exe = findChromeExecutable();
  console.log(`[0.0s] Launching vite preview & Chrome (${exe})...`);

  const port = 5181;
  const server = await startPreviewServer(port);
  console.log(`[${((Date.now() - tAll) / 1000).toFixed(1)}s] Preview server ready at ${server.url}`);

  let browser: Browser | null = null;
  const results: Record<string, unknown> = { shots: [], walkTests: {} };

  try {
    browser = await chromium.launch({
      executablePath: exe,
      headless: true,
      args: [
        '--headless=new',
        '--use-gl=angle',
        '--enable-webgl',
        '--ignore-gpu-blocklist',
        '--disable-gpu-sandbox',
        `--window-size=${WIDTH},${HEIGHT}`,
      ],
    });

    const context = await browser.newContext({
      viewport: { width: WIDTH, height: HEIGHT },
      deviceScaleFactor: 1,
    });

    // -------------------------------------------------------------------------
    // PART A: Frozen deterministic GPU screenshots for all 5 verification spots
    // -------------------------------------------------------------------------
    const page = await context.newPage();
    page.on('pageerror', (err) => console.error('[pageerror]', err.message));

    await page.goto(`${server.url}/?tier=high&freeze=1&hud=0`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForFunction(() => Boolean((window as unknown as { __HUB_CITY__?: { isReady(): boolean } }).__HUB_CITY__?.isReady()), {
      timeout: 30000,
    });

    const gpuInfo = await page.evaluate(() => (window as unknown as { __HUB_CITY__: { getGpuInfo(): { renderer: string; vendor: string; isSoftware: boolean } } }).__HUB_CITY__.getGpuInfo());
    console.log(`[${((Date.now() - tAll) / 1000).toFixed(1)}s] GPU: ${gpuInfo.renderer} (software=${gpuInfo.isSoftware})`);
    if (gpuInfo.isSoftware || /swiftshader/i.test(gpuInfo.renderer)) {
      throw new Error(`Refusing to capture on software renderer: ${gpuInfo.renderer}`);
    }
    results.gpu = gpuInfo;

    const shotLogs: unknown[] = [];
    for (let i = 0; i < SPOTS.length; i++) {
      const sp = SPOTS[i];
      const t0 = Date.now();
      const state = await page.evaluate(async (shot) => {
        const api = (window as unknown as {
          __HUB_CITY__: {
            jumpToShot(s: unknown, opts: unknown): Promise<boolean>;
            getState(): { cameraPos: number[]; targetPos: number[]; loadedChunks: number; calls: number; tris: number };
          };
        }).__HUB_CITY__;
        await api.jumpToShot(shot, { tier: 'high', freeze: true, hideOverlays: true });
        return api.getState();
      }, sp.shot);
      await waitFrames(page, 6);
      const outPath = resolve(OUT_DIR, `${sp.id}.png`);
      await page.screenshot({ path: outPath, type: 'png' });
      const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
      console.log(
        `[${((Date.now() - tAll) / 1000).toFixed(1)}s] (${i + 1}/${SPOTS.length}) ${sp.id}.png (${elapsed}s) ` +
          `cam=[${state.cameraPos.join(',')}] tgt=[${state.targetPos.join(',')}] chunks=${state.loadedChunks}`,
      );
      shotLogs.push({
        id: sp.id,
        title: sp.title,
        file: outPath,
        cameraPos: state.cameraPos,
        targetPos: state.targetPos,
        loadedChunks: state.loadedChunks,
      });
    }
    results.shots = shotLogs;
    await page.close();

    // -------------------------------------------------------------------------
    // PART B: Real Play-Mode Walk Tests (1 Bridge + 1 Ford + Deep-Water Block)
    // -------------------------------------------------------------------------
    console.log(`\n[${((Date.now() - tAll) / 1000).toFixed(1)}s] === Starting Play-Mode Walk Tests (live animate loop) ===`);
    const playPage = await context.newPage();
    playPage.on('pageerror', (err) => console.error('[play-pageerror]', err.message));
    await playPage.goto(`${server.url}/?tier=high&hud=0`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await playPage.waitForFunction(() => Boolean((window as unknown as { __HUB_CITY__?: { isReady(): boolean } }).__HUB_CITY__?.isReady()), {
      timeout: 30000,
    });

    async function runWalkTest(cfg: {
      name: string;
      startX: number;
      startZ: number;
      goalX: number;
      goalZ: number;
      maxSeconds: number;
      midShotFile: string;
      midTriggerDist: number;
    }) {
      const yaw = Math.atan2(cfg.goalX - cfg.startX, cfg.goalZ - cfg.startZ);
      const totalDist = Math.hypot(cfg.goalX - cfg.startX, cfg.goalZ - cfg.startZ);
      // Preload tiles & build terrain/towns/bridges around crossing via jumpToShot(freeze: false)
      await playPage.evaluate(
        async (p) => {
          const api = (window as unknown as {
            __HUB_CITY__: {
              jumpToShot(s: unknown, opts: unknown): Promise<boolean>;
              setCameraMode(m: 'orbit' | 'fly' | 'play'): void;
              combat: { player: { spawnAt(x: number, z: number, yaw: number): void } };
            };
          }).__HUB_CITY__;
          await api.jumpToShot(
            {
              id: 'S1',
              label: 'preload',
              description: 'preload',
              region: '1',
              position: { x: p.startX, z: p.startZ, heightMode: 'groundOffset', heightOffset: 8 },
              target: { x: p.goalX, z: p.goalZ, heightMode: 'groundOffset', heightOffset: 2 },
              fov: 55,
              timeOfDay: 'noon',
              fallbackTimeOfDay: 'noon',
              seed: p.seed,
              qualityTier: 'high',
              fixedClockSeconds: 12,
            },
            { tier: 'high', freeze: false, hideOverlays: true },
          );
          api.setCameraMode('play');
          api.combat.player.spawnAt(p.startX, p.startZ, p.yaw);
        },
        { startX: cfg.startX, startZ: cfg.startZ, goalX: cfg.goalX, goalZ: cfg.goalZ, yaw, seed: DEFAULT_SEED },
      );

      await waitFrames(playPage, 6);
      const samples: { t: number; x: number; y: number; z: number; distToGoal: number }[] = [];
      let midSnapped = false;
      let reachedGoal = false;

      // Press W + ShiftLeft in real play mode!
      await playPage.keyboard.down('ShiftLeft');
      await playPage.keyboard.down('KeyW');

      const tStart = Date.now();
      while ((Date.now() - tStart) / 1000 < cfg.maxSeconds) {
        await new Promise((r) => setTimeout(r, 250));
        const pos = await playPage.evaluate(() => {
          const p = (window as unknown as {
            __HUB_CITY__: { combat: { player: { position: { x: number; y: number; z: number } } } };
          }).__HUB_CITY__.combat.player.position;
          return { x: p.x, y: p.y, z: p.z };
        });
        const tSec = Number(((Date.now() - tStart) / 1000).toFixed(2));
        const distToGoal = Math.hypot(cfg.goalX - pos.x, cfg.goalZ - pos.z);
        const distFromStart = Math.hypot(pos.x - cfg.startX, pos.z - cfg.startZ);
        samples.push({
          t: tSec,
          x: Number(pos.x.toFixed(2)),
          y: Number(pos.y.toFixed(2)),
          z: Number(pos.z.toFixed(2)),
          distToGoal: Number(distToGoal.toFixed(2)),
        });

        if (!midSnapped && distFromStart >= cfg.midTriggerDist) {
          midSnapped = true;
          await playPage.screenshot({ path: resolve(OUT_DIR, cfg.midShotFile), type: 'png' });
          console.log(
            `  [${cfg.name}] Mid-crossing snapshot -> ${cfg.midShotFile} at (${pos.x.toFixed(1)}, y=${pos.y.toFixed(2)}, ${pos.z.toFixed(1)})`,
          );
        }
        if (distToGoal <= 4.5) {
          reachedGoal = true;
          break;
        }
      }

      await playPage.keyboard.up('KeyW');
      await playPage.keyboard.up('ShiftLeft');

      const last = samples[samples.length - 1];
      const first = samples[0];
      const movedDist = Math.hypot(last.x - cfg.startX, last.z - cfg.startZ);
      const minY = Math.min(...samples.map((s) => s.y));
      const maxY = Math.max(...samples.map((s) => s.y));
      console.log(
        `  [${cfg.name}] DONE: reachedGoal=${reachedGoal} moved=${movedDist.toFixed(1)}/${totalDist.toFixed(1)}m ` +
          `start=(${cfg.startX},${cfg.startZ}) -> end=(${last.x},${last.z}) yRange=[${minY.toFixed(2)}..${maxY.toFixed(2)}]m (samples=${samples.length})`,
      );
      return {
        name: cfg.name,
        start: { x: cfg.startX, z: cfg.startZ, y: first?.y ?? 0 },
        goal: { x: cfg.goalX, z: cfg.goalZ },
        end: last,
        totalDist: Number(totalDist.toFixed(1)),
        movedDist: Number(movedDist.toFixed(1)),
        reachedGoal,
        minY: Number(minY.toFixed(2)),
        maxY: Number(maxY.toFixed(2)),
        midShot: cfg.midShotFile,
        samples,
      };
    }

    // Walk Test 1: Bridge (dynamically anchored to rebuilt WORLD_ROAD_CROSSINGS)
    const bridgeWalk = await runWalkTest({
      name: `Bridge ${BRIDGE_CROSSING.id}`,
      startX: Math.round(BRIDGE_CROSSING.x - bSin * bHalf),
      startZ: Math.round(BRIDGE_CROSSING.z - bCos * bHalf),
      goalX: Math.round(BRIDGE_CROSSING.x + bSin * bHalf),
      goalZ: Math.round(BRIDGE_CROSSING.z + bCos * bHalf),
      maxSeconds: 26,
      midShotFile: 'spot5a_bridge_play_walk.png',
      midTriggerDist: Math.round(bHalf),
    });

    // Walk Test 2: Ford (dynamically anchored to rebuilt WORLD_ROAD_CROSSINGS)
    const fordWalk = await runWalkTest({
      name: `Ford ${FORD_CROSSING.id}`,
      startX: Math.round(FORD_CROSSING.x - fSin * fHalf),
      startZ: Math.round(FORD_CROSSING.z - fCos * fHalf),
      goalX: Math.round(FORD_CROSSING.x + fSin * fHalf),
      goalZ: Math.round(FORD_CROSSING.z + fCos * fHalf),
      maxSeconds: 20,
      midShotFile: 'spot5b_ford_play_walk.png',
      midTriggerDist: Math.round(fHalf),
    });

    // Walk Test 3: Deep-water block test — walk NW upstream off the ford into deep river (>0.8 m depth)
    const deepWaterBlock = await runWalkTest({
      name: 'Deep-Water Block (>0.8 m upstream of ford)',
      startX: Math.round(FORD_CROSSING.x),
      startZ: Math.round(FORD_CROSSING.z),
      goalX: Math.round(FORD_CROSSING.x + 39),
      goalZ: Math.round(FORD_CROSSING.z - 82),
      maxSeconds: 8,
      midShotFile: 'spot5b_deep_block.png',
      midTriggerDist: 10,
    });

    results.walkTests = { bridgeWalk, fordWalk, deepWaterBlock };
    await playPage.close();

    // Save after_*_aerial.png into docs/phase1c_shots/ alongside before_*_aerial.png
    const shotsDir = resolve(process.cwd(), 'docs/phase1c_shots');
    mkdirSync(shotsDir, { recursive: true });
    copyFileSync(resolve(OUT_DIR, 'spot1a_east10_aerial.png'), resolve(shotsDir, 'after_east10_aerial.png'));
    copyFileSync(resolve(OUT_DIR, 'spot1b_top12_aerial.png'), resolve(shotsDir, 'after_top12_aerial.png'));
    copyFileSync(resolve(OUT_DIR, 'spot3_reefs6b_aerial.png'), resolve(shotsDir, 'after_reefs6b_aerial.png'));

    writeFileSync(resolve(OUT_DIR, 'report.json'), JSON.stringify(results, null, 2));
    console.log(`\n[${((Date.now() - tAll) / 1000).toFixed(1)}s] Saved full report -> ${resolve(OUT_DIR, 'report.json')}`);
  } finally {
    if (browser) await browser.close();
    if (server.proc && !server.proc.killed) {
      server.proc.kill();
    }
  }
}

main().catch((err) => {
  console.error('verifyPhase1CInGame FAILED:', err);
  process.exit(1);
});
