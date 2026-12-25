/**
 * What lives around the Sea Palace and the coral city: groves of kelp, coral gardens and boulders on the seabed, schools
 * of fish, mantas and glowing jellyfish. Everything is instanced and moves in the vertex shader, so a whole reef costs a
 * handful of draw calls and no work per frame. Rules and places: `@shared/undersea`.
 */
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { AIR_DOME, BUBBLE_VENTS, OCEAN_CURRENTS, SEA_PALACE } from '@shared/undersea';
import { getTerrainHeight } from '@shared/terrainMath';
import { terrainData } from '@shared/worldTerrainData';
import type { QualityTier } from '../core/QualityManager';
import { AERIAL_PERSPECTIVE_GLSL, type SceneMaterialPatcher } from '../render/SceneMaterialPatcher';

const TAU = Math.PI * 2;
const CORAL_CITY = { x: -14976, z: -55 };
/** Metres from the reef at which it is drawn: the water has swallowed it long before. */
const REEF_VIEW = 420;

const rng = (seed: number) => (): number => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

type Paint = (x: number, y: number, z: number) => number;

/** Gives a geometry vertex colours (grey levels; the instance colour tints them) and drops what cannot be merged. */
function painted(g: THREE.BufferGeometry, paint: Paint): THREE.BufferGeometry {
  const q = g.index ? g.toNonIndexed() : g;
  const p = q.attributes.position;
  const c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) c.fill(paint(p.getX(i), p.getY(i), p.getZ(i)), i * 3, i * 3 + 3);
  q.setAttribute('color', new THREE.BufferAttribute(c, 3));
  q.deleteAttribute('uv');
  return q;
}

const limb = (a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number): THREE.BufferGeometry => {
  const d = b.clone().sub(a);
  const g = new THREE.CylinderGeometry(r1, r0, d.length(), 5, 1, true).translate(0, d.length() / 2, 0);
  return g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())).translate(a.x, a.y, a.z);
};

// Coral shapes, about 1 m high, standing on y = 0 and reaching a little below it.
/** Shapes of coral; `far` is the plain one drawn from a distance. */
const CORALS: ReadonlyArray<(far: boolean) => THREE.BufferGeometry> = [
  // staghorn
  (far) => {
    const r = rng(3);
    const parts: THREE.BufferGeometry[] = [];
    const grow = (at: THREE.Vector3, dir: THREE.Vector3, len: number, w: number, depth: number): void => {
      const end = at.clone().addScaledVector(dir, len);
      parts.push(limb(at, end, w, w * 0.7));
      if (!depth) return;
      for (let i = 0; i < 3; i++) grow(end, dir.clone().add(new THREE.Vector3(r() - 0.5, 0.25, r() - 0.5).multiplyScalar(1.5)).normalize(), len * 0.72, w * 0.7, depth - 1);
    };
    for (let i = 0; i < 3; i++) grow(new THREE.Vector3(0, -0.1, 0), new THREE.Vector3(Math.cos(i * 2.1) * 0.5, 1, Math.sin(i * 2.1) * 0.5).normalize(), 0.42, far ? 0.08 : 0.06, far ? 1 : 2);
    return painted(mergeGeometries(parts.map((g) => g.toNonIndexed())), (_x, y) => 0.5 + 0.7 * Math.min(1, Math.max(0, y)));
  },
  // sea fan
  (far) => {
    const g = new THREE.PlaneGeometry(1.3, 1.1, far ? 6 : 14, far ? 3 : 9).translate(0, 0.55, 0);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const [x, y] = [p.getX(i), p.getY(i)];
      const a = Math.atan2(x, y + 0.12);
      const rim = Math.min(1, Math.hypot(x, y));
      p.setXYZ(i, Math.sin(a) * rim * 0.75, Math.cos(a) * rim, 0.08 * Math.sin(a * 5) * rim);
    }
    g.computeVertexNormals();
    const back = g.clone();
    back.index!.array.reverse();
    back.computeVertexNormals();
    return painted(mergeGeometries([g, back]), (x, y) => 0.45 + 0.6 * Math.abs(Math.sin(Math.atan2(x, y + 0.1) * 17)) * (0.5 + 0.5 * Math.abs(Math.sin(Math.hypot(x, y) * 24))));
  },
  // tube sponges
  (far) => {
    const parts = Array.from({ length: 7 }, (_, i) => {
      const h = 0.5 + 0.55 * Math.abs(Math.sin(i * 2.3));
      const w = 0.09 + 0.04 * Math.cos(i * 3);
      return new THREE.LatheGeometry([[w * 0.7, -0.1], [w, h * 0.5], [w * 1.15, h], [w * 0.8, h], [w * 0.6, h * 0.55]].map(([a, b]) => new THREE.Vector2(a, b)).filter((_, j) => !far || j === 0 || j === 2 || j === 4), far ? 5 : 9)
        .rotateZ(0.16 * Math.cos(i * 2.4)).rotateX(0.16 * Math.sin(i * 2.4)).translate(Math.cos(i * 2.4) * 0.2, 0, Math.sin(i * 2.4) * 0.2).toNonIndexed();
    });
    return painted(mergeGeometries(parts), (_x, y) => 0.45 + 0.65 * Math.min(1, y));
  },
  // brain coral
  (far) => {
    const g = new THREE.IcosahedronGeometry(0.62, far ? 1 : 4).scale(1, 0.72, 1).translate(0, 0.12, 0);
    const p = g.attributes.position;
    const groove = (x: number, y: number, z: number): number => Math.abs(Math.sin(x * 15 + 3 * Math.sin(z * 7) + 2 * Math.sin(y * 9)));
    for (let i = 0; i < p.count; i++) {
      const k = 1 + 0.045 * groove(p.getX(i), p.getY(i), p.getZ(i));
      p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k);
    }
    g.computeVertexNormals();
    return painted(g, (x, y, z) => 0.45 + 0.65 * groove(x, y, z));
  },
  // table coral
  (far) => {
    const parts = [[0.45, 0.42, 0.1], [0.75, 0.62, -0.14], [0.98, 0.45, 0.16]].map(([y, r, x]) => new THREE.LatheGeometry([[0.05, y - 0.2], [r * 0.7, y - 0.03], [r, y + 0.02], [r * 0.95, y + 0.05], [0.01, y + 0.02]].map(([a, b]) => new THREE.Vector2(a, b)).filter((_, j) => !far || j !== 1 && j !== 3), far ? 9 : 18).translate(x, 0, x * 0.6).toNonIndexed());
    parts.push(limb(new THREE.Vector3(0, -0.1, 0), new THREE.Vector3(0.05, 0.98, 0.05), 0.12, 0.06).toNonIndexed());
    return painted(mergeGeometries(parts), (x, y, z) => 0.5 + 0.5 * Math.min(1, Math.hypot(x, z) * 1.6) + 0.1 * y);
  },
];
const CORAL_TINTS = [0xff6a5c, 0xff9a4a, 0xf0569a, 0x9a62e8, 0x3cc8b4, 0xffd050, 0x5a8af0, 0xf4e0d0];

function fishGeometry(): THREE.BufferGeometry {
  // nose at +z, one metre long
  const body = new THREE.SphereGeometry(0.5, 10, 8);
  const p = body.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i) * 2; // -1..1
    const taper = z > 0 ? 1 - 0.35 * z * z : 1 - 0.72 * z * z;
    p.setXYZ(i, p.getX(i) * 0.36 * taper, p.getY(i) * 0.78 * taper, p.getZ(i) * 0.86);
  }
  body.computeVertexNormals();
  const fin = (pts: number[]): THREE.BufferGeometry => {
    const g = new THREE.BufferGeometry();
    const back = [pts[0], pts[1], pts[2], pts[6], pts[7], pts[8], pts[3], pts[4], pts[5]];
    g.setAttribute('position', new THREE.Float32BufferAttribute([...pts, ...back], 3));
    g.computeVertexNormals();
    return painted(g, () => 0.7);
  };
  return mergeGeometries([
    // pale belly, dark back, a stripe behind the eye
    painted(body, (_x, y, z) => (y > 0.1 ? 0.55 : 1.15) * (Math.abs(z - 0.2) < 0.05 ? 0.5 : 1)),
    fin([0, 0, -0.36, 0, 0.3, -0.66, 0, 0.02, -0.52]), fin([0, 0, -0.36, 0, -0.02, -0.52, 0, -0.3, -0.66]),
    fin([0, 0.3, 0.12, 0, 0.48, -0.14, 0, 0.24, -0.24]), fin([0, -0.28, 0.05, 0, -0.42, -0.12, 0, -0.22, -0.16]),
  ]);
}

function mantaGeometry(): THREE.BufferGeometry {
  // wings along x, nose at +z, four metres across
  const g = new THREE.PlaneGeometry(2, 1, 22, 10).rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  const bottom = g.clone();
  for (const [geo, s] of [[g, 1], [bottom, -1]] as const) {
    const q = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const u = q.getX(i);
      const v = q.getZ(i) * 2;
      const a = Math.abs(u);
      const chord = 1.05 * (1 - a ** 1.5) + 0.05;
      q.setXYZ(i, u * 2.1, s * 0.2 * Math.sqrt(Math.max(0, 1 - v * v)) * Math.max(0, 1 - a * 1.25), v * chord * 0.85 - 0.75 * a * a + 0.2);
    }
    if (s < 0) geo.index!.array.reverse();
    geo.computeVertexNormals();
  }
  const tail = limb(new THREE.Vector3(0, 0, -0.6), new THREE.Vector3(0, 0.05, -2.6), 0.05, 0.01);
  const horn = [-0.28, 0.28].map((x) => limb(new THREE.Vector3(x, 0, 0.95), new THREE.Vector3(x * 1.2, -0.05, 1.4), 0.07, 0.03));
  return mergeGeometries([painted(g, () => 0.32), painted(bottom, () => 1.25), painted(tail, () => 0.3), ...horn.map((h) => painted(h, () => 0.4))]);
}

/** Adds GPU motion to a standard material: `body` may change `transformed` and `objectNormal`. */
function moving(m: THREE.MeshStandardMaterial, time: { value: number }, name: string, head: string, body: string): THREE.MeshStandardMaterial {
  m.customProgramCacheKey = () => name;
  m.onBeforeCompile = (s) => {
    s.uniforms.uLifeTime = time;
    // the normal chunk runs first, so the motion is computed there and used again for the position
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\nuniform float uLifeTime;\n${head}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\nvec3 lifeAt = position;\n${body}`)
      .replace('#include <begin_vertex>', 'vec3 transformed = lifeAt;');
  };
  return m;
}

/** A share of its own colour as light: the deep swallows every other red and yellow. */
function glowing(m: THREE.MeshStandardMaterial, k: number): void {
  const compile = m.onBeforeCompile;
  m.onBeforeCompile = (shader, renderer) => {
    compile.call(m, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * ${k.toFixed(2)};`);
  };
}

const SWIM_HEAD = /* glsl */ `
attribute vec4 aHome; // centre of the round trip, radius
attribute vec4 aSelf; // place in the school, phase
attribute vec3 aGait; // speed around, size, height of the wave
vec3 lifeCentre(float a) { return vec3(cos(a) * aHome.w, sin(a * 2.0 + aSelf.w * 0.3) * aGait.z, sin(a) * aHome.w * 0.72); }
mat3 lifeTurn(vec3 d) { vec3 r = normalize(cross(vec3(0.0, 1.0, 0.0), d)); return mat3(r, cross(d, r), d); }`;

const swimBody = (wag: string): string => /* glsl */ `
float lifeA = uLifeTime * aGait.x + aHome.x;
vec3 lifeC = lifeCentre(lifeA);
vec3 lifeDir = normalize(lifeCentre(lifeA + 0.02 * sign(aGait.x)) - lifeC);
${wag}
mat3 lifeR = lifeTurn(lifeDir);
vec3 lifeOff = aSelf.xyz + 0.35 * vec3(sin(uLifeTime * 0.9 + aSelf.w), sin(uLifeTime * 0.7 + aSelf.w * 1.7), cos(uLifeTime * 0.8 + aSelf.w));
lifeAt = lifeR * (lifeAt * aGait.y + lifeOff) + lifeC + aHome.xyz;
objectNormal = lifeR * objectNormal;`;

interface School {
  x: number;
  y: number;
  z: number;
  /** Radius of the round trip, of the school, number, size, metres per second, colours. */
  r: number;
  spread: number;
  n: number;
  size: number;
  speed: number;
  tints: readonly number[];
}

const P = SEA_PALACE;
const PALACE_SCHOOLS: readonly School[] = [
  { x: P.x + 20, y: -62, z: P.z, r: 104, spread: 7, n: 150, size: 0.55, speed: 3, tints: [0xffb040, 0xffd070] },
  { x: P.x, y: -78, z: P.z + 10, r: 122, spread: 6, n: 130, size: 0.42, speed: -3.4, tints: [0x5ac8ff, 0x8ae0ff] },
  { x: P.x + 95, y: -84, z: P.z + 40, r: 26, spread: 4.5, n: 90, size: 0.36, speed: 2.2, tints: [0xff6a7a, 0xffa0b0] },
  { x: P.x + 110, y: -74, z: P.z - 60, r: 34, spread: 6, n: 110, size: 0.5, speed: -2.5, tints: [0xf4f0e0, 0xffe070] },
  { x: P.x + 250, y: -78, z: P.z + 20, r: 60, spread: 8, n: 120, size: 0.6, speed: 3, tints: [0xb0c4d8, 0xdce8f0] },
  { x: P.x + 560, y: -44, z: P.z + 60, r: 40, spread: 6, n: 90, size: 0.5, speed: 2.8, tints: [0x9a7aff, 0xc0a0ff] },
];
const CITY_SCHOOLS: readonly School[] = [
  { x: CORAL_CITY.x, y: -6.5, z: CORAL_CITY.z, r: 30, spread: 2.6, n: 90, size: 0.36, speed: 2.2, tints: [0xffb040, 0xffe080] },
  { x: CORAL_CITY.x + 10, y: -7.5, z: CORAL_CITY.z + 4, r: 60, spread: 2.8, n: 110, size: 0.42, speed: -2.6, tints: [0x4ab8ff, 0x8ae8ff] },
  { x: CORAL_CITY.x - 40, y: -7, z: CORAL_CITY.z + 34, r: 18, spread: 2.2, n: 70, size: 0.32, speed: 2, tints: [0xff5a6a, 0xffa080] },
];

export class UnderseaLife {
  readonly group = new THREE.Group();
  private readonly reef = new THREE.Group();
  private readonly city = new THREE.Group();
  private readonly time = { value: 0 };
  private reefBuilt = false;
  private share = 1;
  /** Corals of one shape: every one is drawn by the near or the far mesh, whichever suits its distance. */
  private readonly beds: Array<{ near: THREE.InstancedMesh; far: THREE.InstancedMesh; at: Float32Array; tint: Float32Array; n: number }> = [];
  private readonly sorted = new THREE.Vector3(Infinity, 0, 0);
  /** Instanced meshes with the number they hold at full density. */
  private readonly dense: Array<{ mesh: THREE.InstancedMesh; full: number }> = [];

  constructor(private readonly seed: number, private readonly patcher: SceneMaterialPatcher) {
    this.group.name = 'UnderseaLife';
    this.group.add(this.reef, this.city);
    const fish = fishGeometry();
    this.reef.add(this.schools(fish, PALACE_SCHOOLS), this.mantas(), this.jellies());
    this.city.add(this.schools(fish, CITY_SCHOOLS));
    this.reef.visible = this.city.visible = false;
    this.patcher.patchObject(this.group);
  }

  setQuality(tier: QualityTier): void {
    this.share = tier === 'low' ? 0.35 : tier === 'medium' ? 0.7 : 1;
    for (const d of this.dense) d.mesh.count = Math.round(d.full * this.share);
    this.sorted.x = Infinity;
  }

  private keep(mesh: THREE.InstancedMesh): THREE.InstancedMesh {
    mesh.frustumCulled = false;
    this.dense.push({ mesh, full: mesh.count });
    mesh.count = Math.round(mesh.count * this.share);
    return mesh;
  }

  private schools(shape: THREE.BufferGeometry, list: readonly School[]): THREE.InstancedMesh {
    const r = rng(this.seed + list.length);
    const fish = list.flatMap((s) => Array.from({ length: s.n }, () => s));
    // mixed, so that a smaller share thins out every school alike
    for (let i = fish.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [fish[i], fish[j]] = [fish[j], fish[i]]; }
    const geo = shape.clone();
    const home = new Float32Array(fish.length * 4);
    const self = new Float32Array(fish.length * 4);
    const gait = new Float32Array(fish.length * 3);
    const mat = moving(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.35 }), this.time, 'sea_fish', SWIM_HEAD, swimBody(/* glsl */ `
      float wag = sin(uLifeTime * 9.0 + aSelf.w * 6.0 + position.z * 4.0);
      lifeAt.x += wag * 0.13 * smoothstep(0.35, -0.65, position.z);`));
    glowing(mat, 0.55);
    const mesh = new THREE.InstancedMesh(geo, mat, fish.length);
    const c = new THREE.Color();
    const unit = new THREE.Matrix4();
    fish.forEach((s, i) => {
      home.set([s.x, s.y, s.z, s.r], i * 4);
      const [a, b, d] = [r() * TAU, Math.acos(2 * r() - 1), Math.cbrt(r()) * s.spread];
      self.set([Math.sin(b) * Math.cos(a) * d, Math.cos(b) * d * 0.55, Math.sin(b) * Math.sin(a) * d * 1.7, r() * TAU], i * 4);
      gait.set([s.speed / s.r, s.size * (0.75 + r() * 0.5), Math.min(5, s.r * 0.06)], i * 3);
      mesh.setMatrixAt(i, unit);
      mesh.setColorAt(i, c.setHex(s.tints[Math.floor(r() * s.tints.length)]));
    });
    geo.setAttribute('aHome', new THREE.InstancedBufferAttribute(home, 4));
    geo.setAttribute('aSelf', new THREE.InstancedBufferAttribute(self, 4));
    geo.setAttribute('aGait', new THREE.InstancedBufferAttribute(gait, 3));
    return this.keep(mesh);
  }

  private mantas(): THREE.InstancedMesh {
    const geo = mantaGeometry();
    const N = 4;
    const mat = moving(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, color: 0x9fb4c8 }), this.time, 'sea_manta', SWIM_HEAD, swimBody(/* glsl */ `
      float beat = sin(uLifeTime * 1.5 + aSelf.w - abs(position.x) * 0.9);
      lifeAt.y += beat * 0.32 * position.x * position.x * 0.42;`));
    const mesh = new THREE.InstancedMesh(geo, mat, N);
    geo.setAttribute('aHome', new THREE.InstancedBufferAttribute(new Float32Array([P.x, -40, P.z, 96, P.x, -40, P.z, 96, P.x + 300, -58, P.z + 30, 70, P.x, -26, P.z, 130]), 4));
    geo.setAttribute('aSelf', new THREE.InstancedBufferAttribute(new Float32Array([0, 0, 0, 0, 9, 3, -8, 2, 0, 0, 0, 4, 0, 0, 0, 1]), 4));
    geo.setAttribute('aGait', new THREE.InstancedBufferAttribute(new Float32Array([0.034, 1.7, 5, 0.034, 1.3, 5, -0.045, 1.5, 4, -0.026, 2, 6]), 3));
    for (let i = 0; i < N; i++) mesh.setMatrixAt(i, new THREE.Matrix4());
    mesh.frustumCulled = false;
    return mesh;
  }

  /** Bells of light that open and close as they drift. */
  private jellies(): THREE.InstancedMesh {
    const N = 46;
    const bell = new THREE.SphereGeometry(1, 20, 9, 0, TAU, 0, Math.PI * 0.56);
    const arms = Array.from({ length: 10 }, (_, i) => {
      const a = (i / 10) * TAU;
      return new THREE.PlaneGeometry(0.1, 3.4, 1, 10).translate(0, -1.75, 0).rotateY(a).translate(Math.cos(a) * 0.62, 0, Math.sin(a) * 0.62).toNonIndexed();
    });
    const geo = mergeGeometries([bell.toNonIndexed(), ...arms]);
    const r = rng(this.seed + 77);
    const at = new Float32Array(N * 4);
    const tint = new Float32Array(N * 4);
    const hues = [[0.45, 0.85, 1], [0.95, 0.5, 0.9], [0.6, 0.55, 1], [0.5, 1, 0.8]];
    for (let i = 0; i < N; i++) {
      const a = r() * TAU;
      const d = 92 + r() * 110;
      at.set([P.x + Math.cos(a) * d, -88 + r() * 52, P.z + Math.sin(a) * d, 0.55 + r() * 1.1], i * 4);
      tint.set([...hues[i % 4], r() * TAU], i * 4);
    }
    geo.setAttribute('aAt', new THREE.InstancedBufferAttribute(at, 4));
    geo.setAttribute('aTint', new THREE.InstancedBufferAttribute(tint, 4));
    const mesh = new THREE.InstancedMesh(
      geo,
      new THREE.ShaderMaterial({
        name: 'SeaJellies',
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: { ...this.patcher.aerialUniforms, uLifeTime: this.time },
        vertexShader: /* glsl */ `
          attribute vec4 aAt;
          attribute vec4 aTint;
          uniform float uLifeTime;
          varying vec3 vWorldPos;
          varying vec3 vN;
          varying vec4 vTint;
          varying float vArm;
          void main() {
            float t = uLifeTime * 1.3 + aTint.w * 3.0;
            float beat = sin(t);
            vec3 p = position;
            vArm = step(p.y, -0.21);
            float open = 1.0 + 0.16 * beat * smoothstep(1.0, -0.2, p.y);
            p.xz *= open;
            p.y *= 1.0 - 0.1 * beat;
            float hang = max(0.0, -p.y);
            p.x += sin(t * 0.8 - hang * 1.4 + position.z * 3.0) * 0.16 * hang;
            p.z += cos(t * 0.7 - hang * 1.2 + position.x * 3.0) * 0.16 * hang;
            vec3 at = aAt.xyz + vec3(sin(uLifeTime * 0.05 + aTint.w) * 9.0, sin(t - 0.8) * 0.25 + sin(uLifeTime * 0.07 + aTint.w * 2.0) * 5.0, cos(uLifeTime * 0.045 + aTint.w) * 9.0);
            vWorldPos = at + p * aAt.w;
            vN = normalize(vec3(position.x, max(position.y, 0.0), position.z));
            vTint = aTint;
            gl_Position = projectionMatrix * viewMatrix * vec4(vWorldPos, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          varying vec3 vWorldPos;
          varying vec3 vN;
          varying vec4 vTint;
          varying float vArm;
          ${AERIAL_PERSPECTIVE_GLSL}
          void main() {
            vec3 d = vWorldPos - cameraPosition;
            float dist = length(d);
            float rim = pow(1.0 - abs(dot(vN, d / dist)), 1.6);
            float ribs = 0.6 + 0.4 * sin(atan(vN.z, vN.x) * 16.0);
            vec3 col = vTint.rgb * mix(0.16 + rim * 0.95 * ribs, 0.3, vArm);
            float through = dist - domeAirLength(cameraPosition, d / dist, dist);
            gl_FragColor = vec4(col * exp(-through * uAerialUnderwaterDensity * vec3(3.0, 1.0, 0.78)), 1.0);
          }`,
      }),
      N,
    );
    for (let i = 0; i < N; i++) mesh.setMatrixAt(i, new THREE.Matrix4());
    mesh.renderOrder = 6;
    return this.keep(mesh);
  }

  /** Plants the seabed once its terrain is there. */
  private plant(): void {
    const r = rng(this.seed + 5);
    const ground = (x: number, z: number): number => getTerrainHeight(x, z, this.seed);
    const free = (x: number, z: number, margin: number): boolean => {
      if (Math.hypot(x - P.x, z - P.z) < AIR_DOME.r + margin) return false;
      // the way from the current to the gate stays open
      if (x > P.x + 60 && x < P.x + 130 && Math.abs(z - P.z) < 9) return false;
      if (BUBBLE_VENTS.some((v) => Math.hypot(x - v.x, z - v.z) < 3)) return false;
      const y = ground(x, z);
      return !OCEAN_CURRENTS.some((c) => c.points.some((q) => Math.hypot(x - q.x, z - q.z) < 12 && q.y - y < 12));
    };
    /** A place on the reef: a ring of gardens around the dome, thinning out, and patches along the slope. */
    const place = (inner: number, spread: number): [number, number] => {
      if (r() < 0.24) {
        const k = Math.floor(r() * 9);
        return [-15230 - k * 62 + (r() - 0.5) * 44, -110 + (((k * 7) % 5) - 2) * 34 + (r() - 0.5) * 44];
      }
      // the side where swimmers arrive is the richest
      const garden = Math.floor(r() * 30);
      const a = garden < 14 ? (garden - 6.5) * 0.17 + (r() - 0.5) * 0.13 : garden * 2.39996 + (r() - 0.5) * 0.3;
      const d = inner + ((garden * 0.618) % 1) * spread * (garden < 14 ? 0.6 : 1) + (r() - 0.5) * 20;
      return [P.x + Math.cos(a) * d, P.z + Math.sin(a) * d];
    };
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const v = new THREE.Vector3();
    const s = new THREE.Vector3();
    const c = new THREE.Color();
    const scatter = (mesh: THREE.InstancedMesh, inner: number, spread: number, margin: number, size: () => [number, number], tints: readonly number[], lean: number): void => {
      let i = 0;
      for (let tries = 0; i < mesh.count && tries < mesh.count * 6; tries++) {
        const [x, z] = place(inner, spread);
        if (!free(x, z, margin)) continue;
        const [w, h] = size();
        m.compose(v.set(x, ground(x, z), z), q.setFromEuler(e.set((r() - 0.5) * lean, r() * TAU, (r() - 0.5) * lean)), s.set(w, h, w));
        mesh.setMatrixAt(i, m);
        mesh.setColorAt(i, c.setHex(tints[Math.floor(r() * tints.length)]).multiplyScalar(0.75 + r() * 0.4));
        i++;
      }
      mesh.count = i;
      mesh.receiveShadow = true;
      this.reef.add(this.keep(mesh));
    };

    const coral = moving(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 }), this.time, 'sea_coral', '', '');
    // the deep has no reds left: coral here glows faintly in its own colour
    glowing(coral, 0.3);
    for (const [k, shape] of CORALS.entries()) {
      const n = [340, 350, 300, 180, 280][k];
      const full = shape(false);
      const plain = shape(true);
      const inGarden = 44;
      const at = new Float32Array((n + inGarden) * 16);
      const tint = new Float32Array((n + inGarden) * 3);
      let made = 0;
      const grow = (hex: number, shade: number): void => { m.toArray(at, made * 16); c.setHex(hex).multiplyScalar(shade).toArray(tint, made * 3); made++; };
      // the garden inside the dome, on the sand bank along its foot; the gate stays open
      for (let i = 0; i < inGarden; i++) {
        const a = 0.2 + ((i + (k + r() * 0.8) / 5) / inGarden) * (TAU - 0.4);
        const d = 73.6 + r() * 4.6;
        const w = [1.5, 1.5, 1.2, 1.2, 1.8][k] * (0.6 + r() * 0.8);
        const [x, z] = [P.x + Math.cos(a) * d, P.z + Math.sin(a) * d];
        m.compose(v.set(x, ground(x, z) + 0.3, z), q.setFromEuler(e.set((r() - 0.5) * 0.2, r() * TAU, (r() - 0.5) * 0.2)), s.set(w, w * (0.9 + r() * 0.4), w));
        grow(CORAL_TINTS[Math.floor(r() * CORAL_TINTS.length)], 1);
      }
      for (let i = 0, tries = 0; i < n && tries < n * 6; tries++) {
        const [x, z] = place(84, 78);
        if (!free(x, z, 3)) continue;
        const w = [2.8, 3, 2.2, 2.2, 3.4][k] * (0.5 + r() * 0.9);
        m.compose(v.set(x, ground(x, z), z), q.setFromEuler(e.set((r() - 0.5) * 0.22, r() * TAU, (r() - 0.5) * 0.22)), s.set(w, w * (0.85 + r() * 0.3), w));
        grow(CORAL_TINTS[Math.floor(r() * CORAL_TINTS.length)], 0.75 + r() * 0.4);
        i++;
      }
      const mesh = (g: THREE.BufferGeometry): THREE.InstancedMesh => {
        const o = new THREE.InstancedMesh(g, coral, made);
        o.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(made * 3), 3);
        o.frustumCulled = false;
        o.receiveShadow = true;
        this.reef.add(o);
        return o;
      };
      this.beds.push({ near: mesh(full), far: mesh(plain), at, tint, n: made });
    }

    const round = new THREE.IcosahedronGeometry(1, 2);
    round.deleteAttribute('uv');
    round.deleteAttribute('normal');
    const boulder = mergeVertices(round);
    const bp = boulder.attributes.position;
    for (let i = 0; i < bp.count; i++) {
      const [x, y, z] = [bp.getX(i), bp.getY(i), bp.getZ(i)];
      const k = 1 + 0.17 * Math.sin(x * 3.1 + y * 2.3) + 0.12 * Math.sin(z * 4.7 - y * 3.9) + 0.06 * Math.sin(x * 9 + z * 8);
      bp.setXYZ(i, x * k, y * k * 0.7, z * k);
    }
    boulder.computeVertexNormals();
    scatter(new THREE.InstancedMesh(painted(boulder, (x, y, z) => 0.6 + 0.35 * y + 0.12 * Math.sin(x * 13 + z * 11)), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }), 150), 90, 110, 8, () => { const w = 0.8 + r() ** 3 * 6; return [w, w * (0.6 + r() * 0.7)]; }, [0x6a7a78, 0x5a6470, 0x74705e], 0.5);

    // small things on the sand: starfish, shells, pebbles
    const star = new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2);
    const sp = star.attributes.position;
    for (let i = 1; i < sp.count; i++) {
      const a = Math.atan2(sp.getZ(i), sp.getX(i));
      const k = 0.42 + 0.58 * Math.max(0, Math.cos(a * 5)) ** 0.8;
      sp.setXYZ(i, sp.getX(i) * k, 0.02, sp.getZ(i) * k);
    }
    sp.setY(0, 0.22);
    star.computeVertexNormals();
    const pebble = new THREE.IcosahedronGeometry(1, 1).scale(1, 0.55, 0.8);
    const shell = new THREE.ConeGeometry(0.6, 1.7, 9, 5).rotateZ(1.35).translate(0, 0.35, 0);
    const litterMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 });
    glowing(litterMat, 0.12);
    for (const [shape, n, size, tints] of [
      [painted(star, (x, _y, z) => 1.1 - 0.4 * Math.hypot(x, z)), 170, [0.25, 0.5], [0xff7a4a, 0xf05a7a, 0xffc060, 0x8a7af0]],
      [painted(pebble, (_x, y) => 0.7 + 0.4 * y), 900, [0.08, 0.42], [0x8a928c, 0xb4b0a0, 0x6a7680, 0xc8bca8]],
      [painted(shell, (x) => 0.7 + 0.35 * Math.abs(Math.sin(x * 11))), 200, [0.12, 0.34], [0xf6e6d6, 0xf0b8b0, 0xd8c8f0]],
    ] as const) scatter(new THREE.InstancedMesh(shape, litterMat, n), 84, 66, 2, () => { const w = size[0] + r() * (size[1] - size[0]); return [w, w]; }, tints, 0.25);

    // kelp: a ribbon that sways more the higher it reaches; two crossed blades with leaves
    const blade = (turn: number): THREE.BufferGeometry => {
      const g = new THREE.PlaneGeometry(1, 1, 2, 14).translate(0, 0.5, 0);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const y = p.getY(i);
        const leaf = 0.35 + 0.65 * Math.abs(Math.sin(y * 19));
        p.setXYZ(i, p.getX(i) * leaf * (1 - y ** 5) * 0.75, y, 0.12 * Math.sin(y * 20) * Math.abs(p.getX(i)));
      }
      g.computeVertexNormals();
      return g.rotateY(turn);
    };
    const kelpGeo = painted(mergeGeometries([blade(0), blade(1.1), blade(2.2)]), (_x, y) => 0.5 + 0.8 * y);
    const kelp = moving(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, side: THREE.DoubleSide }), this.time, 'sea_kelp', '', /* glsl */ `
      vec3 root = instanceMatrix[3].xyz;
      float ph = root.x * 0.21 + root.z * 0.17;
      float tall = position.y * length(instanceMatrix[1].xyz);
      float sway = position.y * position.y;
      lifeAt.x += (sin(uLifeTime * 0.7 + ph - tall * 0.32) * 1.5 + sin(uLifeTime * 0.23 + ph * 0.4) * 1.6) * sway;
      lifeAt.z += cos(uLifeTime * 0.55 + ph * 1.3 - tall * 0.28) * 1.3 * sway;
      objectNormal = normalize(vec3(objectNormal.x, 0.5, objectNormal.z));`);
    scatter(new THREE.InstancedMesh(kelpGeo, kelp, 700), 92, 110, 9, () => [0.8 + r() * 0.7, 6 + r() * 14], [0x4f8a3a, 0x6fa040, 0x2f8a6a, 0x9a9a3a], 0.06);

    this.patcher.patchObject(this.reef);
  }

  /** Deals the corals out to the near and far meshes again once the camera has moved a little. */
  private sortBeds(camera: THREE.Vector3): void {
    if (this.sorted.distanceToSquared(camera) < 36) return;
    this.sorted.copy(camera);
    for (const b of this.beds) {
      let [near, far] = [0, 0];
      const stop = Math.round(b.n * this.share);
      // the first ones are the garden of the dome, then the reef: take evenly from both
      for (let i = 0; i < b.n; i++) {
        if (Math.floor(((i + 1) * stop) / b.n) === Math.floor((i * stop) / b.n)) continue;
        const k = i * 16;
        const d = (b.at[k + 12] - camera.x) ** 2 + (b.at[k + 13] - camera.y) ** 2 + (b.at[k + 14] - camera.z) ** 2;
        const close = d < 55 * 55;
        const to = close ? b.near : b.far;
        const j = close ? near++ : far++;
        to.instanceMatrix.array.set(b.at.subarray(k, k + 16), j * 16);
        to.instanceColor!.array.set(b.tint.subarray(i * 3, i * 3 + 3), j * 3);
      }
      b.near.count = near;
      b.far.count = far;
      for (const o of [b.near, b.far]) { o.instanceMatrix.needsUpdate = true; o.instanceColor!.needsUpdate = true; }
    }
  }

  update(elapsed: number, camera: THREE.Vector3, underwater: boolean): void {
    this.time.value = elapsed;
    const wet = underwater || camera.y < 25;
    const reach = Math.max(P.x - 230 - camera.x, camera.x + 15150, Math.abs(camera.z - P.z) - 230);
    this.reef.visible = wet && reach < REEF_VIEW;
    this.city.visible = wet && Math.hypot(camera.x - CORAL_CITY.x, camera.z - CORAL_CITY.z) < REEF_VIEW;
    if (this.reefBuilt && this.reef.visible) this.sortBeds(camera);
    if (this.reefBuilt || !this.reef.visible) return;
    if (terrainData.isActive && !terrainData.getTilesInRadius(P.x + 400, P.z, 700).every(({ tx, tz }) => terrainData.hasTile(tx, tz))) return;
    this.reefBuilt = true;
    this.plant();
    this.sortBeds(camera);
  }
}
