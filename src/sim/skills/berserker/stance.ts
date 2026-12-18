/**
 * 血之狂暴（双刀）形态（纯规则层）：
 * - 施放 / 到期时把技能槽里的抓头 / 怒气 / 十字斩换成双刀变体（CD 更短、伤害 +26%，冷却剩余时间带过去）；
 * - 2026-12-18 重构规格 §1.1：取消双刀每秒自然掉血（hpDrainPctPerSecond = 0），仅保留主动血气技能消耗。
 */

import type { CombatEntity } from '../../core/entity';
import { BERSERKER_NUMBERS, BZ_BUFF } from '../../../data/characters/berserker';
import { baseSkillId, doubleBladeVariantOf, isDoubleBladeVariant, type BerserkerProfile } from './profile';
import type { BerserkerCombatWorld } from './world';

/** 把技能槽里的抓头 / 怒气 / 十字斩换成双刀变体（或换回），冷却剩余时间带过去 */
export function applyStanceToSlots(world: BerserkerCombatWorld, entity: CombatEntity, active: boolean): void {
  const runtime = entity.skills;
  if (!runtime) return;
  for (let slot = 1; slot < runtime.slots.length; slot++) {
    const id = runtime.slots[slot];
    if (!id) continue;
    if (active) {
      const variant = doubleBladeVariantOf(id);
      if (isDoubleBladeVariant(id) || !world.skills.has(variant)) continue;
      const remaining = runtime.remaining(id);
      runtime.setSlot(slot, variant);
      runtime.startCooldown(variant, remaining);
    } else if (isDoubleBladeVariant(id)) {
      const base = baseSkillId(id);
      const remaining = runtime.remaining(id);
      runtime.setSlot(slot, base);
      runtime.startCooldown(base, remaining);
    }
  }
}

/** 同步槽位变体；返回是否发生了切换 */
export function syncDoubleBlade(world: BerserkerCombatWorld, entity: CombatEntity, profile: BerserkerProfile): boolean {
  const active = entity.buffs.has(BZ_BUFF.xuezhiKuangbao);
  if (active === profile.doubleBlade) return false;
  profile.doubleBlade = active;
  applyStanceToSlots(world, entity, active);
  return true;
}

/** 每步：双刀自然耗血（重构规格 §1.1 已置 0，取消自然掉血；保留函数供兼容） */
export function drainDoubleBlade(world: BerserkerCombatWorld, entity: CombatEntity, profile: BerserkerProfile): number {
  const pct = BERSERKER_NUMBERS.doubleBlade.hpDrainPctPerSecond;
  if (pct <= 0 || !entity.buffs.has(BZ_BUFF.xuezhiKuangbao) || entity.state === 'dead') {
    profile.drainCounter = 0;
    return 0;
  }
  profile.drainCounter++;
  if (profile.drainCounter < 60) return 0;
  profile.drainCounter = 0;
  const amount = Math.round((entity.maxHp * pct) / 100);
  const spent = world.spendHp(entity, amount);
  profile.stats.hpDrained += spent;
  return spent;
}
