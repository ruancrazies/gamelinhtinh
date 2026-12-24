/**
 * Lives through the Wild Maze with the real monster simulation:
 *  - every room gets the monsters its plan asks for, standing free of walls and props, none in the trading post;
 *  - a provoked monster finds its way to a player in every neighbouring room and never ends up in the rock;
 *  - walls hide players; the trading post is safe;
 *  - the dead come back after `respawnSeconds`, but not while somebody is in the room;
 *  - the boss closes its room, changes its fight at half HP, and leaves one share of the reward to everyone who took part;
 *  - two runs give the same result.
 *
 * Usage: tsx packages/shared/scripts/qaDungeon.ts
 */
import assert from 'node:assert/strict';
import { BOSS_ARENAS, GatedColliders, inArena } from '../src/bossArena.ts';
import { ColliderGrid } from '../src/collision.ts';
import { DEFAULT_SEED } from '../src/constants.ts';
import { MONSTER_SKILLS, MONSTERS, spawnTable } from '../src/gameData.ts';
import { MonsterSim, type MonsterPlayerTarget, type MonsterState } from '../src/monsterSim.ts';
import { CAVE_DENS, caveAt, caveSight, denCentre } from '../src/structurePlans.ts';
import { toWorld, type CaveRoom } from '../src/structures.ts';
import { getTerrainHeight, getWalkableSurfaceHeight } from '../src/terrainMath.ts';
import { isWorldSolid } from '../src/walkPhysics.ts';
import { buildWorldColliders } from '../src/worldQueries.ts';
import { loadBakedTerrainNode } from './terrainNodeLoader.ts';

const seed = DEFAULT_SEED;
const DT = 1 / 20;
loadBakedTerrainNode();
const grid = new ColliderGrid(buildWorldColliders(seed));

const site = CAVE_DENS[0].site;
const cave = site.plan.modules.find((m) => m.k === 'cave')!;
assert(cave.k === 'cave');
const pose = { x: site.site.x, y: 0, z: site.site.z, ry: site.ry };
const room = (id: string): CaveRoom => cave.rooms.find((r) => r.id === id)!;
const player = (lx: number, lz: number, id = 'p1'): MonsterPlayerTarget => {
  const { x, z } = toWorld(pose, lx, lz);
  return { id, x, y: getWalkableSurfaceHeight(x, z, seed), z, radius: 0.35, alive: true, defense: 0, height: 1.7, invulnerable: true };
};
/** Somebody standing near the middle of a room, clear of columns and props. */
const guest = (r: CaveRoom): MonsterPlayerTarget => {
  const [cx, cz] = [(r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2];
  for (let k = 0; k < 60; k++) {
    const p = player(cx + Math.cos(k * 2.4) * k * 0.12, cz + Math.sin(k * 2.4) * k * 0.12);
    if (caveAt(p.x, p.z)?.room === r && pushed(p, 0.6, 1.7) < 0.01) return p;
  }
  throw new Error(`no free place in ${r.id}`);
};
const pushed = (at: { x: number; y: number; z: number }, radius: number, height: number): number => {
  const q = { x: at.x, y: at.y, z: at.z };
  grid.resolveHorizontal(q, radius, height);
  return Math.hypot(q.x - at.x, q.z - at.z);
};
const run = (sim: MonsterSim, seconds: number, players: readonly MonsterPlayerTarget[], each?: () => boolean | void): number => {
  for (let t = 0; t < seconds; t += DT) {
    sim.step(DT, t, players, false);
    if (each?.()) return t;
  }
  return Infinity;
};
const dwellers = (sim: MonsterSim): MonsterState[] => sim.monsters.filter((m) => m.den >= 0 && m.alive);
const outside = player(0, 14);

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

test('Các ổ quái hợp với dữ liệu', () => {
  const listed = new Set([true, false].flatMap((night) => spawnTable(site.site.region, night).map((s) => s.monster)));
  for (const d of CAVE_DENS) {
    assert(MONSTERS.has(d.monster), `không có loài ${d.monster}`);
    assert(listed.has(d.monster) || MONSTERS.get(d.monster)!.boss, `${d.monster} không thuộc bảng của vùng ${site.site.region}`);
    assert(!d.room.safe, `${d.room.id} là phòng an toàn`);
  }
  for (const id of listed) assert(CAVE_DENS.some((d) => d.monster === id), `${id} không có phòng nào`);
});

test('Rẽ nhầm ở ngã ba không gặp quái quá mạnh', () => {
  for (const id of ['nga_ba', 'hang_nhot', 'mo_kobold']) for (const d of CAVE_DENS.filter((o) => o.room.id === id)) {
    assert(MONSTERS.get(d.monster)!.levelMax <= 50, `${d.monster} ở ${id} tới cấp ${MONSTERS.get(d.monster)!.levelMax}`);
  }
});

test('Mọi phòng đủ quái, không con nào kẹt tường', () => {
  const sim = new MonsterSim(seed, grid);
  run(sim, 5, [outside]);
  assert.equal(dwellers(sim).length, CAVE_DENS.length, 'thiếu quái');
  assert(dwellers(sim).every((m) => m.level >= m.def.levelMin && m.level <= m.def.levelMax));
  run(sim, 30, [outside], () => {
    for (const m of dwellers(sim)) {
      const at = caveAt(m.x, m.z);
      assert(at && !at.room.safe, `${m.def.nameVi} đứng ở ${at?.room.id ?? 'ngoài hầm'}`);
    }
  });
  for (const m of dwellers(sim)) assert(pushed(m, Math.min(m.radius, 2), Math.min(4, m.height)) < 0.05, `${m.def.nameVi} kẹt trong ${caveAt(m.x, m.z)?.room.id}`);
});

test('Quái không sinh trước mặt người vào thẳng một phòng', () => {
  for (const id of new Set(CAVE_DENS.map((d) => d.room.id))) {
    const sim = new MonsterSim(seed, grid);
    const p = guest(room(id));
    sim.step(DT, 0, [p], false);
    for (const m of dwellers(sim)) {
      assert(caveAt(m.x, m.z)!.room.id !== id, `${m.def.nameVi} hiện ra trong ${id}`);
      assert(Math.hypot(m.x - p.x, m.z - p.z) > 20 || !caveSight(p.x, p.z, m.x, m.z), `${m.def.nameVi} hiện ra trước mặt người ở ${id}`);
    }
  }
});

const cells = new Map<string, CaveRoom>();
const caveGrid = caveAt(guest(cave.rooms[0]).x, guest(cave.rooms[0]).z)!.grid;
for (let x = -60; x < 60; x++) for (let z = -120; z < 0; z++) {
  const r = caveGrid.heightAt(x + 0.5, z + 0.5) ? caveGrid.roomAt(x + 0.5, z + 0.5) : null;
  if (r) cells.set(`${x},${z}`, r);
}
const touching = new Map<CaveRoom, Set<CaveRoom>>(cave.rooms.map((r) => [r, new Set()]));
for (const [k, r] of cells) {
  const [x, z] = k.split(',').map(Number);
  for (const o of [cells.get(`${x + 1},${z}`), cells.get(`${x},${z + 1}`)]) if (o && o !== r) { touching.get(r)!.add(o); touching.get(o)!.add(r); }
}
/** Rooms one corridor away. */
const neighbours = (r: CaveRoom): CaveRoom[] => {
  const near = [...touching.get(r)!];
  return [...new Set([...near, ...near.flatMap((n) => [...touching.get(n)!])])].filter((o) => o !== r && !o.safe);
};

test('Hầm có dốc lên xuống, không chỗ nào quá dốc hay quá thấp', () => {
  let [low, high] = [Infinity, -Infinity];
  for (const k of cells.keys()) {
    const [x, z] = k.split(',').map((v) => Number(v) + 0.5);
    const y = caveGrid.floorAt(x, z)!;
    [low, high] = [Math.min(low, y), Math.max(high, y)];
    assert(caveGrid.heightAt(x, z) - y > 2.2, `trần thấp ở ${k}`);
    for (const [i, j] of [[1, 0], [0, 1]]) if (cells.has(`${x + i - 0.5},${z + j - 0.5}`)) assert(Math.abs(caveGrid.floorAt(x + i, z + j)! - y) < 0.8, `dốc gắt ở ${k}`);
  }
  assert(high - low > 6, `chênh cao chỉ ${(high - low).toFixed(1)} m`);
  // people and monsters stand on that floor
  const p = guest(room('kho_bau'));
  assert(p.y - getTerrainHeight(p.x, p.z, seed) > 6);
  // spells stop at the raised floor and at the ceiling, not in between
  assert(isWorldSolid(p.x, p.y - 0.5, p.z, seed) && !isWorldSolid(p.x, p.y + 1, p.z, seed) && isWorldSolid(p.x, p.y + 5.5, p.z, seed));
});

test('Quái đuổi tới nơi từ mọi phòng kề', () => {
  for (const id of new Set(CAVE_DENS.map((d) => d.room.id))) for (const to of neighbours(room(id))) {
    // a boss never leaves its room
    for (const kind of new Set(CAVE_DENS.filter((d) => d.room.id === id && !MONSTERS.get(d.monster)!.boss).map((d) => d.monster))) {
      const sim = new MonsterSim(seed, grid);
      run(sim, 1, [outside]);
      const m = dwellers(sim).find((o) => o.def.id === kind && CAVE_DENS[o.den].room.id === id)!;
      const p = guest(to);
      sim.applyHit(m, 1, 'flinch', 0, 0, 0, 0, p.id);
      // near enough to strike, or already striking
      const t = run(sim, 60, [p], () => {
        assert(caveAt(m.x, m.z), `${m.def.nameVi} lọt vào đá khi đi từ ${id} sang ${to.id}`);
        return m.aiState === 'windup' || Math.hypot(m.x - p.x, m.z - p.z) < m.radius + 2.5;
      });
      assert(t < 60, `${m.def.nameVi} ở ${id} không tới được ${to.id}: dừng ở ${caveAt(m.x, m.z)?.room.id}, ${m.aiState}`);
    }
  }
});

test('Tường che khuất người chơi', () => {
  // in the bend below the trading post, a wall away from the slimes
  const sim = new MonsterSim(seed, grid);
  run(sim, 1, [outside]);
  const p = player(-11, -30);
  assert.equal(caveAt(p.x, p.z)?.room.id, 'loi_1');
  const watched = dwellers(sim).filter((m) => CAVE_DENS[m.den].room.id === 'hang_nhot');
  run(sim, 20, [p], () => {
    for (const m of watched) assert(!m.aggro || caveSight(m.x, m.z, p.x, p.z), `${m.def.nameVi} thấy người xuyên tường`);
  });
});

test('Trạm buôn an toàn', () => {
  const sim = new MonsterSim(seed, grid);
  run(sim, 1, [outside]);
  const p = guest(room('tram_buon'));
  for (const m of dwellers(sim).filter((o) => CAVE_DENS[o.den].room.id === 'nga_ba')) sim.applyHit(m, 1, 'flinch', 0, 0, 0, 0, p.id);
  run(sim, 30, [p], () => {
    for (const m of sim.monsters) assert(!caveAt(m.x, m.z)?.room.safe, `${m.def.nameVi} vào trạm buôn`);
  });
});

test('Quái hồi đúng giờ, không hồi khi còn người trong phòng', () => {
  const sim = new MonsterSim(seed, grid);
  run(sim, 1, [outside]);
  const den = CAVE_DENS.findIndex((d) => d.monster === 'kobold');
  const home = CAVE_DENS[den].room;
  const lives = (): boolean => dwellers(sim).some((m) => m.den === den);
  const slay = (): void => void sim.applyHit(dwellers(sim).find((m) => m.den === den)!, 1e9, 'flinch', 0, 0, 0, 0, 'p1');
  const wait = MONSTERS.get('kobold')!.respawnSeconds;
  slay();
  const back = run(sim, wait + 5, [outside], lives);
  assert(back > wait - 1 && back < wait + 2, `hồi sau ${back.toFixed(1)} giây, dữ liệu ghi ${wait}`);
  slay();
  // two players: one stays in the room, one waits at the door
  assert.equal(run(sim, wait + 20, [{ ...guest(home), id: 'p2' }, outside], lives), Infinity, 'hồi ngay cạnh người chơi');
  assert(run(sim, 5, [outside], lives) < 5, 'không hồi sau khi người chơi rời phòng');
});

test('Rời hầm rồi quay lại không làm quái đã chết hồi sớm', () => {
  const sim = new MonsterSim(seed, grid);
  run(sim, 1, [outside]);
  const den = CAVE_DENS.findIndex((d) => d.monster === 'ghoul');
  sim.applyHit(dwellers(sim).find((m) => m.den === den)!, 1e9, 'flinch', 0, 0, 0, 0, 'p1');
  run(sim, 5, [{ ...outside, x: outside.x + 600 }]);
  assert.equal(dwellers(sim).length, 0, 'quái còn lại khi không có ai ở gần');
  run(sim, 5, [outside]);
  assert.equal(dwellers(sim).length, CAVE_DENS.length - 1);
  assert(!dwellers(sim).some((m) => m.den === den), 'Quỷ ăn xác hồi sớm');
});

// ------------------------------------------------------------------------------------------------ boss

const arena = BOSS_ARENAS[0];
const bossDef = MONSTERS.get(arena.plan.monster)!;
/** A fresh maze whose gates can close, with the boss at home. */
const lair = (): { sim: MonsterSim; gates: GatedColliders; boss: MonsterState } => {
  const gates = new GatedColliders(grid);
  const sim = new MonsterSim(seed, gates);
  sim.gates = gates;
  run(sim, 2, [outside]);
  // the brood would get in the way of what is tested here
  for (const m of dwellers(sim)) if (m.def.id === 'giant_spider') sim.applyHit(m, 1e9, 'flinch', 0, 0, 0, 0, 'other');
  return { sim, gates, boss: sim.monsters.find((m) => m.arena === arena)! };
};
const fighter = (id = 'p1'): MonsterPlayerTarget => ({ ...guest(arena.room), id });
const strike = (sim: MonsterSim, m: MonsterState, damage: number, by = 'p1'): void => void sim.applyHit(m, damage, 'flinch', 0, 0, 0, 0, by);

test('Trùm: ra đủ chiêu ở cả hai giai đoạn, không rời phòng', () => {
  const { sim, boss } = lair();
  const used = [new Set<string>(), new Set<string>()];
  const watch = (): void => {
    assert(inArena(arena, boss.x, boss.z), `ra khỏi phòng tới ${caveAt(boss.x, boss.z)?.room.id}`);
    if (boss.aiState === 'windup' && boss.skill) used[boss.phase].add(boss.skill.id);
  };
  const p = fighter();
  const far = { ...player(12, -96), id: 'p1' };
  strike(sim, boss, 1);
  for (let k = 0; k < 6; k++) run(sim, 14, [k % 2 ? far : p], watch);
  strike(sim, boss, boss.vitals.hp - Math.floor(boss.vitals.maxHp * 0.49));
  assert.equal(boss.phase, 1, 'chưa sang giai đoạn 2');
  assert.equal(sim.applyHit(boss, 50, 'flinch', 0, 0, 0, 0, 'p1').result.damage, 0, 'phải miễn sát thương khi đang gầm');
  let brood = 0;
  for (let k = 0; k < 10; k++) run(sim, 14, [k % 2 ? far : p], () => { watch(); brood = Math.max(brood, sim.monsters.filter((m) => m.summoned && m.alive).length); });
  for (const [i, skills] of [bossDef.skills, bossDef.phases![0].skills].entries()) for (const s of skills) assert(used[i].has(s), `giai đoạn ${i + 1} chưa dùng ${MONSTER_SKILLS.get(s)?.name ?? s}`);
  assert(brood >= 2 && brood <= 4, `${brood} nhện con`);
  sim.applyHit(boss, 1e9, 'flinch', 0, 0, 0, 0, 'p1');
  assert(!boss.alive && sim.monsters.every((m) => !m.summoned || !m.alive), 'nhện con còn sống sau khi trùm chết');
});

test('Trùm: mọi đòn mạnh đều báo trước ít nhất 0,8 giây và né được', () => {
  for (const id of new Set([...bossDef.skills, ...bossDef.phases![0].skills])) {
    const s = MONSTER_SKILLS.get(id)!;
    if (s.damageMult >= 0.5) assert(s.windup >= 0.8, `${s.name} chỉ báo trước ${s.windup} giây`);
  }
  // every circle of the venom rain is known before it falls
  const { sim, boss } = lair();
  strike(sim, boss, 1);
  const p = { ...player(12, -96), id: 'p1' };
  assert(run(sim, 60, [p], () => boss.aiState === 'windup' && boss.skill?.id === 'chua_mua_noc') < 60);
  assert.equal(boss.aimPoints.length, 3);
});

test('Cửa phòng trùm: đóng khi đánh, không ai lọt qua, mở lại khi trùm chết', () => {
  const { sim, gates, boss } = lair();
  const p = fighter();
  strike(sim, boss, 1);
  assert(gates.closed.size < 1);
  assert(run(sim, 10, [p], () => gates.closed.size === 1) < 5, 'cửa không đóng');
  for (const g of arena.gates) for (const side of [-1, 1]) for (let off = -g.half; off <= g.half; off += 0.5) {
    // walk through the doorway in steps of a sprinting player
    const at = { x: g.x - g.nx * side * 3 + g.nz * off, y: 0, z: g.z - g.nz * side * 3 - g.nx * off };
    at.y = getWalkableSurfaceHeight(at.x, at.z, seed);
    if (!caveAt(at.x, at.z)) continue;
    for (let k = 0; k < 40; k++) {
      at.x += g.nx * side * 0.3;
      at.z += g.nz * side * 0.3;
      gates.resolveHorizontal(at, 0.35, 1.7);
    }
    assert(((at.x - g.x) * g.nx + (at.z - g.z) * g.nz) * side < 0, `lọt cửa ở ${off.toFixed(1)} m từ phía ${side > 0 ? 'ngoài' : 'trong'}`);
  }
  strike(sim, boss, 1e9);
  run(sim, 0.2, [p]);
  assert.equal(gates.closed.size, 0, 'cửa còn đóng sau khi trùm chết');
});

test('Cửa phòng trùm: mở lại và trùm hồi đầy máu khi cả nhóm chết', () => {
  const { sim, gates, boss } = lair();
  const p = fighter();
  strike(sim, boss, Math.ceil(boss.vitals.maxHp * 0.6));
  run(sim, 8, [p]);
  assert(gates.closed.size === 1);
  assert.deepEqual([boss.phase], [1]);
  run(sim, 12, [{ ...p, alive: false }, outside]);
  assert.equal(gates.closed.size, 0);
  assert(boss.alive && boss.phase === 0 && boss.vitals.hp === boss.vitals.maxHp && !boss.aggro);
  assert(!sim.monsters.some((m) => m.summoned));
});

test('Trùm không bị bắn tỉa từ hành lang', () => {
  const { sim, boss } = lair();
  const sniper = player(21, -81);
  assert(!inArena(arena, sniper.x, sniper.z));
  for (let k = 0; k < 12; k++) {
    strike(sim, boss, Math.ceil(boss.vitals.maxHp * 0.1));
    run(sim, 2.5, [sniper], () => assert(inArena(arena, boss.x, boss.z)));
  }
  assert(boss.alive, 'bị hạ từ ngoài phòng');
});

test('Rương trùm: mỗi người góp sức nhận đúng một lần', () => {
  const { sim, boss } = lair();
  const [p, healer, late] = [fighter('p1'), { ...player(4, -95), id: 'healer' }, { ...outside, id: 'late' }];
  strike(sim, boss, 1);
  run(sim, 5, [p, healer, late]);
  const kill = sim.applyHit(boss, 1e9, 'flinch', 0, 0, 0, 0, 'p1');
  const slain = kill.events.find((e) => e.type === 'monsterKilled');
  assert(slain?.type === 'monsterKilled' && slain.loot.length === 0 && slain.exp > 0);
  const [chest] = sim.chests;
  assert.deepEqual([...chest.eligible].sort(), ['healer', 'p1']);
  const at = { x: chest.x, y: chest.y, z: chest.z, alive: true };
  const refused = (id: string, where = at): string => {
    const r = sim.openChest(id, chest.id, where);
    assert('refused' in r, `${id} không được mở`);
    return r.refused;
  };
  assert.match(refused('late'), /góp sức/);
  assert.match(refused('p1', { ...at, x: at.x + 9 }), /xa/);
  const r = sim.openChest('p1', chest.id, at);
  assert('loot' in r && r.loot.length >= 3, 'rương rỗng');
  assert.match(refused('p1'), /đã nhận/);
  assert('loot' in sim.openChest('healer', chest.id, at));
  run(sim, 0.2, [p]);
  assert.equal(sim.chests.length, 0, 'rương còn lại sau khi ai cũng đã nhận');
});

test('Hai lượt chạy cho cùng kết quả', () => {
  const play = (): number => {
    const sim = new MonsterSim(seed, grid);
    run(sim, 2, [outside]);
    run(sim, 15, [guest(room('nga_ba'))]);
    run(sim, 15, [guest(room('ham_mo'))]);
    run(sim, 20, [guest(room('dai_dong'))]);
    return sim.stateHash();
  };
  assert.equal(play(), play());
});

console.log(`${CAVE_DENS.length} con trong ${new Set(CAVE_DENS.map((d) => d.room.id)).size} phòng, xa nhất ${Math.max(...CAVE_DENS.map((d) => Math.hypot(denCentre(d).x - site.site.x, denCentre(d).z - site.site.z))).toFixed(0)} m`);
console.log(failures ? `${failures} bài hỏng` : 'Tất cả đạt');
process.exit(failures ? 1 : 0);
