/**
 * Houses of Hub City, the towns and the villages: stone footing, plastered walls between timbers, roofs laid in courses,
 * framed windows, porches and the clutter of a yard.
 *
 * Walls and roofs are one mesh per material for the whole town. Timbers and small things go into sectors
 * that disappear with distance (`setDetail`).
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SCALE_RULES } from '@shared/constants';
import { SeededRNG } from '@shared/rng';
import type { BuildingParams } from '@shared/types';
import type { TextureSet } from '../textures/PainterlyTextures';

type Slot = 'plaster' | 'roof' | 'stone' | 'glass' | 'timber' | 'trim' | 'awningGold' | 'awningRed' | 'shadow';
/** Metres covered by one repeat of the texture coordinates (canvas textures repeat 2 or 3 times inside it). */
const METRES: Record<Slot, number> = { plaster: 6, roof: 6.6, stone: 4.4, glass: 1, timber: 2.8, trim: 1, awningGold: 2.4, awningRed: 2.4, shadow: 1 };
const FAR_SLOTS: ReadonlySet<Slot> = new Set<Slot>(['plaster', 'roof', 'stone', 'glass', 'awningGold', 'awningRed', 'shadow']);

interface Timbering { wood: number; frame: boolean; braces: boolean; stoneFoot: number; quoins: boolean }
const TIMBER: Record<BuildingParams['style'], Timbering> = {
  capital: { wood: 0x6a4a34, frame: true, braces: false, stoneFoot: 1, quoins: true },
  rustic: { wood: 0x5c3f2a, frame: true, braces: true, stoneFoot: 0.9, quoins: false },
  dwarf: { wood: 0x4e3a2c, frame: false, braces: false, stoneFoot: 1.5, quoins: true },
  elf: { wood: 0xb89a6c, frame: true, braces: false, stoneFoot: 0.6, quoins: false },
  orc: { wood: 0x3e2a1c, frame: true, braces: true, stoneFoot: 0.7, quoins: false },
  goblin: { wood: 0x5a4a30, frame: true, braces: true, stoneFoot: 0.5, quoins: false },
};

const noise = (x: number, y: number, z: number): number => {
  const v = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453;
  return v - Math.floor(v);
};

interface PartOpts { rx?: number; ry?: number; rz?: number; /** darken towards the ground and under the eaves, up to this height */ wall?: number; sag?: (x: number) => number }

class HouseWriter {
  readonly parts: Record<Slot, THREE.BufferGeometry[]> = { plaster: [], roof: [], stone: [], glass: [], timber: [], trim: [], awningGold: [], awningRed: [], shadow: [] };
  private readonly place = new THREE.Matrix4();
  private readonly color = new THREE.Color();

  /** Mouths of the chimneys in world coordinates, for the smoke. */
  readonly chimneys: THREE.Vector3[] = [];

  smokeAt(x: number, y: number, z: number): void {
    this.chimneys.push(new THREE.Vector3(x, y, z).applyMatrix4(this.place));
  }

  begin(b: BuildingParams): void {
    this.place.makeRotationY(b.rotationY).setPosition(b.x, b.y, b.z);
  }

  /** Texture coordinates in metres, colours per corner, then into the town. */
  put(slot: Slot, source: THREE.BufferGeometry, x: number, y: number, z: number, color: number, o: PartOpts = {}): void {
    const g = source.index ? source.toNonIndexed() : source;
    const p = g.attributes.position;
    const n = g.attributes.normal;
    const uv = new Float32Array(p.count * 2);
    const col = new Float32Array(p.count * 3);
    const k = 1 / METRES[slot];
    g.computeBoundingBox();
    const size = g.boundingBox!.getSize(new THREE.Vector3());
    // planks run along the longest side of a beam
    const along = slot === 'timber' && Math.max(size.x, size.z) > size.y ? (size.x > size.z ? 0 : 2) : 1;
    for (let i = 0; i < p.count; i++) {
      const at = [p.getX(i), p.getY(i), p.getZ(i)];
      const [ax, ay, az] = [Math.abs(n.getX(i)), Math.abs(n.getY(i)), Math.abs(n.getZ(i))];
      let [u, v] = ax > ay && ax > az ? [at[2], at[1]] : ay > az ? [at[0], at[2] / Math.max(0.3, ay)] : [at[0], at[1] / Math.max(0.3, az)];
      if (slot === 'timber') [u, v] = [at[(along + 1) % 3] + at[(along + 2) % 3], at[along]];
      uv[i * 2] = (u + x * 0.37) * k;
      uv[i * 2 + 1] = (v + y * 0.21) * k;
    }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    if (o.rx) g.rotateX(o.rx);
    if (o.rz) g.rotateZ(o.rz);
    if (o.ry) g.rotateY(o.ry);
    g.translate(x, y, z);
    this.color.setHex(color);
    for (let i = 0; i < p.count; i++) {
      const [px, py, pz] = [p.getX(i), p.getY(i), p.getZ(i)];
      if (o.sag) p.setY(i, py - o.sag(px));
      let shade = 1;
      let damp = 0;
      if (o.wall) {
        const foot = THREE.MathUtils.clamp(py / 1.9, 0, 1);
        const eave = THREE.MathUtils.clamp((o.wall - py) / 1.1, 0, 1);
        const stain = noise(Math.round(px * 7), Math.round(py * 5), Math.round(pz * 7));
        shade = (0.6 + 0.4 * foot) * (0.72 + 0.28 * eave) * (0.9 + 0.14 * stain);
        damp = (1 - foot) * 0.1;
      }
      col[i * 3] = Math.min(1, this.color.r * shade);
      col[i * 3 + 1] = Math.min(1, this.color.g * shade * (1 - damp * 0.4));
      col[i * 3 + 2] = Math.min(1, this.color.b * shade * (1 - damp));
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.applyMatrix4(this.place);
    this.parts[slot].push(g);
  }

  box(slot: Slot, w: number, h: number, d: number, x: number, y: number, z: number, color: number, o: PartOpts = {}): void {
    this.put(slot, new THREE.BoxGeometry(w, h, d, o.wall ? Math.ceil(w / 1.6) : 1, o.wall ? Math.ceil(h / 1.1) : 1, o.wall ? Math.ceil(d / 1.6) : 1), x, y, z, color, o);
  }
}

/** One step of a roof outline: half width, half depth and height above the wall. */
type Ring = readonly [hx: number, hz: number, y: number];

/** Roof laid in courses: every course overhangs the one below it by a lip, so that the tiles read from afar. */
function courses(w: HouseWriter, rings: readonly Ring[], y0: number, color: number, r: SeededRNG, gable: boolean, sag: (x: number) => number): void {
  const LIP = 0.075;
  const NX = 4;
  for (let c = 0; c + 1 < rings.length; c++) {
    const [ax, az, ay] = rings[c];
    const [bx, bz, by] = rings[c + 1];
    const pos: number[] = [];
    const quad = (a: number[], b: number[], cc: number[], d: number[]): void => { pos.push(...a, ...b, ...cc, ...a, ...cc, ...d); };
    const side = (at: (t: number, up: boolean, low: boolean) => number[], n: number): void => {
      for (let i = 0; i < n; i++) {
        const [t0, t1] = [i / n, (i + 1) / n];
        quad(at(t0, false, false), at(t1, false, false), at(t1, true, false), at(t0, true, false));
        quad(at(t0, false, true), at(t1, false, true), at(t1, false, false), at(t0, false, false));
      }
    };
    const y = (up: boolean, low: boolean): number => (up ? by : ay + (low ? -0.02 : LIP));
    side((t, up, low) => [(up ? bx : ax) * (2 * t - 1), y(up, low), up ? bz : az], NX);
    side((t, up, low) => [(up ? bx : ax) * (1 - 2 * t), y(up, low), -(up ? bz : az)], NX);
    if (!gable) {
      side((t, up, low) => [up ? bx : ax, y(up, low), (up ? bz : az) * (1 - 2 * t)], 2);
      side((t, up, low) => [-(up ? bx : ax), y(up, low), (up ? bz : az) * (2 * t - 1)], 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    const tone = new THREE.Color(color).offsetHSL(r.range(-0.012, 0.012), r.range(-0.05, 0.05), r.range(-0.035, 0.035)).getHex();
    w.put('roof', g, 0, y0, 0, tone, { sag });
  }
}

function buildHouse(w: HouseWriter, b: BuildingParams): void {
  const r = new SeededRNG(b.seed);
  const style = TIMBER[b.style] ?? TIMBER.rustic;
  const F = SCALE_RULES.floorHeight;
  const H = b.floors * F;
  const [hw, hd] = [b.width / 2, b.depth / 2];
  const wallTone = new THREE.Color(b.wallColor).offsetHSL(r.range(-0.02, 0.02), r.range(-0.07, 0.07), r.range(-0.05, 0.04)).getHex();
  const wood = new THREE.Color(style.wood).offsetHSL(0, r.range(-0.05, 0.05), r.range(-0.03, 0.04)).getHex();
  const stone = b.style === 'dwarf' ? 0x9c968c : 0xb3a998;
  const pale = b.style === 'orc' || b.style === 'goblin' ? wood : 0xd8ccb4;

  // footing of stone, a plinth course on it, walls above
  w.box('stone', b.width + 0.3, style.stoneFoot + 1, b.depth + 0.3, 0, style.stoneFoot / 2 - 0.5, 0, stone, { wall: H });
  w.box('stone', b.width + 0.4, 0.12, b.depth + 0.4, 0, style.stoneFoot, 0, pale);
  w.box('plaster', b.width, H, b.depth, 0, H / 2, 0, wallTone, { wall: H });

  if (style.quoins) {
    for (const x of [-hw, hw]) for (const z of [-hd, hd]) for (let i = 0, y = style.stoneFoot + 0.25; y < H - 0.3; i++, y += 0.46) {
      w.box('trim', i % 2 ? 0.62 : 0.4, 0.4, i % 2 ? 0.4 : 0.62, x - Math.sign(x) * 0.12, y, z - Math.sign(z) * 0.12, i % 3 ? pale : stone);
    }
  }

  // where windows go, shared by the front and the back
  const count = Math.max(2, Math.floor(b.width / 3.1));
  const xs = Array.from({ length: count }, (_, i) => -b.width * 0.36 + (i / Math.max(1, count - 1)) * b.width * 0.72);

  if (style.frame) {
    const T = 0.2;
    for (const x of [-hw, hw]) for (const z of [-hd, hd]) w.box('timber', T * 1.5, H, T * 1.5, x, H / 2, z, wood);
    for (let f = 0; f <= b.floors; f++) {
      const y = f === 0 ? style.stoneFoot + 0.16 : f * F - (f === b.floors ? 0.16 : 0);
      for (const s of [-1, 1]) {
        w.box('timber', b.width, T * 1.25, 0.14, 0, y, s * (hd + 0.02), wood);
        w.box('timber', 0.14, T * 1.25, b.depth, s * (hw + 0.02), y, 0, wood);
      }
    }
    for (let f = 0; f < b.floors; f++) {
      const lo = f === 0 ? style.stoneFoot + 0.2 : f * F;
      const span = (f + 1) * F - lo;
      for (const s of [-1, 1]) {
        for (let i = 0; i + 1 < count; i++) {
          const x = (xs[i] + xs[i + 1]) / 2;
          if (f === 0 && s === 1 && Math.abs(x) < 1.2) continue;
          w.box('timber', T, span, 0.12, x, lo + span / 2, s * (hd + 0.02), wood);
        }
        for (const z of [-hd / 3, hd / 3]) w.box('timber', 0.12, span, T, s * (hw + 0.02), lo + span / 2, z, wood);
        if (style.braces) for (const q of [-1, 1]) {
          const run = b.depth / 3;
          w.box('timber', 0.1, Math.hypot(run, span) - 0.1, T * 0.85, s * (hw + 0.02), lo + span / 2, q * (hd - run / 2), wood, { rx: q * Math.atan2(run, span) * (f % 2 ? 1 : -1) });
        }
      }
    }
  }

  // windows: glass set in a frame, sill, lintel, a cross of bars; some rooms are dark
  const W = SCALE_RULES.windowWidth;
  const h = SCALE_RULES.windowHeight;
  const window = (x: number, y: number, z: number, ry: number, o: { shutters?: boolean; box?: boolean } = {}): void => {
    const [c, s] = [Math.cos(ry), Math.sin(ry)];
    const at = (slot: Slot, bw: number, bh: number, bd: number, lx: number, ly: number, lz: number, color: number, turn = 0): void => w.box(slot, bw, bh, bd, x + lx * c + lz * s, y + ly, z - lx * s + lz * c, color, { ry: ry + turn });
    if (r.chance(0.74)) at('glass', W, h, 0.06, 0, 0, 0.02, 0xffffff);
    else at('trim', W, h, 0.06, 0, 0, 0.02, 0x27303c);
    for (const q of [-1, 1]) at('trim', 0.11, h + 0.16, 0.16, q * (W / 2 + 0.03), 0, 0.06, wood);
    at('trim', W + 0.34, 0.16, 0.2, 0, h / 2 + 0.08, 0.07, wood);
    at('trim', W + 0.42, 0.12, 0.3, 0, -h / 2 - 0.06, 0.1, pale);
    at('trim', 0.05, h, 0.06, 0, 0, 0.06, wood);
    at('trim', W, 0.05, 0.06, 0, h * 0.14, 0.06, wood);
    if (o.shutters) for (const q of [-1, 1]) {
      at('trim', 0.44, h, 0.06, q * (W / 2 + 0.3), 0, 0.13, b.shutterColor, -q * 0.3);
      for (const k of [-0.32, 0.32]) at('trim', 0.4, 0.07, 0.05, q * (W / 2 + 0.31), h * k, 0.18, wood, -q * 0.3);
    }
    if (o.box) {
      at('trim', W + 0.1, 0.2, 0.26, 0, -h / 2 - 0.2, 0.24, wood);
      for (let i = 0; i < 5; i++) at('trim', 0.2, 0.18, 0.2, -W / 2 + 0.1 + i * 0.2, -h / 2 - 0.05 + (i % 2) * 0.05, 0.25, i % 2 ? r.pick([0xc8485a, 0xe8b048, 0xd87ab0]) : 0x4f7a3a, i * 0.7);
    }
  };
  for (let f = 0; f < b.floors; f++) {
    const y = f * F + F * 0.56;
    for (const x of xs) for (const s of [1, -1]) {
      if (f === 0 && s === 1 && Math.abs(x) < 1.1) continue;
      window(x, y, s * hd, s === 1 ? 0 : Math.PI, { shutters: b.shutters, box: s === 1 && f > 0 && r.chance(0.35) });
    }
    if (b.depth >= 7) for (const s of [-1, 1]) if (r.chance(f ? 0.85 : 0.5)) window(s * hw, y, 0, s * Math.PI / 2);
  }

  // door: planks and iron, a frame, two steps, a small roof on brackets, a lantern
  const dW = b.style === 'dwarf' ? 1.25 : SCALE_RULES.doorWidth;
  const dH = b.style === 'dwarf' ? 1.9 : SCALE_RULES.doorHeight;
  const dy = 0.2;
  w.box('timber', dW, dH, 0.12, 0, dy + dH / 2, hd + 0.18, 0x7a5030);
  for (const k of [0.22, 0.78]) w.box('trim', dW * 0.86, 0.07, 0.04, 0, dy + dH * k, hd + 0.25, 0x2c2a2c);
  w.box('trim', 0.07, 0.16, 0.08, dW * 0.34, dy + dH * 0.48, hd + 0.27, 0xb89040);
  const post = b.archDoor ? 'stone' : 'timber';
  for (const q of [-1, 1]) w.box(post, 0.24, dH + 0.12, 0.34, q * (dW / 2 + 0.12), dy + dH / 2, hd + 0.16, b.archDoor ? pale : wood);
  w.box(post, dW + 0.7, 0.26, 0.38, 0, dy + dH + 0.12, hd + 0.17, b.archDoor ? pale : wood);
  w.box('stone', dW + 0.9, 0.2, 0.9, 0, 0.1, hd + 0.5, stone);
  w.box('stone', dW + 1.3, 0.4, 1.3, 0, -0.18, hd + 0.62, stone);
  if (!b.arcade && !b.awning && !b.balcony) {
    for (const q of [-1, 1]) w.box('timber', 0.1, 0.95, 0.1, q * (dW / 2 + 0.34), dy + dH + 0.02, hd + 0.42, wood, { rx: 0.75 });
    for (const [k, z] of [[0, 1.0], [1, 0.62], [2, 0.24]] as const) w.box('roof', dW + 1.3, 0.09, 0.5, 0, dy + dH + 0.46 + k * 0.2, hd + z, b.roofColor, { rx: 0.45 });
  }
  w.box('trim', 0.05, 0.05, 0.36, dW / 2 + 0.55, dy + dH - 0.12, hd + 0.18, 0x2c2a2c);
  w.box('glass', 0.17, 0.24, 0.17, dW / 2 + 0.55, dy + dH - 0.32, hd + 0.33, 0xffffff);
  w.box('trim', 0.25, 0.06, 0.25, dW / 2 + 0.55, dy + dH - 0.17, hd + 0.33, 0x2c2a2c);

  if (b.arcade) {
    const n = Math.max(2, Math.floor(b.width / 3.2));
    for (let i = 0; i <= n; i++) {
      const x = -b.width * 0.44 + (i / n) * b.width * 0.88;
      w.box('stone', 0.42, F, 0.42, x, F / 2, hd + 1, pale);
      w.box('stone', 0.62, 0.22, 0.62, x, F - 0.35, hd + 1, pale);
      w.box('stone', 0.62, 0.4, 0.62, x, 0.2, hd + 1, stone);
    }
    w.box('stone', b.width + 0.2, 0.42, 1.5, 0, F - 0.05, hd + 0.62, pale);
  }

  if (b.balcony && b.floors >= 2) {
    const y = F + 0.05;
    w.box('timber', 3.4, 0.14, 1.3, 0, y, hd + 0.65, wood);
    w.box('timber', 3.4, 0.1, 0.1, 0, y + 0.95, hd + 1.24, wood);
    for (const q of [-1, 1]) {
      w.box('timber', 0.1, 0.1, 1.2, q * 1.65, y + 0.95, hd + 0.64, wood);
      w.box('timber', 0.13, 1.25, 0.13, q * 1.3, y - 0.5, hd + 0.5, wood, { rx: 0.75 });
      for (let i = 0; i < 3; i++) w.box('trim', 0.07, 0.9, 0.07, q * 1.65, y + 0.48, hd + 0.35 + i * 0.42, wood);
    }
    for (let i = 0; i <= 9; i++) w.box('trim', 0.07, 0.9, 0.07, -1.6 + i * 0.355, y + 0.48, hd + 1.24, wood);
  }

  if (b.awning) {
    const aw = b.width * 0.58;
    w.box((b.awningColor ?? 0xe89c31) === 0xe89c31 ? 'awningGold' : 'awningRed', aw, 0.06, 1.75, 0, 2.72, hd + 0.85, 0xffffff, { rx: 0.36 });
    for (const q of [-1, 1]) w.box('timber', 0.1, 2.4, 0.1, q * (aw / 2 - 0.1), 1.2, hd + 1.6, wood);
  }
  if (b.signboard) {
    const x = b.width * 0.35;
    w.box('timber', 0.1, 0.1, 1.2, x, 3.05, hd + 0.6, wood);
    w.box('timber', 0.07, 0.62, 0.86, x, 2.62, hd + 0.8, 0xb48a54);
    w.box('trim', 0.09, 0.3, 0.3, x, 2.62, hd + 0.8, NATION_MARK[b.seed % 3], { rx: Math.PI / 4 });
  }

  // roof
  const EX = 0.5;
  const EZ = 0.6;
  const rw = hw + EX;
  const rd = hd + EZ;
  const pitch = Math.min(b.width, b.depth) * (b.roofType === 'shed' ? 0.3 : 0.42);
  const sagBy = b.style === 'capital' || b.style === 'elf' ? 0.04 : 0.16;
  const sag = (x: number): number => sagBy * Math.max(0, Math.cos((x / rw) * (Math.PI / 2)));
  const gable = b.roofType === 'gable' || b.roofType === 'shed' || (b.roofType === 'conical' && b.style !== 'elf');
  const drop = (EZ / hd) * pitch * 0.85;
  const n = Math.max(5, Math.round(Math.hypot(rd, pitch) / 0.62));
  const step = (i: number): number => i / n;
  let top = pitch;
  const rings: Ring[] = [];
  if (gable) {
    for (let i = 0; i <= n; i++) rings.push([rw, rd * (1 - step(i)), -drop + (pitch + drop) * step(i)]);
  } else if (b.roofType === 'mansard') {
    top = pitch * 1.15;
    for (let i = 0; i <= n; i++) {
      const t = step(i);
      const k = t < 0.62 ? (t / 0.62) * 0.3 : 0.3 + ((t - 0.62) / 0.38) * 0.7;
      const y = t < 0.62 ? (t / 0.62) * 0.74 : 0.74 + ((t - 0.62) / 0.38) * 0.26;
      rings.push([rw - rd * k * 0.96, rd * (1 - k * 0.96), -0.1 + (top + 0.1) * y]);
    }
  } else if (b.roofType === 'conical') {
    top = pitch * 1.9;
    for (let i = 0; i <= n + 3; i++) {
      const t = i / (n + 3);
      const k = (1 - t) ** 1.45;
      rings.push([rw * k + 0.05, rd * k + 0.05, -0.25 + (top + 0.25) * t]);
    }
  } else {
    // hipped: the ridge follows the longer side
    const inset = Math.min(rw, rd);
    for (let i = 0; i <= n; i++) rings.push([rw - inset * step(i), rd - inset * step(i), -drop + (pitch + drop) * step(i)]);
  }
  courses(w, rings, H, b.roofColor, r, gable, sag);

  // what casts the shadow: the plain volume of the house, just inside its walls and tiles
  w.box('shadow', b.width - 0.12, H + 0.5, b.depth - 0.12, 0, H / 2 - 0.25, 0, 0);
  const key = b.roofType === 'gable' || b.roofType === 'shed' || b.roofType === 'hip' ? [0, rings.length - 1] : [0, Math.round((rings.length - 1) * 0.35), Math.round((rings.length - 1) * 0.62), rings.length - 1];
  for (let i = 0; i + 1 < key.length; i++) {
    const [lo, hi] = [rings[key[i]], rings[key[i + 1]]];
    const g = new THREE.BoxGeometry(2, 1, 2);
    const p = g.attributes.position;
    for (let j = 0; j < p.count; j++) {
      const q = p.getY(j) > 0 ? hi : lo;
      p.setXYZ(j, p.getX(j) * Math.max(0.02, q[0] - 0.04), q[2] - 0.06 - (q === hi ? sagBy : 0), p.getZ(j) * Math.max(0.02, q[1] - 0.04));
    }
    w.put('shadow', g, 0, H, 0, 0);
  }

  // the underside of the eaves
  if (!gable) w.box('timber', rw * 2 - 0.1, 0.05, rd * 2 - 0.1, 0, H + rings[0][2] + 0.03, 0, wood);

  // ridge tiles
  const last = rings[rings.length - 1];
  const alongX = last[0] >= last[1];
  const ridge = Math.max(last[0], last[1]);
  if (b.roofType === 'mansard') w.box('roof', last[0] * 2, 0.1, last[1] * 2 + 0.05, 0, H + top, 0, b.roofColor);
  else if (ridge > 0.4) w.put('roof', new THREE.CylinderGeometry(0.17, 0.17, ridge * 2, 6, 4).rotateZ(alongX ? Math.PI / 2 : 0).rotateX(alongX ? 0 : Math.PI / 2), 0, H + top + 0.02, 0, new THREE.Color(b.roofColor).multiplyScalar(0.8).getHex(), { sag });
  else w.put('trim', new THREE.ConeGeometry(0.14, 1.1, 6), 0, H + top + 0.45, 0, 0xc8a050);

  // eaves: boards under the overhang and the ends of the rafters
  const low = H + rings[0][2];
  for (const s of [-1, 1]) {
    w.box('timber', rw * 2, 0.17, 0.07, 0, low - 0.06, s * (rd - 0.05), wood);
    if (!gable) w.box('timber', 0.07, 0.17, rd * 2, s * (rw - 0.05), low - 0.06, 0, wood);
    const rafters = Math.floor(b.width / 0.95);
    for (let i = 0; i <= rafters; i++) w.box('trim', 0.1, 0.13, EZ, -hw + (i / rafters) * b.width, low - 0.09, s * (hd + EZ / 2 - 0.05), wood);
  }
  if (gable) {
    // plastered gables up to the roof, barge boards along the slopes, a vent or a window under the ridge
    const slope = Math.atan2(pitch + drop, rd);
    const run = Math.hypot(pitch + drop, rd);
    const tri = new THREE.Shape([new THREE.Vector2(-hd, 0), new THREE.Vector2(hd, 0), new THREE.Vector2(0, pitch - 0.05)]);
    for (const s of [-1, 1]) w.put('plaster', new THREE.ExtrudeGeometry(tri, { depth: 0.2, bevelEnabled: false }).translate(0, 0, -0.1).rotateY(Math.PI / 2), s * (hw - 0.11), H, 0, wallTone);
    // the underside of the overhang
    for (const s of [-1, 1]) {
      w.put('timber', new THREE.BoxGeometry(rw * 2, 0.05, run, 4), 0, H + (pitch - drop) / 2 - 0.1, s * rd / 2, wood, { rx: s * slope, sag });
      for (const q of [-1, 1]) w.box('timber', 0.09, 0.26, run + 0.12, q * (rw + 0.02), H + (pitch - drop) / 2 - 0.02, s * rd / 2, pale === wood ? wood : pale, { rx: s * slope });
      if (pitch > 2) {
        w.put('trim', new THREE.CylinderGeometry(0.42, 0.42, 0.14, 12).rotateZ(Math.PI / 2), s * (hw + 0.02), H + pitch * 0.34, 0, wood);
        w.put(r.chance(0.5) ? 'glass' : 'trim', new THREE.CylinderGeometry(0.31, 0.31, 0.16, 12).rotateZ(Math.PI / 2), s * (hw + 0.04), H + pitch * 0.34, 0, 0x27303c);
      }
      if (style.frame) w.box('timber', 0.1, pitch * 0.5, 0.18, s * (hw + 0.01), H + pitch * 0.72, 0, wood);
    }
    // horns over the gables of the war camps
    if (b.style === 'orc') for (const q of [-1, 1]) for (const s of [-1, 1]) w.box('timber', 0.13, 1.5, 0.16, q * (rw + 0.02), H + pitch + 0.35, s * 0.42, 0xd8c8a8, { rx: s * 0.6 });
  }

  if (b.dormers && b.roofType !== 'conical') {
    const two = b.width > 9;
    for (const x of two ? [-b.width * 0.24, b.width * 0.24] : [0]) {
      const z = hd * 0.5;
      const y = H + pitch * 0.36;
      w.box('plaster', 1.4, 1.5, 1.9, x, y, z, wallTone);
      window(x, y + 0.05, z + 0.95, 0);
      for (const s of [-1, 1]) w.box('roof', 1.15, 0.09, 2.5, x + s * 0.46, y + 1.05, z + 0.02, b.roofColor, { rz: -s * 0.72 });
    }
  }

  if (b.chimney) {
    const x = b.width * 0.3;
    const z = -b.depth * 0.18;
    const ch = top + 1.3;
    w.box('stone', 0.95, ch, 0.95, x, H + ch / 2 - 0.2, z, 0x9e9389);
    w.box('stone', 1.18, 0.16, 1.18, x, H + ch - 0.3, z, 0x8a8078);
    w.box('stone', 1.1, 0.12, 1.1, x, H + ch - 0.2 + 0.06, z, 0x766c66);
    for (const q of [-1, 1]) w.put('trim', new THREE.CylinderGeometry(0.15, 0.19, 0.45, 8), x + q * 0.24, H + ch + 0.05, z, 0xb0583a);
    w.smokeAt(x, H + ch + 0.4, z);
  }

  // the yard: barrels, crates, firewood and a bench against the walls
  const barrel = (x: number, z: number): void => {
    const s = r.range(0.85, 1.05);
    w.put('timber', new THREE.CylinderGeometry(0.3 * s, 0.3 * s, 0.9 * s, 10), x, 0.45 * s, z, 0x8a6238);
    w.put('trim', new THREE.CylinderGeometry(0.335 * s, 0.335 * s, 0.4 * s, 10, 1, true), x, 0.45 * s, z, 0x4a4440);
  };
  const side = r.chance(0.5) ? 1 : -1;
  if (r.chance(0.6)) { barrel(side * (hw - 0.7), hd + 0.55); if (r.chance(0.5)) barrel(side * (hw - 1.4), hd + 0.5); }
  if (r.chance(0.45)) {
    w.box('timber', 0.75, 0.7, 0.7, -side * (hw - 0.8), 0.35, hd + 0.6, 0x94703f, { ry: 0.2 });
    if (r.chance(0.5)) w.box('timber', 0.55, 0.5, 0.5, -side * (hw - 0.85), 0.95, hd + 0.55, 0x7e5c34, { ry: -0.3 });
  }
  if (r.chance(0.55)) {
    const len = Math.min(3, b.depth * 0.4);
    for (let row = 0; row < 4; row++) for (let i = 0; i < 5; i++) {
      w.put('trim', new THREE.CylinderGeometry(0.13, 0.13, 0.6, 6).rotateZ(Math.PI / 2), side * (hw + 0.45), 0.15 + row * 0.24, -hd * 0.5 - len / 2 + (i + (row % 2) * 0.5) * (len / 5), i % 2 ? 0x8a6844 : 0x9c7a50);
    }
  }
}

const NATION_MARK = [0xc8a040, 0x9a3a34, 0x3a5a8a];

export class TownHouses {
  readonly group = new THREE.Group();
  /** Mouths of all chimneys. */
  readonly chimneys: THREE.Vector3[] = [];
  readonly windowMaterial = new THREE.MeshStandardMaterial({ color: 0xffe49e, emissive: 0xffb84d, emissiveIntensity: 0.12, roughness: 0.35 });
  private readonly sectors: Array<{ group: THREE.Group; x: number; z: number; r: number }> = [];

  constructor(buildings: readonly BuildingParams[], textures: TextureSet) {
    const lit = (o: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ vertexColors: true, ...o });
    const mats: Record<Slot, THREE.Material> = {
      plaster: lit({ map: textures.plaster, bumpMap: textures.plasterBump, bumpScale: 0.5, roughness: 0.9 }),
      roof: lit({ map: textures.roofTiles, bumpMap: textures.roofBump, bumpScale: 1.1, roughness: 0.76 }),
      stone: lit({ map: textures.stoneWall, bumpMap: textures.stoneBump, bumpScale: 1, roughness: 0.88 }),
      timber: lit({ map: textures.wood, bumpMap: textures.woodBump, bumpScale: 0.6, roughness: 0.85 }),
      trim: lit({ roughness: 0.78 }),
      glass: this.windowMaterial,
      awningGold: lit({ map: textures.awningGold, roughness: 0.8, side: THREE.DoubleSide }),
      awningRed: lit({ map: textures.awningRed, roughness: 0.8, side: THREE.DoubleSide }),
      shadow: new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }),
    };
    const flush = (w: HouseWriter, slots: Iterable<Slot>, into: THREE.Object3D): void => {
      for (const slot of slots) {
        if (!w.parts[slot].length) continue;
        const mesh = new THREE.Mesh(mergeGeometries(w.parts[slot], false), mats[slot]);
        for (const g of w.parts[slot]) g.dispose();
        w.parts[slot].length = 0;
        mesh.name = `houses_${slot}`;
        mesh.castShadow = slot === 'shadow';
        mesh.receiveShadow = slot !== 'shadow';
        into.add(mesh);
      }
    };

    const w = new HouseWriter();
    // houses that stand together share a sector
    const cells = new Map<string, BuildingParams[]>();
    for (const b of buildings) {
      const key = `${Math.floor(b.x / 48)}_${Math.floor(b.z / 48)}`;
      (cells.get(key) ?? cells.set(key, []).get(key)!).push(b);
    }
    for (const list of cells.values()) {
      for (const b of list) { w.begin(b); buildHouse(w, b); }
      const x = list.reduce((s, b) => s + b.x, 0) / list.length;
      const z = list.reduce((s, b) => s + b.z, 0) / list.length;
      const group = new THREE.Group();
      flush(w, ['timber', 'trim'], group);
      this.group.add(group);
      this.sectors.push({ group, x, z, r: Math.max(...list.map((b) => Math.hypot(b.x - x, b.z - z))) + 8 });
    }
    flush(w, FAR_SLOTS, this.group);
    this.chimneys.push(...w.chimneys);
  }

  /** Timbers and small things are drawn up to `reach` metres away. */
  setDetail(camera: THREE.Vector3, reach: number): void {
    for (const s of this.sectors) s.group.visible = Math.hypot(camera.x - s.x, camera.z - s.z) - s.r < reach;
  }
}
