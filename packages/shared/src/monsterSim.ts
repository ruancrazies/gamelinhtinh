/**
 * Authoritative monster simulation (`MonsterSim`) in `packages/shared/src`.
 * Pure TypeScript — zero Three.js, zero DOM, zero `Math.random` (seeded mulberry32 RNG).
 *
 * Owns region-table monster spawning & despawning, AI state machines, skills, monster projectiles,
 * DoTs on players, death, rebirth, splitting, summons, and loot/EXP rolls.
 * Accepts a list of players (processed in deterministic ID order) so both single-player offline
 * and multi-player authoritative servers share the exact same simulation rules.
 */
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
  type Damageable,
  type DamageableKind,
  type DamageOutput,
  type DamageResult,
  type HitReaction,
} from './combat.ts';
import {
  BOSS_TIER,
  dotOf,
  elementMultiplier,
  isBoss,
  MAX_SPAWN_TIER,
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
  type MonsterPhaseDef,
  type MonsterSkillDef,
  type SkillShape,
} from './gameData.ts';
import {
  applyDefToMonsters,
  monsterExpReward,
  monsterStatsAtLevel,
  type MonsterLevelStats,
} from './leveling.ts';
import { monsterBodyMetrics, type MonsterBodyPlan } from './monsterMetrics.ts';
import { BOSS_ARENAS, CHEST_SECONDS, chestRefusal, inArena, type BossArena, type BossChest, type GatedColliders } from './bossArena.ts';
import { SpatialGrid } from './spatialGrid.ts';
import type { StatusKind } from './spells.ts';
import { starterZoneAt, starterZoneLevelCap } from './starterZones.ts';
import { CAVE_DENS, caveAt, caveFloorOk, cavePath, caveSight, caveSpawnPoint, caveWayOut, denCentre, denSpot, isInSafeStructure, isStructureGround } from './structurePlans.ts';
import { getWalkableSurfaceHeight } from './terrainMath.ts';
import { isWorldSolid, type HorizontalResolver } from './walkPhysics.ts';
import { getHubMask, getRegionAt } from './worldTerrain.ts';
import { isInTown } from './worldTowns.ts';
import { getWalkableWaterDepth, getWaterSurfaceHeight, MAX_WADE_DEPTH } from './worldWater.ts';

export interface MonsterSpawnConfig {
  /** Max non-summoned living monsters within `despawnDist` of each player (default 14). */
  readonly maxAlivePerPlayer: number;
  /** Global world-wide cap on non-summoned living monsters across all players (tunable config). */
  readonly maxAliveGlobal: number;
  readonly spawnInterval: number;
  readonly spawnMinDist: number;
  readonly spawnMaxDist: number;
  /** Radius around each player used for both per-player spawn cap and despawning un-aggroed monsters. */
  readonly despawnDist: number;
  readonly deathCleanupSeconds: number;
}

export const DEFAULT_MONSTER_SPAWN_CONFIG: MonsterSpawnConfig = {
  maxAlivePerPlayer: 14,
  maxAliveGlobal: 140,
  spawnInterval: 0.75,
  spawnMinDist: 45,
  spawnMaxDist: 95,
  despawnDist: 170,
  deathCleanupSeconds: 3,
};

export const MONSTER_SIM_CONSTANTS = DEFAULT_MONSTER_SPAWN_CONFIG;

export const MONSTER_BASIC_ATTACK: MonsterSkillDef = {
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

export type MonsterAiState =
  | 'idle'
  | 'hidden'
  | 'chase'
  | 'windup'
  | 'dash'
  | 'recover'
  | 'flee'
  | 'return'
  | 'flinch'
  | 'knockdown'
  | 'dead';

/** Read-only player snapshot passed into `MonsterSim.step()`. */
const notices = (m: MonsterState, p: MonsterPlayerTarget, range: number): boolean =>
  // something in the sea does not see a diver far below it, nor one far above
  (!m.aquatic || Math.abs(p.y - m.y) < range + 6) && (p.detectMult === undefined || p.detectMult >= 1 || Math.hypot(p.x - m.x, p.z - m.z) < range * p.detectMult);

export interface MonsterPlayerTarget {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly radius: number;
  readonly alive: boolean;
  /** Flat DEF stat of the player (0 when unarmored). */
  readonly defense: number;
  /** Body height (m); defaults to `DEFAULT_BODY_HEIGHT`. */
  readonly height?: number;
  /** True during dodge i-frames / temporary invulnerability (prevents hit landing & DoT). */
  readonly invulnerable?: boolean;
  /** Fraction of incoming damage removed by shields and buffs. */
  readonly reduction?: number;
  /** Factor on the distance at which monsters notice the player (disguises). */
  readonly detectMult?: number;
}

/** Spell effects that change how monsters and their shots move (walls, storms). */
export interface SpellField {
  /** True when a wall between the two points stops a shot; the wall takes `damage`. */
  stopsShot(x0: number, z0: number, x1: number, z1: number, y: number, damage: number): boolean;
  stopsWalk(x0: number, z0: number, x1: number, z1: number, y: number): boolean;
  shotScale(x: number, z: number): number;
}

export class MonsterState implements Damageable {
  readonly id: string;
  readonly kind: DamageableKind = 'monster';
  readonly def: MonsterDef;
  readonly packId: number;
  readonly summoned: boolean;
  readonly split: boolean;
  readonly level: number;
  readonly stats: MonsterLevelStats;
  readonly plan: MonsterBodyPlan;
  readonly height: number;
  readonly radius: number;
  readonly poise: 0 | 1 | 2;
  readonly vitals: { hp: number; maxHp: number };

  x = 0;
  y = 0;
  z = 0;
  yaw = 0;
  vx = 0;
  vz = 0;
  homeX = 0;
  homeZ = 0;
  aiState: MonsterAiState = 'idle';
  stateTime = 0;
  stateDuration = 0;
  aggro = false;
  targetPlayerId: string | null = null;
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
  /** Every spot an area skill thrown at range will hit; the first one is the aim point. */
  aimPoints: ReadonlyArray<{ readonly x: number; readonly z: number }> = [];
  hitDone = false;
  buffDamage = 0;
  buffSpeed = 0;
  buffLeft = 0;
  invulnLeft = 0;
  /** Spell statuses (s). */
  readonly status = { wetLeft: 0, slowLeft: 0, slowPower: 0, rootLeft: 0, stunLeft: 0, healCutLeft: 0, healCutPower: 0 };
  revived = false;
  expAwarded = false;
  /** Index in `CAVE_DENS` of the place in a dungeon it lives in, -1 = roams the surface. */
  den = -1;
  usedRage = false;
  /** Boss of a closed room, fighting only who is in there with it. */
  arena: BossArena | null = null;
  /** How many of `def.phases` have started. */
  phase = 0;
  /** HP actually removed by each attacker, for splitting rewards by real contribution. */
  readonly damageBy = new Map<AttackerId, number>();
  /** Seconds it has been pushing against something, and seconds left of stepping away from it. */
  stuckTime = 0;
  detourLeft = 0;
  /** Movement speed during the most recent tick (m/s, read by client walk animation). */
  moveSpeed = 0;
  /** Sea monsters: metres below their usual place at the surface. */
  dive = 0;
  /** Cached (x, z) of the last ground-height sync (NaN forces evaluation on first sync). */
  syncedGroundX = Number.NaN;
  syncedGroundZ = Number.NaN;

  constructor(
    id: string,
    def: MonsterDef,
    packId: number,
    summoned: boolean,
    split: boolean,
    stats: MonsterLevelStats,
  ) {
    this.id = id;
    this.def = def;
    this.packId = packId;
    this.summoned = summoned;
    this.split = split;
    this.stats = stats;
    this.level = stats.level;
    const scale = split ? 0.6 : 1;
    const metrics = monsterBodyMetrics(def, scale);
    this.plan = metrics.plan;
    this.height = metrics.height;
    this.radius = metrics.radius;
    this.poise = metrics.poise;
    const hp = Math.max(1, Math.round(this.stats.maxHp * (split ? 0.5 : 1)));
    this.vitals = { hp, maxHp: hp };
  }

  get alive(): boolean {
    return this.aiState !== 'dead';
  }

  get defense(): number {
    return applyDefToMonsters ? this.stats.def : 0;
  }

  get reduction(): number {
    return Math.min(0.9, Math.max(0, this.def.reduction));
  }

  get isBoss(): boolean {
    return isBoss(this.def);
  }

  get stage(): MonsterPhaseDef | null {
    return this.def.phases?.[this.phase - 1] ?? null;
  }

  get skillIds(): readonly string[] {
    return this.stage?.skills ?? this.def.skills;
  }

  get aquatic(): boolean {
    return this.def.category === 'Thủy quái';
  }
}

export interface MonsterProjectileState {
  readonly id: string;
  readonly monsterId: string;
  readonly tier: number;
  x: number;
  y: number;
  z: number;
  /** Unit 3D direction: monsters aim at the player's chest, up a ledge or down from a cliff. */
  readonly dx: number;
  readonly dy: number;
  readonly dz: number;
  readonly speed: number;
  left: number;
  /** Pre-defense base damage = monster ATK * max(0, skill.damageMult). */
  readonly rawBase: number;
  readonly buffDamage: number;
  readonly rawAtk: number;
  readonly splash: number;
  readonly skill: MonsterSkillDef;
}

export interface MonsterPlayerDotState {
  label: string;
  perTick: number;
  left: number;
  acc: number;
}

export type MonsterSimEvent =
  | { type: 'monsterSpawned'; monster: MonsterState }
  | { type: 'monsterRemoved'; monsterId: string }
  | { type: 'monsterInvuln'; monsterId: string; x: number; y: number; z: number }
  | { type: 'monsterRebirth'; monsterId: string; skillName: string; x: number; y: number; z: number }
  | {
      type: 'monsterKilled';
      monsterId: string;
      def: MonsterDef;
      level: number;
      x: number;
      y: number;
      z: number;
      height: number;
      killerId: AttackerId | null;
      loot: LootRoll[];
      exp: number;
      /** `[attackerId, damage]` for every non-environment attacker, in first-hit order. */
      contributions: ReadonlyArray<readonly [AttackerId, number]>;
    }
  | { type: 'monsterPhase'; monsterId: string; name: string; x: number; y: number; z: number }
  /** The gates of a boss room closed or opened (`arena` = index into `BOSS_ARENAS`). */
  | { type: 'arenaSealed'; arena: number; monsterId: string; sealed: boolean }
  | { type: 'bossChest'; chest: BossChest }
  | { type: 'bossChestGone'; chestId: string }
  | { type: 'monsterTelegraphStart'; monsterId: string }
  | { type: 'monsterTelegraphClear'; monsterId: string }
  | { type: 'monsterSlashFx'; x: number; y: number; z: number; yaw: number; range: number; arc: number; element: string }
  | { type: 'monsterTextFx'; x: number; y: number; z: number; text: string; kind: 'normal' | 'heavy' | 'kill' }
  | { type: 'monsterProjectileSpawned'; projectile: MonsterProjectileState }
  | { type: 'monsterProjectileRemoved'; projectileId: string; x: number; y: number; z: number; splash: number; element: string }
  | {
      type: 'monsterHitPlayer';
      monsterId: string;
      playerId: string;
      damage: number;
      isCrit: boolean;
      blocked: boolean;
      dirX: number;
      dirZ: number;
      knockback: number;
      reaction: HitReaction;
      element: string;
      statusText?: string;
    }
  | { type: 'monsterDotPlayer'; playerId: string; damage: number; label: string };

export interface MonsterSimOptions {
  /** Optional warning callback when game_data contains a monster with invalid level/tier stats. */
  onWarn?: (message: string) => void;
  /** Optional overrides for monster spawn caps & distances. */
  spawnConfig?: Partial<MonsterSpawnConfig>;
  /** Factor on how many monsters roam around a player in a region, 1 = as usual. Starter zones never change. */
  crowding?: (region: string) => number;
}

/** Tallest monster (m) that fits through the caves, and how close to a player it may appear there. */
const CAVE_MAX_HEIGHT = 4.5;
const CAVE_SPAWN_MIN = 16;
/** Dungeon dwellers appear once a player is this much (m) nearer than the distance at which they are dropped again. */
const DEN_WAKE_MARGIN = 30;

/** Seconds between the first blow and the gates of a boss room closing, and how long an empty room stays closed. */
const ARENA_SEAL_AFTER = 3;
const ARENA_EMPTY_FOR = 1.5;
const PHASE_ROAR_SECONDS = 2.2;
/** Young ones a boss may have around it at once. */
const MAX_BROOD = 4;

interface ArenaState {
  fightTime: number;
  emptyTime: number;
}

const DEN_ORDER: readonly number[] = CAVE_DENS.map((_, i) => i).sort((a, b) => Number(CAVE_DENS[b].at !== null) - Number(CAVE_DENS[a].at !== null) || a - b);

/** A place in a dungeon that belongs to one monster. */
interface DenState {
  /** Who lives here now. */
  monsterId: string | null;
  /** Simulation time from which a new one may move in. */
  readyAt: number;
}

export class MonsterSim {
  readonly monsters: MonsterState[] = [];
  readonly projectiles: MonsterProjectileState[] = [];
  /** Active DoTs keyed by `playerId -> (dotName -> state)`. */
  readonly dots = new Map<string, Map<string, MonsterPlayerDotState>>();
  readonly spawnConfig: MonsterSpawnConfig;

  private readonly byId = new Map<string, MonsterState>();
  private readonly warnedLevelData = new Set<string>();
  private readonly allPlayerGrid = new SpatialGrid<MonsterPlayerTarget>(100);
  private readonly alivePlayerGrid = new SpatialGrid<MonsterPlayerTarget>(50);
  private readonly monsterGrid = new SpatialGrid<MonsterState>(100);
  private spawnTimer = 0;
  /** Seconds simulated so far. */
  private clock = 0;
  /** One per entry of `CAVE_DENS`. */
  private readonly dens: DenState[] = CAVE_DENS.map(() => ({ monsterId: null, readyAt: 0 }));
  private readonly arenas: ArenaState[] = BOSS_ARENAS.map(() => ({ fightTime: 0, emptyTime: 0 }));
  /** Set by `WorldSim`; without it the gates of boss rooms never close. */
  gates: GatedColliders | null = null;
  /** Rewards waiting to be opened. */
  readonly chests: BossChest[] = [];
  private nextChestId = 0;
  private spawnStartCursor = 0;
  private packCounter = 0;
  private nextId = 0;
  private nextProjectileId = 0;
  private rngState: number;
  private readonly onWarn?: (message: string) => void;
  private readonly crowding: (region: string) => number;

  constructor(
    readonly seed: number,
    private readonly colliders: HorizontalResolver | null,
    opts: MonsterSimOptions = {},
  ) {
    this.rngState = (seed ^ 0x5bd1e995) >>> 0;
    this.onWarn = opts.onWarn;
    this.crowding = opts.crowding ?? (() => 1);
    this.spawnConfig = { ...DEFAULT_MONSTER_SPAWN_CONFIG, ...opts.spawnConfig };
  }

  /** Set by `WorldSim`. */
  field: SpellField | null = null;

  private rand = (): number => {
    // mulberry32
    this.rngState = (this.rngState + 0x6d2b79f5) >>> 0;
    let t = this.rngState;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  getMonster(id: string): MonsterState | undefined {
    return this.byId.get(id);
  }

  elementMult(m: MonsterState, element: string): number {
    return elementMultiplier(m.def, element);
  }

  // --------------------------------------------------------------------------- incoming damage

  applyHit(
    target: MonsterState | string,
    damage: number,
    reaction: HitReaction,
    dirX: number,
    dirZ: number,
    knockback: number,
    now: number,
    attackerId: AttackerId = ENVIRONMENT_ATTACKER_ID,
    blocked = false,
  ): { result: DamageResult; events: MonsterSimEvent[] } {
    const events: MonsterSimEvent[] = [];
    const m = typeof target === 'string' ? this.byId.get(target) : target;
    if (!m || !m.alive) {
      return { result: { damage: 0, hp: m?.vitals.hp ?? 0, killed: false }, events };
    }
    if (m.invulnLeft > 0) {
      events.push({ type: 'monsterInvuln', monsterId: m.id, x: m.x, y: m.y + m.height + 0.2, z: m.z });
      return { result: { damage: 0, hp: m.vitals.hp, killed: false }, events };
    }
    if (blocked) {
      // Blocked by DEF: no HP loss, no flinch/stun/knockdown, no knockback, no telegraph cancel.
      m.lastHitAt = now;
      this.provoke(m, attackerId);
      return { result: { damage: 0, hp: m.vitals.hp, killed: false }, events };
    }
    const result = this.damageMonster(m, damage, attackerId);
    m.lastHitAt = now;
    this.provoke(m, attackerId);
    const push = knockback / Math.max(1, m.height / 2);
    if (m.poise < 2) {
      m.vx = dirX * push;
      m.vz = dirZ * push;
    }
    if (result.killed) {
      this.kill(m, attackerId, events);
      return { result, events };
    }
    this.checkPhase(m, events);
    // Hit reactions: big monsters ignore small ones; a stun/knockdown cancels the current wind-up (counterplay).
    const effective: HitReaction | null =
      m.poise === 2 ? null : m.poise === 1 ? (reaction === 'knockdown' ? 'flinch' : null) : reaction;
    if (effective === 'knockdown') this.setState(m, 'knockdown', 1.4);
    else if (effective === 'stun') this.setState(m, 'flinch', 0.9);
    else if (effective === 'flinch' && m.aiState !== 'windup' && m.aiState !== 'dash') this.setState(m, 'flinch', 0.3);
    if (effective && effective !== 'flinch') {
      events.push({ type: 'monsterTelegraphClear', monsterId: m.id });
    }
    return { result, events };
  }

  /** Giants shrug off stuns and roots and are slowed half as much; big ones are held half as long. */
  applyStatus(target: string, kind: StatusKind, seconds: number, power: number, events: MonsterSimEvent[]): void {
    const m = this.byId.get(target);
    if (!m || !m.alive || m.invulnLeft > 0) return;
    const s = m.status;
    if (kind === 'wet') s.wetLeft = Math.max(s.wetLeft, seconds);
    else if (kind === 'healCut') [s.healCutLeft, s.healCutPower] = [Math.max(s.healCutLeft, seconds), power];
    else if (kind === 'slow') {
      const p = m.poise === 2 ? power / 2 : power;
      s.slowPower = s.slowLeft > 0 ? Math.max(s.slowPower, p) : p;
      s.slowLeft = Math.max(s.slowLeft, seconds);
    } else if (m.poise < 2) {
      const held = m.poise === 1 ? seconds / 2 : seconds;
      if (kind === 'root') s.rootLeft = Math.max(s.rootLeft, held);
      else {
        s.stunLeft = Math.max(s.stunLeft, held);
        if (m.aiState === 'windup' || m.aiState === 'dash') {
          this.setState(m, 'flinch', 0.1);
          events.push({ type: 'monsterTelegraphClear', monsterId: m.id });
        }
      }
    }
  }

  /** Blows away every shot for which `hit` is true. */
  clearShots(hit: (x: number, y: number, z: number) => boolean, events: MonsterSimEvent[]): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      if (!hit(p.x, p.y, p.z)) continue;
      this.projectiles.splice(i, 1);
      events.push({ type: 'monsterProjectileRemoved', projectileId: p.id, x: p.x, y: p.y, z: p.z, splash: 0, element: p.skill.element });
    }
  }

  applyDot(
    target: MonsterState | string,
    damage: number,
    now: number,
    attackerId: AttackerId = ENVIRONMENT_ATTACKER_ID,
  ): { result: DamageResult; events: MonsterSimEvent[] } {
    const events: MonsterSimEvent[] = [];
    const m = typeof target === 'string' ? this.byId.get(target) : target;
    if (!m || !m.alive || m.invulnLeft > 0) {
      return { result: { damage: 0, hp: m?.vitals.hp ?? 0, killed: false }, events };
    }
    const result = this.damageMonster(m, damage, attackerId);
    m.lastHitAt = now;
    this.provoke(m, attackerId);
    if (result.killed) this.kill(m, attackerId, events);
    else this.checkPhase(m, events);
    return { result, events };
  }

  // --------------------------------------------------------------------------- lifecycle

  /** Removes every monster, projectile, and player DoT (e.g. after fast travel). */
  clear(): MonsterSimEvent[] {
    const events: MonsterSimEvent[] = [];
    for (const m of [...this.monsters]) this.remove(m, events);
    for (const p of this.projectiles) {
      events.push({
        type: 'monsterProjectileRemoved',
        projectileId: p.id,
        x: p.x,
        y: p.y,
        z: p.z,
        splash: 0,
        element: p.skill.element,
      });
    }
    this.projectiles.length = 0;
    this.dots.clear();
    return events;
  }

  /** QA helper: spawns a specific monster at `(x, z)` facing `yaw` with optional HP override. */
  spawnQaMonster(
    defId: string,
    x: number,
    z: number,
    yaw = 0,
    hpOverride?: number,
  ): { monster: MonsterState | null; events: MonsterSimEvent[] } {
    const events: MonsterSimEvent[] = [];
    const def = MONSTERS.get(defId) ?? [...MONSTERS.values()][0];
    if (!def) return { monster: null, events };
    const m = this.spawnOne(def, x, z, ++this.packCounter, true, false, def.levelMin, events);
    if (!m) return { monster: null, events };
    m.yaw = yaw;
    if (hpOverride !== undefined) {
      m.vitals.hp = m.vitals.maxHp = hpOverride;
    }
    this.syncY(m);
    return { monster: m, events };
  }

  // --------------------------------------------------------------------------- fixed-dt simulation step

  /**
   * Advances monster simulation by `dt` seconds.
   * `players` are sorted by `id` internally so processing order is deterministic regardless of caller array order.
   */
  step(
    dt: number,
    _now: number,
    players: readonly MonsterPlayerTarget[],
    night: boolean,
    simulate = true,
  ): MonsterSimEvent[] {
    const events: MonsterSimEvent[] = [];
    if (!simulate) return events;

    const orderedPlayers = players.length <= 1
      ? players
      : [...players].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const playerById = new Map<string, MonsterPlayerTarget>();
    const alivePlayers: MonsterPlayerTarget[] = [];
    this.allPlayerGrid.clear();
    this.alivePlayerGrid.clear();
    for (let i = 0; i < orderedPlayers.length; i++) {
      const p = orderedPlayers[i];
      playerById.set(p.id, p);
      this.allPlayerGrid.insert(p, p.x, p.z, i);
      if (p.alive) {
        const aliveIdx = alivePlayers.length;
        alivePlayers.push(p);
        this.alivePlayerGrid.insert(p, p.x, p.z, aliveIdx);
      }
    }

    this.clock += dt;
    // Fair round-robin spawn rotation across alive players so smaller player IDs never starve larger IDs
    // under a tight global cap (1 player = 100% identical to legacy).
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0 && alivePlayers.length > 0) {
      this.spawnTimer = this.spawnConfig.spawnInterval;
      this.monsterGrid.clear();
      let globalAlive = 0;
      for (let i = 0; i < this.monsters.length; i++) {
        const m = this.monsters[i];
        if (!m.alive) continue;
        if (!m.summoned && m.den < 0) globalAlive++;
        this.monsterGrid.insert(m, m.x, m.z, i);
      }
      this.fillDens(alivePlayers, events);
      const count = alivePlayers.length;
      const start = this.spawnStartCursor % count;
      for (let k = 0; k < count; k++) {
        if (globalAlive >= this.spawnConfig.maxAliveGlobal) break;
        const anchor = alivePlayers[(start + k) % count];
        globalAlive = this.trySpawn(anchor, alivePlayers, globalAlive, night, events);
      }
      this.spawnStartCursor = (start + 1) % count;
    }

    // Update each monster in stable creation order
    for (const m of [...this.monsters]) {
      this.updateMonster(m, dt, orderedPlayers, alivePlayers, playerById, events);
      if (m.aiState === 'dead' && m.deadTime > this.spawnConfig.deathCleanupSeconds) {
        this.remove(m, events);
      } else if (!m.aggro && orderedPlayers.length > 0) {
        if (!this.allPlayerGrid.hasWithinRadius(m.x, m.z, this.spawnConfig.despawnDist)) {
          this.remove(m, events);
        }
      }
    }

    this.updateArenas(dt, alivePlayers, events);
    this.updateProjectiles(dt, alivePlayers, events);
    this.updateDots(dt, orderedPlayers, playerById, events);
    return events;
  }

  // --------------------------------------------------------------------------- boss rooms

  isSealed(arena: number): boolean {
    return this.gates?.closed.has(arena) ?? false;
  }

  /** 0 = no closed room around it, 1 = gates closed, 2 and up = later stages. */
  fightStage(m: MonsterState): number {
    return m.arena && this.isSealed(BOSS_ARENAS.indexOf(m.arena)) ? 1 + m.phase : 0;
  }

  /** Gives a player their share of a boss chest, once. */
  openChest(playerId: string, chestId: string, at: { x: number; y: number; z: number; alive: boolean }): { loot: LootRoll[]; chest: BossChest } | { refused: string } {
    const chest = this.chests.find((c) => c.id === chestId);
    const refused = chestRefusal(chest, playerId, at);
    if (refused !== null) return { refused };
    chest!.claimed.add(playerId);
    return { loot: rollDrops(MONSTERS.get(chest!.defId)?.dropTable ?? '', this.rand), chest: chest! };
  }

  /** Closes the gates behind the fighters and opens them again when either side is gone. */
  private updateArenas(dt: number, alivePlayers: readonly MonsterPlayerTarget[], events: MonsterSimEvent[]): void {
    BOSS_ARENAS.forEach((arena, i) => {
      const state = this.arenas[i];
      const id = this.dens[arena.den].monsterId;
      const boss = id === null ? undefined : this.byId.get(id);
      const sealed = this.isSealed(i);
      if (!boss?.alive) {
        state.fightTime = state.emptyTime = 0;
        if (sealed) this.setSealed(i, id ?? '', false, events);
        return;
      }
      if (!boss.aggro && !sealed) {
        state.fightTime = 0;
        return;
      }
      const occupied = alivePlayers.some((p) => inArena(arena, p.x, p.z));
      state.emptyTime = occupied ? 0 : state.emptyTime + dt;
      if (occupied) state.fightTime += dt;
      if (!sealed && occupied && state.fightTime >= ARENA_SEAL_AFTER) this.setSealed(i, boss.id, true, events);
      else if (state.emptyTime >= ARENA_EMPTY_FOR) {
        state.fightTime = 0;
        if (sealed) this.setSealed(i, boss.id, false, events);
        this.resetBoss(boss, events);
      }
    });
    for (let i = this.chests.length - 1; i >= 0; i--) {
      const c = this.chests[i];
      c.left -= dt;
      if (c.left > 0 && c.claimed.size < c.eligible.size) continue;
      this.chests.splice(i, 1);
      events.push({ type: 'bossChestGone', chestId: c.id });
    }
  }

  private setSealed(arena: number, monsterId: string, sealed: boolean, events: MonsterSimEvent[]): void {
    if (!this.gates) return;
    if (sealed) this.gates.closed.add(arena);
    else this.gates.closed.delete(arena);
    events.push({ type: 'arenaSealed', arena, monsterId, sealed });
  }

  /** Everybody died or left: the boss starts over. */
  private resetBoss(m: MonsterState, events: MonsterSimEvent[]): void {
    for (const o of [...this.monsters]) if (o.summoned && o.packId === m.packId) this.remove(o, events);
    if (m.phase > 0 || m.vitals.hp < m.vitals.maxHp) {
      m.phase = 0;
      m.vitals.hp = m.vitals.maxHp;
      m.damageBy.clear();
    }
    m.cooldowns.clear();
    m.aggro = false;
    m.targetPlayerId = null;
    events.push({ type: 'monsterTelegraphClear', monsterId: m.id });
    this.setState(m, 'return', 0);
  }

  private checkPhase(m: MonsterState, events: MonsterSimEvent[]): void {
    const next = m.def.phases?.[m.phase];
    if (!next || m.vitals.hp >= m.vitals.maxHp * next.below) return;
    m.phase++;
    m.invulnLeft = PHASE_ROAR_SECONDS;
    m.cooldowns.clear();
    m.skill = null;
    events.push({ type: 'monsterTelegraphClear', monsterId: m.id }, { type: 'monsterPhase', monsterId: m.id, name: next.name, x: m.x, y: m.y + m.height + 0.4, z: m.z });
    this.setState(m, 'recover', PHASE_ROAR_SECONDS);
  }

  private leaveChest(m: MonsterState, arena: BossArena, events: MonsterSimEvent[]): void {
    const eligible = new Set(m.damageBy.keys());
    this.allPlayerGrid.queryRadius(m.x, m.z, 80, true).forEach((p) => p.alive && inArena(arena, p.x, p.z) && eligible.add(p.id));
    if (eligible.size === 0) return;
    const { x, z } = arena.chest;
    const chest: BossChest = {
      id: `chest_${this.nextChestId++}`, defId: m.def.id, level: m.level, x, y: getWalkableSurfaceHeight(x, z, this.seed), z, eligible, claimed: new Set(), left: CHEST_SECONDS,
    };
    this.chests.push(chest);
    events.push({ type: 'bossChest', chest });
  }

  // --------------------------------------------------------------------------- internal lifecycle helpers

  private damageMonster(m: MonsterState, damage: number, attackerId: AttackerId): DamageResult {
    const result = applyDamage(m.vitals, damage);
    if (result.damage > 0 && !isEnvironmentAttacker(attackerId)) {
      m.damageBy.set(attackerId, (m.damageBy.get(attackerId) ?? 0) + result.damage);
    }
    return result;
  }

  private provoke(m: MonsterState, attackerId?: AttackerId | null): void {
    if (m.aiState === 'dead') return;
    const targetId = attackerId && !isEnvironmentAttacker(attackerId) ? attackerId : null;
    m.aggro = true;
    if (targetId) m.targetPlayerId = targetId;
    if (m.aiState === 'hidden' || m.aiState === 'idle' || m.aiState === 'return') {
      this.setState(m, 'chase', 0);
    }
    for (const o of this.monsters) {
      if (o !== m && o.packId === m.packId && o.alive && !o.aggro) {
        o.aggro = true;
        if (targetId && !o.targetPlayerId) o.targetPlayerId = targetId;
        if (o.aiState === 'idle' || o.aiState === 'hidden') this.setState(o, 'chase', 0);
      }
    }
  }

  private kill(m: MonsterState, attackerId: AttackerId | null, events: MonsterSimEvent[]): void {
    if (!m.alive) return;
    // "Tái sinh từ tro": come back once.
    const rebirth = m.def.skills
      .map((id) => MONSTER_SKILLS.get(id))
      .find((s) => s && s.kind === 'Hồi máu' && /hồi sinh/i.test(s.effect));
    if (rebirth && !m.revived) {
      m.revived = true;
      m.vitals.hp = Math.max(1, Math.round(m.vitals.maxHp * parseHealFraction(rebirth.effect)));
      events.push({
        type: 'monsterRebirth',
        monsterId: m.id,
        skillName: rebirth.name,
        x: m.x,
        y: m.y + m.height + 0.2,
        z: m.z,
      });
      this.setState(m, 'recover', Math.max(1, rebirth.windup));
      return;
    }
    this.setState(m, 'dead', 0);
    if (m.den >= 0) this.dens[m.den] = { monsterId: null, readyAt: this.clock + m.def.respawnSeconds };
    m.aggro = false;
    m.targetPlayerId = null;
    m.deadTime = 0;
    events.push({ type: 'monsterTelegraphClear', monsterId: m.id });

    // "Phân tách": split into two small copies.
    const splits =
      !m.split &&
      !m.summoned &&
      m.def.skills.some((id) => MONSTER_SKILLS.get(id)?.kind === 'Triệu hồi' && /khi chết/i.test(MONSTER_SKILLS.get(id)!.effect));
    if (splits) {
      for (let i = 0; i < 2; i++) {
        const c = this.spawnOne(m.def, m.x + (i ? 0.8 : -0.8), m.z, m.packId, false, true, m.level, events);
        if (c) this.provoke(c, attackerId);
      }
    }

    const killerId = isEnvironmentAttacker(attackerId) ? null : attackerId;
    if (m.arena) {
      this.leaveChest(m, m.arena, events);
      // the brood does not outlive its mother
      for (const o of this.monsters) {
        if (!o.summoned || o.packId !== m.packId || !o.alive) continue;
        this.setState(o, 'dead', 0);
        o.aggro = false;
        o.deadTime = 0;
        events.push({ type: 'monsterTelegraphClear', monsterId: o.id });
      }
    }
    // the lord of a closed room leaves a chest instead
    const loot = m.summoned || m.arena ? [] : rollDrops(m.def.dropTable, this.rand);
    const exp = killerId && !m.expAwarded ? monsterExpReward(m.def.id, m.level) : 0;
    if (exp > 0) m.expAwarded = true;
    events.push({
      type: 'monsterKilled',
      monsterId: m.id,
      def: m.def,
      level: m.level,
      x: m.x,
      y: m.y,
      z: m.z,
      height: m.height,
      killerId,
      loot,
      exp,
      contributions: [...m.damageBy],
    });
  }

  private setState(m: MonsterState, state: MonsterAiState, duration: number): void {
    m.aiState = state;
    m.stateTime = 0;
    m.stateDuration = duration;
  }

  private warnInvalidLevelData(def: MonsterDef): void {
    if (this.warnedLevelData.has(def.id)) return;
    this.warnedLevelData.add(def.id);
    const msg = `[MonsterSim] Skipping ${def.id}: unsupported tier or missing/invalid level stats.`;
    if (this.onWarn) this.onWarn(msg);
  }

  /** Random level inside the species' range, not above `cap`. */
  private rollLevel(def: MonsterDef, cap = Infinity): number {
    const max = Math.max(def.levelMin, Math.min(def.levelMax, Math.floor(cap)));
    return def.levelMin + Math.floor(this.rand() * (max - def.levelMin + 1));
  }

  private spawnOne(
    def: MonsterDef,
    x: number,
    z: number,
    packId: number,
    summoned: boolean,
    split = false,
    level?: number,
    events?: MonsterSimEvent[],
  ): MonsterState | null {
    const spawnLevel = level ?? this.rollLevel(def);
    const stats = monsterStatsAtLevel(def.id, spawnLevel);
    if (!stats) {
      this.warnInvalidLevelData(def);
      return null;
    }
    const id = `mon_${this.nextId++}`;
    const m = new MonsterState(id, def, packId, summoned, split, stats);
    m.x = m.homeX = x;
    m.z = m.homeZ = z;
    m.yaw = this.rand() * Math.PI * 2;
    m.wanderX = x;
    m.wanderZ = z;
    this.setState(m, def.behavior === 'Phục kích' ? 'hidden' : 'idle', 0);
    this.syncY(m);
    this.monsters.push(m);
    this.byId.set(m.id, m);
    events?.push({ type: 'monsterSpawned', monster: m });
    return m;
  }

  private remove(m: MonsterState, events: MonsterSimEvent[]): void {
    const i = this.monsters.indexOf(m);
    if (i >= 0) this.monsters.splice(i, 1);
    this.byId.delete(m.id);
    // gone because nobody was around, not killed: its place is free at once
    if (m.den >= 0 && this.dens[m.den].monsterId === m.id) this.dens[m.den].monsterId = null;
    events.push({ type: 'monsterRemoved', monsterId: m.id });
  }

  // --------------------------------------------------------------------------- spawning

  private groundOk(def: MonsterDef, x: number, z: number, forSpawn = false): boolean {
    const depth = getWalkableWaterDepth(x, z, this.seed);
    // Sea monsters need enough water to swim; small ones come close to the shore, where players can wade.
    if (def.category === 'Thủy quái') return depth > Math.min(1.5, def.height * 0.5);
    // Land monsters spawn on dry ground (or very shallow edge), and can wade up to MAX_WADE_DEPTH (0.8 m)
    return forSpawn ? depth <= 0.05 : depth <= MAX_WADE_DEPTH;
  }

  /** Puts the dwellers of a dungeon in their rooms while players are near it, never in a room with a player in it. */
  private fillDens(alivePlayers: readonly MonsterPlayerTarget[], events: MonsterSimEvent[]): void {
    const wake = this.spawnConfig.despawnDist - DEN_WAKE_MARGIN;
    // the ones with a fixed place first, before somebody else stands on it
    for (const i of DEN_ORDER) {
      const den = CAVE_DENS[i];
      const state = this.dens[i];
      if (state.monsterId || state.readyAt > this.clock) continue;
      const c = denCentre(den);
      if (!this.alivePlayerGrid.hasWithinRadius(c.x, c.z, wake, true)) continue;
      const near = alivePlayers.filter((p) => Math.hypot(p.x - c.x, p.z - c.z) <= wake);
      if (near.some((p) => caveAt(p.x, p.z)?.room === den.room)) continue;
      const def = MONSTERS.get(den.monster);
      if (!def) continue;
      for (let attempt = 0; attempt < 12; attempt++) {
        const spot = denSpot(den, this.rand);
        if (!spot) continue;
        if (near.some((p) => Math.hypot(p.x - spot.x, p.z - spot.z) < CAVE_SPAWN_MIN * 1.6 && caveSight(p.x, p.z, spot.x, spot.z))) continue;
        // not inside a coffin, nor on top of a room mate
        const free = { x: spot.x, y: getWalkableSurfaceHeight(spot.x, spot.z, this.seed), z: spot.z };
        this.colliders?.resolveHorizontal(free, Math.min(2, def.height * 0.35), Math.min(4, def.height));
        if (Math.hypot(free.x - spot.x, free.z - spot.z) > 0.01) continue;
        if (this.monsters.some((m) => m.alive && Math.hypot(m.x - spot.x, m.z - spot.z) < 1.5)) continue;
        // everybody is their own pack: waking one does not wake the whole room
        const m = this.spawnOne(def, spot.x, spot.z, ++this.packCounter, false, false, undefined, events);
        if (!m) break;
        m.den = i;
        m.arena = BOSS_ARENAS.find((a) => a.den === i) ?? null;
        state.monsterId = m.id;
        this.monsterGrid.insert(m, m.x, m.z);
        break;
      }
    }
  }

  private trySpawn(
    anchor: MonsterPlayerTarget,
    alivePlayers: readonly MonsterPlayerTarget[],
    globalAlive: number,
    night: boolean,
    events: MonsterSimEvent[],
  ): number {
    const cave = caveAt(anchor.x, anchor.z);
    // inhabited caves have no monsters, dungeons have their own (see fillDens)
    if (cave && (cave.site.plan.safe > 0 || cave.grid.cave.dungeon)) return globalAlive;
    const region = getRegionAt(anchor.x, anchor.z, this.seed);
    if (!region) return globalAlive;
    const { maxAlivePerPlayer, maxAliveGlobal, despawnDist, spawnMinDist, spawnMaxDist } = this.spawnConfig;
    if (globalAlive >= maxAliveGlobal) return globalAlive;
    let nearCount = 0;
    let hasNearbyBoss = false;
    const nearbyMonsters = this.monsterGrid.queryRadius(anchor.x, anchor.z, despawnDist + 1);
    for (let i = 0; i < nearbyMonsters.length; i++) {
      const m = nearbyMonsters[i];
      if (!m.alive) continue;
      if (Math.hypot(m.x - anchor.x, m.z - anchor.z) <= despawnDist) {
        // what roams on the surface does not count for a player underground, and the other way round
        if ((caveAt(m.x, m.z)?.site ?? null) !== (cave?.site ?? null)) continue;
        if (!m.summoned) nearCount++;
        if (m.isBoss) hasNearbyBoss = true;
      }
    }
    const zone = starterZoneAt(anchor.x, anchor.z);
    if (nearCount >= (zone ? maxAlivePerPlayer : Math.round(maxAlivePerPlayer * this.crowding(region)))) return globalAlive;

    // A starter zone has its own monster table, and its monsters get stronger away from the settlement.
    const levelCap = zone ? starterZoneLevelCap(zone, anchor.x, anchor.z) : Infinity;
    // it is always dark in a cave: the monsters of the day and of the night both live there
    const hours = cave ? new Set([...spawnTable(zone?.region ?? region, true, zone !== null), ...spawnTable(zone?.region ?? region, false, zone !== null)]) : null;
    const table = (hours ? [...hours] : spawnTable(zone?.region ?? region, night, zone !== null)).filter((s) => {
      const def = MONSTERS.get(s.monster)!;
      if (cave && (def.category === 'Thủy quái' || def.height > CAVE_MAX_HEIGHT)) return false;
      if (def.levelMin > levelCap) return false;
      if (def.tier > MAX_SPAWN_TIER || !monsterStatsAtLevel(def.id, def.levelMin)) {
        this.warnInvalidLevelData(def);
        return false;
      }
      if (def.tier < BOSS_TIER) return true;
      // Region boss: one at a time, and only one boss of any kind around the player.
      return !hasNearbyBoss;
    });
    const entry = pickWeighted(table, this.rand);
    if (!entry) return globalAlive;
    const def = MONSTERS.get(entry.monster)!;

    for (let attempt = 0; attempt < 8; attempt++) {
      let x: number;
      let z: number;
      if (cave) {
        // out of sight round a corner, or at the far end of a big hall
        const p = caveSpawnPoint(cave, this.rand);
        if (!p || p.dist < CAVE_SPAWN_MIN || p.dist > spawnMaxDist || (p.sees && p.dist < CAVE_SPAWN_MIN * 1.6)) continue;
        x = p.x;
        z = p.z;
      } else {
        const a = this.rand() * Math.PI * 2;
        const d = spawnMinDist + this.rand() * (spawnMaxDist - spawnMinDist);
        x = anchor.x + Math.sin(a) * d;
        z = anchor.z + Math.cos(a) * d;
        if (getHubMask(x, z) > 0.05 || isInTown(x, z, 1.6)) continue; // never inside Hub City or a town
        if (isInSafeStructure(x, z) || isStructureGround(x, z)) continue; // nor in a camp or on a building
        if (starterZoneAt(x, z) !== zone) continue;
        if (!zone && getRegionAt(x, z, this.seed) !== region) continue;
      }
      if (!this.groundOk(def, x, z, true)) continue;
      // In multiplayer, avoid spawning right on top of another player.
      if (alivePlayers.length > 1 && !cave) {
        if (this.alivePlayerGrid.hasWithinRadius(x, z, spawnMinDist * 0.95, true)) continue;
      }
      const pack = ++this.packCounter;
      const n =
        def.tier >= BOSS_TIER
          ? 1
          : entry.packMin + Math.floor(this.rand() * (entry.packMax - entry.packMin + 1));
      for (let i = 0; i < n; i++) {
        if (globalAlive >= maxAliveGlobal) break;
        const ox = i === 0 ? 0 : (this.rand() - 0.5) * 8;
        const oz = i === 0 ? 0 : (this.rand() - 0.5) * 8;
        if (this.groundOk(def, x + ox, z + oz) && (!cave || caveFloorOk(x + ox, z + oz))) {
          const spawned = this.spawnOne(def, x + ox, z + oz, pack, false, false, this.rollLevel(def, levelCap), events);
          if (spawned) {
            if (spawned.aquatic) {
              // around a diver, not at the surface far above
              spawned.dive = Math.max(0, this.seaTop(spawned) - anchor.y - 4 + this.rand() * 8);
              spawned.syncedGroundX = Number.NaN;
              this.syncY(spawned);
            }
            this.monsterGrid.insert(spawned, spawned.x, spawned.z);
            globalAlive++;
          }
        }
      }
      return globalAlive;
    }
    return globalAlive;
  }

  // --------------------------------------------------------------------------- targeting helpers

  private pickNearestAlivePlayer(
    x: number,
    z: number,
    alivePlayers: readonly MonsterPlayerTarget[],
    maxDist = Infinity,
  ): { player: MonsterPlayerTarget; dist: number } | null {
    if (alivePlayers.length === 0) return null;
    if (Number.isFinite(maxDist)) {
      const hit = this.alivePlayerGrid.nearestWithinRadius(x, z, maxDist, false);
      return hit ? { player: hit.item, dist: hit.dist } : null;
    }
    // Check local spatial window first (covers 99%+ of active combat), fall back to full scan only if none nearby.
    const local = this.alivePlayerGrid.nearestWithinRadius(x, z, 200, false);
    if (local) return { player: local.item, dist: local.dist };
    let best: MonsterPlayerTarget | null = null;
    let bestDist = Infinity;
    for (const p of alivePlayers) {
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < bestDist) {
        bestDist = d;
        best = p;
      }
    }
    return best ? { player: best, dist: bestDist } : null;
  }

  private resolveTarget(
    m: MonsterState,
    alivePlayers: readonly MonsterPlayerTarget[],
    playerById: ReadonlyMap<string, MonsterPlayerTarget>,
    maxDist = Infinity,
  ): { player: MonsterPlayerTarget; dist: number } | null {
    const { arena } = m;
    if (arena) {
      // whoever shoots from the corridor is ignored
      let best: { player: MonsterPlayerTarget; dist: number } | null = null;
      for (const player of alivePlayers) {
        const dist = Math.hypot(player.x - m.x, player.z - m.z);
        if (dist > maxDist || !inArena(arena, player.x, player.z)) continue;
        if (player.id === m.targetPlayerId) return { player, dist };
        if (!best || dist < best.dist) best = { player, dist };
      }
      if (best) m.targetPlayerId = best.player.id;
      return best;
    }
    if (m.targetPlayerId) {
      const cur = playerById.get(m.targetPlayerId);
      if (cur && cur.alive) {
        const dist = Math.hypot(cur.x - m.x, cur.z - m.z);
        if (dist <= maxDist) return { player: cur, dist };
      }
    }
    const nearest = this.pickNearestAlivePlayer(m.x, m.z, alivePlayers, maxDist);
    if (nearest && nearest.dist <= maxDist) {
      m.targetPlayerId = nearest.player.id;
      return nearest;
    }
    return null;
  }

  // --------------------------------------------------------------------------- per-monster AI step

  private updateMonster(
    m: MonsterState,
    dt: number,
    _orderedPlayers: readonly MonsterPlayerTarget[],
    alivePlayers: readonly MonsterPlayerTarget[],
    playerById: ReadonlyMap<string, MonsterPlayerTarget>,
    events: MonsterSimEvent[],
  ): void {
    m.stateTime += dt;
    m.moveSpeed = 0;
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

    if (m.aquatic && m.alive) this.chaseDepth(m, dt, playerById);
    const st = m.status;
    st.wetLeft = Math.max(0, st.wetLeft - dt);
    st.slowLeft = Math.max(0, st.slowLeft - dt);
    st.rootLeft = Math.max(0, st.rootLeft - dt);
    st.healCutLeft = Math.max(0, st.healCutLeft - dt);
    if (st.stunLeft > 0 && m.alive) {
      st.stunLeft = Math.max(0, st.stunLeft - dt);
      this.syncY(m);
      return;
    }

    switch (m.aiState) {
      case 'dead':
        m.deadTime += dt;
        this.syncY(m);
        return;
      case 'knockdown':
        if (m.stateTime >= m.stateDuration) {
          this.setState(m, m.aggro ? 'chase' : 'idle', 0);
        }
        this.syncY(m);
        return;
      case 'flinch':
        if (m.stateTime >= m.stateDuration) {
          this.setState(m, m.aggro ? 'chase' : 'idle', 0);
        }
        this.syncY(m);
        return;
      case 'hidden': {
        const nearest = this.alivePlayerGrid.nearestWithinRadius(m.x, m.z, m.def.detectRange * 0.6, true, (p) => notices(m, p, m.def.detectRange * 0.6) && caveSight(m.x, m.z, p.x, p.z));
        if (nearest) {
          m.aggro = true;
          this.provoke(m, nearest.item.id);
          m.cooldowns.clear(); // ambush: first strike is ready immediately
        }
        this.syncY(m);
        return;
      }
      case 'idle':
        this.updateIdle(m, dt, alivePlayers);
        this.syncY(m);
        return;
      case 'return': {
        const hx = m.homeX - m.x;
        const hz = m.homeZ - m.z;
        const hd = Math.hypot(hx, hz);
        if (hd < 2) {
          m.vitals.hp = m.vitals.maxHp; // reset like most action RPGs
          m.damageBy.clear();
          m.phase = 0;
          m.targetPlayerId = null;
          this.setState(m, m.def.behavior === 'Phục kích' ? 'hidden' : 'idle', 0);
          this.syncY(m);
          return;
        }
        const via = this.caveStep(m, m.homeX, m.homeZ, dt);
        const vd = via ? Math.hypot(via.x - m.x, via.z - m.z) || 1 : hd;
        this.walkToward(m, (via ? via.x - m.x : hx) / vd, (via ? via.z - m.z : hz) / vd, this.speedOf(m) * 1.2, dt, true);
        this.syncY(m);
        return;
      }
      case 'flee': {
        const targetInfo = this.resolveTarget(m, alivePlayers, playerById);
        const dist = targetInfo ? targetInfo.dist : Infinity;
        if (targetInfo && dist > 1) {
          const dx = targetInfo.player.x - m.x;
          const dz = targetInfo.player.z - m.z;
          this.walkToward(m, -dx / dist, -dz / dist, this.speedOf(m) * 1.1, dt, true);
        }
        if (m.stateTime > 6 || dist > 50) {
          m.aggro = false;
          m.targetPlayerId = null;
          this.setState(m, 'return', 0);
        }
        this.syncY(m);
        return;
      }
      case 'chase':
        this.updateChase(m, dt, alivePlayers, playerById, events);
        this.syncY(m);
        return;
      case 'windup':
        this.updateWindup(m, dt, alivePlayers, playerById, events);
        this.syncY(m);
        return;
      case 'dash':
        this.updateDash(m, dt, alivePlayers, events);
        this.syncY(m);
        return;
      case 'recover':
        if (m.stateTime >= m.stateDuration) {
          this.setState(m, m.aggro ? 'chase' : 'idle', 0);
        }
        this.syncY(m);
        return;
    }
  }

  private speedOf(m: MonsterState): number {
    return Math.max(0.5, m.def.speed) * (1 + m.buffSpeed + (m.stage?.speed ?? 0)) * (m.status.slowLeft > 0 ? 1 - m.status.slowPower : 1);
  }

  private updateIdle(m: MonsterState, dt: number, _alivePlayers: readonly MonsterPlayerTarget[]): void {
    const b = m.def.behavior;
    if (b === 'Hung hăng' || b === 'Bầy đàn' || b === 'Canh giữ') {
      const guardMax = m.def.detectRange * 1.5;
      const noticed = this.alivePlayerGrid.nearestWithinRadius(
        m.x,
        m.z,
        m.def.detectRange,
        true,
        (p) => notices(m, p, m.def.detectRange) && (b !== 'Canh giữ' || Math.hypot(p.x - m.homeX, p.z - m.homeZ) < guardMax) && caveSight(m.x, m.z, p.x, p.z),
      );
      if (noticed) {
        this.provoke(m, noticed.item.id);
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
        const r = 4 + m.height * 2;
        m.wanderX = m.homeX + (this.rand() - 0.5) * 2 * r;
        m.wanderZ = m.homeZ + (this.rand() - 0.5) * 2 * r;
        m.wanderWait = 2 + this.rand() * 5;
      }
      return;
    }
    this.walkToward(m, wx / wd, wz / wd, this.speedOf(m) * 0.35, dt, true);
  }

  private updateChase(
    m: MonsterState,
    dt: number,
    alivePlayers: readonly MonsterPlayerTarget[],
    playerById: ReadonlyMap<string, MonsterPlayerTarget>,
    events: MonsterSimEvent[],
  ): void {
    const leash = Math.max(45, m.def.detectRange * 3, m.height * 4);
    const guardTooFar =
      m.def.behavior === 'Canh giữ' && Math.hypot(m.x - m.homeX, m.z - m.homeZ) > m.def.detectRange * 2.5;
    const targetInfo = guardTooFar ? null : this.resolveTarget(m, alivePlayers, playerById, leash);
    if (!targetInfo) {
      m.aggro = false;
      m.targetPlayerId = null;
      this.setState(m, 'return', 0);
      return;
    }
    if (m.def.behavior === 'Bỏ chạy' && m.vitals.hp < m.vitals.maxHp * 0.4) {
      this.setState(m, 'flee', 0);
      return;
    }
    const target = targetInfo.player;
    const dx = target.x - m.x;
    const dz = target.z - m.z;
    const dist = targetInfo.dist;
    if (!caveSight(m.x, m.z, target.x, target.z)) {
      // a cave wall is in the way: walk round it
      const via = this.caveStep(m, target.x, target.z, dt);
      if (via) {
        const vd = Math.hypot(via.x - m.x, via.z - m.z) || 1;
        this.walkToward(m, (via.x - m.x) / vd, (via.z - m.z) / vd, this.speedOf(m), dt, true);
      }
      return;
    }
    this.face(m, dx, dz, dt, 8);
    const pick = this.chooseSkill(m, dist);
    if (pick) {
      this.startSkill(m, pick, target, events);
      return;
    }
    const stop = m.radius + 0.9;
    if (dist <= stop) return;
    // in view, but there may be a column or a coffin to walk round
    const via = this.caveStep(m, target.x, target.z, dt);
    const wx = (via?.x ?? target.x) - m.x;
    const wz = (via?.z ?? target.z) - m.z;
    const wd = Math.hypot(wx, wz) || 1;
    this.walkToward(m, wx / wd, wz / wd, this.speedOf(m), dt, false);
  }

  /** Next point on the way through a cave; steps back from the wall first when caught on a corner. */
  private caveStep(m: MonsterState, x: number, z: number, dt: number): { x: number; z: number } | null {
    if (m.stuckTime > 0.4) {
      m.stuckTime = 0;
      m.detourLeft = 0.5;
    }
    if (m.detourLeft > 0) {
      m.detourLeft -= dt;
      const out = caveWayOut(m.x, m.z);
      if (out) return out;
    }
    return cavePath(m.x, m.z, x, z);
  }

  /** Effective reach of a skill measured from the monster's centre to the player's centre. */
  private reach(m: MonsterState, s: MonsterSkillDef, shape: SkillShape): number {
    switch (s.kind) {
      case 'Cận chiến':
        return s.range + m.radius + 0.4;
      case 'Lao tới':
      case 'Phóng':
        return Math.max(s.range, m.radius + 2);
      case 'Vùng':
        // It lands `m.radius` further out (see `execute`), so a giant may begin from where its own body stops it.
        return Math.max(
          s.range > 0 ? s.range + (shape.radius ?? 0) : (shape.radius ?? 4) + m.radius * 0.5,
          m.radius + Math.min(2, s.range > 0 ? s.range : (shape.radius ?? 4)),
        );
      default:
        return Infinity;
    }
  }

  private chooseSkill(m: MonsterState, dist: number): MonsterSkillDef | null {
    const ready: MonsterSkillDef[] = [];
    for (const id of m.skillIds) {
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
        if (m.arena && this.monsters.filter((o) => o.summoned && o.packId === m.packId && o.alive).length + 2 > MAX_BROOD) continue;
        if (dist < 25) ready.push(s);
        continue;
      }
      if (s.damageMult <= 0 && !dotOf(s.effect) && !/trói|hóa đá|choáng|mù|mê/i.test(s.effect)) continue;
      if (dist <= this.reach(m, s, parseSkillArea(s.area))) ready.push(s);
    }
    if (ready.length) return ready[Math.floor(this.rand() * ready.length)];
    if ((m.cooldowns.get(MONSTER_BASIC_ATTACK.id) ?? 0) <= 0 && dist <= this.reach(m, MONSTER_BASIC_ATTACK, {})) {
      return MONSTER_BASIC_ATTACK;
    }
    return null;
  }

  private startSkill(m: MonsterState, s: MonsterSkillDef, target: MonsterPlayerTarget, events: MonsterSimEvent[]): void {
    m.skill = s;
    m.shape = parseSkillArea(s.area);
    m.hitDone = false;
    m.cooldowns.set(s.id, Math.max(0.5, s.cooldown));
    if (s.kind === 'Buff' && parseBuff(s.effect).damage > 0) m.usedRage = true;
    // Area skills aimed at range lock onto where the player stands now (dodge out of the circle).
    m.aimX = target.x;
    m.aimZ = target.z;
    m.aimPoints = [];
    if (s.kind === 'Vùng' && s.range > 0 && m.shape.arc === undefined) {
      const r = m.shape.radius ?? 4;
      const spread = (): number => (this.rand() - 0.5) * r * 3;
      m.aimPoints = Array.from({ length: Math.max(1, Math.min(6, m.shape.count ?? 1)) }, (_, i) =>
        i === 0 ? { x: target.x, z: target.z } : { x: target.x + spread(), z: target.z + spread() },
      );
    }
    this.setState(m, 'windup', Math.max(0.2, s.windup));
    events.push({ type: 'monsterTelegraphStart', monsterId: m.id });
  }

  private updateWindup(
    m: MonsterState,
    dt: number,
    alivePlayers: readonly MonsterPlayerTarget[],
    playerById: ReadonlyMap<string, MonsterPlayerTarget>,
    events: MonsterSimEvent[],
  ): void {
    const s = m.skill ?? MONSTER_BASIC_ATTACK;
    const targetInfo = this.resolveTarget(m, alivePlayers, playerById);
    if (targetInfo && (s.kind !== 'Vùng' || s.range === 0)) {
      this.face(m, targetInfo.player.x - m.x, targetInfo.player.z - m.z, dt, 5);
    }
    const u = Math.min(1, m.stateTime / Math.max(0.01, m.stateDuration));
    if (u < 1) return;
    events.push({ type: 'monsterTelegraphClear', monsterId: m.id });
    this.execute(m, s, targetInfo?.player ?? null, alivePlayers, events);
  }

  /** Monster body as an attack origin, with heights so melee respects the multi-layer world. */
  private attackOrigin(m: MonsterState): { x: number; z: number; y: number; height: number } {
    return { x: m.x, z: m.z, y: m.y, height: m.height };
  }

  private playerBody(target: MonsterPlayerTarget) {
    return {
      id: target.id,
      x: target.x,
      z: target.z,
      y: target.y,
      height: target.height ?? DEFAULT_BODY_HEIGHT,
      radius: target.radius,
      alive: target.alive,
    };
  }

  private damageOf(m: MonsterState, s: MonsterSkillDef, target: MonsterPlayerTarget): DamageOutput {
    return computeDamage({
      base: m.stats.atk * Math.max(0, s.damageMult),
      bonuses: [m.buffDamage],
      targetDef: target.defense,
      reduction: target.reduction,
    });
  }

  private schedulePlayerDot(playerId: string, name: string, perTick: number, seconds: number, keepAcc: boolean): void {
    let map = this.dots.get(playerId);
    if (!map) {
      map = new Map();
      this.dots.set(playerId, map);
    }
    const cur = map.get(name);
    map.set(name, {
      label: name,
      perTick: Math.max(perTick, keepAcc ? (cur?.perTick ?? 0) : 0),
      left: Math.max(seconds, keepAcc ? (cur?.left ?? 0) : 0),
      acc: keepAcc ? (cur?.acc ?? 0) : 0,
    });
  }

  private hitPlayer(
    m: MonsterState,
    s: MonsterSkillDef,
    target: MonsterPlayerTarget,
    hit: DamageOutput,
    fromX: number,
    fromZ: number,
    events: MonsterSimEvent[],
  ): void {
    if (!target.alive) return;
    if (s.damageMult <= 0 && !dotOf(s.effect)) {
      if (s.effect) {
        events.push({
          type: 'monsterTextFx',
          x: target.x,
          y: target.y + 2.2,
          z: target.z,
          text: s.effect,
          kind: 'kill',
        });
      }
      return;
    }
    if (target.invulnerable) return;
    const dx = target.x - fromX;
    const dz = target.z - fromZ;
    const d = Math.hypot(dx, dz) || 1;
    let statusText: string | undefined;
    if (!hit.blocked) {
      const dot = dotOf(s.effect);
      if (dot && s.effectSeconds > 0) {
        const rawHit = m.stats.atk * Math.max(1, s.damageMult) * (1 + m.buffDamage);
        const perTick = Math.max(0, rawHit * dot.perSecond * 0.5);
        this.schedulePlayerDot(target.id, dot.name, perTick, s.effectSeconds, true);
      } else if (s.effect && !dot) {
        statusText = s.effect.split(/[,(]/)[0].trim();
      }
    }
    events.push({
      type: 'monsterHitPlayer',
      monsterId: m.id,
      playerId: target.id,
      damage: hit.amount,
      isCrit: hit.isCrit,
      blocked: hit.blocked,
      dirX: dx / d,
      dirZ: dz / d,
      knockback: Math.max(2, s.knockback),
      reaction: reactionOf(s.reaction),
      element: s.element,
      statusText,
    });
  }

  private execute(
    m: MonsterState,
    s: MonsterSkillDef,
    primaryTarget: MonsterPlayerTarget | null,
    alivePlayers: readonly MonsterPlayerTarget[],
    events: MonsterSimEvent[],
  ): void {
    switch (s.kind) {
      case 'Cận chiến': {
        const arc = m.shape.arc ?? Math.PI * 0.55;
        const range = s.range + m.radius;
        events.push({
          type: 'monsterSlashFx',
          x: m.x,
          y: m.y + Math.min(2, m.height * 0.5),
          z: m.z,
          yaw: m.yaw,
          range,
          arc,
          element: s.element,
        });
        const meleePlayers = this.alivePlayerGrid.queryRadius(m.x, m.z, range + 3, true);
        for (const p of meleePlayers) {
          if (isHit(this.attackOrigin(m), m.yaw, { range, arc }, this.playerBody(p))) {
            this.hitPlayer(m, s, p, this.damageOf(m, s, p), m.x, m.z, events);
          }
        }
        this.setState(m, 'recover', 0.55);
        break;
      }
      case 'Lao tới':
        this.setState(m, 'dash', 0.4);
        break;
      case 'Phóng': {
        if (primaryTarget) {
          const n = Math.max(1, Math.min(5, m.shape.count ?? 1));
          for (let i = 0; i < n; i++) {
            this.fireProjectile(m, s, primaryTarget, (i - (n - 1) / 2) * 0.18, events);
          }
        }
        this.setState(m, 'recover', 0.45);
        break;
      }
      case 'Vùng': {
        if (m.shape.arc !== undefined && s.range > 0) {
          // cone breath / gust
          const arc = m.shape.arc;
          events.push({
            type: 'monsterSlashFx',
            x: m.x,
            y: m.y + 0.6,
            z: m.z,
            yaw: m.yaw,
            range: s.range + m.radius,
            arc,
            element: s.element,
          });
          const conePlayers = this.alivePlayerGrid.queryRadius(m.x, m.z, s.range + m.radius + 3, true);
          for (const p of conePlayers) {
            if (isHit(this.attackOrigin(m), m.yaw, { range: s.range + m.radius, arc }, this.playerBody(p))) {
              this.hitPlayer(m, s, p, this.damageOf(m, s, p), m.x, m.z, events);
            }
          }
        } else {
          const r = m.shape.radius ?? 4;
          const points = Math.max(1, m.aimPoints.length);
          const hitSet = new Set<string>();
          for (let i = 0; i < points; i++) {
            const { x: cx, z: cz } = m.aimPoints[i] ?? m;
            // A ground area hits what stands near that ground (not a player on a platform above it)
            const areaY = s.range > 0 ? getWalkableSurfaceHeight(cx, cz, this.seed) : m.y;
            events.push({
              type: 'monsterSlashFx',
              x: cx,
              y: areaY + 0.3,
              z: cz,
              yaw: 0,
              range: r + (s.range > 0 ? 0 : m.radius),
              arc: Math.PI * 2,
              element: s.element,
            });
            const areaH = s.range > 0 ? 0.5 : m.height;
            const areaMaxR = r + (s.range > 0 ? 0 : m.radius) + 3;
            const areaPlayers = this.alivePlayerGrid.queryRadius(cx, cz, areaMaxR, true);
            for (const p of areaPlayers) {
              if (hitSet.has(p.id)) continue;
              if (
                Math.hypot(p.x - cx, p.z - cz) <= r + p.radius + (s.range > 0 ? 0 : m.radius) &&
                verticalGap(areaY, areaH, p.y, p.height ?? DEFAULT_BODY_HEIGHT) <= MELEE_VERTICAL_REACH
              ) {
                hitSet.add(p.id);
                this.hitPlayer(m, s, p, this.damageOf(m, s, p), cx, cz, events);
              }
            }
            // Match single-player behavior when only one player exists: stop spawning remaining points once hit.
            if (alivePlayers.length === 1 && hitSet.size === 1) break;
          }
        }
        this.setState(m, 'recover', 0.6);
        break;
      }
      case 'Buff': {
        const b = parseBuff(s.effect);
        if (/xuất hiện sau lưng/i.test(s.effect) && primaryTarget) {
          // blink behind the player
          const ang = Math.atan2(m.x - primaryTarget.x, m.z - primaryTarget.z) + Math.PI;
          const bx = primaryTarget.x - Math.sin(ang) * (m.radius + 1.5);
          const bz = primaryTarget.z - Math.cos(ang) * (m.radius + 1.5);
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
        events.push({ type: 'monsterTextFx', x: m.x, y: m.y + m.height + 0.2, z: m.z, text: s.name, kind: 'heavy' });
        this.setState(m, 'recover', 0.3);
        break;
      }
      case 'Hồi máu': {
        const heal = Math.round(m.vitals.maxHp * parseHealFraction(s.effect) * (m.status.healCutLeft > 0 ? 1 - m.status.healCutPower : 1));
        m.vitals.hp = Math.min(m.vitals.maxHp, m.vitals.hp + heal);
        events.push({ type: 'monsterTextFx', x: m.x, y: m.y + m.height + 0.2, z: m.z, text: `+${heal}`, kind: 'normal' });
        this.setState(m, 'recover', 0.3);
        break;
      }
      case 'Triệu hồi': {
        const n = Math.max(1, Math.min(4, m.shape.count ?? 2));
        // Undead summoners raise the weakest undead of the data; others call their own kind.
        const kind = s.summons
          ? MONSTERS.get(s.summons) ?? m.def
          : s.element === 'Tử Linh'
            ? [...MONSTERS.values()].filter((d) => d.category === 'Bất tử hoang dã').sort((a, b) => a.tier - b.tier)[0] ?? m.def
            : m.def;
        const illusion = /ảo|không gây sát thương/i.test(s.effect);
        for (let i = 0; i < n; i++) {
          const a = this.rand() * Math.PI * 2;
          const [sx, sz] = [m.x + Math.sin(a) * (m.radius + 2), m.z + Math.cos(a) * (m.radius + 2)];
          const free = !caveAt(m.x, m.z) || caveFloorOk(sx, sz);
          const c = this.spawnOne(kind, free ? sx : m.x, free ? sz : m.z, m.packId, true, false, undefined, events);
          if (c) {
            if (illusion) {
              c.vitals.hp = c.vitals.maxHp = 1;
              c.cooldowns.set(MONSTER_BASIC_ATTACK.id, 999);
              for (const id of c.def.skills) c.cooldowns.set(id, 999);
            }
            this.provoke(c, m.targetPlayerId);
          }
        }
        events.push({ type: 'monsterTextFx', x: m.x, y: m.y + m.height + 0.2, z: m.z, text: s.name, kind: 'heavy' });
        this.setState(m, 'recover', 0.5);
        break;
      }
      default:
        this.setState(m, 'recover', 0.3);
    }
  }

  private updateDash(
    m: MonsterState,
    dt: number,
    _alivePlayers: readonly MonsterPlayerTarget[],
    events: MonsterSimEvent[],
  ): void {
    const s = m.skill ?? MONSTER_BASIC_ATTACK;
    const speed = Math.max(8, s.range / 0.4);
    m.moveSpeed = speed;
    this.moveBy(m, Math.sin(m.yaw) * speed * dt, Math.cos(m.yaw) * speed * dt);
    if (!m.hitDone) {
      const dashPlayers = this.alivePlayerGrid.queryRadius(m.x, m.z, m.radius + 3, true);
      for (const p of dashPlayers) {
        if (
          Math.hypot(p.x - m.x, p.z - m.z) < m.radius + p.radius + 0.8 &&
          verticalGap(m.y, m.height, p.y, p.height ?? DEFAULT_BODY_HEIGHT) <= MELEE_VERTICAL_REACH
        ) {
          m.hitDone = true;
          this.hitPlayer(m, s, p, this.damageOf(m, s, p), m.x, m.z, events);
          break;
        }
      }
    }
    if (m.stateTime >= m.stateDuration) this.setState(m, 'recover', 0.6);
  }

  private fireProjectile(
    m: MonsterState,
    s: MonsterSkillDef,
    target: MonsterPlayerTarget,
    spread: number,
    events: MonsterSimEvent[],
  ): void {
    const y = m.y + Math.min(m.height * 0.6, 3);
    const a = Math.atan2(target.x - m.x, target.z - m.z) + spread;
    // Aim in 3D at the player's chest: shots climb to a player on high ground and dive at one below
    const h = Math.max(0.5, Math.hypot(target.x - m.x, target.z - m.z) - m.radius);
    const targetH = target.height ?? DEFAULT_BODY_HEIGHT;
    const pitch = Math.atan2(target.y + targetH * 0.6 - y, h);
    const speed = 16;
    const projectile: MonsterProjectileState = {
      id: `mproj_${this.nextProjectileId++}`,
      monsterId: m.id,
      tier: m.def.tier,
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
    };
    this.projectiles.push(projectile);
    events.push({ type: 'monsterProjectileSpawned', projectile });
  }

  private updateProjectiles(
    dt: number,
    _alivePlayers: readonly MonsterPlayerTarget[],
    events: MonsterSimEvent[],
  ): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      const move = p.speed * dt * (this.field?.shotScale(p.x, p.z) ?? 1);
      const [x0, z0] = [p.x, p.z];
      p.x += p.dx * move;
      p.y += p.dy * move;
      p.z += p.dz * move;
      p.left -= dt;
      if (this.field?.stopsShot(x0, z0, p.x, p.z, p.y, p.rawBase)) {
        this.projectiles.splice(i, 1);
        events.push({ type: 'monsterProjectileRemoved', projectileId: p.id, x: p.x, y: p.y, z: p.z, splash: p.splash, element: p.skill.element });
        continue;
      }

      // Check direct hit against alive players in deterministic ID order (pick nearest)
      const nearPlayers = this.alivePlayerGrid.queryRadius(p.x, p.z, Math.max(2.5, p.splash + 2.5), true);
      let directHit: MonsterPlayerTarget | null = null;
      let bestDist = Infinity;
      for (const target of nearPlayers) {
        const top = target.y + (target.height ?? DEFAULT_BODY_HEIGHT);
        const gapY = p.y < target.y ? target.y - p.y : p.y > top ? p.y - top : 0;
        const d3 = Math.hypot(Math.hypot(target.x - p.x, target.z - p.z), gapY);
        if (d3 < target.radius + 0.5 && d3 < bestDist) {
          bestDist = d3;
          directHit = target;
        }
      }

      // Terrain and mesh-landmark bodies stop a shot (no hitting a player through a floating platform)
      if (directHit || p.left <= 0 || isWorldSolid(p.x, p.y, p.z, this.seed)) {
        const fromX = p.x - p.dx;
        const fromZ = p.z - p.dz;
        for (const target of nearPlayers) {
          const top = target.y + (target.height ?? DEFAULT_BODY_HEIGHT);
          const gapY = p.y < target.y ? target.y - p.y : p.y > top ? p.y - top : 0;
          const inSplash = p.splash > 0 && Math.hypot(Math.hypot(target.x - p.x, target.z - p.z), gapY) <= p.splash + target.radius;
          if (target === directHit || inSplash) {
            this.hitPlayerFromProjectile(p, target, fromX, fromZ, events);
          }
        }
        if (p.splash > 0) {
          events.push({
            type: 'monsterSlashFx',
            x: p.x,
            y: p.y,
            z: p.z,
            yaw: 0,
            range: p.splash,
            arc: Math.PI * 2,
            element: p.skill.element,
          });
        }
        events.push({
          type: 'monsterProjectileRemoved',
          projectileId: p.id,
          x: p.x,
          y: p.y,
          z: p.z,
          splash: p.splash,
          element: p.skill.element,
        });
        this.projectiles.splice(i, 1);
      }
    }
  }

  private hitPlayerFromProjectile(
    p: MonsterProjectileState,
    target: MonsterPlayerTarget,
    fromX: number,
    fromZ: number,
    events: MonsterSimEvent[],
  ): void {
    if (!target.alive || target.invulnerable) return;
    const d = Math.hypot(target.x - fromX, target.z - fromZ) || 1;
    const hit = computeDamage({ base: p.rawBase, bonuses: [p.buffDamage], targetDef: target.defense, reduction: target.reduction });
    if (!hit.blocked) {
      const dot = dotOf(p.skill.effect);
      if (dot && p.skill.effectSeconds > 0) {
        const rawHit = Math.max(p.rawBase * (1 + p.buffDamage), p.rawAtk);
        this.schedulePlayerDot(target.id, dot.name, Math.max(0, rawHit * dot.perSecond * 0.5), p.skill.effectSeconds, false);
      }
    }
    events.push({
      type: 'monsterHitPlayer',
      monsterId: p.monsterId,
      playerId: target.id,
      damage: hit.amount,
      isCrit: hit.isCrit,
      blocked: hit.blocked,
      dirX: (target.x - fromX) / d,
      dirZ: (target.z - fromZ) / d,
      knockback: Math.max(2, p.skill.knockback),
      reaction: reactionOf(p.skill.reaction),
      element: p.skill.element,
    });
  }

  private updateDots(
    dt: number,
    orderedPlayers: readonly MonsterPlayerTarget[],
    playerById: ReadonlyMap<string, MonsterPlayerTarget>,
    events: MonsterSimEvent[],
  ): void {
    // Clean up DoTs for players that are absent or dead
    for (const playerId of [...this.dots.keys()]) {
      const p = playerById.get(playerId);
      if (!p || !p.alive) this.dots.delete(playerId);
    }
    // Tick DoTs in deterministic player ID order
    for (const target of orderedPlayers) {
      if (!target.alive) continue;
      const map = this.dots.get(target.id);
      if (!map) continue;
      for (const [k, d] of map) {
        d.left -= dt;
        d.acc += dt;
        while (d.acc >= 0.5) {
          d.acc -= 0.5;
          const dmg = computeDamage({ base: d.perTick, targetDef: target.defense, isDot: true }).amount;
          events.push({ type: 'monsterDotPlayer', playerId: target.id, damage: dmg, label: d.label });
        }
        if (d.left <= 0) map.delete(k);
      }
      if (map.size === 0) this.dots.delete(target.id);
    }
  }

  // --------------------------------------------------------------------------- movement

  private face(m: MonsterState, dx: number, dz: number, dt: number, rate: number): void {
    let diff = Math.atan2(dx, dz) - m.yaw;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    m.yaw += diff * Math.min(1, dt * rate);
  }

  private walkToward(m: MonsterState, ux: number, uz: number, speed: number, dt: number, turn = true): void {
    if (turn) this.face(m, ux, uz, dt, 6);
    if (m.status.rootLeft > 0) return;
    const [x0, z0] = [m.x, m.z];
    this.moveBy(m, ux * speed * dt, uz * speed * dt);
    m.stuckTime = Math.hypot(m.x - x0, m.z - z0) < speed * dt * 0.25 ? m.stuckTime + dt : 0;
    m.moveSpeed = speed;
  }

  private moveBy(m: MonsterState, dx: number, dz: number): void {
    const nx = m.x + dx;
    const nz = m.z + dz;
    if (this.field?.stopsWalk(m.x, m.z, nx, nz, m.y)) return;
    if (!this.groundOk(m.def, nx, nz)) return; // land monsters stay out of deep water, sea monsters stay in it
    if (getHubMask(nx, nz) > 0.05 && getHubMask(m.x, m.z) <= 0.05) return; // do not walk into Hub City
    if (isInTown(nx, nz) && !isInTown(m.x, m.z)) return; // nor into a town
    if (isInSafeStructure(nx, nz) && !isInSafeStructure(m.x, m.z)) return; // nor into a camp
    const cave = caveAt(nx, nz);
    if (cave?.room.safe && !caveAt(m.x, m.z)?.room.safe) return; // nor into the trading post of the maze
    if (m.arena && !inArena(m.arena, nx, nz)) return; // a boss stays in its room
    m.x = nx;
    m.z = nz;
    if ((m.radius < 2 || cave) && this.colliders) {
      const p = { x: m.x, y: m.y, z: m.z };
      this.colliders.resolveHorizontal(p, Math.min(m.radius, 2), Math.min(4, m.height));
      m.x = p.x;
      m.z = p.z;
    }
  }

  /** Where a sea monster swims when nothing draws it down. */
  private seaTop(m: MonsterState): number {
    return getWaterSurfaceHeight(m.x, m.z) - Math.min(1.5, m.height * 0.2);
  }

  /** Sea monsters come down (or up) to the swimmer they hunt. */
  private chaseDepth(m: MonsterState, dt: number, playerById: ReadonlyMap<string, MonsterPlayerTarget>): void {
    const t = m.aggro && m.targetPlayerId ? playerById.get(m.targetPlayerId) : undefined;
    if (!t) return;
    const want = Math.max(0, this.seaTop(m) - t.y);
    const step = this.speedOf(m) * 0.7 * dt;
    m.dive += Math.max(-step, Math.min(step, want - m.dive));
    m.syncedGroundX = Number.NaN;
  }

  private syncY(m: MonsterState): void {
    if (m.x === m.syncedGroundX && m.z === m.syncedGroundZ) return;
    m.syncedGroundX = m.x;
    m.syncedGroundZ = m.z;
    m.y = m.aquatic
      ? Math.max(this.seaTop(m) - m.dive, Math.min(this.seaTop(m), getWalkableSurfaceHeight(m.x, m.z, this.seed) + 0.3))
      : getWalkableSurfaceHeight(m.x, m.z, this.seed);
  }

  // --------------------------------------------------------------------------- deterministic state hash

  /** FNV-1a 32-bit hash over all monsters, projectiles, player DoTs, and RNG state. */
  stateHash(): number {
    let h = 2166136261;
    const mixStr = (s: string) => {
      for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
      h ^= 124; // '|'
      h = Math.imul(h, 16777619);
    };
    const mixNum = (n: number) => {
      const q = Math.round((Number.isFinite(n) ? n : 0) * 1e6);
      mixStr(String(q));
    };

    mixNum(this.rngState);
    mixNum(this.spawnTimer);
    mixNum(this.spawnStartCursor);
    mixNum(this.packCounter);
    mixNum(this.nextId);
    mixNum(this.nextProjectileId);
    mixNum(this.monsters.length);
    for (const d of this.dens) {
      mixStr(d.monsterId ?? '');
      mixNum(Math.max(0, d.readyAt - this.clock));
    }
    this.arenas.forEach((a, i) => {
      mixNum(this.isSealed(i) ? 1 : 0);
      mixNum(a.fightTime);
      mixNum(a.emptyTime);
    });
    for (const c of this.chests) {
      mixStr(c.id);
      mixNum(c.left);
      mixNum(c.claimed.size);
    }

    for (const m of this.monsters) {
      mixStr(m.id);
      mixStr(m.def.id);
      mixNum(m.level);
      mixNum(m.x);
      mixNum(m.y);
      mixNum(m.z);
      mixNum(m.yaw);
      mixNum(m.vx);
      mixNum(m.vz);
      mixNum(m.vitals.hp);
      mixNum(m.vitals.maxHp);
      mixStr(m.aiState);
      mixNum(m.stateTime);
      mixNum(m.stateDuration);
      mixNum(m.aggro ? 1 : 0);
      mixStr(m.targetPlayerId ?? '');
      mixNum(m.buffDamage);
      mixNum(m.buffSpeed);
      mixNum(m.buffLeft);
      mixNum(m.invulnLeft);
      mixNum(m.revived ? 1 : 0);
      mixNum(m.deadTime);
      mixStr(m.skill?.id ?? '');
      mixNum(m.aimX);
      mixNum(m.aimZ);
      mixNum(m.hitDone ? 1 : 0);
      mixNum(m.phase);
      mixNum(m.stuckTime);
      mixNum(m.detourLeft);
      for (const p of m.aimPoints) mixNum(p.x + p.z);
      for (const v of Object.values(m.status)) mixNum(v);
      const cdKeys = [...m.cooldowns.keys()].sort();
      for (const k of cdKeys) {
        mixStr(k);
        mixNum(m.cooldowns.get(k) ?? 0);
      }
    }

    mixNum(this.projectiles.length);
    for (const p of this.projectiles) {
      mixStr(p.id);
      mixNum(p.x);
      mixNum(p.y);
      mixNum(p.z);
      mixNum(p.dx);
      mixNum(p.dy);
      mixNum(p.dz);
      mixNum(p.left);
      mixNum(p.rawBase);
      mixNum(p.splash);
    }

    const dotPlayerIds = [...this.dots.keys()].sort();
    mixNum(dotPlayerIds.length);
    for (const pid of dotPlayerIds) {
      mixStr(pid);
      const map = this.dots.get(pid)!;
      const names = [...map.keys()].sort();
      for (const name of names) {
        const d = map.get(name)!;
        mixStr(name);
        mixNum(d.perTick);
        mixNum(d.left);
        mixNum(d.acc);
      }
    }

    return h >>> 0;
  }
}
