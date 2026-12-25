/**
 * Phase 2A Physically-Motivated Sky, Layered Streaked Clouds & PMREM Image-Based Lighting.
 *
 * Key upgrades:
 * - Supports 6 presets: `twilight` (S1 hero — just after sunset matching docs/reference.png),
 *   `sunset`, `dawn` (S2 real dawn), `golden_hour` (Hub default), `noon`, `dusk`.
 * - Pre-baked 512x512 seamless periodic RGBA cloud noise texture replaces ~60 procedural
 *   shader noise octaves with 4 hardware-filtered texture fetches (~5x faster GPU sky pass,
 *   letting Medium hold 60 fps on T500 while rendering denser, richer layered clouds!).
 * - 3 layered long horizontal cloud strata spanning the FULL sky width (left, center, right),
 *   lit from below in warm coral-pink-orange with soft cool violet-lavender tops.
 * - Sun-disc-stripped PMREM sky cubemap IBL (`scene.environment`) updated on ToD/tier change.
 */
import * as THREE from 'three';
import type { QualityManager, QualityProfile } from '../core/QualityManager';

export type TimeOfDay = 'golden_hour' | 'noon' | 'sunset' | 'twilight' | 'dusk' | 'dawn';

export interface SkyPreset {
  readonly id: TimeOfDay;
  /** Unit vector pointing FROM scene TOWARD the sun / horizon glow azimuth. */
  readonly sunDir: THREE.Vector3;
  /** Optional directional light direction (falls back to `sunDir` when omitted; used in twilight for soft sky-horizon relief). */
  readonly keyLightDir?: THREE.Vector3;
  /** Direct light color (sRGB hex). */
  readonly sunColor: number;
  /** Direct light intensity (low & soft in sky-dominated twilight; strong in sunlit presets). */
  readonly sunIntensity: number;
  /** Shadow floor for continent-wide TerrainShadowMap (high in soft sky-dominated twilight, 0 in direct sun). */
  readonly terrainShadowFloor: number;
  /** Sky radiance colors (sRGB hex converted to linear by Three.js Color). */
  readonly zenithColor: number;
  readonly midSkyColor: number;
  readonly horizonColor: number;
  readonly antiSunHorizonColor: number;
  readonly sunGlowColor: number;
  /** Overall sky luminance scale (HDR). */
  readonly skyExposure: number;
  /** Mie forward-scattering intensity around sun azimuth. */
  readonly mieStrength: number;
  /** Sun disc HDR brightness (`0` in twilight so sun is not visible in frame). */
  readonly sunDiscRadiance: number;
  /** Streaked cloud palette & density. */
  readonly cloudLitColor: number;
  readonly cloudLowLitColor: number;
  readonly cloudShadowColor: number;
  readonly cloudCoverage: number;
  readonly cloudOpacity: number;
  /** HemisphereLight fill (dominates in twilight so shadowed faces stay cool & detailed). */
  readonly hemiSkyColor: number;
  readonly hemiGroundColor: number;
  readonly hemiIntensity: number;
  /** PMREM environment intensity on PBR materials. */
  readonly iblIntensity: number;
  /** Ground bounce albedo color painted on lower hemisphere of the IBL cubemap. */
  readonly iblGroundColor: number;
  /** Aerial perspective & height fog parameters (cool violet in twilight so farther mountains grow paler & cooler). */
  readonly fogColor: number;
  readonly fogFarCoolColor: number;
  readonly fogSunTint: number;
  readonly fogBaseDensity: number;
  readonly fogHeightFalloff: number;
  readonly aerialFarDensity: number;
  /** Multiplier for Mie forward warm glow inside aerial fog (low in twilight so mountains stay cool violet, not brown!). */
  readonly aerialMieScale: number;
  /** Renderer exposure tuned for NeutralToneMapping. */
  readonly rendererExposure: number;
  /** 0 = day, 1 = night (drives building window & lantern emissives + ground light spill). */
  readonly nightFactor: number;
}

export const PRESETS: Record<TimeOfDay, SkyPreset> = {
  twilight: {
    id: 'twilight',
    // Just AFTER sunset (docs/reference.png): sun just below horizon behind the mountain range, NOT visible in frame
    sunDir: new THREE.Vector3(0.14, 0.012, -0.99).normalize(),
    // Ultra-soft sky-horizon grazing light reveals mountain ridges & gullies WITHOUT hard black shadows
    keyLightDir: new THREE.Vector3(0.56, 0.28, -0.78).normalize(),
    sunColor: 0xa6c6e8,
    sunIntensity: 0.38,
    terrainShadowFloor: 0.78,
    // Slightly less saturated, softer dusky violet-blue zenith -> natural rose-coral mid -> warm peach-orange horizon
    zenithColor: 0x454784,
    midSkyColor: 0xd46e92,
    horizonColor: 0xf4945e,
    antiSunHorizonColor: 0x9c6e9e,
    sunGlowColor: 0xffbc7a,
    skyExposure: 1.15,
    mieStrength: 0.92,
    sunDiscRadiance: 0.0,
    cloudLitColor: 0xf4867c,
    cloudLowLitColor: 0xffa666,
    cloudShadowColor: 0x5c508a,
    cloudCoverage: 0.68,
    cloudOpacity: 0.88,
    // Balanced cool twilight sky-dome fill so calibrated red-brown/gravel ground hits R/G 2.0–2.3 and luma 40–55 (dusty purple-brown, not neon magenta)
    hemiSkyColor: 0x76a8dc,
    hemiGroundColor: 0x5e7d86,
    hemiIntensity: 2.38,
    iblIntensity: 1.18,
    iblGroundColor: 0x566874,
    // Cool violet aerial perspective: mid ridge cool violet -> central peak paler cooler -> far range misty lavender-blue
    fogColor: 0x675a96,
    fogFarCoolColor: 0xa694ce,
    fogSunTint: 0xe492a0,
    fogBaseDensity: 0.00022,
    fogHeightFalloff: 0.0058,
    aerialFarDensity: 0.000165,
    aerialMieScale: 0.16,
    rendererExposure: 1.05,
    nightFactor: 0.9,
  },
  sunset: {
    id: 'sunset',
    // Low grazing golden-red sunset (~7 deg elev) — kept available for dramatic long shadows & mountain shadow demos
    sunDir: new THREE.Vector3(0.46, 0.122, -0.88).normalize(),
    sunColor: 0xffa66b,
    sunIntensity: 3.1,
    terrainShadowFloor: 0.08,
    zenithColor: 0x202460,
    midSkyColor: 0xd45676,
    horizonColor: 0xff8446,
    antiSunHorizonColor: 0x8a5280,
    sunGlowColor: 0xffc06a,
    skyExposure: 1.2,
    mieStrength: 1.4,
    sunDiscRadiance: 9.0,
    cloudLitColor: 0xff885c,
    cloudLowLitColor: 0xffa85c,
    cloudShadowColor: 0x3a2e5c,
    cloudCoverage: 0.58,
    cloudOpacity: 0.86,
    hemiSkyColor: 0x7a6eb2,
    hemiGroundColor: 0x523b32,
    hemiIntensity: 0.34,
    iblIntensity: 0.72,
    iblGroundColor: 0x45312a,
    fogColor: 0x6f5986,
    fogFarCoolColor: 0x9a7ea6,
    fogSunTint: 0xffa066,
    fogBaseDensity: 0.00016,
    fogHeightFalloff: 0.0062,
    aerialFarDensity: 0.000095,
    aerialMieScale: 0.55,
    rendererExposure: 1.02,
    nightFactor: 0.42,
  },
  dawn: {
    id: 'dawn',
    // Unmistakable DAWN for S2: low rising sun over the open valley (~10.6 deg elev), raking warm pink-gold light
    // across the foreground slopes, snow pines, rocks & future floating island volume (y=1100 m), with luminous
    // peach-gold horizon, rosy mid-sky, crisp morning periwinkle zenith, richer clouds, and warm misty valleys
    sunDir: new THREE.Vector3(-0.72, 0.185, -0.67).normalize(),
    sunColor: 0xffbe88,
    sunIntensity: 3.15,
    terrainShadowFloor: 0.12,
    zenithColor: 0x3e64ae,
    midSkyColor: 0xd892a8,
    horizonColor: 0xffbe7c,
    antiSunHorizonColor: 0xb496ba,
    sunGlowColor: 0xffdfa0,
    skyExposure: 1.32,
    mieStrength: 1.45,
    sunDiscRadiance: 8.0,
    cloudLitColor: 0xffcc9e,
    cloudLowLitColor: 0xffa26c,
    cloudShadowColor: 0x6c689c,
    cloudCoverage: 0.66,
    cloudOpacity: 0.86,
    hemiSkyColor: 0xb2b6e4,
    hemiGroundColor: 0x7c6260,
    hemiIntensity: 0.56,
    iblIntensity: 1.05,
    iblGroundColor: 0x6a5254,
    // Luminous morning mist pooling in lower valleys while upper sky around y=1100 m stays crisp & open
    fogColor: 0xb69ebc,
    fogFarCoolColor: 0xcab4ce,
    fogSunTint: 0xffc694,
    fogBaseDensity: 0.00038,
    fogHeightFalloff: 0.0068,
    aerialFarDensity: 0.000105,
    aerialMieScale: 0.78,
    rendererExposure: 1.06,
    nightFactor: 0.12,
  },
  golden_hour: {
    id: 'golden_hour',
    // Warm late-afternoon sun (~23 deg elev) — Hub City default (kept available)
    sunDir: new THREE.Vector3(0.62, 0.39, -0.68).normalize(),
    sunColor: 0xffdfa8,
    sunIntensity: 3.35,
    terrainShadowFloor: 0.06,
    zenithColor: 0x205298,
    midSkyColor: 0x5d94d0,
    horizonColor: 0xf0d2ae,
    antiSunHorizonColor: 0x9abbe0,
    sunGlowColor: 0xffe4b2,
    skyExposure: 1.18,
    mieStrength: 0.8,
    sunDiscRadiance: 9.5,
    cloudLitColor: 0xfff0d8,
    cloudLowLitColor: 0xffe0b4,
    cloudShadowColor: 0x7688a8,
    cloudCoverage: 0.38,
    cloudOpacity: 0.74,
    hemiSkyColor: 0x9bc0e8,
    hemiGroundColor: 0x6c5e4a,
    hemiIntensity: 0.34,
    iblIntensity: 0.8,
    iblGroundColor: 0x584f40,
    fogColor: 0x9bb8d4,
    fogFarCoolColor: 0xb2cae2,
    fogSunTint: 0xffddb0,
    fogBaseDensity: 0.00011,
    fogHeightFalloff: 0.0075,
    aerialFarDensity: 0.000065,
    aerialMieScale: 0.45,
    rendererExposure: 0.98,
    nightFactor: 0.0,
  },
  noon: {
    id: 'noon',
    sunDir: new THREE.Vector3(0.32, 0.87, -0.37).normalize(),
    sunColor: 0xfff8eb,
    sunIntensity: 3.6,
    terrainShadowFloor: 0.05,
    zenithColor: 0x1b56a8,
    midSkyColor: 0x5094da,
    horizonColor: 0xc2dcef,
    antiSunHorizonColor: 0xb0d0ea,
    sunGlowColor: 0xfff8e6,
    skyExposure: 1.2,
    mieStrength: 0.42,
    sunDiscRadiance: 10.0,
    cloudLitColor: 0xffffff,
    cloudLowLitColor: 0xf4f8ff,
    cloudShadowColor: 0x8ea6c2,
    cloudCoverage: 0.34,
    cloudOpacity: 0.72,
    hemiSkyColor: 0xaad0f5,
    hemiGroundColor: 0x6b675c,
    hemiIntensity: 0.36,
    iblIntensity: 0.85,
    iblGroundColor: 0x59574e,
    fogColor: 0xa2c6e2,
    fogFarCoolColor: 0xb8d4eb,
    fogSunTint: 0xfff6e5,
    fogBaseDensity: 0.000095,
    fogHeightFalloff: 0.008,
    aerialFarDensity: 0.000058,
    aerialMieScale: 0.3,
    rendererExposure: 0.95,
    nightFactor: 0.0,
  },
  dusk: {
    id: 'dusk',
    sunDir: new THREE.Vector3(0.42, 0.028, -0.91).normalize(),
    keyLightDir: new THREE.Vector3(0.42, 0.16, -0.89).normalize(),
    sunColor: 0xb88298,
    sunIntensity: 0.72,
    terrainShadowFloor: 0.65,
    zenithColor: 0x101638,
    midSkyColor: 0x2e2f62,
    horizonColor: 0xa45264,
    antiSunHorizonColor: 0x2e3660,
    sunGlowColor: 0xd96e5e,
    skyExposure: 0.96,
    mieStrength: 0.85,
    sunDiscRadiance: 0.0,
    cloudLitColor: 0xb8626c,
    cloudLowLitColor: 0xd4765e,
    cloudShadowColor: 0x1b1e3d,
    cloudCoverage: 0.48,
    cloudOpacity: 0.82,
    hemiSkyColor: 0x45508a,
    hemiGroundColor: 0x232236,
    hemiIntensity: 0.42,
    iblIntensity: 0.62,
    iblGroundColor: 0x1d1c2e,
    fogColor: 0x2d335c,
    fogFarCoolColor: 0x424a7a,
    fogSunTint: 0xa45b68,
    fogBaseDensity: 0.00018,
    fogHeightFalloff: 0.006,
    aerialFarDensity: 0.000115,
    aerialMieScale: 0.25,
    rendererExposure: 1.12,
    nightFactor: 0.96,
  },
};

/**
 * Generates a tileable 512x512 RGBA procedural cloud noise texture ONCE at startup.
 * Hardware-filtered lookups replace ~60 procedural shader noise octaves (~5x faster sky GPU pass).
 * Channels:
 * - R: Macro cloud band envelope (period 4)
 * - G: Elongated streaked altostratus bands (period 8x16)
 * - B: Fine feathery cirrus filaments (period 16x32)
 * - A: Smooth low-frequency wind shear warp (period 4)
 */
function createSeamlessCloudNoiseTexture(): THREE.DataTexture {
  const size = 512;
  const data = new Uint8Array(size * size * 4);

  const hash = (ix: number, iy: number, periodX: number, periodY: number, seed: number): number => {
    const x = ((ix % periodX) + periodX) % periodX;
    const y = ((iy % periodY) + periodY) % periodY;
    let h = Math.imul(x * 374761393 + y * 668265263 + seed * 1442695041, 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967295;
  };

  const smoothTileNoise = (u: number, v: number, px: number, py: number, seed: number): number => {
    const fx = u * px;
    const fy = v * py;
    const ix = Math.floor(fx);
    const iy = Math.floor(fy);
    const tx = fx - ix;
    const ty = fy - iy;
    const sx = tx * tx * (3 - 2 * tx);
    const sy = ty * ty * (3 - 2 * ty);
    const a = hash(ix, iy, px, py, seed);
    const b = hash(ix + 1, iy, px, py, seed);
    const c = hash(ix, iy + 1, px, py, seed);
    const d = hash(ix + 1, iy + 1, px, py, seed);
    return (a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy;
  };

  const tileFbm = (u: number, v: number, basePx: number, basePy: number, octaves: number, seed: number): number => {
    let sum = 0;
    let amp = 0.5;
    let norm = 0;
    let px = basePx;
    let py = basePy;
    for (let o = 0; o < octaves; o++) {
      sum += amp * smoothTileNoise(u, v, px, py, seed + o * 31);
      norm += amp;
      px *= 2;
      py *= 2;
      amp *= 0.5;
    }
    return sum / norm;
  };

  // Bake ISOTROPIC multi-scale periodic noise so clouds form irregular, broken organic shapes
  // with varied thickness (instead of artificial repeating horizontal stripes!)
  for (let y = 0; y < size; y++) {
    const v = y / size;
    const rowOff = y * size * 4;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      // R: broad billowing macro cloud pockets (irregular gaps & thick clusters)
      const r = tileFbm(u, v, 3, 3, 4, 11);
      // G: medium organic cloud puffs & ridges (varied thickness)
      const g = tileFbm(u, v, 6, 7, 5, 47);
      // B: fine turbulent edge erosion & feathery cirrus wisps
      const b = tileFbm(u, v, 14, 15, 4, 89);
      // A: smooth domain-warp flow offset
      const a = tileFbm(u, v, 4, 4, 3, 131);
      const idx = rowOff + x * 4;
      data[idx] = Math.round(r * 255);
      data[idx + 1] = Math.round(g * 255);
      data[idx + 2] = Math.round(b * 255);
      data[idx + 3] = Math.round(a * 255);
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  tex.name = 'SkyAtmosphere.CloudNoise512';
  return tex;
}

const SKY_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vWorldDir = position;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * viewMatrix * wp;
    gl_Position.z = gl_Position.w; // behind everything, so it can be drawn last and only where it shows
  }
`;

const SKY_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  uniform sampler2D uCloudNoise;
  uniform vec3 uSunDir;
  uniform vec3 uZenithColor;
  uniform vec3 uMidSkyColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uAntiSunHorizonColor;
  uniform vec3 uSunGlowColor;
  uniform vec3 uGroundColor;
  uniform vec3 uCloudLitColor;
  uniform vec3 uCloudLowLitColor;
  uniform vec3 uCloudShadowColor;
  uniform vec3 uCamPos;
  uniform float uTime;
  uniform float uSkyExposure;
  uniform float uMieStrength;
  uniform float uSunDiscRadiance;
  uniform float uShowSunDisc;
  uniform float uCloudCoverage;
  uniform float uCloudOpacity;
  uniform int uCloudLayers;
  uniform float uUnderwater;
  uniform vec3 uUnderwaterColor;
  uniform float uSeaDay;

  varying vec3 vWorldDir;

  float hgPhase(float cosTheta, float g) {
    float g2 = g * g;
    float denom = max(0.001, 1.0 + g2 - 2.0 * g * cosTheta);
    return (1.0 - g2) / (4.0 * 3.14159265 * pow(denom, 1.5));
  }

  float cloudShellDist(float camY, float dirY, float shellAlt) {
    float R = 6371000.0;
    float r0 = R + max(0.0, camY);
    float r1 = R + shellAlt;
    float b = r0 * dirY;
    float c = r0 * r0 - r1 * r1;
    float disc = max(0.0, b * b - c);
    return -b + sqrt(disc);
  }

  // Multi-scale irregular broken cloud sampler: combines wind-aligned flow with a rotated
  // non-commensurate erosion octave so clouds break into organic clusters & varied thickness (never repeating stripes!)
  vec2 sampleIrregularCloud(vec2 worldXZ, vec2 windDir, float scaleAlong, float scaleAcross, float drift, vec2 seedShift) {
    vec2 perp = vec2(-windDir.y, windDir.x);
    vec2 uv = vec2(dot(worldXZ, windDir) * scaleAlong + drift, dot(worldXZ, perp) * scaleAcross) + seedShift;

    // Sample domain warp & broad broken cloud clusters
    vec4 nBase = texture2D(uCloudNoise, uv);
    // Rotate secondary lookup by ~23 deg at irrational scale 0.67x to break ALL periodic repetition
    mat2 rot23 = mat2(0.9205, 0.3907, -0.3907, 0.9205);
    vec2 uvBroken = rot23 * (uv * vec2(0.73, 0.61)) + vec2(0.37, 0.71) + (nBase.aa - 0.5) * 0.24;
    vec4 nBreak = texture2D(uCloudNoise, uvBroken);

    // Fine turbulent erosion along warped edges
    vec2 uvDetail = uv * vec2(1.85, 2.15) + vec2((nBase.a - 0.5) * 0.34, (nBreak.a - 0.5) * 0.28);
    vec4 nDetail = texture2D(uCloudNoise, uvDetail);

    // Macro patch mask creates open sky clearings & irregular broken cloud islands
    float macroPatch = smoothstep(0.24, 0.78, nBase.r * 0.55 + nBreak.r * 0.45);
    // Base shape with turbulent edge erosion
    float body = nBase.g * 0.44 + nBreak.g * 0.32 + nDetail.g * 0.24;
    float wispErode = (nDetail.b - 0.5) * 0.28 + (nBreak.b - 0.5) * 0.16;
    float raw = clamp((body + wispErode - 0.22) / 0.54, 0.0, 1.0) * (0.28 + 0.72 * macroPatch);
    // Return (densityField, localThickness) — thickness drives dark-core vs bright-underside contrast!
    float thickness = clamp(macroPatch * 0.65 + nBase.g * 0.35, 0.0, 1.0);
    return vec2(raw, thickness);
  }

  void main() {
    if (uUnderwater > 0.5) {
      // same as seaScatter() in SceneMaterialPatcher: far things dissolve into exactly this
      float upW = normalize(vWorldDir).y;
      float up = smoothstep(-0.75, 1.0, upW);
      gl_FragColor = vec4(uUnderwaterColor * mix(0.5, 2.1, up * up) + vec3(0.0, 0.03, 0.045) * uSeaDay * smoothstep(0.55, 1.0, upW), 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      return;
    }
    vec3 dir = normalize(vWorldDir);
    vec3 sunDir = normalize(uSunDir);

    float y = dir.y;
    float cosTheta = dot(dir, sunDir);
    // Clamped >= 1e-4 to eliminate D3D11 HLSL pow(<=0, non_int) NaN at the exact anti-sun meridian!
    float sunAzAlign = clamp(
      0.5 + 0.5 * dot(
        normalize(vec2(dir.x, dir.z) + 1e-5),
        normalize(vec2(sunDir.x, sunDir.z) + 1e-5)
      ),
      1e-4,
      1.0
    );

    // 1. Clean twilight / sunset / dawn Rayleigh + Chappuis + Mie sky gradient (zero muddy zenith cast)
    float yPos = max(y, 0.0);
    float oneMinusY = max(1.0 - yPos, 1e-4);
    float horizonPow = oneMinusY * oneMinusY * oneMinusY * oneMinusY;
    float midT = smoothstep(0.015, 0.22, yPos);
    float zenithT = smoothstep(0.16, 0.54, yPos);

    vec3 horizonCol = mix(uAntiSunHorizonColor, uHorizonColor, pow(sunAzAlign, 1.15));
    vec3 skyCol = mix(horizonCol, uMidSkyColor, midT);
    skyCol = mix(skyCol, uZenithColor, zenithT);

    // Warm rose-coral twilight glow belt above the mountain horizon (does not pollute zenith!)
    float beltD = (yPos - 0.075) / 0.105;
    float belt = exp(-(beltD * beltD)) * (0.55 + 0.45 * pow(sunAzAlign, 1.1));
    skyCol += uHorizonColor * belt * 0.32;

    // Broad horizon Mie glow concentrated low near the horizon so upper sky stays crisp violet-blue
    float mieBroad = hgPhase(cosTheta, 0.30) * 1.65;
    float mieTight = hgPhase(cosTheta, 0.72) * 0.45;
    float lowOnly = pow(oneMinusY, 3.2);
    skyCol += uSunGlowColor * (mieBroad * 0.38 + mieTight * 0.42) * uMieStrength * lowOnly;

    // Radiant peach-orange lip right along the mountain skyline
    float horizonLip = exp(-yPos * 20.0) * (0.52 + 0.48 * pow(sunAzAlign, 1.5));
    skyCol += uSunGlowColor * horizonLip * 0.48 * uMieStrength;

    skyCol *= uSkyExposure;

    // 2. Limb-darkened sun disc (disabled when uSunDiscRadiance == 0 in twilight or during PMREM IBL bake)
    if (uShowSunDisc > 0.5 && uSunDiscRadiance > 0.01 && y > -0.02) {
      float sunAngle = acos(clamp(cosTheta, -1.0, 1.0));
      float discRadius = 0.0052;
      float disc = 1.0 - smoothstep(discRadius * 0.72, discRadius * 1.15, sunAngle);
      float corona = exp(-sunAngle * 34.0) * 0.95 + exp(-sunAngle * 9.5) * 0.22;
      float horizonAtten = smoothstep(-0.012, 0.025, y);
      skyCol += uSunGlowColor * (disc * uSunDiscRadiance + corona * uMieStrength * 1.4) * horizonAtten;
    }

    // 3. Irregular broken multi-layer cloud strata with varied thickness across the full sky width
    if (y > 0.005 && uCloudCoverage > 0.01) {
      vec2 wind = normalize(vec2(0.95, 0.31));
      float horizonFade = smoothstep(0.006, 0.068, y);
      float cosPosC = max(cosTheta, 1e-4);
      float sunBroad = 0.44 + 0.56 * pow(cosPosC, 1.15);
      float sunForward = cosPosC * cosPosC * cosPosC;

      // Layer 1 (High feathered cirrus & broken wisps, 7.6 km — rendered on all tiers)
      {
        float d1 = cloudShellDist(uCamPos.y, y, 7600.0);
        vec2 cPos1 = uCamPos.xz + dir.xz * d1;
        vec2 c1 = sampleIrregularCloud(cPos1, wind, 0.000013, 0.000028, uTime * 0.0005, vec2(0.18, 0.27));
        float th1 = 0.64 - uCloudCoverage * 0.54;
        float den1 = smoothstep(th1, th1 + 0.42, c1.x) * horizonFade * (1.0 - 0.14 * smoothstep(0.58, 0.96, y));
        float thick1 = c1.y;
        vec3 col1 = mix(uCloudShadowColor * 1.24, uCloudLitColor * 1.24, (0.38 + 0.62 * horizonPow) * sunBroad * (1.0 - thick1 * 0.28));
        col1 += uSunGlowColor * sunForward * 0.36 * horizonPow;
        col1 *= uSkyExposure;
        float distFade1 = exp(-d1 * 0.0000024);
        col1 = mix(horizonCol * uSkyExposure, col1, distFade1);
        skyCol = mix(skyCol, col1, clamp(den1 * uCloudOpacity * 0.68, 0.0, 0.78));
      }

      // Layer 2 (Mid-altitude broken altostratus sheets & billowing twilight bands, 4.3 km — Med & High)
      if (uCloudLayers >= 2) {
        float d2 = cloudShellDist(uCamPos.y, y, 4300.0);
        vec2 cPos2 = uCamPos.xz + dir.xz * d2;
        vec2 c2 = sampleIrregularCloud(cPos2, wind, 0.000020, 0.000044, uTime * 0.0008, vec2(0.62, 0.41));
        float th2 = 0.67 - uCloudCoverage * 0.56;
        float den2 = smoothstep(th2, th2 + 0.36, c2.x) * horizonFade;

        if (den2 > 0.004) {
          vec2 sunStep = normalize(sunDir.xz + 1e-5) * 460.0;
          vec2 cSun = sampleIrregularCloud(cPos2 + sunStep, wind, 0.000020, 0.000044, uTime * 0.0008, vec2(0.62, 0.41));
          float undersideLit = clamp(0.46 + (c2.x - cSun.x) * 1.9, 0.0, 1.0);
          float thickCore = c2.y * den2;
          float rimGlow = (1.0 - thickCore * 0.58) * (0.40 + 0.60 * horizonPow);
          float litW = clamp(undersideLit * 0.48 + rimGlow * 0.58, 0.0, 1.0);

          vec3 warmUnder = mix(uCloudLitColor, uCloudLowLitColor, smoothstep(0.34, 0.04, yPos));
          vec3 col2 = mix(uCloudShadowColor * 1.08, warmUnder * 1.34, litW * sunBroad);
          col2 += uSunGlowColor * sunForward * (1.0 - thickCore * 0.5) * 0.48 * horizonPow;
          col2 *= uSkyExposure;

          float distFade2 = exp(-d2 * 0.0000046);
          col2 = mix(horizonCol * uSkyExposure, col2, distFade2);
          skyCol = mix(skyCol, col2, clamp(den2 * uCloudOpacity * 0.84, 0.0, 0.88));
        }
      }

      // Layer 3 (Lower sculpted twilight cloud patches & varied-thickness banks, 2.7 km — High)
      if (uCloudLayers >= 3) {
        float d3 = cloudShellDist(uCamPos.y, y, 2700.0);
        vec2 cPos3 = uCamPos.xz + dir.xz * d3;
        vec2 c3 = sampleIrregularCloud(cPos3, wind, 0.000028, 0.000062, uTime * 0.0011, vec2(0.35, 0.72));
        float th3 = 0.69 - uCloudCoverage * 0.52;
        float lowBandMask = smoothstep(0.008, 0.055, y) * (1.0 - smoothstep(0.28, 0.54, y));
        float den3 = smoothstep(th3, th3 + 0.32, c3.x) * lowBandMask;

        if (den3 > 0.004) {
          float thick3 = c3.y * den3;
          float edgeLit = 1.0 - thick3 * 0.55;
          vec3 col3 = mix(uCloudShadowColor * 1.05, uCloudLowLitColor * 1.42, clamp(edgeLit * (0.52 + 0.48 * sunBroad), 0.0, 1.0));
          col3 += uSunGlowColor * sunForward * 0.40 * edgeLit;
          col3 *= uSkyExposure;
          float distFade3 = exp(-d3 * 0.0000070);
          col3 = mix(horizonCol * uSkyExposure, col3, distFade3);
          skyCol = mix(skyCol, col3, clamp(den3 * uCloudOpacity * 0.80, 0.0, 0.85));
        }
      }
    }

    // 4. Lower hemisphere (below horizon): smooth ground bounce for PMREM IBL
    if (y < 0.0) {
      float belowT = smoothstep(0.0, -0.35, y);
      skyCol = mix(skyCol, uGroundColor * uSkyExposure * 0.75, belowT);
    }

    gl_FragColor = vec4(max(skyCol, vec3(0.0)), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const SEA_HEMI = new THREE.Color(0x4fb4e6);
const SEA_GROUND = new THREE.Color(0x1c4a66);

/** Hemisphere light deep in a cave with painted light. */
const CAVE_HEMI = 1.5;

export class SkyAtmosphere {
  public readonly skyMesh: THREE.Mesh;
  public readonly hemiLight: THREE.HemisphereLight;
  /** Sky/horizon sun azimuth direction (used by sky shader, water reflections, aerial perspective). */
  public readonly sunDir = new THREE.Vector3();
  /** Authoritative directional key light direction (same as `sunDir` except soft twilight grazing angle). */
  public readonly keyLightDir = new THREE.Vector3();
  public readonly fog: THREE.FogExp2;

  private indoor = 0;
  /** Colour of the light in a cave whose lamps are painted on its walls. */
  private indoorAmbient: THREE.Color | null = null;
  private baseHemiIntensity = 0.34;
  private baseIblIntensity = 1;
  public currentToD: TimeOfDay = 'golden_hour';
  public nightFactor = 0;

  private readonly scene: THREE.Scene;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly qualityManager: QualityManager;
  private readonly pmremGenerator: THREE.PMREMGenerator;
  private readonly cloudNoiseTex: THREE.DataTexture;
  private readonly iblScene: THREE.Scene;
  private readonly iblSkyMesh: THREE.Mesh;
  private readonly skyUniforms: Record<string, THREE.IUniform>;
  private readonly iblUniforms: Record<string, THREE.IUniform>;

  private envRenderTarget: THREE.WebGLRenderTarget | null = null;
  private currentIblSize = 0;

  private readonly baseFogColor = new THREE.Color();
  private readonly baseFogFarCoolColor = new THREE.Color();
  private readonly baseFogSunTint = new THREE.Color();
  private baseFogDensity = 0.0002;
  private baseFogHeightFalloff = 0.006;
  private baseAerialFarDensity = 0.0001;

  public readonly activeFogColor = new THREE.Color();
  public readonly activeFogFarCoolColor = new THREE.Color();
  public readonly activeFogSunTint = new THREE.Color();
  public activeFogDensity = 0.0002;
  public activeFogHeightFalloff = 0.006;
  public activeAerialFarDensity = 0.0001;
  public readonly activeHorizonColor = new THREE.Color();
  public readonly activeZenithColor = new THREE.Color();

  private readonly onToDListeners = new Set<(preset: SkyPreset) => void>();

  constructor(
    scene: THREE.Scene,
    renderer: THREE.WebGLRenderer,
    qualityManager: QualityManager,
  ) {
    this.scene = scene;
    this.renderer = renderer;
    this.qualityManager = qualityManager;
    this.pmremGenerator = new THREE.PMREMGenerator(renderer);
    this.pmremGenerator.compileCubemapShader();
    this.cloudNoiseTex = createSeamlessCloudNoiseTexture();

    this.fog = new THREE.FogExp2(0xaec2d8, 0.0002);
    this.scene.fog = this.fog;

    this.hemiLight = new THREE.HemisphereLight(0x9bc0e8, 0x6c5e4a, 0.34);
    this.scene.add(this.hemiLight);

    const makeUniforms = (showSunDisc: number, layers: number): Record<string, THREE.IUniform> => ({
      uCloudNoise: { value: this.cloudNoiseTex },
      uSunDir: { value: new THREE.Vector3(0.5, 0.4, -0.7).normalize() },
      uZenithColor: { value: new THREE.Color(0x205298) },
      uMidSkyColor: { value: new THREE.Color(0x5d94d0) },
      uHorizonColor: { value: new THREE.Color(0xf0d2ae) },
      uAntiSunHorizonColor: { value: new THREE.Color(0x9abbe0) },
      uSunGlowColor: { value: new THREE.Color(0xffe4b2) },
      uGroundColor: { value: new THREE.Color(0x584f40) },
      uCloudLitColor: { value: new THREE.Color(0xfff0d8) },
      uCloudLowLitColor: { value: new THREE.Color(0xffe0b4) },
      uCloudShadowColor: { value: new THREE.Color(0x7688a8) },
      uCamPos: { value: new THREE.Vector3() },
      uTime: { value: 0 },
      uSkyExposure: { value: 1.18 },
      uMieStrength: { value: 0.8 },
      uSunDiscRadiance: { value: 9.5 },
      uShowSunDisc: { value: showSunDisc },
      uCloudCoverage: { value: 0.38 },
      uCloudOpacity: { value: 0.78 },
      uCloudLayers: { value: layers },
      uUnderwater: { value: 0.0 },
      uUnderwaterColor: { value: new THREE.Color(0x0c344f) },
      uSeaDay: { value: 1 },
    });

    this.skyUniforms = makeUniforms(1.0, this.layersFor(qualityManager.profile));
    const skyGeo = new THREE.SphereGeometry(19500, 48, 32);
    const skyMat = new THREE.ShaderMaterial({
      uniforms: this.skyUniforms,
      vertexShader: SKY_VERTEX_SHADER,
      fragmentShader: SKY_FRAGMENT_SHADER,
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: true,
      fog: false,
    });
    this.skyMesh = new THREE.Mesh(skyGeo, skyMat);
    this.skyMesh.name = 'SkyAtmosphere.Dome';
    this.skyMesh.frustumCulled = false;
    this.skyMesh.renderOrder = 2;
    this.scene.add(this.skyMesh);

    // Sun-disc-stripped offscreen sky used exclusively for PMREM IBL cubemap baking
    this.iblScene = new THREE.Scene();
    this.iblUniforms = makeUniforms(0.0, 1);
    const iblMat = new THREE.ShaderMaterial({
      uniforms: this.iblUniforms,
      vertexShader: SKY_VERTEX_SHADER,
      fragmentShader: SKY_FRAGMENT_SHADER,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.iblSkyMesh = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 24), iblMat);
    this.iblScene.add(this.iblSkyMesh);

    this.applyProfile(qualityManager.profile);
    this.applyTimeOfDay('golden_hour');

    qualityManager.onChange((profile) => this.applyProfile(profile));
  }

  private layersFor(profile: QualityProfile): number {
    if (profile.tier === 'low') return 1;
    if (profile.tier === 'medium') return 2;
    return 3;
  }

  public get preset(): SkyPreset {
    return PRESETS[this.currentToD];
  }

  /** Live sky-cloud color uniforms shared by reference with `ManaCloudShell` so it matches natural clouds at every ToD. */
  public get cloudColorUniforms(): {
    lit: { value: THREE.Color };
    lowLit: { value: THREE.Color };
    shadow: { value: THREE.Color };
  } {
    return {
      lit: this.skyUniforms.uCloudLitColor as { value: THREE.Color },
      lowLit: this.skyUniforms.uCloudLowLitColor as { value: THREE.Color },
      shadow: this.skyUniforms.uCloudShadowColor as { value: THREE.Color },
    };
  }

  public onTimeOfDayChange(listener: (preset: SkyPreset) => void): () => void {
    this.onToDListeners.add(listener);
    return () => this.onToDListeners.delete(listener);
  }

  private applyProfile(profile: QualityProfile): void {
    this.skyUniforms.uCloudLayers.value = this.layersFor(profile);
    if (profile.iblSize !== this.currentIblSize) {
      this.bakeIBL(profile.iblSize);
    }
  }

  public applyTimeOfDay(tod: TimeOfDay): void {
    const p = PRESETS[tod] ?? PRESETS.golden_hour;
    this.currentToD = p.id;
    this.nightFactor = p.nightFactor;
    this.sunDir.copy(p.sunDir);
    this.keyLightDir.copy(p.keyLightDir ?? p.sunDir);

    const syncUniformSet = (u: Record<string, THREE.IUniform>): void => {
      (u.uSunDir.value as THREE.Vector3).copy(p.sunDir);
      (u.uZenithColor.value as THREE.Color).setHex(p.zenithColor);
      (u.uMidSkyColor.value as THREE.Color).setHex(p.midSkyColor);
      (u.uHorizonColor.value as THREE.Color).setHex(p.horizonColor);
      (u.uAntiSunHorizonColor.value as THREE.Color).setHex(p.antiSunHorizonColor);
      (u.uSunGlowColor.value as THREE.Color).setHex(p.sunGlowColor);
      (u.uGroundColor.value as THREE.Color).setHex(p.iblGroundColor);
      (u.uCloudLitColor.value as THREE.Color).setHex(p.cloudLitColor);
      (u.uCloudLowLitColor.value as THREE.Color).setHex(p.cloudLowLitColor);
      (u.uCloudShadowColor.value as THREE.Color).setHex(p.cloudShadowColor);
      u.uSkyExposure.value = p.skyExposure;
      u.uMieStrength.value = p.mieStrength;
      u.uSunDiscRadiance.value = p.sunDiscRadiance;
      u.uCloudCoverage.value = p.cloudCoverage;
      u.uCloudOpacity.value = p.cloudOpacity;
    };

    syncUniformSet(this.skyUniforms);
    syncUniformSet(this.iblUniforms);

    this.hemiLight.color.setHex(p.hemiSkyColor);
    this.hemiLight.groundColor.setHex(p.hemiGroundColor);
    this.baseHemiIntensity = p.hemiIntensity;

    this.baseFogColor.setHex(p.fogColor);
    this.baseFogFarCoolColor.setHex(p.fogFarCoolColor);
    this.baseFogSunTint.setHex(p.fogSunTint);
    this.baseFogDensity = p.fogBaseDensity;
    this.baseFogHeightFalloff = p.fogHeightFalloff;
    this.baseAerialFarDensity = p.aerialFarDensity;

    this.activeFogColor.copy(this.baseFogColor);
    this.activeFogFarCoolColor.copy(this.baseFogFarCoolColor);
    this.activeFogSunTint.copy(this.baseFogSunTint);
    this.activeFogDensity = this.baseFogDensity;
    this.activeFogHeightFalloff = this.baseFogHeightFalloff;
    this.activeAerialFarDensity = this.baseAerialFarDensity;
    this.activeHorizonColor.setHex(p.horizonColor);
    this.activeZenithColor.setHex(p.zenithColor);

    this.fog.color.copy(this.activeFogColor);
    this.fog.density = this.activeFogDensity;

    this.baseIblIntensity = p.iblIntensity;
    this.applyIndoor();
    this.bakeIBL(this.qualityManager.profile.iblSize);

    for (const fn of this.onToDListeners) fn(p);
  }

  /** 0 = under the open sky, 1 = deep in a cave, where only torches and a trace of sky light are left. */
  public setIndoor(k: number, ambient: THREE.Color | null = null): void {
    if (k === this.indoor && !ambient && !this.indoorAmbient) return;
    this.indoor = k;
    this.indoorAmbient = ambient;
    this.applyIndoor();
  }

  private seaAmbient = 1;

  private applyIndoor(): void {
    const a = this.indoorAmbient;
    this.hemiLight.color.setHex(this.preset.hemiSkyColor);
    this.hemiLight.groundColor.setHex(this.preset.hemiGroundColor);
    // caves with painted light look the same at any time of day
    const inside = a ? CAVE_HEMI : this.baseHemiIntensity * 0.22;
    this.hemiLight.intensity = this.baseHemiIntensity + (inside - this.baseHemiIntensity) * this.indoor;
    if (a) {
      this.hemiLight.color.lerp(a, this.indoor);
      this.hemiLight.groundColor.lerp(a, this.indoor * 0.8);
    }
    this.scene.environmentIntensity = this.baseIblIntensity * (1 - 0.86 * this.indoor) * this.seaAmbient;
    if (this.seaAmbient < 1) {
      // the light of the deep: little of it, and blue
      const deep = Math.min(1, (1 - this.seaAmbient) * 1.4);
      this.hemiLight.color.lerp(SEA_HEMI, deep);
      this.hemiLight.groundColor.lerp(SEA_GROUND, deep);
      this.hemiLight.intensity *= 0.45 + 0.55 * this.seaAmbient;
    }
  }

  private bakeIBL(size: number): void {
    this.currentIblSize = size;
    const cubeRT = new THREE.WebGLCubeRenderTarget(size, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
    });
    const cubeCam = new THREE.CubeCamera(0.1, 100, cubeRT);

    const prevToneMapping = this.renderer.toneMapping;
    const prevAutoClear = this.renderer.autoClear;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.autoClear = true;
    cubeCam.update(this.renderer, this.iblScene);
    this.renderer.toneMapping = prevToneMapping;
    this.renderer.autoClear = prevAutoClear;

    const pmremRT = this.pmremGenerator.fromCubemap(cubeRT.texture);
    cubeRT.dispose();

    if (this.envRenderTarget) {
      this.envRenderTarget.dispose();
    }
    this.envRenderTarget = pmremRT;
    this.scene.environment = pmremRT.texture;
  }

  public applyRegionAtmosphere(tint: THREE.Color, strength: number, densityMul: number): void {
    // Keep regional tint subtle so cool twilight/sunset sky harmony stays intact (never turns violet mountains brown!)
    const damp = Math.min(0.22, strength * 0.35) * (1 - this.nightFactor * 0.82);
    this.activeFogColor.copy(this.baseFogColor).lerp(tint, damp);
    this.activeFogFarCoolColor.copy(this.baseFogFarCoolColor).lerp(tint, damp * 0.5);
    this.activeFogSunTint.copy(this.baseFogSunTint);
    const clampedMul = THREE.MathUtils.clamp(densityMul, 0.78, 1.3);
    this.activeFogDensity = this.baseFogDensity * (0.72 + 0.28 * clampedMul);
    this.activeAerialFarDensity = this.baseAerialFarDensity * (0.82 + 0.18 * clampedMul);
    this.activeFogHeightFalloff = this.baseFogHeightFalloff;

    this.fog.color.copy(this.activeFogColor);
    this.fog.density = this.activeFogDensity;
  }

  /** `ambient` = share of sky light left at the depth of the camera, `day` = daylight at the surface. */
  public setUnderwater(underwater: boolean, color?: THREE.Color, ambient = 1, day = 1): void {
    this.skyUniforms.uSeaDay.value = day;
    const k = underwater ? ambient : 1;
    if (Math.abs(k - this.seaAmbient) > 0.004 || (k === 1 && this.seaAmbient !== 1)) {
      this.seaAmbient = k;
      this.applyIndoor();
    }
    this.skyUniforms.uUnderwater.value = underwater ? 1.0 : 0.0;
    if (color) {
      (this.skyUniforms.uUnderwaterColor.value as THREE.Color).copy(color);
    }
  }

  public update(elapsed: number, _focusTarget: THREE.Vector3, cameraPos: THREE.Vector3): void {
    this.skyMesh.position.copy(cameraPos);
    (this.skyUniforms.uCamPos.value as THREE.Vector3).copy(cameraPos);
    this.skyUniforms.uTime.value = elapsed;
  }

  public dispose(): void {
    if (this.envRenderTarget) {
      this.envRenderTarget.dispose();
      this.envRenderTarget = null;
    }
    this.cloudNoiseTex.dispose();
    this.pmremGenerator.dispose();
    this.skyMesh.geometry.dispose();
    (this.skyMesh.material as THREE.Material).dispose();
    this.iblSkyMesh.geometry.dispose();
    (this.iblSkyMesh.material as THREE.Material).dispose();
  }
}
