/**
 * Sparse 2D spatial hash grid for server interest management (`apps/server/src/interestGrid.ts`).
 *
 * Only occupied cells are allocated in the map (O(active entities) memory regardless of world size).
 * Cell size is read from `ServerConfig.interestCellSize`.
 */
export interface SpatialItem {
  readonly id: string;
  readonly x: number;
  readonly z: number;
}

export class SparseInterestGrid<T extends SpatialItem> {
  readonly cellSize: number;
  private readonly cells = new Map<string, T[]>();

  constructor(cellSize: number) {
    if (!Number.isFinite(cellSize) || cellSize <= 0) {
      throw new Error(`SparseInterestGrid cellSize must be positive (got ${cellSize})`);
    }
    this.cellSize = cellSize;
  }

  get occupiedCellCount(): number {
    return this.cells.size;
  }

  private cellCoord(v: number): number {
    return Math.floor(v / this.cellSize);
  }

  private cellKey(cx: number, cz: number): string {
    return `${cx},${cz}`;
  }

  clear(): void {
    this.cells.clear();
  }

  insert(item: T): void {
    const key = this.cellKey(this.cellCoord(item.x), this.cellCoord(item.z));
    let bucket = this.cells.get(key);
    if (!bucket) {
      bucket = [];
      this.cells.set(key, bucket);
    }
    bucket.push(item);
  }

  rebuild(items: Iterable<T>): void {
    this.cells.clear();
    for (const item of items) this.insert(item);
  }

  /** Returns all items within circular Euclidean distance `<= radius` of `(x, z)`. */
  queryRadius(x: number, z: number, radius: number): T[] {
    const out: T[] = [];
    if (this.cells.size === 0 || radius < 0) return out;
    const minCx = this.cellCoord(x - radius);
    const maxCx = this.cellCoord(x + radius);
    const minCz = this.cellCoord(z - radius);
    const maxCz = this.cellCoord(z + radius);
    const r2 = radius * radius;

    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const bucket = this.cells.get(this.cellKey(cx, cz));
        if (!bucket) continue;
        for (const item of bucket) {
          const dx = item.x - x;
          const dz = item.z - z;
          if (dx * dx + dz * dz <= r2) out.push(item);
        }
      }
    }
    return out;
  }
}
