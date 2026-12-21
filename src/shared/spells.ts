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
export type SpellActivation = 'instant' | 'hold';
export type SpellGroup = 'projectile' | 'basic_control' | 'small_scale';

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

export interface SpellDef {
  id: string;
  name: string;
  /** GDD tier 1..5 (designer-assigned for built-in spells). */
  tier: 1 | 2 | 3 | 4 | 5;
  /** `pure` = năng lượng thuần, không thuộc hệ nào. */
  element: ElementType | 'pure';
  group: SpellGroup;
  form: SpellForm;
  activation: SpellActivation;
  /** Mana spent when an instant spell is actually fired. */
  manaCost: number;
  /** Mana drained per second while a hold spell is active. */
  manaPerSecond: number;
  /** A hold spell needs at least this much mana to start. */
  minManaToStart: number;
  /** Seconds before the slot can be used again (starts when the cast ends). */
  cooldown: number;
  /** Multiplier on SPELL_POWER. For streams it is "per second". */
  damageMult: number;
  reaction: HitReaction;
  /** Horizontal push on the target (m/s impulse). */
  knockback: number;
  /** Movement speed multiplier while the spell is being cast (1 = unrestricted). */
  moveScale: number;
  projectile?: ProjectileDef;
  stream?: StreamDef;
  burn?: BurnDef;
  /** Main colour for FX (hex). */
  color: number;
  /** One-line description for UI / tooltips. */
  description: string;
}

/** Base spell damage before multipliers (stat-derived in the real game). (tạm) */
export const SPELL_POWER = GAME_DATA.leveling.atk.base;

/** Mana pool tuning (GDD Ch.1: ma năng hồi theo bối cảnh; ngoài thế giới thì hồi theo thời gian). (tạm) */
export const MANA = {
  max: 100,
  regenPerSecond: 6,
  /** Seconds after spending mana before regeneration resumes. */
  regenDelay: 2,
} as const;

export const SPELL_BOOK: Readonly<Record<string, SpellDef>> = {
  // ---- Nhóm 1: bắn tia / quả cầu ----
  hoa_cau: {
    id: 'hoa_cau',
    name: 'Hỏa Cầu',
    tier: 1,
    element: 'Hoa',
    group: 'projectile',
    form: 'orb',
    activation: 'instant',
    manaCost: 8,
    manaPerSecond: 0,
    minManaToStart: 0,
    cooldown: 0.7,
    damageMult: 1.0,
    reaction: 'flinch',
    knockback: 3.5,
    moveScale: 1,
    projectile: { speed: 17, range: 28, radius: 0.35, splashRadius: 1.7, splashMult: 0.5 },
    burn: { dps: 3, seconds: 3 },
    color: 0xff7a1f,
    description: 'Quả cầu lửa bay thẳng, nổ nhỏ khi trúng và đốt cháy mục tiêu.',
  },
  ma_luc_dan: {
    id: 'ma_luc_dan',
    name: 'Ma Lực Đạn',
    tier: 1,
    element: 'pure',
    group: 'projectile',
    form: 'bolt',
    activation: 'instant',
    manaCost: 5,
    manaPerSecond: 0,
    minManaToStart: 0,
    cooldown: 0.35,
    damageMult: 0.6,
    reaction: 'flinch',
    knockback: 2,
    moveScale: 1,
    projectile: { speed: 40, range: 32, radius: 0.22, splashRadius: 0, splashMult: 0 },
    color: 0xb48cff,
    description: 'Tia năng lượng thuần, nhanh và rẻ nhưng yếu.',
  },

  // ---- Nhóm 2: điều khiển cơ bản (0 ma năng) ----
  dom_lua: {
    id: 'dom_lua',
    name: 'Đốm Lửa',
    tier: 1,
    element: 'Hoa',
    group: 'basic_control',
    form: 'utility',
    activation: 'hold',
    manaCost: 0,
    manaPerSecond: 0,
    minManaToStart: 0,
    cooldown: 0,
    damageMult: 0,
    reaction: 'flinch',
    knockback: 0,
    moveScale: 1,
    color: 0xffc04a,
    description: 'Giữ để giữ một ngọn lửa nhỏ trên tay: thắp sáng, không tốn ma năng, gần như vô hại.',
  },

  // ---- Nhóm 3: quy mô nhỏ ----
  phun_lua: {
    id: 'phun_lua',
    name: 'Phun Lửa',
    tier: 1,
    element: 'Hoa',
    group: 'small_scale',
    form: 'stream',
    activation: 'hold',
    manaCost: 0,
    manaPerSecond: 14,
    minManaToStart: 5,
    cooldown: 0.5,
    damageMult: 1.5, // per second
    reaction: 'flinch',
    knockback: 1.6,
    moveScale: 0.45,
    stream: { range: 6.5, arc: Math.PI * 0.3, tickInterval: 0.12, pulseInterval: 0.5 },
    burn: { dps: 2, seconds: 2 },
    color: 0xff8a2a,
    description: 'Giữ để phun ngọn lửa tầm ngắn. Tốn ma năng theo giây, đi chậm khi phun.',
  },
};

/** Default loadout for the prototype: slots Q E R T F. `null` = empty slot. */
export const DEFAULT_LOADOUT: readonly (string | null)[] = ['hoa_cau', 'ma_luc_dan', 'phun_lua', 'dom_lua', null];

/** Keyboard codes of the 5 spell slots (GDD Ch.4 "Điều khiển"). */
export const SPELL_KEYS: readonly string[] = ['KeyQ', 'KeyE', 'KeyR', 'KeyT', 'KeyF'];

export interface SpellDamageOptions {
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
export function computeSpellDamage(spell: SpellDef, attack: number, opts: SpellDamageOptions = {}): DamageOutput {
  const tickScale = spell.stream ? spell.stream.tickInterval : 1;
  return computeDamage({
    base: attack * spell.damageMult * spell.tier * tickScale * (opts.mult ?? 1),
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
export function spellDamage(spell: SpellDef, targetDef = 0, mult = 1, reduction = 0): number {
  return spellDamageAtAttack(spell, SPELL_POWER, targetDef, mult, reduction);
}

/** Damage amount of a single hit/tick of `spell` at given `attack` against flat `targetDef`. */
export function spellDamageAtAttack(spell: SpellDef, attack: number, targetDef = 0, mult = 1, reduction = 0): number {
  return computeSpellDamage(spell, attack, { targetDef, mult, reduction }).amount;
}

// ---------------------------------------------------------------------------------------------
// Cast state machine: mana, cooldowns, hold-to-cast. Emits events; the client turns them into FX.
// ---------------------------------------------------------------------------------------------

export type CastFailReason = 'empty' | 'cooldown' | 'no_mana' | 'busy';

export type CastEvent =
  | { type: 'cast'; slot: number; spell: SpellDef }
  | { type: 'holdStart'; slot: number; spell: SpellDef }
  | { type: 'holdTick'; slot: number; spell: SpellDef }
  | { type: 'holdEnd'; slot: number; spell: SpellDef; reason: 'released' | 'no_mana' | 'interrupted' }
  | { type: 'fail'; slot: number; spell: SpellDef | null; reason: CastFailReason };

export class SpellCaster {
  maxMana: number;
  mana: number;
  readonly slots: (SpellDef | null)[];

  private readonly cooldowns: number[];
  private cooldownReduction = 0;
  // TODO(castSpeed): Tier-1 spells currently only support 'instant' and 'hold' activations with no
  // cast/wind-up duration. Wire PlayerLevelStats.castSpeed here once spells gain a cast-time phase.
  private manaDelay = 0;
  private held = -1;
  private tickAcc = 0;
  private events: CastEvent[] = [];

  constructor(loadout: readonly (string | null)[] = DEFAULT_LOADOUT, maxMana: number = MANA.max, cooldownReduction = 0) {
    this.maxMana = Math.max(1, maxMana);
    this.mana = this.maxMana;
    this.slots = loadout.map((id) => (id ? SPELL_BOOK[id] ?? null : null));
    this.cooldowns = this.slots.map(() => 0);
    this.setCooldownReduction(cooldownReduction);
  }

  /** Sets cooldown reduction fraction (0..1). Effective cooldown = spell.cooldown × (1 − CDR). */
  setCooldownReduction(cdr: number): void {
    this.cooldownReduction = Number.isFinite(cdr) ? Math.max(0, Math.min(1, cdr)) : 0;
  }

  private effectiveCooldown(spell: SpellDef): number {
    return Math.max(0, spell.cooldown * (1 - this.cooldownReduction));
  }

  /** Slot index of the hold spell being cast, or -1. */
  get castingSlot(): number {
    return this.held;
  }

  get activeSpell(): SpellDef | null {
    return this.held >= 0 ? this.slots[this.held] : null;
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

  /** Whether pressing `slot` right now would start a cast. */
  check(slot: number): 'ok' | CastFailReason {
    const spell = this.slots[slot];
    if (!spell) return 'empty';
    if (this.held >= 0) return 'busy';
    if (this.cooldowns[slot] > 0) return 'cooldown';
    if (spell.activation === 'instant' && this.mana < spell.manaCost) return 'no_mana';
    if (spell.activation === 'hold' && spell.manaPerSecond > 0 && this.mana < spell.minManaToStart) return 'no_mana';
    return 'ok';
  }

  press(slot: number): void {
    const spell = this.slots[slot] ?? null;
    const status = this.check(slot);
    if (status !== 'ok') {
      this.events.push({ type: 'fail', slot, spell, reason: status });
      return;
    }
    const s = spell as SpellDef;
    if (s.activation === 'instant') {
      // GDD: mana is only spent once the spell is actually fired.
      this.mana -= s.manaCost;
      if (s.manaCost > 0) this.manaDelay = MANA.regenDelay;
      this.cooldowns[slot] = this.effectiveCooldown(s);
      this.events.push({ type: 'cast', slot, spell: s });
    } else {
      this.held = slot;
      this.tickAcc = 0;
      this.events.push({ type: 'holdStart', slot, spell: s });
    }
  }

  release(slot: number): void {
    if (this.held === slot) this.endHold('released');
  }

  /** Being hit / stunned / dodging cancels a hold spell. Mana already drained stays spent. */
  interrupt(): void {
    if (this.held >= 0) this.endHold('interrupted');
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

  private endHold(reason: 'released' | 'no_mana' | 'interrupted'): void {
    const slot = this.held;
    const spell = this.slots[slot] as SpellDef;
    this.held = -1;
    this.cooldowns[slot] = this.effectiveCooldown(spell);
    this.events.push({ type: 'holdEnd', slot, spell, reason });
  }

  /** Advances cooldowns, mana drain/regen and hold ticks. Returns the events since the last call. */
  update(dt: number): CastEvent[] {
    for (let i = 0; i < this.cooldowns.length; i++) {
      if (this.cooldowns[i] > 0) this.cooldowns[i] = Math.max(0, this.cooldowns[i] - dt);
    }

    const spell = this.activeSpell;
    const draining = spell !== null && spell.manaPerSecond > 0;
    if (spell && draining) {
      // Only pay for the time we can afford so ticks never out-damage the mana spent.
      const paidDt = Math.min(dt, this.mana / spell.manaPerSecond);
      this.mana = Math.max(0, this.mana - spell.manaPerSecond * paidDt);
      this.manaDelay = MANA.regenDelay;
      this.tickAcc += paidDt;
      const interval = spell.stream?.tickInterval ?? 0.25;
      while (this.tickAcc >= interval) {
        this.tickAcc -= interval;
        this.events.push({ type: 'holdTick', slot: this.held, spell });
      }
      if (this.mana <= 0.0001) {
        this.mana = 0;
        this.endHold('no_mana');
      }
    } else if (spell) {
      // Free hold (e.g. Đốm Lửa): no ticks, no drain.
      this.tickAcc = 0;
    }

    if (!draining) {
      this.manaDelay = Math.max(0, this.manaDelay - dt);
      if (this.manaDelay <= 0) this.mana = Math.min(this.maxMana, this.mana + MANA.regenPerSecond * dt);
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
