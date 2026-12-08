/**
 * 被动：属性接入（物理暴击 / 武器奥义）、受身蹲伏、疾影手、斩铁式减防、极限境界固伤表、P2 保留。
 */

import { describe, expect, it } from 'vitest';
import { createEntity } from '../../../core/entity';
import {
  DEFAULT_WEAPON,
  JIXIAN_EXTRA_FLAT_BY_LEVEL,
  JIXIAN_EXTRA_FLAT_DOC,
  SWORDMASTER_PASSIVES,
  SWORDMASTER_WEAPONS,
  WEAPON_TYPES,
  applySwordmasterPassives,
  jixianExtraFlat,
  masteryLevelFor,
  physicalCritBonus,
  presetPassiveLevels,
  quickhandProcOnSwitch,
  tryQuickGetup,
  zhantieDefenseShred,
} from '../index';

describe('被动 · 属性接入', () => {
  it('物理暴击：每级 +1%，LV10 → +10%；武器奥义：精通 +2 级 → 物攻 +12%（※ 每级 1%）', () => {
    const levels = presetPassiveLevels();
    expect(physicalCritBonus(levels)).toBeCloseTo(0.1);
    expect(masteryLevelFor(levels)).toBe(12);
    const base = { critChance: 0.3, physicalAtk: 5000 };
    const applied = applySwordmasterPassives(base, levels, 'katana');
    expect(applied.critChance).toBeCloseTo(0.4);
    expect(applied.physicalAtk).toBe(5600);
    expect(base.physicalAtk).toBe(5000); // 不改入参
    const none = applySwordmasterPassives(base, {}, 'light');
    expect(none.critChance).toBeCloseTo(0.3);
    expect(none.physicalAtk).toBe(Math.round(5000 * 1.1)); // 仍有预设 10 级武器精通
    expect(applySwordmasterPassives({ critChance: 0.95, physicalAtk: 100 }, levels).critChance).toBe(1);
  });

  it('一期预设：P0 满级、P1 开放、P2 不开放；implemented 标记与缺口说明齐全', () => {
    const levels = presetPassiveLevels();
    for (const passive of SWORDMASTER_PASSIVES) {
      expect(levels[passive.id], passive.id).toBe(passive.presetLevel);
      if (passive.phase === 'P2') expect(passive.presetLevel).toBe(0);
      if (!passive.implemented) expect(passive.gap).toBeTruthy();
    }
    expect(SWORDMASTER_PASSIVES.map((passive) => passive.id)).toEqual([
      'sm_physcrit',
      'sm_crouch',
      'sm_aircombo',
      'sm_quickhand',
      'sm_mastery',
      'sm_autoblock',
      'sm_zhantie',
      'sm_jixian',
      'sm_shenying',
    ]);
  });
});

describe('被动 · 受身蹲伏 / 疾影手', () => {
  it('受身蹲伏：倒地时立即起身；非倒地或未学习时不生效', () => {
    const entity = createEntity(1, { kind: 'player', name: '剑魂', pos: {}, stats: { hp: 100, maxHp: 100 } });
    entity.state = 'down';
    entity.knockdownTicks = 40;
    expect(tryQuickGetup(entity, presetPassiveLevels())).toBe(true);
    expect(entity.knockdownTicks).toBe(1);
    expect(tryQuickGetup(entity, { sm_crouch: 0 })).toBe(false);
    entity.state = 'idle';
    entity.knockdownTicks = 0;
    expect(tryQuickGetup(entity, presetPassiveLevels())).toBe(false);
  });

  it('疾影手：切换到不同种类武器触发，同种 / 首次不触发', () => {
    const levels = presetPassiveLevels();
    expect(quickhandProcOnSwitch(undefined, 'light', levels)).toBe(false);
    expect(quickhandProcOnSwitch('katana', 'katana', levels)).toBe(false);
    expect(quickhandProcOnSwitch('katana', 'light', levels)).toBe(true);
    expect(quickhandProcOnSwitch('katana', 'light', { sm_quickhand: 0 })).toBe(false);
  });
});

describe('被动 · 斩铁式 / 极限境界', () => {
  it('斩铁式：每层减防 3377，最多 10 层；未学习不减防', () => {
    const levels = presetPassiveLevels();
    expect(zhantieDefenseShred(0, levels)).toBe(0);
    expect(zhantieDefenseShred(3, levels)).toBe(3377 * 3);
    expect(zhantieDefenseShred(99, levels)).toBe(33770);
    expect(zhantieDefenseShred(3, { sm_zhantie: 0 })).toBe(0);
  });

  it('极限境界：LV4 后跳斩 6.5（文档原值）/ 猛龙 1.29 / 破军 1.48 / 剑舞 4.22（按重构规格 §1 系数等比缩放）；LV6 取契约值同比例', () => {
    expect(jixianExtraFlat('sm_menglong', { sm_jixian: 4 })).toBe(1.29);
    expect(jixianExtraFlat('sm_menglong', { sm_jixian: 6 })).toBe(1.45);
    expect(jixianExtraFlat('sm_jianwu', { sm_jixian: 5 })).toBe(4.22);
    expect(jixianExtraFlat('sm_backstep_slash', { sm_jixian: 4 })).toBe(6.5);
    // 文档原值保留在 JIXIAN_EXTRA_FLAT_DOC 供对照
    expect(JIXIAN_EXTRA_FLAT_DOC[4].sm_menglong).toBe(3.89);
    expect(JIXIAN_EXTRA_FLAT_DOC[4].sm_jianwu).toBe(32.96);
    expect(jixianExtraFlat('sm_pojun', { sm_jixian: 0 })).toBe(0);
    expect(jixianExtraFlat('sm_badao', { sm_jixian: 4 })).toBe(0);
    expect(Object.keys(JIXIAN_EXTRA_FLAT_BY_LEVEL[4])).toEqual(['sm_backstep_slash', 'sm_menglong', 'sm_pojun', 'sm_jianwu']);
  });
});

describe('武器精通表', () => {
  it('五种武器都有里·鬼剑术形态与特效说明，太刀是默认武器', () => {
    expect(DEFAULT_WEAPON).toBe('katana');
    for (const type of WEAPON_TYPES) {
      const weapon = SWORDMASTER_WEAPONS[type];
      expect(weapon.name, type).toBeTruthy();
      expect(weapon.basicShape, type).toBeTruthy();
      expect(weapon.traits.length, type).toBeGreaterThan(0);
      expect(weapon.masteryAtkPctPerLevel, type).toBeGreaterThan(0);
    }
  });
});
