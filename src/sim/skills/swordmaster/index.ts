/**
 * 剑魂 → 剑圣 → 剑神 · 二觉全技能（纯规则层）。
 *
 * 目录（按技能拆分）：
 *   common.ts    常量 / 类型 / id 目录
 *   basic.ts     里·鬼剑术（普攻连段）
 *   guards.ts    鬼剑士共通（上挑 / 三段斩 / 后跳 / 后跳斩 / 格挡 / 银光落刃 / 鬼斩 / 裂波斩 / 卡赞）
 *   arts.ts      破极兵刃 / 破军升龙击 / 拔刀斩 / 猛龙断空斩 / 幻影剑舞
 *   awakening.ts 极·鬼剑术（暴风式）/ 破军斩龙击 / 破空拔刀斩
 *   second.ts    极·神剑术（破空斩 / 流星落）/ 万剑归宗
 *   weapons.ts   武器精通 / 武器变体
 *   passives.ts  被动表与属性接入
 *   rules.ts     伤害函数 / 修改器（被动结算）
 *   world.ts     SwordmasterCombatWorld：分段 HitSpec、固伤追加、斩铁式、常驻 buff 自动施加 / 自动续、受身、换武器 / 技能页
 *   buffs.ts     剑魂专属 buff 表
 *   loadouts.ts  技能页与默认键位
 *
 * 注册表入口：src/data/skills/swordmaster.ts 再导出 SWORDMASTER_SKILLS / SWORDMASTER_SLOTS / SWORDMASTER_BASIC。
 * 流心系列（sm_liuxin / sm_lx_ci / sm_lx_yue / sm_lx_sheng / sm_lx_kuang）已按 2026-12-08 重构规格删除；
 * 破极兵刃 / 刀魂之卡赞不再是技能格技能，由 world.ts 在玩家出生时自动施加并自动续。
 */

import type { SkillDef, SkillSlots } from '../../combat/skills';
import { SM } from './common';
import { SWORDMASTER_BASIC_CHAIN } from './basic';
import { SWORDMASTER_GUARD_SKILLS } from './guards';
import { SWORDMASTER_ART_SKILLS } from './arts';
import { SWORDMASTER_AWAKEN_SKILLS } from './awakening';
import { SWORDMASTER_SECOND_SKILLS } from './second';
import { buildSwordmasterVariants } from './weapons';
import { buildSwordmasterSlots } from './loadouts';

export * from './common';
export * from './buffs';
export * from './basic';
export * from './guards';
export * from './arts';
export * from './awakening';
export * from './second';
export * from './weapons';
export * from './passives';
export * from './rules';
export * from './world';
export * from './loadouts';

/** 太刀口径的全部主动技能（普攻链 4 式 + 后跳斩经后跳取消窗触发；破极兵刃 / 卡赞保留为 SkillDef 供注册表与 UI 展示，但不在技能页） */
export const SWORDMASTER_BASE_SKILLS: readonly SkillDef[] = [
  ...SWORDMASTER_BASIC_CHAIN,
  ...SWORDMASTER_GUARD_SKILLS,
  ...SWORDMASTER_ART_SKILLS,
  ...SWORDMASTER_AWAKEN_SKILLS,
  ...SWORDMASTER_SECOND_SKILLS,
];

/** 武器变体（光剑 / 巨剑 / 短剑 / 钝器） */
export const SWORDMASTER_VARIANTS: readonly SkillDef[] = buildSwordmasterVariants(SWORDMASTER_BASE_SKILLS);

/** 注册表用的全部剑魂技能（基础 + 变体） */
export const SWORDMASTER_SKILLS: readonly SkillDef[] = [...SWORDMASTER_BASE_SKILLS, ...SWORDMASTER_VARIANTS];

/** 全部技能 id（含变体） */
export const SWORDMASTER_SKILL_IDS: readonly string[] = SWORDMASTER_SKILLS.map((skill) => skill.id);

/** 太刀口径主动技能 id */
export const SWORDMASTER_ACTIVE_SKILL_IDS: readonly string[] = SWORDMASTER_BASE_SKILLS.map((skill) => skill.id);

/** 普攻链头（技能槽 0 永远放它） */
export const SWORDMASTER_BASIC = SM.basic1;

/** 默认技能槽（基础页 · 太刀）：[普攻, A, S, D, F, G, H, Q…Y, Z]（main-design §3.2） */
export const SWORDMASTER_SLOTS: SkillSlots = buildSwordmasterSlots();

export function getSwordmasterSkill(id: string): SkillDef | undefined {
  return SWORDMASTER_SKILLS.find((skill) => skill.id === id);
}
