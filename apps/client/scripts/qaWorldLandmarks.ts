/** Headless smoke test: builds every region landmark, reports meshes (draw calls) and triangles. */
import * as THREE from 'three';
import { DEFAULT_SEED } from '../../../packages/shared/src/constants.ts';
import { RegionLandmarks } from '../src/world/RegionLandmarks.ts';
import { loadBakedTerrainNode } from '../../../packages/shared/scripts/terrainNodeLoader.ts';

loadBakedTerrainNode();
const t = performance.now();
const lm = new RegionLandmarks(DEFAULT_SEED);
let totalTris = 0;
let totalMeshes = 0;
for (const g of lm.group.children) {
  let tris = 0;
  let meshes = 0;
  const box = new THREE.Box3().setFromObject(g);
  g.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      const geo = (o as THREE.Mesh).geometry;
      tris += (geo.index ? geo.index.count : geo.getAttribute('position').count) / 3;
      meshes++;
      for (const a of ['position', 'normal']) for (const v of geo.getAttribute(a).array) if (!Number.isFinite(v)) throw new Error(`NaN in ${g.name}`);
    }
  });
  totalTris += tris;
  totalMeshes += meshes;
  const size = box.getSize(new THREE.Vector3());
  console.log(`${g.name.padEnd(24)} ${String(meshes).padStart(2)} draw calls ${String(Math.round(tris)).padStart(7)} tris   size ${size.x.toFixed(0)}x${size.y.toFixed(0)}x${size.z.toFixed(0)} m`);
}
console.log(`total: ${lm.group.children.length} landmarks, ${totalMeshes} draw calls, ${Math.round(totalTris)} triangles, built in ${(performance.now() - t).toFixed(0)} ms`);
