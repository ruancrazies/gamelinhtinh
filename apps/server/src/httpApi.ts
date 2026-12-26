/**
 * HTTP side of the server (`apps/server/src/httpApi.ts`): accounts, characters, health and metrics.
 * JSON in, JSON out. Failures answer `{ error: <code>, message: <Vietnamese text for the player> }`.
 */
import { timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, RequestListener, ServerResponse } from 'node:http';
import { isUuid } from '@shared/protocol';
import type { AdminPage } from './admin/admin.ts';
import type { ServerConfig } from './config.ts';
import { StoreError, type CharacterRecord, type GameStore, type StoreErrorCode } from './db/gameStore.ts';
import { errorText, log } from './log.ts';
import { clientIp, isLoopback, isOriginAllowed, KeyedRateLimit } from './netGuard.ts';

const MAX_BODY_BYTES = 4096;

const USERNAME = /^[a-zA-Z0-9_.-]{3,32}$/;
const CHARACTER_NAME = /^[\p{L}\p{M}\p{N} _'-]{2,24}$/u;

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export const STORE_ERRORS: Record<StoreErrorCode, readonly [status: number, message: string]> = {
  username_taken: [409, 'Tên đăng nhập đã có người dùng'],
  name_taken: [409, 'Tên nhân vật đã có người dùng'],
  bad_credentials: [401, 'Sai tên đăng nhập hoặc mật khẩu'],
  too_many_characters: [409, 'Tài khoản đã đủ số nhân vật'],
  not_found: [404, 'Không tìm thấy'],
  character_busy: [409, 'Nhân vật đang ở khu khác, thử lại sau ít giây'],
  ownership_lost: [409, 'Nhân vật đang ở khu khác'],
  items_changed: [409, 'Vật phẩm đã thay đổi'],
  quest_gone: [409, 'Việc này không còn nữa'],
  quest_log_full: [409, 'Bạn đang nhận đủ số việc rồi'],
  quest_duplicate: [409, 'Bạn đang làm một việc y như vậy'],
  quest_not_done: [409, 'Việc này chưa xong'],
  not_enough_gold: [409, 'Bạn không đủ vàng'],
  out_of_stock: [409, 'Kho không còn đủ hàng'],
  price_changed: [409, 'Giá vừa thay đổi, hãy xem lại'],
  overloaded: [503, 'Máy chủ đang quá tải, thử lại sau ít giây'],
};

export interface HttpApiDeps {
  readonly config: ServerConfig;
  readonly store: GameStore | null;
  /** Process is alive and its loop is turning. */
  healthy(): boolean;
  /** Prometheus text format. */
  metrics(): string;
  /** The administrator's page; needs `config.adminToken`. */
  readonly admin?: AdminPage | null;
  /** Additional JSON endpoints, keyed by `METHOD /path`. */
  readonly routes?: Readonly<Record<string, Route>>;
}

export interface RouteContext {
  /** Signed-in account; asking for it answers 401 when there is none. */
  account(): Promise<string>;
  body(): Promise<Record<string, unknown>>;
  readonly query: URLSearchParams;
}

export type Route = (ctx: RouteContext) => Promise<unknown>;

const publicCharacter = (c: CharacterRecord) => ({ id: c.id, name: c.name, level: c.level, exp: c.exp });

function text(body: Record<string, unknown>, key: string): string {
  const v = body[key];
  if (typeof v !== 'string') throw new HttpError(400, 'invalid_request', `Thiếu trường ${key}`);
  return v;
}

export function characterIdFrom(body: Record<string, unknown>): string {
  const id = text(body, 'characterId');
  if (!isUuid(id)) throw new HttpError(404, 'not_found', 'Không tìm thấy nhân vật');
  return id;
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  // Requiring JSON makes browsers preflight cross-site requests, which `isOriginAllowed` then refuses.
  if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) {
    throw new HttpError(415, 'invalid_request', 'Yêu cầu phải là application/json');
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, 'payload_too_large', 'Yêu cầu quá lớn');
    chunks.push(chunk);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    parsed = null;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new HttpError(400, 'invalid_request', 'JSON không hợp lệ');
  return parsed as Record<string, unknown>;
}

function bearer(req: IncomingMessage): string | null {
  return /^Bearer ([A-Za-z0-9_-]{20,64})$/.exec(req.headers.authorization ?? '')?.[1] ?? null;
}

function sameSecret(a: string, b: string): boolean {
  const [x, y] = [Buffer.from(a), Buffer.from(b)];
  return x.length === y.length && timingSafeEqual(x, y);
}

export function createHttpApi(deps: HttpApiDeps): RequestListener {
  const { config, store } = deps;
  // Password endpoints are the expensive and guessable ones.
  const authLimit = new KeyedRateLimit(10 / 60, 10);
  const apiLimit = new KeyedRateLimit(5, 40);
  const adminLimit = new KeyedRateLimit(3, 60);

  const needStore = (): GameStore => {
    if (!store) throw new HttpError(503, 'no_accounts', 'Máy chủ này chỉ cho chơi thử');
    return store;
  };

  const routes: Record<string, (ctx: RouteContext & { readonly req: IncomingMessage; readonly ip: string }) => Promise<unknown>> = {
    ...deps.routes,
    'POST /api/register': async ({ ip, body }) => {
      if (!authLimit.take(ip)) throw new HttpError(429, 'rate_limited', 'Thử lại sau ít phút');
      const b = await body();
      const [username, password] = [text(b, 'username'), text(b, 'password')];
      if (!USERNAME.test(username)) throw new HttpError(400, 'invalid_username', 'Tên đăng nhập gồm 3 đến 32 chữ cái không dấu, số, hoặc . _ -');
      if (password.length < 8 || password.length > 128) throw new HttpError(400, 'invalid_password', 'Mật khẩu dài từ 8 đến 128 ký tự');
      await needStore().register(username, password);
      const { token } = await needStore().login(username, password);
      return { token, characters: [] };
    },
    'POST /api/login': async ({ ip, body }) => {
      if (!authLimit.take(ip)) throw new HttpError(429, 'rate_limited', 'Thử lại sau ít phút');
      const b = await body();
      const password = text(b, 'password');
      if (password.length > 128) throw new StoreError('bad_credentials');
      const { accountId, token } = await needStore().login(text(b, 'username').slice(0, 64), password);
      return { token, characters: (await needStore().listCharacters(accountId)).map(publicCharacter) };
    },
    'POST /api/logout': async ({ req }) => {
      const token = bearer(req);
      if (token) await needStore().logout(token);
      return {};
    },
    'GET /api/characters': async ({ account }) => ({ characters: (await needStore().listCharacters(await account())).map(publicCharacter) }),
    'POST /api/characters': async ({ account, body }) => {
      const accountId = await account();
      const name = text(await body(), 'name').normalize('NFC').trim().replace(/ +/g, ' ');
      if (!CHARACTER_NAME.test(name)) throw new HttpError(400, 'invalid_name', 'Tên nhân vật dài 2 đến 24 ký tự, chỉ gồm chữ, số và khoảng trắng');
      return { character: publicCharacter(await needStore().createCharacter(accountId, name, config.defaultPlayerLevel)) };
    },
  };

  const administrate = async (req: IncomingMessage, res: ServerResponse, url: URL, ip: string): Promise<void> => {
    const { admin } = deps;
    if (!admin || !config.adminToken) throw new HttpError(404, 'not_found', 'Không tìm thấy');
    if (!adminLimit.take(ip)) throw new HttpError(429, 'rate_limited', 'Bạn đang thao tác quá nhanh');
    if (req.method === 'GET' && url.pathname === '/admin') return admin.page(res);
    const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
    if (!token || !sameSecret(token, config.adminToken)) throw new HttpError(401, 'auth_required', 'Sai mã quản trị');
    const route = Object.hasOwn(admin.routes, `${req.method} ${url.pathname}`) ? admin.routes[`${req.method} ${url.pathname}`] : undefined;
    if (!route) throw new HttpError(404, 'not_found', 'Không tìm thấy');
    send(res, 200, await route({ query: url.searchParams, body: () => readJson(req), account: () => Promise.reject(new HttpError(401, 'auth_required', 'Không dùng tài khoản ở đây')) }));
  };

  const handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const path = url.pathname;
    const ip = clientIp(req, config.trustProxy);

    if (path === '/healthz') {
      send(res, deps.healthy() ? 200 : 503, { ok: deps.healthy() });
      return;
    }
    if (path === '/readyz') {
      const dbOk = store === null || (await Promise.race([store.db.query('select 1').then(() => true, () => false), new Promise<false>((r) => setTimeout(r, 2000, false).unref())]));
      const ok = deps.healthy() && dbOk;
      send(res, ok ? 200 : 503, { ok, database: dbOk });
      return;
    }
    if (path === '/metrics') {
      const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
      if (!isLoopback(ip) && !(config.metricsToken && token && sameSecret(token, config.metricsToken))) throw new HttpError(404, 'not_found', 'Không tìm thấy');
      res.writeHead(200, { 'content-type': 'text/plain; version=0.0.4; charset=utf-8' }).end(deps.metrics());
      return;
    }

    // Answers without CORS headers: no other site can read it or send it JSON.
    if (path === '/admin' || path.startsWith('/admin/')) return administrate(req, res, url, ip);

    const { origin } = req.headers;
    if (!isOriginAllowed(origin, config.allowedOrigins)) throw new HttpError(403, 'origin_refused', 'Nguồn truy cập không được phép');
    if (origin) {
      res.setHeader('access-control-allow-origin', origin);
      res.setHeader('vary', 'origin');
    }
    if (req.method === 'OPTIONS') {
      res
        .writeHead(204, {
          'access-control-allow-methods': 'GET, POST',
          'access-control-allow-headers': 'authorization, content-type',
          'access-control-max-age': '600',
        })
        .end();
      return;
    }
    const route = Object.hasOwn(routes, `${req.method} ${path}`) ? routes[`${req.method} ${path}`] : undefined;
    if (!route) throw new HttpError(404, 'not_found', 'Không tìm thấy');
    if (!apiLimit.take(ip)) throw new HttpError(429, 'rate_limited', 'Bạn đang thao tác quá nhanh');
    const result = await route({
      req,
      ip,
      query: url.searchParams,
      body: () => readJson(req),
      account: async () => {
        const token = bearer(req);
        const accountId = token ? await needStore().authenticate(token) : null;
        if (!accountId) throw new HttpError(401, 'auth_required', 'Phiên đăng nhập đã hết hạn');
        return accountId;
      },
    });
    send(res, 200, result);
  };

  return (req, res) => {
    handle(req, res).catch((err: unknown) => {
      if (res.headersSent) {
        res.end();
        return;
      }
      if (err instanceof HttpError) {
        send(res, err.status, { error: err.code, message: err.message });
      } else if (err instanceof StoreError) {
        const [status, message] = STORE_ERRORS[err.code];
        send(res, status, { error: err.code, message });
      } else {
        log('error', 'http request failed', { method: req.method, path: req.url?.split('?')[0], error: errorText(err) });
        send(res, 500, { error: 'server_error', message: 'Máy chủ đang gặp sự cố, thử lại sau' });
      }
    });
  };
}

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }).end(JSON.stringify(body));
}
