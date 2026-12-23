/**
 * Mesh-landmark asset pipeline (Phase 6): `npm run build:landmarks`.
 *
 * Input per landmark, either
 *   - a GLB exported from Blender at `assets-src/landmarks/<id>.glb`, or
 *   - a procedural generator in this file (the Phase 6 test platform).
 * Node naming contract for Blender sources (glTF node names):
 *   LOD0_* / LOD1_* / LOD2_*  visual meshes of each level of detail (LOD0 = most detailed)
 *   WALK_*                    surfaces you can stand on (not drawn); `WALK_<layer>_*` puts it in its own layer
 *   COL_BOX_* / COL_CYL_*     colliders (their mesh's local bounding box / bounding cylinder; not drawn)
 *   DECOR_ prefix after LODk_ (e.g. LOD0_DECOR_rocks) = drawn but never solid
 *
 * Output:
 *   apps/client/public/assets/landmarks/<id>.lod<k>.glb   quantized meshes (KHR_mesh_quantization)
 *   apps/client/public/data/landmarks/<id>.walk.bin       walk / solid layer grids (uint16)
 *   apps/client/public/data/landmarks/manifest.json       bounds, LOD files, layers, colliders, licence
 *
 * Fails when a landmark has no licence row in CREDITS.md, when a LOD exceeds its triangle budget or is not coarser
 * than the previous one, or when a walk layer is missing.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { EMPTY_Q, type LocalCollider, type MeshLandmarkAsset, type MeshLandmarkManifest, type WalkLayerMeta } from '../../../packages/shared/src/meshLandmarks.ts';
import { FLOATING_ISLAND_ID } from '../../../packages/shared/src/floatingIsland.ts';
import { buildCitadelBlockout } from './lib/citadelBlockout.ts';
import { computeFlatNormals, readGlb, writeGlb, type MeshPart, type PbrMaterial } from '../../../packages/shared/scripts/lib/glb.ts';

const ASSET_DIR = resolve('apps/client/public/assets/landmarks');
const DATA_DIR = resolve('apps/client/public/data/landmarks');
const SOURCE_DIR = resolve('assets-src/landmarks');

interface LandmarkSource {
  readonly id: string;
  /** Licence line that must appear (with the id) in CREDITS.md. */
  readonly license: string;
  /** Triangle budget per LOD, most detailed first. */
  readonly lodBudgets: readonly number[];
  /** Walk grid spacing in metres. */
  readonly cell: number;
  readonly build: () => SourceModel;
}

interface SourceModel {
  /** lods[k] = drawn parts of LOD k. Parts whose name contains `DECOR` are never solid. */
  readonly lods: MeshPart[][];
  /** Walk surfaces grouped by layer name. */
  readonly walk: Map<string, MeshPart[]>;
  readonly colliders: LocalCollider[];
}

// ------------------------------------------------------------------------------------------- mesh helpers

class MeshBuilder {
  readonly pos: number[] = [];
  readonly col: number[] = [];
  readonly idx: number[] = [];

  vertex(x: number, y: number, z: number, c: readonly [number, number, number] = [1, 1, 1]): number {
    this.pos.push(x, y, z);
    this.col.push(c[0], c[1], c[2]);
    return this.pos.length / 3 - 1;
  }

  tri(a: number, b: number, c: number): void {
    this.idx.push(a, b, c);
  }

  quad(a: number, b: number, c: number, d: number): void {
    this.idx.push(a, b, c, a, c, d);
  }

  part(name: string, material: PbrMaterial, withColors = true): MeshPart {
    const positions = Float32Array.from(this.pos);
    const indices = Uint32Array.from(this.idx);
    const normals = new Float32Array(positions.length);
    computeFlatNormals(positions, indices, normals);
    return { name, positions, normals, colors: withColors ? Float32Array.from(this.col) : undefined, indices, material };
  }
}

/** Deterministic value noise on a 1D / 2D lattice (no Math.random anywhere in the pipeline). */
function hash(ix: number, iz: number, s: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^ Math.imul(s, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function noise2(x: number, z: number, s: number): number {
  const x0 = Math.floor(x);
  const z0 = Math.floor(z);
  const fx = x - x0;
  const fz = z - z0;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash(x0, z0, s);
  const b = hash(x0 + 1, z0, s);
  const c = hash(x0, z0 + 1, s);
  const d = hash(x0 + 1, z0 + 1, s);
  return (a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz) * 2 - 1;
}

function fbm(x: number, z: number, s: number, oct = 3): number {
  let v = 0;
  let amp = 0.5;
  let f = 1;
  for (let o = 0; o < oct; o++) {
    v += noise2(x * f, z * f, s + o * 17) * amp;
    amp *= 0.5;
    f *= 2.03;
  }
  return v;
}

// ------------------------------------------------------------------------------- the Phase 6 test platform

const PLATFORM_TOP = 8.0;
const RIM_Y = 6.6;
const TIP_Y = 2.6;
const RAMP_EMBED = 1.5;
/** Where the ramp leaves the slab its face sits this far below the slab top (a 2 cm lip, no coplanar overlap). */
const RAMP_JOIN_DROP = 0.02;
const RAMP_LOW_Y = -0.3;
const RAMP_SLOPE_DEG = 24;
const RAMP_HALF_W = 1.8;
const RAMP_THICK = 0.9;

const MAT_TOP: PbrMaterial = { name: 'ml_moss_stone', baseColor: [0.34, 0.35, 0.27], roughness: 0.92, metalness: 0 };
const MAT_UNDER: PbrMaterial = { name: 'ml_underside_rock', baseColor: [0.29, 0.25, 0.21], roughness: 0.95, metalness: 0 };
const MAT_RAMP: PbrMaterial = { name: 'ml_ramp_stone', baseColor: [0.45, 0.42, 0.37], roughness: 0.88, metalness: 0 };
const MAT_PILLAR: PbrMaterial = { name: 'ml_limestone', baseColor: [0.64, 0.6, 0.52], roughness: 0.8, metalness: 0 };

/** Slab outline radius (superellipse 15 x 10 m with a noisy edge) at angle a. */
function slabRadius(a: number): number {
  const c = Math.cos(a);
  const s = Math.sin(a);
  const p = 3.2;
  const r = 1 / Math.pow(Math.pow(Math.abs(c) / 15, p) + Math.pow(Math.abs(s) / 10, p), 1 / p);
  return r * (1 + 0.05 * noise2(c * 1.6 + 3, s * 1.6, 11));
}

function topHeight(x: number, z: number): number {
  return PLATFORM_TOP + 0.03 * fbm(x * 0.4, z * 0.4, 5);
}

interface PlatformLod {
  segs: number;
  topRings: number;
  underRings: number;
  rampSegs: number;
  pillarSegs: number;
  rocks: number;
}

function buildSlab(l: PlatformLod): { top: MeshPart; under: MeshPart } {
  // Top: centre fan + rings to the rim
  const top = new MeshBuilder();
  const mossAt = (x: number, z: number): [number, number, number] => {
    const m = 0.5 + 0.5 * fbm(x * 0.18, z * 0.18, 21);
    return [0.86 + 0.2 * m, 0.92 + 0.16 * m, 0.82 + 0.08 * m];
  };
  const centre = top.vertex(0, topHeight(0, 0), 0, mossAt(0, 0));
  const ring: number[][] = [];
  for (let r = 1; r <= l.topRings; r++) {
    const f = r / l.topRings;
    const row: number[] = [];
    for (let i = 0; i < l.segs; i++) {
      const a = (i / l.segs) * Math.PI * 2;
      const rr = slabRadius(a) * f;
      const x = Math.cos(a) * rr;
      const z = Math.sin(a) * rr;
      row.push(top.vertex(x, topHeight(x, z), z, mossAt(x, z)));
    }
    ring.push(row);
  }
  for (let i = 0; i < l.segs; i++) top.tri(centre, ring[0][(i + 1) % l.segs], ring[0][i]);
  for (let r = 1; r < ring.length; r++) {
    for (let i = 0; i < l.segs; i++) {
      const j = (i + 1) % l.segs;
      top.quad(ring[r - 1][i], ring[r - 1][j], ring[r][j], ring[r][i]);
    }
  }

  // Underside: a lip from the rim down to RIM_Y, then an inverted, rocky cone to the tip
  const under = new MeshBuilder();
  const rows: number[][] = [];
  const rimRow: number[] = [];
  for (let i = 0; i < l.segs; i++) {
    const a = (i / l.segs) * Math.PI * 2;
    const rr = slabRadius(a);
    const x = Math.cos(a) * rr;
    const z = Math.sin(a) * rr;
    rimRow.push(under.vertex(x, topHeight(x, z), z, [1, 1, 1]));
  }
  rows.push(rimRow);
  for (let k = 0; k <= l.underRings; k++) {
    const f = 1 - k / (l.underRings + 1); // radius fraction, 1 at the rim
    const row: number[] = [];
    for (let i = 0; i < l.segs; i++) {
      const a = (i / l.segs) * Math.PI * 2;
      const bump = 1 + 0.09 * fbm(Math.cos(a) * 2.2 + k * 0.7, Math.sin(a) * 2.2, 31);
      const rr = slabRadius(a) * f * (k === 0 ? 1.02 : bump);
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const y = TIP_Y + (RIM_Y - TIP_Y) * Math.pow(f, 0.55) + (k === 0 ? 0 : 0.35 * fbm(ca * 2 + k, sa * 2, 41));
      const strata = 0.85 + 0.25 * (0.5 + 0.5 * Math.sin(y * 3.1 + fbm(ca + k * 0.3, sa, 51) * 2));
      row.push(under.vertex(Math.cos(a) * rr, y, Math.sin(a) * rr, [strata, strata * 0.97, strata * 0.93]));
    }
    rows.push(row);
  }
  const tip = under.vertex(0, TIP_Y - 0.4, 0, [0.8, 0.78, 0.75]);
  for (let r = 1; r < rows.length; r++) {
    for (let i = 0; i < l.segs; i++) {
      const j = (i + 1) % l.segs;
      under.quad(rows[r - 1][i], rows[r - 1][j], rows[r][j], rows[r][i]);
    }
  }
  const last = rows[rows.length - 1];
  for (let i = 0; i < l.segs; i++) under.tri(last[i], last[(i + 1) % l.segs], tip);
  return { top: top.part('slab_top', MAT_TOP), under: under.part('slab_underside', MAT_UNDER) };
}

/** The ramp leaves the slab where the rim crosses the +X axis. */
function rampStartX(): number {
  return slabRadius(0);
}

function rampTopY(x: number): number {
  const t = Math.tan((RAMP_SLOPE_DEG * Math.PI) / 180);
  const join = PLATFORM_TOP - RAMP_JOIN_DROP;
  return Math.max(RAMP_LOW_Y, Math.min(join, join - (x - rampStartX()) * t));
}

function rampEndX(): number {
  return rampStartX() + (PLATFORM_TOP - RAMP_JOIN_DROP - RAMP_LOW_Y) / Math.tan((RAMP_SLOPE_DEG * Math.PI) / 180);
}

/** The ramp as a sloped prism; `topOnly` gives just its walkable face. */
function buildRamp(segs: number, topOnly: boolean): MeshPart {
  const b = new MeshBuilder();
  const xs = [rampStartX() - RAMP_EMBED];
  for (let i = 0; i <= segs; i++) xs.push(rampStartX() + ((rampEndX() - rampStartX()) * i) / segs);
  segs = xs.length - 1;
  const tops: number[][] = [];
  const bots: number[][] = [];
  for (const x of xs) {
    // Inside the slab the face dives 1.2 m below the slab top: no near-coplanar overlap to Z-fight at range
    const y = rampTopY(x) - (x < rampStartX() - 0.01 ? 1.2 : 0);
    const shade = 0.9 + 0.12 * fbm(x * 0.3, 0, 61);
    const c: [number, number, number] = [shade, shade, shade];
    tops.push([b.vertex(x, y, -RAMP_HALF_W, c), b.vertex(x, y, RAMP_HALF_W, c)]);
    if (!topOnly) bots.push([b.vertex(x, y - RAMP_THICK, -RAMP_HALF_W, c), b.vertex(x, y - RAMP_THICK, RAMP_HALF_W, c)]);
  }
  for (let i = 0; i < segs; i++) {
    b.quad(tops[i][0], tops[i][1], tops[i + 1][1], tops[i + 1][0]);
    if (topOnly) continue;
    b.quad(bots[i][0], bots[i + 1][0], bots[i + 1][1], bots[i][1]);
    b.quad(tops[i][0], tops[i + 1][0], bots[i + 1][0], bots[i][0]);
    b.quad(tops[i][1], bots[i][1], bots[i + 1][1], tops[i + 1][1]);
  }
  if (!topOnly) {
    // low end cap (the high end sits inside the slab)
    b.quad(tops[segs][0], tops[segs][1], bots[segs][1], bots[segs][0]);
  }
  return b.part(topOnly ? 'ramp_walk' : 'ramp', MAT_RAMP, !topOnly);
}

const PILLARS: readonly [number, number][] = [[-8, -5], [-8, 5], [7, -5.5], [7, 5.5]];
const PILLAR_R = 0.55;
const PILLAR_H = 3.2;

function buildPillars(segs: number): MeshPart {
  const b = new MeshBuilder();
  for (const [px, pz] of PILLARS) {
    const y0 = topHeight(px, pz) - 0.1;
    const levels = [
      [PILLAR_R * 1.35, y0], [PILLAR_R * 1.35, y0 + 0.3], [PILLAR_R, y0 + 0.42],
      [PILLAR_R * 0.92, y0 + PILLAR_H - 0.45], [PILLAR_R * 1.3, y0 + PILLAR_H - 0.3], [PILLAR_R * 1.3, y0 + PILLAR_H],
    ];
    const rows = levels.map(([r, y]) => {
      const row: number[] = [];
      for (let i = 0; i < segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        row.push(b.vertex(px + Math.cos(a) * r, y, pz + Math.sin(a) * r));
      }
      return row;
    });
    for (let r = 1; r < rows.length; r++) {
      for (let i = 0; i < segs; i++) {
        const j = (i + 1) % segs;
        b.quad(rows[r - 1][i], rows[r][i], rows[r][j], rows[r - 1][j]);
      }
    }
    const cap = b.vertex(px, y0 + PILLAR_H, pz);
    const lastRow = rows[rows.length - 1];
    for (let i = 0; i < segs; i++) b.tri(lastRow[i], cap, lastRow[(i + 1) % segs]);
  }
  // Pillars are solid through their colliders, not through the walk / solid layer grid
  return b.part('DECOR_pillars', MAT_PILLAR, false);
}

/** Small rocks floating around the -X side of the slab (drawn, never solid). */
function buildRocks(count: number, detail: number): MeshPart {
  const b = new MeshBuilder();
  for (let k = 0; k < count; k++) {
    const a = Math.PI * 0.55 + (k / Math.max(1, count - 1)) * Math.PI * 0.9;
    const dist = 19 + 4 * hash(k, 1, 71);
    const cx = Math.cos(a) * dist;
    const cz = Math.sin(a) * dist * 0.8;
    const cy = 4 + 6 * hash(k, 2, 71);
    const rad = 0.8 + 1.2 * hash(k, 3, 71);
    const lat = 3 + detail * 2;
    const lon = 5 + detail * 3;
    const rows: number[][] = [];
    for (let i = 0; i <= lat; i++) {
      const th = (i / lat) * Math.PI;
      const row: number[] = [];
      for (let j = 0; j < lon; j++) {
        const ph = (j / lon) * Math.PI * 2;
        const dx = Math.sin(th) * Math.cos(ph);
        const dy = Math.cos(th);
        const dz = Math.sin(th) * Math.sin(ph);
        const r = rad * (1 + 0.22 * noise2(dx * 2 + k, dz * 2 + dy, 81)) * (dy < 0 ? 1.25 : 0.8);
        row.push(b.vertex(cx + dx * r, cy + dy * r, cz + dz * r, [0.95, 0.92, 0.88]));
      }
      rows.push(row);
    }
    for (let i = 1; i < rows.length; i++) {
      for (let j = 0; j < lon; j++) {
        const jj = (j + 1) % lon;
        b.quad(rows[i - 1][j], rows[i - 1][jj], rows[i][jj], rows[i][j]);
      }
    }
  }
  return b.part('DECOR_rocks', MAT_UNDER);
}

function buildTestPlatform(): SourceModel {
  const lodSpecs: PlatformLod[] = [
    { segs: 96, topRings: 10, underRings: 12, rampSegs: 24, pillarSegs: 20, rocks: 7 },
    { segs: 40, topRings: 4, underRings: 6, rampSegs: 6, pillarSegs: 10, rocks: 7 },
    { segs: 20, topRings: 2, underRings: 3, rampSegs: 2, pillarSegs: 6, rocks: 0 },
  ];
  const lods = lodSpecs.map((l, k) => {
    const slab = buildSlab(l);
    const parts = [slab.top, slab.under, buildRamp(l.rampSegs, false), buildPillars(l.pillarSegs)];
    if (l.rocks > 0) parts.push(buildRocks(l.rocks, 2 - k));
    return parts;
  });
  const fine = buildSlab(lodSpecs[0]);
  const walk = new Map<string, MeshPart[]>([['main', [fine.top, buildRamp(lodSpecs[0].rampSegs, true)]]]);
  const colliders: LocalCollider[] = PILLARS.map(([px, pz], i) => ({
    kind: 'cylinder', name: `pillar_${i}`, x: px, y: topHeight(px, pz) - 0.1 + PILLAR_H / 2, z: pz, radius: PILLAR_R * 1.3, halfH: PILLAR_H / 2,
  }));
  return { lods, walk, colliders };
}

// --------------------------------------------------------------------------------------- Blender sources

function buildFromGlb(id: string): SourceModel {
  const parts = readGlb(readFileSync(join(SOURCE_DIR, `${id}.glb`)));
  const lods: MeshPart[][] = [];
  const walk = new Map<string, MeshPart[]>();
  const colliders: LocalCollider[] = [];
  for (const p of parts) {
    const lod = /^LOD(\d+)_/.exec(p.name);
    if (lod) {
      const k = Number(lod[1]);
      (lods[k] ??= []).push(p);
      continue;
    }
    const w = /^WALK_(?:([A-Za-z0-9]+)_)?/.exec(p.name);
    if (w) {
      const layer = w[1] ?? 'main';
      walk.set(layer, [...(walk.get(layer) ?? []), p]);
      continue;
    }
    const c = /^COL_(BOX|CYL)_(.+)$/.exec(p.name);
    if (c) {
      const min = [Infinity, Infinity, Infinity];
      const max = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < p.positions.length; i++) {
        const k = i % 3;
        min[k] = Math.min(min[k], p.positions[i]);
        max[k] = Math.max(max[k], p.positions[i]);
      }
      const [x, y, z] = [0, 1, 2].map((k) => (min[k] + max[k]) / 2);
      const halfH = (max[1] - min[1]) / 2;
      if (c[1] === 'CYL') colliders.push({ kind: 'cylinder', name: c[2], x, y, z, radius: Math.max(max[0] - min[0], max[2] - min[2]) / 2, halfH });
      else colliders.push({ kind: 'box', name: c[2], x, y, z, halfW: (max[0] - min[0]) / 2, halfH, halfD: (max[2] - min[2]) / 2, rotationY: 0 });
      continue;
    }
    console.warn(`  ! ${id}: node "${p.name}" follows no naming rule (LODk_ / WALK_ / COL_BOX_ / COL_CYL_) and is ignored`);
  }
  return { lods: lods.filter(Boolean), walk, colliders };
}

// ------------------------------------------------------------------------------------- layer rasterizer

interface Grid {
  originX: number;
  originZ: number;
  cols: number;
  rows: number;
  cell: number;
}

/** Calls `hit(index, y)` for every grid node inside every triangle's XZ projection. */
function rasterize(parts: readonly MeshPart[], g: Grid, hit: (i: number, y: number) => void): void {
  for (const p of parts) {
    const P = p.positions;
    for (let t = 0; t < p.indices.length; t += 3) {
      const a = p.indices[t] * 3;
      const b = p.indices[t + 1] * 3;
      const c = p.indices[t + 2] * 3;
      const ax = P[a], az = P[a + 2], bx = P[b], bz = P[b + 2], cx = P[c], cz = P[c + 2];
      const det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      if (Math.abs(det) < 1e-12) continue; // vertical triangle: seen edge-on from above
      const i0 = Math.max(0, Math.ceil((Math.min(ax, bx, cx) - g.originX) / g.cell));
      const i1 = Math.min(g.cols - 1, Math.floor((Math.max(ax, bx, cx) - g.originX) / g.cell));
      const j0 = Math.max(0, Math.ceil((Math.min(az, bz, cz) - g.originZ) / g.cell));
      const j1 = Math.min(g.rows - 1, Math.floor((Math.max(az, bz, cz) - g.originZ) / g.cell));
      for (let j = j0; j <= j1; j++) {
        const z = g.originZ + j * g.cell;
        for (let i = i0; i <= i1; i++) {
          const x = g.originX + i * g.cell;
          const w0 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / det;
          const w1 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / det;
          const w2 = 1 - w0 - w1;
          const e = -1e-6;
          if (w0 < e || w1 < e || w2 < e) continue;
          hit(j * g.cols + i, w0 * P[a + 1] + w1 * P[b + 1] + w2 * P[c + 1]);
        }
      }
    }
  }
}

function boundsOf(parts: readonly MeshPart[]): { min: [number, number, number]; max: [number, number, number] } {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const p of parts) {
    for (let i = 0; i < p.positions.length; i++) {
      const k = i % 3;
      if (p.positions[i] < min[k]) min[k] = p.positions[i];
      if (p.positions[i] > max[k]) max[k] = p.positions[i];
    }
  }
  return { min, max };
}

function triangles(parts: readonly MeshPart[]): number {
  return parts.reduce((n, p) => n + p.indices.length / 3, 0);
}

interface SurfaceGapReport {
  readonly gap: number;
  readonly axis: 'X' | 'Y' | 'Z';
  readonly at: readonly [number, number, number];
  readonly parts: readonly [string, string];
}

/**
 * Smallest gap between two distinct overlapping surfaces of `parts`, measured along all three axes:
 *   - Y (vertical: overlapping decks, roofs, cliff crust & underside)
 *   - X and Z (horizontal: parallel standing walls, recessed windows, trim bands, piers)
 *
 * Samples on a 1 m grid per projection plane and ignores edge-on triangles (`|n[axis]| < 0.25`).
 * A gap counts only when it also holds at the four neighbouring grid nodes (a real overlap area that can Z-fight,
 * not a 1D line where two surfaces meet at an angle). Coplanar faces (`d <= 2 cm`) from two distinct parts facing
 * the same direction are flagged immediately as `0.001 m`.
 */
function minSurfaceGap3D(parts: readonly MeshPart[]): SurfaceGapReport {
  const b = boundsOf(parts);
  const axes: readonly { name: 'X' | 'Y' | 'Z'; a: 0 | 1 | 2; u: 0 | 1 | 2; v: 0 | 1 | 2 }[] = [
    { name: 'Y', a: 1, u: 0, v: 2 },
    { name: 'X', a: 0, u: 2, v: 1 },
    { name: 'Z', a: 2, u: 0, v: 1 },
  ];

  let best: SurfaceGapReport = { gap: Infinity, axis: 'Y', at: [0, 0, 0], parts: ['', ''] };

  for (const ax of axes) {
    const originU = Math.floor(b.min[ax.u]);
    const originV = Math.floor(b.min[ax.v]);
    const cols = Math.ceil(b.max[ax.u] - originU) + 1;
    const rows = Math.ceil(b.max[ax.v] - originV) + 1;
    const cell = 1;
    const n = cols * rows;
    // Compact parallel arrays per cell: store encoded hits as small tuples only where visited
    const hits: Array<Array<{ c: number; s: number; p: number }>> = new Array(n);

    for (let pIdx = 0; pIdx < parts.length; pIdx++) {
      const p = parts[pIdx];
      const P = p.positions;
      const idx = p.indices;
      for (let t = 0; t < idx.length; t += 3) {
        const ia = idx[t] * 3;
        const ib = idx[t + 1] * 3;
        const ic = idx[t + 2] * 3;
        // Face normal to reject grazing/edge-on faces along this axis
        const e1x = P[ib] - P[ia], e1y = P[ib + 1] - P[ia + 1], e1z = P[ib + 2] - P[ia + 2];
        const e2x = P[ic] - P[ia], e2y = P[ic + 1] - P[ia + 1], e2z = P[ic + 2] - P[ia + 2];
        const nx = e1y * e2z - e1z * e2y;
        const ny = e1z * e2x - e1x * e2z;
        const nz = e1x * e2y - e1y * e2x;
        const nLen = Math.hypot(nx, ny, nz);
        if (nLen < 1e-10) continue;
        const nAxis = (ax.a === 0 ? nx : ax.a === 1 ? ny : nz) / nLen;
        if (Math.abs(nAxis) < 0.25) continue;
        const sign = nAxis > 0 ? 1 : -1;

        const au = P[ia + ax.u], av = P[ia + ax.v];
        const bu = P[ib + ax.u], bv = P[ib + ax.v];
        const cu = P[ic + ax.u], cv = P[ic + ax.v];
        const det = (bv - cv) * (au - cu) + (cu - bu) * (av - cv);
        if (Math.abs(det) < 1e-12) continue;
        const i0 = Math.max(0, Math.ceil((Math.min(au, bu, cu) - originU) / cell));
        const i1 = Math.min(cols - 1, Math.floor((Math.max(au, bu, cu) - originU) / cell));
        const j0 = Math.max(0, Math.ceil((Math.min(av, bv, cv) - originV) / cell));
        const j1 = Math.min(rows - 1, Math.floor((Math.max(av, bv, cv) - originV) / cell));
        const ac = P[ia + ax.a], bc = P[ib + ax.a], cc = P[ic + ax.a];
        for (let j = j0; j <= j1; j++) {
          const v = originV + j * cell;
          const rowOff = j * cols;
          for (let i = i0; i <= i1; i++) {
            const u = originU + i * cell;
            const w0 = ((bv - cv) * (u - cu) + (cu - bu) * (v - cv)) / det;
            const w1 = ((cv - av) * (u - cu) + (au - cu) * (v - cv)) / det;
            const w2 = 1 - w0 - w1;
            if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) continue;
            const k = rowOff + i;
            let list = hits[k];
            if (!list) {
              list = [];
              hits[k] = list;
            }
            list.push({ c: w0 * ac + w1 * bc + w2 * cc, s: sign, p: pIdx });
          }
        }
      }
    }

    const nodeGap = new Float32Array(n).fill(Infinity);
    const nodeCoord = new Float32Array(n);
    const nodePairA = new Int16Array(n).fill(-1);
    const nodePairB = new Int16Array(n).fill(-1);

    for (let idx = 0; idx < n; idx++) {
      const h = hits[idx];
      if (!h || h.length < 2) continue;
      h.sort((p, q) => p.c - q.c);
      let gap = Infinity;
      let bestC = 0;
      let pa = -1;
      let pb = -1;
      for (let k = 1; k < h.length; k++) {
        const raw = h[k].c - h[k - 1].c;
        const samePart = h[k].p === h[k - 1].p;
        const sameSign = h[k].s === h[k - 1].s;
        // On horizontal axes (X/Z), two back-to-back opposite-facing faces of the SAME closed solid
        // (h[k-1].s < 0 && h[k].s > 0, e.g. the pointed apex of a spire, gable roof or rock fang) are
        // strictly backface-culled against each other and cannot Z-fight. Every other pair — same-facing
        // overlays, cross-part overlaps, narrow facing air gaps, and all vertical (Y) thicknesses — is checked.
        if (ax.name !== 'Y' && samePart && h[k - 1].s < 0 && h[k].s > 0) continue;
        let d = raw;
        if (raw <= 0.02) {
          // Shared edge/vertex inside the same part is ignored; distinct parts facing the same direction
          // at <= 2 cm are genuine coplanar Z-fighting.
          if (!samePart && sameSign) d = 0.001;
          else continue;
        }
        if (d < gap) {
          gap = d;
          bestC = 0.5 * (h[k].c + h[k - 1].c);
          pa = h[k - 1].p;
          pb = h[k].p;
        }
      }
      nodeGap[idx] = gap;
      nodeCoord[idx] = bestC;
      nodePairA[idx] = pa;
      nodePairB[idx] = pb;
    }

    const worstList: SurfaceGapReport[] = [];
    for (let j = 1; j < rows - 1; j++) {
      const rowOff = j * cols;
      for (let i = 1; i < cols - 1; i++) {
        const k = rowOff + i;
        const area = Math.max(nodeGap[k], nodeGap[k - 1], nodeGap[k + 1], nodeGap[k - cols], nodeGap[k + cols]);
        if (area < 3.5 && process.env.GAP_DEBUG === '1') {
          const at: [number, number, number] = [0, 0, 0];
          at[ax.u] = originU + i * cell;
          at[ax.v] = originV + j * cell;
          at[ax.a] = nodeCoord[k];
          worstList.push({
            gap: area,
            axis: ax.name,
            at,
            parts: [
              nodePairA[k] >= 0 ? parts[nodePairA[k]].name : '',
              nodePairB[k] >= 0 ? parts[nodePairB[k]].name : '',
            ],
          });
        }
        if (area < best.gap) {
          const at: [number, number, number] = [0, 0, 0];
          at[ax.u] = originU + i * cell;
          at[ax.v] = originV + j * cell;
          at[ax.a] = nodeCoord[k];
          best = {
            gap: area,
            axis: ax.name,
            at,
            parts: [
              nodePairA[k] >= 0 ? parts[nodePairA[k]].name : '',
              nodePairB[k] >= 0 ? parts[nodePairB[k]].name : '',
            ],
          };
        }
      }
    }
    if (process.env.GAP_DEBUG === '1' && worstList.length > 0) {
      worstList.sort((a, b) => a.gap - b.gap);
      const shown: SurfaceGapReport[] = [];
      for (const w of worstList) {
        if (shown.some((s) => Math.hypot(s.at[0] - w.at[0], s.at[1] - w.at[1], s.at[2] - w.at[2]) < 12)) continue;
        shown.push(w);
        if (shown.length >= 10) break;
      }
      for (const s of shown) {
        console.log(`    [gap ${s.axis}] ${s.gap.toFixed(3)} m @ (${s.at.map((v) => v.toFixed(1)).join(',')}) ${s.parts[0]} vs ${s.parts[1]}`);
      }
    }
  }

  return best;
}

function buildLayers(model: SourceModel, cell: number): { metas: WalkLayerMeta[]; bin: Buffer } {
  const solidParts = model.lods[0].filter((p) => !p.name.includes('DECOR'));
  const metas: WalkLayerMeta[] = [];
  const chunks: Buffer[] = [];
  let offset = 0;
  for (const [name, walkParts] of model.walk) {
    const b = boundsOf(walkParts);
    const sb = boundsOf(solidParts);
    const minX = Math.min(b.min[0], sb.min[0]);
    const maxX = Math.max(b.max[0], sb.max[0]);
    const minZ = Math.min(b.min[2], sb.min[2]);
    const maxZ = Math.max(b.max[2], sb.max[2]);
    const g: Grid = {
      originX: Math.floor(minX / cell) * cell,
      originZ: Math.floor(minZ / cell) * cell,
      cell,
      cols: 0,
      rows: 0,
    };
    g.cols = Math.ceil((maxX - g.originX) / cell) + 1;
    g.rows = Math.ceil((maxZ - g.originZ) / cell) + 1;
    const n = g.cols * g.rows;
    const walkTop = new Float64Array(n).fill(NaN);
    const solidBottom = new Float64Array(n).fill(NaN);
    const solidTop = new Float64Array(n).fill(NaN);
    rasterize(walkParts, g, (i, y) => {
      if (Number.isNaN(walkTop[i]) || y > walkTop[i]) walkTop[i] = y;
    });
    rasterize(solidParts, g, (i, y) => {
      if (Number.isNaN(solidBottom[i]) || y < solidBottom[i]) solidBottom[i] = y;
      if (Number.isNaN(solidTop[i]) || y > solidTop[i]) solidTop[i] = y;
    });
    let yMin = Infinity;
    let yMax = -Infinity;
    for (const ch of [walkTop, solidBottom, solidTop]) {
      for (const v of ch) {
        if (Number.isNaN(v)) continue;
        yMin = Math.min(yMin, v);
        yMax = Math.max(yMax, v);
      }
    }
    if (!Number.isFinite(yMin)) throw new Error(`walk layer "${name}" covers no grid node`);
    const yStep = Math.max((yMax - yMin) / 65534, 0.0005);
    const buf = Buffer.alloc(n * 2 * 3);
    [walkTop, solidBottom, solidTop].forEach((ch, c) => {
      for (let i = 0; i < n; i++) {
        const v = ch[i];
        buf.writeUInt16LE(Number.isNaN(v) ? EMPTY_Q : Math.min(65534, Math.max(0, Math.round((v - yMin) / yStep))), (c * n + i) * 2);
      }
    });
    metas.push({ name, originX: g.originX, originZ: g.originZ, cell, cols: g.cols, rows: g.rows, yMin, yStep, byteOffset: offset });
    chunks.push(buf);
    offset += buf.byteLength;
  }
  return { metas, bin: Buffer.concat(chunks) };
}

// ---------------------------------------------------------------------------------------------- main

const SOURCES: readonly LandmarkSource[] = [
  {
    id: 'phase6_test_platform',
    license: 'CC0 1.0 Universal',
    lodBudgets: [20000, 6000, 1500],
    cell: 0.5,
    build: buildTestPlatform,
  },
  {
    id: FLOATING_ISLAND_ID,
    license: 'CC0 1.0 Universal',
    lodBudgets: [500000, 150000],
    cell: 2.0,
    build: buildCitadelBlockout,
  },
];

function main(): void {
  mkdirSync(ASSET_DIR, { recursive: true });
  mkdirSync(DATA_DIR, { recursive: true });
  const credits = readFileSync(resolve('CREDITS.md'), 'utf8');
  const landmarks: MeshLandmarkAsset[] = [];
  let failed = false;

  for (const src of SOURCES) {
    const creditLine = credits.split('\n').find((l) => l.includes(`\`${src.id}\``));
    if (!creditLine || !creditLine.includes(src.license)) {
      console.error(`FAIL ${src.id}: CREDITS.md has no row with \`${src.id}\` and licence "${src.license}"`);
      failed = true;
      continue;
    }
    const fromBlender = existsSync(join(SOURCE_DIR, `${src.id}.glb`));
    const model = fromBlender ? buildFromGlb(src.id) : src.build();
    console.log(`${src.id} (${fromBlender ? `assets-src/landmarks/${src.id}.glb` : 'procedural'})`);
    if (model.lods.length === 0) throw new Error(`${src.id}: no LOD meshes`);
    if (model.walk.size === 0) throw new Error(`${src.id}: no WALK surfaces`);

    const lods = model.lods.map((parts, k) => {
      const tris = triangles(parts);
      const budget = src.lodBudgets[k] ?? Infinity;
      if (tris > budget) {
        console.error(`FAIL ${src.id} LOD${k}: ${tris} triangles > budget ${budget}`);
        failed = true;
      }
      if (k > 0 && tris >= triangles(model.lods[k - 1])) {
        console.error(`FAIL ${src.id} LOD${k}: not coarser than LOD${k - 1}`);
        failed = true;
      }
      const file = `${src.id}.lod${k}.glb`;
      const glb = writeGlb(parts);
      writeFileSync(join(ASSET_DIR, file), glb);
      const floatBytes = parts.reduce((n, p) => n + p.positions.length * 4 * 2 + (p.colors ? p.colors.length * 4 : 0) + p.indices.length * 4, 0);
      const gapReport = minSurfaceGap3D(parts);
      const gapVal = Number.isFinite(gapReport.gap) ? Number(gapReport.gap.toFixed(3)) : 999;
      console.log(
        `  LOD${k}: ${tris} tris, ${(glb.byteLength / 1024).toFixed(1)} KB (float32 ${(floatBytes / 1024).toFixed(1)} KB), ` +
        `minGap ${gapVal.toFixed(2)} m [${gapReport.axis} @ (${gapReport.at.map((v) => v.toFixed(1)).join(',')}) ${gapReport.parts[0]} vs ${gapReport.parts[1]}]`,
      );
      return { file, triangles: tris, bytes: glb.byteLength, minSurfaceGap: gapVal };
    });

    const { metas, bin } = buildLayers(model, src.cell);
    const walkFile = `${src.id}.walk.bin`;
    writeFileSync(join(DATA_DIR, walkFile), bin);
    for (const m of metas) console.log(`  walk layer "${m.name}": ${m.cols} x ${m.rows} @ ${m.cell} m, y step ${(m.yStep * 1000).toFixed(2)} mm`);

    const all = model.lods.flat();
    const b = boundsOf(all);
    const coarsestGap = lods[lods.length - 1].minSurfaceGap ?? 0;
    console.log(`  bounds [${b.min.map((v) => v.toFixed(1))}] .. [${b.max.map((v) => v.toFixed(1))}], coarsest LOD min surface gap ${coarsestGap.toFixed(2)} m`);
    landmarks.push({
      id: src.id,
      boundsMin: b.min,
      boundsMax: b.max,
      minSurfaceGap: coarsestGap,
      lods,
      walkFile,
      layers: metas,
      colliders: model.colliders,
      license: src.license,
    });
  }

  const manifest: MeshLandmarkManifest = { version: 1, landmarks };
  writeFileSync(join(DATA_DIR, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  if (failed) process.exit(1);
  console.log(`wrote ${landmarks.length} landmark(s) to apps/client/public/assets/landmarks + apps/client/public/data/landmarks`);
}

main();
