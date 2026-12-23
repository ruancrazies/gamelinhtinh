/**
 * Browser-only async loader & streamer for Option C terrain data (`apps/client/public/data/terrain/`).
 * Fetches `manifest.json`, `macro.bin.gz` (16 m), and 4 m tiles `t_{tx}_{tz}.bin.gz`,
 * decompresses via native `DecompressionStream('gzip')`, and injects raw ArrayBuffers
 * into pure-TS `packages/shared/src/worldTerrainData.ts`.
 */
import { terrainData, tileKey, type TerrainManifest } from '@shared/worldTerrainData';
import { setActiveRivers, type ResolvedRiver } from '@shared/worldRivers';

export interface ClientTerrainLoadStats {
  macroLoadMs: number;
  macroCompressedBytes: number;
  tilesLoaded: number;
  tilesCompressedBytes: number;
  totalTileLoadMs: number;
  avgTileLoadMs: number;
}

async function fetchGunzip(url: string): Promise<{ raw: ArrayBuffer; compressedBytes: number }> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch terrain data ${url}: HTTP ${res.status}`);
  }
  const buf = await res.arrayBuffer();
  const bytes = new Uint8Array(buf);
  // Check gzip magic header (0x1f 0x8b); if an HTTP proxy already decompressed, return raw buffer directly
  if (bytes.byteLength >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) {
    const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
    const raw = await new Response(stream).arrayBuffer();
    return { raw, compressedBytes: buf.byteLength };
  }
  return { raw: buf, compressedBytes: buf.byteLength };
}

export class TerrainTileLoader {
  private readonly baseUrl: string;
  private manifest: TerrainManifest | null = null;
  private readonly inflight = new Map<string, Promise<void>>();
  private readonly listeners = new Set<(tx: number, tz: number) => void>();

  private macroLoadMs = 0;
  private macroCompressedBytes = 0;
  private tilesLoaded = 0;
  private tilesCompressedBytes = 0;
  private totalTileLoadMs = 0;

  constructor(baseUrl = '/data/terrain') {
    this.baseUrl = baseUrl.replace(/\/$/, '');
  }

  onTileLoaded(fn: (tx: number, tz: number) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  async init(): Promise<TerrainManifest> {
    if (this.manifest && terrainData.isActive) return this.manifest;
    const t0 = performance.now();
    const res = await fetch(`${this.baseUrl}/manifest.json`);
    if (!res.ok) {
      throw new Error(`Failed to fetch terrain manifest (${this.baseUrl}/manifest.json): HTTP ${res.status}`);
    }
    const manifest = (await res.json()) as TerrainManifest;
    const { raw, compressedBytes } = await fetchGunzip(`${this.baseUrl}/${manifest.macroFile}`);
    terrainData.init(manifest, raw);
    if (manifest.riversFile) {
      const rRes = await fetch(`${this.baseUrl}/${manifest.riversFile}`);
      if (rRes.ok) {
        const rivers = (await rRes.json()) as ResolvedRiver[];
        setActiveRivers(rivers);
      }
    } else {
      setActiveRivers(null);
    }
    this.manifest = manifest;
    this.macroLoadMs = Math.round((performance.now() - t0) * 100) / 100;
    this.macroCompressedBytes = compressedBytes;
    return manifest;
  }

  async ensureTile(tx: number, tz: number): Promise<void> {
    const m = this.manifest;
    if (!m) throw new Error('TerrainTileLoader.ensureTile called before init()');
    if (tx < 0 || tz < 0 || tx >= m.tileCols || tz >= m.tileRows) return;
    if (terrainData.hasTile(tx, tz)) return;
    const key = tileKey(tx, tz);
    const existing = this.inflight.get(key);
    if (existing) return existing;

    const fileName = m.tilePattern.replace('{tx}', String(tx)).replace('{tz}', String(tz));
    const t0 = performance.now();
    const p = fetchGunzip(`${this.baseUrl}/${fileName}`)
      .then(({ raw, compressedBytes }) => {
        terrainData.injectTile(tx, tz, raw);
        this.tilesLoaded++;
        this.tilesCompressedBytes += compressedBytes;
        this.totalTileLoadMs += performance.now() - t0;
        for (const fn of this.listeners) fn(tx, tz);
      })
      .finally(() => {
        this.inflight.delete(key);
      });
    this.inflight.set(key, p);
    return p;
  }

  async ensureTilesInRadius(x: number, z: number, radiusMeters: number): Promise<void> {
    const coords = terrainData.getTilesInRadius(x, z, radiusMeters);
    await Promise.all(coords.map(({ tx, tz }) => this.ensureTile(tx, tz)));
  }

  async ensureTilesForPoint(x: number, z: number, marginMeters = 200): Promise<void> {
    await this.ensureTilesInRadius(x, z, marginMeters);
  }

  /** Non-blocking background streaming as the viewer moves through the world. */
  ensureTilesInBackground(x: number, z: number, radiusMeters: number): void {
    const coords = terrainData.getTilesInRadius(x, z, radiusMeters);
    for (const { tx, tz } of coords) {
      if (!terrainData.hasTile(tx, tz)) {
        void this.ensureTile(tx, tz);
      }
    }
  }

  getStats(): ClientTerrainLoadStats {
    return {
      macroLoadMs: this.macroLoadMs,
      macroCompressedBytes: this.macroCompressedBytes,
      tilesLoaded: this.tilesLoaded,
      tilesCompressedBytes: this.tilesCompressedBytes,
      totalTileLoadMs: Math.round(this.totalTileLoadMs * 100) / 100,
      avgTileLoadMs: this.tilesLoaded > 0 ? Math.round((this.totalTileLoadMs / this.tilesLoaded) * 100) / 100 : 0,
    };
  }
}
