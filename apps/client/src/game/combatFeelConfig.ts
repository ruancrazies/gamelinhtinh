/**
 * Central tunable configuration for the client-side Combat Feel (hit feedback) layer.
 *
 * Pure data module (no Three.js / DOM) so both the client runtime and headless QA tests
 * (`apps/client/scripts/qaCombatFeel.ts`) import the exact same numbers.
 *
 * All values marked (tạm) are starting points intended to be tuned during playtesting.
 */
import type { QualityTier } from '../core/QualityManager';

/**
 * Presentation-only guarantee: hit-stop MUST NEVER slow worldClock, cooldowns, stamina,
 * DoT ticks, or any gameplay timer (server authority in future multiplayer).
 */
export const HITSTOP_AFFECTS_GAMEPLAY_TIMERS = false;

/** Upper cap on active hit-stop duration (ms) so multi-target hits never stack indefinitely. */
export const MAX_HITSTOP_MS = 150;

export type HitFeelKind = 'light' | 'finisher' | 'heavy' | 'kill' | 'spell_small' | 'spell_big' | 'taken';

export interface HitFeelSpec {
  /** Presentation freeze duration (ms). */
  readonly hitStopMs: number;
  /** Normalized camera shake strength (0..1). */
  readonly shake: number;
  /** Target body hit-flash duration (ms); 0 = no target body flash. */
  readonly flashMs: number;
  /** Impact spark burst particle count range (at Medium/High tier). */
  readonly sparksMin: number;
  readonly sparksMax: number;
  /** Spark lifetime range (seconds). */
  readonly sparkLifeMin: number;
  readonly sparkLifeMax: number;
  /** Optional distance falloff radius (m) from impact to player (e.g. spell_big). */
  readonly falloffRadius?: number;
  /** Optional red screen-edge vignette flash alpha (0..1) for player damage taken. */
  readonly screenFlashAlpha?: number;
}

/** Tunable hit-feedback table (tạm — adjust during playtesting). */
export const COMBAT_FEEL: Readonly<Record<HitFeelKind, HitFeelSpec>> = {
  light: {
    hitStopMs: 45,
    shake: 0.04,
    flashMs: 70,
    sparksMin: 6,
    sparksMax: 8,
    sparkLifeMin: 0.15,
    sparkLifeMax: 0.21,
  },
  finisher: {
    hitStopMs: 70,
    shake: 0.07,
    flashMs: 90,
    sparksMin: 8,
    sparksMax: 11,
    sparkLifeMin: 0.17,
    sparkLifeMax: 0.23,
  },
  heavy: {
    hitStopMs: 100,
    shake: 0.12,
    flashMs: 110,
    sparksMin: 9,
    sparksMax: 12,
    sparkLifeMin: 0.18,
    sparkLifeMax: 0.25,
  },
  kill: {
    hitStopMs: 120,
    shake: 0.10,
    flashMs: 120,
    sparksMin: 10,
    sparksMax: 12,
    sparkLifeMin: 0.19,
    sparkLifeMax: 0.25,
  },
  spell_small: {
    hitStopMs: 30,
    shake: 0.03,
    flashMs: 70,
    sparksMin: 6,
    sparksMax: 8,
    sparkLifeMin: 0.15,
    sparkLifeMax: 0.20,
  },
  spell_big: {
    hitStopMs: 80,
    shake: 0.15,
    flashMs: 100,
    sparksMin: 10,
    sparksMax: 12,
    sparkLifeMin: 0.18,
    sparkLifeMax: 0.25,
    falloffRadius: 22,
  },
  taken: {
    hitStopMs: 60,
    shake: 0.14,
    flashMs: 0,
    sparksMin: 6,
    sparksMax: 8,
    sparkLifeMin: 0.15,
    sparkLifeMax: 0.22,
    screenFlashAlpha: 0.34,
  },
};

/** Camera shake conversion & decay parameters (kept gentle to avoid motion sickness). */
export const SHAKE_CONFIG = {
  /** Maximum translational nudge at shake = 1.0 (metres). */
  maxOffsetM: 0.42,
  /** Maximum vertical nudge at shake = 1.0 (metres). */
  maxVerticalM: 0.30,
  /** Maximum camera roll at shake = 1.0 (radians, ~1.4° at full 1.0; ~0.2° at 0.14). */
  maxRollRad: 0.024,
  /** Exponential decay rate (1/s); reaches < 1% within ~0.35 s. */
  decayRate: 13.5,
  /** Amplitude threshold below which shake snaps cleanly to 0. */
  epsilon: 0.0005,
  /** Multi-frequency smooth oscillation rates (rad/s) for organic, non-jarring rumble. */
  freqX: 57,
  freqY: 71,
  freqRoll: 43,
} as const;

/** Screen red-border flash duration (s) when player takes a hit (`taken`). */
export const SCREEN_FLASH_DURATION_S = 0.26;

/** Per-quality-tier presentation scaling (Low: fewer sparks, no flash, gentler shake, full hit-stop). */
export const QUALITY_FEEL_PROFILE: Readonly<
  Record<
    QualityTier,
    {
      readonly sparkScale: number;
      readonly flashEnabled: boolean;
      readonly screenFlashEnabled: boolean;
      readonly shakeMultiplier: number;
    }
  >
> = {
  low: {
    sparkScale: 0.5,
    flashEnabled: false,
    screenFlashEnabled: false,
    shakeMultiplier: 0.6,
  },
  medium: {
    sparkScale: 1.0,
    flashEnabled: true,
    screenFlashEnabled: true,
    shakeMultiplier: 1.0,
  },
  high: {
    sparkScale: 1.0,
    flashEnabled: true,
    screenFlashEnabled: true,
    shakeMultiplier: 1.0,
  },
};

/** Default spark color (warm white / pale gold) for physical strikes. */
export const PHYSICAL_SPARK_COLOR = 0xfff3c8;

/** Fallback spark colors by element name (used when spell.color hex is not passed explicitly). */
export const ELEMENT_SPARK_COLORS: Readonly<Record<string, number>> = {
  Hoa: 0xff7a1f,
  'Hỏa': 0xff7a1f,
  Thuy: 0x4ab0ff,
  'Thủy': 0x4ab0ff,
  Loi: 0xffe94a,
  'Lôi': 0xffe94a,
  Phong: 0x9cf5be,
  'Phong ': 0x9cf5be,
  Tho: 0xd9a86c,
  'Thổ': 0xd9a86c,
  pure: 0xb48cff,
  'Thuần': 0xb48cff,
  'Tử Linh': 0xa070ff,
  'Không gian': 0x8066ff,
};
