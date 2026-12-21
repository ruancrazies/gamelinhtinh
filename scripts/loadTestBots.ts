/**
 * Standalone headless bot fleet process for two-process load & soak testing (`scripts/loadTestBots.ts`).
 *
 * Runs completely outside the server OS process. Connects `N` WebSocket clients speaking the exact
 * public `@shared/protocol` JSON messages (`join`, `input`, `leave`), drives active movement,
 * melee combat, and spells (instant orbs/bolts, stream flame, and chanted cast spell), and tracks
 * the bot process's own CPU / event-loop health so host contention is never misattributed to the server.
 */
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { WebSocket, type RawData } from 'ws';
import type { InputFrame } from '@shared/playerSim';
import { PROTOCOL_VERSION, type MonsterSnapshot, type PlayerSnapshot } from '@shared/protocol';

function arg(flag: string, fallback: string): string {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 && idx + 1 < process.argv.length ? process.argv[idx + 1] : fallback;
}

function emit(obj: unknown): void {
  process.stdout.write(`@@JSON:${JSON.stringify(obj)}\n`);
}

function round(n: number, digits = 2): number {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

interface LightBot {
  readonly index: number;
  readonly name: string;
  ws: WebSocket | null;
  playerId: string | null;
  seq: number;
  self: PlayerSnapshot | null;
  monsters: MonsterSnapshot[];
  chantTicksLeft: number;
  streamTicksLeft: number;
  open: boolean;
}

interface BotCounters {
  measuring: boolean;
  inputsSent: number;
  attackInputsSent: number;
  spellInputsSent: number;
  snapshotsReceived: number;
  eventsReceived: number;
  damageEvents: number;
  killEvents: number;
  rxBytes: number;
  rateLimitErrors: number;
  disconnects: number;
  maxBufferedAmount: number;
}

function buildLoadBotInput(bot: LightBot, tick: number): { input: InputFrame; attacked: boolean; casted: boolean } {
  const self = bot.self;
  const phase = (tick + bot.index * 7) | 0;
  if (!self) {
    return {
      input: { moveX: 0, moveZ: 0, sprint: false, jump: false, camYaw: 0, camPitch: 0.25 },
      attacked: false,
      casted: false,
    };
  }

  // Pick nearest living monster in bot's latest snapshot
  let target: MonsterSnapshot | null = null;
  let bestD = Infinity;
  for (let i = 0; i < bot.monsters.length; i++) {
    const m = bot.monsters[i];
    if (!m.alive) continue;
    const d = Math.hypot(m.x - self.x, m.z - self.z);
    if (d < bestD) {
      bestD = d;
      target = m;
    }
  }

  let spellPresses: number[] | undefined;
  let spellReleases: number[] | undefined;
  let casted = false;

  // Finish ongoing chant (slot 4 = Lưu Tinh Hỏa) or flame stream (slot 2 = Phun Lửa)
  if (bot.chantTicksLeft > 0) {
    bot.chantTicksLeft--;
    if (bot.chantTicksLeft === 0) {
      spellReleases = [4];
      casted = true;
    }
  } else if (bot.streamTicksLeft > 0) {
    bot.streamTicksLeft--;
    if (bot.streamTicksLeft === 0) {
      spellReleases = [2];
    }
  }

  if (!target) {
    // Active patrol with occasional sprint & jump while waiting for monsters
    const camYaw = bot.index * 0.73 + tick * 0.035;
    return {
      input: {
        moveX: Math.sin(phase * 0.04) * 0.35,
        moveZ: -1,
        sprint: phase % 90 < 40,
        jump: phase % 150 === 0,
        camYaw,
        camPitch: 0.25,
        spellReleases,
      },
      attacked: false,
      casted,
    };
  }

  const dx = target.x - self.x;
  const dz = target.z - self.z;
  const dist = bestD;
  const camYaw = Math.atan2(-dx, -dz);
  const inMelee = dist <= 2.7;
  const inSpell = dist > 2.4 && dist <= 24;
  const dodgePressed = phase % 110 === 0 && bot.chantTicksLeft === 0 && bot.streamTicksLeft === 0;
  const swing = inMelee && phase % 6 === 0 && bot.chantTicksLeft === 0 && bot.streamTicksLeft === 0 && !dodgePressed;

  const meleeFocus = bot.index % 2 === 0;
  if (bot.chantTicksLeft === 0 && bot.streamTicksLeft === 0 && !dodgePressed) {
    if (inSpell && phase % (meleeFocus ? 45 : 18) === 0) {
      spellPresses = [0]; // Hỏa Cầu (orb + splash + burn)
      casted = true;
    } else if (inSpell && phase % (meleeFocus ? 36 : 14) === 5) {
      spellPresses = [1]; // Ma Lực Đạn (fast bolt)
      casted = true;
    } else if (dist <= 9 && dist > 2.2 && phase % 210 === 45) {
      spellPresses = [2]; // Phun Lửa (short stream burst)
      bot.streamTicksLeft = 10;
      casted = true;
    } else if (dist > 6 && dist <= 22 && phase % 300 === 120) {
      spellPresses = [4]; // Lưu Tinh Hỏa (chant ~1.6s -> release)
      bot.chantTicksLeft = 52;
      casted = true;
    }
  }

  return {
    input: {
      moveX: inMelee ? (phase % 30 < 15 ? 0.3 : -0.3) : 0,
      moveZ: inMelee ? 0 : -1,
      sprint: dist > 4.5 && bot.chantTicksLeft === 0,
      jump: phase % 180 === 17 && !inMelee && bot.chantTicksLeft === 0,
      camYaw,
      camPitch: 0.25,
      dodgePressed: dodgePressed || undefined,
      attackPressed: swing || undefined,
      attackReleased: swing || undefined,
      spellPresses,
      spellReleases,
    },
    attacked: swing,
    casted,
  };
}

async function connectAndJoinBatch(
  url: string,
  bots: LightBot[],
  counters: BotCounters,
  startIdx: number,
  batchSize: number,
): Promise<void> {
  const endIdx = Math.min(bots.length, startIdx + batchSize);
  const promises: Promise<void>[] = [];

  for (let i = startIdx; i < endIdx; i++) {
    const bot = bots[i];
    promises.push(
      new Promise<void>((resolve, reject) => {
        const ws = new WebSocket(url);
        bot.ws = ws;
        let settled = false;
        const timeout = setTimeout(() => {
          if (!settled) {
            settled = true;
            ws.terminate();
            reject(new Error(`Bot ${bot.name} join timeout`));
          }
        }, 30000);

        ws.once('open', () => {
          bot.open = true;
          ws.send(JSON.stringify({ v: PROTOCOL_VERSION, type: 'join', name: bot.name }));
        });

        ws.once('error', (err) => {
          if (!settled) {
            settled = true;
            clearTimeout(timeout);
            reject(err);
          }
        });

        ws.on('close', () => {
          bot.open = false;
          if (counters.measuring) counters.disconnects++;
        });

        ws.on('message', (data: RawData) => {
          const raw = typeof data === 'string' ? data : data.toString('utf8');
          if (counters.measuring) {
            counters.rxBytes += Buffer.byteLength(raw, 'utf8');
          }
          let msg: {
            type?: string;
            selfId?: string;
            players?: PlayerSnapshot[];
            monsters?: MonsterSnapshot[];
            events?: Array<{ kind?: string; playerId?: string; code?: string }>;
          };
          try {
            msg = JSON.parse(raw);
          } catch {
            return;
          }

          if (msg.type === 'snapshot') {
            if (counters.measuring) counters.snapshotsReceived++;
            if (bot.playerId && Array.isArray(msg.players)) {
              for (let k = 0; k < msg.players.length; k++) {
                if (msg.players[k].id === bot.playerId) {
                  bot.self = msg.players[k];
                  break;
                }
              }
            }
            if (Array.isArray(msg.monsters)) {
              bot.monsters = msg.monsters;
            }
          } else if (msg.type === 'event' && Array.isArray(msg.events)) {
            if (counters.measuring) counters.eventsReceived += msg.events.length;
            for (let k = 0; k < msg.events.length; k++) {
              const ev = msg.events[k];
              if (ev.kind === 'joined' && ev.playerId) {
                bot.playerId = ev.playerId;
                if (!settled) {
                  settled = true;
                  clearTimeout(timeout);
                  resolve();
                }
              } else if (counters.measuring) {
                if (ev.kind === 'damage') counters.damageEvents++;
                else if (ev.kind === 'monsterKilled') counters.killEvents++;
                else if (ev.kind === 'error' && ev.code === 'rate_limited') counters.rateLimitErrors++;
              }
            }
          }
        });
      }),
    );
  }

  await Promise.all(promises);
}

async function main(): Promise<void> {
  const url = arg('--url', 'ws://127.0.0.1:7777');
  const count = Math.max(1, Number(arg('--count', '10')) || 10);
  const warmupSec = Math.max(1, Number(arg('--warmup', '6')) || 6);
  const durationSec = Math.max(5, Number(arg('--duration', '25')) || 25);
  const batchSize = Math.max(1, Number(arg('--batch-size', '20')) || 20);
  const tickHz = 30;
  const periodMs = 1000 / tickHz;

  const bots: LightBot[] = [];
  for (let i = 0; i < count; i++) {
    bots.push({
      index: i,
      name: `load_bot_${i + 1}`,
      ws: null,
      playerId: null,
      seq: 0,
      self: null,
      monsters: [],
      chantTicksLeft: 0,
      streamTicksLeft: 0,
      open: false,
    });
  }

  const counters: BotCounters = {
    measuring: false,
    inputsSent: 0,
    attackInputsSent: 0,
    spellInputsSent: 0,
    snapshotsReceived: 0,
    eventsReceived: 0,
    damageEvents: 0,
    killEvents: 0,
    rxBytes: 0,
    rateLimitErrors: 0,
    disconnects: 0,
    maxBufferedAmount: 0,
  };

  const joinStartMs = performance.now();
  for (let i = 0; i < count; i += batchSize) {
    await connectAndJoinBatch(url, bots, counters, i, batchSize);
  }
  const joinMs = performance.now() - joinStartMs;
  emit({ type: 'joinedAll', count, joinMs: round(joinMs, 1) });

  const elMonitor = monitorEventLoopDelay({ resolution: 10 });
  elMonitor.enable();

  const warmupTicks = Math.round(warmupSec * tickHz);
  const measureTicks = Math.round(durationSec * tickHz);
  const totalTicks = warmupTicks + measureTicks;

  let measureStartMs = 0;
  let cpuStart = process.cpuUsage();
  let botLoopOverruns = 0;
  let lastProgressMin = 0;

  let t = 0;
  let accumMs = 0;
  let prevMs = performance.now();

  while (t < totalTicks) {
    const now = performance.now();
    accumMs += Math.min(now - prevMs, periodMs * 4);
    prevMs = now;

    while (accumMs >= periodMs && t < totalTicks) {
      accumMs -= periodMs;

      if (t === warmupTicks) {
        emit({ type: 'warmupDone' });
        elMonitor.reset();
        cpuStart = process.cpuUsage();
        measureStartMs = performance.now();
        counters.measuring = true;
      }

      const stepT0 = performance.now();
      for (let i = 0; i < bots.length; i++) {
        const bot = bots[i];
        const ws = bot.ws;
        if (!ws || ws.readyState !== WebSocket.OPEN) continue;
        if (counters.measuring && ws.bufferedAmount > counters.maxBufferedAmount) {
          counters.maxBufferedAmount = ws.bufferedAmount;
        }
        const { input, attacked, casted } = buildLoadBotInput(bot, t);
        const seq = ++bot.seq;
        ws.send(JSON.stringify({ v: PROTOCOL_VERSION, type: 'input', seq, input }));
        if (counters.measuring) {
          counters.inputsSent++;
          if (attacked) counters.attackInputsSent++;
          if (casted) counters.spellInputsSent++;
        }
      }
      const stepDur = performance.now() - stepT0;
      if (counters.measuring && stepDur > periodMs) {
        botLoopOverruns++;
      }

      t++;
      if (counters.measuring && durationSec >= 120) {
        const elapsedMin = Math.floor((performance.now() - measureStartMs) / 60000);
        if (elapsedMin > lastProgressMin) {
          lastProgressMin = elapsedMin;
          emit({
            type: 'progress',
            elapsedMin,
            totalMin: Math.round(durationSec / 60),
            connected: bots.filter((b) => b.open).length,
            inputsSent: counters.inputsSent,
            snapshotsReceived: counters.snapshotsReceived,
            kills: counters.killEvents,
          });
        }
      }
    }

    if (t < totalTicks) {
      await new Promise((r) => setTimeout(r, 8));
    }
  }

  counters.measuring = false;
  const elapsedSec = Math.max(0.001, (performance.now() - measureStartMs) / 1000);
  const cpuDelta = process.cpuUsage(cpuStart);
  const cpuTotalMs = (cpuDelta.user + cpuDelta.system) / 1000;
  const botCpuPct = (cpuTotalMs / (elapsedSec * 1000)) * 100;
  const elP99Ms = elMonitor.percentile(99) / 1e6;
  const elMaxMs = elMonitor.max / 1e6;
  const mem = process.memoryUsage();
  const connectedAtEnd = bots.filter((b) => b.open).length;
  const actualInputHzPerBot = counters.inputsSent / elapsedSec / count;
  const actualSnapshotHzPerBot = counters.snapshotsReceived / elapsedSec / count;
  const totalRxBytesPerSec = counters.rxBytes / elapsedSec;
  const avgRxBytesPerBotPerSec = totalRxBytesPerSec / count;
  const botConstrained = botCpuPct >= 80 || elP99Ms >= 30 || actualInputHzPerBot < 26;

  emit({
    type: 'measureDone',
    report: {
      count,
      joinMs: round(joinMs, 1),
      connectedAtEnd,
      disconnects: counters.disconnects,
      rateLimitErrors: counters.rateLimitErrors,
      durationSec: round(elapsedSec, 2),
      totalInputsSent: counters.inputsSent,
      actualInputHzPerBot: round(actualInputHzPerBot, 2),
      attackInputsSent: counters.attackInputsSent,
      spellInputsSent: counters.spellInputsSent,
      totalSnapshotsReceived: counters.snapshotsReceived,
      actualSnapshotHzPerBot: round(actualSnapshotHzPerBot, 2),
      totalEventsReceived: counters.eventsReceived,
      damageEvents: counters.damageEvents,
      killEvents: counters.killEvents,
      totalRxBytes: counters.rxBytes,
      totalRxBytesPerSec: Math.round(totalRxBytesPerSec),
      avgRxBytesPerBotPerSec: Math.round(avgRxBytesPerBotPerSec),
      botCpuPctOfOneCore: round(botCpuPct, 1),
      botElDelayP99Ms: round(elP99Ms, 2),
      botElDelayMaxMs: round(elMaxMs, 2),
      botRssMb: round(mem.rss / (1024 * 1024), 2),
      botHeapUsedMb: round(mem.heapUsed / (1024 * 1024), 2),
      maxBufferedAmount: counters.maxBufferedAmount,
      botLoopOverruns,
      botConstrained,
    },
  });

  // Keep connections open briefly so the server completes `endMeasure` with all bots still joined
  await new Promise((r) => setTimeout(r, 600));
  for (const bot of bots) {
    if (bot.ws && bot.ws.readyState === WebSocket.OPEN) {
      try {
        bot.ws.send(JSON.stringify({ v: PROTOCOL_VERSION, type: 'leave' }));
        bot.ws.close(1000, 'load_test_done');
      } catch {
        // ignore
      }
    }
  }
  elMonitor.disable();
  await new Promise((r) => setTimeout(r, 200));
  process.exit(0);
}

void main();
