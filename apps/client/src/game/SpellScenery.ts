/**
 * Effects of the catalogue spells: element palettes and bursts, ground areas, walls, summoned minions, shields and
 * stun marks. Draws through `SpellVfx`; solid pieces (rock, ice) come from two instanced pools owned here.
 * Presentation only: everything is driven by `SpellFx` events and the state of the local simulation.
 */
import * as THREE from 'three';
import type { PlayerEffects } from '@shared/playerEffects';
import { SPELL_RULES, type AreaDef, type SpellRule } from '@shared/spells';
import type { SpellFx } from '@shared/spellFx';
import { Mark, Puff, type SpellVfx } from './SpellVfx';

export interface Palette {
  /** Main tint, sparks, smoke. */
  readonly main: THREE.Color;
  readonly spark: THREE.Color;
  readonly smoke: THREE.Color;
  /** What the body of the effect is made of. */
  readonly body: 'flame' | 'water' | 'bolt' | 'wind' | 'rock';
}

const palette = (main: number[], spark: number[], smoke: number[], body: Palette['body']): Palette => ({
  main: new THREE.Color(...(main as [number, number, number])),
  spark: new THREE.Color(...(spark as [number, number, number])),
  smoke: new THREE.Color(...(smoke as [number, number, number])),
  body,
});

const PALETTES: Readonly<Record<string, Palette>> = {
  Hoa: palette([1, 0.3, 0.045], [1, 0.42, 0.1], [0.07, 0.06, 0.058], 'flame'),
  pure: palette([0.42, 0.2, 1], [0.42, 0.2, 1], [0.1, 0.07, 0.16], 'flame'),
  Thuy: palette([0.06, 0.36, 1], [0.45, 0.8, 1], [0.22, 0.5, 0.82], 'water'),
  Loi: palette([0.42, 0.45, 1], [0.7, 0.75, 1], [0.12, 0.12, 0.2], 'bolt'),
  Phong: palette([0.35, 0.9, 0.65], [0.7, 1, 0.85], [0.42, 0.66, 0.58], 'wind'),
  Tho: palette([0.85, 0.5, 0.16], [1, 0.75, 0.4], [0.3, 0.22, 0.14], 'rock'),
  'Tử Linh': palette([0.12, 0.8, 0.3], [0.4, 1, 0.5], [0.04, 0.09, 0.05], 'flame'),
  'Không gian': palette([0.3, 0.16, 1], [0.7, 0.55, 1], [0.05, 0.03, 0.12], 'bolt'),
};
const HEAL = palette([1, 0.72, 0.22], [1, 0.88, 0.5], [0.8, 0.7, 0.45], 'wind');
const ICE = new THREE.Color(0.55, 0.82, 1);
const SHIFT_SMOKE = new THREE.Color(0.38, 0.3, 0.55);
const SNOW = new THREE.Color(0.86, 0.95, 1);
const ROCK = new THREE.Color(0.3, 0.24, 0.18);
const STUN = new THREE.Color(1, 0.85, 0.3);

const HEALS = new Set(['chua_lanh', 'thanh_tay', 'vong_thanh_quang', 'thanh_vuc_cuu_the', 'hoi_thien_thuy_thuat']);
const ICY = new Set(['vuc_bang', 'bao_tuyet', 'tuyet_lien']);
const TORNADO = new Set(['loc_hut', 'mat_bao', 'bao_tap_thien_dia']);

export const paletteOf = (spell: SpellRule): Palette => (HEALS.has(spell.id) ? HEAL : PALETTES[spell.element] ?? PALETTES.pure);
export const paletteOfElement = (element: string): Palette => PALETTES[element] ?? PALETTES.pure;

const rnd = (spread: number): number => (Math.random() - 0.5) * 2 * spread;
const UP = new THREE.Vector3(0, 1, 0);
/** A burst is drawn as one ball up to this radius (m); larger ones are spread over the area. */
const BALL_MAX = 6;

interface Shard {
  active: boolean;
  /** `spike` grows out of the ground and sinks back; `debris` flies. */
  spike: boolean;
  owner: string;
  age: number;
  life: number;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  width: number; height: number;
  readonly quat: THREE.Quaternion;
  readonly color: THREE.Color;
  spin: number;
}

/** Rocks and ice in one draw call per shape. */
class ShardPool {
  readonly mesh: THREE.InstancedMesh;
  private readonly shards: Shard[];
  private cursor = 0;
  private readonly m = new THREE.Matrix4();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly turn = new THREE.Quaternion();

  constructor(geo: THREE.BufferGeometry, capacity: number) {
    this.mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.05, flatShading: true }), capacity);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.setColorAt(0, ROCK);
    this.mesh.count = 0;
    this.shards = Array.from({ length: capacity }, () => ({
      active: false, spike: false, owner: '', age: 0, life: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, width: 1, height: 1, quat: new THREE.Quaternion(), color: new THREE.Color(), spin: 0,
    }));
  }

  add(o: Partial<Omit<Shard, 'quat' | 'color'>> & { x: number; y: number; z: number; life: number; width: number; height: number; color: THREE.Color; dir?: THREE.Vector3; turn?: number }): void {
    const s = this.shards[this.cursor];
    this.cursor = (this.cursor + 1) % this.shards.length;
    s.active = true;
    s.age = 0;
    s.spike = o.spike ?? false;
    s.owner = o.owner ?? '';
    s.life = o.life;
    s.x = o.x; s.y = o.y; s.z = o.z;
    s.vx = o.vx ?? 0; s.vy = o.vy ?? 0; s.vz = o.vz ?? 0;
    s.width = o.width; s.height = o.height;
    s.spin = o.spin ?? 0;
    s.color.copy(o.color).multiplyScalar(0.8 + Math.random() * 0.4);
    s.quat.setFromUnitVectors(UP, o.dir ?? UP).multiply(this.turn.setFromAxisAngle(UP, o.turn ?? Math.random() * 6.28));
  }

  /** Lets everything of one wall or area sink now. */
  sink(owner: string): void {
    for (const s of this.shards) if (s.active && s.owner === owner) s.life = Math.min(s.life, s.age + 0.35);
  }

  clear(): void {
    for (const s of this.shards) s.active = false;
  }

  update(dt: number): void {
    let n = 0;
    for (const s of this.shards) {
      if (!s.active) continue;
      s.age += dt;
      if (s.age >= s.life) {
        s.active = false;
        continue;
      }
      const left = s.life - s.age;
      let k = Math.min(1, left / 0.35);
      if (s.spike) {
        const t = Math.min(1, s.age / 0.14);
        k *= 1 - (1 - t) ** 3;
      } else {
        s.vy -= 16 * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.z += s.vz * dt;
        s.quat.multiply(this.turn.setFromAxisAngle(this.p.set(1, 0.3, 0).normalize(), s.spin * dt));
      }
      this.s.set(s.width, s.height * (s.spike ? Math.max(0.01, k) : 1), s.width);
      if (!s.spike) this.s.multiplyScalar(k);
      this.mesh.setMatrixAt(n, this.m.compose(this.p.set(s.x, s.y, s.z), s.quat, this.s));
      this.mesh.setColorAt(n, s.color);
      n++;
    }
    this.mesh.count = n;
    if (n === 0) return;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
  }
}

interface ActiveArea {
  readonly spell: SpellRule;
  readonly def: AreaDef;
  readonly color: Palette;
  x: number; y: number; z: number;
  readonly dirX: number; readonly dirZ: number;
  readonly seconds: number;
  /** First moment something happens; the ground circle warns until then. */
  readonly firstAt: number;
  /** Still a trap waiting for somebody. */
  waiting: boolean;
  age: number;
  acc: number;
}

interface MinionView {
  readonly group: THREE.Group;
  readonly legs: THREE.Object3D[];
  walk: number;
  seen: boolean;
}

const SHIELD_VERT = /* glsl */ `
varying vec3 vN; varying vec3 vV; varying vec3 vP;
void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); vP = position; gl_Position = projectionMatrix * mv; }`;
const SHIELD_FRAG = /* glsl */ `
varying vec3 vN; varying vec3 vV; varying vec3 vP; uniform vec3 uColor; uniform float uTime, uAlpha;
void main(){
  float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.4);
  float band = 0.5 + 0.5 * sin(vP.y * 9.0 - uTime * 3.0);
  float a = (rim * 0.85 + 0.05 + 0.07 * band * rim) * uAlpha;
  gl_FragColor = vec4(uColor * a * 1.5, a * 0.25);
}`;

export class SpellScenery {
  readonly group = new THREE.Group();

  private readonly rocks = new ShardPool(new THREE.DodecahedronGeometry(0.5, 0), 160);
  private readonly spikes = new ShardPool(new THREE.ConeGeometry(0.5, 1, 5).translate(0, 0.5, 0), 200);
  private readonly areas = new Map<string, ActiveArea>();
  private readonly minions = new Map<string, MinionView>();
  private readonly stunned = new Map<string, { x: number; y: number; z: number; left: number; root: boolean }>();
  private readonly shield: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly minionMats = new Map<number, THREE.MeshStandardMaterial>();
  private readonly box = new THREE.BoxGeometry(1, 1, 1);
  private readonly ball = new THREE.IcosahedronGeometry(0.5, 1);
  private readonly dir = new THREE.Vector3();
  private auraAcc = 0;
  private time = 0;

  constructor(
    private readonly vfx: SpellVfx,
    /** Ground height at a point near `y`. */
    private readonly ground: (x: number, z: number, y: number) => number,
    private readonly explode: (x: number, y: number, z: number, radius: number, spell: SpellRule) => void,
    /** Current head position of a target, when it is known here. */
    private readonly headOf: (id: string) => { x: number; y: number; z: number } | null,
  ) {
    this.shield = new THREE.Mesh(
      new THREE.IcosahedronGeometry(1, 4),
      new THREE.ShaderMaterial({
        vertexShader: SHIELD_VERT, fragmentShader: SHIELD_FRAG, transparent: true, depthWrite: false,
        blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
        uniforms: { uColor: { value: new THREE.Color() }, uTime: { value: 0 }, uAlpha: { value: 0 } },
      }),
    );
    this.shield.visible = false;
    this.shield.renderOrder = 23;
    this.group.add(this.rocks.mesh, this.spikes.mesh, this.shield);
  }

  // --------------------------------------------------------------------------- building blocks

  /** Jagged line of light between two points. */
  bolt(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: THREE.Color, width = 0.12, life = 0.16): void {
    const len = Math.hypot(x1 - x0, y1 - y0, z1 - z0);
    const n = Math.max(3, Math.min(12, Math.round(len / 0.9)));
    const jag = Math.min(0.5, len * 0.07);
    let [px, py, pz] = [x0, y0, z0];
    for (let i = 1; i <= n; i++) {
      const k = i / n;
      const j = i === n ? 0 : jag;
      const [qx, qy, qz] = [x0 + (x1 - x0) * k + rnd(j), y0 + (y1 - y0) * k + rnd(j), z0 + (z1 - z0) * k + rnd(j)];
      const seg = Math.hypot(qx - px, qy - py, qz - pz) || 0.01;
      // The velocity only gives the direction: it is far too small to move the piece
      const v = 0.02 / seg;
      this.vfx.emit(Puff.Spark, (px + qx) / 2, (py + qy) / 2, (pz + qz) / 2, (qx - px) * v, (qy - py) * v, (qz - pz) * v, {
        life: life * (0.8 + Math.random() * 0.4), size0: width, size1: width * 0.4, color, glow: 4.5, drag: 0, stretch: (seg * 0.72) / width,
      });
      [px, py, pz] = [qx, qy, qz];
    }
  }

  spike(x: number, z: number, y: number, height: number, width: number, seconds: number, color: THREE.Color, lean = 0.25, owner = ''): void {
    this.dir.set(rnd(lean), 1, rnd(lean)).normalize();
    this.spikes.add({ spike: true, x, y: this.ground(x, z, y) - 0.1, z, height, width, life: seconds, color, dir: this.dir, owner });
  }

  debris(x: number, y: number, z: number, count: number, speed: number, size: number, color: THREE.Color): void {
    for (let i = this.vfx.amount(count); i > 0; i--) {
      const a = Math.random() * 6.28;
      const s = speed * (0.4 + Math.random() * 0.6);
      const w = size * (0.5 + Math.random());
      this.rocks.add({ x, y, z, vx: Math.cos(a) * s * 0.7, vy: s * (0.6 + Math.random() * 0.6), vz: Math.sin(a) * s * 0.7, width: w, height: w, life: 0.8 + Math.random() * 0.5, color, spin: rnd(9) });
    }
  }

  /** Impact of one element at a point (`r` up to `BALL_MAX`). Fire and pure mana have their own in `SpellSystem`. */
  burst(x: number, y: number, z: number, r: number, spell: SpellRule, floor?: number): void {
    const v = this.vfx;
    const pal = paletteOf(spell);
    const { main, spark, smoke, body } = pal;
    const icy = ICY.has(spell.id);
    const big = r >= 3;
    const ring = (kind: Puff, n: number, speed: number, up: number, o: Parameters<SpellVfx['emit']>[7]) => {
      for (let i = v.amount(n); i > 0; i--) {
        const a = Math.random() * 6.28;
        const s = speed * (0.4 + Math.random() * 0.6);
        v.emit(kind, x + rnd(r * 0.12), y + Math.random() * r * 0.1, z + rnd(r * 0.12), Math.cos(a) * s, up * (0.4 + Math.random() * 0.6), Math.sin(a) * s, { ...o, life: o.life * (0.7 + Math.random() * 0.6), floor });
      }
    };
    v.emit(Puff.Glow, x, y, z, 0, 0, 0, { life: 0.16, size0: r * 0.6, size1: r * 1.1, color: main, glow: body === 'rock' || body === 'wind' ? 0.6 : 1.8, floor });
    switch (body) {
      case 'water':
        ring(Puff.Spark, big ? 42 : 20, r * 2.4, r * 2.2 + 2.5, { life: 0.6, size0: 0.07, size1: 0.035, color: icy ? ICE : spark, glow: 1.5, rise: -12, drag: 0.6, stretch: 3 });
        ring(Puff.Smoke, big ? 16 : 7, r * 1.6, 1.4, { life: 0.8, size0: r * 0.22, size1: r * 0.55, color: smoke, rise: -0.6, drag: 2.5, alpha: 0.5 });
        ring(Puff.Flame, big ? 12 : 6, r * 1.8, r * 0.9, { life: 0.35, size0: r * 0.2, size1: r * 0.38, color: main, glow: 0.9, rise: -6, drag: 3.5 });
        break;
      case 'bolt':
        for (let i = v.amount(big ? 9 : 5); i > 0; i--) {
          const a = Math.random() * 6.28;
          const d = r * (0.5 + Math.random() * 0.5);
          this.bolt(x, y, z, x + Math.cos(a) * d, y + rnd(r * 0.25), z + Math.sin(a) * d, spark, big ? 0.1 : 0.06);
        }
        ring(Puff.Spark, big ? 26 : 12, r * 3.5, 4, { life: 0.35, size0: 0.05, size1: 0.02, color: spark, glow: 3.5, rise: -8, drag: 2, stretch: 6 });
        break;
      case 'wind':
        for (let i = v.amount(big ? 26 : 12); i > 0; i--) {
          const a = Math.random() * 6.28;
          const s = r * 3;
          // Mostly sideways: the streaks swirl around the centre
          v.emit(Puff.Spark, x + Math.cos(a) * r * 0.35, y + rnd(0.5), z + Math.sin(a) * r * 0.35, (Math.cos(a) * 0.5 - Math.sin(a)) * s, rnd(0.8), (Math.sin(a) * 0.5 + Math.cos(a)) * s, {
            life: 0.32 + Math.random() * 0.2, size0: 0.09, size1: 0.03, color: spark, glow: 0.9, drag: 2.5, stretch: 9,
          });
        }
        ring(Puff.Smoke, big ? 12 : 5, r * 2, 0.8, { life: 0.6, size0: r * 0.2, size1: r * 0.5, color: smoke, rise: 0.4, drag: 2.5, alpha: 0.25 });
        break;
      case 'rock':
        this.debris(x, y + 0.2, z, big ? 16 : 7, 4 + r, 0.12 + r * 0.05, ROCK);
        ring(Puff.Smoke, big ? 18 : 8, r * 1.9, 1.3, { life: 0.95, size0: r * 0.24, size1: r * 0.6, color: smoke, rise: 0.3, drag: 2.6, alpha: 0.6 });
        break;
      default:
        ring(Puff.Flame, big ? 22 : 9, r * 2.6, r * 1.6, { life: 0.45, size0: r * 0.17, size1: r * 0.42, color: main, glow: 1.3, rise: 2, drag: 4.2 });
        ring(Puff.Spark, big ? 24 : 10, r * 2.6, 3, { life: 0.5, size0: 0.05, size1: 0.02, color: spark, glow: 2.6, rise: -3, drag: 1.6, stretch: 5 });
        ring(Puff.Smoke, big ? 8 : 3, r, 1, { life: 1, size0: r * 0.25, size1: r * 0.55, color: smoke, rise: 0.6, drag: 1.8, alpha: 0.4 });
    }
  }

  // --------------------------------------------------------------------------- events

  play(fx: SpellFx): void {
    const spell = SPELL_RULES[fx.spellId];
    switch (fx.fx) {
      case 'area': {
        const def = spell?.area;
        if (!def) return;
        const first = def.shape === 'line' ? 0 : Math.min(...def.phases.map((p) => p.at));
        this.areas.set(fx.id, {
          spell, def, color: paletteOf(spell), x: fx.x, y: fx.y, z: fx.z, dirX: fx.dirX, dirZ: fx.dirZ,
          seconds: fx.seconds, firstAt: first, waiting: def.trap !== undefined, age: 0, acc: 0,
        });
        return;
      }
      case 'pulse': {
        const a = this.areas.get(fx.id);
        if (a) [a.x, a.y, a.z] = [fx.x, fx.y, fx.z];
        if (fx.tag === 'trap') {
          if (a) {
            a.waiting = false;
            a.age = 0;
          }
        } else if (spell) this.pulse(fx, spell);
        return;
      }
      case 'areaEnd':
        this.areas.delete(fx.id);
        return;
      case 'wall':
        this.raiseWall(fx);
        return;
      case 'wallEnd':
        this.rocks.sink(fx.id);
        this.spikes.sink(fx.id);
        this.debris(fx.x, fx.y + 1, fx.z, 12, 4, 0.35, ROCK);
        return;
      case 'support':
        if (spell) this.blessing(fx.x, fx.y, fx.z, spell);
        return;
      case 'status':
        this.stunned.set(fx.id, { x: fx.x, y: fx.y + 2, z: fx.z, left: fx.seconds, root: fx.tag === 'root' });
        return;
      case 'strike': {
        const pal = paletteOfElement(fx.tag);
        const from = this.minions.get(fx.id)?.group.position;
        if (from && Math.hypot(from.x - fx.x, from.z - fx.z) > 4) this.bolt(from.x, from.y + 1.8, from.z, fx.x, fx.y, fx.z, pal.spark, 0.16, 0.22);
        const like = Object.values(SPELL_RULES).find((s) => s.element === fx.tag && s.projectile);
        this.explode(fx.x, fx.y, fx.z, fx.radius, like ?? spell);
        return;
      }
      case 'blink':
        for (let i = this.vfx.amount(18); i > 0; i--) {
          const a = Math.random() * 6.28;
          this.vfx.emit(Puff.Spark, fx.x + Math.cos(a) * 0.5, fx.y + Math.random() * 1.8, fx.z + Math.sin(a) * 0.5, Math.cos(a) * 1.5, 1.5, Math.sin(a) * 1.5, {
            life: 0.45, size0: 0.05, size1: 0.02, color: PALETTES['Không gian'].spark, glow: 3, drag: 2, stretch: 4,
          });
        }
        this.vfx.emit(Puff.Glow, fx.x, fx.y + 1, fx.z, 0, 0, 0, { life: 0.25, size0: 1.3, size1: 0.2, color: PALETTES['Không gian'].main, glow: 2 });
    }
  }

  transform(x: number, y: number, z: number, height: number): void {
    const { main, spark } = PALETTES['Không gian'];
    const r = height * 0.35;
    for (let i = this.vfx.amount(26); i > 0; i--) {
      const a = Math.random() * 6.28;
      const [cx, cz] = [Math.cos(a), Math.sin(a)];
      const h = Math.random() * height;
      this.vfx.emit(Puff.Smoke, x + cx * r * Math.random(), y + h, z + cz * r * Math.random(), cx * r * 1.6, 0.5, cz * r * 1.6, {
        life: 0.5 + Math.random() * 0.4, size0: height * 0.22, size1: height * 0.42, color: SHIFT_SMOKE, drag: 2.5,
      });
      this.vfx.emit(Puff.Spark, x + cx * r, y + h, z + cz * r, cx * 2.5, 2, cz * 2.5, { life: 0.5, size0: 0.06, size1: 0.02, color: spark, glow: 3, drag: 2, stretch: 4 });
    }
    this.vfx.emit(Puff.Glow, x, y + height * 0.5, z, 0, 0, 0, { life: 0.3, size0: height * 0.8, size1: 0.2, color: main, glow: 2 });
  }

  /** One explosion of an area. */
  private pulse(fx: SpellFx, spell: SpellRule): void {
    const v = this.vfx;
    const { x, z, radius: r } = fx;
    const y = this.ground(x, z, fx.y);
    const def = spell.area!;
    const pal = paletteOf(spell);
    if (def.shape === 'cone') {
      const arc = def.arc ?? Math.PI;
      const yaw = Math.atan2(fx.dirX, fx.dirZ);
      const rift = spell.element === 'Không gian';
      for (let i = v.amount(rift ? 60 : 70); i > 0; i--) {
        const a = yaw + rnd(arc / 2);
        const s = r * (rift ? 5 : 3) * (0.5 + Math.random() * 0.5);
        const h = 0.3 + Math.random() * 2;
        v.emit(i % 4 === 0 && !rift ? Puff.Smoke : Puff.Spark, x + Math.sin(a), y + h, z + Math.cos(a), Math.sin(a) * s, 0, Math.cos(a) * s, {
          life: 0.4 + Math.random() * 0.2, size0: 0.14, size1: i % 4 === 0 && !rift ? 1.4 : 0.05, color: i % 4 === 0 && !rift ? pal.smoke : pal.spark, glow: rift ? 2.6 : 1.1, drag: 2.4, stretch: 10, alpha: i % 4 === 0 && !rift ? 0.35 : 1,
        });
      }
      if (rift) {
        // Cracks across the whole cone
        for (let i = 0; i < 7; i++) {
          const a = yaw + ((i / 6) * 2 - 1) * (arc / 2);
          this.bolt(x + Math.sin(a), y + 1.1, z + Math.cos(a), x + Math.sin(a) * r, y + 0.6 + Math.random() * 1.6, z + Math.cos(a) * r, pal.spark, 0.2, 0.5);
        }
      }
      return;
    }
    if (spell.support?.target === 'ally' && def.friendly) {
      v.mark(Mark.Shockwave, x, y + 0.09, z, UP, r * 1.1, 0.8, pal.main);
      this.scatter(x, y, z, r, 50, (px, pz) => v.emit(Puff.Spark, px, y + 0.1, pz, 0, 2.5 + Math.random() * 3, 0, { life: 1, size0: 0.06, size1: 0.02, color: pal.spark, glow: 2.4, drag: 0.4, stretch: 7 }));
      return;
    }
    if (spell.element === 'Loi') {
      for (let i = r > BALL_MAX ? 6 : 2; i > 0; i--) {
        const a = Math.random() * 6.28;
        const d = i === 1 ? 0 : Math.sqrt(Math.random()) * r * 0.8;
        const [px, pz] = [x + Math.cos(a) * d, z + Math.sin(a) * d];
        this.bolt(px + rnd(2), y + 15, pz + rnd(2), px, y, pz, pal.spark, 0.34, 0.24);
        this.bolt(px + rnd(2), y + 15, pz + rnd(2), px, y, pz, pal.spark, 0.12, 0.3);
        v.emit(Puff.Glow, px, y + 0.4, pz, 0, 0, 0, { life: 0.2, size0: 1.2, size1: 2.4, color: pal.main, glow: 2.2, floor: y });
      }
    } else if (spell.element === 'Tho') {
      const n = Math.min(26, Math.round(5 + r * 2.4));
      if (!def.wall) {
        for (let i = 0; i < n; i++) {
          const a = (i / n) * 6.28 + rnd(0.2);
          const d = r * (0.75 + Math.random() * 0.25);
          this.spike(x + Math.cos(a) * d, z + Math.sin(a) * d, y, 0.7 + Math.random() * 0.9, 0.5, 0.9, ROCK, 0.5);
        }
      }
    } else if (spell.element === 'Thuy' && r > BALL_MAX) {
      const speed = r / 0.9;
      for (let i = v.amount(260); i > 0; i--) {
        const a = Math.random() * 6.28;
        const s = speed * (0.8 + Math.random() * 0.25);
        const pick = Math.random();
        const h = Math.random();
        const crest = pick > 0.7;
        v.emit(crest ? Puff.Spark : Puff.Smoke, x + Math.cos(a) * 1.5, y + 0.3 + h * 1.6, z + Math.sin(a) * 1.5, Math.cos(a) * s, crest ? 4 : 0.6, Math.sin(a) * s, {
          life: 0.85 + Math.random() * 0.25, size0: crest ? 0.12 : 0.7, size1: crest ? 0.06 : 2.4, color: crest ? pal.spark : h > 0.75 ? SNOW : pal.smoke, glow: crest ? 1.4 : 1, rise: crest ? -8 : -0.5, drag: 0.15, alpha: crest ? 1 : 0.85, stretch: crest ? 4 : 1, floor: y - 0.3,
        });
      }
      return;
    } else if (spell.id === 'tuyet_lien') {
      // Petals of ice opening around the centre
      for (let i = 0; i < 16; i++) {
        const outer = i >= 6;
        const a = outer ? ((i - 6) / 10) * 6.28 : (i / 6) * 6.28;
        this.dir.set(Math.cos(a) * (outer ? 1.1 : 0.45), 1, Math.sin(a) * (outer ? 1.1 : 0.45)).normalize();
        this.spikes.add({ spike: true, x: x + Math.cos(a) * 0.3, y: y - 0.05, z: z + Math.sin(a) * 0.3, height: outer ? r * 0.95 : r * 0.8, width: 0.45, life: 1.5, color: ICE, dir: this.dir });
      }
    } else if (spell.id === 'tru_lua') {
      for (let i = v.amount(46); i > 0; i--) {
        const a = Math.random() * 6.28;
        const d = Math.sqrt(Math.random()) * r * 0.55;
        v.emit(Puff.Flame, x + Math.cos(a) * d, y + 0.2, z + Math.sin(a) * d, 0, 5 + Math.random() * 7, 0, { life: 0.5 + Math.random() * 0.35, size0: 0.7, size1: 0.35, color: pal.main, glow: 1.3, drag: 1.6, stretch: 1.8 });
      }
    } else if (spell.id === 'hoa_vu') {
      for (let i = 0; i < 3; i++) this.bolt(x + 1.5 + rnd(0.8), y + 7, z + rnd(0.8), x + rnd(0.5), y, z + rnd(0.5), pal.spark, 0.22, 0.2);
    }
    this.explode(x, y + 0.35, z, r, spell);
  }

  /** Runs `make` for random points of a disc, about `count` times. */
  private scatter(x: number, y: number, z: number, r: number, count: number, make: (x: number, z: number, y: number) => void): void {
    for (let i = this.vfx.amount(count); i > 0; i--) {
      const a = Math.random() * 6.28;
      const d = Math.sqrt(Math.random()) * r;
      make(x + Math.cos(a) * d, z + Math.sin(a) * d, y);
    }
  }

  private raiseWall(fx: SpellFx): void {
    const n = Math.max(4, Math.round(fx.radius * 2.4));
    for (let i = 0; i <= n; i++) {
      const s = ((i / n) * 2 - 1) * (fx.radius - 0.3);
      const [px, pz] = [fx.x + fx.dirZ * s, fx.z - fx.dirX * s];
      this.dir.set(rnd(0.08), 1, rnd(0.08)).normalize();
      this.rocks.add({ spike: true, owner: fx.id, x: px, y: this.ground(px, pz, fx.y) + 0.8, z: pz, width: 1.25, height: 3.2 + Math.random() * 0.7, life: fx.seconds, color: ROCK, dir: this.dir });
    }
  }

  private blessing(x: number, y: number, z: number, spell: SpellRule): void {
    const pal = paletteOf(spell);
    const heals = spell.support?.healAtk !== undefined || spell.support?.healMax !== undefined;
    this.vfx.mark(Mark.Shockwave, x, this.ground(x, z, y) + 0.08, z, UP, 1.6, 0.5, pal.main, 0.7);
    for (let i = this.vfx.amount(heals ? 22 : 14); i > 0; i--) {
      const a = Math.random() * 6.28;
      this.vfx.emit(Puff.Spark, x + Math.cos(a) * 0.65, y + Math.random() * 0.8, z + Math.sin(a) * 0.65, -Math.sin(a) * 0.8, 1.6 + Math.random() * 1.6, Math.cos(a) * 0.8, {
        life: 0.8, size0: 0.05, size1: 0.015, color: pal.spark, glow: 2.6, drag: 0.8, stretch: 4,
      });
    }
  }

  // --------------------------------------------------------------------------- per frame

  update(dt: number): void {
    this.time += dt;
    for (const a of this.areas.values()) this.updateArea(a, dt);
    for (const [id, s] of this.stunned) {
      s.left -= dt;
      if (s.left <= 0) {
        this.stunned.delete(id);
        continue;
      }
      const at = this.headOf(id) ?? s;
      if (s.root) continue;
      for (let i = 0; i < 3; i++) {
        const a = this.time * 5 + (i / 3) * 6.28;
        this.vfx.sprite(Puff.Glow, at.x + Math.cos(a) * 0.35, at.y + 0.2, at.z + Math.sin(a) * 0.35, 0.12, STUN, 2.2);
      }
    }
    for (const [id, m] of this.minions) {
      if (m.seen) m.seen = false;
      else {
        this.group.remove(m.group);
        this.minions.delete(id);
      }
    }
    this.rocks.update(dt);
    this.spikes.update(dt);
  }

  private updateArea(a: ActiveArea, dt: number): void {
    const v = this.vfx;
    const { def, spell } = a;
    const { main, spark, smoke } = a.color;
    const before = a.age;
    a.age += dt;
    if (def.shape === 'line') {
      this.updateLine(a, before);
      return;
    }
    if (a.age > a.seconds + 1.5 && !a.waiting) return; // the end event is late
    if (def.drift && !a.waiting) {
      a.x += a.dirX * def.drift * dt;
      a.z += a.dirZ * def.drift * dt;
      a.y = this.ground(a.x, a.z, a.y + 2);
    }
    const { x, z } = a;
    const y = this.ground(x, z, a.y + 0.5);
    const r = def.radius;
    if (def.shape === 'circle') {
      const warning = a.waiting ? 0.35 : a.age < a.firstAt ? 0.9 : a.seconds - a.firstAt > 1.5 ? 0.45 : 0;
      if (warning > 0) v.rune(x, y + 0.08, z, UP, r, main, a.waiting ? 1 : Math.min(1, a.age / Math.max(0.2, a.firstAt)), this.time * 0.3, warning);
    }
    if (a.waiting || a.age < a.firstAt || (a.seconds - a.firstAt < 1 && !TORNADO.has(spell.id))) return;

    // What fills a lasting area: particles per second grow with its surface
    const tornado = TORNADO.has(spell.id);
    const dense = tornado ? 3 : spell.element === 'Thuy' && spell.id !== 'vuc_bang' ? 2.5 : 1;
    a.acc += dt * Math.min(tornado ? 260 : 170, (26 + r * r * 1.1) * dense) * v.density;
    while (a.acc >= 1) {
      a.acc -= 1;
      const ang = Math.random() * 6.28;
      const d = Math.sqrt(Math.random()) * r;
      const px = x + Math.cos(ang) * d;
      const pz = z + Math.sin(ang) * d;
      if (tornado) {
        const h = Math.random();
        const rad = r * (0.12 + 0.5 * h);
        const s = 9 + r * 0.6;
        const [cx, cz] = [x + Math.cos(ang) * rad, z + Math.sin(ang) * rad];
        if (Math.random() < 0.6) v.emit(Puff.Spark, cx, y + h * r * 1.1, cz, -Math.sin(ang) * s, 2, Math.cos(ang) * s, { life: 0.28, size0: 0.11, size1: 0.05, color: spark, glow: 0.8, drag: 0.5, stretch: 9 });
        else v.emit(Puff.Smoke, cx, y + h * r, cz, -Math.sin(ang) * s * 0.5, 2.5, Math.cos(ang) * s * 0.5, { life: 0.7, size0: 0.4 + r * 0.05, size1: 1 + h * (0.8 + r * 0.2), color: smoke, rise: 1, drag: 1, alpha: 0.6, floor: y });
      } else if (def.friendly) {
        v.emit(Puff.Spark, px, y + 0.1, pz, 0, 1 + Math.random() * 1.2, 0, { life: 1.1, size0: 0.045, size1: 0.015, color: spark, glow: 2.2, drag: 0.3, stretch: 3 });
      } else if (spell.element === 'Hoa') {
        v.emit(Math.random() < 0.8 ? Puff.Flame : Puff.Smoke, px, y + 0.1, pz, rnd(0.4), 1 + Math.random(), rnd(0.4), { life: 0.6 + Math.random() * 0.4, size0: 0.55, size1: 0.3, color: Math.random() < 0.8 ? main : smoke, glow: 1.1, rise: 1.6, stretch: 1.4, alpha: 0.9, floor: y - 0.2 });
      } else if (spell.id === 'vuc_bang') {
        if (Math.random() < 0.13) this.spike(px, pz, y, 0.6 + Math.random() * 1.5, 0.45, 2.2, ICE, 0.4);
        v.emit(Puff.Smoke, px, y + 0.2, pz, rnd(0.5), 0.2, rnd(0.5), { life: 1.4, size0: 0.7, size1: 1.8, color: ICE, alpha: 0.4, drag: 0.5, floor: y - 0.3 });
      } else if (spell.element === 'Thuy') {
        // Snow driven sideways
        if (Math.random() < 0.85) v.emit(Puff.Smoke, px - 1.5, y + 0.8 + Math.random() * 4, pz, 6 + rnd(1.5), -7, rnd(2), { life: 0.6, size0: 0.13, size1: 0.1, color: SNOW, alpha: 1, drag: 0.2, stretch: 2, floor: y - 0.2 });
        else v.emit(Puff.Smoke, px, y + 1, pz, 3, 0.1, 0, { life: 1.2, size0: 1, size1: 2.4, color: ICE, alpha: 0.4, drag: 0.5, floor: y - 0.3 });
      } else if (spell.element === 'Loi') {
        // Dark haze under the light: arcs alone would vanish on pale ground by day
        if (Math.random() < 0.3) v.emit(Puff.Smoke, px, y + 0.3, pz, rnd(0.6), 0.15, rnd(0.6), { life: 1.3, size0: 0.9, size1: 2, color: smoke, alpha: 0.4, drag: 0.5, floor: y - 0.3 });
        else if (Math.random() < 0.12) this.bolt(px + rnd(1), y + 5, pz + rnd(1), px, y, pz, spark, 0.2, 0.18);
        else if (Math.random() < 0.4) {
          const b = ang + 0.5 + Math.random();
          const e = Math.random() < 0.5 ? r : d;
          this.bolt(x + Math.cos(ang) * e, y + 0.25, z + Math.sin(ang) * e, x + Math.cos(b) * e, y + 0.25 + Math.random(), z + Math.sin(b) * e, main, 0.16, 0.2);
        } else if (Math.random() < 0.4) v.emit(Puff.Spark, px, y + 0.1, pz, rnd(1), 3, rnd(1), { life: 0.3, size0: 0.035, size1: 0.015, color: spark, glow: 3, rise: -6, stretch: 5 });
      } else {
        v.emit(Puff.Flame, px, y + 0.2, pz, 0, 1.2, 0, { life: 0.6, size0: 0.3, size1: 0.1, color: main, glow: 1.1, rise: 1 });
      }
    }
  }

  /** Front of a line spell: what it throws up depends on the element. */
  private updateLine(a: ActiveArea, before: number): void {
    const { def, spell, color } = a;
    const speed = def.speed ?? 1;
    const len = def.length ?? 0;
    const to = Math.min(len, a.age * speed);
    const v = this.vfx;
    const step = 0.45;
    for (let k = Math.ceil((before * speed) / step); k * step < to; k++) {
      const d = k * step;
      const cx = a.x + a.dirX * d;
      const cz = a.z + a.dirZ * d;
      const y = this.ground(cx, cz, a.y + 3);
      const side = () => rnd(def.radius);
      if (spell.element === 'Tho') {
        const huge = def.radius > 1;
        for (let i = 0; i < (huge ? 4 : 2); i++) {
          const s = side();
          this.spike(cx + a.dirZ * s, cz - a.dirX * s, y, (huge ? 1.7 : 1) + Math.random() * 0.9, huge ? 0.8 : 0.5, 1.1, ROCK, 0.35);
        }
        v.emit(Puff.Smoke, cx, y + 0.3, cz, rnd(1), 1, rnd(1), { life: 0.9, size0: 0.5, size1: 1.3, color: color.smoke, alpha: 0.5 });
      } else if (spell.element === 'Thuy') {
        for (let i = v.amount(9); i > 0; i--) {
          const s = side() * 1.1;
          const pick = Math.random();
          v.emit(pick < 0.45 ? Puff.Flame : pick < 0.75 ? Puff.Smoke : Puff.Spark, cx + a.dirZ * s, y + 0.25 + Math.random() * 0.9, cz - a.dirX * s, a.dirX * speed * 0.6, pick < 0.75 ? 1.2 : 3.5, a.dirZ * speed * 0.6, {
            life: 0.45, size0: pick < 0.75 ? 0.55 : 0.07, size1: pick < 0.75 ? 0.85 : 0.03, color: pick < 0.45 ? color.main : pick < 0.75 ? color.smoke : color.spark, glow: pick < 0.45 ? 0.85 : 1.4, rise: -6, drag: 1, alpha: pick < 0.75 ? 0.7 : 1, stretch: pick < 0.75 ? 1 : 3,
          });
        }
      } else {
        this.bolt(cx + rnd(0.4), y + 0.4 + Math.random(), cz + rnd(0.4), cx + a.dirX * 1.2 + rnd(0.5), y + 0.4 + Math.random(), cz + a.dirZ * 1.2 + rnd(0.5), color.spark, 0.13, 0.3);
      }
    }
  }

  /** Where the area spell being aimed or chanted will land. */
  showTarget(x: number, y: number, z: number, spell: SpellRule, progress: number): void {
    this.vfx.rune(x, this.ground(x, z, y + 0.5) + 0.08, z, UP, spell.area?.radius ?? 1, paletteOf(spell).main, progress, -this.time * 0.4, 0.5);
  }

  /** Shield bubble and the glow of active buffs around a player. */
  aura(x: number, y: number, z: number, e: PlayerEffects, invulnerable: boolean, dt: number): void {
    const stone = e.stoneLeft > 0;
    const on = e.wardLeft > 0 || e.shieldHp > 0 || stone || e.damageCutLeft > 0;
    const u = this.shield.material.uniforms;
    const target = on || invulnerable ? 1 : 0;
    u.uAlpha.value += (target - u.uAlpha.value) * Math.min(1, dt * 10);
    this.shield.visible = u.uAlpha.value > 0.02;
    if (this.shield.visible) {
      u.uTime.value = this.time;
      if (target) (u.uColor.value as THREE.Color).copy(stone ? PALETTES.Tho.main : e.wardLeft > 0 ? HEAL.main : invulnerable && !on ? HEAL.spark : PALETTES.Thuy.main);
      this.shield.position.set(x, y + 0.95, z);
      this.shield.scale.set(0.95, 1.2, 0.95);
    }
    const colors: THREE.Color[] = [];
    if (e.hasteLeft > 0 && e.hastePower > 0) colors.push(PALETTES.Phong.spark);
    if (e.weaponLeft > 0) colors.push(e.weaponKind === 1 ? PALETTES.Loi.spark : PALETTES.pure.main);
    if (e.atkLeft > 0 || e.fireLeft > 0) colors.push(PALETTES.Hoa.spark);
    if (e.defLeft > 0) colors.push(PALETTES.Tho.spark);
    if (e.anchorTime > 0) colors.push(PALETTES['Không gian'].spark);
    if (colors.length === 0) return;
    this.auraAcc += dt * 22 * this.vfx.density;
    while (this.auraAcc >= 1) {
      this.auraAcc -= 1;
      const color = colors[Math.floor(Math.random() * colors.length)];
      const a = Math.random() * 6.28;
      this.vfx.emit(Puff.Spark, x + Math.cos(a) * 0.5, y + 0.1 + Math.random() * 1.2, z + Math.sin(a) * 0.5, -Math.sin(a) * 1.4, 1, Math.cos(a) * 1.4, { life: 0.5, size0: 0.03, size1: 0.012, color, glow: 2.4, drag: 0.6, stretch: 5 });
    }
    if (e.anchorTime > 0) this.vfx.rune(e.anchorX, this.ground(e.anchorX, e.anchorZ, e.anchorY + 0.5) + 0.07, e.anchorZ, UP, 0.9, PALETTES['Không gian'].main, 1, this.time, 0.8);
  }

  // --------------------------------------------------------------------------- minions

  /** Call every frame for every living minion; one that is not drawn disappears. */
  drawMinion(id: string, spell: SpellRule, x: number, y: number, z: number, yaw: number | null, dt: number): void {
    let m = this.minions.get(id);
    if (!m) {
      m = this.buildMinion(spell);
      this.minions.set(id, m);
      this.group.add(m.group);
      m.group.position.set(x, y, z);
      this.burst(x, y + 0.6, z, 1.4, spell);
    }
    m.seen = true;
    const g = m.group;
    const dx = x - g.position.x;
    const dz = z - g.position.z;
    const moved = Math.hypot(dx, dz);
    const heading = yaw ?? (moved > 0.01 ? Math.atan2(dx, dz) : g.rotation.y);
    const turn = Math.atan2(Math.sin(heading - g.rotation.y), Math.cos(heading - g.rotation.y));
    g.rotation.y += turn * Math.min(1, dt * 10);
    m.walk += moved * 2.6;
    const swing = Math.min(1, moved / Math.max(dt, 1e-4) / 2);
    m.legs.forEach((leg, i) => (leg.rotation.x = Math.sin(m.walk + i * Math.PI) * 0.6 * swing));
    g.position.set(x, y + (m.legs.length ? 0 : 0.35 + Math.sin(this.time * 2.2) * 0.15), z);
    const pal = paletteOf(spell);
    if (Math.random() < dt * 10 * this.vfx.density) {
      const h = spell.summon!.height;
      this.vfx.emit(Puff.Flame, x + rnd(h * 0.2), y + h * (0.3 + Math.random() * 0.6), z + rnd(h * 0.2), 0, 0.6, 0, { life: 0.5, size0: 0.1 + h * 0.05, size1: 0.05, color: pal.main, glow: 1.2, rise: 1 });
    }
  }

  private material(color: number, glow = 0): THREE.MeshStandardMaterial {
    const key = color + glow * 0x1000000;
    let mat = this.minionMats.get(key);
    if (!mat) {
      mat = new THREE.MeshStandardMaterial({ color, roughness: 0.75, flatShading: true, emissive: glow ? color : 0, emissiveIntensity: glow });
      this.minionMats.set(key, mat);
    }
    return mat;
  }

  /** Simple bodies made of boxes and faceted balls, one unit tall and scaled to the summon's height. */
  private buildMinion(spell: SpellRule): MinionView {
    const group = new THREE.Group();
    const legs: THREE.Object3D[] = [];
    const part = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number, parent: THREE.Object3D = group) => {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, y, z);
      mesh.scale.set(sx, sy, sz);
      mesh.castShadow = true;
      parent.add(mesh);
    };
    const limb = (mat: THREE.Material, x: number, y: number, z: number, w: number, len: number) => {
      const pivot = new THREE.Object3D();
      pivot.position.set(x, y, z);
      group.add(pivot);
      part(this.box, mat, 0, -len / 2, 0, w, len, w, pivot);
      legs.push(pivot);
    };
    switch (spell.id) {
      case 'trieu_hoi_linh_thu': {
        const fur = this.material(0x8a7bff, 0.08);
        part(this.box, fur, 0, 0.62, 0, 0.32, 0.34, 0.95);
        part(this.ball, fur, 0, 0.86, 0.62, 0.4, 0.38, 0.5);
        part(this.box, fur, 0, 0.8, 0.9, 0.16, 0.14, 0.24);
        part(this.box, fur, 0, 0.8, -0.65, 0.1, 0.1, 0.5);
        for (const [x, z] of [[-0.12, 0.35], [0.12, 0.35], [0.12, -0.35], [-0.12, -0.35]]) limb(fur, x, 0.5, z, 0.1, 0.5);
        break;
      }
      case 'trieu_hoi_ho_ve_nguyen_to': {
        const stone = this.material(0x4b4468);
        const core = this.material(0xa98bff, 2.2);
        part(this.ball, core, 0, 0.55, 0, 0.26, 0.26, 0.26);
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * 6.28;
          part(this.ball, stone, Math.cos(a) * 0.24, 0.55 + (i % 2 ? 0.14 : -0.14), Math.sin(a) * 0.24, 0.2, 0.32, 0.2);
        }
        part(this.ball, stone, 0, 0.92, 0, 0.2, 0.18, 0.2);
        break;
      }
      case 'trieu_hoi_dau_lau_nguyen_to': {
        const bone = this.material(0xd9d2bd);
        const eye = this.material(0xb45cff, 3);
        part(this.ball, bone, 0, 0.62, 0, 0.72, 0.66, 0.78);
        part(this.box, bone, 0, 0.26, 0.14, 0.4, 0.14, 0.4);
        part(this.ball, eye, -0.16, 0.6, 0.33, 0.17, 0.17, 0.12);
        part(this.ball, eye, 0.16, 0.6, 0.33, 0.17, 0.17, 0.12);
        break;
      }
      default: {
        const golem = spell.id === 'thach_tuong_ho_the';
        const mat = this.material(golem ? 0x6e5c48 : spell.id === 'goi_xac_song' ? 0x6f8f5c : 0xcfc9b4);
        const eye = this.material(golem ? 0xffa63a : 0x6dff8a, 3);
        const w = golem ? 1.7 : 1;
        part(golem ? this.ball : this.box, mat, 0, 0.64, 0, 0.24 * w, golem ? 0.46 : 0.38, 0.16 * w);
        part(this.ball, mat, 0, 0.9, 0.02, golem ? 0.22 : 0.17, 0.2, golem ? 0.22 : 0.18);
        part(this.box, eye, 0, 0.91, 0.1, 0.1, 0.025, 0.03);
        limb(mat, -0.07 * w, 0.47, 0, 0.07 * w, 0.47);
        limb(mat, 0.07 * w, 0.47, 0, 0.07 * w, 0.47);
        limb(mat, 0.17 * w, 0.77, 0, 0.06 * w, 0.4);
        limb(mat, -0.17 * w, 0.77, 0, 0.06 * w, 0.4);
      }
    }
    group.scale.setScalar(spell.summon!.height);
    return { group, legs, walk: Math.random() * 6, seen: true };
  }

  /** Forgets everything (left play mode). */
  clear(): void {
    this.areas.clear();
    this.stunned.clear();
    this.rocks.clear();
    this.spikes.clear();
    this.shield.visible = false;
  }
}
