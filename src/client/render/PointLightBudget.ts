/**
 * Keeps the number of visible PointLights at fixed steps.
 *
 * three.js bakes the light count into every lit shader program, so each time a spill light, a hub
 * landmark light or a town light turns on or off, every lit material is recompiled on the next
 * frame (tens of programs, about 0.5-1 s each on ANGLE / D3D11). Unlit filler lights top the real
 * ones up to the next step, so the count only changes when crossing a step; `precompile` builds
 * the programs of the current step while the game loads.
 */
import * as THREE from 'three';

export class PointLightBudget {
  private readonly tracked: THREE.PointLight[] = [];
  private readonly fillers: THREE.PointLight[] = [];
  private readonly group = new THREE.Group();
  private steps: number[] = [1];

  constructor(private readonly scene: THREE.Scene) {
    this.group.name = 'PointLightBudget';
    scene.add(this.group);
  }

  /** Registers every PointLight under `root` (call once the world is built; lights added later count only after another call). */
  track(root: THREE.Object3D): void {
    root.traverse((o) => {
      const pl = o as THREE.PointLight;
      if (pl.isPointLight && !this.fillers.includes(pl) && !this.tracked.includes(pl)) this.tracked.push(pl);
    });
  }

  /** Number of registered (real) PointLights. */
  get trackedCount(): number {
    return this.tracked.length;
  }

  /** Allowed visible counts, e.g. `[3, 9]`: the real count is rounded up to the next one. */
  setSteps(steps: number[]): void {
    this.steps = [...new Set(steps)].sort((a, b) => a - b);
    this.ensureFillers(this.steps[this.steps.length - 1]);
  }

  /** Call right before rendering, after every system has placed its lights. Returns the visible total. */
  update(): number {
    const real = this.countVisible();
    const target = this.steps.find((s) => s >= real) ?? real;
    this.showFillers(target - real);
    return target;
  }

  /**
   * Compiles every material in the scene (plus `extra`) for the current light count and resolves once the
   * driver has finished them all, so the first frames never wait on a shader. Other steps compile on first use.
   */
  async precompile(
    renderer: THREE.WebGLRenderer,
    camera: THREE.Camera,
    target: THREE.WebGLRenderTarget | null,
    /** Objects created later in play (monsters, effects): added to the scene only while compiling. */
    extra?: THREE.Object3D,
  ): Promise<void> {
    this.update();
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(target);
    if (extra) this.scene.add(extra);
    let ready: Promise<unknown>;
    try {
      ready = renderer.compileAsync(this.scene, camera);
    } finally {
      if (extra) this.scene.remove(extra);
      renderer.setRenderTarget(prev);
    }
    await ready;
  }

  private countVisible(): number {
    let n = 0;
    for (const pl of this.tracked) {
      let o: THREE.Object3D | null = pl;
      let visible = true;
      while (o) {
        if (!o.visible) {
          visible = false;
          break;
        }
        if (o === this.scene) break;
        o = o.parent;
      }
      if (visible && o === this.scene) n++;
    }
    return n;
  }

  private ensureFillers(count: number): void {
    while (this.fillers.length < count) {
      // Black, zero intensity, 1 m range, far below the world: adds a loop iteration in the shader and no light
      const pl = new THREE.PointLight(0x000000, 0, 1, 2);
      pl.position.set(0, -100000, 0);
      pl.visible = false;
      pl.name = `PointLightBudget_filler${this.fillers.length}`;
      this.fillers.push(pl);
      this.group.add(pl);
    }
  }

  private showFillers(count: number): void {
    this.ensureFillers(count);
    for (let i = 0; i < this.fillers.length; i++) this.fillers[i].visible = i < count;
  }
}
