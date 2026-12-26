/** One quest as a card, shared by the giver's window and the journal, and small texts about quests and gold. */
import { ITEMS } from '@shared/gameData';
import type { QuestView } from '@shared/protocol';
import type { QuestReward } from '@shared/quests/questRules';
import { el } from './dom';
import { icon, itemIcon } from './icons';
import { toneOf } from './itemGrid';

export const whole = (n: number): string => Math.round(n).toLocaleString('vi-VN');

/** "24 giờ", "12 phút". */
export function timeText(seconds: number): string {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  return minutes >= 90 ? `${Math.round(minutes / 60)} giờ` : `${minutes} phút`;
}

/** The coin and the amount. */
export const purse = (gold: number): HTMLElement => {
  const e = el('span', 'purse', icon('coin'), whole(gold));
  e.setAttribute('aria-label', `${whole(gold)} vàng`);
  return e;
};

/** How far along, for work not finished yet. */
export const progressText = (q: QuestView, done: number): string => (q.objective.kind === 'visit' ? 'Chưa tới nơi' : `Đã xong ${done}/${q.objective.count}`);

export function rewardLine(r: QuestReward): HTMLElement {
  return el(
    'div',
    'quest-reward',
    el('span', 'muted', 'Thưởng'),
    el('span', '', `${whole(r.exp)} EXP`),
    ...(r.gold > 0 ? [purse(r.gold)] : []),
    ...r.items.map((i) => {
      const e = el('span', 'quest-item', itemIcon(i.item), `${i.count} ${ITEMS.get(i.item)?.name ?? i.item}`);
      e.style.setProperty('--tone', toneOf(i.item));
      return e;
    }),
    ...(r.reputation > 0 ? [el('span', '', `${r.reputation} uy tín`)] : []),
  );
}

/** `status` is the line beside the buttons. */
export function questCard(q: QuestView, status: string, ready: boolean, ...buttons: HTMLElement[]): HTMLElement {
  const card = el('div', 'quest', el('b', '', q.title), el('div', '', ready && q.objective.kind === 'visit' ? q.objective.found : q.text), rewardLine(q.reward), el('div', 'quest-foot', el('span', ready ? 'good' : 'muted', status), ...buttons));
  card.classList.toggle('ready', ready);
  return card;
}
