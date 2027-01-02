/**
 * Detailed simulation of one world event near players (`packages/shared/src/npcSim.ts`): the traveller, their guards and
 * the gang walk, chase and fight each other and the players. Built from an `EventState` and exported back into it,
 * so the fight survives a restart and can be handed back to the coarse rules when everyone leaves.
 * Pure TypeScript, deterministic from the event seed.
 */
import { computeDamage, isHit, type Damageable, type DamageResult, type HitReaction } from './combat.ts';
import type { Gang, Traveller } from './livingWorld/cast.ts';
import {
  beginStandoff,
  CONVOY,
  decideFate,
  eventPosition,
  isFighting,
  pointAlong,
  ROLE_STATS,
  roadById,
  type EventResult,
  type EventState,
  type MemberState,
} from './livingWorld/convoy.ts';
import { hashSeed } from './livingWorld/npcBrain.ts';
import type { NpcAnim, NpcRole, NpcSide, NpcSnapshot } from './protocol.ts';
import { SeededRNG } from './rng.ts';
import { getWalkableSurfaceHeight } from './terrainMath.ts';
import type { HorizontalResolver } from './walkPhysics.ts';
import { getWalkableWaterDepth } from './worldWater.ts';

/** Provisional numbers (tạm). */
const AI = {
  /** The gang breaks cover when the traveller is this close (m). */
  ambushRange: 26,
  /** Bandits turn on players this close who are not with them (m). */
  playerAggro: 14,
  /** Fighters give up a player who runs further than this from the event (m). */
  leash: 70,
  windup: 0.55,
  recover: 0.35,
  cooldown: 2.1,
  retarget: 0.6,
  /** A bandit next to the undefended traveller needs this long to seize them (s). */
  seizeSeconds: 5,
  seizeRange: 3,
  escortRange: 45,
  /** Escorting counts like this much damage per second. */
  escortPerSecond: 6,
  /** Damage to a side that is taken for a stray blow, plus a share of the damage done to its enemies. */
  forgiven: 120,
  forgivenShare: 0.5,
  arc: Math.PI * 0.7,
} as const;

/** What the event needs to know about a player. */
export interface EventPlayer extends Damageable {
  /** Key of their contribution; guests have none. */
  readonly characterId: string | null;
  readonly name: string;
}

export type NpcSimEvent =
  | { readonly type: 'npcSlash'; readonly npcId: string; readonly x: number; readonly y: number; readonly z: number; readonly yaw: number; readonly range: number; readonly arc: number }
  | { readonly type: 'npcHitPlayer'; readonly npcId: string; readonly playerId: string; readonly damage: number; readonly blocked: boolean; readonly dirX: number; readonly dirZ: number }
  | { readonly type: 'npcDamaged'; readonly attackerId: string; readonly npcId: string; readonly damage: number; readonly killed: boolean };

class Fighter implements Damageable {
  readonly kind = 'npc' as const;
  readonly radius = 0.4;
  readonly height = 1.75;
  readonly reduction = 0;
  readonly defense: number;
  readonly vitals: { hp: number; maxHp: number };
  x = 0;
  y = 0;
  z = 0;
  yaw = 0;
  anim: NpcAnim = 'idle';
  /** Seconds left in the current windup / recovery / stagger. */
  busy = 0;
  striking = false;
  cooldown: number;
  retargetIn = 0;
  target: Fighter | EventPlayer | null = null;

  constructor(
    readonly id: string,
    readonly name: string,
    readonly role: NpcRole,
    readonly side: NpcSide,
    hp: number,
    rng: SeededRNG,
  ) {
    const stats = ROLE_STATS[role];
    this.defense = stats.defense;
    this.vitals = { hp, maxHp: stats.hp };
    this.cooldown = rng.range(0, 1);
  }

  get alive(): boolean {
    return this.vitals.hp > 0;
  }
}

const enemyOf = (side: NpcSide): NpcSide => (side === 'gang' ? 'convoy' : 'gang');

const distance = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);

export class EventSim {
  readonly fighters: Fighter[];
  /** Set once the event has been decided here. */
  result: EventResult | null = null;
  /** Guests who made common cause with a side; characters are remembered in the event state. */
  private readonly guestAllies = new Map<string, NpcSide>();
  /** Damage done to each side here, by player id. */
  private readonly harm: Record<NpcSide, Map<string, number>> = { convoy: new Map(), gang: new Map() };
  /** Players a side has come to see as attackers. */
  private readonly hostileTo: Record<NpcSide, Set<string>> = { convoy: new Set(), gang: new Set() };
  private readonly byId = new Map<string, Fighter>();
  private readonly rng: SeededRNG;
  /** How well each side fights today; keeps even forces from always ending the same way. */
  private readonly form: Readonly<Record<NpcSide, number>>;
  /** Nobody to protect in a camp. */
  private readonly vip: Fighter | null;
  /** Where a captive or a camp is. */
  private readonly ground: { readonly x: number; readonly z: number };
  private travelled: number;
  private fighting: boolean;
  private seizing = 0;
  private events: NpcSimEvent[] = [];

  constructor(
    readonly state: EventState,
    private readonly traveller: Traveller | null,
    private readonly gang: Gang | null,
    private readonly worldSeed: number,
    private readonly colliders: HorizontalResolver | null,
    now: number,
  ) {
    this.rng = new SeededRNG(hashSeed(state.seed, 'fight'));
    this.form = { convoy: this.rng.range(0.75, 1.3), gang: this.rng.range(0.75, 1.3) };
    this.travelled = Math.min((now - state.startedAt) * CONVOY.speed, state.gangId ? state.ambushAt : Infinity);
    this.fighting = isFighting(state) && state.kind === 'convoy';
    const at = eventPosition(state, now);
    let i = 0;
    this.fighters = state.members.map((m) => {
      const f = new Fighter(m.id, m.name, m.role, m.side, m.hp, this.rng);
      const home = m.x !== undefined && m.z !== undefined ? { x: m.x, z: m.z } : this.placeFor(m, i++, at);
      f.x = home.x;
      f.z = home.z;
      f.y = getWalkableSurfaceHeight(f.x, f.z, worldSeed);
      f.yaw = at.yaw;
      if (!f.alive) f.anim = 'dead';
      this.byId.set(f.id, f);
      return f;
    });
    this.vip = this.fighters.find((f) => f.role === 'vip') ?? null;
    this.ground = { x: at.x, z: at.z };
  }

  private placeFor(m: MemberState, index: number, at: { x: number; z: number; yaw: number }): { x: number; z: number } {
    if (m.side === 'convoy') return this.formation(index, at);
    if (this.state.kind !== 'convoy') {
      const a = (index / this.state.members.length) * Math.PI * 2;
      return { x: at.x + Math.sin(a) * 6, z: at.z + Math.cos(a) * 6 };
    }
    // Hidden on both sides of the road, a little ahead of the ambush point.
    const p = pointAlong(this.state.road, this.state.ambushAt + 12);
    const side = index % 2 === 0 ? 1 : -1;
    const out = 16 + (index % 3) * 3;
    return { x: p.x + Math.cos(p.yaw) * out * side + Math.sin(p.yaw) * index, z: p.z - Math.sin(p.yaw) * out * side + Math.cos(p.yaw) * index };
  }

  /** Traveller in the middle, guards around. */
  private formation(index: number, at: { x: number; z: number; yaw: number }): { x: number; z: number } {
    if (index === 0) return { x: at.x, z: at.z };
    const guards = this.state.members.filter((m) => m.role === 'guard').length;
    const a = at.yaw + ((index - 1) / guards) * Math.PI * 2;
    const r = 3.2 + Math.max(0, guards - CONVOY.guards) * 0.3;
    return { x: at.x + Math.sin(a) * r, z: at.z + Math.cos(a) * r };
  }

  get center(): { x: number; z: number } {
    return this.vip ?? this.ground;
  }

  get underAttack(): boolean {
    return this.fighting || this.state.kind !== 'convoy';
  }

  get(id: string): Fighter | undefined {
    return this.byId.get(id);
  }

  /** Living NPCs as targets for the players' attacks. */
  targets(): Damageable[] {
    return this.fighters.filter((f) => f.alive);
  }

  snapshots(): NpcSnapshot[] {
    return this.fighters.map((f) => ({
      id: f.id,
      name: f.name,
      role: f.role,
      side: f.side,
      x: f.x,
      y: f.y,
      z: f.z,
      yaw: f.yaw,
      hp: f.vitals.hp,
      maxHp: f.vitals.maxHp,
      alive: f.alive,
      anim: f.anim,
    }));
  }

  /** Writes the fight back into the event state. */
  export(): EventState {
    this.state.members = this.fighters.map((f) => ({
      id: f.id,
      name: f.name,
      role: f.role,
      side: f.side,
      hp: Math.round(f.vitals.hp * 10) / 10,
      // Members on the march are placed by the road again.
      ...(this.underAttack ? { x: Math.round(f.x * 100) / 100, z: Math.round(f.z * 100) / 100 } : {}),
    }));
    return this.state;
  }

  // ------------------------------------------------------------------------- players' deeds

  allyOf(p: EventPlayer): NpcSide | undefined {
    return p.characterId ? this.state.contributions[p.characterId]?.joined : this.guestAllies.get(p.id);
  }

  ally(p: EventPlayer, side: NpcSide): void {
    if (p.characterId) (this.state.contributions[p.characterId] ??= { name: p.name, convoy: 0, gang: 0 }).joined = side;
    else this.guestAllies.set(p.id, side);
    this.hostileTo[side].delete(p.id);
    this.harm[side].delete(p.id);
    for (const f of this.fighters) f.retargetIn = 0;
  }

  /** Whether this player has attacked `side` in this event. */
  hasHurt(playerId: string, side: NpcSide): boolean {
    return this.hostileTo[side].has(playerId);
  }

  private credit(player: EventPlayer | undefined, side: NpcSide, amount: number): void {
    if (!player?.characterId || amount <= 0) return;
    const c = (this.state.contributions[player.characterId] ??= { name: player.name, convoy: 0, gang: 0 });
    c[side] += amount;
  }

  /** Damage from a player's attack, already reduced by defence. `reaction` is null for burns. */
  hit(npcId: string, damage: number, reaction: HitReaction | null, player: EventPlayer): DamageResult | null {
    const f = this.byId.get(npcId);
    if (!f?.alive || this.result) return null;
    const dealt = Math.min(f.vitals.hp, damage);
    this.credit(player, enemyOf(f.side), dealt);
    this.harm[f.side].set(player.id, (this.harm[f.side].get(player.id) ?? 0) + dealt);
    this.judgePlayer(player, f.side);
    return this.wound(f, dealt, reaction, player.characterId);
  }

  /** Swinging into a melee hits friends too; a side only turns on someone who clearly means it. */
  private judgePlayer(player: EventPlayer, side: NpcSide): void {
    const harm = this.harm[side].get(player.id) ?? 0;
    const help = this.harm[enemyOf(side)].get(player.id) ?? 0;
    if (this.hostileTo[side].has(player.id) || harm <= AI.forgiven + help * AI.forgivenShare) return;
    this.hostileTo[side].add(player.id);
    if (this.allyOf(player) === side) {
      if (player.characterId) delete this.state.contributions[player.characterId].joined;
      else this.guestAllies.delete(player.id);
    }
    for (const f of this.fighters) if (f.side === side) f.retargetIn = 0;
  }

  private wound(f: Fighter, damage: number, reaction: HitReaction | null, killerCharacter: string | null): DamageResult {
    f.vitals.hp = Math.max(0, f.vitals.hp - damage);
    if (!f.alive) {
      f.anim = 'dead';
      f.target = null;
      f.striking = false;
      if (f === this.vip) {
        this.result = { outcome: 'killed', costly: true, killer: killerCharacter, reason: killerCharacter ? 'bị người chơi hạ' : 'ngã xuống giữa trận' };
      }
    } else if (reaction !== null && (reaction !== 'flinch' || !f.striking)) {
      f.anim = 'hit';
      f.striking = false;
      f.busy = Math.max(f.busy, reaction === 'flinch' ? 0.2 : reaction === 'stun' ? 0.6 : 1);
    }
    return { damage, hp: f.vitals.hp, killed: !f.alive };
  }

  private startFight(): void {
    this.fighting = true;
    for (const f of this.fighters) f.retargetIn = 0;
  }

  // ------------------------------------------------------------------------- one tick

  step(dt: number, now: number, players: readonly EventPlayer[]): NpcSimEvent[] {
    this.events = [];
    const out = this.events;
    if (this.result) return out;

    if (this.state.kind === 'convoy' && !this.fighting) this.march(dt, players);
    const { vip } = this;
    for (const p of players) {
      if (vip && p.alive && this.allyOf(p) !== 'gang' && !this.hostileTo.convoy.has(p.id) && distance(p, vip) <= AI.escortRange) {
        this.credit(p, 'convoy', AI.escortPerSecond * dt);
      }
    }
    for (const f of this.fighters) if (f.alive) this.act(f, dt, players);
    this.separate();
    this.judge(dt, players);
    if (this.result) for (const f of this.fighters) if (f.alive) f.anim = 'idle';
    // While someone plays the event out, the unattended deadline waits.
    if (this.fighting) beginStandoff(this.state, now);
    return out;
  }

  private march(dt: number, players: readonly EventPlayer[]): void {
    if (players.some((p) => p.alive && this.hostileTo.convoy.has(p.id) && distance(p, this.center) < 40)) {
      // Under a raid the convoy halts; its schedule moves back accordingly.
      this.state.startedAt += dt;
      return;
    }
    this.travelled += CONVOY.speed * dt;
    const { length } = roadById(this.state.road);
    if (this.state.gangId && this.travelled >= this.state.ambushAt - AI.ambushRange) {
      // The state's clock and the walked distance agree until here; the fight continues from the members' positions.
      this.startFight();
    } else if (!this.state.gangId && this.travelled >= length) {
      this.result = { outcome: 'arrived', costly: false, killer: null, reason: 'đường đi yên ổn' };
    }
  }

  private act(f: Fighter, dt: number, players: readonly EventPlayer[]): void {
    f.cooldown = Math.max(0, f.cooldown - dt);
    if (f.busy > 0) {
      f.busy -= dt;
      if (f.busy <= 0 && f.striking) this.strike(f);
      return;
    }
    if (f.role === 'vip') {
      this.actTraveller(f, dt);
      return;
    }
    f.retargetIn -= dt;
    if (f.retargetIn <= 0 || !f.target?.alive) {
      f.target = this.pickTarget(f, players);
      f.retargetIn = AI.retarget;
    }
    const { target } = f;
    if (!target) {
      this.rest(f, dt);
      return;
    }
    const { range, speed } = ROLE_STATS[f.role];
    const d = distance(f, target);
    this.face(f, target.x - f.x, target.z - f.z, dt);
    if (d - target.radius > range * 0.85) {
      this.walk(f, target.x - f.x, target.z - f.z, speed, dt);
      f.anim = 'run';
    } else if (f.cooldown <= 0) {
      f.striking = true;
      f.busy = AI.windup;
      f.anim = 'windup';
    } else f.anim = 'idle';
  }

  private actTraveller(f: Fighter, dt: number): void {
    if (this.state.kind === 'rescue') {
      f.anim = 'captive';
      return;
    }
    if (this.fighting) {
      f.anim = this.seizing > 0 ? 'captive' : 'idle';
      return;
    }
    this.follow(f, pointAlong(this.state.road, this.travelled), dt);
  }

  /** Nobody to fight: keep formation, or lie in wait. */
  private rest(f: Fighter, dt: number): void {
    const { vip } = this;
    if (f.side === 'gang' && this.fighting && vip?.alive) {
      // Only the traveller is left: close in to seize them.
      if (distance(f, vip) > AI.seizeRange * 0.6) {
        this.walk(f, vip.x - f.x, vip.z - f.z, ROLE_STATS[f.role].speed, dt);
        f.anim = 'run';
      } else f.anim = 'idle';
    } else if (f.side === 'convoy' && this.state.kind === 'convoy') {
      const index = this.fighters.filter((o) => o.side === 'convoy').indexOf(f);
      this.follow(f, this.formation(index, this.fighting ? { ...this.center, yaw: 0 } : pointAlong(this.state.road, this.travelled)), dt);
    } else f.anim = 'idle';
  }

  private follow(f: Fighter, to: { x: number; z: number }, dt: number): void {
    const d = distance(f, to);
    if (d < 0.25) {
      f.anim = 'idle';
      return;
    }
    this.face(f, to.x - f.x, to.z - f.z, dt);
    this.walk(f, to.x - f.x, to.z - f.z, Math.min(d / dt, d > 2 ? ROLE_STATS[f.role].speed : CONVOY.speed), dt);
    f.anim = d > 2 ? 'run' : 'walk';
  }

  private pickTarget(f: Fighter, players: readonly EventPlayer[]): Fighter | EventPlayer | null {
    const home = this.center;
    let best: Fighter | EventPlayer | null = null;
    let bestScore = Infinity;
    const consider = (t: Fighter | EventPlayer, bias: number) => {
      const score = distance(f, t) + bias;
      if (score < bestScore) {
        best = t;
        bestScore = score;
      }
    };
    if (this.fighting) for (const o of this.fighters) if (o.alive && o.side !== f.side && o.role !== 'vip') consider(o, 0);
    const active = this.fighting || f.side === 'convoy' || this.state.kind !== 'convoy';
    for (const p of players) {
      if (!p.alive || this.allyOf(p) === f.side || distance(p, home) > AI.leash) continue;
      const provoked = this.hostileTo[f.side].has(p.id);
      const enemy = provoked || this.allyOf(p) !== undefined || (f.side === 'gang' && active && distance(p, f) <= AI.playerAggro);
      // Whoever joined the other side is a target once the fight is on; provocation always counts.
      if (enemy && (provoked || active)) consider(p, provoked ? -3 : 2);
    }
    return best;
  }

  private strike(f: Fighter): void {
    f.striking = false;
    f.busy = AI.recover;
    f.anim = 'attack';
    f.cooldown = AI.cooldown * this.rng.range(0.85, 1.25);
    const { range } = ROLE_STATS[f.role];
    const base = ROLE_STATS[f.role].damage * this.form[f.side] * this.rng.range(0.85, 1.15);
    this.events.push({ type: 'npcSlash', npcId: f.id, x: f.x, y: f.y, z: f.z, yaw: f.yaw, range, arc: AI.arc });
    const t = f.target;
    if (!t || !isHit(f, f.yaw, { range: range + 0.4, arc: AI.arc }, t)) return;
    if (t instanceof Fighter) {
      const { amount } = computeDamage({ base, targetDef: t.defense });
      const res = this.wound(t, Math.min(t.vitals.hp, amount), 'flinch', null);
      this.events.push({ type: 'npcDamaged', attackerId: f.id, npcId: t.id, damage: amount, killed: res.killed });
    } else if (!t.invulnerable) {
      const hit = computeDamage({ base, targetDef: t.defense, reduction: t.reduction });
      const d = distance(f, t) || 1;
      this.events.push({ type: 'npcHitPlayer', npcId: f.id, playerId: t.id, damage: hit.amount, blocked: hit.blocked, dirX: (t.x - f.x) / d, dirZ: (t.z - f.z) / d });
    }
  }

  private judge(dt: number, players: readonly EventPlayer[]): void {
    if (this.result) return;
    const { vip } = this;
    const gangLeft = this.fighters.filter((f) => f.side === 'gang' && f.alive);
    const guards = this.fighters.filter((f) => f.role === 'guard');
    const guardsLeft = guards.filter((f) => f.alive).length;
    if (this.state.gangId && gangLeft.length === 0) {
      const hurt = vip !== null && vip.vitals.hp < vip.vitals.maxHp * 0.6;
      const costly = this.state.kind === 'rescue' || guardsLeft * 2 < guards.length || hurt;
      this.result = { outcome: 'saved', costly, killer: null, reason: 'kẻ tấn công bị đánh bại' };
      return;
    }
    if (!vip) return;
    const seizing = this.fighting && guardsLeft === 0 && gangLeft.some((f) => f.busy <= 0 && !f.target && distance(f, vip) <= AI.seizeRange);
    this.seizing = seizing ? this.seizing + dt : 0;
    if (this.seizing >= AI.seizeSeconds) {
      const near = players.filter((p) => p.alive && this.allyOf(p) !== 'gang' && distance(p, vip) < 60).length;
      const fate = decideFate(this.gang!.personality, this.traveller!.personality, hashSeed(this.state.seed, 'fate'), near);
      this.result = { outcome: fate.choice, costly: true, killer: null, reason: fate.because.join(', ') };
    }
  }

  // ------------------------------------------------------------------------- moving about

  private face(f: Fighter, dx: number, dz: number, dt: number): void {
    const diff = Math.atan2(dx, dz) - f.yaw;
    f.yaw += Math.atan2(Math.sin(diff), Math.cos(diff)) * Math.min(1, dt * 9);
  }

  private walk(f: Fighter, dx: number, dz: number, speed: number, dt: number): void {
    const d = Math.hypot(dx, dz);
    if (d < 1e-4) return;
    this.place(f, f.x + (dx / d) * speed * dt, f.z + (dz / d) * speed * dt);
  }

  private place(f: Fighter, x: number, z: number): void {
    if (getWalkableWaterDepth(x, z, this.worldSeed) > 0.8) return;
    const p = { x, y: f.y, z };
    this.colliders?.resolveHorizontal(p, f.radius, f.height);
    f.x = p.x;
    f.z = p.z;
    f.y = getWalkableSurfaceHeight(f.x, f.z, this.worldSeed);
  }

  /** Keeps bodies from standing inside each other. */
  private separate(): void {
    const living = this.fighters.filter((f) => f.alive);
    for (let i = 0; i < living.length; i++) {
      for (let j = i + 1; j < living.length; j++) {
        const [a, b] = [living[i], living[j]];
        const d = distance(a, b);
        const overlap = 0.9 - d;
        if (overlap <= 0) continue;
        const [ux, uz] = d > 1e-3 ? [(b.x - a.x) / d, (b.z - a.z) / d] : [Math.sin(i), Math.cos(i)];
        if (a.role !== 'vip') this.place(a, a.x - ux * overlap * 0.5, a.z - uz * overlap * 0.5);
        if (b.role !== 'vip') this.place(b, b.x + ux * overlap * 0.5, b.z + uz * overlap * 0.5);
      }
    }
  }
}
