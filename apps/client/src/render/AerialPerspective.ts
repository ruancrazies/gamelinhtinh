/**
 * Phase 2A Sky-Coupled Exponential Height Fog & Aerial Perspective Controller.
 *
 * Synchronizes the shared `SharedAerialUniforms` in `SceneMaterialPatcher` from
 * `SkyAtmosphere` every frame so:
 * - Terrain, towns, landmarks, vegetation, water, and far-horizon terrain all share
 *   the exact same sky-colored atmospheric scattering equation.
 * - Mountain ranges separate cleanly by distance (valley height mist + high-altitude
 *   Rayleigh/Mie haze) and dissolve smoothly into the horizon sky at 15-21 km.
 * - Underwater viewpoints (e.g. S3 at -58 m) switch cleanly to deep-water absorption
 *   fog instead of applying sunset/noon air haze beneath the ocean surface.
 */
import * as THREE from 'three';
import { SEA_LEVEL } from '@shared/worldTerrain';
import type { SceneMaterialPatcher } from './SceneMaterialPatcher';
import type { SkyAtmosphere } from './SkyAtmosphere';

export class AerialPerspective {
  private readonly patcher: SceneMaterialPatcher;
  private readonly sky: SkyAtmosphere;
  private readonly tmpHorizon = new THREE.Color();
  private readonly tmpAntiHorizon = new THREE.Color();
  private readonly tmpFarCool = new THREE.Color();
  private readonly tmpZenith = new THREE.Color();
  private readonly tmpSunGlow = new THREE.Color();
  private readonly tmpRimColor = new THREE.Color();
  private readonly tmpRimDir = new THREE.Vector3();
  private rimEnabled = true;

  constructor(patcher: SceneMaterialPatcher, sky: SkyAtmosphere) {
    this.patcher = patcher;
    this.sky = sky;
    this.patcher.setAerialEnabled(true);
  }

  public setRimEnabled(enabled: boolean): void {
    this.rimEnabled = enabled;
    this.patcher.aerialUniforms.uRimEnabled.value = enabled ? 1.0 : 0.0;
  }

  private cave = 0;
  private caveDensity = 0;
  private readonly caveColor = new THREE.Color();

  /** Air inside a cave: `dark` 0..1 = how deep inside the camera is. */
  public setCave(dark: number, color: THREE.Color, density: number): void {
    this.cave = dark;
    this.caveDensity = density;
    this.caveColor.copy(color);
  }

  public update(cameraPos: THREE.Vector3): void {
    const u = this.patcher.aerialUniforms;
    const p = this.sky.preset;

    u.uAerialSunDir.value.copy(this.sky.sunDir);

    // Keep distant mountains cool & layered (in twilight, cool violet-lavender instead of muddy brown!)
    const coolWeight = p.id === 'twilight' || p.id === 'dusk' ? 0.78 : 0.48;
    this.tmpHorizon.setHex(p.horizonColor).lerp(this.sky.activeFogColor, coolWeight);
    this.tmpAntiHorizon.setHex(p.antiSunHorizonColor).lerp(this.sky.activeFogColor, Math.min(0.85, coolWeight + 0.08));
    this.tmpFarCool.copy(this.sky.activeFogFarCoolColor);
    this.tmpZenith.setHex(p.zenithColor);
    this.tmpSunGlow.setHex(p.fogSunTint);

    u.uAerialHorizonColor.value.copy(this.tmpHorizon);
    u.uAerialAntiHorizonColor.value.copy(this.tmpAntiHorizon);
    u.uAerialFarCoolColor.value.copy(this.tmpFarCool);
    u.uAerialZenithColor.value.copy(this.tmpZenith);
    u.uAerialSunGlowColor.value.copy(this.tmpSunGlow);

    u.uAerialBaseDensity.value = this.sky.activeFogDensity;
    u.uAerialHeightFalloff.value = this.sky.activeFogHeightFalloff;
    u.uAerialBaseY.value = SEA_LEVEL;
    u.uAerialFarDensity.value = this.sky.activeAerialFarDensity;
    u.uAerialMieStrength.value = p.mieStrength;
    u.uAerialMieScale.value = p.aerialMieScale;
    u.uAerialSkyExposure.value = p.skyExposure;

    // Subtle sky-facing rim light matched to bright horizon/sky glow (buildings, roofs, spires & ridges)
    u.uRimEnabled.value = this.rimEnabled ? 1.0 : 0.0;
    this.tmpRimDir.copy(this.sky.sunDir);
    this.tmpRimDir.y = Math.max(0.24, this.tmpRimDir.y + 0.18);
    this.tmpRimDir.normalize();
    u.uRimDir.value.copy(this.tmpRimDir);
    this.tmpRimColor.setHex(p.horizonColor).lerp(this.tmpSunGlow, 0.35);
    u.uRimColor.value.copy(this.tmpRimColor);
    u.uRimStrength.value =
      p.id === 'twilight' ? 0.24 : p.id === 'dawn' ? 0.26 : p.id === 'sunset' ? 0.22 : p.id === 'dusk' ? 0.16 : 0.14;

    // Underwater transition (S3 at -58 m, or swimming below SEA_LEVEL)
    const underwater = cameraPos.y < SEA_LEVEL - 0.15;
    u.uAerialUnderwater.value = underwater ? 1.0 : 0.0;
    if (underwater) {
      const depth = Math.max(0, SEA_LEVEL - cameraPos.y);
      const depthT = Math.min(1, depth / 90);
      // Shallow sunlit turquoise -> deep twilight pelagic teal-blue
      u.uAerialUnderwaterColor.value
        .setRGB(
          THREE.MathUtils.lerp(0.08, 0.014, depthT),
          THREE.MathUtils.lerp(0.28, 0.082, depthT),
          THREE.MathUtils.lerp(0.42, 0.175, depthT),
        )
        .multiplyScalar(1 - this.sky.nightFactor * 0.65);
      u.uAerialUnderwaterDensity.value = THREE.MathUtils.lerp(0.0085, 0.0115, depthT);
      this.sky.setUnderwater(true, u.uAerialUnderwaterColor.value);
    } else {
      this.sky.setUnderwater(false);
      if (this.cave > 0.3) {
        // same branch of the shader; a negative density stands for the air of a cave
        u.uAerialUnderwater.value = 1;
        u.uAerialUnderwaterColor.value.copy(this.caveColor);
        u.uAerialUnderwaterDensity.value = -Math.max(1e-5, (this.caveDensity * (this.cave - 0.3)) / 0.7);
      }
    }
  }
}
