/**
 * Headless QA of multi-layer walking (Phase 6), run by `npm run qa:world`.
 *
 * Uses only `src/shared` (what a Node server runs) plus the baked terrain and landmark files:
 *  0. With no landmark active, every query equals the old 2.5D `getWalkableSurfaceHeight` exactly.
 *  1. The test platform's anchor sits on the terrain.
 *  2. The baked walk layer matches the real LOD0 mesh (read back from its GLB) within 1 cm.
 *  3. Two actors at the same (x, z) stand on two different surfaces.
 *  4. Walking from the ground up the ramp onto the platform, then standing still for 10 s.
 *  5. Walking off the platform edge: falls and lands on the ground.
 *  6. Walking under the platform at ground level: never lifted, never blocked.
 *  7. Jumping under the platform's low point hits the ceiling.
 *  8. Walking into the ramp's side at ground level is blocked.
 *  9. Pillar colliders block on the platform but not on the ground below them.
 * 10. The whole simulation is deterministic.
 * 11. Depth-buffer and float32 precision budget.
 * 12. Combat across layers: melee respects height, a caster on the platform edge locks on to and hits an enemy on
 *     the ground below, the platform blocks shots and sight lines, a ground area misses a player on top.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ColliderGrid } from '../src/shared/collision.ts';
import { DEFAULT_SEED } from '../src/shared/constants.ts';
import {
  MANA_CLOUD_ENTRY_RADIUS_H,
  MANA_CLOUD_EYE_CLEAR_RADIUS,
  MANA_CLOUD_EYE_FLOOR_Y,
} from '../src/shared/citadelLayout.ts';
import {
  FLOATING_ISLAND_ID,
  ISLAND_ALTITUDE_MAX,
  ISLAND_ALTITUDE_MIN,
  ISLAND_BOUNDARY_MARGIN,
  ISLAND_MAX_VERTICAL_ACCEL,
  ISLAND_MAX_VERTICAL_SPEED,
  ISLAND_SPEED_MAX,
  ISLAND_SPEED_MIN,
  islandPose,
} from '../src/shared/floatingIsland.ts';
import { MESH_LANDMARK_CATALOG, PHASE6_TEST_PLATFORM } from '../src/shared/meshLandmarkCatalog.ts';
import { EMPTY_Q, landmarkToWorld, meshLandmarks, worldColliders, worldToLandmark, type LandmarkPose } from '../src/shared/meshLandmarks.ts';
import { getTerrainHeight, getWalkableSurfaceHeight } from '../src/shared/terrainMath.ts';
import {
  carryOnMovingLandmark,
  isWorldSolid,
  moveHorizontal,
  segmentClear,
  stepVertical,
  supportHeight,
  supportSurface,
  type WalkerState,
} from '../src/shared/walkPhysics.ts';
import {
  advanceWorldTime,
  freezeWorldTime,
  isWorldTimeFrozen,
  resetWorldClock,
  setWorldTime,
  worldTime,
} from '../src/shared/worldClock.ts';
import { TERRAIN_BOUNDS } from '../src/shared/worldGrid.ts';
import { SEA_LEVEL } from '../src/shared/worldTerrain.ts';
import { readGlb, type MeshPart } from './lib/glb.ts';
import { isHit, verticalGap, MELEE_VERTICAL_REACH, type CombatTarget } from '../src/shared/combat.ts';
import { PROJECTILE_AIM, solveAim } from '../src/shared/aiming.ts';
import { stepProjectile, type ProjectileState } from '../src/shared/spells.ts';
import { DEFAULT_LANDMARK_DIR, loadMeshLandmarksNode, readLandmarkManifest } from './meshLandmarkNodeLoader.ts';
import { loadBakedTerrainNode } from './terrainNodeLoader.ts';

const seed = DEFAULT_SEED;
const P = PHASE6_TEST_PLATFORM;
const DT = 1 / 60;
const WALK = 4.2;
const RADIUS = 0.4;
const HEIGHT = 1.75;
const JUMP = 7.2;
let failures = 0;

function check(ok: boolean, label: string, detail: string): void {
  console.log(`  ${ok ? 'OK  ' : 'FAIL'} ${label}: ${detail}`);
  if (!ok) failures++;
}

/** Landmark-local direction -> world direction. */
function dirToWorld(dxl: number, dzl: number): [number, number] {
  const c = Math.cos(P.rotationY);
  const s = Math.sin(P.rotationY);
  return [dxl * c + dzl * s, -dxl * s + dzl * c];
}

function worldAt(lx: number, lz: number): { x: number; z: number } {
  const w = landmarkToWorld(P, lx, 0, lz);
  return { x: w.x, z: w.z };
}

function newWalker(lx: number, lz: number, footY?: number): WalkerState {
  const { x, z } = worldAt(lx, lz);
  const y = supportHeight(x, z, footY ?? -Infinity, seed);
  return { x, y, z, vy: 0, grounded: true };
}

/** One 60 Hz tick of the same movement the client runs: horizontal move, colliders, then vertical step. */
function tick(s: WalkerState, grid: ColliderGrid, dxl: number, dzl: number, jump = false): void {
  const [dx, dz] = dirToWorld(dxl, dzl);
  moveHorizontal(s, dx * WALK * DT, dz * WALK * DT, RADIUS, HEIGHT, seed, grid);
  stepVertical(s, DT, seed, HEIGHT, jump ? JUMP : 0);
}

function localOf(s: { x: number; z: number }): { lx: number; lz: number } {
  const wx = s.x - P.x;
  const wz = s.z - P.z;
  const c = Math.cos(P.rotationY);
  const sn = Math.sin(P.rotationY);
  return { lx: wx * c - wz * sn, lz: wx * sn + wz * c };
}

/** Highest hit of a vertical ray through the given parts at local (x, z) and the part it belongs to (NaN / -1 on a miss). */
function rayTopHit(parts: readonly MeshPart[], x: number, z: number): { y: number; part: number } {
  let best = NaN;
  let part = -1;
  for (const [pi, p] of parts.entries()) {
    const Q = p.positions;
    for (let t = 0; t < p.indices.length; t += 3) {
      const a = p.indices[t] * 3;
      const b = p.indices[t + 1] * 3;
      const c = p.indices[t + 2] * 3;
      const det = (Q[b + 2] - Q[c + 2]) * (Q[a] - Q[c]) + (Q[c] - Q[b]) * (Q[a + 2] - Q[c + 2]);
      if (Math.abs(det) < 1e-12) continue;
      const w0 = ((Q[b + 2] - Q[c + 2]) * (x - Q[c]) + (Q[c] - Q[b]) * (z - Q[c + 2])) / det;
      const w1 = ((Q[c + 2] - Q[a + 2]) * (x - Q[c]) + (Q[a] - Q[c]) * (z - Q[c + 2])) / det;
      const w2 = 1 - w0 - w1;
      if (w0 < 0 || w1 < 0 || w2 < 0) continue;
      const y = w0 * Q[a + 1] + w1 * Q[b + 1] + w2 * Q[c + 1];
      if (Number.isNaN(best) || y > best) {
        best = y;
        part = pi;
      }
    }
  }
  return { y: best, part };
}

// 0. No landmark active: exact old behaviour -----------------------------------------------------------
loadBakedTerrainNode();
console.log('0. no mesh landmark active');
{
  let maxDiff = 0;
  let blocked = 0;
  let ceilings = 0;
  for (let i = 0; i < 4000; i++) {
    const x = P.x - 300 + ((i * 37) % 600);
    const z = P.z - 300 + ((i * 101) % 600);
    const g = getWalkableSurfaceHeight(x, z, seed);
    maxDiff = Math.max(maxDiff, Math.abs(supportHeight(x, z, g + 50, seed) - g));
    if (meshLandmarks.blocks(x, z, g, HEIGHT)) blocked++;
    if (meshLandmarks.ceiling(x, z, g) !== Infinity) ceilings++;
  }
  check(meshLandmarks.count === 0 && maxDiff === 0 && blocked === 0 && ceilings === 0, 'old 2.5D ground unchanged', `max |support - ground| = ${maxDiff}, walls ${blocked}, ceilings ${ceilings}`);
}

// 1. Anchor ------------------------------------------------------------------------------------------------
const colliders = loadMeshLandmarksNode([P.id]);
const grid = new ColliderGrid(colliders);
const manifest = readLandmarkManifest();
const asset = manifest.landmarks.find((l) => l.id === P.id)!;
console.log(`1. ${P.id} active (${asset.layers.length} layer, ${colliders.length} colliders)`);
{
  const g = getTerrainHeight(P.x, P.z, seed);
  check(Math.abs(g - P.y) <= 0.3, 'anchor on terrain', `terrain ${g.toFixed(2)} m, catalog y ${P.y} m`);
}

// 2. Baked layer vs the real mesh ---------------------------------------------------------------------------
console.log('2. walk layer vs LOD0 mesh');
{
  const lod0 = readGlb(readFileSync(resolve('public/assets/landmarks', asset.lods[0].file)));
  const walkParts = lod0.filter((p) => p.name === 'slab_top' || p.name === 'ramp');
  // Inside one surface the grid must match the mesh to 1 cm. Where two surfaces meet at a crease (slab rim -> ramp),
  // bilinear interpolation of a 0.5 m grid cuts the corner by up to cell/4 * slope change, plus the 2 cm lip.
  const cell = asset.layers[0].cell;
  const creaseBound = (cell / 4) * Math.tan((24 * Math.PI) / 180) + 0.02 + 0.005;
  const stats = { inner: { n: 0, max: 0, at: '' }, crease: { n: 0, max: 0, at: '' } };
  const [x0, , z0] = asset.boundsMin;
  const [x1, , z1] = asset.boundsMax;
  for (let i = 0; i < 6000; i++) {
    // Low-discrepancy points over the bounds
    const lx = x0 + (x1 - x0) * ((i * 0.6180339887) % 1);
    const lz = z0 + (z1 - z0) * ((i * 0.7548776662) % 1);
    const hit = rayTopHit(walkParts, lx, lz);
    if (Number.isNaN(hit.y)) continue;
    // A surface's outer edge is extended by half a grid cell on purpose: skip points near open edges
    const e = 0.8;
    const around = [[e, 0], [-e, 0], [0, e], [0, -e]].map(([ox, oz]) => rayTopHit(walkParts, lx + ox, lz + oz));
    if (around.some((h) => Number.isNaN(h.y))) continue;
    const { x, z } = worldAt(lx, lz);
    const err = Math.abs(supportHeight(x, z, P.y + hit.y + 0.2, seed) - (P.y + hit.y));
    const st = around.every((h) => h.part === hit.part) ? stats.inner : stats.crease;
    st.n++;
    if (err > st.max) {
      st.max = err;
      st.at = `(${lx.toFixed(1)}, ${lz.toFixed(1)})`;
    }
  }
  check(stats.inner.n > 500 && stats.inner.max <= 0.01, 'inside a surface', `${stats.inner.n} points, max error ${(stats.inner.max * 1000).toFixed(1)} mm at ${stats.inner.at}`);
  check(stats.crease.max <= creaseBound, 'at the slab-ramp crease', `${stats.crease.n} points, max error ${(stats.crease.max * 1000).toFixed(1)} mm at ${stats.crease.at} (grid bound ${(creaseBound * 1000).toFixed(0)} mm)`);
}

// 3. Two layers at one (x, z) ------------------------------------------------------------------------------
console.log('3. two actors at the same (x, z)');
{
  let worst = 0;
  let n = 0;
  for (const [lx, lz] of [[0, 0], [5, 3], [-6, -4], [9, 2], [-10, 5]]) {
    const { x, z } = worldAt(lx, lz);
    const ground = getWalkableSurfaceHeight(x, z, seed);
    const onGround = supportHeight(x, z, ground, seed);
    const onTop = supportHeight(x, z, P.y + 8, seed);
    worst = Math.max(worst, Math.abs(onGround - ground), Math.abs(onTop - (P.y + 8)) - 0.035);
    if (onTop - onGround > 5) n++;
  }
  check(n === 5 && worst <= 0.01, 'ground and platform heights', `${n}/5 points split by > 5 m; ground exact, platform within ${Math.max(0, worst * 1000).toFixed(1)} mm of 8 m ± 3.5 cm design noise`);
}

// 4. Up the ramp, then stand still --------------------------------------------------------------------------
console.log('4. walk up the ramp and stand still');
function walkUpAndStand(): WalkerState {
  const s = newWalker(33, 0);
  for (let i = 0; i < 60 * 12; i++) {
    if (localOf(s).lx <= 0) break;
    tick(s, grid, -1, 0);
  }
  return s;
}
let upFinal: WalkerState;
{
  const s = walkUpAndStand();
  const reached = localOf(s).lx <= 0.05;
  const topY = s.y;
  check(reached && s.grounded && topY - P.y > 7.9, 'reached platform centre', `local x ${localOf(s).lx.toFixed(2)}, y ${(topY - P.y).toFixed(3)} m above anchor, grounded ${s.grounded}`);
  let drift = 0;
  let airborne = 0;
  for (let i = 0; i < 600; i++) {
    tick(s, grid, 0, 0);
    drift = Math.max(drift, Math.abs(s.y - topY));
    if (!s.grounded) airborne++;
  }
  check(drift <= 0.001 && airborne === 0, 'stand still 10 s', `max drift ${(drift * 1000).toFixed(3)} mm, airborne frames ${airborne}`);
  upFinal = s;
}

// 5. Off the edge ----------------------------------------------------------------------------------------------
console.log('5. walk off the edge');
{
  const s = { ...upFinal };
  let fell = false;
  for (let i = 0; i < 60 * 8; i++) {
    tick(s, grid, -1, 0);
    if (!s.grounded) fell = true;
    if (fell && s.grounded) break;
  }
  const ground = getWalkableSurfaceHeight(s.x, s.z, seed);
  check(fell && s.grounded && Math.abs(s.y - ground) <= 0.01, 'falls and lands on the ground', `local x ${localOf(s).lx.toFixed(1)}, |y - ground| = ${(Math.abs(s.y - ground) * 1000).toFixed(1)} mm`);
}

// 6. Under the platform ---------------------------------------------------------------------------------------
console.log('6. walk under the platform');
{
  const s = newWalker(-2, -16);
  let worst = 0;
  for (let i = 0; i < 60 * 10 && localOf(s).lz < 16; i++) {
    tick(s, grid, 0, 1);
    worst = Math.max(worst, Math.abs(s.y - getWalkableSurfaceHeight(s.x, s.z, seed)));
  }
  check(localOf(s).lz >= 16 && worst <= 0.01, 'passes under on the ground', `reached local z ${localOf(s).lz.toFixed(1)}, max |y - ground| ${(worst * 1000).toFixed(1)} mm`);
}

// 7. Ceiling ------------------------------------------------------------------------------------------------------
console.log('7. jump under the low point');
{
  const s = newWalker(0, 0);
  const ceil = meshLandmarks.ceiling(s.x, s.z, s.y);
  let peakHead = -Infinity;
  tick(s, grid, 0, 0, true);
  for (let i = 0; i < 120 && !s.grounded; i++) {
    tick(s, grid, 0, 0);
    peakHead = Math.max(peakHead, s.y + HEIGHT);
  }
  const free = (JUMP * JUMP) / (2 * 22);
  const ground = getWalkableSurfaceHeight(s.x, s.z, seed);
  check(Number.isFinite(ceil) && peakHead <= ceil + 1e-6 && peakHead < ground + HEIGHT + free - 0.1 && Math.abs(s.y - ground) < 0.01,
    'head stops at the underside', `ceiling ${(ceil - ground).toFixed(2)} m above ground, head peak ${(peakHead - ground).toFixed(2)} m (free jump ${(HEIGHT + free).toFixed(2)} m), landed on ground`);
}

// 8. Ramp side wall -----------------------------------------------------------------------------------------------
console.log('8. walk into the ramp side');
{
  // Where the ramp face is ~1.3 m up, its 0.9 m body fills the 0.75..1.75 m band of a standing player
  const t = Math.tan((24 * Math.PI) / 180);
  const lx = 33.1 - (1.3 + 0.3) / t;
  const s = newWalker(lx, -6);
  for (let i = 0; i < 60 * 3; i++) tick(s, grid, 0, 1);
  const lz = localOf(s).lz;
  check(lz < -1.8 && s.y - getWalkableSurfaceHeight(s.x, s.z, seed) < 0.01, 'stopped by the ramp body', `stopped at local z ${lz.toFixed(2)} (ramp side at -1.80), still on the ground`);
}

// 9. Pillars -------------------------------------------------------------------------------------------------------
console.log('9. pillar colliders by layer');
{
  const pillar = asset.colliders.find((c) => c.name === 'pillar_0')!;
  const onTop = { ...upFinal };
  const startTop = worldAt(pillar.x + 4, pillar.z);
  Object.assign(onTop, { x: startTop.x, z: startTop.z, y: supportHeight(startTop.x, startTop.z, P.y + 8, seed) });
  for (let i = 0; i < 60 * 3; i++) tick(onTop, grid, -1, 0);
  const dTop = Math.hypot(localOf(onTop).lx - pillar.x, localOf(onTop).lz - pillar.z);
  const below = newWalker(pillar.x + 4, pillar.z);
  for (let i = 0; i < 60 * 3; i++) tick(below, grid, -1, 0);
  const passed = localOf(below).lx < pillar.x - 3;
  const r = pillar.kind === 'cylinder' ? pillar.radius : 0;
  check(dTop >= r + RADIUS - 0.02 && passed, 'blocks on top only', `on top stopped ${dTop.toFixed(2)} m from axis (r ${r.toFixed(2)} + ${RADIUS}), on the ground passed to local x ${localOf(below).lx.toFixed(1)}`);
}

// 10. Determinism -----------------------------------------------------------------------------------------------------
console.log('10. determinism');
{
  const a = walkUpAndStand();
  const b = walkUpAndStand();
  check(a.x === b.x && a.y === b.y && a.z === b.z && a.x === upFinal.x && a.y === upFinal.y, 'identical runs', `(${a.x}, ${a.y}, ${a.z})`);
}

// 11. Precision budget (every landmark in MESH_LANDMARK_CATALOG, every LOD k) --------------------------------------------
console.log('11. precision');
{
  const near = 0.6; // camera.near in main.ts (unchanged)
  const depthStep = (z: number): number => (z * z) / (near * 2 ** 24); // 24-bit depth, standard perspective
  const manifestAll = readLandmarkManifest(DEFAULT_LANDMARK_DIR);
  for (const entry of MESH_LANDMARK_CATALOG) {
    const a = manifestAll.landmarks.find((l) => l.id === entry.id);
    check(Boolean(a), `${entry.id} present in manifest`, a ? `${a.lods.length} LODs` : 'missing');
    if (!a) continue;
    const radius = Math.hypot(...a.boundsMax.map((v, i) => v - a.boundsMin[i])) / 2;
    check(entry.lodDistances.length >= a.lods.length, `${entry.id} lodDistances cover all LODs`,
      `${entry.lodDistances.length} >= ${a.lods.length}`);
    for (let k = 0; k < a.lods.length; k++) {
      const lod = a.lods[k];
      const gap = lod.minSurfaceGap ?? (k === a.lods.length - 1 ? a.minSurfaceGap : NaN);
      const meshFar = entry.lodDistances[k] + radius;
      const step = depthStep(meshFar);
      check(Number.isFinite(gap) && step < gap, `${entry.id} LOD${k} free of Z-fighting`,
        `depth step ${step.toFixed(3)} m at ${meshFar.toFixed(0)} m (lodDist ${entry.lodDistances[k]} + r ${radius.toFixed(0)} m) < minSurfaceGap ${gap.toFixed(3)} m`);
    }
  }
  const ulp = (v: number): number => {
    const f = new Float32Array([v]);
    const u = new Uint32Array(f.buffer);
    u[0] += 1;
    return f[0] - v;
  };
  const maxCoord = Math.max(Math.abs(TERRAIN_BOUNDS.minX), TERRAIN_BOUNDS.maxX, Math.abs(TERRAIN_BOUNDS.minZ), TERRAIN_BOUNDS.maxZ);
  const err = Math.max(ulp(maxCoord), ulp(1100)) / 2;
  check(err <= 0.002, 'float32 rounding', `half-ulp at |${maxCoord.toFixed(0)}| m = ${(ulp(maxCoord) / 2 * 1000).toFixed(2)} mm, at y 1100 m = ${(ulp(1100) / 2 * 1000).toFixed(3)} mm (landmark meshes are local, the camera-relative transform runs in float64 on the CPU)`);
}

// 12. Combat across layers ------------------------------------------------------------------------------------
console.log('12. combat across layers');
{
  const body = (lx: number, lz: number, onTop: boolean, id: string): CombatTarget => {
    const { x, z } = worldAt(lx, lz);
    return { id, x, z, y: supportHeight(x, z, onTop ? P.y + 8 : -Infinity, seed), height: HEIGHT, radius: 0.4, alive: true };
  };
  // a) Melee: a monster right under the platform edge cannot slash the player standing on it
  const top = body(-13.5, 0, true, 'top');
  const under = body(-13.5, 1.2, false, 'under');
  const beside = body(-12.3, 0, true, 'beside');
  const yawTo = (a: CombatTarget, b: CombatTarget): number => Math.atan2(b.x - a.x, b.z - a.z);
  const slash = { range: 2.6, arc: Math.PI * 0.75 };
  const upCut = isHit(under, yawTo(under, top), slash, top);
  const sameLayer = isHit(beside, yawTo(beside, top), slash, top);
  check(!upCut && sameLayer, 'melee respects height', `ground -> platform (gap ${verticalGap(under.y!, HEIGHT, top.y!, HEIGHT).toFixed(1)} m > ${MELEE_VERTICAL_REACH} m): ${upCut ? 'HIT' : 'blocked'}; same layer: ${sameLayer ? 'hit' : 'MISSED'}`);

  // b) From the platform edge, looking level, the aim locks on to an enemy on the ground 12 m out and 8 m down
  const enemy = body(-26, 0.5, false, 'enemy');
  const decoyBehind = body(-6, 0, false, 'decoy_under_platform'); // under the slab: no line of sight from the top
  const yaw = yawTo(top, enemy);
  const muzzle = { x: top.x + Math.sin(yaw) * 0.8, y: top.y! + 1.3, z: top.z + Math.cos(yaw) * 0.8 };
  const aim = solveAim({ ...muzzle, yaw, pitch: 0, range: 28, ...PROJECTILE_AIM }, [enemy, decoyBehind], seed);
  check(aim.target === enemy && aim.pitch < -0.4, 'locks on below', `target ${aim.target?.id ?? 'none'}, pitch ${(aim.pitch * 180 / Math.PI).toFixed(1)}°`);

  // c) The shot flies down along the aim and hits that enemy (terrain + landmark bodies block)
  const shot: ProjectileState = { x: muzzle.x, y: muzzle.y, z: muzzle.z, dirX: aim.dirX, dirY: aim.dirY, dirZ: aim.dirZ, speed: 17, traveled: 0, range: 28, radius: 0.35 };
  let res = { hit: null as CombatTarget | null, blocked: false, expired: false };
  for (let i = 0; i < 240 && !res.hit && !res.blocked && !res.expired; i++) res = stepProjectile(shot, DT, [enemy], (x, z, y) => isWorldSolid(x, y ?? 0, z, seed));
  check(res.hit === enemy, 'shot down hits', `hit ${res.hit?.id ?? 'nothing'}${res.blocked ? ' (blocked)' : ''} after ${shot.traveled.toFixed(1)} m`);

  // d) From under the platform, a target standing on top is out of sight, and a shot straight up stops in the slab
  const below = body(-2, 0, false, 'below');
  const above = body(2, 0, true, 'above');
  const ym = below.y! + 1.3;
  const aimUp = solveAim({ x: below.x, y: ym, z: below.z, yaw: yawTo(below, above), pitch: 0.4, range: 28, ...PROJECTILE_AIM }, [above], seed);
  const upShot: ProjectileState = { x: below.x, y: ym, z: below.z, dirX: 0, dirY: 1, dirZ: 0, speed: 17, traveled: 0, range: 28, radius: 0.2 };
  let upRes = { hit: null as CombatTarget | null, blocked: false, expired: false };
  for (let i = 0; i < 240 && !upRes.hit && !upRes.blocked && !upRes.expired; i++) upRes = stepProjectile(upShot, DT, [above], (x, z, y) => isWorldSolid(x, y ?? 0, z, seed));
  check(aimUp.target === null && upRes.blocked && !upRes.hit, 'platform blocks sight and shots', `lock from below: ${aimUp.target?.id ?? 'none'}; vertical shot ${upRes.blocked ? `stopped at ${(upShot.y! - below.y!).toFixed(2)} m` : 'NOT stopped'}`);

  // e) A ground area (monster "Vùng" skill) under the platform misses the player standing on top
  const ground = getWalkableSurfaceHeight(top.x, top.z, seed);
  const areaGap = verticalGap(ground, 0.5, top.y!, HEIGHT);
  check(areaGap > MELEE_VERTICAL_REACH, 'ground area misses the platform', `vertical gap ${areaGap.toFixed(2)} m`);
}

// ============================================================================================================
// Phase 7A — Moving floating island (deterministic trajectory, dynamic landmark queries, rider carry)
// ============================================================================================================

// 13. World clock & bit-exact trajectory determinism ---------------------------------------------------------
console.log('13. Phase 7A: world clock & islandPose determinism');
{
  resetWorldClock();
  setWorldTime(1234.5, 10_000);
  check(worldTime(10_000) === 1234.5 && worldTime(12_500) === 1237.0, 'worldTime running', `t(10s)=${worldTime(10_000)}, t(12.5s)=${worldTime(12_500)}`);
  freezeWorldTime(true, 12_500);
  check(isWorldTimeFrozen() && worldTime(99_999) === 1237.0, 'worldTime freeze', `frozen at ${worldTime(99_999)} s`);
  advanceWorldTime(0.5);
  check(worldTime(99_999) === 1237.5, 'worldTime advance while frozen', `advanced to ${worldTime(99_999)} s`);
  freezeWorldTime(false, 20_000);
  check(!isWorldTimeFrozen() && worldTime(21_000) === 1238.5, 'worldTime resume', `resumed to ${worldTime(21_000)} s`);
  resetWorldClock();

  // Bit-identical across two independent passes over 24 h samples
  let bitMismatch = 0;
  const sampleCount = 500;
  const passA: LandmarkPose[] = [];
  for (let i = 0; i < sampleCount; i++) passA.push(islandPose(seed, (i / (sampleCount - 1)) * 86400));
  for (let i = 0; i < sampleCount; i++) {
    const b = islandPose(seed, (i / (sampleCount - 1)) * 86400);
    const a = passA[i];
    if (a.x !== b.x || a.y !== b.y || a.z !== b.z || a.rotationY !== b.rotationY) bitMismatch++;
  }
  const otherSeed = islandPose(seed + 1, 0);
  const diffSeeds = otherSeed.x !== passA[0].x || otherSeed.z !== passA[0].z;
  check(bitMismatch === 0 && diffSeeds, 'bit-exact trajectory determinism', `${sampleCount} samples across 24 h: ${bitMismatch} bit mismatches; different seed gives distinct path`);
}

// 14. 24-hour trajectory bounds, altitude band, speed, |vy|, |ay| & C² smoothness ----------------------------
console.log('14. Phase 7A: 24-hour trajectory bounds, altitude, |vy|/|ay| & smoothness');
{
  const HOURS_24 = 86400;
  let minMargin = Infinity;
  let minClearTerrain = Infinity;
  let maxClearTerrain = -Infinity;
  let minClearSurface = Infinity;
  let maxClearSurface = -Infinity;
  let maxGroundBelow = -Infinity;
  let minSpeed = Infinity;
  let maxSpeed = -Infinity;
  let maxRotRate = 0;
  let maxAccelJump = 0;
  let peakClimbTime = 0;
  let peakClimbVy = -Infinity;
  let peakDescendTime = 0;
  let peakDescendVy = Infinity;
  let peakAyTime = 0;
  let peakAyVal = 0;
  const absVySamples: number[] = [];
  const absAySamples: number[] = [];
  const clearSurfaceSamples: number[] = [];
  let inBandSurface = 0;
  let inBandTerrain = 0;

  let prev = islandPose(seed, 0);
  let prevVx = 0;
  let prevVy = 0;
  let prevVz = 0;
  let prevAx = 0;
  let prevAy = 0;
  let prevAz = 0;

  for (let t = 0; t <= HOURS_24; t++) {
    const p = t === 0 ? prev : islandPose(seed, t);
    const mx = Math.min(p.x - TERRAIN_BOUNDS.minX, TERRAIN_BOUNDS.maxX - p.x);
    const mz = Math.min(p.z - TERRAIN_BOUNDS.minZ, TERRAIN_BOUNDS.maxZ - p.z);
    const m = Math.min(mx, mz);
    if (m < minMargin) minMargin = m;

    const gTerrain = getTerrainHeight(p.x, p.z, seed);
    const gSurface = Math.max(gTerrain, SEA_LEVEL);
    if (gTerrain > maxGroundBelow) maxGroundBelow = gTerrain;
    const cT = p.y - gTerrain;
    const cS = p.y - gSurface;
    clearSurfaceSamples.push(cS);
    if (cS >= ISLAND_ALTITUDE_MIN && cS <= ISLAND_ALTITUDE_MAX) inBandSurface++;
    if (cT >= ISLAND_ALTITUDE_MIN && cT <= ISLAND_ALTITUDE_MAX) inBandTerrain++;
    if (cT < minClearTerrain) minClearTerrain = cT;
    if (cT > maxClearTerrain) maxClearTerrain = cT;
    if (cS < minClearSurface) minClearSurface = cS;
    if (cS > maxClearSurface) maxClearSurface = cS;

    if (t >= 1) {
      const vx = p.x - prev.x;
      const vy = p.y - prev.y;
      const vz = p.z - prev.z;
      const spd = Math.hypot(vx, vz);
      if (spd < minSpeed) minSpeed = spd;
      if (spd > maxSpeed) maxSpeed = spd;
      const rotRate = Math.abs(p.rotationY - prev.rotationY);
      if (rotRate > maxRotRate) maxRotRate = rotRate;
      absVySamples.push(Math.abs(vy));
      if (vy > peakClimbVy) {
        peakClimbVy = vy;
        peakClimbTime = t;
      }
      if (vy < peakDescendVy) {
        peakDescendVy = vy;
        peakDescendTime = t;
      }
      if (t >= 2) {
        const ax = vx - prevVx;
        const ay = vy - prevVy;
        const az = vz - prevVz;
        absAySamples.push(Math.abs(ay));
        if (Math.abs(ay) > peakAyVal) {
          peakAyVal = Math.abs(ay);
          peakAyTime = t;
        }
        if (t >= 3) {
          const da = Math.hypot(ax - prevAx, ay - prevAy, az - prevAz);
          if (da > maxAccelJump) maxAccelJump = da;
        }
        prevAx = ax;
        prevAy = ay;
        prevAz = az;
      }
      prevVx = vx;
      prevVy = vy;
      prevVz = vz;
    }
    prev = p;
  }

  const percentile = (sorted: readonly number[], q: number): number =>
    sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))];
  absVySamples.sort((a, b) => a - b);
  absAySamples.sort((a, b) => a - b);
  clearSurfaceSamples.sort((a, b) => a - b);
  const vyMed = percentile(absVySamples, 0.5);
  const vyP99 = percentile(absVySamples, 0.99);
  const vyMax = absVySamples[absVySamples.length - 1];
  const ayMed = percentile(absAySamples, 0.5);
  const ayP99 = percentile(absAySamples, 0.99);
  const ayMax = absAySamples[absAySamples.length - 1];
  const clrP10 = percentile(clearSurfaceSamples, 0.1);
  const clrMed = percentile(clearSurfaceSamples, 0.5);
  const clrP90 = percentile(clearSurfaceSamples, 0.9);
  const pctInBandSurface = (inBandSurface / clearSurfaceSamples.length) * 100;
  const pctInBandTerrain = (inBandTerrain / clearSurfaceSamples.length) * 100;

  // Fine 60 Hz continuity & vertical kinematics check around both peak climb and peak descent
  const peakSlopeTime = Math.abs(peakClimbVy) >= Math.abs(peakDescendVy) ? peakClimbTime : peakDescendTime;
  let fineMaxDv = 0;
  let fineMaxDa = 0;
  let fineMaxVy = 0;
  let fineMaxAy = 0;
  for (const centerT of [peakClimbTime, peakDescendTime, peakAyTime]) {
    const tStart = Math.max(10, centerT - 15);
    let fp0 = islandPose(seed, tStart);
    let fp1 = islandPose(seed, tStart + DT);
    let fp2 = islandPose(seed, tStart + 2 * DT);
    for (let i = 3; i <= 60 * 30; i++) {
      const fp3 = islandPose(seed, tStart + i * DT);
      const v0x = (fp1.x - fp0.x) / DT, v0y = (fp1.y - fp0.y) / DT, v0z = (fp1.z - fp0.z) / DT;
      const v1x = (fp2.x - fp1.x) / DT, v1y = (fp2.y - fp1.y) / DT, v1z = (fp2.z - fp1.z) / DT;
      const v2x = (fp3.x - fp2.x) / DT, v2y = (fp3.y - fp2.y) / DT, v2z = (fp3.z - fp2.z) / DT;
      const a0x = (v1x - v0x) / DT, a0y = (v1y - v0y) / DT, a0z = (v1z - v0z) / DT;
      const a1x = (v2x - v1x) / DT, a1y = (v2y - v1y) / DT, a1z = (v2z - v1z) / DT;
      fineMaxDv = Math.max(fineMaxDv, Math.hypot(v1x - v0x, v1y - v0y, v1z - v0z));
      fineMaxDa = Math.max(fineMaxDa, Math.hypot(a1x - a0x, a1y - a0y, a1z - a0z));
      fineMaxVy = Math.max(fineMaxVy, Math.abs(v1y));
      fineMaxAy = Math.max(fineMaxAy, Math.abs(a0y));
      fp0 = fp1;
      fp1 = fp2;
      fp2 = fp3;
    }
  }

  check(
    minMargin >= ISLAND_BOUNDARY_MARGIN,
    'stays inside TERRAIN_BOUNDS with margin',
    `min distance to world edge = ${minMargin.toFixed(1)} m (required >= ${ISLAND_BOUNDARY_MARGIN} m)`,
  );
  check(
    minClearTerrain >= ISLAND_ALTITUDE_MIN && minClearSurface >= ISLAND_ALTITUDE_MIN &&
    clrMed >= 1100 && clrMed <= 1200 && pctInBandSurface >= 80 && pctInBandTerrain >= 80,
    'altitude distribution over 24 h (min >= 900 m, median 1100-1200 m, >= 80% in 900-1500 m)',
    `p10/med/p90 = ${clrP10.toFixed(1)} / ${clrMed.toFixed(1)} / ${clrP90.toFixed(1)} m, in [900,1500] m = ${pctInBandSurface.toFixed(1)}% (vs terrain ${pctInBandTerrain.toFixed(1)}%); range terrain [${minClearTerrain.toFixed(1)}, ${maxClearTerrain.toFixed(1)}] m, land/sea [${minClearSurface.toFixed(1)}, ${maxClearSurface.toFixed(1)}] m (highest peak ${maxGroundBelow.toFixed(1)} m)`,
  );
  check(
    vyMax <= ISLAND_MAX_VERTICAL_SPEED && fineMaxVy <= ISLAND_MAX_VERTICAL_SPEED &&
    ayMax <= ISLAND_MAX_VERTICAL_ACCEL && fineMaxAy <= ISLAND_MAX_VERTICAL_ACCEL,
    '24 h vertical speed |vy| <= 1.0 m/s and |ay| <= 0.02 m/s²',
    `|vy| med/p99/max = ${vyMed.toFixed(4)} / ${vyP99.toFixed(4)} / ${vyMax.toFixed(4)} m/s (60 Hz peak ${fineMaxVy.toFixed(4)}, climb +${peakClimbVy.toFixed(3)} @ t=${peakClimbTime}s, descend ${peakDescendVy.toFixed(3)} @ t=${peakDescendTime}s); |ay| med/p99/max = ${ayMed.toFixed(5)} / ${ayP99.toFixed(5)} / ${ayMax.toFixed(5)} m/s² (60 Hz peak ${fineMaxAy.toFixed(5)})`,
  );
  check(
    minSpeed >= ISLAND_SPEED_MIN && maxSpeed <= ISLAND_SPEED_MAX && maxRotRate < 0.02,
    'slow cruise speed & gentle yaw',
    `horizontal speed [${minSpeed.toFixed(2)}, ${maxSpeed.toFixed(2)}] m/s (band [${ISLAND_SPEED_MIN}, ${ISLAND_SPEED_MAX}]), max |dRot/dt| = ${(maxRotRate * 180 / Math.PI).toFixed(3)} deg/s`,
  );
  check(
    fineMaxDv < 0.05 && fineMaxDa < 0.05 && maxAccelJump < 0.05,
    'continuous velocity & acceleration (C²)',
    `60 Hz peaks: max |dv|=${fineMaxDv.toFixed(5)} m/s, max |da|=${fineMaxDa.toFixed(5)} m/s²; 24 h max 1s |da|=${maxAccelJump.toFixed(5)} m/s²`,
  );

  // Activate a moving test landmark reusing the Phase 6 platform's baked walk layer + pillar colliders
  // so every moving-platform physics test exercises the exact shared multi-layer + dynamic collider path.
  const MOVING_ID = 'phase7a_moving_island';
  const walkBin = readFileSync(resolve(DEFAULT_LANDMARK_DIR, asset.walkFile!));
  const movingAsset = { ...asset, id: MOVING_ID };
  const t0 = peakSlopeTime; // start right where the island climbs/descends steepest terrain!
  const pose0 = islandPose(seed, t0);
  const movingPlacement = { id: MOVING_ID, ...pose0, poseAt: islandPose };
  const dynGrid = new ColliderGrid([]);
  const initCols = meshLandmarks.activate(movingPlacement, movingAsset, walkBin, pose0);
  dynGrid.setDynamicGroup(MOVING_ID, initCols, meshLandmarks.boundsOf(MOVING_ID)!);

  // 15. Explicit pose queries on moving landmark (supportHeight, blocks, ceiling, worldColliders, isWorldSolid, segmentClear)
  console.log('15. Phase 7A: moving landmark query APIs (current & explicit pose)');
  {
    const tAlt = t0 + 1800; // 30 minutes later: ~10 km away and rotated
    const poseAlt = islandPose(seed, tAlt);
    const poseMap = { [MOVING_ID]: poseAlt };
    const topAlt = landmarkToWorld(poseAlt, 0, 8, 0);
    const midAlt = landmarkToWorld(poseAlt, 0, 5, 0);
    const underAlt = landmarkToWorld(poseAlt, 0, 0, 0);
    const sup = supportHeight(topAlt.x, topAlt.z, topAlt.y + 0.3, seed, poseMap);
    const solid = isWorldSolid(midAlt.x, midAlt.y, midAlt.z, seed, poseMap);
    const ceil = meshLandmarks.ceiling(underAlt.x, underAlt.z, underAlt.y, poseMap);
    const blk = meshLandmarks.blocks(midAlt.x, midAlt.z, poseAlt.y + 3.0, HEIGHT, poseMap);
    const los = segmentClear(topAlt.x, topAlt.y + 2, topAlt.z, underAlt.x, underAlt.y - 2, underAlt.z, seed, undefined, 0.5, poseMap);
    const colsNow = worldColliders(movingPlacement, movingAsset, pose0);
    const colsAlt = worldColliders(movingPlacement, movingAsset, poseAlt);
    const colDist = Math.hypot(colsAlt[0].x - colsNow[0].x, colsAlt[0].z - colsNow[0].z);
    const expectedDist = Math.hypot(poseAlt.x - pose0.x, poseAlt.z - pose0.z);
    check(
      Math.abs(sup - topAlt.y) < 0.05 && solid && Number.isFinite(ceil) && ceil > poseAlt.y + 1.5 && ceil < poseAlt.y + 4.0 &&
      blk && !los && Math.abs(colDist - expectedDist) < 20,
      'all 6 query APIs respect moving pose',
      `support=${(sup - poseAlt.y).toFixed(3)} m, solid=${solid}, ceiling=${(ceil - poseAlt.y).toFixed(2)} m, blocks=${blk}, segmentClear=${los}, collider moved ${colDist.toFixed(0)} m`,
    );
  }

  // Helper: advance moving island + carry grounded walker + apply inherited air momentum & optional local-space walk input
  const stepMoving = (
    s: WalkerState,
    tNext: number,
    dxl: number,
    dzl: number,
    jump = false,
    speed = WALK,
  ): { pose: LandmarkPose; dRot: number } => {
    meshLandmarks.updateDynamic(seed, tNext, dynGrid);
    const pose = meshLandmarks.poseOf(MOVING_ID)!;
    const dRot = carryOnMovingLandmark(s, DT);
    let moveDx = s.grounded ? 0 : (s.airVx ?? 0) * DT;
    let moveDz = s.grounded ? 0 : (s.airVz ?? 0) * DT;
    if (dxl !== 0 || dzl !== 0) {
      const c = Math.cos(pose.rotationY);
      const sn = Math.sin(pose.rotationY);
      moveDx += (dxl * c + dzl * sn) * speed * DT;
      moveDz += (-dxl * sn + dzl * c) * speed * DT;
    }
    if (moveDx !== 0 || moveDz !== 0) {
      moveHorizontal(s, moveDx, moveDz, RADIUS, HEIGHT, seed, dynGrid);
    }
    stepVertical(s, DT, seed, HEIGHT, jump ? JUMP : 0);
    return { pose, dRot };
  };

  // 16. Stand still on flying/rotating island for 60 s at 60 Hz -----------------------------------------------
  console.log('16. Phase 7A: stand still 60 s at 60 Hz on flying & rotating island');
  const runStand60s = (): { s: WalkerState; maxHeightErr: number; maxLocalDrift: number; airborne: number; travel: number; rotDeg: number; dyIsland: number } => {
    meshLandmarks.updateDynamic(seed, t0, dynGrid, true);
    const pStart = meshLandmarks.poseOf(MOVING_ID)!;
    // Stand off-centre (lx=9, lz=-4) so rotation creates large tangential motion (~20+ m arc)
    const startW = landmarkToWorld(pStart, 9, 8.2, -4);
    const surf = supportSurface(startW.x, startW.z, startW.y, seed);
    const s: WalkerState = { x: startW.x, y: surf.y, z: startW.z, vy: 0, grounded: true, ridingLandmarkId: surf.landmarkId };
    const initLocal = worldToLandmark(pStart, s.x, s.y, s.z);
    let maxHeightErr = 0;
    let maxLocalDrift = 0;
    let airborne = 0;
    let minIslandY = pStart.y;
    let maxIslandY = pStart.y;
    const steps = 60 * 60;
    for (let i = 1; i <= steps; i++) {
      const { pose } = stepMoving(s, t0 + i * DT, 0, 0);
      minIslandY = Math.min(minIslandY, pose.y);
      maxIslandY = Math.max(maxIslandY, pose.y);
      const loc = worldToLandmark(pose, s.x, s.y, s.z);
      maxHeightErr = Math.max(maxHeightErr, Math.abs(loc.y - initLocal.y));
      maxLocalDrift = Math.max(maxLocalDrift, Math.hypot(loc.x - initLocal.x, loc.z - initLocal.z));
      if (!s.grounded) airborne++;
    }
    const pEnd = meshLandmarks.poseOf(MOVING_ID)!;
    const travel = Math.hypot(pEnd.x - pStart.x, pEnd.z - pStart.z);
    const rotDeg = Math.abs(pEnd.rotationY - pStart.rotationY) * (180 / Math.PI);
    return { s, maxHeightErr, maxLocalDrift, airborne, travel, rotDeg, dyIsland: maxIslandY - minIslandY };
  };
  const standA = runStand60s();
  const standB = runStand60s();
  check(
    standA.maxHeightErr <= 0.001 && standA.maxLocalDrift <= 0.01 && standA.airborne === 0 && standA.s.ridingLandmarkId === MOVING_ID,
    'stand still 60 s on flying island',
    `island moved ${standA.travel.toFixed(1)} m, dy ${standA.dyIsland.toFixed(1)} m, rotated ${standA.rotDeg.toFixed(2)} deg; height err ${(standA.maxHeightErr * 1000).toFixed(4)} mm (<= 1 mm), local drift ${(standA.maxLocalDrift * 1000).toFixed(4)} mm (<= 10 mm), airborne ${standA.airborne}`,
  );
  check(
    standA.s.x === standB.s.x && standA.s.y === standB.s.y && standA.s.z === standB.s.z,
    '60 s riding simulation bit-exact',
    `(${standA.s.x.toFixed(3)}, ${standA.s.y.toFixed(3)}, ${standA.s.z.toFixed(3)})`,
  );

  // 17. Walk on rotating & flying island + dynamic pillar collider --------------------------------------------
  console.log('17. Phase 7A: walk on rotating island & hit moving pillar');
  {
    meshLandmarks.updateDynamic(seed, t0, dynGrid, true);
    const pStart = meshLandmarks.poseOf(MOVING_ID)!;
    const w0 = landmarkToWorld(pStart, 0, 8.2, 0);
    const surf = supportSurface(w0.x, w0.z, w0.y, seed);
    const s: WalkerState = { x: w0.x, y: surf.y, z: w0.z, vy: 0, grounded: true, ridingLandmarkId: surf.landmarkId };
    let airborne = 0;
    // Walk 2 s along +X (8.4 m), then 1 s along +Z (4.2 m) in island-local directions while island flies & rotates
    for (let i = 1; i <= 120; i++) {
      stepMoving(s, t0 + i * DT, 1, 0);
      if (!s.grounded) airborne++;
    }
    const midPose = meshLandmarks.poseOf(MOVING_ID)!;
    const midLoc = worldToLandmark(midPose, s.x, s.y, s.z);
    for (let i = 121; i <= 180; i++) {
      stepMoving(s, t0 + i * DT, 0, 1);
      if (!s.grounded) airborne++;
    }
    const endPose = meshLandmarks.poseOf(MOVING_ID)!;
    const endLoc = worldToLandmark(endPose, s.x, s.y, s.z);
    const walkedOk = Math.abs(midLoc.x - 8.4) < 0.25 && Math.abs(midLoc.z) < 0.25 &&
      Math.abs(endLoc.x - 8.4) < 0.25 && Math.abs(endLoc.z - 4.2) < 0.25 && airborne === 0;

    // Walk into pillar_0 (-8, -5) while the island is moving & rotating
    const pillar = movingAsset.colliders.find((c) => c.name === 'pillar_0')!;
    const pr = pillar.kind === 'cylinder' ? pillar.radius : 0;
    const pw0 = landmarkToWorld(endPose, pillar.x + 3.5, 8.2, pillar.z);
    const psurf = supportSurface(pw0.x, pw0.z, pw0.y, seed);
    const sp: WalkerState = { x: pw0.x, y: psurf.y, z: pw0.z, vy: 0, grounded: true, ridingLandmarkId: psurf.landmarkId };
    for (let i = 181; i <= 360; i++) stepMoving(sp, t0 + i * DT, -1, 0);
    const pFinal = meshLandmarks.poseOf(MOVING_ID)!;
    const spLoc = worldToLandmark(pFinal, sp.x, sp.y, sp.z);
    const dPillar = Math.hypot(spLoc.x - pillar.x, spLoc.z - pillar.z);
    check(
      walkedOk && dPillar >= pr + RADIUS - 0.02 && sp.grounded,
      'walks cleanly and collides with moving pillar',
      `walked local (0,0)->(${midLoc.x.toFixed(2)},${midLoc.z.toFixed(2)})->(${endLoc.x.toFixed(2)},${endLoc.z.toFixed(2)}), airborne ${airborne}; pillar dist ${dPillar.toFixed(2)} m (min ${(pr + RADIUS).toFixed(2)} m)`,
    );
  }

  // 18. Walk / dodge off moving island edge -> inherit momentum -> fall 900+ m -> land on ground --------------
  console.log('18. Phase 7A: step / dodge off moving island edge with inherited momentum');
  {
    meshLandmarks.updateDynamic(seed, t0, dynGrid, true);
    const pStart = meshLandmarks.poseOf(MOVING_ID)!;
    const pAhead = islandPose(seed, t0 + 1);
    const vLoc = worldToLandmark(pStart, pAhead.x, pStart.y, pAhead.z);
    const vLen = Math.hypot(vLoc.x, vLoc.z) || 1;
    const stepDirX = -vLoc.x / vLen;
    const stepDirZ = -vLoc.z / vLen;
    const w0 = landmarkToWorld(pStart, stepDirX * 8, 8.2, stepDirZ * 8);
    const surf = supportSurface(w0.x, w0.z, w0.y, seed);
    const s: WalkerState = { x: w0.x, y: surf.y, z: w0.z, vy: 0, grounded: true, ridingLandmarkId: surf.landmarkId };
    const startY = s.y;
    let fellAtStep = -1;
    let landedAtStep = -1;
    let inheritedSpeed = 0;
    let expectedSpeed = 0;
    // Max fall ~2100 m takes ~14 s -> budget 25 s (1500 ticks)
    for (let i = 1; i <= 60 * 25; i++) {
      const wasGrounded = s.grounded;
      stepMoving(s, t0 + i * DT, fellAtStep < 0 ? stepDirX : 0, fellAtStep < 0 ? stepDirZ : 0);
      if (wasGrounded && !s.grounded && fellAtStep < 0) {
        fellAtStep = i;
        inheritedSpeed = Math.hypot(s.airVx ?? 0, s.airVz ?? 0);
        expectedSpeed = Math.hypot(s.platformVx ?? 0, s.platformVz ?? 0);
      }
      if (fellAtStep >= 0 && s.grounded) {
        landedAtStep = i;
        break;
      }
    }
    const ground = getWalkableSurfaceHeight(s.x, s.z, seed);
    const drop = startY - s.y;
    check(
      fellAtStep > 0 && landedAtStep > fellAtStep && s.grounded && s.ridingLandmarkId === null &&
      Math.abs(s.y - ground) <= 0.01 && drop >= ISLAND_ALTITUDE_MIN - 20 &&
      inheritedSpeed >= ISLAND_SPEED_MIN - 0.5 && Math.abs(inheritedSpeed - expectedSpeed) < 1e-6 &&
      (s.airVx ?? 0) === 0 && (s.airVz ?? 0) === 0,
      'step off edge inherits island velocity and lands cleanly on ground',
      `stepped off at ${(fellAtStep * DT).toFixed(2)} s with v=${inheritedSpeed.toFixed(2)} m/s, landed at ${(landedAtStep * DT).toFixed(2)} s, fell ${drop.toFixed(1)} m, |y - ground| = ${(Math.abs(s.y - ground) * 1000).toFixed(2)} mm`,
    );

    // Dodge roll (11 m/s) off the -X cliff edge (rim at lx ~ -15 m) also inherits island momentum on departure
    meshLandmarks.updateDynamic(seed, t0, dynGrid, true);
    const pD = meshLandmarks.poseOf(MOVING_ID)!;
    const dw0 = landmarkToWorld(pD, -13, 8.2, 0);
    const dSurf = supportSurface(dw0.x, dw0.z, dw0.y, seed);
    const sd: WalkerState = { x: dw0.x, y: dSurf.y, z: dw0.z, vy: 0, grounded: true, ridingLandmarkId: dSurf.landmarkId };
    let dodgeOff = -1;
    let dodgeAirSpd = 0;
    let dodgeExpectedSpd = 0;
    for (let i = 1; i <= 60; i++) {
      const wasG = sd.grounded;
      stepMoving(sd, t0 + i * DT, i <= 21 ? -1 : 0, 0, false, 11.0);
      if (wasG && !sd.grounded && dodgeOff < 0) {
        dodgeOff = i;
        dodgeAirSpd = Math.hypot(sd.airVx ?? 0, sd.airVz ?? 0);
        dodgeExpectedSpd = Math.hypot(sd.platformVx ?? 0, sd.platformVz ?? 0);
        break;
      }
    }
    check(
      dodgeOff > 0 && dodgeAirSpd >= ISLAND_SPEED_MIN - 0.5 && Math.abs(dodgeAirSpd - dodgeExpectedSpd) < 1e-6,
      'dodge off edge inherits island velocity',
      `dodged off at ${(dodgeOff * DT).toFixed(2)} s, inherited horizontal speed ${dodgeAirSpd.toFixed(2)} m/s`,
    );
  }

  // 19. Ground actor at the exact same (x, z) under flying island is unaffected -------------------------------
  console.log('19. Phase 7A: actor on ground under flying island is unaffected');
  {
    meshLandmarks.updateDynamic(seed, t0, dynGrid, true);
    const pStart = meshLandmarks.poseOf(MOVING_ID)!;
    const gx = pStart.x;
    const gz = pStart.z;
    const gy = getWalkableSurfaceHeight(gx, gz, seed);
    const gSurf = supportSurface(gx, gz, gy, seed);
    const gWalker: WalkerState = { x: gx, y: gSurf.y, z: gz, vy: 0, grounded: true, ridingLandmarkId: gSurf.landmarkId };
    let maxHorizDrift = 0;
    let maxHeightErr = 0;
    let everRode = false;
    for (let i = 1; i <= 60 * 10; i++) {
      stepMoving(gWalker, t0 + i * DT, 0, 0);
      maxHorizDrift = Math.max(maxHorizDrift, Math.hypot(gWalker.x - gx, gWalker.z - gz));
      maxHeightErr = Math.max(maxHeightErr, Math.abs(gWalker.y - getWalkableSurfaceHeight(gWalker.x, gWalker.z, seed)));
      if (gWalker.ridingLandmarkId !== null) everRode = true;
    }
    // Also check ground actor walking directly underneath moving pillar/body isn't blocked
    const pillar = movingAsset.colliders.find((c) => c.name === 'pillar_0')!;
    const pNow = meshLandmarks.poseOf(MOVING_ID)!;
    const underPillar = landmarkToWorld(pNow, pillar.x + 3, 0, pillar.z);
    const upY = getWalkableSurfaceHeight(underPillar.x, underPillar.z, seed);
    const walkUnder: WalkerState = { x: underPillar.x, y: upY, z: underPillar.z, vy: 0, grounded: true, ridingLandmarkId: null };
    const startUnderX = walkUnder.x;
    for (let i = 601; i <= 660; i++) stepMoving(walkUnder, t0 + i * DT, -1, 0);
    const movedUnder = Math.hypot(walkUnder.x - startUnderX, walkUnder.z - underPillar.z);
    check(
      maxHorizDrift === 0 && maxHeightErr === 0 && !everRode && movedUnder > 3.5,
      'ground actor completely unaffected',
      `standing under island 10 s: horiz drift ${maxHorizDrift} m, height err ${maxHeightErr} m, riding=${everRode}; walked under pillar ${movedUnder.toFixed(2)} m`,
    );
  }

  // 20. Jump in place on flying & rotating island at peak climb and peak descent (<= 5 cm local error) --------
  console.log('20. Phase 7A: jump in place at peak climb & peak descent (momentum inheritance)');
  const testJumpInPlace = (label: string, tStart: number): void => {
    meshLandmarks.updateDynamic(seed, tStart, dynGrid, true);
    const pInit = meshLandmarks.poseOf(MOVING_ID)!;
    // Stand off-centre (lx=9, lz=-4) so both island translation and rotation tangent velocity are significant
    const w0 = landmarkToWorld(pInit, 9, 8.2, -4);
    const surf = supportSurface(w0.x, w0.z, w0.y, seed);
    const s: WalkerState = { x: w0.x, y: surf.y, z: w0.z, vy: 0, grounded: true, ridingLandmarkId: surf.landmarkId };
    // Prime one tick of riding so platform velocity is measured, then jump on tick 2
    stepMoving(s, tStart + DT, 0, 0, false);
    const takeoffPose = meshLandmarks.poseOf(MOVING_ID)!;
    const takeoffLoc = worldToLandmark(takeoffPose, s.x, s.y, s.z);
    let airFrames = 0;
    let maxPeakAbove = 0;
    let stuckFrames = 0;
    let landedStep = -1;
    stepMoving(s, tStart + 2 * DT, 0, 0, true);
    for (let i = 3; i <= 180; i++) {
      const { pose } = stepMoving(s, tStart + i * DT, 0, 0, false);
      const loc = worldToLandmark(pose, s.x, s.y, s.z);
      maxPeakAbove = Math.max(maxPeakAbove, loc.y - takeoffLoc.y);
      if (isWorldSolid(s.x, s.y + 0.5, s.z, seed) || meshLandmarks.blocks(s.x, s.z, s.y, HEIGHT)) stuckFrames++;
      if (!s.grounded) {
        airFrames++;
      } else {
        landedStep = i;
        break;
      }
    }
    const landPose = meshLandmarks.poseOf(MOVING_ID)!;
    const landLoc = worldToLandmark(landPose, s.x, s.y, s.z);
    const localErr = Math.hypot(landLoc.x - takeoffLoc.x, landLoc.z - takeoffLoc.z);
    const dyIsland = landPose.y - takeoffPose.y;
    const dHorizIsland = Math.hypot(landPose.x - takeoffPose.x, landPose.z - takeoffPose.z);
    check(
      landedStep > 0 && airFrames >= 30 && stuckFrames === 0 && s.ridingLandmarkId === MOVING_ID && localErr <= 0.05,
      `jump in place (${label})`,
      `air ${airFrames} frames, peak +${maxPeakAbove.toFixed(2)} m, island moved ${dHorizIsland.toFixed(2)} m (dy ${dyIsland >= 0 ? '+' : ''}${dyIsland.toFixed(3)} m), landing local err ${(localErr * 100).toFixed(3)} cm (<= 5 cm), stuck ${stuckFrames}`,
    );
  };
  testJumpInPlace('peak climb', peakClimbTime);
  testJumpInPlace('peak descent', peakDescendTime);

  // 21. 20 consecutive jumps on flying, rotating & climbing/descending island ---------------------------------
  console.log('21. Phase 7A: 20 consecutive jumps on flying & rotating island');
  {
    const test20Hops = (label: string, tStart: number): void => {
      meshLandmarks.updateDynamic(seed, tStart, dynGrid, true);
      const pInit = meshLandmarks.poseOf(MOVING_ID)!;
      const w0 = landmarkToWorld(pInit, 6, 8.2, -3);
      const surf = supportSurface(w0.x, w0.z, w0.y, seed);
      const s: WalkerState = { x: w0.x, y: surf.y, z: w0.z, vy: 0, grounded: true, ridingLandmarkId: surf.landmarkId };
      stepMoving(s, tStart + DT, 0, 0, false);
      const startLoc = worldToLandmark(meshLandmarks.poseOf(MOVING_ID)!, s.x, s.y, s.z);

      let jumpsStarted = 0;
      let landings = 0;
      let stuckFrames = 0;
      let fellOff = false;
      let prevGrounded = true;
      let tickIdx = 1;
      // 20 jumps * ~0.68 s ~= 13.6 s -> budget 20 s (1200 ticks)
      while (landings < 20 && tickIdx < 1400) {
        tickIdx++;
        const wantJump = s.grounded && jumpsStarted < 20;
        if (wantJump) jumpsStarted++;
        const { pose } = stepMoving(s, tStart + tickIdx * DT, 0, 0, wantJump);
        const loc = worldToLandmark(pose, s.x, s.y, s.z);
        if (loc.y < startLoc.y - 0.5) fellOff = true;
        if (isWorldSolid(s.x, s.y + 0.5, s.z, seed) || meshLandmarks.blocks(s.x, s.z, s.y, HEIGHT)) stuckFrames++;
        if (!prevGrounded && s.grounded) {
          if (s.ridingLandmarkId === MOVING_ID) landings++;
          else fellOff = true;
        }
        prevGrounded = s.grounded;
      }
      const endPose = meshLandmarks.poseOf(MOVING_ID)!;
      const endLoc = worldToLandmark(endPose, s.x, s.y, s.z);
      const totalDrift = Math.hypot(endLoc.x - startLoc.x, endLoc.z - startLoc.z);
      const islandTravel = Math.hypot(endPose.x - pInit.x, endPose.z - pInit.z);
      check(
        jumpsStarted === 20 && landings === 20 && !fellOff && stuckFrames === 0 && s.ridingLandmarkId === MOVING_ID,
        `20 consecutive jumps (${label})`,
        `${landings}/20 landed on island, island moved ${islandTravel.toFixed(1)} m, stuck ${stuckFrames}, fellOff ${fellOff}, cumulative local drift ${(totalDrift * 100).toFixed(2)} cm`,
      );
    };
    test20Hops('peak climb', peakClimbTime);
    test20Hops('peak descent', peakDescendTime);
  }

  meshLandmarks.deactivate(MOVING_ID);
  dynGrid.removeDynamicGroup(MOVING_ID);
  resetWorldClock();
}

// 22. Phase 7 fix: walk-grid eye-of-the-storm cloud clearance, 360-deg camera sweep & GLB quantized bounds -----
console.log('22. Phase 7 fix: walk-grid eye-of-the-storm clearance, 360-deg camera sweep & GLB bounds');
{
  const manifest = readLandmarkManifest(DEFAULT_LANDMARK_DIR);
  // 22a. Verify every GLB quantized normalized SHORT POSITION accessor writes raw integer min/max (glTF 2.0 §3.7.2.1)
  let badBounds = 0;
  let checkedAccessors = 0;
  for (const lm of manifest.landmarks) {
    for (const lod of lm.lods) {
      const buf = readFileSync(resolve('public/assets/landmarks', lod.file));
      const jlen = buf.readUInt32LE(12);
      const json = JSON.parse(buf.subarray(20, 20 + jlen).toString('utf8')) as {
        meshes?: Array<{ primitives: Array<{ attributes: { POSITION?: number } }> }>;
        accessors?: Array<{ componentType: number; normalized?: boolean; min?: number[]; max?: number[] }>;
      };
      for (const m of json.meshes ?? []) {
        for (const prim of m.primitives) {
          const idx = prim.attributes.POSITION;
          if (idx === undefined) continue;
          const acc = json.accessors?.[idx];
          if (!acc || acc.componentType !== 5122 || !acc.normalized) continue;
          checkedAccessors++;
          const span = Math.max(
            ...(acc.max ?? [0]).map((v, k) => Math.abs(v - (acc.min?.[k] ?? 0))),
          );
          if (span < 100) badBounds++;
        }
      }
    }
  }
  check(
    checkedAccessors > 0 && badBounds === 0,
    'GLB quantized POSITION accessor min/max (no 0.05 mm frustum-culling bug)',
    `${checkedAccessors} normalized SHORT accessors checked, ${badBounds} under-scaled`,
  );

  // 22b. Sample ENTIRE nghich_thien_citadel walk grid for eye-level cloud clearance (>= 60 m wall margin, 0% cloud inside 150 m)
  const citAsset = manifest.landmarks.find((l) => l.id === FLOATING_ISLAND_ID);
  if (citAsset && citAsset.walkFile) {
    const walkBuf = readFileSync(resolve(DEFAULT_LANDMARK_DIR, citAsset.walkFile));
    let walkCells = 0;
    let maxWalkR = 0;
    let minWalkY = Infinity;
    let maxWalkY = -Infinity;
    let farthest = { lx: 0, ly: 0, lz: 0 };
    let maxEyeCloudCoverage = 0;
    for (const layer of citAsset.layers) {
      const n = layer.cols * layer.rows;
      const walkTop = new Uint16Array(walkBuf.buffer, walkBuf.byteOffset + layer.byteOffset, n);
      for (let r = 0; r < layer.rows; r++) {
        for (let c = 0; c < layer.cols; c++) {
          const q = walkTop[r * layer.cols + c];
          if (q === EMPTY_Q) continue;
          walkCells++;
          const lx = layer.originX + c * layer.cell;
          const lz = layer.originZ + r * layer.cell;
          const ly = layer.yMin + q * layer.yStep;
          const rad = Math.hypot(lx, lz);
          if (rad > maxWalkR) {
            maxWalkR = rad;
            farthest = { lx, ly, lz };
          }
          if (ly < minWalkY) minWalkY = ly;
          if (ly > maxWalkY) maxWalkY = ly;
          // Eye level = ly + 1.6 m; check sanctuary cavity clearance (density strictly 0 inside R < MANA_CLOUD_EYE_CLEAR_RADIUS)
          const eyeY = ly + 1.6;
          if (rad >= MANA_CLOUD_EYE_CLEAR_RADIUS || eyeY <= MANA_CLOUD_EYE_FLOOR_Y) {
            maxEyeCloudCoverage = 1.0;
          }
        }
      }
    }
    const wallMargin = MANA_CLOUD_EYE_CLEAR_RADIUS - maxWalkR;
    const floorMargin = minWalkY - MANA_CLOUD_EYE_FLOOR_Y;
    check(
      walkCells > 10000 && wallMargin >= 150 && floorMargin >= 60 && maxEyeCloudCoverage < 0.1,
      'full walk-grid Eye-of-the-Storm clearance & 150 m sight margin',
      `${walkCells} cells, maxR=${maxWalkR.toFixed(1)} m, wallMargin=${wallMargin.toFixed(1)} m (>= 150 m & >= 60 m), floorMargin=${floorMargin.toFixed(1)} m, maxEyeCloud=${(maxEyeCloudCoverage * 100).toFixed(1)}%`,
    );

    // 22c. Headless 360-deg camera sweep across 5 key walkable spots x 36 yaw x 3 pitch x 3 zoom (1,620 poses)
    const sweepSpots = [
      { lx: 0, ly: 0, lz: 285 },
      { lx: 0, ly: 0, lz: 235 },
      { lx: 0, ly: 0, lz: 190 },
      { lx: 0, ly: 46, lz: 42 },
      farthest,
    ];
    let maxDEntry = 0;
    let concealed = 0;
    let totalPoses = 0;
    for (const sp of sweepSpots) {
      for (const dist of [3.0, 6.5, 14.0]) {
        for (const pitch of [-0.12, 0.28, 0.95]) {
          for (let deg = 0; deg < 360; deg += 10) {
            totalPoses++;
            const yaw = (deg * Math.PI) / 180;
            const cp = Math.cos(pitch);
            const cx = sp.lx + Math.sin(yaw) * cp * dist;
            const cy = sp.ly + 1.55 + Math.sin(pitch) * dist;
            const cz = sp.lz + Math.cos(yaw) * cp * dist;
            const nH = Math.hypot(cx, cz) / MANA_CLOUD_ENTRY_RADIUS_H;
            const nV = cy < -120 ? (-120 - cy) / 245 : cy > 360 ? (cy - 360) / 185 : 0;
            const dE = Math.hypot(nH, nV);
            if (dE > maxDEntry) maxDEntry = dE;
            if (dE >= 0.72) concealed++;
          }
        }
      }
    }
    check(
      concealed === 0 && maxDEntry < 0.72,
      'headless 360-deg play-camera sweep (5 spots x 36 yaw x 3 pitch x 3 zoom)',
      `${totalPoses} poses, maxDEntry=${maxDEntry.toFixed(3)} (< 0.72 -> eyeOpen=1.0, revealed=true, wallClose=0.0), concealed=${concealed}`,
    );
  }
}

if (failures) {
  console.error(`qaMultiLayer: ${failures} check(s) FAILED`);
  process.exit(1);
}
console.log('qaMultiLayer: all checks passed');
