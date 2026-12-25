/**
 * Static mesh batching helper for Hub City builders (`Landmarks`, `VegetationAndProps`).
 *
 * Merges static `THREE.Mesh` primitives sharing identical material appearance & shadow flags
 * into one `BufferGeometry` per bucket — dramatically reducing draw calls without altering
 * world layout, geometry positions, visuals, or gameplay colliders.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

interface Bucket {
  material: THREE.Material;
  castShadow: boolean;
  receiveShadow: boolean;
  renderOrder: number;
  geos: THREE.BufferGeometry[];
}

function materialSignature(mat: THREE.Material, keepDistinct: ReadonlySet<THREE.Material>): string {
  if (keepDistinct.has(mat)) return `unique:${mat.uuid}`;
  if (mat instanceof THREE.MeshStandardMaterial) {
    return [
      'std',
      mat.color.getHexString(),
      mat.emissive.getHexString(),
      mat.emissiveIntensity.toFixed(2),
      mat.roughness.toFixed(2),
      mat.metalness.toFixed(2),
      mat.map?.uuid ?? '',
      mat.map ? `${mat.map.repeat.x.toFixed(2)}x${mat.map.repeat.y.toFixed(2)}` : '',
      mat.bumpMap?.uuid ?? '',
      mat.bumpScale.toFixed(3),
      mat.side,
      mat.transparent ? 1 : 0,
      mat.opacity.toFixed(2),
      mat.depthWrite ? 1 : 0,
      mat.vertexColors ? 1 : 0,
      mat.flatShading ? 1 : 0,
      mat.polygonOffset ? `${mat.polygonOffsetFactor}/${mat.polygonOffsetUnits}` : '',
      mat.normalMap?.uuid ?? '',
      mat.roughnessMap?.uuid ?? '',
      mat.alphaTest,
    ].join('|');
  }
  if (mat instanceof THREE.MeshBasicMaterial) {
    return [
      'basic',
      mat.color.getHexString(),
      mat.map?.uuid ?? '',
      mat.side,
      mat.transparent ? 1 : 0,
      mat.opacity.toFixed(2),
      mat.depthWrite ? 1 : 0,
      mat.vertexColors ? 1 : 0,
    ].join('|');
  }
  return `uuid:${mat.uuid}`;
}

function normalizeGeometry(geo: THREE.BufferGeometry, worldMatrix: THREE.Matrix4, wantUv: boolean, wantColor: boolean): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  g.applyMatrix4(worldMatrix);
  if (!g.attributes.normal) {
    g.computeVertexNormals();
  }
  const posCount = g.attributes.position.count;
  if (wantUv && !g.attributes.uv) {
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(posCount * 2), 2));
  } else if (!wantUv && g.attributes.uv) {
    g.deleteAttribute('uv');
  }
  if (wantColor && !g.attributes.color) {
    const ones = new Float32Array(posCount * 3);
    ones.fill(1);
    g.setAttribute('color', new THREE.BufferAttribute(ones, 3));
  } else if (!wantColor && g.attributes.color) {
    g.deleteAttribute('color');
  }
  for (const attrName of Object.keys(g.attributes)) {
    if (attrName !== 'position' && attrName !== 'normal' && attrName !== 'uv' && attrName !== 'color') {
      g.deleteAttribute(attrName);
    }
  }
  return g;
}

/**
 * Merges all static non-instanced meshes under `root` into one mesh per
 * `(materialSignature, castShadow, receiveShadow, renderOrder)` bucket.
 * Any object in `skipObjects` (and its descendants) is untouched (e.g. animated parts).
 */
export function mergeStaticSubtree(
  root: THREE.Object3D,
  skipObjects: ReadonlySet<THREE.Object3D> = new Set(),
  keepDistinctMaterials: ReadonlySet<THREE.Material> = new Set(),
): void {
  root.updateMatrixWorld(true);
  const rootInv = root.matrixWorld.clone().invert();
  const relMat = new THREE.Matrix4();

  const toRemove: THREE.Mesh[] = [];
  const buckets = new Map<string, Bucket>();

  const walk = (obj: THREE.Object3D): void => {
    if (skipObjects.has(obj)) return;
    if (obj instanceof THREE.InstancedMesh || obj instanceof THREE.Points || obj instanceof THREE.Line) return;

    if (obj instanceof THREE.Mesh && obj.geometry instanceof THREE.BufferGeometry && !Array.isArray(obj.material)) {
      const mat = obj.material;
      if (mat instanceof THREE.MeshStandardMaterial || mat instanceof THREE.MeshBasicMaterial || mat instanceof THREE.MeshLambertMaterial) {
        const sig = materialSignature(mat, keepDistinctMaterials);
        const key = `${sig}#${obj.castShadow ? 1 : 0}#${obj.receiveShadow ? 1 : 0}#${obj.renderOrder}`;
        let b = buckets.get(key);
        if (!b) {
          b = {
            material: mat,
            castShadow: obj.castShadow,
            receiveShadow: obj.receiveShadow,
            renderOrder: obj.renderOrder,
            geos: [],
          };
          buckets.set(key, b);
        }
        relMat.multiplyMatrices(rootInv, obj.matrixWorld);
        const wantUv = Boolean(
          (mat as THREE.MeshStandardMaterial).map ||
            (mat as THREE.MeshStandardMaterial).bumpMap ||
            (mat as THREE.MeshStandardMaterial).normalMap ||
            (mat as THREE.MeshStandardMaterial).alphaMap,
        );
        const wantColor = Boolean(mat.vertexColors);
        b.geos.push(normalizeGeometry(obj.geometry, relMat, wantUv, wantColor));
        toRemove.push(obj);
      }
      return;
    }

    for (const child of obj.children) {
      walk(child);
    }
  };

  walk(root);
  if (toRemove.length === 0) return;

  for (const m of toRemove) {
    m.parent?.remove(m);
    m.geometry.dispose();
  }

  for (const b of buckets.values()) {
    if (b.geos.length === 0) continue;
    const merged = mergeGeometries(b.geos, false);
    for (const g of b.geos) g.dispose();
    if (!merged) continue;
    merged.computeBoundingSphere();
    const mesh = new THREE.Mesh(merged, b.material);
    mesh.castShadow = b.castShadow;
    mesh.receiveShadow = b.receiveShadow;
    mesh.renderOrder = b.renderOrder;
    root.add(mesh);
  }
}
