/**
 * Phase 2B Half-Resolution Screen-Space GTAO Contact Shadow Pass.
 *
 * Key properties:
 * - Zero extra scene geometry passes / 0 extra draw calls: reads the WebGL2 `depthTexture`
 *   already produced by `RenderPass` on the main HDR render target.
 * - Edge-preserving 5-tap minimum-depth-difference view-space normal reconstruction
 *   prevents thick black halos around building & rock silhouettes.
 * - Strict sky / far-distance / underwater masking eliminates horizon barcodes completely.
 * - Half-resolution horizon-based GTAO + 9-tap depth-aware bilateral cross-blur + HDR
 *   composite that preserves bright HDR emissives (windows/lamps) untouched.
 */
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { CLOUD_BILATERAL_UPSAMPLE_GLSL } from '../world/ManaCloudShell';

const FULLSCREEN_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const GTAO_FRAG = /* glsl */ `
  precision highp float;

  uniform sampler2D tDepth;
  uniform mat4 uInvProj;
  uniform vec2 uTexelSize;
  uniform vec2 uHalfRes;
  uniform float uRadius;
  uniform float uMaxDist;
  uniform float uIntensity;
  uniform float uUnderwater;
  uniform int uDirs;
  uniform int uSteps;

  varying vec2 vUv;

  vec3 viewPosFromDepth(vec2 uv, float depth) {
    vec4 ndc = vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
    vec4 vp = uInvProj * ndc;
    return vp.xyz / max(1e-6, vp.w);
  }

  // Edge-preserving view-space normal using minimum-depth-difference neighbor pair
  vec3 reconstructNormal(vec2 uv, vec3 P) {
    float dL = texture2D(tDepth, uv - vec2(uTexelSize.x, 0.0)).r;
    float dR = texture2D(tDepth, uv + vec2(uTexelSize.x, 0.0)).r;
    float dD = texture2D(tDepth, uv - vec2(0.0, uTexelSize.y)).r;
    float dU = texture2D(tDepth, uv + vec2(0.0, uTexelSize.y)).r;

    vec3 pL = viewPosFromDepth(uv - vec2(uTexelSize.x, 0.0), dL);
    vec3 pR = viewPosFromDepth(uv + vec2(uTexelSize.x, 0.0), dR);
    vec3 pD = viewPosFromDepth(uv - vec2(0.0, uTexelSize.y), dD);
    vec3 pU = viewPosFromDepth(uv + vec2(0.0, uTexelSize.y), dU);

    vec3 dX = abs(pR.z - P.z) < abs(P.z - pL.z) ? (pR - P) : (P - pL);
    vec3 dY = abs(pU.z - P.z) < abs(P.z - pD.z) ? (pU - P) : (P - pD);
    return normalize(cross(dX, dY));
  }

  // Deterministic interleaved gradient noise (zero frame-to-frame flicker in qa:shots!)
  float ign(vec2 px) {
    return fract(52.9829189 * fract(dot(px, vec2(0.06711056, 0.00583715))));
  }

  void main() {
    if (uUnderwater > 0.5) {
      gl_FragColor = vec4(1.0, 1.0, 1.0, 1.0);
      return;
    }

    // A half-resolution pixel centre falls exactly on the border between two full-resolution depth texels, where NEAREST
    // sampling rounds either way: on some rows centre and neighbour hit the same texel, the normal collapses and a dark
    // horizontal line appears. Sample from a texel centre instead.
    vec2 uv0 = vUv + 0.5 * uTexelSize;
    float depth = texture2D(tDepth, uv0).r;
    // Strict sky mask
    if (depth >= 0.99985) {
      gl_FragColor = vec4(1.0, 1.0, 1.0, 1.0);
      return;
    }

    vec3 P = viewPosFromDepth(uv0, depth);
    float linearZ = -P.z;
    if (linearZ <= 0.1 || linearZ >= uMaxDist) {
      gl_FragColor = vec4(1.0, 1.0, 1.0, 1.0);
      return;
    }

    vec3 N = reconstructNormal(uv0, P);
    vec3 V = normalize(-P);

    // Distance-adaptive world radius: tight ~1.35 m for foreground rocks/bushes (5-25 m),
    // expanding smoothly to ~3.8 m for village & Hub building bases (120-380 m)
    float worldRadius = mix(1.35, 3.8, smoothstep(14.0, 140.0, linearZ));
    float focalX = 1.0 / max(1e-5, abs(uInvProj[0][0]));
    float screenRadiusPx = clamp((worldRadius * focalX * 0.5 * uHalfRes.x) / max(1.0, linearZ), 3.0, 26.0);
    vec2 screenRadiusUv = vec2(screenRadiusPx) / uHalfRes;

    vec2 pxCoord = vUv * uHalfRes;
    float noiseAngle = ign(pxCoord) * 3.14159265;
    float noiseStep = fract(ign(pxCoord + vec2(17.3, 31.7)));

    float occSum = 0.0;
    float dirCount = float(uDirs);
    float invSteps = 1.0 / float(uSteps);
    float invRadius = 1.0 / max(0.05, worldRadius);

    for (int d = 0; d < 3; d++) {
      if (d >= uDirs) break;
      float ang = noiseAngle + (float(d) / dirCount) * 3.14159265;
      vec2 dir = vec2(cos(ang), sin(ang));

      float maxSinPos = 0.0;
      float maxSinNeg = 0.0;

      for (int s = 1; s <= 4; s++) {
        if (s > uSteps) break;
        float frac = (float(s) - 0.30 + noiseStep * 0.30) * invSteps;
        // Mildly concentrated taps around contact creases without wasting tap 1 on self-pixel hits
        float t = pow(max(frac, 1e-4), 1.35);
        vec2 uvOff = dir * screenRadiusUv * t;

        // Positive side
        vec2 uvP = clamp(uv0 + uvOff, vec2(0.002), vec2(0.998));
        float depthP = texture2D(tDepth, uvP).r;
        if (depthP < 0.99985) {
          vec3 diffP = viewPosFromDepth(uvP, depthP) - P;
          float lenP = length(diffP);
          if (lenP > 0.02 && lenP < worldRadius * 2.6) {
            float sinH = dot(diffP, N) / lenP;
            // Smooth thickness falloff rejects distant background / foreground silhouette halos
            float falloff = clamp(1.0 - (lenP * invRadius) * 0.42, 0.0, 1.0);
            maxSinPos = max(maxSinPos, max(0.0, sinH - 0.08) * falloff);
          }
        }

        // Negative side
        vec2 uvN = clamp(uv0 - uvOff, vec2(0.002), vec2(0.998));
        float depthN = texture2D(tDepth, uvN).r;
        if (depthN < 0.99985) {
          vec3 diffN = viewPosFromDepth(uvN, depthN) - P;
          float lenN = length(diffN);
          if (lenN > 0.02 && lenN < worldRadius * 2.6) {
            float sinH = dot(diffN, N) / lenN;
            float falloff = clamp(1.0 - (lenN * invRadius) * 0.42, 0.0, 1.0);
            maxSinNeg = max(maxSinNeg, max(0.0, sinH - 0.08) * falloff);
          }
        }
      }

      occSum += 0.5 * (maxSinPos + maxSinNeg);
    }

    float rawOcc = occSum / max(1.0, dirCount);
    // Smooth distance fade well before far mountains so distant ridges never get dark halos
    float distFade = 1.0 - smoothstep(uMaxDist * 0.62, uMaxDist, linearZ);
    float ao = 1.0 - clamp(rawOcc * uIntensity * distFade, 0.0, 0.78);
    gl_FragColor = vec4(ao, linearZ / uMaxDist, 0.0, 1.0);
  }
`;

const BILATERAL_FRAG = /* glsl */ `
  precision highp float;

  uniform sampler2D tAo;
  uniform vec2 uHalfTexel;
  varying vec2 vUv;

  void main() {
    vec2 center = texture2D(tAo, vUv).rg;
    float cAo = center.r;
    float cZ = center.g;
    if (cAo >= 0.999 && cZ >= 0.99) {
      gl_FragColor = vec4(1.0, cZ, 0.0, 1.0);
      return;
    }

    float sum = cAo * 0.28;
    float wSum = 0.28;

    vec2 offs[8];
    offs[0] = vec2(-1.0,  0.0);
    offs[1] = vec2( 1.0,  0.0);
    offs[2] = vec2( 0.0, -1.0);
    offs[3] = vec2( 0.0,  1.0);
    offs[4] = vec2(-1.5, -1.5);
    offs[5] = vec2( 1.5, -1.5);
    offs[6] = vec2(-1.5,  1.5);
    offs[7] = vec2( 1.5,  1.5);

    for (int i = 0; i < 8; i++) {
      vec2 s = texture2D(tAo, clamp(vUv + offs[i] * uHalfTexel, vec2(0.002), vec2(0.998))).rg;
      float dz = abs(s.g - cZ);
      // Edge-preserving bilateral weight prevents contact shadows bleeding across silhouette edges
      float w = exp(-dz * 75.0) * (i < 4 ? 0.14 : 0.07);
      sum += s.r * w;
      wSum += w;
    }

    gl_FragColor = vec4(sum / max(1e-4, wSum), cZ, 0.0, 1.0);
  }
`;

const COMPOSITE_FRAG = /* glsl */ `
  precision highp float;

  uniform sampler2D tDiffuse;
  uniform sampler2D tAo;
  uniform sampler2D tDepth;
  uniform sampler2D tCloud;
  uniform vec2 uCloudTexelSize;
  uniform float uCameraNear;
  uniform float uCameraFar;
  uniform float uMaxDist;
  uniform float uHasCloud;
  uniform vec3 uAoTint;
  varying vec2 vUv;

  ${CLOUD_BILATERAL_UPSAMPLE_GLSL}

  void main() {
    vec4 base = texture2D(tDiffuse, vUv);
    vec2 aoSample = texture2D(tAo, vUv).rg;
    float rawD = texture2D(tDepth, vUv).r;
    float ao = aoSample.r;
    // Strict full-res sky & depth-edge rejection prevents half-res building GTAO from leaking a dark grey halo onto sky or spires!
    if (rawD >= 0.99985) {
      ao = 1.0;
    } else {
      float linZ = cloudLinearizeZ(rawD, uCameraNear, uCameraFar);
      float aoZ = aoSample.g * uMaxDist;
      float zEdge = smoothstep(max(6.0, linZ * 0.08), max(16.0, linZ * 0.22), abs(linZ - aoZ));
      ao = mix(ao, 1.0, zEdge);
    }
    // Preserve bright HDR emissives (lit windows, lamps, sun) untouched by AO
    float luma = dot(base.rgb, vec3(0.2126, 0.7152, 0.0722));
    float emissiveProtect = smoothstep(0.95, 1.8, luma);
    float finalAo = mix(ao, 1.0, emissiveProtect);
    vec3 aoFactor = mix(uAoTint, vec3(1.0), finalAo);
    vec3 col = base.rgb * aoFactor;

    // Composite volumetric cloud / mist AFTER opaque contact AO so background building AO never darkens foreground mist!
    if (uHasCloud > 0.5) {
      vec4 cl = sampleCloudBilateral9(tCloud, tDepth, vUv, uCloudTexelSize, uCameraNear, uCameraFar);
      col = col * cl.a + cl.rgb;
    }
    gl_FragColor = vec4(col, base.a);
  }
`;

export class GtaoContactPass extends Pass {
  private readonly camera: THREE.PerspectiveCamera;
  private readonly gtaoRt: THREE.WebGLRenderTarget;
  private readonly blurRt: THREE.WebGLRenderTarget;
  private readonly gtaoMat: THREE.ShaderMaterial;
  private readonly blurMat: THREE.ShaderMaterial;
  private readonly compMat: THREE.ShaderMaterial;
  private readonly fsQuad: FullScreenQuad;
  private readonly invProj = new THREE.Matrix4();

  constructor(
    camera: THREE.PerspectiveCamera,
    depthTexture: THREE.DepthTexture,
    width: number,
    height: number,
    opts?: { dirs?: number; steps?: number; maxDist?: number },
  ) {
    super();
    this.camera = camera;
    this.needsSwap = true;

    const hw = Math.max(1, Math.floor(width * 0.5));
    const hh = Math.max(1, Math.floor(height * 0.5));

    this.gtaoRt = new THREE.WebGLRenderTarget(hw, hh, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
    });
    this.gtaoRt.texture.name = 'GtaoContactPass.Raw';

    this.blurRt = new THREE.WebGLRenderTarget(hw, hh, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
    });
    this.blurRt.texture.name = 'GtaoContactPass.Blur';

    this.gtaoMat = new THREE.ShaderMaterial({
      uniforms: {
        tDepth: { value: depthTexture },
        uInvProj: { value: this.invProj },
        uTexelSize: { value: new THREE.Vector2(1 / Math.max(1, width), 1 / Math.max(1, height)) },
        uHalfRes: { value: new THREE.Vector2(hw, hh) },
        uRadius: { value: 1.45 },
        uMaxDist: { value: opts?.maxDist ?? 360 },
        uIntensity: { value: 2.35 },
        uUnderwater: { value: 0.0 },
        uDirs: { value: opts?.dirs ?? 3 },
        uSteps: { value: opts?.steps ?? 4 },
      },
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: GTAO_FRAG,
      depthTest: false,
      depthWrite: false,
    });

    this.blurMat = new THREE.ShaderMaterial({
      uniforms: {
        tAo: { value: this.gtaoRt.texture },
        uHalfTexel: { value: new THREE.Vector2(1 / hw, 1 / hh) },
      },
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: BILATERAL_FRAG,
      depthTest: false,
      depthWrite: false,
    });

    this.compMat = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        tAo: { value: this.blurRt.texture },
        tDepth: { value: depthTexture },
        tCloud: { value: null },
        uCloudTexelSize: { value: new THREE.Vector2(1 / 960, 1 / 540) },
        uCameraNear: { value: camera.near },
        uCameraFar: { value: camera.far },
        uMaxDist: { value: opts?.maxDist ?? 360 },
        uHasCloud: { value: 0.0 },
        uAoTint: { value: new THREE.Color(0x161426) },
      },
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: COMPOSITE_FRAG,
      depthTest: false,
      depthWrite: false,
    });

    this.fsQuad = new FullScreenQuad(this.gtaoMat);
  }

  public setDepthTexture(depthTexture: THREE.DepthTexture): void {
    this.gtaoMat.uniforms.tDepth.value = depthTexture;
    this.compMat.uniforms.tDepth.value = depthTexture;
  }

  public setCloudOverlay(cloudTex: THREE.Texture | null, texelW = 1 / 960, texelH = 1 / 540): void {
    this.compMat.uniforms.tCloud.value = cloudTex;
    this.compMat.uniforms.uHasCloud.value = cloudTex ? 1.0 : 0.0;
    (this.compMat.uniforms.uCloudTexelSize.value as THREE.Vector2).set(texelW, texelH);
  }

  public setParams(dirs: number, steps: number, maxDist: number): void {
    this.gtaoMat.uniforms.uDirs.value = dirs;
    this.gtaoMat.uniforms.uSteps.value = steps;
    this.gtaoMat.uniforms.uMaxDist.value = maxDist;
    this.compMat.uniforms.uMaxDist.value = maxDist;
  }

  public setUnderwater(underwater: boolean): void {
    this.gtaoMat.uniforms.uUnderwater.value = underwater ? 1.0 : 0.0;
  }

  public setAoTint(color: THREE.Color): void {
    (this.compMat.uniforms.uAoTint.value as THREE.Color).copy(color);
  }

  public override setSize(width: number, height: number): void {
    const hw = Math.max(1, Math.floor(width * 0.5));
    const hh = Math.max(1, Math.floor(height * 0.5));
    this.gtaoRt.setSize(hw, hh);
    this.blurRt.setSize(hw, hh);
    (this.gtaoMat.uniforms.uTexelSize.value as THREE.Vector2).set(1 / Math.max(1, width), 1 / Math.max(1, height));
    (this.gtaoMat.uniforms.uHalfRes.value as THREE.Vector2).set(hw, hh);
    (this.blurMat.uniforms.uHalfTexel.value as THREE.Vector2).set(1 / hw, 1 / hh);
  }

  public override render(
    renderer: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget,
  ): void {
    this.invProj.copy(this.camera.projectionMatrixInverse);

    // 1. Half-res GTAO pass
    this.fsQuad.material = this.gtaoMat;
    renderer.setRenderTarget(this.gtaoRt);
    this.fsQuad.render(renderer);

    // 2. Half-res depth-aware bilateral blur
    this.fsQuad.material = this.blurMat;
    renderer.setRenderTarget(this.blurRt);
    this.fsQuad.render(renderer);

    // 3. Full-res HDR composite (opaque contact AO + optional post-AO 9-tap bilateral cloud composite!)
    this.compMat.uniforms.tDiffuse.value = readBuffer.texture;
    this.compMat.uniforms.uCameraNear.value = this.camera.near;
    this.compMat.uniforms.uCameraFar.value = this.camera.far;
    this.fsQuad.material = this.compMat;
    if (this.renderToScreen) {
      renderer.setRenderTarget(null);
    } else {
      renderer.setRenderTarget(writeBuffer);
    }
    this.fsQuad.render(renderer);
  }

  public override dispose(): void {
    this.gtaoRt.dispose();
    this.blurRt.dispose();
    this.gtaoMat.dispose();
    this.blurMat.dispose();
    this.compMat.dispose();
    this.fsQuad.dispose();
  }
}
