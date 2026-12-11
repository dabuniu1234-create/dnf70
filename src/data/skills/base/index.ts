/**
 * 5 个基础职业共通技能与 Buff 汇总（纯数据，不碰 Phaser / DOM）。
 */

import type { SkillDef, SkillSlots } from '../../../sim/combat/skills';
import type { BuffDef } from '../../../sim/core/buffs';
import type { ProfessionId } from '../../characters/careers';
import { FG, FIGHTER_BASE_BUFFS, FIGHTER_BASE_SKILLS, FIGHTER_BASE_SLOTS } from './fighter';
import { GN, GUN_BASE_BUFFS, GUN_BASE_SKILLS, GUN_BASE_SLOTS } from './gun';
import { MG, MAGE_BASE_BUFFS, MAGE_BASE_SKILLS, MAGE_BASE_SLOTS } from './mage';
import { PR, PRIEST_BASE_BUFFS, PRIEST_BASE_SKILLS, PRIEST_BASE_SLOTS } from './priest';
import { SW, SWORD_BASE_BUFFS, SWORD_BASE_SKILLS, SWORD_BASE_SLOTS } from './sword';

export { SW, SWORD_BASE_BUFFS, SWORD_BASE_SKILLS, SWORD_BASE_SLOTS } from './sword';
export { GN, GUN_BASE_BUFFS, GUN_BASE_SKILLS, GUN_BASE_SLOTS } from './gun';
export { MG, MAGE_BASE_BUFFS, MAGE_BASE_SKILLS, MAGE_BASE_SLOTS } from './mage';
export { FG, FIGHTER_BASE_BUFFS, FIGHTER_BASE_SKILLS, FIGHTER_BASE_SLOTS } from './fighter';
export { PR, PRIEST_BASE_BUFFS, PRIEST_BASE_SKILLS, PRIEST_BASE_SLOTS } from './priest';

export const BASE_PROFESSION_SKILLS: readonly SkillDef[] = [
  ...SWORD_BASE_SKILLS,
  ...GUN_BASE_SKILLS,
  ...MAGE_BASE_SKILLS,
  ...FIGHTER_BASE_SKILLS,
  ...PRIEST_BASE_SKILLS,
];

export const BASE_PROFESSION_BUFFS: readonly BuffDef[] = [
  ...SWORD_BASE_BUFFS,
  ...GUN_BASE_BUFFS,
  ...MAGE_BASE_BUFFS,
  ...FIGHTER_BASE_BUFFS,
  ...PRIEST_BASE_BUFFS,
];

export const BASE_PROFESSION_SLOTS_BY_ID: Readonly<Record<ProfessionId, SkillSlots>> = Object.freeze({
  sword: SWORD_BASE_SLOTS,
  gun: GUN_BASE_SLOTS,
  mage: MAGE_BASE_SLOTS,
  fighter: FIGHTER_BASE_SLOTS,
  priest: PRIEST_BASE_SLOTS,
});

export const BASE_PROFESSION_SKILL_IDS_BY_ID: Readonly<Record<ProfessionId, readonly string[]>> = Object.freeze({
  sword: [SW.basic1, SW.basic2, SW.basic3, SW.upslash, SW.guard, SW.ghost, SW.silver],
  gun: [GN.basic1, GN.basic2, GN.basic3, GN.basic4, GN.knee, GN.launch, GN.stomp, GN.flash, GN.spin],
  mage: [MG.basic1, MG.basic2, MG.basic3, MG.orb, MG.sky, MG.shield, MG.phase],
  fighter: [FG.basic1, FG.basic2, FG.basic3, FG.basic4, FG.highkick, FG.hammer, FG.lowkick, FG.flash],
  priest: [PR.basic1, PR.basic2, PR.basic3, PR.basic4, PR.launcher, PR.smasher, PR.lucky, PR.slowheal],
});
