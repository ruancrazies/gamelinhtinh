/**
 * Per-viewer delta snapshots (`apps/server/src/snapshots.ts`): interest management, distance-tiered rates and the
 * binary encoding of `@shared/snapshotCodec`.
 *
 * Field values of an entity are kept in arrays that are never modified: an unchanged entity keeps its array from
 * frame to frame, and a viewer only remembers which array it was last sent. Encoded differences are cached per
 * (last sent, current) pair, so a crowd looking at the same entity costs one encoding instead of one per viewer.
 *
 * Viewers take turns: the state is captured once per snapshot interval and each tick of the interval serves its
 * share of them, which spreads the sending cost instead of piling it on one tick.
 */
import { round3 } from '@shared/numbers';
import type { NpcSnapshot } from '@shared/protocol';
import {
  ByteWriter,
  flattenSelf,
  MONSTER_SCHEMA,
  NPC_SCHEMA,
  OP_ENTER,
  OP_REMOVE,
  OP_UPDATE,
  PLAYER_SCHEMA,
  PROJECTILE_SCHEMA,
  quantize,
  SNAPSHOT_FRAME,
  writeSelf,
  type EntitySchema,
} from '@shared/snapshotCodec';
import type { WorldSim } from '@shared/worldSim';
import type { ServerConfig } from './config.ts';
import type { PlayerEntry } from './host.ts';
import { SparseInterestGrid } from './interestGrid.ts';

type Values = readonly number[];

interface Delta {
  readonly from: Values;
  readonly bytes: Uint8Array;
  /** Something besides the position changed: never held back by the distance tiers. */
  readonly urgent: boolean;
}

interface Tracked {
  readonly id: string;
  readonly netId: number;
  readonly statics: readonly string[];
  readonly bucket: number;
  x: number;
  z: number;
  values: Values;
  /** Encodings of the current `values`; dropped when they change. */
  whole: Uint8Array | null;
  deltas: Delta[];
  frame: number;
}

interface Sent {
  values: Values;
  /** Last frame in which the entity was in range. */
  seenFrame: number;
}

let nextTurn = 0;

/** What one viewer has been sent so far; the base every delta builds on. */
export class ViewState {
  /** Decides which tick of the snapshot interval serves this viewer. */
  readonly turn = nextTurn++;
  lastInputSeq = -1;
  lastInputTicks = 0;
  readonly pendingInputTickLog: Array<[number, number]> = [];
  self: readonly unknown[] | null = null;
  /** Players this viewer currently sees (scopes `playerLeft` events). */
  readonly knownPlayerIds = new Set<string>();
  readonly sent: ReadonlyArray<Map<number, Sent>> = [new Map(), new Map(), new Map(), new Map()];
}

const sameValues = (a: Values, b: Values): boolean => a.every((v, i) => v === b[i]);

/** Spreads the reduced-rate updates of distant entities over different frames. */
function bucketOf(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h & 3;
}

let nextNetId = 1;

/** One kind of entity: its current state and encodings, indexed by position. */
class Channel {
  private readonly tracked = new Map<string, Tracked>();
  readonly grid: SparseInterestGrid<Tracked>;
  private frame = 0;

  constructor(
    private readonly schema: EntitySchema,
    cellSize: number,
  ) {
    this.grid = new SparseInterestGrid(cellSize);
  }

  begin(): void {
    this.frame++;
    this.grid.clear();
  }

  put(id: string, x: number, z: number, entity: Readonly<Record<string, unknown>>): void {
    const values = quantize(this.schema, entity);
    let t = this.tracked.get(id);
    if (!t) {
      const statics = this.schema.statics.map((k) => String(entity[k]));
      t = { id, netId: nextNetId++, statics, bucket: bucketOf(id), x, z, values, whole: null, deltas: [], frame: 0 };
      this.tracked.set(id, t);
    } else if (!sameValues(values, t.values)) {
      t.values = values;
      t.whole = null;
      t.deltas = [];
    }
    t.x = x;
    t.z = z;
    t.frame = this.frame;
    this.grid.insert(t);
  }

  end(): void {
    for (const t of this.tracked.values()) if (t.frame !== this.frame) this.tracked.delete(t.id);
  }

  whole(t: Tracked): Uint8Array {
    if (t.whole) return t.whole;
    const w = new ByteWriter(128);
    w.uv(t.netId * 4 + OP_ENTER);
    w.str(t.id);
    for (const s of t.statics) w.str(s);
    for (const v of t.values) w.sv(v);
    return (t.whole = w.finish());
  }

  delta(t: Tracked, from: Values): Delta {
    const have = t.deltas.find((d) => d.from === from);
    if (have) return have;
    let mask = 0;
    for (let i = 0; i < from.length; i++) if (from[i] !== t.values[i]) mask |= 1 << i;
    const w = new ByteWriter(48);
    w.uv(t.netId * 4 + OP_UPDATE);
    w.uv(mask);
    for (let i = 0; i < from.length; i++) if (from[i] !== t.values[i]) w.sv(t.values[i] - from[i]);
    const d: Delta = { from, bytes: w.finish(), urgent: mask >> this.schema.motion !== 0 };
    t.deltas.push(d);
    return d;
  }
}

export class SnapshotBroadcaster {
  private readonly players: Channel;
  private readonly monsters: Channel;
  private readonly npcs: Channel;
  private readonly projectiles: Channel;
  /** In the order of `FRAME_SCHEMAS`. */
  private readonly channels: readonly Channel[];
  private readonly writer = new ByteWriter(16 * 1024);
  private seq = 0;
  private capturedTick = -Infinity;
  private capturedMs = 0;

  constructor(
    private readonly world: WorldSim,
    private readonly config: ServerConfig,
    private readonly intervalTicks: number,
    private readonly listNpcs: () => Iterable<NpcSnapshot> = () => [],
  ) {
    const cell = config.interestCellSize;
    this.players = new Channel(PLAYER_SCHEMA, cell);
    this.monsters = new Channel(MONSTER_SCHEMA, cell);
    this.npcs = new Channel(NPC_SCHEMA, cell);
    this.projectiles = new Channel(PROJECTILE_SCHEMA, cell);
    this.channels = [this.players, this.monsters, this.npcs, this.projectiles];
  }

  private capture(players: ReadonlyMap<string, PlayerEntry>): void {
    for (const c of this.channels) c.begin();
    for (const { id, name, sim } of players.values()) {
      this.players.put(id, sim.x, sim.z, {
        name,
        x: sim.x,
        y: sim.y,
        z: sim.z,
        yaw: sim.yaw,
        hp: sim.vitals.hp,
        maxHp: sim.vitals.maxHp,
        level: sim.progress.level,
        alive: sim.alive,
        action: sim.currentAction,
        attackIdx: sim.attackIdx,
        castingSlot: sim.caster.castingSlot,
        castProgress: sim.caster.castProgress,
        form: sim.effects.formKind,
        formLook: sim.form === 'disguise' ? sim.effects.formLook : 0,
      });
    }
    for (const m of this.world.monsters.monsters) {
      this.monsters.put(m.id, m.x, m.z, {
        defId: m.def.id,
        x: m.x,
        y: m.y,
        z: m.z,
        yaw: m.yaw,
        hp: m.vitals.hp,
        maxHp: m.vitals.maxHp,
        level: m.level,
        alive: m.alive,
        aiState: m.aiState,
        aggro: m.aggro,
        split: m.split,
        summoned: m.summoned,
        fight: this.world.monsters.fightStage(m),
        skill: m.skill?.id ?? '',
      });
    }
    for (const n of this.listNpcs()) this.npcs.put(n.id, n.x, n.z, n as unknown as Record<string, unknown>);
    for (const p of this.world.spells.projectiles) {
      const { x, y, z } = p.state;
      this.projectiles.put(p.id, x, z, { owner: 'spell', ownerId: p.casterId, kind: p.spell.id, element: p.spell.element, x, y: y ?? 0, z });
    }
    // Minions move like slow projectiles, so they travel in the same list.
    for (const m of this.world.spells.minions) {
      this.projectiles.put(m.id, m.x, m.z, { owner: 'spell', ownerId: m.casterId, kind: m.spell.id, element: m.spell.element, x: m.x, y: m.y, z: m.z });
    }
    for (const p of this.world.monsters.projectiles) {
      const { x, y, z } = p;
      this.projectiles.put(p.id, x, z, { owner: 'monster', ownerId: p.monsterId, kind: p.skill.id, element: p.skill.element, x, y, z });
    }
    for (const c of this.channels) c.end();
  }

  /** Call every tick. `players` is everyone in the world, `viewers` those with a live connection. */
  broadcast<V extends { readonly view: ViewState }>(
    players: ReadonlyMap<string, PlayerEntry>,
    viewers: ReadonlyMap<string, V>,
    send: (viewer: V, payload: Uint8Array) => void,
  ): void {
    if (viewers.size === 0) return;
    const { tick } = this.world;
    if (tick - this.capturedTick >= this.intervalTicks) {
      this.seq++;
      this.capture(players);
      this.capturedTick = tick;
      this.capturedMs = Math.round(round3(this.world.now) * 1000);
    }

    for (const [pid, viewer] of viewers) {
      if ((tick + viewer.view.turn) % this.intervalTicks !== 0) continue;
      const entry = players.get(pid);
      if (!entry) continue;
      const { view } = viewer;
      const w = this.writer;
      w.length = 0;
      w.u8(SNAPSHOT_FRAME);
      // The time of the entities below. The viewer's own state is current; it is matched by input, not by time.
      w.uv(this.capturedTick);
      w.uv(this.capturedMs);
      w.sv(view.lastInputSeq);
      w.uv(view.lastInputTicks);
      w.uv(view.pendingInputTickLog.length);
      let seq = view.lastInputSeq;
      for (const [s, ticks] of view.pendingInputTickLog) {
        w.sv(s - seq);
        w.uv(ticks);
        seq = s;
      }
      view.pendingInputTickLog.length = 0;

      const self = flattenSelf(entry.sim.exportState());
      if (view.self) w.u8(2);
      else {
        w.u8(1);
        w.str(pid);
        w.str(entry.name);
      }
      writeSelf(w, self, view.self);
      view.self = self;

      view.knownPlayerIds.clear();
      view.knownPlayerIds.add(pid);
      this.channels.forEach((channel, i) => this.writeEntities(w, channel, view.sent[i], entry, channel === this.players ? view : null));
      send(viewer, w.finish());
    }
  }

  private writeEntities(w: ByteWriter, channel: Channel, sent: Map<number, Sent>, me: PlayerEntry, seesPlayers: ViewState | null): void {
    const { x, z } = me.sim;
    const near2 = this.config.snapshotNearRadius ** 2;
    const mid2 = this.config.snapshotMidRadius ** 2;
    for (const t of channel.grid.queryRadius(x, z, this.config.interestRadius)) {
      if (seesPlayers) {
        if (t.id === me.id) continue; // the viewer's own state travels separately
        seesPlayers.knownPlayerIds.add(t.id);
      }
      const known = sent.get(t.netId);
      if (!known) {
        w.bytes(channel.whole(t));
        sent.set(t.netId, { values: t.values, seenFrame: this.seq });
        continue;
      }
      known.seenFrame = this.seq;
      if (known.values === t.values) continue;
      const delta = channel.delta(t, known.values);
      if (!delta.urgent) {
        // Position-only changes: full rate nearby, half rate at middle distance, a quarter beyond.
        const d2 = (t.x - x) ** 2 + (t.z - z) ** 2;
        const skip = d2 <= near2 ? 0 : d2 <= mid2 ? 1 : 3;
        if (((this.seq + t.bucket) & skip) !== 0) continue;
      }
      w.bytes(delta.bytes);
      known.values = t.values;
    }
    for (const [netId, s] of sent) {
      if (s.seenFrame === this.seq) continue;
      sent.delete(netId);
      w.uv(netId * 4 + OP_REMOVE);
    }
    w.u8(0);
  }
}
