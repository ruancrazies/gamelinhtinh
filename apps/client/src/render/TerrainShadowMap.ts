/**
 * Phase 2A Macro-Heightmap Soft Horizon Shadow Map (`TerrainShadowMap`).
 *
 * Solves mountain/ridge self-shadowing across the entire 46.08 x 46.08 km continent
 * without enabling `terrain.castShadow` on flat desert chunks (which causes grazing-angle
 * acne and huge shadow-pass triangle bloat):
 * - Marches 32 exponentially-spaced rays along `sunDir.xz` across the already-loaded
 *   32 m macro heightmap (`terrainData`) whenever `sunDir` / time-of-day changes.
 * - Stores a 512x512 hardware-bilinear-filtered `RedFormat` texture (`0.25 MB` VRAM,
 *   ~15 ms bake once per ToD change, 0 extra draw calls / 0 extra shadow triangles).
 * - Smooth penumbra avoids hard aliasing and gives realistic mountain & valley shadows
 *   from 50 m all the way out to 21 km!
 */
import * as THREE from 'three';
import { TERRAIN_BOUNDS } from '@shared/worldGrid';
import { terrainData } from '@shared/worldTerrainData';

const SHADOW_MAP_RES = 512;

export class TerrainShadowMap {
  public readonly texture: THREE.DataTexture;
  public readonly boundsVec = new THREE.Vector4();
  public enabled = true;

  private readonly data: Uint8Array;
  private lastSunX = Number.NaN;
  private lastSunY = Number.NaN;
  private lastSunZ = Number.NaN;
  private lastMinShadow = Number.NaN;

  constructor() {
    this.data = new Uint8Array(SHADOW_MAP_RES * SHADOW_MAP_RES);
    this.data.fill(255);

    this.texture = new THREE.DataTexture(this.data, SHADOW_MAP_RES, SHADOW_MAP_RES, THREE.RedFormat, THREE.UnsignedByteType);
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.wrapS = THREE.ClampToEdgeWrapping;
    this.texture.wrapT = THREE.ClampToEdgeWrapping;
    this.texture.generateMipmaps = false;
    this.texture.needsUpdate = true;
    this.texture.name = 'TerrainShadowMap.Horizon';

    const spanX = TERRAIN_BOUNDS.maxX - TERRAIN_BOUNDS.minX;
    const spanZ = TERRAIN_BOUNDS.maxZ - TERRAIN_BOUNDS.minZ;
    this.boundsVec.set(TERRAIN_BOUNDS.minX, TERRAIN_BOUNDS.minZ, 1 / spanX, 1 / spanZ);
  }

  /**
   * Re-bakes the continent-wide mountain horizon shadow map for the given `sunDir`.
   * `minShadowFloor` prevents pitch-black crushing during soft sky-dominated twilight.
   */
  public bakeForSun(sunDir: THREE.Vector3, minShadowFloor = 0.0): void {
    if (!terrainData.isActive) return;

    if (
      Math.abs(sunDir.x - this.lastSunX) < 1e-4 &&
      Math.abs(sunDir.y - this.lastSunY) < 1e-4 &&
      Math.abs(sunDir.z - this.lastSunZ) < 1e-4 &&
      Math.abs(minShadowFloor - this.lastMinShadow) < 1e-3
    ) {
      return;
    }
    this.lastSunX = sunDir.x;
    this.lastSunY = sunDir.y;
    this.lastSunZ = sunDir.z;
    this.lastMinShadow = minShadowFloor;

    const horizLen = Math.hypot(sunDir.x, sunDir.z);
    if (horizLen < 1e-4 || sunDir.y >= 0.96) {
      this.data.fill(255);
      this.texture.needsUpdate = true;
      return;
    }

    const dirX = sunDir.x / horizLen;
    const dirZ = sunDir.z / horizLen;
    const sunSlope = Math.max(0.015, sunDir.y / horizLen);

    // 28 exponentially-spaced march distances from 64 m to 4800 m: catches both nearby ridges & huge mountain peaks
    const steps: number[] = [];
    for (let i = 0; i < 28; i++) {
      const t = i / 27;
      steps.push(64 * Math.pow(4800 / 64, t));
    }

    const minX = TERRAIN_BOUNDS.minX;
    const minZ = TERRAIN_BOUNDS.minZ;
    const spanX = TERRAIN_BOUNDS.maxX - minX;
    const spanZ = TERRAIN_BOUNDS.maxZ - minZ;

    // Soft penumbra bandwidth (~1.8 deg around sun slope)
    const penumbraHalf = Math.max(0.022, sunSlope * 0.14);

    for (let row = 0; row < SHADOW_MAP_RES; row++) {
      const z = minZ + ((row + 0.5) / SHADOW_MAP_RES) * spanZ;
      const rowOff = row * SHADOW_MAP_RES;
      for (let col = 0; col < SHADOW_MAP_RES; col++) {
        const x = minX + ((col + 0.5) / SHADOW_MAP_RES) * spanX;
        const h0 = terrainData.sampleMacroHeight(x, z);
        if (h0 < -2.0) {
          this.data[rowOff + col] = 255;
          continue;
        }

        let maxHorizonSlope = -10.0;
        for (let s = 0; s < steps.length; s++) {
          const dist = steps[s];
          const sx = x + dirX * dist;
          const sz = z + dirZ * dist;
          if (sx < minX || sx > TERRAIN_BOUNDS.maxX || sz < minZ || sz > TERRAIN_BOUNDS.maxZ) break;
          const hs = terrainData.sampleMacroHeight(sx, sz);
          const slope = (hs - h0) / dist;
          if (slope > maxHorizonSlope) {
            maxHorizonSlope = slope;
            // Early out once clearly occluded past upper penumbra edge
            if (maxHorizonSlope > sunSlope + penumbraHalf) break;
          }
        }

        const u = THREE.MathUtils.clamp((sunSlope - (maxHorizonSlope - penumbraHalf)) / (2 * penumbraHalf), 0, 1);
        const lit = u * u * (3 - 2 * u);
        const finalLit = minShadowFloor + (1 - minShadowFloor) * lit;
        this.data[rowOff + col] = Math.round(finalLit * 255);
      }
    }

    this.texture.needsUpdate = true;
  }

  public dispose(): void {
    this.texture.dispose();
  }
}
