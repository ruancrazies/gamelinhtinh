/**
 * Phase 4A Stage 1 — Authored Procedural Botanical & Geological Assets + PBR Wind Shaders.
 *
 * Supplies GPU-instanced geometries & PBR materials for:
 * - Region [11] Red-Earth Steppe: 3 sculpted stratified rock formation variants (3 LODs each),
 *   2 sculpted angular boulders (2 LODs), thorny dry steppe shrubs, 3-height dry grass tufts,
 *   and weathered dead branches.
 * - Region [2] World-Tree Forest: 3 pipe-model branching tree species (Ancient Elven Oak,
 *   Woodland Silver-Birch/Willow, Elder World-Tree Giant) x 3 area-conserving structural LODs
 *   with CC0 KTX2 bark & crown-blended leaf clusters, plus understory (ferns, woodland grass,
 *   fallen mossy logs, mushroom clusters, and leaf-litter ground decals).
 *
 * All wind motion runs purely in the vertex shader (zero CPU per-instance animation), pinned at
 * root/petiole via vertex flex weights (never worldPos.y), mirrored in `customDepthMaterial` so
 * shadows stay locked, and synchronized with `qaFixedTime` under `freeze=1`.
 */
import * as THREE from 'three';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import type { SharedTerrainPbrUniforms } from '../render/PbrTerrainMaterials';
import {
  ATLAS2_REED, ATLAS2_SEDGE, ATLAS2_TARO, ATLAS3_SEA_FAN, ATLAS_BIRCH, ATLAS_FERN, ATLAS_OAK, ATLAS_STEPPE_GRASS, ATLAS_STEPPE_SCRUB, ATLAS_WOOD_GRASS,
  addTaperedTube, createBuilder, finalizeBuilder, mulberry32,
  type AtlasRect, type RawMeshBuilder,
} from './FoliageMeshUtils';
import { buildCactus, buildCoral, type TwoLod } from './DesertAndReefBuilders';
import { TREE_SPECIES_INFO, buildForestTree, type ForestTreeGeos, type TreeSpecies } from './ForestTreeBuilder';
import { CROWN_RIM_NORMAL_GLSL, CROWN_TINT_GLSL, QA_TREE_MASK_GLSL, TreeImposterSystem, applyCrownLighting } from './TreeImposters';

export type PropLod = 'near' | 'mid' | 'far';

export interface FoliageAssetPack {
  readonly windUniforms: {
    uWindTime: { value: number };
    uWindStrength: { value: number };
    uSunDir: { value: THREE.Vector3 };
    uImposterFade: { value: THREE.Vector2 };
  };
  // Materials
  readonly rockFormationMat: THREE.MeshStandardMaterial;
  readonly barkOakMat: THREE.MeshStandardMaterial;
  readonly barkBirchMat: THREE.MeshStandardMaterial;
  readonly barkDeadWoodMat: THREE.MeshStandardMaterial;
  /** Hero / mid canopy per leaf atlas (0 = woodland set 1, 1 = wet-forest set 2, 2 = dryland set 3). */
  readonly canopyMats: readonly THREE.MeshStandardMaterial[];
  readonly canopyMidMats: readonly THREE.MeshStandardMaterial[];
  /** Leafy shrubs of open country (visible much further than forest understory). */
  readonly leafShrubMat: THREE.MeshStandardMaterial;
  readonly cactusMat: THREE.MeshStandardMaterial;
  readonly coralMat: THREE.MeshStandardMaterial;
  readonly seaFanMat: THREE.MeshStandardMaterial;
  readonly scrubMat: THREE.MeshStandardMaterial;
  readonly grassMat: THREE.MeshStandardMaterial;
  readonly woodGrassMat: THREE.MeshStandardMaterial;
  /** Reeds, sedge and taro (Stage 2 atlas). */
  readonly wetPlantMat: THREE.MeshStandardMaterial;
  readonly mossBoulderMat: THREE.MeshStandardMaterial;
  /** Highland rock: instance colour = stone tint. */
  readonly stoneMat: THREE.MeshStandardMaterial;
  readonly snowStoneMat: THREE.MeshStandardMaterial;
  readonly iceMat: THREE.MeshStandardMaterial;
  readonly fernMat: THREE.MeshStandardMaterial;
  readonly mushroomMat: THREE.MeshStandardMaterial;
  readonly leafLitterDecalMat: THREE.MeshStandardMaterial;
  // Region [11] geometries
  readonly rockFormations: ReadonlyArray<Record<PropLod, THREE.BufferGeometry>>;
  readonly highlandFormations: ReadonlyArray<Record<PropLod, THREE.BufferGeometry>>;
  readonly iceClusters: ReadonlyArray<Record<PropLod, THREE.BufferGeometry>>;
  readonly boulders: ReadonlyArray<{ near: THREE.BufferGeometry; far: THREE.BufferGeometry }>;
  readonly steppeShrub: { near: THREE.BufferGeometry; far: THREE.BufferGeometry };
  readonly steppeGrass: { short: THREE.BufferGeometry; mid: THREE.BufferGeometry; tall: THREE.BufferGeometry };
  readonly deadBranch: THREE.BufferGeometry;
  // Region [2] geometries
  readonly trees: Record<TreeSpecies, ForestTreeGeos>;
  readonly treeImposters: readonly TreeImposterSystem[];
  readonly leafShrub: Record<TwoLod, THREE.BufferGeometry>;
  readonly cacti: ReadonlyArray<Record<TwoLod, THREE.BufferGeometry>>;
  readonly corals: ReadonlyArray<Record<TwoLod, THREE.BufferGeometry>>;
  readonly seaFan: THREE.BufferGeometry;
  readonly fern: { near: THREE.BufferGeometry; far: THREE.BufferGeometry };
  readonly woodlandGrass: THREE.BufferGeometry;
  readonly fallenLog: THREE.BufferGeometry;
  readonly reed: { near: THREE.BufferGeometry; far: THREE.BufferGeometry };
  readonly sedge: THREE.BufferGeometry;
  readonly taro: { near: THREE.BufferGeometry; far: THREE.BufferGeometry };
  readonly mushroomCluster: THREE.BufferGeometry;
  readonly leafLitterDecal: THREE.BufferGeometry;

  loadTextures(renderer: THREE.WebGLRenderer): Promise<void>;
  getTextureStats(): { ready: boolean; downloadMB: number; gpuVramMB: number; loadTimeMs: number; imposterMB: number };
  dispose(): void;
}

function appendGeometry(
  dst: RawMeshBuilder,
  src: THREE.BufferGeometry,
  colorFn?: (x: number, y: number, z: number, nx: number, ny: number, nz: number) => [number, number, number],
): void {
  const p = src.attributes.position as THREE.BufferAttribute;
  const n = src.attributes.normal as THREE.BufferAttribute;
  const u = src.attributes.uv as THREE.BufferAttribute | undefined;
  const c = src.attributes.color as THREE.BufferAttribute | undefined;
  const base = dst.pos.length / 3;

  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const nx = n ? n.getX(i) : 0, ny = n ? n.getY(i) : 1, nz = n ? n.getZ(i) : 0;
    dst.pos.push(x, y, z);
    dst.norm.push(nx, ny, nz);
    dst.uv.push(u ? u.getX(i) : 0, u ? u.getY(i) : 0);
    if (colorFn) {
      const [cr, cg, cb] = colorFn(x, y, z, nx, ny, nz);
      dst.col.push(cr, cg, cb);
    } else if (c) {
      dst.col.push(c.getX(i), c.getY(i), c.getZ(i));
    } else {
      dst.col.push(1, 1, 1);
    }
  }
  const index = src.index;
  if (index) {
    for (let i = 0; i < index.count; i++) dst.idx.push(base + index.getX(i));
  } else {
    for (let i = 0; i < p.count; i++) dst.idx.push(base + i);
  }
}

// ---------- Region [11]: Sculpted Layered Rock Formations & Boulders ----------
type RockTopStyle = 'crag' | 'broken' | 'table' | 'slanted';

function buildRockColumn(
  dst: RawMeshBuilder,
  height: number,
  baseR: number,
  topR: number,
  radSegs: number,
  hSegs: number,
  offsetX: number,
  offsetZ: number,
  leanX: number,
  leanZ: number,
  seed: number,
  isSkirt = false,
  topStyle: RockTopStyle = 'crag',
  ellipX = 1.0,
  ellipZ = 1.0,
): void {
  const rand = mulberry32(seed);
  const ph1 = rand() * 6.28;
  const ph2 = rand() * 6.28;
  const ph3 = rand() * 6.28;
  const strataFreq = 1.55 + rand() * 0.95;
  const strataPhase = rand() * 6.28;
  const facetCount = 3 + Math.floor(rand() * 3);
  const slantAngle = rand() * Math.PI * 2;
  const baseVert = dst.pos.length / 3;

  const yBottom = isSkirt ? -1.4 : -2.0;
  let lastCx = offsetX + leanX;
  let lastCz = offsetZ + leanZ;
  let lastTopYAvg = height;

  for (let iy = 0; iy <= hSegs; iy++) {
    const t = iy / hSegs; // 0 at bottom, 1 at top
    const y = yBottom + t * (height - yBottom);
    // Natural stepped geological taper tuned per topStyle (mesa table, broken notch, slanted fin, or weathered crag)
    const flare = Math.pow(Math.max(0, 1 - t * 3.0), 2.0) * 0.54;
    const crownTaper =
      topStyle === 'table'
        ? (t > 0.88 ? Math.pow((t - 0.88) / 0.12, 1.4) * 0.14 : 0)
        : topStyle === 'broken'
          ? (t > 0.80 ? Math.pow((t - 0.80) / 0.20, 1.4) * 0.36 : 0)
          : (t > 0.78 ? Math.pow((t - 0.78) / 0.22, 1.5) * 0.56 : 0);
    const strataStep = isSkirt
      ? 0.08 * Math.sin(t * 7.0 + strataPhase)
      : 0.15 * Math.sin(y * strataFreq + strataPhase) + 0.08 * Math.cos(y * strataFreq * 2.25 + ph2);
    const meanR = Math.max(0.14, (baseR * (1 - t) + topR * t) * (1 + flare - crownTaper) * (1 + strataStep));

    const cx = offsetX + leanX * Math.pow(t, 1.32) + Math.sin(t * 3.8 + ph1) * baseR * 0.11 * t;
    const cz = offsetZ + leanZ * Math.pow(t, 1.32) + Math.cos(t * 3.4 + ph2) * baseR * 0.11 * t;
    if (iy === hSegs) {
      lastCx = cx;
      lastCz = cz;
    }

    let ringYSum = 0;
    for (let ix = 0; ix <= radSegs; ix++) {
      const u = ix / radSegs;
      const ang = u * Math.PI * 2;
      // Cleaved angular rock ribs + chipped ledges (never a smooth cone!)
      const rib = Math.abs(Math.sin(ang * facetCount * 0.5 + ph1 + t * 0.85));
      const rib2 = Math.cos(ang * (facetCount + 2) + ph2 - t * 1.35);
      const chip = Math.sin(ang * 7.0 + y * 1.85 + ph3) * 0.085;
      const radialMod = 0.76 + 0.34 * rib + 0.14 * rib2 + chip;
      const topShrink = iy === hSegs ? (topStyle === 'table' ? 0.90 : topStyle === 'broken' ? 0.76 : 0.68) : 1.0;
      const r = meanR * radialMod * topShrink;

      // Top silhouette shaping: sheared diagonal ridge, stepped broken notch, or flat weathered table
      let topModY = 0;
      if (t > 0.60) {
        const topW = (t - 0.60) / 0.40;
        if (topStyle === 'slanted') {
          topModY = Math.cos(ang - slantAngle) * height * 0.16 * topW;
        } else if (topStyle === 'broken') {
          const stepSide = Math.sin(ang - slantAngle) > 0.15 ? -0.07 : 0.03;
          topModY = stepSide * height * topW * topW;
        } else if (topStyle === 'table') {
          topModY = rib2 * 0.12 * topW;
        }
      }

      const yJag = iy === hSegs ? topModY : (rib2 * 0.18 * (1 - Math.abs(t - 0.5) * 1.4) + topModY);
      const px = cx + Math.cos(ang) * r * ellipX;
      const pz = cz + Math.sin(ang) * r * ellipZ;
      const py = y + yJag;
      if (iy === hSegs && ix < radSegs) ringYSum += py;

      dst.pos.push(px, py, pz);
      dst.norm.push(Math.cos(ang), 0.15, Math.sin(ang));
      dst.uv.push(u * 2.0, y * 0.18);

      // vColor: r = chipped ridge highlight, g = normalized height (for base soil blend), b = dust/talus weight
      const ridgeExp = Math.max(0.55, Math.min(1.25, 0.72 + rib * 0.38 + (strataStep > 0 ? 0.12 : -0.10)));
      const hNorm = Math.max(0, Math.min(1, (py + 0.2) / Math.max(1, height)));
      const talusDust = isSkirt ? 0.92 : Math.max(0, 1 - hNorm * 3.5);
      dst.col.push(ridgeExp, hNorm, talusDust);
    }
    if (iy === hSegs) {
      lastTopYAvg = ringYSum / radSegs;
    }
  }

  const stride = radSegs + 1;
  for (let iy = 0; iy < hSegs; iy++) {
    for (let ix = 0; ix < radSegs; ix++) {
      const a = baseVert + iy * stride + ix;
      const b = a + 1;
      const c = baseVert + (iy + 1) * stride + ix;
      const d = c + 1;
      dst.idx.push(a, c, b, b, c, d);
    }
  }
  // Cap the top strictly centered at (lastCx, lastCz) flush with the top ring — NEVER pokes outside or creates a V-dip!
  const topCenterIdx = dst.pos.length / 3;
  const topY = lastTopYAvg + (topStyle === 'table' ? 0.03 : 0.16);
  dst.pos.push(lastCx, topY, lastCz);
  dst.norm.push(0, 1, 0);
  dst.uv.push(0.5, topY * 0.18);
  // Keep summit dust neutral (b = 0.0) so narrow peaks never pick up an orange cap artifact!
  dst.col.push(0.98, 1.0, 0.0);
  const lastRow = baseVert + hSegs * stride;
  for (let ix = 0; ix < radSegs; ix++) {
    dst.idx.push(lastRow + ix, topCenterIdx, lastRow + ix + 1);
  }
}

function addBaseTalusDebris(dst: RawMeshBuilder, baseRadius: number, count: number, seed: number): void {
  const rand = mulberry32(seed);
  for (let i = 0; i < count; i++) {
    const ang = (i / count) * Math.PI * 2 + (rand() - 0.5) * 0.45;
    const dist = baseRadius * (0.85 + rand() * 0.55);
    const sx = 0.45 + rand() * 0.55;
    const sy = 0.32 + rand() * 0.42;
    const sz = 0.42 + rand() * 0.52;
    const g = new THREE.IcosahedronGeometry(1.0, 0);
    g.scale(sx, sy, sz);
    g.rotateY(rand() * Math.PI * 2);
    g.rotateX((rand() - 0.5) * 0.4);
    g.translate(Math.cos(ang) * dist, sy * 0.25 - 0.15, Math.sin(ang) * dist);
    g.computeVertexNormals();
    appendGeometry(dst, g, (_x, y, _z, _nx, ny) => [0.78 + Math.max(0, ny) * 0.25, Math.max(0, (y + 0.3) * 0.15), 0.72]);
    g.dispose();
  }
}

/**
 * 6 distinct stratified geological rock formations (v0..v5) so Region [11] never repeats bullet gravestones:
 * v0: Stepped Twin Crag Monolith (hero spire)      v3: Tilted Slanted Ridge Fin / Hogback
 * v1: Broad Stratified Mesa Butte (flat table)     v4: Broken Stepped Cairn / Sheared Chimney
 * v2: Triple Leaning Spire Cluster (3 columns)     v5: Low Wide Double-Hump Outcrop Massif
 */
/**
 * Highland version: no talus collar (it hangs in the air on steep slopes) and column feet driven 5 m into the ground, so the
 * same six silhouettes can stand on mountain sides at 3-6x scale.
 */
function buildHighlandFormation(variant: number, lod: PropLod): THREE.BufferGeometry {
  const geo = buildSculptedRockFormation(variant, lod, false);
  const p = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) if (p.getY(i) < -1.6) p.setY(i, -5);
  // Mostly faceted normals: fully smooth shading makes 40 m crags look melted
  const faceted = geo.toNonIndexed();
  geo.dispose();
  const q = faceted.attributes.position as THREE.BufferAttribute;
  const n = faceted.attributes.normal as THREE.BufferAttribute;
  const [a, b, c, f, v] = [0, 1, 2, 3, 4].map(() => new THREE.Vector3());
  for (let i = 0; i < q.count; i += 3) {
    a.fromBufferAttribute(q, i); b.fromBufferAttribute(q, i + 1); c.fromBufferAttribute(q, i + 2);
    f.crossVectors(b.sub(a), c.sub(a)).normalize();
    for (let k = 0; k < 3; k++) {
      v.fromBufferAttribute(n, i + k).multiplyScalar(0.28).addScaledVector(f, 0.72).normalize();
      n.setXYZ(i + k, v.x, v.y, v.z);
    }
  }
  faceted.computeBoundingSphere();
  return faceted;
}

function buildSculptedRockFormation(variant: number, lod: PropLod, talus = true): THREE.BufferGeometry {
  const b = createBuilder();
  const radS = lod === 'near' ? 13 : lod === 'mid' ? 8 : 5;
  const hS = lod === 'near' ? 11 : lod === 'mid' ? 6 : 3;
  const s0 = 7100 + variant * 137;

  if (variant === 0) {
    // v0: Twin stepped crag monolith + side buttress + talus collar + base debris (iconic S1 hero crag, broken summit!)
    buildRockColumn(b, 10.2, 2.05, 0.82, radS, hS, 0, 0, 0.45, -0.30, s0, false, 'broken');
    buildRockColumn(b, 6.2, 1.48, 0.72, Math.max(5, radS - 3), Math.max(3, hS - 3), 1.35, 0.55, 0.75, 0.35, s0 + 11, false, 'slanted');
    if (talus && lod !== 'far') {
      buildRockColumn(b, 2.2, 2.65, 1.55, Math.max(6, radS - 2), 3, -0.2, 0.1, 0, 0, s0 + 23, true, 'table');
    }
    if (talus && lod === 'near') addBaseTalusDebris(b, 2.3, 7, s0 + 71);
  } else if (variant === 1) {
    // v1: Broad wind-carved stratified mesa butte (flat tabletop silhouette + stepped terrace shelf!)
    buildRockColumn(b, 5.8, 3.15, 2.25, radS, hS, 0, 0, -0.35, 0.25, s0 + 3, false, 'table', 1.18, 0.90);
    buildRockColumn(b, 3.5, 2.05, 1.55, Math.max(5, radS - 3), Math.max(3, hS - 2), -1.85, 0.65, -0.35, 0.2, s0 + 17, false, 'table');
    if (talus && lod !== 'far') {
      buildRockColumn(b, 1.9, 3.55, 2.40, Math.max(6, radS - 2), 3, -0.4, 0.2, 0, 0, s0 + 31, true, 'table', 1.15, 0.92);
    }
    if (talus && lod === 'near') addBaseTalusDebris(b, 3.0, 8, s0 + 83);
  } else if (variant === 2) {
    // v2: Triple leaning spire cluster (3 asymmetric tilted spires preserved across ALL LODs!)
    buildRockColumn(b, 9.6, 1.65, 0.64, radS, hS, 0, 0, 1.55, 0.65, s0 + 7, false, 'slanted');
    buildRockColumn(b, 7.1, 1.38, 0.58, Math.max(5, radS - 3), Math.max(3, hS - 2), -1.55, 0.85, -1.15, 0.70, s0 + 29, false, 'broken');
    buildRockColumn(b, 4.7, 1.22, 0.54, Math.max(5, radS - 4), Math.max(3, hS - 3), 1.45, -1.05, 0.85, -0.55, s0 + 41, false, 'slanted');
    if (talus && lod !== 'far') {
      buildRockColumn(b, 1.8, 2.70, 1.65, Math.max(6, radS - 3), 2, 0.0, 0.0, 0, 0, s0 + 53, true, 'table');
    }
    if (talus && lod === 'near') addBaseTalusDebris(b, 2.6, 7, s0 + 97);
  } else if (variant === 3) {
    // v3: Tilted slanted ridge fin / cleaved hogback slab (wide, thin, angled geological fin!)
    buildRockColumn(b, 7.8, 2.35, 1.25, radS, hS, 0, 0, 1.75, 0.28, s0 + 13, false, 'slanted', 1.48, 0.62);
    buildRockColumn(b, 5.2, 1.85, 0.95, Math.max(5, radS - 3), Math.max(3, hS - 2), -1.65, -0.25, 1.15, 0.15, s0 + 37, false, 'slanted', 1.32, 0.66);
    if (talus && lod !== 'far') {
      buildRockColumn(b, 2.0, 3.05, 1.90, Math.max(6, radS - 2), 2, -0.45, 0.0, 0.3, 0, s0 + 59, true, 'table', 1.35, 0.72);
    }
    if (talus && lod === 'near') addBaseTalusDebris(b, 2.8, 6, s0 + 101);
  } else if (variant === 4) {
    // v4: Broken stepped cairn / sheared chimney (notched summit + wide terrace shoulder + opposite spur!)
    buildRockColumn(b, 8.3, 2.25, 1.42, radS, hS, 0, 0, -0.55, -0.40, s0 + 19, false, 'broken', 1.12, 0.96);
    buildRockColumn(b, 5.1, 1.78, 1.32, Math.max(5, radS - 3), Math.max(3, hS - 2), 1.35, -0.75, 0.35, -0.25, s0 + 43, false, 'table');
    buildRockColumn(b, 3.4, 1.30, 0.72, Math.max(5, radS - 4), Math.max(2, hS - 3), -1.50, 0.75, -0.50, 0.30, s0 + 61, false, 'slanted');
    if (talus && lod === 'near') addBaseTalusDebris(b, 2.6, 7, s0 + 107);
  } else {
    // v5: Low wide double-hump outcrop massif (grounded fractured bedrock mass breaking vertical monotony!)
    buildRockColumn(b, 4.8, 2.85, 1.65, radS, Math.max(3, hS - 1), -0.75, -0.35, 0.25, -0.20, s0 + 23, false, 'broken', 1.24, 0.92);
    buildRockColumn(b, 3.6, 2.25, 1.30, Math.max(5, radS - 3), Math.max(3, hS - 2), 1.65, 0.75, 0.45, 0.30, s0 + 47, false, 'table', 1.15, 0.96);
    if (talus && lod !== 'far') {
      buildRockColumn(b, 1.6, 3.45, 2.25, Math.max(6, radS - 2), 2, 0.45, 0.20, 0, 0, s0 + 67, true, 'table', 1.25, 0.88);
    }
    if (talus && lod === 'near') addBaseTalusDebris(b, 3.1, 8, s0 + 113);
  }

  return finalizeBuilder(b, true);
}

/** Cluster of leaning hexagonal ice crystals (~9 m tall at scale 1), flat-shaded with a chipped pyramid tip. */
function buildIceCluster(variant: number, lod: PropLod): THREE.BufferGeometry {
  const b = createBuilder();
  const rand = mulberry32(9100 + variant * 71);
  const sides = lod === 'far' ? 4 : 6;
  const crystals = variant === 0 ? 7 : 5;
  for (let i = 0; i < crystals; i++) {
    const main = i === 0;
    const ang = i * 2.39996 + rand() * 0.5;
    const dist = main ? 0 : 0.85 + rand() * 0.75;
    const h = main ? 9.2 : 2.6 + rand() * (variant === 0 ? 3.8 : 4.6);
    const r0 = main ? 1.15 : 0.46 + rand() * 0.36;
    const lean = main ? 0.10 : 0.20 + rand() * 0.26;
    const twist = rand() * Math.PI;
    const roll = [rand(), rand(), rand(), rand(), rand(), rand()];
    if (lod === 'far' && i > 3) continue;
    const cx = Math.cos(ang) * dist;
    const cz = Math.sin(ang) * dist;
    const at = (y: number, rad: number, k: number): THREE.Vector3 => {
      const a = twist + (k / sides) * Math.PI * 2;
      const l = Math.max(0, y) * lean;
      return new THREE.Vector3(cx + Math.cos(ang) * l + Math.cos(a) * rad, y, cz + Math.sin(ang) * l + Math.sin(a) * rad);
    };
    const rings: Array<[number, number]> = lod === 'near'
      ? [[-4.5, r0 * 1.08], [h * 0.34, r0], [h * 0.70, r0 * 0.84]]
      : [[-4.5, r0 * 1.08], [h * 0.70, r0 * 0.84]];
    const tipC = at(h, 0, 0);
    const tip = tipC.add(new THREE.Vector3((roll[0] - 0.5) * r0 * 0.7, 0, (roll[1] - 0.5) * r0 * 0.7));
    const tri = (p: THREE.Vector3, q: THREE.Vector3, t: THREE.Vector3, shade: number) => {
      const n = new THREE.Vector3().crossVectors(q.clone().sub(p), t.clone().sub(p)).normalize();
      for (const v of [p, q, t]) {
        b.idx.push(b.pos.length / 3);
        b.pos.push(v.x, v.y, v.z);
        b.norm.push(n.x, n.y, n.z);
        b.uv.push(0, 0);
        b.col.push(shade, Math.max(0, Math.min(1, v.y / 9.2)), 0);
      }
    };
    for (let k = 0; k < sides; k++) {
      const shade = 0.25 + roll[k] * 0.75;
      for (let g = 0; g + 1 < rings.length; g++) {
        const p = at(rings[g][0], rings[g][1], k);
        const q = at(rings[g][0], rings[g][1], k + 1);
        const p2 = at(rings[g + 1][0], rings[g + 1][1], k);
        const q2 = at(rings[g + 1][0], rings[g + 1][1], k + 1);
        tri(p, p2, q, shade);
        tri(q, p2, q2, shade);
      }
      const [yl, rl] = rings[rings.length - 1];
      tri(at(yl, rl, k), tip, at(yl, rl, k + 1), Math.min(1, shade + 0.15));
    }
  }
  return finalizeBuilder(b, false);
}

function buildSculptedBoulder(variant: number, detail: 0 | 1): THREE.BufferGeometry {
  const src = new THREE.IcosahedronGeometry(1.0, detail);
  const pos = src.attributes.position as THREE.BufferAttribute;
  const b = createBuilder();
  const ph = variant * 2.3 + 0.7;

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const strata = Math.sin(y * 5.2 + ph) * 0.11;
    const cleave = Math.abs(Math.sin(x * 2.7 + z * 2.1 + ph)) * 0.22 + Math.cos(x * 4.3 - y * 3.1 + ph) * 0.12;
    const scale = 0.80 + cleave + strata;
    x *= scale * (variant === 0 ? 1.24 : 0.96);
    z *= scale * (variant === 0 ? 0.94 : 1.22);
    y = y < 0 ? y * 0.56 - 0.18 : y * (0.72 + cleave * 0.45);
    pos.setXYZ(i, x, y, z);
  }
  src.computeVertexNormals();
  appendGeometry(b, src, (_x, y, _z, _nx, ny) => [
    0.82 + Math.max(0, ny) * 0.28,
    Math.max(0, Math.min(1, (y + 0.5) * 0.85)),
    Math.max(0, ny * 0.9),
  ]);
  src.dispose();
  return finalizeBuilder(b, false);
}

// ---------- Crossed/Curved Botanical Card Builder ----------
/**
 * Adds a gently arched 2-segment botanical card rooted at `origin` growing along `upDir`,
 * with right axis `rightDir`, bent slightly along `outDir` so cards look lush from any angle.
 * `vColor` packs (windFlex, ambientOcclusion, flutterPhase).
 */
function addArchedCard(
  dst: RawMeshBuilder,
  origin: THREE.Vector3,
  rightDir: THREE.Vector3,
  upDir: THREE.Vector3,
  outDir: THREE.Vector3,
  width: number,
  height: number,
  archDrop: number,
  rect: AtlasRect,
  crownCenter: THREE.Vector3 | null,
  aoBase: number,
  aoTip: number,
  flexBase: number,
  flexTip: number,
  phase: number,
  segs = 2,
): void {
  const baseV = dst.pos.length / 3;
  const hw = width * 0.5;
  const tmpP = new THREE.Vector3();
  const tmpN = new THREE.Vector3();

  for (let iy = 0; iy <= segs; iy++) {
    const t = iy / segs; // 0 = base/petiole, 1 = tip
    const v = rect.v0 + (rect.v1 - rect.v0) * t;
    const arch = Math.sin(t * Math.PI * 0.5) * archDrop * t;
    const flex = flexBase + (flexTip - flexBase) * t * t;
    const ao = aoBase + (aoTip - aoBase) * t;

    for (let ix = 0; ix <= 1; ix++) {
      const side = ix === 0 ? -1 : 1;
      const u = ix === 0 ? rect.u0 : rect.u1;
      // Subtle transverse cup so leaf cards catch light volumetrically
      const cup = -Math.abs(side) * width * 0.06;

      tmpP
        .copy(origin)
        .addScaledVector(rightDir, side * hw)
        .addScaledVector(upDir, t * height)
        .addScaledVector(outDir, arch + cup);

      if (crownCenter) {
        // Blend 74% spherical outward crown normal + 26% upward bias -> eliminates dark flat card seams!
        tmpN.copy(tmpP).sub(crownCenter).normalize();
        tmpN.y = tmpN.y * 0.72 + 0.32;
        tmpN.normalize();
      } else {
        // Ground foliage (grass/fern/scrub): soft upward-biased normal so it catches sky & twilight fill evenly!
        tmpN.copy(outDir).multiplyScalar(0.32).add(new THREE.Vector3(0, 0.94, 0)).normalize();
      }

      dst.pos.push(tmpP.x, tmpP.y, tmpP.z);
      dst.norm.push(tmpN.x, tmpN.y, tmpN.z);
      dst.uv.push(u, v);
      dst.col.push(flex, ao, phase);
    }
  }

  for (let iy = 0; iy < segs; iy++) {
    const a = baseV + iy * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    dst.idx.push(a, b, c, b, d, c);
  }
}

// ---------- Region [11] Scrub, Grass Tufts & Dead Branch ----------
function buildGrassTuft(rect: AtlasRect, height: number, width: number, seed: number): THREE.BufferGeometry {
  const b = createBuilder();
  const rand = mulberry32(seed);
  const planes = 5;
  for (let i = 0; i < planes; i++) {
    const ang = (i / planes) * Math.PI + (rand() - 0.5) * 0.35;
    const right = new THREE.Vector3(Math.cos(ang), 0, Math.sin(ang));
    const out = new THREE.Vector3(-Math.sin(ang), 0.15, Math.cos(ang)).normalize();
    const tilt = 0.14 + rand() * 0.16;
    const up = new THREE.Vector3(out.x * tilt, 1.0, out.z * tilt).normalize();
    const ox = (rand() - 0.5) * width * 0.18;
    const oz = (rand() - 0.5) * width * 0.18;
    const h = height * (0.86 + rand() * 0.28);
    const w = width * (0.88 + rand() * 0.24);
    addArchedCard(
      b,
      new THREE.Vector3(ox, -0.05, oz),
      right,
      up,
      out,
      w,
      h,
      h * 0.18,
      rect,
      null,
      0.72,
      1.04,
      0.0,
      0.85,
      rand(),
      2,
    );
  }
  return finalizeBuilder(b, false);
}

function buildSteppeShrub(lod: 'near' | 'far'): THREE.BufferGeometry {
  const b = createBuilder();
  const rand = mulberry32(lod === 'near' ? 4109 : 4111);
  // near: a splayed outer ring around upright shoots, so that the bush has a round crown
  const cards = lod === 'near' ? 9 : 2;
  for (let i = 0; i < cards; i++) {
    const inner = lod === 'near' && i >= 5;
    const lean = lod === 'far' ? 0.38 : inner ? 0.16 : 0.62;
    const tall = lod === 'far' ? 1 : inner ? 1 : 0.8;
    const ang = (inner ? ((i - 5) / 4) * Math.PI * 2 + 0.5 : (i / (lod === 'near' ? 5 : cards)) * Math.PI * 2) + (rand() - 0.5) * 0.4;
    const out = new THREE.Vector3(Math.cos(ang), 0.18, Math.sin(ang)).normalize();
    const right = new THREE.Vector3(-Math.sin(ang), 0, Math.cos(ang));
    const up = new THREE.Vector3(out.x * lean, 0.92, out.z * lean).normalize();
    const w = (lod === 'near' ? 0.95 : 1.55) * (0.85 + rand() * 0.30);
    const h = (lod === 'near' ? 1.20 : 1.38) * tall * (0.85 + rand() * 0.30);
    addArchedCard(
      b,
      new THREE.Vector3(out.x * 0.08, -0.08, out.z * 0.08),
      right,
      up,
      out,
      w,
      h,
      h * 0.22,
      ATLAS_STEPPE_SCRUB,
      null,
      0.66,
      1.05,
      0.0,
      0.55,
      rand(),
      lod === 'near' ? 2 : 1,
    );
  }
  return finalizeBuilder(b, false);
}

/** Round leafy bush (~1.9 m wide): sprays of the woodland atlas rooted near the ground under a dome-shaped normal field. */
function buildLeafShrub(lod: TwoLod): THREE.BufferGeometry {
  const b = createBuilder();
  const rand = mulberry32(4211);
  const centre = new THREE.Vector3(0, 0.25, 0);
  const cards = lod === 'near' ? 13 : 5;
  for (let i = 0; i < cards; i++) {
    const ang = i * 2.39996 + (rand() - 0.5) * 0.4;
    const k = i / cards; // outer, flat sprays first; inner, upright ones last
    const out = new THREE.Vector3(Math.cos(ang), 0, Math.sin(ang));
    const up = new THREE.Vector3(out.x * (1.05 - k), 0.45 + k * 0.75, out.z * (1.05 - k)).normalize();
    const right = new THREE.Vector3(-out.z, (rand() - 0.5) * 0.7, out.x).normalize();
    const size = (lod === 'near' ? 1.12 : 1.55) * (0.82 + rand() * 0.32);
    addArchedCard(b, new THREE.Vector3(out.x * 0.10, -0.06, out.z * 0.10), right, up, out, size, size, size * 0.14, i % 3 === 0 ? ATLAS_OAK : ATLAS_BIRCH, centre, 0.45, 1.0, 0, 0.6, rand(), lod === 'near' ? 2 : 1);
  }
  return finalizeBuilder(b, false);
}

/** Gorgonian: two sea-fan blades at a slight angle to each other. */
function buildSeaFan(): THREE.BufferGeometry {
  const b = createBuilder();
  for (const [a, s, lean] of [[0.2, 1.5, 0.10], [1.15, 1.1, -0.16]] as const) {
    const right = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    const out = new THREE.Vector3(-right.z, 0, right.x);
    addArchedCard(b, new THREE.Vector3(out.x * lean, -0.08, out.z * lean), right, new THREE.Vector3(out.x * lean, 1, out.z * lean).normalize(), out, s, s, s * 0.10, ATLAS3_SEA_FAN, null, 0.7, 1.0, 0, 0.5, a, 2);
  }
  return finalizeBuilder(b, false);
}

function buildDeadBranch(): THREE.BufferGeometry {
  const b = createBuilder();
  // Lying twisted weathered steppe branch (~1.8 m long) with two broken forks
  addTaperedTube(
    b,
    [
      new THREE.Vector3(-0.85, 0.02, -0.10),
      new THREE.Vector3(-0.20, 0.14, 0.06),
      new THREE.Vector3(0.45, 0.20, -0.08),
      new THREE.Vector3(0.95, 0.34, 0.12),
    ],
    [0.10, 0.075, 0.05, 0.018],
    5,
    0,
    2.0,
    true,
  );
  addTaperedTube(
    b,
    [
      new THREE.Vector3(-0.15, 0.14, 0.05),
      new THREE.Vector3(0.18, 0.36, 0.38),
      new THREE.Vector3(0.42, 0.54, 0.58),
    ],
    [0.048, 0.032, 0.012],
    4,
    0,
    2.0,
    true,
  );
  addTaperedTube(
    b,
    [
      new THREE.Vector3(0.35, 0.18, -0.05),
      new THREE.Vector3(0.68, 0.28, -0.44),
    ],
    [0.036, 0.012],
    4,
    0,
    2.0,
    true,
  );
  return finalizeBuilder(b, false);
}

function buildFernRosette(lod: 'near' | 'far'): THREE.BufferGeometry {
  const b = createBuilder();
  const rand = mulberry32(lod === 'near' ? 8811 : 8821);
  const fronds = lod === 'near' ? 7 : 3;
  for (let i = 0; i < fronds; i++) {
    const ang = (i / fronds) * Math.PI * 2 + (rand() - 0.5) * 0.28;
    const out = new THREE.Vector3(Math.cos(ang), 0, Math.sin(ang));
    const right = new THREE.Vector3(-Math.sin(ang), 0, Math.cos(ang));
    // Arching outward fern habit (40-58 deg elevation + downward droop at tip)
    const up = new THREE.Vector3(out.x * 0.72, 0.70 + (rand() - 0.5) * 0.18, out.z * 0.72).normalize();
    const droopDir = new THREE.Vector3(out.x * 0.65, -0.76, out.z * 0.65).normalize();
    const len = (lod === 'near' ? 0.95 : 1.15) * (0.80 + rand() * 0.38);
    const wid = len * 0.52;
    addArchedCard(
      b,
      new THREE.Vector3(out.x * 0.04, -0.04, out.z * 0.04),
      right,
      up,
      droopDir,
      wid,
      len,
      len * 0.38,
      ATLAS_FERN,
      null,
      0.60,
      1.05,
      0.0,
      0.78,
      rand(),
      lod === 'near' ? 2 : 1,
    );
  }
  return finalizeBuilder(b, false);
}

/** Clump of giant heart-shaped leaves arching out of one crown (rainforest floor of [20]). */
function buildTaroClump(lod: 'near' | 'far'): THREE.BufferGeometry {
  const b = createBuilder();
  const rand = mulberry32(8831);
  const leaves = lod === 'near' ? 8 : 4;
  for (let i = 0; i < leaves; i++) {
    const ang = i * 2.39996 + (rand() - 0.5) * 0.4;
    const inner = i / leaves;
    const out = new THREE.Vector3(Math.cos(ang), 0, Math.sin(ang));
    const right = new THREE.Vector3(-out.z, 0, out.x);
    const up = new THREE.Vector3(out.x * (0.95 - inner * 0.55), 0.72 + inner * 0.35, out.z * (0.95 - inner * 0.55)).normalize();
    const droop = new THREE.Vector3(out.x * 0.75, -0.66, out.z * 0.75).normalize();
    const len = (lod === 'near' ? 1.15 : 1.35) * (0.80 + rand() * 0.42);
    addArchedCard(
      b, new THREE.Vector3(out.x * 0.05, -0.05, out.z * 0.05), right, up, droop,
      len * 0.86, len, len * 0.46, ATLAS2_TARO, null, 0.52, 1.05, 0.0, 0.70, rand(), lod === 'near' ? 3 : 1,
    );
  }
  return finalizeBuilder(b, false);
}

function buildFallenLog(): THREE.BufferGeometry {
  const b = createBuilder();
  // Gnarled mossy fallen forest log (~4.2 m long, sunk slightly into forest humus)
  addTaperedTube(
    b,
    [
      new THREE.Vector3(-2.1, 0.18, -0.15),
      new THREE.Vector3(-0.7, 0.26, 0.08),
      new THREE.Vector3(0.8, 0.24, -0.06),
      new THREE.Vector3(2.1, 0.14, 0.12),
    ],
    [0.34, 0.30, 0.25, 0.18],
    7,
    0,
    4.0,
    true,
  );
  // Broken side stub
  addTaperedTube(
    b,
    [
      new THREE.Vector3(-0.4, 0.30, 0.05),
      new THREE.Vector3(-0.05, 0.62, 0.45),
      new THREE.Vector3(0.22, 0.78, 0.66),
    ],
    [0.14, 0.09, 0.04],
    5,
    0,
    4.0,
    true,
  );
  // Second weathered stub
  addTaperedTube(
    b,
    [
      new THREE.Vector3(0.75, 0.26, -0.04),
      new THREE.Vector3(1.12, 0.48, -0.44),
    ],
    [0.10, 0.035],
    4,
    0,
    4.0,
    true,
  );
  return finalizeBuilder(b, false);
}

function buildMushroomCluster(): THREE.BufferGeometry {
  const b = createBuilder();
  const specs: Array<{ x: number; z: number; h: number; capR: number; tiltX: number; tiltZ: number; capCol: [number, number, number] }> = [
    { x: 0.00, z: 0.00, h: 0.26, capR: 0.15, tiltX: 0.06, tiltZ: -0.05, capCol: [0.58, 0.30, 0.14] },
    { x: 0.17, z: 0.10, h: 0.19, capR: 0.11, tiltX: -0.14, tiltZ: 0.12, capCol: [0.68, 0.42, 0.18] },
    { x: -0.14, z: 0.12, h: 0.15, capR: 0.09, tiltX: 0.18, tiltZ: 0.10, capCol: [0.52, 0.26, 0.12] },
    { x: 0.08, z: -0.16, h: 0.12, capR: 0.075, tiltX: -0.08, tiltZ: -0.18, capCol: [0.74, 0.56, 0.32] },
    { x: -0.18, z: -0.08, h: 0.10, capR: 0.065, tiltX: 0.12, tiltZ: -0.14, capCol: [0.64, 0.36, 0.16] },
  ];
  for (const m of specs) {
    const stem = new THREE.CylinderGeometry(m.capR * 0.22, m.capR * 0.30, m.h, 5);
    stem.translate(0, m.h * 0.45 - 0.03, 0);
    stem.rotateX(m.tiltX);
    stem.rotateZ(m.tiltZ);
    stem.translate(m.x, 0, m.z);
    appendGeometry(b, stem, () => [0.82, 0.76, 0.65]);
    stem.dispose();

    const cap = new THREE.SphereGeometry(m.capR, 7, 4, 0, Math.PI * 2, 0, Math.PI * 0.58);
    cap.scale(1.0, 0.68, 1.0);
    cap.translate(0, m.h * 0.84, 0);
    cap.rotateX(m.tiltX);
    cap.rotateZ(m.tiltZ);
    cap.translate(m.x, 0, m.z);
    appendGeometry(b, cap, (_x, _y, _z, _nx, ny) => {
      const top = 0.78 + Math.max(0, ny) * 0.28;
      return [m.capCol[0] * top, m.capCol[1] * top, m.capCol[2] * top];
    });
    cap.dispose();
  }
  return finalizeBuilder(b, false);
}

function buildLeafLitterDecalQuad(): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(3.4, 3.4, 1, 1);
  geo.rotateX(-Math.PI * 0.5);
  geo.translate(0, 0.045, 0);
  return geo;
}

// ---------- Material Shader Patching ----------
/** `steppe` = approved [11] red-dust rock; the others take their stone colour from the instance tint. */
type RockLook = 'steppe' | 'moss' | 'stone' | 'snow' | 'ice' | 'coral';

const ROCK_LOOK_GLSL: Record<RockLook, string> = {
  steppe: '',
  moss: `// Forest boulder: cool grey stone, moss on the upper faces instead of red dust
          rockCol = rfCalib(rawRock, uMatCalib[2], uMatRawLuma[2]);
          rockCol = mix(vec3(dot(rockCol, vec3(0.2126, 0.7152, 0.0722))), rockCol, 0.35) * vec3(0.86, 0.92, 0.90);
          float mossMask = smoothstep(0.05, 0.62, rfWorldNormOut.y + (armRock.r - 0.5) * 0.7);
          vec3 mossCol = vec3(0.052, 0.085, 0.022) * mix(0.65, 1.45, rawRock.g * 2.0);
          rockCol = mix(rockCol, mossCol, mossMask * 0.88);`,
  stone: `rockCol = highlandStone(rawRock, strata * strataAmp);
          // Weathered, slightly paler ledges and darker damp foot
          rockCol *= mix(0.90, 1.16, smoothstep(0.30, 0.85, rfWorldNormOut.y)) * mix(0.72, 1.0, smoothstep(0.0, 0.16, vRockMeta.y));`,
  snow: `rockCol = highlandStone(rawRock, strata * strataAmp);
          float snowMask = smoothstep(0.38, 0.62, rfWorldNormOut.y + (armRock.r - 0.6) * 0.55 + (rawRock.g - 0.3) * 0.35);
          snowMask = max(snowMask, (1.0 - smoothstep(0.02, 0.12, vRockMeta.y)) * 0.75);
          rockCol = mix(rockCol, uMatCalib[11].rgb * mix(0.92, 1.10, rawRock.g * 2.0), snowMask);`,
  coral: `// Living coral: instance hue, polyp texture from the rock detail, pale growing tips
          rockCol = vRockTint * mix(0.62, 1.30, clamp(rawRock.g * 2.2, 0.0, 1.0)) * mix(0.62, 1.12, clamp(vRockMeta.x, 0.0, 1.1));
          if (vRockMeta.x > 1.2) {
            // Brain coral: meandering ridges about 9 cm apart, faded out before they alias
            float meander = abs(sin(vRockWorldPos.x * 21.0 + 1.9 * sin(vRockWorldPos.z * 17.0 + 1.3 * sin(vRockWorldPos.y * 19.0)) + vRockWorldPos.y * 12.0));
            rockCol *= mix(mix(0.66, 1.14, smoothstep(0.05, 0.60, meander)), 0.95, smoothstep(12.0, 30.0, rockCamDist));
          }
          rockCol = mix(rockCol, vec3(0.62, 0.58, 0.50), clamp(vRockMeta.z, 0.0, 1.0) * 0.42);`,
  ice: `// Glacier ice: deep blue core showing through pale fractured faces, snow caught on ledges
          float fracture = smoothstep(0.30, 0.75, rawRock.g * 1.6) * 0.6 + clamp(vRockMeta.x, 0.0, 1.0) * 0.4;
          rockCol = mix(vec3(0.110, 0.185, 0.250), vec3(0.520, 0.575, 0.615), fracture * (0.75 + 0.5 * armRock.r)) * mix(0.80, 1.12, vRockMeta.y);
          float iceSnow = max(smoothstep(0.55, 0.80, rfWorldNormOut.y), (1.0 - smoothstep(0.0, 0.07, vRockMeta.y)) * 0.8);
          rockCol = mix(rockCol, uMatCalib[11].rgb, iceSnow);
          rfIceGlow = (1.0 - iceSnow) * mix(0.35, 1.0, 1.0 - fracture);`,
};

function attachRockFormationPbr(
  mat: THREE.MeshStandardMaterial,
  pbrUniforms: SharedTerrainPbrUniforms,
  look: RockLook = 'steppe',
): void {
  const prevCompile = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey?.bind(mat);
  mat.customProgramCacheKey = () => `${prevKey ? prevKey() : ''}|p4a_rock_formation_v1${look === 'steppe' ? '' : `_${look}`}`;

  mat.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) prevCompile(shader, renderer);
    shader.uniforms.uPbrReady = pbrUniforms.uPbrReady;
    shader.uniforms.uTwilightFactor = pbrUniforms.uTwilightFactor;
    shader.uniforms.uAlbedoArr = pbrUniforms.uAlbedoArr;
    shader.uniforms.uNormalArr = pbrUniforms.uNormalArr;
    shader.uniforms.uArmArr = pbrUniforms.uArmArr;
    shader.uniforms.uMatCalib = pbrUniforms.uMatCalib;
    shader.uniforms.uMatRawLuma = pbrUniforms.uMatRawLuma;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vRockWorldPos;
        varying vec3 vRockWorldNorm;
        varying vec3 vRockMeta;
        varying vec3 vRockTint;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vRockMeta = color;
        #ifdef USE_INSTANCING_COLOR
          vRockTint = instanceColor;
        #else
          vRockTint = vec3(1.0);
        #endif
        vec4 rWp = vec4(transformed, 1.0);
        mat3 rNm = mat3(modelMatrix);
        #ifdef USE_INSTANCING
          rWp = instanceMatrix * rWp;
          rNm = mat3(modelMatrix) * mat3(instanceMatrix);
        #endif
        vRockWorldPos = (modelMatrix * rWp).xyz;
        vRockWorldNorm = normalize(rNm * objectNormal);`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vRockWorldPos;
        varying vec3 vRockWorldNorm;
        varying vec3 vRockMeta;
        varying vec3 vRockTint;
        uniform float uPbrReady;
        uniform float uTwilightFactor;
        uniform sampler2DArray uAlbedoArr;
        uniform sampler2DArray uNormalArr;
        uniform sampler2DArray uArmArr;
        uniform vec4 uMatCalib[18];
        uniform float uMatRawLuma[18];

        vec3 rfCalib(vec3 raw, vec4 cal, float rl) {
          float l = dot(raw, vec3(0.2126, 0.7152, 0.0722));
          vec3 d = mix(raw, vec3(l), cal.w);
          vec3 rel = mix(vec3(1.0), clamp(d / max(0.015, rl), vec3(0.40), vec3(2.0)), 0.85);
          return rel * cal.rgb;
        }
        vec3 highlandStone(vec3 raw, float strataMod) {
          vec3 c = rfCalib(raw, uMatCalib[2], uMatRawLuma[2]);
          c = mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, 0.30) * vRockTint;
          return c * (1.0 + strataMod) * mix(0.78, 1.20, clamp(vRockMeta.x, 0.4, 1.3));
        }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 rfWorldNormOut = normalize(vRockWorldNorm);
        float rfRoughOut = 0.88;
        float rfAoOut = 1.0;
        float rfIceGlow = 0.0;
        if (uPbrReady > 0.5) {
          vec3 aw = abs(rfWorldNormOut);
          float rockScale = ${look === 'coral' ? '0.62' : '0.13'};
          // Fast dominant-axis triplanar rock sampling (3 fetches, zero UV stretching on spires!)
          vec2 rUv = (aw.x >= aw.y && aw.x >= aw.z) ? vRockWorldPos.zy * rockScale
                   : (aw.z >= aw.y) ? vRockWorldPos.xy * rockScale
                   : vRockWorldPos.xz * rockScale;
          vec3 rawRock = texture(uAlbedoArr, vec3(rUv, 2.0)).rgb;
          vec3 armRock = texture(uArmArr, vec3(rUv, 2.0)).rgb;
          vec3 nRock = texture(uNormalArr, vec3(rUv, 2.0)).rgb * 2.0 - 1.0;

          vec3 rockCol = rfCalib(rawRock, uMatCalib[2], uMatRawLuma[2]);
          // Subtle distance-attenuated geological strata bands (zero zebra striping on far rocks!)
          float rockCamDist = length(cameraPosition - vRockWorldPos);
          float strataAmp = mix(0.18, 0.05, smoothstep(70.0, 260.0, rockCamDist));
          float strata = sin(vRockWorldPos.y * 0.85 + sin(vRockWorldPos.x * 0.16 + vRockWorldPos.z * 0.14) * 1.4);
          rockCol *= (1.0 + strata * strataAmp) * mix(0.82, 1.18, clamp(vRockMeta.x, 0.4, 1.3));
          // Slight warm-slate weathered tint matching [11] red-earth highlands
          rockCol *= vec3(1.16, 1.04, 0.96);

          // Slope-driven red-earth dust & gravel on upward ledges + base talus collar (triplanar-safe!)
          float dustMask = clamp(smoothstep(0.46, 0.84, rfWorldNormOut.y) * 0.80 + vRockMeta.z * 0.58 * (1.0 - smoothstep(0.0, 0.22, vRockMeta.y)), 0.0, 0.86);
          if (dustMask > 0.03) {
            vec2 dUv = (aw.y > 0.45) ? vRockWorldPos.xz * 0.22 : rUv * 1.45;
            vec3 rawDust = texture(uAlbedoArr, vec3(dUv, 0.0)).rgb;
            vec3 rawGrav = texture(uAlbedoArr, vec3(dUv * 1.35, 1.0)).rgb;
            vec3 dustCol = mix(rfCalib(rawDust, uMatCalib[0], uMatRawLuma[0]), rfCalib(rawGrav, uMatCalib[1], uMatRawLuma[1]), 0.48);
            rockCol = mix(rockCol, dustCol, dustMask);
          }

          ${ROCK_LOOK_GLSL[look]}

          // Contact grounding AO at base skirt (vRockMeta.y -> 0 near soil)
          rfAoOut = mix(0.68, 1.04, smoothstep(0.0, 0.24, vRockMeta.y)) * mix(0.78, 1.04, armRock.r);
          rfRoughOut = ${look === 'ice' ? 'mix(0.16, 0.42, rawRock.g * 1.5)' : 'clamp(mix(0.78, 0.95, armRock.g), 0.74, 0.96)'};
          diffuseColor.rgb = clamp(rockCol, vec3(0.0), vec3(4.0));

          // Perturb world normal with cliff rock normal map
          vec3 pertN = (aw.x >= aw.y && aw.x >= aw.z)
            ? vec3(rfWorldNormOut.x, rfWorldNormOut.y + nRock.y * 0.75, rfWorldNormOut.z + nRock.x * 0.75 * sign(rfWorldNormOut.x + 1e-4))
            : (aw.z >= aw.y)
              ? vec3(rfWorldNormOut.x + nRock.x * 0.75 * sign(rfWorldNormOut.z + 1e-4), rfWorldNormOut.y + nRock.y * 0.75, rfWorldNormOut.z)
              : vec3(rfWorldNormOut.x + nRock.x * 0.75, rfWorldNormOut.y, rfWorldNormOut.z - nRock.y * 0.75);
          rfWorldNormOut = normalize(pertN);
        }`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = rfRoughOut;`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        if (uPbrReady > 0.5) {
          normal = normalize((viewMatrix * vec4(rfWorldNormOut, 0.0)).xyz);
        }`,
      )
      .replace(
        '#include <aomap_fragment>',
        `#include <aomap_fragment>
        reflectedLight.indirectDiffuse *= rfAoOut;
        ${look === 'ice' ? `// Light carried through the ice: faces turned from the sun stay luminous blue instead of going black
        #if NUM_DIR_LIGHTS > 0
          reflectedLight.indirectDiffuse += directionalLights[0].color * vec3(0.016, 0.040, 0.060) * rfIceGlow;
        #endif
        reflectedLight.indirectDiffuse *= 1.25;` : ''}`,
      );
  };
  mat.needsUpdate = true;
}

/** Whole-tree sway shared by bark and leaf cards: identical offset at identical height, so leaves never leave their limb. */
function treeSwayGlsl(amp: number): string {
  return /* glsl */ `
  vec2 treeSway(vec3 instPos, float flex) {
    float ph = instPos.x * 0.08 + instPos.z * 0.07;
    float gust = sin(uWindTime * 1.15 + ph) + 0.45 * sin(uWindTime * 2.1 + ph * 1.7);
    return vec2(gust * ${amp.toFixed(4)}, cos(uWindTime * 0.95 + ph * 1.3) * ${(amp * 0.65).toFixed(4)}) * uWindStrength * flex;
  }`;
}
const TREE_SWAY_AMP = 0.15;
const CANOPY_SHADOW_CUTOFF = 0.80;
/** Canopy albedo multiplier, shared with the imposter bake so every LOD has the same leaf colour. */
const CANOPY_TINT_MUL: readonly [number, number, number] = [1.0, 1.04, 0.90];

/** Hero (near) and mid canopy cards: rooted sway + tip flutter, unflipped crown normals and shared crown lighting. */
function attachCanopyShader(
  mat: THREE.MeshStandardMaterial,
  windUniforms: FoliageAssetPack['windUniforms'],
  opts: { lod: 'near' | 'mid'; flutterAmp: number },
): THREE.MeshDepthMaterial {
  const windPars = /* glsl */ `
    uniform float uWindTime;
    uniform float uWindStrength;
    ${treeSwayGlsl(TREE_SWAY_AMP)}`;
  const windBody = /* glsl */ `
    vec3 fInstPos = vec3(0.0);
    #ifdef USE_INSTANCING
      fInstPos = instanceMatrix[3].xyz;
    #endif
    transformed.xz += treeSway(fInstPos, color.r);
    // Flutter grows from the card root (atlas cell bottom) to its tip
    float fTip = clamp((uv.y - 0.508) / 0.484, 0.0, 1.0);
    float fPhase = color.b * 6.28318 + fInstPos.x * 0.08 + fInstPos.z * 0.07;
    transformed += vec3(
      sin(uWindTime * 3.6 + fPhase), 0.45 * sin(uWindTime * 2.8 + fPhase), 0.75 * cos(uWindTime * 3.2 + fPhase)
    ) * (${opts.flutterAmp.toFixed(4)} * uWindStrength * fTip);`;

  mat.defines = { ...(mat.defines ?? {}), USE_PBR_TERRAIN_NORMAL: 1 };
  mat.customProgramCacheKey = () => `p4a_r3_canopy_${opts.lod}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windUniforms.uWindTime;
    shader.uniforms.uWindStrength = windUniforms.uWindStrength;
    shader.uniforms.uImposterFade = windUniforms.uImposterFade;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        ${windPars}
        uniform vec2 uImposterFade;
        varying float vCrownAo;
        varying vec3 vFolInstTint;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vCrownAo = color.g;
        #ifdef USE_INSTANCING_COLOR
          vFolInstTint = instanceColor;
        #else
          vFolInstTint = vec3(1.0);
        #endif
        ${windBody}
        transformed *= 1.0 - smoothstep(uImposterFade.x, uImposterFade.y, length(cameraPosition.xz - fInstPos.xz));`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying float vCrownAo;
        varying vec3 vFolInstTint;
        ${CROWN_TINT_GLSL}`,
      )
      .replace(
        '#include <color_fragment>',
        `float folAo = clamp(vCrownAo, 0.0, 1.0);
        diffuseColor.rgb = crownTint(diffuseColor.rgb * vec3(${CANOPY_TINT_MUL.map((v) => v.toFixed(3)).join(', ')}), vFolInstTint, folAo);`,
      )
      .replace(
        '#include <alphatest_fragment>',
        `#ifdef USE_MAP
          diffuseColor.a *= clamp(1.0 + length(fwidth(vMapUv)) * 88.0, 1.0, 1.56);
        #endif
        #include <alphatest_fragment>`,
      )
      .replace(
        '#include <normal_fragment_begin>',
        // Crown normals describe the crown volume, not the card: flipping them on back faces turned half of all leaves black
        THREE.ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0', '1.0'),
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        vec3 folWorldN = inverseTransformDirection(normal, viewMatrix);
        ${CROWN_RIM_NORMAL_GLSL}`,
      );
    applyCrownLighting(shader, opts.lod);
  };

  const depthMat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  depthMat.customProgramCacheKey = () => `p4a_r3_canopy_depth`;
  depthMat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windUniforms.uWindTime;
    shader.uniforms.uWindStrength = windUniforms.uWindStrength;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nattribute vec3 color;\n${windPars}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${windBody}`);
    // Higher cutoff than the visible leaves lets dappled sun through. Written in the shader because WebGLShadowMap
    // overwrites a custom depth material's `alphaTest` with the visible material's value.
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <alphatest_fragment>',
      `if (diffuseColor.a < ${CANOPY_SHADOW_CUTOFF.toFixed(2)}) discard;`,
    );
  };
  return depthMat;
}

function attachBarkWindAndMoss(
  mat: THREE.MeshStandardMaterial,
  windUniforms: FoliageAssetPack['windUniforms'],
  windAmp: number,
  mossTint: THREE.Color | null,
  tag: string,
): void {
  const prevCompile = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey?.bind(mat);
  mat.customProgramCacheKey = () => `${prevKey ? prevKey() : ''}|p4a_bark_${tag}`;

  mat.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) prevCompile(shader, renderer);
    shader.uniforms.uWindTime = windUniforms.uWindTime;
    shader.uniforms.uWindStrength = windUniforms.uWindStrength;
    shader.uniforms.uImposterFade = windUniforms.uImposterFade;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uWindTime;
        uniform float uWindStrength;
        uniform vec2 uImposterFade;
        varying vec3 vBarkMeta;
        varying vec3 vBarkInstTint;
        ${treeSwayGlsl(windAmp)}`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vBarkMeta = color;
        #ifdef USE_INSTANCING_COLOR
          vBarkInstTint = instanceColor;
        #else
          vBarkInstTint = vec3(1.0);
        #endif
        vec3 bInstPos = vec3(0.0);
        #ifdef USE_INSTANCING
          bInstPos = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
        #endif
        #if ${windAmp > 0.001 ? 1 : 0}
          transformed.xz += treeSway(bInstPos, color.r);
          // Smoothly match Elder canopy horizon taper so bare trunks never poke out beyond treeFarDist
          float bDist = length(cameraPosition.xz - bInstPos.xz);
          transformed *= (1.0 - smoothstep(uImposterFade.x, uImposterFade.y, bDist));
        #endif`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vBarkMeta;
        varying vec3 vBarkInstTint;`,
      )
      .replace(
        '#include <color_fragment>',
        `// Skip default vertex color multiplication (vBarkMeta carries flex/ao/moss); preserve map * diffuse * instanceColor!
        diffuseColor.rgb *= vBarkInstTint;
        ${
          mossTint
            ? `diffuseColor.rgb = mix(diffuseColor.rgb, vec3(${mossTint.r.toFixed(3)}, ${mossTint.g.toFixed(3)}, ${mossTint.b.toFixed(3)}), clamp(vBarkMeta.b * 0.48, 0.0, 0.48));`
            : ''
        }`,
      )
      .replace(
        '#include <aomap_fragment>',
        `#include <aomap_fragment>
        reflectedLight.indirectDiffuse *= mix(0.62, 1.0, clamp(vBarkMeta.g, 0.0, 1.0));`,
      )
      .replace('#include <dithering_fragment>', QA_TREE_MASK_GLSL);
  };
  mat.needsUpdate = true;
}

function attachFoliageShader(
  mat: THREE.MeshStandardMaterial | THREE.MeshLambertMaterial,
  windUniforms: FoliageAssetPack['windUniforms'],
  opts: {
    tag: string;
    windAmp: number;
    flutterAmp: number;
    fadeStart: number;
    fadeEnd: number;
    sssStrength: number;
    tintMul: [number, number, number];
    keepNormalOnBackFace?: boolean;
  },
): THREE.MeshDepthMaterial {
  const prevCompile = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey?.bind(mat);
  mat.customProgramCacheKey = () => `${prevKey ? prevKey() : ''}|p4a_fol_v2_${opts.tag}`;

  const vertexWindSnippet = /* glsl */ `
    vec3 fInstPos = vec3(0.0);
    #ifdef USE_INSTANCING
      fInstPos = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
    #endif
    float fFlex = color.r;
    float fPhase = color.b * 6.28318 + fInstPos.x * 0.08 + fInstPos.z * 0.07;
    float fGust = sin(uWindTime * 1.15 + fInstPos.x * 0.08 + fInstPos.z * 0.07)
                + 0.45 * sin(uWindTime * 2.1 + fInstPos.x * 0.14 - fInstPos.z * 0.11);
    float fFlut = sin(uWindTime * 3.6 + fPhase + transformed.x * 1.9 + transformed.z * 1.7);
    transformed.x += (fGust * (${opts.windAmp.toFixed(4)}) + fFlut * (${opts.flutterAmp.toFixed(4)})) * uWindStrength * fFlex;
    transformed.z += (cos(uWindTime * 0.95 + fInstPos.z * 0.09) * (${(opts.windAmp * 0.65).toFixed(4)}) + cos(uWindTime * 3.2 + fPhase) * (${(opts.flutterAmp * 0.75).toFixed(4)})) * uWindStrength * fFlex;
    transformed.y += sin(uWindTime * 2.8 + fPhase) * (${(opts.flutterAmp * 0.45).toFixed(4)}) * uWindStrength * fFlex;
  `;

  mat.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) prevCompile(shader, renderer);
    shader.uniforms.uWindTime = windUniforms.uWindTime;
    shader.uniforms.uWindStrength = windUniforms.uWindStrength;
    shader.uniforms.uSunDir = windUniforms.uSunDir;
    shader.uniforms.uImposterFade = windUniforms.uImposterFade;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uWindTime;
        uniform float uWindStrength;
        uniform vec2 uImposterFade;
        varying vec3 vFolMeta;
        varying vec3 vFolInstTint;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vFolMeta = color;
        #ifdef USE_INSTANCING_COLOR
          vFolInstTint = instanceColor;
        #else
          vFolInstTint = vec3(1.0);
        #endif
        ${vertexWindSnippet}
        // Stipple-free smooth distance scale taper (eliminates ALL dotted dither artifacts in stills!)
        float fInstDist = length(cameraPosition.xz - fInstPos.xz);
        float fFadeScale = 1.0 - smoothstep(${opts.fadeStart.toFixed(1)}, ${opts.fadeEnd.toFixed(1)}, fInstDist);
        transformed *= fFadeScale;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uSunDir;
        varying vec3 vFolMeta;
        varying vec3 vFolInstTint;`,
      )
      .replace(
        '#include <color_fragment>',
        `// Skip default vertex color multiplication (vFolMeta carries flex/ao/phase); preserve atlas map * biome tint * instanceColor!
        diffuseColor.rgb *= vec3(${opts.tintMul[0].toFixed(3)}, ${opts.tintMul[1].toFixed(3)}, ${opts.tintMul[2].toFixed(3)}) * vFolInstTint;
        diffuseColor.rgb = clamp(diffuseColor.rgb, vec3(0.0), vec3(4.0));`,
      )
      .replace(
        '#include <alphatest_fragment>',
        `// Mip-coverage preservation keeps distant canopies lush & eliminates alpha-test shimmer under SMAA!
        #ifdef USE_MAP
          float mipCovBoost = clamp(1.0 + length(fwidth(vMapUv)) * 88.0, 1.0, 1.56);
          diffuseColor.a *= mipCovBoost;
        #endif
        #include <alphatest_fragment>`,
      )
      .replace(
        '#include <aomap_fragment>',
        `#include <aomap_fragment>
        // Baked crown/root Ambient Occlusion (vFolMeta.g) gives dense volumetric depth inside canopies!
        float folAo = clamp(vFolMeta.g, 0.42, 1.12);
        reflectedLight.indirectDiffuse *= folAo;
        reflectedLight.directDiffuse *= mix(0.62, 1.04, folAo);`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        // Subtle warm backlit subsurface translucency when sun shines through leaves!
        vec3 folViewWorld = normalize(vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]));
        float sssBack = pow(clamp(dot(-folViewWorld, normalize(uSunDir)), 0.0, 1.0), 3.0);
        reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.15, 1.02, 0.55) * (sssBack * ${opts.sssStrength.toFixed(3)});`,
      );
    if (opts.keepNormalOnBackFace) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <normal_fragment_begin>',
        THREE.ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0', '1.0'),
      );
    }
  };
  mat.needsUpdate = true;

  // Synchronized alpha-tested shadow depth material (slightly higher cutoff lets realistic dappled sunlight filter between leaves!)
  const depthMat = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    alphaTest: Math.min(0.70, mat.alphaTest + 0.16),
  });
  depthMat.customProgramCacheKey = () => `p4a_fol_depth_${opts.tag}`;
  depthMat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windUniforms.uWindTime;
    shader.uniforms.uWindStrength = windUniforms.uWindStrength;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec3 color;
        uniform float uWindTime;
        uniform float uWindStrength;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        ${vertexWindSnippet}`,
      );
  };
  return depthMat;
}

// ---------- Factory ----------
export function createFoliageAssetPack(pbrUniforms: SharedTerrainPbrUniforms): FoliageAssetPack {
  const windUniforms = {
    uWindTime: { value: 0.0 },
    uWindStrength: { value: 1.0 },
    uSunDir: { value: new THREE.Vector3(0.5, 0.6, 0.4).normalize() },
    uImposterFade: { value: new THREE.Vector2(560, 670) },
  };

  // Materials
  const rockFormationMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.02,
  });
  attachRockFormationPbr(rockFormationMat, pbrUniforms);

  const mossBoulderMat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.90, metalness: 0 });
  attachRockFormationPbr(mossBoulderMat, pbrUniforms, 'moss');
  const makeHighlandRock = (look: RockLook, roughness: number) => {
    const m = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness, metalness: 0 });
    attachRockFormationPbr(m, pbrUniforms, look);
    return m;
  };
  const stoneMat = makeHighlandRock('stone', 0.9);
  const snowStoneMat = makeHighlandRock('snow', 0.9);
  const iceMat = makeHighlandRock('ice', 0.25);

  const barkOakMat = new THREE.MeshStandardMaterial({
    color: 0x6c5848,
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.0,
  });
  attachBarkWindAndMoss(barkOakMat, windUniforms, TREE_SWAY_AMP, new THREE.Color(0x364a28), 'oak');

  const barkBirchMat = new THREE.MeshStandardMaterial({
    color: 0xa49b8d,
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.0,
  });
  attachBarkWindAndMoss(barkBirchMat, windUniforms, TREE_SWAY_AMP, new THREE.Color(0x465836), 'birch');

  const barkDeadWoodMat = new THREE.MeshStandardMaterial({
    color: 0x7b6a5c,
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.0,
  });
  attachBarkWindAndMoss(barkDeadWoodMat, windUniforms, 0.0, new THREE.Color(0x3a4e26), 'deadwood');

  const canopyMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    side: THREE.DoubleSide,
    alphaTest: 0.44,
    roughness: 0.90,
    metalness: 0.0,
  });
  const canopyDepth = attachCanopyShader(canopyMat, windUniforms, { lod: 'near', flutterAmp: 0.05 });

  // Mid canopy: same lighting model as the hero canopy, without normal map and shadow-map lookups
  const canopyMidMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    side: THREE.DoubleSide,
    alphaTest: 0.42,
    roughness: 0.95,
    metalness: 0.0,
  });
  attachCanopyShader(canopyMidMat, windUniforms, { lod: 'mid', flutterAmp: 0.03 });

  // Same shaders with the Stage 2 leaf atlas (spruce, rainforest, willow, mist oak, moss)
  const canopy2Mat = canopyMat.clone();
  const canopy2Depth = attachCanopyShader(canopy2Mat, windUniforms, { lod: 'near', flutterAmp: 0.05 });
  const canopy2MidMat = canopyMidMat.clone();
  attachCanopyShader(canopy2MidMat, windUniforms, { lod: 'mid', flutterAmp: 0.03 });

  // Stage 4 leaf atlas (palm, acacia, dead twigs)
  const canopy3Mat = canopyMat.clone();
  const canopy3Depth = attachCanopyShader(canopy3Mat, windUniforms, { lod: 'near', flutterAmp: 0.05 });
  const canopy3MidMat = canopyMidMat.clone();
  attachCanopyShader(canopy3MidMat, windUniforms, { lod: 'mid', flutterAmp: 0.03 });

  const scrubMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    side: THREE.DoubleSide,
    alphaTest: 0.40,
    roughness: 0.84,
    metalness: 0.0,
  });
  const scrubDepth = attachFoliageShader(scrubMat, windUniforms, {
    tag: 'scrub',
    windAmp: 0.045,
    flutterAmp: 0.032,
    fadeStart: 175,
    fadeEnd: 235,
    sssStrength: 0.20,
    tintMul: [1.34, 1.24, 1.06],
  });

  const grassMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    side: THREE.DoubleSide,
    alphaTest: 0.38,
    roughness: 0.82,
    metalness: 0.0,
  });
  attachFoliageShader(grassMat, windUniforms, {
    tag: 'grass',
    windAmp: 0.075,
    flutterAmp: 0.042,
    fadeStart: 62,
    fadeEnd: 96,
    sssStrength: 0.22,
    tintMul: [1.14, 1.06, 0.94],
  });

  // Region [2] grass: own material so its back-face normals can stay upright (no black tufts) without touching [11] grass
  const woodGrassMat = grassMat.clone();
  attachFoliageShader(woodGrassMat, windUniforms, {
    tag: 'woodgrass',
    windAmp: 0.075,
    flutterAmp: 0.042,
    fadeStart: 62,
    fadeEnd: 96,
    sssStrength: 0.16,
    tintMul: [1.14, 1.06, 0.94],
    keepNormalOnBackFace: true,
  });

  const fernMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    side: THREE.DoubleSide,
    alphaTest: 0.40,
    roughness: 0.72,
    metalness: 0.0,
  });
  attachFoliageShader(fernMat, windUniforms, {
    tag: 'fern',
    windAmp: 0.055,
    flutterAmp: 0.035,
    fadeStart: 62,
    fadeEnd: 96,
    sssStrength: 0.22,
    tintMul: [0.88, 0.96, 0.84],
    keepNormalOnBackFace: true,
  });

  const wetPlantMat = fernMat.clone();
  attachFoliageShader(wetPlantMat, windUniforms, {
    tag: 'wetplant',
    windAmp: 0.070,
    flutterAmp: 0.030,
    fadeStart: 78,
    fadeEnd: 112,
    sssStrength: 0.20,
    tintMul: [1.0, 1.0, 0.92],
    keepNormalOnBackFace: true,
  });

  const leafShrubMat = fernMat.clone();
  leafShrubMat.roughness = 0.88;
  attachFoliageShader(leafShrubMat, windUniforms, {
    tag: 'leafshrub', windAmp: 0.040, flutterAmp: 0.026, fadeStart: 300, fadeEnd: 400, sssStrength: 0.12,
    tintMul: [1.0, 1.04, 0.90], keepNormalOnBackFace: true,
  });
  const seaFanMat = fernMat.clone();
  attachFoliageShader(seaFanMat, windUniforms, {
    tag: 'seafan', windAmp: 0.085, flutterAmp: 0.010, fadeStart: 78, fadeEnd: 112, sssStrength: 0.0,
    tintMul: [1.0, 1.0, 1.0], keepNormalOnBackFace: true,
  });
  const coralMat = makeHighlandRock('coral', 0.8);

  // Cactus skin: waxy green grooves under pale, spine-covered crests. vColor = (crest, height, tip).
  const cactusMat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.74, metalness: 0 });
  cactusMat.customProgramCacheKey = () => 'p4a_cactus';
  cactusMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCactus;\nvarying vec3 vCactusTint;\nvarying vec3 vCactusPos;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vCactus = color;
        vCactusPos = position;
        #ifdef USE_INSTANCING_COLOR
          vCactusTint = instanceColor;
        #else
          vCactusTint = vec3(1.0);
        #endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCactus;\nvarying vec3 vCactusTint;\nvarying vec3 vCactusPos;')
      .replace('#include <color_fragment>', `
        float cacCrest = smoothstep(0.72, 0.98, vCactus.x);
        // Spine clusters (areoles) every few centimetres along each crest, averaged out with distance
        float cacRow = vCactusPos.y * 26.0;
        float cacSpine = cacCrest * mix(smoothstep(0.35, 0.85, abs(sin(cacRow))), 0.45, clamp(fwidth(cacRow) * 0.8, 0.0, 1.0));
        vec3 cacSkin = mix(vec3(0.080, 0.122, 0.040), vec3(0.172, 0.225, 0.080), vCactus.x);
        cacSkin = mix(cacSkin, vec3(0.20, 0.16, 0.09), (1.0 - smoothstep(0.02, 0.16, vCactus.y)) * 0.75); // corky foot
        diffuseColor.rgb = mix(cacSkin, vec3(0.46, 0.40, 0.27), cacSpine * 0.55) * vCactusTint;`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        reflectedLight.indirectDiffuse *= mix(0.50, 1.0, vCactus.x) * mix(0.70, 1.0, smoothstep(0.0, 0.12, vCactus.y));`);
  };

  const mushroomMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.78,
    metalness: 0.0,
  });

  const leafLitterDecalMat = new THREE.MeshStandardMaterial({
    color: 0xd6c8b6,
    transparent: true,
    opacity: 0.84,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    roughness: 0.90,
    metalness: 0.0,
  });

  // Store depth material refs for InstancedMesh shadow casting
  (canopyMat as unknown as { userData: Record<string, unknown> }).userData.customDepthMaterial = canopyDepth;
  canopy2Mat.userData.customDepthMaterial = canopy2Depth;
  canopy3Mat.userData.customDepthMaterial = canopy3Depth;
  (scrubMat as unknown as { userData: Record<string, unknown> }).userData.customDepthMaterial = scrubDepth;

  // Build all procedural geometries once (6 distinct rock formations v0..v5!)
  const rockFormations = [0, 1, 2, 3, 4, 5].map((v) => ({
    near: buildSculptedRockFormation(v, 'near'),
    mid: buildSculptedRockFormation(v, 'mid'),
    far: buildSculptedRockFormation(v, 'far'),
  }));
  const highlandFormations = [0, 1, 2, 3, 4, 5].map((v) => ({
    near: buildHighlandFormation(v, 'near'), mid: buildHighlandFormation(v, 'mid'), far: buildHighlandFormation(v, 'far'),
  }));
  const iceClusters = [0, 1].map((v) => ({ near: buildIceCluster(v, 'near'), mid: buildIceCluster(v, 'mid'), far: buildIceCluster(v, 'far') }));
  const boulders = [0, 1].map((v) => ({
    near: buildSculptedBoulder(v, 1),
    far: buildSculptedBoulder(v, 0),
  }));
  const steppeShrub = {
    near: buildSteppeShrub('near'),
    far: buildSteppeShrub('far'),
  };
  const steppeGrass = {
    short: buildGrassTuft(ATLAS_STEPPE_GRASS, 0.36, 0.48, 3001),
    mid: buildGrassTuft(ATLAS_STEPPE_GRASS, 0.68, 0.72, 3011),
    tall: buildGrassTuft(ATLAS_STEPPE_GRASS, 1.12, 0.96, 3023),
  };
  const deadBranch = buildDeadBranch();

  const allSpecies = Object.keys(TREE_SPECIES_INFO) as TreeSpecies[];
  const trees = Object.fromEntries(allSpecies.map((sp) => [sp, buildForestTree(sp)])) as Record<TreeSpecies, ForestTreeGeos>;
  const treeImposters = [
    new TreeImposterSystem(trees, windUniforms, { species: allSpecies.filter((sp) => TREE_SPECIES_INFO[sp].set === 1), tile: 192, normalDiv: 2 }),
    new TreeImposterSystem(trees, windUniforms, { species: allSpecies.filter((sp) => TREE_SPECIES_INFO[sp].set === 2), tile: 160, normalDiv: 2 }),
    new TreeImposterSystem(trees, windUniforms, { species: allSpecies.filter((sp) => TREE_SPECIES_INFO[sp].set === 3), tile: 128, normalDiv: 2 }),
  ];
  for (const imp of treeImposters) imp.material.userData.customDepthMaterial = imp.depthMaterial;
  const fern = {
    near: buildFernRosette('near'),
    far: buildFernRosette('far'),
  };
  const woodlandGrass = buildGrassTuft(ATLAS_WOOD_GRASS, 0.56, 0.64, 5009);
  const fallenLog = buildFallenLog();
  const reed = { near: buildGrassTuft(ATLAS2_REED, 1.85, 1.55, 5021), far: buildGrassTuft(ATLAS2_REED, 1.85, 1.75, 5023) };
  const sedge = buildGrassTuft(ATLAS2_SEDGE, 0.72, 0.95, 5039);
  const taro = { near: buildTaroClump('near'), far: buildTaroClump('far') };
  const leafShrub = { near: buildLeafShrub('near'), far: buildLeafShrub('far') };
  const cacti = [0, 1, 2].map((v) => ({ near: buildCactus(v, 'near'), far: buildCactus(v, 'far') }));
  const corals = [0, 1, 2].map((v) => ({ near: buildCoral(v, 'near'), far: buildCoral(v, 'far') }));
  const seaFan = buildSeaFan();
  const mushroomCluster = buildMushroomCluster();
  const leafLitterDecal = buildLeafLitterDecalQuad();

  let loaded = false;
  let loadPromise: Promise<void> | null = null;
  let loadTimeMs = 0;
  let downloadMB = 0;
  let gpuVramMB = 0;
  const ownedTextures: THREE.Texture[] = [];
  let ktx2Loader: KTX2Loader | null = null;

  async function loadTexturesInternal(renderer: THREE.WebGLRenderer): Promise<void> {
    const t0 = performance.now();
    const manifestResp = await fetch('/assets/textures/foliage/foliage_manifest.json');
    if (!manifestResp.ok) {
      throw new Error(`Failed to fetch foliage_manifest.json: HTTP ${manifestResp.status}`);
    }
    const manifest = (await manifestResp.json()) as {
      totalDownloadMB: number;
      barks: Array<{ id: string; files: { albedo: string; normal: string; arm: string } }>;
      atlases: Record<'albedo' | 'normal' | 'forest2Albedo' | 'forest2Normal' | 'drylandAlbedo' | 'drylandNormal' | 'leafLitterDecal', { file: string }>;
    };
    downloadMB = manifest.totalDownloadMB;

    const ktx2 = new KTX2Loader();
    ktx2.setTranscoderPath('/basis/');
    ktx2.detectSupport(renderer);
    ktx2Loader = ktx2;

    const texLoader = new THREE.TextureLoader();
    const maxAniso = Math.min(8, Math.max(1, renderer.capabilities.getMaxAnisotropy()));

    const oakDef = manifest.barks.find((b) => b.id === 'bark_oak')!;
    const birchDef = manifest.barks.find((b) => b.id === 'bark_birch')!;

    const [
      oakA, oakN, oakArm,
      birchA, birchN, birchArm,
      atlasA, atlasN, decalTex, atlas2A, atlas2N, atlas3A, atlas3N,
    ] = await Promise.all([
      ktx2.loadAsync(oakDef.files.albedo),
      ktx2.loadAsync(oakDef.files.normal),
      ktx2.loadAsync(oakDef.files.arm),
      ktx2.loadAsync(birchDef.files.albedo),
      ktx2.loadAsync(birchDef.files.normal),
      ktx2.loadAsync(birchDef.files.arm),
      texLoader.loadAsync(manifest.atlases.albedo.file),
      texLoader.loadAsync(manifest.atlases.normal.file),
      texLoader.loadAsync(manifest.atlases.leafLitterDecal.file),
      texLoader.loadAsync(manifest.atlases.forest2Albedo.file),
      texLoader.loadAsync(manifest.atlases.forest2Normal.file),
      texLoader.loadAsync(manifest.atlases.drylandAlbedo.file),
      texLoader.loadAsync(manifest.atlases.drylandNormal.file),
    ]);

    const prepBark = (tex: THREE.CompressedTexture, srgb: boolean) => {
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.anisotropy = maxAniso;
      tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      tex.needsUpdate = true;
      ownedTextures.push(tex);
    };
    prepBark(oakA, true); prepBark(oakN, false); prepBark(oakArm, false);
    prepBark(birchA, true); prepBark(birchN, false); prepBark(birchArm, false);

    for (const [tex, srgb] of [[atlasA, true], [atlasN, false], [atlas2A, true], [atlas2N, false], [atlas3A, true], [atlas3N, false]] as const) {
      tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      tex.anisotropy = maxAniso;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.needsUpdate = true;
    }

    decalTex.colorSpace = THREE.SRGBColorSpace;
    decalTex.anisotropy = maxAniso;
    decalTex.needsUpdate = true;

    ownedTextures.push(atlasA, atlasN, atlas2A, atlas2N, atlas3A, atlas3N, decalTex);

    // Bind CC0 KTX2 barks
    barkOakMat.color.setHex(0xc8b8a8);
    barkOakMat.map = oakA;
    barkOakMat.normalMap = oakN;
    barkOakMat.normalScale.set(1.15, 1.15);
    barkOakMat.roughnessMap = oakArm;
    barkOakMat.needsUpdate = true;

    barkDeadWoodMat.color.setHex(0xb8a696);
    barkDeadWoodMat.map = oakA;
    barkDeadWoodMat.normalMap = oakN;
    barkDeadWoodMat.normalScale.set(1.0, 1.0);
    barkDeadWoodMat.roughnessMap = oakArm;
    barkDeadWoodMat.needsUpdate = true;

    barkBirchMat.color.setHex(0xd4cec2);
    barkBirchMat.map = birchA;
    barkBirchMat.normalMap = birchN;
    barkBirchMat.normalScale.set(1.05, 1.05);
    barkBirchMat.roughnessMap = birchArm;
    barkBirchMat.needsUpdate = true;

    // Bind Botanical Leaf & Understory Atlas (Near canopy/scrub/fern use normalMap; Mid/Far/grass skip normalMap to save GPU ALU!)
    for (const m of [canopyMat, scrubMat, fernMat, leafShrubMat]) {
      m.map = atlasA;
      m.normalMap = atlasN;
      m.normalScale.set(0.75, 0.75);
      m.needsUpdate = true;
    }
    for (const m of [canopyMidMat, grassMat, woodGrassMat]) {
      m.map = atlasA;
      m.needsUpdate = true;
    }
    for (const m of [canopy2Mat, wetPlantMat]) {
      m.map = atlas2A;
      m.normalMap = atlas2N;
      m.normalScale.set(0.75, 0.75);
      m.needsUpdate = true;
    }
    for (const m of [canopy3Mat, seaFanMat]) {
      m.map = atlas3A;
      m.normalMap = atlas3N;
      m.normalScale.set(0.75, 0.75);
      m.needsUpdate = true;
    }
    canopy3MidMat.map = atlas3A;
    canopy3MidMat.needsUpdate = true;
    canopy3Depth.map = atlas3A;
    canopy3Depth.needsUpdate = true;
    canopy2MidMat.map = atlas2A;
    canopy2MidMat.needsUpdate = true;
    canopy2Depth.map = atlas2A;
    canopy2Depth.needsUpdate = true;
    canopyDepth.map = atlasA;
    canopyDepth.needsUpdate = true;
    scrubDepth.map = atlasA;
    scrubDepth.needsUpdate = true;

    leafLitterDecalMat.map = decalTex;
    leafLitterDecalMat.needsUpdate = true;

    treeImposters.forEach((imp, i) => imp.bake(renderer, {
      oakBark: oakA, birchBark: birchA,
      oakBarkColor: barkOakMat.color, birchBarkColor: barkBirchMat.color,
      leafAtlas: [atlasA, atlas2A, atlas3A][i], leafTintMul: CANOPY_TINT_MUL,
    }));

    // Estimate GPU VRAM from actual mip buffers + uncompressed PNG atlases + baked imposter atlas
    let vramBytes = 0;
    for (const t of [oakA, oakN, oakArm, birchA, birchN, birchArm]) {
      for (const mip of t.mipmaps ?? []) vramBytes += mip.data.byteLength;
    }
    vramBytes += Math.round(1024 * 1024 * 4 * 1.333 * 8 + 512 * 512 * 4 * 1.333 + treeImposters.reduce((sum, t) => sum + t.vramMB, 0) * 1024 * 1024);
    gpuVramMB = Number((vramBytes / (1024 * 1024)).toFixed(2));
    loadTimeMs = Number((performance.now() - t0).toFixed(1));
    loaded = true;
  }

  return {
    windUniforms,
    rockFormationMat,
    barkOakMat,
    barkBirchMat,
    barkDeadWoodMat,
    canopyMats: [canopyMat, canopy2Mat, canopy3Mat],
    canopyMidMats: [canopyMidMat, canopy2MidMat, canopy3MidMat],
    leafShrubMat,
    cactusMat,
    coralMat,
    seaFanMat,
    scrubMat,
    grassMat,
    woodGrassMat,
    wetPlantMat,
    mossBoulderMat,
    stoneMat,
    snowStoneMat,
    iceMat,
    fernMat,
    mushroomMat,
    leafLitterDecalMat,
    rockFormations,
    highlandFormations,
    iceClusters,
    boulders,
    steppeShrub,
    steppeGrass,
    deadBranch,
    trees,
    treeImposters,
    leafShrub,
    cacti,
    corals,
    seaFan,
    fern,
    woodlandGrass,
    fallenLog,
    reed,
    sedge,
    taro,
    mushroomCluster,
    leafLitterDecal,
    loadTextures(renderer: THREE.WebGLRenderer) {
      if (!loadPromise) loadPromise = loadTexturesInternal(renderer);
      return loadPromise;
    },
    getTextureStats: () => ({
      ready: loaded, downloadMB, gpuVramMB, loadTimeMs,
      imposterMB: +treeImposters.reduce((sum, t) => sum + t.vramMB, 0).toFixed(1), // render targets perfProbe cannot see
    }),
    dispose() {
      for (const t of ownedTextures) t.dispose();
      ktx2Loader?.dispose();
      for (const rf of rockFormations) { rf.near.dispose(); rf.mid.dispose(); rf.far.dispose(); }
      for (const ic of [...iceClusters, ...highlandFormations]) { ic.near.dispose(); ic.mid.dispose(); ic.far.dispose(); }
      for (const b of boulders) { b.near.dispose(); b.far.dispose(); }
      steppeShrub.near.dispose(); steppeShrub.far.dispose();
      steppeGrass.short.dispose(); steppeGrass.mid.dispose(); steppeGrass.tall.dispose();
      deadBranch.dispose();
      for (const sp of Object.values(trees)) {
        sp.trunk.near.dispose(); sp.trunk.mid.dispose();
        sp.canopy.near.dispose(); sp.canopy.mid.dispose();
      }
      for (const imp of treeImposters) imp.dispose();
      for (const g of [reed.near, reed.far, sedge, taro.near, taro.far, leafShrub.near, leafShrub.far, seaFan, ...[...cacti, ...corals].flatMap((c) => [c.near, c.far])]) g.dispose();
      canopy2Depth.dispose();
      canopy3Depth.dispose();
      fern.near.dispose(); fern.far.dispose();
      woodlandGrass.dispose();
      fallenLog.dispose();
      mushroomCluster.dispose();
      leafLitterDecal.dispose();
      canopyDepth.dispose();
      scrubDepth.dispose();
      for (const m of [
        rockFormationMat, barkOakMat, barkBirchMat, barkDeadWoodMat,
        canopyMat, canopyMidMat, canopy2Mat, canopy2MidMat, canopy3Mat, canopy3MidMat, leafShrubMat, cactusMat, coralMat, seaFanMat, wetPlantMat, mossBoulderMat, stoneMat, snowStoneMat, iceMat, scrubMat, grassMat, woodGrassMat, fernMat, mushroomMat, leafLitterDecalMat,
      ]) {
        m.dispose();
      }
    },
  };
}
