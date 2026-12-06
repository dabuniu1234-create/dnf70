/**
 * 噬魂之手（抓头）· 行为：抓取 独立×6.89（对出血目标 ×8.27）→ 喷发 独立×9.85（击飞）。
 * 力量 +379（10s）由 BERSERKER_CAST_RULES.buffOnFinish 在抓取命中后统一处理。
 */

import { BERSERKER_NUMBERS, BZ } from '../../../../data/characters/berserker';
import type { HitContext, SkillBehavior } from '../behavior';
import { isBleeding } from '../profile';

export const shihunZhishou: SkillBehavior = {
  skillId: BZ.shihunZhishou,
  hitSpecAt(n: number, { target, spec }: HitContext) {
    const k = BERSERKER_NUMBERS.shihun;
    if (n === 0) return { ...spec, damageFlat: isBleeding(target) ? k.grabFlatVsBleed : k.grabFlat };
    return { ...spec, damageFlat: k.burstFlat, grabTicks: 0, knockbackDistance: 120, hitstunTicks: 24 };
  },
};
