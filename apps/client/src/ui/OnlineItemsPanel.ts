/** Bag, stash and trade window for stored characters (`apps/client/src/ui/OnlineItemsPanel.ts`). The server owns every item. */
import { ITEMS } from '@shared/gameData';
import { PROTOCOL_LIMITS, type ClientAction, type ItemView } from '@shared/protocol';
import type { OnlineState } from '../net/OnlineState';
import { button, el, shieldMouse } from './dom';
import { itemCard, itemGrid, type GridItem } from './itemGrid';
import { purse } from './questCard';

/** After the other side changes their offer, "agree" rests this long, so a click meant for the old offer cannot take the new one. */
const REVIEW_MS = 1500;

const worth = (items: readonly ItemView[]): number => items.reduce((sum, i) => sum + (ITEMS.get(i.defId)?.price ?? 0) * i.count, 0);

const view = (i: ItemView): GridItem => ({ key: i.id, defId: i.defId, count: i.count });

export class OnlineItemsPanel {
  private readonly root = el('div', 'window plate bag');
  private open = false;
  private card = itemCard(null);
  /** The item on the card, and what a click on each listed item does. */
  private lookedAt = '';
  private readonly listed = new Map<string, { item: GridItem; hint: string }>();
  private theirOffer = '';
  private reviewUntil = 0;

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

  /** Call when items or the trade changed. Keeps the scroll position, the focused item and the card. */
  refresh(): void {
    this.root.style.display = this.isOpen ? 'flex' : 'none';
    this.root.classList.toggle('trade', this.state.trade !== null);
    if (!this.state.trade) this.theirOffer = '';
    if (!this.isOpen) return;
    const focused = this.root.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.key : undefined;
    const scrolls = [...this.root.querySelectorAll('.scroll')].map((e) => e.scrollTop);
    this.listed.clear();
    this.card = itemCard(null);
    if (this.state.trade) this.renderTrade();
    else this.renderItems();
    this.root.querySelectorAll('.scroll').forEach((e, i) => (e.scrollTop = scrolls[i] ?? 0));
    if (this.listed.has(this.lookedAt)) this.look(this.lookedAt);
    if (focused) this.root.querySelector<HTMLElement>(`[data-key="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
  }

  private look(id: string): void {
    const seen = this.listed.get(id);
    if (!seen) return;
    this.lookedAt = id;
    const next = itemCard(seen.item, seen.hint);
    this.card.replaceWith(next);
    this.card = next;
  }

  private list(items: readonly ItemView[], empty: string, hint: string, onClick: ((id: string) => void) | null): HTMLElement {
    for (const i of items) this.listed.set(i.id, { item: view(i), hint: onClick ? hint : '' });
    return itemGrid(items.map(view), empty, (i) => this.look(i.key), onClick && ((i) => onClick(i.key)));
  }

  private renderItems(): void {
    const { items } = this.state;
    const safe = this.onSafeGround();
    const move = (to: 'bag' | 'stash') => (safe ? (id: string) => this.act({ kind: 'moveItems', itemIds: [id], to }) : null);
    this.root.replaceChildren(
      el('div', 'window-head', el('div', 'title', 'Túi đồ'), purse(this.state.gold), button('Đóng (I)', () => this.close(), 'btn-s')),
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
    const now = performance.now();
    const theirs = t.theirs.map((i) => `${i.id}:${i.count}`).sort().join();
    if (this.theirOffer !== `${t.withId}|${theirs}`) {
      // The first look at an empty offer is not a change.
      if (this.theirOffer !== '') {
        this.reviewUntil = now + REVIEW_MS;
        setTimeout(() => this.refresh(), REVIEW_MS + 20);
      }
      this.theirOffer = `${t.withId}|${theirs}`;
    }
    const reviewing = now < this.reviewUntil;
    const offered = new Set(t.mine.map((i) => i.id));
    const full = offered.size >= PROTOCOL_LIMITS.maxItemsPerAction;
    const offer = (ids: Iterable<string>) => this.act({ kind: 'tradeOffer', itemIds: [...ids] });

    const side = (title: string, items: readonly ItemView[], agreed: boolean, grid: HTMLElement): HTMLElement => {
      const e = el(
        'div',
        'trade-side',
        el('div', 'window-head', el('b', '', title), el('span', 'trade-state', agreed ? 'Đã đồng ý' : 'Đang chọn')),
        el('div', 'trade-goods scroll', grid),
        el('div', 'muted', items.length > 0 ? `${items.length} món, giá khoảng ${worth(items).toLocaleString('vi-VN')} vàng` : 'Chưa đưa món nào'),
      );
      e.classList.toggle('agreed', agreed);
      return e;
    };
    const nothing = t.mine.length === 0 && t.theirs.length === 0;
    const [note, warn] = nothing
      ? ['Bấm vào đồ trong túi để đưa vào giao dịch.', false]
      : reviewing
        ? [`${t.with} vừa đổi đồ. Xem lại trước khi đồng ý.`, true]
        : t.myConfirm
          ? [`Đang chờ ${t.with} đồng ý. Nếu ai đổi đồ, cả hai phải đồng ý lại.`, false]
          : t.theirs.length === 0
            ? [`${t.with} chưa đưa gì. Đồng ý lúc này là bạn cho không.`, true]
            : full
              ? [`Mỗi lần chỉ đưa được ${PROTOCOL_LIMITS.maxItemsPerAction} món.`, true]
              : t.theirConfirm
                ? [`${t.with} đã đồng ý. Bạn đồng ý thì đồ được trao ngay.`, false]
                : ['Khi cả hai cùng đồng ý, đồ được trao ngay.', false];
    const confirm = button(t.myConfirm ? 'Đã đồng ý' : 'Đồng ý trao đổi', () => this.act({ kind: 'tradeConfirm', revision: t.revision }), 'btn-main');
    confirm.disabled = t.myConfirm || nothing || reviewing;
    const noteLine = el('div', warn ? 'warn' : 'muted', note as string);
    noteLine.setAttribute('role', 'status');

    this.root.replaceChildren(
      el('div', 'title', `Giao dịch với ${t.with}`),
      el(
        'div',
        'trade-sides',
        side('Bạn đưa', t.mine, t.myConfirm, this.list(t.mine, '', 'Bấm để rút lại.', (id) => offer([...offered].filter((o) => o !== id)))),
        side(`${t.with} đưa`, t.theirs, t.theirConfirm, this.list(t.theirs, '', '', null)),
      ),
      el(
        'div',
        'bag-cols',
        el(
          'div',
          'trade-bag',
          el('b', '', 'Túi của bạn'),
          el(
            'div',
            'scroll',
            this.list(this.state.items.filter((i) => i.loc === 'bag' && !offered.has(i.id)), 'Không còn món nào.', full ? '' : 'Bấm để đưa vào giao dịch.', full ? null : (id) => offer([...offered, id])),
          ),
        ),
        this.card,
      ),
      el('div', 'window-head', button('Hủy (Esc)', () => this.close()), noteLine, confirm),
    );
  }
}
