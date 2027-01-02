/**
 * Has a language model write lines and tales in the background (`apps/server/src/writer.ts`). The game never waits for
 * it: whatever passes the rules in `@shared/quests/wording` is stored and used from then on, tales only once the
 * administrator approves. The model is told about the world, never about players.
 */
import { ITEMS, MONSTERS } from '@shared/gameData';
import { GANGS, TRAVELLERS } from '@shared/livingWorld/cast';
import { roadName } from '@shared/livingWorld/convoy';
import { QUEST_GIVERS, type QuestGiver } from '@shared/quests/givers';
import { surveyPrey, type Prey } from '@shared/quests/questRules';
import { readTale, TALE_LINE_LENGTH, TALE_STEPS, taleSetting, TITLE_LENGTH } from '@shared/quests/tales';
import { itemName, LINE_LENGTH, lineProblem, monsterName, readLineKey } from '@shared/quests/wording';
import { SeededRNG } from '@shared/rng';
import type { WorldStore } from './db/worldStore.ts';
import type { Purpose, Wish, WriterStore } from './db/writerStore.ts';
import { costOf, LlmError, worstCost, type Gemini, type LlmRequest } from './llm.ts';
import { errorText, log } from './log.ts';

export interface WriterOptions {
  readonly seed: number;
  readonly monthlyUsd: number;
  readonly linesModel: string;
  readonly talesModel: string;
  /** Time between two new tales (s); 0 = none. */
  readonly taleSeconds: number;
}

const LOOK_MS = 60_000;
/** Longer than everything one turn may take (s). */
const LEASE_SECONDS = 600;
const WISHES_PER_TURN = 4;
const LINES_PER_WISH = 6;
const GIVERS_PER_TALE = 5;
const POPULAR_DAYS = 14;
/** Rest after a failure (s): short when it may pass by itself, long when somebody has to look at it. */
const REST = { busy: 600, refused: 3600, broke: 3600 } as const;

const STYLE = `Bạn viết tiếng Việt cho một game nhập vai trực tuyến có bối cảnh giả tưởng trung cổ. Câu văn tự nhiên, ngắn gọn, đúng giọng người trong cảnh, không sáo rỗng.
Các điều sau do luật của game quyết định, nên tuyệt đối không nhắc tới: phần thưởng, tiền, vàng, kinh nghiệm, cấp độ, số lượng, con số dưới mọi dạng chữ số, hướng đi, khoảng cách, thời hạn, phím bấm.
Không đặt tên riêng cho người hay nơi chốn nào; chỉ viết hoa chữ đầu câu và những tên đã cho. Không dùng biểu tượng, ngoặc vuông, chữ nước ngoài hay ngôn ngữ mạng. Người chơi được gọi là "bạn", không bao giờ là "ngươi".`;

const LINES_SCHEMA = { type: 'object', properties: { lines: { type: 'array', items: { type: 'string' } } }, required: ['lines'] } as const;

/** What the game may put in each gap, so that a line reads well around it. */
const EXAMPLES: Readonly<Record<string, string | number>> = {
  monster: 'Kobold',
  item: 'Sắt',
  who: TRAVELLERS[0].name,
  gang: GANGS[0].name,
  to: 'Mercato',
  road: 'Hub City – Mercato',
  region: 'Đồng Bằng Hoàng Kim',
  place: 'Hub City',
  deaths: 3,
};

export function linesRequest(wish: Wish, model: string): LlmRequest {
  const { occasion, subject } = readLineKey(wish.key)!;
  const monster = occasion.subject === 'monster' ? MONSTERS.get(subject!)! : null;
  const item = occasion.subject === 'item' ? ITEMS.get(subject!)! : null;
  const filled = { ...EXAMPLES, ...(monster ? { monster: monster.nameVi } : {}), ...(item ? { item: item.name } : {}) };
  return {
    model,
    system: STYLE,
    prompt: JSON.stringify({
      viec: `Viết ${LINES_PER_WISH} câu thoại khác hẳn nhau cho tình huống dưới đây. Mỗi câu dài ${LINE_LENGTH.join(' đến ')} ký tự.`,
      tinh_huong: occasion.about,
      cau_mau: occasion.lines,
      nguoi_choi_se_thay: occasion.lines.map((l) => l.replace(/\{(\w+)\}/g, (_, name: string) => String(filled[name as keyof typeof filled]))),
      cho_trong: 'Các phần trong ngoặc nhọn ở câu mẫu là chỗ game điền tên vào. Mỗi câu của bạn phải có đủ đúng các chỗ trống đó, mỗi chỗ một lần, viết y nguyên. Không tự viết tên riêng, tên quái hay tên vật phẩm nào khác. Phần "nguoi_choi_se_thay" chỉ để bạn hình dung câu sau khi game điền tên, đừng chép tên ở đó vào câu. Từ đứng cạnh phải khớp, ví dụ tên băng cướp đã có chữ "Băng" thì không viết "bọn" hay "lũ" ở trước.',
      giong: 'Như người thật buột miệng nói, dùng từ thông dụng và đúng chính tả, mỗi câu một ý hay chi tiết riêng. Không ghép chữ cho kêu. Không bịa tin tức hay sự kiện mà tình huống không nêu.',
      ...(monster ? { quai: { ten: monster.nameVi, mo_ta: monster.description, tap_tinh: monster.behavior, hoat_dong: monster.activeTime } } : {}),
      ...(item ? { vat_pham: { ten: item.name, mo_ta: item.description } } : {}),
      da_co: wish.known.slice(0, 20),
    }),
    schema: LINES_SCHEMA,
    maxTokens: 2000,
    thinking: 'low',
    timeoutMs: 60_000,
  };
}

/** The lines worth keeping out of an answer. */
export function usableLines(wish: Wish, json: unknown): string[] {
  const { id, occasion } = readLineKey(wish.key)!;
  const lines = (json as { lines?: unknown } | null)?.lines;
  if (!Array.isArray(lines)) return [];
  const old = new Set([...occasion.lines, ...wish.known]);
  const clean = lines.filter((l): l is string => typeof l === 'string').map((l) => l.normalize('NFC').trim());
  return [...new Set(clean)].filter((l) => !old.has(l) && lineProblem(id, l) === null).slice(0, LINES_PER_WISH);
}

const text = { type: 'string' } as const;
const TALE_SCHEMA = {
  type: 'object',
  properties: {
    giverId: text,
    title: text,
    because: { type: 'string', description: 'Một câu giải thích cho người quản trị vì sao chuỗi này hợp với thế giới lúc này' },
    steps: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: ['kill', 'gather', 'visit'] },
          monster: { type: 'string', description: 'id của quái trong danh sách của nơi đó. Bước nào cũng phải có, kể cả visit: đó là quái sống ở chỗ cần tới' },
          item: { type: 'string', description: 'id của vật phẩm, chỉ khi kind là gather, nếu không thì để rỗng' },
          count: { type: 'integer', description: 'Trong khoảng min đến max đã cho; visit thì ghi 1' },
          look: { type: 'string', enum: ['cart', 'fire', 'pack', 'tracks'], description: 'Cảnh vật ở nơi cần tới khi kind là visit: xe hỏng, bếp lửa, túi hành lý, dấu chân' },
          title: text,
          line: { type: 'string', description: 'Lời người quản sự nói khi giao bước này' },
          found: { type: 'string', description: 'Lời kể cảnh người chơi thấy khi tới nơi, chỉ khi kind là visit, nếu không thì để rỗng' },
        },
        required: ['kind', 'monster', 'item', 'count', 'look', 'title', 'line', 'found'],
      },
    },
  },
  required: ['giverId', 'title', 'because', 'steps'],
} as const;

export interface TaleContext {
  readonly places: ReadonlyArray<{ readonly giver: QuestGiver; readonly prey: readonly Prey[] }>;
  readonly history: readonly string[];
  readonly dangerousRoads: readonly string[];
  readonly popular: ReadonlyArray<{ readonly goal: string; readonly offered: number; readonly accepted: number; readonly claimed: number }>;
  readonly titles: ReadonlyArray<{ readonly title: string; readonly status: string }>;
}

const goalName = (goal: string): string => {
  const [kind, id] = goal.split(':');
  return kind === 'kill' ? `diệt ${monsterName(id)}` : kind === 'gather' ? `thu thập ${itemName(id)}` : kind === 'visit' ? 'đi xem một nơi' : kind === 'trace' ? 'điều tra' : 'việc theo sự kiện';
};

export function taleRequest(c: TaleContext, model: string): LlmRequest {
  return {
    model,
    system: STYLE,
    prompt: JSON.stringify({
      viec: `Nghĩ một chuỗi quest gồm ${TALE_STEPS.join(' đến ')} bước, kể một câu chuyện nhỏ có mở đầu, diễn biến và kết thúc. Cả chuỗi do một người quản sự ở một nơi giao, từng bước một.`,
      quy_tac: [
        'Chỉ chọn một nơi trong danh sách "noi" và chỉ dùng quái, vật phẩm của nơi đó, ghi đúng id. Số lượng nằm trong khoảng đã cho.',
        'Hai bước không được trùng mục tiêu. Các quái trong một chuỗi nên có cấp gần nhau.',
        'Trong lời văn chỉ được nhắc tên nơi đó, tên các quái và vật phẩm có trong chuỗi. Không đặt tên riêng cho ai, hãy gọi theo nghề hay quan hệ, ví dụ "người thợ rèn".',
        'Câu chuyện không được khẳng định điều gì làm thế giới thay đổi, ví dụ ai đó đã chết, thành bị phá hay quái đã tuyệt chủng.',
        `Tên chuỗi và tên bước dài ${TITLE_LENGTH.join(' đến ')} ký tự. Mỗi đoạn "line" và "found" dài ${TALE_LINE_LENGTH.join(' đến ')} ký tự.`,
        'Khác với những chuỗi trong "da_co". Chuỗi có trạng thái rejected là loại người quản trị không thích.',
      ],
      noi: c.places.map(({ giver, prey }) => taleSetting(giver, prey)),
      chuyen_vua_xay_ra: c.history,
      duong_nguy_hiem: c.dangerousRoads,
      nguoi_choi_hay_nhan: c.popular.map((p) => ({ viec: goalName(p.goal), moi: p.offered, nhan: p.accepted, xong: p.claimed })),
      da_co: c.titles,
    }),
    schema: TALE_SCHEMA,
    maxTokens: 6000,
    thinking: 'low',
    timeoutMs: 120_000,
  };
}

/** Out of money for this month. */
class Broke extends Error {}

export class Writer {
  constructor(
    private readonly store: WriterStore,
    private readonly world: WorldStore | null,
    private readonly llm: Pick<Gemini, 'ask'>,
    private readonly opts: WriterOptions,
  ) {}

  /** One turn: a few occasions, then perhaps a tale. Returns whether there is anything new to use or to look at. */
  async turn(signal: AbortSignal): Promise<boolean> {
    if (!(await this.store.take(LEASE_SECONDS))) return false;
    let news = false;
    let failure: { error: string; restSeconds: number } | null = null;
    try {
      for (const wish of await this.store.wishes(WISHES_PER_TURN)) news = (await this.writeLines(wish, signal)) || news;
      if (this.opts.taleSeconds > 0 && (await this.store.taleDue(this.opts.taleSeconds))) {
        try {
          news = (await this.writeTale(signal)) || news;
        } catch (err) {
          // Turned away at the door: have another go after the rest instead of the next day.
          if (err instanceof Broke || (err instanceof LlmError && err.free)) await this.store.taleMissed();
          throw err;
        }
      }
    } catch (err) {
      if (err instanceof Broke) failure = { error: 'Đã chạm mức chi của tháng này', restSeconds: REST.broke };
      else if (err instanceof LlmError) failure = { error: err.message, restSeconds: err.free && err.status! < 500 && err.status !== 429 ? REST.refused : REST.busy };
      else failure = { error: 'Lỗi trong máy chủ, xem log', restSeconds: REST.busy };
      if (!signal.aborted) log('warn', 'writing failed', { error: errorText(err) });
    }
    await this.store.release(signal.aborted ? null : failure);
    return news;
  }

  private async ask(purpose: Purpose, request: LlmRequest, signal: AbortSignal): Promise<{ json: unknown; done: (outcome: string) => Promise<void> }> {
    const call = await this.store.reserve(purpose, request.model, worstCost(request), this.opts.monthlyUsd);
    if (call === null) throw new Broke('monthly limit reached');
    try {
      const { json, usage } = await this.llm.ask(request, signal);
      return { json, done: (outcome) => this.store.settle(call, outcome, usage && costOf(request.model, usage), usage) };
    } catch (err) {
      await this.store.settle(call, 'failed', err instanceof LlmError && err.free ? 0 : null, null);
      throw err;
    }
  }

  private async writeLines(wish: Wish, signal: AbortSignal): Promise<boolean> {
    // Left over from game data that has changed since.
    if (!readLineKey(wish.key)) return (await this.store.addLines(wish.key, '', [])) > 0;
    const { json, done } = await this.ask('lines', linesRequest(wish, this.opts.linesModel), signal);
    const lines = usableLines(wish, json);
    const added = await this.store.addLines(wish.key, this.opts.linesModel, lines);
    await done(`${added} câu dùng được`);
    log('info', 'lines written', { key: wish.key, added });
    return added > 0;
  }

  private async writeTale(signal: AbortSignal): Promise<boolean> {
    const { seed } = this.opts;
    const rng = new SeededRNG(Date.now() >>> 0);
    const places: Array<{ giver: QuestGiver; prey: Prey[] }> = [];
    const people = QUEST_GIVERS.filter((g) => g.trades);
    while (places.length < GIVERS_PER_TALE && people.length > 0) {
      const [giver] = people.splice(rng.int(0, people.length - 1), 1);
      const prey = surveyPrey(giver, seed);
      if (prey.length >= 2) places.push({ giver, prey });
      // The survey is heavy and the game runs on this thread.
      await new Promise((r) => setImmediate(r));
    }
    const [history, roads, popular, titles] = await Promise.all([this.world?.history(15) ?? [], this.world?.roads() ?? [], this.store.popularity(POPULAR_DAYS), this.store.taleTitles(40)]);
    const context: TaleContext = { places, history: history.map((h) => h.text), dangerousRoads: roads.filter((r) => r.danger > 0.4).map((r) => roadName(r.road)), popular, titles };
    const { json, done } = await this.ask('tale', taleRequest(context, this.opts.talesModel), signal);
    const read = readTale(json, (giver) => places.find((p) => p.giver.id === giver.id)?.prey ?? []);
    if ('problem' in read) {
      await done(`bỏ: ${read.problem}`.slice(0, 200));
      log('info', 'tale turned down', { problem: read.problem });
      return false;
    }
    const { because } = json as { because?: unknown };
    const id = await this.store.propose(read.plan, typeof because === 'string' ? because.slice(0, 300) : '', this.opts.talesModel);
    await done('đã đề xuất');
    log('info', 'tale proposed', { id, title: read.plan.title });
    return true;
  }
}

/** Returns functions to have a turn now, and to stop. */
export function startWriter(writer: Writer, onNews: () => Promise<void>): { now(): void; stop(): Promise<void> } {
  const abort = new AbortController();
  let current: Promise<unknown> | null = null;
  const run = () => {
    if (current || abort.signal.aborted) return;
    current = writer
      .turn(abort.signal)
      .then((news) => (news ? onNews() : undefined))
      .catch((err: unknown) => log('warn', 'writer failed', { error: errorText(err) }))
      .finally(() => {
        current = null;
      });
  };
  run();
  const timer = setInterval(run, LOOK_MS);
  return {
    now: run,
    stop: async () => {
      clearInterval(timer);
      abort.abort();
      await current;
    },
  };
}
