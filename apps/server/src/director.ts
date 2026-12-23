/** Gives the World Service its turns (`apps/server/src/director.ts`). Every process runs this; the database picks one per turn. */
import { worldTime } from '@shared/worldClock';
import type { DirectorPace, WorldStore } from './db/worldStore.ts';
import { errorText, log } from './log.ts';

const TURN_MS = 5000;

/** Returns a function that stops the turns and waits for the one under way. */
export function startDirector(store: WorldStore, pace: DirectorPace): () => Promise<void> {
  let current: Promise<unknown> | null = null;
  const run = () => {
    if (current) return;
    current = store
      .turn(worldTime(), pace)
      .catch((err: unknown) => log('warn', 'world turn failed', { error: errorText(err) }))
      .finally(() => {
        current = null;
      });
  };
  run();
  const timer = setInterval(run, TURN_MS);
  return async () => {
    clearInterval(timer);
    await current;
  };
}
