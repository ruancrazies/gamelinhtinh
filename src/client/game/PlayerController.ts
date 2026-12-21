/**
 * Third-person player: WASD movement (camera-relative), jump, sprint and a 3-hit basic-attack chain
 * (left mouse / J = basic attack). Hits are resolved with the shared combat module.
 */
import * as THREE from 'three';
import type { ColliderGrid } from '@shared/collision';
import { TERRAIN_BOUNDS } from '@shared/worldGrid';
import { getWaterSurfaceHeight, isDeepWater } from '@shared/worldWater';
import { getWalkableSurfaceHeight } from '@shared/terrainMath';
import { meshLandmarks } from '@shared/meshLandmarks';
import { carryOnMovingLandmark, moveHorizontal, stepVertical, supportHeight, supportSurface, type WalkerState } from '@shared/walkPhysics';
import { lookPitchFromCamera, MUZZLE_FORWARD, MUZZLE_HEIGHT, PROJECTILE_AIM, solveAim, type AimSolution } from '@shared/aiming';
import { applyDamage, BASIC_COMBO, computeDamage, findHits, MELEE_VERTICAL_REACH, PLAYER_COMBAT, verticalGap, type AttackDef, type HitReaction } from '@shared/combat';
import { createLoadout, SPELL_BAR_CONFIG, SpellCaster } from '@shared/spells';
import { addExp, EMPTY_STAT_MODIFIERS, levelUpRestore, normalizePlayerProgress, scaleWeaponDamage, statsAtLevel, type LevelUpResult, type PlayerProgress, type StatModifiers } from '@shared/leveling';
import { Humanoid } from './Humanoid';
import { HumanoidAnimator, type HumanoidAction, type HumanoidAnimationState } from './HumanoidAnimator';
import type { SuisuiAvatar } from './SuisuiAvatar';
import { SpellSystem, type CastContext } from './SpellSystem';
import type { NpcTarget } from './NpcManager';
import type { Combatant, CombatWorld } from './CombatWorld';
import type { CombatFx } from './CombatFx';
import type { CombatFeel, HitFeelKind } from './CombatFeel';

const WALK_SPEED = 4.2;
const RUN_SPEED = 7.4;
const JUMP_SPEED = 7.2;
const RADIUS = 0.4;
const HEIGHT = 1.75;
/** Base damage of the player's basic attack (stat-derived in the real game). (tạm) */
const PLAYER_ATTACK = 26;

export interface PlayerStats {
  kills: number;
  totalDamage: number;
  hits: number;
}

export class PlayerController implements NpcTarget {
  readonly avatar: Humanoid;
  private readonly animator: HumanoidAnimator;
  private recoveryTime = 0;
  private animationTime = 0;
  private previewAction: HumanoidAction | null = null;
  private previewClock = 0;
  setAnimationPreview(action: HumanoidAction | null): void { this.previewAction = action; this.previewClock = 0; }
  readonly position = new THREE.Vector3();
  readonly stats: PlayerStats = { kills: 0, totalDamage: 0, hits: 0 };
  readonly progress: PlayerProgress;
  /** External stat sources (stat tree & equipment) — currently zero until those systems exist. */
  readonly statSources: { tree: StatModifiers; equipment: StatModifiers } = {
    tree: { ...EMPTY_STAT_MODIFIERS },
    equipment: { ...EMPTY_STAT_MODIFIERS },
  };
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
  /** The current dodge goes backwards (no direction held). */
  private dodgeBack = false;
  /** Length of the current hit reaction (flinch / stun / knockdown). */
  private staggerDuration = 0;
  /** This frame's animation state, replayed on the Suisui model by update(). */
  private anim: HumanoidAnimationState = { dt: 0, time: 0, speed: 0, moving: false, grounded: true, action: 'idle', actionTime: 0, actionDuration: 0.8 };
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
  private ridingLandmarkId: string | null = null;
  /** Read-only id of the mesh landmark the player is currently standing on (null on ground or midair). */
  get currentLandmarkId(): string | null {
    return this.ridingLandmarkId;
  }
  private airVx = 0;
  private airVz = 0;
  private platformVx = 0;
  private platformVy = 0;
  private platformVz = 0;
  private walkPhase = 0;
  private walkAmount = 0;

  // attack state
  private attackIdx = -1; // -1 = not attacking
  private attackTime = 0;
  private visualAttackTime = 0;
  private hitResolved = false;
  private comboTimer = 0; // time left to continue the chain after an attack ends
  private nextIdx = 0;
  private queued = false;
  private attackPressed = false;
  private feel: CombatFeel | null = null;
  private readonly tmpSlashPos = new THREE.Vector3();
  private readonly tmpHitAt = new THREE.Vector3();
  private readonly tmpHitDir = new THREE.Vector3();
  private readonly tmpTextAt = new THREE.Vector3();

  private readonly swordPivot = new THREE.Group();

  // spells (GDD Ch.4: ô chiêu Q E R T F)
  readonly caster: SpellCaster;
  readonly spells: SpellSystem;
  private castAnim = 0;
  private castPosed = false;

  constructor(
    /** Visible player model; the Humanoid stays as its hidden pose rig (driven by HumanoidAnimator). */
    readonly model: SuisuiAvatar,
    private readonly seed: number,
    private readonly colliders: ColliderGrid,
    private readonly npcs: CombatWorld,
    private readonly fx: CombatFx,
    initialProgress: PlayerProgress = { level: 1, exp: 0 },
  ) {
    this.progress = normalizePlayerProgress(initialProgress);
    const initialStats = this.levelStats;
    this.vitals.hp = this.vitals.maxHp = initialStats.maxHp;
    this.caster = new SpellCaster(
      createLoadout(SPELL_BAR_CONFIG.defaultLoadout, SPELL_BAR_CONFIG.slotCount),
      initialStats.maxMp,
      initialStats.cooldownReduction,
    );
    this.caster.setCastSpeed(initialStats.castSpeed);
    this.spells = new SpellSystem(npcs, colliders, fx, this.stats, () => this.levelStats);
    this.spells.worldSeed = seed;
    this.avatar = new Humanoid(HEIGHT, { skin: 0xe6bd98, shirt: 0xe9a93b, pants: 0x2b3350, hair: 0x2a1c14 });
    this.animator = new HumanoidAnimator(this.avatar);
    this.avatar.armL.visible = false; // avatar faces +Z, so its right hand is at -X: replaced by the sword arm below
    this.buildSword();
    this.avatar.body.add(this.swordPivot);
    this.avatar.body.visible = false; // hidden pose rig: Suisui plays clips from its state (attack swing from its pose)
    this.avatar.group.add(this.model.group);
    this.avatar.group.visible = false;
  }

  setFeel(feel: CombatFeel): void {
    this.feel = feel;
    this.spells.setFeel(feel);
  }

  get levelStats() {
    return statsAtLevel(this.progress.level, this.statSources);
  }

  gainExperience(amount: number): LevelUpResult {
    const result = addExp(this.progress, amount);
    if (result.gainedLevels > 0) this.refreshLevelStats(levelUpRestore);
    return result;
  }

  setLevel(level: number): void {
    const next = normalizePlayerProgress({ level, exp: 0 });
    this.progress.level = next.level;
    this.progress.exp = 0;
    this.refreshLevelStats(false);
  }

  resetProgress(): void {
    this.progress.level = 1;
    this.progress.exp = 0;
    this.refreshLevelStats(false);
  }

  private refreshLevelStats(restoreVitals: boolean): void {
    const stats = this.levelStats;
    this.vitals.maxHp = stats.maxHp;
    this.vitals.hp = restoreVitals ? stats.maxHp : Math.min(this.vitals.hp, stats.maxHp);
    this.caster.setMaxMana(stats.maxMp, restoreVitals);
    this.caster.setCooldownReduction(stats.cooldownReduction);
    this.caster.setCastSpeed(stats.castSpeed);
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

  get defense(): number {
    return this.levelStats.def;
  }

  /** Seconds left of dodge invulnerability (for the HUD). */
  get dodging(): boolean {
    return this.dodgeTime > 0;
  }

  /** Called by NPCs / monsters with post-computeDamage amount. Returns false when avoided (dodge i-frames / dead). */
  receiveHit(damage: number, dirX: number, dirZ: number, knockback = 4, reaction: HitReaction = 'flinch', element?: string, blocked = false): boolean {
    if (this.dead || this.invuln > 0 || !this.visible) return false;
    if (blocked) {
      // Blocked by DEF: no stagger, no knockback, no cast/attack interruption, show "Chặn".
      this.tmpTextAt.set(this.position.x, this.position.y + HEIGHT + 0.3, this.position.z);
      this.fx.spawnText('Chặn', this.tmpTextAt, 'normal');
      return true;
    }
    const r = applyDamage(this.vitals, damage);
    this.sinceHit = 0;
    this.flash = 1;
    // GDD Ch.4 hit reactions: khựng (short), choáng (longer), ngã (longest).
    this.stagger = this.staggerDuration = reaction === 'knockdown' ? 0.9 : reaction === 'stun' ? 0.6 : PLAYER_COMBAT.staggerSeconds;
    this.kx = dirX * knockback;
    this.kz = dirZ * knockback;
    this.cancelAttack();
    this.caster.interrupt(); // GDD: trúng đòn ngắt niệm/giữ chiêu
    this.tmpTextAt.set(this.position.x, this.position.y + HEIGHT + 0.3, this.position.z);
    const shown = Math.round(r.damage);
    this.fx.spawnText(shown > 0 ? `-${shown}` : '0', this.tmpTextAt, 'kill');
    this.tmpHitAt.set(this.position.x, this.position.y + HEIGHT * 0.58, this.position.z);
    this.tmpHitDir.set(dirX, 0.25, dirZ);
    this.feel?.onHit({
      kind: 'taken',
      at: this.tmpHitAt,
      dir: this.tmpHitDir,
      damage: r.damage,
      element,
      viewerPos: this.position,
    });
    if (r.killed) this.die();
    return true;
  }

  /** Damage over time (burn, poison, bleed): bypasses DEF (already resolved via computeDamage with isDot=true). */
  receiveDot(damage: number, label: string): void {
    if (this.dead || !this.visible) return;
    const r = applyDamage(this.vitals, damage);
    this.sinceHit = 0;
    this.flash = Math.max(this.flash, 0.4);
    const shown = Math.round(r.damage);
    this.fx.spawnText(shown > 0 ? `-${shown} ${label}` : `0 ${label}`, new THREE.Vector3(this.position.x, this.position.y + HEIGHT + 0.3, this.position.z), 'normal');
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

  /** Dodge roll (right mouse / K). Costs stamina, brief i-frames. */
  pressDodge(keys: ReadonlySet<string>): void {
    if (!this.visible || this.dead || this.dodgeTime > 0 || this.stagger > 0) return;
    if (this.stamina < PLAYER_COMBAT.dodgeCost) return;
    this.stamina -= PLAYER_COMBAT.dodgeCost;
    this.staminaDelay = PLAYER_COMBAT.staminaRegenDelay;
    let ix = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
    let iz = (keys.has('KeyS') ? 1 : 0) - (keys.has('KeyW') ? 1 : 0);
    this.dodgeBack = ix === 0 && iz === 0;
    if (this.dodgeBack) {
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
    const recovering = this.dead;
    this.position.set(x, getWalkableSurfaceHeight(x, z, this.seed), z);
    this.yaw = yaw;
    this.camYaw = yaw + Math.PI; // camera sits behind the avatar
    this.vy = 0;
    this.grounded = true;
    this.ridingLandmarkId = null;
    this.airVx = this.airVz = 0;
    this.platformVx = this.platformVy = this.platformVz = 0;
    this.dead = false;
    if (recovering) this.recoveryTime = 0.9;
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
    this.recoveryTime = 0;
    this.airVx = this.airVz = 0;
    this.platformVx = this.platformVy = this.platformVz = 0;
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
    if (this.attackPressed || this.dead || this.stagger > 0 || this.dodgeTime > 0 || this.spells.isStreaming || this.caster.isChanting) return;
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

  /** Q E R T F... pressed (slot 0..N-1). */
  pressSpell(slot: number): void {
    if (!this.visible || this.dead || this.stagger > 0 || this.dodgeTime > 0) return;
    const stats = this.levelStats;
    this.caster.setCooldownReduction(stats.cooldownReduction);
    this.caster.setCastSpeed(stats.castSpeed);
    const spell = this.caster.slots[slot];
    if (spell && this.caster.check(slot) === 'ok') {
      if (spell.activation === 'instant' && (spell.form === 'orb' || spell.form === 'bolt')) {
        // Locate the shot in 3D: lock on to a target in view (also far above / below), else fire along the look
        this.aim = this.solveCastAim(spell.projectile?.range ?? 20);
        this.yaw = this.aim.yaw;
      } else if (spell.form === 'stream' || spell.activation === 'cast') {
        this.yaw = this.camYaw + Math.PI;
      }
      if (spell.form !== 'utility') this.cancelAttack(); // casting cancels the basic chain
    }
    this.caster.press(slot);
  }

  releaseSpell(slot: number): void {
    const chanting = this.caster.chantingSpell;
    if (chanting && this.caster.castingSlot === slot && this.caster.castReady && chanting.projectile) {
      this.aim = this.solveCastAim(chanting.projectile.range);
      this.yaw = this.aim.yaw;
    }
    this.caster.release(slot);
  }

  releaseAllSpells(): void {
    for (let i = 0; i < this.caster.slots.length; i++) this.caster.release(i);
  }

  /** Aim of the last projectile cast (kept for that cast's context only). */
  private aim: AimSolution | null = null;

  /** After `spawnAt` (which puts you on the ground): stand on the walking layer under feet height `layerY` instead. */
  snapToLayer(layerY: number): void {
    const surf = supportSurface(this.position.x, this.position.z, layerY, this.seed);
    this.position.y = surf.y;
    this.vy = 0;
    this.grounded = true;
    this.ridingLandmarkId = surf.landmarkId;
    this.airVx = this.airVz = 0;
    this.platformVx = this.platformVy = this.platformVz = 0;
    this.avatar.group.position.copy(this.position);
  }

  /**
   * Carries the player along with a moving mesh landmark (translation + Y rotation) after
   * `meshLandmarks.updateDynamic(...)` advances the landmark's pose for this frame, and caches
   * the platform's velocity at the player's feet so momentum is preserved on jump / dodge / step-off.
   */
  carryOnMovingLandmarks(dt: number): void {
    if (!this.visible || !this.grounded) return;
    if (!this.ridingLandmarkId) {
      this.platformVx = this.platformVy = this.platformVz = 0;
      return;
    }
    const w = this.walker();
    const dRot = carryOnMovingLandmark(w, dt);
    this.platformVx = w.platformVx ?? 0;
    this.platformVy = w.platformVy ?? 0;
    this.platformVz = w.platformVz ?? 0;
    if (w.x === this.position.x && w.y === this.position.y && w.z === this.position.z && dRot === 0) return;
    this.position.set(w.x, w.y, w.z);
    if (dRot !== 0) {
      this.yaw += dRot;
      this.camYaw += dRot;
      if (this.dodgeTime > 0) {
        const c = Math.cos(dRot);
        const s = Math.sin(dRot);
        const dx = this.dodgeDir.x;
        const dz = this.dodgeDir.y;
        this.dodgeDir.set(dx * c + dz * s, -dx * s + dz * c);
      }
    }
    this.sync();
  }

  /** Look pitch of the third-person camera: level at rest, tilting the camera down aims down. */
  get lookPitch(): number {
    return lookPitchFromCamera(this.camPitch);
  }

  /**
   * 3D aim for a projectile: from the hand along the camera's look, locked on to the best visible target within a
   * 22° horizontal cone and 65° up / down (`@shared/aiming`), so a caster on high ground can shoot down at enemies
   * below and the line of sight is checked against terrain, landmark bodies and colliders.
   */
  solveCastAim(range: number): AimSolution {
    const yaw = this.camYaw + Math.PI;
    return solveAim(
      {
        x: this.position.x + Math.sin(yaw) * MUZZLE_FORWARD,
        y: this.position.y + MUZZLE_HEIGHT,
        z: this.position.z + Math.cos(yaw) * MUZZLE_FORWARD,
        yaw,
        pitch: this.lookPitch,
        range,
        ...PROJECTILE_AIM,
      },
      this.npcs.npcs,
      this.seed,
      this.spells.colliderAt,
    );
  }

  private castContext(): CastContext {
    return { x: this.position.x, y: this.position.y, z: this.position.z, yaw: this.yaw, pitch: this.lookPitch, aim: this.aim };
  }

  releaseAttack(): void {
    this.attackPressed = false;
  }

  private startAttack(idx: number): void {
    this.attackIdx = idx;
    this.attackTime = 0;
    this.visualAttackTime = 0;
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
      if (verticalGap(this.position.y, HEIGHT, n.y, n.height) > MELEE_VERTICAL_REACH) continue;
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
    // Heights on: a sword reaches a step up or down, not a player on a platform overhead (MELEE_VERTICAL_REACH)
    const origin = { x: this.position.x, z: this.position.z, y: this.position.y, height: HEIGHT };
    this.tmpSlashPos.set(this.position.x, this.position.y + 1.0, this.position.z);
    this.fx.spawnSlash(this.tmpSlashPos, this.yaw, atk.range, atk.arc, atk.reaction === 'knockdown' ? 0xffb347 : 0xfff1c9);

    const pStats = this.levelStats;
    const isFinisher = this.attackIdx === BASIC_COMBO.length - 1;
    const hits = findHits(origin, this.yaw, atk, this.npcs.npcs);
    for (const t of hits) {
      const npc = t as Combatant;
      const dx = npc.x - origin.x;
      const dz = npc.z - origin.z;
      const d = Math.hypot(dx, dz) || 1;
      const nx = dx / d;
      const nz = dz / d;
      const hit = computeDamage({
        base: scaleWeaponDamage(PLAYER_ATTACK, this.progress.level) * atk.damageMult,
        elementMult: this.npcs.elementMult(npc, ''),
        targetDef: npc.defense,
        armorPenetration: pStats.armorPenetration,
        critChance: pStats.critChance,
        critDamage: pStats.critDamage,
        reduction: npc.reduction,
        rand: Math.random,
      });
      const { result } = this.npcs.applyHit(npc, hit.amount, atk.reaction, nx, nz, atk.knockback, now, 'player', hit.blocked);
      this.stats.hits++;
      this.stats.totalDamage += result.damage;
      this.tmpTextAt.set(npc.x, npc.y + npc.height + 0.1, npc.z);
      this.fx.spawnText(
        hit.blocked ? 'Chặn' : String(Math.round(result.damage)),
        this.tmpTextAt,
        !hit.blocked && atk.reaction === 'knockdown' ? 'heavy' : 'normal',
      );
      if (result.killed) {
        this.stats.kills++;
        this.tmpTextAt.y += 0.45;
        this.fx.spawnText('KO', this.tmpTextAt, 'kill');
      }
      if (!hit.blocked) {
        const feelKind: HitFeelKind = result.killed
          ? 'kill'
          : isFinisher
            ? 'finisher'
            : atk.reaction === 'knockdown'
              ? 'heavy'
              : 'light';
        this.tmpHitAt.set(npc.x - nx * npc.radius * 0.35, npc.y + npc.height * 0.58, npc.z - nz * npc.radius * 0.35);
        this.tmpHitDir.set(nx, 0.25, nz);
        this.feel?.onHit({
          kind: feelKind,
          at: this.tmpHitAt,
          dir: this.tmpHitDir,
          target: npc,
          damage: result.damage,
          viewerPos: this.position,
        });
      }
    }
  }

  update(dt: number, now: number, keys: ReadonlySet<string>): void {
    this.step(dt, now, keys);
    if (!this.visible) return;
    this.model.setFlash(this.feel?.suppressTargetFlash ? 0 : this.flash);
    this.model.animate(this.avatar, this.anim, { vy: this.vy, dodgeBack: this.dodgeBack, castHold: !!this.caster.activeSpell }, this.swordPivot.rotation);
  }

  private step(dt: number, now: number, keys: ReadonlySet<string>): void {
    if (!this.visible) return;

    // --- timers / regen ---
    this.sinceHit += dt;
    this.recoveryTime = Math.max(0, this.recoveryTime - dt);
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
    const curStats = this.levelStats;
    this.caster.setCooldownReduction(curStats.cooldownReduction);
    this.caster.setCastSpeed(curStats.castSpeed);
    if ((this.spells.isStreaming || this.caster.isChanting) && !this.dead) this.yaw = this.camYaw + Math.PI; // aim follows camera while streaming/chanting
    this.castAnim = Math.max(0, this.castAnim - dt);
    for (const ev of this.caster.update(dt)) {
      this.spells.handle(ev, this.castContext(), now);
      if (ev.type === 'cast') this.castAnim = 0.28;
    }
    this.aim = null; // an aim belongs to the cast it was solved for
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
      this.animationTime += dt;
      this.animate({ dt, time: now, speed: 0, moving: false, grounded: true, action: 'death', actionTime: this.animationTime, actionDuration: 0.35 });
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
      const airDx = this.grounded ? 0 : this.airVx * dt;
      const airDz = this.grounded ? 0 : this.airVz * dt;
      this.tryMove(this.dodgeDir.x * PLAYER_COMBAT.dodgeSpeed * dt + airDx, this.dodgeDir.y * PLAYER_COMBAT.dodgeSpeed * dt + airDz);
      this.applyVerticalStep(dt, 0);
      this.walkPhase += dt * 16;
      this.walkAmount = 1;
      this.sync();
      this.animationTime += dt;
      this.animate({ dt, time: now, speed: PLAYER_COMBAT.dodgeSpeed, moving: true, grounded: this.grounded, action: 'dodge', actionTime: PLAYER_COMBAT.dodgeDuration - this.dodgeTime, actionDuration: PLAYER_COMBAT.dodgeDuration });
      return;
    }

    // --- attack timeline ---
    let moveScale = 1;
    const castSpell = this.caster.activeSpell;
    if (castSpell) moveScale = Math.min(moveScale, castSpell.moveScale); // GDD: ràng buộc khi niệm/giữ
    if (this.attackIdx >= 0) {
      const atk = BASIC_COMBO[this.attackIdx];
      this.attackTime += dt * curStats.attackSpeed;
      moveScale = 0.25;
      if (!this.hitResolved && this.attackTime >= atk.hitTime) {
        this.hitResolved = true;
        this.resolveAttackHit(atk, now);
      }
      // Small forward lunge before the hit lands so chains keep up with a retreating target.
      if (this.attackTime < atk.hitTime && !this.npcs.npcs.some((n) => n.alive && Math.hypot(n.x - this.position.x, n.z - this.position.z) < 1.1)) {
        this.tryMove(Math.sin(this.yaw) * 2.2 * dt, Math.cos(this.yaw) * 2.2 * dt);
      }
      // Presentation-only hit-stop freezes the visual swing pose without slowing attackTime / combo timers
      const animScale = this.feel?.playerAnimScale ?? 1;
      if (animScale > 0) this.visualAttackTime = this.attackTime;
      this.poseSword(this.attackIdx, Math.min(1, this.visualAttackTime / atk.duration));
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
      if (!this.grounded && (this.airVx !== 0 || this.airVz !== 0)) {
        this.tryMove(this.airVx * dt, this.airVz * dt);
      }
      if (!this.grounded) this.applyVerticalStep(dt, 0);
      this.sync();
      this.animationTime += dt;
      this.animate({ dt, time: now, speed: 0, moving: false, grounded: this.grounded, action: 'stagger', actionTime: this.staggerDuration - this.stagger, actionDuration: this.staggerDuration, hitX: this.kx });
      return;
    }
    if (keys.has('KeyW')) iz -= 1;
    if (keys.has('KeyS')) iz += 1;
    if (keys.has('KeyA')) ix -= 1;
    if (keys.has('KeyD')) ix += 1;
    const moving = ix !== 0 || iz !== 0;
    let moveDx = this.grounded ? 0 : this.airVx * dt;
    let moveDz = this.grounded ? 0 : this.airVz * dt;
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
      const moveBonus = 1 + curStats.moveSpeedBonus;
      const speed = (run ? RUN_SPEED : WALK_SPEED) * moveScale * moveBonus;
      moveDx += wx * speed * dt;
      moveDz += wz * speed * dt;
      if (this.attackIdx < 0 && !this.spells.isStreaming) {
        const desired = Math.atan2(wx, wz);
        let diff = desired - this.yaw;
        diff = Math.atan2(Math.sin(diff), Math.cos(diff));
        this.yaw += diff * Math.min(1, dt * 14);
      }
      this.walkPhase += dt * (run ? 12 : 8) * moveBonus;
    }
    if (moveDx !== 0 || moveDz !== 0) {
      this.tryMove(moveDx, moveDz);
    }
    this.walkAmount += ((moving && this.grounded ? 1 : 0) - this.walkAmount) * Math.min(1, dt * 10);

    // --- jump / gravity: shared with headless servers (src/shared/walkPhysics.ts), multi-layer aware ---
    this.applyVerticalStep(dt, keys.has('Space') && this.attackIdx < 0 ? JUMP_SPEED : 0);

    this.sync();
    const animScale = this.feel?.playerAnimScale ?? 1;
    const animDt = dt * animScale;
    this.animationTime += animDt;
    const action: HumanoidAction = this.previewAction ?? (this.attackIdx >= 0 ? 'attack' : this.recoveryTime > 0 ? 'rise' : this.caster.activeSpell || this.castAnim > 0 ? 'cast' : !this.grounded ? 'air' : (keys.has('ShiftLeft') || keys.has('ShiftRight')) && moving ? 'run' : moving ? 'walk' : 'idle');
    if (this.previewAction) this.previewClock += dt * 0.25;
    this.animate({ dt: this.previewAction ? dt * 0.25 : animDt, time: now, speed: this.previewAction ? (action === 'run' ? RUN_SPEED : action === 'walk' ? WALK_SPEED : 0) : this.walkAmount * (sprinting ? RUN_SPEED : WALK_SPEED) * (1 + curStats.moveSpeedBonus), moving: this.previewAction ? action === 'walk' || action === 'run' : moving, grounded: true, action, actionTime: this.previewAction ? this.previewClock : action === 'rise' ? 0.9 - this.recoveryTime : this.visualAttackTime, actionDuration: this.attackIdx >= 0 ? BASIC_COMBO[this.attackIdx].duration : action === 'rise' ? 0.9 : 0.8, attack: this.attackIdx >= 0 ? BASIC_COMBO[this.attackIdx] : BASIC_COMBO[0], attackIndex: this.attackIdx });
  }

  /** Pose the hidden Humanoid and keep the state for the Suisui model. */
  private animate(s: HumanoidAnimationState): void {
    this.animator.update(s);
    this.anim = s;
  }

  private applyVerticalStep(dt: number, jumpSpeed: number): void {
    const w = this.walker();
    stepVertical(w, dt, this.seed, HEIGHT, jumpSpeed);
    this.position.y = w.y;
    this.vy = w.vy;
    this.grounded = w.grounded;
    this.ridingLandmarkId = w.ridingLandmarkId ?? null;
    this.airVx = w.airVx ?? 0;
    this.airVz = w.airVz ?? 0;
    this.platformVx = w.platformVx ?? 0;
    this.platformVy = w.platformVy ?? 0;
    this.platformVz = w.platformVz ?? 0;
  }

  private walker(): WalkerState {
    return {
      x: this.position.x,
      y: this.position.y,
      z: this.position.z,
      vy: this.vy,
      grounded: this.grounded,
      ridingLandmarkId: this.ridingLandmarkId,
      airVx: this.airVx,
      airVz: this.airVz,
      platformVx: this.platformVx,
      platformVy: this.platformVy,
      platformVz: this.platformVz,
    };
  }

  /** Axis-separated (slides along water edges, world bounds, slopes and landmark walls), then collider pushout. */
  private tryMove(dx: number, dz: number): void {
    const w = this.walker();
    moveHorizontal(w, dx, dz, RADIUS, HEIGHT, this.seed, this.colliders, (x, z) => this.canStand(x, z));
    this.position.x = w.x;
    this.position.z = w.z;
  }

  private canStand(x: number, z: number): boolean {
    const m = 40;
    if (x < TERRAIN_BOUNDS.minX + m || x > TERRAIN_BOUNDS.maxX - m) return false;
    if (z < TERRAIN_BOUNDS.minZ + m || z > TERRAIN_BOUNDS.maxZ - m) return false;
    const surfY = supportHeight(x, z, this.position.y, this.seed);
    // Water up to MAX_WADE_DEPTH (0.8 m) is wadeable; deeper water blocks unless crossing a bridge/ford or airborne above it
    if (!isDeepWater(x, z, this.seed, surfY)) return true;
    return this.position.y > getWaterSurfaceHeight(x, z) + 1.0;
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
    this.avatar.setWalk(this.walkPhase, 0);
  }

  /**
   * Lock-on reticle: shows where a projectile cast right now would go (the target `solveCastAim` locks on to),
   * so the player sees the shot is "located" on an enemy below / above before pressing the key.
   */
  private updateAimReticle(camera: THREE.Camera): void {
    let range = 0;
    for (const sp of this.caster.slots) if (sp?.projectile) range = Math.max(range, sp.projectile.range);
    const aim = range > 0 && this.visible && !this.dead ? this.solveCastAim(range) : null;
    this.spells.showAim(aim?.target ? new THREE.Vector3(aim.pointX, aim.pointY, aim.pointZ) : null, camera, performance.now() / 1000);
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
    const g = supportHeight(camera.position.x, camera.position.z, camera.position.y, this.seed);
    if (camera.position.y < g + 0.5) camera.position.y = g + 0.5;
    // Under a mesh landmark keep the camera below its underside instead of inside the rock
    const ceil = meshLandmarks.ceiling(camera.position.x, camera.position.z, this.position.y);
    if (camera.position.y > ceil - 0.3) camera.position.y = Math.max(this.position.y + 0.4, ceil - 0.3);
    camera.lookAt(target);
    this.updateAimReticle(camera);
  }
}
