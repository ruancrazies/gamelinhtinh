/** Accounts and characters over HTTP (`apps/client/src/net/accountApi.ts`). Errors carry a message for the player. */

export interface CharacterSummary {
  readonly id: string;
  readonly name: string;
  readonly level: number;
}

export interface SignedIn {
  readonly token: string;
  readonly characters: readonly CharacterSummary[];
}

export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const TIMEOUT_MS = 12_000;

const isLocalHost = (host: string): boolean => host === 'localhost' || host === '[::1]' || host.endsWith('.localhost') || /^127\./.test(host);

export class AccountApi {
  private readonly origin: string;
  /** A password typed here would cross the network unencrypted. */
  readonly insecure: boolean;

  /** @param serverUrl WebSocket address of any shard; the API lives on the same origin. */
  constructor(serverUrl: string) {
    const url = new URL(serverUrl.replace(/^ws/i, 'http'));
    this.origin = url.origin;
    this.insecure = url.protocol === 'http:' && !isLocalHost(url.hostname);
  }

  register(username: string, password: string): Promise<SignedIn> {
    return this.call('POST', '/api/register', { username, password });
  }

  login(username: string, password: string): Promise<SignedIn> {
    return this.call('POST', '/api/login', { username, password });
  }

  async logout(token: string): Promise<void> {
    await this.call('POST', '/api/logout', {}, token);
  }

  async characters(token: string): Promise<readonly CharacterSummary[]> {
    return (await this.call<{ characters: CharacterSummary[] }>('GET', '/api/characters', undefined, token)).characters;
  }

  async createCharacter(token: string, name: string): Promise<CharacterSummary> {
    return (await this.call<{ character: CharacterSummary }>('POST', '/api/characters', { name }, token)).character;
  }

  /** Address of the shard the character should connect to. */
  async enter(token: string, characterId: string): Promise<string> {
    return (await this.call<{ url: string }>('POST', '/api/enter', { characterId }, token)).url;
  }

  private async call<T>(method: string, path: string, body?: unknown, token?: string): Promise<T> {
    let res: Response;
    try {
      res = await fetch(this.origin + path, {
        method,
        headers: { ...(body !== undefined && { 'content-type': 'application/json' }), ...(token && { authorization: `Bearer ${token}` }) },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new ApiError('unreachable', 'Không kết nối được máy chủ');
    }
    const data = (await res.json().catch(() => null)) as { error?: string; message?: string } | null;
    if (!res.ok || data === null) throw new ApiError(data?.error ?? 'server_error', data?.message ?? 'Máy chủ đang gặp sự cố, thử lại sau');
    return data as T;
  }
}
