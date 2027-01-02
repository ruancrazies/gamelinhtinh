/**
 * Authoritative game server for one shard (`apps/server/src/gameServer.ts`).
 *
 * Runs `WorldSim` at `config.tickHz` with a fixed server-controlled `dt` and sends delta snapshots at
 * `config.snapshotHz`. Clients only ever send inputs and requests, validated by `@shared/protocol`;
 * the server decides every outcome. There are no debug or cheat commands.
 *
 * A player is an entry in `players`, a connection is a `ClientSession`. An entry can outlive its connection
 * (reconnect grace, no combat logging) and be picked up again by a new one.
 */
import { createServer, type IncomingMessage, type RequestListener, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocket, WebSocketServer, type RawData } from 'ws';
import { isNightAt } from '@shared/dayCycle';
import type { BossChest } from '@shared/bossArena';
import type { LootRoll } from '@shared/gameData';
import { expLevelModifier } from '@shared/leveling';
import { crowding, type RoadMemory } from '@shared/livingWorld/memory';
import { DEFAULT_MONSTER_SPAWN_CONFIG } from '@shared/monsterSim';
import { roadTalk, type LiveEvent } from '@shared/quests/worldWork';
import { round3 } from '@shared/numbers';
import { mergeEdgeInputs, stripEdgeInputs, type InputFrame } from '@shared/playerSim';
import {
  parseClientMessage,
  PROTOCOL_LIMITS,
  PROTOCOL_VERSION,
  serializeMessage,
  type ClientAction,
  type JoinMessage,
  type NpcTopic,
  type ProtocolErrorCode,
  type ServerGameEvent,
  type ServerMessage,
  type ServerPlayerEvent,
} from '@shared/protocol';
import { toSpellFx } from '@shared/spellFx';
import { DOT_HIT_MODES } from '@shared/spellSim';
import { getWalkableSurfaceHeight } from '@shared/terrainMath';
import type { HorizontalResolver } from '@shared/walkPhysics';
import { worldTime } from '@shared/worldClock';
import { WorldSim, type WorldSimEvent, type WorldStepOptions } from '@shared/worldSim';
import { createServerConfig, type ServerConfig } from './config.ts';
import { StoreError, type CharacterState, type GameStore } from './db/gameStore.ts';
import type { ShardDirectory } from './db/shardDirectory.ts';
import type { QuestStore } from './db/questStore.ts';
import type { TuningStore } from './db/tuningStore.ts';
import type { WriterStore } from './db/writerStore.ts';
import type { WorldStore } from './db/worldStore.ts';
import type { PlayerEntry } from './host.ts';
import { clientIp, isOriginAllowed, RateLimit } from './netGuard.ts';
import { SparseInterestGrid } from './interestGrid.ts';
import { InventoryManager } from './inventory.ts';
import { errorText, log } from './log.ts';
import { PersistQueue } from './persistQueue.ts';
import { PvpManager } from './pvp.ts';
import { QuestManager, type QuestHost } from './quests.ts';
import { pickLooter, splitKill } from './rewards.ts';
import { SnapshotBroadcaster, ViewState } from './snapshots.ts';
import { ChatManager, PartyManager } from './social.ts';
import { TravelManager, type Departure, type TravelHost } from './travel.ts';
import { WorldEventManager, type WorldEventHost } from './worldEvents.ts';

interface QueuedInput {
  readonly seq: number;
  readonly input: InputFrame;
}

interface ClientSession {
  readonly ws: WebSocket;
  readonly ip: string;
  readonly connectedAtMs: number;
  playerId: string | null;
  joining: boolean;
  /** The character is on its way to another shard; anything still arriving is ignored. */
  leaving: boolean;
  joinedAtMs: number;
  view: ViewState;
  highestAcceptedSeq: number;
  lastHeldInput: InputFrame | null;
  readonly inputQueue: QueuedInput[];
  readonly inputLimit: RateLimit;
  readonly actionLimit: RateLimit;
  /** Rejected messages in the current 10 s window. */
  violations: number;
  violationsSinceMs: number;
  /** Smoothed round trip measured with WebSocket pings (ms); null until the first pong. */
  rttMs: number | null;
  /** When the outstanding ping was sent; 0 when none is. */
  pingSentAtMs: number;
  bytesSent: number;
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

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

class JoinRefused extends Error {
  constructor(
    readonly code: ProtocolErrorCode,
    message: string,
  ) {
    super(message);
  }
}

const TICK_METRICS_RING_CAPACITY = 1800; // 60s rolling window at 30 Hz (bounded memory)
const PING_INTERVAL_MS = 2000;
/** A client this far behind on reading is cut off instead of growing the server's memory. */
const MAX_BUFFERED_BYTES = 4 * 1024 * 1024;

export interface GameServerDeps {
  /** Durable storage; without it everyone is a guest and nothing is kept. */
  readonly store?: GameStore | null;
  /** Quests, gold and NPC trade; without it nobody hands out work. */
  readonly questStore?: QuestStore | null;
  readonly tuningStore?: TuningStore | null;
  readonly writerStore?: WriterStore | null;
  /** Story NPCs and world events; none happen without it. */
  readonly worldStore?: WorldStore | null;
  /** Knows the other shards; without it nobody leaves this one. */
  readonly directory?: ShardDirectory | null;
  /** Handles plain HTTP requests on the same port (accounts, health, metrics). */
  readonly http?: RequestListener;
}

export class GameServer implements WorldEventHost, TravelHost, QuestHost {
  readonly config: ServerConfig;
  readonly world: WorldSim;
  readonly players = new Map<string, PlayerEntry>();
  readonly store: GameStore | null;
  readonly queue = new PersistQueue();
  readonly parties: PartyManager;
  readonly chat: ChatManager;
  readonly pvp: PvpManager;
  readonly inventory: InventoryManager;
  readonly quests: QuestManager | null;
  readonly worldEvents: WorldEventManager | null;
  readonly travel: TravelManager;
  /** Optional per-tick timing hook for load profiling (null by default). */
  onTickTiming: ((sample: TickTimingSample) => void) | null = null;

  private http: HttpServer | null = null;
  private readonly httpHandler: RequestListener | null;
  private wss: WebSocketServer | null = null;
  private tickTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private running = false;
  private nextPlayerNum = 1;
  private spawnCursor = 0;
  private readonly sessions = new Set<ClientSession>();
  private readonly sessionByPlayerId = new Map<string, ClientSession>();
  private readonly entryByCharacter = new Map<string, PlayerEntry>();
  private readonly connectionsByIp = new Map<string, number>();
  private readonly snapshots: SnapshotBroadcaster;
  private readonly fixedDt: number;
  private readonly stepOptions: WorldStepOptions;
  private readonly tickDurationsRing = new Float64Array(TICK_METRICS_RING_CAPACITY);
  private tickDurationsHead = 0;
  private tickDurationsCount = 0;
  private readonly pendingBroadcastEvents: ServerGameEvent[] = [];
  private readonly outbox = new Map<string, ServerGameEvent[]>();
  private readonly livePlayerPosGrid: SparseInterestGrid<{ readonly id: string; readonly x: number; readonly z: number }>;
  private startedAtMs = 0;
  private lastTickAtMs = 0;
  private totalBytesSent = 0;

  constructor(colliders: HorizontalResolver | null, configOverrides: Partial<ServerConfig> = {}, private readonly deps: GameServerDeps = {}) {
    this.config = createServerConfig(configOverrides);
    this.store = deps.store ?? null;
    this.httpHandler = deps.http ?? null;
    this.fixedDt = 1 / this.config.tickHz;
    this.livePlayerPosGrid = new SparseInterestGrid(this.config.interestCellSize);
    const maxAlivePerPlayer =
      this.config.monsterSpawnConfig?.maxAlivePerPlayer ?? DEFAULT_MONSTER_SPAWN_CONFIG.maxAlivePerPlayer;
    const maxAliveGlobal =
      this.config.monsterSpawnConfig?.maxAliveGlobal ?? maxAlivePerPlayer * this.config.maxPlayers;
    this.world = new WorldSim({
      seed: this.config.seed,
      colliders,
      fixedDt: this.fixedDt,
      monsterOptions: {
        spawnConfig: {
          ...this.config.monsterSpawnConfig,
          maxAlivePerPlayer,
          maxAliveGlobal,
        },
        crowding: (region) => (this.quests ? crowding(this.quests.pressure(region)) : 1),
      },
    });
    const worldEvents = deps.worldStore && this.config.worldEvents ? new WorldEventManager(this, deps.worldStore, this.queue, colliders) : null;
    this.worldEvents = worldEvents;
    const snapshotEveryTicks = Math.max(1, Math.round(this.config.tickHz / this.config.snapshotHz));
    this.snapshots = new SnapshotBroadcaster(this.world, this.config, snapshotEveryTicks, worldEvents ? () => worldEvents.snapshots() : undefined);
    this.parties = new PartyManager(this);
    this.chat = new ChatManager(this, this.parties);
    this.pvp = new PvpManager(this, this.parties);
    this.inventory = new InventoryManager(this, this.store, this.queue);
    this.quests = deps.questStore && deps.tuningStore && deps.writerStore ? new QuestManager(this, deps.questStore, this.inventory, this.queue, deps.tuningStore, deps.writerStore) : null;
    this.travel = new TravelManager(this, this.store, deps.directory ?? null, this.queue);
    this.stepOptions = {
      night: false,
      simulateMonsters: this.config.simulateMonsters,
      pvpEnabled: this.config.pvp ? this.pvp.mayFight : false,
      isLethal: this.pvp.isLethal,
      hitGraceTicks: (playerId) => this.hitGraceTicks(playerId),
      applyExternalHit: (id, damage, reaction, _dx, _dz, _knockback, _now, attackerId) => worldEvents?.hit(id, damage, reaction, attackerId) ?? null,
      applyExternalDot: (id, damage, _now, attackerId) => worldEvents?.hit(id, damage, null, attackerId) ?? null,
    };
  }

  get address(): { host: string; port: number } | null {
    const addr = this.http?.address();
    if (!addr || typeof addr === 'string') return null;
    return { host: (addr as AddressInfo).address, port: (addr as AddressInfo).port };
  }

  /** Characters in the world, including the ones waiting for a reconnect. */
  get playerCount(): number {
    return this.players.size;
  }

  /** False when the simulation loop has stalled or stopped. */
  get healthy(): boolean {
    return this.running && performance.now() - this.lastTickAtMs < 5000;
  }

  /** Starts the HTTP + WebSocket listener and the authoritative simulation loop. */
  async start(): Promise<{ host: string; port: number }> {
    if (this.running) {
      const addr = this.address;
      if (addr) return addr;
    }
    await this.inventory.loadSacks();
    await this.quests?.start();
    this.running = true;
    this.startedAtMs = this.lastTickAtMs = performance.now();
    this.tickDurationsHead = 0;
    this.tickDurationsCount = 0;
    this.totalBytesSent = 0;

    const http = createServer(
      { requestTimeout: 15_000, headersTimeout: 10_000 },
      this.httpHandler ?? ((_req, res) => void res.writeHead(404).end()),
    );
    this.http = http;
    const wss = new WebSocketServer({
      server: http,
      // Hard transport ceiling prevents memory DoS; protocol parser enforces exact `maxMessageBytes`.
      maxPayload: Math.max(4096, this.config.maxMessageBytes * 4),
      verifyClient: ({ req, origin }: { req: IncomingMessage; origin: string }) => this.mayConnect(req, origin),
    });
    this.wss = wss;
    wss.on('connection', (ws, req) => this.handleConnection(ws, req));
    await new Promise<void>((resolve, reject) => {
      http.once('listening', () => resolve());
      wss.once('error', (err) => reject(err));
      http.listen(this.config.port, this.config.host);
    });
    wss.on('error', (err) => log('error', 'listener error', { error: errorText(err) }));

    this.pingTimer = setInterval(() => this.pingClients(), PING_INTERVAL_MS);
    this.scheduleNextTick(performance.now() + 1000 / this.config.tickHz);
    return this.address!;
  }

  /** Stops the loop, stores every character, then closes all sockets. Safe to call twice. */
  async stop(): Promise<void> {
    this.running = false;
    if (this.tickTimer !== null) clearTimeout(this.tickTimer);
    if (this.pingTimer !== null) clearInterval(this.pingTimer);
    this.tickTimer = this.pingTimer = null;
    this.worldEvents?.stop();
    this.quests?.stop();
    for (const entry of [...this.players.values()]) this.removePlayer(entry);
    for (const s of this.sessions) {
      try {
        s.ws.close(1001, 'server_shutdown');
      } catch {
        // ignore close errors during shutdown
      }
    }
    await this.queue.drain();
    // Joins that were still waiting for the database may have added someone meanwhile.
    for (const entry of [...this.players.values()]) this.removePlayer(entry);
    await this.queue.drain();
    this.sessions.clear();
    this.sessionByPlayerId.clear();
    const { wss, http } = this;
    this.wss = null;
    this.http = null;
    if (wss) await new Promise<void>((resolve) => wss.close(() => resolve()));
    if (http) {
      http.closeAllConnections();
      await new Promise<void>((resolve) => http.close(() => resolve()));
    }
  }

  /** Dies like a killed process: nothing is saved. Tests use it to check what a crash can lose. */
  async crash(): Promise<void> {
    this.worldEvents?.crash();
    for (const entry of [...this.players.values()]) this.dropEntry(entry);
    await this.stop();
  }

  /** Returns tick timing percentiles (p50/p99/max) over the rolling ring buffer and outbound bytes/sec per player. */
  getMetrics(): ServerMetrics {
    const sorted = Array.from(this.tickDurationsRing.subarray(0, this.tickDurationsCount)).sort((a, b) => a - b);
    const nowMs = performance.now();
    const elapsedSec = this.startedAtMs > 0 ? Math.max(0.001, (nowMs - this.startedAtMs) / 1000) : 0;

    let rateSum = 0;
    for (const s of this.sessionByPlayerId.values()) {
      rateSum += s.bytesSent / Math.max(0.001, (nowMs - s.joinedAtMs) / 1000);
    }
    const joinedCount = this.sessionByPlayerId.size;

    return {
      tickCount: this.world.tick,
      elapsedSec,
      tickP50Ms: percentile(sorted, 50),
      tickP99Ms: percentile(sorted, 99),
      tickMaxMs: sorted.length ? sorted[sorted.length - 1] : 0,
      activePlayers: joinedCount,
      activeMonsters: this.world.monsters.monsters.filter((m) => m.alive).length,
      totalBytesSent: this.totalBytesSent,
      avgBytesPerPlayerPerSec: joinedCount > 0 ? rateSum / joinedCount : 0,
    };
  }

  // --------------------------------------------------------------------------- connection handling

  private mayConnect(req: IncomingMessage, origin: string | undefined): boolean {
    if (!isOriginAllowed(origin, this.config.allowedOrigins)) return false;
    const limit = this.config.maxConnectionsPerIp;
    return limit <= 0 || (this.connectionsByIp.get(clientIp(req, this.config.trustProxy)) ?? 0) < limit;
  }

  private handleConnection(ws: WebSocket, req: IncomingMessage): void {
    const nowMs = performance.now();
    const cfg = this.config;
    const session: ClientSession = {
      ws,
      ip: clientIp(req, cfg.trustProxy),
      connectedAtMs: nowMs,
      playerId: null,
      joining: false,
      leaving: false,
      joinedAtMs: nowMs,
      view: new ViewState(),
      highestAcceptedSeq: -1,
      lastHeldInput: null,
      inputQueue: [],
      inputLimit: new RateLimit(cfg.maxInputsPerSecond, cfg.maxInputBurst),
      actionLimit: new RateLimit(cfg.maxActionsPerSecond, cfg.maxActionBurst),
      violations: 0,
      violationsSinceMs: nowMs,
      rttMs: null,
      pingSentAtMs: nowMs,
      bytesSent: 0,
    };
    this.sessions.add(session);
    this.connectionsByIp.set(session.ip, (this.connectionsByIp.get(session.ip) ?? 0) + 1);

    ws.on('message', (data: RawData, isBinary: boolean) => {
      if (isBinary) {
        this.reject(session, 'invalid_message', 'Binary messages are not supported');
        return;
      }
      this.handleRawMessage(session, data.toString('utf8'));
    });
    ws.on('pong', () => {
      if (session.pingSentAtMs === 0) return;
      const sample = performance.now() - session.pingSentAtMs;
      session.pingSentAtMs = 0;
      session.rttMs = session.rttMs === null ? sample : session.rttMs * 0.8 + sample * 0.2;
    });
    ws.on('close', () => this.handleDisconnect(session));
    ws.on('error', () => ws.terminate());
    ws.ping();
  }

  private handleDisconnect(session: ClientSession): void {
    if (!this.sessions.delete(session)) return;
    const left = (this.connectionsByIp.get(session.ip) ?? 1) - 1;
    if (left > 0) this.connectionsByIp.set(session.ip, left);
    else this.connectionsByIp.delete(session.ip);
    this.detach(session);
  }

  private pingClients(): void {
    const nowMs = performance.now();
    for (const s of this.sessions) {
      if (s.playerId === null && !s.joining && !s.leaving && nowMs - s.connectedAtMs > this.config.joinTimeoutSeconds * 1000) {
        s.ws.close(1008, 'join_timeout');
      } else if (s.pingSentAtMs !== 0 && nowMs - s.pingSentAtMs > 30_000) {
        s.ws.terminate();
      } else if (s.pingSentAtMs === 0 && s.ws.readyState === WebSocket.OPEN) {
        s.pingSentAtMs = nowMs;
        s.ws.ping();
      }
    }
  }

  /** Reports a refused message; a connection that keeps sending them is closed. */
  private reject(session: ClientSession, code: ProtocolErrorCode, message: string): void {
    const nowMs = performance.now();
    if (nowMs - session.violationsSinceMs > 10_000) {
      session.violations = 0;
      session.violationsSinceMs = nowMs;
    }
    session.violations++;
    if (session.violations < this.config.maxViolations) {
      this.sendError(session, code, message);
    } else if (session.violations === this.config.maxViolations) {
      log('warn', 'connection closed for abuse', { ip: session.ip, playerId: session.playerId, last: code });
      session.ws.close(1008, 'too_many_violations');
    }
  }

  private handleRawMessage(session: ClientSession, raw: string): void {
    if (session.leaving) return;
    const parsed = parseClientMessage(raw, this.config.maxMessageBytes);
    if (!parsed.ok) {
      this.reject(session, parsed.code, parsed.error);
      return;
    }

    const msg = parsed.message;
    if (msg.type === 'join') {
      if (session.playerId !== null || session.joining) {
        this.reject(session, 'already_joined', 'Session already joined');
      } else {
        this.join(session, msg);
      }
      return;
    }
    const entry = session.playerId === null ? undefined : this.players.get(session.playerId);
    if (!entry) {
      this.reject(session, 'not_joined', 'Send join first');
      return;
    }
    switch (msg.type) {
      case 'leave': {
        // Leaving mid-fight is the same as pulling the plug: the character stays for a while.
        this.detach(session);
        if (!this.pvp.inPvp(entry.id) && this.players.get(entry.id) === entry) this.removePlayer(entry);
        session.ws.close(1000, 'client_left');
        break;
      }
      case 'action': {
        if (!session.actionLimit.take()) {
          this.reject(session, 'rate_limited', 'Bạn đang thao tác quá nhanh');
          return;
        }
        const problem = this.act(entry, msg.action);
        if (problem) this.sendError(session, 'action_failed', problem);
        break;
      }
      case 'input': {
        if (!session.inputLimit.take()) {
          this.reject(session, 'rate_limited', 'Input rate limit exceeded');
          return;
        }
        // Stale or duplicate sequence numbers are ignored silently.
        if (msg.seq <= session.highestAcceptedSeq) return;
        session.highestAcceptedSeq = msg.seq;
        const queue = session.inputQueue;
        let input = msg.input;
        if (queue.length >= this.config.maxInputQueue) {
          // Coalesce the oldest queued frame's one-shot presses into the surviving next frame
          // so burst traffic never loses dodge/attack/spell clicks and never speeds up the server.
          const dropped = queue.shift()!;
          if (queue.length > 0) {
            queue[0] = {
              seq: queue[0].seq,
              input: mergeEdgeInputs(dropped.input, queue[0].input, PROTOCOL_LIMITS.maxSpellActionsPerInput),
            };
          } else {
            input = mergeEdgeInputs(dropped.input, input, PROTOCOL_LIMITS.maxSpellActionsPerInput);
          }
        }
        queue.push({ seq: msg.seq, input });
        break;
      }
    }
  }

  /** Carries out a player's request. Returns the reason to show them when it is refused. */
  private act(entry: PlayerEntry, a: ClientAction): string | null {
    switch (a.kind) {
      case 'setLoadout':
        if (!entry.sim.canChangeLoadout) return 'Chỉ đổi phép được khi đã ngoài giao tranh';
        entry.sim.caster.setLoadout(a.spells);
        return null;
      case 'openChest':
        return this.openChest(entry, a.chestId);
      case 'pickup':
        return this.inventory.pickUp(entry, a.sackId);
      case 'moveItems':
        return this.inventory.move(entry, a.itemIds, a.to);
      case 'chat':
        return this.chat.say(entry, a.channel, a.text);
      case 'partyInvite':
        return this.parties.invite(entry, a.targetId);
      case 'partyAnswer':
        return this.parties.answer(entry, a.fromId, a.accept);
      case 'partyKick':
        return this.parties.kick(entry, a.targetId);
      case 'partyLeave':
        this.parties.leave(entry.id);
        return null;
      case 'duelRequest':
        return this.config.pvp ? this.pvp.request(entry, a.targetId, a.team) : 'Máy chủ này tắt PvP';
      case 'duelAnswer':
        return this.pvp.answer(entry, a.fromId, a.accept);
      case 'duelForfeit':
        this.pvp.knockOut(entry.id, 'forfeit');
        return null;
      case 'tradeRequest':
        return this.inventory.requestTrade(entry, a.targetId);
      case 'tradeAnswer':
        return this.inventory.answerTrade(entry, a.fromId, a.accept);
      case 'tradeOffer':
        return this.inventory.offer(entry, a.itemIds);
      case 'tradeConfirm':
        return this.inventory.confirmTrade(entry, a.revision);
      case 'tradeCancel':
        this.inventory.cancelTrade(entry.id, 'Giao dịch bị hủy');
        return null;
      case 'npcTalk':
        return this.talkToNpc(entry, a.npcId, a.topic);
      case 'folkTalk':
        return this.quests ? this.quests.talkToFolk(entry, a.npcId) : 'Không có ai ở đây';
      case 'ferry':
        return this.travel.ferry(entry);
      case 'questAsk':
      case 'questAccept':
      case 'questAbandon':
      case 'questDecline':
      case 'questTurnIn':
      case 'marketAsk':
      case 'marketDeal':
        return this.quests ? this.askGiver(this.quests, entry, a) : 'Không có ai ở đây';
    }
  }

  private talkToNpc(entry: PlayerEntry, npcId: string, topic: NpcTopic): string | null {
    const refused = this.worldEvents ? this.worldEvents.talk(entry, npcId, topic) : 'Không có ai ở đây';
    const found = this.worldEvents?.find(npcId);
    // A captive has other worries, and a gang asks no favours.
    if (!refused && found && topic === 'news' && found.npc.side === 'convoy' && found.event.sim.state.kind === 'convoy') {
      this.quests?.onMoment(entry, { kind: 'convoy', travellerId: found.event.sim.state.travellerId! });
    }
    return refused;
  }

  onRescue(entry: PlayerEntry, travellerId: string): void {
    this.quests?.onMoment(entry, { kind: 'rescue', travellerId });
  }

  onEventEnded(eventId: string, travellerId: string | null): void {
    this.quests?.onEventEnded(eventId, travellerId);
  }

  rumours(): readonly string[] {
    return this.worldEvents ? [...this.worldEvents.rumours(), ...roadTalk(this.worldEvents.roads())] : [];
  }

  liveEvents(): readonly LiveEvent[] {
    return this.worldEvents?.live() ?? [];
  }

  roads(): readonly RoadMemory[] {
    return this.worldEvents?.roads() ?? [];
  }

  async exposeCamp(found: { gangId: string; road: string; at: number }, spot: { x: number; z: number }): Promise<boolean> {
    return (await this.worldEvents?.exposeCamp(found, spot)) ?? false;
  }

  private askGiver(quests: QuestManager, entry: PlayerEntry, a: Extract<ClientAction, { kind: `quest${string}` | `market${string}` }>): string | null {
    switch (a.kind) {
      case 'questAsk':
        return quests.ask(entry, a.giverId);
      case 'questAccept':
        return quests.accept(entry, a.questId);
      case 'questAbandon':
        return quests.abandon(entry, a.questId);
      case 'questDecline':
        return quests.decline(entry, a.questId);
      case 'questTurnIn':
        return quests.turnIn(entry, a.questId);
      case 'marketAsk':
        return quests.market(entry, a.giverId);
      case 'marketDeal':
        return quests.deal(entry, a.giverId, a.side, { item: a.item, count: a.count }, a.total);
    }
  }

  // --------------------------------------------------------------------------- joining and leaving

  private join(session: ClientSession, msg: JoinMessage): void {
    if (msg.token === undefined) {
      if (!this.config.allowGuests) {
        this.reject(session, 'auth_required', 'Cần đăng nhập');
      } else if (this.players.size >= this.config.maxPlayers) {
        this.reject(session, 'server_full', `Server reached maxPlayers (${this.config.maxPlayers})`);
      } else {
        const id = `p_${this.nextPlayerNum++}`;
        this.attach(session, this.addPlayer(id, msg.name ?? id, null));
      }
      return;
    }
    const { store } = this;
    const { token, characterId } = msg;
    if (!store || !characterId) {
      this.reject(session, 'auth_failed', store ? 'Thiếu nhân vật' : 'Máy chủ này không lưu nhân vật');
      return;
    }
    session.joining = true;
    this.enter(store, token, characterId)
      .then((entry) => {
        session.joining = false;
        if (this.players.get(entry.id) !== entry) this.reject(session, 'server_error', 'Hãy thử vào lại');
        else if (this.sessions.has(session)) this.attach(session, entry);
        // The player hung up while the character was loading.
        else if (!this.sessionByPlayerId.has(entry.id) && entry.lingerUntil === Infinity) this.goOffline(entry);
      })
      .catch((err: unknown) => {
        session.joining = false;
        if (err instanceof JoinRefused) this.reject(session, err.code, err.message);
        else if (err instanceof StoreError && err.code === 'character_busy') {
          this.reject(session, 'character_busy', 'Nhân vật đang ở khu khác, thử lại sau ít giây');
        } else if (err instanceof StoreError) this.reject(session, 'auth_failed', 'Không tìm thấy nhân vật');
        else {
          log('error', 'join failed', { characterId, error: errorText(err) });
          this.reject(session, 'server_error', 'Máy chủ dữ liệu đang gặp sự cố, thử lại sau');
        }
      });
  }

  /** Finds the character in the world, or claims it from the database and spawns it. */
  private async enter(store: GameStore, token: string, characterId: string): Promise<PlayerEntry> {
    const accountId = await store.authenticate(token);
    if (!accountId) throw new JoinRefused('auth_failed', 'Phiên đăng nhập đã hết hạn');
    // Same queue as the character's saves: a claim waits for the previous visit's final save, and two
    // simultaneous joins cannot both claim (which would strand the first one with a stale epoch).
    return this.queue.run(characterId, async () => {
      const present = this.entryByCharacter.get(characterId);
      if (present) {
        if (present.accountId !== accountId) throw new JoinRefused('auth_failed', 'Không tìm thấy nhân vật');
        return present;
      }
      if (!this.running) throw new JoinRefused('server_error', 'Máy chủ đang tắt');
      if (this.players.size >= this.config.maxPlayers) {
        // Someone already on the way here has nowhere else to go.
        const c = await store.getCharacter(accountId, characterId);
        if (c?.transferTo !== this.config.shardId) throw new JoinRefused('server_full', 'Khu này đã đầy');
      }
      const { character, owner } = await store.claimCharacter(accountId, characterId, this.config.shardId);
      const items = await store.listItems(characterId);
      const work = await this.deps.questStore?.load(characterId);
      const entry = this.addPlayer(`p_${this.nextPlayerNum++}`, character.name, { state: character, owner, accountId });
      this.inventory.attach(entry, items);
      if (work) this.quests?.attach(entry, work);
      return entry;
    });
  }

  private addPlayer(
    id: string,
    name: string,
    stored: { readonly state: CharacterState; readonly owner: PlayerEntry['owner']; readonly accountId: string } | null,
  ): PlayerEntry {
    const state = stored?.state;
    const sim = this.world.addPlayer({
      id,
      initialProgress: { level: state?.level ?? this.config.defaultPlayerLevel, exp: state?.exp ?? 0 },
    });
    const pool = this.config.spawnPoints;
    const home = pool && pool.length > 0 ? pool[this.spawnCursor++ % pool.length] : this.config.defaultSpawn;
    Object.assign(sim.respawn, { x: home.x, z: home.z, yaw: home.yaw });
    if (state && state.x !== null && state.y !== null && state.z !== null) {
      sim.spawnAt(state.x, state.z, state.yaw);
      sim.snapToLayer(state.y);
    } else {
      sim.spawnAt(home.x, home.z, home.yaw);
    }
    if (state && state.hp !== null) sim.vitals.hp = Math.min(sim.vitals.maxHp, Math.max(1, state.hp));
    if (state && state.mp !== null) sim.caster.mana = Math.min(sim.caster.maxMana, Math.max(0, state.mp));

    const entry: PlayerEntry = {
      id,
      name,
      sim,
      owner: stored?.owner ?? null,
      accountId: stored?.accountId ?? null,
      online: false,
      lingerUntil: Infinity,
      savedAt: this.world.now,
      savedState: '',
      savePending: false,
    };
    this.players.set(id, entry);
    if (entry.owner) this.entryByCharacter.set(entry.owner.characterId, entry);
    this.pendingBroadcastEvents.push({ kind: 'playerJoined', playerId: id, name, x: round3(sim.x), y: round3(sim.y), z: round3(sim.z) });
    return entry;
  }

  /** Connects a session to a character already in the world, taking it over from an older connection. */
  private attach(session: ClientSession, entry: PlayerEntry): void {
    const old = this.sessionByPlayerId.get(entry.id);
    if (old) {
      old.playerId = null;
      this.sendError(old, 'replaced', 'Nhân vật vừa được đăng nhập ở nơi khác');
      old.ws.close(4001, 'replaced');
    }
    session.playerId = entry.id;
    session.joinedAtMs = performance.now();
    session.view = new ViewState();
    session.view.knownPlayerIds.add(entry.id);
    session.highestAcceptedSeq = -1;
    session.lastHeldInput = null;
    session.inputQueue.length = 0;
    this.sessionByPlayerId.set(entry.id, session);
    this.outbox.delete(entry.id);
    entry.online = true;
    entry.lingerUntil = Infinity;

    this.sendToSession(session, {
      v: PROTOCOL_VERSION,
      type: 'event',
      tick: this.world.tick,
      events: [
        {
          kind: 'joined',
          playerId: entry.id,
          name: entry.name,
          seed: this.config.seed,
          tickHz: this.config.tickHz,
          snapshotHz: this.config.snapshotHz,
          persistent: entry.owner !== null,
          pvp: this.config.pvp,
          worldTime: round3(worldTime()),
        },
      ],
    });
    this.inventory.resend(entry);
    this.quests?.resend(entry);
    for (const c of this.world.monsters.chests) this.showChest(entry.id, c);
    this.worldEvents?.brief(entry);
  }

  /** Separates a connection from its character, which lingers so the player can reconnect. */
  private detach(session: ClientSession): void {
    const entry = session.playerId === null ? undefined : this.players.get(session.playerId);
    session.playerId = null;
    session.inputQueue.length = 0;
    if (!entry || this.sessionByPlayerId.get(entry.id) !== session) return;
    this.sessionByPlayerId.delete(entry.id);
    this.goOffline(entry);
  }

  private goOffline(entry: PlayerEntry): void {
    entry.online = false;
    entry.lingerUntil = this.world.now + this.config.reconnectGraceSeconds;
    // A guest has no way back in, so there is nothing to wait for.
    if (!entry.owner && !this.pvp.inPvp(entry.id)) this.removePlayer(entry);
  }

  /** Takes the character out of the world and stores it. */
  private removePlayer(entry: PlayerEntry): void {
    this.dropEntry(entry);
    const { owner } = entry;
    if (!owner) return;
    this.queue
      // Read when the write runs: a quest being handed in may still add its EXP.
      .run(owner.characterId, () => this.store!.releaseCharacter(owner, this.stateOf(entry)))
      .catch((err: unknown) => log('error', 'final save failed', { characterId: owner.characterId, state: this.stateOf(entry), error: errorText(err) }));
  }

  private dropEntry(entry: PlayerEntry): void {
    if (this.players.get(entry.id) !== entry) return;
    this.pvp.forget(entry.id);
    this.inventory.forget(entry.id);
    this.quests?.forget(entry.id);
    this.parties.leave(entry.id);
    this.chat.forget(entry.id);
    this.players.delete(entry.id);
    this.outbox.delete(entry.id);
    if (entry.owner) this.entryByCharacter.delete(entry.owner.characterId);
    this.world.removePlayer(entry.id);
    this.pendingBroadcastEvents.push({ kind: 'playerLeft', playerId: entry.id });
  }

  inFight(entry: PlayerEntry): boolean {
    return this.pvp.inPvp(entry.id);
  }

  extract(entry: PlayerEntry): Departure {
    const session = this.sessionByPlayerId.get(entry.id);
    this.sessionByPlayerId.delete(entry.id);
    this.dropEntry(entry);
    if (session) {
      session.playerId = null;
      session.leaving = true;
    }
    return {
      sendTo: (url) => {
        if (!session) return;
        this.sendToSession(session, { v: PROTOCOL_VERSION, type: 'event', tick: this.world.tick, events: [{ kind: 'transfer', url }] });
        session.ws.close(4002, 'transferred');
      },
      fail: () => session?.ws.close(1011, 'transfer_failed'),
    };
  }

  evict(entry: PlayerEntry): void {
    if (this.players.get(entry.id) !== entry) return;
    log('warn', 'character taken over by another process', { characterId: entry.owner?.characterId });
    const session = this.sessionByPlayerId.get(entry.id);
    this.sessionByPlayerId.delete(entry.id);
    this.dropEntry(entry);
    if (session) {
      session.playerId = null;
      this.sendError(session, 'replaced', 'Nhân vật vừa được đăng nhập ở nơi khác');
      session.ws.close(4001, 'replaced');
    }
  }

  // --------------------------------------------------------------------------- saving

  stateOf(entry: PlayerEntry): CharacterState {
    const { sim } = entry;
    const progress = { level: sim.progress.level, exp: sim.progress.exp };
    if (!sim.alive) {
      // Quitting while dead must not skip the walk back: wake up at the respawn point.
      const { x, z, yaw } = sim.respawn;
      return { ...progress, hp: null, mp: null, x, y: round3(getWalkableSurfaceHeight(x, z, this.config.seed)), z, yaw };
    }
    return {
      ...progress,
      // Forms are not saved, so neither is the extra HP they give.
      hp: round3(sim.vitals.hp / (1 + sim.effects.formHealth)),
      mp: round3(sim.caster.mana),
      x: round3(sim.x),
      y: round3(sim.y),
      z: round3(sim.z),
      yaw: round3(sim.yaw),
    };
  }

  /** Queues a save of whatever the character's state is when the write runs. */
  private save(entry: PlayerEntry): void {
    const { owner } = entry;
    if (!owner || entry.savePending) return;
    entry.savePending = true;
    entry.savedAt = this.world.now;
    this.queue
      .run(owner.characterId, async () => {
        entry.savePending = false;
        if (this.players.get(entry.id) !== entry) return;
        const state = this.stateOf(entry);
        const json = JSON.stringify(state);
        if (json === entry.savedState) return;
        await this.store!.saveCharacter(owner, state);
        entry.savedState = json;
      })
      .catch((err: unknown) => {
        if (err instanceof StoreError && err.code === 'ownership_lost') this.evict(entry);
        else log('error', 'save failed', { characterId: owner.characterId, error: errorText(err) });
      });
  }

  // --------------------------------------------------------------------------- fixed-rate loop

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
    this.lastTickAtMs = t0;
    const hook = this.onTickTiming;
    const bytesBefore = hook ? this.totalBytesSent : 0;

    // 1. Collect strictly ONE validated input per joined player per tick (server owns `dt = 1 / tickHz`)
    const inputs = new Map<string, InputFrame>();
    for (const [pid, session] of this.sessionByPlayerId) {
      const { view } = session;
      const queued = session.inputQueue.shift();
      if (queued) {
        view.lastInputSeq = queued.seq;
        view.lastInputTicks = 0;
        session.lastHeldInput = stripEdgeInputs(queued.input);
      }
      view.lastInputTicks += 1;
      const tickLog = view.pendingInputTickLog;
      const last = tickLog[tickLog.length - 1];
      if (last && last[0] === view.lastInputSeq) last[1] += 1;
      else tickLog.push([view.lastInputSeq, 1]);
      const input = queued?.input ?? session.lastHeldInput;
      if (input) inputs.set(pid, input);
    }
    const t1 = hook ? performance.now() : 0;

    // 2. Advance WorldSim at exact fixedDt
    this.pvp.update();
    this.stepOptions.night = isNightAt(worldTime());
    this.stepOptions.extraTargets = this.worldEvents?.targets();
    const worldEvents = this.world.step(inputs, this.fixedDt, this.stepOptions);
    const t2 = hook ? performance.now() : 0;

    // 3. Apply server-side consequences (rewards, drops, duels) and map events
    const tickEvents: ServerGameEvent[] = this.pendingBroadcastEvents.splice(0, this.pendingBroadcastEvents.length);
    this.stepWorldEvents(worldEvents, tickEvents);
    this.translateWorldEvents(worldEvents, tickEvents);
    this.parties.update();
    this.inventory.update();
    this.quests?.update();
    this.travel.update();
    for (const entry of this.players.values()) {
      if (!entry.online && this.world.now >= entry.lingerUntil && !this.pvp.inPvp(entry.id)) this.removePlayer(entry);
      else if (entry.owner && this.world.now - entry.savedAt >= this.config.autosaveSeconds) this.save(entry);
    }

    // 4. Send event batch (when non-empty)
    if (tickEvents.length > 0 || this.outbox.size > 0) {
      this.broadcastEvents(tickEvents);
    }
    const t3 = hook ? performance.now() : 0;

    // 5. Send snapshots: each viewer at snapshotHz, taking turns over the ticks of an interval
    this.snapshots.broadcast(this.players, this.sessionByPlayerId, this.sendRaw);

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

  /**
   * How long a hit on this player waits for a dodge already on its way: their round trip plus the delay at which
   * they see other entities, capped so a fake or terrible ping gains little. Unmeasured connections get none.
   */
  private hitGraceTicks(playerId: string): number {
    const rtt = this.sessionByPlayerId.get(playerId)?.rttMs ?? null;
    if (rtt === null) return 0;
    return Math.floor((Math.min(this.config.maxDodgeGraceMs, rtt + this.config.clientInterpolationMs) * this.config.tickHz) / 1000);
  }

  // --------------------------------------------------------------------------- event translation

  private positionOfEntity(id: string): { x: number; y: number; z: number } {
    const e = this.world.monsters.getMonster(id) ?? this.world.getPlayer(id) ?? this.worldEvents?.find(id)?.npc;
    return e ? { x: round3(e.x), y: round3(e.y), z: round3(e.z) } : { x: 0, y: 0, z: 0 };
  }

  /** Plays the live world events; their blows on players land through the same path as a monster's. */
  private stepWorldEvents(simEvents: WorldSimEvent[], out: ServerGameEvent[]): void {
    for (const ev of this.worldEvents?.step(this.fixedDt) ?? []) {
      if (ev.type === 'npcSlash') {
        const { npcId, range, arc } = ev;
        out.push({ kind: 'npcSlash', npcId, x: round3(ev.x), y: round3(ev.y), z: round3(ev.z), yaw: round3(ev.yaw), range, arc });
      } else if (ev.type === 'npcDamaged') {
        out.push({
          kind: 'damage',
          attackerId: ev.attackerId,
          targetId: ev.npcId,
          amount: round3(ev.damage),
          isCrit: false,
          blocked: false,
          killed: ev.killed,
          isDot: false,
          ...this.positionOfEntity(ev.npcId),
        });
      } else {
        const target = this.world.getPlayer(ev.playerId);
        const { damage, dirX, dirZ, blocked } = ev;
        const hit = { damage, dirX, dirZ, knockback: 3, reaction: 'flinch', element: undefined, blocked, attackerId: ev.npcId, isCrit: false } as const;
        if (target) this.world.hitPlayer(target, hit, this.stepOptions, simEvents);
      }
    }
  }

  private translateWorldEvents(worldEvents: readonly WorldSimEvent[], out: ServerGameEvent[]): void {
    for (const we of worldEvents) {
      if (we.kind === 'player') {
        const ev = we.event;
        switch (ev.type) {
          case 'attackSlash':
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
            break;
          case 'attackHit':
            // Hits on players are reported by the victim's own events once they really land.
            if (this.players.has(ev.hit.targetId)) break;
            out.push({
              kind: 'damage',
              attackerId: ev.hit.attackerId,
              targetId: ev.hit.targetId,
              amount: round3(we.damageResult?.damage ?? ev.hit.damage),
              isCrit: ev.hit.isCrit,
              blocked: ev.hit.blocked,
              killed: we.damageResult?.killed ?? false,
              isDot: false,
              ...this.positionOfEntity(ev.hit.targetId),
            });
            break;
          case 'playerHit':
          case 'playerBlocked':
          case 'playerDot': {
            const attackerId = ev.attackerId ?? 'monster';
            this.pvp.noteHit(attackerId, we.playerId);
            out.push({
              kind: 'damage',
              attackerId,
              targetId: we.playerId,
              amount: ev.type === 'playerBlocked' ? 0 : round3(ev.damage),
              isCrit: ev.type === 'playerHit' && (ev.isCrit ?? false),
              blocked: ev.type === 'playerBlocked',
              killed: ev.type !== 'playerBlocked' && ev.killed,
              isDot: ev.type === 'playerDot',
              element: ev.type === 'playerDot' ? ev.label : ev.element,
              ...this.positionOfEntity(we.playerId),
            });
            break;
          }
          case 'playerBlinked':
            for (const [x, y, z] of [[ev.x, ev.y, ev.z], [ev.toX, ev.toY, ev.toZ]]) {
              out.push({ kind: 'spellFx', fx: 'blink', spellId: 'chop_buoc', casterId: we.playerId, id: we.playerId, x: round3(x), y: round3(y), z: round3(z), dirX: 0, dirZ: 1, radius: 1, seconds: 0, tag: '', amount: 0 });
            }
            break;
          case 'playerDefeated':
            this.pvp.knockOut(we.playerId, 'defeated');
            break;
          case 'playerDied':
            out.push({ kind: 'playerDied', playerId: we.playerId, x: round3(ev.x), y: round3(ev.y), z: round3(ev.z) });
            this.onPlayerDied(we.playerId, { x: round3(ev.x), y: round3(ev.y), z: round3(ev.z) }, ev.killerId);
            break;
          case 'playerRespawned':
            out.push({
              kind: 'playerRespawned',
              playerId: we.playerId,
              x: round3(ev.x),
              y: round3(ev.y),
              z: round3(ev.z),
              yaw: round3(ev.yaw),
            });
            {
              const back = this.players.get(we.playerId);
              if (back) this.quests?.onRespawn(back);
            }
            break;
        }
      } else if (we.kind === 'spell') {
        const ev = we.event;
        if (ev.type === 'spellHit') {
          if (this.players.has(ev.targetId)) continue;
          out.push({
            kind: 'damage',
            attackerId: ev.attackerId,
            targetId: ev.targetId,
            amount: round3(we.damageResult?.damage ?? ev.damage),
            isCrit: ev.isCrit,
            blocked: ev.blocked,
            killed: we.damageResult?.killed ?? false,
            isDot: DOT_HIT_MODES.has(ev.mode),
            element: ev.element,
            ...this.positionOfEntity(ev.targetId),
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
        } else {
          const fx = toSpellFx(ev, (id) => this.players.get(id)?.sim ?? this.world.monsters.getMonster(id));
          if (fx) out.push({ kind: 'spellFx', ...fx, x: round3(fx.x), y: round3(fx.y), z: round3(fx.z), dirX: round3(fx.dirX), dirZ: round3(fx.dirZ), amount: Math.round(fx.amount) });
        }
      } else if (we.kind === 'monster') {
        const ev = we.event;
        if (ev.type === 'monsterKilled') {
          const killer = ev.killerId ? this.players.get(ev.killerId) : undefined;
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
            // Stored players get their share through `lootGained`; guests keep the roll client-side.
            loot: killer && !killer.owner ? ev.loot : [],
          });
          this.rewardKill(ev);
        } else if (ev.type === 'bossChest') {
          for (const id of ev.chest.eligible) this.showChest(id, ev.chest);
        } else if (ev.type === 'bossChestGone') {
          for (const id of this.sessionByPlayerId.keys()) this.send(id, { kind: 'chestGone', chestId: ev.chestId });
        } else if (ev.type === 'monsterPhase') {
          out.push({ kind: 'bossPhase', monsterId: ev.monsterId, text: ev.name, x: round3(ev.x), y: round3(ev.y), z: round3(ev.z) });
        } else if (ev.type === 'monsterTelegraphStart') {
          const m = this.world.monsters.getMonster(ev.monsterId);
          if (m?.isBoss && m.skill) {
            out.push({
              kind: 'bossTelegraph', monsterId: m.id, skillId: m.skill.id, points: m.aimPoints.map((p) => [round3(p.x), round3(p.z)] as const), x: round3(m.x), z: round3(m.z),
            });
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

  private onPlayerDied(playerId: string, at: { x: number; y: number; z: number }, killerId: string | undefined): void {
    this.pvp.knockOut(playerId, 'defeated');
    const entry = this.players.get(playerId);
    if (!entry) return;
    const killer = killerId ? this.players.get(killerId) : undefined;
    this.inventory.dropOnDeath(entry, at, killer ? { killerPlayer: killer.owner?.characterId ?? killer.name } : { killer: killerId ?? 'unknown' });
    this.quests?.onDeath(entry, at, (killerId && this.world.monsters.getMonster(killerId)?.def.id) || null);
    this.save(entry);
  }

  // --------------------------------------------------------------------------- boss chests

  /** Tells a player about a chest they may still open. */
  private showChest(playerId: string, c: BossChest): void {
    if (!c.eligible.has(playerId) || c.claimed.has(playerId)) return;
    this.send(playerId, { kind: 'chestAppeared', chestId: c.id, x: round3(c.x), y: round3(c.y), z: round3(c.z), seconds: Math.round(c.left) });
  }

  private openChest(entry: PlayerEntry, chestId: string): string | null {
    const { sim } = entry;
    const r = this.world.monsters.openChest(entry.id, chestId, { x: sim.x, y: sim.y, z: sim.z, alive: sim.alive });
    if ('refused' in r) return r.refused;
    this.send(entry.id, { kind: 'chestGone', chestId });
    if (entry.owner) this.inventory.grantLoot(entry, r.loot, 'chest', { monster: r.chest.defId, level: r.chest.level, chest: chestId });
    // guests keep their bag on their own side, as with other loot
    else this.send(entry.id, { kind: 'lootGained', loot: r.loot, source: 'chest' });
    this.quests?.onMoment(entry, { kind: 'chest' });
    return null;
  }

  /** EXP and loot go to everyone who dealt damage, pooled per party. */
  private rewardKill(
    kill: {
      readonly x: number;
      readonly z: number;
      readonly level: number;
      readonly exp: number;
      readonly loot: readonly LootRoll[];
      readonly def: { readonly id: string };
      readonly contributions: readonly (readonly [string, number])[];
    },
  ): void {
    // Whoever hit the monster has earned a share, even dead by now; party mates must be alive and near.
    const eligible = (attackerId: string): string[] =>
      this.parties.membersOf(attackerId).filter((id) => {
        const p = this.players.get(id)?.sim;
        return p !== undefined && (id === attackerId || (p.alive && Math.hypot(p.x - kill.x, p.z - kill.z) <= this.config.partyShareRadius));
      });
    const shares = splitKill(kill.contributions, eligible);

    if (kill.exp > 0) {
      for (const { playerId, fraction } of shares) {
        const entry = this.players.get(playerId)!;
        this.grantExp(entry, Math.max(1, Math.floor(kill.exp * fraction * expLevelModifier(entry.sim.progress.level, kill.level))));
      }
    }

    // No EXP means it was not worth a fight, so it does not count as a hunt either.
    if (kill.exp > 0) this.quests?.onKill(shares.map((s) => s.playerId), kill);

    const looted = new Map<string, LootRoll[]>();
    for (const roll of kill.loot) {
      const winner = pickLooter(shares, Math.random());
      if (!winner) break;
      const list = looted.get(winner);
      if (list) list.push(roll);
      else looted.set(winner, [roll]);
    }
    for (const [playerId, loot] of looted) {
      this.inventory.grantLoot(this.players.get(playerId)!, loot, 'monster', { monster: kill.def.id, level: kill.level });
    }
  }

  // --------------------------------------------------------------------------- sending

  send(playerId: string, event: ServerPlayerEvent): void {
    if (!this.sessionByPlayerId.has(playerId)) return;
    const list = this.outbox.get(playerId);
    if (list) list.push(event);
    else this.outbox.set(playerId, [event]);
  }

  grantExp(entry: PlayerEntry, amount: number): void {
    const { sim } = entry;
    const { gainedLevels } = sim.gainExperience(amount);
    this.send(entry.id, { kind: 'expGained', playerId: entry.id, amount, level: sim.progress.level, exp: sim.progress.exp, gainedLevels });
    if (gainedLevels > 0) this.save(entry);
  }

  private broadcastEvents(events: readonly ServerGameEvent[]): void {
    const perPlayer = new Map(this.outbox);
    this.outbox.clear();
    if (this.sessionByPlayerId.size === 0) return;

    // Rebuild live player position grid for spatial event filtering
    this.livePlayerPosGrid.clear();
    for (const pid of this.sessionByPlayerId.keys()) {
      const p = this.world.getPlayer(pid);
      if (p) this.livePlayerPosGrid.insert({ id: pid, x: p.x, z: p.z });
    }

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
    /** Everyone near the event, plus the people it is about wherever they are. */
    const pushNear = (ev: ServerGameEvent & { readonly x: number; readonly z: number }, ...involved: (string | null)[]) => {
      const sent = new Set<string>();
      for (const p of this.livePlayerPosGrid.queryRadius(ev.x, ev.z, radius)) {
        sent.add(p.id);
        pushFor(p.id, ev);
      }
      for (const id of involved) {
        if (id && !sent.has(id)) pushFor(id, ev);
      }
    };

    for (const ev of events) {
      switch (ev.kind) {
        case 'playerLeft':
          for (const [pid, session] of this.sessionByPlayerId) {
            if (session.view.knownPlayerIds.delete(ev.playerId)) pushFor(pid, ev);
          }
          break;
        case 'playerJoined':
          for (const p of this.livePlayerPosGrid.queryRadius(ev.x, ev.z, radius)) {
            this.sessionByPlayerId.get(p.id)?.view.knownPlayerIds.add(ev.playerId);
            pushFor(p.id, ev);
          }
          break;
        case 'damage':
          pushNear(ev, ev.attackerId, ev.targetId);
          break;
        case 'monsterKilled':
          pushNear(ev, ev.killerId);
          break;
        case 'playerDied':
        case 'playerRespawned':
          pushNear(ev, ev.playerId);
          break;
        case 'attackSlash':
        case 'spellImpact':
        case 'spellFx':
        case 'monsterSlash':
        case 'bossPhase':
        case 'bossTelegraph':
        case 'npcSlash':
          pushNear(ev);
          break;
      }
    }

    for (const [pid, evs] of perPlayer) {
      const session = this.sessionByPlayerId.get(pid);
      if (session) this.sendToSession(session, { v: PROTOCOL_VERSION, type: 'event', tick: this.world.tick, events: evs });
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
    this.sendRaw(session, serializeMessage(msg));
  }

  private readonly sendRaw = (session: ClientSession, payload: string | Uint8Array): void => {
    const { ws } = session;
    if (ws.readyState !== WebSocket.OPEN) return;
    if (ws.bufferedAmount > MAX_BUFFERED_BYTES) {
      ws.terminate();
      return;
    }
    const bytes = typeof payload === 'string' ? Buffer.byteLength(payload, 'utf8') : payload.length;
    session.bytesSent += bytes;
    this.totalBytesSent += bytes;
    ws.send(payload);
  };
}
