/**
 * The whole online world on this machine (`npm run dev:shards`): one shard per territory in a single process,
 * sharing a PGlite database in `.data/shards`. Open the client with `?server=localhost:8080`.
 * For local play and UI work only; production runs one process per shard (see docs/SERVER_RUNBOOK.md).
 */
import { startApp, type App } from '../src/app.ts';
import { openDb } from '../src/db/db.ts';
import { loadServerWorld } from '../src/worldLoader.ts';
import { DEFAULT_SEED } from '../../../packages/shared/src/constants.ts';
import { TERRITORIES } from '../../../packages/shared/src/shardMap.ts';

const FIRST_PORT = Number(process.env.PORT) || 8080;

/** `SPAWN_X` / `SPAWN_Z`: where new characters of the first shard appear. */
const spawn = process.env.SPAWN_X && process.env.SPAWN_Z ? { x: Number(process.env.SPAWN_X), z: Number(process.env.SPAWN_Z), yaw: Math.PI } : undefined;

const { colliders } = loadServerWorld(DEFAULT_SEED);
const db = await openDb(process.env.DATABASE_URL ?? 'pglite:.data/shards');
const apps: App[] = [];
for (const [i, t] of TERRITORIES.entries()) {
  apps.push(
    await startApp({
      colliders,
      databaseUrl: null,
      db,
      config: {
        host: '127.0.0.1',
        port: FIRST_PORT + i,
        shardId: `${t.id}-1`,
        territory: t.id,
        ...(i === 0 && spawn && { defaultSpawn: spawn }),
        worldEvents: true,
        worldEventGapSeconds: Number(process.env.WORLD_EVENT_GAP_SECONDS) || 60,
      },
    }),
  );
  console.log(`${t.name}: ws://127.0.0.1:${FIRST_PORT + i}`);
}

let stopping = false;
const stop = async () => {
  if (stopping) return;
  stopping = true;
  for (const a of apps) await a.stop();
  await db.close();
  process.exit(0);
};
process.on('SIGINT', () => void stop());
process.on('SIGTERM', () => void stop());
