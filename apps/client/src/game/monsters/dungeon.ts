import { biped, tail } from './biped';
import { smooth } from './Rig';

const { sin } = Math;

/** Stiff, rattling swordsman: shield before the chest, wide cuts. */
export const poseSkeleton = biped(1.7, {
  reach: 1.45, duty: 0.52, lift: 0.1, crouch: [0.012, 0.03], lean: [0.02, 0.14], armSwing: 0.35, attack: 'slash', breath: 0, lying: 0.13, gaze: 0.35, jawOpen: 0.06,
  extra: (rig, f) => {
    const up = 1 - f.fall;
    const calm = (1 - f.wind) * (1 - f.strike) * up;
    const rattle = 0.02 * sin(f.t * 31) * (f.walk + f.recoil * 3) * up;
    rig.turn('jaw', 0.05 + 0.16 * smooth(0.75, 0.95, sin(f.t * 1.1)) * (0.5 + 0.5 * sin(f.t * 24)) * up + 0.35 * f.wind + 0.3 * f.fall);
    // shield arm bent in front, sword arm a little open
    if (!f.dead && f.fall < 0.5) {
      rig.turn('armL', -0.42 - 0.15 * f.walk * sin(f.beat) - 0.35 * f.wind + rattle, 0, 0.12);
      rig.turn('forearmL', -0.75 - 0.35 * f.wind, -0.35, 0);
    }
    if (calm > 0.5) rig.turn('armR', -0.1 - 0.22 * f.walk * sin(f.beat) + rattle, 0, -0.12);
    // the blade follows through
    rig.turn('handR', 0.15 * calm - 0.55 * f.wind + 1.05 * f.strike + 1.25 * f.fall, 0, 0);
  },
});

/** Quick little miner; swings the pickaxe over its head, tail for balance. */
export const poseKobold = biped(1, {
  reach: 1.0, duty: 0.46, lift: 0.09, crouch: [0.012, 0.045], lean: [0.06, 0.38], armSwing: 0.35, attack: 'chop', breath: 1.3, lying: 0.125, forward: true, gaze: 0.7, jawOpen: 0.02,
  extra: (rig, f) => {
    const up = 1 - f.fall;
    const calm = (1 - f.wind) * (1 - f.strike) * up;
    if (calm > 0.5) rig.turn('forearmR', -0.35 - 0.3 * f.walk, 0, 0);
    rig.turn('handR', -0.1 * calm - 0.5 * f.wind + 1.0 * f.strike - 1.7 * f.fall, 0, 0);
    tail(rig, 5, 0.1 + 0.32 * f.walk + 0.2 * f.wind + 0.25 * f.strike + 0.2 * f.recoil - 0.55 * f.fall, (0.14 + 0.1 * f.walk) * up, f.walk > 0.5 ? 9 : 1.7, f.t);
  },
});

/** Heavy stone: still as a statue at rest, wings folded; spreads them before every blow. */
export const poseGargoyle = gargoyle(1.5);

export const poseGargoyleElder = gargoyle(2);

function gargoyle(height: number): ReturnType<typeof biped> {
  const k = height / 1.5;
  return biped(height, {
    reach: 1.2 * k, duty: 0.55, lift: 0.1 * k, crouch: [0.05 * k, 0.085 * k], lean: [0.1, 0.32], armSwing: 0.35, attack: 'claws', moves: { gai_dat: 'smash' }, breath: 0, lying: 0.17 * k, forward: true, hideCrouch: 0.3 * k, gaze: 0.12, jawOpen: 0.02,
    extra: (rig, f, mood) => {
      const up = 1 - f.fall;
      const open = Math.max(f.wind, 0.75 * f.strike, f.dash, 0.6 * f.recoil) * up;
      const flap = f.dash * sin(f.t * 16) * 0.4 + 0.05 * f.walk * sin(f.beat * 2);
      const fold = (1 - open) * (0.95 - 0.35 * f.fall);
      rig.turn('wingL', 0.12 * fold, 1.12 * fold - 0.2 * open, 0.3 * open + flap - 0.12 * fold);
      rig.turn('wingR', 0.12 * fold, -1.12 * fold + 0.2 * open, -0.3 * open - flap + 0.12 * fold);
      rig.turn('wingtipL', 0, 0.42 * fold, 0.12 * open + flap * 0.6);
      rig.turn('wingtipR', 0, -0.42 * fold, -0.12 * open - flap * 0.6);
      if (f.hide) {
        rig.turn('spine', 0.45, 0, 0);
        rig.turn('armL', -0.7, 0, -0.1);
        rig.turn('armR', -0.7, 0, 0.1);
        rig.turn('head', -0.35, 0, 0);
      }
      tail(rig, 5, 0.16 + 0.3 * f.walk + 0.25 * f.wind + 0.35 * f.strike + 0.5 * f.hide + 0.3 * f.recoil + 0.4 * f.dash - 0.6 * f.fall, 0.02 + 0.1 * Math.max(f.walk, open), 3.2, f.t);
      mood.glow = 0.55 + 0.12 * sin(f.t * 1.4) + 0.75 * Math.max(f.wind, f.strike) - (f.dead ? 0.5 * f.fall : 0);
    },
  });
}
