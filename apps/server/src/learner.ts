/** Lets the server learn from finished quests (`apps/server/src/learner.ts`). Every process runs this; the database picks one per turn. */
import type { TuningStore } from './db/tuningStore.ts';
import { errorText, log } from './log.ts';

/** How often to see whether it is time (ms). */
const LOOK_MS = 60_000;

/** Returns a function that stops learning and waits for the turn under way. */
export function startLearner(store: TuningStore, everySeconds: number): () => Promise<void> {
  let current: Promise<unknown> | null = null;
  const run = () => {
    if (current) return;
    current = store
      .learn(everySeconds)
      .then((learned) => {
        for (const { key, before, after, because } of learned) log('info', 'quests adjusted', { key, before, after, because });
      })
      .catch((err: unknown) => log('warn', 'learning failed', { error: errorText(err) }))
      .finally(() => {
        current = null;
      });
  };
  run();
  const timer = setInterval(run, LOOK_MS);
  return async () => {
    clearInterval(timer);
    await current;
  };
}
