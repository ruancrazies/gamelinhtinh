import type { AttackDef } from '@shared/combat';
import { Humanoid, legSwing } from './Humanoid';

export type HumanoidAction = 'idle' | 'walk' | 'run' | 'dodge' | 'attack' | 'windup' | 'cast' | 'flinch' | 'stagger' | 'death' | 'rise' | 'air' | 'swim';

export interface HumanoidAnimationState {
  dt: number; time: number; speed: number; moving: boolean; grounded: boolean;
  action: HumanoidAction; actionTime: number; actionDuration: number; attack?: AttackDef;
  attackIndex?: number; castProgress?: number; hitX?: number; hitZ?: number;
}

const WAIST = 0.92;
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const smooth = (x: number) => { x = clamp01(x); return x * x * (3 - 2 * x); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Stateless pose synthesis with a short exponential transition to hide mode changes. */
export class HumanoidAnimator {
  private blend = 1;
  private lastAction: HumanoidAction = 'idle';
  private phase = 0;

  constructor(private readonly humanoid: Humanoid, private readonly lod = 1) {}

  update(s: HumanoidAnimationState): void {
    const h = this.humanoid;
    const dt = Math.min(0.05, Math.max(0, s.dt));
    if (s.action !== this.lastAction) { this.lastAction = s.action; this.blend = 0; }
    this.blend = Math.min(1, this.blend + dt / 0.12);
    const b = smooth(this.blend);
    const stride = s.speed > 0.01 ? Math.min(1.65, s.speed / 4.2) : 0;
    const rate = 2.15 + s.speed * 2.05;
    this.phase += dt * rate;
    const swing = s.speed > 0.01 ? h.swingFor(rate / s.speed) : 0;
    const p = this.phase;
    const bob = Math.abs(Math.sin(p)) * 0.025 * stride + Math.abs(Math.sin(p * 2)) * 0.018 * stride;
    let bodyX = mix(h.body.rotation.x, 0.08 * stride, b);
    let bodyY = mix(h.body.rotation.y, Math.sin(p) * 0.035 * stride, b);
    let bodyZ = mix(h.body.rotation.z, Math.sin(p + 1) * 0.025 * stride, b);
    let legL = legSwing(p) * swing, legR = -legL;
    let kneeL = Humanoid.kneeBend(p, swing), kneeR = Humanoid.kneeBend(p + Math.PI, swing);
    let armL = -legL * 0.72, armR = -legR * 0.72, elbowL = -0.2 - 0.22 * stride, elbowR = elbowL;
    let headX = Math.sin(s.time * 0.7) * 0.035, headY = Math.sin(s.time * 0.43) * 0.11;
    let y = bob + Math.sin(s.time * 2.1) * 0.006, z = 0;
    let down = 0;

    if (!s.grounded && s.action !== 'dodge' && s.action !== 'swim') { bodyX = -0.18; legL = legR = -0.25; kneeL = kneeR = 0.55; armL = armR = -0.8; }
    if (s.action === 'attack' && s.attack) {
      const u = clamp01(s.actionTime / s.attack.duration);
      const hit = s.attack.hitTime / s.attack.duration;
      const pre = smooth(u / Math.max(0.01, hit));
      const post = smooth((u - hit) / Math.max(0.01, 1 - hit));
      const sign = (s.attackIndex ?? 0) === 1 ? -1 : 1;
      bodyX = mix(-0.22 * pre, 0.13 * (1 - post), post);
      bodyY = sign * 0.22 * Math.sin(Math.PI * u);
      armR = mix(-1.65, 0.25, smooth(u / Math.max(0.05, hit + 0.14)));
      elbowR = mix(-1.15, -0.3, post);
      armL = -0.75 + 0.15 * Math.sin(u * Math.PI);
      elbowL = -0.85;
      legL += -0.15 * pre; legR += 0.18 * pre;
    } else if (s.action === 'windup') {
      // raises the weapon to where the blow of 'attack' starts
      const u = smooth(s.actionTime / Math.max(0.001, s.actionDuration * 0.7));
      armR = mix(armR, -1.65, u); elbowR = mix(elbowR, -1.15, u);
      armL = mix(armL, -0.75, u); elbowL = mix(elbowL, -0.85, u);
      bodyX = -0.12 * u; legL -= 0.15 * u; legR += 0.18 * u;
    } else if (s.action === 'cast') {
      const pulse = Math.sin(s.time * 22) * 0.035 * clamp01(s.castProgress ?? 0.4);
      armL = -0.85 + pulse; armR = -0.95 - pulse; elbowL = elbowR = -0.65;
      bodyX = 0.08 + pulse; headX = -0.08;
    } else if (s.action === 'dodge') {
      const u = clamp01(s.actionTime / Math.max(0.001, s.actionDuration));
      const tuck = Math.sin(Math.PI * u);
      bodyX = mix(0, Math.PI * 2, smooth(u)); bodyZ = 0.08 * Math.sin(Math.PI * 2 * u);
      legL = -1.75 * tuck; legR = -1.9 * tuck; kneeL = 1.9 * tuck; kneeR = 2.0 * tuck;
      armL = -1.2; armR = -1.25; elbowL = elbowR = -1.1;
      // rolls about the waist, low while the body lies flat, high enough for the head while upside down
      y = WAIST * (1 - Math.cos(bodyX)) - 0.45 * Math.sin(bodyX) ** 2; z = -WAIST * Math.sin(bodyX);
    } else if (s.action === 'flinch' || s.action === 'stagger') {
      const u = clamp01(s.actionTime / Math.max(0.001, s.actionDuration));
      const w = Math.sin(Math.PI * u);
      bodyX = 0.35 * w; bodyZ = (s.hitX ?? 1) * 0.22 * w; armL = -0.9 * w; armR = -1.1 * w;
    } else if (s.action === 'death' || s.action === 'rise') {
      const u = s.action === 'death' ? clamp01(s.actionTime / s.actionDuration) : 1 - clamp01(s.actionTime / s.actionDuration);
      const fall = smooth(u);
      down = fall;
      bodyX = -1.35 * fall; bodyZ = (s.hitX ?? 0.3) * 0.12 * fall;
      kneeL = kneeR = 0.72 * fall; legL = legR = -0.42 * fall; armL = armR = -0.55 * fall;
    }

    else if (s.action === 'swim') {
      const kick = Math.sin(s.time * (s.moving ? 7 : 3.4));
      const pull = 0.5 + 0.5 * Math.sin(s.time * (s.moving ? 3.2 : 2.2));
      bodyX = s.moving ? 1.35 : 0.12;
      y = s.moving ? 0.85 : 0;
      legL = 0.28 * kick; legR = -legL; kneeL = 0.25 + 0.2 * kick; kneeR = 0.25 - 0.2 * kick;
      armL = armR = s.moving ? -2.9 + 1.9 * pull : -0.9 + 0.3 * pull; elbowL = elbowR = -0.3 - 0.6 * pull;
      headX = s.moving ? -0.7 : 0;
    }

    h.body.position.z = z;
    h.body.rotation.set(bodyX, bodyY, bodyZ);
    h.legL.rotation.x = legL; h.legR.rotation.x = legR;
    h.kneeL.rotation.x = kneeL; h.kneeR.rotation.x = kneeR;
    h.armL.rotation.x = armL; h.armR.rotation.x = armR;
    h.elbowL.rotation.x = elbowL; h.elbowR.rotation.x = elbowR;
    h.lowerTool(down);
    const planted = s.grounded && s.action !== 'dodge' && s.action !== 'swim' && s.action !== 'death' && s.action !== 'rise';
    h.body.position.y = planted ? y + h.stance(bodyX) : y;
    h.drape();
    h.chest.rotation.y = Math.sin(p) * 0.035 * stride;
    h.head.rotation.set(headX, headY, Math.sin(p + 0.5) * 0.018 * stride);
    if (this.lod < 1) { h.head.rotation.x = 0; h.head.rotation.y = 0; }
  }
}
