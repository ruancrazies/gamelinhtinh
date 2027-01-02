/**
 * Clothes and bodies of `Humanoid`: one mesh with vertex colours per joint, so a dressed person costs about a dozen draws.
 * Every part is authored for a 1.75 m person in the space of its joint, facing +Z. Built meshes are shared by look.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type Outfit = 'plain' | 'citizen' | 'merchant' | 'farmer' | 'smith' | 'guard' | 'priest' | 'noble' | 'bandit' | 'adventurer';

export type Folk = 'human' | 'elf' | 'orc' | 'goblin';

export interface PersonLook {
  readonly folk: Folk;
  readonly skin: number;
  readonly shirt: number;
  readonly pants: number;
  readonly hair: number;
  readonly leather: number;
  readonly outfit: Outfit;
  /** Picks the hair, beard and cut of the clothes. */
  readonly variant: number;
  readonly undead: boolean;
  /** Eyes are drawn by the caller (they glow). */
  readonly glowing: boolean;
}

export const JOINTS = ['torso', 'skirt', 'neck', 'head', 'thigh', 'shin', 'upperArm', 'foreArm'] as const;
export type Joint = (typeof JOINTS)[number];
export type PersonMeshes = Record<Joint, THREE.BufferGeometry | null>;

/** [height, half width, half depth, z offset] */
type Ring = readonly [number, number, number, number?];
type Place = { x?: number; y?: number; z?: number; rx?: number; ry?: number; rz?: number; sx?: number; sy?: number; sz?: number };

const shade = (hex: number, l: number, s = 0): number => new THREE.Color(hex).offsetHSL(0, s, l).getHex();
const mix = (a: number, b: number, k: number): number => new THREE.Color(a).lerp(new THREE.Color(b), k).getHex();

const STEEL = 0x9aa4ae;
const GOLD = 0xd0a040;
const LINEN = 0xe6dcc4;
const STRAW = 0xd8b868;

/** Collects coloured parts into one mesh. */
export class Joinery {
  private readonly parts: THREE.BufferGeometry[] = [];

  add(g: THREE.BufferGeometry, color: number, p: Place = {}, low = 1): this {
    g.deleteAttribute('uv');
    g.applyMatrix4(new THREE.Matrix4().compose(
      new THREE.Vector3(p.x ?? 0, p.y ?? 0, p.z ?? 0),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(p.rx ?? 0, p.ry ?? 0, p.rz ?? 0)),
      new THREE.Vector3(p.sx ?? 1, p.sy ?? 1, p.sz ?? 1),
    ));
    g.computeBoundingBox();
    const { min, max } = g.boundingBox!;
    const c = new THREE.Color(color);
    const pos = g.attributes.position;
    const col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      // cloth darkens towards its lower hem
      const k = low + (1 - low) * ((pos.getY(i) - min.y) / Math.max(1e-4, max.y - min.y));
      col.set([c.r * k, c.g * k, c.b * k], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.parts.push(g);
    return this;
  }

  /** Smooth body through elliptical rings, bottom to top or top to bottom. `fold` waves the first ring like cloth. */
  loft(rings: readonly Ring[], color: number, p: Place = {}, o: { seg?: number; open?: boolean; fold?: number; low?: number } = {}): this {
    const seg = o.seg ?? 12;
    const list = rings[0][0] < rings[rings.length - 1][0] ? rings : [...rings].reverse();
    const pos: number[] = [];
    const idx: number[] = [];
    list.forEach(([y, rx, rz, oz = 0], r) => {
      const wave = (o.fold ?? 0) * (1 - r / (list.length - 1));
      for (let i = 0; i < seg; i++) {
        const a = (i / seg) * Math.PI * 2;
        const k = 1 + wave * Math.cos(a * 7);
        pos.push(Math.sin(a) * rx * k, y, Math.cos(a) * rz * k + oz);
        if (r) {
          const [b, j] = [(r - 1) * seg, (i + 1) % seg];
          idx.push(b + i, b + j, b + seg + i, b + j, b + seg + j, b + seg + i);
        }
      }
    });
    if (!o.open) {
      for (const [r, up] of [[0, false], [list.length - 1, true]] as const) {
        const c = pos.length / 3;
        pos.push(0, list[r][0], list[r][3] ?? 0);
        for (let i = 0; i < seg; i++) { const [a, b] = [r * seg + i, r * seg + ((i + 1) % seg)]; idx.push(...(up ? [a, b, c] : [b, a, c])); }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return this.add(g, color, p, o.low ?? 1);
  }

  box(w: number, h: number, d: number, color: number, p: Place = {}): this { return this.add(new THREE.BoxGeometry(w, h, d), color, p); }
  ball(r: number, color: number, p: Place = {}, w = 9, h = 7): this { return this.add(new THREE.SphereGeometry(r, w, h), color, p); }
  cone(r: number, h: number, color: number, p: Place = {}, seg = 7): this { return this.add(new THREE.ConeGeometry(r, h, seg), color, p); }
  ring(r: number, t: number, color: number, p: Place = {}): this { return this.add(new THREE.TorusGeometry(r, t, 5, 16).rotateX(Math.PI / 2), color, p); }

  done(): THREE.BufferGeometry | null {
    if (!this.parts.length) return null;
    const g = mergeGeometries(this.parts, false);
    for (const p of this.parts) p.dispose();
    return g;
  }
}

function torso(l: PersonLook, dress: boolean): THREE.BufferGeometry | null {
  const j = new Joinery();
  const { shirt, leather, outfit } = l;
  const trim = shade(shirt, -0.12, -0.05);
  j.loft([[0.82, 0.12, 0.095], [0.9, 0.165, 0.12], [1, 0.155, 0.112]], l.pants, {}, { seg: 14 });
  const bust = dress ? 0.03 : 0;
  j.loft([[0.97, 0.158, 0.116], [1.06, dress ? 0.13 : 0.15, 0.104], [1.18, 0.17, 0.12 + bust * 0.6, bust * 0.5], [1.31, 0.198, 0.13 + bust, bust * 0.6], [1.385, 0.212, 0.118], [1.435, 0.182, 0.104], [1.468, 0.118, 0.085], [1.502, 0.062, 0.06]], shirt, {}, { seg: 16, low: 0.8 });
  // collar and placket
  j.ring(0.07, 0.018, trim, { y: 1.487, z: 0.004 });
  if (outfit !== 'guard' && outfit !== 'priest') {
    j.box(0.026, 0.2, 0.012, trim, { y: 1.35, z: 0.128 + bust * 1.3, rx: -0.12 });
    for (let i = 0; i < 3; i++) j.ball(0.009, l.undead ? 0x4a4238 : mix(leather, 0xffffff, 0.35), { y: 1.29 + i * 0.05, z: 0.142 + bust * 1.4 - i * 0.006 }, 6, 4);
  }
  // belt with a buckle and pouch
  j.loft([[0.985, 0.168, 0.126], [1.035, 0.16, 0.12]], leather, {}, { seg: 14, open: true }).box(0.055, 0.052, 0.018, GOLD, { y: 1.01, z: 0.126 });
  if (outfit !== 'priest' && outfit !== 'noble') {
    const s = outfit === 'guard' || outfit === 'bandit' ? -1 : 1;
    j.box(0.085, 0.09, 0.05, shade(leather, 0.05), { x: s * 0.135, y: 0.955, z: 0.085, ry: s * 0.7 }).box(0.09, 0.035, 0.055, leather, { x: s * 0.136, y: 0.985, z: 0.087, ry: s * 0.7 });
  }

  if (outfit === 'merchant' || outfit === 'adventurer') {
    // open waistcoat and a satchel on a strap
    const vest = outfit === 'merchant' ? shade(l.pants, 0.03) : leather;
    for (const s of [-1, 1]) j.loft([[1.0, 0.07, 0.115], [1.18, 0.078, 0.128], [1.33, 0.08, 0.134], [1.46, 0.05, 0.098]], vest, { x: s * 0.108 }, { seg: 10 });
    j.add(new THREE.TorusGeometry(0.235, 0.014, 4, 24), shade(leather, 0.04), { y: 1.22, sz: 6.5, sx: 0.86, rz: 0.6, sy: 1.22 }).box(0.17, 0.15, 0.07, shade(leather, 0.07), { x: -0.2, y: 0.96, z: 0.03, ry: Math.PI / 2 }).box(0.176, 0.07, 0.078, leather, { x: -0.2, y: 1.005, z: 0.03, ry: Math.PI / 2 });
  }
  if (outfit === 'smith') {
    j.loft([[1.0, 0.13, 0.03, 0.118], [1.2, 0.12, 0.03, 0.126], [1.38, 0.085, 0.024, 0.118]], 0x6b4a2e, {}, { seg: 10 });
    for (const s of [-1, 1]) j.box(0.022, 0.2, 0.012, 0x4a3220, { x: s * 0.07, y: 1.44, z: 0.09, rx: -0.72 });
    j.box(0.024, 0.2, 0.024, 0x7a5a38, { x: -0.175, y: 0.94, z: 0.02 }).box(0.09, 0.045, 0.045, 0x5a6068, { x: -0.178, y: 1.05, z: 0.02 });
  }
  if (outfit === 'farmer') for (const s of [-1, 1]) j.add(new THREE.TorusGeometry(0.23, 0.013, 4, 18, Math.PI), shade(l.pants, -0.05), { x: s * 0.085, y: 1.24, ry: Math.PI / 2, sx: 0.56, sy: 1.12 }).box(0.03, 0.24, 0.012, shade(l.pants, -0.05), { x: s * 0.085, y: 1.13, z: 0.124 }).box(0.03, 0.24, 0.012, shade(l.pants, -0.05), { x: s * 0.085, y: 1.13, z: -0.122 });
  if (outfit === 'guard' || outfit === 'bandit') {
    const plate = outfit === 'guard' ? STEEL : 0x5a4634;
    j.loft([[1.05, 0.16, 0.118], [1.18, 0.184, 0.136, 0.008], [1.32, 0.212, 0.152, 0.01], [1.42, 0.19, 0.122], [1.465, 0.11, 0.09]], plate, {}, { seg: 16, low: 0.72 });
    for (const y of [1.06, 1.2]) j.loft([[y, 0.176 + (y - 1.06) * 0.16, 0.132 + (y - 1.06) * 0.1], [y + 0.022, 0.18 + (y - 1.06) * 0.16, 0.136 + (y - 1.06) * 0.1]], shade(plate, -0.16), {}, { seg: 16, open: true });
    if (outfit === 'guard') j.add(new THREE.CylinderGeometry(0.052, 0.012, 0.012, 5), GOLD, { y: 1.32, z: 0.166, rx: Math.PI / 2 }).box(0.018, 0.1, 0.012, shirt, { y: 1.32, z: 0.176 });
    for (const s of [-1, 1]) for (let i = 0; i < 3; i++) j.ball(0.086 - i * 0.004, shade(plate, -i * 0.05), { x: s * (0.212 + i * 0.022), y: 1.425 - i * 0.042, sy: 0.52, sz: 1.06 }, 10, 6);
    // sword in its sheath
    j.box(0.042, 0.56, 0.022, 0x3a2a20, { x: 0.2, y: 0.76, z: -0.07, rx: 0.32 }).box(0.13, 0.024, 0.03, GOLD, { x: 0.2, y: 1.035, z: 0.022, rx: 0.32 }).box(0.026, 0.12, 0.026, 0x4a3426, { x: 0.2, y: 1.095, z: 0.042, rx: 0.32 }).ball(0.022, GOLD, { x: 0.2, y: 1.165, z: 0.064 }, 7, 5);
  }
  if (outfit === 'priest') for (const s of [-1, 1]) j.box(0.06, 0.62, 0.014, GOLD, { x: s * 0.062, y: 1.16, z: 0.138 }).box(0.044, 0.6, 0.016, 0x8a2f3a, { x: s * 0.062, y: 1.165, z: 0.14 });
  if (outfit === 'noble') {
    // short cape on two brooches, fur collar
    const cape = new THREE.PlaneGeometry(0.5, 0.92, 8, 6);
    const p = cape.attributes.position;
    for (let i = 0; i < p.count; i++) { const v = 0.5 - p.getY(i) / 0.92; const x = p.getX(i) * (0.78 + v * 0.62); p.setXYZ(i, x, 1.45 - v * 0.92, -0.105 - v * 0.17 + x * x * 0.7 + Math.cos(x * 34) * 0.016 * v); }
    cape.computeVertexNormals();
    j.add(cape, l.pants, {}, 0.7);
    for (let i = 0; i < 14; i++) { const a = (i / 14) * Math.PI * 2; j.ball(0.036, 0xf0e8dc, { x: Math.sin(a) * 0.125, y: 1.462, z: Math.cos(a) * 0.09 }, 6, 5); }
    for (const s of [-1, 1]) j.ball(0.022, GOLD, { x: s * 0.13, y: 1.42, z: 0.1 }, 7, 5);
  }
  return j.done();
}

/** Tunic, dress or robe below the belt; hangs from the waist (y = 0 is 1.02 m above the ground). */
function skirt(l: PersonLook, dress: boolean): THREE.BufferGeometry {
  const j = new Joinery();
  const long = dress || l.outfit === 'priest';
  const hem = long ? -0.84 : l.outfit === 'guard' ? -0.3 : -0.25;
  const w = long ? 0.29 : 0.212;
  const color = l.outfit === 'guard' || l.outfit === 'noble' ? shade(l.shirt, -0.03) : l.shirt;
  j.loft([[hem, w, w * 0.88], [hem * 0.5, w * 0.86, w * 0.76], [-0.09, 0.188, 0.142], [0, 0.158, 0.116]], color, {}, { seg: long ? 28 : 22, open: true, fold: long ? 0.055 : 0.035, low: 0.68 });
  j.loft([[hem - 0.004, w * 1.012, w * 0.895], [hem + 0.035, w * 1.004, w * 0.885]], l.outfit === 'noble' || l.outfit === 'priest' ? GOLD : shade(l.shirt, -0.14), {}, { seg: 28, open: true, fold: long ? 0.055 : 0.035 });
  if (l.outfit === 'smith' || (dress && l.variant % 3 !== 0)) {
    // apron
    const bottom = l.outfit === 'smith' ? -0.42 : hem + 0.16;
    const g = new THREE.PlaneGeometry(1, 1, 6, 5);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const v = 0.5 - p.getY(i);
      const x = p.getX(i) * (0.22 + v * 0.1);
      const r = 0.13 + (w - 0.13) * Math.min(1, (v * bottom) / hem);
      p.setXYZ(i, x, v * bottom, Math.sqrt(Math.max(0, r * r - x * x)) * 0.93 + 0.03 + Math.cos(x * 40) * 0.006 * v);
    }
    g.computeVertexNormals();
    j.add(g, l.outfit === 'smith' ? 0x6b4a2e : LINEN, {}, 0.82);
  }
  return j.done()!;
}

function neck(l: PersonLook): THREE.BufferGeometry | null {
  const j = new Joinery().loft([[-0.05, 0.062, 0.06], [0.0, 0.05, 0.052], [0.07, 0.048, 0.052, 0.006]], l.skin);
  if (l.outfit === 'bandit') j.loft([[-0.045, 0.1, 0.09], [0.0, 0.085, 0.085], [0.05, 0.075, 0.08]], 0x7a2a24, {}, { fold: 0.05 });
  return j.done();
}

/** Skull with cheeks and chin. */
function face(l: PersonLook, j: Joinery): void {
  const g = new THREE.SphereGeometry(0.118, 20, 16);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const down = Math.max(0, -y / 0.118);
    x *= 0.9 - down ** 2 * (l.undead ? 0.42 : 0.3);
    z = z * (0.98 - down ** 2 * 0.16) + (z > 0 ? down * 0.012 : -0.004);
    y *= 1.14;
    // eye sockets
    const e = Math.exp(-(((Math.abs(x) - 0.042) / 0.024) ** 2 + ((y - 0.02) / 0.02) ** 2));
    if (z > 0.05) z -= e * (l.undead ? 0.024 : 0.008);
    p.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  j.add(g, l.skin);
  if (l.undead) {
    j.cone(0.014, 0.03, 0x2a2420, { y: -0.018, z: 0.108, rx: -0.2 }, 3);
    for (let i = 0; i < 6; i++) j.box(0.009, 0.02, 0.01, 0xefe6cf, { x: (i - 2.5) * 0.012, y: -0.07, z: 0.094 - Math.abs(i - 2.5) * 0.003 });
    return;
  }
  // nose, lips, ears, brows
  j.loft([[-0.022, 0.017, 0.016, 0.004], [-0.008, 0.013, 0.013], [0.03, 0.007, 0.006, -0.01]], shade(l.skin, -0.015), { y: 0, z: 0.112 }, { seg: 7 });
  j.ball(0.023, mix(l.skin, 0xb04a40, 0.42), { y: -0.056, z: 0.1, sy: 0.26, sz: 0.42 }, 8, 5);
  for (const s of [-1, 1]) {
    if (l.folk !== 'human') j.cone(l.folk === 'goblin' ? 0.036 : 0.026, l.folk === 'goblin' ? 0.2 : 0.13, shade(l.skin, -0.02), { x: s * (l.folk === 'goblin' ? 0.18 : 0.13), y: 0.035, z: -0.03, rz: -s * (l.folk === 'goblin' ? 1.25 : 0.75), rx: -0.35, sz: 0.4 }, 7);
    if (l.folk === 'orc') j.cone(0.0095, 0.045, 0xf0e8d0, { x: s * 0.03, y: -0.045, z: 0.104, rz: -s * 0.12 }, 6);
    j.ball(0.026, shade(l.skin, -0.02), { x: s * 0.108, y: 0.002, z: -0.006, sx: 0.42, sy: 1.15, sz: 0.75, ry: s * 0.3 }, 7, 6);
    j.box(0.034, 0.0075, 0.01, shade(l.hair, -0.04), { x: s * 0.042, y: 0.05, z: 0.107, rz: -s * 0.1, ry: s * 0.36 });
    if (l.glowing) continue;
    j.ball(0.0165, 0xf6f2ea, { x: s * 0.041, y: 0.02, z: 0.095, sy: 0.72, sz: 0.62 }, 8, 6);
    j.ball(0.0088, [0x4a3020, 0x3a5a7a, 0x4a6a3a, 0x2a1c14][l.variant % 4], { x: s * 0.04, y: 0.02, z: 0.1035, sz: 0.5 }, 7, 5);
  }
}

function hair(l: PersonLook, j: Joinery, dress: boolean, covered: boolean): void {
  const c = l.hair;
  const dark = shade(c, -0.03);
  const cap = new THREE.SphereGeometry(0.128, 20, 11, 0, Math.PI * 2, 0, Math.PI * 0.62);
  const p = cap.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    // hairline: high over the brow, low at the nape
    const front = THREE.MathUtils.smoothstep(z, 0, 0.09);
    y = Math.max(y, -0.05 + front * 0.112);
    const lock = Math.sin(Math.atan2(x, z) * 11) * 0.0035;
    p.setXYZ(i, x * 0.94 * (1 + lock * 8), y * 1.13 + (covered ? -0.012 : 0.004), z * (1.02 + lock * 8) - 0.004);
  }
  cap.computeVertexNormals();
  j.add(cap, c, {}, 0.8);
  if (!covered) for (let i = 0; i < 6; i++) j.ball(0.03, i % 2 ? c : dark, { x: (i - 2.5) * 0.031, y: 0.092 - Math.abs(i - 2.5) * 0.007, z: 0.09 - Math.abs(i - 2.5) * 0.009, sy: 0.62, sz: 0.7, rz: (i - 2.5) * -0.3 }, 7, 5);
  if (dress) {
    const style = l.variant % 3;
    if (style === 0) {
      j.loft([[-0.27, 0.05, 0.022, -0.115], [-0.17, 0.105, 0.045, -0.1], [-0.05, 0.118, 0.07, -0.07], [0.05, 0.112, 0.07, -0.045]], c, {}, { fold: 0.09, seg: 16, low: 0.75 });
    } else if (style === 1) {
      j.ball(0.055, c, { y: 0.045, z: -0.142 }, 10, 8).ring(0.042, 0.009, 0xb04a5a, { y: 0.045, z: -0.115, rx: Math.PI / 2 });
    } else for (let i = 0; i < 6; i++) j.ball(0.036 - i * 0.0035, i % 2 ? dark : c, { x: 0.02 + i * 0.008, y: -0.05 - i * 0.043, z: -0.115 + i * 0.002 }, 8, 6);
    for (const s of [-1, 1]) j.loft([[-0.075, 0.012, 0.018], [0, 0.017, 0.03], [0.06, 0.02, 0.035]], c, { x: s * 0.106, z: 0.036 }, { seg: 7 });
    return;
  }
  j.loft([[-0.085, 0.07, 0.03, -0.07], [-0.03, 0.102, 0.06, -0.055], [0.03, 0.108, 0.06, -0.045]], c, {}, { seg: 14, low: 0.85 });
  const beard = l.outfit === 'smith' || l.variant % 4 === 1;
  if (beard || l.variant % 4 === 2) j.loft([[-0.002, 0.008, 0.008], [0.004, 0.034, 0.013]], dark, { y: -0.045, z: 0.103 }, { seg: 8 });
  if (beard) j.loft([[-0.185, 0.022, 0.018, 0.07], [-0.13, 0.066, 0.042, 0.05], [-0.075, 0.09, 0.058, 0.034], [-0.03, 0.1, 0.05, 0.012]], c, {}, { seg: 14, fold: 0.1, low: 0.82 });
}

function head(l: PersonLook, dress: boolean): THREE.BufferGeometry | null {
  const j = new Joinery();
  face(l, j);
  if (l.undead) return j.done();
  const { outfit } = l;
  const hat = outfit === 'farmer' || outfit === 'guard' || outfit === 'bandit' || outfit === 'merchant';
  hair(l, j, dress, hat);
  const lathe = (pts: ReadonlyArray<readonly [number, number]>, color: number, p: Place = {}, low = 1): void => { j.add(new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 18), color, p, low); };
  if (outfit === 'farmer') {
    lathe([[0.265, 0.035], [0.2, 0.062], [0.132, 0.07], [0.124, 0.13], [0.09, 0.178], [0.001, 0.19]], STRAW, { rx: -0.07 }, 0.8);
    lathe([[0.137, 0.07], [0.133, 0.105]], 0x8a3a2a, { rx: -0.07 });
  } else if (outfit === 'merchant') {
    lathe([[0.128, 0.056], [0.14, 0.075], [0.178, 0.108], [0.16, 0.148], [0.08, 0.172], [0.001, 0.176]], mix(l.shirt, 0x5a2436, 0.72), { rz: -0.12, z: -0.01 }, 0.7);
    j.add(new THREE.ConeGeometry(0.022, 0.2, 6), 0xf0e6d0, { x: 0.12, y: 0.185, z: -0.06, rx: -0.75, rz: -0.35, sz: 0.3 }).ball(0.016, GOLD, { x: 0.118, y: 0.1, z: 0.05 }, 7, 5);
  } else if (outfit === 'guard') {
    lathe([[0.176, 0.03], [0.15, 0.052], [0.134, 0.06], [0.132, 0.11], [0.098, 0.168], [0.03, 0.2], [0.001, 0.202]], STEEL, {}, 0.7);
    lathe([[0.137, 0.058], [0.137, 0.078]], GOLD);
    j.cone(0.014, 0.06, GOLD, { y: 0.225 });
    // mail over the neck
    j.loft([[-0.14, 0.135, 0.125, -0.01], [-0.06, 0.112, 0.1, -0.03], [0.05, 0.126, 0.118, -0.014]], 0x6a727a, { z: -0.02 }, { open: true, seg: 16 });
  } else if (outfit === 'bandit') {
    j.loft([[-0.12, 0.13, 0.12, -0.03], [-0.02, 0.128, 0.11, -0.036], [0.08, 0.132, 0.12, -0.022], [0.15, 0.1, 0.1, -0.03], [0.185, 0.03, 0.04, -0.05]], shade(l.shirt, -0.06), {}, { seg: 16 });
    j.loft([[-0.1, 0.07, 0.066, 0.036], [-0.05, 0.096, 0.09, 0.024], [-0.012, 0.106, 0.1, 0.016]], 0x7a2a24, {}, { seg: 16 });
  } else if (outfit === 'noble') {
    lathe([[0.126, 0.07], [0.13, 0.078], [0.13, 0.1], [0.124, 0.104]], GOLD, { rx: -0.1 });
    for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2; j.cone(0.014, 0.04, GOLD, { x: Math.sin(a) * 0.127, y: 0.12, z: Math.cos(a) * 0.127 }, 4); }
    j.ball(0.014, 0xc02a3a, { y: 0.1, z: 0.128 }, 7, 5);
  } else if (outfit === 'priest') lathe([[0.13, 0.075], [0.134, 0.1], [0.11, 0.15], [0.001, 0.17]], 0xf4efe2, {}, 0.8);
  return j.done();
}

function legs(l: PersonLook, dress: boolean): Pick<PersonMeshes, 'thigh' | 'shin'> {
  const { outfit, leather } = l;
  const armed = outfit === 'guard' || outfit === 'bandit';
  const robe = dress || outfit === 'priest';
  const leg = robe ? shade(l.shirt, -0.06) : l.pants;

  const thigh = new Joinery().loft([[0.03, 0.082, 0.088], [-0.08, 0.093, 0.098], [-0.24, 0.078, 0.083], [-0.38, 0.063, 0.068], [-0.46, 0.06, 0.064]], leg);
  const shin = new Joinery().loft([[0.04, 0.058, 0.062], [-0.02, 0.062, 0.067, 0.003], [-0.12, 0.066, 0.073, -0.01], [-0.26, 0.054, 0.058, -0.004]], leg);
  // boot: shaft with a folded cuff, foot, heel and sole
  const top = outfit === 'plain' ? -0.27 : -0.17;
  shin.loft([[top, 0.073, 0.079, -0.006], [-0.3, 0.06, 0.066, -0.002], [-0.38, 0.056, 0.066, 0.004], [-0.425, 0.056, 0.072, 0.008]], leather, {}, { low: 0.8 });
  shin.loft([[top - 0.035, 0.081, 0.087, -0.006], [top + 0.012, 0.079, 0.085, -0.006]], shade(leather, 0.06), {}, { open: true });
  shin.loft([[-0.075, 0.05, 0.03], [-0.03, 0.057, 0.037], [0.05, 0.055, 0.034, -0.004], [0.11, 0.042, 0.022, -0.012], [0.135, 0.018, 0.01, -0.018]], leather, { y: -0.392, z: 0.045, rx: Math.PI / 2 }, { seg: 10 });
  shin.box(0.098, 0.018, 0.205, shade(leather, -0.08), { y: -0.431, z: 0.055 });
  if (armed) {
    thigh.loft([[-0.32, 0.075, 0.08, 0.008], [-0.1, 0.098, 0.104, 0.008]], outfit === 'guard' ? STEEL : 0x5a4634, {}, { low: 0.75 });
    shin.ball(0.066, outfit === 'guard' ? STEEL : 0x5a4634, { y: 0.0, z: 0.03, sy: 0.9, sz: 0.75 }, 9, 6);
  }
  return { thigh: thigh.done(), shin: shin.done() };
}

/** `fist`: the hand is closed round a handle that runs along Z, on the side of the palm (+X: the right hand). */
function arms(l: PersonLook, dress: boolean, fist: boolean): Pick<PersonMeshes, 'upperArm' | 'foreArm'> {
  const { outfit, skin, leather } = l;
  const armed = outfit === 'guard' || outfit === 'bandit';
  const robe = dress || outfit === 'priest';
  const sleeve = outfit === 'guard' ? 0x6a727a : l.shirt;
  const bare = outfit === 'smith' || (outfit === 'farmer' && l.variant % 2 === 0) || outfit === 'plain';
  const upperArm = new Joinery().loft([[0.034, 0.018, 0.03], [0.022, 0.04, 0.05], [-0.012, 0.058, 0.064], [-0.055, dress ? 0.07 : 0.062, 0.066], [-0.14, 0.056, 0.06], [-0.25, bare ? 0.06 : 0.052, 0.055], [-0.3, 0.05, 0.052]], sleeve, {}, { low: 0.86 });
  const foreArm = new Joinery().loft([[0.03, 0.047, 0.05], [-0.05, 0.053, 0.055], [-0.14, 0.043, 0.045], [-0.225, 0.031, 0.036]], bare ? skin : sleeve);
  if (bare) foreArm.loft([[-0.02, 0.063, 0.065], [0.025, 0.061, 0.063]], shade(sleeve, -0.08), {}, { open: true });
  else if (robe) foreArm.loft([[-0.235, 0.08, 0.09], [-0.1, 0.058, 0.062], [0.02, 0.052, 0.054]], sleeve, {}, { open: true, fold: 0.07, low: 0.75 });
  else foreArm.loft([[-0.222, 0.044, 0.048], [-0.175, 0.047, 0.051]], armed ? shade(leather, 0.05) : shade(sleeve, -0.12), {}, { open: true });
  if (armed) foreArm.loft([[-0.2, 0.046, 0.05], [-0.04, 0.062, 0.065]], outfit === 'guard' ? STEEL : shade(leather, 0.08), {}, { low: 0.75 });
  // hand: palm, four fingers, thumb
  const glove = armed || outfit === 'smith' ? shade(leather, 0.04) : skin;
  foreArm.loft([[-0.215, 0.026, 0.032], [-0.25, 0.024, 0.043], [-0.295, 0.021, 0.041, 0.003]], glove, {}, { seg: 9 });
  if (fist) {
    for (let i = 0; i < 4; i++) {
      const z = (i - 1.5) * 0.0215;
      foreArm.ball(0.0135, glove, { x: 0.008, y: -0.307, z, sy: 1.3 }, 6, 5).ball(0.0125, glove, { x: 0.032, y: -0.319, z, sx: 1.6 }, 6, 5).ball(0.012, glove, { x: 0.056, y: -0.3, z, sy: 1.5 }, 6, 5);
    }
    foreArm.ball(0.0135, glove, { x: 0.036, y: -0.265, z: 0.034, sx: 2.1, rz: -0.3 }, 6, 5);
    return { upperArm: upperArm.done(), foreArm: foreArm.done() };
  }
  for (let i = 0; i < 4; i++) foreArm.loft([[-0.37 + Math.abs(i - 1.4) * 0.009, 0.008, 0.007, 0.012], [-0.33, 0.011, 0.0095, 0.004], [-0.285, 0.012, 0.0105]], glove, { z: (i - 1.5) * 0.0205 }, { seg: 5 });
  foreArm.loft([[-0.318, 0.009, 0.009, 0.062], [-0.285, 0.012, 0.012, 0.052], [-0.245, 0.013, 0.015, 0.03]], glove, {}, { seg: 6 });
  return { upperArm: upperArm.done(), foreArm: foreArm.done() };
}

const cache = new Map<string, PersonMeshes>();

/** Women's cuts exist for the outfits of townspeople. */
export const wearsDress = (l: Pick<PersonLook, 'outfit' | 'variant' | 'undead'>): boolean => !l.undead && l.variant % 2 === 1 && ['citizen', 'merchant', 'farmer', 'noble'].includes(l.outfit);

export function personMeshes(l: PersonLook): PersonMeshes {
  const key = Object.values(l).join('|');
  let m = cache.get(key);
  if (!m) {
    const dress = wearsDress(l);
    m = { torso: torso(l, dress), skirt: skirt(l, dress), neck: neck(l), head: head(l, dress), ...legs(l, dress), ...arms(l, dress, false) };
    cache.set(key, m);
  }
  return m;
}

const fists = new Map<string, THREE.BufferGeometry>();

/** Right forearm with the hand closed round a tool. */
export function fistMesh(l: PersonLook): THREE.BufferGeometry {
  const key = Object.values(l).join('|');
  let g = fists.get(key);
  if (!g) {
    const m = arms(l, wearsDress(l), true);
    m.upperArm!.dispose();
    fists.set(key, (g = m.foreArm!));
  }
  return g;
}
