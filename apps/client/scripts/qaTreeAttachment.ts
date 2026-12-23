/**
 * Region [2] tree structure check: every leaf card must be rooted on a real branch of the same LOD mesh (never on the bare
 * trunk, never floating) and every branch must start on its parent limb.
 *
 *   tsx apps/client/scripts/qaTreeAttachment.ts
 */
import * as THREE from 'three';
import { TREE_SPECIES_INFO, buildForestTree, type TreeAttachmentInfo, type TreeLod, type TreeSpecies } from '../src/world/ForestTreeBuilder';

type Seg = TreeAttachmentInfo['limbs'][number];

/** Distance from `p` to the limb surface (negative = inside the wood). */
function surfaceDist(p: THREE.Vector3, s: Seg): number {
  const ab = s.b.clone().sub(s.a);
  const t = Math.max(0, Math.min(1, p.clone().sub(s.a).dot(ab) / Math.max(1e-9, ab.lengthSq())));
  return p.distanceTo(s.a.clone().addScaledVector(ab, t)) - (s.ra + (s.rb - s.ra) * t);
}

let failures = 0;
for (const sp of Object.keys(TREE_SPECIES_INFO) as TreeSpecies[]) {
  const tree = buildForestTree(sp);
  for (const lod of ['near', 'mid'] as TreeLod[]) {
    const { limbs, cardRoots } = tree.attachment[lod];
    const branches = limbs.filter((l) => l.depth > 0);
    const trunk = limbs.filter((l) => l.depth === 0);
    let worst = -Infinity;
    let floating = 0;
    let onTrunk = 0;
    for (const c of cardRoots) {
      const d = Math.min(...branches.map((l) => surfaceDist(c.p, l)));
      worst = Math.max(worst, d);
      if (d > 0.005) floating++;
      if (c.depth === 0 || Math.min(...trunk.map((l) => surfaceDist(c.p, l))) < 0.10) onTrunk++;
    }
    let detached = 0;
    branches.forEach((l) => {
      const ok = limbs.some((q) => q !== l && q.depth <= l.depth && surfaceDist(l.a, q) < 0.03);
      if (!ok) detached++;
    });
    const tris = (g: THREE.BufferGeometry) => g.index!.count / 3;
    // Palm fronds do grow from the trunk top; every other species must carry its leaves on branches
    const ok = floating === 0 && (onTrunk === 0 || sp === 'palm') && detached === 0;
    if (!ok) failures++;
    console.log(
      `${sp.padEnd(10)} ${lod.padEnd(4)} cards=${String(cardRoots.length).padStart(3)} floating=${floating} onTrunk=${onTrunk} detachedLimbs=${detached} `
      + `maxGap=${(worst * 100).toFixed(1)}cm | tris wood=${tris(tree.trunk[lod])} leaves=${tris(tree.canopy[lod])} ${ok ? 'PASS' : 'FAIL'}`,
    );
  }
}
process.exit(failures ? 1 : 0);
