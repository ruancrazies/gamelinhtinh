import type { CreatureMood } from './creatures';
import type { MonsterPose } from './pose';
import { smooth, stepCycle, type Limb, type Rig } from './Rig';

interface Leg extends Limb {
  readonly front: boolean;
  /** Offset in the step cycle: a bounding run, hind legs pushing together. */
  readonly beat: number;
}
const LEGS: readonly Leg[] = [
  { upper: 'armL', lower: 'forearmL', end: 'handL', front: true, beat: 0 },
  { upper: 'armR', lower: 'forearmR', end: 'handR', front: true, beat: 0.16 },
  { upper: 'thighL', lower: 'shinL', end: 'footL', front: false, beat: 0.55 },
  { upper: 'thighR', lower: 'shinR', end: 'footR', front: false, beat: 0.68 },
];
const step = { z: 0, y: 0 };
const { sin, cos, min, max, PI } = Math;

/** Scurries low with a flexing back, rears up before a bite, topples on its side when beaten. */
export function poseGiantRat(rig: Rig, p: MonsterPose, mood: CreatureMood): void {
  const t = p.now + mood.seed;
  const w = mood.walk;
  const u = min(1, p.time / max(0.01, p.duration));
  const cycle = (p.phase * 1.7) / (2 * PI);
  const beat = cycle * 2 * PI;

  let rear = 0; // 0..1 up on the hind legs
  let lunge = 0;
  let jaw = 0.03 + 0.03 * sin(t * 2.3);
  let recoil = 0;
  let fall = 0; // 0..1 lying on the side
  if (p.state === 'windup') {
    rear = smooth(0, 0.75, u);
    jaw = 0.5 * smooth(0.25, 0.9, u);
  } else if (p.state === 'recover') {
    lunge = smooth(0, 0.12, u) * (1 - smooth(0.3, 0.95, u));
    rear = 1 - smooth(0, 0.14, u);
    jaw = 0.5 * (1 - smooth(0.06, 0.16, u));
  } else if (p.state === 'dash') {
    jaw = 0.45;
  } else if (p.state === 'flinch') {
    recoil = sin(PI * u);
    jaw = 0.4 * recoil;
  } else if (p.state === 'knockdown') {
    fall = smooth(0, 0.2, p.time) * (1 - smooth(p.duration - 0.45, p.duration, p.time));
    jaw = 0.25 * fall;
  } else if (p.state === 'dead') {
    fall = smooth(0, 0.3, p.time);
    jaw = 0.3 * fall;
  }
  const calm = (1 - w) * (1 - rear) * (1 - fall);
  const kick = p.state === 'knockdown' ? fall * sin(t * 17) : 0;

  // whole body: falls onto its side
  rig.move('root', 0, 0.13 * fall + 0.06 * sin(PI * fall), 0);
  rig.turn('root', 0, 0, 1.45 * fall);
  const crouch = -0.035 * w - 0.045 * rear * (1 - lunge) - 0.02 * recoil;
  rig.move('hips', 0, crouch + 0.02 * w * sin(beat * 2 + 0.6), 0.05 * lunge - 0.05 * rear - 0.05 * recoil);
  const flex = w * 0.13 * sin(beat + 0.4);
  rig.turn('hips', -0.42 * rear + 0.1 * lunge - 0.12 * recoil + flex, 0, 0);
  rig.turn('spine', -0.22 * rear + 0.06 * lunge - flex * 1.5, 0, 0);
  rig.turn('chest', -0.12 * rear + flex * 0.6, 0.12 * recoil, 0);
  rig.scale('spine', 1 + 0.018 * sin(t * 3.4) * calm);
  // the head stays on its target, sniffs about at rest
  const look = calm * (0.28 * sin(t * 0.55) + 0.1 * sin(t * 1.7));
  rig.turn('neck', 0.34 * rear - 0.12 * lunge + 0.08 * w + 0.2 * recoil + 0.2 * fall, look * 0.5 - 0.35 * recoil, 0);
  rig.move('neck', 0, 0, 0.05 * lunge);
  rig.turn('head', 0.22 * rear - 0.1 * lunge + calm * (0.06 * sin(t * 1.1) + 0.035 * sin(t * 11) * smooth(0.2, 0.7, sin(t * 0.9))) - flex, look * 0.5, 0);
  rig.turn('jaw', jaw);
  const twitch = calm * smooth(0.93, 1, sin(t * 1.3)) * sin(t * 40) * 0.25;
  rig.turn('earL', -0.35 * (rear + recoil + w * 0.6), 0, twitch);
  rig.turn('earR', -0.35 * (rear + recoil + w * 0.6), 0, -twitch * 0.6);
  for (let i = 0; i < 6; i++) {
    const sway = (0.1 + 0.03 * i) * sin(t * (1.6 + 3.5 * w) - i * 0.75) * (1 - fall);
    // held up behind when the body tips back, so it never dips into the ground
    const lift = i === 0 ? 0.62 * rear + 0.12 * recoil : i === 1 ? 0.2 * rear : 0;
    rig.turn(`tail${i}`, lift + (i < 3 ? 0.13 * w : -0.05 * w), sway, 0);
  }
  rig.update();

  for (const l of LEGS) {
    const rest = rig.rest(l.end);
    stepCycle(cycle + l.beat, 0.46, step);
    let x = rest.x;
    let y = rest.y + step.y * 0.085 * w;
    let z = rest.z + step.z * 0.32 * w + (l.front ? 0.02 : 0.04) * w;
    let pitch = step.y * 0.7 * w;
    if (l.front) {
      // paws lift with the chest, claws forward, then slap down
      y += 0.27 * rear;
      z += 0.03 * rear + 0.07 * lunge;
      x *= 1 - 0.25 * rear;
      pitch += 0.7 * rear;
    }
    if (fall > 0) {
      const s = Math.sign(rest.x);
      x += (rest.x * 0.55 - x) * fall;
      y += (rest.y + 0.07 + 0.05 * kick * s - y) * fall;
      z += (rest.z + (l.front ? 0.06 : -0.02) + 0.06 * kick * cos(t * 13 + rest.z * 9) - z) * fall;
      pitch += 0.6 * fall;
    }
    rig.limb(l, x, y, z, pitch);
  }
}
