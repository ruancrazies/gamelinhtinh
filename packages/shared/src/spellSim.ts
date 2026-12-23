/**
 * Authoritative spell simulation (`SpellSim`) in `packages/shared/src`.
 * Pure TypeScript — zero Three.js, zero DOM, zero `Math.random` (seeded mulberry32 RNG).
 *
 * Owns active spell projectiles, splash explosions, flame-stream cone ticks, and burn DoTs for
 * any number of simultaneous casters. Uses `Damageable` + `attackerId`, enforces flat-DEF blocked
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
  type Damageable,
  type HitReaction,
  type PvpPolicy,
} from './combat.ts';
import { BASE_COMBAT_STATS, type PlayerLevelStats } from './leveling.ts';
import {
  computeSpellDamage,
  SPELL_POWER,
  stepProjectile,
  targetsInRadius,
  type CastEvent,
  type ProjectileState,
  type SpellRule,
  type SpellTier,
} from './spells.ts';
import { isWorldSolid, segmentClear, type HorizontalResolver } from './walkPhysics.ts';

export const SPELL_SIM_CONSTANTS = {
  burnTickSeconds: 0.5,
  casterHeight: 1.75,
} as const;

export type SpellAttackerStats = Pick<PlayerLevelStats, 'atk' | 'armorPenetration' | 'critChance' | 'critDamage'>;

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
}

export interface SpellProjectileSimState {
  readonly id: string;
  readonly casterId: AttackerId;
  readonly spell: SpellRule;
  readonly tier: SpellTier;
  readonly attackerStats: SpellAttackerStats;
  readonly state: ProjectileState;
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

export type SpellHitMode = 'projectile' | 'splash' | 'stream_pulse' | 'stream_tick' | 'burn';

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
  | { type: 'spellHandFlame'; casterId: AttackerId; active: boolean };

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

export class SpellSim {
  readonly projectiles: SpellProjectileSimState[] = [];
  /** Active burning DoTs keyed by `targetId`. */
  readonly burning = new Map<string, SpellBurnState>();
  /** Per-caster hold/stream/utility runtime state keyed by `casterId`. */
  readonly casters = new Map<AttackerId, SpellCasterRuntime>();
  /** World seed used for terrain & mesh-landmark solidity checks. */
  worldSeed: number;

  private nextProjectileId = 0;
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
    return events;
  }

  // --------------------------------------------------------------------------- CastEvent ingestion

  handleCastEvent(ev: CastEvent, ctx: SpellCastContext, env: SpellSimEnv): SpellSimEvent[] {
    const events: SpellSimEvent[] = [];
    const rt = this.ensureCaster(ctx.casterId);

    switch (ev.type) {
      case 'cast':
        if (ev.spell.projectile) this.spawnProjectile(ev.spell, ev.tier, ctx, events);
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
    this.updateBurning(dt, env, events);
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
  ): void {
    const def = spell.projectile!;
    const fx = Math.sin(ctx.yaw);
    const fz = Math.cos(ctx.yaw);
    const pitch = ctx.pitch ?? 0;
    const dirX = ctx.aim ? ctx.aim.dirX : fx * Math.cos(pitch);
    const dirY = ctx.aim ? ctx.aim.dirY : Math.sin(pitch);
    const dirZ = ctx.aim ? ctx.aim.dirZ : fz * Math.cos(pitch);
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
      const step = stepProjectile(p.state, dt, targets, (x, z, y) => this.blockedAt(x, z, y ?? 0, env));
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
    const hit = computeSpellDamage(spell, attackerStats.atk, {
      tier,
      mult,
      elementMult: env.elementMult ? env.elementMult(target.id, spell.element) : 1,
      targetDef: target.defense,
      armorPenetration: attackerStats.armorPenetration,
      critChance: attackerStats.critChance,
      critDamage: attackerStats.critDamage,
      reduction: target.reduction,
      rand: this.rand,
    });

    const isBig = (spell.projectile?.splashRadius ?? 0) > 0;
    events.push({
      type: 'spellHit',
      attackerId: p.casterId,
      targetId: target.id,
      spell,
      element: spell.element,
      damage: hit.amount,
      isCrit: hit.isCrit,
      blocked: hit.blocked,
      reaction: spell.reaction,
      knockback: hit.blocked ? 0 : spell.knockback * knockMult,
      dirX,
      dirZ,
      mode,
      isBig,
    });

    // Blocked hits never ignite Burn. Also skip burning targets predicted to die from this hit
    // (updateBurning also clears dead targets on next tick).
    if (!hit.blocked && spell.burn && target.vitals.hp - hit.amount > 0) {
      this.ignite(target.id, p.casterId, spell.burn.dps, spell.burn.seconds, events);
    }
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
    ).filter((t) => !this.lineBlocked(ctx, t as Damageable, env));

    for (const t of hits) {
      const target = t as Damageable;
      const dx = target.x - ctx.x;
      const dz = target.z - ctx.z;
      const d = Math.hypot(dx, dz) || 1;
      const hit = computeSpellDamage(spell, ctx.attackerStats.atk, {
        tier,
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
      if (spell.burn && target.vitals.hp - hit.amount > 0) {
        this.ignite(target.id, ctx.casterId, spell.burn.dps, spell.burn.seconds, events);
      }
    }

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
    const cur = this.burning.get(targetId);
    if (!cur) {
      this.burning.set(targetId, { targetId, attackerId, left: seconds, acc: 0, dps });
    } else {
      cur.left = Math.max(cur.left, seconds);
      if (dps >= cur.dps) {
        cur.dps = dps;
        cur.attackerId = attackerId;
      }
    }
    events.push({ type: 'spellBurnApplied', targetId, attackerId, dps, seconds });
  }

  private updateBurning(dt: number, env: SpellSimEnv, events: SpellSimEvent[]): void {
    if (this.burning.size === 0) return;
    let byId: Map<string, Damageable> | null = null;
    if (!env.getTargetById) {
      byId = new Map<string, Damageable>();
      for (const t of env.targets) byId.set(t.id, t);
    }

    const targetIds = [...this.burning.keys()].sort();
    for (const targetId of targetIds) {
      const b = this.burning.get(targetId);
      if (!b) continue;
      const target = env.getTargetById ? env.getTargetById(targetId) : byId!.get(targetId);
      if (!target || !target.alive) {
        this.burning.delete(targetId);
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
          elementMult: env.elementMult ? env.elementMult(target.id, 'Hoa') : 1,
          reduction: target.reduction,
          isDot: true,
        });
        events.push({
          type: 'spellHit',
          attackerId: b.attackerId,
          targetId: target.id,
          spell: null,
          element: 'Hoa',
          damage: hit.amount,
          isCrit: false,
          blocked: false,
          reaction: 'flinch',
          knockback: 0,
          dirX: 0,
          dirZ: 0,
          mode: 'burn',
          isBig: false,
        });
        predictedHp -= hit.amount;
        if (predictedHp <= 0) {
          this.burning.delete(targetId);
          break;
        }
      }
      if (b.left <= 0) this.burning.delete(targetId);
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

    const burnIds = [...this.burning.keys()].sort();
    mixNum(burnIds.length);
    for (const tid of burnIds) {
      const b = this.burning.get(tid)!;
      mixStr(tid);
      mixStr(b.attackerId);
      mixNum(b.left);
      mixNum(b.acc);
      mixNum(b.dps);
    }

    return h >>> 0;
  }
}
