/**
 * 灭魂之手（60EX）· 行为：
 * - 与抓头同口径：无论是否抓到敌人动作均完整执行 + 1s 无敌（SkillDef.invulnerableTicks = 60）；
 * - 吸取 5 段（1.8897，对出血 2.8328）→ 喷发 3 段（9.4416），末段强击飞浮空；
 * - 力量 +330（10s）由 BERSERKER_CAST_RULES.buffOnFinish 施加。
 */

import { BERSERKER_NUMBERS, BZ } from '../../../../data/characters/berserker';
import type { HitContext, SkillBehavior } from '../behavior';
import { isBleeding } from '../profile';

export const miehunZhishou: SkillBehavior = {
  skillId: BZ.miehunZhishou,
  hitSpecAt(_n: number, { target, spec, castHitIndex }: HitContext) {
    const k = BERSERKER_NUMBERS.miehun;
    if (castHitIndex < k.absorbHits) return { ...spec, damageFlat: isBleeding(target) ? k.absorbFlatVsBleed : k.absorbFlat };
    const last = castHitIndex >= k.absorbHits + k.burstHits - 1;
    return {
      ...spec,
      damageFlat: k.burstFlat,
      grabTicks: 0,
      hitstopTicks: last ? 7 : 3,
      hitstunTicks: last ? 26 : 20,
      launchHeight: last ? 75 : 30,
      knockbackDistance: last ? 120 : 0,
      knockdownTicks: last ? 40 : 0,
      superArmorBreak: last ? 100 : 60,
    };
  },
};
