/**
 * The party window (`apps/client/src/ui/PartyPanel.ts`): members, players close enough to invite, and leaving. Playing
 * locks the mouse, so everything that needs a click lives here and not on the party frames of the HUD.
 */
import { FORM_KINDS } from '@shared/playerEffects';
import type { ClientAction } from '@shared/protocol';
import type { OnlineSession } from '../net/OnlineSession';
import type { OnlineState } from '../net/OnlineState';
import { button, el, shieldMouse } from './dom';
import { icon } from './icons';

/** How long an invited player's button stays off (s). */
const ASKED_SECONDS = 10;
const MAX_NEARBY = 8;

export class PartyPanel {
  private readonly root = el('div', 'window plate party-window');
  private open = false;
  private shown = '';
  private readonly bars = new Map<string, { fill: HTMLElement; text: HTMLElement }>();
  private readonly asked = new Map<string, number>();

  constructor(
    parent: HTMLElement,
    private readonly session: OnlineSession,
    private readonly state: OnlineState,
    private readonly onClose: () => void,
  ) {
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-label', 'Nhóm');
    shieldMouse(this.root);
    parent.append(this.root);
  }

  get isOpen(): boolean {
    return this.open;
  }

  toggle(open = !this.open): void {
    if (open === this.open) return;
    this.open = open;
    this.root.style.display = open ? 'flex' : 'none';
    this.shown = '';
    if (!open) this.onClose();
  }

  update(now: number): void {
    if (!this.open) return;
    const { party, selfId } = this.state;
    for (const [id, until] of this.asked) if (until <= now) this.asked.delete(id);
    const mayInvite = party.members.length === 0 || party.leaderId === selfId;
    const nearby = (this.session.latestSnapshot?.players ?? [])
      .filter((p) => p.id !== selfId && !this.state.inParty(p.id) && FORM_KINDS[p.form] !== 'disguise')
      .slice(0, MAX_NEARBY)
      .map((p) => ({ id: p.id, name: p.name, level: p.level, asked: this.asked.has(p.id) }))
      .sort((a, b) => a.name.localeCompare(b.name, 'vi'));

    // HP changes all the time: only the bars follow it, so a button never vanishes under the mouse.
    const key = JSON.stringify([party.leaderId, party.members.map((m) => [m.id, m.name, m.level, m.online]), nearby, mayInvite]);
    if (key !== this.shown) {
      this.shown = key;
      this.render(nearby, mayInvite, now);
    }
    for (const m of party.members) {
      const bar = this.bars.get(m.id);
      if (!bar) continue;
      bar.fill.parentElement!.classList.toggle('low', m.hp < 0.3 * m.maxHp);
      bar.fill.style.width = `${Math.round((100 * m.hp) / Math.max(1, m.maxHp))}%`;
      bar.text.textContent = !m.online ? 'Mất kết nối' : m.hp <= 0 ? 'Đã gục' : `${m.hp.toLocaleString('vi-VN')}/${m.maxHp.toLocaleString('vi-VN')}`;
    }
  }

  private render(nearby: ReadonlyArray<{ id: string; name: string; level: number; asked: boolean }>, mayInvite: boolean, now: number): void {
    const { party, selfId } = this.state;
    const act = (a: ClientAction): void => this.session.act(a);
    const small = (label: string, name: string, onClick: () => void): HTMLButtonElement => {
      const b = button(label, onClick, 'btn-s');
      b.setAttribute('aria-label', `${label} ${name}`);
      return b;
    };
    this.bars.clear();
    const members = party.members.map((m) => {
      const fill = el('div');
      const text = el('span', 'muted');
      this.bars.set(m.id, { fill, text });
      const row = el(
        'div',
        'party-row',
        el('div', 'crown', ...(m.id === party.leaderId ? [icon('crown')] : [])),
        el(
          'div',
          'who',
          el('div', '', el('b', '', m.name), el('span', 'muted', ` cấp ${m.level}${m.id === selfId ? ', bạn' : ''}${m.id === party.leaderId ? ', trưởng nhóm' : ''}`)),
          el('div', 'party-hp', fill),
        ),
        text,
        ...(party.leaderId === selfId && m.id !== selfId ? [small('Mời ra', m.name, () => act({ kind: 'partyKick', targetId: m.id }))] : [el('span')]),
      );
      row.classList.toggle('away', !m.online);
      return row;
    });
    const close = button('Đóng (G)', () => this.toggle(false), 'btn-s');
    this.root.replaceChildren(
      el('div', 'window-head', el('div', 'title', 'Nhóm'), close),
      ...(members.length > 0 ? members : [el('div', 'muted', 'Bạn chưa có nhóm. Mời một người ở gần để lập nhóm.')]),
      el('div', 'party-sub', mayInvite ? 'Người ở gần' : 'Mời thêm người'),
      ...(!mayInvite
        ? [el('div', 'muted', 'Chỉ trưởng nhóm mời thêm được người.')]
        : nearby.length === 0
          ? [el('div', 'muted', 'Không có ai ở gần.')]
          : nearby.map((p) => {
              const invite = small(p.asked ? 'Đã mời' : 'Mời', p.name, () => {
                this.asked.set(p.id, now + ASKED_SECONDS);
                act({ kind: 'partyInvite', targetId: p.id });
              });
              invite.disabled = p.asked;
              return el('div', 'party-row near', el('div', 'who', el('b', '', p.name), el('span', 'muted', ` cấp ${p.level}`)), invite);
            })),
      ...(members.length > 0 ? [el('div', 'party-foot', button('Rời nhóm', () => act({ kind: 'partyLeave' })))] : []),
    );
  }
}
