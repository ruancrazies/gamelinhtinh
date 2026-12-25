/** Offline bag window (key I). */
import type { Inventory } from '../game/Inventory';
import { button, el, shieldMouse } from './dom';
import { itemCard, itemGrid, type GridItem } from './itemGrid';

export class BagPanel {
  private readonly root = el('div', 'window plate bag');
  private open = false;
  private look: GridItem | null = null;

  constructor(parent: HTMLElement, private readonly inv: Inventory, private readonly onClose: () => void) {
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-label', 'Túi đồ');
    shieldMouse(this.root);
    parent.append(this.root);
    inv.onChange(() => this.open && this.render());
  }

  get isOpen(): boolean {
    return this.open;
  }

  toggle(open = !this.open): void {
    if (open === this.open) return;
    this.open = open;
    this.root.style.display = open ? 'flex' : 'none';
    if (open) this.render();
    else this.onClose();
  }

  private render(): void {
    const items: GridItem[] = [...this.inv.items].map(([id, count]) => ({ key: id, defId: id, count }));
    const seen = this.look?.key;
    this.look = items.find((i) => i.key === seen) ?? null;
    let card = itemCard(this.look);
    const grid = itemGrid(items, 'Túi còn trống. Đánh quái hoặc mở rương để có đồ.', (i) => {
      this.look = i;
      const next = itemCard(i);
      card.replaceWith(next);
      card = next;
    }, null);
    this.root.replaceChildren(
      el('div', 'window-head', el('div', 'title', 'Túi đồ'), button('Đóng (I)', () => this.toggle(false), 'btn-s')),
      el('div', 'bag-cols', el('div', 'bag-list scroll', grid), card),
      el('div', 'bag-foot', el('span', '', `${items.length} loại, tổng giá trị ${this.inv.totalValue.toLocaleString('vi-VN')} vàng`), el('span', '', 'Món có ổ khóa không rơi khi chết.')),
    );
  }
}
