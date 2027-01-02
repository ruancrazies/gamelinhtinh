/**
 * Stand-in monster bodies for species without a model of their own (see `creatures.ts`), picked from the monster's "Chủng loại" and tinted by its "Hệ".
 * Rounded low-poly anatomy (capsules, ellipsoids, jointed legs) instead of plain boxes, scaled to the
 * "Chiều cao" column. Still placeholder art until real models exist, but readable at a glance:
 * quadruped beasts, many-legged insects, walking trees, elementals, serpents / drakes, humanoids.
 */
import * as THREE from 'three';
import type { MonsterDef } from '@shared/gameData';
import { monsterBodyMetrics, type MonsterBodyPlan } from '@shared/monsterMetrics';
import { Humanoid } from '../Humanoid';
import type { MonsterPose } from './pose';

type Plan = MonsterBodyPlan;

const ELEMENT_COLOR: Record<string, number> = {
  'Hỏa': 0xd8552a,
  'Thủy': 0x3a8fd6,
  'Lôi': 0xe6d23a,
  'Phong': 0x8fd6a0,
  'Thổ': 0x8a6a42,
  'Tử Linh': 0x6a5a7a,
  'Biến Hình': 0xb070c0,
  'Cường Hóa': 0xc04040,
  'Không gian': 0x3a2a6a,
  'Trị liệu': 0x90e0a0,
  'Triệu hồi': 0xa08050,
};

const CATEGORY_COLOR: Record<string, number> = {
  'Thú quái': 0x6e5a46,
  'Trùng quái': 0x3e4a30,
  'Thực quái': 0x4a7a3a,
  'Bất tử hoang dã': 0xcfc8b0,
  'Nguyên tố quái': 0x9aa0b0,
  'Thủy quái': 0x2f6a8a,
  'Long thú': 0x4a6a4a,
  'Cự thú': 0x8a8070,
  'Ma quái': 0x8a2a2a,
  'Yêu quái': 0xc0a080,
  'Á nhân hoang dã': 0x7a8a5a,
};

const tone = (c: number, dl: number, ds = 0) => new THREE.Color(c).offsetHSL(0, ds, dl).getHex();

export class PlanBody {
  readonly group = new THREE.Group();
  /** Rotated for lean / fall animations. */
  readonly root = new THREE.Group();
  readonly height: number;
  readonly plan: Plan;
  private readonly mats: THREE.MeshStandardMaterial[] = [];
  private readonly geos: THREE.BufferGeometry[] = [];
  /** Hip joints (swing) and their lower segments (bend). */
  private readonly legs: Array<{ hip: THREE.Object3D; knee: THREE.Object3D | null; phase: number; hip0?: number; knee0?: number }> = [];
  private readonly wings: THREE.Object3D[] = [];
  private readonly segments: THREE.Object3D[] = [];
  private readonly tail: THREE.Object3D[] = [];
  private head: THREE.Object3D | null = null;
  private readonly orbit = new THREE.Group();
  private aura: THREE.Mesh | null = null;
  private humanoid: Humanoid | null = null;

  constructor(def: MonsterDef, scale = 1) {
    const metrics = monsterBodyMetrics(def, scale);
    const catColor = CATEGORY_COLOR[def.category] ?? 0x6e5a46;
    this.plan = metrics.plan;
    this.height = metrics.height;
    const elem = ELEMENT_COLOR[def.element];
    // Body colour: category base, nudged toward the element colour so a fire wolf looks warmer than a plain one.
    const base = this.plan === 'elemental' ? elem ?? catColor : elem ? new THREE.Color(catColor).lerp(new THREE.Color(elem), 0.25).getHex() : catColor;
    const accent = elem ?? tone(base, -0.15);
    this.group.add(this.root);
    switch (this.plan) {
      case 'beast':
        this.buildBeast(def, base, accent);
        break;
      case 'insect':
        this.buildInsect(def, base, accent);
        break;
      case 'plant':
        this.buildPlant(base, accent);
        break;
      case 'elemental':
        this.buildElemental(base);
        break;
      case 'serpent':
        this.buildSerpent(base, accent, def.category === 'Long thú', def.category === 'Thủy quái');
        break;
      default:
        this.buildHumanoid(def, base, accent);
    }
    if (!this.humanoid) this.root.scale.setScalar(this.height);
  }

  private mat(color: number, opts: { rough?: number; metal?: number; emissive?: number; transparent?: number } = {}): THREE.MeshStandardMaterial {
    const m = new THREE.MeshStandardMaterial({
      color,
      roughness: opts.rough ?? 0.78,
      metalness: opts.metal ?? 0.04,
      emissive: opts.emissive ?? 0,
      emissiveIntensity: opts.emissive ? 0.9 : 1,
      transparent: opts.transparent !== undefined,
      opacity: opts.transparent ?? 1,
      side: opts.transparent !== undefined ? THREE.DoubleSide : THREE.FrontSide,
      depthWrite: opts.transparent === undefined,
    });
    this.mats.push(m);
    return m;
  }

  private add(geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = this.root): THREE.Mesh {
    this.geos.push(geo);
    const o = new THREE.Mesh(geo, m);
    o.position.set(x, y, z);
    o.castShadow = true;
    parent.add(o);
    return o;
  }

  private ellipsoid(rx: number, ry: number, rz: number, seg = 14): THREE.SphereGeometry {
    const g = new THREE.SphereGeometry(1, seg, Math.max(6, Math.round(seg * 0.7)));
    g.scale(rx, ry, rz);
    return g;
  }

  private eyes(parent: THREE.Object3D, x: number, y: number, z: number, r: number, glow?: number): void {
    const m = glow !== undefined ? this.mat(0x000000, { emissive: glow, rough: 0.3 }) : this.mat(0x15100c, { rough: 0.15, metal: 0.2 });
    for (const s of [-1, 1]) this.add(new THREE.SphereGeometry(r, 8, 6), m, s * x, y, z, parent);
  }

  /** Two-segment leg hanging from `hip` (y = hip height). Returns the hip joint. */
  private leg(x: number, hipY: number, z: number, upper: number, lower: number, r: number, m: THREE.Material, paw: THREE.Material, phase: number, backKnee = false): void {
    const hip = new THREE.Group();
    hip.position.set(x, hipY, z);
    this.add(new THREE.CapsuleGeometry(r, upper, 3, 8), m, 0, -upper / 2, 0, hip);
    const knee = new THREE.Group();
    knee.position.y = -upper;
    hip.add(knee);
    this.add(new THREE.CapsuleGeometry(r * 0.75, lower, 3, 8), m, 0, -lower / 2, 0, knee);
    this.add(this.ellipsoid(r * 1.1, r * 0.6, r * 1.6, 8), paw, 0, -lower - r * 0.2, r * 0.6, knee);
    knee.rotation.x = backKnee ? -0.35 : 0.3;
    hip.rotation.x = backKnee ? 0.25 : -0.15;
    this.root.add(hip);
    this.legs.push({ hip, knee, phase, hip0: hip.rotation.x, knee0: knee.rotation.x });
  }

  // ------------------------------------------------------------------------------ body plans (height 1)

  private buildBeast(def: MonsterDef, base: number, accent: number): void {
    const fur = this.mat(base, { rough: 0.95 });
    const belly = this.mat(tone(base, 0.12, -0.1), { rough: 0.95 });
    const dark = this.mat(tone(base, -0.18), { rough: 0.9 });
    const horn = this.mat(0xe8dcc0, { rough: 0.5 });
    const heavy = /bear|gấu|boar|lợn|behemoth/i.test(def.id + def.nameVi);
    const w = heavy ? 1.3 : 0.8;
    // torso: deep chest, slimmer waist, haunch (canine / feline build unless heavy)
    this.add(this.ellipsoid(0.22 * w, 0.24 * w + 0.02, 0.3), fur, 0, 0.64, 0.22);
    this.add(this.ellipsoid(0.19 * w, 0.18 * w + 0.02, 0.36), fur, 0, 0.62, -0.08);
    this.add(this.ellipsoid(0.2 * w, 0.2 * w + 0.02, 0.22), fur, 0, 0.63, -0.36);
    this.add(this.ellipsoid(0.15 * w, 0.08, 0.36), belly, 0, 0.5, 0);
    // neck + head
    const head = new THREE.Group();
    head.position.set(0, 0.8, 0.5);
    this.root.add(head);
    this.head = head;
    this.add(this.ellipsoid(0.13 * w, 0.15, 0.16), fur, 0, -0.07, -0.08, head).rotation.x = 0.6;
    this.add(this.ellipsoid(0.13 * w, 0.12, 0.14), fur, 0, 0.02, 0.05, head);
    const muzzle = this.add(new THREE.CylinderGeometry(0.045, 0.075, heavy ? 0.16 : 0.24, 10), belly, 0, -0.03, heavy ? 0.19 : 0.23, head);
    muzzle.rotation.x = Math.PI / 2;
    this.add(new THREE.SphereGeometry(0.03, 8, 6), dark, 0, -0.005, heavy ? 0.28 : 0.35, head);
    this.eyes(head, 0.065, 0.06, 0.13, 0.022, ELEMENT_COLOR[def.element] && def.tier >= 3 ? ELEMENT_COLOR[def.element] : undefined);
    for (const s of [-1, 1]) {
      const ear = this.add(new THREE.ConeGeometry(heavy ? 0.045 : 0.035, heavy ? 0.08 : 0.14, 6), dark, s * 0.07, heavy ? 0.12 : 0.15, -0.02, head);
      ear.rotation.z = -s * 0.3;
    }
    if (/boar|lợn|chimera|behemoth/i.test(def.id + def.nameVi)) {
      for (const s of [-1, 1]) this.add(new THREE.ConeGeometry(0.02, 0.12, 6), horn, s * 0.06, -0.05, 0.26, head).rotation.x = -1.1;
    }
    if (/behemoth|chimera|cerberus/i.test(def.id)) {
      for (const s of [-1, 1]) this.add(new THREE.ConeGeometry(0.035, 0.22, 8), horn, s * 0.09, 0.17, -0.02, head).rotation.set(-0.6, 0, -s * 0.5);
    }
    // legs
    const legUp = heavy ? 0.2 : 0.23;
    const legLo = heavy ? 0.19 : 0.22;
    this.leg(-0.13 * w, 0.52, 0.28, legUp, legLo, 0.055 * w, fur, dark, 0);
    this.leg(0.13 * w, 0.52, 0.28, legUp, legLo, 0.055 * w, fur, dark, Math.PI);
    this.leg(-0.13 * w, 0.52, -0.36, legUp, legLo, 0.06 * w, fur, dark, Math.PI, true);
    this.leg(0.13 * w, 0.52, -0.36, legUp, legLo, 0.06 * w, fur, dark, 0, true);
    // tail
    let parent: THREE.Object3D = this.root;
    let y = 0.66;
    let z = -0.55;
    for (let i = 0; i < 4; i++) {
      const seg = new THREE.Group();
      seg.position.set(0, y, z);
      seg.rotation.x = i === 0 ? 0.9 : 0.25;
      parent.add(seg);
      this.add(new THREE.CapsuleGeometry(0.035 * (1 - i * 0.18) * w, 0.09, 3, 6), i === 3 ? dark : fur, 0, 0, -0.06, seg).rotation.x = Math.PI / 2;
      this.tail.push(seg);
      parent = seg;
      y = 0;
      z = -0.12;
    }
    void accent;
  }

  private buildInsect(def: MonsterDef, base: number, accent: number): void {
    const shell = this.mat(base, { rough: 0.35, metal: 0.25 });
    const dark = this.mat(tone(base, -0.2), { rough: 0.4, metal: 0.2 });
    const band = this.mat(/bee|ong/i.test(def.id + def.nameVi) ? 0xe0b020 : accent, { rough: 0.5 });
    const flier = /bee|ong|wasp/i.test(def.id + def.nameVi);
    const lift = flier ? 0.35 : 0;
    // abdomen with stripes, thorax, head
    const abd = this.add(this.ellipsoid(0.26, 0.2, 0.36, 16), shell, 0, 0.45 + lift, -0.38);
    abd.rotation.x = -0.15;
    for (let i = 0; i < 3; i++) this.add(new THREE.TorusGeometry(0.22 - i * 0.03, 0.025, 6, 18), band, 0, 0.46 + lift, -0.28 - i * 0.13);
    this.add(this.ellipsoid(0.16, 0.14, 0.18), dark, 0, 0.46 + lift, 0.02);
    const head = new THREE.Group();
    head.position.set(0, 0.48 + lift, 0.22);
    this.root.add(head);
    this.head = head;
    this.add(this.ellipsoid(0.11, 0.1, 0.1), dark, 0, 0, 0, head);
    const eyeM = this.mat(0x200808, { rough: 0.1, metal: 0.4 });
    for (const s of [-1, 1]) {
      this.add(this.ellipsoid(0.045, 0.05, 0.04), eyeM, s * 0.07, 0.03, 0.05, head);
      const mand = this.add(new THREE.ConeGeometry(0.018, 0.1, 6), dark, s * 0.04, -0.05, 0.1, head);
      mand.rotation.set(Math.PI / 2, 0, s * 0.5);
      const ant = this.add(new THREE.CylinderGeometry(0.006, 0.006, 0.22, 4), dark, s * 0.04, 0.12, 0.06, head);
      ant.rotation.set(-0.6, 0, -s * 0.35);
    }
    // six jointed legs, splayed sideways
    for (let i = 0; i < 6; i++) {
      const side = i % 2 ? 1 : -1;
      const hip = new THREE.Group();
      hip.position.set(side * 0.12, 0.44 + lift, -0.1 + Math.floor(i / 2) * 0.12);
      hip.rotation.z = side * 1.0;
      this.add(new THREE.CapsuleGeometry(0.018, 0.26, 2, 5), dark, 0, -0.13, 0, hip);
      const knee = new THREE.Group();
      knee.position.y = -0.27;
      knee.rotation.z = -side * 1.7;
      hip.add(knee);
      this.add(new THREE.CapsuleGeometry(0.014, 0.34, 2, 5), dark, 0, -0.17, 0, knee);
      this.root.add(hip);
      this.legs.push({ hip, knee: null, phase: (i % 3) * 2.1 + (side > 0 ? Math.PI : 0) });
    }
    if (flier) {
      const wingM = this.mat(0xdff4ff, { transparent: 0.35, rough: 0.1 });
      for (const s of [-1, 1]) {
        const wing = new THREE.Group();
        wing.position.set(s * 0.08, 0.6 + lift, -0.02);
        const shape = this.add(this.ellipsoid(0.3, 0.01, 0.12, 10), wingM, s * 0.3, 0, -0.06, wing);
        shape.castShadow = false;
        this.root.add(wing);
        this.wings.push(wing);
      }
    }
  }

  private buildPlant(base: number, accent: number): void {
    const bark = this.mat(0x5a4030, { rough: 1 });
    const barkDark = this.mat(0x3e2c20, { rough: 1 });
    const leaf = this.mat(base, { rough: 0.9 });
    const leaf2 = this.mat(tone(base, 0.08), { rough: 0.9 });
    const bloom = this.mat(accent, { rough: 0.6 });
    // tapered trunk with roots
    this.add(new THREE.CylinderGeometry(0.1, 0.17, 0.62, 10), bark, 0, 0.33, 0);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const root = this.add(new THREE.ConeGeometry(0.05, 0.28, 6), barkDark, Math.sin(a) * 0.15, 0.07, Math.cos(a) * 0.15);
      root.rotation.set(Math.cos(a) * 1.2, 0, -Math.sin(a) * 1.2);
    }
    // face: hollow glowing eyes and a mouth
    const glow = this.mat(0x000000, { emissive: 0xc8ff6a });
    for (const s of [-1, 1]) this.add(new THREE.SphereGeometry(0.025, 8, 6), glow, s * 0.05, 0.46, 0.11);
    this.add(this.ellipsoid(0.05, 0.02, 0.02), barkDark, 0, 0.38, 0.13);
    // crown: clustered blobs
    const crown = [
      [0, 0.86, 0, 0.3],
      [0.18, 0.78, 0.05, 0.2],
      [-0.17, 0.8, -0.04, 0.21],
      [0.02, 0.8, 0.18, 0.18],
      [-0.03, 1.02, -0.05, 0.17],
    ];
    crown.forEach(([x, y, z, r], i) => this.add(new THREE.IcosahedronGeometry(r, 1), i % 2 ? leaf2 : leaf, x, y, z));
    for (let i = 0; i < 4; i++) this.add(new THREE.SphereGeometry(0.035, 8, 6), bloom, Math.sin(i * 1.7) * 0.22, 0.85 + (i % 2) * 0.12, Math.cos(i * 1.7) * 0.22);
    // branch arms
    for (const side of [-1, 1]) {
      const arm = new THREE.Group();
      arm.position.set(side * 0.1, 0.55, 0);
      arm.rotation.z = side * -0.9;
      this.add(new THREE.CylinderGeometry(0.025, 0.045, 0.32, 6), bark, 0, -0.16, 0, arm);
      for (const t of [-0.4, 0, 0.4]) {
        const twig = this.add(new THREE.ConeGeometry(0.012, 0.1, 4), barkDark, 0, -0.35, 0, arm);
        twig.rotation.z = t;
      }
      this.root.add(arm);
      this.legs.push({ hip: arm, knee: null, phase: side > 0 ? 0 : Math.PI });
    }
  }

  private buildElemental(color: number): void {
    const core = this.mat(color, { emissive: color, rough: 0.25 });
    const shell = this.mat(tone(color, -0.2), { rough: 0.5, metal: 0.3 });
    this.add(new THREE.IcosahedronGeometry(0.26, 2), core, 0, 0.55, 0);
    // jagged crust plates around the core
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      const p = this.add(new THREE.OctahedronGeometry(0.11, 0), shell, Math.cos(a) * 0.24, 0.55 + Math.sin(i * 2.3) * 0.14, Math.sin(a) * 0.24);
      p.rotation.set(a, i, a * 0.5);
      p.scale.set(1, 1.6, 0.5);
    }
    // translucent aura
    const auraM = this.mat(color, { emissive: color, transparent: 0.18, rough: 0.2 });
    this.aura = this.add(new THREE.SphereGeometry(0.42, 18, 12), auraM, 0, 0.55, 0);
    this.aura.castShadow = false;
    this.orbit.position.y = 0.55;
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      this.add(new THREE.TetrahedronGeometry(0.07, 0), core, Math.cos(a) * 0.55, Math.sin(i * 1.9) * 0.18, Math.sin(a) * 0.55, this.orbit);
    }
    this.root.add(this.orbit);
  }

  private buildSerpent(base: number, accent: number, drake: boolean, aquatic: boolean): void {
    const skin = this.mat(base, { rough: 0.55, metal: 0.1 });
    const belly = this.mat(tone(base, 0.18, -0.15), { rough: 0.7 });
    const spine = this.mat(accent, { rough: 0.5 });
    const n = 10;
    for (let i = 0; i < n; i++) {
      const r = 0.15 * (1 - i / (n + 3));
      const seg = new THREE.Group();
      seg.position.set(0, 0.22, -i * 0.17);
      this.add(this.ellipsoid(r, r * 0.9, r * 1.25, 12), skin, 0, 0, 0, seg);
      this.add(this.ellipsoid(r * 0.8, r * 0.5, r * 1.1, 10), belly, 0, -r * 0.45, 0, seg);
      if (i % 2 === 0) this.add(new THREE.ConeGeometry(r * 0.35, r * 0.8, 5), spine, 0, r * 0.95, 0, seg);
      this.root.add(seg);
      this.segments.push(seg);
    }
    // head with jaw, eyes, horns / fins
    const head = new THREE.Group();
    head.position.set(0, 0.36, 0.18);
    this.root.add(head);
    this.head = head;
    this.add(this.ellipsoid(0.11, 0.08, 0.17), skin, 0, 0, 0, head);
    this.add(this.ellipsoid(0.09, 0.035, 0.14), belly, 0, -0.06, 0.03, head);
    this.eyes(head, 0.07, 0.04, 0.07, 0.02, drake ? 0xffb030 : 0xd8ff60);
    if (drake) {
      const horn = this.mat(0xe8dcc0, { rough: 0.5 });
      for (const s of [-1, 1]) this.add(new THREE.ConeGeometry(0.025, 0.18, 6), horn, s * 0.06, 0.08, -0.1, head).rotation.x = -1.0;
    }
    if (aquatic) {
      const fin = this.mat(accent, { transparent: 0.8, rough: 0.4 });
      for (const s of [-1, 1]) {
        const f = this.add(this.ellipsoid(0.12, 0.01, 0.07, 8), fin, s * 0.13, 0.02, -0.06, head);
        f.rotation.z = s * 0.4;
      }
    }
    if (drake) {
      const membrane = this.mat(accent, { transparent: 0.85, rough: 0.6 });
      const bone = this.mat(tone(base, -0.15), { rough: 0.6 });
      for (const side of [-1, 1]) {
        const wing = new THREE.Group();
        wing.position.set(side * 0.12, 0.34, -0.25);
        const shape = new THREE.Shape();
        shape.moveTo(0, 0);
        shape.lineTo(0.75, 0.15);
        shape.lineTo(0.6, -0.15);
        shape.lineTo(0.42, -0.08);
        shape.lineTo(0.28, -0.22);
        shape.lineTo(0.12, -0.12);
        shape.lineTo(0, -0.18);
        const geo = new THREE.ShapeGeometry(shape);
        geo.rotateX(-Math.PI / 2);
        if (side < 0) geo.scale(-1, 1, 1);
        this.add(geo, membrane, 0, 0, 0, wing);
        this.add(new THREE.CylinderGeometry(0.012, 0.02, 0.76, 5), bone, side * 0.37, 0.01, -0.07, wing).rotation.z = Math.PI / 2;
        this.root.add(wing);
        this.wings.push(wing);
      }
    }
  }

  private buildHumanoid(def: MonsterDef, base: number, accent: number): void {
    const undead = def.category === 'Bất tử hoang dã';
    const demon = def.category === 'Ma quái';
    const brute = def.category === 'Cự thú' || /ogre|cyclops|giant|khổng lồ/i.test(def.id + def.nameVi);
    const glow = undead ? ELEMENT_COLOR[def.element] ?? 0x7fd0ff : demon ? 0xff5020 : def.tier >= 4 ? accent : undefined;
    const h = new Humanoid(
      this.height,
      {
        skin: undead ? 0xd8d0bc : tone(base, 0.12),
        shirt: accent,
        pants: tone(base, -0.2),
        hair: undead ? 0x3a3530 : tone(accent, -0.25),
      },
      { bulk: brute ? 1.35 : 1, undead, eyeGlow: glow, leather: tone(base, -0.3) },
    );
    this.humanoid = h;
    const hornM = this.mat(0x2a2020, { rough: 0.5 });
    if (demon || def.category === 'Cự thú') {
      for (const side of [-1, 1]) {
        const o = this.add(new THREE.ConeGeometry(0.035, 0.2, 8), hornM, side * 0.07, 1.76, 0, h.body);
        o.rotation.z = -side * 0.45;
      }
    }
    if (demon) {
      // tail
      const t = this.add(new THREE.CylinderGeometry(0.01, 0.03, 0.6, 6), this.mat(tone(base, -0.1)), 0, 0.82, -0.25, h.body);
      t.rotation.x = 0.9;
    }
    if (/cyclops|một mắt/i.test(def.id + def.nameVi)) {
      this.add(new THREE.SphereGeometry(0.05, 10, 8), this.mat(0xfff0c0, { emissive: 0x806020 }), 0, 1.67, 0.1, h.body);
    }
    this.root.add(h.group);
  }

  // ------------------------------------------------------------------------------ animation

  /** Moves the body for the AI state. `dt` = 0 freezes it (hit stop). */
  pose(p: MonsterPose): void {
    const { state, time, duration, dt, now } = p;
    const u = Math.min(1, time / Math.max(0.01, duration));
    const frozen = dt <= 0;
    if (state !== 'dead' && state !== 'knockdown' && state !== 'flinch') this.setLean(0);
    if (state !== 'windup' && state !== 'recover') this.windup(0);
    switch (state) {
      case 'dead':
        if (!frozen) this.setLean((-Math.PI / 2) * Math.min(1, time / 0.35));
        return;
      case 'knockdown': {
        const rise = time > duration - 0.45 ? (time - (duration - 0.45)) / 0.45 : 0;
        if (!frozen) this.setLean((-Math.PI / 2) * Math.min(1, time / 0.22) * (1 - Math.min(1, rise)));
        return;
      }
      case 'flinch':
        if (!frozen) this.setLean(-0.35 * Math.sin(Math.PI * u));
        return;
      case 'hidden':
        this.animate(dt, 0, 0, now);
        return;
      case 'windup':
        if (!frozen) this.windup(u);
        this.animate(dt, p.phase, 0, now);
        return;
      case 'dash':
        this.animate(dt, p.phase, 1, 0);
        return;
      case 'recover':
        if (!frozen) this.windup((1 - u) * 0.3);
        this.animate(dt, p.phase, 0, now);
        return;
      default:
        this.animate(dt, p.phase, p.moving ? 1 : 0, now);
    }
  }

  /** Walk cycle: `amount` 0..1. */
  private animate(dt: number, phase: number, amount: number, now: number): void {
    if (this.humanoid) {
      // the phase advances at this rate, see MonsterManager
      this.humanoid.setWalk(phase, amount, 4 / Math.max(0.6, Math.sqrt(this.humanoid.height)));
      return;
    }
    for (const l of this.legs) {
      const s = Math.sin(phase + l.phase);
      if (this.plan === 'plant') {
        l.hip.rotation.x = Math.sin(now * 1.6 + l.phase) * 0.25 + s * 0.3 * amount;
      } else if (this.plan === 'insect') {
        l.hip.rotation.y = s * 0.35 * amount;
      } else {
        l.hip.rotation.x = (l.hip0 ?? 0) + s * 0.55 * amount;
        if (l.knee) l.knee.rotation.x = (l.knee0 ?? 0) + Math.max(0, -s) * 0.5 * amount * Math.sign(l.knee0 || 1);
      }
    }
    this.tail.forEach((t, i) => (t.rotation.y = Math.sin(now * 3 + i * 0.7) * 0.25));
    this.segments.forEach((seg, i) => {
      seg.position.x = Math.sin(now * 3 + i * 0.7) * 0.07 * (0.35 + amount);
    });
    for (const [i, w] of this.wings.entries()) {
      const side = i % 2 ? 1 : -1;
      const speed = this.plan === 'insect' ? 40 : 3;
      w.rotation.z = side * (0.25 + Math.sin(now * speed) * (this.plan === 'insect' ? 0.5 : 0.35));
    }
    if (this.head) this.head.rotation.y = Math.sin(now * 0.7) * 0.15 * (1 - amount);
    if (this.plan === 'elemental') {
      this.orbit.rotation.y += dt * 2.2;
      this.root.position.y = (Math.sin(now * 2) * 0.06 + 0.12) * this.height;
      if (this.aura) this.aura.scale.setScalar(1 + Math.sin(now * 3) * 0.06);
    }
  }

  /** Raises the arm / rears up during a wind-up (0..1). */
  private windup(u: number): void {
    if (this.humanoid) {
      this.humanoid.armR.rotation.x = -2.4 * u;
      this.humanoid.body.rotation.x = -0.12 * u;
    } else {
      this.root.rotation.x = -0.25 * u;
      if (this.head) this.head.rotation.x = -0.4 * u;
    }
  }

  /** Lean / fall angle around X (radians). */
  private setLean(rad: number): void {
    if (this.humanoid) this.humanoid.body.rotation.x = rad;
    else this.root.rotation.x = rad;
  }

  /** Arbitrary emissive hit flash (0..1 intensity with linear RGB tint). Zero allocations, per-instance materials. */
  setFlashColor(v: number, r: number, g: number, b: number): void {
    this.humanoid?.setFlashColor(v, r, g, b);
    for (const m of this.mats) {
      if (m.userData.glow === undefined) m.userData.glow = m.emissive.getHex();
      if (v > 0.01) m.emissive.setRGB(v * r, v * g, v * b);
      else m.emissive.setHex(m.userData.glow as number);
    }
  }

  dispose(): void {
    this.humanoid?.dispose();
    for (const m of this.mats) m.dispose();
    for (const g of this.geos) g.dispose();
  }
}
