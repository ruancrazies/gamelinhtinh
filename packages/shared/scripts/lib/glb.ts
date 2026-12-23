/**
 * Minimal glTF 2.0 binary (GLB) reader / writer for the mesh-landmark pipeline (Phase 6). No dependencies.
 *
 * Writer: one node per mesh part, indexed triangles, PBR factor materials, with `KHR_mesh_quantization`:
 *   POSITION -> normalized int16 (dequantized by the node's translation + scale), NORMAL -> normalized int8,
 *   COLOR_0 -> normalized uint8. About 2.4x smaller than float32 and decoded by Three's GLTFLoader natively.
 * Reader: what Blender's glTF exporter writes (float or normalized integer accessors, node hierarchy with TRS or
 * matrix), flattened to world-space parts named after their node.
 */

export interface PbrMaterial {
  readonly name: string;
  readonly baseColor: readonly [number, number, number];
  readonly roughness: number;
  readonly metalness: number;
  readonly emissive?: readonly [number, number, number];
}

export interface MeshPart {
  readonly name: string;
  /** xyz per vertex, landmark-local metres. */
  readonly positions: Float32Array;
  /** Unit normals per vertex. */
  readonly normals: Float32Array;
  /** Optional linear rgb 0..1 per vertex (multiplies the material base colour). */
  readonly colors?: Float32Array;
  readonly indices: Uint32Array;
  readonly material: PbrMaterial;
}

const GLB_MAGIC = 0x46546c67;
const CHUNK_JSON = 0x4e4f534a;
const CHUNK_BIN = 0x004e4942;

const FLOAT = 5126;
const BYTE = 5120;
const UNSIGNED_BYTE = 5121;
const SHORT = 5122;
const UNSIGNED_SHORT = 5123;
const UNSIGNED_INT = 5125;

class BinWriter {
  private chunks: Buffer[] = [];
  private length = 0;
  readonly views: Record<string, unknown>[] = [];

  /** Appends a 4-byte aligned buffer view and returns its index. */
  add(data: Buffer, target?: number, byteStride?: number): number {
    const pad = (4 - (this.length % 4)) % 4;
    if (pad) {
      this.chunks.push(Buffer.alloc(pad));
      this.length += pad;
    }
    const view: Record<string, unknown> = { buffer: 0, byteOffset: this.length, byteLength: data.byteLength };
    if (target) view.target = target;
    if (byteStride) view.byteStride = byteStride;
    this.chunks.push(data);
    this.length += data.byteLength;
    this.views.push(view);
    return this.views.length - 1;
  }

  bytes(): Buffer {
    const out = Buffer.concat(this.chunks);
    const pad = (4 - (out.byteLength % 4)) % 4;
    return pad ? Buffer.concat([out, Buffer.alloc(pad)]) : out;
  }
}

/** Encodes parts as a quantized GLB. */
export function writeGlb(parts: readonly MeshPart[], generator = 'hub-city build:landmarks'): Buffer {
  const bin = new BinWriter();
  const accessors: Record<string, unknown>[] = [];
  const meshes: Record<string, unknown>[] = [];
  const nodes: Record<string, unknown>[] = [];
  const materials: Record<string, unknown>[] = [];
  const materialIndex = new Map<string, number>();

  for (const part of parts) {
    const n = part.positions.length / 3;
    if (n === 0 || part.indices.length === 0) continue;
    let mat = materialIndex.get(part.material.name);
    if (mat === undefined) {
      const m = part.material;
      const entry: Record<string, unknown> = {
        name: m.name,
        pbrMetallicRoughness: { baseColorFactor: [...m.baseColor, 1], roughnessFactor: m.roughness, metallicFactor: m.metalness },
      };
      if (m.emissive && m.emissive.some((v) => v > 0)) entry.emissiveFactor = [...m.emissive];
      materials.push(entry);
      mat = materials.length - 1;
      materialIndex.set(m.name, mat);
    }

    // Quantize positions into [-32767, 32767] around the part's bounding-box centre
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 3; k++) {
        const v = part.positions[i * 3 + k];
        if (v < min[k]) min[k] = v;
        if (v > max[k]) max[k] = v;
      }
    }
    const centre = [0, 1, 2].map((k) => (min[k] + max[k]) / 2);
    const half = [0, 1, 2].map((k) => Math.max((max[k] - min[k]) / 2, 1e-6));
    const pos = Buffer.alloc(n * 8);
    const qMin = [32767, 32767, 32767];
    const qMax = [-32767, -32767, -32767];
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 3; k++) {
        const q = Math.round(((part.positions[i * 3 + k] - centre[k]) / half[k]) * 32767);
        const c = Math.max(-32767, Math.min(32767, q));
        pos.writeInt16LE(c, i * 8 + k * 2);
        if (c < qMin[k]) qMin[k] = c;
        if (c > qMax[k]) qMax[k] = c;
      }
    }
    const posView = bin.add(pos, 34962, 8);
    accessors.push({
      bufferView: posView, componentType: SHORT, normalized: true, count: n, type: 'VEC3',
      // glTF 2.0 §3.7.2.1: accessor min/max for normalized integer accessors MUST be stored in raw integer units
      // (GLTFLoader normalizes them by 1/32767 when computing boundingBox/boundingSphere!).
      min: qMin, max: qMax,
    });
    const posAcc = accessors.length - 1;

    // Normals are stored for the quantized (scaled) mesh: the loader applies the node's inverse-transpose scale
    const nor = Buffer.alloc(n * 4);
    for (let i = 0; i < n; i++) {
      let nx = part.normals[i * 3] * half[0];
      let ny = part.normals[i * 3 + 1] * half[1];
      let nz = part.normals[i * 3 + 2] * half[2];
      const l = Math.hypot(nx, ny, nz) || 1;
      nx /= l;
      ny /= l;
      nz /= l;
      nor.writeInt8(Math.round(nx * 127), i * 4);
      nor.writeInt8(Math.round(ny * 127), i * 4 + 1);
      nor.writeInt8(Math.round(nz * 127), i * 4 + 2);
    }
    accessors.push({ bufferView: bin.add(nor, 34962, 4), componentType: BYTE, normalized: true, count: n, type: 'VEC3' });
    const norAcc = accessors.length - 1;

    const attributes: Record<string, number> = { POSITION: posAcc, NORMAL: norAcc };
    if (part.colors) {
      const col = Buffer.alloc(n * 4);
      for (let i = 0; i < n; i++) {
        for (let k = 0; k < 3; k++) col.writeUInt8(Math.round(Math.max(0, Math.min(1, part.colors[i * 3 + k])) * 255), i * 4 + k);
        col.writeUInt8(255, i * 4 + 3);
      }
      accessors.push({ bufferView: bin.add(col, 34962, 4), componentType: UNSIGNED_BYTE, normalized: true, count: n, type: 'VEC4' });
      attributes.COLOR_0 = accessors.length - 1;
    }

    const wide = n > 65535;
    const idx = Buffer.alloc(part.indices.length * (wide ? 4 : 2));
    for (let i = 0; i < part.indices.length; i++) {
      if (wide) idx.writeUInt32LE(part.indices[i], i * 4);
      else idx.writeUInt16LE(part.indices[i], i * 2);
    }
    accessors.push({
      bufferView: bin.add(idx, 34963), componentType: wide ? UNSIGNED_INT : UNSIGNED_SHORT, count: part.indices.length, type: 'SCALAR',
    });
    const idxAcc = accessors.length - 1;

    meshes.push({ name: part.name, primitives: [{ attributes, indices: idxAcc, material: mat, mode: 4 }] });
    nodes.push({ name: part.name, mesh: meshes.length - 1, translation: centre, scale: half });
  }

  const binBytes = bin.bytes();
  const json = {
    asset: { version: '2.0', generator },
    extensionsUsed: ['KHR_mesh_quantization'],
    extensionsRequired: ['KHR_mesh_quantization'],
    scene: 0,
    scenes: [{ nodes: nodes.map((_, i) => i) }],
    nodes,
    meshes,
    materials,
    accessors,
    bufferViews: bin.views,
    buffers: [{ byteLength: binBytes.byteLength }],
  };
  let jsonBytes = Buffer.from(JSON.stringify(json), 'utf8');
  const jpad = (4 - (jsonBytes.byteLength % 4)) % 4;
  if (jpad) jsonBytes = Buffer.concat([jsonBytes, Buffer.alloc(jpad, 0x20)]);

  const header = Buffer.alloc(12);
  header.writeUInt32LE(GLB_MAGIC, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + jsonBytes.byteLength + 8 + binBytes.byteLength, 8);
  const jh = Buffer.alloc(8);
  jh.writeUInt32LE(jsonBytes.byteLength, 0);
  jh.writeUInt32LE(CHUNK_JSON, 4);
  const bh = Buffer.alloc(8);
  bh.writeUInt32LE(binBytes.byteLength, 0);
  bh.writeUInt32LE(CHUNK_BIN, 4);
  return Buffer.concat([header, jh, jsonBytes, bh, binBytes]);
}

// ------------------------------------------------------------------------------------------------- reader

type Mat4 = number[];

function identity(): Mat4 {
  return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
}

/** Column-major 4x4 multiply a * b. */
function mul(a: Mat4, b: Mat4): Mat4 {
  const o = new Array<number>(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}

function trs(t: number[] = [0, 0, 0], q: number[] = [0, 0, 0, 1], s: number[] = [1, 1, 1]): Mat4 {
  const [x, y, z, w] = q;
  const m = [
    1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0,
    2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0,
    2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0,
    t[0], t[1], t[2], 1,
  ];
  for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) m[c * 4 + r] *= s[c];
  return m;
}

interface GltfJson {
  nodes?: { name?: string; mesh?: number; children?: number[]; matrix?: number[]; translation?: number[]; rotation?: number[]; scale?: number[] }[];
  meshes?: { name?: string; primitives: { attributes: Record<string, number>; indices?: number; material?: number; mode?: number }[] }[];
  materials?: { name?: string; pbrMetallicRoughness?: { baseColorFactor?: number[]; roughnessFactor?: number; metallicFactor?: number }; emissiveFactor?: number[] }[];
  accessors?: { bufferView?: number; byteOffset?: number; componentType: number; normalized?: boolean; count: number; type: string }[];
  bufferViews?: { buffer: number; byteOffset?: number; byteLength: number; byteStride?: number }[];
  scenes?: { nodes: number[] }[];
  scene?: number;
}

const COMPONENTS: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const SIZES: Record<number, number> = { [BYTE]: 1, [UNSIGNED_BYTE]: 1, [SHORT]: 2, [UNSIGNED_SHORT]: 2, [UNSIGNED_INT]: 4, [FLOAT]: 4 };

function readAccessor(json: GltfJson, bin: Buffer, index: number): Float64Array {
  const acc = json.accessors![index];
  const comps = COMPONENTS[acc.type];
  const out = new Float64Array(acc.count * comps);
  if (acc.bufferView === undefined) return out;
  const view = json.bufferViews![acc.bufferView];
  const size = SIZES[acc.componentType];
  const stride = view.byteStride ?? size * comps;
  const base = (view.byteOffset ?? 0) + (acc.byteOffset ?? 0);
  for (let i = 0; i < acc.count; i++) {
    for (let k = 0; k < comps; k++) {
      const o = base + i * stride + k * size;
      let v: number;
      switch (acc.componentType) {
        case FLOAT: v = bin.readFloatLE(o); break;
        case BYTE: v = bin.readInt8(o); if (acc.normalized) v = Math.max(v / 127, -1); break;
        case UNSIGNED_BYTE: v = bin.readUInt8(o); if (acc.normalized) v /= 255; break;
        case SHORT: v = bin.readInt16LE(o); if (acc.normalized) v = Math.max(v / 32767, -1); break;
        case UNSIGNED_SHORT: v = bin.readUInt16LE(o); if (acc.normalized) v /= 65535; break;
        case UNSIGNED_INT: v = bin.readUInt32LE(o); break;
        default: throw new Error(`Unsupported accessor component type ${acc.componentType}`);
      }
      out[i * comps + k] = v;
    }
  }
  return out;
}

/** Reads a GLB into world-space triangle parts (one per primitive, named after its node). */
export function readGlb(buf: Buffer): MeshPart[] {
  if (buf.readUInt32LE(0) !== GLB_MAGIC) throw new Error('Not a GLB file');
  let off = 12;
  let json: GltfJson | null = null;
  let bin: Buffer = Buffer.alloc(0);
  while (off < buf.byteLength) {
    const len = buf.readUInt32LE(off);
    const type = buf.readUInt32LE(off + 4);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === CHUNK_JSON) json = JSON.parse(data.toString('utf8')) as GltfJson;
    else if (type === CHUNK_BIN) bin = data;
    off += 8 + len;
  }
  if (!json) throw new Error('GLB has no JSON chunk');
  const g = json;
  const parts: MeshPart[] = [];
  const visit = (ni: number, parent: Mat4): void => {
    const node = g.nodes![ni];
    const local = node.matrix ? node.matrix.slice() : trs(node.translation, node.rotation, node.scale);
    const world = mul(parent, local);
    if (node.mesh !== undefined) {
      const mesh = g.meshes![node.mesh];
      mesh.primitives.forEach((prim, pi) => {
        if ((prim.mode ?? 4) !== 4) return;
        const p = readAccessor(g, bin, prim.attributes.POSITION);
        const nIn = prim.attributes.NORMAL !== undefined ? readAccessor(g, bin, prim.attributes.NORMAL) : null;
        const cIn = prim.attributes.COLOR_0 !== undefined ? readAccessor(g, bin, prim.attributes.COLOR_0) : null;
        const cComps = prim.attributes.COLOR_0 !== undefined ? COMPONENTS[g.accessors![prim.attributes.COLOR_0].type] : 3;
        const n = p.length / 3;
        const positions = new Float32Array(n * 3);
        const normals = new Float32Array(n * 3);
        // Normal matrix = inverse transpose of the upper 3x3 (by cofactors)
        const m = world;
        const a = [m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]];
        const cof = [
          a[4] * a[8] - a[5] * a[7], a[5] * a[6] - a[3] * a[8], a[3] * a[7] - a[4] * a[6],
          a[2] * a[7] - a[1] * a[8], a[0] * a[8] - a[2] * a[6], a[1] * a[6] - a[0] * a[7],
          a[1] * a[5] - a[2] * a[4], a[2] * a[3] - a[0] * a[5], a[0] * a[4] - a[1] * a[3],
        ];
        for (let i = 0; i < n; i++) {
          const x = p[i * 3];
          const y = p[i * 3 + 1];
          const z = p[i * 3 + 2];
          positions[i * 3] = m[0] * x + m[4] * y + m[8] * z + m[12];
          positions[i * 3 + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
          positions[i * 3 + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
          if (nIn) {
            const nx = nIn[i * 3];
            const ny = nIn[i * 3 + 1];
            const nz = nIn[i * 3 + 2];
            const wx = cof[0] * nx + cof[3] * ny + cof[6] * nz;
            const wy = cof[1] * nx + cof[4] * ny + cof[7] * nz;
            const wz = cof[2] * nx + cof[5] * ny + cof[8] * nz;
            const l = Math.hypot(wx, wy, wz) || 1;
            normals[i * 3] = wx / l;
            normals[i * 3 + 1] = wy / l;
            normals[i * 3 + 2] = wz / l;
          }
        }
        const indices = prim.indices !== undefined ? Uint32Array.from(readAccessor(g, bin, prim.indices)) : Uint32Array.from({ length: n }, (_, i) => i);
        if (!nIn) computeFlatNormals(positions, indices, normals);
        let colors: Float32Array | undefined;
        if (cIn) {
          colors = new Float32Array(n * 3);
          for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) colors[i * 3 + k] = cIn[i * cComps + k];
        }
        const mi = prim.material;
        const gm = mi !== undefined ? g.materials![mi] : undefined;
        const bc = gm?.pbrMetallicRoughness?.baseColorFactor ?? [1, 1, 1, 1];
        const em = gm?.emissiveFactor ?? [0, 0, 0];
        parts.push({
          name: mesh.primitives.length > 1 ? `${node.name ?? mesh.name ?? 'mesh'}#${pi}` : (node.name ?? mesh.name ?? 'mesh'),
          positions,
          normals,
          colors,
          indices,
          material: {
            name: gm?.name ?? `material_${mi ?? 'default'}`,
            baseColor: [bc[0], bc[1], bc[2]],
            roughness: gm?.pbrMetallicRoughness?.roughnessFactor ?? 1,
            metalness: gm?.pbrMetallicRoughness?.metallicFactor ?? 1,
            emissive: [em[0], em[1], em[2]],
          },
        });
      });
    }
    for (const c of node.children ?? []) visit(c, world);
  };
  const roots = g.scenes?.[g.scene ?? 0]?.nodes ?? [];
  for (const r of roots) visit(r, identity());
  return parts;
}

/** Area-weighted vertex normals for parts that come without normals. */
export function computeFlatNormals(positions: Float32Array, indices: Uint32Array, out: Float32Array): void {
  out.fill(0);
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t] * 3;
    const b = indices[t + 1] * 3;
    const c = indices[t + 2] * 3;
    const ux = positions[b] - positions[a];
    const uy = positions[b + 1] - positions[a + 1];
    const uz = positions[b + 2] - positions[a + 2];
    const vx = positions[c] - positions[a];
    const vy = positions[c + 1] - positions[a + 1];
    const vz = positions[c + 2] - positions[a + 2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    for (const v of [a, b, c]) {
      out[v] += nx;
      out[v + 1] += ny;
      out[v + 2] += nz;
    }
  }
  for (let i = 0; i < out.length; i += 3) {
    const l = Math.hypot(out[i], out[i + 1], out[i + 2]) || 1;
    out[i] /= l;
    out[i + 1] /= l;
    out[i + 2] /= l;
  }
}
