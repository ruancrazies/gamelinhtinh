/**
 * Node-only loader for mesh-landmark walk data (`apps/client/public/data/landmarks/`), the headless counterpart of the client's
 * `MeshLandmarkStreamer`: a Node server or QA script activates the same layers and colliders from disk.
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { catalogEntry, MESH_LANDMARK_CATALOG } from '../src/meshLandmarkCatalog.ts';
import { meshLandmarks, type MeshLandmarkManifest } from '../src/meshLandmarks.ts';
import type { ColliderPrimitive } from '../src/types.ts';

export const DEFAULT_LANDMARK_DIR = resolve('apps/client/public/data/landmarks');

export function readLandmarkManifest(dir = DEFAULT_LANDMARK_DIR): MeshLandmarkManifest {
  return JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) as MeshLandmarkManifest;
}

/**
 * Activates landmarks in the shared registry: the ids given, or every catalog entry enabled by default.
 * Returns their world colliders.
 */
export function loadMeshLandmarksNode(ids?: readonly string[], dir = DEFAULT_LANDMARK_DIR): ColliderPrimitive[] {
  const manifest = readLandmarkManifest(dir);
  const want = ids ?? MESH_LANDMARK_CATALOG.filter((e) => e.enabledByDefault).map((e) => e.id);
  const colliders: ColliderPrimitive[] = [];
  for (const id of want) {
    const entry = catalogEntry(id);
    const asset = manifest.landmarks.find((l) => l.id === id);
    if (!entry) throw new Error(`Mesh landmark "${id}" is not in MESH_LANDMARK_CATALOG`);
    if (!asset) throw new Error(`Mesh landmark "${id}" is not in ${dir}/manifest.json: run \`npm run build:landmarks\``);
    const bin = asset.walkFile ? readFileSync(join(dir, asset.walkFile)) : null;
    colliders.push(...meshLandmarks.activate(entry, asset, bin));
  }
  return colliders;
}
