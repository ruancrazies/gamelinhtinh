import type { MonsterAiState } from '@shared/monsterSim';

/** What a monster is doing this frame, as far as its body is concerned. */
export interface MonsterPose {
  readonly state: MonsterAiState;
  /** Seconds in this state and how long it lasts (0 = open-ended). */
  readonly time: number;
  readonly duration: number;
  /** Walk cycle, radians; advances with the distance covered. */
  readonly phase: number;
  readonly moving: boolean;
  /** 0 while frozen by hit stop. */
  readonly dt: number;
  readonly now: number;
  readonly skill?: string;
}
