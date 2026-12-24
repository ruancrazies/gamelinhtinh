/** Builds rigged creature models into `apps/client/public/assets/creatures/` (`npm run build:creatures -- [--draft] [id…]`). */
import { mkdirSync, writeFileSync } from 'node:fs';
import { MeshoptSimplifier } from 'meshoptimizer';
import { bake, type CreatureSource } from './lib/creature/bake.ts';

const OUT = 'apps/client/public/assets/creatures';
const SOURCES: Readonly<Record<string, () => Promise<CreatureSource>>> = {
  giant_rat: async () => (await import('./creatures/giantRat.ts')).giantRat,
  giant_spider: async () => (await import('./creatures/giantSpider.ts')).giantSpider,
  slime: async () => (await import('./creatures/slime.ts')).slime,
  ghoul: async () => (await import('./creatures/ghoul.ts')).ghoul,
  zombie: async () => (await import('./creatures/zombie.ts')).zombie,
  skeleton: async () => (await import('./creatures/skeleton.ts')).skeleton,
  kobold: async () => (await import('./creatures/kobold.ts')).kobold,
  gargoyle: async () => (await import('./creatures/gargoyle.ts')).gargoyle,
  mimic: async () => (await import('./creatures/mimic.ts')).mimic,
  dire_wolf: async () => (await import('./creatures/direWolf.ts')).direWolf,
  dire_wolf_2: async () => (await import('./creatures/direWolf.ts')).direWolf2,
  giant_bear: async () => (await import('./creatures/giantBear.ts')).giantBear,
  giant_boar: async () => (await import('./creatures/giantBoar.ts')).giantBoar,
  killer_bee: async () => (await import('./creatures/killerBee.ts')).killerBee,
};

await MeshoptSimplifier.ready;
mkdirSync(OUT, { recursive: true });
const draft = process.argv.includes('--draft'); // quarter-size texture, for looking at shapes
const wanted = process.argv.slice(2).filter((a) => !a.startsWith('--'));
for (const [id, load] of Object.entries(SOURCES)) {
  if (wanted.length && !wanted.includes(id)) continue;
  const t0 = Date.now();
  const source = await load();
  const r = await bake(draft ? { ...source, textureSize: 512 } : source);
  writeFileSync(`${OUT}/${id}.glb`, r.glb);
  console.log(`${id}: ${r.triangles} tam giác (xa ${r.farTriangles}), ${r.drawCalls} lệnh vẽ, cao ${r.height.toFixed(2)} m, ${r.texelsPerMetre} điểm ảnh/m, ${(r.glb.length / 1024).toFixed(0)} KB (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
}
