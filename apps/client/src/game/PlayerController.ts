/**
 * Third-person player view & input adapter around the shared `PlayerSim`.
 *
 * All gameplay state and fixed-dt simulation rules live in `@shared/playerSim`;
 * `PlayerController` collects input into an `InputFrame`, advances `PlayerSim`, and drives
 * Three.js visuals (avatar, sword pose, animations, camera, CombatFx, CombatFeel, SpellSystem)
 * purely from simulation state and `SimEvent`s.
 */
import * as THREE from 'three';
import type { ColliderGrid } from '@shared/collision';
import { meshLandmarks } from '@shared/meshLandmarks';
import { isWorldSolid, supportHeight } from '@shared/walkPhysics';
import type { AimSolution } from '@shared/aiming';
import { SWIM, waterOver } from '@shared/swim';
import { BASIC_COMBO, PLAYER_COMBAT, type Damageable, type DamageableKind, type DamageResult, type HitReaction } from '@shared/combat';
import { type LevelUpResult, type PlayerProgress } from '@shared/leveling';
import {
  PLAYER_SIM_CONSTANTS,
  PlayerSim,
  type InputFrame,
  type PlayerSimEnv,
  type SimEvent,
} from '@shared/playerSim';
import type { SpellSim } from '@shared/spellSim';
import { FormBody, preloadForm } from './FormBody';
import { Humanoid } from './Humanoid';
import { HumanoidAnimator, type HumanoidAction, type HumanoidAnimationState } from './HumanoidAnimator';
import type { SuisuiAvatar } from './SuisuiAvatar';
import { SpellSystem, type CastContext } from './SpellSystem';
import type { NpcTarget } from './NpcManager';
import type { Combatant, CombatWorld } from './CombatWorld';
import type { CombatFx } from './CombatFx';
import type { CombatFeel, HitFeelKind } from './CombatFeel';

const WALK_SPEED = PLAYER_SIM_CONSTANTS.walkSpeed;
const RUN_SPEED = PLAYER_SIM_CONSTANTS.runSpeed;
const HEIGHT = PLAYER_SIM_CONSTANTS.height;
/** How far the camera tilts (rad): up to 63° towards the sky, 69° down onto the player. */
const CAM_PITCH_MIN = -1.1;
const CAM_PITCH_MAX = 1.2;

export interface PlayerStats {
  kills: number;
  totalDamage: number;
  hits: number;
}

export class PlayerController implements NpcTarget, Damageable {
  readonly sim: PlayerSim;
  readonly avatar: Humanoid;
  readonly position = new THREE.Vector3();
  readonly stats: PlayerStats = { kills: 0, totalDamage: 0, hits: 0 };
  readonly spells: SpellSystem;
  camDistance = 6.5;
  private camReach = 6.5;
  /** 1 on land, 0 in the water: how much the look angle survives the ground pushing the camera up. */
  private skyLook = 1;
  /** Distance to the first scattered rock along a ray, see `BiomePropStreamer.rockDistance`. */
  rockDistance: ((from: THREE.Vector3, dir: THREE.Vector3, reach: number) => number) | null = null;
  /** Pulls the camera back for a giant. */
  private camZoom = 1;
  private readonly form = new FormBody(() => this.spells.transform(this.position.x, this.position.y, this.position.z, this.form.height));

  /** Called once when the player dies (GDD Ch.1: the carried bag drops). */
  onDeath: ((x: number, y: number, z: number) => void) | null = null;

  private readonly animator: HumanoidAnimator;
  private readonly swordPivot = new THREE.Group();
  private animationTime = 0;
  private visualAttackTime = 0;
  private previewAction: HumanoidAction | null = null;
  private previewClock = 0;
  private anim: HumanoidAnimationState = { dt: 0, time: 0, speed: 0, moving: false, grounded: true, action: 'idle', actionTime: 0, actionDuration: 0.8 };
  private flash = 0;
  private castPosed = false;
  private feel: CombatFeel | null = null;

  // Queued edge-triggered inputs flushed into the next InputFrame
  private pendingAttackPress = false;
  private pendingAttackRelease = false;
  private pendingDodge = false;
  private pendingDodgeMove: { x: number; z: number } | null = null;
  private readonly pendingSpellPresses: number[] = [];
  private readonly pendingSpellReleases: number[] = [];

  private readonly tmpSlashPos = new THREE.Vector3();
  private readonly tmpHitAt = new THREE.Vector3();
  private readonly tmpHitDir = new THREE.Vector3();
  private readonly tmpTextAt = new THREE.Vector3();

  constructor(
    /** Visible player model; the Humanoid stays as its hidden pose rig (driven by HumanoidAnimator). */
    readonly model: SuisuiAvatar,
    private readonly seed: number,
    private readonly colliders: ColliderGrid,
    private readonly npcs: CombatWorld,
    private readonly fx: CombatFx,
    initialProgress: PlayerProgress = { level: 1, exp: 0 },
    worldBinding?: { playerSim: PlayerSim; spellSim: SpellSim },
  ) {
    this.sim = worldBinding?.playerSim ?? new PlayerSim({ seed, initialProgress });
    this.spells = new SpellSystem(
      npcs,
      colliders,
      fx,
      this.stats,
      () => this.sim.combatStats,
      this.sim.id,
      undefined,
      worldBinding?.spellSim,
    );
    this.spells.worldSeed = seed;
    this.avatar = new Humanoid(HEIGHT, { skin: 0xe6bd98, shirt: 0xe9a93b, pants: 0x2b3350, hair: 0x2a1c14 });
    this.animator = new HumanoidAnimator(this.avatar);
    this.avatar.armL.visible = false; // avatar faces +Z, so its right hand is at -X: replaced by the sword arm below
    this.buildSword();
    this.avatar.body.add(this.swordPivot);
    this.avatar.body.visible = false; // hidden pose rig: Suisui plays clips from its state (attack swing from its pose)
    this.avatar.group.add(this.model.group, this.form.group);
    this.avatar.group.visible = false;
  }

  setAnimationPreview(action: HumanoidAction | null): void {
    this.previewAction = action;
    this.previewClock = 0;
  }

  setFeel(feel: CombatFeel): void {
    this.feel = feel;
    this.spells.setFeel(feel);
  }

  // --------------------------------------------------------------------------- simulation state accessors

  get id(): string { return this.sim.id; }
  get kind(): DamageableKind { return this.sim.kind; }
  get height(): number { return this.sim.height; }
  get reduction(): number { return this.sim.reduction; }
  get progress() { return this.sim.progress; }
  get statSources() { return this.sim.statSources; }
  get vitals() { return this.sim.vitals; }
  get respawn() { return this.sim.respawn; }
  get caster() { return this.sim.caster; }
  get radius() { return this.sim.radius; }
  get levelStats() { return this.sim.levelStats; }
  get stamina() { return this.sim.stamina; }
  set stamina(v: number) { this.sim.stamina = v; }
  get yaw() { return this.sim.yaw; }
  set yaw(v: number) { this.sim.yaw = v; }
  get camYaw() { return this.sim.camYaw; }
  set camYaw(v: number) { this.sim.camYaw = v; }
  get camPitch() { return this.sim.camPitch; }
  set camPitch(v: number) { this.sim.camPitch = v; }
  get x(): number { return this.position.x; }
  get y(): number { return this.position.y; }
  get z(): number { return this.position.z; }
  get alive(): boolean { return this.sim.alive; }
  get invulnerable(): boolean { return this.sim.invulnerable; }
  get defense(): number { return this.sim.defense; }
  get dodging(): boolean { return this.sim.dodging; }
  get visible(): boolean { return this.sim.spawned; }
  get attacking(): boolean { return this.sim.attacking; }
  get comboStep(): number { return this.sim.comboStep; }
  get isStreaming(): boolean { return this.sim.isStreaming; }
  get lookPitch(): number { return this.sim.lookPitch; }
  get swimming(): boolean { return this.sim.swimming; }
  get breath(): number { return this.sim.breath; }
  get currentLandmarkId(): string | null { return this.sim.currentLandmarkId; }

  gainExperience(amount: number): LevelUpResult { return this.sim.gainExperience(amount); }
  setLevel(level: number): void { this.sim.setLevel(level); }
  resetProgress(): void { this.sim.resetProgress(); }

  // --------------------------------------------------------------------------- spawn / lifecycle

  spawnAt(x: number, z: number, yaw: number): void {
    this.sim.spawnAt(x, z, yaw);
    this.avatar.body.rotation.x = 0;
    this.avatar.group.visible = this.sim.spawned;
    this.syncFromSim();
  }

  /** Shows the avatar using state already restored into `PlayerSim` (online mode). */
  showFromSim(): void {
    this.avatar.body.rotation.x = 0;
    this.avatar.group.visible = this.sim.spawned;
    this.syncFromSim();
  }

  hide(): void {
    this.sim.despawn();
    this.spells.reset();
    this.avatar.group.visible = false;
    this.pendingAttackPress = false;
    this.pendingAttackRelease = false;
    this.pendingDodge = false;
    this.pendingDodgeMove = null;
    this.pendingSpellPresses.length = 0;
    this.pendingSpellReleases.length = 0;
  }

  snapToLayer(layerY: number): void {
    this.sim.snapToLayer(layerY);
    this.syncFromSim();
  }

  carryOnMovingLandmarks(dt: number): void {
    this.sim.carryOnMovingLandmarks(dt);
    this.syncFromSim();
  }

  // --------------------------------------------------------------------------- input collectors

  /** Mouse speed and vertical direction from the settings screen. */
  lookSpeed = 1;
  invertLook = false;

  look(dx: number, dy: number): void {
    this.sim.camYaw -= dx * 0.0025 * this.lookSpeed;
    this.sim.camPitch = THREE.MathUtils.clamp(this.sim.camPitch + dy * 0.002 * this.lookSpeed * (this.invertLook ? -1 : 1), CAM_PITCH_MIN, CAM_PITCH_MAX);
  }

  zoom(deltaY: number): void {
    this.camDistance = THREE.MathUtils.clamp(this.camDistance * (deltaY > 0 ? 1.1 : 1 / 1.1), 3, 14);
  }

  pressAttack(): void {
    this.pendingAttackPress = true;
  }

  releaseAttack(): void {
    this.pendingAttackRelease = true;
  }

  pressDodge(keys: ReadonlySet<string>): void {
    this.pendingDodge = true;
    this.pendingDodgeMove = {
      x: (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0),
      z: (keys.has('KeyS') ? 1 : 0) - (keys.has('KeyW') ? 1 : 0),
    };
  }

  pressSpell(slot: number): void {
    const spell = this.sim.caster.slots[slot];
    if (spell && this.sim.form === 'scout' && spell.shift?.kind !== 'scout') {
      this.fx.spawnText('Đang hóa thú', new THREE.Vector3(this.position.x, this.position.y + 1.6, this.position.z), 'normal');
    }
    this.pendingSpellPresses.push(slot);
  }

  releaseSpell(slot: number): void {
    this.pendingSpellReleases.push(slot);
  }

  releaseAllSpells(): void {
    for (let i = 0; i < this.sim.caster.slots.length; i++) {
      this.sim.caster.release(i);
    }
    this.pendingSpellPresses.length = 0;
    this.pendingSpellReleases.length = 0;
  }

  solveCastAim(range: number): AimSolution {
    return this.sim.solveCastAim(range, this.buildEnv());
  }

  // --------------------------------------------------------------------------- incoming damage (NpcTarget)

  receiveHit(damage: number, dirX: number, dirZ: number, knockback = 4, reaction: HitReaction = 'flinch', element?: string, blocked = false): boolean {
    const { landed, events } = this.sim.receiveHit(damage, dirX, dirZ, knockback, reaction, element, blocked);
    if (!landed) return false;
    this.handleSimEvents(
      events.map((event) => ({ event })),
      0,
      true,
    );
    return true;
  }

  receiveDot(damage: number, label: string): void {
    const events = this.sim.receiveDot(damage, label);
    this.handleSimEvents(
      events.map((event) => ({ event })),
      0,
      true,
    );
  }

  // --------------------------------------------------------------------------- per-frame tick & presentation

  /** Collects current keyboard + queued edge-triggered actions into one `InputFrame` for `WorldSim`. */
  collectInputFrame(keys: ReadonlySet<string>): InputFrame {
    return this.buildInputFrame(keys);
  }

  /** Renders `PlayerSim` events already stepped and damage-resolved by `WorldSim`. */
  applyExternalEvents(
    events: ReadonlyArray<{ event: SimEvent; damageResult?: DamageResult }>,
    now: number,
  ): void {
    this.syncFromSim();
    this.handleSimEvents(events, now, false);
  }

  /** Advances client-only visuals (avatar pose, sword, flash, spell particles/flashes) after `WorldSim` steps. */
  updateVisuals(dt: number, now: number, keys: ReadonlySet<string>, ox = 0, oy = 0, oz = 0): void {
    if (!this.sim.spawned) return;
    this.syncFromSim(ox, oy, oz);
    this.spells.updateVisuals(dt, now, this.castContext());
    this.flash = Math.max(0, this.flash - dt * 4);
    this.avatar.setFlash(this.flash);
    this.updatePresentation(dt, now, keys);
    this.model.setFlash(this.feel?.suppressTargetFlash ? 0 : this.flash);
    this.model.animate(
      this.avatar,
      this.anim,
      { vy: this.sim.vy, dodgeBack: this.sim.dodgeBack, castHold: !!this.sim.caster.activeSpell },
      this.swordPivot.rotation,
    );
    this.showForm();
  }

  update(dt: number, now: number, keys: ReadonlySet<string>): void {
    if (!this.sim.spawned) return;

    const frame = this.buildInputFrame(keys);
    const env = this.buildEnv();
    const events = this.sim.step(frame, dt, env);
    this.syncFromSim();
    this.handleSimEvents(
      events.map((event) => ({ event })),
      now,
      true,
    );

    // Update client-side SpellSystem particles/projectiles/burn
    this.spells.update(dt, now, this.castContext());

    // Update presentation-only flash, sword pose, and animations
    this.flash = Math.max(0, this.flash - dt * 4);
    this.avatar.setFlash(this.flash);
    this.updatePresentation(dt, now, keys);
    this.model.setFlash(this.feel?.suppressTargetFlash ? 0 : this.flash);
    this.model.animate(
      this.avatar,
      this.anim,
      { vy: this.sim.vy, dodgeBack: this.sim.dodgeBack, castHold: !!this.sim.caster.activeSpell },
      this.swordPivot.rotation,
    );
    this.showForm();
  }

  private showForm(): void {
    const { effects } = this.sim;
    const next = this.sim.caster.chantingSpell?.shift;
    if (next) preloadForm(next.kind);
    this.model.group.visible = !this.form.update(effects.formKind, this.sim.form === 'disguise' ? effects.formLook : 0, this.anim);
    this.form.setFlash(this.feel?.suppressTargetFlash ? 0 : this.flash);
  }

  private buildInputFrame(keys: ReadonlySet<string>): InputFrame {
    const moveX = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
    const moveZ = (keys.has('KeyS') ? 1 : 0) - (keys.has('KeyW') ? 1 : 0);
    const frame: InputFrame = {
      moveX: this.pendingDodge && this.pendingDodgeMove ? this.pendingDodgeMove.x : moveX,
      moveZ: this.pendingDodge && this.pendingDodgeMove ? this.pendingDodgeMove.z : moveZ,
      sprint: keys.has('ShiftLeft') || keys.has('ShiftRight'),
      jump: keys.has('Space'),
      dive: keys.has('KeyC'),
      camYaw: this.sim.camYaw,
      camPitch: this.sim.camPitch,
      attackPressed: this.pendingAttackPress,
      attackReleased: this.pendingAttackRelease,
      dodgePressed: this.pendingDodge,
      spellPresses: this.pendingSpellPresses.length ? [...this.pendingSpellPresses] : undefined,
      spellReleases: this.pendingSpellReleases.length ? [...this.pendingSpellReleases] : undefined,
    };
    this.pendingAttackPress = false;
    this.pendingAttackRelease = false;
    this.pendingDodge = false;
    this.pendingDodgeMove = null;
    this.pendingSpellPresses.length = 0;
    this.pendingSpellReleases.length = 0;
    return frame;
  }

  private buildEnv(): PlayerSimEnv {
    const combatants = this.npcs.npcs;
    const byId = new Map<string, Combatant>();
    for (const c of combatants) byId.set(c.id, c);
    return {
      colliders: this.colliders,
      targets: combatants,
      elementMult: (id, el) => {
        const c = byId.get(id);
        return c ? this.npcs.elementMult(c, el) : 1;
      },
      colliderAt: this.spells.colliderAt,
    };
  }

  private handleSimEvents(
    entries: ReadonlyArray<{ event: SimEvent; damageResult?: DamageResult }>,
    now: number,
    applyDamageLocally: boolean,
  ): void {
    if (!entries.length) return;
    let targetMap: Map<string, Combatant> | null = null;
    const findCombatant = (id: string): Combatant | undefined => {
      if (!targetMap) {
        targetMap = new Map();
        for (const c of this.npcs.npcs) targetMap.set(c.id, c);
      }
      return targetMap.get(id);
    };

    for (const entry of entries) {
      const ev = entry.event;
      switch (ev.type) {
        case 'attackSlash':
          this.tmpSlashPos.set(ev.x, ev.y, ev.z);
          this.fx.spawnSlash(this.tmpSlashPos, ev.yaw, ev.range, ev.arc, ev.reaction === 'knockdown' ? 0xffb347 : 0xfff1c9);
          break;
        case 'attackHit': {
          const h = ev.hit;
          const npc = findCombatant(h.targetId);
          if (!npc) break;
          const result: DamageResult = applyDamageLocally
            ? this.npcs.applyHit(npc, h.damage, h.reaction, h.dirX, h.dirZ, h.knockback, now, h.attackerId, h.blocked).result
            : entry.damageResult ?? { damage: h.damage, hp: npc.vitals.hp, killed: !npc.alive };
          this.stats.hits++;
          this.stats.totalDamage += result.damage;
          this.tmpTextAt.set(npc.x, npc.y + npc.height + 0.1, npc.z);
          this.fx.spawnText(
            h.blocked ? 'Chặn' : String(Math.round(result.damage)),
            this.tmpTextAt,
            !h.blocked && h.reaction === 'knockdown' ? 'heavy' : 'normal',
          );
          if (result.killed) {
            this.stats.kills++;
            this.tmpTextAt.y += 0.45;
            this.fx.spawnText('KO', this.tmpTextAt, 'kill');
          }
          if (!h.blocked) {
            const feelKind: HitFeelKind = result.killed
              ? 'kill'
              : h.isFinisher
                ? 'finisher'
                : h.reaction === 'knockdown'
                  ? 'heavy'
                  : 'light';
            this.tmpHitAt.set(npc.x - h.dirX * npc.radius * 0.35, npc.y + npc.height * 0.58, npc.z - h.dirZ * npc.radius * 0.35);
            this.tmpHitDir.set(h.dirX, 0.25, h.dirZ);
            this.feel?.onHit({
              kind: feelKind,
              at: this.tmpHitAt,
              dir: this.tmpHitDir,
              target: npc,
              damage: result.damage,
              viewerPos: this.position,
            });
          }
          break;
        }
        case 'spellEvent':
          if (applyDamageLocally) {
            this.spells.handle(
              ev.event,
              { x: ev.x, y: ev.y, z: ev.z, yaw: ev.yaw, pitch: ev.pitch, aim: ev.aim },
              now,
            );
          }
          break;
        case 'playerBlinked':
          this.spells.blink(ev.x, ev.y, ev.z);
          this.spells.blink(ev.toX, ev.toY, ev.toZ);
          break;
        case 'playerBlocked':
          this.tmpTextAt.set(this.position.x, this.position.y + HEIGHT + 0.3, this.position.z);
          this.fx.spawnText('Chặn', this.tmpTextAt, 'normal');
          break;
        case 'playerHit': {
          this.flash = 1;
          this.setSwordPose(0.55, -0.2, 0);
          this.tmpTextAt.set(this.position.x, this.position.y + HEIGHT + 0.3, this.position.z);
          const shown = Math.round(ev.damage);
          this.fx.spawnText(shown > 0 ? `-${shown}` : '0', this.tmpTextAt, 'kill');
          this.tmpHitAt.set(this.position.x, this.position.y + HEIGHT * 0.58, this.position.z);
          this.tmpHitDir.set(ev.dirX, 0.25, ev.dirZ);
          this.feel?.onHit({
            kind: 'taken',
            at: this.tmpHitAt,
            dir: this.tmpHitDir,
            damage: ev.damage,
            element: ev.element,
            viewerPos: this.position,
          });
          break;
        }
        case 'playerDot': {
          this.flash = Math.max(this.flash, 0.4);
          const shown = Math.round(ev.damage);
          this.fx.spawnText(
            shown > 0 ? `-${shown} ${ev.label}` : `0 ${ev.label}`,
            new THREE.Vector3(this.position.x, this.position.y + HEIGHT + 0.3, this.position.z),
            'normal',
          );
          break;
        }
        case 'playerDied':
          this.onDeath?.(ev.x, ev.y, ev.z);
          break;
        case 'playerRespawned':
          this.avatar.body.rotation.x = 0;
          break;
        case 'playerDodged':
          this.setSwordPose(0.55, -0.2, 0);
          break;
      }
    }
  }

  private updatePresentation(dt: number, now: number, keys: ReadonlySet<string>): void {
    const sim = this.sim;
    if (sim.dead) {
      this.animationTime += dt;
      this.animate({ dt, time: now, speed: 0, moving: false, grounded: true, action: 'death', actionTime: this.animationTime, actionDuration: 0.35 });
      return;
    }
    if (sim.dodgeTime > 0) {
      this.animationTime += dt;
      this.animate({
        dt,
        time: now,
        speed: PLAYER_COMBAT.dodgeSpeed,
        moving: true,
        grounded: sim.grounded,
        action: 'dodge',
        actionTime: PLAYER_COMBAT.dodgeDuration - sim.dodgeTime,
        actionDuration: PLAYER_COMBAT.dodgeDuration,
      });
      return;
    }

    // Sword & cast pose
    if (sim.attackIdx >= 0) {
      const atk = BASIC_COMBO[sim.attackIdx];
      const animScale = this.feel?.playerAnimScale ?? 1;
      if (animScale > 0) this.visualAttackTime = sim.attackTime;
      this.poseSword(sim.attackIdx, Math.min(1, this.visualAttackTime / atk.duration));
    } else {
      const holding = sim.caster.activeSpell;
      if (holding && holding.form === 'utility') {
        this.setSwordPose(-0.9, 0, 0);
        this.castPosed = true;
      } else if (holding || sim.castAnim > 0) {
        this.setSwordPose(-0.15 + (holding ? Math.sin(now * 40) * 0.03 : 0), 0, 0);
        this.castPosed = true;
      } else if (this.castPosed) {
        this.setSwordPose(0.55, -0.2, 0);
        this.castPosed = false;
      } else {
        this.setSwordPose(0.55, -0.2, 0);
      }
    }

    if (sim.stagger > 0) {
      this.animationTime += dt;
      this.animate({
        dt,
        time: now,
        speed: 0,
        moving: false,
        grounded: sim.grounded,
        action: 'stagger',
        actionTime: sim.staggerDuration - sim.stagger,
        actionDuration: sim.staggerDuration,
        hitX: sim.kx,
      });
      return;
    }

    const animScale = this.feel?.playerAnimScale ?? 1;
    const animDt = dt * animScale;
    this.animationTime += animDt;
    const action: HumanoidAction = this.previewAction ?? sim.currentAction;
    if (this.previewAction) this.previewClock += dt * 0.25;
    const sprinting = (keys.has('ShiftLeft') || keys.has('ShiftRight')) && sim.lastMoving;
    const moveBonus = 1 + sim.levelStats.moveSpeedBonus;
    this.animate({
      dt: this.previewAction ? dt * 0.25 : animDt,
      time: now,
      speed: this.previewAction
        ? action === 'run'
          ? RUN_SPEED
          : action === 'walk'
            ? WALK_SPEED
            : 0
        : sim.walkAmount * (sim.swimming ? (sprinting ? SWIM.sprintSpeed : SWIM.speed) : sprinting ? RUN_SPEED : WALK_SPEED) * moveBonus,
      moving: this.previewAction ? action === 'walk' || action === 'run' : sim.lastMoving,
      grounded: true,
      action,
      actionTime: this.previewAction ? this.previewClock : action === 'rise' ? 0.9 - sim.recoveryTime : this.visualAttackTime,
      actionDuration: sim.attackIdx >= 0 ? BASIC_COMBO[sim.attackIdx].duration : action === 'rise' ? 0.9 : 0.8,
      attack: sim.attackIdx >= 0 ? BASIC_COMBO[sim.attackIdx] : BASIC_COMBO[0],
      attackIndex: sim.attackIdx,
    });
  }

  private castContext(): CastContext {
    const caster = this.sim.caster;
    // castingSlot also covers held spells (stream, hand flame); only a real chant has a duration
    const active = caster.castingSlot >= 0 ? caster.slots[caster.castingSlot] : null;
    const chanting = caster.castDuration > 0 ? active : null;
    return {
      x: this.sim.x,
      y: this.sim.y,
      z: this.sim.z,
      yaw: this.sim.yaw,
      pitch: this.sim.lookPitch,
      aim: null,
      charge: chanting ? { spell: chanting, progress: caster.castProgress } : null,
      held: active?.activation === 'hold' ? active : null,
      effects: this.sim.effects,
      invulnerable: this.sim.invuln > 0 && !this.sim.dodging && !this.sim.dead,
      groundAim: chanting?.area?.at === 'aim' ? this.sim.solveGroundAim(chanting.area.range, this.buildEnv()) : null,
    };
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

  private animate(s: HumanoidAnimationState): void {
    this.animator.update(s);
    this.anim = s;
  }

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

  private syncFromSim(ox = 0, oy = 0, oz = 0): void {
    this.position.set(this.sim.x + ox, this.sim.y + oy, this.sim.z + oz);
    this.avatar.group.position.copy(this.position);
    this.avatar.group.rotation.y = this.sim.yaw;
    this.avatar.setWalk(this.sim.walkPhase, 0);
  }

  private updateAimReticle(camera: THREE.Camera): void {
    let range = 0;
    for (const sp of this.sim.caster.slots) if (sp?.projectile) range = Math.max(range, sp.projectile.range);
    const aim = range > 0 && this.sim.spawned && !this.sim.dead ? this.solveCastAim(range) : null;
    this.spells.showAim(aim?.target ? new THREE.Vector3(aim.pointX, aim.pointY, aim.pointZ) : null, camera, performance.now() / 1000);
  }

  /** How far (m) the camera can go from `target` along `off` before a building, rock or cave wall is in the way. */
  private freeCameraDistance(target: THREE.Vector3, off: THREE.Vector3, wanted: number): number {
    const STEP = 0.3;
    for (let d = STEP * 2; d < wanted + 0.4; d += STEP) {
      const k = d / wanted;
      const x = target.x + off.x * k;
      const y = target.y + off.y * k;
      const z = target.z + off.z * k;
      // the ground itself is handled below by lifting the camera
      if (this.spells.colliderAt(x, y, z) || (y > supportHeight(x, z, y, this.seed) && isWorldSolid(x, y, z, this.seed))) return Math.max(0.7, d - STEP - 0.3);
    }
    return wanted;
  }

  /** The same for the rocks scattered over the land: the straight line, and a little to each side of where the camera would be. */
  private rockFreeDistance(target: THREE.Vector3, off: THREE.Vector3, wanted: number): number {
    if (!this.rockDistance) return wanted;
    const end = new THREE.Vector3().addVectors(target, off);
    end.y = Math.max(end.y, supportHeight(end.x, end.z, end.y, this.seed) + 0.5);
    const side = new THREE.Vector3(Math.cos(this.sim.camYaw), 0, -Math.sin(this.sim.camYaw));
    let free = wanted;
    for (const [s, h] of [[0, 0], [0.5, 0], [-0.5, 0], [0, 0.35]]) {
      const dir = end.clone().addScaledVector(side, s).sub(target);
      dir.y += h;
      const len = dir.length();
      const hit = this.rockDistance(target, dir.divideScalar(len), len + 0.5);
      if (hit < len + 0.5) free = Math.min(free, Math.max(0.7, ((hit - 0.5) / len) * wanted));
    }
    return free;
  }

  /** Third-person follow camera. */
  updateCamera(camera: THREE.PerspectiveCamera): void {
    const giant = this.sim.form === 'giant';
    this.camZoom += ((giant ? 1.6 : 1) - this.camZoom) * 0.08;
    // looking up, the camera sits on the ground behind the player: it comes closer so they stay in the picture
    const up = Math.max(0, -this.sim.camPitch);
    this.skyLook += ((this.sim.swimming ? 0 : 1) - this.skyLook) * 0.12;
    const full = this.camDistance * this.camZoom;
    const dist = Math.max(Math.min(full, 2.2), full * (1 - 0.55 * this.skyLook * Math.min(1, up / -CAM_PITCH_MIN)));
    const target = new THREE.Vector3(this.position.x, this.position.y + 1.55 + (this.camZoom - 1) * 2.6, this.position.z);
    const cp = Math.cos(this.sim.camPitch);
    const off = new THREE.Vector3(
      Math.sin(this.sim.camYaw) * cp * dist,
      Math.sin(this.sim.camPitch) * dist,
      Math.cos(this.sim.camYaw) * cp * dist,
    );
    // walls between the player and the camera pull it in at once; it moves back out gently
    const free = Math.min(this.freeCameraDistance(target, off, dist), this.rockFreeDistance(target, off, dist));
    this.camReach = free < this.camReach ? free : Math.min(free, this.camReach + 0.16);
    camera.position.copy(target).addScaledVector(off, this.camReach / dist);
    const g = supportHeight(camera.position.x, camera.position.z, camera.position.y, this.seed);
    if (camera.position.y < g + 0.5) camera.position.y = g + 0.5;
    // never half in, half out: above the surface with the swimmer's head, below it with a diver
    const over = waterOver(this.position.x, this.position.y, this.position.z);
    if (over > 0.4) {
      const surface = this.position.y + over;
      if (over < SWIM.mouth + 0.25) camera.position.y = Math.max(camera.position.y, surface + 0.35);
      else camera.position.y = Math.min(camera.position.y, surface - 0.45);
    }
    const ceil = meshLandmarks.ceiling(camera.position.x, camera.position.z, this.position.y);
    if (camera.position.y > ceil - 0.3) camera.position.y = Math.max(this.position.y + 0.4, ceil - 0.3);
    // the ground stops the camera, not the eyes: keep the angle asked for, wherever the camera ended up
    const flat = Math.hypot(target.x - camera.position.x, target.z - camera.position.z);
    const seen = Math.atan2(target.y - camera.position.y, flat);
    if (up > seen) target.y = camera.position.y + Math.tan(seen + (up - seen) * this.skyLook * THREE.MathUtils.smoothstep(up, 0, 0.15)) * flat;
    camera.lookAt(target);
    this.updateAimReticle(camera);
  }
}
