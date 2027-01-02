/**
 * Quests, gold and traders' stock (`apps/server/src/db/questStore.ts`).
 *
 * A reward is paid in the same transaction that marks the quest as claimed, so it is paid exactly once and completely:
 * EXP, gold, items and reputation together, or nothing. `gold_ledger` explains every change of `characters.gold`.
 *
 * Lock order: the character, their quests, their items, then one trader's stock.
 */
import type { LootRoll } from '@shared/gameData';
import { TRAVELLERS } from '@shared/livingWorld/cast';
import { DEALINGS_DAYS, NO_DEALINGS, type Dealings, type RegionHunts } from '@shared/livingWorld/memory';
import { buyTotal, MAX_GOLD, sellTotal, stockAfter, stockCapacity, usualStock } from '@shared/quests/economy';
import { MAX_ACTIVE_QUESTS, OFFER_SECONDS, objectiveKey, type HuntRecord, type QuestDraft, type QuestObjective, type QuestReward, type TalePart } from '@shared/quests/questRules';
import type { Encounter, EncounterSource } from '@shared/quests/encounters';
import { giverById, QUEST_GIVERS } from '@shared/quests/givers';
import { tasteOf, type KindRecord } from '@shared/quests/tuning';
import type { Db, Queryable } from './db.ts';
import { StoreError, type CharacterState, type GameStore, type ItemStack, type Ownership } from './gameStore.ts';

export interface StoredQuest {
  readonly id: string;
  readonly giverId: string;
  readonly objective: QuestObjective;
  readonly title: string;
  readonly text: string;
  readonly reward: QuestReward;
  readonly x: number;
  readonly z: number;
  /** Offered: time to finish it once accepted. Active: time left (s). */
  readonly seconds: number;
  readonly progress: number;
  readonly deaths: number;
  readonly tale?: TalePart;
}

export interface ReputationChange {
  readonly faction: string;
  readonly change: number;
  readonly total: number;
}

export interface TradeResult {
  readonly items: ItemStack[];
  readonly gold: number;
  /** Gold gained or spent. */
  readonly change: number;
}

export interface HuntCount extends HuntRecord {
  readonly region: string;
  readonly monster: string;
}

/** What a giver knows before offering work: goals to avoid, their own stock, and how this character has treated them. */
export interface GiverKnowledge {
  readonly recent: ReadonlySet<string>;
  readonly stock: (item: string) => number;
  readonly dealings: Dealings;
  /** Which kinds of work this character tends to take, see `tasteOf`. */
  readonly taste: Readonly<Record<string, number>>;
  /** Steps of each tale this character has done; -1 while they are at one. */
  readonly told: ReadonlyMap<string, number>;
}

export interface RegionHunt extends RegionHunts {
  readonly region: string;
}

/** Goals finished this recently (minutes) are not offered again. */
const REPEAT_MINUTES = 30;
const HUNT_MEMORY_DAYS = 2;
/** A character's taste shows in this many of their latest answers. */
const TASTE_MEMORY = 40;
/** What is usual in a region comes from this many days. */
const USUAL_DAYS = 14;
/** A price may move this much between being shown and being paid; more needs the player to look again. */
const PRICE_TOLERANCE = 0.02;
/** A trader who is offered more than this many stores' worth keeps the goods but forgets the surplus. */
const MAX_SURPLUS = 1.5;

interface QuestRow {
  id: string;
  giver_id: string;
  status: string;
  objective: QuestObjective;
  title: string;
  body: string;
  reward: QuestReward;
  x: number;
  z: number;
  seconds: number;
  progress: number;
  deaths: number;
  claim_op: string | null;
  seconds_left: string | number | null;
  tale_id: string | null;
  tale_step: number | null;
}

const QUEST_COLUMNS = `id, giver_id, status, objective, title, body, reward, x, z, seconds, progress, deaths, claim_op, tale_id, tale_step,
  extract(epoch from expires_at - now()) as seconds_left`;

const toQuest = (r: QuestRow): StoredQuest => ({
  id: r.id,
  giverId: r.giver_id,
  objective: r.objective,
  title: r.title,
  text: r.body,
  reward: r.reward,
  x: r.x,
  z: r.z,
  seconds: r.seconds_left === null ? r.seconds : Math.max(0, Number(r.seconds_left)),
  progress: r.progress,
  deaths: r.deaths,
  ...(r.tale_id === null ? {} : { tale: { id: r.tale_id, step: r.tale_step! } }),
});

export class QuestStore {
  constructor(
    readonly db: Db,
    private readonly game: GameStore,
  ) {}

  // ------------------------------------------------------------------------- quests

  /** Quests in progress and the purse. Call after claiming the character: overdue quests are closed on the way. */
  async load(characterId: string): Promise<{ quests: StoredQuest[]; gold: number }> {
    await this.db.query(`update character_quests set status = 'expired', finished_at = now() where character_id = $1 and status = 'active' and expires_at <= now()`, [characterId]);
    await this.dropEncounters(this.db, characterId);
    const r = await this.db.query<QuestRow>(`select ${QUEST_COLUMNS} from character_quests where character_id = $1 and status = 'active' order by accepted_at, id`, [characterId]);
    return { quests: r.rows.map(toQuest), gold: await this.goldOf(characterId) };
  }

  async goldOf(characterId: string, q: Queryable = this.db): Promise<number> {
    return Number((await q.query<{ gold: string | number }>('select gold from characters where id = $1', [characterId])).rows[0].gold);
  }

  /**
   * What a giver has for this character. Standing offers are repeated, so asking again does not reroll them; once they
   * are gone or lapsed, `think` makes new ones from the goals to avoid and the giver's stock.
   */
  async offers(
    owner: Ownership,
    giverId: string,
    level: number,
    think: (known: GiverKnowledge) => readonly QuestDraft[],
    /** Whether standing offers still make sense. */
    fits: (standing: readonly StoredQuest[], known: Pick<GiverKnowledge, 'recent' | 'told'>) => boolean = () => true,
    /** Newest tuning `think` knows of. */
    revision = 0,
  ): Promise<{ offers: StoredQuest[]; dealings: Dealings }> {
    return this.db.tx(async (q) => {
      await this.game.lockOwned(q, owner);
      const mine = [owner.characterId, giverId];
      const dealings = await this.dealings(q, owner.characterId, giverId);
      const recent = await this.recentGoals(q, owner.characterId, false);
      const told = await this.told(q, owner.characterId);
      const open = `select ${QUEST_COLUMNS} from character_quests where character_id = $1 and giver_id = $2 and status = 'offered' and source = 'giver'`;
      const standing = await q.query<QuestRow>(`${open} and offered_at > now() - make_interval(secs => $3) order by offered_at, id`, [...mine, OFFER_SECONDS]);
      const kept = standing.rows.map(toQuest);
      if (kept.length > 0 && fits(kept, { recent, told })) return { offers: kept, dealings };

      await q.query(`update character_quests set status = 'declined', finished_at = now() where character_id = $1 and giver_id = $2 and status = 'offered' and source = 'giver'`, mine);
      const stock = await this.stockOf(giverId, q);
      const out: StoredQuest[] = [];
      for (const d of think({ recent, stock, dealings, taste: await this.taste(q, owner.characterId), told })) {
        out.push(await this.insertOffer(q, owner.characterId, giverId, 'giver', d, level, revision));
      }
      return { offers: out, dealings };
    });
  }

  /** How a character has kept their word to a giver, and whether they turned on the giver's nation. A board remembers nobody. */
  private async dealings(q: Queryable, characterId: string, giverId: string): Promise<Dealings> {
    const giver = giverById(giverId);
    if (!giver?.trades) return NO_DEALINGS;
    const word = await q.query<{ kept: string | number; broken: string | number }>(
      `select count(*) filter (where status = 'claimed') as kept, count(*) filter (where status in ('abandoned', 'expired')) as broken
       from character_quests where character_id = $1 and giver_id = $2 and finished_at > now() - make_interval(days => $3)`,
      [characterId, giverId, DEALINGS_DAYS],
    );
    const { kept, broken } = word.rows[0];
    const out = { kept: Number(kept), broken: Number(broken), betrayed: false, amends: 0 };
    if (!giver.nation) return out;
    // Whoever they were in their line: `harmed:<line>` or `harmed:<line>.<generation>`.
    const wronged = TRAVELLERS.filter((t) => t.nation === giver.nation).map((t) => `harmed:${t.id}`);
    const compatriots = QUEST_GIVERS.filter((g) => g.nation === giver.nation).map((g) => g.id);
    const flag = await q.query<{ amends: string | number }>(
      `select (select count(*) from character_quests cq where cq.character_id = $1 and cq.status = 'claimed' and cq.giver_id = any($3::text[]) and cq.finished_at > f.set_at) as amends
       from character_flags f where f.character_id = $1 and split_part(f.flag, '.', 1) = any($2::text[]) order by f.set_at desc limit 1`,
      [characterId, wronged, compatriots],
    );
    return flag.rows[0] ? { ...out, betrayed: true, amends: Number(flag.rows[0].amends) } : out;
  }

  private async told(q: Queryable, characterId: string): Promise<ReadonlyMap<string, number>> {
    const r = await q.query<{ tale_id: string; done: string | number; busy: boolean }>(
      `select tale_id, count(*) filter (where status = 'claimed') as done, bool_or(status = 'active') as busy from character_quests
       where character_id = $1 and tale_id is not null and status in ('active', 'claimed') group by tale_id`,
      [characterId],
    );
    return new Map(r.rows.map((x) => [x.tale_id, x.busy ? -1 : Number(x.done)]));
  }

  private async taste(q: Queryable, characterId: string): Promise<Readonly<Record<string, number>>> {
    const r = await q.query<{ kind: string; offered: string | number; accepted: string | number }>(
      `select kind, count(*) as offered, count(*) filter (where accepted) as accepted from (
         select objective ->> 'kind' as kind, accepted_at is not null as accepted from character_quests
         where character_id = $1 and source = 'giver' and finished_at is not null order by finished_at desc limit $2) latest group by kind`,
      [characterId, TASTE_MEMORY],
    );
    const of = (kind: string): KindRecord => {
      const row = r.rows.find((x) => x.kind === kind);
      return { offered: Number(row?.offered ?? 0), accepted: Number(row?.accepted ?? 0) };
    };
    return tasteOf(of('kill'), of('gather'));
  }

  /** Goals of quests in progress or lately finished; `declined` also counts encounters turned down. */
  private async recentGoals(q: Queryable, characterId: string, declined: boolean): Promise<ReadonlySet<string>> {
    const r = await q.query<{ objective: QuestObjective }>(
      `select objective from character_quests where character_id = $1 and (status = 'active' or (finished_at > now() - make_interval(mins => $2)
         and (status in ('claimed', 'abandoned', 'expired') or ($3 and status = 'declined' and source <> 'giver'))))`,
      [characterId, REPEAT_MINUTES, declined],
    );
    return new Set(r.rows.map((x) => objectiveKey(x.objective)));
  }

  private async insertOffer(q: Queryable, characterId: string, giverId: string, source: 'giver' | EncounterSource, d: QuestDraft, level: number, revision: number): Promise<StoredQuest> {
    const r = await q.query<QuestRow>(
      `insert into character_quests (character_id, giver_id, source, objective, title, body, reward, x, z, region, because, scores, seconds, level, tuning_revision, tale_id, tale_step)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17) returning ${QUEST_COLUMNS}`,
      [characterId, giverId, source, JSON.stringify(d.objective), d.title, d.text, JSON.stringify(d.reward), d.x, d.z, d.region, JSON.stringify(d.because), JSON.stringify(d.scores), d.seconds, level, revision, d.tale?.id ?? null, d.tale?.step ?? null],
    );
    return toQuest(r.rows[0]);
  }

  private async dropEncounters(q: Queryable, characterId: string): Promise<void> {
    await q.query(`update character_quests set status = 'declined', finished_at = now() where character_id = $1 and status = 'offered' and source <> 'giver'`, [characterId]);
  }

  /** Work that comes up by itself. An earlier one still unanswered lapses; `think` may find nothing. */
  async encounter(
    owner: Ownership,
    source: EncounterSource,
    payerId: string,
    level: number,
    think: (recent: ReadonlySet<string>, stock: (item: string) => number) => Encounter | null,
    revision = 0,
  ): Promise<{ quest: StoredQuest; line: string } | null> {
    return this.db.tx(async (q) => {
      await this.game.lockOwned(q, owner);
      await this.dropEncounters(q, owner.characterId);
      const found = think(await this.recentGoals(q, owner.characterId, true), await this.stockOf(payerId, q));
      return found && { quest: await this.insertOffer(q, owner.characterId, found.giverId, source, found.draft, level, revision), line: found.line };
    });
  }

  async decline(owner: Ownership, questId: string): Promise<void> {
    await this.db.tx(async (q) => {
      if ((await this.lockQuest(q, owner, questId)).status === 'offered') await q.query(`update character_quests set status = 'declined', finished_at = now() where id = $1`, [questId]);
    });
  }

  /** Locks one of the character's quests. */
  private async lockQuest(q: Queryable, owner: Ownership, questId: string): Promise<QuestRow> {
    await this.game.lockOwned(q, owner);
    const r = await q.query<QuestRow>(`select ${QUEST_COLUMNS} from character_quests where id = $1 and character_id = $2 for update`, [questId, owner.characterId]);
    if (!r.rows[0]) throw new StoreError('quest_gone');
    return r.rows[0];
  }

  /** Takes an offer on. Repeating it returns the same quest. */
  async accept(owner: Ownership, questId: string): Promise<StoredQuest> {
    return this.db.tx(async (q) => {
      // Holds the event's end back until this is stored, so the end finds the quest. Events are locked before characters.
      const event = await q.query<{ status: string }>(
        `select w.status from world_events w where w.id = (select (objective ->> 'eventId')::uuid from character_quests where id = $1) for share`,
        [questId],
      );
      const row = await this.lockQuest(q, owner, questId);
      if (row.status === 'active') return toQuest(row);
      if (event.rows[0] && event.rows[0].status !== 'active') throw new StoreError('quest_gone');
      if (row.status !== 'offered') throw new StoreError('quest_gone');
      const active = await q.query<{ objective: QuestObjective }>(`select objective from character_quests where character_id = $1 and status = 'active'`, [owner.characterId]);
      if (active.rows.length >= MAX_ACTIVE_QUESTS) throw new StoreError('quest_log_full');
      if (active.rows.some((a) => objectiveKey(a.objective) === objectiveKey(row.objective))) throw new StoreError('quest_duplicate');
      const r = await q.query<QuestRow>(
        `update character_quests set status = 'active', accepted_at = now(), expires_at = now() + make_interval(secs => seconds) where id = $1 returning ${QUEST_COLUMNS}`,
        [questId],
      );
      return toQuest(r.rows[0]);
    });
  }

  /** Where quests stand after something other than this shard may have ended them. */
  async standing(questIds: readonly string[]): Promise<Array<{ id: string; status: string; progress: number }>> {
    return (await this.db.query<{ id: string; status: string; progress: number }>('select id, status, progress from character_quests where id = any($1::uuid[])', [questIds])).rows;
  }

  /** Records how far a quest has come. Counters only grow, so a late or repeated write does no harm. */
  async saveProgress(owner: Ownership, questId: string, progress: number, deaths: number): Promise<void> {
    await this.db.query(
      `update character_quests cq set progress = greatest(cq.progress, $4), deaths = greatest(cq.deaths, $5) from characters c
       where cq.id = $6 and cq.status = 'active' and c.id = cq.character_id and c.id = $1 and c.owner_shard = $2 and c.epoch = $3`,
      [owner.characterId, owner.shardId, owner.epoch, progress, deaths, questId],
    );
  }

  /** Ends a quest without a reward. */
  async drop(owner: Ownership, questId: string, outcome: 'abandoned' | 'expired'): Promise<void> {
    await this.db.tx(async (q) => {
      const row = await this.lockQuest(q, owner, questId);
      if (row.status !== 'active') return;
      await q.query('update character_quests set status = $2, finished_at = now() where id = $1', [questId, outcome]);
      await this.game.log({ kind: `quest_${outcome}`, shard: owner.shardId, characterId: owner.characterId, subjectId: questId, data: { progress: row.progress } }, q);
    });
  }

  /**
   * Hands a finished quest in: takes the goods, pays the reward and stores `state`, which must already include the EXP.
   * Repeating it with the same `opId` pays nothing more and reports the same result.
   */
  async claim(
    opId: string,
    owner: Ownership,
    questId: string,
    progress: number,
    state: CharacterState,
    /** The giver keeps gathered goods in store; a notice board does not. */
    intoStock: boolean,
    faction: string,
  ): Promise<{ items: ItemStack[]; gold: number; goldGained: number; reputation: ReputationChange | null }> {
    return this.db.tx(async (q) => {
      const row = await this.lockQuest(q, owner, questId);
      const { objective, reward } = row;
      let reputation: ReputationChange | null = null;
      if (row.status === 'claimed' && row.claim_op === opId) {
        const done = await q.query<{ data: { reputation: ReputationChange | null } }>(`select data from event_log where kind = 'quest_claimed' and subject_id = $1`, [questId]);
        reputation = done.rows[0].data.reputation;
      } else {
        if (row.status !== 'active' || Number(row.seconds_left) <= 0) throw new StoreError('quest_gone');
        if (objective.kind === 'gather') await this.takeFromBag(q, owner.characterId, objective.item, objective.count);
        else if (Math.max(progress, row.progress) < objective.count) throw new StoreError('quest_not_done');
        await q.query(`update character_quests set status = 'claimed', finished_at = now(), claim_op = $2, progress = $3 where id = $1`, [questId, opId, objective.count]);
        await this.game.saveCharacter(owner, state, q);
        for (const i of reward.items) await this.game.depositStackable(q, owner.characterId, 'bag', i.item, i.count);
        await this.moveGold(q, owner.characterId, reward.gold, 'quest', questId);
        reputation = await this.addReputation(q, owner.characterId, faction, reward.reputation);
        if (intoStock && objective.kind === 'gather') {
          await this.setStock(q, row.giver_id, objective.item, (await this.lockStock(q, row.giver_id, objective.item)) + objective.count);
        }
        await this.game.log({ kind: 'quest_claimed', shard: owner.shardId, characterId: owner.characterId, subjectId: questId, data: { objective, reward, reputation, deaths: row.deaths } }, q);
      }
      const { characterId } = owner;
      return { items: await this.game.listItems(characterId, q), gold: await this.goldOf(characterId, q), goldGained: await this.ledgerChange(q, characterId, questId), reputation };
    });
  }

  private async addReputation(q: Queryable, characterId: string, faction: string, change: number): Promise<ReputationChange | null> {
    if (!faction || change === 0) return null;
    await q.query('insert into factions (id) values ($1) on conflict do nothing', [faction]);
    const r = await q.query<{ score: number }>(
      `insert into character_reputation (character_id, faction_id, score) values ($1, $2, $3)
       on conflict (character_id, faction_id) do update set score = character_reputation.score + excluded.score returning score`,
      [characterId, faction, change],
    );
    return { faction, change, total: r.rows[0].score };
  }

  // ------------------------------------------------------------------------- gold and goods

  /** Changes the purse and writes it down. The character row must be locked. */
  private async moveGold(q: Queryable, characterId: string, delta: number, reason: string, refId: string): Promise<void> {
    const before = await this.goldOf(characterId, q);
    const after = Math.min(MAX_GOLD, before + delta);
    if (after < 0) throw new StoreError('not_enough_gold');
    if (after === before) return;
    await q.query('update characters set gold = $2 where id = $1', [characterId, after]);
    await q.query('insert into gold_ledger (character_id, delta, balance, reason, ref_id) values ($1, $2, $3, $4, $5)', [characterId, after - before, after, reason, refId]);
  }

  private async ledgerChange(q: Queryable, characterId: string, refId: string): Promise<number> {
    const r = await q.query<{ delta: string | number }>('select delta from gold_ledger where character_id = $1 and ref_id = $2', [characterId, refId]);
    return Number(r.rows[0]?.delta ?? 0);
  }

  private async takeFromBag(q: Queryable, characterId: string, defId: string, count: number): Promise<void> {
    const r = await q.query<{ id: string; count: number }>(`select id, count from items where character_id = $1 and loc = 'bag' and def_id = $2 order by id for update`, [characterId, defId]);
    let left = count;
    // the smallest stacks first, so the bag gets tidier
    for (const s of [...r.rows].sort((a, b) => a.count - b.count)) {
      if (left <= 0) break;
      const take = Math.min(left, s.count);
      if (take === s.count) await q.query('delete from items where id = $1', [s.id]);
      else await q.query('update items set count = count - $2 where id = $1', [s.id, take]);
      left -= take;
    }
    if (left > 0) throw new StoreError('items_changed');
  }

  /** A trader's stock of every item right now. */
  async stockOf(giverId: string, q: Queryable = this.db): Promise<(item: string) => number> {
    const r = await q.query<{ item_id: string; amount: number; age: string | number }>(
      'select item_id, amount, extract(epoch from now() - updated_at) as age from market_stock where giver_id = $1',
      [giverId],
    );
    const known = new Map(r.rows.map((s) => [s.item_id, stockAfter(giverId, s.item_id, s.amount, Number(s.age))]));
    return (item) => known.get(item) ?? usualStock(giverId, item);
  }

  private async lockStock(q: Queryable, giverId: string, item: string): Promise<number> {
    await q.query('insert into market_stock (giver_id, item_id, amount) values ($1, $2, $3) on conflict do nothing', [giverId, item, usualStock(giverId, item)]);
    const r = await q.query<{ amount: number; age: string | number }>(
      'select amount, extract(epoch from now() - updated_at) as age from market_stock where giver_id = $1 and item_id = $2 for update',
      [giverId, item],
    );
    return stockAfter(giverId, item, r.rows[0].amount, Number(r.rows[0].age));
  }

  private async setStock(q: Queryable, giverId: string, item: string, amount: number): Promise<void> {
    await q.query('update market_stock set amount = $3, updated_at = now() where giver_id = $1 and item_id = $2', [
      giverId,
      item,
      Math.max(0, Math.min(stockCapacity(item) * MAX_SURPLUS, amount)),
    ]);
  }

  /** Sells from the bag to a trader, or buys into it. `quoted` is the total the player agreed to. */
  async deal(opId: string, owner: Ownership, giverId: string, side: 'sell' | 'buy', goods: LootRoll, quoted: number): Promise<TradeResult> {
    const { item, count } = goods;
    const { characterId } = owner;
    return this.db.tx(async (q) => {
      if (await this.game.claimOp(q, opId)) {
        await this.game.lockOwned(q, owner);
        if (side === 'sell') await this.takeFromBag(q, characterId, item, count);
        else await this.game.depositStackable(q, characterId, 'bag', item, count);
        const stock = await this.lockStock(q, giverId, item);
        if (side === 'sell') {
          const total = sellTotal(item, count, stock);
          if (total < Math.floor(quoted * (1 - PRICE_TOLERANCE))) throw new StoreError('price_changed');
          await this.moveGold(q, characterId, total, 'sell', opId);
        } else {
          if (stock < count) throw new StoreError('out_of_stock');
          const total = buyTotal(item, count, stock);
          if (total > Math.ceil(quoted * (1 + PRICE_TOLERANCE))) throw new StoreError('price_changed');
          await this.moveGold(q, characterId, -total, 'buy', opId);
        }
        await this.setStock(q, giverId, item, stock + (side === 'sell' ? count : -count));
        await this.game.log({ kind: `market_${side}`, shard: owner.shardId, characterId, subjectId: giverId, data: { item, count } }, q);
      }
      return { items: await this.game.listItems(characterId, q), gold: await this.goldOf(characterId, q), change: await this.ledgerChange(q, characterId, opId) };
    });
  }

  // ------------------------------------------------------------------------- what the world remembers

  async addHunts(opId: string, counts: readonly HuntCount[]): Promise<void> {
    await this.db.tx(async (q) => {
      if (!(await this.game.claimOp(q, opId))) return;
      // always in the same order, so two shards cannot deadlock
      for (const c of [...counts].sort((a, b) => (a.region + a.monster < b.region + b.monster ? -1 : 1))) {
        await q.query(
          `insert into hunt_stats (day, region, monster_id, kills, deaths) values ((now() at time zone 'utc')::date, $1, $2, $3, $4)
           on conflict (day, region, monster_id) do update set kills = hunt_stats.kills + excluded.kills, deaths = hunt_stats.deaths + excluded.deaths`,
          [c.region, c.monster, c.kills, c.deaths],
        );
      }
    });
  }

  /** Totals of the last days on every shard. */
  async recentHunts(): Promise<HuntCount[]> {
    const r = await this.db.query<{ region: string; monster_id: string; kills: string | number; deaths: string | number }>(
      `select region, monster_id, sum(kills) as kills, sum(deaths) as deaths from hunt_stats
       where day > (now() at time zone 'utc')::date - $1::int group by region, monster_id`,
      [HUNT_MEMORY_DAYS],
    );
    return r.rows.map((h) => ({ region: h.region, monster: h.monster_id, kills: Number(h.kills), deaths: Number(h.deaths) }));
  }

  /** Each region now against what is usual there, every monster together. */
  async regionHunts(): Promise<RegionHunt[]> {
    const r = await this.db.query<{ region: string; recent: string | number; deaths: string | number; earlier: string | number; days: string | number }>(
      `with h as (select region, kills, deaths, (now() at time zone 'utc')::date - day as age from hunt_stats where day > (now() at time zone 'utc')::date - $2::int)
       select region, coalesce(sum(kills) filter (where age < $1), 0) as recent, coalesce(sum(deaths) filter (where age < $1), 0) as deaths,
         coalesce(sum(kills) filter (where age >= $1), 0) as earlier, greatest(1, max(age) - $1 + 1) as days
       from h group by region`,
      [HUNT_MEMORY_DAYS, USUAL_DAYS],
    );
    return r.rows.map((h) => ({ region: h.region, recent: Number(h.recent), deaths: Number(h.deaths), usual: (Number(h.earlier) / Number(h.days)) * HUNT_MEMORY_DAYS }));
  }
}
