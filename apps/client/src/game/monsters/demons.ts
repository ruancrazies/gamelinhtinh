import { biped, tail, type BipedFrame } from './biped';
import { smooth, type Rig } from './Rig';

const { sin, max } = Math;

/** Bat wings folded at rest, thrown open for a blow; returns how far they are open. */
function wings(rig: Rig, f: BipedFrame, spread: number): number {
  const up = 1 - f.fall;
  const flap = (0.12 * sin(f.t * 3.1) + 0.3 * f.walk * sin(f.beat * 2) + 0.5 * f.dash * sin(f.t * 22)) * up * spread;
  const open = max(f.wind, f.strike, f.dash, f.recoil) * up;
  const fold = (0.45 - 0.45 * open) * up + 0.8 * f.fall;
  for (const [s, side] of [['L', 1], ['R', -1]] as const) {
    rig.turn(`wing${s}`, 0, side * 0.8 * fold, side * (0.2 * open + flap));
    rig.turn(`wingtip${s}`, 0, side * 0.3 * fold, side * flap * 0.6);
  }
  return open;
}

/** Hops about, wings twitching; conjures a flame in the palm and flings it. The greater one lights both hands. */
function imp(height: number, both: boolean): ReturnType<typeof biped> {
  const k = height;
  return biped(height, {
    reach: 0.95 * k, duty: 0.52, lift: 0.1 * k, crouch: [0.03 * k, 0.06 * k], lean: [0.1, 0.3], armSwing: 0.6, attack: 'cast', breath: 1.6, lying: 0.09 * k, forward: true, hideCrouch: 0.12 * k, gaze: 0.7, jawOpen: 0.1,
    extra: (rig, f, mood) => {
      const up = 1 - f.fall;
      const open = wings(rig, f, 1);
      // head cocked to one side, snickering
      const calm = up * (1 - open) * (1 - f.walk);
      rig.turn('chest', 0.05 * f.walk + 0.02 * calm * sin(f.t * 9) * smooth(0.6, 0.9, sin(f.t * 0.7)), 0, 0);
      if (both) {
        rig.turn('armL', -1.5 * f.wind - 1.45 * f.strike - 0.3 * f.recoil + 0.5 * f.walk * up * sin(f.beat), 0, 0.7 * f.wind - 0.2 * f.strike + 0.5 * f.fall);
        rig.turn('forearmL', -1.15 * f.wind - 0.1, 0, 0);
        rig.scale('flameL', max(0.001, smooth(0.1, 0.7, f.wind) * (0.92 + 0.12 * sin(f.t * 27))));
      }
      rig.scale('flameR', max(0.001, smooth(0.1, 0.7, f.wind) * (0.92 + 0.12 * sin(f.t * 23 + 1))));
      tail(rig, 5, 0.12 + 0.2 * f.walk + 0.35 * open - 0.4 * f.fall, 0.22 * (1 + f.walk) * up, 2.6, f.t);
      mood.glow = 0.8 + 0.1 * sin(f.t * 2.3) + 0.4 * max(f.wind, f.strike) - (f.dead ? 0.75 * f.fall : 0);
    },
  });
}

export const poseImp = imp(0.8, false);
export const poseGreaterImp = imp(1.2, true);

/** Stoops like a beast that once stood at court; rakes with both hands, throws fire, or stretches out his arms to curse. */
export const poseLesserDevil = biped(1.9, {
  reach: 1.7, duty: 0.54, lift: 0.16, crouch: [0.03, 0.08], lean: [0.08, 0.28], armSwing: 0.45, attack: 'claws', moves: { hoa_cau_q: 'cast', nguyen_rua: 'grab' }, breath: 1.5, lying: 0.17, forward: true, hideCrouch: 0.3, gaze: 0.6, jawOpen: 0.08,
  extra: (rig, f, mood) => {
    const up = 1 - f.fall;
    const open = wings(rig, f, 0.6);
    const fire = f.skill === 'hoa_cau_q' ? 1 : 0;
    rig.scale('flameR', max(0.001, fire * smooth(0.1, 0.7, f.wind) * (0.92 + 0.12 * sin(f.t * 23))));
    if (f.skill === 'nguyen_rua') {
      // fingers clench around a throat that is not there
      const k = max(f.wind, f.strike);
      const shake = 0.05 * k * sin(f.t * 31);
      rig.turn('handL', -0.6 * k + shake, 0, 0);
      rig.turn('handR', -0.6 * k - shake, 0, 0);
    }
    rig.turn('chain', 0.2 * f.walk * sin(f.beat * 2) - 0.3 * f.strike + 0.06 * sin(f.t * 2), 0, 0.12 * f.walk * sin(f.beat));
    tail(rig, 5, 0.05 + 0.2 * f.walk + 0.3 * open - 0.25 * f.fall, 0.2 * (1 + f.walk) * up, 2.1, f.t);
    mood.glow = 0.85 + 0.1 * sin(f.t * 2.3) + 0.8 * max(f.wind, f.strike) - (f.dead ? 0.8 * f.fall : 0);
  },
});
