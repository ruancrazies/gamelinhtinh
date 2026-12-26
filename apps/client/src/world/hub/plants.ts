/** Where the plants of Hub City stand. They are drawn by the pools of `BiomePropStreamer`, like the plants of the regions. */
import * as THREE from 'three';
import { SeededRNG } from '@shared/rng';
import { getFountainLakeSignedDistance, getRiverBankSignedDistance, getSurfaceKind, getTerrainHeight } from '@shared/terrainMath';
import type { TreeSpec } from '@shared/types';
import type { PropInstanceRec, StaticPlants } from '../BiomePropStreamer';
import type { TreeSpecies } from '../ForestTreeBuilder';

const lin = (r: number, g: number, b: number): THREE.Color => new THREE.Color(r, g, b);

/** Petals and autumn leaves: the crown takes this colour instead of tinting its green (see `CROWN_TINT_GLSL`). */
const dyed = (r: number, g: number, b: number): THREE.Color => new THREE.Color(r, g, 1.1 + b);

/** Leaf tints of the four kinds of town trees: green crown, slender tree, blossom, golden maple. */
const KINDS: ReadonlyArray<{ species: readonly TreeSpecies[]; size: number; tints: readonly THREE.Color[] }> = [
  { species: ['oak', 'oak', 'birch'], size: 0.66, tints: [lin(0.7, 0.8, 0.3), lin(0.84, 0.88, 0.32), lin(0.6, 0.74, 0.3)] },
  { species: ['birch', 'spruce', 'birch'], size: 0.68, tints: [lin(0.46, 0.6, 0.3), lin(0.54, 0.68, 0.32)] },
  { species: ['oak', 'birch'], size: 0.58, tints: [dyed(0.96, 0.4, 0.56), dyed(1, 0.52, 0.68), dyed(0.9, 0.32, 0.46)] },
  { species: ['oak', 'birch'], size: 0.62, tints: [dyed(0.96, 0.44, 0.05), dyed(0.94, 0.3, 0.05), dyed(0.9, 0.54, 0.07)] },
];
const GRASS = [lin(1.35, 1.7, 0.6), lin(1.6, 1.85, 0.62), lin(1.15, 1.55, 0.56)];
const WHEAT = [lin(3.0, 3.0, 0.7), lin(3.4, 3.3, 0.8), lin(2.6, 2.4, 0.55)];
const BUSH = [lin(0.62, 0.72, 0.28), lin(0.78, 0.84, 0.32), lin(0.52, 0.66, 0.28)];

export function hubPlants(trees: readonly TreeSpec[], seed: number): StaticPlants {
  const out: StaticPlants = { x: 0, z: 0, reach: 420, trees: [], shrubs: [], turf: [], grass: [], reeds: [] };
  const rng = new SeededRNG(seed + 404);
  const rec = (x: number, y: number, z: number, scale: number, tint?: THREE.Color): PropInstanceRec =>
    ({ x, y, z, rotY: rng.range(0, Math.PI * 2), tiltX: 0, tiltZ: 0, scale, variant: 0, tintIdx: Math.floor(rng.range(0, 2.99)), prio: rng.next(), tint });

  for (const t of trees) {
    // blossom stays in the park and the outskirts, the avenue is green
    const kind = t.isHero || (t.variant === 2 && Math.abs(t.x) < 15 && t.z < 10) ? 0 : t.variant;
    const k = KINDS[kind];
    const sp = t.isHero ? 'oak' : rng.pick(k.species);
    out.trees.push({ sp, r: { ...rec(t.x, t.y - 0.06, t.z, t.scale * k.size * rng.range(0.92, 1.1), rng.pick(k.tints)), reach: 'open' } });
  }

  /** Free ground outside the river, the lake, the road through the park and the paved works. */
  const free = (x: number, z: number, gap = 2.5): boolean =>
    !(Math.abs(x) < 12 && z < 252) && getRiverBankSignedDistance(x, z) > gap && getFountainLakeSignedDistance(x, z) > gap
    && !(Math.abs(x + 110) < 29.5 && Math.abs(z - 130) < 19.5) && Math.hypot(x + 20, z - 190) > 10 && !(Math.abs(x) < 14 && Math.abs(z - 240) < 5);
  // meadows of the park and the wild side of the gate, in patches
  for (let i = 0; i < 4400; i++) {
    const px = rng.range(-180, 180);
    const pz = rng.range(104, 375);
    for (let k = 0; k < 3; k++) {
      const x = px + rng.range(-1.6, 1.6);
      const z = pz + rng.range(-1.6, 1.6);
      if (!free(x, z) || (z < 245 && getSurfaceKind(x, z) !== 'grass')) continue;
      const y = getTerrainHeight(x, z, seed);
      if (y > -0.1) out.turf.push(rec(x, y, z, rng.range(0.7, 1.15), rng.pick(GRASS)));
    }
  }
  // wheat in drilled rows
  for (let x = -240; x < -176; x += 1.15) for (let z = -98; z < 32; z += 1.7) {
    const [wx, wz] = [x + rng.range(-0.2, 0.2), z + rng.range(-0.7, 0.7)];
    if (Math.hypot(wx + 195, wz + 40) < 9 || Math.abs(wz + 33) < 3) continue;
    const y = getTerrainHeight(wx, wz, seed);
    if (y >= 0) out.grass.push(rec(wx, y, wz, rng.range(1.15, 1.5), rng.pick(WHEAT)));
  }
  for (let i = 0; i < 420; i++) {
    const x = (i % 2 ? 1 : -1) * rng.range(136.5, 138.2);
    const z = rng.range(-160, 55);
    // boats need the water in front of the harbour
    if ((x > 0 && z > -18 && z < 32) || Math.abs(z + 35) < 5 || Math.abs(z + 25) < 6 || z > 34) continue;
    out.reeds.push(rec(x, Math.max(-1.1, getTerrainHeight(x, z, seed)), z, rng.range(0.62, 0.95)));
  }
  // tufts along the kerbs of the avenue and on the plots in the west
  for (let i = 0; i < 520; i++) out.turf.push(rec((i % 2 ? 1 : -1) * rng.range(11.4, 14.2), 0.04, rng.range(-202, -48), rng.range(0.4, 0.7), rng.pick(GRASS)));
  for (let i = 0; i < 1500; i++) { const [x, z] = [rng.range(-128, -70), rng.range(-46, 56)]; if (getSurfaceKind(x, z) !== 'grass') continue; out.turf.push(rec(x, getTerrainHeight(x, z, seed), z, rng.range(0.55, 0.95), rng.pick(GRASS))); }
  // bushes behind the kerbs and through the park
  for (let i = 0; i < 700; i++) {
    const x = rng.range(-132, 132);
    const z = rng.range(-205, 235);
    const kerb = Math.abs(x) > 15.6 && Math.abs(x) < 17.6 && z < -62;
    if (!kerb && (z < 106 || !free(x, z, 3) || getSurfaceKind(x, z) !== 'grass')) continue;
    const y = getTerrainHeight(x, z, seed);
    if (y > -0.1) out.shrubs.push(rec(x, y, z, kerb ? rng.range(0.45, 0.7) : rng.range(0.6, 1.1), rng.pick(BUSH)));
  }
  return out;
}

/** Wild flowers of the park: position, colour and size, drawn with the park itself. */
export function wildFlowers(seed: number): Array<{ x: number; y: number; z: number; color: number; s: number }> {
  const rng = new SeededRNG(seed + 405);
  const out: Array<{ x: number; y: number; z: number; color: number; s: number }> = [];
  for (let i = 0; i < 95; i++) {
    const [px, pz, color] = [rng.range(-155, 155), rng.range(108, 360), rng.pick([0xf7789a, 0xffd74a, 0xb88cff, 0xffffff, 0xff8f5e])];
    for (let k = 0; k < 6; k++) {
      const [x, z] = [px + rng.range(-2.2, 2.2), pz + rng.range(-2.2, 2.2)];
      if ((Math.abs(x) < 12 && z < 245) || getRiverBankSignedDistance(x, z) < 2.5 || getFountainLakeSignedDistance(x, z) < 3) continue;
      const y = getTerrainHeight(x, z, seed);
      if (y > -0.05) out.push({ x, y, z, color, s: rng.range(0.8, 1.3) });
    }
  }
  return out;
}
