/** Bag, stash and trade window for stored characters (`apps/client/src/ui/OnlineItemsPanel.ts`). The server owns every item. */
import type { ClientAction, ItemView } from '@shared/protocol';
import type { OnlineState } from '../net/OnlineState';
import { button, el, shieldMouse } from './dom';
import { itemCard, itemGrid, type GridItem } from './itemGrid';

const view = (i: ItemView): GridItem => ({ key: i.id, defId: i.defId, count: i.count });

export class OnlineItemsPanel {
  private readonly root = el('div', 'window plate bag');
  private open = false;
  private card = itemCard(null);

  constructor(
    parent: HTMLElement,
    private readonly state: OnlineState,
    private readonly act: (action: ClientAction) => void,
    /** The stash opens only on safe ground. */
    private readonly onSafeGround: () => boolean,
    private readonly onClose: () => void,
  ) {
    this.root.setAttribute('role', 'dialog');
    shieldMouse(this.root);
    parent.append(this.root);
  }

  get isOpen(): boolean {
    return this.open || this.state.trade !== null;
  }

  toggle(): void {
    if (this.isOpen) return this.close();
    this.open = true;
    this.refresh();
  }

  close(): void {
    if (this.state.trade) this.act({ kind: 'tradeCancel' });
    this.open = false;
    this.refresh();
    if (!this.isOpen) this.onClose();
  }

  /** Call when items or the trade changed. */
  refresh(): void {
    this.root.style.display = this.isOpen ? 'flex' : 'none';
    if (!this.isOpen) return;
    this.card = itemCard(null);
    if (this.state.trade) this.renderTrade();
    else this.renderItems();
  }

  private list(items: readonly ItemView[], empty: string, hint: string, onClick: ((id: string) => void) | null): HTMLElement {
    return itemGrid(items.map(view), empty, (i) => {
      const next = itemCard(i, onClick ? hint : '');
      this.card.replaceWith(next);
      this.card = next;
    }, onClick && ((i) => onClick(i.key)));
  }

  private renderItems(): void {
    const { items } = this.state;
    const safe = this.onSafeGround();
    const move = (to: 'bag' | 'stash') => (safe ? (id: string) => this.act({ kind: 'moveItems', itemIds: [id], to }) : null);
    this.root.replaceChildren(
      el('div', 'window-head', el('div', 'title', 'Túi đồ'), button('Đóng (I)', () => this.close(), 'btn-s')),
      el(
        'div',
        'bag-cols',
        el(
          'div',
          'bag-list scroll',
          this.list(items.filter((i) => i.loc === 'bag'), 'Túi còn trống. Đánh quái hoặc mở rương để có đồ.', 'Bấm để cất vào kho.', move('stash')),
          el('div', 'title', 'Kho đồ'),
          this.list(items.filter((i) => i.loc === 'stash'), 'Kho còn trống.', 'Bấm để lấy ra túi.', move('bag')),
        ),
        this.card,
      ),
      el('div', 'bag-foot', safe ? 'Bấm vào món đồ để cất hoặc lấy.' : 'Chỉ cất và lấy đồ được trong thành. Khi chết, món không có ổ khóa trong túi rơi tại chỗ.'),
    );
  }

  private renderTrade(): void {
    const t = this.state.trade!;
    const offered = new Set(t.mine.map((i) => i.id));
    const offer = (ids: Iterable<string>) => this.act({ kind: 'tradeOffer', itemIds: [...ids] });
    const confirm = button(t.myConfirm ? 'Đã đồng ý, chờ người kia' : 'Đồng ý trao đổi', () => this.act({ kind: 'tradeConfirm', revision: t.revision }), 'btn-main');
    confirm.disabled = t.myConfirm;
    const head = (text: string, agreed = false): HTMLElement => el('div', '', el('b', '', text), agreed ? ' đã đồng ý' : '');
    this.root.replaceChildren(
      el('div', 'title', `Giao dịch với ${t.with}`),
      el(
        'div',
        'bag-cols',
        el(
          'div',
          'bag-list scroll',
          head('Bạn đưa', t.myConfirm),
          this.list(t.mine, 'Chưa có gì.', 'Bấm để rút lại.', (id) => offer([...offered].filter((o) => o !== id))),
          head(`${t.with} đưa`, t.theirConfirm),
          this.list(t.theirs, 'Chưa có gì.', '', null),
          head('Túi của bạn'),
          this.list(this.state.items.filter((i) => i.loc === 'bag' && !offered.has(i.id)), 'Không còn món nào.', 'Bấm để đưa vào giao dịch.', (id) => offer([...offered, id])),
        ),
        this.card,
      ),
      el('div', 'window-head', button('Hủy', () => this.close()), confirm),
    );
  }
}
