/**
 * Phase 2A Far-Horizon Terrain Mesh (`2.3 km .. 9.5 / 15 / 21.5 km`).
 *
 * Renders the wider Aurelia archipelago beyond `TerrainBuilder`'s 2.7 km near-chunk
 * visibility radius directly from the already-loaded 32 m macro heightmap (`terrainData`):
 * - Single continuous polar-annulus mesh (1 draw call, ~5k–17k tris depending on tier)
 *   with ZERO cracks between rings and ZERO extra network/disk I/O.
 * - Snapped in world space to 240 m (`CHUNK_SIZE`) steps so vertices never swim or pop.
 * - Smooth vertical tuck inside the `2.28–2.78 km` overlap band hides cleanly beneath near
 *   chunks & their 45 m skirts while seamlessly continuing continents, peaks, and ocean
 *   out to the horizon.
 * - Uses the exact same `sampleTerrainGroundColor` biome shading and `SceneMaterialPatcher`
 *   sky-coupled aerial perspective so far mountains match near terrain seamlessly.
 */
import * as THREE from 'three';
import { CHUNK_SIZE, TERRAIN_BOUNDS } from '@shared/worldGrid';
import { SEA_LEVEL, getCoastDistance, getHubMask, getRegionBlend } from '@shared/worldTerrain';
import { terrainData } from '@shared/worldTerrainData';
import type { QualityManager, QualityProfile } from '../core/QualityManager';
import { computeTerrainPbrMetaAndRegion, sampleTerrainGroundColor } from './TerrainBuilder';
import type { WaterSystem } from './WaterSystem';

const INNER_RADIUS = 2280;
const OVERLAP_END_RADIUS = 2820;
const OVERLAP_DROP_METERS = 18;
const SNAP_STEP = CHUNK_SIZE; // 240 m
const NORMAL_EPS = 48;

/** Sea bed under the far ocean; the water surface itself is `WaterSystem.createFarSurface`. */
const C_FAR_SEABED = new THREE.Color(0x5d6258);
const OPEN_SEA_DEPTH = 40;

export class FarHorizonTerrain {
  public readonly group = new THREE.Group();
  public readonly material: THREE.MeshStandardMaterial;

  private readonly seed: number;
  private mesh: THREE.Mesh | null = null;
  private sea: THREE.Mesh | null = null;
  private maxDist: number;
  private rings: number;
  private angularSegments: number;
  private lastSnapX = Number.NaN;
  private lastSnapZ = Number.NaN;

  constructor(seed: number, qualityManager: QualityManager, private readonly water: WaterSystem) {
    this.seed = seed;
    this.group.name = 'FarHorizonTerrain';
    this.material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.02,
    });

    const p = qualityManager.profile;
    this.maxDist = p.farHorizonMaxDist;
    this.rings = p.farHorizonRings;
    this.angularSegments = this.segmentsFor(p);

    qualityManager.onChange((profile) => {
      const nextSegs = this.segmentsFor(profile);
      if (
        profile.farHorizonMaxDist !== this.maxDist ||
        profile.farHorizonRings !== this.rings ||
        nextSegs !== this.angularSegments
      ) {
        this.maxDist = profile.farHorizonMaxDist;
        this.rings = profile.farHorizonRings;
        this.angularSegments = nextSegs;
        // Force rebuild on next update
        this.lastSnapX = Number.NaN;
        this.lastSnapZ = Number.NaN;
      }
    });
  }

  private segmentsFor(profile: QualityProfile): number {
    if (profile.tier === 'low') return 128;
    if (profile.tier === 'medium') return 160;
    return 192;
  }

  private sampleMacroY(x: number, z: number): number {
    if (
      x < TERRAIN_BOUNDS.minX ||
      x > TERRAIN_BOUNDS.maxX ||
      z < TERRAIN_BOUNDS.minZ ||
      z > TERRAIN_BOUNDS.maxZ
    ) {
      return SEA_LEVEL - OPEN_SEA_DEPTH;
    }
    return terrainData.sampleMacroHeight(x, z);
  }

  /** Rebuild in progress (yields after every ring); the previous annulus stays on screen until it is done. */
  private job: Generator<void, void, void> | null = null;

  private *rebuild(centerX: number, centerZ: number): Generator<void, void, void> {
    const rings = this.rings;
    const segs = this.angularSegments;
    const ringCount = rings + 1;
    const vertCount = ringCount * (segs + 1);

    const positions = new Float32Array(vertCount * 3);
    const normals = new Float32Array(vertCount * 3);
    const colors = new Float32Array(vertCount * 3);
    const pbrMeta = new Float32Array(vertCount * 4);
    const pbrRegion = new Float32Array(vertCount * 4);
    const indices: number[] = [];
    const seaPos = new Float32Array(vertCount * 3);
    const seaDepth = new Float32Array(vertCount);
    const seaIndices: number[] = [];

    // Geometric radial spacing: fine (~120 m) near 2.3 km overlap, expanding smoothly to far horizon
    const radii = new Float32Array(ringCount);
    const ratio = this.maxDist / INNER_RADIUS;
    for (let r = 0; r <= rings; r++) {
      const t = r / rings;
      radii[r] = INNER_RADIUS * Math.pow(ratio, t);
    }

    const col = new THREE.Color();

    let vi = 0;
    for (let r = 0; r <= rings; r++) {
      const rad = radii[r];
      // Smooth tuck beneath near chunks inside [INNER_RADIUS .. OVERLAP_END_RADIUS] -> zero seam or Z-fighting
      let overlapDrop = 0;
      if (rad < OVERLAP_END_RADIUS) {
        const u = Math.max(0, Math.min(1, (OVERLAP_END_RADIUS - rad) / (OVERLAP_END_RADIUS - INNER_RADIUS)));
        overlapDrop = u * u * (3 - 2 * u) * OVERLAP_DROP_METERS;
      }

      for (let s = 0; s <= segs; s++) {
        const ang = (s / segs) * Math.PI * 2;
        const x = centerX + Math.cos(ang) * rad;
        const z = centerZ + Math.sin(ang) * rad;

        const rawY = this.sampleMacroY(x, z);
        const isSea = rawY <= SEA_LEVEL;

        let y: number;
        let nx: number;
        let ny: number;
        let nz: number;

        let meta: [number, number, number, number] = [0, 0, 0, 0];
        let reg: [number, number, number, number] = [0, 0, 0, 0];
        if (isSea) {
          // Shallow on purpose: a deep vertex would pull the coastline of a 120+ m cell far inland (real depth is in seaDepth)
          y = SEA_LEVEL - 3 - overlapDrop;
          nx = 0;
          ny = 1;
          nz = 0;
          col.copy(C_FAR_SEABED);
        } else {
          // Depth precision is ~2.5 m at 5 km: lift low coasts a little so they do not flicker against the water plane
          const beyond = Math.max(0, rad - OVERLAP_END_RADIUS);
          y = rawY - overlapDrop + Math.min(2.5, beyond * 0.014) + Math.min(3.5, beyond * 0.0012);
          const hx1 = this.sampleMacroY(x + NORMAL_EPS, z);
          const hx0 = this.sampleMacroY(x - NORMAL_EPS, z);
          const hz1 = this.sampleMacroY(x, z + NORMAL_EPS);
          const hz0 = this.sampleMacroY(x, z - NORMAL_EPS);
          const gx = (hx1 - hx0) / (2 * NORMAL_EPS);
          const gz = (hz1 - hz0) / (2 * NORMAL_EPS);
          const il = 1 / Math.hypot(gx, 1, gz);
          nx = -gx * il;
          ny = il;
          nz = -gz * il;
          const slopeDeg = (Math.acos(Math.min(1, ny)) * 180) / Math.PI;
          const blend = getRegionBlend(x, z, this.seed);
          const hubM = getHubMask(x, z);
          const coastW = getCoastDistance(x, z, this.seed);
          sampleTerrainGroundColor(x, z, rawY, slopeDeg, this.seed, blend, hubM, coastW, col);
          const pbr = computeTerrainPbrMetaAndRegion(x, z, rawY, blend, hubM, coastW, this.seed, false);
          meta = pbr.meta;
          reg = pbr.region;
        }

        seaPos[vi * 3] = x;
        seaPos[vi * 3 + 1] = SEA_LEVEL - overlapDrop * 0.12;
        seaPos[vi * 3 + 2] = z;
        seaDepth[vi] = Math.max(0, SEA_LEVEL - rawY);
        positions[vi * 3] = x;
        positions[vi * 3 + 1] = y;
        positions[vi * 3 + 2] = z;
        normals[vi * 3] = nx;
        normals[vi * 3 + 1] = ny;
        normals[vi * 3 + 2] = nz;
        colors[vi * 3] = col.r;
        colors[vi * 3 + 1] = col.g;
        colors[vi * 3 + 2] = col.b;
        pbrMeta[vi * 4] = meta[0];
        pbrMeta[vi * 4 + 1] = meta[1];
        pbrMeta[vi * 4 + 2] = meta[2];
        pbrMeta[vi * 4 + 3] = meta[3];
        pbrRegion[vi * 4] = reg[0];
        pbrRegion[vi * 4 + 1] = reg[1];
        pbrRegion[vi * 4 + 2] = reg[2];
        pbrRegion[vi * 4 + 3] = reg[3];
        vi++;
      }
      yield;
    }

    const rowStride = segs + 1;
    for (let r = 0; r < rings; r++) {
      for (let s = 0; s < segs; s++) {
        const a = r * rowStride + s;
        const b = a + 1;
        const c = a + rowStride;
        const d = c + 1;
        // Upward-facing winding (+Y normal)
        const wet = [a, b, c, d].filter((i) => seaDepth[i] > 0).length;
        // No bed under open water: the far water shades its own bed, so drawing one would only be overdraw
        if (wet < 4) indices.push(a, b, c, b, d, c);
        if (wet > 0) seaIndices.push(a, b, c, b, d, c);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('aPbrMeta', new THREE.BufferAttribute(pbrMeta, 4));
    geo.setAttribute('aPbrRegion', new THREE.BufferAttribute(pbrRegion, 4));
    geo.setIndex(indices);
    geo.computeBoundingSphere();

    if (this.mesh) {
      this.group.remove(this.mesh);
      this.mesh.geometry.dispose();
    }
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.name = 'FarHorizonTerrain.Annulus';
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.frustumCulled = false;
    this.group.add(this.mesh);

    if (this.sea) {
      this.group.remove(this.sea);
      this.sea.geometry.dispose();
    }
    this.sea = this.water.createFarSurface(seaPos, seaDepth, seaIndices);
    this.sea.name = 'FarHorizonTerrain.Sea';
    this.group.add(this.sea);
  }

  /** `budgetMs`: time the rebuild may take in this call (the game loop spreads it over frames; jumps and QA build at once). */
  public update(cameraPos: THREE.Vector3, budgetMs = Infinity): void {
    // Hide above-water far terrain when camera is deep underwater (e.g. S3)
    const underwater = cameraPos.y < SEA_LEVEL - 2.0;
    this.group.visible = !underwater;
    if (underwater || !terrainData.isActive) return;

    const snapX = Math.round(cameraPos.x / SNAP_STEP) * SNAP_STEP;
    const snapZ = Math.round(cameraPos.z / SNAP_STEP) * SNAP_STEP;
    if (snapX !== this.lastSnapX || snapZ !== this.lastSnapZ) {
      this.lastSnapX = snapX;
      this.lastSnapZ = snapZ;
      this.job = this.rebuild(snapX, snapZ);
    }
    const job = this.job;
    if (!job) return;
    const t0 = performance.now();
    while (!job.next().done) {
      if (performance.now() - t0 > budgetMs) return;
    }
    this.job = null;
  }

  public dispose(): void {
    if (this.mesh) {
      this.group.remove(this.mesh);
      this.mesh.geometry.dispose();
      this.mesh = null;
    }
    if (this.sea) {
      this.group.remove(this.sea);
      this.sea.geometry.dispose();
      this.sea = null;
    }
    this.material.dispose();
  }
}
