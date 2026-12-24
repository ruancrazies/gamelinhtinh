/** Motion shared by the two-legged species; each passes a style and may add its own touches (tail, wings, loose arm). */
import type { CreatureMood } from './creatures';
import type { MonsterPose } from './pose';
import { smooth, stepCycle, type Limb, type Rig } from './Rig';

const { sin, cos, min, max, sqrt, PI } = Math;

/** Everything a species' `extra` needs to know about this frame. All amounts run 0..1. */
export interface BipedFrame {
  readonly t: number;
  readonly walk: number;
  /** Step cycle, radians. */
  readonly beat: number;
  /** Drawing back for the blow, and the blow itself. */
  readonly wind: number;
  readonly strike: number;
  readonly recoil: number;
  readonly fall: number;
  /** Lying in wait. */
  readonly hide: number;
  readonly dash: number;
  readonly dead: boolean;
  readonly skill?: string;
}

export type BipedAttack = 'claws' | 'grab' | 'chop' | 'slash' | 'smash' | 'punch' | 'cast' | 'roar';

export interface BipedStyle {
  /** Metres covered by one full step cycle (both feet). */
  readonly reach: number;
  readonly duty: number;
  /** How high the feet lift, metres. */
  readonly lift: number;
  /** Hips sink by this much, metres: standing, walking. */
  readonly crouch: readonly [number, number];
  /** Body leans forward, radians: standing, walking. */
  readonly lean: readonly [number, number];
  readonly armSwing: number;
  readonly attack: BipedAttack;
  /** Other blows for certain skills. */
  readonly moves?: Readonly<Record<string, BipedAttack>>;
  /** Breathing, 0 for the dead and for stone. */
  readonly breath: number;
  /** Thickness lying down: keeps the back above ground, metres. */
  readonly lying: number;
  /** Falls on its face instead of its back. */
  readonly forward?: boolean;
  /** Hips sink by this much while hiding, metres. */
  readonly hideCrouch?: number;
  /** Head wanders at rest, radians. */
  readonly gaze?: number;
  readonly jawOpen?: number;
  readonly extra?: (rig: Rig, f: BipedFrame, mood: CreatureMood) => void;
}

const LEGS: ReadonlyArray<Limb & { readonly beat: number }> = [
  { upper: 'thighL', lower: 'shinL', end: 'footL', beat: 0 },
  { upper: 'thighR', lower: 'shinR', end: 'footR', beat: 0.5 },
];
const step = { z: 0, y: 0 };

/** Step cycles per radian of walk phase, so that planted feet stay put (`MonsterManager` advances the phase by distance). */
export const cyclesPerPhase = (height: number, reach: number): number => max(0.6, sqrt(height)) / (4 * reach);

export function biped(height: number, s: BipedStyle): (rig: Rig, p: MonsterPose, mood: CreatureMood) => void {
  const perPhase = cyclesPerPhase(height, s.reach);
  return (rig, p, mood) => {
    const t = p.now + mood.seed;
    const w = mood.walk;
    const u = min(1, p.time / max(0.01, p.duration));
    const cycle = p.phase * perPhase;
    const beat = cycle * 2 * PI;
    let wind = 0;
    let strike = 0;
    let recoil = 0;
    let fall = 0;
    let hide = 0;
    let dash = 0;
    if (p.state === 'windup') wind = smooth(0, 0.8, u);
    else if (p.state === 'recover') {
      strike = smooth(0, 0.14, u) * (1 - smooth(0.4, 1, u));
      wind = 1 - smooth(0, 0.12, u);
    } else if (p.state === 'dash') dash = smooth(0, 0.15, u);
    else if (p.state === 'flinch') recoil = sin(PI * u);
    else if (p.state === 'knockdown') fall = smooth(0, 0.25, p.time) * (1 - smooth(p.duration - 0.5, p.duration, p.time));
    else if (p.state === 'dead') fall = smooth(0, 0.45, p.time);
    else if (p.state === 'hidden') hide = 1;
    const up = 1 - fall;
    const calm = (1 - w) * (1 - wind) * (1 - strike) * up * (1 - hide);
    const breath = s.breath * sin(t * 1.9) * up;
    const f: BipedFrame = { t, walk: w, beat, wind, strike, recoil, fall, hide, dash, dead: p.state === 'dead', skill: p.skill };

    const tip = s.forward ? 1 : -1;
    rig.move('root', 0, s.lying * fall + 0.05 * height * sin(PI * fall), -tip * 0.32 * height * fall);
    rig.turn('root', tip * 1.5 * fall, 0, 0);
    const sink = (s.crouch[0] + (s.crouch[1] - s.crouch[0]) * w + (s.hideCrouch ?? 0) * hide + height * (0.035 * wind + 0.05 * strike + 0.03 * recoil + 0.05 * dash)) * up;
    const lean = (s.lean[0] + (s.lean[1] - s.lean[0]) * w - 0.16 * wind + 0.34 * strike - 0.24 * recoil + 0.55 * dash) * up;
    const sway = w * up;
    rig.move('hips', 0.012 * height * sway * sin(beat), -sink + 0.012 * height * sway * cos(beat * 2 + 0.5), height * (0.05 * strike - 0.03 * wind - 0.04 * recoil));
    rig.turn('hips', lean * 0.35, 0.1 * sway * cos(beat), 0.04 * sway * sin(beat));
    const attack = (p.skill && s.moves?.[p.skill]) || s.attack;
    const twist = attack === 'grab' || attack === 'roar' ? 0 : -0.42 * wind + 0.5 * strike;
    rig.turn('spine', lean * 0.35 + 0.012 * breath, twist * 0.4 - 0.08 * sway * cos(beat), 0);
    rig.turn('chest', lean * 0.3 - 0.02 * breath, twist * 0.6 - 0.1 * sway * cos(beat) + 0.2 * recoil, 0);
    rig.scale('chest', 1 + 0.012 * breath);
    // eyes stay on the target whatever the body does
    const look = calm * (s.gaze ?? 0.25) * sin(t * 0.6) * smooth(0.1, 0.6, sin(t * 0.31) * sin(t * 0.31));
    rig.turn('neck', -lean * 0.45 + (s.forward ? -0.55 : 0.15) * fall, look * 0.5 - twist * 0.5, 0);
    rig.turn('head', -lean * 0.45 - (s.forward ? 0.45 * fall : 0) - 0.25 * recoil + 0.03 * breath - (attack === 'roar' ? 0.35 * (wind + strike) : 0), look * 0.6 - twist * 0.45, 0);
    rig.turn('jaw', (s.jawOpen ?? 0.05) + 0.4 * wind + 0.3 * strike + 0.4 * recoil + 0.25 * fall);

    arms(rig, s, attack, f, sway);
    s.extra?.(rig, f, mood);
    rig.update();
    const stride = s.reach * s.duty;
    for (const l of LEGS) {
      const rest = rig.rest(l.end);
      stepCycle(cycle + l.beat, s.duty, step);
      const side = Math.sign(rest.x);
      const planted = (0.09 * wind - 0.05 * recoil) * height * -side + 0.1 * height * strike * -side;
      const x = rest.x * (1 + 0.25 * hide - 0.1 * w) ;
      const y = rest.y + (step.y * s.lift * w) * up + fall * 0.02 * height * (1 + side);
      const z = rest.z + (step.z * stride * w + (1 - w) * planted) * up - dash * 0.2 * height * (side > 0 ? 1 : 0.4);
      rig.limb(l, x, y + dash * 0.1 * height, z, (step.y * 0.55 * w + 0.7 * dash) * up);
    }
  };
}

/** -X swings an arm forwards and up; `out` spreads both arms. */
function arms(rig: Rig, s: BipedStyle, attack: BipedAttack, f: BipedFrame, sway: number): void {
  const { wind, strike, recoil, fall, dash, t } = f;
  const swing = s.armSwing * sway * sin(f.beat);
  const idle = 0.03 * sin(t * 1.3) * (1 - f.fall) * (s.breath ? 1 : 0.4);
  let [lx, ly, lz] = [swing + idle, 0, 0.1 * recoil + 0.5 * fall];
  let [rx, ry, rz] = [-swing + idle, 0, -0.1 * recoil - 0.55 * fall];
  let [le, re] = [-0.12 * sway * (1 - sin(f.beat)), -0.12 * sway * (1 + sin(f.beat))];
  lx -= 0.35 * recoil;
  rx -= 0.35 * recoil;
  if (attack === 'claws') {
    // both arms open wide, then rake inwards one after the other
    rx += -1.9 * wind - 0.9 * strike;
    rz -= 0.75 * wind - 0.35 * strike;
    re -= 0.7 * wind + 0.2 * strike;
    lx += -0.9 * wind - 1.0 * strike;
    lz += 0.6 * wind - 0.3 * strike;
    le -= 0.8 * wind + 0.3 * strike;
  } else if (attack === 'grab') {
    lx -= 1.25 * wind + 1.35 * strike;
    rx -= 1.45 * wind + 1.35 * strike;
    lz += 0.2 * wind - 0.2 * strike;
    rz -= 0.2 * wind - 0.2 * strike;
    le -= 0.15 * wind;
    re -= 0.3 * wind;
  } else if (attack === 'chop') {
    rx += -2.7 * wind - 0.75 * strike;
    re -= 0.7 * wind + 0.1 * strike;
    rz -= 0.15 * wind;
    lx += -0.6 * wind + 0.4 * strike;
    le -= 0.6 * wind;
  } else if (attack === 'slash') {
    rx += -1.7 * wind - 1.15 * strike;
    rz -= 0.95 * wind - 0.55 * strike;
    re -= 0.9 * wind + 0.05 * strike;
    lx -= 0.55 * wind + 0.2 * strike;
    le -= 0.75 * wind + 0.3 * strike;
  } else if (attack === 'smash') {
    lx -= 2.75 * wind + 0.8 * strike;
    rx -= 2.75 * wind + 0.8 * strike;
    lz -= 0.25 * wind;
    rz += 0.25 * wind;
    le -= 0.55 * wind;
    re -= 0.55 * wind;
  } else if (attack === 'roar') {
    // chest out, arms flung wide
    const k = wind + strike;
    lx -= 0.35 * k;
    rx -= 0.35 * k;
    lz += 0.85 * k;
    rz -= 0.85 * k;
    le -= 1.0 * k;
    re -= 0.7 * k;
  } else if (attack === 'cast') {
    // flame gathered beside the head, then flung
    rx -= 1.5 * wind + 1.45 * strike;
    rz -= 0.7 * wind - 0.2 * strike;
    re -= 1.15 * wind + 0.05 * strike;
    lx -= 0.5 * wind - 0.5 * strike;
    le -= 0.8 * wind;
  } else {
    rx += 0.5 * wind - 1.45 * strike;
    re -= 1.7 * wind + 0.1 * strike;
    lx -= 0.6 * wind;
    le -= 1.3 * wind + 0.6 * strike;
  }
  lx += 0.9 * dash;
  rx += 0.9 * dash;
  ly += 0;
  ry += 0;
  rig.turn('armL', lx, ly, lz);
  rig.turn('armR', rx, ry, rz);
  rig.turn('forearmL', le, 0, 0);
  rig.turn('forearmR', re, 0, 0);
}

/** Swings a chain of tail bones; positive `lift` raises it. */
export function tail(rig: Rig, bones: number, lift: number, sway: number, speed: number, t: number): void {
  for (let i = 0; i < bones; i++) rig.turn(`tail${i}`, lift * (i === 0 ? 1 : 0.35), sway * (0.4 + i * 0.25) * sin(t * speed - i * 0.8), 0);
}
