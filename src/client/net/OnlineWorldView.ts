/**
 * Online world presentation driven purely by authoritative server snapshots & events
 * (`src/client/net/OnlineWorldView.ts`).
 *
 * Renders remote players, monsters, and projectiles with ~100 ms snapshot interpolation,
 * and displays damage, HP plates, EXP, and loot strictly from server events.
 */
import * as THREE from 'three';
import { BOSS_TIER, MONSTERS, type LootRoll } from '@shared/gameData';
import type { MonsterSnapshot, PlayerSnapshot, ProjectileSnapshot, ServerGameEvent } from '@shared/protocol';
import { getSpellPresentation } from '@shared/spells';
import type { CombatFeel } from '../game/CombatFeel';
import type { CombatFx } from '../game/CombatFx';
import { Humanoid, type HumanoidColors } from '../game/Humanoid';
import { HumanoidAnimator } from '../game/HumanoidAnimator';
import { lootLabel } from '../game/Inventory';
import { MonsterBody } from '../game/MonsterBody';
import type { OnlineSession, TimedSnapshot } from './OnlineSession';

export const ONLINE_INTERP_DELAY_MS = 100;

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

interface RemotePlayerView {
  readonly id: string;
  readonly humanoid: Humanoid;
  readonly animator: HumanoidAnimator;
  readonly plate: HTMLDivElement;
  readonly labelEl: HTMLDivElement;
  readonly barFill: HTMLDivElement;
  walkPhase: number;
  flash: number;
  lastX: number;
  lastZ: number;
}

interface RemoteMonsterView {
  readonly id: string;
  readonly defId: string;
  readonly body: MonsterBody;
  readonly plate: HTMLDivElement;
  readonly barFill: HTMLDivElement;
  readonly isBoss: boolean;
  walkPhase: number;
  flash: number;
  lastX: number;
  lastZ: number;
  deadTime: number;
  alive: boolean;
}

interface RemoteProjectileView {
  readonly id: string;
  readonly mesh: THREE.Mesh;
}

export interface OnlineViewCallbacks {
  readonly onSelfExpGained?: (ev: Extract<ServerGameEvent, { kind: 'expGained' }>) => void;
  readonly onSelfLoot?: (loot: readonly LootRoll[], at: THREE.Vector3) => void;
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
  plate.style.cssText =
    'position:absolute;left:0;top:0;display:none;flex-direction:column;align-items:center;gap:2px;will-change:transform;' +
    "font:600 11px 'Segoe UI',system-ui,sans-serif;color:#fff;text-shadow:0 1px 3px #000;white-space:nowrap;";
  const labelEl = document.createElement('div');
  labelEl.textContent = labelText;
  const wrap = document.createElement('div');
  wrap.style.cssText = `width:${widthPx}px;height:6px;background:rgba(0,0,0,0.65);border:1px solid rgba(0,0,0,0.85);border-radius:3px;overflow:hidden;`;
  const barFill = document.createElement('div');
  barFill.style.cssText = `height:100%;width:100%;background:${barColor};`;
  wrap.appendChild(barFill);
  plate.append(labelEl, wrap);
  return { plate, labelEl, barFill };
}

export class OnlineWorldView {
  readonly group = new THREE.Group();

  private readonly layer: HTMLDivElement;
  private readonly remotePlayers = new Map<string, RemotePlayerView>();
  private readonly remoteMonsters = new Map<string, RemoteMonsterView>();
  private readonly remoteProjectiles = new Map<string, RemoteProjectileView>();
  private readonly projGeo = new THREE.SphereGeometry(0.28, 10, 8);
  private readonly tmp = new THREE.Vector3();

  constructor(
    overlayParent: HTMLElement,
    private readonly fx: CombatFx,
    private readonly feel: CombatFeel,
    private readonly callbacks: OnlineViewCallbacks = {},
  ) {
    this.layer = document.createElement('div');
    this.layer.style.cssText = 'position:fixed;inset:0;pointer-events:none;overflow:hidden;z-index:14;';
    overlayParent.appendChild(this.layer);
  }

  get monsterCount(): number {
    let n = 0;
    for (const m of this.remoteMonsters.values()) if (m.alive) n++;
    return n;
  }

  get remotePlayerCount(): number {
    return this.remotePlayers.size;
  }

  getMiniMapMarkers(): Array<{ x: number; z: number; kind: 'monster' | 'boss' | 'npc' }> {
    const out: Array<{ x: number; z: number; kind: 'monster' | 'boss' | 'npc' }> = [];
    for (const m of this.remoteMonsters.values()) {
      if (m.alive) out.push({ x: m.lastX, z: m.lastZ, kind: m.isBoss ? 'boss' : 'monster' });
    }
    for (const p of this.remotePlayers.values()) {
      out.push({ x: p.lastX, z: p.lastZ, kind: 'npc' });
    }
    return out;
  }

  update(dt: number, now: number, camera: THREE.PerspectiveCamera, session: OnlineSession): void {
    // 1. Consume authoritative server events (damage, slashes, kills, EXP, loot)
    const events = session.drainEvents();
    if (events.length > 0) {
      this.handleServerEvents(events, session);
    }

    // 2. Interpolate remote players, monsters & projectiles ~100 ms behind live stream
    const pair = this.pickInterpolationPair(session.snapshots, performance.now() - ONLINE_INTERP_DELAY_MS);
    if (pair) {
      this.syncRemotePlayers(pair.a.snapshot.players, pair.b.snapshot.players, pair.alpha, session.playerId, dt, now);
      this.syncRemoteMonsters(pair.a.snapshot.monsters, pair.b.snapshot.monsters, pair.alpha, dt, now);
      this.syncRemoteProjectiles(pair.a.snapshot.projectiles, pair.b.snapshot.projectiles, pair.alpha);
    }

    // 3. Project nameplates / HP bars to screen space
    this.updatePlates(camera);
  }

  dispose(): void {
    for (const p of this.remotePlayers.values()) {
      this.group.remove(p.humanoid.group);
      p.plate.remove();
    }
    this.remotePlayers.clear();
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

  private syncRemotePlayers(
    listA: readonly PlayerSnapshot[],
    listB: readonly PlayerSnapshot[],
    alpha: number,
    selfId: string | null,
    dt: number,
    now: number,
  ): void {
    const mapA = new Map<string, PlayerSnapshot>();
    for (const p of listA) mapA.set(p.id, p);
    const seen = new Set<string>();

    for (const b of listB) {
      if (b.id === selfId) continue;
      seen.add(b.id);
      const a = mapA.get(b.id) ?? b;
      let view = this.remotePlayers.get(b.id);
      if (!view) {
        const palette = REMOTE_PALETTES[hashId(b.id) % REMOTE_PALETTES.length];
        const humanoid = new Humanoid(1.75, palette);
        const animator = new HumanoidAnimator(humanoid);
        const { plate, labelEl, barFill } = makePlate(58, `${b.name} · Lv.${b.level}`, '#52d67a');
        this.group.add(humanoid.group);
        this.layer.appendChild(plate);
        view = {
          id: b.id,
          humanoid,
          animator,
          plate,
          labelEl,
          barFill,
          walkPhase: 0,
          flash: 0,
          lastX: b.x,
          lastZ: b.z,
        };
        this.remotePlayers.set(b.id, view);
      }

      const x = a.x + (b.x - a.x) * alpha;
      const y = a.y + (b.y - a.y) * alpha;
      const z = a.z + (b.z - a.z) * alpha;
      const yaw = lerpAngle(a.yaw, b.yaw, alpha);
      const speed = dt > 0.0001 ? Math.hypot(x - view.lastX, z - view.lastZ) / dt : 0;
      view.lastX = x;
      view.lastZ = z;

      view.humanoid.group.position.set(x, y, z);
      view.humanoid.group.rotation.y = yaw;
      view.flash = Math.max(0, view.flash - dt * 4);
      view.humanoid.setFlash(view.flash);

      const moving = speed > 0.35;
      view.animator.update({
        dt,
        time: now,
        speed: moving ? speed : 0,
        moving,
        grounded: b.action !== 'air',
        action: b.action === 'cast' ? 'idle' : b.action,
        actionTime: 0,
        actionDuration: 0.5,
      });

      const labelText = `${b.name} · Lv.${b.level}`;
      if (view.labelEl.textContent !== labelText) view.labelEl.textContent = labelText;
      view.barFill.style.width = `${Math.max(0, Math.min(100, (b.hp / Math.max(1, b.maxHp)) * 100))}%`;
    }

    for (const [id, view] of this.remotePlayers) {
      if (seen.has(id)) continue;
      this.group.remove(view.humanoid.group);
      view.plate.remove();
      this.remotePlayers.delete(id);
    }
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
        const tierColor = def.tier >= BOSS_TIER ? '#ff6a4a' : def.tier >= 4 ? '#ffb347' : def.tier >= 2 ? '#ffe28a' : '#e8e8e8';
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
          isBoss: def.tier >= BOSS_TIER,
          walkPhase: 0,
          flash: 0,
          lastX: b.x,
          lastZ: b.z,
          deadTime: 0,
          alive: b.alive,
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

      view.body.group.position.set(x, y, z);
      view.body.group.rotation.y = yaw;
      view.flash = Math.max(0, view.flash - dt * 4);
      view.body.setFlash(view.flash);

      if (!b.alive || b.aiState === 'dead') {
        view.deadTime += dt;
        view.body.setLean((-Math.PI / 2) * Math.min(1, view.deadTime / 0.35));
        if (view.deadTime > 2) view.body.setOpacity(Math.max(0, 1 - (view.deadTime - 2)));
      } else {
        view.deadTime = 0;
        view.body.setLean(b.aiState === 'knockdown' ? -Math.PI / 2.2 : b.aiState === 'flinch' ? -0.28 : 0);
        view.body.windup(b.aiState === 'windup' ? 0.65 : 0);
        if (speed > 0.25) {
          view.walkPhase += dt * speed * (4 / Math.max(0.6, Math.sqrt(view.body.height)));
          view.body.animate(dt, view.walkPhase, 1, now);
        } else {
          view.body.animate(dt, view.walkPhase, 0, now);
        }
      }

      view.barFill.style.width = `${Math.max(0, Math.min(100, (b.hp / Math.max(1, b.maxHp)) * 100))}%`;
      view.plate.style.opacity = b.aggro ? '1' : '0.78';
    }

    for (const [id, view] of this.remoteMonsters) {
      if (seen.has(id)) continue;
      this.group.remove(view.body.group);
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
  ): void {
    const mapA = new Map<string, ProjectileSnapshot>();
    for (const p of listA) mapA.set(p.id, p);
    const seen = new Set<string>();

    for (const b of listB) {
      seen.add(b.id);
      const a = mapA.get(b.id) ?? b;
      let view = this.remoteProjectiles.get(b.id);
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
        case 'spellImpact': {
          const color = getSpellPresentation(ev.spellId)?.color ?? 0xff8a2a;
          const r = ev.splashRadius > 0 ? ev.splashRadius : 0.9;
          this.fx.spawnSlash(new THREE.Vector3(ev.x, ev.y, ev.z), 0, r, Math.PI * 2, color);
          break;
        }
        case 'damage': {
          const mon = this.remoteMonsters.get(ev.targetId);
          const remPlayer = this.remotePlayers.get(ev.targetId);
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
        case 'monsterKilled': {
          if (ev.killerId === selfId && ev.loot.length > 0) {
            const at = new THREE.Vector3(ev.x, ev.y + 2.2, ev.z);
            this.callbacks.onSelfLoot?.(ev.loot, at);
            ev.loot.forEach((l, i) =>
              this.fx.spawnText(lootLabel(l), at.clone().add(new THREE.Vector3(0, 0.45 * (i + 1), 0)), 'heavy'),
            );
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
        case 'playerDied':
          if (ev.playerId === selfId) {
            this.fx.spawnText('Bạn đã ngã!', new THREE.Vector3(ev.x, ev.y + 2.6, ev.z), 'kill');
          }
          break;
        case 'playerJoined':
          if (ev.playerId !== selfId) {
            this.fx.spawnText(`${ev.name} đã vào`, new THREE.Vector3(ev.x, ev.y + 2.4, ev.z), 'normal');
          }
          break;
        case 'playerLeft': {
          const view = this.remotePlayers.get(ev.playerId);
          if (view) {
            this.group.remove(view.humanoid.group);
            view.plate.remove();
            this.remotePlayers.delete(ev.playerId);
          }
          break;
        }
        case 'error':
          console.warn(`[Online] Server error (${ev.code}): ${ev.message}`);
          break;
      }
    }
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
      if (this.tmp.z > 1 || Math.abs(this.tmp.x) > 1.1 || Math.abs(this.tmp.y) > 1.1) {
        plate.style.display = 'none';
        return;
      }
      plate.style.display = 'flex';
      plate.style.transform = `translate(${(this.tmp.x * 0.5 + 0.5) * w}px,${(-this.tmp.y * 0.5 + 0.5) * h}px) translate(-50%,-100%)`;
    };

    for (const p of this.remotePlayers.values()) {
      const pos = p.humanoid.group.position;
      projectPlate(p.plate, pos.x, pos.y + 2.15, pos.z, 80);
    }
    for (const m of this.remoteMonsters.values()) {
      if (!m.alive) {
        m.plate.style.display = 'none';
        continue;
      }
      const pos = m.body.group.position;
      projectPlate(m.plate, pos.x, pos.y + m.body.height + 0.5, pos.z, 42 + m.body.height * 3);
    }
  }
}
