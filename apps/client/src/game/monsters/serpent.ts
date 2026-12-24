/** Legless bodies: a chain of bones on the ground that coils up at rest and follows the head's track on the move. */
import { cyclesPerPhase } from './biped';
import { beatWings } from './beasts';
import type { CreatureMood } from './creatures';
import type { MonsterPose } from './pose';
import { smooth, type Rig } from './Rig';

const { sin, cos, min, max, PI } = Math;

const H = 1.2;
const JOINTS = 16;
/** Length of one bone and of one bend of the track, metres. */
const LINK = 0.26;
const WAVE = 2.3;
const SWING = 0.72;
const perPhase = cyclesPerPhase(H, WAVE);
/** Direction of each link in the resting coil, radians from straight back: once round to the left, tail tip out to the right. */
const COIL = Array.from({ length: JOINTS }, (_, i) => ((i === 0 ? 55 : i < 10 ? 90 - 33 * (i - 1) : 90 - 33 * 8 + 40 * (i - 9)) * PI) / 180);

/** Rears up over its coils; petrifies with a stare and a spread frill, or draws back and strikes. */
export function poseBasilisk(rig: Rig, p: MonsterPose, mood: CreatureMood): void {
  const t = p.now + mood.seed;
  const u = min(1, p.time / max(0.01, p.duration));
  let [wind, strike, recoil, fall, dash, hide] = [0, 0, 0, 0, 0, 0];
  if (p.state === 'windup') wind = smooth(0, 0.8, u);
  else if (p.state === 'recover') {
    strike = smooth(0, 0.13, u) * (1 - smooth(0.4, 1, u));
    wind = 1 - smooth(0, 0.12, u);
  } else if (p.state === 'dash') dash = smooth(0, 0.15, u);
  else if (p.state === 'flinch') recoil = sin(PI * u);
  else if (p.state === 'knockdown') fall = smooth(0, 0.3, p.time) * (1 - smooth(p.duration - 0.5, p.duration, p.time));
  else if (p.state === 'dead') fall = smooth(0, 0.55, p.time);
  else if (p.state === 'hidden') hide = 1;
  const up = 1 - fall;
  const w = mood.walk;
  const calm = (1 - w) * (1 - wind) * (1 - strike) * up * (1 - hide);
  const gaze = p.skill === 'anh_mat_hoa_da' ? 1 : 0;
  const bite = 1 - gaze;

  // the body passes where the head has been
  const beat = p.phase * perPhase * 2 * PI;
  const k = (2 * PI) / WAVE;
  const track = (i: number): number => SWING * sin(beat - k * LINK * i);
  rig.move('base', w * (-SWING / k) * cos(beat), 0, 0.42 - 0.2 * w);
  let before = 0;
  for (let i = 0; i < JOINTS; i++) {
    const squeeze = 0.035 * sin(t * 0.8 - i * 0.5) * (1 - w) * up;
    const heading = COIL[i] * (1 - w) + track(i) * w + squeeze;
    rig.turn(`seg${i}`, 0, heading - before, 0);
    before = heading;
  }

  // raised front, an S that opens when it strikes
  const sway = 0.09 * sin(t * 0.9) * calm;
  const breath = 0.03 * sin(t * 1.7) * up;
  const low = 0.55 * hide + 0.3 * dash + 0.1 * w;
  const lunge = strike * (bite + 0.25 * gaze);
  const back = wind * (bite + 0.4 * gaze) + 0.7 * recoil;
  rig.turn('neck0', -0.12 * back + 0.3 * lunge + low * 0.5 + 0.12 * fall, 0.55 * w * track(0) + sway, 0);
  rig.turn('neck1', -0.3 * back + 0.62 * lunge + low * 0.6 + 0.95 * fall + breath, sway - 0.35 * w * track(0), 0.5 * fall);
  rig.turn('neck2', -0.12 * back + 0.25 * lunge + low * 0.1 + 0.5 * fall, sway * 0.8 - 0.25 * w * track(0) + 0.12 * recoil, 0.25 * fall);
  rig.turn('neck3', 0.3 * back - 0.45 * lunge - low * 0.5 + 0.1 * fall - breath, -sway * 0.8 - 0.2 * w * track(0), 0.2 * fall);
  rig.turn('head', 0.22 * back - 0.5 * lunge - low * 0.7 - 0.3 * fall + 0.05 * sin(t * 1.3) * calm, -sway * 1.6 + 0.16 * sin(t * 0.55) * calm - 0.2 * w * track(0), 0.1 * sin(t * 0.7) * calm + 0.4 * fall);
  rig.turn('jaw', 0.16 + 0.05 * sin(t * 2.2) * calm + 0.65 * wind * bite + 0.25 * lunge + 0.3 * gaze * (wind + strike) + 0.3 * recoil + 0.15 * fall);
  const flick = max(0, sin(t * 2.7)) ** 6 * up;
  rig.scale('tongue', 1, 1, 0.35 + 0.65 * max(flick, wind, 0.6 * fall));
  // frill folded back at ease, thrown open in anger
  const open = max(wind, strike, recoil * 0.7) * up;
  for (const [s, side] of [['L', 1], ['R', -1]] as const) rig.turn(`frill${s}`, 0, side * (0.4 - 0.75 * open + 0.06 * sin(t * 1.7) + 0.25 * fall + 0.25 * w), 0);
  beatWings(rig, { t, wind, strike, recoil, rear: 0, fall, walk: w });
  mood.glow = (0.75 + 0.12 * sin(t * 2.6) + gaze * (1.6 * wind + 2.4 * strike) + 0.4 * wind) * (1 - 0.85 * fall);
}
