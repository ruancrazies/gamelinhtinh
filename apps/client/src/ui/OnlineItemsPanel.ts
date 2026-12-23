/** Bag, stash and trade window for stored characters (`apps/client/src/ui/OnlineItemsPanel.ts`). The server owns every item. */
import { ITEMS } from '@shared/gameData';
import type { ClientAction, ItemView } from '@shared/protocol';
import { RARITY_COLOR } from '../game/Inventory';
import type { OnlineState } from '../net/OnlineState';
import { button, el, PANEL_CSS } from './dom';

const LIST_CSS = 'display:flex;flex-direction:column;gap:2px;overflow:auto;max-height:38vh;min-height:40px;';

export class OnlineItemsPanel {
  private readonly root: HTMLDivElement;
  private open = false;

  constructor(
    parent: HTMLElement,
    private readonly state: OnlineState,
    private readonly act: (action: ClientAction) => void,
    /** The stash opens only on safe ground. */
    private readonly onSafeGround: () => boolean,
  ) {
    this.root = el('div', `${PANEL_CSS}position:fixed;right:18px;top:70px;width:330px;z-index:30;padding:12px;display:none;flex-direction:column;gap:8px;`);
    parent.append(this.root);
  }

  get isOpen(): boolean {
    return this.open || this.state.trade !== null;
  }

  toggle(): void {
    this.open = !this.open;
    this.refresh();
  }

  close(): void {
    if (this.state.trade) this.act({ kind: 'tradeCancel' });
    this.open = false;
    this.refresh();
  }

  /** Call when items or the trade changed. */
  refresh(): void {
    this.root.style.display = this.isOpen ? 'flex' : 'none';
    if (!this.isOpen) return;
    if (this.state.trade) this.renderTrade();
    else this.renderItems();
  }

  private row(item: ItemView, hint: string, onClick: (() => void) | null): HTMLElement {
    const def = ITEMS.get(item.defId);
    const css = 'display:flex;justify-content:space-between;gap:8px;padding:4px 6px;border:0;border-radius:4px;background:rgba(255,255,255,0.05);color:inherit;font:inherit;text-align:left;width:100%;';
    const label = el('span', `color:${RARITY_COLOR[def?.rarity ?? ''] ?? '#ddd'};`, `${def?.name ?? item.defId}${def && !def.dropsOnDeath ? ' 🔒' : ''}`);
    const row = el('button', css + (onClick ? 'cursor:pointer;' : ''), label, el('span', '', `×${item.count}`));
    row.type = 'button';
    row.disabled = onClick === null;
    row.title = [def?.description, onClick ? hint : ''].filter(Boolean).join('\n');
    if (onClick) row.addEventListener('click', onClick);
    return row;
  }

  private list(items: readonly ItemView[], empty: string, hint: string, onClick: ((item: ItemView) => void) | null): HTMLElement {
    if (items.length === 0) return el('div', 'opacity:.6;padding:4px 0;', empty);
    const price = (i: ItemView) => ITEMS.get(i.defId)?.price ?? 0;
    const sorted = [...items].sort((a, b) => price(b) - price(a) || a.defId.localeCompare(b.defId));
    return el('div', LIST_CSS, ...sorted.map((i) => this.row(i, hint, onClick && (() => onClick(i)))));
  }

  private renderItems(): void {
    const { items } = this.state;
    const safe = this.onSafeGround();
    const move = (to: 'bag' | 'stash') => (safe ? (i: ItemView) => this.act({ kind: 'moveItems', itemIds: [i.id], to }) : null);
    this.root.replaceChildren(
      el('div', 'font-weight:700;font-size:14px;', 'Túi đồ (I để đóng)'),
      this.list(items.filter((i) => i.loc === 'bag'), 'Trống. Đánh quái để nhặt đồ.', 'Bấm để cất vào kho', move('stash')),
      el('div', 'font-weight:700;font-size:14px;', 'Kho đồ'),
      this.list(items.filter((i) => i.loc === 'stash'), 'Kho trống.', 'Bấm để lấy ra túi', move('bag')),
      el('div', 'opacity:.6;font-size:11px;', safe ? 'Bấm vào món đồ để cất hoặc lấy.' : 'Chỉ cất và lấy đồ được trong thành. Khi chết, món không có 🔒 trong túi rơi tại chỗ.'),
    );
  }

  private renderTrade(): void {
    const t = this.state.trade!;
    const offered = new Set(t.mine.map((i) => i.id));
    const offer = (ids: Iterable<string>) => this.act({ kind: 'tradeOffer', itemIds: [...ids] });
    const confirm = button(t.myConfirm ? 'Đã đồng ý, chờ người kia' : 'Đồng ý trao đổi', () => this.act({ kind: 'tradeConfirm', revision: t.revision }), 'flex:1;background:#3d7a4a;');
    confirm.disabled = t.myConfirm;
    this.root.replaceChildren(
      el('div', 'font-weight:700;font-size:14px;', `Giao dịch với ${t.with}`),
      el('div', 'opacity:.75;', `Bạn đưa${t.myConfirm ? ' ✓' : ''}`),
      this.list(t.mine, 'Chưa có gì.', 'Bấm để rút lại', (i) => offer([...offered].filter((id) => id !== i.id))),
      el('div', 'opacity:.75;', `${t.with} đưa${t.theirConfirm ? ' ✓' : ''}`),
      this.list(t.theirs, 'Chưa có gì.', '', null),
      el('div', 'opacity:.75;', 'Túi của bạn'),
      this.list(this.state.items.filter((i) => i.loc === 'bag' && !offered.has(i.id)), 'Không còn món nào.', 'Bấm để đưa vào giao dịch', (i) => offer([...offered, i.id])),
      el('div', 'display:flex;gap:8px;', confirm, button('Hủy', () => this.act({ kind: 'tradeCancel' }))),
    );
  }
}
