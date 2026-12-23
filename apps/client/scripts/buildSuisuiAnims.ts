/**
 * Suisui animation pack: `npm run build:suisui-anims [-- <animations dir>]`.
 *
 * Input: the FemaleM base-animation GLBs (Bip001 rig shared by every FemaleM character, Suisui included), by default
 * in `D:/linh tinh/models/GLB/animations`, and the Suisui model at `apps/client/public/assets/characters/suisui/suisui.glb`.
 * Output: `apps/client/public/assets/characters/suisui/suisui_anims.glb`: only the clips the player uses (CLIPS), only the
 * channels of bones Suisui has with the same rest pose, root motion dropped (the game moves the character), rotation
 * keys stored as normalized int16 (glTF core). One flat node per animated bone, no meshes.
 *
 * Dropped channels:
 *   - every channel on `Root` and the skeleton root (root motion);
 *   - bones Suisui lacks (another FemaleM character's hair / skirt) or has with a different rest pose (her own hair
 *     and props: the source would pull them into the wrong place);
 *   - translation / scale channels that never leave Suisui's rest value (bone lengths are fixed).
 * Clips do not all animate the same bones: SuisuiAvatar fills the gaps with rest-pose tracks at load.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const SOURCE_DIR = resolve(process.argv[2] ?? 'D:/linh tinh/models/GLB/animations');
const MODEL = resolve('apps/client/public/assets/characters/suisui/suisui.glb');
const OUT = resolve('apps/client/public/assets/characters/suisui/suisui_anims.glb');

/** [source file, clip name]: the clips SuisuiAvatar plays (see its CLIP table for which game state uses which). */
const CLIPS: readonly (readonly [string, string])[] = [
  ['FemaleM_BaseAnim.glb', 'Stand1'],
  ['FemaleM_BaseAnim.glb', 'Run_F'],
  ['FemaleM_BaseAnim.glb', 'Sprint_F'],
  ['FemaleM_BaseAnim.glb', 'Jump_Run_LF'],
  ['FemaleM_BaseAnim.glb', 'Fall_Loop'],
  ['FemaleM_BaseAnim.glb', 'Land_Light'],
  ['FemaleM_BaseAnim.glb', 'Super_Sprint_Start_F'],
  ['FemaleM_BaseAnim.glb', 'Jump_Second_B'],
  ['FemaleM_BaseAnim.glb', 'Behit_S_L'],
  ['FemaleM_BaseAnim.glb', 'Behit_S_R'],
  ['FemaleM_BaseAnim.glb', 'Behit_B_L'],
  ['FemaleM_BaseAnim.glb', 'Behit_B_R'],
  ['FemaleM_BaseAnim.glb', 'Death'],
  ['FemaleM_BaseAnim.glb', 'StandUp'],
  ['FemaleM_BaseAnim.glb', 'Stand_Control'],
  ['FemaleM_BaseAnim.glb', 'AM_Summon'],
];

const FLOAT = 5126;
const SHORT = 5122;
const ROOT_MOTION_NODES = /^(Root|.*_Skeleton)$/;

interface GltfNode { name?: string; children?: number[]; rotation?: number[]; translation?: number[]; scale?: number[] }
interface GltfAccessor { bufferView?: number; byteOffset?: number; componentType: number; normalized?: boolean; count: number; type: string; min?: number[]; max?: number[]; sparse?: unknown }
interface GltfBufferView { buffer: number; byteOffset?: number; byteLength: number; byteStride?: number }
interface GltfChannel { sampler: number; target: { node: number; path: 'translation' | 'rotation' | 'scale' | 'weights' } }
interface GltfSampler { input: number; output: number; interpolation?: string }
interface GltfAnimation { name?: string; channels: GltfChannel[]; samplers: GltfSampler[] }
interface Gltf {
  asset: { version: string; generator?: string };
  scene?: number;
  scenes?: { nodes: number[] }[];
  nodes: GltfNode[];
  accessors: GltfAccessor[];
  bufferViews: GltfBufferView[];
  buffers: { byteLength: number }[];
  animations?: GltfAnimation[];
}

function readGlb(file: string): { json: Gltf; bin: Buffer } {
  const buf = readFileSync(file);
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error(`${file}: not a GLB`);
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8')) as Gltf;
  const binLen = buf.readUInt32LE(20 + jsonLen);
  return { json, bin: buf.subarray(28 + jsonLen, 28 + jsonLen + binLen) };
}

const COMPONENTS: Record<string, number> = { SCALAR: 1, VEC3: 3, VEC4: 4 };

function readFloats(g: { json: Gltf; bin: Buffer }, index: number): Float32Array {
  const a = g.json.accessors[index];
  const n = COMPONENTS[a.type];
  if (a.componentType !== FLOAT || a.sparse || a.bufferView === undefined || !n) throw new Error(`accessor ${index}: unsupported layout`);
  const bv = g.json.bufferViews[a.bufferView];
  const stride = bv.byteStride ?? n * 4;
  const out = new Float32Array(a.count * n);
  const base = (bv.byteOffset ?? 0) + (a.byteOffset ?? 0);
  for (let i = 0; i < a.count; i++) for (let c = 0; c < n; c++) out[i * n + c] = g.bin.readFloatLE(base + i * stride + c * 4);
  return out;
}

const near = (v: Float32Array, rest: readonly number[], eps: number): boolean => {
  for (let i = 0; i < v.length; i++) if (Math.abs(v[i] - rest[i % rest.length]) > eps) return false;
  return true;
};

const model = readGlb(MODEL).json;
const modelNodes = new Map(model.nodes.map((n) => [n.name ?? '', n]));
/** Suisui bones whose rest pose matches the source rig, keyed by name. */
function sameRest(src: GltfNode): boolean {
  const m = modelNodes.get(src.name ?? '');
  if (!m) return false;
  const q = src.rotation ?? [0, 0, 0, 1], p = m.rotation ?? [0, 0, 0, 1];
  if (Math.abs(q[0] * p[0] + q[1] * p[1] + q[2] * p[2] + q[3] * p[3]) < 0.999) return false;
  const t = src.translation ?? [0, 0, 0], u = m.translation ?? [0, 0, 0];
  return Math.hypot(t[0] - u[0], t[1] - u[1], t[2] - u[2]) < 0.005;
}

// --- output builders ---
const chunks: Buffer[] = [];
let binLength = 0;
const out: Gltf = { asset: { version: '2.0', generator: 'hub-city build:suisui-anims' }, scene: 0, scenes: [{ nodes: [] }], nodes: [], accessors: [], bufferViews: [], buffers: [], animations: [] };
const nodeIndex = new Map<string, number>();

function push(data: Buffer): number {
  const pad = (4 - (binLength % 4)) % 4;
  if (pad) { chunks.push(Buffer.alloc(pad)); binLength += pad; }
  out.bufferViews.push({ buffer: 0, byteOffset: binLength, byteLength: data.length });
  chunks.push(data);
  binLength += data.length;
  return out.bufferViews.length - 1;
}

function addFloatAccessor(v: Float32Array, type: string, minMax: boolean): number {
  const view = push(Buffer.from(v.buffer, v.byteOffset, v.byteLength));
  const acc: GltfAccessor = { bufferView: view, componentType: FLOAT, count: v.length / COMPONENTS[type], type };
  if (minMax) { acc.min = [v[0]]; acc.max = [v[v.length - 1]]; }
  out.accessors.push(acc);
  return out.accessors.length - 1;
}

function addQuatAccessor(v: Float32Array): number {
  const q = new Int16Array(v.length);
  for (let i = 0; i < v.length; i++) q[i] = Math.round(Math.max(-1, Math.min(1, v[i])) * 32767);
  const view = push(Buffer.from(q.buffer));
  out.accessors.push({ bufferView: view, componentType: SHORT, normalized: true, count: v.length / 4, type: 'VEC4' });
  return out.accessors.length - 1;
}

function nodeFor(name: string): number {
  let i = nodeIndex.get(name);
  if (i === undefined) {
    const m = modelNodes.get(name)!;
    out.nodes.push({ name, rotation: m.rotation, translation: m.translation, scale: m.scale });
    i = out.nodes.length - 1;
    nodeIndex.set(name, i);
    out.scenes![0].nodes.push(i);
  }
  return i;
}

const sources = new Map<string, { json: Gltf; bin: Buffer }>();
let kept = 0, dropped = 0;
for (const [file, clip] of CLIPS) {
  let src = sources.get(file);
  if (!src) { src = readGlb(join(SOURCE_DIR, file)); sources.set(file, src); }
  const anim = src.json.animations?.find((a) => a.name === clip);
  if (!anim) throw new Error(`${file}: clip ${clip} missing`);
  const res: GltfAnimation = { name: clip, channels: [], samplers: [] };
  const times = new Map<number, number>();
  let duration = 0;
  for (const ch of anim.channels) {
    const node = src.json.nodes[ch.target.node];
    const name = node.name ?? '';
    const s = anim.samplers[ch.sampler];
    if (ROOT_MOTION_NODES.test(name) || ch.target.path === 'weights' || !sameRest(node)) { dropped++; continue; }
    const values = readFloats(src, s.output);
    const m = modelNodes.get(name)!;
    if (ch.target.path === 'translation' && near(values, m.translation ?? [0, 0, 0], 0.001)) { dropped++; continue; }
    if (ch.target.path === 'scale' && near(values, m.scale ?? [1, 1, 1], 1e-4)) { dropped++; continue; }
    let input = times.get(s.input);
    if (input === undefined) {
      const t = readFloats(src, s.input);
      duration = Math.max(duration, t[t.length - 1]);
      input = addFloatAccessor(t, 'SCALAR', true);
      times.set(s.input, input);
    }
    const output = ch.target.path === 'rotation' ? addQuatAccessor(values) : addFloatAccessor(values, 'VEC3', false);
    res.samplers.push({ input, output, interpolation: s.interpolation ?? 'LINEAR' });
    res.channels.push({ sampler: res.samplers.length - 1, target: { node: nodeFor(name), path: ch.target.path } });
    kept++;
  }
  out.animations!.push(res);
  console.log(`${clip.padEnd(24)} ${duration.toFixed(2)} s  ${res.channels.length} channels`);
}

const bin = Buffer.concat(chunks);
out.buffers.push({ byteLength: bin.length });
let json = Buffer.from(JSON.stringify(out), 'utf8');
json = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 0x20)]);
const binPadded = Buffer.concat([bin, Buffer.alloc((4 - (bin.length % 4)) % 4)]);
const header = Buffer.alloc(12);
header.writeUInt32LE(0x46546c67, 0);
header.writeUInt32LE(2, 4);
header.writeUInt32LE(12 + 8 + json.length + 8 + binPadded.length, 8);
const chunkHeader = (len: number, type: number) => { const b = Buffer.alloc(8); b.writeUInt32LE(len, 0); b.writeUInt32LE(type, 4); return b; };
writeFileSync(OUT, Buffer.concat([header, chunkHeader(json.length, 0x4e4f534a), json, chunkHeader(binPadded.length, 0x004e4942), binPadded]));
console.log(`${CLIPS.length} clips, ${kept} channels kept, ${dropped} dropped, ${out.nodes.length} bones -> ${OUT} (${(binPadded.length / 1024).toFixed(0)} KB)`);
