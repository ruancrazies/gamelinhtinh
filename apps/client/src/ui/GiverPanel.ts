/**
 * The window of a quest giver (key X beside them): work to hand in, work on offer, and trade. The server decides
 * everything; prices shown here follow the same rules (`quests/economy.ts`) from the stock it reported.
 */
import { ITEMS } from '@shared/gameData';
import type { ClientAction, QuestView, ServerGameEvent } from '@shared/protocol';
import { buyTotal, isTradable, MAX_TRADE_COUNT, sellTotal } from '@shared/quests/economy';
import type { QuestGiver } from '@shared/quests/givers';
import { MAX_ACTIVE_QUESTS } from '@shared/quests/questRules';
import type { OnlineState } from '../net/OnlineState';
import { button, el, shieldMouse } from './dom';
import { itemCard, itemGrid, type GridItem } from './itemGrid';
import { progressText, purse, questCard, timeText, whole } from './questCard';

type Page = 'work' | 'sell' | 'buy';
const PAGES: ReadonlyArray<readonly [Page, string]> = [['work', 'Việc'], ['sell', 'Bán'], ['buy', 'Mua']];

/** Most units whose total the purse covers. */
function affordable(item: string, stock: number, gold: number): number {
  let low = 0;
  let high = Math.min(MAX_TRADE_COUNT, Math.floor(stock));
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (buyTotal(item, mid, stock) <= gold) low = mid;
    else high = mid - 1;
  }
  return low;
}

export class GiverPanel {
  private readonly root = el('div', 'window plate bag giver');
  private giver: QuestGiver | null = null;
  private page: Page = 'work';
  private picked = '';
  private count = 1;
  /** Something was sent and its outcome is not known yet. */
  private waiting = false;
  /** Why the server refused the last request. */
  private refusal = '';

  constructor(
    parent: HTMLElement,
    private readonly state: OnlineState,
    private readonly act: (action: ClientAction) => void,
    private readonly now: () => number,
    private readonly onClose: () => void,
  ) {
    this.root.setAttribute('role', 'dialog');
    shieldMouse(this.root);
    parent.append(this.root);
  }

  get isOpen(): boolean {
    return this.giver !== null;
  }

  open(giver: QuestGiver): void {
    this.giver = giver;
    this.root.setAttribute('aria-label', giver.name);
    this.root.style.display = 'flex';
    this.show('work');
  }

  close(): void {
    if (!this.giver) return;
    this.giver = null;
    this.root.style.display = 'none';
    this.onClose();
  }

  onEvent(ev: ServerGameEvent): void {
    if (!this.giver) return;
    switch (ev.kind) {
      case 'error':
      case 'notice':
        if (!this.waiting) return;
        this.refusal = ev.kind === 'error' ? ev.message : ev.text;
        this.waiting = false;
        // A refused deal usually means the shown stock is out of date.
        if (this.page !== 'work') this.act({ kind: 'marketAsk', giverId: this.giver.id });
        break;
      case 'questOffers':
      case 'quests':
      case 'market':
        this.waiting = false;
        break;
      case 'inventory':
      case 'gold':
        break;
      case 'questEnded':
        // What was just finished may lead to more, such as the next part of a tale.
        if (ev.outcome === 'claimed' && this.page === 'work') this.act({ kind: 'questAsk', giverId: this.giver.id });
        break;
      default:
        return;
    }
    this.refresh();
  }

  private send(action: ClientAction): void {
    this.waiting = true;
    this.refusal = '';
    this.act(action);
    this.refresh();
  }

  private show(page: Page): void {
    this.page = page;
    this.picked = '';
    const giverId = this.giver!.id;
    if (page !== 'work' && this.state.market?.giverId === giverId) {
      this.refusal = '';
      this.refresh();
    } else this.send(page === 'work' ? { kind: 'questAsk', giverId } : { kind: 'marketAsk', giverId });
  }

  private refresh(): void {
    const { giver } = this;
    if (!giver) return;
    const scroll = this.root.querySelector('.scroll')?.scrollTop ?? 0;
    const focused = this.root.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.key : undefined;
    const tabs = el('div', 'seg', ...PAGES.map(([p, label]) => {
      const b = button(label, () => p !== this.page && this.show(p));
      b.setAttribute('aria-pressed', String(p === this.page));
      b.dataset.key = `tab-${p}`;
      return b;
    }));
    this.root.replaceChildren(
      el('div', 'window-head', el('div', '', el('div', 'title', giver.name), el('div', 'muted', giver.place)), purse(this.state.gold), button('Đóng (X)', () => this.close(), 'btn-s')),
      ...(giver.trades ? [tabs] : []),
      ...(this.page === 'work' ? this.workPage(giver) : this.tradePage(giver, this.page)),
    );
    const list = this.root.querySelector('.scroll');
    if (list) list.scrollTop = scroll;
    if (focused) this.root.querySelector<HTMLElement>(`[data-key="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
  }

  private line(text: string, bad = false): HTMLElement {
    const e = el('div', bad ? 'warn' : 'muted', text);
    e.setAttribute('role', 'status');
    return e;
  }

  // ------------------------------------------------------------------------- work

  private workPage(giver: QuestGiver): HTMLElement[] {
    const { quests } = this.state;
    const heard = this.state.offers.get(giver.id);
    const full = quests.length >= MAX_ACTIVE_QUESTS;
    const mine = quests.filter((q) => q.giverId === giver.id).sort((a, b) => Number(this.state.isReady(b)) - Number(this.state.isReady(a)));
    const go = (label: string, action: ClientAction, key: string, disabled = false): HTMLButtonElement => {
      const b = button(label, () => this.send(action), 'btn-main');
      b.disabled = disabled || this.waiting;
      b.dataset.key = key;
      return b;
    };
    const offer = (q: QuestView): HTMLElement => questCard(q, `Hạn ${timeText(q.seconds)}`, false, go('Nhận việc', { kind: 'questAccept', questId: q.id }, q.id, full));
    const offers = heard?.quests ?? [];
    let words = heard?.text ?? 'Đang hỏi việc…';
    if (this.refusal) words = this.refusal;
    else if (full && offers.length > 0) words = `Bạn đang làm ${MAX_ACTIVE_QUESTS} việc. Xong hoặc bỏ bớt một việc rồi hãy nhận thêm.`;
    else if (offers.length === 0 && mine.length > 0) words = 'Làm xong việc đang nhận rồi hãy quay lại.';
    return [
      this.line(words, this.refusal !== ''),
      el(
        'div',
        'quest-list scroll',
        ...mine.map((q) => {
          const ready = this.state.isReady(q);
          const status = ready ? 'Đã xong, trả việc để nhận thưởng' : `${progressText(q, this.state.doneOf(q))}, còn ${timeText(q.until - this.now())}`;
          return questCard(q, status, ready, ...(ready ? [go('Trả việc', { kind: 'questTurnIn', questId: q.id }, q.id)] : []));
        }),
        ...offers.map(offer),
      ),
    ];
  }

  // ------------------------------------------------------------------------- trade

  private tradePage(giver: QuestGiver, side: 'sell' | 'buy'): HTMLElement[] {
    const market = this.state.market?.giverId === giver.id ? this.state.market : null;
    if (!market) return [this.line(this.refusal || 'Đang xem hàng…', this.refusal !== '')];
    const goods: GridItem[] = [];
    if (side === 'sell') {
      for (const id of new Set(this.state.items.filter((i) => i.loc === 'bag' && isTradable(i.defId)).map((i) => i.defId))) goods.push({ key: id, defId: id, count: this.state.inBag(id) });
    } else {
      for (const [id, stock] of market.stock) if (stock >= 1) goods.push({ key: id, defId: id, count: Math.floor(stock) });
    }
    if (!goods.some((g) => g.key === this.picked)) this.picked = '';
    const grid = itemGrid(goods, side === 'sell' ? 'Trong túi không có nguyên liệu nào để bán.' : 'Kho đã hết hàng.', () => {}, (i) => {
      this.picked = i.key;
      this.count = 1;
      this.refresh();
    });
    grid.querySelector(`[data-key="${CSS.escape(this.picked)}"]`)?.classList.add('on');
    const chosen = goods.find((g) => g.key === this.picked);
    return [
      this.line(this.refusal || (side === 'sell' ? 'Bán ở đây được thấp hơn giá gốc, bán càng nhiều càng giảm. Việc thu thập trả đủ giá gốc.' : 'Mua ở đây đắt hơn giá gốc, hàng càng cạn càng đắt.'), this.refusal !== ''),
      el('div', 'bag-cols', el('div', 'bag-list scroll', grid), chosen ? this.dealCard(giver, side, chosen, market.stock.get(chosen.defId) ?? 0) : el('div', 'item-card muted', side === 'sell' ? 'Chọn món muốn bán.' : 'Chọn món muốn mua.')),
    ];
  }

  private dealCard(giver: QuestGiver, side: 'sell' | 'buy', goods: GridItem, stock: number): HTMLElement {
    const item = goods.defId;
    const max = side === 'sell' ? Math.min(MAX_TRADE_COUNT, goods.count) : affordable(item, stock, this.state.gold);
    const card = itemCard(goods);
    if (max < 1) {
      card.append(el('div', 'warn', `Bạn không đủ vàng. Một món giá ${whole(buyTotal(item, 1, stock))} vàng.`));
      return card;
    }
    const total = (): number => (side === 'sell' ? sellTotal : buyTotal)(item, this.count, stock);
    const slider = el('input');
    Object.assign(slider, { type: 'range', min: '1', max: String(max), step: '1' });
    slider.setAttribute('aria-label', 'Số lượng');
    slider.dataset.key = 'count';
    const amount = el('output');
    const deal = button('', () => this.send({ kind: 'marketDeal', giverId: giver.id, side, item, count: this.count, total: total() }), 'btn-main');
    deal.dataset.key = 'deal';
    deal.disabled = this.waiting;
    const set = (n: number): void => {
      this.count = Math.max(1, Math.min(max, n));
      slider.value = String(this.count);
      amount.textContent = whole(this.count);
      deal.textContent = side === 'sell' ? `Bán, nhận ${whole(total())} vàng` : `Mua, trả ${whole(total())} vàng`;
    };
    slider.addEventListener('input', () => set(Number(slider.value)));
    set(this.count);
    const step = (label: string, name: string, to: () => number): HTMLButtonElement => {
      const b = button(label, () => set(to()), 'btn-s');
      b.setAttribute('aria-label', name);
      return b;
    };
    card.append(
      el('div', 'slide', slider, amount),
      el('div', 'seg', step('−', 'Bớt một', () => this.count - 1), step('+', 'Thêm một', () => this.count + 1), step(side === 'sell' ? 'Tất cả' : 'Tối đa', `Chọn ${ITEMS.get(item)?.name ?? item} nhiều nhất`, () => max)),
      deal,
    );
    return card;
  }
}
