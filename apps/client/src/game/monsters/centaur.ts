import { quadruped } from './quadruped';

const { sin, max, PI } = Math;

/** Horse below, archer above: trots, wheels sideways to draw his bow, rears up to trample, lowers his shoulder to charge. */
export const poseCentaur = quadruped(2.3, {
  reach: 2.3, duty: 0.5, lift: 0.2, gait: 'trot', crouch: [0, 0.01], basic: 'slam', lying: 0.23, tail: { bones: 4, lift: 0, sway: 0.16 },
  extra: (rig, f) => {
    const up = 1 - f.fall;
    const aim = f.move === 'aim' ? f.wind * up : 0;
    const loose = f.move === 'aim' ? f.strike * up : 0;
    const hold = max(aim, loose);
    const gore = f.move === 'gore' ? 1 : 0;
    const ride = f.walk * up;
    const twist = -0.85 * hold;
    // the man stays upright while the horse moves under him
    rig.turn('neck', 0.75 * f.rear + 0.09 * ride + 0.03 * ride * sin(f.beat * 2) + gore * (0.35 * f.wind + 0.45 * f.strike) - 0.3 * f.recoil + 0.012 * sin(f.t * 1.9), twist + 0.06 * ride * sin(f.beat) + 0.1 * f.calm * sin(f.t * 0.5), 0.35 * f.fall);
    rig.turn('head', 0.2 * f.rear - 0.05 * ride - gore * 0.35 * f.strike + 0.2 * f.recoil, -twist * 0.92 + f.calm * 0.35 * sin(f.t * 0.5), 0.2 * f.fall);
    rig.turn('jaw', f.move === 'slam' ? 0.35 * max(f.wind, f.strike) : 0.02);
    const swing = 0.22 * ride * sin(f.beat);
    const raise = f.move === 'slam' ? max(f.wind, 0.4 * f.strike) : 0;
    // left arm holds the bow out along the shot, right hand draws to the chin and flies open
    rig.turn('armLU', -1.52 * hold + swing - 0.3 * gore * f.wind - 0.5 * raise - 0.5 * f.fall, 0, 0.85 * hold + 0.12 * f.recoil + 0.25 * raise);
    rig.turn('foreL', -0.25 * (1 - hold) - 0.35 * ride * (1 - hold), 0, 0);
    rig.turn('gripL', (PI / 2) * hold - 0.12 * loose, 0, 0);
    rig.turn('armRU', -0.95 * aim - 0.45 * loose - swing - 1.9 * raise - 0.5 * f.fall, 0, -(1.0 * aim + 1.35 * loose + 0.12 * f.recoil + 0.35 * raise));
    rig.turn('foreR', -0.2 - 2.05 * aim - 0.5 * loose - 0.35 * ride * (1 - hold) - 0.9 * raise, 0, 0);
  },
});
