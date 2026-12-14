/**
 * Milestone 2: Road Network, Angel Plaza concentric rings, Grand Avenue & Roundabout,
 * U-River stone embankments + balustrades + water steps, 3 Bridges (Main Stone, White Arched,
 * East Wooden), and Castle circular terrace retaining wall + broad ramp + flanking stairs.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { LAYOUT_ANCHORS, PALETTE, SCALE_RULES } from '@shared/constants';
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

    const matWallStone = new THREE.MeshStandardMaterial({
      map: textures.stoneWall.clone(),
      color: 0xc9c0b2,
      roughness: 0.9,
    });

    const matWood = new THREE.MeshStandardMaterial({
      map: textures.wood.clone(),
      color: 0xa67346,
      roughness: 0.86,
    });

    const creamGeos: THREE.BufferGeometry[] = [];
    const wallGeos: THREE.BufferGeometry[] = [];
    const cobbleGeos: THREE.BufferGeometry[] = [];
    const woodGeos: THREE.BufferGeometry[] = [];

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

    // 3. Castle Circular Terrace Retaining Wall + Broad Approach Ramp + Flanking Stairs
    const cc = LAYOUT_ANCHORS.castleCenter;
    const cRad = LAYOUT_ANCHORS.castleRadius;
    const cElev = LAYOUT_ANCHORS.castleElevation;
    const wallSegs = 40;
    for (let i = 0; i < wallSegs; i++) {
      const a = (i / wallSegs) * Math.PI * 2;
      const wx = cc.x + Math.sin(a) * cRad;
      const wz = cc.z + Math.cos(a) * cRad;
      // Leave South ramp entrance open (|wx| < 11.5 and wz > cc.z + 45)
      if (wz > cc.z + 45 && Math.abs(wx) < 11.8) continue;

      const segW = (2 * Math.PI * cRad) / wallSegs + 0.5;
      const wall = new THREE.BoxGeometry(segW, cElev + 2.2, 3.2);
      wall.rotateY(a);
      wall.translate(wx, (cElev + 2.2) * 0.5 - 0.5, wz);
      creamGeos.push(wall);

      // Battlement merlon
      if (i % 2 === 0) {
        const merlon = new THREE.BoxGeometry(segW * 0.45, 1.1, 2.2);
        merlon.rotateY(a);
        merlon.translate(wx, cElev + 2.25, wz);
        creamGeos.push(merlon);
      }
    }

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

    // Ramp side balustrades + flanking stairs (0.18m riser / 0.30m tread)
    for (const side of [-1, 1]) {
      const bal = new THREE.BoxGeometry(0.9, 1.2, rampLen + 1.5);
      bal.rotateX(rampAngle);
      bal.translate(side * 8.4, cElev * 0.5 + 0.5, -213);
      creamGeos.push(bal);
    }
    const numSteps = Math.round(cElev / SCALE_RULES.stairRiser);
    for (let s = 0; s < numSteps; s++) {
      const sy = (s + 0.5) * SCALE_RULES.stairRiser;
      const sz = -198 - s * (30 / numSteps);
      for (const side of [-1, 1]) {
        const step = new THREE.BoxGeometry(3.2, SCALE_RULES.stairRiser + 0.4, 0.5);
        step.translate(side * 10.5, sy - 0.15, sz);
        creamGeos.push(step);
      }
    }

    // 4. U-River Embankment Walls + 1.0m Balustrades + Water Steps
    const addEmbankmentSegment = (x1: number, z1: number, x2: number, z2: number, withRailing = true) => {
      const dx = x2 - x1;
      const dz = z2 - z1;
      const len = Math.hypot(dx, dz);
      const ang = Math.atan2(dx, dz);
      const mx = (x1 + x2) * 0.5;
      const mz = (z1 + z2) * 0.5;

      const wall = new THREE.BoxGeometry(1.6, 3.2, len + 0.4);
      wall.rotateY(ang);
      wall.translate(mx, -1.35, mz);
      wallGeos.push(wall);

      const coping = new THREE.BoxGeometry(2.0, 0.32, len + 0.5);
      coping.rotateY(ang);
      coping.translate(mx, 0.25, mz);
      creamGeos.push(coping);

      if (withRailing) {
        const railTop = new THREE.BoxGeometry(0.35, 0.22, len);
        railTop.rotateY(ang);
        railTop.translate(mx, 1.15, mz);
        creamGeos.push(railTop);

        const postCount = Math.max(2, Math.floor(len / 4));
        for (let p = 0; p <= postCount; p++) {
          const t = p / postCount;
          const px = x1 + dx * t;
          const pz = z1 + dz * t;
          const post = new THREE.BoxGeometry(0.45, 0.95, 0.45);
          post.translate(px, 0.72, pz);
          creamGeos.push(post);
        }
      }
    };

    // Peninsula inner bank
    addEmbankmentSegment(-135, -360, -135, -30, true);
    addEmbankmentSegment(-135, -20, -135, 35, true);
    // SW U-arc inner bank (r = 35 around (-100, 35))
    for (let i = 0; i < 8; i++) {
      const a0 = Math.PI + (i / 8) * (Math.PI * 0.5);
      const a1 = Math.PI + ((i + 1) / 8) * (Math.PI * 0.5);
      addEmbankmentSegment(
        -100 + Math.cos(a0) * 35, 35 - Math.sin(a0) * 35,
        -100 + Math.cos(a1) * 35, 35 - Math.sin(a1) * 35,
        true
      );
    }
    // South inner bank leaving Main Bridge (-6..+6) open
    addEmbankmentSegment(-100, 70, -5.5, 70, true);
    addEmbankmentSegment(5.5, 70, 100, 70, true);
    // SE U-arc inner bank (r = 35 around (+100, 35))
    for (let i = 0; i < 8; i++) {
      const a0 = -Math.PI * 0.5 + (i / 8) * (Math.PI * 0.5);
      const a1 = -Math.PI * 0.5 + ((i + 1) / 8) * (Math.PI * 0.5);
      addEmbankmentSegment(
        100 + Math.cos(a0) * 35, 35 - Math.sin(a0) * 35,
        100 + Math.cos(a1) * 35, 35 - Math.sin(a1) * 35,
        true
      );
    }
    // East bank with recessed Harbor quay wall (x = +120 between z=-18..32, no railing at piers)
    addEmbankmentSegment(135, 35, 135, 32, true);
    addEmbankmentSegment(135, 32, 120, 32, true);
    addEmbankmentSegment(120, 32, 120, -18, false);
    addEmbankmentSegment(120, -18, 135, -18, true);
    addEmbankmentSegment(135, -18, 135, -31, true);
    addEmbankmentSegment(135, -39, 135, -360, true);

    // South Park opposite bank (z = 100, leaving Main Bridge open)
    addEmbankmentSegment(-115, 100, -5.5, 100, true);
    addEmbankmentSegment(5.5, 100, 115, 100, true);

    // Water-access stone stairs at Market South-East bank & West bank
    for (const sx of [-42, 42]) {
      for (let st = 0; st < 6; st++) {
        const step = new THREE.BoxGeometry(3.5, 0.3, 0.6);
        step.translate(sx, -0.15 - st * 0.25, 70.5 + st * 0.55);
        creamGeos.push(step);
      }
    }

    // 5. Three Bridges (matched cleanly to getWalkableSurfaceHeight)
    // 5A) Main Stone Bridge at (0, 0, +85)
    const mb = LAYOUT_ANCHORS.mainBridge;
    const mbSegs = 14;
    for (let i = 0; i < mbSegs; i++) {
      const t0 = -1 + (i / mbSegs) * 2;
      const t1 = -1 + ((i + 1) / mbSegs) * 2;
      const tm = (t0 + t1) * 0.5;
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

      for (const side of [-1, 1]) {
        const parapet = new THREE.BoxGeometry(0.7, 1.05, segLen + 0.15);
        parapet.rotateX(tilt);
        parapet.translate(mb.x + side * (mb.width * 0.5 + 0.35), ym + 0.48, (z0 + z1) * 0.5);
        creamGeos.push(parapet);
      }

      if (i % 4 === 2 && Math.abs(tm) < 0.75) {
        const pier = new THREE.BoxGeometry(mb.width + 0.8, 3.6, 1.8);
        pier.translate(mb.x, ym - 2.0, (z0 + z1) * 0.5);
        wallGeos.push(pier);
      }
    }

    // 5B) White Arched Stone West Bridge at (-150, 0, -25)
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
      woodGeos.push(deck);

      for (const side of [-1, 1]) {
        const parapet = new THREE.BoxGeometry(segLen + 0.15, 1.05, 0.55);
        parapet.rotateZ(tilt);
        parapet.translate((x0 + x1) * 0.5, ym + 0.5, wb.z + side * (wb.width * 0.5 + 0.28));
        creamGeos.push(parapet);
      }
      if (i === 3 || i === 10) {
        const pier = new THREE.BoxGeometry(2.0, 4.2, wb.width + 0.8);
        pier.translate((x0 + x1) * 0.5, ym - 2.1, wb.z);
        creamGeos.push(pier);
      }
    }

    // 5C) East Wooden Plank Bridge at (+150, 0, -35)
    const eb = LAYOUT_ANCHORS.eastBridge;
    const ebSegs = 12;
    for (let i = 0; i < ebSegs; i++) {
      const t0 = -1 + (i / ebSegs) * 2;
      const t1 = -1 + ((i + 1) / ebSegs) * 2;
      const x0 = eb.x + t0 * (eb.length * 0.5);
      const x1 = eb.x + t1 * (eb.length * 0.5);
      const y0 = 0.25 + 0.65 * (1 - t0 * t0);
      const y1 = 0.25 + 0.65 * (1 - t1 * t1);
      const ym = (y0 + y1) * 0.5;
      const dx = x1 - x0;
      const dy = y1 - y0;
      const segLen = Math.hypot(dx, dy);
      const tilt = Math.atan2(dy, dx);

      const deck = new THREE.BoxGeometry(segLen + 0.12, 0.4, eb.width);
      deck.rotateZ(tilt);
      deck.translate((x0 + x1) * 0.5, ym - 0.2, eb.z);
      woodGeos.push(deck);

      for (const side of [-1, 1]) {
        const rail = new THREE.BoxGeometry(segLen + 0.12, 0.18, 0.22);
        rail.rotateZ(tilt);
        rail.translate((x0 + x1) * 0.5, ym + 0.9, eb.z + side * (eb.width * 0.5 + 0.15));
        woodGeos.push(rail);
        if (i % 2 === 0) {
          const post = new THREE.BoxGeometry(0.24, 1.05, 0.24);
          post.translate(x0, y0 + 0.45, eb.z + side * (eb.width * 0.5 + 0.15));
          woodGeos.push(post);
        }
      }
      if (i % 4 === 2) {
        for (const side of [-1, 1]) {
          const piling = new THREE.CylinderGeometry(0.24, 0.28, 3.8, 8);
          piling.translate((x0 + x1) * 0.5, ym - 1.9, eb.z + side * (eb.width * 0.4));
          woodGeos.push(piling);
        }
      }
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
    addMerged(wallGeos, matWallStone, true);
    addMerged(woodGeos, matWood, true);
  }
}
