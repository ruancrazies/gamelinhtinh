/**
 * Signature structures of every region: cities, temples, caves, wonders and the stone bridges. What stands where comes
 * from the shared plans (`@shared/structurePlans`, also used for collision); how it looks from `structures/`.
 * Each site is a few merged meshes in three layers: core (seen from afar), detail (near) and inside (cave rooms).
 */
import * as THREE from 'three';
import { STRUCTURE_SITES, caveAt, compiledStructure, type StructureSite } from '@shared/structurePlans';
import { getTerrainHeight, getWalkableSurfaceHeight } from '@shared/terrainMath';
import { WORLD_BRIDGES, bridgeDeckHeight, type WorldBridge } from '@shared/worldSites';
import { terrainData } from '@shared/worldTerrainData';
import type { TextureSet } from '../textures/PainterlyTextures';
import { CaveMoods, emptyMood, type Mood } from './structures/caveMoods';
import { buildStructure, createStructureMaterials, type StructureMaterials } from './structures';
import { HALF, Writer } from './structures/kit';

/** Beyond this distance (m) from the edge of a site its small parts are hidden. */
const DETAIL_DIST = 420;
/** Building time per frame while playing. */
const BUILD_BUDGET_MS = 4;
const INSIDE_DIST = 60;

interface Entry {
  x: number;
  z: number;
  reach: number;
  group: THREE.Group;
  core: THREE.Object3D;
  detail: THREE.Object3D | null;
  inside: THREE.Object3D | null;
}

export interface StructureLight {
  x: number;
  y: number;
  z: number;
  /** In a cave: burns by day as well. */
  inside: boolean;
  color: number;
  /** On the seabed: burns at any hour, seen by divers only. */
  deep?: boolean;
  /** Already painted on the walls. */
  baked?: boolean;
}

function stoneBridge(w: Writer, b: WorldBridge): void {
  const STONE = 0x8d8676;
  const TRIM = 0xa29a86;
  const N = 20;
  const top = (u: number): number => bridgeDeckHeight(b, u);
  const step = (b.halfLength * 2) / N;
  for (let i = 0; i < N; i++) {
    const u = -1 + (i + 0.5) * (2 / N);
    const slope = Math.atan2(top(u + 0.01) - top(u - 0.01), 0.02 * b.halfLength);
    const z = u * b.halfLength;
    const o = { rx: -slope, dirt: 0 };
    w.box(b.halfWidth * 2, 0.7, step + 0.12, 'stone', i % 2 ? STONE : 0x968e7c, 0, top(u) - 0.7, z, 0, o);
    for (const s of [-1, 1]) {
      const x = s * (b.halfWidth - 0.25);
      w.box(0.5, 0.9, step + 0.12, 'stone', STONE, x, top(u) - 0.05, z, 0, o).box(0.7, 0.22, step + 0.14, 'stone', TRIM, x, top(u) + 0.8, z, 0, o);
      if (i % 5 === 2) w.box(0.85, 1.6, 0.85, 'stone', TRIM, x, top(u) - 0.1, z).cone(0.62, 0.6, 'stone', STONE, x, top(u) + 1.48, z, 4, { ry: HALF / 2 });
    }
  }
  // two arches: side walls with round openings, the vault shows through them
  const L = b.halfLength;
  const s = new THREE.Shape();
  s.moveTo(-L, -5);
  const span = L * 0.42;
  for (const c of [-L * 0.5, L * 0.5]) {
    s.lineTo(c - span, -5);
    s.lineTo(c - span, -0.6);
    s.quadraticCurveTo(c - span * 0.9, top(0.5) - 1.1, c, top(0.5) - 1);
    s.quadraticCurveTo(c + span * 0.9, top(0.5) - 1.1, c + span, -0.6);
    s.lineTo(c + span, -5);
  }
  s.lineTo(L, -5);
  s.lineTo(L, top(1) - 0.5);
  for (let i = 8; i >= -8; i--) s.lineTo((i / 8) * L, top(i / 8) - 0.5);
  s.closePath();
  w.shape(s, b.halfWidth * 2 - 0.5, 'stone', 0x7d7768, 0, 0, 0, { ry: HALF, curve: 12 });
  for (const x of [-1, 1]) w.slab([[-1.5, 0], [0, 1.9], [1.5, 0]], 3.4, 'stone', TRIM, x * (b.halfWidth + 0.3), -2.4, 0, { rx: -HALF });
  w.on('detail', () => {
    for (let i = 0; i < 9; i++) w.crown(0.8 + (i % 3) * 0.4, 0x6d8a48, (i % 2 ? 1 : -1) * b.halfWidth, top((i - 4) / 5) - 0.7, ((i - 4) / 4.6) * L, 16, i, { flat: 0.9, size: 0.7 });
    for (const x of [-1, 1]) for (const z of [-1, 1]) w.cyl(0.16, 0.2, 0.44, 'glow', 0xffa850, x * (b.halfWidth - 0.25), top(1) + 1.9, z * (L - 0.8), 6).light(x * (b.halfWidth - 0.25), top(1) + 2.4, z * (L - 0.8));
  });
}

function pier(w: Writer, b: WorldBridge): void {
  const L = b.halfLength;
  const n = Math.round(L * 2.2);
  for (let i = 0; i < n; i++) w.box((L * 2) / n - 0.06, 0.14, b.halfWidth * 2 + ((i * 7) % 3) * 0.08, 'wood', i % 3 ? 0x9a7850 : 0x8a6a44, -L + ((i + 0.5) * L * 2) / n, b.deckY - 0.14, 0, 0, { dirt: 0 });
  for (const s of [-1, 1]) w.box(L * 2, 0.34, 0.3, 'wood', 0x6a4a30, 0, b.deckY - 0.48, s * (b.halfWidth - 0.4));
  for (let x = -L + 2; x <= L; x += 7) {
    for (const s of [-1, 1]) {
      w.cyl(0.26, 0.32, 15, 'wood', 0x5a4030, x, b.deckY - 14, s * (b.halfWidth - 0.1), 8);
      w.on('detail', () => w.torus(0.34, 0.07, 'wood', 0xc0a878, x, b.deckY + 0.5, s * (b.halfWidth - 0.1), { rx: HALF, seg: 10 }));
    }
    w.box(0.2, 0.2, b.halfWidth * 2, 'wood', 0x5a4030, x, b.deckY - 0.7, 0);
  }
  w.on('detail', () => {
    for (let x = -L + 9; x <= L; x += 21) w.cyl(0.08, 0.1, 3, 'wood', 0x5a4030, x, b.deckY, b.halfWidth - 0.3, 6).cyl(0.15, 0.2, 0.42, 'glow', 0xffbe68, x, b.deckY + 2.9, b.halfWidth - 0.3, 6).light(x, b.deckY + 3, b.halfWidth - 0.6);
  });
}

export class RegionLandmarks {
  public readonly group = new THREE.Group();
  /** Lamps and fires in world coordinates, for the pool of point lights. */
  public readonly lights: StructureLight[] = [];
  /** Shared with Hub City, so both use the same programs and night glow. */
  public readonly materials: StructureMaterials;
  /** Carries every material once, for the scene material patcher. */
  public readonly materialHolder = new THREE.Group();
  /** Unlit materials, which the water has to dim separately. */
  public get glowMaterials(): THREE.MeshBasicMaterial[] {
    return [this.materials.glow, this.materials.fire] as THREE.MeshBasicMaterial[];
  }
  private readonly builtIds = new Set<string>();
  private queue = false;
  /** Structure being built a few steps per frame. */
  private current: Generator<void, void> | null = null;
  private readonly entries: Entry[] = [];
  private readonly moods = new Map<string, CaveMoods>();
  private readonly mood = emptyMood();

  constructor(private readonly seed: number, textures?: TextureSet) {
    this.materials = createStructureMaterials(textures);
    for (const m of Object.values(this.materials)) this.materialHolder.add(new THREE.Mesh(new THREE.BufferGeometry(), m));
    this.syncLoadedTiles();
    for (const b of WORLD_BRIDGES) {
      const w = new Writer();
      if (b.id.startsWith('pier')) pier(w, b);
      else stoneBridge(w, b);
      this.register(b.id, w.finish(this.materials), w.lights, b.x, 0, b.z, 0, b.halfLength);
    }
  }

  /** Structures that are not built yet although their 4 m terrain tiles are loaded (no macro fallback). */
  private ready(): StructureSite[] {
    return STRUCTURE_SITES.filter(
      (s) =>
        !this.builtIds.has(s.site.id) &&
        (!terrainData.isActive || terrainData.getTilesInRadius(s.site.x, s.site.z, Math.max(150, s.reach)).every(({ tx, tz }) => terrainData.hasTile(tx, tz))),
    );
  }

  /** Builds everything that can be built right now (loading screen, fast travel, screenshots). */
  public syncLoadedTiles(): void {
    this.queue = false;
    this.current = null;
    for (const s of this.ready()) for (const steps = this.build(s); !steps.next().done; );
  }

  /** More terrain arrived while playing: build a few milliseconds per frame, nearest structure first. */
  public queueLoadedTiles(): void {
    this.queue = true;
  }

  private *build(s: StructureSite): Generator<void, void> {
    compiledStructure(s, this.seed); // makes `caveAt` answer for this site
    const y = getTerrainHeight(s.site.x, s.site.z, this.seed);
    const c = Math.cos(s.ry);
    const n = Math.sin(s.ry);
    const ground = (lx: number, lz: number): number => getTerrainHeight(s.site.x + lx * c + lz * n, s.site.z - lx * n + lz * c, this.seed) - y;
    const built = yield* buildStructure(s.plan, ground, this.materials);
    this.builtIds.add(s.site.id);
    this.register(s.site.id, built.layers, built.lights, s.site.x, y, s.site.z, s.ry, s.reach);
  }

  private register(id: string, layers: Record<'core' | 'detail' | 'inside', THREE.Group>, lights: Writer['lights'], x: number, y: number, z: number, ry: number, reach: number): void {
    const group = new THREE.Group();
    group.name = id;
    group.position.set(x, y, z);
    group.rotation.y = ry;
    group.add(layers.core);
    if (layers.detail.children.length) group.add(layers.detail);
    if (layers.inside.children.length) group.add(layers.inside);
    // a hundred metres down no sun is left to throw a shadow worth drawing everything three more times
    if (y < -60) group.traverse((o) => (o.castShadow = false));
    group.updateMatrixWorld(true);
    this.group.add(group);
    this.entries.push({ x, z, reach, group, core: layers.core, detail: layers.detail, inside: layers.inside });
    const p = new THREE.Vector3();
    for (const l of lights) {
      p.set(l.x, l.y, l.z).applyMatrix4(group.matrixWorld);
      this.lights.push({ x: p.x, y: p.y, z: p.z, inside: l.inside, color: l.color, baked: l.baked, deep: p.y < -30 });
    }
  }

  /** Windows, lamps and runes glow at night and, with the camera in a cave (`dark` = 1), at any time; fires flicker. */
  public update(nightFactor: number, time: number, dark = 0): void {
    (this.materials.glow as THREE.MeshBasicMaterial).color.setScalar(0.42 + Math.max(nightFactor * 1.5, dark * 1.1));
    (this.materials.fire as THREE.MeshBasicMaterial).color.setScalar(2.4 + 0.25 * Math.sin(time * 11) + 0.2 * Math.sin(time * 17.3));
  }

  /** 0 outdoors and at the mouth of a cave, 1 from 9 m inside. */
  public depthInCave(p: { x: number; y: number; z: number }): number {
    const c = caveAt(p.x, p.z);
    if (!c || p.y > getWalkableSurfaceHeight(p.x, p.z, this.seed) + c.room.h + 1) return 0;
    const mouths = c.site.plan.modules.flatMap((m) => (m.k === 'cave' ? m.mouths : []));
    const d = Math.min(...mouths.map((m) => Math.hypot(c.x - (m.x0 + m.x1) / 2, c.z - m.z)));
    return Math.min(1, d / 9);
  }

  /**
   * Is a point so far round the bends of a natural cave that neither a mouth nor the daylight on the floor behind it
   * can be seen? Generous: a sight line that only just clips a corner counts as open.
   */
  public outOfDaylight(p: { x: number; y: number; z: number }): boolean {
    if (this.depthInCave(p) < 1) return false;
    const c = caveAt(p.x, p.z)!;
    const f = c.grid.field;
    if (!f) return false;
    for (const m of c.grid.cave.mouths) {
      for (const u of [-0.1, 0.25, 0.5, 0.75, 1.1]) {
        for (const inward of [0, 4, 8]) {
          const [dx, dz] = [m.x0 + (m.x1 - m.x0) * u - c.x, m.z - inward - c.z];
          const n = Math.ceil(Math.hypot(dx, dz) / 0.6);
          let clear = true;
          for (let i = 1; i < n && clear; i++) clear = f.open(c.x + (dx * i) / n, c.z + (dz * i) / n) > -1.2;
          if (clear) return false;
        }
      }
    }
    return true;
  }

  /** Colours of the air around a point in a natural cave, null anywhere else. */
  public moodInCave(p: { x: number; z: number }): Mood | null {
    const c = caveAt(p.x, p.z);
    if (!c?.grid.field) return null;
    let moods = this.moods.get(c.site.site.id);
    if (!moods) this.moods.set(c.site.site.id, (moods = new CaveMoods(c.grid.cave)));
    return moods.at(c.x, c.z, this.mood);
  }

  /**
   * Hides far structures outside `maxDist` (strictly inside near-terrain visibility) so none ever floats over culled
   * terrain, and drops small parts and cave rooms of the ones that are not close.
   */
  public updateVisibility(cameraPos: THREE.Vector3, maxDist: number): void {
    if (this.queue) {
      const d = (s: StructureSite): number => Math.hypot(s.site.x - cameraPos.x, s.site.z - cameraPos.z);
      if (!this.current) {
        const next = this.ready().sort((a, b) => d(a) - d(b))[0];
        if (next) this.current = this.build(next);
        else this.queue = false;
      }
      const end = performance.now() + BUILD_BUDGET_MS;
      while (this.current && performance.now() < end) if (this.current.next().done) this.current = null;
    }
    const cave = caveAt(cameraPos.x, cameraPos.z);
    for (const e of this.entries) {
      const d = Math.hypot(e.x - cameraPos.x, e.z - cameraPos.z);
      e.group.visible = d <= maxDist;
      if (!e.group.visible) continue;
      if (e.detail) e.detail.visible = d <= e.reach + DETAIL_DIST;
      if (e.inside) e.inside.visible = d <= e.reach + INSIDE_DIST || cave?.site.site.id === e.group.name;
    }
  }
}
