/** Level progression and level-scaled monster values. Pure TypeScript for client/server reuse. */
import { GAME_DATA, MONSTERS, TIERS, type LevelingConfig } from './gameData.ts';

export interface PlayerProgress {
  level: number;
  /** Experience accumulated toward the next level. */
  exp: number;
}

/**
 * Additive stat bonuses contributed by external sources (stat tree, equipment, buffs).
 * Currently zero everywhere until stat tree & equipment are implemented.
 */
export interface StatModifiers {
  maxHp?: number;
  maxMp?: number;
  atk?: number;
  def?: number;
  /** Critical hit chance bonus (0..1). */
  critChance?: number;
  /** Critical damage bonus (e.g. 0.5 means +50% damage on crit). */
  critDamage?: number;
  /** Additive attack speed multiplier bonus (e.g. +0.30 → 1.30× speed). */
  attackSpeed?: number;
  /** Additive cast speed multiplier bonus (e.g. +0.40 → 1.40× speed). */
  castSpeed?: number;
  /** Cooldown reduction bonus (0..1). */
  cooldownReduction?: number;
  /** Armor penetration bonus: fraction of target DEF ignored (0..1). */
  armorPenetration?: number;
  /** Movement speed bonus fraction (e.g. 0.20 = +20% move speed). */
  moveSpeedBonus?: number;
}

/** Hook for combining future stat tree and equipment modifiers onto level baseline stats. */
export interface PlayerStatSources {
  tree?: StatModifiers;
  equipment?: StatModifiers;
}

export const EMPTY_STAT_MODIFIERS: Readonly<Required<StatModifiers>> = {
  maxHp: 0,
  maxMp: 0,
  atk: 0,
  def: 0,
  critChance: 0,
  critDamage: 0,
  attackSpeed: 0,
  castSpeed: 0,
  cooldownReduction: 0,
  armorPenetration: 0,
  moveSpeedBonus: 0,
};

/** Temporary baseline values for combat stats added from GDD Ch.1 "Cây thuộc tính" (tạm). */
export const BASE_COMBAT_STATS = {
  /** Tỉ lệ chí mạng nền (0..1). (tạm) */
  critChance: 0,
  /** Cộng thêm sát thương khi chí mạng (0.5 = gây 150%). (tạm) */
  critDamage: 0.5,
  /** Nhân tốc độ đánh nền (1 = bình thường). (tạm) */
  attackSpeed: 1,
  /** Nhân tốc độ niệm nền (1 = bình thường). (tạm) */
  castSpeed: 1,
  /** Phần trăm giảm hồi chiêu nền (0..). (tạm) */
  cooldownReduction: 0,
  /** Phần trăm DEF mục tiêu bị bỏ qua nền (0..1). (tạm) */
  armorPenetration: 0,
  /** Cộng thêm tốc chạy nền (phần trăm). (tạm) */
  moveSpeedBonus: 0,
} as const;

/**
 * Stat-tree bonus caps (GDD Ch.1 "Cây thuộc tính", tạm).
 * Defined as constants only — not enforced yet until the stat tree is implemented.
 */
export const STAT_TREE_CAPS = {
  critChance: 0.40,
  cooldownReduction: 0.30,
  castSpeed: 0.40,
  moveSpeedBonus: 0.20,
  attackSpeed: 0.30,
  armorPenetration: 0.30,
} as const;

export interface PlayerLevelStats {
  maxHp: number;
  maxMp: number;
  atk: number;
  def: number;
  /** Legacy percentage reduction from old formula; kept temporarily for QA comparison. */
  damageReduction: number;
  /** Critical hit chance (0..1). */
  critChance: number;
  /** Extra damage ratio on crit (e.g. 0.5 => 150% damage). */
  critDamage: number;
  /** Basic attack speed multiplier (1 = normal). */
  attackSpeed: number;
  /** Spell cast speed multiplier (1 = normal). */
  castSpeed: number;
  /** Cooldown reduction fraction (0..1). */
  cooldownReduction: number;
  /** Fraction of target DEF ignored (0..1). */
  armorPenetration: number;
  /** Movement speed bonus fraction (0 = normal). */
  moveSpeedBonus: number;
}
export interface MonsterLevelStats { level: number; maxHp: number; atk: number; def: number; exp: number; title: string }
export interface LevelUpResult { gainedLevels: number; levels: number[]; acceptedExp: number }

export const LEVELING: LevelingConfig = GAME_DATA.leveling;
export const MAX_LEVEL = LEVELING.maxLevel;
/** Enable monster DEF mitigation in gameplay (GDD Ch.4: DEF của quái được bật). */
export const applyDefToMonsters = true;
/** Refill HP and MP after a level-up. */
export const levelUpRestore = true;
/**
 * Temporary playtest boost for monster ATK (tạm) while monster stats in Excel / game_data.json
 * are not yet rebalanced for the GDD Ch.4 flat-DEF formula.
 * Per-tier multipliers (tiers 1–8) target ~40→6 monster hits to down a same-level baseline player
 * (matching docs/balance/qa-balance-curve.md) and eliminate 0-damage Tier 1–2 hits on player DEF.
 * Flip to `false` (or remove) once workbook numbers are finalized.
 */
export const useTempMonsterTuning = true;
export const TEMP_MONSTER_ATK_MULT: Readonly<Record<number, number>> = {
  1: 4.25,
  2: 4.0,
  3: 4.5,
  4: 5.25,
  5: 7.0,
  6: 6.5,
  7: 6.0,
  8: 6.25,
};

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

/**
 * Legacy percentage damage reduction: DEF / (DEF + 466 + 24 * L).
 * TEMPORARY: kept only for QA comparison via DAMAGE_MODEL = 'legacyPercent'; never used in gameplay
 * and will be removed after combat numbers are rebalanced.
 */
export function damageReduction(def: number, level: number): number {
  const safeDef = Math.max(0, Number.isFinite(def) ? def : 0);
  const safeLevel = boundedLevel(level);
  const { flat, levelFactor } = LEVELING.damageReduction;
  return safeDef / (safeDef + flat + levelFactor * safeLevel);
}

const finiteOrZero = (n: number | undefined): number => (n !== undefined && Number.isFinite(n) ? n : 0);
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/** Sums any number of partial stat modifier sources into a single complete modifier set. */
export function combineStatModifiers(...sources: ReadonlyArray<StatModifiers | undefined>): Required<StatModifiers> {
  const total: Required<StatModifiers> = { ...EMPTY_STAT_MODIFIERS };
  for (const s of sources) {
    if (!s) continue;
    total.maxHp += finiteOrZero(s.maxHp);
    total.maxMp += finiteOrZero(s.maxMp);
    total.atk += finiteOrZero(s.atk);
    total.def += finiteOrZero(s.def);
    total.critChance += finiteOrZero(s.critChance);
    total.critDamage += finiteOrZero(s.critDamage);
    total.attackSpeed += finiteOrZero(s.attackSpeed);
    total.castSpeed += finiteOrZero(s.castSpeed);
    total.cooldownReduction += finiteOrZero(s.cooldownReduction);
    total.armorPenetration += finiteOrZero(s.armorPenetration);
    total.moveSpeedBonus += finiteOrZero(s.moveSpeedBonus);
  }
  return total;
}

export function statsAtLevel(level: number, bonusMpOrSources: number | PlayerStatSources = 0): PlayerLevelStats {
  const l = boundedLevel(level);
  const bonusMp = typeof bonusMpOrSources === 'number' ? Math.max(0, finiteOrZero(bonusMpOrSources)) : 0;
  const mod = typeof bonusMpOrSources === 'number'
    ? EMPTY_STAT_MODIFIERS
    : combineStatModifiers(bonusMpOrSources.tree, bonusMpOrSources.equipment);
  const def = Math.max(0, Math.round(curve(LEVELING.def, l) + mod.def));
  return {
    maxHp: Math.max(1, Math.round(curve(LEVELING.hp, l) + mod.maxHp)),
    maxMp: Math.max(1, additiveCurve(LEVELING.mp, l) + Math.round(Math.max(0, bonusMp + mod.maxMp))),
    atk: Math.max(1, Math.round(curve(LEVELING.atk, l) + mod.atk)),
    def,
    damageReduction: damageReduction(def, l),
    critChance: clamp(BASE_COMBAT_STATS.critChance + mod.critChance, 0, 1),
    critDamage: Math.max(0, BASE_COMBAT_STATS.critDamage + mod.critDamage),
    attackSpeed: Math.max(0.1, BASE_COMBAT_STATS.attackSpeed + mod.attackSpeed),
    castSpeed: Math.max(0.1, BASE_COMBAT_STATS.castSpeed + mod.castSpeed),
    cooldownReduction: clamp(BASE_COMBAT_STATS.cooldownReduction + mod.cooldownReduction, 0, 1),
    armorPenetration: clamp(BASE_COMBAT_STATS.armorPenetration + mod.armorPenetration, 0, 1),
    moveSpeedBonus: Math.max(-0.9, BASE_COMBAT_STATS.moveSpeedBonus + mod.moveSpeedBonus),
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
  const tempAtkMult = useTempMonsterTuning ? (TEMP_MONSTER_ATK_MULT[species.tier] ?? 1) : 1;
  return {
    level: safeLevel,
    maxHp: Math.max(1, Math.round(tier.hp * species.hpMult * (1 + LEVELING.monsterGrowth.hp * delta))),
    atk: Math.max(1, Math.round(tier.damage * species.damageMult * (1 + LEVELING.monsterGrowth.atk * delta) * tempAtkMult)),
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
