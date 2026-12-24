/**
 * Lives through the Wild Maze with the real monster simulation:
 *  - every room gets the monsters its plan asks for, standing free of walls and props, none in the trading post;
 *  - a provoked monster finds its way to a player in every neighbouring room and never ends up in the rock;
 *  - walls hide players; the trading post is safe;
 *  - the dead come back after `respawnSeconds`, but not while somebody is in the room;
 *  - two runs give the same result.
 *
 * Usage: tsx packages/shared/scripts/qaDungeon.ts
 */
import assert from 'node:assert/strict';
import { ColliderGrid } from '../src/collision.ts';
import { DEFAULT_SEED } from '../src/constants.ts';
import { MONSTERS, spawnTable } from '../src/gameData.ts';
import { MonsterSim, type MonsterPlayerTarget, type MonsterState } from '../src/monsterSim.ts';
import { CAVE_DENS, caveAt, caveSight, denCentre } from '../src/structurePlans.ts';
import { toWorld, type CaveRoom } from '../src/structures.ts';
import { getWalkableSurfaceHeight } from '../src/terrainMath.ts';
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
    assert(listed.has(d.monster), `${d.monster} không thuộc bảng của vùng ${site.site.region}`);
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

const touching = (a: CaveRoom, b: CaveRoom): boolean =>
  ((a.x1 === b.x0 || b.x1 === a.x0) && Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0) > 1) || ((a.z1 === b.z0 || b.z1 === a.z0) && Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 1);
/** Rooms one corridor away. */
const neighbours = (r: CaveRoom): CaveRoom[] => {
  const near = cave.rooms.filter((o) => touching(r, o));
  return [...new Set([...near, ...near.flatMap((n) => cave.rooms.filter((o) => touching(n, o)))])].filter((o) => o !== r && !o.safe);
};

test('Quái đuổi tới nơi từ mọi phòng kề', () => {
  for (const id of new Set(CAVE_DENS.map((d) => d.room.id))) for (const to of neighbours(room(id))) {
    for (const kind of new Set(CAVE_DENS.filter((d) => d.room.id === id).map((d) => d.monster))) {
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
  // in the passage to the treasury, a wall away from the slimes
  const sim = new MonsterSim(seed, grid);
  run(sim, 1, [outside]);
  const p = player(-14, -59);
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

test('Hai lượt chạy cho cùng kết quả', () => {
  const play = (): number => {
    const sim = new MonsterSim(seed, grid);
    run(sim, 2, [outside]);
    run(sim, 15, [guest(room('nga_ba'))]);
    run(sim, 15, [guest(room('ham_mo'))]);
    return sim.stateHash();
  };
  assert.equal(play(), play());
});

console.log(`${CAVE_DENS.length} con trong ${new Set(CAVE_DENS.map((d) => d.room.id)).size} phòng, xa nhất ${Math.max(...CAVE_DENS.map((d) => Math.hypot(denCentre(d).x - site.site.x, denCentre(d).z - site.site.z))).toFixed(0)} m`);
console.log(failures ? `${failures} bài hỏng` : 'Tất cả đạt');
process.exit(failures ? 1 : 0);
