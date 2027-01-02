/** Wires one server process together: database, simulation, HTTP (`apps/server/src/app.ts`). */
import type { HorizontalResolver } from '@shared/walkPhysics';
import { createAdmin } from './admin/admin.ts';
import { createServerConfig, type ServerConfig } from './config.ts';
import { AdminStore } from './db/adminStore.ts';
import { openDb, type Db } from './db/db.ts';
import { ShardDirectory } from './db/shardDirectory.ts';
import { GameStore } from './db/gameStore.ts';
import { QuestStore } from './db/questStore.ts';
import { TuningStore } from './db/tuningStore.ts';
import { WriterStore } from './db/writerStore.ts';
import { migrate } from './db/migrate.ts';
import { WorldStore } from './db/worldStore.ts';
import { startDirector } from './director.ts';
import { startLearner } from './learner.ts';
import { Gemini } from './llm.ts';
import { startWriter, Writer } from './writer.ts';
import { GameServer } from './gameServer.ts';
import { characterIdFrom, createHttpApi, HttpError, type Route } from './httpApi.ts';
import { errorText, log } from './log.ts';
import { renderMetrics } from './metrics.ts';

export interface AppOptions {
  readonly colliders: HorizontalResolver | null;
  readonly config?: Partial<ServerConfig>;
  /** Null runs without accounts: guests only, nothing stored. */
  readonly databaseUrl: string | null;
  /** An open database to use instead; it stays open afterwards. Lets tests run several shards on one PGlite. */
  readonly db?: Db;
}

export interface App {
  readonly server: GameServer;
  readonly db: Db | null;
  readonly host: string;
  readonly port: number;
  /** Resolves when a newer process has taken over this shard id. */
  readonly replaced: Promise<void>;
  stop(): Promise<void>;
}

const HEARTBEAT_MS = 5000;
const MAINTENANCE_MS = 6 * 60 * 60 * 1000;

export async function startApp(opts: AppOptions): Promise<App> {
  const config = createServerConfig(opts.config);
  const db = opts.db ?? (opts.databaseUrl ? await openDb(opts.databaseUrl) : null);
  const closeDb = async () => {
    if (!opts.db) await db?.close();
  };
  try {
    const store = db ? new GameStore(db) : null;
    if (db && store) {
      const applied = await migrate(db);
      if (applied.length > 0) log('info', 'migrations applied', { applied });
      await store.maintenance();
    }
    const worldStore = db && store && config.worldEvents ? new WorldStore(db, store) : null;
    await worldStore?.seed();
    const tuningStore = db ? new TuningStore(db) : null;
    const writerStore = db ? new WriterStore(db) : null;
    const directory = db ? new ShardDirectory(db) : null;
    const routes: Record<string, Route> = {
      // Which shard a character should connect to.
      'POST /api/enter': async ({ account, body }) => {
        const accountId = await account();
        const shard = await directory!.locate(store!, accountId, characterIdFrom(await body()));
        if (!shard) throw new HttpError(503, 'server_full', 'Mọi khu đều đang đầy hoặc bảo trì, thử lại sau');
        return { url: shard.url, shardId: shard.id };
      },
      'GET /api/world/history': async ({ query }) => ({
        events: (await worldStore?.history(Math.min(100, Math.max(1, Math.floor(Number(query.get('limit'))) || 30)))) ?? [],
      }),
    };
    const refresh = async (): Promise<void> => {
      await Promise.all([server.quests?.refreshTuning(), server.quests?.refreshWritings()]);
    };
    const writes = writerStore !== null && config.geminiKey !== null;
    const admin =
      db && tuningStore && writerStore && config.adminToken
        ? createAdmin({
            store: new AdminStore(db, tuningStore, worldStore, writerStore, writes ? { monthlyUsd: config.writerMonthlyUsd, linesModel: config.writerLinesModel, talesModel: config.writerTalesModel } : null),
            tuning: tuningStore,
            writer: writerStore,
            onChanged: refresh,
            onHurry: () => writer?.now(),
          })
        : null;
    const server: GameServer = new GameServer(opts.colliders, config, {
      store,
      worldStore,
      questStore: db && store ? new QuestStore(db, store) : null,
      tuningStore,
      writerStore,
      directory,
      http: createHttpApi({ config, store, admin, routes, healthy: () => server.healthy, metrics: () => renderMetrics(server) }),
    });
    const { host, port } = await server.start();
    let onReplaced = () => {};
    const replaced = new Promise<void>((resolve) => {
      onReplaced = resolve;
    });
    let heartbeat: ReturnType<typeof setInterval> | null = null;
    if (directory) {
      const url = config.publicUrl ?? `ws://${host}:${port}`;
      const softCap = Math.min(config.maxPlayers, config.softCap ?? Math.max(1, Math.floor(config.maxPlayers * 0.7)));
      await directory.register({ id: config.shardId, territory: config.territory, url }, { softCap, hardCap: config.maxPlayers });
      heartbeat = setInterval(() => {
        directory
          .heartbeat(config.shardId, server.playerCount)
          .then((mine) => {
            if (mine) return;
            log('error', 'another process runs under this shard id', { shard: config.shardId });
            if (heartbeat) clearInterval(heartbeat);
            onReplaced();
          })
          .catch((err: unknown) => log('warn', 'heartbeat failed', { error: errorText(err) }));
      }, HEARTBEAT_MS);
    }
    const stopDirector = worldStore ? startDirector(worldStore, { gapSeconds: config.worldEventGapSeconds }) : null;
    const stopLearner = tuningStore && config.learnSeconds > 0 ? startLearner(tuningStore, config.learnSeconds) : null;
    const writer = writes
      ? startWriter(
          new Writer(writerStore, worldStore, new Gemini(config.geminiKey!, config.geminiUrl), {
            seed: config.seed,
            monthlyUsd: config.writerMonthlyUsd,
            linesModel: config.writerLinesModel,
            talesModel: config.writerTalesModel,
            taleSeconds: config.taleSeconds,
          }),
          refresh,
        )
      : null;
    const maintenance = setInterval(() => {
      store?.maintenance().catch((err: unknown) => log('error', 'maintenance failed', { error: errorText(err) }));
    }, MAINTENANCE_MS);
    return {
      server,
      db,
      host,
      port,
      replaced,
      stop: async () => {
        if (heartbeat) clearInterval(heartbeat);
        clearInterval(maintenance);
        await stopDirector?.();
        await stopLearner?.();
        await writer?.stop();
        await server.stop();
        await directory?.unregister(config.shardId).catch((err: unknown) => log('warn', 'could not unregister', { error: errorText(err) }));
        await closeDb();
      },
    };
  } catch (err) {
    await closeDb();
    throw err;
  }
}
