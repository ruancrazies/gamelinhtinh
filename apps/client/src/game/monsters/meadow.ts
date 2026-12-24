import { biped, tail } from './biped';

const { sin, max, PI } = Math;

/** Waddles on stubby roots; throws its arms back to scream, or plants both hands to send roots along the ground. */
export const poseMandragora = biped(0.4, {
  reach: 0.3, duty: 0.6, lift: 0.045, crouch: [0.004, 0.012], lean: [0.02, 0.14], armSwing: 0.55, attack: 'smash', breath: 1.6, lying: 0.045, hideCrouch: 0.03, gaze: 0.4, jawOpen: 0.05,
  extra: (rig, f) => {
    const up = 1 - f.fall;
    const roll = f.walk * up;
    rig.turn('hips', 0.03 + 0.05 * roll, 0.14 * roll * sin(f.beat), 0.12 * roll * sin(f.beat));
    const scream = f.skill === 'tieng_thet' ? max(f.wind * 0.55, f.strike) : 0;
    if (scream) {
      const shake = 0.05 * f.strike * sin(f.t * 55);
      rig.turn('chest', 0.2 * f.wind - 0.35 * f.strike, shake, 0);
      rig.turn('head', 0.15 * f.wind - 0.35 * f.strike, 0, shake);
      rig.turn('jaw', 0.15 + 0.55 * scream);
      for (const [s, side] of [['L', 1], ['R', -1]] as const) {
        rig.turn(`arm${s}`, 0.2 * f.wind + 0.75 * f.strike, 0, side * (0.3 * f.wind + 0.75 * f.strike));
        rig.turn(`forearm${s}`, -0.5 * f.strike, 0, 0);
      }
    }
    for (let i = 0; i < 6; i++) {
      const wave = 0.05 * sin(f.t * 1.9 + i * 1.3) * up + 0.1 * roll * sin(f.beat * 2 + i) + 0.09 * f.strike * sin(f.t * 40 + i * 2);
      rig.turn(`leaf${i}`, wave - 0.2 * f.walk * up + 0.12 * f.fall, 0.06 * sin(f.t * 1.1 + i), 0.7 * wave);
      rig.scale(`leaf${i}`, 1, 1 + 0.12 * scream - 0.1 * f.fall, 1);
    }
  },
});

/** Struts on goat legs; lifts the pan flute to play a spell, spins on one hoof to raise a whirlwind. */
export const poseSatyr = biped(1.6, {
  reach: 1.35, duty: 0.56, lift: 0.13, crouch: [0.012, 0.035], lean: [0.02, 0.12], armSwing: 0.45, attack: 'slash', breath: 1.1, lying: 0.12, hideCrouch: 0.2, gaze: 0.45, jawOpen: 0,
  extra: (rig, f) => {
    const up = 1 - f.fall;
    tail(rig, 2, 0.25 + 0.5 * f.recoil, 0.35 * up, 6, f.t);
    if (f.skill === 'khuc_sao') {
      // both hands bring the flute to his lips; he sways with the tune
      const play = max(f.wind, f.strike) * up;
      const sway = 0.12 * play * sin(f.t * 5);
      rig.turn('spine', -0.05 * play, sway, 0.5 * sway);
      rig.turn('chest', -0.08 * play, 0, 0.6 * sway);
      rig.turn('head', 0.1 * play, 0, -sway);
      rig.turn('jaw', 0);
      rig.turn('armR', -0.75 * play, 0, -0.3 * play);
      rig.turn('forearmR', -1.95 * play, 0.75 * play, 0);
      rig.turn('handR', -0.5 * play + 0.06 * sin(f.t * 17) * play, 0, 0);
      rig.turn('armL', -0.75 * play, 0, 0.3 * play);
      rig.turn('forearmL', -1.95 * play, -0.75 * play, 0);
    } else if (f.skill === 'loc_xoay' && (f.wind || f.strike)) {
      rig.turn('spine', 0.1 * f.wind, -0.7 * f.wind + 0.9 * f.strike, 0);
      rig.turn('armR', -1.2 * f.wind - 1.9 * f.strike, 0, -0.9 * f.wind - 0.3 * f.strike);
      rig.turn('armL', -0.6 * f.wind - 1.9 * f.strike, 0, 0.9 * f.wind + 0.3 * f.strike);
    }
  },
});

/** Rolls along on short legs behind its belly; drums on it before a slam, claps its paws to change shape. */
export const poseTanuki = biped(0.8, {
  reach: 0.52, duty: 0.6, lift: 0.06, crouch: [0.004, 0.015], lean: [-0.02, 0.08], armSwing: 0.45, attack: 'smash', breath: 1.8, lying: 0.15, forward: true, hideCrouch: 0.05, gaze: 0.5, jawOpen: 0.13,
  extra: (rig, f) => {
    const up = 1 - f.fall;
    const roll = f.walk * up;
    rig.turn('hips', 0.02, 0.1 * roll * sin(f.beat), 0.1 * roll * sin(f.beat));
    for (let i = 0; i < 4; i++) rig.turn(`tail${i}`, (i === 0 ? 0.1 : 0.08) + 0.3 * f.recoil * up, (0.12 + i * 0.06) * sin(f.t * 2.6 - i * 0.7) * up, 0);
    if (f.skill === 'gia_dang' && (f.wind || f.strike)) {
      // paws together, a hop, tail straight up
      const clap = max(f.wind, f.strike);
      for (const [s, side] of [['L', 1], ['R', -1]] as const) {
        rig.turn(`arm${s}`, -1.05 * clap, -side * 0.35 * clap, side * (0.1 - 0.3 * clap));
        rig.turn(`forearm${s}`, -0.95 * clap, -side * 0.5 * clap, 0);
      }
      rig.turn('tail0', 0.9 * clap, 0, 0);
      rig.turn('head', -0.12 * f.strike, 0, 0.12 * sin(f.t * 12) * f.wind);
    } else if (f.wind === 0 && f.strike === 0 && up === 1 && f.walk < 0.1) {
      // pats its belly now and then
      const pat = max(0, sin(f.t * 0.45) - 0.75) * 4;
      if (pat > 0) {
        rig.turn('armR', -0.45 * pat, 0.3 * pat, 0.15 * pat);
        rig.turn('forearmR', (-0.9 + 0.16 * max(0, sin(f.t * 5 * PI))) * pat, 0.6 * pat, 0);
      }
    }
  },
});
