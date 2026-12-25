/**
 * Reads the exported files back and checks them against the game (`npm run qa:export`, after an export):
 * heights and regions sample by sample, the position of every site, box colliders corner by corner, and the models.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { loadBakedTerrainNode } from '../../../../packages/shared/scripts/terrainNodeLoader.ts';
import { generateCityLayout } from '../../../../packages/shared/src/cityGenerator.ts';
import { buildCollisionData } from '../../../../packages/shared/src/collision.ts';
import { DEFAULT_SEED } from '../../../../packages/shared/src/constants.ts';
import { REGION_LIST } from '../../../../packages/shared/src/regions.ts';
import { getTerrainHeight } from '../../../../packages/shared/src/terrainMath.ts';
import { TERRAIN_BOUNDS } from '../../../../packages/shared/src/worldGrid.ts';
import { buildWorldColliders } from '../../../../packages/shared/src/worldQueries.ts';
import { WORLD_SITES } from '../../../../packages/shared/src/worldSites.ts';
import { getRegionAt } from '../../../../packages/shared/src/worldTerrain.ts';
import { decodePng } from './png.ts';
import { HEIGHT_MAX, HEIGHT_MIN, unquantize, type Engine } from './frames.ts';

const seed = DEFAULT_SEED;
const { minX, maxX, minZ } = TERRAIN_BOUNDS;
let failures = 0;
const check = (ok: boolean, what: string): void => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`);
  if (!ok) failures++;
};
/** Deterministic points spread over the map. */
const spread = (i: number, n: number): number => Math.floor(((i * 0.7548776662) % 1) * n);
const spread2 = (i: number, n: number): number => Math.floor(((i * 0.569840291) % 1) * n);

loadBakedTerrainNode();
const gameColliders = [...buildCollisionData(generateCityLayout(seed), seed).colliders, ...buildWorldColliders(seed)];

/** An engine's own arithmetic, written out independently of `frames.ts`: engine coordinates back to game metres. */
const back: Record<Engine, (p: number[]) => [number, number, number]> = {
  unreal: ([x, y, z]) => [x / 100, z / 100, y / 100],
  unity: ([x, y, z]) => [x, y, -z],
};
/** Where the engine puts a point `(a, b)` metres along an object's own horizontal axes (UE X/Y, Unity X/Z). */
const turned: Record<Engine, (yaw: number, a: number, b: number) => [number, number]> = {
  // UE: positive yaw turns +X towards +Y
  unreal: (yaw, a, b) => [a * Math.cos(yaw) - b * Math.sin(yaw), a * Math.sin(yaw) + b * Math.cos(yaw)],
  // Unity: positive yaw turns +Z towards +X
  unity: (yaw, a, b) => [a * Math.cos(yaw) + b * Math.sin(yaw), -a * Math.sin(yaw) + b * Math.cos(yaw)],
};

for (const engine of ['unreal', 'unity'] as const) {
  const dir = resolve('export', engine);
  if (!existsSync(join(dir, 'world.json'))) {
    console.log(`SKIP  ${engine}: run npm run export:${engine} first`);
    continue;
  }
  console.log(`-- ${engine}`);
  const world = JSON.parse(readFileSync(join(dir, 'world.json'), 'utf8'));
  const t = world.terrain;
  const size: number = t.samples;

  // heights and regions as the engine will read them
  let heightAt: (i: number, j: number) => number;
  let regionAt: (i: number, j: number) => { index: number; total: number };
  if (engine === 'unreal') {
    const png = decodePng(readFileSync(join(dir, t.heightmap)));
    check(png.width === size && png.height === size && png.bits === 16, `heightmap ${size} x ${size}, 16 bits`);
    check((size - 1) % 254 === 0, 'landscape size fits 2 x 2 sections of 127 quads');
    const [, , locZ] = t.landscapeLocation;
    heightAt = (i, j) => (((png.data.readUInt16BE((j * size + i) * 2) - 32768) / 128) * t.landscapeScale[2] + locZ) / 100;
    const maps = readdirSync(join(dir, 'weights')).map((f) => ({ index: world.regions.find((r: { layer: string }) => f.startsWith(`${r.layer}_`)).index as number, data: decodePng(readFileSync(join(dir, 'weights', f))).data }));
    regionAt = (i, j) => {
      let best = -1;
      let index = -1;
      let total = 0;
      for (const m of maps) {
        const w = m.data[j * size + i];
        total += w;
        if (w > best) [best, index] = [w, m.index];
      }
      return { index, total };
    };
  } else {
    const n = t.tileResolution - 1;
    const load = (kind: string): Buffer[] => Array.from({ length: t.tiles ** 2 }, (_, k) => readFileSync(join(dir, 'tiles', `${kind}_${k % t.tiles}_${Math.floor(k / t.tiles)}.raw`)));
    const heights = load('height');
    const regions = load('regions');
    const locate = (i: number, j: number): [number, number, number] => {
      const north = size - 1 - j;
      const tx = Math.min(t.tiles - 1, Math.floor(i / n));
      const tz = Math.min(t.tiles - 1, Math.floor(north / n));
      return [tz * t.tiles + tx, i - tx * n, north - tz * n];
    };
    heightAt = (i, j) => {
      const [k, c, r] = locate(i, j);
      return t.origin[1] + (heights[k].readUInt16LE((r * (n + 1) + c) * 2) / 65535) * t.terrainHeight;
    };
    regionAt = (i, j) => {
      const [k, c, r] = locate(i, j);
      const o = (Math.min(n - 1, r) * n + Math.min(n - 1, c)) * 6;
      const b = regions[k];
      return { index: b[o], total: b[o + 3] + b[o + 4] + b[o + 5] };
    };
    let seams = 0;
    for (let k = 0; k < heights.length; k++) {
      for (let q = 0; q <= n; q++) {
        if (k % t.tiles < t.tiles - 1 && heights[k].readUInt16LE((q * (n + 1) + n) * 2) !== heights[k + 1].readUInt16LE(q * (n + 1) * 2)) seams++;
        if (k + t.tiles < heights.length && heights[k].readUInt16LE((n * (n + 1) + q) * 2) !== heights[k + t.tiles].readUInt16LE(q * 2)) seams++;
      }
    }
    check(seams === 0, `edges of neighbouring tiles agree (${seams} differ)`);
  }

  const step = (maxX - minX) / (size - 1);
  const N = 60000;
  let worst = 0;
  let sums = 0;
  let agree = 0;
  let land = 0;
  for (let k = 1; k <= N; k++) {
    const i = spread(k, size - 1);
    const j = spread2(k, size - 1) + 1;
    const x = minX + i * step;
    const z = minZ + j * step;
    const h = getTerrainHeight(x, z, seed);
    worst = Math.max(worst, Math.abs(heightAt(i, j) - h));
    const r = regionAt(i, j);
    if (r.total !== 255) sums++;
    const id = h > 0 ? getRegionAt(x, z, seed) : null;
    if (id) {
      land++;
      if (REGION_LIST[r.index].id === id) agree++;
    }
  }
  const quantum = (HEIGHT_MAX - HEIGHT_MIN) / 65535;
  check(worst <= quantum, `${N} heights match the game, worst ${(worst * 100).toFixed(2)} cm`);
  check(sums === 0, `region weights add up to 255 (${sums} do not)`);
  check(agree / land > 0.99, `strongest region is the game's region on ${((agree / land) * 100).toFixed(2)} % of the land`);
  check(unquantize(0) === HEIGHT_MIN && unquantize(65535) === HEIGHT_MAX, 'height range');

  // sites stand where the game has them, on the exported ground
  let far = 0;
  let floating = 0;
  for (const s of world.sites as { id: string; position: number[] }[]) {
    const g = WORLD_SITES.find((w) => w.id === s.id)!;
    const [x, y, z] = back[engine](s.position);
    if (Math.hypot(x - g.x, z - g.z) > 0.02) far++;
    // beside a cliff the nearest sample may be far off: the site has to lie between the samples around it
    const ci = Math.floor((x - minX) / step);
    const cj = Math.floor((z - minZ) / step);
    const around = [-1, 0, 1, 2].flatMap((q) => [-1, 0, 1, 2].map((p) => heightAt(ci + p, cj + q)));
    if (y < Math.min(...around) - 0.5 || y > Math.max(...around) + 0.5) {
      floating++;
      console.log(`      ${s.id}: ${y.toFixed(1)} m, ground around it ${Math.min(...around).toFixed(1)}..${Math.max(...around).toFixed(1)} m`);
    }
  }
  check(world.sites.length === WORLD_SITES.length && far === 0, `${world.sites.length} sites in place`);
  check(floating === 0, `sites stand on the exported ground (${floating} do not)`);

  // colliders: corners of every box, by the engine's rotation and by the game's (ColliderGrid's sense)
  let off = 0;
  (world.colliders as { shape: string; center: number[]; halfExtents: number[]; yaw: number }[]).forEach((c, k) => {
    const g = gameColliders[k];
    const [x, , z] = back[engine](c.center);
    if (Math.hypot(x - g.x, z - g.z) > 0.02) off++;
    if (g.kind !== 'box') return;
    const u = engine === 'unreal' ? 0.01 : 1;
    const [a, b] = turned[engine]((c.yaw * Math.PI) / 180, c.halfExtents[0] * u, c.halfExtents[engine === 'unreal' ? 1 : 2] * u * (engine === 'unity' ? -1 : 1));
    const ex = x + a;
    const ez = z + (engine === 'unity' ? -b : b);
    const cos = Math.cos(g.rotationY);
    const sin = Math.sin(g.rotationY);
    if (Math.hypot(ex - (g.x + g.halfW * cos - g.halfD * sin), ez - (g.z + g.halfW * sin + g.halfD * cos)) > 0.03) off++;
  });
  check(world.colliders.length === gameColliders.length && off === 0, `${world.colliders.length} colliders in place and turned right (${off} off)`);

  // models: valid GLB, one node without a transform, finite positions
  let bad = 0;
  let triangles = 0;
  for (const s of world.structures as { model: string; triangles: number }[]) {
    const b = readFileSync(join(dir, s.model));
    const len = b.readUInt32LE(12);
    const g = JSON.parse(b.toString('utf8', 20, 20 + len));
    const verts = g.meshes[0].primitives.reduce((n: number, p: { attributes: { POSITION: number } }) => n + g.accessors[p.attributes.POSITION].count, 0);
    const finite = g.accessors.every((a: { min?: number[]; max?: number[] }) => [...(a.min ?? []), ...(a.max ?? [])].every(Number.isFinite));
    if (b.readUInt32LE(8) !== b.length || g.nodes.length !== 1 || 'matrix' in g.nodes[0] || !finite || verts / 3 !== s.triangles) bad++;
    triangles += s.triangles;
  }
  check(bad === 0, `${world.structures.length} structure models readable, ${Math.round(triangles / 1000)}k triangles`);
  check((world.models as string[]).every((m) => existsSync(join(dir, m))), `${world.models.length} creature, character and landmark models present`);
}
console.log(failures ? `${failures} failed` : 'All passed');
process.exit(failures ? 1 : 0);
