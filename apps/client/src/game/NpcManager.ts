/**
 * NPCs that patrol the city's waypoint graph, have HP, react to hits (GDD Ch.4 "Phản ứng khi trúng đòn")
 * and respawn after being defeated.
 */
import * as THREE from 'three';
import { SeededRNG } from '@shared/rng';
import type { ColliderGrid } from '@shared/collision';
import type { WaypointNode } from '@shared/types';
import { getWalkableSurfaceHeight } from '@shared/terrainMath';
import { isDeepWater } from '@shared/worldWater';
import {
  applyDamage,
  computeDamage,
  ENVIRONMENT_ATTACKER_ID,
  isHit,
  NPC_ATTACK,
  type AttackerId,
  type Damageable,
  type DamageableKind,
  type DamageResult,
  type HitReaction,
} from '@shared/combat';
import { Humanoid, variedColors, type HumanoidColors } from './Humanoid';
import type { HandTool } from './handTools';
import type { Folk, Outfit } from './humanoidMeshes';
import type { Combatant, CombatantSource } from './CombatWorld';
import type { CombatFeel } from './CombatFeel';
import type { JobKind } from '@shared/worldTownLife';
import { caveSight } from '@shared/structurePlans';
import type { BrainHost, TownBrain } from '@shared/townBrain';

/** `job`: following the town schedule (NpcLife); `home`: indoors, invisible. */
type NpcState = 'walk' | 'wait' | 'flinch' | 'knockdown' | 'dead' | 'chase' | 'windup' | 'recover' | 'job' | 'home';

/** What NPCs attack. Implemented by the player controller. */
export interface NpcTarget {
  x: number;
  z: number;
  y: number;
  radius: number;
  alive: boolean;
  /** Flat DEF stat of the target (0 when unarmored). */
  readonly defense: number;
  /** Returns true if the hit connected (false when dodged / invulnerable). */
  receiveHit(damage: number, dirX: number, dirZ: number, knockback?: number, reaction?: HitReaction, element?: string, blocked?: boolean): boolean;
}

export interface NpcRole {
  role: string;
  hp: number;
  /** Base damage of this NPC's melee swing. */
  attack: number;
  reduction: number;
  level: number;
  height: number;
  colors: HumanoidColors;
  /** Brutes (orcs, ogres) are drawn wider. */
  bulk?: number;
  /** Guards join a fight when a nearby NPC is attacked. */
  guard?: boolean;
  outfit?: Outfit;
  folk?: Folk;
  /** One of many alike: skin, hair and (without a uniform) clothes vary from person to person. */
  varied?: 'skin' | 'all';
  /** Tool of the trade or weapon. */
  tool?: HandTool;
}

export const HUB_ROLES: NpcRole[] = [
  { role: 'Cư dân', outfit: 'citizen', varied: 'all', hp: 90, attack: 7, reduction: 0, level: 1, height: 1.72, colors: { skin: 0xe0b48f, shirt: 0x8b6f9c, pants: 0x4a4a5c, hair: 0x3b2a20 } },
  { role: 'Thương nhân', outfit: 'merchant', varied: 'all', hp: 110, attack: 6, reduction: 0.05, level: 2, height: 1.7, colors: { skin: 0xd9a77c, shirt: 0xd99a3a, pants: 0x5b4636, hair: 0x2a1d17 } },
  { role: 'Nông dân', outfit: 'farmer', tool: 'hoe', varied: 'all', hp: 100, attack: 8, reduction: 0, level: 1, height: 1.76, colors: { skin: 0xc99870, shirt: 0xb8a35a, pants: 0x6b5a3a, hair: 0x6a4a2a } },
  { role: 'Thợ rèn', outfit: 'smith', tool: 'hammer', varied: 'skin', hp: 140, attack: 15, reduction: 0.1, level: 3, height: 1.82, colors: { skin: 0xb9855f, shirt: 0x6a3b32, pants: 0x2f2f35, hair: 0x1a1412 } },
  { role: 'Lính gác', outfit: 'guard', tool: 'spear', varied: 'skin', hp: 190, attack: 18, reduction: 0.2, level: 5, height: 1.85, colors: { skin: 0xe0b48f, shirt: 0x3d5f8f, pants: 0x2d3340, hair: 0x7a5a30 }, guard: true },
];

export interface NpcManagerOptions {
  count?: number;
  roles?: NpcRole[];
  idPrefix?: string;
  /** Town life: one entry per NPC (job, slot, role, title). Replaces count / roles. */
  brain?: TownBrain<Npc>;
  jobs?: Array<{ job: JobKind; slot: number; role: NpcRole; title: string }>;
}

/** Town NPCs farther than this from the camera are not drawn. */
const DRAW_DISTANCE = 130;

const NPC_COUNT = 18;
/** Radians of the walk cycle per metre (TownBrain advances the phase at the same rate). */
const WALK_RATE = 5;
const RUN_RATE = 3.2;
const RESPAWN_SECONDS = 10;
const NPC_RADIUS = 0.38;
const KNOCKDOWN_SECONDS = 1.5;
const FLINCH_SECONDS = 0.38;
const STUN_SECONDS = 0.9;

export class Npc implements Damageable {
  readonly id: string;
  readonly kind: DamageableKind = 'npc';
  readonly name: string;
  readonly role: NpcRole;
  readonly radius = NPC_RADIUS;
  readonly humanoid: Humanoid;
  readonly vitals: { hp: number; maxHp: number };

  x = 0;
  z = 0;
  y = 0;
  yaw = 0;
  state: NpcState = 'walk';
  stateTime = 0;
  stateDuration = 0;
  speed = 1.3;
  targetId = '';
  prevId = '';
  vx = 0;
  vz = 0;
  walkPhase = 0;
  flash = 0;
  hitFlash = 0;
  hitFlashR = 1;
  hitFlashG = 1;
  hitFlashB = 1;
  deadTime = 0;
  lastHitAt = -999;
  stuckTimer = 0;
  lastDist = Infinity;
  /** True once provoked: chases and attacks the player. */
  hostile = false;
  attackCd = 0;
  swungThisAttack = false;

  readonly plate: HTMLDivElement;
  readonly barWrap: HTMLDivElement;
  readonly barFill: HTMLDivElement;
  private bubble: HTMLDivElement | null = null;
  bubbleUntil = 0;

  constructor(id: string, name: string, role: NpcRole) {
    this.id = id;
    this.name = name;
    this.role = role;
    const variant = hashStr(id) % 12;
    const colors = role.varied ? variedColors(role.colors, variant, role.varied === 'all') : role.colors;
    this.humanoid = new Humanoid(role.height, colors, { bulk: role.bulk, outfit: role.outfit, folk: role.folk, variant, tool: role.tool });
    this.vitals = { hp: role.hp, maxHp: role.hp };

    this.plate = document.createElement('div');
    this.plate.className = 'nameplate';
    const label = document.createElement('div');
    label.textContent = `${name} · Lv.${role.level}`;
    this.barWrap = document.createElement('div');
    this.barWrap.className = 'nameplate-bar';
    this.barWrap.style.width = '3.6rem';
    this.barFill = document.createElement('div');
    this.barWrap.appendChild(this.barFill);
    this.plate.append(label, this.barWrap);
  }

  /** Speech bubble above the head for a few seconds. */
  say(text: string, now: number, seconds = 3.5): void {
    if (!this.bubble) {
      this.bubble = document.createElement('div');
      this.bubble.className = 'bubble';
      this.plate.prepend(this.bubble);
    }
    this.bubble.textContent = text;
    this.bubble.style.display = 'block';
    this.bubbleUntil = now + seconds;
  }

  updateBubble(now: number): void {
    if (this.bubble && now > this.bubbleUntil) this.bubble.style.display = 'none';
  }

  get alive(): boolean {
    return this.state !== 'dead' && this.state !== 'home';
  }

  get height(): number {
    return this.role.height;
  }

  get defense(): number {
    return 0;
  }

  get reduction(): number {
    return this.role.reduction;
  }

  setHitFlash(intensity: number, r: number, g: number, b: number): void {
    this.hitFlash = intensity;
    this.hitFlashR = r;
    this.hitFlashG = g;
    this.hitFlashB = b;
    if (intensity > 0.01) this.humanoid.setFlashColor(intensity, r, g, b);
    else this.humanoid.setFlash(this.flash);
  }
}

export interface HitInfo {
  npc: Npc;
  result: DamageResult;
}

export class NpcManager implements CombatantSource {
  readonly group = new THREE.Group();
  readonly npcs: Npc[] = [];

  get combatants(): readonly Combatant[] {
    return this.npcs;
  }

  owns(t: Combatant): boolean {
    return t instanceof Npc;
  }
  private readonly nodes = new Map<string, WaypointNode>();
  private readonly brain: TownBrain<Npc> | null;
  private readonly host: BrainHost<Npc>;
  private readonly rng: SeededRNG;
  private readonly layer: HTMLDivElement;
  private readonly tmp = new THREE.Vector3();
  private feel: CombatFeel | null = null;

  setFeel(feel: CombatFeel): void {
    this.feel = feel;
  }

  constructor(
    waypoints: WaypointNode[],
    private readonly seed: number,
    private readonly colliders: ColliderGrid,
    overlayParent: HTMLElement,
    opts: NpcManagerOptions = {},
  ) {
    for (const w of waypoints) this.nodes.set(w.id, w);
    this.rng = new SeededRNG((seed ^ 0x9e3779b1 ^ hashStr(opts.idPrefix ?? '')) >>> 0);
    const roles = opts.roles ?? HUB_ROLES;
    const count = opts.jobs?.length ?? opts.count ?? NPC_COUNT;
    const prefix = opts.idPrefix ?? 'npc';
    this.brain = opts.brain ?? null;
    this.host = {
      collide: (n) => this.collide(n),
      setHidden: (n, hidden) => {
        n.state = hidden ? 'home' : 'job';
        n.stateTime = 0;
        n.humanoid.group.visible = !hidden;
      },
    };

    this.layer = document.createElement('div');
    this.layer.style.cssText = 'position:fixed;inset:0;pointer-events:none;overflow:hidden;z-index:14;';
    overlayParent.appendChild(this.layer);

    for (let i = 0; i < count; i++) {
      const spec = opts.jobs?.[i];
      const role = spec?.role ?? roles[i % roles.length];
      const npc = new Npc(`${prefix}_${i}`, spec?.title ?? role.role, role);
      if (spec && this.brain) this.brain.assign(npc, spec.job, spec.slot);
      npc.speed = this.rng.range(1.1, 1.6);
      this.place(npc);
      this.group.add(npc.humanoid.group);
      this.layer.appendChild(npc.plate);
      this.npcs.push(npc);
    }
  }

  /** (Re)spawns an NPC at a random waypoint with full HP. */
  private place(npc: Npc): void {
    const ids = [...this.nodes.keys()];
    const start = this.nodes.get(this.rng.pick(ids))!;
    npc.x = start.x + this.rng.range(-1.5, 1.5);
    npc.z = start.z + this.rng.range(-1.5, 1.5);
    npc.vitals.hp = npc.vitals.maxHp;
    npc.vx = npc.vz = 0;
    npc.flash = 0;
    npc.deadTime = 0;
    npc.hostile = false;
    npc.attackCd = 0;
    npc.prevId = '';
    npc.targetId = start.id;
    this.pickNextTarget(npc);
    this.setState(npc, 'walk', 0);
    if (this.brain?.jobOf(npc)) {
      this.brain.reset(npc);
      this.brain.init(npc);
      this.setState(npc, 'job', 0);
      npc.humanoid.resetPose();
    }
    npc.humanoid.group.visible = true;
    npc.humanoid.group.scale.setScalar(npc.role.height / 1.75);
    npc.humanoid.body.rotation.x = 0;
    npc.humanoid.setFlash(0);
    npc.y = getWalkableSurfaceHeight(npc.x, npc.z, this.seed);
    this.syncTransform(npc);
  }

  private setState(npc: Npc, state: NpcState, duration: number): void {
    npc.state = state;
    npc.stateTime = 0;
    npc.stateDuration = duration;
  }

  private pickNextTarget(npc: Npc): void {
    const cur = this.nodes.get(npc.targetId);
    if (!cur) return;
    let options = cur.neighbors.filter((n) => n !== npc.prevId && this.nodes.has(n));
    if (options.length === 0) options = cur.neighbors.filter((n) => this.nodes.has(n));
    npc.prevId = npc.targetId;
    npc.targetId = options.length ? this.rng.pick(options) : npc.targetId;
    npc.stuckTimer = 0;
    npc.lastDist = Infinity;
  }

  /**
   * Applies a resolved hit to an NPC: damage, hit reaction and knockback.
   * (dirX, dirZ) is the unit vector pointing from the attacker to the NPC.
   */
  applyHit(
    target: Combatant,
    damage: number,
    reaction: HitReaction,
    dirX: number,
    dirZ: number,
    knockback: number,
    now: number,
    _attackerId: AttackerId = ENVIRONMENT_ATTACKER_ID,
    blocked = false,
  ): HitInfo {
    const npc = target as Npc;
    if (blocked) {
      // Blocked by DEF: no damage, no flinch/knockdown, no knockback, no interruption.
      npc.lastHitAt = now;
      npc.hostile = true;
      for (const o of this.npcs) {
        if (o !== npc && o.alive && o.role.guard && Math.hypot(o.x - npc.x, o.z - npc.z) < NPC_ATTACK.guardAlertRadius) {
          o.hostile = true;
        }
      }
      return { npc, result: { damage: 0, hp: npc.vitals.hp, killed: false } };
    }
    npc.humanoid.resetPose();
    this.brain?.reset(npc);
    const result = applyDamage(npc.vitals, damage);
    npc.lastHitAt = now;
    npc.flash = 1;
    npc.hostile = true;
    npc.humanoid.armR.rotation.x = 0;
    // Guards nearby join in.
    for (const o of this.npcs) {
      if (o !== npc && o.alive && o.role.guard && Math.hypot(o.x - npc.x, o.z - npc.z) < NPC_ATTACK.guardAlertRadius) {
        o.hostile = true;
      }
    }
    npc.vx = dirX * knockback;
    npc.vz = dirZ * knockback;
    // Face the attacker.
    npc.yaw = Math.atan2(-dirX, -dirZ);

    if (result.killed) {
      npc.hostile = false;
      this.setState(npc, 'dead', 0);
      npc.deadTime = 0;
      npc.vx = dirX * Math.max(knockback, 5);
      npc.vz = dirZ * Math.max(knockback, 5);
    } else if (reaction === 'knockdown') {
      this.setState(npc, 'knockdown', KNOCKDOWN_SECONDS);
    } else if (reaction === 'stun') {
      this.setState(npc, 'flinch', STUN_SECONDS);
    } else {
      this.setState(npc, 'flinch', FLINCH_SECONDS);
    }
    return { npc, result };
  }

  /**
   * Damage that does NOT play a hit reaction (burning, flame-stream ticks). The NPC still turns hostile
   * and dies normally, but it is not stun-locked by every tick.
   */
  applyDot(target: Combatant, damage: number, now: number, _attackerId: AttackerId = ENVIRONMENT_ATTACKER_ID): DamageResult {
    const npc = target as Npc;
    const result = applyDamage(npc.vitals, damage);
    npc.lastHitAt = now;
    npc.flash = Math.max(npc.flash, 0.5);
    if (result.killed) {
      npc.hostile = false;
      this.setState(npc, 'dead', 0);
      npc.deadTime = 0;
    } else {
      npc.hostile = true;
    }
    return result;
  }

  /** Shows / hides the NPCs and their name plates (towns far from the player are hidden). */
  setVisible(v: boolean): void {
    this.group.visible = v;
    this.layer.style.display = v ? 'block' : 'none';
  }

  update(dt: number, now: number, camera: THREE.PerspectiveCamera, target: NpcTarget): void {
    for (const npc of this.npcs) {
      this.updateNpc(npc, dt, target, now);
      this.syncTransform(npc);
      if (this.brain) {
        const far = (npc.x - camera.position.x) ** 2 + (npc.z - camera.position.z) ** 2 > DRAW_DISTANCE * DRAW_DISTANCE;
        npc.humanoid.group.visible = npc.state !== 'home' && !far;
      }
    }
    this.updateOverlays(camera, now);
  }

  /** Where an NPC goes back to after a fight / hit reaction: its schedule, or plain patrolling. */
  private calmState(npc: Npc): NpcState {
    return this.brain?.jobOf(npc) ? 'job' : 'walk';
  }

  private updateNpc(npc: Npc, dt: number, target: NpcTarget, now: number): void {
    npc.stateTime += dt;
    npc.attackCd = Math.max(0, npc.attackCd - dt);
    npc.flash = Math.max(0, npc.flash - dt * 4);
    if (this.feel?.suppressTargetFlash) {
      npc.humanoid.setFlash(0);
    } else if (npc.hitFlash > 0.01) {
      npc.humanoid.setFlashColor(npc.hitFlash, npc.hitFlashR, npc.hitFlashG, npc.hitFlashB);
    } else {
      npc.humanoid.setFlash(npc.flash);
    }
    const frozen = this.feel?.isTargetFrozen(npc) ?? false;
    const h = npc.humanoid;

    // Knockback slide (applies in every state, decays quickly).
    if (npc.vx !== 0 || npc.vz !== 0) {
      npc.x += npc.vx * dt;
      npc.z += npc.vz * dt;
      const k = Math.exp(-7 * dt);
      npc.vx *= k;
      npc.vz *= k;
      if (Math.abs(npc.vx) + Math.abs(npc.vz) < 0.05) npc.vx = npc.vz = 0;
      this.collide(npc);
    }

    switch (npc.state) {
      case 'dead': {
        npc.deadTime += dt;
        const fall = Math.min(1, npc.deadTime / 0.35);
        if (!frozen) {
          h.body.rotation.x = -Math.PI / 2 * fall;
          h.setWalk(0, 0);
        }
        if (npc.deadTime > 2.2) {
          const s = Math.max(0, 1 - (npc.deadTime - 2.2) / 0.6);
          h.group.scale.setScalar((npc.role.height / 1.75) * s);
          if (s <= 0) h.group.visible = false;
        }
        if (npc.deadTime >= RESPAWN_SECONDS) this.place(npc);
        break;
      }
      case 'knockdown': {
        const t = npc.stateTime;
        const fall = Math.min(1, t / 0.22);
        const rise = t > npc.stateDuration - 0.45 ? (t - (npc.stateDuration - 0.45)) / 0.45 : 0;
        if (!frozen) {
          h.body.rotation.x = -Math.PI / 2 * fall * (1 - Math.min(1, rise));
          h.setWalk(0, 0);
        }
        if (t >= npc.stateDuration) {
          h.body.rotation.x = 0;
          this.setState(npc, npc.hostile ? 'chase' : this.calmState(npc), 0);
        }
        break;
      }
      case 'flinch': {
        const u = Math.min(1, npc.stateTime / npc.stateDuration);
        if (!frozen) {
          h.body.rotation.x = -0.42 * Math.sin(Math.PI * u);
          h.setWalk(0, 0);
        }
        if (u >= 1) {
          h.body.rotation.x = 0;
          this.setState(npc, npc.hostile ? 'chase' : this.calmState(npc), 0);
        }
        break;
      }
      case 'chase':
      case 'windup':
      case 'recover':
        this.updateCombatAi(npc, dt, target);
        break;
      case 'wait': {
        h.setWalk(0, 0);
        if (npc.stateTime >= npc.stateDuration) {
          this.pickNextTarget(npc);
          this.setState(npc, 'walk', 0);
        }
        break;
      }
      case 'home':
      case 'job': {
        if (!this.brain) break;
        if (npc.state === 'job' && npc.hostile && target.alive) {
          h.resetPose();
          this.setState(npc, 'chase', 0);
          break;
        }
        const r = this.brain.update(npc, dt, now, this.host, target, npc.state === 'home');
        if (npc.state === 'home') break;
        if (r.walking) {
          h.resetPose();
          h.setWalk(npc.walkPhase, 1, WALK_RATE);
        } else if (r.activity) {
          h.pose(r.activity, r.t);
        } else {
          h.setWalk(0, 0);
        }
        break;
      }
      case 'walk': {
        if (npc.hostile && target.alive) {
          this.setState(npc, 'chase', 0);
          break;
        }
        const wp = this.nodes.get(npc.targetId);
        if (!wp) break;
        const dx = wp.x - npc.x;
        const dz = wp.z - npc.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 0.8) {
          const wait = wp.waitHere ? this.rng.range(2.5, 6) : this.rng.range(0, 0.6);
          this.setState(npc, 'wait', wait);
          break;
        }
        const step = Math.min(dist, npc.speed * dt);
        const nx = npc.x + (dx / dist) * step;
        const nz = npc.z + (dz / dist) * step;
        if (!isDeepWater(nx, nz, this.seed)) {
          npc.x = nx;
          npc.z = nz;
        } else {
          // Deep river/lake ahead — pick another waypoint rather than wading into deep water
          this.setState(npc, 'wait', 0.8);
          break;
        }
        const desired = Math.atan2(dx, dz);
        let diff = desired - npc.yaw;
        diff = Math.atan2(Math.sin(diff), Math.cos(diff));
        npc.yaw += diff * Math.min(1, dt * 8);
        npc.walkPhase += dt * npc.speed * WALK_RATE;
        h.setWalk(npc.walkPhase, 1, WALK_RATE);
        this.collide(npc);

        // Stuck detection: if we have not got closer for ~3 s, snap to the target waypoint.
        npc.stuckTimer += dt;
        if (npc.stuckTimer >= 3) {
          if (npc.lastDist - dist < 0.5) {
            npc.x = wp.x;
            npc.z = wp.z;
          }
          npc.stuckTimer = 0;
          npc.lastDist = dist;
        }
        break;
      }
    }
  }

  /** Chase → wind-up (telegraphed) → swing → recover. Interrupted by hits (see applyHit). */
  private updateCombatAi(npc: Npc, dt: number, target: NpcTarget): void {
    const h = npc.humanoid;
    const dx = target.x - npc.x;
    const dz = target.z - npc.z;
    const dist = Math.hypot(dx, dz);
    const faceTarget = (rate: number) => {
      let diff = Math.atan2(dx, dz) - npc.yaw;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      npc.yaw += diff * Math.min(1, dt * rate);
    };

    // Give up when the player is gone or too far; resume patrolling from the nearest waypoint.
    if (!target.alive || dist > NPC_ATTACK.aggroLose) {
      npc.hostile = false;
      h.armR.rotation.x = 0;
      let best = '';
      let bestD = Infinity;
      for (const n of this.nodes.values()) {
        const d = Math.hypot(n.x - npc.x, n.z - npc.z);
        if (d < bestD) {
          bestD = d;
          best = n.id;
        }
      }
      npc.targetId = best;
      npc.prevId = '';
      this.brain?.reset(npc);
      this.setState(npc, this.calmState(npc), 0);
      return;
    }

    if (npc.state === 'chase') {
      faceTarget(10);
      if (dist > 1.4) {
        const spd = Math.min(3.2, npc.speed * 2);
        const nx = npc.x + (dx / dist) * spd * dt;
        const nz = npc.z + (dz / dist) * spd * dt;
        if (!isDeepWater(nx, nz, this.seed)) {
          npc.x = nx;
          npc.z = nz;
        }
        npc.walkPhase += dt * spd * RUN_RATE;
        h.setWalk(npc.walkPhase, 1, RUN_RATE);
        this.collide(npc);
      } else {
        h.setWalk(0, 0);
      }
      if (dist < NPC_ATTACK.range - 0.2 && npc.attackCd <= 0) {
        npc.swungThisAttack = false;
        this.setState(npc, 'windup', NPC_ATTACK.windup);
      }
    } else if (npc.state === 'windup') {
      faceTarget(6);
      h.setWalk(0, 0);
      const u = Math.min(1, npc.stateTime / NPC_ATTACK.windup);
      // Raise the arm (telegraph), then slam down in the last 15%.
      h.strike(u);
      if (u >= 1) {
        npc.attackCd = NPC_ATTACK.cooldown;
        const d = Math.max(dist, 0.0001);
        const hit = isHit(
          { x: npc.x, z: npc.z, y: npc.y, height: npc.role.height },
          npc.yaw,
          NPC_ATTACK,
          { id: 'player', x: target.x, z: target.z, y: target.y, radius: target.radius, alive: target.alive },
        );
        if (hit) {
          const dmg = computeDamage({ base: npc.role.attack, targetDef: target.defense });
          target.receiveHit(dmg.amount, dx / d, dz / d, undefined, undefined, undefined, dmg.blocked);
        }
        this.setState(npc, 'recover', NPC_ATTACK.recover);
      }
    } else {
      h.setWalk(0, 0);
      h.armR.rotation.x *= Math.max(0, 1 - dt * 6);
      h.body.rotation.x *= Math.max(0, 1 - dt * 6);
      if (npc.stateTime >= NPC_ATTACK.recover) {
        h.armR.rotation.x = 0;
        h.body.rotation.x = 0;
        this.setState(npc, 'chase', 0);
      }
    }
  }

  private collide(npc: Npc): void {
    const p = { x: npc.x, y: npc.y, z: npc.z };
    this.colliders.resolveHorizontal(p, npc.radius, npc.role.height);
    npc.x = p.x;
    npc.z = p.z;
  }

  private syncTransform(npc: Npc): void {
    npc.y = getWalkableSurfaceHeight(npc.x, npc.z, this.seed);
    const lying = npc.state === 'dead' || npc.state === 'knockdown';
    npc.humanoid.group.position.set(npc.x, npc.y + (lying ? 0.12 : 0), npc.z);
    npc.humanoid.group.rotation.y = npc.yaw;
  }

  /** Applies DRAW_DISTANCE culling to NPC meshes (also used on frozen camera shots like Hub bm=1). */
  public updateVisibility(cameraPos: THREE.Vector3): void {
    for (const npc of this.npcs) {
      const inRange = npc.state !== 'home' && Math.hypot(npc.x - cameraPos.x, npc.z - cameraPos.z) < DRAW_DISTANCE;
      npc.humanoid.group.visible = inRange;
    }
  }

  private updateOverlays(camera: THREE.PerspectiveCamera, now: number): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    for (const npc of this.npcs) {
      const dist = camera.position.distanceTo(this.tmp.set(npc.x, npc.y, npc.z));
      if (!npc.alive || dist > 34) {
        npc.plate.style.display = 'none';
        continue;
      }
      this.tmp.set(npc.x, npc.y + npc.role.height + 0.4, npc.z).project(camera);
      if (this.tmp.z > 1 || Math.abs(this.tmp.x) > 1.1 || Math.abs(this.tmp.y) > 1.1 || !caveSight(camera.position.x, camera.position.z, npc.x, npc.z)) {
        npc.plate.style.display = 'none';
        continue;
      }
      npc.plate.style.display = 'flex';
      npc.updateBubble(now);
      npc.plate.style.transform = `translate(${(this.tmp.x * 0.5 + 0.5) * w}px,${(-this.tmp.y * 0.5 + 0.5) * h}px) translate(-50%,-100%)`;
      const damaged = npc.vitals.hp < npc.vitals.maxHp;
      npc.barWrap.style.display = damaged ? 'block' : 'none';
      npc.barFill.style.width = `${(npc.vitals.hp / npc.vitals.maxHp) * 100}%`;
      npc.plate.style.opacity = damaged || now - npc.lastHitAt < 4 ? '1' : '0.72';
    }
  }
}

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
