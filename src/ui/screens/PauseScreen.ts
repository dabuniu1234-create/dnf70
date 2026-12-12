/**
 * 暂停菜单：继续 / 键盘设置 / 重新开始 / 结束并结算 / 回城 / 返回标题。
 * 场景在打开前已 scene.pause()，Phaser 收不到键盘事件；这里自己监听「菜单键 / Enter」（继续）。
 * 「菜单键」= 当前角色键位表里 pause 动作的键（默认 Esc，改键后跟着变；Esc 永远也能继续）。
 */

import { button, el, isConfirmKey, isEscapeKey } from '../dom';
import { mountScreen, type ScreenHandle, type ScreenOptions } from './screen';

export interface PauseScreenOptions extends ScreenOptions {
  trial?: boolean;
  /** 当前角色 pause 动作的键码（KeyboardEvent.code，如 ['Escape']）：显示与「继续」匹配都用它；缺省 Esc */
  pauseKeys?: readonly string[];
  onResume: () => void;
  onKeybinds: () => void;
  onRestart: () => void;
  /** 结束本次进本并进入结算（训练场 / 想提前退出时用） */
  onFinish: () => void;
  onTown: () => void;
  onTitle: () => void;
}

const DEFAULT_PAUSE_KEYS: readonly string[] = ['Escape'];

export function showPauseScreen(options: PauseScreenOptions): ScreenHandle {
  const mount = mountScreen({ parent: options.parent, className: 'is-modal', panelClassName: 'pause-panel' });
  const { panel } = mount;
  const pauseKeys = options.pauseKeys && options.pauseKeys.length > 0 ? options.pauseKeys : DEFAULT_PAUSE_KEYS;

  panel.appendChild(el('h2', 'pause-heading', '已暂停'));

  let done = false;
  const act = (action: () => void) => (): void => {
    if (done) return;
    done = true;
    mount.dispose();
    action();
  };

  const menu = el('div', 'pause-actions');
  const add = (id: string, label: string, file: string, action: () => void): HTMLButtonElement => {
    const control = button('', 'town-shortcut');
    control.dataset.action = id;
    const frame = el('span', 'plate town-shortcut-icon');
    const icon = el('img', 'town-shortcut-art');
    icon.src = './assets/ui/' + file;
    icon.alt = '';
    frame.appendChild(icon);
    control.append(frame, el('span', 'town-shortcut-label', label));
    control.addEventListener('click', act(action));
    menu.appendChild(control);
    return control;
  };
  const resume = add('resume', '继续游戏', 'pause-resume.svg', options.onResume);
  if (!options.trial) add('keybinds', '键盘设置', 'town-settings.png', options.onKeybinds);
  add('restart', '重新开始', 'pause-restart.svg', options.onRestart);
  if (!options.trial) {
    add('finish', '结束并结算', 'pause-finish.svg', options.onFinish);
    add('town', '回城', 'pause-town.svg', options.onTown);
  }
  add('title', options.trial ? '返回职业选择' : '返回标题', 'town-exit.png', options.onTitle);
  panel.appendChild(menu);

  mount.addKeyHandler((event) => {
    if (isEscapeKey(event) || isConfirmKey(event) || pauseKeys.includes(event.code)) {
      event.preventDefault();
      act(options.onResume)();
    }
  });

  mount.stagger();
  resume.focus({ preventScroll: true });
  return { dispose: mount.dispose };
}
