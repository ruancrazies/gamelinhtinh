/** Species with a model of their own. Models are built by `npm run build:creatures`. */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { poseGiantRat } from './giantRat';
import { poseGiantSpider, poseSpiderQueen } from './giantSpider';
import type { MonsterPose } from './pose';
import type { Rig, RigBone } from './Rig';
import { poseSlime } from './slime';
import { poseGargoyle, poseGargoyleElder, poseKobold, poseSkeleton } from './dungeon';
import { poseBear, poseBoar, poseCerberus, poseChimera, poseWolf, poseDireBeast, poseHellhound, poseManticore } from './beasts';
import { poseCockatrice } from './birds';
import { poseCyclops, poseOgre, poseOrcChieftain } from './brutes';
import { poseCentaur } from './centaur';
import { poseGreaterImp, poseImp, poseLesserDevil } from './demons';
import { MENGZHANG_HOVER, poseMengzhang, poseTiamat, TIAMAT_HOVER } from './dragons';
import { BEE_HOVER, poseBee, poseSpirit, SPIRIT_HOVER } from './flyers';
import { poseBeetle } from './insects';
import { poseMandragora, poseSatyr, poseTanuki } from './meadow';
import { poseMimic } from './mimic';
import { poseMerfolk, poseSquid, SQUID_HOVER } from './sea';
import { poseBasilisk } from './serpent';
import { poseGhoul, poseZombie } from './undead';

/** Smoothed values a species carries from frame to frame. */
export interface CreatureMood {
  /** 0 standing, 1 moving. */
  walk: number;
  /** Random per monster, so a pack does not move in step. */
  readonly seed: number;
  /** Extra light of the glowing parts, 1 = as modelled. */
  glow: number;
}

export interface CreatureKind {
  readonly pose: (rig: Rig, p: MonsterPose, mood: CreatureMood) => void;
  /** Metres it floats above the ground; its wings may reach above its height. */
  readonly hover?: number;
  /** Radius of the culling sphere in body heights, for species much longer than they are tall. */
  readonly bounds?: number;
}

export const CREATURES: Readonly<Record<string, CreatureKind>> = {
  giant_rat: { pose: poseGiantRat },
  giant_spider: { pose: poseGiantSpider },
  spider_queen: { pose: poseSpiderQueen },
  slime: { pose: poseSlime },
  ghoul: { pose: poseGhoul },
  zombie: { pose: poseZombie },
  skeleton: { pose: poseSkeleton },
  kobold: { pose: poseKobold },
  gargoyle: { pose: poseGargoyle },
  mimic: { pose: poseMimic },
  dire_wolf: { pose: poseWolf },
  dire_wolf_2: { pose: poseWolf },
  giant_bear: { pose: poseBear },
  giant_boar: { pose: poseBoar },
  killer_bee: { pose: poseBee, hover: BEE_HOVER },
  giant_insect: { pose: poseBeetle },
  mandragora: { pose: poseMandragora },
  minor_spirit: { pose: poseSpirit, hover: SPIRIT_HOVER },
  satyr: { pose: poseSatyr },
  lesser_tanuki: { pose: poseTanuki },
  centaur_chien_binh: { pose: poseCentaur },
  lesser_ogre: { pose: poseOgre },
  gargoyle_2: { pose: poseGargoyleElder },
  cyclops: { pose: poseCyclops },
  imp: { pose: poseImp },
  greater_imp: { pose: poseGreaterImp },
  dire_beast: { pose: poseDireBeast },
  manticore: { pose: poseManticore },
  hellhound: { pose: poseHellhound },
  orc_chieftain: { pose: poseOrcChieftain },
  chimera: { pose: poseChimera },
  cerberus: { pose: poseCerberus },
  lesser_devil: { pose: poseLesserDevil },
  lesser_merfolk: { pose: poseMerfolk },
  cockatrice: { pose: poseCockatrice },
  giant_squid: { pose: poseSquid, hover: SQUID_HOVER },
  basilisk: { pose: poseBasilisk, bounds: 3.8 },
  tiamat: { pose: poseTiamat, hover: TIAMAT_HOVER },
  mengzhang: { pose: poseMengzhang, hover: MENGZHANG_HOVER, bounds: 5 },
};

export interface CreaturePart {
  readonly geometry: THREE.BufferGeometry;
  readonly material: THREE.MeshStandardMaterial;
}

export interface CreatureModel {
  readonly kind: CreatureKind;
  readonly bones: readonly RigBone[];
  readonly inverses: THREE.Matrix4[];
  /** Height the model was sculpted at, matching the game data. */
  readonly height: number;
  readonly near: readonly CreaturePart[];
  readonly far: readonly CreaturePart[];
}

const ready = new Map<string, CreatureModel>();
const loading = new Map<string, Promise<CreatureModel | null>>();

export const creatureModel = (id: string): CreatureModel | undefined => ready.get(id);

/** Starts (once) loading a species' model. Undefined when it has none; resolves to null when the download fails. */
export function loadCreatureModel(id: string): Promise<CreatureModel | null> | undefined {
  const kind = Object.hasOwn(CREATURES, id) ? CREATURES[id] : undefined;
  if (!kind) return undefined;
  let p = loading.get(id);
  if (!p) {
    p = new GLTFLoader()
      .loadAsync(`/assets/creatures/${id}.glb`)
      .then((gltf) => {
        const model = readCreatureModel(kind, gltf);
        ready.set(id, model);
        return model;
      })
      .catch((err: unknown) => {
        console.warn(`[creatures] ${id}:`, err);
        loading.delete(id);
        return null;
      });
    loading.set(id, p);
  }
  return p;
}

export function readCreatureModel(kind: CreatureKind, gltf: { scene: THREE.Object3D; asset: { extras?: { height?: number; glow?: [number, number, number] } } }): CreatureModel {
  const near: CreaturePart[] = [];
  const far: CreaturePart[] = [];
  let skeleton: THREE.Skeleton | null = null;
  gltf.scene.traverse((o) => {
    const mesh = o as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    skeleton ??= mesh.skeleton;
    const material = mesh.material as THREE.MeshStandardMaterial;
    if (material.name === 'gel') {
      const i = mesh.skeleton.bones.findIndex((b) => b.name === 'core');
      makeGel(material, i, new THREE.Vector3().setFromMatrixPosition(mesh.skeleton.boneInverses[i]).negate());
    }
    if (material.name === 'skin' && gltf.asset.extras?.glow) material.userData.glow = new THREE.Color(...gltf.asset.extras.glow);
    if (material.name === 'core') material.emissiveIntensity = 3.4;
    if (material.map) material.map.anisotropy = 4;
    (mesh.name.includes('_far') || mesh.parent?.name.includes('_far') ? far : near).push({ geometry: mesh.geometry, material });
  });
  if (!skeleton) throw new Error('no skinned mesh');
  const { bones, boneInverses } = skeleton as THREE.Skeleton;
  return {
    kind,
    bones: bones.map((b, i) => ({
      name: b.name,
      parent: bones.indexOf(b.parent as THREE.Bone),
      at: new THREE.Vector3().setFromMatrixPosition(boneInverses[i]).negate(),
    })),
    inverses: boneInverses,
    height: gltf.asset.extras?.height ?? 1,
    near,
    far,
  };
}

/**
 * Jelly: clear when looked straight into, dense and dark towards the outline, lit from inside by the core. The light is
 * worked out per pixel from how close the view ray passes to the core bone, so it stays soft at any shape or size.
 */
function makeGel(m: THREE.MeshStandardMaterial, coreIndex: number, core: THREE.Vector3): void {
  m.depthWrite = true;
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCore;\nvarying float vCoreScale;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vCore = ( modelViewMatrix * getBoneMatrix( ${coreIndex}.0 ) * vec4( ${core.toArray().map((v) => v.toFixed(4)).join(', ')}, 1.0 ) ).xyz;
        vCoreScale = length( modelViewMatrix[ 1 ].xyz );`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCore;\nvarying float vCoreScale;')
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        float gelEdge = pow( 1.0 - saturate( dot( normal, normalize( vViewPosition ) ) ), 1.3 );
        diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.004, 0.036, 0.06 ), smoothstep( 0.05, 0.8, gelEdge ) );
        diffuseColor.a = mix( diffuseColor.a, 0.97, smoothstep( 0.05, 0.85, gelEdge ) );
        float coreGap = length( cross( normalize( vViewPosition ), vCore ) ) / vCoreScale;
        float coreLight = exp( - coreGap * coreGap / 0.0026 ) + 0.2 * exp( - coreGap * coreGap / 0.014 );
        totalEmissiveRadiance *= 0.03 + coreLight * ( 1.0 - 0.6 * gelEdge );`,
      );
  };
  m.customProgramCacheKey = () => 'creature_gel';
}
