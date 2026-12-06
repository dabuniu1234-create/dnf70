/**
 * 键位显示：把 KeyboardEvent.code 翻译成键帽文字，键位表只用 src/sim/input 的 DEFAULT_KEYMAP，
 * UI 里不写死键位（改键后提示自动跟着变）。
 */

import { DEFAULT_KEYMAP, type Action } from '../sim/input';

const CODE_LABEL: Readonly<Record<string, string>> = {
  ArrowLeft: '←',
  ArrowRight: '→',
  ArrowUp: '↑',
  ArrowDown: '↓',
  Escape: 'Esc',
  Space: 'Space',
  Enter: 'Enter',
  NumpadEnter: 'Enter',
  ShiftLeft: 'Shift',
  ShiftRight: 'Shift',
  Tab: 'Tab',
};

export function keyLabel(code: string): string {
  const known = CODE_LABEL[code];
  if (known) return known;
  return code.replace(/^(Key|Digit|Numpad)/, '');
}

/** 某个动作的全部键帽（如 left → ['←']） */
export function actionKeys(action: Action): readonly string[] {
  return DEFAULT_KEYMAP[action].map(keyLabel);
}

export interface KeyHint {
  keys: readonly string[];
  label: string;
}

export function actionHint(action: Action, label: string): KeyHint {
  return { keys: actionKeys(action), label };
}

/** 把几个动作合并成一条提示（如 left + right → 「← → 横移」） */
export function mergedHint(actions: readonly Action[], label: string): KeyHint {
  return { keys: actions.flatMap((action) => actionKeys(action)), label };
}

/** 战斗默认键位提示（HUD 左下角 / 标题页） */
export function battleHints(): readonly KeyHint[] {
  return [
    mergedHint(['left', 'right'], '横移'),
    mergedHint(['up', 'down'], '纵深'),
    actionHint('jump', '跳跃'),
    actionHint('attack', '普攻'),
    { keys: DEFAULT_KEYMAP.skill1.concat(DEFAULT_KEYMAP.skill2, DEFAULT_KEYMAP.skill3, DEFAULT_KEYMAP.skill4, DEFAULT_KEYMAP.skill5, DEFAULT_KEYMAP.skill6).map(keyLabel), label: '技能' },
    actionHint('pause', '暂停'),
  ];
}
