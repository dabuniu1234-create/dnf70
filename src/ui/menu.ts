/**
 * 主菜单面板（DOM 覆盖层）。
 *
 * Enter / Space / 点击按钮开始；返回 dispose()，场景切换时必须调用以免残留监听。
 */

import { el } from './dom';

export interface MenuOptions {
  kicker?: string;
  title: string;
  subtitle: string;
  startLabel: string;
  controls?: readonly { keys: readonly string[]; label: string }[];
  onStart: () => void;
}

export function showMenu(root: HTMLElement, options: MenuOptions): () => void {
  const wrap = el('div', 'menu');
  const panel = el('div', 'plate menu-panel');
  if (options.kicker) panel.appendChild(el('p', 'menu-kicker', options.kicker));
  panel.appendChild(el('h1', 'menu-title', options.title));
  panel.appendChild(el('p', 'menu-subtitle', options.subtitle));

  const button = el('button', 'btn-primary', options.startLabel);
  button.type = 'button';
  panel.appendChild(button);

  if (options.controls && options.controls.length > 0) {
    const list = el('div', 'controls');
    for (const item of options.controls) {
      const keys = el('div');
      item.keys.forEach((key, index) => {
        if (index > 0) keys.appendChild(document.createTextNode(' / '));
        keys.appendChild(el('kbd', '', key));
      });
      list.appendChild(keys);
      list.appendChild(el('div', '', item.label));
    }
    panel.appendChild(list);
  }
  wrap.appendChild(panel);
  root.appendChild(wrap);

  let disposed = false;
  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    window.removeEventListener('keydown', onKey, true);
    wrap.remove();
  };
  const start = (): void => {
    if (disposed) return;
    dispose();
    options.onStart();
  };
  const onKey = (event: KeyboardEvent): void => {
    if (event.code === 'Enter' || event.code === 'NumpadEnter' || event.code === 'Space') {
      event.preventDefault();
      event.stopPropagation();
      start();
    }
  };
  button.addEventListener('click', start);
  window.addEventListener('keydown', onKey, true);

  return dispose;
}
