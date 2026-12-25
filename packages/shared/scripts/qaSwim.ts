/**
 * Swimming in the real world (`npm run qa:swim`): in and out of the water, breath, currents, the air dome of the Sea
 * Palace, bridges and banks, sea monsters at depth, and a client that can replay it all.
 */
import assert from 'node:assert/strict';
import { ColliderGrid } from '../src/collision.ts';
import { DEFAULT_SEED } from '../src/constants.ts';
import { MONSTERS } from '../src/gameData.ts';
import { MonsterSim } from '../src/monsterSim.ts';
import { PlayerSim, type InputFrame, type PlayerSimEnv, type SimEvent } from '../src/playerSim.ts';
import { SeededRNG } from '../src/rng.ts';
import { SWIM, waterOver } from '../src/swim.ts';
import { getTerrainHeight, getWalkableSurfaceHeight } from '../src/terrainMath.ts';
import { STRUCTURE_SITES } from '../src/structurePlans.ts';
import { toWorld } from '../src/structures.ts';
import { AIR_DOME, BREATH_PEARLS, BUBBLE_VENTS, inAirDome, OCEAN_CURRENTS, SEA_PALACE } from '../src/undersea.ts';
import { buildWorldColliders } from '../src/worldQueries.ts';
import { WORLD_BRIDGES } from '../src/worldSites.ts';
import { getTerrainWaterDepth, getWaterSurfaceHeight } from '../src/worldWater.ts';
import { loadBakedTerrainNode } from './terrainNodeLoader.ts';

const seed = DEFAULT_SEED;
const DT = 1 / 30;
loadBakedTerrainNode();
const env: PlayerSimEnv = { colliders: new ColliderGrid(buildWorldColliders(seed)), targets: [] };
const IDLE: InputFrame = { moveX: 0, moveZ: 0, sprint: false, jump: false, camYaw: 0, camPitch: 0.28 };
const swimmer = (x: number, z: number, y?: number): PlayerSim => {
  const p = new PlayerSim({ id: 'p1', seed });
  p.spawnAt(x, z, 0);
  if (y !== undefined) p.y = y;
  return p;
};
/** Camera yaw that makes W go from here to there. */
const towards = (p: { x: number; z: number }, x: number, z: number): number => Math.atan2(-(x - p.x), -(z - p.z));
const run = (p: PlayerSim, seconds: number, input: () => InputFrame, each?: (ev: SimEvent[], t: number) => boolean | void): number => {
  for (let t = 0; t < seconds; t += DT) {
    const events = p.step(input(), DT, env);
    if (each?.(events, t)) return t;
  }
  return Infinity;
};

let failures = 0;
const test = (name: string, fn: () => void): void => {
  try {
    fn();
    console.log(`PASS  ${name}`);
  } catch (e) {
    failures++;
    console.log(`FAIL  ${name}\n      ${(e as Error).message.split('\n')[0]}`);
  }
};

const SHORE = { x: -12450, z: -650 };
const SEA = { x: -15400, z: 300 };

test('Đi bộ từ bãi biển ra khơi thì bơi, quay lại thì đứng dậy', () => {
  const p = swimmer(SHORE.x, SHORE.z);
  assert(!p.swimming && p.grounded);
  const out = towards(p, -14976, -55);
  let last = p.y;
  assert(run(p, 400, () => ({ ...IDLE, moveZ: -1, sprint: true, camYaw: out }), () => {
    assert(Math.abs(p.y - last) < 0.7, `giật ${(p.y - last).toFixed(2)} m`);
    last = p.y;
    return p.swimming;
  }) < 400, 'không bao giờ bơi');
  run(p, 12, () => ({ ...IDLE, moveZ: -1, camYaw: out }));
  assert(p.swimming && p.currentAction === 'swim');
  assert(run(p, 60, () => ({ ...IDLE, moveZ: -1, camYaw: towards(p, SHORE.x, SHORE.z) }), () => !p.swimming && p.grounded) < 60, 'không lên được bờ');
});

test('Thả lỏng thì nổi, đầu nhô khỏi mặt nước', () => {
  const p = swimmer(SEA.x, SEA.z, -4);
  run(p, 20, () => IDLE);
  const line = getWaterSurfaceHeight(p.x, p.z) - SWIM.float;
  assert(Math.abs(p.y - line) < 0.05, `chân ở ${p.y.toFixed(2)}, cần ${line.toFixed(2)}`);
  assert(waterOver(p.x, p.y, p.z) < SWIM.mouth && p.breath === SWIM.breath);
  // looking slightly down while swimming at the surface does not dive
  run(p, 5, () => ({ ...IDLE, moveZ: -1, camPitch: 0.45 }));
  assert(Math.abs(p.y - line) < 0.1);
});

test('Lặn theo hướng nhìn, C để xuống, Space để lên', () => {
  const p = swimmer(SEA.x, SEA.z);
  run(p, 5, () => ({ ...IDLE, moveZ: -1, camPitch: 1.2 }));
  assert(p.y < -8, `mới sâu ${p.y.toFixed(1)}`);
  const a = p.y;
  run(p, 3, () => ({ ...IDLE, dive: true }));
  assert(p.y < a - 7);
  const b = p.y;
  run(p, 3, () => ({ ...IDLE, jump: true }));
  assert(p.y > b + 7);
});

test('Hết hơi thì mất máu, ngoi lên thì hồi', () => {
  const p = swimmer(SEA.x, SEA.z, -20);
  const down = (): InputFrame => ({ ...IDLE, dive: true });
  let lost = 0;
  run(p, SWIM.breath - 1, down, (ev) => void (lost += ev.filter((e) => e.type === 'playerDot').length));
  assert.equal(lost, 0);
  run(p, 5, down, (ev) => void (lost += ev.filter((e) => e.type === 'playerDot').length));
  assert(lost >= 3 && p.vitals.hp < p.vitals.maxHp * 0.8, `${lost} lần, còn ${p.vitals.hp}`);
  assert(run(p, 25, down, () => !p.alive) < 25, 'không chết đuối');
  const q = swimmer(SEA.x, SEA.z, -10);
  run(q, 30, down);
  assert(q.breath < 32);
  run(q, 30, () => ({ ...IDLE, jump: true }));
  assert.equal(q.breath, SWIM.breath);
});

test('Không xuyên đáy biển hay vách đá, đi đâu cũng vậy', () => {
  const gen = new SeededRNG(5);
  const r = (): number => gen.next();
  for (let k = 0; k < 24; k++) {
    const p = swimmer(-15000 - r() * 1300, -900 + r() * 1500);
    p.effects.gillsLeft = 1e4;
    let input = IDLE;
    let stuck = 0;
    run(p, 60, () => {
      if (r() < 0.02) input = { ...IDLE, moveZ: r() < 0.85 ? -1 : 1, moveX: r() < 0.3 ? 1 : 0, camYaw: r() * 6.28, camPitch: r() * 2.6 - 1.2, sprint: r() < 0.5, dive: r() < 0.5 };
      return input;
    }, (ev) => {
      if (ev.some((e) => e.type === 'playerDodged')) stuck++;
      assert(p.y >= getTerrainHeight(p.x, p.z, seed) - 0.02, `dưới đáy ${(getTerrainHeight(p.x, p.z, seed) - p.y).toFixed(2)} m tại ${p.x.toFixed(0)}, ${p.z.toFixed(0)}`);
      assert(p.y <= getWaterSurfaceHeight(p.x, p.z) - SWIM.float + 0.05 || !p.swimming);
    });
  }
});

test('Hải lưu đưa tới cung điện và trở lại', () => {
  const [down, up] = OCEAN_CURRENTS;
  for (const c of [down, up]) {
    const a = c.points[0];
    const b = c.points[c.points.length - 1];
    for (const q of c.points) assert(q.y > getTerrainHeight(q.x, q.z, seed) + 4, `${c.id} chạm đáy ở ${q.x}`);
    const p = swimmer(a.x, a.z, a.y - 1);
    const t = run(p, 120, () => IDLE, () => Math.hypot(p.x - b.x, p.y - b.y, p.z - b.z) < 14);
    assert(t < 90, `${c.id}: sau 120 giây còn cách ${Math.hypot(p.x - b.x, p.z - b.z).toFixed(0)} m`);
    assert(p.breath > 0, `${c.id}: hết hơi giữa đường`);
  }
});

test('Vòm khí: vào thì đi bộ và thở, ra thì bơi, không nhấp nháy ở mép', () => {
  const p = swimmer(SEA_PALACE.x + AIR_DOME.r + 8, SEA_PALACE.z, SEA_PALACE.seabed + 2);
  p.breath = 5;
  p.vitals.hp = p.vitals.maxHp;
  let flips = 0;
  let was = p.swimming;
  const watch = (): void => { if (p.swimming !== was) { flips++; was = p.swimming; } };
  const west = towards(p, SEA_PALACE.x, SEA_PALACE.z);
  run(p, 6, () => ({ ...IDLE, moveZ: -1, camYaw: west }), watch);
  assert(!p.swimming && p.grounded && inAirDome(p.x, p.y, p.z), `ở ${(p.x - SEA_PALACE.x).toFixed(1)} m, bơi ${p.swimming}`);
  assert.equal(p.breath, SWIM.breath);
  assert.equal(flips, 1);
  run(p, 8, () => ({ ...IDLE, moveZ: 1, camYaw: west }), watch);
  assert(p.swimming, 'ra khỏi vòm mà không bơi');
  assert.equal(flips, 2);
});

test('Ngọc Hơi Thở và mạch bọt khí', () => {
  for (const g of BREATH_PEARLS) {
    const p = swimmer(g.x + 3, g.z, g.y - 1);
    run(p, 0.5, () => IDLE);
    if (inAirDome(p.x, p.y, p.z)) continue;
    assert(p.effects.gillsLeft > 1000, `ngọc ở ${g.x} không có tác dụng`);
    run(p, SWIM.breath + 10, () => ({ ...IDLE, dive: true }));
    assert(p.vitals.hp === p.vitals.maxHp && p.breath === SWIM.breath);
  }
  for (const v of BUBBLE_VENTS) {
    assert(Math.abs(getTerrainHeight(v.x, v.z, seed) - v.y) < 3, `mạch bọt ở ${v.x.toFixed(0)}, ${v.z.toFixed(0)}: đáy ${getTerrainHeight(v.x, v.z, seed).toFixed(1)}, ghi ${v.y.toFixed(1)}`);
    const p = swimmer(v.x, v.z, v.y + 6);
    p.breath = 2;
    run(p, 1, () => IDLE);
    assert(p.breath > 10);
  }
});

test('Cung điện: đi bộ từ cổng tới ngai, lên được hai tầng thềm, mọi thứ nằm trong vòm', () => {
  const site = STRUCTURE_SITES.find((s) => s.site.id === 'site_sea_palace')!;
  const pose = { x: site.site.x, y: 0, z: site.site.z, ry: site.ry };
  assert(Math.abs(site.site.x - SEA_PALACE.x) < 0.01 && Math.abs(getTerrainHeight(site.site.x, site.site.z, seed) - SEA_PALACE.seabed) < 0.3);
  const start = toWorld(pose, 0, 74);
  const p = swimmer(start.x, start.z, SEA_PALACE.seabed + 0.5);
  for (const [lx, lz] of [[0, 62], [10, 46], [0, 30], [0, 14], [0, -2], [3, -19]]) {
    const at = toWorld(pose, lx, lz);
    assert(run(p, 20, () => ({ ...IDLE, moveZ: -1, camYaw: towards(p, at.x, at.z) }), () => Math.hypot(p.x - at.x, p.z - at.z) < 1.2) < 20, `kẹt trước (${lx}, ${lz}), còn ${Math.hypot(p.x - at.x, p.z - at.z).toFixed(1)} m, cao ${(p.y - SEA_PALACE.seabed).toFixed(1)}`);
  }
  assert(!p.swimming && p.y - SEA_PALACE.seabed > 7, `đứng ở ${(p.y - SEA_PALACE.seabed).toFixed(1)} m`);
  for (const m of site.plan.modules) {
    // the lamps on the open seabed show the way in
    if ((m.k !== 'tower' && m.k !== 'prop' && m.k !== 'hall') || m.ground) continue;
    const h = (m.y ?? 0) + m.h + (m.k === 'tower' ? m.r * 1.9 : 0);
    const at = toWorld(pose, m.x, m.z);
    assert(inAirDome(at.x, SEA_PALACE.seabed + h, at.z), `${m.k} ở ${m.x.toFixed(0)}, ${m.z.toFixed(0)} cao ${h.toFixed(0)} m chọc thủng vòm`);
  }
});

test('Bơi qua sông, qua gầm cầu và leo lên bờ kia', () => {
  const b = WORLD_BRIDGES[0];
  // along the stream, under the deck
  const wet = [-1, 1].map((s) => {
    for (let d = 14; d < 60; d += 2) for (let o = -12; o <= 12; o += 2) if (getTerrainWaterDepth(b.x + s * d, b.z + o, seed) > 1.6) return { x: b.x + s * d, z: b.z + o };
    return null;
  });
  if (wet[0] && wet[1]) {
    const p = swimmer(wet[0].x, wet[0].z);
    assert(p.swimming);
    run(p, 40, () => ({ ...IDLE, moveZ: -1, camYaw: towards(p, wet[1]!.x, wet[1]!.z) }), () => p.x > b.x + 8);
    assert(p.x > b.x + 8, `kẹt dưới cầu ở ${(p.x - b.x).toFixed(1)} m`);
  }
  // straight over to the other bank
  const p = swimmer(wet[0]?.x ?? b.x + 30, wet[0]?.z ?? b.z);
  assert(run(p, 60, () => ({ ...IDLE, moveZ: -1, camYaw: towards(p, p.x, p.z - 80) }), () => !p.swimming && p.grounded) < 60, 'không lên được bờ bắc');
});

test('Tới nơi giữa biển thì nổi trên mặt nước, không rơi xuống đáy', () => {
  const p = swimmer(SEA_PALACE.x + 300, SEA_PALACE.z);
  assert(p.swimming && p.y > -3);
});

test('Thủy quái lặn theo người bơi; người lặn sâu không bị con trên mặt nước đánh', () => {
  const def = [...MONSTERS.values()].find((m) => m.category === 'Thủy quái' && m.behavior === 'Hung hăng' && m.tier <= 4) ?? [...MONSTERS.values()].find((m) => m.category === 'Thủy quái')!;
  const sim = new MonsterSim(seed, null, { spawnConfig: { maxAlivePerPlayer: 0, maxAliveGlobal: 0 } });
  const { monster } = sim.spawnQaMonster(def.id, SEA_PALACE.x + 300, SEA_PALACE.z + 200);
  const deep = { id: 'p1', x: monster!.x + 6, y: -80, z: monster!.z, radius: 0.35, alive: true, defense: 0, invulnerable: true };
  for (let t = 0; t < 6; t += DT) sim.step(DT, t, [deep], false);
  assert(!monster!.aggro && monster!.y > -8, `${def.nameVi} phát hiện từ 80 m`);
  sim.applyHit(monster!, 1, 'flinch', 0, 0, 0, 0, 'p1');
  for (let t = 0; t < 60 && Math.abs(monster!.y - deep.y) > 3; t += DT) sim.step(DT, t, [deep], false);
  assert(Math.abs(monster!.y - deep.y) <= 3, `${def.nameVi} dừng ở ${monster!.y.toFixed(1)}`);
});

test('Client phát lại từ trạng thái của server cho đúng cùng kết quả', () => {
  const p = swimmer(OCEAN_CURRENTS[0].points[2].x, OCEAN_CURRENTS[0].points[2].z, -10);
  const script = (t: number): InputFrame => ({ ...IDLE, moveZ: -1, camYaw: t, camPitch: Math.sin(t) * 0.9, dive: t % 3 < 1, sprint: t % 5 < 2, dodgePressed: Math.abs(t - 4) < DT / 2 });
  for (let t = 0; t < 5; t += DT) p.step(script(t), DT, env);
  const q = new PlayerSim({ id: 'p1', seed });
  q.restoreState(p.exportState());
  for (let t = 5; t < 15; t += DT) {
    p.step(script(t), DT, env);
    q.step(script(t), DT, env);
  }
  assert.equal(q.stateHash(), p.stateHash());
  assert(getWalkableSurfaceHeight(p.x, p.z, seed) <= p.y + 0.02);
});

console.log(failures ? `${failures} bài hỏng` : 'Tất cả đạt');
process.exit(failures ? 1 : 0);
