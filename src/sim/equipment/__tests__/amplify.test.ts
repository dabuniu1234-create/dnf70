import { describe, expect, it } from 'vitest';
import {
  AMPLIFY_KEEP_TARGET_MAX,
  AMPLIFY_MAX,
  AMPLIFY_RED_VALUE,
  AMPLIFY_SUCCESS_RATE,
  ASSIGN_RED_COST,
  MATERIAL_MAODUN,
  amplifyCost,
  amplifyFailureRule,
  amplifyIgnoreAtk,
  amplifyRedValue,
  amplifySuccessRate,
  canHaveRedStat,
  previewAmplify,
  tryAmplify,
  tryAssignRedStat,
} from '../amplify';
import { createInstance, withInstance } from '../registry';
import { amplifyDamageMultiplier } from '../../stats/amplify-bonus';
import { ENHANCE_TEST_ITEM, ENHANCE_TEST_RING, ITEMS, MATERIAL_ITEM, TITLE_ITEM, rigged, tracingRng } from './helpers';

/**
 * 增幅 · amplify-rework-spec §1 / §2 / §5（用户 2026-12-08 确认）+ formulas.md §4.2 红字数值表：
 * 成功率固定 50%（用户 2026-12-11 定；原为 22%，失败率 50%）、冲 +7 及以下失败不掉级（keep）、冲 +8 起失败只降 1 级（drop，永不破碎 / 归 0）、费用随目标等级递增、赋予红字收 20 万金币 + 2 矛盾；
 * 武器增幅伤害乘区各级数值（非武器增幅加防御见 loadout.test.ts）。
 */

const pink60 = ENHANCE_TEST_ITEM;
const wallet = (maodun: number, gold: number) => ({ gold, materials: { [MATERIAL_MAODUN]: maodun } });

describe('增幅 §4.2 红字数值表', () => {
  it('+0..+10 / +15 = 87 / +16..+25 每级 +17（+25 = 257，长度 26，增量单调不减）', () => {
    expect(AMPLIFY_MAX).toBe(25);
    expect(AMPLIFY_RED_VALUE.slice(0, 11)).toEqual([6, 7, 8, 9, 10, 12, 14, 16, 19, 23, 28]);
    expect(AMPLIFY_RED_VALUE[15]).toBe(87);
    expect(AMPLIFY_RED_VALUE.slice(15)).toEqual([87, 104, 121, 138, 155, 172, 189, 206, 223, 240, 257]);
    expect(AMPLIFY_RED_VALUE).toHaveLength(AMPLIFY_MAX + 1);
    for (let lvl = 2; lvl <= AMPLIFY_MAX; lvl++) {
      const prev = AMPLIFY_RED_VALUE[lvl - 1]! - AMPLIFY_RED_VALUE[lvl - 2]!;
      const cur = AMPLIFY_RED_VALUE[lvl]! - AMPLIFY_RED_VALUE[lvl - 1]!;
      expect(cur).toBeGreaterThanOrEqual(prev);
    }
  });

  it('神器 1.0，稀有 ×0.8（※ 设计值），取整至少 1（覆盖 +15 / +25 与越界夹紧）', () => {
    expect(amplifyRedValue(10, 'pink')).toBe(28);
    expect(amplifyRedValue(10, 'purple')).toBe(Math.round(28 * 0.8));
    expect(amplifyRedValue(15, 'pink')).toBe(87);
    expect(amplifyRedValue(25, 'pink')).toBe(257);
    expect(amplifyRedValue(25, 'purple')).toBe(Math.round(257 * 0.8));
    expect(amplifyRedValue(0, 'purple')).toBe(Math.round(6 * 0.8));
    expect(amplifyRedValue(1, 'ss')).toBe(7);
    expect(amplifyRedValue(-3, 'pink')).toBe(6);
    expect(amplifyRedValue(99, 'pink')).toBe(257);
  });

  it('无视防御攻击力表（§4.1：增幅的无视仍用 ENHANCE_IGNORE_ATK，上限 +25）', () => {
    expect(amplifyIgnoreAtk(12)).toBe(232);
    expect(amplifyIgnoreAtk(20)).toBe(906);
    expect(amplifyIgnoreAtk(25)).toBe(1356);
    expect(amplifyIgnoreAtk(26)).toBe(1356);
    expect(amplifyIgnoreAtk(0)).toBe(0);
  });
});

describe('增幅成功率（amplify-rework-spec §1）', () => {
  it('固定 50%（用户 2026-12-11 定；原为 22%），与目标等级无关', () => {
    expect(AMPLIFY_SUCCESS_RATE).toBe(50);
    expect([1, 2, 4, 8, 12, 15, 20, 25].map(amplifySuccessRate)).toEqual([50, 50, 50, 50, 50, 50, 50, 50]);
  });
});

describe('增幅失败规则（amplify-rework-spec §1，用户 2026-12-11 定）', () => {
  it('冲 +7 及以下为 keep（不掉级），冲 +8 起为 drop（只降 1 级）：没有归 0 / 破碎', () => {
    expect(AMPLIFY_KEEP_TARGET_MAX).toBe(7);
    for (let target = 1; target <= 7; target++) expect(amplifyFailureRule(target), `target ${target}`).toBe('keep');
    for (let target = 8; target <= AMPLIFY_MAX + 1; target++) expect(amplifyFailureRule(target), `target ${target}`).toBe('drop');
  });
});

describe('红字资格', () => {
  it('粉以上品级（粉 / 史诗）均可赋予红字且不分等级；白 / 蓝 / 紫 / 称号 / 材料不行', () => {
    expect(canHaveRedStat(pink60)).toBe(true); // 粉 60
    expect(canHaveRedStat({ ...pink60, level: 1 })).toBe(true); // 粉 1 级（不限等级）
    expect(canHaveRedStat({ ...pink60, id: 't_ss_50', rarity: 'ss', level: 50 })).toBe(true); // 史诗 50 级（如无影剑）
    expect(canHaveRedStat(ITEMS[2]!)).toBe(false); // 紫 55（低于粉）
    expect(canHaveRedStat(ITEMS[3]!)).toBe(false); // 紫 50
    expect(canHaveRedStat(ENHANCE_TEST_RING)).toBe(false); // 蓝 60
    expect(canHaveRedStat(TITLE_ITEM)).toBe(false); // 称号
    expect(canHaveRedStat(MATERIAL_ITEM)).toBe(false); // 材料
  });
});

describe('赋予红字（tryAssignRedStat：20 万金币 + 2 矛盾的结晶体）', () => {
  it('费用表：金币 200,000 + 矛盾的结晶体 2', () => {
    expect(ASSIGN_RED_COST).toEqual({ gold: 200_000, maodun: 2 });
  });

  it('正常：记录属性类型、增幅等级归 0，返回要扣的金币 / 矛盾', () => {
    const inst = createInstance(pink60, 'w1');
    const r = tryAssignRedStat(inst, pink60, wallet(10, 1e6), 'int');
    expect(r.ok).toBe(true);
    expect(r.reason).toBeUndefined();
    expect(r.instance).toMatchObject({ redStat: 'int', amplify: 0 });
    expect(r.spent).toEqual({ gold: 200_000, maodun: 2 });
    // 入参实例不被修改（不可变风格）
    expect(inst.redStat).toBeUndefined();
  });

  it('金币不足 → 拒绝（先查矛盾再查金币），不扣费、实例原样', () => {
    const inst = createInstance(pink60, 'w1');
    const r = tryAssignRedStat(inst, pink60, wallet(10, 199_999), 'str');
    expect(r.ok).toBe(false);
    expect(r.reason).toContain('金币不足');
    expect(r.reason).toContain('200,000');
    expect(r.spent).toEqual({ gold: 0, maodun: 0 });
    expect(r.instance).toBe(inst);
    // 刚好 20 万 = 够
    expect(tryAssignRedStat(inst, pink60, wallet(10, 200_000), 'str').ok).toBe(true);
  });

  it('矛盾的结晶体不足 → 拒绝（哪怕金币够），原因指向矛盾', () => {
    const inst = createInstance(pink60, 'w1');
    const r = tryAssignRedStat(inst, pink60, wallet(1, 1e8), 'vit');
    expect(r.ok).toBe(false);
    expect(r.reason).toContain('矛盾的结晶体不足');
    expect(r.spent).toEqual({ gold: 0, maodun: 0 });
    expect(tryAssignRedStat(inst, pink60, wallet(2, 1e8), 'vit').ok).toBe(true);
  });

  it('已有红字 → 拒绝（不能覆盖属性）', () => {
    const inst = createInstance(pink60, 'w1', { redStat: 'str', amplify: 7 });
    const r = tryAssignRedStat(inst, pink60, wallet(10, 1e8), 'int');
    expect(r.ok).toBe(false);
    expect(r.reason).toContain('已有红字');
    expect(r.instance).toBe(inst);
    expect(r.spent).toEqual({ gold: 0, maodun: 0 });
  });

  it('已强化装备 → 拒绝（规则层仍保留「强化过的不能再赋予红字」的守卫）', () => {
    const r = tryAssignRedStat(createInstance(pink60, 'w1', { enhance: 3 }), pink60, wallet(10, 1e8), 'int');
    expect(r.ok).toBe(false);
    expect(r.reason).toContain('已强化');
    expect(r.spent).toEqual({ gold: 0, maodun: 0 });
  });

  it('不可红字的装备（蓝 / 史诗 / 称号 / 材料 / 紫 50）→ 拒绝并说明条件', () => {
    expect(tryAssignRedStat(createInstance(ENHANCE_TEST_RING, 'r'), ENHANCE_TEST_RING, wallet(10, 1e8), 'int').reason).toContain('不能带红字');
    expect(tryAssignRedStat(createInstance(TITLE_ITEM, 't'), TITLE_ITEM, wallet(10, 1e8), 'int').ok).toBe(false);
    expect(tryAssignRedStat(createInstance(MATERIAL_ITEM, 'm'), MATERIAL_ITEM, wallet(10, 1e8), 'int').ok).toBe(false);
    expect(tryAssignRedStat(createInstance(ITEMS[3]!, 'p50'), ITEMS[3]!, wallet(10, 1e8), 'int').ok).toBe(false);
  });
});

describe('增幅费用', () => {
  it('矛盾的结晶体 = 目标等级 N；金币沿用强化公式 ※（含 ÷ 100 缩放，用户 2026-12-11 定），随目标等级递增', () => {
    expect(amplifyCost(pink60, 1)).toEqual({ maodun: 1, gold: 1_200 });
    expect(amplifyCost(pink60, 5)).toEqual({ maodun: 5, gold: 30_000 });
    expect(amplifyCost(pink60, 5).gold).toBeGreaterThan(amplifyCost(pink60, 4).gold);
    expect(amplifyCost(pink60, 15).maodun).toBe(15);
    expect(amplifyCost(pink60, 25).maodun).toBe(25);
    expect(amplifyCost(pink60, 25).gold).toBeGreaterThan(amplifyCost(pink60, 15).gold);
  });
});

describe('previewAmplify / tryAmplify', () => {
  it('没有红字 → 拒绝', () => {
    const p = previewAmplify(createInstance(pink60, 'w'), pink60, wallet(99, 1e9));
    expect(p.ok).toBe(false);
    expect(p.reason).toContain('没有红字');
  });

  it('预览：红字前后值、无视前后值、成功率固定 50%、失败规则 drop', () => {
    const inst = createInstance(pink60, 'w', { redStat: 'str', amplify: 9 });
    const p = previewAmplify(inst, pink60, wallet(10, 1e9));
    expect(p.ok).toBe(true);
    expect(p.target).toBe(10);
    expect(p.redNow).toBe(23);
    expect(p.redNext).toBe(28);
    expect(p.ignoreNow).toBe(116);
    expect(p.ignoreNext).toBe(146);
    expect(p.rate).toBe(50);
    expect(p.failure).toBe('drop');
    expect(p.cost.maodun).toBe(10);
  });

  it('成功：增幅 +1（rng 收到 50% 的概率）', () => {
    const inst = createInstance(pink60, 'w', { redStat: 'str', amplify: 0 });
    const { rng, seen } = tracingRng([true]);
    const r = tryAmplify(inst, pink60, wallet(1, 1e9), rng);
    expect(seen).toEqual([0.5]);
    expect(r.outcome).toBe('success');
    expect(r.instance.amplify).toBe(1);
    expect(r.spent.maodun).toBe(1);
  });

  it('失败 +5（冲 +6，keep 档）：等级不变仍 +5，红字属性保留，原样返回实例，材料与金币照扣', () => {
    const inst = createInstance(pink60, 'w', { redStat: 'str', amplify: 5 });
    const r = tryAmplify(inst, pink60, wallet(6, 1e9), rigged(false));
    expect(r.outcome).toBe('keep');
    expect(r.instance).toBe(inst);
    expect(r.instance).toMatchObject({ amplify: 5, redStat: 'str' });
    expect(r.spent.maodun).toBe(6);
    expect(r.spent.gold).toBe(amplifyCost(pink60, 6).gold);
  });

  it('失败 +6（冲 +7，keep 边界）：等级不变仍 +6，原样返回实例，材料照扣', () => {
    const inst = createInstance(pink60, 'w', { redStat: 'str', amplify: 6 });
    const r = tryAmplify(inst, pink60, wallet(7, 1e9), rigged(false));
    expect(r.outcome).toBe('keep');
    expect(r.instance).toBe(inst);
    expect(r.instance).toMatchObject({ amplify: 6, redStat: 'str' });
    expect(r.spent.maodun).toBe(7);
  });

  it('失败 +0（冲 +1，keep 档）：仍为 +0，原样返回实例，红字属性保留', () => {
    const inst = createInstance(pink60, 'w', { redStat: 'str', amplify: 0 });
    const r = tryAmplify(inst, pink60, wallet(1, 1e9), rigged(false));
    expect(r.outcome).toBe('keep');
    expect(r.instance).toBe(inst);
    expect(r.instance).toMatchObject({ amplify: 0, redStat: 'str' });
    expect(r.spent.maodun).toBe(1);
  });

  it('失败 +7（冲 +8，drop 边界）：降到 +6，红字属性保留', () => {
    const inst = createInstance(pink60, 'w', { redStat: 'str', amplify: 7 });
    const r = tryAmplify(inst, pink60, wallet(8, 1e9), rigged(false));
    expect(r.outcome).toBe('drop');
    expect(r.instance).toMatchObject({ amplify: 6, redStat: 'str' });
    expect(r.spent.maodun).toBe(8);
  });

  it('失败 +8（冲 +9，drop 档）：只降到 +7（不归 0，红字属性保留）', () => {
    const inst = createInstance(pink60, 'w', { redStat: 'str', amplify: 8 });
    const r = tryAmplify(inst, pink60, wallet(9, 1e9), rigged(false));
    expect(r.outcome).toBe('drop');
    expect(r.instance).toMatchObject({ amplify: 7, redStat: 'str' });
  });

  it('失败 +11（冲 +12，drop 档）：只降到 +10，装备不破碎（instance 永远有值）', () => {
    const inst = createInstance(pink60, 'w', { redStat: 'str', amplify: 11 });
    const r = tryAmplify(inst, pink60, wallet(12, 1e9), rigged(false));
    expect(r.outcome).toBe('drop');
    expect(r.instance).toMatchObject({ amplify: 10, redStat: 'str' });
  });

  it('到 +25 上限拒绝（+24 仍可增幅到 +25）；材料不足拒绝；拒绝时不扣费', () => {
    const prev = previewAmplify(createInstance(pink60, 'w', { redStat: 'str', amplify: AMPLIFY_MAX - 1 }), pink60, wallet(99, 1e9));
    expect(prev.ok).toBe(true);
    expect(prev.target).toBe(25);
    expect(prev.redNext).toBe(257);
    expect(prev.ignoreNext).toBe(1356);
    const maxed = createInstance(pink60, 'w', { redStat: 'str', amplify: AMPLIFY_MAX });
    expect(previewAmplify(maxed, pink60, wallet(99, 1e9)).reason).toContain(`+${AMPLIFY_MAX}`);
    const noMat = createInstance(pink60, 'w', { redStat: 'str' });
    expect(previewAmplify(noMat, pink60, wallet(0, 1e9)).reason).toContain('矛盾的结晶体不足');
    const rejected = tryAmplify(noMat, pink60, wallet(0, 1e9), rigged(true));
    expect(rejected.outcome).toBe('rejected');
    expect(rejected.spent).toEqual({ maodun: 0, gold: 0 });
    expect(rejected.instance).toBe(noMat);
  });

  it('withInstance 把红字属性清掉后不能再增幅', () => {
    const inst = withInstance(createInstance(pink60, 'w', { redStat: 'str', amplify: 3 }), { redStat: undefined });
    expect(inst.redStat).toBeUndefined();
    expect(previewAmplify(inst, pink60, wallet(9, 1e9)).ok).toBe(false);
  });
});

describe('武器增幅伤害乘区 amplifyDamageMultiplier（四段叠乘：+5% / +10% / +15% / +20%）', () => {
  it('+0 = 1.000；+5 = 1.276；+10 = 1.629；+11 = 1.792；+13 = 2.168；+15 ≈ 2.623；+20 ≈ 5.276；+25 ≈ 13.128', () => {
    expect(amplifyDamageMultiplier(0)).toBe(1);
    expect(amplifyDamageMultiplier(5)).toBeCloseTo(1.276, 3);
    expect(amplifyDamageMultiplier(10)).toBeCloseTo(1.629, 3);
    expect(amplifyDamageMultiplier(11)).toBeCloseTo(1.792, 3);
    expect(amplifyDamageMultiplier(13)).toBeCloseTo(2.168, 3);
    expect(amplifyDamageMultiplier(15)).toBeCloseTo(2.623, 3);
    expect(amplifyDamageMultiplier(15)).toBeCloseTo(2.624, 2);
    expect(amplifyDamageMultiplier(20)).toBeCloseTo(1.05 ** 10 * 1.1 ** 5 * 1.15 ** 5, 9);
    expect(amplifyDamageMultiplier(25)).toBeCloseTo(1.05 ** 10 * 1.1 ** 5 * 1.15 ** 5 * 1.2 ** 5, 9);
  });

  it('+1~+10 每级 ×1.05，+11~+15 每级 ×1.10，+16~+20 每级 ×1.15，+21~+25 每级 ×1.20', () => {
    for (let level = 1; level <= AMPLIFY_MAX; level++) {
      const expected =
        Math.pow(1.05, Math.min(level, 10)) *
        Math.pow(1.1, Math.max(0, Math.min(level, 15) - 10)) *
        Math.pow(1.15, Math.max(0, Math.min(level, 20) - 15)) *
        Math.pow(1.2, Math.max(0, level - 20));
      expect(amplifyDamageMultiplier(level), `+${level}`).toBeCloseTo(expected, 12);
    }
    expect(amplifyDamageMultiplier(10) / amplifyDamageMultiplier(9)).toBeCloseTo(1.05, 12);
    expect(amplifyDamageMultiplier(11) / amplifyDamageMultiplier(10)).toBeCloseTo(1.1, 12);
    expect(amplifyDamageMultiplier(15) / amplifyDamageMultiplier(14)).toBeCloseTo(1.1, 12);
    expect(amplifyDamageMultiplier(16) / amplifyDamageMultiplier(15)).toBeCloseTo(1.15, 12);
    expect(amplifyDamageMultiplier(20) / amplifyDamageMultiplier(19)).toBeCloseTo(1.15, 12);
    expect(amplifyDamageMultiplier(21) / amplifyDamageMultiplier(20)).toBeCloseTo(1.2, 12);
    expect(amplifyDamageMultiplier(25) / amplifyDamageMultiplier(24)).toBeCloseTo(1.2, 12);
  });

  it('超过 +25 按 +25；负数 / 小数向下取整按 0 起算；非有限值 = 1', () => {
    expect(amplifyDamageMultiplier(26)).toBe(amplifyDamageMultiplier(AMPLIFY_MAX));
    expect(amplifyDamageMultiplier(99)).toBe(amplifyDamageMultiplier(AMPLIFY_MAX));
    expect(amplifyDamageMultiplier(-3)).toBe(1);
    expect(amplifyDamageMultiplier(7.9)).toBe(amplifyDamageMultiplier(7));
    expect(amplifyDamageMultiplier(Number.NaN)).toBe(1);
  });
});
