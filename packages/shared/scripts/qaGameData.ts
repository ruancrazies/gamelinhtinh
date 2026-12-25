/**
 * Headless QA for the designer data (data/game_data.json) and the rules built on it.
 * Run: npm run qa:data
 *
 * Tests check rules and data consistency, not specific numbers: the design is expected to change.
 */
import assert from 'node:assert/strict';
import {
  BOSS_TIER,
  isBoss,
  dotOf,
  elementMultiplier,
  GAME_DATA,
  isActiveNow,
  ITEMS,
  MONSTERS,
  MONSTER_SKILLS,
  monsterStats,
  parseBuff,
  parseHealFraction,
  parseSkillArea,
  pickWeighted,
  reactionOf,
  rollDrops,
  spawnTable,
  TIERS,
} from '../src/gameData.ts';
import { MAX_VISUAL_HEIGHT, monsterBodyMetrics, type MonsterBodyPlan } from '../src/monsterMetrics.ts';
import { REGIONS } from '../src/regions.ts';
import { DEFAULT_SEED } from '../src/constants.ts';
import { MonsterSim } from '../src/monsterSim.ts';
import { loadBakedTerrainNode } from './terrainNodeLoader.ts';
import { STARTER_ZONES, STARTER_ZONE_LEVELS, starterZoneAt, starterZoneLevelCap } from '../src/starterZones.ts';

let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed++;
  console.log(`  ok  ${name}`);
}
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

console.log('Game data QA');

test('Có dữ liệu: quái, kỹ năng, cấp bậc và cấu hình tiến trình', () => {
  assert.ok(GAME_DATA.monsters.length > 0);
  assert.ok(GAME_DATA.skills.length > 0);
  assert.ok(GAME_DATA.items.length > 0);
  assert.ok(GAME_DATA.tiers.length > 0);
  assert.equal(GAME_DATA.leveling.maxLevel, 1000);
  assert.ok(GAME_DATA.leveling.atk.base > 0 && GAME_DATA.leveling.exp.exponent > 0);
});

test('Cấp bậc và loài có DEF cùng khoảng Level hợp lệ', () => {
  for (const t of GAME_DATA.tiers) {
    assert.ok(Number.isFinite(t.def) && t.def >= 0, `DEF cấp ${t.tier}`);
    assert.ok(t.levelMin >= 1 && t.levelMax >= t.levelMin, `level range tier ${t.tier}`);
    assert.ok(t.playerLevelMin >= 1 && t.playerLevelMax >= t.playerLevelMin, `player tier range ${t.tier}`);
  }
  for (const m of GAME_DATA.monsters) {
    assert.ok(m.levelMin >= 1 && m.levelMax >= m.levelMin, `${m.id}: level ${m.levelMin}-${m.levelMax}`);
    const t = TIERS.get(m.tier);
    assert.ok(t && m.levelMin >= t.levelMin && m.levelMax <= t.levelMax, `${m.id}: level ${m.levelMin}-${m.levelMax} ngoài khoảng của cấp ${m.tier}`);
  }
});

test('Chỉ số quái = chuẩn của cấp × hệ số, luôn ≥ 1', () => {
  for (const m of GAME_DATA.monsters) {
    const s = monsterStats(m);
    assert.ok(s.maxHp >= 1 && s.damage >= 1, m.id);
    const t = TIERS.get(m.tier);
    if (t?.hp) assert.equal(s.maxHp, Math.max(1, Math.round(t.hp * m.hpMult)), m.id);
  }
});

test('Cấp bậc tăng dần (máu và sát thương chuẩn)', () => {
  const t = [...GAME_DATA.tiers].filter((x) => x.hp > 0).sort((a, b) => a.tier - b.tier);
  for (let i = 1; i < t.length; i++) {
    assert.ok(t[i].hp > t[i - 1].hp, `máu cấp ${t[i].tier}`);
    assert.ok(t[i].damage > t[i - 1].damage, `sát thương cấp ${t[i].tier}`);
  }
});

test('Yếu ×1.5, Kháng ×0.5 hoặc theo %, vật lý dùng "Vật lý"', () => {
  const m = { weak: ['Hỏa'], resist: ['Vật lý (giảm 30%)', 'Thủy'] };
  assert.equal(elementMultiplier(m, 'Hoa'), 1.5);
  assert.equal(elementMultiplier(m, 'Hỏa'), 1.5);
  assert.equal(elementMultiplier(m, 'Thuy'), 0.5);
  assert.ok(Math.abs(elementMultiplier(m, '') - 0.7) < 1e-9);
  assert.equal(elementMultiplier(m, 'Loi'), 1);
  assert.equal(elementMultiplier({ weak: [], resist: ['Mọi hệ (giảm 30%)'] }, 'Phong'), 0.7);
  assert.equal(elementMultiplier({ weak: [], resist: ['Mọi hệ (giảm 30%)'] }, ''), 1);
});

test('Đọc cột "Góc / Bán kính" dạng chữ', () => {
  assert.ok(Math.abs(parseSkillArea('90°').arc! - Math.PI / 2) < 1e-9);
  assert.equal(parseSkillArea('bán kính 6 m').radius, 6);
  assert.equal(parseSkillArea('nổ 1.5 m').splash, 1.5);
  assert.equal(parseSkillArea('3 bộ xương').count, 3);
  assert.equal(parseSkillArea('2–3 lính').count, 3);
  assert.equal(parseSkillArea('6 điểm, bán kính 4 m').count, 6);
  assert.deepEqual(parseSkillArea(''), {});
});

test('Đọc hiệu ứng: buff, hồi máu, sát thương theo thời gian, phản ứng', () => {
  assert.deepEqual(parseBuff('+30% sát thương, +20% tốc độ'), { damage: 0.3, speed: 0.2, invulnerable: false });
  assert.equal(parseHealFraction('Hồi 15% máu'), 0.15);
  assert.equal(parseHealFraction('Hồi sinh 1 lần với 50% máu'), 0.5);
  assert.equal(dotOf('Bỏng')?.name, 'Bỏng');
  assert.equal(dotOf('Giảm giáp 20%'), null);
  assert.equal(reactionOf('Ngã'), 'knockdown');
  assert.equal(reactionOf('Choáng'), 'stun');
  assert.equal(reactionOf('???'), 'flinch');
});

test('Mọi kỹ năng có dạng mà game hiểu', () => {
  const kinds = new Set(['Cận chiến', 'Phóng', 'Vùng', 'Lao tới', 'Triệu hồi', 'Buff', 'Hồi máu']);
  for (const s of GAME_DATA.skills) assert.ok(kinds.has(s.kind), `${s.id}: dạng "${s.kind}"`);
});

test('ID không trùng nhau', () => {
  const unique = (what: string, keys: string[]) => {
    const seen = new Set<string>();
    for (const k of keys) {
      assert.ok(!seen.has(k), `${what} trùng: ${k}`);
      seen.add(k);
    }
  };
  unique('quái', GAME_DATA.monsters.map((m) => m.id));
  unique('kỹ năng', GAME_DATA.skills.map((s) => s.id));
  unique('vật phẩm', GAME_DATA.items.map((i) => i.id));
  unique('dòng rơi đồ', GAME_DATA.drops.map((d) => `${d.table}/${d.item}`));
});

test('Tham chiếu chéo: kỹ năng, bảng rơi đồ, vật phẩm, quái trong Sinh Quái', () => {
  const tables = new Set(GAME_DATA.drops.map((d) => d.table));
  for (const m of GAME_DATA.monsters) {
    for (const s of m.skills) assert.ok(MONSTER_SKILLS.has(s), `${m.id} -> kỹ năng ${s}`);
    if (tables.size > 0 && m.dropTable) assert.ok(tables.has(m.dropTable), `${m.id} -> bảng ${m.dropTable}`);
  }
  for (const d of GAME_DATA.drops) assert.ok(ITEMS.has(d.item), `${d.table} -> ${d.item}`);
  for (const s of GAME_DATA.spawns) assert.ok(MONSTERS.has(s.monster), `Sinh Quái -> ${s.monster}`);
});

test('Sinh quái: vùng có trong bản đồ, quái nằm trong khoảng cấp của vùng', () => {
  const ranges = new Map(GAME_DATA.regions.map((r) => [r.region, r]));
  for (const s of GAME_DATA.spawns) {
    assert.ok(s.region in REGIONS, `vùng ${s.region} không có trong regions.ts`);
    const r = ranges.get(s.region);
    const m = MONSTERS.get(s.monster)!;
    if (s.starterZone) assert.equal(m.tier, 1, `${m.id} cấp ${m.tier} trong khu tân thủ vùng ${s.region}`);
    else if (r) assert.ok(m.tier >= r.minTier && m.tier <= r.maxTier, `${m.id} cấp ${m.tier} ở vùng ${s.region} (${r.minTier}–${r.maxTier})`);
  }
});

test('Khu tân thủ: có quái Lv.1 cả ngày lẫn đêm, tách khỏi bảng quái của vùng', () => {
  assert.deepEqual([...new Set(GAME_DATA.spawns.filter((s) => s.starterZone).map((s) => s.region))].sort(), STARTER_ZONES.map((z) => z.region).sort());
  for (const [i, z] of STARTER_ZONES.entries()) {
    assert.equal(starterZoneAt(z.x, z.z), z, `khu ${z.region} bị khu khác che`);
    assert.equal(starterZoneLevelCap(z, z.x, z.z), STARTER_ZONE_LEVELS.inner);
    assert.equal(starterZoneLevelCap(z, z.x + z.outer, z.z), STARTER_ZONE_LEVELS.outer);
    for (const other of STARTER_ZONES.slice(i + 1)) assert.ok(Math.hypot(z.x - other.x, z.z - other.z) > z.outer + other.outer, `khu ${z.region} chồng lên khu ${other.region}`);
    for (const night of [false, true]) {
      const table = spawnTable(z.region, night, true);
      assert.ok(table.some((s) => MONSTERS.get(s.monster)!.levelMin === 1), `khu ${z.region} (${night ? 'đêm' : 'ngày'}) không có quái Lv.1`);
      assert.ok(spawnTable(z.region, night).every((s) => !s.starterZone), `vùng ${z.region} lẫn quái khu tân thủ`);
    }
  }
});

test('Khu tân thủ: quái sinh ra đúng bậc và mạnh dần khi ra xa', () => {
  loadBakedTerrainNode();
  const z = STARTER_ZONES.find((s) => s.region === '1')!;
  const levelsAt = (distance: number): number[] => {
    const levels: number[] = [];
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      const player = { id: 'p', x: z.x + Math.sin(a) * distance, y: 0, z: z.z + Math.cos(a) * distance, radius: 0.4, alive: true, defense: 0, invulnerable: true };
      const cap = starterZoneLevelCap(z, player.x, player.z);
      const sim = new MonsterSim(DEFAULT_SEED + i, null);
      for (let t = 0; t < 200; t++) {
        for (const e of sim.step(0.1, t * 0.1, [player], t % 2 === 0)) {
          if (e.type !== 'monsterSpawned') continue;
          assert.equal(e.monster.def.tier, 1, `${e.monster.def.id} trong khu tân thủ`);
          assert.ok(e.monster.level <= cap, `${e.monster.def.id} Lv.${e.monster.level} vượt trần Lv.${cap}`);
          levels.push(e.monster.level);
        }
      }
    }
    return levels;
  };
  const near = levelsAt(z.inner);
  const far = levelsAt(z.outer - 100);
  assert.ok(near.length > 20 && far.length > 20, `quá ít quái: ${near.length} / ${far.length}`);
  assert.ok(Math.max(...far) > Math.max(...near) + 20, 'rìa ngoài phải có quái mạnh hơn rìa trong');
});

test('Khu tân thủ: khu nào cũng thật sự sinh được quái quanh khu dân cư', () => {
  loadBakedTerrainNode();
  for (const z of STARTER_ZONES) {
    let spawned = 0;
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      const player = { id: 'p', x: z.x + Math.sin(a) * z.inner, y: 0, z: z.z + Math.cos(a) * z.inner, radius: 0.4, alive: true, defense: 0, invulnerable: true };
      const sim = new MonsterSim(DEFAULT_SEED + i, null);
      for (let s = 0; s < 150; s++) spawned += sim.step(0.1, s * 0.1, [player], i % 2 === 0).filter((e) => e.type === 'monsterSpawned').length;
    }
    assert.ok(spawned >= 40, `khu ${z.region} chỉ sinh ${spawned} quái quanh 8 điểm`);
  }
});

test('Bảng sinh quái lọc theo ngày/đêm', () => {
  assert.equal(isActiveNow('Chỉ đêm', false), false);
  assert.equal(isActiveNow('Chỉ đêm', true), true);
  assert.equal(isActiveNow('Chỉ ngày', true), false);
  assert.equal(isActiveNow('Cả hai', true), true);
  for (const s of spawnTable('7', true)) assert.ok(isActiveNow(s.activeTime, true));
});

test('Chọn theo trọng số và rơi đồ: ổn định với cùng seed, đúng số lượng', () => {
  const list = [{ weight: 1, k: 'a' }, { weight: 0, k: 'b' }, { weight: 3, k: 'c' }];
  const r = rng(1);
  const counts: Record<string, number> = { a: 0, b: 0, c: 0 };
  for (let i = 0; i < 4000; i++) counts[pickWeighted(list, r)!.k]++;
  assert.equal(counts.b, 0);
  assert.ok(counts.c > counts.a * 2);
  const table = GAME_DATA.drops[0]?.table;
  if (table) {
    assert.deepEqual(rollDrops(table, rng(7)), rollDrops(table, rng(7)));
    for (let i = 0; i < 200; i++) {
      for (const l of rollDrops(table, rng(i))) {
        const rows = GAME_DATA.drops.filter((d) => d.table === table && d.item === l.item);
        assert.ok(rows.some((d) => l.count >= d.min && l.count <= d.max), `${l.item} ×${l.count}`);
      }
    }
  }
});

test('Thông số thân quái (dáng, chiều cao, bán kính, poise) khớp tuyệt đối công thức MonsterBody cũ cho mọi loài', () => {
  const legacyPlanByCategory: Record<string, MonsterBodyPlan> = {
    'Thú quái': 'beast',
    'Trùng quái': 'insect',
    'Thực quái': 'plant',
    'Bất tử hoang dã': 'humanoid',
    'Nguyên tố quái': 'elemental',
    'Thủy quái': 'serpent',
    'Long thú': 'serpent',
    'Cự thú': 'humanoid',
    'Ma quái': 'humanoid',
    'Yêu quái': 'humanoid',
    'Á nhân hoang dã': 'humanoid',
  };
  for (const m of GAME_DATA.monsters) {
    for (const scale of [1, 0.6]) {
      const got = monsterBodyMetrics(m, scale);
      const expectedPlan: MonsterBodyPlan = legacyPlanByCategory[m.category] ?? 'beast';
      const expectedHeight = Math.min(MAX_VISUAL_HEIGHT, Math.max(0.3, m.height)) * scale;
      const expectedRadius = Math.min(12, Math.max(0.3, expectedHeight * (expectedPlan === 'humanoid' ? 0.22 : 0.4)));
      const expectedPoise: 0 | 1 | 2 =
        isBoss(m) || expectedHeight > 8 ? 2 : m.tier >= 4 || expectedHeight > 3.5 ? 1 : 0;

      assert.equal(got.plan, expectedPlan, `${m.id} (scale=${scale}): plan`);
      assert.equal(got.height, expectedHeight, `${m.id} (scale=${scale}): height`);
      assert.equal(got.radius, expectedRadius, `${m.id} (scale=${scale}): radius`);
      assert.equal(got.poise, expectedPoise, `${m.id} (scale=${scale}): poise`);
    }
  }
});

test('Trùm to: dừng lại trước người chơi vẫn tung được từng chiêu tấn công, và chiêu vùng trúng người đứng yên', () => {
  loadBakedTerrainNode();
  const at = { x: -7700, z: 14700 };
  for (const def of MONSTERS.values()) {
    if (def.tier < BOSS_TIER) continue;
    for (const id of def.skills) {
      const skill = MONSTER_SKILLS.get(id)!;
      if (!['Cận chiến', 'Lao tới', 'Phóng', 'Vùng'].includes(skill.kind) || skill.damageMult <= 0) continue;
      const sim = new MonsterSim(DEFAULT_SEED, null);
      const m = sim.spawnQaMonster(def.id, at.x, at.z, 0, 1e12).monster!;
      // the spot where a chasing monster stops walking
      const player = { id: 'p', x: at.x, y: m.y, z: at.z + m.radius + 0.9, radius: 0.4, alive: true, defense: 0 };
      // gentle species only fight back
      sim.applyHit(m, 1, 'flinch', 0, 1, 0, 0, player.id);
      let used = false;
      let hit = false;
      for (let t = 0; t < 80 && !hit; t++) {
        // every other attack is still cooling down
        for (const other of def.skills) if (other !== id) m.cooldowns.set(other, 99);
        const events = sim.step(0.05, t * 0.05, [player], false);
        if (m.skill?.id === id) {
          used = true;
          hit = events.some((e) => e.type === 'monsterHitPlayer' && e.monsterId === m.id);
        }
      }
      assert.ok(used, `${def.id} không bao giờ dùng ${id} khi đứng cách ${(m.radius + 0.9).toFixed(1)} m`);
      if (skill.kind === 'Vùng') assert.ok(hit, `${def.id}: ${id} không trúng người đứng yên`);
    }
  }
});

console.log(`\n${passed} kiểm tra đạt.`);
