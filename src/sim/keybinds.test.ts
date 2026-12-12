import { describe, expect, it } from 'vitest';
import { DEFAULT_KEYMAP, pressCode, createInputState, type Action } from './input';
import { actionForCode, defaultKeybinds, keyLabel, keyLabels, normalizeKeybinds, rebind, validateKeybinds } from './keybinds';
import { defaultCharacterKeybinds, normalizeCharacterKeybinds } from '../save';
import { SLOT_COUNT } from './combat/skills';

describe('键位绑定 · 默认值', () => {
  it('默认键位 = 原版 DNF 默认（§3.1），与 DEFAULT_KEYMAP 一致，且每次返回新对象', () => {
    const k = defaultKeybinds();
    expect(k).toEqual(DEFAULT_KEYMAP);
    expect(validateKeybinds(k)).toEqual([]);
    expect(defaultKeybinds()).not.toBe(k);
    expect(k.jump).not.toBe(DEFAULT_KEYMAP.jump);
    expect(k.command).toEqual(['KeyZ']);
    expect(k.pet).toEqual(['KeyV']);
    expect(k.codex).toEqual(['KeyJ']);
  });
});

describe('键位绑定 · rebind', () => {
  it('绑到空闲键：替换该动作的全部键，不提示交换', () => {
    const { next, swappedWith } = rebind(defaultKeybinds(), 'jump', 'KeyB');
    expect(next.jump).toEqual(['KeyB']);
    expect(swappedWith).toBeUndefined();
    expect(validateKeybinds(next)).toEqual([]);
  });

  it('冲突时与占用该键的动作交换（原版行为）', () => {
    const { next, swappedWith } = rebind(defaultKeybinds(), 'jump', 'KeyX');
    expect(swappedWith).toBe('attack');
    expect(next.jump).toEqual(['KeyX']);
    expect(next.attack).toEqual(['KeyC']);
    expect(validateKeybinds(next)).toEqual([]);
  });

  it('交换后规则层立即按新表工作', () => {
    const { next } = rebind(defaultKeybinds(), 'skill7', 'KeyA');
    const state = createInputState();
    expect(pressCode(state, 'KeyA', next)).toBe('skill7');
    expect(pressCode(state, 'KeyQ', next)).toBe('skill1');
  });

  it('绑到已有的键 = 原样；非法键码抛错', () => {
    const k = defaultKeybinds();
    expect(rebind(k, 'attack', 'KeyX').next).toEqual(k);
    expect(() => rebind(k, 'attack', 'F13')).toThrow();
  });
});

describe('键位绑定 · validate', () => {
  it('报出：空动作、重复键、非法键码、未知动作', () => {
    const k = { ...defaultKeybinds(), attack: ['KeyX', 'KeyC', 'nope!'], bogus: ['KeyB'] } as unknown as Record<Action, readonly string[]>;
    const errors = validateKeybinds(k);
    // jump 在 attack 之后：它的 KeyC 被报为与 attack 重复
    expect(errors.some((e) => e.includes('jump') && e.includes('KeyC') && e.includes('attack'))).toBe(true);
    expect(errors.some((e) => e.includes('attack') && e.includes('非法键码'))).toBe(true);
    expect(errors.some((e) => e.includes('bogus'))).toBe(true);
    expect(validateKeybinds({ ...defaultKeybinds(), jump: [] })).toEqual(['jump: 至少需要 1 个键']);
  });

  it('合法键码集合', () => {
    for (const code of ['KeyA', 'Digit0', 'ArrowUp', 'Space', 'Escape', 'Enter', 'NumpadEnter', 'Numpad0', 'ShiftLeft', 'ShiftRight', 'ControlLeft', 'AltRight', 'Backquote', 'Tab', 'Minus', 'Equal', 'virtual:touch:jump']) {
      const { next } = rebind(defaultKeybinds(), 'pet', code);
      expect(next.pet).toEqual([code]);
    }
  });
});

describe('键位绑定 · normalize（读档）', () => {
  it('undefined / 垃圾输入 → 默认键位', () => {
    expect(normalizeKeybinds(undefined)).toEqual(DEFAULT_KEYMAP);
    expect(normalizeKeybinds('x')).toEqual(DEFAULT_KEYMAP);
    expect(normalizeKeybinds([])).toEqual(DEFAULT_KEYMAP);
  });

  it('保留合法自定义、丢弃非法键码与未知字段、重复键保留第一个、缺失动作补默认', () => {
    const dirty = {
      jump: ['KeyB', 42, 'F13'],
      attack: ['KeyX', 'KeyB'],
      left: ['Delete'],
      bogus: ['KeyQ'],
      pet: ['virtual:pad:pet'],
    };
    const k = normalizeKeybinds(dirty);
    // attack 在 ACTIONS 里先于 jump：attack 拿到 KeyB，jump 的 KeyB 是重复 → 丢弃 → jump 为空 → 补默认 KeyC
    expect(k.attack).toEqual(['KeyX', 'KeyB']);
    expect(k.jump).toEqual(['KeyC']);
    expect(k.left).toEqual(['ArrowLeft']);
    expect(k.pet).toEqual(['virtual:pad:pet']);
    expect('bogus' in k).toBe(false);
    expect(validateKeybinds(k)).toEqual([]);
    expect(actionForCode(k, 'KeyB')).toBe('attack');
  });

  it('旧版默认 WASD + 数字键存档自动平滑升级到端游方向键 + A-H / Q-Y', () => {
    const legacy = {
      left: ['KeyA'],
      right: ['KeyD'],
      up: ['KeyW'],
      down: ['KeyS'],
      attack: ['KeyX'],
      jump: ['KeyC'],
      recover: ['Space'],
      skill1: ['Digit1'],
      skill2: ['Digit2'],
      skill3: ['Digit3'],
      skill4: ['Digit4'],
      skill5: ['Digit5'],
      skill6: ['Digit6'],
      skill7: ['Digit7'],
      skill8: ['Digit8'],
      skill9: ['Digit9'],
      skill10: ['Digit0'],
      skill11: ['Minus'],
      skill12: ['Equal'],
      command: ['KeyZ'],
      pet: ['KeyV'],
      inventory: ['KeyI'],
      skillPanel: ['KeyK'],
      map: ['KeyM'],
      codex: ['KeyJ'],
      pause: ['Escape'],
      confirm: ['Enter', 'NumpadEnter'],
    };
    const migrated = normalizeKeybinds(legacy);
    expect(migrated).toEqual(DEFAULT_KEYMAP);
  });

  it('自定义键抢了别人的默认键且对方缺失：对方补默认并与占用者交换，仍无重复', () => {
    const k = normalizeKeybinds({ attack: ['KeyI'] });
    expect(k.inventory).toEqual(['KeyI']);
    expect(k.attack).toEqual(['KeyX']);
    expect(validateKeybinds(k)).toEqual([]);
  });

  it('所有键都被占时兜底不重复', () => {
    const codes = Object.values(DEFAULT_KEYMAP).flat();
    const k = normalizeKeybinds({ pet: codes });
    expect(k.pet.length).toBeGreaterThan(0);
    expect(validateKeybinds(k)).toEqual([]);
  });
});

describe('键位绑定 · keyLabel', () => {
  it('键帽文字', () => {
    expect(keyLabel('KeyA')).toBe('A');
    expect(keyLabel('ArrowLeft')).toBe('←');
    expect(keyLabel('Space')).toBe('Space');
    expect(keyLabel('Escape')).toBe('Esc');
    expect(keyLabel('NumpadEnter')).toBe('Enter');
    expect(keyLabel('Numpad1')).toBe('1');
    expect(keyLabel('Digit5')).toBe('5');
    expect(keyLabel('ShiftLeft')).toBe('Shift');
    expect(keyLabel('Backquote')).toBe('`');
    expect(keyLabel('virtual:touch:jump')).toBe('jump');
    expect(keyLabels(DEFAULT_KEYMAP, 'confirm')).toEqual(['Enter', 'Enter']);
  });
});

describe('存档接线点', () => {
  it('defaultCharacterKeybinds / normalizeCharacterKeybinds', () => {
    const d = defaultCharacterKeybinds('swordmaster', ['sm_basic_1']);
    expect(d.characterId).toBe('swordmaster');
    expect(d.slots).toEqual(['sm_basic_1', ...new Array<null>(SLOT_COUNT - 1).fill(null)]);
    expect(validateKeybinds(d.keybinds)).toEqual([]);
    const n = normalizeCharacterKeybinds({ characterId: 'berserker', keybinds: { jump: ['KeyB'] }, slots: ['b1', 7, null] });
    expect(n.characterId).toBe('berserker');
    expect(n.keybinds.jump).toEqual(['KeyB']);
    expect(n.slots).toHaveLength(SLOT_COUNT);
    expect(n.slots.slice(0, 3)).toEqual(['b1', null, null]);
    expect(normalizeCharacterKeybinds(null).slots).toHaveLength(SLOT_COUNT);
  });
});
