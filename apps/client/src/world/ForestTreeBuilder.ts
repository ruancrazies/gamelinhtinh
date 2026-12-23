/**
 * Branching trees: [2] Ancient Oak, Birch/Willow, Elder World-Tree; [13] Mist Oak, Spruce; [20] Rainforest Giant;
 * [8] Swamp Willow, mossy Snag; plains, coast and desert: Coconut Palm, Umbrella Acacia, bare Dead Tree.
 *
 * The wood skeleton is grown first (trunk -> primary limbs -> secondary branches, each limb starting ON its parent)
 * and every leaf card is then rooted by its twig edge on one of those limbs. Foliage can therefore never sit on a bare
 * trunk or float: `attachment` records the skeleton and the card roots so `apps/client/scripts/qaTreeAttachment.ts` can prove it.
 */
import * as THREE from 'three';
import {
  ATLAS_BIRCH, ATLAS_OAK, ATLAS2_MIST_OAK, ATLAS2_MOSS, ATLAS2_RAINFOREST, ATLAS2_SPRUCE, ATLAS2_WILLOW,
  ATLAS3_ACACIA, ATLAS3_PALM, ATLAS3_TWIGS,
  addTaperedTube, createBuilder, finalizeBuilder, mulberry32,
  type AtlasRect, type RawMeshBuilder,
} from './FoliageMeshUtils';

export type TreeSpecies = 'oak' | 'birch' | 'elder' | 'mistoak' | 'spruce' | 'rainforest' | 'willow' | 'snag' | 'palm' | 'acacia' | 'dead';

export interface TreeSpeciesInfo {
  /** Leaf atlas + imposter atlas the species belongs to. */
  readonly set: 1 | 2 | 3;
  readonly bark: 'oak' | 'birch';
  /** Multiplier on the shared bark material (instance colour of the trunk). */
  readonly barkTint: readonly [number, number, number];
  /** Mean of the leaf instance tints: imposter bark is pre-divided by it, because one tint covers the whole imposter. */
  readonly meanTint: readonly [number, number, number];
}

export const TREE_SPECIES_INFO: Record<TreeSpecies, TreeSpeciesInfo> = {
  oak: { set: 1, bark: 'oak', barkTint: [1, 1, 1], meanTint: [0.30, 0.38, 0.22] },
  birch: { set: 1, bark: 'birch', barkTint: [1, 1, 1], meanTint: [0.43, 0.50, 0.24] },
  elder: { set: 1, bark: 'oak', barkTint: [1, 1, 1], meanTint: [0.30, 0.38, 0.22] },
  mistoak: { set: 2, bark: 'oak', barkTint: [0.88, 0.92, 0.92], meanTint: [0.91, 0.98, 0.89] },
  spruce: { set: 2, bark: 'oak', barkTint: [1.05, 0.92, 0.80], meanTint: [0.91, 0.98, 0.89] },
  rainforest: { set: 2, bark: 'birch', barkTint: [0.86, 0.80, 0.62], meanTint: [0.50, 0.58, 0.42] },
  willow: { set: 2, bark: 'oak', barkTint: [0.86, 0.88, 0.74], meanTint: [0.62, 0.68, 0.52] },
  snag: { set: 2, bark: 'birch', barkTint: [0.72, 0.70, 0.64], meanTint: [0.70, 0.74, 0.66] },
  palm: { set: 3, bark: 'birch', barkTint: [0.62, 0.52, 0.40], meanTint: [0.86, 0.90, 0.74] },
  acacia: { set: 3, bark: 'oak', barkTint: [1.02, 0.92, 0.80], meanTint: [0.80, 0.82, 0.62] },
  dead: { set: 3, bark: 'oak', barkTint: [0.92, 0.90, 0.88], meanTint: [0.80, 0.78, 0.74] },
};
export type TreeLod = 'near' | 'mid';

export interface TreeAttachmentInfo {
  /** Straight wood segments actually present in the trunk mesh of this LOD. `depth`: 0 trunk, 1 primary, 2 secondary. */
  readonly limbs: Array<{ a: THREE.Vector3; b: THREE.Vector3; ra: number; rb: number; depth: number }>;
  /** Root point of every leaf card and the depth of the limb it grows from. */
  readonly cardRoots: Array<{ p: THREE.Vector3; depth: number }>;
}

export interface ForestTreeGeos {
  readonly trunk: Record<TreeLod, THREE.BufferGeometry>;
  readonly canopy: Record<TreeLod, THREE.BufferGeometry>;
  readonly attachment: Record<TreeLod, TreeAttachmentInfo>;
}

interface TreeConfig {
  readonly seed: number;
  readonly height: number;
  readonly trunkBaseR: number;
  readonly trunkTopR: number;
  readonly buttresses: number;
  /** Trunk fraction where the lowest limb leaves the trunk. */
  readonly crownStartFrac: number;
  readonly primaries: number;
  readonly secondariesPerPrimary: number;
  readonly cardsPerSecondary: number;
  readonly crownR: number;
  readonly crownRY: number;
  readonly crownY: number;
  readonly atlas: AtlasRect;
  readonly cardSize: number;
  /** Sideways wander of the trunk in metres (default 0.20). */
  readonly sway?: number;
  /** 0..1: how strongly sprays hang down instead of reaching out. */
  readonly weep?: number;
  /** Moss curtains hung under the limbs. */
  readonly moss?: number;
  /** Bare dead tree: limbs and moss only. */
  readonly leafless?: boolean;
}

const TREE_CONFIG: Record<Exclude<TreeSpecies, 'spruce' | 'palm'>, TreeConfig> = {
  oak: {
    seed: 2011, height: 8.8, trunkBaseR: 0.48, trunkTopR: 0.21, buttresses: 5,
    crownStartFrac: 0.40, primaries: 7, secondariesPerPrimary: 4, cardsPerSecondary: 3,
    crownR: 3.55, crownRY: 2.75, crownY: 6.65, atlas: ATLAS_OAK, cardSize: 1.62,
  },
  birch: {
    seed: 2029, height: 10.4, trunkBaseR: 0.34, trunkTopR: 0.13, buttresses: 4,
    crownStartFrac: 0.42, primaries: 8, secondariesPerPrimary: 3, cardsPerSecondary: 3,
    crownR: 2.70, crownRY: 3.45, crownY: 7.70, atlas: ATLAS_BIRCH, cardSize: 1.46,
  },
  elder: {
    seed: 2053, height: 11.4, trunkBaseR: 0.84, trunkTopR: 0.34, buttresses: 6,
    crownStartFrac: 0.40, primaries: 10, secondariesPerPrimary: 5, cardsPerSecondary: 4,
    crownR: 5.10, crownRY: 3.55, crownY: 8.35, atlas: ATLAS_OAK, cardSize: 1.36,
  },
  mistoak: {
    seed: 3011, height: 7.6, trunkBaseR: 0.46, trunkTopR: 0.20, buttresses: 6,
    crownStartFrac: 0.36, primaries: 7, secondariesPerPrimary: 4, cardsPerSecondary: 3,
    crownR: 3.00, crownRY: 2.30, crownY: 5.70, atlas: ATLAS2_MIST_OAK, cardSize: 1.46, sway: 0.55, moss: 6,
  },
  rainforest: {
    seed: 3023, height: 12.2, trunkBaseR: 0.50, trunkTopR: 0.24, buttresses: 7,
    crownStartFrac: 0.60, primaries: 8, secondariesPerPrimary: 4, cardsPerSecondary: 3,
    crownR: 4.30, crownRY: 2.05, crownY: 10.10, atlas: ATLAS2_RAINFOREST, cardSize: 1.78, sway: 0.30,
  },
  willow: {
    seed: 3037, height: 7.4, trunkBaseR: 0.44, trunkTopR: 0.19, buttresses: 6,
    crownStartFrac: 0.38, primaries: 7, secondariesPerPrimary: 4, cardsPerSecondary: 3,
    crownR: 3.25, crownRY: 2.35, crownY: 5.60, atlas: ATLAS2_WILLOW, cardSize: 1.95, sway: 0.45, weep: 0.85, moss: 8,
  },
  snag: {
    seed: 3049, height: 6.4, trunkBaseR: 0.34, trunkTopR: 0.13, buttresses: 5,
    crownStartFrac: 0.38, primaries: 6, secondariesPerPrimary: 2, cardsPerSecondary: 0,
    crownR: 2.60, crownRY: 2.10, crownY: 4.90, atlas: ATLAS2_MOSS, cardSize: 1.2, sway: 0.40, moss: 9, leafless: true,
  },
  // Flat umbrella crown on a high fork
  acacia: {
    seed: 4013, height: 6.6, trunkBaseR: 0.30, trunkTopR: 0.15, buttresses: 4,
    crownStartFrac: 0.46, primaries: 8, secondariesPerPrimary: 5, cardsPerSecondary: 3,
    crownR: 4.10, crownRY: 0.95, crownY: 5.75, atlas: ATLAS3_ACACIA, cardSize: 1.42, sway: 0.42,
  },
  dead: {
    seed: 4027, height: 5.4, trunkBaseR: 0.30, trunkTopR: 0.12, buttresses: 4,
    crownStartFrac: 0.40, primaries: 6, secondariesPerPrimary: 2, cardsPerSecondary: 1,
    crownR: 2.10, crownRY: 1.70, crownY: 4.20, atlas: ATLAS3_TWIGS, cardSize: 1.45, sway: 0.45,
  },
};

const GOLDEN_ANGLE = 2.399963229728653;

/**
 * Two-segment drooping leaf card whose bottom edge centre is exactly `root`, growing along `dir`.
 * vColor packs (sway flex, crown AO, flutter phase); normals follow the crown volume, not the card plane.
 */
function addRootedLeafCard(
  dst: RawMeshBuilder,
  root: THREE.Vector3,
  dir: THREE.Vector3,
  right: THREE.Vector3,
  size: number,
  rect: AtlasRect,
  segments: 1 | 2,
  normalAt: (p: THREE.Vector3, out: THREE.Vector3) => void,
  aoAt: (p: THREE.Vector3) => number,
  treeHeight: number,
  phase: number,
  droopFrac = 0.16,
): void {
  const base = dst.pos.length / 3;
  const hw = size * 0.5;
  const droop = size * droopFrac;
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    for (let s = -1; s <= 1; s += 2) {
      p.copy(root).addScaledVector(dir, t * size).addScaledVector(right, s * hw);
      p.y -= droop * t * t;
      normalAt(p, n);
      const h = Math.max(0, Math.min(1, root.y / treeHeight));
      dst.pos.push(p.x, p.y, p.z);
      dst.norm.push(n.x, n.y, n.z);
      dst.uv.push(s < 0 ? rect.u0 : rect.u1, rect.v0 + (rect.v1 - rect.v0) * t);
      // Same h^2 flex the bark shader uses at this height, so a card sways rigidly with the limb that carries it
      dst.col.push(h * h, aoAt(p), phase);
    }
  }
  for (let i = 0; i < segments; i++) {
    const a = base + i * 2;
    dst.idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
}

interface Limb {
  readonly pts: THREE.Vector3[];
  readonly radii: number[];
  readonly depth: number;
}

function limbPoint(l: Limb, u: number, outP: THREE.Vector3, outT: THREE.Vector3): number {
  const f = Math.max(0, Math.min(0.9999, u)) * (l.pts.length - 1);
  const i = Math.floor(f);
  const k = f - i;
  outP.copy(l.pts[i]).lerp(l.pts[i + 1], k);
  outT.copy(l.pts[i + 1]).sub(l.pts[i]).normalize();
  return l.radii[i] + (l.radii[i + 1] - l.radii[i]) * k;
}

function bezierLimb(a: THREE.Vector3, c: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number, segs: number, depth: number): Limb {
  const pts: THREE.Vector3[] = [];
  const radii: number[] = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const k = 1 - t;
    pts.push(new THREE.Vector3(
      k * k * a.x + 2 * k * t * c.x + t * t * b.x,
      k * k * a.y + 2 * k * t * c.y + t * t * b.y,
      k * k * a.z + 2 * k * t * c.z + t * t * b.z,
    ));
    radii.push(r0 + (r1 - r0) * Math.pow(t, 0.8));
  }
  return { pts, radii, depth };
}

interface CardSpec {
  readonly root: THREE.Vector3;
  readonly dir: THREE.Vector3;
  readonly right: THREE.Vector3;
  readonly size: number;
  readonly lobe: THREE.Vector3;
  readonly phase: number;
  readonly depth: number;
  readonly keepMid: boolean;
  readonly rect?: AtlasRect;
  readonly droop?: number;
}

interface TreePlan {
  readonly height: number;
  readonly trunkBaseR: number;
  readonly atlas: AtlasRect;
  readonly trunk: Limb;
  readonly roots: Array<{ ang: number; reach: number }>;
  readonly primaries: Primary[];
  readonly cards: CardSpec[];
  readonly normalAt: (lobe: THREE.Vector3) => (p: THREE.Vector3, out: THREE.Vector3) => void;
  readonly aoAt: (p: THREE.Vector3) => number;
  /** Many thin boughs (spruce): fewer tube sides per limb. */
  readonly slimLimbs?: boolean;
}

interface Primary { readonly limb: Limb; readonly secondaries: Limb[] }

export function buildForestTree(species: TreeSpecies): ForestTreeGeos {
  const tree = species === 'palm' ? buildPalm() : emitTreeLods(species === 'spruce' ? planSpruce() : planBroadleaf(TREE_CONFIG[species]));
  if (TREE_SPECIES_INFO[species].set === 3) {
    // Dry country: no moss at the trunk foot (vColor.b drives the bark shader's moss)
    for (const g of [tree.trunk.near, tree.trunk.mid]) {
      const c = g.attributes.color as THREE.BufferAttribute;
      for (let i = 0; i < c.count; i++) c.setZ(i, 0);
    }
  }
  return tree;
}

function planBroadleaf(cfg: TreeConfig): TreePlan {
  const rand = mulberry32(cfg.seed);
  const sway = cfg.sway ?? 0.20;

  // ---- 1. Trunk: tapered, gently swaying, sunk 0.85 m so it never floats on slopes ----
  const leanX = (rand() - 0.5) * 0.5;
  const leanZ = (rand() - 0.5) * 0.5;
  const trunkTopY = cfg.height * 0.80;
  const trunkPts: THREE.Vector3[] = [];
  const trunkRads: number[] = [];
  const trunkSteps = 6;
  for (let i = 0; i <= trunkSteps; i++) {
    const t = i / trunkSteps;
    const flare = Math.pow(Math.max(0, 1 - t * 3.8), 2.2) * cfg.trunkBaseR * 0.55;
    trunkPts.push(new THREE.Vector3(
      leanX * t + Math.sin(t * 3.4) * sway * t,
      -0.85 + t * (trunkTopY + 0.85),
      leanZ * t + Math.cos(t * 2.9) * sway * t,
    ));
    trunkRads.push(Math.max(cfg.trunkTopR * 0.85, cfg.trunkBaseR * (1 - t * 0.64) + flare));
  }
  const trunk: Limb = { pts: trunkPts, radii: trunkRads, depth: 0 };
  const trunkAtY = (y: number, out: THREE.Vector3): number => {
    const tmp = new THREE.Vector3();
    return limbPoint(trunk, (y + 0.85) / (trunkTopY + 0.85), out, tmp);
  };

  // ---- 2. Root buttresses ----
  const roots: Array<{ ang: number; reach: number }> = [];
  for (let r = 0; r < cfg.buttresses; r++) {
    roots.push({
      ang: (r / cfg.buttresses) * Math.PI * 2 + (rand() - 0.5) * 0.32,
      reach: cfg.trunkBaseR * (1.42 + rand() * 0.42),
    });
  }

  // ---- 3. Limbs. Tips are placed on an inner ellipsoid so the cards growing past them form the rounded crown ----
  const crownC = new THREE.Vector3(leanX * 0.7, cfg.crownY, leanZ * 0.7);
  const onCrown = (az: number, el: number, f: number) => new THREE.Vector3(
    crownC.x + Math.cos(el) * Math.cos(az) * cfg.crownR * f,
    crownC.y + Math.sin(el) * cfg.crownRY * f,
    crownC.z + Math.cos(el) * Math.sin(az) * cfg.crownR * f,
  );

  const primaries: Primary[] = [];
  const addSecondaries = (limb: Limb, az: number, el: number, count: number, spread: number): Limb[] => {
    const out: Limb[] = [];
    const start = new THREE.Vector3();
    const tan = new THREE.Vector3();
    for (let s = 0; s < count; s++) {
      const u = 0.40 + (s / Math.max(1, count - 1)) * 0.46;
      const r = limbPoint(limb, u, start, tan);
      const side = s % 2 === 0 ? 1 : -1;
      const tip = onCrown(
        az + side * spread * (0.55 + rand() * 0.55),
        Math.max(-0.42, Math.min(1.45, el + (rand() - 0.42) * 0.85)),
        0.66 + rand() * 0.12,
      );
      const ctrl = start.clone().lerp(tip, 0.5).addScaledVector(tan, start.distanceTo(tip) * 0.16);
      out.push(bezierLimb(start.clone(), ctrl, tip, Math.max(0.035, r * 0.72), 0.018, 3, 2));
    }
    return out;
  };

  for (let b = 0; b < cfg.primaries; b++) {
    const k = b / (cfg.primaries - 1);
    const az = b * GOLDEN_ANGLE + (rand() - 0.5) * 0.35;
    const el = -0.20 + Math.pow(k, 1.15) * 1.02 + (rand() - 0.5) * 0.12;
    const tip = onCrown(az, el, 0.56 + rand() * 0.08);
    const baseY = Math.min(cfg.height * (cfg.crownStartFrac + k * (0.76 - cfg.crownStartFrac)), tip.y - 0.25);
    const base = new THREE.Vector3();
    const tr = trunkAtY(baseY, base);
    const len = base.distanceTo(tip);
    const ctrl = base.clone().lerp(tip, 0.52);
    ctrl.y += len * 0.06;
    const limb = bezierLimb(base, ctrl, tip, tr * (0.52 + rand() * 0.10), Math.max(0.03, tr * 0.16), 4, 1);
    primaries.push({ limb, secondaries: addSecondaries(limb, az, el, cfg.secondariesPerPrimary, 0.62) });
  }
  // Leader continuing the trunk into the crown top, with side branches spread all round
  {
    const base = trunkPts[trunkSteps].clone();
    const tip = onCrown(rand() * 6.28, 1.38, 0.58);
    const limb = bezierLimb(base, base.clone().lerp(tip, 0.5), tip, trunkRads[trunkSteps], 0.03, 3, 1);
    const secondaries: Limb[] = [];
    const n = cfg.secondariesPerPrimary + 1;
    for (let s = 0; s < n; s++) {
      const start = new THREE.Vector3();
      const tan = new THREE.Vector3();
      const r = limbPoint(limb, 0.15 + (s / n) * 0.8, start, tan);
      const sTip = onCrown((s / n) * Math.PI * 2 + rand() * 0.5, 0.72 + rand() * 0.42, 0.70);
      const ctrl = start.clone().lerp(sTip, 0.5).addScaledVector(tan, 0.18);
      secondaries.push(bezierLimb(start.clone(), ctrl, sTip, Math.max(0.035, r * 0.7), 0.018, 3, 2));
    }
    primaries.push({ limb, secondaries });
  }

  // ---- 4. Leaf card roots on the outer part of every secondary and primary ----
  const cards: CardSpec[] = [];
  const emitCard = (limb: Limb, u: number, sideSign: number, lobe: THREE.Vector3, sizeMul: number, keepMid: boolean) => {
    const root = new THREE.Vector3();
    const tan = new THREE.Vector3();
    limbPoint(limb, u, root, tan);
    const outward = new THREE.Vector3(
      (root.x - crownC.x) / cfg.crownR, (root.y - crownC.y) / cfg.crownRY, (root.z - crownC.z) / cfg.crownR,
    ).normalize();
    const side = new THREE.Vector3().crossVectors(tan, outward);
    if (side.lengthSq() < 0.02) side.set(Math.cos(u * 9), 0.2, Math.sin(u * 9));
    side.normalize();
    const dir = tan.clone().multiplyScalar(0.62)
      .addScaledVector(outward, 0.46)
      .addScaledVector(side, sideSign * 0.80)
      .add(new THREE.Vector3((rand() - 0.5) * 0.5, 0.10 + (rand() - 0.5) * 0.45, (rand() - 0.5) * 0.5))
      .normalize();
    if (cfg.weep) dir.lerp(new THREE.Vector3(outward.x * 0.55, -0.85, outward.z * 0.55), cfg.weep * 0.75).normalize();
    // Roll each card so its face looks outwards/upwards with a wide random spread: no view direction sees only edges
    const face = outward.clone().multiplyScalar(0.55)
      .add(new THREE.Vector3((rand() - 0.5) * 1.5, 0.42 + (rand() - 0.5) * 1.1, (rand() - 0.5) * 1.5));
    const right = new THREE.Vector3().crossVectors(dir, face);
    if (right.lengthSq() < 0.02) right.crossVectors(dir, new THREE.Vector3(0.3, 1, 0.2));
    right.normalize();
    cards.push({ root, dir, right, size: cfg.cardSize * sizeMul * (0.88 + rand() * 0.26), lobe, phase: rand(), depth: limb.depth, keepMid, droop: cfg.weep ? 0.16 + cfg.weep * 0.26 : undefined });
  };

  let midCounter = 0;
  for (const pr of cfg.leafless ? [] : primaries) {
    const lobe = pr.limb.pts[pr.limb.pts.length - 1].clone();
    emitCard(pr.limb, 1, 0, lobe, 1.06, true);
    emitCard(pr.limb, 0.80, rand() < 0.5 ? 1 : -1, lobe, 0.94, false);
    for (const sec of pr.secondaries) {
      emitCard(sec, 1, 0, lobe, 1.0, true);
      for (let c = 1; c < cfg.cardsPerSecondary; c++) {
        emitCard(sec, 1 - (c / cfg.cardsPerSecondary) * 0.78, c % 2 === 0 ? 1 : -1, lobe, 0.96, (midCounter++ % 3) === 0);
      }
    }
  }

  // Moss curtains under the middle of random limbs
  for (let m = 0; m < (cfg.moss ?? 0); m++) {
    const pr = primaries[m % (primaries.length - 1)];
    const limb = m % 3 === 2 ? pr.limb : pr.secondaries[m % pr.secondaries.length];
    const root = new THREE.Vector3();
    const tan = new THREE.Vector3();
    limbPoint(limb, 0.42 + rand() * 0.45, root, tan);
    const right = new THREE.Vector3(tan.x, 0, tan.z);
    if (right.lengthSq() < 0.01) right.set(1, 0, 0);
    cards.push({
      root, dir: new THREE.Vector3(0, -1, 0), right: right.normalize(), size: 0.85 + rand() * 0.65, lobe: root.clone(),
      phase: rand(), depth: limb.depth, keepMid: m % 2 === 0, rect: ATLAS2_MOSS, droop: 0,
    });
  }

  // ---- 5. Crown shading: ellipsoid + bough-lobe normals, AO from depth inside the crown ----
  const tmpA = new THREE.Vector3();
  const makeNormalAt = (lobe: THREE.Vector3) => (p: THREE.Vector3, out: THREE.Vector3) => {
    tmpA.copy(p).sub(lobe);
    if (tmpA.lengthSq() > 1e-5) tmpA.normalize();
    out.set(
      (p.x - crownC.x) / (cfg.crownR * cfg.crownR),
      (p.y - crownC.y) / (cfg.crownRY * cfg.crownRY),
      (p.z - crownC.z) / (cfg.crownR * cfg.crownR),
    );
    if (out.lengthSq() > 1e-8) out.normalize();
    out.multiplyScalar(0.70).addScaledVector(tmpA, 0.42);
    out.y += 0.18;
    out.normalize();
  };
  const aoAt = (p: THREE.Vector3): number => {
    const dx = (p.x - crownC.x) / cfg.crownR;
    const dy = (p.y - crownC.y) / cfg.crownRY;
    const dz = (p.z - crownC.z) / cfg.crownR;
    const d = Math.max(0, Math.min(1, (Math.hypot(dx, dy, dz) - 0.20) / 0.80));
    const shell = d * d * (3 - 2 * d);
    const up = Math.max(0, Math.min(1, dy * 0.5 + 0.5));
    return (0.46 + 0.54 * shell) * (0.78 + 0.22 * up);
  };

  return { height: cfg.height, trunkBaseR: cfg.trunkBaseR, atlas: cfg.atlas, trunk, roots, primaries, cards, normalAt: makeNormalAt, aoAt };
}

/** Spruce: straight leader with whorls of drooping boughs whose needle fans lie flat along each bough. */
function planSpruce(): TreePlan {
  const rand = mulberry32(3061);
  const height = 10.2;
  const baseR = 0.30;
  const lean = (rand() - 0.5) * 0.25;
  const trunkPts: THREE.Vector3[] = [];
  const radii: number[] = [];
  for (let i = 0; i <= 7; i++) {
    const t = i / 7;
    trunkPts.push(new THREE.Vector3(lean * t * t, -0.85 + t * (height - 0.25 + 0.85), Math.sin(t * 2.6) * 0.08));
    radii.push(baseR * (1 - t * 0.90) + Math.pow(Math.max(0, 1 - t * 5), 2) * baseR * 0.45);
  }
  // The last 1.4 m is a separate leader limb that carries the crown tip
  const trunk: Limb = { pts: trunkPts.slice(0, 7), radii: radii.slice(0, 7), depth: 0 };
  const trunkSpan = trunkPts[6].y + 0.85;
  const roots: TreePlan['roots'] = [];
  for (let r = 0; r < 5; r++) roots.push({ ang: (r / 5) * Math.PI * 2 + rand() * 0.4, reach: baseR * (1.5 + rand() * 0.4) });

  const reachAt = (y: number) => 2.55 * Math.pow(Math.max(0, 1 - (y - 1.2) / (height - 0.9)), 0.82) + 0.22;
  const primaries: Primary[] = [];
  const cards: CardSpec[] = [];
  const tmp = new THREE.Vector3();
  const addFan = (limb: Limb, u: number, yaw: number, size: number, keepMid: boolean) => {
    const root = new THREE.Vector3();
    const tan = new THREE.Vector3();
    limbPoint(limb, u, root, tan);
    const dir = tan.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    dir.y -= 0.10 + rand() * 0.16;
    dir.normalize();
    const right = new THREE.Vector3().crossVectors(dir, new THREE.Vector3((rand() - 0.5) * 0.9, 1, (rand() - 0.5) * 0.9)).normalize();
    cards.push({ root, dir, right, size, lobe: root.clone(), phase: rand(), depth: 1, keepMid, droop: 0.22 });
  };

  const tiers = 13;
  for (let i = 0; i < tiers; i++) {
    const k = i / (tiers - 1);
    const y = 1.15 + Math.pow(k, 0.92) * (trunkPts[6].y - 1.35);
    const n = k < 0.45 ? 6 : k < 0.8 ? 5 : 4;
    for (let b = 0; b < n; b++) {
      const az = (b / n) * Math.PI * 2 + i * 0.74 + (rand() - 0.5) * 0.34;
      const yb = y + (rand() - 0.5) * 0.30;
      const len = reachAt(yb) * (0.82 + rand() * 0.30);
      const base = new THREE.Vector3();
      const tr = limbPoint(trunk, (yb + 0.85) / trunkSpan, base, tmp);
      const out = new THREE.Vector3(Math.cos(az), 0, Math.sin(az));
      const sag = (0.34 - k * 0.62) * len;
      const tip = base.clone().addScaledVector(out, len * 0.72);
      tip.y -= sag * 0.55;
      const ctrl = base.clone().addScaledVector(out, len * 0.40);
      ctrl.y -= sag * 0.62;
      const limb = bezierLimb(base, ctrl, tip, Math.max(0.028, tr * 0.34), 0.012, 3, 1);
      primaries.push({ limb, secondaries: [] });
      const size = Math.max(0.55, len * 0.50);
      addFan(limb, 1, 0, size, true);
      addFan(limb, 0.76, 0.66, size, b % 2 === 0);
      addFan(limb, 0.76, -0.66, size, b % 2 === 1);
      if (len > 0.9) {
        addFan(limb, 0.46, 0.80, size * 0.92, b % 2 === 1);
        addFan(limb, 0.46, -0.80, size * 0.92, false);
      }
    }
  }
  // Leader tip
  const top = trunkPts[7];
  const leader = bezierLimb(trunkPts[6].clone(), trunkPts[6].clone().lerp(top, 0.5), top.clone().add(new THREE.Vector3(0, 0.25, 0)), radii[6] * 0.9, 0.012, 2, 1);
  primaries.push({ limb: leader, secondaries: [] });
  for (let a = 0; a < 5; a++) {
    const at = leader.pts[a < 3 ? 1 : 2];
    cards.push({
      root: at.clone(), dir: new THREE.Vector3(0, 1, 0), right: new THREE.Vector3(Math.cos(a * 1.05), 0, Math.sin(a * 1.05)),
      size: a < 3 ? 1.35 : 0.8, lobe: at.clone(), phase: rand(), depth: 1, keepMid: a < 2 || a === 3, droop: 0,
    });
  }

  return {
    height, trunkBaseR: baseR, atlas: ATLAS2_SPRUCE, trunk, roots, primaries, cards, slimLimbs: true,
    normalAt: () => (p, out) => {
      out.set(p.x - lean * 0.5, 0, p.z);
      if (out.lengthSq() > 1e-6) out.normalize();
      out.y = 0.62;
      out.normalize();
    },
    aoAt: (p) => {
      const d = Math.min(1, Math.hypot(p.x, p.z) / Math.max(0.3, reachAt(p.y)));
      return (0.44 + 0.56 * d * d * (3 - 2 * d)) * (0.80 + 0.20 * Math.min(1, Math.max(0, p.y / height)));
    },
  };
}

/** Near and mid meshes. Mid keeps every limb that still carries a card. */
function emitTreeLods(plan: TreePlan): ForestTreeGeos {
  const { trunk, roots, primaries, cards, height, trunkBaseR, aoAt } = plan;
  const trunkGeo = {} as Record<TreeLod, THREE.BufferGeometry>;
  const canopyGeo = {} as Record<TreeLod, THREE.BufferGeometry>;
  const attachment = {} as Record<TreeLod, TreeAttachmentInfo>;
  for (const lod of ['near', 'mid'] as const) {
    const near = lod === 'near';
    const wood = createBuilder();
    const info: TreeAttachmentInfo = { limbs: [], cardRoots: [] };
    const addLimb = (l: Limb, segs: number) => {
      addTaperedTube(wood, l.pts, l.radii, segs, l.depth * 1.2, height);
      for (let i = 0; i + 1 < l.pts.length; i++) {
        info.limbs.push({ a: l.pts[i], b: l.pts[i + 1], ra: l.radii[i], rb: l.radii[i + 1], depth: l.depth });
      }
    };
    addLimb(trunk, near ? 9 : 5);
    for (const { ang, reach } of roots) {
      const c = Math.cos(ang);
      const s = Math.sin(ang);
      const rr = trunkBaseR * 0.58;
      const b0 = trunkBaseR * 0.14;
      addTaperedTube(
        wood,
        [
          new THREE.Vector3(c * b0, 0.92, s * b0),
          new THREE.Vector3(c * reach * 0.55, 0.18, s * reach * 0.55),
          new THREE.Vector3(c * reach, -0.22, s * reach),
          new THREE.Vector3(c * reach * 1.18, -0.82, s * reach * 1.18),
        ],
        [rr * 0.85, rr * 0.72, rr * 0.42, rr * 0.18],
        near ? 5 : 4, 0, height,
      );
    }
    for (const pr of primaries) {
      addLimb(pr.limb, plan.slimLimbs ? (near ? 4 : 3) : near ? 6 : 4);
      for (const sec of pr.secondaries) addLimb(sec, near ? 4 : 3);
    }

    const leaves = createBuilder();
    for (const c of cards) {
      if (!near && !c.keepMid) continue;
      addRootedLeafCard(
        leaves, c.root, c.dir, c.right, near ? c.size : c.size * 1.34, c.rect ?? plan.atlas, near ? 2 : 1,
        plan.normalAt(c.lobe), aoAt, height, c.phase, c.droop,
      );
      info.cardRoots.push({ p: c.root, depth: c.depth });
    }
    trunkGeo[lod] = finalizeBuilder(wood, false);
    canopyGeo[lod] = finalizeBuilder(leaves, false);
    attachment[lod] = info;
  }

  return { trunk: trunkGeo, canopy: canopyGeo, attachment };
}

/**
 * Coconut palm (~7 m): curved ringed trunk and a crown of long fronds that rise, arch over and hang. Near fronds are folded
 * along the rachis (V section), mid fronds are flat strips.
 */
function buildPalm(): ForestTreeGeos {
  const height = 7.6;
  const trunkTop = new THREE.Vector3(0.95, 6.0, 0.18);
  const trunkGeo = {} as Record<TreeLod, THREE.BufferGeometry>;
  const canopyGeo = {} as Record<TreeLod, THREE.BufferGeometry>;
  const attachment = {} as Record<TreeLod, TreeAttachmentInfo>;
  const up = new THREE.Vector3(0, 1, 0);

  for (const lod of ['near', 'mid'] as const) {
    const near = lod === 'near';
    const rand = mulberry32(4001);
    const wood = createBuilder();
    const info: TreeAttachmentInfo = { limbs: [], cardRoots: [] };
    const pts: THREE.Vector3[] = [];
    const radii: number[] = [];
    const steps = near ? 14 : 6;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      // Leans out at the base and straightens towards the light
      pts.push(new THREE.Vector3(trunkTop.x * Math.sin(t * Math.PI * 0.5), -0.85 + t * (trunkTop.y + 0.85), trunkTop.z * t * t));
      const ring = near && i % 2 === 1 ? 1.07 : 1; // old leaf scars
      radii.push((0.155 - 0.045 * t + Math.pow(Math.max(0, 1 - t * 4), 2) * 0.16) * ring);
    }
    addTaperedTube(wood, pts, radii, near ? 8 : 5, 0, height);
    for (let i = 0; i < steps; i++) info.limbs.push({ a: pts[i], b: pts[i + 1], ra: radii[i], rb: radii[i + 1], depth: 0 });
    // Fibrous crown shaft the fronds grow from
    const shaft = [trunkTop.clone().addScaledVector(up, -0.10), trunkTop.clone().addScaledVector(up, 0.28), trunkTop.clone().addScaledVector(up, 0.62)];
    const shaftR = [0.15, 0.19, 0.07];
    addTaperedTube(wood, shaft, shaftR, near ? 7 : 4, 0, height);
    for (let i = 0; i < 2; i++) info.limbs.push({ a: shaft[i], b: shaft[i + 1], ra: shaftR[i], rb: shaftR[i + 1], depth: 1 });

    const leaves = createBuilder();
    const fronds = near ? 19 : 11;
    const segs = near ? 5 : 3;
    const flexH = trunkTop.y / height;
    for (let f = 0; f < fronds; f++) {
      const k = f / (fronds - 1); // 0 = oldest, hanging; 1 = youngest, upright
      const az = f * GOLDEN_ANGLE + (rand() - 0.5) * 0.3;
      const out = new THREE.Vector3(Math.cos(az), 0, Math.sin(az));
      const side = new THREE.Vector3(-out.z, 0, out.x);
      const len = (2.75 + rand() * 0.55) * (k > 0.85 ? 0.72 : 1) * (near ? 1 : 1.05);
      const half = len * (near ? 0.29 : 0.34);
      let elev = -0.32 + k * 1.62 + (rand() - 0.5) * 0.18;
      const bend = (1.30 + rand() * 0.45) * (1.1 - k * 0.35);
      const p = trunkTop.clone().addScaledVector(up, 0.12 + k * 0.36).addScaledVector(out, 0.10);
      info.cardRoots.push({ p: p.clone(), depth: 1 });
      const phase = rand();
      const roll = (rand() - 0.5) * 0.5;
      const base = leaves.pos.length / 3;
      const across = near ? [-1, 0, 1] : [-1, 1];
      for (let s = 0; s <= segs; s++) {
        const t = s / segs;
        const dir = out.clone().multiplyScalar(Math.cos(elev)).addScaledVector(up, Math.sin(elev));
        const nrm = new THREE.Vector3().crossVectors(side, dir).normalize();
        if (nrm.y < 0) nrm.negate();
        const right = side.clone().addScaledVector(nrm, roll).normalize();
        for (const a of across) {
          // Leaflet rows droop from the rachis: V section, deeper towards the tip
          const q = p.clone().addScaledVector(right, a * half).addScaledVector(nrm, near && a !== 0 ? -half * (0.28 + t * 0.22) : 0);
          leaves.pos.push(q.x, q.y, q.z);
          const n = nrm.clone().multiplyScalar(0.62).addScaledVector(right, a * 0.35).addScaledVector(out, 0.30 * t).add(new THREE.Vector3(0, 0.25, 0)).normalize();
          leaves.norm.push(n.x, n.y, n.z);
          leaves.uv.push(ATLAS3_PALM.u0 + (ATLAS3_PALM.u1 - ATLAS3_PALM.u0) * (a * 0.5 + 0.5), ATLAS3_PALM.v0 + (ATLAS3_PALM.v1 - ATLAS3_PALM.v0) * t);
          leaves.col.push(flexH * flexH, Math.min(1, 0.44 + t * 0.50 + k * 0.12), phase);
        }
        p.addScaledVector(dir, len / segs);
        elev -= bend / segs * (0.55 + t * 0.9);
      }
      const w = across.length;
      for (let s = 0; s < segs; s++) {
        for (let a = 0; a + 1 < w; a++) {
          const i0 = base + s * w + a;
          leaves.idx.push(i0, i0 + 1, i0 + w, i0 + 1, i0 + w + 1, i0 + w);
        }
      }
    }
    trunkGeo[lod] = finalizeBuilder(wood, false);
    canopyGeo[lod] = finalizeBuilder(leaves, false);
    attachment[lod] = info;
  }
  return { trunk: trunkGeo, canopy: canopyGeo, attachment };
}
