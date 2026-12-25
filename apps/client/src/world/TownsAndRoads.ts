/**
 * Renders the generated towns (houses via TownHouses, plaza, nation banners) and the road network.
 * Each town is its own group and is hidden beyond VIEW_DISTANCE so far-away houses cost nothing.
 */
import * as THREE from 'three';
import type { TextureSet } from '../textures/PainterlyTextures';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { TownHouses } from './TownHouses';
import { mergeStaticSubtree } from './StaticMeshBatcher';
import { getWalkableSurfaceHeight } from '@shared/terrainMath';
import { getTerrainHeight } from '@shared/terrainMath';
import { NATION_COLORS, roadsideBuildings, roadsideSites, TOWNS, townBuildings, townFarms, townStalls, townWalls, type Field } from '@shared/worldTowns';
import { roadWidth, WORLD_ROAD_CROSSINGS, WORLD_ROADS } from '@shared/worldRoads';
import { BRIDGE_RAMP_EXTRA, evalRiverBridgeDeckProfile } from '@shared/worldRivers';
import { getWaterSurfaceHeight } from '@shared/worldWater';
import { AIR_DOME, SEA_PALACE } from '@shared/undersea';
import { getRegionBlend, weightOf } from '@shared/worldTerrain';
import { caveAt, isUnderground } from '@shared/structurePlans';
import { terrainData } from '@shared/worldTerrainData';
import { townLife } from '@shared/worldTownLife';
import { buildProp, propMaterials, type PropMaterials } from './TownProps';

const CAVE_LIGHT = new THREE.Color(0xffe6cc);
const VIEW_DISTANCE = 1100;
const UNLOAD_DISTANCE = 5000;
const ROAD_STEP = 4;

interface TownView {
  group: THREE.Group;
  x: number;
  z: number;
  kit: TownHouses | null;
  millHub: THREE.Object3D | null;
  built: boolean;
  id: string;
  /** World-space positions outside key lit houses for warm twilight/night window ground light spill. */
  spillAnchors: Array<{ x: number; y: number; z: number }>;
}

export class TownsAndRoads {
  readonly group = new THREE.Group();
  private readonly towns: TownView[] = [];
  private readonly windowMats: THREE.MeshStandardMaterial[] = [];
  private readonly lampGlowMat: THREE.MeshStandardMaterial;
  private readonly lampMetalMat: THREE.MeshStandardMaterial;
  private readonly mills: THREE.Object3D[] = [];
  private readonly stoneMat: THREE.MeshStandardMaterial;
  private readonly woodMat: THREE.MeshStandardMaterial;
  private readonly roofMat: THREE.MeshStandardMaterial;
  private readonly roadMat: THREE.MeshStandardMaterial;
  private readonly propMats: PropMaterials;
  private readonly sharedMaterials = new Set<THREE.Material>();
  private readonly sharedTextures = new Set<THREE.Texture>();
  private unloadedTownCount = 0;
  private readonly roadsGroup = new THREE.Group();
  private readonly roadsideGroup = new THREE.Group();
  private readonly bridgesGroup = new THREE.Group();
  private readonly builtRoadIds = new Set<string>();
  private readonly builtRoadsideIds = new Set<string>();
  private readonly roadsideEntries: Array<{ id: string; x: number; z: number; obj: THREE.Object3D; kit?: TownHouses }> = [];
  private readonly builtCrossingIds = new Set<string>();
  /** Up to 5 reusable warm PointLights positioned at the closest lit windows & street lamps across ALL visible towns. */
  private readonly spillLights: THREE.PointLight[] = [];
  /** Size of the spill light pool: at most this many of them are visible at once. */
  public get spillLightCount(): number {
    return this.spillLights.length;
  }

  /** Everything but the lamps, which also light caves. */
  public get scenery(): THREE.Object3D[] {
    return this.group.children.filter((o) => !(o as THREE.PointLight).isPointLight);
  }

  constructor(
    private readonly seed: number,
    private readonly textures: TextureSet,
  ) {
    for (const t of TOWNS) {
      const g = new THREE.Group();
      g.name = t.id;
      g.visible = false;
      this.group.add(g);
      this.towns.push({ group: g, x: t.x, z: t.z, kit: null, millHub: null, built: false, id: t.id, spillAnchors: [] });
    }
    this.lampMetalMat = new THREE.MeshStandardMaterial({ color: 0x3a404a, metalness: 0.55, roughness: 0.42 });
    this.lampGlowMat = new THREE.MeshStandardMaterial({
      color: 0xfff0c4,
      emissive: 0xffa83c,
      emissiveIntensity: 0.25,
      roughness: 0.25,
    });
    for (let i = 0; i < 5; i++) {
      const pl = new THREE.PointLight(0xffa444, 0, 56, 1.4);
      pl.visible = false;
      this.group.add(pl);
      this.spillLights.push(pl);
    }
    this.stoneMat = new THREE.MeshStandardMaterial({ map: this.textures.stoneWall, bumpMap: this.textures.stoneBump, bumpScale: 0.08, color: 0xc8bfae, roughness: 0.88 });
    this.woodMat = new THREE.MeshStandardMaterial({ map: this.textures.wood, color: 0x8a6a48, roughness: 0.85 });
    this.roofMat = new THREE.MeshStandardMaterial({ map: this.textures.roofTiles, color: 0x9a4a32, roughness: 0.75 });
    this.roadMat = new THREE.MeshStandardMaterial({
      map: this.textures.stoneWall,
      bumpMap: this.textures.stoneBump,
      bumpScale: 0.12,
      vertexColors: true,
      roughness: 0.94,
      metalness: 0.0,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    // Noise-feathered road edge fade so roads blend organically into gravel & dirt terrain (subtler in Region [11] PBR!)
    this.roadMat.customProgramCacheKey = () => 'p3a_feathered_road_v2';
    this.roadMat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec2 aRoadEdge;\nvarying vec2 vRoadEdge;\nvarying vec2 vRoadWorldXZ;')
        .replace(
          '#include <worldpos_vertex>',
          '#include <worldpos_vertex>\nvRoadEdge = aRoadEdge;\nvRoadWorldXZ = (modelMatrix * vec4(transformed, 1.0)).xz;',
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vRoadEdge;\nvarying vec2 vRoadWorldXZ;')
        .replace(
          '#include <map_fragment>',
          /* glsl */ `
          #include <map_fragment>
          // Smooth noise-feathered verge dissolves road ribbon organically into surrounding gravel/earth
          float rN1 = sin(vRoadWorldXZ.x * 0.55 + vRoadWorldXZ.y * 0.41) * 0.5 + 0.5;
          float rN2 = cos(vRoadWorldXZ.x * 1.35 - vRoadWorldXZ.y * 1.15) * 0.5 + 0.5;
          float edgeNoise = (rN1 * 0.6 + rN2 * 0.4 - 0.5) * 0.46;
          float roadAlpha = smoothstep(0.08, 0.88, vRoadEdge.x + edgeNoise);
          // In Region [11] (vRoadEdge.y > 0), blend subtly over the underlying PBR stony-dirt splat so no pale flat strip shows
          float maxOpacity = mix(0.88, 0.44, vRoadEdge.y);
          diffuseColor.rgb = mix(diffuseColor.rgb, vColor.rgb, vRoadEdge.y * 0.55);
          diffuseColor.a *= roadAlpha * maxOpacity;
          `,
        );
    };
    this.propMats = propMaterials(this.textures);
    // Register shared materials & textures so unloadTown() never disposes shared assets
    for (const m of [this.lampMetalMat, this.lampGlowMat, this.stoneMat, this.woodMat, this.roofMat, this.roadMat]) {
      this.sharedMaterials.add(m);
    }
    for (const m of Object.values(this.propMats)) {
      if (m instanceof THREE.Material) this.sharedMaterials.add(m);
    }
    for (const tex of Object.values(this.textures)) {
      if (tex instanceof THREE.Texture) this.sharedTextures.add(tex);
    }
    this.roadsGroup.name = 'roads';
    this.roadsideGroup.name = 'roadside';
    this.bridgesGroup.name = 'river_bridges';
    this.group.add(this.roadsGroup, this.roadsideGroup, this.bridgesGroup);
    this.syncLoadedTiles();
  }

  /** Incrementally builds road meshes, auto-generated river bridges/fords, and roadside props as tiles load. */
  public syncLoadedTiles(): void {
    this.syncRoads();
    this.syncCrossings();
    this.syncRoadside();
  }

  /** Builds a town the first time the camera comes near (keeps start-up fast). */
  private buildTown(v: TownView): void {
    const t = TOWNS.find((s) => s.id === v.id)!;
    const buildings = townBuildings(t, this.seed);
    const kit = new TownHouses(buildings, this.textures);
    v.group.add(kit.group);
    v.kit = kit;
    this.windowMats.push(kit.windowMaterial);

    // Record house-front window spill anchors & place Aurelia street lanterns around plaza for EVERY town
    v.spillAnchors.length = 0;
    const sorted = [...buildings].sort((a, b) => b.z - a.z);
    for (const b of sorted) {
      const by = getWalkableSurfaceHeight(b.x, b.z, this.seed);
      const ax = b.x + Math.sin(b.rotationY) * (b.depth * 0.55 + 2.2);
      const az = b.z + Math.cos(b.rotationY) * (b.depth * 0.55 + 2.2);
      if (v.spillAnchors.every((p) => Math.hypot(p.x - ax, p.z - az) > 15)) {
        v.spillAnchors.push({ x: ax, y: by + 3.6, z: az });
      }
      if (v.spillAnchors.length >= 6) break;
    }

    // Instanced Aurelia town street lanterns (2 draw calls per town: poles + warm emissive lantern glass)
    const info = t.town!;
    const y = getWalkableSurfaceHeight(t.x, t.z, this.seed);
    const plazaR = info.size === 'capital' ? 22 : info.size === 'town' ? 16 : 10;
    const lampCount = info.size === 'capital' ? 6 : info.size === 'town' ? 4 : 3;
    const poleGeo = lanternPost();
    const glassGeo = new THREE.CylinderGeometry(0.2, 0.13, 0.46, 6).translate(0, 3.83, 0);
    const poleInst = new THREE.InstancedMesh(poleGeo, this.lampMetalMat, lampCount);
    const glassInst = new THREE.InstancedMesh(glassGeo, this.lampGlowMat, lampCount);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < lampCount; i++) {
      const a = (i / lampCount) * Math.PI * 2 + 0.65;
      const lx = t.x + Math.sin(a) * (plazaR + 3.5);
      const lz = t.z + Math.cos(a) * (plazaR + 3.5);
      const ly = getWalkableSurfaceHeight(lx, lz, this.seed);
      dummy.position.set(lx, ly, lz);
      dummy.rotation.set(0, a, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      poleInst.setMatrixAt(i, dummy.matrix);
      glassInst.setMatrixAt(i, dummy.matrix);
      if (v.spillAnchors.every((p) => Math.hypot(p.x - lx, p.z - lz) > 12)) {
        v.spillAnchors.push({ x: lx, y: ly + 3.6, z: lz });
      }
    }
    poleInst.instanceMatrix.needsUpdate = true;
    glassInst.instanceMatrix.needsUpdate = true;
    v.group.add(poleInst, glassInst);
    const plaza = new THREE.Mesh(
      new THREE.CircleGeometry(plazaR, 40),
      new THREE.MeshStandardMaterial({ map: this.textures.stoneWall, color: info.style === 'orc' ? 0x8a7a64 : 0xcfc4b0, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2 }),
    );
    plaza.rotation.x = -Math.PI / 2;
    plaza.position.set(t.x, y + 0.05, t.z);
    plaza.receiveShadow = true;
    v.group.add(plaza);
    // Nation banners around the plaza.
    const color = NATION_COLORS[info.nation] ?? 0x8a7a64;
    const n = info.size === 'capital' ? 6 : info.size === 'town' ? 4 : 2;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + 0.3;
      v.group.add(banner(t.x + Math.sin(a) * (plazaR + 2), getWalkableSurfaceHeight(t.x + Math.sin(a) * (plazaR + 2), t.z + Math.cos(a) * (plazaR + 2), this.seed), t.z + Math.cos(a) * (plazaR + 2), a, color, info.size === 'capital' ? 9 : 6));
    }
    // Well / fountain in the middle.
    const well = new THREE.Group();
    const stone = new THREE.MeshStandardMaterial({ map: this.textures.stoneWall, color: 0xbab0a0, roughness: 0.85 });
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.4, 0.9, 20, 1, true), stone);
    rim.position.y = 0.45;
    const water = new THREE.Mesh(new THREE.CircleGeometry(2.1, 20), new THREE.MeshStandardMaterial({ color: 0x3a7aa8, roughness: 0.15, metalness: 0.2 }));
    water.rotation.x = -Math.PI / 2;
    water.position.y = 0.6;
    well.add(rim, water);
    for (const m of [rim]) m.castShadow = true;
    well.position.set(t.x, y, t.z);
    v.group.add(well);

    this.buildWalls(t, v.group);
    for (const p of townLife(t, this.seed).props) v.group.add(buildProp(p, this.propMats, this.seed));
    for (const st of townStalls(t, this.seed)) v.group.add(stall(st.x, getWalkableSurfaceHeight(st.x, st.z, this.seed), st.z, st.rot, st.color, this.woodMat));
    const farms = townFarms(t, this.seed);
    for (const f of farms.fields) v.group.add(this.field(f));
    v.millHub = null;
    if (farms.windmill) {
      const m = farms.windmill;
      const mill = this.windmill(v);
      mill.position.set(m.x, getTerrainHeight(m.x, m.z, this.seed), m.z);
      mill.rotation.y = m.rot;
      v.group.add(mill);
    }
    // one mesh per material: the houses are merged already, the sails turn
    const skip = new Set<THREE.Object3D>([kit.group]);
    if (v.millHub) {
      mergeStaticSubtree(v.millHub, new Set(), this.sharedMaterials);
      skip.add(v.millHub);
    }
    mergeStaticSubtree(v.group, skip, this.sharedMaterials);
    v.built = true;
  }

  /** Disposes owned geometries, materials and textures for a distant town (> 5 km) so VRAM & JS heap stay bounded. */
  private unloadTown(v: TownView): void {
    if (!v.built) return;
    if (v.kit) {
      const idx = this.windowMats.indexOf(v.kit.windowMaterial);
      if (idx >= 0) this.windowMats.splice(idx, 1);
      v.kit = null;
    }
    if (v.millHub) {
      const idx = this.mills.indexOf(v.millHub);
      if (idx >= 0) this.mills.splice(idx, 1);
      v.millHub = null;
    }

    const disposedGeos = new Set<THREE.BufferGeometry>();
    const disposedMats = new Set<THREE.Material>();
    const disposedTex = new Set<THREE.Texture>();

    v.group.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry instanceof THREE.BufferGeometry && !disposedGeos.has(mesh.geometry)) {
        disposedGeos.add(mesh.geometry);
        mesh.geometry.dispose();
      }
      const mats = mesh.material ? (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) : [];
      for (const mat of mats) {
        if (!mat || this.sharedMaterials.has(mat) || disposedMats.has(mat)) continue;
        disposedMats.add(mat);
        for (const val of Object.values(mat as unknown as Record<string, unknown>)) {
          if (val instanceof THREE.Texture && !this.sharedTextures.has(val) && !disposedTex.has(val)) {
            disposedTex.add(val);
            val.dispose();
          }
        }
        mat.dispose();
      }
    });

    v.group.clear();
    v.group.visible = false;
    v.spillAnchors.length = 0;
    v.built = false;
    this.unloadedTownCount++;
  }

  public getStats(): { totalTowns: number; loadedTowns: number; unloadedCount: number } {
    let loadedTowns = 0;
    for (const v of this.towns) if (v.built) loadedTowns++;
    return { totalTowns: this.towns.length, loadedTowns, unloadedCount: this.unloadedTownCount };
  }

  private syncRoads(): void {
    const mat = this.roadMat;
    for (const r of WORLD_ROADS) {
      if (this.builtRoadIds.has(r.id)) continue;
      if (
        terrainData.isActive &&
        !r.points.every(([x, z]) => terrainData.getTilesInRadius(x, z, 12).every(({ tx, tz }) => terrainData.hasTile(tx, tz)))
      ) {
        continue;
      }
      // Resample the polyline every ROAD_STEP metres.
      const pts: Array<[number, number]> = [];
      for (let i = 1; i < r.points.length; i++) {
        const [x0, z0] = r.points[i - 1];
        const [x1, z1] = r.points[i];
        const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / ROAD_STEP));
        for (let s = 0; s < n; s++) pts.push([x0 + ((x1 - x0) * s) / n, z0 + ((z1 - z0) * s) / n]);
      }
      pts.push(r.points[r.points.length - 1]);
      const half = roadWidth(r.kind) / 2;
      const pos: number[] = [];
      const col: number[] = [];
      const uv: number[] = [];
      const edgeAttr: number[] = [];
      const idx: number[] = [];
      const baseDefault = r.kind === 'main' ? new THREE.Color(0xa89270) : new THREE.Color(0x9a8462);
      const edgeDefault = baseDefault.clone().multiplyScalar(0.78);
      // Region [11] roadbed palette: warm red-brown dusty gravel track matching calibrated PBR ground
      const baseR11 = r.kind === 'main' ? new THREE.Color(0x6d4e42) : new THREE.Color(0x61443a);
      const edgeR11 = new THREE.Color(0x553b33);
      const tmpC = new THREE.Color();
      let dist = 0;
      // 5-column feathered profile: outer verges fade to alpha=0 while inner track holds full compacted gravel
      const cols: ReadonlyArray<readonly [number, number, number]> = [
        [0, -half * 1.38, 0.0],
        [1, -half * 0.68, 0.85],
        [2, 0.0, 1.0],
        [3, half * 0.68, 0.85],
        [4, half * 1.38, 0.0],
      ];
      for (let i = 0; i < pts.length; i++) {
        const [x, z] = pts[i];
        const [ax, az] = pts[Math.max(0, i - 1)];
        const [bx, bz] = pts[Math.min(pts.length - 1, i + 1)];
        let tx = bx - ax;
        let tz = bz - az;
        const tl = Math.hypot(tx, tz) || 1;
        tx /= tl;
        tz /= tl;
        if (i > 0) dist += Math.hypot(x - pts[i - 1][0], z - pts[i - 1][1]);
        const r11W = weightOf(getRegionBlend(x, z, this.seed), '11');
        const indoors = isUnderground(x, z);
        for (const [k, off, edgeW] of cols) {
          const vx = x - tz * off;
          const vz = z + tx * off;
          const h = getWalkableSurfaceHeight(vx, vz, this.seed);
          const wy = getWaterSurfaceHeight(vx, vz);
          // Hug terrain cleanly; outer feathered edges sit slightly tighter so zero ribbon lip floats
          const lift = k === 0 || k === 4 ? 0.06 : 0.13;
          const yPos = h < wy ? h + 0.15 : h + lift;
          pos.push(vx, yPos, vz);
          const isCenter = k === 2;
          tmpC.copy(isCenter ? baseDefault : edgeDefault);
          if (r11W > 0.02) {
            tmpC.lerp(isCenter ? baseR11 : edgeR11, r11W);
          }
          col.push(tmpC.r, tmpC.g, tmpC.b);
          uv.push((off / 3.2) + 0.5, dist / 5.5);
          edgeAttr.push(indoors ? 0 : edgeW, r11W); // caves have their own floor
        }
        if (i > 0) {
          const a = (i - 1) * 5;
          const b = i * 5;
          for (let q = 0; q < 4; q++) {
            idx.push(a + q, a + q + 1, b + q, a + q + 1, b + q + 1, b + q);
          }
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geo.setAttribute('aRoadEdge', new THREE.Float32BufferAttribute(edgeAttr, 2));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, mat);
      mesh.receiveShadow = true;
      mesh.renderOrder = 2;
      mesh.name = r.id;
      this.roadsGroup.add(mesh);
      this.builtRoadIds.add(r.id);
    }
  }

  /** Builds visible arched stone bridges and shallow cobble fords for all auto-detected river crossings. */
  private syncCrossings(): void {
    for (const c of WORLD_ROAD_CROSSINGS) {
      if (this.builtCrossingIds.has(c.id)) continue;
      const halfLCheck = c.bridgeLength * 0.5 + BRIDGE_RAMP_EXTRA;
      const sinCheck = Math.sin(c.roadYaw);
      const cosCheck = Math.cos(c.roadYaw);
      if (
        terrainData.isActive &&
        (!terrainData.hasTileAtWorld(c.x, c.z) ||
          !terrainData.hasTileAtWorld(c.x - sinCheck * halfLCheck, c.z - cosCheck * halfLCheck) ||
          !terrainData.hasTileAtWorld(c.x + sinCheck * halfLCheck, c.z + cosCheck * halfLCheck))
      ) {
        continue;
      }

      const g = new THREE.Group();
      g.name = c.id;
      g.position.set(c.x, 0, c.z);
      // Matches sampleRiverBridgeDeckHeight local frame: roadYaw = atan2(dx, dz) -> +Z local is along road
      g.rotation.y = c.roadYaw;

      if (c.crossingKind === 'bridge') {
        const halfL = c.bridgeLength * 0.5;
        const totalHalfL = halfL + BRIDGE_RAMP_EXTRA;
        const totalLen = totalHalfL * 2;
        const deckW = c.halfWidth * 2;
        const segs = Math.max(12, Math.ceil(totalLen / 4));
        const segLen = totalLen / segs;
        const sinY = Math.sin(c.roadYaw);
        const cosY = Math.cos(c.roadYaw);

        for (let i = 0; i < segs; i++) {
          const z0 = -totalHalfL + (i + 0.5) * segLen;
          const deckTop = evalRiverBridgeDeckProfile(c, z0);
          if (deckTop === null) continue;
          const yPrev = evalRiverBridgeDeckProfile(c, z0 - segLen * 0.5) ?? deckTop;
          const yNext = evalRiverBridgeDeckProfile(c, z0 + segLen * 0.5) ?? deckTop;
          const slopeAngle = Math.atan2(yNext - yPrev, segLen);
          const wx = c.x + sinY * z0;
          const wz = c.z + cosY * z0;
          const groundH = getTerrainHeight(wx, wz, this.seed);
          // Skip segments fully buried inside the riverbank approach
          if (deckTop < groundH - 0.18) continue;

          const slab = new THREE.Mesh(new THREE.BoxGeometry(deckW, 0.72, segLen + 0.3), this.stoneMat);
          slab.position.set(0, deckTop - 0.36, z0);
          slab.rotation.x = -slopeAngle;
          slab.castShadow = slab.receiveShadow = true;
          g.add(slab);

          // Low stone parapets along left and right edges where deck rises above the bank
          if (deckTop > groundH + 0.12) {
            const wallH = Math.min(0.95, 0.35 + (deckTop - groundH) * 0.45);
            for (const side of [-1, 1]) {
              const wall = new THREE.Mesh(new THREE.BoxGeometry(0.42, wallH, segLen + 0.12), this.stoneMat);
              wall.position.set(side * (c.halfWidth + 0.16), deckTop + wallH * 0.46, z0);
              wall.rotation.x = -slopeAngle;
              wall.castShadow = wall.receiveShadow = true;
              g.add(wall);
            }
          }
        }

        // Support stone piers anchored into the riverbed
        const pierCount = Math.max(2, Math.floor(c.bridgeLength / 18));
        for (let p = 0; p < pierCount; p++) {
          const t = pierCount === 1 ? 0.5 : p / (pierCount - 1);
          const pz = -halfL * 0.6 + halfL * 1.2 * t;
          const deckAtPier = evalRiverBridgeDeckProfile(c, pz) ?? c.deckY;
          const pierH = Math.max(5, c.depth + 4.5);
          const pier = new THREE.Mesh(new THREE.BoxGeometry(deckW * 0.86, pierH, 1.8), this.stoneMat);
          pier.position.set(0, deckAtPier - 0.4 - pierH * 0.5, pz);
          pier.castShadow = pier.receiveShadow = true;
          g.add(pier);
        }
      } else {
        // Shallow wadeable stone ford: submerged cobble apron + wooden guide posts on both banks
        const apron = new THREE.Mesh(new THREE.BoxGeometry(c.halfWidth * 2.2, 0.3, c.bridgeLength), this.stoneMat);
        apron.position.set(0, c.deckY - 0.08, 0);
        apron.receiveShadow = true;
        g.add(apron);
        for (const end of [-1, 1]) {
          for (const side of [-1, 1]) {
            const post = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 2.2, 6), this.woodMat);
            post.position.set(side * (c.halfWidth + 0.5), c.waterY + 0.85, end * (c.bridgeLength * 0.48));
            post.castShadow = true;
            g.add(post);
          }
        }
      }

      this.bridgesGroup.add(g);
      this.builtCrossingIds.add(c.id);
    }
  }

  private buildWalls(t: (typeof TOWNS)[number], parent: THREE.Group): void {
    const w = townWalls(t);
    if (!w) return;
    const wallGroup = new THREE.Group();
    wallGroup.add(this.townWall(t, w));
    for (const tw of w.towers) {
      const y = getTerrainHeight(tw.x, tw.z, this.seed);
      const body = new THREE.Mesh(new THREE.CylinderGeometry(tw.radius, tw.radius * 1.12, tw.height + 3, 14), this.stoneMat);
      body.position.set(tw.x, y + (tw.height - 3) / 2, tw.z);
      body.castShadow = true;
      const roof = new THREE.Mesh(new THREE.ConeGeometry(tw.radius * 1.3, tw.radius * 2.2, 14), this.roofMat);
      roof.position.set(tw.x, y + tw.height + tw.radius * 1.1, tw.z);
      roof.castShadow = true;
      wallGroup.add(body, roof);
    }
    for (const g of w.gates) {
      const y = getTerrainHeight(g.x, g.z, this.seed);
      // arch over the gate opening
      const arch = new THREE.Mesh(new THREE.TorusGeometry(6, 1.0, 8, 16, Math.PI), this.stoneMat);
      arch.position.set(g.x, y + w.height - 3, g.z);
      arch.rotation.y = g.rot;
      arch.castShadow = true;
      wallGroup.add(arch);
    }
    parent.add(wallGroup);
  }

  /**
   * The whole curtain wall as one mesh: faces run on from segment to segment with the masonry measured along the wall,
   * so no joint shows, and the battlements ride on top. Open ends (gates) are closed.
   */
  private townWall(t: (typeof TOWNS)[number], w: NonNullable<ReturnType<typeof townWalls>>): THREE.Mesh {
    const TILE = 4;
    const pos: number[] = [];
    const uv: number[] = [];
    type P = [number, number, number];
    const quad = (p: P, q: P, r: P, s: P, u0: number, u1: number, v0: number, v1: number): void => {
      pos.push(...p, ...q, ...r, ...p, ...r, ...s);
      uv.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1);
    };
    const half = w.thickness / 2;
    const n = w.segments.length;
    // both ends of a segment on the circle around the town, shared with the neighbour when there is one
    const R = Math.hypot(w.segments[0].x - t.x, w.segments[0].z - t.z);
    const step = 2 * Math.asin(Math.min(1, (w.segments[0].length - 0.4) / (2 * R)));
    const gap = (i: number, j: number): boolean => {
      const d = w.segments[j].rot - w.segments[i].rot;
      return Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) > step * 1.5;
    };
    const corner = R / Math.cos(step / 2);
    const at = (a: number, off: number, y: number): P => [t.x + Math.sin(a) * (corner + off), y, t.z + Math.cos(a) * (corner + off)];
    const ground = (a: number): number => getTerrainHeight(t.x + Math.sin(a) * R, t.z + Math.cos(a) * R, this.seed);
    let run = 0;
    for (let i = 0; i < n; i++) {
      const s = w.segments[i];
      const [a0, a1] = [s.rot - step / 2, s.rot + step / 2];
      const len = 2 * corner * Math.sin(step / 2);
      const [g0, g1] = [ground(a0), ground(a1)];
      const [u0, u1] = [run / TILE, (run + len) / TILE];
      run += len;
      const [b0, b1, t0, t1] = [g0 - 3, g1 - 3, g0 + w.height, g1 + w.height];
      const vt = (w.height + 3) / TILE;
      quad(at(a0, half, b0), at(a1, half, b1), at(a1, half, t1), at(a0, half, t0), u0, u1, 0, vt);
      quad(at(a1, -half, b1), at(a0, -half, b0), at(a0, -half, t0), at(a1, -half, t1), u1, u0, 0, vt);
      quad(at(a0, half, t0), at(a1, half, t1), at(a1, -half, t1), at(a0, -half, t0), u0, u1, 0, w.thickness / TILE);
      if (n < 2 || gap((i + n - 1) % n, i)) quad(at(a0, -half, b0), at(a0, half, b0), at(a0, half, t0), at(a0, -half, t0), 0, w.thickness / TILE, 0, vt);
      if (n < 2 || gap(i, (i + 1) % n)) quad(at(a1, half, b1), at(a1, -half, b1), at(a1, -half, t1), at(a1, half, t1), 0, w.thickness / TILE, 0, vt);
      // battlements
      for (const k of [0.25, 0.75]) {
        const m = a0 + (a1 - a0) * k;
        const y = g0 + (g1 - g0) * k + w.height - 0.1;
        const d = 0.6 / corner;
        const o = half + 0.1;
        const top = y + 1.1;
        const v = 1.1 / TILE;
        const um = u0 + (u1 - u0) * k;
        quad(at(m - d, o, y), at(m + d, o, y), at(m + d, o, top), at(m - d, o, top), um, um + 0.3, 0, v);
        quad(at(m + d, -o, y), at(m - d, -o, y), at(m - d, -o, top), at(m + d, -o, top), um, um + 0.3, 0, v);
        quad(at(m - d, -o, y), at(m - d, o, y), at(m - d, o, top), at(m - d, -o, top), um, um + 0.45, 0, v);
        quad(at(m + d, o, y), at(m + d, -o, y), at(m + d, -o, top), at(m + d, o, top), um, um + 0.45, 0, v);
        quad(at(m - d, o, top), at(m + d, o, top), at(m + d, -o, top), at(m - d, -o, top), um, um + 0.3, 0, 0.45);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, this.stoneMat);
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  }

  private field(f: Field): THREE.Mesh {
    const nx = 8;
    const nz = 10;
    const geo = new THREE.PlaneGeometry(f.width, f.depth, nx, nz);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const colors: number[] = [];
    const base = { wheat: 0xd9b75a, green: 0x6fa83f, plowed: 0x7a5a3a, flowers: 0xc07ab0 }[f.crop];
    const dark = new THREE.Color(base).multiplyScalar(0.75);
    const light = new THREE.Color(base);
    const c = Math.cos(f.rot);
    const sn = Math.sin(f.rot);
    for (let i = 0; i < pos.count; i++) {
      const lx = pos.getX(i);
      const lz = pos.getZ(i);
      // rotate local -> world like Object3D.rotation.y = rot
      const wx = f.x + lx * c + lz * sn;
      const wz = f.z - lx * sn + lz * c;
      pos.setXYZ(i, wx, getTerrainHeight(wx, wz, this.seed) + 0.12, wz);
      const stripe = Math.floor((lx + f.width / 2) / (f.width / nx)) % 2 === 0;
      const col = stripe ? light : dark;
      colors.push(col.r, col.g, col.b);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -2 }));
    mesh.receiveShadow = true;
    return mesh;
  }

  private windmill(v?: TownView): THREE.Group {
    const g = new THREE.Group();
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 3, 10, 12), this.stoneMat);
    tower.position.y = 5;
    tower.castShadow = true;
    const cap = new THREE.Mesh(new THREE.ConeGeometry(2.4, 3, 12), this.roofMat);
    cap.position.y = 11.5;
    cap.castShadow = true;
    const hub = new THREE.Group();
    hub.position.set(0, 9.5, 2.3);
    const sailMat = new THREE.MeshStandardMaterial({ color: 0xefe6d2, roughness: 0.9, side: THREE.DoubleSide });
    for (let i = 0; i < 4; i++) {
      const arm = new THREE.Group();
      arm.rotation.z = (i * Math.PI) / 2;
      const beam = new THREE.Mesh(new THREE.BoxGeometry(0.25, 7, 0.2), this.woodMat);
      beam.position.y = 3.5;
      const sail = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 5.2), sailMat);
      sail.position.set(0.9, 4, 0.05);
      arm.add(beam, sail);
      hub.add(arm);
    }
    g.add(tower, cap, hub);
    this.mills.push(hub);
    if (v) v.millHub = hub;
    return g;
  }

  /** Inns and watchtowers along the roads (built incrementally as tiles load, unloaded beyond 5 km). */
  private syncRoadside(): void {
    const inns = roadsideBuildings(this.seed, true).filter((b) => !this.builtRoadsideIds.has(b.id));
    for (const b of inns) {
      const kit = new TownHouses([b], this.textures);
      this.windowMats.push(kit.windowMaterial);
      this.roadsideGroup.add(kit.group);
      this.builtRoadsideIds.add(b.id);
      this.roadsideEntries.push({ id: b.id, x: b.x, z: b.z, obj: kit.group, kit });
    }
    for (const s of roadsideSites(this.seed, true)) {
      if (s.kind !== 'watchtower' || this.builtRoadsideIds.has(s.id)) continue;
      const y = getTerrainHeight(s.x, s.z, this.seed);
      const t = new THREE.Group();
      const base = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.7, 9, 12), this.stoneMat);
      base.position.y = 3.5;
      const deck = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.2, 0.5, 12), this.woodMat);
      deck.position.y = 8.3;
      const roof = new THREE.Mesh(new THREE.ConeGeometry(3.6, 3.2, 12), this.roofMat);
      roof.position.y = 12.2;
      for (let i = 0; i < 4; i++) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 2.8, 6), this.woodMat);
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        post.position.set(Math.sin(a) * 2.8, 9.9, Math.cos(a) * 2.8);
        t.add(post);
      }
      for (const m of [base, deck, roof]) m.castShadow = true;
      t.add(base, deck, roof);
      t.position.set(s.x, y, s.z);
      this.roadsideGroup.add(t);
      this.builtRoadsideIds.add(s.id);
      this.roadsideEntries.push({ id: s.id, x: s.x, z: s.z, obj: t });
    }
  }

  /** Disposes an object tree's owned geometries, materials and textures (skipping shared ones). */
  private disposeSubtree(root: THREE.Object3D): void {
    const disposedGeos = new Set<THREE.BufferGeometry>();
    const disposedMats = new Set<THREE.Material>();
    const disposedTex = new Set<THREE.Texture>();
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry instanceof THREE.BufferGeometry && !disposedGeos.has(mesh.geometry)) {
        disposedGeos.add(mesh.geometry);
        mesh.geometry.dispose();
      }
      const mats = mesh.material ? (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) : [];
      for (const mat of mats) {
        if (!mat || this.sharedMaterials.has(mat) || disposedMats.has(mat)) continue;
        disposedMats.add(mat);
        for (const val of Object.values(mat as unknown as Record<string, unknown>)) {
          if (val instanceof THREE.Texture && !this.sharedTextures.has(val) && !disposedTex.has(val)) {
            disposedTex.add(val);
            val.dispose();
          }
        }
        mat.dispose();
      }
    });
  }

  /** Lamps of the region structures share the light pool; those inside caves burn by day as well. */
  public extraLights: ReadonlyArray<{ x: number; y: number; z: number; inside: boolean; color: number; baked?: boolean; deep?: boolean }> = [];

  /** How far timbers, window frames and yard clutter are drawn (m); set by the quality tier. */
  public detailReach = 260;

  update(cameraPos: THREE.Vector3, nightFactor: number, maxSpillLights = 5, elapsed?: number): boolean {
    let builtAny = false;
    const tSec = elapsed !== undefined ? elapsed : performance.now() * 0.001;
    const spin = tSec * 0.6;
    for (const m of this.mills) m.rotation.z = spin;
    // forge embers flicker
    this.propMats.ember.emissiveIntensity = 1.3 + Math.sin(spin * 23) * 0.25 + Math.sin(spin * 57) * 0.15;

    const candidates: Array<{ x: number; y: number; z: number; distSq: number; color: number; inside: boolean; baked?: boolean; deep?: boolean }> = [];

    // Unload distant roadside inns & watchtowers (> 5 km) so VRAM stays bounded across continent teleports
    for (let i = this.roadsideEntries.length - 1; i >= 0; i--) {
      const e = this.roadsideEntries[i];
      if (Math.hypot(e.x - cameraPos.x, e.z - cameraPos.z) > UNLOAD_DISTANCE) {
        if (e.kit) {
          const idx = this.windowMats.indexOf(e.kit.windowMaterial);
          if (idx >= 0) this.windowMats.splice(idx, 1);
        }
        this.disposeSubtree(e.obj);
        this.roadsideGroup.remove(e.obj);
        this.builtRoadsideIds.delete(e.id);
        this.roadsideEntries.splice(i, 1);
      } else e.kit?.setDetail(cameraPos, this.detailReach);
    }

    for (const v of this.towns) {
      const dist = Math.hypot(v.x - cameraPos.x, v.z - cameraPos.z);
      if (v.built && dist > UNLOAD_DISTANCE) {
        this.unloadTown(v);
        continue;
      }
      const near = dist < VIEW_DISTANCE;
      if (near && !v.built) {
        if (!terrainData.isActive || terrainData.getTilesInRadius(v.x, v.z, 260).every(({ tx, tz }) => terrainData.hasTile(tx, tz))) {
          this.buildTown(v);
          builtAny = true;
        }
      }
      v.group.visible = near && v.built;
      if (v.group.visible) v.kit?.setDetail(cameraPos, this.detailReach);
      if (v.group.visible && dist < 520 && nightFactor > 0.22 && maxSpillLights > 0) {
        for (const a of v.spillAnchors) {
          const dx = a.x - cameraPos.x;
          const dz = a.z - cameraPos.z;
          candidates.push({ x: a.x, y: a.y, z: a.z, distSq: dx * dx + dz * dz, color: 0xffa444, inside: false });
        }
      }
    }

    let outsideDome = false;
    if (maxSpillLights > 0) {
      const underground = caveAt(cameraPos.x, cameraPos.z) !== null;
      for (const a of this.extraLights) {
        const dx = a.x - cameraPos.x;
        const dz = a.z - cameraPos.z;
        const distSq = dx * dx + dz * dz;
        if (a.deep) {
          if (cameraPos.y > -20) continue;
          // from outside the dome the lamps of the square in front of the palace are the ones to see
          outsideDome = Math.hypot(SEA_PALACE.x - cameraPos.x, SEA_PALACE.z - cameraPos.z) > AIR_DOME.r + 4;
          const rank = outsideDome ? (a.x - SEA_PALACE.x - 22) ** 2 + (a.z - SEA_PALACE.z) ** 2 : distSq;
          if (distSq < 220 * 220) candidates.push({ x: a.x, y: a.y, z: a.z, distSq: rank, color: a.color, inside: false, deep: true });
          continue;
        }
        if (distSq > (a.inside ? 60 * 60 : 300 * 300) || (a.inside ? !underground && distSq > 40 * 40 : underground || nightFactor <= 0.22)) continue;
        candidates.push({ x: a.x, y: a.y, z: a.z, distSq, color: a.color, inside: a.inside, baked: a.baked });
      }
    }

    // Warm golden windows & street lanterns pop against cool twilight/dusk sky with physical HDR bloom (> 1.04)
    const winEmissive = 0.08 + nightFactor * 2.85;
    for (const m of this.windowMats) {
      m.emissive.setHex(0xffb44c);
      m.emissiveIntensity = winEmissive;
    }
    this.lampGlowMat.emissiveIntensity = 0.22 + nightFactor * 2.95;

    // Assign up to `maxSpillLights` warm PointLights to the closest lit windows & street lamps across ALL visible towns
    candidates.sort((a, b) => a.distSq - b.distSq);
    const activeCount = Math.min(this.spillLights.length, maxSpillLights, candidates.length);
    const spillIntensity = nightFactor * 68.0;
    // painted lamps fade out before another one takes their place
    const cut = activeCount < candidates.length ? Math.sqrt(candidates[activeCount].distSq) : Infinity;
    for (let i = 0; i < this.spillLights.length; i++) {
      const pl = this.spillLights[i];
      if (i < activeCount) {
        const c = candidates[i];
        pl.visible = true;
        pl.position.set(c.x, c.y, c.z);
        // light on a wall is much paler than the flame itself
        pl.color.setHex(c.color);
        if (c.inside) pl.color.lerp(CAVE_LIGHT, 0.5);
        pl.intensity = c.deep ? (outsideDome ? 52 : 24) : c.inside ? 30 : spillIntensity;
        pl.distance = c.baked ? 13 : 56;
        if (c.baked) pl.intensity = 7 * Math.min(1, (cut - Math.sqrt(c.distSq)) / 4) * (1 + 0.1 * Math.sin((elapsed ?? 0) * 9 + c.x) * Math.sin((elapsed ?? 0) * 5.3 + c.z));
      } else {
        pl.visible = false;
        pl.intensity = 0;
      }
    }

    return builtAny;
  }
}

/** A pole with a cloth banner in the nation's colour. */
/** Street lantern: stepped foot, slender post with a collar, a cage under a pointed cap. */
function lanternPost(): THREE.BufferGeometry {
  const cyl = (r0: number, r1: number, h: number, y: number, n = 8): THREE.BufferGeometry => new THREE.CylinderGeometry(r0, r1, h, n).translate(0, y, 0);
  const bars = Array.from({ length: 6 }, (_, i) => {
    const a = (i / 6) * Math.PI * 2;
    return new THREE.BoxGeometry(0.03, 0.5, 0.03).translate(Math.sin(a) * 0.19, 3.83, Math.cos(a) * 0.19);
  });
  return mergeGeometries([
    cyl(0.2, 0.27, 0.28, 0.1), cyl(0.11, 0.17, 0.4, 0.42), cyl(0.055, 0.085, 2.9, 2.05), cyl(0.12, 0.12, 0.07, 2.9), cyl(0.12, 0.06, 0.14, 3.48),
    cyl(0.24, 0.17, 0.06, 3.57, 6), cyl(0.27, 0.27, 0.05, 4.09, 6), cyl(0.05, 0.27, 0.26, 4.24, 6), new THREE.SphereGeometry(0.06, 8, 6).translate(0, 4.42, 0),
    ...bars,
  ]);
}

function banner(x: number, y: number, z: number, yaw: number, color: number, height: number): THREE.Group {
  const g = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, height, 8), new THREE.MeshStandardMaterial({ color: 0x4a3524, roughness: 0.8 }));
  pole.position.y = height / 2;
  pole.castShadow = true;
  const cloth = new THREE.Mesh(
    new THREE.PlaneGeometry(1.3, height * 0.35, 1, 4),
    new THREE.MeshStandardMaterial({ color, roughness: 0.7, side: THREE.DoubleSide }),
  );
  cloth.position.set(0.7, height * 0.78, 0);
  cloth.castShadow = true;
  const tip = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), new THREE.MeshStandardMaterial({ color: 0xd9b23a, metalness: 0.6, roughness: 0.3 }));
  tip.position.y = height + 0.1;
  g.add(pole, cloth, tip);
  g.position.set(x, y, z);
  g.rotation.y = yaw;
  return g;
}

/** Market stall: four posts and a sloped cloth roof in a bright colour. */
function stall(x: number, y: number, z: number, rot: number, color: number, wood: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  for (const [px, pz] of [[-1.3, -0.9], [1.3, -0.9], [-1.3, 0.9], [1.3, 0.9]]) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 2.3, 6), wood);
    p.position.set(px, 1.15, pz);
    g.add(p);
  }
  const counter = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.9, 0.8), wood);
  counter.position.set(0, 0.45, 0.5);
  counter.castShadow = true;
  const cloth = new THREE.Mesh(new THREE.BoxGeometry(3, 0.06, 2.2), new THREE.MeshStandardMaterial({ color, roughness: 0.8 }));
  cloth.position.y = 2.35;
  cloth.rotation.x = 0.18;
  cloth.castShadow = true;
  g.add(counter, cloth);
  g.position.set(x, y, z);
  g.rotation.y = rot;
  return g;
}
