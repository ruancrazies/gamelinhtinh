/**
 * Sign in, pick or create a character, or play as a guest (`apps/client/src/ui/LoginPanel.ts`).
 * The session token stays in this browser so a reload resumes; the password is never stored.
 */
import { AccountApi, ApiError, type CharacterSummary } from '../net/accountApi';
import { button, el, PANEL_CSS, UI_FONT } from './dom';

export type EntryChoice =
  | { readonly kind: 'guest'; readonly name: string }
  | { readonly kind: 'character'; readonly serverUrl: string; readonly token: string; readonly characterId: string };

const INPUT_CSS = `width:100%;padding:9px 11px;border-radius:6px;border:1px solid rgba(255,255,255,0.25);background:rgba(0,0,0,0.35);color:#fff;font:14px ${UI_FONT};`;
const PRIMARY_CSS = 'background:#c79a3b;border-color:#e6c46f;color:#1b1408;';

export class LoginPanel {
  private readonly api: AccountApi;
  private readonly storageKey: string;
  private readonly root = el('div', 'position:fixed;inset:0;z-index:60;display:flex;align-items:center;justify-content:center;background:rgba(8,11,20,0.55);');
  private readonly box = el('div', `${PANEL_CSS}width:340px;max-width:calc(100vw - 32px);padding:22px;display:flex;flex-direction:column;gap:12px;`);
  private readonly message = el('div', 'min-height:18px;color:#ff9d8f;font-size:13px;');
  private busy = false;

  constructor(
    parent: HTMLElement,
    serverUrl: string,
    private readonly onChoice: (choice: EntryChoice) => void,
  ) {
    this.api = new AccountApi(serverUrl);
    this.storageKey = `hubcity.session.${serverUrl}`;
    this.message.setAttribute('role', 'alert');
    this.root.append(this.box);
    parent.append(this.root);
    const token = localStorage.getItem(this.storageKey);
    if (token) void this.run(async () => this.showCharacters(token, await this.api.characters(token)));
    this.showSignIn();
  }

  private close(choice: EntryChoice): void {
    this.root.remove();
    this.onChoice(choice);
  }

  /** Runs one request at a time and shows its failure. */
  private async run(work: () => Promise<void>): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.message.textContent = '';
    this.box.style.opacity = '0.6';
    try {
      await work();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'auth_required') {
        localStorage.removeItem(this.storageKey);
        this.showSignIn();
      }
      this.message.textContent = err instanceof ApiError ? err.message : 'Có lỗi xảy ra, thử lại sau';
    } finally {
      this.busy = false;
      this.box.style.opacity = '1';
    }
  }

  private field(label: string, type: string, autocomplete: AutoFill): HTMLInputElement {
    const input = el('input', INPUT_CSS);
    input.type = type;
    input.autocomplete = autocomplete;
    input.setAttribute('aria-label', label);
    input.placeholder = label;
    return input;
  }

  private showSignIn(): void {
    const user = this.field('Tên đăng nhập', 'text', 'username');
    const password = this.field('Mật khẩu (từ 8 ký tự)', 'password', 'current-password');
    const submit = (register: boolean) =>
      void this.run(async () => {
        const session = await (register ? this.api.register(user.value.trim(), password.value) : this.api.login(user.value.trim(), password.value));
        localStorage.setItem(this.storageKey, session.token);
        this.showCharacters(session.token, session.characters);
      });
    const login = button('Đăng nhập', () => {}, PRIMARY_CSS);
    login.type = 'submit';
    const form = el('form', 'display:flex;flex-direction:column;gap:10px;', user, password, login);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      submit(false);
    });
    const guestName = this.field('Tên khi chơi thử', 'text', 'off');
    guestName.maxLength = 24;
    const guest = button('Chơi thử', () => this.close({ kind: 'guest', name: guestName.value.trim() || 'Lữ khách' }));
    this.box.replaceChildren(
      el('div', 'font-size:19px;font-weight:700;', 'Hub City'),
      ...(this.api.insecure ? [el('div', 'color:#ffcf7a;font-size:12px;', 'Kết nối này chưa mã hóa. Đừng dùng mật khẩu bạn dùng ở nơi khác.')] : []),
      form,
      button('Tạo tài khoản mới', () => submit(true)),
      this.message,
      el('div', 'border-top:1px solid rgba(255,255,255,0.14);padding-top:12px;display:flex;gap:8px;', guestName, guest),
      el('div', 'opacity:.6;font-size:12px;', 'Chơi thử không lưu cấp độ và vật phẩm.'),
    );
    guest.style.whiteSpace = 'nowrap';
    user.focus();
  }

  private showCharacters(token: string, characters: readonly CharacterSummary[]): void {
    const enter = (id: string) => void this.run(async () => this.close({ kind: 'character', serverUrl: await this.api.enter(token, id), token, characterId: id }));
    const name = this.field('Tên nhân vật mới', 'text', 'off');
    name.maxLength = 24;
    const create = button('Tạo', () => {}, characters.length === 0 ? PRIMARY_CSS : '');
    create.type = 'submit';
    const form = el('form', 'display:flex;gap:8px;', name, create);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      void this.run(async () => {
        await this.api.createCharacter(token, name.value.trim());
        this.showCharacters(token, await this.api.characters(token));
      });
    });
    this.box.replaceChildren(
      el('div', 'font-size:17px;font-weight:700;', characters.length ? 'Chọn nhân vật' : 'Đặt tên cho nhân vật đầu tiên'),
      ...characters.map((c) => button(`${c.name} · Cấp ${c.level}`, () => enter(c.id), `text-align:left;padding:10px 12px;`)),
      form,
      this.message,
      button('Đăng xuất', () => {
        localStorage.removeItem(this.storageKey);
        void this.api.logout(token).catch(() => {});
        this.showSignIn();
      }),
    );
  }
}
