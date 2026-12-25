/** Small DOM helpers shared by every screen. Text always goes through `textContent`, never HTML. Looks live in `ui.css`. */

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', ...children: Array<Node | string>): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (className) e.className = className;
  e.append(...children);
  return e;
}

export function button(label: string, onClick: () => void, className = ''): HTMLButtonElement {
  const b = el('button', `btn ${className}`, label);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

/** A key cap. */
export const key = (label: string): HTMLElement => el('span', 'key', label);

/** "[M] Bản đồ" fragments: strings are text, one-element arrays are key caps. */
export function keyed(...parts: Array<string | readonly [string]>): Array<Node | string> {
  return parts.map((p) => (typeof p === 'string' ? p : key(p[0])));
}

/** Keeps clicks and wheel turns on a panel away from the game (attack, camera). */
export function shieldMouse(e: HTMLElement): void {
  for (const type of ['mousedown', 'mouseup', 'click', 'wheel', 'contextmenu']) {
    e.addEventListener(type, (ev) => {
      ev.stopPropagation();
      if (type === 'contextmenu') ev.preventDefault();
    });
  }
}

export function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && target.closest('input:not([type=range]),textarea,select,[contenteditable="true"]') !== null;
}
