/**
 * Packs a creature's charts into one texture, paints colour / roughness / fine relief per texel, and writes a rigged
 * GLB (standard glTF 2.0, WebP textures) that opens in Blender and loads with `GLTFLoader`.
 */
import sharp from 'sharp';
import { MeshoptSimplifier } from 'meshoptimizer';
import { add, clamp, cross, dot, gradient, mul, norm, sub, type BoneDef, type Chart, type Field, type V3 } from './sculpt.ts';

export interface Texel {
  /** sRGB 0..1. */
  readonly c: V3;
  readonly rough: number;
  /** Fine relief, metres (turned into the normal map). */
  readonly h?: number;
  readonly metal?: number;
  /** Shines by itself in the creature's `glow` colour, 0..1. */
  readonly glow?: number;
}

export interface PaintPoint {
  readonly piece: string;
  readonly p: V3;
  readonly n: V3;
  /** Chart coordinates, metres (tubes: around, along). */
  readonly uv: readonly [number, number];
  /** 1 = open, 0 = fully enclosed. */
  readonly ao: number;
}

/** Untextured material, for glowing or see-through parts. */
export interface PlainMaterial {
  readonly color: V3;
  readonly emissive?: V3;
  readonly rough: number;
  readonly opacity?: number;
}

export interface CreatureSource {
  readonly id: string;
  /** Height in the game data, metres; the game scales the model by it. */
  readonly height: number;
  /** Materials kept in the simple version drawn far away. */
  readonly far: readonly string[];
  readonly bones: readonly BoneDef[];
  readonly charts: readonly Chart[];
  readonly paint: (at: PaintPoint) => Texel;
  /** Colour strips for small parts: `u` picks a variation, `v` runs root to tip. */
  readonly swatches: Readonly<Record<string, (u: number, v: number) => Texel>>;
  readonly materials?: Readonly<Record<string, PlainMaterial>>;
  /** Surfaces that shade each other. */
  readonly occluders: readonly Field[];
  readonly aoReach: number;
  readonly textureSize?: number;
  /** Keeps claws, hair and horns in the distant model too, simplified to about this many triangles (bosses seen from afar). */
  readonly farTriangles?: number;
  /** Pieces the distant model keeps ring for ring: a body built straight but posed in bends would break if simplified. */
  readonly farWhole?: readonly string[];
  /** Pieces left out of the distant model. */
  readonly nearOnly?: readonly string[];
  /** Light of the texels with `glow`, linear RGB; may exceed 1. */
  readonly glow?: V3;
}

const SW = 64; // swatch cell, texels
const PAD = 3;

interface Placed {
  readonly chart: Chart;
  readonly x: number;
  readonly y: number;
  readonly u0: number;
  readonly v0: number;
  /** Texels per metre. */
  readonly d: number;
}

function pack(charts: readonly Chart[], size: number, top: number): Placed[] {
  const boxes = charts.map((chart) => {
    const us = chart.verts.map((v) => v.uv[0]);
    const vs = chart.verts.map((v) => v.uv[1]);
    return { chart, u0: Math.min(...us), v0: Math.min(...vs), w: Math.max(...us) - Math.min(...us), h: Math.max(...vs) - Math.min(...vs) };
  });
  const attempt = (density: number): Placed[] | null => {
    const sorted = [...boxes].sort((a, b) => b.h * b.chart.density - a.h * a.chart.density);
    const out: Placed[] = [];
    let x = 0;
    let y = top;
    let row = 0;
    for (const b of sorted) {
      const d = density * b.chart.density;
      const w = Math.ceil(b.w * d) + PAD * 2 + 1;
      const h = Math.ceil(b.h * d) + PAD * 2 + 1;
      if (w > size) return null;
      if (x + w > size) {
        x = 0;
        y += row;
        row = 0;
      }
      if (y + h > size) return null;
      out.push({ chart: b.chart, x: x + PAD, y: y + PAD, u0: b.u0, v0: b.v0, d });
      x += w;
      row = Math.max(row, h);
    }
    return out;
  };
  let lo = 1;
  let hi = 20000;
  let best = attempt(lo);
  for (let i = 0; i < 22; i++) {
    const mid = (lo + hi) / 2;
    const r = attempt(mid);
    if (r) {
      best = r;
      lo = mid;
    } else hi = mid;
  }
  if (!best) throw new Error('charts do not fit the texture');
  return best;
}

export interface BakeResult {
  readonly glb: Buffer;
  readonly triangles: number;
  readonly drawCalls: number;
  readonly farTriangles: number;
  readonly height: number;
  readonly texelsPerMetre: number;
}

export async function bake(src: CreatureSource): Promise<BakeResult> {
  const size = src.textureSize ?? 1024;
  const swatchNames = Object.keys(src.swatches);
  const perRow = Math.floor(size / SW);
  const top = Math.ceil(swatchNames.length / perRow) * SW;
  const textured = src.charts.filter((c) => c.material === 'skin' && !c.swatch);
  const placed = pack(textured, size, top);
  const placeOf = new Map(placed.map((p) => [p.chart, p]));

  const color = Buffer.alloc(size * size * 3, 90);
  const orm = Buffer.alloc(size * size * 3, 200);
  for (let i = 0; i < orm.length; i += 3) orm[i] = 255; // no glow
  const relief = new Float32Array(size * size);
  const owner = new Int32Array(size * size).fill(-1);
  const put = (i: number, t: Texel, shade: number): void => {
    for (let k = 0; k < 3; k++) color[i * 3 + k] = Math.round(clamp(t.c[k] * shade) * 255);
    orm[i * 3] = Math.round((1 - clamp(t.glow ?? 0)) * 255); // glow, inverted: plain white where nothing shines
    orm[i * 3 + 1] = Math.round(clamp(t.rough) * 255);
    orm[i * 3 + 2] = Math.round(clamp(t.metal ?? 0) * 255);
    relief[i] = t.h ?? 0;
  };
  swatchNames.forEach((name, s) => {
    const [ox, oy] = [(s % perRow) * SW, Math.floor(s / perRow) * SW];
    for (let y = 0; y < SW; y++) for (let x = 0; x < SW; x++) put((oy + y) * size + ox + x, src.swatches[name](x / (SW - 1), y / (SW - 1)), 1);
  });

  const scene: Field = (x, y, z) => Math.min(1e3, ...src.occluders.map((f) => f(x, y, z)));
  const occlusion = (p: V3, n: V3): number => {
    let o = 0;
    for (let i = 1; i <= 4; i++) {
      const h = (src.aoReach * i) / 4;
      o += Math.max(0, h - scene(p[0] + n[0] * h, p[1] + n[1] * h, p[2] + n[2] * h)) / h / (1 + i * 0.4);
    }
    return clamp(1 - o * 0.62);
  };

  placed.forEach((pl, chartId) => {
    const { chart } = pl;
    for (let t = 0; t < chart.tris.length; t += 3) {
      const v = [0, 1, 2].map((e) => chart.verts[chart.tris[t + e]]);
      const q = v.map((w) => [(w.uv[0] - pl.u0) * pl.d + pl.x, (w.uv[1] - pl.v0) * pl.d + pl.y] as const);
      const area = (q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[2][0] - q[0][0]) * (q[1][1] - q[0][1]);
      if (Math.abs(area) < 1e-6) continue;
      const x0 = Math.max(0, Math.floor(Math.min(q[0][0], q[1][0], q[2][0]) - 1));
      const x1 = Math.min(size - 1, Math.ceil(Math.max(q[0][0], q[1][0], q[2][0]) + 1));
      const y0 = Math.max(0, Math.floor(Math.min(q[0][1], q[1][1], q[2][1]) - 1));
      const y1 = Math.min(size - 1, Math.ceil(Math.max(q[0][1], q[1][1], q[2][1]) + 1));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const i = y * size + x;
        if (owner[i] >= 0) continue;
        const [px, py] = [x + 0.5, y + 0.5];
        const b1 = ((px - q[0][0]) * (q[2][1] - q[0][1]) - (q[2][0] - q[0][0]) * (py - q[0][1])) / area;
        const b2 = ((q[1][0] - q[0][0]) * (py - q[0][1]) - (px - q[0][0]) * (q[1][1] - q[0][1])) / area;
        const b0 = 1 - b1 - b2;
        if (b0 < -1e-4 || b1 < -1e-4 || b2 < -1e-4) continue;
        const lerp = (f: (w: (typeof v)[number]) => V3): V3 => add(add(mul(f(v[0]), b0), mul(f(v[1]), b1)), mul(f(v[2]), b2));
        let p = lerp((w) => w.p);
        let n = norm(lerp((w) => w.n));
        if (chart.field) {
          p = sub(p, mul(n, clamp(chart.field(p[0], p[1], p[2]), -0.02, 0.02)));
          n = gradient(chart.field, p);
        }
        const ao = occlusion(p, n);
        put(i, src.paint({ piece: chart.piece, p, n, uv: [b0 * v[0].uv[0] + b1 * v[1].uv[0] + b2 * v[2].uv[0], b0 * v[0].uv[1] + b1 * v[1].uv[1] + b2 * v[2].uv[1]], ao }), 0.35 + 0.65 * ao);
        owner[i] = chartId;
      }
    }
  });

  // Relief to tangent-space normals (glTF: green points against +v, the image's up)
  const normal = Buffer.alloc(size * size * 3);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x;
    const o = owner[i];
    let nx = 0;
    let ny = 0;
    if (o >= 0) {
      const d = placed[o].d;
      const at = (j: number, inside: boolean): number => (inside && owner[j] === o ? relief[j] : relief[i]);
      nx = (-(at(i + 1, x + 1 < size) - at(i - 1, x > 0)) * d) / 2;
      ny = ((at(i + size, y + 1 < size) - at(i - size, y > 0)) * d) / 2;
    }
    const l = Math.hypot(nx, ny, 1);
    normal[i * 3] = Math.round(((nx / l) * 0.5 + 0.5) * 255);
    normal[i * 3 + 1] = Math.round(((ny / l) * 0.5 + 0.5) * 255);
    normal[i * 3 + 2] = Math.round(((1 / l) * 0.5 + 0.5) * 255);
  }
  // Grow every chart outwards so mip levels do not bleed the background in
  const filled = new Uint8Array(size * size);
  for (let i = 0; i < filled.length; i++) filled[i] = owner[i] >= 0 || i < top * size ? 1 : 0;
  for (let pass = 0; pass < 12; pass++) {
    const grow: Array<[number, number]> = [];
    for (let y = top; y < size; y++) for (let x = 0; x < size; x++) {
      const i = y * size + x;
      if (filled[i]) continue;
      const from = x > 0 && filled[i - 1] ? i - 1 : x + 1 < size && filled[i + 1] ? i + 1 : y > top && filled[i - size] ? i - size : y + 1 < size && filled[i + size] ? i + size : -1;
      if (from >= 0) grow.push([i, from]);
    }
    for (const [i, f] of grow) {
      for (const b of [color, orm, normal]) b.copyWithin(i * 3, f * 3, f * 3 + 3);
      filled[i] = 1;
    }
  }
  const raw = { raw: { width: size, height: size, channels: 3 as const } };
  const images = await Promise.all([
    sharp(color, raw).webp({ quality: 88, effort: 6 }).toBuffer(),
    sharp(normal, raw).webp({ quality: 88, effort: 6, smartSubsample: true }).toBuffer(),
    sharp(orm, raw).resize(size / 2, size / 2).webp({ quality: 80, effort: 6 }).toBuffer(),
  ]);

  // ------------------------------------------------------------------------- glTF
  const chunks: Buffer[] = [];
  let bytes = 0;
  const views: object[] = [];
  const accessors: object[] = [];
  const view = (data: Buffer, extra: object = {}): number => {
    const pad = (4 - (bytes % 4)) % 4;
    if (pad) chunks.push(Buffer.alloc(pad));
    bytes += pad;
    views.push({ buffer: 0, byteOffset: bytes, byteLength: data.length, ...extra });
    chunks.push(data);
    bytes += data.length;
    return views.length - 1;
  };
  const accessor = (data: Buffer, componentType: number, type: string, count: number, extra: object = {}, viewExtra: object = {}): number => {
    accessors.push({ bufferView: view(data, viewExtra), componentType, type, count, ...extra });
    return accessors.length - 1;
  };

  const boneIndex = new Map(src.bones.map((b, i) => [b.name, i]));
  const groups = new Map<string, Chart[]>();
  for (const c of src.charts) groups.set(c.material, [...(groups.get(c.material) ?? []), c]);
  let triangles = 0;
  let minY = Infinity;
  let maxY = -Infinity;
  const materials: object[] = [];
  let farTriangles = 0;
  const farPrimitives: object[] = [];
  const primitives = [...groups].map(([name, charts]) => {
    const n = charts.reduce((s, c) => s + c.verts.length, 0);
    const pos = Buffer.alloc(n * 12);
    const nor = Buffer.alloc(n * 4);
    const uv = Buffer.alloc(n * 4);
    const joints = Buffer.alloc(n * 4);
    const weights = Buffer.alloc(n * 4);
    const index: number[] = [];
    const solid: number[] = []; // without hair, claws and teeth
    const whole: number[] = [];
    const xyz = new Float32Array(n * 3);
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    let at = 0;
    for (const c of charts) {
      const base = at;
      const pl = placeOf.get(c);
      const sw = c.swatch ? swatchNames.indexOf(c.swatch) : -1;
      if (c.swatch && sw < 0 && name === 'skin') throw new Error(`${src.id}: unknown swatch ${c.swatch}`);
      for (const v of c.verts) {
        for (let k = 0; k < 3; k++) {
          pos.writeFloatLE(v.p[k], at * 12 + k * 4);
          xyz[at * 3 + k] = v.p[k];
          nor.writeInt8(Math.round(clamp(v.n[k], -1, 1) * 127), at * 4 + k);
          min[k] = Math.min(min[k], Math.fround(v.p[k]));
          max[k] = Math.max(max[k], Math.fround(v.p[k]));
        }
        let [tx, ty] = [0, 0];
        if (pl) [tx, ty] = [(v.uv[0] - pl.u0) * pl.d + pl.x, (v.uv[1] - pl.v0) * pl.d + pl.y];
        else if (sw >= 0) [tx, ty] = [(sw % perRow) * SW + 3 + v.uv[0] * (SW - 6), Math.floor(sw / perRow) * SW + 3 + v.uv[1] * (SW - 6)];
        uv.writeUInt16LE(Math.round(clamp(tx / size) * 65535), at * 4);
        uv.writeUInt16LE(Math.round(clamp(ty / size) * 65535), at * 4 + 2);
        let left = 255;
        v.skin.forEach(([bone, w], k) => {
          const b = boneIndex.get(bone);
          if (b === undefined) throw new Error(`${src.id}: unknown bone ${bone}`);
          const q = k === v.skin.length - 1 ? left : Math.min(left, Math.round(w * 255));
          joints.writeUInt8(q > 0 ? b : 0, at * 4 + k);
          weights.writeUInt8(q, at * 4 + k);
          left -= q;
        });
        at++;
      }
      for (let t = 0; t < c.tris.length; t += 3) {
        const tri = [c.tris[t], c.tris[t + 1], c.tris[t + 2]];
        const [a, b, d] = tri.map((i) => c.verts[i]);
        const face = cross(sub(b.p, a.p), sub(d.p, a.p));
        if (dot(face, add(add(a.n, b.n), d.n)) < 0) tri.reverse();
        index.push(...tri.map((i) => i + base));
        if ((!c.swatch || name !== 'skin' || src.farTriangles) && !src.nearOnly?.includes(c.piece)) (src.farWhole?.includes(c.piece) ? whole : solid).push(...tri.map((i) => i + base));
      }
    }
    triangles += index.length / 3;
    minY = Math.min(minY, min[1]);
    maxY = Math.max(maxY, max[1]);
    if (n > 65535) throw new Error(`${src.id}: too many vertices`);
    const plain = src.materials?.[name];
    if (name === 'skin') {
      materials.push({ name, pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicRoughnessTexture: { index: 2 } }, normalTexture: { index: 1 } });
    } else {
      if (!plain) throw new Error(`${src.id}: material ${name} is not described`);
      materials.push({
        name,
        pbrMetallicRoughness: { baseColorFactor: [...plain.color, plain.opacity ?? 1], roughnessFactor: plain.rough, metallicFactor: 0 },
        ...(plain.emissive ? { emissiveFactor: plain.emissive } : {}),
        ...(plain.opacity !== undefined ? { alphaMode: 'BLEND' } : {}),
      });
    }
    const attributes = {
        POSITION: accessor(pos, 5126, 'VEC3', n, { min, max }, { target: 34962 }),
        NORMAL: accessor(nor, 5120, 'VEC3', n, { normalized: true }, { target: 34962, byteStride: 4 }),
        TEXCOORD_0: accessor(uv, 5123, 'VEC2', n, { normalized: true }, { target: 34962 }),
        JOINTS_0: accessor(joints, 5121, 'VEC4', n, {}, { target: 34962 }),
        WEIGHTS_0: accessor(weights, 5121, 'VEC4', n, { normalized: true }, { target: 34962 }),
    };
    const material = materials.length - 1;
    const indices = (list: ArrayLike<number>): number => accessor(Buffer.from(Uint16Array.from(list).buffer), 5123, 'SCALAR', list.length, {}, { target: 34963 });
    if (src.far.includes(name)) {
      const goal = (src.farTriangles ?? Math.min(1600, Math.floor((solid.length * 0.28) / 3))) * 3 - whole.length;
      let less: Uint32Array = new Uint32Array(solid);
      for (let error = 0.06; error < 1 && less.length > goal * 1.05; error *= 1.6) [less] = MeshoptSimplifier.simplify(new Uint32Array(solid), xyz, 3, goal, error);
      if (whole.length) less = Uint32Array.from([...less, ...whole]);
      farTriangles += less.length / 3;
      farPrimitives.push({ attributes, indices: indices(less), material });
    }
    return { attributes, indices: indices(index), material };
  });
  const ibm = Buffer.alloc(src.bones.length * 64);
  src.bones.forEach((b, i) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -b.at[0], -b.at[1], -b.at[2], 1].forEach((v, k) => ibm.writeFloatLE(v, i * 64 + k * 4)));
  const ibmAcc = accessor(ibm, 5126, 'MAT4', src.bones.length);
  const imageViews = images.map((b) => view(b));
  const nodes = [
    ...src.bones.map((b) => {
      const parent = b.parent === null ? ([0, 0, 0] as V3) : src.bones[boneIndex.get(b.parent)!].at;
      const children = src.bones.flatMap((c, i) => (c.parent === b.name ? [i] : []));
      return { name: b.name, translation: sub(b.at, parent), ...(children.length ? { children } : {}) };
    }),
    { name: src.id, mesh: 0, skin: 0 },
    { name: `${src.id}_far`, mesh: 1, skin: 0 },
  ];
  const height = maxY - Math.min(0, minY);
  const json = {
    asset: { version: '2.0', generator: 'hub-city build:creatures', extras: { height: src.height, ...(src.glow ? { glow: src.glow } : {}) } },
    extensionsUsed: ['KHR_mesh_quantization', 'EXT_texture_webp'],
    extensionsRequired: ['KHR_mesh_quantization', 'EXT_texture_webp'],
    scene: 0,
    scenes: [{ nodes: [...src.bones.flatMap((b, i) => (b.parent === null ? [i] : [])), src.bones.length, src.bones.length + 1] }],
    nodes,
    meshes: [
      { name: src.id, primitives },
      { name: `${src.id}_far`, primitives: farPrimitives },
    ],
    skins: [{ inverseBindMatrices: ibmAcc, joints: src.bones.map((_, i) => i) }],
    materials,
    textures: imageViews.map((_, i) => ({ sampler: 0, extensions: { EXT_texture_webp: { source: i } } })),
    images: imageViews.map((v) => ({ bufferView: v, mimeType: 'image/webp' })),
    samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 }],
    buffers: [{ byteLength: bytes }],
    bufferViews: views,
    accessors,
  };
  const pad4 = (b: Buffer, fill: number): Buffer => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4, fill)]);
  const jsonChunk = pad4(Buffer.from(JSON.stringify(json)), 0x20);
  const binChunk = pad4(Buffer.concat(chunks), 0);
  const head = Buffer.alloc(20);
  head.writeUInt32LE(0x46546c67, 0);
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(28 + jsonChunk.length + binChunk.length, 8);
  head.writeUInt32LE(jsonChunk.length, 12);
  head.writeUInt32LE(0x4e4f534a, 16);
  const binHead = Buffer.alloc(8);
  binHead.writeUInt32LE(binChunk.length, 0);
  binHead.writeUInt32LE(0x004e4942, 4);
  return { glb: Buffer.concat([head, jsonChunk, binHead, binChunk]), triangles, farTriangles, drawCalls: primitives.length, height, texelsPerMetre: Math.round(placed[0]?.d ?? 0) };
}
