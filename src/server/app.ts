/** Wires one server process together: database, simulation, HTTP (`src/server/app.ts`). */
import type { HorizontalResolver } from '@shared/walkPhysics';
import { createServerConfig, type ServerConfig } from './config.ts';
import { openDb, type Db } from './db/db.ts';
import { GameStore } from './db/gameStore.ts';
import { migrate } from './db/migrate.ts';
import { WorldStore } from './db/worldStore.ts';
import { startDirector } from './director.ts';
import { GameServer } from './gameServer.ts';
import { createHttpApi, type Route } from './httpApi.ts';
import { errorText, log } from './log.ts';
import { renderMetrics } from './metrics.ts';

export interface AppOptions {
  readonly colliders: HorizontalResolver | null;
  readonly config?: Partial<ServerConfig>;
  /** Null runs without accounts: guests only, nothing stored. */
  readonly databaseUrl: string | null;
}

export interface App {
  readonly server: GameServer;
  readonly db: Db | null;
  readonly host: string;
  readonly port: number;
  stop(): Promise<void>;
}

const MAINTENANCE_MS = 6 * 60 * 60 * 1000;

export async function startApp(opts: AppOptions): Promise<App> {
  const config = createServerConfig(opts.config);
  const db = opts.databaseUrl ? await openDb(opts.databaseUrl) : null;
  try {
    const store = db ? new GameStore(db) : null;
    if (db && store) {
      const applied = await migrate(db);
      if (applied.length > 0) log('info', 'migrations applied', { applied });
      await store.maintenance();
    }
    const worldStore = db && store && config.worldEvents ? new WorldStore(db, store) : null;
    await worldStore?.seed();
    const routes: Record<string, Route> = {
      'GET /api/world/history': async ({ query }) => ({
        events: (await worldStore?.history(Math.min(100, Math.max(1, Math.floor(Number(query.get('limit'))) || 30)))) ?? [],
      }),
    };
    const server: GameServer = new GameServer(opts.colliders, config, {
      store,
      worldStore,
      http: createHttpApi({ config, store, routes, healthy: () => server.healthy, metrics: () => renderMetrics(server) }),
    });
    const { host, port } = await server.start();
    const stopDirector = worldStore ? startDirector(worldStore, { gapSeconds: config.worldEventGapSeconds }) : null;
    const maintenance = setInterval(() => {
      store?.maintenance().catch((err: unknown) => log('error', 'maintenance failed', { error: errorText(err) }));
    }, MAINTENANCE_MS);
    return {
      server,
      db,
      host,
      port,
      stop: async () => {
        clearInterval(maintenance);
        await stopDirector?.();
        await server.stop();
        await db?.close();
      },
    };
  } catch (err) {
    await db?.close();
    throw err;
  }
}
