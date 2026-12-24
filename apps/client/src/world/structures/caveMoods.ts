/** Colours, lamps and air of every chamber of a natural cave; between chambers they melt into each other. */
import * as THREE from 'three';
import type { CaveModule } from '@shared/structures';

export type Lamp = 'torch' | 'lantern' | 'candle' | 'mushroom' | 'crystal';

interface MoodSpec {
  rock: number;
  floor: number;
  /** Light that reaches every corner. */
  ambient: number;
  /** What far walls fade to, and how fast (1/m). */
  fog: number;
  density: number;
  lamp: Lamp;
  light: number;
  /** Metres of wall between two lamps. */
  every: number;
  /** Ground mist, 0..1. */
  mist: number;
}

const M = (rock: number, floor: number, ambient: number, fog: number, density: number, lamp: Lamp, light: number, every: number, mist = 0): MoodSpec => ({ rock, floor, ambient, fog, density, lamp, light, every, mist });

const DEFAULT = M(0x8a7a66, 0x75664f, 0xe8d2b4, 0x1d150e, 0.016, 'torch', 0xffa850, 10.5);
const MOODS: Record<string, MoodSpec> = {
  tram_buon: M(0x967b5c, 0x867050, 0xffe0b4, 0x2a1d10, 0.01, 'lantern', 0xffbe6a, 7),
  hang_nhot: M(0x66786e, 0x54655a, 0x8ce0cc, 0x0b2420, 0.02, 'mushroom', 0x48f0c8, 5.5, 0.35),
  hoc_nhot: M(0x62785a, 0x4e6048, 0xa8e0a0, 0x10220e, 0.02, 'mushroom', 0xa0f070, 4.5, 0.2),
  mo_kobold: M(0x86685a, 0x6c5244, 0xf0c49c, 0x24140a, 0.015, 'lantern', 0xffa04a, 9),
  ham_mo: M(0x737a82, 0x5c6268, 0xa8c4dc, 0x0f1a22, 0.022, 'candle', 0x90ffc4, 6.5, 0.9),
  sanh_tuong: M(0x8f867a, 0x787066, 0xe0d4c4, 0x1b1612, 0.012, 'torch', 0xffb464, 9),
  kho_bau: M(0x958260, 0x82704e, 0xffe0a0, 0x2a1c08, 0.013, 'torch', 0xffd27a, 7),
  dai_dong: M(0x78728a, 0x625c70, 0xb4a8ea, 0x171028, 0.015, 'crystal', 0xbc88ff, 6.5, 0.75),
  hoc_toi: M(0x626a78, 0x50586a, 0x90b0f0, 0x0a1122, 0.026, 'mushroom', 0x68a8ff, 5, 0.5),
};

const WHITE = new THREE.Color(0xffffff);

export interface Mood {
  rock: THREE.Color;
  floor: THREE.Color;
  ambient: THREE.Color;
  fog: THREE.Color;
  density: number;
  mist: number;
  /** The nearest chamber decides about the lamps. */
  main: Omit<MoodSpec, 'rock' | 'floor'>;
}

interface Source { x: number; z: number; rx: number; rz: number; spec: MoodSpec; rock: THREE.Color; floor: THREE.Color; ambient: THREE.Color; fog: THREE.Color }

export class CaveMoods {
  private readonly sources: Source[] = [];

  constructor(cave: CaveModule) {
    for (const r of cave.rooms) {
      if (r.shape?.k !== 'chamber') continue;
      const spec = MOODS[r.id] ?? DEFAULT;
      const c = (h: number): THREE.Color => new THREE.Color(h);
      this.sources.push({ x: r.shape.x, z: r.shape.z, rx: r.shape.rx, rz: r.shape.rz, spec, rock: c(spec.rock), floor: c(spec.floor), ambient: c(spec.ambient).lerp(WHITE, 0.65), fog: c(spec.fog) });
    }
  }

  /** `out` is overwritten and returned. */
  at(x: number, z: number, out: Mood = emptyMood()): Mood {
    let sum = 0;
    let best = -1;
    for (const c of [out.rock, out.floor, out.ambient, out.fog]) c.setRGB(0, 0, 0);
    out.density = out.mist = 0;
    for (const s of this.sources) {
      const q = Math.hypot((x - s.x) / s.rx, (z - s.z) / s.rz);
      const w = Math.exp(-Math.max(0, (q - 0.85) * Math.min(s.rx, s.rz)) / 2.6) + 1e-6;
      sum += w;
      add(out.rock, s.rock, w);
      add(out.floor, s.floor, w);
      add(out.ambient, s.ambient, w);
      add(out.fog, s.fog, w);
      out.density += s.spec.density * w;
      out.mist += s.spec.mist * w;
      if (w > best) [best, out.main] = [w, s.spec];
    }
    for (const c of [out.rock, out.floor, out.ambient, out.fog]) c.multiplyScalar(1 / sum);
    out.density /= sum;
    out.mist /= sum;
    return out;
  }
}

const add = (a: THREE.Color, b: THREE.Color, w: number): void => { a.r += b.r * w; a.g += b.g * w; a.b += b.b * w; };

export const emptyMood = (): Mood => ({ rock: new THREE.Color(), floor: new THREE.Color(), ambient: new THREE.Color(), fog: new THREE.Color(), density: 0, mist: 0, main: DEFAULT });
