/**
 * Authoritative WebSocket game server (`src/server/gameServer.ts`).
 *
 * Runs `WorldSim` at `config.tickHz` (default 30 Hz) with a fixed server-controlled `dt` and
 * broadcasts snapshots at `config.snapshotHz` (default 15 Hz).
 *
 * Security / authority rules:
 *   - Never trusts client state: accepts only `join`, `leave`, `input` validated via `@shared/protocol`.
 *   - Enforces payload byte limits, strict schema validation, per-socket input rate limits, and queue caps.
 *   - No debug/cheat commands (teleport, QA spawn, etc.) exist in the protocol.
 *   - Binds to `127.0.0.1` by default (localhost only until auth is added).
 *   - Awards monster kill EXP server-side to `killerId`.
 *   - NPCs are not online yet; PvP remains disabled (`pvpEnabled: false`).
 */
import type { AddressInfo } from 'node:net';
import { WebSocket, WebSocketServer, type RawData } from 'ws';
import { expLevelModifier } from '@shared/leveling';
import { DEFAULT_MONSTER_SPAWN_CONFIG, type MonsterState } from '@shared/monsterSim';
import { mergeEdgeInputs, stripEdgeInputs, type InputFrame, type PlayerSim, type PlayerSimStateSnapshot } from '@shared/playerSim';
import {
  parseClientMessage,
  PROTOCOL_LIMITS,
  PROTOCOL_VERSION,
  serializeMessage,
  type CasterStateDelta,
  type EventMessage,
  type InputTickEntry,
  type MonsterSnapshot,
  type PlayerSimStateDelta,
  type PlayerSnapshot,
  type ProjectileSnapshot,
  type ProtocolErrorCode,
  type ServerGameEvent,
  type ServerMessage,
} from '@shared/protocol';
import type { HorizontalResolver } from '@shared/walkPhysics';
import { WorldSim, type WorldSimEvent } from '@shared/worldSim';
import { createServerConfig, type ServerConfig } from './config.ts';
import { SparseInterestGrid } from './interestGrid.ts';

interface QueuedInput {
  readonly seq: number;
  readonly input: InputFrame;
}

interface SentRemotePlayer {
  name: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  hp: number;
  maxHp: number;
  level: number;
  alive: boolean;
  action: string;
  attackIdx: number;
  castingSlot: number;
  castProgress: number;
  lastSnapSeq: number;
}

interface SentMonster {
  x: number;
  y: number;
  z: number;
  yaw: number;
  hp: number;
  maxHp: number;
  level: number;
  alive: boolean;
  aiState: string;
  aggro: boolean;
  lastSnapSeq: number;
}

interface SentProjectile {
  x: number;
  y: number;
  z: number;
  lastSnapSeq: number;
}

interface FramePlayer {
  readonly id: string;
  readonly bucket: number;
  readonly snap: PlayerSnapshot;
  readonly x: number;
  readonly z: number;
  fullJson: string | null;
  readonly posDeltaJson: string | null;
}

interface FrameMonster {
  readonly id: string;
  readonly bucket: number;
  readonly snap: MonsterSnapshot;
  readonly x: number;
  readonly z: number;
  fullJson: string | null;
  readonly posDeltaJson: string | null;
}

interface FrameProjectile {
  readonly id: string;
  readonly bucket: number;
  readonly snap: ProjectileSnapshot;
  readonly x: number;
  readonly z: number;
  fullJson: string | null;
  readonly posDeltaJson: string | null;
}

interface ClientSession {
  readonly ws: WebSocket;
  playerId: string | null;
  name: string;
  joinedAtMs: number;
  lastInputSeq: number;
  lastInputTicks: number;
  readonly pendingInputTickLog: Array<[number, number]>;
  highestAcceptedSeq: number;
  lastHeldInput: InputFrame | null;
  readonly inputQueue: QueuedInput[];
  // Token-bucket rate limiter for inbound `input` frames
  tokens: number;
  lastRefillMs: number;
  rateLimitedCount: number;
  // Outbound traffic telemetry
  bytesSent: number;
  messagesSent: number;
  /** Player IDs currently visible to this session (ensures `playerLeft` reaches observers only). */
  readonly knownPlayerIds: Set<string>;
  // v3 per-session delta snapshot state
  sentSelfName: boolean;
  lastSelfState: PlayerSimStateSnapshot | null;
  readonly seenPlayers: Map<string, SentRemotePlayer>;
  readonly seenMonsters: Map<string, SentMonster>;
  readonly seenProjectiles: Map<string, SentProjectile>;
}

export interface TickTimingSample {
  readonly tick: number;
  readonly totalMs: number;
  readonly inputsMs: number;
  readonly worldStepMs: number;
  readonly eventsMs: number;
  readonly snapshotsMs: number;
  readonly scheduleLagMs: number;
  readonly activePlayers: number;
  readonly activeMonsters: number;
  readonly bytesSentDelta: number;
}

export interface ServerMetrics {
  readonly tickCount: number;
  readonly elapsedSec: number;
  readonly tickP50Ms: number;
  readonly tickP99Ms: number;
  readonly tickMaxMs: number;
  readonly activePlayers: number;
  readonly activeMonsters: number;
  readonly totalBytesSent: number;
  readonly avgBytesPerPlayerPerSec: number;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function entityBucket(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h & 3;
}

function diffSelfState(prev: PlayerSimStateSnapshot, cur: PlayerSimStateSnapshot): PlayerSimStateDelta | null {
  const delta: Record<string, unknown> = {};
  let changed = false;

  const keys = Object.keys(cur) as Array<keyof PlayerSimStateSnapshot>;
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    if (k === 'caster') continue;
    if (cur[k] !== prev[k]) {
      delta[k] = cur[k];
      changed = true;
    }
  }

  const pc = prev.caster;
  const cc = cur.caster;
  const cDelta: Record<string, unknown> = {};
  let casterChanged = false;
  const cKeys = Object.keys(cc) as Array<keyof typeof cc>;
  for (let i = 0; i < cKeys.length; i++) {
    const k = cKeys[i];
    if (k === 'cooldowns') {
      const a = pc.cooldowns;
      const b = cc.cooldowns;
      let cdDiff = a.length !== b.length;
      if (!cdDiff) {
        for (let j = 0; j < b.length; j++) {
          if (a[j] !== b[j]) {
            cdDiff = true;
            break;
          }
        }
      }
      if (cdDiff) {
        cDelta.cooldowns = [...b];
        casterChanged = true;
      }
    } else if (cc[k] !== pc[k]) {
      cDelta[k] = cc[k];
      casterChanged = true;
    }
  }
  if (casterChanged) {
    delta.caster = cDelta as CasterStateDelta;
    changed = true;
  }

  return changed ? (delta as PlayerSimStateDelta) : null;
}

function buildPosDeltaJson(
  id: string,
  x: number,
  y: number,
  z: number,
  yaw: number | null,
  px: number,
  py: number,
  pz: number,
  pyaw: number | null,
): string | null {
  let parts = '';
  if (x !== px) parts += `,"x":${x}`;
  if (y !== py) parts += `,"y":${y}`;
  if (z !== pz) parts += `,"z":${z}`;
  if (yaw !== null && yaw !== pyaw) parts += `,"yaw":${yaw}`;
  if (parts.length === 0) return null;
  return `{"id":${JSON.stringify(id)}${parts}}`;
}

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

const TICK_METRICS_RING_CAPACITY = 1800; // 60s rolling window at 30 Hz (bounded memory)

export class GameServer {
  readonly config: ServerConfig;
  readonly world: WorldSim;
  /** Optional per-tick timing hook for load profiling (null by default). */
  onTickTiming: ((sample: TickTimingSample) => void) | null = null;

  private wss: WebSocketServer | null = null;
  private tickTimer: ReturnType<typeof setTimeout> | null = null;
  private running = false;
  private nextPlayerNum = 1;
  private spawnCursor = 0;
  private readonly sessions = new Set<ClientSession>();
  private readonly sessionByPlayerId = new Map<string, ClientSession>();
  private readonly snapshotEveryTicks: number;
  private readonly fixedDt: number;
  private readonly tickDurationsRing = new Float64Array(TICK_METRICS_RING_CAPACITY);
  private tickDurationsHead = 0;
  private tickDurationsCount = 0;
  private readonly pendingBroadcastEvents: ServerGameEvent[] = [];
  private readonly playerGrid: SparseInterestGrid<FramePlayer>;
  private readonly monsterGrid: SparseInterestGrid<FrameMonster>;
  private readonly projectileGrid: SparseInterestGrid<FrameProjectile>;
  private readonly livePlayerPosGrid: SparseInterestGrid<{ readonly id: string; readonly x: number; readonly z: number }>;
  private snapshotSeq = 0;
  private prevFramePlayers = new Map<string, PlayerSnapshot>();
  private prevFrameMonsters = new Map<string, MonsterSnapshot>();
  private prevFrameProjectiles = new Map<string, ProjectileSnapshot>();
  private startedAtMs = 0;
  private totalBytesSent = 0;

  constructor(
    colliders: HorizontalResolver | null,
    configOverrides: Partial<ServerConfig> = {},
  ) {
    this.config = createServerConfig(configOverrides);
    this.fixedDt = 1 / this.config.tickHz;
    this.snapshotEveryTicks = Math.max(1, Math.round(this.config.tickHz / this.config.snapshotHz));
    this.playerGrid = new SparseInterestGrid(this.config.interestCellSize);
    this.monsterGrid = new SparseInterestGrid(this.config.interestCellSize);
    this.projectileGrid = new SparseInterestGrid(this.config.interestCellSize);
    this.livePlayerPosGrid = new SparseInterestGrid(this.config.interestCellSize);
    const maxAlivePerPlayer =
      this.config.monsterSpawnConfig?.maxAlivePerPlayer ?? DEFAULT_MONSTER_SPAWN_CONFIG.maxAlivePerPlayer;
    const maxAliveGlobal =
      this.config.monsterSpawnConfig?.maxAliveGlobal ?? maxAlivePerPlayer * this.config.maxPlayers;
    this.world = new WorldSim({
      seed: this.config.seed,
      colliders,
      fixedDt: this.fixedDt,
      pvpEnabled: false, // PvP remains disabled in Phase 2
      monsterOptions: {
        spawnConfig: {
          ...this.config.monsterSpawnConfig,
          maxAlivePerPlayer,
          maxAliveGlobal,
        },
      },
    });
  }

  get address(): { host: string; port: number } | null {
    if (!this.wss) return null;
    const addr = this.wss.address();
    if (!addr || typeof addr === 'string') return null;
    return { host: (addr as AddressInfo).address, port: (addr as AddressInfo).port };
  }

  get playerCount(): number {
    return this.sessionByPlayerId.size;
  }

  /** Starts the WebSocket listener and the 30 Hz authoritative simulation loop. */
  async start(): Promise<{ host: string; port: number }> {
    if (this.running) {
      const addr = this.address;
      if (addr) return addr;
    }
    this.running = true;
    this.startedAtMs = performance.now();
    this.tickDurationsHead = 0;
    this.tickDurationsCount = 0;
    this.snapshotSeq = 0;
    this.prevFramePlayers.clear();
    this.prevFrameMonsters.clear();
    this.prevFrameProjectiles.clear();
    this.totalBytesSent = 0;

    await new Promise<void>((resolve, reject) => {
      const wss = new WebSocketServer({
        host: this.config.host,
        port: this.config.port,
        // Hard transport ceiling prevents memory DoS; protocol parser enforces exact `maxMessageBytes`.
        maxPayload: Math.max(4096, this.config.maxMessageBytes * 4),
      });
      this.wss = wss;
      wss.once('listening', () => resolve());
      wss.once('error', (err) => reject(err));
      wss.on('connection', (ws) => this.handleConnection(ws));
    });

    this.scheduleNextTick(performance.now() + 1000 / this.config.tickHz);
    return this.address!;
  }

  /** Stops the simulation loop and closes all sockets cleanly. */
  async stop(): Promise<void> {
    this.running = false;
    if (this.tickTimer !== null) {
      clearTimeout(this.tickTimer);
      this.tickTimer = null;
    }
    for (const s of this.sessions) {
      try {
        s.ws.close(1001, 'server_shutdown');
      } catch {
        // ignore close errors during shutdown
      }
    }
    this.sessions.clear();
    this.sessionByPlayerId.clear();
    const wss = this.wss;
    this.wss = null;
    if (wss) {
      await new Promise<void>((resolve) => wss.close(() => resolve()));
    }
  }

  /** Returns tick timing percentiles (p50/p99/max) over the rolling ring buffer and outbound bytes/sec per player. */
  getMetrics(): ServerMetrics {
    const sorted = Array.from(this.tickDurationsRing.subarray(0, this.tickDurationsCount)).sort((a, b) => a - b);
    const nowMs = performance.now();
    const elapsedSec = this.startedAtMs > 0 ? Math.max(0.001, (nowMs - this.startedAtMs) / 1000) : 0;

    let rateSum = 0;
    let joinedCount = 0;
    for (const s of this.sessionByPlayerId.values()) {
      const dur = Math.max(0.001, (nowMs - s.joinedAtMs) / 1000);
      rateSum += s.bytesSent / dur;
      joinedCount++;
    }
    const avgBytesPerPlayerPerSec = joinedCount > 0 ? rateSum / joinedCount : 0;

    return {
      tickCount: this.world.tick,
      elapsedSec,
      tickP50Ms: percentile(sorted, 50),
      tickP99Ms: percentile(sorted, 99),
      tickMaxMs: sorted.length ? sorted[sorted.length - 1] : 0,
      activePlayers: this.sessionByPlayerId.size,
      activeMonsters: this.world.monsters.monsters.filter((m) => m.alive).length,
      totalBytesSent: this.totalBytesSent,
      avgBytesPerPlayerPerSec,
    };
  }

  // --------------------------------------------------------------------------- connection handling

  private handleConnection(ws: WebSocket): void {
    const nowMs = performance.now();
    const session: ClientSession = {
      ws,
      playerId: null,
      name: '',
      joinedAtMs: nowMs,
      lastInputSeq: -1,
      lastInputTicks: 0,
      pendingInputTickLog: [],
      highestAcceptedSeq: -1,
      lastHeldInput: null,
      inputQueue: [],
      tokens: this.config.maxInputBurst,
      lastRefillMs: nowMs,
      rateLimitedCount: 0,
      bytesSent: 0,
      messagesSent: 0,
      knownPlayerIds: new Set(),
      sentSelfName: false,
      lastSelfState: null,
      seenPlayers: new Map(),
      seenMonsters: new Map(),
      seenProjectiles: new Map(),
    };
    this.sessions.add(session);

    ws.on('message', (data: RawData, isBinary: boolean) => {
      if (isBinary) {
        this.sendError(session, 'invalid_message', 'Binary messages are not supported');
        return;
      }
      const raw = typeof data === 'string' ? data : data.toString('utf8');
      this.handleRawMessage(session, raw);
    });

    ws.on('close', () => {
      this.handleDisconnect(session);
    });

    ws.on('error', () => {
      this.handleDisconnect(session);
    });
  }

  private handleRawMessage(session: ClientSession, raw: string): void {
    const parsed = parseClientMessage(raw, this.config.maxMessageBytes);
    if (!parsed.ok) {
      this.sendError(session, parsed.code, parsed.error);
      return;
    }

    const msg = parsed.message;
    switch (msg.type) {
      case 'join': {
        if (session.playerId !== null) {
          this.sendError(session, 'already_joined', 'Session already joined');
          return;
        }
        if (this.sessionByPlayerId.size >= this.config.maxPlayers) {
          this.sendError(session, 'server_full', `Server reached maxPlayers (${this.config.maxPlayers})`);
          return;
        }
        const playerId = `p_${this.nextPlayerNum++}`;
        const name = msg.name ?? playerId;
        const player = this.world.addPlayer({
          id: playerId,
          initialProgress: { level: this.config.defaultPlayerLevel, exp: 0 },
        });
        const spawnPool = this.config.spawnPoints;
        const sp =
          spawnPool && spawnPool.length > 0
            ? spawnPool[this.spawnCursor++ % spawnPool.length]
            : this.config.defaultSpawn;
        player.respawn.x = sp.x;
        player.respawn.z = sp.z;
        player.respawn.yaw = sp.yaw;
        player.spawnAt(sp.x, sp.z, sp.yaw);

        session.playerId = playerId;
        session.name = name;
        session.joinedAtMs = performance.now();
        session.lastInputSeq = -1;
        session.lastInputTicks = 0;
        session.pendingInputTickLog.length = 0;
        session.highestAcceptedSeq = -1;
        session.lastHeldInput = null;
        session.inputQueue.length = 0;
        session.knownPlayerIds.clear();
        session.knownPlayerIds.add(playerId);
        session.sentSelfName = false;
        session.lastSelfState = null;
        session.seenPlayers.clear();
        session.seenMonsters.clear();
        session.seenProjectiles.clear();
        this.sessionByPlayerId.set(playerId, session);

        // Immediately send `joined` event to the new player
        this.sendToSession(session, {
          v: PROTOCOL_VERSION,
          type: 'event',
          tick: this.world.tick,
          events: [
            {
              kind: 'joined',
              playerId,
              name,
              seed: this.config.seed,
              tickHz: this.config.tickHz,
              snapshotHz: this.config.snapshotHz,
            },
          ],
        });

        this.pendingBroadcastEvents.push({
          kind: 'playerJoined',
          playerId,
          name,
          x: round3(player.x),
          y: round3(player.y),
          z: round3(player.z),
        });
        break;
      }
      case 'leave': {
        if (session.playerId === null) {
          this.sendError(session, 'not_joined', 'Not joined');
          return;
        }
        this.removeJoinedPlayer(session);
        try {
          session.ws.close(1000, 'client_left');
        } catch {
          // ignore
        }
        break;
      }
      case 'input': {
        if (session.playerId === null) {
          this.sendError(session, 'not_joined', 'Send join before input');
          return;
        }
        if (!this.consumeInputToken(session)) {
          session.rateLimitedCount++;
          this.sendError(session, 'rate_limited', 'Input rate limit exceeded');
          return;
        }
        if (msg.seq <= session.highestAcceptedSeq) {
          // Ignore stale or duplicate sequence numbers silently
          return;
        }
        session.highestAcceptedSeq = msg.seq;
        if (session.inputQueue.length >= this.config.maxInputQueue) {
          // Coalesce the oldest queued frame's one-shot presses into the surviving next frame
          // so burst traffic never loses dodge/attack/spell clicks and never speeds up the server.
          const dropped = session.inputQueue.shift()!;
          if (session.inputQueue.length > 0) {
            const next = session.inputQueue[0];
            session.inputQueue[0] = {
              seq: next.seq,
              input: mergeEdgeInputs(dropped.input, next.input, PROTOCOL_LIMITS.maxSpellActionsPerInput),
            };
          } else {
            session.inputQueue.push({
              seq: msg.seq,
              input: mergeEdgeInputs(dropped.input, msg.input, PROTOCOL_LIMITS.maxSpellActionsPerInput),
            });
            break;
          }
        }
        session.inputQueue.push({ seq: msg.seq, input: msg.input });
        break;
      }
    }
  }

  private consumeInputToken(session: ClientSession): boolean {
    const nowMs = performance.now();
    const dtSec = Math.max(0, (nowMs - session.lastRefillMs) / 1000);
    session.lastRefillMs = nowMs;
    session.tokens = Math.min(this.config.maxInputBurst, session.tokens + dtSec * this.config.maxInputsPerSecond);
    if (session.tokens < 1) return false;
    session.tokens -= 1;
    return true;
  }

  private handleDisconnect(session: ClientSession): void {
    this.sessions.delete(session);
    if (session.playerId !== null) {
      this.removeJoinedPlayer(session);
    }
  }

  private removeJoinedPlayer(session: ClientSession): void {
    const playerId = session.playerId;
    if (!playerId) return;
    session.playerId = null;
    session.inputQueue.length = 0;
    session.sentSelfName = false;
    session.lastSelfState = null;
    session.seenPlayers.clear();
    session.seenMonsters.clear();
    session.seenProjectiles.clear();
    this.sessionByPlayerId.delete(playerId);
    this.world.removePlayer(playerId);
    this.pendingBroadcastEvents.push({ kind: 'playerLeft', playerId });
  }

  // --------------------------------------------------------------------------- fixed 30 Hz loop

  private scheduleNextTick(targetMs: number): void {
    if (!this.running) return;
    const delay = Math.max(0, Math.round(targetMs - performance.now()));
    this.tickTimer = setTimeout(() => {
      if (!this.running) return;
      const lagMs = Math.max(0, performance.now() - targetMs);
      this.tickOnce(lagMs);
      const periodMs = 1000 / this.config.tickHz;
      const now = performance.now();
      // Catch up gently without spiraling if a tick ran slightly long
      const next = targetMs + periodMs < now - periodMs * 2 ? now + periodMs : targetMs + periodMs;
      this.scheduleNextTick(next);
    }, delay);
  }

  /** Runs exactly one fixed-dt authoritative simulation tick and emits events / 15 Hz snapshots. */
  tickOnce(scheduleLagMs = 0): void {
    const t0 = performance.now();
    const hook = this.onTickTiming;
    const bytesBefore = hook ? this.totalBytesSent : 0;

    // 1. Collect strictly ONE validated input per joined player per tick (server owns `dt = 1 / tickHz`)
    const inputs = new Map<string, InputFrame>();
    const sortedPlayerIds = [...this.sessionByPlayerId.keys()].sort();
    for (const pid of sortedPlayerIds) {
      const session = this.sessionByPlayerId.get(pid)!;
      const queued = session.inputQueue.shift();
      if (queued) {
        session.lastInputSeq = queued.seq;
        session.lastInputTicks = 1;
        const log = session.pendingInputTickLog;
        if (log.length > 0 && log[log.length - 1][0] === queued.seq) {
          log[log.length - 1][1] += 1;
        } else {
          log.push([queued.seq, 1]);
        }
        session.lastHeldInput = stripEdgeInputs(queued.input);
        inputs.set(pid, queued.input);
      } else {
        session.lastInputTicks += 1;
        const log = session.pendingInputTickLog;
        if (log.length > 0 && log[log.length - 1][0] === session.lastInputSeq) {
          log[log.length - 1][1] += 1;
        } else {
          log.push([session.lastInputSeq, 1]);
        }
        if (session.lastHeldInput) {
          inputs.set(pid, session.lastHeldInput);
        }
      }
    }
    const t1 = hook ? performance.now() : 0;

    // 2. Advance WorldSim at exact fixedDt (PvP disabled, no NPCs)
    const worldEvents = this.world.step(inputs, this.fixedDt, {
      night: false,
      simulateMonsters: this.config.simulateMonsters,
      pvpEnabled: false,
    });
    const t2 = hook ? performance.now() : 0;

    // 3. Process authoritative server-side side effects (EXP to killerId) and map events
    const tickEvents: ServerGameEvent[] = this.pendingBroadcastEvents.splice(0, this.pendingBroadcastEvents.length);
    this.translateWorldEvents(worldEvents, tickEvents);

    // 4. Send event batch (when non-empty)
    if (tickEvents.length > 0) {
      this.broadcastEvents(tickEvents);
    }
    const t3 = hook ? performance.now() : 0;

    // 5. Send snapshots at configured snapshotHz (15 Hz = every 2 ticks at 30 Hz)
    if (this.world.tick % this.snapshotEveryTicks === 0) {
      this.broadcastSnapshots();
    }

    const t4 = performance.now();
    const durMs = t4 - t0;
    this.tickDurationsRing[this.tickDurationsHead] = durMs;
    this.tickDurationsHead = (this.tickDurationsHead + 1) % this.tickDurationsRing.length;
    if (this.tickDurationsCount < this.tickDurationsRing.length) this.tickDurationsCount++;
    if (hook) {
      let aliveMonsters = 0;
      for (const m of this.world.monsters.monsters) {
        if (m.alive) aliveMonsters++;
      }
      hook({
        tick: this.world.tick,
        totalMs: durMs,
        inputsMs: t1 - t0,
        worldStepMs: t2 - t1,
        eventsMs: t3 - t2,
        snapshotsMs: t4 - t3,
        scheduleLagMs,
        activePlayers: this.sessionByPlayerId.size,
        activeMonsters: aliveMonsters,
        bytesSentDelta: this.totalBytesSent - bytesBefore,
      });
    }
  }

  // --------------------------------------------------------------------------- event translation

  private positionOfEntity(id: string): { x: number; y: number; z: number } {
    const m = this.world.monsters.getMonster(id);
    if (m) return { x: round3(m.x), y: round3(m.y), z: round3(m.z) };
    const p = this.world.getPlayer(id);
    if (p) return { x: round3(p.x), y: round3(p.y), z: round3(p.z) };
    return { x: 0, y: 0, z: 0 };
  }

  private translateWorldEvents(worldEvents: readonly WorldSimEvent[], out: ServerGameEvent[]): void {
    for (const we of worldEvents) {
      if (we.kind === 'player') {
        const ev = we.event;
        if (ev.type === 'attackSlash') {
          out.push({
            kind: 'attackSlash',
            playerId: we.playerId,
            attackIndex: ev.attackIndex,
            x: round3(ev.x),
            y: round3(ev.y),
            z: round3(ev.z),
            yaw: round3(ev.yaw),
            range: ev.range,
            arc: ev.arc,
            reaction: ev.reaction,
          });
        } else if (ev.type === 'attackHit') {
          const pos = this.positionOfEntity(ev.hit.targetId);
          out.push({
            kind: 'damage',
            attackerId: ev.hit.attackerId,
            targetId: ev.hit.targetId,
            amount: round3(we.damageResult?.damage ?? ev.hit.damage),
            isCrit: ev.hit.isCrit,
            blocked: ev.hit.blocked,
            killed: we.damageResult?.killed ?? false,
            isDot: false,
            x: pos.x,
            y: pos.y,
            z: pos.z,
          });
        } else if (ev.type === 'playerHit' || ev.type === 'playerBlocked') {
          const pos = this.positionOfEntity(we.playerId);
          out.push({
            kind: 'damage',
            attackerId: 'monster',
            targetId: we.playerId,
            amount: ev.type === 'playerHit' ? round3(ev.damage) : 0,
            isCrit: false,
            blocked: ev.type === 'playerBlocked',
            killed: ev.type === 'playerHit' ? ev.killed : false,
            isDot: false,
            element: ev.element,
            x: pos.x,
            y: pos.y,
            z: pos.z,
          });
        } else if (ev.type === 'playerDot') {
          const pos = this.positionOfEntity(we.playerId);
          out.push({
            kind: 'damage',
            attackerId: 'monster',
            targetId: we.playerId,
            amount: round3(ev.damage),
            isCrit: false,
            blocked: false,
            killed: ev.killed,
            isDot: true,
            element: ev.label,
            x: pos.x,
            y: pos.y,
            z: pos.z,
          });
        } else if (ev.type === 'playerDied') {
          out.push({ kind: 'playerDied', playerId: we.playerId, x: round3(ev.x), y: round3(ev.y), z: round3(ev.z) });
        } else if (ev.type === 'playerRespawned') {
          out.push({
            kind: 'playerRespawned',
            playerId: we.playerId,
            x: round3(ev.x),
            y: round3(ev.y),
            z: round3(ev.z),
            yaw: round3(ev.yaw),
          });
        }
      } else if (we.kind === 'spell') {
        const ev = we.event;
        if (ev.type === 'spellHit') {
          const pos = this.positionOfEntity(ev.targetId);
          out.push({
            kind: 'damage',
            attackerId: ev.attackerId,
            targetId: ev.targetId,
            amount: round3(we.damageResult?.damage ?? ev.damage),
            isCrit: ev.isCrit,
            blocked: ev.blocked,
            killed: we.damageResult?.killed ?? false,
            isDot: ev.mode === 'burn' || ev.mode === 'stream_tick',
            element: ev.element,
            x: pos.x,
            y: pos.y,
            z: pos.z,
          });
        } else if (ev.type === 'spellProjectileImpact') {
          out.push({
            kind: 'spellImpact',
            casterId: ev.casterId,
            spellId: ev.spell.id,
            x: round3(ev.x),
            y: round3(ev.y),
            z: round3(ev.z),
            splashRadius: ev.splashRadius,
            hitAny: ev.hitAny,
          });
        }
      } else if (we.kind === 'monster') {
        const ev = we.event;
        if (ev.type === 'monsterKilled') {
          out.push({
            kind: 'monsterKilled',
            monsterId: ev.monsterId,
            defId: ev.def.id,
            level: ev.level,
            x: round3(ev.x),
            y: round3(ev.y),
            z: round3(ev.z),
            killerId: ev.killerId,
            exp: ev.exp,
            loot: ev.loot,
          });
          // Server-authoritative EXP grant to killerId
          if (ev.killerId && ev.exp > 0) {
            const killer = this.world.getPlayer(ev.killerId);
            if (killer) {
              const reward = Math.max(1, Math.floor(ev.exp * expLevelModifier(killer.progress.level, ev.level)));
              const res = killer.gainExperience(reward);
              out.push({
                kind: 'expGained',
                playerId: killer.id,
                amount: reward,
                level: killer.progress.level,
                exp: killer.progress.exp,
                gainedLevels: res.gainedLevels,
              });
            }
          }
        } else if (ev.type === 'monsterSlashFx') {
          out.push({
            kind: 'monsterSlash',
            x: round3(ev.x),
            y: round3(ev.y),
            z: round3(ev.z),
            yaw: round3(ev.yaw),
            range: ev.range,
            arc: ev.arc,
            element: ev.element,
          });
        }
      }
    }
  }

  // --------------------------------------------------------------------------- serialization & broadcast

  private serializePlayer(p: PlayerSim, name: string): PlayerSnapshot {
    return {
      id: p.id,
      name,
      x: round2(p.x),
      y: round2(p.y),
      z: round2(p.z),
      yaw: round2(p.yaw),
      hp: round2(p.vitals.hp),
      maxHp: p.vitals.maxHp,
      mp: round2(p.caster.mana),
      maxMp: p.caster.maxMana,
      stamina: round2(p.stamina),
      level: p.progress.level,
      exp: p.progress.exp,
      alive: p.alive,
      action: p.currentAction,
      attackIdx: p.attackIdx,
      castingSlot: p.caster.castingSlot,
      castProgress: round2(p.caster.castProgress),
    };
  }

  private serializeMonster(m: MonsterState): MonsterSnapshot {
    return {
      id: m.id,
      defId: m.def.id,
      level: m.level,
      x: round2(m.x),
      y: round2(m.y),
      z: round2(m.z),
      yaw: round2(m.yaw),
      hp: round2(m.vitals.hp),
      maxHp: m.vitals.maxHp,
      alive: m.alive,
      aiState: m.aiState,
      aggro: m.aggro,
      split: m.split,
      summoned: m.summoned,
    };
  }

  private collectProjectiles(): ProjectileSnapshot[] {
    const out: ProjectileSnapshot[] = [];
    for (const p of this.world.spells.projectiles) {
      out.push({
        id: p.id,
        owner: 'spell',
        ownerId: p.casterId,
        kind: p.spell.id,
        element: p.spell.element,
        x: round2(p.state.x),
        y: round2(p.state.y ?? 0),
        z: round2(p.state.z),
      });
    }
    for (const p of this.world.monsters.projectiles) {
      out.push({
        id: p.id,
        owner: 'monster',
        ownerId: p.monsterId,
        kind: p.skill.id,
        element: p.skill.element,
        x: round2(p.x),
        y: round2(p.y),
        z: round2(p.z),
      });
    }
    return out;
  }

  private broadcastEvents(events: readonly ServerGameEvent[]): void {
    if (this.sessionByPlayerId.size === 0) return;

    // Rebuild live player position grid for spatial event filtering
    this.livePlayerPosGrid.clear();
    for (const pid of this.sessionByPlayerId.keys()) {
      const p = this.world.getPlayer(pid);
      if (p) this.livePlayerPosGrid.insert({ id: pid, x: p.x, z: p.z });
    }

    const perPlayer = new Map<string, ServerGameEvent[]>();
    const pushFor = (pid: string, ev: ServerGameEvent) => {
      if (!this.sessionByPlayerId.has(pid)) return;
      let list = perPlayer.get(pid);
      if (!list) {
        list = [];
        perPlayer.set(pid, list);
      }
      list.push(ev);
    };

    const radius = this.config.interestRadius;
    for (const ev of events) {
      switch (ev.kind) {
        case 'expGained':
          pushFor(ev.playerId, ev);
          break;
        case 'playerLeft':
          for (const [pid, session] of this.sessionByPlayerId) {
            if (session.knownPlayerIds.delete(ev.playerId)) {
              pushFor(pid, ev);
            }
          }
          break;
        case 'playerJoined': {
          const nearby = this.livePlayerPosGrid.queryRadius(ev.x, ev.z, radius);
          for (const p of nearby) {
            const s = this.sessionByPlayerId.get(p.id);
            if (s) s.knownPlayerIds.add(ev.playerId);
            pushFor(p.id, ev);
          }
          break;
        }
        case 'damage': {
          const sent = new Set<string>();
          for (const p of this.livePlayerPosGrid.queryRadius(ev.x, ev.z, radius)) {
            sent.add(p.id);
            pushFor(p.id, ev);
          }
          if (!sent.has(ev.attackerId)) pushFor(ev.attackerId, ev);
          if (!sent.has(ev.targetId)) pushFor(ev.targetId, ev);
          break;
        }
        case 'monsterKilled': {
          const sent = new Set<string>();
          for (const p of this.livePlayerPosGrid.queryRadius(ev.x, ev.z, radius)) {
            sent.add(p.id);
            pushFor(p.id, ev);
          }
          if (ev.killerId && !sent.has(ev.killerId)) pushFor(ev.killerId, ev);
          break;
        }
        case 'playerDied':
        case 'playerRespawned': {
          const sent = new Set<string>();
          for (const p of this.livePlayerPosGrid.queryRadius(ev.x, ev.z, radius)) {
            sent.add(p.id);
            pushFor(p.id, ev);
          }
          if (!sent.has(ev.playerId)) pushFor(ev.playerId, ev);
          break;
        }
        case 'attackSlash':
        case 'spellImpact':
        case 'monsterSlash': {
          for (const p of this.livePlayerPosGrid.queryRadius(ev.x, ev.z, radius)) {
            pushFor(p.id, ev);
          }
          break;
        }
        case 'joined':
        case 'error':
          break;
      }
    }

    for (const [pid, evs] of perPlayer) {
      const session = this.sessionByPlayerId.get(pid);
      if (!session || evs.length === 0) continue;
      const msg: EventMessage = {
        v: PROTOCOL_VERSION,
        type: 'event',
        tick: this.world.tick,
        events: evs,
      };
      this.sendToSession(session, msg);
    }
  }

  private broadcastSnapshots(): void {
    if (this.sessionByPlayerId.size === 0) return;

    const snapSeq = ++this.snapshotSeq;
    const nextPrevPlayers = new Map<string, PlayerSnapshot>();
    const nextPrevMonsters = new Map<string, MonsterSnapshot>();
    const nextPrevProjectiles = new Map<string, ProjectileSnapshot>();

    // Build per-entity snapshots and pre-serialize shared position-only deltas ONCE per frame (O(N)).
    this.playerGrid.clear();
    for (const [pid, session] of this.sessionByPlayerId) {
      const p = this.world.getPlayer(pid);
      if (!p) continue;
      const snap = this.serializePlayer(p, session.name);
      nextPrevPlayers.set(pid, snap);
      const prev = this.prevFramePlayers.get(pid);
      const posDeltaJson = prev
        ? buildPosDeltaJson(pid, snap.x, snap.y, snap.z, snap.yaw, prev.x, prev.y, prev.z, prev.yaw)
        : null;
      this.playerGrid.insert({
        id: pid,
        bucket: entityBucket(pid),
        snap,
        x: snap.x,
        z: snap.z,
        fullJson: null,
        posDeltaJson,
      });
    }

    this.monsterGrid.clear();
    for (const m of this.world.monsters.monsters) {
      const snap = this.serializeMonster(m);
      nextPrevMonsters.set(m.id, snap);
      const prev = this.prevFrameMonsters.get(m.id);
      const posDeltaJson = prev
        ? buildPosDeltaJson(m.id, snap.x, snap.y, snap.z, snap.yaw, prev.x, prev.y, prev.z, prev.yaw)
        : null;
      this.monsterGrid.insert({
        id: m.id,
        bucket: entityBucket(m.id),
        snap,
        x: snap.x,
        z: snap.z,
        fullJson: null,
        posDeltaJson,
      });
    }

    this.projectileGrid.clear();
    for (const proj of this.collectProjectiles()) {
      nextPrevProjectiles.set(proj.id, proj);
      const prev = this.prevFrameProjectiles.get(proj.id);
      const posDeltaJson = prev
        ? buildPosDeltaJson(proj.id, proj.x, proj.y, proj.z, null, prev.x, prev.y, prev.z, null)
        : null;
      this.projectileGrid.insert({
        id: proj.id,
        bucket: entityBucket(proj.id),
        snap: proj,
        x: proj.x,
        z: proj.z,
        fullJson: null,
        posDeltaJson,
      });
    }

    this.prevFramePlayers = nextPrevPlayers;
    this.prevFrameMonsters = nextPrevMonsters;
    this.prevFrameProjectiles = nextPrevProjectiles;

    const radius = this.config.interestRadius;
    const nearR2 = this.config.snapshotNearRadius * this.config.snapshotNearRadius;
    const midR2 = this.config.snapshotMidRadius * this.config.snapshotMidRadius;
    const serverTime = round3(this.world.now);
    const framePrefix = `{"v":${PROTOCOL_VERSION},"type":"snapshot","tick":${this.world.tick},"serverTime":${serverTime},`;

    const isTierDue = (d2: number, bucket: number): boolean => {
      if (d2 <= nearR2) return true;
      if (d2 <= midR2) return ((snapSeq + bucket) & 1) === 0;
      return ((snapSeq + bucket) & 3) === 0;
    };

    for (const [pid, session] of this.sessionByPlayerId) {
      const self = this.world.getPlayer(pid);
      if (!self) continue;
      const sx = self.x;
      const sz = self.z;

      const nearbyPlayers = this.playerGrid.queryRadius(sx, sz, radius);
      const nearbyMonsters = this.monsterGrid.queryRadius(sx, sz, radius);
      const nearbyProjectiles = this.projectileGrid.queryRadius(sx, sz, radius);

      // Update knownPlayerIds for `playerLeft` event scoping
      session.knownPlayerIds.clear();
      session.knownPlayerIds.add(pid);

      // --- 1. Self state (full on first snapshot, exact delta thereafter) ---
      const curSelfState = self.exportState();
      let selfPart = '';
      if (!session.lastSelfState) {
        selfPart = `,"selfState":${JSON.stringify(curSelfState)}`;
        if (!session.sentSelfName) {
          selfPart += `,"selfName":${JSON.stringify(session.name)}`;
          session.sentSelfName = true;
        }
      } else {
        const selfDelta = diffSelfState(session.lastSelfState, curSelfState);
        if (selfDelta) {
          selfPart = `,"selfStateDelta":${JSON.stringify(selfDelta)}`;
        }
      }
      session.lastSelfState = curSelfState;

      // --- 2. Remote players (static fields on enter/change, delta-only, distance-tiered) ---
      const playerJsonParts: string[] = [];
      const visitedPlayers = new Set<string>();
      for (let i = 0; i < nearbyPlayers.length; i++) {
        const fp = nearbyPlayers[i];
        if (fp.id === pid) continue; // self comes from selfState + selfName
        session.knownPlayerIds.add(fp.id);
        visitedPlayers.add(fp.id);
        const s = fp.snap;
        const prev = session.seenPlayers.get(fp.id);
        if (!prev) {
          if (fp.fullJson === null) fp.fullJson = JSON.stringify(s);
          playerJsonParts.push(fp.fullJson);
          session.seenPlayers.set(fp.id, {
            name: s.name,
            x: s.x,
            y: s.y,
            z: s.z,
            yaw: s.yaw,
            hp: s.hp,
            maxHp: s.maxHp,
            level: s.level,
            alive: s.alive,
            action: s.action,
            attackIdx: s.attackIdx,
            castingSlot: s.castingSlot,
            castProgress: s.castProgress,
            lastSnapSeq: snapSeq,
          });
          continue;
        }

        const stateChanged =
          s.hp !== prev.hp ||
          s.maxHp !== prev.maxHp ||
          s.alive !== prev.alive ||
          s.action !== prev.action ||
          s.attackIdx !== prev.attackIdx ||
          s.castingSlot !== prev.castingSlot ||
          s.castProgress !== prev.castProgress ||
          s.level !== prev.level ||
          s.name !== prev.name;
        const posChanged = s.x !== prev.x || s.y !== prev.y || s.z !== prev.z || s.yaw !== prev.yaw;
        if (!stateChanged && !posChanged) continue;

        const dx = s.x - sx;
        const dz = s.z - sz;
        const d2 = dx * dx + dz * dz;
        if (!stateChanged && !isTierDue(d2, fp.bucket)) continue;

        if (!stateChanged && prev.lastSnapSeq === snapSeq - 1 && fp.posDeltaJson !== null) {
          playerJsonParts.push(fp.posDeltaJson);
        } else {
          let parts = '';
          if (s.name !== prev.name) parts += `,"name":${JSON.stringify(s.name)}`;
          if (s.x !== prev.x) parts += `,"x":${s.x}`;
          if (s.y !== prev.y) parts += `,"y":${s.y}`;
          if (s.z !== prev.z) parts += `,"z":${s.z}`;
          if (s.yaw !== prev.yaw) parts += `,"yaw":${s.yaw}`;
          if (s.hp !== prev.hp) parts += `,"hp":${s.hp}`;
          if (s.maxHp !== prev.maxHp) parts += `,"maxHp":${s.maxHp}`;
          if (s.level !== prev.level) parts += `,"level":${s.level}`;
          if (s.alive !== prev.alive) parts += `,"alive":${s.alive}`;
          if (s.action !== prev.action) parts += `,"action":${JSON.stringify(s.action)}`;
          if (s.attackIdx !== prev.attackIdx) parts += `,"attackIdx":${s.attackIdx}`;
          if (s.castingSlot !== prev.castingSlot) parts += `,"castingSlot":${s.castingSlot}`;
          if (s.castProgress !== prev.castProgress) parts += `,"castProgress":${s.castProgress}`;
          if (parts.length > 0) playerJsonParts.push(`{"id":${JSON.stringify(fp.id)}${parts}}`);
        }

        prev.name = s.name;
        prev.x = s.x;
        prev.y = s.y;
        prev.z = s.z;
        prev.yaw = s.yaw;
        prev.hp = s.hp;
        prev.maxHp = s.maxHp;
        prev.level = s.level;
        prev.alive = s.alive;
        prev.action = s.action;
        prev.attackIdx = s.attackIdx;
        prev.castingSlot = s.castingSlot;
        prev.castProgress = s.castProgress;
        prev.lastSnapSeq = snapSeq;
      }

      const removedPlayers: string[] = [];
      for (const seenId of session.seenPlayers.keys()) {
        if (!visitedPlayers.has(seenId)) {
          session.seenPlayers.delete(seenId);
          removedPlayers.push(seenId);
        }
      }

      // --- 3. Monsters (static defId/level/maxHp/split/summoned on enter, delta-only, distance-tiered) ---
      const monsterJsonParts: string[] = [];
      const visitedMonsters = new Set<string>();
      for (let i = 0; i < nearbyMonsters.length; i++) {
        const fm = nearbyMonsters[i];
        visitedMonsters.add(fm.id);
        const s = fm.snap;
        const prev = session.seenMonsters.get(fm.id);
        if (!prev) {
          if (fm.fullJson === null) fm.fullJson = JSON.stringify(s);
          monsterJsonParts.push(fm.fullJson);
          session.seenMonsters.set(fm.id, {
            x: s.x,
            y: s.y,
            z: s.z,
            yaw: s.yaw,
            hp: s.hp,
            maxHp: s.maxHp,
            level: s.level,
            alive: s.alive,
            aiState: s.aiState,
            aggro: s.aggro,
            lastSnapSeq: snapSeq,
          });
          continue;
        }

        const stateChanged =
          s.hp !== prev.hp ||
          s.maxHp !== prev.maxHp ||
          s.alive !== prev.alive ||
          s.aiState !== prev.aiState ||
          s.aggro !== prev.aggro ||
          s.level !== prev.level;
        const posChanged = s.x !== prev.x || s.y !== prev.y || s.z !== prev.z || s.yaw !== prev.yaw;
        if (!stateChanged && !posChanged) continue;

        const dx = s.x - sx;
        const dz = s.z - sz;
        const d2 = dx * dx + dz * dz;
        if (!stateChanged && !isTierDue(d2, fm.bucket)) continue;

        if (!stateChanged && prev.lastSnapSeq === snapSeq - 1 && fm.posDeltaJson !== null) {
          monsterJsonParts.push(fm.posDeltaJson);
        } else {
          let parts = '';
          if (s.x !== prev.x) parts += `,"x":${s.x}`;
          if (s.y !== prev.y) parts += `,"y":${s.y}`;
          if (s.z !== prev.z) parts += `,"z":${s.z}`;
          if (s.yaw !== prev.yaw) parts += `,"yaw":${s.yaw}`;
          if (s.hp !== prev.hp) parts += `,"hp":${s.hp}`;
          if (s.maxHp !== prev.maxHp) parts += `,"maxHp":${s.maxHp}`;
          if (s.level !== prev.level) parts += `,"level":${s.level}`;
          if (s.alive !== prev.alive) parts += `,"alive":${s.alive}`;
          if (s.aiState !== prev.aiState) parts += `,"aiState":${JSON.stringify(s.aiState)}`;
          if (s.aggro !== prev.aggro) parts += `,"aggro":${s.aggro}`;
          if (parts.length > 0) monsterJsonParts.push(`{"id":${JSON.stringify(fm.id)}${parts}}`);
        }

        prev.x = s.x;
        prev.y = s.y;
        prev.z = s.z;
        prev.yaw = s.yaw;
        prev.hp = s.hp;
        prev.maxHp = s.maxHp;
        prev.level = s.level;
        prev.alive = s.alive;
        prev.aiState = s.aiState;
        prev.aggro = s.aggro;
        prev.lastSnapSeq = snapSeq;
      }

      const removedMonsters: string[] = [];
      for (const seenId of session.seenMonsters.keys()) {
        if (!visitedMonsters.has(seenId)) {
          session.seenMonsters.delete(seenId);
          removedMonsters.push(seenId);
        }
      }

      // --- 4. Projectiles (static owner/ownerId/kind/element on enter, {id,x,y,z} delta, distance-tiered) ---
      const projJsonParts: string[] = [];
      const visitedProjs = new Set<string>();
      for (let i = 0; i < nearbyProjectiles.length; i++) {
        const fpr = nearbyProjectiles[i];
        visitedProjs.add(fpr.id);
        const s = fpr.snap;
        const prev = session.seenProjectiles.get(fpr.id);
        if (!prev) {
          if (fpr.fullJson === null) fpr.fullJson = JSON.stringify(s);
          projJsonParts.push(fpr.fullJson);
          session.seenProjectiles.set(fpr.id, { x: s.x, y: s.y, z: s.z, lastSnapSeq: snapSeq });
          continue;
        }

        const posChanged = s.x !== prev.x || s.y !== prev.y || s.z !== prev.z;
        if (!posChanged) continue;

        const dx = s.x - sx;
        const dz = s.z - sz;
        const d2 = dx * dx + dz * dz;
        if (!isTierDue(d2, fpr.bucket)) continue;

        if (prev.lastSnapSeq === snapSeq - 1 && fpr.posDeltaJson !== null) {
          projJsonParts.push(fpr.posDeltaJson);
        } else {
          const delta = buildPosDeltaJson(fpr.id, s.x, s.y, s.z, null, prev.x, prev.y, prev.z, null);
          if (delta) projJsonParts.push(delta);
        }

        prev.x = s.x;
        prev.y = s.y;
        prev.z = s.z;
        prev.lastSnapSeq = snapSeq;
      }

      const removedProjectiles: string[] = [];
      for (const seenId of session.seenProjectiles.keys()) {
        if (!visitedProjs.has(seenId)) {
          session.seenProjectiles.delete(seenId);
          removedProjectiles.push(seenId);
        }
      }

      // --- 5. Assemble minimal v3 JSON frame ---
      const inputTickLog: InputTickEntry[] = session.pendingInputTickLog.splice(0, session.pendingInputTickLog.length);
      let payload =
        `${framePrefix}"lastInputSeq":${session.lastInputSeq},"lastInputTicks":${session.lastInputTicks}` +
        (inputTickLog.length > 0 ? `,"inputTickLog":${JSON.stringify(inputTickLog)}` : '') +
        `,"selfId":${JSON.stringify(pid)}${selfPart}`;
      if (playerJsonParts.length > 0) payload += `,"players":[${playerJsonParts.join(',')}]`;
      if (monsterJsonParts.length > 0) payload += `,"monsters":[${monsterJsonParts.join(',')}]`;
      if (projJsonParts.length > 0) payload += `,"projectiles":[${projJsonParts.join(',')}]`;
      if (removedPlayers.length > 0) payload += `,"removedPlayers":${JSON.stringify(removedPlayers)}`;
      if (removedMonsters.length > 0) payload += `,"removedMonsters":${JSON.stringify(removedMonsters)}`;
      if (removedProjectiles.length > 0) payload += `,"removedProjectiles":${JSON.stringify(removedProjectiles)}`;
      payload += '}';

      this.sendRawToSession(session, payload);
    }
  }

  private sendError(session: ClientSession, code: ProtocolErrorCode, message: string): void {
    this.sendToSession(session, {
      v: PROTOCOL_VERSION,
      type: 'event',
      tick: this.world.tick,
      events: [{ kind: 'error', code, message }],
    });
  }

  private sendToSession(session: ClientSession, msg: ServerMessage): void {
    this.sendRawToSession(session, serializeMessage(msg));
  }

  private sendRawToSession(session: ClientSession, payload: string): void {
    if (session.ws.readyState !== WebSocket.OPEN) return;
    const bytes = Buffer.byteLength(payload, 'utf8');
    session.bytesSent += bytes;
    session.messagesSent++;
    this.totalBytesSent += bytes;
    session.ws.send(payload);
  }
}
