/**
 * Title screen, pause menu, settings and the list of keys (`apps/client/src/ui/GameMenu.ts`).
 * One overlay with pages; `onOpen`/`onClose` tell the game to stop and start listening to the player.
 */
import type { QualityTier } from '../core/QualityManager';
import { button, el, keyed, shieldMouse } from './dom';
import { saveSettings, settings, type Settings } from './settings';

export interface GameMenuActions {
  /** Enter, or go back into, the world. */
  play(): void;
  /** Look around without a character. Absent online. */
  tour?(): void;
  /** From the pause menu to the title (offline) or the sign-in screen (online). */
  leave(): void;
  /** A setting changed; apply it now. */
  apply(change: Partial<Settings>): void;
  currentQuality(): QualityTier;
  characterLevel(): number;
  readonly slotKeys: readonly string[];
}

type Home = 'title' | 'pause';
type Page = 'home' | 'settings' | 'keys';

const QUALITY: ReadonlyArray<readonly [QualityTier, string]> = [['low', 'Thấp'], ['medium', 'Vừa'], ['high', 'Cao']];
const SCALES: ReadonlyArray<readonly [number, string]> = [[0.85, 'Nhỏ'], [1, 'Vừa'], [1.15, 'Lớn'], [1.3, 'Rất lớn']];

export class GameMenu {
  private readonly body = el('div', 'menu-body scroll');
  private readonly root = el('div', 'menu', this.body);
  private home: Home | null = null;
  private page: Page = 'home';

  constructor(parent: HTMLElement, private readonly actions: GameMenuActions, private readonly online: boolean) {
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-label', 'Menu');
    shieldMouse(this.root);
    parent.append(this.root);
  }

  get isOpen(): boolean {
    return this.home !== null;
  }

  get atTitle(): boolean {
    return this.home === 'title';
  }

  open(home: Home): void {
    this.home = home;
    this.go('home');
  }

  close(): void {
    this.home = null;
    this.root.className = 'menu';
    this.body.replaceChildren();
  }

  /** The menu owns the keyboard while it is open. */
  handleKey(e: KeyboardEvent): void {
    if (e.code === 'Escape') {
      e.preventDefault();
      if (this.page !== 'home') this.go('home');
      else if (this.home === 'pause') this.actions.play();
      return;
    }
    const step = e.code === 'ArrowDown' ? 1 : e.code === 'ArrowUp' ? -1 : 0;
    if (step === 0 || (e.target as HTMLElement).tagName === 'INPUT') return;
    e.preventDefault();
    const all = [...this.body.querySelectorAll<HTMLElement>('button:not(:disabled),input')];
    const at = all.indexOf(document.activeElement as HTMLElement);
    all[(at + step + all.length) % all.length]?.focus();
  }

  private go(page: Page): void {
    this.page = page;
    this.root.className = `menu open menu-${this.home}${page === 'home' ? '' : ' wide'}`;
    this.body.replaceChildren(...(page === 'home' ? this.homePage() : page === 'settings' ? this.settingsPage() : this.keysPage()));
    this.body.scrollTop = 0;
    this.body.querySelector('button')?.focus({ preventScroll: true });
  }

  private item(label: string, onClick: () => void, note = ''): HTMLButtonElement {
    const b = el('button', 'menu-item', el('span', '', label), ...(note ? [el('small', '', note)] : []));
    b.type = 'button';
    b.addEventListener('click', onClick);
    // mouse and arrow keys share one highlight
    b.addEventListener('mouseenter', () => b.focus({ preventScroll: true }));
    return b;
  }

  private homePage(): HTMLElement[] {
    const a = this.actions;
    const shared = [this.item('Cài đặt', () => this.go('settings')), this.item('Phím điều khiển', () => this.go('keys'))];
    if (this.home === 'title') {
      const level = a.characterLevel();
      return [
        el('div', 'brand', 'Hub City'),
        el('div', 'brand-sub', 'Lục địa Aurelia'),
        this.item(level > 1 ? 'Tiếp tục hành trình' : 'Bắt đầu hành trình', () => a.play(), level > 1 ? `Cấp ${level}` : ''),
        ...(a.tour ? [this.item('Ngắm cảnh', () => a.tour!())] : []),
        ...shared,
        el('div', 'menu-note', 'Tiến trình được lưu trong trình duyệt này.'),
      ];
    }
    return [
      el('div', 'title', 'Tạm dừng'),
      el('div', 'muted', this.online ? 'Thế giới vẫn tiếp diễn khi bạn mở menu.' : 'Thế giới đang đứng yên.'),
      this.item('Chơi tiếp', () => a.play()),
      ...shared,
      this.item(this.online ? 'Rời máy chủ' : 'Về màn hình chính', () => a.leave()),
    ];
  }

  private change(c: Partial<Settings>): void {
    saveSettings(c);
    this.actions.apply(c);
  }

  private choice<T>(options: ReadonlyArray<readonly [T, string]>, now: () => T, pick: (v: T) => void): HTMLElement {
    const row = el('div', 'seg');
    row.setAttribute('role', 'group');
    const mark = (): void => options.forEach(([v], i) => row.children[i].setAttribute('aria-pressed', String(v === now())));
    row.append(...options.map(([v, label]) => button(label, () => {
      pick(v);
      mark();
    })));
    mark();
    return row;
  }

  private toggle(now: () => boolean, pick: (v: boolean) => void): HTMLElement {
    return this.choice<boolean>([[true, 'Bật'], [false, 'Tắt']], now, pick);
  }

  private slider(label: string, min: number, max: number, step: number, value: number, pick: (v: number) => void): HTMLElement {
    const input = el('input');
    Object.assign(input, { type: 'range', min: String(min), max: String(max), step: String(step), value: String(value) });
    input.setAttribute('aria-label', label);
    const out = el('output', '', `${value}%`);
    input.addEventListener('input', () => {
      out.textContent = `${input.value}%`;
      pick(Number(input.value) / 100);
    });
    return el('div', 'slide', input, out);
  }

  private row(label: string, note: string, control: HTMLElement): HTMLElement {
    return el('div', 'set-row', el('div', '', label, ...(note ? [el('small', '', note)] : [])), control);
  }

  private settingsPage(): HTMLElement[] {
    const pct = (v: number): number => Math.round(v * 100);
    return [
      el('div', 'title', 'Cài đặt'),
      el(
        'div',
        'set-list',
        this.row('Chất lượng hình ảnh', 'Chọn Thấp nếu game giật', this.choice(QUALITY, () => this.actions.currentQuality(), (quality) => this.change({ quality }))),
        this.row('Cỡ giao diện', '', this.choice(SCALES, () => settings.uiScale, (uiScale) => this.change({ uiScale }))),
        this.row('Tốc độ chuột', '', this.slider('Tốc độ chuột', 20, 300, 10, pct(settings.look), (look) => this.change({ look }))),
        this.row('Đảo chiều dọc của chuột', '', this.toggle(() => settings.invertY, (invertY) => this.change({ invertY }))),
        this.row('Hiệu ứng trúng đòn', 'Khựng, chớp và rung khi đánh trúng', this.toggle(() => settings.feel, (feel) => this.change({ feel }))),
        this.row('Độ rung màn hình', '', this.slider('Độ rung màn hình', 0, 100, 5, pct(settings.shake), (shake) => this.change({ shake }))),
        this.row('Âm thanh dưới nước', '', this.toggle(() => settings.sound, (sound) => this.change({ sound }))),
        this.row('Hiện số khung hình', '', this.toggle(() => settings.fps, (fps) => this.change({ fps }))),
      ),
      button('Quay lại', () => this.go('home'), 'btn-main'),
    ];
  }

  private keysPage(): HTMLElement[] {
    const row = (what: string, ...keys: string[]): HTMLElement => {
      const parts = keys.flatMap((k, i) => (i ? [' ', [k] as const] : [[k] as const]));
      return el('div', '', el('span', '', what), el('span', '', ...keyed(...parts)));
    };
    return [
      el('div', 'title', 'Phím điều khiển'),
      el(
        'div',
        'keys-grid',
        row('Di chuyển', 'W', 'A', 'S', 'D'),
        row('Chạy, bơi nhanh', 'Shift'),
        row('Nhảy, bơi lên', 'Space'),
        row('Lặn xuống', 'C'),
        row('Đánh', 'Chuột trái', 'J'),
        row('Né', 'Chuột phải', 'K'),
        row('Phép', ...this.actions.slotKeys.map((k) => k.replace('Key', ''))),
        row('Xa, gần', 'Lăn chuột'),
        row('Sách phép', 'B'),
        row('Túi đồ', 'I'),
        row('Bản đồ', 'M'),
        row('Thu, phóng bản đồ nhỏ', '−', '+'),
        row('Mở rương, tương tác', 'X'),
        row('Trò chuyện, nhóm khi chơi mạng', 'Enter', 'G'),
        row('Nhật ký việc khi chơi mạng', 'L'),
        row('Nhả chuột, mở menu', 'Esc'),
        row('Chụp ảnh', 'F4'),
      ),
      button('Quay lại', () => this.go('home'), 'btn-main'),
    ];
  }
}
