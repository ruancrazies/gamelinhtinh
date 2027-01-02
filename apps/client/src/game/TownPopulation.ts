/**
 * NPCs living in the generated towns: one NpcManager per town, created when the player first comes
 * near and only simulated / drawn while the player is close. Every NPC has a job and a daily schedule
 * (NpcLife.ts); race, height and clothing follow the town's style and nation. Farm animals wander in
 * their pens.
 */
import * as THREE from 'three';
import type { ColliderGrid } from '@shared/collision';
import { ENVIRONMENT_ATTACKER_ID, type AttackerId, type DamageResult, type HitReaction } from '@shared/combat';
import { getTerrainHeight } from '@shared/terrainMath';
import { isDeepWater } from '@shared/worldWater';
import { NATION_COLORS, TOWNS, townWaypoints } from '@shared/worldTowns';
import { townLife, type AnimalKind, type Farm, type JobKind } from '@shared/worldTownLife';
import type { WorldSite } from '@shared/worldSites';
import type { Combatant, CombatantSource } from './CombatWorld';
import type { CombatFeel } from './CombatFeel';
import { TownBrain } from '@shared/townBrain';
import { HUB_ROLES, NpcManager, type Npc, type NpcRole, type NpcTarget } from './NpcManager';
import type { HandTool } from './handTools';
import { legSwing } from './Humanoid';
import type { Outfit } from './humanoidMeshes';
import { farmAnimalMaterial, farmAnimalMeshes } from './farmAnimalMeshes';
import { JOB_TITLE } from './NpcLife';
import { TRADING_POSTS, type Settlement } from './tradingPost';

const ACTIVATE_DIST = 260;

const SETTLEMENTS: ReadonlyArray<{ site: WorldSite; post?: Settlement }> = [...TOWNS.map((site) => ({ site })), ...TRADING_POSTS.map((post) => ({ site: post.site, post }))];

/** Base look of the town's people (race): skin, hair, height, build, and the guard role. */
export function raceOf(t: WorldSite, folk?: Settlement['folk']): { base: NpcRole; guard: NpcRole } {
  const nation = NATION_COLORS[t.town!.nation] ?? 0x5a5a5a;
  const mk = (role: string, hp: number, attack: number, reduction: number, level: number, height: number, skin: number, hair: number, bulk?: number): NpcRole => ({
    role,
    hp,
    attack,
    reduction,
    level,
    height,
    colors: { skin, shirt: 0x8b6f9c, pants: 0x4a4a5c, hair },
    bulk,
  });
  let base: NpcRole;
  switch (t.town!.style) {
    case 'elf':
      base = mk('Tinh linh', 85, 8, 0, 2, 1.86, 0xf2dcc4, 0xe8d8a0);
      break;
    case 'dwarf':
      base = mk('Người lùn', 140, 12, 0.1, 3, 1.36, 0xd9a77c, 0x8a3a1a, 1.28);
      break;
    case 'orc':
      base = mk('Orc', 170, 16, 0.08, 4, 2.0, 0x6f8a4a, 0x1a1a14, 1.3);
      break;
    case 'goblin':
      base = mk('Goblin', 60, 6, 0, 1, 1.1, 0x8aa04a, 0x2a2a20);
      break;
    default:
      base = { ...HUB_ROLES[0], varied: 'skin' };
  }
  if (t.town!.style === 'elf' || t.town!.style === 'orc' || t.town!.style === 'goblin') base.folk = t.town!.style;
  if (folk === 'merfolk') base = mk('Người cá', 130, 14, 0.05, 6, 1.78, 0x8fc8c4, 0x2f7f9a);
  const guard: NpcRole = {
    ...base,
    role: 'Lính gác',
    hp: Math.round(base.hp * 1.9),
    attack: Math.round(base.attack * 2.2),
    reduction: base.reduction + 0.15,
    level: base.level + 3,
    guard: true,
    colors: { ...base.colors, shirt: nation, pants: 0x2d3340 },
  };
  return { base, guard };
}

const CLOTHES: Record<JobKind, { shirt: number; pants: number }> = {
  blacksmith: { shirt: 0x4a4a52, pants: 0x2f2f35 },
  farmer: { shirt: 0xb8a35a, pants: 0x6b5a3a },
  herder: { shirt: 0x6a8a4a, pants: 0x5a4a32 },
  innkeeper: { shirt: 0x8a2a2a, pants: 0x3a2a24 },
  patron: { shirt: 0x5a6a8a, pants: 0x3a3a4a },
  merchant: { shirt: 0xd99a3a, pants: 0x5b4636 },
  priest: { shirt: 0xf0ece0, pants: 0xd8d0c0 },
  guard: { shirt: 0x3d5f8f, pants: 0x2d3340 },
  villager: { shirt: 0x8b6f9c, pants: 0x4a4a5c },
};

const OUTFITS: Record<JobKind, Outfit> = {
  blacksmith: 'smith', farmer: 'farmer', herder: 'farmer', innkeeper: 'merchant', patron: 'citizen', merchant: 'merchant', priest: 'priest', guard: 'guard', villager: 'citizen',
};

const TOOLS: Partial<Record<JobKind, HandTool>> = { blacksmith: 'hammer', farmer: 'hoe', guard: 'spear' };

const VILLAGER_SHIRTS = [0x8b6f9c, 0x5a8aa0, 0xa0705a, 0x7a9a5a, 0xc0a070];

/** Room an animal takes, and the water trough in the middle of the pen (metres). */
const ANIMAL_RADIUS: Record<AnimalKind, number> = { cow: 0.8, sheep: 0.5, pig: 0.5, chicken: 0.2 };
const TROUGH_RADIUS = 1.15;

/** Farm animal that wanders inside its pen and grazes, keeping clear of the trough and of the others. */
class Animal {
  readonly group = new THREE.Group();
  private readonly legs: THREE.Object3D[] = [];
  private readonly head: THREE.Object3D;
  private tx = 0;
  private tz = 0;
  private wait = 0;
  private walked = 0;
  private phase = Math.random() * 6;
  /** 0 standing .. 1 walking. */
  private stride = 0;
  private readonly legLength: number;
  x: number;
  z: number;
  yaw = Math.random() * 6;

  constructor(
    private readonly kind: AnimalKind,
    private readonly pen: Farm['pen'],
    private readonly seed: number,
    /** The animals of the same pen. */
    private readonly herd: readonly Animal[],
  ) {
    const m = farmAnimalMeshes(kind);
    const add = (g: THREE.BufferGeometry, at: readonly [number, number, number]): THREE.Mesh => {
      const o = new THREE.Mesh(g, farmAnimalMaterial);
      o.position.set(...at);
      o.castShadow = true;
      this.group.add(o);
      return o;
    };
    add(m.body, [0, 0, 0]);
    this.head = add(m.head, m.headAt);
    for (const at of m.legs) this.legs.push(add(m.leg, at));
    this.legLength = m.legs[0][1];
    let p = this.randomInPen();
    for (let i = 0; i < 12 && this.blocked(p.x, p.z); i++) p = this.randomInPen();
    this.x = p.x;
    this.z = p.z;
    this.tx = p.x;
    this.tz = p.z;
  }

  private randomInPen(): { x: number; z: number } {
    const margin = 1.4 + ANIMAL_RADIUS[this.kind] * 2;
    let lx = 0;
    let lz = 0;
    for (let i = 0; i < 12 && Math.hypot(lx, lz) < TROUGH_RADIUS + ANIMAL_RADIUS[this.kind]; i++) {
      lx = (Math.random() - 0.5) * (this.pen.w - margin);
      lz = (Math.random() - 0.5) * (this.pen.d - margin);
    }
    const c = Math.cos(this.pen.rot);
    const s = Math.sin(this.pen.rot);
    return { x: this.pen.x + lx * c + lz * s, z: this.pen.z - lx * s + lz * c };
  }

  private blocked(x: number, z: number): boolean {
    return this.herd.some((o) => o !== this && Math.hypot(o.x - x, o.z - z) < ANIMAL_RADIUS[o.kind] + ANIMAL_RADIUS[this.kind]);
  }

  /** Steps out of an obstacle, a little sideways so that it walks round it. */
  private keepClear(x: number, z: number, radius: number, reach: number): void {
    const dx = this.x - x;
    const dz = this.z - z;
    const d = Math.hypot(dx, dz);
    const gap = radius + ANIMAL_RADIUS[this.kind] - d;
    if (gap <= 0 || d < 1e-3) return;
    const s = Math.min(gap, reach) / d;
    this.x += (dx - dz * 0.6) * s;
    this.z += (dz + dx * 0.6) * s;
  }

  update(dt: number, now: number): void {
    const dx = this.tx - this.x;
    const dz = this.tz - this.z;
    const d = Math.hypot(dx, dz);
    let moving = false;
    let step = 0;
    if (d > 0.2) {
      let diff = Math.atan2(dx, dz) - this.yaw;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      this.yaw += diff * Math.min(1, dt * 4);
      // turns round first, then walks where it looks
      step = Math.min(d, (this.kind === 'chicken' ? 1.2 : 0.6) * dt * Math.max(0.15, Math.cos(diff)));
      const nx = this.x + (dx / d) * step;
      const nz = this.z + (dz / d) * step;
      if (!isDeepWater(nx, nz, this.seed)) {
        this.x = nx;
        this.z = nz;
        this.keepClear(this.pen.x, this.pen.z, TROUGH_RADIUS, step * 1.5);
        for (const o of this.herd) if (o !== this) this.keepClear(o.x, o.z, ANIMAL_RADIUS[o.kind], step * 1.5);
      } else {
        this.wait = 0;
      }
      // cannot get there (someone is standing on the spot): stays here
      this.walked += dt;
      if (this.walked > 25) {
        this.tx = this.x;
        this.tz = this.z;
      }
      moving = true;
    } else {
      this.wait -= dt;
      if (this.wait <= 0) {
        const p = this.randomInPen();
        this.tx = p.x;
        this.tz = p.z;
        this.walked = 0;
        this.wait = 3 + Math.random() * 8;
      }
    }
    this.stride += ((moving ? 1 : 0) - this.stride) * Math.min(1, dt * 6);
    // a full cycle covers four times the reach of one leg, so the feet stay where they land
    const swing = this.kind === 'chicken' ? 0.6 : 0.32;
    this.phase += (step * Math.PI) / 2 / (this.legLength * Math.sin(swing));
    this.legs.forEach((l, i) => {
      const p = this.phase + (i % 2 ? Math.PI : 0) + (i > 1 ? Math.PI : 0);
      l.rotation.x = legSwing(p) * swing * this.stride;
      // lifted while it comes forward
      l.position.y = this.legLength * (1 + Math.max(0, -Math.cos(p)) * 0.14 * this.stride);
    });
    // grazing (pecking for the hens) while standing; the head nods along with the steps
    const down = Math.max(0, Math.sin(now * 0.7 + this.phase));
    const graze = down * (this.kind === 'chicken' ? 1.2 + Math.sin(now * 14) * 0.35 : 0.85);
    this.head.rotation.x = Math.sin(this.phase * 2) * 0.06 * this.stride + graze * (1 - this.stride);
    this.group.position.set(this.x, getTerrainHeight(this.x, this.z, this.seed), this.z);
    this.group.rotation.y = this.yaw;
  }
}

export class TownPopulation implements CombatantSource {
  readonly group = new THREE.Group();
  private readonly managers = new Map<string, NpcManager>();
  private readonly animals = new Map<string, { group: THREE.Group; list: Animal[] }>();
  private readonly active = new Set<string>();
  private readonly all: Combatant[] = [];
  private night = false;
  private feel: CombatFeel | null = null;

  constructor(
    private readonly seed: number,
    private readonly colliders: ColliderGrid,
    private readonly overlay: HTMLElement,
  ) {}

  setFeel(feel: CombatFeel): void {
    this.feel = feel;
    for (const m of this.managers.values()) m.setFeel(feel);
  }

  /** NPCs of the towns currently near the player. */
  get combatants(): readonly Combatant[] {
    this.all.length = 0;
    for (const id of this.active) for (const n of this.managers.get(id)!.npcs) this.all.push(n);
    return this.all;
  }

  /** NPCs near the player (for the mini map). */
  get npcs(): readonly Combatant[] {
    return this.combatants;
  }

  /** People of the towns near the player. */
  *people(): Iterable<Npc> {
    for (const id of this.active) yield* this.managers.get(id)!.npcs;
  }

  private managerOf(t: Combatant): NpcManager {
    for (const id of this.active) {
      const m = this.managers.get(id)!;
      if (m.npcs.includes(t as never)) return m;
    }
    throw new Error('NPC not in an active town');
  }

  owns(t: Combatant): boolean {
    for (const id of this.active) if (this.managers.get(id)!.npcs.includes(t as never)) return true;
    return false;
  }

  applyHit(t: Combatant, damage: number, reaction: HitReaction, dirX: number, dirZ: number, knockback: number, now: number, attackerId: AttackerId = ENVIRONMENT_ATTACKER_ID, blocked = false): { result: DamageResult } {
    return this.managerOf(t).applyHit(t, damage, reaction, dirX, dirZ, knockback, now, attackerId, blocked);
  }

  applyDot(t: Combatant, damage: number, now: number, attackerId: AttackerId = ENVIRONMENT_ATTACKER_ID): DamageResult {
    return this.managerOf(t).applyDot(t, damage, now, attackerId);
  }

  private createTown(t: WorldSite, post?: Settlement): NpcManager {
    const life = post?.life ?? townLife(t, this.seed);
    const waypoints = post?.waypoints ?? townWaypoints(t, this.seed);
    const brain = new TownBrain<Npc>(t, life, waypoints, () => this.night && !post?.sleepless, this.seed ^ t.id.length);
    const race = raceOf(t, post?.folk);
    const jobs: Array<{ job: JobKind; slot: number; role: NpcRole; title: string }> = [];
    for (const { job, count } of life.population) {
      for (let i = 0; i < count; i++) {
        const src = job === 'guard' ? race.guard : race.base;
        const clothes = job === 'guard' ? { shirt: src.colors.shirt, pants: src.colors.pants } : CLOTHES[job];
        const shirt = job === 'villager' || job === 'patron' ? VILLAGER_SHIRTS[(i + jobs.length) % VILLAGER_SHIRTS.length] : clothes.shirt;
        const role: NpcRole = { ...src, outfit: OUTFITS[job], tool: TOOLS[job], colors: { ...src.colors, shirt, pants: clothes.pants } };
        jobs.push({ job, slot: i, role, title: JOB_TITLE[job] });
      }
    }
    const m = new NpcManager(waypoints, this.seed, this.colliders, this.overlay, { idPrefix: t.id, brain, jobs });
    if (this.feel) m.setFeel(this.feel);
    this.group.add(m.group);
    // farm animals
    const ag = new THREE.Group();
    const list: Animal[] = [];
    for (const farm of life.farms) {
      const herd: Animal[] = [];
      for (const kind of farm.animals) {
        const a = new Animal(kind, farm.pen, this.seed, herd);
        herd.push(a);
        ag.add(a.group);
        list.push(a);
      }
    }
    this.group.add(ag);
    this.animals.set(t.id, { group: ag, list });
    return m;
  }

  update(dt: number, now: number, camera: THREE.PerspectiveCamera, player: NpcTarget, simulate: boolean, night = false): void {
    this.night = night;
    for (const { site: t, post } of SETTLEMENTS) {
      const near = Math.hypot(t.x - player.x, t.z - player.z) < ACTIVATE_DIST + (t.flatRadius ?? 60);
      let m = this.managers.get(t.id);
      if (near && !m) {
        m = this.createTown(t, post);
        this.managers.set(t.id, m);
      }
      if (!m) continue;
      if (near) this.active.add(t.id);
      else this.active.delete(t.id);
      m.setVisible(near);
      const herd = this.animals.get(t.id);
      if (herd) herd.group.visible = near;
      if (near && simulate) {
        m.update(dt, now, camera, player);
        if (herd) for (const a of herd.list) a.update(dt, now);
      }
    }
  }
}
