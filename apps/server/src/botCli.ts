/**
 * Standalone CLI to spawn headless bots against a running `GameServer`.
 * Usage: npm run bot -- --url ws://127.0.0.1:7777 --count 2 --seconds 10
 */
import { BotClient, buildBotHunterInput } from './botClient.ts';

function arg(flag: string, fallback: string): string {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 && idx + 1 < process.argv.length ? process.argv[idx + 1] : fallback;
}

async function main(): Promise<void> {
  const url = arg('--url', 'ws://127.0.0.1:7777');
  const count = Math.max(1, Number(arg('--count', '2')) || 2);
  const seconds = Math.max(1, Number(arg('--seconds', '10')) || 10);

  const bots: BotClient[] = [];
  for (let i = 0; i < count; i++) {
    const bot = new BotClient({ url, name: `cli_bot_${i + 1}` });
    await bot.connect();
    await bot.join();
    bots.push(bot);
  }
  console.log(`[BotCLI] ${bots.length} bots joined ${url} for ${seconds}s`);

  const tickHz = bots[0]?.tickHz ?? 30;
  const periodMs = 1000 / tickHz;
  const totalTicks = Math.round(seconds * tickHz);
  let t = 0;
  let accumMs = 0;
  let prevMs = performance.now();
  while (t < totalTicks) {
    const now = performance.now();
    accumMs += Math.min(now - prevMs, periodMs * 4);
    prevMs = now;
    while (accumMs >= periodMs && t < totalTicks) {
      accumMs -= periodMs;
      for (let i = 0; i < bots.length; i++) {
        const bot = bots[i];
        const self = bot.selfSnapshot;
        const aliveMonsters = (bot.latestSnapshot?.monsters ?? []).filter((m) => m.alive);
        let nearest = aliveMonsters[0] ?? null;
        if (self && aliveMonsters.length > 1) {
          let bestD = Infinity;
          for (const m of aliveMonsters) {
            const d = Math.hypot(m.x - self.x, m.z - self.z);
            if (d < bestD) {
              bestD = d;
              nearest = m;
            }
          }
        }
        bot.sendInput(buildBotHunterInput(self, nearest, t, i * 0.7));
      }
      t++;
    }
    if (t < totalTicks) await new Promise((r) => setTimeout(r, 8));
  }

  for (const bot of bots) {
    console.log(
      `  ${bot.name} (${bot.playerId}): snapshots=${bot.snapshotCount} events=${bot.events.length} ` +
        `rx=${bot.bytesPerSec.toFixed(0)} B/s lastSeq=${bot.latestSnapshot?.lastInputSeq ?? -1}`,
    );
    await bot.leave();
  }
}

void main();
