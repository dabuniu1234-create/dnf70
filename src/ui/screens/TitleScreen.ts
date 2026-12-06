/**
 * 标题 / 主菜单：游戏名 + 开始 + 键位说明。
 * Enter / Space / 点击「开始游戏」→ 选角。
 */

import { button, el, isConfirmKey } from '../dom';
import { battleHints } from '../keys';
import { keyHintRow, mountScreen, type ScreenHandle, type ScreenOptions } from './screen';

export interface TitleScreenOptions extends ScreenOptions {
  title: string;
  kicker: string;
  subtitle: string;
  version: string;
  onStart: () => void;
}

export function showTitleScreen(options: TitleScreenOptions): ScreenHandle {
  const mount = mountScreen({ parent: options.parent, className: 'is-title', panelClassName: 'title-panel' });
  const { panel } = mount;

  const head = el('div', 'title-head');
  head.appendChild(el('p', 'menu-kicker', options.kicker));
  head.appendChild(el('h1', 'menu-title', options.title));
  head.appendChild(el('p', 'menu-subtitle', options.subtitle));
  panel.appendChild(head);

  const start = button('开始游戏', 'btn btn-primary btn-lg');
  start.setAttribute('data-action', 'start');
  const startRow = el('div', 'title-actions');
  startRow.appendChild(start);
  startRow.appendChild(keyHintRow(['Enter'], '开始'));
  panel.appendChild(startRow);

  const controls = el('div', 'controls title-controls');
  for (const hint of battleHints()) controls.appendChild(keyHintRow(hint.keys, hint.label));
  panel.appendChild(controls);

  panel.appendChild(el('p', 'title-foot', options.version));

  let done = false;
  const startGame = (): void => {
    if (done) return;
    done = true;
    mount.dispose();
    options.onStart();
  };
  start.addEventListener('click', startGame);
  mount.addKeyHandler((event) => {
    if (isConfirmKey(event)) {
      event.preventDefault();
      startGame();
    }
  });

  mount.stagger();
  return { dispose: mount.dispose };
}
