/**
 * Meshes for the town props of worldTownLife.ts: tavern tables and signs, forge anvil / furnace /
 * weapon rack, temple altar and statues, barracks training dummies, shop crates, farm barns, fences,
 * haystacks, scarecrows and troughs. Shared geometries + materials; one Group per town.
 */
import * as THREE from 'three';
import type { Prop } from '@shared/worldTownLife';
import { getTerrainHeight } from '@shared/terrainMath';

const geo = {
  box: new THREE.BoxGeometry(1, 1, 1),
  cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 12),
  barrel: new THREE.CylinderGeometry(0.38, 0.33, 0.95, 12),
  sphere: new THREE.SphereGeometry(0.5, 12, 8),
  cone: new THREE.ConeGeometry(0.5, 1, 12),
  haystack: new THREE.SphereGeometry(1, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2),
};

export interface PropMaterials {
  wood: THREE.Material;
  darkWood: THREE.Material;
  stone: THREE.Material;
  iron: THREE.Material;
  roof: THREE.Material;
  barnRed: THREE.Material;
  hay: THREE.Material;
  cloth: THREE.Material;
  ember: THREE.MeshStandardMaterial;
  signTavern: THREE.Material;
  signForge: THREE.Material;
  signShop: THREE.Material;
  gold: THREE.Material;
}

export function propMaterials(textures: { wood: THREE.Texture; stoneWall: THREE.Texture; roofTiles: THREE.Texture }): PropMaterials {
  const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ roughness: 0.85, ...o });
  return {
    wood: std({ map: textures.wood, color: 0xa07850 }),
    darkWood: std({ map: textures.wood, color: 0x5a4030 }),
    stone: std({ map: textures.stoneWall, color: 0xb8b0a0 }),
    iron: std({ color: 0x3a3c42, roughness: 0.4, metalness: 0.8 }),
    roof: std({ map: textures.roofTiles, color: 0x7a3a2a }),
    barnRed: std({ map: textures.wood, color: 0xa8382c }),
    hay: std({ color: 0xd9b75a, roughness: 1 }),
    cloth: std({ color: 0x8a6a4a }),
    ember: std({ color: 0x401008, emissive: 0xff5a10, emissiveIntensity: 1.6, roughness: 0.6 }),
    signTavern: std({ color: 0xc98a2a }),
    signForge: std({ color: 0x5a5f6a }),
    signShop: std({ color: 0x3f7fb3 }),
    gold: std({ color: 0xd9b23a, metalness: 0.7, roughness: 0.3 }),
  };
}

function part(g: THREE.Group, m: THREE.Material, kind: keyof typeof geo, sx: number, sy: number, sz: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.Mesh {
  const o = new THREE.Mesh(geo[kind], m);
  o.scale.set(sx, sy, sz);
  o.position.set(x, y, z);
  o.rotation.set(rx, ry, rz);
  o.castShadow = true;
  o.receiveShadow = true;
  g.add(o);
  return o;
}

function sign(g: THREE.Group, M: PropMaterials, board: THREE.Material, icon: (g: THREE.Group) => void): void {
  part(g, M.darkWood, 'box', 0.08, 0.08, 1.2, 0, 3.1, 0.55); // bracket
  part(g, M.darkWood, 'box', 0.9, 0.6, 0.06, 0, 2.6, 1.05, 0, Math.PI / 2, 0);
  part(g, board, 'box', 0.8, 0.5, 0.08, 0, 2.6, 1.05, 0, Math.PI / 2, 0);
  icon(g);
}

/** Builds one prop at world position (ground height from the terrain). */
export function buildProp(p: Prop, M: PropMaterials, seed: number): THREE.Object3D {
  const g = new THREE.Group();
  switch (p.kind) {
    case 'table':
      part(g, M.wood, 'box', 1.0, 0.08, 1.9, 0, 0.78, 0);
      for (const [x, z] of [[-0.4, -0.8], [0.4, -0.8], [-0.4, 0.8], [0.4, 0.8]]) part(g, M.darkWood, 'box', 0.08, 0.76, 0.08, x, 0.38, z);
      // mugs and a plate
      part(g, M.gold, 'cyl', 0.12, 0.16, 0.12, 0.2, 0.9, -0.4);
      part(g, M.gold, 'cyl', 0.12, 0.16, 0.12, -0.25, 0.9, 0.5);
      part(g, M.stone, 'cyl', 0.36, 0.03, 0.36, 0, 0.84, 0.1);
      break;
    case 'bench':
      part(g, M.wood, 'box', 0.35, 0.07, 1.9, 0, 0.45, 0);
      for (const z of [-0.8, 0.8]) part(g, M.darkWood, 'box', 0.3, 0.44, 0.07, 0, 0.22, z);
      break;
    case 'barrel':
      part(g, M.wood, 'barrel', 1, 1, 1, 0, 0.48, 0);
      for (const y of [0.2, 0.76]) part(g, M.iron, 'cyl', 0.8, 0.04, 0.8, 0, y, 0);
      break;
    case 'tavern_sign':
      sign(g, M, M.signTavern, (s) => part(s, M.gold, 'cyl', 0.16, 0.24, 0.16, 0, 2.6, 1.12));
      break;
    case 'forge_sign':
      sign(g, M, M.signForge, (s) => {
        part(s, M.iron, 'box', 0.08, 0.32, 0.06, 0, 2.6, 1.13, 0, 0, 0.7);
        part(s, M.iron, 'box', 0.08, 0.32, 0.06, 0, 2.6, 1.13, 0, 0, -0.7);
      });
      break;
    case 'shop_sign':
      sign(g, M, M.signShop, (s) => part(s, M.gold, 'sphere', 0.22, 0.22, 0.1, 0, 2.6, 1.12));
      break;
    case 'anvil':
      part(g, M.darkWood, 'cyl', 0.55, 0.55, 0.55, 0, 0.28, 0); // stump
      part(g, M.iron, 'box', 0.7, 0.18, 0.28, 0, 0.64, 0);
      part(g, M.iron, 'cone', 0.16, 0.3, 0.16, 0.45, 0.66, 0, 0, 0, -Math.PI / 2);
      break;
    case 'furnace': {
      part(g, M.stone, 'box', 1.8, 1.2, 1.4, 0, 0.6, 0);
      part(g, M.stone, 'box', 0.9, 2.6, 0.9, 0, 2.3, -0.3); // chimney
      const ember = part(g, M.ember, 'box', 1.0, 0.25, 0.7, 0, 1.25, 0.2);
      ember.castShadow = false;
      // no PointLight: every extra light makes three.js recompile shaders and costs fill rate; the ember glows instead
      break;
    }
    case 'weapon_rack':
      part(g, M.darkWood, 'box', 1.6, 0.08, 0.1, 0, 1.4, 0);
      part(g, M.darkWood, 'box', 1.6, 0.08, 0.1, 0, 0.4, 0);
      for (let i = 0; i < 4; i++) {
        const x = -0.6 + i * 0.4;
        part(g, M.iron, 'box', 0.06, 1.6, 0.04, x, 0.95, 0.06, 0, 0, (i % 2 ? 0.08 : -0.08));
      }
      break;
    case 'grindstone':
      part(g, M.stone, 'cyl', 0.9, 0.18, 0.9, 0, 0.75, 0, 0, 0, Math.PI / 2);
      for (const x of [-0.18, 0.18]) part(g, M.darkWood, 'box', 0.08, 0.75, 0.08, x, 0.38, 0);
      break;
    case 'dummy':
      part(g, M.darkWood, 'cyl', 0.12, 1.8, 0.12, 0, 0.9, 0);
      part(g, M.hay, 'cyl', 0.5, 0.8, 0.5, 0, 1.35, 0);
      part(g, M.hay, 'sphere', 0.38, 0.4, 0.38, 0, 1.95, 0);
      part(g, M.darkWood, 'box', 1.3, 0.1, 0.1, 0, 1.55, 0);
      break;
    case 'altar':
      part(g, M.stone, 'box', 1.6, 0.9, 0.9, 0, 0.45, 0);
      part(g, M.gold, 'cyl', 0.18, 0.35, 0.18, -0.5, 1.07, 0);
      part(g, M.gold, 'cyl', 0.18, 0.35, 0.18, 0.5, 1.07, 0);
      part(g, M.ember, 'sphere', 0.12, 0.12, 0.12, -0.5, 1.3, 0).castShadow = false;
      part(g, M.ember, 'sphere', 0.12, 0.12, 0.12, 0.5, 1.3, 0).castShadow = false;
      break;
    case 'statue':
      part(g, M.stone, 'box', 0.9, 0.6, 0.9, 0, 0.3, 0);
      part(g, M.stone, 'cyl', 0.45, 1.3, 0.35, 0, 1.25, 0);
      part(g, M.stone, 'sphere', 0.32, 0.36, 0.32, 0, 2.08, 0);
      break;
    case 'crates':
      part(g, M.wood, 'box', 0.8, 0.8, 0.8, 0, 0.4, 0, 0, 0.2, 0);
      part(g, M.wood, 'box', 0.7, 0.7, 0.7, 0.75, 0.35, 0.2, 0, -0.3, 0);
      part(g, M.wood, 'box', 0.6, 0.6, 0.6, 0.3, 1.1, 0.1, 0, 0.6, 0);
      break;
    case 'barn': {
      const w = p.w ?? 10;
      const d = p.d ?? 8;
      part(g, M.barnRed, 'box', w, 4.2, d, 0, 2.1, 0);
      // gable roof: two slabs
      for (const s of [-1, 1]) part(g, M.roof, 'box', w + 0.6, 0.25, d * 0.62, 0, 5.1, s * d * 0.25, s * 0.62, 0, 0);
      part(g, M.barnRed, 'box', w * 0.98, 1.6, 0.2, 0, 4.9, 0, 0, 0, 0).scale.set(w * 0.98, 1.6, d * 0.02);
      // big doors with white X braces
      part(g, M.darkWood, 'box', 3.2, 3.2, 0.12, 0, 1.6, d / 2 + 0.05);
      part(g, M.hay, 'box', 4.2, 0.18, 0.06, 0, 1.6, d / 2 + 0.12, 0, 0, 0.78);
      part(g, M.hay, 'box', 4.2, 0.18, 0.06, 0, 1.6, d / 2 + 0.12, 0, 0, -0.78);
      break;
    }
    case 'fence': {
      const w = p.w ?? 12;
      const d = p.d ?? 10;
      const rail = (x0: number, z0: number, x1: number, z1: number) => {
        const len = Math.hypot(x1 - x0, z1 - z0);
        const a = Math.atan2(x1 - x0, z1 - z0);
        for (const y of [0.45, 0.95]) part(g, M.wood, 'box', 0.08, 0.1, len, (x0 + x1) / 2, y, (z0 + z1) / 2, 0, a, 0);
        const n = Math.ceil(len / 2.5);
        for (let i = 0; i <= n; i++) part(g, M.darkWood, 'box', 0.12, 1.15, 0.12, x0 + ((x1 - x0) * i) / n, 0.57, z0 + ((z1 - z0) * i) / n);
      };
      rail(-w / 2, -d / 2, w / 2, -d / 2);
      rail(w / 2, -d / 2, w / 2, d / 2);
      rail(w / 2, d / 2, 1.5, d / 2); // gate gap
      rail(-1.5, d / 2, -w / 2, d / 2);
      rail(-w / 2, d / 2, -w / 2, -d / 2);
      break;
    }
    case 'haystack':
      part(g, M.hay, 'haystack', 1.8, 1.6, 1.8, 0, 0, 0);
      part(g, M.hay, 'cyl', 1.0, 0.9, 1.4, 2.6, 0.45, 0.6, 0, 0, Math.PI / 2);
      break;
    case 'scarecrow':
      part(g, M.darkWood, 'box', 0.1, 2.2, 0.1, 0, 1.1, 0);
      part(g, M.darkWood, 'box', 1.6, 0.08, 0.08, 0, 1.7, 0);
      part(g, M.cloth, 'box', 0.6, 0.7, 0.3, 0, 1.55, 0);
      part(g, M.hay, 'sphere', 0.34, 0.36, 0.34, 0, 2.2, 0);
      part(g, M.darkWood, 'cone', 0.8, 0.4, 0.8, 0, 2.5, 0);
      break;
    case 'trough':
      part(g, M.wood, 'box', 2.2, 0.5, 0.6, 0, 0.25, 0);
      break;
  }
  g.position.set(p.x, getTerrainHeight(p.x, p.z, seed), p.z);
  g.rotation.y = p.rot;
  return g;
}
