/** Developer panel (F3, then H): set level, add experience, reset. The player's own level display is in `PlayHud`. */
import { MAX_LEVEL, type PlayerProgress } from '@shared/leveling';

const PANEL_STYLE = 'background:rgba(14,24,25,0.94);border:1px solid #a9854a;color:#fff;font:500 13px var(--ui-font);';

export interface ProgressDebugActions {
  getProgress(): PlayerProgress;
  getLifetimeExp(): number;
  setLevel(level: number): void;
  addExp(amount: number): void;
  reset(): void;
  getFeelEnabled?(): boolean;
  setFeelEnabled?(v: boolean): void;
  getShakeScale?(): number;
  setShakeScale?(v: number): void;
}

export class ProgressDebugPanel {
  private readonly root: HTMLDivElement;
  private readonly levelInput: HTMLInputElement;
  private readonly expInput: HTMLInputElement;
  private readonly feelCheck: HTMLInputElement | null = null;
  private readonly shakeSlider: HTMLInputElement | null = null;
  private readonly shakeLabel: HTMLSpanElement | null = null;
  private readonly status: HTMLDivElement;
  private open = false;

  constructor(parent: HTMLElement, private readonly actions: ProgressDebugActions) {
    this.root = document.createElement('div');
    this.root.style.cssText = `position:fixed;top:110px;left:10px;width:270px;padding:10px;z-index:50;display:none;${PANEL_STYLE}`;
    const title = document.createElement('div');
    title.textContent = 'Debug tiến trình (H)';
    title.style.cssText = 'font-weight:800;font-size:13px;margin-bottom:9px;';
    this.levelInput = this.makeInput('1');
    this.levelInput.min = '1';
    this.levelInput.max = String(MAX_LEVEL);
    this.expInput = this.makeInput('100');
    this.expInput.min = '1';
    this.status = document.createElement('div');
    this.status.style.cssText = 'opacity:.7;font-size:10px;margin-top:8px;';

    const levelRow = this.makeRow('Set Level', this.levelInput, this.makeButton('Áp dụng', () => {
      const parsed = Number(this.levelInput.value);
      this.actions.setLevel(Number.isFinite(parsed) ? Math.floor(parsed) : 1);
      this.sync();
    }));
    const expRow = this.makeRow('+EXP', this.expInput, this.makeButton('Cộng', () => {
      const parsed = Math.floor(Number(this.expInput.value));
      if (Number.isFinite(parsed) && parsed > 0) this.actions.addExp(parsed);
      this.sync();
    }));
    const reset = this.makeButton('Reset tiến trình', () => {
      this.actions.reset();
      this.sync();
    });
    reset.style.cssText += 'width:100%;margin-top:8px;background:rgba(180,65,65,.75);';
    this.root.append(title, levelRow, expRow, reset);

    if (this.actions.getFeelEnabled && this.actions.setFeelEnabled && this.actions.getShakeScale && this.actions.setShakeScale) {
      const divider = document.createElement('div');
      divider.style.cssText = 'border-top:1px solid rgba(255,255,255,.14);margin:10px 0 8px;';
      const feelTitle = document.createElement('div');
      feelTitle.textContent = 'Cảm giác trúng đòn (Combat Feel)';
      feelTitle.style.cssText = 'font-weight:700;font-size:12px;margin-bottom:6px;';

      const feelRow = document.createElement('label');
      feelRow.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;margin:5px 0;cursor:pointer;';
      const feelCaption = document.createElement('span');
      feelCaption.textContent = 'Bật hit-stop / rung / chớp';
      const feelCheck = document.createElement('input');
      feelCheck.type = 'checkbox';
      feelCheck.checked = this.actions.getFeelEnabled();
      feelCheck.onchange = () => {
        this.actions.setFeelEnabled?.(feelCheck.checked);
        this.sync();
      };
      feelRow.append(feelCaption, feelCheck);
      this.feelCheck = feelCheck;

      const shakeRow = document.createElement('div');
      shakeRow.style.cssText = 'display:flex;align-items:center;gap:6px;margin:6px 0;';
      const shakeCaption = document.createElement('span');
      shakeCaption.textContent = 'Rung camera';
      shakeCaption.style.cssText = 'flex:1;';
      const shakeSlider = document.createElement('input');
      shakeSlider.type = 'range';
      shakeSlider.min = '0';
      shakeSlider.max = '100';
      shakeSlider.step = '5';
      shakeSlider.value = String(Math.round(this.actions.getShakeScale() * 100));
      shakeSlider.style.cssText = 'width:86px;cursor:pointer;';
      const shakeLabel = document.createElement('span');
      shakeLabel.style.cssText = 'width:34px;text-align:right;font-variant-numeric:tabular-nums;';
      shakeSlider.oninput = () => {
        this.actions.setShakeScale?.(Number(shakeSlider.value) / 100);
        this.sync();
      };
      shakeRow.append(shakeCaption, shakeSlider, shakeLabel);
      this.shakeSlider = shakeSlider;
      this.shakeLabel = shakeLabel;

      this.root.append(divider, feelTitle, feelRow, shakeRow);
    }

    this.root.append(this.status);
    parent.appendChild(this.root);
    this.sync();
  }

  toggle(): void {
    this.open = !this.open;
    this.root.style.display = this.open ? 'block' : 'none';
    this.sync();
  }

  get isOpen(): boolean {
    return this.open;
  }

  refresh(): void {
    this.sync();
  }

  private makeInput(value: string): HTMLInputElement {
    const input = document.createElement('input');
    input.type = 'number';
    input.value = value;
    input.style.cssText = 'box-sizing:border-box;width:82px;padding:4px 5px;border:1px solid #667;border-radius:4px;background:#161a2a;color:#fff;';
    return input;
  }

  private makeButton(label: string, action: () => void): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.style.cssText = 'padding:4px 7px;border:1px solid rgba(255,255,255,.25);border-radius:4px;background:rgba(255,255,255,.12);color:#fff;cursor:pointer;';
    button.onclick = () => { action(); button.blur(); };
    return button;
  }

  private makeRow(label: string, input: HTMLInputElement, button: HTMLButtonElement): HTMLDivElement {
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;align-items:center;gap:6px;margin:6px 0;';
    const caption = document.createElement('span');
    caption.textContent = label;
    caption.style.cssText = 'flex:1;';
    row.append(caption, input, button);
    return row;
  }

  private sync(): void {
    const progress = this.actions.getProgress();
    this.levelInput.value = String(progress.level);
    this.status.textContent = `Level ${progress.level} · EXP ${progress.exp} · Tổng EXP ${this.actions.getLifetimeExp().toLocaleString('vi-VN')}`;
    if (this.feelCheck && this.actions.getFeelEnabled) {
      this.feelCheck.checked = this.actions.getFeelEnabled();
    }
    if (this.shakeSlider && this.shakeLabel && this.actions.getShakeScale) {
      const pct = Math.round(this.actions.getShakeScale() * 100);
      this.shakeSlider.value = String(pct);
      this.shakeLabel.textContent = `${pct}%`;
    }
  }
}
