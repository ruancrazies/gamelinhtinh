/**
 * Two-process server load test, CPU profiler, and 30-minute soak orchestrator (`apps/server/scripts/qaServerLoad.ts`).
 *
 * Always runs the authoritative game server (`apps/server/scripts/loadTestServer.ts`) and the bot fleet
 * (`apps/server/scripts/loadTestBots.ts`) in TWO SEPARATE Node.js OS processes, connecting over localhost WebSocket.
 *
 * Usage:
 *   npm run qa:load                          # 10, 50, 100, 200 bots x (clustered, spread)
 *   npm run qa:load -- --suite profile       # V8 CPU profile pass (100 bots clustered & spread)
 *   npm run qa:soak                          # 50 bots continuous 30-minute soak test
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { dirname, resolve } from 'node:path';
import { createInterface } from 'node:readline';

function arg(flag: string, fallback: string): string {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 && idx + 1 < process.argv.length ? process.argv[idx + 1] : fallback;
}

function resolveTsxCli(): string {
  return resolve('node_modules/tsx/dist/cli.mjs');
}

interface ScenarioRunResult {
  readonly label: string;
  readonly bots: number;
  readonly mode: 'clustered' | 'spread';
  readonly server: Record<string, any>;
  readonly botFleet: Record<string, any>;
}

function attachJsonLines(
  child: ChildProcess,
  onMsg: (msg: Record<string, any>) => void,
  stderrBuf: string[],
): void {
  const rlOut = createInterface({ input: child.stdout!, crlfDelay: Infinity });
  rlOut.on('line', (line) => {
    if (line.startsWith('@@JSON:')) {
      try {
        onMsg(JSON.parse(line.slice(7)) as Record<string, any>);
      } catch {
        // ignore malformed line
      }
    }
  });
  const rlErr = createInterface({ input: child.stderr!, crlfDelay: Infinity });
  rlErr.on('line', (line) => {
    stderrBuf.push(line);
  });
}

async function runTwoProcessScenario(opts: {
  label: string;
  bots: number;
  mode: 'clustered' | 'spread';
  warmupSec: number;
  durationSec: number;
  sampleIntervalMs: number;
  playerLevel?: number;
  cpuProfPath?: string;
}): Promise<ScenarioRunResult> {
  const tsxCli = resolveTsxCli();
  const serverArgs = [
    tsxCli,
    resolve('apps/server/scripts/loadTestServer.ts'),
    '--max-players',
    String(Math.max(32, opts.bots)),
    '--mode',
    opts.mode,
    '--player-level',
    String(opts.playerLevel ?? 35),
    '--port',
    '0',
    '--sample-interval-ms',
    String(opts.sampleIntervalMs),
  ];
  if (opts.cpuProfPath) {
    mkdirSync(dirname(opts.cpuProfPath), { recursive: true });
    serverArgs.push('--cpu-prof', opts.cpuProfPath);
  }

  const serverProc = spawn(process.execPath, serverArgs, {
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });
  const serverErr: string[] = [];

  let readyResolve!: (info: { host: string; port: number }) => void;
  let readyReject!: (err: Error) => void;
  const readyPromise = new Promise<{ host: string; port: number }>((res, rej) => {
    readyResolve = res;
    readyReject = rej;
  });

  let reportResolve!: (report: Record<string, any>) => void;
  let reportReject!: (err: Error) => void;
  const reportPromise = new Promise<Record<string, any>>((res, rej) => {
    reportResolve = res;
    reportReject = rej;
  });

  attachJsonLines(
    serverProc,
    (msg) => {
      if (msg.type === 'ready') {
        readyResolve({ host: msg.host, port: msg.port });
      } else if (msg.type === 'report') {
        reportResolve(msg.report);
      } else if (msg.type === 'error') {
        readyReject(new Error(`Server IPC error: ${msg.error}`));
        reportReject(new Error(`Server IPC error: ${msg.error}`));
      }
    },
    serverErr,
  );

  serverProc.once('exit', (code) => {
    if (code && code !== 0) {
      const err = new Error(`Server process exited with code ${code}: ${serverErr.join(' | ')}`);
      readyReject(err);
      reportReject(err);
    }
  });

  let botProc: ChildProcess | null = null;
  try {
    const addr = await readyPromise;
    const url = `ws://${addr.host}:${addr.port}`;

    const botArgs = [
      tsxCli,
      resolve('apps/server/scripts/loadTestBots.ts'),
      '--url',
      url,
      '--count',
      String(opts.bots),
      '--warmup',
      String(opts.warmupSec),
      '--duration',
      String(opts.durationSec),
      '--batch-size',
      '20',
    ];
    botProc = spawn(process.execPath, botArgs, {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    const botErr: string[] = [];

    let botDoneResolve!: (report: Record<string, any>) => void;
    let botDoneReject!: (err: Error) => void;
    const botDonePromise = new Promise<Record<string, any>>((res, rej) => {
      botDoneResolve = res;
      botDoneReject = rej;
    });

    attachJsonLines(
      botProc,
      (msg) => {
        if (msg.type === 'joinedAll') {
          console.log(`  [${opts.label}] ${msg.count} bots joined in ${msg.joinMs} ms (warmup ${opts.warmupSec}s...)`);
        } else if (msg.type === 'warmupDone') {
          serverProc.stdin!.write(`${JSON.stringify({ cmd: 'beginMeasure' })}\n`);
        } else if (msg.type === 'progress') {
          console.log(
            `  [${opts.label}] soak ${msg.elapsedMin}/${msg.totalMin} min | connected=${msg.connected} inputs=${msg.inputsSent} snaps=${msg.snapshotsReceived} kills=${msg.kills}`,
          );
        } else if (msg.type === 'measureDone') {
          serverProc.stdin!.write(`${JSON.stringify({ cmd: 'endMeasure' })}\n`);
          botDoneResolve(msg.report);
        }
      },
      botErr,
    );

    botProc.once('exit', (code) => {
      if (code && code !== 0) {
        botDoneReject(new Error(`Bot process exited with code ${code}: ${botErr.join(' | ')}`));
      }
    });

    const [botReport, serverReport] = await Promise.all([botDonePromise, reportPromise]);
    serverProc.stdin!.write(`${JSON.stringify({ cmd: 'shutdown' })}\n`);
    await new Promise<void>((res) => {
      const t = setTimeout(() => {
        serverProc.kill();
        res();
      }, 3000);
      serverProc.once('exit', () => {
        clearTimeout(t);
        res();
      });
    });

    return {
      label: opts.label,
      bots: opts.bots,
      mode: opts.mode,
      server: serverReport,
      botFleet: botReport,
    };
  } finally {
    if (botProc && botProc.exitCode === null) botProc.kill();
    if (serverProc.exitCode === null) serverProc.kill();
  }
}

interface CpuProfileNode {
  id: number;
  callFrame: { functionName: string; url: string; lineNumber: number };
  hitCount?: number;
  children?: number[];
}

interface CpuProfile {
  nodes: CpuProfileNode[];
  samples?: number[];
  timeDeltas?: number[];
}

function summarizeCpuProfile(profilePath: string): {
  totalSampledMs: number;
  topSelf: Array<{ fn: string; file: string; line: number; selfMs: number; pct: number }>;
  topTotal: Array<{ fn: string; file: string; line: number; totalMs: number; pct: number }>;
} {
  const prof = JSON.parse(readFileSync(profilePath, 'utf8')) as CpuProfile;
  const nodeById = new Map<number, CpuProfileNode>();
  const parentById = new Map<number, number>();
  for (const n of prof.nodes) {
    nodeById.set(n.id, n);
  }
  for (const n of prof.nodes) {
    for (const c of n.children ?? []) parentById.set(c, n.id);
  }

  const samples = prof.samples ?? [];
  const deltas = prof.timeDeltas ?? [];
  const selfUs = new Map<string, { fn: string; file: string; line: number; us: number }>();
  const totalUs = new Map<string, { fn: string; file: string; line: number; us: number }>();
  let sumUs = 0;

  const normalizeFile = (url: string) => {
    if (!url) return '(native/v8)';
    const idx = url.indexOf('hub-city');
    return idx >= 0 ? url.slice(idx + 'hub-city'.length + 1).replace(/\\/g, '/') : url;
  };

  for (let i = 0; i < samples.length; i++) {
    const id = samples[i];
    const dtUs = deltas[i] ?? 250;
    const node = nodeById.get(id);
    if (!node) continue;
    const fn = node.callFrame.functionName || '(anonymous)';
    if (fn === '(idle)' || fn === '(program)') continue;
    sumUs += dtUs;

    const file = normalizeFile(node.callFrame.url);
    const line = node.callFrame.lineNumber + 1;
    const key = `${fn} @ ${file}:${line}`;
    const s = selfUs.get(key) ?? { fn, file, line, us: 0 };
    s.us += dtUs;
    selfUs.set(key, s);

    // Walk up ancestors once per sample (avoid double-counting recursive frames)
    const seen = new Set<string>();
    let cur: number | undefined = id;
    while (cur !== undefined) {
      const cn = nodeById.get(cur);
      if (!cn) break;
      const cfn = cn.callFrame.functionName || '(anonymous)';
      if (cfn !== '(root)' && cfn !== '(idle)' && cfn !== '(program)') {
        const cfile = normalizeFile(cn.callFrame.url);
        const cline = cn.callFrame.lineNumber + 1;
        const ckey = `${cfn} @ ${cfile}:${cline}`;
        if (!seen.has(ckey)) {
          seen.add(ckey);
          const tot = totalUs.get(ckey) ?? { fn: cfn, file: cfile, line: cline, us: 0 };
          tot.us += dtUs;
          totalUs.set(ckey, tot);
        }
      }
      cur = parentById.get(cur);
    }
  }

  const totalMs = sumUs / 1000;
  const toRowSelf = (x: { fn: string; file: string; line: number; us: number }) => ({
    fn: x.fn,
    file: x.file,
    line: x.line,
    selfMs: Math.round((x.us / 1000) * 10) / 10,
    pct: totalMs > 0 ? Math.round((x.us / sumUs) * 1000) / 10 : 0,
  });
  const toRowTot = (x: { fn: string; file: string; line: number; us: number }) => ({
    fn: x.fn,
    file: x.file,
    line: x.line,
    totalMs: Math.round((x.us / 1000) * 10) / 10,
    pct: totalMs > 0 ? Math.round((x.us / sumUs) * 1000) / 10 : 0,
  });

  return {
    totalSampledMs: Math.round(totalMs * 10) / 10,
    topSelf: [...selfUs.values()].sort((a, b) => b.us - a.us).slice(0, 15).map(toRowSelf),
    topTotal: [...totalUs.values()].sort((a, b) => b.us - a.us).slice(0, 20).map(toRowTot),
  };
}

function linearSlopePerHour(series: ReadonlyArray<{ tSec: number; val: number }>): number {
  if (series.length < 2) return 0;
  let sumX = 0;
  let sumY = 0;
  let sumXY = 0;
  let sumXX = 0;
  const n = series.length;
  for (const p of series) {
    sumX += p.tSec;
    sumY += p.val;
    sumXY += p.tSec * p.val;
    sumXX += p.tSec * p.tSec;
  }
  const denom = n * sumXX - sumX * sumX;
  if (Math.abs(denom) < 1e-9) return 0;
  const slopePerSec = (n * sumXY - sumX * sumY) / denom;
  return Math.round(slopePerSec * 3600 * 100) / 100;
}

function hardwareInfo() {
  const cpus = os.cpus();
  return {
    platform: os.platform(),
    release: os.release(),
    arch: os.arch(),
    nodeVersion: process.version,
    cpuModel: cpus[0]?.model ?? 'unknown',
    logicalCores: cpus.length,
    cpuBaseMHz: cpus[0]?.speed ?? 0,
    totalRamGb: Math.round((os.totalmem() / 1024 ** 3) * 100) / 100,
    measuredAtIso: new Date().toISOString(),
  };
}

function printScenarioLine(r: ScenarioRunResult): void {
  const s = r.server;
  const b = r.botFleet;
  const flag = b.botConstrained ? ' [BOT-CONSTRAINED!]' : '';
  console.log(
    `  => ${r.label.padEnd(18)} | tick p50/p99/max=${s.tickP50Ms}/${s.tickP99Ms}/${s.tickMaxMs} ms ` +
      `| late(>33ms)=${s.lateTicks.overFullBudget} (>16.7ms=${s.lateTicks.overHalfBudget}) ` +
      `| GC=${s.gc.count}x (max ${s.gc.maxMs}ms, tot ${s.gc.totalMs}ms) ` +
      `| RSS=${s.memory.peakRssMb}MB Heap=${s.memory.peakHeapUsedMb}MB ` +
      `| tx=${s.bandwidth.avgBytesPerPlayerPerSec} B/s/p (tot ${s.bandwidth.totalMbps} Mbps) ` +
      `| monsters=${s.entities.activeMonstersAvg} ` +
      `| srvCPU=${s.cpu.cpuPctOfOneCore}% botCPU=${b.botCpuPctOfOneCore}% botHz=${b.actualInputHzPerBot}${flag}`,
  );
}

async function main(): Promise<void> {
  const suite = arg('--suite', 'matrix');
  const hw = hardwareInfo();
  console.log(
    `[ServerLoad] suite=${suite} | ${hw.cpuModel} (${hw.logicalCores} threads) | ${hw.totalRamGb} GB RAM | Node ${hw.nodeVersion}`,
  );

  if (suite === 'matrix') {
    const warmupSec = Number(arg('--warmup', '8')) || 8;
    const durationSec = Number(arg('--duration', '25')) || 25;
    const outPath = resolve(arg('--out', 'docs/baseline/server_load_metrics.json'));
    const botCounts = arg('--counts', '10,50,100,200')
      .split(',')
      .map((x) => Number(x.trim()))
      .filter((n) => n > 0);
    const modes: Array<'clustered' | 'spread'> = ['clustered', 'spread'];

    const results: ScenarioRunResult[] = [];
    for (const bots of botCounts) {
      for (const mode of modes) {
        const label = `${bots}bot_${mode}`;
        console.log(`\nRunning scenario: ${label} (warmup=${warmupSec}s, measure=${durationSec}s)...`);
        const res = await runTwoProcessScenario({
          label,
          bots,
          mode,
          warmupSec,
          durationSec,
          sampleIntervalMs: 1000,
        });
        printScenarioLine(res);
        results.push(res);
      }
    }

    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, JSON.stringify({ hardware: hw, warmupSec, durationSec, results }, null, 2), 'utf8');
    console.log(`\nSaved matrix results to ${outPath}`);
  } else if (suite === 'profile') {
    const outPath = resolve(arg('--out', 'docs/baseline/server_cpu_profile_summary.json'));
    const profDir = resolve('docs/baseline/profiles');
    mkdirSync(profDir, { recursive: true });

    const targets: Array<{ bots: number; mode: 'clustered' | 'spread' }> = [
      { bots: 100, mode: 'clustered' },
      { bots: 100, mode: 'spread' },
    ];
    const summaries: Record<string, any> = {};
    for (const t of targets) {
      const label = `prof_${t.bots}bot_${t.mode}`;
      const profPath = resolve(profDir, `${label}.cpuprofile`);
      console.log(`\nCapturing V8 CPU profile: ${label}...`);
      const res = await runTwoProcessScenario({
        label,
        bots: t.bots,
        mode: t.mode,
        warmupSec: 8,
        durationSec: 15,
        sampleIntervalMs: 1000,
        cpuProfPath: profPath,
      });
      printScenarioLine(res);
      const summary = summarizeCpuProfile(profPath);
      summaries[label] = {
        phaseMeanMs: res.server.phaseMeanMs,
        phasePct: res.server.phasePct,
        tickP50Ms: res.server.tickP50Ms,
        tickP99Ms: res.server.tickP99Ms,
        activeMonstersAvg: res.server.entities.activeMonstersAvg,
        ...summary,
      };
      console.log(`  Top self-time hotspots (${label}):`);
      for (const h of summary.topSelf.slice(0, 8)) {
        console.log(`    ${h.pct.toFixed(1).padStart(5)}% (${h.selfMs} ms)  ${h.fn}  [${h.file}:${h.line}]`);
      }
    }
    writeFileSync(outPath, JSON.stringify({ hardware: hw, summaries }, null, 2), 'utf8');
    console.log(`\nSaved CPU profile summary to ${outPath}`);
  } else if (suite === 'soak') {
    const bots = Number(arg('--bots', '50')) || 50;
    const mode = arg('--mode', 'spread') === 'clustered' ? 'clustered' : 'spread';
    const warmupSec = Number(arg('--warmup', '15')) || 15;
    const durationSec = Number(arg('--duration', '1800')) || 1800; // 30 minutes
    const sampleIntervalMs = Number(arg('--sample-interval-ms', '30000')) || 30000;
    const outPath = resolve(arg('--out', 'docs/baseline/server_soak_50bot_30m.json'));

    const label = `soak_${bots}bot_${mode}_${Math.round(durationSec / 60)}m`;
    console.log(`\nStarting ${label} (warmup=${warmupSec}s, duration=${durationSec}s, sample=${sampleIntervalMs}ms)...`);
    const res = await runTwoProcessScenario({
      label,
      bots,
      mode,
      warmupSec,
      durationSec,
      sampleIntervalMs,
    });
    printScenarioLine(res);

    const series = (res.server.memory.series ?? []) as Array<{ tSec: number; rssMb: number; heapUsedMb: number }>;
    // Compute slope over post-stabilization window (after first 2 minutes if >= 10 min soak, else full series)
    const steadySeries = durationSec >= 600 ? series.filter((p) => p.tSec >= 120) : series;
    const rssSlopeMbPerHr = linearSlopePerHour(steadySeries.map((p) => ({ tSec: p.tSec, val: p.rssMb })));
    const heapSlopeMbPerHr = linearSlopePerHour(steadySeries.map((p) => ({ tSec: p.tSec, val: p.heapUsedMb })));
    const rssSlopeFullMbPerHr = linearSlopePerHour(series.map((p) => ({ tSec: p.tSec, val: p.rssMb })));
    const heapSlopeFullMbPerHr = linearSlopePerHour(series.map((p) => ({ tSec: p.tSec, val: p.heapUsedMb })));

    console.log(
      `  Memory trend (steady t>=120s): RSS slope=${rssSlopeMbPerHr} MB/hr | HeapUsed slope=${heapSlopeMbPerHr} MB/hr`,
    );

    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(
      outPath,
      JSON.stringify(
        {
          hardware: hw,
          warmupSec,
          durationSec,
          sampleIntervalMs,
          memoryTrend: {
            steadyWindowStartSec: durationSec >= 600 ? 120 : 0,
            rssSlopeMbPerHr,
            heapSlopeMbPerHr,
            rssSlopeFullMbPerHr,
            heapSlopeFullMbPerHr,
          },
          result: res,
        },
        null,
        2,
      ),
      'utf8',
    );
    console.log(`\nSaved soak results to ${outPath}`);
  } else {
    throw new Error(`Unknown --suite "${suite}" (use matrix | profile | soak)`);
  }
}

void main();
