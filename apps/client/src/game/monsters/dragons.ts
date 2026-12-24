/** The two great dragons: Tiamat hangs in the air on her wings, Mengzhang swims through it. */
import * as THREE from 'three';
import { cyclesPerPhase } from './biped';
import type { CreatureMood } from './creatures';
import type { MonsterPose } from './pose';
import { smooth, type Rig } from './Rig';

const { sin, cos, min, max, PI } = Math;

/** How far along each kind of motion the dragon is this frame, all 0..1. */
function progress(p: MonsterPose): { u: number; wind: number; strike: number; recoil: number; fall: number; dash: number; hide: number } {
  const u = min(1, p.time / max(0.01, p.duration));
  const f = { u, wind: 0, strike: 0, recoil: 0, fall: 0, dash: 0, hide: 0 };
  if (p.state === 'windup') f.wind = smooth(0, 0.8, u);
  else if (p.state === 'recover') {
    f.strike = smooth(0, 0.15, u) * (1 - smooth(0.4, 1, u));
    f.wind = 1 - smooth(0, 0.15, u);
  } else if (p.state === 'dash') f.dash = smooth(0, 0.15, u);
  else if (p.state === 'flinch') f.recoil = sin(PI * u);
  else if (p.state === 'knockdown') f.fall = smooth(0, 0.45, p.time) * (1 - smooth(p.duration - 0.5, p.duration, p.time));
  else if (p.state === 'dead') f.fall = smooth(0, 1.1, p.time);
  else if (p.state === 'hidden') f.hide = 1;
  return f;
}

// ------------------------------------------------------------------------------------------------ Tiamat

/** Metres between the ground and her toes. */
export const TIAMAT_HOVER = 5;
/** Toes to horns, metres. */
const T = 36;
type TiamatMove = 'claw' | 'breath' | 'howl' | 'slam';
const TIAMAT_MOVES: Readonly<Record<string, TiamatMove>> = { hoi_tho_lua: 'breath', dong_bang: 'breath', tu_linh_trieu: 'howl', song_than: 'slam' };
/** Wing beats, radians per second. */
const BEAT = 2.5;

/** Hovers upright on slow, rippling wing beats; leans into her flight; crashes flat on her belly with her wings spread. */
export function poseTiamat(rig: Rig, p: MonsterPose, mood: CreatureMood): void {
  const t = p.now + mood.seed;
  const { wind, strike, recoil, fall, dash, hide } = progress(p);
  const up = 1 - fall;
  const w = max(mood.walk, dash) * up;
  const act = max(wind, strike);
  const calm = (1 - w) * (1 - act) * (1 - hide) * up;
  const move = (p.skill && TIAMAT_MOVES[p.skill]) || 'claw';
  const [claw, breath, howl, slam] = (['claw', 'breath', 'howl', 'slam'] as const).map((m) => (m === move ? 1 : 0));

  // the down stroke is quicker than the up stroke, and lifts her
  const beat = (lag: number): number => sin(t * BEAT - lag + 0.4 * sin(t * BEAT - lag));
  const power = (0.27 + 0.07 * w) * up * (1 - 0.75 * act) * (1 - 0.6 * hide);
  const lean = 0.42 * w + 0.4 * dash - 0.16 * wind * (1 - breath) + strike * (0.42 * claw + 0.2 * breath - 0.15 * howl + 0.4 * slam) - 0.22 * recoil + 0.2 * hide;
  // her pointed toes reach a little below where they were sculpted
  const rise = TIAMAT_HOVER + 0.055 * T - 0.028 * T * beat(0.7) * (power / 0.27) + T * (0.1 * slam * wind - 0.02 * slam * strike - 0.04 * claw * strike + 0.06 * w - 0.06 * hide + 0.04 * howl * act);
  rig.move('hips', 0, rise * up - 0.325 * T * fall, T * (-0.05 * wind + 0.2 * strike * claw + 0.05 * strike * (1 - claw) - 0.05 * recoil) * up);
  rig.turn('hips', lean + 1.28 * fall, 0.05 * sin(t * 0.5) * calm - 0.18 * claw * wind + 0.22 * claw * strike, 0.05 * sin(t * 0.7) * calm + 0.1 * fall);
  rig.turn('spine', 0.05 * sin(t * BEAT) * up - 0.08 * wind + 0.12 * strike, 0.1 * recoil - 0.12 * claw * wind + 0.18 * claw * strike, 0);
  rig.turn('chest', -0.12 * wind + 0.1 * strike - 0.08 * fall, 0, 0);
  rig.scale('chest', 1 + 0.05 * breath * wind);

  // the neck keeps the head level whatever the body does, draws back into an S and whips forwards
  const look = calm * (0.3 * sin(t * 0.43) + 0.08 * sin(t * 1.1));
  const draw = wind * (0.32 - 0.1 * howl) + 0.25 * recoil;
  const whip = strike * (0.35 * claw + 0.45 * breath + 0.25 * slam);
  rig.turn('neck', -0.3 * lean - draw + whip - 0.3 * howl * strike - 0.1 * fall + 0.02 * sin(t * BEAT - 1), look * 0.3, 0);
  rig.turn('neck1', -0.2 * lean - 0.4 * draw + 0.3 * whip - 0.2 * howl * act - 0.2 * fall + 0.03 * sin(t * 0.9) * calm, look * 0.35 - 0.12 * recoil, 0);
  rig.turn('neck2', -0.15 * lean + 0.9 * draw - 0.5 * whip - 0.15 * howl * act - 0.35 * fall, look * 0.35, 0);
  rig.turn('head', -0.3 * lean + 0.5 * draw - 0.35 * whip - 0.4 * howl * act - 0.62 * fall + 0.05 * sin(t * 0.8) * calm, look * 0.3 - 0.15 * recoil, 0.04 * sin(t * 0.6) * calm + 0.12 * fall);
  rig.turn('jaw', -0.2 * up + 0.1 + 0.03 * sin(t * 1.4) * calm + 0.35 * wind * (1 - breath) + 0.12 * wind * breath + strike * (0.45 + 0.15 * breath) + 0.3 * recoil + 0.15 * fall + 0.25 * dash);
  rig.scale('spit', max(0.001, breath * (0.5 * wind + 1.3 * strike) * (0.92 + 0.1 * sin(t * 31))));

  // the tail balances every tilt and trails a slow wave
  for (let i = 0; i < 8; i++) {
    const s = sin(t * 1.15 - i * 0.62);
    rig.turn(`tail${i}`, ((i < 3 ? 0.1 : -0.02) * w + 0.035 * sin(t * BEAT - 1.2 - i * 0.5) + (i < 4 ? 0.07 : -0.05) * (strike - 0.6 * wind)) * up - (i === 0 ? 0.62 : i < 4 ? 0.1 : -0.07) * fall, (0.055 + 0.03 * act) * s * up + 0.09 * fall, 0);
  }

  // wings: shoulder, elbow, wrist and fingers follow each other; thrown high before a blow and brought down with it
  const raise = wind * (0.42 * slam + 0.35 * howl + 0.2 * claw + 0.12 * breath) + strike * (0.45 * howl - 0.34 * slam - 0.28 * claw) + 0.18 * recoil;
  const sweep = 0.16 * w + 0.4 * dash - 0.2 * howl * act - 0.12 * slam * wind + strike * (0.35 * claw - 0.25 * slam) + 0.85 * hide;
  for (const [s, side] of [['L', 1], ['R', -1]] as const) {
    rig.turn(`wing${s}`, 0.1 * beat(1.2) * (power / 0.27) * up, side * (sweep * up - 0.12 * fall), side * (0.08 * up + power * beat(0) + raise - 0.3 * hide));
    rig.turn(`wingmid${s}`, 0, side * (sweep * 0.45 * up - 0.1 * fall), side * (0.7 * power * beat(0.65) - 0.06 * up + 0.5 * raise - 0.12 * fall));
    rig.turn(`wingtip${s}`, 0, side * (sweep * 0.6 * up + 0.12 * fall), side * (0.8 * power * beat(1.25) - 0.08 * up + 0.35 * raise));
    rig.turn(`wingend${s}`, 0, side * 0.25 * sweep * up, side * (1.05 * power * beat(1.9) - 0.05 * up + 0.3 * raise));
    rig.turn(`fin${s}`, 0, side * (0.1 * sin(t * 1.3) * up - 0.45 * act + 0.3 * fall), 0);

    // arms held ready before the chest; the right one is drawn back and rakes across
    const rake = side < 0 ? claw : 0.35 * claw;
    const idle = 0.07 * sin(t * 1.25 + side * 0.8) * calm;
    rig.turn(`arm${s}`, idle + 0.35 * w - 0.55 * rake * wind - 0.5 * rake * strike - 0.45 * (howl + slam) * act + 0.5 * fall, side * (0.45 * rake * wind - 0.7 * rake * strike + 0.3 * howl * act), side * (0.35 * rake * wind + 0.3 * howl * act + 0.25 * slam * wind + 0.35 * fall));
    rig.turn(`forearm${s}`, 0.8 * idle + 0.2 * w - 0.5 * rake * wind + 0.35 * rake * strike - 0.25 * howl * act + 0.25 * fall, 0, 0);
    rig.turn(`hand${s}`, 0.12 * sin(t * 1.6 + side) * calm - 0.45 * rake * wind + 0.7 * rake * strike + 0.4 * w, 0, 0);

    // legs dangle, trail in flight, kick forwards into a blow
    const swing = 0.05 * sin(t * BEAT - 1.1 + side * 0.35) * up;
    const kick = strike * (0.5 * claw + 0.25 * slam) + 0.25 * recoil;
    rig.turn(`thigh${s}`, swing + 0.12 * (side > 0 ? 1 : -0.6) * calm + 0.25 * w - 0.6 * kick - 0.25 * wind * slam + 0.12 * fall, 0, side * (0.05 + 0.1 * fall));
    rig.turn(`shin${s}`, 1.3 * swing + 0.3 * w + 0.35 * kick + 0.3 * wind * slam, 0, 0);
    rig.turn(`foot${s}`, 0.1 + swing - 0.15 * w + 0.15 * kick, 0, 0);
    rig.turn(`toe${s}`, (0.75 + 0.35 * w - 0.7 * kick) * up + 0.9 * fall, 0, 0);
  }
  mood.glow = (0.75 + 0.2 * sin(t * 1.3) + 1.3 * act) * (1 - 0.85 * fall);
}

// ------------------------------------------------------------------------------------------------ Mengzhang

/** Metres between the ground and the lowest coil. */
export const MENGZHANG_HOVER = 7;
const M = 27;
const JOINTS = 20;
const LINK = 0.17 * M;
const NECK = 8;
const NLINK = 0.15;
/** One bend of the swimming body, metres. */
const WAVE = 1.75 * M;
const perPhase = cyclesPerPhase(M, WAVE);
const K = (2 * PI) / WAVE;
const [_from, _to, _rel] = [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion()];
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');

/** Rests in the air in a rising coil; swims in long bends when it moves; spins the coil tight or whips straight to strike. */

const DEG = PI / 180;
/** How the resting body rises (+) or falls going forward, joint by joint from the shoulders back; past 90° it leans over backwards. */
const SLOPE = [95, 118, 112, 78, 42, 12, -12, -30, -38, -36, -26, -14, -6, -2, 0, 0, -4, -10, -18, -26].map((d) => d * DEG);
/** The tail turns left in one bow, then back in another. */
const SNAKE = [0, 0, 0, 0, 0, 4, 10, 18, 30, 55, 90, 125, 155, 170, 160, 130, 90, 50, 20, 0].map((d) => d * DEG);
/** Rise of the neck from the shoulders to the head (last), at rest and stretched out to bite. */
const ARCH = [95, 104, 98, 70, 26, -18, -44, -52, -48].map((d) => d * DEG);
const REACH = [80, 72, 50, 22, 0, -14, -20, -20, -14].map((d) => d * DEG);

export function poseMengzhang(rig: Rig, p: MonsterPose, mood: CreatureMood): void {
  const t = p.now + mood.seed;
  const { u, wind, strike, recoil, fall, dash, hide } = progress(p);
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
  const rest = 0.87 * M + MENGZHANG_HOVER + 0.05 * M * wind * roar - 0.1 * M * strike * (1 - whirl) - 0.18 * M * hide;
  const lying = 0.09 * M;
  rig.move('base', (0.1 * M * (1 - w) - (0.62 / K) * cos(beat) * w) * up, (rest * (1 - w) + 0.5 * M * w + (0.3 / K) * sin(beat) * w + float) * up + lying * fall - rig.rest('base').y, (0.05 * M * (1 - w) + 0.5 * M * w + 0.16 * M * strike * (1 - whirl)) * up);
  rig.turn('root', 0, spin, 0);
  _from.identity();
  const tight = 1 + 0.25 * wind * (1 - roar) + 0.3 * squeeze * strike - 0.12 * roar * strike;
  for (let i = 0; i < JOINTS; i++) {
    // at rest: down from the shoulders with the breast thrown out, back under, then the tail snakes left and right
    const heading = (SNAKE[i] * tight + 0.07 * sin(t * 0.7 - i * 0.45) * smooth(0, 8, i)) * (1 - w) * up + swimY(i) * w * up + fall * (0.5 + 0.5 * i - 0.012 * i * i);
    const dip = (SLOPE[i] + 0.05 * sin(t * 0.6 - i * 0.6)) * (1 - w) * up + swimX(i) * w * up + (i > 0 && i < 4 ? 0.012 : 0) * fall;
    _euler.set(-dip, heading, 0);
    _to.setFromEuler(_euler);
    rig.orient(`seg${i}`, _rel.copy(_from).invert().multiply(_to));
    _from.copy(_to);
  }

  // neck: up, over in a high arch and down again to the head; it shoots forward to strike
  const lunge = strike * (1 - roar) * (1 - whirl);
  const back = wind * (1 - whirl) + 0.7 * recoil;
  const sway = 0.12 * sin(t * 0.6) * calm;
  _from.identity();
  for (let i = 0; i <= NECK; i++) {
    const f = i / NECK;
    const arch = ARCH[i] + (REACH[i] - ARCH[i]) * lunge + back * 0.28 * (1 - f) + (roar * act * (0.25 + 0.5 * f)) - 0.35 * hide * (1 - f);
    const pitch = (arch + 0.04 * sin(t * 0.9 - i * 0.5) * calm) * (1 - w) * up + (i === NECK ? 0.06 : i < 2 ? 0.01 : 0.02) * fall;
    const yaw = (sway * (0.4 + f) + (i === NECK ? 0.14 * sin(t * 0.37) * calm : 0) - 0.12 * recoil * f) * up + swimY(-(i + 1) * (NLINK / 0.17)) * w * up * (1 - 0.6 * f) + fall * (0.5 - 0.17 * i);
    _euler.set(-pitch, yaw, 0.25 * fall * (i === NECK ? 1 : 0));
    _to.setFromEuler(_euler);
    rig.orient(i === NECK ? 'head' : `neck${i}`, _rel.copy(_from).invert().multiply(_to));
    _from.copy(_to);
  }
  rig.turn('jaw', -0.12 + 0.05 * sin(t * 1.6) * calm + 0.3 * wind + 0.25 * strike + 0.2 * recoil - 0.1 * fall + 0.1 * dash);
  for (const [s, side] of [['L', 1], ['R', -1]] as const) {
    rig.turn(`mane${s}`, 0.05 * sin(t * 2.1), side * (0.1 * sin(t * 1.7) - 0.45 * act + 0.12 * w), 0);
    // whiskers drift up at rest and stream back in flight; the tail's streamers follow like weed in a current
    for (let i = 0; i < 5; i++) rig.turn(`whisk${i}${s}`, 0.07 * sin(t * 1.3 - i * 0.8 + side) - 0.05 * w, side * (0.09 * sin(t * 1.1 - i * 0.9) - 0.2 * act * (i ? 0.3 : 1) + 0.24 * w), side * (0.06 * sin(t * 0.9 - i * 0.7) - 0.14 * w - (i ? 0.36 * fall : 0)) - (i ? 0 : 0.6 * fall)); // on the ground: level with the tilted head, ribbons spread out
    for (let i = 0; i < 3; i++) rig.turn(`stream${i}${s}`, 0.16 * sin(t * 1.4 - i * 0.9 + side) * (1 - 0.8 * fall) - [0.42, 0.3, -0.2][i] * (1 - w) * up + (i ? 0 : 0.2 * fall), 0.18 * sin(t * 1.1 - i * 0.8 + side * 0.6), 0);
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
