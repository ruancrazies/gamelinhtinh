/**
 * Versioned JSON network protocol (`src/shared/protocol.ts`).
 * Pure TypeScript — zero Three.js, zero DOM, zero Node-only APIs.
 *
 * Client -> Server messages: strictly `join`, `leave`, `input` (NO debug/cheat commands).
 * Server -> Client messages: `snapshot` (with recipient `lastInputSeq`) and `event` batches.
 * Every inbound client message is strictly validated for size, protocol version, types, and bounds.
 */
import type { HitReaction } from './combat.ts';
import type { LootRoll } from './gameData.ts';
import type { MonsterAiState } from './monsterSim.ts';
import type { InputFrame, PlayerSimStateSnapshot, SimAction } from './playerSim.ts';
import { SPELL_BAR_CONFIG } from './spells.ts';

export const PROTOCOL_VERSION = 2 as const;

export const PROTOCOL_LIMITS = {
  /** Maximum UTF-8 byte length of a single client JSON frame. */
  maxClientMessageBytes: 2048,
  /** Maximum display name length in `join`. */
  maxNameLength: 32,
  /** Maximum spell press/release entries per single `InputFrame`. */
  maxSpellActionsPerInput: 8,
  /** Valid spell slot upper bound (exclusive). */
  maxSpellSlots: SPELL_BAR_CONFIG.keys.length,
} as const;

export type ProtocolErrorCode =
  | 'payload_too_large'
  | 'invalid_json'
  | 'version_mismatch'
  | 'invalid_message'
  | 'not_joined'
  | 'already_joined'
  | 'server_full'
  | 'rate_limited';

// --------------------------------------------------------------------------- Client -> Server

export interface JoinMessage {
  readonly v: typeof PROTOCOL_VERSION;
  readonly type: 'join';
  readonly name?: string;
}

export interface LeaveMessage {
  readonly v: typeof PROTOCOL_VERSION;
  readonly type: 'leave';
}

export interface InputMessage {
  readonly v: typeof PROTOCOL_VERSION;
  readonly type: 'input';
  /** Monotonic non-negative integer sequence number chosen by the client. */
  readonly seq: number;
  readonly input: InputFrame;
}

export type ClientMessage = JoinMessage | LeaveMessage | InputMessage;

// --------------------------------------------------------------------------- Server -> Client

export interface PlayerSnapshot {
  readonly id: string;
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly mp: number;
  readonly maxMp: number;
  readonly stamina: number;
  readonly level: number;
  readonly exp: number;
  readonly alive: boolean;
  readonly action: SimAction;
  readonly attackIdx: number;
  readonly castingSlot: number;
  readonly castProgress: number;
}

export interface MonsterSnapshot {
  readonly id: string;
  readonly defId: string;
  readonly level: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly alive: boolean;
  readonly aiState: MonsterAiState;
  readonly aggro: boolean;
  readonly split: boolean;
  readonly summoned: boolean;
}

export interface ProjectileSnapshot {
  readonly id: string;
  readonly owner: 'spell' | 'monster';
  readonly ownerId: string;
  readonly kind: string;
  readonly element: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** Number of server simulation ticks executed using client input sequence `seq`. */
export type InputTickEntry = readonly [seq: number, ticks: number];

export interface SnapshotMessage {
  readonly v: typeof PROTOCOL_VERSION;
  readonly type: 'snapshot';
  readonly tick: number;
  readonly serverTime: number;
  /** Last client `input.seq` processed for the receiving player (`-1` before first input). */
  readonly lastInputSeq: number;
  /** Total server ticks executed so far using `lastInputSeq` (1 normally; >1 if next packet arrived late). */
  readonly lastInputTicks: number;
  /** Per-sequence server tick counts executed since the previous snapshot (`[seq, ticks][]`). */
  readonly inputTickLog?: readonly InputTickEntry[];
  /** Recipient's own authoritative player ID. */
  readonly selfId: string;
  /** Full authoritative `PlayerSim` state sent ONLY to the recipient for prediction reconciliation. */
  readonly selfState?: PlayerSimStateSnapshot;
  readonly players: readonly PlayerSnapshot[];
  readonly monsters: readonly MonsterSnapshot[];
  readonly projectiles: readonly ProjectileSnapshot[];
}

export type ServerGameEvent =
  | {
      readonly kind: 'joined';
      readonly playerId: string;
      readonly name: string;
      readonly seed: number;
      readonly tickHz: number;
      readonly snapshotHz: number;
    }
  | { readonly kind: 'error'; readonly code: ProtocolErrorCode; readonly message: string }
  | { readonly kind: 'playerJoined'; readonly playerId: string; readonly name: string; readonly x: number; readonly y: number; readonly z: number }
  | { readonly kind: 'playerLeft'; readonly playerId: string }
  | {
      readonly kind: 'attackSlash';
      readonly playerId: string;
      readonly attackIndex: number;
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly yaw: number;
      readonly range: number;
      readonly arc: number;
      readonly reaction: HitReaction;
    }
  | {
      readonly kind: 'damage';
      readonly attackerId: string;
      readonly targetId: string;
      readonly amount: number;
      readonly isCrit: boolean;
      readonly blocked: boolean;
      readonly killed: boolean;
      readonly isDot: boolean;
      readonly element?: string;
      readonly x: number;
      readonly y: number;
      readonly z: number;
    }
  | { readonly kind: 'playerDied'; readonly playerId: string; readonly x: number; readonly y: number; readonly z: number }
  | { readonly kind: 'playerRespawned'; readonly playerId: string; readonly x: number; readonly y: number; readonly z: number; readonly yaw: number }
  | {
      readonly kind: 'spellImpact';
      readonly casterId: string;
      readonly spellId: string;
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly splashRadius: number;
      readonly hitAny: boolean;
    }
  | {
      readonly kind: 'monsterKilled';
      readonly monsterId: string;
      readonly defId: string;
      readonly level: number;
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly killerId: string | null;
      readonly exp: number;
      readonly loot: readonly LootRoll[];
    }
  | {
      readonly kind: 'monsterSlash';
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly yaw: number;
      readonly range: number;
      readonly arc: number;
      readonly element: string;
    }
  | {
      readonly kind: 'expGained';
      readonly playerId: string;
      readonly amount: number;
      readonly level: number;
      readonly exp: number;
      readonly gainedLevels: number;
    };

export interface EventMessage {
  readonly v: typeof PROTOCOL_VERSION;
  readonly type: 'event';
  readonly tick: number;
  readonly events: readonly ServerGameEvent[];
}

export type ServerMessage = SnapshotMessage | EventMessage;

// --------------------------------------------------------------------------- Encoding & Validation

/** Pure ES2022 UTF-8 byte length calculation (no DOM TextEncoder / Node Buffer). */
export function utf8ByteLength(str: string): number {
  let bytes = 0;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code <= 0x7f) {
      bytes += 1;
    } else if (code <= 0x7ff) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff) {
      // Surrogate pair => 4 UTF-8 bytes
      bytes += 4;
      i++;
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

export function serializeMessage(msg: ClientMessage | ServerMessage): string {
  return JSON.stringify(msg);
}

export type ParseResult<T> =
  | { readonly ok: true; readonly message: T }
  | { readonly ok: false; readonly code: ProtocolErrorCode; readonly error: string };

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function clamp(n: number, min: number, max: number): number {
  return n < min ? min : n > max ? max : n;
}

function parseSpellSlotList(raw: unknown, field: string): { ok: true; slots?: number[] } | { ok: false; error: string } {
  if (raw === undefined) return { ok: true };
  if (!Array.isArray(raw)) return { ok: false, error: `${field} must be an array` };
  if (raw.length > PROTOCOL_LIMITS.maxSpellActionsPerInput) {
    return { ok: false, error: `${field} exceeds max length ${PROTOCOL_LIMITS.maxSpellActionsPerInput}` };
  }
  const out: number[] = [];
  for (const item of raw) {
    if (typeof item !== 'number' || !Number.isInteger(item) || item < 0 || item >= PROTOCOL_LIMITS.maxSpellSlots) {
      return { ok: false, error: `${field} contains invalid slot index` };
    }
    out.push(item);
  }
  return { ok: true, slots: out };
}

/** Validates and sanitizes an untrusted client `InputFrame`. Rejects NaN, Infinity, and bad types. */
export function validateInputFrame(raw: unknown): { ok: true; input: InputFrame } | { ok: false; error: string } {
  if (!isRecord(raw)) return { ok: false, error: 'input must be an object' };
  if (!isFiniteNum(raw.moveX) || !isFiniteNum(raw.moveZ)) {
    return { ok: false, error: 'moveX and moveZ must be finite numbers' };
  }
  if (typeof raw.sprint !== 'boolean' || typeof raw.jump !== 'boolean') {
    return { ok: false, error: 'sprint and jump must be booleans' };
  }
  if (!isFiniteNum(raw.camYaw) || !isFiniteNum(raw.camPitch)) {
    return { ok: false, error: 'camYaw and camPitch must be finite numbers' };
  }
  if (raw.attackPressed !== undefined && typeof raw.attackPressed !== 'boolean') {
    return { ok: false, error: 'attackPressed must be a boolean' };
  }
  if (raw.attackReleased !== undefined && typeof raw.attackReleased !== 'boolean') {
    return { ok: false, error: 'attackReleased must be a boolean' };
  }
  if (raw.dodgePressed !== undefined && typeof raw.dodgePressed !== 'boolean') {
    return { ok: false, error: 'dodgePressed must be a boolean' };
  }
  const presses = parseSpellSlotList(raw.spellPresses, 'spellPresses');
  if (!presses.ok) return presses;
  const releases = parseSpellSlotList(raw.spellReleases, 'spellReleases');
  if (!releases.ok) return releases;

  const input: InputFrame = {
    moveX: clamp(raw.moveX, -1, 1),
    moveZ: clamp(raw.moveZ, -1, 1),
    sprint: raw.sprint,
    jump: raw.jump,
    camYaw: Math.atan2(Math.sin(raw.camYaw), Math.cos(raw.camYaw)),
    camPitch: clamp(raw.camPitch, -1.5, 1.5),
    attackPressed: raw.attackPressed,
    attackReleased: raw.attackReleased,
    dodgePressed: raw.dodgePressed,
    spellPresses: presses.slots,
    spellReleases: releases.slots,
  };
  return { ok: true, input };
}

/**
 * Strictly parses and validates a raw JSON string received from a client socket.
 * Rejects oversized frames, version mismatches, unknown/debug message types, and invalid inputs.
 */
export function parseClientMessage(
  raw: string,
  maxBytes: number = PROTOCOL_LIMITS.maxClientMessageBytes,
): ParseResult<ClientMessage> {
  if (utf8ByteLength(raw) > maxBytes) {
    return { ok: false, code: 'payload_too_large', error: `Message exceeds ${maxBytes} bytes` };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, code: 'invalid_json', error: 'Malformed JSON payload' };
  }
  if (!isRecord(parsed)) {
    return { ok: false, code: 'invalid_message', error: 'Payload must be a JSON object' };
  }
  if (parsed.v !== PROTOCOL_VERSION) {
    return {
      ok: false,
      code: 'version_mismatch',
      error: `Unsupported protocol version (expected ${PROTOCOL_VERSION})`,
    };
  }

  switch (parsed.type) {
    case 'join': {
      let name: string | undefined;
      if (parsed.name !== undefined) {
        if (typeof parsed.name !== 'string') {
          return { ok: false, code: 'invalid_message', error: 'join.name must be a string' };
        }
        const trimmed = parsed.name.trim();
        if (trimmed.length > PROTOCOL_LIMITS.maxNameLength) {
          return {
            ok: false,
            code: 'invalid_message',
            error: `join.name exceeds ${PROTOCOL_LIMITS.maxNameLength} chars`,
          };
        }
        if (trimmed.length > 0) name = trimmed;
      }
      return { ok: true, message: { v: PROTOCOL_VERSION, type: 'join', name } };
    }
    case 'leave':
      return { ok: true, message: { v: PROTOCOL_VERSION, type: 'leave' } };
    case 'input': {
      if (typeof parsed.seq !== 'number' || !Number.isSafeInteger(parsed.seq) || parsed.seq < 0) {
        return { ok: false, code: 'invalid_message', error: 'input.seq must be a non-negative safe integer' };
      }
      const validated = validateInputFrame(parsed.input);
      if (!validated.ok) {
        return { ok: false, code: 'invalid_message', error: validated.error };
      }
      return {
        ok: true,
        message: { v: PROTOCOL_VERSION, type: 'input', seq: parsed.seq, input: validated.input },
      };
    }
    default:
      return { ok: false, code: 'invalid_message', error: 'Unknown or disallowed client message type' };
  }
}

/** Parses a server message on the client / bot side. */
export function parseServerMessage(raw: string): ParseResult<ServerMessage> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, code: 'invalid_json', error: 'Malformed server JSON payload' };
  }
  if (!isRecord(parsed)) {
    return { ok: false, code: 'invalid_message', error: 'Server payload must be a JSON object' };
  }
  if (parsed.v !== PROTOCOL_VERSION) {
    return { ok: false, code: 'version_mismatch', error: 'Server protocol version mismatch' };
  }
  if (parsed.type === 'snapshot' && isFiniteNum(parsed.tick) && typeof parsed.selfId === 'string') {
    return { ok: true, message: parsed as unknown as SnapshotMessage };
  }
  if (parsed.type === 'event' && isFiniteNum(parsed.tick) && Array.isArray(parsed.events)) {
    return { ok: true, message: parsed as unknown as EventMessage };
  }
  return { ok: false, code: 'invalid_message', error: 'Unknown server message type' };
}
