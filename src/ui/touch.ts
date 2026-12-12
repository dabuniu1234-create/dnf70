/**
 * 触屏虚拟按键（DOM 覆盖层）。
 *
 * 只在粗指针设备（手机 / 平板）上显示（CSS `pointer: coarse`）。
 * 按下 / 松开直接映射到输入动作，和键盘走同一套 InputState。
 *
 * t13：右侧加一行「技能快捷栏 2（skill7–12）+ 指令槽（command）」虚拟键（.touch-skills，样式在 panels.css），
 * 键面文字 = 该槽位技能名的短名（由表现层按当前技能栏传入 labels；没传时显示槽位序号），空槽变淡。
 */

import type { Action } from '../sim/input';
import { SLOT_ACTIONS } from '../sim/combat/skills';
import { el } from './dom';
import './panels.css';

export interface TouchHandlers {
  press(action: Action): void;
  release(action: Action): void;
}

export interface TouchOptions {
  /** 城镇只挂方向键。 */
  movementOnly?: boolean;
  /** 技能虚拟键的键面文字（按动作名；缺省用序号） */
  labels?: Partial<Record<Action, string>>;
  /** 哪些技能槽是空的（键面变淡，仍可按） */
  empty?: Partial<Record<Action, boolean>>;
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

/** 第二排技能键的动作：快捷栏 2（skill7–12）+ 指令槽（command），与 HUD 上行一致 */
export type TouchSkillAction = 'skill7' | 'skill8' | 'skill9' | 'skill10' | 'skill11' | 'skill12' | 'command';
export const TOUCH_SKILL_ACTIONS: readonly TouchSkillAction[] = ['skill7', 'skill8', 'skill9', 'skill10', 'skill11', 'skill12', 'command'];

/** 没有技能名时的键面（序号 7..12 + 指令） */
const FALLBACK_LABELS: Readonly<Record<TouchSkillAction, string>> = { skill7: '技7', skill8: '技8', skill9: '技9', skill10: '技10', skill11: '技11', skill12: '技12', command: '指令' };

/** 技能名 → 键面短名（去掉间隔号 / 空白，取前 2 个字；「幻影剑舞」→「幻影」） */
export function touchSkillLabel(name: string): string {
  const compact = name.replace(/[\s·・,，。]/g, '');
  return (compact.slice(0, 2) || FALLBACK_LABELS.skill7).slice(0, 2);
}

/** 按当前技能栏生成键面文字与空槽标记（表现层传入 hero.skills.slots 与技能名查找） */
export function touchSkillLabels(
  slots: readonly (string | null)[],
  nameOf: (id: string) => string | undefined,
): { labels: Partial<Record<Action, string>>; empty: Partial<Record<Action, boolean>> } {
  const labels: Partial<Record<Action, string>> = {};
  const empty: Partial<Record<Action, boolean>> = {};
  for (const action of TOUCH_SKILL_ACTIONS) {
    const slot = SLOT_ACTIONS.indexOf(action);
    const id = slot >= 0 ? slots[slot] : null;
    const name = id ? nameOf(id) : undefined;
    if (name) labels[action] = touchSkillLabel(name);
    else empty[action] = true;
  }
  return { labels, empty };
}

export function mountTouchControls(root: HTMLElement, handlers: TouchHandlers, options: TouchOptions = {}): () => void {
  const layer = el('div', 'touch');
  const pad = el('div', 'touch-pad');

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
    const preventMenu = (event: Event): void => event.preventDefault();
    button.addEventListener('contextmenu', preventMenu);
    cleanups.push(() => {
      button.removeEventListener('contextmenu', preventMenu);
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
  layer.appendChild(pad);
  if (!options.movementOnly) {
    const actions = el('div', 'touch-actions');
    for (const item of ACTIONS) {
      const button = el('div', 'touch-btn touch-action', item.label);
      bind(button, item.action);
      actions.appendChild(button);
    }
    layer.appendChild(actions);
    // 战斗直接点按两排 HUD 图标，避免再叠一排虚拟技能键。
    const slots = root.querySelectorAll<HTMLElement>('.hud .skillbar [data-slot]');
    if (slots.length === SLOT_ACTIONS.length) {
      slots.forEach((slot) => {
        const action = SLOT_ACTIONS[Number(slot.dataset.slot)];
        if (!action) return;
        slot.dataset.touchAction = action;
        bind(slot, action);
      });
    } else {
      const skills = el('div', 'touch-skills');
      for (const action of TOUCH_SKILL_ACTIONS) {
        const label = options.labels?.[action] ?? FALLBACK_LABELS[action];
        const button = el('div', `touch-btn touch-skill${action === 'command' ? ' is-command' : ''}${options.empty?.[action] ? ' is-empty' : ''}`, label);
        button.dataset.touchAction = action;
        bind(button, action);
        skills.appendChild(button);
      }
      layer.appendChild(skills);
    }
  }
  root.appendChild(layer);

  return () => {
    for (const cleanup of cleanups) cleanup();
    layer.remove();
  };
}
