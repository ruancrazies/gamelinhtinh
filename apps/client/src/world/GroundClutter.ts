/**
 * Phase 3A Instanced Volumetric Near-Camera Stones & Gravel (Region [11] around S1).
 *
 * Geometry & grounding:
 * - Real 3D rock volumes (`height >= 0.55 * width`, vertex Y in [-0.42..+0.78]) with rough
 *   angular multi-frequency displacement (never flat discs or dark stains).
 * - Sunk ~18–22% into the soil (`position.y = groundY + 0.18 * sy`), with 80% standing proud
 *   to catch sky light, warm village light spill, and GTAO contact shadows.
 * - Textured & tinted directly from the exact same KTX2 ground textures (`attachClutterPbrMaterial`)
 *   so brightness matches the surrounding gravel and fades smoothly into the PBR normal map.
 */
import * as THREE from 'three';
import { getTerrainHeight } from '@shared/terrainMath';
import { SEA_LEVEL, getHubMask, getRegionBlend, weightOf } from '@shared/worldTerrain';
import { getWaterSurfaceHeight } from '@shared/worldWater';
import { isUnderground } from '@shared/structurePlans';
import { isNearRoad } from '@shared/worldRoads';
import { terrainData } from '@shared/worldTerrainData';
import type { QualityTier } from '../core/QualityManager';

// 3 explicit size-class concentric rings around camera with smooth density/scale falloff:
// Class 0: Fine pebbles (2–6 cm diameter) in near ring 0.7..12 m
const FINE_CELL = 4;
const FINE_MAX_R = 12.0;
const FINE_FADE_START = 7.5;

// Class 1: Mid angular gravel (7–16 cm diameter) in mid ring 1.0..24 m
const MID_CELL = 6;
const MID_MAX_R = 30.0;
const MID_FADE_START = 18;

// Class 2: Larger hero cobbles (17–38 cm diameter) in outer ring 1.5..38 m
const LARGE_CELL = 10;
const LARGE_MAX_R = 60.0;
const LARGE_FADE_START = 36.0;

const TIER_DENSITY: Record<QualityTier, { finePerCell: number; midPerCell: number; largePerCell: number }> = {
  low: { finePerCell: 12, midPerCell: 6, largePerCell: 3 },
  medium: { finePerCell: 34, midPerCell: 22, largePerCell: 12 },
  high: { finePerCell: 68, midPerCell: 44, largePerCell: 22 },
};

function hash2(ix: number, iz: number, k: number, seed: number): number {
  let h = Math.imul(ix * 374761393 + iz * 668265263 + k * 1442695041 + seed * 1274126177, 1597334677);
  h ^= h >>> 15;
  h = Math.imul(h, 2246822519);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967295;
}

/** How much a point belongs to a bed of stones, 0..1. The ground shader paints gravel under the same beds (PbrTerrainMaterials, region 11). */
function stoneBed(x: number, z: number): number {
  const p = 0.5 + 0.25 * (Math.sin(x * 0.093 + 1.6 * Math.sin(z * 0.061)) + Math.sin(z * 0.117 + 1.3 * Math.sin(x * 0.047 + 2)));
  const t = Math.max(0, Math.min(1, (p - 0.42) / 0.36));
  return t * t * (3 - 2 * t);
}

/**
 * Builds a real 3D craggy stone volume (`height >= 0.58 * width`, Y spanning ~[-0.42 .. +0.78]).
 * Never double-squashed: proud irregular rock facets catch sky & lamp light cleanly.
 */
function buildVolumetricStoneGeometry(variant: number): THREE.BufferGeometry {
  const geo = variant === 2 ? new THREE.IcosahedronGeometry(1, 1) : new THREE.IcosahedronGeometry(1, 0);
  const pos = geo.attributes.position as THREE.BufferAttribute;

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    const a = Math.sin(x * (3.0 + variant * 1.3) + z * 2.8 + variant * 2.1);
    const b = Math.cos(y * 3.5 - x * 2.6 + z * (2.3 + variant * 0.9));
    const c = Math.sin((x + y) * 5.0 - z * 4.1 + variant);
    const crag = 1.0 + a * 0.22 + b * 0.16 + c * 0.09;

    x *= crag * (variant === 0 ? 1.12 : variant === 1 ? 0.92 : 1.16);
    z *= crag * (variant === 0 ? 0.90 : variant === 1 ? 1.14 : 0.94);
    // Real volumetric height (height >= 0.58 * width): underside gently flattened at -0.42, crown rises to +0.78
    y = y < 0 ? y * 0.44 : y * (variant === 0 ? 0.78 : variant === 1 ? 0.72 : 0.82) * crag;

    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  // Gently bias small pebble normals upward (~34%) so embedded ground stones share the terrain's
  // hemispherical sky/sun illumination and never read as dark silhouette blobs at noon!
  const norm = geo.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i < norm.count; i++) {
    const nx = norm.getX(i) * 0.66;
    const ny = norm.getY(i) * 0.66 + 0.34;
    const nz = norm.getZ(i) * 0.66;
    const len = Math.hypot(nx, ny, nz) || 1;
    norm.setXYZ(i, nx / len, ny / len, nz / len);
  }
  return geo;
}

export class GroundClutter {
  public readonly group = new THREE.Group();
  public readonly material: THREE.MeshStandardMaterial;

  private readonly meshes: THREE.InstancedMesh[] = [];
  private readonly seed: number;
  private tier: QualityTier = 'high';
  private lastCellX = Number.NaN;
  private lastCellZ = Number.NaN;
  private activeStoneCount = 0;

  private static readonly MAX_COUNTS = [3600, 4800, 2200] as const;
  /** Stones of a cell as they lie, whatever the camera does: x, y, z and the number they were drawn with. */
  private readonly cells = new Map<string, Float64Array>();

  constructor(seed: number) {
    this.seed = seed;
    this.group.name = 'GroundClutter_R11_Stones';

    this.material = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.86,
      metalness: 0.01,
    });

    for (let v = 0; v < 3; v++) {
      const geo = buildVolumetricStoneGeometry(v);
      const mesh = new THREE.InstancedMesh(geo, this.material, GroundClutter.MAX_COUNTS[v]);
      mesh.name = v === 0 ? 'R11_Pebbles_Fine' : v === 1 ? 'R11_Gravel_Mid' : 'R11_Cobbles_Large';
      mesh.count = 0;
      // Tiny ground gravel relies on GTAO + shader contact AO (no blocky CSM shadow blobs under 5 cm stones!)
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      this.meshes.push(mesh);
      this.group.add(mesh);
    }
  }

  public get stoneCount(): number {
    return this.activeStoneCount;
  }

  public setQualityTier(tier: QualityTier): void {
    if (this.tier === tier) return;
    this.tier = tier;
    this.lastCellX = Number.NaN;
    this.lastCellZ = Number.NaN;
  }

  public update(cameraPos: THREE.Vector3): void {
    if (cameraPos.y < SEA_LEVEL + 0.2) {
      this.setVisibleCountZero();
      return;
    }
    const cx = Math.floor(cameraPos.x / FINE_CELL);
    const cz = Math.floor(cameraPos.z / FINE_CELL);
    if (cx === this.lastCellX && cz === this.lastCellZ) return;

    this.lastCellX = cx;
    this.lastCellZ = cz;
    this.rebuildAround(cameraPos.x, cameraPos.z);
  }

  public forceRebuild(cameraPos: THREE.Vector3): void {
    this.lastCellX = Number.NaN;
    this.lastCellZ = Number.NaN;
    this.update(cameraPos);
  }

  private setVisibleCountZero(): void {
    if (this.activeStoneCount === 0) return;
    for (const m of this.meshes) m.count = 0;
    this.activeStoneCount = 0;
  }

  private rebuildAround(camX: number, camZ: number): void {
    const centerBlend = getRegionBlend(camX, camZ, this.seed);
    if (weightOf(centerBlend, '11') < 0.05 || getHubMask(camX, camZ) > 0.01) {
      this.setVisibleCountZero();
      return;
    }

    const { finePerCell, midPerCell, largePerCell } = TIER_DENSITY[this.tier];
    const counts = [0, 0, 0];
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    // Near-neutral 0..1 variation passed into mix(0.88, 1.16, instanceColor) in attachClutterPbrMaterial
    const tintMul = [
      new THREE.Color(0x948a84), // weathered grey-brown stone
      new THREE.Color(0xaaa098), // exact gravel match
      new THREE.Color(0x847a74), // darker pebble
      new THREE.Color(0xac928a), // warm red-brown earth-dusted stone
      new THREE.Color(0xc8bcb4), // sun-bleached dusty grey-brown stone
    ];

    const populateRing = (
      classIdx: 0 | 1 | 2,
      cellSize: number,
      minR: number,
      maxR: number,
      fadeStart: number,
      perCell: number,
      minRadiusM: number,
      maxRadiusM: number,
      saltOffset: number,
    ): void => {
      const cCx = Math.floor(camX / cellSize);
      const cCz = Math.floor(camZ / cellSize);
      const rCells = Math.ceil(maxR / cellSize);
      const maxCap = GroundClutter.MAX_COUNTS[classIdx];

      for (let dz = -rCells; dz <= rCells; dz++) {
        for (let dx = -rCells; dx <= rCells; dx++) {
          const gx = cCx + dx;
          const gz = cCz + dz;
          const cMinX = gx * cellSize;
          const cMinZ = gz * cellSize;
          const cMidX = cMinX + cellSize * 0.5;
          const cMidZ = cMinZ + cellSize * 0.5;

          if (Math.hypot(cMidX - camX, cMidZ - camZ) > maxR + cellSize * 0.75) continue;
          if (terrainData.isActive && !terrainData.hasTileAtWorld(cMidX, cMidZ)) continue;

          const r11 = weightOf(getRegionBlend(cMidX, cMidZ, this.seed), '11');
          if (r11 < 0.25) continue;

          const nTarget = Math.round(perCell * Math.min(1, r11 * 1.25));
          const stones = this.stonesOf(classIdx, gx, gz, cellSize, nTarget, saltOffset);
          for (let q = 0; q < stones.length; q += 4) {
            const x = stones[q];
            const y = stones[q + 1];
            const z = stones[q + 2];
            const i = stones[q + 3];

            const dist = Math.hypot(x - camX, z - camZ);
            if (dist < minR || dist > maxR) continue;
            // Smooth stochastic density falloff in outer third of each ring (zero hard ring boundary!)
            const fade = dist <= fadeStart ? 1.0 : Math.max(0, 1.0 - (dist - fadeStart) / (maxR - fadeStart));
            const fadeSmooth = fade * fade * (3 - 2 * fade);
            if (fade < 0.99 && hash2(gx + saltOffset, gz + saltOffset, i * 17 + 9, this.seed) > 0.25 + 0.75 * fadeSmooth) {
              continue;
            }

            if (counts[classIdx] >= maxCap) continue;

            const rSize = hash2(gx + saltOffset, gz + saltOffset, i * 7 + 3, this.seed);
            const radiusM = minRadiusM + Math.pow(rSize, 1.25) * (maxRadiusM - minRadiusM);
            const scaleFade = 0.45 + 0.55 * fadeSmooth;
            const sx = radiusM * (0.85 + hash2(gx + saltOffset, gz + saltOffset, i * 7 + 4, this.seed) * 0.36) * scaleFade;
            const sy = radiusM * (0.76 + hash2(gx + saltOffset, gz + saltOffset, i * 7 + 5, this.seed) * 0.28) * scaleFade;
            const sz = radiusM * (0.85 + hash2(gx + saltOffset, gz + saltOffset, i * 7 + 6, this.seed) * 0.36) * scaleFade;
            if (sx < 0.008) continue;

            // Sunk ~18-22% into soil
            dummy.position.set(x, y + sy * 0.17, z);
            dummy.rotation.set(
              (hash2(gx + saltOffset, gz + saltOffset, i * 11 + 2, this.seed) - 0.5) * 0.42,
              hash2(gx + saltOffset, gz + saltOffset, i * 11 + 3, this.seed) * Math.PI * 2,
              (hash2(gx + saltOffset, gz + saltOffset, i * 11 + 4, this.seed) - 0.5) * 0.42,
            );
            dummy.scale.set(sx, sy, sz);
            dummy.updateMatrix();

            const idx = counts[classIdx]++;
            this.meshes[classIdx].setMatrixAt(idx, dummy.matrix);

            const cPick = Math.floor(hash2(gx + saltOffset, gz + saltOffset, i * 13 + 5, this.seed) * tintMul.length);
            const shade = 0.88 + hash2(gx + saltOffset, gz + saltOffset, i * 13 + 6, this.seed) * 0.24;
            color.copy(tintMul[cPick]).multiplyScalar(shade);
            this.meshes[classIdx].setColorAt(idx, color);
          }
        }
      }
    };

    // Class 0: Fine pebbles (2–6 cm diameter, radius 0.012..0.032 m)
    populateRing(0, FINE_CELL, 0.75, FINE_MAX_R, FINE_FADE_START, finePerCell, 0.014, 0.036, 0);
    // Class 1: Mid angular gravel (7–16 cm diameter, radius 0.035..0.082 m)
    populateRing(1, MID_CELL, 1.05, MID_MAX_R, MID_FADE_START, midPerCell, 0.035, 0.105, 317);
    // Class 2: Larger hero cobbles (17–38 cm diameter, radius 0.085..0.190 m)
    populateRing(2, LARGE_CELL, 1.55, LARGE_MAX_R, LARGE_FADE_START, largePerCell, 0.09, 0.32, 733);

    let total = 0;
    for (let v = 0; v < 3; v++) {
      const m = this.meshes[v];
      m.count = counts[v];
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      total += counts[v];
    }
    this.activeStoneCount = total;
  }

  private stonesOf(classIdx: number, gx: number, gz: number, cell: number, n: number, salt: number): Float64Array {
    const key = `${classIdx}_${gx}_${gz}_${n}`;
    const hit = this.cells.get(key);
    if (hit) return hit;
    const out: number[] = [];
    for (let i = 0; i < n; i++) {
      const x = (gx + hash2(gx + salt, gz + salt, i * 7 + 1, this.seed)) * cell;
      const z = (gz + hash2(gx + salt, gz + salt, i * 7 + 2, this.seed)) * cell;
      // most stones lie in beds, a few are strewn between them
      if (hash2(gx + salt, gz + salt, i * 19 + 3, this.seed) > 0.16 + 0.84 * stoneBed(x, z)) continue;
      if (isNearRoad(x, z) || isUnderground(x, z)) continue;
      if (terrainData.isActive && !terrainData.hasTileAtWorld(x, z)) continue;
      const y = getTerrainHeight(x, z, this.seed);
      if (y < Math.max(SEA_LEVEL + 0.3, getWaterSurfaceHeight(x, z) + 0.2)) continue;
      out.push(x, y, z, i);
    }
    if (this.cells.size > 3000) this.cells.clear();
    const stones = Float64Array.from(out);
    this.cells.set(key, stones);
    return stones;
  }

  public dispose(): void {
    for (const m of this.meshes) {
      m.geometry.dispose();
      m.dispose();
    }
    this.material.dispose();
  }
}
