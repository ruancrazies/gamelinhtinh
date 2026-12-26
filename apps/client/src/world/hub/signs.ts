/** Painted signs with text. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface Sign { x: number; y: number; z: number; ry: number; w: number; h: number; title: string; sub?: string; bg: string; fg: string }

const COLS = 4;
const CELL = 384;

/** All signs in one mesh: every one gets a cell of a shared canvas. */
export function buildSigns(signs: readonly Sign[]): THREE.Mesh {
  // cells keep the proportions of the widest signs; the text is laid out for the true shape of each sign
  const rows = Math.ceil(signs.length / COLS);
  const canvas = document.createElement('canvas');
  canvas.width = COLS * CELL;
  canvas.height = rows * (CELL / 2);
  const ctx = canvas.getContext('2d')!;
  const parts: THREE.BufferGeometry[] = [];
  const at = new THREE.Matrix4();
  signs.forEach((s, i) => {
    const [cx, cy] = [(i % COLS) * CELL, Math.floor(i / COLS) * (CELL / 2)];
    // work in units of 100 per metre, squeezed into the cell
    const [W, H] = [s.w * 100, s.h * 100];
    ctx.save();
    ctx.beginPath();
    ctx.rect(cx, cy, CELL, CELL / 2);
    ctx.clip();
    ctx.translate(cx, cy);
    ctx.scale(CELL / W, CELL / 2 / H);
    ctx.fillStyle = s.bg;
    ctx.fillRect(0, 0, W, H);
    for (let k = 0; k < 40; k++) {
      ctx.fillStyle = k % 2 ? 'rgba(0,0,0,0.05)' : 'rgba(255,240,210,0.045)';
      ctx.fillRect(0, (k * 0.618 * H) % H, W, H * 0.02);
    }
    ctx.strokeStyle = '#d4aa6a';
    ctx.lineWidth = H * 0.045;
    ctx.strokeRect(H * 0.06, H * 0.06, W - H * 0.12, H * 0.88);
    ctx.fillStyle = s.fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `bold ${Math.min(H * (s.sub ? 0.26 : 0.46), (W / s.title.length) * 1.45)}px Georgia, "Times New Roman", serif`;
    ctx.fillText(s.title, W / 2, H * (s.sub ? 0.36 : 0.52), W - H * 0.3);
    if (s.sub) {
      ctx.font = `${Math.min(H * 0.17, (W / s.sub.length) * 1.7)}px Georgia, "Times New Roman", serif`;
      ctx.fillText(s.sub, W / 2, H * 0.68, W - H * 0.3);
    }
    ctx.restore();
    const g = new THREE.PlaneGeometry(s.w, s.h);
    const uv = g.attributes.uv;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, (cx + 1 + uv.getX(k) * (CELL - 2)) / canvas.width, 1 - (cy + 1 + (1 - uv.getY(k)) * (CELL / 2 - 2)) / canvas.height);
    parts.push(g.applyMatrix4(at.makeRotationY(s.ry).setPosition(s.x, s.y, s.z)));
  });
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const mesh = new THREE.Mesh(mergeGeometries(parts), new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.25, roughness: 0.8 }));
  mesh.name = 'hub_signs';
  mesh.receiveShadow = true;
  return mesh;
}
