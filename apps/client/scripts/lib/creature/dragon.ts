/** Chiselled parts for the great dragons: flat plates, curved horns and broad locks of hair, all with room for many triangles. */
import { add, cross, dot, mul, norm, sub, tube, type Chart, type Ring, type Shape, type SkinWeight, type V3 } from './sculpt.ts';

/** Triangular plate with edges rounded by `r`: planes and ridges that capsules cannot make. */
export function facet(bone: string, a: V3, b: V3, c: V3, r: number, k: number): Shape {
  const [ab, bc, ca] = [sub(b, a), sub(c, b), sub(a, c)];
  const n = norm(cross(ab, sub(c, a)));
  const [ea, eb, ec] = [cross(n, ab), cross(n, bc), cross(n, ca)];
  const edge = (p: V3, e: V3): number => {
    const t = Math.max(0, Math.min(1, dot(p, e) / dot(e, e)));
    return Math.hypot(p[0] - e[0] * t, p[1] - e[1] * t, p[2] - e[2] * t);
  };
  return {
    bone,
    k,
    d: (x, y, z) => {
      const [pa, pb, pc]: V3[] = [[x - a[0], y - a[1], z - a[2]], [x - b[0], y - b[1], z - b[2]], [x - c[0], y - c[1], z - c[2]]];
      const inside = dot(ea, pa) >= 0 && dot(eb, pb) >= 0 && dot(ec, pc) >= 0;
      return (inside ? Math.abs(dot(n, pa)) : Math.min(edge(pa, ab), edge(pb, bc), edge(pc, ca))) - r;
    },
    min: [0, 1, 2].map((i) => Math.min(a[i], b[i], c[i]) - r) as unknown as V3,
    max: [0, 1, 2].map((i) => Math.max(a[i], b[i], c[i]) + r) as unknown as V3,
  };
}

/** Smooth curve through the points, `t` 0..1. */
export function along(w: readonly V3[], t: number): V3 {
  const at = Math.max(0, Math.min(1, t)) * (w.length - 1);
  const i = Math.min(w.length - 2, Math.floor(at));
  const f = at - i;
  const [a, b, c, d] = [w[Math.max(0, i - 1)], w[i], w[i + 1], w[Math.min(w.length - 1, i + 2)]];
  return [0, 1, 2].map((k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * f + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * f * f + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * f ** 3)) as unknown as V3;
}

/** Straight interpolation in a list, `t` 0..1. */
export const ramp = (v: readonly number[], t: number): number => {
  const at = Math.max(0, Math.min(1, t)) * (v.length - 1);
  const i = Math.min(v.length - 2, Math.floor(at));
  return v[i] + (v[i + 1] - v[i]) * (at - i);
};

export interface HornOptions {
  readonly piece: string;
  readonly steps?: number;
  readonly sides?: number;
  /** Height / width of the cross-section. */
  readonly flat?: number;
  readonly density?: number;
  /** Raised collars along the horn: how many, and how high relative to the radius. */
  readonly collars?: number;
  readonly lip?: number;
}
/** Curved horn, claw or branch through the points, its thickness going through `radii`. */
export function horn(points: readonly V3[], radii: readonly number[], skin: SkinWeight | ((t: number) => SkinWeight), o: HornOptions): Chart {
  const steps = o.steps ?? 12;
  const rings: Ring[] = Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    const saw = o.collars ? ((t * o.collars) % 1) * (o.lip ?? 0.12) * (1 - t) : 0;
    return { at: along(points, t), r: Math.max(5e-5, ramp(radii, t) * (1 + saw)), flat: o.flat, skin: typeof skin === 'function' ? skin(t) : skin };
  });
  return tube(rings, o.sides ?? 10, { piece: o.piece, density: o.density ?? 1 });
}

/** Broad blade of hair or leaf along the points, `width` going through its list; `across` is the direction of its width. */
export function lock(points: readonly V3[], width: readonly number[], across: V3, skin: SkinWeight | ((t: number) => SkinWeight), swatch: string, o: { steps?: number; thick?: number; tint?: number } = {}): Chart {
  const steps = o.steps ?? 8;
  const chart: Chart = { verts: [], tris: [], piece: swatch, swatch, material: 'skin', density: 1 };
  // half the strip of colour, so that neighbours differ
  const from = (o.tint ?? 0) * 0.5;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const p = along(points, t);
    const dir = norm(sub(along(points, t + 0.06), along(points, t - 0.06)));
    const up = norm(cross(dir, across));
    const side = cross(up, dir);
    const w = ramp(width, t);
    const thick = o.thick ?? 0.22;
    for (const [x, y, u] of [[-1, 0, 0], [-0.4, thick, 0.3], [0.4, thick, 0.7], [1, 0, 1], [0.4, -thick, 0.7], [-0.4, -thick, 0.3]]) {
      chart.verts.push({
        p: add(p, add(mul(side, x * w), mul(up, y * w))),
        n: norm(add(mul(side, x * 0.7), mul(up, y ? Math.sign(y) : 0.3))),
        skin: typeof skin === 'function' ? skin(t) : skin,
        uv: [from + u * 0.5, t],
      });
    }
    if (i) for (let k = 0; k < 6; k++) {
      const [a, b] = [(i - 1) * 6 + k, (i - 1) * 6 + ((k + 1) % 6)];
      chart.tris.push(a, b, b + 6, a, b + 6, a + 6);
    }
  }
  return chart;
}

/**
 * Flat strand of a mane: thinner than `lock`, its end cut at a slant (`cut`, in widths). `out` points away from the body of
 * hair; the shading leans that way, so that the strands read as one soft mass.
 */
export function strand(points: readonly V3[], width: readonly number[], across: V3, out: V3, skin: SkinWeight, swatch: string, o: { steps?: number; cut?: number; tint?: number; cup?: number } = {}): Chart {
  const steps = o.steps ?? 7;
  const chart: Chart = { verts: [], tris: [], piece: swatch, swatch, material: 'skin', density: 1 };
  const from = (o.tint ?? 0) * 0.5;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const p = along(points, t);
    const dir = norm(sub(along(points, t + 0.06), along(points, t - 0.06)));
    const up = norm(cross(dir, across));
    const side = cross(up, dir);
    const lift = dot(up, out) < 0 ? -1 : 1;
    const w = ramp(width, t);
    const cup = o.cup ?? 0.16;
    // the two faces share no vertices: the baker turns every triangle towards its normals
    for (const face of [1, -1]) for (const x of [-1, 0, 1]) {
      const y = x ? 0 : cup + 0.05 * face;
      const slant = i === steps ? x * (o.cut ?? 0) * w : 0;
      chart.verts.push({
        p: add(p, add(add(mul(side, x * w), mul(up, y * w * lift)), mul(dir, slant))),
        n: norm(add(add(mul(up, face * lift), mul(side, x * 0.35)), mul(out, face > 0 ? 0.7 : 0.3))),
        skin,
        uv: [from + (x + 1) * 0.25, t],
      });
    }
    if (i) for (const k of [0, 1, 3, 4]) {
      const [a, b] = [(i - 1) * 6 + k, (i - 1) * 6 + k + 1];
      chart.tris.push(a, b, b + 6, a, b + 6, a + 6);
    }
  }
  return chart;
}

/** Head space: unit size, looking along +Z, tipped down by `pitch`. */
export interface Frame {
  readonly P: (x: number, y: number, z: number) => V3;
  readonly local: (p: V3) => V3;
}
export function frame(at: V3, size: number, pitch = 0): Frame {
  const [c, s] = [Math.cos(pitch), Math.sin(pitch)];
  return {
    P: (x, y, z) => add(at, mul([x, y * c - z * s, y * s + z * c], size)),
    local: (p) => {
      const d = mul(sub(p, at), 1 / size);
      return [d[0], d[1] * c + d[2] * s, d[2] * c - d[1] * s];
    },
  };
}
/** Nearest distance from a point to any of the shapes. */
export const nearest = (shapes: readonly Shape[], p: V3): number => shapes.reduce((d, s) => Math.min(d, s.d(p[0], p[1], p[2])), 1e3);
