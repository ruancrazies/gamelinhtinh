import type { CreatureMood } from './creatures';
import { cyclesPerPhase } from './biped';
import type { MonsterPose } from './pose';
import { smooth, stepCycle, type Limb, type Rig } from './Rig';

const { sin, min, max, PI } = Math;
const LEGS: ReadonlyArray<Limb & { readonly beat: number }> = [
  ['FL', 0], ['FR', 0.5], ['BL', 0.58], ['BR', 0.08],
].map(([s, beat]) => ({ upper: `thigh${s}`, lower: `shin${s}`, end: `foot${s}`, beat: beat as number }));
const [REACH, DUTY] = [0.62, 0.44];
const PER_PHASE = cyclesPerPhase(1, REACH);
const FLOOR = 0.17; // height of the legs
const step = { z: 0, y: 0 };

/** A plain chest while it waits; awake it scuttles on four legs, gapes, and snaps shut on its prey. */
export function poseMimic(rig: Rig, p: MonsterPose, mood: CreatureMood): void {
  const t = p.now + mood.seed;
  const w = mood.walk;
  const u = min(1, p.time / max(0.01, p.duration));
  const cycle = p.phase * PER_PHASE;
  const beat = cycle * 2 * PI;
  let open = 0.56 + 0.05 * sin(t * 1.7) + 0.1 * w * sin(beat * 2);
  let awake = 1; // legs out, tongue out
  let lunge = 0;
  let rear = 0;
  let out = 0.85 + 0.1 * sin(t * 1.3);
  let recoil = 0;
  let fall = 0;
  if (p.state === 'hidden') {
    awake = 0;
    open = 0;
  } else if (p.state === 'windup') {
    rear = smooth(0, 0.7, u);
    open += 0.75 * rear;
    out += 0.25 * rear;
  } else if (p.state === 'recover') {
    lunge = smooth(0, 0.14, u) * (1 - smooth(0.45, 1, u));
    rear = 1 - smooth(0, 0.14, u);
    open = (open + 0.75) * (1 - smooth(0.05, 0.16, u)) + open * smooth(0.45, 0.85, u);
    out *= 1 - 0.8 * smooth(0.02, 0.14, u) * (1 - smooth(0.5, 0.9, u));
  } else if (p.state === 'dash') {
    lunge = 0.6;
    open += 0.4;
  } else if (p.state === 'flinch') {
    recoil = sin(PI * u);
    open -= 0.35 * recoil;
  } else if (p.state === 'knockdown') fall = smooth(0, 0.2, p.time) * (1 - smooth(p.duration - 0.45, p.duration, p.time));
  else if (p.state === 'dead') fall = smooth(0, 0.35, p.time);
  open += (1.05 - open) * fall;

  const up = awake * (1 - fall);
  const breath = 0.006 * sin(t * 2.1) * up;
  rig.move('body', 0, -FLOOR * (1 - up) - 0.02 * w * up + 0.022 * w * up * sin(beat * 2) + breath - 0.03 * rear + 0.05 * sin(PI * lunge), 0.2 * lunge - 0.07 * rear - 0.08 * recoil);
  rig.turn('body', (-0.14 * rear + 0.2 * lunge - 0.14 * recoil + 0.03 * w * sin(beat * 2 + 1)) * up, 0.05 * w * sin(beat) * up, (0.05 * w * sin(beat) + 0.05 * recoil) * up + 0.035 * fall);
  rig.turn('lid', -open);

  // the tongue licks about; when dead it hangs out over the edge
  const s = max(0.12, awake * out);
  rig.scale('tongue0', max(0.12, awake * 0.98), max(0.12, awake), s);
  if (!awake) rig.move('tongue0', 0, -0.06, -0.02);
  for (let i = 0; i < 6; i++) {
    const lick = (1 - fall) * awake;
    rig.turn(`tongue${i}`, lick * (0.13 * sin(t * 3.1 - i * 0.9) - 0.16 * rear - (i > 2 ? 0.12 * rear : 0)) + (i > 3 ? 0.1 * fall : -0.05 * fall), lick * 0.16 * sin(t * 2.2 - i * 0.7), 0);
  }
  mood.glow = awake * (1 - (p.state === 'dead' ? fall : 0)) * (0.85 + 0.15 * sin(t * 2.6) + 0.6 * rear);

  rig.update();
  if (!awake) {
    for (const l of LEGS) {
      rig.scale(l.upper, 0.01);
      rig.move(l.upper, 0, 0.12, 0);
    }
    return;
  }
  for (const l of LEGS) {
    const rest = rig.rest(l.end);
    stepCycle(cycle + l.beat, DUTY, step);
    const side = Math.sign(rest.x);
    const front = Math.sign(rest.z + 0.005);
    rig.limb(
      l,
      rest.x + side * 0.12 * fall,
      rest.y + step.y * 0.06 * w * up,
      rest.z + step.z * REACH * DUTY * w * up + front * 0.05 * fall + 0.07 * lunge,
      step.y * 0.4 * w * up,
    );
  }
}
