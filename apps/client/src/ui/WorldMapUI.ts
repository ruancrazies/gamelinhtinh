/**
 * World map overlay (key M): hill-shaded map of the continent Aurelia painted progressively on first open.
 * Wheel zooms, dragging moves, a click selects a region and shows what is known about it; fast travel
 * (prototype convenience, offline only) is a button there. Labels never cover each other: the ones that do
 * not fit wait for a closer zoom. Also owns the "entering region" banner.
 */
import { DEFAULT_SEED } from '@shared/constants';
import { ELEMENT_LABEL, MANA_LABEL, NATIONS, REGIONS, REGION_LIST, type RegionId } from '@shared/regions';
import { getMacroTerrainHeight } from '@shared/terrainMath';
import { STRUCTURE_SITES } from '@shared/structurePlans';
import { TERRAIN_BOUNDS, regionCenter } from '@shared/worldGrid';
import { WORLD_SITES, type SiteIcon } from '@shared/worldSites';
import { SEA_LEVEL, getMacroRegionAt } from '@shared/worldTerrain';
import { NATION_COLORS, nationAtMacro, nationName } from '@shared/worldTowns';
import { WORLD_ROADS } from '@shared/worldRoads';
import { button, el, keyed, shieldMouse } from './dom';

const B = TERRAIN_BOUNDS;
const SPAN_X = B.maxX - B.minX;
const SPAN_Z = B.maxZ - B.minZ;
const RASTER_W = 540;
const RASTER_H = Math.round((RASTER_W * SPAN_Z) / SPAN_X);
const RASTER_BUDGET_MS = 7;
/** How close (CSS pixels) to an icon the mouse must be to mean it. */
const ICON_REACH = 13;
const MAX_ZOOM = 6;
const DUNGEON_SITES = STRUCTURE_SITES.filter((s) => s.plan.modules.some((m) => m.k === 'cave' && m.dungeon)).map((s) => s.site);

export interface MapCallbacks {
  /** Fast travel to a region (prototype); null where it is not allowed. */
  readonly onTeleport: ((region: RegionId) => void) | null;
  /** Current position and facing (radians, 0 = +Z) of the player / camera. */
  getViewer(): { x: number; z: number; yaw: number };
  /** Accepted quests: where to go next, and whether that is to hand one in. */
  getQuests(): ReadonlyArray<{ readonly x: number; readonly z: number; readonly title: string; readonly ready: boolean }>;
  onClose(): void;
}

const hex = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;
const SEA = [21, 52, 61] as const;
const PAPER = '#fff3d6';
const QUEST_TITLE_ZOOM = 4;
const INK = '#0e1819';

const ICON_PATH: Readonly<Record<string, string>> = {
  city: 'M-6-6H6V6H-6Z',
  landmark: 'M0-8 8 0 0 8-8 0Z',
  dungeon: 'M0-7 7 6H-7Z',
  port: 'M-6 0A6 6 0 1 1 6 0A6 6 0 1 1-6 0Z',
  camp: 'M0-7 7 6H-7Z',
};
const ICONS = Object.fromEntries(Object.entries(ICON_PATH).map(([k, d]) => [k, new Path2D(d)]));
const iconPath = (i: SiteIcon): Path2D => ICONS[i] ?? ICONS.camp;

interface Label {
  readonly lines: readonly string[];
  readonly x: number;
  readonly y: number;
  readonly kind: 'region' | 'capital' | 'town' | 'place';
  readonly region?: RegionId;
}

/** "Valdor (thủ đô Valdoria)" is "Valdor" on the map; the panel has the rest. */
const shortName = (label: string): string => label.replace(/\s*\(.*\)$/, '');

export class WorldMapUI {
  private readonly canvas = el('canvas');
  private readonly ctx = this.canvas.getContext('2d')!;
  private readonly info = el('div', 'map-info plate scroll');
  private readonly view = el('div', 'map-view', this.canvas, el('div', 'map-help', ...keyed(['Lăn chuột'], ' phóng to, thu nhỏ   ', ['Kéo'], ' di chuyển')));
  private readonly root = el('div', 'map');
  private readonly bg = document.createElement('canvas');
  private readonly bgCtx: CanvasRenderingContext2D;
  /** Outline of the selected region, in raster pixels. */
  private readonly outline = document.createElement('canvas');
  private readonly regionAt = new Uint8Array(RASTER_W * RASTER_H);
  private readonly heights = new Float32Array((RASTER_W + 1) * (RASTER_H + 1));
  private rasterRow = 0;
  /** Nation index per raster pixel of the previous row (for border lines). */
  private prevNation = new Int16Array(RASTER_W).fill(-1);
  private readonly nationIds: string[] = [''];
  private selected: RegionId | null = null;
  private hoverSite: (typeof WORLD_SITES)[number] | null = null;
  private hoverRegion: RegionId | null = null;
  private open = false;
  /** Middle of the view in world metres, zoom 1 = the whole continent. */
  private cx = (B.minX + B.maxX) / 2;
  private cz = (B.minZ + B.maxZ) / 2;
  private zoom = 1;
  private labels: Label[] | null = null;

  constructor(
    parent: HTMLElement,
    private readonly cb: MapCallbacks,
    private readonly seed = DEFAULT_SEED,
  ) {
    this.bg.width = this.outline.width = RASTER_W;
    this.bg.height = this.outline.height = RASTER_H;
    this.bgCtx = this.bg.getContext('2d')!;
    this.bgCtx.fillStyle = `rgb(${SEA.join()})`;
    this.bgCtx.fillRect(0, 0, RASTER_W, RASTER_H);

    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-label', 'Bản đồ');
    this.root.append(
      this.view,
      el(
        'div',
        'map-side',
        this.info,
        el(
          'div',
          'seg',
          button('+', () => this.zoomBy(1.5)),
          button('−', () => this.zoomBy(1 / 1.5)),
          button('Chỗ tôi đứng', () => this.centreOnViewer(), 'spacer'),
          button('Đóng (M)', () => this.setOpen(false)),
        ),
      ),
    );
    parent.appendChild(this.root);
    shieldMouse(this.root);
    this.listen();
    void document.fonts?.ready.then(() => (this.labels = null));
    this.renderInfo();
  }

  private listen(): void {
    const c = this.canvas;
    let from: { x: number; y: number; cx: number; cz: number; moved: boolean } | null = null;
    c.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      c.setPointerCapture(e.pointerId);
      from = { x: e.clientX, y: e.clientY, cx: this.cx, cz: this.cz, moved: false };
    });
    c.addEventListener('pointermove', (e) => {
      if (from) {
        const dx = e.clientX - from.x;
        const dy = e.clientY - from.y;
        if (!from.moved && Math.hypot(dx, dy) < 5) return;
        from.moved = true;
        c.classList.add('drag');
        this.lookAt(from.cx - dx / this.scale, from.cz - dy / this.scale, this.zoom);
        return;
      }
      const p = this.toWorld(e);
      const reach = ICON_REACH / this.scale;
      let best = reach;
      this.hoverSite = null;
      for (const s of WORLD_SITES) {
        const d = Math.hypot(s.x - p.x, s.z - p.z);
        if (d < best) [best, this.hoverSite] = [d, s];
      }
      this.hoverRegion = this.regionAtPoint(p);
      c.style.cursor = this.hoverSite || this.hoverRegion ? 'pointer' : '';
    });
    const up = (e: PointerEvent): void => {
      if (from && !from.moved && e.type === 'pointerup') {
        this.selected = this.regionAtPoint(this.toWorld(e));
        this.drawOutline();
        this.renderInfo();
      }
      from = null;
      c.classList.remove('drag');
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('pointerleave', () => {
      this.hoverSite = null;
      this.hoverRegion = null;
    });
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.zoomBy(e.deltaY < 0 ? 1.2 : 1 / 1.2, this.toWorld(e));
    }, { passive: false });
  }

  get isOpen(): boolean {
    return this.open;
  }

  /** Current viewer position / facing (shared with the mini map). */
  viewer(): { x: number; z: number; yaw: number } {
    return this.cb.getViewer();
  }

  toggle(): void {
    this.setOpen(!this.open);
  }

  setOpen(v: boolean): void {
    if (v === this.open) return;
    this.open = v;
    this.root.style.display = v ? 'flex' : 'none';
    if (!v) return this.cb.onClose();
    this.labels = null;
    if (document.pointerLockElement) document.exitPointerLock();
  }

  // -------------------------------------------------------------------------------------------

  /** CSS pixels per metre. */
  private get scale(): number {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    return Math.max(1e-6, Math.min(w / SPAN_X, h / SPAN_Z) * this.zoom);
  }

  private lookAt(x: number, z: number, zoom: number): void {
    this.zoom = Math.min(MAX_ZOOM, Math.max(1, zoom));
    // half of what the view shows; a view wider than the continent stays centred
    const hx = this.canvas.clientWidth / 2 / this.scale;
    const hz = this.canvas.clientHeight / 2 / this.scale;
    const hold = (v: number, half: number, lo: number, hi: number): number => (half * 2 >= hi - lo ? (lo + hi) / 2 : Math.min(hi - half, Math.max(lo + half, v)));
    this.cx = hold(x, hx, B.minX, B.maxX);
    this.cz = hold(z, hz, B.minZ, B.maxZ);
    this.labels = null;
  }

  /** Keeps the point `at` (default: the middle) where it is on screen. */
  private zoomBy(f: number, at = { x: this.cx, z: this.cz }): void {
    const next = Math.min(MAX_ZOOM, Math.max(1, this.zoom * f));
    const k = this.zoom / next;
    this.lookAt(at.x + (this.cx - at.x) * k, at.z + (this.cz - at.z) * k, next);
  }

  private centreOnViewer(): void {
    const v = this.cb.getViewer();
    this.lookAt(v.x, v.z, Math.max(this.zoom, 2.5));
  }

  private toWorld(e: MouseEvent): { x: number; z: number } {
    const r = this.canvas.getBoundingClientRect();
    return { x: this.cx + (e.clientX - r.left - r.width / 2) / this.scale, z: this.cz + (e.clientY - r.top - r.height / 2) / this.scale };
  }

  private regionAtPoint(p: { x: number; z: number }): RegionId | null {
    if (p.x < B.minX || p.x > B.maxX || p.z < B.minZ || p.z > B.maxZ) return null;
    // the icon of a dungeon leads to its entrance, not to the region above it
    const dungeon = DUNGEON_SITES.find((s) => Math.hypot(s.x - p.x, s.z - p.z) < ICON_REACH / this.scale);
    return dungeon?.region ?? getMacroRegionAt(p.x, p.z, this.seed);
  }

  private px(x: number): number {
    return (x - this.cx) * this.scale + this.canvas.clientWidth / 2;
  }
  private pz(z: number): number {
    return (z - this.cz) * this.scale + this.canvas.clientHeight / 2;
  }

  private drawOutline(): void {
    const c = this.outline.getContext('2d')!;
    c.clearRect(0, 0, RASTER_W, RASTER_H);
    const want = REGION_LIST.findIndex((r) => r.id === this.selected) + 1;
    if (want === 0) return;
    const img = c.createImageData(RASTER_W, RASTER_H);
    const at = (i: number, j: number): boolean => i >= 0 && j >= 0 && i < RASTER_W && j < RASTER_H && this.regionAt[j * RASTER_W + i] === want;
    for (let j = 0; j < RASTER_H; j++) {
      for (let i = 0; i < RASTER_W; i++) {
        if (!at(i, j)) continue;
        const edge = !at(i - 1, j) || !at(i + 1, j) || !at(i, j - 1) || !at(i, j + 1);
        img.data.set([255, 243, 214, edge ? 255 : 46], (j * RASTER_W + i) * 4);
      }
    }
    c.putImageData(img, 0, 0);
  }

  /** Paints the next batch of raster rows (called every frame while open until complete). */
  private paintRaster(): void {
    if (this.rasterRow >= RASTER_H) return;
    const t0 = performance.now();
    const mppX = SPAN_X / RASTER_W;
    const mppZ = SPAN_Z / RASTER_H;
    const stride = RASTER_W + 1;
    if (this.rasterRow === 0) {
      for (let j = 0; j <= RASTER_H; j++) for (let i = 0; i <= RASTER_W; i++) this.heights[j * stride + i] = NaN;
    }
    const hAt = (i: number, j: number): number => {
      const k = j * stride + i;
      if (Number.isNaN(this.heights[k])) this.heights[k] = getMacroTerrainHeight(B.minX + i * mppX, B.minZ + j * mppZ, this.seed);
      return this.heights[k];
    };
    const img = this.bgCtx.createImageData(RASTER_W, 1);
    while (this.rasterRow < RASTER_H && performance.now() - t0 < RASTER_BUDGET_MS) {
      const j = this.rasterRow++;
      const rowNation = new Int16Array(RASTER_W);
      for (let i = 0; i < RASTER_W; i++) {
        const h = hAt(i, j);
        const hx = hAt(Math.min(i + 1, RASTER_W), j) - hAt(Math.max(i - 1, 0), j);
        const hz = hAt(i, Math.min(j + 1, RASTER_H)) - hAt(i, Math.max(j - 1, 0));
        const shade = Math.max(0.4, Math.min(1.35, 1 - ((hx * 0.6 + hz * 0.8) / (2 * mppX)) * 2.2));
        let id: RegionId | null = null;
        let r: number;
        let g: number;
        let b: number;
        if (h < SEA_LEVEL - 0.05) {
          // the map's own edge fades into the open sea
          const rim = 1 - Math.min(i, j, RASTER_W - 1 - i, RASTER_H - 1 - j) / 40;
          const d = Math.min(1, Math.max(rim, -h / 30));
          r = 58 - d * (58 - SEA[0]);
          g = 122 - d * (122 - SEA[1]);
          b = 130 - d * (130 - SEA[2]);
        } else {
          id = getMacroRegionAt(B.minX + i * mppX, B.minZ + j * mppZ, this.seed);
          const c = id ? REGIONS[id].accent : 0x888888;
          const k = Math.min(1, h / 120) * 0.25 * 255;
          r = ((c >> 16) & 255) * shade + k;
          g = ((c >> 8) & 255) * shade + k;
          b = (c & 255) * shade + k;
        }
        this.regionAt[j * RASTER_W + i] = REGION_LIST.findIndex((o) => o.id === id) + 1;
        // Kingdoms: light tint of the owning nation + a border line where the owner changes.
        const nation = h < SEA_LEVEL - 0.05 ? '' : nationAtMacro(B.minX + i * mppX, B.minZ + j * mppZ, this.seed);
        let ni = this.nationIds.indexOf(nation);
        if (ni < 0) ni = this.nationIds.push(nation) - 1;
        if (nation) {
          const nc = NATION_COLORS[nation] ?? 0xffffff;
          r = r * 0.8 + ((nc >> 16) & 255) * 0.2;
          g = g * 0.8 + ((nc >> 8) & 255) * 0.2;
          b = b * 0.8 + (nc & 255) * 0.2;
        }
        if (h >= SEA_LEVEL - 0.05) {
          const grey = 0.3 * r + 0.59 * g + 0.11 * b;
          r = r * 0.55 + grey * 0.45 * 1.06;
          g = g * 0.55 + grey * 0.45 * 0.99;
          b = b * 0.55 + grey * 0.45 * 0.82;
        }
        const left = i > 0 ? rowNation[i - 1] : ni;
        const up = this.prevNation[i];
        if (h >= SEA_LEVEL - 0.05 && ni > 0 && ((left > 0 && left !== ni) || (up > 0 && up !== ni))) {
          r = 250;
          g = 235;
          b = 190;
        }
        rowNation[i] = ni;
        img.data[i * 4] = Math.max(0, Math.min(255, r));
        img.data[i * 4 + 1] = Math.max(0, Math.min(255, g));
        img.data[i * 4 + 2] = Math.max(0, Math.min(255, b));
        img.data[i * 4 + 3] = 255;
      }
      this.bgCtx.putImageData(img, 0, j);
      this.prevNation = rowNation;
    }
  }

  // ------------------------------------------------------------------------------ labels

  private font(kind: Label['kind']): { px: number; css: string } {
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const px = Math.round(rem * (kind === 'region' ? 1.3 : kind === 'capital' ? 1.05 : 0.95));
    return { px, css: `700 ${px}px ${kind === 'region' ? "'Alegreya',Georgia,serif" : "'Alegreya Sans','Segoe UI',sans-serif"}` };
  }

  /** Places names from most to least important, each where it covers nothing placed before. */
  private layoutLabels(): Label[] {
    const c = this.ctx;
    const placed: Array<readonly [x0: number, y0: number, x1: number, y1: number]> = [];
    const out: Label[] = [];
    const { clientWidth: w, clientHeight: h } = this.canvas;
    const icons = WORLD_SITES.map((s) => [this.px(s.x) - 8, this.pz(s.z) - 8, this.px(s.x) + 8, this.pz(s.z) + 8] as const);
    const covers = (b: (typeof placed)[number], list: typeof placed): number =>
      list.filter((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]).length;
    const put = (text: string, x: number, y: number, kind: Label['kind'], spots: ReadonlyArray<readonly [number, number]>, region?: RegionId): void => {
      if (x < -60 || y < -40 || x > w + 60 || y > h + 40) return;
      const { px, css } = this.font(kind);
      c.font = css;
      const words = text.split(' ');
      const half = Math.ceil(words.length / 2);
      const lines = kind === 'region' && words.length > 2 ? [words.slice(0, half).join(' '), words.slice(half).join(' ')] : [text];
      const lw = Math.max(...lines.map((l) => c.measureText(l).width)) / 2 + 3;
      const lh = (lines.length * px * 1.05) / 2 + 1;
      let best: { x: number; y: number; bad: number } | null = null;
      for (const [ox, oy] of spots) {
        const at = { x: Math.min(w - lw - 4, Math.max(lw + 4, x + ox * (lw + 10))), y: Math.min(h - lh - 4, Math.max(lh + 4, y + oy * (lh + 10))) };
        const box = [at.x - lw, at.y - lh, at.x + lw, at.y + lh] as const;
        if (covers(box, placed) > 0) continue;
        // a region's name belongs inside the region, even at the price of an icon under it
        const outside = region !== undefined && this.regionAtPoint({ x: this.cx + (at.x - w / 2) / this.scale, z: this.cz + (at.y - h / 2) / this.scale }) !== region;
        const bad = covers(box, icons) + (outside ? 6 : 0) + Math.hypot(ox, oy) * 0.4;
        if (!best || bad < best.bad) best = { ...at, bad };
      }
      if (!best || (best.bad >= 1 && kind !== 'region')) return;
      placed.push([best.x - lw, best.y - lh, best.x + lw, best.y + lh]);
      out.push({ lines, x: best.x, y: best.y, kind, region });
    };
    const around: Array<readonly [number, number]> = [];
    for (let oy = -4; oy <= 4; oy += 0.5) for (const ox of [-1.2, -0.8, -0.4, 0, 0.4, 0.8, 1.2]) around.push([ox, oy]);
    const beside: ReadonlyArray<readonly [number, number]> = [[0, -1], [0, 1], [1, 0], [-1, 0]];
    for (const r of REGION_LIST) {
      if (r.layer === 'underground') continue;
      const p = regionCenter(r.id);
      put(r.name, this.px(p.x), this.pz(p.z), 'region', around, r.id);
    }
    const rank = (s: (typeof WORLD_SITES)[number]): number => (s.town?.size === 'capital' ? 0 : s.town && s.town.size !== 'village' ? 1 : s.town ? 2 : 3);
    for (const s of [...WORLD_SITES].sort((a, b) => rank(a) - rank(b))) {
      const k = rank(s);
      if ((k === 2 && this.zoom < 1.7) || (k === 3 && this.zoom < 2.4)) continue;
      put(shortName(s.label), this.px(s.x), this.pz(s.z), k === 0 ? 'capital' : k === 3 ? 'place' : 'town', beside);
    }
    return out;
  }

  private drawLabel(l: Label, bright: boolean): void {
    const c = this.ctx;
    const { px, css } = this.font(l.kind);
    c.font = css;
    c.lineWidth = px * 0.28;
    c.strokeStyle = 'rgba(14,24,25,0.82)';
    c.fillStyle = bright ? '#ffd98a' : l.kind === 'region' ? '#ffffff' : l.kind === 'capital' ? '#ffe2a6' : PAPER;
    l.lines.forEach((t, i) => {
      const y = l.y + (i - (l.lines.length - 1) / 2) * px * 1.05;
      c.strokeText(t, l.x, y);
      c.fillText(t, l.x, y);
    });
  }

  private draw(): void {
    const c = this.ctx;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const { clientWidth: w, clientHeight: h } = this.canvas;
    if (w === 0 || h === 0) return;
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
      this.lookAt(this.cx, this.cz, this.zoom);
    }
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.fillStyle = `rgb(${SEA.join()})`;
    c.fillRect(0, 0, w, h);
    c.imageSmoothingEnabled = true;
    c.imageSmoothingQuality = 'high';
    const area = [this.px(B.minX), this.pz(B.minZ), SPAN_X * this.scale, SPAN_Z * this.scale] as const;
    c.drawImage(this.bg, ...area);
    if (this.selected) c.drawImage(this.outline, ...area);

    // roads
    c.lineCap = 'round';
    c.lineJoin = 'round';
    for (const r of WORLD_ROADS) {
      const main = r.kind === 'main';
      c.beginPath();
      r.points.forEach(([x, z], i) => (i ? c.lineTo(this.px(x), this.pz(z)) : c.moveTo(this.px(x), this.pz(z))));
      c.strokeStyle = 'rgba(40,28,16,0.6)';
      c.lineWidth = main ? 4 : 2.6;
      c.stroke();
      c.strokeStyle = main ? '#f2dfb0' : '#d8c296';
      c.lineWidth = main ? 2 : 1.3;
      c.setLineDash(main ? [] : [4, 4]);
      c.stroke();
      c.setLineDash([]);
    }

    // points of interest
    for (const s of WORLD_SITES) {
      const k = s === this.hoverSite ? 1.35 : s.town?.size === 'capital' ? 1.15 : 0.85;
      c.save();
      c.translate(this.px(s.x), this.pz(s.z));
      c.scale(k, k);
      c.lineWidth = 1.8;
      c.fillStyle = s === this.hoverSite ? '#7fd3ea' : s.icon === 'dungeon' ? '#3a2348' : s.town?.size === 'capital' ? '#ffd98a' : PAPER;
      c.strokeStyle = s.icon === 'dungeon' ? PAPER : INK;
      c.fill(iconPath(s.icon));
      c.stroke(iconPath(s.icon));
      c.restore();
    }

    c.textAlign = 'center';
    c.textBaseline = 'middle';
    this.labels ??= this.layoutLabels();
    const lit = this.hoverSite ? null : this.hoverRegion;
    for (const l of this.labels) this.drawLabel(l, l.region !== undefined && (l.region === lit || l.region === this.selected));

    for (const q of this.cb.getQuests()) {
      const x = this.px(q.x);
      const y = this.pz(q.z);
      c.beginPath();
      c.arc(x, y, 9, 0, Math.PI * 2);
      c.fillStyle = q.ready ? '#ffd24a' : '#7fd3ea';
      c.fill();
      c.lineWidth = 2;
      c.strokeStyle = INK;
      c.stroke();
      const { css, px } = this.font('town');
      c.font = css;
      c.fillStyle = INK;
      c.fillText(q.ready ? '?' : '!', x, y + 1);
      // Seen from afar the title would cover the names of cities.
      if (this.zoom < QUEST_TITLE_ZOOM) continue;
      c.lineWidth = px * 0.28;
      c.strokeStyle = 'rgba(14,24,25,0.9)';
      c.strokeText(q.title, x, y + 11 + px * 0.6);
      c.fillStyle = q.ready ? '#ffe08a' : '#bdeefb';
      c.fillText(q.title, x, y + 11 + px * 0.6);
    }

    // viewer
    const v = this.cb.getViewer();
    c.save();
    c.translate(this.px(v.x), this.pz(v.z));
    c.rotate(Math.PI - v.yaw);
    c.beginPath();
    c.moveTo(0, -13);
    c.lineTo(8, 10);
    c.lineTo(0, 5);
    c.lineTo(-8, 10);
    c.closePath();
    c.fillStyle = '#e8503c';
    c.fill();
    c.lineWidth = 2;
    c.strokeStyle = '#ffffff';
    c.stroke();
    c.restore();

    // the name of the place under the mouse, over everything
    if (this.hoverSite) {
      const { css, px } = this.font('capital');
      c.font = css;
      const text = this.hoverSite.label;
      const half = c.measureText(text).width / 2 + 10;
      const x = Math.min(w - half - 4, Math.max(half + 4, this.px(this.hoverSite.x)));
      const y = this.pz(this.hoverSite.z) + (this.pz(this.hoverSite.z) > 50 ? -px - 12 : px + 12);
      c.fillStyle = 'rgba(14,24,25,0.94)';
      c.strokeStyle = '#a9854a';
      c.lineWidth = 1;
      c.beginPath();
      c.rect(x - half, y - px * 0.8, half * 2, px * 1.6);
      c.fill();
      c.stroke();
      c.fillStyle = PAPER;
      c.fillText(text, x, y);
    }
  }

  private renderInfo(): void {
    const id = this.selected;
    if (!id) {
      const sign = (icon: string, text: string): HTMLElement => {
        const t = document.createElement('template');
        t.innerHTML = `<svg viewBox="-10 -10 20 20" fill="${icon === 'dungeon' ? '#3a2348' : PAPER}" stroke="${icon === 'dungeon' ? PAPER : INK}" stroke-width="1.8" aria-hidden="true"><path d="${ICON_PATH[icon]}"/></svg>`;
        return el('div', '', t.content.firstElementChild!, text);
      };
      this.info.replaceChildren(
        el('div', 'title', 'Lục địa Aurelia'),
        el('div', '', 'Bấm vào một vùng để xem ở đó có gì.'),
        el('div', 'legend', sign('city', 'Thành thị'), sign('landmark', 'Thắng cảnh'), sign('port', 'Bến cảng'), sign('camp', 'Trại, tụ điểm'), sign('dungeon', 'Hầm ngầm')),
        el('div', 'muted', 'Nét liền là đường lớn, nét đứt là đường mòn. Viền sáng là biên giới.'),
        el('div', 'title', 'Các nước'),
        el('div', 'legend', ...Object.entries(NATION_COLORS).map(([n, colour]) => {
          const chip = el('i', 'chip');
          chip.style.background = hex(colour);
          return el('div', '', chip, nationName(n));
        })),
      );
      return;
    }
    const r = REGIONS[id];
    const nations = r.nations.map((n) => NATIONS[n]?.name).filter(Boolean).join(', ') || 'Không thuộc nước nào';
    const pois = WORLD_SITES.filter((s) => s.region === id || (id === '2' && s.region === '3') || (id === '7' && s.region === '16'));
    const [t0, t1] = r.monsterTier;
    const fact = (what: string, value: string): HTMLElement[] => [el('dt', '', what), el('dd', '', value)];
    const go = this.cb.onTeleport;
    this.info.replaceChildren(
      el('div', 'title', r.name),
      el('div', '', r.blurb),
      el(
        'dl',
        '',
        ...fact('Quái vật', t0 === t1 ? `Bậc ${t0}` : `Bậc ${t0} đến ${t1}`),
        ...fact('Chủng tộc', r.races.join(', ')),
        ...fact('Nguyên tố', r.elements.map((e) => ELEMENT_LABEL[e]).join(', ')),
        ...fact('Ma lực', MANA_LABEL[r.mana]),
        ...fact('Quốc gia', nations),
        ...(pois.length ? fact('Điểm đến', pois.map((p) => p.label).join(', ')) : []),
      ),
      go
        ? button('Dịch chuyển tới đây', () => {
            this.setOpen(false);
            go(id);
          }, 'btn-main')
        : el('div', 'muted', 'Khi chơi mạng, đi bộ hoặc đi phà để tới nơi khác.'),
      button('Xem chú giải', () => {
        this.selected = null;
        this.renderInfo();
      }),
    );
  }

  /** Call every frame. */
  update(): void {
    if (!this.open) return;
    this.paintRaster();
    this.draw();
  }
}

// ---------------------------------------------------------------------------------------------
// "Entering region" banner
// ---------------------------------------------------------------------------------------------

export interface CustomBannerPlace {
  readonly id: string;
  readonly title: string;
  readonly subtitle: string;
  readonly owner?: string;
}

export class RegionBanner {
  private readonly el = el('div', 'region');
  private hideAt = 0;
  private current: RegionId | null | undefined = undefined;
  private customId: string | null = null;
  private nation: string | undefined = undefined;

  constructor(parent: HTMLElement) {
    this.el.setAttribute('role', 'status');
    parent.appendChild(this.el);
  }

  setVisible(on: boolean): void {
    this.el.hidden = !on;
  }

  private show(nowSec: number, title: string, about: string, owner: string, ownerColour: number | null): void {
    const chip = el('i', 'chip');
    if (ownerColour !== null) chip.style.background = hex(ownerColour);
    this.el.replaceChildren(
      el('b', '', title),
      el('div', 'rule', el('i')),
      ...(owner ? [el('div', 'owner', ...(ownerColour !== null ? [chip] : []), owner)] : []),
      ...(about ? [el('span', '', about)] : []),
    );
    this.el.style.opacity = '1';
    this.hideAt = nowSec + 4.5;
  }

  /** Shows the banner when the region, owning nation, or custom landmark (e.g. Nghịch Thiên thành) changes. */
  update(region: RegionId | null, nowSec: number, nation = '', customPlace: CustomBannerPlace | null = null, busy = false): void {
    if (busy) this.hideAt = 0;
    if (customPlace) {
      if (this.customId !== customPlace.id) {
        this.customId = customPlace.id;
        this.show(nowSec, customPlace.title, customPlace.subtitle, customPlace.owner ?? '', null);
      }
    } else if (this.customId !== null || region !== this.current || nation !== this.nation) {
      this.customId = null;
      this.current = region;
      this.nation = nation;
      const r = region ? REGIONS[region] : null;
      if (r) this.show(nowSec, r.name, `${r.races.join(', ')}. Ma lực ${MANA_LABEL[r.mana].toLowerCase()}`, nation ? nationName(nation) : 'Vùng tự do', nation ? (NATION_COLORS[nation] ?? 0xffffff) : null);
      else this.show(nowSec, 'Biển cả', '', '', null);
    }
    if (busy || nowSec > this.hideAt) this.el.style.opacity = '0';
  }
}
