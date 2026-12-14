/**
 * Phase 1B World Shape Generator — 4x-6x Organic Fragmented Archipelago Edition
 * (pure TypeScript, zero Three.js / DOM / I/O, never reads baked terrain tiles).
 *
 * World Scale: WORLD_SCALE_V2 = 7.68 (2.4x linear = 5.76x bounding area; 46.08 x 46.08 km).
 * Target dry land area: ~900-1,150 km² (4.4x-5.6x Phase 1A baseline of 204.74 km²).
 *
 * Key design principles (avoiding any grid-like or rectangular canal artifacts):
 * - Every landmass is sculpted from irregularly rotated, curved multi-lobe chains (crescents,
 *   S-curves, forked peninsulas, jagged fjord-islands) warped by strong large-scale tectonic curl
 *   plus multi-octave fractal coastline noise (bays, headlands, fjords, estuaries, satellite islets).
 * - Sea straits and inland seas sweep in sweeping diagonal/curved arcs of varying width — NEVER
 *   straight horizontal or vertical grid canals.
 * - Multi-octave smooth domain-warped Voronoi borders (wavelength >= 3 km, zero micro-jitter),
 *   blend width 500-800 m per side in world space.
 * - Preserves Hub City exact height (0.0000 m) at (0,0), peninsula [21], harbor bay [15],
 *   S1 two-layer mountain horizon, S2 floating island (fixed absY = 1100 m), S3 submarine trench
 *   (60-120 m deep in [6]), and smooth C1/C2 slopes in [14] and [6b] (zero vertical step walls).
 */
import { fbm2D, simplexFbm2D, simplexRidged2D, simplexRidgedSoftOct02D } from './rng.ts';
import type { RegionId } from './regions.ts';
import { WORLD_SITES } from './worldSites.ts';

export type WorldShapeVariantId = 'variantA' | 'variantB' | 'variantC';

/** Approved Phase 1B world shape variant (Phương án B). */
export const ACTIVE_WORLD_SHAPE_VARIANT: WorldShapeVariantId = 'variantB';

const SEA_LEVEL = -0.6;

export interface RegionBlendV2 {
  ids: [RegionId, RegionId, RegionId, RegionId];
  w: [number, number, number, number];
}

export const WORLD_SCALE_V2 = 7.68;

export const TERRAIN_BOUNDS_V2 = {
  minX: -18432,
  maxX: 27648,
  minZ: -23040,
  maxZ: 23040,
} as const;

/** Re-anchored provisional shot/landmark coordinates aligned to `fromDesign` at WORLD_SCALE = 7.68. */
export const V2_SHOT_ANCHORS = {
  s1Cam: { x: 6742, z: -1512, groundOffset: 2.0 },
  s1Tgt: { x: 6758, z: -1629, groundOffset: 32.0 },
  s2Cam: { x: 1610, z: -4330, groundOffset: 28.0 },
  s2Island: { x: 2040, z: -6000, absY: 1100.0 },
  s3Cam: { x: -15985, z: -140, waterOffset: -58.0 },
  s3Palace: { x: -16100, z: -180 },
} as const;

export interface SplinePoint {
  x: number;
  z: number;
  height: number;
  halfWidth: number;
}

export interface SeaStrait {
  pts: readonly { x: number; z: number; halfWidth: number; depth?: number }[];
}

export interface MountainPass {
  x: number;
  z: number;
  radius: number;
  targetHeight: number;
}

export interface BasinSpec {
  x: number;
  z: number;
  rx: number;
  rz: number;
  rot: number;
  targetHeight: number;
  strength: number;
}

export interface LandmassLobe {
  x: number;
  z: number;
  rx: number;
  rz: number;
  rot: number;
  strength: number;
  cliff?: boolean;
}

export interface VoronoiSeed {
  region: RegionId;
  x: number;
  z: number;
  bias: number;
  ridgeZone: number;
}

export interface WorldShapeVariantConfig {
  id: WorldShapeVariantId;
  label: string;
  description: string;
  seedOffset: number;
  blendHalfWidth: number;
  voronoiWarpAmp: number;
  voronoiWarpFreq: number;
  /** Large-scale tectonic coastline warp amplitude (world m) — breaks ALL straight lines! */
  coastWarpAmp: number;
  landmasses: readonly LandmassLobe[];
  straits: readonly SeaStrait[];
  riverValleys: readonly (readonly { x: number; z: number; halfWidth: number }[])[];
  mountainSplines: readonly (readonly SplinePoint[])[];
  passes: readonly MountainPass[];
  basins: readonly BasinSpec[];
  voronoiSeeds: readonly VoronoiSeed[];
  bays: readonly { x: number; z: number; rx: number; rz: number; depth: number }[];
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function ss(a: number, b: number, x: number): number {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Zero-preserving C1 smooth maximum: equals max(a, b) with 0.0000 m jump when either input reaches 0. */
function smaxZero(a: number, b: number, k: number): number {
  const m = Math.max(a, b);
  const lo = Math.min(a, b);
  if (lo <= 0) return m;
  const ke = Math.min(k, lo * 2);
  const h = clamp(0.5 + (0.5 * (b - a)) / ke, 0, 1);
  return lerp(a, b, h) + ke * h * (1 - h);
}

function ridgedFbm(x: number, z: number, freq: number, seed: number, oct = 3): number {
  // Soften & gently domain-warp octave 0 ONLY for low-frequency macro ridges (<= 0.0006, 1.7-2.6 km)
  // to eliminate straight C0 zero-crossing roof creases in [10] and [12] while keeping fine ridges crisp.
  if (freq <= 0.0006) {
    return simplexRidgedSoftOct02D(x * freq, z * freq, seed, oct);
  }
  return simplexRidged2D(x * freq, z * freq, seed, oct);
}

/**
 * Strictly C1-continuous mountain spline lift evaluator!
 * Evaluates each segment's continuous height profile independently and blends with smooth-max
 * so sharp polyline bends with changing halfWidth/height NEVER create step discontinuities.
 */
function evalSplineLift(
  x: number,
  z: number,
  pts: readonly SplinePoint[],
  ridgeNoise: number,
  fineNoise: number,
): number {
  let lift = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const lenSq = dx * dx + dz * dz;
    const t = lenSq > 0 ? clamp(((x - a.x) * dx + (z - a.z) * dz) / lenSq, 0, 1) : 0;
    const px = a.x + dx * t;
    const pz = a.z + dz * t;
    const dist = Math.hypot(x - px, z - pz);
    const halfW = lerp(a.halfWidth, b.halfWidth, t);
    const reach = halfW * 1.35;
    if (dist >= reach) continue;
    const height = lerp(a.height, b.height, t);
    const profile = Math.pow(1 - ss(0, reach, dist), 1.65);
    const segLift = height * profile * (0.62 + 0.52 * ridgeNoise) + fineNoise * 18 * profile;
    lift = smaxZero(lift, segLift, 28);
  }
  return lift;
}

/** Strictly C1-continuous sea-strait carve evaluator (zero segment-switching jumps). */
function evalStraitCarve(
  wx: number,
  wz: number,
  strait: SeaStrait,
  widthMod: number,
): number {
  const pts = strait.pts;
  let carve = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const lenSq = dx * dx + dz * dz;
    const t = lenSq > 0 ? clamp(((wx - a.x) * dx + (wz - a.z) * dz) / lenSq, 0, 1) : 0;
    const px = a.x + dx * t;
    const pz = a.z + dz * t;
    const dist = Math.hypot(wx - px, wz - pz);
    const effW = lerp(a.halfWidth, b.halfWidth, t) * widthMod;
    if (dist >= effW * 1.5) continue;
    const depth = lerp(a.depth ?? 3800, b.depth ?? 3800, t);
    const segCarve = (1 - ss(effW * 0.12, effW * 1.5, dist)) * depth;
    carve = smaxZero(carve, segCarve, 260);
  }
  return carve;
}

/** Strictly C1-continuous valley carve mask evaluator (0..1, zero segment-switching jumps). */
function evalValleyMask(
  x: number,
  z: number,
  pts: readonly { x: number; z: number; halfWidth: number }[],
): number {
  let mask = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const lenSq = dx * dx + dz * dz;
    const t = lenSq > 0 ? clamp(((x - a.x) * dx + (z - a.z) * dz) / lenSq, 0, 1) : 0;
    const px = a.x + dx * t;
    const pz = a.z + dz * t;
    const dist = Math.hypot(x - px, z - pz);
    const halfW = lerp(a.halfWidth, b.halfWidth, t);
    if (dist >= halfW * 1.4) continue;
    const m = 1 - ss(halfW * 0.2, halfW * 1.4, dist);
    mask = smaxZero(mask, m, 0.12);
  }
  return clamp(mask, 0, 1);
}

function signedSouthOfCurve(x: number, z: number, curve: readonly { x: number; z: number }[]): number {
  if (x <= curve[0].x) return z - curve[0].z;
  for (let i = 0; i < curve.length - 1; i++) {
    const a = curve[i];
    const b = curve[i + 1];
    if (x <= b.x) {
      const t = (x - a.x) / Math.max(1e-6, b.x - a.x);
      return z - lerp(a.z, b.z, t);
    }
  }
  return z - curve[curve.length - 1].z;
}

// ---------------------------------------------------------------------------------------------
// Staggered diagonal Voronoi seeds (scaled 2.4x to WORLD_SCALE_V2 = 7.68)
// ---------------------------------------------------------------------------------------------

function makeOrganicSeedsV2(mode: WorldShapeVariantId): VoronoiSeed[] {
  const s = mode === 'variantA' ? 1.1 : mode === 'variantB' ? 1.25 : 0.95;
  const K = 2.4;

  return [
    // [17] Băng Nguyên Cực Bắc
    { region: '17', x: -4200 * K, z: (-6200 + s * 420) * K, bias: -260 * K, ridgeZone: 0 },
    { region: '17', x: (-950 + s * 380) * K, z: (-7100 - s * 320) * K, bias: -280 * K, ridgeZone: 0 },
    { region: '17', x: (2250 - s * 320) * K, z: (-6350 + s * 380) * K, bias: -300 * K, ridgeZone: 0 },
    { region: '17', x: (5650 + s * 280) * K, z: (-6850 - s * 350) * K, bias: -260 * K, ridgeZone: 0 },

    // [9] Vách Gió Hú
    { region: '9', x: (-3550 + s * 200) * K, z: (-3480 - s * 300) * K, bias: -140 * K, ridgeZone: 1 },
    { region: '9', x: (-2550 + s * 260) * K, z: (-2580 - s * 180) * K, bias: 130 * K, ridgeZone: 1 },

    // [5] Đỉnh Thiên Trụ
    { region: '5', x: (-480 - s * 420) * K, z: (-3680 + s * 300) * K, bias: -130 * K, ridgeZone: 1 },
    { region: '5', x: (780 - s * 280) * K, z: (-2650 + s * 320) * K, bias: 120 * K, ridgeZone: 1 },

    // [4] Thiết Sơn
    { region: '4', x: (3820 + s * 340) * K, z: (-2550 - s * 360) * K, bias: -240 * K, ridgeZone: 1 },
    { region: '4', x: (2650 + s * 260) * K, z: (-3780 - s * 220) * K, bias: 30 * K, ridgeZone: 1 },

    // [12] Cao Nguyên Đá Vụn
    { region: '12', x: (6350 - s * 200) * K, z: (-3320 + s * 320) * K, bias: -220 * K, ridgeZone: 1 },
    { region: '12', x: (5520 - s * 160) * K, z: (-2180 + s * 200) * K, bias: 90 * K, ridgeZone: 1 },

    // [2] Rừng Thế Giới Thụ
    { region: '2', x: (-3620 - s * 180) * K, z: (-620 + s * 340) * K, bias: -160 * K, ridgeZone: 2 },
    { region: '2', x: (-2580 - s * 140) * K, z: (660 + s * 220) * K, bias: 20 * K, ridgeZone: 2 },

    // [1] Đồng Bằng Hoàng Kim
    { region: '1', x: (-260 + s * 260) * K, z: (-300 - s * 260) * K, bias: -250 * K, ridgeZone: 2 },
    { region: '1', x: (-520 + s * 160) * K, z: (620 + s * 140) * K, bias: -60 * K, ridgeZone: 2 },
    { region: '1', x: (740 - s * 220) * K, z: (520 + s * 180) * K, bias: 90 * K, ridgeZone: 2 },

    // [11] Thảo Nguyên Huyết Nguyệt
    { region: '11', x: (2850 - s * 340) * K, z: (-760 + s * 360) * K, bias: -160 * K, ridgeZone: 2 },
    { region: '11', x: (4180 - s * 240) * K, z: (920 + s * 300) * K, bias: 40 * K, ridgeZone: 2 },

    // [15] Bờ Đông
    { region: '15', x: (7150 - s * 160) * K, z: (-480 - s * 360) * K, bias: -180 * K, ridgeZone: 2 },
    { region: '15', x: (6120 + s * 180) * K, z: (1080 - s * 260) * K, bias: 20 * K, ridgeZone: 2 },

    // [18] Hồ Gương Bạc
    { region: '18', x: (-3580 + s * 200) * K, z: (3220 - s * 280) * K, bias: -110 * K, ridgeZone: 3 },
    { region: '18', x: (-2520 + s * 220) * K, z: (2520 - s * 160) * K, bias: 110 * K, ridgeZone: 3 },

    // [19] Sa Mạc Cát Đỏ (ensures town_cat_do (1997, 6067) stays solidly in [19]!)
    { region: '19', x: (680 - s * 200) * K, z: (3120 + s * 200) * K, bias: -240 * K, ridgeZone: 3 },
    { region: '19', x: (-480 - s * 160) * K, z: (2680 + s * 140) * K, bias: 20 * K, ridgeZone: 3 },

    // [20] Rừng Mưa Lục Bảo
    { region: '20', x: (3260 + s * 240) * K, z: (2740 - s * 280) * K, bias: -160 * K, ridgeZone: 3 },
    { region: '20', x: (2560 + s * 180) * K, z: (3820 - s * 160) * K, bias: 70 * K, ridgeZone: 3 },

    // [21] Bán Đảo Kiếm Gãy
    { region: '21', x: (6560 - s * 180) * K, z: (2880 + s * 240) * K, bias: -200 * K, ridgeZone: 3 },
    { region: '21', x: 7620 * K, z: (3580 - s * 180) * K, bias: -80 * K, ridgeZone: 3 },

    // [7] Thảo Nguyên Hoang Dã (ensures town_tho_san (-9446, 13210) & site_goblin_entrance (-4915, 12979) stay solidly in [7]!)
    { region: '7', x: (-3620 - s * 140) * K, z: (5820 + s * 140) * K, bias: -260 * K, ridgeZone: 3 },
    { region: '7', x: (-2280 - s * 100) * K, z: (5420 + s * 140) * K, bias: -90 * K, ridgeZone: 3 },

    // [8] Đầm Lầy Vảy Xanh (ensures town_dam_lay (-1306, 13670) & site_lizard_temple (0, 14938) stay solidly in [8])
    { region: '8', x: (-340 + s * 140) * K, z: (6150 - s * 140) * K, bias: -220 * K, ridgeZone: 3 },
    { region: '8', x: (640 + s * 160) * K, z: (5540 - s * 140) * K, bias: 100 * K, ridgeZone: 3 },

    // [13] Rừng Sương Mù
    { region: '13', x: (3320 - s * 240) * K, z: (5820 + s * 240) * K, bias: -150 * K, ridgeZone: 3 },
    { region: '13', x: (2480 - s * 160) * K, z: (6540 + s * 160) * K, bias: 40 * K, ridgeZone: 3 },

    // [10] Vùng Đất Cháy
    { region: '10', x: (5820 + s * 220) * K, z: (6080 - s * 240) * K, bias: -200 * K, ridgeZone: 3 },
    { region: '10', x: (6680 + s * 140) * K, z: (5180 - s * 160) * K, bias: 40 * K, ridgeZone: 3 },
  ];
}

// ---------------------------------------------------------------------------------------------
// Dry surface sites list derived directly from WORLD_SITES (used for gentle coastal shelf guard
// so bold fractal fjords & winding straits never accidentally submerge a town/landmark!)
// ---------------------------------------------------------------------------------------------

const DRY_SITE_GUARDS: readonly { x: number; z: number; r: number }[] = WORLD_SITES.filter(
  (s) => s.region !== '6' && s.region !== '6b' && s.region !== '14' && s.id !== 'site_east_port',
).map((s) => ({
  x: s.x,
  z: s.z,
  r: s.id === 'site_hub' ? 1200 : 800,
}));

const BASE_PASSES_V2: readonly MountainPass[] = [
  { x: 400, z: -4850, radius: 1100, targetHeight: 165 },
  { x: 3950, z: -4000, radius: 1050, targetHeight: 155 },
  { x: 2040, z: -6000, radius: 1250, targetHeight: 350 },
  // Open valley along S2 camera sightline (1610,-4330)->(2040,-6000) so sky around Nghịch Thiên is crystal-clear
  { x: 1820, z: -5100, radius: 1150, targetHeight: 290 },
  { x: 16200, z: 3800, radius: 1100, targetHeight: 70 },
  { x: 11800, z: 7600, radius: 1100, targetHeight: 80 },
  { x: -7600, z: 10800, radius: 1150, targetHeight: 65 },
  { x: -100, z: 10900, radius: 1150, targetHeight: 55 },
  { x: 7500, z: 10900, radius: 1150, targetHeight: 65 },
];

const BASE_BASINS_V2: readonly BasinSpec[] = [
  { x: 0, z: 0, rx: 3900, rz: 3500, rot: -0.22, targetHeight: 9, strength: 0.72 },
  { x: 7600, z: -300, rx: 3500, rz: 2900, rot: 0.25, targetHeight: 18, strength: 0.65 },
  { x: -7800, z: 7500, rx: 3200, rz: 2800, rot: -0.35, targetHeight: 12, strength: 0.65 },
  { x: 300, z: 7400, rx: 3800, rz: 3000, rot: 0.18, targetHeight: 42, strength: 0.48 },
  { x: -7900, z: 14300, rx: 3600, rz: 3000, rot: 0.3, targetHeight: 14, strength: 0.65 },
  { x: -300, z: 14600, rx: 3300, rz: 2700, rot: -0.2, targetHeight: 6, strength: 0.75 },
  { x: 7600, z: 14500, rx: 3500, rz: 2800, rot: 0.28, targetHeight: 20, strength: 0.6 },
  { x: 7400, z: 7400, rx: 3200, rz: 2700, rot: -0.3, targetHeight: 28, strength: 0.54 },
  { x: 16200, z: 400, rx: 2800, rz: 3000, rot: 0.15, targetHeight: 10, strength: 0.72 },
];

function makeMountainSplinesV2(shift: number): readonly (readonly SplinePoint[])[] {
  return [
    // 1. Main High Alpine Back Spine (Layer 2 at d ~2.40 km from S1, irregular saddles, peaks & varying widths!)
    [
      { x: -10500, z: -6600 + shift, height: 340, halfWidth: 2300 },
      { x: -6900, z: -8200 - shift, height: 440, halfWidth: 2400 },
      { x: -2400, z: -8800 + shift * 0.4, height: 590, halfWidth: 2500 },
      { x: 400, z: -7800, height: 745, halfWidth: 2400 },
      { x: 3400, z: -5550, height: 510, halfWidth: 1650 },
      { x: 5250, z: -4250, height: 640, halfWidth: 880 },
      { x: 6350, z: -4420, height: 485, halfWidth: 680 }, // alpine saddle west of S1 peak
      { x: 7160, z: -3960, height: 730, halfWidth: 620 }, // dominant Layer 2 summit along S1 sightline (leaves clear mid-valley!)
      { x: 8280, z: -4600, height: 540, halfWidth: 980 }, // eastern col/saddle
      { x: 9650, z: -5550 + shift * 0.3, height: 685, halfWidth: 1650 },
      { x: 14800, z: -7250 - shift * 0.4, height: 470, halfWidth: 2250 },
    ],
    // 2. Front Escarpment Ridge (Layer 1 at d ~1.18 km from S1 — curving with saddles & varying peaks, NOT a straight wall!)
    [
      { x: 4350, z: -2220 + shift * 0.1, height: 125, halfWidth: 480 },
      { x: 5450, z: -2780, height: 215, halfWidth: 520 }, // western promontory peak
      { x: 6220, z: -2540, height: 130, halfWidth: 420 }, // natural wind saddle
      { x: 6920, z: -2710, height: 205, halfWidth: 460 }, // primary Layer 1 peak in S1 frame
      { x: 7680, z: -2460, height: 138, halfWidth: 440 }, // saddle east of S1
      { x: 8580, z: -2920 - shift * 0.1, height: 235, halfWidth: 540 }, // high eastern spur peak
      { x: 9850, z: -2550, height: 165, halfWidth: 560 },
      { x: 10950, z: -2880, height: 120, halfWidth: 500 },
    ],
    // 2b. Oblique flanking buttress spurs branching off Layer 1 & Layer 2 so S1 horizon feels rugged & geological
    [
      { x: 5650, z: -3420, height: 240, halfWidth: 460 },
      { x: 5350, z: -2740, height: 195, halfWidth: 440 },
      { x: 4950, z: -2120, height: 115, halfWidth: 380 },
    ],
    [
      { x: 7950, z: -4450, height: 470, halfWidth: 520 },
      { x: 8420, z: -3580, height: 280, halfWidth: 460 },
      { x: 8620, z: -2900, height: 220, halfWidth: 440 },
    ],
    // 3. Polar Glacial Arc across [17] (curved alpine crescent!)
    [
      { x: -11500, z: -13800 - shift, height: 320, halfWidth: 2700 },
      { x: -3800, z: -18200 + shift, height: 470, halfWidth: 3200 },
      { x: 4600, z: -16400 - shift * 0.6, height: 430, halfWidth: 3000 },
      { x: 13200, z: -15200 + shift * 0.5, height: 350, halfWidth: 2600 },
    ],
    // 4. Broken Sword Peninsula Spine [21]
    [
      { x: 13200, z: 6200 + shift * 0.3, height: 205, halfWidth: 1850 },
      { x: 16200, z: 7350, height: 335, halfWidth: 2050 },
      { x: 19900, z: 7450 - shift * 0.2, height: 260, halfWidth: 1550 },
    ],
    // 5. Ashkar Volcanic Spine [10]
    [
      { x: 12200, z: 13400 - shift * 0.3, height: 290, halfWidth: 2100 },
      { x: 14500, z: 14900, height: 490, halfWidth: 2450 },
      { x: 16800, z: 16200 + shift * 0.3, height: 540, halfWidth: 2200 },
    ],
    // 6. Western World-Tree Ridge [2] & Desert Rim [19]
    [
      { x: -9600, z: -2600 + shift * 0.4, height: 195, halfWidth: 1900 },
      { x: -7900, z: -200, height: 225, halfWidth: 2050 },
      { x: -6400, z: 2200 - shift * 0.3, height: 160, halfWidth: 1750 },
    ],
    [
      { x: -1600, z: 8900 - shift * 0.3, height: 175, halfWidth: 1750 },
      { x: 1400, z: 8500 + shift * 0.3, height: 235, halfWidth: 1850 },
      { x: 3400, z: 6900, height: 185, halfWidth: 1600 },
    ],
  ];
}

// ---------------------------------------------------------------------------------------------
// Three Genuinely Organic, Non-Grid Fragmented Archipelago Continents (~950-1,100 km² dry land)
// ---------------------------------------------------------------------------------------------

export const WORLD_SHAPE_VARIANTS: Record<WorldShapeVariantId, WorldShapeVariantConfig> = {
  // VARIANT A: Mediterranean-style Inland Sea Ring + Curved Polar Crescent + Sweeping Sub-continents
  variantA: {
    id: 'variantA',
    label: 'Phương án A — Vòng Cung Nội Hải & Quần Đảo Băng Cực',
    description:
      'Địa hình hình cánh cung ôm lấy Biển Nội Địa lớn ở trung-nam: Lục địa Đế Quốc trung tâm nối Bán đảo Kiếm Gãy [21]; chuỗi đảo Băng Bắc [17] cong hình lưỡi liềm có vịnh hẹp; Lục địa Rừng-Hồ Tây [2]-[18]-[7] uốn chữ S; chuỗi đảo Hoang Mạc [19]-[8], Rừng Mưa [20]-[13] và Đảo Lửa Ashkar [10] tách biển tự nhiên.',
    seedOffset: 0,
    blendHalfWidth: 660,
    voronoiWarpAmp: 3500,
    voronoiWarpFreq: 0.000095,
    coastWarpAmp: 4100,
    landmasses: [
      // Polar Crescent Arc [17] — sweeping curved archipelago dipping SW & SE (NOT a horizontal bar!)
      { x: -10200, z: -13600, rx: 5200, rz: 3600, rot: -0.58, strength: 4600, cliff: true },
      { x: -2400, z: -17800, rx: 6800, rz: 4300, rot: -0.25, strength: 5200, cliff: true },
      { x: 5600, z: -16500, rx: 7200, rz: 4400, rot: 0.32, strength: 5100, cliff: true },
      { x: 14400, z: -14600, rx: 5400, rz: 3400, rot: 0.55, strength: 4500, cliff: true },

      // NW Jagged Cliff Island [9] (tilted NW-SE)
      { x: -8600, z: -7800, rx: 4900, rz: 3200, rot: 0.62, strength: 4800, cliff: true },

      // Western S-Curved Forest-Lake-Steppe Continent ([2] -> [18] -> [7])
      { x: -8200, z: -700, rx: 5200, rz: 4800, rot: 0.45, strength: 5100 },
      { x: -6200, z: 2200, rx: 3800, rz: 3600, rot: -0.35, strength: 4800 },
      { x: -8200, z: 7500, rx: 5400, rz: 4400, rot: -0.48, strength: 5000 },
      { x: -8800, z: 11200, rx: 4200, rz: 3600, rot: 0.35, strength: 4600 },
      { x: -7600, z: 14600, rx: 5800, rz: 4100, rot: 0.42, strength: 5100 },

      // Central Imperial Mainland ([5]-[4]-[1]-[11]-[15] -> curved Peninsula [21])
      { x: 400, z: -8300, rx: 5600, rz: 4100, rot: -0.35, strength: 5100 },
      { x: 7600, z: -6400, rx: 6300, rz: 4600, rot: 0.38, strength: 5450 },
      { x: 200, z: -300, rx: 6200, rz: 5400, rot: -0.42, strength: 5400 },
      { x: 7800, z: -600, rx: 5800, rz: 4800, rot: 0.32, strength: 5200 },
      { x: 15200, z: 500, rx: 5200, rz: 4600, rot: -0.38, strength: 4950 },
      { x: 15600, z: 4600, rx: 3800, rz: 3400, rot: 0.42, strength: 4650 },
      { x: 16200, z: 7400, rx: 6000, rz: 3400, rot: 0.22, strength: 5200, cliff: true },
      { x: 20600, z: 7800, rx: 3800, rz: 2100, rot: -0.28, strength: 4100, cliff: true },

      // NE Crescent Crag Island [12]
      { x: 15000, z: -7600, rx: 5200, rz: 3400, rot: -0.55, strength: 4850, cliff: true },
      { x: 17600, z: -9600, rx: 3200, rz: 2100, rot: 0.4, strength: 3900, cliff: true },

      // Southern Desert-Marsh Sub-continent ([19] curving SE into [8])
      { x: 400, z: 7500, rx: 5400, rz: 3900, rot: -0.35, strength: 5150 },
      { x: -1200, z: 11200, rx: 3600, rz: 3200, rot: 0.48, strength: 4550 },
      { x: -400, z: 14800, rx: 5100, rz: 3700, rot: -0.38, strength: 4950 },

      // SE Rainforest & Misty Island Arc ([20] curving SW-SE into [13])
      { x: 7400, z: 7500, rx: 5200, rz: 3900, rot: 0.48, strength: 5050 },
      { x: 8600, z: 11200, rx: 3600, rz: 3200, rot: -0.42, strength: 4500 },
      { x: 7600, z: 14900, rx: 5600, rz: 3900, rot: 0.35, strength: 5050 },

      // Far SE Ashkar Volcanic Caldera Island [10]
      { x: 14600, z: 14700, rx: 5400, rz: 4100, rot: -0.52, strength: 5250, cliff: true },
      { x: 17400, z: 16400, rx: 3100, rz: 2200, rot: 0.45, strength: 4100, cliff: true },
    ],
    straits: [
      // 1. Curved Arctic Sea dividing crescent [17] into glacial arc & separating it from mainland
      {
        pts: [
          { x: -16500, z: -10200, halfWidth: 1600, depth: 5600 },
          { x: -7500, z: -11500, halfWidth: 1450, depth: 5500 },
          { x: -500, z: -13200, halfWidth: 1850, depth: 5800 },
          { x: 7600, z: -11600, halfWidth: 1550, depth: 5600 },
          { x: 16800, z: -10800, halfWidth: 1750, depth: 5700 },
        ],
      },
      // Polar Fjord cutting [17] into West Glacial Isle & East Polar Continent!
      {
        pts: [
          { x: -7200, z: -22500, halfWidth: 1650, depth: 5600 },
          { x: -6400, z: -15800, halfWidth: 1250, depth: 5300 },
          { x: -4800, z: -11600, halfWidth: 1550, depth: 5600 },
        ],
      },
      // 2. Sweeping Western Sea Rift (curved S-shaped channel separating [9]/[2]/[18]/[7] from Heartland & Desert)
      {
        pts: [
          { x: -5400, z: -12500, halfWidth: 1500, depth: 5500 },
          { x: -4650, z: -6400, halfWidth: 1300, depth: 5200 },
          { x: -4200, z: -1200, halfWidth: 1150, depth: 5100 },
          { x: -3700, z: 3800, halfWidth: 1650, depth: 5600 },
          { x: -3650, z: 9800, halfWidth: 1450, depth: 5400 },
          { x: -3200, z: 18500, halfWidth: 1800, depth: 5700 },
        ],
      },
      // 3. Central Mediterranean-like Inland Sea (broad oval basin around (3200, 4200) curving SE to separate [20]/[13] from [21]/[10]!)
      {
        pts: [
          { x: -4200, z: 4350, halfWidth: 1650, depth: 5600 },
          { x: 1800, z: 4450, halfWidth: 1850, depth: 5800 },
          { x: 7600, z: 3950, halfWidth: 1650, depth: 5600 },
          { x: 11300, z: 5400, halfWidth: 1350, depth: 5300 },
          { x: 11000, z: 11200, halfWidth: 1550, depth: 5500 },
          { x: 10800, z: 20000, halfWidth: 1900, depth: 5800 },
        ],
      },
      // 4. Curved Sea Channel between Desert [19]-[8] and Rainforest [20]-[13]
      {
        pts: [
          { x: 4100, z: 4200, halfWidth: 1550, depth: 5500 },
          { x: 4650, z: 9800, halfWidth: 1350, depth: 5300 },
          { x: 3600, z: 18800, halfWidth: 1750, depth: 5700 },
        ],
      },
      // 5. NE Diagonal Strait detaching [12]
      {
        pts: [
          { x: 11200, z: -12200, halfWidth: 1450, depth: 5400 },
          { x: 11900, z: -6600, halfWidth: 1300, depth: 5200 },
          { x: 14200, z: -3400, halfWidth: 1450, depth: 5400 },
          { x: 21500, z: -4200, halfWidth: 1850, depth: 5700 },
        ],
      },
      // 6. Southern Volcanic Strait separating Ashkar [10] from Peninsula [21]
      {
        pts: [
          { x: 11000, z: 11200, halfWidth: 1500, depth: 5500 },
          { x: 16800, z: 11100, halfWidth: 1600, depth: 5600 },
          { x: 24000, z: 12200, halfWidth: 2000, depth: 5800 },
        ],
      },
      // 7. NW Fjord separating [9] Wind Cliffs from [2] World Tree
      {
        pts: [
          { x: -16500, z: -4800, halfWidth: 1650, depth: 5500 },
          { x: -9400, z: -5350, halfWidth: 1350, depth: 5200 },
          { x: -4500, z: -4600, halfWidth: 1450, depth: 5300 },
        ],
      },
    ],
    riverValleys: [
      [
        { x: 2500, z: -5600, halfWidth: 1000 },
        { x: 3700, z: -1600, halfWidth: 1200 },
        { x: 4200, z: 4200, halfWidth: 1650 },
      ],
      [
        { x: 11400, z: -4000, halfWidth: 950 },
        { x: 12400, z: -200, halfWidth: 1150 },
        { x: 11800, z: 4800, halfWidth: 1500 },
      ],
    ],
    mountainSplines: makeMountainSplinesV2(0),
    passes: BASE_PASSES_V2,
    basins: BASE_BASINS_V2,
    voronoiSeeds: makeOrganicSeedsV2('variantA'),
    bays: [
      { x: 20750, z: -420, rx: 2800, rz: 2600, depth: 3600 }, // Bay [15]
      { x: -15200, z: -450, rx: 3200, rz: 3600, depth: 4600 }, // Keep [6] Sapphire Sea & site_coral_towers cleanly offshore!
      { x: -12800, z: 16200, rx: 3000, rz: 2600, depth: 3400 }, // Keep [6b] offshore
      { x: 1200, z: -21400, rx: 3600, rz: 2600, depth: 3200 }, // Deep polar bay
    ],
  },

  // VARIANT B: Two Sweeping Diagonal Tectonic Continents + Outer Volcanic & Polar Islands
  variantB: {
    id: 'variantB',
    label: 'Phương án B — Hai Đại Lục Rạn Nứt Chéo & Chuỗi Đảo Đuôi Rồng',
    description:
      'Một đại hải lưu chéo Tây Nam – Đông Bắc xẻ đôi thế giới thành Đại lục Rừng-Băng Tây Bắc ([9]-[2]-[18]), Đại lục Hoàng Gia Trung-Đông ([5]-[4]-[1]-[11]-[15]-[21] nối sâu xuống [20]-[13]), cùng Lục địa Băng Cực [17], Đảo Hoang Mạc [19]-[8], Đảo Thảo Nguyên [7], Đảo Đá Vụn [12] và Đảo Lửa Ashkar [10].',
    seedOffset: 1337,
    blendHalfWidth: 700,
    voronoiWarpAmp: 3250,
    voronoiWarpFreq: 0.000085,
    coastWarpAmp: 4400,
    landmasses: [
      // Polar Curved Continent [17] (deep central fjord, arching NE & NW)
      { x: -8800, z: -15800, rx: 6600, rz: 4000, rot: -0.45, strength: 4900, cliff: true },
      { x: 2800, z: -16800, rx: 7600, rz: 4600, rot: 0.22, strength: 5250, cliff: true },
      { x: 12800, z: -15600, rx: 6800, rz: 4200, rot: -0.48, strength: 4850, cliff: true },

      // NW Sweeping Forest-Mountain-Lake Continent ([9] -> [2] -> [18])
      { x: -8800, z: -7600, rx: 5200, rz: 3600, rot: 0.52, strength: 4950, cliff: true },
      { x: -9400, z: -3800, rx: 3800, rz: 3400, rot: -0.32, strength: 4600 },
      { x: -8000, z: -300, rx: 5400, rz: 4800, rot: 0.38, strength: 5150 },
      { x: -7800, z: 3600, rx: 4000, rz: 3400, rot: -0.42, strength: 4650 },
      { x: -8200, z: 7500, rx: 5400, rz: 4300, rot: -0.35, strength: 5050 },

      // Far SW Wild Steppe Island [7]
      { x: -7600, z: 14600, rx: 5800, rz: 4100, rot: 0.45, strength: 5150 },
      { x: -10200, z: 13200, rx: 3400, rz: 2600, rot: -0.5, strength: 4200 },

      // Central-East Imperial Continent ([5]-[4]-[1]-[11]-[15] curving SE into [20]-[21]-[13]!)
      { x: 400, z: -8300, rx: 5600, rz: 4100, rot: -0.35, strength: 5100 },
      { x: 7600, z: -6400, rx: 5600, rz: 4200, rot: 0.35, strength: 5100 },
      { x: 200, z: -300, rx: 6200, rz: 5400, rot: -0.38, strength: 5400 },
      { x: 7800, z: -600, rx: 5800, rz: 4800, rot: 0.3, strength: 5250 },
      { x: 15200, z: 500, rx: 5200, rz: 4600, rot: -0.35, strength: 5000 },
      { x: 8400, z: 3600, rx: 4200, rz: 3600, rot: 0.52, strength: 4650 },
      { x: 7600, z: 7600, rx: 5600, rz: 4200, rot: -0.42, strength: 5150 },
      { x: 11800, z: 7600, rx: 4000, rz: 3000, rot: 0.18, strength: 4550 },
      { x: 16200, z: 7300, rx: 6000, rz: 3400, rot: 0.25, strength: 5250, cliff: true },
      { x: 20600, z: 7600, rx: 3800, rz: 2100, rot: -0.25, strength: 4100, cliff: true },
      { x: 8200, z: 11200, rx: 3800, rz: 3200, rot: -0.38, strength: 4550 },
      { x: 7600, z: 14800, rx: 5600, rz: 4000, rot: 0.38, strength: 5100 },

      // NE Crag Island [12]
      { x: 15200, z: -7600, rx: 6200, rz: 4400, rot: -0.52, strength: 5450, cliff: true },

      // Southern Great Desert & Marsh Continent ([19] + [8])
      { x: 300, z: 7600, rx: 5900, rz: 4400, rot: -0.32, strength: 5350 },
      { x: -700, z: 11200, rx: 3900, rz: 3300, rot: 0.45, strength: 4700 },
      { x: -400, z: 14800, rx: 5300, rz: 3900, rot: -0.35, strength: 5050 },

      // Far SE Ashkar Volcanic Island [10]
      { x: 14600, z: 14700, rx: 5400, rz: 4100, rot: -0.48, strength: 5250, cliff: true },
    ],
    straits: [
      // 1. Arctic Strait splitting [17]
      {
        pts: [
          { x: -16500, z: -12400, halfWidth: 1650, depth: 5600 },
          { x: -4600, z: -11600, halfWidth: 1550, depth: 5600 },
          { x: 4800, z: -12800, halfWidth: 1750, depth: 5800 },
          { x: 14200, z: -11400, halfWidth: 1550, depth: 5600 },
          { x: 22500, z: -12200, halfWidth: 1850, depth: 5800 },
        ],
      },
      // 2. Great Diagonal Rift Sea (SW -> NNW separating NW Continent [9]-[2]-[18] from Heartland & Desert!)
      {
        pts: [
          { x: -16500, z: 11400, halfWidth: 1750, depth: 5700 },
          { x: -7800, z: 11100, halfWidth: 1450, depth: 5400 },
          { x: -3500, z: 9800, halfWidth: 1500, depth: 5500 },
          { x: -3850, z: 4200, halfWidth: 1650, depth: 5600 },
          { x: -4250, z: -1100, halfWidth: 1250, depth: 5200 },
          { x: -4750, z: -6900, halfWidth: 1400, depth: 5400 },
          { x: -5300, z: -12400, halfWidth: 1650, depth: 5600 },
        ],
      },
      // 3. Central Gulf cutting between Heartland [1] & Desert [19] then swinging south between [19]-[8] and [20]-[13]!
      {
        pts: [
          { x: -3900, z: 4150, halfWidth: 1600, depth: 5500 },
          { x: 1100, z: 3950, halfWidth: 1450, depth: 5400 },
          { x: 4250, z: 5400, halfWidth: 1350, depth: 5300 },
          { x: 4100, z: 11200, halfWidth: 1450, depth: 5400 },
          { x: 3500, z: 19200, halfWidth: 1850, depth: 5700 },
        ],
      },
      // 4. Eastern Deep Gulf between Bờ Đông [15] and Bán Đảo Kiếm Gãy [21] (creates dramatic curved peninsula!)
      {
        pts: [
          { x: 22500, z: 3600, halfWidth: 1950, depth: 5800 },
          { x: 15600, z: 4250, halfWidth: 1450, depth: 5400 },
          { x: 11800, z: 3950, halfWidth: 1200, depth: 5000 },
        ],
      },
      // 5. NE Strait detaching [12]
      {
        pts: [
          { x: 11200, z: -12200, halfWidth: 1450, depth: 5500 },
          { x: 11900, z: -6600, halfWidth: 1350, depth: 5300 },
          { x: 14000, z: -3500, halfWidth: 1450, depth: 5400 },
          { x: 21500, z: -4300, halfWidth: 1850, depth: 5700 },
        ],
      },
      // 6. SE Volcanic Strait detaching Ashkar [10]
      {
        pts: [
          { x: 10800, z: 19200, halfWidth: 1800, depth: 5700 },
          { x: 11000, z: 11400, halfWidth: 1450, depth: 5400 },
          { x: 16800, z: 11200, halfWidth: 1600, depth: 5600 },
          { x: 24000, z: 12200, halfWidth: 2000, depth: 5800 },
        ],
      },
      // 7. SW Channel separating [7] from [8]
      {
        pts: [
          { x: -3500, z: 9800, halfWidth: 1500, depth: 5500 },
          { x: -3200, z: 18800, halfWidth: 1800, depth: 5700 },
        ],
      },
    ],
    riverValleys: [
      [
        { x: -8400, z: -5600, halfWidth: 1050 },
        { x: -7800, z: -1800, halfWidth: 1200 },
        { x: -5800, z: 2600, halfWidth: 1500 },
      ],
      [
        { x: 3200, z: -5800, halfWidth: 950 },
        { x: 3800, z: -1200, halfWidth: 1150 },
        { x: 4200, z: 4200, halfWidth: 1550 },
      ],
    ],
    mountainSplines: makeMountainSplinesV2(240),
    passes: BASE_PASSES_V2,
    basins: BASE_BASINS_V2,
    voronoiSeeds: makeOrganicSeedsV2('variantB'),
    bays: [
      { x: 20800, z: -55, rx: 2800, rz: 2600, depth: 3600 },
      { x: -15200, z: -80, rx: 3200, rz: 3600, depth: 4600 },
      { x: -12800, z: 16200, rx: 3000, rz: 2600, depth: 3400 },
      { x: -5200, z: -20600, rx: 3600, rz: 2600, depth: 3200 },
    ],
  },

  // VARIANT C: True Aegean / Indonesian Sea Empire — 10-12 Irregular Organic Islands + Curved Channels
  variantC: {
    id: 'variantC',
    label: 'Phương án C — Vạn Đảo Chi Hải (10–12 đảo hữu cơ phân mảnh mạnh)',
    description:
      'Quần đảo phân mảnh mạnh kiểu biển Aegean/Indonesia: gần như mọi vùng đất đều tạo thành các hòn đảo hữu cơ mang hình dáng khác nhau (lưỡi liềm, chữ L, bán đảo chia nhánh) ngăn cách bởi các eo biển uốn lượn và biển mở, bao quanh Đế Quốc Trung Tâm [1]-[5]-[4]-[11]-[15]-[21].',
    seedOffset: 4242,
    blendHalfWidth: 640,
    voronoiWarpAmp: 3350,
    voronoiWarpFreq: 0.000095,
    coastWarpAmp: 4200,
    landmasses: [
      // Polar Split Archipelago [17] (3 jagged crescent islands across the north!)
      { x: -9600, z: -15200, rx: 6300, rz: 4100, rot: -0.52, strength: 5250, cliff: true },
      { x: 1800, z: -16900, rx: 7600, rz: 4900, rot: 0.28, strength: 5550, cliff: true },
      { x: 12400, z: -15600, rx: 6600, rz: 4300, rot: -0.45, strength: 5250, cliff: true },

      // NW Crescent Cliff Isle [9]
      { x: -8600, z: -7800, rx: 5000, rz: 3300, rot: 0.65, strength: 4850, cliff: true },

      // Western Forest Island [2] (elongated diagonal NW-SE)
      { x: -8200, z: -700, rx: 5400, rz: 4800, rot: 0.48, strength: 5150 },
      { x: -5900, z: 1900, rx: 3500, rz: 2900, rot: -0.35, strength: 4750 },

      // Central Imperial Spine ([5]-[4]-[1]-[11]-[15] -> curved Peninsula [21])
      { x: 400, z: -8300, rx: 5600, rz: 4100, rot: -0.35, strength: 5100 },
      { x: 7600, z: -6400, rx: 5600, rz: 4200, rot: 0.35, strength: 5100 },
      { x: 200, z: -300, rx: 6200, rz: 5400, rot: -0.4, strength: 5400 },
      { x: 7800, z: -600, rx: 5800, rz: 4800, rot: 0.32, strength: 5200 },
      { x: 15200, z: 500, rx: 5200, rz: 4600, rot: -0.38, strength: 4950 },
      { x: 15600, z: 4600, rx: 3800, rz: 3400, rot: 0.42, strength: 4650 },
      { x: 16200, z: 7400, rx: 6000, rz: 3400, rot: 0.22, strength: 5200, cliff: true },
      { x: 20600, z: 7800, rx: 3800, rz: 2100, rot: -0.28, strength: 4100, cliff: true },

      // NE Crag Island [12]
      { x: 15000, z: -7600, rx: 5200, rz: 3400, rot: -0.58, strength: 4900, cliff: true },

      // SW Lake Island [18] (organic crescent)
      { x: -8200, z: 7500, rx: 5400, rz: 4100, rot: -0.52, strength: 5050 },

      // Far SW Steppe Island [7] (forked headland)
      { x: -7600, z: 14600, rx: 5900, rz: 4100, rot: 0.42, strength: 5200 },
      { x: -10200, z: 13200, rx: 3400, rz: 2500, rot: -0.55, strength: 4250 },

      // Central Desert Island [19] (tilted diamond dunes)
      { x: 400, z: 7500, rx: 6800, rz: 5000, rot: -0.45, strength: 5900 },

      // South Marsh Archipelago [8] (curved delta island)
      { x: -400, z: 14800, rx: 5600, rz: 4200, rot: 0.48, strength: 5250 },

      // SE Rainforest Island [20] (diagonal emerald isle)
      { x: 7500, z: 7500, rx: 6000, rz: 4500, rot: 0.55, strength: 5500 },

      // Far SE Misty Isle [13]
      { x: 7600, z: 14800, rx: 6000, rz: 4300, rot: -0.42, strength: 5300 },

      // Ashkar Fire Island [10]
      { x: 14600, z: 14700, rx: 5500, rz: 4200, rot: -0.52, strength: 5250, cliff: true },
    ],
    straits: [
      // 1. Curved Arctic Sea
      {
        pts: [
          { x: -16500, z: -11200, halfWidth: 1650, depth: 5600 },
          { x: -5800, z: -12600, halfWidth: 1600, depth: 5600 },
          { x: 4600, z: -11600, halfWidth: 1600, depth: 5600 },
          { x: 14500, z: -12400, halfWidth: 1600, depth: 5600 },
          { x: 22500, z: -11000, halfWidth: 1850, depth: 5800 },
        ],
      },
      // Polar Fjord channels splitting [17] into a 2-3 island polar archipelago
      {
        pts: [
          { x: -5200, z: -22500, halfWidth: 1600, depth: 5500 },
          { x: -4200, z: -15800, halfWidth: 1200, depth: 5200 },
          { x: -4800, z: -12200, halfWidth: 1500, depth: 5500 },
        ],
      },
      {
        pts: [
          { x: 8600, z: -22500, halfWidth: 1600, depth: 5500 },
          { x: 7600, z: -15600, halfWidth: 1200, depth: 5200 },
          { x: 6800, z: -11800, halfWidth: 1500, depth: 5500 },
        ],
      },
      // 2. Winding Central-South Sea (keeps [21] joined to [15])
      {
        pts: [
          { x: -16500, z: 4200, halfWidth: 1600, depth: 5600 },
          { x: -7200, z: 4550, halfWidth: 1350, depth: 5300 },
          { x: 600, z: 4250, halfWidth: 1450, depth: 5500 },
          { x: 6800, z: 4100, halfWidth: 1350, depth: 5400 },
          { x: 11300, z: 5600, halfWidth: 1250, depth: 5200 },
          { x: 10900, z: 11200, halfWidth: 1450, depth: 5400 },
          { x: 10600, z: 20200, halfWidth: 1800, depth: 5700 },
        ],
      },
      // 3. Winding Far-South Sea Channel (splits [18]/[19]/[20] from [7]/[8]/[13]/[10])
      {
        pts: [
          { x: -16500, z: 11200, halfWidth: 1650, depth: 5600 },
          { x: -7400, z: 11050, halfWidth: 1350, depth: 5300 },
          { x: 800, z: 10850, halfWidth: 1350, depth: 5400 },
          { x: 7800, z: 11100, halfWidth: 1350, depth: 5400 },
          { x: 16200, z: 11050, halfWidth: 1500, depth: 5500 },
          { x: 24000, z: 12000, halfWidth: 1900, depth: 5800 },
        ],
      },
      // 4. Curved West Sea Channel
      {
        pts: [
          { x: -5200, z: -12500, halfWidth: 1450, depth: 5400 },
          { x: -4500, z: -6800, halfWidth: 1300, depth: 5200 },
          { x: -4050, z: -1100, halfWidth: 1150, depth: 5100 },
          { x: -3750, z: 4300, halfWidth: 1400, depth: 5400 },
          { x: -3400, z: 11000, halfWidth: 1300, depth: 5300 },
          { x: -3100, z: 19200, halfWidth: 1700, depth: 5600 },
        ],
      },
      // 5. NW Fjord separating [9] from [2]
      {
        pts: [
          { x: -16500, z: -4950, halfWidth: 1600, depth: 5500 },
          { x: -8800, z: -5150, halfWidth: 1300, depth: 5200 },
          { x: -4400, z: -4800, halfWidth: 1350, depth: 5200 },
        ],
      },
      // 6. NE Diagonal Strait separating [12]
      {
        pts: [
          { x: 11200, z: -12200, halfWidth: 1450, depth: 5400 },
          { x: 11850, z: -6700, halfWidth: 1300, depth: 5200 },
          { x: 13800, z: -3500, halfWidth: 1400, depth: 5300 },
          { x: 21500, z: -4100, halfWidth: 1850, depth: 5700 },
        ],
      },
      // 7. Curved South-Central Channel separating [19]/[8] from [20]/[13]
      {
        pts: [
          { x: 4250, z: 4250, halfWidth: 1400, depth: 5400 },
          { x: 4300, z: 10950, halfWidth: 1300, depth: 5300 },
          { x: 3700, z: 19200, halfWidth: 1700, depth: 5600 },
        ],
      },
    ],
    riverValleys: [
      [
        { x: 2400, z: -5800, halfWidth: 950 },
        { x: 3600, z: -1600, halfWidth: 1150 },
        { x: 4100, z: 4200, halfWidth: 1500 },
      ],
      [
        { x: 11800, z: -3500, halfWidth: 950 },
        { x: 12400, z: 400, halfWidth: 1100 },
        { x: 11600, z: 4800, halfWidth: 1450 },
      ],
    ],
    mountainSplines: makeMountainSplinesV2(-180),
    passes: BASE_PASSES_V2,
    basins: BASE_BASINS_V2,
    voronoiSeeds: makeOrganicSeedsV2('variantC'),
    bays: [
      { x: 20800, z: -420, rx: 2800, rz: 2600, depth: 3600 },
      { x: -15200, z: -450, rx: 3200, rz: 3600, depth: 4600 },
      { x: -12800, z: 16200, rx: 3000, rz: 2600, depth: 3400 },
    ],
  },
};

// ---------------------------------------------------------------------------------------------
// Offshore volcanic archipelago [14] (elongated rugged volcanic islands, ZERO circular blobs or step walls)
// ---------------------------------------------------------------------------------------------

const ISLANDS_14_V2: readonly { x: number; z: number; rx: number; rz: number; rot: number; h: number }[] = [
  { x: 23420, z: -1650, rx: 3250, rz: 2550, rot: -0.35, h: 295 },
  { x: 22750, z: 3200, rx: 1950, rz: 1220, rot: 0.62, h: 122 },
  { x: 25030, z: 4950, rx: 1550, rz: 960, rot: -0.78, h: 90 },
  { x: 22270, z: -5180, rx: 1680, rz: 1050, rot: 0.48, h: 108 },
  { x: 25180, z: -4860, rx: 1380, rz: 820, rot: -0.52, h: 78 },
];

/**
 * Natural rocky reef & sea-stack clusters around site_siren_rocks (-12595, 15514) in Vịnh Đá Ngầm Ca [6b],
 * surrounded by submerged turquoise shoals (-3 to -10 m) — replacing the old long thin ridged veins.
 */
const REEF_CLUSTERS_6B: readonly { x: number; z: number; rx: number; rz: number; rot: number; peakH: number }[] = [
  { x: -12595, z: 15514, rx: 340, rz: 260, rot: -0.42, peakH: 38 }, // Core Siren Rocks reef under site_siren_rocks
  { x: -11780, z: 15020, rx: 410, rz: 250, rot: 0.55, peakH: 31 },  // NE crescent reef isle
  { x: -11420, z: 15980, rx: 380, rz: 290, rot: -0.64, peakH: 40 }, // SE sea-stack cluster
  { x: -13480, z: 15820, rx: 310, rz: 210, rot: 0.28, peakH: 25 },  // West outer reef stack
  { x: -12350, z: 16820, rx: 440, rz: 260, rot: -0.22, peakH: 28 }, // South barrier reef isle
  { x: -13120, z: 14550, rx: 270, rz: 195, rot: 0.78, peakH: 18 },  // NW low skerry rock
];

const SUBMERGED_SHOALS_6B: readonly { x: number; z: number; rx: number; rz: number; rot: number; depthY: number }[] = [
  { x: -12380, z: 15680, rx: 2550, rz: 2250, rot: -0.35, depthY: -6.5 }, // Main shallow Siren reef shelf
  { x: -10650, z: 16750, rx: 1450, rz: 1100, rot: 0.48, depthY: -7.5 },  // SE submerged coral/rock bank
  { x: -14150, z: 14950, rx: 1350, rz: 1050, rot: -0.52, depthY: -8.5 }, // NW submerged shoal
];

// ---------------------------------------------------------------------------------------------
// Core Phase 1B Evaluator (purely functional, never reads baked tiles)
// ---------------------------------------------------------------------------------------------

const SURFACE_REGIONS_ORDER: readonly RegionId[] = [
  '1', '2', '4', '5', '7', '8', '9', '10', '11', '12', '13', '15', '17', '18', '19', '20', '21',
];
const SURFACE_REGION_INDEX: Partial<Record<RegionId, number>> = Object.fromEntries(
  SURFACE_REGIONS_ORDER.map((id, i) => [id, i]),
);

interface PreparedSeed {
  regionIdx: number;
  x: number;
  z: number;
  bias: number;
  ridgeZone: number;
}

interface PreparedLobe {
  x: number;
  z: number;
  invRx: number;
  invRz: number;
  maxR: number;
  cos: number;
  sin: number;
  strength: number;
  cliff: boolean;
}

export interface TileSampleOut {
  height: number;
  region: RegionId | null;
  coast: number;
  blend: RegionBlendV2;
}

export interface WorldShapeTileSampler {
  /** Bit-exact equivalent of sampleAll + getRegionBlend, writing into `out` with zero heap allocations. */
  sampleInto(x: number, z: number, out: TileSampleOut): void;
}

export class WorldShapeV2 {
  private readonly cfg: WorldShapeVariantConfig;
  private readonly seed: number;
  private readonly polarRidgeCurve: readonly { x: number; z: number }[];
  private readonly centralRidgeCurve: readonly { x: number; z: number }[];
  private readonly preparedSeeds: readonly PreparedSeed[];
  private readonly preparedLobes: readonly PreparedLobe[];
  private readonly scratchDist = new Float64Array(SURFACE_REGIONS_ORDER.length);

  constructor(variant: WorldShapeVariantId, baseSeed: number) {
    this.cfg = WORLD_SHAPE_VARIANTS[variant];
    this.seed = baseSeed + this.cfg.seedOffset;
    this.polarRidgeCurve = this.cfg.mountainSplines[4].map((p) => ({ x: p.x, z: p.z + 3600 }));
    this.centralRidgeCurve = this.cfg.mountainSplines[0].map((p) => ({ x: p.x, z: p.z + 2800 }));
    this.preparedSeeds = this.cfg.voronoiSeeds.map((s) => ({
      regionIdx: SURFACE_REGION_INDEX[s.region] ?? 0,
      x: s.x,
      z: s.z,
      bias: s.bias,
      ridgeZone: s.ridgeZone,
    }));
    this.preparedLobes = this.cfg.landmasses.map((l) => ({
      x: l.x,
      z: l.z,
      invRx: 1 / l.rx,
      invRz: 1 / l.rz,
      maxR: Math.max(l.rx, l.rz),
      cos: Math.cos(l.rot),
      sin: Math.sin(l.rot),
      strength: l.strength,
      cliff: Boolean(l.cliff),
    }));
  }

  get config(): WorldShapeVariantConfig {
    return this.cfg;
  }

  /** Smooth 4-octave isotropic domain warp (curves region borders organically even at 5 km close-up zoom!). */
  private warpVoronoiPoint(x: number, z: number): [number, number] {
    const f1 = this.cfg.voronoiWarpFreq;
    const f2 = f1 * 2.15;
    const f3 = f1 * 4.2;
    const f4 = f1 * 8.6; // ~1.3 km smooth bend wavelength -> kills straight diagonal lines in close-ups!
    const amp = this.cfg.voronoiWarpAmp;
    const wx =
      (simplexFbm2D(x * f1, z * f1, this.seed + 501, 2) - 0.5) * 2 * amp +
      (simplexFbm2D(x * f2 + 31, z * f2 - 19, this.seed + 509, 2) - 0.5) * 0.58 * amp +
      (simplexFbm2D(x * f3 - 13, z * f3 + 29, this.seed + 521, 1) - 0.5) * 0.28 * amp +
      (simplexFbm2D(x * f4 + 5.7, z * f4 - 9.3, this.seed + 541, 1) - 0.5) * 0.14 * amp;
    const wz =
      (simplexFbm2D(x * f1 + 47, z * f1 + 47, this.seed + 503, 2) - 0.5) * 2 * amp +
      (simplexFbm2D(x * f2 - 23, z * f2 + 41, this.seed + 511, 2) - 0.5) * 0.58 * amp +
      (simplexFbm2D(x * f3 + 19, z * f3 - 37, this.seed + 523, 1) - 0.5) * 0.28 * amp +
      (simplexFbm2D(x * f4 - 11.2, z * f4 + 7.4, this.seed + 547, 1) - 0.5) * 0.14 * amp;
    return [x + wx, z + wz];
  }

  getRegionBlend(x: number, z: number): RegionBlendV2 {
    const [px, pz] = this.warpVoronoiPoint(x, z);

    const southOfPolar = signedSouthOfCurve(px, pz, this.polarRidgeCurve);
    const southOfCentral = signedSouthOfCurve(px, pz, this.centralRidgeCurve);
    const polarT = ss(-1600, 1600, southOfPolar);
    const centralT = ss(-1500, 1500, southOfCentral);

    const dists = this.scratchDist;
    dists.fill(Infinity);

    const seeds = this.preparedSeeds;
    for (let i = 0; i < seeds.length; i++) {
      const s = seeds[i];
      const dx = px - s.x;
      const dz = pz - s.z;
      let d = Math.sqrt(dx * dx + dz * dz) + s.bias;

      if (s.ridgeZone === 0) {
        d += polarT * 1800;
      } else if (s.ridgeZone === 1) {
        d += (1 - polarT) * 1800 + centralT * 850;
      } else if (s.ridgeZone >= 2) {
        d += (1 - centralT) * 950;
      }

      if (d < dists[s.regionIdx]) {
        dists[s.regionIdx] = d;
      }
    }

    let i0 = 0, i1 = 0, i2 = 0, i3 = 0;
    let d0 = Infinity, d1 = Infinity, d2 = Infinity, d3 = Infinity;
    for (let idx = 0; idx < dists.length; idx++) {
      const d = dists[idx];
      if (d < d0) {
        d3 = d2; i3 = i2;
        d2 = d1; i2 = i1;
        d1 = d0; i1 = i0;
        d0 = d; i0 = idx;
      } else if (d < d1) {
        d3 = d2; i3 = i2;
        d2 = d1; i2 = i1;
        d1 = d; i1 = idx;
      } else if (d < d2) {
        d3 = d2; i3 = i2;
        d2 = d; i2 = idx;
      } else if (d < d3) {
        d3 = d; i3 = idx;
      }
    }

    const band = this.cfg.blendHalfWidth * 2;
    const invBand = 1 / band;

    const w0 = 1;
    const w1 = d1 < d0 + band ? Math.pow(1 - (d1 - d0) * invBand, 1.6) : 0;
    const w2 = d2 < d0 + band ? Math.pow(1 - (d2 - d0) * invBand, 1.6) : 0;
    const w3 = d3 < d0 + band ? Math.pow(1 - (d3 - d0) * invBand, 1.6) : 0;
    const invSum = 1 / (w0 + w1 + w2 + w3);

    return {
      ids: [
        SURFACE_REGIONS_ORDER[i0],
        SURFACE_REGIONS_ORDER[i1],
        SURFACE_REGIONS_ORDER[i2],
        SURFACE_REGIONS_ORDER[i3],
      ],
      w: [w0 * invSum, w1 * invSum, w2 * invSum, w3 * invSum],
    };
  }

  getDominantLandRegion(x: number, z: number): RegionId {
    const [px, pz] = this.warpVoronoiPoint(x, z);

    const southOfPolar = signedSouthOfCurve(px, pz, this.polarRidgeCurve);
    const southOfCentral = signedSouthOfCurve(px, pz, this.centralRidgeCurve);
    const polarT = ss(-1600, 1600, southOfPolar);
    const centralT = ss(-1500, 1500, southOfCentral);

    let bestD = Infinity;
    let bestIdx = 0;
    const seeds = this.preparedSeeds;
    for (let i = 0; i < seeds.length; i++) {
      const s = seeds[i];
      const dx = px - s.x;
      const dz = pz - s.z;
      let d = Math.sqrt(dx * dx + dz * dz) + s.bias;
      if (s.ridgeZone === 0) d += polarT * 1800;
      else if (s.ridgeZone === 1) d += (1 - polarT) * 1800 + centralT * 850;
      else if (s.ridgeZone >= 2) d += (1 - centralT) * 950;
      if (d < bestD) {
        bestD = d;
        bestIdx = s.regionIdx;
      }
    }
    return SURFACE_REGIONS_ORDER[bestIdx];
  }

  /**
   * Smooth C1 organic fractal archipelago coastline SDF (world m): positive = inland, negative = sea.
   * Uses STRONG domain-warped tectonic distortion (4+ km!) + multi-octave fractal fjords/coves/islets
   * so NO landmass or sea strait ever looks rectangular or grid-aligned!
   */
  getCoastDistance(x: number, z: number): number {
    // Strong macro tectonic warp applied to BOTH landmass lobes AND sea straits!
    const wAmp = this.cfg.coastWarpAmp;
    const cxw =
      (fbm2D(x * 0.000075 + 7.1, z * 0.000075 - 3.9, this.seed + 351, 2) - 0.5) * 2 * wAmp +
      (fbm2D(x * 0.00021 - 19.3, z * 0.00021 + 11.7, this.seed + 359, 2) - 0.5) * 0.52 * wAmp;
    const czw =
      (fbm2D(x * 0.000075 - 13.7, z * 0.000075 + 21.4, this.seed + 353, 2) - 0.5) * 2 * wAmp +
      (fbm2D(x * 0.00021 + 29.1, z * 0.00021 - 17.8, this.seed + 367, 2) - 0.5) * 0.52 * wAmp;
    const wx = x + cxw;
    const wz = z + czw;

    // 1. Smooth soft-maximum of irregularly rotated continental lobes in warped tectonic space
    let d = -3500;
    const lobes = this.preparedLobes;
    for (let i = 0; i < lobes.length; i++) {
      const l = lobes[i];
      const dx = wx - l.x;
      const dz = wz - l.z;
      const lx = (dx * l.cos - dz * l.sin) * l.invRx;
      const lz = (dx * l.sin + dz * l.cos) * l.invRz;
      const r = Math.sqrt(lx * lx + lz * lz);
      if (r < 2.3) {
        const val = (1 - r) * l.strength;
        const h = clamp(0.5 + (0.5 * (val - d)) / 950, 0, 1);
        d = lerp(d, val, h) + 950 * h * (1 - h);
      }
    }

    // 2. Carve sweeping domain-warped sea straits & inland seas (C1 smooth-max per segment -> zero jumps!)
    const widthMod = 0.72 + 0.58 * simplexFbm2D(x * 0.00018 + 41, z * 0.00018 - 17, this.seed + 419, 2);
    for (const strait of this.cfg.straits) {
      d -= evalStraitCarve(wx, wz, strait, widthMod);
    }

    // 3. Rich multi-octave isotropic fractal coastline detail (dramatic bays, ragged peninsulas, coves & rocky capes!)
    d += (simplexFbm2D(x * 0.00018, z * 0.00018, this.seed + 301, 3) - 0.5) * 3500;
    d += (simplexFbm2D(x * 0.00052, z * 0.00052, this.seed + 307, 3) - 0.5) * 1800;
    d += (simplexFbm2D(x * 0.00145, z * 0.00145, this.seed + 313, 2) - 0.5) * 720;

    // 4. Named coastal bays
    for (const bay of this.cfg.bays) {
      const e = 1 - Math.hypot((x - bay.x) / bay.rx, (z - bay.z) / bay.rz);
      if (e > -0.25) {
        d -= ss(-0.25, 0.88, e) * bay.depth;
      }
    }

    // 5. Rugged warped local dry-site headland guard (NO circular blobs like old town_oc_dao!)
    if (d < 420) {
      for (let i = 0; i < DRY_SITE_GUARDS.length; i++) {
        const g = DRY_SITE_GUARDS[i];
        const dx = x - g.x;
        const dz = z - g.z;
        const distSq = dx * dx + dz * dz;
        const outer = g.r * 2.9;
        if (distSq < outer * outer) {
          // Domain-warp distance so coastal headlands have organic ragged capes & coves, never circles!
          const ang = Math.atan2(dz, dx);
          const capeMod =
            1 +
            0.26 * Math.sin(ang * 3 + i * 1.7) +
            0.16 * Math.cos(ang * 5 - i * 0.9) +
            (simplexFbm2D(x * 0.0014, z * 0.0014, this.seed + 383 + i * 7, 2) - 0.5) * 0.52;
          const dist = Math.sqrt(distSq) / Math.max(0.55, capeMod);
          const lift = 1 - ss(g.r * 0.55, g.r * 2.15, dist);
          const target = 420;
          if (d < target) {
            d = lerp(d, target, lift);
          }
        }
      }
    }

    // 6. Smooth harbor shoreline anchor at Bờ Đông [15]: site_east_port (17702, -55) on dry quay,
    //    pier_east_port (x = 17742..17882, z = -55) reaching cleanly into harbor water.
    const harborDist = Math.hypot((x - 17755) / 1150, (z - -55) / 1400);
    if (harborDist < 1.35) {
      const hm = 1 - ss(0.28, 1.35, harborDist);
      const targetCoast = 17748 - x;
      d = lerp(d, targetCoast, hm * 0.996);
    }

    return d;
  }

  getSeaRegionAt(x: number, z: number): RegionId | null {
    if (x < -9120) return z < 11388 ? '6' : '6b';
    if (z > 18240 && x < -3360) return '6b';
    if (x > 17760) return '14';
    return null;
  }

  getRegionAt(x: number, z: number): RegionId | null {
    const d = this.getCoastDistance(x, z);
    if (d >= 0) {
      return this.getDominantLandRegion(x, z);
    }
    return this.getSeaRegionAt(x, z);
  }

  private evalSeaStackHeight6b(x: number, z: number, baseH: number, offshore: number): number {
    if (x > -8200 || x < -17200 || z < 11800 || z > 20200) return baseH;
    const offFade = ss(220, 760, offshore);
    if (offFade <= 0) return baseH;

    let h = baseH;

    // 1. Broad submerged turquoise shoals (-3..-10 m below SEA_LEVEL, organic warped outlines)
    for (let idx = 0; idx < SUBMERGED_SHOALS_6B.length; idx++) {
      const sh = SUBMERGED_SHOALS_6B[idx];
      const dx = x - sh.x;
      const dz = z - sh.z;
      const maxR = Math.max(sh.rx, sh.rz);
      if (Math.abs(dx) > maxR * 1.65 || Math.abs(dz) > maxR * 1.65) continue;
      const c = Math.cos(sh.rot);
      const s = Math.sin(sh.rot);
      const lx = (dx * c - dz * s) / sh.rx;
      const lz = (dx * s + dz * c) / sh.rz;
      const rRaw = Math.hypot(lx, lz);
      if (rRaw < 1.55) {
        const wob = (simplexFbm2D(x * 0.00085, z * 0.00085, this.seed + 621 + idx * 17, 2) - 0.5) * 0.42;
        const rEff = rRaw / Math.max(0.55, 1 + wob);
        if (rEff < 1.38) {
          const m = (1 - ss(0.32, 1.38, rEff)) * offFade;
          const ripple = (simplexFbm2D(x * 0.0022, z * 0.0022, this.seed + 641 + idx * 11, 2) - 0.5) * 4.2;
          const shoalTarget = sh.depthY + ripple;
          const blended = lerp(baseH, Math.max(baseH, shoalTarget), m);
          if (blended > h) h = blended;
        }
      }
    }

    // 2. Natural emergent rocky reef clusters around site_siren_rocks (organic warped islets, zero vein strips!)
    for (let idx = 0; idx < REEF_CLUSTERS_6B.length; idx++) {
      const rc = REEF_CLUSTERS_6B[idx];
      const dx = x - rc.x;
      const dz = z - rc.z;
      const maxR = Math.max(rc.rx, rc.rz);
      if (Math.abs(dx) > maxR * 2.1 || Math.abs(dz) > maxR * 2.1) continue;
      const c = Math.cos(rc.rot);
      const s = Math.sin(rc.rot);
      const lx = (dx * c - dz * s) / rc.rx;
      const lz = (dx * s + dz * c) / rc.rz;
      const rRaw = Math.hypot(lx, lz);
      if (rRaw < 1.95) {
        const ang = Math.atan2(lz, lx);
        const cragMod =
          1 +
          0.22 * Math.sin(ang * 3 + idx * 1.8) +
          0.14 * Math.cos(ang * 5 - idx * 1.1) +
          (simplexFbm2D(x * 0.0026, z * 0.0026, this.seed + 661 + idx * 19, 2) - 0.5) * 0.46;
        const rEff = rRaw / Math.max(0.55, cragMod);
        if (rEff < 1.55) {
          const rise = Math.pow(1 - ss(0.0, 1.55, rEff), 1.65);
          const crag = (simplexRidged2D(x * 0.0038, z * 0.0038, this.seed + 683 + idx * 7, 2) - 0.45) * 14 * rise;
          const reefH = -28 + (rc.peakH + 28) * rise + crag;
          const blended = lerp(baseH, reefH, offFade);
          if (blended > h) h = blended;
        }
      }
    }

    return h;
  }

  private evalIslands14Height(x: number, z: number, baseH: number, coast: number): number {
    if (x <= 17400) return baseH;
    // Strictly 0 at coast >= -20 so islands NEVER create a discontinuity across mainland coast = 0!
    const offshoreFade = ss(-20, -680, coast);
    if (offshoreFade <= 0) return baseH;
    const eastFade = ss(17400, 18600, x) * offshoreFade;
    let h = baseH;
    for (let idx = 0; idx < ISLANDS_14_V2.length; idx++) {
      const isl = ISLANDS_14_V2[idx];
      const dx = x - isl.x;
      const dz = z - isl.z;
      const maxR = Math.max(isl.rx, isl.rz);
      if (Math.abs(dx) > maxR * 1.9 || Math.abs(dz) > maxR * 1.9) continue;
      // Rotate into island local frame + strong Simplex domain warp for rugged volcanic capes & coves!
      const c = Math.cos(isl.rot);
      const s = Math.sin(isl.rot);
      const lx = (dx * c - dz * s) / isl.rx;
      const lz = (dx * s + dz * c) / isl.rz;
      const ang = Math.atan2(lz, lx);
      const rRaw = Math.hypot(lx, lz);
      if (rRaw < 1.85) {
        const capeHarmonics =
          0.22 * Math.sin(ang * 3 + idx * 1.9) +
          0.14 * Math.cos(ang * 5 - idx * 1.1) +
          0.09 * Math.sin(ang * 7 + idx * 0.7);
        const fractalWob =
          (simplexFbm2D(x * 0.00075, z * 0.00075, this.seed + 141 + idx * 13, 3) - 0.5) * 0.58 +
          (simplexFbm2D(x * 0.0021, z * 0.0021, this.seed + 163 + idx * 11, 2) - 0.5) * 0.24;
        const rEff = rRaw / Math.max(0.5, 1 + capeHarmonics + fractalWob);
        if (rEff < 1.48) {
          const rise = Math.pow(1 - ss(0, 1.48, rEff), 1.82);
          let ih = -118 + (isl.h + 118) * rise;
          ih += (ridgedFbm(x, z, 0.0012, this.seed + 149, 3) - 0.4) * 38 * rise;
          const blended = lerp(baseH, ih, eastFade);
          if (blended > h) h = blended;
        }
      }
    }
    return h;
  }

  getDryRegionFast(x: number, z: number, threshold = -0.55): RegionId | null {
    const coast = this.getCoastDistance(x, z);
    if (coast >= 0) {
      return this.getDominantLandRegion(x, z);
    }
    const offshore = -coast;
    let h = 0.9 - Math.min(offshore, 160) * 0.075 - ss(160, 2200, offshore) * 106;
    if (h >= threshold) {
      return this.getSeaRegionAt(x, z);
    }
    if (x < -8200 && z > 11800) {
      h = this.evalSeaStackHeight6b(x, z, h, offshore);
      if (h >= threshold) return this.getSeaRegionAt(x, z);
    }
    if (x > 17400) {
      const ih = this.evalIslands14Height(x, z, h, coast);
      if (ih >= threshold) return this.getSeaRegionAt(x, z);
    }
    return null;
  }

  private baseRegionElevation(id: RegionId, x: number, z: number): number {
    const nLarge = fbm2D(x * 0.00028, z * 0.00028, this.seed + 811, 3);
    const nMed = fbm2D(x * 0.0011, z * 0.0011, this.seed + 823, 2);
    switch (id) {
      case '1':
        return 7 + (nLarge - 0.5) * 18 + (nMed - 0.5) * 5;
      case '2':
        return 28 + (nLarge - 0.5) * 48 + (nMed - 0.5) * 12;
      case '4':
        return 125 + ridgedFbm(x, z, 0.00042, this.seed + 41, 3) * 155 + nMed * 24;
      case '5':
        return 165 + ridgedFbm(x, z, 0.00038, this.seed + 51, 3) * 195 + nMed * 26;
      case '7':
        return 12 + (nLarge - 0.5) * 20 + (nMed - 0.5) * 5;
      case '8':
        return 6 + (nLarge - 0.5) * 11 + (nMed - 0.5) * 3;
      case '9':
        return 105 + ridgedFbm(x, z, 0.00042, this.seed + 91, 3) * 135 + nMed * 20;
      case '10':
        return 95 + ridgedFbm(x, z, 0.00046, this.seed + 101, 3) * 130 + nMed * 20;
      case '11':
        return 18 + (nLarge - 0.5) * 26 + (nMed - 0.5) * 6;
      case '12':
        return 95 + ridgedFbm(x, z, 0.00045, this.seed + 121, 3) * 105 + nMed * 16;
      case '13':
        return 20 + (nLarge - 0.5) * 32 + (nMed - 0.5) * 8;
      case '15':
        return 8 + (nLarge - 0.5) * 14 + (nMed - 0.5) * 4;
      case '17':
        return 62 + ridgedFbm(x, z, 0.00038, this.seed + 171, 3) * 115 + nMed * 18;
      case '18':
        return 15 + (nLarge - 0.5) * 24 + (nMed - 0.5) * 6;
      case '19':
        return 38 + (nLarge - 0.5) * 42 + (nMed - 0.5) * 12;
      case '20':
        return 32 + (nLarge - 0.5) * 44 + (nMed - 0.5) * 12;
      case '21':
        return 64 + ridgedFbm(x, z, 0.00048, this.seed + 211, 3) * 95 + nMed * 16;
      default:
        return 12;
    }
  }

  /**
   * Combined height + region + coast query (mathematically identical to calling
   * `getNaturalHeight`, `getRegionAt`, and `getCoastDistance` separately, but computes
   * `coast` once and skips inland Voronoi/splines/basins/passes when offshore).
   */
  sampleAll(x: number, z: number): { height: number; region: RegionId | null; coast: number } {
    const coast = this.getCoastDistance(x, z);
    if (coast < 0) {
      const offshore = -coast;
      let h = 0.9 - Math.min(offshore, 160) * 0.075 - ss(160, 2200, offshore) * 106;

      if (x < -8200 && z < 12500) {
        const westFade = ss(-8200, -10200, x);
        const shelfNoise = (fbm2D(x * 0.00075, z * 0.00075, this.seed + 611, 3) - 0.5) * 5;
        const shelfH = -11.5 + shelfNoise;
        const coastShelf = ss(180, 750, offshore) * (1 - ss(3200, 5200, offshore)) * (1 - ss(9200, 12000, z));
        const coralDist = Math.hypot((x - -14976) / 920, (z - -55) / 1080);
        const coralBank = 1 - ss(0.45, 1.35, coralDist);
        const shelfMask = Math.max(coastShelf * westFade, coralBank);
        h = lerp(h, shelfH, shelfMask);

        const tdx = (x - V2_SHOT_ANCHORS.s3Palace.x) / 680;
        const tdz = (z - V2_SHOT_ANCHORS.s3Palace.z) / 1100;
        const tDist = Math.hypot(tdx, tdz);
        if (tDist < 1.55) {
          const trenchMask = 1 - ss(0.35, 1.55, tDist);
          const trenchFloor = -96.5 + (fbm2D(x * 0.0022, z * 0.0022, this.seed + 677, 2) - 0.5) * 5;
          h = lerp(h, trenchFloor, trenchMask);
        }
      }

      h = this.evalSeaStackHeight6b(x, z, h, offshore);
      h = this.evalIslands14Height(x, z, h, coast);
      return { height: h, region: this.getSeaRegionAt(x, z), coast };
    }

    const blend = this.getRegionBlend(x, z);
    let landH = 0;
    for (let i = 0; i < 4; i++) {
      if (blend.w[i] < 1e-4) continue;
      landH += blend.w[i] * this.baseRegionElevation(blend.ids[i], x, z);
    }

    const ridgeNoise = ridgedFbm(x, z, 0.00038, this.seed + 901, 3);
    const fineNoise = simplexFbm2D(x * 0.0014, z * 0.0014, this.seed + 919, 2);
    let splineLift = 0;
    for (const spline of this.cfg.mountainSplines) {
      const segLift = evalSplineLift(x, z, spline, ridgeNoise, fineNoise);
      if (segLift > 0) {
        splineLift = smaxZero(splineLift, segLift, 32);
      }
    }
    landH += splineLift;

    for (const b of this.cfg.basins) {
      const dx = x - b.x;
      const dz = z - b.z;
      const c = Math.cos(b.rot);
      const s = Math.sin(b.rot);
      const lx = (dx * c - dz * s) / b.rx;
      const lz = (dx * s + dz * c) / b.rz;
      const r = Math.hypot(lx, lz);
      if (r < 1.3) {
        const m = (1 - ss(0.25, 1.3, r)) * b.strength;
        landH = lerp(landH, Math.min(landH, b.targetHeight + (landH - b.targetHeight) * 0.32), m);
      }
    }

    for (const rv of this.cfg.riverValleys) {
      const m = evalValleyMask(x, z, rv);
      if (m > 0) {
        landH = lerp(landH, Math.min(landH, 8 + landH * 0.14), m * 0.82);
      }
    }

    for (const p of this.cfg.passes) {
      const d = Math.hypot(x - p.x, z - p.z);
      if (d < p.radius * 1.6) {
        const cut = 1 - ss(p.radius * 0.35, p.radius * 1.6, d);
        if (landH > p.targetHeight) {
          landH = lerp(landH, p.targetHeight, cut * 0.85);
        }
      }
    }

    let cliffFactor = 0;
    for (const l of this.preparedLobes) {
      if (!l.cliff) continue;
      const dx = x - l.x;
      const dz = z - l.z;
      const lx = (dx * l.cos - dz * l.sin) * l.invRx;
      const lz = (dx * l.sin + dz * l.cos) * l.invRz;
      const e = 1 - Math.sqrt(lx * lx + lz * lz);
      if (e > -0.15) cliffFactor = Math.max(cliffFactor, ss(-0.15, 0.55, e));
    }

    const transitionDist = lerp(2450, 1550, cliffFactor);
    const beach = Math.min(4.8, 0.9 + coast * 0.006);
    const h = beach + (landH - beach) * ss(60, transitionDist, coast);
    return { height: h, region: blend.ids[0], coast };
  }

  /** Writes region blend into caller-owned `out` with zero heap allocations (bit-identical to `getRegionBlend`). */
  fillRegionBlend(x: number, z: number, out: RegionBlendV2): void {
    const f1 = this.cfg.voronoiWarpFreq;
    const f2 = f1 * 2.15;
    const f3 = f1 * 4.2;
    const f4 = f1 * 8.6;
    const amp = this.cfg.voronoiWarpAmp;
    const px =
      x +
      (simplexFbm2D(x * f1, z * f1, this.seed + 501, 2) - 0.5) * 2 * amp +
      (simplexFbm2D(x * f2 + 31, z * f2 - 19, this.seed + 509, 2) - 0.5) * 0.58 * amp +
      (simplexFbm2D(x * f3 - 13, z * f3 + 29, this.seed + 521, 1) - 0.5) * 0.28 * amp +
      (simplexFbm2D(x * f4 + 5.7, z * f4 - 9.3, this.seed + 541, 1) - 0.5) * 0.14 * amp;
    const pz =
      z +
      (simplexFbm2D(x * f1 + 47, z * f1 + 47, this.seed + 503, 2) - 0.5) * 2 * amp +
      (simplexFbm2D(x * f2 - 23, z * f2 + 41, this.seed + 511, 2) - 0.5) * 0.58 * amp +
      (simplexFbm2D(x * f3 + 19, z * f3 - 37, this.seed + 523, 1) - 0.5) * 0.28 * amp +
      (simplexFbm2D(x * f4 - 11.2, z * f4 + 7.4, this.seed + 547, 1) - 0.5) * 0.14 * amp;

    const southOfPolar = signedSouthOfCurve(px, pz, this.polarRidgeCurve);
    const southOfCentral = signedSouthOfCurve(px, pz, this.centralRidgeCurve);
    const polarT = ss(-1600, 1600, southOfPolar);
    const centralT = ss(-1500, 1500, southOfCentral);

    const dists = this.scratchDist;
    dists.fill(Infinity);

    const seeds = this.preparedSeeds;
    for (let i = 0; i < seeds.length; i++) {
      const s = seeds[i];
      const dx = px - s.x;
      const dz = pz - s.z;
      let d = Math.sqrt(dx * dx + dz * dz) + s.bias;

      if (s.ridgeZone === 0) {
        d += polarT * 1800;
      } else if (s.ridgeZone === 1) {
        d += (1 - polarT) * 1800 + centralT * 850;
      } else if (s.ridgeZone >= 2) {
        d += (1 - centralT) * 950;
      }

      if (d < dists[s.regionIdx]) {
        dists[s.regionIdx] = d;
      }
    }

    let i0 = 0, i1 = 0, i2 = 0, i3 = 0;
    let d0 = Infinity, d1 = Infinity, d2 = Infinity, d3 = Infinity;
    for (let idx = 0; idx < dists.length; idx++) {
      const d = dists[idx];
      if (d < d0) {
        d3 = d2; i3 = i2;
        d2 = d1; i2 = i1;
        d1 = d0; i1 = i0;
        d0 = d; i0 = idx;
      } else if (d < d1) {
        d3 = d2; i3 = i2;
        d2 = d1; i2 = i1;
        d1 = d; i1 = idx;
      } else if (d < d2) {
        d3 = d2; i3 = i2;
        d2 = d; i2 = idx;
      } else if (d < d3) {
        d3 = d; i3 = idx;
      }
    }

    const band = this.cfg.blendHalfWidth * 2;
    const invBand = 1 / band;

    const w0 = 1;
    const w1 = d1 < d0 + band ? Math.pow(1 - (d1 - d0) * invBand, 1.6) : 0;
    const w2 = d2 < d0 + band ? Math.pow(1 - (d2 - d0) * invBand, 1.6) : 0;
    const w3 = d3 < d0 + band ? Math.pow(1 - (d3 - d0) * invBand, 1.6) : 0;
    const invSum = 1 / (w0 + w1 + w2 + w3);

    out.ids[0] = SURFACE_REGIONS_ORDER[i0];
    out.ids[1] = SURFACE_REGIONS_ORDER[i1];
    out.ids[2] = SURFACE_REGIONS_ORDER[i2];
    out.ids[3] = SURFACE_REGIONS_ORDER[i3];
    out.w[0] = w0 * invSum;
    out.w[1] = w1 * invSum;
    out.w[2] = w2 * invSum;
    out.w[3] = w3 * invSum;
  }

  /**
   * Builds a tile-scoped spatial-culled sampler over `[minX..maxX] x [minZ..maxZ]`.
   * Pre-filters lobes, straits, bays, dry-site guards, mountain splines, basins, river valleys,
   * passes, cliff lobes and offshore checks ONCE per tile while executing the exact same
   * arithmetic in the exact same order -> bit-identical to `sampleAll` + `getRegionBlend`.
   */
  createTileSampler(minX: number, maxX: number, minZ: number, maxZ: number): WorldShapeTileSampler {
    const warpPad = Math.ceil(this.cfg.coastWarpAmp * 1.35) + 16;
    const wMinX = minX - warpPad;
    const wMaxX = maxX + warpPad;
    const wMinZ = minZ - warpPad;
    const wMaxZ = maxZ + warpPad;

    const tileLobes = this.preparedLobes.filter((l) => {
      const r = l.maxR * 2.35;
      return l.x + r >= wMinX && l.x - r <= wMaxX && l.z + r >= wMinZ && l.z - r <= wMaxZ;
    });

    const tileStraits = this.cfg.straits.filter((st) => {
      let sMinX = Infinity, sMaxX = -Infinity, sMinZ = Infinity, sMaxZ = -Infinity;
      for (let i = 0; i < st.pts.length; i++) {
        const p = st.pts[i];
        const pad = p.halfWidth * 1.32 * 1.5 + 16;
        if (p.x - pad < sMinX) sMinX = p.x - pad;
        if (p.x + pad > sMaxX) sMaxX = p.x + pad;
        if (p.z - pad < sMinZ) sMinZ = p.z - pad;
        if (p.z + pad > sMaxZ) sMaxZ = p.z + pad;
      }
      return sMaxX >= wMinX && sMinX <= wMaxX && sMaxZ >= wMinZ && sMinZ <= wMaxZ;
    });

    const tileBays = this.cfg.bays.filter((b) => {
      const padX = b.rx * 1.28;
      const padZ = b.rz * 1.28;
      return b.x + padX >= minX && b.x - padX <= maxX && b.z + padZ >= minZ && b.z - padZ <= maxZ;
    });

    const tileDryGuards: { x: number; z: number; r: number; origIdx: number }[] = [];
    for (let i = 0; i < DRY_SITE_GUARDS.length; i++) {
      const g = DRY_SITE_GUARDS[i];
      const pad = g.r * 2.95;
      if (g.x + pad >= minX && g.x - pad <= maxX && g.z + pad >= minZ && g.z - pad <= maxZ) {
        tileDryGuards.push({ x: g.x, z: g.z, r: g.r, origIdx: i });
      }
    }

    const tileHarbor = 17755 + 1150 * 1.36 >= minX && 17755 - 1150 * 1.36 <= maxX && -55 + 1400 * 1.36 >= minZ && -55 - 1400 * 1.36 <= maxZ;

    const tileSplines = this.cfg.mountainSplines.filter((sp) => {
      let sMinX = Infinity, sMaxX = -Infinity, sMinZ = Infinity, sMaxZ = -Infinity;
      for (let i = 0; i < sp.length; i++) {
        const p = sp[i];
        const pad = p.halfWidth * 1.36 + 8;
        if (p.x - pad < sMinX) sMinX = p.x - pad;
        if (p.x + pad > sMaxX) sMaxX = p.x + pad;
        if (p.z - pad < sMinZ) sMinZ = p.z - pad;
        if (p.z + pad > sMaxZ) sMaxZ = p.z + pad;
      }
      return sMaxX >= minX && sMinX <= maxX && sMaxZ >= minZ && sMinZ <= maxZ;
    });

    const tileBasins = this.cfg.basins.filter((b) => {
      const pad = Math.max(b.rx, b.rz) * 1.32;
      return b.x + pad >= minX && b.x - pad <= maxX && b.z + pad >= minZ && b.z - pad <= maxZ;
    });

    const tileValleys = this.cfg.riverValleys.filter((rv) => {
      let sMinX = Infinity, sMaxX = -Infinity, sMinZ = Infinity, sMaxZ = -Infinity;
      for (let i = 0; i < rv.length; i++) {
        const p = rv[i];
        const pad = p.halfWidth * 1.42;
        if (p.x - pad < sMinX) sMinX = p.x - pad;
        if (p.x + pad > sMaxX) sMaxX = p.x + pad;
        if (p.z - pad < sMinZ) sMinZ = p.z - pad;
        if (p.z + pad > sMaxZ) sMaxZ = p.z + pad;
      }
      return sMaxX >= minX && sMinX <= maxX && sMaxZ >= minZ && sMinZ <= maxZ;
    });

    const tilePasses = this.cfg.passes.filter((p) => {
      const pad = p.radius * 1.62;
      return p.x + pad >= minX && p.x - pad <= maxX && p.z + pad >= minZ && p.z - pad <= maxZ;
    });

    const tileCliffLobes = this.preparedLobes.filter((l) => {
      if (!l.cliff) return false;
      const pad = l.maxR * 1.18;
      return l.x + pad >= minX && l.x - pad <= maxX && l.z + pad >= minZ && l.z - pad <= maxZ;
    });

    const hasWestShelf = minX < -8200 && minZ < 12500;
    const hasSea6b = minX < -8200 && maxX > -17200 && maxZ > 11800 && minZ < 20200;
    const hasIslands14 = maxX > 17400;
    const self = this;
    const wAmp = this.cfg.coastWarpAmp;
    const seed = this.seed;

    return {
      sampleInto(x: number, z: number, out: TileSampleOut): void {
        // 1. Tile-culled getCoastDistance (exact same arithmetic as WorldShapeV2.getCoastDistance)
        const cxw =
          (fbm2D(x * 0.000075 + 7.1, z * 0.000075 - 3.9, seed + 351, 2) - 0.5) * 2 * wAmp +
          (fbm2D(x * 0.00021 - 19.3, z * 0.00021 + 11.7, seed + 359, 2) - 0.5) * 0.52 * wAmp;
        const czw =
          (fbm2D(x * 0.000075 - 13.7, z * 0.000075 + 21.4, seed + 353, 2) - 0.5) * 2 * wAmp +
          (fbm2D(x * 0.00021 + 29.1, z * 0.00021 - 17.8, seed + 367, 2) - 0.5) * 0.52 * wAmp;
        const wx = x + cxw;
        const wz = z + czw;

        let coast = -3500;
        for (let i = 0; i < tileLobes.length; i++) {
          const l = tileLobes[i];
          const dx = wx - l.x;
          const dz = wz - l.z;
          const lx = (dx * l.cos - dz * l.sin) * l.invRx;
          const lz = (dx * l.sin + dz * l.cos) * l.invRz;
          const r = Math.sqrt(lx * lx + lz * lz);
          if (r < 2.3) {
            const val = (1 - r) * l.strength;
            const h = clamp(0.5 + (0.5 * (val - coast)) / 950, 0, 1);
            coast = lerp(coast, val, h) + 950 * h * (1 - h);
          }
        }

        if (tileStraits.length > 0) {
          const widthMod = 0.72 + 0.58 * simplexFbm2D(x * 0.00018 + 41, z * 0.00018 - 17, seed + 419, 2);
          for (let i = 0; i < tileStraits.length; i++) {
            coast -= evalStraitCarve(wx, wz, tileStraits[i], widthMod);
          }
        }

        coast += (simplexFbm2D(x * 0.00018, z * 0.00018, seed + 301, 3) - 0.5) * 3500;
        coast += (simplexFbm2D(x * 0.00052, z * 0.00052, seed + 307, 3) - 0.5) * 1800;
        coast += (simplexFbm2D(x * 0.00145, z * 0.00145, seed + 313, 2) - 0.5) * 720;

        for (let i = 0; i < tileBays.length; i++) {
          const bay = tileBays[i];
          const e = 1 - Math.hypot((x - bay.x) / bay.rx, (z - bay.z) / bay.rz);
          if (e > -0.25) {
            coast -= ss(-0.25, 0.88, e) * bay.depth;
          }
        }

        if (coast < 420 && tileDryGuards.length > 0) {
          for (let i = 0; i < tileDryGuards.length; i++) {
            const g = tileDryGuards[i];
            const dx = x - g.x;
            const dz = z - g.z;
            const distSq = dx * dx + dz * dz;
            const outer = g.r * 2.9;
            if (distSq < outer * outer) {
              const ang = Math.atan2(dz, dx);
              const oi = g.origIdx;
              const capeMod =
                1 +
                0.26 * Math.sin(ang * 3 + oi * 1.7) +
                0.16 * Math.cos(ang * 5 - oi * 0.9) +
                (simplexFbm2D(x * 0.0014, z * 0.0014, seed + 383 + oi * 7, 2) - 0.5) * 0.52;
              const dist = Math.sqrt(distSq) / Math.max(0.55, capeMod);
              const lift = 1 - ss(g.r * 0.55, g.r * 2.15, dist);
              if (coast < 420) {
                coast = lerp(coast, 420, lift);
              }
            }
          }
        }

        if (tileHarbor) {
          const harborDist = Math.hypot((x - 17755) / 1150, (z - -55) / 1400);
          if (harborDist < 1.35) {
            const hm = 1 - ss(0.28, 1.35, harborDist);
            coast = lerp(coast, 17748 - x, hm * 0.996);
          }
        }

        out.coast = coast;
        if (coast < 0) {
          const offshore = -coast;
          let h = 0.9 - Math.min(offshore, 160) * 0.075 - ss(160, 2200, offshore) * 106;
          if (hasWestShelf && x < -8200 && z < 12500) {
            const westFade = ss(-8200, -10200, x);
            const shelfNoise = (fbm2D(x * 0.00075, z * 0.00075, seed + 611, 3) - 0.5) * 5;
            const shelfH = -11.5 + shelfNoise;
            const coastShelf = ss(180, 750, offshore) * (1 - ss(3200, 5200, offshore)) * (1 - ss(9200, 12000, z));
            const coralDist = Math.hypot((x - -14976) / 920, (z - -55) / 1080);
            const coralBank = 1 - ss(0.45, 1.35, coralDist);
            const shelfMask = Math.max(coastShelf * westFade, coralBank);
            h = lerp(h, shelfH, shelfMask);

            const tdx = (x - V2_SHOT_ANCHORS.s3Palace.x) / 680;
            const tdz = (z - V2_SHOT_ANCHORS.s3Palace.z) / 1100;
            const tDist = Math.hypot(tdx, tdz);
            if (tDist < 1.55) {
              const trenchMask = 1 - ss(0.35, 1.55, tDist);
              const trenchFloor = -96.5 + (fbm2D(x * 0.0022, z * 0.0022, seed + 677, 2) - 0.5) * 5;
              h = lerp(h, trenchFloor, trenchMask);
            }
          }
          if (hasSea6b) h = self.evalSeaStackHeight6b(x, z, h, offshore);
          if (hasIslands14) h = self.evalIslands14Height(x, z, h, coast);
          out.height = h;
          out.region = self.getSeaRegionAt(x, z);
          out.blend.ids[0] = '6'; out.blend.ids[1] = '6'; out.blend.ids[2] = '6'; out.blend.ids[3] = '6';
          out.blend.w[0] = 1; out.blend.w[1] = 0; out.blend.w[2] = 0; out.blend.w[3] = 0;
          return;
        }

        // 2. Inland: compute blend ONCE into out.blend
        self.fillRegionBlend(x, z, out.blend);
        const blend = out.blend;
        let landH = 0;
        for (let i = 0; i < 4; i++) {
          if (blend.w[i] < 1e-4) continue;
          landH += blend.w[i] * self.baseRegionElevation(blend.ids[i], x, z);
        }

        if (tileSplines.length > 0) {
          const ridgeNoise = ridgedFbm(x, z, 0.00038, seed + 901, 3);
          const fineNoise = simplexFbm2D(x * 0.0014, z * 0.0014, seed + 919, 2);
          let splineLift = 0;
          for (let i = 0; i < tileSplines.length; i++) {
            const segLift = evalSplineLift(x, z, tileSplines[i], ridgeNoise, fineNoise);
            if (segLift > 0) {
              splineLift = smaxZero(splineLift, segLift, 32);
            }
          }
          landH += splineLift;
        }

        for (let i = 0; i < tileBasins.length; i++) {
          const b = tileBasins[i];
          const dx = x - b.x;
          const dz = z - b.z;
          const c = Math.cos(b.rot);
          const s = Math.sin(b.rot);
          const lx = (dx * c - dz * s) / b.rx;
          const lz = (dx * s + dz * c) / b.rz;
          const r = Math.hypot(lx, lz);
          if (r < 1.3) {
            const m = (1 - ss(0.25, 1.3, r)) * b.strength;
            landH = lerp(landH, Math.min(landH, b.targetHeight + (landH - b.targetHeight) * 0.32), m);
          }
        }

        for (let i = 0; i < tileValleys.length; i++) {
          const m = evalValleyMask(x, z, tileValleys[i]);
          if (m > 0) {
            landH = lerp(landH, Math.min(landH, 8 + landH * 0.14), m * 0.82);
          }
        }

        for (let i = 0; i < tilePasses.length; i++) {
          const p = tilePasses[i];
          const d = Math.hypot(x - p.x, z - p.z);
          if (d < p.radius * 1.6) {
            const cut = 1 - ss(p.radius * 0.35, p.radius * 1.6, d);
            if (landH > p.targetHeight) {
              landH = lerp(landH, p.targetHeight, cut * 0.85);
            }
          }
        }

        let cliffFactor = 0;
        for (let i = 0; i < tileCliffLobes.length; i++) {
          const l = tileCliffLobes[i];
          const dx = x - l.x;
          const dz = z - l.z;
          const lx = (dx * l.cos - dz * l.sin) * l.invRx;
          const lz = (dx * l.sin + dz * l.cos) * l.invRz;
          const e = 1 - Math.sqrt(lx * lx + lz * lz);
          if (e > -0.15) cliffFactor = Math.max(cliffFactor, ss(-0.15, 0.55, e));
        }

        const transitionDist = lerp(2450, 1550, cliffFactor);
        const beach = Math.min(4.8, 0.9 + coast * 0.006);
        out.height = beach + (landH - beach) * ss(60, transitionDist, coast);
        out.region = blend.ids[0];
      },
    };
  }

  getNaturalHeight(x: number, z: number): number {
    return this.sampleAll(x, z).height;
  }

  isLand(x: number, z: number): boolean {
    return this.getNaturalHeight(x, z) >= SEA_LEVEL;
  }
}

const shapeCache = new Map<string, WorldShapeV2>();

/** Cached pure-functional Phase 1B world shape evaluator (defaults to approved Variant B). */
export function getWorldShapeV2(seed: number, variant: WorldShapeVariantId = ACTIVE_WORLD_SHAPE_VARIANT): WorldShapeV2 {
  const key = `${variant}:${seed}`;
  let inst = shapeCache.get(key);
  if (!inst) {
    inst = new WorldShapeV2(variant, seed);
    shapeCache.set(key, inst);
  }
  return inst;
}
