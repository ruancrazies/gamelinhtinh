/**
 * Phase 7C — Courtyard trees, ferns & woodland grass on Nghịch Thiên thành, reusing the Phase 4
 * `FoliageAssetPack` (same branching tree meshes, KTX2 bark textures, botanical leaf atlases & GPU wind shader).
 *
 * Parented directly to the moving landmark's `root` group so every tree and grass tuft rides rigidly
 * with the flying, rotating island at zero per-frame CPU cost.
 *
 * Draw-call budget:
 *  - LOD0 (camera on / near island): 6 draw calls (birch trunk+canopy, oak trunk+canopy, woodland grass, ferns)
 *  - LOD1 / LOD2 / Imposter (far):   0 draw calls (`group.visible = false`)
 */
import * as THREE from 'three';
import { CITADEL_GARDEN_ZONES } from '@shared/citadelLayout';
import { SeededRNG } from '@shared/rng';
import type { FoliageAssetPack } from './FoliageAssets';

export class FloatingIslandFoliage {
  readonly group = new THREE.Group();
  private readonly clonedMats: THREE.Material[] = [];
  private readonly clonePairs: Array<{ src: THREE.Material; dst: THREE.Material }> = [];

  /**
   * Clones a Phase 4 foliage material (and its `customDepthMaterial`, if any) while preserving the
   * source material's `onBeforeCompile` and `customProgramCacheKey` (Three.js `Material.copy` does NOT
   * copy shader hooks!) and rewriting instance wind/fade world positions through `modelMatrix`.
   */
  private cloneForMovingIsland<T extends THREE.Material>(src: T, tag: string): T {
    const m = src.clone() as T;
    // IMPORTANT: pull hooks from `src`, NOT from `m` (Material.copy resets onBeforeCompile to noop!).
    const prevCompile = src.onBeforeCompile;
    const prevKey = src.customProgramCacheKey ? src.customProgramCacheKey.bind(src) : null;
    m.customProgramCacheKey = () => `${prevKey ? prevKey() : ''}|p7c_island_move_${tag}`;
    m.onBeforeCompile = (shader, renderer) => {
      if (prevCompile) prevCompile.call(m, shader, renderer);
      const patterns: ReadonlyArray<readonly [string, string]> = [
        ['fInstPos = instanceMatrix[3].xyz;', 'fInstPos = (modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz;'],
        [
          'fInstPos = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);',
          'fInstPos = (modelMatrix * vec4(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2], 1.0)).xyz;',
        ],
        [
          'bInstPos = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);',
          'bInstPos = (modelMatrix * vec4(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2], 1.0)).xyz;',
        ],
      ];
      let hits = 0;
      for (const [find, repl] of patterns) {
        if (shader.vertexShader.includes(find)) {
          shader.vertexShader = shader.vertexShader.split(find).join(repl);
          hits++;
        }
      }
      if (hits === 0 && (import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV) {
        console.error(`[FloatingIslandFoliage] Expected fInstPos/bInstPos shader anchor missing on "${tag}"`);
      }
    };
    const srcDepth = (src as { userData?: { customDepthMaterial?: THREE.Material } }).userData?.customDepthMaterial;
    if (srcDepth) {
      const clonedDepth = this.cloneForMovingIsland(srcDepth, `${tag}_depth`);
      m.userData = { ...(m.userData ?? {}), customDepthMaterial: clonedDepth };
    }
    m.needsUpdate = true;
    this.clonedMats.push(m);
    this.clonePairs.push({ src, dst: m });
    return m;
  }

  /**
   * Synchronizes asynchronously-loaded KTX2 bark & botanical leaf atlas textures from the source
   * Phase 4 `FoliageAssets` materials onto the island's cloned materials (and their depth materials).
   */
  public syncTextures(): void {
    for (const { src, dst } of this.clonePairs) {
      const s = src as THREE.MeshStandardMaterial;
      const d = dst as THREE.MeshStandardMaterial;
      let changed = false;
      if ('map' in s && d.map !== s.map) { d.map = s.map; changed = true; }
      if ('normalMap' in s && d.normalMap !== s.normalMap) { d.normalMap = s.normalMap; changed = true; }
      if ('normalScale' in s && s.normalScale && d.normalScale) {
        d.normalScale.copy(s.normalScale);
      }
      if ('roughnessMap' in s && d.roughnessMap !== s.roughnessMap) { d.roughnessMap = s.roughnessMap; changed = true; }
      if ('alphaMap' in s && d.alphaMap !== s.alphaMap) { d.alphaMap = s.alphaMap; changed = true; }
      if ('color' in s && s.color && d.color && !d.color.equals(s.color)) {
        d.color.copy(s.color);
        changed = true;
      }
      if (changed) d.needsUpdate = true;
    }
  }

  constructor(foliage: FoliageAssetPack) {
    this.group.name = 'NghichThien_Foliage';

    const birchTransforms: THREE.Matrix4[] = [];
    const birchLeafTints: THREE.Color[] = [];
    const oakTransforms: THREE.Matrix4[] = [];
    const oakLeafTints: THREE.Color[] = [];
    const grassTransforms: THREE.Matrix4[] = [];
    const grassTints: THREE.Color[] = [];
    const fernTransforms: THREE.Matrix4[] = [];
    const fernTints: THREE.Color[] = [];

    const dummy = new THREE.Object3D();
    // Sacred high-altitude palette: luminous golden-amber silver birches + refined emerald-sage citadel oaks
    const birchPalette = [
      new THREE.Color().setRGB(0.76, 0.62, 0.24),
      new THREE.Color().setRGB(0.66, 0.58, 0.26),
      new THREE.Color().setRGB(0.46, 0.56, 0.28),
    ];
    const oakPalette = [
      new THREE.Color().setRGB(0.36, 0.48, 0.24),
      new THREE.Color().setRGB(0.44, 0.52, 0.26),
      new THREE.Color().setRGB(0.56, 0.54, 0.24),
    ];
    const grassPalette = [
      new THREE.Color().setRGB(0.42, 0.54, 0.28),
      new THREE.Color().setRGB(0.50, 0.58, 0.30),
      new THREE.Color().setRGB(0.58, 0.56, 0.28),
    ];

    for (const z of CITADEL_GARDEN_ZONES) {
      const rng = new SeededRNG(z.seed);
      const placedTrees: Array<{ x: number; z: number }> = [];

      for (let i = 0; i < z.trees; i++) {
        let tx = z.x;
        let tz = z.z;
        for (let attempt = 0; attempt < 12; attempt++) {
          const ang = rng.range(0, Math.PI * 2);
          const rr = Math.sqrt(rng.next()) * 0.85;
          tx = z.x + Math.cos(ang) * z.rx * rr;
          tz = z.z + Math.sin(ang) * z.rz * rr;
          if (!placedTrees.some((p) => Math.hypot(p.x - tx, p.z - tz) < 5.5)) break;
        }
        placedTrees.push({ x: tx, z: tz });
        const scale = rng.range(1.45, 2.25);
        dummy.position.set(tx, z.y - 0.15, tz);
        dummy.rotation.set(rng.range(-0.03, 0.03), rng.range(0, Math.PI * 2), rng.range(-0.03, 0.03));
        dummy.scale.setScalar(scale);
        dummy.updateMatrix();
        if (i % 2 === 0) {
          birchTransforms.push(dummy.matrix.clone());
          birchLeafTints.push(birchPalette[i % birchPalette.length]);
        } else {
          oakTransforms.push(dummy.matrix.clone());
          oakLeafTints.push(oakPalette[i % oakPalette.length]);
        }
      }

      for (let i = 0; i < z.grass; i++) {
        const ang = rng.range(0, Math.PI * 2);
        const rr = Math.sqrt(rng.next());
        const gx = z.x + Math.cos(ang) * z.rx * rr;
        const gz = z.z + Math.sin(ang) * z.rz * rr;
        const s = rng.range(1.15, 2.05);
        dummy.position.set(gx, z.y - 0.05, gz);
        dummy.rotation.set(0, rng.range(0, Math.PI * 2), 0);
        dummy.scale.set(s, s * rng.range(0.85, 1.25), s);
        dummy.updateMatrix();
        if (i % 4 === 0) {
          fernTransforms.push(dummy.matrix.clone());
          fernTints.push(grassPalette[i % grassPalette.length]);
        } else {
          grassTransforms.push(dummy.matrix.clone());
          grassTints.push(grassPalette[i % grassPalette.length]);
        }
      }
    }

    const addInst = (
      name: string,
      geo: THREE.BufferGeometry,
      mat: THREE.Material,
      mats: THREE.Matrix4[],
      tints: THREE.Color[] | null,
      castShadow: boolean,
    ): void => {
      if (mats.length === 0) return;
      const im = new THREE.InstancedMesh(geo, mat, mats.length);
      im.name = name;
      im.castShadow = castShadow;
      im.receiveShadow = true;
      im.frustumCulled = false;
      const depthMat = (mat as { userData?: { customDepthMaterial?: THREE.Material } }).userData?.customDepthMaterial;
      if (castShadow && depthMat) im.customDepthMaterial = depthMat;
      const white = new THREE.Color(1, 1, 1);
      for (let i = 0; i < mats.length; i++) {
        im.setMatrixAt(i, mats[i]);
        im.setColorAt(i, tints ? tints[i] : white);
      }
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      this.group.add(im);
    };

    const birchTint = new THREE.Color(1.06, 1.05, 1.02);
    const oakBarkTint = new THREE.Color(0.95, 0.92, 0.88);
    const barkBirch = this.cloneForMovingIsland(foliage.barkBirchMat, 'bark_birch');
    const barkOak = this.cloneForMovingIsland(foliage.barkOakMat, 'bark_oak');
    // Use Phase 4 hero (`near`) canopy + trunk geometry and `canopyMats[0]` (with normal map & cloned customDepthMaterial)
    // so island trees at 10–20 m match ground trees of the exact same species 1:1 (still only 6 draw calls!).
    const canopyNear = this.cloneForMovingIsland(foliage.canopyMats[0], 'canopy_near');
    const woodGrass = this.cloneForMovingIsland(foliage.woodGrassMat, 'wood_grass');
    const fernMat = this.cloneForMovingIsland(foliage.fernMat, 'fern');
    addInst('IslandBirchTrunks', foliage.trees.birch.trunk.near, barkBirch, birchTransforms, birchTransforms.map(() => birchTint), true);
    addInst('IslandBirchCanopies', foliage.trees.birch.canopy.near, canopyNear, birchTransforms, birchLeafTints, true);
    addInst('IslandOakTrunks', foliage.trees.oak.trunk.near, barkOak, oakTransforms, oakTransforms.map(() => oakBarkTint), true);
    addInst('IslandOakCanopies', foliage.trees.oak.canopy.near, canopyNear, oakTransforms, oakLeafTints, true);
    addInst('IslandWoodlandGrass', foliage.woodlandGrass, woodGrass, grassTransforms, grassTints, false);
    addInst('IslandFerns', foliage.fern.near, fernMat, fernTransforms, fernTints, false);
    this.syncTextures();
  }

  setLodLevel(level: number): void {
    // Only draw island trees/grass when camera is on/near the island (LOD0); 0 draw calls at LOD1/LOD2/imposter
    this.group.visible = level === 0;
  }

  dispose(): void {
    for (const m of this.clonedMats) m.dispose();
    this.clonedMats.length = 0;
    this.group.clear();
  }
}
