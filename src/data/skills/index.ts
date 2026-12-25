/**
 * 技能注册表 · 数据表。
 *
 * 技能成员按角色补充 berserker / asura 的表后在这里登记；id 永不改（存档引用）。
 * 本目录是纯数据：不得 import Phaser，也不得访问浏览器 API（有测试守护）。
 */

import type { SkillDef } from '../../sim/combat/skills';
import { SWORDMASTER_SKILLS } from './swordmaster';
import { BERSERKER_ALL_SKILL_DEFS } from '../characters/berserker';
import { ASURA_SKILLS } from '../characters/asura';
import { SOUL_BENDER_SKILLS } from '../characters/soul-bender';
import { GHOSTBLADE_SKILLS } from '../characters/ghostblade';
import { LAUNCHER_SKILLS } from '../characters/launcher';
import { ELEMENTALIST_SKILLS } from '../characters/elementalist';
import { BASE_PROFESSION_SKILLS } from './base';

export { SWORDMASTER_SLOTS, SWORDMASTER_BASIC } from './swordmaster';
export { BERSERKER_SLOTS, BERSERKER_BASIC } from '../characters/berserker';
export { ASURA_SLOTS, ASURA_BASIC } from '../characters/asura';
export { SOUL_BENDER_SLOTS, SOUL_BENDER_BASIC } from '../characters/soul-bender';
export { GHOSTBLADE_SLOTS, GHOSTBLADE_BASIC } from '../characters/ghostblade';
export { LAUNCHER_SLOTS, LAUNCHER_BASIC } from '../characters/launcher';
export { ELEMENTALIST_SLOTS, ELEMENTALIST_BASIC } from '../characters/elementalist';
export { BASE_PROFESSION_SKILLS, BASE_PROFESSION_SLOTS_BY_ID, BASE_PROFESSION_SKILL_IDS_BY_ID } from './base';

/** 全职业通用后跳（真实抛物线跳跃 + 后移 1.5 身位 = 90px，提速 1/4 后总演出 32 帧 ≈ 0.53s） */
export const COMMON_BACKSTEP: SkillDef = {
  id: 'cb_backstep',
  name: '后跳',
  type: 'dash',
  frame: { startup: 2, active: 21, recovery: 9, cancelFrom: 25, cancelInto: ['attack', 'skill', 'jump'] },
  cooldownTicks: 0,
  mpCost: 0,
  dash: { distance: -90, frames: 22, hopTicks: 23 },
  invulnerableTicks: 16,
  source: '全职业通用后跳（跳跃+后移 90px，滞空 23 帧、总演出 32 帧，速度较初版加快 1/4）',
};

export const ALL_SKILLS: readonly SkillDef[] = [
  COMMON_BACKSTEP,
  ...SWORDMASTER_SKILLS,
  ...BERSERKER_ALL_SKILL_DEFS,
  ...ASURA_SKILLS,
  ...SOUL_BENDER_SKILLS,
  ...GHOSTBLADE_SKILLS,
  ...LAUNCHER_SKILLS,
  ...ELEMENTALIST_SKILLS,
  ...BASE_PROFESSION_SKILLS,
];

export const SKILL_REGISTRY: ReadonlyMap<string, SkillDef> = new Map(ALL_SKILLS.map((skill) => [skill.id, skill] as const));

export function getSkill(id: string): SkillDef | undefined {
  return SKILL_REGISTRY.get(id);
}
