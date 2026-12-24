/**
 * Mesh writer for the region structures. Parts are written straight into one vertex buffer per material slot, so a whole
 * city is a handful of draw calls. Every vertex carries its own colour (tint, small variation, dirt near the ground), and
 * texture coordinates are in metres, so stone blocks and planks keep one size on every building.
 */
import * as THREE from 'three';
import type { TextureSet } from '../../textures/PainterlyTextures';

export type Slot = 'stone' | 'rock' | 'plaster' | 'wood' | 'roof' | 'cloth' | 'metal' | 'ice' | 'leaf' | 'water' | 'glow' | 'fire' | 'earth' | 'cave' | 'mist';

const SLOTS: readonly Slot[] = ['stone', 'rock', 'plaster', 'wood', 'roof', 'cloth', 'metal', 'ice', 'leaf', 'water', 'glow', 'fire', 'earth', 'cave', 'mist'];

const isLit = (s: Slot): boolean => s !== 'glow' && s !== 'fire' && s !== 'mist';

/** Metres covered by one repeat of a slot's texture. */
const TEXTURE_SIZE: Record<Slot, number> = {
  stone: 3.2, rock: 5, plaster: 3, wood: 2.2, roof: 2.6, cloth: 2, metal: 2, ice: 6, leaf: 1, water: 6, glow: 1, fire: 1, earth: 6, cave: 5, mist: 1,
};

export type StructureMaterials = Record<Slot, THREE.Material>;

function averageColor(tex: THREE.Texture): [number, number, number] {
  const src = tex.image as HTMLCanvasElement;
  const c = document.createElement('canvas');
  c.width = c.height = 8;
  const ctx = c.getContext('2d')!;
  ctx.drawImage(src, 0, 0, 8, 8);
  const d = ctx.getImageData(0, 0, 8, 8).data;
  const lin = new THREE.Color();
  let r = 0;
  let g = 0;
  let b = 0;
  for (let i = 0; i < d.length; i += 4) {
    lin.setRGB(d[i] / 255, d[i + 1] / 255, d[i + 2] / 255, THREE.SRGBColorSpace);
    r += lin.r / 64;
    g += lin.g / 64;
    b += lin.b / 64;
  }
  return [r, g, b];
}

/** A leaf spray with a soft alpha edge, for tree crowns. */
function leafTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d')!;
  let s = 7;
  const rnd = (): number => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 150; i++) {
    const a = rnd() * Math.PI * 2;
    const r = Math.sqrt(rnd()) * 104;
    const v = 170 + rnd() * 85;
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.save();
    ctx.translate(128 + Math.cos(a) * r, 128 + Math.sin(a) * r);
    ctx.rotate(a + rnd() * 2);
    ctx.beginPath();
    ctx.moveTo(-15, 0);
    ctx.quadraticCurveTo(0, -11, 17, 0);
    ctx.quadraticCurveTo(0, 11, -15, 0);
    ctx.fill();
    ctx.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Grey rock face: broken slabs with cracks between them; serves as its own height map. Repeats without seams. */
function rockTexture(): THREE.Texture {
  const N = 512;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#8c8c8c';
  ctx.fillRect(0, 0, N, N);
  /** Draws a shape at every place where it crosses the border as well. */
  const wrapped = (x: number, y: number, r: number, draw: () => void): void => {
    for (const ox of [-N, 0, N]) for (const oy of [-N, 0, N]) {
      if (x + ox + r < 0 || x + ox - r > N || y + oy + r < 0 || y + oy - r > N) continue;
      ctx.save();
      ctx.translate(x + ox, y + oy);
      draw();
      ctx.restore();
    }
  };
  const slab = (i: number, r: number, light: number, alpha: number): void => {
    const [x, y] = [hash(i * 1.7) * N, hash(i * 2.9 + 5) * N];
    const pts = Array.from({ length: 7 }, (_, k) => { const a = (k / 7) * Math.PI * 2 + hash(i + k) * 0.7; const q = r * (0.6 + 0.4 * hash(i * 3 + k)); return [Math.cos(a) * q * 1.35, Math.sin(a) * q * 0.75]; });
    wrapped(x, y, r * 1.4, () => {
      ctx.beginPath();
      for (const [px, py] of pts) ctx.lineTo(px, py);
      ctx.closePath();
      const g = ctx.createLinearGradient(0, -r * 0.7, 0, r * 0.7);
      g.addColorStop(0, `rgba(${light + 34},${light + 34},${light + 34},${alpha})`);
      g.addColorStop(1, `rgba(${light - 30},${light - 30},${light - 30},${alpha})`);
      ctx.fillStyle = g;
      ctx.fill();
      ctx.strokeStyle = `rgba(56,56,56,${alpha * 0.5})`;
      ctx.lineWidth = 1 + r * 0.025;
      ctx.stroke();
    });
  };
  for (let i = 0; i < 34; i++) slab(i, 60 + 60 * hash(i * 7), 120 + 40 * hash(i * 11), 0.55);
  for (let i = 100; i < 230; i++) slab(i, 14 + 30 * hash(i * 7), 115 + 55 * hash(i * 11), 0.42);
  for (let i = 0; i < 1500; i++) {
    const v = hash(i * 13) < 0.5 ? 60 : 200;
    ctx.fillStyle = `rgba(${v},${v},${v},0.16)`;
    const r = 0.8 + 2.4 * hash(i * 17);
    ctx.fillRect(hash(i * 19) * N, hash(i * 23) * N, r, r);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

/** Parts right in front of the camera dissolve, so that a torch or a post never covers the screen. */
function fadeNear<T extends THREE.Material>(m: T): T {
  m.customProgramCacheKey = () => 'near';
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying float vNearDist;').replace('#include <project_vertex>', '#include <project_vertex>\nvNearDist = length(mvPosition.xyz);');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vNearDist;')
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (vNearDist < 2.0 && smoothstep(1.0, 2.0, vNearDist) <= fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))) discard;');
  };
  return m;
}

/** Without textures (headless checks) the materials are plain. */
export function createStructureMaterials(textures?: TextureSet): StructureMaterials {
  const std = (o: THREE.MeshStandardMaterialParameters, map?: THREE.Texture, bump?: THREE.Texture, bumpScale = 1): THREE.MeshStandardMaterial => {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, ...o });
    if (map) {
      m.map = map.clone();
      m.map.repeat.set(1, 1);
      m.map.wrapS = m.map.wrapT = THREE.RepeatWrapping;
      m.map.needsUpdate = true;
      // the vertex colour is the final colour: take the texture's own tint out, keep most of its contrast
      const [r, g, b] = averageColor(map);
      m.color.setRGB(1 / Math.max(0.02, r), 1 / Math.max(0.02, g), 1 / Math.max(0.02, b), THREE.LinearSRGBColorSpace);
    }
    if (bump) {
      m.bumpMap = bump.clone();
      m.bumpMap.repeat.set(1, 1);
      m.bumpMap.needsUpdate = true;
      m.bumpScale = bumpScale;
    }
    return m;
  };
  const t = textures;
  // hills and roofs of caves are open shells: both sides must stop the sun
  const shell = (m: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial => { m.shadowSide = THREE.DoubleSide; return m; };
  const caveTex = t && rockTexture();
  const leaf = std({ roughness: 0.85, side: THREE.DoubleSide });
  if (t) {
    leaf.map = leafTexture();
    leaf.alphaTest = 0.45;
  }
  return {
    stone: std({ roughness: 0.92 }, t?.stoneWall, t?.stoneBump, 1.6),
    rock: shell(std({ roughness: 0.96 }, t?.plaster, t?.plasterBump, 2.4)),
    plaster: std({ roughness: 0.94 }, t?.plaster, t?.plasterBump, 0.8),
    wood: std({ roughness: 0.86 }, t?.wood, t?.woodBump, 1),
    roof: std({ roughness: 0.8 }, t?.roofTiles, t?.roofBump, 1.6),
    cloth: std({ roughness: 0.95, side: THREE.DoubleSide }),
    metal: fadeNear(std({ roughness: 0.36, metalness: 0.72 })),
    ice: std({ roughness: 0.16, metalness: 0.05, emissive: 0x2a6a9a, emissiveIntensity: 0.16 }),
    leaf,
    water: std({ roughness: 0.06, metalness: 0.1 }),
    glow: fadeNear(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })),
    fire: fadeNear(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })),
    cave: shell(std({ roughness: 0.93 }, caveTex, caveTex, 7)),
    // only adds light: black is clear air
    mist: new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }),
    earth: shell(std({ roughness: 1 }, t?.dirt)),
  };
}

export const hash = (n: number): number => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/** Smooth value noise, about -1..1. */
export function noise3(x: number, y: number, z: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  let u = x - xi;
  let v = y - yi;
  let w = z - zi;
  u *= u * (3 - 2 * u);
  v *= v * (3 - 2 * v);
  w *= w * (3 - 2 * w);
  // written out without helpers: this runs a million times while structures are built
  const p00 = xi + yi * 57.3 + zi * 113.9;
  const p10 = xi + (yi + 1) * 57.3 + zi * 113.9;
  const p01 = xi + yi * 57.3 + (zi + 1) * 113.9;
  const p11 = xi + (yi + 1) * 57.3 + (zi + 1) * 113.9;
  let a = hash(p00);
  const near0 = a + (hash(p00 + 1) - a) * u;
  a = hash(p10);
  const near1 = a + (hash(p10 + 1) - a) * u;
  a = hash(p01);
  const far0 = a + (hash(p01 + 1) - a) * u;
  a = hash(p11);
  const far1 = a + (hash(p11 + 1) - a) * u;
  const n = near0 + (near1 - near0) * v;
  return (n + (far0 + (far1 - far0) * v - n) * w) * 2 - 1;
}

class Buffer {
  pos = new Float32Array(3 * 1024);
  nor = new Float32Array(3 * 1024);
  col = new Float32Array(3 * 1024);
  uv = new Float32Array(2 * 1024);
  n = 0;

  ensure(extra: number): void {
    const need = this.n + extra;
    let cap = this.pos.length / 3;
    if (need <= cap) return;
    while (cap < need) cap *= 2;
    const grow = (a: Float32Array<ArrayBuffer>, k: number): Float32Array<ArrayBuffer> => {
      const b = new Float32Array(cap * k);
      b.set(a.subarray(0, this.n * k));
      return b;
    };
    this.pos = grow(this.pos, 3);
    this.nor = grow(this.nor, 3);
    this.col = grow(this.col, 3);
    this.uv = grow(this.uv, 2);
  }
}

export interface PartOptions {
  rx?: number;
  ry?: number;
  rz?: number;
  sx?: number;
  sy?: number;
  sz?: number;
  /** Use the geometry's own texture coordinates, scaled to these sizes in metres. */
  uv?: [number, number];
  /** Dirt gradient near the bottom of the part (0 = none). */
  dirt?: number;
  /** Faceted instead of smooth normals. */
  flat?: boolean;
  /** Piece of a larger sheet: no brightness or texture offset of its own. */
  even?: boolean;
}

/** `core` is seen from afar, `detail` only when near, `inside` only at the site itself (cave rooms). */
export type Layer = 'core' | 'detail' | 'inside';

const unit = {
  box: new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0).toNonIndexed(),
};
const cache = new Map<string, THREE.BufferGeometry>();
function cached(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let g = cache.get(key);
  if (!g) {
    const made = make();
    g = made.index ? made.toNonIndexed() : made;
    cache.set(key, g);
  }
  return g;
}

export interface WriterLight {
  x: number;
  y: number;
  z: number;
  inside: boolean;
  color: number;
  /** Set where the light is already painted on the walls: only a little of it is left for whoever stands there. */
  baked?: boolean;
}

export class Writer {
  private readonly layers = new Map<Layer, Map<Slot, Buffer>>();
  private layer: Layer = 'core';
  private m = new THREE.Matrix4();
  private readonly stack: THREE.Matrix4[] = [];
  private counter = 1;
  /** Lamps and fires: positions (site-local) for the pool of night lights. */
  readonly lights: WriterLight[] = [];

  /** Runs `fn` with another layer active. What is inside a cave stays there. */
  on(layer: Layer, fn: () => void): this {
    const prev = this.layer;
    if (prev === 'inside') layer = prev;
    this.layer = layer;
    fn();
    this.layer = prev;
    return this;
  }

  /** Runs `fn` in a moved and turned coordinate system. */
  at(x: number, y: number, z: number, ry: number, fn: () => void, s = 1, rx = 0, rz = 0): this {
    this.stack.push(this.m);
    const t = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(s, s, s));
    this.m = this.m.clone().multiply(t);
    fn();
    this.m = this.stack.pop()!;
    return this;
  }

  light(x: number, y: number, z: number, color = 0xffa444): this {
    const p = new THREE.Vector3(x, y, z).applyMatrix4(this.m);
    this.lights.push({ x: p.x, y: p.y, z: p.z, inside: this.layer === 'inside', color });
    return this;
  }

  /**
   * Multiplies the colours of everything lit in the `inside` layer; `fn` writes the factor of a point with its normal
   * to `out`. Pauses now and then so that the work can be spread over frames.
   */
  *paintInside(fn: (slot: Slot, x: number, y: number, z: number, nx: number, ny: number, nz: number, out: THREE.Color) => void): Generator<void, void> {
    const c = new THREE.Color();
    for (const [slot, b] of this.layers.get('inside') ?? []) {
      if (!isLit(slot)) continue;
      for (let i = 0; i < b.n; i++) {
        if (i % 1200 === 1199) yield;
        const k = i * 3;
        fn(slot, b.pos[k], b.pos[k + 1], b.pos[k + 2], b.nor[k], b.nor[k + 1], b.nor[k + 2], c);
        b.col[k] *= c.r;
        b.col[k + 1] *= c.g;
        b.col[k + 2] *= c.b;
      }
    }
  }

  /** Adds a geometry. It must be closed or meant to be seen from its front only. */
  add(geo: THREE.BufferGeometry, slot: Slot, color: number, x = 0, y = 0, z = 0, o: PartOptions = {}): this {
    const g = geo.index ? geo.toNonIndexed() : geo;
    let byslot = this.layers.get(this.layer);
    if (!byslot) this.layers.set(this.layer, (byslot = new Map()));
    let buf = byslot.get(slot);
    if (!buf) byslot.set(slot, (buf = new Buffer()));
    const P = g.attributes.position;
    const N = g.attributes.normal;
    const U = g.attributes.uv;
    const C = g.attributes.color;
    const n = P.count;
    buf.ensure(n);
    const sx = o.sx ?? 1;
    const sy = o.sy ?? 1;
    const sz = o.sz ?? 1;
    const local = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0, 'YXZ')), new THREE.Vector3(sx, sy, sz));
    const full = this.m.clone().multiply(local);
    const nm = new THREE.Matrix3().getNormalMatrix(full);
    const base = new THREE.Color(color);
    const id = this.counter++;
    const lum = !isLit(slot) || o.even ? 1 : 0.94 + hash(id) * 0.12;
    const T = TEXTURE_SIZE[slot];
    const ou = hash(id * 3.3) * (slot === 'stone' || slot === 'wood' || slot === 'roof' || o.even ? 0 : 1);
    const dirt = !isLit(slot) ? 0 : (o.dirt ?? 0.2);
    let minY = Infinity;
    let maxY = -Infinity;
    if (dirt) {
      for (let i = 0; i < n; i++) {
        const py = P.getY(i) * sy;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
      }
    }
    const band = Math.min(2.4, Math.max(0.01, (maxY - minY) * 0.6));
    const v = new THREE.Vector3();
    const w = new THREE.Vector3();
    const tri = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    for (let i = 0; i < n; i++) {
      const j = buf.n + i;
      v.fromBufferAttribute(P, i);
      if (o.flat) {
        if (i % 3 === 0) {
          for (let k = 0; k < 3; k++) tri[k].fromBufferAttribute(P, i + k).applyMatrix4(full);
          w.subVectors(tri[1], tri[0]).cross(tri[2].clone().sub(tri[0])).normalize();
        }
      } else {
        w.fromBufferAttribute(N, i);
      }
      if (slot === 'leaf' && U) {
        buf.uv[j * 2] = U.getX(i);
        buf.uv[j * 2 + 1] = U.getY(i);
      } else if (o.uv && U) {
        buf.uv[j * 2] = (U.getX(i) * o.uv[0]) / T;
        buf.uv[j * 2 + 1] = (U.getY(i) * o.uv[1]) / T;
      } else {
        const nx = o.flat ? Math.abs(w.x) : Math.abs(N.getX(i) / sx);
        const ny = o.flat ? Math.abs(w.y) : Math.abs(N.getY(i) / sy);
        const nz = o.flat ? Math.abs(w.z) : Math.abs(N.getZ(i) / sz);
        const px = v.x * sx;
        const py = v.y * sy + y;
        const pz = v.z * sz;
        const top = ny > nx && ny > nz;
        const side = !top && nx > nz;
        buf.uv[j * 2] = (side ? pz : px) / T + ou;
        buf.uv[j * 2 + 1] = (top ? pz : py) / T;
      }
      if (!o.flat) w.applyMatrix3(nm).normalize();
      const h = dirt ? Math.min(1, (v.y * sy - minY) / band) : 1;
      const k = lum * (1 - dirt * (1 - h) * (1 - h)) * (w.y < -0.5 && dirt ? 0.8 : 1);
      buf.col[j * 3] = base.r * k * (C ? C.getX(i) : 1);
      buf.col[j * 3 + 1] = base.g * k * (C ? C.getY(i) : 1);
      buf.col[j * 3 + 2] = base.b * k * (C ? C.getZ(i) : 1);
      buf.nor[j * 3] = w.x;
      buf.nor[j * 3 + 1] = w.y;
      buf.nor[j * 3 + 2] = w.z;
      v.applyMatrix4(full);
      buf.pos[j * 3] = v.x;
      buf.pos[j * 3 + 1] = v.y;
      buf.pos[j * 3 + 2] = v.z;
    }
    buf.n += n;
    return this;
  }

  /** Box centred on x/z with its base at y. */
  box(w: number, h: number, d: number, slot: Slot, color: number, x = 0, y = 0, z = 0, ry = 0, o: PartOptions = {}): this {
    return this.add(unit.box, slot, color, x, y, z, { ry, ...o, sx: w, sy: h, sz: d });
  }

  /** Tapered prism / cylinder with its base at y; `seg` <= 8 is faceted. */
  cyl(rTop: number, rBot: number, h: number, slot: Slot, color: number, x = 0, y = 0, z = 0, seg = 12, o: PartOptions = {}): this {
    const q = rTop / Math.max(rBot, 1e-4);
    const g = cached(`c${q.toFixed(3)}:${seg}`, () => new THREE.CylinderGeometry(q, 1, 1, seg).translate(0, 0.5, 0));
    return this.add(g, slot, color, x, y, z, { flat: seg <= 8, uv: [Math.max(1, Math.round((TAU * rBot) / TEXTURE_SIZE[slot])) * TEXTURE_SIZE[slot], h], ...o, sx: rBot, sy: h, sz: rBot });
  }

  cone(r: number, h: number, slot: Slot, color: number, x = 0, y = 0, z = 0, seg = 8, o: PartOptions = {}): this {
    const g = cached(`k${seg}`, () => new THREE.ConeGeometry(1, 1, seg).translate(0, 0.5, 0));
    return this.add(g, slot, color, x, y, z, { flat: seg <= 8, uv: [TAU * r * 0.6, h], ...o, sx: r, sy: h, sz: r });
  }

  ball(r: number, slot: Slot, color: number, x = 0, y = 0, z = 0, o: PartOptions = {}, detail = 2): this {
    const g = cached(`b${detail}`, () => new THREE.IcosahedronGeometry(1, detail));
    return this.add(g, slot, color, x, y, z, { ...o, sx: r * (o.sx ?? 1), sy: r * (o.sy ?? 1), sz: r * (o.sz ?? 1) });
  }

  /** Surface of revolution from [radius, height] pairs (bottom to top). */
  lathe(profile: ReadonlyArray<readonly [number, number]>, slot: Slot, color: number, x = 0, y = 0, z = 0, seg = 20, o: PartOptions = {}): this {
    const g = new THREE.LatheGeometry(profile.map(([r, h]) => new THREE.Vector2(Math.max(0.001, r), h)), seg);
    const len = profile.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - profile[i - 1][0], p[1] - profile[i - 1][1]) : 0), 0);
    const r = Math.max(...profile.map((p) => p[0]));
    return this.add(g, slot, color, x, y, z, { uv: [TAU * r, len], ...o });
  }

  torus(r: number, tube: number, slot: Slot, color: number, x = 0, y = 0, z = 0, o: PartOptions & { arc?: number; seg?: number } = {}): this {
    const g = new THREE.TorusGeometry(r, tube, 6, o.seg ?? 24, o.arc ?? TAU);
    return this.add(g, slot, color, x, y, z, { uv: [TAU * r, TAU * tube], dirt: 0, ...o });
  }

  /** Rope, root, chain or rib through a list of points. `r` may shrink along the way. */
  tube(points: ReadonlyArray<readonly [number, number, number]>, r: number | [number, number], slot: Slot, color: number, seg = 12, radial = 6, o: PartOptions = {}): this {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
    const [r0, r1] = typeof r === 'number' ? [r, r] : r;
    const g = new THREE.TubeGeometry(curve, seg, 1, radial);
    const p = g.attributes.position;
    const c = new THREE.Vector3();
    const v = new THREE.Vector3();
    for (let i = 0; i <= seg; i++) {
      curve.getPointAt(i / seg, c);
      const rr = r0 + ((r1 - r0) * i) / seg;
      for (let j = 0; j <= radial; j++) {
        const k = i * (radial + 1) + j;
        v.fromBufferAttribute(p, k).sub(c).multiplyScalar(rr).add(c);
        p.setXYZ(k, v.x, v.y, v.z);
      }
    }
    return this.add(g, slot, color, 0, 0, 0, { uv: [curve.getLength(), TAU * Math.max(r0, r1)], dirt: 0, ...o });
  }

  /** Flat outline (x right, y up) pulled out along z by `depth`, centred on z. Holes go right through. */
  slab(outline: ReadonlyArray<readonly [number, number]>, depth: number, slot: Slot, color: number, x = 0, y = 0, z = 0, o: PartOptions & { holes?: THREE.Path[]; curve?: number } = {}): this {
    const s = new THREE.Shape(outline.map((p) => new THREE.Vector2(p[0], p[1])));
    if (o.holes) s.holes.push(...o.holes);
    return this.shape(s, depth, slot, color, x, y, z, o);
  }

  shape(s: THREE.Shape, depth: number, slot: Slot, color: number, x = 0, y = 0, z = 0, o: PartOptions & { curve?: number } = {}): this {
    const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: o.curve ?? 10 }).translate(0, 0, -depth / 2);
    return this.add(g, slot, color, x, y, z, o);
  }

  /** Displaced boulder or stack: base at y, footprint radius r, height h. Vertical when `h` is much larger than `r`. */
  rock(r: number, h: number, slot: Slot, color: number, x: number, y: number, z: number, seed: number, o: { rough?: number; taper?: number; detail?: number; top?: number } = {}): this {
    const tall = h > r * 2.2;
    const rough = o.rough ?? 0.28;
    let g: THREE.BufferGeometry;
    if (tall) {
      const rows = Math.min(26, Math.max(6, Math.round(h / 2.2)));
      g = new THREE.CylinderGeometry(1, 1, 1, 14, rows, false).translate(0, 0.5, 0);
    } else {
      g = new THREE.IcosahedronGeometry(1, o.detail ?? 3).translate(0, 0.35, 0);
    }
    const p = g.attributes.position;
    const col = new Float32Array(p.count * 3);
    const topColor = new THREE.Color(o.top ?? 0xffffff);
    const baseColor = new THREE.Color(color);
    for (let i = 0; i < p.count; i++) {
      let px = p.getX(i);
      let py = p.getY(i);
      let pz = p.getZ(i);
      if (tall) {
        const t = py;
        const a = Math.atan2(pz, px);
        const rad = Math.hypot(px, pz);
        const ledge = Math.floor(t * 9 + noise3(a * 1.2, seed, 0) * 0.8) / 9;
        const k = (1 - (o.taper ?? 0.42) * t ** 1.3) * (1 + rough * noise3(Math.cos(a) * 1.7 + seed, ledge * 5, Math.sin(a) * 1.7) + rough * 0.6 * noise3(Math.cos(a) * 4 + seed, t * h * 0.35, Math.sin(a) * 4));
        px = Math.cos(a) * rad * k;
        pz = Math.sin(a) * rad * k;
        if (t > 0.999) py += noise3(px * 2 + seed, 1, pz * 2) * 0.03;
      } else {
        const k = 1 + rough * noise3(px * 1.6 + seed * 3.1, py * 1.6, pz * 1.6) + rough * 0.5 * noise3(px * 4 + seed, py * 4, pz * 4);
        px *= k;
        py = Math.max(-0.25, py * k);
        pz *= k;
      }
      p.setXYZ(i, px * r, py * (tall ? h : h / 1.35), pz * r);
      const up = o.top === undefined ? 0 : THREE.MathUtils.smoothstep(py, 0.72, 0.95);
      const v = 0.86 + 0.22 * noise3(px * 3 + seed, py * (tall ? h * 0.4 : 3), pz * 3);
      col[i * 3] = v * THREE.MathUtils.lerp(1, topColor.r / Math.max(0.02, baseColor.r), up);
      col[i * 3 + 1] = v * THREE.MathUtils.lerp(1, topColor.g / Math.max(0.02, baseColor.g), up);
      col[i * 3 + 2] = v * THREE.MathUtils.lerp(1, topColor.b / Math.max(0.02, baseColor.b), up);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return this.add(g, slot, color, x, y, z, { flat: true, dirt: 0.3 });
  }

  /** Free triangles: [x, y, z] corners in order, counter-clockwise from the front. Both sides when the slot is double-sided. */
  tris(points: ReadonlyArray<readonly [number, number, number]>, slot: Slot, color: number, o: PartOptions = {}): this {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(points.flat(), 3));
    g.computeVertexNormals();
    return this.add(g, slot, color, 0, 0, 0, { dirt: 0, ...o });
  }

  /** Grid surface: `fn(u, v)` for u, v in 0..1. Front side: du x dv points at the viewer. */
  surface(nu: number, nv: number, fn: (u: number, v: number) => readonly [number, number, number], slot: Slot, color: number, o: PartOptions & { tint?: (u: number, v: number) => number } = {}): this {
    const pos: number[] = [];
    const col: number[] = [];
    const idx: number[] = [];
    for (let j = 0; j <= nv; j++) {
      for (let i = 0; i <= nu; i++) {
        pos.push(...fn(i / nu, j / nv));
        const t = o.tint?.(i / nu, j / nv) ?? 1;
        col.push(t, t, t);
      }
    }
    for (let j = 0; j < nv; j++) {
      for (let i = 0; i < nu; i++) {
        const a = j * (nu + 1) + i;
        idx.push(a, a + 1, a + nu + 2, a, a + nu + 2, a + nu + 1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return this.add(g, slot, color, 0, 0, 0, { dirt: 0, ...o });
  }

  /** Crown of leaf cards around a point. */
  crown(r: number, color: number, x: number, y: number, z: number, cards: number, seed: number, o: { flat?: number; size?: number } = {}): this {
    const pos: number[] = [];
    const nor: number[] = [];
    const uv: number[] = [];
    const col: number[] = [];
    const size = o.size ?? r * 0.62;
    const n = new THREE.Vector3();
    const t = new THREE.Vector3();
    const b = new THREE.Vector3();
    for (let i = 0; i < cards; i++) {
      // even spread over the ball, denser near its skin
      const k = (i + 0.5) / cards;
      const cy = 1 - 2 * k;
      const a = i * 2.39996 + seed;
      const s = Math.sqrt(1 - cy * cy);
      n.set(Math.cos(a) * s, cy, Math.sin(a) * s);
      const rad = r * (0.62 + 0.38 * hash(i * 1.7 + seed));
      const c = n.clone().multiplyScalar(rad);
      c.y *= o.flat ?? 0.7;
      t.set(hash(i + seed) - 0.5, hash(i * 2 + seed) - 0.5, hash(i * 3 + seed) - 0.5).cross(n).normalize();
      b.crossVectors(n, t).normalize();
      const up = n.clone().add(new THREE.Vector3(0, 0.55, 0)).normalize();
      const shade = 0.52 + 0.48 * (cy * 0.5 + 0.5) + (hash(i * 5 + seed) - 0.5) * 0.22;
      const h = size * (0.8 + hash(i * 7 + seed) * 0.5) * 0.5;
      for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) {
        const p = c.clone().addScaledVector(t, (u * 2 - 1) * h).addScaledVector(b, (v * 2 - 1) * h);
        pos.push(p.x, p.y, p.z);
        nor.push(up.x, up.y, up.z);
        uv.push(u, v);
        col.push(shade, shade, shade);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    return this.add(g, 'leaf', color, x, y, z, { dirt: 0 });
  }

  /** One group per layer, one mesh per material slot. */
  finish(materials: StructureMaterials): Record<Layer, THREE.Group> {
    const out = { core: new THREE.Group(), detail: new THREE.Group(), inside: new THREE.Group() };
    for (const [layer, slots] of this.layers) {
      out[layer].name = layer;
      for (const slot of SLOTS) {
        const b = slots.get(slot);
        if (!b?.n) continue;
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(b.pos.slice(0, b.n * 3), 3));
        g.setAttribute('normal', new THREE.BufferAttribute(b.nor.slice(0, b.n * 3), 3));
        g.setAttribute('color', new THREE.BufferAttribute(b.col.slice(0, b.n * 3), 3));
        g.setAttribute('uv', new THREE.BufferAttribute(b.uv.slice(0, b.n * 2), 2));
        const mesh = new THREE.Mesh(g, materials[slot]);
        mesh.name = `${layer}_${slot}`;
        const lit = isLit(slot);
        mesh.castShadow = lit && slot !== 'water' && layer !== 'inside';
        mesh.receiveShadow = lit;
        out[layer].add(mesh);
      }
    }
    return out;
  }
}

export const TAU = Math.PI * 2;
export const HALF = Math.PI / 2;

/** Evenly spaced points on a circle; `ry` turns local +z outwards. */
export function ring(n: number, r: number, fn: (x: number, z: number, i: number, ry: number) => void, phase = 0): void {
  for (let i = 0; i < n; i++) {
    const a = phase + (i / n) * TAU;
    fn(Math.cos(a) * r, Math.sin(a) * r, i, HALF - a);
  }
}

/** Frame (voussoirs) around a round or pointed opening of width w and height h. */
export function archFrame(w: number, h: number, band: number, pointed = false): THREE.Shape {
  const s = new THREE.Shape();
  const R = w / 2 + band;
  const H = h + band;
  const cut = pointed ? R * 1.5 : R;
  s.moveTo(-R, 0);
  s.lineTo(-R, H - cut);
  if (pointed) {
    s.quadraticCurveTo(-R, H - cut + R * 0.9, 0, H);
    s.quadraticCurveTo(R, H - cut + R * 0.9, R, H - cut);
  } else {
    s.absarc(0, H - R, R, Math.PI, 0, true);
  }
  s.lineTo(R, 0);
  s.lineTo(w / 2, 0);
  const r = w / 2;
  const c = h - (pointed ? r * 1.5 : r);
  s.lineTo(r, c);
  if (pointed) {
    s.quadraticCurveTo(r, c + r * 0.9, 0, h);
    s.quadraticCurveTo(-r, c + r * 0.9, -r, c);
  } else {
    s.absarc(0, c, r, 0, Math.PI, false);
  }
  s.lineTo(-r, 0);
  s.closePath();
  return s;
}
