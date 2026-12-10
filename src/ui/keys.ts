/**
 * 键位显示（UI 侧薄封装，纯 TS：不碰 DOM、不 import phaser）。
 *
 * - 键帽文字 keyLabel / keyLabels 直接来自规则层 src/sim/keybinds.ts（改键后 HUD / 提示自动跟着变）；
 * - 动作中文名来自 src/sim/input.ts 的 ACTION_LABELS；
 * - UI 里不写死任何键位：默认取 DEFAULT_KEYMAP，进本后取「当前角色的键位表」（flow.keybindsFor）。
 */

import { ACTION_LABELS, DEFAULT_KEYMAP, type Action } from '../sim/input';
import { keyLabel, keyLabels, type Keybinds } from '../sim/keybinds';
import { SLOT_ACTIONS, SLOT_COUNT } from '../sim/combat/skills';

export { ACTION_LABELS, keyLabel, keyLabels };
export type { Action, Keybinds };

/** 某个动作的全部键帽（如 left → ['←']） */
export function actionKeys(action: Action, keybinds: Keybinds = DEFAULT_KEYMAP): readonly string[] {
  return keyLabels(keybinds, action);
}

/** 第一个键帽（HUD 技能槽角标用） */
export function actionKey(action: Action, keybinds: Keybinds = DEFAULT_KEYMAP): string {
  return actionKeys(action, keybinds)[0] ?? '';
}

/** 某动作是否绑定了这个键码（TownScreen 等用它响应「选图」键；code = KeyboardEvent.code） */
export function keybindsHave(keybinds: Keybinds = DEFAULT_KEYMAP, action: Action, code: string): boolean {
  return keybinds[action].includes(code);
}

// ---------------------------------------------------------------------------
// 技能槽角标
// ---------------------------------------------------------------------------

/** 第 index 个技能槽当前绑定的键帽（0 = 普攻 X，1–6 快捷栏 1，7–12 快捷栏 2，13 指令 Z；空槽也显示键） */
export function slotKeyLabel(keybinds: Keybinds, index: number): string {
  const action = SLOT_ACTIONS[index];
  if (!action) return '';
  const code = keybinds[action][0];
  return code ? keyLabel(code) : '';
}

/** 全部技能槽的键帽（顺序 = 槽位下标；默认键位下与 sim 的 SLOT_KEYS 相同） */
export function slotKeyLabels(keybinds: Keybinds = DEFAULT_KEYMAP): readonly string[] {
  const labels: string[] = [];
  for (let i = 0; i < SLOT_COUNT; i++) labels.push(slotKeyLabel(keybinds, i));
  return labels;
}

// ---------------------------------------------------------------------------
// 分组（改键面板 / 说明用）
// ---------------------------------------------------------------------------

export interface ActionGroup {
  title: string;
  actions: readonly Action[];
}

/** 改键面板的分组与顺序；必须恰好覆盖 ACTIONS 各一次（keys.test.ts 守护） */
export const KEYBIND_GROUPS: readonly ActionGroup[] = [
  { title: '移动', actions: ['left', 'right', 'up', 'down'] },
  { title: '战斗', actions: ['attack', 'jump', 'recover', 'command', 'pet'] },
  { title: '技能快捷栏 1', actions: ['skill1', 'skill2', 'skill3', 'skill4', 'skill5', 'skill6'] },
  { title: '技能快捷栏 2', actions: ['skill7', 'skill8', 'skill9', 'skill10', 'skill11', 'skill12'] },
  { title: '界面', actions: ['inventory', 'skillPanel', 'map', 'codex', 'pause', 'confirm'] },
];

// ---------------------------------------------------------------------------
// 提示
// ---------------------------------------------------------------------------

export interface KeyHint {
  keys: readonly string[];
  label: string;
}

export function actionHint(action: Action, label: string, keybinds: Keybinds = DEFAULT_KEYMAP): KeyHint {
  return { keys: actionKeys(action, keybinds), label };
}

/** 把几个动作合并成一条提示（如 left + right → 「← → 横移」） */
export function mergedHint(actions: readonly Action[], label: string, keybinds: Keybinds = DEFAULT_KEYMAP): KeyHint {
  return { keys: actions.flatMap((action) => actionKeys(action, keybinds)), label };
}

/** 战斗默认键位提示（HUD 左下角）：技能键直接印在技能槽上，这里只放移动 / 跳 / 普攻 / 图鉴 / 暂停 */
export function battleHints(keybinds: Keybinds = DEFAULT_KEYMAP): readonly KeyHint[] {
  return [
    mergedHint(['left', 'right'], '横移', keybinds),
    mergedHint(['up', 'down'], '纵深', keybinds),
    actionHint('jump', '跳跃', keybinds),
    actionHint('attack', '普攻', keybinds),
    actionHint('codex', '图鉴', keybinds),
    actionHint('pause', '暂停', keybinds),
  ];
}

/** 标题页的完整键位说明（两栏）：战斗提示 + 两排快捷栏 + 指令 / 受身 / 选图 */
export function titleHints(keybinds: Keybinds = DEFAULT_KEYMAP): readonly KeyHint[] {
  return [
    ...battleHints(keybinds),
    mergedHint(['skill1', 'skill2', 'skill3', 'skill4', 'skill5', 'skill6'], '快捷栏 1', keybinds),
    mergedHint(['skill7', 'skill8', 'skill9', 'skill10', 'skill11', 'skill12'], '快捷栏 2', keybinds),
    actionHint('command', '指令技能', keybinds),
    actionHint('recover', '受身', keybinds),
    actionHint('map', '选图', keybinds),
  ];
}
