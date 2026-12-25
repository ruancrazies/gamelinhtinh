/**
 * Exports the world for UE5 or Unity into `export/<engine>/` (Phase 10, see docs/PHASE10_EXPORT.md):
 *   npm run export:unreal [-- --size 8129|4065|2033]     one 16-bit landscape heightmap + a weight map per region
 *   npm run export:unity  [-- --tile 513|257]            12 x 12 terrain tiles + region weights + an editor importer
 * Both get world.json (sites, towns, roads, rivers, spawns, colliders, light, ground materials) in the engine's own
 * axes and units, and the models as GLB.
 */
import { copyFileSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Worker } from 'node:worker_threads';
import * as THREE from 'three';
import { loadBakedTerrainNode } from '../../../../packages/shared/scripts/terrainNodeLoader.ts';
import { buildSpawnsData, generateCityLayout } from '../../../../packages/shared/src/cityGenerator.ts';
import { buildCollisionData } from '../../../../packages/shared/src/collision.ts';
import { DEFAULT_SEED } from '../../../../packages/shared/src/constants.ts';
import { REGIONS, REGION_LIST } from '../../../../packages/shared/src/regions.ts';
import { STRUCTURE_SITES, compiledStructure } from '../../../../packages/shared/src/structurePlans.ts';
import { getTerrainHeight, getWalkableSurfaceHeight } from '../../../../packages/shared/src/terrainMath.ts';
import type { ColliderPrimitive } from '../../../../packages/shared/src/types.ts';
import { AIR_DOME, BREATH_PEARLS, BUBBLE_VENTS, OCEAN_CURRENTS, SEA_PALACE } from '../../../../packages/shared/src/undersea.ts';
import { TERRAIN_BOUNDS } from '../../../../packages/shared/src/worldGrid.ts';
import { buildWorldColliders, findRegionSpawn } from '../../../../packages/shared/src/worldQueries.ts';
import { getActiveRiverField } from '../../../../packages/shared/src/worldRivers.ts';
import { WORLD_ROADS, WORLD_ROAD_CROSSINGS, roadWidth } from '../../../../packages/shared/src/worldRoads.ts';
import { WORLD_SITES } from '../../../../packages/shared/src/worldSites.ts';
import { SEA_LEVEL } from '../../../../packages/shared/src/worldTerrain.ts';
import { TOWNS, townBuildings, townWalls } from '../../../../packages/shared/src/worldTowns.ts';
import { HUB_FOUNTAIN_LAKE_LEVEL } from '../../../../packages/shared/src/worldWater.ts';
import { DEFAULT_TILE_METERS, REGION_TABLE_20, SHARED_MATERIAL_CALIBRATIONS, SURFACE_REGION_IDS } from '../../src/render/PbrTerrainMaterials.ts';
import { PRESETS } from '../../src/render/SkyAtmosphere.ts';
import { buildStructure, createStructureMaterials } from '../../src/world/structures/index.ts';
import { FRAMES, HEIGHT_MAX, HEIGHT_MIN, UE_LOCATION_Z, UE_SCALE_Z, unpackWeights, unquantize, type Engine, type Frame } from './frames.ts';
import { writeEngineGlb, type EnginePart } from './glb.ts';
import { encodePng } from './png.ts';

const engine = process.argv[2] as Engine;
const f: Frame | undefined = FRAMES[engine];
if (!f) throw new Error('usage: exportEngine.ts unreal|unity');
const option = (name: string, allowed: readonly number[]): number => {
  const i = process.argv.indexOf(`--${name}`);
  const v = i < 0 ? allowed[0] : Number(process.argv[i + 1]);
  if (!allowed.includes(v)) throw new Error(`--${name} must be one of ${allowed.join(', ')}`);
  return v;
};
const TILES = 12;
const tile = engine === 'unity' ? option('tile', [513, 257]) : 0;
/** Samples along one side of the world. UE5 sizes: 8, 16 or 32 components of 2 x 127 quads. */
const size = engine === 'unity' ? (tile - 1) * TILES + 1 : option('size', [8129, 4065, 2033]);
const seed = DEFAULT_SEED;
const { minX, maxX, minZ, maxZ } = TERRAIN_BOUNDS;
const span = maxX - minX;
const step = span / (size - 1);
const out = resolve('export', engine);
const t0 = performance.now();
const say = (s: string): void => console.log(`${((performance.now() - t0) / 1000).toFixed(0).padStart(4)} s  ${s}`);

async function sampleWorld(): Promise<{ heights: Uint16Array; weights: Uint32Array }> {
  const heights = new SharedArrayBuffer(size * size * 2);
  const weights = new SharedArrayBuffer(size * size * 4);
  let next = 0;
  await Promise.all(
    // four, not one per core: each holds the whole baked terrain in memory
    Array.from({ length: 4 }, () => new Promise<void>((done, fail) => {
      const w = new Worker(join(import.meta.dirname, 'sampleWorker.ts'), { execArgv: process.execArgv, workerData: { size, heights, weights } });
      w.on('message', () => {
        const from = next;
        next = Math.min(size, next + 48);
        w.postMessage(from < size ? [from, next] : null);
      });
      w.on('error', fail);
      w.on('exit', (code) => (code ? fail(new Error(`worker exited with ${code}`)) : done()));
    })),
  );
  return { heights: new Uint16Array(heights), weights: new Uint32Array(weights) };
}

const layerName = (i: number): string => `R${REGION_LIST[i].id}`;

async function writeUnreal(heights: Uint16Array, weights: Uint32Array): Promise<void> {
  writeFileSync(join(out, `heightmap_${size}.png`), await encodePng(size, size, 16, (y, line) => {
    for (let i = 0; i < size; i++) line.writeUInt16BE(heights[y * size + i], i * 2);
  }));
  say('heightmap written');
  mkdirSync(join(out, 'weights'));
  const used = REGION_LIST.map((_, i) => i).filter((i) => {
    for (let k = 0; k < weights.length; k += 7) {
      const u = unpackWeights(weights[k]);
      if (u.ids.some((id, n) => id === i && u.w[n] > 0)) return true;
    }
    return false;
  });
  const queue = [...used];
  const work = async (): Promise<void> => {
    for (let i = queue.shift(); i !== undefined; i = queue.shift()) {
      const id = i;
      writeFileSync(join(out, 'weights', `${layerName(id)}_${size}.png`), await encodePng(size, size, 8, (y, line) => {
        for (let k = 0; k < size; k++) {
          const p = weights[y * size + k];
          const a = (p >>> 15) & 255;
          const b = (p >>> 23) & 255;
          line[k] = ((p & 31) === id ? a : 0) + (((p >>> 5) & 31) === id ? b : 0) + (((p >>> 10) & 31) === id ? 255 - a - b : 0);
        }
      }));
    }
  };
  await Promise.all([work(), work(), work()]);
  say(`${used.length} weight maps written`);
}

function writeUnity(heights: Uint16Array, weights: Uint32Array): void {
  mkdirSync(join(out, 'tiles'));
  const n = tile - 1;
  for (let tz = 0; tz < TILES; tz++) {
    for (let tx = 0; tx < TILES; tx++) {
      // Unity's rows run north (+Z), the game's run south; tile row 0 is the southernmost
      const h = Buffer.alloc(tile * tile * 2);
      const w = Buffer.alloc(n * n * 6);
      const south = (TILES - tz) * n;
      for (let r = 0; r < tile; r++) {
        for (let c = 0; c < tile; c++) {
          const k = (south - r) * size + tx * n + c;
          h.writeUInt16LE(heights[k], (r * tile + c) * 2);
          if (r < n && c < n) {
            const u = unpackWeights(weights[k]);
            w.set([...u.ids, ...u.w], (r * n + c) * 6);
          }
        }
      }
      writeFileSync(join(out, 'tiles', `height_${tx}_${tz}.raw`), h);
      writeFileSync(join(out, 'tiles', `regions_${tx}_${tz}.raw`), w);
    }
  }
  say(`${TILES * TILES} tiles written`);
}

/** Shaded map drawn from the exported samples only, to lay beside `npm run qa:worldmap`. */
async function writePreview(heights: Uint16Array, weights: Uint32Array): Promise<void> {
  const S = 1440;
  const at = (i: number, j: number): number => unquantize(heights[Math.min(size - 1, j) * size + Math.min(size - 1, i)]);
  const cell = (size - 1) / S;
  writeFileSync(join(out, 'preview.png'), await encodePng(S, S, 8, (y, line) => {
    const j = Math.round(y * cell);
    for (let x = 0; x < S; x++) {
      const i = Math.round(x * cell);
      const h = at(i, j);
      const d = Math.max(1, Math.round(cell));
      const shade = Math.max(0.35, Math.min(1.4, 1 - (((at(i + d, j) - h) * 0.6 + (at(i, j + d) - h) * 0.8) / (d * step)) * 2.2));
      const c = REGIONS[REGION_LIST[weights[j * size + i] & 31].id].accent;
      const deep = Math.min(1, -h / 30);
      for (let k = 0; k < 3; k++) {
        const land = ((c >> (16 - k * 8)) & 255) * shade;
        line[x * 3 + k] = Math.max(0, Math.min(255, h < SEA_LEVEL ? [30, 110, 190][k] - deep * [15, 50, 60][k] : land));
      }
    }
  }, 3));
}

// ------------------------------------------------------------------------------------------------ models

const join32 = (list: Float32Array[]): Float32Array => {
  const all = new Float32Array(list.reduce((n, a) => n + a.length, 0));
  let o = 0;
  for (const a of list) {
    all.set(a, o);
    o += a.length;
  }
  return all;
};

/** The three layers of a structure as one mesh with a part per material. */
function partsOf(layers: Record<string, THREE.Group>): EnginePart[] {
  const bySlot = new Map<string, THREE.Mesh[]>();
  for (const layer of Object.values(layers)) {
    for (const o of layer.children) {
      const slot = o.name.split('_')[1];
      // additive haze has no place in a static mesh
      if (slot !== 'mist') bySlot.set(slot, [...(bySlot.get(slot) ?? []), o as THREE.Mesh]);
    }
  }
  return [...bySlot].map(([material, meshes]) => {
    const m = meshes[0].material as THREE.MeshStandardMaterial;
    const all = (name: string): Float32Array => join32(meshes.map((x) => x.geometry.attributes[name].array as Float32Array));
    return { material, positions: all('position'), normals: all('normal'), colors: all('color'), uvs: all('uv'), roughness: m.roughness ?? 1, metalness: m.metalness ?? 0, emissive: material === 'glow' || material === 'fire' };
  });
}

interface Placed { id: string; label: string; region: string; model: string; triangles: number; position: number[]; yaw: number; lights: { position: number[]; color: string; indoors: boolean }[] }

function writeModels(): { structures: Placed[]; creatures: string[] } {
  const dir = join(out, 'models');
  mkdirSync(join(dir, 'structures'), { recursive: true });
  const materials = createStructureMaterials();
  const structures = STRUCTURE_SITES.map((s): Placed => {
    compiledStructure(s, seed); // floors of its caves
    const y = getTerrainHeight(s.site.x, s.site.z, seed);
    const c = Math.cos(s.ry);
    const n = Math.sin(s.ry);
    const world = (lx: number, lz: number): [number, number] => [s.site.x + lx * c + lz * n, s.site.z - lx * n + lz * c];
    const steps = buildStructure(s.plan, (lx, lz) => getTerrainHeight(...world(lx, lz), seed) - y, materials);
    let r = steps.next();
    while (!r.done) r = steps.next();
    const parts = partsOf(r.value.layers);
    writeFileSync(join(dir, 'structures', `${s.site.id}.glb`), writeEngineGlb(s.site.id, parts));
    return {
      id: s.site.id,
      label: s.site.label,
      region: s.site.region,
      model: `models/structures/${s.site.id}.glb`,
      triangles: parts.reduce((sum, p) => sum + p.positions.length / 9, 0),
      position: f!.point(s.site.x, y, s.site.z),
      yaw: f!.yaw(s.ry),
      lights: r.value.lights.map((l) => ({ position: f!.point(world(l.x, l.z)[0], y + l.y, world(l.x, l.z)[1]), color: hex(l.color), indoors: l.inside })),
    };
  });
  const assets = resolve('apps/client/public/assets');
  const creatures: string[] = [];
  for (const [from, to] of [['creatures', 'creatures'], ['landmarks', 'landmarks'], ['characters/suisui', 'characters']]) {
    mkdirSync(join(dir, to));
    for (const file of readdirSync(join(assets, from)).filter((n) => n.endsWith('.glb') && !n.startsWith('phase6_test'))) {
      copyFileSync(join(assets, from, file), join(dir, to, file));
      creatures.push(`models/${to}/${file}`);
    }
  }
  return { structures, creatures };
}

// ------------------------------------------------------------------------------------------------ world.json

const hex = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;

function collider(c: ColliderPrimitive): Record<string, unknown> {
  const base = { id: c.id, tag: c.tag, center: f!.point(c.x, c.y, c.z) };
  return c.kind === 'box'
    ? { ...base, shape: 'box', halfExtents: f!.half(c.halfW, c.halfH, c.halfD), yaw: f!.colliderYaw(c.rotationY) }
    : { ...base, shape: 'cylinder', radius: c.radius * f!.unit, halfHeight: c.halfH * f!.unit };
}

function worldData(models: ReturnType<typeof writeModels>): Record<string, unknown> {
  const fr = f!;
  const ground = (x: number, z: number): number[] => fr.point(x, getWalkableSurfaceHeight(x, z, seed), z);
  const m = (v: number): number => Number((v * fr.unit).toFixed(2));
  const layout = generateCityLayout(seed);
  const colliders = [...buildCollisionData(layout, seed).colliders, ...buildWorldColliders(seed)];
  const house = (b: ReturnType<typeof townBuildings>[number]): Record<string, unknown> => ({
    id: b.id, style: b.style, position: fr.point(b.x, b.y, b.z), yaw: fr.yaw(b.rotationY), width: m(b.width), depth: m(b.depth), floors: b.floors, roof: b.roofType, wallColor: hex(b.wallColor), roofColor: hex(b.roofColor),
  });
  return {
    format: 1,
    engine,
    seed,
    units: engine === 'unreal' ? 'centimetres, X = east, Y = south, Z = up, yaw in degrees' : 'metres, X = east, Y = up, Z = north, yaw in degrees',
    facing: 'characters and houses at game rotation 0 look south: add the model\'s own forward axis to the yaw given here',
    terrain: {
      samples: size,
      metresPerSample: step,
      minHeight: HEIGHT_MIN,
      maxHeight: HEIGHT_MAX,
      seaLevel: m(SEA_LEVEL),
      ...(engine === 'unreal'
        ? { heightmap: `heightmap_${size}.png`, landscapeLocation: [minX * 100, minZ * 100, Number(UE_LOCATION_Z.toFixed(3))], landscapeScale: [step * 100, step * 100, UE_SCALE_Z], sectionSize: '127x127 quads', sectionsPerComponent: '2x2', components: (size - 1) / 254 }
        : { tiles: TILES, tileResolution: tile, tileSize: span / TILES, terrainHeight: HEIGHT_MAX - HEIGHT_MIN, origin: [minX, HEIGHT_MIN, -maxZ] }),
    },
    regions: REGION_LIST.map((r, i) => {
      const s = SURFACE_REGION_IDS.indexOf(r.id);
      const t = REGION_TABLE_20[s];
      return {
        index: i, id: r.id, layer: layerName(i), name: r.name, kind: r.layer, monsterTier: r.monsterTier, mapColor: hex(r.accent),
        fog: { color: hex(r.atmosphere.color), strength: r.atmosphere.strength, density: r.atmosphere.densityMul },
        ground: t && { base: t.layers[0], second: t.layers[1], cliff: t.layers[2], accent: t.layers[3], tint: t.char.slice(0, 3), grain: t.char[3], cliffFromDegrees: t.splatA[3] },
      };
    }),
    groundMaterials: SHARED_MATERIAL_CALIBRATIONS.map((c, i) => ({ index: i, id: c.id, meanAlbedoLinear: c.targetMeanLinear, tileMetres: DEFAULT_TILE_METERS[i] })),
    light: Object.values(PRESETS).map((p) => {
      const sun = p.keyLightDir ?? p.sunDir;
      return {
        id: p.id, toSun: fr.dir(sun.x, sun.y, sun.z), lightRotation: fr.light([sun.x, sun.y, sun.z]),
        sunColor: hex(p.sunColor), sunIntensity: p.sunIntensity, skyColor: hex(p.hemiSkyColor), groundColor: hex(p.hemiGroundColor), skyIntensity: p.hemiIntensity,
        zenith: hex(p.zenithColor), midSky: hex(p.midSkyColor), horizon: hex(p.horizonColor),
        fogColor: hex(p.fogColor), fogFarColor: hex(p.fogFarCoolColor), fogDensityPerMetre: p.fogBaseDensity, fogHeightFalloffPerMetre: p.fogHeightFalloff, exposure: p.rendererExposure, night: p.nightFactor,
      };
    }),
    sites: WORLD_SITES.map((s) => ({ id: s.id, kind: s.kind, region: s.region, label: s.label, position: fr.point(s.x, getTerrainHeight(s.x, s.z, seed), s.z), yaw: fr.yaw(s.rotationY ?? 0), flatRadius: s.flatRadius && m(s.flatRadius) })),
    structures: models.structures,
    models: models.creatures,
    hubBuildings: layout.buildings.map(house),
    towns: TOWNS.map((t) => {
      const w = townWalls(t);
      return {
        id: t.id, nation: t.town!.nation, size: t.town!.size, style: t.town!.style, houses: townBuildings(t, seed).map(house),
        wall: w && { height: m(w.height), thickness: m(w.thickness), segments: w.segments.map((s) => ({ position: ground(s.x, s.z), yaw: fr.yaw(s.rot), length: m(s.length) })), towers: w.towers.map((s) => ({ position: ground(s.x, s.z), radius: m(s.radius), height: m(s.height) })), gates: w.gates.map((s) => ({ position: ground(s.x, s.z), yaw: fr.yaw(s.rot) })) },
      };
    }),
    roads: WORLD_ROADS.map((r) => ({ id: r.id, from: r.from, to: r.to, kind: r.kind, width: m(roadWidth(r.kind)), points: r.points.map(([x, z]) => ground(x, z)) })),
    crossings: WORLD_ROAD_CROSSINGS.map((c) => ({ id: c.id, kind: c.crossingKind, road: c.roadId, river: c.riverId, position: fr.point(c.x, c.deckY, c.z), length: m(c.bridgeLength), width: m(c.halfWidth * 2) })),
    rivers: (getActiveRiverField()?.rivers ?? []).map((r) => ({ id: r.id, name: r.name, points: r.nodes.map((n) => ({ surface: fr.point(n.x, n.waterY, n.z), width: m(n.halfWidth * 2), bank: m(n.bankHalfWidth * 2), depth: m(n.depth) })) })),
    hubLakeLevel: m(HUB_FOUNTAIN_LAKE_LEVEL),
    spawns: buildSpawnsData(seed).spawns.map((s) => ({ id: s.id, label: s.label, position: fr.point(s.x, s.y, s.z), yaw: fr.yaw(s.rotationY) })),
    teleports: REGION_LIST.map((r) => {
      const s = findRegionSpawn(r.id, seed);
      // region 6 arrives afloat
      return { region: r.id, name: r.name, position: r.id === '6' ? fr.point(s.x, SEA_LEVEL, s.z) : ground(s.x, s.z), yaw: fr.yaw(s.yaw) };
    }),
    undersea: {
      palace: fr.point(SEA_PALACE.x, SEA_PALACE.seabed, SEA_PALACE.z),
      airDome: { radius: m(AIR_DOME.r), height: m(AIR_DOME.h) },
      pearls: BREATH_PEARLS.map((p) => fr.point(p.x, p.y, p.z)),
      bubbles: BUBBLE_VENTS.map((p) => fr.point(p.x, p.y, p.z)),
      currents: OCEAN_CURRENTS.map((c) => ({ id: c.id, name: c.name, radius: m(c.radius), speed: m(c.speed), points: c.points.map((p) => fr.point(p.x, p.y, p.z)) })),
    },
    colliders: colliders.map(collider),
  };
}

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
loadBakedTerrainNode();
const models = writeModels();
say(`${models.structures.length} structures and ${models.creatures.length} other models`);
const data = worldData(models);
writeFileSync(join(out, 'world.json'), JSON.stringify(data));
say(`world.json: ${(data.colliders as unknown[]).length} colliders, ${(data.sites as unknown[]).length} sites`);
const { heights, weights } = await sampleWorld();
say(`${size} x ${size} samples, one every ${step.toFixed(2)} m`);
await writePreview(heights, weights);
if (engine === 'unreal') await writeUnreal(heights, weights);
else writeUnity(heights, weights);
for (const file of readdirSync(join(import.meta.dirname, engine))) copyFileSync(join(import.meta.dirname, engine, file), join(out, file));
copyFileSync(resolve('docs/PHASE10_EXPORT.md'), join(out, 'README.md'));
say(`done: ${out}`);
