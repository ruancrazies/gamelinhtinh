/**
 * Phase 2A Single-Sun Cascaded Shadow Map System (Camera-Following CSM).
 *
 * Replaces the legacy Hub-locked `coarseSunLight` and the `distToFocus < 300` shadow cutoff:
 * - Drives 1 (Low), 2 (Medium), or 3 (High) camera-frustum-aligned directional shadow cascades
 *   sharing the single authoritative `sunDir` from `SkyAtmosphere`.
 * - Practical logarithmic cascade splits across `camera.near .. shadowMaxFar` (180 / 420 / 750 m).
 * - World-space texel snapping per cascade eliminates shadow-edge swimming during camera motion.
 * - Per-cascade `normalBias` scaled to world texel width prevents both shadow acne and peter-panning.
 * - Dynamic tight Z depth bounds per cascade maximize 24-bit depth precision.
 */
import * as THREE from 'three';
import { CSMFrustum } from 'three/examples/jsm/csm/CSMFrustum.js';
import type { QualityManager, QualityProfile } from '../core/QualityManager';
import type { SceneMaterialPatcher } from './SceneMaterialPatcher';

const _cameraToLight = new THREE.Matrix4();
const _lightSpaceFrustum = new CSMFrustum({ webGL: true });
const _lightOrient = new THREE.Matrix4();
const _lightOrientInv = new THREE.Matrix4();
const _origin = new THREE.Vector3(0, 0, 0);
const _up = new THREE.Vector3(0, 1, 0);
const _upFallback = new THREE.Vector3(0, 0, 1);
const _bbox = new THREE.Box3();
const _center = new THREE.Vector3();

export class SunCascadeLight {
  public readonly lights: THREE.DirectionalLight[] = [];

  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly patcher: SceneMaterialPatcher;
  private readonly mainFrustum = new CSMFrustum({ webGL: true });

  private frustums: CSMFrustum[] = [];
  private breaks: number[] = [];
  private cascades: 1 | 2 | 3 = 3;
  private shadowMapSize = 2048;
  private maxFar = 750;
  private readonly lightMargin = 280;

  /** Unit vector pointing FROM light TOWARD scene (equals `-sunDir`). */
  private readonly lightDirection = new THREE.Vector3(-0.5, -0.3, 0.8).normalize();
  private readonly sunColor = new THREE.Color(0xffdfa8);
  private sunIntensity = 3.2;

  private lastFov = -1;
  private lastAspect = -1;
  private lastNear = -1;

  constructor(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    qualityManager: QualityManager,
    patcher: SceneMaterialPatcher,
  ) {
    this.scene = scene;
    this.camera = camera;
    this.patcher = patcher;

    this.rebuild(qualityManager.profile);
    qualityManager.onChange((profile) => this.rebuild(profile));
  }

  public setSun(sunDir: THREE.Vector3, colorHex: number, intensity: number): void {
    this.lightDirection.copy(sunDir).normalize().negate();
    this.sunColor.setHex(colorHex);
    this.sunIntensity = intensity;
    for (const light of this.lights) {
      light.color.copy(this.sunColor);
      light.intensity = this.sunIntensity;
    }
  }

  private clearLights(): void {
    for (const light of this.lights) {
      if (light.shadow.map) {
        light.shadow.map.dispose();
        light.shadow.map = null;
      }
      this.scene.remove(light.target);
      this.scene.remove(light);
    }
    this.lights.length = 0;
  }

  private rebuild(profile: QualityProfile): void {
    this.clearLights();
    this.cascades = profile.shadowCascades;
    this.shadowMapSize = profile.shadowMapSize;
    this.maxFar = profile.shadowMaxFar;

    for (let i = 0; i < this.cascades; i++) {
      const light = new THREE.DirectionalLight(this.sunColor, this.sunIntensity);
      light.name = `SunCascade_${i}`;
      light.castShadow = true;
      light.shadow.mapSize.set(this.shadowMapSize, this.shadowMapSize);
      light.shadow.camera.near = 1;
      light.shadow.camera.far = 1600;
      light.shadow.bias = -0.00016 * (1 + i * 0.45);
      light.shadow.normalBias = 0.05;
      light.shadow.radius = 2.0;
      this.scene.add(light);
      this.scene.add(light.target);
      this.lights.push(light);
    }

    this.patcher.setCascadeCount(this.cascades);
    this.updateFrustums();
  }

  private computeBreaks(): void {
    const near = this.camera.near;
    const far = Math.min(this.camera.far, this.maxFar);
    this.breaks.length = 0;

    if (this.cascades === 1) {
      this.breaks.push(1.0);
      return;
    }

    // Practical split (lambda = 0.65) gives dense texels near the viewer and solid reach to maxFar
    const lambda = 0.65;
    for (let i = 1; i < this.cascades; i++) {
      const t = i / this.cascades;
      const logSplit = (near * Math.pow(far / near, t)) / far;
      const uniSplit = (near + (far - near) * t) / far;
      this.breaks.push(THREE.MathUtils.lerp(uniSplit, logSplit, lambda));
    }
    this.breaks.push(1.0);
  }

  /** Far under water the sun throws no shadows worth the three passes; switched without recompiling any shader. */
  public setShadowless(on: boolean, renderer: THREE.WebGLRenderer): void {
    if (on === this.shadowless) return;
    this.shadowless = on;
    for (const l of this.lights) l.shadow.intensity = on ? 0 : 1;
    renderer.shadowMap.autoUpdate = !on;
  }

  private shadowless = false;

  public updateFrustums(): void {
    this.lastFov = this.camera.fov;
    this.lastAspect = this.camera.aspect;
    this.lastNear = this.camera.near;

    this.computeBreaks();
    this.camera.updateProjectionMatrix();

    const far = Math.min(this.camera.far, this.maxFar);
    this.mainFrustum.setFromProjectionMatrix(this.camera.projectionMatrix, far);
    this.frustums.length = 0;
    this.mainFrustum.split(this.breaks, this.frustums);

    for (let i = 0; i < this.frustums.length; i++) {
      const light = this.lights[i];
      const shadowCam = light.shadow.camera;
      const frustum = this.frustums[i];
      const nearVerts = frustum.vertices.near;
      const farVerts = frustum.vertices.far;
      const p1 = farVerts[0];
      const p2 = p1.distanceTo(farVerts[2]) > p1.distanceTo(nearVerts[2]) ? farVerts[2] : nearVerts[2];

      // Slight 12% margin covers smooth cascade overlap band cleanly
      const bbWidth = p1.distanceTo(p2) * 1.12;
      const half = bbWidth * 0.5;
      shadowCam.left = -half;
      shadowCam.right = half;
      shadowCam.top = half;
      shadowCam.bottom = -half;
      shadowCam.updateProjectionMatrix();

      // Scale normalBias proportionally to world texel size so near & far cascades stay free of acne & peter-panning
      const texelSize = bbWidth / this.shadowMapSize;
      light.shadow.normalBias = Math.max(0.04, texelSize * 0.75);
      light.shadow.bias = -0.00014 * (1 + i * 0.45);
    }

    // Update shared shader uniforms (O(1) across all materials)
    const vecs = this.patcher.csmUniforms.CSM_cascades.value;
    while (vecs.length < this.cascades) vecs.push(new THREE.Vector2());
    for (let i = 0; i < this.cascades; i++) {
      vecs[i].set(i === 0 ? 0 : this.breaks[i - 1], this.breaks[i]);
    }
    this.patcher.csmUniforms.cameraNear.value = this.camera.near;
    this.patcher.csmUniforms.shadowFar.value = far;
  }

  public update(): void {
    // Auto-refresh splits if camera FOV/aspect/near changed (e.g. jumpToShot or Play mode)
    if (
      Math.abs(this.camera.fov - this.lastFov) > 0.05 ||
      Math.abs(this.camera.aspect - this.lastAspect) > 0.002 ||
      Math.abs(this.camera.near - this.lastNear) > 0.001
    ) {
      this.updateFrustums();
    }

    this.camera.updateMatrixWorld();

    const up = Math.abs(this.lightDirection.y) > 0.99 ? _upFallback : _up;
    _lightOrient.lookAt(_origin, this.lightDirection, up);
    _lightOrientInv.copy(_lightOrient).invert();
    _cameraToLight.multiplyMatrices(_lightOrientInv, this.camera.matrixWorld);

    for (let i = 0; i < this.frustums.length; i++) {
      const light = this.lights[i];
      const shadowCam = light.shadow.camera;
      const texelW = (shadowCam.right - shadowCam.left) / this.shadowMapSize;
      const texelH = (shadowCam.top - shadowCam.bottom) / this.shadowMapSize;

      this.frustums[i].toSpace(_cameraToLight, _lightSpaceFrustum);
      const nearVerts = _lightSpaceFrustum.vertices.near;
      const farVerts = _lightSpaceFrustum.vertices.far;
      _bbox.makeEmpty();
      for (let j = 0; j < 4; j++) {
        _bbox.expandByPoint(nearVerts[j]);
        _bbox.expandByPoint(farVerts[j]);
      }

      // Dynamic tight Z range per cascade improves shadow depth precision dramatically
      const depthSpan = _bbox.max.z - _bbox.min.z;
      const targetFar = Math.max(400, depthSpan + this.lightMargin + 220);
      if (Math.abs(shadowCam.far - targetFar) > 25) {
        shadowCam.near = 1;
        shadowCam.far = targetFar;
        shadowCam.updateProjectionMatrix();
      }

      _bbox.getCenter(_center);
      _center.z = _bbox.max.z + this.lightMargin;
      // Texel snapping prevents swimming shadow edges when the camera moves
      _center.x = Math.floor(_center.x / texelW) * texelW;
      _center.y = Math.floor(_center.y / texelH) * texelH;
      _center.applyMatrix4(_lightOrient);

      light.position.copy(_center);
      light.target.position.copy(_center).add(this.lightDirection);
      light.target.updateMatrixWorld();
    }
  }

  public dispose(): void {
    this.clearLights();
  }
}
