/**
 * Phase 2A/2B Final-Image Render Pipeline (Feedback-Free Shared Depth Architecture).
 *
 * Renders the main scene ONCE into `sceneRt` (HDR HalfFloat color + WebGL2 DepthTexture),
 * then runs the composable post-processing stack on separate ping-pong targets (never
 * binding `sceneRt` as a write target while reading `sceneRt.depthTexture`, eliminating
 * WebGL2 FBO feedback loops in every toggle combination):
 *   1. `SceneRenderPass`  — renders scene into `sceneRt` (HDR color + shared `depthTexture`)
 *   2. `GtaoContactPass`  — half-res depth-only contact AO + bilateral blur (Med/High)
 *   3. `LightDofPass`     — subtle foreground optical DOF keeping far mountains sharp (High non-play)
 *   4. `UnrealBloomPass`  — physical HDR threshold (>= 1.04) warm glow around windows, lamps & sun
 *   5. `OutputPass`       — single `NeutralToneMapping` (default) or `AgXToneMapping` + linear->sRGB
 *   6. `SMAAPass`         — crisp post-AA without TAA motion smear
 *   7. `FilmOpticsPass`   — subtle deterministic luminance-masked film grain + soft lens vignette
 *
 * On Low (`useComposer = false`): direct `renderer.render` fast path for iGPUs.
 * Every effect is independently toggleable per tier or via `setEffectOverrides(...)`.
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { CopyShader } from 'three/examples/jsm/shaders/CopyShader.js';
import { QualityManager, type QualityProfile, type QualityTier } from '../core/QualityManager';
import { GtaoContactPass } from './GtaoContactPass';
import { FilmOpticsPass, LightDofPass } from './CameraOpticsPass';
import type { WaterSceneGrab } from './WaterSceneGrab';
import type { ManaCloudShell } from '../world/ManaCloudShell';

export type ToneMappingMode = 'agx' | 'neutral';

export interface EffectOverrides {
  gtao?: boolean;
  dof?: boolean;
  bloom?: boolean;
  smaa?: boolean;
  grainVignette?: boolean;
}

/**
 * Renders the main scene into a dedicated `sceneRt` (HDR color + DepthTexture) and blits
 * its color into `EffectComposer`'s `writeBuffer`, so downstream depth-reading passes
 * (`GtaoContactPass`, `LightDofPass`) can sample `sceneRt.depthTexture` with ZERO feedback loops.
 */
class SceneDepthRenderPass extends Pass {
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly sceneRt: THREE.WebGLRenderTarget;
  private readonly sanitizeMat: THREE.ShaderMaterial;
  private readonly plainMat: THREE.ShaderMaterial;
  private readonly fsQuad: FullScreenQuad;
  public sanitizerEnabled = true;
  public manaCloud: ManaCloudShell | null = null;
  private lastCloudTex: THREE.Texture | null = null;

  constructor(scene: THREE.Scene, camera: THREE.PerspectiveCamera, sceneRt: THREE.WebGLRenderTarget, private readonly waterGrab: WaterSceneGrab) {
    super();
    this.scene = scene;
    this.camera = camera;
    this.sceneRt = sceneRt;
    this.needsSwap = true;
    const cloudUpsampleGlsl = /* glsl */ `
      float linearizeZ(float d, float n, float f) {
        if (d >= 0.99999) return f;
        float z = d * 2.0 - 1.0;
        return (2.0 * n * f) / max(1e-4, f + n - z * (f - n));
      }

      // 5-tap joint depth- & transmittance-aware bilateral upsample from half-res cloudRt:
      //  - Eliminates blue-noise grain and half-res woven-grid artifacts smoothly;
      //  - Rejects foreground/background depth discontinuities (zero cloud halo bleed over spires!);
      //  - Preserves crisp wispy cloud edges via transmittance similarity weight; zero temporal ghosting.
      vec4 sampleCloudBilateral(vec2 uv) {
        vec4 c0 = texture2D(tCloud, uv);
        // Fast skip for completely empty sky pixels outside every cloud bounding box
        if (c0.a > 0.999 && dot(c0.rgb, c0.rgb) < 1e-7) {
          vec4 ca = texture2D(tCloud, uv + vec2(uCloudTexelSize.x, 0.0));
          vec4 cb = texture2D(tCloud, uv - vec2(uCloudTexelSize.x, 0.0));
          if (ca.a > 0.999 && cb.a > 0.999) return c0;
        }
        float z0 = linearizeZ(texture2D(tDepth, uv).r, uCameraNear, uCameraFar);
        float zScale = max(14.0, z0 * 0.075);

        vec4 acc = c0 * 1.4;
        float wSum = 1.4;
        vec2 o0 = vec2( uCloudTexelSize.x * 0.72,  uCloudTexelSize.y * 0.36);
        vec2 o1 = vec2(-uCloudTexelSize.x * 0.36,  uCloudTexelSize.y * 0.72);
        vec2 o2 = vec2(-uCloudTexelSize.x * 0.72, -uCloudTexelSize.y * 0.36);
        vec2 o3 = vec2( uCloudTexelSize.x * 0.36, -uCloudTexelSize.y * 0.72);

        vec2 offs[4];
        offs[0] = o0; offs[1] = o1; offs[2] = o2; offs[3] = o3;
        for (int i = 0; i < 4; i++) {
          vec2 suv = clamp(uv + offs[i], vec2(0.001), vec2(0.999));
          vec4 cs = texture2D(tCloud, suv);
          float zs = linearizeZ(texture2D(tDepth, suv).r, uCameraNear, uCameraFar);
          float wd = exp(-abs(z0 - zs) / zScale);
          float wa = exp(-abs(c0.a - cs.a) * 5.5);
          float w = wd * wa;
          acc += cs * w;
          wSum += w;
        }
        return acc / wSum;
      }
    `;

    const makeBaseUniforms = () => ({
      ...THREE.UniformsUtils.clone(CopyShader.uniforms),
      tCloud: { value: null as THREE.Texture | null },
      tDepth: { value: sceneRt.depthTexture as THREE.DepthTexture | null },
      uCloudTexelSize: { value: new THREE.Vector2(1 / 960, 1 / 540) },
      uCameraNear: { value: camera.near },
      uCameraFar: { value: camera.far },
      uHasCloud: { value: 0.0 },
    });

    this.sanitizeMat = new THREE.ShaderMaterial({
      uniforms: makeBaseUniforms(),
      vertexShader: CopyShader.vertexShader,
      fragmentShader: /* glsl */ `
        uniform float opacity;
        uniform sampler2D tDiffuse;
        uniform sampler2D tCloud;
        uniform sampler2D tDepth;
        uniform vec2 uCloudTexelSize;
        uniform float uCameraNear;
        uniform float uCameraFar;
        uniform float uHasCloud;
        varying vec2 vUv;
        ${cloudUpsampleGlsl}
        void main() {
          vec4 c = texture2D(tDiffuse, vUv);
          if (uHasCloud > 0.5) {
            vec4 cl = sampleCloudBilateral(vUv);
            c.rgb = c.rgb * cl.a + cl.rgb;
          }
          // Sanitize any NaN/Inf pixel from any scene shader before GTAO/DOF/UnrealBloomPass!
          bvec3 bad = bvec3(isnan(c.r) || isinf(c.r), isnan(c.g) || isinf(c.g), isnan(c.b) || isinf(c.b));
          c.rgb = mix(clamp(c.rgb, vec3(0.0), vec3(64.0)), vec3(0.0), vec3(bad));
          gl_FragColor = vec4(c.rgb, clamp(c.a, 0.0, 1.0) * opacity);
        }
      `,
      depthTest: false,
      depthWrite: false,
    });
    this.plainMat = new THREE.ShaderMaterial({
      uniforms: makeBaseUniforms(),
      vertexShader: CopyShader.vertexShader,
      fragmentShader: /* glsl */ `
        uniform float opacity;
        uniform sampler2D tDiffuse;
        uniform sampler2D tCloud;
        uniform sampler2D tDepth;
        uniform vec2 uCloudTexelSize;
        uniform float uCameraNear;
        uniform float uCameraFar;
        uniform float uHasCloud;
        varying vec2 vUv;
        ${cloudUpsampleGlsl}
        void main() {
          vec4 c = texture2D(tDiffuse, vUv);
          if (uHasCloud > 0.5) {
            vec4 cl = sampleCloudBilateral(vUv);
            c.rgb = c.rgb * cl.a + cl.rgb;
          }
          gl_FragColor = vec4(c.rgb, c.a * opacity);
        }
      `,
      depthTest: false,
      depthWrite: false,
    });
    this.fsQuad = new FullScreenQuad(this.sanitizeMat);
  }

  /** Renders ONLY the main 3D scene into `sceneRt` (color + shared DepthTexture). */
  public renderMainScene(renderer: THREE.WebGLRenderer, idleBuffer: THREE.WebGLRenderTarget): void {
    this.waterGrab.beginFrame(this.sceneRt, idleBuffer, this.camera);
    renderer.setRenderTarget(this.sceneRt);
    renderer.clear();
    renderer.render(this.scene, this.camera);
    this.waterGrab.finish();
  }

  /** Renders ONLY the half-res volumetric cloud pass into `cloudRt` (separately GPU-timable!). */
  public renderCloudsOnly(renderer: THREE.WebGLRenderer): void {
    if (this.manaCloud?.active && this.sceneRt.depthTexture) {
      this.lastCloudTex = this.manaCloud.renderToTarget(
        renderer,
        this.camera,
        this.sceneRt.depthTexture,
        this.sceneRt.width,
        this.sceneRt.height,
      );
    } else {
      this.lastCloudTex = null;
    }
  }

  /** `idleBuffer` receives the scene copy read by the water shader; it is overwritten by `renderCopyOnly` afterwards. */
  public renderSceneOnly(renderer: THREE.WebGLRenderer, idleBuffer: THREE.WebGLRenderTarget): void {
    this.renderMainScene(renderer, idleBuffer);
    this.renderCloudsOnly(renderer);
  }

  public renderCopyOnly(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget): void {
    const mat = this.sanitizerEnabled ? this.sanitizeMat : this.plainMat;
    this.fsQuad.material = mat;
    mat.uniforms.tDiffuse.value = this.sceneRt.texture;
    mat.uniforms.tCloud.value = this.lastCloudTex;
    mat.uniforms.tDepth.value = this.sceneRt.depthTexture;
    mat.uniforms.uCameraNear.value = this.camera.near;
    mat.uniforms.uCameraFar.value = this.camera.far;
    if (this.lastCloudTex && this.manaCloud) {
      const sz = this.manaCloud.renderTargetSize;
      mat.uniforms.uCloudTexelSize.value.set(1 / sz.width, 1 / sz.height);
      mat.uniforms.uHasCloud.value = 1.0;
    } else {
      mat.uniforms.uHasCloud.value = 0.0;
    }
    if (this.renderToScreen) {
      renderer.setRenderTarget(null);
    } else {
      renderer.setRenderTarget(writeBuffer);
    }
    this.fsQuad.render(renderer);
  }

  public override render(
    renderer: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget,
  ): void {
    this.renderSceneOnly(renderer, writeBuffer);
    this.renderCopyOnly(renderer, writeBuffer);
  }

  public override dispose(): void {
    this.sanitizeMat.dispose();
    this.plainMat.dispose();
    this.fsQuad.dispose();
  }
}

export class RenderPipeline {
  public readonly renderer: THREE.WebGLRenderer;
  public lastSceneCalls = 0;
  public lastSceneTris = 0;

  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly qualityManager: QualityManager;

  private composer: EffectComposer | null = null;
  private sceneRt: THREE.WebGLRenderTarget | null = null;
  private depthTexture: THREE.DepthTexture | null = null;
  private composerRt: THREE.WebGLRenderTarget | null = null;
  private scenePass: SceneDepthRenderPass | null = null;
  private gtaoPass: GtaoContactPass | null = null;
  private dofPass: LightDofPass | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private outputPass: OutputPass | null = null;
  private smaaPass: SMAAPass | null = null;
  private filmPass: FilmOpticsPass | null = null;

  private width: number;
  private height: number;
  private toneMappingMode: ToneMappingMode = 'neutral';
  private exposure = 1.0;
  private isPlayMode = false;
  private overrides: EffectOverrides = {};
  private manaCloud: ManaCloudShell | null = null;

  /** Runs at the start of every `render()`, e.g. to settle the light count before shader programs are picked. */
  public beforeRender: (() => void) | null = null;

  /** Where the main scene is drawn (null = the canvas), so shader programs can be compiled for it ahead of time. */
  public get sceneTarget(): THREE.WebGLRenderTarget | null {
    return this.sceneRt;
  }

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    qualityManager: QualityManager,
    private readonly waterGrab: WaterSceneGrab,
  ) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.qualityManager = qualityManager;
    this.width = window.innerWidth;
    this.height = window.innerHeight;

    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.applyToneMappingState();

    this.applyProfile(this.qualityManager.profile);
    this.qualityManager.onChange((profile) => this.applyProfile(profile));
  }

  public get quality(): QualityTier {
    return this.qualityManager.tier;
  }

  public setQuality(tier: QualityTier): void {
    this.qualityManager.setTier(tier);
  }

  public getToneMapping(): ToneMappingMode {
    return this.toneMappingMode;
  }

  public setToneMapping(mode: ToneMappingMode): void {
    if (this.toneMappingMode === mode) return;
    this.toneMappingMode = mode;
    this.applyToneMappingState();
  }

  public getExposure(): number {
    return this.exposure;
  }

  public setExposure(exposure: number): void {
    this.exposure = exposure;
    this.renderer.toneMappingExposure = exposure;
  }

  /** Disables DOF during active gameplay (`play` mode) so aiming & combat readability stay 100% crisp. */
  public setPlayMode(isPlay: boolean): void {
    if (this.isPlayMode === isPlay) return;
    this.isPlayMode = isPlay;
    this.syncPassEnabledFlags();
  }

  public setManaCloud(cloud: ManaCloudShell | null): void {
    this.manaCloud = cloud;
    if (this.scenePass) this.scenePass.manaCloud = cloud;
    cloud?.setQualityTier(this.qualityManager.tier);
  }

  public setEffectOverrides(next: EffectOverrides): void {
    this.overrides = { ...this.overrides, ...next };
    this.syncPassEnabledFlags();
  }

  public getActiveEffects(): {
    composer: boolean;
    gtao: boolean;
    dof: boolean;
    bloom: boolean;
    smaa: boolean;
    grainVignette: boolean;
  } {
    return {
      composer: Boolean(this.composer),
      gtao: Boolean(this.gtaoPass?.enabled),
      dof: Boolean(this.dofPass?.enabled),
      bloom: Boolean(this.bloomPass?.enabled),
      smaa: Boolean(this.smaaPass?.enabled),
      grainVignette: Boolean(this.filmPass?.enabled),
    };
  }

  public updateOptics(elapsed: number, focusDist: number, underwater: boolean, aoTint?: THREE.Color): void {
    if (this.gtaoPass) {
      this.gtaoPass.setUnderwater(underwater);
      if (aoTint) this.gtaoPass.setAoTint(aoTint);
    }
    if (this.dofPass) {
      this.dofPass.setFocusDistance(focusDist);
      this.dofPass.setUnderwater(underwater);
    }
    if (this.filmPass) {
      this.filmPass.setTime(elapsed);
    }
  }

  private applyToneMappingState(): void {
    this.renderer.toneMapping =
      this.toneMappingMode === 'neutral' ? THREE.NeutralToneMapping : THREE.AgXToneMapping;
    this.renderer.toneMappingExposure = this.exposure;
  }

  private syncPassEnabledFlags(): void {
    const p = this.qualityManager.profile;
    if (this.gtaoPass) {
      this.gtaoPass.enabled = this.overrides.gtao ?? p.gtaoEnabled;
    }
    if (this.dofPass) {
      const wantDof = this.overrides.dof ?? p.dofEnabled;
      this.dofPass.enabled = wantDof && !this.isPlayMode;
    }
    if (this.bloomPass) {
      this.bloomPass.enabled = this.overrides.bloom ?? p.bloomEnabled;
    }
    if (this.smaaPass) {
      this.smaaPass.enabled = this.overrides.smaa ?? p.smaaEnabled;
    }
    if (this.filmPass) {
      this.filmPass.enabled = this.overrides.grainVignette ?? p.grainVignetteEnabled;
    }
  }

  private disposeComposer(): void {
    if (this.scenePass) {
      this.scenePass.dispose();
      this.scenePass = null;
    }
    if (this.gtaoPass) {
      this.gtaoPass.dispose();
      this.gtaoPass = null;
    }
    if (this.dofPass) {
      this.dofPass.dispose();
      this.dofPass = null;
    }
    if (this.bloomPass) {
      this.bloomPass.dispose();
      this.bloomPass = null;
    }
    if (this.outputPass) {
      this.outputPass.dispose();
      this.outputPass = null;
    }
    if (this.smaaPass) {
      this.smaaPass.dispose();
      this.smaaPass = null;
    }
    if (this.filmPass) {
      this.filmPass.dispose();
      this.filmPass = null;
    }
    if (this.composer) {
      this.composer.dispose();
      this.composer = null;
    }
    if (this.composerRt) {
      this.composerRt.dispose();
      this.composerRt = null;
    }
    if (this.sceneRt) {
      this.sceneRt.dispose();
      this.sceneRt = null;
    }
    if (this.depthTexture) {
      this.depthTexture.dispose();
      this.depthTexture = null;
    }
  }

  private effectivePixelRatio(profile: QualityProfile): number {
    const baseDpr = Math.min(window.devicePixelRatio || 1, profile.dprCap);
    return Math.max(0.5, baseDpr * profile.renderScale);
  }

  private buildComposer(profile: QualityProfile): void {
    this.disposeComposer();
    if (!profile.useComposer) return;

    const dpr = this.effectivePixelRatio(profile);
    const rtW = Math.max(1, Math.round(this.width * dpr));
    const rtH = Math.max(1, Math.round(this.height * dpr));

    // Dedicated scene target with shared WebGL2 DepthTexture (never written to by downstream passes)
    this.depthTexture = new THREE.DepthTexture(rtW, rtH, THREE.UnsignedIntType);
    this.depthTexture.minFilter = THREE.NearestFilter;
    this.depthTexture.magFilter = THREE.NearestFilter;
    this.depthTexture.name = 'RenderPipeline.Depth';

    this.sceneRt = new THREE.WebGLRenderTarget(rtW, rtH, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      depthTexture: this.depthTexture,
    });
    this.sceneRt.texture.name = 'RenderPipeline.SceneHDR';

    // Color-only HDR ping-pong buffers for EffectComposer (zero depth buffer needed -> saves VRAM + zero feedback loops!)
    this.composerRt = new THREE.WebGLRenderTarget(rtW, rtH, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
    });
    this.composerRt.texture.name = 'RenderPipeline.ComposerHDR';

    this.composer = new EffectComposer(this.renderer, this.composerRt);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(this.width, this.height);

    // 1. Main HDR scene + depth into sceneRt -> blit color into composer
    this.scenePass = new SceneDepthRenderPass(this.scene, this.camera, this.sceneRt, this.waterGrab);
    this.scenePass.manaCloud = this.manaCloud;
    this.manaCloud?.setQualityTier(profile.tier);
    this.composer.addPass(this.scenePass);

    // 2. Half-res GTAO contact shadows (reads sceneRt.depthTexture)
    this.gtaoPass = new GtaoContactPass(this.camera, this.depthTexture, rtW, rtH, {
      dirs: Math.max(1, profile.gtaoDirs),
      steps: Math.max(1, profile.gtaoSteps),
      maxDist: Math.max(80, profile.gtaoMaxDist),
    });
    this.composer.addPass(this.gtaoPass);

    // 3. Light optical DOF in HDR (reads sceneRt.depthTexture; High non-play shots only)
    this.dofPass = new LightDofPass(this.camera, this.depthTexture, rtW, rtH);
    this.composer.addPass(this.dofPass);

    // 4. Physical-threshold HDR Bloom (half-res mip base on Medium saves ~0.8 ms with identical soft glow!)
    const bloomScale = profile.tier === 'medium' ? 0.5 : 1.0;
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.max(1, Math.round(this.width * bloomScale)), Math.max(1, Math.round(this.height * bloomScale))),
      profile.bloomStrength,
      profile.bloomRadius,
      profile.bloomThreshold,
    );
    this.composer.addPass(this.bloomPass);

    // 5. Single Neutral / AgX tone-mapping + linear->sRGB pass
    this.outputPass = new OutputPass();
    this.composer.addPass(this.outputPass);

    // 6. Crisp SMAA edge antialiasing
    this.smaaPass = new SMAAPass(rtW, rtH);
    this.composer.addPass(this.smaaPass);

    // 7. Subtle photographic film grain + soft lens vignette
    this.filmPass = new FilmOpticsPass(rtW, rtH);
    this.composer.addPass(this.filmPass);

    this.syncPassEnabledFlags();
  }

  private applyProfile(profile: QualityProfile): void {
    const dpr = this.effectivePixelRatio(profile);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(this.width, this.height, false);
    this.renderer.domElement.style.width = `${this.width}px`;
    this.renderer.domElement.style.height = `${this.height}px`;
    this.buildComposer(profile);
  }

  public resize(width: number, height: number): void {
    this.width = width;
    this.height = height;
    const profile = this.qualityManager.profile;
    const dpr = this.effectivePixelRatio(profile);
    const rtW = Math.max(1, Math.round(width * dpr));
    const rtH = Math.max(1, Math.round(height * dpr));
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height, false);
    this.renderer.domElement.style.width = `${width}px`;
    this.renderer.domElement.style.height = `${height}px`;
    if (this.sceneRt) {
      this.sceneRt.setSize(rtW, rtH);
    }
    if (this.composer) {
      this.composer.setPixelRatio(dpr);
      this.composer.setSize(width, height);
    }
    if (this.gtaoPass) this.gtaoPass.setSize(rtW, rtH);
    if (this.dofPass) this.dofPass.setSize(rtW, rtH);
    const bloomScale = profile.tier === 'medium' ? 0.5 : 1.0;
    if (this.bloomPass) this.bloomPass.resolution.set(Math.max(1, Math.round(width * bloomScale)), Math.max(1, Math.round(height * bloomScale)));
    if (this.smaaPass) this.smaaPass.setSize(rtW, rtH);
    if (this.filmPass) this.filmPass.setSize(rtW, rtH);
  }

  public setSanitizerEnabled(enabled: boolean): void {
    if (this.scenePass) this.scenePass.sanitizerEnabled = enabled;
  }

  /**
   * Measures individual GPU pass durations (ms) using `EXT_disjoint_timer_query_webgl2`, returning
   * median, IQR, min, max & valid sample count per pass (strictly rejecting disjoint frames!).
   */
  public async profilePassesDetailed(frames = 12): Promise<Record<string, { median: number; iqr: number; min: number; max: number; n: number }>> {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2') as {
      TIME_ELAPSED_EXT: number;
      GPU_DISJOINT_EXT: number;
    } | null;
    if (!ext || !this.composer || !this.scenePass) {
      return {};
    }

    const keys = ['sceneRender', 'cloudPass', 'cloudComposite', 'gtao', 'dof', 'bloom', 'output', 'smaa', 'film', 'totalPassesMs'];
    const samples: Record<string, number[]> = {};
    for (const k of keys) samples[k] = [];

    const composer = this.composer;
    const passes: Array<{ key: string; pass: Pass | null }> = [
      { key: 'gtao', pass: this.gtaoPass },
      { key: 'dof', pass: this.dofPass },
      { key: 'bloom', pass: this.bloomPass },
      { key: 'output', pass: this.outputPass },
      { key: 'smaa', pass: this.smaaPass },
      { key: 'film', pass: this.filmPass },
    ];

    const recordPass = (
      pending: Array<{ key: string; q: WebGLQuery }>,
      key: string,
      fn: () => void,
    ): void => {
      const q = gl.createQuery();
      if (!q) {
        fn();
        return;
      }
      gl.beginQuery(ext.TIME_ELAPSED_EXT, q);
      fn();
      gl.endQuery(ext.TIME_ELAPSED_EXT);
      pending.push({ key, q });
    };

    for (let f = 0; f < frames; f++) {
      await new Promise<void>((r) => requestAnimationFrame(() => r()));
      gl.getParameter(ext.GPU_DISJOINT_EXT);
      let lastEnabled: Pass | null = this.scenePass;
      for (const p of passes) {
        if (p.pass && p.pass.enabled) lastEnabled = p.pass;
      }

      const pending: Array<{ key: string; q: WebGLQuery }> = [];
      this.scenePass.renderToScreen = lastEnabled === this.scenePass;
      recordPass(pending, 'sceneRender', () => this.scenePass!.renderMainScene(this.renderer, composer.writeBuffer));
      recordPass(pending, 'cloudPass', () => this.scenePass!.renderCloudsOnly(this.renderer));
      recordPass(pending, 'cloudComposite', () => this.scenePass!.renderCopyOnly(this.renderer, composer.writeBuffer));
      if (this.scenePass.needsSwap) composer.swapBuffers();

      for (const item of passes) {
        const pass = item.pass;
        if (!pass || !pass.enabled) continue;
        pass.renderToScreen = pass === lastEnabled;
        recordPass(pending, item.key, () => {
          pass.render(this.renderer, composer.writeBuffer, composer.readBuffer, 0.016, false);
        });
        if (pass.needsSwap) composer.swapBuffers();
      }
      gl.flush();

      for (let wait = 0; wait < 45; wait++) {
        await new Promise<void>((r) => requestAnimationFrame(() => r()));
        if (pending.every((p) => gl.getQueryParameter(p.q, gl.QUERY_RESULT_AVAILABLE))) break;
      }
      const disjoint = Boolean(gl.getParameter(ext.GPU_DISJOINT_EXT));
      let frameTotal = 0;
      let frameOk = !disjoint;
      const frameVals: Record<string, number> = {};
      for (const p of pending) {
        const avail = Boolean(gl.getQueryParameter(p.q, gl.QUERY_RESULT_AVAILABLE));
        if (avail && !disjoint) {
          const ms = (gl.getQueryParameter(p.q, gl.QUERY_RESULT) as number) / 1e6;
          if (ms >= 0 && ms < 200) {
            frameVals[p.key] = ms;
            frameTotal += ms;
          } else {
            frameOk = false;
          }
        } else {
          frameOk = false;
        }
        gl.deleteQuery(p.q);
      }
      if (frameOk) {
        for (const [k, v] of Object.entries(frameVals)) samples[k].push(v);
        samples.totalPassesMs.push(frameTotal);
      }
    }

    const out: Record<string, { median: number; iqr: number; min: number; max: number; n: number }> = {};
    for (const k of keys) {
      const arr = samples[k].slice().sort((a, b) => a - b);
      const n = arr.length;
      if (n === 0) {
        out[k] = { median: 0, iqr: 0, min: 0, max: 0, n: 0 };
        continue;
      }
      const med = n % 2 === 1 ? arr[(n - 1) >> 1] : 0.5 * (arr[(n >> 1) - 1] + arr[n >> 1]);
      const q1 = arr[Math.floor(n * 0.25)];
      const q3 = arr[Math.min(n - 1, Math.floor(n * 0.75))];
      out[k] = {
        median: Number(med.toFixed(3)),
        iqr: Number((q3 - q1).toFixed(3)),
        min: Number(arr[0].toFixed(3)),
        max: Number(arr[n - 1].toFixed(3)),
        n,
      };
    }
    return out;
  }

  public async profilePasses(frames = 8): Promise<Record<string, number>> {
    const det = await this.profilePassesDetailed(frames);
    if (Object.keys(det).length === 0) return { error: -1 };
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(det)) {
      out[k] = v.median;
    }
    return out;
  }

  public render(): void {
    this.beforeRender?.();
    const prevAutoReset = this.renderer.info.autoReset;
    if (prevAutoReset) {
      this.renderer.info.autoReset = false;
      this.renderer.info.reset();
    }
    try {
      if (this.composer) {
        this.composer.render();
      } else {
        this.renderer.render(this.scene, this.camera);
      }
      if (prevAutoReset) {
        this.lastSceneCalls = this.renderer.info.render.calls;
        this.lastSceneTris = this.renderer.info.render.triangles;
      }
    } finally {
      if (prevAutoReset) {
        this.renderer.info.autoReset = true;
      }
    }
  }

  public dispose(): void {
    this.disposeComposer();
  }
}
