/**
 * Milestone 4: Hand-Composed Hero Landmarks & District Centerpieces:
 * Castle Keep + Unfinished Scaffolding Wing + 3 Beanstalk Vines, 12m Angel Statue + Mana Crystal,
 * 7 Clock/Bell Towers, Curved Glass Hall, Roundabout Fountain, Vault Bank, Guild Hall, Guard Barracks,
 * Dwarf Smithy, Duel Arena, East Harbor Piers & Crane, West Windmill, South Gate Arch,
 * Rotunda Gazebo, Parterre Flower Garden, Fountain Lake Jets (up to 25m), and Build Plots.
 */
import * as THREE from 'three';
import { PALETTE } from '@shared/constants';
import type { LandmarkSpec, PlotSpec } from '@shared/types';
import type { TextureSet } from '../textures/PainterlyTextures';
import { mergeStaticSubtree } from './StaticMeshBatcher';

function makeSignTexture(title: string, bg = '#6b4827', fg = '#fff2d0'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 96;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 96);
  ctx.strokeStyle = '#d4aa6a';
  ctx.lineWidth = 6;
  ctx.strokeRect(4, 4, 248, 88);
  ctx.fillStyle = fg;
  ctx.font = 'bold 24px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, 128, 48, 226);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class Landmarks {
  public readonly group = new THREE.Group();
  private readonly glowMaterials: THREE.MeshStandardMaterial[] = [];
  private manaCrystal: THREE.Mesh | null = null;
  private manaLight: THREE.PointLight | null = null;
  private windmillBlades: THREE.Group | null = null;
  private fountainJets: Array<{ mesh: THREE.Mesh; baseH: number; phase: number; speed: number }> = [];
  private forgeFire: THREE.Mesh | null = null;

  constructor(landmarks: LandmarkSpec[], plots: PlotSpec[], textures: TextureSet) {
    for (const lm of landmarks) {
      switch (lm.kind) {
        case 'angel_statue':
          this.buildAngelStatueAndShrine(lm);
          break;
        case 'roundabout_fountain':
          this.buildRoundaboutFountain(lm);
          break;
        case 'castle_keep':
          this.buildCastleKeep(lm, textures);
          break;
        case 'beanstalk':
          this.buildBeanstalkVine(lm);
          break;
        case 'clock_tower':
          this.buildClockTower(lm, textures);
          break;
        case 'glass_hall':
          this.buildGlassHall(lm, textures);
          break;
        case 'vault_bank':
          this.buildVaultBank(lm, textures);
          break;
        case 'guild_hall':
          this.buildGuildHall(lm, textures);
          break;
        case 'guard_barracks':
          this.buildGuardBarracks(lm, textures);
          break;
        case 'smithy':
          this.buildSmithy(lm, textures);
          break;
        case 'duel_arena':
          this.buildDuelArena(lm, textures);
          break;
        case 'east_harbor':
          this.buildEastHarbor(lm, textures);
          break;
        case 'windmill':
          this.buildWindmill(lm, textures);
          break;
        case 'south_gate':
          this.buildSouthGate(lm, textures);
          break;
        case 'rotunda':
          this.buildRotunda(lm);
          break;
        case 'parterre_garden':
          this.buildParterreGarden(lm);
          break;
        case 'fountain_lake':
          this.buildFountainLakeJets(lm);
          break;
      }
    }

    this.buildPlotsAndConstructionSites(plots, textures);

    // Batch all static landmark geometry by material while keeping animated meshes untouched
    const skip = new Set<THREE.Object3D>();
    if (this.manaCrystal) skip.add(this.manaCrystal);
    if (this.windmillBlades) skip.add(this.windmillBlades);
    if (this.forgeFire) skip.add(this.forgeFire);
    for (const j of this.fountainJets) skip.add(j.mesh);
    mergeStaticSubtree(this.group, skip, new Set(this.glowMaterials));
  }

  private buildAngelStatueAndShrine(lm: LandmarkSpec): void {
    const g = new THREE.Group();
    g.position.set(lm.x, lm.y, lm.z);

    const marbleMat = new THREE.MeshStandardMaterial({
      color: 0xf7f2e8,
      roughness: 0.42,
      metalness: 0.05,
    });
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xe6be63,
      roughness: 0.35,
      metalness: 0.55,
    });

    // Stepped octagonal pedestal (total ~3.8m)
    const step1 = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.6, 0.7, 8), marbleMat);
    step1.position.y = 0.35;
    step1.castShadow = true;
    step1.receiveShadow = true;
    const step2 = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.6, 0.8, 8), marbleMat);
    step2.position.y = 1.1;
    step2.castShadow = true;
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(2.0, 2.4, 2.4, 8), marbleMat);
    plinth.position.y = 2.7;
    plinth.castShadow = true;
    g.add(step1, step2, plinth);

    // Tall Winged Angel Figure (~8.5m above pedestal -> ~12.4m total!)
    const robe = new THREE.Mesh(new THREE.ConeGeometry(1.45, 5.4, 12), marbleMat);
    robe.position.y = 6.5;
    robe.castShadow = true;
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.85, 2.2, 10), marbleMat);
    torso.position.y = 8.9;
    torso.castShadow = true;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.56, 12, 10), marbleMat);
    head.position.y = 10.55;
    head.castShadow = true;
    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.08, 8, 24), goldMat);
    halo.position.set(0, 10.8, -0.25);

    // Raised right arm + spear/torch reaching 12.6m
    const armR = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, 2.6, 8), marbleMat);
    armR.position.set(0.95, 10.4, 0.25);
    armR.rotation.z = -0.38;
    armR.castShadow = true;
    const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 5.2, 8), goldMat);
    staff.position.set(1.55, 10.2, 0.35);
    staff.castShadow = true;

    // Sweeping feathered wings (4.8m span each!)
    for (const side of [-1, 1]) {
      const wingUpper = new THREE.Mesh(new THREE.BoxGeometry(4.4, 1.5, 0.28), marbleMat);
      wingUpper.position.set(side * 2.2, 9.8, -0.55);
      wingUpper.rotation.set(0.15, side * -0.25, side * 0.42);
      wingUpper.castShadow = true;
      const wingTip = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.9, 0.22), marbleMat);
      wingTip.position.set(side * 4.2, 11.0, -0.8);
      wingTip.rotation.set(0.15, side * -0.35, side * 0.65);
      wingTip.castShadow = true;
      g.add(wingUpper, wingTip);
    }

    g.add(robe, torso, head, halo, armR, staff);

    // Respawn Shrine (điểm hồi sinh) — Pulsing Mana Crystal on south base altar
    const altar = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.35, 1.0, 8), marbleMat);
    altar.position.set(0, 0.5, 4.3);
    altar.castShadow = true;
    const crystalMat = new THREE.MeshStandardMaterial({
      color: 0x62f2ff,
      emissive: 0x26d0ff,
      emissiveIntensity: 1.5,
      roughness: 0.15,
      metalness: 0.2,
    });
    this.glowMaterials.push(crystalMat);
    this.manaCrystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.72, 0), crystalMat);
    this.manaCrystal.scale.set(0.75, 1.55, 0.75);
    this.manaCrystal.position.set(0, 2.15, 4.3);
    this.manaLight = new THREE.PointLight(0x4ae8ff, 3.5, 18);
    this.manaLight.position.set(0, 2.3, 4.3);

    g.add(altar, this.manaCrystal, this.manaLight);
    this.group.add(g);
  }

  private buildRoundaboutFountain(lm: LandmarkSpec): void {
    const g = new THREE.Group();
    g.position.set(lm.x, lm.y, lm.z);
    const stone = new THREE.MeshStandardMaterial({ color: PALETTE.creamStone, roughness: 0.7 });
    const waterMat = new THREE.MeshStandardMaterial({ color: 0x45b8d4, roughness: 0.2, metalness: 0.1 });

    const basin = new THREE.Mesh(new THREE.CylinderGeometry(4.4, 4.7, 0.85, 24), stone);
    basin.position.y = 0.42;
    basin.castShadow = true;
    basin.receiveShadow = true;
    const pool = new THREE.Mesh(new THREE.CylinderGeometry(4.0, 4.0, 0.2, 24), waterMat);
    pool.position.y = 0.76;
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 1.0, 3.2, 12), stone);
    stem.position.y = 2.1;
    stem.castShadow = true;
    const tier2 = new THREE.Mesh(new THREE.CylinderGeometry(1.9, 1.4, 0.45, 16), stone);
    tier2.position.y = 2.9;
    const finial = new THREE.Mesh(new THREE.ConeGeometry(0.65, 1.8, 10), stone);
    finial.position.y = 4.4;

    // Small animated jet
    const jet = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.5, 2.6, 8),
      new THREE.MeshBasicMaterial({ color: 0xdff7ff, transparent: true, opacity: 0.65 })
    );
    jet.position.y = 5.4;
    this.fountainJets.push({ mesh: jet, baseH: 5.4, phase: 0, speed: 3.1 });

    g.add(basin, pool, stem, tier2, finial, jet);
    this.group.add(g);
  }

  private buildCastleKeep(lm: LandmarkSpec, textures: TextureSet): void {
    const g = new THREE.Group();
    g.position.set(lm.x, lm.y, lm.z);

    const creamMat = new THREE.MeshStandardMaterial({
      map: textures.stoneWall,
      bumpMap: textures.stoneBump,
      bumpScale: 0.08,
      color: 0xf6ecda,
      roughness: 0.76,
    });
    const violetRoofMat = new THREE.MeshStandardMaterial({
      map: textures.roofTiles,
      bumpMap: textures.roofBump,
      bumpScale: 0.09,
      color: 0x8260c4,
      roughness: 0.65,
    });
    const blueRoofMat = new THREE.MeshStandardMaterial({
      map: textures.roofTiles,
      bumpMap: textures.roofBump,
      bumpScale: 0.08,
      color: 0x627799,
      roughness: 0.68,
    });
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xe6be62, roughness: 0.35, metalness: 0.55 });
    const glowWin = new THREE.MeshStandardMaterial({
      color: 0xffe6a3,
      emissive: 0xffbe52,
      emissiveIntensity: 0.35,
    });
    this.glowMaterials.push(glowWin);

    // Main Keep Citadel Hall (centered at z = -15 inside terrace, leaving south forecourt open)
    const hall = new THREE.Mesh(new THREE.BoxGeometry(44, 24, 24), creamMat);
    hall.position.set(0, 12, -16);
    hall.castShadow = true;
    hall.receiveShadow = true;
    g.add(hall);

    const upperKeep = new THREE.Mesh(new THREE.BoxGeometry(24, 16, 18), creamMat);
    upperKeep.position.set(0, 30, -16);
    upperKeep.castShadow = true;
    g.add(upperKeep);

    // Pitched violet roofs over main wings
    const mainRoof = new THREE.Mesh(new THREE.ConeGeometry(18, 12, 4), violetRoofMat);
    mainRoof.rotation.y = Math.PI * 0.25;
    mainRoof.position.set(0, 44, -16);
    mainRoof.castShadow = true;
    g.add(mainRoof);

    // Central 60m Hero Spire!
    const spireShaft = new THREE.Mesh(new THREE.CylinderGeometry(5.2, 6.4, 42, 12), creamMat);
    spireShaft.position.set(0, 26, -16);
    spireShaft.castShadow = true;
    const spireBelfry = new THREE.Mesh(new THREE.CylinderGeometry(4.5, 5.0, 6, 12), creamMat);
    spireBelfry.position.set(0, 49, -16);
    const spireCone = new THREE.Mesh(new THREE.ConeGeometry(5.6, 14, 12), violetRoofMat);
    spireCone.position.set(0, 58, -16);
    spireCone.castShadow = true;
    const finial = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.22, 5.5, 6), goldMat);
    finial.position.set(0, 66.5, -16);
    g.add(spireShaft, spireBelfry, spireCone, finial);

    // Flanking Pointed Turrets (matching bilal-baig-asset.jpg multi-turret silhouette!)
    const turrets = [
      { x: -22, z: -26, r: 4.2, h: 32, roofH: 11, mat: violetRoofMat },
      { x: 22, z: -26, r: 4.2, h: 30, roofH: 10, mat: blueRoofMat },
      { x: -22, z: -4, r: 4.0, h: 28, roofH: 10, mat: violetRoofMat },
      { x: 22, z: -4, r: 3.8, h: 24, roofH: 9, mat: violetRoofMat },
      { x: -11, z: -25, r: 3.6, h: 38, roofH: 12, mat: blueRoofMat },
      { x: 11, z: -25, r: 3.6, h: 40, roofH: 12, mat: violetRoofMat },
      { x: -10, z: -5, r: 3.4, h: 33, roofH: 10, mat: violetRoofMat },
      { x: 10, z: -5, r: 3.4, h: 33, roofH: 10, mat: violetRoofMat },
    ];
    for (const t of turrets) {
      const cyl = new THREE.Mesh(new THREE.CylinderGeometry(t.r * 0.92, t.r, t.h, 12), creamMat);
      cyl.position.set(t.x, t.h * 0.5, t.z);
      cyl.castShadow = true;
      const cone = new THREE.Mesh(new THREE.ConeGeometry(t.r * 1.15, t.roofH, 12), t.mat);
      cone.position.set(t.x, t.h + t.roofH * 0.5, t.z);
      cone.castShadow = true;
      g.add(cyl, cone);
    }

    // Castle South Gatehouse Twin Towers (framing the ramp arrival at z = +54 relative to castle center)
    for (const side of [-1, 1]) {
      const gw = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.6, 16, 10), creamMat);
      gw.position.set(side * 9.5, 8, 52);
      gw.castShadow = true;
      const gr = new THREE.Mesh(new THREE.ConeGeometry(4.0, 7.5, 10), violetRoofMat);
      gr.position.set(side * 9.5, 19.7, 52);
      gr.castShadow = true;
      g.add(gw, gr);
    }
    const gateLintel = new THREE.Mesh(new THREE.BoxGeometry(16, 5, 4), creamMat);
    gateLintel.position.set(0, 11.5, 52);
    gateLintel.castShadow = true;
    g.add(gateLintel);

    // Tall Gothic Glowing Windows across front facade
    for (let wx = -16; wx <= 16; wx += 8) {
      for (const wy of [9, 17, 27]) {
        if (wy === 27 && Math.abs(wx) > 8) continue;
        const win = new THREE.Mesh(new THREE.BoxGeometry(2.0, 4.2, 0.35), glowWin);
        win.position.set(wx, wy, wy === 27 ? -6.9 : -3.9);
        g.add(win);
      }
    }

    // UNFINISHED EAST WING WITH WOODEN SCAFFOLDING (signals player build/manage!)
    const woodMat = new THREE.MeshStandardMaterial({ map: textures.wood, color: 0x9b6637, roughness: 0.88 });
    const unfinishedWall = new THREE.Mesh(new THREE.BoxGeometry(14, 15, 16), creamMat);
    unfinishedWall.position.set(27, 7.5, -14);
    unfinishedWall.castShadow = true;
    g.add(unfinishedWall);

    // Multi-tier wooden scaffolding poles, ledgers, cross braces, and planks
    for (let tier = 0; tier < 4; tier++) {
      const py = 4 + tier * 4.5;
      const plank = new THREE.Mesh(new THREE.BoxGeometry(16, 0.25, 2.2), woodMat);
      plank.position.set(27, py, -4.5);
      plank.castShadow = true;
      const sidePlank = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.25, 18), woodMat);
      sidePlank.position.set(35.2, py, -14);
      sidePlank.castShadow = true;
      g.add(plank, sidePlank);
    }
    for (let px = 20; px <= 35; px += 3.7) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 20, 6), woodMat);
      pole.position.set(px, 10, -3.5);
      pole.castShadow = true;
      g.add(pole);
    }
    for (let pz = -22; pz <= -5; pz += 4.2) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 20, 6), woodMat);
      pole.position.set(36.1, 10, pz);
      pole.castShadow = true;
      g.add(pole);
    }

    this.group.add(g);
  }

  private buildBeanstalkVine(lm: LandmarkSpec): void {
    // Giant fantasy beanstalk vines spiraling into the clouds behind the castle
    const vineMat = new THREE.MeshStandardMaterial({ color: 0x4b9944, roughness: 0.78 });
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x6ec452, roughness: 0.72, side: THREE.DoubleSide });
    const h = lm.height ?? 155;
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 24; i++) {
      const t = i / 24;
      const ang = t * Math.PI * 5 + lm.rotationY;
      const rad = 2.5 + Math.sin(t * Math.PI) * 3.5;
      pts.push(new THREE.Vector3(lm.x + Math.cos(ang) * rad, lm.y + t * h, lm.z + Math.sin(ang) * rad));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 32, 1.5, 8, false), vineMat);
    tube.castShadow = true;
    this.group.add(tube);

    // Giant leafy fronds along vine
    for (let i = 3; i < 22; i += 3) {
      const p = pts[i];
      const leaf = new THREE.Mesh(new THREE.ConeGeometry(3.2, 6.5, 5), leafMat);
      leaf.position.set(p.x, p.y, p.z);
      leaf.rotation.set(0.8, i * 1.1, 0.6);
      this.group.add(leaf);
    }
  }

  private buildClockTower(lm: LandmarkSpec, textures: TextureSet): void {
    const g = new THREE.Group();
    g.position.set(lm.x, lm.y, lm.z);
    g.rotation.y = lm.rotationY;

    const h = lm.height ?? 30;
    const shaftH = h * 0.66;
    const spireH = h * 0.34;
    const stoneMat = new THREE.MeshStandardMaterial({ map: textures.stoneWall, color: PALETTE.creamStone, roughness: 0.84 });
    const roofMat = new THREE.MeshStandardMaterial({
      map: textures.roofTiles,
      color: h > 30 ? 0x684aa0 : 0xc85536,
      roughness: 0.72,
    });
    const dialMat = new THREE.MeshStandardMaterial({
      color: 0xfff8e2,
      emissive: 0xffd17a,
      emissiveIntensity: 0.35,
    });
    this.glowMaterials.push(dialMat);
    const metalMat = new THREE.MeshStandardMaterial({ color: 0x5c6878, metalness: 0.7, roughness: 0.3 });

    const shaft = new THREE.Mesh(new THREE.BoxGeometry(5.6, shaftH, 5.6), stoneMat);
    shaft.position.y = shaftH * 0.5;
    shaft.castShadow = true;
    shaft.receiveShadow = true;

    const belfry = new THREE.Mesh(new THREE.BoxGeometry(6.4, 3.6, 6.4), stoneMat);
    belfry.position.y = shaftH + 1.6;
    belfry.castShadow = true;

    const spire = new THREE.Mesh(new THREE.ConeGeometry(4.4, spireH, 4), roofMat);
    spire.rotation.y = Math.PI * 0.25;
    spire.position.y = shaftH + 3.2 + spireH * 0.5;
    spire.castShadow = true;

    // Lightning rod on peak (Loi)
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.1, 3.2, 6), metalMat);
    rod.position.y = shaftH + 3.2 + spireH + 1.4;

    // Clock dials on 4 sides
    for (const [dx, dz, ry] of [[0, 2.88, 0], [0, -2.88, Math.PI], [2.88, 0, Math.PI / 2], [-2.88, 0, -Math.PI / 2]]) {
      const dial = new THREE.Mesh(new THREE.CylinderGeometry(1.35, 1.35, 0.2, 16), dialMat);
      dial.rotation.x = Math.PI * 0.5;
      dial.rotation.z = ry;
      dial.position.set(dx, shaftH - 2.6, dz);
      g.add(dial);
    }

    g.add(shaft, belfry, spire, rod);
    this.group.add(g);
  }

  private buildGlassHall(lm: LandmarkSpec, textures: TextureSet): void {
    const g = new THREE.Group();
    g.position.set(lm.x, lm.y, lm.z);
    g.rotation.y = lm.rotationY;

    const stoneMat = new THREE.MeshStandardMaterial({ map: textures.stoneWall, color: PALETTE.creamStone, roughness: 0.8 });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x8de1f5,
      emissive: 0x3b8ea8,
      emissiveIntensity: 0.18,
      transparent: true,
      opacity: 0.72,
      roughness: 0.15,
      metalness: 0.1,
    });
    const ironMat = new THREE.MeshStandardMaterial({ color: 0x3f4c59, metalness: 0.65, roughness: 0.4 });

    const base = new THREE.Mesh(new THREE.BoxGeometry(18, 6.5, 24), stoneMat);
    base.position.y = 3.25;
    base.castShadow = true;
    base.receiveShadow = true;

    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(8.5, 8.5, 23, 18, 1, false, 0, Math.PI), glassMat);
    barrel.rotation.z = Math.PI * 0.5;
    barrel.rotation.y = Math.PI * 0.5;
    barrel.position.y = 6.5;

    for (let z = -10; z <= 10; z += 5) {
      const rib = new THREE.Mesh(new THREE.TorusGeometry(8.6, 0.22, 6, 18, Math.PI), ironMat);
      rib.position.set(0, 6.5, z);
      g.add(rib);
    }

    g.add(base, barrel);
    this.group.add(g);
  }

  private buildVaultBank(lm: LandmarkSpec, textures: TextureSet): void {
    const g = new THREE.Group();
    g.position.set(lm.x, lm.y, lm.z);
    g.rotation.y = lm.rotationY;

    const stoneMat = new THREE.MeshStandardMaterial({ map: textures.stoneWall, color: 0xe8dfd0, roughness: 0.75 });
    const domeMat = new THREE.MeshStandardMaterial({ color: 0x497e8c, roughness: 0.5, metalness: 0.2 });
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xe6bf5e, metalness: 0.6, roughness: 0.3 });

    const body = new THREE.Mesh(new THREE.BoxGeometry(22, 11, 24), stoneMat);
    body.position.y = 5.5;
    body.castShadow = true;
    body.receiveShadow = true;

    const dome = new THREE.Mesh(new THREE.SphereGeometry(7.5, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), domeMat);
    dome.position.y = 11;
    dome.castShadow = true;

    // 6 Classical Columns on portico (+Z in local rotated space)
    for (let cx = -8; cx <= 8; cx += 3.2) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.68, 9.5, 10), stoneMat);
      col.position.set(cx, 4.75, 13.0);
      col.castShadow = true;
      g.add(col);
    }
    const pediment = new THREE.Mesh(new THREE.ConeGeometry(13.5, 4.2, 4), stoneMat);
    pediment.rotation.y = Math.PI * 0.25;
    pediment.scale.set(1.2, 1, 0.35);
    pediment.position.set(0, 11.4, 12.8);

    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(5.5, 1.8),
      new THREE.MeshBasicMaterial({ map: makeSignTexture('THE VAULT (KHO ĐỒ)', '#3a4f5e', '#ffe49e') })
    );
    sign.position.set(0, 9.8, 13.8);

    const doorTrim = new THREE.Mesh(new THREE.BoxGeometry(4.2, 5.2, 0.4), goldMat);
    doorTrim.position.set(0, 2.6, 12.1);

    g.add(body, dome, pediment, sign, doorTrim);
    this.group.add(g);
  }

  private buildGuildHall(lm: LandmarkSpec, textures: TextureSet): void {
    const g = new THREE.Group();
    g.position.set(lm.x, lm.y, lm.z);
    g.rotation.y = lm.rotationY;

    const plaster = new THREE.MeshStandardMaterial({ map: textures.plaster, color: 0xf4e3c6, roughness: 0.85 });
    const roof = new THREE.MeshStandardMaterial({ map: textures.roofTiles, color: 0xb84632, roughness: 0.75 });
    const wood = new THREE.MeshStandardMaterial({ map: textures.wood, color: PALETTE.wood, roughness: 0.85 });

    const body = new THREE.Mesh(new THREE.BoxGeometry(19, 8.5, 15), plaster);
    body.position.y = 4.25;
    body.castShadow = true;
    body.receiveShadow = true;

    const gable = new THREE.Mesh(new THREE.ConeGeometry(13.8, 6.2, 4), roof);
    gable.rotation.y = Math.PI * 0.25;
    gable.scale.set(1.2, 1, 0.95);
    gable.position.y = 11.6;
    gable.castShadow = true;

    const porch = new THREE.Mesh(new THREE.BoxGeometry(8, 0.4, 3.6), wood);
    porch.position.set(0, 3.6, 9.0);
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(6.4, 2.0),
      new THREE.MeshBasicMaterial({ map: makeSignTexture("ADVENTURER'S GUILD", '#593b21', '#ffe8a8') })
    );
    sign.position.set(0, 5.2, 7.65);

    g.add(body, gable, porch, sign);
    this.group.add(g);
  }

  private buildGuardBarracks(lm: LandmarkSpec, textures: TextureSet): void {
    const g = new THREE.Group();
    g.position.set(lm.x, lm.y, lm.z);
    g.rotation.y = lm.rotationY;

    const stone = new THREE.MeshStandardMaterial({ map: textures.stoneWall, color: 0xc8c0b4, roughness: 0.88 });
    const roof = new THREE.MeshStandardMaterial({ map: textures.roofTiles, color: 0x4d6282, roughness: 0.75 });

    const body = new THREE.Mesh(new THREE.BoxGeometry(15, 7.5, 11), stone);
    body.position.y = 3.75;
    body.castShadow = true;
    body.receiveShadow = true;

    const turret = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.8, 11, 10), stone);
    turret.position.set(6.5, 5.5, 4.5);
    turret.castShadow = true;
    const cap = new THREE.Mesh(new THREE.ConeGeometry(3.2, 4.8, 10), roof);
    cap.position.set(6.5, 13.4, 4.5);

    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(5.2, 1.6),
      new THREE.MeshBasicMaterial({ map: makeSignTexture('GUARD BARRACKS', '#3b4a64', '#f7edd4') })
    );
    sign.position.set(-1, 5.2, 5.65);

    g.add(body, turret, cap, sign);
    this.group.add(g);
  }

  private buildSmithy(lm: LandmarkSpec, textures: TextureSet): void {
    const g = new THREE.Group();
    g.position.set(lm.x, lm.y, lm.z);
    g.rotation.y = lm.rotationY;

    const stone = new THREE.MeshStandardMaterial({
      map: textures.stoneWall,
      bumpMap: textures.stoneBump,
      bumpScale: 0.1,
      color: 0xb6ab9c,
      roughness: 0.88,
    });
    const roof = new THREE.MeshStandardMaterial({
      map: textures.roofTiles,
      bumpMap: textures.roofBump,
      bumpScale: 0.08,
      color: 0x9b4931,
      roughness: 0.78,
    });
    const fireMat = new THREE.MeshStandardMaterial({
      color: 0xff7722,
      emissive: 0xff5500,
      emissiveIntensity: 2.2,
    });

    const body = new THREE.Mesh(new THREE.BoxGeometry(14, 5.5, 11), stone);
    body.position.y = 2.75;
    body.castShadow = true;
    body.receiveShadow = true;
    const roofMesh = new THREE.Mesh(new THREE.ConeGeometry(10.5, 4.2, 4), roof);
    roofMesh.rotation.y = Math.PI * 0.25;
    roofMesh.scale.set(1.2, 1, 0.95);
    roofMesh.position.y = 7.6;

    // Thick forge chimney
    const chimney = new THREE.Mesh(new THREE.BoxGeometry(2.6, 10.5, 2.6), stone);
    chimney.position.set(-4.5, 5.25, -2.5);
    chimney.castShadow = true;

    // Glowing forge hearth opening facing street
    const hearth = new THREE.Mesh(new THREE.BoxGeometry(3.4, 2.6, 1.8), stone);
    hearth.position.set(0, 1.3, 6.0);
    this.forgeFire = new THREE.Mesh(new THREE.SphereGeometry(0.95, 10, 8), fireMat);
    this.forgeFire.position.set(0, 1.1, 6.2);
    const forgeLight = new THREE.PointLight(0xff7722, 4.5, 16);
    forgeLight.position.set(0, 2.0, 7.2);

    g.add(body, roofMesh, chimney, hearth, this.forgeFire, forgeLight);
    this.group.add(g);
  }

  private buildDuelArena(lm: LandmarkSpec, textures: TextureSet): void {
    const g = new THREE.Group();
    g.position.set(lm.x, lm.y, lm.z);

    const r = lm.radius ?? 15;
    const stone = new THREE.MeshStandardMaterial({ map: textures.stoneWall, color: 0xded4c3, roughness: 0.82 });
    const sandMat = new THREE.MeshStandardMaterial({ map: textures.sand, color: 0xedd59e, roughness: 0.92 });
    const bannerMat = new THREE.MeshStandardMaterial({ color: 0xd64545, side: THREE.DoubleSide, roughness: 0.7 });

    // Sand combat floor
    const floor = new THREE.Mesh(new THREE.CylinderGeometry(r - 0.5, r - 0.5, 0.15, 32), sandMat);
    floor.position.y = 0.04;
    floor.receiveShadow = true;
    g.add(floor);

    // 3-tier spectator stone ring leaving N & S 5m gates open
    const segs = 24;
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const wx = Math.sin(a) * (r + 1.2);
      const wz = Math.cos(a) * (r + 1.2);
      if (Math.abs(wx) < 3.6) continue; // North/South gates open (fits Ogre/Giant!)
      const segW = (2 * Math.PI * (r + 1.2)) / segs + 0.35;
      const wall = new THREE.Mesh(new THREE.BoxGeometry(segW, 3.2, 2.2), stone);
      wall.position.set(wx, 1.6, wz);
      wall.rotation.y = a;
      wall.castShadow = true;
      wall.receiveShadow = true;
      g.add(wall);

      if (i % 3 === 0) {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 6.2, 6), stone);
        pole.position.set(wx, 3.1, wz);
        const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 2.2), bannerMat);
        flag.position.set(wx, 5.1, wz);
        flag.rotation.y = a;
        g.add(pole, flag);
      }
    }

    // North & South 5m W x 6m H arch pillars
    for (const zSide of [-1, 1]) {
      for (const xSide of [-1, 1]) {
        const pillar = new THREE.Mesh(new THREE.BoxGeometry(1.6, 6.4, 2.2), stone);
        pillar.position.set(xSide * 3.5, 3.2, zSide * (r + 1.2));
        pillar.castShadow = true;
        g.add(pillar);
      }
      const archTop = new THREE.Mesh(new THREE.BoxGeometry(8.6, 1.2, 2.2), stone);
      archTop.position.set(0, 6.6, zSide * (r + 1.2));
      archTop.castShadow = true;
      g.add(archTop);
    }

    this.group.add(g);
  }

  private buildEastHarbor(lm: LandmarkSpec, textures: TextureSet): void {
    const g = new THREE.Group();
    const woodMat = new THREE.MeshStandardMaterial({ map: textures.wood, color: 0x99653a, roughness: 0.88 });
    const ropeMat = new THREE.MeshStandardMaterial({ color: 0xd6ba85, roughness: 0.9 });
    const ironMat = new THREE.MeshStandardMaterial({ color: 0x45515e, metalness: 0.65, roughness: 0.4 });

    // 3 Wooden Cargo Piers jutting east from quay x=120 to x=138
    for (const pz of [-10, 6, 22]) {
      const deck = new THREE.Mesh(new THREE.BoxGeometry(18, 0.45, 7.2), woodMat);
      deck.position.set(129, 0.15, pz);
      deck.castShadow = true;
      deck.receiveShadow = true;
      g.add(deck);

      for (let px = 122; px <= 137; px += 5) {
        for (const dz of [-3.1, 3.1]) {
          const piling = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.3, 3.6, 8), woodMat);
          piling.position.set(px, -1.3, pz + dz);
          g.add(piling);
          // Bollard top with rope coil
          const bollard = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.85, 8), woodMat);
          bollard.position.set(px, 0.72, pz + dz);
          const rope = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.08, 6, 12), ropeMat);
          rope.rotation.x = Math.PI * 0.5;
          rope.position.set(px, 0.65, pz + dz);
          g.add(bollard, rope);
        }
      }
    }

    // Wooden & Iron Cargo Crane (Loi tagged)
    const craneBase = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.75, 7.5, 8), woodMat);
    craneBase.position.set(119, 3.75, -8);
    craneBase.castShadow = true;
    const craneBoom = new THREE.Mesh(new THREE.BoxGeometry(9.5, 0.45, 0.45), woodMat);
    craneBoom.position.set(123, 7.2, -8);
    craneBoom.rotation.z = 0.28;
    craneBoom.castShadow = true;
    const hookCable = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 4.2, 6), ironMat);
    hookCable.position.set(127.2, 6.2, -8);
    g.add(craneBase, craneBoom, hookCable);

    // "To other regions" Ferry Sign
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.18, 3.2, 6), woodMat);
    post.position.set(118.5, 1.6, 6);
    const board = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 1.1, 3.2),
      new THREE.MeshBasicMaterial({ map: makeSignTexture('TO OTHER REGIONS →', '#2b5968', '#fff4d4') })
    );
    board.position.set(118.5, 2.7, 6);
    g.add(post, board);

    void lm;
    this.group.add(g);
  }

  private buildWindmill(lm: LandmarkSpec, textures: TextureSet): void {
    const g = new THREE.Group();
    g.position.set(lm.x, lm.y, lm.z);
    g.rotation.y = lm.rotationY;

    const stoneMat = new THREE.MeshStandardMaterial({ map: textures.plaster, color: 0xf4ead4, roughness: 0.85 });
    const roofMat = new THREE.MeshStandardMaterial({ map: textures.roofTiles, color: 0xc95434, roughness: 0.78 });
    const woodMat = new THREE.MeshStandardMaterial({ map: textures.wood, color: PALETTE.wood, roughness: 0.85 });
    const sailMat = new THREE.MeshStandardMaterial({ color: 0xf9f0dc, roughness: 0.8, side: THREE.DoubleSide });

    const tower = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 4.2, 12.5, 12), stoneMat);
    tower.position.y = 6.25;
    tower.castShadow = true;
    tower.receiveShadow = true;
    const cap = new THREE.Mesh(new THREE.ConeGeometry(3.3, 4.6, 12), roofMat);
    cap.position.y = 14.8;
    cap.castShadow = true;
    g.add(tower, cap);

    // 4 Rotating Sails
    this.windmillBlades = new THREE.Group();
    this.windmillBlades.position.set(0, 11.4, 3.1);
    for (let i = 0; i < 4; i++) {
      const arm = new THREE.Group();
      arm.rotation.z = (i / 4) * Math.PI * 2;
      const spar = new THREE.Mesh(new THREE.BoxGeometry(0.26, 7.6, 0.22), woodMat);
      spar.position.y = 3.8;
      const sail = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 5.8), sailMat);
      sail.position.set(0.95, 4.4, 0.08);
      sail.castShadow = true;
      arm.add(spar, sail);
      this.windmillBlades.add(arm);
    }
    g.add(this.windmillBlades);
    this.group.add(g);
  }

  private buildSouthGate(lm: LandmarkSpec, textures: TextureSet): void {
    const g = new THREE.Group();
    g.position.set(lm.x, lm.y, lm.z);

    const stone = new THREE.MeshStandardMaterial({ map: textures.stoneWall, color: 0xddd2c0, roughness: 0.84 });
    const roof = new THREE.MeshStandardMaterial({ map: textures.roofTiles, color: 0x6f55a6, roughness: 0.72 });

    // Twin gate towers leaving 8m wide x 8m high center archway!
    for (const side of [-1, 1]) {
      const tower = new THREE.Mesh(new THREE.BoxGeometry(7.2, 13.5, 6.8), stone);
      tower.position.set(side * 8.2, 6.75, 0);
      tower.castShadow = true;
      tower.receiveShadow = true;
      const cap = new THREE.Mesh(new THREE.ConeGeometry(5.2, 5.8, 4), roof);
      cap.rotation.y = Math.PI * 0.25;
      cap.position.set(side * 8.2, 16.4, 0);
      cap.castShadow = true;
      g.add(tower, cap);
    }

    // Bridge span over the 8m gate opening at y = 8..12
    const archSpan = new THREE.Mesh(new THREE.BoxGeometry(10.5, 4.0, 5.6), stone);
    archSpan.position.set(0, 10.2, 0);
    archSpan.castShadow = true;

    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(7.4, 1.8),
      new THREE.MeshBasicMaterial({ map: makeSignTexture('SOUTH GATE — END OF SAFE ZONE', '#7a2c2c', '#ffe9c4') })
    );
    sign.position.set(0, 9.6, 2.9);

    g.add(archSpan, sign);
    this.group.add(g);
  }

  private buildRotunda(lm: LandmarkSpec): void {
    const g = new THREE.Group();
    g.position.set(lm.x, lm.y, lm.z);

    const marble = new THREE.MeshStandardMaterial({ color: 0xf4ece0, roughness: 0.7 });
    const domeMat = new THREE.MeshStandardMaterial({ color: 0x718fb5, roughness: 0.6 });

    const base = new THREE.Mesh(new THREE.CylinderGeometry(8.2, 8.8, 0.55, 24), marble);
    base.position.y = 0.27;
    base.receiveShadow = true;
    g.add(base);

    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, 5.2, 10), marble);
      col.position.set(Math.sin(a) * 6.8, 2.85, Math.cos(a) * 6.8);
      col.castShadow = true;
      g.add(col);
    }

    const ring = new THREE.Mesh(new THREE.TorusGeometry(6.8, 0.42, 8, 24), marble);
    ring.rotation.x = Math.PI * 0.5;
    ring.position.y = 5.5;
    const dome = new THREE.Mesh(new THREE.SphereGeometry(7.1, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), domeMat);
    dome.position.y = 5.6;
    dome.castShadow = true;

    g.add(ring, dome);
    this.group.add(g);
  }

  private buildParterreGarden(lm: LandmarkSpec): void {
    const g = new THREE.Group();
    g.position.set(lm.x, lm.y, lm.z);

    const w = lm.width ?? 56;
    const d = lm.depth ?? 36;
    const ironMat = new THREE.MeshStandardMaterial({ color: 0x38424d, metalness: 0.6, roughness: 0.45 });
    const hedgeMat = new THREE.MeshStandardMaterial({ color: 0x4f9340, roughness: 0.85 });

    // Iron fence perimeter
    for (const zSide of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(w, 1.1, 0.16), ironMat);
      rail.position.set(0, 0.65, zSide * d * 0.5);
      g.add(rail);
    }
    for (const xSide of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.1, d), ironMat);
      rail.position.set(xSide * w * 0.5, 0.65, 0);
      g.add(rail);
    }

    // Colorful rectangular flower beds matching bottom-left of reference_capital.jpg
    const bedColors = [0xe85a70, 0xf2b93b, 0x9b6ed4, 0xf2784b, 0x62b8e8, 0xe87ab4];
    let cIdx = 0;
    for (let bx = -18; bx <= 18; bx += 12) {
      for (let bz = -10; bz <= 10; bz += 10) {
        const hedge = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.5, 7.6), hedgeMat);
        hedge.position.set(bx, 0.25, bz);
        const flowers = new THREE.Mesh(
          new THREE.BoxGeometry(8.2, 0.62, 6.2),
          new THREE.MeshStandardMaterial({ color: bedColors[cIdx++ % bedColors.length], roughness: 0.85 })
        );
        flowers.position.set(bx, 0.35, bz);
        g.add(hedge, flowers);
      }
    }
    this.group.add(g);
  }

  private buildFountainLakeJets(lm: LandmarkSpec): void {
    const g = new THREE.Group();
    g.position.set(lm.x, lm.y, lm.z);

    const stone = new THREE.MeshStandardMaterial({ color: PALETTE.creamStone, roughness: 0.8 });
    const rim = new THREE.Mesh(new THREE.BoxGeometry(lm.width ?? 90, 0.55, 1.2), stone);
    rim.position.set(0, 0.15, -(lm.depth ?? 45) * 0.5);
    const rimS = rim.clone();
    rimS.position.z = (lm.depth ?? 45) * 0.5;
    g.add(rim, rimS);

    const jetMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uColor: { value: new THREE.Color(0xeefaff) },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        varying vec2 vUv;
        void main() {
          float vert = smoothstep(0.0, 0.15, vUv.y) * smoothstep(1.0, 0.18, vUv.y);
          float streak = 0.6 + 0.4 * sin(vUv.x * 38.0);
          gl_FragColor = vec4(uColor, vert * streak * 0.72);
        }
      `,
    });

    // Tall choreographed fountain plumes (up to 25m high!) with base splash foam rings
    const foamMat = new THREE.MeshBasicMaterial({ color: 0xf4fcff, transparent: true, opacity: 0.55 });
    const jetOffsets = [-30, -22, -14, -6, 0, 6, 14, 22, 30];
    jetOffsets.forEach((ox, idx) => {
      const distNorm = 1 - Math.abs(ox) / 36;
      const h = 10 + distNorm * 15; // center jets reach 25m!
      const jetGeo = new THREE.CylinderGeometry(1.4, 0.32, h, 10, 1, true);
      const jet = new THREE.Mesh(jetGeo, jetMat);
      const jz = Math.sin(idx) * 4;
      jet.position.set(ox, h * 0.5, jz);
      const splash = new THREE.Mesh(new THREE.RingGeometry(0.4, 2.2, 16), foamMat);
      splash.rotation.x = -Math.PI * 0.5;
      splash.position.set(ox, -0.25, jz);
      g.add(jet, splash);
      this.fountainJets.push({ mesh: jet, baseH: h * 0.5, phase: idx * 0.7, speed: 2.6 + (idx % 3) * 0.4 });
    });

    this.group.add(g);
  }

  private buildPlotsAndConstructionSites(plots: PlotSpec[], textures: TextureSet): void {
    const woodMat = new THREE.MeshStandardMaterial({ map: textures.wood, color: PALETTE.wood, roughness: 0.88 });
    const ropeMat = new THREE.MeshStandardMaterial({ color: 0xd4b679, roughness: 0.9 });
    const stoneMat = new THREE.MeshStandardMaterial({ map: textures.stoneWall, color: 0xc2b8a8, roughness: 0.9 });

    // Batch corner stakes & rope segments into 2 InstancedMeshes for high FPS
    const stakeGeo = new THREE.CylinderGeometry(0.1, 0.12, 1.35, 6);
    stakeGeo.translate(0, 0.65, 0);
    const stakeInst = new THREE.InstancedMesh(stakeGeo, woodMat, plots.length * 5);

    const ropeGeo = new THREE.CylinderGeometry(0.04, 0.04, 1, 6);
    const ropeInst = new THREE.InstancedMesh(ropeGeo, ropeMat, plots.length * 4);

    const d = new THREE.Object3D();
    let sIdx = 0;
    let rIdx = 0;

    // Pack every plot signboard onto one shared CanvasTexture atlas (1 draw call for all plots!)
    const cols = 8;
    const rows = Math.max(1, Math.ceil(Math.max(1, plots.length) / cols));
    const cellW = 128;
    const cellH = 48;
    const atlasCanvas = document.createElement('canvas');
    atlasCanvas.width = cols * cellW;
    atlasCanvas.height = rows * cellH;
    const actx = atlasCanvas.getContext('2d')!;
    actx.fillStyle = '#593d23';
    actx.fillRect(0, 0, atlasCanvas.width, atlasCanvas.height);

    plots.forEach((p, idx) => {
      const cx = (idx % cols) * cellW;
      const cy = Math.floor(idx / cols) * cellH;
      const labelTxt = p.kind === 'shop_stall_plot' ? `SHOP #${p.plotNumber}` : p.kind === 'housing_plot' ? `PLOT #${p.plotNumber}` : `SITE ${p.plotNumber}`;
      actx.fillStyle = '#593d23';
      actx.fillRect(cx, cy, cellW, cellH);
      actx.strokeStyle = '#d4aa6a';
      actx.lineWidth = 3;
      actx.strokeRect(cx + 2, cy + 2, cellW - 4, cellH - 4);
      actx.fillStyle = '#ffefd0';
      actx.font = 'bold 14px sans-serif';
      actx.textAlign = 'center';
      actx.textBaseline = 'middle';
      actx.fillText(labelTxt, cx + cellW * 0.5, cy + cellH * 0.5, cellW - 10);
    });
    const atlasTex = new THREE.CanvasTexture(atlasCanvas);
    atlasTex.colorSpace = THREE.SRGBColorSpace;
    const signAtlasMat = new THREE.MeshBasicMaterial({ map: atlasTex });

    for (let plotIdx = 0; plotIdx < plots.length; plotIdx++) {
      const p = plots[plotIdx];
      const cos = Math.cos(p.rotationY);
      const sin = Math.sin(p.rotationY);
      const toWorld = (lx: number, ly: number, lz: number) =>
        new THREE.Vector3(p.x + lx * cos + lz * sin, p.y + ly, p.z - lx * sin + lz * cos);

      const hw = p.width * 0.5;
      const hd = p.depth * 0.5;

      for (const sx of [-hw, hw]) {
        for (const sz of [-hd, hd]) {
          d.position.copy(toWorld(sx, 0, sz));
          d.rotation.set(0, p.rotationY, 0);
          d.scale.setScalar(1);
          d.updateMatrix();
          stakeInst.setMatrixAt(sIdx++, d.matrix);
        }
      }
      // Signpost stake
      d.position.copy(toWorld(0, 0.15, hd + 0.4));
      d.rotation.set(0, p.rotationY, 0);
      d.scale.setScalar(1);
      d.updateMatrix();
      stakeInst.setMatrixAt(sIdx++, d.matrix);

      // 4 perimeter ropes
      const ropeDefs: Array<[number, number, number, number, number]> = [
        [0, -hd, p.width, 0, Math.PI * 0.5],
        [0, hd, p.width, 0, Math.PI * 0.5],
        [hw, 0, p.depth, Math.PI * 0.5, 0],
        [-hw, 0, p.depth, Math.PI * 0.5, 0],
      ];
      for (const [lx, lz, len, rx, rz] of ropeDefs) {
        d.position.copy(toWorld(lx, 1.0, lz));
        d.rotation.set(rx, p.rotationY, rz);
        d.scale.set(1, len, 1);
        d.updateMatrix();
        ropeInst.setMatrixAt(rIdx++, d.matrix);
      }

      const signGeo = new THREE.BoxGeometry(1.6, 0.65, 0.1);
      const colIdx = plotIdx % cols;
      const rowIdx = Math.floor(plotIdx / cols);
      const u0 = colIdx / cols;
      const u1 = (colIdx + 1) / cols;
      const v1 = 1 - rowIdx / rows;
      const v0 = 1 - (rowIdx + 1) / rows;
      const uv = signGeo.attributes.uv as THREE.BufferAttribute;
      for (let k = 0; k < uv.count; k++) {
        uv.setXY(k, THREE.MathUtils.lerp(u0, u1, uv.getX(k)), THREE.MathUtils.lerp(v0, v1, uv.getY(k)));
      }
      const signBoard = new THREE.Mesh(signGeo, signAtlasMat);
      signBoard.position.copy(toWorld(0, 1.65, hd + 0.4));
      signBoard.rotation.y = p.rotationY;
      this.group.add(signBoard);

      if (p.kind === 'construction_site') {
        const g = new THREE.Group();
        g.position.set(p.x, p.y, p.z);
        g.rotation.y = p.rotationY;
        const wall = new THREE.Mesh(new THREE.BoxGeometry(p.width * 0.72, 3.8, p.depth * 0.68), stoneMat);
        wall.position.y = 1.9;
        wall.castShadow = true;
        g.add(wall);
        for (const sx of [-hw * 0.82, hw * 0.82]) {
          const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 7.5, 6), woodMat);
          pole.position.set(sx, 3.75, hd * 0.75);
          g.add(pole);
        }
        const plank = new THREE.Mesh(new THREE.BoxGeometry(p.width * 0.86, 0.2, 1.4), woodMat);
        plank.position.set(0, 4.2, hd * 0.75);
        g.add(plank);
        this.group.add(g);
      }
    }

    stakeInst.instanceMatrix.needsUpdate = true;
    ropeInst.instanceMatrix.needsUpdate = true;
    this.group.add(stakeInst, ropeInst);
  }

  public update(elapsed: number, nightFactor: number): void {
    if (this.manaCrystal) {
      this.manaCrystal.rotation.y = elapsed * 1.1;
      this.manaCrystal.position.y = 2.15 + Math.sin(elapsed * 2.4) * 0.18;
    }
    if (this.manaLight) {
      this.manaLight.intensity = (2.8 + Math.sin(elapsed * 3.0) * 0.7) * (1 + nightFactor * 1.4);
    }
    if (this.windmillBlades) {
      this.windmillBlades.rotation.z = -elapsed * 0.55;
    }
    if (this.forgeFire) {
      const s = 0.92 + Math.sin(elapsed * 9.5) * 0.12;
      this.forgeFire.scale.set(s, s * 1.2, s);
    }
    for (const j of this.fountainJets) {
      const pulse = 0.78 + 0.26 * Math.sin(elapsed * j.speed + j.phase);
      j.mesh.scale.y = pulse;
      j.mesh.position.y = j.baseH * pulse;
    }
    for (const m of this.glowMaterials) {
      if (m === this.manaCrystal?.material) continue;
      m.emissiveIntensity = 0.18 + nightFactor * 1.35;
    }
  }
}
