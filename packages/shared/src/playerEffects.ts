/**
 * Timed effects on a player (buffs, shields, slows, dash). All plain numbers in a fixed key order, so they can be
 * snapshotted, restored and hashed as one array. Keys ending in `Left` are seconds and count down by themselves.
 */
import { MONSTERS } from './gameData.ts';
import { clampSpellTier, spellTierDamageMult, spellScalesByTier, type SpellRule, type SpellTier, type StatusKind, type TierScale } from './spells.ts';

const KEYS = [
  'wetLeft', 'slowLeft', 'slowPower', 'rootLeft', 'healCutLeft', 'healCutPower',
  'shieldLeft', 'shieldHp', 'hasteLeft', 'hastePower', 'jumpLeft', 'defLeft', 'defPower', 'atkLeft', 'atkPower',
  'attackSpeedLeft', 'attackSpeedPower', 'damageCutLeft', 'damageCutPower', 'fireLeft', 'firePower',
  'steadyLeft', 'ccImmuneLeft', 'slowImmuneLeft', 'ccResistLeft', 'ccResistPower', 'stoneLeft', 'wardLeft',
  'weaponLeft', 'weaponMult', 'weaponKind',
  // Shapeshifting: `formKind` is an index into `FORM_KINDS`, `formLook` a monster number (see `formLookOf`).
  'formLeft', 'formKind', 'formTier', 'formHaste', 'formHealth', 'formLook',
  // Movement spells: counted down by `PlayerSim`, which moves the body with them.
  // Breathing water: gift of a Pearl of Breath.
  'gillsLeft',
  'dashTime', 'dashX', 'dashZ', 'anchorTime', 'anchorX', 'anchorY', 'anchorZ',
] as const;
type Key = (typeof KEYS)[number];
const TIMERS = KEYS.filter((k) => k.endsWith('Left'));

export const WEAPON_KINDS = ['single', 'chain', 'burst'] as const;

export const FORM_KINDS = ['none', 'scout', 'disguise', 'giant'] as const;
export type FormKind = (typeof FORM_KINDS)[number];

const MONSTER_IDS = [...MONSTERS.keys()];
/** Number of a monster species as a disguise; 0 is an ordinary villager. */
export const formLookOf = (monsterId: string): number => MONSTER_IDS.indexOf(monsterId) + 1;
export const formLookMonster = (look: number) => MONSTERS.get(MONSTER_IDS[look - 1] ?? '');

export type PlayerEffects = Record<Key, number>;

export function createPlayerEffects(): PlayerEffects {
  return Object.fromEntries(KEYS.map((k) => [k, 0])) as PlayerEffects;
}

export const exportEffects = (e: PlayerEffects): number[] => KEYS.map((k) => e[k]);

export function restoreEffects(e: PlayerEffects, values: readonly number[]): void {
  KEYS.forEach((k, i) => (e[k] = Number.isFinite(values[i]) ? values[i] : 0));
}

export function clearEffects(e: PlayerEffects): void {
  for (const k of KEYS) e[k] = 0;
}

export function tickEffects(e: PlayerEffects, dt: number): void {
  for (const k of TIMERS) if (e[k] > 0) e[k] = Math.max(0, e[k] - dt);
  if (e.shieldLeft <= 0) e.shieldHp = 0;
}

const active = (left: number, power: number): number => (left > 0 ? power : 0);

/** Walking speed factor from slows, haste, roots and stone form. */
export function effectSpeed(e: PlayerEffects): number {
  if (e.rootLeft > 0 || e.stoneLeft > 0) return 0;
  return (1 + active(e.hasteLeft, e.hastePower) + active(e.formLeft, e.formHaste)) * (1 - active(e.slowLeft, e.slowPower));
}

/** Applies a slow, root, soak... Returns the stun seconds that remain after resistances (0 when none). */
export function applyPlayerStatus(e: PlayerEffects, kind: StatusKind, seconds: number, power: number): number {
  if (kind === 'wet') {
    e.wetLeft = Math.max(e.wetLeft, seconds);
    return 0;
  }
  if (kind === 'healCut') {
    e.healCutLeft = Math.max(e.healCutLeft, seconds);
    e.healCutPower = power;
    return 0;
  }
  if (e.ccImmuneLeft > 0) return 0;
  const s = seconds * (1 - active(e.ccResistLeft, e.ccResistPower));
  if (kind === 'stun') return s;
  if (kind === 'root') e.rootLeft = Math.max(e.rootLeft, s);
  else if (e.slowImmuneLeft <= 0) {
    e.slowPower = Math.max(active(e.slowLeft, e.slowPower), power);
    e.slowLeft = Math.max(e.slowLeft, s);
  }
  return 0;
}

/** Gives `spell.support` to a player. Returns the HP it heals before heal reductions. */
export function applySupport(e: PlayerEffects, spell: SpellRule, tierIn: SpellTier, atk: number, maxHp: number, heal: boolean): number {
  const s = spell.support;
  if (!s) return 0;
  const tier = clampSpellTier(tierIn, spell);
  const scaled = spellScalesByTier(spell) ? spellTierDamageMult(tier) : 1;
  const at = (v: TierScale): number => v[0] + v[1] * tier;
  const { seconds } = s;
  const shield = (s.shieldFlat ?? 0) * scaled + (s.shieldAtk ?? 0) * scaled * atk;
  if (shield > 0) {
    e.shieldHp = Math.max(e.shieldHp, shield);
    e.shieldLeft = seconds;
  }
  if (s.haste) {
    e.hastePower = at(s.haste);
    e.hasteLeft = seconds;
    if (s.jump) e.jumpLeft = seconds;
  }
  if (s.def) [e.defPower, e.defLeft] = [at(s.def), seconds];
  if (s.atk) [e.atkPower, e.atkLeft] = [at(s.atk), seconds];
  if (s.attackSpeed) [e.attackSpeedPower, e.attackSpeedLeft] = [at(s.attackSpeed), seconds];
  if (s.damageCut) [e.damageCutPower, e.damageCutLeft] = [s.damageCut, seconds];
  if (s.fire) [e.firePower, e.fireLeft] = [s.fire, seconds];
  if (s.ccResist) [e.ccResistPower, e.ccResistLeft] = [s.ccResist, seconds];
  if (s.steady) e.steadyLeft = seconds;
  if (s.ccImmune) e.ccImmuneLeft = seconds;
  if (s.slowImmune) e.slowImmuneLeft = seconds;
  if (s.stone) e.stoneLeft = seconds;
  if (s.ward) e.wardLeft = seconds;
  if (s.weapon) {
    e.weaponMult = s.weapon.mult * (s.weapon.perTier ? tier : 1);
    e.weaponKind = WEAPON_KINDS.indexOf(s.weapon.kind);
    e.weaponLeft = seconds;
  }
  if (s.slowImmune || s.ccImmune) e.slowLeft = 0;
  if (s.ccImmune) e.rootLeft = 0;
  return heal ? (s.healAtk ?? 0) * scaled * atk + (s.healMax ?? 0) * maxHp : 0;
}
