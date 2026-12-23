/**
 * Phase 4A Stage 1 — CC0 Bark PBR KTX2 Fetcher + Procedural Botanical Foliage Atlas Builder.
 *
 * 1. Downloads 2 verified CC0 1.0 Poly Haven bark textures (`bark_brown_02`, `bark_willow`) at 1k
 *    and compresses Diffuse, nor_gl, and ARM into GPU-compressed KTX2 (`apps/client/public/assets/textures/foliage/`).
 * 2. Generates crisp high-resolution procedural botanical atlases with RGB edge dilation (zero alpha fringe!)
 *    and height-derived tangent-space normal maps:
 *    - `foliage_atlas_albedo.png` (1024x1024 RGBA):
 *        Slot (0,0) u[0.00..0.50] v[0.50..1.00]: Ancient Elven Oak leafy branchlet, rooted at bottom-centre
 *        Slot (1,0) u[0.50..1.00] v[0.50..1.00]: Woodland Birch/Willow leafy branchlet, rooted at bottom-centre
 *        Slot (0,1) u[0.00..0.28] v[0.00..0.50]: Arching Woodland Fern frond
 *        Slot (0,1b) u[0.28..0.50] v[0.00..0.50]: Lush Woodland Grass & Sedge tuft
 *        Slot (1,1a) u[0.50..0.76] v[0.00..0.50]: Red-Steppe thorny dry scrub branch
 *        Slot (1,1b) u[0.76..1.00] v[0.00..0.50]: Arid Steppe dry grass tuft
 *    - `foliage_atlas_normal.png` (1024x1024 RGB tangent-space normal map)
 *    - `leaf_litter_decal.png` (512x512 RGBA fallen woodland leaves & twigs)
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import { encodeToKTX2 } from 'ktx2-encoder';

interface BarkDef {
  readonly id: string;
  readonly polyHavenId: string;
  readonly label: string;
}

const BARK_MATERIALS: readonly BarkDef[] = [
  { id: 'bark_oak', polyHavenId: 'bark_brown_02', label: 'Deep furrowed oak & elder world-tree bark' },
  { id: 'bark_birch', polyHavenId: 'bark_willow', label: 'Lighter ridged woodland willow/birch bark' },
];

const BARK_TEX_SIZE = 1024;
const CACHE_DIR = resolve('cache/textures_raw');
const OUT_DIR = resolve('apps/client/public/assets/textures/foliage');

interface PolyHavenFiles {
  Diffuse?: Record<string, Record<string, { url: string }>>;
  nor_gl?: Record<string, Record<string, { url: string }>>;
  arm?: Record<string, Record<string, { url: string }>>;
}

function pickUrl(mapObj?: Record<string, Record<string, { url: string }>>): string {
  if (!mapObj) throw new Error('Missing map entry in Poly Haven files response');
  const res = mapObj['1k'] ?? mapObj['2k'];
  if (!res) throw new Error('Missing 1k/2k resolution');
  const fmt = res.png ?? res.jpg;
  if (!fmt?.url) throw new Error('Missing png/jpg URL');
  return fmt.url;
}

async function downloadCached(url: string, localPath: string): Promise<Buffer> {
  if (existsSync(localPath)) return readFileSync(localPath);
  console.log(`  Downloading ${url} ...`);
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`HTTP ${resp.status} downloading ${url}`);
  const buf = Buffer.from(await resp.arrayBuffer());
  writeFileSync(localPath, buf);
  return buf;
}

async function encodePngToKtx2(pngBuffer: Buffer, kind: 'albedo' | 'normal' | 'arm'): Promise<Uint8Array> {
  const imageDecoder = async (buffer: Uint8Array) => {
    const { data, info } = await sharp(buffer)
      .resize(BARK_TEX_SIZE, BARK_TEX_SIZE, { fit: 'fill' })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    return {
      width: info.width,
      height: info.height,
      data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
    };
  };

  if (kind === 'albedo') {
    return encodeToKTX2(new Uint8Array(pngBuffer), {
      isKTX2File: true,
      isUASTC: false,
      qualityLevel: 200,
      compressionLevel: 2,
      generateMipmap: true,
      isPerceptual: true,
      isSetKTX2SRGBTransferFunc: true,
      imageDecoder,
    });
  }
  return encodeToKTX2(new Uint8Array(pngBuffer), {
    isKTX2File: true,
    isUASTC: true,
    isNormalMap: kind === 'normal',
    uastcLDRQualityLevel: 2,
    enableRDO: true,
    rdoQualityLevel: 1.5,
    needSupercompression: true,
    generateMipmap: true,
    isPerceptual: false,
    isSetKTX2SRGBTransferFunc: false,
    imageDecoder,
  });
}

// ---------- Deterministic PRNG for Procedural Botanical Atlas ----------
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class CanvasBuf {
  public readonly w: number;
  public readonly h: number;
  public readonly rgba: Float32Array;
  public readonly height: Float32Array;

  constructor(w: number, h: number) {
    this.w = w;
    this.h = h;
    this.rgba = new Float32Array(w * h * 4);
    this.height = new Float32Array(w * h);
  }

  public blendPx(x: number, y: number, r: number, g: number, b: number, a: number, hVal: number): void {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h || a <= 0.001) return;
    const idx = y * this.w + x;
    const i4 = idx * 4;
    const dstA = this.rgba[i4 + 3];
    const outA = a + dstA * (1 - a);
    if (outA <= 0.0001) return;
    this.rgba[i4] = (r * a + this.rgba[i4] * dstA * (1 - a)) / outA;
    this.rgba[i4 + 1] = (g * a + this.rgba[i4 + 1] * dstA * (1 - a)) / outA;
    this.rgba[i4 + 2] = (b * a + this.rgba[i4 + 2] * dstA * (1 - a)) / outA;
    this.rgba[i4 + 3] = Math.min(1, outA);
    this.height[idx] = Math.max(this.height[idx], hVal * a + this.height[idx] * (1 - a));
  }

  public drawSegment(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    r0: number,
    r1: number,
    col: [number, number, number],
    hBase = 0.45,
  ): void {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len = Math.hypot(dx, dy);
    if (len < 0.5) return;
    const steps = Math.ceil(len * 1.5);
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const cx = x0 + dx * t;
      const cy = y0 + dy * t;
      const rad = r0 + (r1 - r0) * t;
      const minX = Math.floor(cx - rad - 1);
      const maxX = Math.ceil(cx + rad + 1);
      const minY = Math.floor(cy - rad - 1);
      const maxY = Math.ceil(cy + rad + 1);
      for (let py = minY; py <= maxY; py++) {
        for (let px = minX; px <= maxX; px++) {
          const d = Math.hypot(px - cx, py - cy);
          if (d > rad + 0.8) continue;
          const cov = Math.min(1, Math.max(0, (rad + 0.6 - d) / 1.1));
          const cyl = Math.sqrt(Math.max(0.05, 1 - Math.min(1, (d / Math.max(0.5, rad)) ** 2)));
          const shade = 0.65 + 0.45 * cyl;
          this.blendPx(px, py, col[0] * shade, col[1] * shade, col[2] * shade, cov, hBase + cyl * 0.28);
        }
      }
    }
  }

  public drawLeaf(
    cx: number,
    cy: number,
    angle: number,
    length: number,
    width: number,
    baseCol: [number, number, number],
    tipCol: [number, number, number],
    lobes: number,
    serration: number,
    hLayer: number,
    clip?: [number, number, number, number],
  ): void {
    const ca = Math.cos(angle);
    const sa = Math.sin(angle);
    const rad = Math.max(length, width) + 4;
    let minX = Math.floor(cx - rad);
    let maxX = Math.ceil(cx + rad);
    let minY = Math.floor(cy - rad);
    let maxY = Math.ceil(cy + rad);
    if (clip) {
      minX = Math.max(minX, clip[0]);
      minY = Math.max(minY, clip[1]);
      maxX = Math.min(maxX, clip[2]);
      maxY = Math.min(maxY, clip[3]);
    }

    for (let py = minY; py <= maxY; py++) {
      for (let px = minX; px <= maxX; px++) {
        const rx = px - cx;
        const ry = py - cy;
        // Local coords: u along leaf length [0..1], v across leaf [-1..1]
        const uPx = rx * ca + ry * sa;
        const vPx = -rx * sa + ry * ca;
        const u = uPx / length;
        if (u < -0.02 || u > 1.03) continue;
        // Natural botanical teardrop/elliptic leaf profile with optional oak lobes or serration
        const baseProfile = Math.sin(Math.pow(Math.max(0, Math.min(1, u)), 0.72) * Math.PI);
        const lobeMod = lobes > 0 ? 0.80 + 0.24 * Math.sin(u * Math.PI * lobes) : 1.0;
        const serrMod = serration > 0 ? 1.0 - serration * Math.abs(((u * 14) % 1) - 0.5) : 1.0;
        const halfW = width * 0.5 * baseProfile * lobeMod * serrMod;
        if (halfW < 0.35) continue;
        const absV = Math.abs(vPx);
        if (absV > halfW + 1.0) continue;

        const cov = Math.min(1, Math.max(0, (halfW + 0.55 - absV) / 1.1));
        const vNorm = absV / Math.max(0.5, halfW);

        // Midrib & angled lateral veins
        const midrib = Math.exp(-Math.pow(absV / Math.max(0.8, width * 0.055), 2));
        const veinPhase = Math.sin((u * 9.5 - vNorm * 2.8) * Math.PI);
        const latVein = Math.pow(Math.max(0, veinPhase), 6) * (1 - vNorm) * 0.45;
        const vein = Math.min(1, midrib * 0.85 + latVein);

        // Subtle cupping across blade + base stem darkening + sunlit tip
        const cup = Math.cos(vNorm * Math.PI * 0.48);
        const tCol = Math.min(1, Math.max(0, u * 0.85 + (1 - vNorm) * 0.15));
        const shade = (0.76 + 0.28 * cup) * (0.78 + 0.26 * u) * (1.0 - vein * 0.10 + midrib * 0.14);

        const r = Math.min(1, (baseCol[0] * (1 - tCol) + tipCol[0] * tCol) * shade + midrib * 0.04);
        const g = Math.min(1, (baseCol[1] * (1 - tCol) + tipCol[1] * tCol) * shade + midrib * 0.05);
        const b = Math.min(1, (baseCol[2] * (1 - tCol) + tipCol[2] * tCol) * shade + midrib * 0.02);

        const hVal = hLayer + cup * 0.16 + vein * 0.08;
        this.blendPx(px, py, r, g, b, cov, hVal);
      }
    }
  }

  public drawCurvedBlade(
    x0: number,
    y0: number,
    len: number,
    baseWidth: number,
    initAngle: number,
    bend: number,
    baseCol: [number, number, number],
    tipCol: [number, number, number],
    clip: [number, number, number, number],
  ): void {
    const steps = Math.ceil(len * 1.4);
    let cx = x0;
    let cy = y0;
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const ang = initAngle + bend * t * t;
      const nx = -Math.sin(ang);
      const ny = Math.cos(ang);
      const hw = baseWidth * 0.5 * Math.pow(1 - t, 0.78);
      const colR = baseCol[0] * (1 - t) + tipCol[0] * t;
      const colG = baseCol[1] * (1 - t) + tipCol[1] * t;
      const colB = baseCol[2] * (1 - t) + tipCol[2] * t;

      const span = Math.ceil(hw + 1.5);
      for (let k = -span; k <= span; k++) {
        const px = Math.round(cx + nx * k);
        const py = Math.round(cy + ny * k);
        if (px < clip[0] || px > clip[2] || py < clip[1] || py > clip[3]) continue;
        const d = Math.abs(k);
        const cov = Math.min(1, Math.max(0, (hw + 0.55 - d) / 1.05));
        if (cov <= 0.01) continue;
        const ridge = 1 - Math.min(1, d / Math.max(0.5, hw));
        const shade = 0.78 + 0.28 * ridge;
        this.blendPx(px, py, colR * shade, colG * shade, colB * shade, cov, 0.35 + ridge * 0.25 + t * 0.15);
      }
      cx += Math.cos(ang) * (len / steps);
      cy += Math.sin(ang) * (len / steps);
    }
  }

  /** Flood-fill RGB outward from opaque pixels into alpha=0 regions so mipmaps NEVER bleed dark/white fringes! */
  public dilateTransparentRgb(iterations = 14): void {
    const { w, h, rgba } = this;
    const alphaMask = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) {
      alphaMask[i] = rgba[i * 4 + 3] > 0.08 ? 1 : 0;
    }
    const nextMask = new Uint8Array(alphaMask);
    for (let iter = 0; iter < iterations; iter++) {
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const idx = y * w + x;
          if (alphaMask[idx]) continue;
          let r = 0, g = 0, b = 0, cnt = 0;
          for (let dy = -1; dy <= 1; dy++) {
            const ny = y + dy;
            if (ny < 0 || ny >= h) continue;
            for (let dx = -1; dx <= 1; dx++) {
              const nx = x + dx;
              if (nx < 0 || nx >= w) continue;
              const nIdx = ny * w + nx;
              if (alphaMask[nIdx]) {
                r += rgba[nIdx * 4];
                g += rgba[nIdx * 4 + 1];
                b += rgba[nIdx * 4 + 2];
                cnt++;
              }
            }
          }
          if (cnt > 0) {
            rgba[idx * 4] = r / cnt;
            rgba[idx * 4 + 1] = g / cnt;
            rgba[idx * 4 + 2] = b / cnt;
            nextMask[idx] = 1;
          }
        }
      }
      alphaMask.set(nextMask);
    }
  }

  public toRgbaUint8(): Buffer {
    const out = Buffer.alloc(this.w * this.h * 4);
    for (let i = 0; i < this.w * this.h * 4; i++) {
      out[i] = Math.max(0, Math.min(255, Math.round(this.rgba[i] * 255)));
    }
    return out;
  }

  public toNormalRgbUint8(strength = 4.2): Buffer {
    const { w, h, height } = this;
    const out = Buffer.alloc(w * h * 3);
    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - 1);
      const y1 = Math.min(h - 1, y + 1);
      for (let x = 0; x < w; x++) {
        const x0 = Math.max(0, x - 1);
        const x1 = Math.min(w - 1, x + 1);
        const dx = (height[y * w + x1] - height[y * w + x0]) * strength;
        const dy = (height[y1 * w + x] - height[y0 * w + x]) * strength;
        const nx = -dx;
        const ny = dy; // OpenGL +Y up
        const nz = 1.0;
        const inv = 1 / Math.hypot(nx, ny, nz);
        const o = (y * w + x) * 3;
        out[o] = Math.max(0, Math.min(255, Math.round((nx * inv * 0.5 + 0.5) * 255)));
        out[o + 1] = Math.max(0, Math.min(255, Math.round((ny * inv * 0.5 + 0.5) * 255)));
        out[o + 2] = Math.max(0, Math.min(255, Math.round((nz * inv * 0.5 + 0.5) * 255)));
      }
    }
    return out;
  }
}

interface SpraySpec {
  readonly seed: number;
  readonly twigCol: [number, number, number];
  readonly stemR: number;
  /** Side twigs per stem side. */
  readonly sideTwigs: number;
  readonly halfWidth: number;
  readonly leafLen: [number, number];
  readonly leafAspect: number;
  readonly lobes: number;
  readonly serration: number;
  readonly leavesPerTwig: number;
  readonly shadeCol: [number, number, number];
  readonly litCol: [number, number, number];
}

const OAK_SPRAY: SpraySpec = {
  seed: 61007,
  twigCol: [0.27, 0.20, 0.14],
  stemR: 5.0,
  sideTwigs: 6,
  halfWidth: 214,
  leafLen: [50, 74],
  leafAspect: 0.50,
  lobes: 5,
  serration: 0.05,
  leavesPerTwig: 9,
  shadeCol: [0.17, 0.30, 0.11],
  litCol: [0.36, 0.53, 0.19],
};

const BIRCH_SPRAY: SpraySpec = {
  seed: 61031,
  twigCol: [0.34, 0.28, 0.21],
  stemR: 3.8,
  sideTwigs: 8,
  halfWidth: 200,
  leafLen: [36, 54],
  leafAspect: 0.54,
  lobes: 0,
  serration: 0.14,
  leavesPerTwig: 10,
  shadeCol: [0.24, 0.36, 0.13],
  litCol: [0.46, 0.60, 0.21],
};

/** Leafy branchlet: curved stem from bottom-centre, alternating side twigs under an ovate envelope, 3 leaf layers. */
function drawLeafySpray(cv: CanvasBuf, clip: [number, number, number, number], spec: SpraySpec): void {
  const rand = mulberry32(spec.seed);
  const cx = (clip[0] + clip[2]) * 0.5;
  const y0 = clip[3] - 2;
  const H = clip[3] - clip[1];
  const bend = (rand() - 0.5) * 26;
  const stemX = (t: number) => cx + Math.sin(t * 2.4) * bend;
  const stemY = (t: number) => y0 - t * H * 0.80;

  // Twig skeleton: [x0, y0, x1, y1, radius] for the stem tip and every side twig
  const twigs: Array<[number, number, number, number, number]> = [];
  for (let side = -1; side <= 1; side += 2) {
    for (let i = 0; i < spec.sideTwigs; i++) {
      const t = 0.13 + ((i + (side > 0 ? 0.5 : 0)) / spec.sideTwigs) * 0.80 + (rand() - 0.5) * 0.04;
      const envelope = Math.pow(Math.sin(Math.min(1, 0.16 + t * 0.80) * Math.PI), 0.75);
      const len = spec.halfWidth * (0.24 + 0.76 * envelope) * (0.78 + rand() * 0.26);
      // Angle from vertical: wide at the base of the spray, narrowing towards the tip
      const ang = side * (1.22 - t * 0.62 + (rand() - 0.5) * 0.22);
      const x = stemX(t);
      const y = stemY(t);
      twigs.push([x, y, x + Math.sin(ang) * len, y - Math.cos(ang) * len, spec.stemR * (0.62 - t * 0.28)]);
    }
  }
  twigs.push([stemX(0.80), stemY(0.80), stemX(1) + (rand() - 0.5) * 16, stemY(1) - H * 0.04, spec.stemR * 0.4]);

  for (let s = 0; s < 14; s++) {
    cv.drawSegment(
      stemX(s / 14), stemY(s / 14), stemX((s + 1) / 14), stemY((s + 1) / 14),
      spec.stemR * (1 - (s / 14) * 0.62), spec.stemR * (1 - ((s + 1) / 14) * 0.62), spec.twigCol, 0.30,
    );
  }
  for (const [ax, ay, bx, by, r] of twigs) cv.drawSegment(ax, ay, bx, by, r, 0.9, spec.twigCol, 0.30);

  // Back (shaded) -> front (sunlit) leaf layers; leaves alternate along each twig and point along it
  let hLayer = 0.40;
  for (let layer = 0; layer < 3; layer++) {
    for (const [ax, ay, bx, by] of twigs) {
      const twigAng = Math.atan2(by - ay, bx - ax);
      const n = layer === 1 ? spec.leavesPerTwig : Math.round(spec.leavesPerTwig * 0.66);
      for (let k = 0; k < n; k++) {
        const u = 0.14 + ((k + rand() * 0.7) / n) * 0.92;
        const side = (k + layer) % 2 === 0 ? 1 : -1;
        const spread = (1 - Math.min(1, u) * 0.62) * (0.62 + rand() * 0.55);
        const ang = twigAng + side * spread;
        const len = (spec.leafLen[0] + rand() * (spec.leafLen[1] - spec.leafLen[0])) * (layer === 2 ? 0.84 : 1);
        const x = ax + (bx - ax) * Math.min(1, u);
        const y = ay + (by - ay) * Math.min(1, u);
        // Keep whole leaves inside the cell so card edges never slice a leaf
        const tipX = x + Math.cos(ang) * len;
        const tipY = y + Math.sin(ang) * len;
        if (tipX < clip[0] + 6 || tipX > clip[2] - 6 || tipY < clip[1] + 6 || tipY > clip[3] - 6) continue;
        const lit = Math.min(1, Math.max(0, layer * 0.36 + (rand() - 0.5) * 0.42 + 0.10));
        const warm = (rand() - 0.5) * 0.10;
        const mixC = (i: 0 | 1 | 2, w: number) => spec.shadeCol[i] + (spec.litCol[i] - spec.shadeCol[i]) * Math.min(1, w);
        const bCol: [number, number, number] = [mixC(0, lit * 0.78) + warm * 0.6, mixC(1, lit * 0.78) + warm * 0.2, mixC(2, lit * 0.78)];
        const tCol: [number, number, number] = [mixC(0, lit + 0.16) + warm, mixC(1, lit + 0.16) + warm * 0.4, mixC(2, lit + 0.16)];
        cv.drawLeaf(x, y, ang, len, len * spec.leafAspect * (0.88 + rand() * 0.24), bCol, tCol, spec.lobes, spec.serration, hLayer, clip);
        hLayer += 0.0008;
      }
    }
  }
}

function generateFoliageAtlas(): { albedo: Buffer; normal: Buffer } {
  // Note: PNG top is y=0, which maps to WebGL UV v=1 (with flipY=true).
  // So top-left PNG y[0..511] = UV v[0.5..1.0], bottom PNG y[512..1023] = UV v[0.0..0.5]!
  const W = 1024;
  const H = 1024;
  const cv = new CanvasBuf(W, H);
  const rand = mulberry32(42071);

  // ---- SLOTS (0,0) & (1,0): Ancient Oak + Birch/Willow leafy branchlet sprays ----
  // Each spray grows from a woody twig rooted at the BOTTOM-CENTRE of its cell (v = v0), so a canopy card can be
  // pinned by its root edge to a real branch. Irregular outline + see-through gaps (never a solid round "doily").
  drawLeafySpray(cv, [8, 8, 504, 504], OAK_SPRAY);
  drawLeafySpray(cv, [520, 8, 1016, 504], BIRCH_SPRAY);

  // Slots below belong to approved regions and must stay byte-identical: burn the exact number of PRNG draws
  // that the previous oak/birch slots consumed from the shared sequence.
  for (let i = 0; i < 2359; i++) rand();

  // ---- SLOT (0,1a) Bottom-Left [x: 8..276, y: 520..1016] -> UV u[0.00..0.27] v[0.0..0.5]: Woodland Fern Frond ----
  {
    const clip: [number, number, number, number] = [8, 520, 276, 1016];
    const stemCol: [number, number, number] = [0.20, 0.34, 0.12];
    cv.drawSegment(142, 1012, 142, 536, 4.8, 1.0, stemCol, 0.45);
    const pairs = 17;
    for (let i = 0; i < pairs; i++) {
      const t = i / (pairs - 1);
      const y = 968 - t * 412;
      const envelope = Math.sin(Math.pow(0.08 + t * 0.88, 0.72) * Math.PI);
      const pinnaLen = (108 * envelope + 12);
      const pinnaWid = 20 * (0.45 + 0.55 * envelope);
      for (const side of [-1, 1]) {
        const ang = (side < 0 ? Math.PI : 0) - side * (0.28 + t * 0.36);
        const bCol: [number, number, number] = [0.14, 0.34, 0.11];
        const tCol: [number, number, number] = [0.28, 0.54, 0.16];
        cv.drawLeaf(142 + side * 2, y, ang, pinnaLen, pinnaWid, bCol, tCol, 0, 0.22, 0.52 + t * 0.12, clip);
      }
    }
    cv.drawLeaf(142, 560, -Math.PI * 0.5, 36, 18, [0.18, 0.38, 0.12], [0.32, 0.58, 0.18], 0, 0.18, 0.68, clip);
  }

  // ---- SLOT (0,1b) Bottom-Mid-Left [x: 292..504, y: 520..1016] -> UV u[0.285..0.492] v[0.0..0.5]: Woodland Grass Tuft ----
  {
    const clip: [number, number, number, number] = [292, 520, 504, 1016];
    const blades = 26;
    for (let i = 0; i < blades; i++) {
      const t = i / (blades - 1);
      const x0 = 336 + t * 124 + (rand() - 0.5) * 14;
      const y0 = 1012;
      const len = 260 + rand() * 210;
      const w = 9 + rand() * 7;
      const lean = (t - 0.5) * 0.62 + (rand() - 0.5) * 0.26;
      const bend = (t - 0.5) * 0.68 + (rand() - 0.5) * 0.35;
      const warm = rand();
      const bCol: [number, number, number] = [0.14 + warm * 0.05, 0.27 + warm * 0.08, 0.09];
      const tCol: [number, number, number] = [0.30 + warm * 0.14, 0.48 + warm * 0.12, 0.14 + warm * 0.05];
      cv.drawCurvedBlade(x0, y0, len, w, -Math.PI * 0.5 + lean, bend, bCol, tCol, clip);
    }
  }

  // ---- SLOT (1,1a) Bottom-Mid-Right [x: 520..768, y: 520..1016] -> UV u[0.508..0.750] v[0.0..0.5]: Red-Steppe Thorny Dry Scrub ----
  {
    const clip: [number, number, number, number] = [520, 520, 768, 1016];
    const woodA: [number, number, number] = [0.30, 0.21, 0.16];
    const woodB: [number, number, number] = [0.39, 0.27, 0.20];
    // Gnarled spreading woody stems & thorns
    const branches: Array<[number, number, number, number, number, number]> = [
      [644, 1014, 636, 675, 9.0, 2.2],
      [642, 955, 560, 775, 6.4, 1.8],
      [645, 945, 728, 760, 6.4, 1.8],
      [639, 860, 542, 650, 5.2, 1.5],
      [640, 845, 742, 638, 5.2, 1.5],
      [637, 745, 580, 568, 3.8, 1.2],
      [637, 740, 704, 562, 3.8, 1.2],
      [576, 808, 534, 730, 3.0, 1.0],
      [712, 795, 756, 712, 3.0, 1.0],
    ];
    for (const [x0, y0, x1, y1, r0, r1] of branches) {
      cv.drawSegment(x0, y0, x1, y1, r0, r1, woodA, 0.46);
      // Small sharp thorns along woody stems
      for (let k = 0; k < 4; k++) {
        const u = 0.22 + k * 0.21;
        const bx = x0 + (x1 - x0) * u;
        const by = y0 + (y1 - y0) * u;
        const side = k % 2 === 0 ? 1 : -1;
        const ang = Math.atan2(y1 - y0, x1 - x0) + side * 0.95;
        cv.drawSegment(bx, by, bx + Math.cos(ang) * 18, by + Math.sin(ang) * 18, 2.0, 0.5, woodB, 0.48);
      }
    }
    // Sparse muted dusty-sage / dry-ochre-olive small scrub leaves clustered around twig tips
    let hL = 0.52;
    for (const [x0, y0, x1, y1] of branches) {
      const baseAng = Math.atan2(y1 - y0, x1 - x0);
      for (let i = 0; i < 8; i++) {
        const t = 0.30 + (i / 8) * 0.72;
        const bx = x0 + (x1 - x0) * t + (rand() - 0.5) * 10;
        const by = y0 + (y1 - y0) * t + (rand() - 0.5) * 10;
        const side = i % 2 === 0 ? 1 : -1;
        const ang = baseAng + side * (0.45 + rand() * 0.55);
        const len = 22 + rand() * 18;
        const wid = len * 0.44;
        const dry = rand();
        // Arid red-earth steppe scrub palette: muted grey-olive, sage, and russet-ochre (never neon green!)
        const bCol: [number, number, number] = [
          0.32 + dry * 0.14,
          0.28 + (1 - dry) * 0.11,
          0.17 + dry * 0.04,
        ];
        const tCol: [number, number, number] = [
          0.46 + dry * 0.16,
          0.39 + (1 - dry) * 0.12,
          0.22 + dry * 0.05,
        ];
        cv.drawLeaf(bx, by, ang, len, wid, bCol, tCol, 0, 0.06, hL, clip);
        hL += 0.003;
      }
    }
  }

  // ---- SLOT (1,1b) Bottom-Right [x: 784..1016, y: 520..1016] -> UV u[0.766..0.992] v[0.0..0.5]: Red-Steppe Dry Bunchgrass ----
  {
    const clip: [number, number, number, number] = [784, 520, 1016, 1016];
    const blades = 30;
    for (let i = 0; i < blades; i++) {
      const t = i / (blades - 1);
      const x0 = 836 + t * 124 + (rand() - 0.5) * 16;
      const y0 = 1012;
      const len = 210 + rand() * 245;
      const w = 7.5 + rand() * 6.0;
      const lean = (t - 0.5) * 0.85 + (rand() - 0.5) * 0.25;
      const bend = (t - 0.5) * 0.75 + (rand() - 0.5) * 0.32;
      const warm = rand();
      // Warm straw, dry tan, muted russet-red base -> sun-bleached ochre tips matching [11] red earth!
      const bCol: [number, number, number] = [
        0.34 + warm * 0.10,
        0.21 + warm * 0.07,
        0.13 + warm * 0.04,
      ];
      const tCol: [number, number, number] = [
        0.58 + warm * 0.14,
        0.44 + warm * 0.12,
        0.24 + warm * 0.07,
      ];
      cv.drawCurvedBlade(x0, y0, len, w, -Math.PI * 0.5 + lean, bend, bCol, tCol, clip);
    }
  }

  cv.dilateTransparentRgb(16);
  return { albedo: cv.toRgbaUint8(), normal: cv.toNormalRgbUint8(4.6) };
}

// ---------- Stage 2 atlas (2048x1024): species of [13], [20], [8] ----------
// Same conventions as the Stage 1 atlas: plants grow from the bottom-centre of their cell; tree sprays sit in the top half.
//   Top    | spruce bough | rainforest spray | swamp willow spray | mist-oak spray
//   Bottom | reed + cattail | giant taro leaf | hanging moss (drawn upside down) | sedge tuft

const MIST_SPRAY: SpraySpec = {
  seed: 72007, twigCol: [0.20, 0.17, 0.14], stemR: 4.6, sideTwigs: 7, halfWidth: 206, leafLen: [38, 58], leafAspect: 0.52,
  lobes: 3, serration: 0.10, leavesPerTwig: 10, shadeCol: [0.16, 0.23, 0.16], litCol: [0.32, 0.41, 0.28],
};
const JUNGLE_SPRAY: SpraySpec = {
  seed: 72019, twigCol: [0.26, 0.25, 0.13], stemR: 5.0, sideTwigs: 5, halfWidth: 168, leafLen: [78, 116], leafAspect: 0.40,
  lobes: 0, serration: 0.0, leavesPerTwig: 6, shadeCol: [0.10, 0.30, 0.09], litCol: [0.30, 0.56, 0.16],
};

function drawSpruceBough(cv: CanvasBuf, clip: [number, number, number, number]): void {
  const rand = mulberry32(72031);
  const cx = (clip[0] + clip[2]) * 0.5;
  const y0 = clip[3] - 2;
  const H = clip[3] - clip[1];
  const wood: [number, number, number] = [0.26, 0.18, 0.12];
  cv.drawSegment(cx, y0, cx, y0 - H * 0.88, 5.2, 1.4, wood, 0.28);
  const twigs: Array<[number, number, number, number]> = [[cx, y0 - H * 0.06, cx, y0 - H * 0.93]];
  const n = 8; // open bough: sky shows between the side twigs, so it reads as needles and not as one big leaf
  for (let side = -1; side <= 1; side += 2) {
    for (let i = 0; i < n; i++) {
      const t = 0.08 + ((i + (side > 0 ? 0.5 : 0)) / n) * 0.84;
      const len = (1 - t * 0.80) * 224 * (0.82 + rand() * 0.22) * Math.min(1, 0.55 + t * 3);
      const ang = side * (1.02 - t * 0.28 + (rand() - 0.5) * 0.12);
      const y = y0 - t * H * 0.90;
      twigs.push([cx, y, cx + Math.sin(ang) * len, y - Math.cos(ang) * len]);
    }
  }
  let h = 0.40;
  for (let layer = 0; layer < 3; layer++) {
    for (const [ax, ay, bx, by] of twigs) {
      const len = Math.hypot(bx - ax, by - ay);
      const a0 = Math.atan2(by - ay, bx - ax);
      if (layer === 0) cv.drawSegment(ax, ay, bx, by, 2.6, 1.0, wood, 0.30);
      const count = Math.round(len / 2.9);
      for (let k = 0; k < count; k++) {
        const u = (k + rand()) / count;
        const side = (k + layer) % 2 === 0 ? 1 : -1;
        const ang = a0 + side * (0.42 + rand() * 0.50) * (u > 0.94 ? 0.4 : 1);
        const nl = 15 + rand() * 9;
        const x = ax + (bx - ax) * u;
        const y = ay + (by - ay) * u;
        if (x + Math.cos(ang) * nl < clip[0] + 4 || x + Math.cos(ang) * nl > clip[2] - 4 || y + Math.sin(ang) * nl < clip[1] + 4) continue;
        const lit = Math.min(1, Math.max(0, layer * 0.34 + rand() * 0.34 + u * 0.16));
        const c0: [number, number, number] = [0.13 + lit * 0.10, 0.20 + lit * 0.14, 0.15 + lit * 0.10];
        const c1: [number, number, number] = [0.20 + lit * 0.14, 0.28 + lit * 0.18, 0.21 + lit * 0.13];
        cv.drawLeaf(x, y, ang, nl, 4.2, c0, c1, 0, 0, h, clip);
        h += 0.00012;
      }
    }
  }
}

/** Weeping branchlet: long whips that fan out and bend over, lined with narrow grey-green leaves. */
function drawWillowSpray(cv: CanvasBuf, clip: [number, number, number, number]): void {
  const rand = mulberry32(72043);
  const cx = (clip[0] + clip[2]) * 0.5;
  const y0 = clip[3] - 2;
  const H = clip[3] - clip[1];
  const wood: [number, number, number] = [0.29, 0.25, 0.16];
  cv.drawSegment(cx, y0, cx, y0 - H * 0.42, 4.4, 2.2, wood, 0.28);
  let h = 0.40;
  for (let w = 0; w < 17; w++) {
    const f = (w / 16 - 0.5) * 2;
    let x = cx;
    let y = y0 - H * (0.06 + rand() * 0.34);
    let ang = -Math.PI / 2 + f * 0.95 + (rand() - 0.5) * 0.2;
    const steps = 26;
    const seg = (H * (0.50 + rand() * 0.16)) / steps;
    for (let k = 0; k < steps; k++) {
      const nx = x + Math.cos(ang) * seg;
      const ny = y + Math.sin(ang) * seg;
      if (nx < clip[0] + 34 || nx > clip[2] - 34 || ny < clip[1] + 34) break;
      cv.drawSegment(x, y, nx, ny, 2.0 * (1 - k / steps) + 0.7, 1.9 * (1 - k / steps) + 0.6, wood, 0.30);
      for (let side = -1; side <= 1; side += 2) {
        if (rand() < 0.10) continue;
        const la = ang + side * (0.36 + rand() * 0.42);
        const len = 30 + rand() * 20;
        const lit = Math.min(1, rand() * 0.6 + (k / steps) * 0.45);
        const c0: [number, number, number] = [0.19 + lit * 0.10, 0.28 + lit * 0.12, 0.13 + lit * 0.05];
        const c1: [number, number, number] = [0.31 + lit * 0.14, 0.42 + lit * 0.14, 0.19 + lit * 0.07];
        cv.drawLeaf(nx, ny, la, len, 9.5 + rand() * 3, c0, c1, 0, 0, h, clip);
        h += 0.0003;
      }
      x = nx; y = ny;
      ang += f * 0.018;
    }
  }
}

function drawReedTuft(cv: CanvasBuf, clip: [number, number, number, number]): void {
  const rand = mulberry32(72053);
  const cx = (clip[0] + clip[2]) * 0.5;
  const y0 = clip[3] - 4;
  for (let i = 0; i < 46; i++) {
    const f = (rand() - 0.5) * 2;
    const w = rand();
    const dry = rand() < 0.28;
    const b: [number, number, number] = dry ? [0.34, 0.30, 0.15] : [0.17 + w * 0.06, 0.28 + w * 0.07, 0.10];
    const t: [number, number, number] = dry ? [0.56, 0.49, 0.26] : [0.33 + w * 0.12, 0.47 + w * 0.10, 0.18 + w * 0.05];
    cv.drawCurvedBlade(cx + f * 92 + (rand() - 0.5) * 12, y0, 300 + rand() * 175, 8 + rand() * 6, -Math.PI / 2 + f * 0.20 + (rand() - 0.5) * 0.10, f * 0.34 + (rand() - 0.5) * 0.3, b, t, clip);
  }
  for (let i = 0; i < 6; i++) {
    const x = cx + (i - 2.5) * 34 + (rand() - 0.5) * 18;
    const top = clip[1] + 22 + rand() * 120;
    const x1 = x + (x - cx) * 0.28;
    cv.drawSegment(x, y0, x1, top, 2.6, 1.6, [0.36, 0.40, 0.20], 0.55);
    cv.drawSegment(x1, top + 74, x1, top + 18, 8.5, 8.0, [0.33, 0.19, 0.10], 0.75);
  }
}

/** One taro / elephant-ear leaf on its stalk: heart-shaped blade with a pale midrib and arching side veins. */
function drawTaroLeaf(cv: CanvasBuf, clip: [number, number, number, number]): void {
  const cx = (clip[0] + clip[2]) * 0.5;
  const y0 = clip[3] - 2;
  const H = clip[3] - clip[1];
  cv.drawSegment(cx, y0, cx, y0 - H * 0.36, 6.5, 4.5, [0.22, 0.36, 0.12], 0.40);
  const base = y0 - H * 0.30;
  const len = H * 0.66;
  for (let py = clip[1] + 2; py < base + 80; py++) {
    for (let px = clip[0] + 4; px < clip[2] - 4; px++) {
      const u = (base - py) / len; // 0 at stalk, 1 at tip; lobes reach below 0
      const v = (px - cx) / 222;
      const av = Math.abs(v);
      const half = u >= 0 ? 0.98 * Math.pow(Math.max(0, 1 - u), 0.72) * (0.80 + 0.36 * Math.min(1, u * 3)) : 0.80 * Math.sqrt(Math.max(0, 1 - (u / 0.20) ** 2));
      const notch = u < 0.03 ? Math.max(0, (0.03 - u) * 1.5) : 0;
      const edge = Math.min(half + 0.012 * Math.sin(u * 46) - av, av - notch) * 222;
      if (edge < -0.5 || u > 1) continue;
      const cov = Math.min(1, edge + 0.5);
      const rib = Math.exp(-(((av * 222) / 4.2) ** 2));
      const veinPhase = (u - av * 0.62) * 8.5;
      const vein = Math.exp(-(((veinPhase - Math.round(veinPhase)) * 26) ** 2) / 6) * 0.55;
      const cup = 0.80 + 0.28 * Math.sin(Math.min(1, av / Math.max(0.05, half)) * Math.PI * 0.85);
      const pale = Math.min(1, rib + vein);
      const shade = cup * (0.84 + 0.22 * Math.max(0, u));
      cv.blendPx(px, py, (0.13 + pale * 0.20) * shade, (0.34 + pale * 0.22) * shade, (0.11 + pale * 0.12) * shade, cov, 0.5 + cup * 0.12 + pale * 0.10);
    }
  }
}

/** Grey-green moss curtain. It hangs in the world, so the cell holds it growing upwards from the anchor. */
function drawHangingMoss(cv: CanvasBuf, clip: [number, number, number, number]): void {
  const rand = mulberry32(72077);
  const y0 = clip[3] - 2;
  const H = clip[3] - clip[1];
  for (let i = 0; i < 150; i++) {
    const f = (rand() - 0.5) * 2;
    const x = (clip[0] + clip[2]) * 0.5 + f * 188;
    const len = H * (0.95 - Math.abs(f) * 0.42) * (0.34 + rand() * 0.64);
    const w = rand();
    cv.drawCurvedBlade(x, y0 - rand() * 26, len, 5.5 + rand() * 4.5, -Math.PI / 2 + (rand() - 0.5) * 0.16, (rand() - 0.5) * 0.22,
      [0.26 + w * 0.05, 0.30 + w * 0.05, 0.25], [0.38 + w * 0.08, 0.43 + w * 0.08, 0.37 + w * 0.06], clip);
  }
}

function drawSedgeTuft(cv: CanvasBuf, clip: [number, number, number, number]): void {
  const rand = mulberry32(72089);
  const cx = (clip[0] + clip[2]) * 0.5;
  for (let i = 0; i < 78; i++) {
    const f = (rand() - 0.5) * 2;
    const w = rand();
    const dry = rand() < 0.2;
    cv.drawCurvedBlade(cx + f * 70, clip[3] - 4, 190 + rand() * 250, 6 + rand() * 5, -Math.PI / 2 + f * 0.55 + (rand() - 0.5) * 0.2, f * 0.95 + (rand() - 0.5) * 0.4,
      dry ? [0.32, 0.27, 0.13] : [0.15, 0.25, 0.09], dry ? [0.55, 0.45, 0.23] : [0.30 + w * 0.12, 0.45 + w * 0.10, 0.15 + w * 0.05], clip);
  }
}

function generateStage2Atlas(): { albedo: Buffer; normal: Buffer } {
  const cv = new CanvasBuf(2048, 1024);
  const cell = (c: number, r: number): [number, number, number, number] => [c * 512 + 8, r * 512 + 8, c * 512 + 504, r * 512 + 504];
  drawSpruceBough(cv, cell(0, 0));
  drawLeafySpray(cv, cell(1, 0), JUNGLE_SPRAY);
  drawWillowSpray(cv, cell(2, 0));
  drawLeafySpray(cv, cell(3, 0), MIST_SPRAY);
  drawReedTuft(cv, cell(0, 1));
  drawTaroLeaf(cv, cell(1, 1));
  drawHangingMoss(cv, cell(2, 1));
  drawSedgeTuft(cv, cell(3, 1));
  cv.dilateTransparentRgb(16);
  return { albedo: cv.toRgbaUint8(), normal: cv.toNormalRgbUint8(4.6) };
}

// ---------- Stage 4 atlas (1024x1024): palms, umbrella acacias, dead twigs, sea fans ----------
//   Top    | palm frond | acacia spray
//   Bottom | bare twigs | sea fan (pale: the instance tint gives the coral colour)

const ACACIA_SPRAY: SpraySpec = {
  seed: 74007, twigCol: [0.32, 0.26, 0.17], stemR: 4.4, sideTwigs: 10, halfWidth: 222, leafLen: [19, 30], leafAspect: 0.44,
  lobes: 0, serration: 0, leavesPerTwig: 19, shadeCol: [0.19, 0.27, 0.10], litCol: [0.42, 0.49, 0.20],
};

/** Pinnate frond: stiff rachis with two rows of narrow leaflets that lean towards the tip. */
function drawPalmFrond(cv: CanvasBuf, clip: [number, number, number, number]): void {
  const rand = mulberry32(74019);
  const cx = (clip[0] + clip[2]) * 0.5;
  const y0 = clip[3] - 2;
  const H = clip[3] - clip[1];
  const n = 44;
  let h = 0.40;
  for (let i = 0; i < n; i++) {
    const t = 0.10 + (i / (n - 1)) * 0.87;
    for (let side = -1; side <= 1; side += 2) {
      const len = 226 * Math.pow(Math.sin(Math.min(1, 0.14 + t * 0.80) * Math.PI), 0.62) * (0.86 + rand() * 0.18);
      const ang = -Math.PI / 2 + side * (1.18 - t * 0.74 + (rand() - 0.5) * 0.10);
      const y = y0 - t * H * 0.93;
      const lit = 0.25 + rand() * 0.60;
      const dry = rand() < 0.06;
      const c0: [number, number, number] = dry ? [0.40, 0.33, 0.15] : [0.13 + lit * 0.09, 0.27 + lit * 0.13, 0.08 + lit * 0.04];
      const c1: [number, number, number] = dry ? [0.58, 0.48, 0.24] : [0.27 + lit * 0.17, 0.43 + lit * 0.17, 0.13 + lit * 0.08];
      const room = side > 0 ? clip[2] - 6 - cx : cx - clip[0] - 6;
      const l = Math.min(len, room / Math.max(0.2, Math.abs(Math.cos(ang))), (y - clip[1] - 6) / Math.max(0.1, -Math.sin(ang)));
      cv.drawLeaf(cx, y, ang, l, 15.5 - t * 4, c0, c1, 0, 0, h, clip);
      h += 0.002;
    }
  }
  cv.drawSegment(cx, y0, cx, y0 - H * 0.95, 6.8, 1.6, [0.46, 0.46, 0.22], 0.72);
}

/** Leafless crown tip: forking twigs thick enough to survive the alpha test at mid distance. */
function drawBareTwigs(cv: CanvasBuf, clip: [number, number, number, number]): void {
  const rand = mulberry32(74027);
  let flip = 1;
  const grow = (x: number, y: number, ang: number, len: number, r: number, depth: number) => {
    const bend = (rand() - 0.5) * 0.30;
    const steps = 5;
    const w = 0.85 + rand() * 0.3;
    const col: [number, number, number] = [0.44 * w, 0.39 * w, 0.33 * w];
    for (let s = 0; s < steps; s++) {
      const nx = x + Math.cos(ang) * (len / steps);
      const ny = y + Math.sin(ang) * (len / steps);
      if (nx < clip[0] + 8 || nx > clip[2] - 8 || ny < clip[1] + 8) return;
      cv.drawSegment(x, y, nx, ny, r * (1 - (s / steps) * 0.35), r * (1 - ((s + 1) / steps) * 0.35), col, 0.45);
      x = nx; y = ny; ang += bend / steps;
      if (depth < 4 && s > 0 && s < steps - 1 && rand() < 0.62) {
        grow(x, y, ang + (flip = -flip) * (0.50 + rand() * 0.45), len * (0.50 + rand() * 0.22), Math.max(1.7, r * 0.58), depth + 1);
      }
    }
    if (depth < 4) for (const side of [-1, 1]) grow(x, y, ang + side * (0.28 + rand() * 0.30), len * (0.58 + rand() * 0.18), Math.max(1.7, r * 0.64), depth + 1);
  };
  grow((clip[0] + clip[2]) * 0.5, clip[3] - 2, -Math.PI / 2, (clip[3] - clip[1]) * 0.34, 7.5, 0);
}

/** Gorgonian fan: dense planar fork network inside a rounded outline. */
function drawSeaFan(cv: CanvasBuf, clip: [number, number, number, number]): void {
  const rand = mulberry32(74039);
  const cx = (clip[0] + clip[2]) * 0.5;
  const y0 = clip[3] - 2;
  const H = clip[3] - clip[1];
  const inside = (x: number, y: number) => Math.hypot((x - cx) / 222, (y - (y0 - H * 0.54)) / (H * 0.45)) < 0.93 + 0.07 * Math.sin(x * 0.05 + y * 0.03);
  const grow = (x: number, y: number, ang: number, r: number, depth: number) => {
    for (let k = 0; k < 60; k++) {
      const nx = x + Math.cos(ang) * 11;
      const ny = y + Math.sin(ang) * 11;
      if ((k > 2 && !inside(nx, ny)) || nx < clip[0] + 8 || nx > clip[2] - 8) return;
      const w = 0.80 + rand() * 0.2;
      cv.drawSegment(x, y, nx, ny, r, r * 0.985, [0.84 * w, 0.78 * w, 0.76 * w], 0.5);
      x = nx; y = ny; r = Math.max(1.8, r * 0.972);
      ang += (rand() - 0.5) * 0.16 + (Math.atan2(y - (y0 - 6), x - cx) - ang) * 0.06;
      if (depth < 5 && rand() < 0.115) grow(x, y, ang + (rand() < 0.5 ? -1 : 1) * (0.42 + rand() * 0.30), Math.max(1.8, r * 0.72), depth + 1);
    }
  };
  cv.drawSegment(cx, y0, cx, y0 - 30, 9, 7, [0.70, 0.62, 0.60], 0.5);
  for (let i = 0; i < 9; i++) grow(cx, y0 - 22, -Math.PI / 2 + (i - 4) * 0.30, 5.5, 0);
}

function generateStage4Atlas(): { albedo: Buffer; normal: Buffer } {
  const cv = new CanvasBuf(1024, 1024);
  const cell = (c: number, r: number): [number, number, number, number] => [c * 512 + 8, r * 512 + 8, c * 512 + 504, r * 512 + 504];
  drawPalmFrond(cv, cell(0, 0));
  drawLeafySpray(cv, cell(1, 0), ACACIA_SPRAY);
  drawBareTwigs(cv, cell(0, 1));
  drawSeaFan(cv, cell(1, 1));
  cv.dilateTransparentRgb(16);
  return { albedo: cv.toRgbaUint8(), normal: cv.toNormalRgbUint8(4.6) };
}

function generateLeafLitterDecal(): Buffer {
  const S = 512;
  const cv = new CanvasBuf(S, S);
  const rand = mulberry32(99103);
  const clip: [number, number, number, number] = [4, 4, S - 5, S - 5];

  // Scattered small twigs
  for (let i = 0; i < 16; i++) {
    const r = Math.sqrt(rand()) * 185;
    const th = rand() * Math.PI * 2;
    const cx = S * 0.5 + Math.cos(th) * r;
    const cy = S * 0.5 + Math.sin(th) * r;
    const ang = rand() * Math.PI * 2;
    const len = 28 + rand() * 48;
    cv.drawSegment(cx, cy, cx + Math.cos(ang) * len, cy + Math.sin(ang) * len, 2.2, 1.0, [0.24, 0.17, 0.11], 0.35);
  }
  // 85 overlapping fallen autumn/woodland leaves concentrated softly in a circular cluster
  for (let i = 0; i < 85; i++) {
    const rad = Math.pow(rand(), 0.72) * 205;
    const th = rand() * Math.PI * 2;
    const cx = S * 0.5 + Math.cos(th) * rad;
    const cy = S * 0.5 + Math.sin(th) * rad;
    const ang = rand() * Math.PI * 2;
    const len = 24 + rand() * 24;
    const wid = len * (0.48 + rand() * 0.14);
    const kind = rand();
    // Natural woodland fallen leaf litter: warm russet brown, amber ochre, muted olive-brown
    const bCol: [number, number, number] =
      kind < 0.45
        ? [0.28 + rand() * 0.09, 0.16 + rand() * 0.05, 0.08 + rand() * 0.03]
        : kind < 0.80
          ? [0.36 + rand() * 0.10, 0.24 + rand() * 0.06, 0.10 + rand() * 0.03]
          : [0.20 + rand() * 0.07, 0.22 + rand() * 0.06, 0.09 + rand() * 0.03];
    const tCol: [number, number, number] = [bCol[0] * 1.24, bCol[1] * 1.18, bCol[2] * 1.12];
    cv.drawLeaf(cx, cy, ang, len, wid, bCol, tCol, kind < 0.5 ? 5 : 0, 0.08, 0.45 + i * 0.004, clip);
  }
  cv.dilateTransparentRgb(12);
  return cv.toRgbaUint8();
}

async function main() {
  mkdirSync(CACHE_DIR, { recursive: true });
  mkdirSync(OUT_DIR, { recursive: true });

  const barkEntries: Array<{
    id: string;
    polyHavenId: string;
    label: string;
    authors: string[];
    license: string;
    sourceUrl: string;
    files: { albedo: string; normal: string; arm: string };
    bytes: { albedo: number; normal: number; arm: number; total: number };
  }> = [];

  let totalBytes = 0;
  const atlasOnly = process.argv.includes('--atlas-only');

  if (atlasOnly) {
    const existingPath = join(OUT_DIR, 'foliage_manifest.json');
    if (existsSync(existingPath)) {
      const prev = JSON.parse(readFileSync(existingPath, 'utf8')) as { barks?: typeof barkEntries };
      if (prev.barks) {
        barkEntries.push(...prev.barks);
        for (const b of prev.barks) totalBytes += b.bytes.total;
      }
      console.log(`[Atlas-Only] Reusing ${barkEntries.length} existing KTX2 bark packs (${(totalBytes / 1024 / 1024).toFixed(2)} MB).`);
    }
  } else {
  for (const def of BARK_MATERIALS) {
    console.log(`\n[Bark] ${def.id} (${def.polyHavenId}) ...`);
    const infoResp = await fetch(`https://api.polyhaven.com/info/${def.polyHavenId}`);
    if (!infoResp.ok) throw new Error(`Info HTTP ${infoResp.status} for ${def.polyHavenId}`);
    const info = (await infoResp.json()) as { authors?: Record<string, string> };
    const authors = Object.keys(info.authors ?? {});

    const filesResp = await fetch(`https://api.polyhaven.com/files/${def.polyHavenId}`);
    if (!filesResp.ok) throw new Error(`Files HTTP ${filesResp.status} for ${def.polyHavenId}`);
    const filesJson = (await filesResp.json()) as PolyHavenFiles;

    const diffUrl = pickUrl(filesJson.Diffuse);
    const norUrl = pickUrl(filesJson.nor_gl);
    const armUrl = pickUrl(filesJson.arm);

    const diffPng = await downloadCached(diffUrl, join(CACHE_DIR, `${def.polyHavenId}_diff.img`));
    const norPng = await downloadCached(norUrl, join(CACHE_DIR, `${def.polyHavenId}_nor.img`));
    const armPng = await downloadCached(armUrl, join(CACHE_DIR, `${def.polyHavenId}_arm.img`));

    const diffKtx = await encodePngToKtx2(diffPng, 'albedo');
    const norKtx = await encodePngToKtx2(norPng, 'normal');
    const armKtx = await encodePngToKtx2(armPng, 'arm');

    const fAlbedo = `${def.id}_albedo.ktx2`;
    const fNormal = `${def.id}_normal.ktx2`;
    const fArm = `${def.id}_arm.ktx2`;

    writeFileSync(join(OUT_DIR, fAlbedo), diffKtx);
    writeFileSync(join(OUT_DIR, fNormal), norKtx);
    writeFileSync(join(OUT_DIR, fArm), armKtx);

    const sumB = diffKtx.byteLength + norKtx.byteLength + armKtx.byteLength;
    totalBytes += sumB;
    console.log(`  Encoded KTX2: ${(sumB / 1024 / 1024).toFixed(2)} MB (albedo=${(diffKtx.byteLength / 1024).toFixed(0)}KB, nor=${(norKtx.byteLength / 1024).toFixed(0)}KB, arm=${(armKtx.byteLength / 1024).toFixed(0)}KB)`);

    barkEntries.push({
      id: def.id,
      polyHavenId: def.polyHavenId,
      label: def.label,
      authors,
      license: 'CC0 1.0 Universal',
      sourceUrl: `https://polyhaven.com/a/${def.polyHavenId}`,
      files: {
        albedo: `/assets/textures/foliage/${fAlbedo}`,
        normal: `/assets/textures/foliage/${fNormal}`,
        arm: `/assets/textures/foliage/${fArm}`,
      },
      bytes: {
        albedo: diffKtx.byteLength,
        normal: norKtx.byteLength,
        arm: armKtx.byteLength,
        total: sumB,
      },
    });
  }
  }

  console.log('\n[Procedural Botanical Atlas] Rendering 1024x1024 RGBA albedo + normal + 512x512 leaf litter decal...');
  const atlas = generateFoliageAtlas();
  const atlasAlbedoPath = join(OUT_DIR, 'foliage_atlas_albedo.png');
  const atlasNormalPath = join(OUT_DIR, 'foliage_atlas_normal.png');
  const decalPath = join(OUT_DIR, 'leaf_litter_decal.png');

  const albedoPng = await sharp(atlas.albedo, { raw: { width: 1024, height: 1024, channels: 4 } })
    .png({ compressionLevel: 9 })
    .toBuffer();
  const normalPng = await sharp(atlas.normal, { raw: { width: 1024, height: 1024, channels: 3 } })
    .png({ compressionLevel: 9 })
    .toBuffer();
  const decalPng = await sharp(generateLeafLitterDecal(), { raw: { width: 512, height: 512, channels: 4 } })
    .png({ compressionLevel: 9 })
    .toBuffer();

  const s2 = generateStage2Atlas();
  const s2Raw = (channels: 3 | 4) => ({ raw: { width: 2048, height: 1024, channels } });
  const s2Albedo = await sharp(s2.albedo, s2Raw(4)).png({ compressionLevel: 9 }).toBuffer();
  const s2Normal = await sharp(s2.normal, s2Raw(3)).png({ compressionLevel: 9 }).toBuffer();
  writeFileSync(join(OUT_DIR, 'forest2_atlas_albedo.png'), s2Albedo);
  writeFileSync(join(OUT_DIR, 'forest2_atlas_normal.png'), s2Normal);
  totalBytes += s2Albedo.byteLength + s2Normal.byteLength;

  const s4 = generateStage4Atlas();
  const s4Albedo = await sharp(s4.albedo, { raw: { width: 1024, height: 1024, channels: 4 } }).png({ compressionLevel: 9 }).toBuffer();
  const s4Normal = await sharp(s4.normal, { raw: { width: 1024, height: 1024, channels: 3 } }).png({ compressionLevel: 9 }).toBuffer();
  writeFileSync(join(OUT_DIR, 'dryland_atlas_albedo.png'), s4Albedo);
  writeFileSync(join(OUT_DIR, 'dryland_atlas_normal.png'), s4Normal);
  totalBytes += s4Albedo.byteLength + s4Normal.byteLength;

  writeFileSync(atlasAlbedoPath, albedoPng);
  writeFileSync(atlasNormalPath, normalPng);
  writeFileSync(decalPath, decalPng);

  totalBytes += albedoPng.byteLength + normalPng.byteLength + decalPng.byteLength;

  const manifest = {
    version: 1,
    stage: 'phase4a_stage1',
    totalDownloadBytes: totalBytes,
    totalDownloadMB: Number((totalBytes / (1024 * 1024)).toFixed(2)),
    barks: barkEntries,
    atlases: {
      albedo: { file: '/assets/textures/foliage/foliage_atlas_albedo.png', bytes: albedoPng.byteLength, size: 1024 },
      normal: { file: '/assets/textures/foliage/foliage_atlas_normal.png', bytes: normalPng.byteLength, size: 1024 },
      forest2Albedo: { file: '/assets/textures/foliage/forest2_atlas_albedo.png', bytes: s2Albedo.byteLength, size: 2048 },
      forest2Normal: { file: '/assets/textures/foliage/forest2_atlas_normal.png', bytes: s2Normal.byteLength, size: 2048 },
      drylandAlbedo: { file: '/assets/textures/foliage/dryland_atlas_albedo.png', bytes: s4Albedo.byteLength, size: 1024 },
      drylandNormal: { file: '/assets/textures/foliage/dryland_atlas_normal.png', bytes: s4Normal.byteLength, size: 1024 },
      leafLitterDecal: { file: '/assets/textures/foliage/leaf_litter_decal.png', bytes: decalPng.byteLength, size: 512 },
    },
  };

  writeFileSync(join(OUT_DIR, 'foliage_manifest.json'), JSON.stringify(manifest, null, 2));
  console.log(`\nDone! Total Stage 1 new assets: ${manifest.totalDownloadMB} MB (budget <= 40 MB)`);
  console.log(`  Atlas albedo: ${(albedoPng.byteLength / 1024).toFixed(1)} KB`);
  console.log(`  Atlas normal: ${(normalPng.byteLength / 1024).toFixed(1)} KB`);
  console.log(`  Leaf litter decal: ${(decalPng.byteLength / 1024).toFixed(1)} KB`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
