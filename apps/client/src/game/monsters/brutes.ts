import { biped } from './biped';
import { smooth } from './Rig';

const { sin } = Math;

/** Belly first, weight swinging from foot to foot; brings the club down one-handed, or both fists to shake the ground. */
export const poseOgre = biped(2.6, {
  reach: 1.95, duty: 0.6, lift: 0.17, crouch: [0.02, 0.06], lean: [0.02, 0.14], armSwing: 0.35, attack: 'chop', moves: { dong_dat: 'smash' }, breath: 1.7, lying: 0.36, hideCrouch: 0.35, gaze: 0.35, jawOpen: 0.03,
  extra: (rig, f) => {
    const roll = f.walk * (1 - f.fall);
    rig.turn('hips', 0.04 + 0.03 * roll, 0.09 * roll * sin(f.beat), 0.075 * roll * sin(f.beat));
    // the belly heaves and wobbles behind the steps
    const wobble = 0.02 * sin(f.t * 1.9) + 0.03 * roll * sin(f.beat * 2 - 1);
    rig.scale('spine', 1 + wobble * 0.6, 1 - wobble * 0.4, 1 + wobble);
    rig.turn('handL', 0.12 * sin(f.t * 1.4), 0, 0.1 * smooth(0, 1, f.walk) * sin(f.beat));
  },
});

/** Slow, heavy steps; hammers with both fists, or heaves a boulder overhead and hurls it. */
export const poseCyclops = biped(4.5, {
  reach: 3.3, duty: 0.6, lift: 0.3, crouch: [0.04, 0.1], lean: [0.05, 0.16], armSwing: 0.4, attack: 'smash', breath: 1.4, lying: 0.5, hideCrouch: 0.6, gaze: 0.4, jawOpen: 0.03,
  extra: (rig, f) => {
    const roll = f.walk * (1 - f.fall);
    rig.turn('hips', 0.03, 0.08 * roll * sin(f.beat), 0.05 * roll * sin(f.beat));
    const held = f.skill === 'nem_da' ? f.wind : 0;
    rig.scale('boulder', Math.max(0.001, smooth(0.1, 0.6, held)));
    if (f.skill !== 'nem_da') return;
    // arms spread under the stone
    rig.turn('armL', -2.75 * f.wind - 1.5 * f.strike, 0, 0.3 * f.wind);
    rig.turn('armR', -2.75 * f.wind - 1.5 * f.strike, 0, -0.3 * f.wind);
    rig.turn('forearmL', -0.35 * f.wind, 0, -0.25 * f.wind);
    rig.turn('forearmR', -0.35 * f.wind, 0, 0.25 * f.wind);
  },
});

/** Warlord's stride; cleaves from overhead, or throws his arms wide and bellows for the horde. */
export const poseOrcChieftain = biped(2.1, {
  reach: 1.75, duty: 0.56, lift: 0.13, crouch: [0.03, 0.05], lean: [0.05, 0.15], armSwing: 0.4, attack: 'chop', moves: { cuong_hoa: 'roar', gam_hieu_trieu: 'roar' }, breath: 1.6, lying: 0.27, hideCrouch: 0.3, gaze: 0.45, jawOpen: 0.03,
  extra: (rig, f) => {
    const roll = f.walk * (1 - f.fall);
    rig.turn('hips', 0.03, 0.08 * roll * sin(f.beat), 0.045 * roll * sin(f.beat));
  },
});
