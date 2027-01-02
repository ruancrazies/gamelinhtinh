/**
 * Versioned network protocol (`packages/shared/src/protocol.ts`): JSON text messages here, binary snapshots in `snapshotCodec.ts`.
 * Pure TypeScript — zero Three.js, zero DOM, zero Node-only APIs.
 *
 * Client -> Server messages: strictly `join`, `leave`, `input`, `action` (NO debug/cheat commands).
 * Server -> Client messages: `event` batches (text) and snapshots with the recipient's `lastInputSeq` (binary).
 * Every inbound client message is strictly validated for size, protocol version, types, and bounds.
 */
import type { HitReaction } from './combat.ts';
import type { LootRoll } from './gameData.ts';
import type { MonsterAiState } from './monsterSim.ts';
import type { InputFrame, PlayerSimStateSnapshot, SimAction } from './playerSim.ts';
import { MAX_TRADE_COUNT } from './quests/economy.ts';
import type { ClueLook, QuestObjective, QuestReward } from './quests/questRules.ts';
import type { SpellFx } from './spellFx.ts';
import { parseLoadout, SPELL_BAR_CONFIG } from './spells.ts';

export const PROTOCOL_VERSION = 9 as const;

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

/** What a player can say to an event NPC: small talk, or an offer to fight for its side. */
export type NpcTopic = 'news' | 'join';

export type ChatChannel = 'near' | 'party' | 'world';

/** Everything a player can ask for besides moving and fighting. The server decides whether it happens. */
export type ClientAction =
  /** Spell IDs per slot (`null` = empty). Only out of combat. */
  | { readonly kind: 'setLoadout'; readonly spells: readonly (string | null)[] }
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
  | { readonly kind: 'tradeCancel' }
  | { readonly kind: 'npcTalk'; readonly npcId: string; readonly topic: NpcTopic }
  /** Takes the ferry the player is standing at. */
  | { readonly kind: 'ferry' }
  /** Takes one's own share out of a boss chest. */
  | { readonly kind: 'openChest'; readonly chestId: string }
  /** Asks a giver (quests/givers.ts) within reach for work. */
  | { readonly kind: 'questAsk'; readonly giverId: string }
  | { readonly kind: 'questAccept'; readonly questId: string }
  | { readonly kind: 'questAbandon'; readonly questId: string }
  /** Turns down work that came up by itself (`questFound`). */
  | { readonly kind: 'questDecline'; readonly questId: string }
  /** Talks to someone living in a town. They exist only on the client; the server checks that people live here. */
  | { readonly kind: 'folkTalk'; readonly npcId: string }
  /** Hands a finished quest in to whoever gave it. */
  | { readonly kind: 'questTurnIn'; readonly questId: string }
  /** Asks a trader within reach what they have in store. */
  | { readonly kind: 'marketAsk'; readonly giverId: string }
  /** `total` is the gold the player was shown (quests/economy.ts); a clearly worse price is refused. */
  | { readonly kind: 'marketDeal'; readonly giverId: string; readonly side: 'sell' | 'buy'; readonly item: string; readonly count: number; readonly total: number };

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
  readonly level: number;
  readonly alive: boolean;
  readonly action: SimAction;
  readonly attackIdx: number;
  readonly castingSlot: number;
  readonly castProgress: number;
  /** Index into `FORM_KINDS`. */
  readonly form: number;
  /** Species a disguise copies (`formLookMonster`), else 0. */
  readonly formLook: number;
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
  /** Bosses of closed rooms: 0 calm, 1 gates closed, 2 and up = later stages of the fight. */
  readonly fight: number;
  /** Last skill the monster started, picks its attack animation. */
  readonly skill?: string;
}

export type NpcRole = 'vip' | 'guard' | 'bandit' | 'boss';
/** Who an event NPC fights for. */
export type NpcSide = 'convoy' | 'gang';
export type NpcAnim = 'idle' | 'walk' | 'run' | 'windup' | 'attack' | 'hit' | 'captive' | 'dead';

/** A named or event NPC simulated by the server (townsfolk are client-side decoration). */
export interface NpcSnapshot {
  readonly id: string;
  readonly name: string;
  readonly role: NpcRole;
  readonly side: NpcSide;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly alive: boolean;
  readonly anim: NpcAnim;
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

/**
 * Everything a client currently sees, as rebuilt by `SnapshotDecoder` for rendering, prediction and bots.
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
  readonly npcs: readonly NpcSnapshot[];
  readonly projectiles: readonly ProjectileSnapshot[];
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

/** A quest as shown to its owner, offered or in progress. */
export interface QuestView {
  readonly id: string;
  readonly giverId: string;
  readonly title: string;
  readonly text: string;
  readonly objective: QuestObjective;
  readonly reward: QuestReward;
  /** Where to look for it. */
  readonly x: number;
  readonly z: number;
  /** Offered: time to finish it once accepted. In progress: time left (s). */
  readonly seconds: number;
  /** What to look out for at the next spot of an investigation. */
  readonly look?: ClueLook;
  /** Monsters killed, or 1 once the spot was visited. A gathering quest is as far along as the bag is full, so this stays 0. */
  readonly progress: number;
}

/** 'failed': the event it was about ended badly, or without this player's help. */
export type QuestOutcome = 'claimed' | 'abandoned' | 'expired' | 'failed';

export type DuelEndReason = 'defeated' | 'forfeit' | 'left_area' | 'timeout';

/** Social, inventory and duel messages, always addressed to specific players. */
export type ServerPlayerEvent =
  | { readonly kind: 'inventory'; readonly items: readonly ItemView[] }
  | { readonly kind: 'lootGained'; readonly loot: readonly LootView[]; readonly source: 'monster' | 'pickup' | 'event' | 'chest' | 'quest' }
  /** A boss chest this player may open, and its end (opened, or too late). */
  | { readonly kind: 'chestAppeared'; readonly chestId: string; readonly x: number; readonly y: number; readonly z: number; readonly seconds: number }
  | { readonly kind: 'chestGone'; readonly chestId: string }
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
  | { readonly kind: 'tradeEnded'; readonly done: boolean; readonly reason: string }
  | { readonly kind: 'npcSpeech'; readonly npcId: string; readonly name: string; readonly text: string; readonly accepted: boolean | null }
  /** Word of a world event reaching this player; `x`/`z` when they are told where. */
  | { readonly kind: 'worldNews'; readonly eventId: string; readonly text: string; readonly x?: number; readonly z?: number; readonly over: boolean; /** A gang has settled there. */ readonly camp?: boolean }
  | {
      readonly kind: 'expGained';
      readonly playerId: string;
      readonly amount: number;
      readonly level: number;
      readonly exp: number;
      readonly gainedLevels: number;
    }
  | { readonly kind: 'reputation'; readonly faction: string; readonly change: number; readonly total: number }
  /** Every quest in progress; sent on joining and whenever one starts or ends. */
  | { readonly kind: 'quests'; readonly quests: readonly QuestView[] }
  /** A giver's answer; `text` says why when there is nothing to do. */
  | { readonly kind: 'questOffers'; readonly giverId: string; readonly text: string; readonly offers: readonly QuestView[] }
  /** Work that came up by itself; it can be accepted from anywhere for `answerSeconds`. */
  | { readonly kind: 'questFound'; readonly quest: QuestView; readonly answerSeconds: number }
  | { readonly kind: 'folkSpeech'; readonly npcId: string; readonly text: string }
  | { readonly kind: 'questProgress'; readonly questId: string; readonly progress: number; readonly count: number }
  | { readonly kind: 'questEnded'; readonly questId: string; readonly title: string; readonly outcome: QuestOutcome }
  /** The purse. `change` is 0 when it is only being shown. */
  | { readonly kind: 'gold'; readonly gold: number; readonly change: number }
  /** What a trader has in store of everything they deal in; prices follow from quests/economy.ts. */
  | { readonly kind: 'market'; readonly giverId: string; readonly goods: ReadonlyArray<{ readonly item: string; readonly stock: number }> }
  /** The character now belongs to another shard: reconnect there with the same token. */
  | { readonly kind: 'transfer'; readonly url: string };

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
      /** World clock (s) that drives day, night and moving landmarks. */
      readonly worldTime: number;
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
  | ({ readonly kind: 'spellFx' } & SpellFx)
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
      readonly kind: 'npcSlash';
      readonly npcId: string;
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly yaw: number;
      readonly range: number;
      readonly arc: number;
    }
  | { readonly kind: 'bossPhase'; readonly monsterId: string; readonly text: string; readonly x: number; readonly y: number; readonly z: number }
  /** A boss announces an attack; `points` are the circles on the ground, empty when it strikes from its own place. */
  | {
      readonly kind: 'bossTelegraph';
      readonly monsterId: string;
      readonly skillId: string;
      readonly points: ReadonlyArray<readonly [x: number, z: number]>;
      readonly x: number;
      readonly z: number;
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
    };

export interface EventMessage {
  readonly v: typeof PROTOCOL_VERSION;
  readonly type: 'event';
  readonly tick: number;
  readonly events: readonly ServerGameEvent[];
}

/** Server messages sent as text; snapshots are binary frames. */
export type ServerMessage = EventMessage;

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
  if (raw.dive !== undefined && typeof raw.dive !== 'boolean') return { ok: false, error: 'dive must be a boolean' };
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
    dive: raw.dive === true,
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

const isCount = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;

function isIdList(v: unknown): v is string[] {
  return Array.isArray(v) && v.length <= PROTOCOL_LIMITS.maxItemsPerAction && v.every(isId);
}

/** Rebuilds an untrusted action from its known fields only; null when it is not one. */
export function validateAction(raw: unknown): ClientAction | null {
  if (!isRecord(raw)) return null;
  switch (raw.kind) {
    case 'setLoadout': {
      const spells = parseLoadout(raw.spells);
      return spells && { kind: 'setLoadout', spells };
    }
    case 'openChest':
      return isId(raw.chestId) ? { kind: 'openChest', chestId: raw.chestId } : null;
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
      const text = raw.text.replace(/[\s\p{Cc}\p{Cf}]+/gu, ' ').trim();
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
    case 'npcTalk':
      return isId(raw.npcId) && (raw.topic === 'news' || raw.topic === 'join') ? { kind: 'npcTalk', npcId: raw.npcId, topic: raw.topic } : null;
    case 'folkTalk':
      return isId(raw.npcId) ? { kind: 'folkTalk', npcId: raw.npcId } : null;
    case 'questAsk':
    case 'marketAsk':
      return isId(raw.giverId) ? { kind: raw.kind, giverId: raw.giverId } : null;
    case 'questAccept':
    case 'questAbandon':
    case 'questDecline':
    case 'questTurnIn':
      return isUuid(raw.questId) ? { kind: raw.kind, questId: raw.questId } : null;
    case 'marketDeal': {
      const { giverId, side, item, count, total } = raw;
      if (!isId(giverId) || !isId(item) || (side !== 'sell' && side !== 'buy')) return null;
      if (!isCount(count) || count < 1 || count > MAX_TRADE_COUNT || !isCount(total)) return null;
      return { kind: 'marketDeal', giverId, side, item, count, total };
    }
    case 'partyLeave':
    case 'duelForfeit':
    case 'tradeCancel':
    case 'ferry':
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
  if (parsed.type === 'event' && isFiniteNum(parsed.tick) && Array.isArray(parsed.events)) {
    return { ok: true, message: parsed as unknown as EventMessage };
  }
  return { ok: false, code: 'invalid_message', error: 'Unknown server message type' };
}
