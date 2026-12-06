import { describe, expect, it } from 'vitest';
import {
  AMPLIFY_MAX,
  AMPLIFY_RED_VALUE,
  MATERIAL_MAODUN,
  TWIST_COST_GOLD,
  amplifyCost,
  amplifyFailureRule,
  amplifyIgnoreAtk,
  amplifyRedValue,
  amplifySuccessRate,
  assignRedStat,
  canHaveRedStat,
  previewAmplify,
  tryAmplify,
  twistRedStat,
} from '../amplify';
import { createInstance, withInstance } from '../registry';
import { ENHANCE_TEST_ITEM, ENHANCE_TEST_RING, ITEMS, MATERIAL_ITEM, TITLE_ITEM, rigged, tracingRng } from './helpers';

/**
 * 增幅 · formulas.md §4 逐条钉死：
 * §4.1 规则（55 级以上紫 / 粉、扭曲书 1359W、失败规则）、§4.2 红字数值表（※ 60 粉基准）、§4.3 成功率与强化表相同。
 */

const pink60 = ENHANCE_TEST_ITEM;
const wallet = (maodun: number, gold: number) => ({ gold, materials: { [MATERIAL_MAODUN]: maodun } });

describe('增幅 §4.2 红字数值表', () => {
  it('+0 = 6、+1~+9 = 7,8,9,10,12,14,16,19,23、+10 = 28（60 粉 29 / 65 粉 30 取 ※ 28）、+15 = 87', () => {
    expect(AMPLIFY_RED_VALUE.slice(0, 11)).toEqual([6, 7, 8, 9, 10, 12, 14, 16, 19, 23, 28]);
    expect(AMPLIFY_RED_VALUE[15]).toBe(87);
    expect(AMPLIFY_RED_VALUE).toHaveLength(AMPLIFY_MAX + 1);
  });

  it('神器 1.0，稀有 ×0.8（※ 设计值），取整至少 1', () => {
    expect(amplifyRedValue(10, 'pink')).toBe(28);
    expect(amplifyRedValue(10, 'purple')).toBe(Math.round(28 * 0.8));
    expect(amplifyRedValue(0, 'purple')).toBe(Math.round(6 * 0.8));
    expect(amplifyRedValue(1, 'ss')).toBe(7);
    expect(amplifyRedValue(-3, 'pink')).toBe(6);
    expect(amplifyRedValue(99, 'pink')).toBe(87);
  });

  it('无视防御与强化同表（§4.1）', () => {
    expect(amplifyIgnoreAtk(12)).toBe(232);
    expect(amplifyIgnoreAtk(0)).toBe(0);
  });
});

describe('增幅 §4.3 成功率', () => {
  it('+1~+4 必成；之后与强化表相同', () => {
    expect([1, 2, 3, 4].map(amplifySuccessRate)).toEqual([100, 100, 100, 100]);
    expect(amplifySuccessRate(5)).toBe(90);
    expect(amplifySuccessRate(8)).toBe(62.1);
    expect(amplifySuccessRate(12)).toBe(28);
  });
});

describe('增幅 §4.1 失败规则', () => {
  it('+5~+7 降 1 级；+8~+10 归 0；+11 以上碎', () => {
    expect(amplifyFailureRule(4)).toBe('keep');
    expect(amplifyFailureRule(5)).toBe('drop');
    expect(amplifyFailureRule(7)).toBe('drop');
    expect(amplifyFailureRule(8)).toBe('reset');
    expect(amplifyFailureRule(10)).toBe('reset');
    expect(amplifyFailureRule(11)).toBe('break');
  });
});

describe('红字资格', () => {
  it('55 级以上紫色 / 粉色装备；蓝 / 史诗 / 称号 / 材料不行', () => {
    expect(canHaveRedStat(pink60)).toBe(true); // 粉 60
    expect(canHaveRedStat(ITEMS[2]!)).toBe(true); // 紫 55
    expect(canHaveRedStat(ITEMS[3]!)).toBe(false); // 紫 50
    expect(canHaveRedStat(ENHANCE_TEST_RING)).toBe(false); // 蓝 60
    expect(canHaveRedStat(TITLE_ITEM)).toBe(false); // 称号（紫 60）
    expect(canHaveRedStat(MATERIAL_ITEM)).toBe(false); // 材料
  });
});

describe('赋予 / 扭曲红字', () => {
  it('赋予红字：记录属性类型、增幅等级归 0；已强化装备拒绝', () => {
    const inst = createInstance(pink60, 'w1');
    const red = assignRedStat(inst, pink60, 'int');
    expect(red.redStat).toBe('int');
    expect(red.amplify).toBe(0);
    expect(() => assignRedStat(createInstance(pink60, 'w1', { enhance: 3 }), pink60, 'int')).toThrow();
    expect(() => assignRedStat(createInstance(ENHANCE_TEST_RING, 'r'), ENHANCE_TEST_RING, 'int')).toThrow('不能带红字');
  });

  it('扭曲书：改属性类型、保留增幅等级、收 1359W 金币', () => {
    const inst = createInstance(pink60, 'w1', { redStat: 'str', amplify: 7 });
    const r = twistRedStat(inst, pink60, wallet(0, TWIST_COST_GOLD), 'vit');
    expect(r.ok).toBe(true);
    expect(r.gold).toBe(13_590_000);
    expect(r.instance).toMatchObject({ redStat: 'vit', amplify: 7 });
  });

  it('扭曲书：无红字 / 同属性 / 金币不足 → 拒绝且不扣费', () => {
    expect(twistRedStat(createInstance(pink60, 'w'), pink60, wallet(0, 1e8), 'str').reason).toContain('没有红字');
    expect(twistRedStat(createInstance(pink60, 'w', { redStat: 'str' }), pink60, wallet(0, 1e8), 'str').reason).toContain('已相同');
    const poor = twistRedStat(createInstance(pink60, 'w', { redStat: 'str' }), pink60, wallet(0, 100), 'int');
    expect(poor.ok).toBe(false);
    expect(poor.gold).toBe(0);
  });
});

describe('增幅费用', () => {
  it('矛盾的结晶体 = 目标等级 N；金币沿用强化公式 ※', () => {
    expect(amplifyCost(pink60, 5)).toEqual({ maodun: 5, gold: 3_000_000 });
  });
});

describe('previewAmplify / tryAmplify', () => {
  it('没有红字 → 拒绝', () => {
    const p = previewAmplify(createInstance(pink60, 'w'), pink60, wallet(99, 1e9));
    expect(p.ok).toBe(false);
    expect(p.reason).toContain('没有红字');
  });

  it('预览：红字前后值、无视前后值、成功率与失败规则', () => {
    const inst = createInstance(pink60, 'w', { redStat: 'str', amplify: 9 });
    const p = previewAmplify(inst, pink60, wallet(10, 1e9));
    expect(p.ok).toBe(true);
    expect(p.target).toBe(10);
    expect(p.redNow).toBe(23);
    expect(p.redNext).toBe(28);
    expect(p.ignoreNow).toBe(116);
    expect(p.ignoreNext).toBe(146);
    expect(p.rate).toBe(41.4);
    expect(p.failure).toBe('reset');
    expect(p.cost.maodun).toBe(10);
  });

  it('成功：增幅 +1', () => {
    const inst = createInstance(pink60, 'w', { redStat: 'str', amplify: 0 });
    const { rng, seen } = tracingRng([true]);
    const r = tryAmplify(inst, pink60, wallet(1, 1e9), rng);
    expect(seen).toEqual([1]);
    expect(r.outcome).toBe('success');
    expect(r.instance?.amplify).toBe(1);
    expect(r.spent.maodun).toBe(1);
  });

  it('失败 +5~+7：降 1 级', () => {
    const inst = createInstance(pink60, 'w', { redStat: 'str', amplify: 5 });
    const r = tryAmplify(inst, pink60, wallet(6, 1e9), rigged(false));
    expect(r.outcome).toBe('drop');
    expect(r.instance?.amplify).toBe(4);
  });

  it('失败 +8~+10：归 0（红字属性保留，数值回到 +0 的 6）', () => {
    const inst = createInstance(pink60, 'w', { redStat: 'str', amplify: 8 });
    const r = tryAmplify(inst, pink60, wallet(9, 1e9), rigged(false));
    expect(r.outcome).toBe('reset');
    expect(r.instance).toMatchObject({ amplify: 0, redStat: 'str' });
    expect(amplifyRedValue(r.instance!.amplify, 'pink')).toBe(6);
  });

  it('失败 +11 以上：破碎', () => {
    const inst = createInstance(pink60, 'w', { redStat: 'str', amplify: 11 });
    const r = tryAmplify(inst, pink60, wallet(12, 1e9), rigged(false));
    expect(r.outcome).toBe('break');
    expect(r.instance).toBeUndefined();
  });

  it('到 +15 上限拒绝；材料不足拒绝', () => {
    const maxed = createInstance(pink60, 'w', { redStat: 'str', amplify: AMPLIFY_MAX });
    expect(previewAmplify(maxed, pink60, wallet(99, 1e9)).reason).toContain('上限');
    expect(previewAmplify(createInstance(pink60, 'w', { redStat: 'str' }), pink60, wallet(0, 1e9)).reason).toContain('矛盾的结晶体不足');
  });

  it('withInstance 把红字属性清掉后不能再增幅', () => {
    const inst = withInstance(createInstance(pink60, 'w', { redStat: 'str', amplify: 3 }), { redStat: undefined });
    expect(inst.redStat).toBeUndefined();
    expect(previewAmplify(inst, pink60, wallet(9, 1e9)).ok).toBe(false);
  });
});
