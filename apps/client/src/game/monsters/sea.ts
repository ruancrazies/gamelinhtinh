/** Creatures of the southern sea. */
import { biped, tail } from './biped';
import type { CreatureMood } from './creatures';
import type { MonsterPose } from './pose';
import { smooth, type Rig } from './Rig';

const { sin, cos, min, max, PI } = Math;

/** Slouching wade, fins bristling before a blow; swings a cutlass, or swells up and spits a jet of water. */
export const poseMerfolk = biped(1.7, {
  reach: 1.4, duty: 0.57, lift: 0.13, crouch: [0.02, 0.05], lean: [0.06, 0.2], armSwing: 0.45, attack: 'slash', moves: { voi_nuoc: 'roar' }, breath: 1.7, lying: 0.15, forward: true, hideCrouch: 0.28, gaze: 0.6, jawOpen: 0.1,
  extra: (rig, f) => {
    const up = 1 - f.fall;
    const anger = max(f.wind, f.strike, f.recoil) * up;
    const spit = f.skill === 'voi_nuoc' ? 1 : 0;
    if (spit) {
      // cheeks and chest fill, then the whole head goes into the jet
      rig.scale('chest', 1 + 0.12 * f.wind, 1 + 0.05 * f.wind, 1 + 0.16 * f.wind);
      rig.turn('neck', -0.35 * f.wind + 0.3 * f.strike, 0, 0);
      rig.turn('head', -0.35 * f.wind + 0.15 * f.strike, 0, 0);
      rig.turn('jaw', 0.05 * f.wind + 0.75 * f.strike);
    }
    for (const [s, side] of [['L', 1], ['R', -1]] as const) rig.turn(`gill${s}`, 0, side * (0.5 - 0.75 * anger + 0.1 * sin(f.t * 1.9)), 0.08 * side * sin(f.t * 1.4));
    rig.turn('crest', -0.25 + 0.35 * anger + 0.04 * sin(f.t * 2.2), 0, 0);
    // the blade ends up beside him, not under him
    rig.turn('handR', -1.35 * f.fall, 0, 0);
    tail(rig, 3, 0.1 + 0.15 * anger - 0.35 * f.fall, 0.2 * (1 + f.walk) * up, 2.4, f.t);
  },
});

/** Metres between the ground and the lowest tentacle. */
export const SQUID_HOVER = 0.35;
const ARMS = 8;

/**
 * Hangs in the water with its mantle slanting up behind, pulsing along. Lashes out with both tentacles, opens all arms to
 * crush, or clenches its mantle to squirt ink.
 */
export function poseSquid(rig: Rig, p: MonsterPose, mood: CreatureMood): void {
  const t = p.now + mood.seed;
  const w = mood.walk;
  const u = min(1, p.time / max(0.01, p.duration));
  let [wind, strike, recoil, fall, dash, hide] = [0, 0, 0, 0, 0, 0];
  if (p.state === 'windup') wind = smooth(0, 0.8, u);
  else if (p.state === 'recover') {
    strike = smooth(0, 0.16, u) * (1 - smooth(0.45, 1, u));
    wind = 1 - smooth(0, 0.14, u);
  } else if (p.state === 'dash') dash = smooth(0, 0.15, u);
  else if (p.state === 'flinch') recoil = sin(PI * u);
  else if (p.state === 'knockdown') fall = smooth(0, 0.5, p.time) * (1 - smooth(p.duration - 0.6, p.duration, p.time));
  else if (p.state === 'dead') fall = smooth(0, 0.9, p.time);
  else if (p.state === 'hidden') hide = 1;
  const up = 1 - fall;
  const [hug, ink] = [p.skill === 'quan_siet' ? 1 : 0, p.skill === 'phun_muc' ? 1 : 0];
  const lash = 1 - max(hug, ink);

  // one slow breath at rest, a stroke per bend on the move
  const pulse = sin(t * (1.5 + 2.2 * w)) * up;
  const bob = 0.1 * sin(t * 0.9) * up;
  rig.move('root', 0.08 * sin(t * 0.6) * up, 0.56 + bob + 0.35 * wind * (1 - 0.5 * hide) - 0.15 * strike - 0.4 * hide - 2.6 * fall, 0.45 * strike - 0.35 * wind - 0.5 * recoil + 0.12 * w * pulse);
  rig.turn('body', -0.55 - 0.3 * w - 0.35 * dash + 0.3 * wind * (hug + ink) - 0.18 * strike + 0.25 * recoil - 0.88 * fall, 0.1 * sin(t * 0.5) * up + 0.25 * recoil, 0.06 * sin(t * 0.8) * up + 0.25 * fall);
  const squeeze = 0.035 * pulse + 0.09 * wind * (0.4 + ink) - 0.14 * strike * ink;
  rig.scale('mantle', 1 + squeeze, 1 - 0.6 * squeeze, 1 + squeeze);
  rig.turn('mantle', 0.1 * sin(t * 0.7 + 1) * up + 0.1 * strike, 0, 0.04 * sin(t * 0.9) * up);
  for (const [s, side] of [['L', 1], ['R', -1]] as const) {
    rig.turn(`fin${s}`, 0.16 * sin(t * (2.2 + 2 * w) + 1) * up, side * 0.28 * sin(t * (2.2 + 2 * w)) * up, 0);
  }
  rig.turn('beakUp', -0.12 - 0.35 * max(wind, strike) - 0.06 * sin(t * 2.3) * up, 0, 0);
  rig.turn('beakLow', 0.12 + 0.35 * max(wind, strike) + 0.06 * sin(t * 2.3) * up, 0, 0);
  rig.scale('fire0', max(0.001, ink * strike));

  for (let i = 0; i < ARMS; i++) {
    const a = ((i + 0.5) / ARMS) * 2 * PI;
    const [sa, ca] = [sin(a), cos(a)];
    // upper arms reach over the prey, lower ones hang
    for (let j = 0; j < 5; j++) {
      const flow = sin(t * (1.15 + 1.1 * w) - j * 0.85 + i * 2.1);
      const open = j === 0 ? 0.42 : j < 3 ? 0.14 : -0.36;
      const wide = j === 0 ? 0.62 : j < 3 ? 0.22 : -0.1;
      const shut = j === 0 ? 0.12 : j < 3 ? -0.16 : -0.42;
      let bend = open * (1 - 0.65 * w - 0.7 * dash) + (0.1 + 0.055 * j) * flow * up;
      bend += (wide - open) * wind * (0.45 + 0.55 * hug) + (shut - open) * strike * hug + (wide - open) * 0.7 * strike * ink + 0.12 * recoil;
      bend = bend * up + (j === 0 ? 0.25 * (0.4 + 0.6 * sa * sa) : 0.05) * fall;
      const swirl = 0.09 * sin(t * 0.8 - j * 0.7 + i * 1.3) * up;
      rig.turn(`arm${i}_${j}`, -ca * bend - sa * swirl, 0, sa * bend - ca * swirl);
    }
  }
  for (const [s, side] of [['L', 1], ['R', -1]] as const) {
    for (let j = 0; j < 6; j++) {
      const flow = sin(t * 1.0 - j * 0.7 + side);
      // coiled back under the head, then cracked forwards like a whip
      const coil = (j === 0 ? 0.35 : j < 3 ? 0.42 : -0.5) * wind * lash;
      const crack = (j === 0 ? -1.05 : -0.1) * strike * lash;
      const hang = (j === 0 ? 0.38 : j < 4 ? 0.1 : -0.12) * (1 - 0.5 * w);
      rig.turn(`whip${s}_${j}`, (hang + coil + crack + 0.08 * flow) * up - 0.02 * fall, 0, side * ((j === 0 ? 0.2 : 0.05) * (1 - strike * lash) + 0.05 * flow) * up);
    }
  }
  mood.glow = (0.7 + 0.3 * sin(t * 1.7) + 1.3 * wind + 0.8 * strike) * (1 - 0.9 * fall);
}
