/**
 * Authoritative WebSocket game server CLI entrypoint (`npm run server`).
 * Loads baked terrain, landmarks, and hub city colliders, then binds to localhost (`127.0.0.1`)
 * by default until authentication is implemented.
 */
import { generateCityLayout } from '@shared/cityGenerator';
import { buildCollisionData, ColliderGrid } from '@shared/collision';
import { DEFAULT_SEED } from '@shared/constants';
import { DEFAULT_SERVER_CONFIG } from './config.ts';
import { GameServer } from './gameServer.ts';
import { loadServerLandmarks, loadServerTerrain } from './worldLoader.ts';

function envInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 ? n : fallback;
}

async function main(): Promise<void> {
  const seed = envInt('WORLD_SEED', DEFAULT_SEED);
  const terrain = loadServerTerrain();
  const landmarkColliders = loadServerLandmarks();
  const layout = generateCityLayout(seed);
  const collision = buildCollisionData(layout, seed);
  const grid = new ColliderGrid([...collision.colliders, ...landmarkColliders]);

  const server = new GameServer(grid, {
    seed,
    host: process.env.HOST ?? DEFAULT_SERVER_CONFIG.host,
    port: envInt('PORT', DEFAULT_SERVER_CONFIG.port),
    tickHz: envInt('TICK_HZ', DEFAULT_SERVER_CONFIG.tickHz),
    snapshotHz: envInt('SNAPSHOT_HZ', DEFAULT_SERVER_CONFIG.snapshotHz),
    maxPlayers: envInt('MAX_PLAYERS', DEFAULT_SERVER_CONFIG.maxPlayers),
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
