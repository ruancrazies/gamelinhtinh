/**
 * Casts every spell of the catalogue in a real `WorldSim` (`npm run qa:spell-catalog`) and checks that it does what
 * its rule says: damage, statuses, support, walls, minions, movement. Also covers loadout changes and determinism.
 */
import assert from 'node:assert/strict';
import { DEFAULT_SEED } from '@shared/constants';
import { PLAYER_COMBAT } from '@shared/combat';
import type { InputFrame, PlayerSim } from '@shared/playerSim';
import { validateAction } from '@shared/protocol';
import { ByteReader, ByteWriter } from '@shared/snapshotCodec';
import { FORM_KINDS, formLookOf } from '@shared/playerEffects';
import { parseLoadout, SPELL_PRESENTATION, SPELL_RULES, type SpellRule } from '@shared/spells';
import { CATALOG_SPELL_RULES } from '@shared/spellCatalog';
import type { SpellSimEvent } from '@shared/spellSim';
import type { MonsterState } from '@shared/monsterSim';
import { WORLD_SIM_FIXED_DT, WorldSim, type WorldSimEvent } from '@shared/worldSim';
import { loadServerLandmarks, loadServerTerrain } from '../src/worldLoader.ts';

loadServerTerrain();
loadServerLandmarks();
const DT = WORLD_SIM_FIXED_DT;
const AT = { x: 650, z: 650 };
const IDLE: InputFrame = { moveX: 0, moveZ: 0, sprint: false, jump: false, camYaw: 0, camPitch: 0.28 };

let passed = 0;
function test(name: string, fn: () => void): void {
  try {
    fn();
  } catch (e) {
    console.log(`FAIL  ${name}: ${(e as Error).message}`);
    process.exitCode = 1;
    return;
  }
  passed++;
}

interface Arena {
  world: WorldSim;
  me: PlayerSim;
  foes: MonsterState[];
  spells: SpellSimEvent[];
  all: WorldSimEvent[];
  run(seconds: number, input?: Partial<InputFrame>, once?: Partial<InputFrame>): void;
}

/** Player looking along -Z with a few very tough monsters in front. */
function arena(loadout: (string | null)[], foes = 3, level = 250): Arena {
  const world = new WorldSim({ seed: DEFAULT_SEED });
  const me = world.addPlayer({ id: 'p1', initialProgress: { level, exp: 0 } });
  me.spawnAt(AT.x, AT.z, Math.PI);
  me.vitals.maxHp = me.vitals.hp = 1e7;
  me.caster.setLoadout(loadout);
  me.caster.mana = me.caster.maxMana;
  const list: MonsterState[] = [];
  for (let i = 0; i < foes; i++) {
    const { monster } = world.monsters.spawnQaMonster('__default__', AT.x + (i - 1) * 1.2, AT.z - 4.5 - i * 0.6, 0, 1e9);
    if (monster) list.push(monster);
  }
  const a: Arena = {
    world, me, foes: list, spells: [], all: [],
    run(seconds, input = {}, once = {}) {
      for (let t = 0; t < Math.round(seconds / DT); t++) {
        const evs = world.step({ p1: { ...IDLE, ...input, ...(t === 0 ? once : {}) } }, DT, { simulateMonsters: true });
        a.all.push(...evs);
        for (const e of evs) if (e.kind === 'spell') a.spells.push(e.event);
      }
    },
  };
  a.run(0.2);
  return a;
}

function cast(a: Arena, spell: SpellRule): void {
  const hold = spell.activation === 'cast' ? 8 : spell.activation === 'hold' ? 3 : 0;
  a.run(Math.max(DT, hold), {}, { spellPresses: [0] });
  a.run(DT, {}, { spellReleases: [0] });
}

const of = <T extends SpellSimEvent['type']>(a: Arena, type: T) => a.spells.filter((e): e is Extract<SpellSimEvent, { type: T }> => e.type === type);

console.log('Spell catalogue QA');
for (const spell of Object.values(CATALOG_SPELL_RULES)) {
  test(`${spell.id}: data`, () => {
    const p = SPELL_PRESENTATION[spell.id];
    assert.ok(p?.name && p.description, 'needs a name and a description');
    assert.equal(p.id, spell.id);
  });
  test(`${spell.id}: works`, () => {
    const a = arena([spell.id]);
    const start = { x: a.me.x, z: a.me.z };
    if (spell.activation === 'reactive') {
      if (spell.trigger === 'finisher') {
        for (let i = 0; i < 24; i++) {
          a.foes.forEach((f, k) => ([f.x, f.z] = [a.me.x + (k - 1) * 0.8, a.me.z - 1.3]));
          a.run(0.25, {}, { attackPressed: true, attackReleased: true });
        }
      } else {
        a.me.vitals.hp = 100;
        const foe = a.foes[0];
        [foe.x, foe.z] = [a.me.x, a.me.z - 1];
        const hit = { damage: spell.trigger === 'lethal' ? 1e6 : 5, dirX: 0, dirZ: 1, knockback: 0, reaction: 'flinch', element: undefined, blocked: false, attackerId: foe.id, isCrit: false } as const;
        a.world.hitPlayer(a.me, hit, {}, []);
        assert.ok(a.me.alive, 'must survive');
      }
      a.run(1);
    } else {
      cast(a, spell);
      a.run(spell.summon ? 8 : 12);
    }
    if (spell.damageMult > 0 || spell.maxHpDamage) {
      const hits = of(a, 'spellHit').filter((h) => h.spell?.id === spell.id && h.damage > 0);
      assert.ok(hits.length > 0, 'no damage dealt');
      assert.ok(hits.every((h) => Number.isFinite(h.damage)), 'damage must be finite');
    }
    if (spell.statuses?.length) assert.ok(of(a, 'spellStatus').length > 0, 'no status applied');
    if (spell.shift) assert.ok(a.me.effects.formKind > 0 || a.me.effects.formLook > 0 || spell.shift.kind === 'scout', 'no form taken');
    if (spell.support) assert.ok(of(a, 'spellSupport').some((e) => e.targetId === 'p1'), 'no support given');
    if (spell.area?.wall) assert.ok(of(a, 'spellWallRaised').length === 1 && of(a, 'spellWallFell').length === 1, 'wall must rise and fall');
    if (spell.summon) assert.ok(a.world.spells.minions.length > 0, 'no minion');
    if (spell.move && spell.move.kind !== 'anchor') assert.ok(Math.hypot(a.me.x - start.x, a.me.z - start.z) > 1.5, 'did not move');
    if (!spell.summon) a.run(25);
    assert.equal(a.world.spells.areas.length, 0, 'area left behind');
    assert.equal(a.world.spells.projectiles.length, 0, 'projectile left behind');
  });
}

test('Neo Không Gian brings the caster back', () => {
  const a = arena(['neo_khong_gian'], 0);
  a.run(DT, {}, { spellPresses: [0] });
  a.run(1.5, { moveZ: 1 });
  assert.ok(Math.abs(a.me.z - AT.z) > 2, 'should have walked away');
  a.run(DT, {}, { spellPresses: [0] });
  assert.ok(Math.hypot(a.me.x - AT.x, a.me.z - AT.z) < 0.5, 'second press returns at once');
});

test('Shield absorbs, stone form stops walking', () => {
  const a = arena(['khien_ma_luc', 'thach_than_bat_dong'], 0);
  a.run(DT * 2, {}, { spellPresses: [0] });
  const shield = a.me.effects.shieldHp;
  assert.ok(shield > 0);
  const hp = a.me.vitals.hp;
  a.world.hitPlayer(a.me, { damage: shield / 2, dirX: 0, dirZ: 1, knockback: 0, reaction: 'flinch', element: undefined, blocked: false, attackerId: 'm', isCrit: false }, {}, []);
  assert.equal(a.me.vitals.hp, hp);
  a.run(1);
  a.run(DT * 2, {}, { spellPresses: [1] });
  const z = a.me.z;
  a.run(1, { moveZ: 1 });
  assert.ok(Math.abs(a.me.z - z) < 0.05, 'stone form cannot walk');
});

const strike = { damage: 5, dirX: 0, dirZ: 1, knockback: 0, reaction: 'flinch', element: undefined, blocked: false, attackerId: 'm', isCrit: false } as const;
const shift = (a: Arena, slot = 0): void => {
  a.run(2.5, {}, { spellPresses: [slot] });
  a.run(DT * 2, {}, { spellReleases: [slot] });
};
const walked = (a: Arena): number => {
  const { x, z } = a.me;
  a.run(1, { moveZ: 1 });
  return Math.hypot(a.me.x - x, a.me.z - z);
};

test('Hóa Thú Trinh Sát: faster, cannot cast, second press turns back, runs out', () => {
  const a = arena(['hoa_thu_trinh_sat', 'thuy_dan'], 0);
  const normal = walked(a);
  shift(a);
  assert.equal(a.me.form, 'scout');
  const ratio = walked(a) / normal;
  assert.ok(Math.abs(ratio - 1.45) < 0.03, `tier 2 gives +45%, got ${ratio}`);
  a.spells.length = 0;
  a.run(1, {}, { spellPresses: [1] });
  assert.equal(of(a, 'spellProjectileSpawned').length, 0, 'no spells as a beast');
  a.run(DT, {}, { spellPresses: [0] });
  assert.equal(a.me.form, 'none');
  a.run(DT * 2, {}, { spellReleases: [0] });
  a.run(1, {}, { spellPresses: [1] });
  assert.equal(of(a, 'spellProjectileSpawned').length, 1, 'casting works again');
  a.run(25);
  shift(a);
  assert.equal(a.me.form, 'scout');
  a.run(15);
  assert.equal(a.me.form, 'scout');
  a.run(1.5);
  assert.equal(a.me.form, 'none');
});

test('Ảo Ảnh Đổi Dạng: copies the monster in view, is broken by attacking and by being hit', () => {
  const a = arena(['ao_anh_doi_dang', 'khien_ma_luc', 'thuy_dan'], 1);
  const look = formLookOf(a.foes[0].def.id);
  const cast1 = (): void => {
    a.me.caster.setLoadout(['ao_anh_doi_dang', 'khien_ma_luc', 'thuy_dan']);
    a.me.invuln = 4;
    shift(a);
    a.me.invuln = 0;
  };
  cast1();
  assert.equal(a.me.form, 'disguise');
  assert.equal(a.me.effects.formLook, look);
  assert.ok(a.me.detectMult < 0.5);
  a.me.invuln = 9;
  a.run(DT * 2, {}, { spellPresses: [1] });
  assert.equal(a.me.form, 'disguise', 'a shield gives nothing away');
  a.run(DT * 2, {}, { attackPressed: true, attackReleased: true });
  assert.equal(a.me.form, 'none', 'attacking');
  a.me.invuln = 40;
  a.run(36);
  a.foes.forEach((f) => (f.z = a.me.z + 60));
  cast1();
  assert.equal(a.me.effects.formLook, look, 'remembers the last look');
  a.world.hitPlayer(a.me, strike, {}, []);
  assert.equal(a.me.form, 'none', 'being hit');
});

test('A disguise shortens how far monsters notice', () => {
  const noticed = (disguised: boolean): boolean => {
    const a = arena(['ao_anh_doi_dang'], 0);
    if (disguised) shift(a);
    const { monster } = a.world.monsters.spawnQaMonster('dire_beast', a.me.x, a.me.z - 15, 0, 1e9);
    assert.ok(monster);
    a.run(1);
    return monster.aggro;
  };
  assert.equal(noticed(false), true);
  assert.equal(noticed(true), false);
});

test('Hóa Cự Thú: more HP at the same share, wide strong blows, back to normal', () => {
  const a = arena(['hoa_cu_thu'], 0);
  const max = a.me.levelStats.maxHp;
  a.me.vitals.maxHp = max;
  a.me.vitals.hp = max / 2;
  a.me.sinceHit = 0;
  shift(a);
  assert.equal(a.me.form, 'giant');
  assert.equal(a.me.vitals.maxHp, Math.round(max * 1.75));
  const share = a.me.vitals.hp / a.me.vitals.maxHp;
  assert.ok(share >= 0.5 && share < 0.52, `HP share stays, got ${share}`);
  const foes = [[0, -4.4], [-3, 1]].map(([x, z]) => a.world.monsters.spawnQaMonster('__default__', a.me.x + x, a.me.z + z, 0, 1e9).monster!);
  a.me.invuln = 9;
  a.all.length = 0;
  a.run(0.4, {}, { attackPressed: true, attackReleased: true });
  const hits = a.all.flatMap((e) => (e.kind === 'player' && e.event.type === 'attackHit' ? [e.event.hit] : []));
  assert.deepEqual(new Set(hits.map((h) => h.targetId)), new Set(foes.map((f) => f.id)), 'reaches far and around');
  const h = hits.find((x) => !x.isCrit) ?? hits[0];
  const foe = foes.find((f) => f.id === h.targetId)!;
  const raw = a.me.combatStats.atk * 0.85 * 5;
  assert.ok(h.damage > raw * 0.3 && h.damage <= raw * (h.isCrit ? 3 : 1.001), `damage ${h.damage} of ${raw}, DEF ${foe.defense}`);
  assert.ok(h.knockback > 6);
  a.run(19);
  assert.equal(a.me.form, 'none');
  assert.equal(a.me.vitals.maxHp, max);
  assert.ok(a.me.vitals.hp <= max);
});

test('Dying ends a form; forms survive the state snapshot', () => {
  const a = arena(['hoa_cu_thu'], 0);
  shift(a);
  const other = arena([null], 0).me;
  other.restoreState(a.me.exportState());
  assert.equal(other.form, 'giant');
  assert.equal(other.stateHash(), a.me.stateHash());
  a.world.hitPlayer(a.me, { ...strike, damage: 1e9 }, {}, []);
  assert.equal(a.me.alive, false);
  assert.equal(a.me.form, FORM_KINDS[0]);
  a.run(4);
  assert.equal(a.me.vitals.hp, a.me.levelStats.maxHp);
});

test('Loadout: validated, refused in combat, keeps cooldowns', () => {
  assert.equal(parseLoadout(['hoa_cau', 'hoa_cau']), null);
  assert.equal(parseLoadout(['constructor']), null);
  assert.equal(parseLoadout(Array(20).fill(null)), null);
  assert.ok(validateAction({ kind: 'setLoadout', spells: ['thuy_dan', null] }));
  assert.equal(validateAction({ kind: 'setLoadout', spells: ['nope'] }), null);
  const a = arena(['tru_lua', null], 0);
  a.run(DT, {}, { spellPresses: [0] });
  a.me.caster.setLoadout(['thuy_dan', null]);
  a.run(1);
  a.me.caster.setLoadout([null, 'tru_lua']);
  assert.ok(a.me.caster.cooldownFraction(1) > 0.5, 'swapping must not reset the cooldown');
  a.world.hitPlayer(a.me, { damage: 5, dirX: 0, dirZ: 1, knockback: 0, reaction: 'flinch', element: undefined, blocked: false, attackerId: 'm', isCrit: false }, {}, []);
  assert.equal(a.me.canChangeLoadout, false);
  a.run(PLAYER_COMBAT.outOfCombatDelay + 0.5);
  assert.equal(a.me.canChangeLoadout, true);
});

test('Self state with effects and an empty slot survives the snapshot codec', () => {
  const a = arena(['buoc_gio', null, 'thuy_dan'], 0);
  a.run(DT * 2, {}, { spellPresses: [0] });
  const sent = a.me.exportState();
  const w = new ByteWriter();
  w.value(sent.caster.loadout);
  w.value(sent.effects);
  const r = new ByteReader(w.finish());
  const got = { ...sent, caster: { ...sent.caster, loadout: r.value() as (string | null)[] }, effects: r.value() as number[] };
  assert.deepEqual(got.caster.loadout, sent.caster.loadout);
  const other = arena([null], 0).me;
  other.restoreState(got);
  assert.ok(Math.abs(other.effects.hastePower - a.me.effects.hastePower) < 1e-6 && other.effects.hasteLeft > 0);
  assert.equal(other.caster.slots[0]?.id, 'buoc_gio');
});

test('Same inputs give the same world', () => {
  const play = () => {
    const a = arena(['bao_tuyet', 'trieu_hoi_ho_ve_nguyen_to', 'loi_quang', 'tuong_da']);
    a.run(1, {}, { spellPresses: [0] });
    a.run(0.2, {}, { spellReleases: [0] });
    a.run(2.5, {}, { spellPresses: [1] });
    a.run(0.2, {}, { spellReleases: [1] });
    a.run(1, {}, { spellPresses: [2] });
    a.run(6, {}, { spellPresses: [3] });
    return a.world.stateHash();
  };
  assert.equal(play(), play());
});

console.log(`${passed} checks passed (${Object.keys(SPELL_RULES).length} spells)`);
