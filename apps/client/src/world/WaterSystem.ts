/**
 * Every body of water in the world: ocean, lakes, swamp pools, streams and the Hub City river / bay / fountain lake, plus
 * lava in the Vùng Đất Cháy. Optics live in `waterShader.ts`; this file owns the material, the per-chunk geometry built by
 * TerrainBuilder and the far ocean of FarHorizonTerrain (same material, so no seam between them).
 *
 * Per vertex: `aDepth` = water depth in metres, `aWater` = (flow x, flow z in m/s, turbidity, lava).
 */
import * as THREE from 'three';
import { LAYOUT_ANCHORS } from '@shared/constants';
import { getFountainLakeSignedDistance, getRiverBankSignedDistance } from '@shared/terrainMath';
import { CHUNK_SIZE, WORLD_SCALE } from '@shared/worldGrid';
import { SEA_LEVEL, dominantOf, getCoastDistance, getHubMask, getRegionBlend, weightOf } from '@shared/worldTerrain';
import { getActiveRiverField, type RiverSample } from '@shared/worldRivers';
import { chunkHasElevatedWater } from '@shared/worldWater';
import type { QualityTier } from '../core/QualityManager';
import type { SharedAerialUniforms } from '../render/SceneMaterialPatcher';
import type { WaterSceneGrab } from '../render/WaterSceneGrab';
import { WATER_FRAGMENT, WATER_VERTEX } from './waterShader';

/** Heights sampled by the terrain builder (1-cell margin around the chunk). */
export interface ChunkHeights {
  hs: Float32Array;
  m: number;
  step: number;
}

/** The part of SkyAtmosphere the water needs. */
export interface WaterSky {
  readonly sunDir: THREE.Vector3;
  readonly preset: { readonly sunColor: number; readonly sunIntensity: number };
  readonly fog: { color: THREE.Color; density: number };
}

const LAKE_LEVEL = -0.35;
/** Screen-space reflection march per tier: steps and step growth (both reach several hundred metres). */
const SSR: Record<QualityTier, { steps: number; growth: string }> = {
  low: { steps: 0, growth: '1.0' },
  medium: { steps: 9, growth: '1.75' },
  high: { steps: 15, growth: '1.42' },
};

/** Tiling ripple map: rg = slope, b = height, a = foam breakup. Sums integer-frequency waves, so it repeats seamlessly. */
function createRippleTexture(size = 256): THREE.DataTexture {
  let seed = 90217;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const height = new Float32Array(size * size);
  const foam = new Float32Array(size * size);
  const TAU = Math.PI * 2;
  const addWaves = (dst: Float32Array, count: number, lo: number, hi: number, falloff: number, ridged: boolean) => {
    for (let w = 0; w < count; w++) {
      const r = lo * Math.pow(hi / lo, rand());
      const ang = rand() * TAU;
      const fx = Math.round(Math.cos(ang) * r);
      const fy = Math.round(Math.sin(ang) * r);
      if (fx === 0 && fy === 0) continue;
      const amp = Math.pow(Math.hypot(fx, fy), -falloff);
      const ph = rand() * TAU;
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const v = Math.sin(((fx * x + fy * y) / size) * TAU + ph);
          dst[y * size + x] += amp * (ridged ? 1 - 2 * Math.abs(v) : v);
        }
      }
    }
  };
  addWaves(height, 46, 2, 26, 1.25, false);
  addWaves(foam, 34, 3, 40, 0.75, true);
  const normalize = (a: Float32Array) => {
    let m = 0;
    let v = 0;
    for (const q of a) m += q / a.length;
    for (const q of a) v += ((q - m) ** 2) / a.length;
    const sd = Math.sqrt(v);
    for (let i = 0; i < a.length; i++) a[i] = (a[i] - m) / sd;
  };
  normalize(height);
  normalize(foam);
  const data = new Uint8Array(size * size * 4);
  const at = (x: number, y: number) => height[((y + size) % size) * size + ((x + size) % size)];
  const to8 = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      data[i * 4] = to8(0.5 + (at(x + 1, y) - at(x - 1, y)) * 0.9);
      data[i * 4 + 1] = to8(0.5 + (at(x, y + 1) - at(x, y - 1)) * 0.9);
      data[i * 4 + 2] = to8(0.5 + height[i] * 0.17);
      data[i * 4 + 3] = to8(0.5 + foam[i] * 0.20);
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.name = 'WaterRipples';
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

export class WaterSystem {
  public readonly material: THREE.ShaderMaterial;
  private readonly farMaterial: THREE.ShaderMaterial;
  /** Also read by the view from below (`UnderseaFx`). */
  public readonly uniforms: Record<string, THREE.IUniform>;
  private envHeight = 0;
  /** Other materials that sample the environment map through the same defines. */
  public readonly envReaders: THREE.ShaderMaterial[] = [];

  constructor(aerialUniforms: SharedAerialUniforms, private readonly grab: WaterSceneGrab) {
    this.uniforms = {
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      uSunLight: { value: new THREE.Color() },
      uEnvMap: { value: null },
      uEnvIntensity: { value: 1 },
      uRipple: { value: createRippleTexture() },
      uFogColor: { value: new THREE.Color() },
      uFogDensity: { value: 0.00025 },
      ...aerialUniforms,
      ...grab.uniforms,
    };
    const make = (name: string, defines: Record<string, unknown>) => new THREE.ShaderMaterial({
      name,
      transparent: true,
      uniforms: this.uniforms,
      vertexShader: WATER_VERTEX,
      fragmentShader: WATER_FRAGMENT,
      defines: { CUBEUV_TEXEL_WIDTH: 0.001, CUBEUV_TEXEL_HEIGHT: 0.001, CUBEUV_MAX_MIP: '4.0', ...defines },
    });
    this.material = make('Water', {});
    this.farMaterial = make('WaterFar', { WATER_FAR: 1 });
    this.farMaterial.blending = THREE.NoBlending;
  }

  /** Medium / High read the scene copy and composite themselves; Low has none and blends over the bed. */
  public setQualityTier(tier: QualityTier): void {
    const d = this.material.defines;
    if (tier === 'low') {
      delete d.WATER_SCENE;
      this.material.blending = THREE.NormalBlending;
    } else {
      d.WATER_SCENE = 1;
      d.SSR_STEPS = SSR[tier].steps;
      d.SSR_GROWTH = SSR[tier].growth;
      this.material.blending = THREE.NoBlending;
    }
    this.material.needsUpdate = true;
  }

  /** Drawn right after the opaque scene and before every other transparent object, with the scene copied on first use. */
  private makeMesh(geo: THREE.BufferGeometry): THREE.Mesh {
    const mesh = new THREE.Mesh(geo, this.material);
    mesh.renderOrder = -1;
    mesh.onBeforeRender = () => this.grab.ensure();
    return mesh;
  }

  /** Ocean surface beyond the near chunks. Positions are world space; `depth` in metres per vertex. */
  public createFarSurface(positions: Float32Array, depth: Float32Array, indices: number[]): THREE.Mesh {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aDepth', new THREE.BufferAttribute(depth, 1));
    geo.setAttribute('aWater', new THREE.BufferAttribute(new Float32Array(depth.length * 4), 4));
    geo.setIndex(indices);
    const mesh = new THREE.Mesh(geo, this.farMaterial);
    mesh.renderOrder = -0.5; // after the near chunks: overlapping far water then fails the depth test
    mesh.frustumCulled = false;
    mesh.onBeforeRender = () => this.grab.finish(); // all near water is drawn: close its visibility query
    return mesh;
  }

  /**
   * Water surface for one terrain chunk, or null when the chunk is dry.
   * `heights` are the terrain heights already sampled for this chunk; the water grid never goes finer than 5 m.
   */
  public createChunkWater(cx: number, cz: number, heights: ChunkHeights, seed: number): THREE.Mesh | null {
    const { hs, m, step: tStep } = heights;
    const stride = tStep < 5 ? Math.round(5 / tStep) : 1;
    const step = tStep * stride;
    const cells = Math.round(CHUNK_SIZE / step);
    const n = cells + 1;
    const x0 = cx * CHUNK_SIZE;
    const z0 = cz * CHUNK_SIZE;

    // quick reject: nothing below sea level AND no elevated river crossing this chunk
    const rf = getActiveRiverField();
    const hasElevRiver = chunkHasElevatedWater(x0, x0 + CHUNK_SIZE, z0, z0 + CHUNK_SIZE);
    if (!hasElevRiver) {
      let minH = Infinity;
      for (let i = 0; i < hs.length; i++) if (hs[i] < minH) minH = hs[i];
      if (minH > LAKE_LEVEL + 0.2) return null;
    }

    const positions = new Float32Array(n * n * 3);
    const depth = new Float32Array(n * n);
    const water = new Float32Array(n * n * 4);
    const wet = new Uint8Array(n * n);
    let anyWet = false;

    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        const x = x0 + c * step;
        const z = z0 + r * step;
        const h = hs[(r * stride + 1) * m + (c * stride + 1)];
        const i = r * n + c;

        // Sample river across its channel + 1-cell bank ring so wet channel quads stay flat at waterY(s)
        // while vertices outside the actual channel NEVER float above downslope hillsides!
        const rs = hasElevRiver && rf ? rf.sample(x, z) : null;
        const inLake = getFountainLakeSignedDistance(x, z) < 3;
        const inRiverChannel = rs !== null && rs.dist <= Math.max(rs.halfWidth * 1.15, step * 0.55);
        const inRiverEnv = rs !== null && rs.dist <= rs.halfWidth + step * 1.55;
        const rawLevel = inRiverEnv && rs ? Math.max(SEA_LEVEL, rs.waterY) : inLake ? LAKE_LEVEL : SEA_LEVEL;
        const isElevatedRiver = rawLevel > LAKE_LEVEL + 0.05;
        // Tuck dry outer bank vertices slightly below ground if terrain outside channel dips below waterY
        const level = isElevatedRiver && !inRiverChannel && h < rawLevel ? h - 0.14 : rawLevel;
        positions[i * 3] = x;
        positions[i * 3 + 1] = level;
        positions[i * 3 + 2] = z;

        depth[i] = Math.min(Math.max(0, level - h), 60);
        const inHubWater = getHubMask(x, z) > 0.99 && (getRiverBankSignedDistance(x, z) < 0 || getFountainLakeSignedDistance(x, z) < 0);
        if (rs && inRiverEnv && rf) {
          const v = riverSpeed(rs, rf.sample(x - rs.flowX * 24, z - rs.flowZ * 24), rf.sample(x + rs.flowX * 24, z + rs.flowZ * 24));
          water[i * 4] = rs.flowX * v;
          water[i * 4 + 1] = rs.flowZ * v;
        }

        // Elevated rivers: ONLY vertices inside the carved channel count as submerged
        const submerged = isElevatedRiver
          ? inRiverChannel && h < level + 0.08
          : inHubWater || h < level + 0.06;
        if (submerged) {
          wet[i] = 1;
          anyWet = true;
          const blend = getRegionBlend(x, z, seed);
          const coast = getCoastDistance(x, z, seed) / WORLD_SCALE;
          water[i * 4 + 2] = turbidityAt(blend, coast, rs !== null);
          // lava in the Vùng Đất Cháy (inland only, never on freshwater rivers)
          if (!inRiverChannel && h < SEA_LEVEL + 0.15) {
            if (weightOf(blend, '10') > 0.5 && dominantOf(blend) === '10' && coast > 8) water[i * 4 + 3] = 1;
          }
        }
      }
    }
    if (!anyWet) return null;
    // Lava reaches its banks: without this the last cell would fade into sea water
    for (let pass = 0; pass < 2; pass++) {
      const hot: number[] = [];
      for (let r = 0; r < n; r++) {
        for (let c = 0; c < n; c++) {
          if (water[(r * n + c) * 4 + 3] > 0) continue;
          const lit = (rr: number, cc: number) => rr >= 0 && cc >= 0 && rr < n && cc < n && water[(rr * n + cc) * 4 + 3] > 0;
          if (lit(r - 1, c) || lit(r + 1, c) || lit(r, c - 1) || lit(r, c + 1)) hot.push(r * n + c);
        }
      }
      for (const i of hot) water[i * 4 + 3] = 1;
    }

    const indices: number[] = [];
    for (let r = 0; r < cells; r++) {
      for (let c = 0; c < cells; c++) {
        const a = r * n + c;
        const b = a + 1;
        const d = a + n;
        const e = d + 1;
        if (!(wet[a] || wet[b] || wet[d] || wet[e])) continue;
        indices.push(a, d, b, b, d, e);
      }
    }
    if (indices.length === 0) return null;

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aDepth', new THREE.BufferAttribute(depth, 1));
    geo.setAttribute('aWater', new THREE.BufferAttribute(water, 4));
    geo.setIndex(indices);
    geo.computeBoundingSphere();
    return this.makeMesh(geo);
  }

  public update(elapsed: number, sky: WaterSky, scene: THREE.Scene): void {
    const u = this.uniforms;
    u.uTime.value = elapsed;
    u.uSunDir.value.copy(sky.sunDir);
    u.uSunLight.value.setHex(sky.preset.sunColor).multiplyScalar(sky.preset.sunIntensity);
    u.uFogColor.value.copy(sky.fog.color);
    u.uFogDensity.value = sky.fog.density;
    u.uEnvMap.value = scene.environment;
    u.uEnvIntensity.value = scene.environmentIntensity;
    // Same layout constants WebGLProgram derives for a PMREM texture of this size
    const h = (scene.environment?.image as { height?: number } | undefined)?.height ?? 0;
    if (h > 0 && h !== this.envHeight) {
      this.envHeight = h;
      const maxMip = Math.log2(h) - 2;
      for (const m of [this.material, this.farMaterial, ...this.envReaders]) {
        m.defines.CUBEUV_TEXEL_WIDTH = 1 / (3 * Math.max(Math.pow(2, maxMip), 7 * 16));
        m.defines.CUBEUV_TEXEL_HEIGHT = 1 / h;
        m.defines.CUBEUV_MAX_MIP = `${maxMip}.0`;
        m.needsUpdate = true;
      }
    }
  }
}

/** Surface speed in m/s from the local fall of the water line (about 48 m of river). */
function riverSpeed(at: RiverSample, up: RiverSample | null, down: RiverSample | null): number {
  const a = up && up.riverId === at.riverId ? up.waterY : at.waterY;
  const b = down && down.riverId === at.riverId ? down.waterY : at.waterY;
  const run = (a === at.waterY ? 0 : 24) + (b === at.waterY ? 0 : 24);
  const fall = run > 0 ? Math.max(0, a - b) / run : 0;
  const bank = 1 - 0.55 * Math.min(1, at.dist / Math.max(1, at.halfWidth)) ** 2; // slower along the banks
  return Math.min(4.5, 0.55 + Math.sqrt(fall) * 7) * bank;
}

/** 0 = clear, 1 = peat-brown swamp. The sea clears up within ~60 m (design space) of the coast. */
function turbidityAt(blend: ReturnType<typeof getRegionBlend>, coast: number, river: boolean): number {
  const inland = Math.max(0, Math.min(1, (coast + 12) / 12));
  const murk = weightOf(blend, '8') + weightOf(blend, '13') * 0.45 + weightOf(blend, '20') * 0.35;
  return Math.min(1, murk * inland + (river ? 0.10 : 0));
}

// kept for API compatibility with callers that read the old constant
export const WATER_LEVEL = LAYOUT_ANCHORS.waterLevel;
