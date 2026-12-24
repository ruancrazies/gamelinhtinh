/** Headless smoke test: builds every region landmark, reports meshes (draw calls) and triangles. */
import * as THREE from 'three';
import { DEFAULT_SEED } from '../../../packages/shared/src/constants.ts';
import { RegionLandmarks } from '../src/world/RegionLandmarks.ts';
import { loadBakedTerrainNode } from '../../../packages/shared/scripts/terrainNodeLoader.ts';

loadBakedTerrainNode();
// structures stream in a few steps per frame: the longest step is the stall a player can get
const times: Array<[string, number, number]> = [];
const proto = RegionLandmarks.prototype as unknown as { build(s: { site: { id: string } }): Generator<void, void> };
const build = proto.build;
proto.build = function* (s) {
  let sum = 0;
  let max = 0;
  const steps = build.call(this, s);
  for (;;) {
    const t0 = performance.now();
    const { done } = steps.next();
    const ms = performance.now() - t0;
    sum += ms;
    max = Math.max(max, ms);
    if (done) break;
    yield;
  }
  times.push([s.site.id, sum, max]);
};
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
for (const [id, sum, max] of times.sort((a, b) => b[2] - a[2]).slice(0, 10)) console.log(`${id.padEnd(24)} ${sum.toFixed(0).padStart(5)} ms in all, longest step ${max.toFixed(0)} ms`);
