/** Best-effort localStorage persistence for progression, independent of Inventory items. */
import { defaultPlayerProgressSave, parsePlayerProgress, serializePlayerProgress } from '@shared/playerProgress';
import type { PlayerProgress } from '@shared/leveling';

export const PLAYER_PROGRESS_STORAGE_KEY = 'hub-city.player-progress.v1';
const SAVE_THROTTLE_MS = 5000;

export class PlayerProgressStorage {
  private progress: PlayerProgress | null = null;
  private getLifetimeExp: (() => number) | null = null;
  private pendingTimer: number | null = null;

  load() {
    try {
      const raw = window.localStorage.getItem(PLAYER_PROGRESS_STORAGE_KEY);
      return raw === null ? defaultPlayerProgressSave() : parsePlayerProgress(raw) ?? defaultPlayerProgressSave();
    } catch {
      return defaultPlayerProgressSave();
    }
  }

  attach(progress: PlayerProgress, getLifetimeExp: () => number): void {
    this.progress = progress;
    this.getLifetimeExp = getLifetimeExp;
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    window.addEventListener('beforeunload', this.handleBeforeUnload);
  }

  scheduleSave(): void {
    if (!this.progress || this.pendingTimer !== null) return;
    this.pendingTimer = window.setTimeout(() => {
      this.pendingTimer = null;
      this.saveNow();
    }, SAVE_THROTTLE_MS);
  }

  saveNow(): boolean {
    if (!this.progress || !this.getLifetimeExp) return false;
    if (this.pendingTimer !== null) {
      window.clearTimeout(this.pendingTimer);
      this.pendingTimer = null;
    }
    try {
      window.localStorage.setItem(
        PLAYER_PROGRESS_STORAGE_KEY,
        serializePlayerProgress(this.progress, this.getLifetimeExp()),
      );
      return true;
    } catch {
      return false;
    }
  }

  private readonly handleVisibilityChange = (): void => {
    this.saveNow();
  };

  private readonly handleBeforeUnload = (): void => {
    this.saveNow();
  };
}
