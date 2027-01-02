/**
 * What happens inside a town: which houses are taverns, forges, temples, barracks or shops, the props in
 * front of them, the farms outside, and the spots where each kind of NPC works.
 * Deterministic and shared, so the renderer (props) and the NPC brains (work spots) agree on positions.
 * Pure TS: no 'three' / DOM.
 */
import { SeededRNG } from './rng.ts';
import type { BuildingParams, ColliderPrimitive } from './types.ts';
import { palaceOf, palacePoint, type WorldSite } from './worldSites.ts';
import { getTerrainHeight } from './terrainMath.ts';
import { hasWall, TOWNS, townBuildings, townFarms, townStalls, townWalls, wallRadius, type Field } from './worldTowns.ts';
import { terrainData } from './worldTerrainData.ts';

export type BuildingRole = 'home' | 'keep' | 'tavern' | 'forge' | 'temple' | 'barracks' | 'shop';

export type Activity = 'hammer' | 'hoe' | 'sit' | 'serve' | 'sell' | 'pray' | 'guard' | 'train' | 'tend' | 'idle';

export type JobKind = 'blacksmith' | 'farmer' | 'herder' | 'innkeeper' | 'patron' | 'merchant' | 'priest' | 'guard' | 'villager';

export type PropKind =
  | 'table'
  | 'bench'
  | 'barrel'
  | 'tavern_sign'
  | 'anvil'
  | 'furnace'
  | 'weapon_rack'
  | 'grindstone'
  | 'dummy'
  | 'altar'
  | 'statue'
  | 'crates'
  | 'shop_sign'
  | 'forge_sign'
  | 'barn'
  | 'fence'
  | 'haystack'
  | 'scarecrow'
  | 'trough';

export interface Prop {
  kind: PropKind;
  x: number;
  z: number;
  /** Yaw (three.js convention: local +Z faces (sin rot, cos rot)). */
  rot: number;
  /** Size for barns / fences (m). */
  w?: number;
  d?: number;
}

export interface Spot {
  x: number;
  z: number;
  /** Direction the NPC faces while working. */
  yaw: number;
  activity: Activity;
}

export type AnimalKind = 'cow' | 'sheep' | 'pig' | 'chicken';

export interface Farm {
  /** Fenced pen (rectangle centred at x, z, rotated by rot). */
  pen: { x: number; z: number; w: number; d: number; rot: number };
  barn: { x: number; z: number; rot: number; w: number; d: number };
  animals: AnimalKind[];
  field: Field;
}

export interface TownLife {
  roles: Map<string, BuildingRole>;
  props: Prop[];
  /** Work spots per job. */
  spots: Record<JobKind, Spot[]>;
  /** Tavern seats (sit spots), shared by patrons and villagers. */
  seats: Spot[];
  /** Front doors of homes: NPCs go there at night and vanish inside. */
  homes: Spot[];
  farms: Farm[];
  /** Gate passages (walled towns): inner and outer points per gate, plus the outward angle. */
  gates: Array<{ inner: { x: number; z: number }; outer: { x: number; z: number }; angle: number }>;
  /** How many NPCs of each job live here. */
  population: Array<{ job: JobKind; count: number }>;
}

const front = (b: BuildingParams, dist: number) => ({ x: b.x + Math.sin(b.rotationY) * dist, z: b.z + Math.cos(b.rotationY) * dist });
const side = (b: BuildingParams) => ({ x: Math.cos(b.rotationY), z: -Math.sin(b.rotationY) });
const yawTo = (fx: number, fz: number, tx: number, tz: number) => Math.atan2(tx - fx, tz - fz);

function hashId(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

const cache = new Map<string, TownLife>();

export function townLife(t: WorldSite, seed: number): TownLife {
  const hit = cache.get(t.id);
  if (hit) return hit;
  const info = t.town!;
  const rng = new SeededRNG((seed ^ hashId(t.id + 'life')) >>> 0);
  const houses = townBuildings(t, seed);
  const roles = new Map<string, BuildingRole>();
  const props: Prop[] = [];
  const spots: Record<JobKind, Spot[]> = { blacksmith: [], farmer: [], herder: [], innkeeper: [], patron: [], merchant: [], priest: [], guard: [], villager: [] };
  const seats: Spot[] = [];
  const homes: Spot[] = [];

  // --- assign roles: inner ring (near the plaza) for taverns / shops / temples, outer ring for forges / barracks
  const dist = (b: BuildingParams) => Math.hypot(b.x - t.x, b.z - t.z);
  const palace = palaceOf(t.id);
  const hasKeep = info.size === 'capital' && !palace;
  const pool = houses.filter((_, i) => !(hasKeep && i === 0)); // capital keep stays the keep
  if (hasKeep) roles.set(houses[0].id, 'keep');
  const inner = [...pool].sort((a, b) => dist(a) - dist(b));
  const outer = [...inner].reverse();
  const want: Array<[BuildingRole, number, 'inner' | 'outer']> =
    info.size === 'capital'
      ? [['tavern', 2, 'inner'], ['temple', 1, 'inner'], ['shop', 4, 'inner'], ['forge', 2, 'outer'], ['barracks', 1, 'outer']]
      : info.size === 'town'
        ? [['tavern', 1, 'inner'], ['temple', 1, 'inner'], ['shop', 2, 'inner'], ['forge', 1, 'outer'], ['barracks', 1, 'outer']]
        : [['tavern', 1, 'inner'], ['forge', 1, 'outer']];
  for (const [role, count, where] of want) {
    const list = where === 'inner' ? inner : outer;
    let placed = 0;
    for (const b of list) {
      if (placed >= count) break;
      if (roles.has(b.id)) continue;
      // keep two special buildings of the same kind apart
      if (houses.some((o) => roles.get(o.id) === role && Math.hypot(o.x - b.x, o.z - b.z) < 30)) continue;
      roles.set(b.id, role);
      placed++;
    }
  }
  for (const b of houses) if (!roles.has(b.id)) roles.set(b.id, 'home');

  // --- props and work spots in front of each special building
  for (const b of houses) {
    const role = roles.get(b.id)!;
    const L = side(b);
    const door = front(b, b.depth / 2 + 0.8);
    if (role === 'home' || role === 'keep') {
      homes.push({ x: door.x, z: door.z, yaw: b.rotationY + Math.PI, activity: 'idle' });
      continue;
    }
    const at = (fwd: number, lat: number) => {
      const p = front(b, b.depth / 2 + fwd);
      return { x: p.x + L.x * lat, z: p.z + L.z * lat };
    };
    const outward = b.rotationY; // facing away from the building
    const inward = b.rotationY + Math.PI; // facing the building
    switch (role) {
      case 'tavern': {
        props.push({ kind: 'tavern_sign', ...at(0.3, b.width / 2 - 0.6), rot: outward });
        props.push({ kind: 'barrel', ...at(0.8, -b.width / 2 + 0.8), rot: 0 }, { kind: 'barrel', ...at(1.6, -b.width / 2 + 0.7), rot: 0 });
        for (const lat of [-2.4, 2.4]) {
          const c = at(3.6, lat);
          props.push({ kind: 'table', ...c, rot: outward });
          for (const fwd of [-0.95, 0.95]) {
            const bench = at(3.6 + fwd, lat);
            props.push({ kind: 'bench', ...bench, rot: outward });
            for (const l2 of [-0.55, 0.55]) {
              const s = at(3.6 + fwd, lat + l2);
              seats.push({ x: s.x, z: s.z, yaw: yawTo(s.x, s.z, c.x, c.z), activity: 'sit' });
            }
          }
          const serve = at(3.6, lat + 1.4);
          spots.innkeeper.push({ ...serve, yaw: yawTo(serve.x, serve.z, c.x, c.z), activity: 'serve' });
        }
        spots.innkeeper.push({ ...at(1.2, 0), yaw: outward, activity: 'idle' });
        break;
      }
      case 'forge': {
        props.push({ kind: 'forge_sign', ...at(0.3, b.width / 2 - 0.6), rot: outward });
        props.push({ kind: 'furnace', ...at(1.3, -b.width / 2 + 1.6), rot: outward });
        const anvil = at(2.6, 0.6);
        props.push({ kind: 'anvil', ...anvil, rot: outward + Math.PI / 2 });
        props.push({ kind: 'weapon_rack', ...at(0.5, b.width / 2 - 1.6), rot: outward });
        props.push({ kind: 'grindstone', ...at(2.4, b.width / 2 - 1.2), rot: outward });
        const stand = at(2.6, -0.15);
        spots.blacksmith.push({ ...stand, yaw: yawTo(stand.x, stand.z, anvil.x, anvil.z), activity: 'hammer' });
        const grind = at(3.4, b.width / 2 - 1.2);
        spots.blacksmith.push({ ...grind, yaw: inward, activity: 'tend' });
        break;
      }
      case 'temple': {
        const altar = at(3, 0);
        props.push({ kind: 'altar', ...altar, rot: outward }, { kind: 'statue', ...at(1.2, -b.width / 2 + 1.2), rot: outward }, { kind: 'statue', ...at(1.2, b.width / 2 - 1.2), rot: outward });
        const p = at(4.4, 0);
        spots.priest.push({ ...p, yaw: inward, activity: 'pray' });
        for (const lat of [-1.6, 1.6]) spots.villager.push({ ...at(5.6, lat), yaw: inward, activity: 'pray' });
        break;
      }
      case 'barracks': {
        props.push({ kind: 'weapon_rack', ...at(0.5, -b.width / 2 + 1.4), rot: outward });
        for (const lat of [-2.2, 2.2]) {
          const d = at(4.2, lat);
          props.push({ kind: 'dummy', ...d, rot: inward });
          const s = at(5.3, lat);
          spots.guard.push({ ...s, yaw: yawTo(s.x, s.z, d.x, d.z), activity: 'train' });
        }
        break;
      }
      case 'shop': {
        props.push({ kind: 'shop_sign', ...at(0.3, b.width / 2 - 0.6), rot: outward });
        props.push({ kind: 'crates', ...at(1.0, -1.6), rot: outward }, { kind: 'barrel', ...at(1.0, 1.6), rot: 0 });
        spots.merchant.push({ ...at(1.6, 0), yaw: outward, activity: 'sell' });
        spots.villager.push({ ...at(3.4, rng.range(-1, 1)), yaw: inward, activity: 'idle' });
        break;
      }
    }
  }

  // --- market stalls: a merchant behind each counter, shoppers in front
  for (const st of townStalls(t, seed)) {
    const fx = Math.sin(st.rot);
    const fz = Math.cos(st.rot);
    spots.merchant.push({ x: st.x - fx * 0.4, z: st.z - fz * 0.4, yaw: st.rot, activity: 'sell' });
    spots.villager.push({ x: st.x + fx * 1.9, z: st.z + fz * 1.9, yaw: st.rot + Math.PI, activity: 'idle' });
  }

  // --- two guards in front of the palace gate
  if (palace) for (const s of [-1, 1]) spots.guard.push({ ...palacePoint(palace, s * 5, palace.outline[0][1] + 4.5), yaw: palace.rotationY ?? 0, activity: 'guard' });

  // --- gates and guards
  const gates: TownLife['gates'] = [];
  const walls = townWalls(t);
  if (walls && hasWall(t)) {
    const R = wallRadius(t);
    for (const g of walls.gates) {
      const a = g.rot;
      const inner = { x: t.x + Math.sin(a) * (R - 7), z: t.z + Math.cos(a) * (R - 7) };
      const outer = { x: t.x + Math.sin(a) * (R + 9), z: t.z + Math.cos(a) * (R + 9) };
      gates.push({ inner, outer, angle: a });
      // two guards at each gate, just inside, facing out
      for (const s of [-1, 1]) {
        const off = s * 4;
        spots.guard.push({ x: inner.x + Math.cos(a) * off + Math.sin(a) * 2, z: inner.z - Math.sin(a) * off + Math.cos(a) * 2, yaw: a, activity: 'guard' });
      }
    }
  }

  // --- farms: a barn and a fenced pen beside each field, farmers in the rows, herders in the pens
  const farms: Farm[] = [];
  const fields = townFarms(t, seed).fields;
  const stock: AnimalKind[] = info.style === 'orc' ? ['pig', 'pig', 'chicken'] : info.style === 'elf' ? ['sheep', 'sheep', 'chicken'] : ['cow', 'sheep', 'pig', 'chicken'];
  fields.forEach((f, i) => {
    const c = Math.cos(f.rot);
    const s = Math.sin(f.rot);
    const toWorld = (lx: number, lz: number) => ({ x: f.x + lx * c + lz * s, z: f.z - lx * s + lz * c });
    // farmers: points along the crop rows
    for (let k = 0; k < 4; k++) {
      const p = toWorld(rng.range(-f.width / 2 + 3, f.width / 2 - 3), rng.range(-f.depth / 2 + 3, f.depth / 2 - 3));
      spots.farmer.push({ ...p, yaw: f.rot + (k % 2 ? 0 : Math.PI), activity: 'hoe' });
    }
    props.push({ kind: 'scarecrow', ...toWorld(0, 0), rot: f.rot });
    if (i % 2 === 0) {
      const barn = { ...toWorld(f.width / 2 + 9, -f.depth / 4), rot: f.rot - Math.PI / 2, w: 10, d: 8 };
      const pen = { ...toWorld(f.width / 2 + 9, f.depth / 4 + 3), w: 12, d: 10, rot: f.rot };
      if (getTerrainHeight(barn.x, barn.z, seed) < 0.5 || getTerrainHeight(pen.x, pen.z, seed) < 0.5) return;
      const n = 3 + Math.floor(rng.next() * 4);
      const animals: AnimalKind[] = [];
      for (let k = 0; k < n; k++) animals.push(rng.pick(stock));
      farms.push({ pen, barn, animals, field: f });
      props.push({ kind: 'barn', x: barn.x, z: barn.z, rot: barn.rot, w: barn.w, d: barn.d });
      props.push({ kind: 'fence', x: pen.x, z: pen.z, rot: pen.rot, w: pen.w, d: pen.d });
      const hay = toWorld(f.width / 2 + 3, -f.depth / 4 - 6);
      props.push({ kind: 'haystack', ...hay, rot: rng.range(0, 6) }, { kind: 'trough', x: pen.x, z: pen.z, rot: pen.rot });
      spots.herder.push({ x: pen.x + 2, z: pen.z + 1, yaw: f.rot, activity: 'tend' }, { x: pen.x - 2, z: pen.z - 1, yaw: f.rot + Math.PI, activity: 'tend' });
    }
  });

  // plaza: villagers chat around the well
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + 0.5;
    const r = info.size === 'village' ? 4 : 6;
    spots.villager.push({ x: t.x + Math.sin(a) * r, z: t.z + Math.cos(a) * r, yaw: a + Math.PI, activity: 'idle' });
  }

  const count = (job: JobKind, n: number) => ({ job, count: Math.min(n, Math.max(job === 'villager' || job === 'patron' ? n : 0, spots[job].length)) });
  const population =
    info.size === 'capital'
      ? [count('blacksmith', 2), count('innkeeper', 2), count('patron', 4), count('merchant', 6), count('priest', 1), count('guard', 6), count('villager', 4)]
      : info.size === 'town'
        ? [count('blacksmith', 1), count('innkeeper', 1), count('patron', 2), count('merchant', 3), count('priest', 1), count('guard', 4), count('farmer', 2), count('herder', 1), count('villager', 2)]
        : [count('blacksmith', 1), count('innkeeper', 1), count('patron', 1), count('farmer', 3), count('herder', 1), count('villager', 2)];

  const life: TownLife = { roles, props, spots, seats, homes, farms, gates, population: population.filter((p) => p.count > 0) };
  cache.set(t.id, life);
  return life;
}

/** Solid props: barns. Small props (tables, anvils...) are left walkable on purpose. */
export function lifeColliders(seed: number, onlyLoaded = false): ColliderPrimitive[] {
  const out: ColliderPrimitive[] = [];
  for (const t of TOWNS) {
    if (
      onlyLoaded &&
      terrainData.isActive &&
      !terrainData.getTilesInRadius(t.x, t.z, (t.flatRadius ?? 100) + 220).every(({ tx, tz }) => terrainData.hasTile(tx, tz))
    ) {
      continue;
    }
    for (const p of townLife(t, seed).props) {
      if (p.kind !== 'barn') continue;
      const y = getTerrainHeight(p.x, p.z, seed);
      // ColliderGrid rotates boxes the opposite way to three.js
      out.push({ id: `col_${t.id}_barn_${Math.round(p.x)}`, kind: 'box', x: p.x, y: y + 3.5, z: p.z, halfW: (p.w ?? 10) / 2, halfH: 3.5, halfD: (p.d ?? 8) / 2, rotationY: -p.rot, tag: 'barn' });
    }
  }
  return out;
}

/** True on farm pens and barns (keeps trees away). */
export function isFarmyard(x: number, z: number, seed: number): boolean {
  for (const t of TOWNS) {
    if (Math.abs(x - t.x) > 300 || Math.abs(z - t.z) > 300) continue;
    if (
      terrainData.isActive &&
      !terrainData.getTilesInRadius(t.x, t.z, (t.flatRadius ?? 100) + 220).every(({ tx, tz }) => terrainData.hasTile(tx, tz))
    ) {
      continue;
    }
    if (!townFarms(t, seed).fields.length) continue;
    for (const f of townLife(t, seed).farms) {
      for (const r of [f.pen, { ...f.barn }]) {
        const dx = x - r.x;
        const dz = z - r.z;
        const c = Math.cos(r.rot);
        const s = Math.sin(r.rot);
        if (Math.abs(dx * c - dz * s) < r.w / 2 + 3 && Math.abs(dx * s + dz * c) < r.d / 2 + 3) return true;
      }
    }
  }
  return false;
}
