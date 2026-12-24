/** Specks of dust floating around the camera inside caves. */
import * as THREE from 'three';

const COUNT = 150;
/** The specks fill a box of this size (m) that travels with the camera. */
const SIZE = 13;

export class CaveDust {
  readonly points: THREE.Points;
  private readonly home = new Float32Array(COUNT * 3);
  private readonly material: THREE.PointsMaterial;

  constructor() {
    const g = new THREE.BufferGeometry();
    for (let i = 0; i < COUNT * 3; i++) this.home[i] = (((i * 0.754877 + 0.31) % 1) + ((i * i * 0.1311) % 1)) * 0.5 * SIZE * 2;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(COUNT * 3), 3));
    this.material = new THREE.PointsMaterial({ size: 0.035, map: speck(), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    this.points = new THREE.Points(g, this.material);
    this.points.name = 'CaveDust';
    this.points.frustumCulled = false;
    this.points.visible = false;
  }

  /** `dark` 0..1 = how deep inside the camera is. */
  update(camera: THREE.Vector3, dark: number, color: THREE.Color, time: number): void {
    this.points.visible = dark > 0.05;
    if (!this.points.visible) return;
    this.material.opacity = dark * 0.5;
    this.material.color.copy(color);
    const p = this.points.geometry.attributes.position as THREE.BufferAttribute;
    const wrap = (v: number, c: number): number => c + ((((v - c) % SIZE) + SIZE * 1.5) % SIZE) - SIZE / 2;
    for (let i = 0; i < COUNT; i++) {
      const [x, y, z] = [this.home[i * 3], this.home[i * 3 + 1], this.home[i * 3 + 2]];
      p.setXYZ(
        i,
        wrap(x + time * 0.05 + 0.4 * Math.sin(time * 0.23 + i), camera.x),
        wrap(y - time * 0.035 + 0.25 * Math.sin(time * 0.31 + i * 1.7), camera.y),
        wrap(z + 0.4 * Math.cos(time * 0.19 + i * 2.3), camera.z),
      );
    }
    p.needsUpdate = true;
  }
}

function speck(): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = c.height = 16;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(8, 8, 0, 8, 8, 8);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 16, 16);
  return new THREE.CanvasTexture(c);
}
