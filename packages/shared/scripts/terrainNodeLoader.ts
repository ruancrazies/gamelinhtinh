/**
 * Node-only loader for baked Option C terrain data (`apps/client/public/data/terrain/`).
 * Keeps `packages/shared/src` completely free of `node:fs` and `node:zlib` while allowing
 * headless QA scripts, road baking, and a future Node server to inject the exact
 * same 4 m tiles + 16 m macro map into `packages/shared/src/worldTerrainData.ts`.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { terrainData, type TerrainManifest } from '../src/worldTerrainData.ts';
import { setActiveRivers, type ResolvedRiver } from '../src/worldRivers.ts';

export const DEFAULT_TERRAIN_DIR = resolve('apps/client/public/data/terrain');

export interface NodeTerrainLoadStats {
  manifest: TerrainManifest;
  macroLoadMs: number;
  tilesLoaded: number;
  tilesLoadMs: number;
  totalLoadMs: number;
  macroCompressedBytes: number;
  tilesCompressedBytes: number;
}

/** Loads manifest + 16 m macro map + all 4 m tiles from disk and injects them into `terrainData`. */
export function loadBakedTerrainNode(
  dir = DEFAULT_TERRAIN_DIR,
  opts?: { loadAllTiles?: boolean },
): NodeTerrainLoadStats {
  const manifestPath = join(dir, 'manifest.json');
  if (!existsSync(manifestPath)) {
    throw new Error(`Baked terrain manifest not found at ${manifestPath}. Run \`npm run build:terrain\` first.`);
  }

  const tStart = performance.now();
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as TerrainManifest;

  const tMacro0 = performance.now();
  const macroGz = readFileSync(join(dir, manifest.macroFile));
  const macroRaw = gunzipSync(macroGz);
  terrainData.init(manifest, macroRaw);
  if (manifest.riversFile) {
    const rPath = join(dir, manifest.riversFile);
    if (existsSync(rPath)) {
      const rivers = JSON.parse(readFileSync(rPath, 'utf8')) as ResolvedRiver[];
      setActiveRivers(rivers);
    }
  } else {
    setActiveRivers(null);
  }
  const macroLoadMs = performance.now() - tMacro0;

  let tilesLoaded = 0;
  let tilesCompressedBytes = 0;
  const tTiles0 = performance.now();
  if (opts?.loadAllTiles !== false) {
    for (let tz = 0; tz < manifest.tileRows; tz++) {
      for (let tx = 0; tx < manifest.tileCols; tx++) {
        const fileName = manifest.tilePattern.replace('{tx}', String(tx)).replace('{tz}', String(tz));
        const gz = readFileSync(join(dir, fileName));
        tilesCompressedBytes += gz.byteLength;
        const raw = gunzipSync(gz);
        terrainData.injectTile(tx, tz, raw);
        tilesLoaded++;
      }
    }
  }
  const tilesLoadMs = performance.now() - tTiles0;
  const totalLoadMs = performance.now() - tStart;

  return {
    manifest,
    macroLoadMs,
    tilesLoaded,
    tilesLoadMs,
    totalLoadMs,
    macroCompressedBytes: macroGz.byteLength,
    tilesCompressedBytes,
  };
}

/** Loads only a specific set of 4 m tiles (for server/on-demand testing). */
export function loadTerrainTileNode(tx: number, tz: number, dir = DEFAULT_TERRAIN_DIR): void {
  const manifest = terrainData.getManifest();
  if (!manifest) throw new Error('Call loadBakedTerrainNode(..., { loadAllTiles: false }) first.');
  if (terrainData.hasTile(tx, tz)) return;
  const fileName = manifest.tilePattern.replace('{tx}', String(tx)).replace('{tz}', String(tz));
  const raw = gunzipSync(readFileSync(join(dir, fileName)));
  terrainData.injectTile(tx, tz, raw);
}
