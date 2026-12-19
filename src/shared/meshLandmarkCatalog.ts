/**
 * Where mesh landmarks stand and how far they are drawn (Phase 6). Asset-derived data (bounds, LOD files, walk
 * layers, colliders) comes from `public/data/landmarks/manifest.json`, built by `npm run build:landmarks`.
 *
 * `PHASE6_TEST_PLATFORM` is the Phase 6 acceptance mesh: a floating stone platform with a ramp, on flat dry land of
 * region [1] 890 m east of Hub City. It is OFF in the normal game; `?ml=test` (client) or QA scripts turn it on.
 */
import type { MeshLandmarkPlacement } from './meshLandmarks.ts';

export interface MeshLandmarkEntry extends MeshLandmarkPlacement {
  /** Mesh LOD k is drawn up to `lodDistances[k]` metres from the camera to the bounds centre. */
  readonly lodDistances: readonly number[];
  /** Past the last LOD distance an imposter is drawn, up to this distance. */
  readonly imposterMaxDistance: number;
  /** Imposter atlas tile size in pixels (12 x 12 views, full sphere). */
  readonly imposterTile: number;
  /** In the normal game? `false` = only when enabled explicitly (QA / `?ml=`). */
  readonly enabledByDefault: boolean;
}

export const PHASE6_TEST_PLATFORM: MeshLandmarkEntry = {
  id: 'phase6_test_platform',
  x: 850,
  // Terrain height at the anchor (measured by qaMultiLayer, must stay within 0.3 m)
  y: 4.8,
  z: -250,
  rotationY: 0.35,
  lodDistances: [180, 600, 1500],
  imposterMaxDistance: 9000,
  imposterTile: 64,
  enabledByDefault: false,
};

export const MESH_LANDMARK_CATALOG: readonly MeshLandmarkEntry[] = [PHASE6_TEST_PLATFORM];

export function catalogEntry(id: string): MeshLandmarkEntry | undefined {
  return MESH_LANDMARK_CATALOG.find((e) => e.id === id);
}
