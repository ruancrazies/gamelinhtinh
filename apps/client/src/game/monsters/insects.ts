import { cyclesPerPhase } from './biped';
import type { CreatureMood } from './creatures';
import type { MonsterPose } from './pose';
import { smooth, stepCycle, type Limb, type Rig } from './Rig';

const { sin, min, max, PI } = Math;
const H = 0.8;
const REACH = 0.46;
const DUTY = 0.58;
const perPhase = cyclesPerPhase(H, REACH);
const step = { z: 0, y: 0 };
const LEGS: ReadonlyArray<Limb & { readonly row: number; readonly side: 1 | -1; readonly beat: number }> = [0, 1, 2].flatMap((row) =>
  (['L', 'R'] as const).map((s, k) => ({ upper: `leg${row}${s}`, lower: `knee${row}${s}`, end: `ankle${row}${s}`, row, side: k ? -1 : 1, beat: ((row + k) % 2) * 0.5 + row * 0.03 }) as const),
);

/** Three legs down at a time; drops its horn and heaves, or rears up with its wing cases open to spray. Dies on its back. */
export function poseBeetle(rig: Rig, p: MonsterPose, mood: CreatureMood): void {
  const t = p.now + mood.seed;
  const w = mood.walk;
  const u = min(1, p.time / max(0.01, p.duration));
  const cycle = p.phase * perPhase;
  const spray = p.skill === 'phun_axit';
  let [aim, heave, rear, jet, recoil, over, curl, hide, dash] = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  if (p.state === 'windup') spray ? (rear = smooth(0, 0.7, u)) : (aim = smooth(0, 0.7, u));
  else if (p.state === 'recover') {
    if (spray) {
      jet = smooth(0, 0.12, u) * (1 - smooth(0.45, 1, u));
      rear = 1 - smooth(0.05, 0.5, u);
    } else {
      heave = smooth(0, 0.16, u) * (1 - smooth(0.4, 1, u));
      aim = 1 - smooth(0, 0.14, u);
    }
  } else if (p.state === 'dash') [dash, aim] = [smooth(0, 0.12, u), 0.8];
  else if (p.state === 'flinch') recoil = sin(PI * u);
  else if (p.state === 'knockdown') {
    over = smooth(0, 0.25, p.time) * (1 - smooth(p.duration - 0.45, p.duration, p.time));
    curl = over * 0.3;
  } else if (p.state === 'dead') {
    over = smooth(0, 0.35, p.time);
    curl = smooth(0.15, 1, p.time);
  } else if (p.state === 'hidden') hide = 1;
  const up = 1 - over;
  const calm = (1 - w) * (1 - max(aim, rear, heave)) * up;

  rig.move('root', 0, 0.585 * over + 0.16 * sin(PI * over), 0);
  rig.turn('root', 0, 0, PI * over);
  const sway = w * up;
  rig.move('body', 0.008 * sway * sin(cycle * 2 * PI), (0.008 * sin(t * 1.7) * calm + 0.01 * sway * sin(cycle * 4 * PI) - 0.05 * aim + 0.05 * heave + 0.05 * rear - 0.05 * recoil - 0.13 * hide), (-0.07 * aim + 0.12 * heave - 0.08 * recoil + 0.08 * dash) * up);
  rig.turn('body', (0.13 * aim - 0.24 * heave - 0.32 * rear + 0.1 * jet - 0.1 * recoil) * up, 0.03 * sway * sin(cycle * 2 * PI), 0.025 * sway * sin(cycle * 2 * PI + 0.6));
  // horn: lowered to aim, thrown up to toss; laid forward when on its back
  rig.turn('head', 0.42 * aim - 0.5 * heave + 0.2 * rear + 0.18 * jet - 0.2 * recoil + 0.95 * over + 0.03 * sin(t * 1.3) * calm, 0.1 * sin(t * 0.6) * calm, 0);
  const open = 0.5 * rear + 0.35 * jet + 0.02 * jet * sin(t * 60) + 0.1 * recoil + 0.12 * curl;
  rig.turn('abdomen', -0.22 * rear + 0.2 * jet + 0.02 * sin(t * 2.3) * calm, 0, 0);
  for (const [s, side] of [['L', 1], ['R', -1]] as const) {
    rig.turn(`shell${s}`, -0.35 * open, side * 0.75 * open, side * 0.55 * open);
    rig.turn(`mandible${s}`, 0, side * (0.12 * sin(t * 4) * up + 0.5 * (rear + jet)), 0);
    rig.turn(`antenna${s}`, 0.2 * sin(t * 3.1 + side) * up, side * 0.2 * sin(t * 2.3), 0);
  }
  rig.update();
  for (const l of LEGS) {
    const rest = rig.rest(l.end);
    stepCycle(cycle + l.beat, DUTY, step);
    let x = rest.x;
    let y = rest.y + step.y * 0.07 * w;
    let z = rest.z + step.z * REACH * DUTY * w;
    if (l.row === 0) {
      y += 0.16 * rear * (1 + 0.15 * sin(t * 11 + l.side));
      z += 0.05 * heave;
    } else if (l.row === 2) z -= 0.04 * (aim + heave) * up;
    if (over > 0) {
      const kick = p.state === 'knockdown' ? 0.07 * sin(t * 16 + l.row * 2 + l.side) : 0.015 * sin(t * 20 + l.row) * (1 - curl);
      x += (rest.x * (0.85 - 0.45 * curl) - x) * over;
      y += (0.05 + 0.05 * curl + kick - y) * over;
      z += (rest.z * (0.85 - 0.4 * curl) + kick - z) * over;
    }
    rig.limb(l, x, y, z, 0);
  }
  mood.glow = 0.8 + 0.2 * sin(t * 2.2) + 1.1 * rear + 1.4 * jet;
}
