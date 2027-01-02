/** The sea of roofs across the river: small houses with painted fronts, seen from a distance only. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { LAYOUT_ANCHORS, PALETTE } from '@shared/constants';
import { SeededRNG } from '@shared/rng';
import { getRiverBankSignedDistance, getTerrainHeight } from '@shared/terrainMath';
import type { TextureSet } from '../../textures/PainterlyTextures';

/** Timbered front, three bays by three floors, drawn on white so that the instance colour paints the plaster. */
function frontTextures(): { map: THREE.Texture; glow: THREE.Texture } {
  const N = 512;
  const make = (): [HTMLCanvasElement, CanvasRenderingContext2D] => { const c = document.createElement('canvas'); c.width = c.height = N; return [c, c.getContext('2d')!]; };
  const [a, map] = make();
  const [b, glow] = make();
  map.fillStyle = '#f2efe8';
  map.fillRect(0, 0, N, N);
  glow.fillStyle = '#000';
  glow.fillRect(0, 0, N, N);
  const rng = new SeededRNG(77);
  for (let i = 0; i < 500; i++) { map.fillStyle = rng.chance(0.5) ? 'rgba(120,100,80,0.05)' : 'rgba(255,255,255,0.09)'; map.fillRect(rng.range(0, N), rng.range(0, N), rng.range(8, 60), rng.range(4, 26)); }
  // stone foot
  for (let y = 0; y < 3; y++) for (let x = 0; x < 11; x++) { const v = 118 + rng.range(-16, 16); map.fillStyle = `rgb(${v + 6},${v},${v - 8})`; map.fillRect(x * 48 - (y % 2) * 24, N - 54 + y * 18, 46, 16); }
  const beam = (x: number, y: number, w: number, h: number): void => { map.fillStyle = '#5b4231'; map.fillRect(x, y, w, h); map.fillStyle = 'rgba(255,220,180,0.13)'; map.fillRect(x, y, w, Math.min(3, h)); };
  const floor = N / 3;
  for (let f = 0; f < 3; f++) {
    beam(0, f * floor, N, 15);
    if (f < 2) beam(0, f * floor + 92, N, 8);
    for (let k = 0; k <= 3; k++) beam(Math.min(N - 13, k * (N / 3) - (k ? 7 : 0)), f * floor, 13, floor);
    for (let k = 0; k < 3; k++) {
      const x = (k + 0.5) * (N / 3);
      const door = f === 2 && k === 1;
      const [w, h, y] = door ? [58, 112, f * floor + 46] : [62, 74, f * floor + 40];
      beam(x - w / 2 - 7, y - 7, w + 14, h + 14);
      if (door) { map.fillStyle = '#6f4a2e'; map.fillRect(x - w / 2, y, w, h); for (let i = 1; i < 5; i++) { map.fillStyle = '#4a3020'; map.fillRect(x - w / 2 + i * 12, y, 2, h); } continue; }
      map.fillStyle = '#3d4b57';
      map.fillRect(x - w / 2, y, w, h);
      map.fillStyle = 'rgba(190,215,230,0.35)';
      map.fillRect(x - w / 2, y, w, h * 0.35);
      if (rng.chance(0.66)) { glow.fillStyle = `rgb(255,${200 + Math.floor(rng.range(0, 30))},130)`; glow.fillRect(x - w / 2, y, w, h); }
      for (const [c, col] of [[map, '#5b4231'], [glow, '#000']] as const) { c.fillStyle = col; c.fillRect(x - 3, y, 6, h); c.fillRect(x - w / 2, y + h * 0.5 - 2, w, 5); }
      if (f < 2) for (const s of [-1, 1]) { map.fillStyle = '#6d8a78'; map.fillRect(x + s * (w / 2 + 16) - 10, y - 3, 20, h + 6); }
    }
  }
  const tex = (c: HTMLCanvasElement): THREE.Texture => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
  return { map: tex(a), glow: tex(b) };
}

/** Unit house (1 x 1 x 1 under the eaves): foot and jettied upper floors. */
function bodyGeometry(): THREE.BufferGeometry {
  const box = (w: number, h: number, d: number, y: number, v0: number, v1: number): THREE.BufferGeometry => {
    const g = new THREE.BoxGeometry(w, h, d).translate(0, y + h / 2, 0);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setY(i, v0 + (v1 - v0) * uv.getY(i));
    return g;
  };
  return mergeGeometries([box(0.92, 0.36, 0.92, -0.02, 0, 0.333), box(1, 0.67, 1, 0.33, 0.333, 1)]);
}

/** The two gables: they scale with the roof, not with the walls. */
function gableGeometry(): THREE.BufferGeometry {
  const gable = (z: number): THREE.BufferGeometry => {
    const s = Math.sign(z);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5 * s, 1, z, 0.5 * s, 1, z, 0, 1.5, z], 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, s, 0, 0, s, 0, 0, s], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0.02, 0.67, 0.98, 0.67, 0.5, 0.99], 2));
    return g.setIndex([0, 1, 2]);
  };
  return mergeGeometries([gable(0.5), gable(-0.5)]);
}

/** Roof for the unit house, with ridge, verge boards, a chimney and a dormer. Colours darken what is not tiles. */
function roofGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, shade: number): void => { const n = g.attributes.position.count; g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(n * 3).fill(shade), 3)); parts.push(g); };
  const a = Math.atan2(0.5, 0.5);
  const run = Math.hypot(0.6, 0.6);
  for (const s of [-1, 1]) {
    const g = new THREE.BoxGeometry(run, 0.05, 1.16).rotateZ(-s * a).translate(s * 0.29, 1.24, 0);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 1.6, uv.getY(i) * 1.6);
    add(g, 1);
    for (const z of [-0.585, 0.585]) add(new THREE.BoxGeometry(run, 0.085, 0.03).rotateZ(-s * a).translate(s * 0.29, 1.225, z), 0.34);
  }
  add(new THREE.CylinderGeometry(0.03, 0.03, 1.2, 6).rotateX(Math.PI / 2).translate(0, 1.545, 0), 0.8);
  add(new THREE.BoxGeometry(0.11, 0.5, 0.11).translate(0.2, 1.52, -0.24), 0.5);
  add(new THREE.BoxGeometry(0.14, 0.04, 0.14).translate(0.2, 1.76, -0.24), 0.36);
  // dormer: two small slopes over a dark window
  add(new THREE.BoxGeometry(0.2, 0.17, 0.2).translate(0.31, 1.25, 0.14), 0.42);
  for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.3, 0.025, 0.17).rotateX(s * 0.7).translate(0.3, 1.375, 0.14 + s * 0.06), 0.9);
  return mergeGeometries(parts.map((g) => g.toNonIndexed()));
}

export interface Backdrop { group: THREE.Group; windowMaterial: THREE.MeshStandardMaterial }

export function buildBackdrop(seed: number, textures: TextureSet): Backdrop {
  const rng = new SeededRNG(seed + 777);
  const houses: Array<{ x: number; y: number; z: number; w: number; h: number; d: number; ry: number; wall: number; roof: number }> = [];
  for (let gx = -340; gx <= 340; gx += 15) for (let gz = -402; gz <= 55; gz += 15) {
    // the walkable peninsula, the river, the farmland in the west and the castle hill stay clear
    if (gx > -172 && gx < 172 && gz > -210) continue;
    if (gx < -150 && gz > -135 && gz < 80) continue;
    if (Math.hypot(gx - LAYOUT_ANCHORS.castleCenter.x, gz - LAYOUT_ANCHORS.castleCenter.z) < 82) continue;
    if (getRiverBankSignedDistance(gx, gz) < 5) continue;
    const x = gx + rng.range(-3.2, 3.2);
    const z = gz + rng.range(-3.2, 3.2);
    if (getRiverBankSignedDistance(x, z) < 4) continue;
    const y = getTerrainHeight(x, z, seed);
    if (y < -0.1) continue;
    houses.push({
      x, y, z, w: rng.range(7, 11.5), d: rng.range(6.5, 10.5), h: rng.range(7.5, 12.5),
      ry: rng.pick([0, 1, 2, 3]) * (Math.PI / 2) + rng.range(-0.15, 0.15),
      wall: rng.pick(PALETTE.plasterColors), roof: rng.chance(0.16) ? rng.pick(PALETTE.roofCastleViolet) : rng.pick(PALETTE.roofTerracotta),
    });
  }
  const { map, glow } = frontTextures();
  const windowMaterial = new THREE.MeshStandardMaterial({ map, emissiveMap: glow, emissive: 0xffc878, emissiveIntensity: 0, roughness: 0.88 });
  const body = new THREE.InstancedMesh(bodyGeometry(), windowMaterial, houses.length);
  const gables = new THREE.InstancedMesh(gableGeometry(), windowMaterial, houses.length);
  const roof = new THREE.InstancedMesh(roofGeometry(), new THREE.MeshStandardMaterial({ map: textures.roofTiles, bumpMap: textures.roofBump, bumpScale: 0.07, vertexColors: true, roughness: 0.8 }), houses.length);
  const d = new THREE.Object3D();
  const c = new THREE.Color();
  houses.forEach((p, i) => {
    d.position.set(p.x, p.y, p.z);
    d.rotation.set(0, p.ry, 0);
    d.scale.set(p.w, p.h, p.d);
    d.updateMatrix();
    body.setMatrixAt(i, d.matrix);
    // the walls of the old town are lime washed: the palette is only a hint of colour
    const wall = new THREE.Color(p.wall).lerp(new THREE.Color(0xf4ead6), 0.45).offsetHSL(rng.range(-0.02, 0.02), 0, rng.range(-0.06, 0.02));
    body.setColorAt(i, wall);
    // the roof starts at the eaves whatever the height of the walls is
    d.position.y = p.y + p.h - p.w * 0.94;
    d.scale.set(p.w, p.w * 0.94, p.d);
    d.updateMatrix();
    roof.setMatrixAt(i, d.matrix);
    gables.setMatrixAt(i, d.matrix);
    gables.setColorAt(i, wall);
    roof.setColorAt(i, c.setHex(p.roof).lerp(new THREE.Color(0xa8583a), 0.36).offsetHSL(rng.range(-0.02, 0.02), rng.range(-0.06, 0), rng.range(-0.05, 0.03)));
  });
  body.name = 'hub_backdrop_walls';
  roof.name = 'hub_backdrop_roofs';
  gables.name = 'hub_backdrop_gables';
  body.receiveShadow = roof.receiveShadow = gables.receiveShadow = true;
  const group = new THREE.Group();
  group.add(body, gables, roof);
  return { group, windowMaterial };
}
