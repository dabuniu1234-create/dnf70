/**
 * 剑影（夜刀神 → 夜见罗刹）技能规则层 · 统一出口。
 */

export { GhostbladeCombatWorld, createGhostbladeWorld, type GhostbladeWorldOptions } from './world';
export { createGhostbladeDamage, ghostbladeConditionalDamagePct } from './damage';
export {
  createGhostbladeProfile,
  hasActivePhantom,
  hasGhostStepBuff,
  isGhostbladePhantomSkill,
  isGhostbladeResonanceSkill,
  type GhostbladeFxEvent,
  type GhostbladePhantom,
  type GhostbladeProfile,
  type GhostbladeZone,
} from './profile';
export {
  GB,
  GB_BUFF,
  GHOSTBLADE,
  GHOSTBLADE_BASIC,
  GHOSTBLADE_BLOCK,
  GHOSTBLADE_BUFFS,
  GHOSTBLADE_NUMBERS,
  GHOSTBLADE_OFF_PAGE_SKILL_IDS,
  GHOSTBLADE_PASSIVES,
  GHOSTBLADE_SKILLS,
  GHOSTBLADE_SLOTS,
  GHOSTBLADE_TRAINING,
} from '../../../data/characters/ghostblade';
