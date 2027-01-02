/** What the administrator's page shows (`apps/server/src/db/adminStore.ts`). Reads only; no names of players or accounts. */
import { ITEMS, MONSTERS } from '@shared/gameData';
import { roadName } from '@shared/livingWorld/convoy';
import { nameWithPlace } from '@shared/quests/encounters';
import { giverById } from '@shared/quests/givers';
import { goalText, type TaleGoal } from '@shared/quests/tales';
import { itemName, monsterName, readLineKey } from '@shared/quests/wording';
import { LEARN_DAYS, TUNING_LIMITS, tuningKind } from '@shared/quests/tuning';
import type { Db } from './db.ts';
import { SHARD_DEAD_SECONDS } from './gameStore.ts';
import type { TuningStore } from './tuningStore.ts';
import type { WorldStore } from './worldStore.ts';
import type { WriterStore } from './writerStore.ts';

const RECENT_QUESTS = 40;
const GOALS = 60;
const CHANGES = 60;

type Count = string | number;

const KIND_NAMES: Readonly<Record<string, string>> = { visit: 'Đi xem một nơi', trace: 'Điều tra', event: 'Việc theo sự kiện' };
const SOURCE_NAMES: Readonly<Record<string, string>> = {
  giver: 'Tới hỏi việc', folk: 'Nói chuyện với dân', convoy: 'Hỏi chuyện đoàn xe', rescue: 'Cứu được người', hunt: 'Săn liên tiếp', defeat: 'Bị hạ gục', chest: 'Mở rương boss', trail: 'Đi ngoài đồng', aftermath: 'Đoàn xe thất thủ',
};

function goalName(goal: string): string {
  const [kind, id = ''] = goal.split(':');
  if (kind === 'kill') return `Diệt ${MONSTERS.get(id)?.nameVi ?? id}`;
  if (kind === 'gather') return `Thu thập ${ITEMS.get(id)?.name ?? id}`;
  return KIND_NAMES[kind] ?? goal;
}

/** A tuning key in words. */
export function keyName(key: string): string {
  const [kind, subject = '', band] = key.split('|');
  switch (kind) {
    case 'amount':
      return `Số lượng: ${goalName(subject)}, từ cấp ${band}`;
    case 'appeal':
      return `Mức ưu tiên: ${goalName(subject)}`;
    case 'time':
      return `Thời hạn: ${subject === 'kill' ? 'việc diệt quái' : 'việc thu thập'}`;
    case 'chance':
      return `Khả năng gặp việc: ${SOURCE_NAMES[subject] ?? subject}`;
    default:
      return key;
  }
}

/** A `lineKey` in words. */
function lineName(key: string): string {
  const read = readLineKey(key);
  if (!read) return key;
  const { occasion, subject } = read;
  return `${occasion.about}${subject ? ` (${occasion.subject === 'item' ? itemName(subject) : monsterName(subject)})` : ''}`;
}

const foundText = (goal: TaleGoal): string | null => (goal.kind === 'visit' ? goal.found : null);

/** How the writer is set up; null when there is no key for it. */
export interface WriterSetup {
  readonly monthlyUsd: number;
  readonly linesModel: string;
  readonly talesModel: string;
}

export class AdminStore {
  constructor(
    private readonly db: Db,
    private readonly tuning: TuningStore,
    private readonly world: WorldStore | null,
    private readonly writer: WriterStore,
    private readonly writerSetup: WriterSetup | null,
  ) {}

  async overview(): Promise<Record<string, unknown>> {
    const [shards, totals, sources, goals, recent, gold, purses, npcs, events, roads, history, current, changes, writer] = await Promise.all([
      this.db.query<{ id: string; territory: string; players: number; hard_cap: number; alive: boolean }>(
        'select id, territory, players, hard_cap, heartbeat_at > now() - make_interval(secs => $1) as alive from shards order by id',
        [SHARD_DEAD_SECONDS],
      ),
      this.db.query<Record<'offered' | 'accepted' | 'claimed' | 'lost' | 'active', Count>>(
        `select count(*) as offered, count(accepted_at) as accepted, count(*) filter (where status = 'claimed') as claimed,
           count(*) filter (where status in ('abandoned', 'expired', 'failed')) as lost, count(*) filter (where status = 'active') as active
         from character_quests where offered_at > now() - make_interval(days => $1)`,
        [LEARN_DAYS],
      ),
      this.db.query<{ source: string; offered: Count; accepted: Count }>(
        `select source, count(*) as offered, count(accepted_at) as accepted from character_quests
         where offered_at > now() - make_interval(days => $1) group by source order by count(*) desc, source`,
        [LEARN_DAYS],
      ),
      this.db.query<{ goal: string; offered: Count; accepted: Count; claimed: Count; lost: Count; deaths: Count | null; minutes: Count | null }>(
        `select case when objective ->> 'kind' in ('kill', 'gather') then (objective ->> 'kind') || ':' || coalesce(objective ->> 'monster', objective ->> 'item') else objective ->> 'kind' end as goal,
           count(*) as offered, count(accepted_at) as accepted, count(*) filter (where status = 'claimed') as claimed,
           count(*) filter (where status in ('abandoned', 'expired', 'failed')) as lost, avg(deaths) filter (where accepted_at is not null) as deaths,
           percentile_cont(0.5) within group (order by extract(epoch from finished_at - accepted_at) / 60) filter (where status = 'claimed') as minutes
         from character_quests where offered_at > now() - make_interval(days => $1) group by 1 order by count(accepted_at) desc, count(*) desc, 1 limit $2`,
        [LEARN_DAYS, GOALS],
      ),
      this.db.query<{ offered_at: Date | string; giver_id: string; source: string; title: string; level: number; status: string; because: string[]; scores: Record<string, number>; reward: { exp: number; gold: number } }>(
        'select offered_at, giver_id, source, title, level, status, because, scores, reward from character_quests order by offered_at desc, id limit $1',
        [RECENT_QUESTS],
      ),
      this.db.query<{ reason: string; made: Count; spent: Count }>(
        `select reason, coalesce(sum(delta) filter (where delta > 0), 0) as made, coalesce(-sum(delta) filter (where delta < 0), 0) as spent
         from gold_ledger where occurred_at > now() - make_interval(days => $1) group by reason order by reason`,
        [LEARN_DAYS],
      ),
      this.db.query<{ gold: Count; characters: Count }>('select coalesce(sum(gold), 0) as gold, count(*) as characters from characters'),
      this.db.query<{ name: string; status: string }>('select name, status from npcs order by id'),
      this.world?.activeEvents() ?? [],
      this.world?.roads() ?? [],
      this.world?.history(20) ?? [],
      this.tuning.current(),
      this.tuning.changes(CHANGES),
      this.writer.overview(),
    ]);
    const t = totals.rows[0];
    return {
      at: new Date().toISOString(),
      days: LEARN_DAYS,
      shards: shards.rows,
      quests: { offered: Number(t.offered), accepted: Number(t.accepted), claimed: Number(t.claimed), lost: Number(t.lost), active: Number(t.active) },
      sources: sources.rows.map((s) => ({ name: SOURCE_NAMES[s.source] ?? s.source, offered: Number(s.offered), accepted: Number(s.accepted) })),
      goals: goals.rows.map((g) => ({
        name: goalName(g.goal),
        offered: Number(g.offered),
        accepted: Number(g.accepted),
        claimed: Number(g.claimed),
        lost: Number(g.lost),
        deaths: g.deaths === null ? null : Number(g.deaths),
        minutes: g.minutes === null ? null : Number(g.minutes),
      })),
      recent: recent.rows.map((q) => {
        const giver = giverById(q.giver_id);
        const scores = Object.entries(q.scores).sort((a, b) => b[1] - a[1]);
        return {
          at: new Date(q.offered_at).toISOString(),
          source: SOURCE_NAMES[q.source] ?? q.source,
          giver: giver ? nameWithPlace(giver) : q.giver_id,
          title: q.title,
          level: q.level,
          status: q.status,
          because: q.because,
          scores: scores.slice(0, 8).map(([goal, score]) => ({ name: goalName(goal), score })),
          exp: q.reward.exp,
          gold: q.reward.gold,
        };
      }),
      gold: { flows: gold.rows.map((g) => ({ reason: g.reason, made: Number(g.made), spent: Number(g.spent) })), held: Number(purses.rows[0].gold), characters: Number(purses.rows[0].characters) },
      world: {
        travellers: npcs.rows,
        events: events.map((e) => ({ kind: e.kind, road: roadName(e.state.road), held: e.held })),
        roads: roads.map((r) => ({ name: roadName(r.road), danger: r.danger })),
        history,
      },
      writer: {
        ...writer,
        setup: this.writerSetup,
        lines: writer.lines.map((l) => ({ ...l, about: lineName(l.key) })),
        tales: writer.tales.map(({ plan, ...t }) => {
          const giver = giverById(plan.giverId);
          return {
            ...t,
            title: plan.title,
            level: plan.level,
            giver: giver ? nameWithPlace(giver) : plan.giverId,
            steps: plan.steps.map((s) => ({ title: s.title, goal: goalText(s.goal), line: s.line, found: foundText(s.goal) })),
          };
        }),
      },
      tuning: {
        paused: current.paused,
        learnedAt: current.learnedAt,
        values: current.values.flatMap((v) => {
          const kind = tuningKind(v.key);
          if (!kind) return [];
          return [{ ...v, kind, name: keyName(v.key), ...TUNING_LIMITS[kind] }];
        }),
        changes: changes.map((c) => ({ ...c, name: c.key && keyName(c.key) })),
      },
    };
  }
}
