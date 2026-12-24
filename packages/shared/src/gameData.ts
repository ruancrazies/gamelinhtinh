/**
 * Designer data (data/game_data.json, the source of truth) plus the rules that turn those rows into
 * numbers the game uses. Pure TS: no 'three' / DOM.
 * The Excel workbook in docs/ is only a view of this data: refresh it with `npm run export:excel`.
 *
 * Every value here can change when the design changes, so the game must never assume a specific
 * monster, skill or item exists: look things up by ID and fall back gracefully.
 */
import raw from '../../../data/game_data.json';
import type { HitReaction } from './combat.ts';

export interface TierDef {
  tier: number;
  title: string;
  hp: number;
  damage: number;
  exp: number;
  def: number;
  levelMin: number;
  levelMax: number;
  playerLevelMin: number;
  playerLevelMax: number;
}

export interface StatCurveDef { base: number; linear: number; quadratic: number }
export interface LevelingConfig {
  maxLevel: number;
  hp: StatCurveDef;
  mp: StatCurveDef;
  atk: StatCurveDef;
  def: StatCurveDef;
  exp: { base: number; exponent: number };
  damageReduction: { flat: number; levelFactor: number };
}

export interface RegionTierRange {
  region: string;
  name: string;
  minTier: number;
  maxTier: number;
}

export interface MonsterDef {
  id: string;
  name: string;
  nameVi: string;
  tier: number;
  levelMin: number;
  levelMax: number;
  category: string;
  magicType: string;
  /** Hỏa, Thủy, Lôi, Phong, Thổ or a dị nguyên type; '' = none. */
  element: string;
  regions: string[];
  /** Thụ động, Hung hăng, Bầy đàn, Canh giữ, Phục kích, Bỏ chạy */
  behavior: string;
  /** Cả hai, Chỉ ngày, Chỉ đêm */
  activeTime: string;
  height: number;
  hpMult: number;
  damageMult: number;
  reduction: number;
  speed: number;
  detectRange: number;
  resist: string[];
  weak: string[];
  skills: string[];
  dropTable: string;
  respawnSeconds: number;
  description: string;
  /** A boss below `BOSS_TIER`: the lord of a dungeon. */
  boss?: boolean;
  /** EXP compared with a common monster of its level; 1 when absent. */
  expMult?: number;
  /** Later stages of a boss fight, in order. */
  phases?: MonsterPhaseDef[];
}

export interface MonsterPhaseDef {
  /** Starts when HP falls below this fraction. */
  below: number;
  /** Shown to the players when it starts. */
  name: string;
  /** Replaces the skills of the monster. */
  skills: string[];
  /** Added to the walking speed, 0.25 = +25%. */
  speed: number;
}

export interface MonsterSkillDef {
  id: string;
  name: string;
  /** Cận chiến, Phóng, Vùng, Lao tới, Triệu hồi, Buff, Hồi máu */
  kind: string;
  element: string;
  damageMult: number;
  range: number;
  /** Free text such as "90°", "bán kính 6 m", "nổ 1.5 m", "3 bộ xương". */
  area: string;
  windup: number;
  cooldown: number;
  /** Khựng, Choáng, Ngã */
  reaction: string;
  knockback: number;
  effect: string;
  effectSeconds: number;
  counter: string;
  description: string;
  /** Species called by a "Triệu hồi" skill; the caster's own kind when absent. */
  summons?: string;
}

export interface ItemDef {
  id: string;
  name: string;
  type: string;
  rarity: string;
  maxStack: number;
  price: number;
  /** GDD Ch.1: some special items never drop when the player dies. */
  dropsOnDeath: boolean;
  /** What it is for ('' = not decided yet). */
  use: string;
  /** Where players get it ('' = not decided yet). */
  source: string;
  description: string;
}

export interface DropEntry {
  table: string;
  item: string;
  /** 0..1 */
  rate: number;
  min: number;
  max: number;
  condition: string;
}

export interface SpawnEntry {
  region: string;
  monster: string;
  area: string;
  weight: number;
  packMin: number;
  packMax: number;
  density: string;
  activeTime: string;
  /** Row used only inside the region's starter zone (starterZones.ts), and nowhere else. */
  starterZone?: boolean;
}

export interface GameData {
  tiers: TierDef[];
  leveling: LevelingConfig;
  regions: RegionTierRange[];
  monsters: MonsterDef[];
  skills: MonsterSkillDef[];
  items: ItemDef[];
  drops: DropEntry[];
  spawns: SpawnEntry[];
}

export const GAME_DATA = raw as unknown as GameData;

const byId = <T extends { id: string }>(list: T[]) => new Map(list.map((x) => [x.id, x]));
export const MONSTERS = byId(GAME_DATA.monsters);
export const MONSTER_SKILLS = byId(GAME_DATA.skills);
export const ITEMS = byId(GAME_DATA.items);
export const TIERS = new Map(GAME_DATA.tiers.map((t) => [t.tier, t]));

// ------------------------------------------------------------------------------------------ stats

export interface MonsterStats {
  maxHp: number;
  damage: number;
  exp: number;
  title: string;
}

/** HP / damage / EXP = tier baseline (sheet Cấp Bậc) × the monster's multipliers. */
export function monsterStats(m: MonsterDef): MonsterStats {
  const t = TIERS.get(m.tier);
  const hp = Math.max(1, Math.round((t?.hp || 100) * (m.hpMult || 1)));
  const damage = Math.max(1, Math.round((t?.damage || 10) * (m.damageMult || 1)));
  return { maxHp: hp, damage, exp: t?.exp ?? 0, title: t?.title ?? '' };
}

const VI_REACTION: Record<string, HitReaction> = { 'khựng': 'flinch', 'choáng': 'stun', 'ngã': 'knockdown' };
export function reactionOf(vi: string): HitReaction {
  return VI_REACTION[vi.trim().toLowerCase()] ?? 'flinch';
}

/** Code element ids (spells.ts) → names used in the workbook. */
const CODE_ELEMENT: Record<string, string> = { Hoa: 'Hỏa', Thuy: 'Thủy', Loi: 'Lôi', Phong: 'Phong', Tho: 'Thổ' };
export function elementName(codeOrName: string): string {
  return CODE_ELEMENT[codeOrName] ?? codeOrName;
}

/**
 * Element multiplier from the monster's "Kháng" / "Yếu" lists: ×1.5 when weak, ×0.5 when resistant.
 * A resist entry may carry its own percentage, e.g. "Vật lý (giảm 30%)" → ×0.7.
 * `element` '' / 'pure' means a physical hit (matches "Vật lý").
 */
export function elementMultiplier(m: Pick<MonsterDef, 'weak' | 'resist'>, element: string): number {
  const physical = element === '' || element === 'pure';
  const name = (physical ? 'Vật lý' : elementName(element)).toLowerCase();
  const matches = (entry: string) => {
    const e = entry.toLowerCase();
    if (e.startsWith(name)) return true;
    // "Mọi hệ (giảm 30%)", "Năm hệ nguyên tố (giảm 50%)" cover every magical element.
    return !physical && (e.startsWith('mọi hệ') || e.startsWith('năm hệ nguyên tố'));
  };
  for (const w of m.weak) if (matches(w)) return 1.5;
  for (const r of m.resist) {
    if (!matches(r)) continue;
    const pct = /(\d+)\s*%/.exec(r);
    return pct ? Math.max(0, 1 - Number(pct[1]) / 100) : 0.5;
  }
  return 1;
}

// ------------------------------------------------------------------------------------------ skill shapes

export interface SkillShape {
  /** Cone full angle (rad) for melee / cone areas. */
  arc?: number;
  /** Circle radius (m) for area skills. */
  radius?: number;
  /** Explosion radius (m) for projectiles. */
  splash?: number;
  /** Number of things (projectiles, summons, impact points). */
  count?: number;
}

/** Parses the free-text "Góc (độ) / Bán kính (m)" column. Unknown text → empty shape (defaults apply). */
export function parseSkillArea(text: string): SkillShape {
  const s = text.toLowerCase();
  const shape: SkillShape = {};
  const deg = /(\d+(?:[.,]\d+)?)\s*°/.exec(s);
  if (deg) shape.arc = (Number(deg[1].replace(',', '.')) * Math.PI) / 180;
  const rad = /bán kính\s*(\d+(?:[.,]\d+)?)/.exec(s);
  if (rad) shape.radius = Number(rad[1].replace(',', '.'));
  const splash = /nổ\s*(\d+(?:[.,]\d+)?)/.exec(s);
  if (splash) shape.splash = Number(splash[1].replace(',', '.'));
  const count = /^(\d+)(?:\s*[–-]\s*(\d+))?\s*(?!m\b|°)[^\d]/.exec(s.trim());
  if (count && !rad && !deg) shape.count = Number(count[2] ?? count[1]);
  const pts = /(\d+)\s*điểm/.exec(s);
  if (pts) shape.count = Number(pts[1]);
  return shape;
}

/** "+30% sát thương, +20% tốc độ" → { damage: 0.3, speed: 0.2 } */
export function parseBuff(effect: string): { damage: number; speed: number; invulnerable: boolean } {
  const dmg = /([+-]?\d+)\s*%\s*sát thương/i.exec(effect);
  const spd = /([+-]?\d+)\s*%\s*tốc độ/i.exec(effect);
  return {
    damage: dmg ? Number(dmg[1]) / 100 : 0,
    speed: spd ? Number(spd[1]) / 100 : 0,
    invulnerable: /không nhận sát thương/i.test(effect),
  };
}

/** "Hồi 15% máu" → 0.15; "Hồi sinh 1 lần với 50% máu" → 0.5 */
export function parseHealFraction(effect: string): number {
  const m = /(\d+)\s*%\s*máu/i.exec(effect);
  return m ? Number(m[1]) / 100 : 0.15;
}

/** Damage-over-time effects understood by the game: name → fraction of the hit dealt again per second. */
export function dotOf(effect: string): { name: string; perSecond: number } | null {
  const e = effect.toLowerCase();
  if (e.includes('bỏng')) return { name: 'Bỏng', perSecond: 0.12 };
  if (e.includes('độc')) return { name: 'Độc', perSecond: 0.1 };
  if (e.includes('chảy máu')) return { name: 'Chảy máu', perSecond: 0.08 };
  return null;
}

// ------------------------------------------------------------------------------------------ spawning + loot

export function isActiveNow(activeTime: string, night: boolean): boolean {
  const t = activeTime.toLowerCase();
  if (t.includes('đêm')) return night;
  if (t.includes('ngày')) return !night;
  return true;
}

/**
 * Spawn rows for a region that exist in the monster table and are active at this time of day.
 * `starterZone` picks the rows of the region's starter zone instead of the open region.
 */
export function spawnTable(region: string, night: boolean, starterZone = false): SpawnEntry[] {
  return GAME_DATA.spawns.filter((s) => s.region === region && (s.starterZone ?? false) === starterZone && s.weight > 0 && MONSTERS.has(s.monster) && isActiveNow(s.activeTime, night));
}

export function pickWeighted<T extends { weight: number }>(list: T[], rand: () => number): T | null {
  const total = list.reduce((s, x) => s + x.weight, 0);
  if (total <= 0) return null;
  let r = rand() * total;
  for (const x of list) {
    r -= x.weight;
    if (r <= 0) return x;
  }
  return list[list.length - 1];
}

export interface LootRoll {
  item: string;
  count: number;
}

/** Rolls a drop table. Rows whose item does not exist are skipped. */
export function rollDrops(table: string, rand: () => number): LootRoll[] {
  const out: LootRoll[] = [];
  for (const d of GAME_DATA.drops) {
    if (d.table !== table || !ITEMS.has(d.item)) continue;
    if (rand() >= d.rate) continue;
    const count = d.min + Math.floor(rand() * (d.max - d.min + 1));
    if (count > 0) out.push({ item: d.item, count });
  }
  return out;
}

/** Bosses (tier ≥ 6, "trùm vùng") are limited to one alive per region. */
export const BOSS_TIER = 6;
export const isBoss = (m: Pick<MonsterDef, 'tier' | 'boss'>): boolean => m.tier >= BOSS_TIER || m.boss === true;
/** Highest tier that spawns. Tier 10 is reserved for world events that are not designed yet. */
export const MAX_SPAWN_TIER = 9;
