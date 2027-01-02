/**
 * Items on the running shard (`apps/server/src/inventory.ts`). The database is the only place items live; this class
 * queues the operations, mirrors the result for display and shows dropped sacks to players near them.
 */
import type { LootRoll } from '@shared/gameData';
import type { ItemView } from '@shared/protocol';
import { pvpModeAt } from '@shared/pvpRules';
import { isInTerritory } from '@shared/shardMap';
import { randomUUID } from 'node:crypto';
import { StoreError, type GameStore, type GroundItem, type ItemStack } from './db/gameStore.ts';
import { horizontalDistance, type PlayerEntry, type ShardHost } from './host.ts';
import { STORE_ERRORS } from './httpApi.ts';
import { errorText, log } from './log.ts';
import type { PersistQueue } from './persistQueue.ts';
import { Invitations } from './social.ts';

interface Sack {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

interface Trade {
  readonly sides: readonly [PlayerEntry, PlayerEntry];
  readonly offers: [readonly string[], readonly string[]];
  readonly confirmed: [boolean, boolean];
  revision: number;
  settling: boolean;
}

/** Slightly more than the client's 2.2 m, to allow for movement while the request travels. */
const PICKUP_RADIUS = 3;
const SACK_VIEW_RADIUS = 70;
const SACK_CELL = 100;
const TRADE_RADIUS = 10;
const UPDATE_SECONDS = 0.3;

const NOT_STORED = 'Khách chơi thử không có túi đồ trên máy chủ';

const toViews = (items: readonly ItemStack[]): ItemView[] =>
  items.flatMap((i) => (i.loc === 'ground' ? [] : [{ id: i.id, defId: i.defId, count: i.count, loc: i.loc }]));

const cellKey = (x: number, z: number): string => `${Math.floor(x / SACK_CELL)},${Math.floor(z / SACK_CELL)}`;

export class InventoryManager {
  private readonly items = new Map<string, readonly ItemStack[]>();
  private readonly sacks = new Map<string, Sack>();
  private readonly sackCells = new Map<string, Set<Sack>>();
  private readonly visible = new Map<string, Set<string>>();
  private readonly picking = new Set<string>();
  private readonly tradeOf = new Map<string, Trade>();
  private readonly tradeInvites = new Invitations();
  /** Players whose bag is about to change hands with an NPC: what they could show in a trade is out of date. */
  private readonly dealing = new Set<string>();
  private nextUpdate = 0;

  constructor(
    private readonly host: ShardHost,
    private readonly store: GameStore | null,
    private readonly queue: PersistQueue,
  ) {}

  async loadSacks(): Promise<void> {
    if (this.store) this.addSacks((await this.store.listGroundItems()).filter((i) => isInTerritory(this.host.config.territory, i.x, i.z)));
  }

  get sackCount(): number {
    return this.sacks.size;
  }

  attach(entry: PlayerEntry, items: readonly ItemStack[]): void {
    this.items.set(entry.id, items);
  }

  /** Sends everything a freshly (re)connected client needs. */
  resend(entry: PlayerEntry): void {
    if (!entry.owner) return;
    this.visible.delete(entry.id);
    this.publish(entry);
    const trade = this.tradeOf.get(entry.id);
    if (trade) this.publishTrade(trade);
  }

  forget(playerId: string): void {
    this.cancelTrade(playerId, 'Người kia đã rời đi');
    this.items.delete(playerId);
    this.visible.delete(playerId);
  }

  private publish(entry: PlayerEntry): void {
    this.host.send(entry.id, { kind: 'inventory', items: toViews(this.items.get(entry.id) ?? []) });
  }

  private setItems(entry: PlayerEntry, items: readonly ItemStack[]): void {
    if (this.host.players.get(entry.id) !== entry) return;
    this.items.set(entry.id, items);
    this.publish(entry);
  }

  /** Queues a write for the character. Failures reach the player, and the operation id reaches the log. */
  private run(entry: PlayerEntry, what: string, opId: string, op: (store: GameStore) => Promise<void>): Promise<void> {
    const store = this.store!;
    return this.queue
      .run(entry.owner!.characterId, () => op(store))
      .catch((err: unknown) => {
        if (err instanceof StoreError && err.code === 'ownership_lost') {
          this.host.evict(entry);
        } else if (err instanceof StoreError) {
          const text = err.code === 'items_changed' ? 'Vật phẩm đã thay đổi, hãy thử lại' : STORE_ERRORS[err.code][1];
          this.host.send(entry.id, { kind: 'notice', text });
        } else {
          log('error', 'item operation failed', { what, opId, characterId: entry.owner!.characterId, error: errorText(err) });
          this.host.send(entry.id, { kind: 'notice', text: 'Máy chủ chưa ghi được vật phẩm, hãy báo cho quản trị viên' });
        }
      });
  }

  countInBag(playerId: string, defId: string): number {
    return (this.items.get(playerId) ?? []).reduce((n, i) => n + (i.loc === 'bag' && i.defId === defId ? i.count : 0), 0);
  }

  /**
   * An exchange with an NPC. `op` returns the item list after it. Never at the same time as a trade: the other side
   * would be confirming goods that are about to shrink.
   */
  dealWithNpc(entry: PlayerEntry, what: string, opId: string, op: () => Promise<readonly ItemStack[] | null>): string | null {
    if (this.tradeOf.has(entry.id)) return 'Hãy kết thúc giao dịch trước';
    if (this.dealing.has(entry.id)) return 'Chờ một chút';
    this.dealing.add(entry.id);
    void this.run(entry, what, opId, async () => {
      const items = await op();
      if (items) this.setItems(entry, items);
    }).finally(() => this.dealing.delete(entry.id));
    return null;
  }

  // ------------------------------------------------------------------------- loot, death, sacks

  grantLoot(entry: PlayerEntry, loot: readonly LootRoll[], source: 'monster' | 'event' | 'chest', detail: Record<string, unknown>): void {
    if (!entry.owner || loot.length === 0) return;
    const owner = entry.owner;
    const opId = randomUUID();
    void this.run(entry, 'loot', opId, async (store) => {
      this.setItems(entry, await store.grantLoot(opId, owner, loot, { source, ...detail }));
      this.host.send(entry.id, { kind: 'lootGained', loot, source });
    });
  }

  dropOnDeath(entry: PlayerEntry, at: { x: number; y: number; z: number }, cause: Record<string, unknown>): void {
    this.cancelTrade(entry.id, 'Giao dịch bị hủy');
    if (!entry.owner) return;
    const owner = entry.owner;
    const opId = randomUUID();
    void this.run(entry, 'death', opId, async (store) => {
      this.addSacks(await store.dropBagOnDeath(opId, owner, at, cause));
      this.setItems(entry, await store.listItems(owner.characterId));
    });
  }

  pickUp(entry: PlayerEntry, sackId: string): string | null {
    if (!entry.owner) return NOT_STORED;
    const sack = this.sacks.get(sackId);
    if (!sack || this.picking.has(sackId)) return null;
    if (!entry.sim.alive || horizontalDistance(sack, entry.sim) > PICKUP_RADIUS || Math.abs(sack.y - entry.sim.y) > 4) return 'Túi ở quá xa';
    const owner = entry.owner;
    const opId = randomUUID();
    this.picking.add(sackId);
    void this.run(entry, 'pickup', opId, async (store) => {
      try {
        const { taken, items } = await store.pickUpSack(opId, owner, sackId);
        this.removeSack(sack);
        this.setItems(entry, items);
        if (taken.length > 0) this.host.send(entry.id, { kind: 'lootGained', loot: taken, source: 'pickup' });
      } finally {
        this.picking.delete(sackId);
      }
    });
    return null;
  }

  /** The stash is only reachable on safe ground. */
  move(entry: PlayerEntry, itemIds: readonly string[], to: 'bag' | 'stash'): string | null {
    if (!entry.owner) return NOT_STORED;
    if (!entry.sim.alive || pvpModeAt(entry.sim.x, entry.sim.y, entry.sim.z) !== 'none') return 'Kho đồ chỉ mở được trong vùng an toàn';
    if (this.tradeOf.has(entry.id)) return 'Hãy kết thúc giao dịch trước';
    const have = new Set((this.items.get(entry.id) ?? []).filter((i) => i.loc !== to).map((i) => i.id));
    if (!itemIds.every((id) => have.has(id))) return 'Vật phẩm đã thay đổi, hãy thử lại';
    const owner = entry.owner;
    const opId = randomUUID();
    void this.run(entry, 'stash', opId, async (store) => this.setItems(entry, await store.moveBetweenBagAndStash(opId, owner, itemIds, to)));
    return null;
  }

  private addSacks(items: readonly GroundItem[]): void {
    for (const i of items) {
      if (this.sacks.has(i.sackId)) continue;
      const sack: Sack = { id: i.sackId, x: i.x, y: i.y, z: i.z };
      this.sacks.set(sack.id, sack);
      const key = cellKey(sack.x, sack.z);
      const cell = this.sackCells.get(key);
      if (cell) cell.add(sack);
      else this.sackCells.set(key, new Set([sack]));
    }
  }

  private removeSack(sack: Sack): void {
    this.sacks.delete(sack.id);
    this.sackCells.get(cellKey(sack.x, sack.z))?.delete(sack);
  }

  /** Reveals and hides sacks around each player and closes trades that drifted apart. */
  update(): void {
    const now = this.host.world.now;
    if (now < this.nextUpdate) return;
    this.nextUpdate = now + UPDATE_SECONDS;
    for (const trade of new Set(this.tradeOf.values())) {
      const [a, b] = trade.sides;
      if (!a.sim.alive || !b.sim.alive || horizontalDistance(a.sim, b.sim) > TRADE_RADIUS) this.endTrade(trade, false, 'Hai người đã đi xa nhau');
    }
    for (const entry of this.host.players.values()) {
      if (!entry.owner || !entry.online) continue;
      const seen = this.visible.get(entry.id) ?? new Set<string>();
      this.visible.set(entry.id, seen);
      for (const id of seen) {
        const s = this.sacks.get(id);
        if (s && horizontalDistance(s, entry.sim) <= SACK_VIEW_RADIUS + 10) continue;
        seen.delete(id);
        this.host.send(entry.id, { kind: 'sackGone', sackId: id });
      }
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          for (const s of this.sackCells.get(cellKey(entry.sim.x + dx * SACK_CELL, entry.sim.z + dz * SACK_CELL)) ?? []) {
            if (seen.has(s.id) || horizontalDistance(s, entry.sim) > SACK_VIEW_RADIUS) continue;
            seen.add(s.id);
            this.host.send(entry.id, { kind: 'sackAppeared', sackId: s.id, x: s.x, y: s.y, z: s.z });
          }
        }
      }
    }
  }

  // ------------------------------------------------------------------------- trading

  requestTrade(from: PlayerEntry, targetId: string): string | null {
    const target = this.host.players.get(targetId);
    if (!target || !target.online || target === from) return 'Không tìm thấy người chơi này';
    const problem = this.whyNoTrade(from, target);
    if (problem) return problem;
    this.tradeInvites.offer(from.id, targetId, this.host.world.now, undefined);
    this.host.send(targetId, { kind: 'tradeInvited', fromId: from.id, from: from.name });
    this.host.send(from.id, { kind: 'notice', text: `Đã mời ${target.name} giao dịch` });
    return null;
  }

  answerTrade(player: PlayerEntry, fromId: string, accept: boolean): string | null {
    if (!this.tradeInvites.take(fromId, player.id, this.host.world.now)) return 'Lời mời giao dịch đã hết hạn';
    const from = this.host.players.get(fromId);
    if (!from) return 'Người mời đã rời đi';
    if (!accept) {
      this.host.send(fromId, { kind: 'notice', text: `${player.name} từ chối giao dịch` });
      return null;
    }
    const problem = this.whyNoTrade(from, player);
    if (problem) return problem;
    const trade: Trade = { sides: [from, player], offers: [[], []], confirmed: [false, false], revision: 0, settling: false };
    this.tradeOf.set(from.id, trade);
    this.tradeOf.set(player.id, trade);
    this.publishTrade(trade);
    return null;
  }

  private whyNoTrade(a: PlayerEntry, b: PlayerEntry): string | null {
    if (!a.owner || !b.owner) return NOT_STORED;
    for (const p of [a, b]) {
      if (this.tradeOf.has(p.id)) return `${p.name} đang giao dịch`;
      if (!p.sim.alive || this.dealing.has(p.id)) return `${p.name} chưa sẵn sàng`;
    }
    return horizontalDistance(a.sim, b.sim) > TRADE_RADIUS ? 'Hãy lại gần nhau hơn' : null;
  }

  offer(player: PlayerEntry, itemIds: readonly string[]): string | null {
    const trade = this.tradeOf.get(player.id);
    if (!trade || trade.settling) return 'Không có giao dịch nào đang mở';
    const ids = [...new Set(itemIds)];
    const bag = new Set((this.items.get(player.id) ?? []).filter((i) => i.loc === 'bag').map((i) => i.id));
    if (!ids.every((id) => bag.has(id))) return 'Vật phẩm đã thay đổi, hãy thử lại';
    trade.offers[trade.sides[0] === player ? 0 : 1] = ids;
    // Any change to either offer voids both confirmations.
    trade.confirmed[0] = trade.confirmed[1] = false;
    trade.revision++;
    this.publishTrade(trade);
    return null;
  }

  confirmTrade(player: PlayerEntry, revision: number): string | null {
    const trade = this.tradeOf.get(player.id);
    if (!trade || trade.settling) return 'Không có giao dịch nào đang mở';
    if (revision !== trade.revision) return 'Đề nghị vừa thay đổi, hãy xem lại';
    trade.confirmed[trade.sides[0] === player ? 0 : 1] = true;
    this.publishTrade(trade);
    if (trade.confirmed[0] && trade.confirmed[1]) this.settle(trade);
    return null;
  }

  cancelTrade(playerId: string, reason: string): void {
    const trade = this.tradeOf.get(playerId);
    if (trade && !trade.settling) this.endTrade(trade, false, reason);
  }

  private settle(trade: Trade): void {
    trade.settling = true;
    const [a, b] = trade.sides;
    const opId = randomUUID();
    this.queue
      .run(a.owner!.characterId, () => this.store!.trade(opId, { owner: a.owner!, itemIds: trade.offers[0] }, { owner: b.owner!, itemIds: trade.offers[1] }))
      .then(
        () => this.endTrade(trade, true, 'Giao dịch thành công'),
        (err: unknown) => {
          if (!(err instanceof StoreError)) log('error', 'trade failed', { opId, error: errorText(err) });
          this.endTrade(trade, false, 'Vật phẩm đã thay đổi, giao dịch bị hủy');
        },
      )
      .finally(() => {
        // Re-read through each character's own queue, so the list shown reflects every earlier operation.
        for (const p of [a, b]) {
          void this.run(p, 'refresh', opId, async (store) => this.setItems(p, await store.listItems(p.owner!.characterId)));
        }
      });
  }

  private endTrade(trade: Trade, done: boolean, reason: string): void {
    for (const p of trade.sides) {
      if (this.tradeOf.get(p.id) !== trade) continue;
      this.tradeOf.delete(p.id);
      this.host.send(p.id, { kind: 'tradeEnded', done, reason });
    }
  }

  private publishTrade(trade: Trade): void {
    const views = trade.offers.map((ids, side) =>
      toViews((this.items.get(trade.sides[side].id) ?? []).filter((i) => ids.includes(i.id))),
    );
    for (const me of [0, 1] as const) {
      const other = (1 - me) as 0 | 1;
      this.host.send(trade.sides[me].id, {
        kind: 'trade',
        withId: trade.sides[other].id,
        with: trade.sides[other].name,
        revision: trade.revision,
        mine: views[me],
        theirs: views[other],
        myConfirm: trade.confirmed[me],
        theirConfirm: trade.confirmed[other],
      });
    }
  }
}
