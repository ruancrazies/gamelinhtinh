/** The two great dragons: Tiamat walks on four legs under her wings, Mengzhang swims through the air. */
import * as THREE from 'three';
import { burn } from './beasts';
import { cyclesPerPhase } from './biped';
import type { CreatureMood } from './creatures';
import type { MonsterPose } from './pose';
import { quadruped } from './quadruped';
import { smooth, type Rig } from './Rig';

const { sin, cos, min, max, PI } = Math;

/** Heavy, slow steps; wings half folded at rest, thrown wide before every blow, beating when she rears. */
export const poseTiamat = quadruped(40, {
  reach: 34, duty: 0.62, lift: 2.6, gait: 'walk', crouch: [0, 0.015], basic: 'claw', lying: 5.4, stoop: 0.12, jawOpen: 0.1,
  extra: (rig, f, mood) => {
    const up = 1 - f.fall;
    burn(rig, f, 0, ['spit']);
    const act = max(f.wind, f.strike);
    // the long neck draws back into an S and whips forwards
    const sway = sin(f.t * 0.45);
    const reach = f.move === 'howl' ? -0.35 * act : -0.22 * f.wind + 0.3 * f.strike;
    rig.turn('neck1', reach + 0.03 * sin(f.t * 0.9) * f.calm + 0.3 * f.rear + 0.2 * f.fall, 0.16 * sway * f.calm, 0);
    rig.turn('neck2', -0.6 * reach + 0.25 * f.rear + 0.03 * sin(f.t * 0.9 + 1) * f.calm, 0.14 * sway * f.calm, 0);
    for (let i = 0; i < 8; i++) {
      const s = sin(f.t * 0.7 - i * 0.55);
      rig.turn(`tail${i}`, (0.012 * sin(f.t * 0.5 - i * 0.4) + (i < 3 ? 0.05 : 0.03) * act) * up + (i ? 0 : 0.6 * f.rear) - (i ? 0 : 0.05 * f.fall), (0.05 + 0.03 * f.walk + 0.05 * act) * s * up, 0);
    }
    const open = max(act, 0.8 * f.recoil, f.rear) * up;
    // tucked away before the ground comes up
    const tuck = Math.min(1, f.fall * 3);
    const beat = up * sin(f.t * (1.1 + 4.2 * open)) * (0.05 + 0.2 * open);
    for (const [s, side] of [['L', 1], ['R', -1]] as const) {
      const fold = (1 - open) * (0.52 + 0.05 * f.walk);
      rig.turn(`wing${s}`, 0.12 * open, side * (fold * (1 - tuck) + 0.75 * tuck), side * (beat + 0.16 * open + 0.03 * sin(f.t * 0.9) + (side > 0 ? 0.35 : 0.75) * tuck));
      rig.turn(`wingtip${s}`, 0, side * (0.62 * (1 - open) * (1 - tuck) + 0.85 * tuck), side * (beat * 0.9 - 0.25 * (1 - open) * up + 0.22 * open + (side > 0 ? 0.05 : 0.45) * tuck));
      rig.turn(`fin${s}`, 0, side * (0.25 - 0.6 * open + 0.05 * sin(f.t * 1.4)), 0);
    }
    mood.glow = (0.75 + 0.2 * sin(f.t * 1.3) + 1.3 * act) * (1 - 0.85 * f.fall);
  },
});

// ------------------------------------------------------------------------------------------------ Mengzhang

/** Metres between the ground and the lowest coil. */
export const MENGZHANG_HOVER = 7;
const M = 40;
const JOINTS = 20;
const LINK = 0.17 * M;
const NECK = 4;
/** One bend of the swimming body, metres. */
const WAVE = 1.75 * M;
const perPhase = cyclesPerPhase(M, WAVE);
const K = (2 * PI) / WAVE;
const [_from, _to, _rel] = [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion()];
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');

/** Rests in the air in a rising coil; swims in long bends when it moves; spins the coil tight or whips straight to strike. */
export function poseMengzhang(rig: Rig, p: MonsterPose, mood: CreatureMood): void {
  const t = p.now + mood.seed;
  const u = min(1, p.time / max(0.01, p.duration));
  let [wind, strike, recoil, fall, dash, hide] = [0, 0, 0, 0, 0, 0];
  if (p.state === 'windup') wind = smooth(0, 0.8, u);
  else if (p.state === 'recover') {
    strike = smooth(0, 0.15, u) * (1 - smooth(0.4, 1, u));
    wind = 1 - smooth(0, 0.15, u);
  } else if (p.state === 'dash') dash = smooth(0, 0.15, u);
  else if (p.state === 'flinch') recoil = sin(PI * u);
  else if (p.state === 'knockdown') fall = smooth(0, 0.45, p.time) * (1 - smooth(p.duration - 0.5, p.duration, p.time));
  else if (p.state === 'dead') fall = smooth(0, 1.1, p.time);
  else if (p.state === 'hidden') hide = 1;
  const up = 1 - fall;
  const w = max(mood.walk, dash);
  const calm = (1 - w) * (1 - wind) * (1 - strike) * up;
  const roar = p.skill === 'gam_bao' ? 1 : 0;
  const whirl = p.skill === 'loc_xoay' ? 1 : 0;
  const squeeze = p.skill === 'quan_siet' ? 1 : 0;
  const act = max(wind, strike);

  // the body goes where the head has been; at rest it hangs in a coil that slowly breathes
  const beat = p.phase * perPhase * 2 * PI;
  const swimY = (i: number): number => 0.62 * sin(beat - K * LINK * i);
  const swimX = (i: number): number => 0.3 * cos(beat - K * LINK * i);
  const float = 0.022 * M * sin(t * 0.8) * up;
  const spin = whirl * (3.5 * wind * u + 6 * strike * u);
  const rest = 0.66 * M + 0.05 * M * wind * roar - 0.1 * M * strike * (1 - whirl) - 0.18 * M * hide;
  const lying = 0.09 * M;
  rig.move('base', (0.17 * M * (1 - w) - (0.62 / K) * cos(beat) * w) * up, (rest * (1 - w) + 0.5 * M * w + (0.3 / K) * sin(beat) * w + float) * up + lying * fall - rig.rest('base').y, (0.22 * M * (1 - w) + 0.5 * M * w + 0.16 * M * strike * (1 - whirl)) * up);
  rig.turn('root', 0, spin, 0);
  _from.identity();
  const tight = 1 + 0.25 * wind * (1 - roar) + 0.3 * squeeze * strike - 0.12 * roar * strike;
  for (let i = 0; i < JOINTS; i++) {
    const turn = i < 2 ? 0.25 + i * 0.3 : 0.55 + 0.49 * (i - 1);
    const heading = (turn * tight + 0.09 * sin(t * 0.7 - i * 0.45)) * (1 - w) * up + swimY(i) * w * up + fall * (0.5 + 0.5 * i - 0.012 * i * i);
    // falls away behind the shoulders, then winds down in even turns, the tail lifting again
    const slope = i < 2 ? 0.34 : i < 15 ? 0.13 : -0.1 - 0.12 * (i - 15);
    const dip = (slope + 0.07 * sin(t * 0.6 - i * 0.6)) * (1 - w) * up + swimX(i) * w * up + (i > 0 && i < 4 ? 0.012 : 0) * fall;
    _euler.set(-dip, heading, 0);
    _to.setFromEuler(_euler);
    rig.orient(`seg${i}`, _rel.copy(_from).invert().multiply(_to));
    _from.copy(_to);
  }

  // neck: a raised S that stretches out to swim and to strike
  const lunge = strike * (1 - 0.7 * roar) * (1 - whirl);
  const back = wind * (1 - whirl) + 0.7 * recoil;
  const lift = [-0.75, -0.6, 0.1, 0.55];
  const sway = 0.12 * sin(t * 0.6) * calm;
  for (let i = 0; i < NECK; i++) {
    const s = lift[i] * (1 - 0.92 * w) * (1 - 0.75 * lunge) * up * (1 - 0.5 * hide);
    rig.turn(`neck${i}`, s + back * [-0.25, -0.3, 0.05, 0.2][i] - 0.12 * roar * strike + 0.04 * sin(t * 0.9 - i) * calm + 0.1 * fall * (i < 2 ? 1 : -1), sway + (0.28 * w * swimY(-i - 1)) * up - 0.12 * recoil, 0.12 * fall);
  }
  rig.turn('head', (0.66 * (1 - w) * (1 - 0.8 * lunge)) * up + 0.1 * back - 0.75 * roar * act + 0.05 * sin(t * 1.1) * calm, 1.4 * sway + 0.14 * sin(t * 0.37) * calm - 0.35 * w * swimY(-4) * up, 0.05 * sin(t * 0.5) * calm + 0.35 * fall);
  rig.turn('jaw', 0.08 + 0.04 * sin(t * 1.6) * calm + 0.5 * wind + 0.45 * strike + 0.3 * recoil + 0.2 * fall + 0.2 * dash);
  for (const [s, side] of [['L', 1], ['R', -1]] as const) {
    rig.turn(`mane${s}`, 0.05 * sin(t * 2.1), side * (0.1 * sin(t * 1.7) - 0.45 * act + 0.12 * w), 0);
    for (let i = 0; i < 3; i++) rig.turn(`whisk${i}${s}`, 0.12 * sin(t * 1.3 - i * 0.8 + side), side * (0.16 * sin(t * 1.1 - i * 0.9) - 0.25 * act * (i ? 0.4 : 1) + 0.1 * w), 0);
    for (const [tag, lag] of [['', 0], ['b', 1.4]] as const) {
      // legs trail in flight, paddle at rest, reach out to seize
      const paddle = 0.16 * sin(t * 1.2 + lag + side * 0.7);
      const grab = tag ? 0.3 : 1;
      rig.turn(`arm${tag}${s}`, (0.55 * w + paddle * (1 - w) - 0.7 * act * grab * (1 - w)) * up + 0.5 * fall, 0, side * (0.1 * act - 0.12 * w + 0.35 * fall));
      rig.turn(`forearm${tag}${s}`, 0.45 * w * up + 0.4 * wind * grab - 0.3 * strike * grab + 0.5 * paddle, 0, 0);
      rig.turn(`hand${tag}${s}`, 0.5 * w * up + 0.4 * wind * grab, 0, 0);
    }
  }
  // the pearl floats before the throat and flares with its master
  rig.move('pearl', 0.012 * M * sin(t * 0.9), 0.012 * M * sin(t * 1.4) - 0.02 * M * wind, 0.05 * M * act);
  rig.scale('pearl', (1 + 0.06 * sin(t * 2.2) + 0.4 * wind + 0.25 * strike) * (1 - 0.6 * fall));
  mood.glow = (0.8 + 0.2 * sin(t * 1.5) + 1.5 * act) * (1 - 0.85 * fall);
}
