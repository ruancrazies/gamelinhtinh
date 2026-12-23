/**
 * Forward-only SQL migrations (`apps/server/src/db/migrations/NNN_name.sql`).
 * Each file runs once, in order, inside its own transaction. Safe to call from several processes at once.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Db } from './db.ts';

const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), 'migrations');
/** Arbitrary constant identifying this app's migration lock. */
const MIGRATION_LOCK = 728_114_003;

export async function migrate(db: Db, dir = MIGRATIONS_DIR): Promise<string[]> {
  await db.tx(async (q) => {
    await q.query('select pg_advisory_xact_lock($1)', [MIGRATION_LOCK]);
    await q.query('create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())');
  });
  const applied: string[] = [];
  for (const name of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    const sql = readFileSync(join(dir, name), 'utf8');
    try {
      const ran = await db.tx(async (q) => {
        // Taken before the check, so a second process waits here and then sees the row and skips.
        await q.query('select pg_advisory_xact_lock($1)', [MIGRATION_LOCK]);
        if ((await q.query('select 1 from schema_migrations where name = $1', [name])).rows.length > 0) return false;
        await q.script(sql);
        await q.query('insert into schema_migrations (name) values ($1)', [name]);
        return true;
      });
      if (ran) applied.push(name);
    } catch (err) {
      throw new Error(`Migration ${name} failed: ${(err as Error).message}`, { cause: err });
    }
  }
  return applied;
}
