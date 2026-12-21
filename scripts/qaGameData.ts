/**
 * Headless QA for the imported designer data and the rules built on it.
 * Run: npm run qa:data   (after npm run import:data)
 *
 * Tests check rules and data consistency, not specific numbers: the workbook is expected to change.
 */
import assert from 'node:assert/strict';
import {
  BOSS_TIER,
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
} from '../src/shared/gameData.ts';
import { MAX_VISUAL_HEIGHT, monsterBodyMetrics, type MonsterBodyPlan } from '../src/shared/monsterMetrics.ts';
import { REGIONS } from '../src/shared/regions.ts';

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

console.log(`Game data QA (${GAME_DATA.source}, nhập lúc ${GAME_DATA.importedAt})`);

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
    if (r) assert.ok(m.tier >= r.minTier && m.tier <= r.maxTier, `${m.id} cấp ${m.tier} ở vùng ${s.region} (${r.minTier}–${r.maxTier})`);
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
        m.tier >= BOSS_TIER || expectedHeight > 8 ? 2 : m.tier >= 4 || expectedHeight > 3.5 ? 1 : 0;

      assert.equal(got.plan, expectedPlan, `${m.id} (scale=${scale}): plan`);
      assert.equal(got.height, expectedHeight, `${m.id} (scale=${scale}): height`);
      assert.equal(got.radius, expectedRadius, `${m.id} (scale=${scale}): radius`);
      assert.equal(got.poise, expectedPoise, `${m.id} (scale=${scale}): poise`);
    }
  }
});

console.log(`\n${passed} kiểm tra đạt.`);
