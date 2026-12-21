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
import { MonsterSim, type MonsterPlayerTarget, type MonsterSimEvent } from '@shared/monsterSim';
import { getHubMask, getRegionAt } from '@shared/worldTerrain';
import { isInTown, TOWNS, townWaypoints } from '@shared/worldTowns';
import { townLife } from '@shared/worldTownLife';
import { getWalkableWaterDepth } from '@shared/worldWater';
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

// 5. Verify MonsterSim runs headlessly with 2 mock players and deterministic player-order independence
function findOutdoorPoint(startX: number, startZ: number): { x: number; y: number; z: number } {
  for (let r = 0; r <= 600; r += 30) {
    for (let a = 0; a < 12; a++) {
      const ang = (a / 12) * Math.PI * 2;
      const x = startX + Math.sin(ang) * r;
      const z = startZ + Math.cos(ang) * r;
      if (getHubMask(x, z) > 0.05 || isInTown(x, z, 2.5)) continue;
      const reg = getRegionAt(x, z, DEFAULT_SEED);
      if (!reg) continue;
      if (getWalkableWaterDepth(x, z, DEFAULT_SEED) > 0.05) continue;
      return { x, y: getWalkableSurfaceHeight(x, z, DEFAULT_SEED), z };
    }
  }
  throw new Error(`Could not find valid outdoor land point near (${startX}, ${startZ})`);
}

const pt1 = findOutdoorPoint(650, 650);
const pt2 = findOutdoorPoint(920, 650);
const makeMockPlayers = (): [MonsterPlayerTarget, MonsterPlayerTarget] => [
  { id: 'player_1', x: pt1.x, y: pt1.y, z: pt1.z, radius: RADIUS, height: HEIGHT, alive: true, defense: lv1.def },
  { id: 'player_2', x: pt2.x, y: pt2.y, z: pt2.z, radius: RADIUS, height: HEIGHT, alive: true, defense: lv1.def },
];

const simA = new MonsterSim(DEFAULT_SEED, grid);
const simB = new MonsterSim(DEFAULT_SEED, grid);
const [p1A, p2A] = makeMockPlayers();
const [p1B, p2B] = makeMockPlayers();

let spawnedCount = 0;
let killedEvents: Extract<MonsterSimEvent, { type: 'monsterKilled' }>[] = [];
const monsterSteps = 240; // 8 seconds @ 30 Hz
for (let i = 0; i < monsterSteps; i++) {
  const now = i * DT;
  // Pass players in opposite array orders to verify deterministic internal sorting
  const evsA = simA.step(DT, now, [p1A, p2A], false, true);
  const evsB = simB.step(DT, now, [p2B, p1B], false, true);
  for (const ev of evsA) if (ev.type === 'monsterSpawned') spawnedCount++;
  assert.equal(simA.stateHash(), simB.stateHash(), `MonsterSim diverged at step ${i} for reversed player array order`);
  assert.equal(evsA.length, evsB.length, `MonsterSim event count diverged at step ${i}`);
}
assert.ok(simA.monsters.length > 0 && spawnedCount > 0, 'MonsterSim must spawn monsters around the 2 mock players');
const nearP1 = simA.monsters.filter((m) => Math.hypot(m.x - p1A.x, m.z - p1A.z) < 130).length;
const nearP2 = simA.monsters.filter((m) => Math.hypot(m.x - p2A.x, m.z - p2A.z) < 130).length;
assert.ok(nearP1 > 0 && nearP2 > 0, `expected monsters near both players (p1=${nearP1}, p2=${nearP2})`);
for (const m of simA.monsters) {
  assert.ok(Number.isFinite(m.x) && Number.isFinite(m.y) && Number.isFinite(m.z), `monster ${m.id} position must be finite`);
}

// Kill one monster as player_2 and confirm monsterKilled carries killerId + exp
const victim = simA.monsters[0];
const killRes = simA.applyHit(victim, victim.vitals.maxHp + 9999, 'knockdown', 1, 0, 4, monsterSteps * DT, 'player_2', false);
assert.equal(killRes.result.killed, true, 'lethal hit should kill monster');
for (const ev of killRes.events) {
  if (ev.type === 'monsterKilled') killedEvents.push(ev);
}
assert.equal(killedEvents.length, 1, 'expected exactly one monsterKilled event');
assert.equal(killedEvents[0].killerId, 'player_2', 'monsterKilled must carry killerId');
assert.ok(killedEvents[0].exp > 0, 'player-killed monster must award positive EXP');

console.log('Headless Server Smoke OK');
console.log(`  game_data: ${GAME_DATA.monsters.length} monsters, ${GAME_DATA.tiers.length} tiers, ${GAME_DATA.skills.length} skills`);
console.log(`  terrain:   ${terrain.tilesLoaded} tiles loaded in ${terrain.loadMs.toFixed(1)} ms`);
console.log(`  walkPhysics: ${STEPS} steps @ ${TICK_HZ} Hz in ${simMs.toFixed(2)} ms | dist=${totalDistance.toFixed(2)} m | jumps=${jumps} | landings=${landings} | end=(${walker.x.toFixed(2)}, ${walker.y.toFixed(2)}, ${walker.z.toFixed(2)})`);
console.log(`  monsterSim: 2 players @ ${monsterSteps} steps | spawned=${spawnedCount} | alive=${simA.monsters.filter((m) => m.alive).length} (p1=${nearP1}, p2=${nearP2}) | hash=0x${simA.stateHash().toString(16)}`);
