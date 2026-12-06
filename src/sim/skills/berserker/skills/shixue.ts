/**
 * 嗜血 · 行为：蓄力（按住 1s）结束时额外消耗 5% HP，并追加「嗜血（蓄力）」：力量 +40、物攻 +17。
 * 基础嗜血 buff（12% HP、对出血目标增幅）由技能 selfBuffId / 伤害函数处理。
 */

import type { CombatEntity } from '../../../core/entity';
import { BERSERKER_CAST_RULES, BZ, BZ_BUFF } from '../../../../data/characters/berserker';
import type { CastFinishedInfo, SkillBehavior } from '../behavior';
import type { BerserkerCombatWorld } from '../world';

export const shixue: SkillBehavior = {
  skillId: BZ.shixue,
  onCastFinished(world: BerserkerCombatWorld, entity: CombatEntity, info: CastFinishedInfo): void {
    if (info.chargedTicks <= 0) return;
    const hpCost = BERSERKER_CAST_RULES[BZ.shixue]?.hpCost;
    if (!hpCost) return;
    if (hpCost.chargedExtraPct) world.spendHp(entity, Math.round((entity.maxHp * hpCost.chargedExtraPct) / 100), hpCost.floorHpPct);
    world.applyBuff(entity, entity, BZ_BUFF.shixueCharged);
  },
};
