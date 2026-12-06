import { describe, expect, it } from 'vitest';
import { addLayers, createBlock, defineLayer, layerFromBuffEffects, subtractLayers, withLayer, withWeaponElement } from './block';
import {
  antiMagicFactor,
  computePanel,
  defenseReduction,
  elementGain,
  elementMultiplier,
  entityStatsFromBlock,
  hitChanceOf,
  independentMultiplier,
  independentRatio,
  levelDifferenceMultiplier,
  pickLowestResistElement,
  strengthGain,
  strMultiplier,
} from './panel';
import { FORMULA, type StatLayer } from './types';

/** 剑神 §7 毕业模板的四维 / 武器 / 无视 */
const SWORDMASTER_CORE: StatLayer = { str: 1800, int: 700, vit: 450, spr: 350, hp: 6750, mp: 2000, weaponPhys: 720, weaponMag: 540, ignoreAtk: 232, independent: 1200, pcrit: 50, mcrit: 10, lightStrong: 60, aspd: 30, cast: 10, mspd: 10 };

describe('StatLayer / StatBlock（formulas §1 分层汇总）', () => {
  it('defineLayer 拦住拼写错误与非数值', () => {
    expect(() => defineLayer({ strg: 1 } as unknown as StatLayer)).toThrow(/未知属性/);
    expect(() => defineLayer({ str: Number.NaN })).toThrow(/有限数值/);
    expect(defineLayer({ str: 1 })).toEqual({ str: 1 });
  });

  it('三层逐 key 相加；缺省层为空；withLayer 不改原对象', () => {
    const block = createBlock({ level: 70, base: { str: 100, hp: 1000 }, equipment: { str: 20, weaponPhys: 500 }, buff: { str: 5 } });
    expect(block.level).toBe(70);
    const withNewEquip = withLayer(block, 'equipment', { str: 50, weaponPhys: 700 });
    expect(withNewEquip.equipment).toEqual({ str: 50, weaponPhys: 700 });
    expect(block.equipment).toEqual({ str: 20, weaponPhys: 500 });
    expect(withLayer(block, 'buff', { str: 1 }).buff).toEqual({ str: 1 });
    expect(addLayers(block.base, block.equipment, block.buff)).toMatchObject({ str: 125, hp: 1000, weaponPhys: 500 });
    expect(subtractLayers({ str: 125, hp: 1000 }, { str: 105 })).toEqual({ str: 20, hp: 1000 });
    expect(createBlock().level).toBe(70);
    expect(withWeaponElement(block, 'light').weaponElement).toBe('light');
  });

  it('buff 聚合 → buff 层：atkAdd 进武器物攻类、critAdd 进物魔暴、damagePct 进黄字、speedPct 进移速', () => {
    expect(layerFromBuffEffects({ damagePct: 10, speedPct: 5, atkAdd: 252, critAdd: 15 })).toEqual({ otherPhys: 252, pcrit: 15, mcrit: 15, damagePct: 10, mspd: 5 });
    expect(layerFromBuffEffects({ damagePct: 0, speedPct: 0, atkAdd: 0, critAdd: 0 })).toEqual({});
    expect(layerFromBuffEffects(undefined)).toEqual({});
  });
});

describe('面板计算（formulas §1）', () => {
  const panel = computePanel(createBlock({ level: 70, base: SWORDMASTER_CORE, weaponElement: 'light' }));

  it('力量倍率 = 1 + STR/250；面板物攻 = 基础物攻 × 力量倍率 + 无视（§7 剑神：720 × 8.2 + 232 = 6136）', () => {
    expect(strMultiplier(250)).toBe(2);
    expect(strMultiplier(0)).toBe(1);
    expect(panel.strMultiplier).toBeCloseTo(8.2, 10);
    expect(panel.weaponPhysicalAtk).toBe(720);
    expect(panel.physicalAtk).toBe(6136);
    expect(panel.physicalAtk - panel.ignoreAtk).toBe(5904);
    // 智力 700 → 1 + 700/250 = 3.8；540 × 3.8 = 2052（无视同时作用于魔攻）
    expect(panel.magicalAtk).toBe(2052 + 232);
  });

  it('精通比率：基础物攻 = (武器 + 附魔 + 其它) × (1 + 精通%)', () => {
    const p = computePanel(createBlock({ base: { str: 250, weaponPhys: 500, enchantPhys: 30, otherPhys: 70, masteryPct: 10 } }));
    expect(p.weaponPhysicalAtk).toBe(660); // (500 + 30 + 70) × 1.1
    expect(p.physicalAtk).toBe(1320); // × 2
  });

  it('※ HP = baseHp + VIT × 25；MP = baseMp + SPR × 20（§7 剑神：6750 + 450×25 = 18000，2000 + 350×20 = 9000）', () => {
    expect(panel.hp).toBe(18000);
    expect(panel.mp).toBe(9000);
    expect(FORMULA.HP_PER_VIT).toBe(25);
    expect(FORMULA.MP_PER_SPR).toBe(20);
  });

  it('独立倍率 = 独立 / 1000；暴击率 = min(面板块暴击, 1)（百分点 → 0..1）', () => {
    expect(independentMultiplier(1000)).toBe(1);
    expect(independentMultiplier(1500)).toBe(1.5);
    expect(panel.independent).toBe(1200);
    expect(panel.pcrit).toBe(0.5);
    expect(panel.mcrit).toBe(0.1);
    expect(computePanel(createBlock({ base: { pcrit: 150, mcrit: -5 } })).pcrit).toBe(1);
    expect(computePanel(createBlock({ base: { pcrit: 150, mcrit: -5 } })).mcrit).toBe(0);
  });

  it('速度：※ 动作帧时间 = 基础帧时间 / (1 + 攻速%)；移速 = 基础移速 × (1 + 移速%)', () => {
    expect(panel.frameScale).toBeCloseTo(1 / 1.3, 10);
    expect(panel.castScale).toBeCloseTo(1 / 1.1, 10);
    expect(panel.moveSpeedMultiplier).toBeCloseTo(1.1, 10);
  });

  it('属强倍率：1 + (属强 − 怪属抗)/220（22 点 = 10%）；※ 玩家受伤口径 1 − 抗性/100 下限 0.3；建筑无属抗 → 1', () => {
    expect(elementMultiplier(22, 0)).toBeCloseTo(1.1, 10);
    expect(elementMultiplier(0, -22)).toBeCloseTo(1.1, 10);
    expect(elementMultiplier(60, 0)).toBeCloseTo(1 + 60 / 220, 10);
    expect(elementMultiplier(0, 220)).toBe(0); // 下限 0
    expect(elementMultiplier(60, 50, 'percent')).toBeCloseTo((1 + 60 / 220) * 0.5, 10);
    expect(elementMultiplier(0, 80, 'percent')).toBeCloseTo(0.3, 10); // 下限 0.3
    expect(elementMultiplier(999, 0, 'none')).toBe(1);
  });

  it('多重属性取最低属抗结算', () => {
    expect(pickLowestResistElement(['fire', 'light'], { fire: 20, ice: 0, light: -10, dark: 0 })).toBe('light');
    expect(pickLowestResistElement([], { fire: 0, ice: 0, light: 0, dark: 0 })).toBeUndefined();
    expect(panel.elStrong).toEqual({ fire: 0, ice: 0, light: 60, dark: 0 });
  });

  it('※ 命中率 = clamp(0.95 + 命中% − 回避%, 0.05, 1)', () => {
    expect(hitChanceOf(0, 0)).toBe(0.95);
    expect(hitChanceOf(10, 0)).toBe(1);
    expect(hitChanceOf(0, 95)).toBeCloseTo(0.05, 10);
    expect(hitChanceOf(-50, 50)).toBe(0.05);
  });
});

describe('防御 / 等级差 / 抗魔（formulas §2.3 / §6）', () => {
  it('防御减伤 = 防御 / (防御 + 攻击方等级×200)：70 级分母常数 14000；85 版本 53000 → 75%，真远古 280000 → 94%', () => {
    expect(FORMULA.DEFENSE_PER_LEVEL).toBe(200);
    expect(defenseReduction(14000, 70)).toBe(0.5);
    expect(defenseReduction(0, 70)).toBe(0);
    expect(defenseReduction(-5, 70)).toBe(0);
    expect(defenseReduction(53000, 85)).toBeCloseTo(0.757, 3);
    expect(defenseReduction(280000, 85)).toBeCloseTo(0.943, 3);
  });

  it('※ 等级差：每低 1 级 −2%，上限 −20%；不低于目标 → 1', () => {
    expect(levelDifferenceMultiplier(70, 70)).toBe(1);
    expect(levelDifferenceMultiplier(80, 70)).toBe(1);
    expect(levelDifferenceMultiplier(65, 70)).toBeCloseTo(0.9, 10);
    expect(levelDifferenceMultiplier(50, 70)).toBe(0.8);
  });

  it('抗魔奖惩：高于门槛每点 +2% 封顶 +20%；低于门槛按缺口线性到 −70%；无门槛不结算', () => {
    expect(antiMagicFactor(20, 10)).toEqual({ bonus: 0.2, penalty: 0 });
    expect(antiMagicFactor(15, 10)).toEqual({ bonus: 0.1, penalty: 0 });
    expect(antiMagicFactor(120, 110)).toEqual({ bonus: 0.2, penalty: 0 });
    expect(antiMagicFactor(5, 10)).toEqual({ bonus: 0, penalty: 0.35 });
    expect(antiMagicFactor(0, 10)).toEqual({ bonus: 0, penalty: 0.7 });
    expect(antiMagicFactor(80, 110).penalty).toBeCloseTo((30 / 110) * 0.7, 12);
    expect(antiMagicFactor(0, 110)).toEqual({ bonus: 0, penalty: 0.7 });
    expect(antiMagicFactor(999, undefined)).toEqual({ bonus: 0, penalty: 0 });
  });

  it('抗魔进面板：奖励 ×(1+20%) 四维；惩罚 −70% 攻击 / HP / MP', () => {
    const up = computePanel(createBlock({ level: 70, base: { ...SWORDMASTER_CORE, antiMagic: 100 } }), { antiMagicThreshold: 90 });
    expect(up.str).toBeCloseTo(2160, 10); // 1800 × 1.2
    expect(up.antiMagicBonus).toBeCloseTo(0.2, 10);
    expect(up.physicalAtk).toBe(Math.round(720 * (1 + 2160 / 250)) + 232);
    const down = computePanel(createBlock({ level: 70, base: { ...SWORDMASTER_CORE, antiMagic: 0 } }), { antiMagicThreshold: 110 });
    expect(down.antiMagicPenalty).toBeCloseTo(0.7, 10);
    expect(down.weaponPhysicalAtk).toBe(216); // 720 × 0.3
    expect(down.ignoreAtk).toBe(70); // 232 × 0.3
    expect(down.hp).toBe(5400); // 18000 × 0.3
    expect(down.mp).toBe(2700);
    expect(down.str).toBe(1800);
    expect(up.antiMagicThreshold).toBe(90);
    expect(computePanel(createBlock({ level: 70, base: SWORDMASTER_CORE })).antiMagicThreshold).toBeUndefined();
  });
});

describe('提升率换算（formulas §2.4，S02 高）', () => {
  it('力量 / 属强提升率与独立比值', () => {
    expect(strengthGain(1800, 200)).toBeCloseTo(9 / 8.2 - 1, 10);
    expect(strengthGain(0, 250)).toBeCloseTo(1, 10);
    expect(elementGain(60, 22)).toBeCloseTo((82 / 220 + 1) / (60 / 220 + 1) - 1, 10);
    expect(elementGain(0, 22)).toBeCloseTo(0.1, 10);
    expect(independentRatio(1200, 300)).toBe(1.25);
    expect(independentRatio(0, 300)).toBe(1);
  });
});

describe('实体出生属性', () => {
  it('entityStatsFromBlock：扁平字段取自面板整数，并带 block 引用', () => {
    const block = createBlock({ level: 70, base: SWORDMASTER_CORE, weaponElement: 'light' });
    const stats = entityStatsFromBlock(block, { hpRatio: 0.5, mpRatio: 0.25 });
    expect(stats).toMatchObject({ hp: 9000, maxHp: 18000, mp: 2250, maxMp: 9000, level: 70, physicalAtk: 6136, magicalAtk: 2284, critChance: 0.5, defense: 0 });
    expect(stats.block).toBe(block);
  });
});
