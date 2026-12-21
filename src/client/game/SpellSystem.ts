/**
 * Client runtime for spells (GDD Ch.1 + Ch.4). Rules (mana, cooldowns, hold-to-cast, projectile
 * stepping) live in `@shared/spells`; this class turns the cast events into projectiles, particles,
 * damage on NPCs and the burn status.
 */
import * as THREE from 'three';
import type { ColliderGrid } from '@shared/collision';
import {
  canAttackTarget,
  computeDamage,
  DEFAULT_PVP_ENABLED,
  findHits,
  type AttackerId,
  type CombatTarget,
} from '@shared/combat';
import { MUZZLE_FORWARD, MUZZLE_HEIGHT, type AimSolution } from '@shared/aiming';
import { isWorldSolid, segmentClear } from '@shared/walkPhysics';
import {
  computeSpellDamage,
  getSpellPresentation,
  SPELL_POWER,
  stepProjectile,
  targetsInRadius,
  type CastEvent,
  type ProjectileState,
  type SpellRule,
  type SpellTier,
} from '@shared/spells';
import { BASE_COMBAT_STATS, type PlayerLevelStats } from '@shared/leveling';
import type { Combatant, CombatWorld } from './CombatWorld';
import type { CombatFx } from './CombatFx';
import type { CombatFeel, HitFeelKind } from './CombatFeel';
import type { PlayerStats } from './PlayerController';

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

interface LiveProjectile {
  spell: SpellRule;
  tier: SpellTier;
  state: ProjectileState;
  group: THREE.Group;
  mats: THREE.MeshBasicMaterial[];
  trailAcc: number;
}

interface Burning {
  left: number;
  acc: number;
  dps: number;
}

const POOL_SIZE = 280;
const FLASH_POOL_SIZE = 12;
const BURN_TICK = 0.5;
const HAND_FORWARD = 0.7;
const HAND_HEIGHT = 1.25;

const C_FIRE_HOT = new THREE.Color(0xfff2a8);
const C_FIRE_MID = new THREE.Color(0xff8a2a);
const C_FIRE_COLD = new THREE.Color(0xc2300d);
const C_PURE_HOT = new THREE.Color(0xf2e6ff);
const C_PURE_COLD = new THREE.Color(0x6a3fd1);

export type SpellAttackerStats = Pick<PlayerLevelStats, 'atk' | 'armorPenetration' | 'critChance' | 'critDamage'>;

const DEFAULT_ATTACKER_STATS: SpellAttackerStats = {
  atk: SPELL_POWER,
  armorPenetration: BASE_COMBAT_STATS.armorPenetration,
  critChance: BASE_COMBAT_STATS.critChance,
  critDamage: BASE_COMBAT_STATS.critDamage,
};

export class SpellSystem {
  readonly group = new THREE.Group();

  private readonly particles: Particle[] = [];
  private readonly flashes: Flash[] = [];
  private readonly projectiles: LiveProjectile[] = [];
  private readonly burning = new Map<Combatant, Burning>();
  private readonly streamAcc = new Map<Combatant, number>();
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
  private streaming: SpellRule | null = null;
  private pulseTimer = 0;
  private handFlame = false;
  private emitAcc = 0;
  private flameAcc = 0;
  private readonly aimMarker: THREE.Mesh;
  /** Set by `showAim`; a frame without it hides the reticle (left play mode, dead...). */
  private aimFresh = false;
  /** World seed for terrain / landmark solidity (projectiles and line of sight). */
  worldSeed = 0;

  constructor(
    private readonly npcs: CombatWorld,
    private readonly colliders: ColliderGrid,
    private readonly fx: CombatFx,
    private readonly stats: PlayerStats,
    private readonly attackerStats: () => SpellAttackerStats = () => DEFAULT_ATTACKER_STATS,
    private readonly attackerId: AttackerId = 'player_1',
    private readonly pvpEnabled: () => boolean = () => DEFAULT_PVP_ENABLED,
  ) {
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
    return this.streaming !== null;
  }

  /** Clears everything in flight (death / leaving play mode). */
  reset(): void {
    for (const p of this.projectiles) this.removeProjectileMesh(p);
    this.projectiles.length = 0;
    this.streaming = null;
    this.handFlame = false;
    this.burning.clear();
    this.streamAcc.clear();
    this.handLight.intensity = 0;
  }

  // -------------------------------------------------------------------------------------------
  // Cast events
  // -------------------------------------------------------------------------------------------

  handle(ev: CastEvent, ctx: CastContext, now: number): void {
    this.now = now;
    this.lastCasterPos.set(ctx.x, ctx.y, ctx.z);
    switch (ev.type) {
      case 'cast':
        if (ev.spell.projectile) this.spawnProjectile(ev.spell, ev.tier, ctx);
        break;
      case 'holdStart':
        if (ev.spell.form === 'stream') {
          this.streaming = ev.spell;
          this.pulseTimer = 0;
        } else if (ev.spell.form === 'utility') {
          this.handFlame = true;
        }
        break;
      case 'holdTick':
        if (ev.spell.stream) this.streamTick(ev.spell, ev.tier, ctx);
        break;
      case 'holdEnd':
        if (ev.spell.form === 'stream') {
          this.streaming = null;
          this.flushStreamText();
        } else if (ev.spell.form === 'utility') {
          this.handFlame = false;
        }
        break;
      case 'fail':
        if (ev.reason === 'no_mana') {
          this.fx.spawnText('Hết ma năng', new THREE.Vector3(ctx.x, ctx.y + 2.3, ctx.z), 'normal');
        }
        break;
    }
  }

  // -------------------------------------------------------------------------------------------
  // Per-frame update
  // -------------------------------------------------------------------------------------------

  update(dt: number, now: number, ctx: CastContext): void {
    this.now = now;
    this.lastCasterPos.set(ctx.x, ctx.y, ctx.z);
    if (!this.aimFresh) this.aimMarker.visible = false;
    this.aimFresh = false;
    this.updateProjectiles(dt);
    this.updateBurning(dt);
    this.emitStreamParticles(dt, ctx);
    this.updateHandFlame(dt, now, ctx);
    this.updateParticles(dt);
    this.updateFlashes(dt);
  }

  // -------------------------------------------------------------------------------------------
  // Damage helpers
  // -------------------------------------------------------------------------------------------

  private colorOf(spell: SpellRule): number {
    return getSpellPresentation(spell.id)?.color ?? 0xffffff;
  }

  private damageNpc(npc: Combatant, spell: SpellRule, tier: SpellTier, mult: number, dirX: number, dirZ: number, knockMult: number): void {
    const attacker = this.attackerStats();
    const hit = computeSpellDamage(spell, attacker.atk, {
      tier,
      mult,
      elementMult: this.npcs.elementMult(npc, spell.element),
      targetDef: npc.defense,
      armorPenetration: attacker.armorPenetration,
      critChance: attacker.critChance,
      critDamage: attacker.critDamage,
      reduction: npc.reduction,
      rand: Math.random,
    });
    const { result } = this.npcs.applyHit(npc, hit.amount, spell.reaction, dirX, dirZ, spell.knockback * knockMult, this.now, this.attackerId, hit.blocked);
    this.stats.hits++;
    this.stats.totalDamage += result.damage;
    this.tmpAt.set(npc.x, npc.y + npc.height + 0.1, npc.z);
    this.fx.spawnText(
      hit.blocked ? 'Chặn' : String(Math.round(result.damage)),
      this.tmpAt,
      !hit.blocked && spell.element === 'Hoa' ? 'heavy' : 'normal',
    );
    this.afterDamage(npc, spell, result.killed, this.tmpAt, hit.blocked);

    if (!hit.blocked) {
      const isBig = (spell.projectile?.splashRadius ?? 0) > 0;
      const feelKind: HitFeelKind = result.killed
        ? 'kill'
        : isBig
          ? 'spell_big'
          : spell.reaction === 'knockdown'
            ? 'heavy'
            : 'spell_small';
      this.tmpAt.set(npc.x, npc.y + npc.height * 0.58, npc.z);
      this.tmpDir.set(dirX, 0.25, dirZ);
      this.feel?.onHit({
        kind: feelKind,
        at: this.tmpAt,
        dir: this.tmpDir,
        target: npc,
        damage: result.damage,
        element: spell.element,
        colorHex: this.colorOf(spell),
        viewerPos: this.lastCasterPos,
      });
    }
  }

  private afterDamage(npc: Combatant, spell: SpellRule, killed: boolean, at: { x: number; y: number; z: number }, blocked = false): void {
    if (killed) {
      this.stats.kills++;
      this.burning.delete(npc);
      this.streamAcc.delete(npc);
      this.fx.spawnText('KO', { x: at.x, y: at.y + 0.45, z: at.z }, 'kill');
    } else if (spell.burn && !blocked) {
      this.ignite(npc, spell.burn.dps, spell.burn.seconds);
    }
  }

  private ignite(npc: Combatant, dps: number, seconds: number): void {
    const cur = this.burning.get(npc);
    if (!cur) {
      this.burning.set(npc, { left: seconds, acc: 0, dps });
    } else {
      cur.left = Math.max(cur.left, seconds);
      cur.dps = Math.max(cur.dps, dps);
    }
  }

  private updateBurning(dt: number): void {
    for (const [npc, b] of this.burning) {
      if (!npc.alive) {
        this.burning.delete(npc);
        continue;
      }
      b.left -= dt;
      b.acc += dt;
      // Embers above the burning NPC.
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
      while (b.acc >= BURN_TICK) {
        b.acc -= BURN_TICK;
        const hit = computeDamage({
          base: b.dps * BURN_TICK,
          targetDef: npc.defense,
          elementMult: this.npcs.elementMult(npc, 'Hoa'),
          reduction: npc.reduction,
          isDot: true,
        });
        const res = this.npcs.applyDot(npc, hit.amount, this.now, this.attackerId);
        this.stats.totalDamage += res.damage;
        const at = new THREE.Vector3(npc.x, npc.y + npc.height + 0.1, npc.z);
        this.fx.spawnText(String(Math.round(res.damage)), at, 'normal');
        if (res.killed) {
          this.stats.kills++;
          this.fx.spawnText('KO', at.clone().add(new THREE.Vector3(0, 0.45, 0)), 'kill');
          this.burning.delete(npc);
          break;
        }
      }
      if (b.left <= 0) this.burning.delete(npc);
    }
  }

  // -------------------------------------------------------------------------------------------
  // World blocking
  // -------------------------------------------------------------------------------------------

  /** Colliders only (buildings, walls, pillars), at height y. */
  readonly colliderAt = (x: number, y: number, z: number): boolean => {
    const p = { x, y, z };
    this.colliders.resolveHorizontal(p, 0.12, 0.2);
    return Math.abs(p.x - x) + Math.abs(p.z - z) > 1e-4;
  };

  /** Colliders, terrain and mesh-landmark bodies. */
  private blockedAt(x: number, z: number, y: number): boolean {
    return this.colliderAt(x, y, z) || isWorldSolid(x, y, z, this.worldSeed);
  }

  /** Line of sight from the caster's hand to the target's chest (3D: over a ledge, under a platform...). */
  private lineBlocked(ctx: CastContext, t: CombatTarget): boolean {
    const npc = t as Combatant;
    return !segmentClear(ctx.x, ctx.y + MUZZLE_HEIGHT, ctx.z, npc.x, npc.y + npc.height * 0.6, npc.z, this.worldSeed, this.colliderAt, 0.8);
  }

  // -------------------------------------------------------------------------------------------
  // Projectiles (Hỏa Cầu, Ma Lực Đạn)
  // -------------------------------------------------------------------------------------------

  private spawnProjectile(spell: SpellRule, tier: SpellTier, ctx: CastContext): void {
    const def = spell.projectile!;
    // Leaves the hand along the solved 3D aim (towards a locked target, or the look direction)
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
      group.rotation.set(-Math.asin(Math.max(-1, Math.min(1, dirY))), Math.atan2(dirX, dirZ), 0, 'YXZ');
    }
    group.position.set(state.x, y, state.z);
    this.group.add(group);
    this.projectiles.push({ spell, tier, state, group, mats, trailAcc: 0 });

    // Muzzle burst.
    const [hot, cold] = this.palette(spell);
    for (let i = 0; i < 7; i++) {
      const a = ctx.yaw + (Math.random() - 0.5) * 0.9;
      const s = 3 + Math.random() * 3;
      this.emit(state.x, y, state.z, Math.sin(a) * s, (Math.random() - 0.3) * 1.5, Math.cos(a) * s, 0.25, 0.22, 0.05, hot, cold);
    }
  }

  private eligibleTargets(): Combatant[] {
    const pvp = this.pvpEnabled();
    return this.npcs.npcs.filter((t) => canAttackTarget(this.attackerId, 'player', t, pvp));
  }

  private updateProjectiles(dt: number): void {
    const targets = this.eligibleTargets();
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      const step = stepProjectile(p.state, dt, targets, (x, z, y) => this.blockedAt(x, z, y ?? 0));
      const py = p.state.y ?? 0;
      p.group.position.set(p.state.x, py, p.state.z);

      // Trail.
      const [hot, cold] = this.palette(p.spell);
      p.trailAcc += dt * (p.spell.form === 'orb' ? 70 : 90);
      while (p.trailAcc >= 1) {
        p.trailAcc -= 1;
        this.emit(
          p.state.x - p.state.dirX * Math.random() * 0.6 + (Math.random() - 0.5) * 0.15,
          py - (p.state.dirY ?? 0) * Math.random() * 0.6 + (Math.random() - 0.5) * 0.15,
          p.state.z - p.state.dirZ * Math.random() * 0.6 + (Math.random() - 0.5) * 0.15,
          (Math.random() - 0.5) * 0.6,
          (Math.random() - 0.5) * 0.6 + (p.spell.form === 'orb' ? 0.5 : 0),
          (Math.random() - 0.5) * 0.6,
          p.spell.form === 'orb' ? 0.4 : 0.22,
          p.spell.form === 'orb' ? 0.3 : 0.14,
          0.02,
          hot,
          cold,
        );
      }

      if (step.hit || step.blocked) {
        this.impact(p, step.hit as Combatant | null);
        this.removeProjectileMesh(p);
        this.projectiles.splice(i, 1);
      } else if (step.expired) {
        for (let k = 0; k < 5; k++) {
          this.emit(p.state.x, py, p.state.z, (Math.random() - 0.5) * 2, Math.random() * 1.2, (Math.random() - 0.5) * 2, 0.3, 0.25, 0.05, hot, cold);
        }
        this.removeProjectileMesh(p);
        this.projectiles.splice(i, 1);
      }
    }
  }

  private impact(p: LiveProjectile, direct: Combatant | null): void {
    const { spell, state } = p;
    const def = spell.projectile!;
    // Pull the impact point slightly back so it does not sit inside a wall.
    const ix = state.x - state.dirX * 0.15;
    const iy = (state.y ?? 0) - (state.dirY ?? 0) * 0.15;
    const iz = state.z - state.dirZ * 0.15;
    const [hot, cold] = this.palette(spell);

    const burst = def.splashRadius > 0 ? 24 : 10;
    for (let k = 0; k < burst; k++) {
      const a = Math.random() * Math.PI * 2;
      const s = 1.5 + Math.random() * (def.splashRadius > 0 ? 4.5 : 3);
      this.emit(ix, iy, iz, Math.cos(a) * s, 0.5 + Math.random() * 2.5, Math.sin(a) * s, 0.35 + Math.random() * 0.25, 0.3, 0.05, hot, cold, 1.5);
    }
    this.spawnFlash(ix, iy, iz, def.splashRadius > 0 ? def.splashRadius : 0.8, this.colorOf(spell));

    let hitAny = false;
    if (direct) {
      this.damageNpc(direct, spell, p.tier, 1, state.dirX, state.dirZ, 1);
      hitAny = true;
    }
    if (def.splashRadius > 0) {
      for (const t of targetsInRadius(ix, iz, def.splashRadius, this.eligibleTargets(), iy)) {
        if (t === direct) continue;
        const npc = t as Combatant;
        let dx = npc.x - ix;
        let dz = npc.z - iz;
        const d = Math.hypot(dx, dz);
        if (d < 0.001) {
          dx = state.dirX;
          dz = state.dirZ;
        } else {
          dx /= d;
          dz /= d;
        }
        this.damageNpc(npc, spell, p.tier, def.splashMult, dx, dz, 0.6);
        hitAny = true;
      }
      // Explosion still shakes & sparks when hitting ground / walls with no targets inside
      if (!hitAny) {
        this.tmpAt.set(ix, iy, iz);
        this.tmpDir.set(-state.dirX, 0.6, -state.dirZ);
        this.feel?.onHit({
          kind: 'spell_big',
          at: this.tmpAt,
          dir: this.tmpDir,
          target: null,
          element: spell.element,
          colorHex: this.colorOf(spell),
          viewerPos: this.lastCasterPos,
        });
      }
    } else if (!hitAny) {
      // Bolt hit wall/ground: emit small sparks at impact without target flash
      this.tmpAt.set(ix, iy, iz);
      this.tmpDir.set(-state.dirX, 0.4, -state.dirZ);
      this.feel?.onHit({
        kind: 'spell_small',
        at: this.tmpAt,
        dir: this.tmpDir,
        target: null,
        element: spell.element,
        colorHex: this.colorOf(spell),
        viewerPos: this.lastCasterPos,
      });
    }
  }

  private removeProjectileMesh(p: LiveProjectile): void {
    this.group.remove(p.group);
    for (const m of p.mats) m.dispose();
  }

  // -------------------------------------------------------------------------------------------
  // Flame stream (Phun Lửa)
  // -------------------------------------------------------------------------------------------

  private streamTick(spell: SpellRule, tier: SpellTier, ctx: CastContext): void {
    const st = spell.stream!;
    this.pulseTimer += st.tickInterval;
    const pulse = this.pulseTimer >= st.pulseInterval;
    if (pulse) this.pulseTimer -= st.pulseInterval;

    // 3D cone along the look pitch: from a ledge the flame reaches down, but not through the ledge
    const hits = findHits({ x: ctx.x, y: ctx.y, z: ctx.z, height: 1.75 }, ctx.yaw, { ...st, pitch: ctx.pitch ?? 0 }, this.eligibleTargets()).filter(
      (t) => !this.lineBlocked(ctx, t),
    );
    for (const t of hits) {
      const npc = t as Combatant;
      const dx = npc.x - ctx.x;
      const dz = npc.z - ctx.z;
      const d = Math.hypot(dx, dz) || 1;
      const attacker = this.attackerStats();
      const hit = computeSpellDamage(spell, attacker.atk, {
        tier,
        elementMult: this.npcs.elementMult(npc, spell.element),
        targetDef: npc.defense,
        armorPenetration: attacker.armorPenetration,
        critChance: attacker.critChance,
        critDamage: attacker.critDamage,
        reduction: npc.reduction,
        rand: Math.random,
      });
      if (hit.blocked) {
        if (pulse) {
          this.npcs.applyHit(npc, 0, spell.reaction, dx / d, dz / d, 0, this.now, this.attackerId, true);
          this.stats.hits++;
          if ((this.streamAcc.get(npc) ?? 0) <= 0) {
            this.fx.spawnText('Chặn', new THREE.Vector3(npc.x, npc.y + npc.height + 0.1, npc.z), 'normal');
          }
        }
        continue;
      }
      const res = pulse
        ? this.npcs.applyHit(npc, hit.amount, spell.reaction, dx / d, dz / d, spell.knockback, this.now, this.attackerId, false).result
        : this.npcs.applyDot(npc, hit.amount, this.now, this.attackerId);
      if (pulse) this.stats.hits++;
      this.stats.totalDamage += res.damage;
      this.streamAcc.set(npc, (this.streamAcc.get(npc) ?? 0) + res.damage);
      this.tmpAt.set(npc.x, npc.y + npc.height + 0.1, npc.z);
      this.afterDamage(npc, spell, res.killed, this.tmpAt, false);
      if (pulse || res.killed) {
        this.tmpAt.set(npc.x, npc.y + npc.height * 0.58, npc.z);
        this.tmpDir.set(dx / d, 0.25, dz / d);
        this.feel?.onHit({
          kind: res.killed ? 'kill' : 'spell_small',
          at: this.tmpAt,
          dir: this.tmpDir,
          target: npc,
          damage: res.damage,
          element: spell.element,
          colorHex: this.colorOf(spell),
          viewerPos: this.lastCasterPos,
        });
      }
    }
    if (pulse) this.flushStreamText();
  }

  /** Shows the damage accumulated per target as one number instead of one per tick. */
  private flushStreamText(): void {
    for (const [npc, total] of this.streamAcc) {
      if (total > 0) {
        this.fx.spawnText(String(Math.round(total)), new THREE.Vector3(npc.x, npc.y + npc.height + 0.1, npc.z), 'heavy');
      }
    }
    this.streamAcc.clear();
  }

  private emitStreamParticles(dt: number, ctx: CastContext): void {
    const spell = this.streaming;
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

  // -------------------------------------------------------------------------------------------
  // Hand flame (Đốm Lửa)
  // -------------------------------------------------------------------------------------------

  private updateHandFlame(dt: number, now: number, ctx: CastContext): void {
    const hx = ctx.x + Math.sin(ctx.yaw) * HAND_FORWARD;
    const hz = ctx.z + Math.cos(ctx.yaw) * HAND_FORWARD;
    const hy = ctx.y + HAND_HEIGHT + 0.15;
    this.handLight.position.set(hx, hy + 0.2, hz);
    const target = this.handFlame ? 28 + Math.sin(now * 37) * 4 + Math.sin(now * 23) * 3 : 0;
    this.handLight.intensity += (target - this.handLight.intensity) * Math.min(1, dt * 12);
    if (!this.handFlame) return;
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

  // -------------------------------------------------------------------------------------------
  // Particles / flashes
  // -------------------------------------------------------------------------------------------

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
