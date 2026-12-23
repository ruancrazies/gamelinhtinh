/**
 * Low-poly but rounded humanoid — shared by the player avatar, city NPCs and humanoid monsters.
 * Authored at 1.75 m (SCALE_RULES.humanHeight) and scaled to the requested height.
 *
 * Anatomy: pelvis + tapered chest, neck, head with eyes / nose / ears / hair, two-segment arms with hands
 * and two-segment legs with boots. Faces +Z. Public parts (group, body, legL/R, armL/R, shoulderR)
 * keep the same meaning as the old box humanoid so callers do not change.
 */
import * as THREE from 'three';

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
}

const BASE_HEIGHT = 1.75;

// Shared geometries (built once, reused by every humanoid).
const G = (() => {
  const capsule = (r: number, len: number) => new THREE.CapsuleGeometry(r, len, 4, 10);
  const chest = new THREE.CylinderGeometry(0.215, 0.165, 0.47, 16, 1);
  chest.scale(1, 1, 0.66);
  const pelvis = new THREE.CylinderGeometry(0.155, 0.165, 0.2, 14, 1);
  pelvis.scale(1, 1, 0.68);
  const head = new THREE.SphereGeometry(0.122, 18, 14);
  head.scale(0.92, 1.08, 1);
  const hair = new THREE.SphereGeometry(0.133, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.58);
  hair.scale(0.95, 1.05, 1.04);
  const hairBack = new THREE.SphereGeometry(0.1, 12, 8);
  hairBack.scale(1, 1.1, 0.6);
  const tunic = new THREE.CylinderGeometry(0.17, 0.215, 0.26, 16, 1, true);
  tunic.scale(1, 1, 0.75);
  const boot = new THREE.CapsuleGeometry(0.06, 0.13, 3, 8);
  boot.rotateX(Math.PI / 2);
  boot.scale(1.05, 0.75, 1);
  boot.translate(0, 0, 0.035);
  const shoulder = new THREE.SphereGeometry(0.085, 12, 8);
  shoulder.scale(1.1, 0.8, 1);
  return {
    chest,
    pelvis,
    head,
    hair,
    hairBack,
    tunic,
    boot,
    shoulder,
    neck: new THREE.CylinderGeometry(0.048, 0.055, 0.09, 10),
    upperArm: capsule(0.06, 0.19),
    foreArm: capsule(0.05, 0.18),
    hand: new THREE.SphereGeometry(0.05, 10, 8),
    thigh: capsule(0.088, 0.27),
    shin: capsule(0.068, 0.28),
    eye: new THREE.SphereGeometry(0.016, 8, 6),
    pupil: new THREE.SphereGeometry(0.009, 6, 4),
    nose: new THREE.ConeGeometry(0.018, 0.045, 6),
    ear: new THREE.SphereGeometry(0.025, 8, 6),
    belt: new THREE.TorusGeometry(0.16, 0.018, 6, 20),
  };
})();
G.nose.rotateX(Math.PI / 2);
G.belt.rotateX(Math.PI / 2);
G.belt.scale(1, 1, 0.7);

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
    const skin = this.mat(colors.skin, 0.75);
    const shirt = this.mat(colors.shirt, 0.88);
    const pants = this.mat(colors.pants, 0.9);
    const hair = this.mat(colors.hair, 0.95);
    const leather = this.mat(opts.leather ?? 0x3a2a1e, 0.7);
    const trim = this.mat(new THREE.Color(colors.shirt).offsetHSL(0, -0.1, -0.18).getHex(), 0.8);

    const mesh = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D, castShadow = true) => {
      const o = new THREE.Mesh(geo, m);
      o.position.set(x, y, z);
      o.castShadow = castShadow;
      parent.add(o);
      return o;
    };

    // torso
    const torso = this.chest;
    torso.scale.set(bulk, 1, bulk);
    this.body.add(torso);
    mesh(G.pelvis, pants, 0, 0.93, 0, torso);
    mesh(G.tunic, shirt, 0, 0.92, 0, torso, false);
    mesh(G.chest, shirt, 0, 1.24, 0, torso);
    mesh(G.belt, leather, 0, 1.02, 0, torso, false);
    for (const x of [-0.2, 0.2]) mesh(G.shoulder, shirt, x, 1.43, 0, torso, false);
    mesh(G.belt, trim, 0, 1.46, 0, torso, false).scale.set(0.9, 0.9, 0.9); // collar

    // neck + head
    this.neck.position.set(0, 1.51, 0.005);
    this.body.add(this.neck);
    mesh(G.neck, skin, 0, 0, 0, this.neck, false);
    this.head.position.set(0, 0.12, 0.005);
    this.neck.add(this.head);
    mesh(G.head, skin, 0, 0, 0, this.head);
    mesh(G.nose, skin, 0, -0.01, 0.122, this.head, false);
    for (const x of [-0.115, 0.115]) mesh(G.ear, skin, x, 0, -0.005, this.head, false).scale.set(0.5, 1, 0.8);
    if (opts.undead || opts.eyeGlow !== undefined) {
      const glow = this.mat(0x000000, 0.4);
      glow.emissive.setHex(opts.eyeGlow ?? 0x7fd0ff);
      glow.emissiveIntensity = 1.4;
      this.glowMats.push(glow);
      for (const x of [-0.04, 0.04]) mesh(G.eye, glow, x, 0.022, 0.107, this.head, false);
    } else {
      const white = this.mat(0xf4f1ea, 0.4);
      const iris = this.mat(0x2a1c12, 0.3);
      for (const x of [-0.04, 0.04]) {
        mesh(G.eye, white, x, 0.022, 0.104, this.head, false);
        mesh(G.pupil, iris, x, 0.022, 0.118, this.head, false);
      }
    }
    if (!opts.undead) {
      mesh(G.hair, hair, 0, 0.018, -0.006, this.head, false);
      mesh(G.hairBack, hair, 0, -0.03, -0.065, this.head, false);
    }

    // legs: hip -> knee -> boot
    for (const [leg, knee, x] of [[this.legL, this.kneeL, -0.1], [this.legR, this.kneeR, 0.1]] as const) {
      leg.position.set(x * bulk, 0.88, 0);
      mesh(G.thigh, pants, 0, -0.22, 0, leg);
      knee.position.set(0, -0.44, 0);
      leg.add(knee);
      mesh(G.shin, pants, 0, -0.2, 0, knee);
      mesh(G.boot, leather, 0, -0.41, 0.04, knee, false);
      this.body.add(leg);
    }
    // arms: shoulder -> elbow -> hand
    for (const [arm, elbow, x] of [[this.armL, this.elbowL, -0.27], [this.armR, this.elbowR, 0.27]] as const) {
      arm.position.set(x * bulk, 1.42, 0);
      mesh(G.upperArm, shirt, 0, -0.14, 0, arm);
      elbow.position.set(0, -0.29, 0);
      arm.add(elbow);
      mesh(G.foreArm, skin, 0, -0.13, 0, elbow);
      mesh(G.hand, opts.undead ? skin : leather, 0, -0.27, 0.005, elbow, false).scale.set(0.9, 1.2, 0.7);
      this.body.add(arm);
    }
    this.shoulderR = this.armR.position.clone();

    this.group.add(this.body);
    this.group.scale.setScalar(height / BASE_HEIGHT);
  }

  private mat(color: number, roughness: number): THREE.MeshStandardMaterial {
    const m = new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.02 });
    this.mats.push(m);
    return m;
  }

  /** Swings limbs. `phase` in radians, `amount` 0..1 (0 = idle pose). */
  setWalk(phase: number, amount: number): void {
    const s = Math.sin(phase) * 0.75 * amount;
    this.legL.rotation.x = s;
    this.legR.rotation.x = -s;
    // knees bend on the back-swing
    this.kneeL.rotation.x = Math.max(0, -Math.sin(phase - 0.6)) * 0.9 * amount;
    this.kneeR.rotation.x = Math.max(0, Math.sin(phase - 0.6)) * 0.9 * amount;
    this.armL.rotation.x = -s * 0.7;
    this.armR.rotation.x = s * 0.7;
    this.elbowL.rotation.x = -0.25 - 0.25 * amount;
    this.elbowR.rotation.x = -0.25 - 0.25 * amount;
    // slight bob
    this.body.position.y = Math.abs(Math.sin(phase)) * 0.03 * amount;
    this.body.rotation.y = Math.sin(phase) * 0.035 * amount;
    this.body.rotation.z = Math.sin(phase + 1) * 0.025 * amount;
    this.chest.rotation.y = Math.sin(phase + Math.PI) * 0.045 * amount;
    this.head.rotation.z = Math.sin(phase + 0.5) * 0.018 * amount;
  }

  /**
   * Work / rest poses for town NPCs (call instead of setWalk). `t` = seconds since the activity started.
   * Activities match worldTownLife.ts: hammer, hoe, sit, serve, sell, pray, guard, train, tend, idle.
   */
  pose(activity: string, t: number): void {
    this.setWalk(0, 0);
    this.body.position.y = 0;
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
        this.body.rotation.x = 0.12 + (c > 0.55 && c < 0.7 ? 0.08 : 0);
        break;
      }
      case 'hoe': {
        const c = Math.sin(t * 2.4);
        this.body.rotation.x = 0.45 + c * 0.12;
        this.armL.rotation.x = this.armR.rotation.x = -1.1 - c * 0.7;
        this.elbowL.rotation.x = this.elbowR.rotation.x = -0.3;
        this.legL.rotation.x = 0.25;
        this.legR.rotation.x = -0.15;
        this.kneeL.rotation.x = 0.3;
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
        this.body.rotation.x = 0.1 + Math.max(0, Math.sin(t * 1.5)) * 0.15;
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
        this.armL.rotation.z = -0.35;
        this.armR.rotation.z = 0.35;
        this.body.rotation.x = 0.18 + breathe;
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
        break;
      }
      case 'tend': {
        const c = Math.sin(t * 1.3);
        this.body.rotation.x = 0.35 + c * 0.1;
        this.armR.rotation.x = -0.9 - c * 0.4;
        this.armL.rotation.x = -0.5;
        this.kneeL.rotation.x = this.kneeR.rotation.x = 0.35;
        this.legL.rotation.x = this.legR.rotation.x = -0.25;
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
    this.armL.rotation.z = this.armR.rotation.z = 0;
    this.legL.rotation.z = this.legR.rotation.z = 0;
    this.kneeL.rotation.x = this.kneeR.rotation.x = 0;
    this.body.position.y = 0;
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
