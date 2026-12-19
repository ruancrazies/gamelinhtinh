/**
 * Phase 7B — Block-out generator for Nghịch Thiên thành (floating citadel, ~480 m wide).
 *
 * Proportions & silhouette derived from `docs/phase7_reference/`:
 *  - Double-diamond / inverted-spire silhouette (~480 m W x ~528 m L x ~423 m H):
 *    deep faceted inverted-cone rock underside with 14 hanging stalactite spires (`y = 0 .. -225 m`)
 *    + 3-tier ascending acropolis (`y = 0 / +20 / +42 m`) crowned by a central citadel spire (`y = +198 m`).
 *  - Tier 1 (Outer Bailey, `y = 0`, 480 x 430 m): polygonal outer curtain wall + 10 corner watchtowers,
 *    South Main Gate with twin 90 m gate towers, 54 m Stone Bridge to a cantilevered South Forecourt rock
 *    outcrop, and terraced flanking wings.
 *  - Tier 2 (Inner Bailey, `y = +20 m`, 284 x 256 m): reached by a wide South Grand Stair (19.6 deg) plus
 *    East/West ramps, ringed by 4 tall guardian towers (`y = +126..138 m`) around a central circular plaza.
 *  - Tier 3 (Imperial Sanctum, `y = +42 m`, north-centre): reached by a Grand Sanctum Stair (20.8 deg),
 *    holding the cruciform Cathedral/Throne Hall with flying buttresses, twin facade spires (`y = +162 m`),
 *    and the main Nghịch Thiên central spire (`y = +198 m`).
 *  - 8 small satellite floating rocks (`DECOR_satellites`) around the lower rim.
 *
 * Geometry is grouped by material (only 6 draw calls at LOD0/LOD1, 5 at LOD2).
 * Walkable decks, ramps and underside rock form the solid/walk layer; walls, towers and roofs use `DECOR_`
 * (drawn, shadow-casting and imposter-baked normally) plus explicit box/cylinder colliders so portals stay passable.
 */
import type { LocalCollider } from '../../src/shared/meshLandmarks.ts';
import { computeFlatNormals, type MeshPart, type PbrMaterial } from './glb.ts';

export interface CitadelSourceModel {
  readonly lods: MeshPart[][];
  readonly walk: Map<string, MeshPart[]>;
  readonly colliders: LocalCollider[];
}

// ----------------------------------------------------------------------------------------------- materials

const MAT_UNDER_ROCK: PbrMaterial = { name: 'citadel_under_rock', baseColor: [0.27, 0.26, 0.29], roughness: 0.94, metalness: 0.0 };
const MAT_DECK_STONE: PbrMaterial = { name: 'citadel_deck_stone', baseColor: [0.56, 0.54, 0.50], roughness: 0.88, metalness: 0.0 };
const MAT_WALL_STONE: PbrMaterial = { name: 'citadel_wall_stone', baseColor: [0.68, 0.66, 0.62], roughness: 0.82, metalness: 0.0 };
const MAT_DARK_TRIM: PbrMaterial = { name: 'citadel_dark_trim', baseColor: [0.34, 0.34, 0.38], roughness: 0.84, metalness: 0.1 };
const MAT_GOLD_ROOF: PbrMaterial = { name: 'citadel_gold_roof', baseColor: [0.76, 0.60, 0.28], roughness: 0.42, metalness: 0.55 };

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
    v += noise2(x * f, z * f, s + o * 19) * amp;
    amp *= 0.5;
    f *= 2.03;
  }
  return v;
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

  /** Axis-aligned or Y-rotated closed box centred at (cx, y0 + h/2, cz). */
  box(cx: number, y0: number, cz: number, w: number, h: number, d: number, rotY = 0, shade: RGB = [1, 1, 1], topOnly = false): void {
    const hw = w * 0.5;
    const hd = d * 0.5;
    const y1 = y0 + h;
    const c = Math.cos(rotY);
    const s = Math.sin(rotY);
    const pt = (lx: number, y: number, lz: number, col: RGB): number =>
      this.v(cx + lx * c + lz * s, y, cz - lx * s + lz * c, col);

    const topCol: RGB = [Math.min(1, shade[0] * 1.04), Math.min(1, shade[1] * 1.04), Math.min(1, shade[2] * 1.04)];
    const sideCol: RGB = [shade[0] * 0.92, shade[1] * 0.92, shade[2] * 0.94];
    const botCol: RGB = [shade[0] * 0.75, shade[1] * 0.75, shade[2] * 0.78];

    // Top face (CCW when viewed from +Y)
    const t0 = pt(-hw, y1, -hd, topCol);
    const t1 = pt(-hw, y1, hd, topCol);
    const t2 = pt(hw, y1, hd, topCol);
    const t3 = pt(hw, y1, -hd, topCol);
    this.quad(t0, t1, t2, t3);
    if (topOnly) return;

    // Bottom face
    const b0 = pt(-hw, y0, -hd, botCol);
    const b1 = pt(hw, y0, -hd, botCol);
    const b2 = pt(hw, y0, hd, botCol);
    const b3 = pt(-hw, y0, hd, botCol);
    this.quad(b0, b1, b2, b3);

    // 4 sides (separate vertices so flat normals stay crisp)
    const side = (x0: number, z0: number, x1: number, z1: number): void => {
      const p0 = pt(x0, y0, z0, sideCol);
      const p1 = pt(x1, y0, z1, sideCol);
      const p2 = pt(x1, y1, z1, sideCol);
      const p3 = pt(x0, y1, z0, sideCol);
      this.quad(p0, p1, p2, p3);
    };
    side(-hw, hd, hw, hd); // +Z
    side(hw, hd, hw, -hd); // +X
    side(hw, -hd, -hw, -hd); // -Z
    side(-hw, -hd, -hw, hd); // -X
  }

  /** Sloped ramp prism between (x0, y0, z0) and (x1, y1, z1) with full width `width` and vertical thickness `thick`. */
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
    // Right perpendicular in XZ when facing (dx, dz): (-dz, dx) / len
    const rx = (-dz / len) * (width * 0.5);
    const rz = (dx / len) * (width * 0.5);
    const tc: RGB = [shade[0] * 1.02, shade[1] * 1.02, shade[2] * 1.02];
    const sc: RGB = [shade[0] * 0.86, shade[1] * 0.86, shade[2] * 0.88];

    const a0 = this.v(x0 - rx, y0, z0 - rz, tc);
    const a1 = this.v(x0 + rx, y0, z0 + rz, tc);
    const b1 = this.v(x1 + rx, y1, z1 + rz, tc);
    const b0 = this.v(x1 - rx, y1, z1 - rz, tc);
    // Outward normal points +Y (upward): (a1 - a0) x (b0 - a0) -> +Y
    this.quad(a0, a1, b1, b0);
    if (topOnly) return;

    const da0 = this.v(x0 - rx, y0 - thick, z0 - rz, sc);
    const da1 = this.v(x0 + rx, y0 - thick, z0 + rz, sc);
    const db1 = this.v(x1 + rx, y1 - thick, z1 + rz, sc);
    const db0 = this.v(x1 - rx, y1 - thick, z1 - rz, sc);
    this.quad(da0, db0, db1, da1); // bottom (-Y)
    this.quad(a0, b0, db0, da0); // left side (-right)
    this.quad(a1, da1, db1, b1); // right side (+right)
    this.quad(a0, da0, da1, a1); // start cap (-dir)
    this.quad(b0, b1, db1, db0); // end cap (+dir)
  }

  /** Polygonal prism / frustum along Y from `y0` (radius `r0`) to `y1` (radius `r1`). `r1 = 0` makes a spire cone. */
  frustum(
    cx: number, cz: number,
    y0: number, y1: number,
    r0: number, r1: number,
    segs: number,
    rotOffset = 0,
    shade: RGB = [1, 1, 1],
    capBottom = false,
  ): void {
    const bot: number[] = [];
    const top: number[] = [];
    const botCol: RGB = [shade[0] * 0.88, shade[1] * 0.88, shade[2] * 0.90];
    const topCol: RGB = [Math.min(1, shade[0] * 1.05), Math.min(1, shade[1] * 1.05), Math.min(1, shade[2] * 1.05)];
    for (let i = 0; i < segs; i++) {
      const a = rotOffset + (i / segs) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      bot.push(this.v(cx + ca * r0, y0, cz + sa * r0, botCol));
      if (r1 > 1e-4) top.push(this.v(cx + ca * r1, y1, cz + sa * r1, topCol));
    }
    if (r1 <= 1e-4) {
      const apex = this.v(cx, y1, cz, topCol);
      for (let i = 0; i < segs; i++) {
        const j = (i + 1) % segs;
        this.tri(bot[i], apex, bot[j]);
      }
    } else {
      for (let i = 0; i < segs; i++) {
        const j = (i + 1) % segs;
        this.quad(bot[i], top[i], top[j], bot[j]);
      }
      const cap = this.v(cx, y1, cz, topCol);
      for (let i = 0; i < segs; i++) this.tri(top[i], cap, top[(i + 1) % segs]);
    }
    if (capBottom && r0 > 1e-4) {
      const bc = this.v(cx, y0, cz, [shade[0] * 0.72, shade[1] * 0.72, shade[2] * 0.75]);
      for (let i = 0; i < segs; i++) this.tri(bot[(i + 1) % segs], bc, bot[i]);
    }
  }

  /** Hanging inverted rock spire (stalactite) from `yTop` (radius `rTop`) down to point `(cx, yTip, cz)`. */
  stalactite(cx: number, cz: number, yTop: number, yTip: number, rTop: number, segs: number, rings: number, seed: number): void {
    const rows: number[][] = [];
    for (let k = 0; k < rings; k++) {
      const f = 1 - k / rings; // 1 at top -> >0 near tip
      const y = yTip + (yTop - yTip) * Math.pow(f, 0.72);
      const row: number[] = [];
      for (let i = 0; i < segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const jitter = 0.82 + 0.34 * (0.5 + 0.5 * fbm(Math.cos(a) * 2.2 + seed, Math.sin(a) * 2.2 + k * 0.7, seed));
        const r = rTop * Math.pow(f, 0.88) * jitter;
        const s = 0.76 + 0.24 * f;
        row.push(this.v(cx + Math.cos(a) * r, y, cz + Math.sin(a) * r, [s, s * 0.98, s * 1.03]));
      }
      rows.push(row);
    }
    const tip = this.v(cx, yTip, cz, [0.68, 0.68, 0.72]);
    // Outer wall (pointing outward & slightly downward)
    for (let r = 1; r < rows.length; r++) {
      for (let i = 0; i < segs; i++) {
        const j = (i + 1) % segs;
        this.quad(rows[r - 1][i], rows[r - 1][j], rows[r][j], rows[r][i]);
      }
    }
    const last = rows[rows.length - 1];
    for (let i = 0; i < segs; i++) this.tri(last[i], last[(i + 1) % segs], tip);
  }

  /** Pitched gable roof along local Z (length `d`, width `w`, ridge height `h`, base at `y0`). */
  gableRoof(cx: number, y0: number, cz: number, w: number, h: number, d: number, rotY = 0, shade: RGB = [1, 1, 1]): void {
    const hw = w * 0.5;
    const hd = d * 0.5;
    const c = Math.cos(rotY);
    const s = Math.sin(rotY);
    const pt = (lx: number, y: number, lz: number, col: RGB): number =>
      this.v(cx + lx * c + lz * s, y, cz - lx * s + lz * c, col);
    const sCol: RGB = [shade[0] * 0.96, shade[1] * 0.96, shade[2] * 0.94];
    const gCol: RGB = [shade[0] * 0.85, shade[1] * 0.85, shade[2] * 0.85];

    // +X slope
    this.quad(pt(hw, y0, -hd, sCol), pt(0, y0 + h, -hd, sCol), pt(0, y0 + h, hd, sCol), pt(hw, y0, hd, sCol));
    // -X slope
    this.quad(pt(-hw, y0, hd, sCol), pt(0, y0 + h, hd, sCol), pt(0, y0 + h, -hd, sCol), pt(-hw, y0, -hd, sCol));
    // +Z gable
    this.tri(pt(-hw, y0, hd, gCol), pt(hw, y0, hd, gCol), pt(0, y0 + h, hd, gCol));
    // -Z gable
    this.tri(pt(hw, y0, -hd, gCol), pt(-hw, y0, -hd, gCol), pt(0, y0 + h, -hd, gCol));
  }

  part(name: string, material: PbrMaterial): MeshPart {
    const positions = Float32Array.from(this.pos);
    const indices = Uint32Array.from(this.idx);
    const normals = new Float32Array(positions.length);
    computeFlatNormals(positions, indices, normals);
    return { name, positions, normals, colors: Float32Array.from(this.col), indices, material };
  }
}

// ----------------------------------------------------------------------------------------- citadel geometry

interface CitadelLodSpec {
  readonly rimSegs: number;
  readonly underRings: number;
  readonly stalactiteCount: number;
  readonly stalactiteSegs: number;
  readonly stalactiteRings: number;
  readonly towerSegs: number;
  readonly includeWings: boolean;
  readonly includeButtresses: boolean;
  readonly includeFineTrim: boolean;
  readonly satelliteCount: number;
}

const TIER1_RX = 240; // 480 m wide (East-West)
const TIER1_RZ = 212; // 424 m North-South (+ South bridge & forecourt -> ~526 m total)
const TIER1_Y = 0;
const TIER2_Y = 20;
const TIER2_CX = 0;
const TIER2_CZ = -10;
const TIER2_RX = 142;
const TIER2_RZ = 128;
const TIER3_Y = 42;
const TIER3_CX = 0;
const TIER3_CZ = -64;
const TIER3_W = 116;
const TIER3_D = 118;

/** Organic faceted outline radius of the main floating island at angle `a` (0 = +X, pi/2 = +Z South). */
function outerRadius(a: number): number {
  const c = Math.cos(a);
  const s = Math.sin(a);
  const p = 2.6;
  const base = 1 / Math.pow(Math.pow(Math.abs(c) / TIER1_RX, p) + Math.pow(Math.abs(s) / TIER1_RZ, p), 1 / p);
  return base * (1 + 0.045 * noise2(c * 2.1 + 4, s * 2.1 - 2, 107));
}

function tier2Radius(a: number): number {
  const c = Math.cos(a);
  const s = Math.sin(a);
  const p = 2.8;
  return 1 / Math.pow(Math.pow(Math.abs(c) / TIER2_RX, p) + Math.pow(Math.abs(s) / TIER2_RZ, p), 1 / p);
}

/** Builds a flat polygonal disc at `y` (top face only for walk layer, or with vertical cliff skirt down to `yBot`). */
function addTerraceDisc(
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
  const skirtTop: number[] = [];
  const skirtBot: number[] = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const r = radiusFn(a);
    const x = cx + Math.cos(a) * r;
    const z = cz + Math.sin(a) * r;
    const s = 0.94 + 0.09 * fbm(x * 0.015, z * 0.015, 33, 2);
    ring.push(deck.v(x, yTop, z, [shade[0] * s, shade[1] * s, shade[2] * s]));
    if (skirt) {
      skirtTop.push(skirt.v(x, yTop, z, [0.92, 0.91, 0.90]));
      skirtBot.push(skirt.v(x, yBot, z, [0.76, 0.75, 0.78]));
    }
  }
  for (let i = 0; i < segs; i++) {
    const j = (i + 1) % segs;
    deck.tri(centre, ring[j], ring[i]);
    if (skirt) skirt.quad(skirtTop[i], skirtTop[j], skirtBot[j], skirtBot[i]);
  }
}

/** Inverted faceted rocky cone underside + 14 hanging stalactite spires + South forecourt rock outcrop. */
function buildUnderside(rock: Builder, spec: CitadelLodSpec): void {
  const segs = spec.rimSegs;
  const rows: number[][] = [];
  const lipY = -26;
  const tipY = -225;

  const rimRow: number[] = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const r = outerRadius(a);
    rimRow.push(rock.v(Math.cos(a) * r, TIER1_Y, Math.sin(a) * r, [0.95, 0.94, 0.96]));
  }
  rows.push(rimRow);

  for (let k = 0; k < spec.underRings; k++) {
    const f = 1 - k / spec.underRings; // 1 at rim lip -> >0 near tip
    const row: number[] = [];
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      // Angular vertical rock flutes + craggy strata ledges
      const flute = 1 + 0.11 * Math.sin(a * 9 + 0.7) * (1 - f * 0.5) + 0.08 * fbm(ca * 2.6 + k * 0.55, sa * 2.6, 211);
      const rScale = k === 0 ? 1.01 : Math.pow(f, 0.92) * flute;
      const rr = outerRadius(a) * rScale;
      const yBase = tipY + (lipY - tipY) * Math.pow(f, 0.62);
      const y = k === 0 ? lipY : yBase + 11 * fbm(ca * 2.3 + k, sa * 2.3, 223);
      const strata = 0.72 + 0.28 * (0.5 + 0.5 * Math.sin(y * 0.09 + fbm(ca * 2, sa * 2, 241) * 2.2));
      row.push(rock.v(ca * rr, y, sa * rr - (1 - f) * 10, [strata, strata * 0.98, strata * 1.04]));
    }
    rows.push(row);
  }
  const tip = rock.v(0, tipY - 6, -10, [0.64, 0.64, 0.70]);
  for (let r = 1; r < rows.length; r++) {
    for (let i = 0; i < segs; i++) {
      const j = (i + 1) % segs;
      rock.quad(rows[r - 1][i], rows[r - 1][j], rows[r][j], rows[r][i]);
    }
  }
  const last = rows[rows.length - 1];
  for (let i = 0; i < segs; i++) rock.tri(last[i], last[(i + 1) % segs], tip);

  // Hanging stalactite spires breaking up the underside silhouette
  const stalactites: readonly [number, number, number, number][] = [
    // [angleDeg, radiusFrac, radiusM, tipY]
    [18, 0.62, 26, -162], [48, 0.72, 22, -138], [82, 0.52, 28, -172],
    [118, 0.68, 24, -148], [150, 0.58, 29, -176], [186, 0.70, 23, -142],
    [215, 0.55, 27, -168], [248, 0.68, 24, -146], [282, 0.56, 30, -182],
    [315, 0.70, 22, -136], [344, 0.54, 26, -166],
    [102, 0.34, 34, -195], [230, 0.36, 32, -190], [330, 0.35, 30, -188],
  ];
  for (let i = 0; i < Math.min(spec.stalactiteCount, stalactites.length); i++) {
    const [deg, rf, rad, stTip] = stalactites[i];
    const a = (deg * Math.PI) / 180;
    const dist = outerRadius(a) * rf;
    rock.stalactite(Math.cos(a) * dist, Math.sin(a) * dist, -20, stTip, rad, spec.stalactiteSegs, spec.stalactiteRings, 301 + i * 17);
  }

  // Cantilevered rock spire supporting the South Forecourt Plaza (sits cleanly beneath y = -7 m slab base)
  rock.stalactite(0, 289, TIER1_Y - 7, -98, 28, Math.max(8, spec.stalactiteSegs + 2), spec.stalactiteRings + 1, 511);
}

/** Builds the walkable & solid decks + staircases/bridges shared between visual LODs and the `.walk.bin` layer. */
function buildWalkableStructure(deck: Builder, rock: Builder | null, spec: CitadelLodSpec, topOnly: boolean): void {
  // 1. Tier 1 outer deck (y = 0)
  addTerraceDisc(deck, null, 0, 0, TIER1_Y, TIER1_Y - 12, outerRadius, spec.rimSegs, [0.96, 0.95, 0.93]);

  // 2. South Forecourt Plaza (y = 0, z = +266 .. +312 m, 56 x 46 m) + Stone Bridge (z = +210 .. +268 m)
  deck.box(0, TIER1_Y - 8, 289, 56, 8, 46, 0, [0.97, 0.95, 0.92], topOnly);
  deck.box(0, TIER1_Y - 6, 239, 18, 6, 62, 0, [0.95, 0.93, 0.90], topOnly);

  // 3. Tier 2 inner bailey terrace (y = +20 m); skirt dives deep into body to avoid thin vertical gaps
  addTerraceDisc(deck, rock, TIER2_CX, TIER2_CZ, TIER2_Y, TIER1_Y - 12, tier2Radius, Math.max(16, Math.floor(spec.rimSegs * 0.75)), [0.99, 0.98, 0.96]);

  // 4. Tier 1 -> Tier 2 Grand South Staircase (z = +172 -> +116 m, 56 m run for 20 m rise = 19.6 deg)
  deck.ramp(0, TIER1_Y, 172, 0, TIER2_Y, 114, 24, 6, [0.98, 0.96, 0.94], topOnly);
  // East & West auxiliary ramps up to Tier 2 (56 m run, 19.6 deg)
  deck.ramp(194, TIER1_Y, -10, 138, TIER2_Y, -10, 14, 5, [0.94, 0.92, 0.90], topOnly);
  deck.ramp(-194, TIER1_Y, -10, -138, TIER2_Y, -10, 14, 5, [0.94, 0.92, 0.90], topOnly);

  // 5. Tier 3 Imperial Sanctum terrace (y = +42 m, north-centre)
  deck.box(TIER3_CX, TIER1_Y - 8, TIER3_CZ, TIER3_W, TIER3_Y - (TIER1_Y - 8), TIER3_D, 0, [1.0, 0.99, 0.97], topOnly);

  // 6. Tier 2 -> Tier 3 Imperial Grand Staircase (z = +54 -> -6 m, 60 m run for 22 m rise = 20.1 deg)
  deck.ramp(0, TIER2_Y, 54, 0, TIER3_Y, -6, 22, 6, [1.0, 0.98, 0.95], topOnly);
}

/** Builds a gothic/oriental tiered watchtower or guardian spire into wall / trim / roof builders. */
function addTower(
  wall: Builder,
  trim: Builder,
  roof: Builder,
  x: number,
  y0: number,
  z: number,
  radius: number,
  shaftH: number,
  spireH: number,
  segs: number,
  tiered = false,
  includeFineTrim = true,
): void {
  if (includeFineTrim) {
    // Plinth base
    trim.frustum(x, z, y0, y0 + 5, radius * 1.18, radius * 1.06, segs, Math.PI / segs, [0.94, 0.94, 0.96]);
    // Main shaft
    wall.frustum(x, z, y0 + 4, y0 + shaftH, radius, radius * 0.92, segs, Math.PI / segs, [0.98, 0.97, 0.96]);
    // Crown cornice band
    trim.frustum(x, z, y0 + shaftH - 2, y0 + shaftH + 3.5, radius * 1.14, radius * 1.18, segs, Math.PI / segs, [0.96, 0.95, 0.98]);
  } else {
    wall.frustum(x, z, y0, y0 + shaftH + 3, radius, radius * 0.92, segs, Math.PI / segs, [0.98, 0.97, 0.96]);
  }
  if (tiered) {
    const u0 = y0 + shaftH + 3;
    const uH = spireH * 0.38;
    wall.frustum(x, z, u0, u0 + uH, radius * 0.72, radius * 0.66, segs, Math.PI / segs, [1.0, 0.99, 0.97]);
    roof.frustum(x, z, u0 + uH, u0 + uH + spireH * 0.82, radius * 0.82, 0, segs, Math.PI / segs, [1.0, 0.96, 0.90]);
    if (includeFineTrim) {
      roof.frustum(x, z, u0, u0 + 5, radius * 1.24, radius * 0.74, segs, Math.PI / segs, [0.96, 0.92, 0.86]);
    }
  } else {
    roof.frustum(x, z, y0 + shaftH + 3, y0 + shaftH + 3 + spireH, radius * 1.16, 0, segs, Math.PI / segs, [1.0, 0.96, 0.90]);
  }
}

/** Builds all architectural massing (walls, towers, main gate, bridge piers, cathedral, central spire, wings). */
function buildArchitecture(
  wall: Builder,
  trim: Builder,
  roof: Builder,
  spec: CitadelLodSpec,
  colliders: LocalCollider[] | null,
): void {
  const segs = spec.towerSegs;

  // --- 1. Outer curtain wall & 10 perimeter watchtowers (Tier 1, r ~= 222 m) ---
  // Symmetrical ring starting at West Gate Tower (+97 deg) and wrapping around North to East Gate Tower (+83 deg)
  const wallN = 15;
  const ringPts: { x: number; z: number; a: number }[] = [];
  const gapHalf = 0.105; // leaves ~22 m each side of x=0 directly into the twin gate towers at (+-20, 204)
  for (let i = 0; i < wallN; i++) {
    const a = Math.PI * 0.5 + gapHalf + (i / (wallN - 1)) * (Math.PI * 2 - 2 * gapHalf);
    const r = outerRadius(a) - 14;
    ringPts.push({ x: Math.cos(a) * r, z: Math.sin(a) * r, a });
  }
  for (let i = 0; i < ringPts.length - 1; i++) {
    const p0 = ringPts[i];
    const p1 = ringPts[i + 1];
    const mx = (p0.x + p1.x) * 0.5;
    const mz = (p0.z + p1.z) * 0.5;
    const len = Math.hypot(p1.x - p0.x, p1.z - p0.z);
    // Box local +X aligns with (p1 - p0): landmarkToWorld rotates local X to (cos r, -sin r)
    const rotY = Math.atan2(-(p1.z - p0.z), p1.x - p0.x);
    wall.box(mx, TIER1_Y, mz, len + 2, 16, 6, rotY, [0.95, 0.94, 0.93]);
    if (spec.includeFineTrim) trim.box(mx, TIER1_Y + 15.5, mz, len + 2.5, 2.6, 7.2, rotY, [0.92, 0.92, 0.95]);
    if (colliders) {
      colliders.push({ kind: 'box', name: `outer_wall_${i}`, x: mx, y: TIER1_Y + 8, z: mz, halfW: len * 0.5, halfH: 8, halfD: 3.2, rotationY: rotY });
    }
  }
  // 10 watchtowers along perimeter (symmetric around North-South axis)
  for (let i = 1; i < ringPts.length - 1; i++) {
    if (i === 4 || i === 10 || i === 7) continue; // 10 well-spaced towers (skip middle back & two minor seams)
    const p = ringPts[i];
    const h = i % 2 === 0 ? 44 : 36;
    addTower(wall, trim, roof, p.x, TIER1_Y, p.z, 8.5, h, 18, segs, false, spec.includeFineTrim);
    if (colliders) {
      colliders.push({ kind: 'cylinder', name: `outer_tower_${i}`, x: p.x, y: TIER1_Y + h * 0.5, z: p.z, radius: 9.2, halfH: h * 0.5 });
    }
  }

  // --- 2. South Main Gate (z = 204 m) + Twin 90 m Gate Towers + Bridge Parapets & Under-Piers ---
  const gateZ = 204;
  for (const side of [-1, 1] as const) {
    const gx = side * 20;
    addTower(wall, trim, roof, gx, TIER1_Y, gateZ, 10.5, 62, 28, segs, true, spec.includeFineTrim);
    if (colliders) {
      colliders.push({ kind: 'cylinder', name: `gate_tower_${side < 0 ? 'w' : 'e'}`, x: gx, y: TIER1_Y + 32, z: gateZ, radius: 11.2, halfH: 32 });
    }
    // Bridge parapet walls (z = 214 .. 266 m)
    if (spec.includeFineTrim) trim.box(side * 9.5, TIER1_Y, 240, 2.2, 3.2, 54, 0, [0.92, 0.92, 0.94]);
    // Bridge support piers descending beneath the bridge deck
    trim.box(side * 7.5, TIER1_Y - 34, 224, 5, 29, 8, 0, [0.85, 0.85, 0.88]);
    trim.box(side * 7.5, TIER1_Y - 34, 256, 5, 29, 8, 0, [0.85, 0.85, 0.88]);
    // Forecourt entrance obelisks
    addTower(wall, trim, roof, side * 22, TIER1_Y, 304, 5.2, 24, 12, Math.max(6, segs - 2), false, spec.includeFineTrim);
    if (colliders) {
      colliders.push({ kind: 'box', name: `bridge_parapet_${side < 0 ? 'w' : 'e'}`, x: side * 9.5, y: TIER1_Y + 1.6, z: 240, halfW: 1.2, halfH: 1.6, halfD: 27, rotationY: 0 });
    }
  }
  // Gatehouse lintel & crown above the 24 m-wide passable portal (y = 24 .. 44 m)
  wall.box(0, TIER1_Y + 24, gateZ, 40, 18, 15, 0, [0.98, 0.97, 0.95]);
  if (spec.includeFineTrim) trim.box(0, TIER1_Y + 22, gateZ, 42, 3, 16.5, 0, [0.9, 0.9, 0.94]);
  roof.gableRoof(0, TIER1_Y + 42, gateZ, 18, 12, 42, Math.PI * 0.5, [1.0, 0.96, 0.88]);

  // --- 3. Tier 1 flanking terraced palace wings (Leyndell / Forbidden City layered roofs) ---
  if (spec.includeWings) {
    const wings: readonly [number, number, number, number, number, number][] = [
      // [x, z, w, h, d, rotY]
      [-118, 92, 56, 22, 28, 0.25], [118, 92, 56, 22, 28, -0.25],
      [-155, 24, 34, 24, 58, 0.08], [155, 24, 34, 24, 58, -0.08],
      [-148, -72, 42, 26, 52, -0.22], [148, -72, 42, 26, 52, 0.22],
      [-78, 146, 44, 18, 22, 0.12], [78, 146, 44, 18, 22, -0.12],
      [-86, -148, 52, 24, 30, -0.18], [86, -148, 52, 24, 30, 0.18],
    ];
    for (let i = 0; i < wings.length; i++) {
      const [wx, wz, ww, wh, wd, wr] = wings[i];
      wall.box(wx, TIER1_Y, wz, ww, wh, wd, wr, [0.95, 0.94, 0.92]);
      if (spec.includeFineTrim) trim.box(wx, TIER1_Y + wh - 1.5, wz, ww + 2, 2.5, wd + 2, wr, [0.9, 0.9, 0.92]);
      roof.gableRoof(wx, TIER1_Y + wh + 1, wz, ww + 3, wh * 0.38, wd + 3, wr, [0.97, 0.93, 0.86]);
      if (colliders) {
        colliders.push({ kind: 'box', name: `wing_${i}`, x: wx, y: TIER1_Y + wh * 0.5, z: wz, halfW: ww * 0.5, halfH: wh * 0.5, halfD: wd * 0.5, rotationY: wr });
      }
    }
  }

  // --- 4. Tier 2 Inner Bailey walls, 4 Tall Guardian Towers & Central Sky-Mirror Dais ---
  const guardTowers: readonly [number, number, number, number][] = [
    // [x, z, shaftH, spireH]
    [-86, 62, 74, 34], [86, 62, 74, 34],
    [-98, -76, 84, 36], [98, -76, 84, 36],
  ];
  for (let i = 0; i < guardTowers.length; i++) {
    const [tx, tz, sh, sph] = guardTowers[i];
    addTower(wall, trim, roof, tx, TIER2_Y, tz, 13.5, sh, sph, segs, true, spec.includeFineTrim);
    if (colliders) {
      colliders.push({ kind: 'cylinder', name: `guard_tower_${i}`, x: tx, y: TIER2_Y + sh * 0.5, z: tz, radius: 14.5, halfH: sh * 0.5 });
    }
  }
  // Grand South Staircase flanking balustrades
  if (spec.includeFineTrim) {
    for (const side of [-1, 1] as const) {
      trim.ramp(side * 13.2, TIER1_Y + 3.5, 172, side * 13.2, TIER2_Y + 3.5, 114, 2.6, 5.5, [0.93, 0.92, 0.95]);
    }
    // Low circular ceremonial rim in Tier 2 courtyard
    trim.frustum(0, 26, TIER2_Y, TIER2_Y + 1.4, 28, 27, Math.max(12, segs * 2), 0, [0.96, 0.95, 0.98]);
  }

  // --- 5. Tier 3 Imperial Cathedral / Throne Hall + Flying Buttresses + Twin Facade Towers + Central Spire ---
  const hallZ = -74;
  // Grand Sanctum Staircase balustrades (Tier 2 -> Tier 3)
  if (spec.includeFineTrim) {
    for (const side of [-1, 1] as const) {
      trim.ramp(side * 12.2, TIER2_Y + 3.5, 54, side * 12.2, TIER3_Y + 3.5, -6, 2.6, 5.5, [0.95, 0.94, 0.97]);
    }
  }

  // Main nave (48 x 86 m, h = 54 m -> y = 96 m) + transept (92 x 34 m, h = 50 m)
  wall.box(0, TIER3_Y, hallZ, 48, 54, 86, 0, [1.0, 0.99, 0.97]);
  wall.box(0, TIER3_Y, hallZ - 4, 92, 50, 34, 0, [0.98, 0.97, 0.95]);
  if (spec.includeFineTrim) trim.box(0, TIER3_Y + 53, hallZ, 51, 3.5, 89, 0, [0.92, 0.92, 0.96]);
  roof.gableRoof(0, TIER3_Y + 54, hallZ, 52, 22, 88, 0, [1.0, 0.97, 0.90]);
  roof.gableRoof(0, TIER3_Y + 50, hallZ - 4, 36, 18, 94, Math.PI * 0.5, [0.98, 0.95, 0.88]);
  if (colliders) {
    colliders.push(
      { kind: 'box', name: 'sanctum_nave', x: 0, y: TIER3_Y + 27, z: hallZ, halfW: 24, halfH: 27, halfD: 43, rotationY: 0 },
      { kind: 'box', name: 'sanctum_transept', x: 0, y: TIER3_Y + 25, z: hallZ - 4, halfW: 46, halfH: 25, halfD: 17, rotationY: 0 },
    );
  }

  // Twin cathedral facade spires (Anor Londo style, y = 42 -> peak +162 m)
  for (const side of [-1, 1] as const) {
    addTower(wall, trim, roof, side * 30, TIER3_Y, -34, 11, 82, 38, segs, true, spec.includeFineTrim);
    if (colliders) {
      colliders.push({ kind: 'cylinder', name: `facade_tower_${side < 0 ? 'w' : 'e'}`, x: side * 30, y: TIER3_Y + 41, z: -34, radius: 11.8, halfH: 41 });
    }
  }

  // Flying buttress piers along nave flanks
  if (spec.includeButtresses) {
    for (const side of [-1, 1] as const) {
      for (const bz of [-102, -88, -60, -46]) {
        trim.box(side * 33, TIER3_Y, bz, 6, 40, 5, 0, [0.94, 0.94, 0.96]);
        trim.ramp(side * 33, TIER3_Y + 34, bz, side * 23, TIER3_Y + 48, bz, 4.5, 4, [0.96, 0.95, 0.98]);
        roof.frustum(side * 33, bz, TIER3_Y + 40, TIER3_Y + 52, 3.6, 0, 6, 0, [1.0, 0.96, 0.88]);
      }
    }
  }

  // --- 6. Central Nghịch Thiên Spire (y = 42 -> +198 m, crowning the silhouette!) ---
  const spZ = -78;
  // Tier A (crossing drum: y = 92 .. 124 m)
  wall.frustum(0, spZ, TIER3_Y + 46, TIER3_Y + 84, 21, 18, segs, Math.PI / segs, [1.0, 0.99, 0.97]);
  if (spec.includeFineTrim) roof.frustum(0, spZ, TIER3_Y + 82, TIER3_Y + 92, 23, 14, segs, Math.PI / segs, [1.0, 0.96, 0.88]);
  // Tier B (upper belfry: y = 126 .. 162 m)
  wall.frustum(0, spZ, TIER3_Y + 84, TIER3_Y + 122, 13.5, 11, segs, Math.PI / segs, [1.0, 0.99, 0.98]);
  if (spec.includeFineTrim) trim.frustum(0, spZ, TIER3_Y + 118, TIER3_Y + 123, 14.5, 15, segs, Math.PI / segs, [0.96, 0.95, 0.98]);
  // Crown golden needle spire (y = 164 -> +198 m)
  roof.frustum(0, spZ, TIER3_Y + 122, TIER3_Y + 156, 13.5, 0, segs, Math.PI / segs, [1.0, 0.98, 0.90]);
  // 4 mini corner pinnacles around the central spire drum
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    addTower(wall, trim, roof, Math.cos(a) * 20, TIER3_Y + 50, spZ + Math.sin(a) * 20, 4.5, 44, 22, Math.max(6, segs - 2), false, spec.includeFineTrim);
  }
}

/** Small satellite floating rock shards hovering around the island rim (`DECOR_satellites`, non-solid). */
function buildSatellites(count: number, segs: number): MeshPart {
  const b = new Builder();
  const defs: readonly [number, number, number, number, number][] = [
    // [angleDeg, distM, topY, radiusM, depthM]
    [22, 295, -24, 20, 46],
    [68, 315, -52, 16, 38],
    [125, 290, -34, 22, 52],
    [168, 325, -72, 15, 36],
    [212, 300, -28, 24, 54],
    [258, 310, -64, 18, 42],
    [304, 295, -38, 21, 48],
    [342, 320, -82, 16, 34],
  ];
  for (let i = 0; i < Math.min(count, defs.length); i++) {
    const [deg, dist, topY, rad, depth] = defs[i];
    const a = (deg * Math.PI) / 180;
    const cx = Math.cos(a) * dist;
    const cz = Math.sin(a) * dist;
    const s = Math.max(5, Math.min(7, segs));
    // Craggy irregular rock chunk: rugged faceted underside + slightly smaller uneven crown cap
    b.stalactite(cx, cz, topY, topY - depth, rad, s, 3, 701 + i * 29);
    const crown = b.v(cx + rad * 0.15, topY + rad * 0.35, cz - rad * 0.1, [0.96, 0.95, 0.94]);
    const rim: number[] = [];
    for (let k = 0; k < s; k++) {
      const ang = (k / s) * Math.PI * 2;
      const jit = 0.82 + 0.34 * (0.5 + 0.5 * fbm(Math.cos(ang) * 2.2 + (701 + i * 29), Math.sin(ang) * 2.2, 701 + i * 29));
      rim.push(b.v(cx + Math.cos(ang) * rad * jit, topY, cz + Math.sin(ang) * rad * jit, [0.88, 0.87, 0.90]));
    }
    for (let k = 0; k < s; k++) b.tri(rim[k], crown, rim[(k + 1) % s]);
  }
  return b.part('DECOR_satellites', MAT_UNDER_ROCK);
}

export function buildCitadelBlockout(): CitadelSourceModel {
  const lodSpecs: CitadelLodSpec[] = [
    { rimSegs: 64, underRings: 10, stalactiteCount: 14, stalactiteSegs: 10, stalactiteRings: 5, towerSegs: 12, includeWings: true, includeButtresses: true, includeFineTrim: true, satelliteCount: 8 },
    { rimSegs: 36, underRings: 6, stalactiteCount: 12, stalactiteSegs: 7, stalactiteRings: 3, towerSegs: 8, includeWings: true, includeButtresses: false, includeFineTrim: true, satelliteCount: 6 },
    { rimSegs: 20, underRings: 4, stalactiteCount: 8, stalactiteSegs: 5, stalactiteRings: 2, towerSegs: 6, includeWings: false, includeButtresses: false, includeFineTrim: false, satelliteCount: 0 },
  ];

  const colliders: LocalCollider[] = [];
  const lods: MeshPart[][] = lodSpecs.map((spec, k) => {
    const underRock = new Builder();
    const deckStone = new Builder();
    const archWall = new Builder();
    const archTrim = new Builder();
    const archRoof = new Builder();

    buildUnderside(underRock, spec);
    buildWalkableStructure(deckStone, underRock, spec, false);
    buildArchitecture(archWall, archTrim, archRoof, spec, k === 0 ? colliders : null);

    // Solid parts (no DECOR_): underside rock + walkable decks/terraces/ramps/bridge.
    // Architectural walls/towers/roofs use DECOR_ so portals stay passable and colliders handle pushout cleanly.
    const parts: MeshPart[] = [
      underRock.part('citadel_underside', MAT_UNDER_ROCK),
      deckStone.part('citadel_decks', MAT_DECK_STONE),
      archWall.part('DECOR_walls_towers', MAT_WALL_STONE),
      archTrim.part('DECOR_trim', MAT_DARK_TRIM),
      archRoof.part('DECOR_roofs', MAT_GOLD_ROOF),
    ];
    if (spec.satelliteCount > 0) parts.push(buildSatellites(spec.satelliteCount, spec.stalactiteSegs));
    return parts;
  });

  // Walk layer: only the top walkable decks, bridges and ramps (from LOD0 resolution)
  const walkBuilder = new Builder();
  buildWalkableStructure(walkBuilder, null, lodSpecs[0], true);
  const walk = new Map<string, MeshPart[]>([['main', [walkBuilder.part('citadel_walk', MAT_DECK_STONE)]]]);

  return { lods, walk, colliders };
}
