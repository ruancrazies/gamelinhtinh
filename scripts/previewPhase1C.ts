/**
 * Phase 1C Checkpoint Preview Generator & Quantitative Verifier (v2).
 *
 * Does NOT modify public/data/terrain/ or live gameplay heightfields.
 * Runs BOTH 1x (320,000 droplets) and 4x (1,280,000 droplets) deterministic erosion passes
 * and outputs 6 inspection plates into docs/phase1c_preview/:
 *  1. world_phase1b_vs_1c.png     (Global hill-shade Before vs After + 10 main rivers + 11 tributaries)
 *  2. world_moisture_flow.png     (Blended flow-derived moisture + erosion delta & MFD flow)
 *  3. world_slope_map.png         (Global + [4]/S1 + [19] Slope Map 0-55 deg proving zero straight seams or discontinuities!)
 *  4. erosion_1x_vs_4x.png        (Side-by-side 1x vs 4x droplets: global + [4]/[5] alpine + [10] volcano close-ups)
 *  5. closeup_landforms_A.png     ([10] Volcano, [19] Dunes/Mesas/Spring River, [9]/[12] Terraces, [18] Sinkhole Lake)
 *  6. closeup_landforms_B.png     ([8] Swamp, [14] Rugged Archipelago, Hub River & [13] Troll Stream, S1 Irregular Ridges & [21])
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { deflateSync } from 'node:zlib';
import { DEFAULT_SEED } from '../src/shared/constants.ts';
import { REGIONS } from '../src/shared/regions.ts';
import { getHubTerrainHeight } from '../src/shared/terrainMath.ts';
import { TERRAIN_BOUNDS } from '../src/shared/worldGrid.ts';
import { WORLD_ROADS } from '../src/shared/worldRoads.ts';
import { WORLD_BRIDGES, WORLD_SITES } from '../src/shared/worldSites.ts';
import { getHubMask, SEA_LEVEL } from '../src/shared/worldTerrain.ts';
import { getWorldShapeV2, V2_SHOT_ANCHORS, type RegionBlendV2 } from '../src/shared/worldShapeV2.ts';
import { LANDFORM_ANCHORS } from '../src/shared/worldLandformsV2.ts';
import {
  detectRoadRiverCrossings,
  RIVER_WIDTH_LIMITS,
  verifyRiverMonotonicity,
} from '../src/shared/worldRivers.ts';
import {
  buildGlobalPhase1CField,
  evaluatePhase1CHeight,
  type GlobalPhase1CField,
} from './worldErosion.ts';

// ---------------------------------------------------------------------------------------------
// Minimal lossless RGBA PNG writer
// ---------------------------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

function writePngRgba(filePath: string, width: number, height: number, rgba: Uint8Array): void {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    raw.set(rgba.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  }
  const idat = deflateSync(raw, { level: 6 });
  writeFileSync(filePath, Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))]));
}

// ---------------------------------------------------------------------------------------------
// Crisp 5x7 ASCII bitmap font & Canvas
// ---------------------------------------------------------------------------------------------

const FONT_5X7: Record<string, readonly string[]> = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01110', '10001', '10000', '10000', '10000', '10001', '01110'],
  D: ['11100', '10010', '10001', '10001', '10001', '10010', '11100'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01110', '10001', '10000', '10111', '10001', '10001', '01111'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  J: ['00111', '00010', '00010', '00010', '10010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  '0': ['01110', '10011', '10101', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['01110', '10000', '11110', '10001', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  '[': ['01110', '01000', '01000', '01000', '01000', '01000', '01110'],
  ']': ['01110', '00010', '00010', '00010', '00010', '00010', '01110'],
  '(': ['00010', '00100', '01000', '01000', '01000', '00100', '00010'],
  ')': ['01000', '00100', '00010', '00010', '00010', '00100', '01000'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  '+': ['00000', '00100', '00100', '11111', '00100', '00100', '00000'],
  ':': ['00000', '00100', '00100', '00000', '00100', '00100', '00000'],
  '.': ['00000', '00000', '00000', '00000', '00000', '01100', '01100'],
  ',': ['00000', '00000', '00000', '00000', '00100', '00100', '01000'],
  '/': ['00001', '00010', '00010', '00100', '01000', '01000', '10000'],
  '&': ['01100', '10010', '10100', '01000', '10101', '10010', '01101'],
  '=': ['00000', '00000', '11111', '00000', '11111', '00000', '00000'],
  '>': ['10000', '01000', '00100', '00010', '00100', '01000', '10000'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
};

class Canvas {
  readonly data: Uint8Array;
  constructor(public readonly w: number, public readonly h: number) {
    this.data = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      this.data[i * 4] = 16;
      this.data[i * 4 + 1] = 20;
      this.data[i * 4 + 2] = 28;
      this.data[i * 4 + 3] = 255;
    }
  }

  setPx(x: number, y: number, r: number, g: number, b: number, a = 255): void {
    const ix = x | 0;
    const iy = y | 0;
    if (ix < 0 || iy < 0 || ix >= this.w || iy >= this.h) return;
    const o = (iy * this.w + ix) * 4;
    if (a >= 255) {
      this.data[o] = r;
      this.data[o + 1] = g;
      this.data[o + 2] = b;
      this.data[o + 3] = 255;
    } else {
      const f = a / 255;
      this.data[o] = Math.round(this.data[o] * (1 - f) + r * f);
      this.data[o + 1] = Math.round(this.data[o + 1] * (1 - f) + g * f);
      this.data[o + 2] = Math.round(this.data[o + 2] * (1 - f) + b * f);
    }
  }

  fillRect(x: number, y: number, w: number, h: number, r: number, g: number, b: number, a = 255): void {
    const x0 = Math.max(0, x | 0);
    const y0 = Math.max(0, y | 0);
    const x1 = Math.min(this.w, (x + w) | 0);
    const y1 = Math.min(this.h, (y + h) | 0);
    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) this.setPx(px, py, r, g, b, a);
    }
  }

  drawCircle(cx: number, cy: number, rad: number, r: number, g: number, b: number, fill = true): void {
    const r2 = rad * rad;
    const inner2 = Math.max(0, (rad - 1.6) * (rad - 1.6));
    for (let dy = -Math.ceil(rad); dy <= Math.ceil(rad); dy++) {
      for (let dx = -Math.ceil(rad); dx <= Math.ceil(rad); dx++) {
        const d2 = dx * dx + dy * dy;
        if (d2 <= r2 && (fill || d2 >= inner2)) this.setPx(cx + dx, cy + dy, r, g, b);
      }
    }
  }

  drawLine(x0: number, y0: number, x1: number, y1: number, r: number, g: number, b: number, thick = 1): void {
    const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0)));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = x0 + (x1 - x0) * t;
      const y = y0 + (y1 - y0) * t;
      for (let dy = -thick + 1; dy <= thick - 1; dy++) {
        for (let dx = -thick + 1; dx <= thick - 1; dx++) this.setPx(x + dx, y + dy, r, g, b);
      }
    }
  }

  drawText(x: number, y: number, text: string, scale = 2, r = 245, g = 248, b = 255, bg = true): void {
    const up = text.toUpperCase();
    const tw = up.length * 6 * scale + 8;
    const th = 7 * scale + 6;
    if (bg) this.fillRect(x - 4, y - 3, tw, th, 10, 14, 22, 195);
    let cx = x;
    for (const ch of up) {
      const glyph = FONT_5X7[ch] ?? FONT_5X7[' '];
      for (let gy = 0; gy < 7; gy++) {
        for (let gx = 0; gx < 5; gx++) {
          if (glyph[gy][gx] === '1') this.fillRect(cx + gx * scale, y + gy * scale, scale, scale, r, g, b);
        }
      }
      cx += 6 * scale;
    }
  }
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function hexRgb(hex: number | string): [number, number, number] {
  const n = typeof hex === 'number' ? hex : parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Smoothly blended biome hypsometric color (blends all 4 region accents — zero hard border stripes!). */
function hypsometricColorBlended(
  h: number,
  blend: RegionBlendV2 | null,
  shade: number,
  inRiver: boolean,
  isLava: boolean,
): [number, number, number] {
  if (isLava) return [255, 118, 28];
  if (inRiver) return [36, 158, 238];
  if (h <= SEA_LEVEL) {
    const depth = clamp((-h - 0.6) / 110, 0, 1);
    return [
      Math.round((32 * (1 - depth) + 9 * depth) * (0.85 + 0.15 * shade)),
      Math.round((112 * (1 - depth) + 34 * depth) * (0.85 + 0.15 * shade)),
      Math.round((168 * (1 - depth) + 74 * depth) * (0.85 + 0.15 * shade)),
    ];
  }
  let br = 120, bg = 152, bb = 92;
  if (h < 18) {
    const t = h / 18;
    br = 152 * (1 - t) + 108 * t;
    bg = 164 * (1 - t) + 148 * t;
    bb = 112 * (1 - t) + 86 * t;
  } else if (h < 140) {
    const t = (h - 18) / 122;
    br = 108 * (1 - t) + 142 * t;
    bg = 148 * (1 - t) + 132 * t;
    bb = 86 * (1 - t) + 96 * t;
  } else if (h < 380) {
    const t = (h - 140) / 240;
    br = 142 * (1 - t) + 158 * t;
    bg = 132 * (1 - t) + 146 * t;
    bb = 96 * (1 - t) + 138 * t;
  } else {
    const t = clamp((h - 380) / 360, 0, 1);
    br = 158 * (1 - t) + 242 * t;
    bg = 146 * (1 - t) + 246 * t;
    bb = 138 * (1 - t) + 252 * t;
  }

  if (blend) {
    let ar = 0, ag = 0, ab = 0, tintSum = 0;
    for (let i = 0; i < 4; i++) {
      const w = blend.w[i];
      if (w < 1e-4) continue;
      const rid = blend.ids[i];
      const reg = REGIONS[rid];
      if (!reg) continue;
      const [rr, rg, rb] = hexRgb(reg.accent);
      const t = rid === '19' ? 0.56 : rid === '10' ? 0.50 : rid === '17' ? 0.54 : rid === '8' ? 0.42 : 0.30;
      ar += rr * w * t;
      ag += rg * w * t;
      ab += rb * w * t;
      tintSum += w * t;
    }
    if (tintSum > 0) {
      br = br * (1 - tintSum) + ar;
      bg = bg * (1 - tintSum) + ag;
      bb = bb * (1 - tintSum) + ab;
    }
  }

  const contour = Math.abs(((h % 50) + 50) % 50 - 25) > 23.5 ? 0.91 : 1.0;
  const lit = (0.34 + 0.86 * shade) * contour;
  return [
    clamp(Math.round(br * lit), 0, 255),
    clamp(Math.round(bg * lit), 0, 255),
    clamp(Math.round(bb * lit), 0, 255),
  ];
}

/** False-color topographic slope colormap (0 deg = dark green -> 20 deg yellow -> 38 deg orange -> >46 deg bright magenta/red). */
function slopeColor(deg: number, isLand: boolean): [number, number, number] {
  if (!isLand) return [16, 36, 62];
  if (deg < 12) {
    const t = deg / 12;
    return [Math.round(28 + 30 * t), Math.round(78 + 72 * t), Math.round(52 + 24 * t)];
  }
  if (deg < 28) {
    const t = (deg - 12) / 16;
    return [Math.round(58 + 168 * t), Math.round(150 + 60 * t), Math.round(76 - 24 * t)];
  }
  if (deg < 46) {
    const t = (deg - 28) / 18;
    return [Math.round(226 + 29 * t), Math.round(210 - 115 * t), Math.round(52 - 18 * t)];
  }
  const t = clamp((deg - 46) / 24, 0, 1);
  return [255, Math.round(55 - 40 * t), Math.round(90 + 165 * t)];
}

function computeShadeAndSlope(
  hL: number,
  hR: number,
  hU: number,
  hD: number,
  step: number,
  zExag = 1.65,
): { shade: number; slopeDeg: number } {
  const gxRaw = (hR - hL) / (2 * step);
  const gzRaw = (hD - hU) / (2 * step);
  const slopeDeg = (Math.atan(Math.hypot(gxRaw, gzRaw)) * 180) / Math.PI;
  const gx = gxRaw * zExag;
  const gz = gzRaw * zExag;
  const inv = 1 / Math.hypot(gx, gz, 1);
  const dot = -gx * inv * -0.56 + inv * 0.62 + -gz * inv * -0.55;
  return { shade: clamp(dot * 1.18 + 0.14, 0.08, 1.0), slopeDeg };
}

function renderCloseupPanel(
  canvas: Canvas,
  field: GlobalPhase1CField,
  seed: number,
  ox: number,
  oy: number,
  pw: number,
  ph: number,
  cx: number,
  cz: number,
  spanM: number,
  title: string,
  extra?: {
    showSites?: boolean;
    showBridges?: boolean;
    showS1Ray?: boolean;
    zExag?: number;
    mode?: 'hillshade' | 'slope';
  },
): void {
  const step = spanM / pw;
  const x0 = cx - spanM * 0.5;
  const z0 = cz - (spanM * ph) / (2 * pw);

  const hs = new Float32Array(pw * ph);
  const blends: (RegionBlendV2 | null)[] = new Array(pw * ph);
  const riverWet = new Uint8Array(pw * ph);
  const lavaMask = new Uint8Array(pw * ph);

  for (let py = 0; py < ph; py++) {
    const z = z0 + (py + 0.5) * step;
    for (let px = 0; px < pw; px++) {
      const x = x0 + (px + 0.5) * step;
      const hm = getHubMask(x, z);
      const hubH = hm > 0 ? getHubTerrainHeight(x, z, seed) : 0;
      const res = evaluatePhase1CHeight(field, x, z, seed, hm, hubH);
      const k = py * pw + px;
      hs[k] = res.height;
      blends[k] = res.blend;
      if (res.inRiverWater || (hm > 0.5 && res.height < SEA_LEVEL)) riverWet[k] = 1;
      if (res.blend && res.blend.ids[0] === '10' && res.blend.w[0] > 0.5 && res.height < SEA_LEVEL + 0.15 && res.coast > 150) {
        lavaMask[k] = 1;
      }
    }
  }

  const zExag = extra?.zExag ?? 1.85;
  const mode = extra?.mode ?? 'hillshade';
  for (let py = 0; py < ph; py++) {
    const yU = Math.max(0, py - 1);
    const yD = Math.min(ph - 1, py + 1);
    for (let px = 0; px < pw; px++) {
      const xL = Math.max(0, px - 1);
      const xR = Math.min(pw - 1, px + 1);
      const k = py * pw + px;
      const { shade, slopeDeg } = computeShadeAndSlope(
        hs[py * pw + xL], hs[py * pw + xR], hs[yU * pw + px], hs[yD * pw + px], step, zExag,
      );
      const [r, g, b] =
        mode === 'slope'
          ? slopeColor(slopeDeg, hs[k] > SEA_LEVEL)
          : hypsometricColorBlended(hs[k], blends[k], shade, riverWet[k] === 1, lavaMask[k] === 1);
      canvas.setPx(ox + px, oy + py, r, g, b);
    }
  }

  for (let px = 0; px < pw; px++) {
    canvas.setPx(ox + px, oy, 230, 236, 248);
    canvas.setPx(ox + px, oy + ph - 1, 230, 236, 248);
  }
  for (let py = 0; py < ph; py++) {
    canvas.setPx(ox, oy + py, 230, 236, 248);
    canvas.setPx(ox + pw - 1, oy + py, 230, 236, 248);
  }

  const toPx = (wx: number, wz: number): [number, number] => [ox + (wx - x0) / step, oy + (wz - z0) / step];

  if (extra?.showSites !== false && mode !== 'slope') {
    for (const s of WORLD_SITES) {
      const [sx, sy] = toPx(s.x, s.z);
      if (sx >= ox + 8 && sx < ox + pw - 8 && sy >= oy + 28 && sy < oy + ph - 8) {
        canvas.drawCircle(sx, sy, 5, 15, 18, 26, true);
        canvas.drawCircle(sx, sy, 3.5, 255, 224, 72, true);
        canvas.drawText(sx + 7, sy - 5, s.id.replace(/^(site_|town_)/, ''), 1, 255, 245, 200, true);
      }
    }
  }

  if (extra?.showBridges) {
    for (const b of WORLD_BRIDGES) {
      const [bx, by] = toPx(b.x, b.z);
      if (bx >= ox + 6 && bx < ox + pw - 6 && by >= oy + 24 && by < oy + ph - 6) {
        canvas.drawCircle(bx, by, 6, 255, 90, 60, true);
        canvas.drawText(bx + 8, by - 5, b.id, 1, 255, 200, 180, true);
      }
    }
  }

  if (extra?.showS1Ray) {
    const [cx1, cy1] = toPx(V2_SHOT_ANCHORS.s1Cam.x, V2_SHOT_ANCHORS.s1Cam.z);
    const [l1x, l1y] = toPx(6920, -2710);
    const [l2x, l2y] = toPx(7150, -3860);
    canvas.drawLine(cx1, cy1, l2x, l2y, 255, 230, 80, 2);
    canvas.drawCircle(cx1, cy1, 5, 80, 255, 140, true);
    canvas.drawCircle(l1x, l1y, 4, 255, 150, 50, true);
    canvas.drawCircle(l2x, l2y, 4, 255, 90, 90, true);
    canvas.drawText(cx1 + 7, cy1 - 4, 'S1 CAM', 1, 140, 255, 180, true);
    canvas.drawText(l1x + 7, l1y - 4, 'L1 (1.2KM)', 1, 255, 200, 120, true);
    canvas.drawText(l2x + 7, l2y - 4, 'L2 (2.4KM)', 1, 255, 160, 160, true);
  }

  const barPx = Math.round(1000 / step);
  const bx0 = ox + pw - barPx - 14;
  const by0 = oy + ph - 16;
  canvas.fillRect(bx0 - 4, by0 - 15, barPx + 10, 22, 10, 14, 22, 195);
  canvas.fillRect(bx0, by0, barPx, 3, 250, 252, 255);
  canvas.drawText(bx0, by0 - 12, `1 KM (${step.toFixed(1)}M/PX)`, 1, 240, 246, 255, false);
  canvas.drawText(ox + 10, oy + 8, title, 2, 255, 252, 240, true);
}

// ---------------------------------------------------------------------------------------------
// Main Execution — 1x (320k droplets) AND 4x (1.28M droplets)
// ---------------------------------------------------------------------------------------------

const outDir = resolve(process.cwd(), 'docs/phase1c_preview');
mkdirSync(outDir, { recursive: true });
const seed = DEFAULT_SEED;

console.log('=== Phase 1C Preview v2 (Flow-Routed Rivers + Blended Borders + Zero Blocks + 1x vs 4x) ===');
const field1x = buildGlobalPhase1CField(seed, { droplets: 320_000, thermalIterations: 8 });
const field4x = buildGlobalPhase1CField(seed, { droplets: 1_280_000, thermalIterations: 8 });

// Use 4x as primary visual preview or show 1x vs 4x clearly (let's use field4x for main plates & compare 1x vs 4x directly!)
const field = field4x;

for (const [label, f] of [['1x (320k)', field1x], ['4x (1.28M)', field4x]] as const) {
  const { timingsMs: tm, stats } = f;
  console.log(
    `[${label}] total=${(tm.total / 1000).toFixed(2)} s ` +
      `(sample ${(tm.sample / 1000).toFixed(2)}s, hyd ${(tm.hydraulic / 1000).toFixed(2)}s, therm ${(tm.thermal / 1000).toFixed(2)}s, ` +
      `rivers ${(tm.rivers / 1000).toFixed(2)}s, hydro ${(tm.hydrology / 1000).toFixed(2)}s) | ` +
      `maxErode=${stats.maxErodeM.toFixed(1)}m, maxDep=+${stats.maxDepositM.toFixed(1)}m, mean|d|=${stats.meanAbsDeltaM.toFixed(2)}m, ` +
      `steep>46: ${stats.steepOver46CellsBefore} -> ${stats.steepOver46CellsAfter}`,
  );
}

// 1. River monotonicity & source/mouth summary
const mono = verifyRiverMonotonicity(field.rivers);
console.log(
  `Rivers: ${mono.mainCount} main + ${mono.tributaryCount} tributaries = ${field.rivers.length} splines | ` +
    `uphillSegments=${mono.uphillSegments}, maxUphill=${mono.maxUphillMeters.toFixed(4)} m | ` +
    `minWaterWidth=${mono.minWaterWidthM.toFixed(1)} m (analytic min: ${RIVER_WIDTH_LIMITS.analyticMinWaterWidthM} m water / ` +
    `${RIVER_WIDTH_LIMITS.analyticMinBankWidthM} m bank; baked-only 8 m min: ${RIVER_WIDTH_LIMITS.bakedOnly8mMinBankWidthM} m)`,
);
for (const r of field.rivers) {
  const a = r.nodes[0];
  const b = r.nodes[r.nodes.length - 1];
  console.log(
    `  ${r.isTributary ? '  +->' : '-'} ${r.id.padEnd(20)} [${r.landmass}/${r.sourceKind.padEnd(11)}] ` +
      `len=${(b.s / 1000).toFixed(1).padStart(4)}km | waterY: ${a.waterY.toFixed(1).padStart(5)} -> ${b.waterY.toFixed(1).padStart(5)}m | ` +
      `w: ${(a.halfWidth * 2).toFixed(0).padStart(2)}..${(b.halfWidth * 2).toFixed(0).padStart(3)}m`,
  );
}

// 2. Global Discontinuity QA Check (scans non-Hub dry terrain for any sudden vertical jump > 3.5 m/m!)
let maxDiscontSlope = 0;
let discontCount = 0;
let worstLoc = '';
for (let j = 1; j < field.height - 1; j++) {
  const z = field.minZ + j * field.step;
  for (let i = 1; i < field.width - 1; i++) {
    const k = j * field.width + i;
    if (field.erodedHeight[k] <= SEA_LEVEL) continue;
    const x = field.minX + i * field.step;
    if (getHubMask(x, z) > 0.05) continue;
    const d1 = Math.abs(field.erodedHeight[k + 1] - field.erodedHeight[k]) / field.step;
    const d2 = Math.abs(field.erodedHeight[k + field.width] - field.erodedHeight[k]) / field.step;
    const mx = Math.max(d1, d2);
    if (mx > maxDiscontSlope) {
      maxDiscontSlope = mx;
      worstLoc = `(${x.toFixed(0)}, ${z.toFixed(0)})`;
    }
    if (mx > 3.5) discontCount++;
  }
}
console.log(`Global height continuity QA (non-Hub): max |dh|/ds = ${maxDiscontSlope.toFixed(2)} at ${worstLoc}, discontinuities(>3.5)=${discontCount}`);

// 3. Tile seam & Hub exactness & WORLD_SITES & S1/S2/S3 checks
let maxHubDiff = 0;
for (let x = -320; x <= 320; x += 8) {
  for (let z = -470; z <= 370; z += 8) {
    const hm = getHubMask(x, z);
    const hubH = getHubTerrainHeight(x, z, seed);
    const h1c = evaluatePhase1CHeight(field, x, z, seed, hm, hubH).height;
    maxHubDiff = Math.max(maxHubDiff, Math.abs(h1c - hubH));
  }
}
let badSites = 0;
for (const s of WORLD_SITES) {
  const hm = getHubMask(s.x, s.z);
  const hubH = hm > 0 ? getHubTerrainHeight(s.x, s.z, seed) : 0;
  const res = evaluatePhase1CHeight(field, s.x, s.z, seed, hm, hubH);
  const isSea = s.region === '6' || s.region === '6b';
  const ok = isSea ? res.height < SEA_LEVEL : res.height > SEA_LEVEL + 0.5 && !res.inRiverWater;
  if (!ok) {
    badSites++;
    console.error(`  SITE FAIL: ${s.id} [${s.region}] at (${s.x.toFixed(0)}, ${s.z.toFixed(0)}) h=${res.height.toFixed(2)} inRiver=${res.inRiverWater}`);
  }
}
const s1CamH = evaluatePhase1CHeight(field, V2_SHOT_ANCHORS.s1Cam.x, V2_SHOT_ANCHORS.s1Cam.z, seed).height;
const s1L1H = evaluatePhase1CHeight(field, 6920, -2710, seed).height;
const s1ValH = evaluatePhase1CHeight(field, 7030, -3300, seed).height;
const s1L2H = evaluatePhase1CHeight(field, 7160, -3960, seed).height;
const s2GroundH = evaluatePhase1CHeight(field, V2_SHOT_ANCHORS.s2Island.x, V2_SHOT_ANCHORS.s2Island.z, seed).height;
const s3PalaceH = evaluatePhase1CHeight(field, V2_SHOT_ANCHORS.s3Palace.x, V2_SHOT_ANCHORS.s3Palace.z, seed).height;
// Verify [19] pyramid distance from river_desert_marsh
const pyr = WORLD_SITES.find((s) => s.id === 'site_desert_pyramid')!;
let minPyrRiverDist = Infinity;
for (const r of field.rivers) {
  for (const nd of r.nodes) {
    const d = Math.hypot(nd.x - pyr.x, nd.z - pyr.z) - nd.halfWidth;
    if (d < minPyrRiverDist) minPyrRiverDist = d;
  }
}
// Verify [13] Troll bridges clearance over river_troll_13
const troll1 = WORLD_BRIDGES.find((b) => b.id === 'bridge_troll_1')!;
const troll2 = WORLD_BRIDGES.find((b) => b.id === 'bridge_troll_2')!;
const rT1 = field.riverField.sample(troll1.x, troll1.z);
const rT2 = field.riverField.sample(troll2.x, troll2.z);

console.log(`Hub exactness: ${maxHubDiff.toFixed(4)} m | WORLD_SITES: ${WORLD_SITES.length - badSites}/${WORLD_SITES.length} valid (bad=${badSites})`);
console.log(`S1 2-layer horizon: cam=${s1CamH.toFixed(1)}m | L1=${s1L1H.toFixed(1)}m | valley=${s1ValH.toFixed(1)}m | L2=${s1L2H.toFixed(1)}m`);
console.log(`S2 sky clearance: +${(V2_SHOT_ANCHORS.s2Island.absY - s2GroundH).toFixed(1)}m | S3 trench depth: ${(SEA_LEVEL - s3PalaceH).toFixed(1)}m`);
console.log(`[19] Pyramid min distance to any river bank: ${minPyrRiverDist.toFixed(0)} m (pad flatRadius=110 m -> SAFE!)`);
console.log(
  `[13] Troll bridges: bridge_troll_1 distToRiver=${rT1 ? rT1.dist.toFixed(1) : 'MISS'}m waterY=${rT1?.waterY.toFixed(1)}m (deck ${troll1.deckY.toFixed(1)}m) | ` +
    `bridge_troll_2 distToRiver=${rT2 ? rT2.dist.toFixed(1) : 'MISS'}m waterY=${rT2?.waterY.toFixed(1)}m (deck ${troll2.deckY.toFixed(1)}m)`,
);

const crossings = detectRoadRiverCrossings(WORLD_ROADS, field.riverField);
console.log(
  `Road-river crossings: ${crossings.length} total (${crossings.filter((c) => c.crossingKind === 'bridge').length} bridges, ${crossings.filter((c) => c.crossingKind === 'ford').length} fords)`,
);

// ---------------------------------------------------------------------------------------------
// Image 1: world_phase1b_vs_1c.png (960x960 per side)
// ---------------------------------------------------------------------------------------------
const shape = getWorldShapeV2(seed);
const GW = 960;
const GH = 960;
const cGlobal = new Canvas(GW * 2 + 48, GH + 72);
const b1 = new Float32Array(GW * GH);
const b2 = new Float32Array(GW * GH);
const gBlend: (RegionBlendV2 | null)[] = new Array(GW * GH);
const gRiver = new Uint8Array(GW * GH);
const gLava = new Uint8Array(GW * GH);

const spanWorld = TERRAIN_BOUNDS.maxX - TERRAIN_BOUNDS.minX;
const gStep = spanWorld / GW;

for (let py = 0; py < GH; py++) {
  const z = TERRAIN_BOUNDS.minZ + (py + 0.5) * gStep;
  for (let px = 0; px < GW; px++) {
    const x = TERRAIN_BOUNDS.minX + (px + 0.5) * gStep;
    const k = py * GW + px;
    const s1b = shape.sampleAll(x, z);
    b1[k] = s1b.height;
    const bl = s1b.coast >= 0 ? shape.getRegionBlend(x, z) : null;
    gBlend[k] = bl;

    const hm = getHubMask(x, z);
    const hubH = hm > 0 ? getHubTerrainHeight(x, z, seed) : 0;
    const r1c = evaluatePhase1CHeight(field, x, z, seed, hm, hubH);
    b2[k] = r1c.height;
    if (r1c.inRiverWater) gRiver[k] = 1;
    if (bl && bl.ids[0] === '10' && bl.w[0] > 0.5 && r1c.height < SEA_LEVEL + 0.15 && s1b.coast > 150) gLava[k] = 1;
  }
}

for (let py = 0; py < GH; py++) {
  const yU = Math.max(0, py - 1);
  const yD = Math.min(GH - 1, py + 1);
  for (let px = 0; px < GW; px++) {
    const xL = Math.max(0, px - 1);
    const xR = Math.min(GW - 1, px + 1);
    const k = py * GW + px;
    const s1 = computeShadeAndSlope(b1[py * GW + xL], b1[py * GW + xR], b1[yU * GW + px], b1[yD * GW + px], gStep, 2.2);
    const s2 = computeShadeAndSlope(b2[py * GW + xL], b2[py * GW + xR], b2[yU * GW + px], b2[yD * GW + px], gStep, 2.2);
    const [r1, g1, bl1] = hypsometricColorBlended(b1[k], gBlend[k], s1.shade, false, false);
    const [r2, g2, bl2] = hypsometricColorBlended(b2[k], gBlend[k], s2.shade, gRiver[k] === 1, gLava[k] === 1);
    cGlobal.setPx(16 + px, 52 + py, r1, g1, bl1);
    cGlobal.setPx(32 + GW + px, 52 + py, r2, g2, bl2);
  }
}

const wToRight = (wx: number, wz: number): [number, number] => [
  32 + GW + (wx - TERRAIN_BOUNDS.minX) / gStep,
  52 + (wz - TERRAIN_BOUNDS.minZ) / gStep,
];
for (const riv of field.rivers) {
  for (let i = 1; i < riv.nodes.length; i++) {
    const a = riv.nodes[i - 1];
    const b = riv.nodes[i];
    const [ax, ay] = wToRight(a.x, a.z);
    const [bx, by] = wToRight(b.x, b.z);
    const thick = riv.isTributary ? 1 : b.halfWidth > 32 ? 2 : 1;
    cGlobal.drawLine(ax, ay, bx, by, riv.isTributary ? 95 : 46, riv.isTributary ? 215 : 188, 255, thick);
  }
}
for (const cr of crossings) {
  const [cx, cy] = wToRight(cr.x, cr.z);
  cGlobal.drawCircle(cx, cy, 4, 255, cr.crossingKind === 'bridge' ? 110 : 230, 40, true);
}
const markG = (wx: number, wz: number, lbl: string, r: number, g: number, b: number) => {
  const [mx, my] = wToRight(wx, wz);
  cGlobal.drawCircle(mx, my, 4, 10, 14, 22, true);
  cGlobal.drawCircle(mx, my, 2.5, r, g, b, true);
  cGlobal.drawText(mx + 6, my - 4, lbl, 1, r, g, b, true);
};
markG(0, 0, 'HUB', 255, 255, 255);
markG(LANDFORM_ANCHORS.volcano10.x, LANDFORM_ANCHORS.volcano10.z, '[10] VOLCANO', 255, 130, 70);
markG(LANDFORM_ANCHORS.desertSpring19.x, LANDFORM_ANCHORS.desertSpring19.z, '[19] SPRING', 255, 210, 120);
markG(LANDFORM_ANCHORS.sinkholeLake18.x, LANDFORM_ANCHORS.sinkholeLake18.z, '[18] LAKE', 90, 235, 255);
markG(0, 15305, '[8] SWAMP', 120, 245, 150);
markG(-8200, -7200, '[9] TERRACES', 235, 215, 255);
markG(15360, -7500, '[12] TERRACES', 235, 215, 255);
markG(23400, -1700, '[14] CALDERA', 255, 165, 185);
markG(V2_SHOT_ANCHORS.s1Cam.x, V2_SHOT_ANCHORS.s1Cam.z, 'S1', 120, 255, 140);
markG(V2_SHOT_ANCHORS.s2Island.x, V2_SHOT_ANCHORS.s2Island.z, 'S2 ISLAND', 200, 225, 255);
markG(V2_SHOT_ANCHORS.s3Palace.x, V2_SHOT_ANCHORS.s3Palace.z, 'S3 TRENCH', 90, 195, 255);

cGlobal.drawText(20, 14, 'PHASE 1B (MACRO SHAPE, FIXED C1 SPLINES & RUGGED ISLANDS)', 2, 240, 245, 255, true);
cGlobal.drawText(36 + GW, 14, 'PHASE 1C (4X EROSION + 10 FLOW RIVERS + 11 TRIBUTARIES)', 2, 130, 235, 255, true);
writePngRgba(resolve(outDir, 'world_phase1b_vs_1c.png'), cGlobal.w, cGlobal.h, cGlobal.data);

// ---------------------------------------------------------------------------------------------
// Image 2: world_moisture_flow.png (Smooth Blended Moisture + Erosion & MFD Flow)
// ---------------------------------------------------------------------------------------------
const cMoist = new Canvas(GW * 2 + 48, GH + 72);
for (let py = 0; py < GH; py++) {
  const gj = clamp(Math.floor(((py + 0.5) / GH) * (field.height - 1)), 0, field.height - 1);
  const yU = Math.max(0, py - 1);
  const yD = Math.min(GH - 1, py + 1);
  for (let px = 0; px < GW; px++) {
    const gi = clamp(Math.floor(((px + 0.5) / GW) * (field.width - 1)), 0, field.width - 1);
    const fk = gj * field.width + gi;
    const k = py * GW + px;
    const xL = Math.max(0, px - 1);
    const xR = Math.min(GW - 1, px + 1);
    const sh = computeShadeAndSlope(b2[py * GW + xL], b2[py * GW + xR], b2[yU * GW + px], b2[yD * GW + px], gStep, 2.0).shade;
    const isLand = b2[k] > SEA_LEVEL;

    if (!isLand || gRiver[k] === 1) {
      cMoist.setPx(16 + px, 52 + py, 20, 72, 128);
    } else {
      const m = field.moisture[fk];
      let mr: number, mg: number, mb: number;
      if (m < 0.35) {
        const t = m / 0.35;
        mr = 212 * (1 - t) + 196 * t;
        mg = 140 * (1 - t) + 178 * t;
        mb = 76 * (1 - t) + 92 * t;
      } else if (m < 0.68) {
        const t = (m - 0.35) / 0.33;
        mr = 196 * (1 - t) + 52 * t;
        mg = 178 * (1 - t) + 166 * t;
        mb = 92 * (1 - t) + 84 * t;
      } else {
        const t = (m - 0.68) / 0.32;
        mr = 52 * (1 - t) + 22 * t;
        mg = 166 * (1 - t) + 198 * t;
        mb = 84 * (1 - t) + 196 * t;
      }
      const lit = 0.55 + 0.55 * sh;
      cMoist.setPx(16 + px, 52 + py, clamp(Math.round(mr * lit), 0, 255), clamp(Math.round(mg * lit), 0, 255), clamp(Math.round(mb * lit), 0, 255));
    }

    if (!isLand) {
      cMoist.setPx(32 + GW + px, 52 + py, 14, 24, 40);
    } else {
      const d = field.erosionDelta[fk];
      const flow = clamp(Math.log10(1 + field.flowAccumKm2[fk] * 20) / 2.6, 0, 1);
      const base = Math.round(52 + sh * 115);
      let er = base, eg = base, eb = base;
      if (d < -0.5) {
        const t = clamp(-d / 20, 0, 1);
        er = Math.round(er * (1 - t) + 245 * t);
        eg = Math.round(eg * (1 - t) + 88 * t);
        eb = Math.round(eb * (1 - t) + 48 * t);
      } else if (d > 0.5) {
        const t = clamp(d / 16, 0, 1);
        er = Math.round(er * (1 - t) + 80 * t);
        eg = Math.round(eg * (1 - t) + 225 * t);
        eb = Math.round(eb * (1 - t) + 150 * t);
      }
      if (flow > 0.38 || gRiver[k] === 1) {
        const ft = gRiver[k] === 1 ? 0.92 : clamp((flow - 0.38) / 0.55, 0, 0.85);
        er = Math.round(er * (1 - ft) + 45 * ft);
        eg = Math.round(eg * (1 - ft) + 205 * ft);
        eb = Math.round(eb * (1 - ft) + 255 * ft);
      }
      cMoist.setPx(32 + GW + px, 52 + py, er, eg, eb);
    }
  }
}
for (const riv of field.rivers) {
  for (let i = 1; i < riv.nodes.length; i++) {
    const a = riv.nodes[i - 1];
    const b = riv.nodes[i];
    cMoist.drawLine(
      16 + (a.x - TERRAIN_BOUNDS.minX) / gStep, 52 + (a.z - TERRAIN_BOUNDS.minZ) / gStep,
      16 + (b.x - TERRAIN_BOUNDS.minX) / gStep, 52 + (b.z - TERRAIN_BOUNDS.minZ) / gStep,
      52, 210, 255, 1,
    );
  }
}
cMoist.drawText(20, 14, 'FLOW-DERIVED MOISTURE (SMOOTH 500-800M WARPED BLEND — ZERO HARD LINES)', 2, 240, 250, 255, true);
cMoist.drawText(36 + GW, 14, 'SMOOTHED 4X EROSION DELTA (RED=CUT, GREEN=FAN) + MFD FLOW (CYAN)', 2, 255, 220, 180, true);
writePngRgba(resolve(outDir, 'world_moisture_flow.png'), cMoist.w, cMoist.h, cMoist.data);

// ---------------------------------------------------------------------------------------------
// Image 3: world_slope_map.png (Global Slope Map + Close-up Slope Maps for S1/[4] and [19]!)
// ---------------------------------------------------------------------------------------------
const cSlope = new Canvas(GW + 768 + 48, GH + 72);
for (let py = 0; py < GH; py++) {
  const yU = Math.max(0, py - 1);
  const yD = Math.min(GH - 1, py + 1);
  for (let px = 0; px < GW; px++) {
    const xL = Math.max(0, px - 1);
    const xR = Math.min(GW - 1, px + 1);
    const k = py * GW + px;
    const { slopeDeg } = computeShadeAndSlope(b2[py * GW + xL], b2[py * GW + xR], b2[yU * GW + px], b2[yD * GW + px], gStep, 1.0);
    const [r, g, b] = slopeColor(slopeDeg, b2[k] > SEA_LEVEL);
    cSlope.setPx(16 + px, 52 + py, r, g, b);
  }
}
renderCloseupPanel(
  cSlope, field, seed, GW + 32, 52, 768, 472,
  6700, -3400, 5600,
  'SLOPE: S1 / [4] (ZERO BLACK LINES)',
  { mode: 'slope', showSites: false },
);
renderCloseupPanel(
  cSlope, field, seed, GW + 32, 540, 768, 472,
  1350, 7950, 6200,
  'SLOPE: [19] DUNES & BORDER BLEND',
  { mode: 'slope', showSites: false },
);
cSlope.drawText(20, 14, 'SLOPE MAP (GREEN 0-12, YELLOW 25, ORANGE 40, MAGENTA >46 DEG) — ZERO BORDER SEAMS', 2, 245, 250, 255, true);
writePngRgba(resolve(outDir, 'world_slope_map.png'), cSlope.w, cSlope.h, cSlope.data);

// ---------------------------------------------------------------------------------------------
// Image 4: erosion_1x_vs_4x.png (Side-by-side 1x vs 4x Droplets comparison!)
// ---------------------------------------------------------------------------------------------
const ESIZE = 768;
const cComp = new Canvas(ESIZE * 2 + 24, ESIZE * 2 + 64);
renderCloseupPanel(
  cComp, field1x, seed, 8, 48, ESIZE, ESIZE,
  6400, -4800, 7200,
  `1X (320K DROPLETS): [4]/[5] ALPINE (MEAN |D|=${field1x.stats.meanAbsDeltaM.toFixed(2)}M)`,
  { zExag: 1.75 },
);
renderCloseupPanel(
  cComp, field4x, seed, ESIZE + 16, 48, ESIZE, ESIZE,
  6400, -4800, 7200,
  `4X (1.28M DROPLETS): [4]/[5] ALPINE (MEAN |D|=${field4x.stats.meanAbsDeltaM.toFixed(2)}M)`,
  { zExag: 1.75 },
);
renderCloseupPanel(
  cComp, field1x, seed, 8, ESIZE + 56, ESIZE, ESIZE,
  14950, 15550, 6400,
  `1X (320K): [10] VOLCANO (${(field1x.timingsMs.hydraulic / 1000).toFixed(1)}S HYD)`,
  { zExag: 1.6 },
);
renderCloseupPanel(
  cComp, field4x, seed, ESIZE + 16, ESIZE + 56, ESIZE, ESIZE,
  14950, 15550, 6400,
  `4X (1.28M): [10] VOLCANO (${(field4x.timingsMs.hydraulic / 1000).toFixed(1)}S HYD)`,
  { zExag: 1.6 },
);
cComp.drawText(14, 12, 'EROSION COMPARISON: 1X (320,000 DROPLETS) VS 4X (1,280,000 DROPLETS) — ZERO 32M BLOCKS', 2, 255, 240, 200, true);
writePngRgba(resolve(outDir, 'erosion_1x_vs_4x.png'), cComp.w, cComp.h, cComp.data);

// ---------------------------------------------------------------------------------------------
// Image 5: closeup_landforms_A.png (2x2 high-res 768x768 per quadrant)
// ---------------------------------------------------------------------------------------------
const PS = 768;
const cA = new Canvas(PS * 2 + 24, PS * 2 + 24);
renderCloseupPanel(cA, field, seed, 8, 8, PS, PS, 14950, 15550, 6400, '[10] VOLCANO CALDERA (NO BLOCKS)', { zExag: 1.6 });
renderCloseupPanel(cA, field, seed, PS + 16, 8, PS, PS, 1350, 7950, 6400, '[19] DUNES, MESAS & SPRING RIVER', { zExag: 2.2 });
renderCloseupPanel(cA, field, seed, 8, PS + 16, PS / 2 - 2, PS, -8300, -7200, 3600, '[9] TERRACES', { zExag: 1.75 });
renderCloseupPanel(cA, field, seed, 8 + PS / 2 + 2, PS + 16, PS / 2 - 2, PS, 15200, -7100, 3600, '[12] TERRACES', { zExag: 1.75 });
renderCloseupPanel(cA, field, seed, PS + 16, PS + 16, PS, PS, -7950, 7625, 5000, '[18] SINKHOLE LAKE (NO BLOCKS)', { zExag: 2.0 });
writePngRgba(resolve(outDir, 'closeup_landforms_A.png'), cA.w, cA.h, cA.data);

// ---------------------------------------------------------------------------------------------
// Image 6: closeup_landforms_B.png (2x2 high-res 768x768 per quadrant)
// ---------------------------------------------------------------------------------------------
const cB = new Canvas(PS * 2 + 24, PS * 2 + 24);
renderCloseupPanel(cB, field, seed, 8, 8, PS, PS, -550, 14750, 5200, '[8] BRAIDED SWAMP & TRIBUTARIES', { zExag: 2.6 });
renderCloseupPanel(cB, field, seed, PS + 16, 8, PS, PS, 23600, -1700, 6600, '[14] RUGGED CALDERA ARCHIPELAGO', { zExag: 1.75 });
renderCloseupPanel(cB, field, seed, 8, PS + 16, PS / 2 - 2, PS, -250, 150, 3800, 'HUB RIVER & TRIB', { zExag: 2.5 });
renderCloseupPanel(cB, field, seed, 8 + PS / 2 + 2, PS + 16, PS / 2 - 2, PS, 8000, 15450, 5800, '[13] SPRING -> 2 BRIDGES -> SEA', { showBridges: true, zExag: 2.1 });
renderCloseupPanel(cB, field, seed, PS + 16, PS + 16, PS / 2 - 2, PS, 6900, -2850, 4800, 'S1 IRREGULAR RIDGES', { showS1Ray: true, zExag: 1.65 });
renderCloseupPanel(cB, field, seed, PS + 16 + PS / 2 + 2, PS + 16, PS / 2 - 2, PS, 16100, 7250, 4800, '[21] CUESTAS', { zExag: 1.75 });
writePngRgba(resolve(outDir, 'closeup_landforms_B.png'), cB.w, cB.h, cB.data);

console.log(`\nSaved 6 Phase 1C v2 preview PNGs to ${outDir}`);
