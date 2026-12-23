/**
 * Phase 5: hands the water shader a copy of the opaque scene (HDR colour + depth) taken right before the first water
 * surface of the frame is drawn. WebGL2 forbids sampling the attachments of the bound framebuffer, hence the copy.
 *
 * The colour goes into the composer's idle ping-pong buffer, so the only extra memory is one depth texture.
 *
 * The copy costs ~0.5 ms on the reference GPU. An occlusion query around all water draws tells whether any water pixel passed
 * the depth test; while none does (sea behind a mountain) the copy is skipped. The answer is a frame or two old, so the first
 * pixels of water appearing from behind a ridge may use the previous copy once.
 */
import * as THREE from 'three';

export interface WaterSceneUniforms {
  tSceneColor: { value: THREE.Texture | null };
  tSceneDepth: { value: THREE.Texture | null };
  uSceneTexel: { value: THREE.Vector2 };
  /** near, far of the camera. */
  uCamRange: { value: THREE.Vector2 };
  /** Half of projection[0][0], [1][1]: turns view-space offset / z into uv. */
  uProjScale: { value: THREE.Vector2 };
  uViewProj: { value: THREE.Matrix4 };
  uInvViewProj: { value: THREE.Matrix4 };
}

interface RtProps {
  __webglFramebuffer?: WebGLFramebuffer;
}

export class WaterSceneGrab {
  public readonly uniforms: WaterSceneUniforms = {
    tSceneColor: { value: null },
    tSceneDepth: { value: null },
    uSceneTexel: { value: new THREE.Vector2(1, 1) },
    uCamRange: { value: new THREE.Vector2(0.6, 22000) },
    uProjScale: { value: new THREE.Vector2(1, 1) },
    uViewProj: { value: new THREE.Matrix4() },
    uInvViewProj: { value: new THREE.Matrix4() },
  };

  private depthRt: THREE.WebGLRenderTarget | null = null;
  private source: THREE.WebGLRenderTarget | null = null;
  private colorCopy: THREE.WebGLRenderTarget | null = null;
  private fresh = true;
  private active: WebGLQuery | null = null;
  private readonly pending: WebGLQuery[] = [];
  /** Whether any water pixel passed the depth test in a recent frame. */
  public visible = true;
  /** QA counter: scene copies since start. */
  public copies = 0;

  constructor(private readonly renderer: THREE.WebGLRenderer) {}

  /** Arms the grab for the scene render that follows. `colorCopy` must match `source` in size and colour format. */
  public beginFrame(source: THREE.WebGLRenderTarget, colorCopy: THREE.WebGLRenderTarget, camera: THREE.PerspectiveCamera): void {
    const { width, height } = source;
    if (!this.depthRt || this.depthRt.width !== width || this.depthRt.height !== height) {
      this.depthRt?.depthTexture?.dispose();
      this.depthRt?.dispose();
      // Same format as RenderPipeline.Depth: a depth blit needs identical formats. The 8-bit colour attachment is unused.
      const depth = new THREE.DepthTexture(width, height, THREE.UnsignedIntType);
      depth.minFilter = depth.magFilter = THREE.NearestFilter;
      depth.name = 'WaterSceneGrab.Depth';
      this.depthRt = new THREE.WebGLRenderTarget(width, height, { format: THREE.RedFormat, depthBuffer: true, depthTexture: depth });
      this.depthRt.texture.name = 'WaterSceneGrab.Unused';
    }
    for (const rt of [this.depthRt, colorCopy]) {
      if (!this.framebufferOf(rt)) this.renderer.initRenderTarget(rt);
    }
    this.source = source;
    this.colorCopy = colorCopy;
    this.fresh = false;

    const u = this.uniforms;
    u.tSceneColor.value = colorCopy.texture;
    u.tSceneDepth.value = this.depthRt.depthTexture;
    u.uSceneTexel.value.set(1 / width, 1 / height);
    u.uCamRange.value.set(camera.near, camera.far);
    camera.updateMatrixWorld();
    u.uProjScale.value.set(camera.projectionMatrix.elements[0] * 0.5, camera.projectionMatrix.elements[5] * 0.5);
    u.uViewProj.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    u.uInvViewProj.value.copy(u.uViewProj.value).invert();
  }

  /** Called by every water mesh right before it is drawn; only the first one of the frame copies. */
  public ensure(): void {
    if (this.fresh || !this.source || !this.colorCopy || !this.depthRt) return;
    this.fresh = true;
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    this.pollVisibility(gl);
    if (!this.active && this.pending.length < 4) {
      this.active = gl.createQuery();
      if (this.active) gl.beginQuery(gl.ANY_SAMPLES_PASSED_CONSERVATIVE, this.active);
    }
    if (!this.visible) return;
    this.copies++;
    const state = this.renderer.state;
    const src = this.framebufferOf(this.source)!;
    const { width: w, height: h } = this.source;
    state.bindFramebuffer(gl.READ_FRAMEBUFFER, src);
    state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.framebufferOf(this.colorCopy)!);
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.framebufferOf(this.depthRt)!);
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
    state.bindFramebuffer(gl.FRAMEBUFFER, src);
  }

  /** After the last water surface (or the end of the scene when that one was hidden). */
  public finish(): void {
    if (!this.active) return;
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    gl.endQuery(gl.ANY_SAMPLES_PASSED_CONSERVATIVE);
    this.pending.push(this.active);
    this.active = null;
  }

  private pollVisibility(gl: WebGL2RenderingContext): void {
    while (this.pending.length > 0 && gl.getQueryParameter(this.pending[0], gl.QUERY_RESULT_AVAILABLE)) {
      const q = this.pending.shift()!;
      this.visible = Boolean(gl.getQueryParameter(q, gl.QUERY_RESULT));
      gl.deleteQuery(q);
    }
  }

  private framebufferOf(rt: THREE.WebGLRenderTarget): WebGLFramebuffer | undefined {
    return (this.renderer.properties.get(rt) as RtProps).__webglFramebuffer;
  }

  public dispose(): void {
    this.depthRt?.depthTexture?.dispose();
    this.depthRt?.dispose();
    this.depthRt = null;
  }
}
