/**
 * Gold and the prices of NPC traders (`packages/shared/src/quests/economy.ts`). All numbers are provisional (tạm).
 *
 * Each trader has a stock of every material. Selling to them raises it and lowers the price, buying does the opposite,
 * and the stock drifts back to what the place normally has. Nobody can profit from traders alone: the lowest buying
 * price is above the highest selling price and above what a gathering quest pays (`qaQuestRules.ts` checks this).
 */
import { ITEMS, type ItemDef } from '../gameData.ts';
import { hashSeed } from '../livingWorld/npcBrain.ts';

/** Share of an item's list price a trader pays, and asks, when the stock is at half. */
const SELL_RATE = 0.4;
const BUY_RATE = 1.6;
/** How far an empty or a full stock moves the price. */
const SWING = 0.3;
/** Time (s) after which half of a surplus or a shortage is gone. */
export const STOCK_HALF_LIFE = 24 * 3600;
/** Largest number of one item traded at once. */
export const MAX_TRADE_COUNT = 999;
/** Gold a character can hold: far above any price, far below where doubles lose precision. */
export const MAX_GOLD = 1_000_000_000_000;

/** Traders deal in materials only: special items are not for sale, and consumables have no effect in the game yet. */
export function isTradable(itemId: string): boolean {
  const item = ITEMS.get(itemId);
  return item !== undefined && item.type === 'Nguyên liệu' && item.price > 0;
}

export const TRADABLE_ITEMS: readonly ItemDef[] = [...ITEMS.values()].filter((i) => isTradable(i.id));

/** Units that fill a trader's store: hundreds of a common material, a handful of a treasure. */
export function stockCapacity(itemId: string): number {
  return Math.max(6, Math.min(300, Math.round(3000 / Math.max(1, ITEMS.get(itemId)?.price ?? 1))));
}

/** What a place holds of an item when nobody trades: 20–80% of the capacity, different for every place. */
export function usualStock(giverId: string, itemId: string): number {
  return stockCapacity(itemId) * (0.2 + 0.6 * ((hashSeed(giverId, itemId, 'stock') % 1000) / 999));
}

/** Stock now, `ageSeconds` after it was `amount`. */
export function stockAfter(giverId: string, itemId: string, amount: number, ageSeconds: number): number {
  const usual = usualStock(giverId, itemId);
  return usual + (amount - usual) * 0.5 ** (Math.max(0, ageSeconds) / STOCK_HALF_LIFE);
}

/** 1 + SWING when empty, 1 - SWING when full or fuller. */
const scarcity = (itemId: string, stock: number): number => 1 + SWING * (1 - 2 * Math.max(0, Math.min(1, stock / stockCapacity(itemId))));

/** Gold for selling `count` to a trader holding `stock`. Every unit is priced after the one before it. */
export function sellTotal(itemId: string, count: number, stock: number): number {
  const price = ITEMS.get(itemId)?.price ?? 0;
  let sum = 0;
  for (let i = 0; i < count; i++) sum += price * SELL_RATE * scarcity(itemId, stock + i);
  return Math.floor(sum + 1e-9);
}

/** Gold to buy `count` from a trader holding `stock`. */
export function buyTotal(itemId: string, count: number, stock: number): number {
  const price = ITEMS.get(itemId)?.price ?? 0;
  let sum = 0;
  for (let i = 0; i < count; i++) sum += price * BUY_RATE * scarcity(itemId, stock - i);
  return Math.ceil(sum - 1e-9);
}
