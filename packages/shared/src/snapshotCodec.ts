/**
 * Binary world snapshots (`packages/shared/src/snapshotCodec.ts`): one WebSocket binary frame per snapshot.
 *
 * Entities are described by schemas shared with the server encoder. An entity is sent whole when it enters the
 * viewer's range, then only as differences from what that viewer was last sent, addressed by a small number.
 * WebSocket delivery is reliable and ordered, so the receiver always holds the base a difference refers to.
 *
 *   frame   := 1:u8 tick serverMs:uv lastInputSeq:sv lastInputTicks:uv log n*(seqDelta:sv ticks:uv) self entities*4
 *   self    := 0 | 1 selfId name mask values (whole state) | 2 mask values (changed fields only)
 *   entities:= (head:uv ...)* 0      head = netId * 4 + op
 *   enter   := id statics* fields*   update := mask:uv fields*   remove := (nothing)
 *
 * uv / sv are unsigned / zigzag varints. Quantised fields travel as integer differences.
 */
import type { MonsterAiState } from './monsterSim.ts';
import { createPlayerEffects, restoreEffects } from './playerEffects.ts';
import type { PlayerSimStateSnapshot, SimAction } from './playerSim.ts';
import type { SpellCasterStateSnapshot } from './spells.ts';
import {
  PROTOCOL_VERSION,
  type MonsterSnapshot,
  type NpcAnim,
  type NpcSnapshot,
  type PlayerSnapshot,
  type ProjectileSnapshot,
  type SnapshotMessage,
} from './protocol.ts';

export const SNAPSHOT_FRAME = 1;

export const OP_ENTER = 1;
export const OP_UPDATE = 2;
export const OP_REMOVE = 3;

const ACTIONS: readonly SimAction[] = ['idle', 'walk', 'run', 'dodge', 'attack', 'cast', 'flinch', 'stagger', 'death', 'rise', 'air', 'swim'];
const AI_STATES: readonly MonsterAiState[] = ['idle', 'hidden', 'chase', 'windup', 'dash', 'recover', 'flee', 'return', 'flinch', 'knockdown', 'dead'];
const NPC_ANIMS: readonly NpcAnim[] = ['idle', 'walk', 'run', 'windup', 'attack', 'hit', 'captive', 'dead'];

/** `cm` = hundredths, `int` = as is, `bool` = 0/1, a list = index into it. */
export type FieldKind = 'cm' | 'int' | 'bool' | readonly string[];

export interface EntitySchema {
  /** Strings that never change while the entity exists. */
  readonly statics: readonly string[];
  /** Changing fields. The first `motion` of them may be sent at a lower rate to distant viewers. */
  readonly fields: ReadonlyArray<readonly [name: string, kind: FieldKind]>;
  readonly motion: number;
}

const MOTION: EntitySchema['fields'] = [
  ['x', 'cm'],
  ['y', 'cm'],
  ['z', 'cm'],
  ['yaw', 'cm'],
];

export const PLAYER_SCHEMA: EntitySchema = {
  statics: ['name'],
  motion: 4,
  fields: [
    ...MOTION,
    ['hp', 'cm'],
    ['maxHp', 'int'],
    ['level', 'int'],
    ['alive', 'bool'],
    ['action', ACTIONS],
    ['attackIdx', 'int'],
    ['castingSlot', 'int'],
    ['castProgress', 'cm'],
    ['form', 'int'],
    ['formLook', 'int'],
  ],
};

export const MONSTER_SCHEMA: EntitySchema = {
  statics: ['defId'],
  motion: 4,
  fields: [
    ...MOTION,
    ['hp', 'cm'],
    ['maxHp', 'int'],
    ['level', 'int'],
    ['alive', 'bool'],
    ['aiState', AI_STATES],
    ['aggro', 'bool'],
    ['split', 'bool'],
    ['summoned', 'bool'],
    ['fight', 'int'],
  ],
};

export const NPC_SCHEMA: EntitySchema = {
  statics: ['name', 'role', 'side'],
  motion: 4,
  fields: [...MOTION, ['hp', 'cm'], ['maxHp', 'int'], ['alive', 'bool'], ['anim', NPC_ANIMS]],
};

export const PROJECTILE_SCHEMA: EntitySchema = {
  statics: ['owner', 'ownerId', 'kind', 'element'],
  motion: 3,
  fields: MOTION.slice(0, 3),
};

/** Order of the entity lists inside a frame. */
export const FRAME_SCHEMAS = [PLAYER_SCHEMA, MONSTER_SCHEMA, NPC_SCHEMA, PROJECTILE_SCHEMA] as const;

/** Turns an entity's fields into the integers that travel. */
export function quantize(schema: EntitySchema, entity: Readonly<Record<string, unknown>>): number[] {
  return schema.fields.map(([name, kind]) => {
    const v = entity[name];
    if (kind === 'cm') return Math.round((v as number) * 100);
    if (kind === 'int') return v as number;
    if (kind === 'bool') return v ? 1 : 0;
    return Math.max(0, kind.indexOf(v as string));
  });
}

function dequantize(kind: FieldKind, n: number): unknown {
  if (kind === 'cm') return n / 100;
  if (kind === 'int') return n;
  if (kind === 'bool') return n !== 0;
  return kind[n];
}

// --------------------------------------------------------------------------- bytes

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export class ByteWriter {
  private buf: Uint8Array;
  private view: DataView;
  length = 0;

  constructor(capacity = 1024) {
    this.buf = new Uint8Array(capacity);
    this.view = new DataView(this.buf.buffer);
  }

  private reserve(n: number): void {
    if (this.length + n <= this.buf.length) return;
    const next = new Uint8Array(Math.max(this.buf.length * 2, this.length + n));
    next.set(this.buf.subarray(0, this.length));
    this.buf = next;
    this.view = new DataView(next.buffer);
  }

  u8(v: number): void {
    this.reserve(1);
    this.buf[this.length++] = v;
  }

  /** Unsigned varint, exact up to 2^53. */
  uv(v: number): void {
    this.reserve(8);
    while (v >= 0x80) {
      this.buf[this.length++] = (v % 0x80) | 0x80;
      v = Math.floor(v / 0x80);
    }
    this.buf[this.length++] = v;
  }

  sv(v: number): void {
    this.uv(v < 0 ? -v * 2 - 1 : v * 2);
  }

  str(s: string): void {
    const bytes = encoder.encode(s);
    this.uv(bytes.length);
    this.bytes(bytes);
  }

  bytes(b: Uint8Array): void {
    this.reserve(b.length);
    this.buf.set(b, this.length);
    this.length += b.length;
  }

  /** Any plain value, losslessly; numbers take the shortest of several exact forms. */
  value(v: unknown): void {
    if (typeof v === 'number') {
      if (Object.is(v, 0)) this.u8(0);
      else if (Number.isInteger(v) && v >= -128 && v < 128 && v !== 0) {
        this.u8(1);
        this.u8(v & 0xff);
      } else if (Math.fround(v) === v) {
        this.reserve(5);
        this.buf[this.length] = 2;
        this.view.setFloat32(this.length + 1, v, true);
        this.length += 5;
      } else {
        this.reserve(9);
        this.buf[this.length] = 3;
        this.view.setFloat64(this.length + 1, v, true);
        this.length += 9;
      }
    } else if (typeof v === 'boolean') this.u8(v ? 5 : 4);
    else if (v === null) this.u8(6);
    else if (typeof v === 'string') {
      this.u8(7);
      this.str(v);
    } else if (Array.isArray(v)) {
      this.u8(8);
      this.uv(v.length);
      for (const x of v) this.value(x);
    } else this.u8(9);
  }

  /** A copy of what was written. */
  finish(): Uint8Array {
    return this.buf.slice(0, this.length);
  }
}

export class ByteReader {
  private readonly view: DataView;
  private pos = 0;

  constructor(private readonly buf: Uint8Array) {
    this.view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  }

  u8(): number {
    if (this.pos >= this.buf.length) throw new RangeError('snapshot frame ended early');
    return this.buf[this.pos++];
  }

  uv(): number {
    let out = 0;
    let scale = 1;
    for (;;) {
      const b = this.u8();
      out += (b & 0x7f) * scale;
      if (b < 0x80) return out;
      scale *= 0x80;
    }
  }

  sv(): number {
    const v = this.uv();
    return v % 2 === 1 ? -(v + 1) / 2 : v / 2;
  }

  str(): string {
    const n = this.uv();
    if (this.pos + n > this.buf.length) throw new RangeError('snapshot frame ended early');
    const s = decoder.decode(this.buf.subarray(this.pos, this.pos + n));
    this.pos += n;
    return s;
  }

  value(): unknown {
    switch (this.u8()) {
      case 0:
        return 0;
      case 1:
        return (this.u8() << 24) >> 24;
      case 2: {
        const v = this.view.getFloat32(this.pos, true);
        this.pos += 4;
        return v;
      }
      case 3: {
        const v = this.view.getFloat64(this.pos, true);
        this.pos += 8;
        return v;
      }
      case 4:
        return false;
      case 5:
        return true;
      case 6:
        return null;
      case 7:
        return this.str();
      case 8: {
        const out: unknown[] = [];
        for (let n = this.uv(); n > 0; n--) out.push(this.value());
        return out;
      }
      default:
        return undefined;
    }
  }
}

// --------------------------------------------------------------------------- own state

type SelfField = Exclude<keyof PlayerSimStateSnapshot, 'caster'>;
type CasterField = keyof SpellCasterStateSnapshot;

// Written as records so that a field added to either interface fails to compile until it is listed here.
const SELF_FIELDS = Object.keys({
  spawned: 1, x: 1, y: 1, z: 1, yaw: 1, camYaw: 1, camPitch: 1, vy: 1, grounded: 1, swimming: 1, breath: 1, drowning: 1, ridingLandmarkId: 1, airVx: 1, airVz: 1,
  platformVx: 1, platformVy: 1, platformVz: 1, walkPhase: 1, walkAmount: 1, recoveryTime: 1, castAnim: 1, hp: 1, maxHp: 1,
  stamina: 1, staminaDelay: 1, sinceHit: 1, stagger: 1, staggerDuration: 1, invuln: 1, dodgeTime: 1, dodgeDirX: 1, dodgeDirZ: 1,
  dodgeBack: 1, kx: 1, kz: 1, dead: 1, deathTimer: 1, effects: 1, attackIdx: 1, attackTime: 1, hitResolved: 1, comboTimer: 1, nextIdx: 1,
  queued: 1, attackPressed: 1, lastMoving: 1, lastSprinting: 1, level: 1, exp: 1,
} satisfies Record<SelfField, 1>) as SelfField[];

const CASTER_FIELDS = Object.keys({
  mana: 1, maxMana: 1, manaDelay: 1, cooldowns: 1, held: 1, heldTier: 1, tickAcc: 1, heldTime: 1, loadout: 1, castSlot: 1, castTier: 1, castElapsed: 1,
  castDuration: 1, castReadyEmitted: 1, context: 1,
} satisfies Record<CasterField, 1>) as CasterField[];

const SELF_FIELD_COUNT = SELF_FIELDS.length + CASTER_FIELDS.length;
const MASK_BYTES = Math.ceil(SELF_FIELD_COUNT / 8);

export function flattenSelf(s: PlayerSimStateSnapshot): unknown[] {
  return [...SELF_FIELDS.map((k) => s[k]), ...CASTER_FIELDS.map((k) => s.caster[k])];
}

function unflattenSelf(values: readonly unknown[]): PlayerSimStateSnapshot {
  const out: Record<string, unknown> = {};
  SELF_FIELDS.forEach((k, i) => (out[k] = values[i]));
  const caster: Record<string, unknown> = {};
  CASTER_FIELDS.forEach((k, i) => (caster[k] = values[SELF_FIELDS.length + i]));
  caster.cooldowns = [...(caster.cooldowns as number[])];
  caster.loadout = [...(caster.loadout as (string | null)[])];
  out.caster = caster;
  return out as unknown as PlayerSimStateSnapshot;
}

function sameValue(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => v === b[i]);
  return a === b;
}

/** Writes the fields that differ from `prev` (all of them when there is no `prev`). */
export function writeSelf(w: ByteWriter, cur: readonly unknown[], prev: readonly unknown[] | null): void {
  const changed: number[] = [];
  const mask = new Uint8Array(MASK_BYTES);
  for (let i = 0; i < SELF_FIELD_COUNT; i++) {
    if (prev && sameValue(cur[i], prev[i])) continue;
    changed.push(i);
    mask[i >> 3] |= 1 << (i & 7);
  }
  w.bytes(mask);
  for (const i of changed) w.value(cur[i]);
}

function readSelf(r: ByteReader, prev: readonly unknown[] | null): unknown[] {
  const mask = Array.from({ length: MASK_BYTES }, () => r.u8());
  const out = prev ? [...prev] : new Array<unknown>(SELF_FIELD_COUNT);
  for (let i = 0; i < SELF_FIELD_COUNT; i++) {
    if (mask[i >> 3] & (1 << (i & 7))) out[i] = r.value();
  }
  return out;
}

// --------------------------------------------------------------------------- decoding

function deriveSelfAction(s: PlayerSimStateSnapshot): SimAction {
  if (s.dead) return 'death';
  if (s.dodgeTime > 0) return 'dodge';
  if (s.stagger > 0) return 'stagger';
  if (s.attackIdx >= 0) return 'attack';
  if (s.recoveryTime > 0) return 'rise';
  if (s.caster.held >= 0 || s.caster.castSlot >= 0 || s.castAnim > 0) return 'cast';
  if (s.swimming) return 'swim';
  if (!s.grounded) return 'air';
  if (s.lastMoving) return s.lastSprinting ? 'run' : 'walk';
  return 'idle';
}

function deriveSelfSnapshot(id: string, name: string, s: PlayerSimStateSnapshot): PlayerSnapshot {
  const c = s.caster;
  const effects = createPlayerEffects();
  restoreEffects(effects, s.effects);
  return {
    id,
    name,
    x: s.x,
    y: s.y,
    z: s.z,
    yaw: s.yaw,
    hp: s.hp,
    maxHp: s.maxHp,
    level: s.level,
    alive: !s.dead,
    action: deriveSelfAction(s),
    attackIdx: s.attackIdx,
    castingSlot: c.castSlot >= 0 ? c.castSlot : c.held,
    castProgress: c.castSlot < 0 ? 0 : c.castDuration <= 0 ? 1 : Math.min(1, c.castElapsed / c.castDuration),
    form: effects.formKind,
    formLook: effects.formLook,
  };
}

interface Known {
  readonly values: number[];
  entity: Record<string, unknown>;
}

/** What the last frame changed; for tests and telemetry. */
export interface FrameSummary {
  readonly bytes: number;
  readonly selfWhole: boolean;
  readonly entered: string[];
  readonly updated: string[];
  readonly removed: string[];
}

/** Receiver of one connection's snapshot frames. Returned entities are never modified later. */
export class SnapshotDecoder {
  lastFrame: FrameSummary | null = null;
  private selfId = '';
  private selfName = '';
  private self: unknown[] | null = null;
  private readonly known = FRAME_SCHEMAS.map(() => new Map<number, Known>());

  apply(frame: Uint8Array): SnapshotMessage {
    const r = new ByteReader(frame);
    if (r.u8() !== SNAPSHOT_FRAME) throw new RangeError('not a snapshot frame');
    const tick = r.uv();
    const serverTime = r.uv() / 1000;
    const lastInputSeq = r.sv();
    const lastInputTicks = r.uv();
    const inputTickLog: Array<[number, number]> = [];
    for (let n = r.uv(), seq = lastInputSeq; n > 0; n--) {
      seq += r.sv();
      inputTickLog.push([seq, r.uv()]);
    }

    const selfKind = r.u8();
    if (selfKind === 1) {
      this.selfId = r.str();
      this.selfName = r.str();
      this.self = readSelf(r, null);
    } else if (selfKind === 2) {
      this.self = readSelf(r, this.self);
    }

    const summary: FrameSummary = { bytes: frame.length, selfWhole: selfKind === 1, entered: [], updated: [], removed: [] };
    FRAME_SCHEMAS.forEach((schema, i) => this.readEntities(r, schema, this.known[i], summary));
    this.lastFrame = summary;

    const [players, monsters, npcs, projectiles] = this.known.map((m) => [...m.values()].map((k) => k.entity));
    const selfState = this.self ? unflattenSelf(this.self) : undefined;
    return {
      v: PROTOCOL_VERSION,
      type: 'snapshot',
      tick,
      serverTime,
      lastInputSeq,
      lastInputTicks,
      inputTickLog,
      selfId: this.selfId,
      selfState,
      players: [...(selfState ? [deriveSelfSnapshot(this.selfId, this.selfName, selfState)] : []), ...(players as unknown as PlayerSnapshot[])],
      monsters: monsters as unknown as MonsterSnapshot[],
      npcs: npcs as unknown as NpcSnapshot[],
      projectiles: projectiles as unknown as ProjectileSnapshot[],
    };
  }

  private readEntities(r: ByteReader, schema: EntitySchema, known: Map<number, Known>, summary: FrameSummary): void {
    for (let head = r.uv(); head !== 0; head = r.uv()) {
      const netId = Math.floor(head / 4);
      const op = head % 4;
      if (op === OP_REMOVE) {
        const gone = known.get(netId);
        if (gone) summary.removed.push(gone.entity.id as string);
        known.delete(netId);
        continue;
      }
      let k: Known;
      let mask: number;
      if (op === OP_ENTER) {
        const entity: Record<string, unknown> = { id: r.str() };
        for (const name of schema.statics) entity[name] = r.str();
        k = { values: schema.fields.map(() => 0), entity };
        known.set(netId, k);
        mask = -1;
        summary.entered.push(entity.id as string);
      } else {
        const have = known.get(netId);
        if (!have) throw new RangeError(`update for unknown entity ${netId}`);
        k = have;
        k.entity = { ...k.entity };
        mask = r.uv();
        summary.updated.push(k.entity.id as string);
      }
      schema.fields.forEach(([name, kind], i) => {
        if (!(mask & (1 << i))) return;
        k.values[i] += r.sv();
        k.entity[name] = dequantize(kind, k.values[i]);
      });
    }
  }
}
