/**
 * Phase 2B Camera Optics Passes (`LightDofPass` + `FilmOpticsPass`).
 *
 * 1. `LightDofPass` (HDR space, before Bloom/OutputPass, High screenshot/inspect shots only;
 *    auto-disabled during active `play` mode so aiming and combat readability never blur):
 *    - Reads the shared WebGL2 `depthTexture` (0 extra scene passes).
 *    - Keeps midground subject & distant mountain layers crisp (`maxFarBlur = 0.55 px`)
 *      while adding delicate foreground lens softness (`< 12 m`) with depth-aware bleed rejection.
 *
 * 2. `FilmOpticsPass` (Display sRGB space, after SMAA on Med & High):
 *    - Subtle luminance-masked photographic film grain (deterministic for `qa:shots`!).
 *    - Subtle soft radial optical vignette.
 */
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

const FULLSCREEN_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const LIGHT_DOF_FRAG = /* glsl */ `
  precision highp float;

  uniform sampler2D tDiffuse;
  uniform sampler2D tDepth;
  uniform vec2 uTexelSize;
  uniform float uNear;
  uniform float uFar;
  uniform float uFocusDist;
  uniform float uNearRange;
  uniform float uMaxNearBlurPx;
  uniform float uMaxFarBlurPx;
  uniform float uUnderwater;

  varying vec2 vUv;

  float linearizeDepth(float d) {
    float zNdc = d * 2.0 - 1.0;
    return (2.0 * uNear * uFar) / max(1e-4, uFar + uNear - zNdc * (uFar - uNear));
  }

  void main() {
    vec4 centerCol = texture2D(tDiffuse, vUv);
    if (uUnderwater > 0.5) {
      gl_FragColor = centerCol;
      return;
    }

    float rawD = texture2D(tDepth, vUv).r;
    // Never blur sky / volumetric clouds at far plane (keeps overhead cloud underside & silhouettes razor-sharp!)
    if (rawD >= 0.9999) {
      gl_FragColor = centerCol;
      return;
    }
    float linZ = linearizeDepth(rawD);

    // Compute signed Circle of Confusion (px): gentle near-foreground softness, ultra-subtle far softness
    // so distant mountain silhouettes & atmospheric layers remain crisp!
    float cocPx = 0.0;
    if (linZ < uNearRange) {
      float nearT = clamp((uNearRange - linZ) / max(1.0, uNearRange - 1.5), 0.0, 1.0);
      cocPx = nearT * nearT * uMaxNearBlurPx;
    } else if (linZ > uFocusDist * 2.2) {
      float farT = clamp((linZ - uFocusDist * 2.2) / max(200.0, uFocusDist * 14.0), 0.0, 1.0);
      cocPx = farT * uMaxFarBlurPx;
    }

    if (cocPx < 0.12) {
      gl_FragColor = centerCol;
      return;
    }

    // 8-tap Poisson / Vogel disc in HDR space
    vec2 taps[8];
    taps[0] = vec2( 0.95,  0.18);
    taps[1] = vec2( 0.34,  0.90);
    taps[2] = vec2(-0.56,  0.76);
    taps[3] = vec2(-0.96, -0.14);
    taps[4] = vec2(-0.42, -0.86);
    taps[5] = vec2( 0.52, -0.78);
    taps[6] = vec2( 0.38,  0.34);
    taps[7] = vec2(-0.36, -0.32);

    vec3 accum = centerCol.rgb;
    float wSum = 1.0;
    vec2 stepUv = uTexelSize * cocPx;

    for (int i = 0; i < 8; i++) {
      vec2 suv = clamp(vUv + taps[i] * stepUv, vec2(0.001), vec2(0.999));
      float sd = texture2D(tDepth, suv).r;
      float sLinZ = sd >= 0.9999 ? uFar : linearizeDepth(sd);
      // Depth-aware rejection stops sharp foreground silhouettes from bleeding into far background
      float w = (linZ > uFocusDist && sLinZ < linZ * 0.65) ? 0.05 : 1.0;
      accum += texture2D(tDiffuse, suv).rgb * w;
      wSum += w;
    }

    gl_FragColor = vec4(accum / wSum, centerCol.a);
  }
`;

const FILM_OPTICS_FRAG = /* glsl */ `
  precision highp float;

  uniform sampler2D tDiffuse;
  uniform vec2 uResolution;
  uniform float uTime;
  uniform float uGrainStrength;
  uniform float uVignetteStrength;
  /** 0 in the air, 1 under water: the picture sways a little. */
  uniform float uSway;

  varying vec2 vUv;

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  void main() {
    vec2 suv = vUv;
    if (uSway > 0.0) {
      vec2 edge = smoothstep(vec2(0.0), vec2(0.08), vUv) * smoothstep(vec2(0.0), vec2(0.08), 1.0 - vUv);
      suv += uSway * edge.x * edge.y * vec2(
        sin(vUv.y * 17.0 + uTime * 1.3) + 0.5 * sin(vUv.y * 41.0 - uTime * 2.1),
        cos(vUv.x * 15.0 + uTime * 1.1) + 0.5 * cos(vUv.x * 37.0 + uTime * 1.9)
      ) * 0.0011;
    }
    vec4 tex = texture2D(tDiffuse, suv);
    vec3 col = tex.rgb;

    // 1. Soft natural optical lens vignette (cos^4-inspired smooth edge falloff)
    if (uVignetteStrength > 0.0001) {
      vec2 centered = (vUv - 0.5) * vec2(1.12, 1.0);
      float r2 = dot(centered, centered);
      float vig = clamp(1.0 - r2 * uVignetteStrength * 1.45, 0.72, 1.0);
      col *= vig;
    }

    // 2. Subtle luminance-masked film grain (deterministic at fixed uTime -> EXACT MATCH in qa:shots!)
    if (uGrainStrength > 0.0001) {
      vec2 px = floor(vUv * uResolution);
      float framePhase = floor(uTime * 24.0) * 0.137;
      float n1 = hash12(px + vec2(framePhase * 19.3, framePhase * 7.1));
      float n2 = hash12(px + vec2(37.1 - framePhase * 11.7, 53.9 + framePhase * 5.3));
      // Triangular distribution (-0.5..+0.5) looks finer & more film-like than uniform white noise
      float grain = (n1 + n2 - 1.0);
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      // Strongest in midtones, gently rolled off in deep shadows & peak highlights
      float midMask = 4.0 * luma * (1.0 - luma);
      col += vec3(grain * uGrainStrength * (0.35 + 0.65 * midMask));
    }

    gl_FragColor = vec4(clamp(col, 0.0, 1.0), tex.a);
  }
`;

export class LightDofPass extends Pass {
  private readonly camera: THREE.PerspectiveCamera;
  private readonly mat: THREE.ShaderMaterial;
  private readonly fsQuad: FullScreenQuad;

  constructor(camera: THREE.PerspectiveCamera, depthTexture: THREE.DepthTexture, width: number, height: number) {
    super();
    this.camera = camera;
    this.needsSwap = true;

    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        tDepth: { value: depthTexture },
        uTexelSize: { value: new THREE.Vector2(1 / Math.max(1, width), 1 / Math.max(1, height)) },
        uNear: { value: camera.near },
        uFar: { value: camera.far },
        uFocusDist: { value: 110.0 },
        uNearRange: { value: 11.0 },
        uMaxNearBlurPx: { value: 2.2 },
        uMaxFarBlurPx: { value: 0.55 },
        uUnderwater: { value: 0.0 },
      },
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: LIGHT_DOF_FRAG,
      depthTest: false,
      depthWrite: false,
    });
    this.fsQuad = new FullScreenQuad(this.mat);
  }

  public setDepthTexture(depthTexture: THREE.DepthTexture): void {
    this.mat.uniforms.tDepth.value = depthTexture;
  }

  public setFocusDistance(dist: number): void {
    this.mat.uniforms.uFocusDist.value = THREE.MathUtils.clamp(dist, 22, 180);
  }

  public setUnderwater(underwater: boolean): void {
    this.mat.uniforms.uUnderwater.value = underwater ? 1.0 : 0.0;
  }

  public override setSize(width: number, height: number): void {
    (this.mat.uniforms.uTexelSize.value as THREE.Vector2).set(1 / Math.max(1, width), 1 / Math.max(1, height));
  }

  public override render(
    renderer: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget,
  ): void {
    this.mat.uniforms.tDiffuse.value = readBuffer.texture;
    this.mat.uniforms.uNear.value = this.camera.near;
    this.mat.uniforms.uFar.value = this.camera.far;
    if (this.renderToScreen) {
      renderer.setRenderTarget(null);
    } else {
      renderer.setRenderTarget(writeBuffer);
    }
    this.fsQuad.render(renderer);
  }

  public override dispose(): void {
    this.mat.dispose();
    this.fsQuad.dispose();
  }
}

export class FilmOpticsPass extends Pass {
  private readonly mat: THREE.ShaderMaterial;
  private readonly fsQuad: FullScreenQuad;

  constructor(width: number, height: number) {
    super();
    this.needsSwap = true;

    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        uResolution: { value: new THREE.Vector2(Math.max(1, width), Math.max(1, height)) },
        uTime: { value: 0 },
        uGrainStrength: { value: 0.012 },
        uVignetteStrength: { value: 0.15 },
        uSway: { value: 0 },
      },
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: FILM_OPTICS_FRAG,
      depthTest: false,
      depthWrite: false,
    });
    this.fsQuad = new FullScreenQuad(this.mat);
  }

  public setTime(elapsed: number): void {
    this.mat.uniforms.uTime.value = elapsed;
  }

  public setSway(k: number): void {
    this.mat.uniforms.uSway.value = k;
  }

  public setStrengths(grain: number, vignette: number): void {
    this.mat.uniforms.uGrainStrength.value = grain;
    this.mat.uniforms.uVignetteStrength.value = vignette;
  }

  public override setSize(width: number, height: number): void {
    (this.mat.uniforms.uResolution.value as THREE.Vector2).set(Math.max(1, width), Math.max(1, height));
  }

  public override render(
    renderer: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget,
  ): void {
    this.mat.uniforms.tDiffuse.value = readBuffer.texture;
    if (this.renderToScreen) {
      renderer.setRenderTarget(null);
    } else {
      renderer.setRenderTarget(writeBuffer);
    }
    this.fsQuad.render(renderer);
  }

  public override dispose(): void {
    this.mat.dispose();
    this.fsQuad.dispose();
  }
}
