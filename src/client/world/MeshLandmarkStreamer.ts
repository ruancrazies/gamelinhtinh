/**
 * Draws and streams mesh landmarks (Phase 6).
 *
 * For each enabled catalog entry:
 *  - fetches its walk layers and activates them in the shared registry (`@shared/meshLandmarks`), so the player
 *    can stand on it, and registers its colliders in the `ColliderGrid`;
 *  - loads the coarsest mesh LOD at start-up and bakes the octahedral imposter from it;
 *  - picks mesh LOD k while the camera is within `lodDistances[k]` of the bounds centre (5 % hysteresis), the
 *    imposter up to `imposterMaxDistance`, nothing beyond; finer LOD files load on approach and are freed again
 *    when the camera is far away. Until a finer LOD has arrived the closest loaded one is drawn.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { ColliderGrid } from '@shared/collision';
import { DEFAULT_SEED } from '@shared/constants';
import { FLOATING_ISLAND_ID } from '@shared/floatingIsland';
import { catalogEntry, type MeshLandmarkEntry } from '@shared/meshLandmarkCatalog';
import { meshLandmarks, type LandmarkPose, type MeshLandmarkAsset, type MeshLandmarkManifest } from '@shared/meshLandmarks';
import { worldTime } from '@shared/worldClock';
import type { SceneMaterialPatcher } from '../render/SceneMaterialPatcher';
import { createCitadelMaterialSystem, type CitadelMaterialSystem } from './CitadelMaterials';
import { FloatingIslandEffects } from './FloatingIslandEffects';
import { FloatingIslandFoliage } from './FloatingIslandFoliage';
import type { FoliageAssetPack } from './FoliageAssets';
import { LandmarkImposter } from './LandmarkImposter';

const DATA_URL = '/data/landmarks';
const ASSET_URL = '/assets/landmarks';
const HYSTERESIS = 0.05;

interface LiveLandmark {
  readonly entry: MeshLandmarkEntry;
  readonly asset: MeshLandmarkAsset;
  /** Placed at the landmark anchor with its rotation; LOD scenes are its children. */
  readonly root: THREE.Group;
  readonly centre: THREE.Vector3;
  readonly lods: (THREE.Object3D | null)[];
  readonly loading: Set<number>;
  readonly imposter: LandmarkImposter;
  /** Currently drawn: LOD index, `lods.length` = imposter, -1 = nothing. */
  level: number;
  /** QA override of the distance-based choice (same encoding as `level`), null = automatic. */
  forced: number | null;
  /** Phase 7C floating-citadel procedural PBR materials, Nghịch Thiên effects & Phase 4 courtyard foliage. */
  citadelMats?: CitadelMaterialSystem;
  islandEffects?: FloatingIslandEffects;
  islandFoliage?: FloatingIslandFoliage;
}

export interface MeshLandmarkStats {
  id: string;
  level: string;
  distance: number;
  loadedLods: number[];
  triangles: number;
}

export class MeshLandmarkStreamer {
  readonly group = new THREE.Group();
  private readonly live: LiveLandmark[] = [];
  private readonly loader = new GLTFLoader();

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly patcher: SceneMaterialPatcher,
    private readonly colliders: ColliderGrid,
    private readonly foliageAssets?: FoliageAssetPack,
  ) {
    this.group.name = 'MeshLandmarks';
  }

  /** Activates and prepares the given landmarks (walk data, colliders, coarsest LOD, imposter bake). */
  async init(ids: readonly string[], seed = DEFAULT_SEED): Promise<void> {
    if (ids.length === 0) return;
    const manifest = (await (await fetch(`${DATA_URL}/manifest.json`)).json()) as MeshLandmarkManifest;
    for (const id of ids) {
      const entry = catalogEntry(id);
      const asset = manifest.landmarks.find((l) => l.id === id);
      if (!entry || !asset) {
        console.error(`[MeshLandmarks] "${id}" is missing from the catalog or the manifest (npm run build:landmarks)`);
        continue;
      }
      const bin = asset.walkFile ? await (await fetch(`${DATA_URL}/${asset.walkFile}`)).arrayBuffer() : null;
      const initialPose: LandmarkPose = entry.poseAt ? entry.poseAt(seed, worldTime()) : entry;
      const cols = meshLandmarks.activate(entry, asset, bin, initialPose);
      if (entry.poseAt) {
        const b = meshLandmarks.boundsOf(id);
        if (b) this.colliders.setDynamicGroup(id, cols, b);
      } else {
        this.colliders.addColliders(cols);
      }

      const root = new THREE.Group();
      root.name = `MeshLandmark_${id}`;
      root.position.set(initialPose.x, initialPose.y, initialPose.z);
      root.rotation.y = initialPose.rotationY;
      root.updateMatrixWorld(true);
      this.group.add(root);

      const min = new THREE.Vector3(...asset.boundsMin);
      const max = new THREE.Vector3(...asset.boundsMax);
      const centreLocal = min.clone().add(max).multiplyScalar(0.5);
      const radius = max.clone().sub(min).length() / 2;
      const imposter = new LandmarkImposter(
        centreLocal,
        radius,
        initialPose.rotationY,
        entry.imposterTile,
        this.patcher.aerialUniforms.uAerialHorizonColor,
        this.patcher.aerialUniforms.uAerialSkyExposure,
      );
      const centre = imposter.centreWorld(root.position, initialPose.rotationY);
      imposter.mesh.position.copy(centre);
      this.group.add(imposter.mesh);
      this.patcher.patchMaterial(imposter.mesh.material as THREE.Material);

      const live: LiveLandmark = { entry, asset, root, centre, lods: asset.lods.map(() => null), loading: new Set(), imposter, level: -1, forced: null };
      if (id === FLOATING_ISLAND_ID) {
        const citadelMats = createCitadelMaterialSystem(this.patcher.aerialUniforms);
        citadelMats.update(worldTime(), root.position, initialPose.rotationY);
        const effects = new FloatingIslandEffects(citadelMats, this.patcher.aerialUniforms);
        root.add(effects.group);
        this.patcher.patchObject(effects.group);
        live.citadelMats = citadelMats;
        live.islandEffects = effects;
        if (this.foliageAssets) {
          const islandFoliage = new FloatingIslandFoliage(this.foliageAssets);
          root.add(islandFoliage.group);
          this.patcher.patchObject(islandFoliage.group);
          live.islandFoliage = islandFoliage;
        }
      }
      this.live.push(live);

      const coarsest = asset.lods.length - 1;
      const scene = await this.loadLod(live, coarsest);
      imposter.bake(this.renderer, scene);
    }
  }

  private async loadLod(l: LiveLandmark, k: number): Promise<THREE.Object3D> {
    const have = l.lods[k];
    if (have) return have;
    l.loading.add(k);
    try {
      const gltf = await this.loader.loadAsync(`${ASSET_URL}/${l.asset.lods[k].file}`);
      const scene = gltf.scene;
      scene.name = `${l.entry.id}_LOD${k}`;
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        // For the massive floating citadel, only the 4 upper architecture/deck meshes cast CSM shadows
        // on the decks (underside rock, satellites, recesses & glowing runes never cast visible deck shadows)
        if (l.entry.id === FLOATING_ISLAND_ID) {
          const n = m.name;
          m.castShadow = n === 'citadel_decks' || n === 'DECOR_gothic_white' || n === 'DECOR_gothic_slate' || n === 'DECOR_gothic_gold';
        } else {
          m.castShadow = true;
        }
        m.receiveShadow = true;
      });
      scene.visible = false;
      l.root.add(scene);
      scene.updateMatrixWorld(true);
      l.citadelMats?.enhanceCitadelObject(scene);
      this.patcher.patchObject(scene);
      l.lods[k] = scene;
      return scene;
    } finally {
      l.loading.delete(k);
    }
  }

  private unloadLod(l: LiveLandmark, k: number): void {
    const scene = l.lods[k];
    if (!scene) return;
    l.root.remove(scene);
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.geometry.dispose();
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) mat.dispose();
    });
    l.lods[k] = null;
  }

  /** Level wanted at distance `d`, with hysteresis around the current level. */
  private wantedLevel(l: LiveLandmark, d: number): number {
    const dists = l.entry.lodDistances;
    const n = dists.length;
    const limit = (k: number): number => (k < n ? dists[k] : l.entry.imposterMaxDistance);
    for (let k = 0; k <= n; k++) {
      // Leaving the current level needs 5 % more distance, entering a finer one 5 % less
      const bias = k === l.level ? 1 + HYSTERESIS : k < l.level ? 1 - HYSTERESIS : 1;
      if (d <= limit(k) * bias) return k;
    }
    return -1;
  }

  update(camera: THREE.Vector3, timeSeconds = worldTime(), sunDir?: THREE.Vector3): void {
    let hasIslandShadow = false;
    for (const l of this.live) {
      let curRotY = l.entry.rotationY;
      if (l.entry.poseAt) {
        const pose = meshLandmarks.poseOf(l.entry.id);
        if (pose) {
          curRotY = pose.rotationY;
          l.root.position.set(pose.x, pose.y, pose.z);
          l.root.rotation.y = pose.rotationY;
          l.root.updateMatrixWorld(true);
          l.imposter.centreWorld(l.root.position, pose.rotationY, l.centre);
          l.imposter.mesh.position.copy(l.centre);
          l.imposter.setRotationY(pose.rotationY);
        }
      }
      if (l.citadelMats) {
        l.citadelMats.update(timeSeconds, l.root.position, curRotY);
      }
      if (l.entry.id === FLOATING_ISLAND_ID) {
        hasIslandShadow = true;
        const sd = sunDir ?? this.patcher.aerialUniforms.uAerialSunDir.value;
        const sy = Math.max(sd.y, 0.45);
        // Smoothly damp ground shadow strength when sun drops near/below horizon
        const sunVis = THREE.MathUtils.smoothstep(sd.y, 0.04, 0.22);
        this.patcher.csmUniforms.uIslandShadowOrigin.value.set(
          l.root.position.x,
          l.root.position.y,
          l.root.position.z,
          250, // ~500 m wide floating island shadow footprint
        );
        this.patcher.csmUniforms.uIslandShadowProj.value.set(
          sd.x / sy,
          sd.z / sy,
          Math.cos(curRotY),
          Math.sin(curRotY),
        );
        this.patcher.csmUniforms.uIslandShadowStrength.value = sunVis * 0.96;
      }
      const d = camera.distanceTo(l.centre);
      const want = l.forced ?? this.wantedLevel(l, d);
      const nLod = l.lods.length;
      if (want >= 0 && want < nLod && !l.lods[want] && !l.loading.has(want)) {
        void this.loadLod(l, want).catch((err) => console.error(`[MeshLandmarks] LOD${want} of ${l.entry.id} failed`, err));
      }
      // Draw the wanted LOD, or the closest loaded one while it streams in
      let draw = want;
      if (want >= 0 && want < nLod && !l.lods[want]) {
        draw = -1;
        for (let k = want + 1; k < nLod && draw < 0; k++) if (l.lods[k]) draw = k;
        for (let k = want - 1; k >= 0 && draw < 0; k--) if (l.lods[k]) draw = k;
      }
      l.level = want;
      for (let k = 0; k < nLod; k++) {
        const s = l.lods[k];
        if (s) s.visible = k === draw;
      }
      l.imposter.mesh.visible = draw === nLod;
      if (l.islandEffects) {
        l.islandEffects.setLodLevel(draw, nLod);
        l.islandEffects.update(timeSeconds);
      }
      if (l.islandFoliage) {
        l.islandFoliage.setLodLevel(draw);
      }
      // Free finer LODs well out of range (the coarsest stays for re-baking and as streaming fallback)
      for (let k = 0; k < nLod - 1; k++) {
        if (l.lods[k] && d > l.entry.lodDistances[k] * 2) this.unloadLod(l, k);
      }
    }
    if (!hasIslandShadow) {
      this.patcher.csmUniforms.uIslandShadowOrigin.value.w = 0;
      this.patcher.csmUniforms.uIslandShadowStrength.value = 0;
    }
  }

  /** QA: draw a fixed level ('imposter', a LOD index) regardless of distance, or null for automatic. */
  forceLevel(id: string, level: number | 'imposter' | null): void {
    const l = this.live.find((x) => x.entry.id === id);
    if (!l) return;
    l.forced = level === null ? null : level === 'imposter' ? l.lods.length : level;
  }

  /** QA: the imposter atlases of a landmark as PNG data URLs. */
  imposterAtlases(id: string): { albedo: string; normal: string } | null {
    return this.live.find((x) => x.entry.id === id)?.imposter.debugAtlases(this.renderer) ?? null;
  }

  /** True while any LOD file is still being fetched. */
  isLoading(): boolean {
    return this.live.some((l) => l.loading.size > 0);
  }

  stats(camera: THREE.Vector3): MeshLandmarkStats[] {
    return this.live.map((l) => {
      const nLod = l.lods.length;
      const drawn = l.lods.findIndex((s) => s?.visible);
      let triangles = 0;
      if (drawn >= 0) triangles = l.asset.lods[drawn].triangles;
      else if (l.imposter.mesh.visible) triangles = 2;
      return {
        id: l.entry.id,
        level: drawn >= 0 ? `LOD${drawn}` : l.imposter.mesh.visible ? 'imposter' : 'hidden',
        distance: camera.distanceTo(l.centre),
        loadedLods: l.lods.map((s, k) => (s ? k : -1)).filter((k) => k >= 0 && k < nLod),
        triangles,
      };
    });
  }
}
