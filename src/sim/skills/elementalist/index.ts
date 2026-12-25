/**
 * 元素师（元素圣灵）技能规则层 · 统一出口。
 */

export {
  createElementalistWorld,
  ElementalistCombatWorld,
  type ElementalistWorldOptions,
} from './world';
export { createElementalistDamage, elementalistConditionalDamagePct } from './damage';
export {
  activeRunesOf,
  createElementalistProfile,
  elementalistBaseSkillId,
  elementalistCooldownScaleOf,
  elementalistDynamicLayer,
  elementalistPanelOf,
  SKILL_ELEMENT_MAP,
  type ElementalistFxEvent,
  type ElementalistProfile,
  type ElementalistProjectile,
  type ElementalistZone,
} from './profile';
export {
  EL,
  EL_BUFF,
  ELEMENTALIST_BASIC,
  ELEMENTALIST_NUMBERS,
  ELEMENTALIST_OFF_PAGE_SKILL_IDS,
  ELEMENTALIST_SLOTS,
} from '../../../data/characters/elementalist';
