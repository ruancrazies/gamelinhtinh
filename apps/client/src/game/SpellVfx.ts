/**
 * GPU spell effects: shader billboards (flame, smoke, spark, glow), flaming projectile bodies and
 * ground marks (shockwave, scorch, casting circle).
 *
 * Everything is pooled when constructed: 1 draw call for all billboards, 1 for all ground marks and
 * 1 per projectile body. Presentation only: no gameplay state lives here.
 */
import * as THREE from 'three';

export const enum Puff {
  Flame = 0,
  Smoke = 1,
  Spark = 2,
  Glow = 3,
}

export const enum Mark {
  Shockwave = 0,
  Scorch = 1,
  Rune = 2,
}

export interface PuffOptions {
  life: number;
  /** Radius (m) at birth and at death. */
  size0: number;
  size1: number;
  color: THREE.Color;
  /** HDR multiplier; above ~1 the bloom pass picks it up. */
  glow?: number;
  /** Upward acceleration (m/s²), negative = gravity. */
  rise?: number;
  /** Velocity decay per second. */
  drag?: number;
  /** Length of the billboard along its velocity, relative to its width (1 = round). */
  stretch?: number;
  alpha?: number;
  /** Ground height; the billboard fades out just above it. */
  floor?: number;
}

const MAX_PUFFS = 1300;
const MAX_SPRITES = 96;
const MAX_MARKS = 24;
const MAX_RUNES = 10;
const MAX_ORBS = 16;
const NO_FLOOR = -1e5;

const NOISE_GLSL = /* glsl */ `
float vHash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vNoise(vec3 x){
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(vHash(i), vHash(i + vec3(1,0,0)), f.x), mix(vHash(i + vec3(0,1,0)), vHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(vHash(i + vec3(0,0,1)), vHash(i + vec3(1,0,1)), f.x), mix(vHash(i + vec3(0,1,1)), vHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float vFbm(vec3 p){ return vNoise(p) * 0.57 + vNoise(p * 2.1 + 7.3) * 0.29 + vNoise(p * 4.3 + 3.1) * 0.14; }
/** Dark edge -> the spell's own colour -> near white, for heat 0..1. */
vec3 heatRamp(vec3 tint, float h){
  vec3 hot = tint + (1.0 - tint) * vec3(0.9, 0.72, 0.42);
  vec3 c = mix(tint * vec3(0.55, 0.22, 0.3), tint, smoothstep(0.02, 0.38, h));
  return mix(c, hot, smoothstep(0.45, 0.95, h));
}
`;

const PUFF_VERT = /* glsl */ `
attribute vec4 aPos;   // xyz, radius
attribute vec4 aDir;   // velocity xyz, stretch
attribute vec4 aCol;   // rgb (HDR), alpha
attribute vec4 aMeta;  // age 0..1, kind, seed, ground height
varying vec2 vUv2; varying vec4 vCol; varying vec4 vMeta; varying float vAbove;
void main(){
  vUv2 = position.xy * 2.0; vCol = aCol; vMeta = aMeta;
  vec4 mv = viewMatrix * vec4(aPos.xyz, 1.0);
  vec2 q = position.xy * 2.0 * aPos.w;
  if (aDir.w > 1.0) {
    vec3 v = (viewMatrix * vec4(aDir.xyz, 0.0)).xyz;
    float flat2 = length(v.xy) / max(length(v), 1e-4);
    vec2 ax = length(v.xy) > 1e-4 ? normalize(v.xy) : vec2(0.0, 1.0);
    float len = mix(1.0, aDir.w, flat2);
    mv.xy += ax * q.y * len + vec2(ax.y, -ax.x) * q.x;
  } else {
    float a = aMeta.z * 6.2831 + aMeta.x * (aMeta.z - 0.5) * 2.0;
    float c = cos(a), s = sin(a);
    mv.xy += mat2(c, s, -s, c) * q;
  }
  // Fade out right in front of the lens so an effect never fills the screen.
  vCol.a *= smoothstep(0.5, 1.8, -mv.z);
  // Height above the ground, so a billboard melts into the floor instead of being cut by it.
  vec3 up = vec3(viewMatrix[1][0], viewMatrix[1][1], viewMatrix[1][2]);
  vAbove = (cameraPosition.y + dot(mv.xyz, up) - aMeta.w) / max(0.05, aPos.w * 0.5);
  gl_Position = projectionMatrix * mv;
}`;

const PUFF_FRAG = /* glsl */ `
varying vec2 vUv2; varying vec4 vCol; varying vec4 vMeta; varying float vAbove;
uniform sampler2D uNoise;
${NOISE_GLSL}
void main(){
  float r = length(vUv2);
  float age = vMeta.x;
  vec3 rgb; float a; float cover = 0.0;
  if (vMeta.y < 1.5) {
    if (r > 1.0) discard;
    // Baked noise: many puffs overlap, so per-pixel procedural noise would be far too slow here
    vec2 nuv = vUv2 * 0.21 + vec2(vMeta.z * 7.31, vMeta.z * 3.17);
    vec2 warp = texture2D(uNoise, nuv * 0.6 + vec2(0.0, age * 0.16)).gb - 0.5;
    float n = texture2D(uNoise, nuv + warp * 0.16 * (0.4 + age)).r;
    float d = (1.0 - r) * 1.35 + (n - 0.5) * 1.5;
    if (vMeta.y < 0.5) {
      d -= age * age * 1.15;
      a = smoothstep(0.08, 0.42, d);
      float heat = clamp(d * 0.95 * (1.0 - age * 0.75), 0.0, 1.0);
      rgb = heatRamp(vCol.rgb, heat) * (0.75 + 1.5 * heat * heat);
      cover = 0.88;                       // flames hide most of what is behind, so they read in daylight
    } else {
      d -= age * 0.55;
      a = smoothstep(0.05, 0.75, d) * smoothstep(0.0, 0.18, age) * (1.0 - age);
      rgb = vCol.rgb * (0.7 + 0.6 * n);
      cover = 1.0;
    }
  } else if (vMeta.y < 2.5) {
    float w = exp(-vUv2.x * vUv2.x * 9.0);
    a = w * smoothstep(1.0, 0.1, abs(vUv2.y)) * (1.0 - age * age);
    rgb = mix(vCol.rgb, vec3(max(vCol.r, max(vCol.g, vCol.b))), w * w * 0.55);
  } else {
    if (r > 1.0) discard;
    float g = 1.0 - r;
    a = g * g * (0.35 + 0.65 * g);
    rgb = vCol.rgb;
  }
  a *= vCol.a * smoothstep(0.0, 1.0, vAbove);
  if (a < 0.003) discard;
  gl_FragColor = vec4(rgb * a, a * cover);
}`;

const ORB_VERT = /* glsl */ `
uniform float uTime, uTail, uSeed;
varying vec3 vP; varying float vBack; varying vec3 vN; varying vec3 vV;
${NOISE_GLSL}
void main(){
  vec3 p = position;                       // unit sphere, +Z = flight direction
  float back = smoothstep(0.35, -1.0, p.z);
  float n = vFbm(vec3(p.xy * 2.2, p.z * 1.6 + uTime * 5.0) + uSeed);
  vec3 o = p * (1.0 + (n - 0.5) * (0.3 + 0.6 * back));
  o.z -= back * back * uTail * (0.45 + 1.1 * n);
  o.xy *= mix(1.0, 0.35, back * back);
  vP = p; vBack = back;
  vec4 mv = modelViewMatrix * vec4(o, 1.0);
  vN = normalize(normalMatrix * p); vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;

const ORB_FRAG = /* glsl */ `
uniform float uTime, uSeed, uRock, uGlow; uniform vec3 uColor;
varying vec3 vP; varying float vBack; varying vec3 vN; varying vec3 vV;
${NOISE_GLSL}
void main(){
  float f = clamp(dot(normalize(vN), normalize(vV)), 0.0, 1.0);
  float n = vFbm(vec3(vP.xy * 3.0, vP.z * 2.0 + uTime * 6.0) + uSeed);
  float d = f * 0.95 + (n - 0.5) * 1.1 - vBack * 0.6 + 0.2;
  float a = smoothstep(0.05, 0.4, d);
  float heat = clamp(d, 0.0, 1.0);
  vec3 rgb = heatRamp(uColor, heat) * (0.5 + uGlow * heat * heat);
  float cover = 0.92;
  if (uRock > 0.5) {
    // Meteor: dark crust with glowing cracks in front, flames everywhere else.
    float ridge = abs(vNoise(vP * 3.4 + uSeed) - 0.5) + 0.35 * abs(vNoise(vP * 8.0 + uSeed) - 0.5);
    float crack = 1.0 - smoothstep(0.02, 0.11, ridge);
    float crust = smoothstep(0.4, 0.6, f + (n - 0.5) * 0.25) * (1.0 - smoothstep(0.3, 0.75, vBack));
    vec3 rock = vec3(0.045, 0.028, 0.024) * (0.6 + n) + heatRamp(uColor, 0.75) * crack * 2.6;
    rgb = mix(rgb, rock, crust); a = max(a, crust); cover = mix(cover, 1.0, crust);
  }
  if (a < 0.01) discard;
  gl_FragColor = vec4(rgb * a, a * cover);
}`;

const MARK_VERT = /* glsl */ `
attribute vec4 aPos;   // xyz, radius
attribute vec4 aDir;   // ground normal xyz, spin
attribute vec4 aCol;
attribute vec4 aMeta;  // age 0..1, kind, seed, progress
varying vec2 vUv2; varying vec4 vCol; varying vec4 vMeta;
void main(){
  float c = cos(aDir.w), s = sin(aDir.w);
  vec2 q = position.xy * 2.0;
  vUv2 = q; vCol = aCol; vMeta = aMeta;
  vec2 k = mat2(c, s, -s, c) * q * aPos.w;
  vec3 n = normalize(aDir.xyz);
  vec3 t = normalize(cross(n, vec3(0.0, 0.0, 1.0))), b = cross(t, n);
  gl_Position = projectionMatrix * viewMatrix * vec4(aPos.xyz + t * k.x + b * k.y, 1.0);
}`;

const MARK_FRAG = /* glsl */ `
varying vec2 vUv2; varying vec4 vCol; varying vec4 vMeta;
${NOISE_GLSL}
float line(float d, float w){ float e = fwidth(d) + 1e-4; return 1.0 - smoothstep(w, w + e * 1.5, abs(d)); }
float tri(vec2 p, float rad){
  float d = -1e3;
  for (int i = 0; i < 3; i++) { float a = float(i) * 2.0944 + 1.5708; d = max(d, dot(p, vec2(cos(a), sin(a)))); }
  return d - rad;
}
void main(){
  float r = length(vUv2); if (r > 1.0) discard;
  float age = vMeta.x, a, cover = 0.0; vec3 rgb;
  if (vMeta.y < 0.5) {
    float p = 1.0 - pow(1.0 - age, 3.0);
    float n = vFbm(vec3(normalize(vUv2 + 1e-4) * 3.0, vMeta.z * 20.0 + age));
    float x = (r - p * 0.9) / (0.05 + 0.13 * (1.0 - age));
    a = (x > 0.0 ? exp(-x * x * 6.0) : exp(-x * x * 0.7)) * (0.4 + 1.1 * n) * (1.0 - age) * smoothstep(1.0, 0.9, r);
    rgb = heatRamp(vCol.rgb, 0.35 + 0.55 * (1.0 - age)); cover = 0.6;
  } else if (vMeta.y < 1.5) {
    float n = vFbm(vec3(vUv2 * 3.2, vMeta.z * 50.0));
    float d = 1.0 - r + (n - 0.5) * 0.9;
    a = smoothstep(0.12, 0.65, d) * (1.0 - smoothstep(0.55, 1.0, age)) * 0.72;
    // Thin glowing cracks that cool down within the first third of the life
    float vein = 1.0 - smoothstep(0.0, 0.07, abs(vNoise(vec3(vUv2 * 7.0, vMeta.z * 90.0)) - 0.5));
    float ember = vein * smoothstep(0.35, 0.8, d) * pow(1.0 - age, 7.0);
    rgb = vec3(0.012, 0.009, 0.008) + vCol.rgb * ember * 2.4;
    cover = 1.0;
  } else {
    float ang = atan(vUv2.y, vUv2.x), turn = ang / 6.2831 + 0.5;
    float shown = step(turn, vMeta.w * 1.02);
    float g = line(r - 0.94, 0.012) * shown + line(r - 0.8, 0.007) + line(r - 0.4, 0.008) * vMeta.w;
    g += max(line(tri(vUv2, 0.4), 0.009), line(tri(-vUv2, 0.4), 0.009)) * step(r, 0.8) * smoothstep(0.1, 0.6, vMeta.w);
    float cell = floor(turn * 24.0), cu = fract(turn * 24.0) - 0.5;
    vec2 gl = vec2(cu * 2.0, (r - 0.87) / 0.045);
    float h = vHash(vec3(cell, 3.0, 1.0));
    float glyph = max(step(abs(gl.x - (h - 0.5) * 0.7), 0.13) * step(abs(gl.y), 0.75), step(abs(gl.y - (h - 0.5)), 0.2) * step(abs(gl.x), 0.45));
    g += glyph * shown * 0.8;
    float halo = exp(-pow((r - 0.87) * 7.0, 2.0)) * 0.16 + exp(-r * r * 9.0) * 0.18 * vMeta.w;
    a = clamp(g, 0.0, 1.0) + halo;
    // Lines cover the ground (readable on bright stone), the halo only adds light
    rgb = heatRamp(vCol.rgb, 0.4 + 0.3 * vMeta.w);
    cover = clamp(g, 0.0, 1.0) / max(a, 1e-3);
  }
  a *= vCol.a;
  if (a < 0.003) discard;
  gl_FragColor = vec4(rgb * a * (vMeta.y > 0.5 && vMeta.y < 1.5 ? 1.0 : 1.7), min(1.0, a) * cover);
}`;

/** Tiling fractal noise, three independent channels, about 0..1. */
function makeNoiseTexture(): THREE.DataTexture {
  const size = 256;
  const data = new Uint8Array(size * size * 4).fill(255);
  for (let ch = 0; ch < 3; ch++) {
    const sum = new Float32Array(size * size);
    for (const [cells, weight] of [[8, 0.57], [16, 0.29], [32, 0.14]]) {
      const grid = Float32Array.from({ length: cells * cells }, () => Math.random());
      const step = size / cells;
      for (let y = 0; y < size; y++) {
        const gy = Math.floor(y / step);
        const ty = y / step - gy;
        const fy = ty * ty * (3 - 2 * ty);
        const row0 = gy * cells;
        const row1 = ((gy + 1) % cells) * cells;
        for (let x = 0; x < size; x++) {
          const gx = Math.floor(x / step);
          const tx = x / step - gx;
          const fx = tx * tx * (3 - 2 * tx);
          const gx1 = (gx + 1) % cells;
          const a = grid[row0 + gx] + (grid[row0 + gx1] - grid[row0 + gx]) * fx;
          const b = grid[row1 + gx] + (grid[row1 + gx1] - grid[row1 + gx]) * fx;
          sum[y * size + x] += (a + (b - a) * fy) * weight;
        }
      }
    }
    for (let i = 0; i < sum.length; i++) data[i * 4 + ch] = Math.round(sum[i] * 255);
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/** Premultiplied "over": alpha 0 behaves as additive light, alpha 1 as normal paint. */
function premultiplied(params: THREE.ShaderMaterialParameters): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendEquation: THREE.AddEquation,
    ...params,
  });
}

/** Instanced unit quad carrying four vec4 attributes per instance. */
class QuadBatch {
  readonly mesh: THREE.Mesh;
  count = 0;
  private readonly geo = new THREE.InstancedBufferGeometry();
  private readonly arrays: Float32Array[] = [];
  private readonly attrs: THREE.InstancedBufferAttribute[] = [];

  constructor(private readonly capacity: number, mat: THREE.Material, renderOrder: number) {
    const quad = new THREE.PlaneGeometry(1, 1);
    this.geo.index = quad.index;
    this.geo.setAttribute('position', quad.getAttribute('position'));
    for (const name of ['aPos', 'aDir', 'aCol', 'aMeta']) {
      const arr = new Float32Array(capacity * 4);
      const attr = new THREE.InstancedBufferAttribute(arr, 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
      this.geo.setAttribute(name, attr);
      this.arrays.push(arr);
      this.attrs.push(attr);
    }
    this.geo.instanceCount = 0;
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = renderOrder;
  }

  begin(): void {
    this.count = 0;
  }

  set(which: 0 | 1 | 2 | 3, x: number, y: number, z: number, w: number): void {
    const a = this.arrays[which];
    const o = this.count * 4;
    a[o] = x;
    a[o + 1] = y;
    a[o + 2] = z;
    a[o + 3] = w;
  }

  next(): boolean {
    if (this.count < this.capacity) this.count++;
    return this.count < this.capacity;
  }

  end(): void {
    this.geo.instanceCount = this.count;
    // Stays visible with zero instances, so its program is compiled before the first cast.
    if (this.count === 0) return;
    for (const a of this.attrs) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.count * 4);
      a.needsUpdate = true;
    }
  }
}

interface PuffSlot {
  active: boolean;
  kind: Puff;
  age: number;
  life: number;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  s0: number; s1: number;
  r: number; g: number; b: number;
  alpha: number;
  rise: number;
  drag: number;
  stretch: number;
  seed: number;
  floor: number;
}

interface MarkSlot {
  active: boolean;
  kind: Mark;
  age: number;
  life: number;
  x: number; y: number; z: number;
  nx: number; ny: number; nz: number;
  radius: number;
  r: number; g: number; b: number;
  alpha: number;
  spin: number;
  seed: number;
  progress: number;
}

/** Flaming body of one projectile. Give it back with `release()`. */
export class SpellOrb {
  active = false;
  readonly mesh: THREE.Mesh;
  private readonly mat: THREE.ShaderMaterial;
  private readonly dir = new THREE.Vector3();
  private static readonly FORWARD = new THREE.Vector3(0, 0, 1);

  constructor(geo: THREE.BufferGeometry, time: { value: number }) {
    this.mat = premultiplied({
      vertexShader: ORB_VERT,
      fragmentShader: ORB_FRAG,
      uniforms: {
        uTime: time,
        uTail: { value: 2 },
        uSeed: { value: 0 },
        uRock: { value: 0 },
        uGlow: { value: 2 },
        uColor: { value: new THREE.Color() },
      },
    });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.renderOrder = 21;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
  }

  setup(radius: number, color: THREE.Color, rock: boolean, tail: number): void {
    this.active = true;
    this.mesh.visible = true;
    this.mesh.scale.setScalar(radius);
    this.mat.uniforms.uTail.value = tail;
    this.mat.uniforms.uSeed.value = Math.random() * 50;
    this.mat.uniforms.uRock.value = rock ? 1 : 0;
    (this.mat.uniforms.uColor.value as THREE.Color).copy(color);
  }

  place(x: number, y: number, z: number, dx: number, dy: number, dz: number): void {
    this.mesh.position.set(x, y, z);
    this.dir.set(dx, dy, dz);
    if (this.dir.lengthSq() > 1e-8) this.mesh.quaternion.setFromUnitVectors(SpellOrb.FORWARD, this.dir.normalize());
  }

  release(): void {
    this.active = false;
    this.mesh.visible = false;
  }
}

export class SpellVfx {
  readonly group = new THREE.Group();
  /** Particle density: 1 = full, 0.5 on the Low tier. */
  density = 1;

  private readonly time = { value: 0 };
  private readonly puffs: PuffSlot[] = [];
  private readonly marks: MarkSlot[] = [];
  private readonly orbs: SpellOrb[] = [];
  private readonly puffBatch: QuadBatch;
  private readonly markBatch: QuadBatch;
  /** Billboards and marks that live for one frame only (glow around a hand or a projectile). */
  private readonly sprites: PuffSlot[] = [];
  private spriteCount = 0;
  private cursor = 0;
  private markCursor = 0;
  private runeCount = 0;
  private readonly runes: MarkSlot[] = [];

  constructor() {
    this.puffBatch = new QuadBatch(MAX_PUFFS + MAX_SPRITES, premultiplied({ vertexShader: PUFF_VERT, fragmentShader: PUFF_FRAG, uniforms: { uNoise: { value: makeNoiseTexture() } } }), 22);
    this.markBatch = new QuadBatch(
      MAX_MARKS + MAX_RUNES,
      premultiplied({ vertexShader: MARK_VERT, fragmentShader: MARK_FRAG, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }),
      20,
    );
    this.group.add(this.markBatch.mesh, this.puffBatch.mesh);
    for (let i = 0; i < MAX_PUFFS; i++) this.puffs.push(newPuff());
    for (let i = 0; i < MAX_SPRITES; i++) this.sprites.push(newPuff());
    for (let i = 0; i < MAX_MARKS; i++) this.marks.push(newMark());
    for (let i = 0; i < MAX_RUNES; i++) this.runes.push(newMark());
    const orbGeo = new THREE.IcosahedronGeometry(1, 9);
    for (let i = 0; i < MAX_ORBS; i++) {
      const orb = new SpellOrb(orbGeo, this.time);
      this.orbs.push(orb);
      this.group.add(orb.mesh);
    }
  }

  /** Rounds a particle count to the current density, keeping at least one. */
  amount(n: number): number {
    return Math.max(1, Math.round(n * this.density));
  }

  emit(kind: Puff, x: number, y: number, z: number, vx: number, vy: number, vz: number, o: PuffOptions): void {
    for (let i = 0; i < MAX_PUFFS; i++) {
      const idx = (this.cursor + i) % MAX_PUFFS;
      const p = this.puffs[idx];
      if (p.active) continue;
      this.cursor = (idx + 1) % MAX_PUFFS;
      fillPuff(p, kind, x, y, z, vx, vy, vz, o);
      return;
    }
    // Pool exhausted: drop the particle.
  }

  /** Billboard for this frame only. */
  sprite(kind: Puff, x: number, y: number, z: number, size: number, color: THREE.Color, glow: number, dx = 0, dy = 0, dz = 0, stretch = 1): void {
    if (this.spriteCount >= MAX_SPRITES) return;
    const p = this.sprites[this.spriteCount++];
    p.kind = kind;
    p.age = 0;
    p.life = 1;
    p.x = x; p.y = y; p.z = z;
    p.vx = dx; p.vy = dy; p.vz = dz;
    p.s0 = p.s1 = size;
    p.r = color.r * glow; p.g = color.g * glow; p.b = color.b * glow;
    p.alpha = 1;
    p.stretch = stretch;
    p.seed = 0.5;
  }

  mark(kind: Mark, x: number, y: number, z: number, normal: THREE.Vector3, radius: number, life: number, color: THREE.Color, alpha = 1): void {
    const m = this.marks[this.markCursor];
    this.markCursor = (this.markCursor + 1) % MAX_MARKS;
    fillMark(m, kind, x, y, z, normal, radius, life, color, alpha);
    m.spin = Math.random() * Math.PI * 2;
  }

  /** Casting circle for this frame only; `progress` 0..1 draws it in. */
  rune(x: number, y: number, z: number, normal: THREE.Vector3, radius: number, color: THREE.Color, progress: number, spin: number, alpha: number): void {
    if (this.runeCount >= this.runes.length) return;
    const m = this.runes[this.runeCount++];
    fillMark(m, Mark.Rune, x, y, z, normal, radius, 1, color, alpha);
    m.progress = progress;
    m.spin = spin;
  }

  acquireOrb(): SpellOrb | null {
    for (const o of this.orbs) if (!o.active) return o;
    return null;
  }

  get stats(): { puffs: number; marks: number; orbs: number } {
    let puffs = 0;
    for (const p of this.puffs) if (p.active) puffs++;
    let marks = 0;
    for (const m of this.marks) if (m.active) marks++;
    let orbs = 0;
    for (const o of this.orbs) if (o.active) orbs++;
    return { puffs, marks, orbs };
  }

  update(dt: number): void {
    this.time.value = (this.time.value + dt) % 1000;
    for (const p of this.puffs) {
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        continue;
      }
      const k = Math.exp(-p.drag * dt);
      p.vx *= k;
      p.vz *= k;
      p.vy = p.vy * k + p.rise * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
    }
    const b = this.puffBatch;
    b.begin();
    // Smoke first, so flames and light are drawn over it.
    this.pack(true);
    this.pack(false);
    for (let i = 0; i < this.spriteCount; i++) this.packOne(this.sprites[i]);
    b.end();
    this.spriteCount = 0;

    const mb = this.markBatch;
    mb.begin();
    for (const m of this.marks) {
      if (!m.active) continue;
      m.age += dt;
      if (m.age >= m.life) m.active = false;
      else this.packMark(m);
    }
    for (let i = 0; i < this.runeCount; i++) this.packMark(this.runes[i]);
    mb.end();
    this.runeCount = 0;
  }

  private pack(smoke: boolean): void {
    for (const p of this.puffs) if (p.active && (p.kind === Puff.Smoke) === smoke) this.packOne(p);
  }

  private packOne(p: PuffSlot): void {
    const u = p.age / p.life;
    const grow = 1 - (1 - u) * (1 - u);
    const b = this.puffBatch;
    b.set(0, p.x, p.y, p.z, p.s0 + (p.s1 - p.s0) * grow);
    b.set(1, p.vx, p.vy, p.vz, p.stretch);
    b.set(2, p.r, p.g, p.b, p.alpha);
    b.set(3, u, p.kind, p.seed, p.floor);
    b.next();
  }

  private packMark(m: MarkSlot): void {
    const b = this.markBatch;
    b.set(0, m.x, m.y, m.z, m.radius);
    b.set(1, m.nx, m.ny, m.nz, m.spin);
    b.set(2, m.r, m.g, m.b, m.alpha);
    b.set(3, m.age / m.life, m.kind, m.seed, m.progress);
    b.next();
  }
}

function newPuff(): PuffSlot {
  return { active: false, kind: 0, age: 0, life: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, s0: 0, s1: 0, r: 1, g: 1, b: 1, alpha: 1, rise: 0, drag: 0, stretch: 1, seed: 0, floor: NO_FLOOR };
}

function newMark(): MarkSlot {
  return { active: false, kind: 0, age: 0, life: 1, x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0, radius: 1, r: 1, g: 1, b: 1, alpha: 1, spin: 0, seed: 0, progress: 1 };
}

function fillPuff(p: PuffSlot, kind: Puff, x: number, y: number, z: number, vx: number, vy: number, vz: number, o: PuffOptions): void {
  const glow = o.glow ?? 1;
  p.active = true;
  p.kind = kind;
  p.age = 0;
  p.life = o.life;
  p.x = x; p.y = y; p.z = z;
  p.vx = vx; p.vy = vy; p.vz = vz;
  p.s0 = o.size0;
  p.s1 = o.size1;
  p.r = o.color.r * glow; p.g = o.color.g * glow; p.b = o.color.b * glow;
  p.alpha = o.alpha ?? 1;
  p.rise = o.rise ?? 0;
  p.drag = o.drag ?? 1.5;
  p.stretch = o.stretch ?? 1;
  p.floor = o.floor ?? NO_FLOOR;
  p.seed = Math.random();
}

function fillMark(m: MarkSlot, kind: Mark, x: number, y: number, z: number, n: THREE.Vector3, radius: number, life: number, color: THREE.Color, alpha: number): void {
  m.active = true;
  m.kind = kind;
  m.age = 0;
  m.life = life;
  m.x = x; m.y = y; m.z = z;
  m.nx = n.x; m.ny = n.y; m.nz = n.z;
  m.radius = radius;
  m.r = color.r; m.g = color.g; m.b = color.b;
  m.alpha = alpha;
  m.seed = Math.random();
  m.progress = 1;
}
