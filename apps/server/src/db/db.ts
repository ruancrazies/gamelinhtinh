/**
 * Minimal Postgres access layer (`apps/server/src/db/db.ts`).
 *
 * `DATABASE_URL` picks the driver; both speak the same SQL:
 *   - `postgres://…`   real Postgres through `pg` (staging, production, CI)
 *   - `pglite:<dir>`   embedded Postgres persisted to a folder (local dev without Docker)
 *   - `pglite:memory`  throwaway embedded Postgres (tests)
 *
 * JSON parameters must be passed as `JSON.stringify(...)` strings and BIGINT columns read with `Number()`,
 * because the two drivers disagree on both.
 */
export interface QueryResult<T> {
  readonly rows: T[];
  readonly rowCount: number;
}

export interface Queryable {
  query<T = Record<string, unknown>>(sql: string, params?: readonly unknown[]): Promise<QueryResult<T>>;
  /** Runs a multi-statement script without parameters (migrations only). */
  script(sql: string): Promise<void>;
}

export interface Db extends Queryable {
  /** Runs `fn` in one transaction, retrying on deadlock / serialization failure. */
  tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

const TX_RETRY_CODES = new Set(['40001', '40P01']);
const TX_MAX_ATTEMPTS = 4;

function errorCode(err: unknown): string {
  return typeof err === 'object' && err !== null && 'code' in err ? String((err as { code: unknown }).code) : '';
}

/** True for a violated UNIQUE constraint. */
export function isUniqueViolation(err: unknown): boolean {
  return errorCode(err) === '23505';
}

/** True when the statement never reached a healthy server, so retrying the same operation makes sense. */
export function isTransientDbError(err: unknown): boolean {
  const code = errorCode(err);
  if (/^(08|53|57P)/.test(code) || TX_RETRY_CODES.has(code)) return true;
  if (/^E(CONN|PIPE|TIMEDOUT|HOSTUNREACH|NOTFOUND|AI_AGAIN)/.test(code)) return true;
  return err instanceof Error && /connection terminated|timeout exceeded when trying to connect|not queryable/i.test(err.message);
}

async function withTxRetry<T>(run: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await run();
    } catch (err) {
      if (attempt >= TX_MAX_ATTEMPTS || !TX_RETRY_CODES.has(errorCode(err))) throw err;
      await new Promise((r) => setTimeout(r, 5 * 2 ** attempt + Math.random() * 10));
    }
  }
}

export async function openDb(url: string): Promise<Db> {
  if (url.startsWith('pglite:')) return openPglite(url.slice('pglite:'.length));
  if (/^postgres(ql)?:\/\//.test(url)) return openPg(url);
  throw new Error('DATABASE_URL must start with postgres://, postgresql:// or pglite:');
}

async function openPg(url: string): Promise<Db> {
  const { default: pg } = await import('pg');
  const pool = new pg.Pool({
    connectionString: url,
    max: Number(process.env.DB_POOL_SIZE) || 10,
    connectionTimeoutMillis: 5000,
    statement_timeout: 15000,
    idle_in_transaction_session_timeout: 15000,
  });
  // An idle client losing its connection must not crash the game loop; the next query reconnects.
  pool.on('error', () => {});
  const wrap = (c: { query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[]; rowCount: number | null }> }): Queryable => ({
    async query<T>(sql: string, params: readonly unknown[] = []) {
      const r = await c.query(sql, params as unknown[]);
      return { rows: r.rows as T[], rowCount: r.rowCount ?? 0 };
    },
    async script(sql) {
      await c.query(sql);
    },
  });
  const pooled = wrap(pool);
  return {
    ...pooled,
    tx: (fn) =>
      withTxRetry(async () => {
        const client = await pool.connect();
        let broken: Error | undefined;
        try {
          await client.query('begin');
          const out = await fn(wrap(client));
          await client.query('commit');
          return out;
        } catch (err) {
          await client.query('rollback').catch((e: Error) => {
            broken = e;
          });
          throw err;
        } finally {
          client.release(broken);
        }
      }),
    close: () => pool.end(),
  };
}

async function openPglite(dir: string): Promise<Db> {
  const { PGlite } = await import('@electric-sql/pglite');
  let lite: InstanceType<typeof PGlite>;
  if (dir === 'memory' || dir === '') {
    lite = new PGlite();
  } else {
    const { mkdirSync } = await import('node:fs');
    mkdirSync(dir, { recursive: true });
    lite = new PGlite(dir);
  }
  await lite.waitReady;
  const wrap = (c: {
    query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[]; affectedRows?: number }>;
    exec: (sql: string) => Promise<unknown>;
  }): Queryable => ({
    async query<T>(sql: string, params: readonly unknown[] = []) {
      const r = await c.query(sql, params as unknown[]);
      return { rows: r.rows as T[], rowCount: r.affectedRows || r.rows.length };
    },
    async script(sql) {
      await c.exec(sql);
    },
  });
  const direct = wrap(lite);
  return {
    ...direct,
    tx: <T>(fn: (q: Queryable) => Promise<T>) => withTxRetry(() => lite.transaction((t) => fn(wrap(t))) as Promise<T>),
    close: () => lite.close(),
  };
}
