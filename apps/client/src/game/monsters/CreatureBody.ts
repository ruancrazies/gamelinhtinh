/** One monster drawn with its species' rigged model. Geometry and textures are shared, materials are its own. */
import * as THREE from 'three';
import type { CreatureModel, CreatureMood, CreaturePart } from './creatures';
import type { MonsterPose } from './pose';
import { Rig } from './Rig';

/** Beyond this the simple version is drawn, metres; colossi keep their detail for four times their height. */
export const FAR_DISTANCE = 35;

export class CreatureBody {
  readonly group = new THREE.Group();
  private readonly rig: Rig;
  private readonly skeleton: THREE.Skeleton;
  private readonly mats: Array<{ mat: THREE.MeshStandardMaterial; glow: THREE.Color }> = [];
  private readonly glows: Array<{ value: THREE.Color; full: THREE.Color }> = [];
  private readonly mood: CreatureMood = { walk: 0, seed: Math.random() * 100, glow: 1 };

  constructor(private readonly model: CreatureModel, height: number) {
    this.rig = new Rig(model.bones);
    this.skeleton = new THREE.Skeleton(this.rig.bones, model.inverses);
    const own = new Map<THREE.Material, THREE.MeshStandardMaterial>();
    const lod = new THREE.LOD();
    const level = (parts: readonly CreaturePart[]): THREE.Group => {
      const g = new THREE.Group();
      for (const part of parts) {
        let mat = own.get(part.material);
        if (!mat) {
          mat = part.material.clone();
          mat.onBeforeCompile = part.material.onBeforeCompile;
          mat.customProgramCacheKey = part.material.customProgramCacheKey;
          const full = part.material.userData.glow as THREE.Color | undefined;
          if (full) this.glows.push(addGlow(mat, full));
          own.set(part.material, mat);
          this.mats.push({ mat, glow: mat.emissive.clone() });
        }
        const mesh = new THREE.SkinnedMesh(part.geometry, mat);
        mesh.bind(this.skeleton, new THREE.Matrix4());
        // roomy fixed bounds: every pose fits, nothing is recomputed per frame
        mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, model.height * 0.5, 0), model.height * (model.kind.bounds ?? 2.4));
        mesh.castShadow = true;
        mesh.receiveShadow = !mat.transparent;
        g.add(mesh);
      }
      return g;
    };
    lod.addLevel(level(model.near), 0);
    if (model.far.length) lod.addLevel(level(model.far), Math.max(FAR_DISTANCE, height * 4), 0.08);
    this.group.add(this.rig.bones[0], lod);
    this.group.scale.setScalar(height / model.height);
  }

  pose(p: MonsterPose): void {
    if (p.dt <= 0) return;
    const { mood, rig } = this;
    const walking = p.moving || p.state === 'dash' ? 1 : 0;
    mood.walk += (walking - mood.walk) * Math.min(1, p.dt * 9);
    mood.glow = 1;
    rig.reset();
    this.model.kind.pose(rig, p, mood);
    for (const g of this.glows) g.value.copy(g.full).multiplyScalar(mood.glow);
  }

  setFlashColor(v: number, r: number, g: number, b: number): void {
    for (const { mat, glow } of this.mats) {
      if (v > 0.01) mat.emissive.setRGB(v * r, v * g, v * b);
      else mat.emissive.copy(glow).multiplyScalar(this.mood.glow);
    }
  }

  dispose(): void {
    this.skeleton.dispose();
    for (const { mat } of this.mats) mat.dispose();
  }
}

/** Lights up the texels marked in the red channel of the roughness texture (inverted). Independent of the hit flash. */
function addGlow(mat: THREE.MeshStandardMaterial, full: THREE.Color): { value: THREE.Color; full: THREE.Color } {
  const uniform = { value: full.clone(), full };
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uGlow = uniform;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uGlow;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        #ifdef USE_ROUGHNESSMAP
          totalEmissiveRadiance += uGlow * smoothstep( 0.18, 0.9, 1.0 - texture2D( roughnessMap, vRoughnessMapUv ).r );
        #endif`,
      );
  };
  mat.customProgramCacheKey = () => 'creature_glow';
  return uniform;
}
