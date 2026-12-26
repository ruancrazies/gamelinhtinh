/**
 * Hemi-octahedral tree imposters. One system per leaf atlas: woodland species of [2], wet-forest species of [13]/[20]/[8].
 *
 * Every species' real Near mesh is baked from 8x8 directions covering the whole upper hemisphere (albedo + coverage, and
 * object-space normal + crown AO). At runtime each far tree is ONE camera-facing quad that blends the three baked views
 * surrounding the actual view direction, so the crown reads round from eye level, oblique and straight-down cameras, and
 * it is lit per pixel with the same sun + hemisphere + sky IBL as the hero trees.
 *
 * The same quad, turned towards the light, is the shadow caster (2 triangles per tree).
 */
import * as THREE from 'three';
import { TREE_SPECIES_INFO, type ForestTreeGeos, type TreeSpecies } from './ForestTreeBuilder';

const GRID = 8;
/** Bake supersampling: each tile is rendered at tile * SS then box-filtered, giving smooth coverage and colour. */
const SS = 3;

export interface ImposterSystemOptions {
  readonly species: readonly TreeSpecies[];
  /** Albedo tile size in pixels. */
  readonly tile: number;
  /** Normal + AO tiles are `tile / normalDiv` (they vary slowly, so half size saves VRAM unnoticed). */
  readonly normalDiv: 1 | 2;
}

const HEMI_OCT_GLSL = /* glsl */ `
vec2 hemiOctEncode(vec3 d) {
  d.y = max(d.y, 0.0);
  vec2 p = d.xz / (abs(d.x) + d.y + abs(d.z));
  return vec2(p.x + p.y, p.y - p.x) * 0.5 + 0.5;
}
vec3 hemiOctDecode(vec2 uv) {
  vec2 e = uv * 2.0 - 1.0;
  vec2 p = vec2(e.x - e.y, e.x + e.y) * 0.5;
  return normalize(vec3(p.x, max(1.0 - abs(p.x) - abs(p.y), 0.0), p.y));
}
vec3 impRight(vec3 d) {
  vec3 r = vec3(d.z, 0.0, -d.x);
  float l = length(r);
  return l > 1e-3 ? r / l : vec3(1.0, 0.0, 0.0);
}
`;

function hemiOctDecode(gx: number, gy: number): THREE.Vector3 {
  const ex = (gx / (GRID - 1)) * 2 - 1;
  const ey = (gy / (GRID - 1)) * 2 - 1;
  const px = (ex - ey) * 0.5;
  const pz = (ex + ey) * 0.5;
  return new THREE.Vector3(px, Math.max(0, 1 - Math.abs(px) - Math.abs(pz)), pz).normalize();
}

interface SpeciesExtent {
  /** Centre height of the bounding sphere and its radius (= half tile size in metres, unscaled). */
  cy: number;
  radius: number;
  halfH: number;
  halfW: number;
}

function computeExtent(t: ForestTreeGeos): SpeciesExtent {
  const box = new THREE.Box3();
  let halfW = 0;
  for (const g of [t.trunk.near, t.canopy.near]) {
    g.computeBoundingBox();
    box.union(g.boundingBox!);
    const p = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) halfW = Math.max(halfW, Math.hypot(p.getX(i), p.getZ(i)));
  }
  const cy = (box.min.y + box.max.y) * 0.5;
  const halfH = (box.max.y - box.min.y) * 0.5;
  let radius = 0;
  for (const g of [t.trunk.near, t.canopy.near]) {
    const p = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) radius = Math.max(radius, Math.hypot(p.getX(i), p.getY(i) - cy, p.getZ(i)));
  }
  return { cy, radius: radius * 1.03, halfH: halfH * 1.03, halfW: halfW * 1.03 };
}

export interface ImposterBakeInputs {
  readonly oakBark: THREE.Texture;
  readonly birchBark: THREE.Texture;
  readonly oakBarkColor: THREE.Color;
  readonly birchBarkColor: THREE.Color;
  readonly leafAtlas: THREE.Texture;
  /** Must equal the canopy material's `tintMul`, so imposter albedo == hero albedo. */
  readonly leafTintMul: readonly [number, number, number];
}

export class TreeImposterSystem {
  public readonly geometry: THREE.BufferGeometry;
  public readonly material: THREE.MeshStandardMaterial;
  public readonly depthMaterial: THREE.MeshDepthMaterial;
  public readonly vramMB: number;
  private readonly atlasW: number;
  private readonly atlasH: number;

  private readonly extents: SpeciesExtent[];
  private readonly uniforms: {
    uImpAlbedo: { value: THREE.Texture | null };
    uImpNormal: { value: THREE.Texture | null };
    /** Per species: centre y, sphere radius, half height, half width. */
    uImpExtent: { value: THREE.Vector4[] };
  };
  private albedoRt: THREE.WebGLRenderTarget | null = null;
  private normalRt: THREE.WebGLRenderTarget | null = null;

  constructor(
    private readonly trees: Record<TreeSpecies, ForestTreeGeos>,
    private readonly windUniforms: { uImposterFade: { value: THREE.Vector2 } },
    private readonly opts: ImposterSystemOptions,
  ) {
    this.atlasW = GRID * opts.tile * opts.species.length;
    this.atlasH = GRID * opts.tile;
    this.vramMB = (this.atlasW * this.atlasH * 4 * 1.333 * (1 + 1 / opts.normalDiv ** 2)) / (1024 * 1024);
    this.extents = opts.species.map((s) => computeExtent(trees[s]));
    this.uniforms = {
      uImpAlbedo: { value: null },
      uImpNormal: { value: null },
      uImpExtent: {
        value: this.extents.map((e) => new THREE.Vector4(e.cy, e.radius, e.halfH, e.halfW)),
      },
    };

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3));
    this.geometry.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
    this.geometry.setIndex([0, 1, 2, 1, 3, 2]);

    this.material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0, side: THREE.DoubleSide });
    this.patchColorMaterial();
    this.depthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
    this.patchDepthMaterial();
  }

  private vertexPars(shadow: boolean): string {
    return /* glsl */ `
      attribute vec3 aImp; // x = species index, y = 1: shadow only (its mesh is drawn separately), z = horizon distance factor
      uniform vec4 uImpExtent[${this.opts.species.length}];
      uniform vec2 uImposterFade;
      varying vec2 vImpUv0;
      ${shadow ? 'flat varying vec2 vImpF0;' : /* glsl */ `
      varying vec4 vImpUv12;
      flat varying vec2 vImpF0;
      flat varying vec4 vImpF12;
      flat varying vec3 vImpW;
      flat varying vec2 vImpYaw;
      flat varying vec3 vImpTint;
      `}
      ${HEMI_OCT_GLSL}
      vec2 impTileUv(vec3 p, vec3 v, vec2 cell, float radius) {
        // Slide the quad point along the view ray onto this baked frame's plane, then read its tile coordinate
        vec3 d = hemiOctDecode(cell / ${(GRID - 1).toFixed(1)});
        vec3 r = impRight(d);
        vec3 u = cross(d, r);
        vec3 q = p - v * (dot(p, d) / max(dot(v, d), 0.2));
        return 0.5 + 0.5 * vec2(dot(q, r), dot(q, u)) / radius;
      }`;
  }

  private vertexBody(shadow: boolean): string {
    return /* glsl */ `
      vec3 transformed = vec3(0.0);
      {
        int sp = int(aImp.x + 0.5);
        vec4 ext = uImpExtent[sp];
        mat3 rotScale = mat3(instanceMatrix);
        float instScale = max(length(rotScale[1]), 1e-4);
        vec3 instPos = instanceMatrix[3].xyz;
        vec3 centre = instPos + vec3(0.0, ext.x * instScale, 0.0);
        ${shadow
          ? 'vec3 toViewW = vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]);'
          : 'vec3 toViewW = normalize(cameraPosition - centre);'}
        vec3 v = normalize((toViewW * rotScale) / instScale); // world -> instance space (yaw only)
        v.y = max(v.y, 0.0);
        v = normalize(v + vec3(1e-4, 0.0, 0.0));
        vec3 r = impRight(v);
        vec3 u = cross(v, r);
        float flat2 = clamp(v.y, 0.0, 1.0);
        float halfV = min(ext.y, sqrt(max(0.0, 1.0 - flat2 * flat2)) * ext.z + flat2 * ext.w);
        vec3 p = r * position.x * ext.w + u * position.y * halfV;

        vec2 g = clamp(hemiOctEncode(v), 0.0, 0.9999) * ${(GRID - 1).toFixed(1)};
        vec2 cell = floor(g);
        vec2 f = g - cell;
        ${shadow ? /* glsl */ `
        vImpF0 = floor(g + 0.5) + vec2(float(sp) * ${GRID.toFixed(1)}, 0.0);
        vImpUv0 = impTileUv(p, v, floor(g + 0.5), ext.y);
        ` : /* glsl */ `
        vec2 c1 = cell + (f.x > f.y ? vec2(1.0, 0.0) : vec2(0.0, 1.0));
        vec2 c2 = cell + 1.0;
        vImpUv0 = impTileUv(p, v, cell, ext.y);
        vImpUv12 = vec4(impTileUv(p, v, c1, ext.y), impTileUv(p, v, c2, ext.y));
        vec2 spOff = vec2(float(sp) * ${GRID.toFixed(1)}, 0.0);
        vImpF0 = cell + spOff;
        vImpF12 = vec4(c1 + spOff, c2 + spOff);
        vec3 w = vec3(1.0 - max(f.x, f.y), abs(f.x - f.y), min(f.x, f.y));
        w = w * w * w; // favour the closest baked view: less ghosting, still no popping
        vImpW = w / (w.x + w.y + w.z);
        vImpYaw = normalize(vec2(rotScale[0].x, -rotScale[0].z));
        #ifdef USE_INSTANCING_COLOR
          vImpTint = instanceColor;
        #else
          vImpTint = vec3(1.0);
        #endif
        `}
        float fade = 1.0 - smoothstep(uImposterFade.x * aImp.z, uImposterFade.y * aImp.z, length(${shadow ? 'uImpCamXZ' : 'cameraPosition.xz'} - instPos.xz));
        ${shadow
          ? 'fade *= step(length(uImpCamXZ - instPos.xz), uImpShadowDist); // beyond the last cascade a caster is wasted work'
          : 'fade *= 1.0 - aImp.y;'}
        // Shrinks towards the trunk base at the streaming horizon (no dither stipple)
        transformed = (p + vec3(0.0, ext.x, 0.0)) * fade;
      }`;
  }

  private sampleGlsl(): string {
    return /* glsl */ `
    const vec2 IMP_TILE = vec2(${(1 / (GRID * this.opts.species.length)).toFixed(8)}, ${(1 / GRID).toFixed(8)});
    float impInside(vec2 uv) {
      vec2 e = step(vec2(0.004), uv) * step(uv, vec2(0.996));
      return e.x * e.y;
    }
    float impLod(vec2 uv) {
      vec2 dx = dFdx(uv) * ${this.opts.tile.toFixed(1)};
      vec2 dy = dFdy(uv) * ${this.opts.tile.toFixed(1)};
      return max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy)) + 1e-8));
    }`;
  }

  private patchColorMaterial(): void {
    const mat = this.material;
    mat.customProgramCacheKey = () => `p4a_tree_imposter_${this.opts.species.join('-')}`;
    mat.defines = { ...(mat.defines ?? {}), USE_PBR_TERRAIN_NORMAL: 1 };
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.uniforms.uImposterFade = this.windUniforms.uImposterFade;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${this.vertexPars(false)}`)
        .replace('#include <begin_vertex>', this.vertexBody(false));

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          /* glsl */ `#include <common>
          uniform sampler2D uImpAlbedo;
          uniform sampler2D uImpNormal;
          varying vec2 vImpUv0;
          varying vec4 vImpUv12;
          flat varying vec2 vImpF0;
          flat varying vec4 vImpF12;
          flat varying vec3 vImpW;
          flat varying vec2 vImpYaw;
          flat varying vec3 vImpTint;
          ${CROWN_TINT_GLSL}
          ${this.sampleGlsl()}`,
        )
        .replace(
          '#include <color_fragment>',
          /* glsl */ `
          float impMip = impLod(vImpUv0);
          vec2 at0 = (vImpF0 + vImpUv0) * IMP_TILE;
          vec2 at1 = (vImpF12.xy + vImpUv12.xy) * IMP_TILE;
          vec2 at2 = (vImpF12.zw + vImpUv12.zw) * IMP_TILE;
          float impL = clamp(impMip - 0.5, 0.0, 4.0);
          vec4 s0 = textureLod(uImpAlbedo, at0, impL);
          vec4 s1 = textureLod(uImpAlbedo, at1, impL);
          vec4 s2 = textureLod(uImpAlbedo, at2, impL);
          vec3 impA = vImpW * vec3(s0.a * impInside(vImpUv0), s1.a * impInside(vImpUv12.xy), s2.a * impInside(vImpUv12.zw));
          float impAlpha = impA.x + impA.y + impA.z;
          // Minified crowns average leaf gaps into partial coverage: lower the cut with mip level so crowns keep their mass
          if (impAlpha < mix(0.40, 0.24, clamp(impMip * 0.4, 0.0, 1.0))) discard;
          impA /= impAlpha;
          vec3 impCol = s0.rgb * impA.x + s1.rgb * impA.y + s2.rgb * impA.z;
          // Normals vary slowly between neighbouring views: one fetch from the dominant view is enough
          vec2 atN = impA.x >= max(impA.y, impA.z) ? at0 : (impA.y >= impA.z ? at1 : at2);
          vec4 impN = textureLod(uImpNormal, atN, max(0.0, impL - ${Math.log2(this.opts.normalDiv).toFixed(1)}));
          float folAo = impN.a;
          diffuseColor.rgb = crownTint(impCol * impCol, vImpTint, folAo);`,
        )
        .replace(
          '#include <normal_fragment_begin>',
          /* glsl */ `
          vec3 impNo = normalize(impN.rgb * 2.0 - 1.0);
          vec3 folWorldN = vec3(impNo.x * vImpYaw.x + impNo.z * vImpYaw.y, impNo.y, impNo.z * vImpYaw.x - impNo.x * vImpYaw.y);
          vec3 normal = normalize((viewMatrix * vec4(folWorldN, 0.0)).xyz);
          vec3 nonPerturbedNormal = normal;
          ${CROWN_RIM_NORMAL_GLSL}`,
        );
      applyCrownLighting(shader, 'imposter');
    };
  }

  private patchDepthMaterial(): void {
    const mat = this.depthMaterial;
    mat.customProgramCacheKey = () => `p4a_tree_imposter_depth_${this.opts.species.join('-')}`;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uImpAlbedo = this.uniforms.uImpAlbedo;
      shader.uniforms.uImpExtent = this.uniforms.uImpExtent;
      shader.uniforms.uImposterFade = this.windUniforms.uImposterFade;
      shader.uniforms.uImpCamXZ = this.camXZ;
      shader.uniforms.uImpShadowDist = this.shadowDist;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\nuniform vec2 uImpCamXZ;\nuniform float uImpShadowDist;\n${this.vertexPars(true)}`)
        .replace('#include <begin_vertex>', this.vertexBody(true));
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          /* glsl */ `#include <common>
          uniform sampler2D uImpAlbedo;
          varying vec2 vImpUv0;
          flat varying vec2 vImpF0;
          ${this.sampleGlsl()}`,
        )
        .replace(
          '#include <map_fragment>',
          /* glsl */ `
          float impL = min(impLod(vImpUv0), 4.0);
          if (textureLod(uImpAlbedo, (vImpF0 + vImpUv0) * IMP_TILE, impL).a * impInside(vImpUv0) < 0.45) discard;`,
        );
    };
  }

  /** Viewer position for the shadow pass, where `cameraPosition` is the light camera. */
  public readonly shadowDist = { value: 400 };
  public readonly camXZ = { value: new THREE.Vector2() };

  /** Renders all species x 64 views. Runs once after the bark and leaf textures are loaded. */
  public bake(renderer: THREE.WebGLRenderer, inp: ImposterBakeInputs): void {
    const { species, tile, normalDiv } = this.opts;
    const mkTarget = (w: number, h: number, count: number, filter: THREE.MagnificationTextureFilter, depth: boolean) =>
      new THREE.WebGLRenderTarget(w, h, {
        count, format: THREE.RGBAFormat, type: THREE.UnsignedByteType, colorSpace: THREE.NoColorSpace,
        minFilter: filter, magFilter: filter, depthBuffer: depth, generateMipmaps: false,
      });
    const big = mkTarget(tile * SS, tile * SS, 2, THREE.NearestFilter, true);
    const albedoRt = mkTarget(this.atlasW, this.atlasH, 1, THREE.LinearFilter, false);
    const normalRt = mkTarget(this.atlasW / normalDiv, this.atlasH / normalDiv, 1, THREE.LinearFilter, false);
    albedoRt.texture.name = 'TreeImposter_AlbedoCoverage';
    normalRt.texture.name = 'TreeImposter_NormalAO';
    for (const rt of [albedoRt, normalRt]) rt.texture.minFilter = THREE.LinearMipmapLinearFilter;

    const vs = /* glsl */ `
      in vec3 color;
      out vec2 vUv; out vec3 vN; out vec3 vC;
      void main() { vUv = uv; vN = normal; vC = color; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
    const fsHead = /* glsl */ `
      precision highp float;
      in vec2 vUv; in vec3 vN; in vec3 vC;
      layout(location = 0) out vec4 oAlbedo;
      layout(location = 1) out vec4 oNormal;
      uniform sampler2D map;
      uniform vec3 tint;`;
    const leafMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, side: THREE.DoubleSide,
      uniforms: { map: { value: inp.leafAtlas }, tint: { value: new THREE.Vector3(...inp.leafTintMul) } },
      vertexShader: vs,
      fragmentShader: /* glsl */ `${fsHead}
        void main() {
          vec4 t = texture(map, vUv);
          if (t.a < 0.44) discard;
          oAlbedo = vec4(sqrt(t.rgb * tint), 1.0);
          oNormal = vec4(normalize(vN) * 0.5 + 0.5, clamp(vC.g, 0.0, 1.0));
        }`,
    });
    const mkBark = (map: THREE.Texture, color: THREE.Color, bt: readonly number[], tint: readonly number[]) => new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: { map: { value: map }, tint: { value: new THREE.Vector3(color.r * bt[0] / tint[0], color.g * bt[1] / tint[1], color.b * bt[2] / tint[2]) } },
      vertexShader: vs,
      fragmentShader: /* glsl */ `${fsHead}
        void main() {
          oAlbedo = vec4(sqrt(min(texture(map, vUv).rgb * tint, vec3(1.0))), 1.0);
          oNormal = vec4(normalize(vN) * 0.5 + 0.5, mix(0.34, 0.52, clamp(vC.g, 0.0, 1.0)));
        }`,
    });
    const barkMats = species.map((sp) => {
      const info = TREE_SPECIES_INFO[sp];
      return info.bark === 'birch'
        ? mkBark(inp.birchBark, inp.birchBarkColor, info.barkTint, info.meanTint)
        : mkBark(inp.oakBark, inp.oakBarkColor, info.barkTint, info.meanTint);
    });

    // Box filter SS x SS with coverage-weighted colour; empty texels keep a leaf-like fill so mips never bleed black
    const mkResolve = (block: number, writeNormal: boolean) => new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false,
      uniforms: { tA: { value: big.textures[0] }, tN: { value: big.textures[1] }, fillN: { value: new THREE.Vector3(0, 1, 0) }, off: { value: new THREE.Vector2() } },
      vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: /* glsl */ `
        precision highp float;
        layout(location = 0) out vec4 oColor;
        uniform sampler2D tA; uniform sampler2D tN; uniform vec3 fillN; uniform vec2 off;
        void main() {
          ivec2 o = ivec2(gl_FragCoord.xy - off) * ${block};
          vec3 c = vec3(0.0); vec4 n = vec4(0.0); float a = 0.0;
          for (int y = 0; y < ${block}; y++) for (int x = 0; x < ${block}; x++) {
            vec4 s = texelFetch(tA, o + ivec2(x, y), 0);
            vec4 m = texelFetch(tN, o + ivec2(x, y), 0);
            c += s.rgb * s.a; n += vec4(m.rgb * 2.0 - 1.0, m.a) * s.a; a += s.a;
          }
          ${writeNormal
            ? 'oColor = a > 0.5 ? vec4(normalize(n.rgb + 1e-4) * 0.5 + 0.5, n.a / a) : vec4(normalize(fillN) * 0.5 + 0.5, 0.85);'
            : `oColor = a > 0.5 ? vec4(c / a, a / ${(block * block).toFixed(1)}) : vec4(sqrt(vec3(0.09, 0.15, 0.035)), 0.0);`}
        }`,
    });
    const resolveAlbedo = mkResolve(SS, false);
    const resolveNormal = mkResolve(SS * normalDiv, true);

    const prevTarget = renderer.getRenderTarget();
    const prevClear = renderer.getClearColor(new THREE.Color());
    const prevAlpha = renderer.getClearAlpha();
    const prevAuto = renderer.autoClear;
    const prevTone = renderer.toneMapping;
    const prevShadow = renderer.shadowMap.enabled;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.shadowMap.enabled = false;
    renderer.autoClear = true;
    renderer.setClearColor(0x000000, 0);

    const scene = new THREE.Scene();
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), resolveAlbedo);
    quad.frustumCulled = false;
    const quadScene = new THREE.Scene();
    quadScene.add(quad);
    const right = new THREE.Vector3();
    const up = new THREE.Vector3();

    const resolveTile = (rt: THREE.WebGLRenderTarget, mat: THREE.ShaderMaterial, size: number, col: number, row: number, d: THREE.Vector3, last: boolean) => {
      rt.viewport.set(col * size, row * size, size, size);
      rt.scissor.set(col * size, row * size, size, size);
      rt.scissorTest = true;
      mat.uniforms.fillN.value.copy(d);
      mat.uniforms.off.value.set(col * size, row * size);
      rt.texture.generateMipmaps = last; // build the mip chain once, after the final tile
      quad.material = mat;
      renderer.setRenderTarget(rt);
      renderer.render(quadScene, cam);
    };

    species.forEach((sp, si) => {
      const t = this.trees[sp];
      const e = this.extents[si];
      const trunk = new THREE.Mesh(t.trunk.near, barkMats[si]);
      const canopy = new THREE.Mesh(t.canopy.near, leafMat);
      scene.add(trunk, canopy);
      cam.left = cam.bottom = -e.radius;
      cam.right = cam.top = e.radius;
      cam.updateProjectionMatrix();
      for (let gy = 0; gy < GRID; gy++) {
        for (let gx = 0; gx < GRID; gx++) {
          const d = hemiOctDecode(gx, gy);
          right.set(d.z, 0, -d.x).normalize();
          up.crossVectors(d, right);
          cam.up.copy(up);
          cam.position.set(0, e.cy, 0).addScaledVector(d, 60);
          cam.lookAt(0, e.cy, 0);
          renderer.setRenderTarget(big);
          renderer.render(scene, cam);

          const last = si === species.length - 1 && gy === GRID - 1 && gx === GRID - 1;
          resolveTile(albedoRt, resolveAlbedo, tile, si * GRID + gx, gy, d, last);
          resolveTile(normalRt, resolveNormal, tile / normalDiv, si * GRID + gx, gy, d, last);
        }
      }
      scene.remove(trunk, canopy);
    });

    renderer.setRenderTarget(prevTarget);
    renderer.setClearColor(prevClear, prevAlpha);
    renderer.autoClear = prevAuto;
    renderer.toneMapping = prevTone;
    renderer.shadowMap.enabled = prevShadow;

    big.dispose();
    quad.geometry.dispose();
    for (const m of [leafMat, ...barkMats, resolveAlbedo, resolveNormal]) m.dispose();

    this.albedoRt = albedoRt;
    this.normalRt = normalRt;
    this.uniforms.uImpAlbedo.value = albedoRt.texture;
    this.uniforms.uImpNormal.value = normalRt.texture;
  }

  public dispose(): void {
    this.albedoRt?.dispose();
    this.normalRt?.dispose();
    this.geometry.dispose();
    this.material.dispose();
    this.depthMaterial.dispose();
  }
}

// ---------- Crown lighting shared by hero canopies, mid canopies and imposters ----------

/**
 * `SceneMaterialPatcher` adds a Fresnel sky rim from `pbrFinalWorldNormal`. Crown normals follow the crown volume, so leaves
 * on the far side point away from the viewer and would receive the full rim (orange crowns at twilight): bend the rim
 * normal back towards the viewer.
 */
export const CROWN_RIM_NORMAL_GLSL = /* glsl */ `
  vec3 crownToCam = inverseTransformDirection(normalize(vViewPosition), viewMatrix);
  vec3 pbrFinalWorldNormal = normalize(folWorldN + crownToCam * (0.9 + max(0.0, -dot(folWorldN, crownToCam))));
`;

/**
 * Instance tint of a crown. A tint brighter than 1.05 marks a snow-laden tree: its excess over 1 is the snow amount, settled
 * on the outer, sky-facing sprays (high AO) while the inner boughs stay green. Keeps snow at no extra atlas or draw call.
 * Blue above 1.05 marks petals or autumn leaves: (r, g, b - 1.1) replaces the green of the atlas.
 */
export const CROWN_TINT_GLSL = /* glsl */ `
  vec3 crownTint(vec3 albedo, vec3 tint, float ao) {
    float needles = dot(albedo, vec3(0.2126, 0.7152, 0.0722));
    if (tint.b > 1.05) return vec3(tint.rg, tint.b - 1.1) * min(needles * 5.0, 1.0);
    if (tint.r < 1.05) return albedo * tint;
    float snow = (tint.r - 1.0) * smoothstep(0.50, 0.82, ao + needles * 1.2);
    return mix(albedo * vec3(0.80, 0.90, 0.94), vec3(0.50, 0.55, 0.62), clamp(snow, 0.0, 0.92));
  }`;

/** Compiled out unless `BiomePropStreamer.setQaTreeMask(true)` defines QA_TREE_MASK. */
export const QA_TREE_MASK_GLSL = /* glsl */ `#include <dithering_fragment>
  #ifdef QA_TREE_MASK
    gl_FragColor = vec4(QA_TREE_MASK, 1.0);
  #endif`;

export type CrownLod = 'near' | 'mid' | 'imposter';

/**
 * AO response per LOD, calibrated with `apps/client/scripts/qaForestCanopy.ts --metrics` so mid / imposter canopies match the hero
 * canopy on the same pixels. Only `near` receives real leaf-on-leaf shadow maps; the others fold them into the AO term.
 */
const CROWN_AO_RESPONSE: Record<CrownLod, { indirect: string; direct: string }> = {
  near: { indirect: 'mix(0.62, 1.12, folAo)', direct: 'mix(0.62, 1.08, folAo)' },
  mid: { indirect: 'mix(0.58, 1.08, folAo)', direct: 'mix(0.26, 0.98, folAo * folAo)' },
  imposter: { indirect: 'mix(0.30, 0.90, folAo * folAo)', direct: 'mix(0.06, 0.72, folAo * folAo * folAo)' },
};

/**
 * Same lighting model at every LOD: sun (wrapped, with thin-leaf transmission) + hemisphere + diffuse sky IBL, scaled by
 * the baked crown AO. Expects `folAo` and `normal` in scope.
 */
export function applyCrownLighting(shader: { fragmentShader: string }, lod: CrownLod): void {
  const k = CROWN_AO_RESPONSE[lod];
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <dithering_fragment>', QA_TREE_MASK_GLSL)
    .replace(
      '#include <lights_fragment_maps>',
      /* glsl */ `
      // Matte leaves: diffuse sky irradiance only (skips the specular PMREM lookup)
      #if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_CUBE_UV )
        iblIrradiance += getIBLIrradiance( geometryNormal );
      #endif`,
    )
    .replace(
      '#include <lights_fragment_end>',
      /* glsl */ `#include <lights_fragment_end>
      #if NUM_DIR_LIGHTS > 0
      {
        float crownNdl = dot(normal, directLight.direction);
        float crownWrap = clamp((crownNdl + 0.65) / 1.65, 0.0, 1.0) - clamp(crownNdl, 0.0, 1.0);
        reflectedLight.directDiffuse += BRDF_Lambert(diffuseColor.rgb) * directLight.color * vec3(1.06, 1.04, 0.62) * (crownWrap * 0.85);
      }
      #endif`,
    )
    .replace(
      '#include <aomap_fragment>',
      /* glsl */ `#include <aomap_fragment>
      // Light scattered between leaves keeps shaded and self-shadowed interiors green instead of black
      #if NUM_DIR_LIGHTS > 0
        reflectedLight.indirectDiffuse += BRDF_Lambert(diffuseColor.rgb) * directionalLights[0].color * vec3(0.94, 1.0, 0.66) * 0.20;
      #endif
      reflectedLight.indirectDiffuse *= ${k.indirect};
      reflectedLight.directDiffuse *= ${k.direct};
      reflectedLight.directSpecular *= 0.2;`,
    );
}
