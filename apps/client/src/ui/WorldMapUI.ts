/**
 * World map overlay (key M): hill-shaded map of the continent Aurelia painted progressively on first open,
 * region names, points of interest, the player marker, and a tooltip with the hovered region's details
 * (races, elements, mana density, monster tier, nations). Clicking a region fast-travels there (prototype
 * convenience). Also owns the "entering region" banner.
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

const B = TERRAIN_BOUNDS;
const SPAN_X = B.maxX - B.minX;
const SPAN_Z = B.maxZ - B.minZ;
const RASTER_W = 420;
const RASTER_H = Math.round((RASTER_W * SPAN_Z) / SPAN_X);
const SCALE = 3; // canvas pixels per raster pixel
const RASTER_BUDGET_MS = 7;
/** How close (canvas pixels) to a dungeon icon the mouse must be to mean the dungeon. */
const ICON_REACH = 16;
const DUNGEON_SITES = STRUCTURE_SITES.filter((s) => s.plan.modules.some((m) => m.k === 'cave' && m.dungeon)).map((s) => s.site);

export interface MapCallbacks {
  /** Fast travel to a region (prototype). */
  onTeleport(region: RegionId): void;
  /** Current position and facing (radians, 0 = +Z) of the player / camera. */
  getViewer(): { x: number; z: number; yaw: number };
}

const hex = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;

export class WorldMapUI {
  readonly root = document.createElement('div');
  private readonly canvas = document.createElement('canvas');
  private readonly ctx: CanvasRenderingContext2D;
  private readonly panel = document.createElement('div');
  private readonly bg = document.createElement('canvas');
  private readonly bgCtx: CanvasRenderingContext2D;
  private readonly heights = new Float32Array((RASTER_W + 1) * (RASTER_H + 1));
  private rasterRow = 0;
  /** Nation index per raster pixel of the previous row (for border lines). */
  private prevNation = new Int16Array(RASTER_W).fill(-1);
  private readonly nationIds: string[] = [''];
  private hover: RegionId | null = null;
  private open = false;

  constructor(
    parent: HTMLElement,
    private readonly cb: MapCallbacks,
    private readonly seed = DEFAULT_SEED,
  ) {
    this.root.style.cssText =
      'position:fixed;inset:0;z-index:60;display:none;align-items:center;justify-content:center;gap:16px;background:rgba(8,12,26,0.82);font-family:"Segoe UI",system-ui,sans-serif;color:#fff;';
    this.canvas.width = RASTER_W * SCALE;
    this.canvas.height = RASTER_H * SCALE;
    this.canvas.style.cssText =
      'max-height:88vh;max-width:min(66vw,calc(88vh * 1.04));aspect-ratio:' + `${SPAN_X}/${SPAN_Z}` + ';border:2px solid rgba(255,255,255,0.35);border-radius:8px;cursor:pointer;background:#0f2a55;';
    this.ctx = this.canvas.getContext('2d')!;

    this.bg.width = RASTER_W;
    this.bg.height = RASTER_H;
    this.bgCtx = this.bg.getContext('2d')!;
    this.bgCtx.fillStyle = '#0f2a55';
    this.bgCtx.fillRect(0, 0, RASTER_W, RASTER_H);

    this.panel.style.cssText =
      'width:290px;max-height:88vh;overflow:auto;background:rgba(20,26,50,0.92);border:1px solid rgba(255,255,255,0.25);border-radius:8px;padding:14px 16px;font-size:13px;line-height:1.5;';
    this.root.append(this.canvas, this.panel);
    parent.appendChild(this.root);

    // keep clicks on the map away from the game's window-level handlers (attack, pointer lock...)
    for (const type of ['mousedown', 'mouseup', 'click', 'wheel', 'contextmenu']) {
      this.root.addEventListener(type, (e) => {
        e.stopPropagation();
        if (type === 'contextmenu') e.preventDefault();
      });
    }
    this.canvas.addEventListener('mousemove', (e) => {
      this.hover = this.regionAtMouse(e);
      this.renderPanel();
    });
    this.canvas.addEventListener('mouseleave', () => {
      this.hover = null;
      this.renderPanel();
    });
    this.canvas.addEventListener('click', (e) => {
      const id = this.regionAtMouse(e);
      if (id) {
        this.setOpen(false);
        this.cb.onTeleport(id);
      }
    });
    this.renderPanel();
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
    this.open = v;
    this.root.style.display = v ? 'flex' : 'none';
    if (v && document.pointerLockElement) document.exitPointerLock();
  }

  // -------------------------------------------------------------------------------------------

  private toWorld(e: MouseEvent): { x: number; z: number } {
    const r = this.canvas.getBoundingClientRect();
    return { x: B.minX + ((e.clientX - r.left) / r.width) * SPAN_X, z: B.minZ + ((e.clientY - r.top) / r.height) * SPAN_Z };
  }

  private regionAtMouse(e: MouseEvent): RegionId | null {
    const p = this.toWorld(e);
    // the icon of a dungeon leads to its entrance, not to the region above it
    const reach = (ICON_REACH * SPAN_X) / this.canvas.width;
    const dungeon = DUNGEON_SITES.find((s) => Math.hypot(s.x - p.x, s.z - p.z) < reach);
    return dungeon?.region ?? getMacroRegionAt(p.x, p.z, this.seed);
  }

  private px(x: number): number {
    return ((x - B.minX) / SPAN_X) * this.canvas.width;
  }
  private pz(z: number): number {
    return ((z - B.minZ) / SPAN_Z) * this.canvas.height;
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
        let r: number;
        let g: number;
        let b: number;
        if (h < SEA_LEVEL - 0.05) {
          const d = Math.min(1, -h / 30);
          r = 28 - d * 14;
          g = 108 - d * 50;
          b = 188 - d * 60;
        } else {
          const id = getMacroRegionAt(B.minX + i * mppX, B.minZ + j * mppZ, this.seed);
          const c = id ? REGIONS[id].accent : 0x888888;
          const k = Math.min(1, h / 120) * 0.25 * 255;
          r = ((c >> 16) & 255) * shade + k;
          g = ((c >> 8) & 255) * shade + k;
          b = (c & 255) * shade + k;
        }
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

  private drawIcon(icon: SiteIcon, x: number, y: number): void {
    const c = this.ctx;
    const s = 7;
    c.beginPath();
    switch (icon) {
      case 'city':
        c.rect(x - s, y - s, s * 2, s * 2);
        break;
      case 'landmark':
        c.moveTo(x, y - s - 2);
        c.lineTo(x + s + 2, y);
        c.lineTo(x, y + s + 2);
        c.lineTo(x - s - 2, y);
        c.closePath();
        break;
      case 'dungeon':
        c.moveTo(x, y - s);
        c.lineTo(x + s, y + s);
        c.lineTo(x - s, y + s);
        c.closePath();
        break;
      case 'port':
        c.arc(x, y, s, 0, Math.PI * 2);
        break;
      default:
        c.moveTo(x - s, y + s);
        c.lineTo(x, y - s);
        c.lineTo(x + s, y + s);
        c.closePath();
        break;
    }
    c.fillStyle = icon === 'dungeon' ? '#2a1a3a' : '#fff6d0';
    c.fill();
    c.lineWidth = 2;
    c.strokeStyle = '#101020';
    c.stroke();
  }

  private draw(): void {
    const c = this.ctx;
    c.imageSmoothingEnabled = true;
    c.drawImage(this.bg, 0, 0, this.canvas.width, this.canvas.height);

    // region names
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.lineJoin = 'round';
    for (const r of REGION_LIST) {
      if (r.layer === 'underground') continue;
      const p = regionCenter(r.id);
      const x = this.px(p.x);
      const y = this.pz(p.z) + (r.id === '1' ? 56 : 0);
      c.font = `700 ${r.id === '17' ? 30 : 22}px "Segoe UI",system-ui,sans-serif`;
      c.lineWidth = 6;
      c.strokeStyle = 'rgba(8,12,26,0.85)';
      const label = `${r.id}. ${r.name}`;
      c.strokeText(label, x, y);
      c.fillStyle = this.hover === r.id ? '#ffe28a' : '#ffffff';
      c.fillText(label, x, y);
    }

    // roads
    c.lineCap = 'round';
    for (const r of WORLD_ROADS) {
      c.beginPath();
      r.points.forEach(([x, z], i) => (i ? c.lineTo(this.px(x), this.pz(z)) : c.moveTo(this.px(x), this.pz(z))));
      c.strokeStyle = 'rgba(40,28,16,0.55)';
      c.lineWidth = r.kind === 'main' ? 6 : 4;
      c.stroke();
      c.strokeStyle = r.kind === 'main' ? '#f2dfb0' : '#d8c296';
      c.lineWidth = r.kind === 'main' ? 3 : 2;
      c.setLineDash(r.kind === 'main' ? [] : [6, 5]);
      c.stroke();
      c.setLineDash([]);
    }

    // points of interest
    for (const s of WORLD_SITES) this.drawIcon(s.icon, this.px(s.x), this.pz(s.z));
    // capital names
    c.font = 'italic 600 15px "Segoe UI",system-ui,sans-serif';
    for (const s of WORLD_SITES) {
      if (!s.town || s.town.size === 'village') continue;
      const x = this.px(s.x);
      const y = this.pz(s.z) - 16;
      c.lineWidth = 4;
      c.strokeStyle = 'rgba(8,12,26,0.85)';
      c.strokeText(s.label, x, y);
      c.fillStyle = s.town.size === 'capital' ? '#ffe9a8' : '#f0f0f0';
      c.fillText(s.label, x, y);
    }

    // viewer
    const v = this.cb.getViewer();
    const vx = this.px(v.x);
    const vy = this.pz(v.z);
    c.save();
    c.translate(vx, vy);
    c.rotate(Math.PI - v.yaw);
    c.beginPath();
    c.moveTo(0, -16);
    c.lineTo(10, 12);
    c.lineTo(0, 6);
    c.lineTo(-10, 12);
    c.closePath();
    c.fillStyle = '#ff4a3a';
    c.fill();
    c.lineWidth = 3;
    c.strokeStyle = '#ffffff';
    c.stroke();
    c.restore();
  }

  private renderPanel(): void {
    const id = this.hover;
    if (!id) {
      this.panel.innerHTML =
        '<div style="font:800 17px system-ui;margin-bottom:6px">Lục địa Aurelia</div>' +
        '<div style="opacity:.85">Di chuột lên một vùng để xem thông tin. <b>Nhấp</b> để dịch chuyển tới vùng đó (tính năng thử nghiệm).</div>' +
        '<div style="margin-top:12px;opacity:.75;font-size:12px">◼ thành thị &nbsp;◆ điểm mốc &nbsp;▲ hầm ngầm / trại &nbsp;● cảng<br>Đường liền: đường chính, đứt: đường mòn<br>Viền sáng: biên giới vương quốc<br>Mũi tên đỏ: vị trí của bạn<br>M / Esc: đóng bản đồ</div>' +
        '<div style="margin-top:10px;font-size:12px">' +
        Object.entries(NATION_COLORS)
          .map(([id, col]) => `<div><span style="display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:6px;background:${hex(col)}"></span>${nationName(id)}</div>`)
          .join('') +
        '</div>';
      return;
    }
    const r = REGIONS[id];
    const nations = r.nations.map((n) => NATIONS[n]?.name).filter(Boolean).join(', ') || 'Không có quốc gia (bộ lạc / tụ điểm)';
    const pois = WORLD_SITES.filter((s) => s.region === id || (id === '2' && s.region === '3') || (id === '7' && s.region === '16'));
    const [t0, t1] = r.monsterTier;
    this.panel.innerHTML =
      `<div style="font:800 17px system-ui;color:${hex(r.accent)};filter:brightness(1.6)">[${id}] ${r.name}</div>` +
      `<div style="opacity:.85;margin:4px 0 10px">${r.blurb}</div>` +
      `<div><b>Chủng tộc:</b> ${r.races.join(', ')}</div>` +
      `<div><b>Nguyên tố:</b> ${r.elements.map((e) => ELEMENT_LABEL[e]).join(', ')}</div>` +
      `<div><b>Mật độ ma lực:</b> ${MANA_LABEL[r.mana]}</div>` +
      `<div><b>Quái vật:</b> cấp ${t0}–${t1}</div>` +
      `<div><b>Quốc gia:</b> ${nations}</div>` +
      (pois.length ? `<div style="margin-top:8px"><b>Điểm đến:</b><br>${pois.map((p) => '• ' + p.label).join('<br>')}</div>` : '') +
      '<div style="margin-top:10px;opacity:.7;font-size:12px">Nhấp để dịch chuyển</div>';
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
  private readonly el = document.createElement('div');
  private hideAt = 0;
  private current: RegionId | null | undefined = undefined;
  private customId: string | null = null;

  constructor(parent: HTMLElement) {
    this.el.style.cssText =
      'position:fixed;top:14%;left:50%;transform:translateX(-50%);z-index:30;text-align:center;pointer-events:none;opacity:0;transition:opacity 0.8s;font-family:"Segoe UI",system-ui,sans-serif;color:#fff;text-shadow:0 2px 10px #000,0 0 3px #000;';
    parent.appendChild(this.el);
  }

  private nation: string | undefined = undefined;

  /** Shows the banner when the region, owning nation, or custom landmark (e.g. Nghịch Thiên thành) changes. */
  update(region: RegionId | null, nowSec: number, nation = '', customPlace: CustomBannerPlace | null = null): void {
    const nextCustom = customPlace?.id ?? null;
    if (nextCustom !== null) {
      if (this.customId !== nextCustom) {
        this.customId = nextCustom;
        this.current = undefined;
        this.nation = undefined;
        const ownerHtml = customPlace!.owner
          ? `<div style="font:600 14px system-ui;margin-top:4px;color:#e8d7a6">${customPlace!.owner}</div>`
          : '';
        this.el.innerHTML = `<div style="font:800 34px system-ui;letter-spacing:1px">${customPlace!.title}</div><div style="font:600 15px system-ui;opacity:.92;margin-top:2px">${customPlace!.subtitle}</div>${ownerHtml}`;
        this.el.style.opacity = '1';
        this.hideAt = nowSec + 4.5;
      }
      if (nowSec > this.hideAt) this.el.style.opacity = '0';
      return;
    }
    if (this.customId !== null) {
      this.customId = null;
      this.current = undefined;
    }
    if (region !== this.current || nation !== this.nation) {
      this.current = region;
      this.nation = nation;
      const r = region ? REGIONS[region] : null;
      const owner = nation
        ? `<div style="font:700 16px system-ui;margin-top:4px;color:${hex(NATION_COLORS[nation] ?? 0xffffff)};filter:brightness(1.5)">Lãnh thổ ${nationName(nation)}</div>`
        : r
          ? '<div style="font:600 14px system-ui;margin-top:4px;opacity:.8">Vùng tự do (bộ lạc, không thuộc quốc gia)</div>'
          : '';
      this.el.innerHTML = r
        ? `<div style="font:800 34px system-ui;letter-spacing:1px">${r.name}</div><div style="font:600 15px system-ui;opacity:.9;margin-top:2px">${r.races.join(' · ')} — Ma lực: ${MANA_LABEL[r.mana]}</div>${owner}`
        : '<div style="font:800 30px system-ui">Biển cả</div>';
      this.el.style.opacity = '1';
      this.hideAt = nowSec + 4.5;
    }
    if (nowSec > this.hideAt) this.el.style.opacity = '0';
  }
}
