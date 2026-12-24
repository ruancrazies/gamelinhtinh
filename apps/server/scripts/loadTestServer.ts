/**
 * Standalone authoritative server process for two-process load & soak testing (`apps/server/scripts/loadTestServer.ts`).
 *
 * Runs `GameServer` in its own Node.js OS process, measures per-tick timing breakdowns, late ticks,
 * V8 GC pauses (`perf_hooks` PerformanceObserver), event-loop delay, RSS/heap memory series,
 * outbound bandwidth, entity counts, and CPU utilization — with ZERO protocol changes and ZERO
 * simulation optimizations.
 *
 * IPC protocol (line-delimited JSON on stdin / `@@JSON:` lines on stdout):
 *   stdout -> ready  { host, port, spawnPointCount, minSpawnSpacingM, idleMemory }
 *   stdin  <- { cmd: 'beginMeasure' }
 *   stdin  <- { cmd: 'endMeasure' }
 *   stdout -> report { ...ServerLoadReport }
 *   stdin  <- { cmd: 'shutdown' }
 */
import { writeFileSync } from 'node:fs';
import inspector from 'node:inspector/promises';
import { constants as perfConstants, monitorEventLoopDelay, PerformanceObserver } from 'node:perf_hooks';
import { createInterface } from 'node:readline';
import { generateCityLayout } from '@shared/cityGenerator';
import { buildCollisionData, ColliderGrid } from '@shared/collision';
import { buildWorldColliders } from '@shared/worldQueries';
import { DEFAULT_SEED } from '@shared/constants';
import { spawnTable } from '@shared/gameData';
import { getHubMask, getRegionAt } from '@shared/worldTerrain';
import { isInTown } from '@shared/worldTowns';
import { getWalkableWaterDepth } from '@shared/worldWater';
import { GameServer, type TickTimingSample } from '../src/gameServer.ts';
import { loadServerLandmarks, loadServerTerrain } from '../src/worldLoader.ts';

function arg(flag: string, fallback: string): string {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 && idx + 1 < process.argv.length ? process.argv[idx + 1] : fallback;
}

function emit(obj: unknown): void {
  process.stdout.write(`@@JSON:${JSON.stringify(obj)}\n`);
}

function round(n: number, digits = 3): number {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

function pct(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

function mean(arr: readonly number[]): number {
  if (arr.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < arr.length; i++) sum += arr[i];
  return sum / arr.length;
}

function memMb(): { rssMb: number; heapUsedMb: number; heapTotalMb: number; externalMb: number } {
  const m = process.memoryUsage();
  const toMb = (b: number) => round(b / (1024 * 1024), 2);
  return {
    rssMb: toMb(m.rss),
    heapUsedMb: toMb(m.heapUsed),
    heapTotalMb: toMb(m.heapTotal),
    externalMb: toMb(m.external),
  };
}

function isValidOutdoorMonsterPoint(x: number, z: number, seed: number): boolean {
  if (getHubMask(x, z) > 0.05) return false;
  if (isInTown(x, z, 8)) return false;
  const region = getRegionAt(x, z, seed);
  if (!region) return false;
  if (spawnTable(region, false).length === 0) return false;
  if (getWalkableWaterDepth(x, z, seed) > 0.05) return false;
  return true;
}

function findClusteredSpawn(seed: number): { x: number; z: number; yaw: number } {
  const startX = 650;
  const startZ = 650;
  for (let r = 0; r <= 600; r += 30) {
    for (let a = 0; a < 12; a++) {
      const ang = (a / 12) * Math.PI * 2;
      const x = startX + Math.sin(ang) * r;
      const z = startZ + Math.cos(ang) * r;
      if (isValidOutdoorMonsterPoint(x, z, seed)) {
        return { x, z, yaw: Math.PI };
      }
    }
  }
  return { x: 650, z: 650, yaw: Math.PI };
}

/**
 * Deterministically finds `targetCount` valid dry-land outdoor monster-region spawn points
 * spaced at least `minSpacing` meters apart across the 46 km archipelago so spread bots do
 * not overlap interest radii (180 m) or monster despawn radii (170 m).
 */
function findSpreadSpawns(
  seed: number,
  targetCount: number,
  minSpacing = 450,
): { points: Array<{ x: number; z: number; yaw: number }>; minSpacingActual: number } {
  const points: Array<{ x: number; z: number; yaw: number }> = [];
  const step = 480;
  const limit = 19000;
  const minSpacing2 = minSpacing * minSpacing;

  // Expanding concentric square rings around the center so spread spawns cover diverse regions evenly
  const maxRing = Math.floor(limit / step);
  for (let ring = 2; ring <= maxRing && points.length < targetCount; ring++) {
    for (let i = -ring; i <= ring && points.length < targetCount; i++) {
      const candidates: Array<[number, number]> = [
        [i * step, -ring * step],
        [i * step, ring * step],
        [-ring * step, i * step],
        [ring * step, i * step],
      ];
      for (const [x, z] of candidates) {
        if (points.length >= targetCount) break;
        if (!isValidOutdoorMonsterPoint(x, z, seed)) continue;
        let tooClose = false;
        for (let k = 0; k < points.length; k++) {
          const dx = points[k].x - x;
          const dz = points[k].z - z;
          if (dx * dx + dz * dz < minSpacing2) {
            tooClose = true;
            break;
          }
        }
        if (!tooClose) {
          points.push({ x, z, yaw: ((points.length * 1.1) % (Math.PI * 2)) - Math.PI });
        }
      }
    }
  }

  let minDist = Infinity;
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      const d = Math.hypot(points[i].x - points[j].x, points[i].z - points[j].z);
      if (d < minDist) minDist = d;
    }
  }
  return { points, minSpacingActual: Number.isFinite(minDist) ? round(minDist, 1) : 0 };
}

interface GcSample {
  durationMs: number;
  kind: number;
}

interface MemoryPoint {
  tSec: number;
  rssMb: number;
  heapUsedMb: number;
  heapTotalMb: number;
  externalMb: number;
  activePlayers: number;
  activeMonsters: number;
  tickP99WindowMs: number;
}

async function main(): Promise<void> {
  const maxPlayers = Math.max(2, Number(arg('--max-players', '32')) || 32);
  const mode = arg('--mode', 'clustered') === 'spread' ? 'spread' : 'clustered';
  const playerLevel = Math.max(1, Number(arg('--player-level', '35')) || 35);
  const port = Math.max(0, Number(arg('--port', '0')) || 0);
  const sampleIntervalMs = Math.max(250, Number(arg('--sample-interval-ms', '1000')) || 1000);
  const cpuProfPath = arg('--cpu-prof', '');
  const seed = DEFAULT_SEED;

  const terrain = loadServerTerrain();
  const landmarkColliders = loadServerLandmarks();
  const layout = generateCityLayout(seed);
  const collision = buildCollisionData(layout, seed);
  const grid = new ColliderGrid([...collision.colliders, ...landmarkColliders, ...buildWorldColliders(seed)]);

  const clusteredSpawn = findClusteredSpawn(seed);
  let spawnPoints: Array<{ x: number; z: number; yaw: number }> | undefined;
  let minSpawnSpacingM = 0;
  if (mode === 'spread') {
    const spread = findSpreadSpawns(seed, maxPlayers, 450);
    if (spread.points.length < maxPlayers) {
      throw new Error(`Only found ${spread.points.length}/${maxPlayers} spread spawn points`);
    }
    spawnPoints = spread.points;
    minSpawnSpacingM = spread.minSpacingActual;
  }

  const server = new GameServer(grid, {
    seed,
    host: '127.0.0.1',
    port,
    tickHz: 30,
    snapshotHz: 15,
    maxPlayers,
    defaultSpawn: clusteredSpawn,
    spawnPoints,
    defaultPlayerLevel: playerLevel,
  });

  const addr = await server.start();
  const idleMemory = memMb();

  // Measurement window state
  let measuring = false;
  let measureStartMs = 0;
  let cpuStart = process.cpuUsage();
  let startMem = memMb();
  let peakRssMb = 0;
  let peakHeapUsedMb = 0;
  let peakHeapTotalMb = 0;
  let peakExternalMb = 0;

  let tickTotals: number[] = [];
  let tickInputs: number[] = [];
  let tickWorld: number[] = [];
  let tickEvents: number[] = [];
  let tickSnapshots: number[] = [];
  let windowTicks: number[] = [];
  let overFullBudget = 0;
  let overHalfBudget = 0;
  let scheduleLate = 0;
  let maxScheduleLagMs = 0;
  let totalBytesWindow = 0;
  let playerSum = 0;
  let playerPeak = 0;
  let monsterSum = 0;
  let monsterPeak = 0;
  let memSeries: MemoryPoint[] = [];
  let memTimer: ReturnType<typeof setInterval> | null = null;

  // V8 GC observer
  let gcSamples: GcSample[] = [];
  const gcObserver = new PerformanceObserver((list) => {
    if (!measuring) return;
    for (const entry of list.getEntries()) {
      const detail = (entry as unknown as { detail?: { kind?: number } }).detail;
      gcSamples.push({
        durationMs: entry.duration,
        kind: detail?.kind ?? 0,
      });
    }
  });
  gcObserver.observe({ entryTypes: ['gc'] });

  const elMonitor = monitorEventLoopDelay({ resolution: 10 });
  elMonitor.enable();

  let inspectorSession: inspector.Session | null = null;

  const fullBudgetMs = 1000 / server.config.tickHz; // 33.333 ms
  const halfBudgetMs = fullBudgetMs * 0.5; // 16.667 ms

  server.onTickTiming = (s: TickTimingSample) => {
    if (!measuring) return;
    tickTotals.push(s.totalMs);
    tickInputs.push(s.inputsMs);
    tickWorld.push(s.worldStepMs);
    tickEvents.push(s.eventsMs);
    tickSnapshots.push(s.snapshotsMs);
    windowTicks.push(s.totalMs);

    if (s.totalMs > fullBudgetMs) overFullBudget++;
    if (s.totalMs > halfBudgetMs) overHalfBudget++;
    if (s.scheduleLagMs > halfBudgetMs) scheduleLate++;
    if (s.scheduleLagMs > maxScheduleLagMs) maxScheduleLagMs = s.scheduleLagMs;

    totalBytesWindow += s.bytesSentDelta;
    playerSum += s.activePlayers;
    if (s.activePlayers > playerPeak) playerPeak = s.activePlayers;
    monsterSum += s.activeMonsters;
    if (s.activeMonsters > monsterPeak) monsterPeak = s.activeMonsters;
  };

  function captureMemorySample(): void {
    const m = memMb();
    if (m.rssMb > peakRssMb) peakRssMb = m.rssMb;
    if (m.heapUsedMb > peakHeapUsedMb) peakHeapUsedMb = m.heapUsedMb;
    if (m.heapTotalMb > peakHeapTotalMb) peakHeapTotalMb = m.heapTotalMb;
    if (m.externalMb > peakExternalMb) peakExternalMb = m.externalMb;

    let aliveMonsters = 0;
    for (const mon of server.world.monsters.monsters) {
      if (mon.alive) aliveMonsters++;
    }
    const wSorted = [...windowTicks].sort((a, b) => a - b);
    windowTicks = [];
    memSeries.push({
      tSec: round((performance.now() - measureStartMs) / 1000, 1),
      rssMb: m.rssMb,
      heapUsedMb: m.heapUsedMb,
      heapTotalMb: m.heapTotalMb,
      externalMb: m.externalMb,
      activePlayers: server.playerCount,
      activeMonsters: aliveMonsters,
      tickP99WindowMs: round(pct(wSorted, 99), 3),
    });
  }

  async function beginMeasure(): Promise<void> {
    tickTotals = [];
    tickInputs = [];
    tickWorld = [];
    tickEvents = [];
    tickSnapshots = [];
    windowTicks = [];
    gcSamples = [];
    memSeries = [];
    overFullBudget = 0;
    overHalfBudget = 0;
    scheduleLate = 0;
    maxScheduleLagMs = 0;
    totalBytesWindow = 0;
    playerSum = 0;
    playerPeak = 0;
    monsterSum = 0;
    monsterPeak = 0;

    elMonitor.reset();
    startMem = memMb();
    peakRssMb = startMem.rssMb;
    peakHeapUsedMb = startMem.heapUsedMb;
    peakHeapTotalMb = startMem.heapTotalMb;
    peakExternalMb = startMem.externalMb;

    if (cpuProfPath) {
      inspectorSession = new inspector.Session();
      inspectorSession.connect();
      await inspectorSession.post('Profiler.enable');
      await inspectorSession.post('Profiler.setSamplingInterval', { interval: 250 });
      await inspectorSession.post('Profiler.start');
    }

    measureStartMs = performance.now();
    cpuStart = process.cpuUsage();
    measuring = true;
    captureMemorySample();
    memTimer = setInterval(captureMemorySample, sampleIntervalMs);
    emit({ type: 'measuring' });
  }

  async function endMeasure(): Promise<void> {
    measuring = false;
    const elapsedSec = Math.max(0.001, (performance.now() - measureStartMs) / 1000);
    const cpuDelta = process.cpuUsage(cpuStart);
    if (memTimer) {
      clearInterval(memTimer);
      memTimer = null;
    }
    captureMemorySample();
    const endMem = memMb();

    if (inspectorSession && cpuProfPath) {
      const { profile } = await inspectorSession.post('Profiler.stop');
      writeFileSync(cpuProfPath, JSON.stringify(profile), 'utf8');
      inspectorSession.disconnect();
      inspectorSession = null;
    }

    const sortedTotal = [...tickTotals].sort((a, b) => a - b);
    const sortedInputs = [...tickInputs].sort((a, b) => a - b);
    const sortedWorld = [...tickWorld].sort((a, b) => a - b);
    const sortedEvents = [...tickEvents].sort((a, b) => a - b);
    const sortedSnaps = [...tickSnapshots].sort((a, b) => a - b);

    const gcDurs = gcSamples.map((g) => g.durationMs).sort((a, b) => a - b);
    let gcTotalMs = 0;
    let minorCount = 0;
    let majorCount = 0;
    let otherCount = 0;
    let pausesOver50Ms = 0;
    let pausesOver100Ms = 0;
    for (const g of gcSamples) {
      gcTotalMs += g.durationMs;
      if (g.kind === perfConstants.NODE_PERFORMANCE_GC_MINOR) minorCount++;
      else if (g.kind === perfConstants.NODE_PERFORMANCE_GC_MAJOR) majorCount++;
      else otherCount++;
      if (g.durationMs >= 50) pausesOver50Ms++;
      if (g.durationMs >= 100) pausesOver100Ms++;
    }

    const tickCount = tickTotals.length;
    const activePlayersAvg = tickCount > 0 ? playerSum / tickCount : server.playerCount;
    const activeMonstersAvg = tickCount > 0 ? monsterSum / tickCount : 0;
    const totalBytesPerSec = totalBytesWindow / elapsedSec;
    const avgBytesPerPlayerPerSec = activePlayersAvg > 0 ? totalBytesPerSec / activePlayersAvg : 0;

    const meanTotal = mean(tickTotals);
    const meanInputs = mean(tickInputs);
    const meanWorld = mean(tickWorld);
    const meanEvents = mean(tickEvents);
    const meanSnaps = mean(tickSnapshots);
    const phaseDenom = Math.max(1e-6, meanInputs + meanWorld + meanEvents + meanSnaps);

    const cpuUserMs = cpuDelta.user / 1000;
    const cpuSystemMs = cpuDelta.system / 1000;
    const cpuTotalMs = cpuUserMs + cpuSystemMs;

    emit({
      type: 'report',
      report: {
        mode,
        maxPlayers,
        playerLevel,
        terrainTiles: terrain.tilesLoaded,
        terrainLoadMs: round(terrain.loadMs, 1),
        spawnPointCount: spawnPoints ? spawnPoints.length : 1,
        minSpawnSpacingM,
        durationSec: round(elapsedSec, 2),
        tickCount,
        expectedTicks: Math.round(elapsedSec * server.config.tickHz),
        actualTickHz: round(tickCount / elapsedSec, 2),
        tickMeanMs: round(meanTotal, 3),
        tickP50Ms: round(pct(sortedTotal, 50), 3),
        tickP95Ms: round(pct(sortedTotal, 95), 3),
        tickP99Ms: round(pct(sortedTotal, 99), 3),
        tickMaxMs: round(sortedTotal.length ? sortedTotal[sortedTotal.length - 1] : 0, 3),
        phaseMeanMs: {
          inputs: round(meanInputs, 3),
          worldStep: round(meanWorld, 3),
          events: round(meanEvents, 3),
          snapshots: round(meanSnaps, 3),
        },
        phaseP99Ms: {
          inputs: round(pct(sortedInputs, 99), 3),
          worldStep: round(pct(sortedWorld, 99), 3),
          events: round(pct(sortedEvents, 99), 3),
          snapshots: round(pct(sortedSnaps, 99), 3),
        },
        phasePct: {
          inputs: round((meanInputs / phaseDenom) * 100, 1),
          worldStep: round((meanWorld / phaseDenom) * 100, 1),
          events: round((meanEvents / phaseDenom) * 100, 1),
          snapshots: round((meanSnaps / phaseDenom) * 100, 1),
        },
        lateTicks: {
          overFullBudget,
          overHalfBudget,
          scheduleLate,
          maxScheduleLagMs: round(maxScheduleLagMs, 2),
        },
        gc: {
          count: gcSamples.length,
          minorCount,
          majorCount,
          otherCount,
          totalMs: round(gcTotalMs, 2),
          pctOfWall: round((gcTotalMs / (elapsedSec * 1000)) * 100, 2),
          p50Ms: round(pct(gcDurs, 50), 3),
          p99Ms: round(pct(gcDurs, 99), 3),
          maxMs: round(gcDurs.length ? gcDurs[gcDurs.length - 1] : 0, 3),
          pausesOver50Ms,
          pausesOver100Ms,
        },
        eventLoop: {
          p50Ms: round(elMonitor.percentile(50) / 1e6, 2),
          p99Ms: round(elMonitor.percentile(99) / 1e6, 2),
          maxMs: round(elMonitor.max / 1e6, 2),
        },
        memory: {
          idleRssMb: idleMemory.rssMb,
          idleHeapUsedMb: idleMemory.heapUsedMb,
          startRssMb: startMem.rssMb,
          peakRssMb: round(peakRssMb, 2),
          endRssMb: endMem.rssMb,
          startHeapUsedMb: startMem.heapUsedMb,
          peakHeapUsedMb: round(peakHeapUsedMb, 2),
          endHeapUsedMb: endMem.heapUsedMb,
          peakHeapTotalMb: round(peakHeapTotalMb, 2),
          peakExternalMb: round(peakExternalMb, 2),
          series: memSeries,
        },
        bandwidth: {
          totalBytesSent: totalBytesWindow,
          totalBytesPerSec: Math.round(totalBytesPerSec),
          totalMbps: round((totalBytesPerSec * 8) / 1e6, 2),
          avgBytesPerPlayerPerSec: Math.round(avgBytesPerPlayerPerSec),
        },
        entities: {
          activePlayersAvg: round(activePlayersAvg, 1),
          activePlayersPeak: playerPeak,
          activeMonstersAvg: round(activeMonstersAvg, 1),
          activeMonstersPeak: monsterPeak,
        },
        cpu: {
          userMs: round(cpuUserMs, 1),
          systemMs: round(cpuSystemMs, 1),
          totalMs: round(cpuTotalMs, 1),
          cpuPctOfOneCore: round((cpuTotalMs / (elapsedSec * 1000)) * 100, 1),
        },
      },
    });
  }

  emit({
    type: 'ready',
    host: addr.host,
    port: addr.port,
    spawnPointCount: spawnPoints ? spawnPoints.length : 1,
    minSpawnSpacingM,
    idleMemory,
  });

  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', async (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    try {
      const msg = JSON.parse(trimmed) as { cmd?: string };
      if (msg.cmd === 'beginMeasure') {
        await beginMeasure();
      } else if (msg.cmd === 'endMeasure') {
        await endMeasure();
      } else if (msg.cmd === 'shutdown') {
        gcObserver.disconnect();
        elMonitor.disable();
        await server.stop();
        process.exit(0);
      }
    } catch (err) {
      emit({ type: 'error', error: String(err) });
    }
  });
}

void main();
