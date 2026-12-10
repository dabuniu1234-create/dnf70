import { describe, expect, it } from 'vitest';
import { DEFAULT_KEYMAP, ACTIONS, ACTION_LABELS, actionForCode, createInputState, endStep, isDown, pressAction, pressCode, readFrame, releaseAction, releaseAll, releaseCode, wasPressed, type KeyMap } from './input';
import { SLOT_ACTIONS, SLOT_COUNT, SLOT_KEYS } from './combat/skills';
import { keyLabel } from './keybinds';

describe('输入映射', () => {
  it('默认键位：WASD 移动、X 攻击、C 跳跃、Space 受身、123456 + 7890-= 快捷栏、Z 指令、I / K / M / J 面板', () => {
    expect(actionForCode('KeyA')).toBe('left');
    expect(actionForCode('KeyD')).toBe('right');
    expect(actionForCode('KeyW')).toBe('up');
    expect(actionForCode('KeyS')).toBe('down');
    expect(actionForCode('KeyX')).toBe('attack');
    expect(actionForCode('KeyC')).toBe('jump');
    expect(actionForCode('Space')).toBe('recover');
    expect(actionForCode('KeyZ')).toBe('command');
    expect(actionForCode('KeyV')).toBe('pet');
    expect(['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6'].map((code) => actionForCode(code))).toEqual([
      'skill1',
      'skill2',
      'skill3',
      'skill4',
      'skill5',
      'skill6',
    ]);
    expect(['Digit7', 'Digit8', 'Digit9', 'Digit0', 'Minus', 'Equal'].map((code) => actionForCode(code))).toEqual([
      'skill7',
      'skill8',
      'skill9',
      'skill10',
      'skill11',
      'skill12',
    ]);
    expect(actionForCode('KeyI')).toBe('inventory');
    expect(actionForCode('KeyK')).toBe('skillPanel');
    expect(actionForCode('KeyM')).toBe('map');
    expect(actionForCode('KeyJ')).toBe('codex');
    expect(actionForCode('Escape')).toBe('pause');
    expect(actionForCode('Enter')).toBe('confirm');
    // 原版方向键 / Q 未绑定
    expect(actionForCode('ArrowLeft')).toBeUndefined();
    expect(actionForCode('KeyQ')).toBeUndefined();
    expect(actionForCode('F13')).toBeUndefined();
    expect(actionForCode('KeyB')).toBeUndefined();
  });

  it('每个动作都有中文标签；技能槽动作与 combat/skills 的 SLOT_ACTIONS 对齐', () => {
    for (const action of ACTIONS) expect(ACTION_LABELS[action], action).toBeTruthy();
    expect(ACTION_LABELS.codex).toBe('武器图鉴');
    expect(SLOT_ACTIONS.map((action) => keyLabel(DEFAULT_KEYMAP[action][0]!))).toEqual(SLOT_KEYS);
    expect(SLOT_COUNT).toBe(14);
    expect(SLOT_ACTIONS[13]).toBe('command');
  });

  it('每个动作至少绑定一个键码，且没有键码绑到两个动作', () => {
    const seen = new Map<string, string>();
    for (const [action, codes] of Object.entries(DEFAULT_KEYMAP)) {
      expect(codes.length, action).toBeGreaterThan(0);
      for (const code of codes) {
        expect(seen.has(code), `${code} 同时绑在 ${seen.get(code)} 与 ${action}`).toBe(false);
        seen.set(code, action);
      }
    }
  });

  it('按下产生边沿；系统重复 keydown 不产生新边沿；endStep 清空边沿但保持按住', () => {
    const state = createInputState();
    expect(pressCode(state, 'KeyD')).toBe('right');
    expect(isDown(state, 'right')).toBe(true);
    expect(wasPressed(state, 'right')).toBe(true);
    pressCode(state, 'KeyD');
    expect(wasPressed(state, 'right')).toBe(true);
    endStep(state);
    expect(wasPressed(state, 'right')).toBe(false);
    expect(isDown(state, 'right')).toBe(true);
  });

  it('同一动作绑了两个键：松开一个仍按住，全部松开才抬起', () => {
    const map: KeyMap = { ...DEFAULT_KEYMAP, left: ['KeyA', 'Delete'] };
    const state = createInputState();
    pressCode(state, 'Delete', map);
    pressCode(state, 'KeyA', map);
    expect(releaseCode(state, 'Delete')).toBe('left');
    expect(isDown(state, 'left')).toBe(true);
    expect(releaseCode(state, 'KeyA')).toBe('left');
    expect(isDown(state, 'left')).toBe(false);
    expect(releaseCode(state, 'KeyA')).toBeUndefined();
  });

  it('读帧：方向按合成，对向键同时按下相互抵消', () => {
    const state = createInputState();
    pressCode(state, 'KeyA');
    pressCode(state, 'KeyW');
    let frame = readFrame(state);
    expect(frame.moveX).toBe(-1);
    expect(frame.moveY).toBe(-1);
    pressCode(state, 'KeyD');
    frame = readFrame(state);
    expect(frame.moveX).toBe(0);
    expect(frame.moveY).toBe(-1);
    expect(frame.pressed.has('right')).toBe(true);
  });

  it('改键：换一份 KeyMap 即可', () => {
    const remap: KeyMap = { ...DEFAULT_KEYMAP, jump: ['KeyB'], left: ['KeyP'] };
    const state = createInputState();
    expect(pressCode(state, 'KeyB', remap)).toBe('jump');
    expect(pressCode(state, 'KeyC', remap)).toBeUndefined();
    expect(pressCode(state, 'KeyP', remap)).toBe('left');
    expect(pressCode(state, 'Digit8', remap)).toBe('skill8');
    expect(isDown(state, 'jump')).toBe(true);
  });

  it('触屏虚拟按键与键盘走同一套状态', () => {
    const state = createInputState();
    pressAction(state, 'jump');
    expect(isDown(state, 'jump')).toBe(true);
    expect(wasPressed(state, 'jump')).toBe(true);
    endStep(state);
    releaseAction(state, 'jump');
    expect(isDown(state, 'jump')).toBe(false);
  });

  it('releaseAll 清空全部按住状态（失焦用）', () => {
    const state = createInputState();
    pressCode(state, 'KeyD');
    pressAction(state, 'attack');
    releaseAll(state);
    expect(readFrame(state).moveX).toBe(0);
    expect(isDown(state, 'attack')).toBe(false);
  });
});
