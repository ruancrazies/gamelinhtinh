/**
 * Shared physical body metrics for monsters (plan, visual/hitbox height, collision radius, poise).
 * Pure TypeScript in `packages/shared/src` — derived purely from `MonsterDef` so headless server simulation
 * (`MonsterSim`) and Three.js rendering (`MonsterBody`) agree on exact dimensions for every species.
 */
import { BOSS_TIER, type MonsterDef } from './gameData.ts';

export type MonsterBodyPlan = 'beast' | 'insect' | 'plant' | 'humanoid' | 'elemental' | 'serpent';

/** Visual/hitbox height is capped so 100 m+ titans still fit on screen and stay playable. */
export const MAX_VISUAL_HEIGHT = 40;

export const MONSTER_CATEGORY_PLAN: Readonly<Record<string, MonsterBodyPlan>> = {
  'Thú quái': 'beast',
  'Trùng quái': 'insect',
  'Thực quái': 'plant',
  'Bất tử hoang dã': 'humanoid',
  'Nguyên tố quái': 'elemental',
  'Thủy quái': 'serpent',
  'Long thú': 'serpent',
  'Cự thú': 'humanoid',
  'Ma quái': 'humanoid',
  'Yêu quái': 'humanoid',
  'Á nhân hoang dã': 'humanoid',
};

export function monsterBodyPlan(category: string): MonsterBodyPlan {
  return MONSTER_CATEGORY_PLAN[category] ?? 'beast';
}

export interface MonsterBodyMetrics {
  readonly plan: MonsterBodyPlan;
  readonly height: number;
  readonly radius: number;
  /** Large or high-tier monsters shrug off small hit reactions (0 = normal, 1 = heavy, 2 = boss/giant). */
  readonly poise: 0 | 1 | 2;
}

/**
 * Computes the canonical body plan, height, horizontal radius, and poise for a monster definition.
 * `scale` is `0.6` for split copies and `1` for normal spawns.
 */
export function monsterBodyMetrics(
  def: Pick<MonsterDef, 'category' | 'height' | 'tier'>,
  scale = 1,
): MonsterBodyMetrics {
  const plan = monsterBodyPlan(def.category);
  const height = Math.min(MAX_VISUAL_HEIGHT, Math.max(0.3, def.height)) * scale;
  const radius = Math.min(12, Math.max(0.3, height * (plan === 'humanoid' ? 0.22 : 0.4)));
  const poise: 0 | 1 | 2 =
    def.tier >= BOSS_TIER || height > 8 ? 2 : def.tier >= 4 || height > 3.5 ? 1 : 0;
  return { plan, height, radius, poise };
}
