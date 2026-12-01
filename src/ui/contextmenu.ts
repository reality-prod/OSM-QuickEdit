export interface MenuItem {
  id: string;
  label: string;
  icon?: string;
  /** Keyboard shortcut shown on the right. */
  key?: string;
  disabled?: boolean;
  danger?: boolean;
  /** Draws a divider above the item. */
  separator?: boolean;
  run: () => void;
}

let open: { el: HTMLElement; close: () => void } | undefined;

export function closeContextMenu(): void {
  open?.close();
  open = undefined;
}

/** Right-click menu with keyboard support (arrows, Enter, Escape). */
export function showContextMenu(x: number, y: number, items: MenuItem[]): void {
  closeContextMenu();
  if (items.length === 0) return;
  const el = document.createElement('div');
  el.className = 'qe-menu';
  el.setAttribute('role', 'menu');

  const buttons: HTMLButtonElement[] = [];
  for (const item of items) {
    if (item.separator) {
      const rule = document.createElement('div');
      rule.className = 'qe-menu-sep';
      rule.setAttribute('role', 'separator');
      el.append(rule);
    }
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('role', 'menuitem');
    button.disabled = Boolean(item.disabled);
    if (item.danger) button.classList.add('danger');
    button.innerHTML = `<span class="mi-icon">${item.icon ?? ''}</span><span class="mi-label"></span>${item.key ? `<kbd>${item.key}</kbd>` : ''}`;
    button.querySelector('.mi-label')!.textContent = item.label;
    button.addEventListener('click', () => {
      closeContextMenu();
      item.run();
    });
    buttons.push(button);
    el.append(button);
  }
  document.body.append(el);

  const { width, height } = el.getBoundingClientRect();
  el.style.left = `${Math.max(6, Math.min(x, window.innerWidth - width - 6))}px`;
  el.style.top = `${Math.max(6, Math.min(y, window.innerHeight - height - 6))}px`;

  const enabled = buttons.filter((button) => !button.disabled);
  const focusAt = (index: number): void => enabled[(index + enabled.length) % enabled.length]?.focus();
  const onKey = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      // Closing the menu must not also deselect the feature underneath.
      event.preventDefault();
      event.stopPropagation();
      closeContextMenu();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      focusAt(enabled.indexOf(document.activeElement as HTMLButtonElement) + (event.key === 'ArrowDown' ? 1 : -1));
    }
  };
  const onOutside = (event: Event): void => {
    if (!el.contains(event.target as Node)) closeContextMenu();
  };
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('pointerdown', onOutside, true);
  window.addEventListener('blur', closeContextMenu);
  window.addEventListener('resize', closeContextMenu);
  open = {
    el,
    close: () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onOutside, true);
      window.removeEventListener('blur', closeContextMenu);
      window.removeEventListener('resize', closeContextMenu);
      el.remove();
    },
  };
  focusAt(0);
}
