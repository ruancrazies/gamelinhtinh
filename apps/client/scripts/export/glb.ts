/**
 * GLB for game engines: a single mesh with plain float positions and no node transform, one primitive per material.
 * (The game's own files are quantized, which moves scale and offset into the nodes; importers that split meshes lose them.)
 */
export interface EnginePart {
  material: string;
  positions: Float32Array;
  normals: Float32Array;
  /** Linear rgb. */
  colors: Float32Array;
  uvs: Float32Array;
  roughness: number;
  metalness: number;
  emissive: boolean;
}

const padded = (b: Buffer, fill = 0): Buffer => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4, fill)]);

export function writeEngineGlb(name: string, parts: readonly EnginePart[]): Buffer {
  const chunks: Buffer[] = [];
  const bufferViews: object[] = [];
  const accessors: object[] = [];
  let offset = 0;
  const attribute = (data: Float32Array | Uint8Array, type: string, count: number, extra: object = {}): number => {
    const b = padded(Buffer.from(data.buffer, data.byteOffset, data.byteLength));
    bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: data.byteLength, target: 34962 });
    chunks.push(b);
    offset += b.length;
    accessors.push({ bufferView: bufferViews.length - 1, componentType: data instanceof Uint8Array ? 5121 : 5126, count, type, ...extra });
    return accessors.length - 1;
  };
  const primitives = parts.map((p, material) => {
    const n = p.positions.length / 3;
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    p.positions.forEach((v, i) => {
      min[i % 3] = Math.min(min[i % 3], v);
      max[i % 3] = Math.max(max[i % 3], v);
    });
    const rgba = new Uint8Array(n * 4).fill(255);
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) rgba[i * 4 + k] = Math.round(Math.max(0, Math.min(1, p.colors[i * 3 + k])) * 255);
    return {
      material,
      attributes: {
        POSITION: attribute(p.positions, 'VEC3', n, { min, max }),
        NORMAL: attribute(p.normals, 'VEC3', n),
        COLOR_0: attribute(rgba, 'VEC4', n, { normalized: true }),
        TEXCOORD_0: attribute(p.uvs, 'VEC2', n),
      },
    };
  });
  const json = {
    asset: { version: '2.0', generator: 'hub-city export' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name, mesh: 0 }],
    meshes: [{ name, primitives }],
    materials: parts.map((p) => ({
      name: `M_${p.material}`,
      doubleSided: true,
      pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], roughnessFactor: p.roughness, metallicFactor: p.metalness },
      ...(p.emissive ? { emissiveFactor: [1, 1, 1] } : {}),
    })),
    accessors,
    bufferViews,
    buffers: [{ byteLength: offset }],
  };
  const text = padded(Buffer.from(JSON.stringify(json)), 0x20);
  const bin = Buffer.concat(chunks);
  const head = Buffer.alloc(20);
  head.writeUInt32LE(0x46546c67, 0);
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(28 + text.length + bin.length, 8);
  head.writeUInt32LE(text.length, 12);
  head.writeUInt32LE(0x4e4f534a, 16);
  const binHead = Buffer.alloc(8);
  binHead.writeUInt32LE(bin.length, 0);
  binHead.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([head, text, binHead, bin]);
}
