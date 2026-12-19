/**
 * Phase 7C — "Nghịch Thiên" visual effects attached to Nghịch Thiên thành (`live.root`):
 *  1. Reverse Waterfalls (flowing UPWARD off 5 lower cliff ledges past the rim into rising mist plumes)
 *  2. Orbiting Rock Debris (64 faceted rock fragments in 1 GPU-animated InstancedMesh)
 *  3. Glowing Arcane Rune Rings (2 rotating concentric under-belly rings + 1 cathedral spire halo;
 *     outer ring stays visible as a lightweight 1-draw-call emissive overlay at LOD2/Imposter range!)
 *  4. Heavy Stone-and-Iron Chains linking the main cliff to the 5 major drifting satellite shards
 *  5. Under-Belly Cloud / Mist Ring hugging the island's rocky waist (`upf78ydl55l51.jpg` mood)
 *
 * Draw-call budget:
 *  - LOD0 / LOD1 (near): 8 draw calls total (waterfalls 2, debris 1, runes 2, chains 2, clouds 1)
 *  - LOD2 (mid-far):     3 draw calls total (debris 1, outer rune ring 1, clouds 1)
 *  - Imposter (far):     2 draw calls total (outer glowing rune ring 1, soft cloud halo 1)
 */
import * as THREE from 'three';
import { CITADEL_CHAIN_ANCHORS, CITADEL_REVERSE_WATERFALLS } from '@shared/citadelLayout';
import { SeededRNG } from '@shared/rng';
import type { SharedAerialUniforms } from '../render/SceneMaterialPatcher';
import type { CitadelMaterialSystem } from './CitadelMaterials';

export class FloatingIslandEffects {
  readonly group = new THREE.Group();

  private readonly nearGroup = new THREE.Group();
  private readonly midGroup = new THREE.Group();
  private readonly farGroup = new THREE.Group();

  private readonly waterfallMat: THREE.ShaderMaterial;
  private readonly mistRiseMat: THREE.ShaderMaterial;
  private readonly cloudMat: THREE.ShaderMaterial;
  private readonly runeNearMat: THREE.ShaderMaterial;
  private readonly runeFarMat: THREE.ShaderMaterial;
  private readonly runeInnerMesh: THREE.Mesh;
  private readonly runeOuterMesh: THREE.Mesh;
  private readonly runeSpireMesh: THREE.Mesh;
  private readonly debrisMesh: THREE.InstancedMesh;
  private readonly debrisOrbits: Array<{
    ang0: number;
    speed: number;
    radius: number;
    yOff: number;
    bobAmp: number;
    rx: number;
    ry: number;
    rz: number;
    sx: number;
    sy: number;
    sz: number;
  }> = [];
  private readonly dummy = new THREE.Object3D();
  private lastDebrisTime = Number.NaN;
  private readonly cloudTex: THREE.DataTexture;
  private readonly ownedGeos: THREE.BufferGeometry[] = [];
  private readonly ownedMats: THREE.Material[] = [];

  constructor(
    citadelMats: CitadelMaterialSystem,
    aerialUniforms: SharedAerialUniforms,
  ) {
    this.group.name = 'NghichThien_Effects';
    this.nearGroup.name = 'Effects_Near';
    this.midGroup.name = 'Effects_Mid';
    this.farGroup.name = 'Effects_Far';
    this.group.add(this.nearGroup, this.midGroup, this.farGroup);

    // ------------------------------------------------------------------ 1. REVERSE WATERFALLS (UPWARD FLOW!)
    const wfGeo = this.buildReverseWaterfallGeometry();
    this.ownedGeos.push(wfGeo);
    this.waterfallMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uSunDir: aerialUniforms.uAerialSunDir,
        uHorizonCol: aerialUniforms.uAerialHorizonColor,
        uSkyExposure: aerialUniforms.uAerialSkyExposure,
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vWorldPos;
        varying vec3 vNormalW;
        uniform float uTime;
        void main() {
          vUv = uv;
          vec3 p = position;
          // Gentle upward billowing wave along the falling-upward sheet
          float sway = sin(uv.y * 8.0 - uTime * 3.2 + position.x * 0.05) * (0.8 + uv.y * 2.2);
          p += normal * sway;
          vec4 wp = modelMatrix * vec4(p, 1.0);
          vWorldPos = wp.xyz;
          vNormalW = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: /* glsl */ `
        precision highp float;
        varying vec2 vUv;
        varying vec3 vWorldPos;
        varying vec3 vNormalW;
        uniform float uTime;
        uniform vec3 uSunDir;
        uniform vec3 uHorizonCol;
        uniform float uSkyExposure;

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }
        float vnoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
            mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }

        void main() {
          // Scroll v NEGATIVELY so foam streaks travel visibly UPWARD (uv.y = 0 at cliff base -> 1 at sky top)!
          vec2 uvFast = vec2(vUv.x * 5.0, vUv.y * 4.2 - uTime * 0.92);
          vec2 uvSlow = vec2(vUv.x * 9.0 + 1.7, vUv.y * 7.5 - uTime * 1.48);
          float n1 = vnoise(uvFast);
          float n2 = vnoise(uvSlow);
          float streaks = smoothstep(0.28, 0.82, n1 * 0.62 + n2 * 0.48);
          float core = smoothstep(0.0, 0.22, vUv.x) * smoothstep(1.0, 0.78, vUv.x);
          // Soft fade at cliff emergence (bottom) and misty evaporation (top)
          float vFade = smoothstep(0.0, 0.14, vUv.y) * smoothstep(1.0, 0.72, vUv.y);
          // Bright luminous water + rising ethereal cyan-white foam
          vec3 waterBase = mix(vec3(0.45, 0.78, 0.96), vec3(0.92, 0.98, 1.0), streaks);
          float sunLit = 0.65 + 0.35 * max(dot(normalize(vNormalW), normalize(uSunDir)), 0.0);
          vec3 col = waterBase * sunLit + uHorizonCol * uSkyExposure * 0.16;
          // Extra sparkling crest near top evaporation zone
          col += vec3(0.45, 0.85, 1.0) * smoothstep(0.55, 0.95, vUv.y) * streaks * 0.35;
          float alpha = core * vFade * (0.34 + 0.56 * streaks);
          if (alpha < 0.02) discard;
          gl_FragColor = vec4(col, alpha);
        }`,
    });
    this.ownedMats.push(this.waterfallMat);
    const wfMesh = new THREE.Mesh(wfGeo, this.waterfallMat);
    wfMesh.name = 'ReverseWaterfalls';
    wfMesh.frustumCulled = false;
    wfMesh.renderOrder = 3;
    this.nearGroup.add(wfMesh);

    // Upward-rising luminous mist/spray droplets along the 5 waterfalls (1 Points draw call!)
    const { geo: mistGeo, mat: mistMat } = this.buildRisingMistParticles();
    this.ownedGeos.push(mistGeo);
    this.ownedMats.push(mistMat);
    this.mistRiseMat = mistMat;
    const mistPoints = new THREE.Points(mistGeo, mistMat);
    mistPoints.name = 'ReverseWaterfallSpray';
    mistPoints.frustumCulled = false;
    mistPoints.renderOrder = 4;
    this.nearGroup.add(mistPoints);

    // ------------------------------------------------------------------ 2. ORBITING ROCK DEBRIS (1 InstancedMesh)
    const debrisGeo = this.buildDebrisRockGeometry();
    this.ownedGeos.push(debrisGeo);
    const debrisCount = 64;
    this.debrisMesh = new THREE.InstancedMesh(debrisGeo, citadelMats.rockDebrisMaterial, debrisCount);
    this.debrisMesh.name = 'OrbitingRockDebris';
    this.debrisMesh.castShadow = false;
    this.debrisMesh.receiveShadow = true;
    this.debrisMesh.frustumCulled = false;
    this.initDebrisOrbits(debrisCount);
    this.updateDebrisMatrices(0);
    this.midGroup.add(this.debrisMesh);

    // ------------------------------------------------------------------ 3. GLOWING ARCANE RUNE RINGS
    const mkRuneMat = (opacity: number, isFar: boolean): THREE.ShaderMaterial => new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uTex: { value: citadelMats.runeTex },
        uTime: { value: 0 },
        uOpacity: { value: opacity },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying float vCamDist;
        void main() {
          vUv = uv;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vCamDist = distance(cameraPosition, wp.xyz);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform sampler2D uTex;
        uniform float uTime;
        uniform float uOpacity;
        varying vec2 vUv;
        varying float vCamDist;
        void main() {
          vec4 s = texture2D(uTex, vUv);
          if (s.a < 0.02) discard;
          float pulse = 0.88 + 0.18 * sin(uTime * 1.45);
          // Gentle distance attenuation so far runes read subtly without blowing out the imposter
          float distFade = ${isFar ? '1.0 - smoothstep(4200.0, 9600.0, vCamDist)' : '1.0 - smoothstep(1800.0, 3200.0, vCamDist)'};
          vec3 col = s.rgb * (1.25 * pulse);
          float a = s.a * uOpacity * distFade;
          if (a < 0.01) discard;
          gl_FragColor = vec4(col * a, a);
        }`,
    });
    this.runeNearMat = mkRuneMat(0.46, false);
    this.runeFarMat = mkRuneMat(0.42, true);
    this.ownedMats.push(this.runeNearMat, this.runeFarMat);

    const outerRingGeo = new THREE.PlaneGeometry(540, 540);
    outerRingGeo.rotateX(-Math.PI * 0.5);
    const innerRingGeo = new THREE.PlaneGeometry(330, 330);
    innerRingGeo.rotateX(-Math.PI * 0.5);
    const spireHaloGeo = new THREE.PlaneGeometry(98, 98);
    spireHaloGeo.rotateX(-Math.PI * 0.5);
    this.ownedGeos.push(outerRingGeo, innerRingGeo, spireHaloGeo);

    // Outer arcane ring stays in `farGroup` so distant runes remain luminous even on the non-emissive imposter!
    this.runeOuterMesh = new THREE.Mesh(outerRingGeo, this.runeFarMat);
    this.runeOuterMesh.position.set(-8, -82, -16);
    this.runeOuterMesh.rotation.z = 0.05;
    this.runeOuterMesh.name = 'NghichThien_RuneRing_Outer';
    this.runeOuterMesh.renderOrder = 5;
    this.farGroup.add(this.runeOuterMesh);

    this.runeInnerMesh = new THREE.Mesh(innerRingGeo, this.runeNearMat);
    this.runeInnerMesh.position.set(-10, -172, -36);
    this.runeInnerMesh.rotation.x = -0.06;
    this.runeInnerMesh.name = 'NghichThien_RuneRing_Inner';
    this.runeInnerMesh.renderOrder = 5;
    this.nearGroup.add(this.runeInnerMesh);

    this.runeSpireMesh = new THREE.Mesh(spireHaloGeo, this.runeNearMat);
    this.runeSpireMesh.position.set(-6, 238, -84);
    this.runeSpireMesh.name = 'NghichThien_RuneRing_Spire';
    this.runeSpireMesh.renderOrder = 5;
    this.nearGroup.add(this.runeSpireMesh);

    // ------------------------------------------------------------------ 4. STONE CHAINS TO SATELLITE SHARDS (2 draw calls)
    const { stoneGeo, metalGeo } = this.buildStoneChainsGeometry();
    this.ownedGeos.push(stoneGeo, metalGeo);
    const chainStone = new THREE.Mesh(stoneGeo, citadelMats.chainStoneMaterial);
    chainStone.name = 'SatelliteChains_Stone';
    chainStone.castShadow = false;
    chainStone.receiveShadow = true;
    const chainMetal = new THREE.Mesh(metalGeo, citadelMats.chainMetalMaterial);
    chainMetal.name = 'SatelliteChains_Metal';
    chainMetal.castShadow = false;
    chainMetal.receiveShadow = true;
    this.nearGroup.add(chainStone, chainMetal);

    // ------------------------------------------------------------------ 5. UNDER-BELLY CLOUD / MIST RING (1 draw call)
    this.cloudTex = this.generateCloudPuffTexture();
    const cloudQuad = new THREE.PlaneGeometry(1, 1);
    this.ownedGeos.push(cloudQuad);
    this.cloudMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uCloudTex: { value: this.cloudTex },
        uTime: { value: 0 },
        uSunDir: aerialUniforms.uAerialSunDir,
        uHorizonCol: aerialUniforms.uAerialHorizonColor,
        uZenithCol: aerialUniforms.uAerialZenithColor,
        uSunGlowCol: aerialUniforms.uAerialSunGlowColor,
        uSkyExposure: aerialUniforms.uAerialSkyExposure,
      },
      vertexShader: /* glsl */ `
        attribute vec4 aCloudParams; // (angle, radius, yOff, scale)
        uniform float uTime;
        varying vec2 vUv;
        varying float vCamFade;
        varying float vShade;
        void main() {
          vUv = uv;
          float ang = aCloudParams.x + uTime * (0.008 + fract(aCloudParams.x * 7.3) * 0.006);
          float rad = aCloudParams.y;
          vec3 localCenter = vec3(cos(ang) * rad, aCloudParams.z + sin(uTime * 0.35 + aCloudParams.x * 3.0) * 6.0, sin(ang) * rad);
          vec4 worldCenter = modelMatrix * vec4(localCenter, 1.0);

          // Camera-facing billboard in world space (keeps puffs soft from ground, side AND above!)
          vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
          vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
          float sx = aCloudParams.w * 2.15;
          float sy = aCloudParams.w * 0.95;
          vec3 wp = worldCenter.xyz + (camRight * position.x * sx + camUp * position.y * sy);

          float d = distance(cameraPosition, worldCenter.xyz);
          // Fade softly when player is walking right inside the cloud ring (eliminates near overdraw)
          vCamFade = smoothstep(240.0, 460.0, d) * (1.0 - smoothstep(6800.0, 9800.0, d));
          vShade = clamp(0.45 + 0.55 * position.y + 0.15 * sin(aCloudParams.x * 2.0), 0.0, 1.0);
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform sampler2D uCloudTex;
        uniform vec3 uSunDir;
        uniform vec3 uHorizonCol;
        uniform vec3 uZenithCol;
        uniform vec3 uSunGlowCol;
        uniform float uSkyExposure;
        varying vec2 vUv;
        varying float vCamFade;
        varying float vShade;
        void main() {
          vec4 s = texture2D(uCloudTex, vUv);
          float a = s.a * 0.34 * vCamFade;
          if (a < 0.01) discard;
          // Bright sunlit cream-white top, cool sky-blue shadowed belly (matches upf78ydl55l51.jpg!)
          vec3 shadowCol = mix(uZenithCol, uHorizonCol, 0.55) * uSkyExposure * 0.85;
          vec3 litCol = mix(vec3(0.95, 0.96, 0.99), uSunGlowCol * 1.15, 0.24) * clamp(uSkyExposure, 0.85, 1.35);
          vec3 col = mix(shadowCol, litCol, clamp(vShade * 0.75 + s.r * 0.25, 0.0, 1.0));
          gl_FragColor = vec4(col, a);
        }`,
    });
    this.ownedMats.push(this.cloudMat);

    const cloudCount = 42;
    const cloudInst = new THREE.InstancedMesh(cloudQuad, this.cloudMat, cloudCount);
    cloudInst.name = 'UnderBellyCloudRing';
    cloudInst.frustumCulled = false;
    cloudInst.renderOrder = 2;
    const cloudParams = new Float32Array(cloudCount * 4);
    const cRng = new SeededRNG(70793);
    const idMat = new THREE.Matrix4();
    for (let i = 0; i < cloudCount; i++) {
      const ang = (i / cloudCount) * Math.PI * 2 + cRng.range(-0.14, 0.14);
      const inner = i % 3 === 0;
      const rad = inner ? cRng.range(165, 235) : cRng.range(245, 365);
      const yOff = inner ? cRng.range(-138, -72) : cRng.range(-96, -24);
      const scale = inner ? cRng.range(125, 195) : cRng.range(140, 230);
      cloudParams[i * 4] = ang;
      cloudParams[i * 4 + 1] = rad;
      cloudParams[i * 4 + 2] = yOff;
      cloudParams[i * 4 + 3] = scale;
      cloudInst.setMatrixAt(i, idMat);
    }
    cloudQuad.setAttribute('aCloudParams', new THREE.InstancedBufferAttribute(cloudParams, 4));
    cloudInst.instanceMatrix.needsUpdate = true;
    this.farGroup.add(cloudInst);
  }

  /** Switches active effect complexity to match the landmark streamer's current LOD level. */
  setLodLevel(level: number, lodCount: number): void {
    // level: 0 = LOD0, 1 = LOD1, 2 = LOD2, 3 = imposter, -1 = hidden
    const visible = level >= 0;
    this.group.visible = visible;
    if (!visible) return;
    this.nearGroup.visible = level <= 1;
    this.midGroup.visible = level <= lodCount - 1;
    this.farGroup.visible = true;
  }

  update(worldTimeSeconds: number): void {
    this.waterfallMat.uniforms.uTime.value = worldTimeSeconds;
    this.mistRiseMat.uniforms.uTime.value = worldTimeSeconds;
    this.cloudMat.uniforms.uTime.value = worldTimeSeconds;
    this.runeNearMat.uniforms.uTime.value = worldTimeSeconds;
    this.runeFarMat.uniforms.uTime.value = worldTimeSeconds;
    if (this.midGroup.visible && worldTimeSeconds !== this.lastDebrisTime) {
      this.updateDebrisMatrices(worldTimeSeconds);
      this.lastDebrisTime = worldTimeSeconds;
    }

    // Counter-rotating arcane rings (purely deterministic from worldTimeSeconds!)
    this.runeOuterMesh.rotation.y = worldTimeSeconds * 0.045;
    this.runeInnerMesh.rotation.y = -worldTimeSeconds * 0.072;
    this.runeSpireMesh.rotation.y = worldTimeSeconds * 0.11;
  }

  // ------------------------------------------------------------------ geometry builders

  private buildReverseWaterfallGeometry(): THREE.BufferGeometry {
    const pos: number[] = [];
    const norm: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    const segY = 18;
    const segX = 4;

    for (const wf of CITADEL_REVERSE_WATERFALLS) {
      const lenDir = Math.hypot(wf.dirX, wf.dirZ) || 1;
      const dx = wf.dirX / lenDir;
      const dz = wf.dirZ / lenDir;
      // Tangent perpendicular to outward direction
      const tx = -dz;
      const tz = dx;
      const baseV = pos.length / 3;

      for (let iy = 0; iy <= segY; iy++) {
        const fy = iy / segY; // 0 = bottom cliff grotto, 1 = sky dispersion peak
        const y = wf.base.y + fy * wf.height;
        // Graceful S-curve arching slightly outward past the rim as water lifts upward
        const archOut = Math.sin(fy * Math.PI * 0.85) * 16 + fy * fy * 14;
        const wHere = wf.width * (0.72 + 0.55 * fy);
        for (let ix = 0; ix <= segX; ix++) {
          const fx = ix / segX; // 0..1 across ribbon
          const across = (fx - 0.5) * wHere;
          // Gentle curved channel cross-section
          const curveOut = Math.cos((fx - 0.5) * Math.PI) * 2.8;
          const x = wf.base.x + dx * (archOut + curveOut) + tx * across;
          const z = wf.base.z + dz * (archOut + curveOut) + tz * across;
          pos.push(x, y, z);
          norm.push(dx, 0.15, dz);
          uv.push(fx, fy);
        }
      }
      const stride = segX + 1;
      for (let iy = 0; iy < segY; iy++) {
        for (let ix = 0; ix < segX; ix++) {
          const a = baseV + iy * stride + ix;
          const b = a + 1;
          const c = a + stride + 1;
          const d = a + stride;
          idx.push(a, b, c, a, c, d);
        }
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    return geo;
  }

  private buildRisingMistParticles(): { geo: THREE.BufferGeometry; mat: THREE.ShaderMaterial } {
    const rng = new SeededRNG(77351);
    const perFall = 48;
    const total = CITADEL_REVERSE_WATERFALLS.length * perFall;
    const basePos = new Float32Array(total * 3);
    const dirRise = new Float32Array(total * 3); // (dx, height, dz)
    const phaseSize = new Float32Array(total * 2); // (phase 0..1, size m)

    let k = 0;
    for (const wf of CITADEL_REVERSE_WATERFALLS) {
      const l = Math.hypot(wf.dirX, wf.dirZ) || 1;
      const dx = wf.dirX / l;
      const dz = wf.dirZ / l;
      const tx = -dz;
      const tz = dx;
      for (let i = 0; i < perFall; i++) {
        const across = rng.range(-wf.width * 0.65, wf.width * 0.65);
        basePos[k * 3] = wf.base.x + tx * across + dx * rng.range(0, 6);
        basePos[k * 3 + 1] = wf.base.y;
        basePos[k * 3 + 2] = wf.base.z + tz * across + dz * rng.range(0, 6);
        dirRise[k * 3] = dx;
        dirRise[k * 3 + 1] = wf.height * rng.range(0.92, 1.25);
        dirRise[k * 3 + 2] = dz;
        phaseSize[k * 2] = rng.next();
        phaseSize[k * 2 + 1] = rng.range(5.5, 14.0);
        k++;
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(basePos, 3));
    geo.setAttribute('aDirRise', new THREE.BufferAttribute(dirRise, 3));
    geo.setAttribute('aPhaseSize', new THREE.BufferAttribute(phaseSize, 2));

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 } },
      vertexShader: /* glsl */ `
        attribute vec3 aDirRise;
        attribute vec2 aPhaseSize;
        uniform float uTime;
        varying float vLife;
        void main() {
          // Cycle smoothly UPWARD from 0 (cliff base) to 1 (sky mist)
          float life = fract(aPhaseSize.x + uTime * 0.14);
          vLife = life;
          float archOut = sin(life * 3.14159 * 0.85) * 18.0 + life * life * 20.0;
          vec3 p = position + vec3(aDirRise.x * archOut, life * aDirRise.y, aDirRise.z * archOut);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          float sz = aPhaseSize.y * (0.65 + 0.95 * life);
          gl_PointSize = clamp(sz * (520.0 / max(-mv.z, 1.0)), 1.5, 42.0);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        precision highp float;
        varying float vLife;
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          float r2 = dot(c, c);
          if (r2 > 0.25) discard;
          float soft = exp(-r2 * 14.0);
          float fade = smoothstep(0.0, 0.18, vLife) * smoothstep(1.0, 0.58, vLife);
          vec3 col = mix(vec3(0.55, 0.88, 1.0), vec3(0.95, 0.99, 1.0), vLife);
          float a = soft * fade * 0.42;
          gl_FragColor = vec4(col * a, a);
        }`,
    });

    return { geo, mat };
  }

  private buildDebrisRockGeometry(): THREE.BufferGeometry {
    // Low-poly angular cleaved rock boulder (1-subdivision icosahedron with sharp faceted displacement)
    const raw = new THREE.IcosahedronGeometry(1.0, 1);
    const nonIdx = raw.toNonIndexed();
    raw.dispose();
    const pos = nonIdx.attributes.position as THREE.BufferAttribute;
    const cols = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const n = 0.72 + 0.46 * Math.abs(Math.sin(x * 3.7 + y * 2.3) * Math.cos(z * 4.1 - y * 1.9));
      const sx = x * n * 1.15;
      const sy = y * n * 0.78;
      const sz = z * n * 1.05;
      pos.setXYZ(i, sx, sy, sz);
      const s = 0.74 + 0.30 * (y * 0.5 + 0.5);
      cols[i * 3] = s * 1.04;
      cols[i * 3 + 1] = s * 0.95;
      cols[i * 3 + 2] = s * 0.86;
    }
    nonIdx.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    nonIdx.computeVertexNormals();
    return nonIdx;
  }

  private initDebrisOrbits(count: number): void {
    const rng = new SeededRNG(77099);
    for (let i = 0; i < count; i++) {
      const s = i < 12 ? rng.range(8.5, 16.5) : rng.range(3.2, 8.2);
      this.debrisOrbits.push({
        ang0: (i / count) * Math.PI * 2 + rng.range(-0.18, 0.18),
        radius: rng.range(265, 435),
        speed: (i % 5 === 0 ? -1 : 1) * rng.range(0.018, 0.048),
        yOff: rng.range(-195, 55),
        bobAmp: rng.range(4.0, 12.0),
        rx: rng.range(0, 6.28),
        ry: rng.range(0, 6.28),
        rz: rng.range(0, 6.28),
        sx: s * rng.range(0.75, 1.35),
        sy: s * rng.range(0.65, 1.25),
        sz: s * rng.range(0.75, 1.35),
      });
    }
  }

  private updateDebrisMatrices(t: number): void {
    const d = this.dummy;
    for (let i = 0; i < this.debrisOrbits.length; i++) {
      const o = this.debrisOrbits[i];
      const ang = o.ang0 + t * o.speed;
      d.position.set(
        Math.cos(ang) * o.radius,
        o.yOff + Math.sin(t * 0.45 + o.ang0 * 5.0) * o.bobAmp,
        Math.sin(ang) * o.radius,
      );
      d.rotation.set(o.rx + t * o.speed * 1.4, o.ry + t * o.speed * 3.1, o.rz);
      d.scale.set(o.sx, o.sy, o.sz);
      d.updateMatrix();
      this.debrisMesh.setMatrixAt(i, d.matrix);
    }
    this.debrisMesh.instanceMatrix.needsUpdate = true;
  }

  /** Builds merged catenary stone-link chains & aged-iron anchor shackles linking the 5 major satellites. */
  private buildStoneChainsGeometry(): { stoneGeo: THREE.BufferGeometry; metalGeo: THREE.BufferGeometry } {
    const sPos: number[] = [];
    const sNorm: number[] = [];
    const sIdx: number[] = [];
    const mPos: number[] = [];
    const mNorm: number[] = [];
    const mIdx: number[] = [];

    const appendBox = (
      dstPos: number[], dstNorm: number[], dstIdx: number[],
      center: THREE.Vector3,
      quat: THREE.Quaternion,
      hx: number, hy: number, hz: number,
    ) => {
      const faces: readonly [readonly [number, number, number], readonly [readonly [number, number, number], readonly [number, number, number], readonly [number, number, number], readonly [number, number, number]]][] = [
        [[1, 0, 0], [[hx, -hy, -hz], [hx, hy, -hz], [hx, hy, hz], [hx, -hy, hz]]],
        [[-1, 0, 0], [[-hx, -hy, hz], [-hx, hy, hz], [-hx, hy, -hz], [-hx, -hy, -hz]]],
        [[0, 1, 0], [[-hx, hy, -hz], [-hx, hy, hz], [hx, hy, hz], [hx, hy, -hz]]],
        [[0, -1, 0], [[-hx, -hy, hz], [-hx, -hy, -hz], [hx, -hy, -hz], [hx, -hy, hz]]],
        [[0, 0, 1], [[-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz]]],
        [[0, 0, -1], [[hx, -hy, -hz], [-hx, -hy, -hz], [-hx, hy, -hz], [hx, hy, -hz]]],
      ];
      const v = new THREE.Vector3();
      const n = new THREE.Vector3();
      for (const [fn, corners] of faces) {
        const base = dstPos.length / 3;
        n.set(fn[0], fn[1], fn[2]).applyQuaternion(quat).normalize();
        for (const c of corners) {
          v.set(c[0], c[1], c[2]).applyQuaternion(quat).add(center);
          dstPos.push(v.x, v.y, v.z);
          dstNorm.push(n.x, n.y, n.z);
        }
        dstIdx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
    };

    const up = new THREE.Vector3(0, 1, 0);
    const pA = new THREE.Vector3();
    const pB = new THREE.Vector3();
    const pt = new THREE.Vector3();
    const nextPt = new THREE.Vector3();
    const tang = new THREE.Vector3();
    const side = new THREE.Vector3();
    const binorm = new THREE.Vector3();
    const mat4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const qTwist = new THREE.Quaternion();
    const qFinal = new THREE.Quaternion();
    const linkCenter = new THREE.Vector3();

    for (const ch of CITADEL_CHAIN_ANCHORS) {
      pA.set(ch.cliff.x, ch.cliff.y, ch.cliff.z);
      pB.set(ch.shard.x, ch.shard.y, ch.shard.z);
      const span = pA.distanceTo(pB);
      const links = Math.max(10, Math.round(span / 8.5));

      const evalCat = (t: number, out: THREE.Vector3) => {
        out.lerpVectors(pA, pB, t);
        out.y -= Math.sin(t * Math.PI) * ch.sag;
      };

      for (let i = 0; i <= links; i++) {
        const t = i / links;
        evalCat(t, pt);
        evalCat(Math.min(1, t + 0.02), nextPt);
        if (i === links) {
          evalCat(Math.max(0, t - 0.02), pt);
          evalCat(1, nextPt);
        }
        tang.subVectors(nextPt, pt).normalize();
        side.crossVectors(up, tang);
        if (side.lengthSq() < 1e-4) side.set(1, 0, 0);
        else side.normalize();
        binorm.crossVectors(tang, side).normalize();
        mat4.makeBasis(side, binorm, tang);
        q.setFromRotationMatrix(mat4);

        if (i === 0 || i === links) {
          // Heavy forged iron anchor shackle block at cliff & satellite ends
          appendBox(mPos, mNorm, mIdx, i === 0 ? pA : pB, q, 3.6, 3.6, 4.4);
          continue;
        }

        // Alternating 90-deg interlocking carved stone chain links (4 rectangular bars forming an open link)
        qTwist.setFromAxisAngle(tang, (i & 1) === 0 ? 0 : Math.PI * 0.5);
        qFinal.multiplyQuaternions(qTwist, q);
        const linkLen = 4.9;
        const linkW = 2.6;
        const bar = 0.82;
        const targetP = (i % 4 === 0) ? mPos : sPos;
        const targetN = (i % 4 === 0) ? mNorm : sNorm;
        const targetI = (i % 4 === 0) ? mIdx : sIdx;

        for (const sx of [-1, 1] as const) {
          linkCenter.set(sx * linkW, 0, 0).applyQuaternion(qFinal).add(pt);
          appendBox(targetP, targetN, targetI, linkCenter, qFinal, bar, bar, linkLen);
        }
        for (const sz of [-1, 1] as const) {
          linkCenter.set(0, 0, sz * (linkLen - bar)).applyQuaternion(qFinal).add(pt);
          appendBox(targetP, targetN, targetI, linkCenter, qFinal, linkW + bar, bar, bar);
        }
      }
    }

    const toGeo = (p: number[], n: number[], ix: number[]): THREE.BufferGeometry => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
      g.setIndex(ix);
      return g;
    };
    return { stoneGeo: toGeo(sPos, sNorm, sIdx), metalGeo: toGeo(mPos, mNorm, mIdx) };
  }

  /** Generates a soft multi-lobed procedural cumulus cloud puff alpha/shade texture (256x256). */
  private generateCloudPuffTexture(): THREE.DataTexture {
    const S = 256;
    const data = new Uint8Array(S * S * 4);
    const lobes: readonly [number, number, number, number][] = [
      [0.0, 0.04, 0.36, 1.0],
      [-0.28, -0.04, 0.28, 0.85],
      [0.29, -0.02, 0.27, 0.85],
      [-0.14, 0.16, 0.24, 0.92],
      [0.16, 0.14, 0.25, 0.90],
      [-0.42, -0.10, 0.20, 0.65],
      [0.42, -0.10, 0.20, 0.65],
    ];
    for (let y = 0; y < S; y++) {
      const ny = (y / (S - 1)) * 2 - 1;
      for (let x = 0; x < S; x++) {
        const nx = (x / (S - 1)) * 2 - 1;
        let density = 0;
        for (const [lx, ly, lr, lw] of lobes) {
          const d = Math.hypot((nx - lx) / (lr * 1.18), (ny - ly) / lr);
          if (d < 1.0) {
            const w = 1 - d * d;
            density = Math.max(density, w * w * lw);
          }
        }
        // Subtle billowing wispy fbm breakup
        const wisp = 0.84 + 0.16 * Math.sin(nx * 11.3 + ny * 7.1) * Math.cos(ny * 9.7 - nx * 5.3);
        const edgeFade = Math.max(0, 1 - Math.hypot(nx * 0.96, ny * 1.05));
        const a = Math.max(0, Math.min(1, density * wisp * Math.min(1, edgeFade * 2.2)));
        const topLit = Math.max(0, Math.min(1, 0.55 + ny * 0.45));
        const o = (y * S + x) * 4;
        const c = Math.round(topLit * 255);
        data[o] = c;
        data[o + 1] = c;
        data[o + 2] = c;
        data[o + 3] = Math.round(a * 255);
      }
    }
    const tex = new THREE.DataTexture(data, S, S, THREE.RGBAFormat, THREE.UnsignedByteType);
    tex.name = 'CitadelCloudPuff';
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = true;
    tex.needsUpdate = true;
    return tex;
  }

  dispose(): void {
    for (const g of this.ownedGeos) g.dispose();
    for (const m of this.ownedMats) m.dispose();
    this.cloudTex.dispose();
  }
}
