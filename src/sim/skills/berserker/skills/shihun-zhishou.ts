/**
 * 噬魂之手（小抓头）· 行为：
 * - 无论是否抓到敌人，动作均完整执行（按 castHitIndex 区分第 0 段抓取与第 1 段喷发），并具备约 1 秒无敌（SkillDef.invulnerableTicks = 60）；
 * - 抓取 6.5197（对出血目标 7.8256）→ 喷发 9.3207（不浮空，沿抓头方向水平前冲 100px）；
 * - 力量 +379（10s）由 BERSERKER_CAST_RULES.buffOnFinish 在命中后统一施加。
 */

import { BERSERKER_NUMBERS, BZ } from '../../../../data/characters/berserker';
import type { HitContext, SkillBehavior } from '../behavior';
import { isBleeding } from '../profile';

export const shihunZhishou: SkillBehavior = {
  skillId: BZ.shihunZhishou,
  hitSpecAt(_n: number, { target, spec, castHitIndex }: HitContext) {
    const k = BERSERKER_NUMBERS.shihun;
    if (castHitIndex === 0) return { ...spec, damageFlat: isBleeding(target) ? k.grabFlatVsBleed : k.grabFlat };
    return {
      ...spec,
      damageFlat: k.burstFlat,
      grabTicks: 0,
      hitstopTicks: 6,
      hitstunTicks: 24,
      launchHeight: 0,
      knockbackDistance: 100,
      knockdownTicks: 0,
      superArmorBreak: 100,
    };
  },
  onHitLanded(_n: number, { target, castHitIndex }: HitContext) {
    if (castHitIndex > 0) {
      // 喷发后仅沿抓头方向水平前冲 100px，严禁浮空
      if (target.vel.z > 0) target.vel.z = 0;
    }
  },
};
