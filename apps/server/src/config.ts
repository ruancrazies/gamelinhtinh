/**
 * Authoritative WebSocket server configuration (`apps/server/src/config.ts`).
 * Defaults suit local development and tests; `index.ts` maps environment variables onto them.
 */
import { DEFAULT_SEED } from '@shared/constants';
import type { MonsterSpawnConfig } from '@shared/monsterSim';
import { PROTOCOL_LIMITS } from '@shared/protocol';
import { TERRITORIES, WHOLE_WORLD } from '@shared/shardMap';
import { GEMINI_URL } from './llm.ts';

export interface ServerConfig {
  /** Bind address — defaults to `127.0.0.1`; production binds all interfaces behind the TLS proxy. */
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
  /** Unique ID of this process in the shard directory and in character ownership. */
  readonly shardId: string;
  /** Territory from `data/shard_map.json` this process simulates; `*` = the whole world. */
  readonly territory: string;
  /** Address clients reach this process at (`wss://...`); null = where it listens. */
  readonly publicUrl: string | null;
  /** New arrivals go to another process of the same territory beyond this many players. */
  readonly softCap: number | null;
  /** Let story NPCs travel and be ambushed (needs a database). */
  readonly worldEvents: boolean;
  /** Quiet time between two world events (s). */
  readonly worldEventGapSeconds: number;
  /** A player is left alone this long after work came up by itself (s). */
  readonly encounterGapSeconds: number;
  /** Scales how often that happens: 0 = never, 1 = as designed. */
  readonly encounterChance: number;
  /** Apply the zone PvP rules; false turns player-vs-player damage off everywhere. */
  readonly pvp: boolean;
  /** Allow joining by name only, with progress that is not stored. */
  readonly allowGuests: boolean;
  /** How long a character stays in the world after its connection drops (s). */
  readonly reconnectGraceSeconds: number;
  /** Interval between saves of a character whose state changed (s). */
  readonly autosaveSeconds: number;
  readonly partyMax: number;
  /** Party members within this distance of a kill share its reward (m). */
  readonly partyShareRadius: number;
  readonly chatNearRadius: number;
  /** Mana stops regenerating for this long after the last hit between players (s). */
  readonly pvpCombatSeconds: number;
  /** Upper bound of the dodge tolerance granted to laggy players (ms). */
  readonly maxDodgeGraceMs: number;
  /** How far in the past clients render other entities (ms); part of the dodge tolerance. */
  readonly clientInterpolationMs: number;
  /** Sustained `action` messages allowed per second per connection, and the burst on top. */
  readonly maxActionsPerSecond: number;
  readonly maxActionBurst: number;
  /** Rejected messages within 10 s after which a connection is closed. */
  readonly maxViolations: number;
  /** Connections that have not joined after this long are closed (s). */
  readonly joinTimeoutSeconds: number;
  /** Simultaneous connections per client address; 0 = unlimited. */
  readonly maxConnectionsPerIp: number;
  /** Browser origins allowed besides localhost and the desktop app. */
  readonly allowedOrigins: readonly string[];
  /** Trust the last `X-Forwarded-For` entry; only behind our own reverse proxy. */
  readonly trustProxy: boolean;
  /** Bearer token for `/metrics` from non-loopback addresses; null = loopback only. */
  readonly metricsToken: string | null;
  /** Let the server adjust quests to how they turn out, looking this often (s); 0 = never. */
  readonly learnSeconds: number;
  /** Key to the administrator's page `/admin`; null = there is no such page. */
  readonly adminToken: string | null;
  /** Gemini API key; null = nobody writes lines and tales, those already written stay in use. */
  readonly geminiKey: string | null;
  /** Where to reach it; tests put their own server here. */
  readonly geminiUrl: string;
  /** The most it may cost in one calendar month (UTC, USD). */
  readonly writerMonthlyUsd: number;
  readonly writerLinesModel: string;
  readonly writerTalesModel: string;
  /** Time between two proposed tales (s); 0 = none. */
  readonly taleSeconds: number;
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
  shardId: 'hub',
  territory: '*',
  publicUrl: null,
  softCap: null,
  worldEvents: false,
  worldEventGapSeconds: 600,
  encounterGapSeconds: 240,
  encounterChance: 1,
  pvp: false,
  allowGuests: true,
  reconnectGraceSeconds: 10,
  autosaveSeconds: 5,
  partyMax: 5,
  partyShareRadius: 60,
  chatNearRadius: 40,
  pvpCombatSeconds: 10,
  maxDodgeGraceMs: 150,
  clientInterpolationMs: 100,
  maxActionsPerSecond: 4,
  maxActionBurst: 12,
  maxViolations: 300,
  joinTimeoutSeconds: 20,
  maxConnectionsPerIp: 0,
  allowedOrigins: [],
  trustProxy: false,
  metricsToken: null,
  learnSeconds: 900,
  adminToken: null,
  geminiKey: null,
  geminiUrl: GEMINI_URL,
  writerMonthlyUsd: 5,
  writerLinesModel: 'gemini-3.5-flash-lite',
  writerTalesModel: 'gemini-4-hydrogen',
  taleSeconds: 86_400,
};

export function createServerConfig(overrides: Partial<ServerConfig> = {}): ServerConfig {
  const territory = overrides.territory ?? DEFAULT_SERVER_CONFIG.territory;
  const home = TERRITORIES.find((t) => t.id === territory);
  if (!home && territory !== WHOLE_WORLD) throw new Error(`Unknown territory "${territory}"`);
  const cfg: ServerConfig = {
    ...DEFAULT_SERVER_CONFIG,
    ...overrides,
    defaultSpawn: overrides.defaultSpawn ?? home?.spawn ?? DEFAULT_SERVER_CONFIG.defaultSpawn,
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
