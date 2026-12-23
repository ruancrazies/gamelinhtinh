/**
 * Phase 7C — Procedural PBR Trim Sheet & Sky-Bounce Material Enhancer for Nghịch Thiên thành.
 *
 * Generates a 1024x1024 4-band PBR trim sheet purely in code (zero external downloads; credited in CREDITS.md):
 *  - Band 0 [v 0.00..0.25]: Carved ivory-white Gothic limestone ashlar masonry & walkable flagstones
 *  - Band 1 [v 0.25..0.50]: Stratified warm grey-brown geological rock bedding & cliff fissures
 *  - Band 2 [v 0.50..0.75]: Overlapping beveled Gothic blue-slate roof shingles
 *  - Band 3 [v 0.75..1.00]: Hammered sacred gold filigree (left) + riveted aged bronze-iron (right)
 * Plus a 512x512 glowing arcane Nghịch Thiên rune-glyph texture shared by masonry rune bands & floating rings.
 *
 * Applied to every loaded LOD mesh of `nghich_thien_citadel` BEFORE `SceneMaterialPatcher` so CSM shadows,
 * sky-coupled aerial perspective and sky rim light compose cleanly on top. Uses island-local triplanar
 * sampling (completely invariant to island translation/rotation & KHR_mesh_quantization node transforms)
 * and injects sky-horizon upward bounce lighting so the rocky underside is never pitch-black from below.
 */
import * as THREE from 'three';
import type { SharedAerialUniforms } from '../render/SceneMaterialPatcher';

export interface CitadelMaterialSystem {
  readonly uniforms: {
    uCitTime: { value: number };
    uCitIslandPos: { value: THREE.Vector3 };
    uCitIslandRot: { value: THREE.Vector2 }; // (cosY, sinY)
    uCitTrimAlbedo: { value: THREE.DataTexture };
    uCitTrimNormal: { value: THREE.DataTexture };
    uCitTrimOrm: { value: THREE.DataTexture };
    uCitRuneTex: { value: THREE.DataTexture };
    uCitHorizonColor: { value: THREE.Color };
    uCitZenithColor: { value: THREE.Color };
    uCitSunGlowColor: { value: THREE.Color };
    uCitSkyExposure: { value: number };
  };
  readonly trimAlbedo: THREE.DataTexture;
  readonly trimNormal: THREE.DataTexture;
  readonly trimOrm: THREE.DataTexture;
  readonly runeTex: THREE.DataTexture;
  readonly rockDebrisMaterial: THREE.MeshStandardMaterial;
  readonly chainStoneMaterial: THREE.MeshStandardMaterial;
  readonly chainMetalMaterial: THREE.MeshStandardMaterial;
  enhanceCitadelObject(root: THREE.Object3D): void;
  update(timeSeconds: number, pos: THREE.Vector3, rotationY: number): void;
  dispose(): void;
}

// ------------------------------------------------------------------------------- deterministic 2D noise

function hash2(ix: number, iy: number, seed: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

/** Tileable value noise with period `(px, py)`. */
function tileNoise(x: number, y: number, px: number, py: number, seed: number): number {
  const gx = ((x % px) + px) % px;
  const gy = ((y % py) + py) % py;
  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const x1 = (x0 + 1) % px;
  const y1 = (y0 + 1) % py;
  const fx = gx - x0;
  const fy = gy - y0;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(x0, y0, seed);
  const b = hash2(x1, y0, seed);
  const c = hash2(x0, y1, seed);
  const d = hash2(x1, y1, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function tileFbm(u: number, v: number, freqX: number, freqY: number, seed: number, oct = 3): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let fx = freqX;
  let fy = freqY;
  for (let o = 0; o < oct; o++) {
    sum += tileNoise(u * fx, v * fy, fx, fy, seed + o * 31) * amp;
    norm += amp;
    amp *= 0.5;
    fx *= 2;
    fy *= 2;
  }
  return sum / norm;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

// ------------------------------------------------------------------------------- procedural PBR trim sheet

function generateTrimSheetTextures(): {
  albedo: THREE.DataTexture;
  normal: THREE.DataTexture;
  orm: THREE.DataTexture;
} {
  const W = 1024;
  const H = 1024;
  const BAND_H = 256;
  const albedoData = new Uint8Array(W * H * 4);
  const ormData = new Uint8Array(W * H * 4);
  const heightBuf = new Float32Array(W * H);

  for (let y = 0; y < H; y++) {
    const band = Math.floor(y / BAND_H); // 0=limestone, 1=rock, 2=slate, 3=gold/metal
    const bv = (y - band * BAND_H) / BAND_H; // 0..1 within band
    for (let x = 0; x < W; x++) {
      const u = x / W;
      const idx = y * W + x;
      let r = 0.85;
      let g = 0.85;
      let b = 0.85;
      let h = 0.5;
      let ao = 1.0;
      let rough = 0.72;
      let metal = 0.0;

      if (band === 0) {
        // BAND 0: Carved Ivory Gothic Limestone Ashlar Courses + Decorative Cornice Strip at top/bottom
        const rows = 8;
        const cols = 8;
        const ry = bv * rows;
        const rowIdx = Math.floor(ry);
        const rowF = ry - rowIdx;
        const stagger = (rowIdx & 1) * 0.5;
        const cx = (u * cols + stagger) % cols;
        const colIdx = Math.floor(cx);
        const colF = cx - colIdx;

        // Horizontal & vertical mortar grooves (smooth chamfered edges)
        const mh = Math.min(rowF, 1 - rowF);
        const mv = Math.min(colF, 1 - colF);
        const mortarH = clamp01((mh - 0.028) / 0.045);
        const mortarV = clamp01((mv - 0.022) / 0.038);
        const mortar = Math.min(mortarH, mortarV);

        const blockSeed = hash2(colIdx, rowIdx, 101);
        const fine = tileFbm(u, bv, 32, 8, 109, 3);
        const grain = tileFbm(u, bv, 64, 16, 131, 2);
        // Subtle architectural moulding band in row 0
        const frieze = rowIdx === 0 ? 0.08 * Math.sin(u * Math.PI * 32) * Math.sin(rowF * Math.PI) : 0;

        const tone = 0.90 + (blockSeed - 0.5) * 0.09 + (fine - 0.5) * 0.08 + (grain - 0.5) * 0.04;
        const mDark = 0.74 + 0.26 * mortar;
        r = clamp01(tone * mDark * 1.01);
        g = clamp01(tone * mDark * 0.99);
        b = clamp01(tone * mDark * 0.95);
        h = clamp01(0.22 + 0.62 * mortar + (fine - 0.5) * 0.14 + frieze);
        ao = 0.62 + 0.38 * mortar;
        rough = clamp01(0.68 + (1 - mortar) * 0.22 + (grain - 0.5) * 0.12);
        metal = 0.02;
      } else if (band === 1) {
        // BAND 1: Warm Grey-Brown Stratified Geological Cliff Rock + Cracks & Bedding Planes
        const warp = (tileFbm(u, bv, 4, 4, 211, 3) - 0.5) * 0.18;
        const strataPhase = (bv + warp) * Math.PI * 16;
        const strata = Math.sin(strataPhase) * 0.55 + Math.sin(strataPhase * 2.3 + 1.2) * 0.28;
        const ridge = 1 - Math.abs(tileFbm(u, bv, 16, 8, 229, 3) * 2 - 1);
        const crag = tileFbm(u, bv, 32, 16, 251, 3);
        // Vertical geological cleavage fissures
        const crackNoise = Math.abs(tileNoise(u * 12 + warp * 4, bv * 6, 12, 6, 277) * 2 - 1);
        const fissure = clamp01((crackNoise - 0.07) / 0.12);

        const lum = 0.66 + 0.18 * strata + (ridge - 0.5) * 0.20 + (crag - 0.5) * 0.12;
        const fDark = 0.52 + 0.48 * fissure;
        // Distinct warm umber-grey rock strata (alternating warm sandstone & dark slate-umber)
        const warmShift = strata * 0.07;
        r = clamp01(lum * fDark * (1.06 + warmShift));
        g = clamp01(lum * fDark * (0.96 + warmShift * 0.35));
        b = clamp01(lum * fDark * (0.86 - warmShift * 0.4));
        h = clamp01(0.18 + 0.42 * (strata * 0.5 + 0.5) + 0.28 * ridge * fissure + (crag - 0.5) * 0.12);
        ao = clamp01(0.50 + 0.32 * fissure + 0.18 * (strata * 0.5 + 0.5));
        rough = clamp01(0.84 + (1 - fissure) * 0.14 + (crag - 0.5) * 0.10);
        metal = 0.03;
      } else if (band === 2) {
        // BAND 2: Overlapping Beveled Gothic Slate Roof Shingles
        const rows = 12;
        const cols = 16;
        const ry = bv * rows;
        const rowIdx = Math.floor(ry);
        const rowF = ry - rowIdx;
        const cx = (u * cols + (rowIdx & 1) * 0.5) % cols;
        const colIdx = Math.floor(cx);
        const colF = cx - colIdx;

        const bevelV = clamp01((Math.min(colF, 1 - colF) - 0.03) / 0.06);
        const stepH = clamp01((rowF - 0.04) / 0.08);
        const shingleSeed = hash2(colIdx, rowIdx, 311);
        const grain = tileFbm(u, bv, 32, 16, 337, 2);

        const tone = 0.78 + (shingleSeed - 0.5) * 0.16 + rowF * 0.14 + (grain - 0.5) * 0.08;
        const edge = 0.65 + 0.35 * Math.min(bevelV, stepH);
        r = clamp01(tone * edge * 0.90);
        g = clamp01(tone * edge * 0.96);
        b = clamp01(tone * edge * 1.08);
        h = clamp01(0.20 + (0.25 + 0.50 * rowF) * bevelV * stepH + (grain - 0.5) * 0.06);
        ao = clamp01(0.58 + 0.42 * stepH * bevelV);
        rough = clamp01(0.54 + (1 - rowF) * 0.14 + (grain - 0.5) * 0.12);
        metal = 0.14;
      } else {
        // BAND 3: Left (u < 0.5) = Hammered Sacred Gold Filigree | Right (u >= 0.5) = Riveted Aged Bronze-Iron
        const isGold = u < 0.5;
        const lu = isGold ? u * 2 : (u - 0.5) * 2;
        const grain = tileFbm(lu, bv, 24, 12, isGold ? 401 : 431, 3);
        if (isGold) {
          // Gothic geometric filigree ribs + hammered dimples
          const border = Math.min(bv, 1 - bv);
          const trimRib = border < 0.12 || border > 0.88 ? 1.0 : 0.0;
          const archPat = Math.abs(Math.sin(lu * Math.PI * 8) * Math.sin(bv * Math.PI * 4));
          const filigree = clamp01(trimRib * 0.75 + Math.pow(archPat, 2.2) * 0.65);
          const patina = 0.84 + 0.18 * filigree + (grain - 0.5) * 0.12;
          r = clamp01(patina * 1.04);
          g = clamp01(patina * 0.92);
          b = clamp01(patina * 0.66);
          h = clamp01(0.35 + 0.45 * filigree + (grain - 0.5) * 0.10);
          ao = 0.72 + 0.28 * filigree;
          rough = clamp01(0.24 + (1 - filigree) * 0.22 + (grain - 0.5) * 0.10);
          metal = 0.86;
        } else {
          // Riveted dark aged iron/bronze structural plates
          const px = (lu * 4) % 1;
          const py = (bv * 4) % 1;
          const seam = clamp01((Math.min(Math.min(px, 1 - px), Math.min(py, 1 - py)) - 0.025) / 0.045);
          const rx = Math.min(Math.abs(px - 0.12), Math.abs(px - 0.88));
          const ry = Math.min(Math.abs(py - 0.12), Math.abs(py - 0.88));
          const rivet = clamp01(1 - Math.hypot(rx, ry) / 0.055);
          const tone = (0.76 + (grain - 0.5) * 0.20 + rivet * 0.22) * (0.65 + 0.35 * seam);
          r = clamp01(tone * 1.02);
          g = clamp01(tone * 0.97);
          b = clamp01(tone * 0.92);
          h = clamp01(0.25 + 0.40 * seam + 0.32 * rivet + (grain - 0.5) * 0.10);
          ao = 0.60 + 0.40 * seam;
          rough = clamp01(0.38 + (1 - rivet) * 0.16 + (grain - 0.5) * 0.18);
          metal = 0.78;
        }
      }

      heightBuf[idx] = h;
      const o = idx * 4;
      albedoData[o] = Math.round(r * 255);
      albedoData[o + 1] = Math.round(g * 255);
      albedoData[o + 2] = Math.round(b * 255);
      albedoData[o + 3] = 255;

      ormData[o] = Math.round(ao * 255);
      ormData[o + 1] = Math.round(rough * 255);
      ormData[o + 2] = Math.round(metal * 255);
      ormData[o + 3] = 255;
    }
  }

  // Compute tangent-space OpenGL normal map per band (clamped vertically within each band so bands never bleed!)
  const normalData = new Uint8Array(W * H * 4);
  const strength = 2.6;
  for (let y = 0; y < H; y++) {
    const band = Math.floor(y / BAND_H);
    const yMin = band * BAND_H;
    const yMax = yMin + BAND_H - 1;
    const ym = y > yMin ? y - 1 : yMax;
    const yp = y < yMax ? y + 1 : yMin;
    for (let x = 0; x < W; x++) {
      const xm = (x - 1 + W) % W;
      const xp = (x + 1) % W;
      const dx = (heightBuf[y * W + xp] - heightBuf[y * W + xm]) * strength;
      const dy = (heightBuf[yp * W + x] - heightBuf[ym * W + x]) * strength;
      const len = Math.hypot(-dx, -dy, 1) || 1;
      const o = (y * W + x) * 4;
      normalData[o] = Math.round(((-dx / len) * 0.5 + 0.5) * 255);
      normalData[o + 1] = Math.round(((-dy / len) * 0.5 + 0.5) * 255);
      normalData[o + 2] = Math.round(((1 / len) * 0.5 + 0.5) * 255);
      normalData[o + 3] = 255;
    }
  }

  const mkTex = (data: Uint8Array, srgb: boolean, name: string): THREE.DataTexture => {
    const tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.UnsignedByteType);
    tex.name = name;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = true;
    tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.needsUpdate = true;
    return tex;
  };

  return {
    albedo: mkTex(albedoData, true, 'CitadelTrim_Albedo'),
    normal: mkTex(normalData, false, 'CitadelTrim_Normal'),
    orm: mkTex(ormData, false, 'CitadelTrim_ORM'),
  };
}

/**
 * Generates a crisp 512x512 glowing arcane Nghịch Thiên rune-circle texture (alpha + luminous cyan-gold core)
 * used both on the floating concentric rune rings and on glowing masonry rune bands.
 */
function generateRuneCircleTexture(): THREE.DataTexture {
  const S = 512;
  const data = new Uint8Array(S * S * 4);
  const half = S * 0.5;

  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const dx = (x + 0.5 - half) / half;
      const dy = (y + 0.5 - half) / half;
      const r = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);

      let glow = 0;
      let core = 0;

      // 3 crisp fine concentric arcane circle rims + delicate celestial hairlines
      const ring = (rad: number, thick: number, halo: number) => {
        const d = Math.abs(r - rad);
        core = Math.max(core, clamp01(1 - d / thick));
        glow = Math.max(glow, Math.exp(-(d * d) / (2 * halo * halo)));
      };
      ring(0.93, 0.008, 0.032);
      ring(0.84, 0.005, 0.020);
      ring(0.66, 0.008, 0.028);
      ring(0.58, 0.005, 0.018);

      // 32 delicate calligraphic diamond/chevron/arc sigils between r = 0.68..0.82 (no blocky '+' crosses!)
      if (r >= 0.68 && r <= 0.82) {
        const seg = ((ang + Math.PI) / (Math.PI * 2)) * 32;
        const idx = Math.floor(seg);
        const f = seg - idx; // 0..1 inside glyph slot
        const rf = (r - 0.68) / 0.14; // 0..1 radially
        const h1 = hash2(idx, 11, 907);
        const h2 = hash2(idx, 23, 919);
        const fx = (f - 0.5) * 2;
        const fy = (rf - 0.5) * 2;
        if (Math.abs(fx) < 0.72 && Math.abs(fy) < 0.78) {
          // Alternate sleek diamond lozenges, pointed chevrons, and twin crescent arcs
          let stroke = 1.0;
          if (idx % 3 === 0) {
            stroke = Math.abs(Math.abs(fx) * 0.85 + Math.abs(fy) * 0.85 - 0.58);
          } else if (idx % 3 === 1) {
            stroke = Math.min(
              Math.abs(Math.abs(fx) - (0.55 - fy * 0.45)),
              Math.abs(fy + 0.35 + h1 * 0.25) * 1.4,
            );
          } else {
            const arcD = Math.abs(Math.hypot(fx, fy - 0.15) - (0.42 + h2 * 0.12));
            const spine = Math.abs(fx) * (fy > -0.2 ? 1.0 : 4.0);
            stroke = Math.min(arcD, spine);
          }
          core = Math.max(core, clamp01(1 - stroke / 0.075) * 0.85);
          glow = Math.max(glow, Math.exp(-(stroke * stroke) / (2 * 0.11 * 0.11)) * 0.65);
        }
      }

      // 16 outer sacred star-diamonds between r = 0.85..0.92
      if (r >= 0.85 && r <= 0.92) {
        const seg = ((ang + Math.PI) / (Math.PI * 2)) * 16;
        const f = Math.abs((seg - Math.floor(seg)) - 0.5) * 2;
        const rf = Math.abs(((r - 0.85) / 0.07) - 0.5) * 2;
        const dia = f + rf;
        if (dia < 0.72) {
          const edge = Math.abs(dia - 0.52);
          core = Math.max(core, clamp01(1 - edge / 0.14) * 0.82);
          glow = Math.max(glow, 0.42);
        }
      }

      // Outer radial soft vignette cutoff
      const fade = clamp01((1.0 - r) / 0.05) * clamp01((r - 0.50) / 0.08);
      const a = clamp01((core * 0.88 + glow * 0.48) * fade);

      // Refined sacred pale-gold & ethereal sky-cyan palette
      const cr = clamp01(0.58 + 0.42 * core);
      const cg = clamp01(0.84 + 0.14 * core);
      const cb = clamp01(0.96 - 0.14 * core);

      const o = (y * S + x) * 4;
      data[o] = Math.round(cr * 255);
      data[o + 1] = Math.round(cg * 255);
      data[o + 2] = Math.round(cb * 255);
      data[o + 3] = Math.round(a * 255);
    }
  }

  const tex = new THREE.DataTexture(data, S, S, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.name = 'CitadelRuneCircle';
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// ------------------------------------------------------------------------------- material shader patcher

type CitadelMatKind = 'rock' | 'white' | 'deck' | 'slate' | 'gold' | 'metal' | 'recess' | 'rune';

function classifyMaterial(name: string): CitadelMatKind {
  if (name.includes('under_rock')) return 'rock';
  if (name.includes('deck')) return 'deck';
  if (name.includes('slate')) return 'slate';
  if (name.includes('gold')) return 'gold';
  if (name.includes('metal')) return 'metal';
  if (name.includes('recess')) return 'recess';
  if (name.includes('rune')) return 'rune';
  return 'white';
}

const CITADEL_TRIPLANAR_PARS = /* glsl */ `
uniform float uCitTime;
uniform vec2 uCitIslandRot;
uniform vec3 uCitHorizonColor;
uniform vec3 uCitZenithColor;
uniform vec3 uCitSunGlowColor;
uniform float uCitSkyExposure;
uniform sampler2D uCitTrimAlbedo;
uniform sampler2D uCitTrimNormal;
uniform sampler2D uCitTrimOrm;
uniform sampler2D uCitRuneTex;
varying vec3 vCitLocalPos;
varying vec3 vCitLocalNorm;

// Fast 2-fetch dominant-axis box projection with analytic textureGrad() so fract() band wrapping NEVER
// causes mip-0 derivative thrashing (4.5x lower GPU bandwidth & crisper architectural stonework!).
void citSampleTrimBox(
  vec3 lp, vec3 ln, float tileScale, float bandIdx, float uMin, float uMax,
  out vec3 outAlb, out float outAo, out float outRough, out vec3 outNormPerturb
) {
  vec3 an = abs(ln);
  vec2 rawUv;
  int axis = 2;
  if (an.y >= an.x && an.y >= an.z) {
    rawUv = vec2(lp.x, lp.z) * tileScale;
    axis = 1;
  } else if (an.x >= an.z) {
    rawUv = vec2(lp.z, lp.y) * tileScale;
    axis = 0;
  } else {
    rawUv = vec2(lp.x, lp.y) * tileScale;
    axis = 2;
  }

  float padV = 2.0 / 1024.0;
  float vMin = bandIdx * 0.25 + padV;
  float vSpan = 0.25 - padV * 2.0;
  float uSpan = uMax - uMin - 4.0 / 1024.0;
  vec2 uv = vec2(uMin + 2.0 / 1024.0 + fract(rawUv.x) * uSpan, vMin + fract(rawUv.y) * vSpan);
  vec2 dUvDx = dFdx(rawUv) * vec2(uSpan, vSpan);
  vec2 dUvDy = dFdy(rawUv) * vec2(uSpan, vSpan);

  outAlb = textureGrad(uCitTrimAlbedo, uv, dUvDx, dUvDy).rgb;
  vec3 nS = textureGrad(uCitTrimNormal, uv, dUvDx, dUvDy).xyz * 2.0 - 1.0;

  // Derive lightweight AO & roughness modulation from albedo luminance (eliminates 3rd texture fetch!)
  float lum = dot(outAlb, vec3(0.299, 0.587, 0.114));
  outAo = clamp(0.68 + lum * 0.36, 0.58, 1.0);
  outRough = clamp(0.92 - lum * 0.32, 0.25, 0.96);

  if (axis == 1) {
    outNormPerturb = vec3(nS.x, 0.0, nS.y * sign(ln.y));
  } else if (axis == 0) {
    outNormPerturb = vec3(0.0, nS.y, nS.x * sign(ln.x));
  } else {
    outNormPerturb = vec3(nS.x * sign(ln.z), nS.y, 0.0);
  }
}
`;

function patchCitadelStandardMaterial(
  mat: THREE.MeshStandardMaterial,
  kind: CitadelMatKind,
  uniforms: CitadelMaterialSystem['uniforms'],
): void {
  if (mat.userData.__citadelTrimPatched) return;
  mat.userData.__citadelTrimPatched = true;

  // Per-material trim band parameters: [bandIdx, uMin, uMax, tileScale, normalStr, bounceStr]
  const cfg: Record<CitadelMatKind, [number, number, number, number, number, number]> = {
    white:  [0, 0.0, 1.0, 0.055, 0.36, 0.42],
    deck:   [0, 0.0, 1.0, 0.075, 0.32, 0.30],
    rock:   [1, 0.0, 1.0, 0.022, 0.62, 0.88],
    slate:  [2, 0.0, 1.0, 0.085, 0.42, 0.30],
    gold:   [3, 0.0, 0.5, 0.110, 0.38, 0.34],
    metal:  [3, 0.5, 1.0, 0.140, 0.44, 0.32],
    recess: [0, 0.0, 1.0, 0.090, 0.24, 0.22],
    rune:   [3, 0.0, 0.5, 0.090, 0.18, 0.15],
  };
  const [bandIdx, uMin, uMax, tileScale, normalStr, bounceStr] = cfg[kind];

  const prevCompile = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey?.bind(mat);
  mat.customProgramCacheKey = () => `${prevKey ? prevKey() : ''}|p7c_cit_${kind}`;

  mat.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) prevCompile(shader, renderer);
    shader.uniforms.uCitTime = uniforms.uCitTime;
    shader.uniforms.uCitIslandPos = uniforms.uCitIslandPos;
    shader.uniforms.uCitIslandRot = uniforms.uCitIslandRot;
    shader.uniforms.uCitTrimAlbedo = uniforms.uCitTrimAlbedo;
    shader.uniforms.uCitTrimNormal = uniforms.uCitTrimNormal;
    shader.uniforms.uCitTrimOrm = uniforms.uCitTrimOrm;
    shader.uniforms.uCitRuneTex = uniforms.uCitRuneTex;
    shader.uniforms.uCitHorizonColor = uniforms.uCitHorizonColor;
    shader.uniforms.uCitZenithColor = uniforms.uCitZenithColor;
    shader.uniforms.uCitSunGlowColor = uniforms.uCitSunGlowColor;
    shader.uniforms.uCitSkyExposure = uniforms.uCitSkyExposure;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        uniform vec3 uCitIslandPos;
        uniform vec2 uCitIslandRot;
        varying vec3 vCitLocalPos;
        varying vec3 vCitLocalNorm;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        /* glsl */ `#include <worldpos_vertex>
        {
          vec4 citWp = vec4( transformed, 1.0 );
          #ifdef USE_INSTANCING
            citWp = instanceMatrix * citWp;
          #endif
          citWp = modelMatrix * citWp;
          // Use Three.js exact inverse-transpose transformedNormal so non-uniform KHR_mesh_quantization
          // node scales (e.g. citadel_decks [266, 27, 285]) preserve true stair/deck surface normals!
          vec3 citWn = normalize( inverseTransformDirection( transformedNormal, viewMatrix ) );
          vec3 rel = citWp.xyz - uCitIslandPos;
          float c = uCitIslandRot.x;
          float s = uCitIslandRot.y;
          // Inverse Y rotation back into landmark-local space so textures NEVER swim while the island flies/rotates!
          vCitLocalPos = vec3( rel.x * c - rel.z * s, rel.y, rel.x * s + rel.z * c );
          vCitLocalNorm = normalize( vec3( citWn.x * c - citWn.z * s, citWn.y, citWn.x * s + citWn.z * c ) );
        }`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\n${CITADEL_TRIPLANAR_PARS}`,
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `#include <color_fragment>
        vec3 citAlb;
        float citAo;
        float citRough;
        vec3 citPerturb;
        citSampleTrimBox(
          vCitLocalPos, normalize(vCitLocalNorm),
          ${tileScale.toFixed(4)}, ${bandIdx.toFixed(1)}, ${uMin.toFixed(2)}, ${uMax.toFixed(2)},
          citAlb, citAo, citRough, citPerturb
        );
        // Preserve authored PBR palette while blending crisp procedural ashlar/strata/shingle/filigree variation
        diffuseColor.rgb *= mix(vec3(1.0), citAlb * 1.18, ${kind === 'rock' ? '0.68' : kind === 'white' ? '0.42' : '0.52'});
        ${kind === 'rock'
          ? `// Subtle world-height geological strata band accent on grey-brown rock underside
             float strataAccent = sin(vCitLocalPos.y * 0.19 + sin(vCitLocalPos.x * 0.025 + vCitLocalPos.z * 0.025) * 1.8);
             diffuseColor.rgb *= mix(vec3(0.84, 0.81, 0.78), vec3(1.14, 1.06, 0.96), strataAccent * 0.5 + 0.5);`
          : kind === 'white'
            ? `// Subtle elevation weathering: slightly warmer near deck bases, purer luminous alabaster on upper spires
               float spireLift = smoothstep(-20.0, 220.0, vCitLocalPos.y);
               diffuseColor.rgb *= mix(vec3(0.95, 0.94, 0.91), vec3(1.04, 1.04, 1.05), spireLift);`
            : ''}`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        /* glsl */ `#include <roughnessmap_fragment>
        roughnessFactor = clamp(mix(roughnessFactor, citRough, 0.45), 0.14, 0.98);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        /* glsl */ `#include <normal_fragment_maps>
        {
          // Transform landmark-local normal perturbation into view space and apply distance-damped bump
          float c = uCitIslandRot.x;
          float s = uCitIslandRot.y;
          vec3 wPerturb = vec3(citPerturb.x * c + citPerturb.z * s, citPerturb.y, -citPerturb.x * s + citPerturb.z * c);
          vec3 vPerturb = (viewMatrix * vec4(wPerturb, 0.0)).xyz;
          float camD = length(vViewPosition);
          float detailFade = 1.0 - smoothstep(450.0, 2200.0, camD);
          normal = normalize(normal + vPerturb * ${(normalStr).toFixed(3)} * detailFade);
        }`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        kind === 'rune'
          ? /* glsl */ `#include <emissivemap_fragment>
            {
              float rPulse = 1.05 + 0.30 * sin(uCitTime * 1.9 + vCitLocalPos.x * 0.05 + vCitLocalPos.z * 0.05);
              float glyphBand = 0.55 + 0.45 * sin((vCitLocalPos.x + vCitLocalPos.z) * 1.6 - uCitTime * 1.2);
              totalEmissiveRadiance = vec3(0.42, 0.92, 1.05) * (1.35 * rPulse * glyphBand);
            }`
          : '#include <emissivemap_fragment>',
      )
      .replace(
        '#include <aomap_fragment>',
        /* glsl */ `#include <aomap_fragment>
        reflectedLight.indirectDiffuse *= mix(0.72, 1.0, citAo);
        // Physically grounded indirect fill:
        //  - Downward underside faces receive upward sky-horizon & ground bounce so the rocky bottom is never pitch black.
        //  - Upward courtyard decks/stairs receive gentle warm-neutral limestone/cloud wall-bounce GI so shadowed decks
        //    do NOT turn saturated cobalt blue under the dark-blue zenith PMREM pole!
        {
          float ny = normalize(vCitLocalNorm).y;
          float downMask = smoothstep(0.25, -0.82, ny);
          float sideMask = 1.0 - abs(ny);
          float upMask = smoothstep(0.18, 0.85, ny);
          vec3 skyFill = mix(uCitHorizonColor, uCitZenithColor, 0.25) * uCitSkyExposure;
          vec3 warmGroundBounce = mix(uCitHorizonColor, uCitSunGlowColor, 0.35) * uCitSkyExposure * 0.44;
          vec3 bounceLight = mix(skyFill * 0.52, skyFill * 0.78 + warmGroundBounce, downMask);
          float bounceW = (0.14 * sideMask + 0.68 * downMask) * ${bounceStr.toFixed(3)};
          reflectedLight.indirectDiffuse += diffuseColor.rgb * bounceLight * bounceW;
          ${kind === 'deck' || kind === 'white'
            ? `// Warm-neutral courtyard limestone & sunlit cloud-wall bounce on upward faces (balances zenith-blue PMREM in shadow)
               vec3 courtBounce = mix(uCitHorizonColor, uCitSunGlowColor, 0.42) * uCitSkyExposure * 0.22;
               reflectedLight.indirectDiffuse += diffuseColor.rgb * courtBounce * upMask;`
            : ''}
        }`,
      );
  };
  mat.needsUpdate = true;
}

export function createCitadelMaterialSystem(aerialUniforms: SharedAerialUniforms): CitadelMaterialSystem {
  const { albedo, normal, orm } = generateTrimSheetTextures();
  const runeTex = generateRuneCircleTexture();

  const uniforms: CitadelMaterialSystem['uniforms'] = {
    uCitTime: { value: 0 },
    uCitIslandPos: { value: new THREE.Vector3() },
    uCitIslandRot: { value: new THREE.Vector2(1, 0) },
    uCitTrimAlbedo: { value: albedo },
    uCitTrimNormal: { value: normal },
    uCitTrimOrm: { value: orm },
    uCitRuneTex: { value: runeTex },
    uCitHorizonColor: aerialUniforms.uAerialHorizonColor,
    uCitZenithColor: aerialUniforms.uAerialZenithColor,
    uCitSunGlowColor: aerialUniforms.uAerialSunGlowColor,
    uCitSkyExposure: aerialUniforms.uAerialSkyExposure,
  };

  // Shared materials for runtime orbiting rock debris & stone-iron satellite chains
  const rockDebrisMaterial = new THREE.MeshStandardMaterial({
    name: 'citadel_under_rock_debris',
    color: new THREE.Color(0.36, 0.31, 0.26),
    roughness: 0.92,
    metalness: 0.03,
    vertexColors: true,
  });
  patchCitadelStandardMaterial(rockDebrisMaterial, 'rock', uniforms);

  const chainStoneMaterial = new THREE.MeshStandardMaterial({
    name: 'citadel_chain_rock',
    color: new THREE.Color(0.42, 0.38, 0.34),
    roughness: 0.86,
    metalness: 0.08,
  });
  patchCitadelStandardMaterial(chainStoneMaterial, 'rock', uniforms);

  const chainMetalMaterial = new THREE.MeshStandardMaterial({
    name: 'citadel_chain_metal',
    color: new THREE.Color(0.32, 0.29, 0.27),
    roughness: 0.42,
    metalness: 0.78,
  });
  patchCitadelStandardMaterial(chainMetalMaterial, 'metal', uniforms);

  return {
    uniforms,
    trimAlbedo: albedo,
    trimNormal: normal,
    trimOrm: orm,
    runeTex,
    rockDebrisMaterial,
    chainStoneMaterial,
    chainMetalMaterial,
    enhanceCitadelObject(root: THREE.Object3D): void {
      root.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh || !mesh.material) return;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          if (m instanceof THREE.MeshStandardMaterial) {
            const kind = classifyMaterial(m.name || mesh.name || '');
            patchCitadelStandardMaterial(m, kind, uniforms);
          }
        }
      });
    },
    update(timeSeconds: number, pos: THREE.Vector3, rotationY: number): void {
      uniforms.uCitTime.value = timeSeconds;
      uniforms.uCitIslandPos.value.copy(pos);
      uniforms.uCitIslandRot.value.set(Math.cos(rotationY), Math.sin(rotationY));
    },
    dispose(): void {
      albedo.dispose();
      normal.dispose();
      orm.dispose();
      runeTex.dispose();
      rockDebrisMaterial.dispose();
      chainStoneMaterial.dispose();
      chainMetalMaterial.dispose();
    },
  };
}
