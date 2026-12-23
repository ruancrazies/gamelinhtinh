/**
 * Central quality tier manager (`low` / `medium` / `high`).
 *
 * Each tier meaningfully differentiates render scale, shadow cascades, cloud layers,
 * PMREM IBL resolution, far-horizon radius, AND every Phase 2B optical/contact effect
 * (`gtao`, `rim`, `bloom`, `smaa`, `dof`, `grainVignette`, `lightSpillMaxLights`).
 */

export type QualityTier = 'low' | 'medium' | 'high';

export interface QualityProfile {
  readonly tier: QualityTier;
  readonly dprCap: number;
  readonly renderScale: number;
  readonly useComposer: boolean;
  readonly gtaoEnabled: boolean;
  readonly gtaoDirs: number;
  readonly gtaoSteps: number;
  readonly gtaoMaxDist: number;
  readonly rimEnabled: boolean;
  readonly lightSpillMaxLights: number;
  readonly bloomEnabled: boolean;
  readonly bloomStrength: number;
  readonly bloomRadius: number;
  readonly bloomThreshold: number;
  readonly dofEnabled: boolean;
  readonly smaaEnabled: boolean;
  readonly grainVignetteEnabled: boolean;
  readonly shadowCascades: 1 | 2 | 3;
  readonly shadowMapSize: number;
  readonly shadowMaxFar: number;
  readonly cloudOctaves: number;
  readonly cloudLayers: 1 | 2 | 3;
  readonly iblSize: number;
  readonly farHorizonMaxDist: number;
  readonly farHorizonRings: number;
  readonly landmarkCullDist: number;
}

export const QUALITY_PROFILES: Record<QualityTier, QualityProfile> = {
  low: {
    tier: 'low',
    dprCap: 1.0,
    renderScale: 0.85,
    useComposer: false,
    gtaoEnabled: false,
    gtaoDirs: 0,
    gtaoSteps: 0,
    gtaoMaxDist: 0,
    rimEnabled: false,
    lightSpillMaxLights: 0,
    bloomEnabled: false,
    bloomStrength: 0,
    bloomRadius: 0,
    bloomThreshold: 1.5,
    dofEnabled: false,
    smaaEnabled: false,
    grainVignetteEnabled: false,
    shadowCascades: 1,
    shadowMapSize: 1024,
    shadowMaxFar: 180,
    cloudOctaves: 2,
    cloudLayers: 1,
    iblSize: 64,
    farHorizonMaxDist: 9500,
    farHorizonRings: 20,
    landmarkCullDist: 2300,
  },
  medium: {
    tier: 'medium',
    dprCap: 1.0,
    renderScale: 1.0,
    useComposer: true,
    gtaoEnabled: true,
    gtaoDirs: 2,
    gtaoSteps: 3,
    gtaoMaxDist: 260,
    rimEnabled: true,
    lightSpillMaxLights: 3,
    bloomEnabled: true,
    bloomStrength: 0.24,
    bloomRadius: 0.5,
    bloomThreshold: 1.06,
    dofEnabled: false,
    smaaEnabled: true,
    grainVignetteEnabled: true,
    shadowCascades: 2,
    shadowMapSize: 1024,
    shadowMaxFar: 340,
    cloudOctaves: 3,
    cloudLayers: 2,
    iblSize: 128,
    farHorizonMaxDist: 15000,
    farHorizonRings: 32,
    landmarkCullDist: 2550,
  },
  high: {
    tier: 'high',
    dprCap: 1.5,
    renderScale: 1.0,
    useComposer: true,
    gtaoEnabled: true,
    gtaoDirs: 3,
    gtaoSteps: 4,
    gtaoMaxDist: 420,
    rimEnabled: true,
    lightSpillMaxLights: 5,
    bloomEnabled: true,
    bloomStrength: 0.3,
    bloomRadius: 0.58,
    bloomThreshold: 1.04,
    dofEnabled: true,
    smaaEnabled: true,
    grainVignetteEnabled: true,
    shadowCascades: 3,
    shadowMapSize: 2048,
    shadowMaxFar: 750,
    cloudOctaves: 5,
    cloudLayers: 3,
    iblSize: 256,
    farHorizonMaxDist: 21500,
    farHorizonRings: 44,
    landmarkCullDist: 2650,
  },
};

export type QualityListener = (profile: QualityProfile) => void;

export class QualityManager {
  private _tier: QualityTier;
  private readonly listeners = new Set<QualityListener>();

  constructor(initialTier: QualityTier = 'medium') {
    this._tier = initialTier;
  }

  public get tier(): QualityTier {
    return this._tier;
  }

  public get profile(): QualityProfile {
    return QUALITY_PROFILES[this._tier];
  }

  public setTier(tier: QualityTier): boolean {
    if (this._tier === tier) return false;
    this._tier = tier;
    const p = this.profile;
    for (const fn of this.listeners) fn(p);
    return true;
  }

  public onChange(listener: QualityListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
