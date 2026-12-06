import { describe, expect, it } from 'vitest';
import { createBlock } from './block';
import { GROWTH, baseHpOf, baseMpOf, graduationBlock, graduationStats, growthLayer, growthT, nakedPanel } from './growth';
import { GRADUATION_TEMPLATES } from '../../data/panels';
import { getCharacter } from '../../data/characters';
import type { CoreSeed, GraduationTemplate } from './growth';

/** 剑魂注册表 1 级占位（src/data/characters） */
const SEED: CoreSeed = { str: 70, int: 40, vit: 60, spr: 45, hp: 1050, mp: 420 };
const TEMPLATE: GraduationTemplate = GRADUATION_TEMPLATES.swordmaster;

describe('70 级基准成长（※ 设计值：线性，两端锚在 1 级种子与 §7 模板 × share）', () => {
  it('插值参数：1 级 = 0，70 级 = 1，越界夹紧', () => {
    expect(growthT(1)).toBe(0);
    expect(growthT(70)).toBe(1);
    expect(growthT(0)).toBe(0);
    expect(growthT(99)).toBe(1);
    expect(growthT(35.6)).toBeCloseTo((36 - 1) / 69, 12);
  });

  it('1 级 = 种子；70 级裸装四维 = 模板 × 0.4；HP / MP 基础值 = 模板上限 − 体力/精神换算', () => {
    const lv1 = growthLayer(SEED, TEMPLATE, 1);
    expect(lv1).toEqual({ str: 70, int: 40, vit: 60, spr: 45, hp: 1050, mp: 420 });
    const lv70 = growthLayer(SEED, TEMPLATE, 70);
    expect(GROWTH.nakedStatShare).toBe(0.4);
    expect(lv70).toEqual({ str: 720, int: 280, vit: 180, spr: 140, hp: 6750, mp: 2000 });
    expect(baseHpOf(18000, 450)).toBe(18000 - 450 * 25);
    expect(baseMpOf(9000, 350)).toBe(9000 - 350 * 20);
  });

  it('中间等级单调不减且为整数', () => {
    let prev = growthLayer(SEED, TEMPLATE, 1);
    for (let level = 2; level <= 70; level++) {
      const cur = growthLayer(SEED, TEMPLATE, level);
      for (const key of ['str', 'int', 'vit', 'spr', 'hp', 'mp'] as const) {
        expect(Number.isInteger(cur[key])).toBe(true);
        expect(cur[key]!).toBeGreaterThanOrEqual(prev[key]!);
      }
      prev = cur;
    }
    expect(growthLayer(SEED, TEMPLATE, 35).str).toBe(Math.round(70 + (720 - 70) * 34 / 69));
  });

  it('nakedPanel：70 级裸装面板 = 成长层 + 体力 / 精神换算 + 武器属性', () => {
    const naked = nakedPanel(SEED, TEMPLATE, 70);
    expect(naked.str).toBe(720);
    expect(naked.hp).toBe(6750 + 180 * 25); // 11250
    expect(naked.mp).toBe(2000 + 140 * 20);
    expect(naked.physicalAtk).toBe(0); // 裸装无武器
    expect(naked.weaponElement).toBe('light');
    expect(nakedPanel(SEED, TEMPLATE, 1).hp).toBe(1050 + 60 * 25);
  });
});

describe('毕业模板拆层（formulas §7 → base + equipment）', () => {
  it('模板 − 成长 = 装备层：四维补足 60%，HP / MP 基础由成长层提供', () => {
    const block = graduationBlock(SEED, TEMPLATE);
    expect(block.level).toBe(70);
    expect(block.base.str).toBe(720);
    expect(block.equipment).toMatchObject({ str: 1080, int: 420, vit: 270, spr: 210, hp: 0, mp: 0, weaponPhys: 720, ignoreAtk: 232, independent: 1200, pcrit: 50, mcrit: 10, lightStrong: 60, aspd: 30, cast: 10, mspd: 10 });
    expect(block.weaponElement).toBe('light');
  });

  it('graduationStats：满血满蓝 + 扁平字段来自面板', () => {
    const stats = graduationStats(SEED, TEMPLATE, { hpRatio: 0.5 });
    expect(stats).toMatchObject({ hp: 9000, maxHp: 18000, mp: 9000, maxMp: 9000, level: 70, physicalAtk: 6136, magicalAtk: 2284, critChance: 0.5, defense: 0 });
    expect(stats.block.level).toBe(70);
  });

  it('成长层可整体缩放后仍能拼回模板（createBlock 不校验、defineLayer 校验的分工）', () => {
    const block = graduationBlock(SEED, TEMPLATE);
    const rebuilt = createBlock({ level: block.level, base: block.base, equipment: block.equipment, weaponElement: block.weaponElement });
    expect(rebuilt).toEqual(block);
    expect(getCharacter('swordmaster')?.baseStats.strength).toBe(SEED.str);
  });
});
