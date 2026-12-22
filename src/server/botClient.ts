/**
 * Headless WebSocket bot client (`src/server/botClient.ts`).
 * Speaks only the public `@shared/protocol` messages.
 */
import { WebSocket, type RawData } from 'ws';
import type { InputFrame } from '@shared/playerSim';
import {
  parseServerMessage,
  PROTOCOL_VERSION,
  serializeMessage,
  SnapshotReconstructor,
  type ClientAction,
  type ClientMessage,
  type MonsterSnapshot,
  type PlayerSnapshot,
  type ServerGameEvent,
  type SnapshotMessage,
  type WireSnapshotMessage,
} from '@shared/protocol';

export interface BotClientOptions {
  readonly url: string;
  readonly name?: string;
  /** Join as a stored character instead of a guest. */
  readonly login?: { readonly token: string; readonly characterId: string };
  /** Dev/test-only artificial round-trip latency (ms) and ±jitter (ms per direction). */
  readonly emulation?: { readonly rttMs: number; readonly jitterMs: number; readonly seed?: number };
}

export class BotClient {
  readonly url: string;
  readonly name: string;

  playerId: string | null = null;
  seed = 0;
  tickHz = 30;
  snapshotHz = 15;
  latestSnapshot: SnapshotMessage | null = null;
  latestWireSnapshot: WireSnapshotMessage | null = null;
  onSnapshot: ((snap: SnapshotMessage) => void) | null = null;
  onWireSnapshot: ((wire: WireSnapshotMessage) => void) | null = null;
  readonly events: ServerGameEvent[] = [];
  snapshotCount = 0;
  bytesReceived = 0;
  seq = 0;

  /** Close code and reason once the server hung up. */
  closed: { readonly code: number; readonly reason: string } | null = null;

  private readonly login: BotClientOptions['login'];
  private ws: WebSocket | null = null;
  private readonly snapshotReconstructor = new SnapshotReconstructor();
  private connectedAtMs = 0;
  private readonly emulation: { readonly rttMs: number; readonly jitterMs: number };
  private jitterRngState: number;
  private lastSendDeliverMs = 0;
  private lastRecvDeliverMs = 0;
  private readonly pendingTimers = new Set<ReturnType<typeof setTimeout>>();

  constructor(opts: BotClientOptions) {
    this.url = opts.url;
    this.name = opts.name ?? 'bot';
    this.login = opts.login;
    this.emulation = {
      rttMs: Math.max(0, opts.emulation?.rttMs ?? 0),
      jitterMs: Math.max(0, opts.emulation?.jitterMs ?? 0),
    };
    this.jitterRngState = ((opts.emulation?.seed ?? 1337) ^ 0x9e3779b9) >>> 0;
  }

  /** Samples emulated delay preserving TCP FIFO ordering (WebSocket frames never reorder). */
  private sampleDelayMs(dir: 'send' | 'recv'): number {
    if (this.emulation.rttMs <= 0 && this.emulation.jitterMs <= 0) return 0;
    this.jitterRngState = (this.jitterRngState + 0x6d2b79f5) >>> 0;
    let t = this.jitterRngState;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    const u = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    const oneWay = this.emulation.rttMs * 0.5;
    const jitter = (u * 2 - 1) * this.emulation.jitterMs;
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

  get isOpen(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  get bytesPerSec(): number {
    if (this.connectedAtMs <= 0) return 0;
    const sec = Math.max(0.001, (performance.now() - this.connectedAtMs) / 1000);
    return this.bytesReceived / sec;
  }

  get selfSnapshot(): PlayerSnapshot | null {
    if (!this.latestSnapshot || !this.playerId) return null;
    return this.latestSnapshot.players.find((p) => p.id === this.playerId) ?? null;
  }

  async connect(timeoutMs = 5000): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(this.url);
      this.ws = ws;
      const timer = setTimeout(() => {
        ws.terminate();
        reject(new Error(`Bot ${this.name} connect timeout (${timeoutMs} ms)`));
      }, timeoutMs);

      ws.once('open', () => {
        clearTimeout(timer);
        this.connectedAtMs = performance.now();
        resolve();
      });
      ws.once('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
      ws.once('close', (code, reason) => {
        this.closed = { code, reason: reason.toString() };
      });
      ws.on('message', (data: RawData) => {
        const delay = this.sampleDelayMs('recv');
        if (delay > 0) {
          const t = setTimeout(() => {
            this.pendingTimers.delete(t);
            if (this.ws === ws) this.handleMessage(data);
          }, delay);
          this.pendingTimers.add(t);
        } else {
          this.handleMessage(data);
        }
      });
    });
  }

  async join(timeoutMs = 5000): Promise<string> {
    const earlierErrors = this.eventsOf('error').length;
    this.send({ v: PROTOCOL_VERSION, type: 'join', name: this.name, ...this.login });
    await this.waitUntil(() => this.playerId !== null || this.eventsOf('error').length > earlierErrors, timeoutMs, `Bot ${this.name} join ack`);
    if (this.playerId === null) throw new Error(`Join refused: ${this.eventsOf('error')[earlierErrors].code}`);
    return this.playerId!;
  }

  send(msg: ClientMessage): void {
    this.sendRaw(serializeMessage(msg));
  }

  sendRaw(payload: string): void {
    const ws = this.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    const delay = this.sampleDelayMs('send');
    if (delay > 0) {
      const t = setTimeout(() => {
        this.pendingTimers.delete(t);
        if (this.ws === ws && ws.readyState === WebSocket.OPEN) ws.send(payload);
      }, delay);
      this.pendingTimers.add(t);
    } else {
      ws.send(payload);
    }
  }

  act(action: ClientAction): void {
    this.send({ v: PROTOCOL_VERSION, type: 'action', action });
  }

  eventsOf<K extends ServerGameEvent['kind']>(kind: K): Array<Extract<ServerGameEvent, { kind: K }>> {
    return this.events.filter((e): e is Extract<ServerGameEvent, { kind: K }> => e.kind === kind);
  }

  sendInput(input: InputFrame): number {
    const seq = ++this.seq;
    this.send({ v: PROTOCOL_VERSION, type: 'input', seq, input });
    return seq;
  }

  async leave(timeoutMs = 3000): Promise<void> {
    if (!this.ws) return;
    const ws = this.ws;
    if (ws.readyState === WebSocket.CLOSED) return;
    const closed = new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        ws.terminate();
        resolve();
      }, timeoutMs);
      ws.once('close', () => {
        clearTimeout(timer);
        resolve();
      });
    });
    if (ws.readyState === WebSocket.OPEN) {
      this.send({ v: PROTOCOL_VERSION, type: 'leave' });
    }
    await closed;
  }

  disconnect(): void {
    for (const t of this.pendingTimers) clearTimeout(t);
    this.pendingTimers.clear();
    if (!this.ws) return;
    try {
      this.ws.close();
    } catch {
      // ignore
    }
    this.ws = null;
  }

  async waitUntil(predicate: () => boolean, timeoutMs = 10000, label = 'condition'): Promise<void> {
    const deadline = performance.now() + timeoutMs;
    while (!predicate()) {
      if (performance.now() > deadline) {
        throw new Error(`Timed out waiting for ${label} (${timeoutMs} ms)`);
      }
      await new Promise((r) => setTimeout(r, 15));
    }
  }

  private handleMessage(data: RawData): void {
    const raw = typeof data === 'string' ? data : data.toString('utf8');
    this.bytesReceived += Buffer.byteLength(raw, 'utf8');
    const parsed = parseServerMessage(raw);
    if (!parsed.ok) return;
    const msg = parsed.message;
    if (msg.type === 'snapshot') {
      this.latestWireSnapshot = msg;
      const fullSnap = this.snapshotReconstructor.apply(msg);
      this.latestSnapshot = fullSnap;
      this.snapshotCount++;
      this.onWireSnapshot?.(msg);
      this.onSnapshot?.(fullSnap);
    } else if (msg.type === 'event') {
      for (const ev of msg.events) {
        this.events.push(ev);
        if (ev.kind === 'joined') {
          this.playerId = ev.playerId;
          this.seed = ev.seed;
          this.tickHz = ev.tickHz;
          this.snapshotHz = ev.snapshotHz;
        }
      }
    }
  }
}

/**
 * Simple deterministic combat/wander input builder for headless bots:
 * walks toward `target` (if given) and attacks / fires slot 0 when in range.
 */
export function buildBotHunterInput(
  self: PlayerSnapshot | null,
  target: MonsterSnapshot | null,
  tick: number,
  orbitAngleOffset = 0,
  allowAttack = true,
): InputFrame {
  if (!self) {
    return { moveX: 0, moveZ: 0, sprint: false, jump: false, camYaw: 0, camPitch: 0.25 };
  }
  if (!target || !target.alive) {
    // Gentle patrol circle so bot stays active even when no monster is nearby
    const camYaw = orbitAngleOffset + tick * 0.03;
    return { moveX: 0, moveZ: -1, sprint: false, jump: false, camYaw, camPitch: 0.25 };
  }
  const dx = target.x - self.x;
  const dz = target.z - self.z;
  const dist = Math.hypot(dx, dz);
  // PlayerSim forward from camYaw with moveZ = -1 is (-sin(camYaw), -cos(camYaw))
  const camYaw = Math.atan2(-dx, -dz);
  const inMelee = dist <= 2.6;
  const inSpell = dist > 2.4 && dist <= 24;
  const swing = allowAttack && inMelee && tick % 5 === 0;
  // Slot 1 = Ma Lực Đạn (fast 28 m/s bolt, low cooldown), Slot 0 = Hỏa Cầu (orb + burn)
  let spellPresses: number[] | undefined;
  if (allowAttack && inSpell) {
    if (tick % 18 === 0) spellPresses = [0];
    else if (tick % 12 === 6) spellPresses = [1];
  }
  return {
    moveX: 0,
    moveZ: inMelee ? 0 : -1,
    sprint: dist > 4,
    jump: false,
    camYaw,
    camPitch: 0.25,
    attackPressed: swing,
    attackReleased: swing,
    spellPresses,
  };
}
