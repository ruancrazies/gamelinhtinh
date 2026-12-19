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
  /** Feet height (m). When both attacker and target give it, hits also respect height (multi-layer world). */
  y?: number;
  /** Body height (m); `DEFAULT_BODY_HEIGHT` when missing. */
  height?: number;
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

/** Applies damage to vitals (clamped at 0). Mutates `v`. */
export function applyDamage(v: Vitals, damage: number): DamageResult {
  const dealt = Math.min(v.hp, damage);
  v.hp = Math.max(0, v.hp - damage);
  return { damage: dealt, hp: v.hp, killed: v.hp <= 0 };
}
