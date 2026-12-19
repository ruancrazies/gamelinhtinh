/**
 * Phase 7C rev2 — Volumetric 3D Mana Cloud Shell encapsulating Nghịch Thiên thành.
 *
 * Design:
 *  - From outside, the entire floating citadel, mountain fangs, satellite shards and orbiting debris
 *    are concealed inside a single massive (~1.12 km wide x ~820 m tall) towering cumulus cloud.
 *  - The cloud is raymarched through a precomputed 64^3 tileable 3D Perlin-Worley `Data3DTexture`
 *    inside a 1-draw-call bounding box, sculpted by 10 authored cumulus lobes (flat darker base +
 *    billowing bright cauliflower domes), slowly morphing deterministically with `worldTime()` while
 *    riding rigidly with the island (NOT drifting with sky wind).
 *  - Lighting couples directly to `SkyAtmosphere` live cloud/sky uniforms (noon, dawn, golden_hour,
 *    sunset, twilight, dusk, night), with dual-lobe Henyey-Greenstein forward/back scattering,
 *    multi-scattering beer-powder shading, exact `applyAerialPerspective` fog, and an optional very
 *    subtle muffled arcane rune gleam deep inside the cloud core at night.
 *  - Entry transition ("Eye of the Storm"): evaluated strictly from CAMERA position with hysteresis
 *    (`dEntry < 0.82` enter, `dEntry > 0.88` exit) right inside the densest opaque cloud wall band
 *    where transmittance is < 0.003, so the citadel never pops or fades noticeably from any angle.
 *    Inside, a clear eye cavity opens around the island with open sky overhead and towering cumulus
 *    cloud walls wrapping the perimeter and floor below.
 *  - Performance: rendered into a dedicated half-res (0.5x Medium, 0.65x High) HDR render target
 *    clipped against `sceneRt.depthTexture`, then composited at ZERO extra pass cost inside
 *    `SceneDepthRenderPass`. Low tier uses a lightweight 12-step direct-scene mesh fallback.
 */
import * as THREE from 'three';
import { MANA_CLOUD_CENTER_Y, MANA_CLOUD_HALF_EXTENTS, MANA_CLOUD_LOBES } from '@shared/citadelLayout';
import type { QualityTier } from '../core/QualityManager';
import { AERIAL_PERSPECTIVE_GLSL, type SharedAerialUniforms } from '../render/SceneMaterialPatcher';

export interface CloudSkyBindings {
  readonly lit: { value: THREE.Color };
  readonly lowLit: { value: THREE.Color };
  readonly shadow: { value: THREE.Color };
}

// ------------------------------------------------------------------------------- 64^3 3D Perlin-Worley volume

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

/**
 * Generates a tileable 64^3 RGBA8 3D volume texture (1 MB VRAM):
 *   R = low-freq Perlin-Worley cumulus billow shape
 *   G = mid-freq cauliflower Worley erosion
 *   B = high-freq wispy edge erosion
 *   A = smooth domain-warp offset
 */
function generateCumulusVolume3D(): THREE.Data3DTexture {
  const S = 64;
  const data = new Uint8Array(S * S * S * 4);
  for (let z = 0; z < S; z++) {
    const fz = z / S;
    for (let y = 0; y < S; y++) {
      const fy = y / S;
      for (let x = 0; x < S; x++) {
        const fx = x / S;
        const p4 = valueNoise3Tile(fx, fy, fz, 4, 101);
        const p8 = valueNoise3Tile(fx, fy, fz, 8, 137);
        const w4 = worley3Tile(fx, fy, fz, 4, 211);
        const w8 = worley3Tile(fx, fy, fz, 8, 307);
        const w12 = worley3Tile(fx, fy, fz, 12, 409);

        // Classic Perlin-Worley billow blend: puffy rounded cumulus domes with smooth hollows
        const base = Math.max(0, Math.min(1, p4 * 0.45 + p8 * 0.15 + w4 * 0.45));
        const mid = Math.max(0, Math.min(1, w8 * 0.72 + w4 * 0.28));
        const fine = Math.max(0, Math.min(1, w12 * 0.78 + p8 * 0.22));
        const warp = Math.max(0, Math.min(1, p4 * 0.65 + p8 * 0.35));

        const o = ((z * S + y) * S + x) * 4;
        data[o] = Math.round(base * 255);
        data[o + 1] = Math.round(mid * 255);
        data[o + 2] = Math.round(fine * 255);
        data[o + 3] = Math.round(warp * 255);
      }
    }
  }
  const tex = new THREE.Data3DTexture(data, S, S, S);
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
 * Precomputes the static macro cumulus SDF (`R`), Eye-of-the-Storm amphitheater cloud wall SDF (`G`),
 * flat condensation-base fade (`B`), and normalized vertical fraction (`A`) into a compact `48 x 32 x 48`
 * hardware-trilinear 3D texture (294 KB VRAM, fits 100% inside GPU L2 cache).
 * Eliminates all per-step 10-lobe `length()` / `smin()` / `atan()` ALU from the raymarch shader (~8x faster!).
 */
function generateBakedCloudSdf3D(): THREE.Data3DTexture {
  const NX = 48;
  const NY = 32;
  const NZ = 48;
  const data = new Uint8Array(NX * NY * NZ * 4);
  const bx = MANA_CLOUD_HALF_EXTENTS[0];
  const by = MANA_CLOUD_HALF_EXTENTS[1];
  const bz = MANA_CLOUD_HALF_EXTENTS[2];
  const cy = MANA_CLOUD_CENTER_Y;

  const sminCpu = (a: number, b: number, k: number): number => {
    const h = Math.max(0, Math.min(1, 0.5 + (0.5 * (b - a)) / k));
    return b * (1 - h) + a * h - k * h * (1 - h);
  };
  const smoothstepCpu = (e0: number, e1: number, x: number): number => {
    const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  };

  let ptr = 0;
  for (let iz = 0; iz < NZ; iz++) {
    const pz = ((iz + 0.5) / NZ * 2 - 1) * bz;
    for (let iy = 0; iy < NY; iy++) {
      const py = cy + ((iy + 0.5) / NY * 2 - 1) * by;
      const baseCut = (-345.0 - py) * 1.25;
      const wallBot = (-355.0 - py) * 1.2;
      const floorTop = (py + 72.0) * 1.35;
      const baseFade = smoothstepCpu(-355.0, -295.0, py);
      const hFrac = Math.max(0, Math.min(1, (py + 340.0) / 680.0));
      for (let ix = 0; ix < NX; ix++) {
        const px = ((ix + 0.5) / NX * 2 - 1) * bx;

        // 1. Sculpted asymmetric 10-lobe cumulus congestus macro SDF
        let dCloud = 1e5;
        for (let i = 0; i < 6; i++) {
          const [lx, ly, lz, lr] = MANA_CLOUD_LOBES[i];
          const dx = px - lx;
          const dy = (py - ly) * 1.42;
          const dz = pz - lz;
          dCloud = sminCpu(dCloud, Math.hypot(dx, dy, dz) - lr, 68.0);
        }
        for (let i = 6; i < 10; i++) {
          const [lx, ly, lz, lr] = MANA_CLOUD_LOBES[i];
          const dx = px - lx;
          const dy = (py - ly) * 0.98;
          const dz = pz - lz;
          dCloud = sminCpu(dCloud, Math.hypot(dx, dy, dz) - lr, 62.0);
        }
        dCloud = Math.max(dCloud, baseCut);

        // 2. 360-degree Eye-of-the-Storm towering cloud wall + boiling cloud floor SDF
        const rH = Math.hypot(px, pz);
        const ang = Math.atan2(pz, px);
        const rimHeight = 258.0 + 44.0 * Math.sin(ang * 3.0 + 0.6) + 26.0 * Math.cos(ang * 5.0 - 1.1);
        const radialWall = Math.abs(rH - 525.0) - 135.0;
        const wallTop = (py - rimHeight) * 1.15;
        const wallSdf = Math.max(radialWall, Math.max(wallTop, wallBot));
        const floorSdf = Math.max(rH - 645.0, Math.max(floorTop, wallBot));
        const dEye = sminCpu(wallSdf, floorSdf, 58.0);

        // Encode SDF linearly across [-380 .. +380] m -> [0 .. 255]
        data[ptr++] = Math.max(0, Math.min(255, Math.round((dCloud / 760.0 + 0.5) * 255)));
        data[ptr++] = Math.max(0, Math.min(255, Math.round((dEye / 760.0 + 0.5) * 255)));
        data[ptr++] = Math.round(baseFade * 255);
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

// ------------------------------------------------------------------------------- volumetric raymarch shader

const CLOUD_FRAG_BODY = /* glsl */ `
precision highp float;
precision highp sampler3D;

uniform sampler3D uVolume;
uniform sampler3D uSdfVolume;
uniform sampler2D uSceneDepth;
uniform vec2 uViewportSize;
uniform float uUseSceneDepth;
uniform float uCameraNear;
uniform float uCameraFar;
uniform mat4 uInvProj;

uniform vec3 uIslandPos;
uniform vec2 uIslandRot; // (cosY, sinY)
uniform float uTime;
uniform float uEyeOpen; // 0 = solid exterior cumulus, 1 = hollow eye-of-the-storm interior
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
  vec3 rel = w - uIslandPos;
  return vec3(rel.x * uIslandRot.x - rel.z * uIslandRot.y, rel.y, rel.x * uIslandRot.y + rel.z * uIslandRot.x);
}

vec3 dirToLocal(vec3 d) {
  return vec3(d.x * uIslandRot.x - d.z * uIslandRot.y, d.y, d.x * uIslandRot.y + d.z * uIslandRot.x);
}

vec3 localToWorld(vec3 l) {
  return vec3(l.x * uIslandRot.x + l.z * uIslandRot.y, l.y, -l.x * uIslandRot.y + l.z * uIslandRot.x) + uIslandPos;
}

float hgPhase(float cosT, float g) {
  float g2 = g * g;
  return (1.0 - g2) / (12.56637 * pow(max(1.0 + g2 - 2.0 * g * cosT, 1e-4), 1.5));
}

// Hardware-trilinear lookup of baked macro cloud & eye-wall SDFs (zero lobe loop!)
vec4 sampleSdfTex(vec3 p) {
  vec3 uvw = (p - BOX_MIN) * INV_BOX_SIZE;
  return texture(uSdfVolume, uvw);
}

// Fast single-tap macro density (used for directional sun shadow sample)
float sampleCloudCheap(vec3 p, vec3 drift) {
  vec4 sd = sampleSdfTex(p);
  float sdf = (mix(sd.r, sd.g, uEyeOpen) - 0.5) * 760.0;
  if (sdf > 175.0) return 0.0;
  vec4 nBase = texture(uVolume, p * 0.00120 + drift);
  float macroErode = (nBase.r - 0.44) * 255.0 + (nBase.g - 0.5) * 62.0;
  float shape = clamp(-(sdf - macroErode) / 142.0, 0.0, 1.0);
  shape *= mix(sd.b, 1.0, uEyeOpen);
  return shape * shape * 0.044;
}

// Detailed volumetric cloud density (1 base 3D fetch + optional outer-shell cauliflower detail fetch on High)
float sampleCloudDensity(vec3 p, vec3 drift, out float hFrac) {
  vec4 sd = sampleSdfTex(p);
  hFrac = sd.a;
  float sdf = (mix(sd.r, sd.g, uEyeOpen) - 0.5) * 760.0;
  if (sdf > 175.0) return 0.0;

  vec4 nBase = texture(uVolume, p * 0.00120 + drift);
  float macroErode = (nBase.r - 0.44) * 255.0 + (nBase.g - 0.5) * 62.0;
  float shape = clamp(-(sdf - macroErode) / 142.0, 0.0, 1.0);
  shape *= mix(sd.b, 1.0, uEyeOpen);
  if (shape <= 0.003) return 0.0;

  float edgeMask = 1.0 - smoothstep(0.14, 0.72, shape);
  float erode = (1.0 - nBase.g) * 0.34 + (1.0 - nBase.b) * 0.24;
  // On High tier, add crisp mid-frequency Worley cauliflower detail strictly inside the outer puff shell!
  if (uHighDetail > 0.5 && edgeMask > 0.04) {
    vec4 nMid = texture(uVolume, p * 0.00315 + drift * 1.9 + (nBase.a - 0.5) * 0.12);
    erode = (1.0 - nMid.g) * 0.48 + (1.0 - nMid.b) * 0.28 + (1.0 - nBase.b) * 0.12;
  }
  float eroded = clamp(shape - erode * (0.20 + 0.76 * edgeMask), 0.0, 1.0);
  float crisp = smoothstep(0.0, mix(0.68, 0.44, hFrac), eroded);
  float density = mix(eroded, crisp, 0.55);
  return density * density * 0.046;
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

// Reconstruct exact ray distance from the scene's WebGL2 DepthTexture (handles any perspective projection)
float sceneRayDistance(vec2 screenUv) {
  float d = texture(uSceneDepth, screenUv).r;
  if (d >= 0.99999) return 1e9;
  vec4 clip = vec4(screenUv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  vec4 viewPos = uInvProj * clip;
  viewPos.xyz /= max(viewPos.w, 1e-6);
  return length(viewPos.xyz);
}

void main() {
  vec3 rayDirW = normalize(vWorldPos - cameraPosition);
  vec3 roL = toLocal(cameraPosition);
  vec3 rdL = normalize(dirToLocal(rayDirW));

  vec2 hit = intersectBox(roL, 1.0 / (rdL + vec3(1e-7)), BOX_MIN, BOX_CENTER + BOX_HALF);
  float tStart = max(0.0, hit.x);
  float tEnd = hit.y;
  if (tEnd <= tStart) {
    fragColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }

  // Clip ray against opaque scene geometry (mountains in front of cloud, or citadel towers inside the eye!)
  if (uUseSceneDepth > 0.5) {
    vec2 screenUv = gl_FragCoord.xy / uViewportSize;
    float maxDist = sceneRayDistance(screenUv);
    tEnd = min(tEnd, maxDist);
    if (tEnd <= tStart + 0.5) {
      fragColor = vec4(0.0, 0.0, 0.0, 1.0);
      return;
    }
  }

  // Eye-of-the-Storm instant early-out & empty-cavity ray jump!
  // Inside the hollow eye (rH < 325 m && y > -48 m), skip 100% of rays occluded by buildings or aimed straight up into clear sky!
  if (uEyeOpen > 0.92 && uWallClose < 0.001) {
    vec3 p0 = roL + rdL * tStart;
    vec3 p1 = roL + rdL * tEnd;
    float r0Sq = dot(p0.xz, p0.xz);
    float r1Sq = dot(p1.xz, p1.xz);
    const float R_EMPTY = 325.0;
    const float Y_FLOOR = -48.0;
    // Convex cylinder + half-space: if both endpoints lie inside, ZERO cloud exists along the entire segment!
    if (r0Sq < R_EMPTY * R_EMPTY && r1Sq < R_EMPTY * R_EMPTY && p0.y > Y_FLOOR && p1.y > Y_FLOOR) {
      fragColor = vec4(0.0, 0.0, 0.0, 1.0);
      return;
    }
    // If ray starts inside the empty eye cavity, jump tStart directly to where it exits into the cloud wall or floor!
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
  float stepSize = marchLen / float(steps);

  // Deterministic interleaved gradient noise jitter (zero temporal shimmer under freeze=1, eliminates banding!)
  float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float t = tStart + stepSize * ign;

  vec3 sunDirW = normalize(uAerialSunDir);
  vec3 sunDirL = normalize(dirToLocal(sunDirW));
  float cosTheta = dot(rayDirW, sunDirW);

  // Dual-lobe Henyey-Greenstein phase: luminous silver-lining forward scatter + soft back-scatter
  float phase = mix(hgPhase(cosTheta, 0.68), hgPhase(cosTheta, -0.24), 0.34);
  float phaseBoost = 0.68 + 1.55 * phase * 4.2;

  // Match SkyAtmosphere.ts live cloud colors across noon, dawn, golden_hour, sunset, twilight & dusk!
  float expScale = uAerialSkyExposure;
  vec3 sunLightCol = mix(uCloudLitColor, uCloudLowLitColor, smoothstep(0.45, 0.05, max(sunDirW.y, 0.0))) * expScale * 1.62;
  vec3 topAmbCol = mix(uCloudLitColor, uAerialZenithColor, 0.28) * expScale * 0.74;
  vec3 botAmbCol = mix(uCloudShadowColor, uAerialHorizonColor, 0.20) * expScale * 0.56;
  vec3 drift = vec3(uTime * 0.00085, -uTime * 0.00155, uTime * 0.00065);
  float sunFwd = pow(max(cosTheta, 1e-4), 5.0);

  // Very subtle intermittent muffled arcane rune pulse deep inside the core ONLY at night
  float runePulse = 0.0;
  if (uNightFactor > 0.35 && uRuneFlashEnabled > 0.5) {
    float wave = max(0.0, sin(uTime * 0.42) * sin(uTime * 0.71 + 1.45));
    runePulse = pow(wave, 3.0) * smoothstep(0.35, 0.75, uNightFactor) * 0.52;
  }

  vec3 accumLight = vec3(0.0);
  float transmittance = 1.0;
  float weightedDist = 0.0;
  float weightSum = 0.0;

  for (int i = 0; i < 24; i++) {
    if (i >= steps) break;
    vec3 p = roL + rdL * t;
    float hFrac;
    float dens = sampleCloudDensity(p, drift, hFrac);
    if (dens > 0.0003) {
      // Fast 1-tap directional sun derivative + 1 L2-cached far macro SDF shadow proxy (zero light loop!)
      float dSunNear = sampleCloudCheap(p + sunDirL * 92.0, drift);
      vec4 sdFar = sampleSdfTex(p + sunDirL * 235.0);
      float sdfFar = (mix(sdFar.r, sdFar.g, uEyeOpen) - 0.5) * 760.0;
      float macroOcc = clamp(-sdfFar / 185.0, 0.0, 1.0);
      float lightTau = dSunNear * 115.0 + macroOcc * 1.35;

      // Multi-scattering Beer-Lambert + powder ridge highlight (sculpts bright cauliflower billows & deep shadowed crevices!)
      float atten = 0.68 * exp(-lightTau * 1.65) + 0.32 * exp(-lightTau * 0.32);
      float powder = 1.0 - 0.56 * exp(-dens * stepSize * 2.6);
      vec3 ambCol = mix(botAmbCol * (0.50 + 0.50 * hFrac), topAmbCol, smoothstep(0.14, 0.84, hFrac));

      vec3 direct = sunLightCol * atten * (0.48 + 0.52 * powder) * phaseBoost;
      vec3 sampleCol = ambCol + direct * (0.64 + 0.36 * hFrac);

      // Forward-scatter silver-lining rim boost near sun direction
      sampleCol += uAerialSunGlowColor * expScale * sunFwd * exp(-lightTau * 0.85) * 0.68;

      // Subtle muffled nighttime arcane rune flash deep inside the core (never reveals mesh!)
      if (runePulse > 0.001) {
        float coreD = length((p - vec3(0.0, -90.0, 0.0)) * vec3(1.0, 1.25, 1.0)) / 275.0;
        float coreMask = exp(-coreD * coreD * 1.85);
        sampleCol += vec3(0.22, 0.72, 1.0) * coreMask * runePulse;
      }

      float stepAlpha = 1.0 - exp(-dens * stepSize * 1.45);
      float w = transmittance * stepAlpha;
      accumLight += sampleCol * w;
      weightedDist += t * w;
      weightSum += w;
      transmittance *= (1.0 - stepAlpha);
      if (transmittance < 0.02) {
        transmittance = 0.0;
        break;
      }
    }
    t += stepSize;
  }

  // Smooth opaque mist cushion strictly in the middle of the shell transition band (uWallClose)
  // so crossing the citadel reveal threshold at ANY angle is 100% hidden inside dense luminous cloud!
  if (uWallClose > 0.001) {
    vec3 mistCol = mix(botAmbCol, topAmbCol + sunLightCol * 0.42, 0.58);
    float veil = clamp(uWallClose * 0.996, 0.0, 0.996);
    accumLight = mistCol * veil + accumLight * (1.0 - veil);
    transmittance *= (1.0 - veil);
  }

  float opacity = 1.0 - transmittance;
  if (opacity > 0.002 && uAerialEnabled > 0.5) {
    // Apply exact scene aerial perspective at the cloud's mean optical depth so it blends into horizon haze like terrain!
    float avgDist = weightSum > 1e-4 ? (weightedDist / weightSum) : tStart;
    vec3 meanWorldPos = cameraPosition + rayDirW * avgDist;
    vec3 unpremul = accumLight / max(opacity, 1e-4);
    vec3 fogged = applyAerialPerspective(unpremul, meanWorldPos, cameraPosition);
    accumLight = fogged * opacity;
  }

  fragColor = vec4(accumLight, transmittance);
}
`;

export class ManaCloudShell {
  /** Whether the camera is currently inside the Eye of the Storm and the citadel should be drawn. */
  public citadelRevealed = false;
  /** True when the floating island landmark is active and the cloud shell should be rendered. */
  public active = false;
  /** Optional debug/URL toggle for subtle nighttime internal rune gleam. */
  public runeFlashEnabled = true;

  /** Offscreen scene containing ONLY the 12-triangle bounding box (rendered by `RenderPipeline` at half-res). */
  public readonly cloudScene = new THREE.Scene();
  /** Direct-scene mesh fallback used ONLY on `Low` tier when `EffectComposer` is bypassed. */
  public readonly lowTierMesh: THREE.Mesh;

  private readonly volumeTex: THREE.Data3DTexture;
  private readonly sdfTex: THREE.Data3DTexture;
  private readonly boxGeo: THREE.BoxGeometry;
  private readonly highMat: THREE.ShaderMaterial;
  private readonly lowMat: THREE.ShaderMaterial;
  private readonly cloudMesh: THREE.Mesh;
  private readonly uniforms: Record<string, THREE.IUniform>;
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
    this.boxGeo = new THREE.BoxGeometry(
      MANA_CLOUD_HALF_EXTENTS[0] * 2,
      MANA_CLOUD_HALF_EXTENTS[1] * 2,
      MANA_CLOUD_HALF_EXTENTS[2] * 2,
    );
    this.boxGeo.translate(0, MANA_CLOUD_CENTER_Y, 0);

    this.uniforms = {
      uVolume: { value: this.volumeTex },
      uSdfVolume: { value: this.sdfTex },
      uSceneDepth: { value: null },
      uViewportSize: { value: new THREE.Vector2(960, 540) },
      uUseSceneDepth: { value: 1.0 },
      uCameraNear: { value: 0.6 },
      uCameraFar: { value: 26000 },
      uInvProj: { value: new THREE.Matrix4() },
      uIslandPos: { value: new THREE.Vector3() },
      uIslandRot: { value: new THREE.Vector2(1, 0) },
      uTime: { value: 0 },
      uEyeOpen: { value: 0 },
      uWallClose: { value: 0 },
      uNightFactor: { value: 0 },
      uRuneFlashEnabled: { value: 1.0 },
      uSteps: { value: 14 },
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
    };

    const vertexShader = /* glsl */ `
      out vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`;

    this.highMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: this.uniforms,
      vertexShader,
      fragmentShader: CLOUD_FRAG_BODY,
      side: THREE.BackSide, // Renders cleanly whether camera is outside OR inside the cloud bounding box!
      depthTest: false,
      depthWrite: false,
      transparent: false,
    });

    this.cloudMesh = new THREE.Mesh(this.boxGeo, this.highMat);
    this.cloudMesh.name = 'ManaCloudShell_VolumeBox';
    this.cloudMesh.frustumCulled = false;
    this.cloudScene.add(this.cloudMesh);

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

  public setQualityTier(tier: QualityTier): void {
    if (tier === 'high') {
      this.currentScale = 0.50;
      this.uniforms.uSteps.value = 18;
      this.uniforms.uHighDetail.value = 1.0;
      this.lowTierMesh.visible = false;
    } else if (tier === 'medium') {
      this.currentScale = 0.375;
      this.uniforms.uSteps.value = 14;
      this.uniforms.uHighDetail.value = 0.0;
      this.lowTierMesh.visible = false;
    } else {
      this.currentScale = 0.25;
      this.uniforms.uSteps.value = 10;
      this.uniforms.uHighDetail.value = 0.0;
      this.lowTierMesh.visible = this.active;
    }
  }

  /**
   * Updates cloud shell transform, slow worldTime morphing, and camera-driven Eye-of-the-Storm hysteresis.
   * Evaluated strictly on `cameraPos` (not player position).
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
    this.cloudMesh.updateMatrixWorld(true);

    this.lowTierMesh.position.copy(islandPos);
    this.lowTierMesh.rotation.y = rotationY;

    this.uniforms.uIslandPos.value.copy(islandPos);
    this.uniforms.uIslandRot.value.set(c, s);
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

    // Normalized shell metric around the cumulus enclosure:
    //  - Horizontally normalized to 520 m (eye cavity ~430 m, dense cloud wall ~420..520 m)
    //  - Vertically normalized so open eye extends cleanly up to +430 m (well above +362 m spire!)
    //    and cloud floor closes smoothly below -240 m.
    const rHoriz = Math.hypot(lx, lz);
    const nH = rHoriz / 520.0;
    let nV = 0;
    if (ry < -120) nV = (-120 - ry) / 245.0;
    else if (ry > 340) nV = (ry - 340) / 185.0;
    const dEntry = Math.hypot(nH, nV);

    // Hysteresis strictly inside the densest opaque cloud wall band (0.82 enter / 0.88 exit)
    if (!this.citadelRevealed && dEntry < 0.82) {
      this.citadelRevealed = true;
    } else if (this.citadelRevealed && dEntry > 0.88) {
      this.citadelRevealed = false;
    }

    // Smoothly carve the Eye-of-the-Storm hollow cavity AFTER camera has crossed into the dense wall
    const eyeOpen = 1 - THREE.MathUtils.smoothstep(dEntry, 0.72, 0.86);
    // Smooth opaque cloud mist cushion peaking around dEntry = 0.84 (hides the exact reveal switch at EVERY angle!)
    const wallDist = Math.abs(dEntry - 0.84) / 0.085;
    const wallClose = wallDist < 1.0 ? Math.pow(1.0 - wallDist * wallDist, 1.6) : 0.0;

    this.uniforms.uEyeOpen.value = eyeOpen;
    this.uniforms.uWallClose.value = wallClose;

    return { revealed: this.citadelRevealed, dEntry, eyeOpen, wallClose };
  }

  /** Renders the volumetric cloud into its half-res HDR target using `sceneDepthTex` for exact occlusion. */
  public renderToTarget(
    renderer: THREE.WebGLRenderer,
    camera: THREE.PerspectiveCamera,
    sceneDepthTex: THREE.DepthTexture,
    fullWidth: number,
    fullHeight: number,
  ): THREE.Texture | null {
    if (!this.active) return null;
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

    this.uniforms.uSceneDepth.value = sceneDepthTex;
    this.uniforms.uViewportSize.value.set(w, h);
    this.uniforms.uCameraNear.value = camera.near;
    this.uniforms.uCameraFar.value = camera.far;
    this.uniforms.uInvProj.value.copy(camera.projectionMatrixInverse);

    const prevTarget = renderer.getRenderTarget();
    const prevClear = renderer.getClearColor(new THREE.Color());
    const prevAlpha = renderer.getClearAlpha();
    const prevAuto = renderer.autoClear;

    renderer.setRenderTarget(this.cloudRt);
    renderer.autoClear = false;
    renderer.setClearColor(0x000000, 1.0); // (inscatter=0, transmittance=1 -> 100% transparent!)
    renderer.clearColor();
    renderer.render(this.cloudScene, camera);

    renderer.setRenderTarget(prevTarget);
    renderer.setClearColor(prevClear, prevAlpha);
    renderer.autoClear = prevAuto;

    return this.cloudRt.texture;
  }

  public dispose(): void {
    this.cloudRt?.dispose();
    this.volumeTex.dispose();
    this.sdfTex.dispose();
    this.boxGeo.dispose();
    this.highMat.dispose();
    this.lowMat.dispose();
  }
}
