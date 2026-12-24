import { quadruped } from './quadruped';

export const poseWolf = quadruped(1, {
  reach: 1.25, duty: 0.48, lift: 0.12, gait: 'trot', crouch: [0.015, 0.045], basic: 'bite', lying: 0.12, stoop: 0.18, jawOpen: 0.12,
  tail: { bones: 4, lift: 0.05, sway: 0.16 },
  extra: (_, f, mood) => void (mood.glow = 0.8 + 0.2 * Math.sin(f.t * 2.1) + 0.9 * f.wind),
});

export const poseBear = quadruped(2.6, {
  reach: 2.3, duty: 0.6, lift: 0.2, gait: 'walk', crouch: [0.01, 0.025], basic: 'claw', lying: 0.5, stoop: 0.15,
  extra: (rig, f) => rig.turn('tail0', 0.1 * Math.sin(f.t * 3) * f.calm),
});

export const poseBoar = quadruped(1.3, {
  reach: 1.35, duty: 0.5, lift: 0.13, gait: 'trot', crouch: [0.01, 0.03], basic: 'gore', lying: 0.21, stoop: 0.12, jawOpen: 0.03,
  tail: { bones: 3, lift: 0.02, sway: 0.3 },
});
