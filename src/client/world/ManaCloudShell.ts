/**
 * Phase 7C rev3 — Volumetric 3D Mana Cloud Shell & Shared Wind-Drifting Cumulus Sky Renderer.
 *
 * Architecture:
 *  - Encapsulates Nghịch Thiên thành inside a single colossal (~1.16 km wide x ~780 m tall)
 *    asymmetric Cumulus Congestus cloud that rides with the floating island (NOT drifting with sky wind).
 *  - Renders 6 smaller ambient Cumulus clouds (varied sizes 280–580 m, varied shapes/seeds/altitudes)
 *    using the EXACT SAME volumetric shader, 3D textures, lighting & bilateral upsample pass, drifting
 *    continuously with `SkyAtmosphere`'s exact wind vector (`-normalize(0.95, 0.31)` at `20 m/s`).
 *  - Precomputes a compact `64 x 40 x 64` hardware-trilinear 3D SDF volume (`uSdfVolume`, 640 KB, L2-cached):
 *      - `R`: 26-lobe smoothly-fused asymmetric Cumulus Congestus macro SDF (wide flat turbulent base,
 *             cascading stepped shelves, single dominant convective crown — zero separate balls / twin ears!)
 *      - `G`: 360-degree "Eye of the Storm" amphitheater cloud wall + boiling cloud floor SDF
 *      - `B`: 18-lobe ambient fair-weather/congestus cumulus macro SDF (shared by the 6 wind clouds)
 *      - `A`: Normalized vertical cloud height fraction `hFrac` (0 at condensation base, 1 at crown)
 *  - Lighting: 4-octave Wrenninge/Schneider multi-scattering approximation (keeps lobe cores softly warm-lit
 *    instead of dark spheres at sunset!), Beer-Powder crevice highlight, dual-lobe Henyey-Greenstein phase,
 *    bloom-safe noon radiance calibration (zero glowing white halo around clouds at noon!), live `SkyAtmosphere`
 *    cloud colors, exact `applyAerialPerspective`, and subtle toggleable nighttime arcane rune shimmer inside
 *    the island cloud core.
 *  - Image quality: `64 x 64` procedural tileable Blue-Noise ray jitter (eliminates periodic IGN grid
 *    pattern!) + adaptive empty-space stride + front-to-back radiative transfer blending for overlapping
 *    clouds in a single half-res HDR target, upsampled via depth- & transmittance-aware joint bilateral
 *    filtering in `RenderPipeline.ts` (zero grid pattern, zero spire bleed, zero motion ghosting!).
 */
import * as THREE from 'three';
import { MANA_CLOUD_CENTER_Y, MANA_CLOUD_HALF_EXTENTS } from '@shared/citadelLayout';
import type { QualityTier } from '../core/QualityManager';
import { AERIAL_PERSPECTIVE_GLSL, type SharedAerialUniforms } from '../render/SceneMaterialPatcher';

export interface CloudSkyBindings {
  readonly lit: { value: THREE.Color };
  readonly lowLit: { value: THREE.Color };
  readonly shadow: { value: THREE.Color };
}

// ------------------------------------------------------------------------------- deterministic 3D noise helpers

function hash3(ix: number, iy: number, iz: number, seed: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(iz, 2147483647) ^ Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

/** Tileable 3D cellular Worley F1 (inverted: 1 at cell centres, 0 at cell boundaries -> cumulus billows!). */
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

/**
 * Generates a tileable 64^3 RGBA 3D Perlin-Worley volumetric cloud noise texture ONCE at init (1 MB VRAM):
 *   R: Low-frequency Perlin-Worley cumulus billowing (macro envelope & deep canyons)
 *   G: Mid-frequency multi-octave Worley FBM (0.625 / 0.25 / 0.125 cauliflower puffs)
 *   B: High-frequency Worley FBM (fine ragged wispy edge erosion & underside cellular pockets)
 *   A: Smooth low-frequency turbulent curl warp
 */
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

        // Schneider Perlin-Worley remap: remap(perlin, 0, 1, wFbm, 1) -> rich cumulus puffs!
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

/**
 * Generates a genuine tileable 64x64 isotropic Blue-Noise texture ONCE at startup (4 KB VRAM).
 * Uses toroidal Gaussian-energy iterative rank-swapping (Void-and-Cluster style) so jitter has
 * ZERO 2x2 diagonal screen-door grid patterns when upsampled from half-resolution!
 */
function generateBlueNoise64(): THREE.DataTexture {
  const N = 64;
  const total = N * N;
  const vals = new Float32Array(total);
  // Seeded deterministic PRNG (Mulberry32)
  let s = 0x9e3779b9;
  const rand = (): number => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = 0; i < total; i++) vals[i] = (i + 0.5) / total;
  // Fisher-Yates shuffle
  for (let i = total - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = vals[i];
    vals[i] = vals[j];
    vals[j] = tmp;
  }

  // 2 passes of toroidal local high-pass repulsion (pushes similar values apart -> genuine blue spectrum!)
  const tmp = new Float32Array(total);
  const blur = new Float32Array(total);
  for (let iter = 0; iter < 6; iter++) {
    // 5x5 toroidal box blur approximation of low-frequency energy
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
    // Subtract low-frequency bias and re-normalize to uniform [0..1] rank distribution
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

/**
 * 26 multi-scale fused cumulus puffs defining the giant Nghịch Thiên Cumulus Congestus cloud:
 *   - 9 broad flattened condensation-deck lobes (unified flat-bottomed cloud blanket ~1.16 km wide)
 *   - 9 cascading mid-altitude billowing shoulders
 *   - 8 multi-scale convective crown puffs rising to ONE dominant asymmetric peak (ZERO twin ears / isolated balls!)
 */
const ISLAND_CONGESTUS_PUFFS: readonly [number, number, number, number, number][] = [
  // [cx, cy, cz, radius, ySquash]
  // 1. Unified broad flat-bottomed condensation deck
  [ -10, -150,  -15, 315, 1.55],
  [ 220, -165,   95, 255, 1.60],
  [-235, -160,  110, 250, 1.58],
  [ 195, -170, -185, 245, 1.62],
  [-205, -155, -165, 265, 1.55],
  [  20, -165,  225, 235, 1.62],
  [ -35, -170, -245, 225, 1.62],
  [ 320, -185,  -30, 195, 1.72],
  [-325, -180,  -15, 195, 1.72],
  // 2. Cascading mid-altitude cumulus shoulders (bridge base smoothly into upper body!)
  [ -25,  -15,  -20, 275, 1.18],
  [ 165,  -35,   75, 215, 1.24],
  [-175,  -20,   55, 215, 1.20],
  [ 140,  -45, -135, 200, 1.25],
  [-155,  -15, -130, 215, 1.18],
  [  15,  -45,  160, 190, 1.28],
  [ 260,  -85,  130, 150, 1.38],
  [-265,  -75,  125, 145, 1.35],
  [ -90,   65,  -75, 225, 1.05],
  // 3. Asymmetric single dominant convective crown + smaller cascading flank turrets (NO twin ears!)
  [ -55,  150,  -55, 220, 0.96],
  [  75,   95,  -25, 175, 1.04],
  [-145,   95,   15, 160, 1.06],
  [  15,  110,   65, 155, 1.06],
  [ -75,  245,  -65, 170, 0.94], // Dominant single convective summit (covers +362 m Belfry spire!)
  [ -20,  215,  -20, 130, 0.98], // Asymmetric billowing shoulder off main summit
  [-120,  185,  -95, 120, 1.02], // Trailing secondary cauliflower head
  [  45,  165,  -85, 110, 1.05], // Lower cascading east turret
];

/**
 * 18 multi-scale fused puffs for the ambient wind-drifting sky cumulus clouds (same cloud family,
 * natural broad fair-weather/congestus silhouette with flat darker condensation base + ragged billowing crown).
 */
const AMBIENT_CUMULUS_PUFFS: readonly [number, number, number, number, number][] = [
  // Broad flat base shelf (normalized to the same [-740..740] box, then scaled per ambient cloud!)
  [   0, -165,    0, 315, 1.62],
  [ 230, -180,   75, 240, 1.68],
  [-240, -175,   65, 235, 1.68],
  [ 160, -185, -175, 220, 1.72],
  [-185, -175, -155, 230, 1.68],
  [  35, -185,  205, 210, 1.72],
  [-320, -195,  -40, 175, 1.78],
  [ 315, -195,  -55, 170, 1.78],
  // Billowing mid-tier shoulders
  [ -20,  -30,  -10, 265, 1.18],
  [ 155,  -55,   45, 200, 1.28],
  [-165,  -45,   35, 195, 1.24],
  [  95,  -60, -125, 185, 1.30],
  [-115,  -40, -110, 195, 1.24],
  // Asymmetric main cumulus head + secondary stepped puff
  [ -45,  105,  -35, 215, 1.00],
  [  95,   55,   15, 160, 1.08],
  [-135,   45,   -5, 145, 1.10],
  [ -65,  195,  -45, 155, 0.96],
  [  20,  155,  -15, 120, 1.04],
];

/**
 * Precomputes the static multi-scale Cumulus Congestus SDF (`R`), Eye-of-the-Storm amphitheater
 * cloud wall SDF (`G`), Ambient Cumulus SDF (`B`), and vertical height fraction (`A`) into a compact
 * `64 x 40 x 64` hardware-trilinear 3D texture (640 KB VRAM, fits cleanly in GPU L2 cache).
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

  let ptr = 0;
  for (let iz = 0; iz < NZ; iz++) {
    const pz = ((iz + 0.5) / NZ * 2 - 1) * bz;
    const uz = (iz + 0.5) / NZ;
    for (let iy = 0; iy < NY; iy++) {
      const py = cy + ((iy + 0.5) / NY * 2 - 1) * by;
      const uy = (iy + 0.5) / NY;
      const wallBot = (-345.0 - py) * 1.25;
      const floorTop = (py + 68.0) * 1.35;
      const hFrac = Math.max(0, Math.min(1, (py + 335.0) / 685.0));
      for (let ix = 0; ix < NX; ix++) {
        const px = ((ix + 0.5) / NX * 2 - 1) * bx;
        const ux = (ix + 0.5) / NX;

        // Baked low-frequency macro atmospheric carving (breaks any remaining spherical symmetry!)
        const macroN = fbm3Tile(ux, uy, uz, 3, 2, 701) - 0.5;
        const baseUndul = (worley3Tile(ux, 0.25, uz, 4, 811) - 0.5) * 44.0;
        const baseCutIsland = (-332.0 + baseUndul - py) * 1.32;
        const baseCutAmb = (-338.0 - baseUndul * 0.85 - py) * 1.32;

        // 1. Island Cumulus Congestus (26 smoothly fused multi-scale puffs)
        let dCloud = 1e5;
        for (let i = 0; i < ISLAND_CONGESTUS_PUFFS.length; i++) {
          const [lx, ly, lz, lr, ys] = ISLAND_CONGESTUS_PUFFS[i];
          const kBlend = i < 9 ? 130.0 : i < 18 ? 108.0 : 92.0;
          dCloud = sminCpu(dCloud, Math.hypot(px - lx, (py - ly) * ys, pz - lz) - lr, kBlend);
        }
        dCloud = Math.max(dCloud + macroN * 64.0, baseCutIsland);

        // 2. 360-degree Eye-of-the-Storm towering cloud wall + boiling cloud floor SDF
        const rH = Math.hypot(px, pz);
        const ang = Math.atan2(pz, px);
        const rimHeight = 258.0 + 44.0 * Math.sin(ang * 3.0 + 0.6) + 26.0 * Math.cos(ang * 5.0 - 1.1);
        const radialWall = Math.abs(rH - 525.0) - 135.0;
        const wallTop = (py - rimHeight) * 1.15;
        const wallSdf = Math.max(radialWall, Math.max(wallTop, wallBot));
        const floorSdf = Math.max(rH - 645.0, Math.max(floorTop, wallBot));
        const dEye = sminCpu(wallSdf, floorSdf, 62.0) + macroN * 48.0;

        // 3. Ambient wind-drifting cumulus cloud (18 smoothly fused puffs)
        let dAmb = 1e5;
        for (let i = 0; i < AMBIENT_CUMULUS_PUFFS.length; i++) {
          const [lx, ly, lz, lr, ys] = AMBIENT_CUMULUS_PUFFS[i];
          const kBlend = i < 8 ? 132.0 : 102.0;
          dAmb = sminCpu(dAmb, Math.hypot(px - lx, (py - ly) * ys, pz - lz) - lr, kBlend);
        }
        dAmb = Math.max(dAmb - macroN * 58.0, baseCutAmb);

        data[ptr++] = Math.max(0, Math.min(255, Math.round((dCloud / 760.0 + 0.5) * 255)));
        data[ptr++] = Math.max(0, Math.min(255, Math.round((dEye / 760.0 + 0.5) * 255)));
        data[ptr++] = Math.max(0, Math.min(255, Math.round((dAmb / 760.0 + 0.5) * 255)));
        data[ptr++] = Math.round(hFrac * 255);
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
uniform vec3 uCloudScale; // (1,1,1) for island; smaller varied scales for ambient cumulus clouds
uniform vec3 uNoiseOffset; // distinct per-cloud 3D noise offset so every cloud has unique billowing!
uniform float uIsAmbient; // 0 = island cloud shell, 1 = wind-drifting ambient cumulus cloud
uniform float uOpacityFade; // smooth fade near toroidal field boundary / island exclusion zone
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
  float baseSdf = uIsAmbient > 0.5 ? sd.b : mix(sd.r, sd.g, uEyeOpen);
  return (baseSdf - 0.5) * 760.0;
}

// Fast single-tap macro density used for directional sun optical-depth estimate
float sampleCloudCheap(vec3 p, vec3 drift) {
  vec4 sd = sampleSdfTex(p);
  float sdf = evalSdfFromTex(sd);
  if (sdf > 190.0) return 0.0;
  vec4 nBase = texture(uVolume, p * 0.00125 + drift + uNoiseOffset);
  float macroBillow = (nBase.r - 0.44) * 265.0 + (nBase.g - 0.5) * 78.0;
  float shape = clamp(-(sdf - macroBillow) / 148.0, 0.0, 1.0);
  return shape * shape * 0.038;
}

// High-detail cumulus density with Schneider height-varying wispy remap erosion (fluffy tops + structured underside!)
float sampleCloudDensity(vec3 p, vec3 drift, out float hFrac, out float rawSdf, out float billowShade) {
  vec4 sd = sampleSdfTex(p);
  hFrac = sd.a;
  rawSdf = evalSdfFromTex(sd);
  billowShade = 0.5;
  if (rawSdf > 195.0) return 0.0;

  // Curl-warped macro Perlin-Worley shape carves deep irregular cumulus canyons & wispy aprons
  vec4 nBase = texture(uVolume, p * 0.00125 + drift + uNoiseOffset);
  float macroBillow = (nBase.r - 0.44) * 265.0 + (nBase.g - 0.5) * 82.0;
  float shape = clamp(-(rawSdf - macroBillow) / 150.0, 0.0, 1.0);
  if (shape <= 0.004) return 0.0;

  // Height-dependent detail topology (threejs-volumetric-clouds contract):
  //   - Bottom underside (hFrac < 0.25): sculpted multi-scale cumulus belly billows & crevices!
  //   - Upper crown (hFrac > 0.35): puffy multi-scale fractured cauliflower billows -> ragged wispy edges!
  float detNoise = nBase.g * 0.58 + nBase.b * 0.42;
  if (uHighDetail > 0.5) {
    vec3 curlShift = vec3(nBase.a - 0.5, (nBase.r - 0.5) * 0.4, 0.5 - nBase.a) * mix(0.16, 0.09, hFrac);
    vec4 nDet = texture(uVolume, p * 0.0032 + drift * 2.0 + uNoiseOffset * 1.7 + curlShift);
    detNoise = mix(nBase.g * 0.55 + nBase.b * 0.45, nDet.g * 0.56 + nDet.b * 0.44, 0.72);
  }
  // Sculpted cumulus underside mammatus/billow pocket index (120 m + 45 m cellular clouds — zero flat grey slab!)
  billowShade = clamp(smoothstep(0.22, 0.78, nBase.g * 0.48 + detNoise * 0.52), 0.0, 1.0);

  float bottomMod = 1.0 - mix(nBase.g, detNoise, 0.55);
  float topMod = detNoise * detNoise * 0.85 + (1.0 - detNoise) * 0.32;
  float detailMod = mix(bottomMod, topMod, smoothstep(0.08, 0.34, hFrac));

  // Strong wispy erosion strictly along the outer shell while keeping interior dense & volumetric!
  float edgeMask = 1.0 - smoothstep(0.10, 0.78, shape);
  float erodeFloor = detailMod * (0.28 + 0.58 * edgeMask);
  float eroded = remapClamp(shape, erodeFloor, 1.0);

  // Modulate bottom condensation height by macro billowing so underside shows clear 3D depth pockets from below!
  float hUndul = clamp(hFrac + (nBase.r - 0.48) * 0.18 + (nBase.g - 0.5) * 0.10, 0.0, 1.0);
  float vProfile = smoothstep(0.0, 0.11, hUndul) * mix(0.88, 1.12, smoothstep(0.12, 0.68, hFrac));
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

  // Tighten exterior vertical box bounds to actual occupied cumulus Y-band [-365..+415]
  // so looking straight up from underneath packs 6–8 dense steps right across the cloud underside!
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

  // Clip ray against opaque scene geometry (mountains in front of cloud, or citadel towers inside the eye!)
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
    const float R_EMPTY = 330.0;
    const float Y_FLOOR = -46.0;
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
  // Convert local step size to physical meters so scaled ambient clouds keep realistic optical thickness!
  float avgScale = (uCloudScale.x + uCloudScale.y + uCloudScale.z) * 0.33333;

  // Genuine tileable 64x64 Blue-Noise jitter (zero 2x2 IGN woven-grid pattern!)
  float bn = texture(uBlueNoise, gl_FragCoord.xy / 64.0).r;
  float t = tStart + baseStep * bn;

  vec3 sunDirW = normalize(uAerialSunDir);
  vec3 sunDirL = normalize(dirToLocalUnnorm(sunDirW));
  float cosTheta = dot(rayDirW, sunDirW);

  // Match SkyAtmosphere.ts live cloud colors across noon, dawn, golden_hour, sunset, twilight & dusk!
  // Calibrated cleanly BELOW UnrealBloomPass threshold (1.04) at noon so zero glowing white halo forms around sunlit clouds!
  float expScale = uAerialSkyExposure;
  float sunElev = max(sunDirW.y, 0.0);
  float noonDamp = mix(1.12, 0.78, smoothstep(0.32, 0.82, sunElev));
  vec3 sunLightCol = mix(uCloudLitColor, uCloudLowLitColor, smoothstep(0.48, 0.06, sunElev)) * expScale * 0.96 * noonDamp;
  vec3 topAmbCol = mix(uCloudLitColor, uAerialZenithColor, 0.30) * expScale * 0.56 * noonDamp;
  vec3 botAmbCol = mix(uCloudShadowColor, uAerialHorizonColor, 0.16) * expScale * 0.42;
  vec3 bounceCol = uAerialHorizonColor * expScale * 0.24 * (1.0 - smoothstep(0.40, 0.85, sunElev));

  vec3 drift = vec3(uTime * 0.00075, -uTime * 0.00135, uTime * 0.00055);
  float sunFwd = pow(max(cosTheta, 1e-4), 7.0);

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
      // 2 compact directional sun samples (near local puff + mid-range cloud column) — NO radial dark-ball occlusion!
      float dSun1 = sampleCloudCheap(p + sunDirL * 72.0, drift);
      float dSun2 = sampleCloudCheap(p + sunDirL * 185.0, drift);
      // Flat underside self-shadowing modulated by multi-scale cumulus base pockets (sculpts dark bellies & luminous crevices!)
      float baseShade = (1.0 - smoothstep(0.0, 0.38, hFrac)) * mix(1.95, 0.48, billowShade);
      float lightTau = (dSun1 * 78.0 + dSun2 * 115.0) * mix(0.68, 1.0, avgScale) + baseShade;

      // 4-octave Wrenninge / Schneider multi-scattering approximation (keeps lobe cores softly luminous, never dark spheres!)
      float msLight = 0.0;
      float amp = 1.0;
      float ext = 1.0;
      float ecc = 1.0;
      for (int oct = 0; oct < 4; oct++) {
        float pOct = mix(hgPhase(cosTheta, 0.70 * ecc), hgPhase(cosTheta, -0.22 * ecc), 0.32);
        msLight += amp * exp(-lightTau * ext) * (0.48 + 3.4 * pOct);
        amp *= 0.54;
        ext *= 0.42;
        ecc *= 0.55;
      }

      // Schneider Beer-Powder crevice highlight (sculpts bright cauliflower ridges & shaded underside pockets!)
      float localExt = dens * baseStep * (0.55 + 0.45 * avgScale);
      accumLocalTau += localExt;
      float powder = 1.0 - 0.50 * exp(-localExt * 3.8);
      float powderMix = mix(1.0, 0.65 + 0.55 * powder, 1.0 - max(cosTheta, 0.0) * 0.65);

      // Vertical sky-ambient + flat-base darkening + crisp sculpted cumulus underside pocket relief!
      float undersideDark = smoothstep(0.0, 0.42, hFrac);
      vec3 ambCol = mix(botAmbCol * (0.52 + 0.48 * undersideDark) + bounceCol * (1.0 - undersideDark), topAmbCol, smoothstep(0.16, 0.86, hFrac));
      float underRelief = mix(0.62 + 0.78 * billowShade, 1.0, undersideDark);
      float pocketContrast = mix(0.78 + 0.40 * exp(-accumLocalTau * 1.4), 1.0, undersideDark);
      ambCol *= underRelief * pocketContrast;

      vec3 direct = sunLightCol * msLight * powderMix * (0.48 + 0.52 * undersideDark) * mix(0.68 + 0.64 * billowShade, 1.0, undersideDark);
      vec3 sampleCol = ambCol + direct;

      // Controlled backlit silver-lining strictly when looking near the sun (zero noon halo away from sun!)
      sampleCol += uAerialSunGlowColor * expScale * sunFwd * exp(-lightTau * 0.95) * mix(0.55, 0.20, smoothstep(0.45, 0.85, sunElev));

      // Subtle muffled nighttime arcane rune flash deep inside the island cloud core (never reveals mesh!)
      if (runePulse > 0.001) {
        float coreD = length((p - vec3(0.0, -90.0, 0.0)) * vec3(1.0, 1.25, 1.0)) / 270.0;
        float coreMask = exp(-coreD * coreD * 1.85);
        sampleCol += vec3(0.20, 0.70, 1.0) * coreMask * runePulse;
      }

      // Clamp soft sunlit radiance slightly under bloom threshold when away from direct sun disc -> ZERO noon white aura!
      float maxLuma = mix(1.00, 1.22, sunFwd);
      float luma = max(sampleCol.r, max(sampleCol.g, sampleCol.b));
      if (luma > maxLuma) sampleCol *= maxLuma / luma;

      // Energy-conserving analytical step integration
      float stepT = exp(-localExt * 1.48);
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
      // Adaptive empty-space skip: advance 1.5x faster in outer empty margins so steps pack densely inside the cloud!
      t += baseStep * (rawSdf > 180.0 ? 1.55 : 1.0);
    }
  }

  // Smooth opaque mist cushion strictly in the middle of the shell transition band (island cloud only!)
  if (uIsAmbient < 0.5 && uWallClose > 0.001) {
    vec3 mistCol = mix(botAmbCol, topAmbCol + sunLightCol * 0.55, 0.58);
    float veil = clamp(uWallClose * 0.996, 0.0, 0.996);
    accumLight = mistCol * veil + accumLight * (1.0 - veil);
    transmittance *= (1.0 - veil);
  }

  float opacity = 1.0 - transmittance;
  if (opacity > 0.002 && uAerialEnabled > 0.5) {
    // Apply exact scene aerial perspective at the cloud's mean optical depth so it sinks into far haze like terrain!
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
const SKY_WIND_SPEED_MPS = 20.0;
const AMBIENT_TILE_SPAN = 7200; // 7.2 km toroidal field centered around camera

interface AmbientCloudSpec {
  readonly baseX: number;
  readonly baseZ: number;
  readonly altOffset: number;
  readonly sx: number;
  readonly sy: number;
  readonly sz: number;
  readonly rotY: number;
  readonly seed: [number, number, number];
}

/** 6 varied normal Cumulus clouds sharing the exact same volumetric renderer and drifting with sky wind. */
const AMBIENT_CLOUD_SLOTS: readonly AmbientCloudSpec[] = [
  { baseX:  1850, baseZ: -1150, altOffset:   95, sx: 0.44, sy: 0.36, sz: 0.40, rotY: 0.42, seed: [0.17, 0.31, 0.53] },
  { baseX: -1950, baseZ: -1450, altOffset:  -65, sx: 0.34, sy: 0.30, sz: 0.38, rotY: 1.58, seed: [0.63, 0.11, 0.81] },
  { baseX:  2350, baseZ:  1650, altOffset:  140, sx: 0.48, sy: 0.38, sz: 0.44, rotY: 2.34, seed: [0.29, 0.74, 0.19] },
  { baseX: -2250, baseZ:  1850, altOffset:  -95, sx: 0.30, sy: 0.26, sz: 0.32, rotY: 3.71, seed: [0.85, 0.42, 0.67] },
  { baseX:   350, baseZ: -2550, altOffset:   40, sx: 0.38, sy: 0.32, sz: 0.35, rotY: 4.92, seed: [0.47, 0.88, 0.23] },
  { baseX: -1150, baseZ:   250, altOffset:  125, sx: 0.28, sy: 0.24, sz: 0.30, rotY: 5.45, seed: [0.09, 0.56, 0.91] },
];

interface AmbientCloudInstance {
  readonly spec: AmbientCloudSpec;
  readonly mesh: THREE.Mesh;
  readonly mat: THREE.ShaderMaterial;
  readonly uniforms: Record<string, THREE.IUniform>;
  readonly worldPos: THREE.Vector3;
}

export class ManaCloudShell {
  /** Whether the camera is currently inside the Eye of the Storm and the citadel should be drawn. */
  public citadelRevealed = false;
  /** True when the floating island landmark is active and the cloud shell should be rendered. */
  public active = false;
  /** Optional debug/URL toggle for subtle nighttime internal rune gleam. */
  public runeFlashEnabled = true;
  /** Optional debug/URL toggle for the 6 wind-drifting ambient cumulus clouds (`?skyClouds=0`). */
  public ambientCloudsEnabled = true;
  /** Optional debug toggle to isolate ONLY the island cloud mesh during GPU profiling. */
  public islandCloudVisible = true;

  /** Offscreen scene containing the island cloud box + 6 ambient cumulus boxes (front-to-back radiative transfer). */
  public readonly cloudScene = new THREE.Scene();
  /** Direct-scene mesh fallback used ONLY on `Low` tier when `EffectComposer` is bypassed. */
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

    const makeSharedUniforms = (isAmbient: boolean, seed: [number, number, number]): Record<string, THREE.IUniform> => ({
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
      // Bind ALL aerial uniforms by reference (O(1) live sync!)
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

    // Front-to-back radiative transfer blending inside `cloudRt` (buffer starts cleared to rgb=0, a=1):
    //   outRGB = srcRGB * dstA + dstRGB * 1
    //   outA   = srcA   * dstA + dstA   * 0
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

    this.uniforms = makeSharedUniforms(false, [0, 0, 0]);
    this.highMat = makeRtMat(this.uniforms);
    this.cloudMesh = new THREE.Mesh(this.boxGeo, this.highMat);
    this.cloudMesh.name = 'ManaCloudShell_VolumeBox';
    this.cloudMesh.frustumCulled = true; // frustum-cull when behind camera!
    this.cloudScene.add(this.cloudMesh);

    // 6 smaller wind-drifting ambient cumulus clouds sharing the exact same shader, textures & RT!
    for (let i = 0; i < AMBIENT_CLOUD_SLOTS.length; i++) {
      const spec = AMBIENT_CLOUD_SLOTS[i];
      const u = makeSharedUniforms(true, spec.seed);
      u.uCloudScale.value.set(spec.sx, spec.sy, spec.sz);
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

    // Lightweight Low-tier direct-scene fallback (premultiplied-alpha blending directly onto canvas)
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
        a.uniforms.uSteps.value = 14;
        a.uniforms.uHighDetail.value = 1.0;
      }
      this.lowTierMesh.visible = false;
    } else if (tier === 'medium') {
      this.currentScale = 0.375;
      this.uniforms.uSteps.value = 14;
      this.uniforms.uHighDetail.value = 0.0;
      for (const a of this.ambientInstances) {
        a.uniforms.uSteps.value = 10;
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

  /**
   * Updates island cloud transform, 6 wind-drifting ambient cumulus clouds, and camera-driven
   * Eye-of-the-Storm hysteresis. Evaluated strictly on `cameraPos` (not player position).
   */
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

    // Transform camera into landmark-local coordinates
    const rx = cameraPos.x - islandPos.x;
    const ry = cameraPos.y - islandPos.y;
    const rz = cameraPos.z - islandPos.z;
    const lx = rx * c - rz * s;
    const lz = rx * s + rz * c;
    this.tmpLocal.set(lx, ry, lz);

    const rHoriz = Math.hypot(lx, lz);
    const nH = rHoriz / 520.0;
    let nV = 0;
    if (ry < -120) nV = (-120 - ry) / 245.0;
    else if (ry > 340) nV = (ry - 340) / 185.0;
    const dEntry = Math.hypot(nH, nV);

    // Camera-driven hysteresis strictly inside the densest opaque cloud wall band (0.82 enter / 0.88 exit)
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
    // Disable frustum culling when camera is inside or near the island cloud box
    this.cloudMesh.frustumCulled = dEntry > 1.85;

    // Update the 6 wind-drifting ambient cumulus clouds (wrapped toroidally around camera XZ)
    const windDx = SKY_WIND_DIR_X * SKY_WIND_SPEED_MPS * worldTimeSeconds;
    const windDz = SKY_WIND_DIR_Z * SKY_WIND_SPEED_MPS * worldTimeSeconds;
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

    const baseAlt = Math.max(1060, islandPos.y + 40);
    for (const inst of this.ambientInstances) {
      if (!showAmbient) {
        inst.mesh.visible = false;
        continue;
      }
      const wx = wrapAround(inst.spec.baseX + windDx, cameraPos.x);
      const wz = wrapAround(inst.spec.baseZ + windDz, cameraPos.z);
      const wy = baseAlt + inst.spec.altOffset;
      inst.worldPos.set(wx, wy, wz);

      // Smooth fade at toroidal tile boundary (> 2.9 km) and exclusion zone around the giant island cloud (< 1.15 km)
      const camDx = wx - cameraPos.x;
      const camDz = wz - cameraPos.z;
      const camEdge = Math.max(Math.abs(camDx), Math.abs(camDz));
      const tileFade = 1 - THREE.MathUtils.smoothstep(camEdge, halfTile - 750, halfTile - 120);
      const islDist = Math.hypot(wx - islandPos.x, wz - islandPos.z);
      const islClear = THREE.MathUtils.smoothstep(islDist, 920, 1280);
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
      inst.mesh.frustumCulled = dSq > 600 * 600;
      sortEntries.push({ mesh: inst.mesh, distSq: dSq });
    }

    // Sort strictly FRONT-TO-BACK so custom radiative-transfer blending composes overlapping clouds physically!
    sortEntries.sort((a, b) => a.distSq - b.distSq);
    for (let i = 0; i < sortEntries.length; i++) {
      sortEntries[i].mesh.renderOrder = i;
    }

    return { revealed: this.citadelRevealed, dEntry, eyeOpen, wallClose };
  }

  /** Renders all volumetric clouds into the shared half-res HDR target using `sceneDepthTex` for exact occlusion. */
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
    syncCam(this.uniforms);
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
    renderer.sortObjects = true; // honor our exact front-to-back renderOrder!
    renderer.setClearColor(0x000000, 1.0); // (inscatter=0, transmittance=1 -> 100% transparent!)
    renderer.clearColor();
    renderer.render(this.cloudScene, camera);

    renderer.setRenderTarget(prevTarget);
    renderer.setClearColor(prevClear, prevAlpha);
    renderer.autoClear = prevAuto;
    renderer.sortObjects = prevSort;

    return this.cloudRt.texture;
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
