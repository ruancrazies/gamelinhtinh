/**
 * Towns, capitals and villages of the nations (sites with `kind: 'town'` in worldSites.ts):
 * deterministic house layout per town, nation colours, and which nation owns a point (kingdom borders).
 * Pure TS: no 'three' / DOM.
 */
import { PALETTE, SCALE_RULES } from './constants.ts';
import { NATIONS, REGIONS } from './regions.ts';
import { SeededRNG } from './rng.ts';
import { getTerrainHeight } from './terrainMath.ts';
import type { BuildingParams, BuildingStyle, ColliderPrimitive, RoofType, WaypointNode } from './types.ts';
import { isNearRoad, WORLD_ROADS } from './worldRoads.ts';
import { palaceDistance, palaceOf, palacePoint, WORLD_SITES, type WorldSite } from './worldSites.ts';
import { getMacroRegionAt, getRegionAt } from './worldTerrain.ts';
import { terrainData } from './worldTerrainData.ts';

function isAreaLoaded(x: number, z: number, margin = 40): boolean {
  if (!terrainData.isActive) return true;
  return terrainData.getTilesInRadius(x, z, margin).every(({ tx, tz }) => terrainData.hasTile(tx, tz));
}

export const TOWNS: readonly WorldSite[] = WORLD_SITES.filter((s) => s.kind === 'town' && s.town);

/** Banner / map colour of each nation. */
export const NATION_COLORS: Record<string, number> = {
  valdoria: 0x2f5fb3,
  lumen: 0xf2f2e6,
  mercato: 0xe0a531,
  sylvaris: 0x3f9a5a,
  thiet_son: 0x9a4a2a,
  thien_tru: 0x7f8fc0,
  nanh_vang: 0xd9b23a,
  luc_bao: 0x2a7a3a,
  huyet_nguyet: 0xa32424,
  kiem_gay: 0x6a6a72,
  bang_ha: 0xb8dcf0,
  ashkar: 0x5a1a3a,
  lam_ngoc: 0x2fa0c0,
};

/** Seat of each nation, for kingdom borders inside regions shared by several nations. */
const SEATS: Array<{ nation: string; x: number; z: number }> = [];
for (const t of TOWNS) if (t.town!.nation && t.town!.size === 'capital') SEATS.push({ nation: t.town!.nation, x: t.x, z: t.z });
// Nations whose capital is a landmark site rather than a generated town.
const SEAT_SITES: Record<string, string> = {
  thiet_son: 'site_dwarf_gate',
  thien_tru: 'site_thunder_pillars',
  nanh_vang: 'site_fang_city',
  luc_bao: 'site_treehouse',
  huyet_nguyet: 'site_orc_camp',
  kiem_gay: 'town_kiem_gay',
  bang_ha: 'site_ice_spires',
  ashkar: 'site_ashkar',
  lam_ngoc: 'site_coral_towers',
  mercato: 'town_mercato',
};
for (const [nation, id] of Object.entries(SEAT_SITES)) {
  const s = WORLD_SITES.find((x) => x.id === id);
  if (s && !SEATS.some((x) => x.nation === nation)) SEATS.push({ nation, x: s.x, z: s.z });
}
// Mercato also holds the East coast port.
const port = WORLD_SITES.find((s) => s.id === 'site_east_port');
if (port) SEATS.push({ nation: 'mercato', x: port.x, z: port.z });

/**
 * Nation that owns a point: the region's nations (regions.ts); in regions shared by several nations,
 * the one with the nearest seat. '' = no nation (tribes, wilds, sea).
 */
export function nationAt(x: number, z: number, seed: number): string {
  return nationFromRegion(getRegionAt(x, z, seed), x, z);
}

/** Macro-map nation lookup (16 m grid) — for WorldMapUI and MiniMap ONLY. */
export function nationAtMacro(x: number, z: number, seed: number): string {
  return nationFromRegion(getMacroRegionAt(x, z, seed), x, z);
}

function nationFromRegion(region: ReturnType<typeof getRegionAt>, x: number, z: number): string {
  if (!region) return '';
  const nations = REGIONS[region].nations;
  if (nations.length <= 1) return nations[0] ?? '';
  let best = nations[0];
  let bestD = Infinity;
  for (const s of SEATS) {
    if (!nations.includes(s.nation)) continue;
    const d = Math.hypot(s.x - x, s.z - z);
    if (d < bestD) {
      bestD = d;
      best = s.nation;
    }
  }
  return best;
}

export function nationName(id: string): string {
  return NATIONS[id]?.name ?? '';
}

// ------------------------------------------------------------------------------------------ houses

interface StylePalette {
  walls: readonly number[];
  roofs: readonly number[];
  roofTypes: readonly RoofType[];
  floors: [number, number];
}

const STYLE: Record<BuildingStyle, StylePalette> = {
  capital: { walls: PALETTE.plasterColors, roofs: PALETTE.roofTerracotta, roofTypes: ['gable', 'hip', 'mansard'], floors: [2, 4] },
  rustic: { walls: [0xe8d8b8, 0xd9c49a, 0xcfb891, 0xe2cfa6], roofs: [0x8a5a34, 0x7a4e2e, 0x9c6a3c], roofTypes: ['gable', 'hip'], floors: [1, 2] },
  dwarf: { walls: [0xb4aa99, 0xa39887, 0x9a9184], roofs: [0x4a4f5a, 0x5a4a40, 0x3e434c], roofTypes: ['hip', 'shed'], floors: [1, 3] },
  elf: { walls: [0xf5efe2, 0xe9efe0, 0xeef3ea], roofs: [0x3f8a5a, 0x5aa070, 0xd9c27e], roofTypes: ['conical', 'gable'], floors: [2, 3] },
  orc: { walls: [0x7c5838, 0x6b4a30, 0x8a6440], roofs: [0x6b472b, 0x4e3420, 0x7a3a2a], roofTypes: ['conical', 'shed'], floors: [1, 2] },
  goblin: { walls: [0x9b9272, 0x8a8a62, 0xa09a70], roofs: [0x708256, 0x5f6e48], roofTypes: ['shed', 'gable'], floors: [1, 2] },
};

/** Houses of the ice plains: lime-washed stone and roofs under snow, instead of dark blots on a white field. */
const FROZEN: Pick<StylePalette, 'walls' | 'roofs'> = { walls: [0xded9d0, 0xcfcdc8, 0xe6dfd2], roofs: [0xb9cad8, 0xa6b9ca, 0xc8d6e0] };

const paletteOf = (t: WorldSite): StylePalette => ({ ...STYLE[t.town!.style], ...(t.region === '17' ? FROZEN : {}) });

const RINGS: Record<string, number[]> = {
  capital: [36, 56, 78, 100],
  town: [30, 50, 68],
  village: [22, 38],
};

/** Directions (radians, 0 = +Z) in which roads leave a town: houses keep these lanes free. */
function roadAngles(t: WorldSite): number[] {
  const out: number[] = [];
  for (const r of WORLD_ROADS) {
    const pts = r.from === t.id ? r.points : r.to === t.id ? [...r.points].reverse() : null;
    if (!pts) continue;
    // first point outside the town radius
    const p = pts.find(([x, z]) => Math.hypot(x - t.x, z - t.z) > (t.flatRadius ?? 60) * 0.8) ?? pts[pts.length - 1];
    out.push(Math.atan2(p[0] - t.x, p[1] - t.z));
  }
  // Every town also gets a cross of streets.
  for (let k = 0; k < 4; k++) out.push((k * Math.PI) / 2 + 0.4);
  return out;
}

/** Free strip (m) between a palace wall and the houses: a street runs through it. */
const PALACE_STREET = 10;

/** Would a house of this size stand on the palace or in the street around it? */
function onPalace(t: WorldSite, x: number, z: number, w: number, d: number): boolean {
  const p = palaceOf(t.id);
  return !!p && palaceDistance(p, x, z) < Math.hypot(w, d) / 2 + PALACE_STREET;
}

const cache = new Map<string, BuildingParams[]>();

/** Houses of one town (deterministic). The first building of a capital without a palace is its keep. */
export function townBuildings(t: WorldSite, seed: number): BuildingParams[] {
  const hit = cache.get(t.id);
  if (hit) return hit;
  const info = t.town!;
  const pal = paletteOf(t);
  const rng = new SeededRNG((seed ^ hashId(t.id)) >>> 0);
  const lanes = roadAngles(t);
  const out: BuildingParams[] = [];
  const ground = (x: number, z: number) => getTerrainHeight(x, z, seed);

  const add = (x: number, z: number, rot: number, w: number, d: number, floors: number, extra: Partial<BuildingParams> = {}) => {
    const roofType = rng.pick(pal.roofTypes);
    out.push({
      id: `${t.id}_b${out.length}`,
      district: t.id,
      style: info.style,
      x,
      y: ground(x, z),
      z,
      rotationY: rot,
      width: w,
      depth: d,
      floors,
      wallColor: rng.pick(pal.walls),
      roofType,
      roofColor: rng.pick(pal.roofs),
      shutterColor: rng.pick(PALETTE.shutters),
      shutters: info.style !== 'orc' && rng.chance(0.75),
      balcony: floors >= 2 && rng.chance(0.35),
      chimney: info.style !== 'elf' && rng.chance(0.6),
      archDoor: info.style === 'dwarf' || (info.style === 'capital' && rng.chance(0.4)),
      arcade: info.style === 'capital' && floors >= 3 && rng.chance(0.4),
      dormers: roofType !== 'shed' && roofType !== 'conical' && floors >= 2 && rng.chance(0.5),
      awning: info.size !== 'village' && rng.chance(0.35),
      awningColor: NATION_COLORS[info.nation] ?? 0xc9483b,
      signboard: rng.chance(0.3),
      seed: rng.int(1, 999999),
      ...extra,
    });
  };

  if (info.size === 'capital' && !palaceOf(t.id)) {
    // Keep / cathedral north of the plaza.
    const kx = t.x;
    const kz = t.z - 22;
    add(kx, kz, 0, 18, 16, 5, { tower: true, arcade: true, roofType: info.style === 'elf' ? 'conical' : 'hip', roofColor: NATION_COLORS[info.nation] ?? 0x6a4a8a, awning: false });
  }

  // Walled towns keep every ring well inside the wall.
  const maxRing = hasWall(t) ? wallRadius(t) - 10 : Infinity;
  for (const r of RINGS[info.size].filter((x) => x <= maxRing)) {
    const circumference = 2 * Math.PI * r;
    let a = rng.range(0, Math.PI * 2);
    let travelled = 0;
    while (travelled < circumference) {
      const w = rng.range(7, info.size === 'capital' ? 13 : 10);
      const d = rng.range(6.5, 10.5);
      const step = (w + rng.range(3, 6)) / r;
      const x = t.x + Math.sin(a) * r;
      const z = t.z + Math.cos(a) * r;
      const blocked =
        lanes.some((l) => {
          const diff = Math.atan2(Math.sin(a - l), Math.cos(a - l));
          return Math.abs(diff) * r < w * 0.5 + 5;
        }) ||
        (info.size === 'capital' && Math.hypot(x - t.x, z - (t.z - 22)) < 20) ||
        onPalace(t, x, z, w, d) ||
        (info.size === 'village' && rng.chance(0.3));
      if (!blocked) {
        const [fMin, fMax] = pal.floors;
        const floors = Math.max(1, Math.min(fMax, rng.int(fMin, fMax) - (r > RINGS[info.size][1] ? 1 : 0)));
        // Face the town centre.
        add(x, z, Math.atan2(t.x - x, t.z - z), w, d, floors);
      }
      a += step;
      travelled += step * r;
    }
  }
  cache.set(t.id, out);
  return out;
}

/** 2D building footprints (x, z, width, depth, rotationY, y=0) for MiniMap overlay only — no terrain height query. */
export function townFootprintsForMiniMap(t: WorldSite, seed: number): BuildingParams[] {
  const info = t.town!;
  const pal = paletteOf(t);
  const rng = new SeededRNG((seed ^ hashId(t.id)) >>> 0);
  const lanes = roadAngles(t);
  const out: BuildingParams[] = [];
  const add = (x: number, z: number, rot: number, w: number, d: number, floors: number, extra: Partial<BuildingParams> = {}) => {
    const roofType = rng.pick(pal.roofTypes);
    out.push({
      id: `${t.id}_b${out.length}`,
      district: t.id,
      style: info.style,
      x,
      y: 0,
      z,
      rotationY: rot,
      width: w,
      depth: d,
      floors,
      wallColor: rng.pick(pal.walls),
      roofType,
      roofColor: rng.pick(pal.roofs),
      shutterColor: rng.pick(PALETTE.shutters),
      shutters: info.style !== 'orc' && rng.chance(0.75),
      balcony: floors >= 2 && rng.chance(0.35),
      chimney: info.style !== 'elf' && rng.chance(0.6),
      archDoor: info.style === 'dwarf' || (info.style === 'capital' && rng.chance(0.4)),
      arcade: info.style === 'capital' && floors >= 3 && rng.chance(0.4),
      dormers: roofType !== 'shed' && roofType !== 'conical' && floors >= 2 && rng.chance(0.5),
      awning: info.size !== 'village' && rng.chance(0.35),
      awningColor: NATION_COLORS[info.nation] ?? 0xc9483b,
      signboard: rng.chance(0.3),
      seed: rng.int(1, 999999),
      ...extra,
    });
  };
  if (info.size === 'capital' && !palaceOf(t.id)) {
    add(t.x, t.z - 22, 0, 18, 16, 5, { tower: true, arcade: true, roofType: info.style === 'elf' ? 'conical' : 'hip', roofColor: NATION_COLORS[info.nation] ?? 0x6a4a8a, awning: false });
  }
  const maxRing = hasWall(t) ? wallRadius(t) - 10 : Infinity;
  for (const r of RINGS[info.size].filter((x) => x <= maxRing)) {
    const circumference = 2 * Math.PI * r;
    let a = rng.range(0, Math.PI * 2);
    let travelled = 0;
    while (travelled < circumference) {
      const w = rng.range(7, info.size === 'capital' ? 13 : 10);
      const d = rng.range(6.5, 10.5);
      const step = (w + rng.range(3, 6)) / r;
      const x = t.x + Math.sin(a) * r;
      const z = t.z + Math.cos(a) * r;
      const blocked =
        lanes.some((l) => {
          const diff = Math.atan2(Math.sin(a - l), Math.cos(a - l));
          return Math.abs(diff) * r < w * 0.5 + 5;
        }) ||
        (info.size === 'capital' && Math.hypot(x - t.x, z - (t.z - 22)) < 20) ||
        onPalace(t, x, z, w, d) ||
        (info.size === 'village' && rng.chance(0.3));
      if (!blocked) {
        const [fMin, fMax] = pal.floors;
        const floors = Math.max(1, Math.min(fMax, rng.int(fMin, fMax) - (r > RINGS[info.size][1] ? 1 : 0)));
        add(x, z, Math.atan2(t.x - x, t.z - z), w, d, floors);
      }
      a += step;
      travelled += step * r;
    }
  }
  const palace = palaceOf(t.id);
  const mid = palace && palacePoint(palace, 0, -10);
  if (palace && mid) add(mid.x, mid.z, palace.rotationY ?? 0, 42, 30, 5, { roofColor: NATION_COLORS[info.nation] });
  return out;
}

function hashId(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Box colliders for every town house (only for towns whose 4 m tiles are loaded). */
export function townColliders(seed: number, onlyLoaded = false): ColliderPrimitive[] {
  const out: ColliderPrimitive[] = [];
  for (const t of TOWNS) {
    if (onlyLoaded && !isAreaLoaded(t.x, t.z, (t.flatRadius ?? 100) + 40)) continue;
    for (const b of townBuildings(t, seed)) {
      const h = b.floors * SCALE_RULES.floorHeight + 2.0;
      out.push({
        id: `col_${b.id}`,
        kind: 'box',
        x: b.x,
        y: b.y + h * 0.5,
        z: b.z,
        halfW: b.width * 0.5 + 0.15,
        halfH: h * 0.5,
        halfD: b.depth * 0.5 + 0.15,
        // ColliderGrid rotates boxes the opposite way to three.js (see collision.ts pushOutBox)
        rotationY: -b.rotationY,
        tag: 'town',
      });
    }
  }
  return out;
}

// ------------------------------------------------------------------------------------------ town structures

export function hasWall(t: WorldSite): boolean {
  return t.town!.size !== 'village';
}

export function wallRadius(t: WorldSite): number {
  return (t.flatRadius ?? 80) - 4;
}

export interface WallSegment {
  x: number;
  z: number;
  /** Length along the wall (m). */
  length: number;
  /** Yaw of the segment (its length runs along local X). */
  rot: number;
}

export interface Tower {
  x: number;
  z: number;
  radius: number;
  height: number;
}

export interface TownWalls {
  height: number;
  thickness: number;
  segments: WallSegment[];
  towers: Tower[];
  /** Gate openings: centre + yaw facing outward. */
  gates: Array<{ x: number; z: number; rot: number }>;
}

const GATE_HALF_WIDTH = 6;

/** City wall with a gate wherever a road enters (capitals and towns only). */
export function townWalls(t: WorldSite): TownWalls | null {
  if (!hasWall(t)) return null;
  const R = wallRadius(t);
  const capital = t.town!.size === 'capital';
  const height = capital ? 7.5 : 5.5;
  const roads = roadAngles(t).slice(0, -4); // only real roads get gates (not the inner cross streets)
  const gateAt = (a: number) => roads.some((g) => Math.abs(Math.atan2(Math.sin(a - g), Math.cos(a - g))) * R < GATE_HALF_WIDTH);
  const segments: WallSegment[] = [];
  const towers: Tower[] = [];
  const gates: TownWalls['gates'] = [];
  const n = Math.max(24, Math.round((2 * Math.PI * R) / 9));
  const step = (Math.PI * 2) / n;
  const chord = 2 * R * Math.sin(step / 2) + 0.4;
  for (let i = 0; i < n; i++) {
    const a = i * step;
    if (gateAt(a)) continue;
    const x = t.x + Math.sin(a) * R;
    const z = t.z + Math.cos(a) * R;
    // tangent direction is (cos a, -sin a): segment length along local X -> yaw = a + 90°... in three.js yaw rotates +X to (cos y, 0, -sin y)
    segments.push({ x, z, length: chord, rot: a });
  }
  for (const g of roads) {
    gates.push({ x: t.x + Math.sin(g) * R, z: t.z + Math.cos(g) * R, rot: g });
    for (const side of [-1, 1]) {
      const a = g + (side * (GATE_HALF_WIDTH + 1.5)) / R;
      towers.push({ x: t.x + Math.sin(a) * R, z: t.z + Math.cos(a) * R, radius: capital ? 3 : 2.3, height: height + 4 });
    }
  }
  const nTowers = capital ? 8 : 5;
  for (let k = 0; k < nTowers; k++) {
    const a = (k / nTowers) * Math.PI * 2 + 0.2;
    if (gateAt(a) || towers.some((tw) => Math.hypot(tw.x - (t.x + Math.sin(a) * R), tw.z - (t.z + Math.cos(a) * R)) < 12)) continue;
    towers.push({ x: t.x + Math.sin(a) * R, z: t.z + Math.cos(a) * R, radius: capital ? 2.8 : 2.1, height: height + 3 });
  }
  return { height, thickness: 1.6, segments, towers, gates };
}

export interface MarketStall {
  x: number;
  z: number;
  rot: number;
  color: number;
}

const STALL_COLORS = [0xc9483b, 0xe8a33a, 0x3f7fb3, 0x5aa070, 0xd9c27e, 0x8a5ab3];

/** Market stalls around the plaza (capitals and towns). */
export function townStalls(t: WorldSite, seed: number): MarketStall[] {
  if (t.town!.size === 'village') return [];
  const rng = new SeededRNG((seed ^ hashId(t.id + 'stall')) >>> 0);
  const plazaR = t.town!.size === 'capital' ? 22 : 16;
  const n = t.town!.size === 'capital' ? 8 : 5;
  const out: MarketStall[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + (Math.PI / n);
    const r = plazaR - 4;
    out.push({ x: t.x + Math.sin(a) * r, z: t.z + Math.cos(a) * r, rot: a + Math.PI, color: rng.pick(STALL_COLORS) });
  }
  return out;
}

export interface Field {
  x: number;
  z: number;
  width: number;
  depth: number;
  rot: number;
  crop: 'wheat' | 'green' | 'plowed' | 'flowers';
}

export interface Windmill {
  x: number;
  z: number;
  rot: number;
}

const farmCache = new Map<string, { fields: Field[]; windmill: Windmill | null }>();

/** Fields outside villages and towns (not in deserts, snow or demon lands) plus a windmill for villages. */
export function townFarms(t: WorldSite, seed: number): { fields: Field[]; windmill: Windmill | null } {
  const hit = farmCache.get(t.id);
  if (hit) return hit;
  const out = { fields: [] as Field[], windmill: null as Windmill | null };
  const barren = ['10', '17', '19', '5', '14'].includes(t.region) || t.town!.style === 'dwarf';
  if (!barren && t.town!.size !== 'capital') {
    const rng = new SeededRNG((seed ^ hashId(t.id + 'farm')) >>> 0);
    const lanes = roadAngles(t);
    const R = t.flatRadius ?? 60;
    const want = t.town!.size === 'village' ? 4 : 3;
    for (let tries = 0; tries < 30 && out.fields.length < want; tries++) {
      const a = rng.range(0, Math.PI * 2);
      if (lanes.some((l) => Math.abs(Math.atan2(Math.sin(a - l), Math.cos(a - l))) < 0.35)) continue;
      const d = R + rng.range(28, 55);
      const x = t.x + Math.sin(a) * d;
      const z = t.z + Math.cos(a) * d;
      if (out.fields.some((f) => Math.hypot(f.x - x, f.z - z) < 42)) continue;
      if (getTerrainHeight(x, z, seed) < 0.5 || isNearRoad(x, z)) continue;
      out.fields.push({ x, z, width: rng.range(26, 38), depth: rng.range(30, 46), rot: a, crop: rng.pick(['wheat', 'wheat', 'green', 'plowed', 'flowers'] as const) });
    }
    if (t.town!.size === 'village' && out.fields.length) {
      const f = out.fields[0];
      const a = Math.atan2(f.x - t.x, f.z - t.z);
      out.windmill = { x: t.x + Math.sin(a) * (R + 10), z: t.z + Math.cos(a) * (R + 10), rot: a };
    }
  }
  farmCache.set(t.id, out);
  return out;
}

/** True inside a farm field (keeps trees and monsters out). */
export function isFarmland(x: number, z: number, seed: number): boolean {
  for (const t of TOWNS) {
    if (Math.abs(x - t.x) > 260 || Math.abs(z - t.z) > 260) continue;
    for (const f of townFarms(t, seed).fields) {
      const dx = x - f.x;
      const dz = z - f.z;
      const c = Math.cos(f.rot);
      const s = Math.sin(f.rot);
      const lx = dx * c - dz * s;
      const lz = dx * s + dz * c;
      if (Math.abs(lx) < f.width / 2 + 2 && Math.abs(lz) < f.depth / 2 + 2) return true;
    }
  }
  return false;
}

/** Inside a town (pad + walls), with a margin. Monsters never spawn or walk here. */
export function isInTown(x: number, z: number, margin = 1.25): boolean {
  for (const t of TOWNS) if (Math.hypot(x - t.x, z - t.z) < (t.flatRadius ?? 60) * margin) return true;
  return false;
}

// ------------------------------------------------------------------------------------------ roadside

export interface RoadsideSite {
  id: string;
  kind: 'inn' | 'watchtower';
  x: number;
  z: number;
  /** Faces the road. */
  rot: number;
}

let roadsideCache: RoadsideSite[] | null = null;

/** Inns and watchtowers every ~1.3 km along the longer roads, set back from the road. */
export function roadsideSites(seed: number, onlyLoaded = false): RoadsideSite[] {
  if (!onlyLoaded && roadsideCache) return roadsideCache;
  const out: RoadsideSite[] = [];
  let k = 0;
  for (const r of WORLD_ROADS) {
    let travelled = 0;
    let next = 700;
    for (let i = 1; i < r.points.length; i++) {
      const [x0, z0] = r.points[i - 1];
      const [x1, z1] = r.points[i];
      const len = Math.hypot(x1 - x0, z1 - z0);
      while (travelled + len >= next) {
        const u = (next - travelled) / len;
        const x = x0 + (x1 - x0) * u;
        const z = z0 + (z1 - z0) * u;
        next += 1300;
        const side = k % 2 ? 1 : -1;
        const tx = (x1 - x0) / len;
        const tz = (z1 - z0) / len;
        const px = x - tz * 16 * side;
        const pz = z + tx * 16 * side;
        const nearSite = WORLD_SITES.some((s) => Math.hypot(s.x - px, s.z - pz) < (s.flatRadius ?? 40) * 1.8 + 60);
        if (onlyLoaded && !isAreaLoaded(px, pz, 16)) {
          k++;
          continue;
        }
        const h = getTerrainHeight(px, pz, seed);
        const slope = Math.abs(getTerrainHeight(px + 6, pz, seed) - getTerrainHeight(px - 6, pz, seed)) + Math.abs(getTerrainHeight(px, pz + 6, seed) - getTerrainHeight(px, pz - 6, seed));
        if (nearSite || h < 0.5 || slope > 5 || out.some((o) => Math.hypot(o.x - px, o.z - pz) < 500)) continue;
        out.push({ id: `roadside_${k}`, kind: k % 3 === 2 ? 'watchtower' : 'inn', x: px, z: pz, rot: Math.atan2(x - px, z - pz) });
        k++;
      }
      travelled += len;
    }
  }
  if (!onlyLoaded) roadsideCache = out;
  return out;
}

/** Inn buildings for the roadside sites (rendered with BuildingKit, collided like houses). */
export function roadsideBuildings(seed: number, onlyLoaded = false): BuildingParams[] {
  return roadsideSites(seed, onlyLoaded)
    .filter((s) => s.kind === 'inn')
    .map((s, i) => {
      const nation = nationAt(s.x, s.z, seed);
      const style: BuildingStyle = ['huyet_nguyet', 'ashkar'].includes(nation) ? 'orc' : nation === 'thiet_son' || nation === 'bang_ha' ? 'dwarf' : nation === 'sylvaris' ? 'elf' : 'rustic';
      const pal = STYLE[style];
      const rng = new SeededRNG((seed ^ hashId(s.id)) >>> 0);
      // the lowest corner keeps the building from floating on slopes
      const y = Math.min(
        ...[[-6, -5], [6, -5], [-6, 5], [6, 5]].map(([dx, dz]) => getTerrainHeight(s.x + dx, s.z + dz, seed)),
      );
      return {
        id: `inn_${s.id}_${i}`,
        district: 'roadside',
        style,
        x: s.x,
        y,
        z: s.z,
        rotationY: s.rot,
        width: 12,
        depth: 9,
        floors: 2,
        wallColor: rng.pick(pal.walls),
        roofType: rng.pick(pal.roofTypes),
        roofColor: rng.pick(pal.roofs),
        shutterColor: rng.pick(PALETTE.shutters),
        shutters: style !== 'orc',
        balcony: true,
        chimney: true,
        archDoor: false,
        arcade: false,
        dormers: false,
        awning: true,
        awningColor: NATION_COLORS[nation] ?? 0xc9483b,
        signboard: true,
        seed: rng.int(1, 999999),
      };
    });
}

/** Colliders for walls, towers, windmills, roadside inns and watchtowers. */
export function structureColliders(seed: number, onlyLoaded = false): ColliderPrimitive[] {
  const out: ColliderPrimitive[] = [];
  for (const t of TOWNS) {
    if (onlyLoaded && !isAreaLoaded(t.x, t.z, (t.flatRadius ?? 100) + 120)) continue;
    const w = townWalls(t);
    if (w) {
      for (const [i, s] of w.segments.entries()) {
        const y = getTerrainHeight(s.x, s.z, seed);
        out.push({ id: `col_${t.id}_wall_${i}`, kind: 'box', x: s.x, y: y + w.height / 2, z: s.z, halfW: s.length / 2, halfH: w.height / 2 + 1, halfD: w.thickness / 2 + 0.2, rotationY: -s.rot, tag: 'wall' });
      }
      for (const [i, tw] of w.towers.entries()) {
        const y = getTerrainHeight(tw.x, tw.z, seed);
        out.push({ id: `col_${t.id}_tower_${i}`, kind: 'cylinder', x: tw.x, y: y + tw.height / 2, z: tw.z, radius: tw.radius, halfH: tw.height / 2, tag: 'tower' });
      }
    }
    const mill = townFarms(t, seed).windmill;
    if (mill) {
      const y = getTerrainHeight(mill.x, mill.z, seed);
      out.push({ id: `col_${t.id}_mill`, kind: 'cylinder', x: mill.x, y: y + 5, z: mill.z, radius: 3.2, halfH: 5, tag: 'windmill' });
    }
  }
  for (const b of roadsideBuildings(seed, onlyLoaded)) {
    const h = b.floors * SCALE_RULES.floorHeight + 2;
    out.push({ id: `col_${b.id}`, kind: 'box', x: b.x, y: b.y + h / 2, z: b.z, halfW: b.width / 2 + 0.15, halfH: h / 2, halfD: b.depth / 2 + 0.15, rotationY: -b.rotationY, tag: 'inn' });
  }
  for (const s of roadsideSites(seed, onlyLoaded)) {
    if (s.kind !== 'watchtower') continue;
    const y = getTerrainHeight(s.x, s.z, seed);
    out.push({ id: `col_${s.id}`, kind: 'cylinder', x: s.x, y: y + 7, z: s.z, radius: 2.6, halfH: 7, tag: 'watchtower' });
  }
  return out;
}

// ------------------------------------------------------------------------------------------ NPC paths

/**
 * Walkable waypoint graph inside a town: rings of nodes on the streets between house rings, linked
 * around each ring and along the road lanes to the plaza. Plaza and market nodes are "wait here" spots.
 */
export function townWaypoints(t: WorldSite, seed: number): WaypointNode[] {
  const info = t.town!;
  const maxRing = hasWall(t) ? wallRadius(t) - 10 : Infinity;
  const rings = RINGS[info.size].filter((x) => x <= maxRing);
  const streets = [info.size === 'capital' ? 14 : info.size === 'town' ? 11 : 8, ...rings.slice(0, -1).map((r, i) => (r + rings[i + 1]) / 2)];
  const lanes = roadAngles(t);
  const nodes: WaypointNode[] = [];
  const ringIds: string[][] = [];
  streets.forEach((r, ri) => {
    const n = Math.max(6, Math.round((2 * Math.PI * r) / 14));
    const ids: string[] = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const x = t.x + Math.sin(a) * r;
      const z = t.z + Math.cos(a) * r;
      const id = `${t.id}_w${ri}_${i}`;
      nodes.push({ id, x, y: getTerrainHeight(x, z, seed), z, neighbors: [], waitHere: ri === 0 && i % 2 === 0 });
      ids.push(id);
    }
    ringIds.push(ids);
  });
  const palace = palaceOf(t.id);
  /** Can one walk straight from a to b without running into the palace? */
  const clear = (a: WaypointNode, b: WaypointNode): boolean => {
    if (!palace) return true;
    const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z));
    for (let i = 0; i <= n; i++) if (palaceDistance(palace, a.x + ((b.x - a.x) * i) / Math.max(1, n), a.z + ((b.z - a.z) * i) / Math.max(1, n)) < 3.5) return false;
    return true;
  };
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const link = (a: string, b: string) => {
    if (!clear(byId.get(a)!, byId.get(b)!)) return;
    byId.get(a)!.neighbors.push(b);
    byId.get(b)!.neighbors.push(a);
  };
  for (const ids of ringIds) ids.forEach((id, i) => link(id, ids[(i + 1) % ids.length]));
  // spokes along every lane (roads + cross streets) connect neighbouring rings
  for (const lane of lanes) {
    for (let ri = 1; ri < ringIds.length; ri++) {
      const nearest = (ids: string[]) =>
        ids.reduce((best, id) => {
          const n = byId.get(id)!;
          const d = Math.abs(Math.atan2(Math.sin(Math.atan2(n.x - t.x, n.z - t.z) - lane), Math.cos(Math.atan2(n.x - t.x, n.z - t.z) - lane)));
          return d < best.d ? { id, d } : best;
        }, { id: ids[0], d: Infinity }).id;
      const a = nearest(ringIds[ri - 1]);
      const b = nearest(ringIds[ri]);
      if (!byId.get(a)!.neighbors.includes(b)) link(a, b);
    }
  }
  if (!palace) return nodes;
  // the street around the palace, joined to the nearest street corner at every bend
  const outside = nodes.filter((n) => n.neighbors.length > 0);
  const bends = palace.outline.map(([lx, lz], i): WaypointNode => {
    const k = 1 + 7 / Math.hypot(lx, lz);
    const { x, z } = palacePoint(palace, lx * k, lz * k);
    return { id: `${t.id}_p${i}`, x, y: getTerrainHeight(x, z, seed), z, neighbors: [] };
  });
  for (const n of bends) byId.set(n.id, n);
  bends.forEach((n, i) => {
    link(n.id, bends[(i + 1) % bends.length].id);
    const near = outside.filter((o) => clear(n, o)).sort((a, b) => Math.hypot(a.x - n.x, a.z - n.z) - Math.hypot(b.x - n.x, b.z - n.z))[0];
    if (near) link(n.id, near.id);
  });
  return [...outside, ...bends];
}
