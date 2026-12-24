/** Two-legged fowl. */
import { biped } from './biped';

const { sin, max } = Math;

/** Struts with a bobbing head, snake tail dragging; pecks from a high neck, or spreads its wings and stares. */
export const poseCockatrice = biped(1, {
  reach: 0.78, duty: 0.56, lift: 0.1, crouch: [0.008, 0.03], lean: [0, 0.06], armSwing: 0, attack: 'grab', breath: 1.3, lying: 0.17, forward: true, hideCrouch: 0.08, gaze: 0.5, jawOpen: 0.05,
  extra: (rig, f, mood) => {
    const up = 1 - f.fall;
    const stare = f.skill === 'anh_mat_hoa_da' ? 1 : 0;
    const peck = 1 - stare;
    const calm = up * (1 - f.walk) * (1 - max(f.wind, f.strike));
    // quick jerks of the head, like any chicken
    const jerk = Math.round(sin(f.t * 1.3) * 2 + sin(f.t * 0.53)) / 3;
    const bob = f.walk * up * sin(f.beat * 2);
    rig.turn('spine', 0.05 * bob - 0.18 * f.wind + (0.42 * peck + 0.05) * f.strike - 0.25 * f.recoil + 0.35 * f.dash, 0, 0);
    rig.turn('neck', 0.22 * bob - 0.42 * f.wind + 0.75 * peck * f.strike - 0.35 * f.recoil + 0.5 * f.dash - 0.35 * f.fall, 0.12 * calm * jerk, 0);
    rig.turn('head', -0.2 * bob + 0.4 * f.wind - 0.35 * peck * f.strike + 0.2 * f.recoil - 0.6 * f.dash - 0.4 * f.fall, 0.45 * calm * jerk, 0.12 * calm * sin(f.t * 0.9) + 0.6 * f.fall);
    rig.turn('jaw', 0.06 + 0.5 * f.wind * (0.6 + 0.4 * stare) + 0.3 * f.strike + 0.4 * f.recoil + 0.2 * f.fall);
    const open = max(f.wind * (0.45 + 0.55 * stare), f.strike * (0.55 + 0.45 * stare), 0.8 * f.recoil, f.dash) * up;
    const beat = open * sin(f.t * 15) * 0.22 + 0.04 * f.walk * sin(f.beat * 2);
    for (const [s, side] of [['L', 1], ['R', -1]] as const) {
      rig.turn(`arm${s}`, 0, -side * (1.45 * open + 0.55 * f.fall), 0);
      rig.turn(`forearm${s}`, 0.5 * open + beat + 0.05 * sin(f.t * 1.4) * up, 0, 0);
    }
    // body tips, tail stays on the ground
    rig.turn('tail0', (0.16 * f.wind - 0.08 * f.strike) * up - 1.05 * f.fall, 0.12 * sin(f.t * 0.8) * up, 0);
    for (let i = 1; i < 8; i++) {
      const rest = i > 2 ? 0.42 : 0.1;
      rig.turn(`tail${i}`, -0.06 * f.fall, (rest * (1 - 0.85 * f.walk) + 0.3 * f.walk * sin(f.beat - i * 0.8) + 0.08 * sin(f.t * 1.1 - i * 0.6)) * up + 0.15 * f.fall, 0);
    }
    mood.glow = (0.7 + 0.1 * sin(f.t * 3) + stare * (1.8 * f.wind + 2.2 * f.strike) + 0.3 * f.wind) * (1 - 0.85 * f.fall);
  },
});
