/** Spell book: choose which spells sit in the slots. Only a view; `equip` decides (locally or by asking the server). */
import type { PlayerSim } from '@shared/playerSim';
import { DEFAULT_LOADOUT, parseLoadout, spellCastTimeAtTier, spellManaCostAtTier, SPELL_PRESENTATION, SPELL_RULES, type SpellRule } from '@shared/spells';
import { button, el, key, shieldMouse } from './dom';
import { spellIcon } from './icons';

const STORAGE_KEY = 'hub-city:spell-loadout';

const TABS: readonly { readonly label: string; readonly has: (s: SpellRule) => boolean }[] = [
  { label: 'Hỏa', has: (s) => s.element === 'Hoa' },
  { label: 'Thủy', has: (s) => s.element === 'Thuy' },
  { label: 'Lôi', has: (s) => s.element === 'Loi' },
  { label: 'Phong', has: (s) => s.element === 'Phong' },
  { label: 'Thổ', has: (s) => s.element === 'Tho' },
  { label: 'Dị nguyên', has: (s) => !['Hoa', 'Thuy', 'Loi', 'Phong', 'Tho'].includes(s.element) },
];

const HOW: Readonly<Record<SpellRule['activation'], string>> = {
  instant: 'Bấm là ra',
  hold: 'Giữ phím',
  cast: 'Giữ niệm, thả để phóng',
  reactive: 'Tự kích hoạt',
};

/** The bar chosen last time on this device, or null. */
export function loadSavedLoadout(): (string | null)[] | null {
  try {
    return parseLoadout(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null'));
  } catch {
    return null;
  }
}

const seconds = (s: number): string => (s >= 3600 ? `${Math.round(s / 3600)} giờ` : s >= 90 ? `${Math.round(s / 60)} phút` : `${Number(s.toFixed(1))}s`);

export class SpellBookPanel {
  private readonly root: HTMLDivElement;
  private open = false;
  private tab = 0;
  private slot = 0;
  private shown = '';

  constructor(
    parent: HTMLElement,
    private readonly player: PlayerSim,
    private readonly keys: readonly string[],
    private readonly equip: (spells: readonly (string | null)[]) => void,
    private readonly onClose: () => void,
  ) {
    this.root = el('div', 'window plate book');
    shieldMouse(this.root);
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-label', 'Sách phép');
    parent.append(this.root);
  }

  get isOpen(): boolean {
    return this.open;
  }

  toggle(open = !this.open): void {
    if (open === this.open) return;
    this.open = open;
    this.root.style.display = open ? 'flex' : 'none';
    if (!open) this.onClose();
    this.shown = '';
    this.refresh();
  }

  /** Cheap to call every frame: redraws only when something it shows changed. */
  refresh(): void {
    if (!this.open) return;
    const { caster } = this.player;
    const key = [...caster.slots.map((s) => s?.id), this.tab, this.slot, this.player.canChangeLoadout, caster.maxMana].join();
    if (key === this.shown) return;
    this.shown = key;
    const scroll = this.root.querySelector('[data-list]')?.scrollTop ?? 0;
    this.render();
    const list = this.root.querySelector('[data-list]');
    if (list) list.scrollTop = scroll;
  }

  private put(id: string | null): void {
    const next = this.player.caster.slots.map((s) => s?.id ?? null);
    const old = id ? next.indexOf(id) : -1;
    // A spell already on the bar trades places
    if (old >= 0) next[old] = next[this.slot];
    next[this.slot] = id;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      /* private browsing: the choice lasts until the page closes */
    }
    this.equip(next);
    this.refresh();
  }

  private render(): void {
    const { caster } = this.player;
    const can = this.player.canChangeLoadout;
    const slots = this.keys.map((code, i) => {
      const s = caster.slots[i];
      const b = el(
        'button',
        'slot-pick',
        el('div', 'pic', ...(s ? [spellIcon(s.id)] : [])),
        el('div', '', key(code.replace('Key', '')), el('div', '', s ? (SPELL_PRESENTATION[s.id]?.name ?? s.id) : 'Trống')),
      );
      b.type = 'button';
      b.setAttribute('aria-pressed', String(i === this.slot));
      b.addEventListener('click', () => {
        this.slot = i;
        this.refresh();
      });
      return b;
    });
    const tabs = TABS.map((t, i) => {
      const b = button(t.label, () => {
        this.tab = i;
        this.refresh();
      }, 'btn-s');
      b.setAttribute('aria-pressed', String(i === this.tab));
      return b;
    });
    const list = Object.values(SPELL_RULES).filter(TABS[this.tab].has).sort((a, b) => a.tierMin - b.tierMin || a.manaCost - b.manaCost);
    const listEl = el('div', 'book-list scroll', ...list.map((s) => this.row(s, can)));
    listEl.dataset.list = '';
    this.root.replaceChildren(
      el('div', 'window-head', el('div', 'title', 'Sách phép'), button('Đóng (B)', () => this.toggle(false), 'btn-s')),
      el('div', 'book-slots', ...slots),
      el('div', can ? 'muted' : 'warn', can ? 'Chọn một ô ở trên, rồi bấm phép bên dưới để đặt vào ô đó.' : 'Đang giao tranh: chỉ đổi được sau 8 giây không bị đánh.'),
      el('div', 'book-tabs', ...tabs, el('span', 'spacer'), button('Bỏ trống ô', () => this.put(null), 'btn-s'), button('Về mặc định', () => this.reset(), 'btn-s')),
      listEl,
    );
  }

  private reset(): void {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* nothing was saved */
    }
    this.equip(DEFAULT_LOADOUT);
    this.refresh();
  }

  private row(s: SpellRule, can: boolean): HTMLElement {
    const p = SPELL_PRESENTATION[s.id];
    const { maxMana, slots } = this.player.caster;
    const cost = spellManaCostAtTier(s);
    const at = slots.findIndex((x) => x?.id === s.id);
    const facts = [
      s.tierMin === s.tierMax ? `Bậc ${s.tierMin}` : `Bậc ${s.tierMin} đến ${s.tierMax}`,
      s.manaPerSecond > 0 ? `${s.manaPerSecond} ma năng mỗi giây` : `${Math.round(cost)} ma năng`,
      ...(s.cooldown > 0 ? [`hồi ${seconds(s.cooldown)}`] : []),
      s.activation === 'cast' ? `niệm ${seconds(spellCastTimeAtTier(s, s.tierMin))}` : HOW[s.activation].toLowerCase(),
    ];
    const row = el(
      'button',
      `spell-row${at >= 0 ? ' used' : ''}`,
      el('div', 'pic', spellIcon(s.id)),
      el(
        'div',
        '',
        el('b', '', p?.name ?? s.id),
        ...(at >= 0 ? [' ', key(this.keys[at]?.replace('Key', '') ?? '')] : []),
        el('div', 'facts', facts.join(', ')),
        el('div', '', p?.description ?? ''),
        ...(cost > maxMana ? [el('div', 'warn', `Cần ${Math.round(cost)} ma năng, bạn có tối đa ${Math.round(maxMana)}.`)] : []),
      ),
    );
    row.type = 'button';
    row.disabled = !can;
    row.addEventListener('click', () => this.put(s.id));
    return row;
  }
}
