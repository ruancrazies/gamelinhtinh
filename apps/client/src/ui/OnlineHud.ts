/**
 * Everything on screen that exists only online (`apps/client/src/ui/OnlineHud.ts`): chat, party frames, invitations, duels,
 * world news, and the contextual menu for players, story NPCs and ferries.
 *
 * Usable with the mouse locked: X opens the menu, digits choose, Y/N answer invitations, Enter chats.
 */
import { FORM_KINDS } from '@shared/playerEffects';
import type { ChatChannel, ClientAction, NpcSnapshot, PartyMemberView, PlayerSnapshot, ServerGameEvent } from '@shared/protocol';
import { PROTOCOL_LIMITS } from '@shared/protocol';
import { ferryAt } from '@shared/shardMap';
import { factionName } from '@shared/livingWorld/cast';
import { pvpModeAt } from '@shared/pvpRules';
import { GIVER_RADIUS, giverById, QUEST_GIVERS, type QuestGiver } from '@shared/quests/givers';
import type { OnlineSession } from '../net/OnlineSession';
import type { OnlineState } from '../net/OnlineState';
import { button, el, key } from './dom';
import { icon } from './icons';
import { goalText, rewardLine, timeText, whole } from './questCard';

const PLAYER_REACH = 8;
const NPC_REACH = 5.5;
const FOLK_REACH = 3.5;
/** Inside the server's limit, so a step of lag does not refuse the player. */
const GIVER_REACH = GIVER_RADIUS - 1.5;
/** The tracker shows the time left once it is this short (s). */
const HURRY_SECONDS = 3600;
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
  /** None: only closes the menu. */
  readonly action?: ClientAction;
  /** Opens a window instead. */
  readonly open?: () => void;
  /** Why the server would refuse it here. */
  readonly blocked?: string;
}

interface Subject {
  readonly key: string;
  readonly title: string;
  /** What X does, before the menu opens. */
  readonly prompt: string;
  readonly choices: readonly MenuChoice[];
}

/** "1,2 km, hướng Đông Bắc" from one point to another (+x east, -z north). */
export function directionText(dx: number, dz: number): string {
  const d = Math.hypot(dx, dz);
  const dir = COMPASS[Math.round(Math.atan2(dx, dz) / (Math.PI / 4) + 8) % 8];
  return `${d >= 1000 ? `${(d / 1000).toFixed(1).replace('.', ',')} km` : `${Math.round(d / 10) * 10} m`}, hướng ${dir}`;
}

/** `share` from 0 to 1. */
function hpBar(share: number): HTMLElement {
  const fill = el('div');
  fill.style.width = `${Math.round(100 * share)}%`;
  const bar = el('div', 'party-hp', fill);
  bar.classList.toggle('low', share < 0.3);
  return bar;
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
  private readonly tracker = el('div', 'tracker');
  private shownTracker = '';
  /** Quests seen so far and whether they were finished, to announce only what changes. */
  private readonly seenQuests = new Map<string, boolean>();
  private questsKnown = false;
  private readonly invitationBox = el('div', 'invite plate plate-s');
  private readonly inviteTime = el('div');
  private readonly duelBox = el('div', 'duel');
  private readonly prompt = el('div', 'prompt plate plate-s');
  private channel: ChatChannel = 'near';
  private menuFor: string | null = null;
  private subject: Subject | null = null;
  private shown = '';
  private readonly lastNews = new Map<string, string>();
  private lastParty: { readonly leaderId: string | null; readonly members: readonly PartyMemberView[] } = { leaderId: null, members: [] };
  private lastTrade: Extract<ServerGameEvent, { kind: 'trade' }> | null = null;

  constructor(
    parent: HTMLElement,
    private readonly session: OnlineSession,
    private readonly state: OnlineState,
    /** ID of the boss chest within reach. */
    private readonly chestNear: (x: number, z: number) => string | null,
    private readonly talkTo: (giver: QuestGiver) => void,
    /** Whoever of the townspeople is nearest, within `reach`. */
    private readonly folkNear: (x: number, z: number, reach: number) => { readonly id: string; readonly name: string } | null,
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
      this.tracker,
      // One column, so nothing in it can cover anything else in it.
      el('div', 'feed', this.duelBox, this.invitationBox, this.newsBox, this.toasts),
      this.prompt,
    );
    parent.append(this.root);
  }

  /** Something stands where the region banner would. */
  get hasFeed(): boolean {
    return this.state.duel !== null || this.state.invitations.length > 0 || this.toasts.childElementCount > 0;
  }

  // ------------------------------------------------------------------------- input

  /** True when the key was meant for the online HUD. */
  handleKey(e: KeyboardEvent): boolean {
    if (e.ctrlKey || e.altKey || e.metaKey || e.repeat) return false;
    if (e.code === 'Enter' || e.code === 'NumpadEnter') {
      // Enter on a focused button presses that button.
      if (e.target instanceof HTMLElement && e.target.closest('button')) return false;
      this.openChat();
      return true;
    }
    if ((e.code === 'KeyY' || e.code === 'KeyN') && this.state.invitations.length > 0) {
      this.answer(e.code === 'KeyY');
      return true;
    }
    if (e.code === 'KeyX' && this.subject) {
      // A single choice needs no menu.
      if (this.subject.choices.length === 1) this.choose(this.subject.choices[0]);
      else this.menuFor = this.menuFor === this.subject.key ? null : this.subject.key;
      return true;
    }
    const digit = /^(?:Digit|Numpad)([1-9])$/.exec(e.code)?.[1];
    if (digit && this.subject && this.menuFor === this.subject.key) {
      const choice = this.subject.choices[Number(digit) - 1];
      if (choice) {
        this.choose(choice);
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

  private choose(choice: MenuChoice): void {
    if (choice.blocked) this.toast(choice.blocked, 'var(--bad)');
    else if (choice.open) choice.open();
    else if (choice.action) this.session.act(choice.action);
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
      case 'folkSpeech':
        this.addLine(`Người dân: ${ev.text}`, '#c9f0c0');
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
      case 'duelEnded':
        this.toast(ev.won === null ? 'Trận giao hữu hòa' : `${ev.won ? 'Bạn thắng' : 'Bạn thua'} trận giao hữu (${DUEL_REASON[ev.reason]})`, ev.won ? '#c9f0c0' : '#ffd98a');
        break;
      case 'trade':
        this.lastTrade = ev;
        break;
      case 'tradeEnded': {
        const t = this.lastTrade;
        this.toast(ev.done && t ? `${ev.reason}: nhận ${t.theirs.length} món, đưa ${t.mine.length} món` : ev.reason, ev.done ? '#c9f0c0' : '#ffd98a');
        this.lastTrade = null;
        break;
      }
      case 'party':
        this.partyNews(ev);
        this.lastParty = ev;
        break;
      case 'joined':
        this.lastParty = { leaderId: null, members: [] };
        this.seenQuests.clear();
        this.questsKnown = false;
        break;
      case 'quests':
        // The first list after joining is the old journal, not news.
        for (const q of ev.quests) if (this.questsKnown && !this.seenQuests.has(q.id)) this.toast(`Đã nhận việc: ${q.title}`, '#c9f0c0');
        for (const q of ev.quests) if (!this.seenQuests.has(q.id)) this.seenQuests.set(q.id, this.state.isReady(q));
        this.questsKnown = true;
        break;
      case 'questEnded':
        this.toast(ev.outcome === 'claimed' ? `Đã trả việc: ${ev.title}` : ev.outcome === 'expired' ? `Quá hạn: ${ev.title}` : ev.outcome === 'failed' ? `Không thành: ${ev.title}` : `Đã bỏ việc: ${ev.title}`, ev.outcome === 'claimed' ? '#c9f0c0' : '#ffd98a');
        break;
      case 'gold':
        if (ev.change !== 0) this.toast(`${ev.change > 0 ? '+' : '−'}${whole(Math.abs(ev.change))} vàng (hiện ${whole(ev.gold)})`, '#ffd98a');
        break;
    }
  }

  /** Says who came and went. */
  private partyNews(next: { readonly leaderId: string | null; readonly members: readonly PartyMemberView[] }): void {
    const before = this.lastParty.members;
    const self = this.state.selfId;
    if (next.members.length === 0) {
      if (before.length > 0) this.toast(before.length === 2 ? 'Nhóm đã giải tán' : 'Bạn không còn trong nhóm', '#ffd98a');
      return;
    }
    if (before.length === 0) {
      const leader = next.members.find((m) => m.id === next.leaderId);
      if (next.leaderId !== self) return this.toast(`Bạn đã vào nhóm của ${leader?.name ?? 'người khác'}`, '#c9f0c0');
    }
    for (const m of next.members) if (m.id !== self && !before.some((b) => b.id === m.id)) this.toast(`${m.name} đã vào nhóm`, '#c9f0c0');
    for (const b of before) if (!next.members.some((m) => m.id === b.id)) this.toast(`${b.name} đã rời nhóm`, '#ffd98a');
    if (before.length > 0 && next.leaderId !== this.lastParty.leaderId) {
      this.toast(next.leaderId === self ? 'Bạn là trưởng nhóm mới' : `${next.members.find((m) => m.id === next.leaderId)?.name ?? ''} là trưởng nhóm mới`, '#ffd98a');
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
    // long ones take longer to read
    setTimeout(() => t.remove(), Math.max(TOAST_MS, text.length * 70));
  }

  // ------------------------------------------------------------------------- per frame

  /** `busy`: a window is open, so X and the digits are not for the world. */
  update(now: number, visible: boolean, busy: boolean): void {
    this.root.style.display = visible ? 'block' : 'none';
    this.state.dropExpired(now);
    this.subject = visible && !busy ? this.findSubject() : null;
    if (this.menuFor !== this.subject?.key) this.menuFor = null;
    const me = this.session.playerSim;
    this.updateTracker(now, me);
    const invite = this.state.invitations[0];
    const { duel, party, news } = this.state;
    const newsLines = [...news.values()].slice(-3).map((n) => (n.x === undefined || n.z === undefined ? n.text : `${n.text} (${directionText(n.x - me.x, n.z - me.z)})`));
    const countdown = duel ? Math.max(0, Math.ceil(duel.beginsAt - now)) : 0;
    const rivals = duel ? this.rivals(duel.opponents) : [];
    const waiting = this.state.invitations.length - 1;
    if (invite) this.inviteTime.style.transform = `scaleX(${Math.max(0, (invite.expiresAt - now) / invite.seconds).toFixed(3)})`;

    // Rebuild the DOM only when something shown has changed.
    const key = JSON.stringify([this.subject, this.menuFor, invite?.fromId, invite?.text, waiting, newsLines, countdown, rivals, party]);
    if (key === this.shown) return;
    this.shown = key;

    this.newsBox.replaceChildren(...newsLines.map((text) => el('div', '', text)));
    this.duelBox.style.display = duel ? 'flex' : 'none';
    this.duelBox.replaceChildren(
      ...(countdown > 0 ? [el('div', 'duel-count', String(countdown))] : []),
      ...rivals.map((r) => el('div', 'duel-foe', el('b', '', r.name), hpBar(r.hp))),
      ...(countdown > 0 ? [el('div', 'duel-note', 'Hạ gục đối thủ để thắng. Thua không mất đồ.')] : []),
    );
    this.renderParty();
    this.invitationBox.style.display = invite ? 'block' : 'none';
    if (invite) {
      this.invitationBox.replaceChildren(
        el('div', 'window-head', el('b', '', invite.text), button(invite.quest ? 'Nhận việc (Y)' : 'Đồng ý (Y)', () => this.answer(true), 'btn-main'), button(invite.quest ? 'Bỏ qua (N)' : 'Từ chối (N)', () => this.answer(false))),
        ...(invite.quest ? [el('div', 'invite-quest', invite.quest.text, rewardLine(invite.quest.reward))] : []),
        el('div', 'invite-time', this.inviteTime),
        ...(waiting > 0 ? [el('div', 'muted', `Còn ${waiting} lời mời khác`)] : []),
      );
    }
    this.renderPrompt();
  }

  /** Accepted quests under the mini map: how far along, and which way to go next. */
  private updateTracker(now: number, me: { readonly x: number; readonly z: number }): void {
    const lines = this.state.quests.map((q) => {
      const ready = this.state.isReady(q);
      const giver = giverById(q.giverId);
      if (ready && this.seenQuests.get(q.id) === false) this.toast(`Đã xong: ${q.title}. Tới gặp ${giver?.name ?? 'người giao'} để nhận thưởng.`, '#c9f0c0');
      this.seenQuests.set(q.id, ready);
      const to = this.state.placeOf(q);
      const [dx, dz] = [to.x - me.x, to.z - me.z];
      const way = Math.hypot(dx, dz) < 10 ? 'ngay đây' : directionText(dx, dz);
      const left = q.until - now;
      return {
        title: q.title,
        ready,
        text: ready ? `Tới gặp ${giver?.name ?? 'người giao'} (${way})` : `${goalText(q, this.state.doneOf(q))} (${way})`,
        hurry: left < HURRY_SECONDS ? `Còn ${timeText(left)}` : '',
      };
    });
    const key = JSON.stringify(lines);
    if (key === this.shownTracker) return;
    this.shownTracker = key;
    this.tracker.replaceChildren(
      ...lines.map((l) => {
        const e = el('div', '', el('b', '', l.title), el('div', '', l.text), ...(l.hurry ? [el('div', 'warn', l.hurry)] : []));
        e.classList.toggle('ready', l.ready);
        return e;
      }),
    );
  }

  /** The others' frames; one's own HP is already on the bar below. Clicks belong to `PartyPanel`. */
  private renderParty(): void {
    const { party, selfId } = this.state;
    this.partyBox.replaceChildren(
      ...party.members.filter((m) => m.id !== selfId).map((m) => {
        const card = el(
          'div',
          'plate plate-s',
          el('div', 'party-name', ...(m.id === party.leaderId ? [icon('crown')] : []), el('b', '', m.name), el('span', 'muted', !m.online ? 'mất kết nối' : m.hp <= 0 ? 'đã gục' : `cấp ${m.level}`)),
          hpBar(m.hp / Math.max(1, m.maxHp)),
        );
        card.classList.toggle('away', !m.online);
        return card;
      }),
    );
  }

  private rivals(ids: ReadonlySet<string>): Array<{ name: string; hp: number }> {
    return (this.session.latestSnapshot?.players ?? []).filter((p) => ids.has(p.id)).map((p) => ({ name: p.name, hp: Math.round((100 * p.hp) / Math.max(1, p.maxHp)) / 100 }));
  }

  private renderPrompt(): void {
    const s = this.subject;
    this.prompt.style.display = s ? 'block' : 'none';
    if (!s) return;
    if (this.menuFor === s.key) {
      this.prompt.replaceChildren(el('div', 'title', s.title), ...s.choices.map((c, i) => el('div', c.blocked ? 'off' : '', key(String(i + 1)), c.label)));
    } else {
      this.prompt.replaceChildren(key('X'), s.prompt);
    }
  }

  /** The nearest thing X would act on. */
  private findSubject(): Subject | null {
    const snap = this.session.latestSnapshot;
    const me = this.session.playerSim;
    if (!snap || !me.alive || this.session.status !== 'connected') return null;
    if (this.state.duel) return { key: 'duel', title: 'Bỏ cuộc trận này?', prompt: 'Bỏ cuộc', choices: [{ label: 'Bỏ cuộc', action: { kind: 'duelForfeit' } }, { label: 'Đánh tiếp' }] };
    const chestId = this.chestNear(me.x, me.z);
    if (chestId) return { key: chestId, title: 'Rương thưởng', prompt: 'Mở rương thưởng', choices: [{ label: 'Mở rương thưởng', action: { kind: 'openChest', chestId } }] };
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
    const player = nearest(snap.players.filter((p) => FORM_KINDS[p.form] !== 'disguise' || this.state.inParty(p.id)), PLAYER_REACH);
    const away = (e: { readonly x: number; readonly z: number } | null): number => (e ? Math.hypot(e.x - me.x, e.z - me.z) : Infinity);
    // In a crowd, whoever is closest: people gather around the givers.
    const giver = QUEST_GIVERS.find((g) => away(g) < GIVER_REACH);
    if (giver && away(giver) < Math.min(away(npc), away(player))) {
      const label = giver.trades ? `Nói chuyện với ${giver.name}` : `Xem ${giver.name}`;
      const blocked = this.state.persistent ? undefined : 'Khách chơi thử chưa nhận việc hay buôn bán được. Hãy đăng nhập.';
      return { key: giver.id, title: giver.name, prompt: label, choices: [{ label, open: () => this.talkTo(giver), blocked }] };
    }
    if (npc) {
      return {
        key: npc.id,
        title: npc.name,
        prompt: `Nói chuyện với ${npc.name}`,
        choices: [
          { label: 'Hỏi chuyện', action: { kind: 'npcTalk', npcId: npc.id, topic: 'news' } },
          { label: npc.side === 'gang' ? 'Xin nhập bọn' : 'Đề nghị hộ tống', action: { kind: 'npcTalk', npcId: npc.id, topic: 'join' } },
        ],
      };
    }
    if (player) {
      const targetId = player.id;
      const { party } = this.state;
      const allied = this.state.inParty(targetId);
      const peaceful = pvpModeAt(me.x, me.y, me.z) === 'none' || pvpModeAt(player.x, player.y, player.z) === 'none';
      const duel = (label: string, team: boolean): MenuChoice => ({ label, action: { kind: 'duelRequest', targetId, team }, blocked: peaceful ? 'Đang ở vùng cấm PvP. Ra ngoài thành để thách đấu.' : undefined });
      return {
        key: player.id,
        title: player.name,
        prompt: `Gặp ${player.name}`,
        choices: [
          ...(allied ? [] : [{ label: 'Mời vào nhóm', action: { kind: 'partyInvite', targetId } as const, blocked: party.members.length > 0 && party.leaderId !== this.state.selfId ? 'Chỉ trưởng nhóm mời thêm được người' : undefined }]),
          ...(this.state.pvpAllowed ? [duel('Thách đấu giao hữu', false)] : []),
          ...(this.state.pvpAllowed && party.members.length > 1 && !allied ? [duel('Thách đấu cả nhóm', true)] : []),
          ...(this.state.persistent ? [{ label: 'Giao dịch', action: { kind: 'tradeRequest', targetId } as const }] : []),
        ],
      };
    }
    const trip = ferryAt(me.x, me.z);
    if (!trip) {
      const folk = this.folkNear(me.x, me.z, FOLK_REACH);
      return folk && { key: folk.id, title: folk.name, prompt: `Bắt chuyện với ${folk.name}`, choices: [{ label: 'Bắt chuyện', action: { kind: 'folkTalk', npcId: folk.id } }] };
    }
    return { key: 'ferry', title: trip.from.name, prompt: `Lên phà sang ${trip.to.name}`, choices: [{ label: `Lên phà sang ${trip.to.name}`, action: { kind: 'ferry' } }] };
  }
}
