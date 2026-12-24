/** Spell book: choose which spells sit in the slots. Only a view; `equip` decides (locally or by asking the server). */
import type { PlayerSim } from '@shared/playerSim';
import { DEFAULT_LOADOUT, parseLoadout, spellCastTimeAtTier, spellManaCostAtTier, SPELL_PRESENTATION, SPELL_RULES, type SpellRule } from '@shared/spells';
import { button, el, PANEL_CSS } from './dom';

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
  ) {
    this.root = el('div', `${PANEL_CSS}position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);width:min(660px,94vw);max-height:82vh;z-index:35;padding:14px;display:none;flex-direction:column;gap:10px;`);
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-label', 'Sách phép');
    parent.append(this.root);
  }

  get isOpen(): boolean {
    return this.open;
  }

  toggle(open = !this.open): void {
    this.open = open;
    this.root.style.display = open ? 'flex' : 'none';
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
      const b = button('', () => {
        this.slot = i;
        this.refresh();
      }, `flex:1;min-width:0;height:54px;padding:4px;${i === this.slot ? 'border-color:#ffd36b;background:rgba(255,211,107,0.18);' : ''}`);
      b.setAttribute('aria-pressed', String(i === this.slot));
      b.replaceChildren(el('div', 'font-weight:800;opacity:.7;font-size:11px;', code.replace('Key', '')), el('div', 'font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;', s ? (SPELL_PRESENTATION[s.id]?.name ?? s.id) : 'Trống'));
      return b;
    });
    const tabs = TABS.map((t, i) => {
      const b = button(t.label, () => {
        this.tab = i;
        this.refresh();
      }, `padding:4px 10px;${i === this.tab ? 'background:rgba(255,255,255,0.32);' : ''}`);
      b.setAttribute('aria-pressed', String(i === this.tab));
      return b;
    });
    const list = Object.values(SPELL_RULES).filter(TABS[this.tab].has).sort((a, b) => a.tierMin - b.tierMin || a.manaCost - b.manaCost);
    const listEl = el('div', 'display:flex;flex-direction:column;gap:4px;overflow:auto;min-height:120px;', ...list.map((s) => this.row(s, can)));
    listEl.dataset.list = '';
    this.root.replaceChildren(
      el('div', 'display:flex;justify-content:space-between;align-items:center;', el('b', 'font-size:15px;', 'Sách phép'), button('Đóng (B)', () => this.toggle(false))),
      el('div', 'display:flex;gap:6px;', ...slots),
      el('div', 'display:flex;gap:6px;flex-wrap:wrap;align-items:center;', ...tabs, el('span', 'flex:1;', ''), button('Bỏ trống ô', () => this.put(null), 'padding:4px 10px;'), button('Về mặc định', () => this.reset(), 'padding:4px 10px;')),
      el('div', can ? 'opacity:.7;' : 'color:#ffb39a;', can ? 'Chọn ô ở trên, rồi bấm một phép để đặt vào.' : 'Đang giao tranh: chỉ đổi được sau 8 giây không bị đánh.'),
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
    const tooDear = cost > maxMana;
    const cast = s.activation === 'cast' ? `niệm ${seconds(spellCastTimeAtTier(s, s.tierMin))}` : HOW[s.activation];
    const facts = [
      s.tierMin === s.tierMax ? `Bậc ${s.tierMin}` : `Bậc ${s.tierMin}–${s.tierMax}`,
      s.manaPerSecond > 0 ? `${s.manaPerSecond} MP/giây` : `${Math.round(cost)} MP`,
      ...(s.cooldown > 0 ? [`hồi ${seconds(s.cooldown)}`] : []),
      cast,
    ];
    const at = slots.findIndex((x) => x?.id === s.id);
    const row = el(
      'button',
      `display:block;width:100%;text-align:left;padding:8px 10px;border-radius:6px;border:1px solid ${at >= 0 ? '#ffd36b' : 'transparent'};background:rgba(255,255,255,0.06);color:inherit;font:inherit;cursor:${can ? 'pointer' : 'default'};opacity:${can ? 1 : 0.6};`,
      el('div', 'display:flex;justify-content:space-between;gap:10px;',
        el('b', `color:#${(p?.color ?? 0xffffff).toString(16).padStart(6, '0')};`, `${p?.name ?? s.id}${at >= 0 ? `  [${this.keys[at]?.replace('Key', '')}]` : ''}`),
        el('span', 'opacity:.75;font-size:12px;text-align:right;', facts.join(' · '))),
      el('div', 'opacity:.8;font-size:12px;margin-top:3px;', p?.description ?? ''),
      ...(tooDear ? [el('div', 'color:#ffb39a;font-size:12px;margin-top:3px;', `Cần ${Math.round(cost)} ma năng, bạn có tối đa ${Math.round(maxMana)}.`)] : []),
    );
    row.type = 'button';
    row.disabled = !can;
    row.addEventListener('click', () => this.put(s.id));
    return row;
  }
}
