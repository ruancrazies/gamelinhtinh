/**
 * Client runtime for spells (GDD Ch.1 + Ch.4). Rules (mana, cooldowns, hold-to-cast, projectile
 * stepping) live in `@shared/spells`; this class turns the cast events into projectiles, particles,
 * damage on NPCs and the burn status.
 */
import * as THREE from 'three';
import type { ColliderGrid } from '@shared/collision';
import { computeDamage, findHits, type CombatTarget } from '@shared/combat';
import {
  spellDamageAtAttack,
  SPELL_POWER,
  stepProjectile,
  targetsInRadius,
  type CastEvent,
  type ProjectileState,
  type SpellDef,
} from '@shared/spells';
import type { Combatant, CombatWorld } from './CombatWorld';
import type { CombatFx } from './CombatFx';
import type { PlayerStats } from './PlayerController';

/** Where and in which direction the caster stands. */
export interface CastContext {
  x: number;
  y: number;
  z: number;
  yaw: number;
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
  age: number;
  life: number;
  radius: number;
}

interface LiveProjectile {
  spell: SpellDef;
  state: ProjectileState;
  y: number;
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
const BURN_TICK = 0.5;
const HAND_FORWARD = 0.7;
const HAND_HEIGHT = 1.25;

const C_FIRE_HOT = new THREE.Color(0xfff2a8);
const C_FIRE_MID = new THREE.Color(0xff8a2a);
const C_FIRE_COLD = new THREE.Color(0xc2300d);
const C_PURE_HOT = new THREE.Color(0xf2e6ff);
const C_PURE_COLD = new THREE.Color(0x6a3fd1);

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
  private now = 0;
  private streaming: SpellDef | null = null;
  private pulseTimer = 0;
  private handFlame = false;
  private emitAcc = 0;
  private flameAcc = 0;

  constructor(
    private readonly npcs: CombatWorld,
    private readonly colliders: ColliderGrid,
    private readonly fx: CombatFx,
    private readonly stats: PlayerStats,
    private readonly attackPower: () => number = () => SPELL_POWER,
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
    switch (ev.type) {
      case 'cast':
        if (ev.spell.projectile) this.spawnProjectile(ev.spell, ctx);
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
        if (ev.spell.stream) this.streamTick(ev.spell, ctx);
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

  private damageNpc(npc: Combatant, spell: SpellDef, mult: number, dirX: number, dirZ: number, knockMult: number): void {
    const dmg = spellDamageAtAttack(spell, this.attackPower(), npc.reduction, mult * this.npcs.elementMult(npc, spell.element));
    const { result } = this.npcs.applyHit(npc, dmg, spell.reaction, dirX, dirZ, spell.knockback * knockMult, this.now);
    this.stats.hits++;
    this.stats.totalDamage += result.damage;
    const at = new THREE.Vector3(npc.x, npc.y + npc.height + 0.1, npc.z);
    this.fx.spawnText(String(result.damage), at, spell.element === 'Hoa' ? 'heavy' : 'normal');
    this.afterDamage(npc, spell, result.killed, at);
  }

  private afterDamage(npc: Combatant, spell: SpellDef, killed: boolean, at: THREE.Vector3): void {
    if (killed) {
      this.stats.kills++;
      this.burning.delete(npc);
      this.streamAcc.delete(npc);
      this.fx.spawnText('KO', at.clone().add(new THREE.Vector3(0, 0.45, 0)), 'kill');
    } else if (spell.burn) {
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
        const dmg = computeDamage({ base: b.dps * BURN_TICK, reduction: npc.reduction, elementMult: this.npcs.elementMult(npc, 'Hoa') });
        const res = this.npcs.applyDot(npc, dmg, this.now);
        this.stats.totalDamage += res.damage;
        const at = new THREE.Vector3(npc.x, npc.y + npc.height + 0.1, npc.z);
        this.fx.spawnText(String(res.damage), at, 'normal');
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

  private blockedAt(x: number, z: number, y: number): boolean {
    const p = { x, y, z };
    this.colliders.resolveHorizontal(p, 0.12, 0.2);
    return Math.abs(p.x - x) + Math.abs(p.z - z) > 1e-4;
  }

  private lineBlocked(ctx: CastContext, t: CombatTarget): boolean {
    const dx = t.x - ctx.x;
    const dz = t.z - ctx.z;
    const d = Math.hypot(dx, dz);
    const n = Math.max(1, Math.floor(d / 0.8));
    for (let i = 1; i < n; i++) {
      const k = i / n;
      if (this.blockedAt(ctx.x + dx * k, ctx.z + dz * k, ctx.y + 1.2)) return true;
    }
    return false;
  }

  // -------------------------------------------------------------------------------------------
  // Projectiles (Hỏa Cầu, Ma Lực Đạn)
  // -------------------------------------------------------------------------------------------

  private spawnProjectile(spell: SpellDef, ctx: CastContext): void {
    const def = spell.projectile!;
    const dirX = Math.sin(ctx.yaw);
    const dirZ = Math.cos(ctx.yaw);
    const y = ctx.y + 1.3;
    const state: ProjectileState = {
      x: ctx.x + dirX * 0.8,
      z: ctx.z + dirZ * 0.8,
      dirX,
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
      const core = new THREE.Mesh(this.sphereGeo, additive(0xfff6c8, 1));
      core.scale.setScalar(0.2);
      const glow = new THREE.Mesh(this.sphereGeo, additive(spell.color, 0.55));
      glow.scale.setScalar(0.42);
      group.add(core, glow);
    } else {
      const core = new THREE.Mesh(this.boltGeo, additive(0xffffff, 1));
      core.scale.set(0.05, 1.3, 0.05);
      core.rotation.x = Math.PI / 2;
      const glow = new THREE.Mesh(this.boltGeo, additive(spell.color, 0.5));
      glow.scale.set(0.13, 1.7, 0.13);
      glow.rotation.x = Math.PI / 2;
      group.add(core, glow);
      group.rotation.y = ctx.yaw;
    }
    group.position.set(state.x, y, state.z);
    this.group.add(group);
    this.projectiles.push({ spell, state, y, group, mats, trailAcc: 0 });

    // Muzzle burst.
    const [hot, cold] = this.palette(spell);
    for (let i = 0; i < 7; i++) {
      const a = ctx.yaw + (Math.random() - 0.5) * 0.9;
      const s = 3 + Math.random() * 3;
      this.emit(state.x, y, state.z, Math.sin(a) * s, (Math.random() - 0.3) * 1.5, Math.cos(a) * s, 0.25, 0.22, 0.05, hot, cold);
    }
  }

  private updateProjectiles(dt: number): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      const step = stepProjectile(p.state, dt, this.npcs.npcs, (x, z) => this.blockedAt(x, z, p.y));
      p.group.position.set(p.state.x, p.y, p.state.z);

      // Trail.
      const [hot, cold] = this.palette(p.spell);
      p.trailAcc += dt * (p.spell.form === 'orb' ? 70 : 90);
      while (p.trailAcc >= 1) {
        p.trailAcc -= 1;
        this.emit(
          p.state.x - p.state.dirX * Math.random() * 0.6 + (Math.random() - 0.5) * 0.15,
          p.y + (Math.random() - 0.5) * 0.15,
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
          this.emit(p.state.x, p.y, p.state.z, (Math.random() - 0.5) * 2, Math.random() * 1.2, (Math.random() - 0.5) * 2, 0.3, 0.25, 0.05, hot, cold);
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
    const iz = state.z - state.dirZ * 0.15;
    const [hot, cold] = this.palette(spell);

    const burst = def.splashRadius > 0 ? 24 : 10;
    for (let k = 0; k < burst; k++) {
      const a = Math.random() * Math.PI * 2;
      const s = 1.5 + Math.random() * (def.splashRadius > 0 ? 4.5 : 3);
      this.emit(ix, p.y, iz, Math.cos(a) * s, 0.5 + Math.random() * 2.5, Math.sin(a) * s, 0.35 + Math.random() * 0.25, 0.3, 0.05, hot, cold, 1.5);
    }
    this.spawnFlash(ix, p.y, iz, def.splashRadius > 0 ? def.splashRadius : 0.8, spell.color);

    if (direct) this.damageNpc(direct, spell, 1, state.dirX, state.dirZ, 1);
    if (def.splashRadius > 0) {
      for (const t of targetsInRadius(ix, iz, def.splashRadius, this.npcs.npcs)) {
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
        this.damageNpc(npc, spell, def.splashMult, dx, dz, 0.6);
      }
    }
  }

  private removeProjectileMesh(p: LiveProjectile): void {
    this.group.remove(p.group);
    for (const m of p.mats) m.dispose();
  }

  // -------------------------------------------------------------------------------------------
  // Flame stream (Phun Lửa)
  // -------------------------------------------------------------------------------------------

  private streamTick(spell: SpellDef, ctx: CastContext): void {
    const st = spell.stream!;
    this.pulseTimer += st.tickInterval;
    const pulse = this.pulseTimer >= st.pulseInterval;
    if (pulse) this.pulseTimer -= st.pulseInterval;

    const hits = findHits({ x: ctx.x, z: ctx.z }, ctx.yaw, st, this.npcs.npcs).filter((t) => !this.lineBlocked(ctx, t));
    for (const t of hits) {
      const npc = t as Combatant;
      const dx = npc.x - ctx.x;
      const dz = npc.z - ctx.z;
      const d = Math.hypot(dx, dz) || 1;
      const dmg = spellDamageAtAttack(spell, this.attackPower(), npc.reduction, this.npcs.elementMult(npc, spell.element));
      const res = pulse
        ? this.npcs.applyHit(npc, dmg, spell.reaction, dx / d, dz / d, spell.knockback, this.now).result
        : this.npcs.applyDot(npc, dmg, this.now);
      if (pulse) this.stats.hits++;
      this.stats.totalDamage += res.damage;
      this.streamAcc.set(npc, (this.streamAcc.get(npc) ?? 0) + res.damage);
      this.afterDamage(npc, spell, res.killed, new THREE.Vector3(npc.x, npc.y + npc.height + 0.1, npc.z));
    }
    if (pulse) this.flushStreamText();
  }

  /** Shows the damage accumulated per target as one number instead of one per tick. */
  private flushStreamText(): void {
    for (const [npc, total] of this.streamAcc) {
      if (total > 0) {
        this.fx.spawnText(String(total), new THREE.Vector3(npc.x, npc.y + npc.height + 0.1, npc.z), 'heavy');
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
      const speed = ((spell.stream.range + 0.5) / life) * (0.8 + Math.random() * 0.22);
      const p = this.emit(
        ox,
        oy,
        oz,
        Math.sin(a) * speed,
        (Math.random() - 0.4) * 1.2,
        Math.cos(a) * speed,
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

  private palette(spell: SpellDef): [THREE.Color, THREE.Color] {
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
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.7,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(this.sphereGeo, mat);
    mesh.position.set(x, y, z);
    mesh.scale.setScalar(0.2);
    this.group.add(mesh);
    this.flashes.push({ mesh, mat, age: 0, life: 0.22, radius });
  }

  private updateFlashes(dt: number): void {
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i];
      f.age += dt;
      const u = f.age / f.life;
      if (u >= 1) {
        this.group.remove(f.mesh);
        f.mat.dispose();
        this.flashes.splice(i, 1);
        continue;
      }
      f.mesh.scale.setScalar(f.radius * (0.25 + 0.75 * Math.sqrt(u)));
      f.mat.opacity = 0.7 * (1 - u);
    }
  }
}
