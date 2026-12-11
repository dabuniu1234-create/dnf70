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
import { BASE_PROFESSION_SKILLS } from './base';

export { SWORDMASTER_SLOTS, SWORDMASTER_BASIC } from './swordmaster';
export { BERSERKER_SLOTS, BERSERKER_BASIC } from '../characters/berserker';
export { ASURA_SLOTS, ASURA_BASIC } from '../characters/asura';
export { BASE_PROFESSION_SKILLS, BASE_PROFESSION_SLOTS_BY_ID, BASE_PROFESSION_SKILL_IDS_BY_ID } from './base';

export const ALL_SKILLS: readonly SkillDef[] = [
  ...SWORDMASTER_SKILLS,
  ...BERSERKER_ALL_SKILL_DEFS,
  ...ASURA_SKILLS,
  ...BASE_PROFESSION_SKILLS,
];

export const SKILL_REGISTRY: ReadonlyMap<string, SkillDef> = new Map(ALL_SKILLS.map((skill) => [skill.id, skill] as const));

export function getSkill(id: string): SkillDef | undefined {
  return SKILL_REGISTRY.get(id);
}
