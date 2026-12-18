/**
 * 狂战士（狱血魔神 → 帝血弑天）技能规则层 · 统一出口。
 *
 * - createBerserkerWorld / BerserkerCombatWorld：带血气机制的战斗世界（CombatWorld 子类，核心未改）
 * - berserkerStats / profile：力量 → 面板、独立 → 固伤、buff 专属属性、吸血率
 * - createBerserkerDamage / conditionalDamagePct：狂战士伤害公式（formulas §2）
 * - updatePassives / applyLifesteal：血气唤醒 / 鲜血之忆 / 汲血之力 / 暴走怒气
 * - syncDoubleBlade / drainDoubleBlade：血之狂暴（双刀）形态
 * 数据表在 src/data/characters/berserker.ts。
 */

export {
  createBerserkerWorld,
  BerserkerCombatWorld,
  BZ_TRIPLE_MAX_STAGES,
  BZ_TRIPLE_CHAIN_WINDOW_TICKS,
  type BerserkerWorldOptions,
  type BerserkerSlotPage,
  type BzTripleComboState,
} from './world';
export { createBerserkerDamage, conditionalDamagePct, jixueBonusFlat, jixueBonusK } from './damage';
export {
  baseSkillId,
  berserkerDynamicParts,
  berserkerPanelOf,
  berserkerStats,
  createProfile,
  doubleBladeVariantOf,
  hpPctOf,
  isBleeding,
  isDoubleBladeVariant,
  lifestealCapOf,
  type BerserkerProfile,
  type BerserkerStats,
  type PassiveState,
} from './profile';
export { applyBaozouRage, applyLifesteal, updatePassives } from './passives';
export { applyStanceToSlots, drainDoubleBlade, syncDoubleBlade } from './stance';
export { BEHAVIORS, behaviorOf, resolveHitSpec, type CastFinishedInfo, type HitContext, type SkillBehavior } from './behavior';
// 默认键位（槽位页）与切页辅助：表现层 / 存档默认槽位从这里拿，不必再引数据表
export { BERSERKER_OFF_PAGE_SKILL_IDS, BERSERKER_SLOT_PAGES, BERSERKER_SLOTS, BERSERKER_SLOT_PAGE_ORDER, berserkerSlotPageSkillIds, nextBerserkerSlotPage } from '../../../data/characters/berserker';
