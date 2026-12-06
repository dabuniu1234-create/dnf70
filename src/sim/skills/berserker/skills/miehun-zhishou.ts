/**
 * 灭魂之手（60EX）· 行为：吸取 独立×5.61 × 5（对出血 ×8.41）→ 喷发 独立×28.03 × 3，末段击飞。
 * 力量 +330（10s）由 BERSERKER_CAST_RULES.buffOnFinish 处理。
 */

import { BERSERKER_NUMBERS, BZ } from '../../../../data/characters/berserker';
import type { HitContext, SkillBehavior } from '../behavior';
import { isBleeding } from '../profile';

export const miehunZhishou: SkillBehavior = {
  skillId: BZ.miehunZhishou,
  hitSpecAt(n: number, { target, spec }: HitContext) {
    const k = BERSERKER_NUMBERS.miehun;
    if (n < k.absorbHits) return { ...spec, damageFlat: isBleeding(target) ? k.absorbFlatVsBleed : k.absorbFlat };
    const last = n === k.absorbHits + k.burstHits - 1;
    return {
      ...spec,
      damageFlat: k.burstFlat,
      grabTicks: 0,
      hitstopTicks: last ? 6 : 2,
      hitstunTicks: last ? 24 : 20,
      knockbackDistance: last ? 120 : 0,
    };
  },
};
