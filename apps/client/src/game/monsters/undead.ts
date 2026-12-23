import { biped } from './biped';
import { smooth } from './Rig';

const { sin, max } = Math;

/** Stooped and quick; crouches among the graves, then rakes with both hands. */
export const poseGhoul = biped(1.7, {
  reach: 1.5, duty: 0.52, lift: 0.17, crouch: [0.03, 0.09], lean: [0.05, 0.42], armSwing: 0.6, attack: 'claws', breath: 1.4, lying: 0.16, forward: true,
  hideCrouch: 0.42, gaze: 0.5, jawOpen: 0.14,
  extra: (rig, f) => {
    // fingers never quite rest
    const itch = 0.12 * sin(f.t * 5.1) * smooth(0.3, 0.9, sin(f.t * 0.8)) * (1 - f.fall);
    rig.turn('handL', itch - 0.3 * f.wind, 0, 0);
    rig.turn('handR', -itch - 0.3 * f.wind, 0, 0);
    if (f.hide) {
      rig.turn('spine', 0.55, 0, 0);
      rig.turn('armL', -0.75, 0, 0.05);
      rig.turn('armR', -0.75, 0, -0.05);
      rig.turn('head', -0.45, 0.3 * sin(f.t * 0.7), 0);
    }
  },
});

/** Drags one leg, head hanging on one shoulder, one arm loose; grabs with both hands. */
export const poseZombie = biped(1.75, {
  reach: 0.95, duty: 0.62, lift: 0.05, crouch: [0.015, 0.035], lean: [0.06, 0.16], armSwing: 0.12, attack: 'grab', breath: 0, lying: 0.13, gaze: 0.12, jawOpen: 0.12,
  extra: (rig, f) => {
    const up = 1 - f.fall;
    const lurch = f.walk * up;
    const calm = max(0, 1 - f.wind - f.strike) * up;
    rig.turn('hips', 0.04 + 0.06 * lurch, 0.12 * lurch * sin(f.beat), 0.09 * lurch * sin(f.beat));
    rig.turn('chest', 0.05 + 0.3 * f.strike, 0.1 * calm, 0.13 * calm + 0.07 * lurch * sin(f.beat + 0.8));
    rig.turn('neck', 0.08, 0, -0.16 * up);
    rig.turn('head', 0.08 + 0.06 * sin(f.t * 0.9) * up - 0.3 * f.wind - 0.25 * f.recoil, 0.1 * sin(f.t * 0.5) * up, -0.26 * up + 0.08 * lurch * sin(f.beat + 1.4));
    // the left arm half raised, the right one swinging like a rope
    if (calm > 0) {
      rig.turn('armL', (-0.25 - 0.4 * f.walk + 0.05 * sin(f.t * 1.1)) * calm - 1.3 * (1 - calm) * up, 0, 0.06);
      rig.turn('forearmL', (-0.45 - 0.35 * f.walk) * calm, 0, 0);
      if (!f.wind && !f.strike) rig.turn('armR', 0.16 * lurch * sin(f.beat - 0.7) + 0.05, 0, 0.1 * up - 0.5 * f.fall);
    }
    rig.turn('handR', 0.1 + 0.25 * lurch * sin(f.beat - 1.5), 0, 0);
  },
});
