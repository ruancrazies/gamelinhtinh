/**
 * Phase 1C Per-Region Signature Landforms (pure TypeScript — zero Three.js / DOM / I/O).
 *
 * Adds unmistakable geological landforms to every region on top of the Phase 1B macro shape
 * (WorldShapeV2), blended smoothly by Voronoi RegionBlend weights and protected around:
 *  - Hub City (getHubMask -> exact 0.0000 m),
 *  - All dry WORLD_SITES / towns (flatRadius pads never flooded or broken),
 *  - S1 two-layer mountain horizon in [11]/[4],
 *  - S2 clear sky corridor at (2040, -6000, y = 1100 m),
 *  - S3 submarine trench at (-16100, -180) in [6].
 *
 * Signature landforms per GDD & KE_HOACH:
 *  - [10] Vùng Đất Cháy: Mount Ashkar stratovolcano cone, collapsed circular caldera, breached lava rift & parasitic cone
 *  - [19] Sa Mạc Cát Đỏ: Wind-sculpted asymmetric barchan/transverse erg sand dunes & 3 flat-top sandstone mesas
 *  - [9]  Vách Gió Hú & [12] Cao Nguyên Đá Vụn: Stepped tectonic plateau terraces & wind-incised canyons
 *  - [18] Hồ Gương Bạc: Organic multi-lobed karst sinkhole lake (-22 m deep), karst rim, central shrine islet & stone causeway
 *  - [8]  Đầm Lầy Vảy Xanh: Interlocking braided swamp channels/pools (< SEA_LEVEL) weaving around raised dry hummocks
 *  - [14] Quần Đảo Hồng Nguyệt: Breached volcanic caldera ring, inner lagoon cove & stepped shrine terraces (zero step walls)
 *  - [4]/[5]: Alpine arêtes & glacial cirque alcoves
 *  - [17]: Glacial U-shaped troughs & lateral moraines
 *  - [21]: Tilted fault-block cuesta spine (razorback ridges)
 *  - [20]: Emerald karst tower knolls (Guilin-style)
 *  - [2]/[13]: Dendritic forest ridges & mossy valley hummocks
 *  - [1]/[11]/[7]/[15]: Alluvial terraces, rolling steppe swells & coastal beach berms
 */
import { simplexFbm2D, simplexRidged2D } from './rng.ts';
import type { RegionId } from './regions.ts';
import { WORLD_SITES } from './worldSites.ts';
import type { RegionBlendV2 } from './worldShapeV2.ts';

const SEA_LEVEL = -0.6;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function ss(a: number, b: number, x: number): number {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Isotropic rotated Simplex ridged multifractal — zero X/Z square lattice blocks! */
function ridged(x: number, z: number, freq: number, seed: number, oct = 3): number {
  return simplexRidged2D(x * freq, z * freq, seed, oct);
}

/** Isotropic rotated Simplex fBm — zero X/Z square lattice blocks! */
function isoFbm(x: number, z: number, freq: number, seed: number, oct = 2): number {
  return simplexFbm2D(x * freq, z * freq, seed, oct);
}

/**
 * Smooth stair-step terracing function: keeps gentle flat benches separated by crisp
 * but walkable tectonic risers (never vertical discontinuities).
 */
function smoothTerrace(h: number, stepH: number, strength: number, phase = 0): number {
  const s = (h + phase) / stepH;
  const base = Math.floor(s);
  const f = s - base;
  // Walkable geological bench (~42% flat ledge, ~58% smooth riser -> keeps max gradient < 3.0 m/m!)
  const stepped = base + ss(0.42, 0.98, f);
  return lerp(h, stepped * stepH - phase, strength);
}

/** Key landmark anchors for Phase 1C landforms (pre-resolved in world metres). */
export const LANDFORM_ANCHORS = {
  /** Mount Ashkar stratovolcano caldera center on Island L6 [10] (SE of site_ashkar & town_tro_den). */
  volcano10: { x: 15650, z: 15850, rimRadius: 880, outerRadius: 2950 },
  /** Secondary parasitic cinder cone on SW flank of L6 [10]. */
  parasiticCone10: { x: 13950, z: 16850, radius: 780 },
  /** Hồ Gương Bạc karst sinkhole lake center around site_lake_shrine (-7680, 7625) in [18]. */
  sinkholeLake18: { x: -7680, z: 7625, avgRadius: 1220, isletRadius: 235 },
  /** Three flat-top sandstone mesas in Sa Mạc Cát Đỏ [19] (well clear of pyramid/oasis/town). */
  mesas19: [
    { x: 2550, z: 8350, rx: 640, rz: 430, rot: -0.35, lift: 122 },
    { x: 1650, z: 5650, rx: 520, rz: 360, rot: 0.32, lift: 98 },
    { x: 1180, z: 9680, rx: 520, rz: 360, rot: -0.22, lift: 96 },
  ] as const,
  /** Visible rocky spring & palm oasis basin at the foot of the eastern [19] mesa (source of desert river, >1.1 km clear of pyramid). */
  desertSpring19: { x: 2380, z: 8820, radius: 260 },
  /** Main volcanic caldera ring of Quần Đảo Hồng Nguyệt [14] (L7, keeping town_oni & site_oni_shrine on rim/ridge). */
  caldera14: { x: 24050, z: -1950, rimRadius: 940 },
} as const;

export interface SitePadGuard {
  x: number;
  z: number;
  innerR: number;
  outerR: number;
}

const SITE_PAD_GUARDS: readonly SitePadGuard[] = WORLD_SITES.filter(
  (s) => s.region !== '6' && s.region !== '6b' && s.id !== 'site_lake_shrine',
).map((s) => {
  const baseR = Math.max(s.flatRadius ?? 65, s.id === 'site_hub' ? 520 : 95);
  return {
    x: s.x,
    z: s.z,
    innerR: baseR * 1.15,
    outerR: baseR * 2.4 + 140,
  };
});

/** Pre-filters site pad guards to only those intersecting a tile AABB (0-2 sites vs 35). */
export function filterLandformSiteGuards(minX: number, maxX: number, minZ: number, maxZ: number): readonly SitePadGuard[] {
  const out: SitePadGuard[] = [];
  for (let i = 0; i < SITE_PAD_GUARDS.length; i++) {
    const g = SITE_PAD_GUARDS[i];
    if (g.x + g.outerR >= minX && g.x - g.outerR <= maxX && g.z + g.outerR >= minZ && g.z - g.outerR <= maxZ) {
      out.push(g);
    }
  }
  return out;
}

/**
 * Returns a [0..1] damping factor that smoothly fades landform perturbations to 0 over
 * Hub City and over every settlement/site pad (except site_lake_shrine which has its own islet).
 */
export function getLandformSiteMask(x: number, z: number, guards: readonly SitePadGuard[] = SITE_PAD_GUARDS): number {
  // Fast Hub check
  const hubD = Math.hypot(x, z);
  if (hubD < 760) return 0;
  let mask = hubD < 1150 ? ss(760, 1150, hubD) : 1;

  for (let i = 0; i < guards.length; i++) {
    const g = guards[i];
    const dx = x - g.x;
    const dz = z - g.z;
    const dSq = dx * dx + dz * dz;
    if (dSq < g.outerR * g.outerR) {
      const d = Math.sqrt(dSq);
      mask = Math.min(mask, ss(g.innerR, g.outerR, d));
      if (mask <= 0) return 0;
    }
  }
  return mask;
}

function weightOfBlend(blend: RegionBlendV2, rid: RegionId): number {
  let w = 0;
  const ids = blend.ids;
  const bw = blend.w;
  if (ids[0] === rid) w += bw[0];
  if (ids[1] === rid) w += bw[1];
  if (ids[2] === rid) w += bw[2];
  if (ids[3] === rid) w += bw[3];
  return w;
}

/**
 * Computes the karst sinkhole lake mask (0..1) for Hồ Gương Bạc [18] — also reused by
 * moisture computation and river outflow junction.
 */
export function getSinkholeLake18Factor(x: number, z: number, seed: number): {
  inBasin: number;
  inWater: number;
  onIslet: number;
  onCauseway: number;
} {
  const c = LANDFORM_ANCHORS.sinkholeLake18;
  const dx = x - c.x;
  const dz = z - c.z;
  const d = Math.hypot(dx, dz);
  if (d > 2400) return { inBasin: 0, inWater: 0, onIslet: 0, onCauseway: 0 };

  // Multi-lobed organic karst shoreline perturbation (isotropic Simplex — zero square blocks!)
  const ang = Math.atan2(dz, dx);
  const lobe =
    1 +
    0.18 * Math.sin(ang * 3 + 0.7) +
    0.11 * Math.cos(ang * 5 - 1.2) +
    (isoFbm(x, z, 0.0014, seed + 1811, 2) - 0.5) * 0.34;
  const lakeR = c.avgRadius * lobe;

  // Keep NE shore dry under town_guong_bac (-6451, 6435) and SW shore dry under town_ho_bac (-9600, 8892)
  const dGuongBac = Math.hypot(x - -6451, z - 6435);
  const dHoBac = Math.hypot(x - -9600, z - 8892);
  const townClear = ss(320, 620, Math.min(dGuongBac, dHoBac));

  // Central terraced rock islet under site_lake_shrine (-7680, 7625)
  const isletLobe = 1 + 0.16 * Math.sin(ang * 4 - 0.5) + (isoFbm(x, z, 0.004, seed + 1823, 2) - 0.5) * 0.2;
  const isletR = c.isletRadius * isletLobe;
  const onIslet = 1 - ss(isletR * 0.72, isletR * 1.18, d);

  // Natural narrow stone causeway connecting the central islet toward NE shore (toward town_guong_bac)
  const ux = 0.718;
  const uz = -0.696;
  const along = dx * ux + dz * uz;
  const perp = Math.abs(-dx * uz + dz * ux);
  const cwWobble = (isoFbm(x, z, 0.003, seed + 1831, 2) - 0.5) * 32;
  const onCauseway =
    along > isletR * 0.6 && along < lakeR * 1.08
      ? (1 - ss(22, 54, Math.abs(perp + cwWobble))) * ss(isletR * 0.55, isletR * 0.9, along)
      : 0;

  const inBasin = (1 - ss(lakeR * 0.78, lakeR * 1.52, d)) * townClear;
  const rawWater = (1 - ss(lakeR * 0.84, lakeR * 1.02, d)) * townClear;
  const inWater = rawWater * (1 - Math.max(onIslet, onCauseway));
  return { inBasin, inWater, onIslet, onCauseway };
}

/**
 * Evaluates swamp braided channel wetness (0..1) in Đầm Lầy Vảy Xanh [8] — isotropic Simplex!
 */
export function getSwampChannel8Factor(x: number, z: number, seed: number): number {
  if (x < -4800 || x > 4400 || z < 10600 || z > 19800) return 0;
  // Smooth 1.2 km bounding envelope (eliminates the hard horizontal cutoff at z = 10800!)
  const envX = ss(-4800, -3600, x) * (1 - ss(3200, 4400, x));
  const envZ = ss(10600, 12000, z) * (1 - ss(18600, 19800, z));
  const env = envX * envZ;
  if (env <= 0.001) return 0;

  const wx = x + (isoFbm(x, z, 0.0008, seed + 801, 2) - 0.5) * 420;
  const wz = z + (isoFbm(x + 19, z - 13, 0.0008, seed + 809, 2) - 0.5) * 420;
  const b1 = Math.abs(isoFbm(wx, wz, 0.00145, seed + 821, 3) - 0.5) * 2;
  const b2 = Math.abs(isoFbm(wx + 41, wz - 27, 0.0019, seed + 827, 2) - 0.5) * 2;
  const channel1 = 1 - ss(0.055, 0.17, b1);
  const channel2 = 1 - ss(0.045, 0.145, b2);
  const poolN = isoFbm(wx - 7, wz + 11, 0.0011, seed + 839, 3);
  const pool = 1 - ss(0.28, 0.42, poolN);
  return clamp(Math.max(channel1, channel2 * 0.85, pool * 0.9) * env, 0, 1);
}

/**
 * Applies Phase 1C per-region signature landforms on top of the Phase 1B height `baseH`.
 * Purely deterministic and C1-continuous everywhere.
 */
export function applySignatureLandformsV2(
  x: number,
  z: number,
  baseH: number,
  coast: number,
  blend: RegionBlendV2,
  seed: number,
  tileGuards: readonly SitePadGuard[] = SITE_PAD_GUARDS,
): number {
  // Special offshore treatment for [14] Quần Đảo Hồng Nguyệt (breached volcanic caldera archipelago)
  if (coast < 0) {
    if (x > 18800 && z > -6500 && z < 4500 && baseH > -40) {
      return applyArchipelago14Landform(x, z, baseH, seed);
    }
    return baseH;
  }

  // Smooth coastal fade (accounts for strait coast gradient > 1) so landforms never create sheer coastal cliffs
  const inland = ss(90, 880, coast);
  if (inland <= 0) return baseH;

  const siteMask = getLandformSiteMask(x, z, tileGuards);

  let h = baseH;

  // --- [10] Vùng Đất Cháy: Stratovolcano cone + collapsed circular caldera + breached rift + parasitic cone ---
  const w10 = weightOfBlend(blend, '10');
  if (w10 > 0.01) {
    const v = LANDFORM_ANCHORS.volcano10;
    const dx = x - v.x;
    const dz = z - v.z;
    const d = Math.hypot(dx, dz);
    let h10 = h;

    if (d < v.outerRadius * 1.3) {
      const ang = Math.atan2(dz, dx);
      // Radial volcanic ribs (flank ridges) + jagged rim variation
      const ribs = Math.pow(0.5 + 0.5 * Math.cos(ang * 11 + isoFbm(x, z, 0.0012, seed + 1011, 2) * 3.2), 1.7);
      const rimNoise = (isoFbm(x, z, 0.0018, seed + 1019, 2) - 0.5) * 68;
      const effRimR = v.rimRadius * (1 + 0.09 * Math.sin(ang * 3 + 0.4) + 0.06 * Math.cos(ang * 5 - 0.8));

      // Outer stratovolcano flank rising steeply to the caldera rim
      const outerCone = Math.pow(1 - ss(effRimR * 0.72, v.outerRadius, d), 1.35);
      const rimRidge = Math.exp(-Math.pow((d - effRimR) / 290, 2));
      h10 += outerCone * (250 + ribs * 42) + rimRidge * (85 + rimNoise);

      // Collapsed caldera interior bowl (drops dramatically inside rim)
      if (d < effRimR * 1.15) {
        const bowl = 1 - ss(effRimR * 0.58, effRimR * 1.06, d);
        // Flat cooled basalt floor (~280 m) with a glowing central lava vent dipping below SEA_LEVEL (-3.2 m)
        const vent = 1 - ss(95, 230, d);
        const domeRing = Math.exp(-Math.pow((d - 280) / 110, 2)) * 58;
        const floorTarget = 265 + domeRing;
        h10 = lerp(h10, floorTarget, bowl * 0.92);
        // Central magma pit triggers WaterSystem's inland [10] lava rendering!
        h10 = lerp(h10, -3.5, vent * 0.96);
      }

      // Walkable breached lava rift opening WNW toward site_ashkar (angle ~ -2.6 rad)
      let dAng = Math.abs(ang - -2.65);
      if (dAng > Math.PI) dAng = Math.PI * 2 - dAng;
      if (dAng < 0.48 && d > 210 && d < effRimR * 1.65) {
        const breachMask = (1 - ss(0.11, 0.46, dAng)) * ss(180, 340, d) * (1 - ss(effRimR * 1.1, effRimR * 1.65, d));
        h10 = lerp(h10, Math.min(h10, 315), breachMask * 0.78);
      }
    }

    // Secondary parasitic cinder cone on SW flank
    const pc = LANDFORM_ANCHORS.parasiticCone10;
    const dpc = Math.hypot(x - pc.x, z - pc.z);
    if (dpc < pc.radius * 1.3) {
      const cone = Math.pow(1 - ss(0, pc.radius * 1.25, dpc), 1.45);
      const crater = 1 - ss(95, 220, dpc);
      h10 += cone * 155 - crater * 58;
    }

    // Cooled basalt lava ridges across [10]
    const lavaFlow = (ridged(x, z, 0.0022, seed + 1033, 2) - 0.42) * 24;
    h10 += lavaFlow;

    h = lerp(h, h10, w10 * inland * siteMask);
  }

  // --- [19] Sa Mạc Cát Đỏ: Wind-sculpted asymmetric barchan/transverse erg dunes + 3 sandstone mesas ---
  const w19 = weightOfBlend(blend, '19');
  if (w19 > 0.01) {
    let h19 = h;
    // Wind direction ~26 deg (WNW -> ESE): organic crescentic/barchan erg waves that curve, fork & break up naturally
    const cosW = 0.899;
    const sinW = 0.438;
    const u0 = x * cosW + z * sinW;
    const v0 = -x * sinW + z * cosW;
    const warpMacro = (isoFbm(x, z, 0.00048, seed + 1901, 3) - 0.5) * 760;
    const warpMid = (isoFbm(x + 17, z - 23, 0.00145, seed + 1907, 2) - 0.5) * 240;
    const crestBreak = isoFbm(v0 + 5.3, u0 - 8.1, 0.0009, seed + 1913, 2);
    const u = u0 + warpMacro + warpMid;

    // Smooth C1 asymmetric dune wave (avoids sharp derivative kink at phase=0/0.72!)
    const ang1 = (u / 410) * Math.PI * 2;
    const wave1 = 0.5 + 0.5 * Math.sin(ang1 + 0.42 * Math.sin(ang1));
    const u2 = (u0 * 0.82 - v0 * 0.57) + warpMacro * 0.55 - warpMid * 0.6;
    const ang2 = (u2 / 215) * Math.PI * 2;
    const wave2 = 0.5 + 0.5 * Math.sin(ang2 + 0.38 * Math.sin(ang2));

    // Smooth warped border fade across the 500-800 m transition band (zero straight dune cutoff!)
    const borderNoise = (isoFbm(x, z, 0.0012, seed + 1929, 2) - 0.5) * 0.32;
    const w19Soft = ss(0.12, 0.88, w19 + borderNoise * (1 - Math.abs(2 * w19 - 1)));

    const ergDensity = ss(0.24, 0.76, isoFbm(x, z, 0.00042, seed + 1919, 2)) * (0.45 + 0.55 * crestBreak);
    const oasisQuiet = ss(320, 780, Math.hypot(x - -1766, z - 6972));
    // Also quiet dunes around the desert canyon spring basin
    const spr = LANDFORM_ANCHORS.desertSpring19;
    const dSpr = Math.hypot(x - spr.x, z - spr.z);
    const springQuiet = ss(spr.radius * 0.9, spr.radius * 2.2, dSpr);
    const duneDelta = ((wave1 - 0.45) * 32 + (wave2 - 0.48) * 12) * (0.35 + 0.65 * ergDensity) * oasisQuiet * springQuiet;
    h19 += duneDelta;

    // Visible recessed rocky spring amphitheater at the foot of the eastern sandstone mesa (source of desert river!)
    if (dSpr < spr.radius * 2.4) {
      const bowl = 1 - ss(spr.radius * 0.5, spr.radius * 2.1, dSpr);
      h19 = lerp(h19, Math.min(h19, 44), bowl * 0.75);
    }

    // Three dramatic flat-top sandstone mesas / buttes (Monument Valley style with terraced caprock)
    for (let i = 0; i < LANDFORM_ANCHORS.mesas19.length; i++) {
      const m = LANDFORM_ANCHORS.mesas19[i];
      const dx = x - m.x;
      const dz = z - m.z;
      const cm = Math.cos(m.rot);
      const sm = Math.sin(m.rot);
      const lx = (dx * cm - dz * sm) / m.rx;
      const lz = (dx * sm + dz * cm) / m.rz;
      const r = Math.hypot(lx, lz);
      if (r < 1.65) {
        const edgeNoise = (isoFbm(x, z, 0.0032, seed + 1951 + i * 17, 2) - 0.5) * 0.28;
        const re = r + edgeNoise;
        const cap = 1 - ss(0.56, 0.78, re);
        const bench = 1 - ss(0.74, 1.04, re);
        const skirt = 1 - ss(0.95, 1.52, re);
        const targetCap = baseH + m.lift + (isoFbm(x, z, 0.004, seed + 1973, 2) - 0.5) * 3.5;
        const targetBench = baseH + m.lift * 0.46;
        let hm = lerp(h19, baseH + m.lift * 0.22, skirt * 0.75);
        hm = lerp(hm, targetBench, bench * 0.85);
        hm = lerp(hm, targetCap, cap * 0.96);
        h19 = hm;
      }
    }

    h = lerp(h, h19, w19Soft * inland * siteMask);
  }

  // --- [9] Vách Gió Hú & [12] Cao Nguyên Đá Vụn: Stepped tectonic terraces & wind canyons ---
  const w9 = weightOfBlend(blend, '9');
  const w12 = weightOfBlend(blend, '12');
  if (w9 > 0.01 || w12 > 0.01) {
    const wTerr = clamp(w9 + w12, 0, 1);
    const stepH = w9 >= w12 ? 48 : 40;
    const strataTilt = (isoFbm(x, z, 0.00045, seed + 9121, 2) - 0.5) * 28;
    let hT = smoothTerrace(h, stepH, 0.60, strataTilt);

    const canyonWarp = (isoFbm(x, z, 0.0007, seed + 9133, 2) - 0.5) * 520;
    const cAxis = w9 >= w12 ? x * 0.62 + z * 0.78 + canyonWarp : x * 0.76 - z * 0.65 + canyonWarp;
    const cBand = Math.abs(Math.sin((cAxis / 1350) * Math.PI));
    const canyonCut = (1 - ss(0.05, 0.24, cBand)) * ss(95, 220, h);
    hT -= canyonCut * (w9 >= w12 ? 50 : 44);

    hT = smoothTerrace(hT, stepH * 0.5, 0.18, strataTilt * 0.5);

    h = lerp(h, hT, wTerr * inland * siteMask);
  }

  // --- [18] Hồ Gương Bạc: Deep karst sinkhole lake + steep karst rim + central shrine islet + stone causeway ---
  const w18 = weightOfBlend(blend, '18');
  if (w18 > 0.01) {
    const lake = getSinkholeLake18Factor(x, z, seed);
    let h18 = h;
    if (lake.inBasin > 0.001) {
      const rimRing = lake.inBasin * (1 - lake.inWater) * (1 - lake.onIslet) * (1 - lake.onCauseway);
      const karstCrags = (ridged(x, z, 0.0024, seed + 1847, 2) - 0.35) * 26;
      h18 += rimRing * (22 + karstCrags) * siteMask;

      if (lake.inWater > 0.001) {
        const floorNoise = (isoFbm(x, z, 0.0025, seed + 1861, 2) - 0.5) * 6;
        const deepTarget = -21.5 + floorNoise;
        const drop = Math.pow(lake.inWater, 0.72);
        h18 = lerp(h18, deepTarget, drop);
      }

      if (lake.onIslet > 0.001) {
        const isletH = 9.5 + (isoFbm(x, z, 0.005, seed + 1873, 2) - 0.5) * 3.5;
        h18 = lerp(h18, isletH, lake.onIslet);
      }

      if (lake.onCauseway > 0.001) {
        const cwH = 2.6 + (isoFbm(x, z, 0.006, seed + 1889, 2) - 0.5) * 1.1;
        h18 = Math.max(h18, lerp(SEA_LEVEL - 1.5, cwH, lake.onCauseway));
      }
    }
    h18 += (ridged(x, z, 0.0016, seed + 1891, 2) - 0.45) * 12 * (1 - lake.inWater) * siteMask;
    h = lerp(h, h18, w18 * inland);
  }

  // --- [8] Đầm Lầy Vảy Xanh: Braided swamp channels & shallow pools weaving around raised dry hummocks ---
  const w8 = weightOfBlend(blend, '8');
  if (w8 > 0.01) {
    const ch = getSwampChannel8Factor(x, z, seed);
    let h8 = lerp(h, 2.2 + Math.min(h, 14) * 0.35, 0.58 * siteMask);
    const hummock = Math.pow(isoFbm(x, z, 0.0032, seed + 853, 2), 1.4) * 5.2;
    h8 += hummock * (1 - ch) * siteMask;
    const waterCarve = ch * siteMask;
    if (waterCarve > 0.01) {
      const poolBed = SEA_LEVEL - 1.25 - isoFbm(x, z, 0.004, seed + 863, 2) * 0.9;
      h8 = lerp(h8, poolBed, Math.pow(waterCarve, 0.85));
    }
    h = lerp(h, h8, w8 * inland);
  }

  // --- [4] Thiết Sơn & [5] Đỉnh Thiên Trụ: Alpine arêtes & glacial cirque alcoves ---
  const wAlpine = weightOfBlend(blend, '4') + weightOfBlend(blend, '5');
  if (wAlpine > 0.01) {
    const s2Quiet = ss(950, 1850, Math.hypot(x - 2040, z - -6000)) * ss(850, 1550, Math.hypot(x - 1820, z - -5100));
    const highMask = ss(155, 360, h) * s2Quiet;
    if (highMask > 0.005) {
      const arete = (ridged(x, z, 0.00135, seed + 4501, 3) - 0.42) * 58;
      const cirqueN = isoFbm(x + 17, z - 23, 0.00095, seed + 4517, 2);
      const cirqueScoop = -Math.pow(ss(0.62, 0.92, cirqueN), 1.6) * 44;
      h += (arete + cirqueScoop) * wAlpine * highMask * inland * siteMask;
    }
  }

  // --- [17] Băng Nguyên Cực Bắc: Glacial U-shaped troughs & lateral moraine ridges ---
  const w17 = weightOfBlend(blend, '17');
  if (w17 > 0.01) {
    const gWarp = (isoFbm(x, z, 0.00045, seed + 1701, 2) - 0.5) * 900;
    const troughWave = Math.abs(Math.sin(((x + gWarp + z * 0.22) / 2100) * Math.PI));
    const uTrough = Math.pow(troughWave, 0.55) - 0.52;
    const moraine = (ridged(x, z, 0.0019, seed + 1723, 2) - 0.48) * 26;
    const glacierDelta = uTrough * 54 * ss(35, 160, h) + moraine;
    h += glacierDelta * w17 * inland * siteMask;
  }

  // --- [21] Bán Đảo Kiếm Gãy: Tilted fault-block cuesta ridges (shattered blade spine) ---
  const w21 = weightOfBlend(blend, '21');
  if (w21 > 0.01) {
    const u = (x * 0.34 + z * 0.94) + (isoFbm(x, z, 0.0008, seed + 2101, 2) - 0.5) * 380;
    const angC = (u / 620) * Math.PI * 2;
    const cuesta = 0.5 + 0.5 * Math.sin(angC + 0.48 * Math.sin(angC));
    const scarpDelta = (cuesta - 0.45) * 46 * ss(30, 140, h);
    h += scarpDelta * w21 * inland * siteMask;
  }

  // --- [20] Rừng Mưa Lục Bảo: Guilin-style mossy karst knolls & humid ravines ---
  const w20 = weightOfBlend(blend, '20');
  if (w20 > 0.01) {
    const knoll = Math.pow(isoFbm(x, z, 0.0016, seed + 2011, 3), 1.8) * 42 - 10;
    h += knoll * w20 * inland * siteMask;
  }

  // --- [2] Rừng Thế Giới Thụ & [13] Rừng Sương Mù: Undulating forest ridges & valley hollows ---
  const wForest = weightOfBlend(blend, '2') + weightOfBlend(blend, '13');
  if (wForest > 0.01) {
    const swells = (ridged(x, z, 0.0014, seed + 2131, 2) - 0.48) * 18;
    h += swells * wForest * inland * siteMask;
  }

  // --- [1]/[11]/[7]/[15]: Subtle alluvial benches, steppe swells & coastal berms ---
  const wPlains = weightOfBlend(blend, '1') + weightOfBlend(blend, '11') + weightOfBlend(blend, '7') + weightOfBlend(blend, '15');
  if (wPlains > 0.01) {
    const roll = (isoFbm(x, z, 0.0013, seed + 1117, 2) - 0.5) * 11;
    const berm = weightOfBlend(blend, '15') * Math.exp(-Math.pow((coast - 140) / 85, 2)) * 4.5;
    h += (roll + berm) * wPlains * inland * siteMask;
  }

  return h;
}

/**
 * Enhances Quần Đảo Hồng Nguyệt [14] (L7 + outer islands) with a breached volcanic caldera ring,
 * turquoise inner lagoon bay, and stepped shrine terraces — strictly C1-smooth (zero step walls).
 */
function applyArchipelago14Landform(x: number, z: number, baseH: number, seed: number): number {
  const c = LANDFORM_ANCHORS.caldera14;
  const dx = x - c.x;
  const dz = z - c.z;
  const d = Math.hypot(dx, dz);
  if (d > 2600) return baseH;

  const siteMask = getLandformSiteMask(x, z);
  const ang = Math.atan2(dz, dx);
  const rimWob = 1 + 0.11 * Math.sin(ang * 3 - 0.6) + (isoFbm(x, z, 0.0016, seed + 1409, 2) - 0.5) * 0.22;
  const effRim = c.rimRadius * rimWob;

  let dBreach = Math.abs(ang - 0.85);
  if (dBreach > Math.PI) dBreach = Math.PI * 2 - dBreach;
  const breachOpen = 1 - ss(0.28, 0.78, dBreach);

  let h = baseH;
  const landFade = ss(-8, 12, baseH);
  const rimBump = Math.exp(-Math.pow((d - effRim) / 310, 2)) * (1 - breachOpen * 0.85);
  h += rimBump * 68 * landFade * siteMask;

  const innerMask = (1 - ss(effRim * 0.46, effRim * 0.88, d)) * siteMask;
  const breachChannel = breachOpen * ss(effRim * 0.4, effRim * 0.72, d) * (1 - ss(effRim * 1.05, effRim * 1.95, d)) * siteMask;
  const lagoonBlend = Math.max(innerMask, breachChannel * 0.92);
  if (lagoonBlend > 0.01) {
    const lagoonTarget = -11.5 + (isoFbm(x, z, 0.003, seed + 1423, 2) - 0.5) * 3;
    h = lerp(h, lagoonTarget, Math.pow(lagoonBlend, 0.72));
  }

  if (h > 14 && siteMask > 0.05) {
    const terr = smoothTerrace(h, 24, 0.36);
    h = lerp(h, terr, ss(14, 48, h) * siteMask * 0.65);
  }

  return h;
}
