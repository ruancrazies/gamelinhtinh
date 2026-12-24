/**
 * Combat rules (GDD Chapter 4) — pure TypeScript, no 'three' / DOM.
 * Kept in /shared so a future authoritative server can resolve hits with the exact same code
 * (GDD: "kết quả mỗi đòn do server quyết định, máy người chơi chỉ gửi thao tác và hiển thị lại").
 *
 * All numbers marked (tạm) in the GDD are tunable prototype values.
 */
import { BASE_COMBAT_STATS, damageReduction } from './leveling.ts';

/** Hit reaction tiers (GDD "Phản ứng khi trúng đòn"). */
export type HitReaction = 'flinch' | 'stun' | 'knockdown';

/** Basic-attack definitions. Facing convention: direction = (sin(yaw), cos(yaw)) on the XZ plane. */
export interface AttackDef {
  id: string;
  /** Multiplier on the attacker's base damage. */
  damageMult: number;
  /** Reach measured from the attacker's centre to the target's surface (m). */
  range: number;
  /** Full cone angle (rad). */
  arc: number;
  reaction: HitReaction;
  /** Horizontal push applied to the target (m/s initial impulse). */
  knockback: number;
  /** Whole animation length (s). */
  duration: number;
  /** Moment inside the animation when the hit is resolved (s). */
  hitTime: number;
  /** Extra time after the animation in which pressing attack continues the chain (s). */
  comboWindow: number;
}

/** 3-hit chain: two light hits (flinch) then a heavy finisher (knockdown). (tạm) */
export const BASIC_COMBO: readonly AttackDef[] = [
  { id: 'slash_1', damageMult: 1.0, range: 2.6, arc: Math.PI * 0.75, reaction: 'flinch', knockback: 2.5, duration: 0.46, hitTime: 0.2, comboWindow: 0.55 },
  { id: 'slash_2', damageMult: 1.1, range: 2.6, arc: Math.PI * 0.75, reaction: 'flinch', knockback: 3.0, duration: 0.46, hitTime: 0.2, comboWindow: 0.55 },
  { id: 'slash_3', damageMult: 1.9, range: 3.0, arc: Math.PI * 0.9, reaction: 'knockdown', knockback: 8.5, duration: 0.68, hitTime: 0.32, comboWindow: 0.3 },
];

/**
 * GDD Ch.4: PvP is banned in safe zones, but that rule is about players.
 * Hitting NPCs (PvE) is allowed everywhere by default; flip this to forbid it inside safe zones.
 */
export const ALLOW_NPC_DAMAGE_IN_SAFE_ZONE = true;

/**
 * Global default for player-vs-player damage (disabled until Phase 4 zone PvP rules are wired).
 */
export const DEFAULT_PVP_ENABLED = false;

/** Global on/off, or a rule deciding per (attacker, target) pair of players. */
export type PvpPolicy = boolean | ((attackerId: string, targetId: string) => boolean);

/** Identifies who dealt a hit (a player/entity ID, or `ENVIRONMENT_ATTACKER_ID`). */
export type AttackerId = string;

/** Sentinel attacker ID for non-player / environmental damage sources. */
export const ENVIRONMENT_ATTACKER_ID: AttackerId = 'environment';

/** Returns true when `attackerId` represents environment / non-entity damage rather than an actor. */
export function isEnvironmentAttacker(attackerId: AttackerId | null | undefined): boolean {
  return !attackerId || attackerId === ENVIRONMENT_ATTACKER_ID;
}

/** Category of a damageable actor (used for PvP and friendly-fire rules). */
export type DamageableKind = 'player' | 'npc' | 'monster';

/** Player survivability + dodge tuning (tạm). */
export const PLAYER_COMBAT = {
  maxHp: 200,
  maxStamina: 100,
  dodgeCost: 20,
  dodgeDuration: 0.32,
  dodgeInvuln: 0.36,
  dodgeSpeed: 9,
  staminaRegen: 28,
  staminaRegenDelay: 0.7,
  /** Idle seconds without being hit before out-of-combat HP regen starts, and its rate (HP/s). */
  outOfCombatDelay: 8,
  outOfCombatRegen: 4,
  staggerSeconds: 0.32,
  respawnSeconds: 3,
} as const;

/** NPC melee attack (single swing with a telegraphed wind-up). (tạm) */
export const NPC_ATTACK = {
  range: 2.0,
  arc: Math.PI * 0.8,
  windup: 0.6,
  recover: 0.55,
  cooldown: 1.2,
  aggroLose: 32,
  guardAlertRadius: 20,
} as const;

/**
 * Damage mitigation model.
 * - 'flatDef': GDD Ch.4 formula (flat DEF subtraction, no damage floor). Active gameplay model.
 * - 'legacyPercent': old DEF / (DEF + 466 + 24 * L) formula kept TEMPORARILY for QA comparison only;
 *   do NOT use in gameplay — will be removed after combat numbers are rebalanced.
 */
export type DamageModel = 'flatDef' | 'legacyPercent';
export const DAMAGE_MODEL: DamageModel = 'flatDef';

export interface DamageInput {
  /** Base damage: skill/basic attack × character stat. */
  base: number;
  /** Additive bonuses, e.g. [0.1, 0.25] = +35%. */
  bonuses?: readonly number[];
  /** Element coefficient (1 = neutral). */
  elementMult?: number;
  /** Target flat DEF stat (0 = no defense). Ignored when `isDot` is true. */
  targetDef?: number;
  /** Target level — used ONLY when `model === 'legacyPercent'` (temporary QA comparison). */
  targetLevel?: number;
  /** Attacker armor penetration 0..1: fraction of target DEF ignored. */
  armorPenetration?: number;
  /** Attacker critical hit chance 0..1. */
  critChance?: number;
  /** Attacker critical damage bonus (e.g. 0.5 => 150% pre-DEF damage on crit). */
  critDamage?: number;
  /** Damage over time (burn, poison, bleed...): bypasses DEF completely. */
  isDot?: boolean;
  /** Optional percentage damage reduction applied last (shields, buffs, species reduction), 0..1. */
  reduction?: number;
  /** Deterministic RNG returning [0, 1) for crit resolution (never uses Math.random in packages/shared/src). */
  rand?: () => number;
  /** Optional override for QA comparison only; defaults to DAMAGE_MODEL ('flatDef'). */
  model?: DamageModel;
}

export interface DamageOutput {
  /** Final floating-point damage (not prematurely rounded; >= 0, no minimum floor). */
  amount: number;
  /** True when this hit landed as a critical strike. */
  isCrit: boolean;
  /**
   * True when effective DEF completely negated a non-DoT hit (preDef > 0 and effectiveDef >= preDef).
   * Always false for DoT hits (which bypass DEF) and for 0-base/0-preDef hits.
   * Lets server/client emit a "blocked hit" event cleanly.
   */
  blocked: boolean;
}

/**
 * Single pure damage formula (GDD Ch.4 "Sát thương"):
 *   preDef       = base × (1 + Σ bonuses) × elementMult × (isCrit ? 1 + critDamage : 1)
 *   effectiveDef = targetDef × (1 − armorPenetration)
 *   amount       = isDot ? preDef : max(preDef − effectiveDef, 0)
 * Optional percentage reduction (shields/buffs/species) multiplies last.
 * No minimum damage floor: if effectiveDef >= preDef, result is 0.
 * Returns floating-point `amount`; rounding happens at display sites.
 */
export function computeDamage(input: DamageInput): DamageOutput {
  const base = Number.isFinite(input.base) ? Math.max(0, input.base) : 0;
  let bonus = 0;
  if (input.bonuses) {
    for (const b of input.bonuses) {
      if (Number.isFinite(b)) bonus += b;
    }
  }
  const bonusMult = Math.max(0, 1 + bonus);
  const elementMult = input.elementMult !== undefined && Number.isFinite(input.elementMult)
    ? Math.max(0, input.elementMult)
    : 1;

  const critChance = input.critChance !== undefined && Number.isFinite(input.critChance)
    ? Math.max(0, Math.min(1, input.critChance))
    : 0;
  const critDamage = input.critDamage !== undefined && Number.isFinite(input.critDamage)
    ? Math.max(0, input.critDamage)
    : BASE_COMBAT_STATS.critDamage;
  const isCrit = critChance > 0 && (input.rand ? input.rand() < critChance : critChance >= 1);

  const preDef = base * bonusMult * elementMult * (isCrit ? 1 + critDamage : 1);

  const targetDef = input.targetDef !== undefined && Number.isFinite(input.targetDef)
    ? Math.max(0, input.targetDef)
    : 0;
  const armorPen = input.armorPenetration !== undefined && Number.isFinite(input.armorPenetration)
    ? Math.max(0, Math.min(1, input.armorPenetration))
    : 0;
  const effectiveDef = targetDef * (1 - armorPen);

  const model = input.model ?? DAMAGE_MODEL;
  let afterDef: number;
  let blocked = false;
  if (input.isDot) {
    afterDef = preDef;
  } else if (model === 'legacyPercent') {
    // TEMPORARY legacy comparison path (DEF / (DEF + 466 + 24*L)); not used in gameplay.
    const legacyPct = damageReduction(effectiveDef, input.targetLevel ?? 1);
    afterDef = preDef * (1 - legacyPct);
  } else {
    afterDef = Math.max(preDef - effectiveDef, 0);
    blocked = preDef > 0 && afterDef <= 0;
  }

  const reduction = input.reduction !== undefined && Number.isFinite(input.reduction)
    ? Math.min(0.95, Math.max(0, input.reduction))
    : 0;
  const rawAmount = afterDef * (1 - reduction);
  const amount = Number.isFinite(rawAmount) ? Math.max(0, rawAmount) : 0;
  return { amount, isCrit, blocked };
}

export interface CombatTarget {
  id: string;
  x: number;
  z: number;
  /** Body radius (m). */
  radius: number;
  alive: boolean;
  /** Feet height (m). When both attacker and target give it, hits also respect height (multi-layer world). */
  y?: number;
  /** Body height (m); `DEFAULT_BODY_HEIGHT` when missing. */
  height?: number;
}

/**
 * Shared contract for every entity that can take damage (players, NPCs, monsters).
 * Pure simulation data in `packages/shared/src` so client and server resolve hits identically.
 */
export interface Damageable extends CombatTarget {
  y: number;
  /** Body height (m): used for vertical reach, ranged aim chest, and floating effects. */
  readonly height: number;
  /** Flat DEF stat used by the GDD Ch.4 damage formula (0 when unarmored). */
  readonly defense: number;
  /** Extra percentage damage reduction (shields/buffs/species), 0..1. */
  readonly reduction: number;
  readonly vitals: Vitals;
  /** Actor category (`player`, `npc`, `monster`) used for PvP / friendly-fire rules. */
  readonly kind?: DamageableKind;
  /** True during dodge i-frames: attacks pass through instead of landing. */
  readonly invulnerable?: boolean;
  /** Spell statuses that change the damage taken. */
  readonly status?: { readonly wetLeft: number };
}

/**
 * Returns true if an attacker (`attackerId`, `attackerKind`) is allowed to damage `target`.
 * - Dead targets and self-hits (`target.id === attackerId`) are always rejected.
 * - Targets in dodge i-frames cannot be hit, so projectiles fly through and no burn is applied.
 * - Player-vs-player hits follow `pvp` (off by default; the server passes the zone / duel rule).
 */
export function canAttackTarget(
  attackerId: AttackerId,
  attackerKind: DamageableKind,
  target: Pick<Damageable, 'id' | 'alive' | 'kind' | 'invulnerable'>,
  pvp: PvpPolicy = DEFAULT_PVP_ENABLED,
): boolean {
  if (!target.alive) return false;
  if (target.id === attackerId || target.invulnerable) return false;
  if (attackerKind === 'player' && target.kind === 'player') {
    return typeof pvp === 'function' ? pvp(attackerId, target.id) : pvp;
  }
  return true;
}

/** Where an attack comes from. `y` / `height` turn on the vertical rules. */
export interface AttackOrigin {
  x: number;
  z: number;
  y?: number;
  height?: number;
}

/** Body height assumed for a combatant that does not say (a standing human). */
export const DEFAULT_BODY_HEIGHT = 1.75;
/** Melee / area reach beyond the vertical overlap of the two bodies (m): a step or a curb, not a cliff. */
export const MELEE_VERTICAL_REACH = 0.8;

/** Vertical gap between two bodies' spans [y, y + height] (0 when they overlap). */
export function verticalGap(aY: number, aH: number, bY: number, bH: number): number {
  return Math.max(0, bY - (aY + aH), aY - (bY + bH));
}

/** Point a ranged attack aims at: the target's chest. */
export function chestOf(t: CombatTarget): { x: number; y: number; z: number } {
  return { x: t.x, y: (t.y ?? 0) + (t.height ?? DEFAULT_BODY_HEIGHT) * 0.6, z: t.z };
}

/**
 * Cone test: is `target` inside the attack's range and arc from `origin` facing `yaw`?
 *
 * With heights on both sides:
 *  - a melee / area attack (no `pitch`) only lands when the bodies' vertical spans are within `verticalReach`
 *    (default `MELEE_VERTICAL_REACH`) — a monster on the ground cannot slash a player standing on a floating platform;
 *  - an aimed cone (`pitch` set, e.g. a flame stream) is a 3D cone: the target's chest must also lie within
 *    `arc / 2` of the aim pitch, and the range is the 3D distance.
 */
export function isHit(
  origin: AttackOrigin,
  yaw: number,
  atk: Pick<AttackDef, 'range' | 'arc'> & { pitch?: number; verticalReach?: number },
  target: CombatTarget,
): boolean {
  if (!target.alive) return false;
  const dx = target.x - origin.x;
  const dz = target.z - origin.z;
  const dist = Math.hypot(dx, dz);
  const vertical = origin.y !== undefined && target.y !== undefined;
  let reachDist = dist;
  if (vertical) {
    const oh = origin.height ?? DEFAULT_BODY_HEIGHT;
    const th = target.height ?? DEFAULT_BODY_HEIGHT;
    if (atk.pitch === undefined) {
      if (verticalGap(origin.y!, oh, target.y!, th) > (atk.verticalReach ?? MELEE_VERTICAL_REACH)) return false;
    } else {
      const muzzleY = origin.y! + oh * 0.75;
      const chestY = target.y! + th * 0.6;
      const dy = chestY - muzzleY;
      reachDist = Math.hypot(dist, dy);
      const elev = Math.atan2(dy, dist);
      const bodyHalfV = reachDist > th * 0.5 ? Math.asin(Math.min(1, (th * 0.5) / reachDist)) : Math.PI;
      if (Math.abs(elev - atk.pitch) > atk.arc * 0.5 + bodyHalfV) return false;
    }
  }
  if (reachDist - target.radius > atk.range) return false;
  if (dist < 0.0001) return true;
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  const cos = (dx * fx + dz * fz) / dist;
  const angle = Math.acos(Math.min(1, Math.max(-1, cos)));
  // Widen the cone by the angle the target's body subtends so grazing hits still count.
  const bodyHalfAngle = dist > target.radius ? Math.asin(Math.min(1, target.radius / dist)) : Math.PI;
  return angle <= atk.arc * 0.5 + bodyHalfAngle;
}

/** 3D distance between two combat positions when both have heights, else the horizontal one. */
function combatDistance(origin: AttackOrigin, t: CombatTarget): number {
  const h = Math.hypot(t.x - origin.x, t.z - origin.z);
  if (origin.y === undefined || t.y === undefined) return h;
  return Math.hypot(h, t.y - origin.y);
}

/** All targets hit by an attack, nearest first. */
export function findHits(
  origin: AttackOrigin,
  yaw: number,
  atk: Pick<AttackDef, 'range' | 'arc'> & { pitch?: number; verticalReach?: number },
  targets: readonly CombatTarget[],
): CombatTarget[] {
  const hits = targets.filter((t) => isHit(origin, yaw, atk, t));
  hits.sort((a, b) => combatDistance(origin, a) - combatDistance(origin, b));
  return hits;
}

export interface Vitals {
  hp: number;
  maxHp: number;
}

export interface DamageResult {
  damage: number;
  hp: number;
  killed: boolean;
}

/** Applies damage to vitals (clamped at 0, preserves float precision). Mutates `v`. */
export function applyDamage(v: Vitals, damage: number): DamageResult {
  const safeDamage = Number.isFinite(damage) ? Math.max(0, damage) : 0;
  const dealt = Math.min(v.hp, safeDamage);
  v.hp = Math.max(0, v.hp - safeDamage);
  return { damage: dealt, hp: v.hp, killed: v.hp <= 0 };
}
