/**
 * Authoritative spell simulation (`SpellSim`) in `packages/shared/src`.
 * Pure TypeScript — zero Three.js, zero DOM, zero `Math.random` (seeded mulberry32 RNG).
 *
 * Owns active spell projectiles, splash explosions, stream cone ticks, burn / bleed DoTs, ground areas,
 * walls and summoned minions for any number of simultaneous casters. Uses `Damageable` + `attackerId`, enforces flat-DEF blocked
 * hit rules, and respects `pvpEnabled` (off by default). Emits `SpellSimEvent[]` for the host
 * (`WorldSim` or client `SpellSystem`) to apply damage and render visual effects.
 */
import { MUZZLE_FORWARD, MUZZLE_HEIGHT, type AimSolution } from './aiming.ts';
import {
  canAttackTarget,
  computeDamage,
  DEFAULT_PVP_ENABLED,
  findHits,
  type AttackerId,
  type CombatTarget,
  type Damageable,
  type HitReaction,
  type PvpPolicy,
  type Vitals,
} from './combat.ts';
import { BASE_COMBAT_STATS, type PlayerLevelStats } from './leveling.ts';
import {
  computeSpellDamage,
  distanceToBody,
  SPELL_POWER,
  stepProjectile,
  targetsInRadius,
  type AreaPhase,
  type BurnDef,
  type CastEvent,
  type ProjectileState,
  type SpellRule,
  type SpellTier,
  type StatusDef,
  type StatusKind,
} from './spells.ts';
import { areaPulses, crossesWall, inArea, inLine, type SpellAreaState, type SpellWallState } from './spellAreas.ts';
import { isWorldSolid, segmentClear, supportHeight, type HorizontalResolver } from './walkPhysics.ts';

export const SPELL_SIM_CONSTANTS = {
  burnTickSeconds: 0.5,
  casterHeight: 1.75,
  /** Extra Lôi damage on wet targets. */
  wetLightningBonus: 0.25,
  /** Cap of max-HP damage, as a multiple of ATK. */
  maxHpDamageCap: 10,
  /** How far a minion looks for enemies, and strays from its master (m). */
  minionSight: 18,
  minionLeash: 30,
} as const;

const ELEMENTS = ['Hoa', 'Thuy', 'Loi', 'Phong', 'Tho'] as const;

export type SpellAttackerStats = Pick<PlayerLevelStats, 'atk' | 'armorPenetration' | 'critChance' | 'critDamage'> & {
  /** Extra Hỏa damage from allied spells. */
  readonly fireBonus?: number;
};

/** A player that can receive heals and buffs. */
export interface SpellAlly extends CombatTarget {
  readonly y: number;
  readonly vitals: Vitals;
}

export const DEFAULT_SPELL_ATTACKER_STATS: SpellAttackerStats = {
  atk: SPELL_POWER,
  armorPenetration: BASE_COMBAT_STATS.armorPenetration,
  critChance: BASE_COMBAT_STATS.critChance,
  critDamage: BASE_COMBAT_STATS.critDamage,
};

/** Per-cast spatial and combat stat snapshot supplied by a caster (`PlayerSim` or client). */
export interface SpellCastContext {
  readonly casterId: AttackerId;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  /** Look pitch (rad, positive = up): tilts free shots and the flame cone. */
  readonly pitch?: number;
  /** 3D aim solved at cast time (`@shared/aiming`); projectiles fly along it. */
  readonly aim?: AimSolution | null;
  readonly attackerStats: SpellAttackerStats;
}

/** Read-only world & target queries injected into `SpellSim` operations. */
export interface SpellSimEnv {
  readonly targets: readonly Damageable[];
  /** Optional spatial query returning targets within `radius` in canonical order (falls back to `targets`). */
  readonly queryTargets?: (x: number, z: number, radius: number) => readonly Damageable[];
  /** Optional O(1) target lookup by ID for burn DoTs (avoids building a full target Map per tick). */
  readonly getTargetById?: (id: string) => Damageable | undefined;
  /** Element multiplier for a target (defaults to 1). */
  readonly elementMult?: (targetId: string, element: string) => number;
  /** Optional building/wall collider probe at `(x, y, z)`. */
  readonly colliderAt?: (x: number, y: number, z: number) => boolean;
  /** Which player-vs-player spell hits are allowed (default none). */
  readonly pvpEnabled?: PvpPolicy;
  /** Living players `casterId` can help within `radius`, the caster included. */
  readonly allies?: (casterId: AttackerId, x: number, z: number, radius: number) => readonly SpellAlly[];
}

export interface SpellProjectileSimState {
  readonly id: string;
  readonly casterId: AttackerId;
  readonly spell: SpellRule;
  readonly tier: SpellTier;
  readonly attackerStats: SpellAttackerStats;
  readonly state: ProjectileState;
  /** Targets hit on this leg (piercing projectiles). */
  readonly hit?: Set<string>;
  /** Flying back to the caster. */
  returning?: boolean;
}

export interface SpellMinionState {
  readonly id: string;
  readonly casterId: AttackerId;
  readonly spell: SpellRule;
  readonly tier: SpellTier;
  readonly attackerStats: SpellAttackerStats;
  readonly reach: number;
  readonly index: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  left: number;
  cooldown: number;
}

export interface SpellBurnState {
  readonly targetId: string;
  attackerId: AttackerId;
  left: number;
  acc: number;
  dps: number;
}

export interface SpellCasterRuntime {
  streaming: SpellRule | null;
  pulseTimer: number;
  handFlame: boolean;
  readonly streamAcc: Map<string, number>;
}

export type SpellHitMode = 'projectile' | 'splash' | 'stream_pulse' | 'stream_tick' | 'burn' | 'bleed' | 'area' | 'area_tick' | 'minion';

/** Hits that neither stagger nor push. */
export const DOT_HIT_MODES: ReadonlySet<SpellHitMode> = new Set(['burn', 'bleed', 'stream_tick', 'area_tick']);

export type SpellSimEvent =
  | { type: 'spellCastFail'; casterId: AttackerId; reason: string; x: number; y: number; z: number }
  | { type: 'spellProjectileSpawned'; projectile: SpellProjectileSimState; casterYaw: number }
  | {
      type: 'spellProjectileImpact';
      projectileId: string;
      casterId: AttackerId;
      spell: SpellRule;
      x: number;
      y: number;
      z: number;
      dirX: number;
      dirY: number;
      dirZ: number;
      splashRadius: number;
      hitAny: boolean;
    }
  | {
      type: 'spellProjectileExpired';
      projectileId: string;
      casterId: AttackerId;
      spell: SpellRule;
      x: number;
      y: number;
      z: number;
    }
  | {
      type: 'spellHit';
      attackerId: AttackerId;
      targetId: string;
      spell: SpellRule | null;
      element: string;
      damage: number;
      isCrit: boolean;
      blocked: boolean;
      reaction: HitReaction;
      knockback: number;
      dirX: number;
      dirZ: number;
      mode: SpellHitMode;
      isBig: boolean;
    }
  | { type: 'spellBurnApplied'; targetId: string; attackerId: AttackerId; dps: number; seconds: number }
  | { type: 'spellStreamStart'; casterId: AttackerId; spell: SpellRule }
  | { type: 'spellStreamEnd'; casterId: AttackerId }
  | { type: 'spellStreamTextFlush'; casterId: AttackerId; targetId: string; totalDamage: number }
  | { type: 'spellHandFlame'; casterId: AttackerId; active: boolean }
  | { type: 'spellStatus'; attackerId: AttackerId; targetId: string; status: StatusKind; seconds: number; power: number }
  | { type: 'spellAreaSpawned'; area: SpellAreaState<SpellAttackerStats> }
  /** A burst of an area, or a trap going off (`phase` null). */
  | { type: 'spellAreaPulse'; area: SpellAreaState<SpellAttackerStats>; phase: AreaPhase | null; x: number; y: number; z: number; radius: number }
  | { type: 'spellAreaEnded'; areaId: string; casterId: AttackerId; spell: SpellRule; x: number; y: number; z: number }
  | { type: 'spellWallRaised'; wall: SpellWallState }
  | { type: 'spellWallFell'; wall: SpellWallState }
  /** Buffs, heals and cleansing for one player; the host applies them. */
  | { type: 'spellSupport'; casterId: AttackerId; targetId: string; spell: SpellRule; tier: SpellTier; atk: number; heal: boolean; healed: number }
  | { type: 'spellLifesteal'; casterId: AttackerId; amount: number }
  /** Blows monster shots out of a cone. */
  | { type: 'spellGust'; x: number; y: number; z: number; yaw: number; range: number; arc: number }
  | { type: 'spellMinionStrike'; minion: SpellMinionState; element: string; x: number; y: number; z: number; radius: number }
  | { type: 'spellMinionGone'; minion: SpellMinionState };

/** Pure collider probe usable by both `SpellSim` and `PlayerSim.solveCastAim`. */
export function makeSpellColliderProbe(
  colliders: HorizontalResolver | null,
): ((x: number, y: number, z: number) => boolean) | undefined {
  if (!colliders) return undefined;
  return (x: number, y: number, z: number): boolean => {
    const p = { x, y, z };
    colliders.resolveHorizontal(p, 0.12, 0.2);
    return Math.abs(p.x - x) + Math.abs(p.z - z) > 1e-4;
  };
}

interface StrikeSource {
  readonly casterId: AttackerId;
  readonly spell: SpellRule;
  readonly tier: SpellTier;
  readonly stats: SpellAttackerStats;
}

interface StrikeOptions {
  readonly mult: number;
  readonly dirX: number;
  readonly dirZ: number;
  readonly knockback: number;
  readonly reaction: HitReaction;
  readonly mode: SpellHitMode;
  /** Share of the target's DEF this hit has to beat. */
  readonly defShare?: number;
  readonly isBig?: boolean;
  readonly element?: string;
  readonly burn?: BurnDef;
  readonly bleed?: BurnDef;
  readonly statuses?: readonly StatusDef[];
}

/** Removes and returns the elements for which `pick` is true. */
function extract<T>(list: T[], pick: (item: T) => boolean): T[] {
  const out = list.filter(pick);
  for (const item of out) list.splice(list.indexOf(item), 1);
  return out;
}

const areaEnded = (a: SpellAreaState): SpellSimEvent => ({ type: 'spellAreaEnded', areaId: a.id, casterId: a.casterId, spell: a.spell, x: a.x, y: a.y, z: a.z });

const support = (src: StrikeSource, targetId: string, heal: boolean): SpellSimEvent => ({
  type: 'spellSupport', casterId: src.casterId, targetId, spell: src.spell, tier: src.tier, atk: src.stats.atk, heal, healed: 0,
});

function nearestTo(from: { readonly x: number; readonly y: number; readonly z: number }, targets: readonly Damageable[], range: number): Damageable | null {
  let best: Damageable | null = null;
  let bestD = range;
  for (const t of targets) {
    const d = Math.hypot(t.x - from.x, t.z - from.z);
    if (d >= bestD || Math.abs(t.y - from.y) > 6) continue;
    best = t;
    bestD = d;
  }
  return best;
}

export class SpellSim {
  readonly projectiles: SpellProjectileSimState[] = [];
  /** Active burning DoTs keyed by `targetId`. */
  readonly burning = new Map<string, SpellBurnState>();
  readonly bleeding = new Map<string, SpellBurnState>();
  readonly areas: SpellAreaState<SpellAttackerStats>[] = [];
  readonly walls: SpellWallState[] = [];
  readonly minions: SpellMinionState[] = [];
  /** Per-caster hold/stream/utility runtime state keyed by `casterId`. */
  readonly casters = new Map<AttackerId, SpellCasterRuntime>();
  /** World seed used for terrain & mesh-landmark solidity checks. */
  worldSeed: number;

  private nextProjectileId = 0;
  private nextObjectId = 0;
  private rngState: number;

  constructor(seed: number) {
    this.worldSeed = seed;
    this.rngState = (seed ^ 0x2f6e2b1) >>> 0;
  }

  private rand = (): number => {
    // mulberry32
    this.rngState = (this.rngState + 0x6d2b79f5) >>> 0;
    let t = this.rngState;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  private ensureCaster(casterId: AttackerId): SpellCasterRuntime {
    let rt = this.casters.get(casterId);
    if (!rt) {
      rt = { streaming: null, pulseTimer: 0, handFlame: false, streamAcc: new Map() };
      this.casters.set(casterId, rt);
    }
    return rt;
  }

  isStreaming(casterId: AttackerId): boolean {
    return (this.casters.get(casterId)?.streaming ?? null) !== null;
  }

  streamingSpell(casterId: AttackerId): SpellRule | null {
    return this.casters.get(casterId)?.streaming ?? null;
  }

  hasHandFlame(casterId: AttackerId): boolean {
    return this.casters.get(casterId)?.handFlame ?? false;
  }

  /** Clears burn & stream accumulators for a target that just died. */
  notifyTargetKilled(targetId: string): void {
    this.burning.delete(targetId);
    this.bleeding.delete(targetId);
    for (const rt of this.casters.values()) {
      rt.streamAcc.delete(targetId);
    }
  }

  /** Clears all in-flight projectiles, streams, and burns belonging to one caster (death / despawn). */
  clearCaster(casterId: AttackerId): SpellSimEvent[] {
    const events: SpellSimEvent[] = [];
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      if (p.casterId !== casterId) continue;
      events.push({
        type: 'spellProjectileExpired',
        projectileId: p.id,
        casterId: p.casterId,
        spell: p.spell,
        x: p.state.x,
        y: p.state.y ?? 0,
        z: p.state.z,
      });
      this.projectiles.splice(i, 1);
    }
    this.removeWhere(casterId, events);
    const rt = this.casters.get(casterId);
    if (rt) {
      if (rt.streaming) {
        rt.streaming = null;
        events.push({ type: 'spellStreamEnd', casterId });
      }
      if (rt.handFlame) {
        rt.handFlame = false;
        events.push({ type: 'spellHandFlame', casterId, active: false });
      }
      rt.pulseTimer = 0;
      rt.streamAcc.clear();
    }
    return events;
  }

  /** Removes the areas, walls and minions of one caster, or of everybody. */
  private removeWhere(casterId: AttackerId | null, events: SpellSimEvent[]): void {
    const mine = (o: { readonly casterId: AttackerId }) => casterId === null || o.casterId === casterId;
    for (const a of extract(this.areas, mine)) events.push(areaEnded(a));
    for (const wall of extract(this.walls, mine)) events.push({ type: 'spellWallFell', wall });
    for (const minion of extract(this.minions, mine)) events.push({ type: 'spellMinionGone', minion });
  }

  /** Clears every projectile, stream, and burn across all casters. */
  reset(): SpellSimEvent[] {
    const events: SpellSimEvent[] = [];
    for (const p of this.projectiles) {
      events.push({
        type: 'spellProjectileExpired',
        projectileId: p.id,
        casterId: p.casterId,
        spell: p.spell,
        x: p.state.x,
        y: p.state.y ?? 0,
        z: p.state.z,
      });
    }
    this.projectiles.length = 0;
    for (const [casterId, rt] of this.casters) {
      if (rt.streaming) events.push({ type: 'spellStreamEnd', casterId });
      if (rt.handFlame) events.push({ type: 'spellHandFlame', casterId, active: false });
    }
    this.casters.clear();
    this.burning.clear();
    this.bleeding.clear();
    this.removeWhere(null, events);
    return events;
  }

  // --------------------------------------------------------------------------- CastEvent ingestion

  handleCastEvent(ev: CastEvent, ctx: SpellCastContext, env: SpellSimEnv): SpellSimEvent[] {
    const events: SpellSimEvent[] = [];
    const rt = this.ensureCaster(ctx.casterId);

    switch (ev.type) {
      case 'cast':
        if (ev.spell.projectile) {
          const { count = 1, spread = 0 } = ev.spell.projectile;
          for (let i = 0; i < count; i++) this.spawnProjectile(ev.spell, ev.tier, ctx, events, (i - (count - 1) / 2) * spread);
        }
        if (ev.spell.area) this.spawnArea(ev.spell, ev.tier, ctx, events);
        // An area with a `support` of its own hands it out pulse by pulse.
        if (ev.spell.support && !ev.spell.area?.phases.some((p) => p.support)) this.castSupport(ev.spell, ev.tier, ctx, env, events);
        if (ev.spell.summon) this.summon(ev.spell, ev.tier, ctx, events);
        if (ev.spell.clearsShots && ev.spell.area) events.push({ type: 'spellGust', x: ctx.x, y: ctx.y, z: ctx.z, yaw: ctx.yaw, range: ev.spell.area.radius, arc: ev.spell.area.arc ?? Math.PI * 2 });
        break;
      case 'recast':
        for (const p of this.projectiles.filter((q) => q.casterId === ctx.casterId && q.spell.id === ev.spell.id)) {
          this.projectiles.splice(this.projectiles.indexOf(p), 1);
          this.detonate(p, env, events);
        }
        break;
      case 'holdStart':
        if (ev.spell.form === 'stream') {
          rt.streaming = ev.spell;
          rt.pulseTimer = 0;
          events.push({ type: 'spellStreamStart', casterId: ctx.casterId, spell: ev.spell });
        } else if (ev.spell.form === 'utility') {
          rt.handFlame = true;
          events.push({ type: 'spellHandFlame', casterId: ctx.casterId, active: true });
        }
        break;
      case 'holdTick':
        if (ev.spell.stream) this.streamTick(ev.spell, ev.tier, ctx, rt, env, events);
        break;
      case 'holdEnd':
        if (ev.spell.form === 'stream') {
          rt.streaming = null;
          this.flushStreamText(ctx.casterId, rt, events);
          events.push({ type: 'spellStreamEnd', casterId: ctx.casterId });
        } else if (ev.spell.form === 'utility') {
          rt.handFlame = false;
          events.push({ type: 'spellHandFlame', casterId: ctx.casterId, active: false });
        }
        break;
      case 'fail':
        events.push({
          type: 'spellCastFail',
          casterId: ctx.casterId,
          reason: ev.reason,
          x: ctx.x,
          y: ctx.y,
          z: ctx.z,
        });
        break;
    }

    return events;
  }

  // --------------------------------------------------------------------------- fixed-dt step

  step(dt: number, env: SpellSimEnv): SpellSimEvent[] {
    const events: SpellSimEvent[] = [];
    this.updateProjectiles(dt, env, events);
    this.updateAreas(dt, env, events);
    this.updateMinions(dt, env, events);
    for (const w of this.walls) w.left -= dt;
    for (const wall of extract(this.walls, (w) => w.left <= 0 || w.hp <= 0)) events.push({ type: 'spellWallFell', wall });
    this.updateDots(this.burning, 'burn', dt, env, events);
    this.updateDots(this.bleeding, 'bleed', dt, env, events);
    return events;
  }

  // --------------------------------------------------------------------------- projectiles

  private blockedAt(x: number, z: number, y: number, env: SpellSimEnv): boolean {
    return (env.colliderAt?.(x, y, z) ?? false) || isWorldSolid(x, y, z, this.worldSeed);
  }

  private lineBlocked(ctx: SpellCastContext, target: Damageable, env: SpellSimEnv): boolean {
    return !segmentClear(
      ctx.x,
      ctx.y + MUZZLE_HEIGHT,
      ctx.z,
      target.x,
      target.y + target.height * 0.6,
      target.z,
      this.worldSeed,
      env.colliderAt,
      0.8,
    );
  }

  private eligibleTargets(casterId: AttackerId, env: SpellSimEnv, x?: number, z?: number, radius?: number): Damageable[] {
    const pvp = env.pvpEnabled ?? DEFAULT_PVP_ENABLED;
    const pool =
      env.queryTargets && x !== undefined && z !== undefined && radius !== undefined
        ? env.queryTargets(x, z, radius)
        : env.targets;
    return pool.filter((t) => canAttackTarget(casterId, 'player', t, pvp));
  }

  private spawnProjectile(
    spell: SpellRule,
    tier: SpellTier,
    ctx: SpellCastContext,
    events: SpellSimEvent[],
    turn = 0,
  ): void {
    const def = spell.projectile!;
    const fx = Math.sin(ctx.yaw);
    const fz = Math.cos(ctx.yaw);
    const pitch = ctx.pitch ?? 0;
    const ax = ctx.aim ? ctx.aim.dirX : fx * Math.cos(pitch);
    const dirY = ctx.aim ? ctx.aim.dirY : Math.sin(pitch);
    const az = ctx.aim ? ctx.aim.dirZ : fz * Math.cos(pitch);
    const dirX = turn === 0 ? ax : ax * Math.cos(turn) + az * Math.sin(turn);
    const dirZ = turn === 0 ? az : az * Math.cos(turn) - ax * Math.sin(turn);
    const y = ctx.y + MUZZLE_HEIGHT;
    const state: ProjectileState = {
      x: ctx.x + fx * MUZZLE_FORWARD,
      y,
      z: ctx.z + fz * MUZZLE_FORWARD,
      dirX,
      dirY,
      dirZ,
      speed: def.speed,
      traveled: 0,
      range: def.range,
      radius: def.radius,
    };
    const projectile: SpellProjectileSimState = {
      id: `sproj_${this.nextProjectileId++}`,
      casterId: ctx.casterId,
      spell,
      tier,
      attackerStats: { ...ctx.attackerStats },
      state,
      ...(def.pierce || def.returns ? { hit: new Set<string>() } : {}),
    };
    this.projectiles.push(projectile);
    events.push({ type: 'spellProjectileSpawned', projectile, casterYaw: ctx.yaw });
  }

  private updateProjectiles(dt: number, env: SpellSimEnv, events: SpellSimEvent[]): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      const maxTravel = Math.min(p.state.speed * dt, p.state.range - p.state.traveled);
      const splashR = p.spell.projectile?.splashRadius ?? 0;
      const queryR = maxTravel + p.state.radius + splashR + 8;
      const targets = this.eligibleTargets(p.casterId, env, p.state.x, p.state.z, queryR);
      if (p.hit) {
        if (this.stepPiercing(p, dt, targets, env, events)) this.projectiles.splice(i, 1);
        continue;
      }
      const [x0, z0] = [p.state.x, p.state.z];
      const step = stepProjectile(p.state, dt, targets, (x, z, y) => this.blockedAt(x, z, y ?? 0, env) || this.enemyWall(p.casterId, x0, z0, x, z, y ?? 0));
      if (step.hit || step.blocked) {
        this.impact(p, step.hit as Damageable | null, targets, env, events);
        this.projectiles.splice(i, 1);
      } else if (step.expired) {
        events.push({
          type: 'spellProjectileExpired',
          projectileId: p.id,
          casterId: p.casterId,
          spell: p.spell,
          x: p.state.x,
          y: p.state.y ?? 0,
          z: p.state.z,
        });
        this.projectiles.splice(i, 1);
      }
    }
  }

  /** Flies through targets; returns true when it is gone. */
  private stepPiercing(p: SpellProjectileSimState, dt: number, targets: readonly Damageable[], env: SpellSimEnv, events: SpellSimEvent[]): boolean {
    const s = p.state;
    const hit = p.hit!;
    if (p.returning) {
      const home = env.getTargetById?.(p.casterId);
      if (!home) return this.expire(p, events);
      const dx = home.x - s.x;
      const dy = home.y + MUZZLE_HEIGHT - (s.y ?? 0);
      const dz = home.z - s.z;
      const d = Math.hypot(dx, dy, dz);
      if (d < 1 + s.speed * dt) return this.expire(p, events);
      [s.dirX, s.dirY, s.dirZ] = [dx / d, dy / d, dz / d];
    }
    const [x0, z0] = [s.x, s.z];
    const total = Math.min(s.speed * dt, p.returning ? Infinity : s.range - s.traveled);
    const n = Math.max(1, Math.ceil(total / 0.4));
    let blocked = false;
    for (let i = 0; i < n && !blocked; i++) {
      s.x += (s.dirX * total) / n;
      s.y = (s.y ?? 0) + ((s.dirY ?? 0) * total) / n;
      s.z += (s.dirZ * total) / n;
      s.traveled += total / n;
      for (const t of targets) {
        if (hit.has(t.id) || distanceToBody(s.x, s.y, s.z, t) > t.radius + s.radius) continue;
        hit.add(t.id);
        this.resolveProjectileTargetHit(p, t, 1, s.dirX, s.dirZ, 1, 'projectile', env, events);
      }
      // On the way back it slips over obstacles, so it always reaches the caster.
      blocked = !p.returning && (this.blockedAt(s.x, s.z, s.y, env) || this.enemyWall(p.casterId, x0, z0, s.x, s.z, s.y));
    }
    if (p.returning || (!blocked && s.traveled < s.range - 1e-6)) return false;
    if (!p.spell.projectile!.returns) return this.expire(p, events);
    p.returning = true;
    hit.clear();
    return false;
  }

  private expire(p: SpellProjectileSimState, events: SpellSimEvent[]): true {
    events.push({ type: 'spellProjectileExpired', projectileId: p.id, casterId: p.casterId, spell: p.spell, x: p.state.x, y: p.state.y ?? 0, z: p.state.z });
    return true;
  }

  /** Early explosion of a returning projectile. */
  private detonate(p: SpellProjectileSimState, env: SpellSimEnv, events: SpellSimEvent[]): void {
    const def = p.spell.projectile!.returns;
    if (!def) return;
    const { x, y = 0, z, dirX, dirZ } = p.state;
    const src = { casterId: p.casterId, spell: p.spell, tier: p.tier, stats: p.attackerStats };
    const hits = targetsInRadius(x, z, def.radius, this.eligibleTargets(p.casterId, env, x, z, def.radius + 8), y) as Damageable[];
    for (const t of hits) {
      const d = Math.hypot(t.x - x, t.z - z) || 1;
      this.strike(src, t, { mult: def.mult, dirX: (t.x - x) / d, dirZ: (t.z - z) / d, knockback: 3, reaction: 'flinch', mode: 'splash', isBig: true, statuses: [{ kind: 'stun', seconds: def.stun }] }, env, events);
    }
    events.push({ type: 'spellProjectileImpact', projectileId: p.id, casterId: p.casterId, spell: p.spell, x, y, z, dirX, dirY: 0, dirZ, splashRadius: def.radius, hitAny: hits.length > 0 });
  }

  private impact(
    p: SpellProjectileSimState,
    direct: Damageable | null,
    eligibleTargets: readonly Damageable[],
    env: SpellSimEnv,
    events: SpellSimEvent[],
  ): void {
    const { spell, state } = p;
    const def = spell.projectile!;
    // Pull impact point slightly back so it does not sit inside a wall.
    const ix = state.x - state.dirX * 0.15;
    const iy = (state.y ?? 0) - (state.dirY ?? 0) * 0.15;
    const iz = state.z - state.dirZ * 0.15;

    let hitAny = false;
    if (direct) {
      this.resolveProjectileTargetHit(p, direct, 1, state.dirX, state.dirZ, 1, 'projectile', env, events);
      hitAny = true;
    }
    if (def.splashRadius > 0) {
      for (const t of targetsInRadius(ix, iz, def.splashRadius, eligibleTargets, iy)) {
        if (t === direct) continue;
        const target = t as Damageable;
        let dx = target.x - ix;
        let dz = target.z - iz;
        const d = Math.hypot(dx, dz);
        if (d < 0.001) {
          dx = state.dirX;
          dz = state.dirZ;
        } else {
          dx /= d;
          dz /= d;
        }
        this.resolveProjectileTargetHit(p, target, def.splashMult, dx, dz, 0.6, 'splash', env, events);
        hitAny = true;
      }
    }

    events.push({
      type: 'spellProjectileImpact',
      projectileId: p.id,
      casterId: p.casterId,
      spell,
      x: ix,
      y: iy,
      z: iz,
      dirX: state.dirX,
      dirY: state.dirY ?? 0,
      dirZ: state.dirZ,
      splashRadius: def.splashRadius,
      hitAny,
    });
  }

  private resolveProjectileTargetHit(
    p: SpellProjectileSimState,
    target: Damageable,
    mult: number,
    dirX: number,
    dirZ: number,
    knockMult: number,
    mode: 'projectile' | 'splash',
    env: SpellSimEnv,
    events: SpellSimEvent[],
  ): void {
    const { spell, tier, attackerStats } = p;
    this.strike(
      { casterId: p.casterId, spell, tier, stats: attackerStats },
      target,
      { mult, dirX, dirZ, knockback: spell.knockback * knockMult, reaction: spell.reaction, mode, isBig: (spell.projectile?.splashRadius ?? 0) > 0, burn: spell.burn, bleed: spell.bleed, statuses: spell.statuses },
      env,
      events,
    );
  }

  private bonuses(element: string, stats: SpellAttackerStats, target: Damageable): number[] {
    const out: number[] = [];
    if (element === 'Loi' && (target.status?.wetLeft ?? 0) > 0) out.push(SPELL_SIM_CONSTANTS.wetLightningBonus);
    if (element === 'Hoa' && stats.fireBonus) out.push(stats.fireBonus);
    return out;
  }

  /** One hit of a spell on one target: damage, push, DoTs and statuses. Returns the damage dealt. */
  private strike(src: StrikeSource, target: Damageable, o: StrikeOptions, env: SpellSimEnv, events: SpellSimEvent[]): number {
    const { casterId, spell, tier, stats } = src;
    const element = o.element ?? spell.element;
    const hit = computeSpellDamage(spell, stats.atk, {
      tier,
      mult: o.mult,
      bonuses: this.bonuses(element, stats, target),
      elementMult: env.elementMult ? env.elementMult(target.id, element) : 1,
      // One pulse of many meets only its share of the armour, else every tick would be blocked.
      targetDef: target.defense * (o.defShare ?? 1),
      armorPenetration: Math.min(1, stats.armorPenetration + (spell.defPierce ?? 0)),
      critChance: stats.critChance,
      critDamage: stats.critDamage,
      reduction: target.reduction,
      rand: this.rand,
    });
    const extra = spell.maxHpDamage
      ? Math.min(target.vitals.maxHp * spell.maxHpDamage, stats.atk * SPELL_SIM_CONSTANTS.maxHpDamageCap) * (1 - target.reduction)
      : 0;
    const damage = hit.amount + extra;
    const blocked = hit.blocked && extra <= 0;
    events.push({
      type: 'spellHit',
      attackerId: casterId,
      targetId: target.id,
      spell,
      element,
      damage,
      isCrit: hit.isCrit,
      blocked,
      reaction: o.reaction,
      knockback: blocked ? 0 : o.knockback,
      dirX: o.dirX,
      dirZ: o.dirZ,
      mode: o.mode,
      isBig: o.isBig ?? false,
    });
    if (blocked) return 0;

    if (spell.detonateBurn) {
      const b = this.burning.get(target.id);
      if (b) {
        this.burning.delete(target.id);
        this.flatBlast(src, target, b.dps * b.left * spell.detonateBurn.mult, spell.detonateBurn.radius, env, events);
      }
    }
    // Skip DoTs and statuses on targets predicted to die from this hit (dead targets are also cleared next tick).
    if (target.vitals.hp - damage > 0) this.afflict(target, casterId, o.burn, o.bleed, o.statuses, events);
    return damage;
  }

  private afflict(target: Damageable, attackerId: AttackerId, burn: BurnDef | undefined, bleed: BurnDef | undefined, statuses: readonly StatusDef[] | undefined, events: SpellSimEvent[]): void {
    if (burn) this.ignite(target.id, attackerId, burn.dps, burn.seconds, events);
    if (bleed) this.applyDotState(this.bleeding, target.id, attackerId, bleed.dps, bleed.seconds);
    const wet = (target.status?.wetLeft ?? 0) > 0;
    for (const s of statuses ?? []) {
      events.push({ type: 'spellStatus', attackerId, targetId: target.id, status: s.kind, seconds: wet ? (s.wetSeconds ?? s.seconds) : s.seconds, power: s.power ?? 0 });
    }
  }

  /** Explosion of a fixed amount around a target. */
  private flatBlast(src: StrikeSource, center: Damageable, amount: number, radius: number, env: SpellSimEnv, events: SpellSimEvent[]): void {
    const cy = center.y + center.height * 0.5;
    for (const t of targetsInRadius(center.x, center.z, radius + center.radius, this.eligibleTargets(src.casterId, env, center.x, center.z, radius + center.radius + 8), cy) as Damageable[]) {
      const d = Math.hypot(t.x - center.x, t.z - center.z) || 1;
      const damage = computeDamage({ base: amount, elementMult: env.elementMult ? env.elementMult(t.id, 'Hoa') : 1, reduction: t.reduction, isDot: true }).amount;
      events.push({ type: 'spellHit', attackerId: src.casterId, targetId: t.id, spell: src.spell, element: 'Hoa', damage, isCrit: false, blocked: false, reaction: 'flinch', knockback: 2, dirX: (t.x - center.x) / d, dirZ: (t.z - center.z) / d, mode: 'splash', isBig: true });
    }
    events.push({ type: 'spellProjectileImpact', projectileId: '', casterId: src.casterId, spell: src.spell, x: center.x, y: cy, z: center.z, dirX: 0, dirY: 0, dirZ: 0, splashRadius: radius, hitAny: true });
  }

  // --------------------------------------------------------------------------- ground areas

  private spawnArea(spell: SpellRule, tier: SpellTier, ctx: SpellCastContext, events: SpellSimEvent[]): void {
    const def = spell.area!;
    const aim = def.at === 'aim' ? ctx.aim : null;
    const dirX = Math.sin(ctx.yaw);
    const dirZ = Math.cos(ctx.yaw);
    const ahead = def.at === 'aim' ? def.range * 0.5 : (def.offset ?? 0);
    const area: SpellAreaState<SpellAttackerStats> = {
      id: `sarea_${this.nextObjectId++}`,
      casterId: ctx.casterId,
      spell,
      tier,
      stats: { ...ctx.attackerStats },
      x: aim ? aim.pointX : ctx.x + dirX * ahead,
      y: aim ? aim.pointY : ctx.y,
      z: aim ? aim.pointZ : ctx.z + dirZ * ahead,
      dirX,
      dirZ,
      age: 0,
      armed: !def.trap,
      trapLeft: def.trap?.life ?? 0,
      pulses: areaPulses(def),
      next: 0,
      hit: new Set(),
      dwell: new Map(),
    };
    this.areas.push(area);
    events.push({ type: 'spellAreaSpawned', area });
  }

  private updateAreas(dt: number, env: SpellSimEnv, events: SpellSimEvent[]): void {
    for (const a of [...this.areas]) {
      const def = a.spell.area!;
      const near = (radius: number) => this.eligibleTargets(a.casterId, env, a.x, a.z, radius + 8);
      let done = false;
      if (!a.armed) {
        a.trapLeft -= dt;
        const trap = def.trap!;
        if (near(trap.radius).some((t) => inArea(def, a, trap.radius, t))) {
          a.armed = true;
          events.push({ type: 'spellAreaPulse', area: a, phase: null, x: a.x, y: a.y, z: a.z, radius: def.radius });
        } else done = a.trapLeft <= 0;
      } else if (def.shape === 'line') {
        const from = a.age * (def.speed ?? 1);
        a.age += dt;
        const to = Math.min(def.length ?? 0, a.age * (def.speed ?? 1));
        for (const t of near(to)) {
          if (a.hit.has(t.id) || !inLine(def, a, from, to, t)) continue;
          a.hit.add(t.id);
          this.strike(a, t, { mult: 1, dirX: a.dirX, dirZ: a.dirZ, knockback: a.spell.knockback, reaction: a.spell.reaction, mode: 'area', isBig: true, burn: a.spell.burn, bleed: a.spell.bleed, statuses: a.spell.statuses }, env, events);
        }
        done = to >= (def.length ?? 0);
      } else {
        a.age += dt;
        if (def.drift) {
          a.x += a.dirX * def.drift * dt;
          a.z += a.dirZ * def.drift * dt;
          a.y = supportHeight(a.x, a.z, a.y + 2, this.worldSeed);
        }
        while (a.next < a.pulses.length && a.age >= a.pulses[a.next].at) this.pulseArea(a, a.pulses[a.next++].phase, env, events);
        if (def.dwellStun || def.edgeStun) this.updateDwell(a, dt, near(def.radius), events);
        done = a.next >= a.pulses.length;
      }
      if (done) {
        this.areas.splice(this.areas.indexOf(a), 1);
        events.push(areaEnded(a));
      }
    }
  }

  private pulseArea(a: SpellAreaState<SpellAttackerStats>, phase: AreaPhase, env: SpellSimEnv, events: SpellSimEvent[]): void {
    const { spell } = a;
    const def = spell.area!;
    const radius = phase.radius ?? def.radius;
    if (def.track) {
      const t = nearestTo(a, this.eligibleTargets(a.casterId, env, a.x, a.z, def.track), def.track);
      if (t) [a.x, a.y, a.z] = [t.x, t.y, t.z];
    }
    if (phase.burst) events.push({ type: 'spellAreaPulse', area: a, phase, x: a.x, y: a.y, z: a.z, radius });
    if (phase.support && env.allies) {
      for (const ally of env.allies(a.casterId, a.x, a.z, radius + 2)) {
        if (inArea(def, a, radius, ally)) events.push(support(a, ally.id, !phase.noHeal));
      }
    }
    if (def.wall) {
      const wall: SpellWallState = {
        id: `swall_${this.nextObjectId++}`, casterId: a.casterId, spell, x: a.x, y: a.y, z: a.z, dirX: a.dirX, dirZ: a.dirZ,
        halfWidth: def.wall.width / 2, height: def.wall.height, left: def.wall.seconds, hp: def.wall.hp * a.tier,
      };
      this.walls.push(wall);
      events.push({ type: 'spellWallRaised', wall });
    }
    if (def.friendly) return;
    const mult = phase.mult;
    const burn = phase.burn ?? (phase.reaction ? spell.burn : undefined);
    const statuses = phase.statuses ?? (phase.reaction ? spell.statuses : undefined);
    if (mult <= 0 && !burn && !statuses) return;
    for (const t of this.eligibleTargets(a.casterId, env, a.x, a.z, radius + 8)) {
      if (!inArea(def, a, radius, t) || (def.once && a.hit.has(t.id))) continue;
      a.hit.add(t.id);
      let dx = t.x - a.x;
      let dz = t.z - a.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.01) [dx, dz] = [a.dirX, a.dirZ];
      else [dx, dz] = [dx / d, dz / d];
      if (phase.pull) [dx, dz] = [-dx, -dz];
      if (mult <= 0) {
        this.afflict(t, a.casterId, burn, undefined, statuses, events);
        continue;
      }
      const center = def.centerBonus && d <= 1 + t.radius ? 1 + def.centerBonus : 1;
      // Pulling must not throw a target past the centre.
      const push = phase.pull ? Math.min(phase.knockback ?? spell.knockback, d * 4) : (phase.knockback ?? spell.knockback);
      this.strike(
        a,
        t,
        { mult: mult * center, defShare: Math.min(1, mult), dirX: dx, dirZ: dz, knockback: phase.reaction ? push : 0, reaction: phase.reaction ?? 'flinch', mode: phase.reaction ? 'area' : 'area_tick', isBig: phase.burst, burn, bleed: spell.bleed, statuses },
        env,
        events,
      );
    }
  }

  private updateDwell(a: SpellAreaState<SpellAttackerStats>, dt: number, targets: readonly Damageable[], events: SpellSimEvent[]): void {
    const def = a.spell.area!;
    const stun = (targetId: string, seconds: number) => events.push({ type: 'spellStatus', attackerId: a.casterId, targetId, status: 'stun', seconds, power: 0 });
    const inside = new Set<string>();
    for (const t of targets) {
      if (!inArea(def, a, def.radius, t)) continue;
      inside.add(t.id);
      const time = (a.dwell.get(t.id) ?? 0) + dt;
      if (def.dwellStun && time >= def.dwellStun.after) {
        stun(t.id, def.dwellStun.seconds);
        a.dwell.set(t.id, 0);
      } else a.dwell.set(t.id, time);
    }
    for (const id of [...a.dwell.keys()]) {
      if (inside.has(id)) continue;
      a.dwell.delete(id);
      if (def.edgeStun) stun(id, def.edgeStun);
    }
  }

  // --------------------------------------------------------------------------- walls and storms (`SpellField`)

  private enemyWall(casterId: AttackerId, x0: number, z0: number, x1: number, z1: number, y: number): boolean {
    return this.walls.some((w) => w.casterId !== casterId && crossesWall(w, x0, z0, x1, z1, y));
  }

  stopsShot(x0: number, z0: number, x1: number, z1: number, y: number, damage: number): boolean {
    const w = this.walls.find((q) => q.hp > 0 && crossesWall(q, x0, z0, x1, z1, y));
    if (w) w.hp -= damage;
    return w !== undefined;
  }

  stopsWalk(x0: number, z0: number, x1: number, z1: number, y: number): boolean {
    return this.walls.some((w) => crossesWall(w, x0, z0, x1, z1, y));
  }

  shotScale(x: number, z: number): number {
    let k = 1;
    for (const a of this.areas) {
      const def = a.spell.area!;
      if (def.shotSlow && Math.hypot(x - a.x, z - a.z) <= def.radius) k = Math.min(k, def.shotSlow);
    }
    return k;
  }

  // --------------------------------------------------------------------------- buffs and heals

  private castSupport(spell: SpellRule, tier: SpellTier, ctx: SpellCastContext, env: SpellSimEnv, events: SpellSimEvent[]): void {
    const s = spell.support!;
    let targetId = ctx.casterId;
    if (s.target === 'ally' && env.allies) {
      const range = s.range ?? 15;
      const heals = s.healAtk !== undefined || s.healMax !== undefined;
      let best = 0.4;
      for (const a of env.allies(ctx.casterId, ctx.x, ctx.z, range)) {
        if (a.id === ctx.casterId || (heals && a.vitals.hp >= a.vitals.maxHp)) continue;
        const dx = a.x - ctx.x;
        const dz = a.z - ctx.z;
        const off = Math.abs(Math.atan2(dx * Math.cos(ctx.yaw) - dz * Math.sin(ctx.yaw), dx * Math.sin(ctx.yaw) + dz * Math.cos(ctx.yaw)));
        if (Math.hypot(dx, dz) > range || off >= best) continue;
        best = off;
        targetId = a.id;
      }
    }
    events.push(support({ casterId: ctx.casterId, spell, tier, stats: ctx.attackerStats }, targetId, true));
  }

  // --------------------------------------------------------------------------- summoned minions

  private summon(spell: SpellRule, tier: SpellTier, ctx: SpellCastContext, events: SpellSimEvent[]): void {
    const def = spell.summon!;
    // A new cast replaces the minions of the previous one.
    for (const minion of extract(this.minions, (m) => m.casterId === ctx.casterId && m.spell.id === spell.id)) events.push({ type: 'spellMinionGone', minion });
    const count = Math.max(1, def.count[0] + def.count[1] * tier);
    for (let i = 0; i < count; i++) {
      const a = ctx.yaw + (count === 1 ? 0 : ((i / (count - 1)) * 2 - 1) * 1.2);
      const x = ctx.x + Math.sin(a) * (2 + def.height * 0.4);
      const z = ctx.z + Math.cos(a) * (2 + def.height * 0.4);
      this.minions.push({
        id: `smin_${this.nextObjectId++}`, casterId: ctx.casterId, spell, tier, attackerStats: { ...ctx.attackerStats },
        reach: i < count - (def.archers ?? 0) ? def.reach : 16, index: i,
        x, y: supportHeight(x, z, ctx.y + 2, this.worldSeed), z, yaw: ctx.yaw, left: def.seconds, cooldown: 0.8 + i * 0.15,
      });
    }
  }

  private updateMinions(dt: number, env: SpellSimEnv, events: SpellSimEvent[]): void {
    const { minionSight, minionLeash } = SPELL_SIM_CONSTANTS;
    for (const m of this.minions) {
      m.left -= dt;
      m.cooldown -= dt;
      const def = m.spell.summon!;
      const owner = env.getTargetById?.(m.casterId);
      if (!owner?.alive) {
        m.left = 0;
        continue;
      }
      const strayed = Math.hypot(owner.x - m.x, owner.z - m.z);
      const target = strayed > minionLeash ? null : nearestTo(m, this.eligibleTargets(m.casterId, env, m.x, m.z, minionSight), Math.max(minionSight, m.reach));
      // With nobody to fight, line up beside the master
      const side = ((m.index % 2) * 2 - 1) * (2 + def.height * 0.35 + Math.floor(m.index / 2) * 1.2);
      const gx = target ? target.x : owner.x + Math.cos(owner.id.length + m.index) * side;
      const gz = target ? target.z : owner.z + Math.sin(owner.id.length + m.index) * side;
      const d = Math.hypot(gx - m.x, gz - m.z);
      const stop = target ? m.reach * 0.85 + target.radius : 0.6;
      if (d > 0.05) m.yaw = Math.atan2(gx - m.x, gz - m.z);
      if (strayed > minionLeash) [m.x, m.y, m.z] = [gx, owner.y, gz];
      else if (d > stop) {
        const step = Math.min(def.speed * dt, d - stop);
        const x = m.x + ((gx - m.x) / d) * step;
        const z = m.z + ((gz - m.z) / d) * step;
        if (!env.colliderAt?.(x, m.y + 1, z)) [m.x, m.z] = [x, z];
        m.y = supportHeight(m.x, m.z, m.y + 1.5, this.worldSeed);
      }
      if (!target || m.cooldown > 0 || d - target.radius > m.reach) continue;
      m.cooldown = def.interval;
      const element = def.randomElement ? ELEMENTS[Math.floor(this.rand() * ELEMENTS.length)] : m.spell.element;
      const src = { casterId: m.casterId, spell: m.spell, tier: m.tier, stats: m.attackerStats };
      const y = target.y + target.height * 0.4;
      const struck = def.splash > 0 ? (targetsInRadius(target.x, target.z, def.splash, this.eligibleTargets(m.casterId, env, target.x, target.z, def.splash + 8), y) as Damageable[]) : [target];
      for (const t of struck) {
        const k = Math.hypot(t.x - m.x, t.z - m.z) || 1;
        this.strike(src, t, { mult: 1, element, dirX: (t.x - m.x) / k, dirZ: (t.z - m.z) / k, knockback: m.spell.knockback, reaction: m.spell.reaction, mode: 'minion' }, env, events);
      }
      events.push({ type: 'spellMinionStrike', minion: m, element, x: target.x, y, z: target.z, radius: def.splash });
    }
    for (const minion of extract(this.minions, (m) => m.left <= 0)) events.push({ type: 'spellMinionGone', minion });
  }

  // --------------------------------------------------------------------------- flame stream (Phun Lửa)

  private streamTick(
    spell: SpellRule,
    tier: SpellTier,
    ctx: SpellCastContext,
    rt: SpellCasterRuntime,
    env: SpellSimEnv,
    events: SpellSimEvent[],
  ): void {
    const st = spell.stream!;
    rt.pulseTimer += st.tickInterval;
    const pulse = rt.pulseTimer >= st.pulseInterval;
    if (pulse) rt.pulseTimer -= st.pulseInterval;

    const eligible = this.eligibleTargets(ctx.casterId, env, ctx.x, ctx.z, st.range + 8);
    const hits = findHits(
      { x: ctx.x, y: ctx.y, z: ctx.z, height: SPELL_SIM_CONSTANTS.casterHeight },
      ctx.yaw,
      { ...st, pitch: ctx.pitch ?? 0 },
      eligible,
    )
      .filter((t) => !this.lineBlocked(ctx, t as Damageable, env))
      .slice(0, st.single ? 1 : undefined);
    if (pulse && spell.clearsShots) events.push({ type: 'spellGust', x: ctx.x, y: ctx.y, z: ctx.z, yaw: ctx.yaw, range: st.range, arc: st.arc });
    let drained = 0;

    for (const t of hits) {
      const target = t as Damageable;
      const dx = target.x - ctx.x;
      const dz = target.z - ctx.z;
      const d = Math.hypot(dx, dz) || 1;
      const hit = computeSpellDamage(spell, ctx.attackerStats.atk, {
        tier,
        bonuses: this.bonuses(spell.element, ctx.attackerStats, target),
        elementMult: env.elementMult ? env.elementMult(target.id, spell.element) : 1,
        targetDef: target.defense,
        armorPenetration: ctx.attackerStats.armorPenetration,
        critChance: ctx.attackerStats.critChance,
        critDamage: ctx.attackerStats.critDamage,
        reduction: target.reduction,
        rand: this.rand,
      });

      if (hit.blocked) {
        if (pulse) {
          events.push({
            type: 'spellHit',
            attackerId: ctx.casterId,
            targetId: target.id,
            spell,
            element: spell.element,
            damage: 0,
            isCrit: false,
            blocked: true,
            reaction: spell.reaction,
            knockback: 0,
            dirX: dx / d,
            dirZ: dz / d,
            mode: 'stream_pulse',
            isBig: false,
          });
        }
        continue;
      }

      const dealt = Math.min(target.vitals.hp, hit.amount);
      rt.streamAcc.set(target.id, (rt.streamAcc.get(target.id) ?? 0) + dealt);
      events.push({
        type: 'spellHit',
        attackerId: ctx.casterId,
        targetId: target.id,
        spell,
        element: spell.element,
        damage: hit.amount,
        isCrit: hit.isCrit,
        blocked: false,
        reaction: spell.reaction,
        knockback: pulse ? spell.knockback : 0,
        dirX: dx / d,
        dirZ: dz / d,
        mode: pulse ? 'stream_pulse' : 'stream_tick',
        isBig: false,
      });
      drained += dealt;
      // Short stuns come with each pulse, not with every tick, or the target could never move again.
      if (target.vitals.hp - hit.amount > 0) this.afflict(target, ctx.casterId, spell.burn, spell.bleed, pulse ? spell.statuses : undefined, events);
    }
    if (spell.lifesteal && drained > 0) events.push({ type: 'spellLifesteal', casterId: ctx.casterId, amount: drained * spell.lifesteal });

    if (pulse) this.flushStreamText(ctx.casterId, rt, events);
  }

  private flushStreamText(casterId: AttackerId, rt: SpellCasterRuntime, events: SpellSimEvent[]): void {
    const ids = [...rt.streamAcc.keys()].sort();
    for (const targetId of ids) {
      const total = rt.streamAcc.get(targetId) ?? 0;
      if (total > 0) {
        events.push({ type: 'spellStreamTextFlush', casterId, targetId, totalDamage: total });
      }
    }
    rt.streamAcc.clear();
  }

  // --------------------------------------------------------------------------- burning DoT (Bỏng)

  private ignite(
    targetId: string,
    attackerId: AttackerId,
    dps: number,
    seconds: number,
    events: SpellSimEvent[],
  ): void {
    this.applyDotState(this.burning, targetId, attackerId, dps, seconds);
    events.push({ type: 'spellBurnApplied', targetId, attackerId, dps, seconds });
  }

  private applyDotState(map: Map<string, SpellBurnState>, targetId: string, attackerId: AttackerId, dps: number, seconds: number): void {
    const cur = map.get(targetId);
    if (!cur) {
      map.set(targetId, { targetId, attackerId, left: seconds, acc: 0, dps });
      return;
    }
    cur.left = Math.max(cur.left, seconds);
    if (dps >= cur.dps) {
      cur.dps = dps;
      cur.attackerId = attackerId;
    }
  }

  private updateDots(map: Map<string, SpellBurnState>, mode: 'burn' | 'bleed', dt: number, env: SpellSimEnv, events: SpellSimEvent[]): void {
    if (map.size === 0) return;
    const element = mode === 'burn' ? 'Hoa' : 'pure';
    let byId: Map<string, Damageable> | null = null;
    if (!env.getTargetById) {
      byId = new Map<string, Damageable>();
      for (const t of env.targets) byId.set(t.id, t);
    }

    const targetIds = [...map.keys()].sort();
    for (const targetId of targetIds) {
      const b = map.get(targetId);
      if (!b) continue;
      const target = env.getTargetById ? env.getTargetById(targetId) : byId!.get(targetId);
      if (!target || !target.alive) {
        map.delete(targetId);
        continue;
      }
      b.left -= dt;
      b.acc += dt;
      let predictedHp = target.vitals.hp;
      while (b.acc >= SPELL_SIM_CONSTANTS.burnTickSeconds) {
        b.acc -= SPELL_SIM_CONSTANTS.burnTickSeconds;
        const hit = computeDamage({
          base: b.dps * SPELL_SIM_CONSTANTS.burnTickSeconds,
          targetDef: target.defense,
          elementMult: env.elementMult ? env.elementMult(target.id, element) : 1,
          reduction: target.reduction,
          isDot: true,
        });
        events.push({
          type: 'spellHit',
          attackerId: b.attackerId,
          targetId: target.id,
          spell: null,
          element,
          damage: hit.amount,
          isCrit: false,
          blocked: false,
          reaction: 'flinch',
          knockback: 0,
          dirX: 0,
          dirZ: 0,
          mode,
          isBig: false,
        });
        predictedHp -= hit.amount;
        if (predictedHp <= 0) {
          map.delete(targetId);
          break;
        }
      }
      if (b.left <= 0) map.delete(targetId);
    }
  }

  // --------------------------------------------------------------------------- deterministic state hash

  /** FNV-1a 32-bit hash over all projectiles, active streams, burns, and RNG state. */
  stateHash(): number {
    let h = 2166136261;
    const mixStr = (s: string) => {
      for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
      h ^= 124;
      h = Math.imul(h, 16777619);
    };
    const mixNum = (n: number) => {
      const q = Math.round((Number.isFinite(n) ? n : 0) * 1e6);
      mixStr(String(q));
    };

    mixNum(this.rngState);
    mixNum(this.nextProjectileId);
    mixNum(this.projectiles.length);
    for (const p of this.projectiles) {
      mixStr(p.id);
      mixStr(p.casterId);
      mixStr(p.spell.id);
      mixNum(p.tier);
      mixNum(p.state.x);
      mixNum(p.state.y ?? 0);
      mixNum(p.state.z);
      mixNum(p.state.dirX);
      mixNum(p.state.dirY ?? 0);
      mixNum(p.state.dirZ);
      mixNum(p.state.traveled);
    }

    const casterIds = [...this.casters.keys()].sort();
    mixNum(casterIds.length);
    for (const cid of casterIds) {
      const rt = this.casters.get(cid)!;
      mixStr(cid);
      mixStr(rt.streaming?.id ?? '');
      mixNum(rt.pulseTimer);
      mixNum(rt.handFlame ? 1 : 0);
      const accIds = [...rt.streamAcc.keys()].sort();
      for (const tid of accIds) {
        mixStr(tid);
        mixNum(rt.streamAcc.get(tid) ?? 0);
      }
    }

    for (const map of [this.burning, this.bleeding]) {
      mixNum(map.size);
      for (const tid of [...map.keys()].sort()) {
        const b = map.get(tid)!;
        mixStr(tid);
        mixStr(b.attackerId);
        mixNum(b.left);
        mixNum(b.acc);
        mixNum(b.dps);
      }
    }

    mixNum(this.nextObjectId);
    for (const a of this.areas) {
      mixStr(a.id);
      for (const n of [a.x, a.z, a.age, a.next, a.trapLeft, a.hit.size, a.dwell.size]) mixNum(n);
    }
    for (const w of this.walls) {
      mixStr(w.id);
      mixNum(w.left);
      mixNum(w.hp);
    }
    for (const m of this.minions) {
      mixStr(m.id);
      for (const n of [m.x, m.y, m.z, m.left, m.cooldown]) mixNum(n);
    }

    return h >>> 0;
  }
}
