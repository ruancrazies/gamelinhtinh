/**
 * Signature landmark of every region, built from primitives (blockout quality, meant to be replaced by real
 * art later). Each landmark is merged into one mesh per material, so a whole city costs only a handful of
 * draw calls. Positions / kinds come from `@shared/worldSites`.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { getTerrainHeight } from '@shared/terrainMath';
import { WORLD_BRIDGES, WORLD_SITES, type WorldSite } from '@shared/worldSites';
import { terrainData } from '@shared/worldTerrainData';

// ---------------------------------------------------------------------------------------------
// Tiny kit
// ---------------------------------------------------------------------------------------------

const matCache = new Map<string, THREE.MeshStandardMaterial>();
function mat(color: number, glow = 0): THREE.MeshStandardMaterial {
  const key = `${color}:${glow}`;
  let m = matCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color,
      roughness: 0.88,
      metalness: 0.02,
      flatShading: true,
      emissive: glow > 0 ? color : 0x000000,
      emissiveIntensity: glow,
    });
    matCache.set(key, m);
  }
  return m;
}

class Kit {
  private readonly parts = new Map<THREE.MeshStandardMaterial, THREE.BufferGeometry[]>();
  private readonly m4 = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();

  add(geo: THREE.BufferGeometry, material: THREE.MeshStandardMaterial, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1): this {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.deleteAttribute('uv');
    this.e.set(rx, ry, rz);
    this.q.setFromEuler(this.e);
    this.m4.compose(new THREE.Vector3(x, y, z), this.q, new THREE.Vector3(sx, sy, sz));
    g.applyMatrix4(this.m4);
    let list = this.parts.get(material);
    if (!list) this.parts.set(material, (list = []));
    list.push(g);
    return this;
  }

  /** Box centred on x/z with its base at y. */
  box(w: number, h: number, d: number, color: number, x: number, y: number, z: number, ry = 0, glow = 0): this {
    return this.add(new THREE.BoxGeometry(w, h, d), mat(color, glow), x, y + h / 2, z, 0, ry, 0);
  }
  /** Cylinder / frustum with its base at y. */
  cyl(rTop: number, rBot: number, h: number, color: number, x: number, y: number, z: number, seg = 8, glow = 0): this {
    return this.add(new THREE.CylinderGeometry(rTop, rBot, h, seg), mat(color, glow), x, y + h / 2, z);
  }
  cone(r: number, h: number, color: number, x: number, y: number, z: number, seg = 6, ry = 0, glow = 0): this {
    return this.add(new THREE.ConeGeometry(r, h, seg), mat(color, glow), x, y + h / 2, z, 0, ry, 0);
  }
  ball(r: number, color: number, x: number, y: number, z: number, sy = 1, glow = 0): this {
    return this.add(new THREE.IcosahedronGeometry(r, 1), mat(color, glow), x, y, z, 0, 0, 0, 1, sy, 1);
  }
  /** Simple house: walls + 4-sided roof. */
  house(w: number, h: number, d: number, wall: number, roof: number, x: number, y: number, z: number, ry = 0): this {
    this.box(w, h, d, wall, x, y, z, ry);
    const rr = Math.max(w, d) * 0.78;
    return this.add(new THREE.ConeGeometry(rr, h * 0.7, 4), mat(roof), x, y + h + h * 0.35, z, 0, ry + Math.PI / 4, 0);
  }
  /** Wooden/stone pad that sinks into the slope so nothing floats. */
  foundation(radius: number, color: number, depth = 6): this {
    return this.cyl(radius, radius * 1.05, depth + 0.3, color, 0, -depth, 0, 14);
  }

  finish(): THREE.Group {
    const group = new THREE.Group();
    for (const [material, geos] of this.parts) {
      const merged = mergeGeometries(geos, false);
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
      for (const g of geos) g.dispose();
    }
    return group;
  }
}

/** Terrain height at a local offset from the site, relative to the site's own height. */
type Ground = (lx: number, lz: number) => number;

const TAU = Math.PI * 2;
function ring(n: number, r: number, fn: (x: number, z: number, i: number, a: number) => void, phase = 0): void {
  for (let i = 0; i < n; i++) {
    const a = phase + (i / n) * TAU;
    fn(Math.cos(a) * r, Math.sin(a) * r, i, a);
  }
}

// ---------------------------------------------------------------------------------------------
// Builders (local coordinates, origin on the ground at the site)
// ---------------------------------------------------------------------------------------------

function worldTree(): THREE.Group {
  const k = new Kit();
  k.cyl(11, 15, 125, 0x7a5a3a, 0, -2, 0, 10);
  ring(7, 13, (x, z, _i, a) => k.add(new THREE.ConeGeometry(5, 30, 5), mat(0x6e4f32), x * 1.1, 8, z * 1.1, Math.sin(a) * 0.9, 0, -Math.cos(a) * 0.9));
  const canopy = [
    [0, 140, 0, 70], [-45, 128, 20, 52], [42, 126, -25, 55], [10, 120, 48, 45], [-12, 150, -42, 50],
  ];
  canopy.forEach(([x, y, z, r], i) => k.ball(r, i % 2 ? 0x3f9a58 : 0x2f8a4c, x, y, z, 0.62));
  [32, 56, 82].forEach((y, li) => {
    k.cyl(24 - li * 3, 24 - li * 3, 1.2, 0x9a7a55, 0, y, 0, 16);
    ring(4, 19 - li * 3, (x, z, i) => k.house(5, 3.4, 5, 0xe6d8b0, i % 2 ? 0x3f9a58 : 0x58b070, x, y + 1.2, z));
    ring(14, 23 - li * 3, (x, z) => k.cyl(0.18, 0.18, 1.2, 0x7a5a3a, x, y + 1.2, z, 4));
  });
  ring(10, 28, (x, z) => k.ball(0.9, 0xbff0d0, x, 18 + Math.abs(x) * 0.2, z, 1, 1.2)); // glowing lanterns around the base
  return k.finish();
}

function caveEntrance(): THREE.Group {
  const k = new Kit();
  k.foundation(18, 0x6a655e);
  k.box(4, 9, 4, 0x77726a, -6, 0, 0).box(4, 9, 4, 0x77726a, 6, 0, 0).box(16, 3, 4.5, 0x6a655e, 0, 9, 0);
  k.box(8, 8, 1.5, 0x08070a, 0, 0, 0.6);
  k.ball(11, 0x6c675f, 0, 4, -6, 0.75);
  [-8.5, 8.5].forEach((x) => k.cyl(0.25, 0.25, 3, 0x5a3d26, x, 0, 3, 5).ball(0.55, 0xffa040, x, 3.4, 3, 1, 1.6));
  return k.finish();
}

function dwarfGate(): THREE.Group {
  const k = new Kit();
  k.foundation(50, 0x6f655c, 10);
  k.box(16, 34, 16, 0x8a8078, -26, 0, 0).box(16, 34, 16, 0x8a8078, 26, 0, 0);
  k.cone(11, 10, 0x5a4a40, -26, 34, 0, 4, Math.PI / 4).cone(11, 10, 0x5a4a40, 26, 34, 0, 4, Math.PI / 4);
  k.box(70, 10, 16, 0x7a7068, 0, 22, 0);
  k.box(22, 20, 2, 0x0b0908, 0, 0, 7);
  k.box(24, 1.2, 2.6, 0xb8863a, 0, 20, 7.6).box(1.2, 20, 2.6, 0xb8863a, -11.5, 0, 7.6).box(1.2, 20, 2.6, 0xb8863a, 11.5, 0, 7.6);
  [-30, 30].forEach((x) => k.cyl(1.4, 1.8, 14, 0x4a4540, x, 44, -4, 6).ball(1.6, 0xff7a2a, x, 58.5, -4, 1, 1.4)); // forge chimneys
  for (let i = 0; i < 6; i++) k.box(40 - i * 1.5, 0.6, 3, 0x7d746c, 0, i * 0.6, 12 + i * 3);
  return k.finish();
}

function thunderPillars(g: Ground): THREE.Group {
  const k = new Kit();
  ring(8, 120, (x, z, i) => {
    const h = 55 + (i % 3) * 14;
    const y0 = g(x, z);
    k.cyl(5, 6.5, h + 8, 0x8f95a8, x, y0 - 8, z, 7).box(9, 3, 9, 0x6d7488, x, y0 + h - 3, z).ball(1.6, 0xfff27a, x, y0 + h + 2, z, 1, 1.8);
  });
  k.cone(4, 70, 0x70788c, 0, -2, 0, 6).ball(3, 0xfff27a, 0, 70, 0, 1, 2.2);
  return k.finish();
}

function coralTowers(): THREE.Group {
  const k = new Kit();
  const cols = [0xe86a8a, 0xf0a050, 0xb86ae8, 0x5ad0c8, 0xf06a5a];
  ring(5, 38, (x, z, i) => {
    const c = cols[i % cols.length];
    k.cyl(3.5, 5, 9, c, x, 0, z, 7).cyl(2.4, 3.4, 8, cols[(i + 2) % 5], x, 9, z, 7).cone(2.6, 8, c, x, 17, z, 7);
  });
  k.cyl(6, 8, 14, 0xf6e6d0, 0, 0, 0, 9).cone(7, 10, 0xe86a8a, 0, 14, 0, 9).ball(1.8, 0x9ff0ff, 0, 26, 0, 1, 1.6);
  return k.finish();
}

function sirenRocks(g: Ground): THREE.Group {
  const k = new Kit();
  // stacks rise from the sea floor; heights are chosen so they clear the water by 20 m or more
  [[0, 0, 7, 46], [-26, 14, 5, 34], [24, -10, 6, 40], [8, 30, 4, 26]].forEach(([x, z, r, h]) => {
    const y0 = g(x, z);
    k.add(new THREE.ConeGeometry(r, h + 6, 6), mat(0x77797c), x, y0 + (h + 6) / 2 - 4, z);
  });
  k.add(new THREE.TorusGeometry(11, 2.6, 6, 10, Math.PI), mat(0x8a8a86), -10, 6, 40, 0, 0, 0);
  k.ball(1.2, 0x9fd0ff, 0, g(0, 0) + 47, 0, 1, 1.4);
  return k.finish();
}

function fangCity(): THREE.Group {
  const k = new Kit();
  const R = 120;
  const wall = 0xc9b27a;
  k.box(2 * R, 9, 4, wall, 0, 0, -R).box(R - 14, 9, 4, wall, -(R + 14) / 2, 0, R).box(R - 14, 9, 4, wall, (R + 14) / 2, 0, R);
  k.box(4, 9, 2 * R, wall, -R, 0, 0).box(4, 9, 2 * R, wall, R, 0, 0);
  [[-R, -R], [R, -R], [-R, R], [R, R], [-7, R], [7, R]].forEach(([x, z]) => {
    k.cyl(5, 6, 17, 0xb89e66, x, 0, z, 8).cone(6.6, 7, 0xd4a020, x, 17, z, 8);
  });
  ring(28, 60, (x, z, i) => k.house(7 + (i % 3), 5, 7, 0xe6d3a0, i % 2 ? 0xb8602a : 0xc8742e, x, 0, z, i * 0.7));
  ring(18, 90, (x, z, i) => k.house(8, 5.5, 8, 0xe0cc98, i % 2 ? 0xd4a020 : 0xb8602a, x, 0, z, i * 0.4));
  k.box(26, 30, 26, 0xd8c08a, 0, 0, 0);
  ring(4, 15, (x, z) => k.cyl(3, 3.6, 38, 0xc8aa70, x, 0, z, 8).cone(4.2, 8, 0xd4a020, x, 38, z, 8));
  k.cone(10, 12, 0xd4a020, 0, 30, 0, 4, Math.PI / 4);
  ring(8, 102, (x, z) => k.cyl(0.2, 0.2, 8, 0x5a3d26, x, 0, z, 4).box(3, 2, 0.1, 0xe0a010, x, 6, z)); // golden banners
  return k.finish();
}

function lizardTemple(): THREE.Group {
  const k = new Kit();
  k.foundation(40, 0x5b6a4a, 5);
  [[40, 7], [30, 7], [21, 6], [13, 6]].reduce((y, [w, h]) => {
    k.box(w, h, w, 0x7f9a78, 0, y, 0);
    return y + h;
  }, 0);
  for (let i = 0; i < 9; i++) k.box(8, 0.8, 2.6, 0x8aa584, 0, i * 0.75, 21 + i * 2.2); // south stair
  k.box(9, 6, 9, 0x96b090, 0, 26, 0).cone(8, 6, 0x3f7a5a, 0, 32, 0, 4, Math.PI / 4);
  ring(4, 17, (x, z) => k.cyl(0.4, 0.4, 5, 0x5a3d26, x, 20, z, 5).ball(0.9, 0x6ff09a, x, 25.5, z, 1, 1.5));
  return k.finish();
}

function harpyNests(g: Ground): THREE.Group {
  const k = new Kit();
  ring(6, 105, (x, z, i) => {
    const h = 42 + (i % 3) * 16;
    const nx = x + Math.sin(i) * 14;
    const nz = z + Math.cos(i * 1.7) * 14;
    const y0 = g(nx, nz);
    k.cyl(6, 9, h + 8, 0xb9b2a0, nx, y0 - 8, nz, 7);
    k.add(new THREE.TorusGeometry(4.5, 1.2, 5, 10), mat(0x8a6a3a), nx, y0 + h - 3, nz, Math.PI / 2, 0, 0);
    k.ball(1.2, 0xf0e6c8, nx, y0 + h - 3.2, nz, 0.8);
  });
  return k.finish();
}

function ashkarCitadel(): THREE.Group {
  const k = new Kit();
  const dark = 0x2a2326;
  k.foundation(70, 0x201a1c, 10);
  ring(6, 70, (x, z, i, a) => {
    k.box(60, 12, 4, dark, x, 0, z, -a + Math.PI / 2);
    k.cone(5, 16, 0x1a1416, x * 1.0, 12, z * 1.0, 5);
    k.ball(0.8, 0xff4a2a, x * 0.97, 8, z * 0.97, 1, 1.8);
    if (i % 2 === 0) k.cyl(6, 8, 36, dark, x, 0, z, 6).cone(7, 22, 0x1a1416, x, 36, z, 6).ball(1, 0xff4a2a, x, 54, z, 1, 2);
  });
  k.cyl(14, 20, 50, dark, 0, 0, 0, 8).cone(14, 40, 0x1a1416, 0, 50, 0, 8).ball(2.4, 0xff4a2a, 0, 92, 0, 1, 2.2);
  ring(14, 38, (x, z) => k.cone(1.4, 9, 0x1a1416, x, 0, z, 4));
  k.box(10, 14, 2, 0xff4a2a, 0, 0, 18, 0, 1.2);
  return k.finish();
}

function orcCamp(): THREE.Group {
  const k = new Kit();
  ring(8, 46, (x, z, i, a) => {
    k.cone(6.5, 8, i % 2 ? 0x7a3a28 : 0x5a3a2a, x, 0, z, 6, -a);
    k.cyl(0.25, 0.25, 12, 0x3a2a20, x, 0, z, 4);
  });
  k.cyl(5, 6, 1, 0x4a3a30, 0, 0, 0, 10);
  for (let i = 0; i < 6; i++) k.add(new THREE.CylinderGeometry(0.4, 0.4, 5, 5), mat(0x5a3d26), Math.cos(i) * 1.8, 1.2, Math.sin(i) * 1.8, Math.PI / 2, i, 0);
  k.cone(2.4, 6, 0xff7a20, 0, 1, 0, 6, 0, 1.6);
  ring(4, 20, (x, z) => {
    k.cyl(0.7, 0.9, 11, 0x5a3d26, x, 0, z, 6).ball(1.1, 0xeee6d0, x, 11.6, z).box(3.2, 0.5, 0.5, 0xc03030, x, 8, z);
  }, Math.PI / 4);
  ring(40, 88, (x, z, _i, a) => {
    if (Math.abs(Math.sin(a - Math.PI / 2)) > 0.12 || z < 0) k.cone(0.9, 8, 0x5a3d26, x, 0, z, 4);
  });
  return k.finish();
}

function ogreDen(): THREE.Group {
  const k = new Kit();
  k.foundation(26, 0x756d62, 6);
  k.ball(22, 0x8a8174, 0, 6, -14, 0.8).ball(15, 0x7a7266, -22, 4, -2, 0.75).ball(15, 0x7a7266, 22, 4, -2, 0.75);
  k.ball(11, 0x8a8174, 0, 14, -6, 0.6);
  k.box(14, 11, 2, 0x060506, 0, 0, 6);
  for (let i = 0; i < 7; i++) k.cone(0.6, 2.4 + (i % 3) * 0.6, 0xe6dec8, -10 + i * 3.4, 0, 13 + (i % 2) * 3, 5, 0, 0);
  k.add(new THREE.CylinderGeometry(1.2, 2.2, 14, 6), mat(0x5a3d26), 16, 6, 16, 0.5, 0, 0.3);
  return k.finish();
}

function trollHut(): THREE.Group {
  const k = new Kit();
  k.house(8, 5, 8, 0x7a7266, 0x4a5a3a, 0, 0, 0);
  k.cyl(0.25, 0.25, 4, 0x5a3d26, 6, 0, 5, 4).box(3, 1.8, 0.2, 0x8a6a3a, 6, 3, 5);
  return k.finish();
}

function stoneBridge(b: { halfLength: number; halfWidth: number; deckY: number; arch: number }): THREE.Group {
  const k = new Kit();
  const seg = 12;
  const len = (b.halfLength * 2) / seg;
  for (let i = 0; i < seg; i++) {
    const u = -1 + (i + 0.5) * (2 / seg);
    const y = b.deckY + b.arch * (1 - u * u);
    const z = u * b.halfLength;
    k.box(b.halfWidth * 2, 0.8, len + 0.15, 0x8a8478, 0, y - 0.8, z);
    k.box(0.5, 1.1, len + 0.15, 0x77726a, -b.halfWidth + 0.25, y, z).box(0.5, 1.1, len + 0.15, 0x77726a, b.halfWidth - 0.25, y, z);
    k.box(b.halfWidth * 1.6, 2.2 + b.arch * (1 - u * u) * 0.6, len, 0x6f6a62, 0, y - 3.4, z);
  }
  [-1, 1].forEach((s) => k.box(3, 6, 3, 0x77726a, 0, b.deckY - 3, s * (b.halfLength - 1)));
  return k.finish();
}

function pier(b: { halfLength: number; halfWidth: number; deckY: number }): THREE.Group {
  const k = new Kit();
  k.box(b.halfLength * 2, 0.5, b.halfWidth * 2, 0x8a6a3e, 0, b.deckY - 0.5, 0);
  for (let x = -b.halfLength + 2; x <= b.halfLength; x += 8) {
    [-1, 1].forEach((s) => k.cyl(0.35, 0.35, 5, 0x5a3d26, x, -4.2, s * (b.halfWidth - 0.3), 5));
  }
  return k.finish();
}

function eastPort(): THREE.Group {
  const k = new Kit();
  const wall = [0xf0e6d0, 0xe8c9a0, 0xd8d4c8, 0xe8b8a0];
  const roof = [0xb8452a, 0x3f6f8a, 0x8a4a2a, 0x4a7a5a];
  for (let i = 0; i < 6; i++) {
    k.house(10, 6, 9, wall[i % 4], roof[i % 4], -50, 0, -40 + i * 16);
    k.house(9, 5.5, 9, wall[(i + 1) % 4], roof[(i + 2) % 4], -78, 0, -34 + i * 16);
  }
  k.box(26, 8, 14, 0xb9a47a, -20, 0, -46).box(26, 8, 14, 0xb9a47a, -20, 0, 46);
  k.cone(15, 5, 0x6a4a2a, -20, 8, -46, 4, Math.PI / 4).cone(15, 5, 0x6a4a2a, -20, 8, 46, 4, Math.PI / 4);
  // lighthouse
  k.cyl(3, 4.5, 14, 0xf4f0e8, 20, 0, -100, 10).cyl(2.4, 3, 8, 0xc03a2a, 20, 14, -100, 10).cyl(2.4, 2.4, 6, 0xf4f0e8, 20, 22, -100, 10);
  k.cyl(2.6, 2.6, 2.6, 0xffe6a0, 20, 28, -100, 8, 2).cone(3.4, 3.4, 0xc03a2a, 20, 30.6, -100, 8);
  // crates and a market square
  for (let i = 0; i < 10; i++) k.box(1.6, 1.6, 1.6, 0x8a6a3e, -30 + (i % 5) * 2.2, 0, -8 + Math.floor(i / 5) * 2.2, i * 0.4);
  // ships moored by the pier
  [[60, -12], [90, 14]].forEach(([x, z], i) => {
    k.add(new THREE.BoxGeometry(18, 3, 6), mat(0x6a4a2a), x, -0.2, z, 0, 0, 0).cone(3.2, 6, 0x6a4a2a, x + 12, -0.2 - 0, z, 4, 0);
    k.cyl(0.25, 0.3, 14, 0x4a3320, x, 1, z, 5).box(0.3, 8, 8, i ? 0xc03a2a : 0xf4f0e8, x + 0.4, 5, z);
  });
  return k.finish();
}

function iceSpires(): THREE.Group {
  const k = new Kit();
  ring(7, 32, (x, z, i) => k.cone(4, 24 + (i % 3) * 8, i % 2 ? 0xbfe3f5 : 0x9ccbe8, x, -1, z, 5));
  // Ymir statue
  const ice = 0xcfeaf8;
  k.cyl(3, 3.6, 16, ice, -4.5, 0, 0, 6).cyl(3, 3.6, 16, ice, 4.5, 0, 0, 6).box(14, 14, 8, ice, 0, 16, 0).ball(4.2, 0xe6f6ff, 0, 34, 0);
  k.add(new THREE.CylinderGeometry(1.8, 2.2, 15, 6), mat(ice), -10, 27, 0, 0, 0, 0.5).add(new THREE.CylinderGeometry(1.8, 2.2, 15, 6), mat(ice), 10, 27, 0, 0, 0, -0.5);
  k.ball(0.9, 0x7ad8ff, -1.6, 34.4, 3.6, 1, 2).ball(0.9, 0x7ad8ff, 1.6, 34.4, 3.6, 1, 2);
  // yeti tents
  ring(5, 52, (x, z, i, a) => k.cone(5, 6.5, i % 2 ? 0xf4f0ea : 0xd8d0c4, x, 0, z, 6, -a));
  return k.finish();
}

function lakeShrine(): THREE.Group {
  const k = new Kit();
  k.foundation(14, 0xb8b0a0, 4);
  k.cyl(11, 12, 1.4, 0xe8e2d4, 0, 0, 0, 12);
  k.cyl(4, 5, 24, 0xf0ead8, 0, 1, 0, 8).cyl(5.6, 5.6, 1, 0xd8d0be, 0, 17, 0, 8).cone(6.8, 9, 0x3f8f9a, 0, 25, 0, 8);
  ring(4, 7.5, (x, z) => k.cyl(0.5, 0.6, 6, 0xe8e2d4, x, 1.4, z, 6));
  k.ball(1, 0x9fe0ff, 0, 35.5, 0, 1, 1.8);
  return k.finish();
}

function desertPyramid(): THREE.Group {
  const k = new Kit();
  k.foundation(70, 0xb06a3a, 4);
  for (let i = 0; i < 6; i++) k.box(84 - i * 14, 6, 84 - i * 14, i % 2 ? 0xd8a060 : 0xe0a868, 0, i * 6, 0);
  k.cone(6.5, 9, 0xf0c050, 0, 36, 0, 4, Math.PI / 4, 0.6);
  k.box(10, 9, 3, 0x120d0a, 0, 0, 42.3);
  ring(4, 62, (x, z) => k.box(3, 20, 3, 0xd8a060, x, 0, z).cone(2.4, 4, 0xf0c050, x, 20, z, 4, Math.PI / 4));
  return k.finish();
}

function treehouseVillage(): THREE.Group {
  const k = new Kit();
  k.cyl(5.5, 7.5, 62, 0x6a4a2c, 0, -3, 0, 9).ball(24, 0x2f8f3d, 0, 66, 0, 0.55).ball(18, 0x3fa84a, 10, 60, 6, 0.55);
  [16, 28, 40].forEach((y, li) => {
    k.cyl(11 - li, 11 - li, 0.8, 0x9a7a4a, 0, y, 0, 12);
    ring(3, 8 - li, (x, z, i) => k.house(4.2, 3, 4.2, 0xc8a870, 0x2f8f3d, x, y + 0.8, z, i));
  });
  ring(4, 34, (x, z, _i, a) => {
    k.cyl(1.8, 2.6, 28, 0x6a4a2c, x, -3, z, 7).ball(9, 0x3f9f4a, x, 28, z, 0.6).cyl(5, 5, 0.6, 0x9a7a4a, x, 14, z, 8);
    k.box(Math.hypot(x, z) - 14, 0.3, 1.1, 0x8a6a3a, x / 2, 14.4, z / 2, -a + Math.PI * 0).ball(0.6, 0xffd060, x, 17, z, 1, 1.4);
  });
  return k.finish();
}

function brokenSword(): THREE.Group {
  const k = new Kit();
  const steel = 0xbfc8d4;
  k.foundation(10, 0x7a746a, 3);
  k.box(5, 26, 1.2, steel, 0, 0, 0).cone(2.6, 5, steel, 0, 26, 0, 3, Math.PI / 6);
  // the other half lies on the ground with the hilt
  k.add(new THREE.BoxGeometry(5, 24, 1.2), mat(steel), 14, 3, 6, 0, 0.6, Math.PI / 2 - 0.15);
  k.add(new THREE.BoxGeometry(22, 2.4, 3.2), mat(0xb8863a), 29, 2.5, 18, 0, 0.6 + Math.PI / 2, 0);
  k.add(new THREE.CylinderGeometry(1.1, 1.1, 10, 6), mat(0x5a3d26), 35, 2, 22, 0, 0.6, Math.PI / 2 - 0.15);
  k.ball(1.7, 0xb8863a, 41, 2.5, 26);
  ring(6, 16, (x, z, i) => k.add(new THREE.DodecahedronGeometry(2.2 + (i % 3) * 0.6, 0), mat(0x77746a), x, 1.2, z));
  return k.finish();
}

function oniShrine(): THREE.Group {
  const k = new Kit();
  k.foundation(30, 0x3a2e2c, 4);
  [0, 1, 2].forEach((i) => {
    const z = -24 + i * 9;
    k.cyl(0.7, 0.8, 10 - i, 0xc03030, -4.2 + i * 0.1, 0, z, 8).cyl(0.7, 0.8, 10 - i, 0xc03030, 4.2 - i * 0.1, 0, z, 8);
    k.box(12.5 - i * 0.6, 0.9, 1.2, 0x1a1214, 0, 9.4 - i, z).box(10, 0.7, 0.9, 0xc03030, 0, 7.4 - i, z);
  });
  k.box(18, 2, 18, 0x4a3a38, 0, 0, 12);
  [[14, 4], [11, 4], [8, 4]].forEach(([w, h], i) => {
    k.box(w - 2, h, w - 2, 0xe8d8c0, 0, 2 + i * 6, 12);
    k.cone((w + 4) * 0.72, 3.6, 0x2a1a1c, 0, 2 + i * 6 + h, 12, 4, Math.PI / 4);
  });
  k.ball(1, 0xff5a7a, 0, 25, 12, 1, 1.8);
  ring(4, 10, (x, z) => k.box(0.8, 1.2, 0.8, 0x3a2a2c, x, 2, 12 + z).ball(0.5, 0xff8aa0, x, 3.7, 12 + z, 1, 1.6), Math.PI / 4);
  return k.finish();
}

const BUILDERS: Partial<Record<WorldSite['kind'], (ground: Ground) => THREE.Group>> = {
  world_tree: worldTree,
  cave_entrance: caveEntrance,
  dwarf_gate: dwarfGate,
  thunder_pillars: thunderPillars,
  coral_towers: coralTowers,
  siren_rocks: sirenRocks,
  fang_city: fangCity,
  lizard_temple: lizardTemple,
  harpy_nests: harpyNests,
  ashkar_citadel: ashkarCitadel,
  orc_camp: orcCamp,
  ogre_den: ogreDen,
  troll_bridge: trollHut,
  east_port: eastPort,
  ice_spires: iceSpires,
  lake_shrine: lakeShrine,
  desert_pyramid: desertPyramid,
  treehouse_village: treehouseVillage,
  broken_sword: brokenSword,
  oni_shrine: oniShrine,
};

// ---------------------------------------------------------------------------------------------

interface CullEntry {
  x: number;
  z: number;
  group: THREE.Group;
}

export class RegionLandmarks {
  public readonly group = new THREE.Group();
  private readonly builtIds = new Set<string>();
  private readonly entries: CullEntry[] = [];

  constructor(private readonly seed: number) {
    this.syncLoadedTiles();
    for (const b of WORLD_BRIDGES) {
      const g = b.id.startsWith('pier') ? pier(b) : stoneBridge(b);
      g.position.set(b.x, 0, b.z);
      g.name = b.id;
      this.group.add(g);
      this.entries.push({ x: b.x, z: b.z, group: g });
    }
  }

  /** Builds any region landmark whose 4 m terrain tiles are loaded (no macro fallback). */
  public syncLoadedTiles(): void {
    for (const site of WORLD_SITES) {
      if (this.builtIds.has(site.id)) continue;
      const build = BUILDERS[site.kind];
      if (!build) continue;
      if (
        terrainData.isActive &&
        !terrainData.getTilesInRadius(site.x, site.z, 150).every(({ tx, tz }) => terrainData.hasTile(tx, tz))
      ) {
        continue;
      }
      const baseY = getTerrainHeight(site.x, site.z, this.seed);
      const g = build((lx, lz) => getTerrainHeight(site.x + lx, site.z + lz, this.seed) - baseY);
      g.position.set(site.x, baseY, site.z);
      g.rotation.y = site.kind === 'east_port' ? 0 : (site.rotationY ?? 0);
      g.name = site.id;
      this.group.add(g);
      this.builtIds.add(site.id);
      this.entries.push({ x: site.x, z: site.z, group: g });
    }
  }

  /**
   * Hides far landmarks & bridges outside `maxDist` (strictly inside near-terrain visibility)
   * so no structure ever floats over culled terrain or coarse macro mismatches.
   */
  public updateVisibility(cameraPos: THREE.Vector3, maxDist: number): void {
    const maxDistSq = maxDist * maxDist;
    for (const e of this.entries) {
      const dx = e.x - cameraPos.x;
      const dz = e.z - cameraPos.z;
      e.group.visible = dx * dx + dz * dz <= maxDistSq;
    }
  }
}
