/** Item tiles and the card describing one, shared by the offline bag and the online bag, stash and trade window. */
import { ITEMS } from '@shared/gameData';
import { RARITY_COLOR } from '../game/Inventory';
import { el } from './dom';
import { icon, itemIcon } from './icons';

export interface GridItem {
  /** Unique in its list. */
  readonly key: string;
  readonly defId: string;
  readonly count: number;
}

export const toneOf = (defId: string): string => RARITY_COLOR[ITEMS.get(defId)?.rarity ?? ''] ?? '#ddd';

/** Dearest first. */
export function sortItems<T extends GridItem>(items: readonly T[]): T[] {
  const price = (i: GridItem): number => ITEMS.get(i.defId)?.price ?? 0;
  return [...items].sort((a, b) => price(b) - price(a) || a.defId.localeCompare(b.defId));
}

export function itemGrid(items: readonly GridItem[], empty: string, onLook: (i: GridItem) => void, onClick: ((i: GridItem) => void) | null): HTMLElement {
  if (items.length === 0) return el('div', 'item-none', empty);
  return el('div', 'grid', ...sortItems(items).map((i) => {
    const def = ITEMS.get(i.defId);
    const b = el('button', 'item', itemIcon(i.defId), ...(i.count > 1 ? [el('span', 'count', i.count.toLocaleString('vi-VN'))] : []));
    b.type = 'button';
    b.style.setProperty('--tone', toneOf(i.defId));
    b.dataset.key = i.key;
    b.setAttribute('aria-label', `${def?.name ?? i.defId}, ${i.count}`);
    if (def && !def.dropsOnDeath) {
      const lock = icon('lock');
      lock.classList.replace('icon', 'kept');
      b.append(lock);
    }
    b.addEventListener('mouseenter', () => onLook(i));
    b.addEventListener('focus', () => onLook(i));
    b.addEventListener('click', () => (onClick ?? onLook)(i));
    return b;
  }));
}

/** Everything known about an item; `hint` says what a click does. */
export function itemCard(i: GridItem | null, hint = ''): HTMLElement {
  if (!i) return el('div', 'item-card muted', 'Rê chuột lên một món để xem.');
  const def = ITEMS.get(i.defId);
  const pic = el('div', 'pic', itemIcon(i.defId));
  const card = el(
    'div',
    'item-card',
    pic,
    el('b', '', def?.name ?? i.defId),
    el('div', 'muted', def ? `${def.type}, ${def.rarity.toLowerCase()}` : ''),
    ...[def?.description, def?.use].filter((t): t is string => !!t).map((t) => el('div', '', t)),
    ...(def?.source ? [el('div', 'muted', `Tìm ở đâu: ${def.source}`)] : []),
    ...(def && def.price > 0 ? [el('div', '', `Giá ${def.price.toLocaleString('vi-VN')} vàng một món`)] : []),
    ...(def ? [el('div', def.dropsOnDeath ? 'warn' : 'muted', def.dropsOnDeath ? 'Rơi ra khi bạn chết' : 'Không rơi khi chết')] : []),
    ...(hint ? [el('div', 'muted', hint)] : []),
  );
  card.style.setProperty('--tone', toneOf(i.defId));
  return card;
}
