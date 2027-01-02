/**
 * Hub City above the terrain and the roads: houses, landmarks, street furniture, plots, bunting, smoke and lamps.
 * Buildings and props are written into one set of meshes per quarter; small parts of a quarter vanish with distance.
 */
import * as THREE from 'three';
import type { BuntingSpec, CityLayoutData, ElementType, LandmarkSpec } from '@shared/types';
import type { TextureSet } from '../../textures/PainterlyTextures';
import { HALF, TAU, Writer, hash, type StructureMaterials } from '../structures/kit';
import { TownHouses } from '../TownHouses';
import { buildBackdrop } from './backdrop';
import { LANDMARKS, windmillSails } from './landmarks';
import { wildFlowers } from './plants';
import { drawHubProp, drawPlot } from './props';
import { drawWaterfront } from './waterfront';
import { buildSigns, type Sign } from './signs';

const ELEMENT_COLORS: Record<ElementType, number> = { Hoa: 0xff5224, Thuy: 0x1ec8ff, Loi: 0xffe624, Phong: 0x4dff9e, Tho: 0xc98a42 };
const SPILL_LIGHTS = 4;
const JETS = [-30, -22, -14, -6, 0, 6, 14, 22, 30];

/** Quarter of the city a point belongs to; each one is culled and simplified on its own. */
function quarter(x: number, z: number): string {
  if (z < -195) return 'castle';
  if (x < -150) return 'farm';
  if (x > 75 && z < 100) return z < -50 ? 'arena' : 'harbor';
  if (z < -100) return 'avenue';
  if (z < -35) return x < -14 ? 'craft' : 'glass';
  if (z < 75) return x < -75 ? 'west' : 'plaza';
  if (z < 236) return x < -14 ? 'garden' : 'lake';
  return 'wild';
}

const weather = (hex: number, to: number, k: number): number => new THREE.Color(hex).lerp(new THREE.Color(to), k).getHex();

interface Quarter { x: number; z: number; r: number; detail: THREE.Group }
interface Puff { sprite: THREE.Sprite; x: number; y: number; z: number; phase: number }

export class HubScene {
  public readonly group = new THREE.Group();
  public readonly elementDebugGroup = new THREE.Group();
  /** Lamps and fires in world coordinates, for the shared pool of point lights. */
  public readonly lights: Writer['lights'] = [];
  public readonly spillLightCount = SPILL_LIGHTS;

  private readonly houses: TownHouses;
  private readonly backdropWindows: THREE.MeshStandardMaterial;
  private readonly quarters: Quarter[] = [];
  private readonly lamps: THREE.Vector3[] = [];
  private readonly spill: THREE.PointLight[] = [];
  private readonly puffs: Puff[] = [];
  private readonly smoke: THREE.SpriteMaterial[] = [];
  private readonly wind = { value: 0 };
  private readonly night = { value: 0 };
  private crystal!: THREE.Mesh;
  private crystalLight!: THREE.PointLight;
  private forge!: THREE.Group;
  private blades!: THREE.Group;

  constructor(layout: CityLayoutData, seed: number, textures: TextureSet, private readonly materials: StructureMaterials) {
    // lime wash and weather take the edge off the palette of the layout
    this.houses = new TownHouses(layout.buildings.map((b) => ({ ...b, wallColor: weather(b.wallColor, 0xf1e4cb, 0.6), roofColor: weather(b.roofColor, 0xa8583a, 0.34) })), textures);
    const backdrop = buildBackdrop(seed, textures);
    this.backdropWindows = backdrop.windowMaterial;
    this.group.add(this.houses.group, backdrop.group);

    const writers = new Map<string, Writer>();
    const writer = (x: number, z: number): Writer => {
      const id = quarter(x, z);
      let w = writers.get(id);
      if (!w) writers.set(id, (w = new Writer()));
      return w;
    };
    for (const lm of layout.landmarks) {
      const draw = LANDMARKS[lm.kind];
      if (!draw) throw new Error(`Hub landmark without a model: ${lm.kind}`);
      const w = writer(lm.x, lm.z);
      if (lm.kind === 'east_harbor') draw(w, lm);
      else w.at(lm.x, lm.y, lm.z, lm.rotationY, () => draw(w, lm));
    }
    layout.props.forEach((p, i) => {
      drawHubProp(writer(p.x, p.z), p, i);
      if (p.kind === 'lamp_post') this.lamps.push(new THREE.Vector3(p.x, p.y + 4, p.z));
    });
    drawWaterfront(writer);
    for (const p of layout.plots) drawPlot(writer(p.x, p.z), p);
    for (const b of layout.buntings) this.drawRope(writer((b.x1 + b.x2) / 2, (b.z1 + b.z2) / 2), b);
    for (const f of wildFlowers(seed)) {
      const w = writer(f.x, f.z);
      w.on('detail', () => w.crown(0.2 * f.s, 0x5c8f3e, f.x, f.y + 0.16, f.z, 4, f.x, { flat: 0.5, size: 0.36 * f.s }));
      w.on('detail', () => { for (let q = 0; q < 4; q++) w.cone(0.1 * f.s, 0.1, 'cloth', f.color, f.x + Math.cos(q * 2.4 + f.x) * 0.13, f.y + (0.36 + hash(f.z + q) * 0.16) * f.s, f.z + Math.sin(q * 2.4 + f.x) * 0.13, 5, { rx: Math.PI + (hash(f.x + q) - 0.5) * 0.7, dirt: 0 }); });
    }
    for (const [id, w] of writers) this.addQuarter(id, w);

    this.group.add(this.signs(layout), this.flags(layout.buntings), this.elementDebugGroup);
    for (const lm of layout.landmarks) this.addMoving(lm);
    this.addSmoke(layout);
    this.addDebugBadges(layout);
    for (let i = 0; i < SPILL_LIGHTS; i++) {
      const l = new THREE.PointLight(0xffaa4c, 0, 38, 1.5);
      l.visible = false;
      this.spill.push(l);
      this.group.add(l);
    }
  }

  private addQuarter(id: string, w: Writer): void {
    const { core, detail } = w.finish(this.materials);
    core.name = `hub_${id}`;
    detail.name = `hub_${id}_detail`;
    // small things throw no shadow worth three more draws; scaffolds and frames do
    detail.traverse((o) => { if (o instanceof THREE.Mesh && o.material !== this.materials.wood) o.castShadow = false; });
    this.group.add(core, detail);
    this.lights.push(...w.lights);
    const s = new THREE.Box3().setFromObject(detail).getBoundingSphere(new THREE.Sphere());
    this.quarters.push({ x: s.center.x, z: s.center.z, r: s.radius, detail });
  }

  // ---------------------------------------------------------------------------------------------- text, bunting

  private signs(layout: CityLayoutData): THREE.Mesh {
    const out: Sign[] = [];
    const on = (lm: LandmarkSpec, x: number, y: number, z: number, ry: number, s: Omit<Sign, 'x' | 'y' | 'z' | 'ry'>): void => {
      const p = new THREE.Vector3(x, y, z).applyAxisAngle(THREE.Object3D.DEFAULT_UP, lm.rotationY);
      out.push({ x: p.x + lm.x, y: p.y + lm.y, z: p.z + lm.z, ry: lm.rotationY + ry, ...s });
    };
    for (const lm of layout.landmarks) {
      const front = (lm.depth ?? 0) / 2;
      if (lm.kind === 'vault_bank') on(lm, 0, 10.8, front + 0.03, 0, { w: 9, h: 1, title: 'THE VAULT (KHO ĐỒ)', bg: '#33475a', fg: '#ffe49e' });
      if (lm.kind === 'guild_hall') on(lm, 0, 8.62, front + 1.36, 0, { w: 6.6, h: 1.1, title: "ADVENTURER'S GUILD", bg: '#593b21', fg: '#ffe8a8' });
      if (lm.kind === 'guard_barracks') on(lm, 0, 7.9, front + 0.42, 0, { w: 5.6, h: 1, title: 'GUARD BARRACKS', bg: '#33425c', fg: '#f7edd4' });
      if (lm.kind === 'south_gate') for (const s of [0, 1]) on(lm, 0, 10.5, s ? -2.66 : 2.66, s * Math.PI, { w: 8.6, h: 1.4, title: 'SOUTH GATE', sub: 'END OF SAFE ZONE', bg: '#7a2c2c', fg: '#ffe9c4' });
      if (lm.kind === 'east_harbor') for (const s of [-1, 1]) out.push({ x: 118.5 + s * 0.12, y: 2.7, z: 6, ry: s * HALF, w: 3.4, h: 1, title: 'TO OTHER REGIONS →', bg: '#2b5968', fg: '#fff4d4' });
    }
    const at = (x: number, y: number, z: number, ry: number, ly: number, lz: number, s: Omit<Sign, 'x' | 'y' | 'z' | 'ry'>): void => { out.push({ x: x + Math.sin(ry) * lz, y: y + ly, z: z + Math.cos(ry) * lz, ry, ...s }); };
    for (const p of layout.plots) {
      const title = p.kind === 'shop_stall_plot' ? `SHOP #${p.plotNumber}` : p.kind === 'housing_plot' ? `PLOT #${p.plotNumber}` : `SITE ${p.plotNumber}`;
      at(p.x, p.y, p.z, p.rotationY, 1.645, p.depth / 2 + 0.44, { w: 1.6, h: 0.65, title, bg: '#593d23', fg: '#ffefd0' });
    }
    for (const p of layout.props) {
      if (p.kind === 'job_board') at(p.x, p.y, p.z, p.rotationY, 2, 0.05, { w: 2.36, h: 0.84, title: 'JOB BOARD', sub: 'Quests & Escort Contracts', bg: '#593c22', fg: '#fff0ca' });
      if (p.kind === 'bounty_board') at(p.x, p.y, p.z, p.rotationY, 2, 0.05, { w: 2.36, h: 0.84, title: 'WANTED', sub: 'Outlaws & Free-PvP Alerts', bg: '#6b2929', fg: '#ffe8c6' });
      if (p.kind === 'signpost') at(p.x, p.y, p.z, p.rotationY, 1.76, 0.05, { w: 2.56, h: 1.34, title: 'WARNING', sub: p.label ?? 'Safe Zone Border', bg: '#702d24', fg: '#ffe9c6' });
    }
    return buildSigns(out);
  }

  private static ropeCurve(b: BuntingSpec): THREE.QuadraticBezierCurve3 {
    const [p, q] = [new THREE.Vector3(b.x1, b.y1, b.z1), new THREE.Vector3(b.x2, b.y2, b.z2)];
    const mid = p.clone().add(q).multiplyScalar(0.5);
    mid.y -= 1.1;
    return new THREE.QuadraticBezierCurve3(p, mid, q);
  }

  private drawRope(w: Writer, b: BuntingSpec): void {
    const c = HubScene.ropeCurve(b);
    w.on('detail', () => w.tube(Array.from({ length: 9 }, (_, i) => c.getPoint(i / 8).toArray() as [number, number, number]), 0.025, 'cloth', 0x5a4534, 14, 4));
  }

  /** Pennants on the ropes across the streets; they swing about the rope. */
  private flags(buntings: readonly BuntingSpec[]): THREE.InstancedMesh {
    const spots: Array<{ p: THREE.Vector3; ry: number }> = [];
    for (const b of buntings) {
      const c = HubScene.ropeCurve(b);
      const n = Math.max(8, Math.floor(c.getLength() / 0.95));
      const ry = Math.atan2(b.x2 - b.x1, b.z2 - b.z1) + HALF;
      for (let i = 1; i < n; i++) spots.push({ p: c.getPoint(i / n), ry });
    }
    const g = new THREE.PlaneGeometry(0.62, 0.78, 2, 3).translate(0, -0.39, 0);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) pos.setX(i, pos.getX(i) * (1 + pos.getY(i) / 0.8));
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.75, side: THREE.DoubleSide });
    mat.onBeforeCompile = (s) => {
      s.uniforms.uHubWind = this.wind;
      s.vertexShader = `uniform float uHubWind;\n${s.vertexShader}`.replace('#include <begin_vertex>', `#include <begin_vertex>
        float hubPhase = instanceMatrix[3].x * 0.9 + instanceMatrix[3].z * 1.3;
        transformed.z += position.y * (0.32 * sin(uHubWind * 2.1 + hubPhase) + 0.12 * sin(uHubWind * 5.3 + hubPhase * 2.0 + position.y * 4.0));`);
    };
    mat.customProgramCacheKey = () => 'hub_flags';
    const mesh = new THREE.InstancedMesh(g, mat, spots.length);
    mesh.name = 'hub_flags';
    const m = new THREE.Matrix4();
    const c = new THREE.Color();
    spots.forEach(({ p, ry }, i) => {
      mesh.setMatrixAt(i, m.makeRotationY(ry).setPosition(p));
      mesh.setColorAt(i, c.setHex([0xc8453a, 0xe0b040, 0x3f8f8a, 0x8a63b8, 0xf2ead8][i % 5]));
    });
    return mesh;
  }

  // ---------------------------------------------------------------------------------------------- moving parts

  private addMoving(lm: LandmarkSpec): void {
    const place = <T extends THREE.Object3D>(o: T, x: number, y: number, z: number): T => {
      const g = new THREE.Group();
      g.position.set(lm.x, lm.y, lm.z);
      g.rotation.y = lm.rotationY;
      o.position.set(x, y, z);
      g.add(o);
      this.group.add(g);
      return o;
    };
    if (lm.kind === 'angel_statue') {
      const g = new THREE.LatheGeometry([[0.01, -1.05], [0.42, -0.2], [0.5, 0.25], [0.01, 1.1]].map(([r, y]) => new THREE.Vector2(r, y)), 6).toNonIndexed();
      g.computeVertexNormals();
      this.crystal = place(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x62f2ff, emissive: 0x26d0ff, emissiveIntensity: 1.3, roughness: 0.12, metalness: 0.1 })), 0, 2.7, 4.3);
      this.crystalLight = place(new THREE.PointLight(0x4ae8ff, 3.5, 18), 0, 2.8, 4.3);
    }
    if (lm.kind === 'smithy') {
      const w = new Writer();
      for (let i = 0; i < 9; i++) {
        const a = i * 2.4;
        const r = i ? 0.75 : 0;
        w.lathe([[0.02, 0], [0.3, 0.24], [0.24, 0.62], [0.09, 1.05], [0.01, 1.3 + hash(i) * 0.5]], 'fire', [0xff6a1e, 0xff9a34, 0xffc65a][i % 3], Math.cos(a) * r, 0, Math.sin(a) * r * 0.5, 7, { sx: 0.8, sz: 0.8 });
      }
      this.forge = place(w.finish(this.materials).core, 0, 1.08, 3.6);
      place(new THREE.PointLight(0xff7722, 4.5, 16), 0, 2.3, 5.4);
    }
    if (lm.kind === 'windmill') {
      const w = new Writer();
      windmillSails(w);
      this.blades = place(w.finish(this.materials).core, 0, 13.4, 4.4);
    }
    if (lm.kind === 'fountain_lake') place(this.jets(), 0, 0, 0);
  }

  /** The jets of the lake in one mesh: a rising core and the veil that falls back around it. */
  private jets(): THREE.Mesh {
    const pos: number[] = [];
    const uv: number[] = [];
    const jet: number[] = [];
    const idx: number[] = [];
    const sheet = (x: number, z: number, h: number, i: number, veil: number): void => {
      const [nu, nv] = [18, 16];
      const base = pos.length / 3;
      for (let v = 0; v <= nv; v++) for (let u = 0; u <= nu; u++) {
        const [t, a] = [v / nv, (u / nu) * TAU];
        // the core flares near its top; the veil arches over it and widens towards the water
        const r = veil ? 0.3 + Math.sin(Math.min(1, t * 1.6) * HALF) * h * 0.035 + t * t * h * 0.075 : 0.2 + t * t * h * 0.03;
        const y = veil ? h * (1 - 0.06 * (1 - t) ** 4) - t * t * h * (0.5 + 0.5 * veil) : h * t;
        pos.push(x + Math.cos(a) * r, Math.max(-0.3, y), z + Math.sin(a) * r);
        uv.push((u / nu) * 6 + i * 3.7, t);
        jet.push(i * 0.7, 2.6 + (i % 3) * 0.4, veil ? 1 : 0);
      }
      for (let v = 0; v < nv; v++) for (let u = 0; u < nu; u++) { const a = base + v * (nu + 1) + u; idx.push(a, a + 1, a + nu + 2, a, a + nu + 2, a + nu + 1); }
    };
    JETS.forEach((x, i) => { const h = 10 + (1 - Math.abs(x) / 36) * 15; for (const veil of [0, 0.3, 0.9]) sheet(x, Math.sin(i) * 4, h, i, veil); });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('aJet', new THREE.Float32BufferAttribute(jet, 3));
    g.setIndex(idx);
    const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      uniforms: { uTime: this.wind, uNight: this.night },
      vertexShader: /* glsl */ `
        attribute vec3 aJet;
        uniform float uTime;
        varying vec2 vUv;
        varying float vVeil;
        void main() {
          vUv = uv;
          vVeil = aJet.z;
          vec3 p = position;
          p.y *= 0.78 + 0.22 * sin(uTime * aJet.y * 0.6 + aJet.x);
          p.x += p.y * 0.012 * sin(uTime * 0.8 + aJet.x);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uNight;
        varying vec2 vUv;
        varying float vVeil;
        float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float n2(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y); }
        void main() {
          // droplets run along the water: up in the core, down in the veil
          float run = vUv.y * (vVeil > 0.5 ? 5.0 : 7.0) - uTime * (vVeil > 0.5 ? 1.6 : 3.4);
          float drops = n2(vec2(vUv.x * 3.0, run)) * 0.6 + n2(vec2(vUv.x * 9.0, run * 3.0)) * 0.55;
          float a = vVeil > 0.5
            ? smoothstep(0.42, 0.92, drops) * (1.0 - vUv.y * 0.8) * 0.5
            : mix(0.75, 0.3, vUv.y) * smoothstep(0.1, 0.6, drops + 0.3) * (1.0 - smoothstep(0.82, 1.0, vUv.y));
          vec3 col = mix(vec3(0.72, 0.86, 0.94), vec3(1.0), drops);
          gl_FragColor = vec4(col * mix(1.0, 0.34, uNight), a);
        }`,
    }));
    mesh.name = 'hub_lake_jets';
    mesh.renderOrder = 3;
    return mesh;
  }

  private addSmoke(layout: CityLayoutData): void {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const ctx = c.getContext('2d')!;
    for (let i = 0; i < 26; i++) {
      const [a, r] = [i * 2.4, Math.sqrt(hash(i * 3.1)) * 32];
      const [x, y, s] = [64 + Math.cos(a) * r, 64 + Math.sin(a) * r, 16 + hash(i * 7.7) * 14];
      const g = ctx.createRadialGradient(x, y, 0, x, y, s);
      g.addColorStop(0, 'rgba(255,255,255,0.2)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 128, 128);
    }
    const map = new THREE.CanvasTexture(c);
    const PUFFS = 6;
    for (let i = 0; i < PUFFS; i++) this.smoke.push(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, rotation: i * 1.1 }));
    const forge = layout.landmarks.find((l) => l.kind === 'smithy');
    const from = this.houses.chimneys.filter((_, i) => i % 9 === 0).slice(0, 8);
    if (forge) from.push(new THREE.Vector3(-4.5, 11, -2.5).applyAxisAngle(THREE.Object3D.DEFAULT_UP, forge.rotationY).add(new THREE.Vector3(forge.x, forge.y, forge.z)));
    for (const p of from) for (let i = 0; i < PUFFS; i++) {
      const sprite = new THREE.Sprite(this.smoke[i]);
      this.puffs.push({ sprite, x: p.x, y: p.y, z: p.z, phase: i / PUFFS });
      this.group.add(sprite);
    }
  }

  private addDebugBadges(layout: CityLayoutData): void {
    this.elementDebugGroup.visible = false;
    const badges = (x: number, y: number, z: number, r: number, step: number, tags: readonly ElementType[] = []): void => tags.forEach((tag, i) => {
      const m = new THREE.Mesh(new THREE.OctahedronGeometry(r, 0), new THREE.MeshBasicMaterial({ color: ELEMENT_COLORS[tag], wireframe: true }));
      m.position.set(x, y + i * step, z);
      this.elementDebugGroup.add(m);
    });
    for (const p of layout.props) badges(p.x, p.y + 1.8, p.z, 0.65, 0.8, p.element_tags);
    for (const b of layout.buntings) badges((b.x1 + b.x2) / 2, b.y1, (b.z1 + b.z2) / 2, 0.75, 0.8, b.element_tags);
    for (const l of layout.landmarks) badges(l.x, l.y + 4.5, l.z, 1.35, 1.4, l.element_tags);
  }

  // ---------------------------------------------------------------------------------------------- per frame

  /** Hides timbers, tools and other small things further than `reach` metres away. */
  public setDetail(camera: THREE.Vector3, reach: number): void {
    this.houses.setDetail(camera, reach);
    for (const q of this.quarters) q.detail.visible = Math.hypot(camera.x - q.x, camera.z - q.z) - q.r < reach * 0.5;
  }

  public update(elapsed: number, night: number, camera: THREE.Vector3, maxSpillLights: number): void {
    this.wind.value = elapsed;
    this.night.value = night;
    this.houses.windowMaterial.emissiveIntensity = 0.08 + night * 2.4;
    this.backdropWindows.emissiveIntensity = night * 1.7;
    this.crystal.rotation.y = elapsed * 1.1;
    this.crystal.position.y = 2.7 + Math.sin(elapsed * 2.4) * 0.16;
    this.crystalLight.intensity = (2.8 + Math.sin(elapsed * 3) * 0.7) * (1 + night * 1.4);
    this.blades.rotation.z = -elapsed * 0.55;
    this.forge.scale.set(1, 0.92 + Math.sin(elapsed * 9.5) * 0.1 + Math.sin(elapsed * 23) * 0.05, 1);

    // the nearest lamps really light the street
    const count = night > 0.22 ? Math.min(SPILL_LIGHTS, maxSpillLights) : 0;
    const near = count ? this.lamps.map((p) => ({ p, d: Math.hypot(p.x - camera.x, p.z - camera.z) })).sort((a, b) => a.d - b.d) : [];
    this.spill.forEach((l, i) => {
      l.visible = i < count && i < near.length && near[i].d < 320;
      l.intensity = l.visible ? night * 36 : 0;
      if (l.visible) l.position.copy(near[i].p);
    });

    const shade = 1 - night * 0.72;
    for (const p of this.puffs) {
      const t = (elapsed * 0.1 + p.phase) % 1;
      p.sprite.position.set(p.x + t * 2.6 + Math.sin(elapsed * 0.6 + p.phase * 6) * 0.4 * t, p.y + t * 9, p.z - t * 1.4);
      p.sprite.scale.setScalar(0.9 + t * 4);
    }
    this.smoke.forEach((m, i) => {
      const t = (elapsed * 0.1 + i / this.smoke.length) % 1;
      m.opacity = 0.62 * Math.min(1, t * 7) * (1 - t) ** 1.4;
      m.color.setRGB(0.93 * shade, 0.91 * shade, 0.95 * shade);
    });
  }
}
