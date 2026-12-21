/**
 * Headless smoke test for `src/shared` running in Node via `@shared` aliases.
 * Loads `game_data.json`, baked terrain, landmarks, and hub colliders, then runs 1,000 fixed-dt
 * `walkPhysics` steps to prove the shared simulation works cleanly outside the browser.
 *
 * Run: npm run headless-smoke
 */
import assert from 'node:assert/strict';
import { generateCityLayout } from '@shared/cityGenerator';
import { buildCollisionData, ColliderGrid } from '@shared/collision';
import { DEFAULT_SEED } from '@shared/constants';
import { GAME_DATA } from '@shared/gameData';
import { statsAtLevel } from '@shared/leveling';
import { getWalkableSurfaceHeight } from '@shared/terrainMath';
import {
  moveHorizontal,
  stepVertical,
  supportHeight,
  type WalkerState,
} from '@shared/walkPhysics';
import { TERRAIN_BOUNDS } from '@shared/worldGrid';
import { getWaterSurfaceHeight, isDeepWater } from '@shared/worldWater';
import { TownBrain, type BrainHost, type TownNpc } from '@shared/townBrain';
import { TOWNS, townWaypoints } from '@shared/worldTowns';
import { townLife } from '@shared/worldTownLife';
import { loadServerLandmarks, loadServerTerrain } from './worldLoader.ts';

const TICK_HZ = 30;
const DT = 1 / TICK_HZ;
const STEPS = 1000;
const WALK_SPEED = 4.2;
const JUMP_SPEED = 7.2;
const RADIUS = 0.4;
const HEIGHT = 1.75;

// 1. Verify game_data.json & shared progression load cleanly in Node
assert.ok(GAME_DATA.monsters.length > 0, 'game_data.json must contain monsters');
assert.ok(GAME_DATA.tiers.length > 0, 'game_data.json must contain tiers');
const lv1 = statsAtLevel(1);
assert.ok(lv1.maxHp > 0 && lv1.atk > 0, 'statsAtLevel(1) must return valid baseline stats');

// 2. Load baked terrain + default mesh landmarks + hub city colliders
const terrain = loadServerTerrain();
assert.ok(terrain.tilesLoaded > 0, 'expected baked terrain tiles to load');
const landmarkColliders = loadServerLandmarks();
const layout = generateCityLayout(DEFAULT_SEED);
const collision = buildCollisionData(layout, DEFAULT_SEED);
const grid = new ColliderGrid([...collision.colliders, ...landmarkColliders]);

// 3. Run 1,000 deterministic walkPhysics steps (walking, turning, jumping, landing)
const startX = 0;
const startZ = 7;
const startY = getWalkableSurfaceHeight(startX, startZ, DEFAULT_SEED);
const walker: WalkerState = {
  x: startX,
  y: startY,
  z: startZ,
  vy: 0,
  grounded: true,
  ridingLandmarkId: null,
  airVx: 0,
  airVz: 0,
  platformVx: 0,
  platformVy: 0,
  platformVz: 0,
};

const canStand = (x: number, z: number): boolean => {
  const m = 40;
  if (x < TERRAIN_BOUNDS.minX + m || x > TERRAIN_BOUNDS.maxX - m) return false;
  if (z < TERRAIN_BOUNDS.minZ + m || z > TERRAIN_BOUNDS.maxZ - m) return false;
  const surfY = supportHeight(x, z, walker.y, DEFAULT_SEED);
  if (!isDeepWater(x, z, DEFAULT_SEED, surfY)) return true;
  return walker.y > getWaterSurfaceHeight(x, z) + 1.0;
};

let jumps = 0;
let landings = 0;
let totalDistance = 0;
const tSim0 = performance.now();

for (let i = 0; i < STEPS; i++) {
  const yaw = (i / STEPS) * Math.PI * 2;
  const dx = Math.sin(yaw) * WALK_SPEED * DT;
  const dz = Math.cos(yaw) * WALK_SPEED * DT;
  const prevX = walker.x;
  const prevZ = walker.z;
  const wasGrounded = walker.grounded;

  moveHorizontal(walker, dx, dz, RADIUS, HEIGHT, DEFAULT_SEED, grid, canStand);
  const jump = i % 120 === 30 && walker.grounded ? JUMP_SPEED : 0;
  if (jump > 0) jumps++;
  stepVertical(walker, DT, DEFAULT_SEED, HEIGHT, jump);

  if (!wasGrounded && walker.grounded) landings++;
  totalDistance += Math.hypot(walker.x - prevX, walker.z - prevZ);

  assert.ok(
    Number.isFinite(walker.x) && Number.isFinite(walker.y) && Number.isFinite(walker.z) && Number.isFinite(walker.vy),
    `step ${i}: non-finite walker state`,
  );
  if (walker.grounded) {
    const surf = supportHeight(walker.x, walker.z, walker.y, DEFAULT_SEED);
    assert.ok(Number.isFinite(surf), `step ${i}: non-finite support height`);
    assert.ok(Math.abs(walker.y - surf) < 0.05, `step ${i}: grounded y=${walker.y} drifted from support=${surf}`);
  }
}

const simMs = performance.now() - tSim0;
assert.ok(totalDistance > 20, `expected walker to move > 20 m, moved ${totalDistance.toFixed(2)} m`);
assert.ok(jumps > 0 && landings >= jumps - 1, `expected jumps/landings (${jumps}/${landings})`);

// 4. Verify shared TownBrain runs headlessly with minimal TownNpc interface
const sampleTown = TOWNS[0];
assert.ok(sampleTown, 'expected at least one town in TOWNS');
const life = townLife(sampleTown, DEFAULT_SEED);
const townWps = townWaypoints(sampleTown, DEFAULT_SEED);
const brain = new TownBrain<TownNpc>(sampleTown, life, townWps, () => false, DEFAULT_SEED);
const headlessNpc: TownNpc = { x: sampleTown.x, z: sampleTown.z, yaw: 0, speed: 1.3, walkPhase: 0 };
let npcHidden = false;
const host: BrainHost<TownNpc> = {
  collide: () => {},
  setHidden: (_n, h) => {
    npcHidden = h;
  },
};
brain.assign(headlessNpc, 'villager', 0);
brain.init(headlessNpc);
for (let i = 0; i < 60; i++) {
  brain.update(headlessNpc, DT, i * DT, host, { x: sampleTown.x, z: sampleTown.z }, npcHidden);
}
assert.ok(Number.isFinite(headlessNpc.x) && Number.isFinite(headlessNpc.z), 'TownBrain NPC position must stay finite');

console.log('Headless Server Smoke OK');
console.log(`  game_data: ${GAME_DATA.monsters.length} monsters, ${GAME_DATA.tiers.length} tiers, ${GAME_DATA.skills.length} skills`);
console.log(`  terrain:   ${terrain.tilesLoaded} tiles loaded in ${terrain.loadMs.toFixed(1)} ms`);
console.log(`  walkPhysics: ${STEPS} steps @ ${TICK_HZ} Hz in ${simMs.toFixed(2)} ms | dist=${totalDistance.toFixed(2)} m | jumps=${jumps} | landings=${landings} | end=(${walker.x.toFixed(2)}, ${walker.y.toFixed(2)}, ${walker.z.toFixed(2)})`);
