/**
 * Third-person player: WASD movement (camera-relative), jump, sprint and a 3-hit basic-attack chain
 * (GDD Ch.4: right mouse = basic attack). Hits are resolved with the shared combat module.
 */
import * as THREE from 'three';
import type { ColliderGrid } from '@shared/collision';
import { SCALE_RULES } from '@shared/constants';
import { TERRAIN_BOUNDS } from '@shared/worldGrid';
import { getWaterSurfaceHeight, isDeepWater } from '@shared/worldWater';
import { getWalkableSurfaceHeight } from '@shared/terrainMath';
import { applyDamage, BASIC_COMBO, computeDamage, findHits, PLAYER_COMBAT, type AttackDef, type HitReaction } from '@shared/combat';
import { DEFAULT_LOADOUT, SpellCaster } from '@shared/spells';
import { damageReduction, scaleWeaponDamage, statsAtLevel, type PlayerProgress } from '@shared/leveling';
import { Humanoid } from './Humanoid';
import { SpellSystem, type CastContext } from './SpellSystem';
import type { NpcTarget } from './NpcManager';
import type { Combatant, CombatWorld } from './CombatWorld';
import type { CombatFx } from './CombatFx';

const WALK_SPEED = 4.2;
const RUN_SPEED = 7.4;
const JUMP_SPEED = 7.2;
const GRAVITY = 22;
const RADIUS = 0.4;
const HEIGHT = 1.75;
/** Base damage of the player's basic attack (stat-derived in the real game). (tạm) */
const PLAYER_ATTACK = 26;
/** tan of the maximum walkable slope (SCALE_RULES.maxWalkableSlopeDeg, with a little forgiveness). */
const MAX_SLOPE_TAN = Math.tan(((SCALE_RULES.maxWalkableSlopeDeg + 6) * Math.PI) / 180);

export interface PlayerStats {
  kills: number;
  totalDamage: number;
  hits: number;
}

export class PlayerController implements NpcTarget {
  readonly avatar: Humanoid;
  readonly position = new THREE.Vector3();
  readonly stats: PlayerStats = { kills: 0, totalDamage: 0, hits: 0 };
  readonly progress: PlayerProgress = { level: 1, exp: 0, bonusMpFromItems: 0 };
  readonly vitals: { hp: number; maxHp: number } = { hp: 0, maxHp: 0 };
  stamina: number = PLAYER_COMBAT.maxStamina;
  readonly radius = RADIUS;
  /** Where the player returns after dying (Respawn Shrine). */
  readonly respawn = { x: 0, z: 7, yaw: Math.PI };

  private staminaDelay = 0;
  private sinceHit = 999;
  private stagger = 0;
  private invuln = 0;
  private dodgeTime = 0;
  private dodgeDir = new THREE.Vector2();
  private kx = 0;
  private kz = 0;
  private flash = 0;
  private deathTimer = 0;
  private dead = false;
  yaw = Math.PI; // avatar facing
  camYaw = 0;
  camPitch = 0.28;
  camDistance = 6.5;

  private vy = 0;
  private grounded = true;
  private walkPhase = 0;
  private walkAmount = 0;

  // attack state
  private attackIdx = -1; // -1 = not attacking
  private attackTime = 0;
  private hitResolved = false;
  private comboTimer = 0; // time left to continue the chain after an attack ends
  private nextIdx = 0;
  private queued = false;
  private attackPressed = false;

  private readonly swordPivot = new THREE.Group();

  // spells (GDD Ch.4: ô chiêu Q E R T F)
  readonly caster: SpellCaster;
  readonly spells: SpellSystem;
  private castAnim = 0;
  private castPosed = false;

  constructor(
    private readonly seed: number,
    private readonly colliders: ColliderGrid,
    private readonly npcs: CombatWorld,
    private readonly fx: CombatFx,
  ) {
    const initialStats = this.levelStats;
    this.vitals.hp = this.vitals.maxHp = initialStats.maxHp;
    this.caster = new SpellCaster(DEFAULT_LOADOUT, initialStats.maxMp);
    this.spells = new SpellSystem(npcs, colliders, fx, this.stats, () => this.levelStats.atk);
    this.avatar = new Humanoid(HEIGHT, { skin: 0xe6bd98, shirt: 0xe9a93b, pants: 0x2b3350, hair: 0x2a1c14 });
    this.avatar.armL.visible = false; // avatar faces +Z, so its right hand is at -X: replaced by the sword arm below
    this.buildSword();
    this.avatar.body.add(this.swordPivot);
    this.avatar.group.visible = false;
  }

  get levelStats() {
    return statsAtLevel(this.progress.level, this.progress.bonusMpFromItems);
  }

  private buildSword(): void {
    const skin = new THREE.MeshStandardMaterial({ color: 0xe6bd98, roughness: 0.8 });
    const steel = new THREE.MeshStandardMaterial({ color: 0xcfd6e2, roughness: 0.25, metalness: 0.85 });
    const grip = new THREE.MeshStandardMaterial({ color: 0x4a2f1e, roughness: 0.9 });
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.11, 0.5), skin);
    arm.position.z = 0.25;
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 0.2), grip);
    handle.position.z = 0.56;
    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.05, 0.06), steel);
    guard.position.z = 0.68;
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.015, 1.0), steel);
    blade.position.z = 1.2;
    for (const m of [arm, handle, guard, blade]) m.castShadow = true;
    this.swordPivot.add(arm, handle, guard, blade);
    this.swordPivot.position.copy(this.avatar.shoulderR);
    this.swordPivot.position.x *= -1;
    this.swordPivot.position.y -= 0.05;
    this.setSwordPose(0.55, -0.2, 0);
  }

  private setSwordPose(x: number, y: number, z: number): void {
    this.swordPivot.rotation.set(x, y, z);
  }

  get x(): number {
    return this.position.x;
  }

  get z(): number {
    return this.position.z;
  }

  get y(): number {
    return this.position.y;
  }

  get alive(): boolean {
    return !this.dead;
  }

  /** Seconds left of dodge invulnerability (for the HUD). */
  get dodging(): boolean {
    return this.dodgeTime > 0;
  }

  /** Called by NPCs. Returns false when the hit was avoided (dodge i-frames / already dead). */
  receiveHit(damage: number, dirX: number, dirZ: number, knockback = 4, reaction: HitReaction = 'flinch'): boolean {
    if (this.dead || this.invuln > 0 || !this.visible) return false;
    const reducedDamage = Math.max(0.01, damage * (1 - damageReduction(this.levelStats.def, this.progress.level)));
    const r = applyDamage(this.vitals, reducedDamage);
    this.sinceHit = 0;
    this.flash = 1;
    // GDD Ch.4 hit reactions: khựng (short), choáng (longer), ngã (longest).
    this.stagger = reaction === 'knockdown' ? 0.9 : reaction === 'stun' ? 0.6 : PLAYER_COMBAT.staggerSeconds;
    this.kx = dirX * knockback;
    this.kz = dirZ * knockback;
    this.cancelAttack();
    this.caster.interrupt(); // GDD: trúng đòn ngắt niệm/giữ chiêu
    this.fx.spawnText(`-${r.damage}`, new THREE.Vector3(this.position.x, this.position.y + HEIGHT + 0.3, this.position.z), 'kill');
    if (r.killed) this.die();
    return true;
  }

  /** Damage over time (burn, poison, bleed): no stagger, does not interrupt casting. */
  receiveDot(damage: number, label: string): void {
    if (this.dead || !this.visible) return;
    const reducedDamage = Math.max(0.01, damage * (1 - damageReduction(this.levelStats.def, this.progress.level)));
    const r = applyDamage(this.vitals, reducedDamage);
    this.sinceHit = 0;
    this.flash = Math.max(this.flash, 0.4);
    this.fx.spawnText(`-${r.damage} ${label}`, new THREE.Vector3(this.position.x, this.position.y + HEIGHT + 0.3, this.position.z), 'normal');
    if (r.killed) this.die();
  }

  /** Called once when the player dies (GDD Ch.1: the carried bag drops). */
  onDeath: ((x: number, y: number, z: number) => void) | null = null;

  private die(): void {
    this.dead = true;
    this.deathTimer = PLAYER_COMBAT.respawnSeconds;
    this.fx.spawnText('Bạn đã ngã!', new THREE.Vector3(this.position.x, this.position.y + HEIGHT + 0.9, this.position.z), 'kill');
    this.onDeath?.(this.position.x, this.position.y, this.position.z);
  }

  private cancelAttack(): void {
    this.attackIdx = -1;
    this.queued = false;
    this.comboTimer = 0;
    this.setSwordPose(0.55, -0.2, 0);
  }

  /** Dodge roll (GDD: left mouse). Costs stamina, brief i-frames. */
  pressDodge(keys: ReadonlySet<string>): void {
    if (!this.visible || this.dead || this.dodgeTime > 0 || this.stagger > 0) return;
    if (this.stamina < PLAYER_COMBAT.dodgeCost) return;
    this.stamina -= PLAYER_COMBAT.dodgeCost;
    this.staminaDelay = PLAYER_COMBAT.staminaRegenDelay;
    let ix = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
    let iz = (keys.has('KeyS') ? 1 : 0) - (keys.has('KeyW') ? 1 : 0);
    if (ix === 0 && iz === 0) {
      // No input: dodge backwards from where we face.
      this.dodgeDir.set(-Math.sin(this.yaw), -Math.cos(this.yaw));
    } else {
      const len = Math.hypot(ix, iz);
      ix /= len;
      iz /= len;
      const s = Math.sin(this.camYaw);
      const c = Math.cos(this.camYaw);
      this.dodgeDir.set(ix * c + iz * s, -ix * s + iz * c);
      this.yaw = Math.atan2(this.dodgeDir.x, this.dodgeDir.y);
    }
    this.dodgeTime = PLAYER_COMBAT.dodgeDuration;
    this.invuln = PLAYER_COMBAT.dodgeInvuln;
    this.cancelAttack();
    this.caster.interrupt(); // né = hủy chiêu đang giữ
  }

  get visible(): boolean {
    return this.avatar.group.visible;
  }

  get attacking(): boolean {
    return this.attackIdx >= 0;
  }

  /** Current chain step shown in the HUD (1..3), 0 when idle. */
  get comboStep(): number {
    if (this.attackIdx >= 0) return this.attackIdx + 1;
    return this.comboTimer > 0 ? this.nextIdx : 0;
  }

  spawnAt(x: number, z: number, yaw: number): void {
    this.position.set(x, getWalkableSurfaceHeight(x, z, this.seed), z);
    this.yaw = yaw;
    this.camYaw = yaw + Math.PI; // camera sits behind the avatar
    this.vy = 0;
    this.grounded = true;
    this.dead = false;
    this.dodgeTime = this.stagger = this.invuln = 0;
    this.kx = this.kz = 0;
    this.avatar.body.rotation.x = 0;
    this.avatar.group.visible = true;
    this.sync();
  }

  hide(): void {
    this.caster.interrupt();
    this.spells.reset();
    this.avatar.group.visible = false;
    this.attackIdx = -1;
    this.comboTimer = 0;
  }

  /** Mouse look (pointer-lock deltas). */
  look(dx: number, dy: number): void {
    this.camYaw -= dx * 0.0025;
    this.camPitch = THREE.MathUtils.clamp(this.camPitch + dy * 0.002, -0.15, 1.2);
  }

  zoom(deltaY: number): void {
    this.camDistance = THREE.MathUtils.clamp(this.camDistance * (deltaY > 0 ? 1.1 : 1 / 1.1), 3, 14);
  }

  /** Call on right-mouse / J press. */
  pressAttack(): void {
    if (this.attackPressed || this.dead || this.stagger > 0 || this.dodgeTime > 0 || this.spells.isStreaming) return;
    this.attackPressed = true;
    if (this.attackIdx < 0) {
      this.startAttack(this.comboTimer > 0 ? this.nextIdx : 0);
    } else {
      this.queued = true;
    }
  }

  /** True while a flame stream is being sprayed. */
  get isStreaming(): boolean {
    return this.spells.isStreaming;
  }

  /** Q E R T F pressed (slot 0..4). */
  pressSpell(slot: number): void {
    if (!this.visible || this.dead || this.stagger > 0 || this.dodgeTime > 0) return;
    const spell = this.caster.slots[slot];
    if (spell && this.caster.check(slot) === 'ok') {
      if (spell.form === 'orb' || spell.form === 'bolt') this.yaw = this.aimYaw(spell.projectile?.range ?? 20);
      else if (spell.form === 'stream') this.yaw = this.camYaw + Math.PI;
      if (spell.form !== 'utility') this.cancelAttack(); // casting cancels the basic chain
    }
    this.caster.press(slot);
  }

  releaseSpell(slot: number): void {
    this.caster.release(slot);
  }

  releaseAllSpells(): void {
    for (let i = 0; i < this.caster.slots.length; i++) this.caster.release(i);
  }

  /** Camera-forward yaw, nudged onto the nearest NPC inside a narrow cone (soft aim assist for orbs/bolts). */
  private aimYaw(maxDist: number): number {
    const camYaw = this.camYaw + Math.PI;
    const fx = Math.sin(camYaw);
    const fz = Math.cos(camYaw);
    let best: Combatant | null = null;
    let bestAngle = Math.cos(0.38); // ~22° half-angle
    for (const n of this.npcs.npcs) {
      if (!n.alive) continue;
      const dx = n.x - this.position.x;
      const dz = n.z - this.position.z;
      const d = Math.hypot(dx, dz);
      if (d > maxDist || d < 0.01) continue;
      const cos = (dx * fx + dz * fz) / d;
      if (cos > bestAngle) {
        bestAngle = cos;
        best = n;
      }
    }
    return best ? Math.atan2(best.x - this.position.x, best.z - this.position.z) : camYaw;
  }

  private castContext(): CastContext {
    return { x: this.position.x, y: this.position.y, z: this.position.z, yaw: this.yaw };
  }

  releaseAttack(): void {
    this.attackPressed = false;
  }

  private startAttack(idx: number): void {
    this.attackIdx = idx;
    this.attackTime = 0;
    this.hitResolved = false;
    this.queued = false;
    this.comboTimer = 0;

    // Soft aim assist: snap to the closest living NPC roughly in front of the camera.
    const camFwdX = -Math.sin(this.camYaw);
    const camFwdZ = -Math.cos(this.camYaw);
    let best: Combatant | null = null;
    let bestScore = Infinity;
    for (const n of this.npcs.npcs) {
      if (!n.alive) continue;
      const dx = n.x - this.position.x;
      const dz = n.z - this.position.z;
      const d = Math.hypot(dx, dz);
      if (d > 4.5 || d < 0.01) continue;
      const cos = (dx * camFwdX + dz * camFwdZ) / d;
      if (cos < Math.cos(Math.PI * 0.45)) continue;
      if (d < bestScore) {
        bestScore = d;
        best = n;
      }
    }
    this.yaw = best ? Math.atan2(best.x - this.position.x, best.z - this.position.z) : Math.atan2(camFwdX, camFwdZ);
  }

  private resolveAttackHit(atk: AttackDef, now: number): void {
    const origin = { x: this.position.x, z: this.position.z };
    const slashPos = new THREE.Vector3(this.position.x, this.position.y + 1.0, this.position.z);
    this.fx.spawnSlash(slashPos, this.yaw, atk.range, atk.arc, atk.reaction === 'knockdown' ? 0xffb347 : 0xfff1c9);

    const hits = findHits(origin, this.yaw, atk, this.npcs.npcs);
    for (const t of hits) {
      const npc = t as Combatant;
      const dx = npc.x - origin.x;
      const dz = npc.z - origin.z;
      const d = Math.hypot(dx, dz) || 1;
      const dmg = computeDamage({
        base: scaleWeaponDamage(PLAYER_ATTACK, this.progress.level) * atk.damageMult,
        reduction: npc.reduction,
        elementMult: this.npcs.elementMult(npc, ''),
      });
      const { result } = this.npcs.applyHit(npc, dmg, atk.reaction, dx / d, dz / d, atk.knockback, now);
      this.stats.hits++;
      this.stats.totalDamage += result.damage;
      const at = new THREE.Vector3(npc.x, npc.y + npc.height + 0.1, npc.z);
      this.fx.spawnText(String(result.damage), at, atk.reaction === 'knockdown' ? 'heavy' : 'normal');
      if (result.killed) {
        this.stats.kills++;
        this.fx.spawnText('KO', at.clone().add(new THREE.Vector3(0, 0.45, 0)), 'kill');
      }
    }
  }

  update(dt: number, now: number, keys: ReadonlySet<string>): void {
    if (!this.visible) return;

    // --- timers / regen ---
    this.sinceHit += dt;
    this.flash = Math.max(0, this.flash - dt * 4);
    this.avatar.setFlash(this.flash);
    this.invuln = Math.max(0, this.invuln - dt);
    this.stagger = Math.max(0, this.stagger - dt);
    this.staminaDelay = Math.max(0, this.staminaDelay - dt);
    const sprinting = (keys.has('ShiftLeft') || keys.has('ShiftRight')) && (keys.has('KeyW') || keys.has('KeyA') || keys.has('KeyS') || keys.has('KeyD'));
    if (sprinting && !this.dead) {
      this.stamina = Math.max(0, this.stamina - 12 * dt);
      this.staminaDelay = PLAYER_COMBAT.staminaRegenDelay;
    } else if (this.staminaDelay <= 0) {
      this.stamina = Math.min(PLAYER_COMBAT.maxStamina, this.stamina + PLAYER_COMBAT.staminaRegen * dt);
    }
    if (!this.dead && this.sinceHit > PLAYER_COMBAT.outOfCombatDelay) {
      this.vitals.hp = Math.min(this.vitals.maxHp, this.vitals.hp + PLAYER_COMBAT.outOfCombatRegen * dt);
    }

    // --- spells: mana / cooldowns / hold ticks → FX + damage ---
    if (this.spells.isStreaming && !this.dead) this.yaw = this.camYaw + Math.PI; // flame follows the camera
    this.castAnim = Math.max(0, this.castAnim - dt);
    for (const ev of this.caster.update(dt)) {
      this.spells.handle(ev, this.castContext(), now);
      if (ev.type === 'cast') this.castAnim = 0.28;
    }
    this.spells.update(dt, now, this.castContext());

    // knockback slide
    if (this.kx !== 0 || this.kz !== 0) {
      this.tryMove(this.kx * dt, this.kz * dt);
      const k = Math.exp(-8 * dt);
      this.kx *= k;
      this.kz *= k;
      if (Math.abs(this.kx) + Math.abs(this.kz) < 0.05) this.kx = this.kz = 0;
    }

    if (this.dead) {
      this.deathTimer -= dt;
      this.avatar.body.rotation.x = Math.max(-Math.PI / 2, this.avatar.body.rotation.x - dt * 6);
      this.avatar.setWalk(0, 0);
      this.avatar.group.position.set(this.position.x, this.position.y + 0.12, this.position.z);
      if (this.deathTimer <= 0) {
        this.vitals.hp = this.vitals.maxHp;
        this.stamina = PLAYER_COMBAT.maxStamina;
        this.caster.refill();
        this.spawnAt(this.respawn.x, this.respawn.z, this.respawn.yaw);
      }
      return;
    }

    if (this.dodgeTime > 0) {
      this.dodgeTime = Math.max(0, this.dodgeTime - dt);
      this.tryMove(this.dodgeDir.x * PLAYER_COMBAT.dodgeSpeed * dt, this.dodgeDir.y * PLAYER_COMBAT.dodgeSpeed * dt);
      this.walkPhase += dt * 16;
      this.walkAmount = 1;
      this.sync();
      this.avatar.body.rotation.x = 0.35; // roll lean
      return;
    }

    // --- attack timeline ---
    let moveScale = 1;
    const castSpell = this.caster.activeSpell;
    if (castSpell) moveScale = Math.min(moveScale, castSpell.moveScale); // GDD: ràng buộc khi niệm/giữ
    if (this.attackIdx >= 0) {
      const atk = BASIC_COMBO[this.attackIdx];
      this.attackTime += dt;
      moveScale = 0.25;
      if (!this.hitResolved && this.attackTime >= atk.hitTime) {
        this.hitResolved = true;
        this.resolveAttackHit(atk, now);
      }
      // Small forward lunge before the hit lands so chains keep up with a retreating target.
      if (this.attackTime < atk.hitTime && !this.npcs.npcs.some((n) => n.alive && Math.hypot(n.x - this.position.x, n.z - this.position.z) < 1.1)) {
        this.tryMove(Math.sin(this.yaw) * 2.2 * dt, Math.cos(this.yaw) * 2.2 * dt);
      }
      this.poseSword(this.attackIdx, this.attackTime / atk.duration);
      if (this.attackTime >= atk.duration) {
        const last = this.attackIdx >= BASIC_COMBO.length - 1;
        if (this.queued && !last) {
          this.startAttack(this.attackIdx + 1);
        } else {
          this.nextIdx = last ? 0 : this.attackIdx + 1;
          this.comboTimer = last ? 0 : atk.comboWindow;
          this.attackIdx = -1;
          this.queued = false;
          this.setSwordPose(0.55, -0.2, 0);
        }
      }
    } else if (this.comboTimer > 0) {
      this.comboTimer = Math.max(0, this.comboTimer - dt);
    }

    // --- cast pose (only when not in a basic-attack swing) ---
    if (this.attackIdx < 0) {
      const holding = this.caster.activeSpell;
      if (holding && holding.form === 'utility') {
        this.setSwordPose(-0.9, 0, 0);
        this.castPosed = true;
      } else if (holding || this.castAnim > 0) {
        this.setSwordPose(-0.15 + (holding ? Math.sin(now * 40) * 0.03 : 0), 0, 0);
        this.castPosed = true;
      } else if (this.castPosed) {
        this.setSwordPose(0.55, -0.2, 0);
        this.castPosed = false;
      }
    }

    // --- movement (camera-relative) ---
    let ix = 0;
    let iz = 0;
    if (this.stagger > 0) {
      this.sync();
      this.avatar.body.rotation.x = -0.3;
      return;
    }
    if (keys.has('KeyW')) iz -= 1;
    if (keys.has('KeyS')) iz += 1;
    if (keys.has('KeyA')) ix -= 1;
    if (keys.has('KeyD')) ix += 1;
    const moving = ix !== 0 || iz !== 0;
    if (moving) {
      const len = Math.hypot(ix, iz);
      ix /= len;
      iz /= len;
      const sin = Math.sin(this.camYaw);
      const cos = Math.cos(this.camYaw);
      // camera-relative: forward (iz=-1) is -(sin,cos) of camYaw
      const wx = ix * cos + iz * sin;
      const wz = -ix * sin + iz * cos;
      const run = keys.has('ShiftLeft') || keys.has('ShiftRight');
      const speed = (run ? RUN_SPEED : WALK_SPEED) * moveScale;
      this.tryMove(wx * speed * dt, wz * speed * dt);
      if (this.attackIdx < 0 && !this.spells.isStreaming) {
        const desired = Math.atan2(wx, wz);
        let diff = desired - this.yaw;
        diff = Math.atan2(Math.sin(diff), Math.cos(diff));
        this.yaw += diff * Math.min(1, dt * 14);
      }
      this.walkPhase += dt * (run ? 12 : 8);
    }
    this.walkAmount += ((moving && this.grounded ? 1 : 0) - this.walkAmount) * Math.min(1, dt * 10);

    // --- jump / gravity ---
    if (keys.has('Space') && this.grounded && this.attackIdx < 0) {
      this.vy = JUMP_SPEED;
      this.grounded = false;
    }
    const ground = getWalkableSurfaceHeight(this.position.x, this.position.z, this.seed);
    if (!this.grounded) {
      this.vy -= GRAVITY * dt;
      this.position.y += this.vy * dt;
      if (this.position.y <= ground) {
        this.position.y = ground;
        this.vy = 0;
        this.grounded = true;
      }
    } else if (ground < this.position.y - 0.35) {
      this.grounded = false; // walked off a ledge
    } else {
      this.position.y = ground;
    }

    this.sync();
  }

  private tryMove(dx: number, dz: number): void {
    const nx = this.position.x + dx;
    const nz = this.position.z + dz;
    // Axis-separated so the player slides along water edges / world bounds.
    if (this.canStand(nx, this.position.z) && this.slopeOk(dx, 0)) this.position.x = nx;
    if (this.canStand(this.position.x, nz) && this.slopeOk(0, dz)) this.position.z = nz;
    this.colliders.resolveHorizontal(this.position, RADIUS, HEIGHT);
  }

  private canStand(x: number, z: number): boolean {
    const m = 40;
    if (x < TERRAIN_BOUNDS.minX + m || x > TERRAIN_BOUNDS.maxX - m) return false;
    if (z < TERRAIN_BOUNDS.minZ + m || z > TERRAIN_BOUNDS.maxZ - m) return false;
    const surfY = getWalkableSurfaceHeight(x, z, this.seed);
    // Water up to MAX_WADE_DEPTH (0.8 m) is wadeable; deeper water blocks unless crossing a bridge/ford or airborne above it
    if (!isDeepWater(x, z, this.seed, surfY)) return true;
    return this.position.y > getWaterSurfaceHeight(x, z) + 1.0;
  }

  /**
   * Blocks walking up faces steeper than the walkable limit (cliffs, ridges). The slope is measured over a fixed
   * 0.6 m probe ahead, so small curbs / bridge lips (well under the limit over 0.6 m) never block the player.
   */
  private slopeOk(dx: number, dz: number): boolean {
    const len = Math.hypot(dx, dz);
    if (len < 1e-6 || !this.grounded) return true;
    const probe = 0.6;
    const px = this.position.x + (dx / len) * probe;
    const pz = this.position.z + (dz / len) * probe;
    const rise = getWalkableSurfaceHeight(px, pz, this.seed) - getWalkableSurfaceHeight(this.position.x, this.position.z, this.seed);
    return rise / probe <= MAX_SLOPE_TAN;
  }

  /** Sword keyframes per chain step: [start pose] -> [end pose] (x, y rotation). */
  private poseSword(idx: number, u: number): void {
    const idle = { x: 0.55, y: -0.2 };
    const poses = [
      { a: { x: 0.1, y: -1.5 }, b: { x: 0.1, y: 1.5 } }, // right -> left sweep
      { a: { x: 0.1, y: 1.5 }, b: { x: 0.1, y: -1.5 } }, // left -> right sweep
      { a: { x: -2.3, y: 0 }, b: { x: 0.9, y: 0 } }, // overhead slam
    ][idx];
    const ease = (t: number) => t * t * (3 - 2 * t);
    let x: number;
    let y: number;
    if (u < 0.3) {
      const t = ease(u / 0.3);
      x = idle.x + (poses.a.x - idle.x) * t;
      y = idle.y + (poses.a.y - idle.y) * t;
    } else if (u < 0.62) {
      const t = ease((u - 0.3) / 0.32);
      x = poses.a.x + (poses.b.x - poses.a.x) * t;
      y = poses.a.y + (poses.b.y - poses.a.y) * t;
    } else {
      const t = ease((u - 0.62) / 0.38);
      x = poses.b.x + (idle.x - poses.b.x) * t;
      y = poses.b.y + (idle.y - poses.b.y) * t;
    }
    this.setSwordPose(x, y, 0);
  }

  private sync(): void {
    this.avatar.group.position.copy(this.position);
    this.avatar.group.rotation.y = this.yaw;
    this.avatar.setWalk(this.walkPhase, this.walkAmount);
    this.avatar.armL.rotation.x = 0;
    // lunge/lean while attacking
    this.avatar.body.rotation.x = this.attackIdx >= 0 ? 0.12 : 0;
  }

  /** Third-person follow camera. */
  updateCamera(camera: THREE.PerspectiveCamera): void {
    const target = new THREE.Vector3(this.position.x, this.position.y + 1.55, this.position.z);
    const cp = Math.cos(this.camPitch);
    const off = new THREE.Vector3(
      Math.sin(this.camYaw) * cp * this.camDistance,
      Math.sin(this.camPitch) * this.camDistance,
      Math.cos(this.camYaw) * cp * this.camDistance,
    );
    camera.position.copy(target).add(off);
    const g = getWalkableSurfaceHeight(camera.position.x, camera.position.z, this.seed);
    if (camera.position.y < g + 0.5) camera.position.y = g + 0.5;
    camera.lookAt(target);
  }
}
