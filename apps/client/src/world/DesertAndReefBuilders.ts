/** Phase 4A Stage 4 solid plants: ribbed columnar cacti of [19] and the coral colonies of [6] / [6b]. */
import * as THREE from 'three';
import { createBuilder, finalizeBuilder, mulberry32, type RawMeshBuilder } from './FoliageMeshUtils';

export type TwoLod = 'near' | 'far';

/**
 * Tube along `pts` whose cross-section is modulated by `ribs` pleats. vColor = (crest 0..1, height / refH, tip 0..1).
 * `upright` keeps every ring horizontal, for lathe-like profiles that fold back on themselves.
 */
function addPleatedTube(b: RawMeshBuilder, pts: THREE.Vector3[], radii: number[], segs: number, ribs: number, pleat: number, refH: number, upright = false): void {
  const base = b.pos.length / 3;
  const tan = new THREE.Vector3();
  const side = new THREE.Vector3(1, 0, 0);
  const bin = new THREE.Vector3();
  for (let i = 0; i < pts.length; i++) {
    tan.copy(pts[Math.min(pts.length - 1, i + 1)]).sub(pts[Math.max(0, i - 1)]).normalize();
    if (upright) tan.set(0, 1, 0);
    side.addScaledVector(tan, -side.dot(tan));
    if (side.lengthSq() < 1e-4) side.set(tan.y, -tan.x, 0);
    side.normalize();
    bin.crossVectors(tan, side);
    const tip = i / (pts.length - 1);
    for (let s = 0; s <= segs; s++) {
      const a = (s / segs) * Math.PI * 2;
      const crest = ribs > 0 ? 0.5 + 0.5 * Math.cos(a * ribs) : 0.6;
      const r = radii[i] * (1 - pleat * (1 - crest));
      const nx = side.x * Math.cos(a) + bin.x * Math.sin(a);
      const ny = side.y * Math.cos(a) + bin.y * Math.sin(a);
      const nz = side.z * Math.cos(a) + bin.z * Math.sin(a);
      const p = pts[i];
      b.pos.push(p.x + nx * r, p.y + ny * r, p.z + nz * r);
      b.norm.push(nx, ny, nz);
      b.uv.push(s / segs, tip);
      b.col.push(crest, Math.max(0, Math.min(1, (p.y + ny * r) / refH)), tip);
    }
  }
  const w = segs + 1;
  for (let i = 0; i + 1 < pts.length; i++) {
    for (let s = 0; s < segs; s++) {
      const q = base + i * w + s;
      b.idx.push(q, q + 1, q + w, q + 1, q + w + 1, q + w);
    }
  }
}

const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Rounded column end: radius profile that closes over the last points. */
const domed = (r: number, body: number, cap: number): number[] => [
  ...Array.from({ length: body }, () => r),
  ...Array.from({ length: cap }, (_, i) => r * Math.sqrt(Math.max(0, 1 - ((i + 1) / cap) ** 2))),
];

/** v0 saguaro with two or three raised arms, v1 young column with a barrel cactus at its foot, v2 multi-stem organ pipe. ~3 m at scale 1. */
export function buildCactus(variant: number, lod: TwoLod): THREE.BufferGeometry {
  const b = createBuilder();
  const near = lod === 'near';
  const ribs = near ? 9 : 0;
  const segs = near ? 27 : 6;
  const column = (x: number, z: number, h: number, r: number, lean: number) => {
    const ys = near ? [-0.5, h * 0.3, h * 0.65, h - r, h - r * 0.45, h - r * 0.12, h] : [-0.5, h * 0.6, h - r * 0.5, h];
    const rs = near ? [r * 0.88, r, r * 1.05, r, r * 0.83, r * 0.48, 0.001] : [r * 0.9, r, r * 0.85, 0.001];
    addPleatedTube(b, ys.map((y) => v3(x + lean * Math.max(0, y), y, z + lean * 0.4 * Math.max(0, y))), rs, segs, ribs, 0.20, 3.2);
  };
  const arm = (ang: number, y: number, reach: number, rise: number, r: number) => {
    const c = Math.cos(ang);
    const s = Math.sin(ang);
    const path: Array<[number, number]> = near
      ? [[0.15, 0], [reach * 0.6, 0.02], [reach * 0.92, 0.14], [reach, 0.36], [reach, rise * 0.7], [reach, rise - r * 0.5], [reach, rise - r * 0.12], [reach, rise]]
      : [[0.15, 0], [reach * 0.85, 0.08], [reach, 0.36], [reach, rise - r * 0.4], [reach, rise]];
    const rs = near ? [r * 0.8, r * 0.9, r, r, r, r * 0.82, r * 0.45, 0.001] : [r * 0.8, r, r, r * 0.8, 0.001];
    addPleatedTube(b, path.map(([d, dy]) => v3(c * d, y + dy, s * d)), rs, near ? 21 : 5, near ? 7 : 0, 0.20, 3.2);
  };
  if (variant === 0) {
    column(0, 0, 3.25, 0.30, 0.02);
    arm(0.3, 1.25, 0.72, 1.30, 0.19);
    arm(3.6, 1.62, 0.62, 0.95, 0.17);
    if (near) arm(2.0, 1.05, 0.58, 0.62, 0.15);
  } else if (variant === 1) {
    column(0, 0, 2.3, 0.27, -0.03);
    const barrel = domed(0.36, 1, 5);
    addPleatedTube(b, [-0.15, 0.22, 0.36, 0.47, 0.54, 0.58].slice(0, barrel.length).map((y) => v3(0.78, y, 0.35)), barrel, near ? 33 : 6, near ? 11 : 0, 0.22, 3.2);
  } else {
    for (const [x, z, h, l] of [[0, 0, 2.7, 0.03], [0.42, 0.18, 2.1, 0.12], [-0.36, 0.26, 1.8, -0.10], [0.05, -0.42, 2.3, 0.02], [-0.30, -0.28, 1.3, -0.14]] as const) {
      if (!near && h < 1.5) continue;
      column(x, z, h, 0.17, l);
    }
  }
  return finalizeBuilder(b, true);
}

/** vColor matches the rock shader's meta: x = crest highlight, y = height 0..1, z = pale growing tip 0..1. */
function setCoralMeta(b: RawMeshBuilder, from: number, refH: number, tipOf: (tip: number) => number): void {
  for (let i = from; i < b.pos.length / 3; i++) {
    const tip = b.col[i * 3 + 2];
    b.col[i * 3] = 0.70 + 0.40 * b.col[i * 3];
    b.col[i * 3 + 1] = Math.max(0, Math.min(1, b.pos[i * 3 + 1] / refH));
    b.col[i * 3 + 2] = tipOf(tip);
  }
}

/** Smooth lumpy dome (brain / boulder coral). Meta x = 1.35 asks the shader for meandering grooves. */
function addBrainDome(b: RawMeshBuilder, x: number, z: number, r: number, near: boolean, seed: number): void {
  const segs = near ? 24 : 8;
  const rings = near ? 10 : 4;
  const base = b.pos.length / 3;
  for (let i = 0; i <= rings; i++) {
    const el = -0.35 + (i / rings) * (Math.PI / 2 + 0.35);
    for (let s = 0; s <= segs; s++) {
      const a = (s / segs) * Math.PI * 2;
      const px = Math.cos(el) * Math.cos(a);
      const pz = Math.cos(el) * Math.sin(a);
      const rr = r * (1 + 0.10 * Math.sin(px * 2.6 + seed) + 0.08 * Math.cos(pz * 3.1 - seed) + 0.05 * Math.sin(px * 6 + pz * 5 + seed));
      const y = Math.sin(el) * rr * 0.78;
      b.pos.push(x + px * rr, y, z + pz * rr);
      b.norm.push(px, Math.sin(el), pz);
      b.uv.push(0, 0);
      b.col.push(1.35, Math.max(0, Math.min(1, y / 1.4)), 0);
    }
  }
  const w = segs + 1;
  for (let i = 0; i < rings; i++) {
    for (let s = 0; s < segs; s++) {
      const q = base + i * w + s;
      b.idx.push(q, q + w, q + 1, q + 1, q + w, q + w + 1);
    }
  }
}

/** Coral heads ~1.5 m tall at scale 1. v0 staghorn thicket, v1 stacked table coral, v2 brain domes with tube sponges. */
export function buildCoral(variant: number, lod: TwoLod): THREE.BufferGeometry {
  const b = createBuilder();
  const near = lod === 'near';
  const rand = mulberry32(6200 + variant * 97);
  if (variant === 0) {
    const grow = (a: THREE.Vector3, dir: THREE.Vector3, len: number, r: number, depth: number) => {
      const mid = a.clone().addScaledVector(dir, len * 0.5);
      const bent = dir.clone().add(v3((rand() - 0.5) * 0.4, 0.35, (rand() - 0.5) * 0.4)).normalize();
      const end = mid.clone().addScaledVector(bent, len * 0.5);
      const last = depth === (near ? 3 : 2);
      const at = b.pos.length / 3;
      addPleatedTube(b, near ? [a, mid, end] : [a, end], near ? [r, r * 0.86, last ? r * 0.30 : r * 0.72] : [r, r * 0.6], near ? 6 : 3, 0, 0, 1.6);
      setCoralMeta(b, at, 1.6, (t) => (last ? t : 0));
      if (last) return;
      const kids = depth === 0 ? 3 : 2;
      for (let k = 0; k < kids; k++) {
        const ang = (k / kids) * 6.28 + rand() * 1.6;
        const d = bent.clone().multiplyScalar(0.80).add(v3(Math.cos(ang) * 0.75, 0.15, Math.sin(ang) * 0.75)).normalize();
        grow(end, d, len * (0.66 + rand() * 0.22), r * 0.72, depth + 1);
      }
    };
    const stems = 5;
    for (let i = 0; i < stems; i++) {
      const a = (i / stems) * 6.28 + rand();
      grow(v3(Math.cos(a) * 0.18, -0.15, Math.sin(a) * 0.18), v3(Math.cos(a) * 0.75, 0.9, Math.sin(a) * 0.75).normalize(), 0.52 + rand() * 0.16, 0.085, 0);
    }
  } else if (variant === 1) {
    for (const [x, z, y, r] of [[0, 0, 0.95, 1.10], [0.62, 0.35, 0.55, 0.80], [-0.55, 0.42, 0.40, 0.72]] as const) {
      const at = b.pos.length / 3;
      const segs = near ? 26 : 9;
      // Stem, flaring underside, thin rim, shallow upper bowl
      addPleatedTube(b, [v3(x, -0.2, z), v3(x, y * 0.55, z), v3(x, y * 0.86, z), v3(x, y, z), v3(x, y + 0.035, z), v3(x, y - 0.03, z)],
        [0.17, 0.13, r * 0.50, r, r * 0.97, 0.02], segs, near ? 7 : 4, 0.13, 1.6, true);
      setCoralMeta(b, at, 1.6, (t) => (t > 0.55 && t < 0.85 ? 0.9 : 0));
    }
  } else {
    addBrainDome(b, 0, 0, 0.86, near, 1.3);
    addBrainDome(b, 0.92, 0.42, 0.52, near, 4.1);
    if (near) addBrainDome(b, -0.60, 0.78, 0.40, near, 2.2);
    for (let i = 0; i < (near ? 6 : 3); i++) {
      const t0 = b.pos.length / 3;
      const a = 3.6 + (i - 2.5) * 0.30;
      const d = 0.78 + (i % 2) * 0.24;
      const h = 0.75 + rand() * 0.75;
      const x = Math.cos(a) * d;
      const z = Math.sin(a) * d;
      addPleatedTube(b, [v3(x, -0.2, z), v3(x * 1.05, h * 0.6, z * 1.05), v3(x * 1.12, h, z * 1.12), v3(x * 1.12, h - 0.02, z * 1.12), v3(x * 1.1, h * 0.55, z * 1.1)],
        [0.085, 0.12, 0.14, 0.095, 0.07], near ? 9 : 5, 0, 0, 1.4, true);
      setCoralMeta(b, t0, 1.4, (t) => (t > 0.45 && t < 0.8 ? 0.8 : 0));
    }
  }
  return finalizeBuilder(b, true);
}
