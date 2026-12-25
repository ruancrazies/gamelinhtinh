/** What the player chose in the settings screen, kept in this browser. */
import type { QualityTier } from '../core/QualityManager';

export interface Settings {
  /** null: the game's default. */
  quality: QualityTier | null;
  /** 0..1 */
  shake: number;
  feel: boolean;
  sound: boolean;
  /** Mouse speed, 1 = normal. */
  look: number;
  invertY: boolean;
  uiScale: number;
  fps: boolean;
}

const KEY = 'hubcity.settings';
const DEFAULTS: Settings = { quality: null, shake: 1, feel: true, sound: true, look: 1, invertY: false, uiScale: 1, fps: false };

function load(): Settings {
  const out: Settings = { ...DEFAULTS };
  try {
    // chosen before this screen existed
    if (localStorage.getItem('hubcity.sound') === '0') out.sound = false;
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Record<keyof Settings, unknown>>;
    const num = (v: unknown, lo: number, hi: number, or: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : or);
    const flag = (v: unknown, or: boolean): boolean => (typeof v === 'boolean' ? v : or);
    if (raw.quality === 'low' || raw.quality === 'medium' || raw.quality === 'high') out.quality = raw.quality;
    out.shake = num(raw.shake, 0, 1, out.shake);
    out.feel = flag(raw.feel, out.feel);
    out.sound = flag(raw.sound, out.sound);
    out.look = num(raw.look, 0.2, 3, out.look);
    out.invertY = flag(raw.invertY, out.invertY);
    out.uiScale = num(raw.uiScale, 0.8, 1.4, out.uiScale);
    out.fps = flag(raw.fps, out.fps);
  } catch {
    /* unreadable or private browsing: defaults */
  }
  return out;
}

export const settings: Settings = load();

export function saveSettings(change: Partial<Settings>): void {
  Object.assign(settings, change);
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    /* lasts until the page closes */
  }
}
