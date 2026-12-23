/** Shared mesh-building primitives for Phase 4A foliage, rocks and trees. */
import * as THREE from 'three';

// ---------- Deterministic PRNG & Geometry Merge Utility ----------
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface RawMeshBuilder {
  pos: number[];
  norm: number[];
  uv: number[];
  col: number[];
  idx: number[];
}

export function createBuilder(): RawMeshBuilder {
  return { pos: [], norm: [], uv: [], col: [], idx: [] };
}

export function finalizeBuilder(b: RawMeshBuilder, computeNormals = false): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(b.norm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
  geo.setIndex(b.idx);
  if (computeNormals) {
    geo.computeVertexNormals();
  }
  geo.computeBoundingSphere();
  return geo;
}

export interface AtlasRect {
  u0: number;
  v0: number;
  u1: number;
  v1: number;
}

// Matching apps/client/scripts/buildFoliageTextures.ts (WebGL flipY=true => PNG y=0 is v=1)
export const ATLAS_OAK: AtlasRect = { u0: 0.01, v0: 0.508, u1: 0.492, v1: 0.992 };
export const ATLAS_BIRCH: AtlasRect = { u0: 0.508, v0: 0.508, u1: 0.992, v1: 0.992 };
export const ATLAS_FERN: AtlasRect = { u0: 0.008, v0: 0.008, u1: 0.270, v1: 0.492 };
export const ATLAS_WOOD_GRASS: AtlasRect = { u0: 0.285, v0: 0.008, u1: 0.492, v1: 0.492 };
export const ATLAS_STEPPE_SCRUB: AtlasRect = { u0: 0.508, v0: 0.008, u1: 0.750, v1: 0.492 };
export const ATLAS_STEPPE_GRASS: AtlasRect = { u0: 0.766, v0: 0.008, u1: 0.992, v1: 0.492 };

// Stage 2 atlas (forest2_atlas, 2048x1024, 4 x 2 cells)
const cell2 = (c: number, r: number): AtlasRect => ({
  u0: (c * 512 + 8) / 2048, u1: (c * 512 + 504) / 2048,
  v0: 1 - (r * 512 + 504) / 1024, v1: 1 - (r * 512 + 8) / 1024,
});
export const ATLAS2_SPRUCE = cell2(0, 0);
export const ATLAS2_RAINFOREST = cell2(1, 0);
export const ATLAS2_WILLOW = cell2(2, 0);
export const ATLAS2_MIST_OAK = cell2(3, 0);
export const ATLAS2_REED = cell2(0, 1);
export const ATLAS2_TARO = cell2(1, 1);
export const ATLAS2_MOSS = cell2(2, 1);
export const ATLAS2_SEDGE = cell2(3, 1);

// Stage 4 atlas (dryland_atlas, 1024x1024, 2 x 2 cells)
const cell3 = (c: number, r: number): AtlasRect => ({
  u0: (c * 512 + 8) / 1024, u1: (c * 512 + 504) / 1024,
  v0: 1 - (r * 512 + 504) / 1024, v1: 1 - (r * 512 + 8) / 1024,
});
export const ATLAS3_PALM = cell3(0, 0);
export const ATLAS3_ACACIA = cell3(1, 0);
export const ATLAS3_TWIGS = cell3(0, 1);
export const ATLAS3_SEA_FAN = cell3(1, 1);

export function addTaperedTube(
  dst: RawMeshBuilder,
  points: THREE.Vector3[],
  radii: number[],
  radSegs: number,
  uvVOffset = 0,
  treeHeight = 10,
  mossyTop = false,
): void {
  if (points.length < 2) return;
  const baseV = dst.pos.length / 3;
  const tang = new THREE.Vector3();
  const side = new THREE.Vector3();
  const binorm = new THREE.Vector3();
  const refUp = new THREE.Vector3(0, 1, 0);
  let arcLen = uvVOffset;

  for (let i = 0; i < points.length; i++) {
    if (i > 0) arcLen += points[i].distanceTo(points[i - 1]);
    if (i === 0) tang.copy(points[1]).sub(points[0]).normalize();
    else if (i === points.length - 1) tang.copy(points[i]).sub(points[i - 1]).normalize();
    else tang.copy(points[i + 1]).sub(points[i - 1]).normalize();

    if (Math.abs(tang.dot(refUp)) > 0.94) side.set(1, 0, 0).cross(tang).normalize();
    else side.copy(refUp).cross(tang).normalize();
    binorm.copy(tang).cross(side).normalize();

    const r = radii[i];
    const circ = Math.max(0.4, 2 * Math.PI * r);
    const p = points[i];
    const hNorm = Math.max(0, Math.min(1, p.y / Math.max(1, treeHeight)));

    for (let s = 0; s <= radSegs; s++) {
      const u = s / radSegs;
      const ang = u * Math.PI * 2;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const nx = side.x * ca + binorm.x * sa;
      const ny = side.y * ca + binorm.y * sa;
      const nz = side.z * ca + binorm.z * sa;

      dst.pos.push(p.x + nx * r, p.y + ny * r, p.z + nz * r);
      dst.norm.push(nx, ny, nz);
      dst.uv.push(u * Math.max(1, Math.round(circ / 1.4)), arcLen * 0.45);
      // vColor: r = wind flex (0 at root/ground, scales quadratically up trunk), g = base root AO, b = mossy top mask
      const flex = mossyTop ? 0.0 : hNorm * hNorm;
      const rootAo = mossyTop ? 0.85 : Math.min(1.0, 0.58 + Math.max(0, p.y + 0.3) * 0.25);
      const moss = mossyTop ? Math.max(0, ny) : Math.max(0, 1 - p.y * 0.55) * 0.55;
      dst.col.push(flex, rootAo, moss);
    }
  }

  const stride = radSegs + 1;
  for (let i = 0; i < points.length - 1; i++) {
    for (let s = 0; s < radSegs; s++) {
      const a = baseV + i * stride + s;
      const b = a + 1;
      const c = baseV + (i + 1) * stride + s;
      const d = c + 1;
      dst.idx.push(a, b, c, b, d, c);
    }
  }
}
