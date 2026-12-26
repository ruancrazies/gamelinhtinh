/**
 * Mini map (top-left): north-up local map around the player with terrain shading, roads, houses,
 * monsters / NPCs / dropped bags, region + kingdom name. Zoom with the − / + buttons or the - / = keys.
 *
 * Terrain is rendered into cached 64×64 px tiles per zoom level, a few tiles per frame, so it never
 * stalls the game.
 */
import type { BuildingParams } from '@shared/types';
import { EMPTY_Q, type LandmarkPose, type WalkLayerMeta } from '@shared/meshLandmarks';
import { REGIONS } from '@shared/regions';
import { getMacroTerrainHeight } from '@shared/terrainMath';
import { getMacroRegionAt, SEA_LEVEL } from '@shared/worldTerrain';
import { WORLD_ROADS } from '@shared/worldRoads';
import { dungeonRegionAt } from '@shared/structurePlans';
import { NATION_COLORS, nationAtMacro, nationName } from '@shared/worldTowns';

const SIZE = 210;
const TILE_PX = 64;
const ZOOMS = [1, 2, 4, 8, 16]; // metres per pixel
const TILE_BUDGET_MS = 4;
const REDRAW_EVERY = 1 / 20;

const MARKER_COLOR: Record<MiniMapMarker['kind'], string> = {
  monster: '#ff3b30',
  boss: '#ff7a1a',
  npc: '#ffe9a0',
  bag: '#ffd24a',
  player: '#6fb4ff',
  ally: '#52d67a',
  event: '#e07bff',
  giver: '#ffd24a',
  quest: '#7fd3ea',
  handin: '#ffd24a',
};

export interface MiniMapMarker {
  x: number;
  z: number;
  /** `giver` has work, `quest` is where to do it, `handin` where to bring it back; the last two stay on the rim when far. */
  kind: 'monster' | 'boss' | 'npc' | 'bag' | 'player' | 'ally' | 'event' | 'giver' | 'quest' | 'handin';
}

export interface MiniMapIslandView {
  readonly id: string;
  readonly name: string;
  readonly subtitle: string;
  readonly pose: LandmarkPose;
  readonly layers: readonly { readonly meta: WalkLayerMeta; readonly walkTop: Uint16Array }[];
}

export interface MiniMapSource {
  viewer(): { x: number; z: number; yaw: number };
  markers(): MiniMapMarker[];
  /** Returns non-null ONLY when the player is standing on a floating island; ground players receive null. */
  islandView?(): MiniMapIslandView | null;
}

const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;

export class MiniMap {
  private readonly root = document.createElement('div');
  private readonly canvas = document.createElement('canvas');
  private readonly ctx: CanvasRenderingContext2D;
  private readonly label = document.createElement('div');
  private readonly tiles = new Map<string, HTMLCanvasElement>();
  private readonly queue: string[] = [];
  private zoomIdx = 1;
  private since = 0;
  private lastLabel = '';
  private labelTimer = 0;
  private lastOnIsland = false;
  private islandCanvasCache: {
    id: string;
    canvas: HTMLCanvasElement;
    originX: number;
    originZ: number;
    worldW: number;
    worldH: number;
  } | null = null;

  constructor(
    parent: HTMLElement,
    private readonly seed: number,
    private readonly buildings: readonly BuildingParams[],
    private readonly src: MiniMapSource,
  ) {
    this.root.className = 'minimap plate plate-s';
    this.canvas.width = this.canvas.height = SIZE;
    this.ctx = this.canvas.getContext('2d')!;
    this.label.className = 'minimap-label';
    const zoom = document.createElement('div');
    zoom.className = 'minimap-zoom';
    for (const [txt, d] of [['+', -1], ['−', 1]] as const) {
      const b = document.createElement('button');
      b.textContent = txt;
      b.className = 'btn btn-s';
      b.setAttribute('aria-label', d < 0 ? 'Phóng to bản đồ nhỏ' : 'Thu nhỏ bản đồ nhỏ');
      b.onclick = (e) => {
        e.stopPropagation();
        this.zoom(d);
        b.blur();
      };
      b.onmousedown = (e) => e.stopPropagation();
      zoom.appendChild(b);
    }
    this.root.append(this.canvas, this.label, zoom);
    parent.appendChild(this.root);
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      if (e.code === 'Minus' || e.code === 'NumpadSubtract') this.zoom(1);
      if (e.code === 'Equal' || e.code === 'NumpadAdd') this.zoom(-1);
    });
  }

  zoom(delta: number): void {
    this.zoomIdx = Math.max(0, Math.min(ZOOMS.length - 1, this.zoomIdx + delta));
    this.since = REDRAW_EVERY;
  }

  setVisible(v: boolean): void {
    this.root.hidden = !v;
  }

  // ------------------------------------------------------------------------------ tiles

  private tileKey(z: number, i: number, j: number): string {
    return `${z}:${i}:${j}`;
  }

  private renderTile(key: string): void {
    const [zi, i, j] = key.split(':').map(Number);
    const mpp = ZOOMS[zi];
    const span = TILE_PX * mpp;
    const x0 = i * span;
    const z0 = j * span;
    const c = document.createElement('canvas');
    c.width = c.height = TILE_PX;
    const ctx = c.getContext('2d')!;
    const img = ctx.createImageData(TILE_PX, TILE_PX);
    const n = TILE_PX + 1;
    const hs = new Float32Array(n * n);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) hs[y * n + x] = getMacroTerrainHeight(x0 + x * mpp, z0 + y * mpp, this.seed);
    for (let y = 0; y < TILE_PX; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        const h = hs[y * n + x];
        const dx = hs[y * n + x + 1] - h;
        const dz = hs[(y + 1) * n + x] - h;
        const shade = Math.max(0.55, Math.min(1.3, 1 - ((dx * 0.6 + dz * 0.8) / mpp) * 1.4));
        let r: number;
        let g: number;
        let b: number;
        if (h < SEA_LEVEL - 0.05) {
          const d = Math.min(1, -h / 20);
          r = 40 - d * 20;
          g = 120 - d * 50;
          b = 195 - d * 50;
        } else {
          const id = getMacroRegionAt(x0 + x * mpp, z0 + y * mpp, this.seed);
          const col = id ? REGIONS[id].accent : 0x888888;
          // Desaturate toward a natural grass/earth tone so the minimap reads like terrain, not a political map.
          const k = Math.min(1, Math.max(0, h / 150)) * 40;
          r = (((col >> 16) & 255) * 0.55 + 70 * 0.45) * shade + k;
          g = (((col >> 8) & 255) * 0.55 + 110 * 0.45) * shade + k;
          b = ((col & 255) * 0.55 + 50 * 0.45) * shade + k;
        }
        const p = (y * TILE_PX + x) * 4;
        img.data[p] = Math.max(0, Math.min(255, r));
        img.data[p + 1] = Math.max(0, Math.min(255, g));
        img.data[p + 2] = Math.max(0, Math.min(255, b));
        img.data[p + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    this.tiles.set(key, c);
    if (this.tiles.size > 220) {
      // drop the oldest tiles (Map keeps insertion order)
      const first = this.tiles.keys().next().value as string;
      this.tiles.delete(first);
    }
  }

  private pumpTiles(): void {
    const t0 = performance.now();
    while (this.queue.length && performance.now() - t0 < TILE_BUDGET_MS) {
      const k = this.queue.shift()!;
      if (!this.tiles.has(k)) this.renderTile(k);
    }
  }

  // ------------------------------------------------------------------------------ draw

  update(dt: number): void {
    this.pumpTiles();
    this.since += dt;
    if (this.since < REDRAW_EVERY) return;
    this.since = 0;
    this.draw();
  }

  /** Rasterizes an island's baked walk grid ONCE into a clean elevation-shaded floor-plan canvas. */
  private getIslandPlan(view: MiniMapIslandView): {
    canvas: HTMLCanvasElement;
    originX: number;
    originZ: number;
    worldW: number;
    worldH: number;
  } | null {
    if (this.islandCanvasCache && this.islandCanvasCache.id === view.id) return this.islandCanvasCache;
    if (view.layers.length === 0) return null;
    const base = view.layers[0].meta;
    const W = base.cols;
    const H = base.rows;
    const heights = new Float32Array(W * H).fill(NaN);
    let minY = Infinity;
    let maxY = -Infinity;
    for (const layer of view.layers) {
      const m = layer.meta;
      for (let r = 0; r < m.rows; r++) {
        for (let c = 0; c < m.cols; c++) {
          const q = layer.walkTop[r * m.cols + c];
          if (q === EMPTY_Q) continue;
          const y = m.yMin + q * m.yStep;
          const lx = m.originX + c * m.cell;
          const lz = m.originZ + r * m.cell;
          const bc = Math.round((lx - base.originX) / base.cell);
          const br = Math.round((lz - base.originZ) / base.cell);
          if (bc < 0 || bc >= W || br < 0 || br >= H) continue;
          const idx = br * W + bc;
          if (Number.isNaN(heights[idx]) || y > heights[idx]) heights[idx] = y;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    const spanY = Math.max(1, maxY - minY);
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d')!;
    const img = ctx.createImageData(W, H);
    for (let r = 0; r < H; r++) {
      for (let c = 0; c < W; c++) {
        const idx = r * W + c;
        const y = heights[idx];
        if (Number.isNaN(y)) continue;
        // Detect outer cliff border & tier steps for crisp architectural readability
        const isEdge =
          c === 0 || c === W - 1 || r === 0 || r === H - 1 ||
          Number.isNaN(heights[idx - 1]) || Number.isNaN(heights[idx + 1]) ||
          Number.isNaN(heights[idx - W]) || Number.isNaN(heights[idx + W]);
        const hx = (c < W - 1 && !Number.isNaN(heights[idx + 1]) ? heights[idx + 1] : y) - y;
        const hz = (r < H - 1 && !Number.isNaN(heights[idx + W]) ? heights[idx + W] : y) - y;
        const slope = Math.hypot(hx, hz) / base.cell;
        const t = Math.max(0, Math.min(1, (y - minY) / spanY));
        let cr = 186 + t * 56;
        let cg = 182 + t * 52;
        let cb = 174 + t * 44;
        if (slope > 0.16) {
          // Highlight walkable stairs / ramps with subtle warm golden-ivory tint
          cr = Math.min(255, cr + 20);
          cg = Math.min(255, cg + 10);
          cb = Math.max(0, cb - 14);
        }
        if (isEdge) {
          cr *= 0.62;
          cg *= 0.66;
          cb *= 0.74;
        }
        const p = idx * 4;
        img.data[p] = Math.round(cr);
        img.data[p + 1] = Math.round(cg);
        img.data[p + 2] = Math.round(cb);
        img.data[p + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    this.islandCanvasCache = {
      id: view.id,
      canvas,
      originX: base.originX,
      originZ: base.originZ,
      worldW: W * base.cell,
      worldH: H * base.cell,
    };
    return this.islandCanvasCache;
  }

  private draw(): void {
    const c = this.ctx;
    const v = this.src.viewer();
    const zi = this.zoomIdx;
    const mpp = ZOOMS[zi];

    const island = this.src.islandView?.() ?? null;
    if (Boolean(island) !== this.lastOnIsland) {
      this.lastOnIsland = Boolean(island);
      this.labelTimer = 0;
    }
    if (island) {
      const plan = this.getIslandPlan(island);
      // Soft high-altitude cloud-ring sky backdrop (completely replaces terrain/ocean far below!)
      const grad = c.createRadialGradient(SIZE / 2, SIZE / 2, 16, SIZE / 2, SIZE / 2, SIZE * 0.72);
      grad.addColorStop(0, '#2a4268');
      grad.addColorStop(1, '#182844');
      c.fillStyle = grad;
      c.fillRect(0, 0, SIZE, SIZE);

      if (plan) {
        c.save();
        // North-up world view centered on player; transform island local space using live `pose` & `rotationY`!
        c.translate(SIZE / 2 + (island.pose.x - v.x) / mpp, SIZE / 2 + (island.pose.z - v.z) / mpp);
        c.rotate(-island.pose.rotationY);
        c.imageSmoothingEnabled = mpp > 1;
        c.drawImage(
          plan.canvas,
          plan.originX / mpp,
          plan.originZ / mpp,
          plan.worldW / mpp,
          plan.worldH / mpp,
        );
        c.restore();
      }

      // Player arrow (north-up)
      c.save();
      c.translate(SIZE / 2, SIZE / 2);
      c.rotate(Math.PI - v.yaw);
      c.beginPath();
      c.moveTo(0, -9);
      c.lineTo(6, 7);
      c.lineTo(0, 3);
      c.lineTo(-6, 7);
      c.closePath();
      c.fillStyle = '#4ad1ff';
      c.fill();
      c.lineWidth = 2;
      c.strokeStyle = '#ffffff';
      c.stroke();
      c.restore();

      // North marker + scale bar
      c.font = '700 12px "Segoe UI",system-ui,sans-serif';
      c.textAlign = 'center';
      c.fillStyle = '#ffffff';
      c.strokeStyle = 'rgba(0,0,0,0.8)';
      c.lineWidth = 3;
      c.strokeText('B', SIZE / 2, 13);
      c.fillText('B', SIZE / 2, 13);
      const barM = mpp * 50;
      c.fillRect(8, SIZE - 10, 50, 3);
      c.textAlign = 'left';
      c.font = '600 10px "Segoe UI",system-ui,sans-serif';
      c.strokeText(`${barM} m`, 8, SIZE - 14);
      c.fillText(`${barM} m`, 8, SIZE - 14);

      this.labelTimer -= REDRAW_EVERY;
      if (this.labelTimer <= 0) {
        this.labelTimer = 0.25;
        const cos = Math.cos(island.pose.rotationY);
        const sin = Math.sin(island.pose.rotationY);
        const dx = v.x - island.pose.x;
        const dz = v.z - island.pose.z;
        const lx = Math.round(dx * cos - dz * sin);
        const lz = Math.round(dx * sin + dz * cos);
        const html =
          `<b>${island.name}</b>` +
          `<br>${island.subtitle}` +
          `<br><span class="muted">Đảo: ${lx}, ${lz}</span>`;
        if (html !== this.lastLabel) {
          this.label.innerHTML = html;
          this.lastLabel = html;
        }
      }
      return;
    }

    const span = TILE_PX * mpp;
    const half = (SIZE / 2) * mpp;
    const wx0 = v.x - half;
    const wz0 = v.z - half;
    const toX = (x: number) => (x - wx0) / mpp;
    const toY = (z: number) => (z - wz0) / mpp;

    c.fillStyle = '#163a66';
    c.fillRect(0, 0, SIZE, SIZE);
    const i0 = Math.floor(wx0 / span);
    const j0 = Math.floor(wz0 / span);
    const i1 = Math.floor((wx0 + SIZE * mpp) / span);
    const j1 = Math.floor((wz0 + SIZE * mpp) / span);
    this.queue.length = 0;
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const key = this.tileKey(zi, i, j);
        const tile = this.tiles.get(key);
        if (tile) c.drawImage(tile, toX(i * span), toY(j * span), TILE_PX + 0.5, TILE_PX + 0.5);
        else this.queue.push(key);
      }
    }
    // nearest tiles first
    this.queue.sort((a, b) => dist(a) - dist(b));
    function dist(k: string): number {
      const [, i, j] = k.split(':').map(Number);
      return Math.hypot((i + 0.5) * span - v.x, (j + 0.5) * span - v.z);
    }

    // roads
    c.lineCap = 'round';
    c.lineJoin = 'round';
    for (const r of WORLD_ROADS) {
      c.beginPath();
      let inView = false;
      r.points.forEach(([x, z], k) => {
        const px = toX(x);
        const py = toY(z);
        if (px > -50 && px < SIZE + 50 && py > -50 && py < SIZE + 50) inView = true;
        if (k) c.lineTo(px, py);
        else c.moveTo(px, py);
      });
      if (!inView) continue;
      c.strokeStyle = 'rgba(60,40,20,0.6)';
      c.lineWidth = Math.max(2, (r.kind === 'main' ? 7 : 5) / mpp) + 1.5;
      c.stroke();
      c.strokeStyle = r.kind === 'main' ? '#ead7a6' : '#cdb58a';
      c.lineWidth = Math.max(1.2, (r.kind === 'main' ? 5.5 : 3.2) / mpp);
      c.stroke();
    }

    // houses (only when zoomed in enough to see them)
    if (mpp <= 4) {
      c.fillStyle = 'rgba(120,70,45,0.9)';
      c.strokeStyle = 'rgba(30,20,10,0.8)';
      c.lineWidth = 0.6;
      for (const b of this.buildings) {
        const px = toX(b.x);
        const py = toY(b.z);
        if (px < -15 || px > SIZE + 15 || py < -15 || py > SIZE + 15) continue;
        c.save();
        c.translate(px, py);
        c.rotate(-b.rotationY);
        c.fillRect(-b.width / 2 / mpp, -b.depth / 2 / mpp, b.width / mpp, b.depth / mpp);
        c.strokeRect(-b.width / 2 / mpp, -b.depth / 2 / mpp, b.width / mpp, b.depth / mpp);
        c.restore();
      }
    }

    // markers
    for (const m of this.src.markers()) {
      let px = toX(m.x);
      let py = toY(m.z);
      if (m.kind === 'quest' || m.kind === 'handin') {
        const over = Math.max(Math.abs(px - SIZE / 2), Math.abs(py - SIZE / 2)) / (SIZE / 2 - 9);
        if (over > 1) [px, py] = [SIZE / 2 + (px - SIZE / 2) / over, SIZE / 2 + (py - SIZE / 2) / over];
      }
      if (px < -4 || px > SIZE + 4 || py < -4 || py > SIZE + 4) continue;
      c.beginPath();
      const r = m.kind === 'boss' || m.kind === 'event' || m.kind === 'quest' ? 5.5 : m.kind === 'giver' || m.kind === 'handin' ? 7 : m.kind === 'bag' ? 4.5 : m.kind === 'npc' ? 2.5 : 3.2;
      if (m.kind === 'bag') c.rect(px - r, py - r, r * 2, r * 2);
      else c.arc(px, py, r, 0, Math.PI * 2);
      c.fillStyle = MARKER_COLOR[m.kind];
      c.fill();
      c.lineWidth = 1.2;
      c.strokeStyle = '#1a0e08';
      c.stroke();
      if (m.kind === 'giver' || m.kind === 'handin') {
        c.font = '700 11px "Segoe UI",system-ui,sans-serif';
        c.textAlign = 'center';
        c.fillStyle = '#1a0e08';
        c.fillText(m.kind === 'giver' ? '!' : '?', px, py + 4);
      }
    }

    // player arrow
    c.save();
    c.translate(SIZE / 2, SIZE / 2);
    c.rotate(Math.PI - v.yaw);
    c.beginPath();
    c.moveTo(0, -9);
    c.lineTo(6, 7);
    c.lineTo(0, 3);
    c.lineTo(-6, 7);
    c.closePath();
    c.fillStyle = '#4ad1ff';
    c.fill();
    c.lineWidth = 2;
    c.strokeStyle = '#ffffff';
    c.stroke();
    c.restore();

    // north marker + scale
    c.font = '700 12px "Segoe UI",system-ui,sans-serif';
    c.textAlign = 'center';
    c.fillStyle = '#ffffff';
    c.strokeStyle = 'rgba(0,0,0,0.8)';
    c.lineWidth = 3;
    c.strokeText('B', SIZE / 2, 13);
    c.fillText('B', SIZE / 2, 13);
    const barM = mpp * 50;
    c.fillRect(8, SIZE - 10, 50, 3);
    c.textAlign = 'left';
    c.font = '600 10px "Segoe UI",system-ui,sans-serif';
    c.strokeText(`${barM} m`, 8, SIZE - 14);
    c.fillText(`${barM} m`, 8, SIZE - 14);

    // region / kingdom label (refresh ~2×/s)
    this.labelTimer -= REDRAW_EVERY;
    if (this.labelTimer <= 0) {
      this.labelTimer = 0.5;
      const region = dungeonRegionAt(v.x, v.z) ?? getMacroRegionAt(v.x, v.z, this.seed);
      const nation = nationAtMacro(v.x, v.z, this.seed);
      const html =
        `<b>${region ? REGIONS[region].name : 'Biển cả'}</b>` +
        (nation ? `<br><i class="chip" style="background:${hex(NATION_COLORS[nation] ?? 0xffffff)}"></i> ${nationName(nation)}` : region ? '<br>Vùng tự do' : '') +
        `<br><span class="muted">${Math.round(v.x)}, ${Math.round(v.z)}</span>`;
      if (html !== this.lastLabel) {
        this.label.innerHTML = html;
        this.lastLabel = html;
      }
    }
  }
}
