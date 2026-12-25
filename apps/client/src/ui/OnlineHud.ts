/**
 * Everything on screen that exists only online (`apps/client/src/ui/OnlineHud.ts`): chat, party, invitations, duel state,
 * world news, and the contextual menu for players, story NPCs and ferries.
 *
 * Usable with the mouse locked: X opens the menu, digits choose, Y/N answer invitations, Enter chats.
 */
import { FORM_KINDS } from '@shared/playerEffects';
import type { ChatChannel, ClientAction, NpcSnapshot, PlayerSnapshot, ServerGameEvent } from '@shared/protocol';
import { PROTOCOL_LIMITS } from '@shared/protocol';
import { ferryAt } from '@shared/shardMap';
import { factionName } from '@shared/livingWorld/cast';
import type { OnlineSession } from '../net/OnlineSession';
import type { OnlineState } from '../net/OnlineState';
import { button, el, key } from './dom';

const PLAYER_REACH = 8;
const NPC_REACH = 5.5;
const MAX_CHAT_LINES = 60;
const TOAST_MS = 4500;

const CHANNELS: Record<ChatChannel, { readonly label: string; readonly color: string }> = {
  near: { label: 'Gần', color: '#e8e8e8' },
  party: { label: 'Nhóm', color: '#8fd0ff' },
  world: { label: 'Khu', color: '#ffd98a' },
};

const DUEL_REASON: Record<string, string> = {
  defeated: 'hạ gục',
  forfeit: 'bỏ cuộc',
  left_area: 'rời khu đấu',
  timeout: 'hết giờ',
};

const COMPASS = ['Nam', 'Đông Nam', 'Đông', 'Đông Bắc', 'Bắc', 'Tây Bắc', 'Tây', 'Tây Nam'];

interface MenuChoice {
  readonly label: string;
  readonly action: ClientAction;
}

interface Subject {
  readonly key: string;
  readonly title: string;
  readonly choices: readonly MenuChoice[];
}

/** "1,2 km, hướng Đông Bắc" from one point to another (+x east, -z north). */
export function directionText(dx: number, dz: number): string {
  const d = Math.hypot(dx, dz);
  const dir = COMPASS[Math.round(Math.atan2(dx, dz) / (Math.PI / 4) + 8) % 8];
  return `${d >= 1000 ? `${(d / 1000).toFixed(1).replace('.', ',')} km` : `${Math.round(d / 10) * 10} m`}, hướng ${dir}`;
}

export class OnlineHud {
  private readonly root = el('div', 'online');
  private readonly chatLines = el('div', 'chat-lines');
  private readonly chatInput = el('input', 'field');
  private readonly channelButton = button(CHANNELS.near.label, () => this.nextChannel());
  private readonly chatRow = el('div', 'chat-row', this.channelButton, this.chatInput);
  private readonly partyBox = el('div', 'party');
  private readonly newsBox = el('div', 'news');
  private readonly toasts = el('div', 'toasts');
  private readonly invitationBox = el('div', 'invite plate plate-s');
  private readonly prompt = el('div', 'prompt plate plate-s');
  private channel: ChatChannel = 'near';
  private menuFor: string | null = null;
  private subject: Subject | null = null;
  private shown = '';
  private readonly lastNews = new Map<string, string>();

  constructor(
    parent: HTMLElement,
    private readonly session: OnlineSession,
    private readonly state: OnlineState,
    /** ID of the boss chest within reach. */
    private readonly chestNear: (x: number, z: number) => string | null,
  ) {
    this.chatInput.maxLength = PROTOCOL_LIMITS.maxChatLength;
    this.chatInput.setAttribute('aria-label', 'Tin nhắn');
    this.chatInput.placeholder = 'Enter để gửi, Tab để đổi kênh, Esc để thoát';
    this.chatInput.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.isComposing) return;
      if (e.key === 'Enter') this.sendChat();
      else if (e.key === 'Escape') this.closeChat();
      else if (e.key === 'Tab') {
        e.preventDefault();
        this.nextChannel();
      }
    });
    this.root.append(
      el('div', 'chat', this.chatLines, this.chatRow),
      this.partyBox,
      this.newsBox,
      this.toasts,
      this.invitationBox,
      this.prompt,
    );
    parent.append(this.root);
  }

  // ------------------------------------------------------------------------- input

  /** True when the key was meant for the online HUD. */
  handleKey(e: KeyboardEvent): boolean {
    if (e.ctrlKey || e.altKey || e.metaKey || e.repeat) return false;
    if (e.code === 'Enter' || e.code === 'NumpadEnter') {
      this.openChat();
      return true;
    }
    if ((e.code === 'KeyY' || e.code === 'KeyN') && this.state.invitations.length > 0) {
      this.answer(e.code === 'KeyY');
      return true;
    }
    if (e.code === 'KeyX' && this.subject) {
      // A single choice needs no menu.
      if (this.subject.choices.length === 1) this.session.act(this.subject.choices[0].action);
      else this.menuFor = this.menuFor === this.subject.key ? null : this.subject.key;
      return true;
    }
    const digit = /^(?:Digit|Numpad)([1-9])$/.exec(e.code)?.[1];
    if (digit && this.subject && this.menuFor === this.subject.key) {
      const choice = this.subject.choices[Number(digit) - 1];
      if (choice) {
        this.session.act(choice.action);
        this.menuFor = null;
      }
      return true;
    }
    if (e.code === 'Escape' && this.menuFor) {
      this.menuFor = null;
      return true;
    }
    return false;
  }

  private openChat(): void {
    this.chatRow.style.display = 'flex';
    this.chatInput.focus();
  }

  private closeChat(): void {
    this.chatInput.value = '';
    this.chatInput.blur();
    this.chatRow.style.display = 'none';
  }

  private nextChannel(): void {
    const all: ChatChannel[] = this.state.party.members.length > 0 ? ['near', 'party', 'world'] : ['near', 'world'];
    this.channel = all[(all.indexOf(this.channel) + 1) % all.length];
    this.channelButton.textContent = CHANNELS[this.channel].label;
    this.chatInput.focus();
  }

  private sendChat(): void {
    const text = this.chatInput.value.trim();
    if (text) this.session.act({ kind: 'chat', channel: this.channel, text });
    this.closeChat();
  }

  private answer(accept: boolean): void {
    const action = this.state.answer(accept);
    if (action) this.session.act(action);
  }

  // ------------------------------------------------------------------------- events

  onEvent(ev: ServerGameEvent): void {
    switch (ev.kind) {
      case 'chat':
        this.addLine(`[${CHANNELS[ev.channel].label}] ${ev.from}: ${ev.text}`, CHANNELS[ev.channel].color);
        break;
      case 'notice':
        this.toast(ev.text);
        break;
      case 'error':
        if (ev.code === 'action_failed' || ev.code === 'rate_limited') this.toast(ev.message, '#ffb3a6');
        break;
      case 'npcSpeech':
        this.addLine(`${ev.name}: ${ev.text}`, ev.accepted === false ? '#ffb3a6' : '#c9f0c0');
        break;
      case 'worldNews':
        // Position updates repeat the same text.
        if (this.lastNews.get(ev.eventId) !== ev.text) this.addLine(`Tin đồn: ${ev.text}`, '#ffd98a');
        this.lastNews.set(ev.eventId, ev.text);
        if (ev.over) this.toast(ev.text, '#ffd98a');
        break;
      case 'reputation':
        this.toast(`Uy tín với ${factionName(ev.faction)} ${ev.change >= 0 ? '+' : ''}${ev.change} (hiện ${ev.total})`, ev.change >= 0 ? '#c9f0c0' : '#ffb3a6');
        break;
      case 'duelStarted':
        this.toast(`Trận giao hữu bắt đầu sau ${ev.seconds} giây`, '#ffd98a');
        break;
      case 'duelEnded':
        this.toast(ev.won === null ? 'Trận giao hữu hòa' : `${ev.won ? 'Bạn thắng' : 'Bạn thua'} trận giao hữu (${DUEL_REASON[ev.reason]})`, ev.won ? '#c9f0c0' : '#ffd98a');
        break;
      case 'tradeEnded':
        this.toast(ev.reason, ev.done ? '#c9f0c0' : '#ffd98a');
        break;
    }
  }

  private addLine(text: string, color: string): void {
    const line = el('div', '', text);
    line.style.color = color;
    this.chatLines.append(line);
    while (this.chatLines.childElementCount > MAX_CHAT_LINES) this.chatLines.firstElementChild!.remove();
  }

  toast(text: string, color = 'var(--text)'): void {
    const t = el('div', 'plate plate-s', text);
    t.style.color = color;
    t.setAttribute('role', 'status');
    this.toasts.append(t);
    while (this.toasts.childElementCount > 4) this.toasts.firstElementChild!.remove();
    setTimeout(() => t.remove(), TOAST_MS);
  }

  // ------------------------------------------------------------------------- per frame

  update(now: number, visible: boolean): void {
    this.root.style.display = visible ? 'block' : 'none';
    this.state.dropExpired(now);
    this.subject = visible ? this.findSubject() : null;
    if (this.menuFor !== this.subject?.key) this.menuFor = null;
    const me = this.session.playerSim;
    const invite = this.state.invitations[0];
    const { duel, party, news } = this.state;
    const newsLines = [...news.values()].slice(-3).map((n) => (n.x === undefined || n.z === undefined ? n.text : `${n.text} (${directionText(n.x - me.x, n.z - me.z)})`));
    const countdown = duel ? Math.ceil(duel.beginsAt - now) : 0;

    // Rebuild the DOM only when something shown has changed.
    const key = JSON.stringify([this.subject, this.menuFor, invite?.text, newsLines, countdown > 0 ? countdown : duel !== null, party]);
    if (key === this.shown) return;
    this.shown = key;

    this.newsBox.replaceChildren(
      ...(duel ? [el('div', '', countdown > 0 ? `Giao hữu: ${countdown}` : 'Đang giao hữu')] : []),
      ...newsLines.map((text) => el('div', '', text)),
    );
    this.renderParty();
    this.invitationBox.style.display = invite ? 'block' : 'none';
    if (invite) {
      this.invitationBox.replaceChildren(
        el('div', 'window-head', invite.text, button('Đồng ý (Y)', () => this.answer(true), 'btn-main'), button('Từ chối (N)', () => this.answer(false))),
      );
    }
    this.renderPrompt();
  }

  private renderParty(): void {
    const { party, selfId } = this.state;
    this.partyBox.replaceChildren(
      ...party.members.map((m) => {
        const kick = party.leaderId === selfId && m.id !== selfId ? [button('✕', () => this.session.act({ kind: 'partyKick', targetId: m.id }), 'btn-s')] : [];
        if (kick[0]) {
          kick[0].setAttribute('aria-label', `Mời ${m.name} rời nhóm`);
          kick[0].style.pointerEvents = 'auto';
        }
        const hp = el('div');
        hp.style.width = `${Math.round((100 * m.hp) / Math.max(1, m.maxHp))}%`;
        const card = el('div', 'plate plate-s', el('div', 'window-head', el('span', '', `${m.name}, cấp ${m.level}${m.id === party.leaderId ? ' (trưởng nhóm)' : ''}`), ...kick), el('div', 'party-hp', hp));
        card.style.opacity = m.online ? '1' : '0.5';
        return card;
      }),
      ...(party.members.length > 0 ? [button('Rời nhóm', () => this.session.act({ kind: 'partyLeave' }), 'btn-s leave')] : []),
    );
  }

  private renderPrompt(): void {
    const s = this.subject;
    this.prompt.style.display = s ? 'block' : 'none';
    if (!s) return;
    if (this.menuFor === s.key) {
      this.prompt.replaceChildren(el('div', 'title', s.title), ...s.choices.map((c, i) => el('div', '', key(String(i + 1)), c.label)));
    } else {
      this.prompt.replaceChildren(key('X'), s.choices.length === 1 ? s.choices[0].label : s.title);
    }
  }

  /** The nearest thing X would act on. */
  private findSubject(): Subject | null {
    const snap = this.session.latestSnapshot;
    const me = this.session.playerSim;
    if (!snap || !me.alive || this.session.status !== 'connected') return null;
    if (this.state.duel) return { key: 'duel', title: 'Giao hữu', choices: [{ label: 'Bỏ cuộc', action: { kind: 'duelForfeit' } }] };
    const chestId = this.chestNear(me.x, me.z);
    if (chestId) return { key: chestId, title: 'Rương thưởng', choices: [{ label: 'Mở rương thưởng', action: { kind: 'openChest', chestId } }] };
    const nearest = <T extends NpcSnapshot | PlayerSnapshot>(list: readonly T[], reach: number): T | null => {
      let best: T | null = null;
      let bestD = reach;
      for (const e of list) {
        const d = Math.hypot(e.x - me.x, e.z - me.z);
        if (e.alive && e.id !== snap.selfId && d < bestD) [best, bestD] = [e, d];
      }
      return best;
    };
    const npc = nearest(snap.npcs, NPC_REACH);
    if (npc) {
      return {
        key: npc.id,
        title: npc.name,
        choices: [
          { label: 'Hỏi chuyện', action: { kind: 'npcTalk', npcId: npc.id, topic: 'news' } },
          { label: npc.side === 'gang' ? 'Xin nhập bọn' : 'Đề nghị hộ tống', action: { kind: 'npcTalk', npcId: npc.id, topic: 'join' } },
        ],
      };
    }
    const player = nearest(snap.players.filter((p) => FORM_KINDS[p.form] !== 'disguise' || this.state.inParty(p.id)), PLAYER_REACH);
    if (player) {
      const targetId = player.id;
      return {
        key: player.id,
        title: player.name,
        choices: [
          ...(this.state.inParty(targetId) ? [] : [{ label: 'Mời vào nhóm', action: { kind: 'partyInvite', targetId } as const }]),
          { label: 'Thách đấu giao hữu', action: { kind: 'duelRequest', targetId, team: false } },
          ...(this.state.party.members.length > 1 && !this.state.inParty(targetId) ? [{ label: 'Thách đấu cả nhóm', action: { kind: 'duelRequest', targetId, team: true } as const }] : []),
          ...(this.state.persistent ? [{ label: 'Giao dịch', action: { kind: 'tradeRequest', targetId } as const }] : []),
        ],
      };
    }
    const trip = ferryAt(me.x, me.z);
    return trip && { key: 'ferry', title: trip.from.name, choices: [{ label: `Lên phà sang ${trip.to.name}`, action: { kind: 'ferry' } }] };
  }
}
