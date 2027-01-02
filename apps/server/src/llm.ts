/**
 * Calls a Gemini model for structured text (`apps/server/src/llm.ts`). One request, one JSON answer. Nothing is stored at
 * the provider, and the key travels in a header only, never in an address, an error or a log.
 */

/** USD per million tokens, input and output (thinking counts as output). https://ai.google.dev/gemini-api/docs/pricing, 2026-12-26. */
export const MODEL_PRICES: Readonly<Record<string, readonly [input: number, output: number]>> = {
  'gemini-3.1-flash-lite': [0.25, 1.5],
  'gemini-3.5-flash-lite': [0.3, 2.5],
  'gemini-helium': [1.5, 7.5],
  'gemini-4-hydrogen': [1.5, 7.5],
  'gemini-4-neon': [3, 15],
  'gemini-4-carbon': [4, 20],
};

export interface LlmRequest {
  readonly model: string;
  readonly system: string;
  readonly prompt: string;
  /** JSON schema of the answer. */
  readonly schema: object;
  /** Thinking included. */
  readonly maxTokens: number;
  readonly thinking: 'low' | 'medium' | 'high';
  readonly timeoutMs: number;
}

export interface LlmUsage {
  readonly input: number;
  readonly output: number;
}

export interface LlmReply {
  /** Null when the answer was cut off, refused or not JSON. */
  readonly json: unknown;
  readonly usage: LlmUsage | null;
}

export class LlmError extends Error {
  constructor(
    message: string,
    /** HTTP status; null when no answer came. */
    readonly status: number | null,
  ) {
    super(message);
  }
  /** Answered with an error, which is not charged (https://ai.google.dev/gemini-api/docs/billing). */
  get free(): boolean {
    return this.status !== null && this.status >= 400;
  }
}

export const costOf = (model: string, { input, output }: LlmUsage): number => (input * MODEL_PRICES[model][0] + output * MODEL_PRICES[model][1]) / 1e6;

/** The most a request can cost. No tokenizer here: a token is hardly ever shorter than one and a half characters. */
export const worstCost = (r: LlmRequest): number => costOf(r.model, { input: Math.ceil((r.system.length + r.prompt.length + JSON.stringify(r.schema).length) / 1.5), output: r.maxTokens });

export const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/interactions';

interface Interaction {
  readonly status?: string;
  readonly steps?: ReadonlyArray<{ readonly type?: string; readonly content?: ReadonlyArray<{ readonly type?: string; readonly text?: string }> }>;
  readonly usage?: { readonly total_input_tokens?: number; readonly total_output_tokens?: number; readonly total_thought_tokens?: number };
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

export class Gemini {
  constructor(
    private readonly key: string,
    private readonly url = GEMINI_URL,
  ) {}

  async ask(r: LlmRequest, signal: AbortSignal): Promise<LlmReply> {
    let res: Response;
    let body: unknown;
    try {
      res = await fetch(this.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': this.key, 'api-revision': '2026-05-20' },
        body: JSON.stringify({
          model: r.model,
          system_instruction: r.system,
          input: r.prompt,
          store: false,
          response_format: { type: 'text', mime_type: 'application/json', schema: r.schema },
          generation_config: { max_output_tokens: r.maxTokens, thinking_level: r.thinking },
        }),
        redirect: 'error',
        signal: AbortSignal.any([signal, AbortSignal.timeout(r.timeoutMs)]),
      });
      body = parse(await res.text());
    } catch (err) {
      throw new LlmError(err instanceof Error && err.name === 'TimeoutError' ? 'Gemini không trả lời kịp' : 'Không gọi được Gemini', null);
    }
    if (!res.ok) {
      const code = (body as { error?: { status?: unknown; code?: unknown } } | null)?.error;
      const name = [code?.status, code?.code].find((c) => typeof c === 'string' && /^\w{1,40}$/.test(c));
      throw new LlmError(`Gemini từ chối: ${res.status}${name ? ` ${String(name)}` : ''}`, res.status);
    }
    const { status, steps = [], usage } = (body ?? {}) as Interaction;
    const text = steps.filter((s) => s.type === 'model_output').flatMap((s) => s.content ?? []).map((c) => (c.type === 'text' ? (c.text ?? '') : '')).join('');
    return {
      json: status === 'completed' ? parse(text) : null,
      usage: usage?.total_input_tokens === undefined ? null : { input: usage.total_input_tokens, output: (usage.total_output_tokens ?? 0) + (usage.total_thought_tokens ?? 0) },
    };
  }
}
