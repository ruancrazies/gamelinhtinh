/**
 * Monsters from the designer workbook: spawned around the player from the "Sinh Quái" table of the
 * current region, driven by their "Hành vi", fighting with their "Kỹ năng", dropping their "Bảng rơi đồ".
 *
 * Everything reads `@shared/gameData`; nothing here names a specific monster, so editing the workbook
 * and re-running `npm run import:data` changes the game without code changes.
 */
import * as THREE from 'three';
import type { ColliderGrid } from '@shared/collision';
import {
  applyDamage,
  computeDamage,
  DEFAULT_BODY_HEIGHT,
  ENVIRONMENT_ATTACKER_ID,
  isEnvironmentAttacker,
  isHit,
  MELEE_VERTICAL_REACH,
  verticalGap,
  type AttackerId,
  type DamageableKind,
  type DamageOutput,
  type DamageResult,
  type HitReaction,
} from '@shared/combat';
import { isWorldSolid } from '@shared/walkPhysics';
import {
  BOSS_TIER,
  dotOf,
  elementMultiplier,
  MONSTERS,
  MONSTER_SKILLS,
  parseBuff,
  parseHealFraction,
  parseSkillArea,
  pickWeighted,
  reactionOf,
  rollDrops,
  spawnTable,
  type LootRoll,
  type MonsterDef,
  type MonsterSkillDef,
  type SkillShape,
} from '@shared/gameData';
import { applyDefToMonsters, monsterExpReward, monsterStatsAtLevel, type MonsterLevelStats } from '@shared/leveling';
import { getWalkableSurfaceHeight } from '@shared/terrainMath';
import { getHubMask, getRegionAt } from '@shared/worldTerrain';
import { getWalkableWaterDepth, getWaterSurfaceHeight, MAX_WADE_DEPTH } from '@shared/worldWater';
import { isInTown } from '@shared/worldTowns';
import { MonsterBody } from './MonsterBody';
import type { Combatant, CombatantSource } from './CombatWorld';
import type { CombatFx } from './CombatFx';
import type { CombatFeel } from './CombatFeel';
import type { NpcTarget } from './NpcManager';

const MAX_ALIVE = 14;
const SPAWN_INTERVAL = 0.75;
const SPAWN_MIN_DIST = 45;
const SPAWN_MAX_DIST = 95;
const DESPAWN_DIST = 170;
const PLATE_BASE_DIST = 42;
const BASIC_ATTACK: MonsterSkillDef = {
  id: '__basic',
  name: 'Đánh thường',
  kind: 'Cận chiến',
  element: '',
  damageMult: 1,
  range: 1.2,
  area: '100°',
  windup: 0.6,
  cooldown: 1.6,
  reaction: 'Khựng',
  knockback: 3,
  effect: '',
  effectSeconds: 0,
  counter: '',
  description: '',
};

const ELEMENT_FX: Record<string, number> = {
  'Hỏa': 0xff7a1f,
  'Thủy': 0x4ab0ff,
  'Lôi': 0xfff04a,
  'Phong': 0xb0ffd0,
  'Thổ': 0xc09050,
  'Tử Linh': 0xa070ff,
  'Không gian': 0x6040c0,
};

/** The player as seen by monsters. */
export interface MonsterTarget extends NpcTarget {
  receiveDot(damage: number, label: string): void;
}

export interface MonsterEvents {
  /** A monster was killed and rolled loot (empty for summons). */
  onKill(monster: Monster, loot: LootRoll[], exp: number): void;
}

type State = 'idle' | 'hidden' | 'chase' | 'windup' | 'dash' | 'recover' | 'flee' | 'return' | 'flinch' | 'knockdown' | 'dead';

let nextId = 0;

export class Monster implements Combatant {
  readonly id: string;
  readonly kind: DamageableKind = 'monster';
  readonly body: MonsterBody;
  readonly level: number;
  readonly stats: MonsterLevelStats;
  readonly radius: number;
  readonly vitals: { hp: number; maxHp: number };
  x = 0;
  y = 0;
  z = 0;
  yaw = 0;
  vx = 0;
  vz = 0;
  homeX = 0;
  homeZ = 0;
  state: State = 'idle';
  stateTime = 0;
  stateDuration = 0;
  aggro = false;
  flash = 0;
  hitFlash = 0;
  hitFlashR = 1;
  hitFlashG = 1;
  hitFlashB = 1;
  walkPhase = 0;
  deadTime = 0;
  lastHitAt = -999;
  wanderX = 0;
  wanderZ = 0;
  wanderWait = 0;
  readonly cooldowns = new Map<string, number>();
  skill: MonsterSkillDef | null = null;
  shape: SkillShape = {};
  aimX = 0;
  aimZ = 0;
  hitDone = false;
  buffDamage = 0;
  buffSpeed = 0;
  buffLeft = 0;
  invulnLeft = 0;
  revived = false;
  expAwarded = false;
  usedRage = false;
  telegraph: THREE.Mesh | null = null;
  readonly plate: HTMLDivElement;
  readonly barFill: HTMLDivElement;

  constructor(
    readonly def: MonsterDef,
    readonly packId: number,
    readonly summoned: boolean,
    readonly split: boolean,
    stats: MonsterLevelStats,
  ) {
    this.id = `mon_${nextId++}`;
    const scale = split ? 0.6 : 1;
    this.body = new MonsterBody(def, scale);
    this.stats = stats;
    this.level = stats.level;
    const hp = Math.max(1, Math.round(this.stats.maxHp * (split ? 0.5 : 1)));
    this.vitals = { hp, maxHp: hp };
    this.radius = Math.min(12, Math.max(0.3, this.body.height * (this.body.plan === 'humanoid' ? 0.22 : 0.4)));

    this.plate = document.createElement('div');
    this.plate.style.cssText =
      'position:absolute;left:0;top:0;display:none;flex-direction:column;align-items:center;gap:2px;will-change:transform;' +
      "font:600 11px 'Segoe UI',system-ui,sans-serif;color:#fff;text-shadow:0 1px 3px #000;white-space:nowrap;";
    const label = document.createElement('div');
    const tierColor = def.tier >= BOSS_TIER ? '#ff6a4a' : def.tier >= 4 ? '#ffb347' : def.tier >= 2 ? '#ffe28a' : '#e8e8e8';
    label.innerHTML = `${def.nameVi}${split ? ' (nhỏ)' : ''} · <span style="color:${tierColor}">Lv.${this.level} · Bậc ${def.tier}${this.stats.title ? ' ' + this.stats.title : ''}</span>`;
    const wrap = document.createElement('div');
    wrap.style.cssText = 'width:64px;height:6px;background:rgba(0,0,0,0.65);border:1px solid rgba(0,0,0,0.85);border-radius:3px;overflow:hidden;';
    this.barFill = document.createElement('div');
    this.barFill.style.cssText = 'height:100%;width:100%;background:#e0463d;';
    wrap.appendChild(this.barFill);
    this.plate.append(label, wrap);
  }

  get alive(): boolean {
    return this.state !== 'dead';
  }

  setHitFlash(intensity: number, r: number, g: number, b: number): void {
    this.hitFlash = intensity;
    this.hitFlashR = r;
    this.hitFlashG = g;
    this.hitFlashB = b;
    if (intensity > 0.01) this.body.setFlashColor(intensity, r, g, b);
    else this.body.setFlash(this.flash);
  }

  get height(): number {
    return this.body.height;
  }

  get defense(): number {
    return applyDefToMonsters ? this.stats.def : 0;
  }

  get reduction(): number {
    return Math.min(0.9, Math.max(0, this.def.reduction));
  }

  get isBoss(): boolean {
    return this.def.tier >= BOSS_TIER;
  }

  get aquatic(): boolean {
    return this.def.category === 'Thủy quái';
  }

  /** Large or high-tier monsters shrug off small hit reactions. */
  get poise(): 0 | 1 | 2 {
    if (this.isBoss || this.body.height > 8) return 2;
    if (this.def.tier >= 4 || this.body.height > 3.5) return 1;
    return 0;
  }
}

interface Projectile {
  mesh: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  /** Unit 3D direction: monsters aim at the player's chest, up a ledge or down from a cliff. */
  dx: number;
  dy: number;
  dz: number;
  speed: number;
  left: number;
  rawBase: number;
  buffDamage: number;
  rawAtk: number;
  splash: number;
  skill: MonsterSkillDef;
}

interface PlayerDot {
  label: string;
  perTick: number;
  left: number;
  acc: number;
}

export class MonsterManager implements CombatantSource {
  readonly group = new THREE.Group();
  readonly monsters: Monster[] = [];
  private readonly layer: HTMLDivElement;
  private readonly projectiles: Projectile[] = [];
  private readonly dots = new Map<string, PlayerDot>();
  private readonly warnedLevelData = new Set<string>();
  private readonly tmp = new THREE.Vector3();
  private spawnTimer = 0;
  private packCounter = 0;
  private rngState: number;
  private feel: CombatFeel | null = null;

  constructor(
    private readonly seed: number,
    private readonly colliders: ColliderGrid,
    overlayParent: HTMLElement,
    private readonly fx: CombatFx,
    private readonly events: MonsterEvents,
  ) {
    this.rngState = (seed ^ 0x5bd1e995) >>> 0;
    this.layer = document.createElement('div');
    this.layer.style.cssText = 'position:fixed;inset:0;pointer-events:none;overflow:hidden;z-index:14;';
    overlayParent.appendChild(this.layer);
  }

  setFeel(feel: CombatFeel): void {
    this.feel = feel;
  }

  private rand = (): number => {
    // mulberry32
    this.rngState = (this.rngState + 0x6d2b79f5) >>> 0;
    let t = this.rngState;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  // ------------------------------------------------------------------------------ CombatantSource

  get combatants(): readonly Combatant[] {
    return this.monsters;
  }

  owns(t: Combatant): boolean {
    return t instanceof Monster;
  }

  elementMult(t: Combatant, element: string): number {
    return elementMultiplier((t as Monster).def, element);
  }

  applyHit(t: Combatant, damage: number, reaction: HitReaction, dirX: number, dirZ: number, knockback: number, now: number, attackerId: AttackerId = ENVIRONMENT_ATTACKER_ID, blocked = false): { result: DamageResult } {
    const m = t as Monster;
    if (!m.alive) return { result: { damage: 0, hp: m.vitals.hp, killed: false } };
    if (m.invulnLeft > 0) {
      this.fx.spawnText('Miễn', this.headPos(m), 'normal');
      return { result: { damage: 0, hp: m.vitals.hp, killed: false } };
    }
    if (blocked) {
      // Blocked by DEF: no HP loss, no flinch/stun/knockdown, no knockback, no telegraph cancel.
      m.lastHitAt = now;
      this.provoke(m);
      return { result: { damage: 0, hp: m.vitals.hp, killed: false } };
    }
    const result = applyDamage(m.vitals, damage);
    m.lastHitAt = now;
    m.flash = 1;
    this.provoke(m);
    const push = knockback / Math.max(1, m.body.height / 2);
    if (m.poise < 2) {
      m.vx = dirX * push;
      m.vz = dirZ * push;
    }
    if (result.killed) {
      this.kill(m, !isEnvironmentAttacker(attackerId));
      return { result };
    }
    // Hit reactions: big monsters ignore small ones; a stun/knockdown cancels the current wind-up (counterplay).
    const effective: HitReaction | null =
      m.poise === 2 ? null : m.poise === 1 ? (reaction === 'knockdown' ? 'flinch' : null) : reaction;
    if (effective === 'knockdown') this.setState(m, 'knockdown', 1.4);
    else if (effective === 'stun') this.setState(m, 'flinch', 0.9);
    else if (effective === 'flinch' && m.state !== 'windup' && m.state !== 'dash') this.setState(m, 'flinch', 0.3);
    if (effective && effective !== 'flinch') this.clearTelegraph(m);
    return { result };
  }

  applyDot(t: Combatant, damage: number, now: number, attackerId: AttackerId = ENVIRONMENT_ATTACKER_ID): DamageResult {
    const m = t as Monster;
    if (!m.alive || m.invulnLeft > 0) return { damage: 0, hp: m.vitals.hp, killed: false };
    const result = applyDamage(m.vitals, damage);
    m.lastHitAt = now;
    m.flash = Math.max(m.flash, 0.5);
    this.provoke(m);
    if (result.killed) this.kill(m, !isEnvironmentAttacker(attackerId));
    return result;
  }

  // ------------------------------------------------------------------------------ lifecycle

  private headPos(m: Monster): THREE.Vector3 {
    return new THREE.Vector3(m.x, m.y + m.body.height + 0.2, m.z);
  }

  private provoke(m: Monster): void {
    if (m.state === 'dead') return;
    m.aggro = true;
    if (m.state === 'hidden' || m.state === 'idle' || m.state === 'return') this.setState(m, 'chase', 0);
    for (const o of this.monsters) {
      if (o !== m && o.packId === m.packId && o.alive && !o.aggro) {
        o.aggro = true;
        if (o.state === 'idle' || o.state === 'hidden') this.setState(o, 'chase', 0);
      }
    }
  }

  private kill(m: Monster, playerOwnedKill = false): void {
    if (!m.alive) return;
    // "Tái sinh từ tro": come back once.
    const rebirth = m.def.skills.map((id) => MONSTER_SKILLS.get(id)).find((s) => s && s.kind === 'Hồi máu' && /hồi sinh/i.test(s.effect));
    if (rebirth && !m.revived) {
      m.revived = true;
      m.vitals.hp = Math.max(1, Math.round(m.vitals.maxHp * parseHealFraction(rebirth.effect)));
      this.fx.spawnText(rebirth.name + '!', this.headPos(m), 'heavy');
      this.setState(m, 'recover', Math.max(1, rebirth.windup));
      return;
    }
    this.setState(m, 'dead', 0);
    m.aggro = false;
    m.deadTime = 0;
    this.clearTelegraph(m);
    // "Phân tách": split into two small copies.
    const splits = !m.split && !m.summoned && m.def.skills.some((id) => MONSTER_SKILLS.get(id)?.kind === 'Triệu hồi' && /khi chết/i.test(MONSTER_SKILLS.get(id)!.effect));
    if (splits) {
      for (let i = 0; i < 2; i++) {
        const c = this.spawnOne(m.def, m.x + (i ? 0.8 : -0.8), m.z, m.packId, false, true, m.level);
        if (c) this.provoke(c);
      }
    }
    const loot = m.summoned ? [] : rollDrops(m.def.dropTable, this.rand);
    const exp = playerOwnedKill && !m.expAwarded ? monsterExpReward(m.def.id, m.level) : 0;
    if (exp > 0) m.expAwarded = true;
    this.events.onKill(m, loot, exp);
  }

  private setState(m: Monster, state: State, duration: number): void {
    m.state = state;
    m.stateTime = 0;
    m.stateDuration = duration;
  }

  private warnInvalidLevelData(def: MonsterDef): void {
    if (this.warnedLevelData.has(def.id)) return;
    this.warnedLevelData.add(def.id);
    console.warn(`[MonsterManager] Skipping ${def.id}: unsupported tier or missing/invalid level stats.`);
  }

  private spawnOne(def: MonsterDef, x: number, z: number, packId: number, summoned: boolean, split = false, level?: number): Monster | null {
    const spawnLevel = level ?? (def.levelMax >= def.levelMin ? def.levelMin + Math.floor(this.rand() * (def.levelMax - def.levelMin + 1)) : def.levelMin);
    const stats = monsterStatsAtLevel(def.id, spawnLevel);
    if (!stats) {
      this.warnInvalidLevelData(def);
      return null;
    }
    const m = new Monster(def, packId, summoned, split, stats);
    m.x = m.homeX = x;
    m.z = m.homeZ = z;
    m.yaw = this.rand() * Math.PI * 2;
    m.wanderX = x;
    m.wanderZ = z;
    this.setState(m, def.behavior === 'Phục kích' ? 'hidden' : 'idle', 0);
    this.syncY(m);
    this.group.add(m.body.group);
    this.layer.appendChild(m.plate);
    this.monsters.push(m);
    this.syncTransform(m);
    return m;
  }

  private remove(m: Monster): void {
    this.clearTelegraph(m);
    this.group.remove(m.body.group);
    m.body.dispose();
    m.plate.remove();
    const i = this.monsters.indexOf(m);
    if (i >= 0) this.monsters.splice(i, 1);
  }

  /** Removes every monster (e.g. after fast travel). */
  clear(): void {
    for (const m of [...this.monsters]) this.remove(m);
    for (const p of this.projectiles) this.removeProjectile(p);
    this.projectiles.length = 0;
  }

  /** QA helper: spawns a specific monster at `(x, z)` facing `yaw` with optional HP override. */
  spawnQaMonster(defId: string, x: number, z: number, yaw = 0, hpOverride?: number): Monster | null {
    const def = MONSTERS.get(defId) ?? [...MONSTERS.values()][0];
    if (!def) return null;
    const m = this.spawnOne(def, x, z, ++this.packCounter, true, false, def.levelMin);
    if (!m) return null;
    m.yaw = yaw;
    if (hpOverride !== undefined) {
      m.vitals.hp = m.vitals.maxHp = hpOverride;
    }
    this.syncTransform(m);
    return m;
  }

  // ------------------------------------------------------------------------------ spawning

  private groundOk(def: MonsterDef, x: number, z: number, forSpawn = false): boolean {
    const depth = getWalkableWaterDepth(x, z, this.seed);
    if (def.category === 'Thủy quái') return depth > 1.5;
    // Land monsters spawn on dry ground (or very shallow edge), and can wade up to MAX_WADE_DEPTH (0.8 m)
    return forSpawn ? depth <= 0.05 : depth <= MAX_WADE_DEPTH;
  }

  private trySpawn(px: number, pz: number, night: boolean): void {
    const region = getRegionAt(px, pz, this.seed);
    if (!region) return;
    const alive = this.monsters.filter((m) => m.alive && !m.summoned);
    if (alive.length >= MAX_ALIVE) return;
    const table = spawnTable(region, night).filter((s) => {
      const def = MONSTERS.get(s.monster)!;
      if (def.tier > 8 || !monsterStatsAtLevel(def.id, def.levelMin)) {
        this.warnInvalidLevelData(def);
        return false;
      }
      if (def.tier < BOSS_TIER) return true;
      // Region boss: one at a time, and only one boss of any kind around the player.
      return !this.monsters.some((m) => m.alive && m.isBoss);
    });
    const entry = pickWeighted(table, this.rand);
    if (!entry) return;
    const def = MONSTERS.get(entry.monster)!;
    for (let attempt = 0; attempt < 8; attempt++) {
      const a = this.rand() * Math.PI * 2;
      const d = SPAWN_MIN_DIST + this.rand() * (SPAWN_MAX_DIST - SPAWN_MIN_DIST);
      const x = px + Math.sin(a) * d;
      const z = pz + Math.cos(a) * d;
      if (getHubMask(x, z) > 0.05 || isInTown(x, z, 1.6)) continue; // never inside Hub City or a town
      if (getRegionAt(x, z, this.seed) !== region) continue;
      if (!this.groundOk(def, x, z, true)) continue;
      const pack = ++this.packCounter;
      const n = def.tier >= BOSS_TIER ? 1 : entry.packMin + Math.floor(this.rand() * (entry.packMax - entry.packMin + 1));
      for (let i = 0; i < n; i++) {
        const ox = i === 0 ? 0 : (this.rand() - 0.5) * 8;
        const oz = i === 0 ? 0 : (this.rand() - 0.5) * 8;
        if (this.groundOk(def, x + ox, z + oz)) this.spawnOne(def, x + ox, z + oz, pack, false);
      }
      return;
    }
  }

  // ------------------------------------------------------------------------------ update

  update(dt: number, now: number, camera: THREE.PerspectiveCamera, target: MonsterTarget, night: boolean, simulate: boolean): void {
    if (simulate) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0 && target.alive) {
        this.spawnTimer = SPAWN_INTERVAL;
        this.trySpawn(target.x, target.z, night);
      }
      for (const m of [...this.monsters]) {
        this.updateMonster(m, dt, now, target);
        if (m.state === 'dead' && m.deadTime > 3) this.remove(m);
        else if (!m.aggro && Math.hypot(m.x - target.x, m.z - target.z) > DESPAWN_DIST) this.remove(m);
      }
      this.updateProjectiles(dt, target);
      this.updateDots(dt, target);
    }
    for (const m of this.monsters) this.syncTransform(m);
    this.updatePlates(camera, now);
  }

  private updateMonster(m: Monster, dt: number, now: number, target: MonsterTarget): void {
    m.stateTime += dt;
    m.flash = Math.max(0, m.flash - dt * 4);
    if (this.feel?.suppressTargetFlash) {
      m.body.setFlash(0);
    } else if (m.hitFlash > 0.01) {
      m.body.setFlashColor(m.hitFlash, m.hitFlashR, m.hitFlashG, m.hitFlashB);
    } else {
      m.body.setFlash(m.flash);
    }
    const frozen = this.feel?.isTargetFrozen(m) ?? false;
    const animDt = frozen ? 0 : dt;
    m.buffLeft = Math.max(0, m.buffLeft - dt);
    if (m.buffLeft <= 0) m.buffDamage = m.buffSpeed = 0;
    m.invulnLeft = Math.max(0, m.invulnLeft - dt);
    for (const [k, v] of m.cooldowns) m.cooldowns.set(k, Math.max(0, v - dt));

    if (m.vx !== 0 || m.vz !== 0) {
      this.moveBy(m, m.vx * dt, m.vz * dt);
      const k = Math.exp(-7 * dt);
      m.vx *= k;
      m.vz *= k;
      if (Math.abs(m.vx) + Math.abs(m.vz) < 0.05) m.vx = m.vz = 0;
    }

    const dx = target.x - m.x;
    const dz = target.z - m.z;
    const dist = Math.hypot(dx, dz);

    switch (m.state) {
      case 'dead': {
        m.deadTime += dt;
        if (!frozen) m.body.setLean(-Math.PI / 2 * Math.min(1, m.deadTime / 0.35));
        if (m.deadTime > 2) m.body.setOpacity(Math.max(0, 1 - (m.deadTime - 2)));
        return;
      }
      case 'knockdown': {
        const t = m.stateTime;
        const rise = t > m.stateDuration - 0.45 ? (t - (m.stateDuration - 0.45)) / 0.45 : 0;
        if (!frozen) m.body.setLean(-Math.PI / 2 * Math.min(1, t / 0.22) * (1 - Math.min(1, rise)));
        if (t >= m.stateDuration) {
          m.body.setLean(0);
          this.setState(m, m.aggro ? 'chase' : 'idle', 0);
        }
        return;
      }
      case 'flinch': {
        const u = Math.min(1, m.stateTime / m.stateDuration);
        if (!frozen) m.body.setLean(-0.35 * Math.sin(Math.PI * u));
        if (u >= 1) {
          m.body.setLean(0);
          this.setState(m, m.aggro ? 'chase' : 'idle', 0);
        }
        return;
      }
      case 'hidden': {
        m.body.animate(animDt, 0, 0, now);
        if (target.alive && dist < m.def.detectRange * 0.6) {
          m.aggro = true;
          this.provoke(m);
          m.cooldowns.clear(); // ambush: first strike is ready immediately
        }
        return;
      }
      case 'idle':
        this.updateIdle(m, dt, animDt, now, target, dist);
        return;
      case 'return': {
        const hx = m.homeX - m.x;
        const hz = m.homeZ - m.z;
        const hd = Math.hypot(hx, hz);
        if (hd < 2) {
          m.vitals.hp = m.vitals.maxHp; // reset like most action RPGs
          this.setState(m, m.def.behavior === 'Phục kích' ? 'hidden' : 'idle', 0);
          return;
        }
        this.walkToward(m, hx / hd, hz / hd, this.speedOf(m) * 1.2, dt, now, true, animDt);
        return;
      }
      case 'flee': {
        if (dist > 1) this.walkToward(m, -dx / dist, -dz / dist, this.speedOf(m) * 1.1, dt, now, true, animDt);
        if (m.stateTime > 6 || dist > 50) {
          m.aggro = false;
          this.setState(m, 'return', 0);
        }
        return;
      }
      case 'chase':
        this.updateChase(m, dt, animDt, now, target, dx, dz, dist);
        return;
      case 'windup':
        this.updateWindup(m, dt, animDt, now, target, dx, dz);
        return;
      case 'dash':
        this.updateDash(m, dt, target);
        return;
      case 'recover': {
        if (!frozen) m.body.windup(Math.max(0, 1 - m.stateTime / Math.max(0.01, m.stateDuration)) * 0.3);
        m.body.animate(animDt, m.walkPhase, 0, now);
        if (m.stateTime >= m.stateDuration) {
          m.body.windup(0);
          this.setState(m, m.aggro ? 'chase' : 'idle', 0);
        }
        return;
      }
    }
  }

  private speedOf(m: Monster): number {
    return Math.max(0.5, m.def.speed) * (1 + m.buffSpeed);
  }

  private updateIdle(m: Monster, dt: number, animDt: number, now: number, target: MonsterTarget, dist: number): void {
    const b = m.def.behavior;
    if (target.alive) {
      const homeDist = Math.hypot(target.x - m.homeX, target.z - m.homeZ);
      const notices =
        (b === 'Hung hăng' || b === 'Bầy đàn') ? dist < m.def.detectRange :
        b === 'Canh giữ' ? dist < m.def.detectRange && homeDist < m.def.detectRange * 1.5 :
        false; // Thụ động / Bỏ chạy only fight back
      if (notices) {
        this.provoke(m);
        return;
      }
    }
    // Wander near home.
    m.wanderWait -= dt;
    const wx = m.wanderX - m.x;
    const wz = m.wanderZ - m.z;
    const wd = Math.hypot(wx, wz);
    if (wd < 1 || m.wanderWait < -8) {
      if (m.wanderWait <= 0) {
        const r = 4 + m.body.height * 2;
        m.wanderX = m.homeX + (this.rand() - 0.5) * 2 * r;
        m.wanderZ = m.homeZ + (this.rand() - 0.5) * 2 * r;
        m.wanderWait = 2 + this.rand() * 5;
      }
      m.body.animate(animDt, m.walkPhase, 0, now);
      return;
    }
    this.walkToward(m, wx / wd, wz / wd, this.speedOf(m) * 0.35, dt, now, true, animDt);
  }

  private updateChase(m: Monster, dt: number, animDt: number, now: number, target: MonsterTarget, dx: number, dz: number, dist: number): void {
    const leash = Math.max(45, m.def.detectRange * 3, m.body.height * 4);
    if (!target.alive || dist > leash || (m.def.behavior === 'Canh giữ' && Math.hypot(m.x - m.homeX, m.z - m.homeZ) > m.def.detectRange * 2.5)) {
      m.aggro = false;
      this.setState(m, 'return', 0);
      return;
    }
    if (m.def.behavior === 'Bỏ chạy' && m.vitals.hp < m.vitals.maxHp * 0.4) {
      this.setState(m, 'flee', 0);
      return;
    }
    this.face(m, dx, dz, dt, 8);
    const pick = this.chooseSkill(m, dist);
    if (pick) {
      this.startSkill(m, pick, target);
      return;
    }
    const stop = m.radius + 0.9;
    if (dist > stop) this.walkToward(m, dx / dist, dz / dist, this.speedOf(m), dt, now, false, animDt);
    else m.body.animate(animDt, m.walkPhase, 0, now);
  }

  /** Effective reach of a skill measured from the monster's centre to the player's centre. */
  private reach(m: Monster, s: MonsterSkillDef, shape: SkillShape): number {
    switch (s.kind) {
      case 'Cận chiến':
        return s.range + m.radius + 0.4;
      case 'Lao tới':
      case 'Phóng':
        return Math.max(s.range, m.radius + 2);
      case 'Vùng':
        return s.range > 0 ? s.range + (shape.radius ?? 0) : (shape.radius ?? 4) + m.radius * 0.5;
      default:
        return Infinity;
    }
  }

  private chooseSkill(m: Monster, dist: number): MonsterSkillDef | null {
    const ready: MonsterSkillDef[] = [];
    for (const id of m.def.skills) {
      const s = MONSTER_SKILLS.get(id);
      if (!s || (m.cooldowns.get(id) ?? 0) > 0) continue;
      const lowHp = m.vitals.hp < m.vitals.maxHp * 0.5;
      if (s.kind === 'Buff') {
        if (/giả dạng|trông như/i.test(s.effect)) continue; // passive disguise, used for ambushes
        const b = parseBuff(s.effect);
        if (b.damage > 0 && s.cooldown >= 25 && (!lowHp || m.usedRage)) continue; // rage: once, when hurt
        if (dist > 30) continue;
        ready.push(s);
        continue;
      }
      if (s.kind === 'Hồi máu') {
        if (/hồi sinh/i.test(s.effect) || !lowHp) continue;
        ready.push(s);
        continue;
      }
      if (s.kind === 'Triệu hồi') {
        if (/khi chết/i.test(s.effect) || m.summoned || m.split) continue;
        if (dist < 25) ready.push(s);
        continue;
      }
      if (s.damageMult <= 0 && !dotOf(s.effect) && !/trói|hóa đá|choáng|mù|mê/i.test(s.effect)) continue;
      if (dist <= this.reach(m, s, parseSkillArea(s.area))) ready.push(s);
    }
    if (ready.length) return ready[Math.floor(this.rand() * ready.length)];
    if ((m.cooldowns.get(BASIC_ATTACK.id) ?? 0) <= 0 && dist <= this.reach(m, BASIC_ATTACK, {})) return BASIC_ATTACK;
    return null;
  }

  private startSkill(m: Monster, s: MonsterSkillDef, target: MonsterTarget): void {
    m.skill = s;
    m.shape = parseSkillArea(s.area);
    m.hitDone = false;
    m.cooldowns.set(s.id, Math.max(0.5, s.cooldown));
    if (s.kind === 'Buff' && parseBuff(s.effect).damage > 0) m.usedRage = true;
    // Area skills aimed at range lock onto where the player stands now (dodge out of the circle).
    m.aimX = target.x;
    m.aimZ = target.z;
    this.setState(m, 'windup', Math.max(0.2, s.windup));
    this.showTelegraph(m);
  }

  private updateWindup(m: Monster, dt: number, animDt: number, now: number, target: MonsterTarget, dx: number, dz: number): void {
    const s = m.skill ?? BASIC_ATTACK;
    if (s.kind !== 'Vùng' || s.range === 0) this.face(m, dx, dz, dt, 5);
    const u = Math.min(1, m.stateTime / Math.max(0.01, m.stateDuration));
    if (animDt > 0) m.body.windup(u);
    m.body.animate(animDt, m.walkPhase, 0, now);
    if (m.telegraph) {
      const mat = m.telegraph.material as THREE.MeshBasicMaterial;
      mat.opacity = 0.18 + 0.32 * u;
      this.placeTelegraph(m);
    }
    if (u < 1) return;
    m.body.windup(0);
    this.clearTelegraph(m);
    this.execute(m, s, target);
  }

  /** Monster body as an attack origin, with heights so melee respects the multi-layer world. */
  private attackOrigin(m: Monster): { x: number; z: number; y: number; height: number } {
    return { x: m.x, z: m.z, y: m.y, height: m.body.height };
  }

  private playerBody(target: MonsterTarget): { id: string; x: number; z: number; y: number; height: number; radius: number; alive: boolean } {
    return { id: 'player', x: target.x, z: target.z, y: target.y, height: DEFAULT_BODY_HEIGHT, radius: target.radius, alive: target.alive };
  }

  private damageOf(m: Monster, s: MonsterSkillDef, target: MonsterTarget): DamageOutput {
    return computeDamage({
      base: m.stats.atk * Math.max(0, s.damageMult),
      bonuses: [m.buffDamage],
      targetDef: target.defense,
    });
  }

  private hitPlayer(m: Monster, s: MonsterSkillDef, target: MonsterTarget, hit: DamageOutput, fromX: number, fromZ: number): void {
    if (s.damageMult <= 0 && !dotOf(s.effect)) {
      if (s.effect) this.fx.spawnText(s.effect, new THREE.Vector3(target.x, target.y + 2.2, target.z), 'kill');
      return;
    }
    const dx = target.x - fromX;
    const dz = target.z - fromZ;
    const d = Math.hypot(dx, dz) || 1;
    const landed = target.receiveHit(hit.amount, dx / d, dz / d, Math.max(2, s.knockback), reactionOf(s.reaction), s.element, hit.blocked);
    // Blocked hits do not apply burn/poison/bleed or accompanying status effects.
    if (!landed || hit.blocked) return;
    const dot = dotOf(s.effect);
    if (dot && s.effectSeconds > 0) {
      const rawHit = m.stats.atk * Math.max(1, s.damageMult) * (1 + m.buffDamage);
      const perTick = Math.max(0, rawHit * dot.perSecond * 0.5);
      const cur = this.dots.get(dot.name);
      this.dots.set(dot.name, { label: dot.name, perTick: Math.max(perTick, cur?.perTick ?? 0), left: Math.max(s.effectSeconds, cur?.left ?? 0), acc: cur?.acc ?? 0 });
    } else if (s.effect && !dot) {
      this.fx.spawnText(s.effect.split(/[,(]/)[0].trim(), new THREE.Vector3(target.x, target.y + 2.4, target.z), 'heavy');
    }
  }

  private execute(m: Monster, s: MonsterSkillDef, target: MonsterTarget): void {
    const color = ELEMENT_FX[s.element] ?? 0xfff1c9;
    switch (s.kind) {
      case 'Cận chiến': {
        const arc = m.shape.arc ?? Math.PI * 0.55;
        const range = s.range + m.radius;
        this.fx.spawnSlash(new THREE.Vector3(m.x, m.y + Math.min(2, m.body.height * 0.5), m.z), m.yaw, range, arc, color);
        if (isHit(this.attackOrigin(m), m.yaw, { range, arc }, this.playerBody(target))) {
          this.hitPlayer(m, s, target, this.damageOf(m, s, target), m.x, m.z);
        }
        this.setState(m, 'recover', 0.55);
        break;
      }
      case 'Lao tới':
        this.setState(m, 'dash', 0.4);
        break;
      case 'Phóng': {
        const n = Math.max(1, Math.min(5, m.shape.count ?? 1));
        for (let i = 0; i < n; i++) this.fireProjectile(m, s, target, (i - (n - 1) / 2) * 0.18);
        this.setState(m, 'recover', 0.45);
        break;
      }
      case 'Vùng': {
        if (m.shape.arc !== undefined && s.range > 0) {
          // cone breath / gust
          const arc = m.shape.arc;
          this.fx.spawnSlash(new THREE.Vector3(m.x, m.y + 0.6, m.z), m.yaw, s.range + m.radius, arc, color);
          if (isHit(this.attackOrigin(m), m.yaw, { range: s.range + m.radius, arc }, this.playerBody(target))) {
            this.hitPlayer(m, s, target, this.damageOf(m, s, target), m.x, m.z);
          }
        } else {
          const r = m.shape.radius ?? 4;
          const points = Math.max(1, Math.min(6, m.shape.count ?? 1));
          for (let i = 0; i < points; i++) {
            const cx = s.range > 0 ? m.aimX + (i ? (this.rand() - 0.5) * r * 3 : 0) : m.x;
            const cz = s.range > 0 ? m.aimZ + (i ? (this.rand() - 0.5) * r * 3 : 0) : m.z;
            // A ground area hits what stands near that ground (not a player on a platform above it)
            const areaY = s.range > 0 ? getWalkableSurfaceHeight(cx, cz, this.seed) : m.y;
            this.fx.spawnSlash(new THREE.Vector3(cx, areaY + 0.3, cz), 0, r + (s.range > 0 ? 0 : m.radius), Math.PI * 2, color);
            const areaH = s.range > 0 ? 0.5 : m.body.height;
            if (
              Math.hypot(target.x - cx, target.z - cz) <= r + target.radius + (s.range > 0 ? 0 : m.radius) &&
              verticalGap(areaY, areaH, target.y, DEFAULT_BODY_HEIGHT) <= MELEE_VERTICAL_REACH
            ) {
              this.hitPlayer(m, s, target, this.damageOf(m, s, target), cx, cz);
              break;
            }
          }
        }
        this.setState(m, 'recover', 0.6);
        break;
      }
      case 'Buff': {
        const b = parseBuff(s.effect);
        if (/xuất hiện sau lưng/i.test(s.effect)) {
          // blink behind the player
          const bx = target.x - Math.sin(Math.atan2(m.x - target.x, m.z - target.z) + Math.PI) * (m.radius + 1.5);
          const bz = target.z - Math.cos(Math.atan2(m.x - target.x, m.z - target.z) + Math.PI) * (m.radius + 1.5);
          if (this.groundOk(m.def, bx, bz)) {
            m.x = bx;
            m.z = bz;
          }
        }
        m.buffDamage = Math.max(m.buffDamage, b.damage);
        m.buffSpeed = Math.max(m.buffSpeed, b.speed);
        m.buffLeft = Math.max(m.buffLeft, s.effectSeconds || 8);
        if (b.invulnerable) m.invulnLeft = s.effectSeconds || 2;
        if (/cả bầy/i.test(s.effect)) {
          for (const o of this.monsters) {
            if (o.packId === m.packId && o.alive) {
              o.buffDamage = Math.max(o.buffDamage, b.damage || 0.2);
              o.buffLeft = Math.max(o.buffLeft, s.effectSeconds || 8);
            }
          }
        }
        this.fx.spawnText(s.name, this.headPos(m), 'heavy');
        this.setState(m, 'recover', 0.3);
        break;
      }
      case 'Hồi máu': {
        const heal = Math.round(m.vitals.maxHp * parseHealFraction(s.effect));
        m.vitals.hp = Math.min(m.vitals.maxHp, m.vitals.hp + heal);
        this.fx.spawnText(`+${heal}`, this.headPos(m), 'normal');
        this.setState(m, 'recover', 0.3);
        break;
      }
      case 'Triệu hồi': {
        const n = Math.max(1, Math.min(4, m.shape.count ?? 2));
        // Undead summoners raise the weakest undead of the data; others call their own kind.
        const kind =
          s.element === 'Tử Linh'
            ? [...MONSTERS.values()].filter((d) => d.category === 'Bất tử hoang dã').sort((a, b) => a.tier - b.tier)[0] ?? m.def
            : m.def;
        const illusion = /ảo|không gây sát thương/i.test(s.effect);
        for (let i = 0; i < n; i++) {
          const a = this.rand() * Math.PI * 2;
          const c = this.spawnOne(kind, m.x + Math.sin(a) * (m.radius + 2), m.z + Math.cos(a) * (m.radius + 2), m.packId, true);
          if (c) {
            if (illusion) {
              c.vitals.hp = c.vitals.maxHp = 1;
              c.cooldowns.set(BASIC_ATTACK.id, 999);
              for (const id of c.def.skills) c.cooldowns.set(id, 999);
            }
            this.provoke(c);
          }
        }
        this.fx.spawnText(s.name, this.headPos(m), 'heavy');
        this.setState(m, 'recover', 0.5);
        break;
      }
      default:
        this.setState(m, 'recover', 0.3);
    }
  }

  private updateDash(m: Monster, dt: number, target: MonsterTarget): void {
    const s = m.skill ?? BASIC_ATTACK;
    const speed = Math.max(8, s.range / 0.4);
    this.moveBy(m, Math.sin(m.yaw) * speed * dt, Math.cos(m.yaw) * speed * dt);
    m.walkPhase += dt * 20;
    m.body.animate(dt, m.walkPhase, 1, 0);
    if (
      !m.hitDone &&
      Math.hypot(target.x - m.x, target.z - m.z) < m.radius + target.radius + 0.8 &&
      verticalGap(m.y, m.body.height, target.y, DEFAULT_BODY_HEIGHT) <= MELEE_VERTICAL_REACH
    ) {
      m.hitDone = true;
      this.hitPlayer(m, s, target, this.damageOf(m, s, target), m.x, m.z);
    }
    if (m.stateTime >= m.stateDuration) this.setState(m, 'recover', 0.6);
  }

  private fireProjectile(m: Monster, s: MonsterSkillDef, target: MonsterTarget, spread: number): void {
    const y = m.y + Math.min(m.body.height * 0.6, 3);
    const a = Math.atan2(target.x - m.x, target.z - m.z) + spread;
    // Aim in 3D at the player's chest: shots climb to a player on high ground and dive at one below
    const h = Math.max(0.5, Math.hypot(target.x - m.x, target.z - m.z) - m.radius);
    const pitch = Math.atan2(target.y + DEFAULT_BODY_HEIGHT * 0.6 - y, h);
    const r = 0.22 + Math.min(1, m.def.tier * 0.06);
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(r, 10, 8),
      new THREE.MeshBasicMaterial({ color: ELEMENT_FX[s.element] ?? 0xd0d0c0 }),
    );
    mesh.position.set(m.x, y, m.z);
    this.group.add(mesh);
    const speed = 16;
    this.projectiles.push({
      mesh,
      x: m.x + Math.sin(a) * m.radius,
      y,
      z: m.z + Math.cos(a) * m.radius,
      dx: Math.sin(a) * Math.cos(pitch),
      dy: Math.sin(pitch),
      dz: Math.cos(a) * Math.cos(pitch),
      speed,
      left: Math.max(10, s.range + 4) / speed,
      rawBase: m.stats.atk * Math.max(0, s.damageMult),
      buffDamage: m.buffDamage,
      rawAtk: m.stats.atk,
      splash: m.shape.splash ?? 0,
      skill: s,
    });
  }

  private removeProjectile(p: Projectile): void {
    this.group.remove(p.mesh);
    p.mesh.geometry.dispose();
    (p.mesh.material as THREE.Material).dispose();
  }

  private updateProjectiles(dt: number, target: MonsterTarget): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.x += p.dx * p.speed * dt;
      p.y += p.dy * p.speed * dt;
      p.z += p.dz * p.speed * dt;
      p.left -= dt;
      p.mesh.position.set(p.x, p.y, p.z);
      // Player body: a vertical capsule from the feet to the head
      const top = target.y + DEFAULT_BODY_HEIGHT;
      const gapY = p.y < target.y ? target.y - p.y : p.y > top ? p.y - top : 0;
      const hitPlayer = Math.hypot(Math.hypot(target.x - p.x, target.z - p.z), gapY) < target.radius + 0.5;
      // Terrain and mesh-landmark bodies stop a shot (no hitting a player through a floating platform)
      if (hitPlayer || p.left <= 0 || isWorldSolid(p.x, p.y, p.z, this.seed)) {
        const inSplash = p.splash > 0 && Math.hypot(Math.hypot(target.x - p.x, target.z - p.z), gapY) <= p.splash + target.radius;
        if (hitPlayer || inSplash) {
          const fake = { x: p.x - p.dx, z: p.z - p.dz };
          this.hitPlayerFromProjectile(p, target, fake.x, fake.z);
        }
        if (p.splash > 0) this.fx.spawnSlash(new THREE.Vector3(p.x, p.y, p.z), 0, p.splash, Math.PI * 2, ELEMENT_FX[p.skill.element] ?? 0xffffff);
        this.removeProjectile(p);
        this.projectiles.splice(i, 1);
      }
    }
  }

  private hitPlayerFromProjectile(p: Projectile, target: MonsterTarget, fromX: number, fromZ: number): void {
    const d = Math.hypot(target.x - fromX, target.z - fromZ) || 1;
    const hit = computeDamage({ base: p.rawBase, bonuses: [p.buffDamage], targetDef: target.defense });
    if (!target.receiveHit(hit.amount, (target.x - fromX) / d, (target.z - fromZ) / d, Math.max(2, p.skill.knockback), reactionOf(p.skill.reaction), p.skill.element, hit.blocked)) return;
    if (hit.blocked) return;
    const dot = dotOf(p.skill.effect);
    if (dot && p.skill.effectSeconds > 0) {
      const rawHit = Math.max(p.rawBase * (1 + p.buffDamage), p.rawAtk);
      this.dots.set(dot.name, { label: dot.name, perTick: Math.max(0, rawHit * dot.perSecond * 0.5), left: p.skill.effectSeconds, acc: 0 });
    }
  }

  private updateDots(dt: number, target: MonsterTarget): void {
    for (const [k, d] of this.dots) {
      if (!target.alive) {
        this.dots.delete(k);
        continue;
      }
      d.left -= dt;
      d.acc += dt;
      while (d.acc >= 0.5) {
        d.acc -= 0.5;
        const dmg = computeDamage({ base: d.perTick, targetDef: target.defense, isDot: true }).amount;
        target.receiveDot(dmg, d.label);
      }
      if (d.left <= 0) this.dots.delete(k);
    }
  }

  // ------------------------------------------------------------------------------ movement + visuals

  private face(m: Monster, dx: number, dz: number, dt: number, rate: number): void {
    let diff = Math.atan2(dx, dz) - m.yaw;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    m.yaw += diff * Math.min(1, dt * rate);
  }

  private walkToward(m: Monster, ux: number, uz: number, speed: number, dt: number, now: number, turn = true, animDt = dt): void {
    if (turn) this.face(m, ux, uz, dt, 6);
    this.moveBy(m, ux * speed * dt, uz * speed * dt);
    m.walkPhase += animDt * speed * (4 / Math.max(0.6, Math.sqrt(m.body.height)));
    m.body.animate(animDt, m.walkPhase, 1, now);
  }

  private moveBy(m: Monster, dx: number, dz: number): void {
    const nx = m.x + dx;
    const nz = m.z + dz;
    if (!this.groundOk(m.def, nx, nz)) return; // land monsters stay out of deep water, sea monsters stay in it
    if (getHubMask(nx, nz) > 0.05 && getHubMask(m.x, m.z) <= 0.05) return; // do not walk into Hub City
    if (isInTown(nx, nz) && !isInTown(m.x, m.z)) return; // nor into a town
    m.x = nx;
    m.z = nz;
    if (m.radius < 2) {
      const p = { x: m.x, y: m.y, z: m.z };
      this.colliders.resolveHorizontal(p, m.radius, Math.min(4, m.body.height));
      m.x = p.x;
      m.z = p.z;
    }
  }

  private syncY(m: Monster): void {
    m.y = m.aquatic
      ? getWaterSurfaceHeight(m.x, m.z) - Math.min(1.5, m.body.height * 0.2)
      : getWalkableSurfaceHeight(m.x, m.z, this.seed);
  }

  private syncTransform(m: Monster): void {
    this.syncY(m);
    m.body.group.position.set(m.x, m.y, m.z);
    m.body.group.rotation.y = m.yaw;
  }

  private showTelegraph(m: Monster): void {
    const s = m.skill;
    if (!s || !['Vùng', 'Cận chiến', 'Lao tới'].includes(s.kind)) return;
    let geo: THREE.BufferGeometry;
    if (s.kind === 'Lao tới') {
      geo = new THREE.PlaneGeometry(m.radius * 2, s.range);
      geo.rotateX(-Math.PI / 2);
      geo.translate(0, 0, s.range / 2);
    } else if (m.shape.arc !== undefined || s.kind === 'Cận chiến') {
      const arc = m.shape.arc ?? Math.PI * 0.55;
      const r = s.kind === 'Cận chiến' ? s.range + m.radius : s.range + m.radius;
      // After rotateX(-90°) angle θ points to (cos θ, 0, −sin θ): θ = −90° is +Z, the monster's forward.
      geo = new THREE.CircleGeometry(r, 24, -Math.PI / 2 - arc / 2, arc);
      geo.rotateX(-Math.PI / 2);
    } else {
      const r = (m.shape.radius ?? 4) + (s.range > 0 ? 0 : m.radius);
      geo = new THREE.CircleGeometry(r, 32);
      geo.rotateX(-Math.PI / 2);
    }
    // Small, fast melee swings of weak monsters get no ground marker (the body animation is the tell).
    if (s.kind === 'Cận chiến' && m.def.tier < 3) {
      geo.dispose();
      return;
    }
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xff3020, transparent: true, opacity: 0.2, depthWrite: false }));
    mesh.renderOrder = 2;
    m.telegraph = mesh;
    this.group.add(mesh);
    this.placeTelegraph(m);
  }

  private placeTelegraph(m: Monster): void {
    const t = m.telegraph;
    const s = m.skill;
    if (!t || !s) return;
    const atAim = s.kind === 'Vùng' && s.range > 0 && m.shape.arc === undefined;
    const x = atAim ? m.aimX : m.x;
    const z = atAim ? m.aimZ : m.z;
    t.position.set(x, getWalkableSurfaceHeight(x, z, this.seed) + 0.12, z);
    t.rotation.y = atAim ? 0 : m.yaw;
  }

  private clearTelegraph(m: Monster): void {
    if (!m.telegraph) return;
    this.group.remove(m.telegraph);
    m.telegraph.geometry.dispose();
    (m.telegraph.material as THREE.Material).dispose();
    m.telegraph = null;
  }

  private updatePlates(camera: THREE.PerspectiveCamera, now: number): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    for (const m of this.monsters) {
      const dist = camera.position.distanceTo(this.tmp.set(m.x, m.y, m.z));
      if (!m.alive || m.state === 'hidden' || dist > PLATE_BASE_DIST + m.body.height * 3) {
        m.plate.style.display = 'none';
        continue;
      }
      this.tmp.set(m.x, m.y + m.body.height + 0.5, m.z).project(camera);
      if (this.tmp.z > 1 || Math.abs(this.tmp.x) > 1.1 || Math.abs(this.tmp.y) > 1.1) {
        m.plate.style.display = 'none';
        continue;
      }
      m.plate.style.display = 'flex';
      m.plate.style.transform = `translate(${(this.tmp.x * 0.5 + 0.5) * w}px,${(-this.tmp.y * 0.5 + 0.5) * h}px) translate(-50%,-100%)`;
      m.barFill.style.width = `${(m.vitals.hp / m.vitals.maxHp) * 100}%`;
      m.plate.style.opacity = m.aggro || now - m.lastHitAt < 4 ? '1' : '0.75';
    }
  }
}
