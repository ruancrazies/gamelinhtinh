/**
 * Phase 7B (rev2) — Asymmetric Gothic White-Gold block-out generator for Nghịch Thiên thành (~480 m wide).
 *
 * Art direction (inspired by `docs/phase7_reference/upf78ydl55l51.jpg`, plus Gothic detail references):
 *  - Original white-gold Gothic floating citadel (no recognizable landmark copied from other games,
 *    no Eastern palace roofs, no round cylinder+cone cartoon towers).
 *  - Asymmetric fractured mountain underside (`y = 0 .. -315 m`, roughly matching the citadel's height
 *    above deck `~302 m`): jagged non-circular broken perimeter with protruding crags, recessed coves
 *    and exposed cliff strata, built from 4 main offset rock root clusters of unequal depth
 *    (`-315 / -255 / -210 / -175 m`), ~30 varied hanging spires, plus seeded asymmetric clusters of
 *    satellite floating shards.
 *  - Dense pyramidal Gothic cityscape rising along a clear ceremonial spine (South Forecourt ->
 *    Pointed-Arch Bridge -> Main Gothic Gate -> Grand Stair -> Mid-City -> Sanctum Grand Stair ->
 *    overwhelming Central Cathedral), flanked by asymmetric tiered quarters, terraced halls, walls
 *    and skybridges (minimal empty courtyard).
 *  - Central Cathedral rises to ~158 m roof ridge with cruciform nave/transept, 12 double-tier
 *    flying buttresses, asymmetric twin facade towers (`+208 / +196 m`), pointed-arch portals,
 *    and a towering Central Belfry Spire reaching `+302 m` well above every other structure.
 *  - Material split: ~90% luminous white/pale limestone + deep cool-grey stone recesses & slate roofs;
 *    gold reserved strictly for accents (3 domes, spire finials, selected roof ridges).
 *
 * Geometry is grouped by material (7 draw calls at LOD0/LOD1, 6 at LOD2).
 * Walkable decks, stairs, bridge and fractured rock body form the solid/walk layer; architecture uses
 * `DECOR_` (drawn, shadow-casting, imposter-baked) paired with explicit colliders so portals stay open.
 */
import type { LocalCollider } from '../../src/shared/meshLandmarks.ts';
import { SeededRNG } from '../../src/shared/rng.ts';
import { computeFlatNormals, type MeshPart, type PbrMaterial } from './glb.ts';

export interface CitadelSourceModel {
  readonly lods: MeshPart[][];
  readonly walk: Map<string, MeshPart[]>;
  readonly colliders: LocalCollider[];
}

// ----------------------------------------------------------------------------------------------- materials

const MAT_UNDER_ROCK: PbrMaterial = { name: 'citadel_under_rock', baseColor: [0.46, 0.48, 0.53], roughness: 0.92, metalness: 0.0 };
const MAT_DECK_STONE: PbrMaterial = { name: 'citadel_deck_stone', baseColor: [0.70, 0.69, 0.67], roughness: 0.88, metalness: 0.0 };
const MAT_WHITE_STONE: PbrMaterial = { name: 'citadel_white_stone', baseColor: [0.88, 0.87, 0.85], roughness: 0.76, metalness: 0.0 };
const MAT_RECESS_STONE: PbrMaterial = { name: 'citadel_recess_stone', baseColor: [0.36, 0.39, 0.45], roughness: 0.86, metalness: 0.04 };
const MAT_SLATE_ROOF: PbrMaterial = { name: 'citadel_slate_roof', baseColor: [0.58, 0.61, 0.68], roughness: 0.70, metalness: 0.12 };
const MAT_GOLD_ACCENT: PbrMaterial = { name: 'citadel_gold_accent', baseColor: [0.85, 0.68, 0.30], roughness: 0.32, metalness: 0.74 };

// ----------------------------------------------------------------------------------------- deterministic noise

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
    v += noise2(x * f, z * f, s + o * 23) * amp;
    amp *= 0.5;
    f *= 2.04;
  }
  return v;
}

function ridge(x: number, z: number, s: number): number {
  return 1 - Math.abs(noise2(x, z, s));
}

// --------------------------------------------------------------------------------------------- mesh builder

type RGB = readonly [number, number, number];

class Builder {
  readonly pos: number[] = [];
  readonly col: number[] = [];
  readonly idx: number[] = [];

  v(x: number, y: number, z: number, c: RGB = [1, 1, 1]): number {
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

  /** Emits a crisp unshared-vertex flat-shaded triangle (essential for sharp angular fractured rock). */
  flatTri(
    p0: readonly [number, number, number],
    p1: readonly [number, number, number],
    p2: readonly [number, number, number],
    c0: RGB,
    c1: RGB,
    c2: RGB,
  ): void {
    const a = this.v(p0[0], p0[1], p0[2], c0);
    const b = this.v(p1[0], p1[1], p1[2], c1);
    const c = this.v(p2[0], p2[1], p2[2], c2);
    this.tri(a, b, c);
  }

  /** Emits a crisp unshared-vertex flat-shaded quad (splits into two sharp planar cliff facets). */
  flatQuad(
    p0: readonly [number, number, number],
    p1: readonly [number, number, number],
    p2: readonly [number, number, number],
    p3: readonly [number, number, number],
    c0: RGB,
    c1: RGB,
    c2: RGB,
    c3: RGB,
  ): void {
    this.flatTri(p0, p1, p2, c0, c1, c2);
    this.flatTri(p0, p2, p3, c0, c2, c3);
  }

  /** Axis-aligned or Y-rotated closed box with base at `y0` and top at `y0 + h`. */
  box(cx: number, y0: number, cz: number, w: number, h: number, d: number, rotY = 0, shade: RGB = [1, 1, 1], topOnly = false): void {
    const hw = w * 0.5;
    const hd = d * 0.5;
    const y1 = y0 + h;
    const c = Math.cos(rotY);
    const s = Math.sin(rotY);
    const pt = (lx: number, y: number, lz: number, col: RGB): number =>
      this.v(cx + lx * c + lz * s, y, cz - lx * s + lz * c, col);

    const topCol: RGB = [Math.min(1, shade[0] * 1.04), Math.min(1, shade[1] * 1.04), Math.min(1, shade[2] * 1.04)];
    const sideCol: RGB = [shade[0] * 0.93, shade[1] * 0.93, shade[2] * 0.96];
    const botCol: RGB = [shade[0] * 0.72, shade[1] * 0.72, shade[2] * 0.76];

    this.quad(pt(-hw, y1, -hd, topCol), pt(-hw, y1, hd, topCol), pt(hw, y1, hd, topCol), pt(hw, y1, -hd, topCol));
    if (topOnly) return;

    this.quad(pt(-hw, y0, -hd, botCol), pt(hw, y0, -hd, botCol), pt(hw, y0, hd, botCol), pt(-hw, y0, hd, botCol));
    const side = (x0: number, z0: number, x1: number, z1: number): void => {
      this.quad(pt(x0, y0, z0, sideCol), pt(x1, y0, z1, sideCol), pt(x1, y1, z1, sideCol), pt(x0, y1, z0, sideCol));
    };
    side(-hw, hd, hw, hd);
    side(hw, hd, hw, -hd);
    side(hw, -hd, -hw, -hd);
    side(-hw, -hd, -hw, hd);
  }

  /** Sloped ramp / stair prism from (x0,y0,z0) to (x1,y1,z1) with outward +Y top normal. */
  ramp(
    x0: number, y0: number, z0: number,
    x1: number, y1: number, z1: number,
    width: number,
    thick: number,
    shade: RGB = [1, 1, 1],
    topOnly = false,
  ): void {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz) || 1;
    const rx = (-dz / len) * (width * 0.5);
    const rz = (dx / len) * (width * 0.5);
    const tc: RGB = [shade[0] * 1.02, shade[1] * 1.02, shade[2] * 1.02];
    const sc: RGB = [shade[0] * 0.85, shade[1] * 0.85, shade[2] * 0.89];

    const a0 = this.v(x0 - rx, y0, z0 - rz, tc);
    const a1 = this.v(x0 + rx, y0, z0 + rz, tc);
    const b1 = this.v(x1 + rx, y1, z1 + rz, tc);
    const b0 = this.v(x1 - rx, y1, z1 - rz, tc);
    this.quad(a0, a1, b1, b0);
    if (topOnly) return;

    const da0 = this.v(x0 - rx, y0 - thick, z0 - rz, sc);
    const da1 = this.v(x0 + rx, y0 - thick, z0 + rz, sc);
    const db1 = this.v(x1 + rx, y1 - thick, z1 + rz, sc);
    const db0 = this.v(x1 - rx, y1 - thick, z1 - rz, sc);
    this.quad(da0, db0, db1, da1);
    this.quad(a0, b0, db0, da0);
    this.quad(a1, da1, db1, b1);
    this.quad(a0, da0, da1, a1);
    this.quad(b0, b1, db1, db0);
  }

  /** Square or octagonal spire pyramid (NEVER a smooth round cone: 4 or 8 crisp faceted faces). */
  pyramid(cx: number, cz: number, y0: number, y1: number, r0: number, r1: number, sides: 4 | 8, rotY = 0, shade: RGB = [1, 1, 1]): void {
    const botCol: RGB = [shade[0] * 0.88, shade[1] * 0.88, shade[2] * 0.92];
    const topCol: RGB = [Math.min(1, shade[0] * 1.06), Math.min(1, shade[1] * 1.06), Math.min(1, shade[2] * 1.05)];
    const off = rotY + Math.PI / sides;
    for (let i = 0; i < sides; i++) {
      const a0 = off + (i / sides) * Math.PI * 2;
      const a1 = off + ((i + 1) / sides) * Math.PI * 2;
      const b0 = this.v(cx + Math.cos(a0) * r0, y0, cz + Math.sin(a0) * r0, botCol);
      const b1 = this.v(cx + Math.cos(a1) * r0, y0, cz + Math.sin(a1) * r0, botCol);
      if (r1 <= 1e-4) {
        const apex = this.v(cx, y1, cz, topCol);
        this.tri(b0, apex, b1);
      } else {
        const t0 = this.v(cx + Math.cos(a0) * r1, y1, cz + Math.sin(a0) * r1, topCol);
        const t1 = this.v(cx + Math.cos(a1) * r1, y1, cz + Math.sin(a1) * r1, topCol);
        this.quad(b0, t0, t1, b1);
      }
    }
    if (r1 > 1e-4) {
      const cap = this.v(cx, y1, cz, topCol);
      const ring: number[] = [];
      for (let i = 0; i < sides; i++) {
        const a = off + (i / sides) * Math.PI * 2;
        ring.push(this.v(cx + Math.cos(a) * r1, y1, cz + Math.sin(a) * r1, topCol));
      }
      for (let i = 0; i < sides; i++) this.tri(ring[i], cap, ring[(i + 1) % sides]);
    }
  }

  /** Pointed Gothic dome (ogival profile — used strictly for the 3 gold dome accents). */
  pointedDome(cx: number, cz: number, y0: number, r: number, h: number, segs: number, rings: number, shade: RGB = [1, 1, 1]): void {
    const rows: number[][] = [];
    for (let k = 0; k < rings; k++) {
      const f = k / rings;
      // Ogival / pointed dome curve
      const rad = r * Math.pow(Math.cos(f * Math.PI * 0.5), 0.72);
      const y = y0 + h * Math.sin(f * Math.PI * 0.5);
      const row: number[] = [];
      const s = 0.88 + 0.16 * f;
      for (let i = 0; i < segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        row.push(this.v(cx + Math.cos(a) * rad, y, cz + Math.sin(a) * rad, [shade[0] * s, shade[1] * s, shade[2] * s]));
      }
      rows.push(row);
    }
    const apex = this.v(cx, y0 + h * 1.08, cz, [Math.min(1, shade[0] * 1.08), Math.min(1, shade[1] * 1.06), shade[2]]);
    for (let k = 1; k < rows.length; k++) {
      for (let i = 0; i < segs; i++) {
        const j = (i + 1) % segs;
        this.quad(rows[k - 1][i], rows[k][i], rows[k][j], rows[k - 1][j]);
      }
    }
    const last = rows[rows.length - 1];
    for (let i = 0; i < segs; i++) this.tri(last[i], apex, last[(i + 1) % segs]);
  }

  /** Steep Gothic gable roof along local Z (width `w`, ridge height `h`, length `d`). */
  gableRoof(cx: number, y0: number, cz: number, w: number, h: number, d: number, rotY = 0, shade: RGB = [1, 1, 1]): void {
    const hw = w * 0.5;
    const hd = d * 0.5;
    const c = Math.cos(rotY);
    const s = Math.sin(rotY);
    const pt = (lx: number, y: number, lz: number, col: RGB): number =>
      this.v(cx + lx * c + lz * s, y, cz - lx * s + lz * c, col);
    const slopeCol: RGB = [shade[0] * 0.98, shade[1] * 0.98, shade[2] * 1.0];
    const gableCol: RGB = [shade[0] * 0.88, shade[1] * 0.88, shade[2] * 0.92];

    this.quad(pt(hw, y0, -hd, slopeCol), pt(0, y0 + h, -hd, slopeCol), pt(0, y0 + h, hd, slopeCol), pt(hw, y0, hd, slopeCol));
    this.quad(pt(-hw, y0, hd, slopeCol), pt(0, y0 + h, hd, slopeCol), pt(0, y0 + h, -hd, slopeCol), pt(-hw, y0, -hd, slopeCol));
    this.tri(pt(-hw, y0, hd, gableCol), pt(hw, y0, hd, gableCol), pt(0, y0 + h, hd, gableCol));
    this.tri(pt(hw, y0, -hd, gableCol), pt(-hw, y0, -hd, gableCol), pt(0, y0 + h, -hd, gableCol));
  }

  /**
   * True open pointed-arch spandrel spanning width `spanW` (opening width `openW`, arch spring `springY`,
   * apex `apexY`, wall top `topY`, depth `depth`) rotated around Y. Built from left & right spandrel piers
   * so players and sightlines pass cleanly through the pointed Gothic opening.
   */
  pointedArchHeader(
    cx: number, cz: number,
    springY: number, apexY: number, topY: number,
    spanW: number, openW: number, depth: number,
    rotY = 0,
    segs = 4,
    shade: RGB = [1, 1, 1],
  ): void {
    const hs = spanW * 0.5;
    const ho = openW * 0.5;
    const hd = depth * 0.5;
    const c = Math.cos(rotY);
    const s = Math.sin(rotY);
    const pt = (lx: number, y: number, lz: number, col: RGB): number =>
      this.v(cx + lx * c + lz * s, y, cz - lx * s + lz * c, col);
    const fCol: RGB = [shade[0] * 0.98, shade[1] * 0.98, shade[2] * 1.0];
    const uCol: RGB = [shade[0] * 0.72, shade[1] * 0.74, shade[2] * 0.80];

    // Sample half-arch curve from x = ho (y = springY) to x = 0 (y = apexY)
    const archPt = (t: number, side: 1 | -1): [number, number] => {
      // Ogival curve: x tapers nonlinearly to sharp apex
      const x = side * ho * (1 - Math.pow(t, 1.35));
      const y = springY + (apexY - springY) * Math.sin(t * Math.PI * 0.5);
      return [x, y];
    };

    for (const side of [-1, 1] as const) {
      for (let i = 0; i < segs; i++) {
        const [x0, y0] = archPt(i / segs, side);
        const [x1, y1] = archPt((i + 1) / segs, side);
        const outerX = side * hs;
        // Front (+Z) and back (-Z) spandrel quads between arch intrados and horizontal topY
        if (side === 1) {
          this.quad(pt(x1, y1, hd, fCol), pt(x0, y0, hd, fCol), pt(x0, topY, hd, fCol), pt(x1, topY, hd, fCol));
          this.quad(pt(x0, y0, -hd, fCol), pt(x1, y1, -hd, fCol), pt(x1, topY, -hd, fCol), pt(x0, topY, -hd, fCol));
          // Arch soffit (underside)
          this.quad(pt(x0, y0, hd, uCol), pt(x1, y1, hd, uCol), pt(x1, y1, -hd, uCol), pt(x0, y0, -hd, uCol));
        } else {
          this.quad(pt(x0, y0, hd, fCol), pt(x1, y1, hd, fCol), pt(x1, topY, hd, fCol), pt(x0, topY, hd, fCol));
          this.quad(pt(x1, y1, -hd, fCol), pt(x0, y0, -hd, fCol), pt(x0, topY, -hd, fCol), pt(x1, topY, -hd, fCol));
          this.quad(pt(x1, y1, hd, uCol), pt(x0, y0, hd, uCol), pt(x0, y0, -hd, uCol), pt(x1, y1, -hd, uCol));
        }
        // Top cap slice
        const xa = Math.min(x0, x1);
        const xb = Math.max(x0, x1);
        this.quad(pt(xa, topY, -hd, fCol), pt(xa, topY, hd, fCol), pt(xb, topY, hd, fCol), pt(xb, topY, -hd, fCol));
        if (i === 0 && hs > ho + 0.1) {
          // Outer haunch fill from ho to hs
          const hx0 = Math.min(side * ho, outerX);
          const hx1 = Math.max(side * ho, outerX);
          this.quad(pt(hx0, springY, hd, fCol), pt(hx1, springY, hd, fCol), pt(hx1, topY, hd, fCol), pt(hx0, topY, hd, fCol));
          this.quad(pt(hx1, springY, -hd, fCol), pt(hx0, springY, -hd, fCol), pt(hx0, topY, -hd, fCol), pt(hx1, topY, -hd, fCol));
          this.quad(pt(hx0, topY, -hd, fCol), pt(hx0, topY, hd, fCol), pt(hx1, topY, hd, fCol), pt(hx1, topY, -hd, fCol));
        }
      }
    }
  }

  /**
   * Fractured mountain rock spire / root cluster extending downward from `yTop` to `yTip`.
   * Uses unshared flat-shaded facets so every cleavage plane and cliff strata ledge reads razor-sharp.
   */
  mountainRoot(
    cx: number, cz: number,
    yTop: number, yTip: number,
    rx: number, rz: number,
    segs: number, rings: number,
    seed: number,
    leanX = 0, leanZ = 0,
    capTop = false,
  ): void {
    const pts: Array<Array<[number, number, number]>> = [];
    const cols: Array<Array<RGB>> = [];
    for (let k = 0; k < rings; k++) {
      const f = 1 - k / rings; // 1 at top -> >0 near tip
      // Stepped rock strata breaks + sharp angular vertical cleavage ribs
      const strataStep = ((k % 2 === 0) ? 0.08 : -0.05) * f;
      const y = yTip + (yTop - yTip) * Math.pow(f, 0.84);
      const ox = cx + leanX * (1 - f);
      const oz = cz + leanZ * (1 - f);
      const rowP: Array<[number, number, number]> = [];
      const rowC: Array<RGB> = [];
      for (let i = 0; i < segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const crag = 0.64 + 0.56 * ridge(ca * 2.1 + seed * 0.13, sa * 2.1 + k * 0.48, seed)
          + 0.22 * fbm(ca * 3.4 + k * 0.7, sa * 3.4, seed + 41, 2);
        const scale = Math.max(0.08, (Math.pow(f, 0.92) + strataStep) * crag);
        const strataTone = 0.66 + 0.34 * f + ((k % 2 === 0) ? 0.08 : -0.07)
          + 0.10 * ridge(ca * 2.2, sa * 2.2, seed + 7);
        const s = Math.max(0.50, Math.min(1.08, strataTone));
        rowP.push([ox + ca * rx * scale, y, oz + sa * rz * scale]);
        rowC.push([s * 0.97, s * 0.98, s * 1.04]);
      }
      pts.push(rowP);
      cols.push(rowC);
    }
    const tipP: [number, number, number] = [cx + leanX, yTip, cz + leanZ];
    const tipC: RGB = [0.56, 0.58, 0.64];
    for (let r = 1; r < pts.length; r++) {
      for (let i = 0; i < segs; i++) {
        const j = (i + 1) % segs;
        this.flatQuad(
          pts[r - 1][i], pts[r - 1][j], pts[r][j], pts[r][i],
          cols[r - 1][i], cols[r - 1][j], cols[r][j], cols[r][i],
        );
      }
    }
    const lastP = pts[pts.length - 1];
    const lastC = cols[cols.length - 1];
    for (let i = 0; i < segs; i++) {
      const j = (i + 1) % segs;
      this.flatTri(lastP[i], lastP[j], tipP, lastC[i], lastC[j], tipC);
    }

    if (capTop) {
      const topP = pts[0];
      const topC = cols[0];
      const capP: [number, number, number] = [cx, yTop + Math.min(rx, rz) * 0.18, cz];
      const capC: RGB = [0.96, 0.97, 1.0];
      for (let i = 0; i < segs; i++) {
        const j = (i + 1) % segs;
        this.flatTri(topP[i], capP, topP[j], topC[i], capC, topC[j]);
      }
    }
  }

  part(name: string, material: PbrMaterial): MeshPart {
    const positions = Float32Array.from(this.pos);
    const indices = Uint32Array.from(this.idx);
    const normals = new Float32Array(positions.length);
    computeFlatNormals(positions, indices, normals);
    return { name, positions, normals, colors: Float32Array.from(this.col), indices, material };
  }
}

// ----------------------------------------------------------------------------------------- island perimeter

interface CitadelLodSpec {
  readonly rimSegs: number;
  readonly mainRings: number;
  readonly rootSegs: number;
  readonly rootRings: number;
  readonly minorSpireCount: number;
  readonly satelliteCount: number;
  readonly detailLevel: 0 | 1 | 2;
}

const TIER1_Y = 0;
const TIER_EAST_Y = 12;
const TIER2_Y = 22;
const TIER3_Y = 46;

/**
 * Strongly asymmetric fractured island outline (~480 m average width, craggy headlands and deep coves —
 * never a circle!). Angle `a = 0` is +X (East), `a = pi/2` is +Z (South gate approach).
 */
function jaggedIslandRadius(a: number): number {
  const c = Math.cos(a);
  const s = Math.sin(a);
  // Base irregular quadrilateral-like mountain footprint (~480 m span E-W, ~430 m N-S)
  let r = 226;
  // Major protruding rocky headlands (crags) & recessed fractured coves
  const bump = (angDeg: number, amp: number, width: number): number => {
    const d = Math.atan2(Math.sin(a - (angDeg * Math.PI) / 180), Math.cos(a - (angDeg * Math.PI) / 180));
    return amp * Math.exp(-(d * d) / (2 * width * width));
  };
  r += bump(20, 44, 0.34);    // East-South-East rocky promontory
  r += bump(60, -48, 0.24);   // South-East cliff cove beside main gate
  r += bump(90, -14, 0.22);   // South gate ledge (bridge meets here at ~204 m)
  r += bump(126, 34, 0.28);   // South-West headland
  r += bump(165, -42, 0.25);  // West fractured bay
  r += bump(212, 48, 0.34);   // North-West high crag (Abbey side)
  r += bump(256, -34, 0.26);  // North-West rear notch
  r += bump(292, 32, 0.30);   // North-East apse cliff
  r += bump(342, -38, 0.24);  // East cliff indentation

  // Sharp angular rock fracture facets (multi-frequency ridged noise)
  const fracture = 18 * (ridge(c * 2.6 + 3.1, s * 2.6 - 1.7, 911) - 0.5)
    + 9 * fbm(c * 5.2, s * 5.2, 929, 2);
  return Math.max(152, r + fracture);
}

/** Asymmetric Tier 2 inner plateau outline (shifted slightly West-North, non-concentric). */
function tier2Radius(a: number): number {
  const c = Math.cos(a);
  const s = Math.sin(a);
  let r = 132 + 18 * Math.cos(a + 0.6) - 14 * Math.sin(2 * a - 0.5);
  r += 10 * (ridge(c * 2.4 + 1.2, s * 2.4 + 2.3, 419) - 0.5);
  return r;
}

// ----------------------------------------------------------------------------------------- fractured underside

/**
 * Builds an uprooted mountain underside (`y = 0 .. -315 m`):
 *  - Stepped cliff rim skirt showing stratified broken rock layers around the jagged perimeter;
 *  - 4 massive offset mountain root clusters of different depths (`-315 / -255 / -210 / -175 m`);
 *  - ~30 smaller irregular hanging stalactite spires clustered asymmetrically around the roots;
 *  - Dedicated craggy rock pillar under the cantilevered South Forecourt.
 */
function buildFracturedUnderside(rock: Builder, spec: CitadelLodSpec): void {
  const segs = spec.rimSegs;
  const pts: Array<Array<[number, number, number]>> = [];
  const cols: Array<Array<RGB>> = [];
  const mainTipX = -18;
  const mainTipZ = -42;
  // Upper cliff crust tapers sharply into 5 distinct uprooted mountain fangs (no bloated clay belly!)
  const coreTipY = -205;

  // Rim row at y = 0
  const rimP: Array<[number, number, number]> = [];
  const rimC: Array<RGB> = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const r = jaggedIslandRadius(a);
    rimP.push([Math.cos(a) * r, TIER1_Y, Math.sin(a) * r]);
    rimC.push([0.96, 0.96, 0.99]);
  }
  pts.push(rimP);
  cols.push(rimC);

  // Stratified angular cliff crust tapering swiftly inward so the 5 massive fangs separate clearly below
  for (let k = 0; k < spec.mainRings; k++) {
    const f = 1 - k / spec.mainRings; // 1 near top -> >0 at core tip
    const rowP: Array<[number, number, number]> = [];
    const rowC: Array<RGB> = [];
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      // Exposed broken rock strata ledges near rim, then steep faceted taper inward
      const strataLedge = k === 0 ? 1.01 : k === 1 ? 0.91 : k === 2 ? 0.95 : Math.pow(f, 1.48) * (1 + ((k % 2 === 0) ? 0.08 : -0.06));
      const crag = 0.72 + 0.48 * ridge(ca * 3.1 + k * 0.46, sa * 3.1 - k * 0.31, 271)
        + 0.18 * fbm(ca * 5.2 + k, sa * 5.2, 283, 2);
      const rr = jaggedIslandRadius(a) * strataLedge * (k <= 1 ? (0.94 + 0.08 * crag) : crag);
      const y = k === 0
        ? -14
        : k === 1
          ? -36
          : k === 2
            ? -56
            : coreTipY + (-56 - coreTipY) * Math.pow(f, 0.85) + 16 * fbm(ca * 2.8 + k, sa * 2.8, 293, 2);
      const blend = 1 - f;
      const vx = ca * rr + mainTipX * blend * 0.7;
      const vz = sa * rr + mainTipZ * blend * 0.7;
      const strataBand = 0.68 + 0.28 * f + ((k % 2 === 0) ? 0.09 : -0.07) + 0.10 * ridge(ca * 2.4, sa * 2.4, 307);
      const s = Math.max(0.50, Math.min(1.06, strataBand));
      rowP.push([vx, y, vz]);
      rowC.push([s * 0.97, s * 0.98, s * 1.04]);
    }
    pts.push(rowP);
    cols.push(rowC);
  }
  const tipP: [number, number, number] = [mainTipX, coreTipY - 14, mainTipZ];
  const tipC: RGB = [0.56, 0.58, 0.64];
  for (let r = 1; r < pts.length; r++) {
    for (let i = 0; i < segs; i++) {
      const j = (i + 1) % segs;
      rock.flatQuad(
        pts[r - 1][i], pts[r - 1][j], pts[r][j], pts[r][i],
        cols[r - 1][i], cols[r - 1][j], cols[r][j], cols[r][i],
      );
    }
  }
  const lastP = pts[pts.length - 1];
  const lastC = cols[cols.length - 1];
  for (let i = 0; i < segs; i++) {
    const j = (i + 1) % segs;
    rock.flatTri(lastP[i], lastP[j], tipP, lastC[i], lastC[j], tipC);
  }

  // 5 massive separated jagged mountain root fangs of unequal depth (-328 / -276 / -240 / -212 / -258 m)
  const roots: readonly { x: number; z: number; rx: number; rz: number; yTop: number; tipY: number; lx: number; lz: number; seed: number }[] = [
    // Deepest core fang beneath the Central Cathedral (-328 m)
    { x: -12, z: -64, rx: 64, rz: 58, yTop: -20, tipY: -328, lx: -16, lz: -20, seed: 401 },
    // Huge West-Southwest jagged root fang (-276 m)
    { x: -128, z: 38, rx: 56, rz: 52, yTop: -12, tipY: -276, lx: -26, lz: 16, seed: 431 },
    // East-Southeast promontory fang (-240 m)
    { x: 132, z: 54, rx: 52, rz: 46, yTop: -12, tipY: -240, lx: 22, lz: 18, seed: 461 },
    // North-East crag fang (-212 m)
    { x: 108, z: -102, rx: 48, rz: 44, yTop: -14, tipY: -212, lx: 18, lz: -18, seed: 491 },
    // North-West high Abbey headland fang (-258 m)
    { x: -124, z: -116, rx: 52, rz: 46, yTop: -12, tipY: -258, lx: -22, lz: -18, seed: 521 },
  ];
  for (const rt of roots) {
    rock.mountainRoot(rt.x, rt.z, rt.yTop, rt.tipY, rt.rx, rt.rz, spec.rootSegs, spec.rootRings, rt.seed, rt.lx, rt.lz, false);
  }

  // Seeded irregular clusters of razor-faceted hanging stalactites around the 5 fangs & broken rim
  const rng = new SeededRNG(77021);
  for (let i = 0; i < spec.minorSpireCount; i++) {
    const parent = roots[i % roots.length];
    const ang = rng.range(0, Math.PI * 2);
    const dist = rng.range(20, 108);
    const sx = parent.x + Math.cos(ang) * dist;
    const sz = parent.z + Math.sin(ang) * dist;
    const a = Math.atan2(sz, sx);
    const maxR = jaggedIslandRadius(a) * 0.94;
    const curR = Math.hypot(sx, sz);
    const k = curR > maxR ? maxR / curR : 1;
    const px = sx * k;
    const pz = sz * k;
    const rad = rng.range(10, 26);
    const depth = rng.range(95, 245);
    const leanX = rng.range(-15, 15);
    const leanZ = rng.range(-15, 15);
    rock.mountainRoot(px, pz, -10, -10 - depth, rad, rad * rng.range(0.7, 1.3), Math.max(5, spec.rootSegs - 3), Math.max(3, spec.rootRings - 2), 600 + i * 19, leanX, leanZ, false);
  }

  // Fractured crag supporting the South Forecourt Plaza (z = +270..+310 m)
  rock.mountainRoot(0, 288, TIER1_Y - 6, -155, 36, 32, Math.max(7, spec.rootSegs - 1), spec.rootRings, 811, 6, 12, false);
}

// ----------------------------------------------------------------------------------------- walkable decks

function addJaggedDisc(
  deck: Builder,
  skirt: Builder | null,
  cx: number,
  cz: number,
  yTop: number,
  yBot: number,
  radiusFn: (a: number) => number,
  segs: number,
  shade: RGB,
): void {
  const centre = deck.v(cx, yTop, cz, shade);
  const ring: number[] = [];
  const skTop: number[] = [];
  const skBot: number[] = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const r = radiusFn(a);
    const x = cx + Math.cos(a) * r;
    const z = cz + Math.sin(a) * r;
    const s = 0.93 + 0.1 * fbm(x * 0.015, z * 0.015, 37, 2);
    ring.push(deck.v(x, yTop, z, [shade[0] * s, shade[1] * s, shade[2] * s]));
    if (skirt) {
      skTop.push(skirt.v(x, yTop, z, [0.92, 0.92, 0.95]));
      skBot.push(skirt.v(x, yBot, z, [0.70, 0.72, 0.78]));
    }
  }
  for (let i = 0; i < segs; i++) {
    const j = (i + 1) % segs;
    deck.tri(centre, ring[j], ring[i]);
    if (skirt) skirt.quad(skTop[i], skTop[j], skBot[j], skBot[i]);
  }
}

/**
 * Walkable multi-tier decks, staircases and bridges shared by LOD visuals and the `.walk.bin` rasterizer.
 * All stairs stay <= 21.8 deg so players walk seamlessly from South Forecourt -> Tier 1 -> Tier 2 -> Tier 3.
 */
function buildWalkableStructure(deck: Builder, rock: Builder | null, spec: CitadelLodSpec, topOnly: boolean): void {
  // 1. Tier 1 jagged outer deck (y = 0)
  addJaggedDisc(deck, null, 0, 0, TIER1_Y, TIER1_Y - 14, jaggedIslandRadius, spec.rimSegs, [0.96, 0.96, 0.95]);

  // 2. South Forecourt (y = 0, z = +265..+310 m) & Pointed-Arch Bridge deck (z = +194..+268 m)
  deck.box(0, TIER1_Y - 8, 288, 54, 8, 46, 0, [0.97, 0.96, 0.95], topOnly);
  deck.box(0, TIER1_Y - 6, 231, 20, 6, 76, 0, [0.96, 0.95, 0.94], topOnly);

  // 3. Asymmetric East Mid-Terrace (y = +12 m, x = +62..+186, z = -105..+82)
  deck.box(124, TIER1_Y - 10, -12, 124, TIER_EAST_Y - (TIER1_Y - 10), 186, -0.06, [0.97, 0.96, 0.95], topOnly);
  // Ramp Tier 1 -> East Mid-Terrace (z = +116 -> +80, 36 m run / 12 m rise = 18.4 deg)
  deck.ramp(108, TIER1_Y, 118, 108, TIER_EAST_Y, 80, 14, 5, [0.96, 0.95, 0.94], topOnly);

  // 4. Tier 2 Asymmetric Upper City plateau (y = +22 m, shifted slightly West-North at (-18, -14))
  addJaggedDisc(deck, rock, -18, -14, TIER2_Y, TIER1_Y - 12, tier2Radius, Math.max(20, Math.floor(spec.rimSegs * 0.65)), [0.98, 0.98, 0.97]);

  // 5. Main Ceremonial Stair 1 -> 2 along spine (z = +168 -> +106 m, 62 m run / 22 m rise = 19.5 deg)
  deck.ramp(0, TIER1_Y, 168, 0, TIER2_Y, 104, 24, 6, [0.99, 0.98, 0.97], topOnly);
  // Skybridge / ramp connecting East Mid-Terrace (+12 m) to Tier 2 (+22 m) (32 m run / 10 m rise = 17.4 deg)
  deck.ramp(122, TIER_EAST_Y, -24, 90, TIER2_Y, -24, 14, 5, [0.97, 0.97, 0.96], topOnly);
  // West auxiliary ramp Tier 1 -> Tier 2 (z = +26, x = -205 -> -142, 63 m run / 22 m rise = 19.2 deg)
  deck.ramp(-204, TIER1_Y, 26, -140, TIER2_Y, 26, 14, 5, [0.95, 0.95, 0.94], topOnly);

  // 6. Tier 3 Grand Cathedral Plinth (y = +46 m, centred at (-6, -80), 132 x 146 m)
  deck.box(-6, TIER1_Y - 10, -80, 132, TIER3_Y - (TIER1_Y - 10), 146, 0, [1.0, 1.0, 0.99], topOnly);
  // Grand Sanctum Stair 2 -> 3 along spine (z = +50 -> -10 m, 60 m run / 24 m rise = 21.8 deg)
  deck.ramp(-6, TIER2_Y, 50, -6, TIER3_Y, -10, 26, 7, [1.0, 0.99, 0.98], topOnly);
}

// ----------------------------------------------------------------------------------------- Gothic architecture

interface ArchBuilders {
  white: Builder;
  recess: Builder;
  slate: Builder;
  gold: Builder;
}

/**
 * Square tiered Gothic tower with corner buttresses, recessed dark lancet windows, 4 corner pinnacles
 * and a steep faceted spire (optionally tipped in gold). ZERO round cylinder+cone shapes.
 */
function addGothicTower(
  b: ArchBuilders,
  x: number,
  y0: number,
  z: number,
  w: number,
  shaftH: number,
  spireH: number,
  rotY: number,
  detail: 0 | 1 | 2,
  opts?: { tiers?: number; goldTip?: boolean; goldBand?: boolean; belfryOpen?: boolean },
): void {
  const tiers = opts?.tiers ?? 2;
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  const wx = (lx: number, lz: number): [number, number] => [x + lx * c + lz * s, z - lx * s + lz * c];

  let curY = y0;
  let curW = w;
  const tierH = shaftH / tiers;

  for (let t = 0; t < tiers; t++) {
    const h = t === 0 ? tierH * 1.12 : tierH * (tiers === 2 ? 0.88 : 0.94);
    // Main square shaft
    b.white.box(x, curY, z, curW, h, curW, rotY, [0.99, 0.99, 1.0]);
    // Stepped plinth / belt cornice
    if (detail <= 1) {
      b.white.box(x, curY + h - 1.8, z, curW * 1.12, 2.2, curW * 1.12, rotY, [0.95, 0.95, 0.98]);
    }
    if (opts?.goldBand && t === tiers - 1 && detail <= 1) {
      b.gold.box(x, curY + h + 0.4, z, curW * 1.14, 1.2, curW * 1.14, rotY, [1.0, 0.96, 0.88]);
    }

    // 4 protruding corner buttress pilasters + corner pinnacles at tier setback
    if (detail <= 1) {
      const bw = curW * 0.22;
      const off = curW * 0.48;
      for (const sx of [-1, 1] as const) {
        for (const sz of [-1, 1] as const) {
          const [bx, bz] = wx(sx * off, sz * off);
          b.white.box(bx, curY, bz, bw, h + 1.5, bw, rotY, [1.0, 1.0, 1.0]);
          if (detail === 0 || t === tiers - 1) {
            const pinH = Math.max(5, bw * 3.4);
            b.white.pyramid(bx, bz, curY + h + 1.5, curY + h + 1.5 + pinH, bw * 0.72, 0, 4, rotY, [1.0, 1.0, 1.0]);
          }
        }
      }
    }

    // Tall recessed dark lancet window slits on all 4 faces (signature Gothic vertical rhythm)
    if (detail === 0 || (detail === 1 && t === tiers - 1)) {
      const winH = h * 0.58;
      const winY = curY + h * 0.24;
      const slits = curW > 14 ? [-curW * 0.17, curW * 0.17] : [0];
      const slitW = curW > 14 ? curW * 0.16 : curW * 0.26;
      for (const so of slits) {
        const [fx, fz] = wx(so, curW * 0.5 + 0.15);
        const [bx, bz] = wx(so, -(curW * 0.5 + 0.15));
        const [rx, rz] = wx(curW * 0.5 + 0.15, so);
        const [lx, lz] = wx(-(curW * 0.5 + 0.15), so);
        b.recess.box(fx, winY, fz, slitW, winH, 0.8, rotY);
        b.recess.box(bx, winY, bz, slitW, winH, 0.8, rotY);
        b.recess.box(rx, winY, rz, 0.8, winH, slitW, rotY);
        b.recess.box(lx, winY, lz, 0.8, winH, slitW, rotY);
        if (detail === 0) {
          // Pointed gablet cap above each window pair
          b.white.gableRoof(fx, winY + winH, fz, slitW * 1.4, slitW * 1.5, 1.4, rotY);
          b.white.gableRoof(bx, winY + winH, bz, slitW * 1.4, slitW * 1.5, 1.4, rotY);
          b.white.gableRoof(rx, winY + winH, rz, slitW * 1.4, slitW * 1.5, 1.4, rotY + Math.PI * 0.5);
          b.white.gableRoof(lx, winY + winH, lz, slitW * 1.4, slitW * 1.5, 1.4, rotY + Math.PI * 0.5);
        }
      }
    }

    curY += h;
    curW *= 0.76;
  }

  // Steep octagonal faceted Gothic spire (pale stone-white or slate, with optional gold finial tip)
  const spireBaseR = curW * 0.68;
  if (opts?.goldTip) {
    const splitY = curY + spireH * 0.68;
    const splitR = spireBaseR * 0.30;
    b.white.pyramid(x, z, curY, splitY, spireBaseR, splitR, 8, rotY, [0.99, 0.99, 1.0]);
    b.gold.pyramid(x, z, splitY, curY + spireH, splitR * 1.06, 0, 8, rotY, [1.0, 0.97, 0.90]);
  } else {
    b.slate.pyramid(x, z, curY, curY + spireH, spireBaseR, 0, 8, rotY, [0.96, 0.97, 1.0]);
  }
}

/**
 * Steep-roofed Gothic hall / chapel / townhouse block with vertical pilaster bays, recessed lancet
 * windows and high pitched gables (used to pack the lower & mid tiers densely).
 */
function addGothicHall(
  b: ArchBuilders,
  x: number,
  y0: number,
  z: number,
  w: number,
  h: number,
  d: number,
  rotY: number,
  detail: 0 | 1 | 2,
  opts?: { goldRidge?: boolean; roofMat?: 'white' | 'slate'; pinnacleCorners?: boolean },
): void {
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  const wx = (lx: number, lz: number): [number, number] => [x + lx * c + lz * s, z - lx * s + lz * c];

  b.white.box(x, y0, z, w, h, d, rotY, [0.98, 0.98, 1.0]);
  const roofH = Math.max(8, w * 0.62);
  const roofB = opts?.roofMat === 'white' ? b.white : b.slate;
  roofB.gableRoof(x, y0 + h, z, w + 1.8, roofH, d + 1.8, rotY, [0.96, 0.97, 1.0]);
  if (opts?.goldRidge && detail <= 1) {
    b.gold.box(x, y0 + h + roofH - 0.8, z, 1.4, 2.0, d + 2.4, rotY, [1.0, 0.96, 0.88]);
  }

  if (detail === 0) {
    // Rhythmic side buttress piers & recessed dark lancet windows along the long walls
    const bays = Math.max(2, Math.min(6, Math.floor(d / 11)));
    const bayStep = d / bays;
    for (let i = 0; i <= bays; i++) {
      const lz = -d * 0.5 + i * bayStep;
      for (const sx of [-1, 1] as const) {
        const [px, pz] = wx(sx * (w * 0.5 + 0.5), lz);
        b.white.box(px, y0, pz, 2.2, h + 1.5, 2.2, rotY);
        if (opts?.pinnacleCorners && (i === 0 || i === bays)) {
          b.white.pyramid(px, pz, y0 + h + 1.5, y0 + h + 8.5, 1.5, 0, 4, rotY);
        }
      }
      if (i < bays) {
        const mz = lz + bayStep * 0.5;
        for (const sx of [-1, 1] as const) {
          const [rx, rz] = wx(sx * (w * 0.5 + 0.15), mz);
          b.recess.box(rx, y0 + h * 0.25, rz, 0.8, h * 0.55, bayStep * 0.36, rotY);
        }
      }
    }
    // Tall pointed gable facade slit at both ends
    for (const sz of [-1, 1] as const) {
      const [fx, fz] = wx(0, sz * (d * 0.5 + 0.15));
      b.recess.box(fx, y0 + h * 0.22, fz, w * 0.24, h * 0.62, 0.8, rotY);
    }
  }
}

/**
 * Double-tier Gothic flying buttress: outer tall pinnacle pier + two angled stone flyer arches
 * bracing a tall cathedral wall.
 */
function addFlyingButtress(
  b: ArchBuilders,
  wallX: number,
  y0: number,
  z: number,
  side: -1 | 1,
  wallH: number,
  reach: number,
  detail: 0 | 1 | 2,
): void {
  const outerX = wallX + side * reach;
  const pierH = wallH * 0.82;
  // Outer vertical pier stepped in 2 stages
  b.white.box(outerX, y0, z, 6.2, pierH * 0.58, 5.2, 0, [0.97, 0.97, 1.0]);
  b.white.box(outerX, y0 + pierH * 0.55, z, 4.8, pierH * 0.45, 4.4, 0, [0.99, 0.99, 1.0]);
  // Sharp pinnacle spire atop outer pier
  b.white.pyramid(outerX, z, y0 + pierH, y0 + pierH + 18, 3.2, 0, 4, 0, [1.0, 1.0, 1.0]);

  // Upper & lower angled flying arches bridging outer pier -> cathedral nave wall
  b.white.ramp(outerX, y0 + pierH * 0.84, z, wallX, y0 + wallH * 0.92, z, 3.0, 3.6, [0.99, 0.99, 1.0]);
  if (detail <= 1) {
    b.white.ramp(outerX, y0 + pierH * 0.54, z, wallX, y0 + wallH * 0.66, z, 3.0, 3.4, [0.96, 0.96, 0.99]);
  }
}

/** Builds a pointed-arch skybridge / viaduct between two points at height `deckY` with piers below. */
function addArchedBridgeSupport(
  b: ArchBuilders,
  x: number,
  deckY: number,
  zStart: number,
  zEnd: number,
  width: number,
  pierDrop: number,
  arches: number,
  detail: 0 | 1 | 2,
): void {
  const len = Math.abs(zEnd - zStart);
  const zMin = Math.min(zStart, zEnd);
  const seg = len / arches;
  for (let i = 0; i <= arches; i++) {
    const pz = zMin + i * seg;
    // Twin vertical piers under each arch spring
    for (const side of [-1, 1] as const) {
      b.white.box(x + side * (width * 0.36), deckY - pierDrop, pz, 4.2, pierDrop - 4, 5.0, 0, [0.92, 0.93, 0.97]);
      if (detail === 0) {
        // Bridge parapet post + mini spire
        b.white.box(x + side * (width * 0.46), deckY, pz, 2.2, 4.2, 2.6, 0);
        b.white.pyramid(x + side * (width * 0.46), pz, deckY + 4.2, deckY + 8.5, 1.5, 0, 4, 0);
      }
    }
    if (i < arches && detail <= 1) {
      // Pointed arch spandrel spanning between consecutive piers beneath the bridge deck
      const mz = pz + seg * 0.5;
      b.white.pointedArchHeader(x, mz, deckY - 22, deckY - 7, deckY - 4, seg, seg - 5.5, width * 0.82, Math.PI * 0.5, detail === 0 ? 4 : 2, [0.93, 0.94, 0.98]);
    }
  }
  // Parapet walls along bridge sides
  for (const side of [-1, 1] as const) {
    b.white.box(x + side * (width * 0.46), deckY, (zStart + zEnd) * 0.5, 1.8, 3.0, len, 0, [0.95, 0.95, 0.98]);
  }
}

/**
 * Builds the entire asymmetric Gothic cityscape rising into a pyramidal silhouette crowned by the
 * overwhelming Central Cathedral (`y = +158 m` ridge) and Central Belfry Spire (`y = +302 m`).
 */
function buildGothicCitadel(b: ArchBuilders, spec: CitadelLodSpec, colliders: LocalCollider[] | null): void {
  const d = spec.detailLevel;

  // ========================================================================= 1. SOUTH BRIDGE & MAIN GOTHIC GATE
  addArchedBridgeSupport(b, 0, TIER1_Y, 196, 266, 20, 68, 3, d);
  if (colliders) {
    for (const side of [-1, 1] as const) {
      colliders.push({ kind: 'box', name: `bridge_wall_${side < 0 ? 'w' : 'e'}`, x: side * 9.2, y: TIER1_Y + 1.5, z: 231, halfW: 1.1, halfH: 1.5, halfD: 35, rotationY: 0 });
    }
  }
  // Forecourt flanking Gothic gate pylons (asymmetric heights, deeply grounded into forecourt crag)
  addGothicTower(b, -22, TIER1_Y - 12, 302, 10, 46, 22, 0.08, d, { tiers: 2 });
  addGothicTower(b, 22, TIER1_Y - 12, 300, 9.5, 40, 19, -0.06, d, { tiers: 2 });

  // Main Gothic Gatehouse at z = 190 m: passable 21 m-wide x 30 m-tall pointed arch + twin asymmetric towers
  const gateZ = 190;
  addGothicTower(b, -20, TIER1_Y - 12, gateZ, 17, 82, 42, 0, d, { tiers: 3, goldTip: true });
  addGothicTower(b, 20, TIER1_Y - 12, gateZ, 16, 70, 34, 0, d, { tiers: 2 });
  b.white.pointedArchHeader(0, gateZ, TIER1_Y + 14, TIER1_Y + 30, TIER1_Y + 46, 34, 21, 16, 0, d === 0 ? 5 : 3);
  b.slate.gableRoof(0, TIER1_Y + 46, gateZ, 18, 16, 34, Math.PI * 0.5);
  if (d <= 1) {
    // Clean recessed Gothic gable hood & central lancet above the gate arch (flush with front face)
    b.white.gableRoof(0, TIER1_Y + 34, gateZ + 8.6, 25, 22, 2.2, 0, [1.0, 1.0, 1.0]);
    b.recess.box(0, TIER1_Y + 37, gateZ + 9.8, 3.8, 10.5, 0.8, 0);
    b.white.pyramid(0, gateZ + 8.6, TIER1_Y + 55, TIER1_Y + 66, 1.8, 0, 4, 0);
  }
  if (colliders) {
    colliders.push(
      { kind: 'box', name: 'gate_tower_w', x: -20, y: TIER1_Y + 33, z: gateZ, halfW: 9, halfH: 33, halfD: 9, rotationY: 0 },
      { kind: 'box', name: 'gate_tower_e', x: 20, y: TIER1_Y + 28, z: gateZ, halfW: 8.5, halfH: 28, halfD: 8.5, rotationY: 0 },
    );
  }

  // ========================================================================= 2. FRACTURED PERIMETER CURTAIN WALL
  // Follows the jagged non-circular island edge with stepped Gothic walls & square buttress towers
  const wallN = 18;
  const gapHalf = 0.115;
  const ringPts: { x: number; z: number; a: number }[] = [];
  for (let i = 0; i < wallN; i++) {
    const a = Math.PI * 0.5 + gapHalf + (i / (wallN - 1)) * (Math.PI * 2 - 2 * gapHalf);
    const r = jaggedIslandRadius(a) - 13.5;
    ringPts.push({ x: Math.cos(a) * r, z: Math.sin(a) * r, a });
  }
  for (let i = 0; i < ringPts.length - 1; i++) {
    const p0 = ringPts[i];
    const p1 = ringPts[i + 1];
    const mx = (p0.x + p1.x) * 0.5;
    const mz = (p0.z + p1.z) * 0.5;
    const len = Math.hypot(p1.x - p0.x, p1.z - p0.z);
    const rotY = Math.atan2(-(p1.z - p0.z), p1.x - p0.x);
    const wallH = 22 + (i % 3) * 5; // varied rampart heights along broken cliffs
    // Grounded 10 m into the upper cliff crust: zero under-gap on deck and no white teeth poking through lower rock slope
    b.white.box(mx, TIER1_Y - 10, mz, len + 3, wallH + 10, 7.2, rotY, [0.95, 0.95, 0.98]);
    if (d <= 1) {
      const nBut = Math.max(2, Math.floor(len / (d === 0 ? 13 : 22)));
      for (let k = 1; k < nBut; k++) {
        const u = k / nBut;
        const bx = p0.x + (p1.x - p0.x) * u;
        const bz = p0.z + (p1.z - p0.z) * u;
        b.white.box(bx, TIER1_Y - 10, bz, 3.0, wallH + 12.5, 9.4, rotY);
        b.white.pyramid(bx, bz, TIER1_Y + wallH + 2.5, TIER1_Y + wallH + 11, 2.2, 0, 4, rotY);
      }
    }
    if (colliders) {
      colliders.push({ kind: 'box', name: `outer_wall_${i}`, x: mx, y: TIER1_Y + wallH * 0.5, z: mz, halfW: len * 0.5, halfH: wallH * 0.5, halfD: 3.5, rotationY: rotY });
    }
  }
  // Irregularly spaced square Gothic perimeter towers (varied heights, grounded cleanly into upper rim)
  const rimTowerIndices = [1, 3, 5, 7, 10, 12, 14, 16];
  const rimTowerHeights = [48, 62, 42, 70, 56, 44, 66, 52];
  for (let k = 0; k < rimTowerIndices.length; k++) {
    const p = ringPts[rimTowerIndices[k]];
    const th = rimTowerHeights[k];
    const tw = 12 + (k % 3) * 2;
    addGothicTower(b, p.x, TIER1_Y - 10, p.z, tw, th + 10, 26 + (k % 3) * 8, -p.a, d, { tiers: 2 });
    if (colliders) {
      colliders.push({ kind: 'box', name: `rim_tower_${k}`, x: p.x, y: TIER1_Y + th * 0.5, z: p.z, halfW: tw * 0.55, halfH: th * 0.5, halfD: tw * 0.55, rotationY: -p.a });
    }
  }

  // ========================================================================= 3. DENSE TIER 1 & EAST MID-TERRACE QUARTERS
  // Tightly packed Gothic houses, cloisters, chapels & walls — eliminates empty flat plaza look!
  const lowerHalls: readonly { x: number; y: number; z: number; w: number; h: number; l: number; r: number; roof?: 'white' | 'slate'; gold?: boolean }[] = [
    // South-West dense quarter beside Main Stair
    { x: -58, y: TIER1_Y, z: 146, w: 26, h: 28, l: 54, r: 0.14 },
    { x: -102, y: TIER1_Y, z: 132, w: 30, h: 34, l: 48, r: 0.36, roof: 'white' },
    { x: -146, y: TIER1_Y, z: 96, w: 28, h: 30, l: 58, r: 0.52 },
    { x: -176, y: TIER1_Y, z: 54, w: 24, h: 26, l: 42, r: 0.18 },
    // South-East dense quarter beside Main Stair
    { x: 54, y: TIER1_Y, z: 144, w: 24, h: 26, l: 48, r: -0.10 },
    { x: 96, y: TIER1_Y, z: 142, w: 26, h: 24, l: 34, r: -0.28 },
    { x: 158, y: TIER1_Y, z: 102, w: 30, h: 32, l: 52, r: -0.45, roof: 'white' },
    // West flank rising into the cliffside
    { x: -182, y: TIER1_Y, z: -28, w: 26, h: 36, l: 56, r: 0.08 },
    { x: -168, y: TIER1_Y, z: -98, w: 30, h: 42, l: 64, r: -0.26, roof: 'white' },
    { x: -128, y: TIER1_Y, z: -158, w: 32, h: 38, l: 54, r: -0.42 },
    // North apse defensive bastions
    { x: -58, y: TIER1_Y, z: -176, w: 34, h: 40, l: 44, r: -0.12, roof: 'white' },
    { x: 46, y: TIER1_Y, z: -174, w: 32, h: 38, l: 48, r: 0.18 },
    // East Mid-Terrace (+12 m): Library & East Cloister massif
    { x: 148, y: TIER_EAST_Y, z: 36, w: 34, h: 36, l: 66, r: -0.08, roof: 'white' },
    { x: 142, y: TIER_EAST_Y, z: -56, w: 38, h: 44, l: 74, r: -0.06, gold: true },
    { x: 98, y: TIER_EAST_Y, z: 42, w: 26, h: 30, l: 52, r: -0.06 },
    { x: 96, y: TIER_EAST_Y, z: -72, w: 28, h: 38, l: 54, r: 0.06, roof: 'white' },
  ];
  for (let i = 0; i < lowerHalls.length; i++) {
    const h = lowerHalls[i];
    if (d === 2 && i % 2 === 1) continue; // keep LOD2 crisp and light
    addGothicHall(b, h.x, h.y - 8, h.z, h.w, h.h + 12, h.l, h.r, d, { roofMat: h.roof, goldRidge: h.gold, pinnacleCorners: true });
    if (colliders) {
      colliders.push({ kind: 'box', name: `hall_${i}`, x: h.x, y: h.y + h.h * 0.5, z: h.z, halfW: h.w * 0.5, halfH: h.h * 0.5, halfD: h.l * 0.5, rotationY: h.r });
    }
  }
  // East Terrace landmark square watchtower & Gold Dome #1 (East Scriptorium Rotunda)
  addGothicTower(b, 166, TIER_EAST_Y - 12, -16, 19, 110, 56, -0.06, d, { tiers: 3, goldTip: true });
  b.white.box(134, TIER_EAST_Y - 10, 16, 32, 48, 32, -0.06);
  b.gold.pointedDome(134, 16, TIER_EAST_Y + 38, 16.5, 24, d === 0 ? 12 : 8, d === 0 ? 6 : 4);
  if (colliders) {
    colliders.push(
      { kind: 'box', name: 'east_keep_tower', x: 166, y: TIER_EAST_Y + 43, z: -16, halfW: 9.5, halfH: 43, halfD: 9.5, rotationY: -0.06 },
      { kind: 'box', name: 'east_dome_hall', x: 134, y: TIER_EAST_Y + 17, z: 16, halfW: 15, halfH: 17, halfD: 15, rotationY: -0.06 },
    );
  }

  // ========================================================================= 4. TIER 2 UPPER CITY (y = +22 m)
  // Dense stepped ring of chapels, cloisters, bridges & Gothic spires rising toward the Cathedral
  // Main Stair 1 -> 2 balustrades & triumphal archways
  for (const side of [-1, 1] as const) {
    b.white.ramp(side * 13.5, TIER1_Y + 4.5, 168, side * 13.5, TIER2_Y + 4.5, 104, 3.0, 6.5);
  }
  // Pointed triumphal arch at top of Main Stair 1 -> 2 (z = 104 m, y = +22 m)
  b.white.box(-17, TIER2_Y, 104, 8, 34, 10, 0);
  b.white.box(17, TIER2_Y, 104, 8, 34, 10, 0);
  b.white.pointedArchHeader(0, 104, TIER2_Y + 12, TIER2_Y + 26, TIER2_Y + 36, 28, 22, 9, 0, d === 0 ? 4 : 2);
  if (d <= 1) {
    b.white.pyramid(-17, 104, TIER2_Y + 34, TIER2_Y + 50, 5.2, 0, 4, 0);
    b.white.pyramid(17, 104, TIER2_Y + 34, TIER2_Y + 50, 5.2, 0, 4, 0);
  }

  // West Abbey Massif (dense Tier 2 cluster + Gold Dome #2, larger focal accent!)
  addGothicHall(b, -96, TIER2_Y - 6, 16, 38, 60, 78, 0.08, d, { roofMat: 'white', pinnacleCorners: true });
  addGothicHall(b, -104, TIER2_Y - 6, -62, 36, 70, 70, -0.06, d, { roofMat: 'slate', pinnacleCorners: true });
  b.white.box(-84, TIER2_Y - 6, 64, 40, 52, 40, 0.12);
  b.gold.pointedDome(-84, 64, TIER2_Y + 46, 21, 30, d === 0 ? 12 : 8, d === 0 ? 6 : 4);
  b.gold.pyramid(-84, 64, TIER2_Y + 76, TIER2_Y + 92, 2.4, 0, 4, 0);
  // Two soaring asymmetric West Abbey spires
  addGothicTower(b, -118, TIER2_Y - 6, 44, 19, 120, 58, 0.1, d, { tiers: 3, goldTip: true });
  addGothicTower(b, -124, TIER2_Y - 6, -34, 16, 98, 48, 0, d, { tiers: 2 });

  // Mid-East upper chapels & skybridge framing the central stair
  addGothicHall(b, 56, TIER2_Y - 6, 54, 34, 54, 64, -0.08, d, { roofMat: 'white', pinnacleCorners: true });
  addGothicHall(b, 74, TIER2_Y - 6, -6, 30, 62, 50, 0.04, d, { roofMat: 'slate', pinnacleCorners: true });
  addGothicTower(b, 74, TIER2_Y - 6, 82, 17, 106, 50, -0.1, d, { tiers: 3 });
  addGothicTower(b, 84, TIER2_Y - 6, -68, 18, 124, 58, 0.05, d, { tiers: 3, goldTip: true });

  // Elevated Gothic flying skybridges linking Tier 2 wings toward the Cathedral flanks (pure silhouette depth!)
  if (d <= 1) {
    b.white.box(-62, TIER2_Y + 26, -18, 38, 8, 10, 0);
    b.white.pointedArchHeader(-62, -18, TIER2_Y + 12, TIER2_Y + 25, TIER2_Y + 28, 34, 24, 9, 0, 3);
    b.white.box(56, TIER2_Y + 22, -48, 34, 8, 10, 0);
    b.white.pointedArchHeader(56, -48, TIER2_Y + 10, TIER2_Y + 21, TIER2_Y + 24, 30, 22, 9, 0, 3);
  }
  if (colliders) {
    colliders.push(
      { kind: 'box', name: 'west_abbey_south', x: -96, y: TIER2_Y + 24, z: 16, halfW: 18, halfH: 24, halfD: 38, rotationY: 0.08 },
      { kind: 'box', name: 'west_abbey_north', x: -104, y: TIER2_Y + 28, z: -62, halfW: 17, halfH: 28, halfD: 34, rotationY: -0.06 },
      { kind: 'box', name: 'west_dome_base', x: -84, y: TIER2_Y + 21, z: 64, halfW: 19, halfH: 21, halfD: 19, rotationY: 0.12 },
      { kind: 'box', name: 'mid_east_chapel', x: 56, y: TIER2_Y + 21, z: 54, halfW: 16, halfH: 21, halfD: 31, rotationY: -0.08 },
      { kind: 'box', name: 'mid_east_tower', x: 74, y: TIER2_Y + 42, z: 82, halfW: 8.5, halfH: 42, halfD: 8.5, rotationY: -0.1 },
    );
  }

  // ========================================================================= 5. CENTRAL CATHEDRAL & OVERWHELMING BELFRY SPIRE
  const cx = -6;
  const cz = -82;

  // Grand Sanctum Stair 2 -> 3 balustrades & ceremonial pinnacle posts
  for (const side of [-1, 1] as const) {
    b.white.ramp(cx + side * 14.5, TIER2_Y + 5, 50, cx + side * 14.5, TIER3_Y + 5, -10, 3.2, 7.5);
    if (d <= 1) {
      for (const sz of [46, 26, 6, -10]) {
        const py = TIER2_Y + ((50 - sz) / 60) * (TIER3_Y - TIER2_Y);
        b.white.box(cx + side * 15, py, sz, 4.0, 12, 4.0, 0);
        b.white.pyramid(cx + side * 15, sz, py + 12, py + 21, 2.8, 0, 4, 0);
      }
    }
  }

  // Main Cathedral Nave (50 m W x 122 m L, walls y = 46 -> 138 m [92 m tall!], steep gable roof -> +180 m)
  const naveW = 50;
  const naveH = 92;
  const naveL = 122;
  b.white.box(cx, TIER3_Y, cz, naveW, naveH, naveL, 0, [1.0, 1.0, 1.0]);
  b.slate.gableRoof(cx, TIER3_Y + naveH, cz, naveW + 2.6, 42, naveL + 2.6, 0, [0.97, 0.98, 1.0]);
  // Delicate gold accent ridge crest along the Cathedral roof spine
  b.gold.box(cx, TIER3_Y + naveH + 41.2, cz, 2.2, 3.0, naveL + 3.2, 0);

  // Side aisles (lower flanking roofs beneath the flying buttresses, y = 46 -> 92 m)
  for (const side of [-1, 1] as const) {
    b.white.box(cx + side * 34, TIER3_Y, cz, 20, 46, naveL - 12, 0, [0.97, 0.97, 1.0]);
    b.slate.gableRoof(cx + side * 34, TIER3_Y + 46, cz, 22, 16, naveL - 10, 0);
  }

  // Cruciform Transept (116 m W x 42 m D, walls -> 132 m, steep gable roof -> +168 m)
  b.white.box(cx, TIER3_Y, cz - 2, 116, 86, 42, 0, [0.99, 0.99, 1.0]);
  b.slate.gableRoof(cx, TIER3_Y + 86, cz - 2, 44, 36, 118, Math.PI * 0.5, [0.97, 0.98, 1.0]);
  b.gold.box(cx, TIER3_Y + 121.2, cz - 2, 118, 2.6, 2.0, 0);

  // Tall recessed Gothic nave clerestory windows & grand South pointed portal facade
  const facadeZ = cz + naveL * 0.5;
  // Grand South Entrance Portal: deep pointed arch opening + towering triangular Gothic gable pediment
  b.recess.box(cx, TIER3_Y, facadeZ + 0.6, 20, 38, 3.0, 0);
  b.white.pointedArchHeader(cx, facadeZ + 3.2, TIER3_Y + 18, TIER3_Y + 42, TIER3_Y + 52, 34, 20, 6.2, 0, d === 0 ? 5 : 3);
  b.white.gableRoof(cx, TIER3_Y + 42, facadeZ + 3.6, 36, 40, 5.2, 0, [1.0, 1.0, 1.0]);
  // Giant tall recessed Gothic rose/lancet window group above the entrance
  b.recess.box(cx, TIER3_Y + 60, facadeZ + 0.8, 18, 36, 2.0, 0);
  if (d === 0) {
    // Vertical stone tracery mullions dividing the great facade lancet
    b.white.box(cx - 4.8, TIER3_Y + 60, facadeZ + 1.6, 1.5, 36, 1.6, 0);
    b.white.box(cx + 4.8, TIER3_Y + 60, facadeZ + 1.6, 1.5, 36, 1.6, 0);
    // Clerestory tall lancets along both sides of the nave
    for (const side of [-1, 1] as const) {
      for (const lz of [-128, -114, -100, -64, -50, -36]) {
        b.recess.box(cx + side * (naveW * 0.5 + 0.2), TIER3_Y + 54, lz, 1.0, 32, 6.2, 0);
      }
    }
    // Transept end rose/lancet bays (East & West facades)
    for (const side of [-1, 1] as const) {
      b.recess.box(cx + side * 58.4, TIER3_Y + 34, cz - 2, 1.2, 44, 18, 0);
      b.white.gableRoof(cx + side * 58.5, TIER3_Y + 78, cz - 2, 30, 30, 3.8, Math.PI * 0.5);
    }
  }

  // North Apse sanctuary + Gold Dome #3 (compact imperial reliquary dome behind the nave)
  b.white.box(cx, TIER3_Y, cz - 70, 34, 62, 28, 0);
  b.gold.pointedDome(cx, cz - 74, TIER3_Y + 62, 15, 25, d === 0 ? 12 : 8, d === 0 ? 5 : 4);

  // Asymmetric Twin Gothic Facade Towers (West +246 m, East +228 m)
  addGothicTower(b, cx - 31, TIER3_Y, facadeZ - 6, 24, 134, 66, 0, d, { tiers: 3, goldTip: true });
  addGothicTower(b, cx + 31, TIER3_Y, facadeZ - 6, 23, 120, 62, 0, d, { tiers: 3, goldTip: true });

  // 12 Double-Tier Flying Buttresses marching along both sides of the Nave (6 per flank!)
  const buttressZs = [-130, -116, -102, -64, -50, -36];
  for (const side of [-1, 1] as const) {
    for (let i = 0; i < buttressZs.length; i++) {
      if (d === 2 && i % 2 === 1) continue;
      addFlyingButtress(b, cx + side * (naveW * 0.5), TIER3_Y, buttressZs[i], side, naveH, 26, d);
    }
  }

  // OVERWHELMING CENTRAL BELFRY / GRAND NGHỊCH THIÊN SPIRE (`y = 46 -> +348 m`, towering over everything!)
  const spX = cx;
  const spZ = cz - 2;
  // Base crossing massif rising out of the nave-transept intersection (`y = 128 -> 206 m`)
  b.white.box(spX, TIER3_Y + 82, spZ, 42, 78, 42, 0, [1.0, 1.0, 1.0]);
  // 4 tall corner turret spires flanking the crossing drum (`y = 128 -> 266 m`)
  for (const sx of [-1, 1] as const) {
    for (const sz of [-1, 1] as const) {
      addGothicTower(b, spX + sx * 22, TIER3_Y + 82, spZ + sz * 22, 11, 86, 52, 0, d, { tiers: 2 });
    }
  }
  // Upper stepped Gothic belfry & lantern rising sharply to +348 m (inspired by `upf78ydl55l51.jpg`'s soaring white needle!)
  addGothicTower(b, spX, TIER3_Y + 158, spZ, 30, 110, 34, 0, d, { tiers: 3, goldTip: true, goldBand: true });
  // Signature asymmetric Gothic crown blades / needle cluster rising beside the upper belfry (`+270..+334 m`)
  if (d <= 1) {
    b.white.pyramid(spX + 12, spZ + 9, TIER3_Y + 172, TIER3_Y + 286, 5.4, 0, 4, 0.25, [1.0, 1.0, 1.0]);
    b.white.pyramid(spX - 11, spZ - 7, TIER3_Y + 168, TIER3_Y + 270, 5.0, 0, 4, -0.2, [1.0, 1.0, 1.0]);
    b.white.pyramid(spX + 4, spZ + 14, TIER3_Y + 166, TIER3_Y + 258, 4.2, 0, 4, 0.1, [1.0, 1.0, 1.0]);
    b.gold.pyramid(spX, spZ, TIER3_Y + 282, TIER3_Y + 302, 3.2, 0, 4, 0, [1.0, 0.98, 0.90]);
  }

  if (colliders) {
    colliders.push(
      { kind: 'box', name: 'cathedral_nave', x: cx, y: TIER3_Y + 38, z: cz, halfW: 36, halfH: 38, halfD: 59, rotationY: 0 },
      { kind: 'box', name: 'cathedral_transept', x: cx, y: TIER3_Y + 36, z: cz - 2, halfW: 54, halfH: 36, halfD: 19, rotationY: 0 },
    );
  }
}

// ----------------------------------------------------------------------------------------- seeded asymmetric satellites

/**
 * Seeded, clustered asymmetric satellite rock fragments (varying sizes 8-42 m, uneven distances and heights,
 * with occasional broken masonry ruins on the largest shards).
 */
function buildSeededSatellites(count: number, rockSegs: number, detail: 0 | 1 | 2): MeshPart[] {
  const rock = new Builder();
  const ruin = new Builder();
  const rng = new SeededRNG(20260702);

  // 4 asymmetric cluster centres around the island (non-uniform angles, distances & elevations)
  const clusters: readonly { angDeg: number; dist: number; yBase: number; spread: number }[] = [
    { angDeg: 138, dist: 295, yBase: -38, spread: 58 },  // SW dramatic low-mid cluster
    { angDeg: 22, dist: 315, yBase: -74, spread: 64 },   // ESE falling rock train
    { angDeg: 228, dist: 288, yBase: -18, spread: 52 },  // NW high shards near Abbey cliffs
    { angDeg: 322, dist: 332, yBase: -108, spread: 68 }, // NE distant deep fragments
  ];

  for (let i = 0; i < count; i++) {
    const cl = clusters[i % clusters.length];
    const ang = ((cl.angDeg + rng.range(-26, 26)) * Math.PI) / 180;
    const dist = cl.dist + rng.range(-cl.spread * 0.55, cl.spread * 1.15);
    const cx = Math.cos(ang) * dist;
    const cz = Math.sin(ang) * dist;
    const topY = cl.yBase + rng.range(-48, 42);
    // Power-law size mix: a few bold 28-40 m chunks + many small 8-18 m shards
    const big = i < 5;
    const rad = big ? rng.range(24, 38) : rng.range(7, 17);
    const depth = rad * rng.range(1.9, 3.1);
    const segs = big ? Math.max(6, rockSegs) : Math.max(5, rockSegs - 2);
    rock.mountainRoot(cx, cz, topY, topY - depth, rad, rad * rng.range(0.7, 1.3), segs, big ? 4 : 3, 1200 + i * 37, rng.range(-10, 10), rng.range(-10, 10), true);

    // Subtle Gothic masonry pinnacle ruin on the 3 largest high-flying shards (visual link to the citadel)
    if (big && i < 3 && detail <= 1) {
      ruin.box(cx, topY + 1, cz, rad * 0.52, rad * 0.65, rad * 0.42, rng.range(0, Math.PI), [0.95, 0.96, 1.0]);
      ruin.pyramid(cx + rad * 0.14, cz, topY + rad * 0.65, topY + rad * 1.35, rad * 0.24, 0, 4, 0, [0.98, 0.98, 1.0]);
    }
  }

  const parts: MeshPart[] = [rock.part('DECOR_satellites_rock', MAT_UNDER_ROCK)];
  if (ruin.idx.length > 0) parts.push(ruin.part('DECOR_satellites_ruin', MAT_WHITE_STONE));
  return parts;
}

// ----------------------------------------------------------------------------------------------- entry point

export function buildCitadelBlockout(): CitadelSourceModel {
  const lodSpecs: CitadelLodSpec[] = [
    { rimSegs: 96, mainRings: 14, rootSegs: 12, rootRings: 7, minorSpireCount: 44, satelliteCount: 24, detailLevel: 0 },
    { rimSegs: 56, mainRings: 9, rootSegs: 8, rootRings: 5, minorSpireCount: 28, satelliteCount: 16, detailLevel: 1 },
    { rimSegs: 28, mainRings: 5, rootSegs: 6, rootRings: 3, minorSpireCount: 12, satelliteCount: 0, detailLevel: 2 },
  ];

  const colliders: LocalCollider[] = [];
  const lods: MeshPart[][] = lodSpecs.map((spec, k) => {
    const underRock = new Builder();
    const deckStone = new Builder();
    const arch: ArchBuilders = {
      white: new Builder(),
      recess: new Builder(),
      slate: new Builder(),
      gold: new Builder(),
    };

    buildFracturedUnderside(underRock, spec);
    buildWalkableStructure(deckStone, underRock, spec, false);
    buildGothicCitadel(arch, spec, k === 0 ? colliders : null);

    const parts: MeshPart[] = [
      underRock.part('citadel_underside', MAT_UNDER_ROCK),
      deckStone.part('citadel_decks', MAT_DECK_STONE),
      arch.white.part('DECOR_gothic_white', MAT_WHITE_STONE),
      arch.recess.part('DECOR_gothic_recess', MAT_RECESS_STONE),
      arch.slate.part('DECOR_gothic_slate', MAT_SLATE_ROOF),
      arch.gold.part('DECOR_gothic_gold', MAT_GOLD_ACCENT),
    ];
    if (spec.satelliteCount > 0) parts.push(...buildSeededSatellites(spec.satelliteCount, spec.rootSegs - 2, spec.detailLevel));
    return parts;
  });

  const walkBuilder = new Builder();
  buildWalkableStructure(walkBuilder, null, lodSpecs[0], true);
  const walk = new Map<string, MeshPart[]>([['main', [walkBuilder.part('citadel_walk', MAT_DECK_STONE)]]]);

  return { lods, walk, colliders };
}
