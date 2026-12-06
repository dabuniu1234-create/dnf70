/**
 * 嗜魂封魔斩（大吸）· 行为：前 5 段吸附（霸体强控、每段刷新抓取）※ 每段 100%；
 * 末段斩击 3869% ~ 11379%，随当前被抓取的敌人数线性增长（最多 8；嗜血后最多只需 6）。
 */

import { BERSERKER_NUMBERS, BZ, BZ_BUFF } from '../../../../data/characters/berserker';
import type { HitContext, SkillBehavior } from '../behavior';

export const daxi: SkillBehavior = {
  skillId: BZ.daxi,
  hitSpecAt(n: number, { world, attacker, spec }: HitContext) {
    const k = BERSERKER_NUMBERS.daxi;
    if (n < k.absorbHits) return { ...spec, damagePercent: k.absorbPct, damageFlat: 0 };
    const maxAbsorb = attacker.buffs.has(BZ_BUFF.shixue) ? BERSERKER_NUMBERS.shixue.daxiMaxAbsorb : k.maxAbsorb;
    const grabbed = Math.min(maxAbsorb, world.countGrabbedBy(attacker.id));
    const damagePercent = k.basePct + ((k.maxPct - k.basePct) / maxAbsorb) * grabbed;
    return { ...spec, damagePercent, damageType: 'physical', grabTicks: 0, knockbackDistance: 120, hitstopTicks: 10, hitstunTicks: 24, superArmorBreak: 100 };
  },
};
