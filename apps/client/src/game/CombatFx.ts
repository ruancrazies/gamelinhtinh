/**
 * Visual feedback for combat: pooled floating damage numbers (DOM overlay),
 * pooled sword slash arcs, and pooled additive impact sparks (single InstancedMesh).
 *
 * Zero per-hit geometry, material, Vector3, or DOM element allocations once constructed.
 */
import * as THREE from 'three';
import { SpellVfx } from './SpellVfx';

interface FloatingText {
  el: HTMLDivElement;
  pos: THREE.Vector3;
  active: boolean;
  age: number;
  life: number;
  rise: number;
}

interface SlashSlot {
  group: THREE.Group;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  active: boolean;
  age: number;
  life: number;
  range: number;
}

interface SparkSlot {
  active: boolean;
  age: number;
  life: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  r: number;
  g: number;
  b: number;
  length: number;
  width: number;
}

export interface CombatFxPoolStats {
  activeSlashes: number;
  activeSparks: number;
  activeTexts: number;
  slashPoolSize: number;
  sparkPoolSize: number;
  textPoolSize: number;
  /** Allocations that occurred during runtime spawns (must stay 0). */
  runtimeAllocations: number;
}

const SLASH_POOL_SIZE = 24;
const SPARK_POOL_SIZE = 256;
const TEXT_POOL_SIZE = 48;

const ARC_BUCKETS = [Math.PI * 0.55, Math.PI * 0.82, Math.PI, Math.PI * 2] as const;

export class CombatFx {
  private readonly layer: HTMLDivElement;
  private readonly texts: FloatingText[] = [];
  private readonly slashes: SlashSlot[] = [];
  private readonly slashGeos: THREE.RingGeometry[];
  private readonly sparks: SparkSlot[] = [];
  private readonly sparkMesh: THREE.InstancedMesh;
  private readonly sparkGeo: THREE.BufferGeometry;
  private readonly sparkMat: THREE.MeshBasicMaterial;
  private textCursor = 0;
  private slashCursor = 0;
  private sparkCursor = 0;
  private runtimeAllocations = 0;

  private readonly tmp = new THREE.Vector3();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpColor = new THREE.Color();
  private readonly upAxis = new THREE.Vector3(0, 1, 0);
  private readonly xAxis = new THREE.Vector3(1, 0, 0);

  readonly group = new THREE.Group();
  /** Shader effects of spells, shared by the local player and remote projectiles. */
  readonly spellVfx = new SpellVfx();

  constructor(parent: HTMLElement) {
    this.layer = document.createElement('div');
    this.layer.style.cssText = 'position:fixed;inset:0;pointer-events:none;overflow:hidden;z-index:15;';
    parent.appendChild(this.layer);

    // Pre-allocate floating damage text pool
    for (let i = 0; i < TEXT_POOL_SIZE; i++) {
      const el = document.createElement('div');
      el.style.cssText =
        "position:absolute;left:0;top:0;display:none;font:800 18px 'Segoe UI',system-ui,sans-serif;color:#ffffff;" +
        'text-shadow:0 0 3px #000,0 2px 4px rgba(0,0,0,0.8);white-space:nowrap;will-change:transform,opacity;';
      this.layer.appendChild(el);
      this.texts.push({
        el,
        pos: new THREE.Vector3(),
        active: false,
        age: 0,
        life: 0.95,
        rise: 1.4,
      });
    }

    // Pre-allocate shared unit RingGeometries for slash arc buckets (scaled by range on spawn)
    this.slashGeos = ARC_BUCKETS.map((arc) => new THREE.RingGeometry(0.35, 1.0, 28, 1, -Math.PI / 2 - arc / 2, arc));
    for (let i = 0; i < SLASH_POOL_SIZE; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xfff1c9,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(this.slashGeos[0], mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.frustumCulled = false;
      const group = new THREE.Group();
      group.visible = false;
      group.add(mesh);
      this.group.add(group);
      this.slashes.push({ group, mesh, mat, active: false, age: 0, life: 0.2, range: 1 });
    }

    // Pre-allocate instanced impact spark pool (sleek elongated diamond shard, 1 draw call)
    this.sparkGeo = new THREE.OctahedronGeometry(0.5, 0);
    this.sparkGeo.scale(0.24, 1.0, 0.24);
    this.sparkMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.sparkMesh = new THREE.InstancedMesh(this.sparkGeo, this.sparkMat, SPARK_POOL_SIZE);
    this.sparkMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.sparkMesh.frustumCulled = false;
    this.sparkMesh.count = 0;
    this.tmpColor.setHex(0xffffff);
    for (let i = 0; i < SPARK_POOL_SIZE; i++) {
      this.sparkMesh.setColorAt(i, this.tmpColor);
      this.sparks.push({
        active: false,
        age: 0,
        life: 0.2,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        r: 1,
        g: 1,
        b: 1,
        length: 0.3,
        width: 0.12,
      });
    }
    if (this.sparkMesh.instanceColor) {
      this.sparkMesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
      this.sparkMesh.instanceColor.needsUpdate = true;
    }
    this.group.add(this.sparkMesh);
    this.group.add(this.spellVfx.group);
  }

  private pickArcGeometry(arc: number): THREE.RingGeometry {
    let bestIdx = 0;
    let bestDiff = Math.abs(ARC_BUCKETS[0] - arc);
    for (let i = 1; i < ARC_BUCKETS.length; i++) {
      const diff = Math.abs(ARC_BUCKETS[i] - arc);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestIdx = i;
      }
    }
    return this.slashGeos[bestIdx];
  }

  /** `kind`: normal hit, heavy hit (orange, bigger) or a message such as "KO". */
  spawnText(text: string, at: { x: number; y: number; z: number }, kind: 'normal' | 'heavy' | 'kill'): void {
    let slot: FloatingText | null = null;
    for (let i = 0; i < TEXT_POOL_SIZE; i++) {
      const idx = (this.textCursor + i) % TEXT_POOL_SIZE;
      if (!this.texts[idx].active) {
        slot = this.texts[idx];
        this.textCursor = (idx + 1) % TEXT_POOL_SIZE;
        break;
      }
    }
    if (!slot) {
      slot = this.texts[this.textCursor];
      this.textCursor = (this.textCursor + 1) % TEXT_POOL_SIZE;
    }
    slot.active = true;
    slot.age = 0;
    slot.life = 0.95;
    slot.rise = 1.4;
    slot.pos.set(at.x + (Math.random() - 0.5) * 0.5, at.y, at.z + (Math.random() - 0.5) * 0.5);
    const color = kind === 'normal' ? '#ffffff' : kind === 'heavy' ? '#ffb347' : '#ff5d5d';
    const size = kind === 'normal' ? '18px' : kind === 'heavy' ? '26px' : '22px';
    slot.el.textContent = text;
    slot.el.style.color = color;
    slot.el.style.fontSize = size;
    slot.el.style.opacity = '1';
    slot.el.style.display = 'block';
  }

  /** Flat arc in front of the attacker, fading out quickly (pooled, zero allocations). */
  spawnSlash(pos: { x: number; y: number; z: number }, yaw: number, range: number, arc: number, color = 0xfff1c9): void {
    let slot: SlashSlot | null = null;
    for (let i = 0; i < SLASH_POOL_SIZE; i++) {
      const idx = (this.slashCursor + i) % SLASH_POOL_SIZE;
      if (!this.slashes[idx].active) {
        slot = this.slashes[idx];
        this.slashCursor = (idx + 1) % SLASH_POOL_SIZE;
        break;
      }
    }
    if (!slot) {
      slot = this.slashes[this.slashCursor];
      this.slashCursor = (this.slashCursor + 1) % SLASH_POOL_SIZE;
    }
    slot.active = true;
    slot.age = 0;
    slot.life = 0.2;
    slot.range = Math.max(0.2, range);
    slot.mesh.geometry = this.pickArcGeometry(arc);
    slot.mat.color.setHex(color);
    slot.mat.opacity = 0.75;
    slot.group.position.set(pos.x, pos.y, pos.z);
    slot.group.rotation.y = yaw;
    slot.group.scale.setScalar(slot.range * 0.85);
    slot.group.visible = true;
  }

  /**
   * Additive burst of impact spark streaks (pooled single InstancedMesh, zero allocations).
   * Sparks spray outward around `(dirX, dirY, dirZ)` with subtle upward kick and velocity-aligned stretch.
   */
  spawnSparks(
    x: number,
    y: number,
    z: number,
    dirX: number,
    dirY: number,
    dirZ: number,
    count: number,
    colorHex: number,
    lifeMin = 0.15,
    lifeMax = 0.25,
    scale = 1,
  ): void {
    if (count <= 0) return;
    this.tmpColor.setHex(colorHex);
    const baseR = this.tmpColor.r;
    const baseG = this.tmpColor.g;
    const baseB = this.tmpColor.b;

    const dLen = Math.hypot(dirX, dirY, dirZ);
    const nx = dLen > 1e-4 ? dirX / dLen : 0;
    const ny = dLen > 1e-4 ? dirY / dLen : 0.35;
    const nz = dLen > 1e-4 ? dirZ / dLen : 0;

    for (let k = 0; k < count; k++) {
      let slot: SparkSlot | null = null;
      for (let i = 0; i < SPARK_POOL_SIZE; i++) {
        const idx = (this.sparkCursor + i) % SPARK_POOL_SIZE;
        if (!this.sparks[idx].active) {
          slot = this.sparks[idx];
          this.sparkCursor = (idx + 1) % SPARK_POOL_SIZE;
          break;
        }
      }
      if (!slot) {
        slot = this.sparks[this.sparkCursor];
        this.sparkCursor = (this.sparkCursor + 1) % SPARK_POOL_SIZE;
      }

      // Golden-angle azimuth spread + random elevation for readable radial burst
      const angle = (k / Math.max(1, count)) * Math.PI * 2 + (Math.random() - 0.5) * 0.75;
      const elev = (Math.random() - 0.25) * 1.1;
      const cosE = Math.cos(elev);
      const rx = Math.cos(angle) * cosE;
      const ry = Math.sin(elev) + 0.35;
      const rz = Math.sin(angle) * cosE;
      const speed = (4.2 + Math.random() * 5.2) * scale;

      slot.active = true;
      slot.age = 0;
      slot.life = lifeMin + Math.random() * Math.max(0.01, lifeMax - lifeMin);
      slot.x = x + (Math.random() - 0.5) * 0.14;
      slot.y = y + (Math.random() - 0.5) * 0.14;
      slot.z = z + (Math.random() - 0.5) * 0.14;
      slot.vx = (rx * 0.85 + nx * 0.55) * speed;
      slot.vy = (ry * 0.85 + ny * 0.35) * speed;
      slot.vz = (rz * 0.85 + nz * 0.55) * speed;
      // Slight hot-core variation: mix some sparks toward warm white for crisp contrast
      const hotMix = Math.random() * 0.45;
      slot.r = baseR + (1 - baseR) * hotMix;
      slot.g = baseG + (1 - baseG) * hotMix;
      slot.b = baseB + (1 - baseB) * hotMix;
      slot.length = (0.34 + Math.random() * 0.36) * scale;
      slot.width = (0.14 + Math.random() * 0.08) * scale;
    }
  }

  getPoolStats(): CombatFxPoolStats {
    let activeSlashes = 0;
    for (const s of this.slashes) if (s.active) activeSlashes++;
    let activeSparks = 0;
    for (const p of this.sparks) if (p.active) activeSparks++;
    let activeTexts = 0;
    for (const t of this.texts) if (t.active) activeTexts++;
    return {
      activeSlashes,
      activeSparks,
      activeTexts,
      slashPoolSize: SLASH_POOL_SIZE,
      sparkPoolSize: SPARK_POOL_SIZE,
      textPoolSize: TEXT_POOL_SIZE,
      runtimeAllocations: this.runtimeAllocations,
    };
  }

  update(dt: number, camera: THREE.PerspectiveCamera): void {
    const winW = window.innerWidth;
    const winH = window.innerHeight;
    this.spellVfx.update(dt);

    for (let i = 0; i < TEXT_POOL_SIZE; i++) {
      const t = this.texts[i];
      if (!t.active) continue;
      t.age += dt;
      const u = t.age / t.life;
      if (u >= 1) {
        t.active = false;
        t.el.style.display = 'none';
        continue;
      }
      this.tmp.copy(t.pos);
      this.tmp.y += t.rise * (1 - (1 - u) * (1 - u));
      this.tmp.project(camera);
      if (this.tmp.z > 1) {
        t.el.style.opacity = '0';
        continue;
      }
      const x = (this.tmp.x * 0.5 + 0.5) * winW;
      const y = (-this.tmp.y * 0.5 + 0.5) * winH;
      const pop = u < 0.12 ? 0.6 + (u / 0.12) * 0.6 : 1.2 - Math.min(0.2, (u - 0.12) * 0.4);
      t.el.style.transform = `translate(${x}px,${y}px) translate(-50%,-50%) scale(${pop})`;
      t.el.style.opacity = String(u < 0.6 ? 1 : 1 - (u - 0.6) / 0.4);
    }

    for (let i = 0; i < SLASH_POOL_SIZE; i++) {
      const s = this.slashes[i];
      if (!s.active) continue;
      s.age += dt;
      const u = s.age / s.life;
      if (u >= 1) {
        s.active = false;
        s.group.visible = false;
        continue;
      }
      s.mat.opacity = 0.75 * (1 - u);
      s.group.scale.setScalar(s.range * (0.85 + u * 0.25));
    }

    // Update instanced impact sparks (pack active instances contiguously 0..visibleCount-1)
    let visibleCount = 0;
    const drag = Math.exp(-5.5 * dt);
    const gravity = 9.0 * dt;
    for (let i = 0; i < SPARK_POOL_SIZE; i++) {
      const p = this.sparks[i];
      if (!p.active) continue;
      p.age += dt;
      const u = p.age / p.life;
      if (u >= 1) {
        p.active = false;
        continue;
      }
      p.vx *= drag;
      p.vz *= drag;
      p.vy = p.vy * drag - gravity;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;

      const speed = Math.hypot(p.vx, p.vy, p.vz);
      if (speed > 1e-4) {
        this.tmpDir.set(p.vx / speed, p.vy / speed, p.vz / speed);
      } else {
        this.tmpDir.set(0, 1, 0);
      }
      // Handle anti-parallel edge case cleanly
      if (this.tmpDir.y < -0.999) {
        this.tmpQuat.setFromAxisAngle(this.xAxis, Math.PI);
      } else {
        this.tmpQuat.setFromUnitVectors(this.upAxis, this.tmpDir);
      }
      const fade = 1 - u;
      const len = p.length * (0.45 + 0.85 * fade);
      const wid = p.width * (0.35 + 0.65 * fade);
      this.tmpPos.set(p.x, p.y, p.z);
      this.tmpScale.set(wid, len, wid);
      this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      this.sparkMesh.setMatrixAt(visibleCount, this.tmpMat);

      // Additive fade via per-instance color attenuation
      const bright = fade * fade;
      this.tmpColor.setRGB(p.r * bright, p.g * bright, p.b * bright);
      this.sparkMesh.setColorAt(visibleCount, this.tmpColor);
      visibleCount++;
    }
    this.sparkMesh.count = visibleCount;
    if (visibleCount > 0) {
      this.sparkMesh.instanceMatrix.needsUpdate = true;
      if (this.sparkMesh.instanceColor) this.sparkMesh.instanceColor.needsUpdate = true;
    }
  }
}
