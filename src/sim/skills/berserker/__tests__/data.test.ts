/**
 * 狂战士数据表完整性（2026-12-18 重构规格）：
 * id 唯一、引用闭合、共通技与双页键位（Z 上挑 / X 普攻）、Boss 10,000 血口径校验。
 */

import { describe, expect, it } from 'vitest';
import { computePanel } from '../../../stats/panel';
import { hitCountOf } from '../../../core/frame-data';
import { COMMAND_SLOT, SLOT_COUNT, SLOT_KEYS } from '../../../combat/skills';
import {
  BERSERKER,
  BERSERKER_ALL_SKILL_DEFS,
  BERSERKER_BLOCK,
  BERSERKER_BUFF_EXTRAS,
  BERSERKER_BUFFS,
  BERSERKER_CAST_RULES,
  BERSERKER_HIT_TABLES,
  BERSERKER_NUMBERS,
  BERSERKER_OFF_PAGE_SKILL_IDS,
  BERSERKER_PASSIVES,
  BERSERKER_SKILLS,
  BERSERKER_SKILL_IDS,
  BERSERKER_SKILL_META,
  BERSERKER_SLOT_PAGES,
  BERSERKER_SLOTS,
  BERSERKER_TRAINING,
  BZ,
  BZ_BUFF,
  BZ_DOUBLE_BLADE_SUFFIX,
  berserkerSlotPageSkillIds,
  nextBerserkerSlotPage,
} from '../../../../data/characters/berserker';

const skillIds = new Set(BERSERKER_ALL_SKILL_DEFS.map((skill) => skill.id));
const buffIds = new Set(BERSERKER_BUFFS.map((buff) => buff.id));

describe('狂战士数据表 · 完整性（2026-12-18 重构规格）', () => {
  it('技能 id 唯一；普攻 4 式 + 主动 22 个（5 共通 + 17 职业/觉醒）+ 双刀变体 3 个', () => {
    expect(skillIds.size).toBe(BERSERKER_ALL_SKILL_DEFS.length);
    expect(BERSERKER_SKILLS.length).toBe(26);
    expect(BERSERKER_ALL_SKILL_DEFS.length).toBe(29);
    expect([...skillIds].every((id) => id.startsWith('bz_'))).toBe(true);
  });

  it('引用闭合：comboNext / selfBuffId / debuffId / 变体基础技能 / 槽位页 / 页外技能 都指向存在的 id', () => {
    for (const skill of BERSERKER_ALL_SKILL_DEFS) {
      if (skill.comboNext) expect(skillIds.has(skill.comboNext), `${skill.id}.comboNext`).toBe(true);
      if (skill.selfBuffId) expect(buffIds.has(skill.selfBuffId), `${skill.id}.selfBuffId`).toBe(true);
      if (skill.hit?.debuffId) expect(buffIds.has(skill.hit.debuffId), `${skill.id}.debuffId`).toBe(true);
      expect(skill.source, `${skill.id} 缺少 source`).toBeTruthy();
    }
    for (const page of Object.values(BERSERKER_SLOT_PAGES)) {
      expect(page.length).toBe(SLOT_COUNT);
      for (const id of page) if (id) expect(skillIds.has(id), `槽位页 ${id}`).toBe(true);
    }
    for (const id of BERSERKER_OFF_PAGE_SKILL_IDS) expect(skillIds.has(id), `页外技能 ${id}`).toBe(true);
    expect(BERSERKER_SLOTS[0]).toBe(BZ.basic1);
    expect(BERSERKER_SLOTS[COMMAND_SLOT]).toBe(BZ.uppercut);
    for (const base of Object.keys(BERSERKER_NUMBERS.doubleBlade.variants)) {
      expect(skillIds.has(`${base}${BZ_DOUBLE_BLADE_SUFFIX}`)).toBe(true);
    }
    for (const [skillId, rule] of Object.entries(BERSERKER_CAST_RULES)) {
      expect(skillIds.has(skillId), `施放规则 ${skillId}`).toBe(true);
      if (rule.buffOnFinish) expect(buffIds.has(rule.buffOnFinish)).toBe(true);
    }
    for (const buffId of Object.keys(BERSERKER_BUFF_EXTRAS)) expect(buffIds.has(buffId), `buff 专属属性 ${buffId}`).toBe(true);
  });

  it('分段表长度 ≤ 帧数据段数 + 区域脉冲数', () => {
    for (const [skillId, table] of Object.entries(BERSERKER_HIT_TABLES)) {
      const def = BERSERKER_ALL_SKILL_DEFS.find((skill) => skill.id === skillId);
      expect(def, `分段表 ${skillId} 没有对应技能`).toBeDefined();
      const pulses = def!.area ? Math.ceil(def!.area.ticks / def!.area.hitInterval) : 0;
      expect(table.length, skillId).toBeLessThanOrEqual(hitCountOf(def!.frame) + pulses);
    }
  });

  it('角色条目：全部技能 id（普攻 4 + 主动 22 + 被动 8 = 34）都能找到，且纯血红灰盒色', () => {
    expect(BERSERKER.stub).toBe(false);
    expect(BERSERKER.id).toBe('berserker');
    expect(BERSERKER.awakening2Name).toBe('帝血弑天');
    const known = new Set([...skillIds, ...BERSERKER_PASSIVES.map((passive) => passive.id)]);
    for (const id of BERSERKER_SKILL_IDS) expect(known.has(id), `skillIds ${id}`).toBe(true);
    expect(BERSERKER_SKILL_IDS).toHaveLength(34);
    expect(Object.keys(BERSERKER_SKILL_META)).toHaveLength(22);
    expect(BERSERKER.greybox.body).toBe(0xd8202a);
  });

  it('面板（formulas §7 帝血弑天 + 重甲专精 / 巨剑精通）：力量 2360、独立 1500、物暴 35%、火属强 60、面板物攻 8373', () => {
    const panel = computePanel(BERSERKER_BLOCK);
    expect(panel.str).toBe(2300 + 60);
    expect(panel.independent).toBe(1500);
    expect(panel.pcrit).toBeCloseTo(0.35, 10);
    expect(panel.mcrit).toBeCloseTo(0.05, 10);
    expect(panel.elStrong.fire).toBe(60);
    expect(panel.weaponElement).toBe('fire');
    expect(panel.weaponPhysicalAtk).toBe(Math.round(680 * 1.18));
    expect(panel.physicalAtk).toBe(8373);
    expect(panel.hp).toBe(26000);
    expect(BERSERKER_TRAINING.stats.maxHp).toBe(26000);
    expect(BERSERKER_TRAINING.stats.mp).toBe(8000);
    expect(BERSERKER_TRAINING.slots).toBe(BERSERKER_SLOTS);
  });

  it('鬼剑士通用键位铁律：两页 0 槽 = X 普攻、13 槽 = Z 上挑；每页 8 个清爽技能位 + 页外 5 项覆盖全部 22 主动', () => {
    expect(SLOT_KEYS[0]).toBe('X');
    expect(SLOT_KEYS[COMMAND_SLOT]).toBe('Z');
    expect(Object.keys(BERSERKER_SLOT_PAGES)).toEqual(['damage', 'blood']);
    for (const page of Object.values(BERSERKER_SLOT_PAGES)) {
      expect(page.length).toBe(SLOT_COUNT);
      expect(page[0]).toBe(BZ.basic1);
      expect(page[COMMAND_SLOT]).toBe(BZ.uppercut);
      expect(page.slice(1, 9).every((id) => id !== null)).toBe(true);
      expect(page.slice(9, COMMAND_SLOT).every((id) => id === null)).toBe(true);
      const nonNull = page.filter((id): id is string => id !== null);
      expect(new Set(nonNull).size).toBe(nonNull.length);
    }
    const onBars = new Set(berserkerSlotPageSkillIds());
    const offPage = new Set(BERSERKER_OFF_PAGE_SKILL_IDS);
    // 17 个入页主动（上挑 + 8 + 8）+ 5 个页外（后跳/格挡 + 3 常驻 Buff）= 22 个主动
    expect(onBars.size).toBe(17);
    expect(offPage.size).toBe(5);
    for (const id of Object.keys(BERSERKER_SKILL_META)) {
      expect(onBars.has(id) || offPage.has(id), `主动技能 ${id} 遗漏`).toBe(true);
    }
    // 三大常驻 Buff 不占技能页
    for (const id of [BZ.baozou, BZ.xuezhiKuangbao, BZ.shixue]) {
      expect(onBars.has(id), `常驻 Buff ${id} 不应占技能页`).toBe(false);
    }
    expect(nextBerserkerSlotPage('damage')).toBe('blood');
    expect(nextBerserkerSlotPage('blood')).toBe('damage');
  });

  it('重构口径：取消双刀自然掉血（0）；出血 DOT 同步缩放到 Boss 10,000 血；双刀变体 CD 更短且伤害 +26%', () => {
    expect(BERSERKER_NUMBERS.doubleBlade.hpDrainPctPerSecond).toBe(0);
    expect(BERSERKER_NUMBERS.doubleBlade.damagePct).toBe(26);
    const bleed = BERSERKER_BUFFS.find((b) => b.id === BZ_BUFF.bleed)!;
    expect(bleed.dotDamage).toBe(10);
    expect(bleed.dotIntervalTicks).toBe(60);
    const nuqi = BERSERKER_ALL_SKILL_DEFS.find((skill) => skill.id === BZ.nuqi)!;
    const nuqiKb = BERSERKER_ALL_SKILL_DEFS.find((skill) => skill.id === `${BZ.nuqi}${BZ_DOUBLE_BLADE_SUFFIX}`)!;
    const shihun = BERSERKER_ALL_SKILL_DEFS.find((skill) => skill.id === BZ.shihunZhishou)!;
    const shihunKb = BERSERKER_ALL_SKILL_DEFS.find((skill) => skill.id === `${BZ.shihunZhishou}${BZ_DOUBLE_BLADE_SUFFIX}`)!;
    const bengshan = BERSERKER_ALL_SKILL_DEFS.find((skill) => skill.id === BZ.bengshan)!;
    expect(nuqi.hit?.damageFlat).toBeCloseTo(2.0366, 4);
    expect(nuqiKb.cooldownTicks).toBe(Math.round(8.0 * 60));
    expect(shihun.cooldownTicks).toBe(Math.round(3.5 * 60));
    expect(shihunKb.cooldownTicks).toBe(Math.round(3.5 * 60));
    expect(bengshan.cooldownTicks).toBe(3 * 60);
    expect(nuqiKb.cooldownTicks).toBeLessThan(nuqi.cooldownTicks);
    expect(nuqiKb.name).toBe(nuqi.name);
  });
});
