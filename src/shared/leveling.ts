/** Level progression and level-scaled monster values. Pure TypeScript for client/server reuse. */
import { GAME_DATA, MONSTERS, TIERS, type LevelingConfig } from './gameData.ts';

export interface PlayerProgress {
  level: number;
  /** Experience accumulated toward the next level. */
  exp: number;
}

export interface PlayerLevelStats { maxHp: number; maxMp: number; atk: number; def: number; damageReduction: number }
export interface MonsterLevelStats { level: number; maxHp: number; atk: number; def: number; exp: number; title: string }
export interface LevelUpResult { gainedLevels: number; levels: number[]; acceptedExp: number }

export const LEVELING: LevelingConfig = GAME_DATA.leveling;
export const MAX_LEVEL = LEVELING.maxLevel;
/** Optional tuning hook for testing monster DEF mitigation. */
export const applyDefToMonsters = false;
/** Refill HP and MP after a level-up. */
export const levelUpRestore = true;

const boundedLevel = (level: number): number => Math.max(1, Math.min(MAX_LEVEL, Math.floor(Number.isFinite(level) ? level : 1)));
const curve = (c: { base: number; linear: number; quadratic: number }, level: number): number => {
  const n = level - 1;
  return Math.max(1, Math.round(c.base * (1 + c.linear * n + c.quadratic * n * n)));
};
const additiveCurve = (c: { base: number; linear: number; quadratic: number }, level: number): number => {
  const n = level - 1;
  return Math.max(1, Math.round(c.base + c.linear * n + c.quadratic * n * n));
};

export function expToNext(level: number): number {
  const l = boundedLevel(level);
  return Math.max(1, Math.round(LEVELING.exp.base * l ** LEVELING.exp.exponent));
}

/** Placeholder for future level-gap tuning; current EXP balance uses a neutral modifier. */
export function expLevelModifier(_playerLevel: number, _monsterLevel: number): number {
  return 1.0;
}

export function damageReduction(def: number, level: number): number {
  const safeDef = Math.max(0, Number.isFinite(def) ? def : 0);
  const safeLevel = boundedLevel(level);
  const { flat, levelFactor } = LEVELING.damageReduction;
  return safeDef / (safeDef + flat + levelFactor * safeLevel);
}

export function statsAtLevel(level: number, bonusMpFromItems = 0): PlayerLevelStats {
  const l = boundedLevel(level);
  return {
    maxHp: curve(LEVELING.hp, l),
    maxMp: Math.max(1, additiveCurve(LEVELING.mp, l) + Math.round(Math.max(0, bonusMpFromItems))),
    atk: curve(LEVELING.atk, l),
    def: curve(LEVELING.def, l),
    damageReduction: damageReduction(curve(LEVELING.def, l), l),
  };
}

export function normalizePlayerProgress(progress: Partial<PlayerProgress>): PlayerProgress {
  const level = boundedLevel(progress.level ?? 1);
  const maxExp = Math.max(0, expToNext(level) - 1);
  const exp = level >= MAX_LEVEL
    ? 0
    : Math.min(maxExp, Math.max(0, Math.floor(Number.isFinite(progress.exp) ? progress.exp! : 0)));
  return { level, exp };
}

/** Keeps a weapon's current Lv1 tuning while scaling its damage with player ATK. */
export function scaleWeaponDamage(baseDamage: number, level: number): number {
  return baseDamage * (statsAtLevel(level).atk / LEVELING.atk.base);
}

/** Adds XP in place, preserving overflow and stopping cleanly at the configured cap. */
export function addExp(state: PlayerProgress, amount: number): LevelUpResult {
  const levels: number[] = [];
  state.level = boundedLevel(state.level);
  state.exp = Math.max(0, Number.isFinite(state.exp) ? state.exp : 0);
  const acceptedExp = Math.max(0, Math.floor(Number.isFinite(amount) ? amount : 0));
  if (state.level >= MAX_LEVEL || acceptedExp <= 0) {
    if (state.level >= MAX_LEVEL) state.exp = 0;
    return { gainedLevels: 0, levels, acceptedExp: 0 };
  }
  state.exp += acceptedExp;
  while (state.level < MAX_LEVEL) {
    const needed = expToNext(state.level);
    if (state.exp < needed) break;
    state.exp -= needed;
    state.level++;
    levels.push(state.level);
  }
  if (state.level >= MAX_LEVEL) state.exp = 0;
  return { gainedLevels: levels.length, levels, acceptedExp };
}

function getMonsterAtLevel(speciesId: string, level: number): MonsterLevelStats | null {
  const species = MONSTERS.get(speciesId);
  if (!species || species.tier < 1 || species.tier > 8) return null;
  if (species.levelMin < 1 || species.levelMax < species.levelMin || species.levelMax > MAX_LEVEL) return null;
  const tier = TIERS.get(species.tier);
  if (!tier || tier.hp <= 0 || tier.damage <= 0 || tier.def <= 0 || tier.exp <= 0) return null;
  const safeLevel = Math.max(species.levelMin, Math.min(species.levelMax, Math.floor(Number.isFinite(level) ? level : species.levelMin)));
  const delta = safeLevel - species.levelMin;
  return {
    level: safeLevel,
    maxHp: Math.max(1, Math.round(tier.hp * species.hpMult * (1 + LEVELING.monsterGrowth.hp * delta))),
    atk: Math.max(1, Math.round(tier.damage * species.damageMult * (1 + LEVELING.monsterGrowth.atk * delta))),
    def: Math.max(1, Math.round(tier.def * (1 + LEVELING.monsterGrowth.def * delta))),
    exp: Math.max(1, Math.round(tier.exp * (1 + LEVELING.monsterGrowth.exp * delta))),
    title: tier.title,
  };
}

export function monsterStatsAtLevel(speciesId: string, level: number): MonsterLevelStats | null {
  return getMonsterAtLevel(speciesId, level);
}

export function monsterExpReward(speciesId: string, level: number): number {
  return getMonsterAtLevel(speciesId, level)?.exp ?? 0;
}
