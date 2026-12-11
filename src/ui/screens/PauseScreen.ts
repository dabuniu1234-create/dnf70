/**
 * 暂停菜单：继续 / 键盘设置 / 重新开始 / 结束并结算 / 回城 / 返回标题。
 * 场景在打开前已 scene.pause()，Phaser 收不到键盘事件；这里自己监听「菜单键 / Enter」（继续）。
 * 「菜单键」= 当前角色键位表里 pause 动作的键（默认 Esc，改键后跟着变；Esc 永远也能继续）。
 */

import { keyLabel } from '../../sim/keybinds';
import { button, el, isConfirmKey, isEscapeKey } from '../dom';
import { keyHintRow, mountScreen, type ScreenHandle, type ScreenOptions } from './screen';

export interface PauseScreenOptions extends ScreenOptions {
  stageName: string;
  stageSubtitle: string;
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

  const head = el('div', 'screen-head');
  head.appendChild(el('p', 'menu-kicker', '已暂停'));
  head.appendChild(el('h2', 'screen-title', options.stageName));
  head.appendChild(el('p', 'screen-sub', options.stageSubtitle));
  panel.appendChild(head);

  let done = false;
  const act = (action: () => void) => (): void => {
    if (done) return;
    done = true;
    mount.dispose();
    action();
  };

  const resume = button('继续', 'btn btn-primary');
  resume.setAttribute('data-action', 'resume');
  resume.addEventListener('click', act(options.onResume));
  const keybinds = button('键盘设置', 'btn btn-ghost');
  keybinds.setAttribute('data-action', 'keybinds');
  keybinds.addEventListener('click', act(options.onKeybinds));
  const restart = button('重新开始', 'btn btn-ghost');
  restart.setAttribute('data-action', 'restart');
  restart.addEventListener('click', act(options.onRestart));
  const finish = button('结束并结算', 'btn btn-ghost');
  finish.setAttribute('data-action', 'finish');
  finish.addEventListener('click', act(options.onFinish));
  const town = button('回城', 'btn btn-ghost');
  town.setAttribute('data-action', 'town');
  town.addEventListener('click', act(options.onTown));
  const title = button(options.trial ? '返回职业选择' : '返回标题', 'btn btn-ghost btn-sm');
  title.setAttribute('data-action', 'title');
  title.addEventListener('click', act(options.onTitle));

  const menu = el('div', 'menu-list');
  if (options.trial) menu.append(resume, restart, title);
  else menu.append(resume, keybinds, restart, finish, town, title);
  panel.appendChild(menu);
  const hints = el('div', 'screen-hints');
  hints.append(keyHintRow(pauseKeys.map(keyLabel), '继续'), keyHintRow(['Enter'], '继续'));
  panel.appendChild(hints);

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
