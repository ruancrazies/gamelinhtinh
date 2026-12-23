/** Splits a kill between everyone who contributed (`apps/server/src/rewards.ts`). Pure and side-effect free. */

export interface RewardShare {
  readonly playerId: string;
  /** Part of the monster's EXP, 0..1. All shares of a kill sum to 1. */
  readonly fraction: number;
}

/**
 * Damage is pooled per party; each party earns its fraction of all damage dealt and splits it evenly between
 * `eligible` members. `membersOf` returns those members (alive, close enough), the attacker's party as a whole.
 */
export function splitKill(
  contributions: readonly (readonly [attackerId: string, damage: number])[],
  membersOf: (attackerId: string) => readonly string[],
): RewardShare[] {
  const pools = new Map<string, { members: readonly string[]; damage: number }>();
  let total = 0;
  for (const [attackerId, damage] of contributions) {
    const members = [...membersOf(attackerId)].sort();
    if (members.length === 0 || damage <= 0) continue;
    const key = members.join('|');
    const pool = pools.get(key) ?? { members, damage: 0 };
    pool.damage += damage;
    pools.set(key, pool);
    total += damage;
  }
  return [...pools.values()].flatMap((p) => p.members.map((playerId) => ({ playerId, fraction: p.damage / total / p.members.length })));
}

/** Picks who gets one loot roll, weighted by share. `random` is in [0, 1). */
export function pickLooter(shares: readonly RewardShare[], random: number): string | null {
  let left = random;
  for (const s of shares) {
    left -= s.fraction;
    if (left < 0) return s.playerId;
  }
  return shares.length > 0 ? shares[shares.length - 1].playerId : null;
}
