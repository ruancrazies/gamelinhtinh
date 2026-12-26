/**
 * Jointed person shared by townspeople, other players and humanoid monsters.
 * Authored at 1.75 m (SCALE_RULES.humanHeight) and scaled to the requested height; faces +Z.
 *
 * The joints (body, chest, neck, head, legs, knees, arms, elbows) are what the animation code turns; the dressed meshes on
 * them come from humanoidMeshes.ts.
 */
import * as THREE from 'three';
import { personMeshes, type Folk, type Outfit } from './humanoidMeshes';

export interface HumanoidColors {
  skin: number;
  shirt: number;
  pants: number;
  hair: number;
}

export interface HumanoidOptions {
  /** Width multiplier for brutes / giants (1 = normal). */
  bulk?: number;
  /** Bare-bone look: no hair, hollow glowing eyes. */
  undead?: boolean;
  /** Emissive eye colour (demons, spirits). */
  eyeGlow?: number;
  /** Boots / gloves colour (defaults to a dark leather). */
  leather?: number;
  /** What the person wears (default: a plain tunic). */
  outfit?: Outfit;
  folk?: Folk;
  /** Hair, beard and cut of the clothes, 0..11. */
  variant?: number;
}

const BASE_HEIGHT = 1.75;
/** Hip height, and the length of thigh and shin. */
const HIP = 0.88;
const BONE = 0.44;

const EYE = new THREE.SphereGeometry(0.016, 8, 6);

const HAIR_TONES = [0x3b2a20, 0x6a4326, 0x1f1713, 0x9a6a34, 0x7a3a1e, 0x8a8480];
const CLOTH_TONES = [0x8b5f7c, 0x4f7f96, 0xa0604a, 0x6f8f4f, 0xb88a4a, 0x55608f];

/** Other clothes, hair and complexion for the people of one role. */
export function variedColors(c: HumanoidColors, variant: number, clothes = true): HumanoidColors {
  const skin = new THREE.Color(c.skin).offsetHSL(0, 0, ((variant * 5) % 7) * 0.018 - 0.06).getHex();
  const shirt = clothes ? new THREE.Color(c.shirt).lerp(new THREE.Color(CLOTH_TONES[(variant * 7) % CLOTH_TONES.length]), 0.7).getHex() : c.shirt;
  return { ...c, skin, shirt, hair: HAIR_TONES[(variant * 5 + 1) % HAIR_TONES.length] };
}

/** Swing of a leg over the walk cycle, -1 (forward) .. 1 (back): nearly even speed, so the planted foot keeps still. */
export const legSwing = (phase: number): number => (Math.sin(phase) - Math.sin(phase * 3) / 9) * 0.9;

export class Humanoid {
  readonly group = new THREE.Group();
  /** Rotated around X for the lying-down / lean-back animations. */
  readonly body = new THREE.Group();
  /** Secondary torso joints used by layered animation. */
  readonly hips = new THREE.Group();
  readonly chest = new THREE.Group();
  readonly neck = new THREE.Group();
  readonly head = new THREE.Group();
  readonly legL = new THREE.Group();
  readonly legR = new THREE.Group();
  readonly armL = new THREE.Group();
  readonly armR = new THREE.Group();
  readonly shoulderR: THREE.Vector3;
  /** Cloth below the belt; gathered up while sitting. */
  private readonly skirt: THREE.Mesh;
  readonly height: number;
  readonly kneeL = new THREE.Group();
  readonly kneeR = new THREE.Group();
  readonly elbowL = new THREE.Group();
  readonly elbowR = new THREE.Group();
  private readonly mats: THREE.MeshStandardMaterial[] = [];
  private readonly glowMats: THREE.MeshStandardMaterial[] = [];

  constructor(height: number, colors: HumanoidColors, opts: HumanoidOptions = {}) {
    this.height = height;
    const bulk = opts.bulk ?? 1;
    const undead = opts.undead ?? false;
    const glowing = undead || opts.eyeGlow !== undefined;
    const parts = personMeshes({ ...colors, leather: opts.leather ?? 0x4a3424, outfit: opts.outfit ?? 'plain', folk: opts.folk ?? 'human', variant: opts.variant ?? 0, undead, glowing });
    const cloth = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0.02, side: THREE.DoubleSide });
    this.mats.push(cloth);
    const mesh = (geo: THREE.BufferGeometry | null, x: number, y: number, z: number, parent: THREE.Object3D): THREE.Mesh => {
      const o = new THREE.Mesh(geo ?? undefined, cloth);
      o.position.set(x, y, z);
      o.castShadow = true;
      parent.add(o);
      return o;
    };

    this.chest.scale.set(bulk, 1, bulk);
    this.body.add(this.chest);
    mesh(parts.torso, 0, 0, 0, this.chest);
    this.skirt = mesh(parts.skirt, 0, 1.02, 0, this.chest);

    this.neck.position.set(0, 1.51, 0.005);
    this.body.add(this.neck);
    mesh(parts.neck, 0, 0, 0, this.neck).castShadow = false;
    this.head.position.set(0, 0.12, 0.005);
    this.neck.add(this.head);
    mesh(parts.head, 0, 0, 0, this.head);
    if (glowing) {
      const glow = new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.4, emissive: opts.eyeGlow ?? 0x7fd0ff, emissiveIntensity: 1.4 });
      this.mats.push(glow);
      this.glowMats.push(glow);
      for (const x of [-0.041, 0.041]) {
        const eye = new THREE.Mesh(EYE, glow);
        eye.position.set(x, 0.02, undead ? 0.088 : 0.098);
        this.head.add(eye);
      }
    }

    // legs: hip -> knee; arms: shoulder -> elbow
    for (const [leg, knee, x] of [[this.legL, this.kneeL, -0.1], [this.legR, this.kneeR, 0.1]] as const) {
      leg.position.set(x * bulk, 0.88, 0);
      mesh(parts.thigh, 0, 0, 0, leg);
      knee.position.set(0, -0.44, 0);
      leg.add(knee);
      mesh(parts.shin, 0, 0, 0, knee);
      this.body.add(leg);
    }
    for (const [arm, elbow, x] of [[this.armL, this.elbowL, -0.232], [this.armR, this.elbowR, 0.232]] as const) {
      arm.position.set(x * bulk, 1.42, 0);
      mesh(parts.upperArm, 0, 0, 0, arm);
      elbow.position.set(0, -0.29, 0);
      arm.add(elbow);
      mesh(parts.foreArm, 0, 0, 0, elbow);
      this.body.add(arm);
    }
    this.shoulderR = this.armR.position.clone();

    this.group.add(this.body);
    this.group.scale.setScalar(height / BASE_HEIGHT);
  }

  /** Leg swing (radians) whose steps cover the ground travelled when the phase advances `perMetre` radians a metre. */
  swingFor(perMetre: number): number {
    return Math.asin(Math.min(0.75, Math.PI / 2 / (perMetre * HIP * this.group.scale.y)));
  }

  /** Bend of the left knee (the right one is half a cycle later): the foot lifts while the leg comes forward. */
  static kneeBend(phase: number, swing: number): number {
    return Math.max(0, -Math.cos(phase + 0.35)) * 1.6 * swing;
  }

  /**
   * Swings limbs. `phase` in radians, `amount` 0..1 (0 = idle pose). `perMetre`: how far the phase advances per metre
   * walked, so that the feet do not slide.
   */
  setWalk(phase: number, amount: number, perMetre?: number): void {
    const swing = (perMetre ? this.swingFor(perMetre) : 0.75) * amount;
    const s = legSwing(phase) * swing;
    this.legL.rotation.x = s;
    this.legR.rotation.x = -s;
    this.kneeL.rotation.x = Humanoid.kneeBend(phase, swing);
    this.kneeR.rotation.x = Humanoid.kneeBend(phase + Math.PI, swing);
    this.armL.rotation.x = -s * 0.7;
    this.armR.rotation.x = s * 0.7;
    this.elbowL.rotation.x = -0.25 - 0.25 * amount;
    this.elbowR.rotation.x = -0.25 - 0.25 * amount;
    this.body.position.y = this.stance(0);
    this.body.position.z = 0;
    this.skirt.rotation.x = 0;
    this.body.rotation.y = Math.sin(phase) * 0.035 * amount;
    this.body.rotation.z = Math.sin(phase + 1) * 0.025 * amount;
    this.chest.rotation.y = Math.sin(phase + Math.PI) * 0.045 * amount;
    this.head.rotation.z = Math.sin(phase + 0.5) * 0.018 * amount;
    this.drape();
  }

  /** Height of the body that puts the lower foot on the ground when the body leans forward by `lean`. */
  stance(lean: number): number {
    const reach = (leg: THREE.Object3D, knee: THREE.Object3D): number =>
      BONE * (Math.cos(leg.rotation.x + lean) + Math.cos(leg.rotation.x + knee.rotation.x + lean));
    return Math.max(reach(this.legL, this.kneeL), reach(this.legR, this.kneeR)) - HIP * Math.cos(lean);
  }

  /** Leans forward from the hips: the legs (posed before) stay planted and the cloth hangs down. */
  private bend(lean: number): void {
    this.body.rotation.x = lean;
    this.legL.rotation.x -= lean;
    this.legR.rotation.x -= lean;
    this.body.position.y = this.stance(lean);
    this.body.position.z = -Math.sin(lean) * HIP;
    this.skirt.rotation.x = -lean * 0.8;
  }

  /** Spreads the cloth below the belt over the stride (call after turning the legs). */
  drape(): void {
    this.skirt.scale.z = 1 + Math.min(1, Math.max(Math.abs(this.legL.rotation.x), Math.abs(this.legR.rotation.x))) * 1.05;
  }

  /**
   * Work / rest poses for town NPCs (call instead of setWalk). `t` = seconds since the activity started.
   * Activities match worldTownLife.ts: hammer, hoe, sit, serve, sell, pray, guard, train, tend, idle.
   */
  pose(activity: string, t: number): void {
    this.setWalk(0, 0);
    this.skirt.scale.y = activity === 'sit' ? 0.3 : 1;
    this.body.rotation.x = 0;
    const breathe = Math.sin(t * 2.2) * 0.02;
    switch (activity) {
      case 'hammer': {
        // raise, strike, short pause
        const c = (t * 1.6) % 1;
        const up = c < 0.55 ? c / 0.55 : 1 - (c - 0.55) / 0.15;
        this.armR.rotation.x = -0.4 - 2.2 * Math.max(0, Math.min(1, up));
        this.elbowR.rotation.x = -0.5 * Math.max(0, up);
        this.armL.rotation.x = -0.7;
        this.elbowL.rotation.x = -0.9;
        this.bend(0.12 + (c > 0.55 && c < 0.7 ? 0.08 : 0));
        break;
      }
      case 'hoe': {
        const c = Math.sin(t * 2.4);
        this.armL.rotation.x = this.armR.rotation.x = -1.1 - c * 0.7;
        this.elbowL.rotation.x = this.elbowR.rotation.x = -0.3;
        this.legL.rotation.x = 0.1;
        this.legR.rotation.x = -0.3;
        this.kneeR.rotation.x = 0.3;
        this.bend(0.45 + c * 0.12);
        break;
      }
      case 'sit': {
        this.legL.rotation.x = this.legR.rotation.x = -1.5;
        this.kneeL.rotation.x = this.kneeR.rotation.x = 1.5;
        this.body.position.y = -0.42;
        // eat / drink every few seconds
        const sip = Math.max(0, Math.sin(t * 0.9)) ** 6;
        this.armR.rotation.x = -0.6 - 1.4 * sip;
        this.elbowR.rotation.x = -1.0 - 0.8 * sip;
        this.armL.rotation.x = -0.6;
        this.elbowL.rotation.x = -0.9;
        this.body.rotation.x = -0.05 + breathe;
        break;
      }
      case 'serve':
        this.armL.rotation.x = this.armR.rotation.x = -1.2;
        this.elbowL.rotation.x = this.elbowR.rotation.x = -0.6;
        this.bend(0.1 + Math.max(0, Math.sin(t * 1.5)) * 0.15);
        break;
      case 'sell': {
        // beckon with the right arm now and then
        const wave = Math.max(0, Math.sin(t * 0.8)) ** 3;
        this.armR.rotation.x = -0.3 - 2.3 * wave;
        this.armR.rotation.z = 0.3 * wave * Math.sin(t * 9);
        this.elbowR.rotation.x = -0.4;
        this.armL.rotation.x = -0.5;
        this.elbowL.rotation.x = -1.2;
        break;
      }
      case 'pray':
        this.armL.rotation.x = this.armR.rotation.x = -1.0;
        this.elbowL.rotation.x = this.elbowR.rotation.x = -1.1;
        // hands together in front of the chest
        this.armL.rotation.z = 0.42;
        this.armR.rotation.z = -0.42;
        this.bend(0.18 + breathe);
        break;
      case 'guard':
        this.armR.rotation.x = -0.25;
        this.elbowR.rotation.x = -1.4;
        this.armL.rotation.x = 0.1;
        this.legL.rotation.z = -0.06;
        this.legR.rotation.z = 0.06;
        this.body.rotation.x = breathe;
        break;
      case 'train': {
        const c = (t * 2.2) % 2;
        const right = c < 1;
        const u = Math.sin((c % 1) * Math.PI);
        (right ? this.armR : this.armL).rotation.x = -1.5 * u - 0.2;
        (right ? this.elbowR : this.elbowL).rotation.x = -1.2 * (1 - u);
        (right ? this.armL : this.armR).rotation.x = -0.8;
        (right ? this.elbowL : this.elbowR).rotation.x = -1.4;
        this.legL.rotation.x = 0.3;
        this.legR.rotation.x = -0.3;
        this.body.position.y = this.stance(0);
        break;
      }
      case 'tend': {
        const c = Math.sin(t * 1.3);
        this.armR.rotation.x = -0.9 - c * 0.4;
        this.armL.rotation.x = -0.5;
        this.kneeL.rotation.x = this.kneeR.rotation.x = 0.35;
        this.legL.rotation.x = this.legR.rotation.x = -0.25;
        this.bend(0.35 + c * 0.1);
        break;
      }
      default:
        this.armL.rotation.x = Math.sin(t * 0.7) * 0.05;
        this.armR.rotation.x = -Math.sin(t * 0.7) * 0.05;
        this.body.rotation.x = breathe;
        this.body.position.y = Math.sin(t * 1.1) * 0.008;
        this.body.rotation.y = Math.sin(t * 0.35) * 0.025;
        this.head.rotation.y = Math.sin(t * 0.23) * 0.12;
    }
  }

  /** Clears pose-only rotations (call when going back to walking). */
  resetPose(): void {
    this.skirt.scale.y = 1;
    this.armL.rotation.z = this.armR.rotation.z = 0;
    this.legL.rotation.z = this.legR.rotation.z = 0;
    this.kneeL.rotation.x = this.kneeR.rotation.x = 0;
    this.body.position.set(0, 0, 0);
    this.skirt.rotation.x = 0;
    this.body.rotation.x = 0;
  }

  /** Red hit flash, 0..1. */
  setFlash(v: number): void {
    this.setFlashColor(v, 0.9, 0.12, 0.1);
  }

  /** Arbitrary emissive hit flash (0..1 intensity with linear RGB tint). Zero allocations. */
  setFlashColor(v: number, r: number, g: number, b: number): void {
    for (const m of this.mats) {
      if (this.glowMats.includes(m)) continue;
      if (v > 0.01) m.emissive.setRGB(v * r, v * g, v * b);
      else m.emissive.setRGB(0, 0, 0);
    }
  }

  dispose(): void {
    for (const m of this.mats) m.dispose();
  }
}
