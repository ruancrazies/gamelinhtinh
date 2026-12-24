/**
 * What a boss fight adds to the screen, offline and online alike: webs over the closed gates, the boss bar, the call of
 * a new stage, and the reward chest. The rules live in `@shared/bossArena` and `@shared/monsterSim`.
 */
import * as THREE from 'three';
import { BOSS_ARENAS, CHEST_REACH, type ArenaGate } from '@shared/bossArena';
import { MONSTERS } from '@shared/gameData';
import { getWalkableSurfaceHeight } from '@shared/terrainMath';

export interface BossFightView {
  /** Index into `BOSS_ARENAS`. */
  readonly arena: number;
  readonly defId: string;
  readonly level: number;
  readonly hp: number;
  readonly maxHp: number;
}

export interface ChestView {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** A cobweb drawn once: spokes, sagging rings and dense silk in the corners. */
function webTexture(): THREE.CanvasTexture {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  let k = 7;
  const rand = (): number => ((k = (k * 16807) % 2147483647) & 0xffff) / 0xffff;
  g.lineCap = 'round';
  for (let layer = 0; layer < 3; layer++) {
    const [cx, cy] = [S * (0.36 + rand() * 0.28), S * (0.36 + rand() * 0.28)];
    const spokes = 15 + layer * 3;
    const ends = Array.from({ length: spokes }, (_, i) => {
      const a = (i / spokes) * Math.PI * 2 + rand() * 0.22;
      return [Math.cos(a), Math.sin(a)] as const;
    });
    g.strokeStyle = `rgba(255,255,255,${0.95 - layer * 0.25})`;
    for (const [x, y] of ends) {
      g.lineWidth = 2.6 + rand() * 2;
      g.beginPath();
      g.moveTo(cx, cy);
      g.lineTo(cx + x * S, cy + y * S);
      g.stroke();
    }
    for (let r = 16; r < S * 0.8; r *= 1.2) {
      g.lineWidth = 1.4 + rand() * 1.4;
      ends.forEach(([x0, y0], i) => {
        const [x1, y1] = ends[(i + 1) % spokes];
        const q = r * (0.94 + rand() * 0.12);
        g.beginPath();
        g.moveTo(cx + x0 * q, cy + y0 * q);
        g.quadraticCurveTo(cx + (x0 + x1) * q * 0.41, cy + (y0 + y1) * q * 0.41, cx + x1 * q, cy + y1 * q);
        g.stroke();
      });
    }
  }
  for (let i = 0; i < 26; i++) {
    const a = rand() * Math.PI * 2;
    const [x, y, r] = [S / 2 + Math.cos(a) * S * 0.46, S / 2 + Math.sin(a) * S * 0.46, 26 + rand() * 60];
    const f = g.createRadialGradient(x, y, 0, x, y, r);
    f.addColorStop(0, 'rgba(255,255,255,0.75)');
    f.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = f;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // ragged outline instead of the edge of a sheet
  g.globalCompositeOperation = 'destination-in';
  const edge = g.createRadialGradient(S / 2, S / 2, S * 0.3, S / 2, S / 2, S * 0.56);
  edge.addColorStop(0, '#fff');
  edge.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = edge;
  g.fillRect(0, 0, S, S);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

class GateWeb {
  readonly group = new THREE.Group();
  private readonly mats: THREE.MeshBasicMaterial[] = [];
  /** 0 open, 1 closed. */
  private shown = 0;

  constructor(gate: ArenaGate, seed: number, map: THREE.Texture) {
    const w = gate.half * 2 + 4;
    const h = gate.height + 3.5;
    for (const [i, off] of [-0.35, 0.05, 0.4].entries()) {
      const geo = new THREE.PlaneGeometry(w, h, 10, 8);
      const p = geo.attributes.position as THREE.BufferAttribute;
      // the silk bellies out like a sail
      for (let v = 0; v < p.count; v++) p.setZ(v, 0.55 * (1 - (p.getX(v) / (w / 2)) ** 2) * (1 - (p.getY(v) / (h / 2)) ** 2) * (i - 1));
      const mat = new THREE.MeshBasicMaterial({ map, color: [0x9fa896, 0xc9d0bd, 0x8c9684][i], transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(0, h / 2 - 1.5, off);
      mesh.rotation.z = i * 0.09 - 0.09;
      mesh.renderOrder = 3 + i;
      if (i === 2) mesh.scale.x = -1;
      this.mats.push(mat);
      this.group.add(mesh);
    }
    this.group.position.set(gate.x, getWalkableSurfaceHeight(gate.x, gate.z, seed), gate.z);
    this.group.rotation.y = Math.atan2(gate.nx, gate.nz);
    this.group.visible = false;
  }

  update(dt: number, closed: boolean): void {
    this.shown = THREE.MathUtils.clamp(this.shown + (closed ? dt / 0.7 : -dt / 0.9), 0, 1);
    this.group.visible = this.shown > 0;
    const s = this.shown * this.shown * (3 - 2 * this.shown);
    this.group.scale.set(0.3 + 0.7 * s, 0.4 + 0.6 * s, 1);
    this.mats.forEach((m, i) => (m.opacity = s * [0.75, 0.95, 0.6][i]));
  }
}

/** Dark wood and gold, with light leaking out of the lid. */
function chestMesh(): { group: THREE.Group; lid: THREE.Group; glow: THREE.MeshBasicMaterial } {
  const wood = new THREE.MeshStandardMaterial({ color: 0x5b3418, roughness: 0.75, emissive: 0x2a1608 });
  const gold = new THREE.MeshStandardMaterial({ color: 0xe0b04a, roughness: 0.35, metalness: 0.7, emissive: 0x4a3208 });
  const glow = new THREE.MeshBasicMaterial({ color: 0xffd76a, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
  const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number): THREE.Mesh => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    return mesh;
  };
  const group = new THREE.Group().add(box(1.5, 0.7, 0.95, wood, 0, 0.35, 0));
  const lid = new THREE.Group();
  lid.position.set(0, 0.7, -0.47);
  const curve = new THREE.Mesh(new THREE.CylinderGeometry(0.475, 0.475, 1.5, 14, 1, false, 0, Math.PI), wood);
  curve.rotation.z = Math.PI / 2;
  curve.position.z = 0.47;
  lid.add(curve);
  for (const x of [-0.62, 0, 0.62]) {
    group.add(box(0.13, 0.74, 1, gold, x, 0.36, 0));
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.49, 0.045, 6, 14, Math.PI), gold);
    band.rotation.y = Math.PI / 2;
    band.position.set(x, 0, 0.47);
    lid.add(band);
  }
  group.add(box(0.3, 0.32, 0.12, gold, 0, 0.62, 0.52));
  // light that thins out upwards (additive, so black is nothing)
  const beamGeo = new THREE.CylinderGeometry(0.75, 0.6, 5.5, 18, 6, true);
  const at = beamGeo.attributes.position;
  beamGeo.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: at.count }, (_, i) => Array(3).fill(Math.max(0, 0.5 - at.getY(i) / 5.5) ** 1.8)).flat(), 3));
  glow.vertexColors = true;
  const beam = new THREE.Mesh(beamGeo, glow);
  beam.position.y = 3;
  group.add(lid, beam);
  return { group, lid, glow };
}

interface ChestState {
  readonly view: ReturnType<typeof chestMesh>;
  readonly at: ChestView;
  /** Seconds since it was opened or ran out. */
  gone: number;
  opened: boolean;
}

export class BossPresence {
  readonly group = new THREE.Group();
  private readonly gates: GateWeb[][] = BOSS_ARENAS.map(() => []);
  private readonly chests = new Map<string, ChestState>();
  private readonly bar: HTMLDivElement;
  private readonly title: HTMLDivElement;
  private readonly fill: HTMLDivElement;
  private readonly trail: HTMLDivElement;
  private readonly marks: HTMLDivElement;
  private readonly prompt: HTMLDivElement;
  private trailAt = 1;
  private barFor = '';
  private web: THREE.Texture | null = null;

  constructor(parent: HTMLElement, private readonly seed: number, private readonly showPrompt: boolean) {
    const font = "'Segoe UI',system-ui,sans-serif";
    this.bar = document.createElement('div');
    this.bar.style.cssText = `position:fixed;top:92px;left:50%;transform:translateX(-50%);width:min(560px,70vw);display:none;z-index:22;pointer-events:none;font:700 16px ${font};color:#ffe9c9;text-align:center;text-shadow:0 2px 6px #000;`;
    this.title = document.createElement('div');
    this.title.style.marginBottom = '5px';
    const track = document.createElement('div');
    track.style.cssText = 'position:relative;height:13px;background:rgba(10,6,6,0.8);border:1px solid rgba(255,196,120,0.6);border-radius:3px;overflow:hidden;box-shadow:0 2px 12px rgba(0,0,0,0.6);';
    const layer = (css: string): HTMLDivElement => {
      const d = document.createElement('div');
      d.style.cssText = `position:absolute;inset:0;transform-origin:left;${css}`;
      track.appendChild(d);
      return d;
    };
    this.trail = layer('background:#f3c98a;');
    this.fill = layer('background:linear-gradient(#e4574a,#9c1f1c);');
    this.marks = layer('');
    this.bar.append(this.title, track);
    this.prompt = document.createElement('div');
    this.prompt.style.cssText = `position:fixed;left:50%;bottom:210px;transform:translateX(-50%);display:none;z-index:24;pointer-events:none;padding:7px 14px;border-radius:7px;background:rgba(12,14,22,0.8);border:1px solid rgba(255,215,130,0.5);font:600 14px ${font};color:#ffe9b8;`;
    this.prompt.textContent = '[X] Mở rương thưởng';
    parent.append(this.bar, this.prompt);
  }

  addChest(c: ChestView): void {
    if (this.chests.has(c.id)) return;
    const view = chestMesh();
    view.group.position.set(c.x, c.y, c.z);
    this.group.add(view.group);
    this.chests.set(c.id, { view, at: c, gone: 0, opened: false });
  }

  /** `opened`: the lid swings up before the chest fades. */
  removeChest(id: string, opened: boolean): void {
    const c = this.chests.get(id);
    if (!c || c.gone > 0) return;
    c.gone = 1e-6;
    c.opened = opened;
  }

  /** The chest within reach, if any. */
  chestNear(x: number, z: number): string | null {
    for (const [id, c] of this.chests) if (c.gone === 0 && Math.hypot(c.at.x - x, c.at.z - z) <= CHEST_REACH) return id;
    return null;
  }

  update(dt: number, elapsed: number, fights: readonly BossFightView[], at: { x: number; z: number }, playing: boolean): void {
    BOSS_ARENAS.forEach((a, i) => {
      const closed = fights.some((f) => f.arena === i);
      if (closed && this.gates[i].length === 0) {
        this.web ??= webTexture();
        for (const g of a.gates) this.gates[i].push(new GateWeb(g, this.seed, this.web));
        this.group.add(...this.gates[i].map((g) => g.group));
      }
      for (const g of this.gates[i]) g.update(dt, closed);
    });

    for (const [id, c] of this.chests) {
      const { group, lid, glow } = c.view;
      glow.opacity = 0.42 + 0.1 * Math.sin(elapsed * 2.4);
      if (c.gone === 0) continue;
      c.gone += dt;
      if (c.opened) lid.rotation.x = -1.7 * Math.min(1, c.gone / 0.35);
      const fade = THREE.MathUtils.clamp((c.gone - (c.opened ? 2.2 : 0)) / 0.6, 0, 1);
      group.scale.setScalar(Math.max(0.001, 1 - fade));
      if (fade < 1) continue;
      group.removeFromParent();
      group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        m.geometry.dispose();
        (m.material as THREE.Material).dispose();
      });
      this.chests.delete(id);
    }
    this.prompt.style.display = this.showPrompt && playing && this.chestNear(at.x, at.z) ? 'block' : 'none';

    const fight = playing ? fights.find((f) => Math.hypot(BOSS_ARENAS[f.arena].chest.x - at.x, BOSS_ARENAS[f.arena].chest.z - at.z) < 60) : undefined;
    this.bar.style.display = fight ? 'block' : 'none';
    if (!fight) {
      this.barFor = '';
      return;
    }
    const share = Math.max(0, fight.hp / Math.max(1, fight.maxHp));
    const key = `${fight.defId}:${fight.level}`;
    if (key !== this.barFor) {
      this.barFor = key;
      this.trailAt = share;
      const def = MONSTERS.get(fight.defId);
      this.title.textContent = `${def?.nameVi ?? fight.defId}  ·  Lv.${fight.level}`;
      this.marks.replaceChildren(
        ...(def?.phases ?? []).map((p) => {
          const m = document.createElement('div');
          m.style.cssText = `position:absolute;top:0;bottom:0;left:${p.below * 100}%;width:2px;background:rgba(255,232,190,0.85);`;
          return m;
        }),
      );
    }
    this.trailAt = share > this.trailAt ? share : Math.max(share, this.trailAt - dt * 0.18);
    this.fill.style.transform = `scaleX(${share})`;
    this.trail.style.transform = `scaleX(${this.trailAt})`;
  }
}
