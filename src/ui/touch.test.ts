import { describe, expect, it } from 'vitest';
import { TOUCH_SKILL_ACTIONS, touchSkillLabel, touchSkillLabels } from './touch';

describe('touch · 触屏技能虚拟键（快捷栏 2 + 指令槽）', () => {
  it('键面 = 技能名前 2 字（去掉间隔号 / 空白），空名回退序号', () => {
    expect(touchSkillLabel('破空拔刀斩')).toBe('破空');
    expect(touchSkillLabel('幻影·剑舞')).toBe('幻影');
    expect(touchSkillLabel('银光 落刃')).toBe('银光');
    expect(touchSkillLabel('')).toBe('技7');
  });

  it('按技能栏生成键面与空槽：槽 7–13 ↔ skill7–12 + command（与 HUD 上行同一批技能）', () => {
    const slots: (string | null)[] = new Array(14).fill(null);
    slots[7] = 'a';
    slots[8] = 'b';
    slots[13] = 'c';
    const result = touchSkillLabels(slots, (id) => ({ a: '银光落刃', b: '幻影剑舞', c: '破空拔刀斩' })[id]);
    expect(result.labels).toEqual({ skill7: '银光', skill8: '幻影', command: '破空' });
    expect(result.empty).toEqual({ skill9: true, skill10: true, skill11: true, skill12: true });
    expect(TOUCH_SKILL_ACTIONS).toEqual(['skill7', 'skill8', 'skill9', 'skill10', 'skill11', 'skill12', 'command']);
  });

  it('技能栏为空：全部回退序号键面并标空', () => {
    const result = touchSkillLabels([], () => undefined);
    expect(Object.keys(result.labels)).toHaveLength(0);
    expect(Object.keys(result.empty)).toHaveLength(7);
  });
});
