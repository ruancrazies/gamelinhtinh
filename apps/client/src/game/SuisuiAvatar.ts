/**
 * Player model: the Suisui skinned GLB (Bip001 biped rig, faces +Z) animated with the FemaleM base-animation clips
 * (`suisui_anims.glb`, built by `npm run build:suisui-anims`; the FemaleM rig is the same as Suisui's).
 *
 * PlayerController keeps driving its hidden Humanoid with HumanoidAnimator; animate() reads that frame's
 * HumanoidAnimationState and picks a clip (CLIP), cross-fading between them with an AnimationMixer. Clips are played
 * in place: the game moves the character, so root motion was dropped at build time and loop rates follow the ground
 * speed (no foot sliding).
 *
 * The FemaleM set has no sword attacks: during a basic attack the clip keeps the legs (idle stance) and the spine,
 * head and arms blend to the procedural swing (the Humanoid's pose, as before), with the right arm following the
 * sword pose. The sword hangs on the back out of combat and is drawn into the right hand (WeaponProp02) on attack,
 * for COMBAT_SECONDS.
 *
 * Note: Humanoid's L/R are screen sides (armL / legL sit at -X) and the Humanoid faces +Z, so Humanoid "L" is the
 * character's right side: Bip001R*.
 *
 * Hierarchy: group (child of the Humanoid group) → body (attack lean) → modelRoot (scale) → GLB scene.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Humanoid } from './Humanoid';
import type { HumanoidAnimationState } from './HumanoidAnimator';

const MODEL_URL = '/assets/characters/suisui/suisui.glb';
const ANIMS_URL = '/assets/characters/suisui/suisui_anims.glb';
/** Top of the hair in the GLB, in metres. */
const MODEL_HEIGHT = 1.556;

/** Clip per game state (names in suisui_anims.glb). */
const CLIP = {
  idle: 'Stand1',
  walk: 'Run_F',
  run: 'Sprint_F',
  jump: 'Jump_Run_LF',
  fall: 'Fall_Loop',
  land: 'Land_Light',
  dodge: 'Super_Sprint_Start_F',
  dodgeBack: 'Jump_Second_B',
  hitL: 'Behit_S_L',
  hitR: 'Behit_S_R',
  knockL: 'Behit_B_L',
  knockR: 'Behit_B_R',
  death: 'Death',
  rise: 'StandUp',
  castHold: 'Stand_Control',
  cast: 'AM_Summon',
} as const;
type ClipKey = keyof typeof CLIP;

/** Ground speed of the loop clips in GLB metres / s (planted-foot speed, measured on the clips). */
const LOOP_SPEED: Partial<Record<ClipKey, number>> = { walk: 3.8, run: 6.2 };
/** Seconds the sword stays drawn after the last attack. */
const COMBAT_SECONDS = 4;

/** What PlayerController knows beyond the Humanoid's animation state. */
export interface SuisuiExtras {
  /** Vertical speed, m/s (jump rising vs falling). */
  vy: number;
  /** The current dodge goes backwards (no direction held). */
  dodgeBack: boolean;
  /** A spell is being held (channel), not just released. */
  castHold: boolean;
}

/** A bone the attack overlay rotates in model space on top of its rest pose. */
interface DrivenBone {
  bone: THREE.Bone;
  rest: THREE.Quaternion;
  /** Parent's rest rotation in model space, and its inverse. */
  parentRest: THREE.Quaternion;
  parentRestInv: THREE.Quaternion;
}

/** An arm: shoulder + elbow bones and the rest-pose direction from shoulder to hand (model space). */
interface Arm {
  upper: DrivenBone;
  fore: DrivenBone;
  restDir: THREE.Vector3;
}

const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _target = new THREE.Quaternion();
const _pq = new THREE.Quaternion();
const _sceneInv = new THREE.Quaternion();
const _bodyInv = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _e = new THREE.Euler();
const X_AXIS = new THREE.Vector3(1, 0, 0);
const FORWARD = new THREE.Vector3(0, 0, 1);

let cached: Promise<[THREE.Group, THREE.AnimationClip[]]> | null = null;

/** Loads (once) the Suisui GLB scene and the animation pack. */
function load(): Promise<[THREE.Group, THREE.AnimationClip[]]> {
  const loader = new GLTFLoader();
  cached ??= Promise.all([loader.loadAsync(MODEL_URL), loader.loadAsync(ANIMS_URL)]).then(([m, a]) => [m.scene, a.animations]);
  return cached;
}

/**
 * Clips do not all animate the same bones, and a bone no running action animates keeps its last value: give every
 * clip a rest-pose track for each bone some other clip animates.
 */
function padClips(scene: THREE.Object3D, clips: THREE.AnimationClip[]): void {
  const names = new Set(clips.flatMap((c) => c.tracks.map((t) => t.name)));
  for (const clip of clips) {
    const has = new Set(clip.tracks.map((t) => t.name));
    for (const name of names) {
      if (has.has(name)) continue;
      const dot = name.lastIndexOf('.');
      const node = scene.getObjectByName(name.slice(0, dot));
      if (!node) continue;
      const prop = name.slice(dot + 1);
      if (prop === 'quaternion') clip.tracks.push(new THREE.QuaternionKeyframeTrack(name, [0], node.quaternion.toArray()));
      else if (prop === 'position') clip.tracks.push(new THREE.VectorKeyframeTrack(name, [0], node.position.toArray()));
      else if (prop === 'scale') clip.tracks.push(new THREE.VectorKeyframeTrack(name, [0], node.scale.toArray()));
    }
  }
}

export class SuisuiAvatar {
  readonly group = new THREE.Group();
  readonly body = new THREE.Group();
  readonly height: number;
  /** Sword, in body space: on the back, or in the right hand (oriented like the sword pose while attacking). */
  readonly sword = new THREE.Group();

  private readonly scene: THREE.Group;
  private readonly modelRoot = new THREE.Group();
  private readonly mats: THREE.MeshStandardMaterial[] = [];
  private readonly mixer: THREE.AnimationMixer;
  private readonly actions = new Map<ClipKey, THREE.AnimationAction>();
  private readonly scale: number;
  private readonly spine: DrivenBone;
  private readonly head: DrivenBone;
  private readonly armL: Arm;
  private readonly armR: Arm;
  /** Sword anchors: in the right hand (blade along WeaponProp02 +X) and across the back (on Bip001Spine2). */
  private readonly handAnchor = new THREE.Object3D();
  private readonly backAnchor = new THREE.Object3D();

  private current: ClipKey | null = null;
  private lastAction = '';
  private lastActionTime = 0;
  private airTime = 0;
  private wasAirborne = false;
  private landTime = 0;
  /** 0 on land, 1 swimming, and how far the body leans forward (rad). */
  private swim = 0;
  private swimTilt = 0;
  private hitSide = 0;
  private attackWeight = 0;
  private combatTime = 0;
  private drawn = 0;

  /** Load the GLBs and build the model `height` metres tall. */
  static async create(height: number): Promise<SuisuiAvatar> {
    const [scene, clips] = await load();
    return new SuisuiAvatar(scene, clips, height);
  }

  private constructor(scene: THREE.Group, clips: THREE.AnimationClip[], height: number) {
    this.height = height;
    this.scene = scene;
    this.scale = height / MODEL_HEIGHT;
    scene.traverse((o) => {
      const mesh = o as THREE.SkinnedMesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false; // the posed skin leaves its bind-pose bounds
      // 161 facial morph targets are unused: drop them so the vertex shader does not loop over them.
      mesh.geometry.morphAttributes = {};
      mesh.morphTargetInfluences = undefined;
      mesh.morphTargetDictionary = undefined;
      for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        const std = m as THREE.MeshStandardMaterial;
        if (!std.isMeshStandardMaterial) continue;
        std.metalness = 0;
        std.roughness = Math.max(std.roughness, 0.7);
        this.mats.push(std);
      }
    });

    this.modelRoot.add(scene);
    this.modelRoot.scale.setScalar(this.scale);
    this.body.add(this.modelRoot);
    this.group.add(this.body);
    scene.updateMatrixWorld(true);

    // --- attack overlay bones (rest pose read before any clip runs) ---
    const bone = (name: string): THREE.Bone => {
      const b = scene.getObjectByName(name) as THREE.Bone | undefined;
      if (!b) throw new Error(`Suisui rig: bone ${name} missing`);
      return b;
    };
    const sceneInv = scene.getWorldQuaternion(new THREE.Quaternion()).invert();
    const drive = (name: string): DrivenBone => {
      const b = bone(name);
      const parentRest = sceneInv.clone().multiply(b.parent!.getWorldQuaternion(new THREE.Quaternion()));
      return { bone: b, rest: b.quaternion.clone(), parentRest, parentRestInv: parentRest.clone().invert() };
    };
    const arm = (side: 'L' | 'R'): Arm => {
      const upper = drive(`Bip001${side}UpperArm`);
      const hand = bone(`Bip001${side}Hand`);
      const restDir = scene.worldToLocal(hand.getWorldPosition(new THREE.Vector3()))
        .sub(scene.worldToLocal(upper.bone.getWorldPosition(new THREE.Vector3())))
        .normalize();
      return { upper, fore: drive(`Bip001${side}Forearm`), restDir };
    };
    this.spine = drive('Bip001Spine1');
    this.head = drive('Bip001Head');
    this.armL = arm('L');
    this.armR = arm('R');

    // --- sword anchors ---
    this.handAnchor.quaternion.setFromUnitVectors(FORWARD, X_AXIS);
    bone('WeaponProp02').add(this.handAnchor);
    // On the back: hilt above the right shoulder, blade down across the back towards the left hip, 14 cm behind.
    const spine2 = bone('Bip001Spine2');
    scene.add(this.backAnchor);
    this.backAnchor.position.copy(scene.worldToLocal(spine2.getWorldPosition(new THREE.Vector3()))).add(new THREE.Vector3(-0.12, 0.12, -0.14));
    this.backAnchor.quaternion.setFromUnitVectors(FORWARD, new THREE.Vector3(0.5, -1, 0).normalize());
    this.backAnchor.updateMatrixWorld(true);
    spine2.attach(this.backAnchor);

    this.buildSword();
    this.body.add(this.sword);

    // --- clips ---
    padClips(scene, clips);
    this.mixer = new THREE.AnimationMixer(scene);
    for (const key of Object.keys(CLIP) as ClipKey[]) {
      const clip = clips.find((c) => c.name === CLIP[key]);
      if (!clip) throw new Error(`Suisui anims: clip ${CLIP[key]} missing`);
      this.actions.set(key, this.mixer.clipAction(clip));
    }
    this.play('idle', 0);
  }

  private buildSword(): void {
    const steel = new THREE.MeshStandardMaterial({ color: 0xcfd6e2, roughness: 0.25, metalness: 0.85 });
    const grip = new THREE.MeshStandardMaterial({ color: 0x4a2f1e, roughness: 0.9 });
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.2), grip);
    handle.position.z = 0.02;
    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.045, 0.05), steel);
    guard.position.z = 0.13;
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.014, 0.95), steel);
    blade.position.z = 0.62;
    for (const m of [handle, guard, blade]) m.castShadow = true;
    this.sword.add(handle, guard, blade);
  }

  /**
   * Advance the clips for this frame's state. `h` is the hidden Humanoid (its pose drives the attack overlay),
   * `sword` the sword pose (blade along +Z rotated by it, the old sword-pivot angles).
   */
  animate(h: Humanoid, s: HumanoidAnimationState, x: SuisuiExtras, sword: THREE.Euler): void {
    const dt = Math.min(0.1, Math.max(0, s.dt));
    const restarted = s.action === this.lastAction && s.actionTime < this.lastActionTime - 0.01;
    const entered = s.action !== this.lastAction || restarted;
    this.lastAction = s.action;
    this.lastActionTime = s.actionTime;

    // airborne: a jump shows at once, a step off a ledge only once it lasts
    this.airTime = s.action === 'air' ? this.airTime + dt : 0;
    const airborne = s.action === 'air' && (this.airTime > 0.15 || x.vy > 1);
    if (this.wasAirborne && !airborne && s.action === 'idle') this.landTime = 0.75;
    this.wasAirborne = airborne || (s.action === 'air' && this.wasAirborne);
    this.landTime = s.action === 'idle' ? Math.max(0, this.landTime - dt) : 0;

    if (s.action === 'attack') this.combatTime = COMBAT_SECONDS;
    else this.combatTime = Math.max(0, this.combatTime - dt);

    const speedScale = (key: ClipKey) => THREE.MathUtils.clamp(s.speed / (LOOP_SPEED[key]! * this.scale), 0.6, 1.6);
    switch (s.action) {
      case 'idle':
        this.play(this.landTime > 0 ? 'land' : 'idle', this.landTime > 0 ? 0.1 : 0.25);
        break;
      case 'walk':
      case 'run': {
        const key = s.action;
        this.play(key, 0.2);
        this.actions.get(key)!.timeScale = speedScale(key);
        break;
      }
      case 'air':
        if (!airborne) this.play(s.speed > 0.5 ? 'walk' : 'idle', 0.2);
        else if (this.current === 'jump' && x.vy > -1) { /* keep rising */ }
        else if (this.current !== 'fall' && x.vy > 1) this.play('jump', 0.1, { once: true, rate: 1.2 });
        else this.play('fall', 0.35);
        break;
      case 'dodge': {
        const key: ClipKey = x.dodgeBack ? 'dodgeBack' : 'dodge';
        const clipLength = this.actions.get(key)!.getClip().duration;
        if (entered) this.play(key, 0.08, { once: true, force: true, rate: clipLength / Math.max(0.45, s.actionDuration * 1.5) });
        break;
      }
      case 'flinch':
      case 'stagger':
        if (entered) {
          this.hitSide ^= 1;
          const heavy = s.actionDuration >= 0.85;
          this.play(heavy ? (this.hitSide ? 'knockL' : 'knockR') : this.hitSide ? 'hitL' : 'hitR', 0.08, { once: true, force: true, rate: heavy ? 1 : 1.3 });
        }
        break;
      case 'death':
        if (entered) this.play('death', 0.15, { once: true, force: true });
        break;
      case 'rise':
        if (entered) this.play('rise', 0.1, { once: true, force: true, rate: this.actions.get('rise')!.getClip().duration / Math.max(0.3, s.actionDuration) });
        break;
      case 'swim':
        this.play('walk', 0.3);
        this.actions.get('walk')!.timeScale = s.moving ? 0.95 : 0.4;
        break;
      case 'cast':
        if (x.castHold) this.play('castHold', 0.2);
        else if (entered || this.current !== 'cast') this.play('cast', 0.1, { once: true, force: entered, rate: 1.4, start: 0.15 });
        break;
      case 'attack':
        // legs from the idle stance; the swing itself is overlaid below
        if (this.current !== 'idle') this.play('idle', 0.15);
        break;
    }

    this.mixer.update(dt);

    // --- attack overlay: spine / head / arms blend to the procedural swing ---
    const target = s.action === 'attack' ? 1 : 0;
    this.attackWeight = target > this.attackWeight ? Math.min(1, this.attackWeight + dt / 0.08) : Math.max(0, this.attackWeight - dt / 0.2);
    const w = this.attackWeight * this.attackWeight * (3 - 2 * this.attackWeight);
    this.body.rotation.set(h.body.rotation.x * 0.5 * w, h.body.rotation.y * w, 0);
    this.poseSwim(s, x.vy, dt, 1 - w);
    this.body.updateMatrixWorld(true);
    if (w > 0) this.overlayAttack(h, sword, w);
    if (this.swim > 0.01) this.overlayStroke(s, this.swim * (1 - w));

    // --- sword: on the back, or drawn into the right hand ---
    const drawTarget = this.combatTime > 0 && s.action !== 'death' ? 1 : 0;
    this.drawn = drawTarget > this.drawn ? Math.min(1, this.drawn + dt / 0.15) : Math.max(0, this.drawn - dt / 0.35);
    this.placeSword(sword, w);
  }

  /** Lays the body along the way it swims, turning about the hips; upright while treading water. */
  private poseSwim(s: HumanoidAnimationState, vy: number, dt: number, free: number): void {
    const on = s.action === 'swim' ? 1 : 0;
    this.swim += (on - this.swim) * Math.min(1, dt * 7);
    const climb = Math.atan2(vy, Math.max(1.5, s.speed));
    const want = s.moving ? 1.42 - climb : Math.abs(vy) > 1.4 ? (vy > 0 ? 0.1 : 2.7) : 0.16;
    this.swimTilt += (want - this.swimTilt) * Math.min(1, dt * 5);
    const a = this.swimTilt * this.swim * free;
    const HIPS = 0.95;
    this.body.rotation.x += a;
    this.body.rotation.z += Math.sin(s.time * 1.9) * 0.05 * this.swim;
    this.body.position.set(0, HIPS * (1 - Math.cos(a)) + Math.sin(s.time * 1.6) * 0.03 * this.swim, -HIPS * Math.sin(a));
  }

  /** Breaststroke: hands meet ahead, sweep out and back, and slip forward again; small circles while treading water. */
  private overlayStroke(s: HumanoidAnimationState, w: number): void {
    this.scene.getWorldQuaternion(_sceneInv).invert();
    const t = (s.time * (s.moving ? 0.55 : 0.4)) % 1;
    const glide = t < 0.28 ? 1 : t < 0.68 ? 1 - (t - 0.28) / 0.4 : (t - 0.68) / 0.32;
    const g = glide * glide * (3 - 2 * glide);
    this.blendModel(this.head, _q.setFromAxisAngle(X_AXIS, s.moving ? -0.75 : 0), w * 0.8);
    for (const [arm, side] of [[this.armL, 1], [this.armR, -1]] as const) {
      if (s.moving) _dir.set(side * (0.12 + 0.85 * (1 - g)), 0.98 * g - 0.55 * (1 - g), 0.3 * (1 - g) + 0.1);
      else _dir.set(side * (0.75 + 0.15 * Math.cos(t * 6.28)), -0.5, 0.35 + 0.3 * Math.sin(t * 6.28));
      this.aimArm(arm, _dir.normalize(), s.moving ? 0.15 + 0.7 * (1 - g) : 0.5, w);
    }
  }

  /** Cross-fade to `key` unless it is already playing (`force` restarts it). */
  private play(key: ClipKey, fade: number, o: { once?: boolean; force?: boolean; rate?: number; start?: number } = {}): void {
    if (this.current === key && !o.force) return;
    const next = this.actions.get(key)!;
    const prev = this.current ? this.actions.get(this.current)! : null;
    next.reset();
    next.setLoop(o.once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
    next.clampWhenFinished = !!o.once;
    next.timeScale = o.rate ?? 1;
    next.time = o.start ?? 0;
    next.setEffectiveWeight(1);
    next.play();
    if (prev && prev !== next && fade > 0) {
      next.fadeIn(fade);
      prev.fadeOut(fade);
    } else if (prev && prev !== next) prev.stop();
    this.current = key;
  }

  private overlayAttack(h: Humanoid, sword: THREE.Euler, w: number): void {
    this.scene.getWorldQuaternion(_sceneInv).invert();
    this.blendModel(this.spine, _q.setFromEuler(h.chest.rotation), w);
    this.spine.bone.updateMatrixWorld(true);
    this.blendModel(this.head, _q.setFromEuler(h.head.rotation), w);

    // left arm (Humanoid armR): hangs slightly away from the hip, then takes the Humanoid shoulder + elbow angles
    _dir.set(0.17, -1, 0.02).normalize().applyEuler(h.armR.rotation);
    this.aimArm(this.armL, _dir, -h.elbowR.rotation.x, w);

    // right arm follows the sword: upper arm a little lower with the elbow bent so the blade is held, not pointed
    _e.set(sword.x + 0.4, sword.y * 0.9, sword.z);
    _dir.copy(FORWARD).applyEuler(_e);
    this.aimArm(this.armR, _dir, 0.5, w);
  }

  /** Rotate the shoulder so shoulder→hand points along `dir` (unit, model space); bend the elbow forward by `elbow` rad. */
  private aimArm(arm: Arm, dir: THREE.Vector3, elbow: number, w: number): void {
    _q2.setFromUnitVectors(arm.restDir, dir);
    this.blendModel(arm.upper, _q2, w);
    arm.upper.bone.updateMatrixWorld(true);
    // elbow: local bend relative to the upper arm
    _target.copy(arm.fore.parentRestInv).multiply(_q.setFromAxisAngle(X_AXIS, -elbow)).multiply(arm.fore.parentRest).multiply(arm.fore.rest);
    arm.fore.bone.quaternion.slerp(_target, w);
    arm.fore.bone.updateMatrixWorld(true);
  }

  /**
   * Blend the bone (now in its clip pose) towards its rest orientation turned by model-space rotation `q`, under its
   * parent's current (clip-driven) orientation: local = parentNow⁻¹ · q · parentRest · rest.
   */
  private blendModel(d: DrivenBone, q: THREE.Quaternion, w: number): void {
    d.bone.parent!.getWorldQuaternion(_pq).premultiply(_sceneInv).invert();
    _target.copy(_pq).multiply(q).multiply(d.parentRest).multiply(d.rest);
    d.bone.quaternion.slerp(_target, w);
  }

  /** Sword in body space: back anchor ↔ hand anchor by `drawn`; in hand it turns to the sword pose by `w`. */
  private placeSword(sword: THREE.Euler, w: number): void {
    this.body.getWorldQuaternion(_bodyInv).invert();
    this.handAnchor.getWorldPosition(_v);
    this.body.worldToLocal(_v);
    this.handAnchor.getWorldQuaternion(_q).premultiply(_bodyInv);
    if (w > 0) _q.slerp(_q2.setFromEuler(sword), w);
    this.backAnchor.getWorldPosition(_v2);
    this.body.worldToLocal(_v2);
    this.backAnchor.getWorldQuaternion(_target).premultiply(_bodyInv);
    this.sword.position.lerpVectors(_v2, _v, this.drawn);
    this.sword.quaternion.slerpQuaternions(_target, _q, this.drawn);
  }

  /** Red hit flash, 0..1. */
  setFlash(v: number): void {
    for (const m of this.mats) m.emissive.setRGB(v * 0.9, v * 0.12, v * 0.1);
  }

  dispose(): void {
    this.mixer.stopAllAction();
    for (const m of this.mats) m.dispose();
  }
}
