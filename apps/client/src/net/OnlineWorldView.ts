/**
 * Online world presentation driven purely by authoritative server snapshots & events
 * (`apps/client/src/net/OnlineWorldView.ts`).
 *
 * Renders remote players, monsters, and projectiles with ~100 ms snapshot interpolation,
 * and displays damage, HP plates, EXP, and loot strictly from server events.
 */
import * as THREE from 'three';
import { BASIC_COMBO } from '@shared/combat';
import { BOSS_ARENAS } from '@shared/bossArena';
import { isBoss, MONSTER_SKILLS, MONSTERS } from '@shared/gameData';
import type { MonsterAiState } from '@shared/monsterSim';
import type { LootView, MonsterSnapshot, NpcAnim, NpcRole, NpcSnapshot, PlayerSnapshot, ProjectileSnapshot, ServerGameEvent } from '@shared/protocol';
import { FORM_KINDS } from '@shared/playerEffects';
import { getSpellPresentation, SPELL_RULES, type SpellRule } from '@shared/spells';
import { caveSight } from '@shared/structurePlans';
import type { CombatFeel } from '../game/CombatFeel';
import type { CombatFx } from '../game/CombatFx';
import { FormBody } from '../game/FormBody';
import { Humanoid, type HumanoidColors } from '../game/Humanoid';
import type { HandTool } from '../game/handTools';
import type { Outfit } from '../game/humanoidMeshes';
import { HumanoidAnimator, type HumanoidAction, type HumanoidAnimationState } from '../game/HumanoidAnimator';
import { createSackMesh, lootLabel } from '../game/Inventory';
import { MonsterBody } from '../game/MonsterBody';
import { Telegraph } from '../game/monsters/Telegraph';
import { DEFAULT_SEED } from '@shared/constants';
import { monsterBodyMetrics } from '@shared/monsterMetrics';
import type { SpellSystem } from '../game/SpellSystem';
import type { SpellOrb } from '../game/SpellVfx';
import type { MiniMapMarker } from '../ui/MiniMap';
import type { OnlineSession, TimedSnapshot } from './OnlineSession';
import type { OnlineState } from './OnlineState';

export const ONLINE_INTERP_DELAY_MS = 100;
const PICKUP_RADIUS = 2.2;
/** Like the player's own avatar: out of combat the sword hangs on the back. */
const SWORD_DRAWN_SECONDS = 4;

const REMOTE_PALETTES: readonly HumanoidColors[] = [
  { skin: 0xe6bd98, shirt: 0x3b8ce9, pants: 0x24304a, hair: 0x261a14 },
  { skin: 0xd9a982, shirt: 0x3fb874, pants: 0x253830, hair: 0x4a2f1d },
  { skin: 0xf0c9a8, shirt: 0xc9529c, pants: 0x36243d, hair: 0x1e1824 },
  { skin: 0xc9966f, shirt: 0xd96b38, pants: 0x3a2a22, hair: 0x302016 },
];

const ELEMENT_COLOR: Record<string, number> = {
  'Hỏa': 0xff7a1f,
  Hoa: 0xff7a1f,
  'Thủy': 0x4ab0ff,
  'Lôi': 0xfff04a,
  'Phong': 0xb0ffd0,
  'Thổ': 0xc09050,
  'Tử Linh': 0xa070ff,
  'Không gian': 0x6040c0,
  pure: 0xb48cff,
};

/** Looks of the people in world events. */
const NPC_LOOKS: Record<NpcRole, { readonly height: number; readonly bulk?: number; readonly colors: HumanoidColors; readonly outfit: Outfit; readonly tool?: HandTool }> = {
  vip: { height: 1.68, colors: { skin: 0xf2d2b6, shirt: 0xd8b45a, pants: 0x8a4a86, hair: 0x7a4a24 }, outfit: 'noble' },
  guard: { height: 1.8, bulk: 1.12, colors: { skin: 0xd9ab84, shirt: 0x8f9bb0, pants: 0x34405c, hair: 0x2a2018 }, outfit: 'guard', tool: 'sword' },
  bandit: { height: 1.74, colors: { skin: 0xc0906a, shirt: 0x5a3b2c, pants: 0x2c2622, hair: 0x17120f }, outfit: 'bandit', tool: 'axe' },
  boss: { height: 1.94, bulk: 1.25, colors: { skin: 0xb98560, shirt: 0x7a1f24, pants: 0x231c1c, hair: 0x100c0c }, outfit: 'bandit', tool: 'axe' },
};

const NPC_ACTION: Record<NpcAnim, { readonly action: HumanoidAction; readonly seconds: number }> = {
  idle: { action: 'idle', seconds: 1 },
  walk: { action: 'walk', seconds: 1 },
  run: { action: 'run', seconds: 1 },
  windup: { action: 'windup', seconds: 0.55 },
  attack: { action: 'attack', seconds: BASIC_COMBO[0].duration },
  hit: { action: 'flinch', seconds: 0.4 },
  captive: { action: 'stagger', seconds: 1 },
  dead: { action: 'death', seconds: 0.8 },
};

/** A remote player or an event NPC. */
interface PersonView {
  readonly humanoid: Humanoid;
  readonly height: number;
  readonly animator: HumanoidAnimator;
  /** Players only: the shape a transformation spell gives them. */
  form: FormBody | null;
  /** Passing for someone else: no name plate, no map marker. */
  disguised: boolean;
  readonly plate: HTMLDivElement;
  readonly labelEl: HTMLDivElement;
  readonly barFill: HTMLDivElement;
  action: HumanoidAction;
  actionTime: number;
  flash: number;
  /** Seconds a player keeps the sword drawn. */
  drawn: number;
  lastX: number;
  lastZ: number;
  alive: boolean;
}

type PersonSnapshot = PlayerSnapshot | NpcSnapshot;

interface RemoteMonsterView {
  readonly id: string;
  readonly defId: string;
  readonly body: MonsterBody;
  readonly plate: HTMLDivElement;
  readonly barFill: HTMLDivElement;
  readonly isBoss: boolean;
  /** Stage of a boss fight, see `MonsterSnapshot.fight`. */
  fight: number;
  hp: number;
  maxHp: number;
  level: number;
  telegraph: { readonly view: Telegraph; readonly seconds: number; time: number } | null;
  walkPhase: number;
  flash: number;
  lastX: number;
  lastZ: number;
  deadTime: number;
  alive: boolean;
  state: MonsterAiState;
  /** Seconds since `state` was first seen. */
  stateTime: number;
}

/** How long the timed monster states last (the server does not send it); used to pace the animation. */
const STATE_SECONDS: Partial<Record<MonsterAiState, number>> = { windup: 0.55, dash: 0.4, recover: 0.5, flinch: 0.3, knockdown: 1.4 };

interface RemoteProjectileView {
  readonly id: string;
  readonly mesh: THREE.Mesh;
}

export interface OnlineViewCallbacks {
  readonly onSelfExpGained?: (ev: Extract<ServerGameEvent, { kind: 'expGained' }>) => void;
  readonly onSelfLoot?: (loot: readonly LootView[]) => void;
  readonly onSelfDamageStat?: (dealt: number, killed: boolean, isDot: boolean) => void;
  readonly onSelfDamaged?: (ev: Extract<ServerGameEvent, { kind: 'damage' }>) => void;
}

function hashId(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = b - a;
  diff = Math.atan2(Math.sin(diff), Math.cos(diff));
  return a + diff * t;
}

function makePlate(widthPx: number, labelText: string, barColor: string): {
  plate: HTMLDivElement;
  labelEl: HTMLDivElement;
  barFill: HTMLDivElement;
} {
  const plate = document.createElement('div');
  plate.className = 'nameplate';
  const labelEl = document.createElement('div');
  labelEl.textContent = labelText;
  const wrap = document.createElement('div');
  wrap.className = 'nameplate-bar';
  wrap.style.width = `${widthPx / 16}rem`;
  const barFill = document.createElement('div');
  barFill.style.background = barColor;
  wrap.appendChild(barFill);
  plate.append(labelEl, wrap);
  return { plate, labelEl, barFill };
}

export class OnlineWorldView {
  readonly group = new THREE.Group();

  private readonly layer: HTMLDivElement;
  private readonly remotePlayers = new Map<string, PersonView>();
  private readonly npcs = new Map<string, PersonView>();
  private readonly sacks = new Map<string, { readonly mesh: THREE.Group; askedAt: number }>();
  private readonly remoteMonsters = new Map<string, RemoteMonsterView>();
  private readonly remoteProjectiles = new Map<string, RemoteProjectileView>();
  private readonly spellProjectiles = new Map<
    string,
    { rule: SpellRule; orb: SpellOrb | null; acc: number; dir: THREE.Vector3 }
  >();
  /** Draws spells of other players with the same effects as the local ones. */
  spells: SpellSystem | null = null;
  private readonly projGeo = new THREE.SphereGeometry(0.28, 10, 8);
  private readonly tmp = new THREE.Vector3();

  constructor(
    overlayParent: HTMLElement,
    private readonly fx: CombatFx,
    private readonly feel: CombatFeel,
    private readonly state: OnlineState,
    private readonly callbacks: OnlineViewCallbacks = {},
  ) {
    this.layer = document.createElement('div');
    this.layer.style.cssText = 'position:fixed;inset:0;pointer-events:none;overflow:hidden;z-index:14;';
    overlayParent.appendChild(this.layer);
  }

  /** Bosses fighting in a closed room right now. */
  get bossFights(): Array<{ readonly arena: number; readonly defId: string; readonly level: number; readonly hp: number; readonly maxHp: number }> {
    const out = [];
    for (const m of this.remoteMonsters.values()) {
      if (!m.isBoss || !m.alive || m.fight === 0) continue;
      out.push({ arena: BOSS_ARENAS.findIndex((a) => a.plan.monster === m.defId), defId: m.defId, level: m.level, hp: m.hp, maxHp: m.maxHp });
    }
    return out;
  }

  get monsterCount(): number {
    let n = 0;
    for (const m of this.remoteMonsters.values()) if (m.alive) n++;
    return n;
  }

  get remotePlayerCount(): number {
    return this.remotePlayers.size;
  }

  getMiniMapMarkers(): MiniMapMarker[] {
    const out: MiniMapMarker[] = [];
    for (const m of this.remoteMonsters.values()) {
      if (m.alive) out.push({ x: m.lastX, z: m.lastZ, kind: m.isBoss ? 'boss' : 'monster' });
    }
    for (const [id, p] of this.remotePlayers) if (!p.disguised) out.push({ x: p.lastX, z: p.lastZ, kind: this.state.inParty(id) ? 'ally' : 'player' });
    for (const n of this.npcs.values()) if (n.alive) out.push({ x: n.lastX, z: n.lastZ, kind: 'npc' });
    for (const s of this.sacks.values()) out.push({ x: s.mesh.position.x, z: s.mesh.position.z, kind: 'bag' });
    for (const n of this.state.news.values()) if (n.x !== undefined && n.z !== undefined) out.push({ x: n.x, z: n.z, kind: 'event' });
    return out;
  }

  update(dt: number, now: number, camera: THREE.PerspectiveCamera, session: OnlineSession, events: readonly ServerGameEvent[]): void {
    // 1. Authoritative server events (damage, slashes, kills, EXP, loot)
    if (events.length > 0) this.handleServerEvents(events, session);

    // 2. Interpolate remote players, monsters & projectiles ~100 ms behind live stream
    const pair = this.pickInterpolationPair(session.snapshots, performance.now() - ONLINE_INTERP_DELAY_MS);
    if (pair) {
      const lists = (kind: 'players' | 'npcs') => [pair.a.snapshot[kind], pair.b.snapshot[kind]] as const;
      this.syncPeople(this.remotePlayers, ...lists('players'), pair.alpha, session.playerId, dt, now);
      this.syncPeople(this.npcs, ...lists('npcs'), pair.alpha, null, dt, now);
      this.syncRemoteMonsters(pair.a.snapshot.monsters, pair.b.snapshot.monsters, pair.alpha, dt, now);
      this.syncRemoteProjectiles(pair.a.snapshot.projectiles, pair.b.snapshot.projectiles, pair.alpha, dt);
    }

    this.collectSacks(session, now);

    // 3. Project nameplates / HP bars to screen space
    this.updatePlates(camera);
  }

  dispose(): void {
    for (const people of [this.remotePlayers, this.npcs]) for (const id of [...people.keys()]) this.removePerson(people, id);
    this.clearSacks();
    for (const m of this.remoteMonsters.values()) {
      this.group.remove(m.body.group);
      m.body.dispose();
      m.plate.remove();
    }
    this.remoteMonsters.clear();
    for (const pr of this.remoteProjectiles.values()) {
      this.group.remove(pr.mesh);
      (pr.mesh.material as THREE.Material).dispose();
    }
    this.remoteProjectiles.clear();
    this.projGeo.dispose();
    this.layer.remove();
  }

  // --------------------------------------------------------------------------- interpolation lookup

  private pickInterpolationPair(
    buffer: readonly TimedSnapshot[],
    renderTimeMs: number,
  ): { a: TimedSnapshot; b: TimedSnapshot; alpha: number } | null {
    if (buffer.length === 0) return null;
    if (buffer.length === 1 || renderTimeMs <= buffer[0].receivedAtMs) {
      return { a: buffer[0], b: buffer[0], alpha: 0 };
    }
    const last = buffer[buffer.length - 1];
    if (renderTimeMs >= last.receivedAtMs) {
      return { a: last, b: last, alpha: 1 };
    }
    for (let i = buffer.length - 2; i >= 0; i--) {
      const a = buffer[i];
      const b = buffer[i + 1];
      if (a.receivedAtMs <= renderTimeMs && renderTimeMs <= b.receivedAtMs) {
        const span = Math.max(1, b.receivedAtMs - a.receivedAtMs);
        const alpha = Math.max(0, Math.min(1, (renderTimeMs - a.receivedAtMs) / span));
        return { a, b, alpha };
      }
    }
    return { a: last, b: last, alpha: 1 };
  }

  // --------------------------------------------------------------------------- remote players

  private syncPeople(
    views: Map<string, PersonView>,
    listA: readonly PersonSnapshot[],
    listB: readonly PersonSnapshot[],
    alpha: number,
    selfId: string | null,
    dt: number,
    now: number,
  ): void {
    const mapA = new Map(listA.map((p) => [p.id, p]));
    const seen = new Set<string>();

    for (const b of listB) {
      if (b.id === selfId) continue;
      seen.add(b.id);
      const a = mapA.get(b.id) ?? b;
      const view = views.get(b.id) ?? this.addPerson(views, b);

      const x = a.x + (b.x - a.x) * alpha;
      const y = a.y + (b.y - a.y) * alpha;
      const z = a.z + (b.z - a.z) * alpha;
      const speed = dt > 0.0001 ? Math.hypot(x - view.lastX, z - view.lastZ) / dt : 0;
      view.lastX = x;
      view.lastZ = z;
      view.alive = b.alive;
      view.humanoid.group.position.set(x, y, z);
      view.humanoid.group.rotation.y = lerpAngle(a.yaw, b.yaw, alpha);
      view.flash = Math.max(0, view.flash - dt * 4);
      view.humanoid.setFlash(view.flash);

      const isNpc = 'anim' in b;
      const attack = !isNpc && b.attackIdx >= 0 ? BASIC_COMBO[b.attackIdx] : BASIC_COMBO[0];
      const npcAction = isNpc ? NPC_ACTION[b.anim] : null;
      const action: HumanoidAction = !b.alive ? 'death' : npcAction ? npcAction.action : (b as PlayerSnapshot).action;
      if (action !== view.action) {
        view.action = action;
        view.actionTime = 0;
      }
      view.actionTime += dt;
      const moving = b.alive && speed > 0.35;
      const pose: HumanoidAnimationState = {
        dt,
        time: now,
        speed: moving ? speed : 0,
        moving,
        grounded: action !== 'air',
        action,
        actionTime: view.actionTime,
        actionDuration: !b.alive ? 0.8 : action === 'attack' ? attack.duration : (npcAction?.seconds ?? 0.5),
        attack,
        attackIndex: isNpc ? 0 : Math.max(0, b.attackIdx),
        castProgress: isNpc ? Math.min(1, view.actionTime / 0.5) : b.castProgress,
      };
      view.animator.update(pose);
      if (!isNpc) {
        view.drawn = action === 'attack' ? SWORD_DRAWN_SECONDS : Math.max(0, view.drawn - dt);
        view.humanoid.stow(view.drawn <= 0);
      }
      if (!isNpc) this.showForm(view, b, pose);

      const labelText = isNpc ? b.name : `${b.name} · Lv.${b.level}`;
      if (view.labelEl.textContent !== labelText) view.labelEl.textContent = labelText;
      view.labelEl.style.color = isNpc ? (b.side === 'gang' ? '#ff9d8f' : '#ffe6b0') : this.state.duel?.opponents.has(b.id) ? '#ff9d8f' : this.state.inParty(b.id) ? '#8ff0ae' : '#fff';
      view.barFill.style.width = `${Math.max(0, Math.min(100, (b.hp / Math.max(1, b.maxHp)) * 100))}%`;
    }

    for (const id of [...views.keys()]) if (!seen.has(id)) this.removePerson(views, id);
  }

  private showForm(view: PersonView, p: PlayerSnapshot, pose: HumanoidAnimationState): void {
    view.disguised = FORM_KINDS[p.form] === 'disguise' && !this.state.inParty(p.id);
    if (!view.form) {
      if (p.form === 0) return;
      const form: FormBody = new FormBody(() => {
        const at = view.humanoid.group.position;
        this.spells?.transform(at.x, at.y, at.z, form.height);
      });
      view.form = form;
      view.humanoid.group.add(form.group);
    }
    view.humanoid.body.visible = !view.form.update(p.form, p.formLook, pose);
    view.form.setFlash(view.flash);
  }

  private addPerson(views: Map<string, PersonView>, b: PersonSnapshot): PersonView {
    const look = 'role' in b ? NPC_LOOKS[b.role] : { height: 1.75, bulk: undefined, colors: REMOTE_PALETTES[hashId(b.id) % REMOTE_PALETTES.length], outfit: 'adventurer' as const, tool: 'sword' as const };
    const humanoid = new Humanoid(look.height, look.colors, { bulk: look.bulk, outfit: look.outfit, tool: look.tool, variant: hashId(b.id) % 12 });
    const { plate, labelEl, barFill } = makePlate(58, '', 'side' in b && b.side === 'gang' ? '#e0463d' : '#52d67a');
    this.group.add(humanoid.group);
    this.layer.appendChild(plate);
    const view: PersonView = { humanoid, height: look.height, animator: new HumanoidAnimator(humanoid), form: null, disguised: false, plate, labelEl, barFill, action: 'idle', actionTime: 0, flash: 0, drawn: 0, lastX: b.x, lastZ: b.z, alive: b.alive };
    views.set(b.id, view);
    return view;
  }

  private removePerson(views: Map<string, PersonView>, id: string): void {
    const view = views.get(id);
    if (!view) return;
    this.group.remove(view.humanoid.group);
    view.form?.dispose();
    view.humanoid.dispose();
    view.plate.remove();
    views.delete(id);
  }

  // --------------------------------------------------------------------------- remote monsters

  private syncRemoteMonsters(
    listA: readonly MonsterSnapshot[],
    listB: readonly MonsterSnapshot[],
    alpha: number,
    dt: number,
    now: number,
  ): void {
    const mapA = new Map<string, MonsterSnapshot>();
    for (const m of listA) mapA.set(m.id, m);
    const seen = new Set<string>();

    for (const b of listB) {
      seen.add(b.id);
      const a = mapA.get(b.id) ?? b;
      let view = this.remoteMonsters.get(b.id);
      if (!view) {
        const def = MONSTERS.get(b.defId) ?? [...MONSTERS.values()][0];
        if (!def) continue;
        const body = new MonsterBody(def, b.split ? 0.6 : 1);
        const tierColor = isBoss(def) ? '#ff6a4a' : def.tier >= 4 ? '#ffb347' : def.tier >= 2 ? '#ffe28a' : '#e8e8e8';
        const { plate, labelEl, barFill } = makePlate(64, '', '#e0463d');
        labelEl.innerHTML = `${def.nameVi}${b.split ? ' (nhỏ)' : ''} · <span style="color:${tierColor}">Lv.${b.level} · Bậc ${def.tier}</span>`;
        this.group.add(body.group);
        this.layer.appendChild(plate);
        view = {
          id: b.id,
          defId: b.defId,
          body,
          plate,
          barFill,
          isBoss: isBoss(def),
          fight: 0,
          hp: b.hp,
          maxHp: b.maxHp,
          level: b.level,
          telegraph: null,
          walkPhase: 0,
          flash: 0,
          lastX: b.x,
          lastZ: b.z,
          deadTime: 0,
          alive: b.alive,
          state: b.aiState,
          stateTime: 0,
        };
        this.remoteMonsters.set(b.id, view);
      }

      const x = a.x + (b.x - a.x) * alpha;
      const y = a.y + (b.y - a.y) * alpha;
      const z = a.z + (b.z - a.z) * alpha;
      const yaw = lerpAngle(a.yaw, b.yaw, alpha);
      const speed = dt > 0.0001 ? Math.hypot(x - view.lastX, z - view.lastZ) / dt : 0;
      view.lastX = x;
      view.lastZ = z;
      view.alive = b.alive;
      [view.fight, view.hp, view.maxHp] = [b.fight, b.hp, b.maxHp];
      if (view.telegraph) {
        const t = view.telegraph;
        t.time += dt;
        if (t.time > t.seconds || !b.alive) {
          t.view.dispose();
          view.telegraph = null;
        } else t.view.update(t.time / t.seconds, x, z, yaw);
      }

      view.body.group.position.set(x, y, z);
      view.body.group.rotation.y = yaw;
      view.flash = Math.max(0, view.flash - dt * 4);
      view.body.setFlash(view.flash);

      if (!b.alive || b.aiState === 'dead') {
        view.deadTime += dt;
        if (view.deadTime > 2) view.body.setOpacity(Math.max(0, 1 - (view.deadTime - 2)));
      } else {
        view.deadTime = 0;
        if (speed > 0.25) view.walkPhase += dt * speed * (4 / Math.max(0.6, Math.sqrt(view.body.height)));
      }
      const state = b.alive ? b.aiState : 'dead';
      if (state !== view.state) {
        view.state = state;
        view.stateTime = 0;
      } else view.stateTime += dt;
      view.body.pose({
        state,
        time: view.stateTime,
        duration: STATE_SECONDS[state] ?? 0,
        phase: view.walkPhase,
        moving: speed > 0.25,
        dt,
        now,
        skill: b.skill,
      });

      view.barFill.style.width = `${Math.max(0, Math.min(100, (b.hp / Math.max(1, b.maxHp)) * 100))}%`;
      view.plate.style.opacity = b.aggro ? '1' : '0.78';
    }

    for (const [id, view] of this.remoteMonsters) {
      if (seen.has(id)) continue;
      this.group.remove(view.body.group);
      view.telegraph?.view.dispose();
      view.body.dispose();
      view.plate.remove();
      this.remoteMonsters.delete(id);
    }
  }

  // --------------------------------------------------------------------------- remote projectiles

  private syncRemoteProjectiles(
    listA: readonly ProjectileSnapshot[],
    listB: readonly ProjectileSnapshot[],
    alpha: number,
    dt: number,
  ): void {
    const mapA = new Map<string, ProjectileSnapshot>();
    for (const p of listA) mapA.set(p.id, p);
    const seen = new Set<string>();

    for (const b of listB) {
      seen.add(b.id);
      const a = mapA.get(b.id) ?? b;
      let view = this.remoteProjectiles.get(b.id);
      const rule = b.owner === 'spell' ? SPELL_RULES[b.kind] : undefined;
      const spells = this.spells;
      if (rule && spells) {
        const x = a.x + (b.x - a.x) * alpha;
        const y = a.y + (b.y - a.y) * alpha;
        const z = a.z + (b.z - a.z) * alpha;
        if (rule.summon) {
          spells.scenery.drawMinion(b.id, rule, x, y, z, null, dt);
          continue;
        }
        let fly = this.spellProjectiles.get(b.id);
        if (!fly) {
          fly = { rule, orb: spells.makeOrb(rule), acc: 0, dir: new THREE.Vector3(0, 0, 1) };
          this.spellProjectiles.set(b.id, fly);
        }
        this.tmp.set(b.x - a.x, b.y - a.y, b.z - a.z);
        if (this.tmp.lengthSq() > 1e-6) fly.dir.copy(this.tmp).normalize();
        fly.acc = spells.drawProjectile(rule, fly.orb, x, y, z, fly.dir.x, fly.dir.y, fly.dir.z, dt, fly.acc);
        continue;
      }
      if (!view) {
        const spellColor = b.owner === 'spell' ? getSpellPresentation(b.kind)?.color : undefined;
        const color = spellColor ?? ELEMENT_COLOR[b.element] ?? 0xffb347;
        const mat = new THREE.MeshBasicMaterial({ color });
        const mesh = new THREE.Mesh(this.projGeo, mat);
        this.group.add(mesh);
        view = { id: b.id, mesh };
        this.remoteProjectiles.set(b.id, view);
      }
      view.mesh.position.set(
        a.x + (b.x - a.x) * alpha,
        a.y + (b.y - a.y) * alpha,
        a.z + (b.z - a.z) * alpha,
      );
    }

    // Impacts are drawn from the server's `spellImpact` event, not from the projectile disappearing.
    for (const [id, fly] of this.spellProjectiles) {
      if (seen.has(id)) continue;
      fly.orb?.release();
      this.spellProjectiles.delete(id);
    }

    for (const [id, view] of this.remoteProjectiles) {
      if (seen.has(id)) continue;
      this.group.remove(view.mesh);
      (view.mesh.material as THREE.Material).dispose();
      this.remoteProjectiles.delete(id);
    }
  }

  // --------------------------------------------------------------------------- server-authoritative events

  private handleServerEvents(events: readonly ServerGameEvent[], session: OnlineSession): void {
    const selfId = session.playerId;
    for (const ev of events) {
      switch (ev.kind) {
        case 'joined':
          // The server repeats every sack in view after each (re)connection.
          this.clearSacks();
          break;
        case 'sackAppeared': {
          this.removeSack(ev.sackId);
          const mesh = createSackMesh();
          mesh.position.set(ev.x, ev.y, ev.z);
          this.group.add(mesh);
          this.sacks.set(ev.sackId, { mesh, askedAt: -Infinity });
          break;
        }
        case 'sackGone':
          this.removeSack(ev.sackId);
          break;
        case 'lootGained':
          if (!this.state.persistent) this.callbacks.onSelfLoot?.(ev.loot);
          this.showLoot(ev.loot, session);
          break;
        case 'npcSlash':
          this.fx.spawnSlash(new THREE.Vector3(ev.x, ev.y, ev.z), ev.yaw, ev.range, ev.arc, 0xffe0c0);
          break;
        case 'attackSlash':
          this.fx.spawnSlash(
            new THREE.Vector3(ev.x, ev.y, ev.z),
            ev.yaw,
            ev.range,
            ev.arc,
            ev.reaction === 'knockdown' ? 0xffb347 : 0xfff1c9,
          );
          break;
        case 'monsterSlash':
          this.fx.spawnSlash(
            new THREE.Vector3(ev.x, ev.y, ev.z),
            ev.yaw,
            ev.range,
            ev.arc,
            ELEMENT_COLOR[ev.element] ?? 0xfff1c9,
          );
          break;
        case 'spellFx':
          this.spells?.playFx(ev);
          if (ev.amount > 0) this.fx.spawnText(`+${ev.amount}`, new THREE.Vector3(ev.x, ev.y + 2.2, ev.z), 'normal');
          break;
        case 'spellImpact': {
          const rule = SPELL_RULES[ev.spellId];
          if (rule && this.spells) {
            this.spells.explode(ev.x, ev.y, ev.z, 0, -1, 0, ev.splashRadius, rule);
            break;
          }
          const color = getSpellPresentation(ev.spellId)?.color ?? 0xff8a2a;
          const r = ev.splashRadius > 0 ? ev.splashRadius : 0.9;
          this.fx.spawnSlash(new THREE.Vector3(ev.x, ev.y, ev.z), 0, r, Math.PI * 2, color);
          break;
        }
        case 'damage': {
          const mon = this.remoteMonsters.get(ev.targetId);
          const remPlayer = this.remotePlayers.get(ev.targetId) ?? this.npcs.get(ev.targetId);
          const topY = ev.y + (mon ? mon.body.height : 1.75) + 0.2;
          const pos = new THREE.Vector3(ev.x, topY, ev.z);
          if (ev.targetId === selfId) {
            if (ev.blocked) {
              this.fx.spawnText('Chặn', pos, 'normal');
            } else {
              const shown = Math.round(ev.amount);
              this.fx.spawnText(
                ev.isDot ? `-${shown} ${ev.element ?? ''}`.trim() : shown > 0 ? `-${shown}` : '0',
                pos,
                ev.isDot ? 'normal' : 'kill',
              );
              this.feel.onHit({
                kind: 'taken',
                at: new THREE.Vector3(ev.x, ev.y + 1.0, ev.z),
                damage: ev.amount,
                element: ev.element,
                viewerPos: new THREE.Vector3(session.playerSim.x, session.playerSim.y, session.playerSim.z),
              });
              this.callbacks.onSelfDamaged?.(ev);
            }
          } else {
            if (mon && !ev.blocked && ev.amount > 0) mon.flash = Math.max(mon.flash, ev.isDot ? 0.5 : 1);
            if (remPlayer && !ev.blocked && ev.amount > 0) remPlayer.flash = Math.max(remPlayer.flash, ev.isDot ? 0.5 : 1);
            this.fx.spawnText(
              ev.blocked ? 'Chặn' : String(Math.round(ev.amount)),
              pos,
              !ev.blocked && ev.isCrit ? 'heavy' : 'normal',
            );
            if (ev.killed) {
              this.fx.spawnText('KO', new THREE.Vector3(ev.x, topY + 0.45, ev.z), 'kill');
            }
            if (ev.attackerId === selfId) {
              this.callbacks.onSelfDamageStat?.(ev.amount, ev.killed, ev.isDot);
              if (!ev.blocked && !ev.isDot) {
                this.feel.onHit({
                  kind: ev.killed ? 'kill' : 'light',
                  at: new THREE.Vector3(ev.x, ev.y + 1.0, ev.z),
                  damage: ev.amount,
                  element: ev.element,
                  viewerPos: new THREE.Vector3(session.playerSim.x, session.playerSim.y, session.playerSim.z),
                });
              }
            }
          }
          break;
        }
        case 'bossPhase':
          this.fx.spawnText(ev.text, new THREE.Vector3(ev.x, ev.y, ev.z), 'kill');
          break;
        case 'bossTelegraph': {
          const mon = this.remoteMonsters.get(ev.monsterId);
          const skill = MONSTER_SKILLS.get(ev.skillId);
          const def = mon && MONSTERS.get(mon.defId);
          if (!mon || !skill || !def) break;
          mon.telegraph?.view.dispose();
          const view = Telegraph.of(def, skill, monsterBodyMetrics(def).radius, ev.points.map(([x, z]) => ({ x, z })), DEFAULT_SEED);
          mon.telegraph = view && { view, seconds: Math.max(0.2, skill.windup), time: 0 };
          if (!view) break;
          view.update(0, ev.x, ev.z, mon.body.group.rotation.y);
          this.group.add(view.group);
          break;
        }
        case 'monsterKilled': {
          // Stored characters are told by `lootGained` once the items are really theirs.
          if (ev.killerId === selfId && ev.loot.length > 0 && !this.state.persistent) {
            this.callbacks.onSelfLoot?.(ev.loot);
            this.showLoot(ev.loot, session);
          }
          break;
        }
        case 'expGained':
          if (ev.playerId === selfId) {
            this.fx.spawnText(
              `+${ev.amount} EXP`,
              new THREE.Vector3(session.playerSim.x, session.playerSim.y + 2.5, session.playerSim.z),
              'normal',
            );
            this.callbacks.onSelfExpGained?.(ev);
          }
          break;
        case 'playerJoined':
          if (ev.playerId !== selfId) {
            this.fx.spawnText(`${ev.name} đã vào`, new THREE.Vector3(ev.x, ev.y + 2.4, ev.z), 'normal');
          }
          break;
        case 'playerLeft':
          this.removePerson(this.remotePlayers, ev.playerId);
          break;
        case 'error':
          console.warn(`[Online] Server error (${ev.code}): ${ev.message}`);
          break;
      }
    }
  }

  private showLoot(loot: readonly LootView[], session: OnlineSession): void {
    const { x, y, z } = session.playerSim;
    loot.forEach((l, i) => this.fx.spawnText(lootLabel(l), new THREE.Vector3(x, y + 2.6 + 0.45 * i, z), 'heavy'));
  }

  // --------------------------------------------------------------------------- sacks

  /** Walking over a sack picks it up, as in single player. */
  private collectSacks(session: OnlineSession, now: number): void {
    const { x, z, alive } = session.playerSim;
    for (const [sackId, sack] of this.sacks) {
      sack.mesh.rotation.y = now * 0.8;
      if (!alive || !this.state.persistent || now - sack.askedAt < 2 || Math.hypot(sack.mesh.position.x - x, sack.mesh.position.z - z) > PICKUP_RADIUS) continue;
      sack.askedAt = now;
      session.act({ kind: 'pickup', sackId });
    }
  }

  private removeSack(sackId: string): void {
    const sack = this.sacks.get(sackId);
    if (sack) this.group.remove(sack.mesh);
    this.sacks.delete(sackId);
  }

  private clearSacks(): void {
    for (const id of [...this.sacks.keys()]) this.removeSack(id);
  }

  // --------------------------------------------------------------------------- floating plates

  private updatePlates(camera: THREE.PerspectiveCamera): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const projectPlate = (plate: HTMLDivElement, x: number, y: number, z: number, maxDist: number) => {
      const dist = camera.position.distanceTo(this.tmp.set(x, y, z));
      if (dist > maxDist) {
        plate.style.display = 'none';
        return;
      }
      this.tmp.set(x, y, z).project(camera);
      if (this.tmp.z > 1 || Math.abs(this.tmp.x) > 1.1 || Math.abs(this.tmp.y) > 1.1 || !caveSight(camera.position.x, camera.position.z, x, z)) {
        plate.style.display = 'none';
        return;
      }
      plate.style.display = 'flex';
      plate.style.transform = `translate(${(this.tmp.x * 0.5 + 0.5) * w}px,${(-this.tmp.y * 0.5 + 0.5) * h}px) translate(-50%,-100%)`;
    };

    for (const people of [this.remotePlayers, this.npcs]) {
      for (const p of people.values()) {
        if (p.disguised) {
          p.plate.style.display = 'none';
          continue;
        }
        const pos = p.humanoid.group.position;
        projectPlate(p.plate, pos.x, pos.y + (p.form?.height || p.height) + 0.4, pos.z, 80);
      }
    }
    for (const m of this.remoteMonsters.values()) {
      if (!m.alive || m.state === 'hidden') {
        m.plate.style.display = 'none';
        continue;
      }
      const pos = m.body.group.position;
      projectPlate(m.plate, pos.x, pos.y + m.body.height + 0.5, pos.z, 42 + m.body.height * 3);
    }
  }
}
