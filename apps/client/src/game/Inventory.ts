/**
 * Carried bag + dropped bags (GDD Ch.1 "Cái chết, túi đồ và kho đồ"):
 * loot goes into the bag; on death every item that "Rơi khi chết" drops in a sack at the death spot,
 * which anyone (for now: the player) can pick up again by walking over it.
 */
import * as THREE from 'three';
import { ITEMS, type LootRoll } from '@shared/gameData';
import { getWalkableSurfaceHeight } from '@shared/terrainMath';

const PICKUP_RADIUS = 2.2;

export const RARITY_COLOR: Record<string, string> = {
  'Thường': '#e8e8e8',
  'Khá': '#7fd97f',
  'Hiếm': '#6fb4ff',
  'Sử thi': '#c58cff',
  'Huyền thoại': '#ffb347',
};

export class Inventory {
  readonly items = new Map<string, number>();
  exp = 0;
  private listeners: Array<() => void> = [];

  onChange(fn: () => void): void {
    this.listeners.push(fn);
  }

  private changed(): void {
    for (const fn of this.listeners) fn();
  }

  add(loot: readonly LootRoll[]): void {
    if (!loot.length) return;
    for (const l of loot) this.items.set(l.item, (this.items.get(l.item) ?? 0) + l.count);
    this.changed();
  }

  /** Mirrors a bag that lives on the server. */
  replace(items: readonly { readonly defId: string; readonly count: number }[]): void {
    this.items.clear();
    for (const i of items) this.items.set(i.defId, (this.items.get(i.defId) ?? 0) + i.count);
    this.changed();
  }

  addExp(n: number): void {
    if (n <= 0) return;
    this.exp += n;
    this.changed();
  }

  restoreLifetimeExp(total: number): void {
    this.exp = Math.max(this.exp, 0, Math.floor(Number.isFinite(total) ? total : 0));
    this.changed();
  }

  /** Removes and returns every item that drops on death; items marked "Không" stay. */
  takeDroppable(): LootRoll[] {
    const out: LootRoll[] = [];
    for (const [id, count] of [...this.items]) {
      const def = ITEMS.get(id);
      if (def && !def.dropsOnDeath) continue;
      out.push({ item: id, count });
      this.items.delete(id);
    }
    if (out.length) this.changed();
    return out;
  }

  get totalValue(): number {
    let v = 0;
    for (const [id, n] of this.items) v += (ITEMS.get(id)?.price ?? 0) * n;
    return v;
  }
}

export function lootLabel(l: Pick<LootRoll, 'item' | 'count'>): string {
  return `+${l.count} ${ITEMS.get(l.item)?.name ?? l.item}`;
}

const sackMat = new THREE.MeshStandardMaterial({ color: 0x8a6a3a, roughness: 0.9 });
const sackGlowMat = new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.35, depthWrite: false });
const sackGeo = new THREE.SphereGeometry(0.35, 12, 10);
const sackBeamGeo = new THREE.CylinderGeometry(0.12, 0.3, 6, 10, 1, true);

/** A dropped sack under a beam of light. Geometry and materials are shared by all sacks. */
export function createSackMesh(): THREE.Group {
  const sack = new THREE.Mesh(sackGeo, sackMat);
  sack.scale.set(1, 1.2, 1);
  sack.position.y = 0.38;
  sack.castShadow = true;
  const beam = new THREE.Mesh(sackBeamGeo, sackGlowMat);
  beam.position.y = 3;
  return new THREE.Group().add(sack, beam);
}

interface DroppedBag {
  mesh: THREE.Group;
  x: number;
  z: number;
  loot: LootRoll[];
}

/** Sacks lying in the world after a death. */
export class DroppedBags {
  readonly group = new THREE.Group();
  private readonly bags: DroppedBag[] = [];

  constructor(private readonly seed: number) {}

  drop(x: number, z: number, loot: LootRoll[]): void {
    if (!loot.length) return;
    const g = createSackMesh();
    g.position.set(x, getWalkableSurfaceHeight(x, z, this.seed), z);
    this.group.add(g);
    this.bags.push({ mesh: g, x, z, loot });
  }

  /** Returns the loot of every bag the player stands on (and removes those bags). */
  pickup(x: number, z: number, now: number): LootRoll[] {
    const got: LootRoll[] = [];
    for (let i = this.bags.length - 1; i >= 0; i--) {
      const b = this.bags[i];
      b.mesh.rotation.y = now * 0.8;
      if (Math.hypot(b.x - x, b.z - z) > PICKUP_RADIUS) continue;
      got.push(...b.loot);
      this.group.remove(b.mesh);
      this.bags.splice(i, 1);
    }
    return got;
  }

  get count(): number {
    return this.bags.length;
  }

  get positions(): Array<{ x: number; z: number }> {
    return this.bags.map((b) => ({ x: b.x, z: b.z }));
  }
}
