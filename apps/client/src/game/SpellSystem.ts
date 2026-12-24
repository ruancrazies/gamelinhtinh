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
import type { PlayerEffects } from '@shared/playerEffects';
import { toSpellFx, type SpellFx } from '@shared/spellFx';
import { getSpellPresentation, type CastEvent, type SpellRule } from '@shared/spells';
import {
  DEFAULT_SPELL_ATTACKER_STATS,
  DOT_HIT_MODES,
  makeSpellColliderProbe,
  SpellSim,
  type SpellAttackerStats,
  type SpellProjectileSimState,
  type SpellSimEnv,
  type SpellSimEvent,
} from '@shared/spellSim';
import type { Combatant, CombatWorld } from './CombatWorld';
import type { CombatFx } from './CombatFx';
import { paletteOf, SpellScenery } from './SpellScenery';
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
  /** Active buffs and shields of the caster. */
  effects?: PlayerEffects;
  invulnerable?: boolean;
  /** Where the chanted area spell would land. */
  groundAim?: AimSolution | null;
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
const C_SMOKE = new THREE.Color(0.07, 0.06, 0.058);
const C_PURE_SMOKE = new THREE.Color(0.1, 0.07, 0.16);

const rnd = (spread: number): number => (Math.random() - 0.5) * 2 * spread;

export class SpellSystem {
  readonly sim: SpellSim;
  readonly group = new THREE.Group();
  readonly scenery: SpellScenery;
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
    this.scenery = new SpellScenery(
      fx.spellVfx,
      (x, z, y) => supportHeight(x, z, y, this.sim.worldSeed),
      (x, y, z, radius, spell) => this.explode(x, y, z, 0, -1, 0, radius, spell),
      (id) => {
        const c = this.npcs.npcs.find((n) => n.id === id);
        return c?.alive ? { x: c.x, y: c.y + c.height, z: c.z } : null;
      },
    );
    this.group.add(this.scenery.group);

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
    this.scenery.clear();
    this.spellLight.intensity = 0;
    this.blast.age = this.blast.life;
  }

  /** Online, held spells run on the server only, so the local caster state tells what is being held. */
  private streamOf(ctx: CastContext): SpellRule | null {
    return this.sim.streamingSpell(this.attackerId) ?? (ctx.held?.stream ? ctx.held : null);
  }

  private handFlameOn(ctx: CastContext): boolean {
    return ctx.held?.form === 'utility';
  }

  /** Draws an effect described by the simulation, here or on the server. */
  playFx(fx: SpellFx): void {
    this.scenery.play(fx);
  }

  blink(x: number, y: number, z: number): void {
    this.playFx({ fx: 'blink', spellId: '', casterId: this.attackerId, id: '', x, y, z, dirX: 0, dirZ: 1, radius: 1, seconds: 0, tag: '', amount: 0 });
  }

  /** Smoke and sparks that hide a body changing shape. `height` is that of the new form, 0 when turning back. */
  transform(x: number, y: number, z: number, height: number): void {
    this.scenery.transform(x, y, z, Math.max(1.75, height));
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
    for (const m of this.sim.minions) this.scenery.drawMinion(m.id, m.spell, m.x, m.y, m.z, m.yaw, dt);
    if (ctx.effects) this.scenery.aura(ctx.x, ctx.y, ctx.z, ctx.effects, ctx.invulnerable ?? false, dt);
    if (ctx.groundAim && ctx.charge) this.scenery.showTarget(ctx.groundAim.pointX, ctx.groundAim.pointY, ctx.groundAim.pointZ, ctx.charge.spell, ctx.charge.progress);
    this.scenery.update(dt);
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
            if (DOT_HIT_MODES.has(ev.mode)) {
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
            if (ev.mode === 'stream_pulse' || !DOT_HIT_MODES.has(ev.mode)) {
              this.stats.hits++;
            }
            this.stats.totalDamage += dealt;
            if (killed) this.stats.kills++;
          }

          this.tmpAt.set(npc.x, npc.y + npc.height + 0.1, npc.z);
          if (!DOT_HIT_MODES.has(ev.mode) && ev.mode !== 'stream_pulse') {
            this.fx.spawnText(
              ev.blocked ? 'Chặn' : String(Math.round(dealt)),
              this.tmpAt,
              !ev.blocked && ev.element === 'Hoa' ? 'heavy' : 'normal',
            );
          } else if (ev.mode === 'burn' || ev.mode === 'bleed' || (ev.mode === 'area_tick' && !ev.blocked)) {
            this.fx.spawnText(String(Math.round(dealt)), this.tmpAt, 'normal');
          } else if (ev.mode === 'stream_pulse' && ev.blocked) {
            this.fx.spawnText('Chặn', this.tmpAt, 'normal');
          }

          if (killed) {
            this.fx.spawnText('KO', { x: this.tmpAt.x, y: this.tmpAt.y + 0.45, z: this.tmpAt.z }, 'kill');
          }

          if (!ev.blocked && (!DOT_HIT_MODES.has(ev.mode) || (killed && ev.mode !== 'burn'))) {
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
        case 'spellSupport':
          if (ev.healed >= 1) {
            const p = ev.targetId === this.attackerId ? this.lastCasterPos : findTarget(ev.targetId);
            if (p) this.fx.spawnText(`+${Math.round(ev.healed)}`, new THREE.Vector3(p.x, p.y + 2.2, p.z), 'normal');
          }
          this.drawFx(ev, findTarget);
          break;
        default:
          this.drawFx(ev, findTarget);
      }
    }
  }

  private drawFx(ev: SpellSimEvent, findTarget: (id: string) => Combatant | undefined): void {
    const fx = toSpellFx(ev, (id) => (id === this.attackerId ? this.lastCasterPos : findTarget(id)));
    if (fx) this.playFx(fx);
  }

  // -------------------------------------------------------------------------------------------
  // Effects of each spell (particles, projectile bodies, ground marks, light)
  // -------------------------------------------------------------------------------------------

  private colorOf(spell: SpellRule): number {
    return getSpellPresentation(spell.id)?.color ?? 0xffffff;
  }

  private tintOf(spell: SpellRule): THREE.Color {
    return paletteOf(spell).main;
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
    if (r > 6) {
      this.explodeWide(x, gy, z, r, spell);
      return;
    }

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

    if (!fire && spell.element !== 'pure') {
      this.scenery.burst(x, y, z, r, spell, floor);
      if (radius > 0 && Math.abs(y - gy) < Math.max(1.6, radius * 0.7)) v.mark(Mark.Shockwave, x, gy + 0.09, z, this.tmpNormal, radius * 1.15, big ? 0.5 : 0.32, color, 0.8);
      return;
    }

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

  /** Blast too wide for one ball: a ring over the whole area and several smaller blasts inside it. */
  private explodeWide(x: number, gy: number, z: number, r: number, spell: SpellRule): void {
    const color = this.tintOf(spell);
    this.vfx.mark(Mark.Shockwave, x, gy + 0.1, z, this.tmpNormal, r * 1.1, 0.8, color, 1);
    const n = Math.min(9, 3 + Math.round(r / 3));
    for (let i = 0; i < n; i++) {
      const a = i * 2.4;
      const d = i === 0 ? 0 : r * Math.sqrt(i / n) * 0.9;
      const px = x + Math.cos(a) * d;
      const pz = z + Math.sin(a) * d;
      this.explode(px, supportHeight(px, pz, gy + 3, this.sim.worldSeed) + 0.4, pz, 0, -1, 0, i === 0 ? 5.5 : 3.4, spell);
    }
    Object.assign(this.blast, { x, y: gy + 3, z, age: 0, life: 0.8, power: 160 });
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
      if (spell.id === 'loi_dieu') {
        // Two beating wings of lightning
        const flat = Math.hypot(dx, dz) || 1;
        const lift = Math.sin((x + z) * 0.9) * 0.9 + 0.5;
        for (const side of [-1, 1]) {
          const [wx, wz] = [(dz / flat) * side, (-dx / flat) * side];
          for (const [span, sweep] of [[2.2, 0.9], [1.5, 1.7]]) {
            this.scenery.bolt(x, y, z, x + wx * span - dx * sweep, y + lift * (span / 2.2), z + wz * span - dz * sweep, paletteOf(spell).spark, 0.13, 0.06);
          }
        }
      }
      acc += dt * 110 * v.density;
      while (acc >= 1) {
        acc -= 1;
        // Spread along this frame's path, so the trail stays continuous at low frame rates
        const back = r * 0.8 + Math.random() * speed * dt;
        const px = x - dx * back + rnd(r * 0.35);
        const py = y - dy * back + rnd(r * 0.35);
        const pz = z - dz * back + rnd(r * 0.35);
        const pick = Math.random();
        const pal = paletteOf(spell);
        if (pal.body === 'rock' && pick < 0.75) {
          v.emit(Puff.Smoke, px, py, pz, rnd(0.5), 0.2, rnd(0.5), { life: 0.5, size0: r * 0.7, size1: r * 1.4, color: pal.smoke, alpha: 0.45 });
        } else if (pick < 0.62) {
          v.emit(Puff.Flame, px, py, pz, dx * speed * 0.18 + rnd(0.4), dy * speed * 0.18 + 0.5 + rnd(0.4), dz * speed * 0.18 + rnd(0.4), {
            life: 0.24 + Math.random() * 0.2, size0: r * 0.85, size1: r * 0.4, color, glow: 1.15, rise: 1.5, drag: 2.5,
          });
        } else if (pick < 0.84) {
          v.emit(Puff.Spark, px, py, pz, dx * speed * 0.2 + rnd(1.6), rnd(1.4) + 0.6, dz * speed * 0.2 + rnd(1.6), {
            life: 0.35 + Math.random() * 0.3, size0: 0.04, size1: 0.015, color: pal.spark, glow: 3, rise: -5, drag: 1.5, stretch: 4,
          });
        } else {
          v.emit(Puff.Smoke, px, py, pz, rnd(0.3), 0.5, rnd(0.3), { life: 0.6, size0: r * 0.6, size1: r * 1.5, color: pal.smoke, rise: 0.8, alpha: 0.28 });
        }
      }
    } else {
      // Bolt: white-hot needle in a coloured sheath, with a fading wake
      v.sprite(Puff.Spark, x - dx * 0.55, y - dy * 0.55, z - dz * 0.55, 0.17, color, 2.2, dx, dy, dz, 7);
      v.sprite(Puff.Spark, x - dx * 0.2, y - dy * 0.2, z - dz * 0.2, 0.08, color, 5, dx, dy, dz, 9);
      v.sprite(Puff.Glow, x, y, z, 0.55, color, 1.3);
      if (spell.element === 'Loi') this.scenery.bolt(x, y, z, x - dx * 2.4 + rnd(0.3), y - dy * 2.4 + rnd(0.3), z - dz * 2.4 + rnd(0.3), paletteOf(spell).spark, 0.05, 0.08);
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
    const pal = paletteOf(spell);
    if (spell.stream.aimed) {
      this.drawBeam(ctx, spell, ox, oy, oz);
      return;
    }
    if (pal.body === 'bolt') {
      // Arcs leap to random points of the cone
      this.emitAcc += dt * 26 * v.density;
      for (; this.emitAcc >= 1; this.emitAcc--) {
        const a = ctx.yaw + rnd(arc / 2);
        const pa = (ctx.pitch ?? 0) + rnd(arc * 0.2);
        const d = range * (0.55 + Math.random() * 0.45);
        this.scenery.bolt(ox, oy, oz, ox + Math.sin(a) * Math.cos(pa) * d, oy + Math.sin(pa) * d, oz + Math.cos(a) * Math.cos(pa) * d, pal.spark, 0.07, 0.12);
      }
      return;
    }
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
      if (pal.body !== 'flame') {
        if (pal.body === 'rock' && pick < 0.12) this.scenery.debris(ox + vx * 0.03, oy, oz + vz * 0.03, 1, 3, 0.16, pal.smoke);
        const mist = pick < (pal.body === 'water' ? 0.35 : 0.5);
        v.emit(mist ? Puff.Smoke : Puff.Spark, ox, oy, oz, vx, vy, vz, mist
          ? { life, size0: 0.12, size1: 0.75, color: pal.smoke, drag, alpha: pal.body === 'wind' ? 0.4 : 0.55 }
          : { life, size0: pal.body === 'wind' ? 0.06 : 0.07, size1: 0.04, color: pal.body === 'rock' ? C_EMBER : pal.spark, glow: pal.body === 'rock' ? 0.5 : 1.5, rise: pal.body === 'wind' ? 0 : -5, drag, stretch: pal.body === 'wind' ? 9 : 4 });
      } else if (pick < 0.78) {
        v.emit(Puff.Flame, ox, oy, oz, vx, vy, vz, { life, size0: 0.1, size1: 0.62 + Math.random() * 0.3, color, glow: 1.15, rise: 3.5, drag, stretch: 1.8 });
      } else if (pick < 0.93) {
        v.emit(Puff.Spark, ox, oy, oz, vx * 1.05, vy + rnd(1), vz * 1.05, { life: life * 1.3, size0: 0.045, size1: 0.02, color: C_EMBER, glow: 3, rise: -3, drag, stretch: 6 });
      } else {
        v.emit(Puff.Smoke, ox + vx * 0.24, oy + vy * 0.24 + 0.3, oz + vz * 0.24, vx * 0.12, 1, vz * 0.12, { life: 0.8, size0: 0.35, size1: 0.95, color: C_SMOKE, rise: 1, alpha: 0.26 });
      }
    }
  }

  /** Straight ray to the target in front; draining spells also show life flowing back. */
  private drawBeam(ctx: CastContext, spell: SpellRule, ox: number, oy: number, oz: number): void {
    const v = this.vfx;
    const pal = paletteOf(spell);
    const { range } = spell.stream!;
    let end = { x: ox + Math.sin(ctx.yaw) * range, y: oy + Math.sin(ctx.pitch ?? 0) * range, z: oz + Math.cos(ctx.yaw) * range };
    let best = range;
    for (const n of this.npcs.npcs) {
      const d = Math.hypot(n.x - ox, n.z - oz);
      const off = Math.atan2(n.x - ox, n.z - oz) - ctx.yaw;
      if (!n.alive || d >= best || Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) * d > n.radius + 0.4) continue;
      best = d;
      end = { x: n.x, y: n.y + n.height * 0.55, z: n.z };
    }
    const [dx, dy, dz] = [end.x - ox, end.y - oy, end.z - oz];
    const len = Math.hypot(dx, dy, dz) || 1;
    const drain = spell.lifesteal !== undefined;
    const width = drain ? 0.1 : 0.2;
    const parts = Math.ceil(len / 2);
    for (let i = 0; i < parts; i++) {
      const k = (i + 0.5) / parts;
      const stretch = (len / parts) * 0.75;
      v.sprite(Puff.Spark, ox + dx * k, oy + dy * k, oz + dz * k, width, pal.main, 2.4, dx, dy, dz, stretch / width);
      v.sprite(Puff.Spark, ox + dx * k, oy + dy * k, oz + dz * k, width * 0.4, pal.spark, 4, dx, dy, dz, stretch / width / 0.4);
    }
    v.sprite(Puff.Glow, end.x, end.y, end.z, 0.8, pal.main, 1.6);
    for (let i = 0; i < 2; i++) {
      const s = drain ? -len / 0.5 : 3;
      v.emit(Puff.Spark, end.x + rnd(0.3), end.y + rnd(0.3), end.z + rnd(0.3), (dx / len) * s, (dy / len) * s + (drain ? 0 : rnd(3)), (dz / len) * s, { life: drain ? 0.45 : 0.3, size0: 0.05, size1: 0.02, color: pal.spark, glow: 3, drag: 0, stretch: 4 });
    }
  }

  private updateHandFlame(dt: number, now: number, ctx: CastContext): void {
    if (!this.handFlameOn(ctx)) return;
    const v = this.vfx;
    const hx = ctx.x + Math.sin(ctx.yaw) * HAND_FORWARD;
    const hz = ctx.z + Math.cos(ctx.yaw) * HAND_FORWARD;
    const hy = ctx.y + HAND_HEIGHT + 0.12;
    const spell = ctx.held!;
    const pal = paletteOf(spell);
    v.sprite(Puff.Glow, hx, hy + 0.12, hz, 0.5 + 0.04 * Math.sin(now * 31), pal.main, 0.7);
    if (pal.body !== 'flame') {
      this.flameAcc += dt * 24;
      for (; this.flameAcc >= 1; this.flameAcc--) {
        const a = now * 7 + Math.random() * 1.5;
        if (pal.body === 'bolt') this.scenery.bolt(hx + rnd(0.16), hy + rnd(0.1), hz + rnd(0.16), hx + rnd(0.2), hy + 0.25 + rnd(0.12), hz + rnd(0.2), pal.spark, 0.025, 0.08);
        else if (pal.body === 'rock') v.emit(Puff.Smoke, hx + Math.cos(a) * 0.12, hy + 0.1, hz + Math.sin(a) * 0.12, 0, 0.1, 0, { life: 0.4, size0: 0.1, size1: 0.07, color: pal.main, alpha: 0.8 });
        else if (pal.body === 'water') v.emit(Puff.Flame, hx + rnd(0.03), hy + 0.1, hz + rnd(0.03), rnd(0.1), 0.1, rnd(0.1), { life: 0.35, size0: 0.14, size1: 0.1, color: pal.main, glow: 0.9 });
        else v.emit(Puff.Spark, hx + Math.cos(a) * 0.17, hy + Math.random() * 0.3, hz + Math.sin(a) * 0.17, -Math.sin(a) * 1.3, 0.3, Math.cos(a) * 1.3, { life: 0.25, size0: 0.02, size1: 0.01, color: pal.spark, glow: 1.6, stretch: 7 });
      }
      return;
    }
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
    const radius = Math.min(2.2, 1.1 + (charge.spell.projectile?.splashRadius ?? charge.spell.area?.radius ?? 0) * 0.2);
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
    let color = ctx.held ? this.tintOf(ctx.held) : C_FIRE;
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
