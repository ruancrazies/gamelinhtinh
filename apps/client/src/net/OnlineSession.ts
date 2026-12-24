/**
 * Client-side online WebSocket session with 30 Hz input streaming, local `PlayerSim` prediction,
 * authoritative snapshot reconciliation by `lastInputSeq`, and exponential visual smoothing for
 * small corrections (`apps/client/src/net/OnlineSession.ts`).
 */
import type { HorizontalResolver } from '@shared/walkPhysics';
import type { Damageable, PvpPolicy } from '@shared/combat';
import type { InputFrame, PlayerSim } from '@shared/playerSim';
import {
  parseServerMessage,
  PROTOCOL_VERSION,
  serializeMessage,
  type ClientAction,
  type ClientMessage,
  type ServerGameEvent,
  type SnapshotMessage,
} from '@shared/protocol';
import { SnapshotDecoder } from '@shared/snapshotCodec';
import { makeSpellColliderProbe } from '@shared/spellSim';
import { terrainData } from '@shared/worldTerrainData';

export type OnlineStatus = 'connecting' | 'connected' | 'disconnected' | 'error';

export interface PendingInput {
  readonly seq: number;
  readonly input: InputFrame;
}

export interface TimedSnapshot {
  readonly receivedAtMs: number;
  readonly snapshot: SnapshotMessage;
}

export interface PredictionErrorMetrics {
  readonly count: number;
  readonly lastErrorM: number;
  readonly meanErrorM: number;
  readonly p50ErrorM: number;
  readonly p95ErrorM: number;
  readonly maxErrorM: number;
}

export interface NetEmulationOptions {
  /** Artificial round-trip latency in milliseconds (split half on send, half on receive). Dev-only. */
  readonly rttMs: number;
  /** Uniform ±jitter in milliseconds per direction. Dev-only. */
  readonly jitterMs: number;
}

export interface OnlineSessionOptions {
  readonly serverUrl: string;
  /** Guest name; unused with `credentials`. */
  readonly name?: string;
  /** Plays a stored character; also lets a dropped connection resume by itself. */
  readonly credentials?: { readonly token: string; readonly characterId: string } | null;
  readonly playerSim: PlayerSim;
  readonly colliders: HorizontalResolver;
  /** Optional dev-only latency/jitter simulation (defaults to disabled: 0 ms). */
  readonly emulation?: NetEmulationOptions;
  /** After every connection, shard changes included. */
  readonly onJoined?: (ev: Extract<ServerGameEvent, { kind: 'joined' }>) => void;
  readonly onFirstSelfSnapshot?: (snap: SnapshotMessage) => void;
  readonly onStatusChange?: (status: OnlineStatus, detail: string) => void;
}

const MAX_PENDING_INPUTS = 120;
const MAX_SNAPSHOT_BUFFER = 30;
const MAX_SUBSTEPS = 4;
/** Corrections smaller than this (m) are ignored; larger than SNAP_THRESHOLD snap immediately. */
const SMOOTH_MIN_ERROR_M = 0.005;
const SMOOTH_SNAP_THRESHOLD_M = 2.5;
const SMOOTH_DECAY_RATE = 14;
/** Keep trying this long after a dropped connection (s); the server holds the character for a few seconds. */
const RECONNECT_FOR_MS = 60_000;
/** Close codes after which reconnecting is pointless: left on purpose, refused, or taken over elsewhere. */
const FINAL_CLOSE_CODES = new Set([1000, 1008, 4001]);
/** Refusals that may clear up while retrying. */
const RETRYABLE_ERRORS = new Set(['character_busy', 'server_error', 'server_full']);

export function normalizeServerUrl(raw: string): string {
  const trimmed = raw.trim();
  if (/^wss?:\/\//i.test(trimmed)) return trimmed;
  if (/^https?:\/\//i.test(trimmed)) return trimmed.replace(/^http/i, 'ws');
  return `ws://${trimmed}`;
}

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

export class OnlineSession {
  /** Changes when the character moves to another shard. */
  serverUrl: string;
  readonly name?: string;
  readonly playerSim: PlayerSim;
  /** Who may hurt whom, for predicting the player's own attacks. */
  pvp: PvpPolicy = false;

  status: OnlineStatus = 'connecting';
  statusDetail = 'Đang kết nối...';
  playerId: string | null = null;
  serverSeed = 0;
  tickHz = 30;
  snapshotHz = 15;
  lastAckedSeq = -1;
  lastServerTick = 0;

  /** Visual smoothing offset added to render position (decays smoothly toward 0). */
  visualOffsetX = 0;
  visualOffsetY = 0;
  visualOffsetZ = 0;

  private ws: WebSocket | null = null;
  private readonly colliders: HorizontalResolver;
  private readonly colliderAt: ((x: number, y: number, z: number) => boolean) | undefined;
  private readonly pendingInputs: PendingInput[] = [];
  private readonly snapshotBuffer: TimedSnapshot[] = [];
  private snapshotDecoder = new SnapshotDecoder();
  private readonly eventQueue: ServerGameEvent[] = [];
  private readonly errorSamples: number[] = [];
  private readonly pendingTimers = new Set<ReturnType<typeof setTimeout>>();

  private seq = 0;
  private accumulator = 0;
  private firstSelfSnapshotFired = false;
  private readonly credentials: OnlineSessionOptions['credentials'];
  /** While set, a lost connection is retried until this time (ms). */
  private retryUntil = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private refusal: { readonly code: string; readonly message: string } | null = null;
  private emulation: NetEmulationOptions;
  private lastSendDeliverMs = 0;
  private lastRecvDeliverMs = 0;
  private readonly onJoined?: OnlineSessionOptions['onJoined'];
  private readonly onFirstSelfSnapshot?: OnlineSessionOptions['onFirstSelfSnapshot'];
  private readonly onStatusChange?: OnlineSessionOptions['onStatusChange'];

  constructor(opts: OnlineSessionOptions) {
    this.serverUrl = normalizeServerUrl(opts.serverUrl);
    this.name = opts.name;
    this.credentials = opts.credentials;
    this.playerSim = opts.playerSim;
    this.colliders = opts.colliders;
    this.colliderAt = makeSpellColliderProbe(opts.colliders);
    this.emulation = opts.emulation ?? { rttMs: 0, jitterMs: 0 };
    this.onJoined = opts.onJoined;
    this.onFirstSelfSnapshot = opts.onFirstSelfSnapshot;
    this.onStatusChange = opts.onStatusChange;
  }

  setEmulation(emulation: NetEmulationOptions): void {
    this.emulation = {
      rttMs: Math.max(0, Number.isFinite(emulation.rttMs) ? emulation.rttMs : 0),
      jitterMs: Math.max(0, Number.isFinite(emulation.jitterMs) ? emulation.jitterMs : 0),
    };
  }

  get currentEmulation(): NetEmulationOptions {
    return this.emulation;
  }

  get latestSnapshot(): SnapshotMessage | null {
    return this.snapshotBuffer.length > 0 ? this.snapshotBuffer[this.snapshotBuffer.length - 1].snapshot : null;
  }

  get snapshots(): readonly TimedSnapshot[] {
    return this.snapshotBuffer;
  }

  get pendingInputCount(): number {
    return this.pendingInputs.length;
  }

  connect(): void {
    this.setStatus('connecting', this.retryUntil > 0 ? 'Mất kết nối, đang vào lại...' : `Đang kết nối ${this.serverUrl}...`);
    let ws: WebSocket;
    try {
      ws = new WebSocket(this.serverUrl);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.setStatus('error', `Không thể mở kết nối tới ${this.serverUrl}: ${msg}`);
      return;
    }
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    this.refusal = null;

    ws.addEventListener('open', () => {
      this.setStatus('connecting', 'Đã kết nối, đang vào thế giới...');
      // A new connection starts from whole states.
      this.snapshotDecoder = new SnapshotDecoder();
      this.snapshotBuffer.length = 0;
      this.pendingInputs.length = 0;
      this.lastServerTick = 0;
      this.lastAckedSeq = -1;
      this.firstSelfSnapshotFired = false;
      this.sendMessage({ v: PROTOCOL_VERSION, type: 'join', ...(this.credentials ?? { name: this.name }) });
    });

    ws.addEventListener('message', (ev: MessageEvent<string | ArrayBuffer>) => {
      const { data } = ev;
      const delay = this.sampleTcpOrderedDelayMs('recv');
      if (delay > 0) {
        const t = setTimeout(() => {
          this.pendingTimers.delete(t);
          if (this.ws === ws) this.handleIncoming(data);
        }, delay);
        this.pendingTimers.add(t);
      } else {
        this.handleIncoming(data);
      }
    });

    ws.addEventListener('close', (ev) => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.connectionLost(ev.code, ev.reason);
    });
  }

  /** Decides between trying again and giving up. */
  private connectionLost(code: number, reason: string): void {
    const wasPlaying = this.status === 'connected';
    if (wasPlaying && this.credentials && !FINAL_CLOSE_CODES.has(code)) this.retryUntil = performance.now() + RECONNECT_FOR_MS;
    if (this.retryUntil > performance.now() && !FINAL_CLOSE_CODES.has(code)) {
      this.setStatus('connecting', 'Mất kết nối, đang vào lại...');
      this.retryTimer = setTimeout(() => this.connect(), wasPlaying ? 300 : 2000);
      return;
    }
    this.retryUntil = 0;
    if (this.refusal) this.setStatus('error', this.refusal.message);
    else if (this.playerId === null) this.setStatus('error', `Không kết nối được máy chủ ${this.serverUrl}`);
    else this.setStatus('disconnected', `Mất kết nối máy chủ (${reason || `mã ${code}`})`);
  }

  disconnect(): void {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryUntil = 0;
    for (const t of this.pendingTimers) clearTimeout(t);
    this.pendingTimers.clear();
    const ws = this.ws;
    this.ws = null;
    if (ws && ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(serializeMessage({ v: PROTOCOL_VERSION, type: 'leave' }));
        ws.close(1000, 'client_leave');
      } catch {
        // ignore
      }
    }
    this.setStatus('disconnected', 'Đã ngắt kết nối');
  }

  /** Asks the server for something besides moving and fighting. */
  act(action: ClientAction): void {
    if (this.status === 'connected') this.sendMessage({ v: PROTOCOL_VERSION, type: 'action', action });
  }

  /** Drains all server events received since the previous frame. */
  drainEvents(): ServerGameEvent[] {
    if (this.eventQueue.length === 0) return [];
    return this.eventQueue.splice(0, this.eventQueue.length);
  }

  /**
   * Advances fixed 30 Hz input sending + local `PlayerSim` prediction and decays visual smoothing offset.
   * Only sends inputs once joined and spawned.
   */
  update(frameDt: number, collectInput: () => InputFrame): void {
    const safeDt = Number.isFinite(frameDt) ? Math.max(0, frameDt) : 0;

    // Smoothly decay visual reconciliation offset toward 0 every render frame
    if (this.visualOffsetX !== 0 || this.visualOffsetY !== 0 || this.visualOffsetZ !== 0) {
      const decay = Math.exp(-SMOOTH_DECAY_RATE * safeDt);
      this.visualOffsetX *= decay;
      this.visualOffsetY *= decay;
      this.visualOffsetZ *= decay;
      if (Math.hypot(this.visualOffsetX, this.visualOffsetY, this.visualOffsetZ) < 0.001) {
        this.visualOffsetX = this.visualOffsetY = this.visualOffsetZ = 0;
      }
    }

    if (this.status !== 'connected' || !this.playerId || !this.playerSim.spawned || !this.groundLoaded) return;

    const fixedDt = 1 / this.tickHz;
    this.accumulator = Math.min(this.accumulator + safeDt, fixedDt * MAX_SUBSTEPS);
    let steps = 0;
    const predictTargets = this.buildPredictionTargets();

    while (this.accumulator >= fixedDt - 1e-9 && steps < MAX_SUBSTEPS) {
      this.accumulator -= fixedDt;
      if (this.accumulator < 0) this.accumulator = 0;

      const input = collectInput();
      const seq = ++this.seq;
      this.sendMessage({ v: PROTOCOL_VERSION, type: 'input', seq, input });

      this.pendingInputs.push({ seq, input });
      if (this.pendingInputs.length > MAX_PENDING_INPUTS) {
        this.pendingInputs.shift();
      }

      // Predict locally (read-only targets purely for soft aim-assist / 3D aim solving)
      this.playerSim.step(input, fixedDt, {
        colliders: this.colliders,
        targets: predictTargets,
        colliderAt: this.colliderAt,
        pvpEnabled: this.pvp,
      });
      steps++;
    }
  }

  resetErrorMetrics(): void {
    this.errorSamples.length = 0;
  }

  getPredictionMetrics(): PredictionErrorMetrics {
    if (this.errorSamples.length === 0) {
      return { count: 0, lastErrorM: 0, meanErrorM: 0, p50ErrorM: 0, p95ErrorM: 0, maxErrorM: 0 };
    }
    const sorted = [...this.errorSamples].sort((a, b) => a - b);
    const sum = sorted.reduce((a, b) => a + b, 0);
    return {
      count: sorted.length,
      lastErrorM: this.errorSamples[this.errorSamples.length - 1],
      meanErrorM: sum / sorted.length,
      p50ErrorM: percentile(sorted, 50),
      p95ErrorM: percentile(sorted, 95),
      maxErrorM: sorted[sorted.length - 1],
    };
  }

  // --------------------------------------------------------------------------- internal networking

  private setStatus(status: OnlineStatus, detail: string): void {
    this.status = status;
    this.statusDetail = detail;
    this.onStatusChange?.(status, detail);
  }

  /** Samples dev-only emulated delay preserving TCP FIFO ordering (WebSocket frames never reorder). */
  private sampleTcpOrderedDelayMs(dir: 'send' | 'recv'): number {
    const { rttMs, jitterMs } = this.emulation;
    if (rttMs <= 0 && jitterMs <= 0) return 0;
    const oneWay = rttMs * 0.5;
    const jitter = jitterMs > 0 ? (Math.random() * 2 - 1) * jitterMs : 0;
    const now = performance.now();
    const rawDeliver = now + Math.max(0, oneWay + jitter);
    if (dir === 'send') {
      const deliver = Math.max(this.lastSendDeliverMs, rawDeliver);
      this.lastSendDeliverMs = deliver;
      return Math.max(0, Math.round(deliver - now));
    }
    const deliver = Math.max(this.lastRecvDeliverMs, rawDeliver);
    this.lastRecvDeliverMs = deliver;
    return Math.max(0, Math.round(deliver - now));
  }

  private sendMessage(msg: ClientMessage): void {
    const ws = this.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    const payload = serializeMessage(msg);
    const delay = this.sampleTcpOrderedDelayMs('send');
    if (delay > 0) {
      const t = setTimeout(() => {
        this.pendingTimers.delete(t);
        if (this.ws === ws && ws.readyState === WebSocket.OPEN) {
          ws.send(payload);
        }
      }, delay);
      this.pendingTimers.add(t);
    } else {
      ws.send(payload);
    }
  }

  private handleIncoming(data: string | ArrayBuffer): void {
    if (typeof data !== 'string') {
      const snapshot = this.snapshotDecoder.apply(new Uint8Array(data));
      this.lastServerTick = snapshot.tick;
      this.lastAckedSeq = snapshot.lastInputSeq;
      this.snapshotBuffer.push({ receivedAtMs: performance.now(), snapshot });
      while (this.snapshotBuffer.length > MAX_SNAPSHOT_BUFFER) this.snapshotBuffer.shift();
      this.reconcileFromSnapshot(snapshot);
      return;
    }
    const parsed = parseServerMessage(data);
    if (!parsed.ok) return;
    for (const ev of parsed.message.events) {
      if (ev.kind === 'joined') {
        this.playerId = ev.playerId;
        this.serverSeed = ev.seed;
        this.tickHz = ev.tickHz;
        this.snapshotHz = ev.snapshotHz;
        this.retryUntil = 0;
        this.setStatus('connected', `Online (${ev.name})`);
        this.onJoined?.(ev);
      } else if (ev.kind === 'transfer') {
        this.moveTo(ev.url);
      } else if (ev.kind === 'error' && this.status !== 'connected') {
        // Refused at the door. The server leaves the socket open; try again later or give up.
        this.refusal = ev;
        if (!RETRYABLE_ERRORS.has(ev.code)) this.retryUntil = 0;
        const { ws } = this;
        this.ws = null;
        ws?.close(1000);
        this.connectionLost(1006, ev.message);
      }
      this.eventQueue.push(ev);
    }
  }

  /** Follows the character to the shard that owns it now. */
  private moveTo(url: string): void {
    const { ws } = this;
    this.ws = null;
    ws?.close(1000);
    this.serverUrl = url;
    this.retryUntil = performance.now() + RECONNECT_FOR_MS;
    this.connect();
  }

  /** Prediction needs the detailed terrain tile under the player. */
  private get groundLoaded(): boolean {
    return terrainData.hasTileAtWorld(this.playerSim.x, this.playerSim.z);
  }

  private reconcileFromSnapshot(snap: SnapshotMessage): void {
    if (!snap.selfState) return;

    // First authoritative self snapshot: snap directly without computing bogus initial error
    if (!this.firstSelfSnapshotFired) {
      this.firstSelfSnapshotFired = true;
      this.playerSim.restoreState(snap.selfState);
      this.visualOffsetX = this.visualOffsetY = this.visualOffsetZ = 0;
      this.pendingInputs.length = 0;
      this.onFirstSelfSnapshot?.(snap);
      return;
    }

    // Current rendered predicted position (sim + existing smoothing offset)
    const prevVisX = this.playerSim.x + this.visualOffsetX;
    const prevVisY = this.playerSim.y + this.visualOffsetY;
    const prevVisZ = this.playerSim.z + this.visualOffsetZ;
    const prevPredX = this.playerSim.x;
    const prevPredY = this.playerSim.y;
    const prevPredZ = this.playerSim.z;

    // 1. Restore exact authoritative server state
    this.playerSim.restoreState(snap.selfState);

    // 2. Drop all inputs already processed by server (`seq <= lastInputSeq`)
    while (this.pendingInputs.length > 0 && this.pendingInputs[0].seq <= snap.lastInputSeq) {
      this.pendingInputs.shift();
    }

    // Thrown far away (ferry, respawn): wait for the ground there before predicting again.
    if (!this.groundLoaded) {
      this.pendingInputs.length = 0;
      this.visualOffsetX = this.visualOffsetY = this.visualOffsetZ = 0;
      return;
    }

    // 3. Replay remaining unacknowledged local inputs at exact server fixedDt
    const fixedDt = 1 / this.tickHz;
    const targets = this.buildPredictionTargets();
    for (const entry of this.pendingInputs) {
      this.playerSim.step(entry.input, fixedDt, {
        colliders: this.colliders,
        targets,
        colliderAt: this.colliderAt,
        pvpEnabled: this.pvp,
      });
    }

    // 4. Measure pure prediction error (only after server has acked >= 1 input) and smooth small deltas
    const predErr = Math.hypot(
      prevPredX - this.playerSim.x,
      prevPredY - this.playerSim.y,
      prevPredZ - this.playerSim.z,
    );
    if (snap.lastInputSeq >= 1) {
      this.errorSamples.push(predErr);
      if (this.errorSamples.length > 600) this.errorSamples.shift();
    }

    const visDx = prevVisX - this.playerSim.x;
    const visDy = prevVisY - this.playerSim.y;
    const visDz = prevVisZ - this.playerSim.z;
    const visErr = Math.hypot(visDx, visDy, visDz);

    if (visErr <= SMOOTH_MIN_ERROR_M) {
      this.visualOffsetX = this.visualOffsetY = this.visualOffsetZ = 0;
    } else if (visErr <= SMOOTH_SNAP_THRESHOLD_M) {
      this.visualOffsetX = visDx;
      this.visualOffsetY = visDy;
      this.visualOffsetZ = visDz;
    } else {
      // Large jump (e.g. death respawn): snap cleanly without rubber-banding across the map
      this.visualOffsetX = this.visualOffsetY = this.visualOffsetZ = 0;
    }
  }

  /** Everything the player's attacks may lock on to, from the latest snapshot. */
  private buildPredictionTargets(): Damageable[] {
    const snap = this.latestSnapshot;
    if (!snap) return [];
    const out: Damageable[] = [];
    const add = (kind: 'monster' | 'player' | 'npc', e: SnapshotMessage['monsters'][number] | SnapshotMessage['players'][number] | SnapshotMessage['npcs'][number], radius: number, height: number) => {
      if (!e.alive) return;
      out.push({ ...('defId' in e ? { defId: e.defId } : null), id: e.id, kind, x: e.x, y: e.y, z: e.z, radius, height, alive: true, defense: 0, reduction: 0, vitals: { hp: e.hp, maxHp: e.maxHp } });
    };
    for (const m of snap.monsters) add('monster', m, 0.7, 1.8);
    for (const p of snap.players) if (p.id !== snap.selfId) add('player', p, this.playerSim.radius, this.playerSim.height);
    for (const n of snap.npcs) add('npc', n, 0.4, 1.75);
    return out;
  }
}
