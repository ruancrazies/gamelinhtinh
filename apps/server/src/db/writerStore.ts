/**
 * Lines and tales written by a language model, and what they cost (`apps/server/src/db/writerStore.ts`). Of several
 * server processes one writes at a time: it holds a lease in `writer_state`, never a transaction, because an answer
 * takes seconds. Money is set aside before every call, so the monthly limit holds even if the process dies.
 */
import type { Tale, TalePlan } from '@shared/quests/tales';
import type { LineBook } from '@shared/quests/wording';
import type { Db } from './db.ts';

export type Purpose = 'lines' | 'tale';
export type TaleStatus = 'proposed' | 'approved' | 'rejected' | 'withdrawn';

export interface Writings {
  readonly book: LineBook;
  readonly tales: readonly Tale[];
}

export interface Wish {
  readonly key: string;
  /** Lines written for it so far, whatever became of them. */
  readonly known: readonly string[];
}

export interface WriterOverview {
  readonly paused: boolean;
  /** What went wrong last, until it works again. */
  readonly error: string | null;
  readonly resting: boolean;
  /** Somebody is writing right now. */
  readonly busy: boolean;
  /** This month, USD. */
  readonly spent: number;
  readonly calls: number;
  readonly lineCount: number;
  readonly keyCount: number;
  /** The newest. */
  readonly lines: ReadonlyArray<{ readonly id: number; readonly key: string; readonly body: string; readonly at: string }>;
  readonly tales: ReadonlyArray<{ readonly id: string; readonly status: TaleStatus; readonly plan: TalePlan; readonly because: string; readonly at: string; readonly begun: number; readonly ended: number }>;
}

export const NO_WRITINGS: Writings = { book: { linesFor: () => [] }, tales: [] };

/** Live lines kept for one occasion; newer ones push out the oldest. */
export const LINES_KEPT = 12;
/** New lines are written once an occasion with a full set came up this often since the last time. */
const USES_PER_REFILL = 60;
/** An occasion is not tried again sooner (hours). */
const RETRY_HOURS = 6;
/** Waiting for the administrator at the same time. */
export const MAX_PROPOSED = 3;

const MONTH = `called_at >= date_trunc('month', now() at time zone 'utc') at time zone 'utc'`;

export class WriterStore {
  constructor(private readonly db: Db) {}

  /** Everything the game may use now. */
  async load(): Promise<Writings> {
    const [lines, tales] = await Promise.all([
      this.db.query<{ key: string; body: string }>(`select key, body from quest_lines where status = 'live' order by id`),
      this.db.query<{ id: string; plan: TalePlan }>(`select id, plan from tales where status = 'approved' order by decided_at, id`),
    ]);
    const byKey = new Map<string, string[]>();
    for (const { key, body } of lines.rows) byKey.set(key, [...(byKey.get(key) ?? []), body]);
    return { book: { linesFor: (key) => byKey.get(key) ?? [] }, tales: tales.rows.map((t) => ({ ...t.plan, id: t.id })) };
  }

  // ------------------------------------------------------------------------- turns and money

  /** Whether this process may write for the next `seconds`. */
  async take(seconds: number): Promise<boolean> {
    const r = await this.db.query(
      `update writer_state set busy_until = now() + make_interval(secs => $1)
       where id = 1 and not paused and coalesce(busy_until <= now(), true) and coalesce(rest_until <= now(), true) returning id`,
      [seconds],
    );
    return r.rows.length > 0;
  }

  /** Ends the turn. After a failure nobody writes for `restSeconds`. */
  async release(failure: { readonly error: string; readonly restSeconds: number } | null): Promise<void> {
    await this.db.query(
      `update writer_state set busy_until = null, last_error = $1, rest_until = case when $2::int > 0 then now() + make_interval(secs => $2::int) end where id = 1`,
      [failure?.error ?? null, failure?.restSeconds ?? 0],
    );
  }

  /** Sets money aside for a call; null when the month's limit does not allow it. */
  async reserve(purpose: Purpose, model: string, cost: number, monthlyUsd: number): Promise<number | null> {
    return this.db.tx(async (q) => {
      await q.query('select 1 from writer_state where id = 1 for update');
      const spent = Number((await q.query<{ usd: number }>(`select coalesce(sum(cost_usd), 0) as usd from writer_calls where ${MONTH}`)).rows[0].usd);
      if (spent + cost > monthlyUsd) return null;
      const r = await q.query<{ id: string | number }>('insert into writer_calls (purpose, model, cost_usd) values ($1, $2, $3) returning id', [purpose, model, cost]);
      return Number(r.rows[0].id);
    });
  }

  /** `cost` null leaves what was set aside: it is not known what the call cost. */
  async settle(call: number, outcome: string, cost: number | null, usage: { readonly input: number; readonly output: number } | null): Promise<void> {
    await this.db.query('update writer_calls set outcome = $2, cost_usd = coalesce($3, cost_usd), input_tokens = $4, output_tokens = $5 where id = $1', [call, outcome, cost, usage?.input ?? null, usage?.output ?? null]);
  }

  // ------------------------------------------------------------------------- lines

  async addUses(uses: ReadonlyMap<string, number>): Promise<void> {
    if (uses.size === 0) return;
    // Sorted, so two processes never wait for each other.
    const rows = [...uses].sort(([a], [b]) => (a < b ? -1 : 1));
    await this.db.query(
      `insert into quest_line_wishes (key, uses) select * from unnest($1::text[], $2::bigint[])
       on conflict (key) do update set uses = quest_line_wishes.uses + excluded.uses`,
      [rows.map(([k]) => k), rows.map(([, n]) => n)],
    );
  }

  /** What comes up most and has the fewest words. */
  async wishes(limit: number): Promise<Wish[]> {
    const r = await this.db.query<{ key: string; known: string[] | null }>(
      `select w.key, (select array_agg(body order by id desc) from quest_lines l where l.key = w.key) as known
       from quest_line_wishes w
       where w.uses > 0 and coalesce(w.tried_at < now() - make_interval(hours => $2), true)
         and (w.uses >= $3 or (select count(*) from quest_lines l where l.key = w.key and l.status = 'live') < $4)
       order by (select count(*) from quest_lines l where l.key = w.key and l.status = 'live'), w.uses desc, w.key limit $1`,
      [limit, RETRY_HOURS, USES_PER_REFILL, LINES_KEPT / 2],
    );
    return r.rows.map((x) => ({ key: x.key, known: x.known ?? [] }));
  }

  /** Stores what was written for an occasion, which may be nothing. Returns how many lines are new. */
  async addLines(key: string, model: string, lines: readonly string[]): Promise<number> {
    return this.db.tx(async (q) => {
      await q.query('update quest_line_wishes set uses = 0, tried_at = now() where key = $1', [key]);
      const r = await q.query('insert into quest_lines (key, body, model) select $1, body, $2 from unnest($3::text[]) as body on conflict do nothing returning id', [key, model, [...lines]]);
      await q.query(
        `update quest_lines set status = 'worn' where key = $1 and status = 'live' and id not in (select id from quest_lines where key = $1 and status = 'live' order by id desc limit $2)`,
        [key, LINES_KEPT],
      );
      return r.rows.length;
    });
  }

  // ------------------------------------------------------------------------- tales

  /** Whether it is time to think of a new tale; if so, the next time is `everySeconds` from now. */
  async taleDue(everySeconds: number): Promise<boolean> {
    const r = await this.db.query(
      `update writer_state set tales_at = now() where id = 1 and coalesce(tales_at <= now() - make_interval(secs => $1), true)
         and (select count(*) from tales where status = 'proposed') < $2 returning id`,
      [everySeconds, MAX_PROPOSED],
    );
    return r.rows.length > 0;
  }

  /** The call for a tale never got through, so it is still due. */
  async taleMissed(): Promise<void> {
    await this.db.query('update writer_state set tales_at = null where id = 1');
  }

  async propose(plan: TalePlan, because: string, model: string): Promise<string> {
    return (await this.db.query<{ id: string }>('insert into tales (plan, because, model) values ($1, $2, $3) returning id', [JSON.stringify(plan), because, model])).rows[0].id;
  }

  async taleTitles(limit: number): Promise<Array<{ title: string; status: TaleStatus }>> {
    return (await this.db.query<{ title: string; status: TaleStatus }>(`select plan ->> 'title' as title, status from tales order by proposed_at desc, id limit $1`, [limit])).rows;
  }

  /** Which work people took and finished lately, for whoever thinks of more. */
  async popularity(days: number): Promise<Array<{ goal: string; offered: number; accepted: number; claimed: number }>> {
    const r = await this.db.query<Record<'offered' | 'accepted' | 'claimed', string | number> & { goal: string }>(
      `select (objective ->> 'kind') || ':' || coalesce(objective ->> 'monster', objective ->> 'item', '') as goal,
         count(*) as offered, count(accepted_at) as accepted, count(*) filter (where status = 'claimed') as claimed
       from character_quests where offered_at > now() - make_interval(days => $1) group by 1 order by count(accepted_at) desc, 1 limit 20`,
      [days],
    );
    return r.rows.map((x) => ({ goal: x.goal, offered: Number(x.offered), accepted: Number(x.accepted), claimed: Number(x.claimed) }));
  }

  // ------------------------------------------------------------------------- the administrator

  /** False when it is not in a state that allows this. */
  async decide(id: string, to: 'approved' | 'rejected' | 'withdrawn'): Promise<boolean> {
    const from: TaleStatus = to === 'withdrawn' ? 'approved' : 'proposed';
    return (await this.db.query('update tales set status = $2, decided_at = now() where id = $1 and status = $3 returning id', [id, to, from])).rows.length > 0;
  }

  async removeLine(id: number): Promise<boolean> {
    return (await this.db.query(`update quest_lines set status = 'removed' where id = $1 and status = 'live' returning id`, [id])).rows.length > 0;
  }

  async pause(paused: boolean): Promise<void> {
    await this.db.query('update writer_state set paused = $1 where id = 1', [paused]);
  }

  /** Think of a tale, and try again after a failure, without waiting. */
  async hurry(): Promise<void> {
    await this.db.query('update writer_state set tales_at = null, rest_until = null where id = 1');
  }

  async overview(): Promise<WriterOverview> {
    const [state, spent, counts, lines, tales] = await Promise.all([
      this.db.query<{ paused: boolean; last_error: string | null; resting: boolean; busy: boolean }>('select paused, last_error, coalesce(rest_until > now(), false) as resting, coalesce(busy_until > now(), false) as busy from writer_state where id = 1'),
      this.db.query<{ usd: number; calls: string | number }>(`select coalesce(sum(cost_usd), 0) as usd, count(*) as calls from writer_calls where ${MONTH}`),
      this.db.query<{ lines: string | number; keys: string | number }>(`select count(*) as lines, count(distinct key) as keys from quest_lines where status = 'live'`),
      this.db.query<{ id: string | number; key: string; body: string; created_at: Date | string }>(`select id, key, body, created_at from quest_lines where status = 'live' order by id desc limit 40`),
      this.db.query<{ id: string; status: TaleStatus; plan: TalePlan; because: string; proposed_at: Date | string; begun: string | number; ended: string | number }>(
        `select t.id, t.status, t.plan, t.because, t.proposed_at,
           (select count(distinct character_id) from character_quests cq where cq.tale_id = t.id and cq.accepted_at is not null) as begun,
           (select count(*) from character_quests cq where cq.tale_id = t.id and cq.status = 'claimed' and cq.tale_step = jsonb_array_length(t.plan -> 'steps') - 1) as ended
         from tales t where t.status in ('proposed', 'approved') order by t.status desc, t.proposed_at desc, t.id limit 40`,
      ),
    ]);
    const s = state.rows[0];
    return {
      paused: s.paused,
      error: s.last_error,
      resting: s.resting,
      busy: s.busy,
      spent: Number(spent.rows[0].usd),
      calls: Number(spent.rows[0].calls),
      lineCount: Number(counts.rows[0].lines),
      keyCount: Number(counts.rows[0].keys),
      lines: lines.rows.map((l) => ({ id: Number(l.id), key: l.key, body: l.body, at: new Date(l.created_at).toISOString() })),
      tales: tales.rows.map((t) => ({ id: t.id, status: t.status, plan: t.plan, because: t.because, at: new Date(t.proposed_at).toISOString(), begun: Number(t.begun), ended: Number(t.ended) })),
    };
  }
}
