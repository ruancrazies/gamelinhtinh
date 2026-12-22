/**
 * Per-viewer delta snapshots (`src/server/snapshots.ts`): interest management, distance-tiered rates and
 * the v3 delta encoding (static fields once, then only what changed).
 */
import type { MonsterState } from '@shared/monsterSim';
import type { PlayerSim, PlayerSimStateSnapshot } from '@shared/playerSim';
import {
  PROTOCOL_VERSION,
  type CasterStateDelta,
  type InputTickEntry,
  type MonsterSnapshot,
  type PlayerSimStateDelta,
  type PlayerSnapshot,
  type ProjectileSnapshot,
} from '@shared/protocol';
import type { WorldSim } from '@shared/worldSim';
import type { ServerConfig } from './config.ts';
import type { PlayerEntry } from './host.ts';
import { SparseInterestGrid } from './interestGrid.ts';

interface SentRemotePlayer {
  name: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  hp: number;
  maxHp: number;
  level: number;
  alive: boolean;
  action: string;
  attackIdx: number;
  castingSlot: number;
  castProgress: number;
  lastSnapSeq: number;
}

interface SentMonster {
  x: number;
  y: number;
  z: number;
  yaw: number;
  hp: number;
  maxHp: number;
  level: number;
  alive: boolean;
  aiState: string;
  aggro: boolean;
  lastSnapSeq: number;
}

interface SentProjectile {
  x: number;
  y: number;
  z: number;
  lastSnapSeq: number;
}

interface FramePlayer {
  readonly id: string;
  readonly bucket: number;
  readonly snap: PlayerSnapshot;
  readonly x: number;
  readonly z: number;
  fullJson: string | null;
  readonly posDeltaJson: string | null;
}

interface FrameMonster {
  readonly id: string;
  readonly bucket: number;
  readonly snap: MonsterSnapshot;
  readonly x: number;
  readonly z: number;
  fullJson: string | null;
  readonly posDeltaJson: string | null;
}

interface FrameProjectile {
  readonly id: string;
  readonly bucket: number;
  readonly snap: ProjectileSnapshot;
  readonly x: number;
  readonly z: number;
  fullJson: string | null;
  readonly posDeltaJson: string | null;
}

/** What one viewer has been sent so far; the base every delta builds on. */
export class ViewState {
  lastInputSeq = -1;
  lastInputTicks = 0;
  readonly pendingInputTickLog: Array<[number, number]> = [];
  sentSelfName = false;
  lastSelfState: PlayerSimStateSnapshot | null = null;
  /** Player IDs currently visible to this viewer (ensures `playerLeft` reaches observers only). */
  readonly knownPlayerIds = new Set<string>();
  readonly seenPlayers = new Map<string, SentRemotePlayer>();
  readonly seenMonsters = new Map<string, SentMonster>();
  readonly seenProjectiles = new Map<string, SentProjectile>();
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function entityBucket(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h & 3;
}

function diffSelfState(prev: PlayerSimStateSnapshot, cur: PlayerSimStateSnapshot): PlayerSimStateDelta | null {
  const delta: Record<string, unknown> = {};
  let changed = false;

  const keys = Object.keys(cur) as Array<keyof PlayerSimStateSnapshot>;
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    if (k === 'caster') continue;
    if (cur[k] !== prev[k]) {
      delta[k] = cur[k];
      changed = true;
    }
  }

  const pc = prev.caster;
  const cc = cur.caster;
  const cDelta: Record<string, unknown> = {};
  let casterChanged = false;
  const cKeys = Object.keys(cc) as Array<keyof typeof cc>;
  for (let i = 0; i < cKeys.length; i++) {
    const k = cKeys[i];
    if (k === 'cooldowns') {
      const a = pc.cooldowns;
      const b = cc.cooldowns;
      let cdDiff = a.length !== b.length;
      if (!cdDiff) {
        for (let j = 0; j < b.length; j++) {
          if (a[j] !== b[j]) {
            cdDiff = true;
            break;
          }
        }
      }
      if (cdDiff) {
        cDelta.cooldowns = [...b];
        casterChanged = true;
      }
    } else if (cc[k] !== pc[k]) {
      cDelta[k] = cc[k];
      casterChanged = true;
    }
  }
  if (casterChanged) {
    delta.caster = cDelta as CasterStateDelta;
    changed = true;
  }

  return changed ? (delta as PlayerSimStateDelta) : null;
}

function buildPosDeltaJson(
  id: string,
  x: number,
  y: number,
  z: number,
  yaw: number | null,
  px: number,
  py: number,
  pz: number,
  pyaw: number | null,
): string | null {
  let parts = '';
  if (x !== px) parts += `,"x":${x}`;
  if (y !== py) parts += `,"y":${y}`;
  if (z !== pz) parts += `,"z":${z}`;
  if (yaw !== null && yaw !== pyaw) parts += `,"yaw":${yaw}`;
  if (parts.length === 0) return null;
  return `{"id":${JSON.stringify(id)}${parts}}`;
}

export class SnapshotBroadcaster {
  private readonly playerGrid: SparseInterestGrid<FramePlayer>;
  private readonly monsterGrid: SparseInterestGrid<FrameMonster>;
  private readonly projectileGrid: SparseInterestGrid<FrameProjectile>;
  private snapshotSeq = 0;
  private prevFramePlayers = new Map<string, PlayerSnapshot>();
  private prevFrameMonsters = new Map<string, MonsterSnapshot>();
  private prevFrameProjectiles = new Map<string, ProjectileSnapshot>();

  constructor(
    private readonly world: WorldSim,
    private readonly config: ServerConfig,
  ) {
    this.playerGrid = new SparseInterestGrid(config.interestCellSize);
    this.monsterGrid = new SparseInterestGrid(config.interestCellSize);
    this.projectileGrid = new SparseInterestGrid(config.interestCellSize);
  }

  private serializePlayer(p: PlayerSim, name: string): PlayerSnapshot {
    return {
      id: p.id,
      name,
      x: round2(p.x),
      y: round2(p.y),
      z: round2(p.z),
      yaw: round2(p.yaw),
      hp: round2(p.vitals.hp),
      maxHp: p.vitals.maxHp,
      mp: round2(p.caster.mana),
      maxMp: p.caster.maxMana,
      stamina: round2(p.stamina),
      level: p.progress.level,
      exp: p.progress.exp,
      alive: p.alive,
      action: p.currentAction,
      attackIdx: p.attackIdx,
      castingSlot: p.caster.castingSlot,
      castProgress: round2(p.caster.castProgress),
    };
  }

  private serializeMonster(m: MonsterState): MonsterSnapshot {
    return {
      id: m.id,
      defId: m.def.id,
      level: m.level,
      x: round2(m.x),
      y: round2(m.y),
      z: round2(m.z),
      yaw: round2(m.yaw),
      hp: round2(m.vitals.hp),
      maxHp: m.vitals.maxHp,
      alive: m.alive,
      aiState: m.aiState,
      aggro: m.aggro,
      split: m.split,
      summoned: m.summoned,
    };
  }

  private collectProjectiles(): ProjectileSnapshot[] {
    const out: ProjectileSnapshot[] = [];
    for (const p of this.world.spells.projectiles) {
      out.push({
        id: p.id,
        owner: 'spell',
        ownerId: p.casterId,
        kind: p.spell.id,
        element: p.spell.element,
        x: round2(p.state.x),
        y: round2(p.state.y ?? 0),
        z: round2(p.state.z),
      });
    }
    for (const p of this.world.monsters.projectiles) {
      out.push({
        id: p.id,
        owner: 'monster',
        ownerId: p.monsterId,
        kind: p.skill.id,
        element: p.skill.element,
        x: round2(p.x),
        y: round2(p.y),
        z: round2(p.z),
      });
    }
    return out;
  }

  /** Encodes one frame: `players` is everyone in the world, `viewers` those with a live connection. */
  broadcast<V extends { readonly view: ViewState }>(
    players: ReadonlyMap<string, PlayerEntry>,
    viewers: ReadonlyMap<string, V>,
    send: (viewer: V, payload: string) => void,
  ): void {
    if (viewers.size === 0) return;

    const snapSeq = ++this.snapshotSeq;
    const nextPrevPlayers = new Map<string, PlayerSnapshot>();
    const nextPrevMonsters = new Map<string, MonsterSnapshot>();
    const nextPrevProjectiles = new Map<string, ProjectileSnapshot>();

    // Build per-entity snapshots and pre-serialize shared position-only deltas ONCE per frame (O(N)).
    this.playerGrid.clear();
    for (const [pid, entry] of players) {
      const snap = this.serializePlayer(entry.sim, entry.name);
      nextPrevPlayers.set(pid, snap);
      const prev = this.prevFramePlayers.get(pid);
      const posDeltaJson = prev
        ? buildPosDeltaJson(pid, snap.x, snap.y, snap.z, snap.yaw, prev.x, prev.y, prev.z, prev.yaw)
        : null;
      this.playerGrid.insert({
        id: pid,
        bucket: entityBucket(pid),
        snap,
        x: snap.x,
        z: snap.z,
        fullJson: null,
        posDeltaJson,
      });
    }

    this.monsterGrid.clear();
    for (const m of this.world.monsters.monsters) {
      const snap = this.serializeMonster(m);
      nextPrevMonsters.set(m.id, snap);
      const prev = this.prevFrameMonsters.get(m.id);
      const posDeltaJson = prev
        ? buildPosDeltaJson(m.id, snap.x, snap.y, snap.z, snap.yaw, prev.x, prev.y, prev.z, prev.yaw)
        : null;
      this.monsterGrid.insert({
        id: m.id,
        bucket: entityBucket(m.id),
        snap,
        x: snap.x,
        z: snap.z,
        fullJson: null,
        posDeltaJson,
      });
    }

    this.projectileGrid.clear();
    for (const proj of this.collectProjectiles()) {
      nextPrevProjectiles.set(proj.id, proj);
      const prev = this.prevFrameProjectiles.get(proj.id);
      const posDeltaJson = prev
        ? buildPosDeltaJson(proj.id, proj.x, proj.y, proj.z, null, prev.x, prev.y, prev.z, null)
        : null;
      this.projectileGrid.insert({
        id: proj.id,
        bucket: entityBucket(proj.id),
        snap: proj,
        x: proj.x,
        z: proj.z,
        fullJson: null,
        posDeltaJson,
      });
    }

    this.prevFramePlayers = nextPrevPlayers;
    this.prevFrameMonsters = nextPrevMonsters;
    this.prevFrameProjectiles = nextPrevProjectiles;

    const radius = this.config.interestRadius;
    const nearR2 = this.config.snapshotNearRadius * this.config.snapshotNearRadius;
    const midR2 = this.config.snapshotMidRadius * this.config.snapshotMidRadius;
    const serverTime = round3(this.world.now);
    const framePrefix = `{"v":${PROTOCOL_VERSION},"type":"snapshot","tick":${this.world.tick},"serverTime":${serverTime},`;

    const isTierDue = (d2: number, bucket: number): boolean => {
      if (d2 <= nearR2) return true;
      if (d2 <= midR2) return ((snapSeq + bucket) & 1) === 0;
      return ((snapSeq + bucket) & 3) === 0;
    };

    for (const [pid, viewer] of viewers) {
      const entry = players.get(pid);
      if (!entry) continue;
      const self = entry.sim;
      const session = viewer.view;
      const sx = self.x;
      const sz = self.z;

      const nearbyPlayers = this.playerGrid.queryRadius(sx, sz, radius);
      const nearbyMonsters = this.monsterGrid.queryRadius(sx, sz, radius);
      const nearbyProjectiles = this.projectileGrid.queryRadius(sx, sz, radius);

      // Update knownPlayerIds for `playerLeft` event scoping
      session.knownPlayerIds.clear();
      session.knownPlayerIds.add(pid);

      // --- 1. Self state (full on first snapshot, exact delta thereafter) ---
      const curSelfState = self.exportState();
      let selfPart = '';
      if (!session.lastSelfState) {
        selfPart = `,"selfState":${JSON.stringify(curSelfState)}`;
        if (!session.sentSelfName) {
          selfPart += `,"selfName":${JSON.stringify(entry.name)}`;
          session.sentSelfName = true;
        }
      } else {
        const selfDelta = diffSelfState(session.lastSelfState, curSelfState);
        if (selfDelta) {
          selfPart = `,"selfStateDelta":${JSON.stringify(selfDelta)}`;
        }
      }
      session.lastSelfState = curSelfState;

      // --- 2. Remote players (static fields on enter/change, delta-only, distance-tiered) ---
      const playerJsonParts: string[] = [];
      const visitedPlayers = new Set<string>();
      for (let i = 0; i < nearbyPlayers.length; i++) {
        const fp = nearbyPlayers[i];
        if (fp.id === pid) continue; // self comes from selfState + selfName
        session.knownPlayerIds.add(fp.id);
        visitedPlayers.add(fp.id);
        const s = fp.snap;
        const prev = session.seenPlayers.get(fp.id);
        if (!prev) {
          if (fp.fullJson === null) fp.fullJson = JSON.stringify(s);
          playerJsonParts.push(fp.fullJson);
          session.seenPlayers.set(fp.id, {
            name: s.name,
            x: s.x,
            y: s.y,
            z: s.z,
            yaw: s.yaw,
            hp: s.hp,
            maxHp: s.maxHp,
            level: s.level,
            alive: s.alive,
            action: s.action,
            attackIdx: s.attackIdx,
            castingSlot: s.castingSlot,
            castProgress: s.castProgress,
            lastSnapSeq: snapSeq,
          });
          continue;
        }

        const stateChanged =
          s.hp !== prev.hp ||
          s.maxHp !== prev.maxHp ||
          s.alive !== prev.alive ||
          s.action !== prev.action ||
          s.attackIdx !== prev.attackIdx ||
          s.castingSlot !== prev.castingSlot ||
          s.castProgress !== prev.castProgress ||
          s.level !== prev.level ||
          s.name !== prev.name;
        const posChanged = s.x !== prev.x || s.y !== prev.y || s.z !== prev.z || s.yaw !== prev.yaw;
        if (!stateChanged && !posChanged) continue;

        const dx = s.x - sx;
        const dz = s.z - sz;
        const d2 = dx * dx + dz * dz;
        if (!stateChanged && !isTierDue(d2, fp.bucket)) continue;

        if (!stateChanged && prev.lastSnapSeq === snapSeq - 1 && fp.posDeltaJson !== null) {
          playerJsonParts.push(fp.posDeltaJson);
        } else {
          let parts = '';
          if (s.name !== prev.name) parts += `,"name":${JSON.stringify(s.name)}`;
          if (s.x !== prev.x) parts += `,"x":${s.x}`;
          if (s.y !== prev.y) parts += `,"y":${s.y}`;
          if (s.z !== prev.z) parts += `,"z":${s.z}`;
          if (s.yaw !== prev.yaw) parts += `,"yaw":${s.yaw}`;
          if (s.hp !== prev.hp) parts += `,"hp":${s.hp}`;
          if (s.maxHp !== prev.maxHp) parts += `,"maxHp":${s.maxHp}`;
          if (s.level !== prev.level) parts += `,"level":${s.level}`;
          if (s.alive !== prev.alive) parts += `,"alive":${s.alive}`;
          if (s.action !== prev.action) parts += `,"action":${JSON.stringify(s.action)}`;
          if (s.attackIdx !== prev.attackIdx) parts += `,"attackIdx":${s.attackIdx}`;
          if (s.castingSlot !== prev.castingSlot) parts += `,"castingSlot":${s.castingSlot}`;
          if (s.castProgress !== prev.castProgress) parts += `,"castProgress":${s.castProgress}`;
          if (parts.length > 0) playerJsonParts.push(`{"id":${JSON.stringify(fp.id)}${parts}}`);
        }

        prev.name = s.name;
        prev.x = s.x;
        prev.y = s.y;
        prev.z = s.z;
        prev.yaw = s.yaw;
        prev.hp = s.hp;
        prev.maxHp = s.maxHp;
        prev.level = s.level;
        prev.alive = s.alive;
        prev.action = s.action;
        prev.attackIdx = s.attackIdx;
        prev.castingSlot = s.castingSlot;
        prev.castProgress = s.castProgress;
        prev.lastSnapSeq = snapSeq;
      }

      const removedPlayers: string[] = [];
      for (const seenId of session.seenPlayers.keys()) {
        if (!visitedPlayers.has(seenId)) {
          session.seenPlayers.delete(seenId);
          removedPlayers.push(seenId);
        }
      }

      // --- 3. Monsters (static defId/level/maxHp/split/summoned on enter, delta-only, distance-tiered) ---
      const monsterJsonParts: string[] = [];
      const visitedMonsters = new Set<string>();
      for (let i = 0; i < nearbyMonsters.length; i++) {
        const fm = nearbyMonsters[i];
        visitedMonsters.add(fm.id);
        const s = fm.snap;
        const prev = session.seenMonsters.get(fm.id);
        if (!prev) {
          if (fm.fullJson === null) fm.fullJson = JSON.stringify(s);
          monsterJsonParts.push(fm.fullJson);
          session.seenMonsters.set(fm.id, {
            x: s.x,
            y: s.y,
            z: s.z,
            yaw: s.yaw,
            hp: s.hp,
            maxHp: s.maxHp,
            level: s.level,
            alive: s.alive,
            aiState: s.aiState,
            aggro: s.aggro,
            lastSnapSeq: snapSeq,
          });
          continue;
        }

        const stateChanged =
          s.hp !== prev.hp ||
          s.maxHp !== prev.maxHp ||
          s.alive !== prev.alive ||
          s.aiState !== prev.aiState ||
          s.aggro !== prev.aggro ||
          s.level !== prev.level;
        const posChanged = s.x !== prev.x || s.y !== prev.y || s.z !== prev.z || s.yaw !== prev.yaw;
        if (!stateChanged && !posChanged) continue;

        const dx = s.x - sx;
        const dz = s.z - sz;
        const d2 = dx * dx + dz * dz;
        if (!stateChanged && !isTierDue(d2, fm.bucket)) continue;

        if (!stateChanged && prev.lastSnapSeq === snapSeq - 1 && fm.posDeltaJson !== null) {
          monsterJsonParts.push(fm.posDeltaJson);
        } else {
          let parts = '';
          if (s.x !== prev.x) parts += `,"x":${s.x}`;
          if (s.y !== prev.y) parts += `,"y":${s.y}`;
          if (s.z !== prev.z) parts += `,"z":${s.z}`;
          if (s.yaw !== prev.yaw) parts += `,"yaw":${s.yaw}`;
          if (s.hp !== prev.hp) parts += `,"hp":${s.hp}`;
          if (s.maxHp !== prev.maxHp) parts += `,"maxHp":${s.maxHp}`;
          if (s.level !== prev.level) parts += `,"level":${s.level}`;
          if (s.alive !== prev.alive) parts += `,"alive":${s.alive}`;
          if (s.aiState !== prev.aiState) parts += `,"aiState":${JSON.stringify(s.aiState)}`;
          if (s.aggro !== prev.aggro) parts += `,"aggro":${s.aggro}`;
          if (parts.length > 0) monsterJsonParts.push(`{"id":${JSON.stringify(fm.id)}${parts}}`);
        }

        prev.x = s.x;
        prev.y = s.y;
        prev.z = s.z;
        prev.yaw = s.yaw;
        prev.hp = s.hp;
        prev.maxHp = s.maxHp;
        prev.level = s.level;
        prev.alive = s.alive;
        prev.aiState = s.aiState;
        prev.aggro = s.aggro;
        prev.lastSnapSeq = snapSeq;
      }

      const removedMonsters: string[] = [];
      for (const seenId of session.seenMonsters.keys()) {
        if (!visitedMonsters.has(seenId)) {
          session.seenMonsters.delete(seenId);
          removedMonsters.push(seenId);
        }
      }

      // --- 4. Projectiles (static owner/ownerId/kind/element on enter, {id,x,y,z} delta, distance-tiered) ---
      const projJsonParts: string[] = [];
      const visitedProjs = new Set<string>();
      for (let i = 0; i < nearbyProjectiles.length; i++) {
        const fpr = nearbyProjectiles[i];
        visitedProjs.add(fpr.id);
        const s = fpr.snap;
        const prev = session.seenProjectiles.get(fpr.id);
        if (!prev) {
          if (fpr.fullJson === null) fpr.fullJson = JSON.stringify(s);
          projJsonParts.push(fpr.fullJson);
          session.seenProjectiles.set(fpr.id, { x: s.x, y: s.y, z: s.z, lastSnapSeq: snapSeq });
          continue;
        }

        const posChanged = s.x !== prev.x || s.y !== prev.y || s.z !== prev.z;
        if (!posChanged) continue;

        const dx = s.x - sx;
        const dz = s.z - sz;
        const d2 = dx * dx + dz * dz;
        if (!isTierDue(d2, fpr.bucket)) continue;

        if (prev.lastSnapSeq === snapSeq - 1 && fpr.posDeltaJson !== null) {
          projJsonParts.push(fpr.posDeltaJson);
        } else {
          const delta = buildPosDeltaJson(fpr.id, s.x, s.y, s.z, null, prev.x, prev.y, prev.z, null);
          if (delta) projJsonParts.push(delta);
        }

        prev.x = s.x;
        prev.y = s.y;
        prev.z = s.z;
        prev.lastSnapSeq = snapSeq;
      }

      const removedProjectiles: string[] = [];
      for (const seenId of session.seenProjectiles.keys()) {
        if (!visitedProjs.has(seenId)) {
          session.seenProjectiles.delete(seenId);
          removedProjectiles.push(seenId);
        }
      }

      // --- 5. Assemble minimal v3 JSON frame ---
      const inputTickLog: InputTickEntry[] = session.pendingInputTickLog.splice(0, session.pendingInputTickLog.length);
      let payload =
        `${framePrefix}"lastInputSeq":${session.lastInputSeq},"lastInputTicks":${session.lastInputTicks}` +
        (inputTickLog.length > 0 ? `,"inputTickLog":${JSON.stringify(inputTickLog)}` : '') +
        `,"selfId":${JSON.stringify(pid)}${selfPart}`;
      if (playerJsonParts.length > 0) payload += `,"players":[${playerJsonParts.join(',')}]`;
      if (monsterJsonParts.length > 0) payload += `,"monsters":[${monsterJsonParts.join(',')}]`;
      if (projJsonParts.length > 0) payload += `,"projectiles":[${projJsonParts.join(',')}]`;
      if (removedPlayers.length > 0) payload += `,"removedPlayers":${JSON.stringify(removedPlayers)}`;
      if (removedMonsters.length > 0) payload += `,"removedMonsters":${JSON.stringify(removedMonsters)}`;
      if (removedProjectiles.length > 0) payload += `,"removedProjectiles":${JSON.stringify(removedProjectiles)}`;
      payload += '}';

      send(viewer, payload);
    }
  }
}
