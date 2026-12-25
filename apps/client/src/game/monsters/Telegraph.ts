/** Red marks on the ground that show where a monster's attack is about to land. Shared by offline and online play. */
import * as THREE from 'three';
import { parseSkillArea, type MonsterDef, type MonsterSkillDef } from '@shared/gameData';
import { getWalkableSurfaceHeight } from '@shared/terrainMath';

interface Spot {
  readonly x: number;
  readonly z: number;
}

const RINGS = 5;

export class Telegraph {
  readonly group = new THREE.Group();
  private readonly fill: THREE.MeshBasicMaterial;
  private readonly rim: THREE.MeshBasicMaterial | null = null;
  private readonly marks: THREE.Mesh[] = [];

  /** Null for attacks that show only in the body of the monster. */
  static of(def: MonsterDef, s: MonsterSkillDef, radius: number, points: readonly Spot[], seed: number): Telegraph | null {
    if (!['Vùng', 'Cận chiến', 'Lao tới'].includes(s.kind)) return null;
    // Small, fast melee swings of weak monsters get no ground marker (the body animation is the tell).
    if (s.kind === 'Cận chiến' && def.tier < 3 && !def.boss) return null;
    return new Telegraph(s, radius, points, seed);
  }

  private constructor(s: MonsterSkillDef, radius: number, private readonly points: readonly Spot[], private readonly seed: number) {
    const shape = parseSkillArea(s.area);
    this.fill = new THREE.MeshBasicMaterial({ color: 0xff3020, transparent: true, opacity: 0.2, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    let geo: THREE.BufferGeometry;
    if (s.kind === 'Lao tới') {
      geo = new THREE.PlaneGeometry(radius * 2, s.range, 2, 10);
      geo.rotateX(-Math.PI / 2);
      geo.translate(0, 0, s.range / 2);
    } else if (shape.arc !== undefined || s.kind === 'Cận chiến') {
      const arc = shape.arc ?? Math.PI * 0.55;
      // After rotateX(-90°) angle θ points to (cos θ, 0, −sin θ): θ = −90° is +Z, the monster's forward.
      geo = new THREE.RingGeometry(0.01, s.range + radius, 28, RINGS, -Math.PI / 2 - arc / 2, arc);
      geo.rotateX(-Math.PI / 2);
    } else {
      const r = (shape.radius ?? 4) + (s.range > 0 ? 0 : radius);
      geo = new THREE.RingGeometry(0.01, r, 36, RINGS);
      geo.rotateX(-Math.PI / 2);
      this.rim = new THREE.MeshBasicMaterial({ color: 0xff6a3a, transparent: true, opacity: 0.8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 });
      const rim = new THREE.RingGeometry(r - 0.12, r, 36, 1);
      rim.rotateX(-Math.PI / 2);
      for (let i = 0; i < Math.max(1, points.length); i++) this.add(rim.clone(), this.rim);
      rim.dispose();
    }
    for (let i = 0; i < Math.max(1, points.length); i++) this.add(geo.clone(), this.fill);
    geo.dispose();
    points.forEach((p, i) => {
      for (let k = i; k < this.marks.length; k += points.length) this.lay(this.marks[k], p.x, p.z, 0);
    });
  }

  private add(geo: THREE.BufferGeometry, mat: THREE.Material): void {
    const mesh = new THREE.Mesh(geo, mat);
    geo.userData.flat = (geo.attributes.position.array as Float32Array).slice();
    mesh.renderOrder = 2;
    mesh.frustumCulled = false;
    this.marks.push(mesh);
    this.group.add(mesh);
  }

  /** Drapes a mark over the ground, which slopes in caves and on hills. */
  private lay(mesh: THREE.Mesh, x: number, z: number, yaw: number): void {
    const pos = mesh.geometry.attributes.position as THREE.BufferAttribute;
    const flat = mesh.geometry.userData.flat as Float32Array;
    const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
    for (let i = 0; i < pos.count; i++) {
      const px = x + flat[i * 3] * cos + flat[i * 3 + 2] * sin;
      const pz = z - flat[i * 3] * sin + flat[i * 3 + 2] * cos;
      pos.setXYZ(i, px, getWalkableSurfaceHeight(px, pz, this.seed) + 0.08, pz);
    }
    pos.needsUpdate = true;
  }

  /** `u` = how far the wind-up is, 0..1. Marks without fixed points follow the monster. */
  update(u: number, x: number, z: number, yaw: number): void {
    const k = Math.min(1, u);
    this.fill.opacity = 0.14 + 0.34 * k * k;
    if (this.rim) this.rim.opacity = 0.55 + 0.4 * k;
    if (this.points.length === 0) for (const m of this.marks) this.lay(m, x, z, yaw);
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const m of this.marks) m.geometry.dispose();
    this.fill.dispose();
    this.rim?.dispose();
  }
}
