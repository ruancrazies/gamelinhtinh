/** The loading screen written in `index.html`. */
const root = document.getElementById('boot');
let failed = false;

function onFail(): void {
  if (!root || failed) return;
  failed = true;
  const step = root.querySelector('.boot-step')!;
  step.textContent = 'Không tải được trò chơi. Kiểm tra mạng và trình duyệt có bật WebGL, rồi thử lại.';
  const again = document.createElement('button');
  again.className = 'btn btn-main';
  again.textContent = 'Tải lại';
  again.addEventListener('click', () => window.location.reload());
  step.after(again);
}
// Only while loading: afterwards an error in one frame must not cover the game.
window.addEventListener('error', onFail);
window.addEventListener('unhandledrejection', onFail);

/** Shows how far loading is and lets the browser draw it before the next heavy step. */
export async function bootStep(text: string, share: number): Promise<void> {
  if (!root) return;
  root.querySelector('.boot-step')!.textContent = text;
  root.querySelector<HTMLElement>('.boot-fill')!.style.transform = `scaleX(${share})`;
  // rAF stops in a hidden tab
  if (document.visibilityState === 'visible') await new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r)));
}

export function bootDone(atOnce: boolean): void {
  window.removeEventListener('error', onFail);
  window.removeEventListener('unhandledrejection', onFail);
  if (!root) return;
  if (atOnce) return root.remove();
  root.classList.add('done');
  setTimeout(() => root.remove(), 600);
}
