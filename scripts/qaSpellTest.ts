/**
 * Headless QA for tier-1 spells (shared logic only, no rendering).
 * Run: npm run qa:spells
 */
import assert from 'node:assert/strict';
import {
  createLoadout,
  getSpellKeys,
  MANA,
  MAX_SPELL_TIER,
  MIN_SPELL_TIER,
  SPELL_BAR_CONFIG,
  SPELL_BOOK,
  SPELL_POWER,
  SPELL_PRESENTATION,
  SPELL_RULES,
  SPELL_TIER_SCALING,
  SpellCaster,
  spellCastTimeAtTier,
  spellDamage,
  spellManaCostAtTier,
  stepProjectile,
  targetsInRadius,
  type CastEvent,
  type ProjectileState,
  type SpellRule,
} from '../src/shared/spells.ts';
import { isHit, type CombatTarget, type Damageable } from '../src/shared/combat.ts';
import {
  DEFAULT_SPELL_ATTACKER_STATS,
  SpellSim,
  type SpellCastContext,
  type SpellSimEvent,
} from '../src/shared/spellSim.ts';

let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed++;
  console.log(`  ok  ${name}`);
}
const near = (a: number, b: number, eps: number, msg: string) => assert.ok(Math.abs(a - b) <= eps, `${msg}: ${a} vs ${b}`);
const count = (evs: CastEvent[], type: CastEvent['type']) => evs.filter((e) => e.type === type).length;

/** Runs `caster` for `seconds` in 1/60 s steps and collects every event. */
function run(c: SpellCaster, seconds: number): CastEvent[] {
  const out: CastEvent[] = [];
  const steps = Math.round(seconds * 60);
  for (let i = 0; i < steps; i++) out.push(...c.update(1 / 60));
  return out;
}

console.log('Spell QA');

test('Hỏa Cầu: spends mana only when fired, then goes on cooldown', () => {
  const c = new SpellCaster(['hoa_cau']);
  c.press(0);
  const evs = c.update(0);
  assert.equal(count(evs, 'cast'), 1);
  near(c.mana, 100 - SPELL_BOOK.hoa_cau.manaCost, 1e-9, 'mana after cast');
  c.press(0);
  const fail = c.update(0);
  assert.equal(fail[0].type, 'fail');
  assert.equal((fail[0] as { reason: string }).reason, 'cooldown');
  run(c, 0.75);
  assert.equal(c.check(0), 'ok');
});

test('Not enough mana: fails without spending anything', () => {
  const c = new SpellCaster(['ma_luc_dan']);
  c.mana = 4;
  c.press(0);
  const evs = c.update(0);
  assert.equal((evs[0] as { reason: string }).reason, 'no_mana');
  assert.equal(c.mana, 4);
  assert.equal(c.cooldownLeft(0), 0);
});

test('Empty slot reports "empty"', () => {
  const c = new SpellCaster([null]);
  c.press(0);
  assert.equal((c.update(0)[0] as { reason: string }).reason, 'empty');
});

test('Mana does not regenerate for regenDelay after spending, then regenerates', () => {
  const c = new SpellCaster(['hoa_cau']);
  assert.equal(c.context, 'world');
  c.press(0);
  c.update(0);
  const after = c.mana;
  run(c, MANA.regenDelay - 0.1);
  assert.equal(c.mana, after);
  run(c, 1.1 + 1);
  assert.ok(c.mana > after + MANA.regenPerSecond * 0.9, `mana ${c.mana}`);
});

test('Mana context "pvp": does not regenerate over time; resumes when switching back to "world"', () => {
  const c = new SpellCaster(['hoa_cau'], 100, 0, 'pvp');
  assert.equal(c.context, 'pvp');
  c.press(0);
  c.update(0);
  const after = c.mana;
  near(after, 100 - SPELL_BOOK.hoa_cau.manaCost, 1e-9, 'mana after cast in pvp');
  // Cooldown recovers normally, but mana stays fixed even after 10 seconds
  run(c, 10);
  assert.equal(c.cooldownLeft(0), 0);
  assert.equal(c.mana, after);

  // Returning to 'world' context resumes passive regeneration
  c.setContext('world');
  run(c, 1);
  assert.ok(c.mana > after + MANA.regenPerSecond * 0.9, `mana resumed ${c.mana}`);
});

test('Phun Lửa: drains ~14 mana/s, ticks every 0.12 s, release starts cooldown', () => {
  const c = new SpellCaster(['phun_lua']);
  c.press(0);
  const evs = [...c.update(0), ...run(c, 1)];
  assert.equal(count(evs, 'holdStart'), 1);
  near(c.mana, 100 - 14, 0.3, 'mana after 1 s');
  near(count(evs, 'holdTick'), 1 / 0.12, 1, 'ticks in 1 s');
  c.release(0);
  const end = c.update(0);
  assert.equal(count(end, 'holdEnd'), 1);
  assert.equal(c.cooldownLeft(0), SPELL_BOOK.phun_lua.cooldown);
  assert.equal(c.check(0), 'cooldown');
});

test('Phun Lửa: runs dry → ends by itself, never goes negative, ticks never exceed paid mana', () => {
  const c = new SpellCaster(['phun_lua']);
  c.press(0);
  const evs: CastEvent[] = [...c.update(0)];
  let manaAtEnd = -1;
  for (let i = 0; i < 60 * 12 && manaAtEnd < 0; i++) {
    const step = c.update(1 / 60);
    evs.push(...step);
    if (step.some((e) => e.type === 'holdEnd')) manaAtEnd = c.mana;
  }
  const end = evs.find((e) => e.type === 'holdEnd') as { reason: string } | undefined;
  assert.equal(end?.reason, 'no_mana');
  assert.equal(manaAtEnd, 0);
  const maxTicks = Math.floor(100 / 14 / 0.12) + 1;
  assert.ok(count(evs, 'holdTick') <= maxTicks, `ticks ${count(evs, 'holdTick')} > ${maxTicks}`);
  assert.equal(c.castingSlot, -1);
});

test('Phun Lửa: needs minManaToStart', () => {
  const c = new SpellCaster(['phun_lua']);
  c.mana = 3;
  assert.equal(c.check(0), 'no_mana');
});

test('Interrupt (hit / dodge) ends a hold; mana already drained stays spent', () => {
  const c = new SpellCaster(['phun_lua']);
  c.press(0);
  c.update(0);
  run(c, 0.5);
  const mana = c.mana;
  c.interrupt();
  const evs = c.update(0);
  assert.equal((evs.find((e) => e.type === 'holdEnd') as { reason: string }).reason, 'interrupted');
  assert.ok(mana < 100);
  assert.ok(c.mana <= mana);
});

test('Can not start a second hold while one is active ("busy")', () => {
  const c = new SpellCaster(['phun_lua', 'dom_lua']);
  c.press(0);
  c.update(0);
  assert.equal(c.check(1), 'busy');
});

test('Đốm Lửa: free hold — no mana drain, no damage ticks', () => {
  const c = new SpellCaster(['dom_lua']);
  c.mana = 50;
  c.press(0);
  const evs = [...c.update(0), ...run(c, 3)];
  assert.equal(count(evs, 'holdTick'), 0);
  assert.ok(c.mana >= 50, `mana ${c.mana}`);
  assert.equal(SPELL_BOOK.dom_lua.damageMult, 0);
});

test('Damage numbers (flat DEF 0 / 5 and percentage reduction 0.2)', () => {
  assert.equal(spellDamage(SPELL_BOOK.hoa_cau, 0), 24);
  assert.equal(spellDamage(SPELL_BOOK.hoa_cau, 5), 19);
  near(spellDamage(SPELL_BOOK.hoa_cau, 0, 1, 0.2), 19.2, 1e-9, 'Hỏa Cầu with 20% reduction');
  near(spellDamage(SPELL_BOOK.ma_luc_dan, 0), 14.4, 1e-9, 'Ma Lực Đạn unrounded');
  const tick = spellDamage(SPELL_BOOK.phun_lua, 0); // 24 × 1.5 × 0.12 = 4.32
  near(tick / 0.12, 36, 1e-6, 'Phun Lửa dps');
});

test('Spell tiers 1–10: damage and mana scale × tier per Excel, clamped to tierMin..tierMax', () => {
  assert.equal(MIN_SPELL_TIER, 1);
  assert.equal(MAX_SPELL_TIER, 10);
  assert.equal(SPELL_TIER_SCALING.damageMult.length, 10);
  assert.equal(SPELL_TIER_SCALING.manaMult.length, 10);

  // Full 1..10 ranged spell: tier 1 vs tier 10
  const ranged10: SpellRule = {
    ...SPELL_BOOK.hoa_cau,
    id: 'test_ranged_10',
    tierMin: 1,
    tierMax: 10,
    manaCost: 10,
    damageMult: 1.0,
    castTime: 1.0,
  };
  assert.equal(spellManaCostAtTier(ranged10, 1), 10);
  assert.equal(spellManaCostAtTier(ranged10, 10), 100);
  assert.equal(spellDamage(ranged10, 0, 1, 0, 1), SPELL_POWER * 1);
  assert.equal(spellDamage(ranged10, 0, 1, 0, 10), SPELL_POWER * 10);
  near(spellCastTimeAtTier(ranged10, 1), 1.0, 1e-9, 'castTime at tier 1');
  near(spellCastTimeAtTier(ranged10, 10), 1.0 * (1 + 0.25 * 9), 1e-9, 'castTime at tier 10');

  // Hỏa Cầu (1–5): defaults to tierMin (1), clamps requests > 5 to tier 5
  assert.equal(spellManaCostAtTier(SPELL_BOOK.hoa_cau), 8);
  assert.equal(spellManaCostAtTier(SPELL_BOOK.hoa_cau, 5), 40);
  assert.equal(spellManaCostAtTier(SPELL_BOOK.hoa_cau, 10), 40);
  assert.equal(spellDamage(SPELL_BOOK.hoa_cau, 0, 1, 0, 5), 24 * 5);

  // Fixed-tier spell (tierMin === tierMax) does NOT double-multiply mana or damage
  const fixed5: SpellRule = {
    ...SPELL_BOOK.hoa_cau,
    id: 'test_fixed_5',
    tierMin: 5,
    tierMax: 5,
    manaCost: 60,
    damageMult: 16.0,
    castTime: 5.0,
  };
  assert.equal(spellManaCostAtTier(fixed5, 5), 60);
  assert.equal(spellDamage(fixed5, 0, 1, 0, 5), SPELL_POWER * 16.0);
  assert.equal(spellCastTimeAtTier(fixed5, 5), 5.0);

  // SpellCaster spends tier-scaled mana when casting Hỏa Cầu at tier 3
  const c = new SpellCaster(['hoa_cau'], 100);
  c.press(0, 3);
  const evs = c.update(0);
  assert.equal(evs[0].type, 'cast');
  assert.equal((evs[0] as { tier: number }).tier, 3);
  near(c.mana, 100 - 8 * 3, 1e-9, 'mana after tier-3 Hỏa Cầu');
});

test('Lưu Tinh Hỏa (cast): full chant then release fires, spends mana only on release, starts cooldown', () => {
  const c = new SpellCaster(['luu_tinh_hoa'], 100);
  assert.equal(SPELL_BOOK.luu_tinh_hoa.activation, 'cast');
  assert.equal(SPELL_BOOK.luu_tinh_hoa.moveScale, 0.2);
  c.press(0);
  const startEvs = c.update(0);
  assert.equal(count(startEvs, 'castStart'), 1);
  assert.equal(c.isChanting, true);
  assert.equal(c.castReady, false);
  // Mana is NOT spent while chanting
  assert.equal(c.mana, 100);
  assert.equal(c.cooldownLeft(0), 0);

  // Advance half-way (0.8s < 1.6s): still chanting, not ready
  run(c, 0.8);
  assert.equal(c.isChanting, true);
  assert.equal(c.castReady, false);
  assert.equal(c.mana, 100);

  // Advance past full cast time (total ~1.7s): becomes ready but waits for release (no auto-fire)
  const readyEvs = run(c, 0.9);
  assert.equal(count(readyEvs, 'castReady'), 1);
  assert.equal(count(readyEvs, 'cast'), 0);
  assert.equal(c.castReady, true);
  assert.equal(c.mana, 100);

  // Release fires the spell, spends tier-3 mana (12 * 3 = 36), and starts 16s cooldown
  c.release(0);
  const fireEvs = c.update(0);
  assert.equal(count(fireEvs, 'cast'), 1);
  assert.equal((fireEvs[0] as { tier: number }).tier, 3);
  assert.equal(c.isChanting, false);
  near(c.mana, 100 - 36, 1e-9, 'mana spent on release');
  near(c.cooldownLeft(0), SPELL_BOOK.luu_tinh_hoa.cooldown, 1e-9, 'cooldown after cast');
});

test('Cast spell: releasing early cancels with 0 mana lost and 0 cooldown', () => {
  const c = new SpellCaster(['luu_tinh_hoa'], 100);
  c.press(0);
  run(c, 0.7);
  c.release(0);
  const evs = c.update(0);
  const cancel = evs.find((e) => e.type === 'castCancel') as { reason: string } | undefined;
  assert.equal(cancel?.reason, 'released_early');
  assert.equal(count(evs, 'cast'), 0);
  assert.equal(c.isChanting, false);
  assert.equal(c.mana, 100);
  assert.equal(c.cooldownLeft(0), 0);
});

test('Cast spell: interrupt (hit/stun) cancels chant with 0 mana lost and 0 cooldown', () => {
  const c = new SpellCaster(['luu_tinh_hoa'], 100);
  c.press(0);
  run(c, 1.0);
  c.interrupt();
  const evs = c.update(0);
  const cancel = evs.find((e) => e.type === 'castCancel') as { reason: string } | undefined;
  assert.equal(cancel?.reason, 'interrupted');
  assert.equal(count(evs, 'cast'), 0);
  assert.equal(c.isChanting, false);
  assert.equal(c.mana, 100);
  assert.equal(c.cooldownLeft(0), 0);
});

test('Cast spell: not enough mana blocks starting the chant; castSpeed shortens cast time', () => {
  const low = new SpellCaster(['luu_tinh_hoa'], 100);
  low.mana = 35; // needs 12 * 3 = 36 MP at tier 3
  assert.equal(low.check(0), 'no_mana');
  low.press(0);
  const evs = low.update(0);
  assert.equal((evs[0] as { reason: string }).reason, 'no_mana');
  assert.equal(low.isChanting, false);
  assert.equal(low.mana, 35);

  const fast = new SpellCaster(['luu_tinh_hoa'], 100);
  fast.setCastSpeed(1.25); // 1.6 / 1.25 = 1.28s
  fast.press(0);
  near(fast.castDuration, 1.28, 1e-9, 'castSpeed shortens castDuration');
  run(fast, 1.3);
  assert.equal(fast.castReady, true);
});

test('Lưu Tinh Hỏa at tier 6 has cast time 2.8s per Excel formula 1.6 × (1 + 0.25 × (6 − 3))', () => {
  near(spellCastTimeAtTier(SPELL_RULES.luu_tinh_hoa, 6), 2.8, 1e-9, 'tier-6 cast time helper');
  const c = new SpellCaster(['luu_tinh_hoa'], 200);
  c.press(0, 6);
  near(c.castDuration, 2.8, 1e-9, 'SpellCaster tier-6 castDuration');
  run(c, 2.7);
  assert.equal(c.castReady, false);
  run(c, 0.15);
  assert.equal(c.castReady, true);
  c.release(0);
  const evs = c.update(0);
  assert.equal(count(evs, 'cast'), 1);
  assert.equal((evs[0] as { tier: number }).tier, 6);
  near(c.mana, 200 - 12 * 6, 1e-9, 'tier-6 mana spent on release');
});

test('Spell bar config supports 5-slot (default) and 7-slot (Q E R T F G V) loadouts without key conflicts', () => {
  assert.equal(SPELL_BAR_CONFIG.slotCount, 5);
  assert.deepEqual(getSpellKeys(5), ['KeyQ', 'KeyE', 'KeyR', 'KeyT', 'KeyF']);
  assert.deepEqual(getSpellKeys(7), ['KeyQ', 'KeyE', 'KeyR', 'KeyT', 'KeyF', 'KeyG', 'KeyV']);

  const reserved = new Set(['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'KeyI', 'KeyM', 'KeyC', 'KeyH', 'Tab']);
  for (const key of getSpellKeys(7)) assert.ok(!reserved.has(key), `slot key ${key} collides with reserved key`);

  const loadout5 = createLoadout(SPELL_BAR_CONFIG.defaultLoadout, 5);
  assert.equal(loadout5.length, 5);
  assert.equal(loadout5[4], 'luu_tinh_hoa');
  const c5 = new SpellCaster(loadout5, 100);
  assert.equal(c5.slots.length, 5);

  const loadout7 = createLoadout(['hoa_cau', 'ma_luc_dan', 'phun_lua', 'dom_lua', 'luu_tinh_hoa', 'hoa_cau', 'ma_luc_dan'], 7);
  assert.equal(loadout7.length, 7);
  const c7 = new SpellCaster(loadout7, 100);
  assert.equal(c7.slots.length, 7);
  c7.press(5);
  c7.press(6);
  const evs = c7.update(0);
  assert.equal(count(evs, 'cast'), 2);
  near(c7.mana, 100 - 8 - 5, 1e-9, 'slots 6 & 7 fire and spend mana');
});

test('SpellRule contains zero display fields and every rule has matching SpellPresentation', () => {
  const displayKeys = ['name', 'color', 'description'];
  for (const [id, rule] of Object.entries(SPELL_RULES)) {
    for (const key of displayKeys) {
      assert.equal(key in rule, false, `SPELL_RULES.${id} must not contain display key "${key}"`);
    }
    const pres = SPELL_PRESENTATION[id];
    assert.ok(pres, `missing SPELL_PRESENTATION for ${id}`);
    assert.equal(pres.id, id);
    assert.ok(pres.name.length > 0 && pres.description.length > 0 && Number.isFinite(pres.color));
  }
});

const target = (x: number, z: number): CombatTarget => ({ id: 't', x, z, radius: 0.4, alive: true });
const proj = (speed: number, range: number, radius: number): ProjectileState => ({ x: 0, z: 0, dirX: 0, dirZ: 1, speed, traveled: 0, range, radius });

test('Projectile hits a target straight ahead', () => {
  const p = proj(17, 28, 0.35);
  const t = target(0, 10);
  let hit: CombatTarget | null = null;
  for (let i = 0; i < 120 && !hit; i++) hit = stepProjectile(p, 1 / 60, [t], () => false).hit;
  assert.equal(hit, t);
  assert.ok(p.z > 9 && p.z < 10.2, `z ${p.z}`);
});

test('Fast bolt does not tunnel through a target on a huge time step', () => {
  const p = proj(40, 32, 0.22);
  const t = target(0, 6);
  const step = stepProjectile(p, 0.5, [t], () => false); // 20 m in one frame
  assert.equal(step.hit, t);
});

test('Projectile stops at a wall and at max range', () => {
  const wall = stepProjectile(proj(17, 28, 0.3), 1, [], (_x, z) => z > 8);
  assert.equal(wall.blocked, true);
  const far = stepProjectile(proj(17, 28, 0.3), 5, [], () => false);
  assert.equal(far.expired, true);
});

test('Projectile ignores dead targets and misses off-axis targets', () => {
  const dead = { ...target(0, 5), alive: false };
  const off = target(3, 5);
  const step = stepProjectile(proj(17, 28, 0.35), 2, [dead, off], () => false);
  assert.equal(step.hit, null);
});

test('Splash radius picks up neighbours by body surface', () => {
  const list = [target(0, 0), target(1.9, 0), target(3.5, 0)];
  assert.equal(targetsInRadius(0, 0, 1.7, list).length, 2);
});

// --- 3D combat (multi-layer world) ---
const body3 = (x: number, y: number, z: number): CombatTarget => ({ id: 'b', x, y, z, height: 1.75, radius: 0.4, alive: true });
const proj3 = (y: number, dirY: number): ProjectileState => {
  const h = Math.sqrt(1 - dirY * dirY);
  return { x: 0, y, z: 0, dirX: 0, dirY, dirZ: h, speed: 17, traveled: 0, range: 28, radius: 0.35 };
};

test('A shot aimed down from a ledge hits a body below; a level shot passes over its head', () => {
  const t = body3(0, 0, 12); // chest at 1.05 m, shooter's hand 8 m higher
  const dy = 1.05 - 9.3;
  const dirY = dy / Math.hypot(12, dy);
  const down = stepProjectile(proj3(9.3, dirY), 2, [t], () => false);
  assert.equal(down.hit, t);
  const level = stepProjectile(proj3(9.3, 0), 2, [t], () => false);
  assert.equal(level.hit, null);
});

test('Splash measured in 3D: a blast on a platform does not reach a body 8 m below', () => {
  const below = body3(0, 0, 0);
  assert.equal(targetsInRadius(0, 0, 1.7, [below], 9).length, 0);
  assert.equal(targetsInRadius(0, 0, 1.7, [below], 1).length, 1);
});

test('Melee needs the bodies to overlap in height; an aimed cone follows its pitch', () => {
  const ground = body3(0, 0, 0);
  const ledge = body3(0, 8, 1.5);
  assert.equal(isHit(ground, 0, { range: 2.6, arc: Math.PI * 0.75 }, ledge), false);
  assert.equal(isHit(ground, 0, { range: 2.6, arc: Math.PI * 0.75 }, body3(0, 0.4, 1.5)), true);
  const far = body3(0, 0, 5);
  const fromLedge = body3(0, 4, 0);
  assert.equal(isHit(fromLedge, 0, { range: 7, arc: Math.PI * 0.3, pitch: 0 }, far), false);
  assert.equal(isHit(fromLedge, 0, { range: 7, arc: Math.PI * 0.3, pitch: -0.7 }, far), true);
});

// --- SpellSim headless tests (multi-caster, splash, stream, burn, blocked, PvP off by default) ---

function makeDamageable(id: string, kind: 'monster' | 'player', x: number, z: number, def = 0, hp = 200): Damageable {
  return {
    id,
    kind,
    x,
    y: 0,
    z,
    radius: 0.45,
    height: 1.75,
    alive: true,
    defense: def,
    reduction: 0,
    vitals: { hp, maxHp: hp },
  };
}

test('SpellSim: projectile direct + splash + burn DoT with attackerId, blocked hit skips burn', () => {
  const sim = new SpellSim(777);
  const softDirect = makeDamageable('m_direct', 'monster', 0, 5, 0, 200);
  const softSplash = makeDamageable('m_splash', 'monster', 1.2, 5, 0, 200);
  const tankSplash = makeDamageable('m_tank', 'monster', -1.2, 5, 9999, 200);
  const env = { targets: [softDirect, softSplash, tankSplash], colliderAt: () => false };

  const ctx: SpellCastContext = {
    casterId: 'player_1',
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
    pitch: 0,
    attackerStats: DEFAULT_SPELL_ATTACKER_STATS,
  };

  const spawnEvs = sim.handleCastEvent({ type: 'cast', slot: 0, spell: SPELL_BOOK.hoa_cau, tier: 1 }, ctx, env);
  assert.equal(spawnEvs.length, 1);
  assert.equal(spawnEvs[0].type, 'spellProjectileSpawned');

  // Step until impact (~0.3s at 17 m/s over ~4.5 m)
  const hitEvs: SpellSimEvent[] = [];
  for (let i = 0; i < 20; i++) hitEvs.push(...sim.step(0.05, env));

  const directHit = hitEvs.find((e) => e.type === 'spellHit' && e.targetId === 'm_direct');
  const splashHit = hitEvs.find((e) => e.type === 'spellHit' && e.targetId === 'm_splash');
  const tankHit = hitEvs.find((e) => e.type === 'spellHit' && e.targetId === 'm_tank');
  assert.ok(directHit && directHit.type === 'spellHit' && !directHit.blocked && directHit.damage > 0 && directHit.attackerId === 'player_1');
  assert.ok(splashHit && splashHit.type === 'spellHit' && !splashHit.blocked && splashHit.mode === 'splash' && splashHit.damage > 0);
  assert.ok(tankHit && tankHit.type === 'spellHit' && tankHit.blocked && tankHit.damage === 0 && tankHit.knockback === 0);

  // Blocked target must NOT be burning; soft targets must burn and tick DoT bypassing DEF
  assert.equal(sim.burning.has('m_direct'), true);
  assert.equal(sim.burning.has('m_splash'), true);
  assert.equal(sim.burning.has('m_tank'), false, 'blocked hit must not ignite burn');

  const burnEvs: SpellSimEvent[] = [];
  for (let i = 0; i < 15; i++) burnEvs.push(...sim.step(0.05, env));
  assert.ok(
    burnEvs.some((e) => e.type === 'spellHit' && e.mode === 'burn' && e.targetId === 'm_direct' && e.attackerId === 'player_1' && e.damage > 0),
    'burn DoT should emit spellHit with original attackerId',
  );
});

test('SpellSim: simultaneous multi-caster flame streams + PvP disabled by default and opt-in when enabled', () => {
  const sim = new SpellSim(999);
  const p1 = makeDamageable('player_1', 'player', 0, 0, 0, 200);
  const p2 = makeDamageable('player_2', 'player', 0, 3, 0, 200);
  const monA = makeDamageable('mon_a', 'monster', 0, 3.5, 0, 200);
  const monB = makeDamageable('mon_b', 'monster', 10, 3.5, 0, 200);

  const ctx1: SpellCastContext = { casterId: 'player_1', x: 0, y: 0, z: 0, yaw: 0, pitch: 0, attackerStats: DEFAULT_SPELL_ATTACKER_STATS };
  const ctx2: SpellCastContext = { casterId: 'player_2', x: 10, y: 0, z: 0, yaw: 0, pitch: 0, attackerStats: DEFAULT_SPELL_ATTACKER_STATS };

  const envPvpOff = { targets: [p1, p2, monA, monB], colliderAt: () => false };
  sim.handleCastEvent({ type: 'holdStart', slot: 2, spell: SPELL_BOOK.phun_lua, tier: 1 }, ctx1, envPvpOff);
  sim.handleCastEvent({ type: 'holdStart', slot: 2, spell: SPELL_BOOK.phun_lua, tier: 1 }, ctx2, envPvpOff);
  assert.equal(sim.isStreaming('player_1'), true);
  assert.equal(sim.isStreaming('player_2'), true);

  const evs1 = sim.handleCastEvent({ type: 'holdTick', slot: 2, spell: SPELL_BOOK.phun_lua, tier: 1 }, ctx1, envPvpOff);
  const evs2 = sim.handleCastEvent({ type: 'holdTick', slot: 2, spell: SPELL_BOOK.phun_lua, tier: 1 }, ctx2, envPvpOff);
  assert.ok(evs1.some((e) => e.type === 'spellHit' && e.attackerId === 'player_1' && e.targetId === 'mon_a'));
  assert.ok(!evs1.some((e) => e.type === 'spellHit' && e.targetId === 'player_2'), 'PvP off by default: stream must not hit player_2');
  assert.ok(evs2.some((e) => e.type === 'spellHit' && e.attackerId === 'player_2' && e.targetId === 'mon_b'));

  // With PvP enabled, player_1 stream hits player_2 (and never self)
  const envPvpOn = { targets: [p1, p2, monA, monB], colliderAt: () => false, pvpEnabled: true };
  const evsPvp = sim.handleCastEvent({ type: 'holdTick', slot: 2, spell: SPELL_BOOK.phun_lua, tier: 1 }, ctx1, envPvpOn);
  assert.ok(evsPvp.some((e) => e.type === 'spellHit' && e.attackerId === 'player_1' && e.targetId === 'player_2'), 'PvP enabled: stream hits player_2');
  assert.ok(!evsPvp.some((e) => e.type === 'spellHit' && e.targetId === 'player_1'), 'never self-hit');

  // Identical seeds + actions produce identical SpellSim stateHash
  const simCopy = new SpellSim(999);
  simCopy.handleCastEvent({ type: 'holdStart', slot: 2, spell: SPELL_BOOK.phun_lua, tier: 1 }, ctx1, envPvpOff);
  simCopy.handleCastEvent({ type: 'holdStart', slot: 2, spell: SPELL_BOOK.phun_lua, tier: 1 }, ctx2, envPvpOff);
  simCopy.handleCastEvent({ type: 'holdTick', slot: 2, spell: SPELL_BOOK.phun_lua, tier: 1 }, ctx1, envPvpOff);
  simCopy.handleCastEvent({ type: 'holdTick', slot: 2, spell: SPELL_BOOK.phun_lua, tier: 1 }, ctx2, envPvpOff);
  simCopy.handleCastEvent({ type: 'holdTick', slot: 2, spell: SPELL_BOOK.phun_lua, tier: 1 }, ctx1, envPvpOn);
  assert.equal(sim.stateHash(), simCopy.stateHash(), 'SpellSim stateHash must be deterministic');
});

console.log(`\n${passed} tests passed`);
