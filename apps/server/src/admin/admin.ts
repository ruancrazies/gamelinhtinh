/**
 * The administrator's page (`apps/server/src/admin/admin.ts`): how the world is doing, what quests were made and why,
 * and what the server learned, with locks and a way back. It is not routed to the internet (`deploy/Caddyfile`), and
 * without `ADMIN_TOKEN` it does not exist. The page itself holds no data: everything asks for the token.
 */
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { ServerResponse } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AdminStore } from '../db/adminStore.ts';
import type { TuningStore } from '../db/tuningStore.ts';
import { HttpError, type Route } from '../httpApi.ts';
import { log } from '../log.ts';

/** Shorter keys could be guessed. */
export const MIN_TOKEN_LENGTH = 24;

const template = (): string => readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'admin.html'), 'utf8');

export interface AdminDeps {
  readonly store: AdminStore;
  readonly tuning: TuningStore;
  /** Makes this process use changed numbers at once; the others follow within a minute. */
  onChanged(): Promise<void>;
}

export interface AdminPage {
  page(res: ServerResponse): void;
  /** Keyed by `METHOD /path`. */
  readonly routes: Readonly<Record<string, Route>>;
}

const unknownKey = (): HttpError => new HttpError(400, 'invalid_request', 'Không có mục này');

export function createAdmin({ store, tuning, onChanged }: AdminDeps): AdminPage {
  const html = template();
  return {
    page(res) {
      const nonce = randomBytes(16).toString('base64');
      res
        .writeHead(200, {
          'content-type': 'text/html; charset=utf-8',
          'cache-control': 'no-store',
          'content-security-policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
          'x-content-type-options': 'nosniff',
          'referrer-policy': 'no-referrer',
        })
        .end(html.replaceAll('{{nonce}}', nonce));
    },
    routes: {
      'GET /admin/api/overview': () => store.overview(),
      'POST /admin/api/tuning': async ({ body }) => {
        const { action, key, revision } = await body();
        const onKey = async (change: (key: string) => Promise<boolean>): Promise<void> => {
          if (typeof key !== 'string' || key.length > 100 || !(await change(key))) throw unknownKey();
        };
        let changed: number | null = null;
        switch (action) {
          case 'lock':
          case 'unlock':
            await onKey((k) => tuning.lock(k, action === 'lock'));
            break;
          case 'reset':
            await onKey((k) => tuning.reset(k));
            break;
          case 'pause':
          case 'resume':
            await tuning.pause(action === 'pause');
            break;
          case 'revert':
            if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0) throw unknownKey();
            changed = await tuning.revert(revision);
            if (changed === null) throw unknownKey();
            break;
          default:
            throw new HttpError(400, 'invalid_request', 'Không có thao tác này');
        }
        log('info', 'administrator changed tuning', { action, key, revision });
        await onChanged();
        return { changed };
      },
    },
  };
}
