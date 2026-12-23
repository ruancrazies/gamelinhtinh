/**
 * Pure deterministic 2D sparse spatial hash grid (`packages/shared/src/spatialGrid.ts`).
 * Pure TypeScript — zero Three.js, zero DOM, zero Node-only APIs, zero `Math.random`.
 *
 * Designed for hot simulation loops (`WorldSim`, `MonsterSim`, `SpellSim`, `PlayerSim`):
 *   - Uses integer cell keys (zero template-string allocations).
 *   - Reuses cell bucket arrays and entry objects across `clear()` calls to minimize GC churn.
 *   - Supports deterministic canonical ordering via `order` index so local queries produce
 *     bit-exact identical traversal/tie-breaking order to full-array scans.
 */

export interface SpatialEntry<T> {
  item: T;
  x: number;
  z: number;
  order: number;
}

const CELL_OFFSET = 65536;
const SPARE_CELLS = 4096;
const CELL_STRIDE = 131072; // supports ±65,536 cells (±3,276 km at 50 m cells)

export class SpatialGrid<T> {
  readonly cellSize: number;
  private readonly invCellSize: number;
  private readonly cells = new Map<number, SpatialEntry<T>[]>();
  private readonly activeBuckets: SpatialEntry<T>[][] = [];
  private readonly entryPool: SpatialEntry<T>[] = [];
  private entryCount = 0;

  constructor(cellSize: number) {
    if (!Number.isFinite(cellSize) || cellSize <= 0) {
      throw new Error(`SpatialGrid cellSize must be positive (got ${cellSize})`);
    }
    this.cellSize = cellSize;
    this.invCellSize = 1 / cellSize;
  }

  get size(): number {
    return this.entryCount;
  }

  clear(): void {
    for (let i = 0; i < this.activeBuckets.length; i++) {
      this.activeBuckets[i].length = 0;
    }
    // Cells are kept for reuse, but not every cell anyone ever crossed: that would grow for weeks.
    if (this.cells.size > SPARE_CELLS + this.activeBuckets.length * 4) this.cells.clear();
    this.activeBuckets.length = 0;
    this.entryCount = 0;
  }

  insert(item: T, x: number, z: number, order = this.entryCount): void {
    const cx = Math.floor(x * this.invCellSize);
    const cz = Math.floor(z * this.invCellSize);
    const key = (cx + CELL_OFFSET) * CELL_STRIDE + (cz + CELL_OFFSET);
    let bucket = this.cells.get(key);
    if (!bucket) {
      bucket = [];
      this.cells.set(key, bucket);
    }
    if (bucket.length === 0) {
      this.activeBuckets.push(bucket);
    }

    let entry: SpatialEntry<T>;
    if (this.entryCount < this.entryPool.length) {
      entry = this.entryPool[this.entryCount];
      entry.item = item;
      entry.x = x;
      entry.z = z;
      entry.order = order;
    } else {
      entry = { item, x, z, order };
      this.entryPool.push(entry);
    }
    this.entryCount++;
    bucket.push(entry);
  }

  /**
   * Returns all items whose `(x, z)` lies within `<= radius` (Euclidean) of `(qx, qz)`.
   * When `ordered` is true, results are sorted by ascending `order` to match full-array scan order.
   */
  queryRadius(qx: number, qz: number, radius: number, ordered = false): T[] {
    if (this.entryCount === 0 || radius < 0) return [];
    const minCx = Math.floor((qx - radius) * this.invCellSize);
    const maxCx = Math.floor((qx + radius) * this.invCellSize);
    const minCz = Math.floor((qz - radius) * this.invCellSize);
    const maxCz = Math.floor((qz + radius) * this.invCellSize);
    const rPad2 = (radius + 1e-6) * (radius + 1e-6);

    if (!ordered) {
      const out: T[] = [];
      for (let cx = minCx; cx <= maxCx; cx++) {
        const rowBase = (cx + CELL_OFFSET) * CELL_STRIDE + CELL_OFFSET;
        for (let cz = minCz; cz <= maxCz; cz++) {
          const bucket = this.cells.get(rowBase + cz);
          if (!bucket || bucket.length === 0) continue;
          for (let i = 0; i < bucket.length; i++) {
            const e = bucket[i];
            const dx = e.x - qx;
            const dz = e.z - qz;
            if (dx * dx + dz * dz <= rPad2) {
              out.push(e.item);
            }
          }
        }
      }
      return out;
    }

    const hits: SpatialEntry<T>[] = [];
    for (let cx = minCx; cx <= maxCx; cx++) {
      const rowBase = (cx + CELL_OFFSET) * CELL_STRIDE + CELL_OFFSET;
      for (let cz = minCz; cz <= maxCz; cz++) {
        const bucket = this.cells.get(rowBase + cz);
        if (!bucket || bucket.length === 0) continue;
        for (let i = 0; i < bucket.length; i++) {
          const e = bucket[i];
          const dx = e.x - qx;
          const dz = e.z - qz;
          if (dx * dx + dz * dz <= rPad2) {
            hits.push(e);
          }
        }
      }
    }
    if (hits.length > 1) {
      hits.sort((a, b) => a.order - b.order);
    }
    const out: T[] = new Array(hits.length);
    for (let i = 0; i < hits.length; i++) out[i] = hits[i].item;
    return out;
  }

  /**
   * Returns true if at least one item satisfies `Math.hypot(e.x - qx, e.z - qz) <= radius`
   * (or `< radius` when `strict` is true). Early-exits with zero allocations.
   */
  hasWithinRadius(qx: number, qz: number, radius: number, strict = false): boolean {
    if (this.entryCount === 0 || radius < 0) return false;
    const minCx = Math.floor((qx - radius) * this.invCellSize);
    const maxCx = Math.floor((qx + radius) * this.invCellSize);
    const minCz = Math.floor((qz - radius) * this.invCellSize);
    const maxCz = Math.floor((qz + radius) * this.invCellSize);
    const r2Loose = (radius + 1e-4) * (radius + 1e-4);

    for (let cx = minCx; cx <= maxCx; cx++) {
      const rowBase = (cx + CELL_OFFSET) * CELL_STRIDE + CELL_OFFSET;
      for (let cz = minCz; cz <= maxCz; cz++) {
        const bucket = this.cells.get(rowBase + cz);
        if (!bucket || bucket.length === 0) continue;
        for (let i = 0; i < bucket.length; i++) {
          const e = bucket[i];
          const dx = e.x - qx;
          const dz = e.z - qz;
          if (dx * dx + dz * dz > r2Loose) continue;
          const d = Math.hypot(dx, dz);
          if (strict ? d < radius : d <= radius) return true;
        }
      }
    }
    return false;
  }

  /**
   * Finds the nearest item within `radius` (strict `<` if `strict = true`, else `<=`),
   * breaking exact distance ties by smallest `order` to match a linear scan with `if (d < best)`.
   */
  nearestWithinRadius(
    qx: number,
    qz: number,
    radius: number,
    strict = false,
    filter?: (item: T) => boolean,
  ): { item: T; dist: number } | null {
    if (this.entryCount === 0 || radius < 0) return null;
    const minCx = Math.floor((qx - radius) * this.invCellSize);
    const maxCx = Math.floor((qx + radius) * this.invCellSize);
    const minCz = Math.floor((qz - radius) * this.invCellSize);
    const maxCz = Math.floor((qz + radius) * this.invCellSize);
    const r2Loose = (radius + 1e-4) * (radius + 1e-4);

    let bestItem: T | null = null;
    let bestDist = Infinity;
    let bestOrder = Infinity;

    for (let cx = minCx; cx <= maxCx; cx++) {
      const rowBase = (cx + CELL_OFFSET) * CELL_STRIDE + CELL_OFFSET;
      for (let cz = minCz; cz <= maxCz; cz++) {
        const bucket = this.cells.get(rowBase + cz);
        if (!bucket || bucket.length === 0) continue;
        for (let i = 0; i < bucket.length; i++) {
          const e = bucket[i];
          const dx = e.x - qx;
          const dz = e.z - qz;
          if (dx * dx + dz * dz > r2Loose) continue;
          const d = Math.hypot(dx, dz);
          if (strict ? d >= radius : d > radius) continue;
          if (filter && !filter(e.item)) continue;
          if (d < bestDist || (d === bestDist && e.order < bestOrder)) {
            bestDist = d;
            bestItem = e.item;
            bestOrder = e.order;
          }
        }
      }
    }
    return bestItem !== null ? { item: bestItem, dist: bestDist } : null;
  }
}
