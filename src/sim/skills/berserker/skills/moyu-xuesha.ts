/**
 * 魔狱血刹（一觉）· 行为：
 * - 一段施放：开启 65s 血气剑域（双速 +17.2%，普攻附加特殊出血）+ 召唤大血剑开域冲击（10.2354），
 *   并暂清冷却进入二段待触发态；
 * - 二段触发（65s 剑域期间再次按键，脱手不打断当前动作）：由 world.ts 在前方生成巨剑砸地区域，
 *   执行 8 段血气穿刺（2.5588 × 8）+ 终结血爆（20.4707，高浮空强震屏）并立即进入 140s 正式冷却。
 */

import type { ActiveCast } from '../../../combat/skills';
import type { CombatEntity } from '../../../core/entity';
import { BERSERKER_NUMBERS, BZ } from '../../../../data/characters/berserker';
import type { HitContext, SkillBehavior } from '../behavior';
import type { BerserkerCombatWorld } from '../world';

export const moyuXuesha: SkillBehavior = {
  skillId: BZ.moyuXuesha,
  onCast(world: BerserkerCombatWorld, entity: CombatEntity, _cast: ActiveCast): void {
    const profile = world.profileOf(entity);
    if (!profile) return;
    profile.moyuFinisherReady = true;
    profile.moyuOpenTick = world.tick;
    // 一段开启后暂缓正式冷却，留出二段脱手砸剑按键窗口（二段触发或 65s 血域到期时进入 140s CD）
    entity.skills?.clearCooldown(BZ.moyuXuesha);
  },
  hitSpecAt(index: number, { spec }: HitContext) {
    const k = BERSERKER_NUMBERS.moyu;
    // index === 0 为一段近战开域冲击；index >= 1 为二段脱手砸剑区域脉冲（1..8 穿刺，9 终结血爆）
    if (index === 0) return { ...spec, damageFlat: k.openFlat };
    if (index <= k.finisherPierceHits) {
      return {
        ...spec,
        damageFlat: k.finisherPierceFlat,
        hitstopTicks: 0,
        hitstunTicks: 16,
        launchHeight: 50,
        knockbackDistance: 5,
        superArmorBreak: 60,
      };
    }
    return {
      ...spec,
      damageFlat: k.finisherExplodeFlat,
      hitstopTicks: 7,
      hitstunTicks: 32,
      launchHeight: 110,
      knockbackDistance: 120,
      knockdownTicks: 50,
      superArmorBreak: 200,
    };
  },
};
