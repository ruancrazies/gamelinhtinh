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
      base = { ...HUB_ROLES[0] };
  }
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

const VILLAGER_SHIRTS = [0x8b6f9c, 0x5a8aa0, 0xa0705a, 0x7a9a5a, 0xc0a070];

/** Simple farm animal: body, head, four legs; wanders inside its pen. */
class Animal {
  readonly group = new THREE.Group();
  private readonly legs: THREE.Object3D[] = [];
  private tx = 0;
  private tz = 0;
  private wait = 0;
  private phase = Math.random() * 6;
  x: number;
  z: number;
  yaw = Math.random() * 6;

  constructor(
    private readonly kind: AnimalKind,
    private readonly pen: Farm['pen'],
    private readonly seed: number,
  ) {
    const spec = {
      cow: { body: [0.9, 0.75, 1.6], color: 0xf2efe8, spot: 0x2a2420, leg: 0.6, head: 0.45 },
      sheep: { body: [0.7, 0.6, 0.9], color: 0xf4f1ea, spot: 0x2a2420, leg: 0.35, head: 0.28 },
      pig: { body: [0.6, 0.5, 0.95], color: 0xe9a8a0, spot: 0xd08880, leg: 0.25, head: 0.3 },
      chicken: { body: [0.22, 0.25, 0.3], color: 0xf6f2e8, spot: 0xd8402a, leg: 0.16, head: 0.12 },
    }[kind];
    const fur = new THREE.MeshStandardMaterial({ color: spec.color, roughness: 0.95 });
    const dark = new THREE.MeshStandardMaterial({ color: spec.spot, roughness: 0.9 });
    const [w, h, d] = spec.body;
    const body = new THREE.Mesh(kind === 'sheep' ? new THREE.SphereGeometry(0.5, 12, 9) : new THREE.CapsuleGeometry(0.5, 0.6, 4, 10), fur);
    if (kind === 'sheep') body.scale.set(w, h, d);
    else {
      body.rotation.x = Math.PI / 2;
      body.scale.set(w, d / 1.6, h);
    }
    body.position.y = spec.leg + h / 2;
    body.castShadow = true;
    const head = new THREE.Mesh(new THREE.SphereGeometry(spec.head, 10, 8), kind === 'sheep' ? dark : fur);
    head.position.set(0, spec.leg + h * 0.8, d / 2 + spec.head * 0.5);
    head.castShadow = true;
    this.group.add(body, head);
    if (kind === 'cow') {
      for (const sx of [-0.25, 0.2]) {
        const s = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), dark);
        s.position.set(sx, spec.leg + h * 0.65, sx * 1.5);
        s.scale.set(1, 0.6, 1.4);
        this.group.add(s);
      }
    }
    if (kind === 'chicken') {
      const comb = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.08, 0.1), dark);
      comb.position.set(0, spec.leg + h * 0.8 + 0.12, d / 2 + 0.06);
      this.group.add(comb);
    }
    const legGeo = new THREE.CylinderGeometry(w * 0.09, w * 0.08, spec.leg, 6);
    legGeo.translate(0, -spec.leg / 2, 0);
    const legs = kind === 'chicken' ? [[-0.05, 0], [0.05, 0]] : [[-w * 0.3, d * 0.32], [w * 0.3, d * 0.32], [-w * 0.3, -d * 0.32], [w * 0.3, -d * 0.32]];
    for (const [lx, lz] of legs) {
      const leg = new THREE.Mesh(legGeo, kind === 'sheep' || kind === 'chicken' ? dark : fur);
      leg.position.set(lx, spec.leg, lz);
      this.group.add(leg);
      this.legs.push(leg);
    }
    const p = this.randomInPen();
    this.x = p.x;
    this.z = p.z;
    this.tx = p.x;
    this.tz = p.z;
  }

  private randomInPen(): { x: number; z: number } {
    const lx = (Math.random() - 0.5) * (this.pen.w - 2);
    const lz = (Math.random() - 0.5) * (this.pen.d - 2);
    const c = Math.cos(this.pen.rot);
    const s = Math.sin(this.pen.rot);
    return { x: this.pen.x + lx * c + lz * s, z: this.pen.z - lx * s + lz * c };
  }

  update(dt: number, now: number): void {
    const dx = this.tx - this.x;
    const dz = this.tz - this.z;
    const d = Math.hypot(dx, dz);
    let moving = false;
    if (d > 0.2) {
      const speed = this.kind === 'chicken' ? 1.2 : 0.6;
      const nx = this.x + (dx / d) * Math.min(d, speed * dt);
      const nz = this.z + (dz / d) * Math.min(d, speed * dt);
      if (!isDeepWater(nx, nz, this.seed)) {
        this.x = nx;
        this.z = nz;
      } else {
        this.wait = 0;
      }
      let diff = Math.atan2(dx, dz) - this.yaw;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      this.yaw += diff * Math.min(1, dt * 4);
      moving = true;
    } else {
      this.wait -= dt;
      if (this.wait <= 0) {
        const p = this.randomInPen();
        this.tx = p.x;
        this.tz = p.z;
        this.wait = 3 + Math.random() * 8;
      }
    }
    this.phase += dt * (moving ? 9 : 0);
    this.legs.forEach((l, i) => (l.rotation.x = moving ? Math.sin(this.phase + (i % 2 ? Math.PI : 0) + (i > 1 ? Math.PI : 0)) * 0.5 : 0));
    // grazing: dip the whole body a little when standing
    this.group.rotation.x = moving ? 0 : Math.max(0, Math.sin(now * 0.7 + this.phase)) * 0.12;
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
        const role: NpcRole = { ...src, colors: { ...src.colors, shirt, pants: clothes.pants } };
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
      for (const kind of farm.animals) {
        const a = new Animal(kind, farm.pen, this.seed);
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
