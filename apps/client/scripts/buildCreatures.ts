/** Builds rigged creature models into `apps/client/public/assets/creatures/` (`npm run build:creatures -- [--draft] [id…]`). */
import { mkdirSync, writeFileSync } from 'node:fs';
import { MeshoptSimplifier } from 'meshoptimizer';
import { bake, type CreatureSource } from './lib/creature/bake.ts';

const OUT = 'apps/client/public/assets/creatures';
const SOURCES: Readonly<Record<string, () => Promise<CreatureSource>>> = {
  giant_rat: async () => (await import('./creatures/giantRat.ts')).giantRat,
  giant_spider: async () => (await import('./creatures/giantSpider.ts')).giantSpider,
  spider_queen: async () => (await import('./creatures/spiderQueen.ts')).spiderQueen,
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
  giant_insect: async () => (await import('./creatures/giantInsect.ts')).giantInsect,
  mandragora: async () => (await import('./creatures/mandragora.ts')).mandragora,
  minor_spirit: async () => (await import('./creatures/minorSpirit.ts')).minorSpirit,
  satyr: async () => (await import('./creatures/satyr.ts')).satyr,
  lesser_tanuki: async () => (await import('./creatures/lesserTanuki.ts')).lesserTanuki,
  centaur_chien_binh: async () => (await import('./creatures/centaur.ts')).centaur,
  lesser_ogre: async () => (await import('./creatures/lesserOgre.ts')).lesserOgre,
  gargoyle_2: async () => (await import('./creatures/gargoyleElder.ts')).gargoyleElder,
  cyclops: async () => (await import('./creatures/cyclops.ts')).cyclops,
  imp: async () => (await import('./creatures/imp.ts')).lesserImp,
  greater_imp: async () => (await import('./creatures/imp.ts')).greaterImp,
  dire_beast: async () => (await import('./creatures/direBeast.ts')).direBeast,
  manticore: async () => (await import('./creatures/manticore.ts')).manticore,
  hellhound: async () => (await import('./creatures/hellhound.ts')).hellhound,
  orc_chieftain: async () => (await import('./creatures/orcChieftain.ts')).orcChieftain,
  chimera: async () => (await import('./creatures/chimera.ts')).chimera,
  cerberus: async () => (await import('./creatures/cerberus.ts')).cerberus,
  lesser_devil: async () => (await import('./creatures/lesserDevil.ts')).lesserDevil,
  lesser_merfolk: async () => (await import('./creatures/merfolk.ts')).merfolk,
  cockatrice: async () => (await import('./creatures/cockatrice.ts')).cockatrice,
  giant_squid: async () => (await import('./creatures/giantSquid.ts')).giantSquid,
  basilisk: async () => (await import('./creatures/basilisk.ts')).basilisk,
  tiamat: async () => (await import('./creatures/tiamat.ts')).tiamat,
  mengzhang: async () => (await import('./creatures/mengzhang.ts')).mengzhang,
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
