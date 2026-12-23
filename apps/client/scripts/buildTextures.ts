/**
 * Offline CC0 PBR Texture Fetcher & KTX2 Basis Universal Compressor (`npm run build:textures`).
 *
 * Downloads verified CC0 1.0 textures from Poly Haven (`1k` Diffuse, nor_gl, ARM),
 * caches raw downloads under `cache/textures_raw/` (gitignored), encodes each map into
 * GPU-compressed KTX2 with full mipmap chains under `apps/client/public/assets/textures/terrain/`,
 * copies Three.js's local Basis transcoder to `apps/client/public/basis/`, and writes a manifest
 * containing exact mean linear albedo & roughness for seamless FarHorizonTerrain matching.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import { encodeToKTX2 } from 'ktx2-encoder';

interface MaterialDef {
  readonly id: string;
  readonly polyHavenId: string;
  readonly layerIndex: number;
  readonly label: string;
  readonly tileMeters: number;
}

const MATERIALS: readonly MaterialDef[] = [
  // 0..3: Phase 3A base layers (Region [11] + shared gravel/cliff/path)
  { id: 'r11_red_earth', polyHavenId: 'red_laterite_soil_stones', layerIndex: 0, label: 'Warm red-brown laterite soil & stones', tileMeters: 6.5 },
  { id: 'r11_grey_gravel', polyHavenId: 'rocky_gravel', layerIndex: 1, label: 'Dusty grey-brown gravel & scree', tileMeters: 3.4 },
  { id: 'r11_cliff_rock', polyHavenId: 'rock_face_03', layerIndex: 2, label: 'Weathered stratified mountain cliff rock', tileMeters: 14.0 },
  { id: 'r11_moist_path', polyHavenId: 'stony_dirt_path', layerIndex: 3, label: 'Damp compacted stony dirt & trail shoulder', tileMeters: 5.0 },
  // 4..17: Phase 3B shared continent library (total 18 CC0 KTX2 materials)
  { id: 'meadow_grass', polyHavenId: 'leafy_grass', layerIndex: 4, label: 'Lush emerald meadow & woodland grass', tileMeters: 5.2 },
  { id: 'dry_savanna_grass', polyHavenId: 'sparse_grass', layerIndex: 5, label: 'Sun-baked golden-olive grass & loam', tileMeters: 6.0 },
  { id: 'withered_grass', polyHavenId: 'withered_grass', layerIndex: 6, label: 'Dry highland steppe straw & tussock grass', tileMeters: 5.5 },
  { id: 'forest_floor', polyHavenId: 'forest_floor', layerIndex: 7, label: 'Deep woodland humus, twigs & moss carpet', tileMeters: 4.8 },
  { id: 'forest_leaves', polyHavenId: 'forest_leaves_03', layerIndex: 8, label: 'Damp fallen forest leaves & shaded litter', tileMeters: 4.2 },
  { id: 'mossy_rock', polyHavenId: 'mossy_rock', layerIndex: 9, label: 'Moss-draped forest boulders & humid cliffs', tileMeters: 11.0 },
  { id: 'swamp_mud', polyHavenId: 'brown_mud_02', layerIndex: 10, label: 'Wet dark peat mud & swamp banks', tileMeters: 4.5 },
  { id: 'snow_fresh', polyHavenId: 'snow_02', layerIndex: 11, label: 'Crisp wind-packed arctic & alpine snow', tileMeters: 6.8 },
  { id: 'snow_crust', polyHavenId: 'snow_04', layerIndex: 12, label: 'Wind-sculpted blue-shadowed snowdrifts & crust', tileMeters: 9.0 },
  { id: 'alpine_rock', polyHavenId: 'gray_rocks', layerIndex: 13, label: 'Cold frost-shattered grey-blue alpine granite', tileMeters: 12.0 },
  { id: 'dark_volcanic_rock', polyHavenId: 'dark_rock_02', layerIndex: 14, label: 'Charred dark basalt & volcanic crags', tileMeters: 11.0 },
  { id: 'scorched_ash', polyHavenId: 'burned_ground_01', layerIndex: 15, label: 'Cracked volcanic ash, soot & cinder earth', tileMeters: 6.5 },
  { id: 'red_desert_sand', polyHavenId: 'red_sand', layerIndex: 16, label: 'Wind-rippled crimson-ochre desert sand dunes', tileMeters: 7.5 },
  { id: 'coast_sand', polyHavenId: 'coast_sand_02', layerIndex: 17, label: 'Warm coastal beach sand, lake shores & shoals', tileMeters: 6.0 },
];

const TEX_SIZE = 1024;
const CACHE_DIR = resolve('cache/textures_raw');
const OUT_DIR = resolve('apps/client/public/assets/textures/terrain');
const BASIS_OUT_DIR = resolve('apps/client/public/basis');

interface PolyHavenFiles {
  Diffuse?: Record<string, Record<string, { url: string }>>;
  nor_gl?: Record<string, Record<string, { url: string }>>;
  arm?: Record<string, Record<string, { url: string }>>;
}

function pickUrl(mapObj?: Record<string, Record<string, { url: string }>>): string {
  if (!mapObj) throw new Error('Missing map entry in Poly Haven files response');
  const res = mapObj['1k'] ?? mapObj['2k'];
  if (!res) throw new Error('Missing 1k/2k resolution');
  const fmt = res.png ?? res.jpg;
  if (!fmt?.url) throw new Error('Missing png/jpg URL');
  return fmt.url;
}

async function downloadCached(url: string, localPath: string): Promise<Buffer> {
  if (existsSync(localPath)) return readFileSync(localPath);
  console.log(`  Downloading ${url} ...`);
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`HTTP ${resp.status} downloading ${url}`);
  const buf = Buffer.from(await resp.arrayBuffer());
  writeFileSync(localPath, buf);
  return buf;
}

function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

async function computeMeanStats(
  rawRgba: Buffer,
  isSrgb: boolean,
): Promise<[number, number, number]> {
  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  const pxCount = rawRgba.length / 4;
  for (let i = 0; i < rawRgba.length; i += 4) {
    const r = rawRgba[i] / 255;
    const g = rawRgba[i + 1] / 255;
    const b = rawRgba[i + 2] / 255;
    rSum += isSrgb ? srgbToLinear(r) : r;
    gSum += isSrgb ? srgbToLinear(g) : g;
    bSum += isSrgb ? srgbToLinear(b) : b;
  }
  return [
    Number((rSum / pxCount).toFixed(4)),
    Number((gSum / pxCount).toFixed(4)),
    Number((bSum / pxCount).toFixed(4)),
  ];
}

async function encodePngToKtx2(
  pngBuffer: Buffer,
  kind: 'albedo' | 'normal' | 'arm',
): Promise<Uint8Array> {
  const imageDecoder = async (buffer: Uint8Array) => {
    const { data, info } = await sharp(buffer)
      .resize(TEX_SIZE, TEX_SIZE, { fit: 'fill' })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    return {
      width: info.width,
      height: info.height,
      data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
    };
  };

  if (kind === 'albedo') {
    return await encodeToKTX2(new Uint8Array(pngBuffer), {
      isKTX2File: true,
      isUASTC: false,
      qualityLevel: 210,
      compressionLevel: 2,
      generateMipmap: true,
      isPerceptual: true,
      isSetKTX2SRGBTransferFunc: true,
      imageDecoder,
    });
  }
  if (kind === 'normal') {
    return await encodeToKTX2(new Uint8Array(pngBuffer), {
      isKTX2File: true,
      isUASTC: true,
      isNormalMap: true,
      uastcLDRQualityLevel: 2,
      enableRDO: true,
      rdoQualityLevel: 1.5,
      needSupercompression: true,
      generateMipmap: true,
      isPerceptual: false,
      isSetKTX2SRGBTransferFunc: false,
      imageDecoder,
    });
  }
  return await encodeToKTX2(new Uint8Array(pngBuffer), {
    isKTX2File: true,
    isUASTC: true,
    uastcLDRQualityLevel: 1,
    enableRDO: true,
    rdoQualityLevel: 2.0,
    needSupercompression: true,
    generateMipmap: true,
    isPerceptual: false,
    isSetKTX2SRGBTransferFunc: false,
    imageDecoder,
  });
}

async function main(): Promise<void> {
  mkdirSync(CACHE_DIR, { recursive: true });
  mkdirSync(OUT_DIR, { recursive: true });
  mkdirSync(BASIS_OUT_DIR, { recursive: true });

  // 1. Copy local Three.js Basis transcoder so KTX2Loader works 100% offline
  const srcBasis = resolve('node_modules/three/examples/jsm/libs/basis');
  for (const fn of ['basis_transcoder.js', 'basis_transcoder.wasm']) {
    copyFileSync(join(srcBasis, fn), join(BASIS_OUT_DIR, fn));
  }
  console.log(`Copied Basis transcoder to ${BASIS_OUT_DIR}`);

  const manifestEntries: Array<{
    id: string;
    polyHavenId: string;
    layerIndex: number;
    label: string;
    tileMeters: number;
    authors: string[];
    license: string;
    sourceUrl: string;
    meanLinearAlbedo: [number, number, number];
    meanArm: [number, number, number];
    files: { albedo: string; normal: string; arm: string };
    bytes: { albedo: number; normal: number; arm: number; total: number };
  }> = [];

  let grandTotalBytes = 0;

  const forceEncode = process.argv.includes('--force');

  for (const mat of MATERIALS) {
    console.log(`\n[${mat.layerIndex}/${MATERIALS.length - 1}] ${mat.id} (${mat.polyHavenId})...`);
    const [infoResp, filesResp] = await Promise.all([
      fetch(`https://api.polyhaven.com/info/${mat.polyHavenId}`),
      fetch(`https://api.polyhaven.com/files/${mat.polyHavenId}`),
    ]);
    if (!infoResp.ok || !filesResp.ok) {
      throw new Error(`Poly Haven API error for ${mat.polyHavenId}`);
    }
    const info = (await infoResp.json()) as { authors?: Record<string, string> };
    const files = (await filesResp.json()) as PolyHavenFiles;

    const diffUrl = pickUrl(files.Diffuse);
    const norUrl = pickUrl(files.nor_gl);
    const armUrl = pickUrl(files.arm);

    const diffRaw = await downloadCached(diffUrl, join(CACHE_DIR, `${mat.polyHavenId}_diff.img`));
    const norRaw = await downloadCached(norUrl, join(CACHE_DIR, `${mat.polyHavenId}_nor_gl.img`));
    const armRaw = await downloadCached(armUrl, join(CACHE_DIR, `${mat.polyHavenId}_arm.img`));

    // Resize to standardized 1024x1024 PNG buffers & gather exact linear averages
    const diffPng = await sharp(diffRaw).resize(TEX_SIZE, TEX_SIZE, { fit: 'fill' }).png().toBuffer();
    const norPng = await sharp(norRaw).resize(TEX_SIZE, TEX_SIZE, { fit: 'fill' }).png().toBuffer();
    const armPng = await sharp(armRaw).resize(TEX_SIZE, TEX_SIZE, { fit: 'fill' }).png().toBuffer();

    const diffRgba = await sharp(diffPng).ensureAlpha().raw().toBuffer();
    const armRgba = await sharp(armPng).ensureAlpha().raw().toBuffer();
    const meanLinearAlbedo = await computeMeanStats(diffRgba, true);
    const meanArm = await computeMeanStats(armRgba, false);

    const albedoName = `${mat.id}_albedo.ktx2`;
    const normalName = `${mat.id}_normal.ktx2`;
    const armName = `${mat.id}_arm.ktx2`;
    const albedoPath = join(OUT_DIR, albedoName);
    const normalPath = join(OUT_DIR, normalName);
    const armPath = join(OUT_DIR, armName);

    let albedoBytes: number;
    let normalBytes: number;
    let armBytes: number;
    if (!forceEncode && existsSync(albedoPath) && existsSync(normalPath) && existsSync(armPath)) {
      albedoBytes = readFileSync(albedoPath).byteLength;
      normalBytes = readFileSync(normalPath).byteLength;
      armBytes = readFileSync(armPath).byteLength;
      console.log(`  Reusing existing KTX2 files (pass --force to re-encode)`);
    } else {
      console.log(`  Encoding ${TEX_SIZE}x${TEX_SIZE} KTX2 (albedo ETC1S, normal UASTC+Zstd, arm UASTC+Zstd)...`);
      const t0 = Date.now();
      const [albedoKtx, normalKtx, armKtx] = await Promise.all([
        encodePngToKtx2(diffPng, 'albedo'),
        encodePngToKtx2(norPng, 'normal'),
        encodePngToKtx2(armPng, 'arm'),
      ]);
      const dtSec = ((Date.now() - t0) / 1000).toFixed(1);
      writeFileSync(albedoPath, albedoKtx);
      writeFileSync(normalPath, normalKtx);
      writeFileSync(armPath, armKtx);
      albedoBytes = albedoKtx.byteLength;
      normalBytes = normalKtx.byteLength;
      armBytes = armKtx.byteLength;
      console.log(`  Encoded in ${dtSec}s`);
    }

    const total = albedoBytes + normalBytes + armBytes;
    grandTotalBytes += total;
    console.log(
      `  albedo=${(albedoBytes / 1024).toFixed(1)} KB, normal=${(normalBytes / 1024).toFixed(1)} KB, arm=${(armBytes / 1024).toFixed(1)} KB | sum=${(total / 1024).toFixed(1)} KB`,
    );
    console.log(`  meanLinearAlbedo=${JSON.stringify(meanLinearAlbedo)} meanArm(AO,R,M)=${JSON.stringify(meanArm)}`);

    manifestEntries.push({
      id: mat.id,
      polyHavenId: mat.polyHavenId,
      layerIndex: mat.layerIndex,
      label: mat.label,
      tileMeters: mat.tileMeters,
      authors: Object.keys(info.authors ?? {}),
      license: 'CC0 1.0 Universal',
      sourceUrl: `https://polyhaven.com/a/${mat.polyHavenId}`,
      meanLinearAlbedo,
      meanArm,
      files: {
        albedo: `/assets/textures/terrain/${albedoName}`,
        normal: `/assets/textures/terrain/${normalName}`,
        arm: `/assets/textures/terrain/${armName}`,
      },
      bytes: {
        albedo: albedoBytes,
        normal: normalBytes,
        arm: armBytes,
        total,
      },
    });
  }

  const manifest = {
    version: 2,
    resolution: TEX_SIZE,
    region: 'all',
    totalDownloadBytes: grandTotalBytes,
    totalDownloadMB: Number((grandTotalBytes / (1024 * 1024)).toFixed(2)),
    materials: manifestEntries,
  };
  writeFileSync(join(OUT_DIR, 'terrain_manifest.json'), JSON.stringify(manifest, null, 2));
  console.log(`\nWrote manifest -> ${join(OUT_DIR, 'terrain_manifest.json')}`);
  console.log(
    `Total shared library KTX2 download size: ${(grandTotalBytes / (1024 * 1024)).toFixed(2)} MB (${manifestEntries.length} PBR materials x 3 maps @ ${TEX_SIZE}px; budget <= 80 MB)`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
