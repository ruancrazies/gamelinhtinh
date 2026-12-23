/**
 * Milestone 3: Modular Procedural Building Kit (Capital, Rustic, Dwarf, Elf, Orc, Goblin)
 * with vertex-colored merged static geometry (tiny draw calls) + Instanced "Sea of Roofs" backdrop.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { LAYOUT_ANCHORS, PALETTE, SCALE_RULES } from '@shared/constants';
import { SeededRNG } from '@shared/rng';
import { getRiverBankSignedDistance, getTerrainHeight } from '@shared/terrainMath';
import type { BuildingParams } from '@shared/types';
import type { TextureSet } from '../textures/PainterlyTextures';

interface GeometryBuckets {
  plaster: THREE.BufferGeometry[];
  roof: THREE.BufferGeometry[];
  wood: THREE.BufferGeometry[];
  stone: THREE.BufferGeometry[];
  shutter: THREE.BufferGeometry[];
  windowGlass: THREE.BufferGeometry[];
  awningGold: THREE.BufferGeometry[];
  awningRed: THREE.BufferGeometry[];
}

function paintGeo(
  geo: THREE.BufferGeometry,
  hexColor: number,
  aoBottom = 1.0,
  aoTopHeight = -1,
  hslJitter?: { h: number; s: number; l: number },
  roofRimHighlight = false
): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const pos = g.attributes.position as THREE.BufferAttribute;
  const cols = new Float32Array(pos.count * 3);
  const c = new THREE.Color(hexColor);
  if (hslJitter) {
    c.offsetHSL(hslJitter.h, hslJitter.s, hslJitter.l);
  }
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    // Fake AO gradient at wall bases (y < 2.2m) & slight under-eave shadow near top
    let ao = 1.0;
    let violetShift = 0.0;
    if (aoBottom < 1.0 && y < 2.2) {
      const t = Math.max(0, y) / 2.2;
      ao = THREE.MathUtils.lerp(aoBottom, 1.0, t);
      violetShift = (1.0 - t) * 0.12;
    }
    if (aoTopHeight > 0 && y > aoTopHeight - 0.9) {
      const eaveT = THREE.MathUtils.clamp((aoTopHeight - y) / 0.9, 0, 1);
      ao *= THREE.MathUtils.lerp(0.84, 1.0, eaveT);
      violetShift += (1.0 - eaveT) * 0.06;
    }
    // Bright sunlit edge highlight along roof eaves (y < 0.45) and roof ridges
    let rimBoost = 1.0;
    if (roofRimHighlight && (y < 0.42 || y > 2.2)) {
      rimBoost = y < 0.42 ? 1.18 : 1.12;
    }
    cols[i * 3] = Math.min(1.0, c.r * ao * rimBoost * (1.0 - violetShift * 0.15));
    cols[i * 3 + 1] = Math.min(1.0, c.g * ao * rimBoost * (1.0 - violetShift * 0.35));
    cols[i * 3 + 2] = Math.min(1.0, c.b * ao * rimBoost * (1.0 + violetShift * 0.45));
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return g;
}

function createGableRoofGeo(w: number, d: number, h: number): THREE.BufferGeometry {
  // Triangular prism running along X or Z; here ridge runs along X (length w, span d)
  const hw = w * 0.5;
  const hd = d * 0.5;
  const positions = new Float32Array([
    // South slope
    -hw, 0, hd,   hw, 0, hd,   hw, h, 0,
    -hw, 0, hd,   hw, h, 0,   -hw, h, 0,
    // North slope
    hw, 0, -hd,  -hw, 0, -hd, -hw, h, 0,
    hw, 0, -hd,  -hw, h, 0,    hw, h, 0,
    // West gable triangle
    -hw, 0, -hd, -hw, 0, hd,  -hw, h, 0,
    // East gable triangle
    hw, 0, hd,    hw, 0, -hd,  hw, h, 0,
  ]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const uvs = new Float32Array((positions.length / 3) * 2);
  for (let i = 0; i < positions.length / 3; i++) {
    uvs[i * 2] = (positions[i * 3] + hw) / Math.max(1, w);
    uvs[i * 2 + 1] = (positions[i * 3 + 2] + hd) / Math.max(1, d);
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

function createMansardRoofGeo(w: number, d: number, h: number): THREE.BufferGeometry {
  const hw = w * 0.5;
  const hd = d * 0.5;
  const thw = hw * 0.58;
  const thd = hd * 0.58;
  const positions = new Float32Array([
    // South
    -hw, 0, hd,  hw, 0, hd,  thw, h, thd,
    -hw, 0, hd,  thw, h, thd, -thw, h, thd,
    // North
    hw, 0, -hd, -hw, 0, -hd, -thw, h, -thd,
    hw, 0, -hd, -thw, h, -thd, thw, h, -thd,
    // West
    -hw, 0, -hd, -hw, 0, hd, -thw, h, thd,
    -hw, 0, -hd, -thw, h, thd, -thw, h, -thd,
    // East
    hw, 0, hd, hw, 0, -hd, thw, h, -thd,
    hw, 0, hd, thw, h, -thd, thw, h, thd,
    // Top cap
    -thw, h, thd, thw, h, thd, thw, h, -thd,
    -thw, h, thd, thw, h, -thd, -thw, h, -thd,
  ]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const uvs = new Float32Array((positions.length / 3) * 2);
  for (let i = 0; i < positions.length / 3; i++) {
    uvs[i * 2] = (positions[i * 3] + hw) / Math.max(1, w);
    uvs[i * 2 + 1] = (positions[i * 3 + 2] + hd) / Math.max(1, d);
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

export class BuildingKit {
  public readonly group = new THREE.Group();
  public readonly windowMaterial: THREE.MeshStandardMaterial;

  constructor(buildings: BuildingParams[], seed: number, textures: TextureSet) {
    const buckets: GeometryBuckets = {
      plaster: [],
      roof: [],
      wood: [],
      stone: [],
      shutter: [],
      windowGlass: [],
      awningGold: [],
      awningRed: [],
    };

    for (const b of buildings) {
      this.appendBuilding(b, buckets);
    }

    const plasterMat = new THREE.MeshStandardMaterial({
      map: textures.plaster,
      bumpMap: textures.plasterBump,
      bumpScale: 0.045,
      vertexColors: true,
      roughness: 0.86,
    });
    const roofMat = new THREE.MeshStandardMaterial({
      map: textures.roofTiles,
      bumpMap: textures.roofBump,
      bumpScale: 0.085,
      vertexColors: true,
      roughness: 0.72,
    });
    const woodMat = new THREE.MeshStandardMaterial({
      map: textures.wood,
      bumpMap: textures.woodBump,
      bumpScale: 0.06,
      vertexColors: true,
      roughness: 0.84,
    });
    const stoneMat = new THREE.MeshStandardMaterial({
      map: textures.stoneWall,
      bumpMap: textures.stoneBump,
      bumpScale: 0.08,
      vertexColors: true,
      roughness: 0.86,
    });
    const shutterMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.75,
    });
    this.windowMaterial = new THREE.MeshStandardMaterial({
      color: 0xffe49e,
      emissive: 0xffb84d,
      emissiveIntensity: 0.12,
      roughness: 0.35,
    });
    const awningGoldMat = new THREE.MeshStandardMaterial({
      map: textures.awningGold,
      vertexColors: true,
      roughness: 0.8,
      side: THREE.DoubleSide,
    });
    const awningRedMat = new THREE.MeshStandardMaterial({
      map: textures.awningRed,
      vertexColors: true,
      roughness: 0.8,
      side: THREE.DoubleSide,
    });

    const flush = (geos: THREE.BufferGeometry[], mat: THREE.Material, castShadow = true) => {
      if (geos.length === 0) return;
      const merged = mergeGeometries(geos, false);
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = castShadow;
      mesh.receiveShadow = true;
      this.group.add(mesh);
    };

    flush(buckets.plaster, plasterMat, true);
    flush(buckets.roof, roofMat, true);
    flush(buckets.wood, woodMat, false);
    flush(buckets.stone, stoneMat, true);
    flush(buckets.shutter, shutterMat, false);
    flush(buckets.windowGlass, this.windowMaterial, false);
    flush(buckets.awningGold, awningGoldMat, false);
    flush(buckets.awningRed, awningRedMat, false);

    this.buildBackdropSeaOfRoofs(seed, textures);
  }

  private appendBuilding(b: BuildingParams, buckets: GeometryBuckets): void {
    const floorH = SCALE_RULES.floorHeight;
    const totalH = b.floors * floorH;
    const plinthH = b.style === 'dwarf' ? 1.1 : 0.65;
    const bRng = new SeededRNG(b.seed);
    const wallJitter = {
      h: bRng.range(-0.025, 0.025),
      s: bRng.range(-0.08, 0.08),
      l: bRng.range(-0.05, 0.06),
    };
    const roofJitter = {
      h: bRng.range(-0.02, 0.02),
      s: bRng.range(-0.06, 0.07),
      l: bRng.range(-0.04, 0.07),
    };
    const matWorld = new THREE.Matrix4().compose(
      new THREE.Vector3(b.x, b.y, b.z),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), b.rotationY),
      new THREE.Vector3(1, 1, 1)
    );

    const pushPart = (
      bucket: THREE.BufferGeometry[],
      geo: THREE.BufferGeometry,
      lx: number,
      ly: number,
      lz: number,
      color: number,
      rotX = 0,
      rotY = 0,
      ao = 1.0,
      aoTop = -1,
      jitter?: { h: number; s: number; l: number },
      roofRim = false
    ) => {
      if (rotX !== 0) geo.rotateX(rotX);
      if (rotY !== 0) geo.rotateY(rotY);
      geo.translate(lx, ly, lz);
      const painted = paintGeo(geo, color, ao, aoTop, jitter, roofRim);
      painted.applyMatrix4(matWorld);
      bucket.push(painted);
    };

    // 1. Stone foundation plinth
    pushPart(
      buckets.stone,
      new THREE.BoxGeometry(b.width + 0.25, plinthH, b.depth + 0.25),
      0,
      plinthH * 0.5,
      0,
      PALETTE.stone,
      0,
      0,
      0.8
    );

    // 2. Main plaster / wall body with wall-base contact AO, under-eaves AO, and per-house HSL variation
    pushPart(
      buckets.plaster,
      new THREE.BoxGeometry(b.width, totalH, b.depth),
      0,
      totalH * 0.5,
      0,
      b.wallColor,
      0,
      0,
      0.64,
      totalH,
      wallJitter
    );

    // Corner stone quoins or half-timbered beams
    if (b.style === 'capital' || b.style === 'rustic') {
      for (let f = 1; f < b.floors; f++) {
        const beamY = f * floorH;
        pushPart(
          buckets.wood,
          new THREE.BoxGeometry(b.width + 0.16, 0.22, b.depth + 0.16),
          0,
          beamY,
          0,
          PALETTE.wood
        );
      }
      if (b.style === 'capital') {
        // Ornate roof cornice
        pushPart(
          buckets.stone,
          new THREE.BoxGeometry(b.width + 0.35, 0.32, b.depth + 0.35),
          0,
          totalH - 0.1,
          0,
          PALETTE.creamStone
        );
      }
    }

    // Ground-floor arched arcade for tall Capital houses
    if (b.arcade) {
      const cols = Math.max(2, Math.floor(b.width / 3.2));
      for (let c = 0; c <= cols; c++) {
        const px = -b.width * 0.44 + (c / cols) * (b.width * 0.88);
        pushPart(
          buckets.stone,
          new THREE.BoxGeometry(0.45, floorH, 0.65),
          px,
          floorH * 0.5,
          b.depth * 0.5 + 0.3,
          PALETTE.creamStone
        );
      }
      pushPart(
        buckets.stone,
        new THREE.BoxGeometry(b.width + 0.2, 0.45, 0.7),
        0,
        floorH - 0.1,
        b.depth * 0.5 + 0.3,
        PALETTE.creamStone
      );
    }

    // 3. Door (1.0m x 2.1m real scale, centered on front +Z face)
    const doorW = b.style === 'dwarf' ? 1.25 : SCALE_RULES.doorWidth;
    const doorH = b.style === 'dwarf' ? 1.9 : SCALE_RULES.doorHeight;
    pushPart(
      buckets.wood,
      new THREE.BoxGeometry(doorW, doorH, 0.18),
      0,
      plinthH * 0.3 + doorH * 0.5,
      b.depth * 0.5 + 0.04,
      0x6b4324
    );
    if (b.archDoor) {
      pushPart(
        buckets.stone,
        new THREE.BoxGeometry(doorW + 0.36, doorH + 0.25, 0.2),
        0,
        plinthH * 0.3 + doorH * 0.5,
        b.depth * 0.5 + 0.01,
        PALETTE.stone
      );
    }

    // 4. Windows with Shutters & Sills (0.9m x 1.3m) across front & back + sides
    const winW = SCALE_RULES.windowWidth;
    const winH = SCALE_RULES.windowHeight;
    const frontWinCount = Math.max(2, Math.floor(b.width / 3.1));

    for (let f = 0; f < b.floors; f++) {
      const wy = f * floorH + floorH * 0.54;
      for (let wi = 0; wi < frontWinCount; wi++) {
        const wx = -b.width * 0.36 + (wi / Math.max(1, frontWinCount - 1)) * (b.width * 0.72);
        // Skip ground floor center window above door
        if (f === 0 && Math.abs(wx) < 1.1) continue;

        for (const zSide of [-1, 1]) {
          const wz = zSide * (b.depth * 0.5 + 0.03);
          pushPart(buckets.windowGlass, new THREE.BoxGeometry(winW, winH, 0.1), wx, wy, wz, 0xffe49e);
          // 3D Window Frame (top lintel, side jambs, cross muntins) + Sill
          pushPart(buckets.stone, new THREE.BoxGeometry(winW + 0.24, 0.14, 0.22), wx, wy - winH * 0.54, wz + zSide * 0.04, PALETTE.creamStone);
          pushPart(buckets.stone, new THREE.BoxGeometry(winW + 0.2, 0.14, 0.16), wx, wy + winH * 0.54, wz + zSide * 0.03, PALETTE.creamStone);
          for (const jSide of [-1, 1]) {
            pushPart(buckets.wood, new THREE.BoxGeometry(0.09, winH, 0.14), wx + jSide * (winW * 0.5), wy, wz + zSide * 0.03, PALETTE.wood);
          }
          pushPart(buckets.wood, new THREE.BoxGeometry(winW, 0.07, 0.13), wx, wy, wz + zSide * 0.04, PALETTE.wood);
          // Flower window box on select ground/second floor sunlit windows
          if (f === 1 && wi % 2 === 0 && zSide === 1) {
            pushPart(buckets.wood, new THREE.BoxGeometry(winW + 0.12, 0.22, 0.28), wx, wy - winH * 0.54 - 0.14, wz + 0.16, 0x7c4e28);
            pushPart(buckets.shutter, new THREE.BoxGeometry(winW, 0.2, 0.22), wx, wy - winH * 0.54 - 0.01, wz + 0.16, 0x5ca848);
          }
          // Shutters
          if (b.shutters) {
            for (const sSide of [-1, 1]) {
              pushPart(
                buckets.shutter,
                new THREE.BoxGeometry(0.32, winH, 0.08),
                wx + sSide * (winW * 0.5 + 0.19),
                wy,
                wz + zSide * 0.02,
                b.shutterColor
              );
            }
          }
        }
      }

      // Side windows on upper floors
      if (b.depth >= 7.5 && f >= 1) {
        for (const xSide of [-1, 1]) {
          const wx = xSide * (b.width * 0.5 + 0.03);
          pushPart(buckets.windowGlass, new THREE.BoxGeometry(0.1, winH, winW), wx, wy, 0, 0xffe49e);
        }
      }
    }

    // 5. Balcony on floor 2
    if (b.balcony && b.floors >= 2) {
      const by = floorH + 0.1;
      const bz = b.depth * 0.5 + 0.65;
      pushPart(buckets.wood, new THREE.BoxGeometry(3.2, 0.2, 1.3), 0, by, bz, PALETTE.wood);
      pushPart(buckets.wood, new THREE.BoxGeometry(3.2, 0.9, 0.12), 0, by + 0.45, bz + 0.58, 0x4b382a);
    }

    // 6. Striped Market Awning & Signboard
    if (b.awning) {
      const awBucket = (b.awningColor ?? 0xe89c31) === 0xe89c31 ? buckets.awningGold : buckets.awningRed;
      pushPart(
        awBucket,
        new THREE.BoxGeometry(b.width * 0.58, 0.1, 1.65),
        0,
        2.65,
        b.depth * 0.5 + 0.8,
        0xffffff,
        0.38
      );
    }
    if (b.signboard) {
      pushPart(buckets.wood, new THREE.BoxGeometry(0.1, 0.1, 1.1), b.width * 0.35, 3.0, b.depth * 0.5 + 0.55, 0x4b382a);
      pushPart(buckets.wood, new THREE.BoxGeometry(0.08, 0.55, 0.75), b.width * 0.35, 2.65, b.depth * 0.5 + 0.85, 0xdeb978);
    }

    // 7. Roof with 0.4m Eaves Overhang (30-40 deg pitch)
    const roofW = b.width + SCALE_RULES.eavesOverhang * 2;
    const roofD = b.depth + SCALE_RULES.eavesOverhang * 2;
    const roofH = Math.min(b.width, b.depth) * 0.36 + (b.style === 'elf' ? 1.4 : 0);

    let roofGeo: THREE.BufferGeometry;
    if (b.roofType === 'mansard') {
      roofGeo = createMansardRoofGeo(roofW, roofD, roofH * 1.15);
    } else if (b.roofType === 'hip') {
      roofGeo = new THREE.ConeGeometry(Math.max(roofW, roofD) * 0.72, roofH * 1.15, 4);
      roofGeo.rotateY(Math.PI * 0.25);
    } else if (b.roofType === 'shed') {
      roofGeo = createGableRoofGeo(roofW, roofD * 0.9, roofH * 0.7);
    } else {
      roofGeo = createGableRoofGeo(roofW, roofD, roofH);
    }
    pushPart(buckets.roof, roofGeo, 0, totalH - 0.02, 0, b.roofColor, 0, 0, 1.0, -1, roofJitter, true);

    // Bright cream fascia / eaves trim around roof base for crisp anime roof edges
    pushPart(
      buckets.stone,
      new THREE.BoxGeometry(roofW + 0.06, 0.16, roofD + 0.06),
      0,
      totalH - 0.02,
      0,
      0xf5ecd9
    );

    // 8. Dormers
    if (b.dormers) {
      const dCount = b.width > 9 ? 2 : 1;
      for (let di = 0; di < dCount; di++) {
        const dx = dCount === 1 ? 0 : (di === 0 ? -b.width * 0.24 : b.width * 0.24);
        pushPart(buckets.plaster, new THREE.BoxGeometry(1.3, 1.2, 1.4), dx, totalH + roofH * 0.36, b.depth * 0.28, b.wallColor, 0, 0, 1.0, -1, wallJitter);
        pushPart(buckets.roof, createGableRoofGeo(1.5, 1.6, 0.75), dx, totalH + roofH * 0.36 + 0.6, b.depth * 0.28, b.roofColor, 0, Math.PI * 0.5, 1.0, -1, roofJitter, true);
        pushPart(buckets.windowGlass, new THREE.BoxGeometry(0.65, 0.75, 0.1), dx, totalH + roofH * 0.36, b.depth * 0.28 + 0.72, 0xffe49e);
      }
    }

    // 9. Chimney with terracotta pot cap
    if (b.chimney) {
      pushPart(
        buckets.stone,
        new THREE.BoxGeometry(0.85, roofH + 1.4, 0.85),
        b.width * 0.3,
        totalH + (roofH + 1.4) * 0.5 - 0.2,
        -b.depth * 0.18,
        0x9e9389
      );
      pushPart(
        buckets.roof,
        new THREE.CylinderGeometry(0.24, 0.28, 0.45, 8),
        b.width * 0.3,
        totalH + roofH + 1.4,
        -b.depth * 0.18,
        0xc85c3a
      );
    }
  }

  private buildBackdropSeaOfRoofs(seed: number, textures: TextureSet): void {
    // Instanced low-LOD houses stretching outside the river to the bay & side horizons (only 2 draw calls!)
    const rng = new SeededRNG(seed + 777);
    const placements: Array<{ x: number; y: number; z: number; w: number; h: number; d: number; rot: number; wall: number; roof: number }> = [];

    for (let x = -340; x <= 340; x += 15) {
      for (let z = -402; z <= 55; z += 15) {
        // Keep peninsula walkable core + river + west farmland clear
        if (x > -172 && x < 172 && z > -210) continue;
        if (x < -150 && z > -135 && z < 80) continue; // West Farmland
        if (Math.hypot(x - LAYOUT_ANCHORS.castleCenter.x, z - LAYOUT_ANCHORS.castleCenter.z) < 82) continue;
        if (getRiverBankSignedDistance(x, z) < 5) continue;

        const jx = x + rng.range(-3.2, 3.2);
        const jz = z + rng.range(-3.2, 3.2);
        if (getRiverBankSignedDistance(jx, jz) < 4) continue;
        const jy = getTerrainHeight(jx, jz, seed);
        if (jy < -0.1) continue;

        const w = rng.range(7, 11.5);
        const d = rng.range(6.5, 10.5);
        const h = rng.range(7.5, 14.5);
        const roof = rng.chance(0.16)
          ? rng.pick(PALETTE.roofCastleViolet)
          : rng.pick(PALETTE.roofTerracotta);

        placements.push({
          x: jx,
          y: jy,
          z: jz,
          w,
          h,
          d,
          rot: rng.pick([0, Math.PI * 0.5, Math.PI, -Math.PI * 0.5]) + rng.range(-0.15, 0.15),
          wall: rng.pick(PALETTE.plasterColors),
          roof,
        });
      }
    }

    if (placements.length === 0) return;

    const boxGeo = new THREE.BoxGeometry(1, 1, 1);
    const bodyMat = new THREE.MeshStandardMaterial({
      map: textures.plaster,
      bumpMap: textures.plasterBump,
      bumpScale: 0.04,
      roughness: 0.88,
    });
    const bodyInst = new THREE.InstancedMesh(boxGeo, bodyMat, placements.length);
    bodyInst.receiveShadow = true;

    const roofGeo = createGableRoofGeo(1.08, 1.08, 0.42);
    const roofMat = new THREE.MeshStandardMaterial({
      map: textures.roofTiles,
      bumpMap: textures.roofBump,
      bumpScale: 0.07,
      roughness: 0.76,
    });
    const roofInst = new THREE.InstancedMesh(roofGeo, roofMat, placements.length);
    roofInst.receiveShadow = true;

    const dummy = new THREE.Object3D();
    const col = new THREE.Color();

    placements.forEach((p, idx) => {
      dummy.position.set(p.x, p.y + p.h * 0.5, p.z);
      dummy.rotation.set(0, p.rot, 0);
      dummy.scale.set(p.w, p.h, p.d);
      dummy.updateMatrix();
      bodyInst.setMatrixAt(idx, dummy.matrix);
      col.setHex(p.wall).offsetHSL(rng.range(-0.025, 0.025), rng.range(-0.07, 0.07), rng.range(-0.05, 0.07));
      bodyInst.setColorAt(idx, col);

      dummy.position.set(p.x, p.y + p.h - 0.05, p.z);
      dummy.scale.set(p.w, p.w, p.d);
      dummy.updateMatrix();
      roofInst.setMatrixAt(idx, dummy.matrix);
      col.setHex(p.roof).offsetHSL(rng.range(-0.02, 0.02), rng.range(-0.06, 0.08), rng.range(-0.03, 0.08));
      roofInst.setColorAt(idx, col);
    });

    bodyInst.instanceMatrix.needsUpdate = true;
    if (bodyInst.instanceColor) bodyInst.instanceColor.needsUpdate = true;
    roofInst.instanceMatrix.needsUpdate = true;
    if (roofInst.instanceColor) roofInst.instanceColor.needsUpdate = true;

    this.group.add(bodyInst, roofInst);
  }
}
