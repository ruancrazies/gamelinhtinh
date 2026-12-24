import { quadruped, type QuadFrame } from './quadruped';
import type { Rig } from './Rig';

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

export const poseDireBeast = quadruped(1.8, {
  reach: 2, duty: 0.52, lift: 0.17, gait: 'walk', crouch: [0.01, 0.04], basic: 'claw', lying: 0.29, stoop: 0.15, jawOpen: 0.16,
  tail: { bones: 4, lift: 0.02, sway: 0.13 },
  extra: (_, f, mood) => void (mood.glow = 0.75 + 0.25 * Math.sin(f.t * 1.7) + 1.1 * Math.max(f.wind, f.strike) - 0.6 * f.fall),
});

/** Bat wings of a beast: half folded on the walk, thrown open before a blow, tucked in on the ground. */
export function beatWings(rig: Rig, f: Pick<QuadFrame, 't' | 'wind' | 'strike' | 'recoil' | 'rear' | 'fall' | 'walk'>): void {
  const up = 1 - f.fall;
  const open = Math.max(f.wind, f.strike, 0.8 * f.recoil, f.rear) * up;
  const tuck = Math.min(1, f.fall * 6);
  const beat = up * Math.sin(f.t * (1.6 + 7 * open)) * (0.05 + 0.22 * open);
  for (const [s, side] of [['L', 1], ['R', -1]] as const) {
    const fold = (1 - open) * (0.45 + 0.1 * f.walk);
    rig.turn(`wing${s}`, 0.1 * open, side * (fold * (1 - tuck) + 0.75 * tuck), side * (beat + 0.3 * open + 0.03 * Math.sin(f.t * 1.2) + (side > 0 ? 0.35 : 0.75) * tuck));
    rig.turn(`wingtip${s}`, 0, side * (0.55 * (1 - open) * (1 - tuck) + 0.85 * tuck), side * (beat * 0.9 + 0.25 * open + (side > 0 ? 0.05 : 0.45) * tuck));
  }
}

export const poseManticore = quadruped(1.8, {
  reach: 1.75, duty: 0.52, lift: 0.14, gait: 'walk', crouch: [0.01, 0.03], basic: 'claw', lying: 0.27, stoop: 0.1, jawOpen: 0.12,
  extra: (rig, f) => {
    beatWings(rig, f);
    // the tail hangs over the back, coils tight and lashes forwards
    const up = 1 - f.fall;
    const lash = f.move === 'tail' ? 0.55 * f.strike - 0.3 * f.wind : 0.12 * f.strike;
    for (let i = 0; i < 6; i++) rig.turn(`tail${i}`, (lash * (i < 2 ? 1 : 0.5) + 0.035 * Math.sin(f.t * 1.6 - i * 0.7)) * up - (i ? 0.12 : 0.5) * f.fall + (i ? 0 : 0.5 * f.rear), (0.05 + 0.05 * f.walk) * (i + 1) * 0.5 * Math.sin(f.t * 1.1 - i * 0.5) * up, 0);
  },
});

/** Every patch of fire burns to its own beat; the mouth fills with flame before a breath. */
export function burn(rig: Rig, f: QuadFrame, patches: number, spit: readonly string[]): void {
  const heat = (1 + 0.45 * Math.max(f.wind, f.strike) + 0.15 * f.walk) * (1 - 0.8 * f.fall);
  for (let i = 0; i < patches; i++) {
    const k = heat * (0.86 + 0.13 * Math.sin(f.t * 9.3 + i * 1.9) + 0.08 * Math.sin(f.t * 21 + i * 4.1));
    rig.scale(`fire${i}`, 0.8 + 0.2 * k, k, 0.75 + 0.25 * k);
    rig.turn(`fire${i}`, -0.35 * f.walk + 0.1 * Math.sin(f.t * 6 + i), 0, 0.14 * Math.sin(f.t * 7.7 + i * 2.3));
  }
  const jet = f.move === 'breath' ? 0.55 * f.wind + 1.25 * f.strike : 0;
  for (const bone of spit) rig.scale(bone, Math.max(0.001, jet * (0.92 + 0.1 * Math.sin(f.t * 31))));
}

export const poseHellhound = quadruped(1.2, {
  reach: 1.5, duty: 0.47, lift: 0.13, gait: 'trot', crouch: [0.012, 0.04], basic: 'bite', lying: 0.15, stoop: 0.2, jawOpen: 0.14,
  tail: { bones: 4, lift: 0.05, sway: 0.2 },
  extra: (rig, f, mood) => {
    burn(rig, f, 5, ['spit']);
    mood.glow = 0.85 + 0.12 * Math.sin(f.t * 3.3) + 0.7 * Math.max(f.wind, f.strike) - 0.7 * f.fall;
  },
});

/** Three minds: the lion bites and breathes fire, the goat tosses its horns, the snake strikes over the back. */
export const poseChimera = quadruped(2, {
  reach: 1.95, duty: 0.54, lift: 0.15, gait: 'walk', crouch: [0.01, 0.03], basic: 'bite', lying: 0.31, stoop: 0.08, jawOpen: 0.1,
  extra: (rig, f, mood) => {
    const up = 1 - f.fall;
    burn(rig, f, 0, ['spit']);
    beatWings(rig, f);
    const act = Math.max(f.wind, f.strike);
    rig.turn('neckG', 0.5 * f.rear + 0.12 * Math.sin(f.t * 1.1 + 2) * f.calm - 0.3 * f.wind + 0.35 * f.strike + 0.2 * f.fall, 0.18 * Math.sin(f.t * 0.7 + 1) * f.calm, 0.05 * f.walk * Math.sin(f.beat));
    rig.turn('headG', 0.35 * f.rear - 0.15 * f.wind + 0.2 * f.strike, 0.25 * Math.sin(f.t * 0.7 + 0.6) * f.calm, 0.1 * Math.sin(f.t * 0.9) * f.calm);
    rig.turn('jawG', 0.05 + 0.06 * Math.max(0, Math.sin(f.t * 3)) * f.calm + 0.35 * act);
    const bite = f.move === 'tail' ? 1 : 0.25;
    for (let i = 0; i < 7; i++) {
      const s = Math.sin(f.t * 1.5 - i * 0.6);
      rig.turn(`tail${i}`, (0.05 * s + bite * (0.22 * f.strike - 0.16 * f.wind) * (i < 3 ? 1.2 : 0.6)) * up - 0.2 * f.fall + (i ? 0 : 0.5 * f.rear), 0.1 * Math.sin(f.t * 1.05 - i * 0.7) * up, 0);
    }
    rig.turn('snake', (-0.1 + 0.08 * Math.sin(f.t * 2) - bite * 0.4 * f.strike) * up, 0.25 * Math.sin(f.t * 0.8 + 3) * up, 0);
    rig.turn('jawS', 0.32 + 0.1 * Math.sin(f.t * 2.6) + bite * 0.5 * act);
    mood.glow = 1 - 0.7 * f.fall;
  },
});

/** Three heads that never look the same way; they snap one after the other and breathe fire together. */
export const poseCerberus = quadruped(2, {
  reach: 1.95, duty: 0.54, lift: 0.15, gait: 'walk', crouch: [0.01, 0.03], basic: 'bite', lying: 0.27, stoop: 0.1, jawOpen: 0.12,
  tail: { bones: 5, lift: 0.1, sway: 0.16 },
  extra: (rig, f, mood) => {
    burn(rig, f, 0, ['spit', 'spitL', 'spitR']);
    for (const [s, side, lag] of [['L', 1, 1.7], ['R', -1, 3.9]] as const) {
      const look = Math.sin(f.t * 0.75 + lag);
      const snap = Math.sin(f.t * 1.3 + lag) * f.calm;
      const howl = f.move === 'howl' ? f.wind + f.strike : 0;
      const bite = f.move === 'bite' ? 1 : 0.35;
      rig.turn(`neck${s}`, 0.6 * f.rear + 0.05 * snap - 0.3 * f.wind * bite + 0.42 * f.strike * bite - 0.45 * howl + 0.25 * f.fall, side * (0.12 * look * f.calm - 0.25 * f.strike * bite), 0.04 * f.walk * Math.sin(f.beat + lag));
      rig.turn(`head${s}`, 0.3 * f.rear + 0.05 * Math.sin(f.t * 1.9 + lag) * f.calm - 0.25 * howl - 0.1 * f.strike, side * (0.14 * look * f.calm - 0.22 * (f.wind + f.strike)), 0.07 * look * f.calm);
      rig.turn(`jaw${s}`, f.jaw + 0.1 * Math.max(0, snap));
    }
    for (const s of ['', 'L', 'R']) rig.turn(`chain${s}`, 0.12 * Math.sin(f.t * 1.8) + 0.25 * f.walk * Math.sin(f.beat * 2) - 0.8 * f.rear - 0.4 * f.strike, 0, 0.1 * Math.sin(f.t * 1.4) + 0.12 * f.walk * Math.sin(f.beat));
    mood.glow = 0.9 + 0.1 * Math.sin(f.t * 3.1) + 0.6 * Math.max(f.wind, f.strike) - 0.75 * f.fall;
  },
});
