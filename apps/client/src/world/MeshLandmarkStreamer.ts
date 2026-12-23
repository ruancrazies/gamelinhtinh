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
import { ManaCloudShell, type CloudSkyBindings } from './ManaCloudShell';

const DATA_URL = '/data/landmarks';
const ASSET_URL = '/assets/landmarks';
const HYSTERESIS = 0.05;

interface LiveLandmark {
  readonly entry: MeshLandmarkEntry;
  readonly asset: MeshLandmarkAsset;
  /** Placed at the landmark anchor with its rotation; LOD scenes are its children. */
  readonly root: THREE.Group;
  readonly centre: THREE.Vector3;
  readonly centreLocal: THREE.Vector3;
  readonly lods: (THREE.Object3D | null)[];
  readonly loading: Set<number>;
  readonly imposter: LandmarkImposter | null;
  /** Currently drawn: LOD index, `lods.length` = imposter, -1 = nothing. */
  level: number;
  /** QA override of the distance-based choice (same encoding as `level`), null = automatic. */
  forced: number | null;
  /** Phase 7C/rev2 floating-citadel procedural PBR materials, Nghịch Thiên effects, foliage & Mana Cloud Shell. */
  citadelMats?: CitadelMaterialSystem;
  islandEffects?: FloatingIslandEffects;
  islandFoliage?: FloatingIslandFoliage;
  manaCloud?: ManaCloudShell;
  lastCloudState?: { revealed: boolean; dEntry: number; eyeOpen: number; wallClose: number };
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
  /** Standalone ambient sky cumulus renderer used only when `?island=0` is set while sky clouds remain enabled. */
  private standaloneCloud: ManaCloudShell | null = null;
  private readonly dummyIslandPos = new THREE.Vector3(0, -1e6, 0);
  /** QA-only component isolation flags for EXT_disjoint_timer_query_webgl2 breakdown profiling. */
  public debugMask = {
    mesh: true,
    effects: true,
    foliage: true,
    islandCloud: true,
    ambientClouds: true,
    shadow: true,
  };

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly patcher: SceneMaterialPatcher,
    private readonly colliders: ColliderGrid,
    private readonly foliageAssets?: FoliageAssetPack,
    private readonly skyCloudColors?: CloudSkyBindings,
  ) {
    this.group.name = 'MeshLandmarks';
  }

  /** Returns the active volumetric Mana Cloud Shell (island + ambient clouds, or standalone ambient clouds) for `RenderPipeline`. */
  get manaCloud(): ManaCloudShell | null {
    return this.live.find((l) => l.manaCloud)?.manaCloud ?? this.standaloneCloud;
  }

  /** Enables the 15 wind-drifting ambient cumulus clouds without loading the floating island (used for `?island=0` alone). */
  initStandaloneSkyClouds(): void {
    if (this.manaCloud) return;
    const skyCols = this.skyCloudColors ?? {
      lit: { value: new THREE.Color(0xfff4e0) },
      lowLit: { value: new THREE.Color(0xffe0b8) },
      shadow: { value: new THREE.Color(0x7688a8) },
    };
    const cloud = new ManaCloudShell(this.patcher.aerialUniforms, skyCols);
    cloud.islandCloudVisible = false;
    cloud.ambientCloudsEnabled = true;
    this.group.add(cloud.lowTierMesh);
    this.standaloneCloud = cloud;
  }

  /** Returns the latest camera/cloud shell transition state for QA inspection. */
  cloudState(): { revealed: boolean; dEntry: number; eyeOpen: number; wallClose: number } | null {
    return this.live.find((l) => l.manaCloud)?.lastCloudState ?? null;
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
      const useImposter = entry.imposterMaxDistance > 0;
      const imposter = useImposter
        ? new LandmarkImposter(
            centreLocal,
            radius,
            initialPose.rotationY,
            entry.imposterTile,
            this.patcher.aerialUniforms.uAerialHorizonColor,
            this.patcher.aerialUniforms.uAerialSkyExposure,
          )
        : null;
      const centre = centreLocal.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), initialPose.rotationY).add(root.position);
      if (imposter) {
        imposter.mesh.position.copy(centre);
        this.group.add(imposter.mesh);
        this.patcher.patchMaterial(imposter.mesh.material as THREE.Material);
      }

      const live: LiveLandmark = {
        entry,
        asset,
        root,
        centre,
        centreLocal,
        lods: asset.lods.map(() => null),
        loading: new Set(),
        imposter,
        level: -1,
        forced: null,
      };
      if (id === FLOATING_ISLAND_ID) {
        const citadelMats = createCitadelMaterialSystem(this.patcher.aerialUniforms);
        citadelMats.update(worldTime(), root.position, initialPose.rotationY);
        const effects = new FloatingIslandEffects(citadelMats, this.patcher.aerialUniforms);
        effects.group.visible = false;
        root.add(effects.group);
        this.patcher.patchObject(effects.group);
        live.citadelMats = citadelMats;
        live.islandEffects = effects;
        if (this.foliageAssets) {
          const islandFoliage = new FloatingIslandFoliage(this.foliageAssets);
          islandFoliage.group.visible = false;
          root.add(islandFoliage.group);
          this.patcher.patchObject(islandFoliage.group);
          live.islandFoliage = islandFoliage;
        }
        const skyCols = this.skyCloudColors ?? {
          lit: { value: new THREE.Color(0xfff4e0) },
          lowLit: { value: new THREE.Color(0xffe0b8) },
          shadow: { value: new THREE.Color(0x7688a8) },
        };
        const manaCloud = new ManaCloudShell(this.patcher.aerialUniforms, skyCols);
        this.group.add(manaCloud.lowTierMesh);
        live.manaCloud = manaCloud;
      }
      this.live.push(live);

      // Only pre-load coarsest LOD at startup if we need to bake an imposter (for the cloud-hidden citadel,
      // meshes stay unloaded until the player/camera actually pierces the Mana Cloud Shell!).
      if (imposter) {
        const coarsest = asset.lods.length - 1;
        const scene = await this.loadLod(live, coarsest);
        imposter.bake(this.renderer, scene);
      }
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
        // on the decks (underside rock, satellites, recesses & glowing runes never cast visible deck shadows).
        // Recompute bounding sphere/box cleanly and disable frustum culling on the 10 merged citadel meshes
        // (only drawn while inside the Eye of the Storm) so camera rotation can NEVER cull the citadel!
        m.geometry.computeBoundingBox();
        m.geometry.computeBoundingSphere();
        if (l.entry.id === FLOATING_ISLAND_ID) {
          const n = m.name;
          m.castShadow = n === 'citadel_decks' || n === 'DECOR_gothic_white' || n === 'DECOR_gothic_slate' || n === 'DECOR_gothic_gold';
          m.frustumCulled = false;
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
    const maxK = l.imposter ? n : n - 1;
    const limit = (k: number): number => (k < n ? dists[k] : l.entry.imposterMaxDistance);
    for (let k = 0; k <= maxK; k++) {
      // Leaving the current level needs 5 % more distance, entering a finer one 5 % less
      const bias = k === l.level ? 1 + HYSTERESIS : k < l.level ? 1 - HYSTERESIS : 1;
      if (d <= limit(k) * bias) return k;
    }
    return -1;
  }

  update(camera: THREE.Vector3, timeSeconds = worldTime(), sunDir?: THREE.Vector3, nightFactor = 0): void {
    let hasIslandShadow = false;
    const upAxis = new THREE.Vector3(0, 1, 0);
    for (const l of this.live) {
      let curRotY = l.entry.rotationY;
      if (l.entry.poseAt) {
        const pose = meshLandmarks.poseOf(l.entry.id);
        if (pose) {
          curRotY = pose.rotationY;
          l.root.position.set(pose.x, pose.y, pose.z);
          l.root.rotation.y = pose.rotationY;
          l.root.updateMatrixWorld(true);
          l.centre.copy(l.centreLocal).applyAxisAngle(upAxis, pose.rotationY).add(l.root.position);
          if (l.imposter) {
            l.imposter.mesh.position.copy(l.centre);
            l.imposter.setRotationY(pose.rotationY);
          }
        }
      }
      if (l.citadelMats) {
        l.citadelMats.update(timeSeconds, l.root.position, curRotY);
      }
      let cloudConcealed = false;
      if (l.manaCloud) {
        l.manaCloud.islandCloudVisible = this.debugMask.islandCloud;
        l.manaCloud.ambientCloudsEnabled = this.debugMask.ambientClouds;
        l.lastCloudState = l.manaCloud.update(camera, l.root.position, curRotY, timeSeconds, nightFactor);
        cloudConcealed = !l.lastCloudState.revealed && l.forced === null;
      }
      if (l.entry.id === FLOATING_ISLAND_ID && this.debugMask.shadow) {
        hasIslandShadow = true;
        const sd = sunDir ?? this.patcher.aerialUniforms.uAerialSunDir.value;
        const sy = Math.max(sd.y, 0.45);
        // Smoothly damp ground shadow strength when sun drops near/below horizon
        const sunVis = THREE.MathUtils.smoothstep(sd.y, 0.04, 0.22);
        this.patcher.csmUniforms.uIslandShadowOrigin.value.set(
          l.root.position.x,
          l.root.position.y,
          l.root.position.z,
          560, // ~1.12 km wide Mana Cloud Shell shadow footprint!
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
      const nLod = l.lods.length;
      const want = cloudConcealed ? -1 : (l.forced ?? this.wantedLevel(l, d));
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
        if (s) s.visible = k === draw && this.debugMask.mesh;
      }
      if (l.imposter) l.imposter.mesh.visible = draw === nLod && this.debugMask.mesh;
      if (l.islandEffects) {
        l.islandEffects.setLodLevel(this.debugMask.effects ? draw : -1, nLod);
        if (this.debugMask.effects && draw >= 0 && draw < nLod) l.islandEffects.update(timeSeconds);
      }
      if (l.islandFoliage) {
        l.islandFoliage.setLodLevel(this.debugMask.foliage ? draw : -1);
      }
      // Free finer LODs well out of range (never unload LOD0 while the camera is revealed inside the Eye of the Storm!)
      const keepLast = l.imposter ? nLod - 1 : nLod;
      const keepRevealed = Boolean(l.lastCloudState?.revealed);
      for (let k = 0; k < keepLast; k++) {
        if (keepRevealed && k === 0) continue;
        const unloadDist = (l.entry.lodDistances[k] ?? 1200) * 2;
        if (l.lods[k] && d > unloadDist) this.unloadLod(l, k);
      }
    }
    if (this.standaloneCloud) {
      this.standaloneCloud.islandCloudVisible = false;
      this.standaloneCloud.ambientCloudsEnabled = this.debugMask.ambientClouds;
      this.standaloneCloud.update(camera, this.dummyIslandPos, 0, timeSeconds, nightFactor);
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
    return this.live.find((x) => x.entry.id === id)?.imposter?.debugAtlases(this.renderer) ?? null;
  }

  /** Synchronizes asynchronously-loaded Phase 4 KTX2 foliage textures onto island foliage material clones. */
  syncFoliageTextures(): void {
    for (const l of this.live) {
      l.islandFoliage?.syncTextures();
    }
  }

  /** True while any LOD file is still being fetched. */
  isLoading(): boolean {
    return this.live.some((l) => l.loading.size > 0);
  }

  /** Read-only QA helper: inspects loaded LOD meshes, bounding spheres, and frustum culling state for an entry. */
  inspectMeshes(id: string): Array<{
    lod: number;
    visible: boolean;
    name: string;
    frustumCulled: boolean;
    bsCenter: [number, number, number] | null;
    bsRadius: number;
    tris: number;
  }> {
    const l = this.live.find((x) => x.entry.id === id);
    if (!l) return [];
    const out: Array<{
      lod: number;
      visible: boolean;
      name: string;
      frustumCulled: boolean;
      bsCenter: [number, number, number] | null;
      bsRadius: number;
      tris: number;
    }> = [];
    for (let k = 0; k < l.lods.length; k++) {
      const s = l.lods[k];
      if (!s) continue;
      s.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        const bs = m.geometry.boundingSphere;
        const idx = m.geometry.index;
        const pos = m.geometry.attributes.position;
        const tris = idx ? Math.floor(idx.count / 3) : pos ? Math.floor(pos.count / 3) : 0;
        out.push({
          lod: k,
          visible: s.visible && m.visible,
          name: m.name,
          frustumCulled: m.frustumCulled,
          bsCenter: bs ? [bs.center.x, bs.center.y, bs.center.z] : null,
          bsRadius: bs ? bs.radius : -1,
          tris,
        });
      });
    }
    return out;
  }

  stats(camera: THREE.Vector3): MeshLandmarkStats[] {
    return this.live.map((l) => {
      const nLod = l.lods.length;
      const drawn = l.lods.findIndex((s) => s?.visible);
      let triangles = 0;
      if (drawn >= 0) triangles = l.asset.lods[drawn].triangles;
      else if (l.imposter?.mesh.visible) triangles = 2;
      return {
        id: l.entry.id,
        level: drawn >= 0 ? `LOD${drawn}` : l.imposter?.mesh.visible ? 'imposter' : l.manaCloud ? 'cloud_shell' : 'hidden',
        distance: camera.distanceTo(l.centre),
        loadedLods: l.lods.map((s, k) => (s ? k : -1)).filter((k) => k >= 0 && k < nLod),
        triangles,
      };
    });
  }
}
