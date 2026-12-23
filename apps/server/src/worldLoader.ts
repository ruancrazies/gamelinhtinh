/**
 * Node-side world data loader for the authoritative server (`apps/server/src`).
 * Injects baked terrain (`apps/client/public/data/terrain`) and mesh landmarks (`apps/client/public/data/landmarks`)
 * into the `@shared` registries so server simulation runs the exact same physics as the client.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { generateCityLayout } from '@shared/cityGenerator';
import { buildCollisionData, ColliderGrid } from '@shared/collision';
import { catalogEntry, MESH_LANDMARK_CATALOG } from '@shared/meshLandmarkCatalog';
import { meshLandmarks, type MeshLandmarkManifest } from '@shared/meshLandmarks';
import type { ColliderPrimitive } from '@shared/types';
import { buildWorldColliders } from '@shared/worldQueries';
import { setActiveRivers, type ResolvedRiver } from '@shared/worldRivers';
import { terrainData, type TerrainManifest } from '@shared/worldTerrainData';

export const SERVER_TERRAIN_DIR = resolve('apps/client/public/data/terrain');
export const SERVER_LANDMARK_DIR = resolve('apps/client/public/data/landmarks');

export interface ServerTerrainStats {
  manifest: TerrainManifest;
  tilesLoaded: number;
  loadMs: number;
}

/** Loads baked macro + 4 m terrain tiles (and river metadata) into `@shared/worldTerrainData`. */
export function loadServerTerrain(
  dir = SERVER_TERRAIN_DIR,
  opts?: { loadAllTiles?: boolean },
): ServerTerrainStats {
  const manifestPath = join(dir, 'manifest.json');
  if (!existsSync(manifestPath)) {
    throw new Error(`Terrain manifest missing at ${manifestPath}. Run \`npm run build:terrain\` first.`);
  }
  const t0 = performance.now();
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as TerrainManifest;
  const macroRaw = gunzipSync(readFileSync(join(dir, manifest.macroFile)));
  terrainData.init(manifest, macroRaw);

  if (manifest.riversFile) {
    const riversPath = join(dir, manifest.riversFile);
    if (existsSync(riversPath)) {
      const rivers = JSON.parse(readFileSync(riversPath, 'utf8')) as ResolvedRiver[];
      setActiveRivers(rivers);
    }
  } else {
    setActiveRivers(null);
  }

  let tilesLoaded = 0;
  if (opts?.loadAllTiles !== false) {
    for (let tz = 0; tz < manifest.tileRows; tz++) {
      for (let tx = 0; tx < manifest.tileCols; tx++) {
        const fileName = manifest.tilePattern.replace('{tx}', String(tx)).replace('{tz}', String(tz));
        const raw = gunzipSync(readFileSync(join(dir, fileName)));
        terrainData.injectTile(tx, tz, raw);
        tilesLoaded++;
      }
    }
  }
  return { manifest, tilesLoaded, loadMs: performance.now() - t0 };
}

/** Loads mesh-landmark walk layers into `@shared/meshLandmarks` and returns their world colliders. */
export function loadServerLandmarks(ids?: readonly string[], dir = SERVER_LANDMARK_DIR): ColliderPrimitive[] {
  const manifestPath = join(dir, 'manifest.json');
  if (!existsSync(manifestPath)) return [];
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as MeshLandmarkManifest;
  const want = ids ?? MESH_LANDMARK_CATALOG.filter((e) => e.enabledByDefault).map((e) => e.id);
  const colliders: ColliderPrimitive[] = [];
  for (const id of want) {
    const entry = catalogEntry(id);
    const asset = manifest.landmarks.find((l) => l.id === id);
    if (!entry || !asset) continue;
    const bin = asset.walkFile ? readFileSync(join(dir, asset.walkFile)) : null;
    colliders.push(...meshLandmarks.activate(entry, asset, bin));
  }
  return colliders;
}

/** Everything solid in the baked world: terrain (loaded globally), city, towns and landmarks. */
export function loadServerWorld(seed: number): { colliders: ColliderGrid; tilesLoaded: number } {
  const { tilesLoaded } = loadServerTerrain();
  const landmarks = loadServerLandmarks();
  const { colliders } = buildCollisionData(generateCityLayout(seed), seed);
  return { colliders: new ColliderGrid([...colliders, ...landmarks, ...buildWorldColliders(seed)]), tilesLoaded };
}
