import type { CreatureMood } from './creatures';
import type { MonsterPose } from './pose';
import { smooth, type Rig } from './Rig';

const { sin, min, PI } = Math;

/** Metres between the ground and the sting. */
export const BEE_HOVER = 0.3;
const H = 0.4;

/** Hangs in the air on blurred wings, curls its abdomen forward to sting, drops when beaten. */
export function poseBee(rig: Rig, p: MonsterPose, mood: CreatureMood): void {
  const t = p.now + mood.seed;
  const w = mood.walk;
  const u = min(1, p.time / Math.max(0.01, p.duration));
  let [wind, strike, recoil, fall, dash, land] = [0, 0, 0, 0, 0, 0];
  if (p.state === 'windup') wind = smooth(0, 0.75, u);
  else if (p.state === 'recover') {
    strike = smooth(0, 0.16, u) * (1 - smooth(0.4, 1, u));
    wind = 1 - smooth(0, 0.14, u);
  } else if (p.state === 'dash') dash = smooth(0, 0.15, u);
  else if (p.state === 'flinch') recoil = sin(PI * u);
  else if (p.state === 'knockdown') fall = smooth(0, 0.28, p.time) * (1 - smooth(p.duration - 0.45, p.duration, p.time));
  else if (p.state === 'dead') fall = smooth(0, 0.4, p.time);
  else if (p.state === 'hidden') land = 1;
  const air = 1 - fall;
  const swarm = p.skill === 'cong_kich_bay' ? wind : 0;

  const bob = H * (0.09 * sin(t * 2.6) + 0.035 * sin(t * 5.3)) * air * (1 - land);
  // lies on its belly, tipped to one side
  rig.move('root', 0.1 * H * sin(t * 1.7) * air * (1 - land) + 0.02 * H * swarm * sin(t * 50), BEE_HOVER * air * (1 - 0.95 * land) + bob - 0.5 * H * fall, H * (0.35 * strike - 0.16 * wind - 0.2 * recoil));
  rig.turn('body', (0.22 * w + 0.5 * dash - 0.38 * wind + 0.12 * strike - 0.45 * recoil) * air + 0.12 * fall, 0.25 * recoil, 0.1 * sin(t * 1.7) * air + 0.4 * fall);
  rig.turn('head', (-0.18 * w - 0.35 * dash + 0.3 * wind) * air + 0.25 * fall, 0.18 * sin(t * 0.8) * (1 - w) * air, 0);
  // sting: abdomen swings under the body and forwards; trails behind at speed
  const curl = -(1.0 * wind * (1 - swarm) + 0.75 * strike) + 0.22 * w + 0.5 * dash + 0.04 * sin(t * 3.1);
  rig.turn('abdomen0', curl * 0.45 * air + 0.5 * fall, 0, 0);
  rig.turn('abdomen1', curl * 0.6 * air + 0.35 * fall, 0, 0);
  rig.turn('abdomen2', curl * 0.6 * air + 0.2 * fall, 0, 0);
  const chew = 0.12 * (1 + sin(t * 6)) + 0.5 * wind;
  for (const [s, side] of [['L', 1], ['R', -1]] as const) {
    rig.turn(`mandible${s}`, 0, 0, side * chew * air);
    rig.turn(`antenna${s}`, 0.15 * sin(t * 4 + side) - 0.3 * w + 0.4 * fall, side * 0.12 * sin(t * 3.1), 0);
    const beat = sin(t * 78) * 0.62 * air * (1 - land);
    const rest = 0.3 * fall + 0.5 * land;
    rig.turn(`wing0${s}`, 0, side * (0.7 * land + 0.5 * fall), side * (beat - rest));
    rig.turn(`wing1${s}`, 0, side * (0.5 * land + 0.4 * fall), side * (0.85 * sin(t * 78 - 0.5) * 0.62 * air * (1 - land) - rest * 0.8));
    for (let i = 0; i < 3; i++) {
      const sway = 0.09 * sin(t * 2.6 - 0.8 + i * 0.7 + side) * air;
      // legs trail at speed, reach out to grab when stinging, fold up when down
      rig.turn(`leg${i}${s}`, 0.3 * w + 0.5 * dash - (i === 0 ? 0.6 : 0.25) * (wind + strike) + sway, 0, side * (0.75 * fall + 0.15 * wind));
      rig.turn(`knee${i}${s}`, 0.25 * w + 0.4 * dash + sway - 0.3 * strike, 0, -side * 1.7 * fall);
      rig.turn(`ankle${i}${s}`, 0.2 * w + sway, 0, -side * 0.7 * fall);
    }
  }
  mood.glow = 0.8 + 0.25 * sin(t * 3) + 0.8 * wind;
}

/** Metres between the ground and the tip of the whirl. */
export const SPIRIT_HOVER = 0.09;

/** Drifts on its own whirlwind, leans into its flight; winds itself up to let a whirl go, comes apart when beaten. */
export function poseSpirit(rig: Rig, p: MonsterPose, mood: CreatureMood): void {
  const h = 0.6;
  const t = p.now + mood.seed;
  const w = mood.walk;
  const u = min(1, p.time / Math.max(0.01, p.duration));
  let [wind, strike, recoil, fall, dash, hide] = [0, 0, 0, 0, 0, 0];
  if (p.state === 'windup') wind = smooth(0, 0.8, u);
  else if (p.state === 'recover') {
    strike = smooth(0, 0.15, u) * (1 - smooth(0.4, 1, u));
    wind = 1 - smooth(0, 0.14, u);
  } else if (p.state === 'dash') dash = smooth(0, 0.15, u);
  else if (p.state === 'flinch') recoil = sin(PI * u);
  else if (p.state === 'knockdown') fall = smooth(0, 0.3, p.time) * (1 - smooth(p.duration - 0.5, p.duration, p.time));
  else if (p.state === 'dead') fall = smooth(0, 0.7, p.time);
  else if (p.state === 'hidden') hide = 1;
  const up = 1 - fall;
  rig.move('root', 0.03 * h * sin(t * 1.3) * up, SPIRIT_HOVER * up + h * (0.05 * sin(t * 2.1) * up + 0.1 * wind - 0.06 * strike) * (1 - hide), h * (0.22 * strike - 0.1 * wind - 0.18 * recoil));
  const lean = (0.32 * w + 0.6 * dash - 0.18 * wind + 0.3 * strike - 0.4 * recoil) * up;
  rig.turn('hips', lean + 0.55 * fall, 0.08 * sin(t * 1.1) * up, 0.05 * sin(t * 1.6) * up);
  rig.move('hips', 0, -0.62 * h * 0.5 * fall, 0);
  rig.scale('hips', 1 - 0.25 * fall);
  rig.turn('chest', 0.1 * lean + 0.35 * fall, 0.12 * sin(t * 1.1 + 0.6) * up - 0.35 * wind + 0.4 * strike, 0);
  rig.turn('head', -0.8 * lean + 0.5 * fall, 0.2 * sin(t * 0.7) * (1 - w) * up + 0.25 * wind - 0.25 * strike, 0.05 * sin(t * 1.4));
  for (let i = 0; i < 3; i++) rig.turn(`hair${i}`, 0.12 * sin(t * 4.2 + i * 1.9) - 0.35 * w - 0.4 * dash, 0.16 * sin(t * 3.3 + i * 2.2), 0.12 * sin(t * 5 + i));
  // the tail trails behind and coils up as it falls
  for (let i = 0; i < 4; i++) rig.turn(`tail${i}`, (i === 0 ? 0.35 : 0.22) * (w + dash) * up - 0.25 * wind + 0.7 * fall, 0, 0.16 * sin(t * 3.4 - i * 0.9) * up);
  const spin = t * 5 + 9 * wind * u + 14 * strike * u;
  const wide = 1 + 0.45 * wind + 0.9 * strike - 0.75 * fall;
  rig.turn('swirl0', 0, spin, 0);
  rig.turn('swirl1', 0, -spin * 1.25, 0);
  rig.scale('swirl0', wide, 1, wide);
  rig.scale('swirl1', wide, 1, wide);
  rig.turn('orbit', 0.12 * sin(t), spin * 0.35, 0);
  rig.scale('orbit', 1 + 0.3 * wind + 0.35 * strike, up + 0.05 * fall, 1 + 0.3 * wind + 0.35 * strike);
  for (const [s, side] of [['L', 1], ['R', -1]] as const) {
    rig.turn(`arm${s}`, 0.35 * w + 0.7 * dash - 0.5 * wind - 1.45 * strike - 0.5 * recoil, 0, side * (0.12 + 0.06 * sin(t * 2.1 + side) + 0.95 * wind - 0.1 * strike) * up);
    rig.turn(`forearm${s}`, -0.2 - 0.9 * wind - 0.1 * strike + 0.08 * sin(t * 2.4 + side), 0, 0);
    rig.turn(`hand${s}`, -0.5 * strike + 0.1 * sin(t * 2.8 + side), 0, 0);
  }
  mood.glow = (0.85 + 0.2 * sin(t * 2.4) + 1.0 * wind + 0.8 * strike) * (1 - 0.8 * fall);
}
