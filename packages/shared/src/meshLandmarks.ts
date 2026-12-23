/**
 * Phase 6 — mesh landmarks and multi-layer walking surfaces.
 *
 * The world heightfield gives ONE ground height per (x, z). A mesh landmark (floating island, palace, test platform)
 * adds extra layers on top of it: each layer is a local height grid baked from the landmark's glTF by
 * `apps/client/scripts/buildMeshLandmarks.ts`, with three channels per grid node:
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
import { sampleSurface, type Surface, type SurfaceSample } from './structures.ts';
import type { ColliderPrimitive } from './types.ts';

/** Highest rise you can walk up without jumping: a 0.6 m slope probe at the 46° walk limit rises 0.62 m. */
export const STEP_UP = 0.75;

/** Pose of a landmark in world space (`rotationY` follows the Three.js `group.rotation.y` convention). */
export interface LandmarkPose {
  readonly x: number;
  /** Absolute world Y of the landmark's local origin. */
  readonly y: number;
  readonly z: number;
  readonly rotationY: number;
}

/** Deterministic pose evaluator for moving landmarks (pure function of seed and world time in seconds). */
export type LandmarkPoseFn = (seed: number, worldTimeSeconds: number) => LandmarkPose;

/** Optional map of per-landmark pose overrides (`landmarkId -> pose`) for stateless / point-in-time queries. */
export type LandmarkPoseMap = Readonly<Record<string, LandmarkPose>>;

/** Placement of one landmark in the world (gameplay data, lives in `meshLandmarkCatalog.ts`). */
export interface MeshLandmarkPlacement extends LandmarkPose {
  readonly id: string;
  /** When set, the landmark moves over time according to this pure function. */
  readonly poseAt?: LandmarkPoseFn;
}

/** Result of a support query: surface elevation plus the landmark providing it (`null` = terrain / bridge). */
export interface SupportSurface {
  readonly y: number;
  readonly landmarkId: string | null;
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
  /** Smallest 3D (X/Y/Z) gap between distinct overlapping surfaces in this LOD, for per-LOD depth-precision checks. */
  readonly minSurfaceGap?: number;
}

/** Asset-derived data for one landmark (`apps/client/public/data/landmarks/manifest.json`). */
export interface MeshLandmarkAsset {
  readonly id: string;
  readonly boundsMin: readonly [number, number, number];
  readonly boundsMax: readonly [number, number, number];
  /** Smallest 3D gap between two distinct surfaces of the coarsest mesh LOD, for the depth-precision check. */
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
  readonly poseAt?: LandmarkPoseFn;
  readonly localCentreX: number;
  readonly localCentreZ: number;
  pose: LandmarkPose;
  prevPose: LandmarkPose;
  poseTime: number;
  prevPoseTime: number;
  cos: number;
  sin: number;
  /** World-space XZ bounding circle and Y range, for a cheap reject before any grid lookup. */
  cx: number;
  cz: number;
  readonly r: number;
  yMin: number;
  yMax: number;
  /** Mutable world-space colliders kept in sync in-place for dynamic landmarks (zero per-frame alloc). */
  readonly dynamicColliders: ColliderPrimitive[] | null;
}

/** One surface found at a world (x, z): absolute world Y values. `walkTop` is NaN where nothing can be stood on. */
export interface LayerSample {
  /** `null` for region structures (stairs, decks, cave roofs): they never move, so they count as ground. */
  readonly landmarkId: string | null;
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
export function landmarkToWorld(p: LandmarkPose, lx: number, ly: number, lz: number): { x: number; y: number; z: number } {
  const c = Math.cos(p.rotationY);
  const s = Math.sin(p.rotationY);
  return { x: p.x + lx * c + lz * s, y: p.y + ly, z: p.z - lx * s + lz * c };
}

/** World -> local inverse of `landmarkToWorld`. */
export function worldToLandmark(p: LandmarkPose, wx: number, wy: number, wz: number): { x: number; y: number; z: number } {
  const c = Math.cos(p.rotationY);
  const s = Math.sin(p.rotationY);
  const dx = wx - p.x;
  const dz = wz - p.z;
  return { x: dx * c - dz * s, y: wy - p.y, z: dx * s + dz * c };
}

/** Minimal interface satisfied by `ColliderGrid` for syncing dynamic landmark colliders. */
export interface DynamicColliderSink {
  setDynamicGroup(groupId: string, colliders: readonly ColliderPrimitive[], bounds: { cx: number; cz: number; r: number }): void;
  removeDynamicGroup(groupId: string): void;
}

function writeWorldCollider(out: ColliderPrimitive, p: LandmarkPose, c: LocalCollider): void {
  const w = landmarkToWorld(p, c.x, c.y, c.z);
  out.x = w.x;
  out.y = w.y;
  out.z = w.z;
  if (out.kind === 'box' && c.kind === 'box') {
    // ColliderGrid rotates local -> world by (x cos - z sin, x sin + z cos): the opposite sense of Three.js
    out.rotationY = -(p.rotationY + c.rotationY);
  }
}

class MeshLandmarkRegistry {
  private active: ActiveLandmark[] = [];
  private readonly scratch: LayerSample[] = [];
  /** Region structures (structures.ts): analytic surfaces hashed by 32 m cell. */
  private readonly surfaceCells = new Map<number, Surface[]>();
  private readonly surfaceIds = new Set<string>();
  private readonly surfaceScratch: SurfaceSample[] = [];

  /** Number of landmarks with live walking layers. Zero (and no structure surfaces) means every query is exactly the 2.5D ground. */
  get count(): number {
    return this.active.length;
  }

  /** Is there anything here besides the 2.5D ground? */
  private get empty(): boolean {
    return this.active.length === 0 && this.surfaceIds.size === 0;
  }

  /** Adds static walking surfaces of region structures (deduplicated by id). */
  addSurfaces(surfaces: readonly Surface[]): void {
    for (const s of surfaces) {
      if (this.surfaceIds.has(s.id)) continue;
      this.surfaceIds.add(s.id);
      for (let cx = Math.floor((s.cx - s.r) / 32); cx <= Math.floor((s.cx + s.r) / 32); cx++) {
        for (let cz = Math.floor((s.cz - s.r) / 32); cz <= Math.floor((s.cz + s.r) / 32); cz++) {
          const key = cx * 65536 + cz;
          const list = this.surfaceCells.get(key);
          if (list) list.push(s);
          else this.surfaceCells.set(key, [s]);
        }
      }
    }
  }

  /** Number of active landmarks that have a dynamic `poseAt` function. */
  get dynamicCount(): number {
    let n = 0;
    for (const a of this.active) if (a.poseAt) n++;
    return n;
  }

  ids(): string[] {
    return this.active.map((a) => a.placement.id);
  }

  /**
   * Makes a landmark's layers and colliders live. `walkBin` is the landmark's `.walk.bin` (null when it has none).
   * Returns the landmark's colliders in world space, for `ColliderGrid.addColliders` (static) or
   * `ColliderGrid.setDynamicGroup` (dynamic).
   */
  activate(
    placement: MeshLandmarkPlacement,
    asset: MeshLandmarkAsset,
    walkBin: ArrayBuffer | Uint8Array | null,
    initialPose?: LandmarkPose,
  ): ColliderPrimitive[] {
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
    const localCentreX = (x0 + x1) / 2;
    const localCentreZ = (z0 + z1) / 2;
    const pose: LandmarkPose = initialPose
      ? { x: initialPose.x, y: initialPose.y, z: initialPose.z, rotationY: initialPose.rotationY }
      : { x: placement.x, y: placement.y, z: placement.z, rotationY: placement.rotationY };
    const centre = landmarkToWorld(pose, localCentreX, 0, localCentreZ);
    const dynamic = !!placement.poseAt;
    const colliders = worldColliders(placement, asset, pose);
    this.active.push({
      placement,
      asset,
      layers,
      poseAt: placement.poseAt,
      localCentreX,
      localCentreZ,
      pose,
      prevPose: pose,
      poseTime: NaN,
      prevPoseTime: NaN,
      cos: Math.cos(pose.rotationY),
      sin: Math.sin(pose.rotationY),
      cx: centre.x,
      cz: centre.z,
      r: Math.hypot(x1 - x0, z1 - z0) / 2 + 0.5,
      yMin: pose.y + y0,
      yMax: pose.y + y1,
      dynamicColliders: dynamic ? colliders : null,
    });
    return colliders;
  }

  deactivate(id: string): void {
    this.active = this.active.filter((a) => a.placement.id !== id);
  }

  clear(): void {
    this.active = [];
    this.surfaceCells.clear();
    this.surfaceIds.clear();
  }

  private find(id: string): ActiveLandmark | undefined {
    for (const a of this.active) if (a.placement.id === id) return a;
    return undefined;
  }

  /** Current pose of an active landmark. */
  poseOf(id: string): LandmarkPose | undefined {
    return this.find(id)?.pose;
  }

  /** Read-only access to an active landmark's baked walk layers (e.g. for rendering the on-island mini-map). */
  walkLayersOf(id: string): readonly { readonly meta: WalkLayerMeta; readonly walkTop: Uint16Array }[] | undefined {
    return this.find(id)?.layers;
  }

  /** Pose of an active landmark before its most recent `setPose` / `updateDynamic` call. */
  prevPoseOf(id: string): LandmarkPose | undefined {
    return this.find(id)?.prevPose;
  }

  /** Elapsed world-clock seconds between `prevPose` and `pose` (0 when unknown or frozen). */
  poseStepDt(id: string): number {
    const a = this.find(id);
    if (!a || !Number.isFinite(a.poseTime) || !Number.isFinite(a.prevPoseTime)) return 0;
    const dt = a.poseTime - a.prevPoseTime;
    return dt > 0 ? dt : 0;
  }

  /** True when the active landmark has a dynamic `poseAt` function. */
  isDynamic(id: string): boolean {
    return !!this.find(id)?.poseAt;
  }

  /** World XZ bounding circle of an active landmark at its current pose. */
  boundsOf(id: string): { cx: number; cz: number; r: number } | undefined {
    const a = this.find(id);
    return a ? { cx: a.cx, cz: a.cz, r: a.r } : undefined;
  }

  /**
   * Updates one active landmark to `pose`, saving the previous pose for rider carry and updating its
   * cached bounds and dynamic colliders in place. Pass `resetDelta = true` on teleports / time jumps.
   */
  setPose(id: string, pose: LandmarkPose, resetDelta = false, timeSeconds?: number): boolean {
    const a = this.find(id);
    if (!a) return false;
    const next: LandmarkPose = { x: pose.x, y: pose.y, z: pose.z, rotationY: pose.rotationY };
    a.prevPose = resetDelta ? next : a.pose;
    a.pose = next;
    if (timeSeconds !== undefined) {
      a.prevPoseTime = resetDelta ? timeSeconds : (Number.isFinite(a.poseTime) ? a.poseTime : timeSeconds);
      a.poseTime = timeSeconds;
    } else {
      a.prevPoseTime = NaN;
      a.poseTime = NaN;
    }
    a.cos = Math.cos(next.rotationY);
    a.sin = Math.sin(next.rotationY);
    const centre = landmarkToWorld(next, a.localCentreX, 0, a.localCentreZ);
    a.cx = centre.x;
    a.cz = centre.z;
    a.yMin = next.y + a.asset.boundsMin[1];
    a.yMax = next.y + a.asset.boundsMax[1];
    if (a.dynamicColliders) {
      const local = a.asset.colliders;
      for (let i = 0; i < local.length; i++) writeWorldCollider(a.dynamicColliders[i], next, local[i]);
    }
    return true;
  }

  /**
   * Evaluates every active dynamic landmark (`poseAt`) at `(seed, worldTimeSeconds)` and optionally
   * refreshes its dynamic group in `colliders`. Returns true when at least one dynamic landmark exists.
   */
  updateDynamic(seed: number, worldTimeSeconds: number, colliders?: DynamicColliderSink | null, resetDelta = false): boolean {
    let any = false;
    for (const a of this.active) {
      if (!a.poseAt) continue;
      any = true;
      const next = a.poseAt(seed, worldTimeSeconds);
      this.setPose(a.placement.id, next, resetDelta, worldTimeSeconds);
      if (colliders && a.dynamicColliders) {
        colliders.setDynamicGroup(a.placement.id, a.dynamicColliders, { cx: a.cx, cz: a.cz, r: a.r });
      }
    }
    return any;
  }

  /** World colliders of an active landmark at its current pose (or an explicit `poseOverride`). */
  worldCollidersOf(id: string, poseOverride?: LandmarkPose): ColliderPrimitive[] {
    const a = this.find(id);
    if (!a) return [];
    return worldColliders(a.placement, a.asset, poseOverride ?? a.pose);
  }

  /**
   * Every landmark surface covering world (x, z), absolute Y. The returned array is reused by the next call.
   * Pass `poses` to evaluate one or more landmarks at an explicit pose without mutating registry state.
   */
  samplesAt(x: number, z: number, poses?: LandmarkPoseMap): readonly LayerSample[] {
    const out = this.scratch;
    out.length = 0;
    for (const a of this.active) {
      const override = poses?.[a.placement.id];
      let px: number;
      let py: number;
      let pz: number;
      let cos: number;
      let sin: number;
      let cx: number;
      let cz: number;
      if (override) {
        px = override.x;
        py = override.y;
        pz = override.z;
        cos = Math.cos(override.rotationY);
        sin = Math.sin(override.rotationY);
        cx = px + a.localCentreX * cos + a.localCentreZ * sin;
        cz = pz - a.localCentreX * sin + a.localCentreZ * cos;
      } else {
        px = a.pose.x;
        py = a.pose.y;
        pz = a.pose.z;
        cos = a.cos;
        sin = a.sin;
        cx = a.cx;
        cz = a.cz;
      }
      const dx = x - cx;
      const dz = z - cz;
      if (dx * dx + dz * dz > a.r * a.r) continue;
      // world -> local: inverse of landmarkToWorld
      const wx = x - px;
      const wz = z - pz;
      const lx = wx * cos - wz * sin;
      const lz = wx * sin + wz * cos;
      for (const l of a.layers) {
        const sb = sampleChannel(l.solidBottom, l.meta, lx, lz);
        const wt = sampleChannel(l.walkTop, l.meta, lx, lz);
        if (Number.isNaN(sb) && Number.isNaN(wt)) continue;
        const st = sampleChannel(l.solidTop, l.meta, lx, lz);
        out.push({
          landmarkId: a.placement.id,
          walkTop: py + wt,
          solidBottom: py + (Number.isNaN(sb) ? wt : sb),
          solidTop: py + (Number.isNaN(st) ? wt : Math.max(st, Number.isNaN(wt) ? st : wt)),
        });
      }
    }
    const near = this.surfaceCells.size ? this.surfaceCells.get(Math.floor(x / 32) * 65536 + Math.floor(z / 32)) : undefined;
    if (near) {
      const hits = this.surfaceScratch;
      hits.length = 0;
      for (const s of near) sampleSurface(s, x, z, hits);
      for (const h of hits) out.push({ landmarkId: null, walkTop: h.stand ? h.top : NaN, solidBottom: h.bottom, solidTop: h.top });
    }
    return out;
  }

  /**
   * Surface an actor with feet at `footY` stands on: the highest landmark walk surface no more than
   * `STEP_UP` above the feet, or the ground when that is higher (`landmarkId: null`).
   */
  supportSurface(groundY: number, x: number, z: number, footY: number, poses?: LandmarkPoseMap): SupportSurface {
    if (this.empty) return { y: groundY, landmarkId: null };
    let best = groundY;
    let landmarkId: string | null = null;
    for (const s of this.samplesAt(x, z, poses)) {
      if (s.walkTop > best && s.walkTop <= footY + STEP_UP) {
        best = s.walkTop;
        landmarkId = s.landmarkId;
      }
    }
    return { y: best, landmarkId };
  }

  /**
   * Height of the surface an actor with feet at `footY` stands on: the highest landmark walk surface no more than
   * `STEP_UP` above the feet, or the ground when that is higher.
   */
  supportHeight(groundY: number, x: number, z: number, footY: number, poses?: LandmarkPoseMap): number {
    if (this.empty) return groundY;
    return this.supportSurface(groundY, x, z, footY, poses).y;
  }

  /**
   * True when a body of a landmark fills part of the actor's vertical span above the step height at (x, z), i.e.
   * the actor would walk into the landmark's side rather than onto it.
   */
  blocks(x: number, z: number, footY: number, height: number, poses?: LandmarkPoseMap): boolean {
    if (this.active.length === 0) return false;
    for (const s of this.samplesAt(x, z, poses)) {
      if (s.landmarkId === null) continue; // the sides of region structures are colliders
      if (s.solidTop > footY + STEP_UP && s.solidBottom < footY + height) return true;
    }
    return false;
  }

  /** Lowest landmark underside above the actor's feet at (x, z) (Infinity when open sky). */
  ceiling(x: number, z: number, footY: number, poses?: LandmarkPoseMap): number {
    if (this.empty) return Infinity;
    let c = Infinity;
    for (const s of this.samplesAt(x, z, poses)) {
      if (s.solidBottom > footY + 0.05 && s.solidBottom < c) c = s.solidBottom;
    }
    return c;
  }
}

/** The process-wide registry: the client fills it from fetched files, Node scripts from disk. */
export const meshLandmarks = new MeshLandmarkRegistry();

/** World-space colliders of a landmark, in `ColliderGrid` conventions (its box `rotationY` turns the other way). */
export function worldColliders(p: MeshLandmarkPlacement, asset: MeshLandmarkAsset, poseOverride?: LandmarkPose): ColliderPrimitive[] {
  const pose = poseOverride ?? p;
  return asset.colliders.map((c) => {
    const w = landmarkToWorld(pose, c.x, c.y, c.z);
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
      rotationY: -(pose.rotationY + c.rotationY),
      tag: 'mesh_landmark',
    };
  });
}
