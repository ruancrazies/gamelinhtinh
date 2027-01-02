/**
 * Server entrypoint (`npm run server`): reads the environment, loads the baked world and starts the app.
 * Every variable is described in `docs/SERVER_RUNBOOK.md`.
 */
import { DEFAULT_SEED } from '@shared/constants';
import { getHubMask, getRegionAt } from '@shared/worldTerrain';
import { isInTown } from '@shared/worldTowns';
import { getWalkableWaterDepth } from '@shared/worldWater';
import { MIN_TOKEN_LENGTH } from './admin/admin.ts';
import { startApp } from './app.ts';
import { DEFAULT_SERVER_CONFIG } from './config.ts';
import { MODEL_PRICES } from './llm.ts';
import { errorText, log } from './log.ts';
import { loadServerWorld } from './worldLoader.ts';

function envInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 ? n : fallback;
}

function envFloat(name: string): number | null {
  const raw = process.env[name];
  if (!raw) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

/** A model whose price is known, or the monthly limit would mean nothing. */
function envModel(name: string, fallback: string): string {
  const model = process.env[name] || fallback;
  if (!Object.hasOwn(MODEL_PRICES, model)) throw new Error(`${name} must be one of: ${Object.keys(MODEL_PRICES).join(', ')}`);
  return model;
}

function findOutdoorSpawn(seed: number, startX = 650, startZ = 650): { x: number; z: number; yaw: number } {
  for (let r = 0; r <= 600; r += 30) {
    for (let a = 0; a < 12; a++) {
      const ang = (a / 12) * Math.PI * 2;
      const x = startX + Math.sin(ang) * r;
      const z = startZ + Math.cos(ang) * r;
      if (getHubMask(x, z) > 0.05 || isInTown(x, z, 2.5)) continue;
      if (!getRegionAt(x, z, seed)) continue;
      if (getWalkableWaterDepth(x, z, seed) > 0.05) continue;
      return { x, z, yaw: Math.PI };
    }
  }
  return DEFAULT_SERVER_CONFIG.defaultSpawn;
}

async function main(): Promise<void> {
  const seed = envInt('WORLD_SEED', DEFAULT_SEED);
  const world = loadServerWorld(seed);

  const spawnX = envFloat('SPAWN_X');
  const spawnZ = envFloat('SPAWN_Z');
  const defaultSpawn =
    spawnX !== null && spawnZ !== null
      ? { x: spawnX, z: spawnZ, yaw: Math.PI }
      : process.env.SPAWN_OUTDOOR === '1'
        ? findOutdoorSpawn(seed)
        : undefined;

  const production = process.env.NODE_ENV === 'production';
  const databaseUrl = process.env.DATABASE_URL ?? (production ? undefined : 'pglite:.data/dev');
  if (databaseUrl === undefined) throw new Error('DATABASE_URL is required in production');

  const adminToken = process.env.ADMIN_TOKEN || null;
  if (adminToken && adminToken.length < MIN_TOKEN_LENGTH) throw new Error(`ADMIN_TOKEN must have at least ${MIN_TOKEN_LENGTH} characters`);

  const app = await startApp({
    colliders: world.colliders,
    // An empty DATABASE_URL runs a throwaway guest-only server.
    databaseUrl: databaseUrl || null,
    config: {
      seed,
      host: process.env.HOST ?? DEFAULT_SERVER_CONFIG.host,
      port: envInt('PORT', DEFAULT_SERVER_CONFIG.port),
      tickHz: envInt('TICK_HZ', DEFAULT_SERVER_CONFIG.tickHz),
      snapshotHz: envInt('SNAPSHOT_HZ', DEFAULT_SERVER_CONFIG.snapshotHz),
      maxPlayers: envInt('MAX_PLAYERS', DEFAULT_SERVER_CONFIG.maxPlayers),
      defaultSpawn,
      defaultPlayerLevel: envInt('PLAYER_LEVEL', DEFAULT_SERVER_CONFIG.defaultPlayerLevel),
      shardId: process.env.SHARD_ID ?? DEFAULT_SERVER_CONFIG.shardId,
      territory: process.env.TERRITORY ?? DEFAULT_SERVER_CONFIG.territory,
      publicUrl: process.env.PUBLIC_URL || null,
      softCap: envInt('SOFT_CAP', 0) || null,
      worldEvents: process.env.WORLD_EVENTS !== '0',
      worldEventGapSeconds: envInt('WORLD_EVENT_GAP_SECONDS', DEFAULT_SERVER_CONFIG.worldEventGapSeconds),
      encounterGapSeconds: envInt('ENCOUNTER_GAP_SECONDS', DEFAULT_SERVER_CONFIG.encounterGapSeconds),
      encounterChance: envFloat('ENCOUNTER_CHANCE') ?? DEFAULT_SERVER_CONFIG.encounterChance,
      pvp: process.env.PVP !== '0',
      allowGuests: process.env.ALLOW_GUESTS ? process.env.ALLOW_GUESTS === '1' : !production,
      maxConnectionsPerIp: envInt('MAX_CONNECTIONS_PER_IP', 20),
      allowedOrigins: (process.env.ALLOWED_ORIGINS ?? '').split(',').map((o) => o.trim()).filter(Boolean),
      trustProxy: process.env.TRUST_PROXY === '1',
      metricsToken: process.env.METRICS_TOKEN || null,
      learnSeconds: envInt('LEARN_SECONDS', DEFAULT_SERVER_CONFIG.learnSeconds),
      adminToken,
      geminiKey: process.env.GEMINI_API_KEY?.trim() || null,
      writerMonthlyUsd: Math.max(0, envFloat('WRITER_MONTHLY_USD') ?? DEFAULT_SERVER_CONFIG.writerMonthlyUsd),
      writerLinesModel: envModel('WRITER_LINES_MODEL', DEFAULT_SERVER_CONFIG.writerLinesModel),
      writerTalesModel: envModel('WRITER_TALES_MODEL', DEFAULT_SERVER_CONFIG.writerTalesModel),
      taleSeconds: envInt('TALE_SECONDS', DEFAULT_SERVER_CONFIG.taleSeconds),
    },
  });
  const { config } = app.server;
  log('info', 'server listening', {
    url: `ws://${app.host}:${app.port}`,
    shard: config.shardId,
    territory: config.territory,
    tickHz: config.tickHz,
    snapshotHz: config.snapshotHz,
    maxPlayers: config.maxPlayers,
    pvp: config.pvp,
    guests: config.allowGuests,
    storage: databaseUrl.split(':')[0] || 'none',
    terrainTiles: world.tilesLoaded,
  });

  let stopping = false;
  const shutdown = (sig: string) => {
    if (stopping) return;
    stopping = true;
    log('info', 'shutting down', { signal: sig });
    app.stop().then(
      () => process.exit(0),
      (err: unknown) => {
        log('error', 'shutdown failed', { error: errorText(err) });
        process.exit(1);
      },
    );
  };
  void app.replaced.then(() => shutdown('replaced by a newer process'));
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err: unknown) => {
  log('error', 'startup failed', { error: errorText(err) });
  process.exit(1);
});
