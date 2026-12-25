/**
 * 鬼泣（黑暗君主）技能规则层 · 统一出口。
 */

export {
  createSoulBenderWorld,
  SoulBenderCombatWorld,
  SB_TRIPLE_MAX_STAGES,
  SB_TRIPLE_CHAIN_WINDOW_TICKS,
  type SoulBenderWorldOptions,
} from './world';
export { createSoulBenderDamage, soulBenderConditionalDamagePct } from './damage';
export {
  createSoulBenderProfile,
  soulBenderBaseSkillId,
  soulBenderDynamicLayer,
  soulBenderPanelOf,
  type SoulBenderCircleKind,
  type SoulBenderCircleZone,
  type SoulBenderFxEvent,
  type SoulBenderKallaWave,
  type SoulBenderProfile,
  type SoulBenderPulseKind,
  type SoulBenderPulseZone,
  type SoulBenderTripleState,
} from './profile';
export {
  SOUL_BENDER,
  SOUL_BENDER_BASIC,
  SOUL_BENDER_BLOCK,
  SOUL_BENDER_BUFFS,
  SOUL_BENDER_NUMBERS,
  SOUL_BENDER_OFF_PAGE_SKILL_IDS,
  SOUL_BENDER_PASSIVES,
  SOUL_BENDER_SKILL_IDS,
  SOUL_BENDER_SKILLS,
  SOUL_BENDER_SLOTS,
  SB,
  SB_BUFF,
} from '../../../data/characters/soul-bender';
