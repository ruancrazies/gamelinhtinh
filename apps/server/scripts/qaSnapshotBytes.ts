/**
 * Measures exact UTF-8 byte breakdown of server snapshots by top-level section,
 * per-field cost, tick-to-tick change rate, and distance tier (`apps/server/scripts/qaSnapshotBytes.ts`).
 *
 * Drives a real `GameServer` + active bot inputs for `50bot_clustered` and `50bot_spread`
 * and writes a JSON breakdown to `docs/baseline/snapshot_byte_breakdown.json`.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { generateCityLayout } from '@shared/cityGenerator';
import { buildCollisionData, ColliderGrid } from '@shared/collision';
import { buildWorldColliders } from '@shared/worldQueries';
import { DEFAULT_SEED } from '@shared/constants';
import { spawnTable } from '@shared/gameData';
import type { MonsterSnapshot, PlayerSnapshot, SnapshotMessage } from '@shared/protocol';
import { getHubMask, getRegionAt } from '@shared/worldTerrain';
import { isInTown } from '@shared/worldTowns';
import { getWalkableWaterDepth } from '@shared/worldWater';
import { BotClient, buildBotHunterInput } from '../src/botClient.ts';
import { GameServer } from '../src/gameServer.ts';
import { loadServerLandmarks, loadServerTerrain } from '../src/worldLoader.ts';

loadServerTerrain();
const landmarkColliders = loadServerLandmarks();
const layout = generateCityLayout(DEFAULT_SEED);
const collision = buildCollisionData(layout, DEFAULT_SEED);
const grid = new ColliderGrid([...collision.colliders, ...landmarkColliders, ...buildWorldColliders(DEFAULT_SEED)]);

function isValidPoint(x: number, z: number): boolean {
  if (getHubMask(x, z) > 0.05 || isInTown(x, z, 8)) return false;
  const r = getRegionAt(x, z, DEFAULT_SEED);
  if (!r || spawnTable(r, false).length === 0) return false;
  return getWalkableWaterDepth(x, z, DEFAULT_SEED) <= 0.05;
}

function findClustered(): { x: number; z: number; yaw: number } {
  for (let r = 0; r <= 600; r += 30) {
    for (let a = 0; a < 12; a++) {
      const x = 650 + Math.sin((a / 12) * Math.PI * 2) * r;
      const z = 650 + Math.cos((a / 12) * Math.PI * 2) * r;
      if (isValidPoint(x, z)) return { x, z, yaw: Math.PI };
    }
  }
  return { x: 650, z: 650, yaw: Math.PI };
}

function findSpread(count: number): Array<{ x: number; z: number; yaw: number }> {
  const pts: Array<{ x: number; z: number; yaw: number }> = [];
  const step = 480;
  for (let ring = 2; ring <= 35 && pts.length < count; ring++) {
    for (let i = -ring; i <= ring && pts.length < count; i++) {
      for (const [x, z] of [
        [i * step, -ring * step],
        [i * step, ring * step],
        [-ring * step, i * step],
        [ring * step, i * step],
      ]) {
        if (pts.length >= count) break;
        if (!isValidPoint(x, z)) continue;
        if (pts.every((p) => Math.hypot(p.x - x, p.z - z) >= 450)) {
          pts.push({ x, z, yaw: Math.PI });
        }
      }
    }
  }
  return pts;
}

function fieldBytes(key: string, val: unknown): number {
  return Buffer.byteLength(`"${key}":${JSON.stringify(val)},`, 'utf8');
}

function accumulateFields(obj: Record<string, unknown>, prev: Record<string, unknown> | undefined, stats: Map<string, { bytes: number; count: number; changed: number }>): void {
  for (const [k, v] of Object.entries(obj)) {
    const b = fieldBytes(k, v);
    let s = stats.get(k);
    if (!s) {
      s = { bytes: 0, count: 0, changed: 0 };
      stats.set(k, s);
    }
    s.bytes += b;
    s.count += 1;
    if (!prev || JSON.stringify(prev[k]) !== JSON.stringify(v)) {
      s.changed += 1;
    }
  }
}

async function analyzeScenario(mode: 'clustered' | 'spread', botCount: number) {
  const server = new GameServer(grid, {
    host: '127.0.0.1',
    port: 0,
    tickHz: 30,
    snapshotHz: 15,
    maxPlayers: Math.max(32, botCount),
    defaultSpawn: findClustered(),
    spawnPoints: mode === 'spread' ? findSpread(botCount) : undefined,
    defaultPlayerLevel: 35,
  });
  const addr = await server.start();
  const url = `ws://${addr.host}:${addr.port}`;
  const bots: BotClient[] = [];
  const captured: SnapshotMessage[] = [];

  try {
    for (let i = 0; i < botCount; i++) {
      const bot = new BotClient({ url, name: `load_bot_${i + 1}` });
      await bot.connect();
      await bot.join();
      bots.push(bot);
    }

    // Warmup 5s so monsters spawn & combat engages, then capture 45 snapshots (~3s) from bot 0
    const observer = bots[0];
    let capturing = false;
    observer.onSnapshot = (snap) => {
      if (capturing && captured.length < 45) captured.push(snap);
    };

    const totalTicks = 260;
    const periodMs = 1000 / 30;
    let t = 0;
    let accumMs = 0;
    let prevMs = performance.now();
    while (t < totalTicks && captured.length < 45) {
      const now = performance.now();
      accumMs += Math.min(now - prevMs, periodMs * 4);
      prevMs = now;
      while (accumMs >= periodMs && t < totalTicks) {
        accumMs -= periodMs;
        if (t === 150) capturing = true;
        for (let i = 0; i < bots.length; i++) {
          const b = bots[i];
          const self = b.selfSnapshot;
          const alive = (b.latestSnapshot?.monsters ?? []).filter((m) => m.alive);
          let nearest: MonsterSnapshot | null = null;
          if (self && alive.length > 0) {
            let bestD = Infinity;
            for (const m of alive) {
              const d = Math.hypot(m.x - self.x, m.z - self.z);
              if (d < bestD) {
                bestD = d;
                nearest = m;
              }
            }
          }
          b.sendInput(buildBotHunterInput(self, nearest, t, i * 0.7));
          // Prevent bot event accumulation
          b.events.length = 0;
        }
        t++;
      }
      await new Promise((r) => setTimeout(r, 8));
    }

    let totalBytes = 0;
    let selfStateBytes = 0;
    let playersBytes = 0;
    let monstersBytes = 0;
    let projectilesBytes = 0;
    let headerBytes = 0;
    let playerCountSum = 0;
    let monsterCountSum = 0;
    let projCountSum = 0;

    const playerFields = new Map<string, { bytes: number; count: number; changed: number }>();
    const monsterFields = new Map<string, { bytes: number; count: number; changed: number }>();
    const projFields = new Map<string, { bytes: number; count: number; changed: number }>();
    const selfStateFields = new Map<string, { bytes: number; count: number; changed: number }>();

    let prevPlayers = new Map<string, PlayerSnapshot>();
    let prevMonsters = new Map<string, MonsterSnapshot>();
    let prevSelfState: Record<string, unknown> | undefined;

    const distTiers = { pNear: 0, pMid: 0, pFar: 0, mNear: 0, mMid: 0, mFar: 0 };
    let monstersMoving = 0;
    let monstersTotal = 0;
    let playersMoving = 0;
    let playersTotal = 0;

    for (const snap of captured) {
      const fullJson = JSON.stringify(snap);
      const bTotal = Buffer.byteLength(fullJson, 'utf8');
      const bSelf = snap.selfState ? Buffer.byteLength(JSON.stringify(snap.selfState), 'utf8') : 0;
      const bPlayers = Buffer.byteLength(JSON.stringify(snap.players), 'utf8');
      const bMonsters = Buffer.byteLength(JSON.stringify(snap.monsters), 'utf8');
      const bProjs = Buffer.byteLength(JSON.stringify(snap.projectiles), 'utf8');
      totalBytes += bTotal;
      selfStateBytes += bSelf;
      playersBytes += bPlayers;
      monstersBytes += bMonsters;
      projectilesBytes += bProjs;
      headerBytes += Math.max(0, bTotal - bSelf - bPlayers - bMonsters - bProjs);

      playerCountSum += snap.players.length;
      monsterCountSum += snap.monsters.length;
      projCountSum += snap.projectiles.length;

      if (snap.selfState) {
        accumulateFields(snap.selfState as unknown as Record<string, unknown>, prevSelfState, selfStateFields);
        prevSelfState = snap.selfState as unknown as Record<string, unknown>;
      }

      const selfPos = snap.players.find((p) => p.id === snap.selfId);
      const curPlayers = new Map<string, PlayerSnapshot>();
      for (const p of snap.players) {
        curPlayers.set(p.id, p);
        const prev = prevPlayers.get(p.id);
        accumulateFields(p as unknown as Record<string, unknown>, prev as unknown as Record<string, unknown> | undefined, playerFields);
        if (prev) {
          playersTotal++;
          if (p.x !== prev.x || p.z !== prev.z || p.y !== prev.y) playersMoving++;
        }
        if (selfPos && p.id !== snap.selfId) {
          const d = Math.hypot(p.x - selfPos.x, p.z - selfPos.z);
          if (d <= 45) distTiers.pNear++;
          else if (d <= 100) distTiers.pMid++;
          else distTiers.pFar++;
        }
      }
      prevPlayers = curPlayers;

      const curMonsters = new Map<string, MonsterSnapshot>();
      for (const m of snap.monsters) {
        curMonsters.set(m.id, m);
        const prev = prevMonsters.get(m.id);
        accumulateFields(m as unknown as Record<string, unknown>, prev as unknown as Record<string, unknown> | undefined, monsterFields);
        if (prev) {
          monstersTotal++;
          if (m.x !== prev.x || m.z !== prev.z || m.y !== prev.y) monstersMoving++;
        }
        if (selfPos) {
          const d = Math.hypot(m.x - selfPos.x, m.z - selfPos.z);
          if (d <= 45) distTiers.mNear++;
          else if (d <= 100) distTiers.mMid++;
          else distTiers.mFar++;
        }
      }
      prevMonsters = curMonsters;

      for (const pr of snap.projectiles) {
        accumulateFields(pr as unknown as Record<string, unknown>, undefined, projFields);
      }
    }

    const n = Math.max(1, captured.length);
    const formatFields = (map: Map<string, { bytes: number; count: number; changed: number }>) =>
      [...map.entries()]
        .map(([field, s]) => ({
          field,
          bytesPerSnap: Math.round((s.bytes / n) * 10) / 10,
          bytesPerEntity: Math.round((s.bytes / Math.max(1, s.count)) * 10) / 10,
          pctOfSnap: Math.round((s.bytes / Math.max(1, totalBytes)) * 1000) / 10,
          changeRatePct: Math.round((s.changed / Math.max(1, s.count)) * 1000) / 10,
        }))
        .sort((a, b) => b.bytesPerSnap - a.bytesPerSnap);

    return {
      scenario: `${botCount}bot_${mode}`,
      samples: captured.length,
      avgTotalBytesPerSnap: Math.round(totalBytes / n),
      estBytesPerSecAt15Hz: Math.round((totalBytes / n) * 15),
      avgCounts: {
        players: Math.round((playerCountSum / n) * 10) / 10,
        monsters: Math.round((monsterCountSum / n) * 10) / 10,
        projectiles: Math.round((projCountSum / n) * 10) / 10,
      },
      sections: {
        players: { bytesPerSnap: Math.round(playersBytes / n), pct: Math.round((playersBytes / totalBytes) * 1000) / 10 },
        monsters: { bytesPerSnap: Math.round(monstersBytes / n), pct: Math.round((monstersBytes / totalBytes) * 1000) / 10 },
        selfState: { bytesPerSnap: Math.round(selfStateBytes / n), pct: Math.round((selfStateBytes / totalBytes) * 1000) / 10 },
        projectiles: { bytesPerSnap: Math.round(projectilesBytes / n), pct: Math.round((projectilesBytes / totalBytes) * 1000) / 10 },
        headerAndEnvelope: { bytesPerSnap: Math.round(headerBytes / n), pct: Math.round((headerBytes / totalBytes) * 1000) / 10 },
      },
      movementRate: {
        playersMovingPct: Math.round((playersMoving / Math.max(1, playersTotal)) * 1000) / 10,
        monstersMovingPct: Math.round((monstersMoving / Math.max(1, monstersTotal)) * 1000) / 10,
      },
      distTiers,
      playerFields: formatFields(playerFields),
      monsterFields: formatFields(monsterFields),
      selfStateFields: formatFields(selfStateFields).slice(0, 15),
      projectileFields: formatFields(projFields),
    };
  } finally {
    for (const b of bots) b.disconnect();
    await server.stop();
  }
}

async function main(): Promise<void> {
  const outPath = resolve('docs/baseline/snapshot_byte_breakdown.json');
  console.log('[SnapshotBytes] Measuring PROTOCOL_VERSION=2 snapshot byte composition...');
  const c50 = await analyzeScenario('clustered', 50);
  const s50 = await analyzeScenario('spread', 50);

  for (const r of [c50, s50]) {
    console.log(`\n=== ${r.scenario} (avg ${r.avgTotalBytesPerSnap} B/snap => ${(r.estBytesPerSecAt15Hz / 1024).toFixed(1)} KB/s @ 15 Hz) ===`);
    console.log('  Sections:', r.sections);
    console.log('  Counts:', r.avgCounts, '| Moving:', r.movementRate, '| DistTiers:', r.distTiers);
    console.log('  Top PlayerSnapshot fields:');
    for (const f of r.playerFields) {
      console.log(`    ${f.field.padEnd(14)} ${String(f.bytesPerSnap).padStart(7)} B/snap (${String(f.pctOfSnap).padStart(4)}%) | ${f.bytesPerEntity} B/ent | changed=${f.changeRatePct}%`);
    }
    console.log('  Top MonsterSnapshot fields:');
    for (const f of r.monsterFields) {
      console.log(`    ${f.field.padEnd(14)} ${String(f.bytesPerSnap).padStart(7)} B/snap (${String(f.pctOfSnap).padStart(4)}%) | ${f.bytesPerEntity} B/ent | changed=${f.changeRatePct}%`);
    }
  }

  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, JSON.stringify({ measuredAtIso: new Date().toISOString(), results: [c50, s50] }, null, 2), 'utf8');
  console.log(`\nSaved breakdown to ${outPath}`);
}

void main();
