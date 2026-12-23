import type { CreatureMood } from './creatures';
import type { MonsterPose } from './pose';
import { smooth, type Rig } from './Rig';

const LEVELS = ['level0', 'level1', 'level2', 'level3'] as const;
const { sin, sqrt, min, max, exp } = Math;

/** Heaves itself forward by stretching and slumping, swells before it spits, melts into a puddle when it dies. */
export function poseSlime(rig: Rig, p: MonsterPose, mood: CreatureMood): void {
  const t = p.now + mood.seed;
  const w = mood.walk;
  const u = min(1, p.time / max(0.01, p.duration));

  let tall = 1 + 0.035 * sin(t * 2.1) + w * 0.27 * sin(p.phase * 1.1);
  let swell = 1;
  let lean = w * (0.06 + 0.09 * sin(p.phase * 1.1 - 0.9));
  let sway = 0.012 * sin(t * 1.4);
  let melt = 0;
  mood.glow = 1 + 0.18 * sin(t * 2.4);
  if (p.state === 'windup' || p.state === 'dash') {
    const k = smooth(0, 0.85, u);
    tall += 0.24 * k;
    swell = 1 + 0.2 * k + 0.02 * sin(t * 38) * k;
    lean -= 0.07 * k;
    mood.glow += 1.5 * k;
  } else if (p.state === 'recover') {
    // spits forward, then rings like a struck jelly
    const ring = exp(-u * 4.5);
    tall -= 0.42 * ring * Math.cos(u * 17);
    lean += 0.16 * ring;
    mood.glow += 1.2 * ring;
  } else if (p.state === 'flinch') {
    const ring = 1 - u;
    tall -= 0.22 * ring;
    lean -= 0.12 * ring * Math.cos(u * 9);
    sway += 0.06 * ring * sin(u * 20);
  } else if (p.state === 'knockdown') {
    const flat = smooth(0, 0.18, p.time) * (1 - smooth(p.duration - 0.45, p.duration, p.time));
    tall += (0.42 + 0.05 * sin(t * 12) - tall) * flat;
  } else if (p.state === 'dead') {
    melt = smooth(0, 0.9, p.time);
    tall += (0.13 - tall) * melt;
    mood.glow = 1 - 0.85 * melt;
  }
  // jelly keeps its volume: taller means thinner
  const wide = min(1.5, swell / sqrt(max(0.3, tall)));
  const base = 1 + (wide - 1) * 0.55;
  // squashed flat, the upper body spreads no further than the puddle under it
  const flat = 1 - smooth(0.35, 0.8, tall);
  LEVELS.forEach((name, i) => {
    const y = rig.rest(name).y;
    const h = i / 3;
    // the top trails the bottom a little
    const lag = 0.015 * sin(t * 3.3 - i * 0.9);
    rig.move(name, sway * h * h * 3, y * (tall - 1) * (i ? 1 : 0.3), (lean + lag * (1 - melt)) * h * h * 1.6);
    const k = i === 0 ? base : wide + (base * 0.96 - wide) * flat;
    rig.scale(name, k, i === 0 ? 1 : max(0.3, tall), k);
  });
  rig.move('core', sway, 0.25 * (tall - 1) * 0.9, lean * 0.5);
  const beat = (1 + 0.05 * sin(t * 2.4)) * (1 + 0.12 * (swell - 1) * 5) * (1 - 0.6 * melt);
  rig.scale('core', beat, beat * min(1.15, max(0.35, tall)), beat);
}
