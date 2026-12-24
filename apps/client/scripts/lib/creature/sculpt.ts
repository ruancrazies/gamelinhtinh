/**
 * Sculpts creature meshes from code (`npm run build:creatures`).
 *
 * Organic forms are smooth-blended distance fields (capsules and ellipsoids tied to bones), meshed with surface nets
 * and simplified. Thin or hard parts (legs, claws, teeth, hair) are swept tubes and spikes. Every piece ends up in one
 * `RawMesh` with skin weights and texture charts, ready for `bake.ts`.
 *
 * Model space: metres, +Y up, +Z forward, +X = the creature's left. Bones have no rest rotation.
 */
import { MeshoptSimplifier } from 'meshoptimizer';

export type V3 = readonly [number, number, number];

export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a: V3): number => Math.hypot(a[0], a[1], a[2]);
export const norm = (a: V3): V3 => mul(a, 1 / (len(a) || 1));
export const mix3 = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const mirror = (a: V3): V3 => [-a[0], a[1], a[2]];
export const clamp = (v: number, lo = 0, hi = 1): number => Math.max(lo, Math.min(hi, v));
export const smooth = (a: number, b: number, v: number): number => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

export interface BoneDef {
  readonly name: string;
  readonly parent: string | null;
  /** Rest position in model space. */
  readonly at: V3;
}

// --------------------------------------------------------------------------- distance fields

export interface Shape {
  readonly bone: string;
  /** Blend radius with what is already there. */
  readonly k: number;
  /** Carves instead of adding. */
  readonly carve?: boolean;
  readonly d: (x: number, y: number, z: number) => number;
  readonly min: V3;
  readonly max: V3;
}

/** Capsule whose radius goes from `ra` to `rb`. */
export function capsule(bone: string, a: V3, b: V3, ra: number, rb: number, k: number): Shape {
  const ba = sub(b, a);
  const l2 = dot(ba, ba) || 1e-9;
  const r = Math.max(ra, rb);
  return {
    bone,
    k,
    d: (x, y, z) => {
      const px = x - a[0];
      const py = y - a[1];
      const pz = z - a[2];
      const t = Math.max(0, Math.min(1, (px * ba[0] + py * ba[1] + pz * ba[2]) / l2));
      return Math.hypot(px - ba[0] * t, py - ba[1] * t, pz - ba[2] * t) - (ra + (rb - ra) * t);
    },
    min: [Math.min(a[0], b[0]) - r, Math.min(a[1], b[1]) - r, Math.min(a[2], b[2]) - r],
    max: [Math.max(a[0], b[0]) + r, Math.max(a[1], b[1]) + r, Math.max(a[2], b[2]) + r],
  };
}

/** Ellipsoid, rotated by Euler angles (applied X, then Y, then Z). */
export function ellipsoid(bone: string, c: V3, r: V3, k: number, rot: V3 = [0, 0, 0], carve = false): Shape {
  const [cx, sx, cy, sy, cz, sz] = [Math.cos(rot[0]), Math.sin(rot[0]), Math.cos(rot[1]), Math.sin(rot[1]), Math.cos(rot[2]), Math.sin(rot[2])];
  const R = Math.max(...r);
  return {
    bone,
    k,
    carve,
    d: (x, y, z) => {
      let px = x - c[0];
      let py = y - c[1];
      let pz = z - c[2];
      // inverse rotation: Z, then Y, then X backwards
      [px, py] = [px * cz + py * sz, -px * sz + py * cz];
      [px, pz] = [px * cy - pz * sy, px * sy + pz * cy];
      [py, pz] = [py * cx + pz * sx, -py * sx + pz * cx];
      const k0 = Math.hypot(px / r[0], py / r[1], pz / r[2]);
      const k1 = Math.hypot(px / (r[0] * r[0]), py / (r[1] * r[1]), pz / (r[2] * r[2]));
      return k1 < 1e-9 ? -Math.min(...r) : (k0 * (k0 - 1)) / k1;
    },
    min: [c[0] - R, c[1] - R, c[2] - R],
    max: [c[0] + R, c[1] + R, c[2] + R],
  };
}

export type Field = (x: number, y: number, z: number) => number;

/** Smooth union of the shapes in order, plus optional surface displacement (metres, positive = outwards). */
export function fieldOf(shapes: readonly Shape[], bump?: Field): Field {
  return (x, y, z) => {
    let d = 1e3;
    for (const s of shapes) {
      // distance to the bounding box is a lower bound: shapes that cannot blend in are skipped
      const bx = Math.max(s.min[0] - x, 0, x - s.max[0]);
      const by = Math.max(s.min[1] - y, 0, y - s.max[1]);
      const bz = Math.max(s.min[2] - z, 0, z - s.max[2]);
      const reach = (s.carve ? -d : d) + s.k;
      if (reach < 0 ? bx + by + bz > 0 : bx * bx + by * by + bz * bz > reach * reach) continue;
      const b = s.d(x, y, z);
      if (s.carve) {
        const h = Math.max(s.k - Math.abs(d + b), 0) / (s.k || 1);
        d = Math.max(d, -b) + (h * h * s.k) / 4;
      } else {
        const h = Math.max(s.k - Math.abs(d - b), 0) / (s.k || 1);
        d = Math.min(d, b) - (h * h * s.k) / 4;
      }
    }
    return bump && d < 0.06 ? d - bump(x, y, z) : d;
  };
}

export function gradient(f: Field, p: V3, e = 1e-3): V3 {
  return norm([
    f(p[0] + e, p[1], p[2]) - f(p[0] - e, p[1], p[2]),
    f(p[0], p[1] + e, p[2]) - f(p[0], p[1] - e, p[2]),
    f(p[0], p[1], p[2] + e) - f(p[0], p[1], p[2] - e),
  ]);
}

// --------------------------------------------------------------------------- raw mesh

export type SkinWeight = ReadonlyArray<readonly [bone: string, weight: number]>;

export interface Vertex {
  p: V3;
  n: V3;
  skin: SkinWeight;
  /** Chart coordinates in metres, or swatch coordinates 0..1. */
  uv: readonly [number, number];
}

export interface Chart {
  readonly verts: Vertex[];
  readonly tris: number[];
  /** Name the painter switches on. */
  readonly piece: string;
  /** Exact surface to snap texels to (organic pieces only). */
  readonly field?: Field;
  /** Small parts share a colour strip instead of owning texture area. */
  readonly swatch?: string;
  readonly material: string;
  /** Texture detail relative to the rest of the body. */
  readonly density: number;
}

export interface PieceOptions {
  readonly piece: string;
  readonly material?: string;
  readonly density?: number;
}

/** Softness of the skinning between neighbouring shapes, metres. */
export function skinFrom(shapes: readonly Shape[], p: V3, soft: number): SkinWeight {
  const ds = shapes.filter((s) => !s.carve).map((s) => [s.bone, s.d(p[0], p[1], p[2])] as const);
  const lo = Math.min(...ds.map((d) => d[1]));
  const byBone = new Map<string, number>();
  for (const [b, d] of ds) byBone.set(b, Math.max(byBone.get(b) ?? 0, Math.exp(-(d - lo) / soft)));
  const top = [...byBone].sort((a, b) => b[1] - a[1]).slice(0, 4).filter((w) => w[1] > 0.02);
  const sum = top.reduce((s, w) => s + w[1], 0);
  return top.map(([b, w]) => [b, w / sum] as const);
}

/** Meshes a distance field with about `tris` triangles. */
export function sculpt(shapes: readonly Shape[], opts: PieceOptions & { cell: number; tris: number; soft: number; bump?: Field; sparse?: boolean }): Chart[] {
  const f = fieldOf(shapes, opts.bump);
  const solid = shapes.filter((s) => !s.carve);
  const pad = opts.cell * 3 + 0.02;
  const lo = [0, 1, 2].map((i) => Math.min(...solid.map((s) => s.min[i])) - pad);
  const hi = [0, 1, 2].map((i) => Math.max(...solid.map((s) => s.max[i])) + pad);
  const n = [0, 1, 2].map((i) => Math.ceil((hi[i] - lo[i]) / opts.cell) + 1);
  const idx = (i: number, j: number, k: number): number => i + n[0] * (j + n[1] * k);
  const val = new Float32Array(n[0] * n[1] * n[2]);
  // `sparse`: blocks well away from the surface are filled with one value, which makes fine grids affordable
  const B = opts.sparse ? 6 : 1;
  const blend = Math.max(...shapes.map((s) => s.k));
  for (let k = 0; k < n[2]; k += B) for (let j = 0; j < n[1]; j += B) for (let i = 0; i < n[0]; i += B) {
    if (B > 1) {
      const d = f(lo[0] + (i + (B - 1) / 2) * opts.cell, lo[1] + (j + (B - 1) / 2) * opts.cell, lo[2] + (k + (B - 1) / 2) * opts.cell);
      if (Math.abs(d) > B * opts.cell * 1.1 + blend * 0.5) {
        for (let w = k; w < Math.min(k + B, n[2]); w++) for (let v = j; v < Math.min(j + B, n[1]); v++) for (let u = i; u < Math.min(i + B, n[0]); u++) val[idx(u, v, w)] = d;
        continue;
      }
    }
    for (let w = k; w < Math.min(k + B, n[2]); w++) for (let v = j; v < Math.min(j + B, n[1]); v++) for (let u = i; u < Math.min(i + B, n[0]); u++) val[idx(u, v, w)] = f(lo[0] + u * opts.cell, lo[1] + v * opts.cell, lo[2] + w * opts.cell);
  }

  // Surface nets: one vertex per cell the surface crosses
  const cellVert = new Int32Array(val.length).fill(-1);
  const pos: number[] = [];
  for (let k = 0; k < n[2] - 1; k++) for (let j = 0; j < n[1] - 1; j++) for (let i = 0; i < n[0] - 1; i++) {
    let c = 0;
    const s = [0, 0, 0];
    for (let e = 0; e < 12; e++) {
      const ax = e >> 2;
      const [u, v] = [(e & 1), (e >> 1) & 1];
      const a = [0, 0, 0];
      a[(ax + 1) % 3] = u;
      a[(ax + 2) % 3] = v;
      const b = [...a];
      b[ax] = 1;
      const va = val[idx(i + a[0], j + a[1], k + a[2])];
      const vb = val[idx(i + b[0], j + b[1], k + b[2])];
      if (va < 0 === vb < 0) continue;
      const t = va / (va - vb);
      for (let q = 0; q < 3; q++) s[q] += a[q] + (b[q] - a[q]) * t;
      c++;
    }
    if (!c) continue;
    cellVert[idx(i, j, k)] = pos.length / 3;
    pos.push(lo[0] + (i + s[0] / c) * opts.cell, lo[1] + (j + s[1] / c) * opts.cell, lo[2] + (k + s[2] / c) * opts.cell);
  }
  const tri: number[] = [];
  for (let k = 1; k < n[2] - 1; k++) for (let j = 1; j < n[1] - 1; j++) for (let i = 1; i < n[0] - 1; i++) {
    const v0 = val[idx(i, j, k)] < 0;
    for (let ax = 0; ax < 3; ax++) {
      const o = [0, 0, 0];
      o[ax] = 1;
      if (v0 === val[idx(i + o[0], j + o[1], k + o[2])] < 0) continue;
      const u = [0, 0, 0];
      const v = [0, 0, 0];
      u[(ax + 1) % 3] = 1;
      v[(ax + 2) % 3] = 1;
      const q = [
        cellVert[idx(i, j, k)],
        cellVert[idx(i - u[0], j - u[1], k - u[2])],
        cellVert[idx(i - u[0] - v[0], j - u[1] - v[1], k - u[2] - v[2])],
        cellVert[idx(i - v[0], j - v[1], k - v[2])],
      ];
      if (v0) tri.push(q[0], q[1], q[2], q[0], q[2], q[3]);
      else tri.push(q[0], q[2], q[1], q[0], q[3], q[2]);
    }
  }
  const snap = (p: V3): V3 => {
    let q = p;
    for (let s = 0; s < 3; s++) q = sub(q, mul(gradient(f, q), f(...(q as [number, number, number])) * 0.9));
    return q;
  };
  const positions = new Float32Array(pos);
  for (let i = 0; i < positions.length; i += 3) positions.set(snap([positions[i], positions[i + 1], positions[i + 2]]), i);
  const [out] = MeshoptSimplifier.simplify(new Uint32Array(tri), positions, 3, Math.min(tri.length, opts.tris * 3), 1);

  const remap = new Map<number, number>();
  const verts: Vertex[] = [];
  const tris: number[] = [];
  for (const i of out) {
    let m = remap.get(i);
    if (m === undefined) {
      const p: V3 = [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]];
      m = verts.length;
      verts.push({ p, n: gradient(f, p), skin: skinFrom(shapes, p, opts.soft), uv: [0, 0] });
      remap.set(i, m);
    }
    tris.push(m);
  }
  return boxCharts(verts, tris, f, opts);
}

/** Cuts a closed mesh into charts facing one of the six axes, each flattened by projection. */
function boxCharts(verts: Vertex[], tris: number[], field: Field, opts: PieceOptions): Chart[] {
  const count = tris.length / 3;
  const faceN = Array.from({ length: count }, (_, t) => {
    const [a, b, c] = [verts[tris[t * 3]].p, verts[tris[t * 3 + 1]].p, verts[tris[t * 3 + 2]].p];
    return norm(cross(sub(b, a), sub(c, a)));
  });
  const facing = (n: V3, axis: number): number => n[axis >> 1] * (axis & 1 ? -1 : 1);
  const best = (n: V3): number => [0, 1, 2, 3, 4, 5].reduce((m, a) => (facing(n, a) > facing(n, m) ? a : m), 0);
  const axis = faceN.map(best);
  const edges = new Map<string, number[]>();
  for (let t = 0; t < count; t++) for (let e = 0; e < 3; e++) {
    const [a, b] = [tris[t * 3 + e], tris[t * 3 + ((e + 1) % 3)]];
    const key = a < b ? `${a}_${b}` : `${b}_${a}`;
    const list = edges.get(key);
    if (list) list.push(t);
    else edges.set(key, [t]);
  }
  const near: number[][] = Array.from({ length: count }, () => []);
  for (const l of edges.values()) if (l.length === 2) near[l[0]].push(l[1]), near[l[1]].push(l[0]);
  // Smooth ragged borders, then dissolve tiny islands
  for (let pass = 0; pass < 4; pass++) for (let t = 0; t < count; t++) {
    const votes = near[t].map((o) => axis[o]);
    const major = votes.find((v, i) => votes.indexOf(v) !== i);
    if (major !== undefined && major !== axis[t] && facing(faceN[t], major) > 0.35) axis[t] = major;
  }
  const islands = (): number[][] => {
    const seen = new Uint8Array(count);
    const res: number[][] = [];
    for (let s = 0; s < count; s++) {
      if (seen[s]) continue;
      const list = [s];
      seen[s] = 1;
      for (let i = 0; i < list.length; i++) for (const o of near[list[i]]) if (!seen[o] && axis[o] === axis[s]) seen[o] = 1, list.push(o);
      res.push(list);
    }
    return res;
  };
  for (let pass = 0; pass < 3; pass++) for (const isl of islands()) {
    if (isl.length > 10) continue;
    const cand = new Map<number, number>();
    for (const t of isl) for (const o of near[t]) if (axis[o] !== axis[t]) cand.set(axis[o], (cand.get(axis[o]) ?? 0) + 1);
    const to = [...cand].sort((a, b) => b[1] - a[1]).find(([a]) => isl.every((t) => facing(faceN[t], a) > 0.12));
    if (to) for (const t of isl) axis[t] = to[0];
  }
  return islands().map((isl) => {
    const a = axis[isl[0]];
    const [u, v] = a >> 1 === 0 ? [2, 1] : a >> 1 === 1 ? [0, 2] : [0, 1];
    const map = new Map<number, number>();
    const chart: Chart = { verts: [], tris: [], piece: opts.piece, field, material: opts.material ?? 'skin', density: opts.density ?? 1 };
    for (const t of isl) for (let e = 0; e < 3; e++) {
      const i = tris[t * 3 + e];
      let m = map.get(i);
      if (m === undefined) {
        m = chart.verts.length;
        chart.verts.push({ ...verts[i], uv: [verts[i].p[u], -verts[i].p[v]] });
        map.set(i, m);
      }
      chart.tris.push(m);
    }
    return chart;
  });
}

// --------------------------------------------------------------------------- swept tubes, spikes, balls

export interface Ring {
  readonly at: V3;
  readonly r: number;
  readonly skin: SkinWeight;
  /** Height / width of the cross-section. */
  readonly flat?: number;
}

function frames(rings: readonly Ring[]): Array<{ t: V3; u: V3; v: V3 }> {
  let u: V3 = [1, 0, 0];
  return rings.map((_, i) => {
    const t = norm(sub(rings[Math.min(i + 1, rings.length - 1)].at, rings[Math.max(i - 1, 0)].at));
    if (i === 0 && Math.abs(t[0]) > 0.8) u = [0, 0, 1];
    u = norm(sub(u, mul(t, dot(u, t))));
    return { t, u, v: cross(t, u) };
  });
}

/** Tube through the rings, closed with a cap at both ends. */
export function tube(rings: readonly Ring[], sides: number, opts: PieceOptions): Chart {
  const fr = frames(rings);
  const chart: Chart = { verts: [], tris: [], piece: opts.piece, material: opts.material ?? 'skin', density: opts.density ?? 1 };
  let along = 0;
  const width = Math.max(...rings.map((r) => r.r)) * Math.PI * 2;
  rings.forEach((r, i) => {
    if (i) along += len(sub(r.at, rings[i - 1].at));
    const slope = i === 0 || i === rings.length - 1 ? 0 : (rings[i + 1].r - rings[i - 1].r) / (len(sub(rings[i + 1].at, rings[i - 1].at)) || 1);
    for (let s = 0; s <= sides; s++) {
      const a = (s / sides) * Math.PI * 2;
      const out = add(mul(fr[i].u, Math.cos(a)), mul(fr[i].v, Math.sin(a) * (r.flat ?? 1)));
      chart.verts.push({ p: add(r.at, mul(out, r.r)), n: norm(sub(norm(out), mul(fr[i].t, slope))), skin: r.skin, uv: [(s / sides) * width, along] });
    }
  });
  const w = sides + 1;
  for (let i = 0; i < rings.length - 1; i++) for (let s = 0; s < sides; s++) {
    const a = i * w + s;
    chart.tris.push(a, a + 1, a + w + 1, a, a + w + 1, a + w);
  }
  for (const [ring, dir] of [[0, -1], [rings.length - 1, 1]] as const) {
    if (rings[ring].r < 1e-4) continue;
    const c = chart.verts.length;
    chart.verts.push({ p: add(rings[ring].at, mul(fr[ring].t, dir * rings[ring].r * 0.4)), n: mul(fr[ring].t, dir), skin: rings[ring].skin, uv: [width / 2, (ring ? along : 0) + dir * rings[ring].r * 0.5] });
    for (let s = 0; s < sides; s++) {
      const a = ring * w + s;
      if (dir < 0) chart.tris.push(c, a + 1, a);
      else chart.tris.push(c, a, a + 1);
    }
  }
  return chart;
}

/**
 * Pointed cone from `a` to `b`, optionally bent: claws, teeth, hair, thorns. Coloured by a swatch, root to tip.
 * `normal` shades it like the surface it grows from (fur).
 */
export function spike(a: V3, b: V3, r: number, skin: SkinWeight, swatch: string, o: { sides?: number; bend?: V3; steps?: number; flat?: number; tint?: number; material?: string; normal?: V3 } = {}): Chart {
  const sides = o.sides ?? 3;
  const steps = o.bend ? o.steps ?? 3 : 1;
  const at = (t: number): V3 => add(mix3(a, b, t), mul(o.bend ?? [0, 0, 0], 4 * t * (1 - t)));
  const rings: Ring[] = Array.from({ length: steps }, (_, i) => ({ at: at(i / steps), r: r * Math.pow(1 - i / steps, 0.8), skin }));
  const fr = frames([...rings, { at: b, r: 0, skin }]);
  const chart: Chart = { verts: [], tris: [], piece: swatch, swatch, material: o.material ?? 'skin', density: 1 };
  const u = clamp(o.tint ?? 0.5, 0.04, 0.96);
  rings.forEach((ring, i) => {
    for (let s = 0; s < sides; s++) {
      const ang = (s / sides) * Math.PI * 2;
      const out = add(mul(fr[i].u, Math.cos(ang)), mul(fr[i].v, Math.sin(ang) * (o.flat ?? 1)));
      chart.verts.push({ p: add(ring.at, mul(out, ring.r)), n: o.normal ?? norm(add(norm(out), mul(fr[i].t, r / (len(sub(b, a)) || 1)))), skin, uv: [u, i / steps] });
    }
  });
  const tip = chart.verts.length;
  chart.verts.push({ p: b, n: o.normal ?? fr[fr.length - 1].t, skin, uv: [u, 1] });
  for (let i = 0; i < steps; i++) for (let s = 0; s < sides; s++) {
    const p0 = i * sides + s;
    const p1 = i * sides + ((s + 1) % sides);
    if (i === steps - 1) chart.tris.push(p0, p1, tip);
    else chart.tris.push(p0, p1, p1 + sides, p0, p1 + sides, p0 + sides);
  }
  return chart;
}

/** Ball looking towards `dir`; the swatch runs from the point facing `dir` (0) to its back (1). */
export function ball(c: V3, r: number, dir: V3, skin: SkinWeight, swatch: string, o: { seg?: number; rings?: number; material?: string; squash?: number } = {}): Chart {
  const seg = o.seg ?? 8;
  const rings = o.rings ?? 5;
  const t = norm(dir);
  const u = norm(cross(Math.abs(t[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], t));
  const v = cross(t, u);
  const chart: Chart = { verts: [], tris: [], piece: swatch, swatch, material: o.material ?? 'skin', density: 1 };
  for (let i = 0; i <= rings; i++) for (let s = 0; s <= seg; s++) {
    const a = (i / rings) * Math.PI;
    const b = (s / seg) * Math.PI * 2;
    const n = add(mul(t, Math.cos(a)), add(mul(u, Math.sin(a) * Math.cos(b)), mul(v, Math.sin(a) * Math.sin(b))));
    chart.verts.push({ p: add(c, mul(sub(n, mul(t, dot(n, t) * (1 - (o.squash ?? 1)))), r)), n, skin, uv: [0.05 + (s / seg) * 0.9, i / rings] });
  }
  const w = seg + 1;
  for (let i = 0; i < rings; i++) for (let s = 0; s < seg; s++) {
    const a = i * w + s;
    if (i > 0) chart.tris.push(a, a + w + 1, a + 1);
    if (i < rings - 1) chart.tris.push(a, a + w, a + w + 1);
  }
  return chart;
}

// --------------------------------------------------------------------------- noise

const hash = (x: number, y: number, z: number): number => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1440662683);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

const ease = (t: number): number => t * t * (3 - 2 * t);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Value noise, 0..1. */
export function noise(x: number, y: number, z: number): number {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const k = Math.floor(z);
  const u = ease(x - i);
  const v = ease(y - j);
  const w = ease(z - k);
  return lerp(
    lerp(lerp(hash(i, j, k), hash(i + 1, j, k), u), lerp(hash(i, j + 1, k), hash(i + 1, j + 1, k), u), v),
    lerp(lerp(hash(i, j, k + 1), hash(i + 1, j, k + 1), u), lerp(hash(i, j + 1, k + 1), hash(i + 1, j + 1, k + 1), u), v),
    w,
  );
}

export function fbm(x: number, y: number, z: number, oct = 4): number {
  let a = 0.5;
  let s = 0;
  let t = 0;
  for (let o = 0; o < oct; o++) {
    s += a * noise(x, y, z);
    t += a;
    a *= 0.5;
    x = x * 2.03 + 11.7;
    y = y * 2.03 + 5.3;
    z = z * 2.03 + 7.9;
  }
  return s / t;
}

/** Hair-like streaks: noise averaged along `dir` (unit), so strands follow it. About 0..1, centred on 0.5. */
export function streaks(p: V3, dir: V3, freq: number, length: number, taps = 7): number {
  let s = 0;
  for (let i = 0; i < taps; i++) {
    const t = (i / (taps - 1) - 0.5) * length;
    s += noise((p[0] + dir[0] * t) * freq, (p[1] + dir[1] * t) * freq, (p[2] + dir[2] * t) * freq);
  }
  return clamp((s / taps - 0.5) * 1.9 + 0.5);
}

/** Deterministic random numbers for scattering hair and thorns. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Rounded box, rotated like `ellipsoid`. `half` includes the rounding `r`. */
export function box(bone: string, c: V3, half: V3, r: number, k: number, rot: V3 = [0, 0, 0], carve = false): Shape {
  const [cx, sx, cy, sy, cz, sz] = [Math.cos(rot[0]), Math.sin(rot[0]), Math.cos(rot[1]), Math.sin(rot[1]), Math.cos(rot[2]), Math.sin(rot[2])];
  const R = Math.hypot(...half);
  return {
    bone,
    k,
    carve,
    d: (x, y, z) => {
      let px = x - c[0];
      let py = y - c[1];
      let pz = z - c[2];
      [px, py] = [px * cz + py * sz, -px * sz + py * cz];
      [px, pz] = [px * cy - pz * sy, px * sy + pz * cy];
      [py, pz] = [py * cx + pz * sx, -py * sx + pz * cx];
      const qx = Math.abs(px) - half[0] + r;
      const qy = Math.abs(py) - half[1] + r;
      const qz = Math.abs(pz) - half[2] + r;
      return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - r;
    },
    min: [c[0] - R, c[1] - R, c[2] - R],
    max: [c[0] + R, c[1] + R, c[2] + R],
  };
}

export interface SheetPoint {
  readonly p: V3;
  readonly skin: SkinWeight;
}

/** Thin two-sided cloth or skin through a grid of points (rows of equal length). `closed` joins the row ends. */
export function sheet(rows: ReadonlyArray<readonly SheetPoint[]>, opts: PieceOptions & { closed?: boolean; thick?: number }): Chart[] {
  const w = rows[0].length;
  const cols = opts.closed ? w + 1 : w;
  const at = (r: number, c: number): SheetPoint => rows[clamp(r, 0, rows.length - 1)][opts.closed ? (c + w * 2) % w : clamp(c, 0, w - 1)];
  const widest = Math.max(...rows.map((row) => row.reduce((s, q, i) => s + (i ? len(sub(q.p, row[i - 1].p)) : 0), 0))) * (opts.closed ? w / (w - 1) : 1);
  const side = (dir: 1 | -1): Chart => {
    const chart: Chart = { verts: [], tris: [], piece: opts.piece, material: opts.material ?? 'skin', density: opts.density ?? 1 };
    const down = Array.from({ length: cols }, () => 0);
    for (let r = 0; r < rows.length; r++) for (let c = 0; c < cols; c++) {
      const { p, skin } = at(r, c);
      const n = mul(norm(cross(sub(at(r, c + 1).p, at(r, c - 1).p), sub(at(r + 1, c).p, at(r - 1, c).p))), dir);
      if (r) down[c] += len(sub(p, at(r - 1, c).p));
      chart.verts.push({ p: add(p, mul(n, (opts.thick ?? 0.004) / 2)), n, skin, uv: [(c / (cols - 1)) * widest, down[c]] });
    }
    for (let r = 0; r < rows.length - 1; r++) for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c;
      chart.tris.push(a, a + 1, a + cols + 1, a, a + cols + 1, a + cols);
    }
    return chart;
  };
  return [side(1), side(-1)];
}
