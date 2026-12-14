/**
 * Node CLI script to export deterministic JSON files into /data:
 * - data/city_layout.json
 * - data/zones.json
 * - data/spawns.json
 * - data/collision.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_SEED } from '../src/shared/constants.ts';
import { generateCityLayout, buildSpawnsData } from '../src/shared/cityGenerator.ts';
import { buildZonesData } from '../src/shared/zones.ts';
import { buildCollisionData } from '../src/shared/collision.ts';
import { loadBakedTerrainNode } from './terrainNodeLoader.ts';

loadBakedTerrainNode();
const outDir = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(outDir)) {
  fs.mkdirSync(outDir, { recursive: true });
}

const layout = generateCityLayout(DEFAULT_SEED);
const zones = buildZonesData();
const spawns = buildSpawnsData(DEFAULT_SEED);
const collision = buildCollisionData(layout, DEFAULT_SEED);

fs.writeFileSync(path.join(outDir, 'city_layout.json'), JSON.stringify(layout, null, 2), 'utf8');
fs.writeFileSync(path.join(outDir, 'zones.json'), JSON.stringify(zones, null, 2), 'utf8');
fs.writeFileSync(path.join(outDir, 'spawns.json'), JSON.stringify(spawns, null, 2), 'utf8');
fs.writeFileSync(path.join(outDir, 'collision.json'), JSON.stringify(collision), 'utf8');

console.log(
  `Exported Hub City data (SEED=${DEFAULT_SEED}):`,
  `${layout.buildings.length} buildings,`,
  `${layout.landmarks.length} landmarks,`,
  `${layout.props.length} props,`,
  `${layout.plots.length} plots,`,
  `${layout.trees.length} trees,`,
  `${zones.zones.length} zones,`,
  `${collision.colliders.length} colliders.`
);
