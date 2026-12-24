/**
 * Authoritative player simulation (`PlayerSim`) and per-tick input frame (`InputFrame`).
 * Pure TypeScript in `packages/shared/src` — zero Three.js, zero DOM, zero `Math.random` (seeded RNG).
 *
 * Owns all gameplay state previously held by `PlayerController`: vitals, stamina, dodge, stagger,
 * 3-hit basic combo, knockback, death & respawn, multi-layer walking physics, level progression,
 * and `SpellCaster`. Advances in fixed time steps and returns `SimEvent[]` for the client to render.
 */
import { lookPitchFromCamera, MUZZLE_FORWARD, MUZZLE_HEIGHT, PROJECTILE_AIM, solveAim, type AimSolution } from './aiming.ts';
import {
  applyDamage,
  BASIC_COMBO,
  canAttackTarget,
  computeDamage,
  DEFAULT_PVP_ENABLED,
  findHits,
  MELEE_VERTICAL_REACH,
  PLAYER_COMBAT,
  verticalGap,
  type AttackDef,
  type AttackerId,
  type Damageable,
  type DamageableKind,
  type HitReaction,
  type PvpPolicy,
} from './combat.ts';
import {
  addExp,
  EMPTY_STAT_MODIFIERS,
  levelUpRestore,
  normalizePlayerProgress,
  scaleWeaponDamage,
  statsAtLevel,
  type LevelUpResult,
  type PlayerLevelStats,
  type PlayerProgress,
  type StatModifiers,
} from './leveling.ts';
import {
  applyPlayerStatus,
  applySupport,
  clearEffects,
  createPlayerEffects,
  effectSpeed,
  exportEffects,
  FORM_KINDS,
  formLookOf,
  restoreEffects,
  tickEffects,
  WEAPON_KINDS,
  type FormKind,
  type PlayerEffects,
} from './playerEffects.ts';
import { CATALOG_SPELL_RULES } from './spellCatalog.ts';
import { SeededRNG } from './rng.ts';
import {
  createLoadout,
  SPELL_BAR_CONFIG,
  SpellCaster,
  type CastEvent,
  type ManaContext,
  type SpellCasterStateSnapshot,
  type SpellRule,
  type SpellTier,
  type StatusKind,
} from './spells.ts';
import { getWalkableSurfaceHeight } from './terrainMath.ts';
import {
  carryOnMovingLandmark,
  moveHorizontal,
  stepVertical,
  supportHeight,
  supportSurface,
  type HorizontalResolver,
  type WalkerState,
} from './walkPhysics.ts';
import { TERRAIN_BOUNDS } from './worldGrid.ts';
import { SWIM, swimBy, swimFloor, waterOver } from './swim.ts';
import { atPearl, currentAt, GILLS_SECONDS, inBubbles } from './undersea.ts';
import { getWaterSurfaceHeight } from './worldWater.ts';

export const PLAYER_SIM_CONSTANTS = {
  walkSpeed: 4.2,
  runSpeed: 7.4,
  jumpSpeed: 7.2,
  radius: 0.4,
  height: 1.75,
  /** Base damage of the player's basic attack (stat-derived in the real game). (tạm) */
  baseWeaponAttack: 26,
} as const;

/** Per-tick player input snapshot consumed by `PlayerSim.step()`. Pure serializable data. */
export interface InputFrame {
  /** Camera-relative lateral input: -1 (A) .. +1 (D). */
  moveX: number;
  /** Camera-relative forward/back input: -1 (W) .. +1 (S). */
  moveZ: number;
  /** Sprint held (Shift). */
  sprint: boolean;
  /** Jump held (Space). */
  jump: boolean;
  /** Swimming down held (C). */
  dive?: boolean;
  /** Camera yaw (rad) used for camera-relative movement and aiming. */
  camYaw: number;
  /** Camera pitch (rad) used for 3D spell aiming. */
  camPitch: number;
  /** Edge-triggered: basic attack pressed this tick. */
  attackPressed?: boolean;
  /** Edge-triggered: basic attack released this tick. */
  attackReleased?: boolean;
  /** Edge-triggered: dodge pressed this tick. */
  dodgePressed?: boolean;
  /** Edge-triggered spell slot presses (0..N-1) this tick. */
  spellPresses?: readonly number[];
  /** Edge-triggered spell slot releases (0..N-1) this tick. */
  spellReleases?: readonly number[];
}

/** Returns a copy of `input` with all one-shot edge triggers stripped (for repeating held movement). */
export function stripEdgeInputs(input: InputFrame): InputFrame {
  return {
    moveX: input.moveX,
    moveZ: input.moveZ,
    sprint: input.sprint,
    jump: input.jump,
    dive: input.dive,
    camYaw: input.camYaw,
    camPitch: input.camPitch,
  };
}

/**
 * Merges one-shot edge triggers (`dodge`, `attack`, `spellPresses`, `spellReleases`) from an older
 * coalesced frame into `into` so burst/queue compaction never drops one-shot button presses.
 */
export function mergeEdgeInputs(from: InputFrame, into: InputFrame, maxSpellActions = 8): InputFrame {
  const mergeSlots = (a?: readonly number[], b?: readonly number[]): number[] | undefined => {
    if (!a?.length && !b?.length) return undefined;
    const out: number[] = [];
    if (a) for (const s of a) if (out.length < maxSpellActions && !out.includes(s)) out.push(s);
    if (b) for (const s of b) if (out.length < maxSpellActions && !out.includes(s)) out.push(s);
    return out;
  };
  return {
    ...into,
    attackPressed: Boolean(from.attackPressed || into.attackPressed) || undefined,
    attackReleased: Boolean(from.attackReleased || into.attackReleased) || undefined,
    dodgePressed: Boolean(from.dodgePressed || into.dodgePressed) || undefined,
    spellPresses: mergeSlots(from.spellPresses, into.spellPresses),
    spellReleases: mergeSlots(from.spellReleases, into.spellReleases),
  };
}

/**
 * Complete serializable `PlayerSim` state snapshot sent only to the owning player so the client
 * can restore and reconcile predicted inputs with bit-exact parity against the server.
 */
export interface PlayerSimStateSnapshot {
  readonly spawned: boolean;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly camYaw: number;
  readonly camPitch: number;
  readonly vy: number;
  readonly grounded: boolean;
  readonly swimming: boolean;
  /** Seconds of breath left. */
  readonly breath: number;
  readonly drowning: number;
  readonly ridingLandmarkId: string | null;
  readonly airVx: number;
  readonly airVz: number;
  readonly platformVx: number;
  readonly platformVy: number;
  readonly platformVz: number;
  readonly walkPhase: number;
  readonly walkAmount: number;
  readonly recoveryTime: number;
  readonly castAnim: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly stamina: number;
  readonly staminaDelay: number;
  readonly sinceHit: number;
  readonly stagger: number;
  readonly staggerDuration: number;
  readonly invuln: number;
  readonly dodgeTime: number;
  readonly dodgeDirX: number;
  readonly dodgeDirZ: number;
  readonly dodgeBack: boolean;
  readonly kx: number;
  readonly kz: number;
  readonly dead: boolean;
  readonly deathTimer: number;
  /** `PlayerEffects` as one array. */
  readonly effects: readonly number[];
  readonly attackIdx: number;
  readonly attackTime: number;
  readonly hitResolved: boolean;
  readonly comboTimer: number;
  readonly nextIdx: number;
  readonly queued: boolean;
  readonly attackPressed: boolean;
  readonly lastMoving: boolean;
  readonly lastSprinting: boolean;
  readonly level: number;
  readonly exp: number;
  readonly caster: SpellCasterStateSnapshot;
}

export type SimCombatTarget = Damageable;

/** Read-only world & combat queries injected into `PlayerSim.step()`. */
export interface PlayerSimEnv {
  readonly colliders: HorizontalResolver | null;
  readonly targets: readonly SimCombatTarget[];
  /** Optional spatial query returning targets within `radius` in canonical order (falls back to `targets`). */
  queryTargets?: (x: number, z: number, radius: number) => readonly SimCombatTarget[];
  /** Element multiplier for a target (defaults to 1). */
  elementMult?: (targetId: string, element: string) => number;
  /** Optional world-collider probe for 3D projectile aim lock-on. */
  colliderAt?: (x: number, y: number, z: number) => boolean;
  /** Which player-vs-player damage is allowed in the current context (default none). */
  readonly pvpEnabled?: PvpPolicy;
}

export interface SimAttackHit {
  attackerId: AttackerId;
  targetId: string;
  damage: number;
  isCrit: boolean;
  blocked: boolean;
  reaction: HitReaction;
  knockback: number;
  dirX: number;
  dirZ: number;
  isFinisher: boolean;
  attackIndex: number;
}

export type SimEvent =
  | {
      type: 'attackSlash';
      attackIndex: number;
      x: number;
      y: number;
      z: number;
      yaw: number;
      range: number;
      arc: number;
      reaction: HitReaction;
    }
  | { type: 'attackHit'; hit: SimAttackHit }
  | {
      type: 'spellEvent';
      event: CastEvent;
      x: number;
      y: number;
      z: number;
      yaw: number;
      pitch: number;
      aim: AimSolution | null;
    }
  | {
      type: 'playerHit';
      damage: number;
      dirX: number;
      dirZ: number;
      knockback: number;
      reaction: HitReaction;
      element?: string;
      killed: boolean;
      attackerId?: AttackerId;
      isCrit?: boolean;
    }
  | { type: 'playerBlocked'; dirX: number; dirZ: number; element?: string; attackerId?: AttackerId }
  | { type: 'playerDot'; damage: number; label: string; killed: boolean; attackerId?: AttackerId }
  /** Reached 0 HP to a non-lethal attacker (friendly duel): beaten, but neither dead nor dropping items. */
  | { type: 'playerDefeated'; attackerId?: AttackerId }
  | { type: 'playerDied'; x: number; y: number; z: number; killerId?: AttackerId }
  | { type: 'playerRespawned'; x: number; y: number; z: number; yaw: number }
  | { type: 'playerDodged'; dirX: number; dirZ: number; dodgeBack: boolean }
  /** Moved by a spell from one place to another (blink, return to an anchor). */
  | { type: 'playerBlinked'; x: number; y: number; z: number; toX: number; toY: number; toZ: number };

/** Who is hitting and under which rules. */
export interface IncomingHitSource {
  readonly attackerId?: AttackerId;
  readonly isCrit?: boolean;
  /** False in friendly duels: HP stops at 1 and `playerDefeated` is emitted instead of dying. */
  readonly lethal?: boolean;
  /** The attacker stood next to the player (sets off Phản Chấn). */
  readonly melee?: boolean;
}

export type SimAction =
  | 'idle'
  | 'walk'
  | 'run'
  | 'dodge'
  | 'attack'
  | 'cast'
  | 'flinch'
  | 'stagger'
  | 'death'
  | 'rise'
  | 'air'
  | 'swim';

export interface PlayerSimOptions {
  seed: number;
  /** Stable entity ID for this player (used as `Damageable.id` and `attackerId`). Defaults to `'player_1'`. */
  id?: string;
  initialProgress?: PlayerProgress;
  loadout?: readonly (string | null)[];
  manaContext?: ManaContext;
  /** Seed for deterministic combat RNG (crits); defaults to `seed ^ 0x51a7e123`. */
  combatRngSeed?: number;
}

/** The rule behind each form, for the numbers a form keeps using while it lasts. */
const FORM_RULES = new Map(Object.values(CATALOG_SPELL_RULES).flatMap((r) => (r.shift ? [[r.shift.kind as FormKind, r.shift] as const] : [])));
const FORM_LOOK_RANGE = 30;

export class PlayerSim implements Damageable {
  readonly id: string;
  readonly kind: DamageableKind = 'player';
  readonly effects: PlayerEffects = createPlayerEffects();
  readonly seed: number;
  readonly radius = PLAYER_SIM_CONSTANTS.radius;
  readonly height = PLAYER_SIM_CONSTANTS.height;
  readonly progress: PlayerProgress;
  /** External stat sources (stat tree & equipment) — currently zero until implemented. */
  readonly statSources: { tree: StatModifiers; equipment: StatModifiers } = {
    tree: { ...EMPTY_STAT_MODIFIERS },
    equipment: { ...EMPTY_STAT_MODIFIERS },
  };
  readonly vitals: { hp: number; maxHp: number } = { hp: 0, maxHp: 0 };
  readonly respawn = { x: 0, z: 7, yaw: Math.PI };
  readonly caster: SpellCaster;

  /** True when the player is spawned/active in the world (replaces client `visible`). */
  spawned = false;

  // Position & orientation
  x = 0;
  y = 0;
  z = 0;
  yaw = Math.PI;
  camYaw = 0;
  camPitch = 0.28;

  // Vertical & moving-platform physics
  vy = 0;
  grounded = true;
  ridingLandmarkId: string | null = null;
  airVx = 0;
  airVz = 0;
  platformVx = 0;
  platformVy = 0;
  platformVz = 0;

  // Locomotion phase & action timers (read by client presentation)
  walkPhase = 0;
  walkAmount = 0;
  recoveryTime = 0;
  castAnim = 0;

  // Survival / dodge / stagger / knockback / death
  stamina: number = PLAYER_COMBAT.maxStamina;
  staminaDelay = 0;
  sinceHit = 999;
  stagger = 0;
  staggerDuration = 0;
  invuln = 0;
  dodgeTime = 0;
  dodgeDirX = 0;
  dodgeDirZ = 0;
  dodgeBack = false;
  kx = 0;
  kz = 0;
  dead = false;
  deathTimer = 0;

  // Basic attack 3-hit combo state
  attackIdx = -1;
  attackTime = 0;
  hitResolved = false;
  comboTimer = 0;
  nextIdx = 0;
  queued = false;
  attackPressed = false;

  // Last tick's movement intent (for animation action reporting)
  lastMoving = false;
  lastSprinting = false;

  private aim: AimSolution | null = null;
  /** Floating in water too deep to stand in. */
  swimming = false;
  breath: number = SWIM.breath;
  /** Seconds since the last loss of HP for want of air. */
  private drowning = 0;
  private readonly flow = { x: 0, y: 0, z: 0 };
  private waterColliders: HorizontalResolver | null = null;
  private readonly rng: SeededRNG;

  constructor(opts: PlayerSimOptions) {
    this.id = opts.id ?? 'player_1';
    this.seed = opts.seed;
    this.rng = new SeededRNG(((opts.combatRngSeed ?? (opts.seed ^ 0x51a7e123)) >>> 0) || 1);
    this.progress = normalizePlayerProgress(opts.initialProgress ?? { level: 1, exp: 0 });
    const initialStats = this.levelStats;
    this.vitals.hp = this.vitals.maxHp = initialStats.maxHp;
    const loadout = opts.loadout ?? createLoadout(SPELL_BAR_CONFIG.defaultLoadout, SPELL_BAR_CONFIG.slotCount);
    this.caster = new SpellCaster(loadout, initialStats.maxMp, initialStats.cooldownReduction, opts.manaContext ?? 'world');
    this.caster.setCastSpeed(initialStats.castSpeed);
  }

  get levelStats(): PlayerLevelStats {
    return statsAtLevel(this.progress.level, this.statSources);
  }

  get alive(): boolean {
    return !this.dead;
  }

  get invulnerable(): boolean {
    return this.invuln > 0 || !this.spawned;
  }

  get defense(): number {
    return this.levelStats.def * (1 + (this.effects.defLeft > 0 ? this.effects.defPower : 0));
  }

  get form(): FormKind {
    return FORM_KINDS[this.effects.formKind] ?? 'none';
  }

  /** Factor on the distance at which monsters notice this player. */
  get detectMult(): number {
    return FORM_RULES.get(this.form)?.detect ?? 1;
  }

  get reduction(): number {
    return this.effects.damageCutLeft > 0 ? this.effects.damageCutPower : 0;
  }

  get status(): { readonly wetLeft: number } {
    return this.effects;
  }

  /** Level stats with the temporary bonuses of active spells. */
  get combatStats(): PlayerLevelStats & { fireBonus: number } {
    const e = this.effects;
    const s = this.levelStats;
    return {
      ...s,
      atk: s.atk * (1 + (e.atkLeft > 0 ? e.atkPower : 0)),
      attackSpeed: s.attackSpeed * (1 + (e.attackSpeedLeft > 0 ? e.attackSpeedPower : 0)),
      fireBonus: e.fireLeft > 0 ? e.firePower : 0,
    };
  }

  /** Spells can be swapped only out of combat. */
  get canChangeLoadout(): boolean {
    return this.alive && this.sinceHit >= PLAYER_COMBAT.outOfCombatDelay && this.caster.castingSlot < 0 && this.caster.context !== 'pvp';
  }

  get dodging(): boolean {
    return this.dodgeTime > 0;
  }

  get attacking(): boolean {
    return this.attackIdx >= 0;
  }

  get isStreaming(): boolean {
    return this.caster.activeSpell?.form === 'stream';
  }

  get lookPitch(): number {
    return lookPitchFromCamera(this.camPitch);
  }

  get currentLandmarkId(): string | null {
    return this.ridingLandmarkId;
  }

  /** Current chain step shown in the HUD (1..3), 0 when idle. */
  get comboStep(): number {
    if (this.attackIdx >= 0) return this.attackIdx + 1;
    return this.comboTimer > 0 ? this.nextIdx : 0;
  }

  /** Logical action state derived from simulation flags. */
  get currentAction(): SimAction {
    if (this.dead) return 'death';
    if (this.dodgeTime > 0) return 'dodge';
    if (this.stagger > 0) return 'stagger';
    if (this.attackIdx >= 0) return 'attack';
    if (this.recoveryTime > 0) return 'rise';
    if (this.caster.activeSpell || this.castAnim > 0) return 'cast';
    if (this.swimming) return 'swim';
    if (!this.grounded) return 'air';
    if (this.lastSprinting && this.lastMoving) return 'run';
    if (this.lastMoving) return 'walk';
    return 'idle';
  }

  // --------------------------------------------------------------------------- progression

  gainExperience(amount: number): LevelUpResult {
    const result = addExp(this.progress, amount);
    if (result.gainedLevels > 0) this.refreshLevelStats(levelUpRestore);
    return result;
  }

  setLevel(level: number): void {
    const next = normalizePlayerProgress({ level, exp: 0 });
    this.progress.level = next.level;
    this.progress.exp = 0;
    this.refreshLevelStats(false);
  }

  resetProgress(): void {
    this.progress.level = 1;
    this.progress.exp = 0;
    this.refreshLevelStats(false);
  }

  private refreshLevelStats(restoreVitals: boolean): void {
    const stats = this.levelStats;
    this.vitals.maxHp = Math.round(stats.maxHp * (1 + this.effects.formHealth));
    this.vitals.hp = restoreVitals ? this.vitals.maxHp : Math.min(this.vitals.hp, this.vitals.maxHp);
    this.caster.setMaxMana(stats.maxMp, restoreVitals);
    this.caster.setCooldownReduction(stats.cooldownReduction);
    this.caster.setCastSpeed(stats.castSpeed);
  }

  // --------------------------------------------------------------------------- shapeshifting

  private startForm(spell: SpellRule, tier: SpellTier, env: PlayerSimEnv): void {
    const s = spell.shift!;
    const e = this.effects;
    this.endForm();
    if (s.kind === 'disguise') e.formLook = this.pickLook(env) || e.formLook;
    e.formKind = FORM_KINDS.indexOf(s.kind);
    e.formTier = tier;
    e.formLeft = s.seconds[0] + s.seconds[1] * tier;
    e.formHaste = s.haste ? s.haste[0] + s.haste[1] * tier : 0;
    this.setFormHealth(s.maxHp ? s.maxHp[0] + s.maxHp[1] * tier : 0);
    this.cancelAttack();
  }

  endForm(): void {
    const e = this.effects;
    if (e.formKind === 0) return;
    e.formKind = e.formTier = e.formLeft = e.formHaste = 0;
    this.setFormHealth(0);
  }

  /** Changes max HP; the share of HP left stays the same, so a form neither heals nor hurts. */
  private setFormHealth(bonus: number): void {
    if (bonus === this.effects.formHealth) return;
    this.effects.formHealth = bonus;
    const share = this.vitals.hp / this.vitals.maxHp;
    this.vitals.maxHp = Math.round(this.levelStats.maxHp * (1 + bonus));
    this.vitals.hp = this.vitals.hp > 0 ? Math.min(this.vitals.maxHp, Math.max(1, this.vitals.maxHp * share)) : 0;
  }

  /** Look of the monster closest to the middle of the view; 0 when none is there. */
  private pickLook(env: PlayerSimEnv): number {
    const yaw = this.camYaw + Math.PI;
    const pool = env.queryTargets ? env.queryTargets(this.x, this.z, FORM_LOOK_RANGE) : env.targets;
    let look = 0;
    let best = 0.85;
    for (const t of pool) {
      if (t.kind !== 'monster' || !t.alive) continue;
      const seen = t as { readonly def?: { readonly id: string }; readonly defId?: string };
      const dx = t.x - this.x;
      const dz = t.z - this.z;
      const d = Math.hypot(dx, dz) || 1;
      const facing = (dx * Math.sin(yaw) + dz * Math.cos(yaw)) / d;
      const n = d <= FORM_LOOK_RANGE && facing > best ? formLookOf(seen.def?.id ?? seen.defId ?? '') : 0;
      if (n > 0) [best, look] = [facing, n];
    }
    return look;
  }

  /** The basic attack as the current form does it. */
  private formAttack(atk: AttackDef): AttackDef {
    const m = FORM_RULES.get(this.form)?.melee;
    return m ? { ...atk, range: atk.range * m.reach, arc: Math.max(atk.arc, m.arc), knockback: atk.knockback * m.knockback } : atk;
  }

  // --------------------------------------------------------------------------- spawn / despawn / landmarks

  spawnAt(x: number, z: number, yaw: number): void {
    const recovering = this.dead;
    this.x = x;
    this.y = getWalkableSurfaceHeight(x, z, this.seed);
    this.z = z;
    this.yaw = yaw;
    this.camYaw = yaw + Math.PI;
    this.vy = 0;
    this.grounded = true;
    this.ridingLandmarkId = null;
    this.airVx = this.airVz = 0;
    this.platformVx = this.platformVy = this.platformVz = 0;
    this.dead = false;
    if (recovering) this.recoveryTime = 0.9;
    this.dodgeTime = this.stagger = this.invuln = 0;
    this.kx = this.kz = 0;
    this.endForm();
    clearEffects(this.effects);
    this.breath = SWIM.breath;
    this.drowning = 0;
    // arriving over deep water: at the surface, not on the seabed
    this.swimming = waterOver(x, this.y, z) > SWIM.float;
    if (this.swimming) {
      this.y = getWaterSurfaceHeight(x, z) - SWIM.float;
      this.grounded = false;
    }
    this.spawned = true;
  }

  despawn(): void {
    this.caster.interrupt();
    this.spawned = false;
    this.attackIdx = -1;
    this.comboTimer = 0;
    this.recoveryTime = 0;
    this.airVx = this.airVz = 0;
    this.platformVx = this.platformVy = this.platformVz = 0;
  }

  snapToLayer(layerY: number): void {
    const surf = supportSurface(this.x, this.z, layerY, this.seed);
    this.y = surf.y;
    this.vy = 0;
    this.grounded = true;
    this.ridingLandmarkId = surf.landmarkId;
    this.airVx = this.airVz = 0;
    this.platformVx = this.platformVy = this.platformVz = 0;
  }

  carryOnMovingLandmarks(dt: number): number {
    if (!this.spawned || !this.grounded) return 0;
    if (!this.ridingLandmarkId) {
      this.platformVx = this.platformVy = this.platformVz = 0;
      return 0;
    }
    const w = this.walker();
    const dRot = carryOnMovingLandmark(w, dt);
    this.platformVx = w.platformVx ?? 0;
    this.platformVy = w.platformVy ?? 0;
    this.platformVz = w.platformVz ?? 0;
    if (w.x === this.x && w.y === this.y && w.z === this.z && dRot === 0) return 0;
    this.x = w.x;
    this.y = w.y;
    this.z = w.z;
    if (dRot !== 0) {
      this.yaw += dRot;
      this.camYaw += dRot;
      if (this.dodgeTime > 0) {
        const c = Math.cos(dRot);
        const s = Math.sin(dRot);
        const dx = this.dodgeDirX;
        const dz = this.dodgeDirZ;
        this.dodgeDirX = dx * c + dz * s;
        this.dodgeDirZ = -dx * s + dz * c;
      }
    }
    return dRot;
  }

  // --------------------------------------------------------------------------- aim helper

  solveCastAim(range: number, env: Pick<PlayerSimEnv, 'targets' | 'queryTargets' | 'colliderAt' | 'pvpEnabled'>): AimSolution {
    const yaw = this.camYaw + Math.PI;
    const pvpEnabled = env.pvpEnabled ?? DEFAULT_PVP_ENABLED;
    const pool = env.queryTargets ? env.queryTargets(this.x, this.z, range + MUZZLE_FORWARD + 8) : env.targets;
    const eligible = pool.filter((t) => canAttackTarget(this.id, this.kind, t, pvpEnabled));
    return solveAim(
      {
        x: this.x + Math.sin(yaw) * MUZZLE_FORWARD,
        y: this.y + MUZZLE_HEIGHT,
        z: this.z + Math.cos(yaw) * MUZZLE_FORWARD,
        yaw,
        pitch: this.lookPitch,
        range,
        ...PROJECTILE_AIM,
      },
      eligible,
      this.seed,
      env.colliderAt,
    );
  }

  /** Ground point an area spell lands on: the locked target's feet, else further away the higher the player looks. */
  solveGroundAim(range: number, env: PlayerSimEnv): AimSolution {
    const locked = this.solveCastAim(range, env);
    const { yaw } = locked;
    const flat = locked.target
      ? Math.min(range, Math.hypot(locked.target.x - this.x, locked.target.z - this.z))
      : range * Math.max(0.12, Math.min(1, 0.6 + this.lookPitch * 1.1));
    const dirX = Math.sin(yaw);
    const dirZ = Math.cos(yaw);
    let reach = flat;
    // Walls stop the spell; locked targets are already in sight.
    if (!locked.target && env.colliderAt) {
      for (let d = 0.6; d < flat; d += 0.6) {
        if (env.colliderAt(this.x + dirX * d, supportHeight(this.x + dirX * d, this.z + dirZ * d, this.y + 2, this.seed) + 1.2, this.z + dirZ * d)) {
          reach = Math.max(0, d - 0.8);
          break;
        }
      }
    }
    const pointX = this.x + dirX * reach;
    const pointZ = this.z + dirZ * reach;
    const pointY = supportHeight(pointX, pointZ, (locked.target?.y ?? this.y) + 2, this.seed);
    return { ...locked, dirX, dirY: 0, dirZ, pointX, pointY, pointZ };
  }

  private aimFor(spell: SpellRule, env: PlayerSimEnv): AimSolution | null {
    if (spell.projectile) return this.solveCastAim(spell.projectile.range, env);
    if (spell.area?.at === 'aim') return this.solveGroundAim(spell.area.range, env);
    return null;
  }

  // --------------------------------------------------------------------------- incoming damage

  /** Restores HP (less while healing is cut). Returns the HP really gained. */
  heal(amount: number): number {
    if (this.dead || !(amount > 0)) return 0;
    const cut = this.effects.healCutLeft > 0 ? this.effects.healCutPower : 0;
    const before = this.vitals.hp;
    this.vitals.hp = Math.min(this.vitals.maxHp, before + amount * (1 - cut));
    return this.vitals.hp - before;
  }

  /** Receives a buff or heal spell. Returns the HP gained. */
  receiveSupport(spell: SpellRule, tier: SpellTier, atk: number, heal = true): number {
    if (this.dead) return 0;
    const amount = applySupport(this.effects, spell, tier, atk, this.vitals.maxHp, heal);
    if (heal && spell.support?.invuln) this.invuln = Math.max(this.invuln, spell.support.invuln);
    return this.heal(amount);
  }

  receiveStatus(kind: StatusKind, seconds: number, power: number): void {
    if (this.dead || this.invuln > 0 || this.effects.wardLeft > 0) return;
    const stun = applyPlayerStatus(this.effects, kind, seconds, power);
    if (stun <= this.stagger) return;
    this.stagger = this.staggerDuration = stun;
    this.cancelAttack();
    this.caster.interrupt();
  }

  /** Applies an incoming resolved hit to the player. Returns `{ landed, events }`. */
  receiveHit(
    damage: number,
    dirX: number,
    dirZ: number,
    knockback = 4,
    reaction: HitReaction = 'flinch',
    element?: string,
    blocked = false,
    source: IncomingHitSource = {},
  ): { landed: boolean; events: SimEvent[] } {
    if (this.dead || this.invuln > 0 || !this.spawned) return { landed: false, events: [] };
    const { attackerId, isCrit, lethal = true } = source;
    if (blocked) {
      return { landed: true, events: [{ type: 'playerBlocked', dirX, dirZ, element, attackerId }] };
    }
    const e = this.effects;
    if (e.wardLeft > 0) {
      this.heal(this.vitals.maxHp * 0.02);
      return { landed: true, events: [{ type: 'playerBlocked', dirX, dirZ, element, attackerId }] };
    }
    if (this.form === 'disguise') this.endForm();
    if (source.melee) this.caster.trigger('melee');
    if (e.shieldHp > 0) {
      const absorbed = Math.min(e.shieldHp, damage);
      e.shieldHp -= absorbed;
      damage -= absorbed;
      if (e.shieldHp <= 0) e.shieldLeft = 0;
      if (damage <= 0) {
        this.sinceHit = 0;
        return { landed: true, events: [{ type: 'playerBlocked', dirX, dirZ, element, attackerId }] };
      }
    }
    if (damage >= this.vitals.hp) {
      const saved = this.caster.trigger('lethal');
      if (saved?.support) {
        this.sinceHit = 0;
        // The heal itself comes with the spell on the next step.
        this.invuln = Math.max(this.invuln, saved.support.invuln ?? 1);
        this.vitals.hp = Math.max(1, this.vitals.hp);
        return { landed: true, events: [{ type: 'playerBlocked', dirX, dirZ, element, attackerId }] };
      }
    }
    const defeated = !lethal && damage >= this.vitals.hp;
    const r = applyDamage(this.vitals, defeated ? this.vitals.hp - 1 : damage);
    this.sinceHit = 0;
    const steady = e.steadyLeft > 0;
    if (steady || (e.ccImmuneLeft > 0 && reaction !== 'flinch')) {
      if (steady) knockback = 0;
      reaction = 'flinch';
    }
    if (!steady) this.stagger = this.staggerDuration = reaction === 'knockdown' ? 0.9 : reaction === 'stun' ? 0.6 : PLAYER_COMBAT.staggerSeconds;
    if (!steady) {
      this.kx = dirX * knockback;
      this.kz = dirZ * knockback;
      this.cancelAttack();
      this.caster.interrupt();
    }
    const events: SimEvent[] = [
      { type: 'playerHit', damage: r.damage, dirX, dirZ, knockback, reaction, element, killed: r.killed, attackerId, isCrit },
    ];
    if (defeated) events.push({ type: 'playerDefeated', attackerId });
    if (r.killed) this.die(events, attackerId);
    return { landed: true, events };
  }

  /** Applies an incoming DoT tick (already resolved with `isDot: true`). */
  receiveDot(damage: number, label: string, source: IncomingHitSource = {}): SimEvent[] {
    if (this.dead || !this.spawned || this.effects.wardLeft > 0) return [];
    const { attackerId, lethal = true } = source;
    const defeated = !lethal && damage >= this.vitals.hp;
    const r = applyDamage(this.vitals, defeated ? this.vitals.hp - 1 : damage);
    this.sinceHit = 0;
    const events: SimEvent[] = [{ type: 'playerDot', damage: r.damage, label, killed: r.killed, attackerId }];
    if (defeated) events.push({ type: 'playerDefeated', attackerId });
    if (r.killed) this.die(events, attackerId);
    return events;
  }

  private die(events: SimEvent[], killerId?: AttackerId): void {
    this.endForm();
    this.dead = true;
    this.deathTimer = PLAYER_COMBAT.respawnSeconds;
    events.push({ type: 'playerDied', x: this.x, y: this.y, z: this.z, killerId });
  }

  private cancelAttack(): void {
    this.attackIdx = -1;
    this.queued = false;
    this.comboTimer = 0;
  }

  // --------------------------------------------------------------------------- fixed-dt simulation step

  /**
   * Advances player simulation by one fixed step `dt` using `input` and `env`.
   * Pure deterministic step returning all `SimEvent`s emitted during this tick.
   */
  step(input: InputFrame, dt: number, env: PlayerSimEnv): SimEvent[] {
    if (!this.spawned) return [];
    const events: SimEvent[] = [];
    this.waterColliders = env.colliders;

    this.camYaw = input.camYaw;
    this.camPitch = input.camPitch;

    // --- process edge-triggered actions from InputFrame ---
    if (input.dodgePressed) {
      this.handleDodge(input.moveX, input.moveZ, events);
    }
    if (input.attackPressed) {
      this.handleAttackPress(env);
    }
    if (input.attackReleased) {
      this.attackPressed = false;
    }
    if (input.spellPresses) {
      for (const slot of input.spellPresses) this.handleSpellPress(slot, env, events);
    }
    if (input.spellReleases) {
      for (const slot of input.spellReleases) this.handleSpellRelease(slot, env);
    }

    // --- timers / regen ---
    this.sinceHit += dt;
    this.recoveryTime = Math.max(0, this.recoveryTime - dt);
    this.invuln = Math.max(0, this.invuln - dt);
    this.stagger = Math.max(0, this.stagger - dt);
    this.staminaDelay = Math.max(0, this.staminaDelay - dt);
    tickEffects(this.effects, dt);
    if (this.effects.formKind > 0 && this.effects.formLeft <= 0) this.endForm();
    if (this.effects.anchorTime > 0 && (this.effects.anchorTime -= dt) <= 0) this.returnToAnchor(events);

    this.updateWater(dt, events);
    const hasMoveInput = input.moveX !== 0 || input.moveZ !== 0;
    const sprinting = input.sprint && hasMoveInput;
    this.lastMoving = hasMoveInput;
    this.lastSprinting = sprinting;

    if (sprinting && !this.dead) {
      this.stamina = Math.max(0, this.stamina - 12 * dt);
      this.staminaDelay = PLAYER_COMBAT.staminaRegenDelay;
    } else if (this.staminaDelay <= 0) {
      this.stamina = Math.min(PLAYER_COMBAT.maxStamina, this.stamina + PLAYER_COMBAT.staminaRegen * dt);
    }
    if (!this.dead && this.sinceHit > PLAYER_COMBAT.outOfCombatDelay) {
      this.vitals.hp = Math.min(this.vitals.maxHp, this.vitals.hp + PLAYER_COMBAT.outOfCombatRegen * dt);
    }

    // --- spells: mana / cooldowns / chanting / hold ticks ---
    const curStats = this.combatStats;
    this.caster.setCooldownReduction(curStats.cooldownReduction);
    this.caster.setCastSpeed(curStats.castSpeed);
    if ((this.isStreaming || this.caster.isChanting) && !this.dead) {
      this.yaw = this.camYaw + Math.PI;
    }
    const held = this.caster.activeSpell;
    const beam = held?.stream?.aimed && !this.dead ? this.solveCastAim(held.stream.range, env) : null;
    if (beam) this.yaw = beam.yaw;
    this.castAnim = Math.max(0, this.castAnim - dt);
    for (const ev of this.caster.update(dt)) {
      events.push({
        type: 'spellEvent',
        event: ev,
        x: this.x,
        y: this.y,
        z: this.z,
        yaw: this.yaw,
        pitch: beam?.pitch ?? this.lookPitch,
        aim: this.aim,
      });
      if (ev.type === 'cast') {
        this.castAnim = 0.28;
        if (ev.spell.move && !this.dead) this.startMove(ev.spell, env, events);
        if (ev.spell.shift && !this.dead) this.startForm(ev.spell, ev.tier, env);
      }
      if ((ev.type === 'cast' || ev.type === 'holdStart') && this.form === 'disguise') {
        const s = ev.spell;
        if (s.damageMult > 0 || s.maxHpDamage || s.statuses || s.summon) this.endForm();
      }
    }
    this.aim = null;

    // --- knockback slide ---
    if (this.kx !== 0 || this.kz !== 0) {
      this.tryMove(this.kx * dt, this.kz * dt, env);
      const k = Math.exp(-8 * dt);
      this.kx *= k;
      this.kz *= k;
      if (Math.abs(this.kx) + Math.abs(this.kz) < 0.05) this.kx = this.kz = 0;
    }

    // --- dead / respawn ---
    if (this.dead) {
      this.deathTimer -= dt;
      if (this.deathTimer <= 0) {
        this.vitals.hp = this.vitals.maxHp;
        this.stamina = PLAYER_COMBAT.maxStamina;
        this.caster.refill();
        this.spawnAt(this.respawn.x, this.respawn.z, this.respawn.yaw);
        events.push({ type: 'playerRespawned', x: this.x, y: this.y, z: this.z, yaw: this.yaw });
      }
      return events;
    }

    // --- dash spell ---
    if (this.effects.dashTime > 0) {
      const t = Math.min(dt, this.effects.dashTime);
      this.effects.dashTime -= t;
      this.slide(this.effects.dashX * t, this.effects.dashZ * t, env);
      this.applyVerticalStep(dt, 0);
      this.walkAmount = 1;
      return events;
    }

    // --- dodge ---
    if (this.dodgeTime > 0) {
      this.dodgeTime = Math.max(0, this.dodgeTime - dt);
      const airDx = this.grounded ? 0 : this.airVx * dt;
      const airDz = this.grounded ? 0 : this.airVz * dt;
      this.tryMove(this.dodgeDirX * PLAYER_COMBAT.dodgeSpeed * dt + airDx, this.dodgeDirZ * PLAYER_COMBAT.dodgeSpeed * dt + airDz, env);
      this.applyVerticalStep(dt, 0);
      this.walkPhase += dt * 16;
      this.walkAmount = 1;
      return events;
    }

    // --- basic attack timeline ---
    let moveScale = 1;
    const castSpell = this.caster.activeSpell;
    if (castSpell) moveScale = Math.min(moveScale, castSpell.moveScale);
    if (this.attackIdx >= 0) {
      const atk = BASIC_COMBO[this.attackIdx];
      this.attackTime += dt * curStats.attackSpeed;
      moveScale = 0.25;
      if (!this.hitResolved && this.attackTime >= atk.hitTime) {
        this.hitResolved = true;
        this.resolveAttackHit(this.formAttack(atk), env, events);
      }
      const pvpEnabled = env.pvpEnabled ?? DEFAULT_PVP_ENABLED;
      const lungeTargets = env.queryTargets ? env.queryTargets(this.x, this.z, 1.15) : env.targets;
      if (
        this.attackTime < atk.hitTime &&
        !lungeTargets.some(
          (n) => canAttackTarget(this.id, this.kind, n, pvpEnabled) && Math.hypot(n.x - this.x, n.z - this.z) < 1.1,
        )
      ) {
        this.tryMove(Math.sin(this.yaw) * 2.2 * dt, Math.cos(this.yaw) * 2.2 * dt, env);
      }
      if (this.attackTime >= atk.duration) {
        const last = this.attackIdx >= BASIC_COMBO.length - 1;
        if (this.queued && !last) {
          this.startAttack(this.attackIdx + 1, env);
        } else {
          this.nextIdx = last ? 0 : this.attackIdx + 1;
          this.comboTimer = last ? 0 : atk.comboWindow;
          this.attackIdx = -1;
          this.queued = false;
        }
      }
    } else if (this.comboTimer > 0) {
      this.comboTimer = Math.max(0, this.comboTimer - dt);
    }

    // --- stagger ---
    if (this.stagger > 0) {
      if (!this.grounded && (this.airVx !== 0 || this.airVz !== 0)) {
        this.tryMove(this.airVx * dt, this.airVz * dt, env);
      }
      if (!this.grounded) this.applyVerticalStep(dt, 0);
      return events;
    }

    // --- horizontal movement (camera-relative) ---
    let moveDx = this.grounded ? 0 : this.airVx * dt;
    let moveDz = this.grounded ? 0 : this.airVz * dt;
    if (hasMoveInput) {
      let ix = input.moveX;
      let iz = input.moveZ;
      const len = Math.hypot(ix, iz);
      ix /= len;
      iz /= len;
      const sin = Math.sin(this.camYaw);
      const cos = Math.cos(this.camYaw);
      const wx = ix * cos + iz * sin;
      const wz = -ix * sin + iz * cos;
      const moveBonus = 1 + curStats.moveSpeedBonus;
      const speeds = this.swimming ? [SWIM.sprintSpeed * this.swimLevel(input), SWIM.speed * this.swimLevel(input)] : [PLAYER_SIM_CONSTANTS.runSpeed, PLAYER_SIM_CONSTANTS.walkSpeed];
      const fast = input.sprint && (!this.swimming || this.stamina > 0);
      const speed = (fast ? speeds[0] : speeds[1]) * moveScale * moveBonus * effectSpeed(this.effects);
      moveDx += wx * speed * dt;
      moveDz += wz * speed * dt;
      if (this.attackIdx < 0 && !this.isStreaming) {
        const desired = Math.atan2(wx, wz);
        let diff = desired - this.yaw;
        diff = Math.atan2(Math.sin(diff), Math.cos(diff));
        this.yaw += diff * Math.min(1, dt * 14);
      }
      this.walkPhase += dt * (input.sprint ? 12 : 8) * moveBonus;
    }
    if (moveDx !== 0 || moveDz !== 0) {
      this.tryMove(moveDx, moveDz, env);
    }
    if (this.swimming) this.swimVertical(input, dt, sprinting, moveScale * effectSpeed(this.effects));
    this.walkAmount += ((hasMoveInput && (this.grounded || this.swimming) ? 1 : 0) - this.walkAmount) * Math.min(1, dt * 10);

    // --- jump / gravity ---
    if (!this.swimming) this.applyVerticalStep(dt, input.jump && this.attackIdx < 0 && this.effects.rootLeft <= 0 && this.effects.stoneLeft <= 0
      ? PLAYER_SIM_CONSTANTS.jumpSpeed * (this.effects.jumpLeft > 0 ? Math.sqrt(1 + this.effects.hastePower) : 1)
      : 0);

    return events;
  }

  // --------------------------------------------------------------------------- action handlers

  /** Moves in short hops so a fast move cannot jump over a wall. */
  private slide(dx: number, dz: number, env: PlayerSimEnv): void {
    const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.35));
    for (let i = 0; i < n; i++) this.tryMove(dx / n, dz / n, env);
  }

  private startMove(spell: SpellRule, env: PlayerSimEnv, events: SimEvent[]): void {
    const m = spell.move!;
    const e = this.effects;
    if (m.kind === 'anchor') {
      [e.anchorTime, e.anchorX, e.anchorY, e.anchorZ] = [m.seconds ?? 6, this.x, this.y, this.z];
      return;
    }
    if (e.rootLeft > 0 || e.stoneLeft > 0) return;
    const dirX = -Math.sin(this.camYaw);
    const dirZ = -Math.cos(this.camYaw);
    this.yaw = Math.atan2(dirX, dirZ);
    this.cancelAttack();
    if (m.kind === 'dash') {
      [e.dashTime, e.dashX, e.dashZ] = [m.distance / m.speed, dirX * m.speed, dirZ * m.speed];
      return;
    }
    const from = { x: this.x, y: this.y, z: this.z };
    for (let d = 0; d < m.distance; d += 0.35) {
      this.tryMove(dirX * 0.35, dirZ * 0.35, env);
      if (this.grounded) this.applyVerticalStep(1 / 60, 0);
    }
    events.push({ type: 'playerBlinked', ...from, toX: this.x, toY: this.y, toZ: this.z });
  }

  private returnToAnchor(events: SimEvent[]): void {
    const e = this.effects;
    e.anchorTime = 0;
    if (this.dead) return;
    const from = { x: this.x, y: this.y, z: this.z };
    [this.x, this.y, this.z] = [e.anchorX, e.anchorY, e.anchorZ];
    this.vy = this.kx = this.kz = this.airVx = this.airVz = 0;
    this.grounded = false;
    this.ridingLandmarkId = null;
    events.push({ type: 'playerBlinked', ...from, toX: this.x, toY: this.y, toZ: this.z });
  }

  private handleDodge(moveX: number, moveZ: number, events: SimEvent[]): void {
    if (!this.spawned || this.dead || this.dodgeTime > 0 || this.stagger > 0) return;
    if (this.effects.rootLeft > 0 || this.effects.stoneLeft > 0) return;
    if (this.stamina < PLAYER_COMBAT.dodgeCost) return;
    this.stamina -= PLAYER_COMBAT.dodgeCost;
    this.staminaDelay = PLAYER_COMBAT.staminaRegenDelay;
    this.dodgeBack = moveX === 0 && moveZ === 0;
    if (this.dodgeBack) {
      this.dodgeDirX = -Math.sin(this.yaw);
      this.dodgeDirZ = -Math.cos(this.yaw);
    } else {
      const len = Math.hypot(moveX, moveZ);
      const ix = moveX / len;
      const iz = moveZ / len;
      const s = Math.sin(this.camYaw);
      const c = Math.cos(this.camYaw);
      this.dodgeDirX = ix * c + iz * s;
      this.dodgeDirZ = -ix * s + iz * c;
      this.yaw = Math.atan2(this.dodgeDirX, this.dodgeDirZ);
    }
    this.dodgeTime = PLAYER_COMBAT.dodgeDuration;
    this.invuln = PLAYER_COMBAT.dodgeInvuln;
    this.cancelAttack();
    this.caster.interrupt();
    events.push({ type: 'playerDodged', dirX: this.dodgeDirX, dirZ: this.dodgeDirZ, dodgeBack: this.dodgeBack });
  }

  private handleAttackPress(env: PlayerSimEnv): void {
    if (this.attackPressed || this.dead || this.stagger > 0 || this.dodgeTime > 0 || this.isStreaming || this.caster.isChanting) {
      return;
    }
    this.attackPressed = true;
    if (this.attackIdx < 0) {
      this.startAttack(this.comboTimer > 0 ? this.nextIdx : 0, env);
    } else {
      this.queued = true;
    }
  }

  private startAttack(idx: number, env: PlayerSimEnv): void {
    if (this.form === 'disguise') this.endForm();
    this.attackIdx = idx;
    this.attackTime = 0;
    this.hitResolved = false;
    this.queued = false;
    this.comboTimer = 0;

    // Soft aim assist: snap to the closest living target roughly in front of the camera.
    const camFwdX = -Math.sin(this.camYaw);
    const camFwdZ = -Math.cos(this.camYaw);
    const pvpEnabled = env.pvpEnabled ?? DEFAULT_PVP_ENABLED;
    const reach = 4.5 * (FORM_RULES.get(this.form)?.melee ? 1.5 : 1);
    const assistPool = env.queryTargets ? env.queryTargets(this.x, this.z, reach + 0.1) : env.targets;
    let best: SimCombatTarget | null = null;
    let bestScore = Infinity;
    for (const n of assistPool) {
      if (!canAttackTarget(this.id, this.kind, n, pvpEnabled)) continue;
      const dx = n.x - this.x;
      const dz = n.z - this.z;
      const d = Math.hypot(dx, dz);
      if (d > reach || d < 0.01) continue;
      if (verticalGap(this.y, this.height, n.y ?? 0, n.height ?? this.height) > MELEE_VERTICAL_REACH) continue;
      const cos = (dx * camFwdX + dz * camFwdZ) / d;
      if (cos < Math.cos(Math.PI * 0.45)) continue;
      if (d < bestScore) {
        bestScore = d;
        best = n;
      }
    }
    this.yaw = best ? Math.atan2(best.x - this.x, best.z - this.z) : Math.atan2(camFwdX, camFwdZ);
  }

  private resolveAttackHit(atk: AttackDef, env: PlayerSimEnv, events: SimEvent[]): void {
    const origin = { x: this.x, z: this.z, y: this.y, height: this.height };
    events.push({
      type: 'attackSlash',
      attackIndex: this.attackIdx,
      x: this.x,
      y: this.y + 1.0,
      z: this.z,
      yaw: this.yaw,
      range: atk.range,
      arc: atk.arc,
      reaction: atk.reaction,
    });

    const pStats = this.combatStats;
    const formMelee = FORM_RULES.get(this.form)?.melee;
    const base = formMelee
      ? pStats.atk * formMelee.mult * this.effects.formTier
      : scaleWeaponDamage(PLAYER_SIM_CONSTANTS.baseWeaponAttack, this.progress.level) * atk.damageMult * (this.effects.atkLeft > 0 ? 1 + this.effects.atkPower : 1);
    const isFinisher = this.attackIdx === BASIC_COMBO.length - 1;
    const pvpEnabled = env.pvpEnabled ?? DEFAULT_PVP_ENABLED;
    const hitPool = env.queryTargets ? env.queryTargets(this.x, this.z, atk.range + 8) : env.targets;
    const eligible = hitPool.filter((t) => canAttackTarget(this.id, this.kind, t, pvpEnabled));
    const hits = findHits(origin, this.yaw, atk, eligible);
    for (const t of hits) {
      const target = t as SimCombatTarget;
      const dx = target.x - origin.x;
      const dz = target.z - origin.z;
      const d = Math.hypot(dx, dz) || 1;
      const nx = dx / d;
      const nz = dz / d;
      const dmg = computeDamage({
        base,
        elementMult: env.elementMult ? env.elementMult(target.id, '') : 1,
        targetDef: target.defense,
        armorPenetration: pStats.armorPenetration,
        critChance: pStats.critChance,
        critDamage: pStats.critDamage,
        reduction: target.reduction,
        rand: () => this.rng.next(),
      });
      events.push({
        type: 'attackHit',
        hit: {
          attackerId: this.id,
          targetId: target.id,
          damage: dmg.amount,
          isCrit: dmg.isCrit,
          blocked: dmg.blocked,
          reaction: atk.reaction,
          knockback: atk.knockback,
          dirX: nx,
          dirZ: nz,
          isFinisher,
          attackIndex: this.attackIdx,
        },
      });
    }
    if (hits.length === 0) return;
    if (isFinisher) this.caster.trigger('finisher');
    this.weaponEffect(hits as SimCombatTarget[], env, events);
  }

  /** Extra magic damage of an enchanted weapon: on the targets hit, jumping to neighbours, or all around them. */
  private weaponEffect(hits: readonly SimCombatTarget[], env: PlayerSimEnv, events: SimEvent[]): void {
    const e = this.effects;
    if (e.weaponLeft <= 0) return;
    const kind = WEAPON_KINDS[e.weaponKind];
    const first = hits[0];
    const element = kind === 'chain' ? 'Loi' : 'pure';
    let targets = hits;
    if (kind !== 'single') {
      const reach = kind === 'chain' ? 6 : 2.5;
      const pvp = env.pvpEnabled ?? DEFAULT_PVP_ENABLED;
      targets = (env.queryTargets ? env.queryTargets(first.x, first.z, reach + 4) : env.targets).filter(
        (t) => canAttackTarget(this.id, this.kind, t, pvp) && Math.hypot(t.x - first.x, t.z - first.z) - t.radius <= reach && Math.abs(t.y - first.y) < 4,
      );
      if (kind === 'chain') targets = targets.filter((t) => t !== first).slice(0, 3);
    }
    const stats = this.combatStats;
    for (const t of targets) {
      const d = Math.hypot(t.x - this.x, t.z - this.z) || 1;
      const dmg = computeDamage({
        base: stats.atk * e.weaponMult,
        elementMult: env.elementMult ? env.elementMult(t.id, element) : 1,
        targetDef: t.defense,
        armorPenetration: stats.armorPenetration,
        reduction: t.reduction,
      });
      if (dmg.blocked) continue;
      events.push({
        type: 'attackHit',
        hit: { attackerId: this.id, targetId: t.id, damage: dmg.amount, isCrit: false, blocked: false, reaction: 'flinch', knockback: 0, dirX: (t.x - this.x) / d, dirZ: (t.z - this.z) / d, isFinisher: false, attackIndex: this.attackIdx },
      });
    }
  }

  private handleSpellPress(slot: number, env: PlayerSimEnv, events: SimEvent[]): void {
    if (!this.spawned || this.dead || this.stagger > 0 || this.dodgeTime > 0) return;
    const stats = this.levelStats;
    this.caster.setCooldownReduction(stats.cooldownReduction);
    this.caster.setCastSpeed(stats.castSpeed);
    const spell = this.caster.slots[slot];
    if (this.form === 'scout') {
      // A beast cannot cast; its own spell pressed again turns it back.
      if (spell?.shift?.kind === 'scout') this.endForm();
      return;
    }
    if (spell && this.caster.check(slot) === 'ok') {
      const aim = spell.activation === 'instant' ? this.aimFor(spell, env) : null;
      if (aim) {
        this.aim = aim;
        this.yaw = aim.yaw;
      } else if (spell.form === 'stream' || spell.activation === 'cast' || spell.support?.target === 'ally') {
        this.yaw = this.camYaw + Math.PI;
      }
      if (spell.form !== 'utility') this.cancelAttack();
    } else if (spell?.move?.kind === 'anchor' && this.effects.anchorTime > 0) {
      this.returnToAnchor(events);
      return;
    }
    this.caster.press(slot);
  }

  private handleSpellRelease(slot: number, env: PlayerSimEnv): void {
    const chanting = this.caster.chantingSpell;
    if (chanting && this.caster.castingSlot === slot && this.caster.castReady) {
      this.aim = this.aimFor(chanting, env);
      if (this.aim) this.yaw = this.aim.yaw;
    }
    this.caster.release(slot);
  }

  // --------------------------------------------------------------------------- physics helpers

  private walker(): WalkerState {
    return {
      x: this.x,
      y: this.y,
      z: this.z,
      vy: this.vy,
      grounded: this.grounded,
      ridingLandmarkId: this.ridingLandmarkId,
      airVx: this.airVx,
      airVz: this.airVz,
      platformVx: this.platformVx,
      platformVy: this.platformVy,
      platformVz: this.platformVz,
    };
  }

  private applyVerticalStep(dt: number, jumpSpeed: number): void {
    if (this.swimming) return;
    const w = this.walker();
    stepVertical(w, dt, this.seed, this.height, jumpSpeed);
    this.y = w.y;
    this.vy = w.vy;
    this.grounded = w.grounded;
    this.ridingLandmarkId = w.ridingLandmarkId ?? null;
    this.airVx = w.airVx ?? 0;
    this.airVz = w.airVz ?? 0;
    this.platformVx = w.platformVx ?? 0;
    this.platformVy = w.platformVy ?? 0;
    this.platformVz = w.platformVz ?? 0;
  }

  private tryMove(dx: number, dz: number, env: PlayerSimEnv): void {
    const w = this.walker();
    if (this.swimming) {
      swimBy(w, dx, 0, dz, this.radius, this.height, this.seed, env.colliders, (x, z) => this.canStand(x, z));
      this.x = w.x;
      this.y = w.y;
      this.z = w.z;
      return;
    }
    moveHorizontal(w, dx, dz, this.radius, this.height, this.seed, env.colliders, (x, z) => this.canStand(x, z));
    this.x = w.x;
    this.z = w.z;
  }

  private canStand(x: number, z: number): boolean {
    const m = 40;
    if (x < TERRAIN_BOUNDS.minX + m || x > TERRAIN_BOUNDS.maxX - m) return false;
    if (z < TERRAIN_BOUNDS.minZ + m || z > TERRAIN_BOUNDS.maxZ - m) return false;
    return true;
  }

  // --------------------------------------------------------------------------- water

  /** Starts and ends swimming, and keeps track of breath. */
  private updateWater(dt: number, events: SimEvent[]): void {
    const over = waterOver(this.x, this.y, this.z);
    if (!this.swimming) {
      if (over > SWIM.float && !this.dead && getWaterSurfaceHeight(this.x, this.z) - swimFloor(this.x, this.z, this.y, this.seed) > SWIM.float) {
        this.swimming = true;
        this.grounded = false;
        this.ridingLandmarkId = null;
        this.vy *= 0.35;
        this.airVx = this.airVz = 0;
      }
    } else {
      const floor = swimFloor(this.x, this.z, this.y, this.seed);
      if (over <= 0 || (this.y <= floor + 0.05 && over < SWIM.stand)) {
        this.swimming = false;
        this.grounded = this.y <= floor + 0.05;
        this.vy = 0;
      }
    }
    if (over > 0.5) this.effects.wetLeft = Math.max(this.effects.wetLeft, 1.5);
    if (over > 0 && atPearl(this.x, this.y, this.z)) this.effects.gillsLeft = GILLS_SECONDS;
    if (this.dead) return;
    const submerged = over > SWIM.mouth;
    if (!submerged || this.effects.gillsLeft > 0 || inBubbles(this.x, this.y, this.z)) {
      this.breath = Math.min(SWIM.breath, this.breath + (SWIM.breath / SWIM.recover) * dt);
      this.drowning = 0;
      return;
    }
    this.breath = Math.max(0, this.breath - dt);
    if (this.breath > 0) return;
    this.drowning += dt;
    if (this.drowning < 1) return;
    this.drowning -= 1;
    events.push(...this.receiveDot(this.vitals.maxHp * SWIM.drownPerSecond, 'Ngạt nước'));
  }

  /** Looking up or down steers the swimmer; at the surface only a clear look down dives. */
  private swimPitch(): number {
    const pitch = Math.max(-1.35, Math.min(1.35, -(this.camPitch - 0.28) * 1.15));
    if (waterOver(this.x, this.y, this.z) < SWIM.float + 0.6) return pitch < -0.6 ? pitch : 0;
    return Math.abs(pitch) < 0.12 ? 0 : pitch;
  }

  /** Share of the swimming speed left for moving level. */
  private swimLevel(input: InputFrame): number {
    return input.moveZ !== 0 ? Math.max(0.35, Math.cos(this.swimPitch())) : 1;
  }

  private swimVertical(input: InputFrame, dt: number, sprinting: boolean, scale: number): void {
    let want = 0;
    if (input.jump) want += SWIM.riseSpeed;
    if (input.dive) want -= SWIM.riseSpeed;
    if (input.moveZ !== 0) want += -Math.sign(input.moveZ) * Math.sin(this.swimPitch()) * (sprinting && this.stamina > 0 ? SWIM.sprintSpeed : SWIM.speed);
    if (want === 0 && waterOver(this.x, this.y, this.z) < 4) want = SWIM.buoyancy;
    this.vy += (want * scale - this.vy) * Math.min(1, dt * 6);
    const flow = this.flow;
    currentAt(this.x, this.y + this.height / 2, this.z, flow);
    const w = this.walker();
    swimBy(w, flow.x * dt, (this.vy + flow.y) * dt, flow.z * dt, this.radius, this.height, this.seed, this.waterColliders, (x, z) => this.canStand(x, z));
    if (w.y === this.y) this.vy = 0;
    this.x = w.x;
    this.y = w.y;
    this.z = w.z;
  }

  // --------------------------------------------------------------------------- snapshot export / restore

  /** Exports full `PlayerSim` state for server-to-owner reconciliation snapshots. */
  exportState(): PlayerSimStateSnapshot {
    return {
      spawned: this.spawned,
      x: this.x,
      y: this.y,
      z: this.z,
      yaw: this.yaw,
      camYaw: this.camYaw,
      camPitch: this.camPitch,
      vy: this.vy,
      grounded: this.grounded,
      swimming: this.swimming,
      breath: this.breath,
      drowning: this.drowning,
      ridingLandmarkId: this.ridingLandmarkId,
      airVx: this.airVx,
      airVz: this.airVz,
      platformVx: this.platformVx,
      platformVy: this.platformVy,
      platformVz: this.platformVz,
      walkPhase: this.walkPhase,
      walkAmount: this.walkAmount,
      recoveryTime: this.recoveryTime,
      castAnim: this.castAnim,
      hp: this.vitals.hp,
      maxHp: this.vitals.maxHp,
      stamina: this.stamina,
      staminaDelay: this.staminaDelay,
      sinceHit: this.sinceHit,
      stagger: this.stagger,
      staggerDuration: this.staggerDuration,
      invuln: this.invuln,
      dodgeTime: this.dodgeTime,
      dodgeDirX: this.dodgeDirX,
      dodgeDirZ: this.dodgeDirZ,
      dodgeBack: this.dodgeBack,
      kx: this.kx,
      kz: this.kz,
      dead: this.dead,
      deathTimer: this.deathTimer,
      effects: exportEffects(this.effects),
      attackIdx: this.attackIdx,
      attackTime: this.attackTime,
      hitResolved: this.hitResolved,
      comboTimer: this.comboTimer,
      nextIdx: this.nextIdx,
      queued: this.queued,
      attackPressed: this.attackPressed,
      lastMoving: this.lastMoving,
      lastSprinting: this.lastSprinting,
      level: this.progress.level,
      exp: this.progress.exp,
      caster: this.caster.exportState(),
    };
  }

  /** Restores full `PlayerSim` state from an authoritative snapshot before replaying unacked inputs. */
  restoreState(s: PlayerSimStateSnapshot): void {
    const normalized = normalizePlayerProgress({ level: s.level, exp: s.exp });
    this.progress.level = normalized.level;
    this.progress.exp = normalized.exp;
    const stats = this.levelStats;
    this.caster.setCooldownReduction(stats.cooldownReduction);
    this.caster.setCastSpeed(stats.castSpeed);
    this.caster.restoreState(s.caster);

    this.spawned = s.spawned;
    this.x = s.x;
    this.y = s.y;
    this.z = s.z;
    this.yaw = s.yaw;
    this.camYaw = s.camYaw;
    this.camPitch = s.camPitch;
    this.vy = s.vy;
    this.grounded = s.grounded;
    this.swimming = s.swimming;
    this.breath = s.breath;
    this.drowning = s.drowning;
    this.ridingLandmarkId = s.ridingLandmarkId;
    this.airVx = s.airVx;
    this.airVz = s.airVz;
    this.platformVx = s.platformVx;
    this.platformVy = s.platformVy;
    this.platformVz = s.platformVz;
    this.walkPhase = s.walkPhase;
    this.walkAmount = s.walkAmount;
    this.recoveryTime = s.recoveryTime;
    this.castAnim = s.castAnim;
    this.vitals.maxHp = s.maxHp;
    this.vitals.hp = s.hp;
    this.stamina = s.stamina;
    this.staminaDelay = s.staminaDelay;
    this.sinceHit = s.sinceHit;
    this.stagger = s.stagger;
    this.staggerDuration = s.staggerDuration;
    this.invuln = s.invuln;
    this.dodgeTime = s.dodgeTime;
    this.dodgeDirX = s.dodgeDirX;
    this.dodgeDirZ = s.dodgeDirZ;
    this.dodgeBack = s.dodgeBack;
    this.kx = s.kx;
    this.kz = s.kz;
    this.dead = s.dead;
    this.deathTimer = s.deathTimer;
    restoreEffects(this.effects, s.effects);
    this.attackIdx = s.attackIdx;
    this.attackTime = s.attackTime;
    this.hitResolved = s.hitResolved;
    this.comboTimer = s.comboTimer;
    this.nextIdx = s.nextIdx;
    this.queued = s.queued;
    this.attackPressed = s.attackPressed;
    this.lastMoving = s.lastMoving;
    this.lastSprinting = s.lastSprinting;
    this.aim = null;
  }

  // --------------------------------------------------------------------------- deterministic state hash

  /** FNV-1a 32-bit hash over the complete simulation state (used for replay determinism tests). */
  stateHash(): number {
    let h = 2166136261;
    const mixStr = (s: string) => {
      for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
    };
    const mixNum = (n: number) => {
      // Quantize at 1e-6 to avoid signed -0 noise while catching any real divergence.
      const q = Math.round((Number.isFinite(n) ? n : 0) * 1e6);
      mixStr(String(q));
      mixStr('|');
    };
    mixNum(this.spawned ? 1 : 0);
    mixNum(this.x);
    mixNum(this.y);
    mixNum(this.z);
    mixNum(this.yaw);
    mixNum(this.camYaw);
    mixNum(this.camPitch);
    mixNum(this.vy);
    mixNum(this.grounded ? 1 : 0);
    mixNum(this.swimming ? 1 : 0);
    mixNum(this.breath);
    mixStr(this.ridingLandmarkId ?? '');
    mixStr('|');
    mixNum(this.vitals.hp);
    mixNum(this.vitals.maxHp);
    mixNum(this.stamina);
    mixNum(this.staminaDelay);
    mixNum(this.sinceHit);
    mixNum(this.stagger);
    mixNum(this.invuln);
    mixNum(this.dodgeTime);
    mixNum(this.dodgeDirX);
    mixNum(this.dodgeDirZ);
    mixNum(this.kx);
    mixNum(this.kz);
    mixNum(this.dead ? 1 : 0);
    mixNum(this.deathTimer);
    mixNum(this.recoveryTime);
    mixNum(this.attackIdx);
    mixNum(this.attackTime);
    mixNum(this.hitResolved ? 1 : 0);
    mixNum(this.comboTimer);
    mixNum(this.nextIdx);
    mixNum(this.queued ? 1 : 0);
    mixNum(this.progress.level);
    mixNum(this.progress.exp);
    mixNum(this.caster.mana);
    mixNum(this.caster.castingSlot);
    mixNum(this.caster.castProgress);
    for (const v of exportEffects(this.effects)) mixNum(v);
    for (let i = 0; i < this.caster.slots.length; i++) mixNum(this.caster.cooldownLeft(i));
    return h >>> 0;
  }
}
