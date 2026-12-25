/**
 * Streaming terrain for the whole continent.
 *
 * The world is cut into 240 m chunks. Each chunk is built on demand around the camera at one of three levels
 * of detail (fine near the player, coarse far away) with skirts hiding the cracks between levels. Each chunk
 * also owns its water mesh and its scatter (trees, rocks, ...) mesh. Vertex colours come from the region
 * palettes (blended across region borders); the hand-authored Hub City keeps its own surface colours.
 */
import * as THREE from 'three';
import { PALETTE } from '@shared/constants';
import { fbm2D } from '@shared/rng';
import { getSurfaceKind, getTerrainHeight, getVisualTerrainHeight } from '@shared/terrainMath';
import type { RegionId } from '@shared/regions';
import { CHUNK_SIZE, TERRAIN_BOUNDS } from '@shared/worldGrid';
import { WORLD_SCALE, unscaleHeight } from '@shared/worldGrid';
import { SEA_LEVEL, dominantOf, getCoastDistance, getHubMask, getRegionBlend, getSeaRegionAt, weightOf, type RegionBlend } from '@shared/worldTerrain';
import { terrainData } from '@shared/worldTerrainData';
import { isNearRoad } from '@shared/worldRoads';
import { WORLD_SITES } from '@shared/worldSites';
import type { TextureSet } from '../textures/PainterlyTextures';
import type { WaterSystem } from './WaterSystem';
import { sampleTreeCanopyDensity } from './WorldScatter';

// ---------------------------------------------------------------------------------------------
// Palettes
// ---------------------------------------------------------------------------------------------

interface Palette {
  a: THREE.Color;
  b: THREE.Color;
  rock: THREE.Color;
  /** Slope (degrees) above which the rock colour takes over. */
  rockSlope: number;
  snowLine?: number;
}

const pal = (a: number, b: number, rock: number, rockSlope: number, snowLine?: number): Palette => ({
  a: new THREE.Color(a),
  b: new THREE.Color(b),
  rock: new THREE.Color(rock),
  rockSlope,
  snowLine,
});

const PALETTES: Record<RegionId, Palette> = {
  '1': pal(PALETTE.grass[0], PALETTE.grass[1], 0x9a9488, 38),
  '2': pal(0x4a9448, 0x3a8042, 0x6f7568, 36),
  '3': pal(0x4a3a60, 0x3a2f52, 0x2a2438, 30),
  '4': pal(0x8a7f74, 0x756b62, 0x5f5750, 28, 145),
  '5': pal(0x9aa0aa, 0x8590a0, 0x6c727e, 26, 150),
  '6': pal(0xd8c690, 0xcfe0b8, 0x8a8678, 40),
  '6b': pal(0xcdbf94, 0xb8b6a0, 0x6a6a66, 40),
  '7': pal(0xb7c45a, 0x9fb64e, 0x9a9484, 40),
  '8': pal(0x5b7a3a, 0x486a3a, 0x6a5a40, 40),
  '9': pal(0x8fbf6a, 0x7fb062, 0xb9b2a0, 24),
  '10': pal(0x3c312e, 0x55302a, 0x241c1a, 30),
  '11': pal(0xb0733d, 0x9c6a3a, 0x7a5a44, 34),
  '12': pal(0xa59b8a, 0x8f8576, 0x726a5e, 26),
  '13': pal(0x3c6b48, 0x2f5a45, 0x5a6a60, 34),
  '14': pal(0x5a4a44, 0x6a5048, 0x3a2e2c, 32),
  '15': pal(0xb8c47a, 0x9cbc6a, 0x9a9488, 38),
  '16': pal(0x7a6a3a, 0x6a5a34, 0x4a4030, 30),
  '17': pal(0xeef6ff, 0xd6e8f8, 0xa9b6c4, 34),
  '18': pal(0x78b858, 0x92c866, 0x9a9a8c, 38),
  '19': pal(0xd0743d, 0xe28f55, 0xa8603a, 34),
  '20': pal(0x2f8a3f, 0x3f9f4a, 0x5a6a4a, 36),
  '21': pal(0x7f9a63, 0x8a8f6c, 0x77746a, 30),
};

const C_SAND = new THREE.Color(0xedd49a);
const C_ICE_SHORE = new THREE.Color(0xdfeaf2);
const C_SNOW = new THREE.Color(0xf4f8ff);
const C_ICE = new THREE.Color(0xa9d6f0);
const C_SEABED_SHALLOW = new THREE.Color(0xd8c690);
const C_SEABED_DEEP = new THREE.Color(0x2a5078);
const C_CORAL_SAND = new THREE.Color(0xbfe6d0);
const C_LAVA = new THREE.Color(0xff6a1f);
const C_SCORCH = new THREE.Color(0x2a1f1c);
const C_MUD = new THREE.Color(0x6d5a3c);

const C_PLAZA = new THREE.Color(0xefe0cb);
const C_COBBLE = new THREE.Color(0xd6c7b5);
const C_DIRT = new THREE.Color(0xc89f72);
const C_WHEAT = new THREE.Color(PALETTE.wheat);
const C_MOSS = new THREE.Color(0x7ca654);
const C_BED = new THREE.Color(0x4c7491);
const C_GRASS1 = new THREE.Color(PALETTE.grass[0]);
const C_GRASS2 = new THREE.Color(PALETTE.grass[1]);
const C_SAND_HUB = new THREE.Color(0xedd49a);

const tmp = new THREE.Color();
const tmp2 = new THREE.Color();

const ALL_SETTLEMENT_ANCHORS: ReadonlyArray<{ x: number; z: number; r: number }> = WORLD_SITES.filter(
  (s) => s.id !== 'site_hub',
).map((s) => ({
  x: s.x,
  z: s.z,
  r: Math.max(s.kind === 'town' ? 155 : 95, (s.flatRadius ?? 65) * 1.45),
}));

export interface TerrainPbrVertexAttribs {
  meta: [number, number, number, number];
  region: [number, number, number, number];
}

/**
 * Computes Phase 3B full-continent per-vertex PBR metadata for all 20 surface & sea regions:
 * - `meta`:   (pbrGroundMask, moisture, pathOrSiteBlend, mtnErosionMask)
 * - `region`: (treeCanopyDensity, coastFactor, 0, 0)
 * Hub City (`hubMask > 0.01`) stays 100% untouched (`0.0000 m` height, hand-authored paving).
 */
export function computeTerrainPbrMetaAndRegion(
  x: number,
  z: number,
  yWorld: number,
  blend: RegionBlend,
  hubMask: number,
  coastWorld: number,
  seed: number,
  includeTreeDensity = true,
): TerrainPbrVertexAttribs {
  if (hubMask >= 0.99) {
    return { meta: [0, 0, 0, 0], region: [0, 0, 0, 0] };
  }
  const pbrGroundW = Math.max(0, Math.min(1, 1 - hubMask * 1.15));

  // Universal gradient-driven mountain erosion mask (exact elevation threshold applied per biome in shader:
  // 30 m on arctic fjord walls [17], 150 m on other mountains — never activates underwater or on flat plains!)
  const w17 = weightOf(blend, '17');
  const mtnMin = w17 > 0.35 ? 25 : 145;
  const mtnPeakMask = yWorld > mtnMin ? Math.max(0, Math.min(1, (yWorld - mtnMin) / 95)) * pbrGroundW : 0;

  const moist =
    terrainData.isActive && terrainData.hasTileAtWorld(x, z)
      ? terrainData.sampleGameplayMoisture(x, z)
      : 0.24;

  // Compacted dusty gravel / leaf-litter trail blend around roads, paths, towns & landmark pads
  let roadBlend = 0;
  if (yWorld >= SEA_LEVEL - 0.1 && pbrGroundW > 0.05) {
    if (isNearRoad(x, z)) {
      roadBlend = 1.0;
    } else {
      let hits = 0;
      if (isNearRoad(x + 8, z)) hits++;
      if (isNearRoad(x - 8, z)) hits++;
      if (isNearRoad(x, z + 8)) hits++;
      if (isNearRoad(x, z - 8)) hits++;
      roadBlend = hits > 0 ? Math.min(0.65, hits * 0.22) : 0;
    }
    for (let i = 0; i < ALL_SETTLEMENT_ANCHORS.length; i++) {
      const a = ALL_SETTLEMENT_ANCHORS[i];
      const dx = x - a.x;
      const dz = z - a.z;
      if (dx * dx + dz * dz < a.r * a.r) {
        const s = 1 - Math.hypot(dx, dz) / a.r;
        roadBlend = Math.max(roadBlend, s * s * 0.72);
      }
    }
  }

  // Real tree-cluster canopy density from WorldScatter's deterministic 14 m cells (near chunks only)
  const dom = dominantOf(blend);
  const treeDens =
    includeTreeDensity && yWorld > SEA_LEVEL + 0.5 && hubMask < 0.1
      ? sampleTreeCanopyDensity(x, z, seed, dom)
      : 0;

  const coastDesign = coastWorld / WORLD_SCALE;
  const yDesign = unscaleHeight(yWorld);
  let coastFactor = 0;
  if (coastDesign < 55 && yDesign < 2.6 && coastDesign > -14) {
    coastFactor = 1 - Math.min(1, Math.max(0, (coastDesign - 8) / 47));
  }

  return {
    meta: [pbrGroundW, moist, roadBlend, mtnPeakMask],
    region: [treeDens, coastFactor, 0, 0],
  };
}

/** Colour of one region's ground at a point. Writes into `out`. Exported so FarHorizonTerrain matches seamlessly. */
export function sampleTerrainGroundColor(
  x: number,
  z: number,
  yWorld: number,
  slopeDeg: number,
  seed: number,
  blend: RegionBlend,
  hubMask: number,
  coastWorld: number,
  out: THREE.Color,
): void {
  groundColor(x, z, yWorld, slopeDeg, seed, blend, hubMask, coastWorld, out);
}

/** Colour of one region's ground at a point. Writes into `out`. */
function regionGround(
  id: RegionId,
  x: number,
  z: number,
  y: number,
  slopeDeg: number,
  coast: number,
  n1: number,
  n2: number,
  out: THREE.Color,
): void {
  const p = PALETTES[id];
  out.copy(p.a).lerp(p.b, n1);

  if (id === '8' && n2 > 0.55) out.lerp(C_MUD, (n2 - 0.55) * 1.6);
  if (id === '17' && n2 > 0.6) out.lerp(C_ICE, Math.min(1, (n2 - 0.6) * 4));
  if (id === '19') out.offsetHSL(0, 0, Math.sin(x * 0.03 + z * 0.012) * 0.03);
  if (id === '10' && y < 1.6) out.lerp(C_SCORCH, 0.6);

  if (p.snowLine !== undefined && y > p.snowLine) out.lerp(C_SNOW, Math.min(1, (y - p.snowLine) / 30));

  const rockT = Math.min(1, Math.max(0, (slopeDeg - p.rockSlope) / 10));
  if (rockT > 0) out.lerp(p.rock, rockT);

  // beach band around the coastline
  if (coast < 55 && y < 2.4 && coast > -12) {
    const t = 1 - Math.min(1, Math.max(0, (coast - 8) / 47));
    out.lerp(id === '17' ? C_ICE_SHORE : C_SAND, t);
  }
}

/** Hand-authored hub surface colours (same as the original builder). */
function hubGround(x: number, z: number, y: number, n: number, stain: number, out: THREE.Color): void {
  const kind = getSurfaceKind(x, z);
  if (kind === 'riverbed') out.copy(C_BED);
  else if (kind === 'plaza') out.copy(C_PLAZA).offsetHSL(0, 0, (n - 0.5) * 0.045);
  else if (kind === 'cobble') {
    out.copy(C_COBBLE).offsetHSL(0, 0, (n - 0.5) * 0.07);
    if (stain > 0.62) out.lerp(C_DIRT, (stain - 0.62) * 0.65);
    if (Math.abs(x) > 128 || z > 62) out.lerp(C_MOSS, 0.2);
  } else if (kind === 'dirt') {
    out.copy(C_DIRT).offsetHSL(0, 0, (n - 0.5) * 0.07);
    if (stain > 0.58) out.lerp(C_GRASS1, (stain - 0.58) * 0.7);
  } else if (kind === 'wheat') out.copy(C_WHEAT).offsetHSL(0, 0, (n - 0.5) * 0.08);
  else if (kind === 'sand') out.copy(C_SAND_HUB);
  else {
    out.copy(C_GRASS1).lerp(C_GRASS2, n);
    if (stain < 0.32) out.lerp(C_DIRT, (0.32 - stain) * 0.55);
  }
  if (y < -0.2 && y > -2.2) out.multiplyScalar(0.84);
}

function groundColor(x: number, z: number, yWorld: number, slopeDeg: number, seed: number, blend: RegionBlend, hubMask: number, coastWorld: number, out: THREE.Color): void {
  // palettes, snow lines, beach bands... are authored in design space (1000 m cells), so measure them there
  const y = unscaleHeight(yWorld);
  const coast = coastWorld / WORLD_SCALE;
  const n1 = fbm2D(x * 0.03, z * 0.03, seed + 5, 2);
  const n2 = fbm2D(x * 0.08, z * 0.08, seed + 29, 2);

  // under water: sea floor
  if (y < SEA_LEVEL - 0.05) {
    const dominant = dominantOf(blend);
    let lavaW = 0;
    for (let i = 0; i < 4; i++) if (blend.ids[i] === '10') lavaW += blend.w[i];
    if (lavaW > 0.5 && coast > 0) {
      out.copy(C_LAVA);
      return;
    }
    const depth = Math.min(1, (SEA_LEVEL - y) / 14);
    out.copy(C_SEABED_SHALLOW).lerp(C_SEABED_DEEP, Math.sqrt(depth));
    if (coast < 0 && getSeaRegionAt(x, z) === '6' && y > -6.5) out.lerp(C_CORAL_SAND, 0.7 * (1 - depth));
    else if (dominant === '8') out.lerp(C_MUD, 0.6);
    if (hubMask > 0.5) {
      hubGround(x, z, yWorld, n1, n2, tmp2);
      out.copy(tmp2);
    }
    return;
  }

  out.setRGB(0, 0, 0);
  let wsum = 0;
  for (let i = 0; i < 4; i++) {
    const w = blend.w[i];
    if (w < 0.02) continue;
    regionGround(blend.ids[i], x, z, y, slopeDeg, coast, n1, n2, tmp);
    out.r += tmp.r * w;
    out.g += tmp.g * w;
    out.b += tmp.b * w;
    wsum += w;
  }
  if (wsum > 0) out.multiplyScalar(1 / wsum);

  if (hubMask > 0) {
    hubGround(x, z, yWorld, n1, n2, tmp2);
    out.lerp(tmp2, hubMask);
  }
}

// ---------------------------------------------------------------------------------------------
// Chunk geometry
// ---------------------------------------------------------------------------------------------

/** Terrain surface of one chunk at the given step (m). `step` must divide CHUNK_SIZE.
 * `coarserMask` bits (1=N, 2=E, 4=S, 8=W) indicate edges bordering a coarser LOD chunk;
 * intermediate vertices on those edges are linearly stitched to the coarser neighbor's stride
 * (`coarseStride` = 2 for 15->30 m, 3 for 5->15 m, 6 for 2.5->15 m) to eliminate 1 px T-junction dots!
 */
export function buildTerrainChunkGeometry(
  cx: number,
  cz: number,
  step: number,
  seed: number,
  coarserMask = 0,
  coarseStride = 1,
): THREE.BufferGeometry {
  const job = terrainChunkGeometryJob(cx, cz, step, seed, coarserMask, coarseStride);
  for (;;) {
    const r = job.next();
    if (r.done) return r.value;
  }
}

/** Same as `buildTerrainChunkGeometry`, but yields after every grid row so the caller can spread one chunk over several frames. */
export function* terrainChunkGeometryJob(
  cx: number,
  cz: number,
  step: number,
  seed: number,
  coarserMask = 0,
  coarseStride = 1,
): Generator<void, THREE.BufferGeometry, void> {
  const x0 = cx * CHUNK_SIZE;
  const z0 = cz * CHUNK_SIZE;
  const cells = Math.round(CHUNK_SIZE / step);
  const n = cells + 1;
  const m = cells + 3; // height grid with a 1-cell margin for border normals

  const hs = new Float32Array(m * m);
  // Near LODs (2.5m / 5m) always sample strict 8 m tiles; far visual LODs (15m / 30m) may use 32 m macro while tiles stream.
  const heightFn = step <= 5 ? getTerrainHeight : getVisualTerrainHeight;
  for (let r = 0; r < m; r++) {
    const z = z0 + (r - 1) * step;
    for (let c = 0; c < m; c++) hs[r * m + c] = heightFn(x0 + (c - 1) * step, z, seed);
    if ((r & 3) === 3) yield;
  }

  // deep enough to cover any height mismatch with a neighbouring chunk of the next coarser LOD
  const skirt = step >= 30 ? 45 : step >= 15 ? 28 : step >= 5 ? 14 : 8;
  const perim = cells * 4;
  const vertCount = n * n + perim * 2;
  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const colors = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const pbrMeta = new Uint8Array(vertCount * 4);
  const pbrRegion = new Uint8Array(vertCount * 4);
  const col = new THREE.Color();
  const toU8 = (v: number): number => Math.max(0, Math.min(255, Math.round(v * 255)));

  const writeVertex = (
    vi: number,
    x: number,
    y: number,
    z: number,
    nx: number,
    ny: number,
    nz: number,
    c: THREE.Color,
    meta: [number, number, number, number],
    reg: [number, number, number, number],
  ): void => {
    positions[vi * 3] = x;
    positions[vi * 3 + 1] = y;
    positions[vi * 3 + 2] = z;
    normals[vi * 3] = nx;
    normals[vi * 3 + 1] = ny;
    normals[vi * 3 + 2] = nz;
    colors[vi * 3] = c.r;
    colors[vi * 3 + 1] = c.g;
    colors[vi * 3 + 2] = c.b;
    uvs[vi * 2] = x / 800;
    uvs[vi * 2 + 1] = z / 930;
    pbrMeta[vi * 4] = toU8(meta[0]);
    pbrMeta[vi * 4 + 1] = toU8(meta[1]);
    pbrMeta[vi * 4 + 2] = toU8(meta[2]);
    pbrMeta[vi * 4 + 3] = toU8(meta[3]);
    pbrRegion[vi * 4] = toU8(reg[0]);
    pbrRegion[vi * 4 + 1] = toU8(reg[1]);
    pbrRegion[vi * 4 + 2] = toU8(reg[2]);
    pbrRegion[vi * 4 + 3] = toU8(reg[3]);
  };

  const vertexInfo = (r: number, c: number): { x: number; y: number; z: number; nx: number; ny: number; nz: number } => {
    const x = x0 + c * step;
    const z = z0 + r * step;
    const hi = (r + 1) * m + (c + 1);
    const y = hs[hi];
    const gx = (hs[hi + 1] - hs[hi - 1]) / (2 * step);
    const gz = (hs[hi + m] - hs[hi - m]) / (2 * step);
    const il = 1 / Math.hypot(gx, 1, gz);
    return { x, y, z, nx: -gx * il, ny: il, nz: -gz * il };
  };

  // surface
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const v = vertexInfo(r, c);
      const blend = getRegionBlend(v.x, v.z, seed);
      const hubM = getHubMask(v.x, v.z);
      const slope = (Math.acos(Math.min(1, v.ny)) * 180) / Math.PI;
      const coastW = getCoastDistance(v.x, v.z, seed);
      groundColor(v.x, v.z, v.y, slope, seed, blend, hubM, coastW, col);
      const pbr = computeTerrainPbrMetaAndRegion(v.x, v.z, v.y, blend, hubM, coastW, seed, step <= 15);
      writeVertex(r * n + c, v.x, v.y, v.z, v.nx, v.ny, v.nz, col, pbr.meta, pbr.region);
    }
    yield;
  }

  // Exact T-junction stitching along edges bordering a coarser LOD chunk (zero 1 px sky dots, zero poke-out!)
  if (coarserMask !== 0 && coarseStride > 1) {
    const stitchLine = (idxAt: (k: number) => number): void => {
      for (let k0 = 0; k0 < cells; k0 += coarseStride) {
        const k1 = Math.min(cells, k0 + coarseStride);
        const a = idxAt(k0);
        const b = idxAt(k1);
        for (let k = k0 + 1; k < k1; k++) {
          const t = (k - k0) / (k1 - k0);
          const dst = idxAt(k);
          positions[dst * 3 + 1] = positions[a * 3 + 1] * (1 - t) + positions[b * 3 + 1] * t;
          const nx = normals[a * 3] * (1 - t) + normals[b * 3] * t;
          const ny = normals[a * 3 + 1] * (1 - t) + normals[b * 3 + 1] * t;
          const nz = normals[a * 3 + 2] * (1 - t) + normals[b * 3 + 2] * t;
          const invL = 1 / (Math.hypot(nx, ny, nz) || 1);
          normals[dst * 3] = nx * invL;
          normals[dst * 3 + 1] = ny * invL;
          normals[dst * 3 + 2] = nz * invL;
          colors[dst * 3] = colors[a * 3] * (1 - t) + colors[b * 3] * t;
          colors[dst * 3 + 1] = colors[a * 3 + 1] * (1 - t) + colors[b * 3 + 1] * t;
          colors[dst * 3 + 2] = colors[a * 3 + 2] * (1 - t) + colors[b * 3 + 2] * t;
          pbrMeta[dst * 4] = pbrMeta[a * 4] * (1 - t) + pbrMeta[b * 4] * t;
          pbrMeta[dst * 4 + 1] = pbrMeta[a * 4 + 1] * (1 - t) + pbrMeta[b * 4 + 1] * t;
          pbrMeta[dst * 4 + 2] = pbrMeta[a * 4 + 2] * (1 - t) + pbrMeta[b * 4 + 2] * t;
          pbrMeta[dst * 4 + 3] = pbrMeta[a * 4 + 3] * (1 - t) + pbrMeta[b * 4 + 3] * t;
          pbrRegion[dst * 4] = pbrRegion[a * 4] * (1 - t) + pbrRegion[b * 4] * t;
          pbrRegion[dst * 4 + 1] = pbrRegion[a * 4 + 1] * (1 - t) + pbrRegion[b * 4 + 1] * t;
          pbrRegion[dst * 4 + 2] = pbrRegion[a * 4 + 2] * (1 - t) + pbrRegion[b * 4 + 2] * t;
          pbrRegion[dst * 4 + 3] = pbrRegion[a * 4 + 3] * (1 - t) + pbrRegion[b * 4 + 3] * t;
        }
      }
    };
    if (coarserMask & 1) stitchLine((c) => 0 * n + c); // North (r=0)
    if (coarserMask & 2) stitchLine((r) => r * n + cells); // East (c=cells)
    if (coarserMask & 4) stitchLine((c) => cells * n + c); // South (r=cells)
    if (coarserMask & 8) stitchLine((r) => r * n + 0); // West (c=0)
  }

  const indices: number[] = [];
  for (let r = 0; r < cells; r++) {
    for (let c = 0; c < cells; c++) {
      const a = r * n + c;
      const b = a + 1;
      const d = a + n;
      const e = d + 1;
      indices.push(a, d, b, b, d, e);
    }
  }

  // Clean vertical downward skirts reading exact stitched border vertices (zero poke-out on steep slopes!)
  let vi = n * n;
  const borderIndices: number[] = [];
  for (let c = 0; c < cells; c++) borderIndices.push(0 * n + c);
  for (let r = 0; r < cells; r++) borderIndices.push(r * n + cells);
  for (let c = cells; c > 0; c--) borderIndices.push(cells * n + c);
  for (let r = cells; r > 0; r--) borderIndices.push(r * n + 0);

  const copyFromSurface = (dst: number, src: number, yOffset: number): void => {
    positions[dst * 3] = positions[src * 3];
    positions[dst * 3 + 1] = positions[src * 3 + 1] + yOffset;
    positions[dst * 3 + 2] = positions[src * 3 + 2];
    normals[dst * 3] = normals[src * 3];
    normals[dst * 3 + 1] = normals[src * 3 + 1];
    normals[dst * 3 + 2] = normals[src * 3 + 2];
    colors[dst * 3] = colors[src * 3];
    colors[dst * 3 + 1] = colors[src * 3 + 1];
    colors[dst * 3 + 2] = colors[src * 3 + 2];
    uvs[dst * 2] = uvs[src * 2];
    uvs[dst * 2 + 1] = uvs[src * 2 + 1];
    pbrMeta[dst * 4] = pbrMeta[src * 4];
    pbrMeta[dst * 4 + 1] = pbrMeta[src * 4 + 1];
    pbrMeta[dst * 4 + 2] = pbrMeta[src * 4 + 2];
    pbrMeta[dst * 4 + 3] = pbrMeta[src * 4 + 3];
    pbrRegion[dst * 4] = pbrRegion[src * 4];
    pbrRegion[dst * 4 + 1] = pbrRegion[src * 4 + 1];
    pbrRegion[dst * 4 + 2] = pbrRegion[src * 4 + 2];
    pbrRegion[dst * 4 + 3] = pbrRegion[src * 4 + 3];
  };

  const topStart = vi;
  for (const src of borderIndices) copyFromSurface(vi++, src, 0);
  const botStart = vi;
  for (const src of borderIndices) copyFromSurface(vi++, src, -skirt);
  for (let i = 0; i < perim; i++) {
    const j = (i + 1) % perim;
    indices.push(topStart + i, botStart + i, topStart + j, topStart + j, botStart + i, botStart + j);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('aPbrMeta', new THREE.BufferAttribute(pbrMeta, 4, true));
  geo.setAttribute('aPbrRegion', new THREE.BufferAttribute(pbrRegion, 4, true));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  geo.computeBoundingBox();
  // share the sampled heights with the water builder (avoids sampling the heightfield twice)
  geo.userData.heights = { hs, m, step };
  return geo;
}

// ---------------------------------------------------------------------------------------------
// Streaming manager
// ---------------------------------------------------------------------------------------------

const LOD_NEAR = 520;
const LOD_MID = 1300;
const VISIBLE = 2700;
const HYST = 50;

/** A chunk that needs (re)building, with the LOD and stitch mask it should get. */
interface ChunkWork {
  key: string;
  cx: number;
  cz: number;
  d: number;
  lod: number;
  mask: number;
}

/** A chunk geometry being built across frames. */
interface ChunkJob {
  key: string;
  cx: number;
  cz: number;
  lod: number;
  mask: number;
  job: Generator<void, THREE.BufferGeometry, void>;
}

interface ChunkRecord {
  cx: number;
  cz: number;
  lod: number;
  coarserMask: number;
  builtFromTile: boolean;
  terrain: THREE.Mesh | null;
  water: THREE.Mesh | null;
}

export class TerrainBuilder {
  public readonly group = new THREE.Group();
  private readonly chunks = new Map<string, ChunkRecord>();
  /** Chunk geometry in progress; finished on a later `update` if the frame budget ran out. */
  private active: ChunkJob | null = null;
  public readonly terrainMat: THREE.MeshStandardMaterial;

  constructor(
    private readonly seed: number,
    textures: TextureSet,
    private readonly water: WaterSystem,
  ) {
    const groundTex = textures.plaster.clone();
    groundTex.repeat.set(90, 100);
    groundTex.needsUpdate = true;
    this.terrainMat = new THREE.MeshStandardMaterial({
      map: groundTex,
      bumpMap: textures.plasterBump,
      bumpScale: 0.03,
      vertexColors: true,
      roughness: 0.9,
      metalness: 0.02,
      side: THREE.DoubleSide, // skirts are seen from either side
      shadowSide: THREE.FrontSide,
    });
  }

  /** Builds everything within `radius` metres of `focus` immediately (used before the first frame). */
  warm(focus: THREE.Vector3, radius = 700): void {
    this.sync(focus, Infinity, radius);
  }

  /** Marks any macro-backed far chunks overlapping a newly loaded tile for seamless rebuild. */
  invalidateTile(tx: number, tz: number): void {
    const m = terrainData.getManifest();
    if (!m) return;
    const x0 = m.bounds.minX + tx * m.tileMeters;
    const z0 = m.bounds.minZ + tz * m.tileMeters;
    const x1 = x0 + m.tileMeters;
    const z1 = z0 + m.tileMeters;
    for (const rec of this.chunks.values()) {
      if (rec.builtFromTile) continue;
      const cx0 = rec.cx * CHUNK_SIZE;
      const cz0 = rec.cz * CHUNK_SIZE;
      if (cx0 + CHUNK_SIZE > x0 && cx0 < x1 && cz0 + CHUNK_SIZE > z0 && cz0 < z1) {
        rec.lod = -1;
      }
    }
  }

  /** Streams chunks around `focus`, spending at most `budgetMs` on building per call. */
  update(focus: THREE.Vector3, budgetMs = 6): void {
    this.sync(focus, budgetMs, VISIBLE);
  }

  private stepFor(cx: number, cz: number, lod: number): number {
    if (lod === 0) {
      const x0 = cx * CHUNK_SIZE;
      const z0 = cz * CHUNK_SIZE;
      const inHubCore = x0 + CHUNK_SIZE > -260 && x0 < 260 && z0 + CHUNK_SIZE > -360 && z0 < 420;
      return inHubCore ? 2.5 : 5;
    }
    return lod === 1 ? 15 : 30;
  }

  private lodFor(d: number, current: number): number {
    const bias = (limit: number, isCurrentCloser: boolean): number => (isCurrentCloser ? limit + HYST : limit - HYST);
    if (d < bias(LOD_NEAR, current === 0)) return 0;
    if (d < bias(LOD_MID, current <= 1)) return 1;
    return 2;
  }

  private sync(focus: THREE.Vector3, budgetMs: number, radius: number): void {
    const t0 = performance.now();
    const minCx = Math.floor(Math.max(TERRAIN_BOUNDS.minX, focus.x - radius) / CHUNK_SIZE);
    const maxCx = Math.floor((Math.min(TERRAIN_BOUNDS.maxX, focus.x + radius) - 1) / CHUNK_SIZE);
    const minCz = Math.floor(Math.max(TERRAIN_BOUNDS.minZ, focus.z - radius) / CHUNK_SIZE);
    const maxCz = Math.floor((Math.min(TERRAIN_BOUNDS.maxZ, focus.z + radius) - 1) / CHUNK_SIZE);

    // 1) always unload chunks beyond VISIBLE + 200 (fixes VRAM accumulation across fast-travel teleports!)
    for (const [key, rec] of this.chunks) {
      const d = this.distance(rec.cx, rec.cz, focus);
      if (d > VISIBLE + 200) this.dispose(key, rec);
    }

    // 2) collect work, nearest first
    const work: ChunkWork[] = [];
    for (let cz = minCz; cz <= maxCz; cz++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const d = this.distance(cx, cz, focus);
        if (d > radius) continue;
        const key = `${cx},${cz}`;
        const rec = this.chunks.get(key);
        const lod = this.lodFor(d, rec && rec.lod >= 0 ? rec.lod : 2);
        const mask = this.coarserMaskFor(cx, cz, lod, focus);
        if (!rec || rec.lod !== lod || rec.coarserMask !== mask) {
          work.push({ key, cx, cz, d, lod, mask });
        }
      }
    }
    work.sort((a, b) => a.d - b.d);

    // 3) the chunk being built must still want exactly that LOD / stitch mask, else drop it
    const active = this.active;
    if (active && !work.some((w) => w.key === active.key && w.lod === active.lod && w.mask === active.mask)) {
      this.active = null;
    }

    // 4) build row by row inside the budget: one chunk may span several frames, the old mesh stays until it is done
    let next = 0;
    const finished = new Set<string>();
    for (;;) {
      if (!this.active) {
        while (next < work.length && finished.has(work[next].key)) next++;
        if (next >= work.length) return;
        this.active = this.startJob(work[next++]);
      }
      const job = this.active;
      for (;;) {
        const r = job.job.next();
        if (r.done) {
          this.finishJob(job, r.value);
          this.active = null;
          finished.add(job.key);
          break;
        }
        if (performance.now() - t0 > budgetMs) return;
      }
      if (performance.now() - t0 > budgetMs) return;
    }
  }

  private startJob(w: ChunkWork): ChunkJob {
    const step = this.stepFor(w.cx, w.cz, w.lod);
    const nextStep = this.stepFor(w.cx, w.cz, Math.min(2, w.lod + 1));
    const coarseStride = w.mask !== 0 ? Math.max(1, Math.round(nextStep / step)) : 1;
    return {
      key: w.key,
      cx: w.cx,
      cz: w.cz,
      lod: w.lod,
      mask: w.mask,
      job: terrainChunkGeometryJob(w.cx, w.cz, step, this.seed, w.mask, coarseStride),
    };
  }

  private finishJob(j: ChunkJob, geo: THREE.BufferGeometry): void {
    let rec = this.chunks.get(j.key);
    if (!rec) {
      rec = { cx: j.cx, cz: j.cz, lod: -1, coarserMask: 0, builtFromTile: false, terrain: null, water: null };
      this.chunks.set(j.key, rec);
    }
    this.removeMesh(rec.terrain);
    this.removeMesh(rec.water);
    const mesh = new THREE.Mesh(geo, this.terrainMat);
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    rec.terrain = mesh;
    // its shader is the dearest on screen: drawn after whatever stands in front of it
    mesh.renderOrder = 1;
    rec.water = this.water.createChunkWater(j.cx, j.cz, geo.userData.heights, this.seed);
    if (rec.water) this.group.add(rec.water);
    rec.lod = j.lod;
    rec.coarserMask = j.mask;
    const mx = j.cx * CHUNK_SIZE + CHUNK_SIZE * 0.5;
    const mz = j.cz * CHUNK_SIZE + CHUNK_SIZE * 0.5;
    rec.builtFromTile = !terrainData.isActive || terrainData.hasTileAtWorld(mx, mz);
  }

  private coarserMaskFor(cx: number, cz: number, myLod: number, focus: THREE.Vector3): number {
    if (myLod >= 2) return 0;
    const neighborLod = (nx: number, nz: number): number => {
      const nr = this.chunks.get(`${nx},${nz}`);
      const nd = this.distance(nx, nz, focus);
      return this.lodFor(nd, nr ? nr.lod : 2);
    };
    let mask = 0;
    if (neighborLod(cx, cz - 1) > myLod) mask |= 1; // North
    if (neighborLod(cx + 1, cz) > myLod) mask |= 2; // East
    if (neighborLod(cx, cz + 1) > myLod) mask |= 4; // South
    if (neighborLod(cx - 1, cz) > myLod) mask |= 8; // West
    return mask;
  }

  private distance(cx: number, cz: number, focus: THREE.Vector3): number {
    const mx = cx * CHUNK_SIZE + CHUNK_SIZE / 2;
    const mz = cz * CHUNK_SIZE + CHUNK_SIZE / 2;
    return Math.hypot(mx - focus.x, mz - focus.z);
  }

  private removeMesh(mesh: THREE.Mesh | null): void {
    if (!mesh) return;
    this.group.remove(mesh);
    mesh.geometry.dispose();
  }

  private dispose(key: string, rec: ChunkRecord): void {
    this.removeMesh(rec.terrain);
    this.removeMesh(rec.water);
    this.chunks.delete(key);
  }

  private viewLimit = Infinity;

  /** Hides ground further than `max` metres away (under water nothing is seen out there); Infinity shows all again. */
  public limitView(from: THREE.Vector3, max: number): void {
    if (max === Infinity && this.viewLimit === Infinity) return;
    this.viewLimit = max;
    for (const rec of this.chunks.values()) if (rec.terrain) rec.terrain.visible = this.distance(rec.cx, rec.cz, from) <= max;
  }

  /** Diagnostic visibility toggles (used only by QA per-pass profiler; never alters gameplay). */
  public setPartVisibility(opts: { terrain?: boolean; water?: boolean }): void {
    for (const rec of this.chunks.values()) {
      if (opts.terrain !== undefined && rec.terrain) rec.terrain.visible = opts.terrain;
      if (opts.water !== undefined && rec.water) rec.water.visible = opts.water;
    }
  }

  /** Number of chunks currently loaded (for debug). */
  get loadedChunks(): number {
    return this.chunks.size;
  }
}

