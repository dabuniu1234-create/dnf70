import { describe, expect, it } from 'vitest';
import { DEFAULT_KEYMAP, actionForCode, createInputState, endStep, isDown, pressAction, pressCode, readFrame, releaseAction, releaseAll, releaseCode, wasPressed, type KeyMap } from './input';

describe('输入映射', () => {
  it('默认键位与 main-design §3 一致：方向键移动、X 攻击、C 跳跃、ZASDFG 技能、Space 受身', () => {
    expect(actionForCode('ArrowLeft')).toBe('left');
    expect(actionForCode('ArrowRight')).toBe('right');
    expect(actionForCode('ArrowUp')).toBe('up');
    expect(actionForCode('ArrowDown')).toBe('down');
    expect(actionForCode('KeyX')).toBe('attack');
    expect(actionForCode('KeyC')).toBe('jump');
    expect(actionForCode('Space')).toBe('recover');
    expect(actionForCode('KeyZ')).toBe('skill1');
    expect(actionForCode('KeyG')).toBe('skill6');
    expect(actionForCode('KeyI')).toBe('inventory');
    expect(actionForCode('Escape')).toBe('pause');
    expect(actionForCode('Enter')).toBe('confirm');
    // WASD 不是移动键（A/S/D 是技能格）
    expect(actionForCode('KeyW')).toBeUndefined();
    expect(actionForCode('KeyA')).toBe('skill2');
    expect(actionForCode('F13')).toBeUndefined();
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
    expect(pressCode(state, 'ArrowRight')).toBe('right');
    expect(isDown(state, 'right')).toBe(true);
    expect(wasPressed(state, 'right')).toBe(true);
    pressCode(state, 'ArrowRight');
    expect(wasPressed(state, 'right')).toBe(true);
    endStep(state);
    expect(wasPressed(state, 'right')).toBe(false);
    expect(isDown(state, 'right')).toBe(true);
  });

  it('同一动作绑了两个键：松开一个仍按住，全部松开才抬起', () => {
    const map: KeyMap = { ...DEFAULT_KEYMAP, left: ['ArrowLeft', 'Delete'] };
    const state = createInputState();
    pressCode(state, 'Delete', map);
    pressCode(state, 'ArrowLeft', map);
    expect(releaseCode(state, 'Delete')).toBe('left');
    expect(isDown(state, 'left')).toBe(true);
    expect(releaseCode(state, 'ArrowLeft')).toBe('left');
    expect(isDown(state, 'left')).toBe(false);
    expect(releaseCode(state, 'ArrowLeft')).toBeUndefined();
  });

  it('读帧：方向按合成，对向键同时按下相互抵消', () => {
    const state = createInputState();
    pressCode(state, 'ArrowLeft');
    pressCode(state, 'ArrowUp');
    let frame = readFrame(state);
    expect(frame.moveX).toBe(-1);
    expect(frame.moveY).toBe(-1);
    pressCode(state, 'ArrowRight');
    frame = readFrame(state);
    expect(frame.moveX).toBe(0);
    expect(frame.moveY).toBe(-1);
    expect(frame.pressed.has('right')).toBe(true);
  });

  it('改键：换一份 KeyMap 即可', () => {
    const remap: KeyMap = { ...DEFAULT_KEYMAP, jump: ['KeyQ'], left: ['KeyH'] };
    const state = createInputState();
    expect(pressCode(state, 'KeyQ', remap)).toBe('jump');
    expect(pressCode(state, 'KeyC', remap)).toBeUndefined();
    expect(pressCode(state, 'KeyH', remap)).toBe('left');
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
    pressCode(state, 'ArrowRight');
    pressAction(state, 'attack');
    releaseAll(state);
    expect(readFrame(state).moveX).toBe(0);
    expect(isDown(state, 'attack')).toBe(false);
  });
});
