/**
 * 键盘设置（暂停菜单内）：列出全部可绑定动作（KEYBIND_GROUPS，恰好覆盖 ACTIONS），点击动作后按下新键即改绑；
 * 新键已被占用时与对方交换（规则层 rebind），界面给出交换提示；Esc 固定为「取消 / 返回」（不可绑）；
 * 「恢复默认」只重置当前角色的键位。键位表按角色保存（src/ui/keybind-store.ts），重启后仍生效。
 *
 * 面板打开期间 window keydown 在捕获阶段全部接管（preventDefault + stopPropagation）：
 * 既不交给已暂停的 Phaser 场景，也不让方向键 / 空格滚动页面。
 */

import { ACTION_LABELS, type Action } from '../../sim/input';
import { isKeyCode } from '../../sim/keybinds';
import { bgm } from '../bgm';
import { button, el, isEscapeKey } from '../dom';
import type { KeybindStore } from '../keybind-store';
import { actionKeys, KEYBIND_GROUPS, keyLabel } from '../keys';
import { keyHintRow, mountScreen, type ScreenHandle, type ScreenOptions } from './screen';

export interface KeybindScreenOptions extends ScreenOptions {
  characterId: string;
  characterName: string;
  store: KeybindStore;
  onSavePreset?: () => string;
  onRestorePreset?: () => string;
  onImportPreset?: () => Promise<string>;
  volume?: number;
  onVolumeChange?: (volume: number) => void;
  /** 屏幕抖动开关（默认关闭） */
  screenShake?: boolean;
  onScreenShakeChange?: (enabled: boolean) => void;
  onBack: () => void;
}

export function showKeybindScreen(options: KeybindScreenOptions): ScreenHandle {
  const mount = mountScreen({ parent: options.parent, className: 'is-modal', panelClassName: 'keybind-panel' });
  const { panel } = mount;
  const { store, characterId } = options;

  const head = el('div', 'screen-head');
  head.appendChild(el('p', 'menu-kicker', `键盘设置 · ${options.characterName}`));
  head.appendChild(el('h2', 'screen-title', '系统与按键设置'));
  head.appendChild(el('p', 'screen-sub', '点击动作后按下新键即改绑；新键已被占用时与对方交换。Esc 固定为取消 / 返回。'));
  panel.appendChild(head);

  const bgmBar = el('div', 'bgm-setting-row');
  const initialVol = options.volume ?? bgm.getVolume();
  const volLabel = el('span', 'bgm-setting-label', '背景音乐');
  const volRange = document.createElement('input');
  volRange.type = 'range';
  volRange.className = 'bgm-setting-slider';
  volRange.min = '0';
  volRange.max = '100';
  volRange.step = '5';
  volRange.value = String(Math.round(initialVol * 100));
  const volValue = el('span', 'bgm-setting-value', `${volRange.value}%`);
  const muteBtn = button(bgm.isMuted() ? '取消静音' : '静音', 'btn btn-ghost bgm-setting-mute');
  muteBtn.type = 'button';
  volRange.addEventListener('input', () => {
    const pct = Number(volRange.value);
    volValue.textContent = `${pct}%`;
    const next = pct / 100;
    if (options.onVolumeChange) options.onVolumeChange(next);
    else bgm.setVolume(next);
    if (next > 0 && bgm.isMuted()) {
      bgm.setMuted(false);
      muteBtn.textContent = '静音';
    }
  });
  muteBtn.addEventListener('click', () => {
    const muted = bgm.toggleMute();
    muteBtn.textContent = muted ? '取消静音' : '静音';
  });
  bgmBar.append(volLabel, volRange, volValue, muteBtn);
  panel.appendChild(bgmBar);

  // 屏幕抖动开关（默认关闭，可手工开启并立即持久化生效）
  const shakeBar = el('div', 'bgm-setting-row');
  let shakeEnabled = options.screenShake === true;
  const shakeLabel = el('span', 'bgm-setting-label', '屏幕抖动');
  const shakeHint = el('span', 'setting-toggle-hint', '默认关闭；开启后重击与大招会触发屏幕震动');
  const shakeBtn = button('', 'btn btn-ghost setting-toggle-btn');
  shakeBtn.type = 'button';
  shakeBtn.setAttribute('data-action', 'toggle-screen-shake');
  const syncShakeBtn = (): void => {
    shakeBtn.textContent = shakeEnabled ? '已开启' : '已关闭';
    shakeBtn.classList.toggle('is-on', shakeEnabled);
    shakeBtn.setAttribute('aria-pressed', String(shakeEnabled));
  };
  syncShakeBtn();
  shakeBtn.addEventListener('click', () => {
    shakeEnabled = !shakeEnabled;
    syncShakeBtn();
    options.onScreenShakeChange?.(shakeEnabled);
    say(shakeEnabled ? '已开启屏幕抖动（立即生效）' : '已关闭屏幕抖动（立即生效）');
  });
  shakeBar.append(shakeLabel, shakeHint, shakeBtn);
  panel.appendChild(shakeBar);

  const notice = el('div', 'keybind-notice', '');
  notice.setAttribute('role', 'status');
  notice.setAttribute('aria-live', 'polite');
  panel.appendChild(notice);

  const list = el('div', 'keybind-list');
  panel.appendChild(list);

  const reset = button('恢复默认', 'btn btn-ghost');
  reset.setAttribute('data-action', 'keybind-reset');
  const back = button('返回', 'btn btn-primary');
  back.setAttribute('data-action', 'keybind-back');
  const actions = el('div', 'btn-row');
  actions.append(reset);
  if (options.onSavePreset) {
    const savePreset = button('保存个人方案', 'btn btn-ghost');
    savePreset.setAttribute('data-action', 'preset-save');
    savePreset.addEventListener('click', () => say(options.onSavePreset!()));
    actions.append(savePreset);
  }
  if (options.onRestorePreset) {
    const restorePreset = button('恢复个人方案', 'btn btn-ghost');
    restorePreset.setAttribute('data-action', 'preset-restore');
    restorePreset.addEventListener('click', () => {
      const msg = options.onRestorePreset!();
      waiting = null;
      render();
      say(msg);
    });
    actions.append(restorePreset);
  }
  if (options.onImportPreset) {
    const importPreset = button('导入备份', 'btn btn-ghost');
    importPreset.setAttribute('data-action', 'preset-import');
    importPreset.addEventListener('click', () => {
      void options.onImportPreset!().then((msg) => {
        if (!disposed) {
          waiting = null;
          render();
          say(msg);
        }
      });
    });
    actions.append(importPreset);
  }
  actions.append(back, keyHintRow(['Esc'], '返回'));
  panel.appendChild(actions);

  let waiting: Action | null = null;
  let disposed = false;

  const say = (text: string): void => {
    notice.textContent = text;
    notice.classList.remove('is-flash');
    void notice.offsetWidth;
    notice.classList.add('is-flash');
  };

  const render = (): void => {
    const keybinds = store.get(characterId).keybinds;
    list.replaceChildren();
    for (const group of KEYBIND_GROUPS) {
      const section = el('section', 'keybind-group');
      section.appendChild(el('h3', 'keybind-group-title', group.title));
      const rows = el('div', 'keybind-rows');
      for (const action of group.actions) {
        const row = el('div', `keybind-row${waiting === action ? ' is-waiting' : ''}`);
        row.setAttribute('data-action', action);
        row.appendChild(el('span', 'keybind-label', ACTION_LABELS[action]));
        const keyButton = button('', 'keybind-key');
        keyButton.type = 'button';
        keyButton.setAttribute('data-key-action', action);
        const keys = actionKeys(action, keybinds);
        keyButton.setAttribute('data-key', keys.join(','));
        keyButton.setAttribute('aria-label', `${ACTION_LABELS[action]}：${keys.join(' / ') || '未绑定'}`);
        if (waiting === action) {
          keyButton.appendChild(el('span', 'keybind-waiting', '按下新键…'));
        } else {
          keys.forEach((key, index) => {
            if (index > 0) keyButton.appendChild(document.createTextNode(' / '));
            keyButton.appendChild(el('kbd', undefined, key));
          });
        }
        keyButton.addEventListener('click', () => {
          waiting = action;
          render();
          focusKey(action);
          say(`请为「${ACTION_LABELS[action]}」按下新键（Esc 取消）`);
        });
        row.appendChild(keyButton);
        rows.appendChild(row);
      }
      section.appendChild(rows);
      list.appendChild(section);
    }
  };

  /** 重画后按钮是新节点：按 data 属性重新找到并聚焦 */
  const focusKey = (action: Action): void => {
    list.querySelector<HTMLElement>(`[data-key-action="${action}"]`)?.focus({ preventScroll: true });
  };

  const finish = (action: () => void): void => {
    if (disposed) return;
    disposed = true;
    mount.dispose();
    action();
  };

  reset.addEventListener('click', () => {
    store.resetKeybinds(characterId);
    waiting = null;
    render();
    say('已恢复原版默认键位');
  });
  back.addEventListener('click', () => finish(options.onBack));

  mount.addKeyHandler((event) => {
    // 面板打开期间键盘归面板：不再交给 Phaser / 浏览器（方向键 / 空格不滚屏）；
    // 未在等键时放行 Tab，让面板内可以用键盘在按钮间移动
    if (waiting !== null || event.code !== 'Tab') {
      event.preventDefault();
      event.stopPropagation();
    }
    if (waiting !== null) {
      if (isEscapeKey(event)) {
        const cancelled = waiting;
        waiting = null;
        render();
        focusKey(cancelled);
        say('已取消');
        return;
      }
      if (!isKeyCode(event.code)) {
        say(`「${event.code || '?'}」不能绑定（可用字母 / 数字 / 方向键 / Space / Enter / 小键盘 / Shift Ctrl Alt / Tab 等）`);
        return;
      }
      const action = waiting;
      const result = store.rebind(characterId, action, event.code);
      waiting = null;
      render();
      focusKey(action);
      say(
        result.swappedWith
          ? `「${ACTION_LABELS[action]}」→ ${keyLabel(event.code)}，已与「${ACTION_LABELS[result.swappedWith]}」交换`
          : `「${ACTION_LABELS[action]}」→ ${keyLabel(event.code)}`,
      );
      return;
    }
    if (isEscapeKey(event)) finish(options.onBack);
  });

  render();
  mount.stagger();
  say('键位按角色保存；改动立即对本局生效。');
  return { dispose: mount.dispose };
}
