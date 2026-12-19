/**
 * 魔狱血刹（一觉）· 行为：
 * - 一段施放：开启 65s 血气剑域（双速 +17.2%，身后 1 身位垂直跟随高清魔剑，任意命中触发血气回流）+ 开域冲击（10.2354），
 *   并暂清冷却进入二段待触发态；
 * - 二段触发（65s 剑域期间再次按键，脱手不打断当前动作）：由 world.ts 在人物前方生成圆形暗红岩浆区域（半径 260px，类似大崩范围），
 *   持续 5 秒、每秒 10 次喷发（前 49 段 0.6500 零顿帧防卡顿 + 第 50 段终结熔岩爆 9.0911），对非霸体敌人持续浮空控制（高度 ≤ 2/3 屏高），并进正式冷却。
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
    // 一段开启后暂缓正式冷却，留出二段脱手砸剑按键窗口（二段触发或 65s 血域到期时进入 120s CD）
    entity.skills?.clearCooldown(BZ.moyuXuesha);
  },
  hitSpecAt(index: number, { spec }: HitContext) {
    const k = BERSERKER_NUMBERS.moyu;
    // index === 0 为一段近战开域冲击；index >= 1 为二段砸向前方圆形区域的 5 秒 50 段暗红岩浆（1..49 喷发，50 终结熔岩爆）
    if (index === 0) return { ...spec, damageFlat: k.openFlat };
    if (index <= k.finisherPierceHits) {
      return {
        ...spec,
        damageFlat: k.finisherPierceFlat,
        hitstopTicks: 0,
        hitstunTicks: 14,
        launchHeight: 58,
        knockbackDistance: 2,
        superArmorBreak: 30,
      };
    }
    return {
      ...spec,
      damageFlat: k.finisherExplodeFlat,
      hitstopTicks: 6,
      hitstunTicks: 30,
      launchHeight: 95,
      knockbackDistance: 90,
      knockdownTicks: 45,
      superArmorBreak: 200,
    };
  },
};
