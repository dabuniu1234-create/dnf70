/**
 * 阿修罗（天帝）技能规则层 · 统一出口。
 */

export {
  createAsuraWorld,
  AsuraCombatWorld,
  AS_TRIPLE_MAX_STAGES,
  AS_TRIPLE_CHAIN_WINDOW_TICKS,
  type AsuraWorldOptions,
} from './world';
export { createAsuraDamage, asuraConditionalDamagePct, withLeishenLightElement } from './damage';
export {
  asuraBaseSkillId,
  asuraDynamicLayer,
  asuraPanelOf,
  asuraSpeedBonusPct,
  createAsuraProfile,
  currentMarksOf,
  EYE_VARIANT_MAP,
  isAsuraSoftCancelSource,
  markDamageScaleOf,
  maxMarksOf,
  type AsuraBudongOrb,
  type AsuraBudongState,
  type AsuraFxEvent,
  type AsuraGuiyinOrb,
  type AsuraKazanZone,
  type AsuraProfile,
  type AsuraPulseZone,
  type AsuraTripleComboState,
} from './profile';
export { ASURA_OFF_PAGE_SKILL_IDS, ASURA_SLOTS, ASURA_BASIC, ASURA_NUMBERS, AS, AS_BUFF } from '../../../data/characters/asura';
