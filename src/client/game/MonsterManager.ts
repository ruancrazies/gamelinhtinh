/**
 * Client presentation & view adapter for monsters.
 *
 * All simulation (spawning, despawning, AI, skills, projectiles, DoTs, death, loot & EXP rolls)
 * lives in `@shared/monsterSim`. This class owns Three.js `MonsterBody` instances, animations,
 * ground telegraphs, projectile meshes, floating HP plates, and `CombatFx` / `CombatFeel` hooks.
 */
import * as THREE from 'three';
import type { ColliderGrid } from '@shared/collision';
import {
  ENVIRONMENT_ATTACKER_ID,
  type AttackerId,
  type DamageableKind,
  type DamageResult,
  type HitReaction,
} from '@shared/combat';
import { BOSS_TIER, type LootRoll, type MonsterDef, type MonsterSkillDef, type SkillShape } from '@shared/gameData';
import type { MonsterLevelStats } from '@shared/leveling';
import type { MonsterBodyPlan } from '@shared/monsterMetrics';
import {
  MonsterSim,
  type MonsterAiState,
  type MonsterProjectileState,
  type MonsterSimEvent,
  type MonsterState,
} from '@shared/monsterSim';
import { getWalkableSurfaceHeight } from '@shared/terrainMath';
import { MonsterBody } from './MonsterBody';
import type { Combatant, CombatantSource } from './CombatWorld';
import type { CombatFx } from './CombatFx';
import type { CombatFeel } from './CombatFeel';
import type { NpcTarget } from './NpcManager';

const PLATE_BASE_DIST = 42;

const ELEMENT_FX: Record<string, number> = {
  'Hỏa': 0xff7a1f,
  'Thủy': 0x4ab0ff,
  'Lôi': 0xfff04a,
  'Phong': 0xb0ffd0,
  'Thổ': 0xc09050,
  'Tử Linh': 0xa070ff,
  'Không gian': 0x6040c0,
};

/** The player as seen by the client monster manager (assignable to `MonsterPlayerTarget`). */
export interface MonsterTarget extends NpcTarget {
  readonly id: string;
  readonly height?: number;
  readonly invulnerable?: boolean;
  receiveDot(damage: number, label: string): void;
}

export interface MonsterEvents {
  /** A monster was killed and rolled loot (empty for summons). */
  onKill(monster: Monster, loot: LootRoll[], exp: number, killerId: AttackerId | null): void;
}

export class Monster implements Combatant {
  readonly simState: MonsterState;
  readonly body: MonsterBody;
  flash = 0;
  hitFlash = 0;
  hitFlashR = 1;
  hitFlashG = 1;
  hitFlashB = 1;
  walkPhase = 0;
  telegraph: THREE.Mesh | null = null;
  readonly plate: HTMLDivElement;
  readonly barFill: HTMLDivElement;

  constructor(simState: MonsterState) {
    this.simState = simState;
    const scale = simState.split ? 0.6 : 1;
    this.body = new MonsterBody(simState.def, scale);

    this.plate = document.createElement('div');
    this.plate.style.cssText =
      'position:absolute;left:0;top:0;display:none;flex-direction:column;align-items:center;gap:2px;will-change:transform;' +
      "font:600 11px 'Segoe UI',system-ui,sans-serif;color:#fff;text-shadow:0 1px 3px #000;white-space:nowrap;";
    const label = document.createElement('div');
    const def = simState.def;
    const tierColor = def.tier >= BOSS_TIER ? '#ff6a4a' : def.tier >= 4 ? '#ffb347' : def.tier >= 2 ? '#ffe28a' : '#e8e8e8';
    label.innerHTML = `${def.nameVi}${simState.split ? ' (nhỏ)' : ''} · <span style="color:${tierColor}">Lv.${simState.level} · Bậc ${def.tier}${simState.stats.title ? ' ' + simState.stats.title : ''}</span>`;
    const wrap = document.createElement('div');
    wrap.style.cssText = 'width:64px;height:6px;background:rgba(0,0,0,0.65);border:1px solid rgba(0,0,0,0.85);border-radius:3px;overflow:hidden;';
    this.barFill = document.createElement('div');
    this.barFill.style.cssText = 'height:100%;width:100%;background:#e0463d;';
    wrap.appendChild(this.barFill);
    this.plate.append(label, wrap);
  }

  get id(): string { return this.simState.id; }
  get kind(): DamageableKind { return this.simState.kind; }
  get def(): MonsterDef { return this.simState.def; }
  get packId(): number { return this.simState.packId; }
  get summoned(): boolean { return this.simState.summoned; }
  get split(): boolean { return this.simState.split; }
  get level(): number { return this.simState.level; }
  get stats(): MonsterLevelStats { return this.simState.stats; }
  get plan(): MonsterBodyPlan { return this.simState.plan; }
  get height(): number { return this.simState.height; }
  get radius(): number { return this.simState.radius; }
  get poise(): 0 | 1 | 2 { return this.simState.poise; }
  get vitals(): { hp: number; maxHp: number } { return this.simState.vitals; }
  get x(): number { return this.simState.x; }
  set x(v: number) { this.simState.x = v; }
  get y(): number { return this.simState.y; }
  set y(v: number) { this.simState.y = v; }
  get z(): number { return this.simState.z; }
  set z(v: number) { this.simState.z = v; }
  get yaw(): number { return this.simState.yaw; }
  set yaw(v: number) { this.simState.yaw = v; }
  get state(): MonsterAiState { return this.simState.aiState; }
  get stateTime(): number { return this.simState.stateTime; }
  get stateDuration(): number { return this.simState.stateDuration; }
  get deadTime(): number { return this.simState.deadTime; }
  get aggro(): boolean { return this.simState.aggro; }
  get lastHitAt(): number { return this.simState.lastHitAt; }
  get skill(): MonsterSkillDef | null { return this.simState.skill; }
  get shape(): SkillShape { return this.simState.shape; }
  get aimX(): number { return this.simState.aimX; }
  get aimZ(): number { return this.simState.aimZ; }
  get alive(): boolean { return this.simState.alive; }
  get defense(): number { return this.simState.defense; }
  get reduction(): number { return this.simState.reduction; }
  get isBoss(): boolean { return this.simState.isBoss; }
  get aquatic(): boolean { return this.simState.aquatic; }

  setHitFlash(intensity: number, r: number, g: number, b: number): void {
    this.hitFlash = intensity;
    this.hitFlashR = r;
    this.hitFlashG = g;
    this.hitFlashB = b;
    if (intensity > 0.01) this.body.setFlashColor(intensity, r, g, b);
    else this.body.setFlash(this.flash);
  }
}

interface ProjectileView {
  readonly state: MonsterProjectileState;
  readonly mesh: THREE.Mesh;
}

export class MonsterManager implements CombatantSource {
  readonly sim: MonsterSim;
  readonly group = new THREE.Group();
  readonly monsters: Monster[] = [];

  private readonly views = new Map<string, Monster>();
  private readonly projectileViews = new Map<string, ProjectileView>();
  private readonly layer: HTMLDivElement;
  private readonly tmp = new THREE.Vector3();
  private feel: CombatFeel | null = null;

  constructor(
    private readonly seed: number,
    colliders: ColliderGrid,
    overlayParent: HTMLElement,
    private readonly fx: CombatFx,
    private readonly events: MonsterEvents,
    existingSim?: MonsterSim,
  ) {
    this.sim =
      existingSim ??
      new MonsterSim(seed, colliders, {
        onWarn: (msg) => console.warn(msg),
      });
    this.layer = document.createElement('div');
    this.layer.style.cssText = 'position:fixed;inset:0;pointer-events:none;overflow:hidden;z-index:14;';
    overlayParent.appendChild(this.layer);
  }

  /** Triggers white hit-flash on a monster view when damage was applied externally (by `WorldSim`). */
  flashMonster(monsterId: string, intensity: number): void {
    const view = this.views.get(monsterId);
    if (view) view.flash = Math.max(view.flash, intensity);
  }

  /** Applies `MonsterSimEvent`s already stepped by `WorldSim` (skips re-applying damage to players). */
  applyExternalEvents(
    events: readonly MonsterSimEvent[],
    playerPositions?: ReadonlyMap<string, { x: number; y: number; z: number }>,
  ): void {
    this.handleEvents(events, null, playerPositions);
  }

  /** Updates Three.js monster bodies, animations, telegraphs, projectile meshes, and HP plates after `WorldSim` steps. */
  updatePresentation(dt: number, now: number, camera: THREE.PerspectiveCamera, simulate: boolean): void {
    if (simulate) {
      for (const m of this.monsters) {
        this.updateVisuals(m, dt, now);
      }
      for (const pv of this.projectileViews.values()) {
        pv.mesh.position.set(pv.state.x, pv.state.y, pv.state.z);
      }
    }
    for (const m of this.monsters) this.syncTransform(m);
    this.updatePlates(camera, now);
  }

  setFeel(feel: CombatFeel): void {
    this.feel = feel;
  }

  // ------------------------------------------------------------------------------ CombatantSource

  get combatants(): readonly Combatant[] {
    return this.monsters;
  }

  owns(t: Combatant): boolean {
    return t instanceof Monster;
  }

  elementMult(t: Combatant, element: string): number {
    return this.sim.elementMult((t as Monster).simState, element);
  }

  applyHit(
    t: Combatant,
    damage: number,
    reaction: HitReaction,
    dirX: number,
    dirZ: number,
    knockback: number,
    now: number,
    attackerId: AttackerId = ENVIRONMENT_ATTACKER_ID,
    blocked = false,
  ): { result: DamageResult } {
    const m = t as Monster;
    const wasInvuln = m.simState.invulnLeft > 0;
    const { result, events } = this.sim.applyHit(m.simState, damage, reaction, dirX, dirZ, knockback, now, attackerId, blocked);
    if (!wasInvuln && !blocked && (result.damage > 0 || result.killed || m.alive)) {
      m.flash = 1;
    }
    this.handleEvents(events, null);
    return { result };
  }

  applyDot(
    t: Combatant,
    damage: number,
    now: number,
    attackerId: AttackerId = ENVIRONMENT_ATTACKER_ID,
  ): DamageResult {
    const m = t as Monster;
    const wasAlive = m.alive && m.simState.invulnLeft <= 0;
    const { result, events } = this.sim.applyDot(m.simState, damage, now, attackerId);
    if (wasAlive) m.flash = Math.max(m.flash, 0.5);
    this.handleEvents(events, null);
    return result;
  }

  // ------------------------------------------------------------------------------ lifecycle

  /** Removes every monster and projectile (e.g. after fast travel). */
  clear(): void {
    const events = this.sim.clear();
    this.handleEvents(events, null);
  }

  /** QA helper: spawns a specific monster at `(x, z)` facing `yaw` with optional HP override. */
  spawnQaMonster(defId: string, x: number, z: number, yaw = 0, hpOverride?: number): Monster | null {
    const { monster, events } = this.sim.spawnQaMonster(defId, x, z, yaw, hpOverride);
    this.handleEvents(events, null);
    if (!monster) return null;
    const view = this.views.get(monster.id) ?? null;
    if (view) this.syncTransform(view);
    return view;
  }

  // ------------------------------------------------------------------------------ update

  update(
    dt: number,
    now: number,
    camera: THREE.PerspectiveCamera,
    targetOrTargets: MonsterTarget | readonly MonsterTarget[],
    night: boolean,
    simulate: boolean,
  ): void {
    const targets: readonly MonsterTarget[] = Array.isArray(targetOrTargets) ? targetOrTargets : [targetOrTargets];
    const targetById = new Map<string, MonsterTarget>();
    for (const t of targets) targetById.set(t.id, t);

    if (simulate) {
      const events = this.sim.step(dt, now, targets, night, true);
      this.handleEvents(events, targetById);
      for (const m of this.monsters) {
        this.updateVisuals(m, dt, now);
      }
      for (const pv of this.projectileViews.values()) {
        pv.mesh.position.set(pv.state.x, pv.state.y, pv.state.z);
      }
    }
    for (const m of this.monsters) this.syncTransform(m);
    this.updatePlates(camera, now);
  }

  // ------------------------------------------------------------------------------ event handler

  private handleEvents(
    events: readonly MonsterSimEvent[],
    targetsById: ReadonlyMap<string, MonsterTarget> | null,
    externalPlayerPositions?: ReadonlyMap<string, { x: number; y: number; z: number }>,
  ): void {
    for (const ev of events) {
      switch (ev.type) {
        case 'monsterSpawned': {
          const view = new Monster(ev.monster);
          this.group.add(view.body.group);
          this.layer.appendChild(view.plate);
          this.monsters.push(view);
          this.views.set(view.id, view);
          this.syncTransform(view);
          break;
        }
        case 'monsterRemoved': {
          const view = this.views.get(ev.monsterId);
          if (!view) break;
          this.clearTelegraph(view);
          this.group.remove(view.body.group);
          view.body.dispose();
          view.plate.remove();
          this.views.delete(ev.monsterId);
          const idx = this.monsters.indexOf(view);
          if (idx >= 0) this.monsters.splice(idx, 1);
          break;
        }
        case 'monsterInvuln':
          this.fx.spawnText('Miễn', new THREE.Vector3(ev.x, ev.y, ev.z), 'normal');
          break;
        case 'monsterRebirth':
          this.fx.spawnText(ev.skillName + '!', new THREE.Vector3(ev.x, ev.y, ev.z), 'heavy');
          break;
        case 'monsterKilled': {
          const view = this.views.get(ev.monsterId);
          if (view) this.events.onKill(view, ev.loot, ev.exp, ev.killerId);
          break;
        }
        case 'monsterTelegraphStart': {
          const view = this.views.get(ev.monsterId);
          if (view) this.showTelegraph(view);
          break;
        }
        case 'monsterTelegraphClear': {
          const view = this.views.get(ev.monsterId);
          if (view) this.clearTelegraph(view);
          break;
        }
        case 'monsterSlashFx':
          this.fx.spawnSlash(
            new THREE.Vector3(ev.x, ev.y, ev.z),
            ev.yaw,
            ev.range,
            ev.arc,
            ELEMENT_FX[ev.element] ?? 0xfff1c9,
          );
          break;
        case 'monsterTextFx':
          this.fx.spawnText(ev.text, new THREE.Vector3(ev.x, ev.y, ev.z), ev.kind);
          break;
        case 'monsterProjectileSpawned': {
          const p = ev.projectile;
          const r = 0.22 + Math.min(1, p.tier * 0.06);
          const mesh = new THREE.Mesh(
            new THREE.SphereGeometry(r, 10, 8),
            new THREE.MeshBasicMaterial({ color: ELEMENT_FX[p.skill.element] ?? 0xd0d0c0 }),
          );
          mesh.position.set(p.x, p.y, p.z);
          this.group.add(mesh);
          this.projectileViews.set(p.id, { state: p, mesh });
          break;
        }
        case 'monsterProjectileRemoved': {
          const pv = this.projectileViews.get(ev.projectileId);
          if (!pv) break;
          this.group.remove(pv.mesh);
          pv.mesh.geometry.dispose();
          (pv.mesh.material as THREE.Material).dispose();
          this.projectileViews.delete(ev.projectileId);
          break;
        }
        case 'monsterHitPlayer': {
          const target = targetsById?.get(ev.playerId);
          if (target) {
            const landed = target.receiveHit(
              ev.damage,
              ev.dirX,
              ev.dirZ,
              ev.knockback,
              ev.reaction,
              ev.element,
              ev.blocked,
            );
            if (landed && !ev.blocked && ev.statusText) {
              this.fx.spawnText(ev.statusText, new THREE.Vector3(target.x, target.y + 2.4, target.z), 'heavy');
            }
          } else if (!ev.blocked && ev.statusText) {
            const pos = externalPlayerPositions?.get(ev.playerId);
            if (pos) this.fx.spawnText(ev.statusText, new THREE.Vector3(pos.x, pos.y + 2.4, pos.z), 'heavy');
          }
          break;
        }
        case 'monsterDotPlayer': {
          const target = targetsById?.get(ev.playerId);
          if (target) target.receiveDot(ev.damage, ev.label);
          break;
        }
      }
    }
  }

  // ------------------------------------------------------------------------------ presentation updates

  private updateVisuals(m: Monster, dt: number, now: number): void {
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
    const st = m.simState;

    if (st.aiState !== 'dead' && st.aiState !== 'knockdown' && st.aiState !== 'flinch') {
      m.body.setLean(0);
    }
    if (st.aiState !== 'windup' && st.aiState !== 'recover') {
      m.body.windup(0);
    }

    switch (st.aiState) {
      case 'dead':
        if (!frozen) m.body.setLean((-Math.PI / 2) * Math.min(1, st.deadTime / 0.35));
        if (st.deadTime > 2) m.body.setOpacity(Math.max(0, 1 - (st.deadTime - 2)));
        return;
      case 'knockdown': {
        const t = st.stateTime;
        const rise = t > st.stateDuration - 0.45 ? (t - (st.stateDuration - 0.45)) / 0.45 : 0;
        if (!frozen) m.body.setLean((-Math.PI / 2) * Math.min(1, t / 0.22) * (1 - Math.min(1, rise)));
        return;
      }
      case 'flinch': {
        const u = Math.min(1, st.stateTime / Math.max(0.01, st.stateDuration));
        if (!frozen) m.body.setLean(-0.35 * Math.sin(Math.PI * u));
        return;
      }
      case 'hidden':
        m.body.animate(animDt, 0, 0, now);
        return;
      case 'windup': {
        const u = Math.min(1, st.stateTime / Math.max(0.01, st.stateDuration));
        if (animDt > 0) m.body.windup(u);
        m.body.animate(animDt, m.walkPhase, 0, now);
        if (m.telegraph) {
          const mat = m.telegraph.material as THREE.MeshBasicMaterial;
          mat.opacity = 0.18 + 0.32 * u;
          this.placeTelegraph(m);
        }
        return;
      }
      case 'dash':
        m.walkPhase += dt * 20;
        m.body.animate(dt, m.walkPhase, 1, 0);
        return;
      case 'recover':
        if (!frozen) m.body.windup(Math.max(0, 1 - st.stateTime / Math.max(0.01, st.stateDuration)) * 0.3);
        m.body.animate(animDt, m.walkPhase, 0, now);
        return;
      default: {
        if (st.moveSpeed > 0) {
          m.walkPhase += animDt * st.moveSpeed * (4 / Math.max(0.6, Math.sqrt(m.height)));
          m.body.animate(animDt, m.walkPhase, 1, now);
        } else {
          m.body.animate(animDt, m.walkPhase, 0, now);
        }
      }
    }
  }

  private syncTransform(m: Monster): void {
    m.body.group.position.set(m.x, m.y, m.z);
    m.body.group.rotation.y = m.yaw;
  }

  private showTelegraph(m: Monster): void {
    this.clearTelegraph(m);
    const s = m.skill;
    if (!s || !['Vùng', 'Cận chiến', 'Lao tới'].includes(s.kind)) return;
    let geo: THREE.BufferGeometry;
    if (s.kind === 'Lao tới') {
      geo = new THREE.PlaneGeometry(m.radius * 2, s.range);
      geo.rotateX(-Math.PI / 2);
      geo.translate(0, 0, s.range / 2);
    } else if (m.shape.arc !== undefined || s.kind === 'Cận chiến') {
      const arc = m.shape.arc ?? Math.PI * 0.55;
      const r = s.range + m.radius;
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
      if (!m.alive || m.state === 'hidden' || dist > PLATE_BASE_DIST + m.height * 3) {
        m.plate.style.display = 'none';
        continue;
      }
      this.tmp.set(m.x, m.y + m.height + 0.5, m.z).project(camera);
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
