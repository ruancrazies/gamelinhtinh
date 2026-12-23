/** Small DOM helpers shared by the online panels. Text always goes through `textContent`, never HTML. */
export const UI_FONT = "'Segoe UI',system-ui,sans-serif";

export const PANEL_CSS =
  'background:rgba(18,20,28,0.92);border:1px solid rgba(255,255,255,0.16);border-radius:8px;color:#eee;' + `font:13px ${UI_FONT};`;

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, css = '', ...children: Array<Node | string>): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.style.cssText = css;
  e.append(...children);
  return e;
}

export function button(label: string, onClick: () => void, css = ''): HTMLButtonElement {
  const b = el(
    'button',
    `padding:6px 12px;border-radius:6px;border:1px solid rgba(255,255,255,0.28);background:rgba(255,255,255,0.12);color:#fff;cursor:pointer;font:600 13px ${UI_FONT};${css}`,
    label,
  );
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

export function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && target.closest('input,textarea,select,[contenteditable="true"]') !== null;
}
