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
import type { LocalCollider } from '../../../../packages/shared/src/meshLandmarks.ts';
import { CITADEL_MAJOR_SATELLITES } from '../../../../packages/shared/src/citadelLayout.ts';
import { SeededRNG } from '../../../../packages/shared/src/rng.ts';
import { computeFlatNormals, type MeshPart, type PbrMaterial } from '../../../../packages/shared/scripts/lib/glb.ts';

export interface CitadelSourceModel {
  readonly lods: MeshPart[][];
  readonly walk: Map<string, MeshPart[]>;
  readonly colliders: LocalCollider[];
}

// ----------------------------------------------------------------------------------------------- materials

const MAT_UNDER_ROCK: PbrMaterial = { name: 'citadel_under_rock', baseColor: [0.35, 0.30, 0.25], roughness: 0.92, metalness: 0.03 };
const MAT_DECK_STONE: PbrMaterial = { name: 'citadel_deck_stone', baseColor: [0.78, 0.75, 0.70], roughness: 0.84, metalness: 0.02 };
const MAT_WHITE_STONE: PbrMaterial = { name: 'citadel_white_stone', baseColor: [0.92, 0.90, 0.85], roughness: 0.72, metalness: 0.03 };
const MAT_RECESS_STONE: PbrMaterial = { name: 'citadel_recess_stone', baseColor: [0.22, 0.25, 0.34], roughness: 0.72, metalness: 0.08 };
const MAT_SLATE_ROOF: PbrMaterial = { name: 'citadel_slate_roof', baseColor: [0.43, 0.48, 0.57], roughness: 0.62, metalness: 0.14 };
const MAT_GOLD_ACCENT: PbrMaterial = { name: 'citadel_gold_accent', baseColor: [0.90, 0.70, 0.24], roughness: 0.28, metalness: 0.82 };
const MAT_AGED_METAL: PbrMaterial = { name: 'citadel_aged_metal', baseColor: [0.28, 0.26, 0.25], roughness: 0.42, metalness: 0.78 };
const MAT_RUNE_GLOW: PbrMaterial = {
  name: 'citadel_rune_glow',
  baseColor: [0.42, 0.88, 1.0],
  roughness: 0.25,
  metalness: 0.20,
  emissive: [0.36, 0.84, 1.0],
};

/** Warm grey-brown stratified geological rock tint driven by elevation `y` and lateral noise. */
function rockStrataColor(x: number, y: number, z: number, heightFrac = 0.5): RGB {
  const warp = fbm(x * 0.014, z * 0.014, 701, 2) * 14;
  const strataWave = Math.sin((y + warp) * 0.22);
  const fineBand = Math.sin((y + warp * 0.5) * 0.58) * 0.35;
  const band = Math.max(-1, Math.min(1, strataWave * 0.75 + fineBand));
  const crag = ridge(x * 0.018 + 3.1, z * 0.018 - 1.7, 733);
  const base = 0.64 + 0.28 * heightFrac + 0.16 * band + 0.12 * (crag - 0.5);
  const s = Math.max(0.46, Math.min(1.12, base));
  // Alternating warm umber-sandstone ledges & cooler dark slate-grey bedding crevices (never white!)
  const warm = band > 0 ? 0.09 : -0.05;
  return [
    Math.min(1.15, s * (1.04 + warm)),
    Math.min(1.10, s * (0.95 + warm * 0.35)),
    Math.min(1.05, s * (0.85 - warm * 0.45)),
  ];
}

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

  /** Axis-aligned or Y-rotated box with base at `y0` and top at `y0 + h`. */
  box(
    cx: number, y0: number, cz: number,
    w: number, h: number, d: number,
    rotY = 0,
    shade: RGB = [1, 1, 1],
    topOnly = false,
    flags?: { noBottom?: boolean; noTop?: boolean },
  ): void {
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

    if (!flags?.noTop) {
      this.quad(pt(-hw, y1, -hd, topCol), pt(-hw, y1, hd, topCol), pt(hw, y1, hd, topCol), pt(hw, y1, -hd, topCol));
    }
    if (topOnly) return;

    if (!flags?.noBottom) {
      this.quad(pt(-hw, y0, -hd, botCol), pt(hw, y0, -hd, botCol), pt(hw, y0, hd, botCol), pt(-hw, y0, hd, botCol));
    }
    const side = (x0: number, z0: number, x1: number, z1: number): void => {
      this.quad(pt(x0, y0, z0, sideCol), pt(x1, y0, z1, sideCol), pt(x1, y1, z1, sideCol), pt(x0, y1, z0, sideCol));
    };
    side(-hw, hd, hw, hd);
    side(hw, hd, hw, -hd);
    side(hw, -hd, -hw, -hd);
    side(-hw, -hd, -hw, hd);
  }

  /**
   * Outward-protruding pointed Gothic lancet glass panel (lower rectangle + 6-segment ogive pointed arch)
   * with NO back face inside the wall. `rotY` orients local +Z outward.
   */
  pointedLancetPanel(
    cx: number, y0: number, cz: number,
    w: number, h: number, protrude: number,
    rotY = 0,
    shade: RGB = [1, 1, 1],
  ): void {
    const hw = w * 0.5;
    const archH = Math.min(h * 0.40, w * 1.15);
    const springY = y0 + h - archH;
    const c = Math.cos(rotY);
    const s = Math.sin(rotY);
    const pt = (lx: number, y: number, lz: number, col: RGB): number =>
      this.v(cx + lx * c + lz * s, y, cz - lx * s + lz * c, col);
    const fCol: RGB = [shade[0] * 0.94, shade[1] * 0.95, shade[2] * 1.0];
    const sCol: RGB = [shade[0] * 0.78, shade[1] * 0.80, shade[2] * 0.86];

    // Rectangular lower pane
    this.quad(pt(-hw, y0, protrude, fCol), pt(hw, y0, protrude, fCol), pt(hw, springY, protrude, fCol), pt(-hw, springY, protrude, fCol));
    // True two-centered pointed Gothic lancet ogive (sharp pointed lance apex with dy/dx != 0 — NEVER rounded!)
    const steps = 4;
    const midV = pt(0, springY, protrude, fCol);
    const arcR = hw * 1.68;
    const cOff = arcR - hw;
    const maxAng = Math.acos(cOff / arcR);
    const scaleY = archH / (arcR * Math.sin(maxAng));
    const arcPt = (side: -1 | 1, k: number): [number, number] => {
      const ang = (k / steps) * maxAng;
      const x = side * (arcR * Math.cos(ang) - cOff);
      const y = springY + arcR * Math.sin(ang) * scaleY;
      return [x, y];
    };
    for (let k = 0; k < steps; k++) {
      const [rx0, ry0] = arcPt(1, k);
      const [rx1, ry1] = arcPt(1, k + 1);
      this.tri(midV, pt(rx0, ry0, protrude, fCol), pt(rx1, ry1, protrude, fCol));
      // Right arch bevel edge back to wall
      this.quad(pt(rx0, ry0, 0, sCol), pt(rx0, ry0, protrude, sCol), pt(rx1, ry1, protrude, sCol), pt(rx1, ry1, 0, sCol));

      const [lx0, ly0] = arcPt(-1, k);
      const [lx1, ly1] = arcPt(-1, k + 1);
      this.tri(midV, pt(lx1, ly1, protrude, fCol), pt(lx0, ly0, protrude, fCol));
      // Left arch bevel edge back to wall
      this.quad(pt(lx1, ly1, 0, sCol), pt(lx1, ly1, protrude, sCol), pt(lx0, ly0, protrude, sCol), pt(lx0, ly0, 0, sCol));
    }
    // Left, right & bottom reveals back to wall
    this.quad(pt(hw, y0, protrude, sCol), pt(hw, y0, 0, sCol), pt(hw, springY, 0, sCol), pt(hw, springY, protrude, sCol));
    this.quad(pt(-hw, y0, 0, sCol), pt(-hw, y0, protrude, sCol), pt(-hw, springY, protrude, sCol), pt(-hw, springY, 0, sCol));
    this.quad(pt(-hw, y0, 0, sCol), pt(hw, y0, 0, sCol), pt(hw, y0, protrude, sCol), pt(-hw, y0, protrude, sCol));
  }

  /**
   * Continuous non-overlapping pointed Gothic arch hood ribbon arching smoothly from left spring
   * over the pointed ogive apex to the right spring (zero overlapping segment boxes!).
   */
  pointedArchHood(
    cx: number, springY: number, cz: number,
    innerHalfW: number, innerArchH: number,
    thick: number, protrude: number,
    rotY = 0,
    shade: RGB = [1, 1, 1],
  ): void {
    const c = Math.cos(rotY);
    const s = Math.sin(rotY);
    const pt = (lx: number, y: number, lz: number, col: RGB): number =>
      this.v(cx + lx * c + lz * s, y, cz - lx * s + lz * c, col);
    const fCol: RGB = [shade[0] * 0.99, shade[1] * 0.99, shade[2] * 1.0];
    const sCol: RGB = [shade[0] * 0.80, shade[1] * 0.82, shade[2] * 0.88];

    const steps = 4;
    const outerHalfW = innerHalfW + thick;
    const outerArchH = innerArchH + thick * 1.55;
    const arcPt = (side: -1 | 1, k: number, hw: number, ah: number): [number, number] => {
      const arcR = hw * 1.68;
      const cOff = arcR - hw;
      const maxAng = Math.acos(cOff / arcR);
      const scaleY = ah / (arcR * Math.sin(maxAng));
      const ang = (k / steps) * maxAng;
      return [side * (arcR * Math.cos(ang) - cOff), springY + arcR * Math.sin(ang) * scaleY];
    };

    for (const side of [-1, 1] as const) {
      for (let k = 0; k < steps; k++) {
        const [ix0, iy0] = arcPt(side, k, innerHalfW, innerArchH);
        const [ix1, iy1] = arcPt(side, k + 1, innerHalfW, innerArchH);
        const [ox0, oy0] = arcPt(side, k, outerHalfW, outerArchH);
        const [ox1, oy1] = arcPt(side, k + 1, outerHalfW, outerArchH);
        if (side === 1) {
          // Front face (+Z)
          this.quad(pt(ix0, iy0, protrude, fCol), pt(ox0, oy0, protrude, fCol), pt(ox1, oy1, protrude, fCol), pt(ix1, iy1, protrude, fCol));
          // Outer extrados return to wall
          this.quad(pt(ox0, oy0, protrude, sCol), pt(ox0, oy0, 0, sCol), pt(ox1, oy1, 0, sCol), pt(ox1, oy1, protrude, sCol));
          // Inner intrados soffit return to wall
          this.quad(pt(ix0, iy0, 0, sCol), pt(ix0, iy0, protrude, sCol), pt(ix1, iy1, protrude, sCol), pt(ix1, iy1, 0, sCol));
        } else {
          // Front face (+Z)
          this.quad(pt(ox0, oy0, protrude, fCol), pt(ix0, iy0, protrude, fCol), pt(ix1, iy1, protrude, fCol), pt(ox1, oy1, protrude, fCol));
          // Outer extrados return to wall
          this.quad(pt(ox1, oy1, protrude, sCol), pt(ox1, oy1, 0, sCol), pt(ox0, oy0, 0, sCol), pt(ox0, oy0, protrude, sCol));
          // Inner intrados soffit return to wall
          this.quad(pt(ix1, iy1, 0, sCol), pt(ix1, iy1, protrude, sCol), pt(ix0, iy0, protrude, sCol), pt(ix0, iy0, 0, sCol));
        }
      }
    }
  }

  /**
   * Continuous non-overlapping polygonal stone wheel surround for a Gothic rose window.
   */
  roseWheelRing(
    cx: number, cy: number, cz: number,
    rIn: number, rOut: number, protrude: number,
    rotY = 0, segs = 12, shade: RGB = [1, 1, 1],
  ): void {
    const c = Math.cos(rotY);
    const s = Math.sin(rotY);
    const pt = (lx: number, ly: number, lz: number, col: RGB): number =>
      this.v(cx + lx * c + lz * s, cy + ly, cz - lx * s + lz * c, col);
    const fCol: RGB = [shade[0] * 0.99, shade[1] * 0.99, shade[2] * 1.0];
    const sCol: RGB = [shade[0] * 0.80, shade[1] * 0.82, shade[2] * 0.88];
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      const c0 = Math.cos(a0), s0 = Math.sin(a0);
      const c1 = Math.cos(a1), s1 = Math.sin(a1);
      // Front ring quad
      this.quad(
        pt(c0 * rIn, s0 * rIn, protrude, fCol),
        pt(c0 * rOut, s0 * rOut, protrude, fCol),
        pt(c1 * rOut, s1 * rOut, protrude, fCol),
        pt(c1 * rIn, s1 * rIn, protrude, fCol),
      );
      // Outer bezel return
      this.quad(
        pt(c0 * rOut, s0 * rOut, protrude, sCol),
        pt(c0 * rOut, s0 * rOut, 0, sCol),
        pt(c1 * rOut, s1 * rOut, 0, sCol),
        pt(c1 * rOut, s1 * rOut, protrude, sCol),
      );
      // Inner bezel return
      this.quad(
        pt(c0 * rIn, s0 * rIn, 0, sCol),
        pt(c0 * rIn, s0 * rIn, protrude, sCol),
        pt(c1 * rIn, s1 * rIn, protrude, sCol),
        pt(c1 * rIn, s1 * rIn, 0, sCol),
      );
    }
  }

  /**
   * Non-overlapping radial stone tracery spokes inside a Gothic rose window (`count` crisp petals/spokes
   * running cleanly from `rStart` to `rEnd`, front face at `zFront`, bevel returns back to `zBase`).
   */
  roseRadialSpokes(
    cx: number, cy: number, cz: number,
    rStart: number, rEnd: number, halfW: number,
    zBase: number, zFront: number,
    count: number,
    rotY = 0,
    shade: RGB = [1, 1, 1],
  ): void {
    const c = Math.cos(rotY);
    const s = Math.sin(rotY);
    const pt = (lx: number, ly: number, lz: number, col: RGB): number =>
      this.v(cx + lx * c + lz * s, cy + ly, cz - lx * s + lz * c, col);
    const fCol: RGB = [shade[0] * 0.99, shade[1] * 0.99, shade[2] * 1.0];
    const sCol: RGB = [shade[0] * 0.80, shade[1] * 0.82, shade[2] * 0.88];
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const px = -sa * halfW, py = ca * halfW;
      const x0L = ca * rStart - px, y0L = sa * rStart - py;
      const x0R = ca * rStart + px, y0R = sa * rStart + py;
      const x1R = ca * rEnd + px,   y1R = sa * rEnd + py;
      const x1L = ca * rEnd - px,   y1L = sa * rEnd - py;
      // Front spoke face
      this.quad(pt(x0L, y0L, zFront, fCol), pt(x0R, y0R, zFront, fCol), pt(x1R, y1R, zFront, fCol), pt(x1L, y1L, zFront, fCol));
      // Side bevel returns back to glass plane zBase
      this.quad(pt(x0R, y0R, zFront, sCol), pt(x0R, y0R, zBase, sCol), pt(x1R, y1R, zBase, sCol), pt(x1R, y1R, zFront, sCol));
      this.quad(pt(x1L, y1L, zFront, sCol), pt(x1L, y1L, zBase, sCol), pt(x0L, y0L, zBase, sCol), pt(x0L, y0L, zFront, sCol));
    }
  }

  /**
   * Outward-protruding circular/polygonal rose-window stained glass disc (no back face inside wall).
   */
  roseDiscPanel(
    cx: number, cy: number, cz: number,
    radius: number, protrude: number,
    rotY = 0,
    segs = 12,
    shade: RGB = [1, 1, 1],
  ): void {
    const c = Math.cos(rotY);
    const s = Math.sin(rotY);
    const pt = (lx: number, ly: number, lz: number, col: RGB): number =>
      this.v(cx + lx * c + lz * s, cy + ly, cz - lx * s + lz * c, col);
    const fCol: RGB = [shade[0] * 0.90, shade[1] * 0.92, shade[2] * 1.0];
    const ctr = pt(0, 0, protrude, fCol);
    const ring: number[] = [];
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      ring.push(pt(Math.cos(a) * radius, Math.sin(a) * radius, protrude, fCol));
    }
    for (let i = 0; i < segs; i++) {
      this.tri(ctr, ring[i], ring[(i + 1) % segs]);
    }
  }

  /**
   * Outward-protruding recessed lancet / panel mounted flush on a wall at `(cx, y0, cz)` with its outer face
   * offset `protrude` m along local +Z (`rotY` orients +Z outward). Emits NO back face inside the wall so the
   * nearest parallel surface to the wall is at full distance `protrude` (preventing near-coplanar Z-fighting).
   */
  wallPanel(cx: number, y0: number, cz: number, w: number, h: number, protrude: number, rotY = 0, shade: RGB = [1, 1, 1]): void {
    const hw = w * 0.5;
    const y1 = y0 + h;
    const c = Math.cos(rotY);
    const s = Math.sin(rotY);
    const pt = (lx: number, y: number, lz: number, col: RGB): number =>
      this.v(cx + lx * c + lz * s, y, cz - lx * s + lz * c, col);
    const fCol: RGB = [shade[0] * 0.92, shade[1] * 0.93, shade[2] * 0.96];
    const sCol: RGB = [shade[0] * 0.78, shade[1] * 0.80, shade[2] * 0.85];
    // Outer face (+Z = protrude)
    this.quad(pt(-hw, y0, protrude, fCol), pt(hw, y0, protrude, fCol), pt(hw, y1, protrude, fCol), pt(-hw, y1, protrude, fCol));
    // Left, right, top, bottom jamb returns back into the wall (z = 0)
    this.quad(pt(hw, y0, protrude, sCol), pt(hw, y0, 0, sCol), pt(hw, y1, 0, sCol), pt(hw, y1, protrude, sCol));
    this.quad(pt(-hw, y0, 0, sCol), pt(-hw, y0, protrude, sCol), pt(-hw, y1, protrude, sCol), pt(-hw, y1, 0, sCol));
    this.quad(pt(-hw, y1, protrude, sCol), pt(hw, y1, protrude, sCol), pt(hw, y1, 0, sCol), pt(-hw, y1, 0, sCol));
    this.quad(pt(-hw, y0, 0, sCol), pt(hw, y0, 0, sCol), pt(hw, y0, protrude, sCol), pt(-hw, y0, protrude, sCol));
  }

  /**
   * Solid grounded stair/ramp wedge from (x0,y0,z0) to (x1,y1,z1) resting solidly down to `baseY`
   * with NO sloped underside cutting through the floor below (prevents Y-axis depth Z-fighting at range).
   */
  stairWedge(
    x0: number, y0: number, z0: number,
    x1: number, y1: number, z1: number,
    width: number,
    baseY: number,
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

    const da0 = this.v(x0 - rx, baseY, z0 - rz, sc);
    const da1 = this.v(x0 + rx, baseY, z0 + rz, sc);
    const db1 = this.v(x1 + rx, baseY, z1 + rz, sc);
    const db0 = this.v(x1 - rx, baseY, z1 - rz, sc);
    // Side walls & high end face (no bottom face inside the ground deck)
    this.quad(a0, b0, db0, da0);
    this.quad(a1, da1, db1, b1);
    this.quad(b0, b1, db1, db0);
    if (y0 - baseY > 0.2) this.quad(a0, da0, da1, a1);
  }

  /**
   * Mitered continuous curtain-wall strip along polyline `pts` (width `thick`, base `y0`, top `y1`),
   * with zero overlapping segments at corners.
   */
  miteredWall(
    pts: readonly { x: number; z: number }[],
    y0: number,
    y1: number,
    thick: number,
    shade: RGB = [0.95, 0.95, 0.98],
    caps = true,
  ): void {
    const n = pts.length;
    if (n < 2) return;
    const half = thick * 0.5;
    const outer: Array<[number, number]> = [];
    const inner: Array<[number, number]> = [];
    for (let i = 0; i < n; i++) {
      let nx = 0;
      let nz = 0;
      if (i > 0) {
        const dx = pts[i].x - pts[i - 1].x;
        const dz = pts[i].z - pts[i - 1].z;
        const l = Math.hypot(dx, dz) || 1;
        nx += dz / l;
        nz += -dx / l;
      }
      if (i < n - 1) {
        const dx = pts[i + 1].x - pts[i].x;
        const dz = pts[i + 1].z - pts[i].z;
        const l = Math.hypot(dx, dz) || 1;
        nx += dz / l;
        nz += -dx / l;
      }
      const nl = Math.hypot(nx, nz) || 1;
      nx /= nl;
      nz /= nl;
      // Compute miter scale clamped to avoid extreme spikes
      let dot = 1;
      if (i > 0 && i < n - 1) {
        const dx = pts[i + 1].x - pts[i].x;
        const dz = pts[i + 1].z - pts[i].z;
        const l = Math.hypot(dx, dz) || 1;
        dot = Math.max(0.55, nx * (dz / l) + nz * (-dx / l));
      }
      const off = half / dot;
      outer.push([pts[i].x + nx * off, pts[i].z + nz * off]);
      inner.push([pts[i].x - nx * off, pts[i].z - nz * off]);
    }
    const topCol: RGB = [Math.min(1, shade[0] * 1.04), Math.min(1, shade[1] * 1.04), Math.min(1, shade[2] * 1.04)];
    const sideCol: RGB = [shade[0] * 0.92, shade[1] * 0.93, shade[2] * 0.96];
    for (let i = 0; i < n - 1; i++) {
      const o0 = outer[i], o1 = outer[i + 1];
      const in0 = inner[i], in1 = inner[i + 1];
      // Top cap
      this.flatQuad([o0[0], y1, o0[1]], [o1[0], y1, o1[1]], [in1[0], y1, in1[1]], [in0[0], y1, in0[1]], topCol, topCol, topCol, topCol);
      // Outer face
      this.flatQuad([o0[0], y0, o0[1]], [o1[0], y0, o1[1]], [o1[0], y1, o1[1]], [o0[0], y1, o0[1]], sideCol, sideCol, sideCol, sideCol);
      // Inner face
      this.flatQuad([in1[0], y0, in1[1]], [in0[0], y0, in0[1]], [in0[0], y1, in0[1]], [in1[0], y1, in1[1]], sideCol, sideCol, sideCol, sideCol);
    }
    // End caps omitted when walls terminate inside solid gatehouse towers (prevents end-cap vs outer-face corner pinch)
    if (caps) {
      this.flatQuad([inner[0][0], y0, inner[0][1]], [outer[0][0], y0, outer[0][1]], [outer[0][0], y1, outer[0][1]], [inner[0][0], y1, inner[0][1]], sideCol, sideCol, sideCol, sideCol);
      const e = n - 1;
      this.flatQuad([outer[e][0], y0, outer[e][1]], [inner[e][0], y0, inner[e][1]], [inner[e][0], y1, inner[e][1]], [outer[e][0], y1, outer[e][1]], sideCol, sideCol, sideCol, sideCol);
    }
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

  /** Lean-to (single-slope shed) roof for Gothic side aisles sloping down outward from the nave wall (zero wall cut!). */
  shedRoof(xInner: number, xOuter: number, yHigh: number, yLow: number, cz: number, d: number, shade: RGB = [1, 1, 1]): void {
    const hd = d * 0.5;
    const slopeCol: RGB = [shade[0] * 0.98, shade[1] * 0.98, shade[2] * 1.0];
    const endCol: RGB = [shade[0] * 0.88, shade[1] * 0.88, shade[2] * 0.92];
    if (xOuter > xInner) {
      // East aisle (+X): top slope faces +X, +Y
      this.flatQuad([xInner, yHigh, -hd + cz], [xInner, yHigh, hd + cz], [xOuter, yLow, hd + cz], [xOuter, yLow, -hd + cz], slopeCol, slopeCol, slopeCol, slopeCol);
      this.flatTri([xInner, yLow, hd + cz], [xOuter, yLow, hd + cz], [xInner, yHigh, hd + cz], endCol, endCol, endCol);
      this.flatTri([xOuter, yLow, -hd + cz], [xInner, yLow, -hd + cz], [xInner, yHigh, -hd + cz], endCol, endCol, endCol);
    } else {
      // West aisle (-X): top slope faces -X, +Y
      this.flatQuad([xOuter, yLow, -hd + cz], [xOuter, yLow, hd + cz], [xInner, yHigh, hd + cz], [xInner, yHigh, -hd + cz], slopeCol, slopeCol, slopeCol, slopeCol);
      this.flatTri([xOuter, yLow, hd + cz], [xInner, yLow, hd + cz], [xInner, yHigh, hd + cz], endCol, endCol, endCol);
      this.flatTri([xInner, yLow, -hd + cz], [xOuter, yLow, -hd + cz], [xInner, yHigh, -hd + cz], endCol, endCol, endCol);
    }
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
    noTop = false,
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
        // Top cap slice (skipped when covered flush by a roof above to prevent zero-gap seam)
        if (!noTop) {
          const xa = Math.min(x0, x1);
          const xb = Math.max(x0, x1);
          this.quad(pt(xa, topY, -hd, fCol), pt(xa, topY, hd, fCol), pt(xb, topY, hd, fCol), pt(xb, topY, -hd, fCol));
        }
        if (i === 0 && hs > ho + 0.1) {
          // Outer haunch fill from ho to hs
          const hx0 = Math.min(side * ho, outerX);
          const hx1 = Math.max(side * ho, outerX);
          this.quad(pt(hx0, springY, hd, fCol), pt(hx1, springY, hd, fCol), pt(hx1, topY, hd, fCol), pt(hx0, topY, hd, fCol));
          this.quad(pt(hx1, springY, -hd, fCol), pt(hx0, springY, -hd, fCol), pt(hx0, topY, -hd, fCol), pt(hx1, topY, -hd, fCol));
          if (!noTop) this.quad(pt(hx0, topY, -hd, fCol), pt(hx0, topY, hd, fCol), pt(hx1, topY, hd, fCol), pt(hx1, topY, -hd, fCol));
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
      // When capTop is enabled (floating satellite shards), keep a 6 m vertical rim skirt (k = 0 -> k = 1)
      // before tapering inward so the top cap always maintains >= 5 m vertical depth clearance on LOD0/LOD1.
      let y: number;
      let radialPow: number;
      if (capTop && k === 0) {
        y = yTop;
        radialPow = 1.0;
      } else if (capTop && k === 1) {
        y = Math.max(yTip + 2, yTop - Math.min(8, (yTop - yTip) * 0.22));
        radialPow = 1.0;
      } else {
        y = yTip + (yTop - yTip) * Math.pow(f, 0.86);
        radialPow = Math.pow(f, 0.94);
      }
      const ox = cx + leanX * (1 - f);
      const oz = cz + leanZ * (1 - f);
      const rowP: Array<[number, number, number]> = [];
      const rowC: Array<RGB> = [];
      for (let i = 0; i < segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const strataStep = capTop && k <= 1
          ? 1.0
          : 1.0 + 0.13 * Math.sin((y + fbm(ox * 0.02, oz * 0.02, seed + 17, 2) * 8) * 0.18);
        const crag = (0.72 + 0.42 * ridge(ca * 2.0 + seed * 0.13, sa * 2.0, seed)
          + 0.14 * fbm(ca * 3.0, sa * 3.0, seed + 41, 2)) * strataStep;
        const scale = Math.max(0.08, radialPow * crag);
        const px = ox + ca * rx * scale;
        const pz = oz + sa * rz * scale;
        rowP.push([px, y, pz]);
        rowC.push(rockStrataColor(px, y, pz, f));
      }
      pts.push(rowP);
      cols.push(rowC);
    }
    const tipP: [number, number, number] = [cx + leanX, yTip, cz + leanZ];
    const tipC: RGB = rockStrataColor(tipP[0], tipP[1], tipP[2], 0.12);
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
      // Raise top pyramid cap clearly (+0.45 r) so top-cap to side-wall vertical gap stays >= 2.5 m across LOD0/LOD1
      const topP = pts[0];
      const topC = cols[0];
      const capP: [number, number, number] = [cx, yTop + Math.min(rx, rz) * 0.45, cz];
      const capC: RGB = rockStrataColor(cx, capP[1], cz, 0.92);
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

/** Broadly asymmetric convex curtain-wall outline (195..228 m, zero concave <140 deg wall pinches!). */
function curtainWallRadius(a: number): number {
  return 212 + 12 * Math.cos(a - 0.45) - 6 * Math.sin(a + 0.3) + 5 * Math.cos(2 * a - 0.8);
}

/**
 * Strongly asymmetric fractured island outline (~480 m average width, craggy headlands and deep coves —
 * never a circle!). Always wraps outside `curtainWallRadius(a) + 12 m` so walls sit solidly inside rock.
 */
function jaggedIslandRadius(a: number): number {
  const c = Math.cos(a);
  const s = Math.sin(a);
  let r = 232;
  const bump = (angDeg: number, amp: number, width: number): number => {
    const d = Math.atan2(Math.sin(a - (angDeg * Math.PI) / 180), Math.cos(a - (angDeg * Math.PI) / 180));
    return amp * Math.exp(-(d * d) / (2 * width * width));
  };
  r += bump(20, 48, 0.34);    // East-South-East rocky promontory
  r += bump(60, -24, 0.24);   // South-East cliff cove beside main gate
  r += bump(90, -18, 0.22);   // South gate ledge (bridge meets here at ~204 m)
  r += bump(126, 38, 0.28);   // South-West headland
  r += bump(165, -20, 0.25);  // West fractured bay
  r += bump(212, 52, 0.34);   // North-West high crag (Abbey side)
  r += bump(256, -18, 0.26);  // North-West rear notch
  r += bump(292, 36, 0.30);   // North-East apse cliff
  r += bump(342, -18, 0.24);  // East cliff indentation

  const fracture = 18 * (ridge(c * 2.6 + 3.1, s * 2.6 - 1.7, 911) - 0.5)
    + 9 * fbm(c * 5.2, s * 5.2, 929, 2);
  return Math.max(curtainWallRadius(a) + 12, r + fracture);
}

/** Asymmetric Tier 2 inner plateau outline (non-concentric; clears East Mid-Terrace & curtain wall by >= 24 m). */
function tier2Radius(a: number): number {
  const c = Math.cos(a);
  const s = Math.sin(a);
  let r = 132 - 16 * Math.max(0, c) + 8 * Math.max(0, -c) - 8 * Math.sin(2 * a - 0.5);
  r += 6 * (ridge(c * 2.4 + 1.2, s * 2.4 + 2.3, 419) - 0.5);
  return r;
}

// ----------------------------------------------------------------------------------------- fractured underside

/**
 * Computes the fractured stratified rock belly elevation at local `(x, z)` (`y <= -36 m`).
 * Combines broad asymmetric mountain root massing, stepped horizontal geological strata terraces,
 * and angular ridged rock cleavage — ZERO smooth radial cone!
 */
function undersideBellyY(x: number, z: number, edgeFrac: number): number {
  // Smooth deepening toward interior, anchored asymmetrically around the 5 deep root positions
  const interior = Math.pow(Math.max(0, 1 - edgeFrac * edgeFrac), 0.72);
  let y = -34 - 56 * interior;
  // Asymmetric root mass basins beneath the 5 major mountain fangs
  const basins: readonly [number, number, number, number][] = [
    [-10, -48, 86, -42],
    [-136, 54, 68, -28],
    [138, 62, 66, -24],
    [118, -108, 64, -22],
    [-132, -120, 68, -26],
  ];
  for (const [bx, bz, br, bd] of basins) {
    const d2 = (x - bx) * (x - bx) + (z - bz) * (z - bz);
    y += bd * Math.exp(-d2 / (2 * br * br));
  }
  // Multi-octave angular crag ridges + stepped horizontal rock strata shelves
  const crag = (ridge(x * 0.011 + 2.3, z * 0.011 - 1.4, 271) - 0.5) * 34
    + fbm(x * 0.022, z * 0.022, 283, 2) * 18;
  const rawY = y + crag * (0.35 + 0.65 * interior);
  // Quantize partially into horizontal sedimentary/basalt strata ledges (~14 m thick steps)
  const stepH = 14;
  const snapped = Math.round(rawY / stepH) * stepH;
  return Math.min(-34, rawY * 0.55 + snapped * 0.45);
}

/**
 * Builds an uprooted mountain underside (`y = 0 .. -328 m`) with ZERO radial umbrella-fan spokes:
 *  - Stepped horizontal-strata cliff rim skirt descending from `y = 0` in jagged rock ledges;
 *  - Watertight squircle-mapped perturbed grid belly (irregular angular rock facets, no center spoke);
 *  - 6 thick overlapping cleaved rock monolith buttresses jutting asymmetrically from the belly;
 *  - 5 massive offset stratified mountain root fangs (`-328 / -276 / -240 / -212 / -258 m`);
 *  - Clustered angular hanging stalactite needles + Forecourt supporting crag.
 */
function buildFracturedUnderside(rock: Builder, spec: CitadelLodSpec): void {
  const N = spec.detailLevel === 0 ? 18 : spec.detailLevel === 1 ? 10 : 6;
  // Build squircle-mapped perturbed (N+1) x (N+1) rock belly grid — NO single center vertex!
  const gridP: Array<Array<[number, number, number]>> = [];
  const gridC: Array<Array<RGB>> = [];
  for (let iu = 0; iu <= N; iu++) {
    const rowP: Array<[number, number, number]> = [];
    const rowC: Array<RGB> = [];
    const u0 = (iu / N) * 2 - 1;
    for (let iv = 0; iv <= N; iv++) {
      const v0 = (iv / N) * 2 - 1;
      const isEdge = iu === 0 || iu === N || iv === 0 || iv === N;
      // Deterministic interior jitter breaks grid regularity into organic fractured rock slabs
      const jitScale = isEdge ? 0 : (0.48 / N);
      const u = Math.max(-0.98, Math.min(0.98, u0 + fbm(iu * 1.7 + 3.1, iv * 1.7 - 2.4, 809, 2) * jitScale));
      const v = Math.max(-0.98, Math.min(0.98, v0 + fbm(iu * 1.7 - 4.2, iv * 1.7 + 1.9, 821, 2) * jitScale));
      const sx = u * Math.sqrt(Math.max(0, 1 - 0.5 * v * v));
      const sz = v * Math.sqrt(Math.max(0, 1 - 0.5 * u * u));
      const rho = Math.min(1, Math.hypot(sx, sz));
      const ang = Math.atan2(sz, sx);
      const rEdge = jaggedIslandRadius(ang);
      const r = rho * rEdge;
      const px = Math.cos(ang) * r;
      const pz = Math.sin(ang) * r;
      const py = isEdge
        ? -34 - 10 * ridge(Math.cos(ang) * 2.8, Math.sin(ang) * 2.8, 307)
        : undersideBellyY(px, pz, rho);
      rowP.push([px, py, pz]);
      rowC.push(rockStrataColor(px, py, pz, Math.max(0.15, 1 - (-py / 130))));
    }
    gridP.push(rowP);
    gridC.push(rowC);
  }

  // Emit downward-facing flat-shaded angular rock belly facets (alternating diagonals break grid bias)
  for (let iu = 0; iu < N; iu++) {
    for (let iv = 0; iv < N; iv++) {
      const p00 = gridP[iu][iv];
      const p10 = gridP[iu + 1][iv];
      const p11 = gridP[iu + 1][iv + 1];
      const p01 = gridP[iu][iv + 1];
      const c00 = gridC[iu][iv];
      const c10 = gridC[iu + 1][iv];
      const c11 = gridC[iu + 1][iv + 1];
      const c01 = gridC[iu][iv + 1];
      if (((iu + iv) & 1) === 0) {
        rock.flatTri(p00, p10, p11, c00, c10, c11);
        rock.flatTri(p00, p11, p01, c00, c11, c01);
      } else {
        rock.flatTri(p00, p10, p01, c00, c10, c01);
        rock.flatTri(p10, p11, p01, c10, c11, c01);
      }
    }
  }

  // Ordered perimeter boundary loop (strictly increasing angle 0 -> 2pi) stitched watertight to the belly edge!
  const bIdx: Array<[number, number]> = [];
  for (let iv = 0; iv < N; iv++) bIdx.push([N, iv]);       // +X edge going +Z
  for (let iu = N; iu > 0; iu--) bIdx.push([iu, N]);       // +Z edge going -X
  for (let iv = N; iv > 0; iv--) bIdx.push([0, iv]);       // -X edge going -Z
  for (let iu = 0; iu < N; iu++) bIdx.push([iu, 0]);       // -Z edge going +X

  // Stepped geological cliff rim skirt: y = 0 -> -14 m (overhang ledge) -> -26 m (undercut bedding) -> belly edge
  const skirtSteps = spec.detailLevel === 0 ? 3 : 2;
  const skirtP: Array<Array<[number, number, number]>> = [];
  const skirtC: Array<Array<RGB>> = [];
  for (let s = 0; s <= skirtSteps; s++) {
    const rowP: Array<[number, number, number]> = [];
    const rowC: Array<RGB> = [];
    for (const [iu, iv] of bIdx) {
      const bp = gridP[iu][iv];
      if (s === 0) {
        rowP.push([bp[0], TIER1_Y, bp[2]]);
        rowC.push(rockStrataColor(bp[0], TIER1_Y, bp[2], 0.92));
      } else if (s === skirtSteps) {
        rowP.push(bp);
        rowC.push(gridC[iu][iv]);
      } else {
        const t = s / skirtSteps;
        const y = TIER1_Y + (bp[1] - TIER1_Y) * t;
        // Distinct horizontal strata ledge step: alternate slight overhang and undercut
        const radialStep = 1.0 + (s % 2 === 1 ? 0.018 : -0.024) + 0.014 * fbm(bp[0] * 0.02, bp[2] * 0.02, 853 + s * 11, 2);
        const px = bp[0] * radialStep;
        const pz = bp[2] * radialStep;
        rowP.push([px, y, pz]);
        rowC.push(rockStrataColor(px, y, pz, 0.92 - t * 0.28));
      }
    }
    skirtP.push(rowP);
    skirtC.push(rowC);
  }
  const bLen = bIdx.length;
  for (let s = 1; s <= skirtSteps; s++) {
    for (let i = 0; i < bLen; i++) {
      const j = (i + 1) % bLen;
      rock.flatQuad(
        skirtP[s - 1][i], skirtP[s - 1][j], skirtP[s][j], skirtP[s][i],
        skirtC[s - 1][i], skirtC[s - 1][j], skirtC[s][j], skirtC[s][i],
      );
    }
  }

  // 5 massive well-separated jagged mountain root fangs of unequal depth (-328 / -276 / -240 / -212 / -258 m)
  // Every fang starts cleanly below the local belly elevation so root sides never run closely parallel to the belly!
  const roots: readonly { x: number; z: number; rx: number; rz: number; tipY: number; lx: number; lz: number; seed: number }[] = [
    // Deepest core fang beneath the Central Cathedral (-328 m)
    { x: -10, z: -48, rx: 56, rz: 52, tipY: -328, lx: -12, lz: -14, seed: 401 },
    // Huge West-Southwest jagged root fang (-276 m)
    { x: -136, z: 54, rx: 42, rz: 40, tipY: -276, lx: -22, lz: 14, seed: 431 },
    // East-Southeast promontory fang (-240 m)
    { x: 138, z: 62, rx: 40, rz: 36, tipY: -240, lx: 18, lz: 16, seed: 461 },
    // North-East crag fang (-212 m)
    { x: 118, z: -108, rx: 38, rz: 36, tipY: -212, lx: 16, lz: -16, seed: 491 },
    // North-West high Abbey headland fang (-258 m)
    { x: -132, z: -120, rx: 40, rz: 38, tipY: -258, lx: -18, lz: -16, seed: 521 },
  ];
  for (const rt of roots) {
    const rho = Math.min(0.95, Math.hypot(rt.x, rt.z) / Math.max(1, jaggedIslandRadius(Math.atan2(rt.z, rt.x))));
    const bellyHere = undersideBellyY(rt.x, rt.z, rho);
    const drop = spec.detailLevel === 2 ? 24 : spec.detailLevel === 1 ? 12 : 6;
    const scale = spec.detailLevel === 2 ? 0.84 : 1.0;
    const yTop = Math.min(-76, bellyHere - drop);
    rock.mountainRoot(rt.x, rt.z, yTop, rt.tipY, rt.rx * scale, rt.rz * scale, spec.rootSegs, spec.rootRings, rt.seed, rt.lx, rt.lz, false);
  }

  // 6 angular cleaved rock crag buttress blocks jutting from the mid-belly (LOD0/LOD1)
  if (spec.detailLevel <= 1) {
    const crags: readonly { x: number; z: number; rx: number; rz: number; tipY: number; lx: number; lz: number; seed: number }[] = [
      { x: 62, z: 122, rx: 28, rz: 24, tipY: -178, lx: 14, lz: 16, seed: 541 },
      { x: -58, z: 128, rx: 26, rz: 24, tipY: -168, lx: -12, lz: 14, seed: 557 },
      { x: 184, z: -18, rx: 26, rz: 24, tipY: -162, lx: 18, lz: -4, seed: 569 },
      { x: -182, z: -32, rx: 26, rz: 24, tipY: -174, lx: -16, lz: -6, seed: 577 },
      { x: 18, z: -158, rx: 30, rz: 26, tipY: -186, lx: 4, lz: -18, seed: 587 },
      { x: 64, z: -22, rx: 30, rz: 26, tipY: -204, lx: 12, lz: -6, seed: 599 },
    ];
    for (const c of crags) {
      const rho = Math.min(0.95, Math.hypot(c.x, c.z) / Math.max(1, jaggedIslandRadius(Math.atan2(c.z, c.x))));
      const bellyHere = undersideBellyY(c.x, c.z, rho);
      const drop = spec.detailLevel === 1 ? 14 : 6;
      const yTop = Math.min(-68, bellyHere - drop);
      rock.mountainRoot(c.x, c.z, yTop, c.tipY, c.rx, c.rz, Math.max(6, spec.rootSegs - 2), Math.max(4, spec.rootRings - 1), c.seed, c.lx, c.lz, false);
    }
  }

  // Seeded irregular clusters of razor-faceted hanging stalactites (omitted on LOD2 so 4.8 km stays >= 3.2 m depth-safe)
  const rng = new SeededRNG(77021);
  const placedSpires: Array<{ x: number; z: number; r: number }> = [
    ...roots.map((rt) => ({ x: rt.x, z: rt.z, r: Math.max(rt.rx, rt.rz) * 1.12 })),
    { x: 62, z: 122, r: 34 },
    { x: -58, z: 128, r: 32 },
    { x: 188, z: -18, r: 32 },
    { x: -186, z: -32, r: 32 },
    { x: 18, z: -158, r: 36 },
    { x: 64, z: -22, r: 36 },
  ];
  const minClear = spec.detailLevel === 1 ? 12 : 6;
  const minorN = spec.detailLevel === 2 ? 0 : spec.minorSpireCount;
  for (let i = 0; i < minorN; i++) {
    const parent = roots[i % roots.length];
    let px = 0;
    let pz = 0;
    let rad = 14;
    let ok = false;
    for (let attempt = 0; attempt < 18; attempt++) {
      const ang = rng.range(0, Math.PI * 2);
      const dist = rng.range(52, 136);
      const sx = parent.x + Math.cos(ang) * dist;
      const sz = parent.z + Math.sin(ang) * dist;
      const a = Math.atan2(sz, sx);
      const maxR = jaggedIslandRadius(a) * 0.82;
      const curR = Math.hypot(sx, sz);
      const k = curR > maxR ? maxR / curR : 1;
      px = sx * k;
      pz = sz * k;
      rad = rng.range(10, 20);
      if (!placedSpires.some((o) => Math.hypot(o.x - px, o.z - pz) < o.r + rad + minClear)) {
        ok = true;
        break;
      }
    }
    if (!ok) continue;
    placedSpires.push({ x: px, z: pz, r: rad });
    const depth = rng.range(85, 205);
    const leanX = rng.range(-10, 10);
    const leanZ = rng.range(-10, 10);
    const bellyHere = undersideBellyY(px, pz, Math.min(1, Math.hypot(px, pz) / Math.max(1, jaggedIslandRadius(Math.atan2(pz, px)))));
    const yStart = Math.min(-64, bellyHere - (spec.detailLevel === 1 ? 14 : 6));
    rock.mountainRoot(px, pz, yStart, yStart - depth, rad, rad * rng.range(0.78, 1.22), Math.max(5, spec.rootSegs - 3), Math.max(3, spec.rootRings - 2), 600 + i * 19, leanX, leanZ, false);
  }

  // Fractured crag supporting the South Forecourt Plaza (starts at -14 m below forecourt slab for >= 6 m vertical gap)
  rock.mountainRoot(0, 288, TIER1_Y - 14, -162, 32, 28, Math.max(7, spec.rootSegs - 1), spec.rootRings, 811, 6, 12, false);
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
function buildWalkableStructure(deck: Builder, _rock: Builder | null, spec: CitadelLodSpec, topOnly: boolean): void {
  // 1. Tier 1 jagged outer deck (y = 0)
  addJaggedDisc(deck, null, 0, 0, TIER1_Y, TIER1_Y - 14, jaggedIslandRadius, spec.rimSegs, [0.96, 0.96, 0.95]);

  // 2. South Forecourt (y = 0, z = +265..+311 m) & Pointed-Arch Bridge deck (z = +194..+265 m; clean abutment, same -8 m bottom)
  deck.box(0, TIER1_Y - 8, 288, 54, 8, 46, 0, [0.97, 0.96, 0.95], topOnly);
  deck.box(0, TIER1_Y - 8, 229.5, 20, 8, 71, 0, [0.96, 0.95, 0.94], topOnly);

  // 3. Asymmetric East Mid-Terrace (y = +12 m; sits cleanly East of Tier 2 [x > 114] and >= 14 m inside outer wall)
  deck.box(142, TIER1_Y, -6, 56, TIER_EAST_Y - TIER1_Y, 118, 0, [0.97, 0.96, 0.95], topOnly, { noBottom: true });

  // 4. Tier 2 Asymmetric Upper City plateau (y = +22 m, shifted slightly West-North at (-22, -22); carved stone retaining skirt!)
  addJaggedDisc(deck, topOnly ? null : deck, -22, -22, TIER2_Y, TIER1_Y, tier2Radius, Math.max(20, Math.floor(spec.rimSegs * 0.65)), [0.98, 0.98, 0.97]);

  // 5. Walkable stairs (LOD0 + walk.bin exact; LOD1 trims foot & head by 1.8 m vertically so slope never pinches <= 1.27 m; LOD2 omits low ramps)
  if (topOnly || spec.detailLevel <= 1) {
    const trim = !topOnly && spec.detailLevel === 1 ? 1.8 : 0;
    const trimmedRamp = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, w: number, col: RGB): void => {
      if (trim <= 0) {
        deck.stairWedge(x0, y0, z0, x1, y1, z1, w, y0, col, topOnly);
        return;
      }
      const dy = y1 - y0;
      const t0 = Math.min(0.35, trim / Math.max(1, dy));
      const t1 = Math.max(0.65, 1 - trim / Math.max(1, dy));
      deck.stairWedge(
        x0 + (x1 - x0) * t0, y0 + dy * t0, z0 + (z1 - z0) * t0,
        x0 + (x1 - x0) * t1, y0 + dy * t1, z0 + (z1 - z0) * t1,
        w, y0, col, false,
      );
    };
    // Ramp Tier 1 -> East Mid-Terrace (z = 100 -> 54)
    trimmedRamp(132, TIER1_Y, 100, 132, TIER_EAST_Y, 54, 14, [0.96, 0.95, 0.94]);
    // Main Ceremonial Stair 1 -> 2 along spine (stops cleanly at Tier 2 rim z = 114; run 58 m / rise 22 m = 20.8 deg)
    trimmedRamp(0, TIER1_Y, 172, 0, TIER2_Y, 114, 24, [0.99, 0.98, 0.97]);
    // Ramp connecting East Mid-Terrace (+12 m, west face x = 114) to Tier 2 (+22 m, east rim x ~ 94)
    if (!topOnly && spec.detailLevel === 1) {
      // On LOD1, keep bridge span cleanly between Tier 2 east rim (~95) and East terrace west edge (114)
      deck.stairWedge(116, TIER_EAST_Y + 2.0, -24, 102, TIER2_Y - 2.0, -24, 14, TIER_EAST_Y, [0.97, 0.97, 0.96], false);
    } else {
      trimmedRamp(122, TIER_EAST_Y, -24, 92, TIER2_Y, -24, 14, [0.97, 0.97, 0.96]);
    }
    // West auxiliary ramp Tier 1 -> Tier 2 (z = 24; on LOD1 stops cleanly short of Tier 2 skirt for > 2 m depth margin)
    if (!topOnly && spec.detailLevel === 1) {
      deck.stairWedge(-190, TIER1_Y + 2.0, 24, -162, TIER2_Y - 2.0, 24, 14, TIER1_Y, [0.95, 0.95, 0.94], false);
    } else {
      trimmedRamp(-194, TIER1_Y, 24, -148, TIER2_Y, 24, 14, [0.95, 0.95, 0.94]);
    }
  }

  // 6. Tier 3 Grand Cathedral Plinth (y = +46 m, centred at (-6, -78), 126 x 134 m; well inside Tier 2 rim)
  deck.box(-6, TIER2_Y, -78, 126, TIER3_Y - TIER2_Y, 134, 0, [1.0, 1.0, 0.99], topOnly, { noBottom: true });
  if (topOnly || spec.detailLevel <= 1) {
    const trim = !topOnly && spec.detailLevel === 1 ? 1.8 : 0;
    const dy = TIER3_Y - TIER2_Y;
    const t0 = trim > 0 ? trim / dy : 0;
    const t1 = trim > 0 ? 1 - trim / dy : 1;
    deck.stairWedge(
      -6, TIER2_Y + dy * t0, 50 + (-11 - 50) * t0,
      -6, TIER2_Y + dy * t1, 50 + (-11 - 50) * t1,
      26, TIER2_Y, [1.0, 0.99, 0.98], topOnly,
    );
  }
}

// ----------------------------------------------------------------------------------------- Gothic architecture

interface ArchBuilders {
  white: Builder;
  recess: Builder;
  slate: Builder;
  gold: Builder;
  metal: Builder;
  rune: Builder;
}

/**
 * Real carved pointed Gothic lancet window (Phase 7C rev2 — replaces flat grey rectangles on LOD0):
 *  - Dark pointed ogive stained-glass recess (`protrude = 0.44 m` > 0.165 m LOD0 depth step);
 *  - Carved ivory stone jamb shafts, projecting window sill & pointed ogive arch hood (`protrude = 0.92 m`);
 *  - Slender central stone mullion & horizontal transom bar on wide lancets (`protrude = 0.74 m`).
 */
function addGothicLancetWindow(
  b: ArchBuilders,
  cx: number,
  y0: number,
  cz: number,
  w: number,
  h: number,
  rotY: number,
  glassProtrude = 0.44,
): void {
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  const wx = (lx: number, lz: number): [number, number] => [cx + lx * c + lz * s, cz - lx * s + lz * c];

  const isOblique = Math.abs(Math.sin(rotY * 2)) > 0.15;
  const gPro = isOblique ? Math.max(glassProtrude, 0.72) : glassProtrude;

  // 1. Pointed ogive recessed stained-glass lancet
  b.recess.pointedLancetPanel(cx, y0, cz, w, h, gPro, rotY);

  // 2. Carved ivory stone surround (jamb shafts, projecting sill & continuous pointed hood moulding)
  // On oblique 45-deg walls, skip the narrow white-on-white side-return dihedral to preserve >= 0.35 m depth safety.
  const archH = Math.min(h * 0.40, w * 1.15);
  const springY = y0 + h - archH;
  if (!isOblique) {
    const frameT = Math.max(0.55, Math.min(1.25, w * 0.16));
    const frameP = gPro + 0.50;
    const innerHalfW = w * 0.5 + 0.32;
    const jambOff = innerHalfW + frameT * 0.5;

    for (const side of [-1, 1] as const) {
      const [jx, jz] = wx(side * jambOff, 0);
      b.white.wallPanel(jx, y0, jz, frameT, h - archH, frameP, rotY, [1.0, 1.0, 1.0]);
    }
    // Projecting sill moulding cleanly below glass base
    b.white.wallPanel(cx, y0 - frameT - 0.30, cz, (innerHalfW + frameT * 1.15) * 2, frameT, frameP + 0.30, rotY, [0.97, 0.97, 0.99]);
    // Continuous pointed Gothic arch hood arching seamlessly over the ogive glass
    b.white.pointedArchHood(cx, springY, cz, innerHalfW, archH + 0.32, frameT, frameP, rotY, [1.0, 1.0, 1.0]);
  }

  // 3. Central slender mullion & upper transom bar for wide lancets (w >= 4.2 m)
  if (!isOblique && w >= 4.2 && h >= 12) {
    const mW = Math.max(0.45, Math.min(0.95, w * 0.11));
    const [mx, mz] = wx(0, gPro);
    b.white.wallPanel(mx, y0 + 0.30, mz, mW, h - archH * 0.45 - 0.30, 0.36, rotY, [0.98, 0.98, 1.0]);
    b.white.wallPanel(mx, springY - mW * 0.5, mz, w - 0.60, mW, 0.36, rotY, [0.98, 0.98, 1.0]);
  }
}

/**
 * Carved Gothic Cathedral Rose Window (Phase 7C rev3):
 *  - Dark 16-sided circular stained-glass disc (`protrude = 0.44 m`);
 *  - Sculpted ivory-stone outer wheel ring (`protrude = 0.96 m`) + inner petal tracery ring at `0.50 * R`;
 *  - 12 unmistakable high-contrast radial ivory-stone spokes separating 12 petals (`protrude = 0.80 m`);
 *  - Faceted 12-sided gilded central rosette medallion (zero yellow square!).
 */
function addGothicRoseWindow(
  b: ArchBuilders,
  cx: number,
  cy: number,
  cz: number,
  radius: number,
  rotY: number,
): void {
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  const wx = (lx: number, lz: number): [number, number] => [cx + lx * c + lz * s, cz - lx * s + lz * c];

  // 1. Recessed circular stained-glass disc
  b.recess.roseDiscPanel(cx, cy, cz, radius, 0.44, rotY, 16);

  // 2. Continuous 16-segment sculpted ivory-stone outer wheel moulding (cleanly outside rose disc!)
  const rimT = Math.max(0.85, radius * 0.18);
  const rIn = radius + 0.32;
  b.white.roseWheelRing(cx, cy, cz, rIn, rIn + rimT, 0.96, rotY, 16, [1.0, 1.0, 1.0]);

  // 3. High-contrast carved ivory-stone inner tracery ring + 12 radial petal spokes (clearly readable at 150 m!)
  const [gX, gZ] = wx(0, 0.44);
  const spokeHalfW = Math.max(0.18, radius * 0.044);
  const bossR = Math.max(0.72, radius * 0.19);
  const innerRingR = radius * 0.52;
  const innerRingT = Math.max(0.32, radius * 0.075);
  // 12 radial spokes split cleanly across inner ring (no coplanar overlapping stone!)
  b.white.roseRadialSpokes(cx, cy, cz, bossR + 0.20, innerRingR - 0.06, spokeHalfW, 0.44, 0.82, 12, rotY, [1.0, 1.0, 1.0]);
  b.white.roseRadialSpokes(cx, cy, cz, innerRingR + innerRingT + 0.06, radius - 0.06, spokeHalfW, 0.44, 0.82, 12, rotY, [1.0, 1.0, 1.0]);
  b.white.roseWheelRing(gX, cy, gZ, innerRingR, innerRingR + innerRingT, 0.40, rotY, 16, [1.0, 1.0, 1.0]);

  // 4. Faceted 12-sided gilded central rosette medallion + sculpted ivory collar (NO yellow square!)
  b.white.roseWheelRing(gX, cy, gZ, bossR, bossR + Math.max(0.24, radius * 0.055), 0.42, rotY, 12, [1.0, 1.0, 1.0]);
  b.gold.roseDiscPanel(cx, cy, cz, bossR, 0.92, rotY, 12, [1.0, 0.96, 0.86]);
}

/**
 * Signature Phase 7C detail inspired by `docs/phase7_reference/upf78ydl55l51.jpg`:
 * Dramatic hanging Gothic architectural blocks (pointed-arch cliff galleries, buttressed gables,
 * cantilevered watch-turrets, recessed lancet bays & glowing foundation rune seals) clinging DOWN
 * the rocky cliff face below the island rim (`y = +4..-108 m`) on the South-East front hero face
 * and South-West approach flank.
 *
 * Depth-safety contract: every hanging pier projects solidly >= 10 m clear of the cliff face behind it
 * (no thin veneer shells), fine lancet recesses/buttress ribs appear on LOD0 only, and LOD2 keeps
 * 4 thick (>= 20 m) well-separated cliff monolith gables for clean 4-6 km silhouette reading.
 */
function buildCliffClingingArchitecture(b: ArchBuilders, detail: 0 | 1 | 2): void {
  const clusters: readonly {
    angDeg: number;
    w: number;
    depth: number;
    topY: number;
    dropY: number;
    gableH: number;
    turret?: { side: -1 | 1; h: number; spireH: number };
    lod2Keep?: boolean;
    hasRune?: boolean;
  }[] = [
    // Primary Hero Face — South-East cliff (facing hero_ref_match & far_2km cameras!)
    { angDeg: 26, w: 24, depth: 20, topY: 10, dropY: -78, gableH: 20, turret: { side: 1, h: 36, spireH: 28 }, lod2Keep: true, hasRune: true },
    { angDeg: 45, w: 28, depth: 24, topY: 16, dropY: -104, gableH: 26, turret: { side: -1, h: 48, spireH: 36 }, lod2Keep: true, hasRune: true },
    { angDeg: 64, w: 24, depth: 20, topY: 12, dropY: -86, gableH: 22, turret: { side: 1, h: 34, spireH: 26 }, lod2Keep: true, hasRune: true },
    { angDeg: 78, w: 18, depth: 16, topY: 8, dropY: -62, gableH: 15, lod2Keep: false },
    // Secondary Front-West Face — South-West approach cliff flanking the Main Gate & Bridge
    { angDeg: 106, w: 20, depth: 18, topY: 10, dropY: -72, gableH: 18, turret: { side: -1, h: 34, spireH: 26 }, lod2Keep: false, hasRune: true },
    { angDeg: 126, w: 26, depth: 22, topY: 14, dropY: -94, gableH: 24, turret: { side: 1, h: 42, spireH: 32 }, lod2Keep: true, hasRune: true },
    { angDeg: 146, w: 20, depth: 18, topY: 8, dropY: -68, gableH: 16, lod2Keep: false },
  ];

  for (const cl of clusters) {
    if (detail === 2 && !cl.lod2Keep) continue;
    const a = (cl.angDeg * Math.PI) / 180;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    // Stand proudly just outside the jagged cliff rim (+6 m clearance from max local cliff bulge so
    // cantilevered Gothic cliff galleries never acutely graze the curved rock skirt on ANY LOD!).
    let maxLocalRim = jaggedIslandRadius(a);
    for (const da of [-0.08, -0.04, 0.04, 0.08]) maxLocalRim = Math.max(maxLocalRim, jaggedIslandRadius(a + da));
    const rCenter = maxLocalRim * 1.02 + cl.depth * 0.5 + 5.5;
    const cx = ca * rCenter;
    const cz = sa * rCenter;
    // Outward normal points along (ca, 0, sa) -> local +Z points outward when rotY = atan2(ca, sa)
    const rotY = Math.atan2(ca, sa);
    const c = Math.cos(rotY);
    const s = Math.sin(rotY);
    const wx = (lx: number, lz: number): [number, number] => [cx + lx * c + lz * s, cz - lx * s + lz * c];

    const upperBotY = cl.dropY * 0.56;
    const upperH = cl.topY - upperBotY;
    const lowerH = upperBotY - cl.dropY;

    // 1. Upper cantilevered Gothic cliff hall block fused solidly to the cliff via a heavy corbel abutment
    b.white.box(cx, upperBotY, cz, cl.w, upperH, cl.depth, rotY, [0.99, 0.99, 1.0], false, { noTop: true });
    b.white.gableRoof(cx, cl.topY, cz, cl.w + 1.2, cl.gableH, cl.depth + 1.2, rotY, [1.0, 1.0, 1.0]);
    if (detail <= 1) {
      // Heavy flying stone arch/corbel bridge connecting the top of the cantilevered cliff gallery to the rim deck
      const [brX, brZ] = wx(0, -(cl.depth * 0.5 + 5.0));
      b.white.box(brX, -14, brZ, cl.w * 0.42, 14, 10, rotY, [0.95, 0.95, 0.98], false, { noTop: true });
    }

    // 2. Stepped lower hanging masonry pier narrowing down into the cloud/cliff zone like `upf78ydl55l51.jpg`
    const lowW = cl.w * 0.66;
    const lowD = cl.depth * 0.72;
    b.white.box(cx, cl.dropY, cz, lowW, lowerH, lowD, rotY, [0.95, 0.95, 0.98], false, { noTop: true });
    // Tapered Gothic corbel tail plunging downward (LOD0/LOD1 only; omitted on LOD2 so tip stays > 3.1 m wide!)
    if (detail <= 1) {
      b.white.pyramid(cx, cz, cl.dropY, cl.dropY - 24, lowW * 0.46, 0, 4, rotY, [0.90, 0.91, 0.95]);
    }

    // 3. Detailed LOD0 Gothic pointed-arch cliff bays, lancet windows, side buttress ribs & glowing rune anchor seal
    if (detail === 0) {
      const frontZ = cl.depth * 0.5;
      // Real carved pointed Gothic lancet bay on upper cliff face
      const [fx, fz] = wx(0, frontZ);
      addGothicLancetWindow(b, fx, upperBotY + upperH * 0.16, fz, cl.w * 0.46, upperH * 0.66, rotY, 0.52);
      // Twin flanking vertical cliff buttress ribs cleanly proud of front corners (zero shallow side overlap!)
      for (const side of [-1, 1] as const) {
        const [bx, bz] = wx(side * (cl.w * 0.5 + 1.4), frontZ * 0.45);
        b.white.box(bx, upperBotY - 12, bz, 4.4, upperH + 14, 5.8, rotY, [1.0, 1.0, 1.0], false, { noBottom: true });
        b.white.pyramid(bx, bz, cl.topY + 2, cl.topY + 14, 2.5, 0, 4, rotY, [1.0, 1.0, 1.0]);
      }
      // Aged-metal finial spike atop gable peak
      b.metal.pyramid(cx, cz, cl.topY + cl.gableH, cl.topY + cl.gableH + 9, 1.2, 0, 4, rotY);

      // Lower pier pointed Gothic lancet slit & glowing arcane Nghịch Thiên foundation rune collar
      const [lfx, lfz] = wx(0, lowD * 0.5);
      addGothicLancetWindow(b, lfx, cl.dropY + lowerH * 0.24, lfz, lowW * 0.36, lowerH * 0.54, rotY, 0.52);
      if (cl.hasRune) {
        const runeY = cl.dropY + lowerH * 0.12;
        b.rune.box(cx, runeY, cz, lowW + 3.4, 3.0, lowD + 3.4, rotY, [1, 1, 1]);
      }
    }

    // 4. Cantilevered slender cliff watch-turret cleanly spaced (+5.5 m air gap) beside major cliff blocks (LOD0/LOD1)
    if (cl.turret && detail <= 1) {
      const tw = detail === 0 ? 10.5 : 11.5;
      const [tx, tz] = wx(cl.turret.side * (cl.w * 0.5 + tw * 0.5 + 5.5), 0);
      const tBotY = upperBotY - 10;
      const tTopY = cl.topY + cl.turret.h;
      b.white.box(tx, tBotY, tz, tw, tTopY - tBotY, tw, rotY, [1.0, 1.0, 1.0]);
      b.white.pyramid(tx, tz, tBotY, tBotY - 18, tw * 0.55, 0, 4, rotY, [0.90, 0.91, 0.95]);
      if (detail === 0) {
        const splitY = tTopY + cl.turret.spireH * 0.72;
        b.white.pyramid(tx, tz, tTopY, splitY, tw * 0.66, tw * 0.18, 8, rotY);
        b.gold.pyramid(tx, tz, splitY, tTopY + cl.turret.spireH, tw * 0.20, 0, 8, rotY);
      } else {
        b.white.pyramid(tx, tz, tTopY, tTopY + cl.turret.spireH, tw * 0.66, 0, 8, rotY);
      }
    }
  }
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
  // On LOD2, collapse multi-tier setbacks into a single bold shaft when step width would be < 3.5 m
  const rawTiers = opts?.tiers ?? 2;
  const tiers = detail === 2 ? (w >= 26 ? 2 : 1) : rawTiers;
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  const wx = (lx: number, lz: number): [number, number] => [x + lx * c + lz * s, z - lx * s + lz * c];

  let curY = y0;
  let curW = w;
  const tierH = shaftH / tiers;

  for (let t = 0; t < tiers; t++) {
    const h = t === 0 ? tierH * (tiers === 1 ? 1.0 : 1.12) : tierH * (tiers === 2 ? 0.88 : 0.94);
    // Main square shaft (no hidden bottom face)
    b.white.box(x, curY, z, curW, h, curW, rotY, [0.99, 0.99, 1.0], false, { noBottom: true });
    // Stepped belt cornice or gold band ONLY on LOD0 (where 24-bit depth step is 0.37 m; protrude >= 0.85 m)
    if (detail === 0) {
      const overhang = Math.max(0.85, curW * 0.08);
      const bandW = curW + overhang * 2;
      if (opts?.goldBand && t === tiers - 1) {
        b.gold.box(x, curY + h - 2.0, z, bandW, 2.0, bandW, rotY, [1.0, 0.96, 0.88], false, { noTop: true });
      } else {
        b.white.box(x, curY + h - 2.2, z, bandW, 2.2, bandW, rotY, [0.95, 0.95, 0.98], false, { noTop: true });
      }
    }

  // 4 protruding corner buttress pilasters + corner pinnacles (LOD0 axis-aligned towers so oblique 45 deg faces stay >= 0.45 m depth-safe)
    const bw = Math.max(2.6, curW * 0.24);
    const isOblique = Math.abs(Math.sin(rotY * 2)) > 0.15;
    if (detail === 0 && !isOblique) {
      const off = curW * 0.5 + bw * 0.22;
      for (const sx of [-1, 1] as const) {
        for (const sz of [-1, 1] as const) {
          const [bx, bz] = wx(sx * off, sz * off);
          const pH = h + 1.8;
          b.white.box(bx, curY, bz, bw, pH, bw, rotY, [1.0, 1.0, 1.0], false, { noBottom: true });
          const pinH = Math.max(6, bw * 3.4);
          b.white.pyramid(bx, bz, curY + pH, curY + pH + pinH, bw * 0.72, 0, 4, rotY, [1.0, 1.0, 1.0]);
        }
      }
    }

    // Real carved pointed Gothic lancet windows on all 4 faces (LOD0 only — depth step is 0.165 m inside cloud shell!)
    if (detail === 0) {
      const winH = h * 0.56;
      const winY = curY + h * 0.22;
      const slits = curW > 18 ? [-curW * 0.18, curW * 0.18] : [0];
      const slitW = curW > 18 ? curW * 0.16 : curW * 0.24;
      const half = curW * 0.5;
      const pro = isOblique ? 0.62 : 0.46;
      for (const so of slits) {
        const [fx, fz] = wx(so, half);
        const [bx, bz] = wx(so, -half);
        const [rx, rz] = wx(half, so);
        const [lx, lz] = wx(-half, so);
        addGothicLancetWindow(b, fx, winY, fz, slitW, winH, rotY, pro);
        addGothicLancetWindow(b, bx, winY, bz, slitW, winH, rotY + Math.PI, pro);
        addGothicLancetWindow(b, rx, winY, rz, slitW, winH, rotY + Math.PI * 0.5, pro);
        addGothicLancetWindow(b, lx, winY, lz, slitW, winH, rotY - Math.PI * 0.5, pro);
      }
    }

    curY += h;
    curW *= 0.74;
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

  b.white.box(x, y0, z, w, h, d, rotY, [0.98, 0.98, 1.0], false, { noBottom: true, noTop: true });
  const roofH = Math.max(8, w * 0.62);
  const roofB = opts?.roofMat === 'white' ? b.white : b.slate;
  roofB.gableRoof(x, y0 + h, z, w + 1.8, roofH, d + 1.8, rotY, [0.96, 0.97, 1.0]);
  if (opts?.goldRidge && detail === 0) {
    b.gold.box(x, y0 + h + roofH - 0.3, z, 1.6, 2.2, d + 2.2, rotY, [1.0, 0.96, 0.88], false, { noBottom: true });
  }

  if (detail === 0) {
    // Rhythmic side buttress piers & recessed dark lancet windows along the long walls (LOD0: protrude >= 0.70 m)
    const bays = Math.max(2, Math.min(6, Math.floor(d / 11)));
    const bayStep = d / bays;
    for (let i = 0; i <= bays; i++) {
      const lz = -d * 0.5 + i * bayStep;
      for (const sx of [-1, 1] as const) {
        const [px, pz] = wx(sx * (w * 0.5 + 0.4), lz);
        b.white.box(px, y0, pz, 2.6, h + 1.6, 2.6, rotY, [1, 1, 1], false, { noBottom: true });
        if (opts?.pinnacleCorners && (i === 0 || i === bays)) {
          b.white.pyramid(px, pz, y0 + h + 1.6, y0 + h + 8.6, 1.5, 0, 4, rotY);
        }
      }
      if (i < bays) {
        const mz = lz + bayStep * 0.5;
        for (const sx of [-1, 1] as const) {
          const [rx, rz] = wx(sx * (w * 0.5), mz);
          addGothicLancetWindow(b, rx, y0 + h * 0.22, rz, bayStep * 0.40, h * 0.58, rotY + (sx > 0 ? Math.PI * 0.5 : -Math.PI * 0.5), 0.44);
        }
      }
    }
    // Tall pointed Gothic lancet facade window at both ends
    for (const sz of [-1, 1] as const) {
      const [fx, fz] = wx(0, sz * (d * 0.5));
      addGothicLancetWindow(b, fx, y0 + h * 0.20, fz, w * 0.28, h * 0.64, rotY + (sz > 0 ? 0 : Math.PI), 0.44);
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
  // Outer vertical pier stepped in 2 stages (single clean shaft on LOD1; omitted on LOD2 where 4.8 km depth step is 2.88 m)
  if (detail === 2) return;
  if (detail === 1) {
    b.white.box(outerX, y0, z, 6.4, pierH, 5.4, 0, [0.98, 0.98, 1.0], false, { noBottom: true });
  } else {
    b.white.box(outerX, y0, z, 6.4, pierH * 0.56, 5.4, 0, [0.97, 0.97, 1.0], false, { noBottom: true });
    b.white.box(outerX, y0 + pierH * 0.56, z, 4.8, pierH * 0.44, 4.4, 0, [0.99, 0.99, 1.0], false, { noBottom: true });
  }
  // Sharp pinnacle spire atop outer pier
  b.white.pyramid(outerX, z, y0 + pierH, y0 + pierH + 18, 3.2, 0, 4, 0, [1.0, 1.0, 1.0]);

  // Upper & lower angled flying arches bridging cleanly from pier inner face to nave outer face (zero pier penetration!)
  const pierInnerX = outerX - side * (detail === 1 ? 3.2 : 2.4);
  const flyerW = detail === 1 ? 5.4 : 3.6;
  const flyerThick = 3.8;
  b.white.ramp(pierInnerX, y0 + pierH * 0.84, z, wallX, y0 + wallH * 0.92, z, flyerW, flyerThick, [0.99, 0.99, 1.0]);
  if (detail === 0) {
    // Starts cleanly above side-aisle roof (+60 m -> y0 + 50 m -> clearance > 4 m from aisle gable)
    b.white.ramp(pierInnerX, y0 + pierH * 0.64, z, wallX, y0 + wallH * 0.74, z, 3.6, 3.4, [0.96, 0.96, 0.99]);
  }
}

/** Builds a pointed-arch skybridge / viaduct between two points at height `deckY` with piers below. */
function addArchedBridgeSupport(
  b: ArchBuilders,
  x: number,
  deckY: number,
  zStart: number,
  zEnd: number,
  _width: number,
  pierDrop: number,
  arches: number,
  detail: 0 | 1 | 2,
): void {
  const len = Math.abs(zEnd - zStart);
  const zMin = Math.min(zStart, zEnd);
  const seg = len / arches;
  for (let i = 0; i <= arches; i++) {
    const pz = zMin + i * seg;
    // Free-standing middle piers inset at +-4.5 m (outer face +-6.7 m -> clears +-10 m bridge deck edge by 3.3 m!)
    if (i > 0 && i < arches) {
      for (const side of [-1, 1] as const) {
        b.white.box(x + side * 4.5, deckY - pierDrop, pz, 4.4, pierDrop - 8, 5.2, 0, [0.92, 0.93, 0.97], false, { noTop: true });
      }
    }
    if (detail === 0) {
      for (const side of [-1, 1] as const) {
        // Post width 2.6 m centered at +-8.2 m -> overhangs 1.4 m wall by 0.60 m and clears +-10 m deck edge by 0.50 m!
        b.white.box(x + side * 8.2, deckY, pz, 2.6, 4.2, 2.6, 0, [1, 1, 1], false, { noBottom: true });
        b.white.pyramid(x + side * 8.2, pz, deckY + 4.2, deckY + 8.5, 1.6, 0, 4, 0);
      }
    }
    if (i < arches && detail <= 1) {
      // Pointed arch spandrel width 13.4 m & opening (seg - 5.2) match middle piers flush (zero thin step!)
      const mz = pz + seg * 0.5;
      b.white.pointedArchHeader(x, mz, deckY - 26, deckY - 12, deckY - 8, seg, seg - 5.2, 13.4, Math.PI * 0.5, detail === 0 ? 4 : 2, [0.93, 0.94, 0.98]);
    }
  }
  // Parapet walls along bridge sides (width 1.4 m centered at +-8.2 m -> outer face +-8.9 m, clears post +-9.5 & deck +-10.0)
  if (detail === 0) {
    for (const side of [-1, 1] as const) {
      b.white.box(x + side * 8.2, deckY, (zStart + zEnd) * 0.5, 1.4, 3.2, len, 0, [0.95, 0.95, 0.98], false, { noBottom: true });
    }
  }
}

/**
 * Builds the entire asymmetric Gothic cityscape rising into a pyramidal silhouette crowned by the
 * overwhelming Central Cathedral (`y = +158 m` ridge) and Central Belfry Spire (`y = +302 m`).
 */
function buildGothicCitadel(b: ArchBuilders, spec: CitadelLodSpec, colliders: LocalCollider[] | null): void {
  const d = spec.detailLevel;

  // ========================================================================= 1. SOUTH BRIDGE & MAIN GOTHIC GATE
  // Bridge arches span 206..262 m cleanly in open air between the main cliff rim and South Forecourt crag!
  addArchedBridgeSupport(b, 0, TIER1_Y, 206, 262, 20, 68, 2, d);
  if (colliders) {
    for (const side of [-1, 1] as const) {
      colliders.push({ kind: 'box', name: `bridge_wall_${side < 0 ? 'w' : 'e'}`, x: side * 9.2, y: TIER1_Y + 1.5, z: 231, halfW: 1.1, halfH: 1.5, halfD: 35, rotationY: 0 });
    }
  }
  // Forecourt flanking Gothic gate pylons (asymmetric heights, sitting atop forecourt deck with clear inset)
  addGothicTower(b, -20, TIER1_Y, 300, 9.6, 36, 22, 0.0, d, { tiers: 2 });
  addGothicTower(b, 20, TIER1_Y, 298, 9.2, 30, 19, 0.0, d, { tiers: 2 });

  // Main Gothic Gatehouse at z = 190 m: passable 21 m-wide x 30 m-tall pointed arch + twin asymmetric towers
  // West tower shaftH = 78 m so its Tier 1 cornice (y = 26.9 m) clears the 24 m curtain wall top by >= 2.9 m!
  const gateZ = 190;
  addGothicTower(b, -22, TIER1_Y, gateZ, 17, 78, 42, 0, d, { tiers: 3, goldTip: true });
  addGothicTower(b, 21.5, TIER1_Y, gateZ, 16, 62, 34, 0, d, { tiers: 2 });
  b.white.pointedArchHeader(0, gateZ, TIER1_Y + 14, TIER1_Y + 30, TIER1_Y + 43, 27, 21, 8, 0, d === 0 ? 5 : 3, [1, 1, 1], true);
  b.slate.gableRoof(0, TIER1_Y + 43, gateZ, 8, 13, 27, Math.PI * 0.5);
  if (d === 0) {
    // Clean recessed Gothic gable hood abutting front face flush (z = 194..197.6) + real Gothic Rose Window & ornate cornice!
    b.white.gableRoof(0, TIER1_Y + 34, gateZ + 5.8, 22, 19, 3.6, 0, [1.0, 1.0, 1.0]);
    addGothicRoseWindow(b, 0, TIER1_Y + 41.2, gateZ + 7.6, 3.4, 0);
    b.white.pyramid(0, gateZ + 5.8, TIER1_Y + 53, TIER1_Y + 64, 1.8, 0, 4, 0);
    // Decorative stepped string-course cornice & gilded crest band across the gatehouse lintel
    b.white.box(0, TIER1_Y + 33.4, gateZ + 4.4, 29, 1.6, 2.2, 0, [1.0, 1.0, 1.0]);
    b.gold.box(0, TIER1_Y + 35.0, gateZ + 4.2, 27, 0.85, 1.6, 0, [1.0, 0.96, 0.86]);
    // Aged-metal portcullis arch brackets & sleek recessed rune keystone frieze on main portal
    b.metal.box(-10.2, TIER1_Y + 26, gateZ + 4.2, 2.0, 6.0, 1.6, 0);
    b.metal.box(10.2, TIER1_Y + 26, gateZ + 4.2, 2.0, 6.0, 1.6, 0);
    b.rune.wallPanel(0, TIER1_Y + 31.2, gateZ + 4.0, 7.2, 1.3, 0.65, 0);
  }
  if (colliders) {
    colliders.push(
      { kind: 'box', name: 'gate_tower_w', x: -22, y: TIER1_Y + 33, z: gateZ, halfW: 9, halfH: 33, halfD: 9, rotationY: 0 },
      { kind: 'box', name: 'gate_tower_e', x: 21.5, y: TIER1_Y + 28, z: gateZ, halfW: 8.5, halfH: 28, halfD: 8.5, rotationY: 0 },
    );
  }

  // ========================================================================= 2. FRACTURED PERIMETER CURTAIN WALL
  // Smoothly convex asymmetric curtain wall entering the West & East Gatehouse towers perpendicularly along z = gateZ
  // (zero oblique corner pinch at gate towers, zero dangling end caps -> >= 3.0 m horizontal gap on LOD2!).
  const wallN = 12;
  const gapHalf = 0.42;
  const ringPts: { x: number; z: number; a: number }[] = [
    { x: -22, z: gateZ, a: Math.PI * 0.5 + 0.12 },
    { x: -56, z: gateZ, a: Math.PI * 0.5 + 0.28 },
  ];
  for (let i = 0; i < wallN; i++) {
    const a = Math.PI * 0.5 + gapHalf + (i / (wallN - 1)) * (Math.PI * 2 - 2 * gapHalf);
    const r = curtainWallRadius(a);
    ringPts.push({ x: Math.cos(a) * r, z: Math.sin(a) * r, a });
  }
  ringPts.push({ x: 56, z: gateZ, a: Math.PI * 0.5 - 0.28 });
  ringPts.push({ x: 21.5, z: gateZ, a: Math.PI * 0.5 - 0.12 });
  b.white.miteredWall(ringPts, TIER1_Y, TIER1_Y + 24, 7.6, [0.95, 0.95, 0.98], false);
  const rimTowerSegs = [2, 4, 6, 7, 9, 11, 12];
  const rimTowerHeights = [54, 66, 52, 72, 60, 54, 68];
  // Perimeter watchtowers rise cleanly atop the curtain-wall rampart (y = TIER1_Y + 24 -> top) at the midpoints
  // of straight wall segments, so zero tower wall ever intersects the curtain wall obliquely at y = 0..24!
  const rimTowerPts = rimTowerSegs.map((segIdx) => {
    const p0 = ringPts[segIdx];
    const p1 = ringPts[segIdx + 1];
    return {
      x: (p0.x + p1.x) * 0.5,
      z: (p0.z + p1.z) * 0.5,
      rotY: Math.atan2(-(p1.z - p0.z), p1.x - p0.x),
    };
  });
  for (let i = 0; i < ringPts.length - 1; i++) {
    const p0 = ringPts[i];
    const p1 = ringPts[i + 1];
    const mx = (p0.x + p1.x) * 0.5;
    const mz = (p0.z + p1.z) * 0.5;
    const len = Math.hypot(p1.x - p0.x, p1.z - p0.z);
    const rotY = Math.atan2(-(p1.z - p0.z), p1.x - p0.x);
    if (d === 0) {
      const nBut = Math.max(2, Math.floor(len / 16));
      for (let k = 1; k < nBut; k++) {
        const u = k / nBut;
        const bx = p0.x + (p1.x - p0.x) * u;
        const bz = p0.z + (p1.z - p0.z) * u;
        if (Math.hypot(bx - p0.x, bz - p0.z) < 18 || Math.hypot(bx - p1.x, bz - p1.z) < 18) continue;
        if (rimTowerPts.some((tp) => Math.hypot(tp.x - bx, tp.z - bz) < 22)) continue;
        b.white.box(bx, TIER1_Y, bz, 3.0, 26.5, 9.2, rotY, [1, 1, 1], false, { noBottom: true });
        b.white.pyramid(bx, bz, TIER1_Y + 26.5, TIER1_Y + 35, 2.2, 0, 4, rotY);
      }
    }
    if (colliders) {
      colliders.push({ kind: 'box', name: `outer_wall_${i}`, x: mx, y: TIER1_Y + 12, z: mz, halfW: len * 0.5, halfH: 12, halfD: 3.2, rotationY: rotY });
    }
  }
  for (let k = 0; k < rimTowerPts.length; k++) {
    const tp = rimTowerPts[k];
    const th = rimTowerHeights[k];
    const tw = 15;
    // Tower shaft starts cleanly atop the 24 m rampart wall (y = TIER1_Y + 24) — zero wall-vs-tower side pinch!
    addGothicTower(b, tp.x, TIER1_Y + 24, tp.z, tw, th - 20, 26 + (k % 3) * 8, tp.rotY, d, { tiers: 2 });
    if (colliders) {
      colliders.push({ kind: 'box', name: `rim_tower_${k}`, x: tp.x, y: TIER1_Y + th * 0.5, z: tp.z, halfW: tw * 0.55, halfH: th * 0.5, halfD: tw * 0.55, rotationY: tp.rotY });
    }
  }

  // ========================================================================= 3. DENSE TIER 1 & EAST MID-TERRACE QUARTERS
  // Tightly packed Gothic houses, cloisters & chapels with >= 14 m clearance from walls, terraces, ramps & neighbours.
  const lowerHalls: readonly { x: number; y: number; z: number; w: number; h: number; l: number; r: number; roof?: 'white' | 'slate'; gold?: boolean }[] = [
    // South-West dense quarter beside Main Stair (well inside wall & outside Tier 2)
    { x: -64, y: TIER1_Y, z: 154, w: 20, h: 32, l: 22, r: 0 },
    { x: -102, y: TIER1_Y, z: 140, w: 20, h: 36, l: 22, r: 0, roof: 'white' },
    { x: -134, y: TIER1_Y, z: 104, w: 18, h: 34, l: 20, r: 0 },
    { x: -164, y: TIER1_Y, z: 66, w: 16, h: 32, l: 18, r: 0 },
    // South-East dense quarter beside Main Stair
    { x: 56, y: TIER1_Y, z: 126, w: 22, h: 32, l: 28, r: 0 },
    { x: 96, y: TIER1_Y, z: 124, w: 20, h: 30, l: 22, r: 0 },
    { x: 156, y: TIER1_Y, z: 96, w: 20, h: 36, l: 24, r: 0, roof: 'white' },
    // West flank rising into the cliffside (centered cleanly between Tier 2 and curtain wall)
    { x: -178, y: TIER1_Y, z: -34, w: 18, h: 38, l: 26, r: 0 },
    { x: -156, y: TIER1_Y, z: -98, w: 16, h: 44, l: 22, r: 0, roof: 'white' },
    { x: -116, y: TIER1_Y, z: -144, w: 18, h: 40, l: 22, r: 0 },
    // North apse defensive bastions
    { x: -48, y: TIER1_Y, z: -168, w: 24, h: 42, l: 20, r: 0, roof: 'white' },
    { x: 48, y: TIER1_Y, z: -168, w: 24, h: 40, l: 22, r: 0 },
    // East Mid-Terrace (+12 m, x in [114..170], z in [-65..53]): cleanly separated halls + tower + dome
    { x: 142, y: TIER_EAST_Y, z: 36, w: 22, h: 34, l: 20, r: 0, roof: 'white' },
    { x: 142, y: TIER_EAST_Y, z: -48, w: 24, h: 44, l: 24, r: 0, gold: true },
  ];
  for (let i = 0; i < lowerHalls.length; i++) {
    const h = lowerHalls[i];
    if (d === 2) continue;
    addGothicHall(b, h.x, h.y, h.z, h.w, h.h, h.l, h.r, d, { roofMat: h.roof, goldRidge: h.gold, pinnacleCorners: true });
    if (colliders) {
      colliders.push({ kind: 'box', name: `hall_${i}`, x: h.x, y: h.y + h.h * 0.5, z: h.z, halfW: h.w * 0.5, halfH: h.h * 0.5, halfD: h.l * 0.5, rotationY: h.r });
    }
  }
  // East Terrace landmark square watchtower & Gold Dome #1 (well separated inside x in [114..170])
  addGothicTower(b, 144, TIER_EAST_Y, -20, 18, 100, 56, 0, d, { tiers: 3, goldTip: true });
  b.white.box(142, TIER_EAST_Y, 8, 22, 42, 22, 0, [1, 1, 1], false, { noBottom: true });
  b.gold.pointedDome(142, 8, TIER_EAST_Y + 42, 11.5, 22, d === 0 ? 12 : 8, d === 0 ? 6 : 4);
  if (colliders) {
    colliders.push(
      { kind: 'box', name: 'east_keep_tower', x: 144, y: TIER_EAST_Y + 50, z: -20, halfW: 9, halfH: 50, halfD: 9, rotationY: 0 },
      { kind: 'box', name: 'east_dome_hall', x: 142, y: TIER_EAST_Y + 21, z: 8, halfW: 11, halfH: 21, halfD: 11, rotationY: 0 },
    );
  }

  // ========================================================================= 4. TIER 2 UPPER CITY (y = +22 m)
  // Dense stepped ring of chapels, cloisters, bridges & Gothic spires rising toward the Cathedral
  // Main Stair 1 -> 2 balustrades (offset cleanly from stair edges; LOD0 only)
  if (d === 0) {
    for (const side of [-1, 1] as const) {
      b.white.stairWedge(side * 15.4, TIER1_Y + 4.5, 172, side * 15.4, TIER2_Y + 4.5, 114, 3.2, TIER1_Y);
    }
  }
  // Pointed triumphal arch at top of Main Stair 1 -> 2 (z = 110 m, y = +22 m; thick 10 m piers + bold LOD2 lintel for > 3.2 m gap)
  b.white.box(-18, TIER2_Y, 110, 10, 34, 10, 0, [1, 1, 1], false, { noBottom: true });
  b.white.box(18, TIER2_Y, 110, 10, 34, 10, 0, [1, 1, 1], false, { noBottom: true });
  if (d === 2) {
    b.white.box(0, TIER2_Y + 26, 110, 26, 10, 10, 0, [1, 1, 1]);
  } else {
    b.white.pointedArchHeader(0, 110, TIER2_Y + 12, TIER2_Y + 26, TIER2_Y + 36, 26, 22, 10, 0, d === 0 ? 4 : 2);
    b.white.pyramid(-18, 110, TIER2_Y + 34, TIER2_Y + 50, 5.2, 0, 4, 0);
    b.white.pyramid(18, 110, TIER2_Y + 34, TIER2_Y + 50, 5.2, 0, 4, 0);
  }

  // West Abbey Massif (clean >= 6 m spacing between halls, dome rotunda & towers)
  addGothicHall(b, -98, TIER2_Y, 10, 34, 58, 56, 0.06, d, { roofMat: 'white', pinnacleCorners: true });
  addGothicHall(b, -104, TIER2_Y, -68, 34, 68, 62, -0.06, d, { roofMat: 'slate', pinnacleCorners: true });
  b.white.box(-84, TIER2_Y, 68, 38, 48, 38, 0.10, [1, 1, 1], false, { noBottom: true });
  b.gold.pointedDome(-84, 68, TIER2_Y + 48, 20, 30, d === 0 ? 12 : 8, d === 0 ? 6 : 4);
  if (d <= 1) b.gold.pyramid(-84, 68, TIER2_Y + 78, TIER2_Y + 94, 2.4, 0, 4, 0);
  // Two soaring asymmetric West Abbey spires (clear of abbey roofs)
  addGothicTower(b, -128, TIER2_Y, 44, 19, 114, 58, 0.08, d, { tiers: 3, goldTip: true });
  addGothicTower(b, -138, TIER2_Y, -26, 16, 94, 48, 0, d, { tiers: 2 });

  // Mid-East upper chapels & spires framing the central stair (clean >= 7 m spacing from Cathedral East tower & Tier 2 rim)
  addGothicHall(b, 50, TIER2_Y, 54, 26, 52, 46, -0.04, d, { roofMat: 'white', pinnacleCorners: true });
  addGothicHall(b, 68, TIER2_Y, -10, 22, 58, 38, 0, d, { roofMat: 'slate', pinnacleCorners: true });
  addGothicTower(b, 76, TIER2_Y, 72, 16, 102, 50, 0, d, { tiers: 3 });
  addGothicTower(b, 76, TIER2_Y, -82, 18, 120, 58, 0, d, { tiers: 3, goldTip: true });

  // Elevated Gothic flying skybridges linking Tier 2 wings cleanly to the Tier 3 plinth face (no overlap inside Tier 3!)
  if (d <= 1) {
    // Tier 3 West wall is at x = -69 -> West skybridge spans [-95..-69] (center -82, width 26)
    b.white.box(-82, TIER2_Y + 30, -18, 26, 8, 10, 0, [1, 1, 1], false, { noBottom: true });
    b.white.pointedArchHeader(-82, -18, TIER2_Y + 14, TIER2_Y + 28, TIER2_Y + 30, 26, 18, 10, 0, 3);
    // Tier 3 East wall is at x = +57 -> East skybridge spans [+57..+81] (center +69, width 24)
    b.white.box(69, TIER2_Y + 30, -48, 24, 8, 10, 0, [1, 1, 1], false, { noBottom: true });
    b.white.pointedArchHeader(69, -48, TIER2_Y + 14, TIER2_Y + 28, TIER2_Y + 30, 24, 16, 10, 0, 3);
  }
  if (colliders) {
    colliders.push(
      { kind: 'box', name: 'west_abbey_south', x: -98, y: TIER2_Y + 29, z: 10, halfW: 17, halfH: 29, halfD: 28, rotationY: 0.06 },
      { kind: 'box', name: 'west_abbey_north', x: -104, y: TIER2_Y + 34, z: -68, halfW: 17, halfH: 34, halfD: 31, rotationY: -0.06 },
      { kind: 'box', name: 'west_dome_base', x: -84, y: TIER2_Y + 24, z: 68, halfW: 19, halfH: 24, halfD: 19, rotationY: 0.10 },
      { kind: 'box', name: 'mid_east_chapel', x: 50, y: TIER2_Y + 26, z: 54, halfW: 15, halfH: 26, halfD: 27, rotationY: -0.06 },
      { kind: 'box', name: 'mid_east_tower', x: 86, y: TIER2_Y + 51, z: 82, halfW: 8.5, halfH: 51, halfD: 8.5, rotationY: -0.08 },
    );
  }

  // ========================================================================= 5. CENTRAL CATHEDRAL & OVERWHELMING BELFRY SPIRE
  const cx = -6;
  const cz = -82;

  // Grand Sanctum Stair 2 -> 3 balustrades & ceremonial pinnacle posts (posts centered on balustrade & wider by 1.8 m -> 0.9 m overhang)
  if (d === 0) {
    for (const side of [-1, 1] as const) {
      b.white.stairWedge(cx + side * 16.4, TIER2_Y + 5, 50, cx + side * 16.4, TIER3_Y + 5, -11, 3.4, TIER2_Y);
      for (const sz of [46, 26, 6, -10]) {
        const py = TIER2_Y + ((50 - sz) / 61) * (TIER3_Y - TIER2_Y);
        b.white.box(cx + side * 16.4, py, sz, 5.2, 12, 5.2, 0, [1, 1, 1], false, { noBottom: true });
        b.white.pyramid(cx + side * 16.4, sz, py + 12, py + 21, 3.2, 0, 4, 0);
      }
    }
  }

  // Main Cathedral Nave (50 m W x 122 m L, walls y = 46 -> 138 m [92 m tall!])
  // Roof is split into clean South nave segment (z in [-63..-21]) and North choir segment (z in [-143..-105])
  // flanking the 50 x 42 m Crossing Tower massif (z in [-105..-63]): authentic Gothic crossing & ZERO roof/wall overlap!
  const naveW = 50;
  const naveH = 92;
  const naveL = 122;
  b.white.box(cx, TIER3_Y, cz, naveW, naveH, naveL, 0, [1.0, 1.0, 1.0], false, { noBottom: true, noTop: true });
  // South nave gable roof (z = -63..-21, length 42 m) & North choir gable roof (z = -143..-105, length 38 m)
  b.slate.gableRoof(cx, TIER3_Y + naveH, -42, naveW, 42, 42, 0, [0.97, 0.98, 1.0]);
  b.slate.gableRoof(cx, TIER3_Y + naveH, -124, naveW, 42, 38, 0, [0.97, 0.98, 1.0]);
  if (d === 0) {
    b.gold.box(cx, TIER3_Y + naveH + 42.0, -42, 2.2, 3.0, 42, 0, [1, 0.96, 0.88], false, { noBottom: true });
    b.gold.box(cx, TIER3_Y + naveH + 42.0, -124, 2.2, 3.0, 38, 0, [1, 0.96, 0.88], false, { noBottom: true });
  }

  // Side aisles cleanly split around the Transept wings (South bay z=-63..-25, North bay z=-139..-105) so shed roofs never clip Transept!
  for (const side of [-1, 1] as const) {
    const innerX = cx + side * (naveW * 0.5);
    const outerX = cx + side * (naveW * 0.5 + 16);
    const midX = (innerX + outerX) * 0.5;
    for (const [bayZ, bayL] of [[-44, 38], [-122, 34]] as const) {
      b.white.box(midX, TIER3_Y, bayZ, 16, 46, bayL, 0, [0.97, 0.97, 1.0], false, { noBottom: true, noTop: d <= 1 });
      if (d <= 1) {
        b.slate.shedRoof(innerX, outerX, TIER3_Y + 60, TIER3_Y + 46, bayZ, bayL, [0.97, 0.98, 1.0]);
      }
    }
  }

  // Cruciform Transept built as two clean East & West wings outside the Nave walls (zero roof-to-roof diagonal Z-fighting!)
  for (const side of [-1, 1] as const) {
    const wingW = 34; // spans from nave wall (cx +- 25) out to cx +- 59 (total transept span 118 m)
    const wx = cx + side * (naveW * 0.5 + wingW * 0.5);
    b.white.box(wx, TIER3_Y, cz - 2, wingW, 86, 42, 0, [0.99, 0.99, 1.0], false, { noBottom: true, noTop: true });
    b.slate.gableRoof(wx, TIER3_Y + 86, cz - 2, 42, 34, wingW, Math.PI * 0.5, [0.97, 0.98, 1.0]);
    if (d === 0) {
      b.gold.box(wx, TIER3_Y + 120.0, cz - 2, wingW, 2.6, 2.0, 0, [1, 0.96, 0.88], false, { noBottom: true });
    }
  }

  // Tall recessed Gothic nave clerestory windows & grand South pointed portal facade
  const facadeZ = cz + naveL * 0.5;
  // Grand South Entrance Portal porch: deep 14 m projecting portico so front face clears nave wall by >= 7 m
  if (d === 0) {
    b.recess.wallPanel(cx, TIER3_Y, facadeZ, 20, 38, 0.9, 0);
  }
  b.white.pointedArchHeader(cx, facadeZ + 7.0, TIER3_Y + 18, TIER3_Y + 42, TIER3_Y + 52, 34, 20, 14.0, 0, d === 0 ? 5 : 3);
  b.white.gableRoof(cx, TIER3_Y + 52, facadeZ + 7.0, 34, 34, 14.0, 0, [1.0, 1.0, 1.0]);
  if (d === 0) {
    // Grand Cathedral South Facade: Carved Gothic Rose Window (radius 8.8 m!) + flanking tall pointed lancets
    addGothicRoseWindow(b, cx, TIER3_Y + 96, facadeZ, 8.8, 0);
    addGothicLancetWindow(b, cx - 15.5, TIER3_Y + 64, facadeZ, 5.2, 24, 0, 0.46);
    addGothicLancetWindow(b, cx + 15.5, TIER3_Y + 64, facadeZ, 5.2, 24, 0, 0.46);
    // Decorative stepped gallery cornice & glowing rune frieze over the Grand Portal porch
    b.white.box(cx, TIER3_Y + 51.0, facadeZ + 7.2, 36.4, 1.8, 15.6, 0, [1.0, 1.0, 1.0]);
    b.gold.wallPanel(cx, TIER3_Y + 52.8, facadeZ + 14.0, 32, 1.0, 1.1, 0, [1.0, 0.96, 0.86]);
    b.rune.wallPanel(cx, TIER3_Y + 54.4, facadeZ + 14.0, 22, 1.8, 0.85, 0);
    // Clerestory tall pointed Gothic lancets positioned BETWEEN the flying buttress bays
    for (const side of [-1, 1] as const) {
      const fRot = side > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
      for (const lz of [-127, -112, -48, -32]) {
        addGothicLancetWindow(b, cx + side * (naveW * 0.5), TIER3_Y + 52, lz, 6.4, 34, fRot, 0.46);
      }
    }
    // Transept East & West facades: giant carved Gothic Rose Window + twin lower pointed lancets
    for (const side of [-1, 1] as const) {
      const tRot = side > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
      addGothicRoseWindow(b, cx + side * 59, TIER3_Y + 66, cz - 2, 7.2, tRot);
      addGothicLancetWindow(b, cx + side * 59, TIER3_Y + 26, cz - 10, 5.4, 24, tRot, 0.46);
      addGothicLancetWindow(b, cx + side * 59, TIER3_Y + 26, cz + 6, 5.4, 24, tRot, 0.46);
    }
  }

  // North Apse sanctuary + Gold Dome #3 (clear of nave rear wall by >= 6 m)
  b.white.box(cx, TIER3_Y, cz - 82, 34, 62, 28, 0, [1, 1, 1], false, { noBottom: true });
  b.gold.pointedDome(cx, cz - 82, TIER3_Y + 62, 15, 25, d === 0 ? 12 : 8, d === 0 ? 5 : 4);

  // Asymmetric Twin Gothic Facade Towers (West +246 m, East +228 m; offset cleanly at cx +- 42 -> >= 5 m from nave wall)
  addGothicTower(b, cx - 42, TIER3_Y, facadeZ + 2, 24, 134, 66, 0, d, { tiers: 3, goldTip: true });
  addGothicTower(b, cx + 42, TIER3_Y, facadeZ + 2, 23, 120, 62, 0, d, { tiers: 3, goldTip: true });

  // Double-Tier Flying Buttresses marching along both sides of the Nave (outer piers at cx +- 53 -> clear side aisles cx +- 41 by 9 m!)
  const buttressZs = [-134, -120, -54, -42];
  for (const side of [-1, 1] as const) {
    for (let i = 0; i < buttressZs.length; i++) {
      if (d === 2 && i % 2 === 1) continue;
      addFlyingButtress(b, cx + side * (naveW * 0.5), TIER3_Y, buttressZs[i], side, naveH, 28, d);
    }
  }

  // OVERWHELMING CENTRAL BELFRY / GRAND NGHỊCH THIÊN SPIRE (`y = 46 -> +348 m`, towering over everything!)
  const spX = cx;
  const spZ = cz - 2;
  // Base crossing massif flush with Nave (50 m) x Transept (42 m) intersection — zero diagonal roof intersection!
  b.white.box(spX, TIER3_Y + naveH, spZ, naveW, 68, 42, 0, [1.0, 1.0, 1.0], false, { noBottom: true });
  // 4 tall Gothic corner pinnacles rising cleanly from the outer corners of the crossing deck (clear of central belfry pilasters by >= 2.6 m!)
  if (d <= 1) {
    for (const sx of [-1, 1] as const) {
      for (const sz of [-1, 1] as const) {
        b.white.box(spX + sx * 24.5, TIER3_Y + naveH + 68, spZ + sz * 20.5, 6.0, 44, 6.0, 0, [1.0, 1.0, 1.0], false, { noBottom: true });
        b.white.pyramid(spX + sx * 24.5, spZ + sz * 20.5, TIER3_Y + naveH + 112, TIER3_Y + naveH + 148, 4.4, 0, 4, 0, [1.0, 1.0, 1.0]);
      }
    }
  }
  // Upper stepped Gothic belfry & lantern rising sharply to +348 m (inspired by `upf78ydl55l51.jpg`'s soaring white needle!)
  addGothicTower(b, spX, TIER3_Y + naveH + 68, spZ, 28, 108, 34, 0, d, { tiers: 3, goldTip: true, goldBand: true });
  // Signature asymmetric Gothic crown blades / needle cluster rising beside the upper belfry (LOD0 only; clear of tower walls)
  if (d === 0) {
    b.white.pyramid(spX + 18, spZ + 14, TIER3_Y + naveH + 68, TIER3_Y + 286, 4.4, 0, 4, 0.25, [1.0, 1.0, 1.0]);
    b.white.pyramid(spX - 17, spZ - 13, TIER3_Y + naveH + 68, TIER3_Y + 270, 4.2, 0, 4, -0.2, [1.0, 1.0, 1.0]);
    b.gold.pyramid(spX, spZ, TIER3_Y + 286, TIER3_Y + 304, 3.0, 0, 4, 0, [1.0, 0.98, 0.90]);
    // Aged-metal celestial spire cross & glowing rune lantern collar around the high crossing tower
    b.metal.box(spX, TIER3_Y + 304, spZ, 1.6, 12, 1.6, 0);
    b.metal.box(spX, TIER3_Y + 310, spZ, 8.0, 1.6, 1.6, 0);
    b.rune.box(spX, TIER3_Y + naveH + 62, spZ, naveW + 2.6, 3.2, 42 + 2.6, 0);
  }

  // ========================================================================= 6. CLIFF-CLINGING GOTHIC ARCHITECTURE
  buildCliffClingingArchitecture(b, d);

  if (colliders) {
    colliders.push(
      { kind: 'box', name: 'cathedral_nave', x: cx, y: TIER3_Y + 38, z: cz, halfW: 36, halfH: 38, halfD: 59, rotationY: 0 },
      { kind: 'box', name: 'cathedral_transept', x: cx, y: TIER3_Y + 36, z: cz - 2, halfW: 54, halfH: 36, halfD: 19, rotationY: 0 },
    );
  }
}

// ----------------------------------------------------------------------------------------- seeded asymmetric satellites

/**
 * Seeded, clustered asymmetric satellite rock fragments:
 *  - First places the 5 major chain-anchored satellite islands from `CITADEL_MAJOR_SATELLITES` so
 *    runtime stone chains lock physically to their exact cliff & shard endpoints;
 *  - Then scatters remaining smaller drifting shards around 4 asymmetric clusters.
 */
function buildSeededSatellites(count: number, rockSegs: number, detail: 0 | 1 | 2): MeshPart[] {
  const rock = new Builder();
  const ruin = new Builder();
  const rng = new SeededRNG(20260702);

  const placedSat: Array<{ x: number; z: number; r: number }> = [];

  // 1. Place the 5 deterministic chain-linked major satellite shards
  for (let i = 0; i < Math.min(count, CITADEL_MAJOR_SATELLITES.length); i++) {
    const s = CITADEL_MAJOR_SATELLITES[i];
    placedSat.push({ x: s.x, z: s.z, r: s.rad });
    const segs = Math.max(7, rockSegs);
    rock.mountainRoot(s.x, s.z, s.topY, s.topY - s.depth, s.rad, s.rad * 0.92, segs, 5, 1100 + i * 41, (i % 2 === 0 ? 6 : -6), 4, true);
    if (s.hasRuin && detail === 0) {
      ruin.box(s.x, s.topY + 3, s.z, s.rad * 0.48, s.rad * 0.62, s.rad * 0.40, i * 0.7, [0.96, 0.96, 1.0], false, { noBottom: true });
      ruin.pyramid(s.x + s.rad * 0.12, s.z, s.topY + 3 + s.rad * 0.62, s.topY + 3 + s.rad * 1.28, s.rad * 0.22, 0, 4, i * 0.7, [0.99, 0.99, 1.0]);
    }
  }

  // 2. Scatter smaller irregular companion shards in 4 asymmetric clusters
  const clusters: readonly { angDeg: number; dist: number; yBase: number; spread: number }[] = [
    { angDeg: 138, dist: 332, yBase: -38, spread: 52 },
    { angDeg: 22, dist: 348, yBase: -74, spread: 56 },
    { angDeg: 228, dist: 338, yBase: -18, spread: 52 },
    { angDeg: 322, dist: 356, yBase: -108, spread: 58 },
  ];

  for (let i = CITADEL_MAJOR_SATELLITES.length; i < count; i++) {
    const cl = clusters[i % clusters.length];
    let cx = 0;
    let cz = 0;
    let topY = 0;
    const rad = rng.range(9, 17);
    let ok = false;
    for (let attempt = 0; attempt < 16; attempt++) {
      const ang = ((cl.angDeg + rng.range(-28, 28)) * Math.PI) / 180;
      const dist = cl.dist + rng.range(-cl.spread * 0.35, cl.spread * 1.15);
      cx = Math.cos(ang) * dist;
      cz = Math.sin(ang) * dist;
      topY = cl.yBase + rng.range(-48, 42);
      if (!placedSat.some((s) => Math.hypot(s.x - cx, s.z - cz) < s.r + rad + 12)) {
        ok = true;
        break;
      }
    }
    if (!ok) continue;
    placedSat.push({ x: cx, z: cz, r: rad });
    const depth = rad * rng.range(1.9, 3.0);
    const segs = Math.max(5, rockSegs - 2);
    rock.mountainRoot(cx, cz, topY, topY - depth, rad, rad * rng.range(0.76, 1.22), segs, 3, 1200 + i * 37, rng.range(-7, 7), rng.range(-7, 7), true);
  }

  const parts: MeshPart[] = [rock.part('DECOR_satellites_rock', MAT_UNDER_ROCK)];
  if (ruin.idx.length > 0) parts.push(ruin.part('DECOR_satellites_ruin', MAT_WHITE_STONE));
  return parts;
}

// ----------------------------------------------------------------------------------------------- entry point

export function buildCitadelBlockout(): CitadelSourceModel {
  // Phase 7C rev2: only 2 LODs needed (citadel is ONLY viewed inside the Mana Cloud Shell, max ~1050 m).
  const lodSpecs: CitadelLodSpec[] = [
    { rimSegs: 72, mainRings: 14, rootSegs: 12, rootRings: 8, minorSpireCount: 28, satelliteCount: 24, detailLevel: 0 },
    { rimSegs: 40, mainRings: 9, rootSegs: 8, rootRings: 5, minorSpireCount: 14, satelliteCount: 14, detailLevel: 1 },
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
      metal: new Builder(),
      rune: new Builder(),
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
    if (arch.metal.idx.length > 0) parts.push(arch.metal.part('DECOR_gothic_metal', MAT_AGED_METAL));
    if (arch.rune.idx.length > 0) parts.push(arch.rune.part('DECOR_gothic_rune', MAT_RUNE_GLOW));
    if (spec.satelliteCount > 0) parts.push(...buildSeededSatellites(spec.satelliteCount, spec.rootSegs - 2, spec.detailLevel));
    return parts;
  });

  const walkBuilder = new Builder();
  buildWalkableStructure(walkBuilder, null, lodSpecs[0], true);
  const walk = new Map<string, MeshPart[]>([['main', [walkBuilder.part('citadel_walk', MAT_DECK_STONE)]]]);

  return { lods, walk, colliders };
}
