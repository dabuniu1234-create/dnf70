import { describe, expect, it } from 'vitest';
import { ACTIONS, DEFAULT_KEYMAP } from '../sim/input';
import { keyLabel as simKeyLabel, rebind } from '../sim/keybinds';
import { SLOT_ACTIONS, SLOT_COUNT, SLOT_KEYS } from '../sim/combat/skills';
import { actionKey, actionKeys, battleHints, KEYBIND_GROUPS, keybindsHave, keyLabel, slotKeyLabel, slotKeyLabels, titleHints } from './keys';

describe('UI 键位显示（keys.ts）', () => {
  it('keyLabel / keyLabels 直接转出自规则层（改键后 HUD 文字与规则层一致）', () => {
    expect(keyLabel).toBe(simKeyLabel);
    expect(keyLabel('Escape')).toBe('Esc');
    expect(actionKeys('confirm')).toEqual(['Enter', 'Enter']);
  });

  it('改键面板分组恰好覆盖全部动作各一次', () => {
    const grouped = KEYBIND_GROUPS.flatMap((group) => group.actions);
    expect([...grouped].sort()).toEqual([...ACTIONS].sort());
    expect(new Set(grouped).size).toBe(ACTIONS.length);
  });

  it('技能槽角标：默认 = SLOT_KEYS；改键后跟随键位表（按 SLOT_ACTIONS 对齐，长度 = SLOT_COUNT）', () => {
    expect(slotKeyLabels()).toEqual(SLOT_KEYS);
    expect(slotKeyLabels().length).toBe(SLOT_COUNT);
    const { next } = rebind(DEFAULT_KEYMAP, 'skill1', 'KeyB');
    expect(slotKeyLabel(next, 1)).toBe('B');
    // skill1 原来的 1 没有别的动作占用 → 仍是 2；下标 2（skill2）不变
    expect(slotKeyLabel(next, 2)).toBe('2');
    expect(SLOT_ACTIONS[1]).toBe('skill1');
    expect(slotKeyLabel(next, 999)).toBe('');
  });

  it('提示文字读传入的键位表；缺省原版默认', () => {
    const { next } = rebind(DEFAULT_KEYMAP, 'jump', 'KeyX'); // 与普攻交换
    expect(actionKey('jump', next)).toBe('X');
    expect(actionKey('attack', next)).toBe('C');
    expect(battleHints(next).find((hint) => hint.label === '跳跃')?.keys).toEqual(['X']);
    expect(battleHints().find((hint) => hint.label === '跳跃')?.keys).toEqual(['C']);
    // HUD 左下提示含武器图鉴（J），改键后跟着变
    expect(battleHints().find((hint) => hint.label === '图鉴')?.keys).toEqual(['J']);
    const rebindCodex = rebind(DEFAULT_KEYMAP, 'codex', 'KeyB').next;
    expect(battleHints(rebindCodex).find((hint) => hint.label === '图鉴')?.keys).toEqual(['B']);
    expect(titleHints()).toHaveLength(battleHints().length + 5);
    // 标题页 = 战斗提示（含图鉴）+ 两排快捷栏 + 指令 / 受身 / 选图：下标跟着 battleHints 的长度走
    const base = battleHints().length;
    expect(titleHints()[base]?.label).toBe('快捷栏 1');
    expect(titleHints()[base]?.keys).toEqual(['1', '2', '3', '4', '5', '6']);
    expect(titleHints()[base + 1]?.keys).toEqual(['7', '8', '9', '0', '-', '=']);
  });

  it('keybindsHave：按动作查键码（TownScreen 的选图键）', () => {
    expect(keybindsHave(DEFAULT_KEYMAP, 'map', 'KeyM')).toBe(true);
    expect(keybindsHave(DEFAULT_KEYMAP, 'map', 'KeyI')).toBe(false);
    expect(keybindsHave(DEFAULT_KEYMAP, 'codex', 'KeyJ')).toBe(true);
    const { next } = rebind(DEFAULT_KEYMAP, 'map', 'KeyN');
    expect(keybindsHave(next, 'map', 'KeyN')).toBe(true);
    expect(keybindsHave(next, 'map', 'KeyM')).toBe(false);
  });
});
