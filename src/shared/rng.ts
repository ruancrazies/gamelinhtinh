/**
 * Deterministic PRNG and 2D procedural noise helpers.
 * Pure TypeScript — zero external or DOM dependencies.
 */

export class SeededRNG {
  private state: number;

  constructor(seed: number) {
    this.state = (seed >>> 0) || 1;
  }

  /** Returns float in [0, 1) */
  next(): number {
    let t = (this.state += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  range(min: number, max: number): number {
    return min + this.next() * (max - min);
  }

  int(min: number, maxInclusive: number): number {
    return Math.floor(this.range(min, maxInclusive + 1));
  }

  pick<T>(items: readonly T[]): T {
    return items[Math.floor(this.next() * items.length)];
  }

  chance(p: number): boolean {
    return this.next() < p;
  }
}

export function hash2D(ix: number, iz: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

export function valueNoise2D(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = smoothstep(x - ix);
  const fz = smoothstep(z - iz);

  const a = hash2D(ix, iz, seed);
  const b = hash2D(ix + 1, iz, seed);
  const c = hash2D(ix, iz + 1, seed);
  const d = hash2D(ix + 1, iz + 1, seed);

  const ab = a + (b - a) * fx;
  const cd = c + (d - c) * fx;
  return ab + (cd - ab) * fz;
}

export function fbm2D(x: number, z: number, seed: number, octaves = 4): number {
  let amp = 0.5;
  let freq = 1.0;
  let sum = 0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * valueNoise2D(x * freq, z * freq, seed + i * 101);
    norm += amp;
    amp *= 0.5;
    freq *= 2.02;
  }
  return sum / norm;
}

// ---------------------------------------------------------------------------------------------
// Isotropic 2D Simplex Gradient Noise (zero axis-aligned square lattice artifacts!)
// ---------------------------------------------------------------------------------------------

const SIMPLEX_F2 = 0.5 * (Math.sqrt(3) - 1);
const SIMPLEX_G2 = (3 - Math.sqrt(3)) / 6;
const SIMPLEX_GRAD: readonly [number, number][] = [
  [1, 0], [0.8660254, 0.5], [0.5, 0.8660254], [0, 1],
  [-0.5, 0.8660254], [-0.8660254, 0.5], [-1, 0], [-0.8660254, -0.5],
  [-0.5, -0.8660254], [0, -1], [0.5, -0.8660254], [0.8660254, -0.5],
];

function simplexGradIdx(ix: number, iz: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) % 12;
}

/** Isotropic 2D Simplex noise returning roughly [0, 1] with zero square grid creases. */
export function simplex2D(x: number, z: number, seed: number): number {
  const s = (x + z) * SIMPLEX_F2;
  const i = Math.floor(x + s);
  const j = Math.floor(z + s);
  const t = (i + j) * SIMPLEX_G2;
  const x0 = x - (i - t);
  const z0 = z - (j - t);

  const i1 = x0 > z0 ? 1 : 0;
  const j1 = x0 > z0 ? 0 : 1;
  const x1 = x0 - i1 + SIMPLEX_G2;
  const z1 = z0 - j1 + SIMPLEX_G2;
  const x2 = x0 - 1 + 2 * SIMPLEX_G2;
  const z2 = z0 - 1 + 2 * SIMPLEX_G2;

  let n0 = 0;
  let t0 = 0.5 - x0 * x0 - z0 * z0;
  if (t0 > 0) {
    t0 *= t0;
    const g = SIMPLEX_GRAD[simplexGradIdx(i, j, seed)];
    n0 = t0 * t0 * (g[0] * x0 + g[1] * z0);
  }
  let n1 = 0;
  let t1 = 0.5 - x1 * x1 - z1 * z1;
  if (t1 > 0) {
    t1 *= t1;
    const g = SIMPLEX_GRAD[simplexGradIdx(i + i1, j + j1, seed)];
    n1 = t1 * t1 * (g[0] * x1 + g[1] * z1);
  }
  let n2 = 0;
  let t2 = 0.5 - x2 * x2 - z2 * z2;
  if (t2 > 0) {
    t2 *= t2;
    const g = SIMPLEX_GRAD[simplexGradIdx(i + 1, j + 1, seed)];
    n2 = t2 * t2 * (g[0] * x2 + g[1] * z2);
  }
  // Scale to ~[0, 1]
  return 0.5 + 0.5 * Math.max(-1, Math.min(1, 70 * (n0 + n1 + n2)));
}

/** Multi-octave rotated Simplex fBm in [0, 1] (rotates each octave by 36.87 deg to kill anisotropy). */
export function simplexFbm2D(x: number, z: number, seed: number, octaves = 3): number {
  let amp = 0.5;
  let sum = 0;
  let norm = 0;
  let px = x;
  let pz = z;
  for (let i = 0; i < octaves; i++) {
    sum += amp * simplex2D(px, pz, seed + i * 131);
    norm += amp;
    amp *= 0.5;
    // Rotate by (0.8, -0.6; 0.6, 0.8) and scale by 2.03
    const nx = (px * 0.8 - pz * 0.6) * 2.03 + 17.3;
    const nz = (px * 0.6 + pz * 0.8) * 2.03 - 11.9;
    px = nx;
    pz = nz;
  }
  return sum / norm;
}

/** Isotropic rotated Simplex ridged multifractal in [0, 1] (zero X/Z square creases). */
export function simplexRidged2D(x: number, z: number, seed: number, octaves = 3): number {
  let amp = 0.5;
  let sum = 0;
  let norm = 0;
  let px = x;
  let pz = z;
  for (let i = 0; i < octaves; i++) {
    const n = simplex2D(px, pz, seed + i * 149);
    const r = 1 - Math.abs(2 * n - 1);
    sum += r * r * amp;
    norm += amp;
    amp *= 0.5;
    const nx = (px * 0.8 - pz * 0.6) * 2.06 - 13.7;
    const nz = (px * 0.6 + pz * 0.8) * 2.06 + 19.1;
    px = nx;
    pz = nz;
  }
  return sum / norm;
}

const SOFT_RIDGE_EPS = 0.065;
const SOFT_RIDGE_MIN = Math.sqrt(SOFT_RIDGE_EPS);
const SOFT_RIDGE_SPAN = Math.sqrt(1 + SOFT_RIDGE_EPS) - SOFT_RIDGE_MIN;

/**
 * Low-frequency ridged multifractal whose octave 0 uses a smooth hyperbola (`sqrt(d^2 + eps)`)
 * plus gentle isotropic domain warp so 2-3 km macro ridges NEVER form straight C0 roof creases
 * (e.g. east [10] & north [12]), while octaves >= 1 keep crisp rotated rocky ridge detail.
 */
export function simplexRidgedSoftOct02D(x: number, z: number, seed: number, octaves = 3): number {
  let amp = 0.5;
  let sum = 0;
  let norm = 0;
  let px = x;
  let pz = z;
  for (let i = 0; i < octaves; i++) {
    let r: number;
    if (i === 0) {
      const wx = (simplex2D(px * 1.35 + 11.7, pz * 1.35 - 7.3, seed + 701) - 0.5) * 0.58;
      const wz = (simplex2D(px * 1.35 - 19.1, pz * 1.35 + 14.3, seed + 709) - 0.5) * 0.58;
      const n = simplex2D(px + wx, pz + wz, seed);
      const d = 2 * n - 1;
      r = 1 - (Math.sqrt(d * d + SOFT_RIDGE_EPS) - SOFT_RIDGE_MIN) / SOFT_RIDGE_SPAN;
    } else {
      const n = simplex2D(px, pz, seed + i * 149);
      r = 1 - Math.abs(2 * n - 1);
    }
    sum += r * r * amp;
    norm += amp;
    amp *= 0.5;
    const nx = (px * 0.8 - pz * 0.6) * 2.06 - 13.7;
    const nz = (px * 0.6 + pz * 0.8) * 2.06 + 19.1;
    px = nx;
    pz = nz;
  }
  return sum / norm;
}
