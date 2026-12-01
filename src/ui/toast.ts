import { icons } from './icons';

export interface ToastOptions {
  /** Button shown inside the toast, e.g. Undo. */
  action?: { label: string; run: () => void };
  kind?: 'info' | 'success' | 'error';
  /** Milliseconds before auto-dismiss. */
  duration?: number;
}

let host: HTMLElement | undefined;
let current: { el: HTMLElement; timer: number } | undefined;

function ensureHost(): HTMLElement {
  if (host?.isConnected) return host;
  host = document.getElementById('toasts') ?? document.body.appendChild(Object.assign(document.createElement('div'), { id: 'toasts' }));
  host.setAttribute('role', 'status');
  host.setAttribute('aria-live', 'polite');
  return host;
}

export function dismissToast(): void {
  if (!current) return;
  window.clearTimeout(current.timer);
  const { el } = current;
  current = undefined;
  el.classList.add('leaving');
  window.setTimeout(() => el.remove(), 160);
}

/** One toast at a time, so rapid feedback replaces itself instead of stacking. */
export function toast(text: string, options: ToastOptions = {}): void {
  dismissToast();
  const el = document.createElement('div');
  el.className = `qe-toast ${options.kind ?? 'info'}`;
  const label = document.createElement('span');
  label.textContent = text;
  el.append(label);
  if (options.action) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = options.action.label;
    button.addEventListener('click', () => {
      options.action?.run();
      dismissToast();
    });
    el.append(button);
  }
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'close';
  close.setAttribute('aria-label', 'Dismiss');
  close.innerHTML = icons.close;
  close.addEventListener('click', dismissToast);
  el.append(close);
  ensureHost().append(el);
  const duration = options.duration ?? (options.action ? 7000 : options.kind === 'error' ? 9000 : 3800);
  current = { el, timer: window.setTimeout(dismissToast, duration) };
}
