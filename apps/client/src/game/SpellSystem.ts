/**
 * Client presentation & FX layer for spells.
 *
 * All simulation (projectiles, splash explosions, flame-stream cone ticks, burn DoTs, damage &
 * blocked-hit rules, PvP filtering) lives in `@shared/spellSim`. This class decides which effects a
 * spell shows (drawn by `SpellVfx`, owned by `CombatFx`), and owns the spell light and lock-on reticle.
 */
import * as THREE from 'three';
import type { ColliderGrid } from '@shared/collision';
import { supportHeight } from '@shared/walkPhysics';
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
import { Mark, Puff, type SpellOrb, type SpellVfx } from './SpellVfx';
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
  /** Spell being chanted right now, with its progress 0..1 (drives the casting circle). */
  charge?: { spell: SpellRule; progress: number } | null;
  /** Held spell (stream, hand flame) that is active right now. */
  held?: SpellRule | null;
}

interface ProjectileVisual {
  readonly proj: SpellProjectileSimState;
  readonly orb: SpellOrb | null;
  trailAcc: number;
}

const HAND_FORWARD = 0.7;
const HAND_HEIGHT = 1.25;
/** Splash radius (m) from which an explosion counts as big: thicker smoke, longer light, meteor body. */
const BIG_SPLASH = 3;

const C_FIRE = new THREE.Color(1, 0.3, 0.045);
const C_EMBER = new THREE.Color(1, 0.42, 0.1);
const C_PURE = new THREE.Color(0.42, 0.2, 1);
const C_SMOKE = new THREE.Color(0.07, 0.06, 0.058);
const C_PURE_SMOKE = new THREE.Color(0.1, 0.07, 0.16);

const rnd = (spread: number): number => (Math.random() - 0.5) * 2 * spread;

export class SpellSystem {
  readonly sim: SpellSim;
  readonly group = new THREE.Group();
  readonly colliderAt: (x: number, y: number, z: number) => boolean;

  private readonly projectileVisuals = new Map<string, ProjectileVisual>();
  /** The only light of the spell system; explosions, projectiles and the hand flame share it. */
  private readonly spellLight = new THREE.PointLight(0xffa24a, 0, 14, 2);
  /** Set from the sky: at noon a full-strength light would only tint the pale ground. */
  lightScale = 1;
  private readonly blast = { x: 0, y: 0, z: 0, age: 1, life: 1, power: 0, color: new THREE.Color() };

  private now = 0;
  private feel: CombatFeel | null = null;
  private readonly lastCasterPos = new THREE.Vector3();
  private readonly tmpAt = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpNormal = new THREE.Vector3();
  private readonly lightColor = new THREE.Color();
  private emitAcc = 0;
  private flameAcc = 0;
  private chargeAcc = 0;
  private chargeAlpha = 0;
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

    this.group.add(this.spellLight);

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
    for (const id of [...this.projectileVisuals.keys()]) this.removeProjectileVisual(id);
    this.spellLight.intensity = 0;
    this.blast.age = this.blast.life;
  }

  /** Online, held spells run on the server only, so the local caster state tells what is being held. */
  private streamOf(ctx: CastContext): SpellRule | null {
    return this.sim.streamingSpell(this.attackerId) ?? (ctx.held?.stream ? ctx.held : null);
  }

  private handFlameOn(ctx: CastContext): boolean {
    return this.sim.hasHandFlame(this.attackerId) || (ctx.held?.form === 'utility' && ctx.held.element === 'Hoa');
  }

  private get vfx(): SpellVfx {
    return this.fx.spellVfx;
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

  /** Advances purely client-side presentation: projectile bodies and trails, burn flames, stream, casting circle, spell light. */
  updateVisuals(dt: number, now: number, ctx: CastContext): void {
    this.now = now;
    this.lastCasterPos.set(ctx.x, ctx.y, ctx.z);
    if (!this.aimFresh) this.aimMarker.visible = false;
    this.aimFresh = false;
    this.updateProjectileVisuals(dt);
    this.emitBurnEmbers(dt);
    this.emitStreamParticles(dt, ctx);
    this.updateHandFlame(dt, now, ctx);
    this.updateCharge(dt, now, ctx);
    this.updateLight(dt, now, ctx);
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
          this.explode(ev.x, ev.y, ev.z, ev.dirX, ev.dirY, ev.dirZ, ev.splashRadius, ev.spell);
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
          const color = this.tintOf(ev.spell);
          for (let k = this.vfx.amount(6); k > 0; k--) {
            this.vfx.emit(Puff.Flame, ev.x + rnd(0.15), ev.y + rnd(0.15), ev.z + rnd(0.15), rnd(1), 0.6 + rnd(0.6), rnd(1), { life: 0.35, size0: 0.28, size1: 0.1, color });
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
  // Effects of each spell (particles, projectile bodies, ground marks, light)
  // -------------------------------------------------------------------------------------------

  private colorOf(spell: SpellRule): number {
    return getSpellPresentation(spell.id)?.color ?? 0xffffff;
  }

  private tintOf(spell: SpellRule): THREE.Color {
    return spell.element === 'Hoa' ? C_FIRE : C_PURE;
  }

  /** Ground height under a point; also writes the ground slope to `tmpNormal`. */
  private groundAt(x: number, z: number, y: number): number {
    const seed = this.sim.worldSeed;
    const h = supportHeight(x, z, y, seed);
    const e = 0.6;
    const hx = supportHeight(x + e, z, y, seed) - h;
    const hz = supportHeight(x, z + e, y, seed) - h;
    // A step or a wall edge next to the point is not a slope.
    this.tmpNormal.set(Math.abs(hx) > e ? 0 : -hx / e, 1, Math.abs(hz) > e ? 0 : -hz / e).normalize();
    return h;
  }

  /** Impact of a projectile. `radius` 0 = a small hit without splash. Also used for remote projectiles. */
  explode(x: number, y: number, z: number, dirX: number, dirY: number, dirZ: number, radius: number, spell: SpellRule): void {
    const v = this.vfx;
    const color = this.tintOf(spell);
    const fire = spell.element === 'Hoa';
    const big = radius >= BIG_SPLASH;
    const r = radius > 0 ? radius : 0.75;
    const gy = this.groundAt(x, z, y);
    // Below a blast in mid-air (or under a bridge) the floor must not hide the effect
    const floor = gy <= y + 0.3 ? gy : undefined;

    // Flash and light
    v.emit(Puff.Glow, x, y, z, 0, 0, 0, { life: big ? 0.2 : 0.13, size0: r * 0.7, size1: r * 1.3, color, glow: big ? 2.2 : 2, floor });
    const b = this.blast;
    b.x = x;
    b.y = y + 0.5;
    b.z = z;
    b.age = 0;
    b.life = big ? 0.6 : 0.3;
    b.power = big ? 90 : radius > 0 ? 34 : 12;
    b.color.copy(color);

    // Fireball: puffs thrown outwards that slow down quickly and curl up
    const puffs = v.amount(big ? 26 : radius > 0 ? 15 : 6);
    for (let i = 0; i < puffs; i++) {
      const a = Math.random() * Math.PI * 2;
      const up = Math.random();
      const s = r * (1.2 + Math.random() * 2.6);
      const flat = Math.sqrt(1 - up * up * 0.7);
      v.emit(Puff.Flame, x + rnd(r * 0.12), y + rnd(r * 0.1), z + rnd(r * 0.12), Math.cos(a) * flat * s, up * s * 0.9, Math.sin(a) * flat * s, {
        life: (big ? 0.55 : 0.34) * (0.7 + Math.random() * 0.6),
        size0: r * 0.16,
        size1: r * (0.34 + Math.random() * 0.2),
        color,
        glow: 1.35,
        rise: 2.2,
        drag: 4.5,
        floor,
      });
    }

    // Sparks: thrown back off the surface, fall with gravity
    const sparks = v.amount(big ? 34 : radius > 0 ? 14 : 9);
    for (let i = 0; i < sparks; i++) {
      const s = (big ? 9 : 5.5) * (0.5 + Math.random());
      const a = Math.random() * Math.PI * 2;
      const e = Math.random() * 1.2;
      v.emit(Puff.Spark, x, y, z, (Math.cos(a) * Math.cos(e) - dirX * 0.35) * s, (Math.sin(e) - dirY * 0.3) * s, (Math.sin(a) * Math.cos(e) - dirZ * 0.35) * s, {
        life: 0.35 + Math.random() * (big ? 0.6 : 0.3),
        size0: big ? 0.075 : 0.05,
        size1: 0.02,
        color: fire ? C_EMBER : color,
        glow: 3,
        rise: fire ? -13 : -4,
        drag: 1.2,
        stretch: 6,
      });
    }

    if (radius <= 0) return;

    // Smoke stays longest and shows where the hit landed
    for (let i = v.amount(big ? 12 : 4); i > 0; i--) {
      const a = Math.random() * Math.PI * 2;
      const s = r * (0.4 + Math.random() * 0.7);
      v.emit(Puff.Smoke, x + Math.cos(a) * r * 0.3, y + 0.2 + Math.random() * r * 0.3, z + Math.sin(a) * r * 0.3, Math.cos(a) * s, 0.7 + Math.random() * 0.8, Math.sin(a) * s, {
        life: (big ? 1.7 : 0.85) * (0.7 + Math.random() * 0.6),
        size0: r * 0.25,
        size1: r * (0.5 + Math.random() * 0.25),
        color: fire ? C_SMOKE : C_PURE_SMOKE,
        rise: 0.7,
        drag: 1.6,
        alpha: big ? 0.5 : 0.35,
        floor,
      });
    }

    // Ground marks only when the blast actually reaches the ground
    if (Math.abs(y - gy) < Math.max(1.6, radius * 0.7)) {
      v.mark(Mark.Shockwave, x, gy + 0.09, z, this.tmpNormal, radius * 1.15, big ? 0.5 : 0.32, color, big ? 1 : 0.75);
      if (fire) v.mark(Mark.Scorch, x, gy + 0.05, z, this.tmpNormal, radius * 0.75, big ? 6 : 3.5, color, 1);
    }
  }

  private spawnProjectileVisual(proj: SpellProjectileSimState, casterYaw: number): void {
    const { spell, state } = proj;
    const y = state.y ?? 0;
    this.projectileVisuals.set(proj.id, { proj, orb: this.makeOrb(spell), trailAcc: 0 });

    // Muzzle burst
    const color = this.tintOf(spell);
    const v = this.vfx;
    v.emit(Puff.Glow, state.x, y, state.z, 0, 0, 0, { life: 0.12, size0: 0.3, size1: 0.55, color, glow: 1.2 });
    for (let i = v.amount(7); i > 0; i--) {
      const a = casterYaw + rnd(0.5);
      const s = 3 + Math.random() * 4;
      v.emit(Puff.Spark, state.x, y, state.z, Math.sin(a) * s, rnd(1.4), Math.cos(a) * s, { life: 0.22, size0: 0.045, size1: 0.02, color, glow: 2.6, drag: 3, stretch: 5 });
    }
  }

  /** Flaming body for orb-shaped spells; bolts are drawn as streaks instead. */
  makeOrb(spell: SpellRule): SpellOrb | null {
    if (spell.form !== 'orb' || !spell.projectile) return null;
    const orb = this.vfx.acquireOrb();
    const big = spell.projectile.splashRadius >= BIG_SPLASH;
    orb?.setup(spell.projectile.radius * (big ? 1.15 : 0.95), this.tintOf(spell), big, big ? 2.6 : 2.1);
    return orb;
  }

  private removeProjectileVisual(id: string): void {
    const pv = this.projectileVisuals.get(id);
    if (!pv) return;
    pv.orb?.release();
    this.projectileVisuals.delete(id);
  }

  private updateProjectileVisuals(dt: number): void {
    for (const pv of this.projectileVisuals.values()) {
      const s = pv.proj.state;
      pv.trailAcc = this.drawProjectile(pv.proj.spell, pv.orb, s.x, s.y ?? 0, s.z, s.dirX, s.dirY ?? 0, s.dirZ, dt, pv.trailAcc);
    }
  }

  /** Draws one projectile for this frame and leaves its trail; returns the new trail accumulator. */
  drawProjectile(spell: SpellRule, orb: SpellOrb | null, x: number, y: number, z: number, dx: number, dy: number, dz: number, dt: number, acc: number): number {
    const v = this.vfx;
    const color = this.tintOf(spell);
    const speed = spell.projectile?.speed ?? 20;
    if (spell.form === 'orb') {
      const r = spell.projectile?.radius ?? 0.35;
      orb?.place(x, y, z, dx, dy, dz);
      v.sprite(Puff.Glow, x, y, z, r * 4.2, color, 0.75);
      acc += dt * 110 * v.density;
      while (acc >= 1) {
        acc -= 1;
        // Spread along this frame's path, so the trail stays continuous at low frame rates
        const back = r * 0.8 + Math.random() * speed * dt;
        const px = x - dx * back + rnd(r * 0.35);
        const py = y - dy * back + rnd(r * 0.35);
        const pz = z - dz * back + rnd(r * 0.35);
        const pick = Math.random();
        if (pick < 0.62) {
          v.emit(Puff.Flame, px, py, pz, dx * speed * 0.18 + rnd(0.4), dy * speed * 0.18 + 0.5 + rnd(0.4), dz * speed * 0.18 + rnd(0.4), {
            life: 0.24 + Math.random() * 0.2, size0: r * 0.85, size1: r * 0.4, color, glow: 1.15, rise: 1.5, drag: 2.5,
          });
        } else if (pick < 0.84) {
          v.emit(Puff.Spark, px, py, pz, dx * speed * 0.2 + rnd(1.6), rnd(1.4) + 0.6, dz * speed * 0.2 + rnd(1.6), {
            life: 0.35 + Math.random() * 0.3, size0: 0.04, size1: 0.015, color: C_EMBER, glow: 3, rise: -5, drag: 1.5, stretch: 4,
          });
        } else {
          v.emit(Puff.Smoke, px, py, pz, rnd(0.3), 0.5, rnd(0.3), { life: 0.6, size0: r * 0.6, size1: r * 1.5, color: C_SMOKE, rise: 0.8, alpha: 0.28 });
        }
      }
    } else {
      // Bolt: white-hot needle in a coloured sheath, with a fading wake
      v.sprite(Puff.Spark, x - dx * 0.55, y - dy * 0.55, z - dz * 0.55, 0.17, color, 2.2, dx, dy, dz, 7);
      v.sprite(Puff.Spark, x - dx * 0.2, y - dy * 0.2, z - dz * 0.2, 0.08, color, 5, dx, dy, dz, 9);
      v.sprite(Puff.Glow, x, y, z, 0.55, color, 1.3);
      acc += dt * 110 * v.density;
      while (acc >= 1) {
        acc -= 1;
        const back = Math.random() * speed * dt + 0.4;
        v.emit(Puff.Spark, x - dx * back + rnd(0.05), y - dy * back + rnd(0.05), z - dz * back + rnd(0.05), dx * 2 + rnd(0.7), dy * 2 + rnd(0.7), dz * 2 + rnd(0.7), {
          life: 0.16 + Math.random() * 0.16, size0: 0.055, size1: 0.01, color, glow: 1.8, drag: 2, stretch: 5,
        });
      }
    }
    return acc;
  }

  private emitBurnEmbers(dt: number): void {
    if (this.sim.burning.size === 0) return;
    const byId = new Map<string, Combatant>();
    for (const c of this.npcs.npcs) byId.set(c.id, c);
    for (const targetId of this.sim.burning.keys()) {
      const npc = byId.get(targetId);
      if (!npc || !npc.alive) continue;
      const w = Math.max(0.2, npc.radius * 0.8);
      const size = Math.min(0.6, 0.16 + npc.height * 0.09);
      if (Math.random() < dt * 22 * this.vfx.density) {
        this.vfx.emit(Puff.Flame, npc.x + rnd(w), npc.y + npc.height * (0.15 + Math.random() * 0.7), npc.z + rnd(w), 0, 0.9, 0, {
          life: 0.4 + Math.random() * 0.25, size0: size, size1: size * 0.35, color: C_FIRE, glow: 1.1, rise: 2.4, stretch: 1.6,
        });
      }
      if (Math.random() < dt * 9 * this.vfx.density) {
        this.vfx.emit(Puff.Spark, npc.x + rnd(w), npc.y + npc.height * 0.7, npc.z + rnd(w), rnd(0.5), 1.4, rnd(0.5), {
          life: 0.7, size0: 0.03, size1: 0.012, color: C_EMBER, glow: 3, rise: 1.2, stretch: 2,
        });
      }
    }
  }

  private emitStreamParticles(dt: number, ctx: CastContext): void {
    const spell = this.streamOf(ctx);
    if (!spell || !spell.stream) {
      this.emitAcc = 0;
      return;
    }
    const v = this.vfx;
    const { range, arc } = spell.stream;
    const color = this.tintOf(spell);
    const ox = ctx.x + Math.sin(ctx.yaw) * HAND_FORWARD;
    const oz = ctx.z + Math.cos(ctx.yaw) * HAND_FORWARD;
    const oy = ctx.y + HAND_HEIGHT;
    v.sprite(Puff.Glow, ox, oy, oz, 0.6, color, 1.4);
    this.emitAcc += dt * 130 * v.density;
    while (this.emitAcc >= 1) {
      this.emitAcc -= 1;
      const life = 0.38 + Math.random() * 0.16;
      const a = ctx.yaw + rnd(arc * 0.4);
      const pa = (ctx.pitch ?? 0) + rnd(arc * 0.22);
      // With this drag a puff reaches the end of the cone just as it dies
      const drag = 1.6;
      const speed = ((range + 0.3) * drag) / (1 - Math.exp(-drag * life)) * (0.75 + Math.random() * 0.25);
      const vx = Math.sin(a) * Math.cos(pa) * speed;
      const vy = Math.sin(pa) * speed;
      const vz = Math.cos(a) * Math.cos(pa) * speed;
      const pick = Math.random();
      if (pick < 0.78) {
        v.emit(Puff.Flame, ox, oy, oz, vx, vy, vz, { life, size0: 0.1, size1: 0.62 + Math.random() * 0.3, color, glow: 1.15, rise: 3.5, drag, stretch: 1.8 });
      } else if (pick < 0.93) {
        v.emit(Puff.Spark, ox, oy, oz, vx * 1.05, vy + rnd(1), vz * 1.05, { life: life * 1.3, size0: 0.045, size1: 0.02, color: C_EMBER, glow: 3, rise: -3, drag, stretch: 6 });
      } else {
        v.emit(Puff.Smoke, ox + vx * 0.24, oy + vy * 0.24 + 0.3, oz + vz * 0.24, vx * 0.12, 1, vz * 0.12, { life: 0.8, size0: 0.35, size1: 0.95, color: C_SMOKE, rise: 1, alpha: 0.26 });
      }
    }
  }

  private updateHandFlame(dt: number, now: number, ctx: CastContext): void {
    if (!this.handFlameOn(ctx)) return;
    const v = this.vfx;
    const hx = ctx.x + Math.sin(ctx.yaw) * HAND_FORWARD;
    const hz = ctx.z + Math.cos(ctx.yaw) * HAND_FORWARD;
    const hy = ctx.y + HAND_HEIGHT + 0.12;
    v.sprite(Puff.Glow, hx, hy + 0.12, hz, 0.5 + 0.04 * Math.sin(now * 31), C_FIRE, 0.7);
    this.flameAcc += dt * 32;
    while (this.flameAcc >= 1) {
      this.flameAcc -= 1;
      v.emit(Puff.Flame, hx + rnd(0.035), hy, hz + rnd(0.035), rnd(0.1), 0.5 + Math.random() * 0.3, rnd(0.1), {
        life: 0.36 + Math.random() * 0.16, size0: 0.15, size1: 0.045, color: C_FIRE, glow: 1.25, rise: 1.2, stretch: 1.7,
      });
      if (Math.random() < 0.08) {
        v.emit(Puff.Spark, hx, hy + 0.2, hz, rnd(0.4), 0.9, rnd(0.4), { life: 0.7, size0: 0.016, size1: 0.006, color: C_EMBER, glow: 3, rise: 0.8, stretch: 2 });
      }
    }
  }

  /** Chanting: a circle draws itself on the ground while embers are pulled into the hand. */
  private updateCharge(dt: number, now: number, ctx: CastContext): void {
    const charge = ctx.charge;
    if (!charge) {
      this.chargeAlpha = 0;
      return;
    }
    const v = this.vfx;
    const p = charge.progress;
    const color = this.tintOf(charge.spell);
    this.chargeAlpha = Math.min(1, this.chargeAlpha + dt * 5);
    const radius = Math.min(2.2, 1.1 + (charge.spell.projectile?.splashRadius ?? 0) * 0.2);
    const gy = this.groundAt(ctx.x, ctx.z, ctx.y);
    if (Math.abs(ctx.y - gy) < 1) {
      const pulse = p >= 1 ? 0.85 + 0.15 * Math.sin(now * 12) : 0.45 + 0.4 * p;
      v.rune(ctx.x, gy + 0.07, ctx.z, this.tmpNormal, radius, color, p, now * 0.5, this.chargeAlpha * pulse);
    }
    const hx = ctx.x + Math.sin(ctx.yaw) * HAND_FORWARD;
    const hz = ctx.z + Math.cos(ctx.yaw) * HAND_FORWARD;
    const hy = ctx.y + HAND_HEIGHT + 0.25;
    v.sprite(Puff.Glow, hx, hy, hz, 0.25 + 0.75 * p, color, 0.6 + p);
    v.sprite(Puff.Flame, hx, hy, hz, 0.1 + 0.28 * p, color, 1.3);
    this.chargeAcc += dt * (20 + 45 * p) * v.density;
    while (this.chargeAcc >= 1) {
      this.chargeAcc -= 1;
      const a = Math.random() * Math.PI * 2;
      const d = 0.9 + Math.random() * 0.9;
      const life = 0.35 + Math.random() * 0.2;
      const ex = Math.cos(a) * d;
      const ey = rnd(0.8);
      const ez = Math.sin(a) * d;
      v.emit(Puff.Spark, hx + ex, hy + ey, hz + ez, -ex / life, -ey / life, -ez / life, { life, size0: 0.03, size1: 0.045, color, glow: 2.6, drag: 0, stretch: 5 });
    }
  }

  private updateLight(dt: number, now: number, ctx: CastContext): void {
    const l = this.spellLight;
    const b = this.blast;
    if (b.age < b.life) {
      b.age += dt;
      const k = Math.max(0, 1 - b.age / b.life);
      l.position.set(b.x, b.y, b.z);
      l.color.copy(b.color).lerp(this.lightColor.setRGB(1, 0.9, 0.8), 0.25);
      l.intensity = b.power * k * k * this.lightScale;
      return;
    }
    let target = 0;
    const flicker = 1 + 0.12 * Math.sin(now * 37) + 0.08 * Math.sin(now * 23);
    const hx = ctx.x + Math.sin(ctx.yaw) * HAND_FORWARD;
    const hz = ctx.z + Math.cos(ctx.yaw) * HAND_FORWARD;
    const stream = this.streamOf(ctx);
    let color = C_FIRE;
    if (stream) {
      const reach = (stream.stream?.range ?? 4) * 0.4;
      l.position.set(ctx.x + Math.sin(ctx.yaw) * reach, ctx.y + HAND_HEIGHT + 0.4, ctx.z + Math.cos(ctx.yaw) * reach);
      target = 24;
    } else if (this.projectileVisuals.size > 0) {
      let last: ProjectileVisual | undefined;
      for (const pv of this.projectileVisuals.values()) last = pv;
      const s = last!.proj.state;
      l.position.set(s.x, (s.y ?? 0) + 0.2, s.z);
      color = this.tintOf(last!.proj.spell);
      target = last!.proj.spell.form === 'orb' ? 16 : 7;
    } else if (ctx.charge) {
      l.position.set(hx, ctx.y + HAND_HEIGHT + 0.4, hz);
      color = this.tintOf(ctx.charge.spell);
      target = 4 + 14 * ctx.charge.progress;
    } else if (this.handFlameOn(ctx)) {
      l.position.set(hx, ctx.y + HAND_HEIGHT + 0.35, hz);
      target = 20;
    }
    if (target > 0) l.color.copy(color).lerp(this.lightColor.setRGB(1, 0.9, 0.8), 0.35);
    l.intensity += (target * flicker * this.lightScale - l.intensity) * Math.min(1, dt * 14);
    if (target === 0 && l.intensity < 0.05) l.intensity = 0;
  }
}
