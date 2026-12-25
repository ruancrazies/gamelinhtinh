import type { CreatureMood } from './creatures';
import type { MonsterPose } from './pose';
import { smooth, stepCycle, type Limb, type Rig } from './Rig';

interface Leg extends Limb {
  readonly row: number;
  readonly side: 1 | -1;
  readonly beat: number;
}
const LEGS: readonly Leg[] = [0, 1, 2, 3].flatMap((row) =>
  (['L', 'R'] as const).map((s, k): Leg => ({
    upper: `leg${row}${s}`,
    lower: `knee${row}${s}`,
    end: `ankle${row}${s}`,
    row,
    side: k ? -1 : 1,
    // two alternating groups of four, with a slight ripple from back to front
    beat: ((row + k) % 2) * 0.5 + row * 0.045,
  })),
);
const step = { z: 0, y: 0 };
const { sin, min, max, PI } = Math;

/** The queen: the moves of her kind, plus rearing up to crash down, and shaking the abdomen to call the brood. */
export function poseSpiderQueen(rig: Rig, p: MonsterPose, mood: CreatureMood): void {
  poseSpider(rig, p, mood, QUEEN_MOVES[p.skill ?? ''] ?? 'bite', 1);
  mood.glow = p.state === 'windup' ? 1 + 1.6 * min(1, p.time / max(0.01, p.duration)) : 1 + 0.25 * sin((p.now + mood.seed) * 1.7);
}

export function poseGiantSpider(rig: Rig, p: MonsterPose, mood: CreatureMood): void {
  poseSpider(rig, p, mood, p.skill === 'to_nhen' ? 'web' : 'bite', 0);
}

type Move = 'bite' | 'web' | 'slam' | 'call' | 'pounce';
const QUEEN_MOVES: Readonly<Record<string, Move>> = {
  to_nhen: 'web', chua_mua_noc: 'web', chua_cuong_mua_noc: 'web', chua_dam_chan: 'slam', chua_goi_bay: 'call', chua_vo_moi: 'pounce',
};

/** Planted, staggered steps; raises its front legs to bite, its abdomen to shoot webs; dies curled up on its back. */
function poseSpider(rig: Rig, p: MonsterPose, mood: CreatureMood, move: Move, queen: 0 | 1): void {
  const t = p.now + mood.seed;
  const w = mood.walk;
  const u = min(1, p.time / max(0.01, p.duration));
  const cycle = (p.phase * 2.45) / (2 * PI);
  const web = move === 'web' || move === 'call';

  let threat = 0; // front legs up, fangs open
  let strike = 0;
  let spin = 0; // abdomen over the head
  let recoil = 0;
  let over = 0; // 0..1 turned on its back
  let curl = 0;
  let hide = 0;
  let rear = 0; // the whole body up on the back legs
  let crouch = 0;
  if (p.state === 'windup') {
    if (web) spin = smooth(0, 0.7, u);
    else if (move === 'slam') rear = smooth(0, 0.6, u) * (1 - smooth(0.9, 1, u));
    else if (move === 'pounce') crouch = smooth(0, 0.5, u);
    else threat = smooth(0, 0.7, u);
  } else if (p.state === 'dash') {
    strike = 1;
  } else if (p.state === 'recover') {
    if (queen && !p.skill) rear = smooth(0, 0.15, u) * (1 - smooth(0.7, 1, u)); // the roar between two stages
    else if (web) spin = 1 - smooth(0.1, 0.8, u);
    else if (move === 'slam') crouch = smooth(0, 0.08, u) * (1 - smooth(0.4, 1, u));
    else {
      strike = smooth(0, 0.15, u) * (1 - smooth(0.35, 1, u));
      threat = 1 - smooth(0, 0.18, u);
    }
  } else if (p.state === 'flinch') recoil = sin(PI * u);
  else if (p.state === 'knockdown') {
    over = smooth(0, 0.25, p.time) * (1 - smooth(p.duration - 0.45, p.duration, p.time));
    curl = over * 0.35;
  } else if (p.state === 'dead') {
    over = smooth(0, 0.35, p.time);
    curl = smooth(0.15, 1.1, p.time);
  } else if (p.state === 'hidden') hide = 1;
  threat = max(threat, rear);
  const calm = (1 - w) * (1 - max(threat, spin, over));

  rig.move('root', 0, (queen ? 1.62 : 1.13) * over + 0.25 * sin(PI * over), 0);
  rig.turn('root', 0, 0, PI * over);
  const bob = 0.018 * sin(t * 1.9) * calm + 0.02 * w * sin(cycle * 4 * PI);
  rig.move('body', 0.012 * w * sin(cycle * 2 * PI), bob + 0.1 * threat + 0.3 * rear - 0.24 * crouch - 0.06 * strike - 0.1 * recoil - 0.3 * hide - 0.05 * spin, 0.2 * strike - 0.12 * threat - 0.14 * recoil - 0.16 * crouch);
  rig.turn('body', -0.34 * threat - 0.3 * rear + 0.08 * crouch + 0.12 * strike + 0.24 * spin - 0.1 * recoil, 0.03 * w * sin(cycle * 2 * PI), 0);
  rig.turn('abdomen', 0.95 * spin + 0.14 * threat - 0.12 * strike - 0.16 * hide + 0.04 * sin(t * 1.4) * calm, 0.05 * w * sin(cycle * 2 * PI + 1) + (move === 'call' ? 0.22 * spin * sin(t * 21) : 0), 0);
  rig.scale('abdomen', 1 + 0.015 * sin(t * 2.6) + 0.05 * spin * sin(t * 26));
  const open = threat * 0.55 + 0.05 * (1 + sin(t * 2.1)) * calm;
  rig.turn('fangL', -0.75 * threat + 0.35 * strike, 0, open * 0.6);
  rig.turn('fangR', -0.75 * threat + 0.35 * strike, 0, -open * 0.6);
  rig.turn('palpL', -0.5 * threat + 0.18 * sin(t * 3.1) * (1 - over), 0, 0);
  rig.turn('palpR', -0.5 * threat + 0.18 * sin(t * 3.1 + 2) * (1 - over), 0, 0);
  rig.update();

  for (const l of LEGS) {
    const rest = rig.rest(l.end);
    stepCycle(cycle + l.beat, 0.58, step);
    let x = rest.x;
    let y = rest.y + step.y * 0.16 * w;
    let z = rest.z + step.z * 0.4 * w;
    if (calm > 0.5) {
      // now and then one leg feels its way
      const tap = smooth(0.96, 1, sin(t * 0.7 + l.row * 1.9 + l.side * 2.7)) * calm * (1 - hide);
      y += 0.07 * tap * (1 + sin(t * 9));
    }
    if (l.row === 0) {
      const wave = 0.05 * sin(t * 9 + l.side);
      y += (1.35 + wave) * threat;
      z += 0.12 * strike - 0.3 * threat;
      x *= 1 + 0.25 * threat;
    } else if (l.row === 1) {
      y += 0.35 * threat;
      z += 0.12 * threat;
    }
    if (hide) {
      x *= 0.78;
      z *= 0.8;
    }
    if (over > 0) {
      const jitter = p.state === 'knockdown' ? 0.12 * sin(t * 15 + l.row * 2 + l.side) : 0.02 * sin(t * 20 + l.row) * (1 - curl);
      x += (rest.x * (0.8 - 0.62 * curl) - x) * over;
      z += ((rest.z - 0.1) * (0.8 - 0.55 * curl) + 0.1 + jitter - z) * over;
      y += (0.12 + 0.12 * curl + jitter - y) * over;
    }
    rig.limb(l, x, y, z, 0);
  }
}
