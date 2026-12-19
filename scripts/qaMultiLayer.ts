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
import { PHASE6_TEST_PLATFORM } from '../src/shared/meshLandmarkCatalog.ts';
import { landmarkToWorld, meshLandmarks } from '../src/shared/meshLandmarks.ts';
import { getTerrainHeight, getWalkableSurfaceHeight } from '../src/shared/terrainMath.ts';
import { moveHorizontal, stepVertical, supportHeight, type WalkerState } from '../src/shared/walkPhysics.ts';
import { TERRAIN_BOUNDS } from '../src/shared/worldGrid.ts';
import { readGlb, type MeshPart } from './lib/glb.ts';
import { isHit, verticalGap, MELEE_VERTICAL_REACH, type CombatTarget } from '../src/shared/combat.ts';
import { PROJECTILE_AIM, solveAim } from '../src/shared/aiming.ts';
import { stepProjectile, type ProjectileState } from '../src/shared/spells.ts';
import { isWorldSolid } from '../src/shared/walkPhysics.ts';
import { loadMeshLandmarksNode, readLandmarkManifest } from './meshLandmarkNodeLoader.ts';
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

// 11. Precision budget ---------------------------------------------------------------------------------------------------
console.log('11. precision');
{
  const near = 0.6; // camera.near in main.ts
  const depthStep = (z: number): number => (z * z) / (near * 2 ** 24); // 24-bit depth, standard perspective
  const lodMax = P.lodDistances[P.lodDistances.length - 1];
  const radius = Math.hypot(...asset.boundsMax.map((v, i) => v - asset.boundsMin[i])) / 2;
  const meshFar = lodMax + radius;
  check(depthStep(meshFar) < asset.minSurfaceGap, 'mesh LODs free of Z-fighting',
    `depth step ${depthStep(meshFar).toFixed(3)} m at ${meshFar.toFixed(0)} m (last mesh LOD) < min surface gap ${asset.minSurfaceGap} m; beyond it a one-quad imposter (depth step at 6.5 km would be ${depthStep(6500).toFixed(2)} m)`);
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

if (failures) {
  console.error(`qaMultiLayer: ${failures} check(s) FAILED`);
  process.exit(1);
}
console.log('qaMultiLayer: all checks passed');
