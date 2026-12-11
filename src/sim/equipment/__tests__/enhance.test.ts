import { describe, expect, it } from 'vitest';
import { createInstance } from '../registry';
import {
  ENHANCE_IGNORE_ATK,
  ENHANCE_MAX,
  ENHANCE_SUCCESS_RATE,
  ENHANCE_GOLD_SCALE,
  enhanceCost,
  enhanceFailureRule,
  enhanceIgnoreAtk,
  enhanceSuccessRate,
  MATERIAL_LUYAN,
  previewEnhance,
  tryEnhance,
} from '../enhance';
import { EQUIPMENT_REGISTRY } from '../../../data/equipment';
import { ENHANCE_TEST_ITEM, ENHANCE_TEST_RING, ITEMS, REGISTRY, rigged, tracingRng } from './helpers';

/**
 * 强化 · formulas.md §3 逐条钉死：
 * §3.1 成功率表（S21 高）、§3.2 失败规则、§3.3 无视表（※，+12 = 232 与 §7 一致）、§3.4 费用（炉岩碳 = 目标等级 N；金币 ※ 公式）。
 */

const pink60 = ENHANCE_TEST_ITEM;
const wallet = (luyan: number, gold: number) => ({ gold, materials: { [MATERIAL_LUYAN]: luyan } });

describe('强化 §3.1 成功率表', () => {
  it('+1~+3 必成，之后逐级下降，数值与 formulas §3.1 一致', () => {
    expect([1, 2, 3].map(enhanceSuccessRate)).toEqual([100, 100, 100]);
    expect(enhanceSuccessRate(4)).toBe(95);
    expect(enhanceSuccessRate(5)).toBe(90);
    expect(enhanceSuccessRate(6)).toBe(80);
    expect(enhanceSuccessRate(7)).toBe(75);
    expect(enhanceSuccessRate(8)).toBe(62.1);
    expect(enhanceSuccessRate(9)).toBe(53.7);
    expect(enhanceSuccessRate(10)).toBe(41.4);
    expect(enhanceSuccessRate(11)).toBe(33.9);
    expect(enhanceSuccessRate(12)).toBe(28);
    expect(enhanceSuccessRate(13)).toBe(20.7);
    expect(enhanceSuccessRate(14)).toBe(17.3);
    expect(enhanceSuccessRate(15)).toBe(13.6);
    expect(enhanceSuccessRate(16)).toBe(0);
  });

  it('表覆盖 +1..+15 且单调不增', () => {
    for (let t = 1; t <= ENHANCE_MAX; t++) expect(ENHANCE_SUCCESS_RATE[t]).toBeGreaterThan(0);
    for (let t = 2; t <= ENHANCE_MAX; t++) expect(ENHANCE_SUCCESS_RATE[t]!).toBeLessThanOrEqual(ENHANCE_SUCCESS_RATE[t - 1]!);
  });
});

describe('强化 §3.3 无视防御攻击力', () => {
  it('※ 表：+1 6 / +7 72 / +10 146 / +12 232（§7「无视（+12 强化）232」）/ +15 456', () => {
    expect(enhanceIgnoreAtk(0)).toBe(0);
    expect(enhanceIgnoreAtk(1)).toBe(6);
    expect(enhanceIgnoreAtk(7)).toBe(72);
    expect(enhanceIgnoreAtk(10)).toBe(146);
    expect(enhanceIgnoreAtk(12)).toBe(232);
    expect(enhanceIgnoreAtk(15)).toBe(456);
  });

  it('※ 表逐级单调递增（文档「+10 以上增量约为上一级的 70%」与 ※ 表本身不一致，按表实现；见 docs/api/equipment.md §9）', () => {
    for (let lvl = 2; lvl <= ENHANCE_MAX; lvl++) {
      const prev = ENHANCE_IGNORE_ATK[lvl - 1]! - ENHANCE_IGNORE_ATK[lvl - 2]!;
      const cur = ENHANCE_IGNORE_ATK[lvl]! - ENHANCE_IGNORE_ATK[lvl - 1]!;
      expect(cur).toBeGreaterThanOrEqual(prev);
    }
  });
});

describe('强化 §3.4 费用', () => {
  it('炉岩碳 = 目标等级 N；金币 = 等级 × 稀有度系数 × N² × 1000 × ENHANCE_GOLD_SCALE（用户 2026-12-11 定 ÷ 100）', () => {
    expect(ENHANCE_GOLD_SCALE).toBe(0.01);
    expect(enhanceCost(pink60, 5)).toEqual({ luyan: 5, gold: 30_000 });
    expect(enhanceCost(ITEMS[2]!, 1)).toEqual({ luyan: 1, gold: 825 });
  });

  it('到 +10 累计炉岩碳 55 个（§3.4）', () => {
    let total = 0;
    for (let t = 1; t <= 10; t++) total += enhanceCost(pink60, t).luyan;
    expect(total).toBe(55);
  });
});

describe('强化失败规则（用户 2026-12-11 定）', () => {
  it('恒为 drop（只降 1 级）：原版 §3.2 的「不变 / 归 0 / 破碎」分段不采用', () => {
    for (let target = 1; target <= ENHANCE_MAX + 1; target++) expect(enhanceFailureRule(target)).toBe('drop');
  });
});

describe('previewEnhance 拒绝条件', () => {
  it('首饰不能强化（只能增幅）', () => {
    const p = previewEnhance(createInstance(ENHANCE_TEST_RING, 'r1'), ENHANCE_TEST_RING, wallet(999, 999_999_999));
    expect(p.ok).toBe(false);
    expect(p.reason).toContain('不能强化');
  });

  it('红字装备只能增幅', () => {
    expect(previewEnhance(createInstance(pink60, 'w1', { redStat: 'str', amplify: 0 }), pink60, wallet(999, 999_999_999)).reason).toContain('克伦特');
  });

  it('到上限 +15 后不能再强化', () => {
    expect(previewEnhance(createInstance(pink60, 'w1', { enhance: ENHANCE_MAX }), pink60, wallet(999, 999_999_999)).reason).toContain('上限');
  });

  it('材料 / 金币不足分别给出原因', () => {
    expect(previewEnhance(createInstance(pink60, 'w1'), pink60, wallet(0, 999_999_999)).reason).toContain('炉岩碳不足');
    expect(previewEnhance(createInstance(pink60, 'w1'), pink60, wallet(10, 0)).reason).toContain('金币不足');
  });

  it('预览给出目标等级、成功率、无视前后值与失败规则', () => {
    const p = previewEnhance(createInstance(pink60, 'w1', { enhance: 11 }), pink60, wallet(12, 999_999_999));
    expect(p.ok).toBe(true);
    expect(p.target).toBe(12);
    expect(p.rate).toBe(28);
    expect(p.ignoreNow).toBe(184);
    expect(p.ignoreNext).toBe(232);
    expect(p.failure).toBe('drop');
    // 60 × 2.0 × 144 × 1000 × ENHANCE_GOLD_SCALE（÷ 100）
    expect(p.cost).toEqual({ luyan: 12, gold: 172_800 });
  });
});

describe('tryEnhance 结算', () => {
  it('成功：等级 +1，扣材料与金币，实例其它字段不变', () => {
    const inst = createInstance(pink60, 'w1', { enhance: 11, enchantId: 'x' });
    const { rng, seen } = tracingRng([true]);
    const r = tryEnhance(inst, pink60, wallet(12, 100_000_000), rng);
    expect(seen).toEqual([0.28]);
    expect(r.outcome).toBe('success');
    expect(r.instance).toMatchObject({ uid: 'w1', enhance: 12, enchantId: 'x' });
    expect(r.spent).toEqual({ luyan: 12, gold: 172_800 });
    expect(inst.enhance).toBe(11);
  });

  it('冲 +8 失败（当前 +7，原「不变」档）：只降到 +6，材料照扣', () => {
    const r = tryEnhance(createInstance(pink60, 'w1', { enhance: 7 }), pink60, wallet(8, 100_000_000), rigged(false));
    expect(r.outcome).toBe('drop');
    expect(r.instance.enhance).toBe(6);
    expect(r.spent.luyan).toBe(8);
  });

  it('冲 +10 失败（当前 +9，原「归 0」档）：只降到 +8，不归 0', () => {
    const r = tryEnhance(createInstance(pink60, 'w1', { enhance: 9 }), pink60, wallet(10, 100_000_000), rigged(false));
    expect(r.outcome).toBe('drop');
    expect(r.instance.enhance).toBe(8);
  });

  it('冲 +13 失败（当前 +12，原「破碎」档）：只降到 +11，instance 永远有值，材料照扣', () => {
    const r = tryEnhance(createInstance(pink60, 'w1', { enhance: 12 }), pink60, wallet(13, 100_000_000), rigged(false));
    expect(r.outcome).toBe('drop');
    expect(r.instance.enhance).toBe(11);
    expect(r.instance.uid).toBe('w1');
    expect(r.spent.luyan).toBe(13);
  });

  it('冲 +1 失败（当前 +0）：仍是 +0，不会出现负数', () => {
    const r = tryEnhance(createInstance(pink60, 'w1'), pink60, wallet(1, 100_000_000), rigged(false));
    expect(r.outcome).toBe('drop');
    expect(r.instance.enhance).toBe(0);
    expect(r.instance.uid).toBe('w1');
  });

  it('被拒绝：不扣费、不掷骰、返回原实例', () => {
    const inst = createInstance(pink60, 'w1');
    const r = tryEnhance(inst, pink60, wallet(0, 0), rigged(true));
    expect(r.outcome).toBe('rejected');
    expect(r.instance).toBe(inst);
    expect(r.spent).toEqual({ luyan: 0, gold: 0 });
  });

  it('+1~+3 必成：成功率 1.0，按 p >= 1 结算即成功', () => {
    const { rng, seen } = tracingRng([false]);
    const r = tryEnhance(createInstance(pink60, 'w1'), pink60, wallet(1, 100_000_000), { ...rng, chance: (p) => { seen.push(p); return p >= 1; } });
    expect(seen).toEqual([1]);
    expect(r.outcome).toBe('success');
  });

  it('真实数据表：60 级紫克莱尔之颤光剑 +10 → 无视 146', () => {
    const def = EQUIPMENT_REGISTRY.items.get('wp_kelaier')!;
    const p = previewEnhance(createInstance(def, 'w', { enhance: 10 }), def, wallet(11, 1e9));
    expect(p.ok).toBe(true);
    expect(p.ignoreNow).toBe(146);
    expect(p.ignoreNext).toBe(184);
  });
});

describe('registry 基础', () => {
  it('REGISTRY 夹具可取回测试物品', () => {
    expect(REGISTRY.items.get('t_weapon_pink60')?.rarity).toBe('pink');
  });
});
