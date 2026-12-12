/**
 * 狂战士数据表完整性：id 唯一、引用闭合（连段 / buff / 变体 / 槽位页）、分段表长度、面板数值。
 */

import { describe, expect, it } from 'vitest';
import { computePanel } from '../../../stats/panel';
import { hitCountOf } from '../../../core/frame-data';
import { SLOT_COUNT, SLOT_KEYS, COMMAND_SLOT } from '../../../combat/skills';
import {
  BERSERKER,
  BERSERKER_ALL_SKILL_DEFS,
  BERSERKER_BLOCK,
  BERSERKER_BUFF_EXTRAS,
  BERSERKER_BUFFS,
  BERSERKER_CAST_RULES,
  BERSERKER_HIT_TABLES,
  BERSERKER_NUMBERS,
  BERSERKER_PASSIVES,
  BERSERKER_SKILLS,
  BERSERKER_SKILL_IDS,
  BERSERKER_SKILL_META,
  BERSERKER_SLOT_PAGES,
  BERSERKER_SLOTS,
  BERSERKER_TRAINING,
  BZ,
  BZ_DOUBLE_BLADE_SUFFIX,
  BZ_BUFF,
  berserkerSlotPageSkillIds,
  nextBerserkerSlotPage,
} from '../../../../data/characters/berserker';

const skillIds = new Set(BERSERKER_ALL_SKILL_DEFS.map((skill) => skill.id));
const buffIds = new Set(BERSERKER_BUFFS.map((buff) => buff.id));

describe('狂战士数据表 · 完整性', () => {
  it('技能 id 唯一；普攻 4 式 + 主动 17 个 + 双刀变体 3 个', () => {
    expect(skillIds.size).toBe(BERSERKER_ALL_SKILL_DEFS.length);
    expect(BERSERKER_SKILLS.length).toBe(21);
    expect(BERSERKER_ALL_SKILL_DEFS.length).toBe(24);
    expect([...skillIds].every((id) => id.startsWith('bz_'))).toBe(true);
  });

  it('引用闭合：comboNext / selfBuffId / debuffId / 变体基础技能 / 槽位页 都指向存在的 id', () => {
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
    expect(BERSERKER_SLOTS[0]).toBe(BZ.basic1);
    for (const base of Object.keys(BERSERKER_NUMBERS.doubleBlade.variants)) {
      expect(skillIds.has(`${base}${BZ_DOUBLE_BLADE_SUFFIX}`)).toBe(true);
    }
    for (const [skillId, rule] of Object.entries(BERSERKER_CAST_RULES)) {
      expect(skillIds.has(skillId), `施放规则 ${skillId}`).toBe(true);
      if (rule.buffOnFinish) expect(buffIds.has(rule.buffOnFinish)).toBe(true);
    }
    for (const buffId of Object.keys(BERSERKER_BUFF_EXTRAS)) expect(buffIds.has(buffId), `buff 专属属性 ${buffId}`).toBe(true);
  });

  it('分段表长度 ≤ 帧数据段数 + 区域脉冲数（表外的段用技能默认 hit）', () => {
    for (const [skillId, table] of Object.entries(BERSERKER_HIT_TABLES)) {
      const def = BERSERKER_ALL_SKILL_DEFS.find((skill) => skill.id === skillId);
      expect(def, `分段表 ${skillId} 没有对应技能`).toBeDefined();
      const pulses = def!.area ? Math.ceil(def!.area.ticks / def!.area.hitInterval) : 0;
      expect(table.length, skillId).toBeLessThanOrEqual(hitCountOf(def!.frame) + pulses);
    }
  });

  it('角色条目：全部技能 id（普攻 + 主动 + 被动）都能在数据里找到，且已去掉 stub', () => {
    expect(BERSERKER.stub).toBe(false);
    expect(BERSERKER.id).toBe('berserker');
    expect(BERSERKER.awakening2Name).toBe('帝血弑天');
    const known = new Set([...skillIds, ...BERSERKER_PASSIVES.map((passive) => passive.id)]);
    for (const id of BERSERKER_SKILL_IDS) expect(known.has(id), `skillIds ${id}`).toBe(true);
    expect(BERSERKER_SKILL_IDS).toHaveLength(27);
    for (const id of Object.keys(BERSERKER_SKILL_META)) expect(skillIds.has(id), `META ${id}`).toBe(true);
    expect(Object.keys(BERSERKER_SKILL_META)).toHaveLength(17);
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
    // HP 口径：模板 26000 = baseHp + VIT 550 × 25（growth.baseHpOf）
    expect(panel.hp).toBe(26000);
    expect(BERSERKER_TRAINING.stats.maxHp).toBe(26000);
    expect(BERSERKER_TRAINING.stats.mp).toBe(8000);
    expect(BERSERKER_TRAINING.slots).toBe(BERSERKER_SLOTS);
    expect(BERSERKER.panel70.str).toBe(2300);
  });

  it('默认键位：两页都是 14 格、1–13 格填满且页内不重复；17 个主动每个至少在一页；两页的 0–6 格与 Z 相同', () => {
    expect(Object.keys(BERSERKER_SLOT_PAGES)).toEqual(['damage', 'blood']);
    const pages = Object.values(BERSERKER_SLOT_PAGES);
    for (const page of pages) {
      expect(page.length).toBe(SLOT_COUNT);
      expect(page[0]).toBe(BZ.basic1);
      expect(page.slice(1).every((id) => id !== null), '技能格应全部填满').toBe(true);
      expect(new Set(page).size, '页内技能不应重复').toBe(SLOT_COUNT);
    }
    const actives = Object.keys(BERSERKER_SKILL_META);
    expect(actives).toHaveLength(17);
    const onBars = new Set(berserkerSlotPageSkillIds());
    expect(onBars.size).toBe(17);
    for (const id of actives) expect(onBars.has(id), `主动技能 ${id} 不在任何技能页`).toBe(true);
    expect(pages[0]!.slice(0, 7)).toEqual(pages[1]!.slice(0, 7));
    expect(pages[0]![COMMAND_SLOT]).toBe(pages[1]![COMMAND_SLOT]);
    // 血气页独有 = 4 个 buff 主动；输出页 = 13 个输出技（没有 buff 主动）
    const buffSkills = BERSERKER_SKILLS.filter((skill) => skill.type === 'buff').map((skill) => skill.id);
    // 魔狱血刹虽是形态类（type buff），但 65s 常驻、按一次开形态，放在两页的 Z
    expect(buffSkills).toEqual([BZ.xuezhiKuangbao, BZ.siwangKangju, BZ.baozou, BZ.shixue, BZ.moyuXuesha]);
    for (const id of [BZ.xuezhiKuangbao, BZ.siwangKangju, BZ.baozou, BZ.shixue]) {
      expect(pages[0], `输出页不应放 buff ${id}`).not.toContain(id);
      expect(pages[1]).toContain(id);
    }
    expect(pages[0]!.filter((id) => id !== null && id !== BZ.basic1)).toHaveLength(COMMAND_SLOT);
    expect(nextBerserkerSlotPage('damage')).toBe('blood');
    expect(nextBerserkerSlotPage('blood')).toBe('damage');
  });

  it('默认键位表（※ 设计值，与 berserker.md §6.2 一致）：槽位 → 工程默认键（SLOT_KEYS）→ 技能', () => {
    // 工程默认键位（端游经典布局，见 src/sim/combat/skills.ts SLOT_KEYS）：X 普攻、快捷栏 1 = A S D F G H、快捷栏 2 = Q W E R T Y、Z 指令槽
    expect(SLOT_KEYS).toEqual(['X', 'A', 'S', 'D', 'F', 'G', 'H', 'Q', 'W', 'E', 'R', 'T', 'Y', 'Z']);
    const keyOfSlot = (page: readonly (string | null)[], slot: number): string | null => page[slot] ?? null;
    const damage = BERSERKER_SLOT_PAGES.damage;
    const blood = BERSERKER_SLOT_PAGES.blood;
    const expectKeys = (page: readonly (string | null)[], pairs: readonly [number, string][]): void => {
      for (const [slot, skillId] of pairs) expect(keyOfSlot(page, slot), `${skillId} 应在键 ${SLOT_KEYS[slot]}`).toBe(skillId);
    };
    expectKeys(damage, [
      [1, BZ.bengshan],
      [2, BZ.shizijian],
      [3, BZ.nuqi],
      [4, BZ.xuejian],
      [5, BZ.dabeng],
      [6, BZ.daxi],
      [7, BZ.shihunZhishou],
      [8, BZ.miehunZhishou],
      [9, BZ.xueqiBaofa],
      [10, BZ.yuxueZhinu],
      [11, BZ.moshaXueyun],
      [12, BZ.xuemoShitian],
      [COMMAND_SLOT, BZ.moyuXuesha],
    ]);
    expectKeys(blood, [
      [1, BZ.bengshan],
      [6, BZ.daxi],
      [7, BZ.baozou],
      [8, BZ.xuezhiKuangbao],
      [9, BZ.shixue],
      [10, BZ.siwangKangju],
      [11, BZ.shihunZhishou],
      [12, BZ.miehunZhishou],
      [COMMAND_SLOT, BZ.moyuXuesha],
    ]);
    // 反向：按技能查键，与端游默认 SLOT_KEYS（A-H / Q-Y）逐格一致
    const keyOf = (skillId: string, page: readonly (string | null)[]): string => SLOT_KEYS[page.indexOf(skillId)]!;
    expect(keyOf(BZ.bengshan, damage)).toBe('A');
    expect(keyOf(BZ.daxi, damage)).toBe('H');
    expect(keyOf(BZ.shihunZhishou, damage)).toBe('Q');
    expect(keyOf(BZ.yuxueZhinu, damage)).toBe('R');
    expect(keyOf(BZ.moshaXueyun, damage)).toBe('T');
    expect(keyOf(BZ.xuemoShitian, damage)).toBe('Y');
    expect(keyOf(BZ.moyuXuesha, damage)).toBe('Z');
    expect(keyOf(BZ.baozou, blood)).toBe('Q');
    expect(keyOf(BZ.siwangKangju, blood)).toBe('R');
  });

  it('核心口径：damageFlat = 独立×k 的 k×1000；双刀变体 CD 更短且名称不变', () => {
    const nuqi = BERSERKER_ALL_SKILL_DEFS.find((skill) => skill.id === BZ.nuqi)!;
    const nuqiKb = BERSERKER_ALL_SKILL_DEFS.find((skill) => skill.id === `${BZ.nuqi}${BZ_DOUBLE_BLADE_SUFFIX}`)!;
    expect(nuqi.hit?.damageFlat).toBe(8200);
    expect(nuqiKb.cooldownTicks).toBe(Math.round((15 - 3.8) * 60));
    expect(nuqiKb.cooldownTicks).toBeLessThan(nuqi.cooldownTicks);
    expect(nuqiKb.name).toBe(nuqi.name);
    expect(BERSERKER_NUMBERS.doubleBlade.damagePct).toBe(26);
    expect(BZ_BUFF.bleed).toBe('bz_bleed');
  });
});
