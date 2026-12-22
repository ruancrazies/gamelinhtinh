/**
 * Authoritative WebSocket server configuration (`src/server/config.ts`).
 * Defaults to localhost (`127.0.0.1`) because authentication is not implemented yet.
 */
import { DEFAULT_SEED } from '@shared/constants';
import type { MonsterSpawnConfig } from '@shared/monsterSim';
import { PROTOCOL_LIMITS } from '@shared/protocol';

export interface ServerConfig {
  /** Bind address — defaults to `127.0.0.1` (localhost only until auth exists). */
  readonly host: string;
  /** Listening TCP port (`0` selects an OS-assigned ephemeral port). */
  readonly port: number;
  /** Authoritative simulation tick rate in Hz (default 30). */
  readonly tickHz: number;
  /** Outbound snapshot broadcast rate in Hz (default 15). */
  readonly snapshotHz: number;
  /** Maximum concurrent joined players. */
  readonly maxPlayers: number;
  /** World generation seed. */
  readonly seed: number;
  /** Server-controlled spawn point for newly joined players. */
  readonly defaultSpawn: { readonly x: number; readonly z: number; readonly yaw: number };
  /** Optional round-robin spawn points for newly joined players (falls back to `defaultSpawn`). */
  readonly spawnPoints?: ReadonlyArray<{ readonly x: number; readonly z: number; readonly yaw: number }>;
  /** Starting level for newly joined players (default 1). */
  readonly defaultPlayerLevel: number;
  /** Maximum accepted UTF-8 bytes per client message. */
  readonly maxMessageBytes: number;
  /** Sustained inbound `input` messages allowed per second per connection. */
  readonly maxInputsPerSecond: number;
  /** Token-bucket burst allowance for inbound `input` messages. */
  readonly maxInputBurst: number;
  /** Max buffered input frames queued per player between ticks. */
  readonly maxInputQueue: number;
  /** Sparse-grid cell width/height (m) for interest management. */
  readonly interestCellSize: number;
  /** Visibility / event broadcast radius around each player (m). */
  readonly interestRadius: number;
  /** Distance threshold (m) for full-rate 15 Hz entity snapshot updates (default 35 m). */
  readonly snapshotNearRadius: number;
  /** Distance threshold (m) for half-rate 7.5 Hz updates; beyond this up to `interestRadius` uses 3.75 Hz (default 85 m). */
  readonly snapshotMidRadius: number;
  /** Enable outdoor monster spawning & AI. */
  readonly simulateMonsters: boolean;
  /** Optional overrides for `MonsterSim` spawn caps & distances. */
  readonly monsterSpawnConfig?: Partial<MonsterSpawnConfig>;
}

export const DEFAULT_SERVER_CONFIG: ServerConfig = {
  host: '127.0.0.1',
  port: 7777,
  tickHz: 30,
  snapshotHz: 15,
  maxPlayers: 32,
  seed: DEFAULT_SEED,
  defaultSpawn: { x: 0, z: 7, yaw: Math.PI },
  defaultPlayerLevel: 1,
  maxMessageBytes: PROTOCOL_LIMITS.maxClientMessageBytes,
  maxInputsPerSecond: 60,
  maxInputBurst: 15,
  maxInputQueue: 8,
  interestCellSize: 100,
  interestRadius: 180,
  snapshotNearRadius: 35,
  snapshotMidRadius: 85,
  simulateMonsters: true,
};

export function createServerConfig(overrides: Partial<ServerConfig> = {}): ServerConfig {
  const cfg: ServerConfig = {
    ...DEFAULT_SERVER_CONFIG,
    ...overrides,
    defaultSpawn: overrides.defaultSpawn ?? DEFAULT_SERVER_CONFIG.defaultSpawn,
  };
  if (cfg.tickHz <= 0 || cfg.snapshotHz <= 0) {
    throw new Error('tickHz and snapshotHz must be positive');
  }
  if (cfg.snapshotHz > cfg.tickHz) {
    throw new Error('snapshotHz must not exceed tickHz');
  }
  if (cfg.maxPlayers <= 0) {
    throw new Error('maxPlayers must be positive');
  }
  if (cfg.interestCellSize <= 0 || cfg.interestRadius <= 0) {
    throw new Error('interestCellSize and interestRadius must be positive');
  }
  return cfg;
}
