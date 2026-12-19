/**
 * Full-sphere octahedral imposter for one mesh landmark (Phase 6).
 *
 * Unlike the tree imposters (upper hemisphere only), a landmark such as a floating island is seen from below as
 * often as from above, so its coarsest mesh is baked from 8 x 8 directions spread over the WHOLE sphere
 * (octahedral map): albedo + coverage, and landmark-space normal. At runtime it is one camera-facing quad that
 * blends the three baked views around the real view direction, lit per pixel by the scene's sun, sky light and
 * aerial perspective like any `MeshStandardMaterial` (the scene material patcher hooks in on top of this one).
 */
import * as THREE from 'three';

const GRID = 12;
/** Supersampling of each baked view before the box filter down to the atlas tile. */
const SS = 3;

const OCT_GLSL = /* glsl */ `
vec2 octSignNZ(vec2 v) { return vec2(v.x >= 0.0 ? 1.0 : -1.0, v.y >= 0.0 ? 1.0 : -1.0); }
vec2 octEncode(vec3 d) {
  d /= abs(d.x) + abs(d.y) + abs(d.z);
  vec2 p = d.xz;
  if (d.y < 0.0) p = (1.0 - abs(p.yx)) * octSignNZ(p);
  return p * 0.5 + 0.5;
}
vec3 octDecode(vec2 uv) {
  vec2 p = uv * 2.0 - 1.0;
  float y = 1.0 - abs(p.x) - abs(p.y);
  if (y < 0.0) p = (1.0 - abs(p.yx)) * octSignNZ(p);
  return normalize(vec3(p.x, y, p.y));
}
vec3 impRight(vec3 d) {
  vec3 r = vec3(d.z, 0.0, -d.x);
  float l = length(r);
  return l > 1e-3 ? r / l : vec3(1.0, 0.0, 0.0);
}
`;

/** CPU twin of `octDecode` / `impRight` (the bake and the shader must agree exactly). */
function octDecode(u: number, v: number): THREE.Vector3 {
  let px = u * 2 - 1;
  let pz = v * 2 - 1;
  const y = 1 - Math.abs(px) - Math.abs(pz);
  if (y < 0) {
    const sx = px >= 0 ? 1 : -1;
    const sz = pz >= 0 ? 1 : -1;
    const nx = (1 - Math.abs(pz)) * sx;
    const nz = (1 - Math.abs(px)) * sz;
    px = nx;
    pz = nz;
  }
  return new THREE.Vector3(px, y, pz).normalize();
}

function impRight(d: THREE.Vector3): THREE.Vector3 {
  const r = new THREE.Vector3(d.z, 0, -d.x);
  const l = r.length();
  return l > 1e-3 ? r.divideScalar(l) : new THREE.Vector3(1, 0, 0);
}

export class LandmarkImposter {
  readonly mesh: THREE.Mesh;
  readonly vramMB: number;
  private readonly material: THREE.MeshStandardMaterial;
  private readonly uniforms: {
    uImpAlbedo: { value: THREE.Texture | null };
    uImpNormal: { value: THREE.Texture | null };
    uImpRadius: { value: number };
    uImpRot: { value: THREE.Vector2 };
    uImpSkyBounce: { value: THREE.Color };
    uImpSkyExposure: { value: number };
  };
  private albedoRt: THREE.WebGLRenderTarget | null = null;
  private normalRt: THREE.WebGLRenderTarget | null = null;

  /**
   * @param centreLocal bounding-sphere centre in landmark space
   * @param radius bounding-sphere radius (m)
   * @param rotationY landmark rotation (Three.js convention)
   */
  constructor(
    private readonly centreLocal: THREE.Vector3,
    private readonly radius: number,
    rotationY: number,
    private readonly tile: number,
    skyBounceColor?: { value: THREE.Color },
    skyExposure?: { value: number },
  ) {
    const atlas = GRID * tile;
    this.vramMB = (atlas * atlas * 4 * 2 * 4) / 3 / (1024 * 1024);
    this.uniforms = {
      uImpAlbedo: { value: null },
      uImpNormal: { value: null },
      uImpRadius: { value: radius },
      uImpRot: { value: new THREE.Vector2(Math.cos(rotationY), Math.sin(rotationY)) },
      uImpSkyBounce: skyBounceColor ?? { value: new THREE.Color(0x88a8cc) },
      uImpSkyExposure: skyExposure ?? { value: 1.0 },
    };
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
    geo.setIndex([0, 1, 2, 1, 3, 2]);
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), radius * 1.5);
    this.material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0, side: THREE.DoubleSide });
    this.patch();
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.name = 'LandmarkImposter';
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.visible = false;
  }

  private patch(): void {
    const mat = this.material;
    const tileTexel = (1 / GRID).toFixed(8);
    mat.customProgramCacheKey = () => 'p6_landmark_imposter';
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          /* glsl */ `#include <common>
          uniform float uImpRadius;
          uniform vec2 uImpRot;
          varying vec2 vImpUv0;
          varying vec4 vImpUv12;
          flat varying vec2 vImpF0;
          flat varying vec4 vImpF12;
          flat varying vec3 vImpW;
          ${OCT_GLSL}
          vec3 impToLocal(vec3 w) { return vec3(w.x * uImpRot.x - w.z * uImpRot.y, w.y, w.x * uImpRot.y + w.z * uImpRot.x); }
          vec3 impToWorld(vec3 l) { return vec3(l.x * uImpRot.x + l.z * uImpRot.y, l.y, -l.x * uImpRot.y + l.z * uImpRot.x); }
          vec2 impTileUv(vec3 p, vec3 v, vec2 cell) {
            // Slide the quad point along the view ray onto this baked view's plane, then read its tile coordinate
            vec3 d = octDecode(cell / ${(GRID - 1).toFixed(1)});
            vec3 r = impRight(d);
            vec3 u = cross(d, r);
            float dv = dot(v, d);
            vec3 q = p - v * (dot(p, d) / (abs(dv) < 0.2 ? (dv < 0.0 ? -0.2 : 0.2) : dv));
            return 0.5 + 0.5 * vec2(dot(q, r), dot(q, u)) / uImpRadius;
          }`,
        )
        .replace(
          '#include <beginnormal_vertex>',
          /* glsl */ `
          vec3 impVw = normalize(cameraPosition - modelMatrix[3].xyz);
          vec3 objectNormal = impVw;
          #ifdef USE_TANGENT
            vec3 objectTangent = vec3(1.0, 0.0, 0.0);
          #endif`,
        )
        .replace(
          '#include <begin_vertex>',
          /* glsl */ `
          vec3 transformed;
          {
            vec3 v = normalize(impToLocal(impVw) + vec3(1e-4, 0.0, 0.0));
            vec3 r = impRight(v);
            vec3 u = cross(v, r);
            vec3 p = (r * position.x + u * position.y) * uImpRadius;
            vec2 g = clamp(octEncode(v), 0.0, 0.9999) * ${(GRID - 1).toFixed(1)};
            vec2 cell = floor(g);
            vec2 f = g - cell;
            vec2 c1 = cell + (f.x > f.y ? vec2(1.0, 0.0) : vec2(0.0, 1.0));
            vec2 c2 = cell + 1.0;
            vImpUv0 = impTileUv(p, v, cell);
            vImpUv12 = vec4(impTileUv(p, v, c1), impTileUv(p, v, c2));
            vImpF0 = cell;
            vImpF12 = vec4(c1, c2);
            vec3 w = vec3(1.0 - max(f.x, f.y), abs(f.x - f.y), min(f.x, f.y));
            w = w * w * w; // favour the closest baked view: less ghosting, still no popping
            vImpW = w / (w.x + w.y + w.z);
            transformed = impToWorld(p);
          }`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          /* glsl */ `#include <common>
          uniform sampler2D uImpAlbedo;
          uniform sampler2D uImpNormal;
          uniform vec2 uImpRot;
          uniform vec3 uImpSkyBounce;
          uniform float uImpSkyExposure;
          varying vec2 vImpUv0;
          varying vec4 vImpUv12;
          flat varying vec2 vImpF0;
          flat varying vec4 vImpF12;
          flat varying vec3 vImpW;
          float impInside(vec2 uv) {
            vec2 e = step(vec2(0.004), uv) * step(uv, vec2(0.996));
            return e.x * e.y;
          }`,
        )
        .replace(
          '#include <color_fragment>',
          /* glsl */ `
          vec2 impDx = dFdx(vImpUv0) * ${this.tile.toFixed(1)};
          vec2 impDy = dFdy(vImpUv0) * ${this.tile.toFixed(1)};
          float impL = clamp(0.5 * log2(max(dot(impDx, impDx), dot(impDy, impDy)) + 1e-8) - 0.5, 0.0, 3.0);
          vec2 at0 = (vImpF0 + vImpUv0) * ${tileTexel};
          vec2 at1 = (vImpF12.xy + vImpUv12.xy) * ${tileTexel};
          vec2 at2 = (vImpF12.zw + vImpUv12.zw) * ${tileTexel};
          vec4 s0 = textureLod(uImpAlbedo, at0, impL);
          vec4 s1 = textureLod(uImpAlbedo, at1, impL);
          vec4 s2 = textureLod(uImpAlbedo, at2, impL);
          vec3 impA = vImpW * vec3(s0.a * impInside(vImpUv0), s1.a * impInside(vImpUv12.xy), s2.a * impInside(vImpUv12.zw));
          float impAlpha = impA.x + impA.y + impA.z;
          if (impAlpha < 0.5) discard;
          impA /= impAlpha;
          vec3 impCol = s0.rgb * impA.x + s1.rgb * impA.y + s2.rgb * impA.z;
          vec2 atN = impA.x >= max(impA.y, impA.z) ? at0 : (impA.y >= impA.z ? at1 : at2);
          vec3 impNl = normalize(textureLod(uImpNormal, atN, impL).rgb * 2.0 - 1.0);
          diffuseColor.rgb *= impCol * impCol;`,
        )
        .replace(
          '#include <normal_fragment_begin>',
          /* glsl */ `
          float faceDirection = 1.0;
          vec3 impNw = vec3(impNl.x * uImpRot.x + impNl.z * uImpRot.y, impNl.y, -impNl.x * uImpRot.y + impNl.z * uImpRot.x);
          vec3 normal = normalize((viewMatrix * vec4(impNw, 0.0)).xyz);
          vec3 nonPerturbedNormal = normal;`,
        )
        .replace(
          '#include <aomap_fragment>',
          /* glsl */ `#include <aomap_fragment>
          // Match LOD2 underside sky bounce so the floating island imposter never turns pitch-black from below
          float impDown = smoothstep(0.20, -0.82, impNw.y);
          reflectedLight.indirectDiffuse += diffuseColor.rgb * uImpSkyBounce * uImpSkyExposure * (0.14 + 0.56 * impDown);`,
        );
    };
  }

  /** Updates the imposter's world Y rotation uniform for moving landmarks. */
  setRotationY(rotationY: number): void {
    this.uniforms.uImpRot.value.set(Math.cos(rotationY), Math.sin(rotationY));
  }

  /** World centre the imposter quad is drawn at. */
  centreWorld(anchor: THREE.Vector3, rotationY: number, out = new THREE.Vector3()): THREE.Vector3 {
    return out.copy(this.centreLocal).applyAxisAngle(new THREE.Vector3(0, 1, 0), rotationY).add(anchor);
  }

  /** Renders `source` (landmark-local, untransformed) from 64 directions into the albedo + normal atlases. */
  bake(renderer: THREE.WebGLRenderer, source: THREE.Object3D): void {
    const tile = this.tile;
    const atlas = GRID * tile;
    const big = new THREE.WebGLRenderTarget(tile * SS, tile * SS, {
      count: 2, format: THREE.RGBAFormat, type: THREE.UnsignedByteType, colorSpace: THREE.NoColorSpace,
      minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: true, generateMipmaps: false,
    });
    const mkAtlas = (name: string) => {
      const rt = new THREE.WebGLRenderTarget(atlas, atlas, {
        format: THREE.RGBAFormat, type: THREE.UnsignedByteType, colorSpace: THREE.NoColorSpace,
        minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, generateMipmaps: true,
      });
      rt.texture.name = name;
      return rt;
    };
    this.albedoRt?.dispose();
    this.normalRt?.dispose();
    this.albedoRt = mkAtlas('LandmarkImposter_AlbedoCoverage');
    this.normalRt = mkAtlas('LandmarkImposter_Normal');

    // Bake scene: a clone of the source whose materials write linear albedo (sqrt-encoded) and landmark-space normals
    const scene = new THREE.Scene();
    const clone = source.clone(true);
    clone.traverse((o) => {
      o.visible = true; // the source LOD may be hidden in the live scene
    });
    const bakeMats: THREE.ShaderMaterial[] = [];
    clone.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const src = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshStandardMaterial;
      const hasColor = !!m.geometry.getAttribute('color');
      const mat = new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        vertexColors: hasColor,
        uniforms: { baseColor: { value: (src.color ?? new THREE.Color(1, 1, 1)).clone() } },
        vertexShader: /* glsl */ `
          out vec3 vN; out vec3 vC;
          void main() {
            vN = transpose(inverse(mat3(modelMatrix))) * normal;
            #if defined(USE_COLOR_ALPHA)
              vC = color.rgb;
            #elif defined(USE_COLOR)
              vC = color;
            #else
              vC = vec3(1.0);
            #endif
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          precision highp float;
          in vec3 vN; in vec3 vC;
          uniform vec3 baseColor;
          layout(location = 0) out vec4 oAlbedo;
          layout(location = 1) out vec4 oNormal;
          void main() {
            oAlbedo = vec4(sqrt(clamp(baseColor * vC, 0.0, 1.0)), 1.0);
            oNormal = vec4(normalize(vN) * 0.5 + 0.5, 1.0);
          }`,
      });
      bakeMats.push(mat);
      m.material = mat;
    });
    scene.add(clone);

    // Box filter SS x SS with coverage-weighted colour; empty texels keep a neutral fill so mips never bleed black
    const resolve = (writeNormal: boolean) => new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false,
      uniforms: { tA: { value: big.textures[0] }, tN: { value: big.textures[1] }, off: { value: new THREE.Vector2() } },
      vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: /* glsl */ `
        precision highp float;
        layout(location = 0) out vec4 oColor;
        uniform sampler2D tA; uniform sampler2D tN; uniform vec2 off;
        void main() {
          ivec2 o = ivec2(gl_FragCoord.xy - off) * ${SS};
          vec3 c = vec3(0.0); vec3 n = vec3(0.0); float a = 0.0;
          for (int y = 0; y < ${SS}; y++) for (int x = 0; x < ${SS}; x++) {
            vec4 s = texelFetch(tA, o + ivec2(x, y), 0);
            vec4 m = texelFetch(tN, o + ivec2(x, y), 0);
            c += s.rgb * s.a; n += (m.rgb * 2.0 - 1.0) * s.a; a += s.a;
          }
          ${writeNormal
            ? 'oColor = a > 0.0 ? vec4(normalize(n + 1e-4) * 0.5 + 0.5, 1.0) : vec4(0.5, 1.0, 0.5, 0.0);'
            : `oColor = a > 0.0 ? vec4(c / a, a / ${(SS * SS).toFixed(1)}) : vec4(0.45, 0.42, 0.38, 0.0);`}
        }`,
    });
    const resolveAlbedo = resolve(false);
    const resolveNormal = resolve(true);
    const quadScene = new THREE.Scene();
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), resolveAlbedo);
    quad.frustumCulled = false;
    quadScene.add(quad);
    const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    const prevTarget = renderer.getRenderTarget();
    const prevClear = renderer.getClearColor(new THREE.Color());
    const prevAlpha = renderer.getClearAlpha();
    const prevAuto = renderer.autoClear;
    const prevTone = renderer.toneMapping;
    const prevShadow = renderer.shadowMap.enabled;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.shadowMap.enabled = false;
    renderer.setClearColor(0x000000, 0);

    const R = this.radius;
    const cam = new THREE.OrthographicCamera(-R, R, R, -R, 0.01, R * 4);
    for (let gy = 0; gy < GRID; gy++) {
      for (let gx = 0; gx < GRID; gx++) {
        const d = octDecode(gx / (GRID - 1), gy / (GRID - 1));
        const r = impRight(d);
        const u = new THREE.Vector3().crossVectors(d, r);
        cam.position.copy(this.centreLocal).addScaledVector(d, R * 2);
        cam.up.copy(u);
        cam.lookAt(this.centreLocal);
        cam.updateMatrixWorld();
        renderer.autoClear = true;
        renderer.setRenderTarget(big);
        renderer.render(scene, cam);

        renderer.autoClear = false;
        for (const [rt, mat] of [[this.albedoRt, resolveAlbedo], [this.normalRt, resolveNormal]] as const) {
          quad.material = mat;
          mat.uniforms.off.value.set(gx * tile, gy * tile);
          rt.viewport.set(gx * tile, gy * tile, tile, tile);
          rt.scissor.set(gx * tile, gy * tile, tile, tile);
          rt.scissorTest = true;
          renderer.setRenderTarget(rt);
          if (gx === 0 && gy === 0) renderer.clear();
          renderer.render(quadScene, quadCam);
        }
      }
    }
    for (const rt of [this.albedoRt, this.normalRt]) {
      rt.viewport.set(0, 0, atlas, atlas);
      rt.scissor.set(0, 0, atlas, atlas);
      rt.scissorTest = false;
    }
    // Leaving the targets builds their mip chains
    renderer.setRenderTarget(prevTarget);
    renderer.setClearColor(prevClear, prevAlpha);
    renderer.autoClear = prevAuto;
    renderer.toneMapping = prevTone;
    renderer.shadowMap.enabled = prevShadow;

    big.dispose();
    resolveAlbedo.dispose();
    resolveNormal.dispose();
    quad.geometry.dispose();
    for (const m of bakeMats) m.dispose();

    this.uniforms.uImpAlbedo.value = this.albedoRt.texture;
    this.uniforms.uImpNormal.value = this.normalRt.texture;
  }

  /** QA: the two atlases as PNG data URLs (albedo + coverage, normal). */
  debugAtlases(renderer: THREE.WebGLRenderer): { albedo: string; normal: string } | null {
    if (!this.albedoRt || !this.normalRt) return null;
    const read = (rt: THREE.WebGLRenderTarget): string => {
      const w = rt.width;
      const h = rt.height;
      const px = new Uint8Array(w * h * 4);
      renderer.readRenderTargetPixels(rt, 0, 0, w, h, px);
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d')!;
      const img = ctx.createImageData(w, h);
      for (let y = 0; y < h; y++) img.data.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
      ctx.putImageData(img, 0, 0);
      return c.toDataURL('image/png');
    };
    return { albedo: read(this.albedoRt), normal: read(this.normalRt) };
  }

  dispose(): void {
    this.albedoRt?.dispose();
    this.normalRt?.dispose();
    this.material.dispose();
    this.mesh.geometry.dispose();
  }
}
