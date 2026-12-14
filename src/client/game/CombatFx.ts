/**
 * Visual feedback for combat: floating damage numbers (DOM overlay) and the sword slash arc.
 */
import * as THREE from 'three';

interface FloatingText {
  el: HTMLDivElement;
  pos: THREE.Vector3;
  age: number;
  life: number;
  rise: number;
}

interface Slash {
  group: THREE.Group;
  mesh: THREE.Mesh;
  age: number;
  life: number;
}

export class CombatFx {
  private readonly layer: HTMLDivElement;
  private readonly texts: FloatingText[] = [];
  private readonly slashes: Slash[] = [];
  private readonly tmp = new THREE.Vector3();
  readonly group = new THREE.Group();

  constructor(parent: HTMLElement) {
    this.layer = document.createElement('div');
    this.layer.style.cssText = 'position:fixed;inset:0;pointer-events:none;overflow:hidden;z-index:15;';
    parent.appendChild(this.layer);
  }

  /** `kind`: normal hit, heavy hit (orange, bigger) or a message such as "KO". */
  spawnText(text: string, at: THREE.Vector3, kind: 'normal' | 'heavy' | 'kill'): void {
    const el = document.createElement('div');
    el.textContent = text;
    const color = kind === 'normal' ? '#ffffff' : kind === 'heavy' ? '#ffb347' : '#ff5d5d';
    const size = kind === 'normal' ? 18 : kind === 'heavy' ? 26 : 22;
    el.style.cssText =
      `position:absolute;left:0;top:0;font:800 ${size}px 'Segoe UI',system-ui,sans-serif;color:${color};` +
      'text-shadow:0 0 3px #000,0 2px 4px rgba(0,0,0,0.8);white-space:nowrap;will-change:transform,opacity;';
    this.layer.appendChild(el);
    this.texts.push({
      el,
      pos: at.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.5, 0, (Math.random() - 0.5) * 0.5)),
      age: 0,
      life: 0.95,
      rise: 1.4,
    });
  }

  /** Flat arc in front of the attacker, fading out quickly. */
  spawnSlash(pos: THREE.Vector3, yaw: number, range: number, arc: number, color = 0xfff1c9): void {
    const geo = new THREE.RingGeometry(range * 0.35, range, 28, 1, -Math.PI / 2 - arc / 2, arc);
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.75,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    const group = new THREE.Group();
    group.position.copy(pos);
    group.rotation.y = yaw;
    group.add(mesh);
    this.group.add(group);
    this.slashes.push({ group, mesh, age: 0, life: 0.2 });
  }

  update(dt: number, camera: THREE.PerspectiveCamera): void {
    for (let i = this.texts.length - 1; i >= 0; i--) {
      const t = this.texts[i];
      t.age += dt;
      const u = t.age / t.life;
      if (u >= 1) {
        t.el.remove();
        this.texts.splice(i, 1);
        continue;
      }
      this.tmp.copy(t.pos);
      this.tmp.y += t.rise * (1 - Math.pow(1 - u, 2));
      this.tmp.project(camera);
      if (this.tmp.z > 1) {
        t.el.style.opacity = '0';
        continue;
      }
      const x = (this.tmp.x * 0.5 + 0.5) * window.innerWidth;
      const y = (-this.tmp.y * 0.5 + 0.5) * window.innerHeight;
      const pop = u < 0.12 ? 0.6 + (u / 0.12) * 0.6 : 1.2 - Math.min(0.2, (u - 0.12) * 0.4);
      t.el.style.transform = `translate(${x}px,${y}px) translate(-50%,-50%) scale(${pop})`;
      t.el.style.opacity = String(u < 0.6 ? 1 : 1 - (u - 0.6) / 0.4);
    }

    for (let i = this.slashes.length - 1; i >= 0; i--) {
      const s = this.slashes[i];
      s.age += dt;
      const u = s.age / s.life;
      if (u >= 1) {
        this.group.remove(s.group);
        s.mesh.geometry.dispose();
        (s.mesh.material as THREE.Material).dispose();
        this.slashes.splice(i, 1);
        continue;
      }
      (s.mesh.material as THREE.MeshBasicMaterial).opacity = 0.75 * (1 - u);
      s.group.scale.setScalar(0.85 + u * 0.25);
    }
  }
}
