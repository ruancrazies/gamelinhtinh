/** The journal (key L): accepted quests, how far along they are, and giving one up. */
import type { ClientAction } from '@shared/protocol';
import { giverById } from '@shared/quests/givers';
import { MAX_ACTIVE_QUESTS } from '@shared/quests/questRules';
import type { ActiveQuest, OnlineState } from '../net/OnlineState';
import { button, el, shieldMouse } from './dom';
import { progressText, purse, questCard, timeText } from './questCard';

export class JournalPanel {
  private readonly root = el('div', 'window plate journal');
  private open = false;
  /** The quest whose "give up" was pressed once. */
  private dropping = '';

  constructor(
    parent: HTMLElement,
    private readonly state: OnlineState,
    private readonly act: (action: ClientAction) => void,
    private readonly now: () => number,
    private readonly onClose: () => void,
  ) {
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-label', 'Nhật ký việc');
    shieldMouse(this.root);
    parent.append(this.root);
  }

  get isOpen(): boolean {
    return this.open;
  }

  toggle(open = !this.open): void {
    if (open === this.open) return;
    this.open = open;
    this.dropping = '';
    this.root.style.display = open ? 'flex' : 'none';
    if (open) this.refresh();
    else this.onClose();
  }

  /** Call when quests, items or gold changed. */
  refresh(): void {
    if (!this.open) return;
    const { quests, persistent, gold } = this.state;
    this.root.replaceChildren(
      el('div', 'window-head', el('div', 'title', 'Nhật ký việc'), purse(gold), button('Đóng (L)', () => this.toggle(false), 'btn-s')),
      ...(quests.length > 0
        ? [el('div', 'quest-list scroll', ...quests.map((q) => this.card(q)))]
        : [el('div', 'muted', persistent ? 'Bạn chưa nhận việc nào. Tìm người hoặc bảng có dấu ! ở Hub City và các thị trấn, bắt chuyện với người dân, hoặc cứ đi đây đi đó.' : 'Khách chơi thử chưa nhận việc được. Hãy đăng nhập để nhận việc và giữ tiến độ.')]),
      el('div', 'bag-foot', el('span', '', `Đang làm ${quests.length}/${MAX_ACTIVE_QUESTS} việc`), el('span', '', 'Nơi làm việc có dấu trên bản đồ (M).')),
    );
  }

  private card(q: ActiveQuest): HTMLElement {
    const ready = this.state.isReady(q);
    const giver = giverById(q.giverId);
    const left = `còn ${timeText(q.until - this.now())}`;
    const status = ready ? `Xong rồi. Tới gặp ${giver?.name ?? 'người giao'} ở ${giver?.place ?? ''}, ${left}` : `${progressText(q, this.state.doneOf(q))}, ${left}`;
    const sure = this.dropping === q.id;
    const drop = button(sure ? 'Bấm lần nữa để bỏ' : 'Bỏ việc', () => {
      if (sure) {
        this.dropping = '';
        drop.disabled = true;
        this.act({ kind: 'questAbandon', questId: q.id });
      } else {
        this.dropping = q.id;
        this.refresh();
      }
    }, 'btn-s');
    return questCard(q, status, ready, drop);
  }
}
