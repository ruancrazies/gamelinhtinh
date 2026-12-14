/**
 * Pure TypeScript baked terrain data store (Option C: 4 m tiles + 16 m macro map).
 * Zero Three.js, DOM, or file I/O imports so both browser client and future Node server
 * share identical height/region/moisture sampling via injected ArrayBuffers.
 *
 * CRITICAL CONTRACT:
 * - `sampleGameplayHeight(x, z)` ALWAYS reads from the loaded 4 m tile and THROWS
 *   `TerrainTileMissingError` if that tile is not injected. It NEVER silently falls back
 *   to the 16 m macro map.
 * - `sampleMacroHeight(x, z)` / `sampleVisualHeight(x, z)` are explicitly separated for
 *   the world map UI, minimap, and far visual LOD chunks only.
 */
import type { RegionId } from './regions.ts';

export const TERRAIN_MAGIC = 0x4e525441; // 'ATRN' little-endian
export const TERRAIN_FORMAT_VERSION = 1;
export const TERRAIN_FLAG_DELTA_HEIGHT = 1 << 0;

export interface TerrainManifest {
  version: number;
  seed: number;
  worldScale: number;
  bounds: {
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
  };
  minHeight: number;
  maxHeight: number;
  tileMeters: number;
  tileStep: number;
  macroStep: number;
  tileCols: number;
  tileRows: number;
  regionPalette: RegionId[];
  macroFile: string;
  tilePattern: string;
  /** Optional Phase 1C resolved spline rivers JSON filename (e.g. 'rivers.json'). */
  riversFile?: string;
  /** Precomputed natural height + flatOffset (world m) for each site with `flatRadius`, so `applySites` stays analytic on top of any baked grid. */
  sitePadHeights: Record<string, number>;
  bakedAt: string;
}

export interface DecodedTerrainGrid {
  width: number;
  height: number;
  stepMeters: number;
  heights: Uint16Array;
  regionIndices: Uint8Array;
  moisture: Uint8Array;
}

export class TerrainTileMissingError extends Error {
  readonly tx: number;
  readonly tz: number;
  readonly worldX: number;
  readonly worldZ: number;

  constructor(tx: number, tz: number, x: number, z: number) {
    super(
      `TerrainTileMissingError: 4m tile (${tx}, ${tz}) required for gameplay query at (${x.toFixed(1)}, ${z.toFixed(1)}) is not loaded. ` +
        `Load the required tile before spawn/teleport/query; gameplay never falls back to the 16m macro map.`,
    );
    this.name = 'TerrainTileMissingError';
    this.tx = tx;
    this.tz = tz;
    this.worldX = x;
    this.worldZ = z;
  }
}

/** Encodes a terrain grid into the compact binary format (row-delta uint16 heights + uint8 region + uint8 moisture). */
export function encodeTerrainGrid(grid: DecodedTerrainGrid): Uint8Array {
  const count = grid.width * grid.height;
  const byteLength = 16 + count * 4;
  const out = new Uint8Array(byteLength);
  const dv = new DataView(out.buffer, out.byteOffset, out.byteLength);

  dv.setUint32(0, TERRAIN_MAGIC, true);
  dv.setUint16(4, TERRAIN_FORMAT_VERSION, true);
  dv.setUint16(6, grid.width, true);
  dv.setUint16(8, grid.height, true);
  dv.setUint16(10, grid.stepMeters, true);
  dv.setUint16(12, TERRAIN_FLAG_DELTA_HEIGHT, true);
  dv.setUint16(14, 0, true);

  // Row-delta encode uint16 heights (wraps mod 65536, lossless, boosts gzip ratio ~3-5x)
  let off = 16;
  const w = grid.width;
  const h = grid.height;
  for (let r = 0; r < h; r++) {
    let prev = 0;
    const rowBase = r * w;
    for (let c = 0; c < w; c++) {
      const val = grid.heights[rowBase + c];
      const delta = (val - prev) & 0xffff;
      prev = val;
      dv.setUint16(off, delta, true);
      off += 2;
    }
  }

  out.set(grid.regionIndices, off);
  off += count;
  out.set(grid.moisture, off);
  return out;
}

/** Decodes an uncompressed ATRN binary buffer into typed arrays (pure TS, no DOM/Node deps). */
export function decodeTerrainGrid(buffer: ArrayBuffer | Uint8Array): DecodedTerrainGrid {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (bytes.byteLength < 16) throw new Error('Invalid terrain buffer: shorter than 16-byte header');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = dv.getUint32(0, true);
  if (magic !== TERRAIN_MAGIC) {
    throw new Error(`Invalid terrain buffer magic: 0x${magic.toString(16)}`);
  }
  const version = dv.getUint16(4, true);
  if (version !== TERRAIN_FORMAT_VERSION) {
    throw new Error(`Unsupported terrain format version: ${version}`);
  }
  const width = dv.getUint16(6, true);
  const height = dv.getUint16(8, true);
  const stepMeters = dv.getUint16(10, true);
  const flags = dv.getUint16(12, true);
  const count = width * height;
  const expected = 16 + count * 4;
  if (bytes.byteLength !== expected) {
    throw new Error(`Invalid terrain buffer size: got ${bytes.byteLength}, expected ${expected}`);
  }

  const heights = new Uint16Array(count);
  const deltaEncoded = (flags & TERRAIN_FLAG_DELTA_HEIGHT) !== 0;
  let off = 16;
  if (deltaEncoded) {
    for (let r = 0; r < height; r++) {
      let acc = 0;
      const rowBase = r * width;
      for (let c = 0; c < width; c++) {
        acc = (acc + dv.getUint16(off, true)) & 0xffff;
        heights[rowBase + c] = acc;
        off += 2;
      }
    }
  } else {
    for (let i = 0; i < count; i++) {
      heights[i] = dv.getUint16(off, true);
      off += 2;
    }
  }

  const regionIndices = new Uint8Array(count);
  regionIndices.set(bytes.subarray(off, off + count));
  off += count;

  const moisture = new Uint8Array(count);
  moisture.set(bytes.subarray(off, off + count));

  return { width, height, stepMeters, heights, regionIndices, moisture };
}

export function quantizeHeight(h: number, minH: number, maxH: number): number {
  const t = Math.max(0, Math.min(1, (h - minH) / (maxH - minH)));
  return Math.round(t * 65535);
}

export function unquantizeHeight(q: number, minH: number, maxH: number): number {
  return minH + (q / 65535) * (maxH - minH);
}

function sampleGridBilinearHeight(
  grid: DecodedTerrainGrid,
  localX: number,
  localZ: number,
  minH: number,
  maxH: number,
): number {
  const fx = Math.max(0, Math.min(grid.width - 1, localX / grid.stepMeters));
  const fz = Math.max(0, Math.min(grid.height - 1, localZ / grid.stepMeters));
  const x0 = Math.floor(fx);
  const z0 = Math.floor(fz);
  const x1 = Math.min(grid.width - 1, x0 + 1);
  const z1 = Math.min(grid.height - 1, z0 + 1);
  const tx = fx - x0;
  const tz = fz - z0;

  const w = grid.width;
  const h00 = grid.heights[z0 * w + x0];
  const h10 = grid.heights[z0 * w + x1];
  const h01 = grid.heights[z1 * w + x0];
  const h11 = grid.heights[z1 * w + x1];

  const top = h00 + (h10 - h00) * tx;
  const bot = h01 + (h11 - h01) * tx;
  const q = top + (bot - top) * tz;
  return unquantizeHeight(q, minH, maxH);
}

function sampleGridNearestRegion(
  grid: DecodedTerrainGrid,
  localX: number,
  localZ: number,
  palette: readonly RegionId[],
): RegionId | null {
  const ix = Math.max(0, Math.min(grid.width - 1, Math.round(localX / grid.stepMeters)));
  const iz = Math.max(0, Math.min(grid.height - 1, Math.round(localZ / grid.stepMeters)));
  const idx = grid.regionIndices[iz * grid.width + ix];
  return idx === 255 ? null : (palette[idx] ?? null);
}

function sampleGridBilinearMoisture(grid: DecodedTerrainGrid, localX: number, localZ: number): number {
  const fx = Math.max(0, Math.min(grid.width - 1, localX / grid.stepMeters));
  const fz = Math.max(0, Math.min(grid.height - 1, localZ / grid.stepMeters));
  const x0 = Math.floor(fx);
  const z0 = Math.floor(fz);
  const x1 = Math.min(grid.width - 1, x0 + 1);
  const z1 = Math.min(grid.height - 1, z0 + 1);
  const tx = fx - x0;
  const tz = fz - z0;
  const w = grid.width;
  const m00 = grid.moisture[z0 * w + x0];
  const m10 = grid.moisture[z0 * w + x1];
  const m01 = grid.moisture[z1 * w + x0];
  const m11 = grid.moisture[z1 * w + x1];
  const top = m00 + (m10 - m00) * tx;
  const bot = m01 + (m11 - m01) * tx;
  return (top + (bot - top) * tz) / 255;
}

export function tileKey(tx: number, tz: number): string {
  return `${tx},${tz}`;
}

export class TerrainDataStore {
  private manifest: TerrainManifest | null = null;
  private macro: DecodedTerrainGrid | null = null;
  private readonly tiles = new Map<string, DecodedTerrainGrid>();

  get isActive(): boolean {
    return this.manifest !== null && this.macro !== null;
  }

  getManifest(): TerrainManifest | null {
    return this.manifest;
  }

  get loadedTileCount(): number {
    return this.tiles.size;
  }

  init(manifest: TerrainManifest, macroBuffer: ArrayBuffer | Uint8Array): void {
    this.manifest = manifest;
    this.macro = decodeTerrainGrid(macroBuffer);
    this.tiles.clear();
  }

  reset(): void {
    this.manifest = null;
    this.macro = null;
    this.tiles.clear();
  }

  injectTile(tx: number, tz: number, buffer: ArrayBuffer | Uint8Array): void {
    if (!this.manifest) throw new Error('TerrainDataStore.injectTile called before init()');
    this.tiles.set(tileKey(tx, tz), decodeTerrainGrid(buffer));
  }

  hasTile(tx: number, tz: number): boolean {
    return this.tiles.has(tileKey(tx, tz));
  }

  getTileCoords(x: number, z: number): { tx: number; tz: number } {
    const m = this.manifest;
    if (!m) throw new Error('TerrainDataStore not initialized');
    const cx = Math.max(m.bounds.minX, Math.min(m.bounds.maxX - 1e-4, x));
    const cz = Math.max(m.bounds.minZ, Math.min(m.bounds.maxZ - 1e-4, z));
    const tx = Math.max(0, Math.min(m.tileCols - 1, Math.floor((cx - m.bounds.minX) / m.tileMeters)));
    const tz = Math.max(0, Math.min(m.tileRows - 1, Math.floor((cz - m.bounds.minZ) / m.tileMeters)));
    return { tx, tz };
  }

  hasTileAtWorld(x: number, z: number): boolean {
    if (!this.manifest) return false;
    const { tx, tz } = this.getTileCoords(x, z);
    return this.tiles.has(tileKey(tx, tz));
  }

  getTilesInBox(minX: number, maxX: number, minZ: number, maxZ: number): Array<{ tx: number; tz: number }> {
    const m = this.manifest;
    if (!m) return [];
    const a = this.getTileCoords(minX, minZ);
    const b = this.getTileCoords(maxX, maxZ);
    const out: Array<{ tx: number; tz: number }> = [];
    for (let tz = a.tz; tz <= b.tz; tz++) {
      for (let tx = a.tx; tx <= b.tx; tx++) {
        out.push({ tx, tz });
      }
    }
    return out;
  }

  getTilesInRadius(x: number, z: number, radius: number): Array<{ tx: number; tz: number }> {
    return this.getTilesInBox(x - radius, x + radius, z - radius, z + radius);
  }

  /**
   * STRICT gameplay height query from the 4 m tile grid.
   * Throws `TerrainTileMissingError` if the required 4 m tile is not loaded.
   * NEVER silently falls back to the 16 m macro map.
   */
  sampleGameplayHeight(x: number, z: number): number {
    const m = this.manifest;
    if (!m) throw new Error('TerrainDataStore not initialized');
    const { tx, tz } = this.getTileCoords(x, z);
    const tile = this.tiles.get(tileKey(tx, tz));
    if (!tile) {
      throw new TerrainTileMissingError(tx, tz, x, z);
    }
    const originX = m.bounds.minX + tx * m.tileMeters;
    const originZ = m.bounds.minZ + tz * m.tileMeters;
    return sampleGridBilinearHeight(tile, x - originX, z - originZ, m.minHeight, m.maxHeight);
  }

  /** STRICT gameplay region query from the 4 m tile grid (throws if tile not loaded). */
  sampleGameplayRegion(x: number, z: number): RegionId | null {
    const m = this.manifest;
    if (!m) throw new Error('TerrainDataStore not initialized');
    const { tx, tz } = this.getTileCoords(x, z);
    const tile = this.tiles.get(tileKey(tx, tz));
    if (!tile) {
      throw new TerrainTileMissingError(tx, tz, x, z);
    }
    const originX = m.bounds.minX + tx * m.tileMeters;
    const originZ = m.bounds.minZ + tz * m.tileMeters;
    return sampleGridNearestRegion(tile, x - originX, z - originZ, m.regionPalette);
  }

  /** STRICT moisture query (0..1) from the 4 m tile grid (throws if tile not loaded). */
  sampleGameplayMoisture(x: number, z: number): number {
    const m = this.manifest;
    if (!m) throw new Error('TerrainDataStore not initialized');
    const { tx, tz } = this.getTileCoords(x, z);
    const tile = this.tiles.get(tileKey(tx, tz));
    if (!tile) {
      throw new TerrainTileMissingError(tx, tz, x, z);
    }
    const originX = m.bounds.minX + tx * m.tileMeters;
    const originZ = m.bounds.minZ + tz * m.tileMeters;
    return sampleGridBilinearMoisture(tile, x - originX, z - originZ);
  }

  /**
   * EXPLICIT 16 m macro map height query — ONLY for world map UI, minimap, and far visual LODs.
   * Must NEVER be called by gameplay (player, NPC, collider, spawn, road, server).
   */
  sampleMacroHeight(x: number, z: number): number {
    const m = this.manifest;
    if (!m || !this.macro) throw new Error('TerrainDataStore macro map not initialized');
    return sampleGridBilinearHeight(this.macro, x - m.bounds.minX, z - m.bounds.minZ, m.minHeight, m.maxHeight);
  }

  /** EXPLICIT 16 m macro map region query — ONLY for world map UI, minimap, and far visuals. */
  sampleMacroRegion(x: number, z: number): RegionId | null {
    const m = this.manifest;
    if (!m || !this.macro) throw new Error('TerrainDataStore macro map not initialized');
    return sampleGridNearestRegion(this.macro, x - m.bounds.minX, z - m.bounds.minZ, m.regionPalette);
  }

  /**
   * Visual-only height query: uses 4 m tile when loaded, otherwise explicitly falls back to 16 m macro.
   * For far terrain chunk meshes and minimap/worldmap only — NEVER gameplay.
   */
  sampleVisualHeight(x: number, z: number): number {
    const m = this.manifest;
    if (!m || !this.macro) throw new Error('TerrainDataStore not initialized');
    const { tx, tz } = this.getTileCoords(x, z);
    const tile = this.tiles.get(tileKey(tx, tz));
    if (tile) {
      const originX = m.bounds.minX + tx * m.tileMeters;
      const originZ = m.bounds.minZ + tz * m.tileMeters;
      return sampleGridBilinearHeight(tile, x - originX, z - originZ, m.minHeight, m.maxHeight);
    }
    return this.sampleMacroHeight(x, z);
  }

  /** Precomputed site pad elevation (world m) from manifest if available. */
  getSitePadHeight(siteId: string): number | undefined {
    return this.manifest?.sitePadHeights[siteId];
  }
}

/** Shared singleton terrain data store injected by client loader or Node/server loader. */
export const terrainData = new TerrainDataStore();
