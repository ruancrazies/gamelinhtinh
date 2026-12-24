/**
 * Authoritative world simulation (`WorldSim`) in `packages/shared/src`.
 * Pure TypeScript — zero Three.js, zero DOM, zero `Math.random`.
 *
 * Orchestrates `PlayerSim` (per `playerId`), `SpellSim`, and `MonsterSim` in a fixed, deterministic
 * order at a fixed time step:
 *   1. `PlayerSim` (sorted by `playerId`) — movement, dodge, combo melee hits, spell cast events
 *   2. `SpellSim` — projectiles, splash explosions, flame-stream ticks, burn DoTs
 *   3. `MonsterSim` — spawning/despawning, AI, skills, monster projectiles, player DoTs
 *
 * Both the offline client and the future multiplayer server run this exact simulation loop.
 */
import {
  canAttackTarget,
  DEFAULT_PVP_ENABLED,
  type AttackerId,
  type Damageable,
  type DamageResult,
  type HitReaction,
  type PvpPolicy,
} from './combat.ts';
import {
  MonsterSim,
  type MonsterSimEvent,
  type MonsterSimOptions,
} from './monsterSim.ts';
import {
  PlayerSim,
  type InputFrame,
  type PlayerSimEnv,
  type PlayerSimOptions,
  type SimEvent,
} from './playerSim.ts';
import {
  DOT_HIT_MODES,
  makeSpellColliderProbe,
  SpellSim,
  type SpellSimEnv,
  type SpellSimEvent,
} from './spellSim.ts';
import { SpatialGrid } from './spatialGrid.ts';
import { GatedColliders } from './bossArena.ts';
import type { HorizontalResolver } from './walkPhysics.ts';

export const WORLD_SIM_FIXED_DT = 1 / 30;
export const WORLD_SIM_MAX_SUBSTEPS = 4;

export type WorldInputs =
  | Readonly<Record<string, InputFrame | undefined>>
  | ReadonlyMap<string, InputFrame>;

export interface WorldSimOptions {
  seed: number;
  colliders?: HorizontalResolver | null;
  /** Fixed step size in seconds (defaults to `1 / 30`). */
  fixedDt?: number;
  /** Default PvP policy when a step does not pass one (defaults to `false`). */
  pvpEnabled?: PvpPolicy;
  monsterOptions?: MonsterSimOptions;
}

/**
 * Optional per-step hooks allowing hosts with non-extracted entities (e.g. client `NpcManager` /
 * `TownPopulation` before NPC extraction) to participate as damageable targets cleanly.
 */
export interface WorldStepOptions {
  night?: boolean;
  /** Set `false` while paused or outside Play mode to skip monster spawning/AI. */
  simulateMonsters?: boolean;
  pvpEnabled?: PvpPolicy;
  /** False when `attackerId` may only defeat, not kill, `targetId` (friendly duel). Defaults to lethal. */
  isLethal?: (attackerId: AttackerId, targetId: string) => boolean;
  /**
   * Dodge tolerance for laggy players: a hit on this player waits this many ticks before it lands, and a dodge
   * arriving meanwhile evades it. The player pressed dodge that much earlier on their own screen.
   * 0 / omitted = hits land at once (offline play and replays).
   */
  hitGraceTicks?: (playerId: string) => number;
  extraTargets?: readonly Damageable[];
  extraElementMult?: (targetId: string, element: string) => number;
  applyExternalHit?: (
    targetId: string,
    damage: number,
    reaction: HitReaction,
    dirX: number,
    dirZ: number,
    knockback: number,
    now: number,
    attackerId: AttackerId,
    blocked: boolean,
  ) => DamageResult | null;
  applyExternalDot?: (
    targetId: string,
    damage: number,
    now: number,
    attackerId: AttackerId,
  ) => DamageResult | null;
}

interface PlayerHit {
  readonly damage: number;
  readonly dirX: number;
  readonly dirZ: number;
  readonly knockback: number;
  readonly reaction: HitReaction;
  readonly element: string | undefined;
  readonly blocked: boolean;
  readonly attackerId: AttackerId;
  readonly isCrit: boolean;
  /** Spell hits come from afar even when the caster stands close. */
  readonly ranged?: boolean;
}

interface PendingPlayerHit {
  readonly playerId: string;
  readonly hitTick: number;
  readonly dueTick: number;
  readonly hit: PlayerHit;
}

export type WorldSimEvent =
  | { kind: 'player'; playerId: string; event: SimEvent; damageResult?: DamageResult }
  | { kind: 'spell'; event: SpellSimEvent; damageResult?: DamageResult }
  | { kind: 'monster'; event: MonsterSimEvent };

function lookupInput(inputs: WorldInputs, playerId: string): InputFrame | undefined {
  if (inputs instanceof Map) return inputs.get(playerId);
  return (inputs as Readonly<Record<string, InputFrame | undefined>>)[playerId];
}

function neutralInput(p: PlayerSim): InputFrame {
  return {
    moveX: 0,
    moveZ: 0,
    sprint: false,
    jump: false,
    camYaw: p.camYaw,
    camPitch: p.camPitch,
  };
}

export class WorldSim {
  readonly seed: number;
  readonly fixedDt: number;
  readonly players = new Map<string, PlayerSim>();
  readonly spells: SpellSim;
  readonly monsters: MonsterSim;
  pvpEnabled: PvpPolicy;
  /** Hits evaded thanks to `hitGraceTicks` since start (telemetry). */
  graceEvasions = 0;

  /** Accumulated simulation time (s). */
  now = 0;
  /** Monotonic fixed-step tick counter. */
  tick = 0;

  private accumulator = 0;
  private readonly colliders: HorizontalResolver | null;
  private readonly colliderAt: ((x: number, y: number, z: number) => boolean) | undefined;
  private readonly targetGrid = new SpatialGrid<Damageable>(50);
  private readonly playerTargetGrid = new SpatialGrid<Damageable>(50);
  private nextTargetOrder = 0;
  private pendingHits: PendingPlayerHit[] = [];
  private readonly lastDodgeTick = new Map<string, number>();

  constructor(opts: WorldSimOptions) {
    this.seed = opts.seed;
    this.fixedDt = opts.fixedDt ?? WORLD_SIM_FIXED_DT;
    this.pvpEnabled = opts.pvpEnabled ?? DEFAULT_PVP_ENABLED;
    const gates = opts.colliders ? new GatedColliders(opts.colliders) : null;
    this.colliders = gates;
    this.colliderAt = makeSpellColliderProbe(this.colliders);
    this.spells = new SpellSim(opts.seed);
    this.monsters = new MonsterSim(opts.seed, this.colliders, opts.monsterOptions);
    this.monsters.field = this.spells;
    this.monsters.gates = gates;
  }

  /** Creates and registers a `PlayerSim` owned by this `WorldSim`. */
  addPlayer(opts: Omit<PlayerSimOptions, 'seed'> & { id: string }): PlayerSim {
    if (this.players.has(opts.id)) {
      throw new Error(`Player "${opts.id}" already exists in WorldSim`);
    }
    const sim = new PlayerSim({
      ...opts,
      seed: this.seed,
      combatRngSeed: opts.combatRngSeed ?? ((this.seed ^ hashString(opts.id) ^ 0x51a7e123) >>> 0),
    });
    this.players.set(opts.id, sim);
    return sim;
  }

  removePlayer(playerId: string): WorldSimEvent[] {
    this.players.delete(playerId);
    this.lastDodgeTick.delete(playerId);
    this.pendingHits = this.pendingHits.filter((p) => p.playerId !== playerId);
    this.spells.notifyTargetKilled(playerId);
    const sEvs = this.spells.clearCaster(playerId);
    return sEvs.map((event) => ({ kind: 'spell', event }));
  }

  getPlayer(playerId: string): PlayerSim | undefined {
    return this.players.get(playerId);
  }

  /**
   * Advances the simulation by `frameDt` seconds using fixed-dt substeps (`this.fixedDt`).
   * `collectInputs` is invoked once per fixed substep so edge-triggered inputs are never dropped
   * on high-refresh displays and never double-fired on lag spikes.
   */
  advance(
    frameDt: number,
    collectInputs: () => WorldInputs,
    opts: WorldStepOptions = {},
    maxSubSteps = WORLD_SIM_MAX_SUBSTEPS,
  ): WorldSimEvent[] {
    const safeFrameDt = Number.isFinite(frameDt) ? Math.max(0, frameDt) : 0;
    this.accumulator = Math.min(this.accumulator + safeFrameDt, this.fixedDt * maxSubSteps);
    const out: WorldSimEvent[] = [];
    let steps = 0;
    while (this.accumulator >= this.fixedDt - 1e-9 && steps < maxSubSteps) {
      this.accumulator -= this.fixedDt;
      if (this.accumulator < 0) this.accumulator = 0;
      const evs = this.step(collectInputs(), this.fixedDt, opts);
      for (const e of evs) out.push(e);
      steps++;
    }
    return out;
  }

  /**
   * Executes one exact fixed simulation step in canonical order:
   *   1. `PlayerSim` (sorted by `playerId`)
   *   2. `SpellSim` (projectiles, splashes, stream ticks, burn DoTs)
   *   3. `MonsterSim` (spawning, AI, skills, projectiles, player DoTs)
   */
  step(inputs: WorldInputs, dt: number = this.fixedDt, opts: WorldStepOptions = {}): WorldSimEvent[] {
    const out: WorldSimEvent[] = [];
    this.now += dt;
    this.tick++;

    const pvp = opts.pvpEnabled ?? this.pvpEnabled;
    const night = opts.night ?? false;
    const simulateMonsters = opts.simulateMonsters ?? true;
    const extraTargets = opts.extraTargets ?? [];

    const orderedPlayers = [...this.players.values()].sort((a, b) =>
      a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
    );

    // Build reusable spatial index ONCE per tick instead of allocating `[...monsters, ...players]` per player.
    this.targetGrid.clear();
    let order = 0;
    const monstersList = this.monsters.monsters;
    for (let i = 0; i < monstersList.length; i++) {
      const m = monstersList[i];
      this.targetGrid.insert(m, m.x, m.z, order++);
    }
    const playerBaseOrder = order;
    order += orderedPlayers.length;
    let extraById: Map<string, Damageable> | null = null;
    if (extraTargets.length > 0) {
      extraById = new Map<string, Damageable>();
      for (let i = 0; i < extraTargets.length; i++) {
        const et = extraTargets[i];
        this.targetGrid.insert(et, et.x, et.z, order++);
        extraById.set(et.id, et);
      }
    }
    this.nextTargetOrder = order;

    const rebuildPlayerTargetGrid = () => {
      this.playerTargetGrid.clear();
      for (let i = 0; i < orderedPlayers.length; i++) {
        const p = orderedPlayers[i];
        this.playerTargetGrid.insert(p, p.x, p.z, playerBaseOrder + i);
      }
    };
    if (pvp) rebuildPlayerTargetGrid();

    const emptyTargets: readonly Damageable[] = [];
    const queryTargets = (qx: number, qz: number, radius: number): readonly Damageable[] => {
      if (!pvp) {
        return this.targetGrid.queryRadius(qx, qz, radius, true);
      }
      const nonPlayers = this.targetGrid.queryRadius(qx, qz, radius, true);
      const nearPlayers = this.playerTargetGrid.queryRadius(qx, qz, radius, true);
      if (nearPlayers.length === 0) return nonPlayers;
      if (nonPlayers.length === 0) return nearPlayers;
      // Canonical order is monsters (0..M-1), then players (M..M+P-1), then extraTargets (M+P..)
      const merged: Damageable[] = [];
      let ni = 0;
      while (ni < nonPlayers.length && nonPlayers[ni].kind === 'monster') {
        merged.push(nonPlayers[ni++]);
      }
      for (let pi = 0; pi < nearPlayers.length; pi++) merged.push(nearPlayers[pi]);
      while (ni < nonPlayers.length) merged.push(nonPlayers[ni++]);
      return merged;
    };

    const getTargetById = (id: string): Damageable | undefined => {
      const m = this.monsters.getMonster(id);
      if (m) return m;
      const p = this.players.get(id);
      if (p) return p;
      return extraById?.get(id);
    };

    const elementMult = (targetId: string, element: string): number => {
      const m = this.monsters.getMonster(targetId);
      if (m) return this.monsters.elementMult(m, element);
      return opts.extraElementMult ? opts.extraElementMult(targetId, element) : 1;
    };

    const sharedPlayerEnv: PlayerSimEnv = {
      colliders: this.colliders,
      targets: emptyTargets,
      queryTargets,
      elementMult,
      colliderAt: this.colliderAt,
      pvpEnabled: pvp,
    };
    const sharedSpellEnv: SpellSimEnv = {
      targets: emptyTargets,
      queryTargets,
      getTargetById,
      elementMult,
      colliderAt: this.colliderAt,
      pvpEnabled: pvp,
      allies: (casterId, x, z, radius) =>
        orderedPlayers.filter(
          (p) => p.alive && p.spawned && Math.hypot(p.x - x, p.z - z) <= radius && (p.id === casterId || !canAttackTarget(casterId, 'player', { id: p.id, alive: true, kind: 'player' }, pvp)),
        ),
    };

    // ------------------------------------------------------------------------- 1. PlayerSim phase
    for (const player of orderedPlayers) {
      const input = lookupInput(inputs, player.id) ?? neutralInput(player);
      const prevX = player.x;
      const prevZ = player.z;
      const pEvents = player.step(input, dt, sharedPlayerEnv);
      if (pvp && (player.x !== prevX || player.z !== prevZ)) {
        rebuildPlayerTargetGrid();
      }
      for (const ev of pEvents) {
        if (ev.type === 'playerDodged') this.lastDodgeTick.set(player.id, this.tick);
        if (ev.type === 'attackHit') {
          const h = ev.hit;
          const damageResult = this.applyDamageToTarget(
            h.targetId,
            h.damage,
            h.reaction,
            h.dirX,
            h.dirZ,
            h.knockback,
            h.attackerId,
            h.blocked,
            h.isCrit,
            false,
            undefined,
            opts,
            out,
          );
          out.push({ kind: 'player', playerId: player.id, event: ev, damageResult: damageResult ?? undefined });
        } else if (ev.type === 'spellEvent') {
          out.push({ kind: 'player', playerId: player.id, event: ev });
          const castEvs = this.spells.handleCastEvent(
            ev.event,
            {
              casterId: player.id,
              x: ev.x,
              y: ev.y,
              z: ev.z,
              yaw: ev.yaw,
              pitch: ev.pitch,
              aim: ev.aim,
              attackerStats: player.combatStats,
            },
            sharedSpellEnv,
          );
          this.routeSpellEvents(castEvs, opts, out);
        } else {
          out.push({ kind: 'player', playerId: player.id, event: ev });
        }
      }
    }

    // Dodges of this tick are known now: settle delayed hits before anything new lands.
    this.settlePendingHits(opts, out);

    // ------------------------------------------------------------------------- 2. SpellSim phase
    const spellEvents = this.spells.step(dt, sharedSpellEnv);
    this.routeSpellEvents(spellEvents, opts, out);

    // ------------------------------------------------------------------------- 3. MonsterSim phase
    const monsterEvents = this.monsters.step(dt, this.now, orderedPlayers, night, simulateMonsters);
    for (const ev of monsterEvents) {
      out.push({ kind: 'monster', event: ev });
      if (ev.type === 'monsterHitPlayer') {
        const target = this.players.get(ev.playerId);
        if (target) {
          this.hitPlayer(target, { ...ev, attackerId: ev.monsterId }, opts, out);
        }
      } else if (ev.type === 'monsterDotPlayer') {
        const target = this.players.get(ev.playerId);
        if (target) {
          const pevs = target.receiveDot(ev.damage, ev.label);
          for (const pe of pevs) {
            out.push({ kind: 'player', playerId: target.id, event: pe });
          }
        }
      }
    }

    return out;
  }

  // --------------------------------------------------------------------------- hits on players

  /**
   * Lands a hit on a player now, or after the player's dodge tolerance. Returns whether it landed now.
   * Also the entry point for hosts that simulate extra attackers (e.g. NPC fighters).
   */
  hitPlayer(target: PlayerSim, hit: PlayerHit, opts: WorldStepOptions, out: WorldSimEvent[]): boolean {
    const grace = opts.hitGraceTicks?.(target.id) ?? 0;
    if (grace <= 0) return this.landHit(target, hit, opts, out);
    if (target.alive && target.spawned && !target.invulnerable) {
      this.pendingHits.push({ playerId: target.id, hitTick: this.tick, dueTick: this.tick + grace, hit });
    }
    return false;
  }

  private landHit(target: PlayerSim, hit: PlayerHit, opts: WorldStepOptions, out: WorldSimEvent[]): boolean {
    const res = target.receiveHit(hit.damage, hit.dirX, hit.dirZ, hit.knockback, hit.reaction, hit.element, hit.blocked, {
      attackerId: hit.attackerId,
      isCrit: hit.isCrit,
      lethal: opts.isLethal?.(hit.attackerId, target.id) ?? true,
      melee: !hit.ranged && this.isNextTo(hit.attackerId, target),
    });
    for (const pe of res.events) out.push({ kind: 'player', playerId: target.id, event: pe });
    return res.landed;
  }

  private isNextTo(attackerId: AttackerId, target: PlayerSim): boolean {
    const a = this.monsters.getMonster(attackerId) ?? this.players.get(attackerId);
    return a !== undefined && Math.hypot(a.x - target.x, a.z - target.z) - a.radius < 3;
  }

  private settlePendingHits(opts: WorldStepOptions, out: WorldSimEvent[]): void {
    if (this.pendingHits.length === 0) return;
    const waiting: PendingPlayerHit[] = [];
    for (const p of this.pendingHits) {
      const target = this.players.get(p.playerId);
      if (!target || !target.alive) continue;
      if ((this.lastDodgeTick.get(p.playerId) ?? -1) > p.hitTick) {
        this.graceEvasions++;
        // The burn was lit when the hit connected; an evaded hit must not leave it behind.
        if (this.spells.burning.get(p.playerId)?.attackerId === p.hit.attackerId) this.spells.burning.delete(p.playerId);
      } else if (this.tick >= p.dueTick) {
        this.landHit(target, p.hit, opts, out);
        if (!target.alive) this.spells.notifyTargetKilled(target.id);
      } else {
        waiting.push(p);
      }
    }
    this.pendingHits = waiting;
  }

  // --------------------------------------------------------------------------- internal hit routing

  private routeSpellEvents(
    events: readonly SpellSimEvent[],
    opts: WorldStepOptions,
    out: WorldSimEvent[],
  ): void {
    for (const ev of events) {
      if (ev.type === 'spellHit') {
        const isDotMode = DOT_HIT_MODES.has(ev.mode);
        const damageResult = this.applyDamageToTarget(
          ev.targetId,
          ev.damage,
          ev.reaction,
          ev.dirX,
          ev.dirZ,
          ev.knockback,
          ev.attackerId,
          ev.blocked,
          ev.isCrit,
          isDotMode,
          ev.mode === 'burn' ? 'Bỏng' : ev.mode === 'bleed' ? 'Chảy máu' : ev.element,
          opts,
          out,
        );
        out.push({ kind: 'spell', event: ev, damageResult: damageResult ?? undefined });
      } else if (ev.type === 'spellSupport') {
        const target = this.players.get(ev.targetId);
        if (!target?.alive) continue;
        const healed = target.receiveSupport(ev.spell, ev.tier, ev.atk, ev.heal);
        if (ev.heal && ev.spell.support?.cleanse) this.cleanse(target, ev.spell.support.cleanse, ev.tier);
        out.push({ kind: 'spell', event: { ...ev, healed } });
      } else {
        if (ev.type === 'spellStatus') this.applyStatus(ev, opts, out);
        else if (ev.type === 'spellLifesteal') this.players.get(ev.casterId)?.heal(ev.amount);
        else if (ev.type === 'spellGust') {
          const evs: MonsterSimEvent[] = [];
          this.monsters.clearShots((x, y, z) => {
            const dx = x - ev.x;
            const dz = z - ev.z;
            const turn = Math.atan2(dx, dz) - ev.yaw;
            return Math.hypot(dx, dz) <= ev.range && Math.abs(y - ev.y - 1) < 4 && Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) <= ev.arc / 2;
          }, evs);
          for (const event of evs) out.push({ kind: 'monster', event });
        }
        out.push({ kind: 'spell', event: ev });
      }
    }
  }

  private applyStatus(ev: Extract<SpellSimEvent, { type: 'spellStatus' }>, opts: WorldStepOptions, out: WorldSimEvent[]): void {
    const player = this.players.get(ev.targetId);
    if (player) {
      if (canAttackTarget(ev.attackerId, 'player', player, opts.pvpEnabled ?? this.pvpEnabled)) player.receiveStatus(ev.status, ev.seconds, ev.power);
      return;
    }
    const evs: MonsterSimEvent[] = [];
    this.monsters.applyStatus(ev.targetId, ev.status, ev.seconds, ev.power, evs);
    for (const event of evs) out.push({ kind: 'monster', event });
  }

  /** Removes harmful effects, the most dangerous first. */
  private cleanse(p: PlayerSim, what: 'all' | 'tier' | 'burn' | 'slow', tier: number): void {
    const e = p.effects;
    const harms: { slow?: boolean; burn?: boolean; active: boolean; remove: () => void }[] = [
      { burn: true, active: this.spells.burning.has(p.id), remove: () => this.spells.burning.delete(p.id) },
      { active: this.spells.bleeding.has(p.id), remove: () => this.spells.bleeding.delete(p.id) },
      // Monster burns share one list with poison and bleeding
      { burn: true, active: this.monsters.dots.has(p.id), remove: () => this.monsters.dots.delete(p.id) },
      { active: e.rootLeft > 0, remove: () => (e.rootLeft = 0) },
      { slow: true, active: e.slowLeft > 0, remove: () => (e.slowLeft = 0) },
      { active: e.healCutLeft > 0, remove: () => (e.healCutLeft = 0) },
      { active: e.wetLeft > 0, remove: () => (e.wetLeft = 0) },
    ];
    let left = what === 'tier' ? tier - 1 : Infinity;
    for (const h of harms) {
      if (!h.active || left <= 0 || (what === 'burn' && !h.burn) || (what === 'slow' && !h.slow)) continue;
      h.remove();
      left--;
    }
  }

  private applyDamageToTarget(
    targetId: string,
    damage: number,
    reaction: HitReaction,
    dirX: number,
    dirZ: number,
    knockback: number,
    attackerId: AttackerId,
    blocked: boolean,
    isCrit: boolean,
    isDot: boolean,
    labelOrElement: string | undefined,
    opts: WorldStepOptions,
    out: WorldSimEvent[],
  ): DamageResult | null {
    // 1) Monster owned by MonsterSim
    const monster = this.monsters.getMonster(targetId);
    if (monster) {
      const res = isDot
        ? this.monsters.applyDot(monster, damage, this.now, attackerId)
        : this.monsters.applyHit(monster, damage, reaction, dirX, dirZ, knockback, this.now, attackerId, blocked);
      if (res.result.killed) this.spells.notifyTargetKilled(targetId);
      for (const me of res.events) {
        if (me.type === 'monsterSpawned') {
          this.targetGrid.insert(me.monster, me.monster.x, me.monster.z, this.nextTargetOrder++);
        }
        out.push({ kind: 'monster', event: me });
      }
      return res.result;
    }

    // 2) Player owned by WorldSim (PvP)
    const targetPlayer = this.players.get(targetId);
    if (targetPlayer) {
      const policy = opts.pvpEnabled ?? this.pvpEnabled;
      if (this.players.has(attackerId) && !(typeof policy === 'function' ? policy(attackerId, targetId) : policy)) {
        // A burn or projectile outlived the fight (duel over, reached safe ground).
        this.spells.burning.delete(targetId);
        return null;
      }
      const hpBefore = targetPlayer.vitals.hp;
      if (isDot) {
        const pevs = targetPlayer.receiveDot(damage, labelOrElement || 'Bỏng', {
          attackerId,
          lethal: opts.isLethal?.(attackerId, targetId) ?? true,
        });
        for (const pe of pevs) out.push({ kind: 'player', playerId: targetPlayer.id, event: pe });
      } else {
        const landed = this.hitPlayer(
          targetPlayer,
          { damage, dirX, dirZ, knockback, reaction, element: labelOrElement, blocked, attackerId, isCrit, ranged: labelOrElement !== undefined },
          opts,
          out,
        );
        if (!landed) return null;
      }
      const killed = !targetPlayer.alive;
      if (killed) this.spells.notifyTargetKilled(targetId);
      return { damage: Math.max(0, hpBefore - targetPlayer.vitals.hp), hp: targetPlayer.vitals.hp, killed };
    }

    // 3) External target (e.g. client-side NPCs until NpcManager is extracted)
    if (isDot && opts.applyExternalDot) {
      const res = opts.applyExternalDot(targetId, damage, this.now, attackerId);
      if (res?.killed) this.spells.notifyTargetKilled(targetId);
      return res;
    }
    if (!isDot && opts.applyExternalHit) {
      const res = opts.applyExternalHit(targetId, damage, reaction, dirX, dirZ, knockback, this.now, attackerId, blocked);
      if (res?.killed) this.spells.notifyTargetKilled(targetId);
      return res;
    }
    return null;
  }

  // --------------------------------------------------------------------------- deterministic state hash

  /** Combined FNV-1a 32-bit hash over `WorldSim` clock, all `PlayerSim`s, `SpellSim`, and `MonsterSim`. */
  stateHash(): number {
    let h = 2166136261;
    const mixNum = (n: number) => {
      h ^= n >>> 0;
      h = Math.imul(h, 16777619) >>> 0;
    };
    const mixStr = (s: string) => {
      for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 16777619) >>> 0;
      }
    };

    mixNum(this.tick);
    mixNum(Math.round(this.now * 1e6));
    const ordered = [...this.players.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    mixNum(ordered.length);
    for (const p of ordered) {
      mixStr(p.id);
      mixNum(p.stateHash());
    }
    mixNum(this.spells.stateHash());
    mixNum(this.monsters.stateHash());
    return h >>> 0;
  }
}

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
