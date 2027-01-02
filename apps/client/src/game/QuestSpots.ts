/**
 * What there is to see at the spots quests lead to: a wrecked cart, a fire, a lost pack, tracks. Also the tents of a gang
 * that has settled somewhere. Only drawn for this player, from what the server told them; nothing here blocks the way.
 */
import * as THREE from 'three';
import type { ClueLook } from '@shared/quests/questRules';
import { hashSeed } from '@shared/livingWorld/npcBrain';
import { getWalkableSurfaceHeight } from '@shared/terrainMath';
import type { OnlineState } from '../net/OnlineState';

type Look = ClueLook | 'camp';

const DRAW_DISTANCE = 260;
const LOOK_EVERY = 0.5;
const PUFFS = 7;
const SMOKE_HEIGHT = 16;

const mat = (color: number, extra: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.95, flatShading: true, ...extra });

interface Spot {
  readonly group: THREE.Group;
  readonly smoke: readonly THREE.Sprite[];
}

export class QuestSpots {
  readonly group = new THREE.Group();
  private readonly spots = new Map<string, Spot>();
  private nextLook = 0;
  private readonly wood = mat(0x6b4a2f);
  private readonly dark = mat(0x3a2a1d);
  private readonly cloth = mat(0x8a7a5c, { side: THREE.DoubleSide });
  private readonly banner = mat(0x4a2323, { side: THREE.DoubleSide });
  private readonly stone = mat(0x6f6c66);
  private readonly flame = new THREE.MeshBasicMaterial({ color: 0xff9a3c });
  private readonly print = new THREE.MeshBasicMaterial({ color: 0x1d150f, transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  private readonly puff: THREE.Texture;

  constructor(private readonly seed: number) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const c = canvas.getContext('2d')!;
    const g = c.createRadialGradient(32, 32, 2, 32, 32, 32);
    g.addColorStop(0, 'rgba(190,186,180,.8)');
    g.addColorStop(1, 'rgba(190,186,180,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, 64, 64);
    this.puff = new THREE.CanvasTexture(canvas);
  }

  private part(to: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.Mesh {
    const m = new THREE.Mesh(geometry, material);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    m.castShadow = m.receiveShadow = material !== this.flame && material !== this.print;
    to.add(m);
    return m;
  }

  private fire(to: THREE.Group): THREE.Sprite[] {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      this.part(to, new THREE.DodecahedronGeometry(0.17), this.stone, Math.sin(a) * 0.62, 0.08, Math.cos(a) * 0.62, a, i);
    }
    for (let i = 0; i < 3; i++) this.part(to, new THREE.CylinderGeometry(0.07, 0.08, 0.95, 6), this.dark, 0, 0.16, 0, Math.PI / 2 - 0.25, (i / 3) * Math.PI * 2, 0);
    this.part(to, new THREE.ConeGeometry(0.2, 0.5, 6), this.flame, 0, 0.38, 0);
    return Array.from({ length: PUFFS }, () => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.puff, transparent: true, depthWrite: false, opacity: 0 }));
      to.add(s);
      return s;
    });
  }

  private tent(to: THREE.Group, x: number, z: number, yaw: number): void {
    const t = new THREE.Group();
    t.position.set(x, 0, z);
    t.rotation.y = yaw;
    for (const side of [1, -1]) this.part(t, new THREE.PlaneGeometry(3.2, 2.5), side > 0 ? this.cloth : this.banner, side * 0.78, 0.95, 0, 0, Math.PI / 2, 0).rotation.set(0, Math.PI / 2, side * 0.68, 'ZYX');
    for (const end of [1.5, -1.5]) this.part(t, new THREE.CylinderGeometry(0.05, 0.05, 2.1, 5), this.wood, 0, 1, end);
    to.add(t);
  }

  private build(look: Look, turn: number): Spot {
    const group = new THREE.Group();
    group.rotation.y = turn;
    let smoke: THREE.Sprite[] = [];
    const wheel = (x: number, y: number, z: number, rx: number, rz: number) => {
      this.part(group, new THREE.TorusGeometry(0.52, 0.07, 6, 14), this.dark, x, y, z, rx, 0, rz);
      for (let i = 0; i < 3; i++) this.part(group, new THREE.BoxGeometry(0.98, 0.05, 0.05), this.wood, x, y, z, rx, 0, rz + (i * Math.PI) / 3);
    };
    const pack = (x: number, z: number) => {
      this.part(group, new THREE.BoxGeometry(0.55, 0.38, 0.34), this.cloth, x, 0.2, z, 0.2, 0.6, 0.15);
      this.part(group, new THREE.CylinderGeometry(0.11, 0.11, 0.6, 8), this.banner, x, 0.42, z, 0, 0.6, Math.PI / 2);
    };
    const tracks = () => {
      for (let i = 0; i < 9; i++) {
        const side = i % 2 === 0 ? 0.28 : -0.28;
        this.part(group, new THREE.CircleGeometry(0.2, 8), this.print, side, 0.04, i * 0.85 - 3.4, -Math.PI / 2).scale.set(0.75, 1.2, 1);
      }
    };
    switch (look) {
      case 'cart':
        // On its side, one wheel in the air and one torn off.
        this.part(group, new THREE.BoxGeometry(1.5, 0.12, 2.7), this.wood, 0, 0.72, 0, 0, 0, 1.2);
        this.part(group, new THREE.BoxGeometry(0.1, 0.55, 2.7), this.wood, 0.5, 0.35, 0, 0, 0, 1.2);
        this.part(group, new THREE.CylinderGeometry(0.05, 0.05, 2.2, 6), this.dark, -0.1, 0.25, 2.2, 1.45);
        wheel(-0.62, 1.1, 0.7, 0, 0.3);
        wheel(1.9, 0.1, -0.9, Math.PI / 2, 0);
        this.part(group, new THREE.BoxGeometry(0.6, 0.5, 0.6), this.wood, 1.5, 0.22, 1, 0.3, 0.5, 0.2);
        break;
      case 'pack':
        pack(0, 0);
        tracks();
        break;
      case 'tracks':
        tracks();
        break;
      case 'fire':
        smoke = this.fire(group);
        pack(1.6, 0.6);
        break;
      case 'camp':
        smoke = this.fire(group);
        this.tent(group, 9, 0, Math.PI / 2);
        this.tent(group, -8, 4, -1.1);
        this.tent(group, -3, -9, 0.3);
        break;
    }
    this.group.add(group);
    return { group, smoke };
  }

  /** Spots of accepted quests, those already seen included, and camps everybody has heard of. */
  private wanted(state: OnlineState): Map<string, { look: Look; x: number; z: number }> {
    const out = new Map<string, { look: Look; x: number; z: number }>();
    const camps = [...state.news.values()].flatMap((n) => (n.camp && n.x !== undefined && n.z !== undefined ? [{ x: n.x, z: n.z }] : []));
    const add = (look: Look, x: number, z: number) => {
      if (look === 'camp' || !camps.some((c) => Math.hypot(c.x - x, c.z - z) < 12)) out.set(`${look}:${x}:${z}`, { look, x, z });
    };
    for (const c of camps) add('camp', c.x, c.z);
    for (const q of state.quests) {
      const { objective: o } = q;
      if (o.kind === 'visit' && o.look) add(o.look, o.x, o.z);
      if (o.kind === 'trace') for (const s of o.stops) add(s.look, s.x, s.z);
      if (q.look) add(q.look, q.x, q.z);
    }
    return out;
  }

  private drop(key: string, spot: Spot): void {
    this.group.remove(spot.group);
    spot.group.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
    for (const s of spot.smoke) s.material.dispose();
    this.spots.delete(key);
  }

  update(now: number, camera: { readonly x: number; readonly z: number }, state: OnlineState): void {
    if (now >= this.nextLook) {
      this.nextLook = now + LOOK_EVERY;
      const wanted = this.wanted(state);
      for (const [key, p] of wanted) if (Math.hypot(p.x - camera.x, p.z - camera.z) > DRAW_DISTANCE) wanted.delete(key);
      for (const [key, spot] of this.spots) if (!wanted.has(key)) this.drop(key, spot);
      for (const [key, { look, x, z }] of wanted) {
        let spot = this.spots.get(key);
        if (!spot) this.spots.set(key, (spot = this.build(look, ((hashSeed(key) % 628) / 100))));
        // The ground may arrive after the spot is first in range.
        spot.group.position.set(x, getWalkableSurfaceHeight(x, z, this.seed), z);
      }
    }
    for (const { smoke } of this.spots.values()) {
      smoke.forEach((s, i) => {
        const t = (now * 0.09 + i / PUFFS) % 1;
        s.position.set(Math.sin(t * 5 + i) * t * 1.4, 0.7 + t * SMOKE_HEIGHT, t * 2.2);
        s.scale.setScalar(0.8 + t * 3.6);
        s.material.opacity = 0.42 * Math.min(1, t * 8) * (1 - t);
      });
    }
  }
}
