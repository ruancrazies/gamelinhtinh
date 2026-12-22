/**
 * Versioned JSON network protocol (`src/shared/protocol.ts`).
 * Pure TypeScript — zero Three.js, zero DOM, zero Node-only APIs.
 *
 * Client -> Server messages: strictly `join`, `leave`, `input`, `action` (NO debug/cheat commands).
 * Server -> Client messages: `snapshot` (with recipient `lastInputSeq`) and `event` batches.
 * Every inbound client message is strictly validated for size, protocol version, types, and bounds.
 */
import type { HitReaction } from './combat.ts';
import type { LootRoll } from './gameData.ts';
import type { MonsterAiState } from './monsterSim.ts';
import type { InputFrame, PlayerSimStateSnapshot, SimAction } from './playerSim.ts';
import { SPELL_BAR_CONFIG, type SpellCasterStateSnapshot } from './spells.ts';

export const PROTOCOL_VERSION = 4 as const;

export const PROTOCOL_LIMITS = {
  /** Maximum UTF-8 byte length of a single client JSON frame. */
  maxClientMessageBytes: 2048,
  /** Maximum display name length in `join`. */
  maxNameLength: 32,
  /** Maximum spell press/release entries per single `InputFrame`. */
  maxSpellActionsPerInput: 8,
  /** Valid spell slot upper bound (exclusive). */
  maxSpellSlots: SPELL_BAR_CONFIG.keys.length,
  /** Maximum characters of one chat line. */
  maxChatLength: 200,
  /** Maximum items named by one action (trade offer, stash move). */
  maxItemsPerAction: 40,
  /** Longest entity / item / token string accepted from a client. */
  maxIdLength: 64,
} as const;

export type ProtocolErrorCode =
  | 'payload_too_large'
  | 'invalid_json'
  | 'version_mismatch'
  | 'invalid_message'
  | 'not_joined'
  | 'already_joined'
  | 'server_full'
  | 'rate_limited'
  | 'auth_required'
  | 'auth_failed'
  | 'character_busy'
  | 'replaced'
  | 'server_error'
  | 'action_failed';

// --------------------------------------------------------------------------- Client -> Server

export interface JoinMessage {
  readonly v: typeof PROTOCOL_VERSION;
  readonly type: 'join';
  /** Guest display name; ignored when joining with a character. */
  readonly name?: string;
  /** Session token from `POST /api/login`. */
  readonly token?: string;
  readonly characterId?: string;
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

export type ChatChannel = 'near' | 'party' | 'world';

/** Everything a player can ask for besides moving and fighting. The server decides whether it happens. */
export type ClientAction =
  | { readonly kind: 'pickup'; readonly sackId: string }
  | { readonly kind: 'moveItems'; readonly itemIds: readonly string[]; readonly to: 'bag' | 'stash' }
  | { readonly kind: 'chat'; readonly channel: ChatChannel; readonly text: string }
  | { readonly kind: 'partyInvite'; readonly targetId: string }
  | { readonly kind: 'partyAnswer'; readonly fromId: string; readonly accept: boolean }
  | { readonly kind: 'partyKick'; readonly targetId: string }
  | { readonly kind: 'partyLeave' }
  | { readonly kind: 'duelRequest'; readonly targetId: string; readonly team: boolean }
  | { readonly kind: 'duelAnswer'; readonly fromId: string; readonly accept: boolean }
  | { readonly kind: 'duelForfeit' }
  | { readonly kind: 'tradeRequest'; readonly targetId: string }
  | { readonly kind: 'tradeAnswer'; readonly fromId: string; readonly accept: boolean }
  | { readonly kind: 'tradeOffer'; readonly itemIds: readonly string[] }
  /** `revision` is the offer state the player saw, so a last-moment change cannot be confirmed by accident. */
  | { readonly kind: 'tradeConfirm'; readonly revision: number }
  | { readonly kind: 'tradeCancel' };

export interface ActionMessage {
  readonly v: typeof PROTOCOL_VERSION;
  readonly type: 'action';
  readonly action: ClientAction;
}

export type ClientMessage = JoinMessage | LeaveMessage | InputMessage | ActionMessage;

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

/** Delta-encoded entity snapshots on the wire (v3): static fields sent on enter or change only. */
export type PlayerDelta = { readonly id: string } & Partial<Omit<PlayerSnapshot, 'id'>>;
export type MonsterDelta = { readonly id: string } & Partial<Omit<MonsterSnapshot, 'id'>>;
export type ProjectileDelta = { readonly id: string } & Partial<Omit<ProjectileSnapshot, 'id'>>;
export type CasterStateDelta = Partial<SpellCasterStateSnapshot>;
export type PlayerSimStateDelta = Partial<Omit<PlayerSimStateSnapshot, 'caster'>> & {
  readonly caster?: CasterStateDelta;
};

/**
 * Reconstructed full snapshot view exposed to client rendering, prediction, and bots
 * after applying a v3 wire delta snapshot via `SnapshotReconstructor`.
 */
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

/**
 * Wire-format v3 delta snapshot message transmitted by `GameServer`:
 *   - Static fields (`name`, `defId`, `level`, `maxHp`, `split`, `summoned`, projectile metadata)
 *     are sent only when an entity first enters view or changes.
 *   - Only changed fields are emitted; unchanged entities are omitted.
 *   - `selfState` is full on the first snapshot and sent as `selfStateDelta` thereafter.
 *   - Entities leaving view or despawning are listed in `removed*` arrays.
 */
export interface WireSnapshotMessage {
  readonly v: typeof PROTOCOL_VERSION;
  readonly type: 'snapshot';
  readonly tick: number;
  readonly serverTime: number;
  readonly lastInputSeq: number;
  readonly lastInputTicks: number;
  readonly inputTickLog?: readonly InputTickEntry[];
  readonly selfId: string;
  readonly selfName?: string;
  readonly selfState?: PlayerSimStateSnapshot;
  readonly selfStateDelta?: PlayerSimStateDelta;
  readonly players?: readonly PlayerDelta[];
  readonly monsters?: readonly MonsterDelta[];
  readonly projectiles?: readonly ProjectileDelta[];
  readonly removedPlayers?: readonly string[];
  readonly removedMonsters?: readonly string[];
  readonly removedProjectiles?: readonly string[];
}

/** One item stack as shown to its owner. */
export interface ItemView {
  readonly id: string;
  readonly defId: string;
  readonly count: number;
  readonly loc: 'bag' | 'stash';
}

export interface LootView {
  readonly item: string;
  readonly count: number;
}

export interface PartyMemberView {
  readonly id: string;
  readonly name: string;
  readonly level: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly online: boolean;
}

export type DuelEndReason = 'defeated' | 'forfeit' | 'left_area' | 'timeout';

/** Social, inventory and duel messages, always addressed to specific players. */
export type ServerPlayerEvent =
  | { readonly kind: 'inventory'; readonly items: readonly ItemView[] }
  | { readonly kind: 'lootGained'; readonly loot: readonly LootView[]; readonly source: 'monster' | 'pickup' | 'event' }
  | { readonly kind: 'sackAppeared'; readonly sackId: string; readonly x: number; readonly y: number; readonly z: number }
  | { readonly kind: 'sackGone'; readonly sackId: string }
  | { readonly kind: 'chat'; readonly channel: ChatChannel; readonly fromId: string; readonly from: string; readonly text: string }
  | { readonly kind: 'notice'; readonly text: string }
  | { readonly kind: 'partyInvited'; readonly fromId: string; readonly from: string }
  | { readonly kind: 'party'; readonly leaderId: string | null; readonly members: readonly PartyMemberView[] }
  | { readonly kind: 'duelInvited'; readonly fromId: string; readonly from: string; readonly team: boolean }
  | { readonly kind: 'duelStarted'; readonly allies: readonly string[]; readonly opponents: readonly string[]; readonly seconds: number }
  | { readonly kind: 'duelEnded'; readonly won: boolean | null; readonly reason: DuelEndReason }
  | { readonly kind: 'tradeInvited'; readonly fromId: string; readonly from: string }
  | {
      readonly kind: 'trade';
      readonly withId: string;
      readonly with: string;
      readonly revision: number;
      readonly mine: readonly ItemView[];
      readonly theirs: readonly ItemView[];
      readonly myConfirm: boolean;
      readonly theirConfirm: boolean;
    }
  | { readonly kind: 'tradeEnded'; readonly done: boolean; readonly reason: string };

export type ServerGameEvent =
  | ServerPlayerEvent
  | {
      readonly kind: 'joined';
      readonly playerId: string;
      readonly name: string;
      readonly seed: number;
      readonly tickHz: number;
      readonly snapshotHz: number;
      /** True when the player's progress and items are stored server-side. */
      readonly persistent: boolean;
      readonly pvp: boolean;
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

export type ServerMessage = WireSnapshotMessage | EventMessage;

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

function isId(v: unknown): v is string {
  return typeof v === 'string' && v.length > 0 && v.length <= PROTOCOL_LIMITS.maxIdLength;
}

export function isUuid(v: unknown): v is string {
  return typeof v === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
}

function isIdList(v: unknown): v is string[] {
  return Array.isArray(v) && v.length <= PROTOCOL_LIMITS.maxItemsPerAction && v.every(isId);
}

/** Rebuilds an untrusted action from its known fields only; null when it is not one. */
export function validateAction(raw: unknown): ClientAction | null {
  if (!isRecord(raw)) return null;
  switch (raw.kind) {
    case 'pickup':
      return isId(raw.sackId) ? { kind: 'pickup', sackId: raw.sackId } : null;
    case 'moveItems':
      return isIdList(raw.itemIds) && raw.itemIds.length > 0 && (raw.to === 'bag' || raw.to === 'stash')
        ? { kind: 'moveItems', itemIds: raw.itemIds, to: raw.to }
        : null;
    case 'chat': {
      if (raw.channel !== 'near' && raw.channel !== 'party' && raw.channel !== 'world') return null;
      if (typeof raw.text !== 'string') return null;
      // Control and invisible formatting characters would let a line impersonate system text.
      const text = raw.text.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, ' ').trim();
      if (text.length === 0 || text.length > PROTOCOL_LIMITS.maxChatLength) return null;
      return { kind: 'chat', channel: raw.channel, text };
    }
    case 'partyInvite':
    case 'partyKick':
    case 'tradeRequest':
      return isId(raw.targetId) ? { kind: raw.kind, targetId: raw.targetId } : null;
    case 'duelRequest':
      return isId(raw.targetId) && typeof raw.team === 'boolean' ? { kind: 'duelRequest', targetId: raw.targetId, team: raw.team } : null;
    case 'partyAnswer':
    case 'duelAnswer':
    case 'tradeAnswer':
      return isId(raw.fromId) && typeof raw.accept === 'boolean' ? { kind: raw.kind, fromId: raw.fromId, accept: raw.accept } : null;
    case 'tradeOffer':
      return isIdList(raw.itemIds) ? { kind: 'tradeOffer', itemIds: raw.itemIds } : null;
    case 'tradeConfirm':
      return Number.isSafeInteger(raw.revision) ? { kind: 'tradeConfirm', revision: raw.revision as number } : null;
    case 'partyLeave':
    case 'duelForfeit':
    case 'tradeCancel':
      return { kind: raw.kind };
    default:
      return null;
  }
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
      if (parsed.token !== undefined && !isId(parsed.token)) {
        return { ok: false, code: 'invalid_message', error: 'join.token must be a short string' };
      }
      if (parsed.characterId !== undefined && !isUuid(parsed.characterId)) {
        return { ok: false, code: 'auth_failed', error: 'join.characterId must be a UUID' };
      }
      const token = parsed.token as string | undefined;
      const characterId = parsed.characterId as string | undefined;
      return { ok: true, message: { v: PROTOCOL_VERSION, type: 'join', name, token, characterId } };
    }
    case 'action': {
      const action = validateAction(parsed.action);
      if (!action) return { ok: false, code: 'invalid_message', error: 'Unknown or malformed action' };
      return { ok: true, message: { v: PROTOCOL_VERSION, type: 'action', action } };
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
    return { ok: true, message: parsed as unknown as WireSnapshotMessage };
  }
  if (parsed.type === 'event' && isFiniteNum(parsed.tick) && Array.isArray(parsed.events)) {
    return { ok: true, message: parsed as unknown as EventMessage };
  }
  return { ok: false, code: 'invalid_message', error: 'Unknown server message type' };
}

// --------------------------------------------------------------------------- v3 Delta Reconstruction

function deriveSelfAction(s: PlayerSimStateSnapshot): SimAction {
  if (s.dead) return 'death';
  if (s.dodgeTime > 0) return 'dodge';
  if (s.stagger > 0) return 'stagger';
  if (s.attackIdx >= 0) return 'attack';
  if (s.recoveryTime > 0) return 'rise';
  if (s.caster.held >= 0 || s.caster.castSlot >= 0 || s.castAnim > 0) return 'cast';
  if (!s.grounded) return 'air';
  if (s.lastSprinting && s.lastMoving) return 'run';
  if (s.lastMoving) return 'walk';
  return 'idle';
}

function deriveSelfSnapshot(id: string, name: string, s: PlayerSimStateSnapshot): PlayerSnapshot {
  const c = s.caster;
  const castingSlot = c.castSlot >= 0 ? c.castSlot : c.held;
  const castProgress =
    c.castSlot < 0 ? 0 : c.castDuration <= 0 ? 1 : Math.min(1, c.castElapsed / c.castDuration);
  return {
    id,
    name,
    x: s.x,
    y: s.y,
    z: s.z,
    yaw: s.yaw,
    hp: s.hp,
    maxHp: s.maxHp,
    mp: c.mana,
    maxMp: c.maxMana,
    stamina: s.stamina,
    level: s.level,
    exp: s.exp,
    alive: !s.dead,
    action: deriveSelfAction(s),
    attackIdx: s.attackIdx,
    castingSlot,
    castProgress,
  };
}

/**
 * Stateful client-side reconstructor that turns v3 delta `WireSnapshotMessage`s into
 * complete `SnapshotMessage`s for interpolation, prediction reconciliation, and bot AI.
 */
export class SnapshotReconstructor {
  private selfName = '';
  private selfState: PlayerSimStateSnapshot | null = null;
  private readonly remotePlayers = new Map<string, PlayerSnapshot>();
  private readonly monsters = new Map<string, MonsterSnapshot>();
  private readonly projectiles = new Map<string, ProjectileSnapshot>();

  reset(): void {
    this.selfName = '';
    this.selfState = null;
    this.remotePlayers.clear();
    this.monsters.clear();
    this.projectiles.clear();
  }

  apply(wire: WireSnapshotMessage): SnapshotMessage {
    if (wire.selfName !== undefined) {
      this.selfName = wire.selfName;
    }

    if (wire.selfState) {
      this.selfState = {
        ...wire.selfState,
        caster: {
          ...wire.selfState.caster,
          cooldowns: [...wire.selfState.caster.cooldowns],
        },
      };
    } else if (wire.selfStateDelta && this.selfState) {
      const d = wire.selfStateDelta;
      const nextCaster = d.caster
        ? {
            ...this.selfState.caster,
            ...d.caster,
            cooldowns: d.caster.cooldowns ? [...d.caster.cooldowns] : [...this.selfState.caster.cooldowns],
          }
        : {
            ...this.selfState.caster,
            cooldowns: [...this.selfState.caster.cooldowns],
          };
      this.selfState = {
        ...this.selfState,
        ...d,
        caster: nextCaster,
      };
    }

    if (wire.removedPlayers) {
      for (let i = 0; i < wire.removedPlayers.length; i++) {
        this.remotePlayers.delete(wire.removedPlayers[i]);
      }
    }
    if (wire.players) {
      for (let i = 0; i < wire.players.length; i++) {
        const d = wire.players[i];
        if (d.id === wire.selfId && this.selfState) {
          if (d.name !== undefined) this.selfName = d.name;
          continue;
        }
        const prev = this.remotePlayers.get(d.id);
        const merged: PlayerSnapshot = prev
          ? { ...prev, ...d }
          : {
              id: d.id,
              name: d.name ?? d.id,
              x: d.x ?? 0,
              y: d.y ?? 0,
              z: d.z ?? 0,
              yaw: d.yaw ?? 0,
              hp: d.hp ?? 1,
              maxHp: d.maxHp ?? 1,
              mp: d.mp ?? 0,
              maxMp: d.maxMp ?? 0,
              stamina: d.stamina ?? 0,
              level: d.level ?? 1,
              exp: d.exp ?? 0,
              alive: d.alive ?? true,
              action: d.action ?? 'idle',
              attackIdx: d.attackIdx ?? -1,
              castingSlot: d.castingSlot ?? -1,
              castProgress: d.castProgress ?? 0,
            };
        this.remotePlayers.set(d.id, merged);
      }
    }

    if (wire.removedMonsters) {
      for (let i = 0; i < wire.removedMonsters.length; i++) {
        this.monsters.delete(wire.removedMonsters[i]);
      }
    }
    if (wire.monsters) {
      for (let i = 0; i < wire.monsters.length; i++) {
        const d = wire.monsters[i];
        const prev = this.monsters.get(d.id);
        const merged: MonsterSnapshot = prev
          ? { ...prev, ...d }
          : {
              id: d.id,
              defId: d.defId ?? '',
              level: d.level ?? 1,
              x: d.x ?? 0,
              y: d.y ?? 0,
              z: d.z ?? 0,
              yaw: d.yaw ?? 0,
              hp: d.hp ?? 1,
              maxHp: d.maxHp ?? 1,
              alive: d.alive ?? true,
              aiState: d.aiState ?? 'idle',
              aggro: d.aggro ?? false,
              split: d.split ?? false,
              summoned: d.summoned ?? false,
            };
        this.monsters.set(d.id, merged);
      }
    }

    if (wire.removedProjectiles) {
      for (let i = 0; i < wire.removedProjectiles.length; i++) {
        this.projectiles.delete(wire.removedProjectiles[i]);
      }
    }
    if (wire.projectiles) {
      for (let i = 0; i < wire.projectiles.length; i++) {
        const d = wire.projectiles[i];
        const prev = this.projectiles.get(d.id);
        const merged: ProjectileSnapshot = prev
          ? { ...prev, ...d }
          : {
              id: d.id,
              owner: d.owner ?? 'spell',
              ownerId: d.ownerId ?? '',
              kind: d.kind ?? '',
              element: d.element ?? '',
              x: d.x ?? 0,
              y: d.y ?? 0,
              z: d.z ?? 0,
            };
        this.projectiles.set(d.id, merged);
      }
    }

    const players: PlayerSnapshot[] = [];
    if (this.selfState) {
      players.push(deriveSelfSnapshot(wire.selfId, this.selfName || wire.selfId, this.selfState));
    }
    for (const p of this.remotePlayers.values()) {
      players.push(p);
    }

    const selfStateCopy: PlayerSimStateSnapshot | undefined = this.selfState
      ? {
          ...this.selfState,
          caster: {
            ...this.selfState.caster,
            cooldowns: [...this.selfState.caster.cooldowns],
          },
        }
      : undefined;

    return {
      v: wire.v,
      type: 'snapshot',
      tick: wire.tick,
      serverTime: wire.serverTime,
      lastInputSeq: wire.lastInputSeq,
      lastInputTicks: wire.lastInputTicks,
      inputTickLog: wire.inputTickLog,
      selfId: wire.selfId,
      selfState: selfStateCopy,
      players,
      monsters: [...this.monsters.values()],
      projectiles: [...this.projectiles.values()],
    };
  }
}
