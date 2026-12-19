/**
 * Deterministic collision primitives (Box / Cylinder) + sampled heightfield export
 * and capsule-vs-world collision solver usable by both client and future server.
 */
import { LAYOUT_ANCHORS, SCALE_RULES } from './constants.ts';
import { getRiverBankSignedDistance, getTerrainHeight, getWalkableSurfaceHeight } from './terrainMath.ts';
import type {
  CityLayoutData,
  ColliderBox,
  ColliderCylinder,
  ColliderPrimitive,
  CollisionData,
} from './types.ts';

export function buildCollisionData(layout: CityLayoutData, seed: number): CollisionData {
  const colliders: ColliderPrimitive[] = [];

  // 1. Buildings -> OBB boxes
  for (const b of layout.buildings) {
    const h = b.floors * SCALE_RULES.floorHeight + 2.0;
    colliders.push({
      id: `col_${b.id}`,
      kind: 'box',
      x: b.x,
      y: b.y + h * 0.5,
      z: b.z,
      halfW: b.width * 0.5 + 0.15,
      halfH: h * 0.5,
      halfD: b.depth * 0.5 + 0.15,
      rotationY: b.rotationY,
      tag: b.district,
    });
  }

  // 2. Landmarks
  for (const lm of layout.landmarks) {
    if (lm.kind === 'angel_statue') {
      colliders.push({
        id: `col_${lm.id}_base`,
        kind: 'cylinder',
        x: lm.x,
        y: lm.y + 4,
        z: lm.z,
        radius: 3.4,
        halfH: 4,
        tag: 'landmark',
      });
    } else if (lm.kind === 'roundabout_fountain') {
      colliders.push({
        id: `col_${lm.id}`,
        kind: 'cylinder',
        x: lm.x,
        y: lm.y + 1.5,
        z: lm.z,
        radius: 4.5,
        halfH: 1.5,
        tag: 'landmark',
      });
    } else if (lm.kind === 'castle_keep') {
      // Main castle keep body on terrace (leave forecourt open!)
      colliders.push({
        id: `col_${lm.id}_keep`,
        kind: 'box',
        x: lm.x,
        y: lm.y + 16,
        z: lm.z - 16,
        halfW: 26,
        halfH: 16,
        halfD: 18,
        rotationY: 0,
        tag: 'castle',
      });
      // Circular castle precinct outer wall segments leaving south gate opening [-7, +7] open
      const wallR = LAYOUT_ANCHORS.castleRadius - 1;
      const segs = 24;
      for (let i = 0; i < segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const wx = lm.x + Math.sin(a) * wallR;
        const wz = lm.z + Math.cos(a) * wallR;
        // Leave south gate entrance open (around a ≈ 0, wz > lm.z + 50, |wx| < 8)
        if (wz > lm.z + 48 && Math.abs(wx) < 8.5) continue;
        colliders.push({
          id: `col_castle_wall_${i}`,
          kind: 'box',
          x: wx,
          y: lm.y + 4.5,
          z: wz,
          halfW: 8.5,
          halfH: 4.5,
          halfD: 1.8,
          rotationY: a,
          tag: 'castle_wall',
        });
      }
    } else if (lm.kind === 'clock_tower' || lm.kind === 'windmill' || lm.kind === 'rotunda') {
      colliders.push({
        id: `col_${lm.id}`,
        kind: 'cylinder',
        x: lm.x,
        y: lm.y + 8,
        z: lm.z,
        radius: lm.radius ?? 4.2,
        halfH: 8,
        tag: lm.kind,
      });
    } else if (lm.kind === 'duel_arena') {
      // Perimeter ring wall with North and South 5m openings
      const arenaR = lm.radius ?? 15;
      const segs = 16;
      for (let i = 0; i < segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const wx = lm.x + Math.sin(a) * (arenaR + 1.2);
        const wz = lm.z + Math.cos(a) * (arenaR + 1.2);
        if (Math.abs(wx - lm.x) < 4.5) continue; // N & S gates open
        colliders.push({
          id: `col_arena_wall_${i}`,
          kind: 'box',
          x: wx,
          y: lm.y + 1.8,
          z: wz,
          halfW: 3.4,
          halfH: 1.8,
          halfD: 1.4,
          rotationY: a,
          tag: 'duel_arena',
        });
      }
    } else if (lm.kind === 'south_gate') {
      // Left & right gate pillars, leaving 8m center road open
      colliders.push(
        {
          id: `col_${lm.id}_west`,
          kind: 'box',
          x: lm.x - 8.5,
          y: lm.y + 6,
          z: lm.z,
          halfW: 4.0,
          halfH: 6,
          halfD: 3.5,
          rotationY: 0,
          tag: 'south_gate',
        },
        {
          id: `col_${lm.id}_east`,
          kind: 'box',
          x: lm.x + 8.5,
          y: lm.y + 6,
          z: lm.z,
          halfW: 4.0,
          halfH: 6,
          halfD: 3.5,
          rotationY: 0,
          tag: 'south_gate',
        }
      );
    } else if (
      lm.kind === 'vault_bank' ||
      lm.kind === 'guild_hall' ||
      lm.kind === 'guard_barracks' ||
      lm.kind === 'smithy' ||
      lm.kind === 'glass_hall'
    ) {
      const w = lm.width ?? 16;
      const d = lm.depth ?? 14;
      const h = lm.height ?? 10;
      colliders.push({
        id: `col_${lm.id}`,
        kind: 'box',
        x: lm.x,
        y: lm.y + h * 0.5,
        z: lm.z,
        halfW: w * 0.5,
        halfH: h * 0.5,
        halfD: d * 0.5,
        rotationY: lm.rotationY,
        tag: lm.kind,
      });
    }
  }

  // 3. Bridge parapets so players don't walk off bridge sides into water
  const mb = LAYOUT_ANCHORS.mainBridge;
  colliders.push(
    {
      id: 'col_bridge_main_w',
      kind: 'box',
      x: mb.x - mb.width * 0.5 - 0.4,
      y: 1.0,
      z: mb.z,
      halfW: 0.45,
      halfH: 1.6,
      halfD: mb.length * 0.5,
      rotationY: 0,
      tag: 'bridge',
    },
    {
      id: 'col_bridge_main_e',
      kind: 'box',
      x: mb.x + mb.width * 0.5 + 0.4,
      y: 1.0,
      z: mb.z,
      halfW: 0.45,
      halfH: 1.6,
      halfD: mb.length * 0.5,
      rotationY: 0,
      tag: 'bridge',
    }
  );

  const wb = LAYOUT_ANCHORS.westBridge;
  colliders.push(
    {
      id: 'col_bridge_west_n',
      kind: 'box',
      x: wb.x,
      y: 1.3,
      z: wb.z - wb.width * 0.5 - 0.4,
      halfW: wb.length * 0.5,
      halfH: 1.8,
      halfD: 0.45,
      rotationY: 0,
      tag: 'bridge',
    },
    {
      id: 'col_bridge_west_s',
      kind: 'box',
      x: wb.x,
      y: 1.3,
      z: wb.z + wb.width * 0.5 + 0.4,
      halfW: wb.length * 0.5,
      halfH: 1.8,
      halfD: 0.45,
      rotationY: 0,
      tag: 'bridge',
    }
  );

  const eb = LAYOUT_ANCHORS.eastBridge;
  colliders.push(
    {
      id: 'col_bridge_east_n',
      kind: 'box',
      x: eb.x,
      y: 0.9,
      z: eb.z - eb.width * 0.5 - 0.35,
      halfW: eb.length * 0.5,
      halfH: 1.5,
      halfD: 0.35,
      rotationY: 0,
      tag: 'bridge',
    },
    {
      id: 'col_bridge_east_s',
      kind: 'box',
      x: eb.x,
      y: 0.9,
      z: eb.z + eb.width * 0.5 + 0.35,
      halfW: eb.length * 0.5,
      halfH: 1.5,
      halfD: 0.35,
      rotationY: 0,
      tag: 'bridge',
    }
  );

  // 4. Solid Props (stalls, carts, boulders, trees with trunks)
  for (const p of layout.props) {
    if (p.kind === 'market_stall') {
      colliders.push({
        id: `col_${p.id}`,
        kind: 'box',
        x: p.x,
        y: p.y + 1.2,
        z: p.z,
        halfW: 1.9,
        halfH: 1.2,
        halfD: 1.1,
        rotationY: p.rotationY,
        tag: 'prop',
      });
    } else if (p.kind === 'rock_outcrop' || p.kind === 'stone_pile' || p.kind === 'ore_cart' || p.kind === 'horse_cart_parked') {
      colliders.push({
        id: `col_${p.id}`,
        kind: 'cylinder',
        x: p.x,
        y: p.y + 1.0,
        z: p.z,
        radius: 1.4,
        halfH: 1.0,
        tag: 'prop',
      });
    }
  }

  for (const t of layout.trees) {
    colliders.push({
      id: `col_${t.id}`,
      kind: 'cylinder',
      x: t.x,
      y: t.y + 2.0,
      z: t.z,
      radius: 0.45 * t.scale,
      halfH: 2.0,
      tag: 'tree',
    });
  }

  // 5. (Removed) The invisible perimeter walls around the old Hub-only map blocked walking out into the
  //    continent. The world edge is now enforced by TERRAIN_BOUNDS in the player controller.

  // 6. Export simplified 4m-step heightfield for server validation
  const step = 4;
  const minX = -260;
  const maxX = 240;
  const minZ = -350;
  const maxZ = 400;
  const cols = Math.floor((maxX - minX) / step) + 1;
  const rows = Math.floor((maxZ - minZ) / step) + 1;
  const heights: number[] = [];
  for (let r = 0; r < rows; r++) {
    const z = minZ + r * step;
    for (let c = 0; c < cols; c++) {
      const x = minX + c * step;
      heights.push(Number(getWalkableSurfaceHeight(x, z, seed).toFixed(2)));
    }
  }

  return {
    seed,
    colliders,
    heightfield: { minX, maxX, minZ, maxZ, step, cols, rows, heights },
  };
}

/**
 * Spatial hash grid for fast O(1) nearby collider lookup on client and server.
 */
export class ColliderGrid {
  private readonly cellSize = 16;
  private readonly buckets = new Map<string, ColliderPrimitive[]>();
  private readonly registeredIds = new Set<string>();
  /** Moving collider groups (e.g. floating island), tested via a cheap bounding circle before pushout. */
  private readonly dynamicGroups = new Map<string, { colliders: readonly ColliderPrimitive[]; cx: number; cz: number; r: number }>();

  constructor(colliders: ColliderPrimitive[]) {
    this.addColliders(colliders);
  }

  /** Registers or updates a moving collider group (zero re-hashing of static buckets). */
  setDynamicGroup(groupId: string, colliders: readonly ColliderPrimitive[], bounds: { cx: number; cz: number; r: number }): void {
    if (colliders.length === 0) {
      this.dynamicGroups.delete(groupId);
      return;
    }
    this.dynamicGroups.set(groupId, { colliders, cx: bounds.cx, cz: bounds.cz, r: bounds.r });
  }

  /** Removes a moving collider group. */
  removeDynamicGroup(groupId: string): void {
    this.dynamicGroups.delete(groupId);
  }

  /** Incrementally registers colliders (deduplicated by `id`) as 4 m terrain tiles stream in. */
  addColliders(colliders: readonly ColliderPrimitive[]): void {
    for (const c of colliders) {
      if (this.registeredIds.has(c.id)) continue;
      this.registeredIds.add(c.id);
      const r = c.kind === 'cylinder' ? c.radius : Math.hypot(c.halfW, c.halfD);
      const minCX = Math.floor((c.x - r) / this.cellSize);
      const maxCX = Math.floor((c.x + r) / this.cellSize);
      const minCZ = Math.floor((c.z - r) / this.cellSize);
      const maxCZ = Math.floor((c.z + r) / this.cellSize);
      for (let cx = minCX; cx <= maxCX; cx++) {
        for (let cz = minCZ; cz <= maxCZ; cz++) {
          const key = `${cx},${cz}`;
          let list = this.buckets.get(key);
          if (!list) {
            list = [];
            this.buckets.set(key, list);
          }
          list.push(c);
        }
      }
    }
  }

  query(x: number, z: number, radius: number): ColliderPrimitive[] {
    const minCX = Math.floor((x - radius) / this.cellSize);
    const maxCX = Math.floor((x + radius) / this.cellSize);
    const minCZ = Math.floor((z - radius) / this.cellSize);
    const maxCZ = Math.floor((z + radius) / this.cellSize);
    const seen = new Set<string>();
    const out: ColliderPrimitive[] = [];
    for (let cx = minCX; cx <= maxCX; cx++) {
      for (let cz = minCZ; cz <= maxCZ; cz++) {
        const list = this.buckets.get(`${cx},${cz}`);
        if (!list) continue;
        for (const c of list) {
          if (!seen.has(c.id)) {
            seen.add(c.id);
            out.push(c);
          }
        }
      }
    }
    if (this.dynamicGroups.size > 0) {
      for (const g of this.dynamicGroups.values()) {
        const dx = x - g.cx;
        const dz = z - g.cz;
        const limit = g.r + radius;
        if (dx * dx + dz * dz > limit * limit) continue;
        for (const c of g.colliders) {
          if (!seen.has(c.id)) {
            seen.add(c.id);
            out.push(c);
          }
        }
      }
    }
    return out;
  }

  /**
   * Resolves horizontal circle/capsule pushout against OBBs & Cylinders.
   */
  resolveHorizontal(pos: { x: number; y: number; z: number }, radius: number, height: number): void {
    const nearby = this.query(pos.x, pos.z, radius + 2);
    for (let pass = 0; pass < 2; pass++) {
      for (const c of nearby) {
        if (pos.y + height < c.y - c.halfH || pos.y > c.y + c.halfH) continue;
        if (c.kind === 'cylinder') {
          this.pushOutCylinder(pos, radius, c);
        } else {
          this.pushOutBox(pos, radius, c);
        }
      }
    }
  }

  private pushOutCylinder(pos: { x: number; z: number }, radius: number, c: ColliderCylinder): void {
    const dx = pos.x - c.x;
    const dz = pos.z - c.z;
    const dist = Math.hypot(dx, dz);
    const minDist = radius + c.radius;
    if (dist < minDist) {
      if (dist > 0.0001) {
        const push = minDist - dist;
        pos.x += (dx / dist) * push;
        pos.z += (dz / dist) * push;
      } else {
        pos.z += minDist;
      }
    }
  }

  private pushOutBox(pos: { x: number; z: number }, radius: number, b: ColliderBox): void {
    const cos = Math.cos(-b.rotationY);
    const sin = Math.sin(-b.rotationY);
    const dx = pos.x - b.x;
    const dz = pos.z - b.z;
    // Local space
    const lx = dx * cos - dz * sin;
    const lz = dx * sin + dz * cos;

    const clampedX = Math.max(-b.halfW, Math.min(b.halfW, lx));
    const clampedZ = Math.max(-b.halfD, Math.min(b.halfD, lz));
    const diffX = lx - clampedX;
    const diffZ = lz - clampedZ;
    const distSq = diffX * diffX + diffZ * diffZ;

    if (distSq < radius * radius) {
      let pushLX = 0;
      let pushLZ = 0;
      if (distSq > 0.00001) {
        const dist = Math.sqrt(distSq);
        const push = radius - dist;
        pushLX = (diffX / dist) * push;
        pushLZ = (diffZ / dist) * push;
      } else {
        // Center is inside box -> push along shallowest axis
        const ox = b.halfW - Math.abs(lx) + radius;
        const oz = b.halfD - Math.abs(lz) + radius;
        if (ox < oz) {
          pushLX = lx >= 0 ? ox : -ox;
        } else {
          pushLZ = lz >= 0 ? oz : -oz;
        }
      }
      // Rotate back to world space
      const wCos = Math.cos(b.rotationY);
      const wSin = Math.sin(b.rotationY);
      pos.x += pushLX * wCos - pushLZ * wSin;
      pos.z += pushLX * wSin + pushLZ * wCos;
    }
  }
}

/**
 * Finds nearest dry bank coordinate if a player falls into deep water or out of bounds.
 */
export function findNearestSafeBank(x: number, z: number, seed: number): { x: number; y: number; z: number } {
  const bankDist = getRiverBankSignedDistance(x, z);
  if (bankDist >= 0 && getTerrainHeight(x, z, seed) > -0.8) {
    return { x, y: getWalkableSurfaceHeight(x, z, seed), z };
  }
  // Search concentric rings for nearest dry walkable spot
  for (let r = 4; r <= 60; r += 4) {
    for (let a = 0; a < 16; a++) {
      const ang = (a / 16) * Math.PI * 2;
      const tx = x + Math.cos(ang) * r;
      const tz = z + Math.sin(ang) * r;
      if (getRiverBankSignedDistance(tx, tz) > 2 && getWalkableSurfaceHeight(tx, tz, seed) >= -0.2) {
        return { x: tx, y: getWalkableSurfaceHeight(tx, tz, seed), z: tz };
      }
    }
  }
  return { x: 0, y: 0.2, z: 18 };
}
