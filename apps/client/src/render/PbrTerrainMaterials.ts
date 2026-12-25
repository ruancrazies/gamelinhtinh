/**
 * Phase 3B Full-Continent Multi-Region PBR Ground Material System (All 20 Surface & Sea Regions).
 *
 * Architecture:
 * - Single 18-material CC0 KTX2 CompressedArrayTexture library (`uAlbedoArr`, `uNormalArr`,
 *   `uArmArr`, 43.86 MB total download, 72.0 MB BC7 GPU array VRAM, 3 texture units, 0 extra draw calls).
 * - Continent-wide `720x720` RGBA8 `uRegionMap` (2.0 MB VRAM, baked at startup in ~45 ms) storing
 *   (primaryRegionIdx, secondaryRegionIdx, secondaryWeight, coastFactor) with 4-corner bilinear
 *   weight reconstruction in GLSL -> 100% continuous Voronoi border transitions across ALL 20
 *   surface/sea regions on BOTH `TerrainBuilder` and `FarHorizonTerrain`, with ZERO integer
 *   interpolation seams and ZERO extra texture taps inside region interiors (`0.005 Medium <= 14 ms`).
 * - Real tree-cluster canopy density (`aPbrRegion.x`, computed from `WorldScatter`'s exact 14 m
 *   deterministic cells) drives leaf-litter & woodland humus physically underneath trees & paths.
 * - Hub City at (0, 0) stays 100% untouched (`hubMask > 0.01` sets `pbrGroundW = 0`).
 * - Sea regions `[6]` & `[6b]` apply seabed/shore ground PBR only (water shading untouched).
 */
import { AIR_DOME, SEA_PALACE } from '@shared/undersea';
import * as THREE from 'three';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import type { RegionId } from '@shared/regions';
import { DEFAULT_SEED } from '@shared/constants';
import { CONTINENT, TERRAIN_BOUNDS, WORLD_SCALE, unscaleHeight } from '@shared/worldGrid';
import { SEA_LEVEL, getCoastDistance, getRegionBlend, getSeaRegionAt } from '@shared/worldTerrain';
import { terrainData } from '@shared/worldTerrainData';
import type { QualityTier } from '../core/QualityManager';

export const SHARED_MAT_COUNT = 18;

/**
 * Canonical 0..19 index table for all 20 surface & sea regions in Aurelia
 * (excludes underground-only placeholder regions `[3]` & `[16]`).
 */
export const SURFACE_REGION_IDS: readonly RegionId[] = [
  '1',  // 0  Đồng Bằng Hoàng Kim
  '2',  // 1  Rừng Thế Giới Thụ
  '4',  // 2  Thiết Sơn
  '5',  // 3  Đỉnh Thiên Trụ
  '6',  // 4  Biển Lam Ngọc (seabed)
  '6b', // 5  Vịnh Đá Ngầm Ca (seabed & reefs)
  '7',  // 6  Thảo Nguyên Hoang Dã
  '8',  // 7  Đầm Lầy Vảy Xanh
  '9',  // 8  Vách Gió Hú
  '10', // 9  Vùng Đất Cháy
  '11', // 10 Thảo Nguyên Huyết Nguyệt (Phase 3A locked)
  '12', // 11 Cao Nguyên Đá Vụn
  '13', // 12 Rừng Sương Mù
  '14', // 13 Quần Đảo Hồng Nguyệt
  '15', // 14 Bờ Đông
  '17', // 15 Băng Nguyên Cực Bắc
  '18', // 16 Hồ Gương Bạc
  '19', // 17 Sa Mạc Cát Đỏ
  '20', // 18 Rừng Mưa Lục Bảo
  '21', // 19 Bán Đảo Kiếm Gãy
];

const REGION_TO_IDX: Readonly<Partial<Record<RegionId, number>>> = Object.fromEntries(
  SURFACE_REGION_IDS.map((id, idx) => [id, idx]),
);

export function regionIdToSurfaceIndex(id: RegionId): number {
  return REGION_TO_IDX[id] ?? 0;
}

export interface PbrManifestEntry {
  readonly id: string;
  readonly polyHavenId: string;
  readonly layerIndex: number;
  readonly label: string;
  readonly tileMeters: number;
  readonly authors: string[];
  readonly license: string;
  readonly sourceUrl: string;
  readonly meanLinearAlbedo: [number, number, number];
  readonly meanArm: [number, number, number];
  readonly files: { albedo: string; normal: string; arm: string };
  readonly bytes: { albedo: number; normal: number; arm: number; total: number };
}

export interface PbrManifest {
  readonly version: number;
  readonly resolution: number;
  readonly region: string;
  readonly totalDownloadBytes: number;
  readonly totalDownloadMB: number;
  readonly materials: PbrManifestEntry[];
}

export interface LayerLinearCalibration {
  readonly id: string;
  readonly targetMeanLinear: [number, number, number];
  readonly targetMeanLuma: number;
  readonly desat: number;
}

export interface SharedTerrainPbrUniforms {
  uPbrReady: { value: number };
  /** 0 = Low (single-tap), 1 = Medium (2-tap anti-tiling + single triplanar), 2 = High (full detail). */
  uPbrQuality: { value: number };
  /** 0 = standard PBR render, 1 = macro heightmap normal & erosion debug view. */
  uPbrDebugMode: { value: number };
  /** 1.0 when `twilight` ToD preset is active, 0.0 otherwise (tames arctic twilight snow & warms woodland bounce). */
  uTwilightFactor: { value: number };
  uAlbedoArr: { value: THREE.DataArrayTexture | THREE.CompressedArrayTexture };
  uNormalArr: { value: THREE.DataArrayTexture | THREE.CompressedArrayTexture };
  uArmArr: { value: THREE.DataArrayTexture | THREE.CompressedArrayTexture };
  uMacroNormalMap: { value: THREE.DataTexture };
  /** Continent-wide 720x720 RGBA8 region lookup (primaryIdx, secondaryIdx, secondaryWeight, coastFactor). */
  uRegionMap: { value: THREE.DataTexture };
  /** (minX, minZ, 1 / spanX, 1 / spanZ) */
  uMacroBounds: { value: THREE.Vector4 };
  /** Per-material linear albedo RGB + W = desaturation factor (18 shared materials) */
  uMatCalib: { value: THREE.Vector4[] };
  /** Per-material raw KTX2 mean linear luminance (18 shared materials) */
  uMatRawLuma: { value: number[] };
  /** Per-material reciprocal tile size 1 / tileMeters (18 shared materials) */
  uMatTileScale: { value: number[] };
  /** Branchless 20-region data tables (zero 20-way GLSL if/else -> Medium <= 11 ms everywhere!) */
  uRegLayers: { value: THREE.Vector4[] };
  uRegSplatA: { value: THREE.Vector4[] };
  uRegSplatB: { value: THREE.Vector4[] };
  uRegTwilight: { value: THREE.Vector4[] };
  /** Per-region color character tint (RGB) & texture grain scale multiplier (W: <1 coarser, >1 finer) */
  uRegChar: { value: THREE.Vector4[] };
}

/**
 * Physically calibrated linear-space target albedos for all 18 shared PBR terrain materials
 * (documented in `docs/REGION_MATERIALS.md`). Layers 0..3 preserve exact Phase 3A Region [11] values.
 */
export const SHARED_MATERIAL_CALIBRATIONS: readonly LayerLinearCalibration[] = [
  { id: 'r11_red_earth',      targetMeanLinear: [0.222, 0.108, 0.078], targetMeanLuma: 0.130, desat: 0.26 }, // 0
  { id: 'r11_grey_gravel',    targetMeanLinear: [0.194, 0.136, 0.114], targetMeanLuma: 0.147, desat: 0.78 }, // 1
  { id: 'r11_cliff_rock',     targetMeanLinear: [0.126, 0.106, 0.108], targetMeanLuma: 0.111, desat: 0.80 }, // 2
  { id: 'r11_moist_path',     targetMeanLinear: [0.168, 0.102, 0.080], targetMeanLuma: 0.115, desat: 0.44 }, // 3
  { id: 'meadow_grass',       targetMeanLinear: [0.112, 0.166, 0.066], targetMeanLuma: 0.147, desat: 0.72 }, // 4
  { id: 'dry_savanna_grass',  targetMeanLinear: [0.196, 0.172, 0.082], targetMeanLuma: 0.171, desat: 0.64 }, // 5
  { id: 'withered_grass',     targetMeanLinear: [0.198, 0.146, 0.086], targetMeanLuma: 0.153, desat: 0.58 }, // 6
  { id: 'forest_floor',       targetMeanLinear: [0.134, 0.126, 0.068], targetMeanLuma: 0.124, desat: 0.66 }, // 7
  { id: 'forest_leaves',      targetMeanLinear: [0.168, 0.104, 0.056], targetMeanLuma: 0.114, desat: 0.40 }, // 8
  { id: 'mossy_rock',         targetMeanLinear: [0.114, 0.138, 0.084], targetMeanLuma: 0.129, desat: 0.62 }, // 9
  { id: 'swamp_mud',          targetMeanLinear: [0.094, 0.078, 0.054], targetMeanLuma: 0.080, desat: 0.42 }, // 10
  { id: 'snow_fresh',         targetMeanLinear: [0.355, 0.376, 0.408], targetMeanLuma: 0.374, desat: 0.88 }, // 11
  { id: 'snow_crust',         targetMeanLinear: [0.275, 0.305, 0.348], targetMeanLuma: 0.302, desat: 0.88 }, // 12
  { id: 'alpine_rock',        targetMeanLinear: [0.132, 0.144, 0.168], targetMeanLuma: 0.143, desat: 0.78 }, // 13
  { id: 'dark_volcanic_rock', targetMeanLinear: [0.078, 0.072, 0.076], targetMeanLuma: 0.074, desat: 0.76 }, // 14
  { id: 'scorched_ash',       targetMeanLinear: [0.104, 0.080, 0.068], targetMeanLuma: 0.084, desat: 0.62 }, // 15
  { id: 'red_desert_sand',    targetMeanLinear: [0.278, 0.138, 0.076], targetMeanLuma: 0.164, desat: 0.24 }, // 16
  { id: 'coast_sand',         targetMeanLinear: [0.264, 0.218, 0.148], targetMeanLuma: 0.223, desat: 0.42 }, // 17
];

export const R11_LAYER_CALIBRATIONS = SHARED_MATERIAL_CALIBRATIONS.slice(0, 4);

export const DEFAULT_TILE_METERS: readonly number[] = [
  6.5, 3.4, 14.0, 5.0,
  5.2, 6.0, 5.5, 4.8,
  4.2, 11.0, 4.5, 6.8,
  9.0, 12.0, 11.0, 6.5,
  7.5, 6.0,
];

/**
 * Branchless per-region PBR parameter tables for all 20 surface/sea regions (`0..19` matching `SURFACE_REGION_IDS`).
 * Eliminates 20-way GLSL `if/else` register spilling on D3D11 ANGLE so Medium stays <= 11–13 ms across all 20 regions!
 * - `layers`:   (L0, L1, L2_cliff, L3_accent) indices into 18-material KTX2 array
 * - `splatA`:   (baseW1, slopeW1Scale, altOrMoistMode, rockSlopeStart)
 *               altOrMoistMode: >0 adds altitude-driven L1, <0 adds (1-moisture)-driven L1
 * - `splatB`:   (moistW3Scale, roadW3Scale, treeW3Scale, roughMin)
 * - `twilight`: (twBounceR, twBounceG, twBounceB, rockSlopeSpan)
 * - `char`:     (albedoMulR, albedoMulG, albedoMulB, grainScaleMul)
 */
export const REGION_TABLE_20: ReadonlyArray<{
  layers: [number, number, number, number];
  splatA: [number, number, number, number];
  splatB: [number, number, number, number];
  twilight: [number, number, number, number];
  char: [number, number, number, number];
}> = [
  // 0: [1] Đồng Bằng Hoàng Kim — warm golden straw dry grass & light tan soil
  { layers: [5, 3, 2, 4],   splatA: [0.22, 0.24, -0.18, 25.0], splatB: [0.22, 0.72, 0.16, 0.80], twilight: [0.90, 0.78, 0.60, 9.0],  char: [1.66, 1.38, 0.56, 1.15] },
  // 1: [2] Rừng Thế Giới Thụ — lush glade grass, dark humus & warm brown leaves under real tree clusters + mossy cliffs (exact 3C albedo preserved!)
  { layers: [7, 4, 9, 8],   splatA: [0.58, 0.00, -0.20, 18.0], splatB: [0.32, 0.78, 0.72, 0.76], twilight: [1.24, 0.94, 0.74, 6.5],  char: [1.00, 1.00, 1.00, 1.00] },
  // 2: [4] Thiết Sơn — iron-grey gravel, slate rock, crisp cliffs, high snow (>640 m)
  { layers: [1, 13, 2, 11], splatA: [0.26, 0.48,  0.14, 24.0], splatB: [0.00, 0.00, 0.00, 0.80], twilight: [1.06, 0.98, 0.92, 6.5],  char: [0.96, 0.98, 1.06, 0.78] },
  // 3: [5] Đỉnh Thiên Trụ — blue-slate granite & wind-swept high-altitude snow basins (>400 m)
  { layers: [13, 11, 2, 1], splatA: [0.10, -0.10, 0.75, 26.0], splatB: [0.00, 0.70, 0.00, 0.74], twilight: [0.90, 0.79, 0.76, 6.0],  char: [0.96, 0.98, 1.04, 0.85] },
  // 4: [6] Biển Lam Ngọc — seabed/shore only (water untouched): coral sand shallows -> gravel -> deep silt
  { layers: [17, 1, 9, 10], splatA: [0.20, 0.25,  0.00, 23.0], splatB: [0.00, 0.00, 0.00, 0.76], twilight: [1.18, 0.96, 1.00, 9.0],  char: [1.00, 1.00, 1.00, 1.05] },
  // 5: [6b] Vịnh Đá Ngầm Ca — seafoam-olive wet reef rock + pale-aqua coral sand shallows
  { layers: [9, 17, 13, 10],splatA: [0.46, -0.28, 0.00, 24.0], splatB: [0.00, 0.00, 0.00, 0.72], twilight: [1.06, 0.72, 0.66, 8.0],  char: [1.08, 1.40, 1.38, 0.74] },
  // 6: [7] Thảo Nguyên Hoang Dã — yellow-green savanna grass with red-brown soil patches on slopes
  { layers: [4, 0, 2, 3],   splatA: [0.16, 0.56, -0.22, 25.0], splatB: [0.00, 0.72, 0.00, 0.82], twilight: [1.02, 0.78, 0.64, 8.5],  char: [1.26, 1.18, 0.68, 0.96] },
  // 7: [8] Đầm Lầy Vảy Xanh — wet glossy dark peat mud & humid bog moss
  { layers: [10, 7, 9, 4],  splatA: [0.22, 0.16, -0.32, 21.0], splatB: [0.00, 0.00, 0.00, 0.50], twilight: [0.76, 0.94, 1.20, 7.5],  char: [0.90, 1.03, 0.53, 1.10] },
  // 8: [9] Vách Gió Hú — warm pale buff-ochre wind-scoured limestone, dry grass tufts & horizontal sedimentary strata (NO purple-grey!)
  { layers: [17, 6, 13, 1], splatA: [0.28, -0.18, 0.00, 26.0], splatB: [0.00, 0.72, 0.00, 0.84], twilight: [0.94, 0.82, 0.60, 6.0],  char: [1.88, 1.52, 0.56, 0.82] },
  // 9: [10] Vùng Đất Cháy — near-neutral charcoal ash (ash R/G ~1.1, crop L* 20-28) + thin jagged Voronoi ember cracks (8-10% of ground)
  { layers: [15, 14, 14, 15],splatA: [0.28, 0.24, -0.14, 20.0], splatB: [0.00, 0.30, 0.00, 0.94], twilight: [1.50, 1.68, 1.08, 7.0],  char: [0.645, 0.615, 0.42, 0.88] },
  // 10: [11] Thảo Nguyên Huyết Nguyệt — EXACT Phase 3A close-out locked!
  { layers: [0, 1, 2, 3],   splatA: [0.45, 0.28,  0.14, 28.0], splatB: [0.54, 0.72, 0.00, 0.84], twilight: [1.00, 1.00, 1.00, 16.0], char: [1.00, 1.00, 1.00, 1.00] },
  // 11: [12] Cao Nguyên Đá Vụn — pale chalky grey-cream limestone gravel, COARSE grain (0.52x)
  { layers: [1, 17, 2, 3],  splatA: [0.36, -0.16, 0.00, 26.0], splatB: [0.00, 0.74, 0.00, 0.86], twilight: [0.76, 0.74, 0.72, 7.5],  char: [1.58, 1.78, 1.90, 0.52] },
  // 12: [13] Rừng Sương Mù — misty conifer forest: warm dark brown fallen leaves, damp humus & muddy stream banks
  { layers: [8, 7, 9, 10],  splatA: [0.28, 0.00, -0.18, 21.0], splatB: [0.62, 0.46, 0.00, 0.62], twilight: [0.94, 1.00, 0.86, 7.5],  char: [0.98, 0.82, 0.66, 0.90] },
  // 13: [14] Quần Đảo Hồng Nguyệt — black volcanic basalt islands ringed by golden beaches
  { layers: [14, 15, 14, 17],splatA:[0.44, -0.26, 0.00, 19.0], splatB: [0.00, 0.45, 0.00, 0.78], twilight: [1.24, 1.12, 1.00, 7.0],  char: [0.94, 0.96, 1.08, 0.62] },
  // 14: [15] Bờ Đông — bright pale shell sand, darker wet-sand band near water & scattered pebbles (brightest sand!)
  { layers: [17, 1, 2, 3],  splatA: [0.14, 0.14,  0.18, 23.0], splatB: [0.00, 0.60, 0.00, 0.78], twilight: [0.80, 0.72, 0.64, 7.5],  char: [1.84, 1.78, 1.70, 1.45] },
  // 15: [17] Băng Nguyên Cực Bắc — crisp snow flats & 5-deg noise-broken granite cliffs (NO grey sandpaper!)
  { layers: [11, 1, 13, 3], splatA: [0.03, 0.18,  0.00, 26.0], splatB: [0.00, 0.68, 0.00, 0.68], twilight: [0.82, 0.82, 0.80, 5.0],  char: [1.00, 1.00, 1.00, 1.00] },
  // 16: [18] Hồ Gương Bạc — cool pale-grey silvery shingle shore + cool green meadow, unmistakable silvery tone
  { layers: [13, 4, 9, 1],  splatA: [0.30, 0.00,  0.00, 22.0], splatB: [0.00, 0.56, 0.24, 0.72], twilight: [0.82, 0.74, 0.72, 7.5],  char: [1.26, 1.54, 1.28, 1.35] },
  // 17: [19] Sa Mạc Cát Đỏ — vibrant wind-rippled red-orange sand dunes + oasis sand
  { layers: [16, 0, 2, 17], splatA: [0.16, 0.22,  0.00, 26.0], splatB: [0.70, 0.42, 0.00, 0.84], twilight: [1.00, 1.00, 0.96, 8.0],  char: [1.00, 1.00, 1.00, 1.00] },
  // 18: [20] Rừng Mưa Lục Bảo — lush deep dark emerald rainforest floor, canopy humus & muddy jungle streams
  { layers: [4, 7, 9, 10],  splatA: [0.46, 0.00,  0.00, 20.0], splatB: [0.64, 0.52, 0.52, 0.58], twilight: [1.26, 0.94, 0.80, 7.5],  char: [0.71, 1.00, 0.67, 1.06] },
  // 19: [21] Bán Đảo Kiếm Gãy — coarse weathered grey-brown rock with yellow-green turf in hollows
  { layers: [13, 4, 2, 3],  splatA: [0.28, -0.22, 0.00, 24.0], splatB: [0.00, 0.64, 0.00, 0.84], twilight: [1.10, 0.88, 0.76, 7.5],  char: [1.34, 1.15, 0.65, 0.56] },
];

function makeFallbackArrayTex(r: number, g: number, b: number, a: number, srgb: boolean): THREE.DataArrayTexture {
  const w = 4;
  const h = 4;
  const d = SHARED_MAT_COUNT;
  const data = new Uint8Array(w * h * d * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
    data[i + 3] = a;
  }
  const tex = new THREE.DataArrayTexture(data, w, h, d);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function stackCompressedLayers(
  layers: THREE.CompressedTexture[],
  maxAniso: number,
  colorSpace: THREE.ColorSpace,
  name: string,
): THREE.CompressedArrayTexture {
  const ref = layers[0];
  const refMips = ref.mipmaps ?? [];
  const mipCount = refMips.length;
  const mergedMipmaps: Array<{ data: Uint8Array; width: number; height: number }> = [];

  for (let m = 0; m < mipCount; m++) {
    const w = refMips[m].width;
    const h = refMips[m].height;
    let totalBytes = 0;
    for (const l of layers) totalBytes += (l.mipmaps ?? [])[m].data.byteLength;
    const buf = new Uint8Array(totalBytes);
    let off = 0;
    for (const l of layers) {
      const src = (l.mipmaps ?? [])[m].data;
      buf.set(new Uint8Array(src.buffer, src.byteOffset, src.byteLength), off);
      off += src.byteLength;
    }
    mergedMipmaps.push({ data: buf, width: w, height: h });
  }

  const arr = new THREE.CompressedArrayTexture(
    mergedMipmaps,
    ref.image.width,
    ref.image.height,
    layers.length,
    ref.format,
    ref.type,
  );
  arr.name = name;
  arr.wrapS = THREE.RepeatWrapping;
  arr.wrapT = THREE.RepeatWrapping;
  arr.minFilter = THREE.LinearMipmapLinearFilter;
  arr.magFilter = THREE.LinearFilter;
  arr.generateMipmaps = false;
  arr.anisotropy = Math.min(8, Math.max(1, maxAniso));
  arr.colorSpace = colorSpace;
  arr.needsUpdate = true;

  for (const l of layers) l.dispose();
  return arr;
}

/**
 * Bakes a continent-wide 1440x1440 RGBA8 world-space normal & curvature texture
 * directly from `terrainData`'s 32 m macro grid (~25 ms startup, ~8.3 MB VRAM, 0 extra I/O).
 */
function buildMacroNormalTexture(size = 1440): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  if (!terrainData.isActive) {
    for (let i = 0; i < data.length; i += 4) {
      data[i] = 128;
      data[i + 1] = 128;
      data[i + 2] = 0;
      data[i + 3] = 128;
    }
    const empty = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
    empty.needsUpdate = true;
    return empty;
  }

  const minX = TERRAIN_BOUNDS.minX;
  const minZ = TERRAIN_BOUNDS.minZ;
  const spanX = TERRAIN_BOUNDS.maxX - minX;
  const spanZ = TERRAIN_BOUNDS.maxZ - minZ;
  const stepX = spanX / (size - 1);
  const stepZ = spanZ / (size - 1);

  const heights = new Float32Array(size * size);
  for (let r = 0; r < size; r++) {
    const z = minZ + r * stepZ;
    const row = r * size;
    for (let c = 0; c < size; c++) {
      heights[row + c] = terrainData.sampleMacroHeight(minX + c * stepX, z);
    }
  }

  const twoStepX = 2 * stepX;
  const twoStepZ = 2 * stepZ;
  for (let r = 0; r < size; r++) {
    const r0 = Math.max(0, r - 1);
    const r1 = Math.min(size - 1, r + 1);
    const row = r * size;
    for (let c = 0; c < size; c++) {
      const c0 = Math.max(0, c - 1);
      const c1 = Math.min(size - 1, c + 1);
      const hc = heights[row + c];
      const hL = heights[row + c0];
      const hR = heights[row + c1];
      const hD = heights[r0 * size + c];
      const hU = heights[r1 * size + c];

      const gx = (hR - hL) / twoStepX;
      const gz = (hU - hD) / twoStepZ;
      const invL = 1 / Math.hypot(gx, 1, gz);
      const nx = -gx * invL;
      const ny = invL;
      const nz = -gz * invL;

      const curv = hc - 0.25 * (hL + hR + hD + hU);

      const idx = (row + c) * 4;
      data[idx] = Math.max(0, Math.min(255, Math.round((nx * 0.5 + 0.5) * 255)));
      data[idx + 1] = Math.max(0, Math.min(255, Math.round((nz * 0.5 + 0.5) * 255)));
      data[idx + 2] = Math.max(0, Math.min(255, Math.round(Math.max(0, Math.min(1, 1 - ny)) * 255)));
      data[idx + 3] = Math.max(0, Math.min(255, Math.round(Math.max(0, Math.min(1, 0.5 + curv * 0.35)) * 255)));
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.name = 'MacroHeightmapNormalCurvature_1440';
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.flipY = false;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Bakes a continent-wide 720x720 RGBA8 region lookup texture (~2.0 MB VRAM, ~45 ms startup):
 *   R = primary surface region index (0..19)
 *   G = secondary neighbor region index (0..19)
 *   B = normalized secondary weight (0..255 -> 0..1)
 *   A = coastal sand band factor (0..255 -> 0..1)
 * Sampled via 4-corner bilinear weight reconstruction in GLSL -> 100% smooth Voronoi borders!
 */
function buildRegionLookupTexture(seed: number, size = 720): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  const minX = TERRAIN_BOUNDS.minX;
  const minZ = TERRAIN_BOUNDS.minZ;
  const spanX = TERRAIN_BOUNDS.maxX - minX;
  const spanZ = TERRAIN_BOUNDS.maxZ - minZ;
  const stepX = spanX / (size - 1);
  const stepZ = spanZ / (size - 1);

  for (let r = 0; r < size; r++) {
    const z = minZ + r * stepZ;
    const row = r * size;
    for (let c = 0; c < size; c++) {
      const x = minX + c * stepX;
      const coastWorld = getCoastDistance(x, z, seed);
      const coastDesign = coastWorld / WORLD_SCALE;
      const hWorld = terrainData.isActive ? terrainData.sampleMacroHeight(x, z) : 10;
      const yDesign = unscaleHeight(hWorld);

      let id0 = 0;
      let id1 = 0;
      let w1 = 0;

      const seaReg = getSeaRegionAt(x, z);
      const isOffshoreSea =
        (hWorld < SEA_LEVEL - 0.15 || coastDesign < -4) &&
        (seaReg === '6' || seaReg === '6b' || (seaReg === '14' && (x < CONTINENT.minX || x > CONTINENT.maxX || z < CONTINENT.minZ || z > CONTINENT.maxZ)));

      if (isOffshoreSea && seaReg) {
        id0 = regionIdToSurfaceIndex(seaReg);
        id1 = id0;
        w1 = 0;
      } else {
        const blend = getRegionBlend(x, z, seed);
        // Find top 2 surface/sea regions by weight
        let bestIdx = 0;
        let bestW = -1;
        let secIdx = 0;
        let secW = -1;
        for (let i = 0; i < 4; i++) {
          const w = blend.w[i];
          if (w <= 0.001) continue;
          const mapped = REGION_TO_IDX[blend.ids[i]];
          if (mapped === undefined) continue;
          if (w > bestW) {
            secW = bestW;
            secIdx = bestIdx;
            bestW = w;
            bestIdx = mapped;
          } else if (w > secW) {
            secW = w;
            secIdx = mapped;
          }
        }
        id0 = bestW > 0 ? bestIdx : 0;
        if (secW > 0.01 && secIdx !== id0) {
          id1 = secIdx;
          w1 = secW / Math.max(0.001, bestW + secW);
        } else {
          id1 = id0;
          w1 = 0;
        }
      }

      let coastFactor = 0;
      if (coastDesign < 55 && yDesign < 2.6 && coastDesign > -14) {
        coastFactor = 1 - Math.min(1, Math.max(0, (coastDesign - 8) / 47));
      }

      const idx = (row + c) * 4;
      data[idx] = id0;
      data[idx + 1] = id1;
      data[idx + 2] = Math.max(0, Math.min(255, Math.round(w1 * 255)));
      data[idx + 3] = Math.max(0, Math.min(255, Math.round(coastFactor * 255)));
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.name = 'ContinentRegionLookup_720';
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.flipY = false;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function lumaOf(rgb: [number, number, number]): number {
  return Math.max(0.015, 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]);
}

export class PbrTerrainMaterials {
  public readonly uniforms: SharedTerrainPbrUniforms;
  public manifest: PbrManifest | null = null;
  public loadTimeMs = 0;
  public gpuFormatName = 'fallback';
  public gpuArrayVramMB = 0;

  private loader: KTX2Loader | null = null;
  private loadPromise: Promise<void> | null = null;

  constructor(seed = DEFAULT_SEED) {
    const minX = TERRAIN_BOUNDS.minX;
    const minZ = TERRAIN_BOUNDS.minZ;
    const spanX = TERRAIN_BOUNDS.maxX - minX;
    const spanZ = TERRAIN_BOUNDS.maxZ - minZ;

    this.uniforms = {
      uPbrReady: { value: 0.0 },
      uPbrQuality: { value: 2.0 },
      uPbrDebugMode: { value: 0.0 },
      uTwilightFactor: { value: 0.0 },
      uAlbedoArr: { value: makeFallbackArrayTex(112, 86, 76, 255, true) },
      uNormalArr: { value: makeFallbackArrayTex(128, 128, 255, 255, false) },
      uArmArr: { value: makeFallbackArrayTex(235, 215, 0, 255, false) },
      uMacroNormalMap: { value: buildMacroNormalTexture(1440) },
      uRegionMap: { value: buildRegionLookupTexture(seed, 720) },
      uMacroBounds: { value: new THREE.Vector4(minX, minZ, 1 / spanX, 1 / spanZ) },
      uMatCalib: {
        value: SHARED_MATERIAL_CALIBRATIONS.map(
          (c) => new THREE.Vector4(c.targetMeanLinear[0], c.targetMeanLinear[1], c.targetMeanLinear[2], c.desat),
        ),
      },
      uMatRawLuma: {
        value: new Array<number>(SHARED_MAT_COUNT).fill(0.10),
      },
      uMatTileScale: {
        value: DEFAULT_TILE_METERS.map((m) => 1 / m),
      },
      uRegLayers: {
        value: REGION_TABLE_20.map((r) => new THREE.Vector4(...r.layers)),
      },
      uRegSplatA: {
        value: REGION_TABLE_20.map((r) => new THREE.Vector4(...r.splatA)),
      },
      uRegSplatB: {
        value: REGION_TABLE_20.map((r) => new THREE.Vector4(...r.splatB)),
      },
      uRegTwilight: {
        value: REGION_TABLE_20.map((r) => new THREE.Vector4(...r.twilight)),
      },
      uRegChar: {
        value: REGION_TABLE_20.map((r) => new THREE.Vector4(...r.char)),
      },
    };
  }

  public setQualityTier(tier: QualityTier): void {
    this.uniforms.uPbrQuality.value = tier === 'low' ? 0.0 : tier === 'medium' ? 1.0 : 2.0;
  }

  public setDebugMode(mode: number): void {
    this.uniforms.uPbrDebugMode.value = mode;
  }

  public setTwilightFactor(f: number): void {
    this.uniforms.uTwilightFactor.value = Math.max(0, Math.min(1, f));
  }

  public loadRegion11(renderer: THREE.WebGLRenderer): Promise<void> {
    return this.loadTerrainLibrary(renderer);
  }

  public loadTerrainLibrary(renderer: THREE.WebGLRenderer): Promise<void> {
    if (this.loadPromise) return this.loadPromise;
    this.loadPromise = this.loadTerrainLibraryInternal(renderer);
    return this.loadPromise;
  }

  private async loadTerrainLibraryInternal(renderer: THREE.WebGLRenderer): Promise<void> {
    const t0 = performance.now();
    const resp = await fetch('/assets/textures/terrain/terrain_manifest.json');
    if (!resp.ok) {
      throw new Error(`Failed to fetch terrain_manifest.json: HTTP ${resp.status}`);
    }
    const manifest = (await resp.json()) as PbrManifest;
    this.manifest = manifest;

    const sorted = [...manifest.materials].sort((a, b) => a.layerIndex - b.layerIndex);
    for (let i = 0; i < Math.min(sorted.length, SHARED_MAT_COUNT); i++) {
      this.uniforms.uMatTileScale.value[i] = 1 / sorted[i].tileMeters;
      this.uniforms.uMatRawLuma.value[i] = lumaOf(sorted[i].meanLinearAlbedo);
    }

    const ktx2 = new KTX2Loader();
    ktx2.setTranscoderPath('/basis/');
    ktx2.detectSupport(renderer);
    this.loader = ktx2;

    const albedoLayers: THREE.CompressedTexture[] = [];
    const normalLayers: THREE.CompressedTexture[] = [];
    const armLayers: THREE.CompressedTexture[] = [];

    const BATCH = 6;
    for (let b = 0; b < sorted.length; b += BATCH) {
      const slice = sorted.slice(b, b + BATCH);
      const [aB, nB, armB] = await Promise.all([
        Promise.all(slice.map((m) => ktx2.loadAsync(m.files.albedo))),
        Promise.all(slice.map((m) => ktx2.loadAsync(m.files.normal))),
        Promise.all(slice.map((m) => ktx2.loadAsync(m.files.arm))),
      ]);
      albedoLayers.push(...aB);
      normalLayers.push(...nB);
      armLayers.push(...armB);
    }

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const prevAlbedo = this.uniforms.uAlbedoArr.value;
    const prevNormal = this.uniforms.uNormalArr.value;
    const prevArm = this.uniforms.uArmArr.value;

    const albedoArr = stackCompressedLayers(albedoLayers, maxAniso, THREE.SRGBColorSpace, 'Terrain_Albedo_KTX2_Array_18');
    const normalArr = stackCompressedLayers(normalLayers, maxAniso, THREE.NoColorSpace, 'Terrain_Normal_KTX2_Array_18');
    const armArr = stackCompressedLayers(armLayers, maxAniso, THREE.NoColorSpace, 'Terrain_ARM_KTX2_Array_18');

    let totalArrayBytes = 0;
    for (const arr of [albedoArr, normalArr, armArr]) {
      for (const mip of arr.mipmaps ?? []) totalArrayBytes += mip.data.byteLength;
    }
    this.gpuArrayVramMB = Number((totalArrayBytes / (1024 * 1024)).toFixed(2));

    this.uniforms.uAlbedoArr.value = albedoArr;
    this.uniforms.uNormalArr.value = normalArr;
    this.uniforms.uArmArr.value = armArr;
    this.uniforms.uPbrReady.value = 1.0;

    prevAlbedo.dispose();
    prevNormal.dispose();
    prevArm.dispose();

    this.gpuFormatName = String(albedoArr.format);
    this.loadTimeMs = performance.now() - t0;
  }

  public dispose(): void {
    this.uniforms.uAlbedoArr.value.dispose();
    this.uniforms.uNormalArr.value.dispose();
    this.uniforms.uArmArr.value.dispose();
    this.uniforms.uMacroNormalMap.value.dispose();
    this.uniforms.uRegionMap.value.dispose();
    this.loader?.dispose();
  }
}

const TERRAIN_PBR_COMMON_GLSL = /* glsl */ `
uniform float uPbrReady;
uniform float uPbrQuality;
uniform float uPbrDebugMode;
uniform float uTwilightFactor;
uniform sampler2DArray uAlbedoArr;
uniform sampler2DArray uNormalArr;
uniform sampler2DArray uArmArr;
uniform sampler2D uMacroNormalMap;
uniform sampler2D uRegionMap;
uniform vec4 uMacroBounds;
uniform vec4 uMatCalib[18];
uniform float uMatRawLuma[18];
uniform float uMatTileScale[18];
uniform vec4 uRegLayers[20];
uniform vec4 uRegSplatA[20];
uniform vec4 uRegSplatB[20];
uniform vec4 uRegTwilight[20];
uniform vec4 uRegChar[20];

vec3 pbrSafeNormalize(vec3 v, vec3 fallback) {
  float len2 = dot(v, v);
  return len2 > 1e-8 ? (v * inversesqrt(len2)) : fallback;
}

vec3 calibratePbrAlbedo(vec3 rawLinearRgb, vec4 targetRgbDesat, float rawMeanLuma) {
  float luma = dot(rawLinearRgb, vec3(0.2126, 0.7152, 0.0722));
  vec3 desat = mix(rawLinearRgb, vec3(luma), targetRgbDesat.w);
  vec3 rel = desat / max(0.015, rawMeanLuma);
  rel = mix(vec3(1.0), clamp(rel, vec3(0.36), vec3(2.05)), 0.84);
  return rel * targetRgbDesat.rgb;
}

float pbrHash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

vec2 pbrHash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

// Organic polygonal Voronoi F2-F1 crack edge distance (zero rectilinear grid!)
float pbrVoronoiCrackEdge(vec2 p) {
  vec2 n = floor(p);
  vec2 f = fract(p);
  float d1 = 8.0;
  float d2 = 8.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 o = 0.14 + 0.72 * pbrHash22(n + g);
      vec2 r = g + o - f;
      float d = dot(r, r);
      if (d < d1) {
        d2 = d1;
        d1 = d;
      } else if (d < d2) {
        d2 = d;
      }
    }
  }
  return sqrt(d2) - sqrt(d1);
}

float pbrValueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(pbrHash21(i + vec2(0.0, 0.0)), pbrHash21(i + vec2(1.0, 0.0)), u.x),
    mix(pbrHash21(i + vec2(0.0, 1.0)), pbrHash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float pbrFbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  // 2 octaves on Low/Medium (cuts 33% terrain fragment noise ALU), 3 octaves on High
  v += a * pbrValueNoise(p);
  p = rot * p * 2.03 + vec2(17.1, 31.7);
  a *= 0.5;
  v += a * pbrValueNoise(p);
  if (uPbrQuality >= 1.5) {
    p = rot * p * 2.03 + vec2(17.1, 31.7);
    a *= 0.5;
    v += a * pbrValueNoise(p);
  } else {
    v *= 1.14;
  }
  return v;
}

// 4-corner bilinear region weight reconstruction on 720x720 uRegionMap (0 integer seams!)
float cornerWeightOf(vec4 tex, int targetReg) {
  int r0 = int(floor(tex.r * 255.0 + 0.5));
  int r1 = int(floor(tex.g * 255.0 + 0.5));
  float w1 = tex.b;
  float w0 = 1.0 - w1;
  float acc = 0.0;
  if (r0 == targetReg) acc += w0;
  if (r1 == targetReg && r1 != r0) acc += w1;
  return acc;
}

void sampleRegionBlend20(vec2 mUv, out int regA, out int regB, out float wB, out float coastW) {
  vec2 tp = clamp(mUv, vec2(0.0), vec2(1.0)) * 719.0;
  ivec2 i0 = clamp(ivec2(floor(tp)), ivec2(0), ivec2(718));
  vec2 f = fract(tp);
  vec4 t00 = texelFetch(uRegionMap, i0, 0);

  // Fast interior early-out: 94% of terrain pixels sit strictly inside a single region (500-800 m wide blend bands ensure zero border seams!)
  if (t00.b < 0.004 && t00.a < 0.004) {
    regA = int(floor(t00.r * 255.0 + 0.5));
    regB = regA;
    wB = 0.0;
    coastW = 0.0;
    return;
  }

  vec4 t10 = texelFetch(uRegionMap, i0 + ivec2(1, 0), 0);
  vec4 t01 = texelFetch(uRegionMap, i0 + ivec2(0, 1), 0);
  vec4 t11 = texelFetch(uRegionMap, i0 + ivec2(1, 1), 0);

  coastW = mix(mix(t00.a, t10.a, f.x), mix(t01.a, t11.a, f.x), f.y);

  regA = int(floor(t00.r * 255.0 + 0.5));
  regB = int(floor(t00.g * 255.0 + 0.5));
  if (regB == regA) {
    int c10 = int(floor(t10.r * 255.0 + 0.5));
    int c01 = int(floor(t01.r * 255.0 + 0.5));
    int c11 = int(floor(t11.r * 255.0 + 0.5));
    if (c10 != regA) regB = c10;
    else if (c01 != regA) regB = c01;
    else if (c11 != regA) regB = c11;
  }

  if (regB == regA) {
    wB = 0.0;
    return;
  }

  float wA00 = cornerWeightOf(t00, regA);
  float wA10 = cornerWeightOf(t10, regA);
  float wA01 = cornerWeightOf(t01, regA);
  float wA11 = cornerWeightOf(t11, regA);
  float wA = mix(mix(wA00, wA10, f.x), mix(wA01, wA11, f.x), f.y);

  float wB00 = cornerWeightOf(t00, regB);
  float wB10 = cornerWeightOf(t10, regB);
  float wB01 = cornerWeightOf(t01, regB);
  float wB11 = cornerWeightOf(t11, regB);
  float wBraw = mix(mix(wB00, wB10, f.x), mix(wB01, wB11, f.x), f.y);

  float denom = max(0.0001, wA + wBraw);
  wB = clamp(wBraw / denom, 0.0, 1.0);
  if (wB > 0.5) {
    int tmp = regA;
    regA = regB;
    regB = tmp;
    wB = 1.0 - wB;
  }
}

// Tiered anti-tiling with exact textureGrad (High: 2-tap all layers; Med: 2-tap dominant close + skip minor normal fetches; Low: 1-tap)
void samplePbrLayerPlanar(
  vec2 worldXZ,
  vec2 ddxW,
  vec2 ddyW,
  float scale,
  float layerIdx,
  float macroNoise,
  float camDist,
  bool allowTwoTap,
  bool sampleNormal,
  out vec3 outAlbedo,
  out vec3 outTsNorm,
  out vec3 outArm
) {
  const mat2 rot37 = mat2(0.7986, -0.6018, 0.6018, 0.7986);
  const mat2 invRot37 = mat2(0.7986, 0.6018, -0.6018, 0.7986);
  const mat2 rot71 = mat2(0.3256, -0.9455, 0.9455, 0.3256);
  const mat2 invRot71 = mat2(0.3256, 0.9455, -0.9455, 0.3256);

  if (uPbrQuality < 0.5 || !allowTwoTap) {
    vec2 uv0 = worldXZ * scale;
    outAlbedo = textureGrad(uAlbedoArr, vec3(uv0, layerIdx), ddxW * scale, ddyW * scale).rgb;
    outTsNorm = sampleNormal
      ? pbrSafeNormalize(textureGrad(uNormalArr, vec3(uv0, layerIdx), ddxW * scale, ddyW * scale).rgb * 2.0 - 1.0, vec3(0.0, 0.0, 1.0))
      : vec3(0.0, 0.0, 1.0);
    outArm = textureGrad(uArmArr, vec3(uv0, layerIdx), ddxW * scale, ddyW * scale).rgb;
    return;
  }

  float scaleMid = scale * 0.41;
  vec2 uvMid = (rot37 * worldXZ) * scaleMid + vec2(0.37, 0.71);
  vec2 ddxMid = (rot37 * ddxW) * scaleMid;
  vec2 ddyMid = (rot37 * ddyW) * scaleMid;
  vec3 aMid = textureGrad(uAlbedoArr, vec3(uvMid, layerIdx), ddxMid, ddyMid).rgb;
  vec3 nMid = textureGrad(uNormalArr, vec3(uvMid, layerIdx), ddxMid, ddyMid).rgb * 2.0 - 1.0;
  nMid.xy = invRot37 * nMid.xy;
  vec3 armMid = textureGrad(uArmArr, vec3(uvMid, layerIdx), ddxMid, ddyMid).rgb;

  if (camDist < 220.0) {
    vec2 uvA = worldXZ * scale;
    vec3 aA = textureGrad(uAlbedoArr, vec3(uvA, layerIdx), ddxW * scale, ddyW * scale).rgb;
    vec3 nA = textureGrad(uNormalArr, vec3(uvA, layerIdx), ddxW * scale, ddyW * scale).rgb * 2.0 - 1.0;
    vec3 armA = textureGrad(uArmArr, vec3(uvA, layerIdx), ddxW * scale, ddyW * scale).rgb;

    float distToMid = smoothstep(110.0, 220.0, camDist);
    float wMid = mix(smoothstep(0.18, 0.82, macroNoise) * 0.56, 1.0, distToMid);
    outAlbedo = mix(aA, aMid, wMid);
    outTsNorm = pbrSafeNormalize(mix(nA, nMid, wMid * 0.75), vec3(0.0, 0.0, 1.0));
    outArm = mix(armA, armMid, wMid);
  } else {
    float scaleFar = scale * 0.12;
    vec2 uvFar = (rot71 * worldXZ) * scaleFar + vec2(0.61, 0.19);
    vec2 ddxFar = (rot71 * ddxW) * scaleFar;
    vec2 ddyFar = (rot71 * ddyW) * scaleFar;
    vec3 aFar = textureGrad(uAlbedoArr, vec3(uvFar, layerIdx), ddxFar, ddyFar).rgb;
    vec3 nFar = textureGrad(uNormalArr, vec3(uvFar, layerIdx), ddxFar, ddyFar).rgb * 2.0 - 1.0;
    nFar.xy = invRot71 * nFar.xy;
    vec3 armFar = textureGrad(uArmArr, vec3(uvFar, layerIdx), ddxFar, ddyFar).rgb;

    float wFar = smoothstep(220.0, 460.0, camDist) * 0.78;
    outAlbedo = mix(aMid, aFar, wFar);
    outTsNorm = pbrSafeNormalize(mix(nMid, nFar, wFar * 0.75), vec3(0.0, 0.0, 1.0));
    outArm = mix(armMid, armFar, wFar);
  }
}

void sampleRockTriplanarFixed(
  vec3 wp,
  vec3 ddxP,
  vec3 ddyP,
  vec3 worldN,
  float scale,
  float layerIdx,
  bool forceSinglePlane,
  out vec3 outAlbedo,
  out vec3 outWorldNorm,
  out vec3 outArm
) {
  // Pure multiplication (NEVER pow(0.0, 4.0) which produces NaN on D3D11 HLSL!)
  vec3 aw = abs(worldN);

  // Fast dominant-axis 1-plane projection on Low/Medium or far distances (3 fetches instead of 9, zero vertical stretching!)
  if (uPbrQuality < 1.5 || forceSinglePlane) {
    if (aw.x >= aw.y && aw.x >= aw.z) {
      vec2 uv = wp.zy * scale;
      outAlbedo = textureGrad(uAlbedoArr, vec3(uv, layerIdx), ddxP.zy * scale, ddyP.zy * scale).rgb;
      outArm = textureGrad(uArmArr, vec3(uv, layerIdx), ddxP.zy * scale, ddyP.zy * scale).rgb;
      vec3 nX = textureGrad(uNormalArr, vec3(uv, layerIdx), ddxP.zy * scale, ddyP.zy * scale).rgb * 2.0 - 1.0;
      outWorldNorm = pbrSafeNormalize(vec3(worldN.x, nX.y * 0.85 + worldN.y, nX.x * 0.85 * sign(worldN.x + 1e-5) + worldN.z), worldN);
    } else if (aw.z >= aw.y) {
      vec2 uv = wp.xy * scale;
      outAlbedo = textureGrad(uAlbedoArr, vec3(uv, layerIdx), ddxP.xy * scale, ddyP.xy * scale).rgb;
      outArm = textureGrad(uArmArr, vec3(uv, layerIdx), ddxP.xy * scale, ddyP.xy * scale).rgb;
      vec3 nZ = textureGrad(uNormalArr, vec3(uv, layerIdx), ddxP.xy * scale, ddyP.xy * scale).rgb * 2.0 - 1.0;
      outWorldNorm = pbrSafeNormalize(vec3(nZ.x * 0.85 * sign(worldN.z + 1e-5) + worldN.x, nZ.y * 0.85 + worldN.y, worldN.z), worldN);
    } else {
      vec2 uv = wp.xz * scale;
      outAlbedo = textureGrad(uAlbedoArr, vec3(uv, layerIdx), ddxP.xz * scale, ddyP.xz * scale).rgb;
      outArm = textureGrad(uArmArr, vec3(uv, layerIdx), ddxP.xz * scale, ddyP.xz * scale).rgb;
      vec3 nY = textureGrad(uNormalArr, vec3(uv, layerIdx), ddxP.xz * scale, ddyP.xz * scale).rgb * 2.0 - 1.0;
      outWorldNorm = pbrSafeNormalize(vec3(nY.x * 0.85 + worldN.x, worldN.y, -nY.y * 0.85 + worldN.z), worldN);
    }
    return;
  }

  vec3 aw2 = aw * aw;
  vec3 w = aw2 * aw2;
  w /= max(0.0001, w.x + w.y + w.z);

  vec2 uvX = wp.zy * scale;
  vec2 uvY = wp.xz * scale;
  vec2 uvZ = wp.xy * scale;

  vec3 aX = textureGrad(uAlbedoArr, vec3(uvX, layerIdx), ddxP.zy * scale, ddyP.zy * scale).rgb;
  vec3 aY = textureGrad(uAlbedoArr, vec3(uvY, layerIdx), ddxP.xz * scale, ddyP.xz * scale).rgb;
  vec3 aZ = textureGrad(uAlbedoArr, vec3(uvZ, layerIdx), ddxP.xy * scale, ddyP.xy * scale).rgb;
  outAlbedo = aX * w.x + aY * w.y + aZ * w.z;

  vec3 armX = textureGrad(uArmArr, vec3(uvX, layerIdx), ddxP.zy * scale, ddyP.zy * scale).rgb;
  vec3 armY = textureGrad(uArmArr, vec3(uvY, layerIdx), ddxP.xz * scale, ddyP.xz * scale).rgb;
  vec3 armZ = textureGrad(uArmArr, vec3(uvZ, layerIdx), ddxP.xy * scale, ddyP.xy * scale).rgb;
  outArm = armX * w.x + armY * w.y + armZ * w.z;

  vec3 nX = textureGrad(uNormalArr, vec3(uvX, layerIdx), ddxP.zy * scale, ddyP.zy * scale).rgb * 2.0 - 1.0;
  vec3 nY = textureGrad(uNormalArr, vec3(uvY, layerIdx), ddxP.xz * scale, ddyP.xz * scale).rgb * 2.0 - 1.0;
  vec3 nZ = textureGrad(uNormalArr, vec3(uvZ, layerIdx), ddxP.xy * scale, ddyP.xy * scale).rgb * 2.0 - 1.0;

  vec3 wnX = vec3(worldN.x, nX.y * 0.90 + worldN.y, nX.x * 0.90 * sign(worldN.x + 1e-5) + worldN.z);
  vec3 wnY = vec3(nY.x * 0.90 + worldN.x, worldN.y, -nY.y * 0.90 + worldN.z);
  vec3 wnZ = vec3(nZ.x * 0.90 * sign(worldN.z + 1e-5) + worldN.x, nZ.y * 0.90 + worldN.y, worldN.z);
  outWorldNorm = pbrSafeNormalize(wnX * w.x + wnY * w.y + wnZ * w.z, worldN);
}

/**
 * Universal coordinate-free downslope erosion height field (ZERO hardcoded peak center, ZERO atan).
 * Works consistently across EVERY mountain in Aurelia!
 */
float universalMountainErosionHeight(vec2 xz, float y, vec2 slopeVec) {
  vec2 adv = xz + slopeVec * (y * 1.55);
  float wx = pbrValueNoise(adv * 0.0024 + vec2(3.1, 7.7)) - 0.5;
  float wy = pbrValueNoise(adv * 0.0024 + vec2(19.4, 11.2)) - 0.5;
  vec2 flowUv = adv * 0.0052 + vec2(wx, wy) * 1.35;

  float n1 = 1.0 - abs(pbrValueNoise(flowUv) * 2.0 - 1.0);
  float n2 = 1.0 - abs(pbrValueNoise(flowUv * 2.15 + vec2(7.3, 13.1)) * 2.0 - 1.0);
  float r1 = n1 * n1;
  float r2 = n2 * n2 * (0.38 + 0.62 * r1);
  float flowRidges = r1 * 0.58 + r2 * 0.42;
  if (uPbrQuality >= 1.5) {
    float n3 = 1.0 - abs(pbrValueNoise(flowUv * 4.35 + vec2(23.7, 5.9)) * 2.0 - 1.0);
    float r3 = n3 * n3 * (0.35 + 0.65 * r2);
    flowRidges = r1 * 0.48 + r2 * 0.32 + r3 * 0.20;
  }

  vec2 cragUv = xz * 0.0068 + vec2(wx, wy) * 0.95;
  float c1 = 1.0 - abs(pbrValueNoise(cragUv) * 2.0 - 1.0);
  float rockCrags = c1 * c1;
  if (uPbrQuality >= 1.5) {
    float c2 = 1.0 - abs(pbrValueNoise(cragUv * 2.35 + vec2(17.1, 9.4)) * 2.0 - 1.0);
    rockCrags = c1 * c1 * 0.62 + c2 * c2 * 0.38;
  }

  return clamp(flowRidges * 0.62 + rockCrags * 0.38, 0.0, 1.0);
}

vec4 evalUniversalMountainErosion(vec3 worldPos, vec3 macroN, float slopeDeg, float minY) {
  float slopeStart = uPbrQuality < 1.5 ? 21.5 : 13.0;
  float mask = smoothstep(minY, minY + 95.0, worldPos.y) * smoothstep(slopeStart, slopeStart + 9.0, slopeDeg);
  if (mask < 0.005) return vec4(0.5, 0.0, 0.0, 0.0);

  vec2 slopeVec = macroN.xz;
  vec2 down2 = normalize(slopeVec + vec2(1e-5, 0.0));
  vec2 across2 = vec2(-down2.y, down2.x);
  float eps = 18.0;
  float hc = universalMountainErosionHeight(worldPos.xz, worldPos.y, slopeVec);
  float ha = universalMountainErosionHeight(worldPos.xz + across2 * eps, worldPos.y, slopeVec);
  float dAcross = clamp((ha - hc) * 3.8, -1.15, 1.15);
  float dDown = 0.0;
  if (uPbrQuality >= 1.5) {
    float hd = universalMountainErosionHeight(worldPos.xz + down2 * eps, worldPos.y - eps * 0.35, slopeVec);
    dDown = clamp((hd - hc) * 2.2, -0.80, 0.80);
  }
  return vec4(hc, dAcross, mask, dDown);
}

/**
 * Branchless data-driven 4-layer splat evaluator for ALL 20 regions (reads 4 vec4 uniforms).
 * Zero 20-way if/else bloat -> keeps 0.005 Medium <= 11 ms and every region >= 60 fps on T500!
 */
void computeRegionSplat20(
  int regIdx,
  vec3 worldPos,
  float slopeDeg,
  float moisture,
  float roadBlend,
  float treeDensity,
  float coastW,
  float macroDrift,
  float patchA,
  float fineNoise,
  out ivec4 outLayers,
  out vec4 outWeights,
  out vec2 outRoughRange,
  out vec3 outTwilightBounce
) {
  int idx = clamp(regIdx, 0, 19);
  vec4 rL = uRegLayers[idx];
  vec4 pA = uRegSplatA[idx];
  vec4 pB = uRegSplatB[idx];
  vec4 tw = uRegTwilight[idx];

  outLayers = ivec4(int(rL.x + 0.5), int(rL.y + 0.5), int(rL.z + 0.5), int(rL.w + 0.5));
  outTwilightBounce = tw.rgb;

  float rockBreak = (patchA * 0.58 + fineNoise * 0.42) - 0.5;
  float slopeT = smoothstep(3.5, 21.0, slopeDeg);
  float altT = smoothstep(32.0, 260.0, worldPos.y);
  float dryT = 1.0 - smoothstep(0.22, 0.72, moisture);

  float w1 = pA.x + slopeT * pA.y + (pA.z >= 0.0 ? altT * pA.z : dryT * (-pA.z)) + (macroDrift - 0.5) * 0.18 + (fineNoise - 0.5) * 0.05;
  // Region [11] road gravel boost (preserves exact Phase 3A close-out)
  // Beds of gravel and cobble; the stones themselves lie in the same places (stoneBed in GroundClutter.ts)
  if (idx == 10) {
    float bedP = 0.5 + 0.25 * (sin(worldPos.x * 0.093 + 1.6 * sin(worldPos.z * 0.061)) + sin(worldPos.z * 0.117 + 1.3 * sin(worldPos.x * 0.047 + 2.0)));
    w1 += roadBlend * 0.22 + smoothstep(0.42, 0.78, bedP + (fineNoise - 0.5) * 0.3) * 0.62 - 0.1;
  }
  // Region [2] tree canopy opens sunlit grass glades where treeDensity is low!
  if (idx == 1) w1 = clamp(0.12 + (1.0 - smoothstep(0.08, 0.52, treeDensity)) * (1.0 - roadBlend * 0.85) * 0.58 + (macroDrift - 0.5) * 0.14, 0.10, 0.74);
  // Region [5] high-altitude wind-swept slate & snow basins (> 380 m, keeps slate rock exposed so distinct from [17]!)
  if (idx == 3) w1 = clamp(smoothstep(380.0, 560.0, worldPos.y + rockBreak * 95.0) * (1.0 - smoothstep(20.0, 27.0, slopeDeg + rockBreak * 10.0)) * (0.48 + 0.32 * patchA), 0.04, 0.64);
  // Region [18] lakeside silvery shingle shore (L0) with cool green meadow (L1) inland
  if (idx == 16) w1 = clamp(0.18 + (1.0 - coastW) * smoothstep(5.0, 26.0, worldPos.y) * 0.56 + (macroDrift - 0.5) * 0.16, 0.12, 0.72);
  // Region [21] broken sword peninsula: coarse grey-brown rock (L0) with yellow-green turf (L1) in hollows & gentle basins
  if (idx == 19) {
    float hollowMask = smoothstep(0.24, 0.64, moisture) * (1.0 - smoothstep(4.0, 15.0, slopeDeg)) * smoothstep(0.26, 0.72, patchA);
    w1 = clamp(0.18 + hollowMask * 0.64, 0.14, 0.76);
  }
  // Region [15] East Coast: bright shell sand (L0) with scattered coastal pebbles (L1)
  if (idx == 14) {
    float pebblePatch = smoothstep(0.52, 0.80, patchA) * 0.34 + smoothstep(0.62, 0.88, fineNoise) * 0.18;
    w1 = clamp(0.06 + pebblePatch + slopeT * 0.22, 0.04, 0.48);
  }
  // Region [6] deep seabed depth stratification (water untouched)
  float seabedDeep = 0.0;
  if (idx == 4) {
    float depth = max(0.0, -worldPos.y);
    w1 = smoothstep(14.0, 42.0, depth);
    seabedDeep = smoothstep(46.0, 86.0, depth);
  }
  w1 = clamp(w1, 0.01, 0.88);
  float w0 = 1.0 - w1;

  // Layer 3 accent: moisture channels, roads/paths, real tree-cluster leaf-litter, or biome special (snow cap / beach ring / deep silt)
  float moistW = smoothstep(0.34, 0.78, moisture) * pB.x;
  float roadW = roadBlend * pB.y;
  float treeW = smoothstep(0.16, 0.70, treeDensity) * pB.z;
  float w3 = clamp(max(max(moistW, roadW), treeW), 0.0, 0.82);
  if (idx == 1) w3 = clamp(max(max(treeW, roadW), moistW) + (patchA - 0.5) * 0.14, 0.08, 0.82);
  if (idx == 2) w3 = clamp(smoothstep(640.0, 740.0, worldPos.y + rockBreak * 65.0) * (1.0 - smoothstep(26.0, 32.0, slopeDeg + rockBreak * 8.0)), 0.0, 0.86);
  if (idx == 4) w3 = seabedDeep;
  if (idx == 13) w3 = clamp(max(max(coastW, 1.0 - smoothstep(3.0, 15.0, worldPos.y)) * (1.0 - smoothstep(12.0, 20.0, slopeDeg)), roadW), 0.0, 0.88);
  w0 *= (1.0 - w3);
  w1 *= (1.0 - w3 * 0.72);

  // Layer 2 cliff rock: crisp noise-broken boundary (especially crisp 5-deg boundary on [17] arctic mountains!)
  float altRelief = (idx == 15) ? smoothstep(140.0, 620.0, worldPos.y) * 5.0 : 0.0;
  float breakAmp = (idx == 10) ? 0.0 : 12.0;
  float w2 = smoothstep(pA.w, pA.w + tw.w, slopeDeg + rockBreak * breakAmp - altRelief);
  w0 *= (1.0 - w2);
  w1 *= (1.0 - w2);
  w3 *= (1.0 - w2);

  float sum = max(0.0001, w0 + w1 + w2 + w3);
  outWeights = vec4(w0, w1, w2, w3) / sum;
  outRoughRange = vec2(mix(pB.w, 0.88, w2), mix(min(0.96, pB.w + 0.14), 0.96, w2));
}
`;

export function attachTerrainPbrSplat(
  mat: THREE.MeshStandardMaterial,
  pbrUniforms: SharedTerrainPbrUniforms,
  mode: 'near' | 'far',
): void {
  const prevOnBeforeCompile = mat.onBeforeCompile;
  const prevCacheKey = mat.customProgramCacheKey?.bind(mat);

  mat.defines = mat.defines || {};
  mat.defines.USE_PBR_TERRAIN_NORMAL = 1;

  mat.customProgramCacheKey = () => {
    const base = prevCacheKey ? prevCacheKey() : '';
    return `${base}|p3b_all20_v1_${mode}`;
  };

  mat.onBeforeCompile = (shader, renderer) => {
    if (prevOnBeforeCompile) prevOnBeforeCompile(shader, renderer);

    shader.uniforms.uPbrReady = pbrUniforms.uPbrReady;
    shader.uniforms.uPbrQuality = pbrUniforms.uPbrQuality;
    shader.uniforms.uPbrDebugMode = pbrUniforms.uPbrDebugMode;
    shader.uniforms.uTwilightFactor = pbrUniforms.uTwilightFactor;
    shader.uniforms.uAlbedoArr = pbrUniforms.uAlbedoArr;
    shader.uniforms.uNormalArr = pbrUniforms.uNormalArr;
    shader.uniforms.uArmArr = pbrUniforms.uArmArr;
    shader.uniforms.uMacroNormalMap = pbrUniforms.uMacroNormalMap;
    shader.uniforms.uRegionMap = pbrUniforms.uRegionMap;
    shader.uniforms.uMacroBounds = pbrUniforms.uMacroBounds;
    shader.uniforms.uMatCalib = pbrUniforms.uMatCalib;
    shader.uniforms.uMatRawLuma = pbrUniforms.uMatRawLuma;
    shader.uniforms.uMatTileScale = pbrUniforms.uMatTileScale;
    shader.uniforms.uRegLayers = pbrUniforms.uRegLayers;
    shader.uniforms.uRegSplatA = pbrUniforms.uRegSplatA;
    shader.uniforms.uRegSplatB = pbrUniforms.uRegSplatB;
    shader.uniforms.uRegTwilight = pbrUniforms.uRegTwilight;
    shader.uniforms.uRegChar = pbrUniforms.uRegChar;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        attribute vec4 aPbrMeta;
        attribute vec4 aPbrRegion;
        varying vec4 vPbrMeta;
        varying vec4 vPbrRegion;
        varying vec3 vPbrWorldPos;
        varying vec3 vPbrWorldNormal;
        `,
      )
      .replace(
        '#include <worldpos_vertex>',
        /* glsl */ `
        #include <worldpos_vertex>
        vPbrMeta = aPbrMeta;
        vPbrRegion = aPbrRegion;
        vec4 pbrWp = modelMatrix * vec4( transformed, 1.0 );
        vPbrWorldPos = pbrWp.xyz;
        vPbrWorldNormal = normalize( mat3( modelMatrix ) * objectNormal );
        `,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        varying vec4 vPbrMeta;
        varying vec4 vPbrRegion;
        varying vec3 vPbrWorldPos;
        varying vec3 vPbrWorldNormal;
        ${TERRAIN_PBR_COMMON_GLSL}
        `,
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `
        #include <color_fragment>
        vec3 pbrDdxP = dFdx(vPbrWorldPos);
        vec3 pbrDdyP = dFdy(vPbrWorldPos);
        float pbrGroundW = vPbrMeta.x;
        float pbrMoist = vPbrMeta.y;
        float pbrRoadW = vPbrMeta.z;
        float pbrMtnW = vPbrMeta.w;
        float pbrTreeDens = vPbrRegion.x;
        float pbrActive = max(pbrGroundW, pbrMtnW);
        float pbrRoughOverride = -1.0;
        vec3 pbrEmber = vec3(0.0);
        float pbrAoFactor = 1.0;
        vec3 pbrIndirectMul = vec3(1.0);
        vec3 pbrFinalWorldNormal = pbrSafeNormalize(vPbrWorldNormal, vec3(0.0, 1.0, 0.0));
        vec3 pbrDebugMacroVis = vec3(0.0);

        if (uPbrReady > 0.5 && (pbrActive > 0.004 || uPbrDebugMode > 0.5)) {
          float camDist = length(cameraPosition - vPbrWorldPos);
          vec2 mUv = (vPbrWorldPos.xz - uMacroBounds.xy) * uMacroBounds.zw;
          vec4 macroSample = texture(uMacroNormalMap, clamp(mUv, vec2(0.001), vec2(0.999)));
          vec2 mNxz = macroSample.rg * 2.0 - 1.0;
          float mNy = sqrt(max(0.02, 1.0 - min(0.98, dot(mNxz, mNxz))));
          vec3 macroN = pbrSafeNormalize(vec3(mNxz.x, mNy, mNxz.y), vec3(0.0, 1.0, 0.0));
          pbrDebugMacroVis = macroN * 0.5 + 0.5;

          float macroNormalBlend = ${mode === 'far' ? '0.94' : 'smoothstep(320.0, 1250.0, camDist) * 0.85'};
          vec3 baseWorldN = pbrSafeNormalize(mix(pbrFinalWorldNormal, macroN, macroNormalBlend), vec3(0.0, 1.0, 0.0));
          float slopeDeg = degrees(acos(clamp(baseWorldN.y, 0.0, 1.0)));

          float macroDrift = pbrFbm(vPbrWorldPos.xz * 0.0018 + vec2(3.1, 7.4));
          float patchA = pbrFbm(vPbrWorldPos.xz * 0.011 + vec2(11.3, 4.7));
          float patchB = uPbrQuality >= 1.5
            ? pbrFbm(vPbrWorldPos.xz * 0.042 + vec2(19.3, 11.2))
            : pbrValueNoise(vPbrWorldPos.xz * 0.042 + vec2(19.3, 11.2));
          float macroVar = uPbrQuality >= 1.5
            ? pbrFbm(vPbrWorldPos.xz * 0.0028 + vec2(41.7, 23.9))
            : (macroDrift * 0.65 + patchA * 0.35);
          float microVar = pbrValueNoise(vPbrWorldPos.xz * 0.14);

          int regA, regB;
          float wB, mapCoastW;
          sampleRegionBlend20(mUv, regA, regB, wB, mapCoastW);
          float pbrCoastW = max(vPbrRegion.y, mapCoastW);

          ivec4 ly;
          vec4 sw;
          vec2 roughRange;
          vec3 twBounceA;
          computeRegionSplat20(regA, vPbrWorldPos, slopeDeg, pbrMoist, pbrRoadW, pbrTreeDens, pbrCoastW, macroDrift, patchA, patchB, ly, sw, roughRange, twBounceA);
          vec4 charA = uRegChar[clamp(regA, 0, 19)];
          float grainMul = charA.w;

          vec4 cal0 = uMatCalib[ly.x];
          vec4 cal1 = uMatCalib[ly.y];
          vec4 cal2 = uMatCalib[ly.z];
          vec4 cal3 = uMatCalib[ly.w];
          float rl0 = uMatRawLuma[ly.x];
          float rl1 = uMatRawLuma[ly.y];
          float rl2 = uMatRawLuma[ly.z];
          float rl3 = uMatRawLuma[ly.w];
          float sc0 = uMatTileScale[ly.x] * grainMul;
          float sc1 = uMatTileScale[ly.y] * grainMul;
          float sc2 = uMatTileScale[ly.z] * grainMul;
          float sc3 = uMatTileScale[ly.w] * grainMul;

          vec3 farMeanCol = (cal0.rgb * sw.x + cal1.rgb * sw.y + cal2.rgb * sw.z + cal3.rgb * sw.w) * charA.rgb;
          vec3 twBounce = twBounceA;

          // Smooth Voronoi border blend with neighbor region regB (0 extra work inside interiors where wB < 0.03!)
          ivec4 lyB = ly;
          vec4 swB = sw;
          vec3 farMeanB = farMeanCol;
          if (wB > 0.03 && regB != regA) {
            vec2 roughRangeB;
            vec3 twBounceB;
            computeRegionSplat20(regB, vPbrWorldPos, slopeDeg, pbrMoist, pbrRoadW, pbrTreeDens, pbrCoastW, macroDrift, patchA, patchB, lyB, swB, roughRangeB, twBounceB);
            vec4 charB = uRegChar[clamp(regB, 0, 19)];
            farMeanB = (uMatCalib[lyB.x].rgb * swB.x + uMatCalib[lyB.y].rgb * swB.y + uMatCalib[lyB.z].rgb * swB.z + uMatCalib[lyB.w].rgb * swB.w) * charB.rgb;
            farMeanCol = mix(farMeanCol, farMeanB, wB);
            roughRange = mix(roughRange, roughRangeB, wB);
            twBounce = mix(twBounceA, twBounceB, wB);
          }

          float largeTone = mix(0.88, 1.13, macroVar) * mix(0.94, 1.06, patchB);
          vec3 pbrAlbedo = farMeanCol * largeTone;
          vec3 pbrWN = baseWorldN;
          float pbrRough = mix(roughRange.x, roughRange.y, 0.5);
          float pbrAo = 0.96;

          // Region-aware twilight indirect fill (1.0 at noon/day; tames arctic snow & warms woodland bounce in twilight!)
          // Daylight under the closed canopies of [13]/[20]/[8] is filtered and bounced by leaves and litter: without it the
          // tree shade is lit by blue sky only and turns navy-black.
          vec3 dayBounce = vec3(1.0);
          if (regA == 12 || regA == 18 || regA == 7) {
            vec3 leafLight = regA == 12 ? vec3(8.6, 4.5, 2.3) : regA == 18 ? vec3(2.6, 1.8, 0.95) : vec3(6.6, 3.8, 1.3);
            dayBounce = mix(vec3(1.0), leafLight, mix(0.75, 1.0, smoothstep(0.0, 0.25, pbrTreeDens)));
          }
          pbrIndirectMul = mix(mix(vec3(1.0), dayBounce, pbrGroundW), mix(vec3(1.0), twBounce, pbrGroundW), uTwilightFactor);

          // Pre-compute mountain erosion mask BEFORE near-ground sampling so solid mountain faces skip overwritten ground fetches!
          // [9] Howling Cliffs uses authored horizontal sedimentary limestone strata on its mid-elevation walls (< 340 m) -> avoids double cliff+erosion cost!
          float preMtnMinY = (regA == 15) ? 30.0 : (regA == 8 ? 340.0 : (uPbrQuality < 1.5 ? 210.0 : 150.0));
          float preSlopeStart = uPbrQuality < 1.5 ? 21.5 : 13.0;
          float preMtnMask = (pbrMtnW > 0.004)
            ? smoothstep(preMtnMinY, preMtnMinY + 95.0, vPbrWorldPos.y) * smoothstep(preSlopeStart, preSlopeStart + 9.0, slopeDeg) * clamp(pbrMtnW, 0.0, 1.0)
            : 0.0;

          ${
            mode === 'near'
              ? /* glsl */ `
          float detailFade = 1.0 - smoothstep(1400.0, 2650.0, camDist);
          if (pbrGroundW > 0.004 && detailFade > 0.01 && preMtnMask < 0.86) {
            vec3 a0 = vec3(rl0), n0 = vec3(0.0, 0.0, 1.0), arm0 = vec3(0.85, 0.85, 0.0);
            vec3 a1 = vec3(rl1), n1 = vec3(0.0, 0.0, 1.0), arm1 = vec3(0.85, 0.80, 0.0);
            vec3 a3 = vec3(rl3), n3 = vec3(0.0, 0.0, 1.0), arm3 = vec3(0.85, 0.88, 0.0);
            bool hiQ = uPbrQuality >= 1.5;
            bool medClose = camDist < 85.0;
            float wThresh = hiQ ? 0.065 : 0.095;

            if (sw.x > wThresh) samplePbrLayerPlanar(vPbrWorldPos.xz, pbrDdxP.xz, pbrDdyP.xz, sc0, float(ly.x), patchB, camDist, (hiQ && sw.x >= 0.22) || (medClose && sw.x >= 0.44), (hiQ && sw.x >= 0.14) || sw.x >= 0.30, a0, n0, arm0);
            if (sw.y > wThresh) samplePbrLayerPlanar(vPbrWorldPos.xz, pbrDdxP.xz, pbrDdyP.xz, sc1, float(ly.y), patchA, camDist, (hiQ && sw.y >= 0.22) || (medClose && sw.y >= 0.44), (hiQ && sw.y >= 0.14) || sw.y >= 0.30, a1, n1, arm1);
            if (sw.w > wThresh) samplePbrLayerPlanar(vPbrWorldPos.xz, pbrDdxP.xz, pbrDdyP.xz, sc3, float(ly.w), microVar, camDist, (hiQ && sw.w >= 0.22) || (medClose && sw.w >= 0.44), (hiQ && sw.w >= 0.14) || sw.w >= 0.30, a3, n3, arm3);

            vec3 a2 = vec3(rl2), arm2 = vec3(0.85, 0.86, 0.0);
            vec3 wn2 = baseWorldN;
            if (sw.z > wThresh) {
              if (uPbrQuality >= 0.5 && slopeDeg > 17.0) {
                float cliffScale = camDist < 260.0 ? sc2 : sc2 * 0.19;
                sampleRockTriplanarFixed(vPbrWorldPos, pbrDdxP, pbrDdyP, baseWorldN, cliffScale, float(ly.z), camDist > 340.0, a2, wn2, arm2);
              } else {
                vec3 n2ts;
                samplePbrLayerPlanar(vPbrWorldPos.xz, pbrDdxP.xz, pbrDdyP.xz, sc2, float(ly.z), patchA, camDist, hiQ && sw.z >= 0.24, (hiQ && sw.z >= 0.14) || sw.z >= 0.30, a2, n2ts, arm2);
                wn2 = pbrSafeNormalize(vec3(baseWorldN.x + n2ts.x * 0.75, baseWorldN.y, baseWorldN.z - n2ts.y * 0.75), baseWorldN);
              }
            }

            float h0 = arm0.r + sw.x * 1.15;
            float h1 = arm1.r * 1.12 + sw.y * 1.20;
            float h2 = arm2.r + sw.z * 1.15;
            float h3 = arm3.r + sw.w * 1.15;
            float hMax = max(max(h0, h1), max(h2, h3)) - 0.24;
            vec4 hw = vec4(
              sw.x > 0.005 ? max(0.0, h0 - hMax) * sw.x : 0.0,
              sw.y > 0.005 ? max(0.0, h1 - hMax) * sw.y : 0.0,
              sw.z > 0.005 ? max(0.0, h2 - hMax) * sw.z : 0.0,
              sw.w > 0.005 ? max(0.0, h3 - hMax) * sw.w : 0.0
            );
            float hwSum = hw.x + hw.y + hw.z + hw.w;
            hw = hwSum > 1e-5 ? (hw / hwSum) : sw;

            vec3 nearAlbedo = (
              calibratePbrAlbedo(a0, cal0, rl0) * hw.x +
              calibratePbrAlbedo(a1, cal1, rl1) * hw.y +
              calibratePbrAlbedo(a2, cal2, rl2) * hw.z +
              calibratePbrAlbedo(a3, cal3, rl3) * hw.w
            ) * charA.rgb;
            nearAlbedo *= largeTone;

            // Smooth cross-border blending with neighbor region regB (only inside Voronoi transition zone!)
            if (wB > 0.03 && regB != regA) {
              int bDom = swB.z > 0.45 ? lyB.z : (swB.y > swB.x ? lyB.y : lyB.x);
              vec3 aB, nB, armB;
              samplePbrLayerPlanar(vPbrWorldPos.xz, pbrDdxP.xz, pbrDdyP.xz, uMatTileScale[bDom], float(bDom), patchA, camDist, hiQ, hiQ, aB, nB, armB);
              vec3 bDetail = calibratePbrAlbedo(aB, uMatCalib[bDom], uMatRawLuma[bDom]);
              float bDomL = max(0.02, dot(uMatCalib[bDom].rgb, vec3(0.2126, 0.7152, 0.0722)));
              vec3 bCol = (bDetail / bDomL) * farMeanB * largeTone;
              nearAlbedo = mix(nearAlbedo, bCol, wB);
              n0 = mix(n0, nB, wB);
              arm0 = mix(arm0, armB, wB);
            }

            // Coastal beach sand blend for non-arctic, non-seabed, non-already-sandy shorelines
            if (pbrCoastW > 0.02 && regA != 15 && regA != 4 && regA != 5 && regA != 13 && regA != 14 && regA != 16 && vPbrWorldPos.y > -0.5 && slopeDeg < 22.0) {
              vec3 aC, nC, armC;
              samplePbrLayerPlanar(vPbrWorldPos.xz, pbrDdxP.xz, pbrDdyP.xz, uMatTileScale[17], 17.0, patchA, camDist, hiQ, hiQ, aC, nC, armC);
              vec3 sandCol = calibratePbrAlbedo(aC, uMatCalib[17], uMatRawLuma[17]) * largeTone;
              float cw = pbrCoastW * (1.0 - smoothstep(12.0, 22.0, slopeDeg));
              nearAlbedo = mix(nearAlbedo, sandCol, cw);
              n0 = mix(n0, nC, cw);
              arm0 = mix(arm0, armC, cw);
            }

            // Biome-specific texture character details (0 extra texture fetches!):
            float biomeRoughMod = 0.0;
            // [9] Howling Cliffs: horizontal sedimentary limestone strata on slopes > 9 deg (eliminates flat purple-grey!)
            if (regA == 8 && slopeDeg > 9.0) {
              float sWarp = patchA * 2.2 + macroDrift * 4.5;
              float strata1 = sin((vPbrWorldPos.y + sWarp) * 1.45) * 0.5 + 0.5;
              float strata2 = sin((vPbrWorldPos.y * 3.8 + sWarp * 1.6)) * 0.5 + 0.5;
              float strataBand = strata1 * 0.65 + strata2 * 0.35;
              float strataMask = smoothstep(9.0, 22.0, slopeDeg);
              vec3 lightLimestone = vec3(1.24, 1.18, 1.02);
              vec3 darkBed = vec3(0.76, 0.72, 0.62);
              nearAlbedo *= mix(vec3(1.0), mix(darkBed, lightLimestone, strataBand), strataMask * 0.78);
              n0.y += (strata2 - 0.5) * 0.45 * strataMask;
            }
            // [10] Burnt Land: charcoal/ash-black dominant (Lab L* ~20-28) + jagged broken Voronoi ember fissures (ZERO grid or cobble tiles!)
            if (regA == 9) {
              // Large-scale ash-drift & charred-soot variation breaks any aerial repetition
              float ashBlanket = smoothstep(0.22, 0.80, macroDrift * 0.55 + patchA * 0.45);
              float sootShade = mix(0.66, 1.24, macroVar) * mix(0.84, 1.14, ashBlanket);
              nearAlbedo *= sootShade;

              // High-frequency domain-warped Voronoi fractures -> ragged natural volcanic cracks over 8-10% of ground
              float crackFade = 1.0 - smoothstep(130.0, 380.0, camDist);
              if (crackFade > 0.01) {
                const mat2 rotCrack1 = mat2(0.848, -0.530, 0.530, 0.848);
                const mat2 rotCrack2 = mat2(-0.375, -0.927, 0.927, -0.375);
                vec2 wPos = vPbrWorldPos.xz;
                // Two-octave jagged micro-warp bends straight Voronoi edges into organic irregular fractures
                vec2 jWarp = (vec2(pbrValueNoise(wPos * 0.88 + vec2(3.7, 1.9)), pbrValueNoise(wPos * 0.88 + vec2(19.1, 14.3))) - 0.5) * 0.68
                           + (vec2(pbrValueNoise(wPos * 2.35 + vec2(8.2, 23.1)), pbrValueNoise(wPos * 2.35 + vec2(31.4, 5.7))) - 0.5) * 0.28;
                vec2 pC1 = (rotCrack1 * wPos) * 0.22 + vec2(patchA - 0.5, patchB - 0.5) * 1.65 + jWarp;
                float edge1 = pbrVoronoiCrackEdge(pC1);
                // Break closed polygons stochastically so fissures look fractured & irregular, never geometric tiles
                float breakMask = smoothstep(0.24, 0.72, pbrValueNoise(wPos * 0.46 + vec2(11.7, 6.3)));
                float primaryCrack = (1.0 - smoothstep(0.006, 0.036, edge1)) * (0.34 + 0.66 * breakMask);

                float secondaryCrack = 0.0;
                if (camDist < 95.0) {
                  vec2 pC2 = (rotCrack2 * wPos) * 0.52 + jWarp * 1.15 + vec2(patchB - 0.5, microVar - 0.5) * 0.90;
                  float edge2 = pbrVoronoiCrackEdge(pC2);
                  secondaryCrack = (1.0 - smoothstep(0.005, 0.026, edge2)) * breakMask * (1.0 - smoothstep(30.0, 75.0, camDist)) * 0.65;
                }

                // Patchy fractured-crust zones separated by smooth blanketed charcoal ash drifts
                float crackZone = smoothstep(0.16, 0.68, patchA * 0.58 + (1.0 - macroDrift) * 0.42) * (1.0 - smoothstep(18.0, 30.0, slopeDeg));
                // Cracks either glow or break off: half-lit brown edges would only muddy the neutral ash
                float crackMask = smoothstep(0.12, 0.60, max(primaryCrack, secondaryCrack)) * smoothstep(0.10, 0.45, crackZone) * crackFade;

                // Charred dark lip around an ember core that emits its own light, so it also glows in shadow and at twilight.
                float lipMask = (1.0 - smoothstep(0.03, 0.11, edge1)) * crackZone * crackFade * (1.0 - crackMask);
                nearAlbedo *= mix(1.0, 0.62, lipMask * 0.72);
                nearAlbedo = mix(nearAlbedo, vec3(0.16, 0.018, 0.003), crackMask);
                // Deep red rim -> orange core, like cooling lava
                pbrEmber = mix(vec3(0.42, 0.022, 0.002), vec3(0.90, 0.092, 0.003), crackMask * crackMask) * mix(0.75, 1.20, microVar) * mix(1.0, 0.70, uTwilightFactor) * (crackMask * detailFade * pbrGroundW);
                n0.xy += vec2(primaryCrack - secondaryCrack) * 0.24 * crackZone;
              }
              biomeRoughMod = 0.07;
            }
            // [8] Swamp: carpets of green bog moss between seeps of black, glossy wet peat
            if (regA == 7) {
              float flatBog = 1.0 - smoothstep(10.0, 20.0, slopeDeg);
              float mossMask = smoothstep(0.38, 0.62, patchA * 0.50 + macroDrift * 0.30 + microVar * 0.20) * flatBog;
              float seepMask = smoothstep(0.56, 0.70, patchB * 0.62 + (1.0 - macroDrift) * 0.38) * flatBog;
              nearAlbedo = mix(nearAlbedo, nearAlbedo * vec3(1.00, 1.20, 0.19), mossMask * 0.90);
              nearAlbedo *= mix(1.0, 0.46, seepMask);
              biomeRoughMod = -0.26 * seepMask;
            }
            // [11] Red steppe: pale dust blown over darker crusted earth
            if (regA == 10) {
              float crust = smoothstep(0.34, 0.66, patchA * 0.55 + patchB * 0.25 + microVar * 0.2);
              nearAlbedo *= mix(vec3(0.74, 0.72, 0.74), vec3(1.16, 1.1, 1.04), crust);
            }
            // [15] East Coast: darker glossy wet-sand band near water (y < 2.4 m)
            if (regA == 14 && vPbrWorldPos.y < 2.4) {
              float wetBand = (1.0 - smoothstep(0.2, 2.4, vPbrWorldPos.y)) * (1.0 - smoothstep(10.0, 20.0, slopeDeg));
              nearAlbedo *= mix(1.0, 0.54, wetBand);
              biomeRoughMod = -0.48 * wetBand;
            }

            vec3 tsRaw = n0 * hw.x + n1 * hw.y + n3 * hw.w;
            vec3 tsPlanar = pbrSafeNormalize(tsRaw, vec3(0.0, 0.0, 1.0));
            float normStrength = mix(regA == 15 ? 0.92 : 1.18, 0.55, smoothstep(18.0, 260.0, camDist));
            vec3 planarWN = pbrSafeNormalize(vec3(
              baseWorldN.x + tsPlanar.x * normStrength,
              baseWorldN.y,
              baseWorldN.z - tsPlanar.y * normStrength
            ), baseWorldN);
            vec3 nearWN = pbrSafeNormalize(mix(planarWN, wn2, hw.z), baseWorldN);

            vec3 nearArm = arm0 * hw.x + arm1 * hw.y + arm2 * hw.z + arm3 * hw.w;
            float nearRough = clamp(mix(roughRange.x, roughRange.y, nearArm.g) + (macroVar - 0.5) * 0.05 + biomeRoughMod, 0.24, 0.96);
            float nearAo = clamp(mix(0.80, 1.04, nearArm.r), 0.80, 1.04);

            pbrAlbedo = mix(pbrAlbedo, nearAlbedo, detailFade);
            pbrWN = pbrSafeNormalize(mix(pbrWN, nearWN, detailFade), baseWorldN);
            pbrRough = mix(mix(roughRange.x, roughRange.y, 0.5), nearRough, detailFade);
            pbrAo = mix(0.96, nearAo, detailFade);
          }
          `
              : /* glsl */ `
          if (pbrCoastW > 0.02 && regA != 15 && regA != 4 && regA != 5 && regA != 13 && regA != 14 && regA != 16 && vPbrWorldPos.y > -0.5 && slopeDeg < 22.0) {
            float cw = pbrCoastW * (1.0 - smoothstep(12.0, 22.0, slopeDeg));
            pbrAlbedo = mix(pbrAlbedo, uMatCalib[17].rgb * largeTone, cw);
          }
          `
          }

          // Apply ground PBR (Hub stays 100% untouched where pbrGroundW == 0)
          if (pbrGroundW > 0.004) {
            // Deep ocean floor silt in [6] absorbs red light at >28 m depth (keeps S3 underwater R/G natural without changing water shading)
            if (regA == 4 && vPbrWorldPos.y < -28.0) {
              float deepF = smoothstep(28.0, 75.0, -vPbrWorldPos.y);
              pbrAlbedo *= mix(vec3(1.0), vec3(0.62, 0.88, 1.04), deepF);
              // sand combed into ripples by the current, with pale drifts between darker silt
              vec2 sp = vPbrWorldPos.xz;
              float drift = 0.5 + 0.25 * (sin(sp.x * 0.071 + 1.9 * sin(sp.y * 0.043)) + sin(sp.y * 0.089 + 1.4 * sin(sp.x * 0.037)));
              float phase = dot(sp, vec2(0.83, 0.56)) * 3.1 + 1.7 * sin(sp.x * 0.21) + 1.5 * sin(sp.y * 0.27 + 1.0);
              float comb = 0.5 + 0.5 * sin(phase);
              float nearSand = (1.0 - smoothstep(60.0, 190.0, distance(cameraPosition, vPbrWorldPos))) * (1.0 - smoothstep(12.0, 24.0, slopeDeg)) * deepF;
              pbrAlbedo *= mix(0.72, 1.7, smoothstep(0.3, 0.75, drift)) * mix(1.0, 0.72 + 0.5 * comb * comb, nearSand);
              pbrWN = normalize(pbrWN - vec3(0.83, 0.0, 0.56) * cos(phase) * 0.3 * nearSand);
              // the dome lights the seabed around it
              float fromDome = length(sp - vec2(${SEA_PALACE.x.toFixed(1)}, ${SEA_PALACE.z.toFixed(1)})) - ${AIR_DOME.r.toFixed(1)};
              pbrEmber += pbrAlbedo * vec3(0.7, 1.0, 1.0) * 3.2 * exp(-max(fromDome, 0.0) / 30.0);
            }
            diffuseColor.rgb = mix(diffuseColor.rgb, pbrAlbedo, pbrGroundW);
            pbrFinalWorldNormal = pbrSafeNormalize(mix(pbrFinalWorldNormal, pbrWN, pbrGroundW), baseWorldN);
            pbrRoughOverride = mix(0.90, pbrRough, pbrGroundW);
            pbrAoFactor = mix(1.0, pbrAo, pbrGroundW);
          }

          // Universal coordinate-free downslope mountain erosion across ALL mountains in Aurelia!
          // In [17] Arctic Tundra starts at y > 30 m so coastal fjord walls have crisp rock/snow separation down to water!
          if (preMtnMask > 0.004) {
            vec4 ero = evalUniversalMountainErosion(vPbrWorldPos, macroN, slopeDeg, preMtnMinY);
            float eroRidge = ero.x;
            float eroDAcross = ero.y;
            float eroMask = ero.z;
            float eroDDown = ero.w;

            if (eroMask > 0.005) {
              vec2 down2 = normalize(vec2(macroN.x, macroN.z) + vec2(1e-5, 0.0));
              vec2 across2 = vec2(-down2.y, down2.x);
              vec3 eroN = pbrSafeNormalize(
                baseWorldN + (vec3(across2.x, 0.0, across2.y) * eroDAcross + vec3(down2.x, 0.0, down2.y) * eroDDown) * (0.72 * eroMask),
                baseWorldN
              );

              pbrDebugMacroVis = mix(pbrDebugMacroVis, eroN * 0.5 + 0.5, eroMask * 0.92);

              int rockIdx = ly.z;
              vec4 rockCal = uMatCalib[rockIdx];
              float rockRawL = uMatRawLuma[rockIdx];

              vec3 mtnRockWN = eroN;
              vec3 mtnRockArm = vec3(0.88, 0.88, 0.0);
              vec3 rockCol;
              if (uPbrQuality >= 1.5 || camDist < 550.0) {
                vec3 mtnRockA;
                float rockScale = ${mode === 'far' ? '0.0052' : '0.011'};
                sampleRockTriplanarFixed(vPbrWorldPos, pbrDdxP, pbrDdyP, eroN, rockScale, float(rockIdx), camDist > 340.0, mtnRockA, mtnRockWN, mtnRockArm);
                rockCol = calibratePbrAlbedo(mtnRockA, rockCal, rockRawL) * vec3(0.86, 0.86, 0.92) * mix(0.84, 1.16, macroVar);
              } else {
                rockCol = rockCal.rgb * vec3(0.86, 0.86, 0.92) * mix(0.84, 1.16, macroVar);
              }

              // Hollow fill matches each biome cleanly:
              // Arctic [17] & high peaks [5] -> crisp white snow couloirs; Volcanic [10]/[14] -> ash; Forest -> moss/humus; Others -> local soil
              vec3 hollowCol = (regA == 15 || (regA == 3 && vPbrWorldPos.y > 420.0))
                ? uMatCalib[11].rgb * mix(0.94, 1.06, patchA)
                : mix(uMatCalib[ly.x].rgb, uMatCalib[ly.y].rgb, 0.45) * 1.10 * mix(0.88, 1.12, patchA);

              // Crisp noise-broken rock vs hollow/snow boundary (especially vivid snow benches on [17] mountains!)
              float slopeThresh = (regA == 15) ? 27.5 : 15.0;
              float slopeSpan = (regA == 15) ? 4.5 : 10.0;
              float exposedRock = (regA == 15)
                ? smoothstep(slopeThresh, slopeThresh + slopeSpan, slopeDeg + (eroRidge - 0.5) * 18.0)
                : clamp(smoothstep(0.28, 0.66, eroRidge) * smoothstep(slopeThresh, slopeThresh + slopeSpan, slopeDeg), 0.0, 1.0);
              vec3 mtnCol = mix(hollowCol, rockCol, exposedRock);

              vec3 mtnWN = pbrSafeNormalize(mix(eroN, mtnRockWN, 0.42 * exposedRock), eroN);
              vec3 crossDir = normalize(vec3(0.82, 0.30, 0.48));
              float sideLit = dot(mtnWN, crossDir);
              float gullyRelief = clamp(0.80 + sideLit * 0.46, 0.58, 1.26) * mix(0.80, 1.14, eroRidge);
              mtnCol *= gullyRelief;

              float mtnBlend = eroMask * clamp(pbrMtnW, 0.0, 1.0);
              diffuseColor.rgb = mix(diffuseColor.rgb, mtnCol, mtnBlend);
              pbrFinalWorldNormal = pbrSafeNormalize(mix(pbrFinalWorldNormal, mtnWN, mtnBlend), eroN);
              pbrRoughOverride = mix(pbrRoughOverride >= 0.0 ? pbrRoughOverride : 0.90, clamp(mtnRockArm.g, 0.70, 0.96), mtnBlend);
              pbrAoFactor = mix(pbrAoFactor, mix(0.84, 1.02, mtnRockArm.r) * mix(0.74, 1.08, eroRidge), mtnBlend * 0.80);
            }
          }
          // Clamp diffuseColor strictly finite so Bloom can NEVER produce black NaN squares
          diffuseColor.rgb = clamp(diffuseColor.rgb, vec3(0.0), vec3(4.0));
        }
        `,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        /* glsl */ `
        #include <roughnessmap_fragment>
        if (pbrRoughOverride >= 0.0) {
          roughnessFactor = pbrRoughOverride;
        }
        `,
      )
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n        totalEmissiveRadiance += pbrEmber;')
      .replace(
        '#include <normal_fragment_maps>',
        /* glsl */ `
        #include <normal_fragment_maps>
        if (uPbrReady > 0.5 && pbrActive > 0.004) {
          vec3 pbrViewN = pbrSafeNormalize((viewMatrix * vec4(pbrFinalWorldNormal, 0.0)).xyz, normal);
          normal = pbrSafeNormalize(mix(normal, pbrViewN, clamp(pbrActive, 0.0, 1.0)), normal);
        }
        `,
      )
      .replace(
        '#include <aomap_fragment>',
        /* glsl */ `
        #include <aomap_fragment>
        if (pbrAoFactor < 0.999 || pbrAoFactor > 1.001) {
          reflectedLight.indirectDiffuse *= pbrAoFactor;
        }
        reflectedLight.indirectDiffuse *= pbrIndirectMul;
        `,
      )
      .replace(
        '#include <dithering_fragment>',
        /* glsl */ `
        if (uPbrDebugMode > 0.5 && uPbrDebugMode < 1.5) {
          gl_FragColor = vec4(pbrDebugMacroVis, 1.0);
        }
        #include <dithering_fragment>
        `,
      );
  };

  mat.needsUpdate = true;
}

/**
 * Patches instanced volumetric gravel/cobble `GroundClutter` material (Region [11]) to sample
 * the EXACT SAME KTX2 ground PBR textures & calibrated linear palette from the 18-material library.
 */
export function attachClutterPbrMaterial(
  mat: THREE.MeshStandardMaterial,
  pbrUniforms: SharedTerrainPbrUniforms,
): void {
  const prevOnBeforeCompile = mat.onBeforeCompile;
  const prevCacheKey = mat.customProgramCacheKey?.bind(mat);

  mat.customProgramCacheKey = () => {
    const base = prevCacheKey ? prevCacheKey() : '';
    return `${base}|p3b_clutter_pbr_18lib_v2`;
  };

  mat.onBeforeCompile = (shader, renderer) => {
    if (prevOnBeforeCompile) prevOnBeforeCompile(shader, renderer);

    shader.uniforms.uPbrReady = pbrUniforms.uPbrReady;
    shader.uniforms.uAlbedoArr = pbrUniforms.uAlbedoArr;
    shader.uniforms.uMatCalib = pbrUniforms.uMatCalib;
    shader.uniforms.uMatRawLuma = pbrUniforms.uMatRawLuma;
    shader.uniforms.uMatTileScale = pbrUniforms.uMatTileScale;
    shader.uniforms.uRegLayers = pbrUniforms.uRegLayers;
    shader.uniforms.uRegSplatA = pbrUniforms.uRegSplatA;
    shader.uniforms.uRegSplatB = pbrUniforms.uRegSplatB;
    shader.uniforms.uRegTwilight = pbrUniforms.uRegTwilight;
    shader.uniforms.uRegChar = pbrUniforms.uRegChar;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        varying vec3 vClutterWorldPos;
        varying float vClutterLocalY;
        `,
      )
      .replace(
        '#include <worldpos_vertex>',
        /* glsl */ `
        #include <worldpos_vertex>
        vClutterLocalY = position.y;
        vec4 cWp = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          cWp = instanceMatrix * cWp;
        #endif
        vClutterWorldPos = (modelMatrix * cWp).xyz;
        `,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        varying vec3 vClutterWorldPos;
        varying float vClutterLocalY;
        uniform float uPbrReady;
        uniform sampler2DArray uAlbedoArr;
        uniform vec4 uMatCalib[18];
        uniform float uMatRawLuma[18];
        uniform float uMatTileScale[18];

        float clutterHash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }
        float clutterNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(clutterHash21(i), clutterHash21(i + vec2(1.0, 0.0)), u.x),
            mix(clutterHash21(i + vec2(0.0, 1.0)), clutterHash21(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }
        vec3 clutterCalibrate(vec3 rawRgb, vec4 targetRgbDesat, float rawLuma) {
          float l = dot(rawRgb, vec3(0.2126, 0.7152, 0.0722));
          vec3 d = mix(rawRgb, vec3(l), targetRgbDesat.w);
          vec3 rel = clamp(d / max(0.015, rawLuma), vec3(0.42), vec3(1.95));
          return mix(vec3(1.0), rel, 0.78) * targetRgbDesat.rgb;
        }
        `,
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `
        #include <color_fragment>
        if (uPbrReady > 0.5) {
          vec2 uvG = (vClutterWorldPos.xz + vClutterWorldPos.y * vec2(0.8, 0.6)) * (uMatTileScale[1] * 1.15);
          vec2 uvE = (vClutterWorldPos.xz + vClutterWorldPos.y * vec2(0.8, 0.6)) * uMatTileScale[0];
          vec3 rawG = texture(uAlbedoArr, vec3(uvG, 1.0)).rgb;
          vec3 rawE = texture(uAlbedoArr, vec3(uvE, 0.0)).rgb;
          vec3 gCol = clutterCalibrate(rawG, uMatCalib[1], uMatRawLuma[1]);
          vec3 eCol = clutterCalibrate(rawE, uMatCalib[0], uMatRawLuma[0]);

          float macroVar = clutterNoise(vClutterWorldPos.xz * 0.025 + vec2(4.2, 7.1));
          vec3 stoneCol = mix(gCol, eCol, 0.28) * mix(0.96, 1.14, macroVar) * 1.32;
          stoneCol *= mix(vec3(0.94), vec3(1.14), diffuseColor.rgb);
          float contactAo = mix(0.84, 1.0, smoothstep(-0.36, 0.02, vClutterLocalY));
          diffuseColor.rgb = stoneCol * contactAo;
          // Clamp diffuseColor strictly finite so Bloom can NEVER produce black NaN squares
          diffuseColor.rgb = clamp(diffuseColor.rgb, vec3(0.0), vec3(4.0));
        }
        `,
      );
  };

  mat.needsUpdate = true;
}
