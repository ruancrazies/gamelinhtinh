/**
 * Spell system (GDD Ch.1 "Cấu trúc một chiêu thức" + Ch.4 "Niệm chú", "Ô chiêu") — pure TypeScript,
 * no 'three' / DOM, so a future authoritative server can resolve casts with the exact same code.
 *
 * Scope of this file: TIER 1 spells (Hỏa + chiêu chung). Every number is a tunable prototype
 * value (tạm) and is meant to be adjusted while playtesting.
 *
 * Tier-1 groups (see GDD discussion):
 *   projectile    — bắn tia / quả cầu năng lượng       (instant, cheap, fast cooldown)
 *   basic_control — điều khiển nguyên tố cơ bản        (0 mana, near-zero combat value)
 *   small_scale   — chiêu quy mô nhỏ (phun lửa...)     (hold-to-cast, mana drained per second)
 */
import type { CombatTarget, DamageOutput, HitReaction } from './combat.ts';
import { computeDamage, DEFAULT_BODY_HEIGHT } from './combat.ts';
import type { ElementType } from './types.ts';
import { GAME_DATA } from './gameData.ts';

export type SpellForm = 'orb' | 'bolt' | 'stream' | 'utility';
export type SpellActivation = 'instant' | 'hold' | 'cast';
export type SpellGroup = 'projectile' | 'basic_control' | 'small_scale' | 'area';

/** GDD Ch.1 "Bậc ma pháp": spell power scale 1..10 (separate from monster Cấp Bậc tiers). */
export const MIN_SPELL_TIER = 1;
export const MAX_SPELL_TIER = 10;
export type SpellTier = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;

/**
 * Centralized spell tier scaling config (GDD Ch.1 + Excel "Các loại ma pháp").
 * Linear (× tier) per Excel; adjust these tables to change the curve globally later.
 */
export const SPELL_TIER_SCALING = {
  /** Damage multiplier for tiers 1..10 (index 0 = tier 1). Excel: × bậc. */
  damageMult: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as readonly number[],
  /** Mana multiplier for tiers 1..10 (index 0 = tier 1). Excel: × bậc. */
  manaMult: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as readonly number[],
  /** Default cast-time step per tier above tierMin. Excel: +25% / bậc. */
  defaultCastTimeStep: 0.25,
} as const;

export interface ProjectileDef {
  /** m/s */
  speed: number;
  /** Max travel distance (m). */
  range: number;
  /** Hit radius of the projectile itself (m). */
  radius: number;
  /** Explosion radius on impact (m); 0 = no splash. */
  splashRadius: number;
  /** Damage multiplier applied to splash victims (direct target takes 1.0). */
  splashMult: number;
}

export interface StreamDef {
  /** Reach from the caster's centre to the target's surface (m). */
  range: number;
  /** Full cone angle (rad). */
  arc: number;
  /** Seconds between damage ticks. */
  tickInterval: number;
  /** Every `pulseInterval` seconds the stream also applies the hit reaction + knockback. */
  pulseInterval: number;
}

export interface BurnDef {
  dps: number;
  seconds: number;
}

/**
 * Pure simulation/server rules for a spell (NO display data: no name, colour, or description).
 * Authoritative servers and `SpellCaster` operate solely on `SpellRule`.
 */
export interface SpellRule {
  id: string;
  /** Lowest spell tier this spell can be cast at (1..10). Also the default tier until tier-selection UI exists. */
  tierMin: SpellTier;
  /** Highest spell tier this spell can be cast at (1..10). Equal to `tierMin` for fixed-tier spells. */
  tierMax: SpellTier;
  /**
   * Whether `manaCost` / `manaPerSecond` / `damageMult` scale with `SPELL_TIER_SCALING`.
   * Defaults to `tierMax > tierMin`: ranged spells in Excel store per-tier base values ("× bậc"),
   * whereas fixed-tier spells store their final tier total directly (no double scaling).
   */
  scalesByTier?: boolean;
  /** `pure` = năng lượng thuần, không thuộc hệ nào. */
  element: ElementType | 'pure';
  group: SpellGroup;
  form: SpellForm;
  activation: SpellActivation;
  /** Base mana spent when fired (scaled by tier for ranged spells). */
  manaCost: number;
  /** Base mana drained per second while a hold spell is active (scaled by tier for ranged spells). */
  manaPerSecond: number;
  /** A hold spell needs at least this much mana to start. */
  minManaToStart: number;
  /** Seconds before the slot can be used again (starts when the cast ends). */
  cooldown: number;
  /** Base cast duration in seconds at `tierMin` (0 for instant/hold spells). */
  castTime: number;
  /** Fractional cast-time increase per tier above `tierMin` (defaults to `SPELL_TIER_SCALING.defaultCastTimeStep`). */
  castTimeTierStep?: number;
  /** Base multiplier on ATK (scaled by tier for ranged spells). For streams it is "per second". */
  damageMult: number;
  reaction: HitReaction;
  /** Horizontal push on the target (m/s impulse). */
  knockback: number;
  /** Movement speed multiplier while the spell is being cast/held (1 = unrestricted). */
  moveScale: number;
  projectile?: ProjectileDef;
  stream?: StreamDef;
  burn?: BurnDef;
}

/** Client-only presentation metadata for a spell (name, FX colour, UI description). */
export interface SpellPresentation {
  id: string;
  name: string;
  /** Main colour for FX (hex). */
  color: number;
  /** One-line description for UI / tooltips. */
  description: string;
}

/** Combined rule + presentation record (convenience type for client tooling/UI). */
export type SpellDef = SpellRule & SpellPresentation;

/** Base spell damage before multipliers (stat-derived in the real game). (tạm) */
export const SPELL_POWER = GAME_DATA.leveling.atk.base;

/** Mana pool tuning (GDD Ch.1: ma năng hồi theo bối cảnh; ngoài thế giới thì hồi theo thời gian). (tạm) */
export const MANA = {
  max: 100,
  regenPerSecond: 6,
  /** Seconds after spending mana before regeneration resumes. */
  regenDelay: 2,
} as const;

/** Built-in spell simulation rules (pure gameplay data — zero display fields). */
export const SPELL_RULES: Readonly<Record<string, SpellRule>> = {
  // ---- Nhóm 1: bắn tia / quả cầu ----
  hoa_cau: {
    id: 'hoa_cau',
    tierMin: 1,
    tierMax: 5,
    element: 'Hoa',
    group: 'projectile',
    form: 'orb',
    activation: 'instant',
    manaCost: 8,
    manaPerSecond: 0,
    minManaToStart: 0,
    cooldown: 0.7,
    castTime: 0,
    damageMult: 1.0,
    reaction: 'flinch',
    knockback: 3.5,
    moveScale: 1,
    projectile: { speed: 17, range: 28, radius: 0.35, splashRadius: 1.7, splashMult: 0.5 },
    burn: { dps: 3, seconds: 3 },
  },
  ma_luc_dan: {
    id: 'ma_luc_dan',
    tierMin: 1,
    tierMax: 1,
    element: 'pure',
    group: 'projectile',
    form: 'bolt',
    activation: 'instant',
    manaCost: 5,
    manaPerSecond: 0,
    minManaToStart: 0,
    cooldown: 0.35,
    castTime: 0,
    damageMult: 0.6,
    reaction: 'flinch',
    knockback: 2,
    moveScale: 1,
    projectile: { speed: 40, range: 32, radius: 0.22, splashRadius: 0, splashMult: 0 },
  },

  // ---- Nhóm 2: điều khiển cơ bản (0 ma năng) ----
  dom_lua: {
    id: 'dom_lua',
    tierMin: 1,
    tierMax: 1,
    element: 'Hoa',
    group: 'basic_control',
    form: 'utility',
    activation: 'hold',
    manaCost: 0,
    manaPerSecond: 0,
    minManaToStart: 0,
    cooldown: 0,
    castTime: 0,
    damageMult: 0,
    reaction: 'flinch',
    knockback: 0,
    moveScale: 1,
  },

  // ---- Nhóm 3: quy mô nhỏ ----
  phun_lua: {
    id: 'phun_lua',
    tierMin: 1,
    tierMax: 1,
    element: 'Hoa',
    group: 'small_scale',
    form: 'stream',
    activation: 'hold',
    manaCost: 0,
    manaPerSecond: 14,
    minManaToStart: 5,
    cooldown: 0.5,
    castTime: 0,
    damageMult: 1.5, // per second
    reaction: 'flinch',
    knockback: 1.6,
    moveScale: 0.45,
    stream: { range: 6.5, arc: Math.PI * 0.3, tickInterval: 0.12, pulseInterval: 0.5 },
    burn: { dps: 2, seconds: 2 },
  },

  // ---- Nhóm 4: niệm chú (giữ để niệm, thả để phóng) ----
  luu_tinh_hoa: {
    id: 'luu_tinh_hoa',
    tierMin: 3,
    tierMax: 6,
    element: 'Hoa',
    group: 'area',
    form: 'orb',
    activation: 'cast',
    manaCost: 12,
    manaPerSecond: 0,
    minManaToStart: 0,
    cooldown: 16,
    castTime: 1.6,
    castTimeTierStep: 0.25,
    damageMult: 1.65,
    reaction: 'knockdown',
    knockback: 7,
    moveScale: 0.2,
    projectile: { speed: 22, range: 30, radius: 0.55, splashRadius: 4.5, splashMult: 0.8 },
    burn: { dps: 4, seconds: 4 },
  },
};

/** Client-only spell presentation metadata (names, FX colours, descriptions), decoupled from `SPELL_RULES`. */
export const SPELL_PRESENTATION: Readonly<Record<string, SpellPresentation>> = {
  hoa_cau: {
    id: 'hoa_cau',
    name: 'Hỏa Cầu',
    color: 0xff7a1f,
    description: 'Quả cầu lửa bay thẳng, nổ nhỏ khi trúng và đốt cháy mục tiêu.',
  },
  ma_luc_dan: {
    id: 'ma_luc_dan',
    name: 'Ma Lực Đạn',
    color: 0xb48cff,
    description: 'Tia năng lượng thuần, nhanh và rẻ nhưng yếu.',
  },
  dom_lua: {
    id: 'dom_lua',
    name: 'Đốm Lửa',
    color: 0xffc04a,
    description: 'Giữ để giữ một ngọn lửa nhỏ trên tay: thắp sáng, không tốn ma năng, gần như vô hại.',
  },
  phun_lua: {
    id: 'phun_lua',
    name: 'Phun Lửa',
    color: 0xff8a2a,
    description: 'Giữ để phun ngọn lửa tầm ngắn. Tốn ma năng theo giây, đi chậm khi phun.',
  },
  luu_tinh_hoa: {
    id: 'luu_tinh_hoa',
    name: 'Lưu Tinh Hỏa',
    color: 0xff4e1a,
    description: 'Niệm chú gọi thiên thạch lửa nổ bán kính 4,5 m, đẩy lùi mạnh và gây Bỏng.',
  },
};

/** Looks up client presentation metadata for a spell ID. */
export function getSpellPresentation(id: string): SpellPresentation | undefined {
  return SPELL_PRESENTATION[id];
}

/** Alias to pure `SPELL_RULES` for callers migrating from the legacy `SPELL_BOOK` name. */
export const SPELL_BOOK: Readonly<Record<string, SpellRule>> = SPELL_RULES;

/** Supported active spell-bar sizes (GDD Ch.4 "Ô chiêu": 5 default, 7 supported). */
export type SpellSlotCount = 5 | 7;

export interface SpellBarConfig {
  /** Active slot count (default 5; change to 7 to enable slots 6–7). */
  slotCount: SpellSlotCount;
  /** Keyboard `event.code` per slot (slots 1–7: Q E R T F G V). */
  keys: readonly string[];
  /** Default spell IDs per slot (length covers all 7 slots). */
  defaultLoadout: readonly (string | null)[];
}

/** Full 7-slot keyboard map (avoids 1–6, I, M, C, H, Tab, WASD, J, K, P). */
export const ALL_SPELL_KEYS: readonly string[] = ['KeyQ', 'KeyE', 'KeyR', 'KeyT', 'KeyF', 'KeyG', 'KeyV'];

/** Configurable spell bar layout read by keys, loadout, and HUD. */
export const SPELL_BAR_CONFIG: SpellBarConfig = {
  slotCount: 5,
  keys: ALL_SPELL_KEYS,
  defaultLoadout: ['hoa_cau', 'ma_luc_dan', 'phun_lua', 'dom_lua', 'luu_tinh_hoa', null, null],
};

/** Returns active keyboard codes for `slotCount` slots (defaults to `SPELL_BAR_CONFIG.slotCount`). */
export function getSpellKeys(slotCount: SpellSlotCount = SPELL_BAR_CONFIG.slotCount): readonly string[] {
  return SPELL_BAR_CONFIG.keys.slice(0, slotCount);
}

/** Builds a loadout array sized to `slotCount` slots (padding with `null` or truncating). */
export function createLoadout(
  ids: readonly (string | null)[] = SPELL_BAR_CONFIG.defaultLoadout,
  slotCount: SpellSlotCount = SPELL_BAR_CONFIG.slotCount,
): (string | null)[] {
  return Array.from({ length: slotCount }, (_, i) => ids[i] ?? null);
}

/** Default active loadout derived from `SPELL_BAR_CONFIG`. */
export const DEFAULT_LOADOUT: readonly (string | null)[] = createLoadout();

/** Active keyboard codes derived from `SPELL_BAR_CONFIG`. */
export const SPELL_KEYS: readonly string[] = getSpellKeys();

/** Clamps a requested spell tier into [1..10] and (if `spell` is given) into [spell.tierMin..spell.tierMax]. */
export function clampSpellTier(tier: number, spell?: Pick<SpellRule, 'tierMin' | 'tierMax'>): SpellTier {
  const lo = spell ? Math.max(MIN_SPELL_TIER, spell.tierMin) : MIN_SPELL_TIER;
  const hi = spell ? Math.min(MAX_SPELL_TIER, Math.max(lo, spell.tierMax)) : MAX_SPELL_TIER;
  const floored = Number.isFinite(tier) ? Math.floor(tier) : lo;
  return Math.max(lo, Math.min(hi, floored)) as SpellTier;
}

/** Damage scaling factor for a spell tier (1..10) from `SPELL_TIER_SCALING`. */
export function spellTierDamageMult(tier: SpellTier): number {
  return SPELL_TIER_SCALING.damageMult[clampSpellTier(tier) - 1];
}

/** Mana scaling factor for a spell tier (1..10) from `SPELL_TIER_SCALING`. */
export function spellTierManaMult(tier: SpellTier): number {
  return SPELL_TIER_SCALING.manaMult[clampSpellTier(tier) - 1];
}

/** True when a spell multiplies its base damage & mana by `SPELL_TIER_SCALING` (ranged spells in Excel). */
export function spellScalesByTier(spell: Pick<SpellRule, 'tierMin' | 'tierMax' | 'scalesByTier'>): boolean {
  return spell.scalesByTier ?? spell.tierMax > spell.tierMin;
}

/** Effective damage multiplier (fraction of ATK) of `spell` at `tier` (defaults to `spell.tierMin`). */
export function spellDamageMultAtTier(
  spell: Pick<SpellRule, 'tierMin' | 'tierMax' | 'scalesByTier' | 'damageMult'>,
  tier?: number,
): number {
  const t = clampSpellTier(tier ?? spell.tierMin, spell);
  return spellScalesByTier(spell) ? spell.damageMult * spellTierDamageMult(t) : spell.damageMult;
}

/** Effective mana cost of `spell` when fired at `tier` (defaults to `spell.tierMin`). */
export function spellManaCostAtTier(
  spell: Pick<SpellRule, 'tierMin' | 'tierMax' | 'scalesByTier' | 'manaCost'>,
  tier?: number,
): number {
  const t = clampSpellTier(tier ?? spell.tierMin, spell);
  return spellScalesByTier(spell) ? spell.manaCost * spellTierManaMult(t) : spell.manaCost;
}

/** Effective mana drain per second of a hold spell at `tier` (defaults to `spell.tierMin`). */
export function spellManaPerSecondAtTier(
  spell: Pick<SpellRule, 'tierMin' | 'tierMax' | 'scalesByTier' | 'manaPerSecond'>,
  tier?: number,
): number {
  const t = clampSpellTier(tier ?? spell.tierMin, spell);
  return spellScalesByTier(spell) ? spell.manaPerSecond * spellTierManaMult(t) : spell.manaPerSecond;
}

/** Effective cast time (s) of `spell` at `tier` (defaults to `spell.tierMin`). Excel: base × (1 + step × (tier − tierMin)). */
export function spellCastTimeAtTier(
  spell: Pick<SpellRule, 'tierMin' | 'tierMax' | 'castTime' | 'castTimeTierStep'>,
  tier?: number,
): number {
  if (spell.castTime <= 0) return 0;
  const t = clampSpellTier(tier ?? spell.tierMin, spell);
  const step = spell.castTimeTierStep ?? SPELL_TIER_SCALING.defaultCastTimeStep;
  return spell.castTime * (1 + step * Math.max(0, t - spell.tierMin));
}

export interface SpellDamageOptions {
  /** Spell tier to evaluate (clamped to spell.tierMin..spell.tierMax; defaults to spell.tierMin). */
  tier?: number;
  /** Target flat DEF stat (0 = no defense). */
  targetDef?: number;
  /** Attacker armor penetration 0..1. */
  armorPenetration?: number;
  /** Optional percentage reduction (shields/buffs/species), 0..1. */
  reduction?: number;
  /** Element coefficient (1 = neutral). */
  elementMult?: number;
  /** Extra hit multiplier (e.g. splashMult). */
  mult?: number;
  /** Additive bonuses. */
  bonuses?: readonly number[];
  /** Attacker crit chance 0..1. */
  critChance?: number;
  /** Attacker crit damage bonus. */
  critDamage?: number;
  /** True for damage-over-time ticks that bypass DEF. */
  isDot?: boolean;
  /** Deterministic RNG for crit roll. */
  rand?: () => number;
}

/** Resolves a single hit/tick of `spell` through the unified `computeDamage` formula. */
export function computeSpellDamage(spell: SpellRule, attack: number, opts: SpellDamageOptions = {}): DamageOutput {
  const tickScale = spell.stream ? spell.stream.tickInterval : 1;
  return computeDamage({
    base: attack * spellDamageMultAtTier(spell, opts.tier) * tickScale * (opts.mult ?? 1),
    bonuses: opts.bonuses,
    elementMult: opts.elementMult,
    targetDef: opts.targetDef,
    armorPenetration: opts.armorPenetration,
    critChance: opts.critChance,
    critDamage: opts.critDamage,
    reduction: opts.reduction,
    isDot: opts.isDot,
    rand: opts.rand,
  });
}

/** Damage amount of a single hit/tick of `spell` at default SPELL_POWER against flat `targetDef`. */
export function spellDamage(spell: SpellRule, targetDef = 0, mult = 1, reduction = 0, tier?: number): number {
  return spellDamageAtAttack(spell, SPELL_POWER, targetDef, mult, reduction, tier);
}

/** Damage amount of a single hit/tick of `spell` at given `attack` against flat `targetDef`. */
export function spellDamageAtAttack(spell: SpellRule, attack: number, targetDef = 0, mult = 1, reduction = 0, tier?: number): number {
  return computeSpellDamage(spell, attack, { targetDef, mult, reduction, tier }).amount;
}

// ---------------------------------------------------------------------------------------------
// Cast state machine: mana, cooldowns, hold-to-cast. Emits events; the client turns them into FX.
// ---------------------------------------------------------------------------------------------

/** GDD Ch.1 "Hồi ma năng theo bối cảnh": 'world' regenerates over time; 'pvp' disables passive regen. */
export type ManaContext = 'world' | 'pvp';

export type CastFailReason = 'empty' | 'cooldown' | 'no_mana' | 'busy';

export type CastCancelReason = 'released_early' | 'interrupted' | 'no_mana';

export type CastEvent =
  | { type: 'cast'; slot: number; spell: SpellRule; tier: SpellTier }
  | { type: 'castStart'; slot: number; spell: SpellRule; tier: SpellTier; duration: number }
  | { type: 'castReady'; slot: number; spell: SpellRule; tier: SpellTier }
  | { type: 'castCancel'; slot: number; spell: SpellRule; tier: SpellTier; reason: CastCancelReason }
  | { type: 'holdStart'; slot: number; spell: SpellRule; tier: SpellTier }
  | { type: 'holdTick'; slot: number; spell: SpellRule; tier: SpellTier }
  | { type: 'holdEnd'; slot: number; spell: SpellRule; tier: SpellTier; reason: 'released' | 'no_mana' | 'interrupted' }
  | { type: 'fail'; slot: number; spell: SpellRule | null; reason: CastFailReason };

export interface SpellCasterStateSnapshot {
  readonly mana: number;
  readonly maxMana: number;
  readonly manaDelay: number;
  readonly cooldowns: readonly number[];
  readonly held: number;
  readonly heldTier: SpellTier;
  readonly tickAcc: number;
  readonly castSlot: number;
  readonly castTier: SpellTier;
  readonly castElapsed: number;
  readonly castDuration: number;
  readonly castReadyEmitted: boolean;
  /** Mana-regeneration context, so client prediction stops regenerating during PvP too. */
  readonly context?: ManaContext;
}

export class SpellCaster {
  maxMana: number;
  mana: number;
  readonly slots: (SpellRule | null)[];

  private readonly cooldowns: number[];
  private cooldownReduction = 0;
  private castSpeed = 1;
  private manaContext: ManaContext;
  private manaDelay = 0;
  private held = -1;
  private heldTier: SpellTier = 1;
  private castSlot = -1;
  private castTierVal: SpellTier = 1;
  private castElapsed = 0;
  private castDurationVal = 0;
  private castReadyEmitted = false;
  private tickAcc = 0;
  private events: CastEvent[] = [];

  constructor(
    loadout: readonly (string | null)[] = DEFAULT_LOADOUT,
    maxMana: number = MANA.max,
    cooldownReduction = 0,
    context: ManaContext = 'world',
  ) {
    this.maxMana = Math.max(1, maxMana);
    this.mana = this.maxMana;
    this.slots = loadout.map((id) => (id ? SPELL_RULES[id] ?? null : null));
    this.cooldowns = this.slots.map(() => 0);
    this.setCooldownReduction(cooldownReduction);
    this.manaContext = context;
  }

  /** Active mana-regeneration context ('world' = passive regen; 'pvp' = no passive regen). */
  get context(): ManaContext {
    return this.manaContext;
  }

  /** Switches mana-regeneration context ('world' | 'pvp'). */
  setContext(context: ManaContext): void {
    this.manaContext = context;
  }

  /** Sets cooldown reduction fraction (0..1). Effective cooldown = spell.cooldown × (1 − CDR). */
  setCooldownReduction(cdr: number): void {
    this.cooldownReduction = Number.isFinite(cdr) ? Math.max(0, Math.min(1, cdr)) : 0;
  }

  /** Sets cast speed multiplier (> 0, 1 = normal). Effective cast time = baseCastTime / castSpeed. */
  setCastSpeed(speed: number): void {
    this.castSpeed = Number.isFinite(speed) && speed > 0 ? speed : 1;
  }

  private effectiveCooldown(spell: SpellRule): number {
    return Math.max(0, spell.cooldown * (1 - this.cooldownReduction));
  }

  private effectiveCastTime(spell: SpellRule, tier: SpellTier): number {
    const base = spellCastTimeAtTier(spell, tier);
    return base <= 0 ? 0 : base / this.castSpeed;
  }

  /** Slot index of the spell currently being held or chanted, or -1. */
  get castingSlot(): number {
    return this.castSlot >= 0 ? this.castSlot : this.held;
  }

  get activeSpell(): SpellRule | null {
    const slot = this.castingSlot;
    return slot >= 0 ? this.slots[slot] : null;
  }

  /** True while holding a 'cast'-activation spell (chanting / waiting for release). */
  get isChanting(): boolean {
    return this.castSlot >= 0;
  }

  /** The spell currently being chanted (null when idle or using 'hold'). */
  get chantingSpell(): SpellRule | null {
    return this.castSlot >= 0 ? this.slots[this.castSlot] : null;
  }

  /** Active tier of the spell currently being chanted (or 1 when idle). */
  get chantingTier(): SpellTier {
    return this.castTierVal;
  }

  /** Total effective cast duration (s) of the current chant, or 0. */
  get castDuration(): number {
    return this.castSlot >= 0 ? this.castDurationVal : 0;
  }

  /** 0..1 progress of the current chant (1 = ready to release and fire). */
  get castProgress(): number {
    if (this.castSlot < 0) return 0;
    if (this.castDurationVal <= 0) return 1;
    return Math.min(1, this.castElapsed / this.castDurationVal);
  }

  /** True when chanting has reached full duration and releasing will fire the spell. */
  get castReady(): boolean {
    return this.castSlot >= 0 && this.castElapsed >= this.castDurationVal;
  }

  /** Remaining chant seconds until ready (0 once ready or idle). */
  get castTimeLeft(): number {
    return this.castSlot >= 0 ? Math.max(0, this.castDurationVal - this.castElapsed) : 0;
  }

  cooldownLeft(slot: number): number {
    return this.cooldowns[slot] ?? 0;
  }

  /** 0..1 fraction of the cooldown still remaining (for HUD). */
  cooldownFraction(slot: number): number {
    const s = this.slots[slot];
    if (!s) return 0;
    const cd = this.effectiveCooldown(s);
    if (cd <= 0) return 0;
    return Math.min(1, (this.cooldowns[slot] ?? 0) / cd);
  }

  /** Whether pressing `slot` at `tier` (default `spell.tierMin`) right now would start a cast. */
  check(slot: number, tier?: number): 'ok' | CastFailReason {
    const spell = this.slots[slot];
    if (!spell) return 'empty';
    if (this.held >= 0 || this.castSlot >= 0) return 'busy';
    if (this.cooldowns[slot] > 0) return 'cooldown';
    if ((spell.activation === 'instant' || spell.activation === 'cast') && this.mana < spellManaCostAtTier(spell, tier)) {
      return 'no_mana';
    }
    if (spell.activation === 'hold' && spellManaPerSecondAtTier(spell, tier) > 0 && this.mana < spell.minManaToStart) return 'no_mana';
    return 'ok';
  }

  press(slot: number, tier?: number): void {
    const spell = this.slots[slot] ?? null;
    const status = this.check(slot, tier);
    if (status !== 'ok') {
      this.events.push({ type: 'fail', slot, spell, reason: status });
      return;
    }
    const s = spell as SpellRule;
    const resolvedTier = clampSpellTier(tier ?? s.tierMin, s);
    if (s.activation === 'instant') {
      // GDD: mana is only spent once the spell is actually fired.
      const cost = spellManaCostAtTier(s, resolvedTier);
      this.mana -= cost;
      if (cost > 0) this.manaDelay = MANA.regenDelay;
      this.cooldowns[slot] = this.effectiveCooldown(s);
      this.events.push({ type: 'cast', slot, spell: s, tier: resolvedTier });
    } else if (s.activation === 'cast') {
      // GDD: hold to chant, release after castTime to fire; mana is NOT spent until fired.
      const duration = this.effectiveCastTime(s, resolvedTier);
      this.castSlot = slot;
      this.castTierVal = resolvedTier;
      this.castElapsed = 0;
      this.castDurationVal = duration;
      this.castReadyEmitted = duration <= 0;
      this.events.push({ type: 'castStart', slot, spell: s, tier: resolvedTier, duration });
      if (duration <= 0) {
        this.events.push({ type: 'castReady', slot, spell: s, tier: resolvedTier });
      }
    } else {
      this.held = slot;
      this.heldTier = resolvedTier;
      this.tickAcc = 0;
      this.events.push({ type: 'holdStart', slot, spell: s, tier: resolvedTier });
    }
  }

  release(slot: number): void {
    if (this.held === slot) {
      this.endHold('released');
      return;
    }
    if (this.castSlot === slot) {
      const spell = this.slots[slot] as SpellRule;
      const tier = this.castTierVal;
      const ready = this.castElapsed >= this.castDurationVal;
      this.clearCastState();
      if (!ready) {
        // Released before finishing chant: cancelled with zero mana spent and no cooldown.
        this.events.push({ type: 'castCancel', slot, spell, tier, reason: 'released_early' });
        return;
      }
      const cost = spellManaCostAtTier(spell, tier);
      if (this.mana < cost) {
        this.events.push({ type: 'castCancel', slot, spell, tier, reason: 'no_mana' });
        return;
      }
      this.mana -= cost;
      if (cost > 0) this.manaDelay = MANA.regenDelay;
      this.cooldowns[slot] = this.effectiveCooldown(spell);
      this.events.push({ type: 'cast', slot, spell, tier });
    }
  }

  /** Being hit / stunned / dodging cancels an active hold or chant. Chanting spends no mana when interrupted. */
  interrupt(): void {
    if (this.held >= 0) this.endHold('interrupted');
    if (this.castSlot >= 0) {
      const slot = this.castSlot;
      const tier = this.castTierVal;
      const spell = this.slots[slot] as SpellRule;
      this.clearCastState();
      this.events.push({ type: 'castCancel', slot, spell, tier, reason: 'interrupted' });
    }
  }

  private clearCastState(): void {
    this.castSlot = -1;
    this.castElapsed = 0;
    this.castDurationVal = 0;
    this.castReadyEmitted = false;
  }

  refill(): void {
    this.mana = this.maxMana;
    this.manaDelay = 0;
    this.cooldowns.fill(0);
  }

  setMaxMana(maxMana: number, refill = false): void {
    this.maxMana = Math.max(1, Number.isFinite(maxMana) ? maxMana : MANA.max);
    this.mana = refill ? this.maxMana : Math.min(this.maxMana, this.mana);
  }

  /** Exports full internal state for authoritative snapshot / client reconciliation. */
  exportState(): SpellCasterStateSnapshot {
    return {
      mana: this.mana,
      maxMana: this.maxMana,
      manaDelay: this.manaDelay,
      cooldowns: [...this.cooldowns],
      held: this.held,
      heldTier: this.heldTier,
      tickAcc: this.tickAcc,
      castSlot: this.castSlot,
      castTier: this.castTierVal,
      castElapsed: this.castElapsed,
      castDuration: this.castDurationVal,
      castReadyEmitted: this.castReadyEmitted,
      context: this.manaContext,
    };
  }

  /** Restores full internal state from an authoritative snapshot (clears unconsumed event queue). */
  restoreState(s: SpellCasterStateSnapshot): void {
    this.maxMana = Math.max(1, Number.isFinite(s.maxMana) ? s.maxMana : MANA.max);
    this.mana = Number.isFinite(s.mana) ? Math.max(0, Math.min(this.maxMana, s.mana)) : 0;
    this.manaDelay = Number.isFinite(s.manaDelay) ? Math.max(0, s.manaDelay) : 0;
    for (let i = 0; i < this.cooldowns.length; i++) {
      const cd = s.cooldowns[i];
      this.cooldowns[i] = Number.isFinite(cd) ? Math.max(0, cd) : 0;
    }
    this.held = Number.isInteger(s.held) && s.held >= -1 && s.held < this.slots.length ? s.held : -1;
    this.heldTier = clampSpellTier(s.heldTier);
    this.tickAcc = Number.isFinite(s.tickAcc) ? Math.max(0, s.tickAcc) : 0;
    this.castSlot = Number.isInteger(s.castSlot) && s.castSlot >= -1 && s.castSlot < this.slots.length ? s.castSlot : -1;
    this.castTierVal = clampSpellTier(s.castTier);
    this.castElapsed = Number.isFinite(s.castElapsed) ? Math.max(0, s.castElapsed) : 0;
    this.castDurationVal = Number.isFinite(s.castDuration) ? Math.max(0, s.castDuration) : 0;
    this.castReadyEmitted = Boolean(s.castReadyEmitted);
    if (s.context) this.manaContext = s.context;
    this.events = [];
  }

  private endHold(reason: 'released' | 'no_mana' | 'interrupted'): void {
    const slot = this.held;
    const tier = this.heldTier;
    const spell = this.slots[slot] as SpellRule;
    this.held = -1;
    this.cooldowns[slot] = this.effectiveCooldown(spell);
    this.events.push({ type: 'holdEnd', slot, spell, tier, reason });
  }

  /** Advances cooldowns, chanting progress, mana drain/regen and hold ticks. Returns the events since the last call. */
  update(dt: number): CastEvent[] {
    const safeDt = Math.max(0, dt);
    for (let i = 0; i < this.cooldowns.length; i++) {
      if (this.cooldowns[i] > 0) this.cooldowns[i] = Math.max(0, this.cooldowns[i] - safeDt);
    }

    if (this.castSlot >= 0) {
      this.castElapsed += safeDt;
      if (!this.castReadyEmitted && this.castElapsed >= this.castDurationVal) {
        this.castReadyEmitted = true;
        const spell = this.slots[this.castSlot] as SpellRule;
        this.events.push({ type: 'castReady', slot: this.castSlot, spell, tier: this.castTierVal });
      }
    }

    const heldSpell = this.held >= 0 ? this.slots[this.held] : null;
    const mps = heldSpell ? spellManaPerSecondAtTier(heldSpell, this.heldTier) : 0;
    const draining = heldSpell !== null && mps > 0;
    if (heldSpell && draining) {
      // Only pay for the time we can afford so ticks never out-damage the mana spent.
      const paidDt = Math.min(safeDt, this.mana / mps);
      this.mana = Math.max(0, this.mana - mps * paidDt);
      this.manaDelay = MANA.regenDelay;
      this.tickAcc += paidDt;
      const interval = heldSpell.stream?.tickInterval ?? 0.25;
      while (this.tickAcc >= interval) {
        this.tickAcc -= interval;
        this.events.push({ type: 'holdTick', slot: this.held, spell: heldSpell, tier: this.heldTier });
      }
      if (this.mana <= 0.0001) {
        this.mana = 0;
        this.endHold('no_mana');
      }
    } else if (heldSpell) {
      // Free hold (e.g. Đốm Lửa): no ticks, no drain.
      this.tickAcc = 0;
    }

    if (!draining) {
      this.manaDelay = Math.max(0, this.manaDelay - safeDt);
      if (this.manaContext === 'world' && this.manaDelay <= 0) {
        this.mana = Math.min(this.maxMana, this.mana + MANA.regenPerSecond * safeDt);
      }
    }

    const out = this.events;
    this.events = [];
    return out;
  }
}

// ---------------------------------------------------------------------------------------------
// Projectile stepping (orb / bolt).
// ---------------------------------------------------------------------------------------------

export interface ProjectileState {
  x: number;
  z: number;
  /** Horizontal part of the direction. With `y` / `dirY` the shot flies in 3D (aimed up or down). */
  dirX: number;
  dirZ: number;
  y?: number;
  dirY?: number;
  speed: number;
  traveled: number;
  range: number;
  radius: number;
}

export interface ProjectileStep {
  /** Target struck this step (nearest along the path), if any. */
  hit: CombatTarget | null;
  /** True when the projectile stopped because the world (building, wall...) blocked it. */
  blocked: boolean;
  /** True when the projectile ran out of range without hitting anything. */
  expired: boolean;
}

const SUBSTEP = 0.4;

/**
 * Distance from a projectile point to a target's body: a vertical capsule [y, y + height] when both have heights,
 * else the horizontal distance to the body axis.
 */
export function distanceToBody(x: number, y: number | undefined, z: number, t: CombatTarget): number {
  const h = Math.hypot(t.x - x, t.z - z);
  if (y === undefined || t.y === undefined) return h;
  const top = t.y + (t.height ?? DEFAULT_BODY_HEIGHT);
  const dy = y < t.y ? t.y - y : y > top ? y - top : 0;
  return Math.hypot(h, dy);
}

/**
 * Moves a projectile forward by `dt`, sub-stepped so fast bolts cannot tunnel through targets.
 * `isBlocked(x, z, y)` lets the caller plug in world collision (y is undefined for a flat 2D shot).
 */
export function stepProjectile(
  p: ProjectileState,
  dt: number,
  targets: readonly CombatTarget[],
  isBlocked: (x: number, z: number, y?: number) => boolean,
): ProjectileStep {
  const total = Math.min(p.speed * dt, p.range - p.traveled);
  const n = Math.max(1, Math.ceil(total / SUBSTEP));
  const step = total / n;
  for (let i = 0; i < n; i++) {
    p.x += p.dirX * step;
    p.z += p.dirZ * step;
    if (p.y !== undefined) p.y += (p.dirY ?? 0) * step;
    p.traveled += step;

    let best: CombatTarget | null = null;
    let bestD = Infinity;
    for (const t of targets) {
      if (!t.alive) continue;
      // The capsule surface: a centre distance <= radius sums means contact
      const d = distanceToBody(p.x, p.y, p.z, t);
      if (d <= t.radius + p.radius && d < bestD) {
        best = t;
        bestD = d;
      }
    }
    if (best) return { hit: best, blocked: false, expired: false };
    if (isBlocked(p.x, p.z, p.y)) return { hit: null, blocked: true, expired: false };
  }
  return { hit: null, blocked: false, expired: p.traveled >= p.range - 1e-6 };
}

/** Targets within `radius` of (x, z) — or of (x, y, z) when `y` is given — measured to their body surface. */
export function targetsInRadius(x: number, z: number, radius: number, targets: readonly CombatTarget[], y?: number): CombatTarget[] {
  return targets.filter((t) => t.alive && distanceToBody(x, y, z, t) - t.radius <= radius);
}
