/** Motion shared by the four-legged species. How a blow looks follows the skill being used. */
import { cyclesPerPhase, tail } from './biped';
import type { CreatureMood } from './creatures';
import type { MonsterPose } from './pose';
import { smooth, stepCycle, type Limb, type Rig } from './Rig';

const { sin, cos, min, PI } = Math;

export type QuadMove = 'bite' | 'pounce' | 'claw' | 'slam' | 'gore' | 'breath' | 'howl' | 'tail' | 'aim';
const MOVES: Readonly<Record<string, QuadMove>> = {
  can_xe: 'bite', nhay_vo: 'pounce', vuot: 'claw', dam_manh: 'slam', huc: 'gore', hoi_tho_lua: 'breath', hoa_cau_q: 'breath',
  cong_kich_bay: 'howl', tieng_thet: 'howl', cuong_hoa: 'howl', dong_bang: 'breath', tu_linh_trieu: 'howl', gam_bao: 'howl', song_than: 'slam', ban_gai: 'tail', noc_doc: 'tail', mui_ten: 'aim',
};

/** What a species' `extra` needs to know about this frame. All amounts run 0..1. */
export interface QuadFrame {
  readonly t: number;
  readonly walk: number;
  readonly beat: number;
  readonly move: QuadMove;
  readonly wind: number;
  readonly strike: number;
  readonly recoil: number;
  readonly fall: number;
  readonly calm: number;
  /** How far the front of the body is tipped up, radians. */
  readonly rear: number;
  readonly jaw: number;
}

export interface QuadStyle {
  /** Metres covered by one step cycle. */
  readonly reach: number;
  readonly duty: number;
  /** How high the feet lift, metres. */
  readonly lift: number;
  readonly gait: 'walk' | 'trot' | 'bound';
  /** Body sinks by this share of its height: standing, moving. */
  readonly crouch: readonly [number, number];
  /** Blow without a skill of its own. */
  readonly basic: QuadMove;
  /** Half the thickness of the body, metres: how high it lies on its side. */
  readonly lying: number;
  /** Head carried lower (+) or higher (-) on the move, radians. */
  readonly stoop?: number;
  readonly jawOpen?: number;
  /** Bones, how high it is held, how far it swings. */
  readonly tail?: { readonly bones: number; readonly lift: number; readonly sway: number };
  readonly extra?: (rig: Rig, f: QuadFrame, mood: CreatureMood) => void;
}

interface Leg extends Limb {
  readonly front: boolean;
  readonly side: 1 | -1;
}
const LEGS: readonly Leg[] = [
  { upper: 'armL', lower: 'forearmL', end: 'handL', front: true, side: 1 },
  { upper: 'armR', lower: 'forearmR', end: 'handR', front: true, side: -1 },
  { upper: 'thighL', lower: 'shinL', end: 'footL', front: false, side: 1 },
  { upper: 'thighR', lower: 'shinR', end: 'footR', front: false, side: -1 },
];
const BEATS = { walk: [0, 0.5, 0.75, 0.25], trot: [0, 0.5, 0.46, 0.96], bound: [0, 0.14, 0.55, 0.67] } as const;
const step = { z: 0, y: 0 };

export function quadruped(height: number, s: QuadStyle): (rig: Rig, p: MonsterPose, mood: CreatureMood) => void {
  const perPhase = cyclesPerPhase(height, s.reach);
  const beats = BEATS[s.gait];
  const H = height;
  return (rig, p, mood) => {
    const t = p.now + mood.seed;
    const w = mood.walk;
    const u = min(1, p.time / Math.max(0.01, p.duration));
    const cycle = p.phase * perPhase;
    const beat = cycle * 2 * PI;
    const move = (p.skill && MOVES[p.skill]) || s.basic;
    let [wind, strike, recoil, fall, dash, hide] = [0, 0, 0, 0, 0, 0];
    if (p.state === 'windup') wind = smooth(0, 0.8, u);
    else if (p.state === 'recover') {
      strike = smooth(0, 0.14, u) * (1 - smooth(0.4, 1, u));
      wind = 1 - smooth(0, 0.14, u);
    } else if (p.state === 'dash') dash = smooth(0, 0.15, u);
    else if (p.state === 'flinch') recoil = sin(PI * u);
    else if (p.state === 'knockdown') fall = smooth(0, 0.22, p.time) * (1 - smooth(p.duration - 0.5, p.duration, p.time));
    else if (p.state === 'dead') fall = smooth(0, 0.4, p.time);
    else if (p.state === 'hidden') hide = 1;
    const up = 1 - fall;
    const calm = (1 - w) * (1 - wind) * (1 - strike) * (1 - hide) * up;

    let rear = 0; // front of the body tipped up, radians
    let sink = 0;
    let lunge = 0;
    let neck = 0; // + raises the head
    let jaw = (s.jawOpen ?? 0.04) + 0.03 * sin(t * 2.1) * calm;
    let paw = 0; // right front paw raised, then raked across
    let rake = 0;
    let whip = 0;
    if (move === 'bite') {
      sink = 0.05 * wind + 0.02 * strike;
      lunge = 0.14 * strike - 0.07 * wind;
      neck = 0.22 * wind - 0.2 * strike;
      jaw += 0.6 * wind;
    } else if (move === 'pounce') {
      sink = 0.13 * wind;
      lunge = 0.22 * strike - 0.08 * wind;
      rear = 0.42 * strike - 0.08 * wind;
      neck = 0.12 * wind - 0.1 * strike;
      jaw += 0.3 * wind + 0.5 * strike;
    } else if (move === 'claw') {
      rear = 0.34 * wind + 0.1 * strike;
      lunge = 0.1 * strike - 0.05 * wind;
      paw = wind;
      rake = strike;
      jaw += 0.4 * wind + 0.2 * strike;
    } else if (move === 'slam') {
      rear = 0.95 * wind;
      sink = 0.07 * strike;
      lunge = 0.06 * strike;
      neck = -0.15 * strike;
      jaw += 0.55 * wind + 0.3 * strike;
    } else if (move === 'gore') {
      sink = 0.05 * wind;
      neck = 0.42 * strike - 0.5 * wind;
      lunge = 0.15 * strike - 0.08 * wind;
      jaw += 0.12 * wind + 0.3 * strike;
    } else if (move === 'breath') {
      sink = 0.03 * wind + 0.03 * strike;
      neck = 0.42 * wind - 0.12 * strike;
      lunge = 0.05 * strike - 0.05 * wind;
      jaw += 0.2 * wind + 0.75 * strike;
    } else if (move === 'howl') {
      sink = 0.03 * wind;
      neck = 0.65 * (wind + strike);
      jaw += 0.4 * (wind + strike);
    } else if (move === 'aim') lunge = -0.02 * strike;
    else {
      sink = 0.07 * wind;
      neck = -0.1 * wind;
      whip = strike;
      jaw += 0.3 * wind;
    }
    neck += 0.2 * recoil - 0.35 * dash * (s.basic === 'gore' ? 1 : 0.4) - (s.stoop ?? 0) * w - 0.25 * hide;
    sink += (s.crouch[0] + (s.crouch[1] - s.crouch[0]) * w) + 0.03 * recoil + 0.05 * dash + 0.16 * hide;
    jaw += 0.4 * recoil + 0.3 * fall + 0.3 * dash;

    // falls over onto its left side
    rig.move('root', 0, s.lying * fall + 0.06 * H * sin(PI * fall), 0);
    rig.turn('root', 0, 0, 1.5 * fall);
    const flex = (s.gait === 'bound' ? 0.1 : 0.03) * w * sin(beat + 0.4);
    const roll = s.gait === 'walk' ? 0.045 * w * sin(beat) : 0;
    rig.move('hips', 0, H * ((-sink + 0.014 * w * sin(beat * 2 + 0.6)) * up), H * (lunge - 0.05 * recoil));
    rig.turn('hips', -0.8 * rear + flex - 0.06 * recoil, 0.05 * w * cos(beat), roll);
    rig.turn('spine', -0.12 * rear - flex * 1.4, -0.05 * w * cos(beat) + 0.1 * recoil, 0);
    rig.turn('chest', -0.08 * rear + flex * 0.5, 0.1 * recoil + 0.12 * paw - 0.2 * rake, -roll);
    rig.scale('spine', 1 + 0.014 * sin(t * 2.2) * up);
    const look = calm * (0.3 * sin(t * 0.5) + 0.08 * sin(t * 1.4));
    rig.turn('neck', 0.5 * rear - 0.6 * neck + 0.25 * fall - flex * 0.6, look * 0.5 - 0.25 * recoil, 0);
    rig.turn('head', 0.42 * rear - 0.4 * neck - flex * 0.4 + calm * 0.05 * sin(t * 0.9), look * 0.5, 0);
    rig.turn('jaw', jaw);
    if (s.tail) {
      const { bones, lift, sway } = s.tail;
      tail(rig, bones, (lift + 0.35 * w * (1 - lift) * 0.5 + 0.5 * recoil + 0.9 * whip) * up + 0.6 * rear, sway * (0.5 + 0.7 * w + 2 * whip) * up, 1.5 + 3 * w, t);
    }
    s.extra?.(rig, { t, walk: w, beat, move, wind, strike, recoil, fall, calm, rear, jaw }, mood);
    rig.update();

    const lifted = smooth(0.05, 0.3, rear);
    const turn = 0.95 * rear;
    const pivot = rig.rest('hips');
    const stride = s.reach * s.duty;
    LEGS.forEach((l, i) => {
      const ground = l.front ? l.end : l.side > 0 ? 'toeL' : 'toeR';
      const rest = rig.rest(ground);
      stepCycle(cycle + beats[i], s.duty, step);
      let x = rest.x * (1 + 0.15 * hide);
      let y = rest.y + step.y * s.lift * w * up;
      let z = rest.z + step.z * stride * w * up;
      let pitch = (step.y * 0.6 - step.z * 0.35) * w * up;
      if (dash) {
        // stretched out in full gallop
        const s2 = sin(t * 17 + i * 0.6);
        z += H * dash * (0.14 * s2 + (l.front ? 0.07 : -0.05));
        y += H * dash * 0.09 * Math.max(0, cos(t * 17 + i * 0.6));
        pitch += 0.4 * dash * Math.max(0, cos(t * 17 + i * 0.6));
      }
      if (l.front && (lifted || paw || rake)) {
        const [ry, rz] = [rest.y - pivot.y, rest.z - pivot.z];
        const up1 = l.side < 0 ? Math.max(lifted, paw, rake) : lifted;
        // hangs from the raised chest, folded a little
        const hy = pivot.y + ry * cos(turn) * 0.78 + rz * sin(turn) - H * sink;
        const hz = pivot.z + rz * cos(turn) - ry * sin(turn) * 0.75 + H * lunge;
        y += (hy - y) * up1;
        z += (hz - z) * up1;
        pitch += 0.75 * up1;
        if (l.side < 0) {
          y += H * (0.3 * paw - 0.05 * rake);
          z += H * (0.05 * paw + 0.26 * rake);
          x += H * (-0.12 * paw + 0.2 * rake);
          pitch -= 0.9 * paw;
        } else x += H * 0.05 * lifted;
        if (move === 'slam') {
          y += H * 0.16 * wind;
          z += H * 0.1 * wind;
          pitch -= 0.8 * wind;
        }
      }
      if (fall) {
        const kick = p.state === 'knockdown' ? 0.04 * H * sin(t * 13 + i * 1.7) : 0;
        x += (rest.x * 0.7 - x) * fall;
        y += (rest.y + H * (0.09 + 0.03 * l.side) + kick - y) * fall;
        z += (rest.z + H * (l.front ? 0.07 : -0.05) + kick - z) * fall;
        pitch += 0.5 * fall;
      }
      if (l.front) rig.limb(l, x, y, z, pitch);
      else {
        // the heel rolls over a paw that stays flat
        const hock = rig.rest(l.end);
        const [dy, dz] = [hock.y - rest.y, hock.z - rest.z];
        rig.limb(l, x + hock.x - rest.x, y + dy * cos(pitch) - dz * sin(pitch), z + dy * sin(pitch) + dz * cos(pitch), pitch);
        rig.turn(ground, -pitch + step.y * 0.7 * w * up);
      }
    });
  };
}
