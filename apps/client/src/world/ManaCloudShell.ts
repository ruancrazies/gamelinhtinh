/**
 * Phase 7C rev4 — Volumetric 3D Mana Cloud Shell & Shared Wind-Drifting Cumulus Sky Renderer.
 *
 * Key properties:
 *  - Encapsulates Nghịch Thiên thành inside a wide flat-bottomed asymmetric Cumulus Congestus cloud
 *    (~1.34 km wide x ~760 m tall — genuinely wider than tall, flat darker base, uneven billowing summits,
 *    zero "two eyes" hollows) that moves with the floating island (NOT drifting with sky wind).
 *  - Renders 14 seeded whole-sky ambient Cumulus clouds (sizes spanning 220 m to 1.22 km, including 3 huge
 *    cumulus congestus clouds comparable to the island cloud so the island is NOT the only huge cloud!)
 *    across 3 distinct baked cloud shape archetypes (`R`, `B`, `A` channels of `uSdfVolume` — 0 extra VRAM!),
 *    all using the EXACT SAME volumetric shader, textures, multi-scattering lighting & bilateral upsample pass,
 *    drifting continuously with `SkyAtmosphere`'s sky wind (`-normalize(0.95, 0.31)` with altitude wind shear).
 *  - Lighting:
 *      - Noon tonal parity: sunlit crowns and sun-facing faces of BOTH the island cloud and ambient clouds
 *        gleam bright natural white (`<= 1.00` HDR, zero white bloom halo!), while only the flat underside
 *        (`hFrac < 0.24`) and shaded back flanks turn cool blue-grey.
 *      - Sunset & dawn contrast: dramatic warm coral-peach-gold sunlit crowns & sun-facing rims contrasting
 *        sharply against pure cool indigo-violet-grey shadowed undersides (zero muddy brown!), plus backlit
 *        golden silver lining when looking toward the sun.
 *  - Clean upsampling (`CLOUD_BILATERAL_UPSAMPLE_GLSL`): 9-tap depth- & transmittance-aware joint bilateral
 *    filter removes blue-noise grain smoothly with zero temporal ghosting and zero spire halo bleed;
 *    composited AFTER `GtaoContactPass` so background building AO never darkens foreground cloud mist.
 */
import * as THREE from 'three';
import { DEFAULT_SEED } from '@shared/constants';
import {
  MANA_CLOUD_CENTER_Y,
  MANA_CLOUD_ENTRY_RADIUS_H,
  MANA_CLOUD_EYE_CLEAR_RADIUS,
  MANA_CLOUD_EYE_FLOOR_Y,
  MANA_CLOUD_HALF_EXTENTS,
} from '@shared/citadelLayout';
import type { QualityTier } from '../core/QualityManager';
import { AERIAL_PERSPECTIVE_GLSL, type SharedAerialUniforms } from '../render/SceneMaterialPatcher';

export interface CloudSkyBindings {
  readonly lit: { value: THREE.Color };
  readonly lowLit: { value: THREE.Color };
  readonly shadow: { value: THREE.Color };
}

/**
 * Shared 9-tap joint depth- & transmittance-aware bilateral upsample GLSL snippet used by both
 * `GtaoContactPass` (when GTAO is active — compositing clouds AFTER opaque contact AO!) and
 * `SceneDepthRenderPass` (fallback when GTAO is disabled).
 *
 * Eliminates half-res blue-noise grain smoothly with ZERO motion ghosting and ZERO foreground spire bleed!
 */
export const CLOUD_BILATERAL_UPSAMPLE_GLSL = /* glsl */ `
float cloudLinearizeZ(float d, float n, float f) {
  if (d >= 0.99999) return f;
  float z = d * 2.0 - 1.0;
  return (2.0 * n * f) / max(1e-4, f + n - z * (f - n));
}

vec4 sampleCloudBilateral9(
  sampler2D tCloud,
  sampler2D tDepth,
  vec2 uv,
  vec2 texel,
  float camNear,
  float camFar
) {
  vec4 c0 = texture2D(tCloud, uv);
  // Fast skip for clear sky / geometry pixels strictly outside every cloud bounding box
  if (c0.a > 0.999 && dot(c0.rgb, c0.rgb) < 1e-7) {
    vec4 cx = texture2D(tCloud, uv + vec2(texel.x * 1.4, 0.0));
    vec4 cy = texture2D(tCloud, uv + vec2(0.0, texel.y * 1.4));
    vec4 cx2 = texture2D(tCloud, uv - vec2(texel.x * 1.4, 0.0));
    vec4 cy2 = texture2D(tCloud, uv - vec2(0.0, texel.y * 1.4));
    if (cx.a > 0.999 && cy.a > 0.999 && cx2.a > 0.999 && cy2.a > 0.999) return c0;
  }

  float z0 = cloudLinearizeZ(texture2D(tDepth, uv).r, camNear, camFar);
  bool isSky = z0 >= camFar * 0.95;
  float zScale = max(10.0, z0 * 0.045);
  float alphaSharp = isSky ? 1.35 : 4.2;

  // 9-tap rotated 2-ring kernel averages out half-res blue-noise completely on wispy sky edges
  // while strict depth-edge rejection keeps building/spire silhouettes razor-sharp!
  vec2 offs[8];
  offs[0] = vec2( 0.92,  0.32);
  offs[1] = vec2(-0.32,  0.92);
  offs[2] = vec2(-0.92, -0.32);
  offs[3] = vec2( 0.32, -0.92);
  offs[4] = vec2( 1.55, -0.78);
  offs[5] = vec2( 0.78,  1.55);
  offs[6] = vec2(-1.55,  0.78);
  offs[7] = vec2(-0.78, -1.55);

  float cWeight = isSky ? 1.15 : 1.65;
  vec4 acc = c0 * cWeight;
  float wSum = cWeight;
  for (int i = 0; i < 8; i++) {
    vec2 suv = clamp(uv + offs[i] * texel, vec2(0.001), vec2(0.999));
    vec4 cs = texture2D(tCloud, suv);
    float zs = cloudLinearizeZ(texture2D(tDepth, suv).r, camNear, camFar);
    float wd = exp(-abs(z0 - zs) / zScale);
    float wa = exp(-abs(c0.a - cs.a) * alphaSharp);
    float wr = i < 4 ? (isSky ? 1.00 : 0.90) : (isSky ? 0.65 : 0.48);
    float w = wd * wa * wr;
    acc += cs * w;
    wSum += w;
  }
  return acc / wSum;
}
`;

// ------------------------------------------------------------------------------- deterministic 3D noise helpers

function hash3(ix: number, iy: number, iz: number, seed: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(iz, 2147483647) ^ Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function worley3Tile(x: number, y: number, z: number, period: number, seed: number): number {
  const gx = x * period;
  const gy = y * period;
  const gz = z * period;
  const ix = Math.floor(gx);
  const iy = Math.floor(gy);
  const iz = Math.floor(gz);
  let minD2 = 10.0;
  for (let dz = -1; dz <= 1; dz++) {
    const cz = ((iz + dz) % period + period) % period;
    for (let dy = -1; dy <= 1; dy++) {
      const cy = ((iy + dy) % period + period) % period;
      for (let dx = -1; dx <= 1; dx++) {
        const cx = ((ix + dx) % period + period) % period;
        const px = ix + dx + hash3(cx, cy, cz, seed);
        const py = iy + dy + hash3(cx, cy, cz, seed + 17);
        const pz = iz + dz + hash3(cx, cy, cz, seed + 37);
        const d2 = (px - gx) * (px - gx) + (py - gy) * (py - gy) + (pz - gz) * (pz - gz);
        if (d2 < minD2) minD2 = d2;
      }
    }
  }
  return Math.max(0, 1 - Math.sqrt(minD2));
}

function valueNoise3Tile(x: number, y: number, z: number, period: number, seed: number): number {
  const gx = x * period;
  const gy = y * period;
  const gz = z * period;
  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const z0 = Math.floor(gz);
  const fx = gx - x0;
  const fy = gy - y0;
  const fz = gz - z0;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const uz = fz * fz * (3 - 2 * fz);
  const wrap = (v: number) => ((v % period) + period) % period;
  const ix0 = wrap(x0), ix1 = wrap(x0 + 1);
  const iy0 = wrap(y0), iy1 = wrap(y0 + 1);
  const iz0 = wrap(z0), iz1 = wrap(z0 + 1);
  const c000 = hash3(ix0, iy0, iz0, seed);
  const c100 = hash3(ix1, iy0, iz0, seed);
  const c010 = hash3(ix0, iy1, iz0, seed);
  const c110 = hash3(ix1, iy1, iz0, seed);
  const c001 = hash3(ix0, iy0, iz1, seed);
  const c101 = hash3(ix1, iy0, iz1, seed);
  const c011 = hash3(ix0, iy1, iz1, seed);
  const c111 = hash3(ix1, iy1, iz1, seed);
  const x00 = c000 + (c100 - c000) * ux;
  const x10 = c010 + (c110 - c010) * ux;
  const x01 = c001 + (c101 - c001) * ux;
  const x11 = c011 + (c111 - c011) * ux;
  const y0v = x00 + (x10 - x00) * uy;
  const y1v = x01 + (x11 - x01) * uy;
  return y0v + (y1v - y0v) * uz;
}

function fbm3Tile(x: number, y: number, z: number, baseP: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.55;
  let norm = 0;
  let p = baseP;
  for (let o = 0; o < octaves; o++) {
    sum += amp * valueNoise3Tile(x, y, z, p, seed + o * 53);
    norm += amp;
    p *= 2;
    amp *= 0.5;
  }
  return sum / norm;
}

/** Tileable 64^3 RGBA 3D Perlin-Worley volumetric cloud noise texture (1 MB VRAM). */
function generateCumulusVolume3D(): THREE.Data3DTexture {
  const N = 64;
  const data = new Uint8Array(N * N * N * 4);
  const invN = 1 / N;
  let ptr = 0;
  for (let z = 0; z < N; z++) {
    const fz = z * invN;
    for (let y = 0; y < N; y++) {
      const fy = y * invN;
      for (let x = 0; x < N; x++) {
        const fx = x * invN;
        const perlin = fbm3Tile(fx, fy, fz, 4, 3, 101);
        const w4 = worley3Tile(fx, fy, fz, 4, 211);
        const w8 = worley3Tile(fx, fy, fz, 8, 307);
        const w16 = worley3Tile(fx, fy, fz, 16, 409);

        const wFbmLow = w4 * 0.625 + w8 * 0.25 + w16 * 0.125;
        const perlinWorley = Math.max(0, Math.min(1, wFbmLow + perlin * (1 - wFbmLow * 0.68)));
        const midWorley = w8 * 0.65 + w16 * 0.35;
        const fineWorley = w16 * 0.72 + w8 * 0.28;
        const warp = fbm3Tile(fx, fy, fz, 4, 2, 521);

        data[ptr++] = Math.round(perlinWorley * 255);
        data[ptr++] = Math.round(midWorley * 255);
        data[ptr++] = Math.round(fineWorley * 255);
        data[ptr++] = Math.round(warp * 255);
      }
    }
  }
  const tex = new THREE.Data3DTexture(data, N, N, N);
  tex.name = 'ManaCloud_PerlinWorley3D';
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.wrapR = THREE.RepeatWrapping;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  return tex;
}

/** Genuine tileable 64x64 isotropic Blue-Noise texture (4 KB VRAM). */
function generateBlueNoise64(): THREE.DataTexture {
  const N = 64;
  const total = N * N;
  const vals = new Float32Array(total);
  let s = 0x9e3779b9;
  const rand = (): number => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = 0; i < total; i++) vals[i] = (i + 0.5) / total;
  for (let i = total - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = vals[i];
    vals[i] = vals[j];
    vals[j] = tmp;
  }

  const tmp = new Float32Array(total);
  const blur = new Float32Array(total);
  for (let iter = 0; iter < 6; iter++) {
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        let sum = 0;
        for (let dy = -2; dy <= 2; dy++) {
          const yy = ((y + dy) & 63) * N;
          for (let dx = -2; dx <= 2; dx++) {
            sum += vals[yy + ((x + dx) & 63)];
          }
        }
        blur[y * N + x] = sum / 25;
      }
    }
    for (let i = 0; i < total; i++) {
      tmp[i] = vals[i] - blur[i] * 0.72 + (rand() - 0.5) * 0.015;
    }
    const order = new Uint16Array(total);
    for (let i = 0; i < total; i++) order[i] = i;
    order.sort((a, b) => tmp[a] - tmp[b]);
    for (let rank = 0; rank < total; rank++) {
      vals[order[rank]] = (rank + 0.5) / total;
    }
  }

  const rgba = new Uint8Array(total * 4);
  for (let i = 0; i < total; i++) {
    const v = Math.max(0, Math.min(255, Math.round(vals[i] * 255)));
    rgba[i * 4] = v;
    rgba[i * 4 + 1] = v;
    rgba[i * 4 + 2] = v;
    rgba[i * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(rgba, N, N, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.name = 'ManaCloud_BlueNoise64';
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

// ------------------------------------------------------------------------------- 3 distinct baked cumulus archetypes

/**
 * Archetype A (`R` channel — Island Cumulus Congestus & large ambient storm clouds):
 *   - Wide, unmistakably flat-bottomed horizontal cumulus deck (~1.42 km wide vs ~670 m tall -> ~2.1:1 wider than tall!)
 *   - Sculpted multi-turret asymmetric cumulus congestus skyline (offset main turret + distinct secondary east turret
 *     + stepped flanking shelves -> NOT a symmetric triangle, NOT round, ZERO "two eyes" hollows!)
 */
const ARCHETYPE_A_PUFFS: readonly [number, number, number, number, number][] = [
  // 1. Broad wide flat-bottomed horizontal condensation deck (wider along X than Z, clearly wider than tall!)
  [ -20, -170,   -5, 345, 1.92],
  [ 300, -185,   55, 290, 1.96],
  [-315, -180,   75, 290, 1.96],
  [ 265, -190, -195, 270, 2.00],
  [-270, -180, -185, 285, 1.98],
  [  20, -185,  245, 250, 2.02],
  [ -35, -190, -255, 240, 2.02],
  [ 495, -200,  -15, 235, 2.12], // Long east horizontal shelf apron -> unmistakable wide cumulus silhouette!
  [-485, -195,   25, 230, 2.12], // Long west horizontal shelf apron
  [ 160, -195,  305, 200, 2.08],
  // 2. Stepped mid-altitude horizontal cloud shoulders (broad billowing bank, zero concave pits!)
  [ -60,  -45,  -25, 280, 1.42],
  [ 225,  -55,   35, 245, 1.46],
  [-255,  -60,   45, 235, 1.48],
  [ 160,  -75, -155, 215, 1.50],
  [-195,  -50, -145, 225, 1.44],
  [  10,  -70,  165, 205, 1.54],
  [ 385, -110,   55, 180, 1.68],
  [-375, -105,   75, 175, 1.68],
  // 3. Asymmetric multi-turret cumulus congestus crowns (3 uneven stepped towers, NOT a single smooth pyramid!)
  [ -95,   95,  -45, 235, 1.12], // Broad solid west-center main tower trunk (encloses cathedral spire!)
  [ -85,  215,  -55, 190, 1.04], // Tallest asymmetric main cauliflower turret (reaches +395 m)
  [ -15,  140,   20, 170, 1.18], // Smooth front-south cumulus bulge (zero eye pits!)
  [ 220,   80,   15, 185, 1.16], // Distinct secondary east turret (breaks triangular symmetry!)
  [ 265,  165,  -10, 145, 1.08], // Secondary east upper cauliflower crown!
  [-295,   35,   45, 165, 1.24], // Lower west stepped turret
  [ 390,  -15,  -35, 150, 1.34], // Low trailing east shoulder puff
  [-190,  115,  -85, 140, 1.14], // North-west stepped buttress puff
];

/**
 * Archetype B (`B` channel — Wide Elongated Cumulus Mediocris / Shelf Cloud):
 *   - Much wider along X than Z, lower flat profile with 3 staggered uneven cumulus humps across its span!
 */
const ARCHETYPE_B_PUFFS: readonly [number, number, number, number, number][] = [
  [   0, -175,    0, 320, 1.85],
  [ 320, -190,   40, 250, 1.92],
  [-335, -185,  -30, 245, 1.92],
  [ 480, -210,  -25, 185, 2.05],
  [-470, -205,   45, 180, 2.05],
  [ 125, -190,  195, 210, 1.95],
  [-140, -190, -190, 215, 1.95],
  [  60,  -55,   15, 255, 1.38],
  [ 255,  -80,   10, 195, 1.48],
  [-220,  -65,  -20, 205, 1.45],
  [ 115,   55,   20, 185, 1.18], // Right-offset main dome
  [-175,   35,  -15, 160, 1.22], // Left-offset secondary dome
  [ 295,    5,   25, 135, 1.32], // Far-right shoulder puff
  [ 145,  145,   10, 130, 1.10], // Uneven crest peak
  [ -35,   95,  -30, 140, 1.18], // Mid-bridge puff
];

/**
 * Archetype C (`A` channel — Asymmetric Leaning Cumulus Tower with Long Trailing Tail):
 *   - Dramatic wind-sheared cumulus congestus: steep towering front column on one side, long flat low tail on the other!
 */
const ARCHETYPE_C_PUFFS: readonly [number, number, number, number, number][] = [
  [ -95, -165,  -15, 310, 1.75],
  [ 180, -185,   55, 260, 1.85],
  [ 395, -205,   80, 215, 1.98], // Long trailing downwind shelf tail
  [-320, -185,  -45, 235, 1.82],
  [ -50, -185,  220, 210, 1.90],
  [ -80, -185, -230, 215, 1.90],
  [-120,  -20,  -20, 275, 1.24],
  [ 105,  -65,   35, 225, 1.42],
  [ 290, -115,   60, 175, 1.60],
  [-145,  110,  -30, 225, 1.05], // Steep leaning front tower
  [ -15,   55,   20, 185, 1.20],
  [-175,  225,  -40, 175, 0.98], // Towering front crown
  [ -75,  180,  -10, 145, 1.06],
  [  90,   10,   45, 145, 1.32],
  [-265,   65,  -55, 145, 1.22],
];

/**
 * Precomputes 4 SDF channels into a compact `64 x 40 x 64` L2-cached 3D texture (640 KB VRAM):
 *   R: Archetype A (Island Cumulus Congestus & huge sky congestus)
 *   G: Eye-of-the-Storm 360-degree towering amphitheater cloud wall + boiling cloud floor
 *   B: Archetype B (Wide elongated multi-hump cumulus shelf)
 *   A: Archetype C (Asymmetric leaning wind-sheared cumulus tower with trailing tail)
 * (`hFrac` is computed in 1 ALU instruction in the shader -> frees channel A for a 3rd cloud species!)
 */
function generateBakedCloudSdf3D(): THREE.Data3DTexture {
  const NX = 64;
  const NY = 40;
  const NZ = 64;
  const data = new Uint8Array(NX * NY * NZ * 4);
  const bx = MANA_CLOUD_HALF_EXTENTS[0];
  const by = MANA_CLOUD_HALF_EXTENTS[1];
  const bz = MANA_CLOUD_HALF_EXTENTS[2];
  const cy = MANA_CLOUD_CENTER_Y;

  const sminCpu = (a: number, b: number, k: number): number => {
    const h = Math.max(0, Math.min(1, 0.5 + (0.5 * (b - a)) / k));
    return b * (1 - h) + a * h - k * h * (1 - h);
  };

  const evalPuffs = (
    puffs: readonly [number, number, number, number, number][],
    px: number, py: number, pz: number,
    kBase: number, kTop: number,
    splitIdx: number,
  ): number => {
    let d = 1e5;
    for (let i = 0; i < puffs.length; i++) {
      const [lx, ly, lz, lr, ys] = puffs[i];
      d = sminCpu(d, Math.hypot(px - lx, (py - ly) * ys, pz - lz) - lr, i < splitIdx ? kBase : kTop);
    }
    return d;
  };

  let ptr = 0;
  for (let iz = 0; iz < NZ; iz++) {
    const pz = ((iz + 0.5) / NZ * 2 - 1) * bz;
    const uz = (iz + 0.5) / NZ;
    for (let iy = 0; iy < NY; iy++) {
      const py = cy + ((iy + 0.5) / NY * 2 - 1) * by;
      const uy = (iy + 0.5) / NY;
      const wallBot = (-345.0 - py) * 1.25;
      const floorTop = (py + 118.0) * 1.35;
      for (let ix = 0; ix < NX; ix++) {
        const px = ((ix + 0.5) / NX * 2 - 1) * bx;
        const ux = (ix + 0.5) / NX;

        const macroN = fbm3Tile(ux, uy, uz, 3, 2, 709) - 0.5;
        const baseUndul = (worley3Tile(ux, 0.25, uz, 4, 821) - 0.5) * 26.0;
        const baseCutA = (-316.0 + baseUndul - py) * 1.55;
        const baseCutB = (-320.0 - baseUndul * 0.85 - py) * 1.55;
        const baseCutC = (-318.0 + baseUndul * 0.70 - py) * 1.55;

        const dA = Math.max(evalPuffs(ARCHETYPE_A_PUFFS, px, py, pz, 124.0, 80.0, 10) + macroN * 52.0, baseCutA);
        const dB = Math.max(evalPuffs(ARCHETYPE_B_PUFFS, px, py, pz, 132.0, 88.0, 7) - macroN * 54.0, baseCutB);
        const dC = Math.max(evalPuffs(ARCHETYPE_C_PUFFS, px, py, pz, 128.0, 84.0, 6) + macroN * 56.0, baseCutC);

        // Eye-of-the-Storm 360-degree towering amphitheater cloud wall + boiling cloud floor
        // Inner wall sits at rH >= 555 m (with noise >= 480 m) -> >= 169 m clear beyond farthest walkable point (311.1 m)!
        const rH = Math.hypot(px, pz);
        const ang = Math.atan2(pz, px);
        const rimHeight = 268.0 + 44.0 * Math.sin(ang * 3.0 + 0.6) + 26.0 * Math.cos(ang * 5.0 - 1.1);
        const radialWall = Math.abs(rH - 680.0) - 125.0;
        const wallTop = (py - rimHeight) * 1.15;
        const wallSdf = Math.max(radialWall, Math.max(wallTop, wallBot));
        const floorSdf = Math.max(rH - 760.0, Math.max(floorTop, wallBot));
        const dEye = sminCpu(wallSdf, floorSdf, 58.0) + macroN * 42.0;

        data[ptr++] = Math.max(0, Math.min(255, Math.round((dA / 760.0 + 0.5) * 255)));
        data[ptr++] = Math.max(0, Math.min(255, Math.round((dEye / 760.0 + 0.5) * 255)));
        data[ptr++] = Math.max(0, Math.min(255, Math.round((dB / 760.0 + 0.5) * 255)));
        data[ptr++] = Math.max(0, Math.min(255, Math.round((dC / 760.0 + 0.5) * 255)));
      }
    }
  }

  const tex = new THREE.Data3DTexture(data, NX, NY, NZ);
  tex.name = 'ManaCloud_BakedSdf3D';
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.wrapR = THREE.ClampToEdgeWrapping;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  return tex;
}

// ------------------------------------------------------------------------------- shared volumetric raymarch shader

const CLOUD_FRAG_BODY = /* glsl */ `
precision highp float;
precision highp sampler3D;

uniform sampler3D uVolume;
uniform sampler3D uSdfVolume;
uniform sampler2D uBlueNoise;
uniform sampler2D uSceneDepth;
uniform vec2 uViewportSize;
uniform float uUseSceneDepth;
uniform float uCameraNear;
uniform float uCameraFar;
uniform mat4 uInvProj;

uniform vec3 uCloudPos;
uniform vec2 uCloudRot; // (cosY, sinY)
uniform vec3 uCloudScale; // (1,1,1) for island; varied scales (including negative X flip!) for ambient clouds
uniform vec3 uNoiseOffset;
uniform float uArchetype; // 0 = A (island / large congestus), 1 = B (wide shelf), 2 = C (leaning tower)
uniform float uIsAmbient; // 0 = island cloud shell, 1 = wind-drifting ambient cumulus cloud
uniform float uOpacityFade;
uniform float uTime;
uniform float uEyeOpen; // 0 = solid exterior cumulus, 1 = hollow eye-of-the-storm interior (island only)
uniform float uWallClose; // 0..1 peak inside transition wall to ensure opaque seamless handoff
uniform float uNightFactor;
uniform float uRuneFlashEnabled;
uniform float uSteps;
uniform float uHighDetail;

uniform vec3 uCloudLitColor;
uniform vec3 uCloudLowLitColor;
uniform vec3 uCloudShadowColor;

${AERIAL_PERSPECTIVE_GLSL}

const vec3 BOX_CENTER = vec3(0.0, ${MANA_CLOUD_CENTER_Y.toFixed(1)}, 0.0);
const vec3 BOX_HALF = vec3(${MANA_CLOUD_HALF_EXTENTS[0].toFixed(1)}, ${MANA_CLOUD_HALF_EXTENTS[1].toFixed(1)}, ${MANA_CLOUD_HALF_EXTENTS[2].toFixed(1)});
const vec3 BOX_MIN = BOX_CENTER - BOX_HALF;
const vec3 INV_BOX_SIZE = 1.0 / (BOX_HALF * 2.0);

in vec3 vWorldPos;
out vec4 fragColor;

vec3 toLocal(vec3 w) {
  vec3 rel = w - uCloudPos;
  vec3 r = vec3(rel.x * uCloudRot.x - rel.z * uCloudRot.y, rel.y, rel.x * uCloudRot.y + rel.z * uCloudRot.x);
  return r / uCloudScale;
}

vec3 dirToLocalUnnorm(vec3 d) {
  vec3 r = vec3(d.x * uCloudRot.x - d.z * uCloudRot.y, d.y, d.x * uCloudRot.y + d.z * uCloudRot.x);
  return r / uCloudScale;
}

vec3 localToWorld(vec3 l) {
  vec3 s = l * uCloudScale;
  return vec3(s.x * uCloudRot.x + s.z * uCloudRot.y, s.y, -s.x * uCloudRot.y + s.z * uCloudRot.x) + uCloudPos;
}

float hgPhase(float cosT, float g) {
  float g2 = g * g;
  return (1.0 - g2) / (12.56637 * pow(max(1.0 + g2 - 2.0 * g * cosT, 1e-4), 1.5));
}

float remapClamp(float v, float lo, float hi) {
  return clamp((v - lo) / max(1e-4, hi - lo), 0.0, 1.0);
}

vec4 sampleSdfTex(vec3 p) {
  vec3 uvw = (p - BOX_MIN) * INV_BOX_SIZE;
  return texture(uSdfVolume, uvw);
}

float evalSdfFromTex(vec4 sd) {
  float ch = uArchetype < 0.5 ? sd.r : (uArchetype < 1.5 ? sd.b : sd.a);
  if (uIsAmbient < 0.5 && uEyeOpen > 0.001) {
    ch = mix(sd.r, sd.g, uEyeOpen);
  }
  return (ch - 0.5) * 760.0;
}

float sampleCloudCheap(vec3 p, vec3 drift) {
  vec4 sd = sampleSdfTex(p);
  float sdf = evalSdfFromTex(sd);
  if (sdf > 190.0) return 0.0;
  vec4 nBase = texture(uVolume, p * 0.00120 + drift + uNoiseOffset);
  float macroBillow = (nBase.r - 0.44) * 255.0 + (nBase.g - 0.5) * 76.0;
  float shape = clamp(-(sdf - macroBillow) / 148.0, 0.0, 1.0);
  return shape * shape * 0.036;
}

float sampleCloudDensity(vec3 p, vec3 drift, out float hFrac, out float rawSdf, out float billowShade) {
  // Hard sanctuary guarantee: inside the Eye of the Storm (rH < 475 m, y > -95 m -> >= 164 m beyond max walkable 311 m!),
  // cloud density is strictly 0.0 so walkable decks, bridges, cliff edges & 150 m sight radius stay 100% mist-free!
  if (uIsAmbient < 0.5 && uEyeOpen > 0.5) {
    float rEye = length(p.xz);
    if (rEye < ${MANA_CLOUD_EYE_CLEAR_RADIUS.toFixed(1)} && p.y > ${MANA_CLOUD_EYE_FLOOR_Y.toFixed(1)}) {
      hFrac = 0.5;
      rawSdf = 260.0;
      billowShade = 0.5;
      return 0.0;
    }
  }
  vec4 sd = sampleSdfTex(p);
  hFrac = clamp((p.y + 336.0) * 0.00145, 0.0, 1.0);
  rawSdf = evalSdfFromTex(sd);
  billowShade = 0.5;
  if (rawSdf > 195.0) return 0.0;

  vec4 nBase = texture(uVolume, p * 0.00120 + drift + uNoiseOffset);
  float macroBillow = (nBase.r - 0.44) * 255.0 + (nBase.g - 0.5) * 76.0;
  float shape = clamp(-(rawSdf - macroBillow) / 148.0, 0.0, 1.0);
  if (shape <= 0.004) return 0.0;

  float detNoise = nBase.g * 0.58 + nBase.b * 0.42;
  if (uHighDetail > 0.5) {
    vec3 curlShift = vec3(nBase.a - 0.5, (nBase.r - 0.5) * 0.4, 0.5 - nBase.a) * mix(0.15, 0.09, hFrac);
    vec4 nDet = texture(uVolume, p * 0.00315 + drift * 2.0 + uNoiseOffset * 1.7 + curlShift);
    detNoise = mix(nBase.g * 0.55 + nBase.b * 0.45, nDet.g * 0.56 + nDet.b * 0.44, 0.72);
  }
  billowShade = clamp(smoothstep(0.22, 0.78, nBase.g * 0.48 + detNoise * 0.52), 0.0, 1.0);

  float bottomMod = 1.0 - mix(nBase.g, detNoise, 0.55);
  float topMod = detNoise * detNoise * 0.85 + (1.0 - detNoise) * 0.32;
  float detailMod = mix(bottomMod, topMod, smoothstep(0.08, 0.32, hFrac));

  float edgeMask = 1.0 - smoothstep(0.10, 0.76, shape);
  float erodeFloor = detailMod * (0.28 + 0.58 * edgeMask);
  float eroded = remapClamp(shape, erodeFloor, 1.0);

  float hUndul = clamp(hFrac + (nBase.r - 0.48) * 0.16 + (nBase.g - 0.5) * 0.09, 0.0, 1.0);
  float vProfile = smoothstep(0.0, 0.10, hUndul) * mix(0.90, 1.12, smoothstep(0.12, 0.65, hFrac));
  return eroded * eroded * vProfile * 0.042 * uOpacityFade;
}

vec2 intersectBox(vec3 ro, vec3 invRd, vec3 bMin, vec3 bMax) {
  vec3 t0 = (bMin - ro) * invRd;
  vec3 t1 = (bMax - ro) * invRd;
  vec3 tMin = min(t0, t1);
  vec3 tMax = max(t0, t1);
  float tNear = max(max(tMin.x, tMin.y), tMin.z);
  float tFar = min(min(tMax.x, tMax.y), tMax.z);
  return vec2(tNear, tFar);
}

float sceneRayDistance(vec2 screenUv) {
  float d = texture(uSceneDepth, screenUv).r;
  if (d >= 0.99999) return 1e9;
  vec4 clip = vec4(screenUv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  vec4 viewPos = uInvProj * clip;
  viewPos.xyz /= max(viewPos.w, 1e-6);
  return length(viewPos.xyz);
}

void main() {
  if (uOpacityFade < 0.01) {
    fragColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }

  vec3 rayDirW = normalize(vWorldPos - cameraPosition);
  vec3 roL = toLocal(cameraPosition);
  vec3 rdLU = dirToLocalUnnorm(rayDirW);
  float worldToLocalRate = length(rdLU);
  vec3 rdL = rdLU / max(worldToLocalRate, 1e-6);

  vec3 bMin = BOX_MIN;
  vec3 bMax = BOX_CENTER + BOX_HALF;
  if (uEyeOpen < 0.01) {
    bMin.y = -368.0;
    bMax.y = 415.0;
  }

  vec2 hit = intersectBox(roL, 1.0 / (rdL + vec3(1e-7)), bMin, bMax);
  float tStart = max(0.0, hit.x);
  float tEnd = hit.y;
  if (tEnd <= tStart) {
    fragColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }

  if (uUseSceneDepth > 0.5) {
    vec2 screenUv = gl_FragCoord.xy / uViewportSize;
    float maxDistWorld = sceneRayDistance(screenUv);
    float maxDistLocal = maxDistWorld * worldToLocalRate;
    tEnd = min(tEnd, maxDistLocal);
    if (tEnd <= tStart + 0.5) {
      fragColor = vec4(0.0, 0.0, 0.0, 1.0);
      return;
    }
  }

  // Eye-of-the-Storm instant early-out & empty-cavity ray jump (island cloud only!)
  if (uIsAmbient < 0.5 && uEyeOpen > 0.92 && uWallClose < 0.001) {
    vec3 p0 = roL + rdL * tStart;
    vec3 p1 = roL + rdL * tEnd;
    float r0Sq = dot(p0.xz, p0.xz);
    float r1Sq = dot(p1.xz, p1.xz);
    const float R_EMPTY = 472.0;
    const float Y_FLOOR = -94.0;
    if (r0Sq < R_EMPTY * R_EMPTY && r1Sq < R_EMPTY * R_EMPTY && p0.y > Y_FLOOR && p1.y > Y_FLOOR) {
      fragColor = vec4(0.0, 0.0, 0.0, 1.0);
      return;
    }
    if (r0Sq < R_EMPTY * R_EMPTY && p0.y > Y_FLOOR) {
      float tJump = tEnd;
      float a = dot(rdL.xz, rdL.xz);
      if (a > 1e-5) {
        float b = dot(roL.xz, rdL.xz);
        float c = dot(roL.xz, roL.xz) - R_EMPTY * R_EMPTY;
        float disc = max(0.0, b * b - a * c);
        float tCyl = (-b + sqrt(disc)) / a;
        if (tCyl > tStart) tJump = min(tJump, tCyl);
      }
      if (rdL.y < -1e-4) {
        float tFlr = (Y_FLOOR - roL.y) / rdL.y;
        if (tFlr > tStart) tJump = min(tJump, tFlr);
      }
      tStart = max(tStart, tJump - 12.0);
      if (tEnd <= tStart + 1.0) {
        fragColor = vec4(0.0, 0.0, 0.0, 1.0);
        return;
      }
    }
  }

  float marchLen = tEnd - tStart;
  int steps = int(uSteps);
  float baseStep = marchLen / float(steps);
  vec3 absScale = abs(uCloudScale);
  float avgScale = (absScale.x + absScale.y + absScale.z) * 0.33333;

  // Smooth IGN + 64x64 Blue-Noise jitter (silky-clean inside transition mist & wispy sky edges!)
  float bn = texture(uBlueNoise, gl_FragCoord.xy / 64.0).r;
  float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float jitter = mix(bn, ign, 0.35 + 0.55 * uWallClose);
  float jitterAmp = mix(0.85, 0.35, uWallClose);
  float t = tStart + baseStep * (jitter * jitterAmp + 0.5 * (1.0 - jitterAmp));

  vec3 sunDirW = normalize(uAerialSunDir);
  vec3 sunDirL = normalize(dirToLocalUnnorm(sunDirW));
  float cosTheta = dot(rayDirW, sunDirW);

  // Unified physical cloud lighting across ALL times of day (identical tonal balance between island & ambient clouds!):
  //  - Noon: luminous crisp sunlit white tops & flanks (<= 1.00 HDR bloom-safe!) with clean luminous silver-grey flat base
  //  - Sunset / Dawn: vivid warm coral-orange-pink sunlit crowns & flanks contrasting cleanly against pure cool blue-violet-grey undersides!
  float expScale = uAerialSkyExposure;
  float sunElev = max(sunDirW.y, 0.0);
  float lowSun = 1.0 - smoothstep(0.08, 0.48, sunElev);
  float noonDamp = mix(1.48, 0.92, smoothstep(0.26, 0.80, sunElev));

  // Warm vivid coral-peach sunlight at sunset/dawn; crisp pure daylight white at noon
  vec3 sunsetBoost = mix(uCloudLowLitColor, vec3(1.0, 0.56, 0.36) * max(0.55, length(uCloudLowLitColor)), lowSun * 0.42);
  vec3 sunLightCol = mix(uCloudLitColor, sunsetBoost, lowSun * 0.78) * expScale * 0.98 * noonDamp;

  // Pure COOL twilight blue-violet-grey shadow ambient (ZERO muddy brown at sunset; bright luminous silver-blue at noon!)
  float shLuma = max(0.18, dot(uCloudShadowColor, vec3(0.299, 0.587, 0.114)));
  vec3 twilightCool = vec3(0.46, 0.52, 0.86) * shLuma * 1.48;
  vec3 coolShadowBase = mix(
    mix(uCloudShadowColor, uAerialZenithColor * 0.88 + vec3(0.16), 0.28),
    mix(uCloudShadowColor, twilightCool, 0.62),
    lowSun
  ) * expScale;

  vec3 topAmbCol = mix(uCloudLitColor, uAerialZenithColor, 0.18) * expScale * mix(0.68, 0.76, 1.0 - lowSun);
  vec3 botAmbCol = coolShadowBase * mix(0.76, 0.88, 1.0 - lowSun);
  vec3 deepScatterCol = mix(topAmbCol * 1.02, mix(coolShadowBase * 1.15, sunLightCol * 0.82, 0.38), lowSun);

  vec3 drift = vec3(uTime * 0.00075, -uTime * 0.00135, uTime * 0.00055);
  float sunFwd = pow(max(cosTheta, 1e-4), 5.5);

  // Very subtle intermittent muffled arcane rune pulse deep inside the island cloud core ONLY at night
  float runePulse = 0.0;
  if (uIsAmbient < 0.5 && uNightFactor > 0.35 && uRuneFlashEnabled > 0.5) {
    float wave = max(0.0, sin(uTime * 0.42) * sin(uTime * 0.71 + 1.45));
    runePulse = pow(wave, 3.0) * smoothstep(0.35, 0.75, uNightFactor) * 0.44;
  }

  vec3 accumLight = vec3(0.0);
  float transmittance = 1.0;
  float weightedDist = 0.0;
  float weightSum = 0.0;
  float accumLocalTau = 0.0;

  for (int i = 0; i < 26; i++) {
    if (i >= steps || t >= tEnd) break;
    vec3 p = roL + rdL * t;
    float hFrac;
    float rawSdf;
    float billowShade;
    float dens = sampleCloudDensity(p, drift, hFrac, rawSdf, billowShade);
    if (dens > 0.00025) {
      // Nearly scale-invariant optical depth so equal-sized island & ambient clouds share IDENTICAL tonal balance!
      float sizeFactor = mix(0.90, 1.00, clamp(avgScale, 0.2, 1.0));
      float dSun1 = sampleCloudCheap(p + sunDirL * 72.0, drift);
      float dSun2 = sampleCloudCheap(p + sunDirL * 185.0, drift);
      // Directional sun-facing bias on the outer cloud envelope: strongly lights sun-facing flanks at sunset/dawn!
      float sunSideBias = dot(normalize(p + vec3(0.0, 75.0, 0.0) + 1e-4), sunDirL);
      float sunFacing = smoothstep(-0.30, 0.52, sunSideBias);

      // Keep underside darkening tightly on the flat condensation base (hFrac < 0.22) so upper 80% gleams bright sunlit!
      float flatBaseMask = 1.0 - smoothstep(0.0, 0.22, hFrac);
      float baseShade = flatBaseMask * mix(0.92, 0.28, billowShade);
      float lightTau = (dSun1 * 52.0 + dSun2 * 78.0) * sizeFactor + baseShade;

      // 4-octave multi-scattering split into direct warm sun-octaves (0,1) + luminous internal multiple-scatter (2,3)
      float directScatter = 0.0;
      float deepScatter = 0.0;
      float amp = 1.0;
      float ext = 1.0;
      float ecc = 1.0;
      for (int oct = 0; oct < 4; oct++) {
        float pOct = mix(hgPhase(cosTheta, 0.72 * ecc), hgPhase(cosTheta, -0.22 * ecc), 0.30);
        float term = amp * exp(-lightTau * ext) * (0.50 + 3.4 * pOct);
        if (oct < 2) directScatter += term;
        else deepScatter += term;
        amp *= 0.58;
        ext *= 0.36;
        ecc *= 0.55;
      }

      // Schneider Beer-Powder ridge highlight
      float localExt = dens * baseStep * (0.62 + 0.38 * avgScale);
      accumLocalTau += localExt;
      float powder = 1.0 - 0.44 * exp(-localExt * 3.6);
      float powderMix = mix(1.0, 0.72 + 0.46 * powder, 1.0 - max(cosTheta, 0.0) * 0.65);

      // Clean luminous silver-grey flat base at noon / cool blue-violet shadow underside at sunset & dawn
      float aboveBase = smoothstep(0.0, 0.24, hFrac);
      vec3 ambCol = mix(botAmbCol * (0.80 + 0.20 * aboveBase), topAmbCol, smoothstep(0.10, 0.62, hFrac));
      // Sculpted cumulus underside pocket relief strictly on the flat bottom!
      float underRelief = mix(0.76 + 0.48 * billowShade, 1.0, aboveBase);
      float pocketContrast = mix(0.88 + 0.24 * exp(-accumLocalTau * 1.4), 1.0, aboveBase);
      ambCol *= underRelief * pocketContrast;

      // Direct warm sunlight dominates sunlit tops & sun-facing sides; luminous multi-scatter prevents dark noon bellies!
      float litGate = mix(0.68 + 0.32 * aboveBase, 0.30 + 0.70 * max(aboveBase * 0.78, sunFacing), lowSun);
      vec3 direct = sunLightCol * directScatter * powderMix * litGate * mix(0.78 + 0.44 * billowShade, 1.0, aboveBase);
      vec3 deep = mix(deepScatterCol, sunLightCol * 0.90, sunFacing * (1.0 - flatBaseMask * 0.65)) * deepScatter * 0.76;
      vec3 sampleCol = ambCol + direct + deep;

      // Crisp backlit golden-coral silver lining when looking toward the sun (vibrant at sunset/dawn, subtle at noon!)
      vec3 rimCol = mix(sunsetBoost, uAerialSunGlowColor, 0.52) * expScale;
      sampleCol += rimCol * sunFwd * exp(-lightTau * 0.78) * mix(0.22, 1.05, lowSun);

      // Subtle muffled nighttime arcane rune flash deep inside the island cloud core
      if (runePulse > 0.001) {
        float coreD = length((p - vec3(0.0, -90.0, 0.0)) * vec3(1.0, 1.25, 1.0)) / 270.0;
        float coreMask = exp(-coreD * coreD * 1.85);
        sampleCol += vec3(0.20, 0.70, 1.0) * coreMask * runePulse;
      }

      // Bloom-safe noon ceiling (strictly <= 1.00 away from sun -> ZERO white bloom halo at noon!)
      float maxLuma = mix(mix(1.00, 1.18, lowSun), 1.28, sunFwd);
      float luma = max(sampleCol.r, max(sampleCol.g, sampleCol.b));
      if (luma > maxLuma) sampleCol *= maxLuma / luma;

      float stepT = exp(-localExt * 1.46);
      float w = transmittance * (1.0 - stepT);
      accumLight += sampleCol * w;
      weightedDist += t * w;
      weightSum += w;
      transmittance *= stepT;
      if (transmittance < 0.015) {
        transmittance = 0.0;
        break;
      }
      t += baseStep;
    } else {
      t += baseStep * (rawSdf > 180.0 ? 1.55 : 1.0);
    }
  }

  // Smooth opaque mist cushion strictly in the middle of the shell transition band (island cloud only!)
  if (uIsAmbient < 0.5 && uWallClose > 0.001) {
    vec3 mistCol = mix(botAmbCol, topAmbCol + sunLightCol * 0.52, 0.62);
    float veil = clamp(uWallClose * 0.996, 0.0, 0.996);
    accumLight = mistCol * veil + accumLight * (1.0 - veil);
    transmittance *= (1.0 - veil);
  }

  float opacity = 1.0 - transmittance;
  if (opacity > 0.002 && uAerialEnabled > 0.5) {
    float avgDistLocal = weightSum > 1e-4 ? (weightedDist / weightSum) : tStart;
    vec3 meanWorldPos = localToWorld(roL + rdL * avgDistLocal);
    vec3 unpremul = accumLight / max(opacity, 1e-4);
    vec3 fogged = applyAerialPerspective(unpremul, meanWorldPos, cameraPosition);
    accumLight = fogged * opacity;
  }

  fragColor = vec4(accumLight, transmittance);
}
`;

/** Exact sky cloud wind direction from `SkyAtmosphere.ts` (`-normalize(0.95, 0.31)`). */
const SKY_WIND_LEN = Math.hypot(0.95, 0.31);
const SKY_WIND_DIR_X = -0.95 / SKY_WIND_LEN;
const SKY_WIND_DIR_Z = -0.31 / SKY_WIND_LEN;
const AMBIENT_TILE_SPAN = 11200; // 11.2 km seeded whole-sky toroidal field (NOT pinned to the island!)

interface AmbientCloudSpec {
  readonly baseX: number;
  readonly baseZ: number;
  readonly altAbs: number;
  readonly sx: number;
  readonly sy: number;
  readonly sz: number;
  readonly flipX: number;
  readonly rotY: number;
  readonly archetype: 0 | 1 | 2;
  readonly windSpeed: number;
  readonly seed: [number, number, number];
}

/**
 * Generates 15 deterministic seeded whole-sky ambient Cumulus clouds spanning 220 m to 1.32 km wide,
 * distributed across the entire 11.2 km toroidal sky field (NOT placed relative to the island!),
 * including 4 colossal cumulus congestus clouds (~0.98–1.32 km, one wider than the island cloud!)
 * so the island cloud is genuinely NOT the single largest cloud in the sky!
 */
function buildSeededAmbientCloudField(seed: number): AmbientCloudSpec[] {
  let s = (seed ^ 0x7c4c100d) | 0;
  const rand = (): number => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  // Size tiers across the 15 clouds: 4 huge (0.95-1.32 km), 5 medium-large (550-850 m), 6 small-mid (220-480 m)
  const sizeTiers: readonly [number, number][] = [
    [0.98, 0.86], // ~1.39 km wide colossal cumulus congestus (WIDER than the island cloud!)
    [0.86, 0.74], // ~1.22 km wide giant cumulus shelf
    [0.78, 0.78], // ~1.11 km wide towering congestus
    [0.70, 0.62], // ~995 m wide large cumulus bank
    [0.60, 0.52], // ~850 m wide
    [0.54, 0.46], // ~765 m wide
    [0.48, 0.44], // ~680 m wide
    [0.44, 0.36], // ~625 m wide
    [0.39, 0.36], // ~555 m wide
    [0.34, 0.30], // ~480 m wide
    [0.30, 0.27], // ~425 m wide
    [0.26, 0.24], // ~370 m wide
    [0.23, 0.21], // ~325 m wide
    [0.20, 0.19], // ~284 m wide
    [0.17, 0.16], // ~240 m wide
  ];

  // Stratified 4x4 jittered grid (picking 14 cells) guarantees natural whole-sky distribution without clumps or overlaps!
  const out: AmbientCloudSpec[] = [];
  const cells: Array<[number, number]> = [];
  for (let gy = 0; gy < 4; gy++) {
    for (let gx = 0; gx < 4; gx++) cells.push([gx, gy]);
  }
  for (let i = cells.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = cells[i];
    cells[i] = cells[j];
    cells[j] = tmp;
  }

  const cellSize = AMBIENT_TILE_SPAN / 4;
  for (let i = 0; i < sizeTiers.length; i++) {
    const [gx, gy] = cells[i];
    const [sHoriz, sVert] = sizeTiers[i];
    const baseX = (gx + 0.18 + rand() * 0.64) * cellSize - AMBIENT_TILE_SPAN * 0.5;
    const baseZ = (gy + 0.18 + rand() * 0.64) * cellSize - AMBIENT_TILE_SPAN * 0.5;
    const stretch = 0.86 + rand() * 0.28;
    const altAbs = 1080 + rand() * 480; // 1080..1560 m realistic cumulus deck
    const archetype = (i % 3) as 0 | 1 | 2;
    const windSpeed = 16.5 + ((altAbs - 1080) / 480) * 7.5; // realistic gentle altitude wind shear (16.5..24 m/s)
    out.push({
      baseX,
      baseZ,
      altAbs,
      sx: sHoriz * stretch,
      sy: sVert * (0.90 + rand() * 0.20),
      sz: sHoriz / Math.sqrt(stretch),
      flipX: rand() > 0.5 ? 1 : -1,
      rotY: rand() * Math.PI * 2,
      archetype,
      windSpeed,
      seed: [rand(), rand(), rand()],
    });
  }
  return out;
}

const AMBIENT_CLOUD_SLOTS: readonly AmbientCloudSpec[] = buildSeededAmbientCloudField(DEFAULT_SEED);

interface AmbientCloudInstance {
  readonly spec: AmbientCloudSpec;
  readonly mesh: THREE.Mesh;
  readonly mat: THREE.ShaderMaterial;
  readonly uniforms: Record<string, THREE.IUniform>;
  readonly worldPos: THREE.Vector3;
}

export class ManaCloudShell {
  public citadelRevealed = false;
  public active = false;
  public runeFlashEnabled = true;
  public ambientCloudsEnabled = true;
  public islandCloudVisible = true;

  public readonly cloudScene = new THREE.Scene();
  public readonly lowTierMesh: THREE.Mesh;

  private readonly volumeTex: THREE.Data3DTexture;
  private readonly sdfTex: THREE.Data3DTexture;
  private readonly blueNoiseTex: THREE.DataTexture;
  private readonly boxGeo: THREE.BoxGeometry;
  private readonly highMat: THREE.ShaderMaterial;
  private readonly lowMat: THREE.ShaderMaterial;
  private readonly cloudMesh: THREE.Mesh;
  private readonly uniforms: Record<string, THREE.IUniform>;
  private readonly ambientInstances: AmbientCloudInstance[] = [];
  private readonly tmpLocal = new THREE.Vector3();

  private currentScale = 0.375;
  private cloudRt: THREE.WebGLRenderTarget | null = null;
  private rtW = 0;
  private rtH = 0;

  constructor(
    aerialUniforms: SharedAerialUniforms,
    skyCloudColors: CloudSkyBindings,
  ) {
    this.volumeTex = generateCumulusVolume3D();
    this.sdfTex = generateBakedCloudSdf3D();
    this.blueNoiseTex = generateBlueNoise64();
    this.boxGeo = new THREE.BoxGeometry(
      MANA_CLOUD_HALF_EXTENTS[0] * 2,
      MANA_CLOUD_HALF_EXTENTS[1] * 2,
      MANA_CLOUD_HALF_EXTENTS[2] * 2,
    );
    this.boxGeo.translate(0, MANA_CLOUD_CENTER_Y, 0);

    const makeSharedUniforms = (
      isAmbient: boolean,
      archetype: 0 | 1 | 2,
      seed: [number, number, number],
    ): Record<string, THREE.IUniform> => ({
      uVolume: { value: this.volumeTex },
      uSdfVolume: { value: this.sdfTex },
      uBlueNoise: { value: this.blueNoiseTex },
      uSceneDepth: { value: null },
      uViewportSize: { value: new THREE.Vector2(960, 540) },
      uUseSceneDepth: { value: 1.0 },
      uCameraNear: { value: 0.6 },
      uCameraFar: { value: 26000 },
      uInvProj: { value: new THREE.Matrix4() },
      uCloudPos: { value: new THREE.Vector3() },
      uCloudRot: { value: new THREE.Vector2(1, 0) },
      uCloudScale: { value: new THREE.Vector3(1, 1, 1) },
      uNoiseOffset: { value: new THREE.Vector3(seed[0], seed[1], seed[2]) },
      uArchetype: { value: archetype },
      uIsAmbient: { value: isAmbient ? 1.0 : 0.0 },
      uOpacityFade: { value: 1.0 },
      uTime: { value: 0 },
      uEyeOpen: { value: 0 },
      uWallClose: { value: 0 },
      uNightFactor: { value: 0 },
      uRuneFlashEnabled: { value: 1.0 },
      uSteps: { value: isAmbient ? 12 : 16 },
      uHighDetail: { value: 0.0 },
      uCloudLitColor: skyCloudColors.lit,
      uCloudLowLitColor: skyCloudColors.lowLit,
      uCloudShadowColor: skyCloudColors.shadow,
      uAerialEnabled: aerialUniforms.uAerialEnabled,
      uAerialSunDir: aerialUniforms.uAerialSunDir,
      uAerialHorizonColor: aerialUniforms.uAerialHorizonColor,
      uAerialAntiHorizonColor: aerialUniforms.uAerialAntiHorizonColor,
      uAerialFarCoolColor: aerialUniforms.uAerialFarCoolColor,
      uAerialZenithColor: aerialUniforms.uAerialZenithColor,
      uAerialSunGlowColor: aerialUniforms.uAerialSunGlowColor,
      uAerialBaseDensity: aerialUniforms.uAerialBaseDensity,
      uAerialHeightFalloff: aerialUniforms.uAerialHeightFalloff,
      uAerialBaseY: aerialUniforms.uAerialBaseY,
      uAerialFarDensity: aerialUniforms.uAerialFarDensity,
      uAerialMieStrength: aerialUniforms.uAerialMieStrength,
      uAerialMieScale: aerialUniforms.uAerialMieScale,
      uAerialSkyExposure: aerialUniforms.uAerialSkyExposure,
      uAerialUnderwater: aerialUniforms.uAerialUnderwater,
      uAerialUnderwaterColor: aerialUniforms.uAerialUnderwaterColor,
      uAerialUnderwaterDensity: aerialUniforms.uAerialUnderwaterDensity,
      uSea: aerialUniforms.uSea,
      uSeaDome: aerialUniforms.uSeaDome,
      uSeaDomeH: aerialUniforms.uSeaDomeH,
      uRimEnabled: aerialUniforms.uRimEnabled,
      uRimStrength: aerialUniforms.uRimStrength,
      uRimColor: aerialUniforms.uRimColor,
      uRimDir: aerialUniforms.uRimDir,
    });

    const vertexShader = /* glsl */ `
      out vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`;

    const makeRtMat = (u: Record<string, THREE.IUniform>): THREE.ShaderMaterial =>
      new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        uniforms: u,
        vertexShader,
        fragmentShader: CLOUD_FRAG_BODY,
        side: THREE.BackSide,
        depthTest: false,
        depthWrite: false,
        transparent: true,
        blending: THREE.CustomBlending,
        blendEquation: THREE.AddEquation,
        blendSrc: THREE.DstAlphaFactor,
        blendDst: THREE.OneFactor,
        blendEquationAlpha: THREE.AddEquation,
        blendSrcAlpha: THREE.ZeroFactor,
        blendDstAlpha: THREE.SrcAlphaFactor,
      });

    this.uniforms = makeSharedUniforms(false, 0, [0, 0, 0]);
    this.highMat = makeRtMat(this.uniforms);
    this.cloudMesh = new THREE.Mesh(this.boxGeo, this.highMat);
    this.cloudMesh.name = 'ManaCloudShell_VolumeBox';
    this.cloudMesh.frustumCulled = true;
    this.cloudScene.add(this.cloudMesh);

    // 14 seeded whole-sky ambient cumulus clouds across 3 archetypes & sizes 220 m .. 1.22 km!
    for (let i = 0; i < AMBIENT_CLOUD_SLOTS.length; i++) {
      const spec = AMBIENT_CLOUD_SLOTS[i];
      const u = makeSharedUniforms(true, spec.archetype, spec.seed);
      // Note: mesh scale stays strictly positive so BackSide winding is never inverted;
      // uCloudScale.x carries flipX to mirror cloud shapes cleanly in shader local space!
      u.uCloudScale.value.set(spec.sx * spec.flipX, spec.sy, spec.sz);
      u.uCloudRot.value.set(Math.cos(spec.rotY), Math.sin(spec.rotY));
      const mat = makeRtMat(u);
      const mesh = new THREE.Mesh(this.boxGeo, mat);
      mesh.name = `AmbientCumulus_${i}`;
      mesh.scale.set(spec.sx, spec.sy, spec.sz);
      mesh.rotation.y = spec.rotY;
      mesh.frustumCulled = true;
      this.cloudScene.add(mesh);
      this.ambientInstances.push({ spec, mesh, mat, uniforms: u, worldPos: new THREE.Vector3() });
    }

    const lowUniforms = { ...this.uniforms, uUseSceneDepth: { value: 0.0 }, uSteps: { value: 10 }, uHighDetail: { value: 0.0 } };
    this.lowMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: lowUniforms,
      vertexShader,
      fragmentShader: CLOUD_FRAG_BODY.replace(
        'fragColor = vec4(accumLight, transmittance);',
        'fragColor = vec4(accumLight, 1.0 - transmittance);',
      ),
      side: THREE.BackSide,
      depthTest: true,
      depthWrite: false,
      transparent: true,
      premultipliedAlpha: true,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    this.lowTierMesh = new THREE.Mesh(this.boxGeo, this.lowMat);
    this.lowTierMesh.name = 'ManaCloudShell_LowTier';
    this.lowTierMesh.frustumCulled = false;
    this.lowTierMesh.visible = false;
    this.lowTierMesh.renderOrder = 10;
  }

  public get renderTargetSize(): { width: number; height: number } {
    return { width: Math.max(1, this.rtW), height: Math.max(1, this.rtH) };
  }

  public setQualityTier(tier: QualityTier): void {
    if (tier === 'high') {
      this.currentScale = 0.50;
      this.uniforms.uSteps.value = 20;
      this.uniforms.uHighDetail.value = 1.0;
      for (const a of this.ambientInstances) {
        a.uniforms.uSteps.value = a.spec.sx > 0.65 ? 16 : 12;
        a.uniforms.uHighDetail.value = 1.0;
      }
      this.lowTierMesh.visible = false;
    } else if (tier === 'medium') {
      this.currentScale = 0.375;
      this.uniforms.uSteps.value = 14;
      this.uniforms.uHighDetail.value = 0.0;
      for (const a of this.ambientInstances) {
        a.uniforms.uSteps.value = a.spec.sx > 0.65 ? 12 : 9;
        a.uniforms.uHighDetail.value = 0.0;
      }
      this.lowTierMesh.visible = false;
    } else {
      this.currentScale = 0.25;
      this.uniforms.uSteps.value = 10;
      this.uniforms.uHighDetail.value = 0.0;
      this.lowTierMesh.visible = this.active && this.islandCloudVisible;
    }
  }

  public update(
    cameraPos: THREE.Vector3,
    islandPos: THREE.Vector3,
    rotationY: number,
    worldTimeSeconds: number,
    nightFactor: number,
  ): { revealed: boolean; dEntry: number; eyeOpen: number; wallClose: number } {
    this.active = true;
    const c = Math.cos(rotationY);
    const s = Math.sin(rotationY);

    this.cloudMesh.position.copy(islandPos);
    this.cloudMesh.rotation.y = rotationY;
    this.cloudMesh.visible = this.islandCloudVisible;
    this.cloudMesh.updateMatrixWorld(true);

    this.lowTierMesh.position.copy(islandPos);
    this.lowTierMesh.rotation.y = rotationY;

    this.uniforms.uCloudPos.value.copy(islandPos);
    this.uniforms.uCloudRot.value.set(c, s);
    this.uniforms.uTime.value = worldTimeSeconds;
    this.uniforms.uNightFactor.value = nightFactor;
    this.uniforms.uRuneFlashEnabled.value = this.runeFlashEnabled ? 1.0 : 0.0;

    const rx = cameraPos.x - islandPos.x;
    const ry = cameraPos.y - islandPos.y;
    const rz = cameraPos.z - islandPos.z;
    const lx = rx * c - rz * s;
    const lz = rx * s + rz * c;
    this.tmpLocal.set(lx, ry, lz);

    const rHoriz = Math.hypot(lx, lz);
    // Walkable island reaches maxR = 311.1 m (+ 14 m play camera zoom = 325 m); 620 m horizontal normalization
    // ensures dEntry <= 0.53 everywhere on the island (well below 0.72 eyeOpen start & 0.88 hide threshold!).
    const nH = rHoriz / MANA_CLOUD_ENTRY_RADIUS_H;
    let nV = 0;
    if (ry < -120) nV = (-120 - ry) / 245.0;
    else if (ry > 360) nV = (ry - 360) / 185.0;
    const dEntry = Math.hypot(nH, nV);

    if (!this.citadelRevealed && dEntry < 0.82) {
      this.citadelRevealed = true;
    } else if (this.citadelRevealed && dEntry > 0.88) {
      this.citadelRevealed = false;
    }

    const eyeOpen = 1 - THREE.MathUtils.smoothstep(dEntry, 0.72, 0.86);
    const wallDist = Math.abs(dEntry - 0.84) / 0.085;
    const wallClose = wallDist < 1.0 ? Math.pow(1.0 - wallDist * wallDist, 1.6) : 0.0;

    this.uniforms.uEyeOpen.value = eyeOpen;
    this.uniforms.uWallClose.value = wallClose;
    this.cloudMesh.frustumCulled = dEntry > 1.85;

    // Update the 14 seeded whole-sky ambient cumulus clouds (independent toroidal sky field, NOT pinned to island!)
    const halfTile = AMBIENT_TILE_SPAN * 0.5;
    const wrapAround = (raw: number, center: number): number => {
      const d = ((raw - center + halfTile) % AMBIENT_TILE_SPAN + AMBIENT_TILE_SPAN) % AMBIENT_TILE_SPAN - halfTile;
      return center + d;
    };

    const showAmbient = this.ambientCloudsEnabled && eyeOpen < 0.5;
    const sortEntries: Array<{ mesh: THREE.Mesh; distSq: number }> = [];
    if (this.cloudMesh.visible) {
      sortEntries.push({ mesh: this.cloudMesh, distSq: cameraPos.distanceToSquared(islandPos) });
    }

    for (const inst of this.ambientInstances) {
      if (!showAmbient) {
        inst.mesh.visible = false;
        continue;
      }
      const windDx = SKY_WIND_DIR_X * inst.spec.windSpeed * worldTimeSeconds;
      const windDz = SKY_WIND_DIR_Z * inst.spec.windSpeed * worldTimeSeconds;
      const wx = wrapAround(inst.spec.baseX + windDx, cameraPos.x);
      const wz = wrapAround(inst.spec.baseZ + windDz, cameraPos.z);
      const wy = inst.spec.altAbs;
      inst.worldPos.set(wx, wy, wz);

      // Smooth fade at toroidal tile boundary (> 5.6 km) and clearance zone around the island cloud
      const camEdge = Math.max(Math.abs(wx - cameraPos.x), Math.abs(wz - cameraPos.z));
      const tileFade = 1 - THREE.MathUtils.smoothstep(camEdge, halfTile - 1100, halfTile - 200);
      const islDist = Math.hypot(wx - islandPos.x, wz - islandPos.z);
      const minClear = 820 + Math.max(inst.spec.sx, inst.spec.sz) * 620;
      const islClear = this.islandCloudVisible ? THREE.MathUtils.smoothstep(islDist, minClear, minClear + 450) : 1.0;
      const opacityFade = tileFade * islClear;

      if (opacityFade < 0.02) {
        inst.mesh.visible = false;
        continue;
      }
      inst.mesh.visible = true;
      inst.mesh.position.copy(inst.worldPos);
      inst.mesh.updateMatrixWorld(true);
      inst.uniforms.uCloudPos.value.copy(inst.worldPos);
      inst.uniforms.uTime.value = worldTimeSeconds;
      inst.uniforms.uNightFactor.value = nightFactor;
      inst.uniforms.uOpacityFade.value = opacityFade;

      const dSq = cameraPos.distanceToSquared(inst.worldPos);
      const boxRad = Math.max(inst.spec.sx, inst.spec.sz) * 900;
      inst.mesh.frustumCulled = dSq > boxRad * boxRad;
      sortEntries.push({ mesh: inst.mesh, distSq: dSq });
    }

    // Sort strictly FRONT-TO-BACK so custom radiative-transfer blending composes overlapping clouds physically!
    sortEntries.sort((a, b) => a.distSq - b.distSq);
    for (let i = 0; i < sortEntries.length; i++) {
      sortEntries[i].mesh.renderOrder = i;
    }

    return { revealed: this.citadelRevealed, dEntry, eyeOpen, wallClose };
  }

  public renderToTarget(
    renderer: THREE.WebGLRenderer,
    camera: THREE.PerspectiveCamera,
    sceneDepthTex: THREE.DepthTexture,
    fullWidth: number,
    fullHeight: number,
  ): THREE.Texture | null {
    if (!this.active) return null;
    if (!this.islandCloudVisible && !this.ambientCloudsEnabled) return null;
    const w = Math.max(64, Math.round(fullWidth * this.currentScale));
    const h = Math.max(64, Math.round(fullHeight * this.currentScale));
    if (!this.cloudRt || this.rtW !== w || this.rtH !== h) {
      this.cloudRt?.dispose();
      this.cloudRt = new THREE.WebGLRenderTarget(w, h, {
        type: THREE.HalfFloatType,
        format: THREE.RGBAFormat,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        depthBuffer: false,
        stencilBuffer: false,
      });
      this.cloudRt.texture.name = 'ManaCloudShell_HalfResRT';
      this.rtW = w;
      this.rtH = h;
    }

    const syncCam = (u: Record<string, THREE.IUniform>): void => {
      u.uSceneDepth.value = sceneDepthTex;
      u.uViewportSize.value.set(w, h);
      u.uCameraNear.value = camera.near;
      u.uCameraFar.value = camera.far;
      u.uInvProj.value.copy(camera.projectionMatrixInverse);
    };
    if (this.cloudMesh.visible) syncCam(this.uniforms);
    for (const a of this.ambientInstances) {
      if (a.mesh.visible) syncCam(a.uniforms);
    }

    const prevTarget = renderer.getRenderTarget();
    const prevClear = renderer.getClearColor(new THREE.Color());
    const prevAlpha = renderer.getClearAlpha();
    const prevAuto = renderer.autoClear;
    const prevSort = renderer.sortObjects;

    renderer.setRenderTarget(this.cloudRt);
    renderer.autoClear = false;
    renderer.sortObjects = true;
    renderer.setClearColor(0x000000, 1.0);
    renderer.clearColor();
    renderer.render(this.cloudScene, camera);

    renderer.setRenderTarget(prevTarget);
    renderer.setClearColor(prevClear, prevAlpha);
    renderer.autoClear = prevAuto;
    renderer.sortObjects = prevSort;

    return this.cloudRt.texture;
  }

  /** Read-only QA helper: returns mean cloud opacity (`1 - transmittance`, 0..1) in a central 16x16 patch of `cloudRt`. */
  public readCenterCloudCoverage(renderer: THREE.WebGLRenderer): { meanOpacity: number; maxOpacity: number; minTransmittance: number } {
    if (!this.cloudRt || this.rtW < 16 || this.rtH < 16) return { meanOpacity: 0, maxOpacity: 0, minTransmittance: 1 };
    const pw = 16;
    const ph = 16;
    const x0 = Math.max(0, Math.floor((this.rtW - pw) / 2));
    const y0 = Math.max(0, Math.floor((this.rtH - ph) / 2));
    // HalfFloatType readback via Uint16Array (IEEE 754 float16 -> float32 decode)
    const raw = new Uint16Array(pw * ph * 4);
    renderer.readRenderTargetPixels(this.cloudRt, x0, y0, pw, ph, raw);
    const f16ToF32 = (h: number): number => {
      const s = (h & 0x8000) >> 15;
      const e = (h & 0x7c00) >> 10;
      const f = h & 0x03ff;
      if (e === 0) return (s ? -1 : 1) * Math.pow(2, -14) * (f / 1024);
      if (e === 0x1f) return f ? NaN : s ? -Infinity : Infinity;
      return (s ? -1 : 1) * Math.pow(2, e - 15) * (1 + f / 1024);
    };
    let sumOp = 0;
    let maxOp = 0;
    let minT = 1;
    for (let i = 0; i < pw * ph; i++) {
      const tr = Math.max(0, Math.min(1, f16ToF32(raw[i * 4 + 3])));
      const op = 1 - tr;
      sumOp += op;
      if (op > maxOp) maxOp = op;
      if (tr < minT) minT = tr;
    }
    return {
      meanOpacity: sumOp / (pw * ph),
      maxOpacity: maxOp,
      minTransmittance: minT,
    };
  }

  public dispose(): void {
    this.cloudRt?.dispose();
    this.volumeTex.dispose();
    this.sdfTex.dispose();
    this.blueNoiseTex.dispose();
    this.boxGeo.dispose();
    this.highMat.dispose();
    this.lowMat.dispose();
    for (const a of this.ambientInstances) a.mat.dispose();
  }
}
