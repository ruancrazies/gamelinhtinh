/**
 * Single client-side entry point for Combat Feel (hit feedback):
 *   - Presentation-only hit-stop (freezes attacker/target animation & CombatFx; NEVER slows gameplay timers)
 *   - Decaying smooth camera shake (Play mode only; disabled in Orbit/Fly/QA; respects prefers-reduced-motion)
 *   - Per-target bright emissive hit flash (zero material clones, zero per-hit allocations)
 *   - Pooled additive impact sparks (via CombatFx InstancedMesh)
 *   - Subtle red screen-edge vignette flash on player damage taken (`taken`)
 *   - Audio trigger hook (`onHitSound`, currently a no-op placeholder)
 *
 * Pure-logic safe: works cleanly in headless Node.js (`apps/client/scripts/qaCombatFeel.ts`) when `parent` and `fx` are omitted.
 */
import * as THREE from 'three';
import type { QualityTier } from '../core/QualityManager';
import type { Combatant } from './CombatWorld';
import type { CombatFx } from './CombatFx';
import {
  COMBAT_FEEL,
  ELEMENT_SPARK_COLORS,
  HITSTOP_AFFECTS_GAMEPLAY_TIMERS,
  MAX_HITSTOP_MS,
  PHYSICAL_SPARK_COLOR,
  QUALITY_FEEL_PROFILE,
  SCREEN_FLASH_DURATION_S,
  SHAKE_CONFIG,
  type HitFeelKind,
} from './combatFeelConfig';

export { HITSTOP_AFFECTS_GAMEPLAY_TIMERS, MAX_HITSTOP_MS, COMBAT_FEEL, type HitFeelKind };

export interface Vec3Like {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface HitFeelEvent {
  kind: HitFeelKind;
  at: Vec3Like;
  dir?: Vec3Like;
  target?: Combatant | null;
  damage?: number;
  element?: string;
  /** Optional explicit FX color hex (e.g. from SpellPresentation.color). */
  colorHex?: number;
  /** Viewer / player position used for distance falloff (e.g. spell_big). */
  viewerPos?: Vec3Like;
}

export interface CombatFeelOptions {
  /** Master switch (false when URL has `?feel=0`). Default true. */
  enabled?: boolean;
  /** Initial camera shake scale 0..1 (overrides prefers-reduced-motion if passed explicitly). */
  shakeScale?: number;
  /** Initial quality tier. Default 'medium'. */
  qualityTier?: QualityTier;
  /** Optional audio callback hook; defaults to no-op `onHitSound`. */
  onSound?: (kind: HitFeelKind) => void;
}

export interface CombatFeelDebugState {
  enabled: boolean;
  shakeScale: number;
  reducedMotion: boolean;
  qualityTier: QualityTier;
  hitStopRemainingMs: number;
  shakeAmplitude: number;
  activeFlashes: number;
  screenFlashAlpha: number;
  hitStopAffectsGameplayTimers: boolean;
}

interface FlashSlot {
  active: boolean;
  target: Combatant | null;
  age: number;
  duration: number;
  r: number;
  g: number;
  b: number;
}

const MAX_FLASH_SLOTS = 48;

/** Placeholder audio hook — no audio system or assets yet. */
export function onHitSound(_kind: HitFeelKind): void {
  // Intentionally empty until an audio subsystem is added.
}

function detectPrefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

export class CombatFeel {
  private _enabled: boolean;
  private _shakeScale: number;
  private readonly _reducedMotion: boolean;
  private _qualityTier: QualityTier;
  private readonly soundHook: (kind: HitFeelKind) => void;

  // Hit-stop state (presentation only — never affects gameplay timers)
  private hitStopRemaining = 0; // seconds
  private readonly frozenTargets = new Set<Combatant>();

  // Camera shake state
  private shakeAmplitude = 0; // normalized 0..1
  private shakePhase = 0;
  private readonly lastShakeOffset = new THREE.Vector3();
  private lastShakeRoll = 0;
  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3();
  private readonly tmpRollQuat = new THREE.Quaternion();
  private readonly tmpForwardAxis = new THREE.Vector3(0, 0, -1);

  // Target emissive hit-flash pool (zero allocations per hit)
  private readonly flashSlots: FlashSlot[] = [];
  private readonly tmpColor = new THREE.Color();
  private readonly whiteColor = new THREE.Color(0xffffff);

  // Persistent DOM vignette overlay for `taken` (created once, zero per-hit allocations)
  private readonly screenFlashEl: HTMLDivElement | null = null;
  private screenFlashTime = 0;
  private screenFlashPeak = 0;

  constructor(
    parent?: HTMLElement | null,
    private readonly fx?: CombatFx | null,
    opts: CombatFeelOptions = {},
  ) {
    this._enabled = opts.enabled ?? true;
    this._reducedMotion = detectPrefersReducedMotion();
    this._shakeScale = opts.shakeScale !== undefined
      ? THREE.MathUtils.clamp(opts.shakeScale, 0, 1)
      : this._reducedMotion ? 0 : 1;
    this._qualityTier = opts.qualityTier ?? 'medium';
    this.soundHook = opts.onSound ?? onHitSound;

    for (let i = 0; i < MAX_FLASH_SLOTS; i++) {
      this.flashSlots.push({ active: false, target: null, age: 0, duration: 0.07, r: 1, g: 1, b: 1 });
    }

    if (parent && typeof document !== 'undefined') {
      const el = document.createElement('div');
      el.style.cssText =
        'position:fixed;inset:0;pointer-events:none;z-index:16;opacity:0;' +
        'box-shadow:inset 0 0 72px 22px rgba(215,34,34,0.92);will-change:opacity;';
      parent.appendChild(el);
      this.screenFlashEl = el;
    }
  }

  get enabled(): boolean {
    return this._enabled;
  }

  setEnabled(v: boolean): void {
    this._enabled = v;
    if (!v) this.reset();
  }

  get shakeScale(): number {
    return this._shakeScale;
  }

  setShakeScale(v: number): void {
    this._shakeScale = THREE.MathUtils.clamp(Number.isFinite(v) ? v : 0, 0, 1);
    if (this._shakeScale <= 0) this.clearCameraShake();
  }

  get reducedMotion(): boolean {
    return this._reducedMotion;
  }

  get qualityTier(): QualityTier {
    return this._qualityTier;
  }

  setQualityTier(tier: QualityTier): void {
    this._qualityTier = tier;
    if (!QUALITY_FEEL_PROFILE[tier].flashEnabled) {
      this.clearAllTargetFlashes();
    }
    if (!QUALITY_FEEL_PROFILE[tier].screenFlashEnabled) {
      this.clearScreenFlash();
    }
  }

  /** True when target hit-flash should be suppressed (e.g. Low quality tier while CombatFeel is active). */
  get suppressTargetFlash(): boolean {
    return this._enabled && !QUALITY_FEEL_PROFILE[this._qualityTier].flashEnabled;
  }

  /** Remaining presentation hit-stop in seconds. */
  get hitStopSeconds(): number {
    return this._enabled ? this.hitStopRemaining : 0;
  }

  /** Time scale for player presentation animation (0 during hit-stop, 1 normally). */
  get playerAnimScale(): number {
    return this._enabled && this.hitStopRemaining > 0 ? 0 : 1;
  }

  /** Time scale for CombatFx presentation during hit-stop (near-freeze so impact pops). */
  get fxTimeScale(): number {
    return this._enabled && this.hitStopRemaining > 0 ? 0.08 : 1;
  }

  /** True if `target` is currently held in presentation hit-stop. */
  isTargetFrozen(target: Combatant): boolean {
    return this._enabled && this.hitStopRemaining > 0 && this.frozenTargets.has(target);
  }

  /** Current normalized camera shake amplitude (0..1). */
  get currentShakeAmplitude(): number {
    return this._enabled ? this.shakeAmplitude : 0;
  }

  /** Last applied camera shake offset (metres, world space) — useful for QA verification. */
  get currentShakeOffset(): Readonly<THREE.Vector3> {
    return this.lastShakeOffset;
  }

  /** Last applied camera roll (radians). */
  get currentShakeRoll(): number {
    return this.lastShakeRoll;
  }

  /** Single entry point for all combat hit feedback (melee, spells, kills, player damage taken). */
  onHit(event: HitFeelEvent): void {
    if (!this._enabled) return;
    const spec = COMBAT_FEEL[event.kind];
    if (!spec) return;
    const q = QUALITY_FEEL_PROFILE[this._qualityTier];

    // 1. Hit-stop (capped at MAX_HITSTOP_MS; never accumulates infinitely on multi-target hits)
    if (spec.hitStopMs > 0) {
      const currentMs = this.hitStopRemaining * 1000;
      const nextMs = Math.min(MAX_HITSTOP_MS, Math.max(currentMs, spec.hitStopMs));
      this.hitStopRemaining = nextMs / 1000;
      if (event.target) this.frozenTargets.add(event.target);
    }

    // 2. Camera shake (distance falloff if configured; capped to prevent unbounded stacking)
    if (spec.shake > 0 && this._shakeScale > 0) {
      let falloff = 1;
      if (spec.falloffRadius && spec.falloffRadius > 0 && event.viewerPos) {
        const dist = Math.hypot(
          event.at.x - event.viewerPos.x,
          event.at.y - event.viewerPos.y,
          event.at.z - event.viewerPos.z,
        );
        const t = Math.max(0, 1 - dist / spec.falloffRadius);
        falloff = t * t;
      }
      const impulse = spec.shake * falloff * this._shakeScale * q.shakeMultiplier;
      if (impulse > 0) {
        // Take max + tiny blend of concurrent impulse, hard-clamped at 0.35 so multi-hits stay comfortable
        const blended = Math.max(this.shakeAmplitude, impulse) + Math.min(this.shakeAmplitude, impulse) * 0.15;
        this.shakeAmplitude = Math.min(0.35, blended);
      }
    }

    // 3. Target bright emissive hit flash (zero allocation; skipped on Low tier)
    if (q.flashEnabled && spec.flashMs > 0 && event.target) {
      const flashColor = this.resolveFlashColor(event);
      this.triggerTargetFlash(event.target, spec.flashMs / 1000, flashColor);
    }

    // 4. Screen red vignette flash for player damage taken
    if (q.screenFlashEnabled && spec.screenFlashAlpha && spec.screenFlashAlpha > 0) {
      this.screenFlashPeak = Math.max(this.screenFlashPeak, spec.screenFlashAlpha);
      this.screenFlashTime = SCREEN_FLASH_DURATION_S;
    }

    // 5. Pooled impact sparks
    if (this.fx && spec.sparksMax > 0) {
      const rawCount = spec.sparksMin + Math.floor(Math.random() * (spec.sparksMax - spec.sparksMin + 1));
      const count = Math.max(2, Math.round(rawCount * q.sparkScale));
      const sparkColor = this.resolveSparkColor(event);
      const dx = event.dir?.x ?? 0;
      const dy = event.dir?.y ?? 0.3;
      const dz = event.dir?.z ?? 0;
      const sparkScale = event.kind === 'spell_big' || event.kind === 'heavy' || event.kind === 'kill' ? 1.25 : 1.0;
      this.fx.spawnSparks(
        event.at.x,
        event.at.y,
        event.at.z,
        dx,
        dy,
        dz,
        count,
        sparkColor,
        spec.sparkLifeMin,
        spec.sparkLifeMax,
        sparkScale,
      );
    }

    // 6. Audio placeholder hook
    this.soundHook(event.kind);
  }

  /**
   * Advances hit-stop, target flashes, screen flash, and applies decaying camera shake.
   * Call AFTER `player.updateCamera(camera)` so shake is layered on top without accumulating drift.
   * Pass `allowCameraShake = false` in Orbit/Fly modes and during QA / bookmark captures.
   */
  update(dt: number, camera?: THREE.PerspectiveCamera | null, allowCameraShake = true): void {
    const safeDt = Math.max(0, Math.min(dt, 0.1));
    if (!this._enabled) {
      this.lastShakeOffset.set(0, 0, 0);
      this.lastShakeRoll = 0;
      return;
    }

    // 1. Advance hit-stop timer (presentation only)
    if (this.hitStopRemaining > 0) {
      this.hitStopRemaining = Math.max(0, this.hitStopRemaining - safeDt);
      if (this.hitStopRemaining <= 0) {
        this.frozenTargets.clear();
      }
    }

    // 2. Advance target hit flashes
    for (let i = 0; i < MAX_FLASH_SLOTS; i++) {
      const slot = this.flashSlots[i];
      if (!slot.active) continue;
      slot.age += safeDt;
      const u = slot.age / slot.duration;
      if (u >= 1) {
        slot.target?.setHitFlash?.(0, 0, 0, 0);
        slot.active = false;
        slot.target = null;
        continue;
      }
      const intensity = Math.pow(1 - u, 1.4);
      slot.target?.setHitFlash?.(intensity, slot.r, slot.g, slot.b);
    }

    // 3. Advance screen red-edge flash
    if (this.screenFlashTime > 0) {
      this.screenFlashTime = Math.max(0, this.screenFlashTime - safeDt);
      const u = this.screenFlashTime / SCREEN_FLASH_DURATION_S;
      const alpha = allowCameraShake ? this.screenFlashPeak * u * u : 0;
      if (this.screenFlashEl) this.screenFlashEl.style.opacity = alpha > 0.004 ? alpha.toFixed(3) : '0';
      if (this.screenFlashTime <= 0) this.screenFlashPeak = 0;
    } else if (this.screenFlashEl && this.screenFlashEl.style.opacity !== '0') {
      this.screenFlashEl.style.opacity = '0';
    }

    // 4. Advance and apply decaying camera shake
    if (this.shakeAmplitude > 0) {
      this.shakePhase += safeDt;
      this.shakeAmplitude *= Math.exp(-SHAKE_CONFIG.decayRate * safeDt);
      if (this.shakeAmplitude < SHAKE_CONFIG.epsilon || this._shakeScale <= 0) {
        this.shakeAmplitude = 0;
        this.lastShakeOffset.set(0, 0, 0);
        this.lastShakeRoll = 0;
      } else if (allowCameraShake) {
        const a = this.shakeAmplitude;
        const p = this.shakePhase;
        // Smooth dual-harmonic noise (organic rumble, never harsh white-noise flicker)
        const nx = Math.sin(p * SHAKE_CONFIG.freqX) * 0.65 + Math.cos(p * (SHAKE_CONFIG.freqX * 1.47)) * 0.35;
        const ny = Math.cos(p * SHAKE_CONFIG.freqY) * 0.65 + Math.sin(p * (SHAKE_CONFIG.freqY * 1.31)) * 0.35;
        const nr = Math.sin(p * SHAKE_CONFIG.freqRoll + 0.7);

        const ox = nx * SHAKE_CONFIG.maxOffsetM * a;
        const oy = ny * SHAKE_CONFIG.maxVerticalM * a;
        const roll = nr * SHAKE_CONFIG.maxRollRad * a;
        this.lastShakeRoll = roll;

        if (camera) {
          this.tmpRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
          this.tmpUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
          this.lastShakeOffset.copy(this.tmpRight).multiplyScalar(ox).addScaledVector(this.tmpUp, oy);
          camera.position.add(this.lastShakeOffset);
          this.tmpRollQuat.setFromAxisAngle(this.tmpForwardAxis, roll);
          camera.quaternion.multiply(this.tmpRollQuat);
        } else {
          this.lastShakeOffset.set(ox, oy, 0);
        }
      } else {
        this.lastShakeOffset.set(0, 0, 0);
        this.lastShakeRoll = 0;
      }
    } else {
      this.lastShakeOffset.set(0, 0, 0);
      this.lastShakeRoll = 0;
    }
  }

  /** Immediately clears active camera shake (call on leaving Play mode or entering QA shots). */
  clearCameraShake(): void {
    this.shakeAmplitude = 0;
    this.lastShakeOffset.set(0, 0, 0);
    this.lastShakeRoll = 0;
  }

  /** Clears all transient feel state (hit-stop, shake, flashes). */
  reset(): void {
    this.hitStopRemaining = 0;
    this.frozenTargets.clear();
    this.clearCameraShake();
    this.clearAllTargetFlashes();
    this.clearScreenFlash();
  }

  getDebugState(): CombatFeelDebugState {
    let activeFlashes = 0;
    for (let i = 0; i < MAX_FLASH_SLOTS; i++) if (this.flashSlots[i].active) activeFlashes++;
    return {
      enabled: this._enabled,
      shakeScale: this._shakeScale,
      reducedMotion: this._reducedMotion,
      qualityTier: this._qualityTier,
      hitStopRemainingMs: Number((this.hitStopRemaining * 1000).toFixed(1)),
      shakeAmplitude: Number(this.shakeAmplitude.toFixed(4)),
      activeFlashes,
      screenFlashAlpha:
        this.screenFlashTime > 0
          ? Number((this.screenFlashPeak * Math.pow(this.screenFlashTime / SCREEN_FLASH_DURATION_S, 2)).toFixed(3))
          : 0,
      hitStopAffectsGameplayTimers: HITSTOP_AFFECTS_GAMEPLAY_TIMERS,
    };
  }

  private resolveSparkColor(event: HitFeelEvent): number {
    if (event.colorHex !== undefined) return event.colorHex;
    if (event.element && ELEMENT_SPARK_COLORS[event.element] !== undefined) {
      return ELEMENT_SPARK_COLORS[event.element];
    }
    if (event.kind === 'taken') return 0xff5a4a;
    return PHYSICAL_SPARK_COLOR;
  }

  private resolveFlashColor(event: HitFeelEvent): number {
    if (event.colorHex !== undefined) {
      // Blend spell color toward white so the hit silhouette flashes crisp & bright
      this.tmpColor.setHex(event.colorHex).lerp(this.whiteColor, 0.55);
      return this.tmpColor.getHex();
    }
    if (event.element && ELEMENT_SPARK_COLORS[event.element] !== undefined) {
      this.tmpColor.setHex(ELEMENT_SPARK_COLORS[event.element]).lerp(this.whiteColor, 0.55);
      return this.tmpColor.getHex();
    }
    return event.kind === 'kill' ? 0xffe0a8 : 0xfff8e8;
  }

  private triggerTargetFlash(target: Combatant, durationSec: number, colorHex: number): void {
    let slot: FlashSlot | null = null;
    let oldestIdx = 0;
    let oldestAge = -1;
    for (let i = 0; i < MAX_FLASH_SLOTS; i++) {
      const s = this.flashSlots[i];
      if (s.active && s.target === target) {
        slot = s;
        break;
      }
      if (!s.active && !slot) {
        slot = s;
      } else if (s.active && s.age > oldestAge) {
        oldestAge = s.age;
        oldestIdx = i;
      }
    }
    if (!slot) {
      slot = this.flashSlots[oldestIdx];
      slot.target?.setHitFlash?.(0, 0, 0, 0);
    }
    this.tmpColor.setHex(colorHex);
    slot.active = true;
    slot.target = target;
    slot.age = 0;
    slot.duration = Math.max(0.01, durationSec);
    slot.r = this.tmpColor.r;
    slot.g = this.tmpColor.g;
    slot.b = this.tmpColor.b;
    // Apply peak flash immediately on the impact frame so even frozen captures show the hit flash
    target.setHitFlash?.(1, slot.r, slot.g, slot.b);
  }

  private clearAllTargetFlashes(): void {
    for (let i = 0; i < MAX_FLASH_SLOTS; i++) {
      const s = this.flashSlots[i];
      if (s.active) {
        s.target?.setHitFlash?.(0, 0, 0, 0);
        s.active = false;
        s.target = null;
      }
    }
  }

  private clearScreenFlash(): void {
    this.screenFlashTime = 0;
    this.screenFlashPeak = 0;
    if (this.screenFlashEl) this.screenFlashEl.style.opacity = '0';
  }
}
