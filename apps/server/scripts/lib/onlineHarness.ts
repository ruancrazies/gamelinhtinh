/** Shared setup for the online QA scripts: a throwaway database, server processes and signed-in bots. */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startApp, type App } from '../../src/app.ts';
import { BotClient, type BotClientOptions } from '../../src/botClient.ts';
import type { ServerConfig } from '../../src/config.ts';
import { openDb, type Db } from '../../src/db/db.ts';
import type { PlayerEntry } from '../../src/host.ts';
import { setLogSilent } from '../../src/log.ts';
import type { InputFrame } from '../../../../packages/shared/src/playerSim.ts';

setLogSilent(!process.argv.includes('--log'));

/** A database that survives server restarts within one run. `TEST_DATABASE_URL` selects a real Postgres and is wiped. */
export async function testDatabase(): Promise<{ url: string; real: boolean; cleanUp(): void }> {
  const real = process.env.TEST_DATABASE_URL;
  if (!real) {
    const dir = mkdtempSync(join(tmpdir(), 'hubcity-qa-'));
    return { url: `pglite:${dir}`, real: false, cleanUp: () => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }) };
  }
  const db = await openDb(real);
  const name = (await db.query<{ n: string }>('select current_database() as n')).rows[0].n;
  if (!/test/.test(name)) throw new Error(`Refusing to wipe database "${name}": its name must contain "test"`);
  await db.script('drop schema public cascade; create schema public;');
  await db.close();
  return { url: real, real: true, cleanUp: () => {} };
}

/** Nothing comes up by itself unless a script asks for it, so every run is the same. `database` is a URL, or an open database shared by several shards. */
export function startServer(database: string | Db | null, config: Partial<ServerConfig> = {}): Promise<App> {
  const where = typeof database === 'object' && database !== null ? { databaseUrl: null, db: database } : { databaseUrl: database };
  return startApp({ colliders: null, ...where, config: { port: 0, maxPlayers: 32, simulateMonsters: false, encounterChance: 0, ...config } });
}

export interface Reply {
  readonly status: number;
  // Test code reads whatever shape the endpoint documents.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  readonly body: any;
}

export async function api(app: App, method: 'GET' | 'POST', path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Reply> {
  const res = await fetch(`http://${app.host}:${app.port}${path}`, {
    method,
    headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const raw = await res.text();
  return { status: res.status, body: res.headers.get('content-type')?.includes('json') ? JSON.parse(raw) : raw };
}

export interface Login {
  readonly token: string;
  readonly characterId: string;
}

let accounts = 0;
/** Registers through the store: scrypt is slow and the HTTP rate limit is tested separately. */
export async function newCharacter(app: App, name: string): Promise<Login> {
  const store = app.server.store!;
  const username = `qa_${process.pid}_${++accounts}`;
  const password = `pw-${username}`;
  await store.register(username, password);
  const { accountId, token } = await store.login(username, password);
  const character = await store.createCharacter(accountId, name);
  return { token, characterId: character.id };
}

export async function connect(app: App, opts: Partial<BotClientOptions> = {}): Promise<{ bot: BotClient; entry: PlayerEntry }> {
  const bot = new BotClient({ url: `ws://${app.host}:${app.port}`, ...opts });
  await bot.connect();
  const id = await bot.join();
  return { bot, entry: app.server.players.get(id)! };
}

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export async function until(what: string, ok: () => boolean | Promise<boolean>, timeoutMs = 8000): Promise<void> {
  const deadline = performance.now() + timeoutMs;
  while (!(await ok())) {
    if (performance.now() > deadline) throw new Error(`Timed out waiting for: ${what}`);
    await sleep(15);
  }
}

export const IDLE: InputFrame = { moveX: 0, moveZ: 0, sprint: false, jump: false, camYaw: 0, camPitch: 0.2 };

/** Camera yaw that makes `moveZ: -1` walk from `a` towards `b`. */
export const yawTo = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.atan2(-(b.x - a.x), -(b.z - a.z));

export function suite(title: string): { test(name: string, fn: () => Promise<void> | void): Promise<void>; done(): void } {
  const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7);
  let passed = 0;
  console.log(title);
  return {
    async test(name, fn) {
      if (only && !name.includes(only)) return;
      const t0 = performance.now();
      try {
        await fn();
      } catch (err) {
        console.log(`  FAIL  ${name}`);
        throw err;
      }
      passed++;
      console.log(`  ok  ${name} (${Math.round(performance.now() - t0)} ms)`);
    },
    done() {
      console.log(`\n${passed} checks passed.`);
    },
  };
}
