/**
 * Phase 6 — mesh landmarks and multi-layer walking surfaces.
 *
 * The world heightfield gives ONE ground height per (x, z). A mesh landmark (floating island, palace, test platform)
 * adds extra layers on top of it: each layer is a local height grid baked from the landmark's glTF by
 * `scripts/buildMeshLandmarks.ts`, with three channels per grid node:
 *   - `walkTop`     — the surface you can stand on (empty where there is none),
 *   - `solidBottom` — the lowest point of the landmark's body at that node,
 *   - `solidTop`    — the highest point of its body at that node.
 * The body [solidBottom, solidTop] is a wall when you walk into it and a ceiling when you jump under it.
 *
 * Gameplay picks the support surface by the actor's feet: the highest layer that is at most `STEP_UP` above the
 * feet, never below the ground. A player under an island and a player on it, at the same (x, z), therefore stand on
 * different surfaces. Everything here is plain TypeScript (no Three.js), so a Node server runs the same code.
 *
 * Landmark rotation `rotationY` follows the Three.js convention (`group.rotation.y`):
 *   world = (lx cos r + lz sin r, ly, -lx sin r + lz cos r) + anchor.
 */
import type { ColliderPrimitive } from './types.ts';

/** Highest rise you can walk up without jumping: a 0.6 m slope probe at the 46° walk limit rises 0.62 m. */
export const STEP_UP = 0.75;

/** Placement of one landmark in the world (gameplay data, lives in `meshLandmarkCatalog.ts`). */
export interface MeshLandmarkPlacement {
  readonly id: string;
  readonly x: number;
  /** Absolute world Y of the landmark's local origin. */
  readonly y: number;
  readonly z: number;
  readonly rotationY: number;
}

/** One baked layer grid, as written to the landmark manifest by `build:landmarks`. */
export interface WalkLayerMeta {
  readonly name: string;
  /** Local-space X/Z of grid node (0, 0). */
  readonly originX: number;
  readonly originZ: number;
  readonly cell: number;
  readonly cols: number;
  readonly rows: number;
  /** Heights are stored as uint16: y = yMin + q * yStep; `EMPTY_Q` = no surface. */
  readonly yMin: number;
  readonly yStep: number;
  /** Byte offset of this layer in the landmark's `.walk.bin` (3 channels of cols * rows uint16 each). */
  readonly byteOffset: number;
}

export const EMPTY_Q = 0xffff;

/** Collider in landmark-local space. `rotationY` uses the Three.js convention. */
export type LocalCollider =
  | { kind: 'box'; name: string; x: number; y: number; z: number; halfW: number; halfH: number; halfD: number; rotationY: number }
  | { kind: 'cylinder'; name: string; x: number; y: number; z: number; radius: number; halfH: number };

export interface MeshLandmarkLod {
  readonly file: string;
  readonly triangles: number;
  readonly bytes: number;
}

/** Asset-derived data for one landmark (`public/data/landmarks/manifest.json`). */
export interface MeshLandmarkAsset {
  readonly id: string;
  readonly boundsMin: readonly [number, number, number];
  readonly boundsMax: readonly [number, number, number];
  /** Smallest vertical gap between two distinct surfaces of the coarsest mesh LOD, for the depth-precision check. */
  readonly minSurfaceGap: number;
  readonly lods: readonly MeshLandmarkLod[];
  readonly walkFile: string | null;
  readonly layers: readonly WalkLayerMeta[];
  readonly colliders: readonly LocalCollider[];
  readonly license: string;
}

export interface MeshLandmarkManifest {
  readonly version: 1;
  readonly landmarks: readonly MeshLandmarkAsset[];
}

interface ActiveLayer {
  readonly meta: WalkLayerMeta;
  readonly walkTop: Uint16Array;
  readonly solidBottom: Uint16Array;
  readonly solidTop: Uint16Array;
}

interface ActiveLandmark {
  readonly placement: MeshLandmarkPlacement;
  readonly asset: MeshLandmarkAsset;
  readonly layers: readonly ActiveLayer[];
  readonly cos: number;
  readonly sin: number;
  /** World-space XZ bounding circle and Y range, for a cheap reject before any grid lookup. */
  readonly cx: number;
  readonly cz: number;
  readonly r: number;
  readonly yMin: number;
  readonly yMax: number;
}

/** One surface found at a world (x, z): absolute world Y values. `walkTop` is NaN where nothing can be stood on. */
export interface LayerSample {
  readonly landmarkId: string;
  readonly walkTop: number;
  readonly solidBottom: number;
  readonly solidTop: number;
}

function decode(q: number, meta: WalkLayerMeta): number {
  return q === EMPTY_Q ? NaN : meta.yMin + q * meta.yStep;
}

/**
 * Bilinear sample of one channel. A point is covered when the grid node nearest to it holds a value; the
 * interpolation then uses only the corners that hold one, so surfaces end half a cell past their last node instead of
 * sloping down to "empty".
 */
function sampleChannel(ch: Uint16Array, meta: WalkLayerMeta, lx: number, lz: number): number {
  const gx = (lx - meta.originX) / meta.cell;
  const gz = (lz - meta.originZ) / meta.cell;
  if (gx < -0.5 || gz < -0.5 || gx > meta.cols - 0.5 || gz > meta.rows - 0.5) return NaN;
  const nx = Math.min(meta.cols - 1, Math.max(0, Math.round(gx)));
  const nz = Math.min(meta.rows - 1, Math.max(0, Math.round(gz)));
  if (ch[nz * meta.cols + nx] === EMPTY_Q) return NaN;
  const x0 = Math.min(meta.cols - 1, Math.max(0, Math.floor(gx)));
  const z0 = Math.min(meta.rows - 1, Math.max(0, Math.floor(gz)));
  const x1 = Math.min(meta.cols - 1, x0 + 1);
  const z1 = Math.min(meta.rows - 1, z0 + 1);
  const fx = Math.min(1, Math.max(0, gx - x0));
  const fz = Math.min(1, Math.max(0, gz - z0));
  let sum = 0;
  let wsum = 0;
  const corner = (ix: number, iz: number, w: number): void => {
    const q = ch[iz * meta.cols + ix];
    if (q === EMPTY_Q || w <= 0) return;
    sum += decode(q, meta) * w;
    wsum += w;
  };
  corner(x0, z0, (1 - fx) * (1 - fz));
  corner(x1, z0, fx * (1 - fz));
  corner(x0, z1, (1 - fx) * fz);
  corner(x1, z1, fx * fz);
  return wsum > 1e-9 ? sum / wsum : decode(ch[nz * meta.cols + nx], meta);
}

/** Local -> world transform of a landmark-space point (Three.js `rotation.y` convention). */
export function landmarkToWorld(p: MeshLandmarkPlacement, lx: number, ly: number, lz: number): { x: number; y: number; z: number } {
  const c = Math.cos(p.rotationY);
  const s = Math.sin(p.rotationY);
  return { x: p.x + lx * c + lz * s, y: p.y + ly, z: p.z - lx * s + lz * c };
}

class MeshLandmarkRegistry {
  private active: ActiveLandmark[] = [];
  private readonly scratch: LayerSample[] = [];

  /** Number of landmarks with live walking layers. Zero means every query is exactly the old 2.5D ground. */
  get count(): number {
    return this.active.length;
  }

  ids(): string[] {
    return this.active.map((a) => a.placement.id);
  }

  /**
   * Makes a landmark's layers and colliders live. `walkBin` is the landmark's `.walk.bin` (null when it has none).
   * Returns the landmark's colliders in world space, for `ColliderGrid.addColliders`.
   */
  activate(placement: MeshLandmarkPlacement, asset: MeshLandmarkAsset, walkBin: ArrayBuffer | Uint8Array | null): ColliderPrimitive[] {
    if (placement.id !== asset.id) throw new Error(`Mesh landmark id mismatch: placement ${placement.id} vs asset ${asset.id}`);
    this.deactivate(placement.id);
    const layers: ActiveLayer[] = [];
    if (asset.layers.length) {
      if (!walkBin) throw new Error(`Mesh landmark ${asset.id} has ${asset.layers.length} walk layers but no walk data was supplied`);
      const bytes = walkBin instanceof Uint8Array ? walkBin : new Uint8Array(walkBin);
      // Copy into an aligned buffer: Node's fs buffers are pooled at arbitrary byte offsets
      const aligned = new Uint8Array(bytes.byteLength);
      aligned.set(bytes);
      for (const meta of asset.layers) {
        const n = meta.cols * meta.rows;
        const need = meta.byteOffset + n * 2 * 3;
        if (need > aligned.byteLength) throw new Error(`Walk data of ${asset.id} is truncated (${aligned.byteLength} < ${need} bytes)`);
        layers.push({
          meta,
          walkTop: new Uint16Array(aligned.buffer, meta.byteOffset, n),
          solidBottom: new Uint16Array(aligned.buffer, meta.byteOffset + n * 2, n),
          solidTop: new Uint16Array(aligned.buffer, meta.byteOffset + n * 4, n),
        });
      }
    }
    const [x0, y0, z0] = asset.boundsMin;
    const [x1, y1, z1] = asset.boundsMax;
    const centre = landmarkToWorld(placement, (x0 + x1) / 2, 0, (z0 + z1) / 2);
    this.active.push({
      placement,
      asset,
      layers,
      cos: Math.cos(placement.rotationY),
      sin: Math.sin(placement.rotationY),
      cx: centre.x,
      cz: centre.z,
      r: Math.hypot(x1 - x0, z1 - z0) / 2 + 0.5,
      yMin: placement.y + y0,
      yMax: placement.y + y1,
    });
    return worldColliders(placement, asset);
  }

  deactivate(id: string): void {
    this.active = this.active.filter((a) => a.placement.id !== id);
  }

  clear(): void {
    this.active = [];
  }

  /**
   * Every landmark surface covering world (x, z), absolute Y. The returned array is reused by the next call.
   */
  samplesAt(x: number, z: number): readonly LayerSample[] {
    const out = this.scratch;
    out.length = 0;
    for (const a of this.active) {
      const dx = x - a.cx;
      const dz = z - a.cz;
      if (dx * dx + dz * dz > a.r * a.r) continue;
      // world -> local: inverse of landmarkToWorld
      const wx = x - a.placement.x;
      const wz = z - a.placement.z;
      const lx = wx * a.cos - wz * a.sin;
      const lz = wx * a.sin + wz * a.cos;
      for (const l of a.layers) {
        const sb = sampleChannel(l.solidBottom, l.meta, lx, lz);
        const wt = sampleChannel(l.walkTop, l.meta, lx, lz);
        if (Number.isNaN(sb) && Number.isNaN(wt)) continue;
        const st = sampleChannel(l.solidTop, l.meta, lx, lz);
        const y = a.placement.y;
        out.push({
          landmarkId: a.placement.id,
          walkTop: y + wt,
          solidBottom: y + (Number.isNaN(sb) ? wt : sb),
          solidTop: y + (Number.isNaN(st) ? wt : Math.max(st, Number.isNaN(wt) ? st : wt)),
        });
      }
    }
    return out;
  }

  /**
   * Height of the surface an actor with feet at `footY` stands on: the highest landmark walk surface no more than
   * `STEP_UP` above the feet, or the ground when that is higher.
   */
  supportHeight(groundY: number, x: number, z: number, footY: number): number {
    if (this.active.length === 0) return groundY;
    let best = groundY;
    for (const s of this.samplesAt(x, z)) {
      if (s.walkTop > best && s.walkTop <= footY + STEP_UP) best = s.walkTop;
    }
    return best;
  }

  /**
   * True when a body of a landmark fills part of the actor's vertical span above the step height at (x, z), i.e.
   * the actor would walk into the landmark's side rather than onto it.
   */
  blocks(x: number, z: number, footY: number, height: number): boolean {
    if (this.active.length === 0) return false;
    for (const s of this.samplesAt(x, z)) {
      if (s.solidTop > footY + STEP_UP && s.solidBottom < footY + height) return true;
    }
    return false;
  }

  /** Lowest landmark underside above the actor's feet at (x, z) (Infinity when open sky). */
  ceiling(x: number, z: number, footY: number): number {
    if (this.active.length === 0) return Infinity;
    let c = Infinity;
    for (const s of this.samplesAt(x, z)) {
      if (s.solidBottom > footY + 0.05 && s.solidBottom < c) c = s.solidBottom;
    }
    return c;
  }
}

/** The process-wide registry: the client fills it from fetched files, Node scripts from disk. */
export const meshLandmarks = new MeshLandmarkRegistry();

/** World-space colliders of a landmark, in `ColliderGrid` conventions (its box `rotationY` turns the other way). */
export function worldColliders(p: MeshLandmarkPlacement, asset: MeshLandmarkAsset): ColliderPrimitive[] {
  return asset.colliders.map((c) => {
    const w = landmarkToWorld(p, c.x, c.y, c.z);
    const id = `col_ml_${asset.id}_${c.name}`;
    if (c.kind === 'cylinder') return { id, kind: 'cylinder', x: w.x, y: w.y, z: w.z, radius: c.radius, halfH: c.halfH, tag: 'mesh_landmark' };
    return {
      id,
      kind: 'box',
      x: w.x,
      y: w.y,
      z: w.z,
      halfW: c.halfW,
      halfH: c.halfH,
      halfD: c.halfD,
      // ColliderGrid rotates local -> world by (x cos - z sin, x sin + z cos): the opposite sense of Three.js
      rotationY: -(p.rotationY + c.rotationY),
      tag: 'mesh_landmark',
    };
  });
}
