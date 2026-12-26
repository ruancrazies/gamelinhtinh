/**
 * The boss of the Wild Maze over real sockets with stored characters (`npm run qa:boss`): the gates close for everybody,
 * the kill leaves one share per fighter, and asking twice, from afar or without having fought gets nothing.
 */
import assert from 'node:assert/strict';
import { BOSS_ARENAS, GatedColliders, inArena } from '../../../packages/shared/src/bossArena.ts';
import { ColliderGrid } from '../../../packages/shared/src/collision.ts';
import { DEFAULT_SEED } from '../../../packages/shared/src/constants.ts';
import { toWorld } from '../../../packages/shared/src/structures.ts';
import { getWalkableSurfaceHeight } from '../../../packages/shared/src/terrainMath.ts';
import { buildWorldColliders } from '../../../packages/shared/src/worldQueries.ts';
import { loadBakedTerrainNode } from '../../../packages/shared/scripts/terrainNodeLoader.ts';
import { startApp } from '../src/app.ts';
import { connect, IDLE, newCharacter, sleep, suite, testDatabase, until, yawTo } from './lib/onlineHarness.ts';

loadBakedTerrainNode();
const { test, done } = suite('Boss room QA');
const db = await testDatabase();
const app = await startApp({
  colliders: new ColliderGrid(buildWorldColliders(DEFAULT_SEED)), databaseUrl: db.url,
  config: { port: 0, maxPlayers: 8, worldEvents: false, encounterChance: 100 },
});
const { server } = app;
const sim = server.world.monsters;
const arena = BOSS_ARENAS[0];
const pose = { x: arena.plan.site.site.x, y: 0, z: arena.plan.site.site.z, ry: arena.plan.site.ry };
const spot = (lx: number, lz: number): { x: number; z: number } => toWorld(pose, lx, lz);

type Player = Awaited<ReturnType<typeof connect>>;
const put = (p: Player, at: { x: number; z: number }): void => {
  p.entry.sim.spawnAt(at.x, at.z, 0);
  p.entry.sim.vitals.hp = p.entry.sim.vitals.maxHp = 1e9;
};
const boss = () => sim.monsters.find((m) => m.arena === arena && m.alive)!;

const a = await connect(app, { login: await newCharacter(app, 'Kiếm Khách') });
const b = await connect(app, { login: await newCharacter(app, 'Thầy Thuốc') });
const c = await connect(app, { login: await newCharacter(app, 'Kẻ Đến Muộn') });
// nobody in the room yet: everything moves in
for (const p of [a, b, c]) {
  // strong enough to get through the queen's armour; nothing here is about surviving
  p.entry.sim.gainExperience(1e9);
  put(p, spot(0, 12));
}
await until('the queen at home', () => boss() !== undefined);
for (const m of sim.monsters) if (m.den >= 0 && m !== boss()) m.vitals.hp = 0.5;

const fighters = [a, b];
/** Keeps the fighters on their feet; the fight itself is not what is tested. */
const nurse = setInterval(() => fighters.forEach((p) => (p.entry.sim.vitals.hp = p.entry.sim.vitals.maxHp)), 30);

await test('The gates close behind the fighters and both sides see it', async () => {
  const q = boss();
  put(a, { x: q.x + 3, z: q.z });
  put(b, spot(4, -96));
  put(c, spot(21, -81));
  await until('closed', () => sim.isSealed(0), 9000);
  await until('told', () => [a, c].every((p) => (p.bot.latestSnapshot?.monsters.find((m) => m.id === q.id)?.fight ?? 0) === 1));
  // the prediction of a client closes the same gates from that field alone
  const gates = new GatedColliders({ resolveHorizontal: () => {} });
  gates.closed.add(0);
  const g = arena.gates[0];
  const at = { x: g.x + g.nx * 0.1, y: getWalkableSurfaceHeight(g.x, g.z, DEFAULT_SEED), z: g.z + g.nz * 0.1 };
  gates.resolveHorizontal(at, 0.35, 1.7);
  assert.ok((at.x - g.x) * g.nx + (at.z - g.z) * g.nz > 1);
  // latecomers run against the web
  for (let i = 0; i < 90; i++) {
    c.bot.sendInput({ ...IDLE, sprint: true, moveZ: -1, camYaw: yawTo(c.entry.sim, arena.chest) });
    await sleep(16);
  }
  assert.ok(!inArena(arena, c.entry.sim.x, c.entry.sim.z), 'walked through a closed gate');
});

await test('Attacks are announced, the second stage is called out', async () => {
  await until('telegraph', () => a.bot.eventsOf('bossTelegraph').length > 0, 12_000);
  boss().vitals.hp = Math.floor(boss().vitals.maxHp * 0.5) + 1;
  await until('second stage', () => {
    a.bot.sendInput({ ...IDLE, camYaw: yawTo(a.entry.sim, boss()), attackPressed: true, attackReleased: true });
    if (Math.hypot(a.entry.sim.x - boss().x, a.entry.sim.z - boss().z) > 3.6) put(a, { x: boss().x + 2.6, z: boss().z });
    return b.bot.eventsOf('bossPhase').length > 0;
  }, 12_000);
  await until('stage in snapshots', () => (a.bot.latestSnapshot?.monsters.find((m) => m.id === boss().id)?.fight ?? 0) === 2);
});

await test('The kill leaves a chest for the fighter and the healer, not for the latecomer', async () => {
  const q = boss();
  await until('slain', () => {
    if (q.alive && q.invulnLeft <= 0) q.vitals.hp = 1;
    if (q.alive && Math.hypot(a.entry.sim.x - q.x, a.entry.sim.z - q.z) > 3.6) put(a, { x: q.x + 2.6, z: q.z });
    a.bot.sendInput({ ...IDLE, camYaw: yawTo(a.entry.sim, q), attackPressed: true, attackReleased: true });
    return !q.alive;
  }, 15_000);
  await until('chest', () => fighters.every((p) => p.bot.eventsOf('chestAppeared').length === 1));
  assert.equal(c.bot.eventsOf('chestAppeared').length, 0);
  assert.equal(sim.isSealed(0), false);
});

await test('Each fighter gets one share; asking again, from afar or as an outsider is refused', async () => {
  const { chestId } = a.bot.eventsOf('chestAppeared')[0];
  const refusals = (p: Player): string[] => p.bot.eventsOf('error').filter((e) => e.code === 'action_failed').map((e) => e.message);
  const chestLoot = (p: Player) => p.bot.eventsOf('lootGained').filter((e) => e.source === 'chest');
  put(a, spot(-12, -96));
  a.bot.act({ kind: 'openChest', chestId });
  await until('too far', () => refusals(a).some((m) => /xa/.test(m)));
  for (const p of [a, b, c]) put(p, { x: arena.chest.x + 1, z: arena.chest.z });
  c.bot.act({ kind: 'openChest', chestId });
  await until('outsider refused', () => refusals(c).some((m) => /góp sức/.test(m)));
  a.bot.act({ kind: 'openChest', chestId });
  a.bot.act({ kind: 'openChest', chestId });
  await until('second try refused', () => refusals(a).some((m) => /đã nhận/.test(m)));
  await until('loot', () => chestLoot(a).length === 1);
  await until('a map under the loot', () => a.bot.eventsOf('questFound').some((e) => e.quest.objective.kind === 'visit'));
  b.bot.act({ kind: 'openChest', chestId });
  await until('loot of the healer', () => chestLoot(b).length === 1);
  await server.queue.drain();
  for (const p of fighters) {
    const r = await app.db!.query<{ n: number }>(`select count(*)::int as n from event_log where kind = 'loot' and character_id = $1 and data->>'source' = 'chest'`, [p.entry.owner!.characterId]);
    assert.equal(r.rows[0].n, 1, 'one share in the log');
  }
  a.bot.act({ kind: 'openChest', chestId });
  await until('gone', () => refusals(a).some((m) => /biến mất/.test(m)));
  assert.equal(chestLoot(a).length, 1);
});

clearInterval(nurse);
for (const p of [a, b, c]) p.bot.disconnect();
await app.stop();
db.cleanUp();
done();
