/**
 * Headless smoke test of the streaming terrain: builds terrain chunks and prop placements in several regions at every
 * level of detail, checks for NaN, and prints build times. Usage: tsx apps/client/scripts/qaWorldChunks.ts
 */
import * as THREE from 'three';
import { DEFAULT_SEED } from '../../../packages/shared/src/constants.ts';
import { CHUNK_SIZE, fromDesign } from '../../../packages/shared/src/worldGrid.ts';
import { buildTerrainChunkGeometry } from '../src/world/TerrainBuilder.ts';
import { collectSpawns } from '../src/world/WorldScatter.ts';
import { WaterSystem } from '../src/world/WaterSystem.ts';
import { SceneMaterialPatcher } from '../src/render/SceneMaterialPatcher.ts';
import type { WaterSceneGrab } from '../src/render/WaterSceneGrab.ts';
import { loadBakedTerrainNode } from '../../../packages/shared/scripts/terrainNodeLoader.ts';

loadBakedTerrainNode();
const seed = DEFAULT_SEED;
const water = new WaterSystem(new SceneMaterialPatcher().aerialUniforms, { uniforms: {}, ensure() {}, finish() {} } as unknown as WaterSceneGrab);

const probes: [string, number, number][] = [
  ['hub plaza', 0, 0],
  ['hub bay', 0, -440],
  ['[2] elf forest', -1000, -55],
  ['[5] thien tru', 0, -1055],
  ['[8] swamp', 0, 1945],
  ['[10] volcano', 2000, 1945],
  ['[13] stream', 1000, 1945],
  ['[19] desert', 0, 945],
  ['[20] jungle', 1000, 945],
  ['[17] ice', 500, -2055],
  ['[6] west sea', -1950, -55],
  ['[14] islands', 3050, -300],
];

let failed = 0;
function checkNaN(name: string, geo: THREE.BufferGeometry): void {
  for (const attr of ['position', 'normal', 'color']) {
    const a = geo.getAttribute(attr) as THREE.BufferAttribute | undefined;
    if (!a) continue;
    for (let i = 0; i < a.array.length; i++) {
      if (!Number.isFinite(a.array[i])) {
        console.log(`  NaN in ${attr} of ${name}`);
        failed++;
        return;
      }
    }
  }
}

console.log('probe              step  terrain ms  verts   water ms  spawns ms (count)');
for (const [name, px, pz] of probes) {
  const { x, z } = name.startsWith('hub') ? { x: px, z: pz } : fromDesign(px, pz);
  const cx = Math.floor(x / CHUNK_SIZE);
  const cz = Math.floor(z / CHUNK_SIZE);
  for (const step of [5, 15, 30]) {
    let t = performance.now();
    const geo = buildTerrainChunkGeometry(cx, cz, step, seed);
    const tTerrain = performance.now() - t;
    checkNaN(`${name} terrain@${step}`, geo);

    t = performance.now();
    const w = water.createChunkWater(cx, cz, geo.userData.heights, seed);
    const tWater = performance.now() - t;
    if (w) checkNaN(`${name} water@${step}`, w.geometry);

    let spawns = '-';
    if (step === 5) {
      t = performance.now();
      const list = collectSpawns(cx, cz, seed);
      spawns = `${(performance.now() - t).toFixed(0).padStart(4)} (${list.length})`;
      if (list.some((p) => !Number.isFinite(p.x + p.y + p.z + p.scale + p.rot))) {
        console.log(`  NaN in spawns of ${name}`);
        failed++;
      }
    }
    console.log(`${name.padEnd(18)} ${String(step).padStart(3)}  ${tTerrain.toFixed(0).padStart(9)}  ${String(geo.getAttribute('position').count).padStart(6)}  ${w ? tWater.toFixed(0).padStart(7) : '    dry'}  ${spawns}`);
  }
}
// hub core uses 2.5 m
{
  const t = performance.now();
  const g = buildTerrainChunkGeometry(0, -1, 2.5, seed);
  console.log(`hub core @2.5m      ${(performance.now() - t).toFixed(0)} ms, ${g.getAttribute('position').count} verts`);
}
console.log(failed ? `FAILED (${failed})` : 'OK: no NaN in any geometry');
process.exit(failed ? 1 : 0);
