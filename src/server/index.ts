/**
 * Authoritative WebSocket game server CLI entrypoint (`npm run server`).
 * Loads baked terrain, landmarks, and hub city colliders, then binds to localhost (`127.0.0.1`)
 * by default until authentication is implemented.
 */
import { generateCityLayout } from '@shared/cityGenerator';
import { buildCollisionData, ColliderGrid } from '@shared/collision';
import { DEFAULT_SEED } from '@shared/constants';
import { getHubMask, getRegionAt } from '@shared/worldTerrain';
import { isInTown } from '@shared/worldTowns';
import { getWalkableWaterDepth } from '@shared/worldWater';
import { DEFAULT_SERVER_CONFIG } from './config.ts';
import { GameServer } from './gameServer.ts';
import { loadServerLandmarks, loadServerTerrain } from './worldLoader.ts';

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
  const terrain = loadServerTerrain();
  const landmarkColliders = loadServerLandmarks();
  const layout = generateCityLayout(seed);
  const collision = buildCollisionData(layout, seed);
  const grid = new ColliderGrid([...collision.colliders, ...landmarkColliders]);

  const spawnX = envFloat('SPAWN_X');
  const spawnZ = envFloat('SPAWN_Z');
  const defaultSpawn =
    spawnX !== null && spawnZ !== null
      ? { x: spawnX, z: spawnZ, yaw: Math.PI }
      : process.env.SPAWN_OUTDOOR === '1'
        ? findOutdoorSpawn(seed)
        : DEFAULT_SERVER_CONFIG.defaultSpawn;

  const server = new GameServer(grid, {
    seed,
    host: process.env.HOST ?? DEFAULT_SERVER_CONFIG.host,
    port: envInt('PORT', DEFAULT_SERVER_CONFIG.port),
    tickHz: envInt('TICK_HZ', DEFAULT_SERVER_CONFIG.tickHz),
    snapshotHz: envInt('SNAPSHOT_HZ', DEFAULT_SERVER_CONFIG.snapshotHz),
    maxPlayers: envInt('MAX_PLAYERS', DEFAULT_SERVER_CONFIG.maxPlayers),
    defaultSpawn,
    defaultPlayerLevel: envInt('PLAYER_LEVEL', DEFAULT_SERVER_CONFIG.defaultPlayerLevel),
  });

  const addr = await server.start();
  console.log(
    `[GameServer] Listening on ws://${addr.host}:${addr.port} | ` +
      `tick=${server.config.tickHz}Hz snapshot=${server.config.snapshotHz}Hz maxPlayers=${server.config.maxPlayers} | ` +
      `terrain=${terrain.tilesLoaded} tiles (${terrain.loadMs.toFixed(0)} ms)`,
  );

  const shutdown = async (sig: string) => {
    console.log(`\n[GameServer] Received ${sig}, shutting down...`);
    await server.stop();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

void main();
