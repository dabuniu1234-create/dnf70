/**
 * 触屏虚拟按键（DOM 覆盖层）。
 *
 * 只在粗指针设备（手机 / 平板）上显示（CSS `pointer: coarse`）。
 * 按下 / 松开直接映射到输入动作，和键盘走同一套 InputState。
 */

import type { Action } from '../sim/input';
import { el } from './dom';

export interface TouchHandlers {
  press(action: Action): void;
  release(action: Action): void;
}

interface PadButton {
  action: Action;
  label: string;
  style: string;
}

const PAD: readonly PadButton[] = [
  { action: 'left', label: '←', style: 'left:0;top:52px' },
  { action: 'right', label: '→', style: 'left:104px;top:52px' },
  { action: 'up', label: '↑', style: 'left:52px;top:0' },
  { action: 'down', label: '↓', style: 'left:52px;top:104px' },
];

const ACTIONS: readonly PadButton[] = [
  { action: 'jump', label: '跳', style: '' },
  { action: 'attack', label: '攻', style: '' },
];

export function mountTouchControls(root: HTMLElement, handlers: TouchHandlers): () => void {
  const layer = el('div', 'touch');
  const pad = el('div', 'touch-pad');
  const actions = el('div', 'touch-actions');

  const cleanups: (() => void)[] = [];

  const bind = (button: HTMLElement, action: Action): void => {
    let active = false;
    const down = (event: PointerEvent): void => {
      event.preventDefault();
      if (active) return;
      active = true;
      button.classList.add('is-down');
      handlers.press(action);
    };
    const up = (event: PointerEvent): void => {
      event.preventDefault();
      if (!active) return;
      active = false;
      button.classList.remove('is-down');
      handlers.release(action);
    };
    button.addEventListener('pointerdown', down);
    button.addEventListener('pointerup', up);
    button.addEventListener('pointercancel', up);
    button.addEventListener('pointerleave', up);
    button.addEventListener('contextmenu', (event) => event.preventDefault());
    cleanups.push(() => {
      button.removeEventListener('pointerdown', down);
      button.removeEventListener('pointerup', up);
      button.removeEventListener('pointercancel', up);
      button.removeEventListener('pointerleave', up);
      if (active) handlers.release(action);
    });
  };

  for (const item of PAD) {
    const button = el('div', 'touch-btn touch-btn-dir', item.label);
    button.setAttribute('style', item.style);
    bind(button, item.action);
    pad.appendChild(button);
  }
  for (const item of ACTIONS) {
    const button = el('div', 'touch-btn touch-action', item.label);
    bind(button, item.action);
    actions.appendChild(button);
  }

  layer.append(pad, actions);
  root.appendChild(layer);

  return () => {
    for (const cleanup of cleanups) cleanup();
    layer.remove();
  };
}
