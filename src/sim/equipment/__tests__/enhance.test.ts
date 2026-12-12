import { describe, expect, it } from 'vitest';
import { createInstance } from '../registry';
import {
  ENHANCE_GOLD_SCALE,
  ENHANCE_IGNORE_ATK,
  ENHANCE_KEEP_TARGET_MAX,
  ENHANCE_MAX,
  ENHANCE_SUCCESS_RATE,
  enhanceCost,
  enhanceFailureRule,
  enhanceIgnoreAtk,
  enhanceSuccessRate,
  MATERIAL_LUYAN,
  MATERIAL_GUARD,
  MATERIAL_LUCK,
  previewEnhance,
  tryEnhance,
} from '../enhance';
import { EQUIPMENT_REGISTRY } from '../../../data/equipment';
import { ENHANCE_TEST_ITEM, ENHANCE_TEST_RING, ITEMS, REGISTRY, rigged, tracingRng } from './helpers';

/**
 * 强化 · formulas.md §3 逐条钉死：
 * 成功率固定 50%（用户 2026-12-11 定，与增幅同口径；原版 §3.1 逐级表不采用）、
 * 失败规则：冲 +7 及以下为 keep（不掉级），冲 +8 起为 drop（只降 1 级，永不归 0 / 破碎；原版 §3.2 不采用）、
 * §3.3 无视表（※，+12 = 232 与 §7 一致）、§3.4 费用（炉岩碳 = 目标等级 N；金币 ※ 公式 × ENHANCE_GOLD_SCALE）。
 */

const pink60 = ENHANCE_TEST_ITEM;
const wallet = (luyan: number, gold: number) => ({ gold, materials: { [MATERIAL_LUYAN]: luyan } });

describe('强化成功率（用户 2026-12-11 定：固定 50%）', () => {
  it('常量 ENHANCE_SUCCESS_RATE 固定为 50', () => {
    expect(ENHANCE_SUCCESS_RATE).toBe(50);
  });

  it('enhanceSuccessRate(1..26) 均为 50，与目标等级无关', () => {
    for (let t = 1; t <= ENHANCE_MAX + 1; t++) expect(enhanceSuccessRate(t), `target ${t}`).toBe(50);
  });
});

describe('强化 §3.3 无视防御攻击力', () => {
  it('※ 表（0..25）：+1 6 / +7 72 / +10 146 / +12 232（§7）/ +15 456 / +20 906 / +25 1356（超上限夹）', () => {
    expect(ENHANCE_MAX).toBe(25);
    expect(ENHANCE_IGNORE_ATK).toHaveLength(ENHANCE_MAX + 1);
    expect(enhanceIgnoreAtk(0)).toBe(0);
    expect(enhanceIgnoreAtk(1)).toBe(6);
    expect(enhanceIgnoreAtk(7)).toBe(72);
    expect(enhanceIgnoreAtk(10)).toBe(146);
    expect(enhanceIgnoreAtk(12)).toBe(232);
    expect(enhanceIgnoreAtk(15)).toBe(456);
    expect(enhanceIgnoreAtk(20)).toBe(906);
    expect(enhanceIgnoreAtk(25)).toBe(1356);
    expect(enhanceIgnoreAtk(26)).toBe(1356);
    expect(ENHANCE_IGNORE_ATK.slice(15)).toEqual([456, 546, 636, 726, 816, 906, 996, 1086, 1176, 1266, 1356]);
  });

  it('※ 表逐级单调递增（+16~+25 按 +15 增量每级 +90 线性外推，增量不小于上一级）', () => {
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
  it('冲 +7 及以下为 keep（不掉级），冲 +8~+26 为 drop（只降 1 级）：原版 §3.2 的归 0 / 破碎不采用', () => {
    expect(ENHANCE_KEEP_TARGET_MAX).toBe(7);
    for (let target = 1; target <= 7; target++) expect(enhanceFailureRule(target), `target ${target}`).toBe('keep');
    for (let target = 8; target <= ENHANCE_MAX + 1; target++) expect(enhanceFailureRule(target), `target ${target}`).toBe('drop');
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

  it('到上限 +25 后不能再强化（+24 仍可强化到 +25）', () => {
    const prev = previewEnhance(createInstance(pink60, 'w1', { enhance: ENHANCE_MAX - 1 }), pink60, wallet(999, 999_999_999));
    expect(prev.ok).toBe(true);
    expect(prev.target).toBe(25);
    expect(prev.ignoreNext).toBe(1356);
    const maxed = previewEnhance(createInstance(pink60, 'w1', { enhance: ENHANCE_MAX }), pink60, wallet(999, 999_999_999));
    expect(maxed.ok).toBe(false);
    expect(maxed.reason).toContain(`+${ENHANCE_MAX}`);
  });

  it('材料 / 金币不足分别给出原因', () => {
    expect(previewEnhance(createInstance(pink60, 'w1'), pink60, wallet(0, 999_999_999)).reason).toContain('炉岩碳不足');
    expect(previewEnhance(createInstance(pink60, 'w1'), pink60, wallet(10, 0)).reason).toContain('金币不足');
  });

  it('预览给出目标等级、成功率、无视前后值与失败规则', () => {
    const p = previewEnhance(createInstance(pink60, 'w1', { enhance: 11 }), pink60, wallet(12, 999_999_999));
    expect(p.ok).toBe(true);
    expect(p.target).toBe(12);
    expect(p.rate).toBe(50);
    expect(p.ignoreNow).toBe(184);
    expect(p.ignoreNext).toBe(232);
    expect(p.failure).toBe('drop');
    // 60 × 2.0 × 144 × 1000 × ENHANCE_GOLD_SCALE（÷ 100）
    expect(p.cost).toEqual({ luyan: 12, gold: 172_800 });
  });
});

describe('tryEnhance 结算', () => {
  it('保护券拦截掉级，幸运符提高成功率，充满后免辅助消耗且不掷骰', () => {
    const inst = createInstance(pink60, 'w1', { enhance: 19, enhanceCharge: 90 });
    const aids = { lucky: true, protect: true };
    const w = { gold: 1_000_000, materials: { [MATERIAL_LUYAN]: 40, [MATERIAL_GUARD]: 1, [MATERIAL_LUCK]: 1 } };
    const { rng, seen } = tracingRng([false]);
    const failed = tryEnhance(inst, pink60, w, rng, aids);
    expect(failed.instance).toMatchObject({ enhance: 19, enhanceCharge: 100 });
    expect(failed.spent).toMatchObject({ guard: 1, lucky: 1 });
    const success = tryEnhance(failed.instance, pink60, wallet(20, 1_000_000), rng, aids);
    expect(seen).toEqual([0.55]);
    expect(success.preview.rate).toBe(100);
    expect(success.instance.enhance).toBe(20);
    expect(success.instance.enhanceCharge ?? 0).toBe(0);
    expect(success.spent).toEqual({ luyan: 20, gold: 480_000 });
  });

  it('缺少勾选的材料不扣费，低级失败不浪费保护券，掉级后充能保留', () => {
    const w = wallet(20, 1_000_000);
    const inst = createInstance(pink60, 'w', { enhance: 12, enhanceCharge: 15 });
    for (const options of [{ lucky: true }, { protect: true }]) {
      const rejected = tryEnhance(inst, pink60, w, rigged(true), options);
      expect(rejected.outcome).toBe('rejected');
      expect(rejected.spent).toEqual({ gold: 0, luyan: 0 });
    }
    expect(tryEnhance(inst, pink60, w, rigged(false)).instance).toMatchObject({ enhance: 11, enhanceCharge: 30 });
    const low = tryEnhance(createInstance(pink60, 'low'), pink60, w, rigged(false), { protect: true });
    expect(low.outcome).toBe('keep');
    expect(low.spent.guard).toBeUndefined();
  });

  it('成功：等级 +1，扣材料与金币，实例其它字段不变', () => {
    const inst = createInstance(pink60, 'w1', { enhance: 11, enchantId: 'x' });
    const { rng, seen } = tracingRng([true]);
    const r = tryEnhance(inst, pink60, wallet(12, 100_000_000), rng);
    expect(seen).toEqual([0.5]);
    expect(r.outcome).toBe('success');
    expect(r.instance).toMatchObject({ uid: 'w1', enhance: 12, enchantId: 'x' });
    expect(r.spent).toEqual({ luyan: 12, gold: 172_800 });
    expect(inst.enhance).toBe(11);
  });

  it('冲 +1 失败保留等级，增加充能并扣材料', () => {
    const inst = createInstance(pink60, 'w1');
    const r = tryEnhance(inst, pink60, wallet(1, 100_000_000), rigged(false));
    expect(r.outcome).toBe('keep');
    expect(r.instance.enhanceCharge).toBe(15);
    expect(r.instance.enhance).toBe(0);
    expect(r.spent.luyan).toBe(1);
  });

  it('冲 +7 失败保留等级，增加充能并扣材料', () => {
    const inst = createInstance(pink60, 'w1', { enhance: 6 });
    const r = tryEnhance(inst, pink60, wallet(7, 100_000_000), rigged(false));
    expect(r.outcome).toBe('keep');
    expect(r.instance.enhanceCharge).toBe(15);
    expect(r.instance.enhance).toBe(6);
    expect(r.spent.luyan).toBe(7);
  });

  it('冲 +8 失败（当前 +7，drop 边界）：只降到 +6，材料照扣', () => {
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

  it('被拒绝：不扣费、不掷骰、返回原实例', () => {
    const inst = createInstance(pink60, 'w1');
    const r = tryEnhance(inst, pink60, wallet(0, 0), rigged(true));
    expect(r.outcome).toBe('rejected');
    expect(r.instance).toBe(inst);
    expect(r.spent).toEqual({ luyan: 0, gold: 0 });
  });

  it('固定 50%：rng 收到 0.5，按 chance 结果结算', () => {
    const ok = tracingRng([true]);
    const rOk = tryEnhance(createInstance(pink60, 'w1'), pink60, wallet(1, 100_000_000), ok.rng);
    expect(ok.seen).toEqual([0.5]);
    expect(rOk.outcome).toBe('success');
    expect(rOk.instance.enhance).toBe(1);

    const failKeep = tracingRng([false]);
    const instLow = createInstance(pink60, 'w1', { enhance: 2 });
    const rKeep = tryEnhance(instLow, pink60, wallet(3, 100_000_000), failKeep.rng);
    expect(failKeep.seen).toEqual([0.5]);
    expect(rKeep.outcome).toBe('keep');
    expect(rKeep.instance.enhanceCharge).toBe(15);
    expect(rKeep.instance.enhance).toBe(2);

    const failDrop = tracingRng([false]);
    const rDrop = tryEnhance(createInstance(pink60, 'w1', { enhance: 7 }), pink60, wallet(8, 100_000_000), failDrop.rng);
    expect(failDrop.seen).toEqual([0.5]);
    expect(rDrop.outcome).toBe('drop');
    expect(rDrop.instance.enhance).toBe(6);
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
