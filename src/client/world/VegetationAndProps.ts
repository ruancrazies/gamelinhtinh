/**
 * Milestone 5: Instanced painterly vegetation (4 tree variants, hero tree, grass tufts,
 * wildflowers, river reeds, wheat stalks with wind-sway vertex shader), ground-level props
 * (market stalls with produce & striped awnings, barrels, crates, carts, boats, pergolas,
 * boards, lamp posts, benches, chimney smoke), catenary bunting flags, and Element Tag debug overlay.
 */
import * as THREE from 'three';
import { PALETTE } from '@shared/constants';
import { SeededRNG } from '@shared/rng';
import { getFountainLakeSignedDistance, getRiverBankSignedDistance, getTerrainHeight } from '@shared/terrainMath';
import type { BuntingSpec, ElementType, LandmarkSpec, PropSpec, TreeSpec } from '@shared/types';
import type { TextureSet } from '../textures/PainterlyTextures';
import { mergeStaticSubtree } from './StaticMeshBatcher';

const ELEMENT_COLORS: Record<ElementType, number> = {
  Hoa: 0xff5224,
  Thuy: 0x1ec8ff,
  Loi: 0xffe624,
  Phong: 0x4dff9e,
  Tho: 0xc98a42,
};

function makeBoardTex(title: string, sub: string, bg: string, fg: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 160;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 160);
  ctx.strokeStyle = '#d4a660';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, 248, 152);
  ctx.fillStyle = fg;
  ctx.font = 'bold 26px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(title, 128, 56, 224);
  ctx.font = '18px sans-serif';
  ctx.fillText(sub, 128, 102, 224);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class VegetationAndProps {
  public readonly group = new THREE.Group();
  public readonly elementDebugGroup = new THREE.Group();

  private readonly windUniforms: Array<{ uTime: { value: number } }> = [];
  private readonly lampGlowMats: THREE.MeshStandardMaterial[] = [];
  private readonly lampPositions: Array<{ x: number; y: number; z: number }> = [];
  private readonly lampSpillLights: THREE.PointLight[] = [];
  /** Size of the spill light pool: at most this many of them are visible at once. */
  public get spillLightCount(): number {
    return this.lampSpillLights.length;
  }
  private readonly smokePuffs: Array<{ mesh: THREE.Mesh; baseX: number; baseY: number; baseZ: number; phase: number }> = [];
  /** Small sub-metre props whose shadows only matter in near cascades (< 150 m). */
  private readonly nearShadowCasters: THREE.Object3D[] = [];
  private nearShadowsActive = true;

  constructor(
    trees: TreeSpec[],
    props: PropSpec[],
    buntings: BuntingSpec[],
    landmarks: LandmarkSpec[],
    seed: number,
    textures: TextureSet
  ) {
    this.elementDebugGroup.visible = false;
    this.group.add(this.elementDebugGroup);

    this.buildTrees(trees, textures);
    this.buildInstancedFoliage(seed);
    this.buildProps(props, textures);
    this.buildBuntings(buntings);
    this.buildChimneySmoke();
    this.buildElementDebugVisualizers(props, buntings, landmarks);

    // 4 reusable warm PointLights attached dynamically to the nearest Hub street lamps at twilight/dusk
    for (let i = 0; i < 4; i++) {
      const pl = new THREE.PointLight(0xffaa4c, 0, 38, 1.5);
      pl.visible = false;
      this.group.add(pl);
      this.lampSpillLights.push(pl);
    }

    // Batch all static hero props & bunting ropes by material while keeping smoke, lights & debug group untouched
    const skip = new Set<THREE.Object3D>([this.elementDebugGroup, ...this.lampSpillLights]);
    for (const s of this.smokePuffs) skip.add(s.mesh);
    mergeStaticSubtree(this.group, skip, new Set(this.lampGlowMats));
  }

  private applyWindSway(mat: THREE.MeshStandardMaterial, amp = 0.14): void {
    const uTime = { value: 0 };
    this.windUniforms.push({ uTime });
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uWindTime = uTime;
      shader.vertexShader = `uniform float uWindTime;\n${shader.vertexShader}`;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        float swayH = max(0.0, position.y);
        transformed.x += sin(uWindTime * 1.9 + position.z * 0.4 + position.y * 0.5) * ${amp.toFixed(3)} * swayH;
        transformed.z += cos(uWindTime * 1.5 + position.x * 0.4) * ${(amp * 0.6).toFixed(3)} * swayH;
        `
      );
    };
  }

  private buildTrees(trees: TreeSpec[], textures: TextureSet): void {
    if (trees.length === 0) return;

    const trunkGeo = new THREE.CylinderGeometry(0.22, 0.42, 3.2, 6);
    trunkGeo.translate(0, 1.6, 0);
    const trunkMat = new THREE.MeshStandardMaterial({
      map: textures.wood,
      bumpMap: textures.woodBump,
      bumpScale: 0.05,
      color: 0x7a4e2c,
      roughness: 0.9,
    });
    const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, trees.length);
    trunkInst.castShadow = true;
    trunkInst.receiveShadow = true;

    // Stylized spherical foliage cluster with top-sunlit / bottom-shaded painterly vertex gradient (7x5 saves 60% tris!)
    const puffGeo = new THREE.SphereGeometry(1.55, 7, 5);
    const pPos = puffGeo.attributes.position as THREE.BufferAttribute;
    const pCols = new Float32Array(pPos.count * 3);
    for (let i = 0; i < pPos.count; i++) {
      const ny = pPos.getY(i) / 1.55; // -1..1
      const shade = THREE.MathUtils.lerp(0.68, 1.15, ny * 0.5 + 0.5);
      pCols[i * 3] = shade;
      pCols[i * 3 + 1] = shade;
      pCols[i * 3 + 2] = shade * (ny < 0 ? 1.08 : 0.96); // cool shaded underside
    }
    puffGeo.setAttribute('color', new THREE.BufferAttribute(pCols, 3));

    const foliageMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.82,
    });
    this.applyWindSway(foliageMat, 0.09);

    // 4 overlapping puffs per tree for fuller, varied silhouettes across 4 species
    const puffCount = trees.length * 4;
    const foliageInst = new THREE.InstancedMesh(puffGeo, foliageMat, puffCount);
    foliageInst.castShadow = true;
    foliageInst.receiveShadow = true;

    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    // 0: Lush Oak, 1: Cypress/Poplar, 2: Blossom Accent, 3: Golden Maple
    const speciesColors = [0x6bb844, 0x458b47, 0xf29cb8, 0xe8b542];

    trees.forEach((t, i) => {
      dummy.position.set(t.x, t.y, t.z);
      dummy.rotation.set(0, (i * 1.37) % 6.28, 0);
      dummy.scale.set(t.scale, t.scale * (t.variant === 1 ? 1.25 : 1.0), t.scale);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(i, dummy.matrix);

      // Keep avenue/hero trees lush green; scatter blossom/golden trees mostly in park/outskirts
      const sp = t.isHero ? 0 : t.variant === 2 && Math.abs(t.x) < 15 && t.z < 10 ? 0 : t.variant;
      const baseCol = speciesColors[sp];

      const offsets =
        sp === 1
          ? [
              [0, 3.2, 0, 0.72, 1.35],
              [0, 4.6, 0, 0.58, 1.35],
              [0, 5.8, 0, 0.42, 1.2],
              [0.3, 3.7, 0.25, 0.5, 1.0],
            ]
          : [
              [0, 4.1, 0, 1.15, 0.92],
              [-0.95, 3.25, 0.65, 0.88, 0.85],
              [0.95, 3.35, -0.55, 0.92, 0.85],
              [0.15, 3.4, 0.95, 0.82, 0.82],
            ];

      offsets.forEach(([ox, oy, oz, sxz, sy], k) => {
        dummy.position.set(t.x + ox * t.scale, t.y + oy * t.scale, t.z + oz * t.scale);
        dummy.rotation.set(k * 0.25, (i + k) * 0.9, 0);
        dummy.scale.set(t.scale * sxz, t.scale * sy, t.scale * sxz);
        dummy.updateMatrix();
        const idx = i * 4 + k;
        foliageInst.setMatrixAt(idx, dummy.matrix);
        col.setHex(baseCol).offsetHSL(((i % 5) - 2) * 0.012, 0, k === 0 ? 0.05 : -0.02);
        foliageInst.setColorAt(idx, col);
      });
    });

    trunkInst.instanceMatrix.needsUpdate = true;
    foliageInst.instanceMatrix.needsUpdate = true;
    if (foliageInst.instanceColor) foliageInst.instanceColor.needsUpdate = true;

    this.group.add(trunkInst, foliageInst);
  }

  private buildInstancedFoliage(seed: number): void {
    const rng = new SeededRNG(seed + 404);

    // Grass tufts + wildflowers + river reeds + wheat stalks (2 instanced draw calls total)
    const bladeGeo = new THREE.ConeGeometry(0.18, 0.72, 4);
    bladeGeo.translate(0, 0.36, 0);
    const bladeMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 });
    this.applyWindSway(bladeMat, 0.22);

    const grassEntries: Array<{ x: number; y: number; z: number; sx: number; sy: number; col: number }> = [];

    // Park & Wilderness grass tufts + flowers (avoid roads & water!)
    for (let i = 0; i < 1400; i++) {
      const x = rng.range(-180, 180);
      const z = rng.range(104, 375);
      if (Math.abs(x) < 12 && z < 245) continue;
      if (getRiverBankSignedDistance(x, z) < 2.5) continue;
      if (getFountainLakeSignedDistance(x, z) < 2.5) continue;
      const y = getTerrainHeight(x, z, seed);
      if (y < -0.1) continue;
      const isFlower = i % 6 === 0;
      const col = isFlower
        ? rng.pick([0xf7789a, 0xffd74a, 0xa87eff, 0xffffff])
        : rng.pick([0x72b644, 0x8dc94d, 0x5da042]);
      grassEntries.push({
        x, y, z,
        sx: isFlower ? 1.15 : rng.range(0.8, 1.4),
        sy: isFlower ? 0.85 : rng.range(0.7, 1.3),
        col,
      });
    }

    // West Farmland golden wheat stalks
    for (let i = 0; i < 650; i++) {
      const x = rng.range(-240, -176);
      const z = rng.range(-98, 32);
      const y = getTerrainHeight(x, z, seed);
      if (y < 0) continue;
      grassEntries.push({
        x, y, z,
        sx: 0.9,
        sy: rng.range(1.2, 1.7),
        col: rng.pick([0xe8be3b, 0xf2ce52, 0xd4a42a]),
      });
    }

    // Riverbank reeds + crevice grass tufts along Avenue curbs, Plaza ring & Embankment walls
    for (let i = 0; i < 240; i++) {
      const side = i % 2 === 0 ? -133 : 133;
      const z = rng.range(-160, 55);
      const x = side + rng.range(-2.5, 2.5);
      grassEntries.push({
        x, y: -0.3, z,
        sx: 0.7,
        sy: rng.range(1.6, 2.3),
        col: 0x5c9646,
      });
    }
    for (let i = 0; i < 380; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const z = rng.range(-202, -48);
      const x = side * rng.range(11.0, 14.2);
      grassEntries.push({
        x, y: 0.08, z,
        sx: rng.range(0.55, 0.9),
        sy: rng.range(0.45, 0.8),
        col: rng.pick([0x69ab44, 0x80bd4c]),
      });
    }
    for (let i = 0; i < 280; i++) {
      const x = rng.range(-128, -70);
      const z = rng.range(-46, 56);
      grassEntries.push({
        x, y: 0.02, z,
        sx: rng.range(0.75, 1.25),
        sy: rng.range(0.65, 1.15),
        col: rng.pick([0x72b644, 0x90cb4e, 0xf2c94c]),
      });
    }

    const inst = new THREE.InstancedMesh(bladeGeo, bladeMat, grassEntries.length);
    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    grassEntries.forEach((e, idx) => {
      dummy.position.set(e.x, e.y, e.z);
      dummy.rotation.set(0, (idx * 0.77) % 6.28, 0);
      dummy.scale.set(e.sx, e.sy, e.sx);
      dummy.updateMatrix();
      inst.setMatrixAt(idx, dummy.matrix);
      inst.setColorAt(idx, col.setHex(e.col));
    });
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    this.group.add(inst);

    // Stylized Spherical Bushes (plaza edges, building corners, park paths, west plots)
    const bushGeo = new THREE.SphereGeometry(0.65, 8, 6);
    bushGeo.translate(0, 0.42, 0);
    const bushMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.84 });
    this.applyWindSway(bushMat, 0.07);

    const bushCoords: Array<{ x: number; y: number; z: number; s: number; col: number }> = [];
    for (let i = 0; i < 240; i++) {
      const bx = rng.range(-132, 132);
      const bz = rng.range(-205, 235);
      if (Math.abs(bx) < 14 && bz > -210 && bz < 105) continue;
      if (Math.hypot(bx, bz) < 47) continue;
      if (getRiverBankSignedDistance(bx, bz) < 2) continue;
      const by = getTerrainHeight(bx, bz, seed);
      if (by < -0.1) continue;
      // Concentrate along avenue curbs, craft quarter, and park
      if (Math.abs(bx) > 16 && Math.abs(bx) < 20 && bz < -45) {
        bushCoords.push({ x: bx, y: by, z: bz, s: rng.range(0.7, 1.2), col: rng.pick([0x5ca642, 0x72bd4b]) });
      } else if (bz > 106) {
        bushCoords.push({ x: bx, y: by, z: bz, s: rng.range(0.8, 1.5), col: rng.pick([0x569c3e, 0x6fb848, 0x82c44d]) });
      }
    }
    if (bushCoords.length > 0) {
      const bushInst = new THREE.InstancedMesh(bushGeo, bushMat, bushCoords.length);
      bushInst.castShadow = true;
      bushInst.receiveShadow = true;
      this.nearShadowCasters.push(bushInst);
      bushCoords.forEach((b, idx) => {
        dummy.position.set(b.x, b.y, b.z);
        dummy.rotation.set(0, idx * 0.9, 0);
        dummy.scale.set(b.s * 1.15, b.s * 0.82, b.s);
        dummy.updateMatrix();
        bushInst.setMatrixAt(idx, dummy.matrix);
        bushInst.setColorAt(idx, col.setHex(b.col));
      });
      bushInst.instanceMatrix.needsUpdate = true;
      if (bushInst.instanceColor) bushInst.instanceColor.needsUpdate = true;
      this.group.add(bushInst);
    }

    // Colorful Wildflower Blossom Clusters
    const flowerGeo = new THREE.SphereGeometry(0.18, 6, 5);
    flowerGeo.translate(0, 0.35, 0);
    const flowerMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72 });
    this.applyWindSway(flowerMat, 0.18);
    const flowerCount = 420;
    const flowerInst = new THREE.InstancedMesh(flowerGeo, flowerMat, flowerCount);
    const flowerCols = [0xf7789a, 0xffd74a, 0xb88cff, 0xffffff, 0xff8f5e];
    let fPlaced = 0;
    for (let i = 0; i < 900 && fPlaced < flowerCount; i++) {
      const fx = rng.range(-155, 155);
      const fz = rng.range(108, 360);
      if (Math.abs(fx) < 12 && fz < 245) continue;
      if (getRiverBankSignedDistance(fx, fz) < 2.5) continue;
      if (getFountainLakeSignedDistance(fx, fz) < 3.0) continue;
      const fy = getTerrainHeight(fx, fz, seed);
      if (fy < -0.05) continue;
      dummy.position.set(fx, fy, fz);
      dummy.rotation.set(0, i * 0.5, 0);
      dummy.scale.setScalar(rng.range(0.8, 1.4));
      dummy.updateMatrix();
      flowerInst.setMatrixAt(fPlaced, dummy.matrix);
      flowerInst.setColorAt(fPlaced, col.setHex(flowerCols[fPlaced % flowerCols.length]));
      fPlaced++;
    }
    flowerInst.count = fPlaced;
    flowerInst.instanceMatrix.needsUpdate = true;
    if (flowerInst.instanceColor) flowerInst.instanceColor.needsUpdate = true;
    this.group.add(flowerInst);
  }

  private buildProps(props: PropSpec[], textures: TextureSet): void {
    const woodMat = new THREE.MeshStandardMaterial({ map: textures.wood, color: 0x9b6638, roughness: 0.85 });
    const darkWoodMat = new THREE.MeshStandardMaterial({ map: textures.wood, color: 0x623e22, roughness: 0.88 });
    const stoneMat = new THREE.MeshStandardMaterial({ map: textures.stoneWall, color: PALETTE.stone, roughness: 0.88 });
    const metalMat = new THREE.MeshStandardMaterial({ color: 0x434d59, metalness: 0.65, roughness: 0.35 });
    const lampGlassMat = new THREE.MeshStandardMaterial({
      color: 0xfff0be,
      emissive: 0xffb84d,
      emissiveIntensity: 0.45,
    });
    this.lampGlowMats.push(lampGlassMat);

    const awningGold = new THREE.MeshStandardMaterial({ map: textures.awningGold, side: THREE.DoubleSide, roughness: 0.8 });
    const awningRed = new THREE.MeshStandardMaterial({ map: textures.awningRed, side: THREE.DoubleSide, roughness: 0.8 });
    const hayMat = new THREE.MeshStandardMaterial({ map: textures.wheat, color: 0xe8be46, roughness: 0.92 });
    const waterMat = new THREE.MeshStandardMaterial({ color: 0x3ea8d4, roughness: 0.2 });

    // Instanced Barrels & Crates for optimal draw calls
    const barrels = props.filter((p) => p.kind === 'barrel' || p.kind === 'rain_barrel');
    if (barrels.length > 0) {
      const bGeo = new THREE.CylinderGeometry(0.36, 0.38, 0.88, 10);
      bGeo.translate(0, 0.44, 0);
      const bInst = new THREE.InstancedMesh(bGeo, woodMat, barrels.length);
      bInst.castShadow = true;
      this.nearShadowCasters.push(bInst);
      const d = new THREE.Object3D();
      barrels.forEach((b, i) => {
        d.position.set(b.x, b.y, b.z);
        d.rotation.set(0, b.rotationY, 0);
        d.scale.setScalar(b.kind === 'rain_barrel' ? 1.15 : 1.0);
        d.updateMatrix();
        bInst.setMatrixAt(i, d.matrix);
      });
      bInst.instanceMatrix.needsUpdate = true;
      this.group.add(bInst);
    }

    const crates = props.filter((p) => p.kind === 'crate');
    if (crates.length > 0) {
      const cGeo = new THREE.BoxGeometry(0.85, 0.85, 0.85);
      cGeo.translate(0, 0.425, 0);
      const cInst = new THREE.InstancedMesh(cGeo, woodMat, crates.length);
      cInst.castShadow = true;
      this.nearShadowCasters.push(cInst);
      const d = new THREE.Object3D();
      crates.forEach((c, i) => {
        d.position.set(c.x, c.y, c.z);
        d.rotation.set(0, c.rotationY, 0);
        d.scale.setScalar(1);
        d.updateMatrix();
        cInst.setMatrixAt(i, d.matrix);
      });
      cInst.instanceMatrix.needsUpdate = true;
      this.group.add(cInst);
    }

    const lamps = props.filter((p) => p.kind === 'lamp_post');
    if (lamps.length > 0) {
      const poleGeo = new THREE.CylinderGeometry(0.08, 0.13, 3.8, 7);
      poleGeo.translate(0, 1.9, 0);
      const headGeo = new THREE.BoxGeometry(0.42, 0.55, 0.42);
      headGeo.translate(0, 4.05, 0);
      const poleInst = new THREE.InstancedMesh(poleGeo, metalMat, lamps.length);
      const headInst = new THREE.InstancedMesh(headGeo, lampGlassMat, lamps.length);
      poleInst.castShadow = true;
      this.nearShadowCasters.push(poleInst);
      const d = new THREE.Object3D();
      lamps.forEach((l, i) => {
        d.position.set(l.x, l.y, l.z);
        d.rotation.set(0, l.rotationY, 0);
        d.scale.setScalar(1);
        d.updateMatrix();
        poleInst.setMatrixAt(i, d.matrix);
        headInst.setMatrixAt(i, d.matrix);
        this.lampPositions.push({ x: l.x, y: l.y + 4.0, z: l.z });
      });
      poleInst.instanceMatrix.needsUpdate = true;
      headInst.instanceMatrix.needsUpdate = true;
      this.group.add(poleInst, headInst);
    }

    const stalls = props.filter((p) => p.kind === 'market_stall');
    if (stalls.length > 0) {
      const counterGeo = new THREE.BoxGeometry(3.4, 0.95, 1.6);
      counterGeo.translate(0, 0.48, 0);
      const counterInst = new THREE.InstancedMesh(counterGeo, woodMat, stalls.length);
      counterInst.castShadow = true;
      this.nearShadowCasters.push(counterInst);

      const canopyGeo = new THREE.BoxGeometry(3.7, 0.08, 2.2);
      canopyGeo.rotateX(0.2);
      canopyGeo.translate(0, 2.45, 0.15);
      const goldStalls = stalls.filter((s) => (s.colorVariant ?? 0) === 0);
      const redStalls = stalls.filter((s) => (s.colorVariant ?? 0) !== 0);

      const d = new THREE.Object3D();
      stalls.forEach((s, i) => {
        d.position.set(s.x, s.y, s.z);
        d.rotation.set(0, s.rotationY, 0);
        d.scale.setScalar(1);
        d.updateMatrix();
        counterInst.setMatrixAt(i, d.matrix);
      });
      counterInst.instanceMatrix.needsUpdate = true;
      this.group.add(counterInst);

      const addCanopies = (list: PropSpec[], mat: THREE.Material) => {
        if (list.length === 0) return;
        const inst = new THREE.InstancedMesh(canopyGeo, mat, list.length);
        inst.castShadow = true;
        list.forEach((s, i) => {
          d.position.set(s.x, s.y, s.z);
          d.rotation.set(0, s.rotationY, 0);
          d.scale.setScalar(1);
          d.updateMatrix();
          inst.setMatrixAt(i, d.matrix);
        });
        inst.instanceMatrix.needsUpdate = true;
        this.group.add(inst);
      };
      addCanopies(goldStalls, awningGold);
      addCanopies(redStalls, awningRed);

      // Instanced stall corner posts (4 per stall) & produce spheres (3 per stall)
      const postGeo = new THREE.CylinderGeometry(0.06, 0.07, 2.5, 6);
      postGeo.translate(0, 1.25, 0);
      const postInst = new THREE.InstancedMesh(postGeo, darkWoodMat, stalls.length * 4);
      const prodGeo = new THREE.SphereGeometry(0.26, 7, 5);
      const prodMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72 });
      const prodInst = new THREE.InstancedMesh(prodGeo, prodMat, stalls.length * 3);
      const produceCols = [0xe8523f, 0xf2be38, 0x67b54a];
      const pCol = new THREE.Color();

      stalls.forEach((s, si) => {
        const cos = Math.cos(s.rotationY);
        const sin = Math.sin(s.rotationY);
        let pi = 0;
        for (const px of [-1.6, 1.6]) {
          for (const pz of [-0.75, 0.75]) {
            d.position.set(s.x + px * cos + pz * sin, s.y, s.z - px * sin + pz * cos);
            d.rotation.set(0, s.rotationY, 0);
            d.scale.setScalar(1);
            d.updateMatrix();
            postInst.setMatrixAt(si * 4 + pi++, d.matrix);
          }
        }
        for (let bi = 0; bi < 3; bi++) {
          const lx = -0.9 + bi * 0.9;
          const lz = 0.15;
          d.position.set(s.x + lx * cos + lz * sin, s.y + 1.08, s.z - lx * sin + lz * cos);
          d.updateMatrix();
          prodInst.setMatrixAt(si * 3 + bi, d.matrix);
          prodInst.setColorAt(si * 3 + bi, pCol.setHex(produceCols[bi]));
        }
      });
      postInst.instanceMatrix.needsUpdate = true;
      prodInst.instanceMatrix.needsUpdate = true;
      if (prodInst.instanceColor) prodInst.instanceColor.needsUpdate = true;
      this.group.add(postInst, prodInst);
    }

    // Individual detailed hero props
    for (const p of props) {
      if (
        p.kind === 'barrel' ||
        p.kind === 'rain_barrel' ||
        p.kind === 'crate' ||
        p.kind === 'lamp_post' ||
        p.kind === 'market_stall'
      ) continue;
      const g = new THREE.Group();
      g.position.set(p.x, p.y, p.z);
      g.rotation.y = p.rotationY;
      if (p.scale) g.scale.setScalar(p.scale);

      if (p.kind === 'bench') {
        const seat = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.14, 0.55), woodMat);
        seat.position.y = 0.48;
        const back = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.45, 0.1), woodMat);
        back.position.set(0, 0.78, -0.24);
        g.add(seat, back);
      } else if (p.kind === 'haystack') {
        const hay = new THREE.Mesh(new THREE.ConeGeometry(1.7, 2.1, 10), hayMat);
        hay.position.y = 1.05;
        hay.castShadow = true;
        g.add(hay);
      } else if (p.kind === 'anvil') {
        const stump = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.45, 0.65, 8), darkWoodMat);
        stump.position.y = 0.32;
        const body = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.42, 0.45), metalMat);
        body.position.y = 0.82;
        g.add(stump, body);
      } else if (p.kind === 'water_trough') {
        const box = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.65, 0.95), woodMat);
        box.position.y = 0.32;
        const w = new THREE.Mesh(new THREE.BoxGeometry(1.95, 0.12, 0.75), waterMat);
        w.position.y = 0.62;
        g.add(box, w);
      } else if (p.kind === 'ore_cart') {
        const bed = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.8, 1.15), darkWoodMat);
        bed.position.y = 0.72;
        const ore = new THREE.Mesh(new THREE.DodecahedronGeometry(0.55, 0), stoneMat);
        ore.position.y = 1.1;
        g.add(bed, ore);
      } else if (p.kind === 'stone_pile') {
        for (let s = 0; s < 4; s++) {
          const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.65, 0), stoneMat);
          rock.position.set((s - 1.5) * 0.55, 0.45, (s % 2) * 0.4);
          g.add(rock);
        }
      } else if (p.kind === 'rock_outcrop') {
        const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(1.3, 0), stoneMat);
        rock.scale.set(1.2, 0.8, 1.0);
        rock.position.y = 0.75;
        rock.castShadow = true;
        g.add(rock);
      } else if (p.kind === 'horse_cart_parked') {
        const bed = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.9, 1.7), woodMat);
        bed.position.y = 0.95;
        bed.castShadow = true;
        g.add(bed);
        for (const wx of [-1.0, 1.0]) {
          for (const wz of [-0.95, 0.95]) {
            const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.16, 12), darkWoodMat);
            wheel.rotation.x = Math.PI * 0.5;
            wheel.position.set(wx, 0.55, wz);
            g.add(wheel);
          }
        }
      } else if (p.kind === 'boat') {
        const hull = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.85, 6.2), woodMat);
        hull.position.y = -0.35;
        const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 4.8, 6), darkWoodMat);
        mast.position.y = 2.2;
        const sail = new THREE.Mesh(
          new THREE.PlaneGeometry(2.2, 3.2),
          new THREE.MeshStandardMaterial({ color: 0xfbf3e0, side: THREE.DoubleSide })
        );
        sail.position.set(0, 2.6, 0.12);
        g.add(hull, mast, sail);
      } else if (p.kind === 'pergola') {
        for (const px of [-2.4, 2.4]) {
          for (const pz of [-2.4, 2.4]) {
            const col = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.2, 3.2, 8), stoneMat);
            col.position.set(px, 1.6, pz);
            col.castShadow = true;
            g.add(col);
          }
        }
        const roof = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.22, 5.6), woodMat);
        roof.position.y = 3.25;
        const vine = new THREE.Mesh(
          new THREE.BoxGeometry(5.8, 0.35, 5.8),
          new THREE.MeshStandardMaterial({ color: 0x5ca646, roughness: 0.85 })
        );
        vine.position.y = 3.45;
        g.add(roof, vine);
      } else if (p.kind === 'herb_bed') {
        const frame = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.35, 1.4), woodMat);
        frame.position.y = 0.18;
        const herbs = new THREE.Mesh(
          new THREE.BoxGeometry(2.3, 0.45, 1.15),
          new THREE.MeshStandardMaterial({ color: 0x58ab49, roughness: 0.85 })
        );
        herbs.position.y = 0.35;
        g.add(frame, herbs);
      } else if (p.kind === 'job_board' || p.kind === 'bounty_board' || p.kind === 'signpost') {
        const postL = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.1, 2.4, 6), darkWoodMat);
        postL.position.set(p.kind === 'signpost' ? 0 : -1.1, 1.2, 0);
        g.add(postL);
        if (p.kind !== 'signpost') {
          const postR = postL.clone();
          postR.position.x = 1.1;
          g.add(postR);
        }
        const tex =
          p.kind === 'job_board'
            ? makeBoardTex('JOB BOARD', 'Quests & Escort Contracts', '#593c22', '#fff0ca')
            : p.kind === 'bounty_board'
              ? makeBoardTex('WANTED / BOUNTY', 'Outlaws & Free-PvP Alerts', '#6b2929', '#ffe8c6')
              : makeBoardTex('WARNING', p.label ?? 'Safe Zone Border', '#702d24', '#ffe9c6');
        const board = new THREE.Mesh(
          new THREE.BoxGeometry(p.kind === 'signpost' ? 2.6 : 2.3, 1.4, 0.12),
          new THREE.MeshBasicMaterial({ map: tex })
        );
        board.position.y = 1.75;
        g.add(board);
      } else if (p.kind === 'brazier' || p.kind === 'torch') {
        const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.22, p.kind === 'torch' ? 2.1 : 1.0, 8), metalMat);
        stand.position.y = p.kind === 'torch' ? 1.05 : 0.5;
        const flame = new THREE.Mesh(
          new THREE.SphereGeometry(0.28, 8, 6),
          new THREE.MeshBasicMaterial({ color: 0xff8a24 })
        );
        flame.position.y = p.kind === 'torch' ? 2.25 : 1.15;
        g.add(stand, flame);
      }

      this.group.add(g);
    }
  }

  private buildBuntings(buntings: BuntingSpec[]): void {
    const ropeMat = new THREE.MeshBasicMaterial({ color: 0x4b382a });
    const flagColors = [0xe84a3c, 0xf2bf38, 0x3fa8a0, 0xb682d9, 0xf7f2e8];
    const flagGeo = new THREE.ConeGeometry(0.28, 0.58, 3);
    flagGeo.rotateX(Math.PI);

    let totalFlags = 0;
    const flagTransforms: Array<{ pos: THREE.Vector3; rotY: number; col: number }> = [];

    for (const b of buntings) {
      const p1 = new THREE.Vector3(b.x1, b.y1, b.z1);
      const p2 = new THREE.Vector3(b.x2, b.y2, b.z2);
      const mid = p1.clone().add(p2).multiplyScalar(0.5);
      mid.y -= 1.1; // catenary sag
      const curve = new THREE.QuadraticBezierCurve3(p1, mid, p2);
      const rope = new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.03, 4, false), ropeMat);
      this.group.add(rope);

      const dir = p2.clone().sub(p1);
      const rotY = Math.atan2(dir.x, dir.z);
      const count = Math.max(8, Math.floor(p1.distanceTo(p2) / 1.4));
      for (let i = 1; i < count; i++) {
        const pt = curve.getPoint(i / count);
        flagTransforms.push({
          pos: pt.add(new THREE.Vector3(0, -0.25, 0)),
          rotY,
          col: flagColors[totalFlags++ % flagColors.length],
        });
      }
    }

    if (flagTransforms.length > 0) {
      const flagMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 });
      this.applyWindSway(flagMat, 0.06);
      const flagInst = new THREE.InstancedMesh(flagGeo, flagMat, flagTransforms.length);
      const d = new THREE.Object3D();
      const c = new THREE.Color();
      flagTransforms.forEach((f, idx) => {
        d.position.copy(f.pos);
        d.rotation.set(0, f.rotY, 0);
        d.scale.setScalar(1);
        d.updateMatrix();
        flagInst.setMatrixAt(idx, d.matrix);
        flagInst.setColorAt(idx, c.setHex(f.col));
      });
      flagInst.instanceMatrix.needsUpdate = true;
      if (flagInst.instanceColor) flagInst.instanceColor.needsUpdate = true;
      this.group.add(flagInst);
    }
  }

  private buildChimneySmoke(): void {
    const smokeMat = new THREE.MeshBasicMaterial({
      color: 0xf4effa,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
    const puffGeo = new THREE.SphereGeometry(0.65, 7, 6);
    const sources = [
      { x: -50.5, y: 11, z: -87.5 }, // Smithy chimney
      { x: -48, y: 9.5, z: -126 },  // Craft Quarter Tavern
      { x: -82, y: 9.5, z: -90 },   // Apothecary
      { x: 24, y: 15, z: -78 },     // Avenue house
    ];
    for (const s of sources) {
      for (let i = 0; i < 4; i++) {
        const m = new THREE.Mesh(puffGeo, smokeMat);
        m.position.set(s.x, s.y + i * 2.0, s.z);
        this.group.add(m);
        this.smokePuffs.push({ mesh: m, baseX: s.x, baseY: s.y, baseZ: s.z, phase: i * 0.25 });
      }
    }
  }

  private buildElementDebugVisualizers(
    props: PropSpec[],
    buntings: BuntingSpec[],
    landmarks: LandmarkSpec[]
  ): void {
    const makeBadge = (x: number, y: number, z: number, r: number, tag: ElementType) => {
      const m = new THREE.Mesh(
        new THREE.OctahedronGeometry(r, 0),
        new THREE.MeshBasicMaterial({ color: ELEMENT_COLORS[tag], wireframe: true })
      );
      m.position.set(x, y, z);
      this.elementDebugGroup.add(m);
    };

    for (const p of props) {
      if (!p.element_tags || p.element_tags.length === 0) continue;
      p.element_tags.forEach((tag, idx) => {
        makeBadge(p.x, p.y + 1.8 + idx * 0.8, p.z, 0.65, tag);
      });
    }
    for (const b of buntings) {
      b.element_tags.forEach((tag, idx) => {
        makeBadge((b.x1 + b.x2) * 0.5, b.y1 + idx * 0.8, (b.z1 + b.z2) * 0.5, 0.75, tag);
      });
    }
    for (const lm of landmarks) {
      lm.element_tags.forEach((tag, idx) => {
        makeBadge(lm.x, lm.y + 4.5 + idx * 1.4, lm.z, 1.35, tag);
      });
    }
  }

  /** Culls shadows from sub-metre props (barrels, crates, lamp poles, bushes) when viewing Hub from afar. */
  public updateShadowCulling(cameraPos: THREE.Vector3): void {
    const distToHub = Math.hypot(cameraPos.x, cameraPos.y, cameraPos.z);
    const shouldCast = distToHub < 155;
    if (shouldCast === this.nearShadowsActive) return;
    this.nearShadowsActive = shouldCast;
    for (const obj of this.nearShadowCasters) {
      obj.castShadow = shouldCast;
    }
  }

  public update(elapsed: number, nightFactor: number, cameraPos?: THREE.Vector3, maxSpillLights = 4): void {
    for (const w of this.windUniforms) {
      w.uTime.value = elapsed;
    }
    for (const m of this.lampGlowMats) {
      m.emissiveIntensity = 0.25 + nightFactor * 2.65;
    }
    if (cameraPos && nightFactor > 0.22 && maxSpillLights > 0 && this.lampPositions.length > 0) {
      const sorted = this.lampPositions
        .map((p) => ({ p, d2: (p.x - cameraPos.x) ** 2 + (p.z - cameraPos.z) ** 2 }))
        .sort((a, b) => a.d2 - b.d2);
      const count = Math.min(this.lampSpillLights.length, maxSpillLights, sorted.length);
      const intensity = nightFactor * 36.0;
      for (let i = 0; i < this.lampSpillLights.length; i++) {
        const pl = this.lampSpillLights[i];
        if (i < count && sorted[i].d2 < 320 * 320) {
          pl.visible = true;
          pl.position.set(sorted[i].p.x, sorted[i].p.y, sorted[i].p.z);
          pl.intensity = intensity;
        } else {
          pl.visible = false;
          pl.intensity = 0;
        }
      }
    } else {
      for (const pl of this.lampSpillLights) {
        pl.visible = false;
        pl.intensity = 0;
      }
    }
    for (const s of this.smokePuffs) {
      const t = (elapsed * 0.22 + s.phase) % 1;
      s.mesh.position.set(
        s.baseX + Math.sin(elapsed * 0.9 + s.phase * 6) * 0.6 + t * 1.4,
        s.baseY + t * 8.5,
        s.baseZ - t * 1.2
      );
      const sc = 0.55 + t * 1.4;
      s.mesh.scale.setScalar(sc);
    }
  }
}
