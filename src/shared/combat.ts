/**
 * Combat rules (GDD Chapter 4) — pure TypeScript, no 'three' / DOM.
 * Kept in /shared so a future authoritative server can resolve hits with the exact same code
 * (GDD: "kết quả mỗi đòn do server quyết định, máy người chơi chỉ gửi thao tác và hiển thị lại").
 *
 * All numbers marked (tạm) in the GDD are tunable prototype values.
 */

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

export interface DamageInput {
  /** Base damage: skill/basic attack × character stat. */
  base: number;
  /** Additive bonuses, e.g. [0.1, 0.25] = +35%. */
  bonuses?: readonly number[];
  /** Element coefficient (1 = neutral). */
  elementMult?: number;
  /** Damage reduction from armour/gear, 0..1. */
  reduction?: number;
}

/**
 * Damage = base × (1 + Σ bonuses) × elementMult × (1 − reduction)   (GDD formula, tạm)
 * Always at least 1 so a hit that lands is never silently 0.
 */
export function computeDamage(input: DamageInput): number {
  const bonus = (input.bonuses ?? []).reduce((s, b) => s + b, 0);
  const reduction = Math.min(0.95, Math.max(0, input.reduction ?? 0));
  const raw = input.base * (1 + bonus) * (input.elementMult ?? 1) * (1 - reduction);
  return Math.max(1, Math.round(raw));
}

export interface CombatTarget {
  id: string;
  x: number;
  z: number;
  /** Body radius (m). */
  radius: number;
  alive: boolean;
}

/** Cone test: is `target` inside the attack's range and arc from `origin` facing `yaw`? */
export function isHit(
  origin: { x: number; z: number },
  yaw: number,
  atk: Pick<AttackDef, 'range' | 'arc'>,
  target: CombatTarget,
): boolean {
  if (!target.alive) return false;
  const dx = target.x - origin.x;
  const dz = target.z - origin.z;
  const dist = Math.hypot(dx, dz);
  if (dist - target.radius > atk.range) return false;
  if (dist < 0.0001) return true;
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  const cos = (dx * fx + dz * fz) / dist;
  const angle = Math.acos(Math.min(1, Math.max(-1, cos)));
  // Widen the cone by the angle the target's body subtends so grazing hits still count.
  const bodyHalfAngle = dist > target.radius ? Math.asin(Math.min(1, target.radius / dist)) : Math.PI;
  return angle <= atk.arc * 0.5 + bodyHalfAngle;
}

/** All targets hit by an attack, nearest first. */
export function findHits(
  origin: { x: number; z: number },
  yaw: number,
  atk: Pick<AttackDef, 'range' | 'arc'>,
  targets: readonly CombatTarget[],
): CombatTarget[] {
  const hits = targets.filter((t) => isHit(origin, yaw, atk, t));
  hits.sort((a, b) => Math.hypot(a.x - origin.x, a.z - origin.z) - Math.hypot(b.x - origin.x, b.z - origin.z));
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

/** Applies damage to vitals (clamped at 0). Mutates `v`. */
export function applyDamage(v: Vitals, damage: number): DamageResult {
  const dealt = Math.min(v.hp, damage);
  v.hp = Math.max(0, v.hp - damage);
  return { damage: dealt, hp: v.hp, killed: v.hp <= 0 };
}
