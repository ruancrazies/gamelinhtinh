/**
 * Client presentation & FX layer for spells.
 *
 * All simulation (projectiles, splash explosions, flame-stream cone ticks, burn DoTs, damage &
 * blocked-hit rules, PvP filtering) lives in `@shared/spellSim`. This class owns Three.js particle
 * pools, explosion flashes, projectile meshes, hand flame light, lock-on reticle, and `CombatFx` /
 * `CombatFeel` rendering.
 */
import * as THREE from 'three';
import type { ColliderGrid } from '@shared/collision';
import type { AimSolution } from '@shared/aiming';
import { DEFAULT_PVP_ENABLED, type AttackerId } from '@shared/combat';
import { getSpellPresentation, type CastEvent, type SpellRule } from '@shared/spells';
import {
  DEFAULT_SPELL_ATTACKER_STATS,
  makeSpellColliderProbe,
  SpellSim,
  type SpellAttackerStats,
  type SpellProjectileSimState,
  type SpellSimEnv,
  type SpellSimEvent,
} from '@shared/spellSim';
import type { Combatant, CombatWorld } from './CombatWorld';
import type { CombatFx } from './CombatFx';
import type { CombatFeel, HitFeelKind } from './CombatFeel';
import type { PlayerStats } from './PlayerController';

export type { SpellAttackerStats };

/** Where and in which direction the caster stands. */
export interface CastContext {
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Look pitch (rad, positive = up): tilts free shots and the flame cone. */
  pitch?: number;
  /** 3D aim solved at cast time (`@shared/aiming`); projectiles fly along it. */
  aim?: AimSolution | null;
}

interface Particle {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  active: boolean;
  age: number;
  life: number;
  vx: number;
  vy: number;
  vz: number;
  s0: number;
  s1: number;
  c0: THREE.Color;
  c1: THREE.Color;
  rise: number;
  drag: number;
}

interface Flash {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  active: boolean;
  age: number;
  life: number;
  radius: number;
}

interface ProjectileVisual {
  readonly proj: SpellProjectileSimState;
  readonly group: THREE.Group;
  readonly mats: THREE.MeshBasicMaterial[];
  trailAcc: number;
}

const POOL_SIZE = 280;
const FLASH_POOL_SIZE = 12;
const HAND_FORWARD = 0.7;
const HAND_HEIGHT = 1.25;

const C_FIRE_HOT = new THREE.Color(0xfff2a8);
const C_FIRE_MID = new THREE.Color(0xff8a2a);
const C_FIRE_COLD = new THREE.Color(0xc2300d);
const C_PURE_HOT = new THREE.Color(0xf2e6ff);
const C_PURE_COLD = new THREE.Color(0x6a3fd1);

export class SpellSystem {
  readonly sim: SpellSim;
  readonly group = new THREE.Group();
  readonly colliderAt: (x: number, y: number, z: number) => boolean;

  private readonly particles: Particle[] = [];
  private readonly flashes: Flash[] = [];
  private readonly projectileVisuals = new Map<string, ProjectileVisual>();
  private readonly handLight = new THREE.PointLight(0xffa24a, 0, 12, 2);

  private readonly particleGeo = new THREE.IcosahedronGeometry(0.5, 0);
  private readonly sphereGeo = new THREE.SphereGeometry(1, 16, 12);
  private readonly boltGeo = new THREE.CylinderGeometry(1, 1, 1, 8, 1);

  private cursor = 0;
  private flashCursor = 0;
  private now = 0;
  private feel: CombatFeel | null = null;
  private readonly lastCasterPos = new THREE.Vector3();
  private readonly tmpAt = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();
  private emitAcc = 0;
  private flameAcc = 0;
  private readonly aimMarker: THREE.Mesh;
  /** Set by `showAim`; a frame without it hides the reticle (left play mode, dead...). */
  private aimFresh = false;
  /** True when `WorldSim` owns stepping `this.sim` and applies damage externally. */
  private readonly externalSim: boolean;

  constructor(
    private readonly npcs: CombatWorld,
    colliders: ColliderGrid,
    private readonly fx: CombatFx,
    private readonly stats: PlayerStats,
    private readonly attackerStats: () => SpellAttackerStats = () => DEFAULT_SPELL_ATTACKER_STATS,
    private readonly attackerId: AttackerId = 'player_1',
    private readonly pvpEnabled: () => boolean = () => DEFAULT_PVP_ENABLED,
    existingSim?: SpellSim,
  ) {
    this.externalSim = existingSim !== undefined;
    this.sim = existingSim ?? new SpellSim(0);
    this.colliderAt = makeSpellColliderProbe(colliders) ?? (() => false);

    for (let i = 0; i < POOL_SIZE; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(this.particleGeo, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      this.particles.push({
        mesh,
        mat,
        active: false,
        age: 0,
        life: 1,
        vx: 0,
        vy: 0,
        vz: 0,
        s0: 0.2,
        s1: 0.2,
        c0: new THREE.Color(),
        c1: new THREE.Color(),
        rise: 0,
        drag: 1.5,
      });
    }
    this.group.add(this.handLight);

    // Pre-allocate explosion flash spheres (zero allocations on spell impact)
    for (let i = 0; i < FLASH_POOL_SIZE; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(this.sphereGeo, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      this.flashes.push({ mesh, mat, active: false, age: 0, life: 0.22, radius: 1 });
    }

    // Lock-on reticle: a ring that faces the camera on the targeted body
    const ring = new THREE.RingGeometry(0.34, 0.42, 32);
    this.aimMarker = new THREE.Mesh(
      ring,
      new THREE.MeshBasicMaterial({ color: 0xffe28a, transparent: true, opacity: 0.85, depthTest: false, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.aimMarker.renderOrder = 999;
    this.aimMarker.visible = false;
    this.aimMarker.frustumCulled = false;
    this.group.add(this.aimMarker);
  }

  get worldSeed(): number {
    return this.sim.worldSeed;
  }

  set worldSeed(seed: number) {
    this.sim.worldSeed = seed;
  }

  setFeel(feel: CombatFeel): void {
    this.feel = feel;
  }

  /** Shows the lock-on reticle on the aim point (null hides it). */
  showAim(point: THREE.Vector3 | null, camera: THREE.Camera, now: number): void {
    this.aimMarker.visible = point !== null;
    this.aimFresh = true;
    if (!point) return;
    this.aimMarker.position.copy(point);
    this.aimMarker.quaternion.copy(camera.quaternion);
    const d = camera.position.distanceTo(point);
    this.aimMarker.scale.setScalar(Math.max(1, d / 14) * (1 + 0.08 * Math.sin(now * 6)));
  }

  /** True while a flame stream is being sprayed (the player controller locks facing to the camera). */
  get isStreaming(): boolean {
    return this.sim.isStreaming(this.attackerId);
  }

  /** Clears everything in flight (death / leaving play mode). */
  reset(): void {
    const evs = this.externalSim ? this.sim.clearCaster(this.attackerId) : this.sim.reset();
    this.renderSimEvents(evs, false);
    this.handLight.intensity = 0;
  }

  // -------------------------------------------------------------------------------------------
  // Cast events & standalone update (used when SpellSystem drives its own SpellSim)
  // -------------------------------------------------------------------------------------------

  private buildEnv(): { env: SpellSimEnv; byId: Map<string, Combatant> } {
    const list = this.npcs.npcs;
    const byId = new Map<string, Combatant>();
    for (const c of list) byId.set(c.id, c);
    return {
      byId,
      env: {
        targets: list,
        elementMult: (id, el) => {
          const c = byId.get(id);
          return c ? this.npcs.elementMult(c, el) : 1;
        },
        colliderAt: this.colliderAt,
        pvpEnabled: this.pvpEnabled(),
      },
    };
  }

  handle(ev: CastEvent, ctx: CastContext, now: number): void {
    this.now = now;
    this.lastCasterPos.set(ctx.x, ctx.y, ctx.z);
    if (this.externalSim) return;
    const { env, byId } = this.buildEnv();
    const simEvents = this.sim.handleCastEvent(
      ev,
      {
        casterId: this.attackerId,
        x: ctx.x,
        y: ctx.y,
        z: ctx.z,
        yaw: ctx.yaw,
        pitch: ctx.pitch,
        aim: ctx.aim,
        attackerStats: this.attackerStats(),
      },
      env,
    );
    this.renderSimEvents(simEvents, true, byId);
  }

  update(dt: number, now: number, ctx: CastContext): void {
    this.now = now;
    this.lastCasterPos.set(ctx.x, ctx.y, ctx.z);
    if (!this.externalSim) {
      const { env, byId } = this.buildEnv();
      const simEvents = this.sim.step(dt, env);
      this.renderSimEvents(simEvents, true, byId);
    }
    this.updateVisuals(dt, now, ctx);
  }

  /**
   * Consumes `SpellSimEvent`s already resolved by `WorldSim` (so damage has already been applied
   * to targets) and triggers purely visual feedback (meshes, bursts, floating numbers, feel).
   */
  applyExternalEvents(
    events: readonly SpellSimEvent[],
    now: number,
    casterPos: { x: number; y: number; z: number },
    damageResults?: ReadonlyMap<SpellSimEvent, { damage: number; killed: boolean }>,
  ): void {
    this.now = now;
    this.lastCasterPos.set(casterPos.x, casterPos.y, casterPos.z);
    const byId = new Map<string, Combatant>();
    for (const c of this.npcs.npcs) byId.set(c.id, c);
    this.renderSimEvents(events, false, byId, damageResults);
  }

  /** Advances purely client-side presentation: projectile mesh trails, burn embers, particles, flashes, hand light. */
  updateVisuals(dt: number, now: number, ctx: CastContext): void {
    this.now = now;
    this.lastCasterPos.set(ctx.x, ctx.y, ctx.z);
    if (!this.aimFresh) this.aimMarker.visible = false;
    this.aimFresh = false;
    this.updateProjectileVisuals(dt);
    this.emitBurnEmbers(dt);
    this.emitStreamParticles(dt, ctx);
    this.updateHandFlame(dt, now, ctx);
    this.updateParticles(dt);
    this.updateFlashes(dt);
  }

  // -------------------------------------------------------------------------------------------
  // Event rendering (+ optional local damage application when standalone)
  // -------------------------------------------------------------------------------------------

  private renderSimEvents(
    events: readonly SpellSimEvent[],
    applyDamageLocally: boolean,
    byId?: ReadonlyMap<string, Combatant>,
    externalResults?: ReadonlyMap<SpellSimEvent, { damage: number; killed: boolean }>,
  ): void {
    if (!events.length) return;
    let map = byId;
    const findTarget = (id: string): Combatant | undefined => {
      if (!map) {
        const m = new Map<string, Combatant>();
        for (const c of this.npcs.npcs) m.set(c.id, c);
        map = m;
      }
      return map.get(id);
    };

    for (const ev of events) {
      switch (ev.type) {
        case 'spellCastFail':
          if (ev.casterId === this.attackerId && ev.reason === 'no_mana') {
            this.fx.spawnText('Hết ma năng', new THREE.Vector3(ev.x, ev.y + 2.3, ev.z), 'normal');
          }
          break;
        case 'spellProjectileSpawned':
          this.spawnProjectileVisual(ev.projectile, ev.casterYaw);
          break;
        case 'spellProjectileImpact': {
          this.removeProjectileVisual(ev.projectileId);
          const [hot, cold] = this.palette(ev.spell);
          const burst = ev.splashRadius > 0 ? 24 : 10;
          for (let k = 0; k < burst; k++) {
            const a = Math.random() * Math.PI * 2;
            const s = 1.5 + Math.random() * (ev.splashRadius > 0 ? 4.5 : 3);
            this.emit(
              ev.x,
              ev.y,
              ev.z,
              Math.cos(a) * s,
              0.5 + Math.random() * 2.5,
              Math.sin(a) * s,
              0.35 + Math.random() * 0.25,
              0.3,
              0.05,
              hot,
              cold,
              1.5,
            );
          }
          this.spawnFlash(ev.x, ev.y, ev.z, ev.splashRadius > 0 ? ev.splashRadius : 0.8, this.colorOf(ev.spell));
          if (!ev.hitAny) {
            this.tmpAt.set(ev.x, ev.y, ev.z);
            this.tmpDir.set(-ev.dirX, ev.splashRadius > 0 ? 0.6 : 0.4, -ev.dirZ);
            this.feel?.onHit({
              kind: ev.splashRadius > 0 ? 'spell_big' : 'spell_small',
              at: this.tmpAt,
              dir: this.tmpDir,
              target: null,
              element: ev.spell.element,
              colorHex: this.colorOf(ev.spell),
              viewerPos: this.lastCasterPos,
            });
          }
          break;
        }
        case 'spellProjectileExpired': {
          this.removeProjectileVisual(ev.projectileId);
          const [hot, cold] = this.palette(ev.spell);
          for (let k = 0; k < 5; k++) {
            this.emit(
              ev.x,
              ev.y,
              ev.z,
              (Math.random() - 0.5) * 2,
              Math.random() * 1.2,
              (Math.random() - 0.5) * 2,
              0.3,
              0.25,
              0.05,
              hot,
              cold,
            );
          }
          break;
        }
        case 'spellHit': {
          const npc = findTarget(ev.targetId);
          if (!npc) break;
          let dealt = ev.damage;
          let killed = false;
          if (applyDamageLocally) {
            if (ev.mode === 'burn' || ev.mode === 'stream_tick') {
              const res = this.npcs.applyDot(npc, ev.damage, this.now, ev.attackerId);
              dealt = res.damage;
              killed = res.killed;
            } else {
              const { result } = this.npcs.applyHit(
                npc,
                ev.damage,
                ev.reaction,
                ev.dirX,
                ev.dirZ,
                ev.knockback,
                this.now,
                ev.attackerId,
                ev.blocked,
              );
              dealt = result.damage;
              killed = result.killed;
            }
            if (killed) this.sim.notifyTargetKilled(ev.targetId);
          } else {
            const ext = externalResults?.get(ev);
            if (ext) {
              dealt = ext.damage;
              killed = ext.killed;
            }
          }

          if (ev.attackerId === this.attackerId) {
            if (ev.mode === 'projectile' || ev.mode === 'splash' || ev.mode === 'stream_pulse') {
              this.stats.hits++;
            }
            this.stats.totalDamage += dealt;
            if (killed) this.stats.kills++;
          }

          this.tmpAt.set(npc.x, npc.y + npc.height + 0.1, npc.z);
          if (ev.mode === 'projectile' || ev.mode === 'splash') {
            this.fx.spawnText(
              ev.blocked ? 'Chặn' : String(Math.round(dealt)),
              this.tmpAt,
              !ev.blocked && ev.element === 'Hoa' ? 'heavy' : 'normal',
            );
          } else if (ev.mode === 'burn') {
            this.fx.spawnText(String(Math.round(dealt)), this.tmpAt, 'normal');
          } else if (ev.mode === 'stream_pulse' && ev.blocked) {
            this.fx.spawnText('Chặn', this.tmpAt, 'normal');
          }

          if (killed) {
            this.fx.spawnText('KO', { x: this.tmpAt.x, y: this.tmpAt.y + 0.45, z: this.tmpAt.z }, 'kill');
          }

          if (!ev.blocked && ev.mode !== 'burn' && (ev.mode !== 'stream_tick' || killed)) {
            const feelKind: HitFeelKind = killed
              ? 'kill'
              : ev.isBig
                ? 'spell_big'
                : ev.reaction === 'knockdown' && ev.mode !== 'stream_pulse'
                  ? 'heavy'
                  : 'spell_small';
            this.tmpAt.set(npc.x, npc.y + npc.height * 0.58, npc.z);
            this.tmpDir.set(ev.dirX, 0.25, ev.dirZ);
            this.feel?.onHit({
              kind: feelKind,
              at: this.tmpAt,
              dir: this.tmpDir,
              target: npc,
              damage: dealt,
              element: ev.element,
              colorHex: ev.spell ? this.colorOf(ev.spell) : 0xff7a1f,
              viewerPos: this.lastCasterPos,
            });
          }
          break;
        }
        case 'spellStreamTextFlush': {
          const npc = findTarget(ev.targetId);
          if (npc && ev.totalDamage > 0) {
            this.fx.spawnText(String(Math.round(ev.totalDamage)), new THREE.Vector3(npc.x, npc.y + npc.height + 0.1, npc.z), 'heavy');
          }
          break;
        }
      }
    }
  }

  // -------------------------------------------------------------------------------------------
  // Visual helpers (meshes, particles, flashes, hand light)
  // -------------------------------------------------------------------------------------------

  private colorOf(spell: SpellRule): number {
    return getSpellPresentation(spell.id)?.color ?? 0xffffff;
  }

  private spawnProjectileVisual(proj: SpellProjectileSimState, casterYaw: number): void {
    const { spell, state } = proj;
    const def = spell.projectile!;
    const group = new THREE.Group();
    const mats: THREE.MeshBasicMaterial[] = [];
    const additive = (color: number, opacity: number): THREE.MeshBasicMaterial => {
      const m = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      mats.push(m);
      return m;
    };
    if (spell.form === 'orb') {
      const sizeScale = Math.max(1, def.radius / 0.35);
      const core = new THREE.Mesh(this.sphereGeo, additive(0xfff6c8, 1));
      core.scale.setScalar(0.2 * sizeScale);
      const glow = new THREE.Mesh(this.sphereGeo, additive(this.colorOf(spell), 0.55));
      glow.scale.setScalar(0.42 * sizeScale);
      group.add(core, glow);
    } else {
      const core = new THREE.Mesh(this.boltGeo, additive(0xffffff, 1));
      core.scale.set(0.05, 1.3, 0.05);
      core.rotation.x = Math.PI / 2;
      const glow = new THREE.Mesh(this.boltGeo, additive(this.colorOf(spell), 0.5));
      glow.scale.set(0.13, 1.7, 0.13);
      glow.rotation.x = Math.PI / 2;
      group.add(core, glow);
      group.rotation.set(-Math.asin(Math.max(-1, Math.min(1, state.dirY ?? 0))), Math.atan2(state.dirX, state.dirZ), 0, 'YXZ');
    }
    const y = state.y ?? 0;
    group.position.set(state.x, y, state.z);
    this.group.add(group);
    this.projectileVisuals.set(proj.id, { proj, group, mats, trailAcc: 0 });

    // Muzzle burst.
    const [hot, cold] = this.palette(spell);
    for (let i = 0; i < 7; i++) {
      const a = casterYaw + (Math.random() - 0.5) * 0.9;
      const s = 3 + Math.random() * 3;
      this.emit(state.x, y, state.z, Math.sin(a) * s, (Math.random() - 0.3) * 1.5, Math.cos(a) * s, 0.25, 0.22, 0.05, hot, cold);
    }
  }

  private removeProjectileVisual(id: string): void {
    const pv = this.projectileVisuals.get(id);
    if (!pv) return;
    this.group.remove(pv.group);
    for (const m of pv.mats) m.dispose();
    this.projectileVisuals.delete(id);
  }

  private updateProjectileVisuals(dt: number): void {
    for (const pv of this.projectileVisuals.values()) {
      const { proj } = pv;
      const py = proj.state.y ?? 0;
      pv.group.position.set(proj.state.x, py, proj.state.z);
      const [hot, cold] = this.palette(proj.spell);
      pv.trailAcc += dt * (proj.spell.form === 'orb' ? 70 : 90);
      while (pv.trailAcc >= 1) {
        pv.trailAcc -= 1;
        this.emit(
          proj.state.x - proj.state.dirX * Math.random() * 0.6 + (Math.random() - 0.5) * 0.15,
          py - (proj.state.dirY ?? 0) * Math.random() * 0.6 + (Math.random() - 0.5) * 0.15,
          proj.state.z - proj.state.dirZ * Math.random() * 0.6 + (Math.random() - 0.5) * 0.15,
          (Math.random() - 0.5) * 0.6,
          (Math.random() - 0.5) * 0.6 + (proj.spell.form === 'orb' ? 0.5 : 0),
          (Math.random() - 0.5) * 0.6,
          proj.spell.form === 'orb' ? 0.4 : 0.22,
          proj.spell.form === 'orb' ? 0.3 : 0.14,
          0.02,
          hot,
          cold,
        );
      }
    }
  }

  private emitBurnEmbers(dt: number): void {
    if (this.sim.burning.size === 0) return;
    const byId = new Map<string, Combatant>();
    for (const c of this.npcs.npcs) byId.set(c.id, c);
    for (const targetId of this.sim.burning.keys()) {
      const npc = byId.get(targetId);
      if (!npc || !npc.alive) continue;
      if (Math.random() < dt * 16) {
        this.emit(
          npc.x + (Math.random() - 0.5) * 0.5,
          npc.y + npc.height * (0.4 + Math.random() * 0.6),
          npc.z + (Math.random() - 0.5) * 0.5,
          0,
          1.2 + Math.random() * 0.8,
          0,
          0.5,
          0.14,
          0.04,
          C_FIRE_MID,
          C_FIRE_COLD,
        );
      }
    }
  }

  private emitStreamParticles(dt: number, ctx: CastContext): void {
    const spell = this.sim.streamingSpell(this.attackerId);
    if (!spell || !spell.stream) return;
    this.emitAcc += dt * 150;
    const ox = ctx.x + Math.sin(ctx.yaw) * HAND_FORWARD;
    const oz = ctx.z + Math.cos(ctx.yaw) * HAND_FORWARD;
    const oy = ctx.y + HAND_HEIGHT;
    while (this.emitAcc >= 1) {
      this.emitAcc -= 1;
      const life = 0.4 + Math.random() * 0.14;
      const a = ctx.yaw + (Math.random() - 0.5) * spell.stream.arc * 0.8;
      const pa = (ctx.pitch ?? 0) + (Math.random() - 0.5) * spell.stream.arc * 0.5;
      const speed = ((spell.stream.range + 0.5) / life) * (0.8 + Math.random() * 0.22);
      const p = this.emit(
        ox,
        oy,
        oz,
        Math.sin(a) * Math.cos(pa) * speed,
        Math.sin(pa) * speed + (Math.random() - 0.4) * 1.2,
        Math.cos(a) * Math.cos(pa) * speed,
        life,
        0.16,
        0.75,
        Math.random() < 0.35 ? C_FIRE_HOT : C_FIRE_MID,
        C_FIRE_COLD,
        0.8,
      );
      if (p) p.drag = 0.15;
    }
  }

  private updateHandFlame(dt: number, now: number, ctx: CastContext): void {
    const active = this.sim.hasHandFlame(this.attackerId);
    const hx = ctx.x + Math.sin(ctx.yaw) * HAND_FORWARD;
    const hz = ctx.z + Math.cos(ctx.yaw) * HAND_FORWARD;
    const hy = ctx.y + HAND_HEIGHT + 0.15;
    this.handLight.position.set(hx, hy + 0.2, hz);
    const target = active ? 28 + Math.sin(now * 37) * 4 + Math.sin(now * 23) * 3 : 0;
    this.handLight.intensity += (target - this.handLight.intensity) * Math.min(1, dt * 12);
    if (!active) return;
    this.flameAcc += dt * 45;
    while (this.flameAcc >= 1) {
      this.flameAcc -= 1;
      this.emit(
        hx + (Math.random() - 0.5) * 0.08,
        hy,
        hz + (Math.random() - 0.5) * 0.08,
        (Math.random() - 0.5) * 0.25,
        0.9 + Math.random() * 0.6,
        (Math.random() - 0.5) * 0.25,
        0.35,
        0.16,
        0.03,
        C_FIRE_HOT,
        C_FIRE_MID,
      );
    }
  }

  private palette(spell: SpellRule): [THREE.Color, THREE.Color] {
    return spell.element === 'Hoa' ? [C_FIRE_HOT, C_FIRE_COLD] : [C_PURE_HOT, C_PURE_COLD];
  }

  private emit(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    life: number,
    s0: number,
    s1: number,
    c0: THREE.Color,
    c1: THREE.Color,
    rise = 0,
  ): Particle | null {
    for (let i = 0; i < POOL_SIZE; i++) {
      const idx = (this.cursor + i) % POOL_SIZE;
      const p = this.particles[idx];
      if (p.active) continue;
      this.cursor = (idx + 1) % POOL_SIZE;
      p.active = true;
      p.age = 0;
      p.life = life;
      p.vx = vx;
      p.vy = vy;
      p.vz = vz;
      p.s0 = s0;
      p.s1 = s1;
      p.c0.copy(c0);
      p.c1.copy(c1);
      p.rise = rise;
      p.drag = 1.5;
      p.mesh.position.set(x, y, z);
      p.mesh.scale.setScalar(s0);
      p.mesh.visible = true;
      return p;
    }
    return null; // pool exhausted: drop the particle
  }

  private updateParticles(dt: number): void {
    for (const p of this.particles) {
      if (!p.active) continue;
      p.age += dt;
      const u = p.age / p.life;
      if (u >= 1) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }
      const k = Math.exp(-p.drag * dt);
      p.vx *= k;
      p.vz *= k;
      p.vy = p.vy * k + p.rise * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      p.mesh.scale.setScalar(p.s0 + (p.s1 - p.s0) * u);
      p.mat.color.copy(p.c0).lerp(p.c1, u);
      p.mat.opacity = 0.9 * (1 - u);
    }
  }

  private spawnFlash(x: number, y: number, z: number, radius: number, color: number): void {
    let slot: Flash | null = null;
    for (let i = 0; i < FLASH_POOL_SIZE; i++) {
      const idx = (this.flashCursor + i) % FLASH_POOL_SIZE;
      if (!this.flashes[idx].active) {
        slot = this.flashes[idx];
        this.flashCursor = (idx + 1) % FLASH_POOL_SIZE;
        break;
      }
    }
    if (!slot) {
      slot = this.flashes[this.flashCursor];
      this.flashCursor = (this.flashCursor + 1) % FLASH_POOL_SIZE;
    }
    slot.active = true;
    slot.age = 0;
    slot.life = 0.22;
    slot.radius = radius;
    slot.mat.color.setHex(color);
    slot.mat.opacity = 0.7;
    slot.mesh.position.set(x, y, z);
    slot.mesh.scale.setScalar(0.2);
    slot.mesh.visible = true;
  }

  private updateFlashes(dt: number): void {
    for (let i = 0; i < FLASH_POOL_SIZE; i++) {
      const f = this.flashes[i];
      if (!f.active) continue;
      f.age += dt;
      const u = f.age / f.life;
      if (u >= 1) {
        f.active = false;
        f.mesh.visible = false;
        continue;
      }
      f.mesh.scale.setScalar(f.radius * (0.25 + 0.75 * Math.sqrt(u)));
      f.mat.opacity = 0.7 * (1 - u);
    }
  }
}
