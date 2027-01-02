/**
 * What the server has learned about quests (`apps/server/src/db/tuningStore.ts`): the numbers in use and every change
 * ever made to them, with its reason. The rules are in `@shared/quests/tuning`. Whoever changes a number holds the
 * `tuning_state` row, so of several server processes only one learns at a time and revisions follow each other.
 */
import { LEARN_DAYS, lessons, LEVEL_BANDS, TUNED_MOMENTS, TUNING_LIMITS, tuningKind, type Evidence, type Lesson, type Tuning } from '@shared/quests/tuning';
import type { Db, Queryable } from './db.ts';

export interface TunedValue {
  readonly key: string;
  readonly value: number;
  readonly locked: boolean;
  readonly revision: number;
}

export interface TuningChange {
  readonly revision: number;
  readonly at: string;
  readonly author: 'server' | 'admin';
  readonly action: string;
  readonly key: string | null;
  readonly before: number | null;
  readonly after: number | null;
  readonly because: string;
  readonly evidence: Evidence | null;
}

type ValueAction = 'learn' | 'reset' | 'revert';

/**
 * Votes under each key since it last changed: one row per key, every account weighing the same. A quest given up
 * without a fight or a kill says nothing about how hard it was; goods in the bag are not recorded, so for gathering
 * only giving up within ten minutes counts as a change of mind. Parts of a tale were settled by hand and teach nothing.
 */
const EVIDENCE = `
  with recent as (
    select c.account_id, cq.status, cq.source, cq.deaths, cq.tuning_revision, cq.accepted_at is not null as accepted,
      cq.objective ->> 'kind' as kind,
      (cq.objective ->> 'kind') || ':' || coalesce(cq.objective ->> 'monster', cq.objective ->> 'item') as goal,
      ($2::int[])[width_bucket(cq.level, $2::int[])] as band,
      cq.accepted_at is not null and (cq.status = 'claimed' or cq.deaths > 0 or cq.progress > 0
        or (cq.objective ->> 'kind' = 'gather' and cq.finished_at - cq.accepted_at > interval '10 minutes')) as tried
    from character_quests cq join characters c on c.id = cq.character_id
    where cq.offered_at > now() - make_interval(days => $1) and cq.status in ('claimed', 'abandoned', 'expired', 'declined') and cq.tale_id is null
  ), votes as (
    select 'amount|' || goal || '|' || band as key, account_id, tuning_revision, (status = 'claimed')::int as good, deaths
      from recent where kind in ('kill', 'gather') and tried
    union all
    select 'time|' || kind, account_id, tuning_revision, (status <> 'expired')::int, 0
      from recent where kind in ('kill', 'gather') and tried
    union all
    select 'appeal|' || goal, account_id, tuning_revision, accepted::int, 0
      from recent where kind in ('kill', 'gather') and source = 'giver'
    union all
    select 'chance|' || source, account_id, tuning_revision, accepted::int, 0
      from recent where source = any($3::text[])
  ), accounts as (
    select v.key, v.account_id, avg(v.good) as rate, avg(v.deaths) as deaths
    from votes v left join quest_tuning t on t.key = v.key
    where not coalesce(t.locked, false) and v.tuning_revision >= coalesce(t.revision, 0)
    group by v.key, v.account_id
  )
  select key, count(*) as accounts, avg(rate) as rate, avg(deaths) as deaths from accounts group by key order by key`;

export class TuningStore {
  constructor(private readonly db: Db) {}

  /** The numbers to use now. One statement, so the revision fits the values. */
  async load(): Promise<Tuning> {
    const r = await this.db.query<{ revision: string | number; key: string | null; value: number | null }>(
      'select (select coalesce(max(revision), 0) from quest_tuning_log) as revision, t.key, t.value from (select 1) one left join quest_tuning t on true',
    );
    const values = new Map(r.rows.flatMap((x) => (x.key === null ? [] : [[x.key, Number(x.value)] as const])));
    return { revision: Number(r.rows[0].revision), values };
  }

  /** Learns from what happened, unless it is paused, another process is at it, or it was done less than `everySeconds` ago. */
  async learn(everySeconds: number): Promise<Lesson[]> {
    return this.db.tx(async (q) => {
      const mine = await q.query(
        `select 1 from tuning_state where id = 1 and not paused and (learned_at is null or learned_at <= now() - make_interval(secs => $1)) for update skip locked`,
        [everySeconds],
      );
      if (mine.rows.length === 0) return [];
      await q.query('update tuning_state set learned_at = now() where id = 1');
      const r = await q.query<{ key: string; accounts: string | number; rate: string | number; deaths: string | number }>(EVIDENCE, [LEARN_DAYS, [...LEVEL_BANDS], [...TUNED_MOMENTS]]);
      const evidence = r.rows.map((e) => ({ key: e.key, accounts: Number(e.accounts), rate: Number(e.rate), deaths: Number(e.deaths) }));
      const now = await this.values(q);
      const learned = lessons(evidence, (key) => now.get(key)?.value);
      for (const l of learned) await this.change(q, 'server', 'learn', l.key, l.before, l.after, l.because, l.evidence);
      return learned;
    });
  }

  // ------------------------------------------------------------------------- the administrator

  /** False when the key means nothing. */
  async lock(key: string, locked: boolean): Promise<boolean> {
    const kind = tuningKind(key);
    if (!kind) return false;
    await this.exclusively(async (q) => {
      const r = await q.query(
        `insert into quest_tuning (key, value, locked) values ($1, $2, $3)
         on conflict (key) do update set locked = excluded.locked where quest_tuning.locked <> excluded.locked returning key`,
        [key, TUNING_LIMITS[kind].neutral, locked],
      );
      if (r.rows.length > 0) await this.note(q, locked ? 'lock' : 'unlock', key, locked ? 'Người quản trị khóa' : 'Người quản trị mở khóa');
    });
    return true;
  }

  /** Puts one number back to where it was before anything was learned. */
  async reset(key: string): Promise<boolean> {
    const kind = tuningKind(key);
    if (!kind) return false;
    await this.exclusively(async (q) => {
      const known = (await this.values(q)).get(key);
      const { neutral } = TUNING_LIMITS[kind];
      if (known && known.value !== neutral) await this.change(q, 'admin', 'reset', key, known.value, neutral, 'Người quản trị đưa về mặc định');
    });
    return true;
  }

  async pause(paused: boolean): Promise<void> {
    await this.exclusively(async (q) => {
      const r = await q.query('update tuning_state set paused = $1 where id = 1 and paused <> $1 returning id', [paused]);
      if (r.rows.length > 0) await this.note(q, paused ? 'pause' : 'resume', null, paused ? 'Người quản trị tạm dừng việc tự học' : 'Người quản trị cho tự học lại');
    });
  }

  /** Makes every unlocked number what it was right after `revision` (0 = before anything was learned). Returns how many changed; null when there is no such revision. */
  async revert(revision: number): Promise<number | null> {
    return this.exclusively(async (q) => {
      if (revision !== 0 && (await q.query('select 1 from quest_tuning_log where revision = $1', [revision])).rows.length === 0) return null;
      const r = await q.query<{ key: string; after: number }>(
        'select distinct on (key) key, after from quest_tuning_log where revision <= $1 and after is not null order by key, revision desc',
        [revision],
      );
      const then = new Map(r.rows.map((x) => [x.key, Number(x.after)]));
      let changed = 0;
      for (const { key, value, locked } of (await this.values(q)).values()) {
        const kind = tuningKind(key);
        const target = then.get(key) ?? (kind ? TUNING_LIMITS[kind].neutral : value);
        if (locked || target === value) continue;
        await this.change(q, 'admin', 'revert', key, value, target, revision === 0 ? 'Người quản trị quay về lúc chưa học gì' : `Người quản trị quay về bản ${revision}`);
        changed++;
      }
      return changed;
    });
  }

  async current(): Promise<{ paused: boolean; learnedAt: string | null; values: TunedValue[] }> {
    const s = await this.db.query<{ paused: boolean; learned_at: Date | string | null }>('select paused, learned_at from tuning_state where id = 1');
    const { paused, learned_at } = s.rows[0];
    return { paused, learnedAt: learned_at && new Date(learned_at).toISOString(), values: [...(await this.values(this.db)).values()] };
  }

  async changes(limit: number): Promise<TuningChange[]> {
    const r = await this.db.query<Omit<TuningChange, 'at' | 'revision'> & { revision: string | number; changed_at: Date | string }>(
      'select revision, changed_at, author, action, key, before, after, because, evidence from quest_tuning_log order by revision desc limit $1',
      [limit],
    );
    return r.rows.map(({ changed_at, revision, ...x }) => ({ ...x, revision: Number(revision), at: new Date(changed_at).toISOString() }));
  }

  // -------------------------------------------------------------------------

  private exclusively<T>(fn: (q: Queryable) => Promise<T>): Promise<T> {
    return this.db.tx(async (q) => {
      await q.query('select 1 from tuning_state where id = 1 for update');
      return fn(q);
    });
  }

  private async values(q: Queryable): Promise<Map<string, TunedValue>> {
    const r = await q.query<{ key: string; value: number; locked: boolean; revision: string | number }>('select key, value, locked, revision from quest_tuning order by key');
    return new Map(r.rows.map((x) => [x.key, { ...x, value: Number(x.value), revision: Number(x.revision) }]));
  }

  private async change(q: Queryable, author: 'server' | 'admin', action: ValueAction, key: string, before: number, after: number, because: string, evidence: Evidence | null = null): Promise<void> {
    const r = await q.query<{ revision: string | number }>(
      'insert into quest_tuning_log (author, action, key, before, after, because, evidence) values ($1, $2, $3, $4, $5, $6, $7) returning revision',
      [author, action, key, before, after, because, evidence && JSON.stringify(evidence)],
    );
    await q.query(
      `insert into quest_tuning (key, value, revision) values ($1, $2, $3)
       on conflict (key) do update set value = excluded.value, revision = excluded.revision, updated_at = now()`,
      [key, after, Number(r.rows[0].revision)],
    );
  }

  private async note(q: Queryable, action: 'lock' | 'unlock' | 'pause' | 'resume', key: string | null, because: string): Promise<void> {
    await q.query(`insert into quest_tuning_log (author, action, key, because) values ('admin', $1, $2, $3)`, [action, key, because]);
  }
}
