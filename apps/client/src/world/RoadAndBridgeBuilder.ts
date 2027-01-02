/**
 * Paved ground of Hub City: road network, the concentric rings of the plaza, the avenue and its roundabout, the castle
 * forecourt with its ramp, and the decks of the stone bridges. Walls, railings and the timber bridge are in hub/waterfront.ts.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { LAYOUT_ANCHORS, PALETTE } from '@shared/constants';
import type { TextureSet } from '../textures/PainterlyTextures';

export class RoadAndBridgeBuilder {
  public readonly group = new THREE.Group();

  constructor(textures: TextureSet) {
    const matCobble = new THREE.MeshStandardMaterial({
      map: textures.cobble.clone(),
      bumpMap: textures.cobbleBump,
      bumpScale: 0.065,
      color: 0xe3d3be,
      roughness: 0.86,
    });
    matCobble.map!.repeat.set(22, 22);

    const matPlaza = new THREE.MeshStandardMaterial({
      map: textures.plazaStone.clone(),
      bumpMap: textures.stoneBump,
      bumpScale: 0.045,
      color: 0xf6ead6,
      roughness: 0.82,
    });
    matPlaza.map!.repeat.set(16, 16);

    const matInlay = new THREE.MeshStandardMaterial({
      map: textures.stoneWall,
      color: 0xd48d68,
      roughness: 0.8,
    });

    const matCreamStone = new THREE.MeshStandardMaterial({
      map: textures.stoneWall.clone(),
      bumpMap: textures.stoneBump,
      bumpScale: 0.055,
      color: PALETTE.creamStone,
      roughness: 0.84,
    });

    const creamGeos: THREE.BufferGeometry[] = [];
    const cobbleGeos: THREE.BufferGeometry[] = [];

    // 1. Angel Plaza Disk + 3 Concentric Inlaid Rings + Radial Spokes
    const plazaDisk = new THREE.CylinderGeometry(LAYOUT_ANCHORS.plazaRadius, LAYOUT_ANCHORS.plazaRadius, 0.08, 64);
    plazaDisk.translate(0, 0.01, 0);
    const plazaMesh = new THREE.Mesh(plazaDisk, matPlaza);
    plazaMesh.receiveShadow = true;
    this.group.add(plazaMesh);

    const ringRadii = [
      [10.5, 12.0],
      [21.5, 23.0],
      [34.5, 36.2],
      [44.0, 45.2],
    ];
    const inlayGeos: THREE.BufferGeometry[] = [];
    for (const [rIn, rOut] of ringRadii) {
      const ring = new THREE.RingGeometry(rIn, rOut, 64);
      ring.rotateX(-Math.PI / 2);
      ring.translate(0, 0.06, 0);
      inlayGeos.push(ring);
    }
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const spoke = new THREE.PlaneGeometry(0.9, 34);
      spoke.rotateX(-Math.PI / 2);
      spoke.rotateY(a);
      spoke.translate(Math.sin(a) * 26, 0.055, Math.cos(a) * 26);
      inlayGeos.push(spoke);
    }
    // Roundabout ring at z = -150
    const rbRing = new THREE.RingGeometry(12.5, 14.5, 40);
    rbRing.rotateX(-Math.PI / 2);
    rbRing.translate(0, 0.06, LAYOUT_ANCHORS.roundaboutZ);
    inlayGeos.push(rbRing);

    // Castle forecourt ring at y = 13.56
    const fcRing1 = new THREE.RingGeometry(16, 17.8, 48);
    fcRing1.rotateX(-Math.PI / 2);
    fcRing1.translate(0, LAYOUT_ANCHORS.castleElevation + 0.05, LAYOUT_ANCHORS.castleCenter.z + 10);
    inlayGeos.push(fcRing1);

    const inlayMesh = new THREE.Mesh(mergeGeometries(inlayGeos, false), matInlay);
    inlayMesh.receiveShadow = true;
    this.group.add(inlayMesh);

    // 2. Grand Avenue Pavement & Side Curbs + Roundabout Disk
    const aveGeo = new THREE.BoxGeometry(LAYOUT_ANCHORS.avenueWidth, 0.08, 172);
    aveGeo.translate(0, 0.01, -126);
    cobbleGeos.push(aveGeo);

    const rbDisk = new THREE.CylinderGeometry(LAYOUT_ANCHORS.roundaboutRadius, LAYOUT_ANCHORS.roundaboutRadius, 0.09, 40);
    rbDisk.translate(0, 0.015, LAYOUT_ANCHORS.roundaboutZ);
    cobbleGeos.push(rbDisk);

    // Avenue raised sidewalks / curbs (x = ±12.5) + central decorative inlaid stone spine
    for (const side of [-1, 1]) {
      const curb = new THREE.BoxGeometry(2.8, 0.22, 154);
      curb.translate(side * 12.7, 0.11, -124);
      creamGeos.push(curb);
      const innerEdge = new THREE.BoxGeometry(0.45, 0.25, 154);
      innerEdge.translate(side * 11.4, 0.125, -124);
      inlayGeos.push(innerEdge);
    }
    const centerStrip = new THREE.BoxGeometry(1.4, 0.05, 88);
    centerStrip.translate(0, 0.055, -92);
    inlayGeos.push(centerStrip);
    const centerStripN = new THREE.BoxGeometry(1.4, 0.05, 36);
    centerStripN.translate(0, 0.055, -182);
    inlayGeos.push(centerStripN);

    // Cross streets to West Bridge, East Bridge, Arena, South Park with stone curb borders
    const westStreet = new THREE.BoxGeometry(92, 0.08, 8);
    westStreet.translate(-88, 0.01, LAYOUT_ANCHORS.westBridge.z);
    cobbleGeos.push(westStreet);
    for (const zOff of [-4.2, 4.2]) {
      const curbW = new THREE.BoxGeometry(88, 0.18, 0.55);
      curbW.translate(-88, 0.09, LAYOUT_ANCHORS.westBridge.z + zOff);
      creamGeos.push(curbW);
    }

    const eastStreet = new THREE.BoxGeometry(92, 0.08, 8);
    eastStreet.translate(88, 0.01, LAYOUT_ANCHORS.eastBridge.z);
    cobbleGeos.push(eastStreet);
    for (const zOff of [-4.2, 4.2]) {
      const curbE = new THREE.BoxGeometry(88, 0.18, 0.55);
      curbE.translate(88, 0.09, LAYOUT_ANCHORS.eastBridge.z + zOff);
      creamGeos.push(curbE);
    }

    const southRoad = new THREE.BoxGeometry(16, 0.08, 146);
    southRoad.translate(0, 0.01, 172);
    cobbleGeos.push(southRoad);

    // Stone crosswalk stripes at South Park entrance (z = 112 and z = 148) matching reference_capital.jpg
    for (const cz of [112, 148]) {
      for (let sx = -6.5; sx <= 6.5; sx += 2.2) {
        const stripe = new THREE.BoxGeometry(1.1, 0.04, 3.6);
        stripe.translate(sx, 0.06, cz);
        creamGeos.push(stripe);
      }
    }
    // South road sidewalks
    for (const side of [-1, 1]) {
      const sw = new THREE.BoxGeometry(3.2, 0.22, 140);
      sw.translate(side * 9.6, 0.11, 170);
      creamGeos.push(sw);
    }

    // 3. Castle forecourt + broad approach ramp (walls, stairs and balustrades: hub/waterfront.ts)
    const cc = LAYOUT_ANCHORS.castleCenter;
    const cRad = LAYOUT_ANCHORS.castleRadius;
    const cElev = LAYOUT_ANCHORS.castleElevation;
// Castle Forecourt paved disk at y = 13.5
    const fcDisk = new THREE.CylinderGeometry(cRad - 1.5, cRad - 1.5, 0.12, 48);
    fcDisk.translate(cc.x, cElev - 0.02, cc.z);
    cobbleGeos.push(fcDisk);

    // Broad sloped stone ramp (x in [-8, 8], z from -198 to -228)
    const rampLen = Math.hypot(30, cElev);
    const rampAngle = Math.atan2(cElev, 30);
    const rampGeo = new THREE.BoxGeometry(16, 1.6, rampLen + 1.5);
    rampGeo.rotateX(rampAngle);
    rampGeo.translate(0, cElev * 0.5 - 0.65, -213);
    cobbleGeos.push(rampGeo);

    // 4. Decks of the two stone bridges (matched cleanly to getWalkableSurfaceHeight)
    // Main Stone Bridge at (0, 0, +85)
    const mb = LAYOUT_ANCHORS.mainBridge;
    const mbSegs = 14;
    for (let i = 0; i < mbSegs; i++) {
      const t0 = -1 + (i / mbSegs) * 2;
      const t1 = -1 + ((i + 1) / mbSegs) * 2;
      const z0 = mb.z + t0 * (mb.length * 0.5);
      const z1 = mb.z + t1 * (mb.length * 0.5);
      const y0 = 0.25 + 0.9 * (1 - t0 * t0);
      const y1 = 0.25 + 0.9 * (1 - t1 * t1);
      const ym = (y0 + y1) * 0.5;
      const dz = z1 - z0;
      const dy = y1 - y0;
      const segLen = Math.hypot(dz, dy);
      const tilt = Math.atan2(-dy, dz);

      const deck = new THREE.BoxGeometry(mb.width, 0.7, segLen + 0.15);
      deck.rotateX(tilt);
      deck.translate(mb.x, ym - 0.32, (z0 + z1) * 0.5);
      cobbleGeos.push(deck);
    }

    // White Arched Stone West Bridge at (-150, 0, -25)
    const wb = LAYOUT_ANCHORS.westBridge;
    const wbSegs = 14;
    for (let i = 0; i < wbSegs; i++) {
      const t0 = -1 + (i / wbSegs) * 2;
      const t1 = -1 + ((i + 1) / wbSegs) * 2;
      const x0 = wb.x + t0 * (wb.length * 0.5);
      const x1 = wb.x + t1 * (wb.length * 0.5);
      const y0 = 0.3 + 1.8 * (1 - t0 * t0);
      const y1 = 0.3 + 1.8 * (1 - t1 * t1);
      const ym = (y0 + y1) * 0.5;
      const dx = x1 - x0;
      const dy = y1 - y0;
      const segLen = Math.hypot(dx, dy);
      const tilt = Math.atan2(dy, dx);

      const deck = new THREE.BoxGeometry(segLen + 0.15, 0.55, wb.width);
      deck.rotateZ(tilt);
      deck.translate((x0 + x1) * 0.5, ym - 0.25, wb.z);
      cobbleGeos.push(deck);
    }

    const addMerged = (geos: THREE.BufferGeometry[], mat: THREE.Material, castShadow = true, worldScaleUV = 0) => {
      if (geos.length === 0) return;
      const merged = mergeGeometries(geos, false);
      if (worldScaleUV > 0) {
        const pos = merged.attributes.position as THREE.BufferAttribute;
        const uv = merged.attributes.uv as THREE.BufferAttribute;
        for (let i = 0; i < pos.count; i++) {
          uv.setXY(i, pos.getX(i) * worldScaleUV, pos.getZ(i) * worldScaleUV);
        }
        uv.needsUpdate = true;
      }
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = castShadow;
      mesh.receiveShadow = true;
      this.group.add(mesh);
    };

    addMerged(cobbleGeos, matCobble, false, 0.025);
    addMerged(creamGeos, matCreamStone, true);
  }
}
