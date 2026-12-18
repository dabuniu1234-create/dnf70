/**
 * 嗜魂封魔斩（大吸）· 行为：
 * - 前 5 段吸附（0.1030%/段，霸体强控 + 向心拉拽聚怪至身前）；
 * - 第 6 段血红大横斩（3.9869% ~ 11.7257%，随当前被抓敌人数线性增长，嗜血后只需 6 吸满伤）；
 * - 吸附期间支持按大吸键或普攻键提前斩出（由 world.ts 跳转至末段起手帧，castHitIndex === 5 精准结算终结斩）。
 */

import type { HitOutcome } from '../../../combat/combat';
import { BERSERKER_NUMBERS, BZ, BZ_BUFF } from '../../../../data/characters/berserker';
import type { HitContext, SkillBehavior } from '../behavior';

export const daxi: SkillBehavior = {
  skillId: BZ.daxi,
  hitSpecAt(_n: number, { world, attacker, spec, castHitIndex }: HitContext) {
    const k = BERSERKER_NUMBERS.daxi;
    if (castHitIndex < k.absorbHits) return { ...spec, damagePercent: k.absorbPct, damageFlat: 0 };
    const maxAbsorb = attacker.buffs.has(BZ_BUFF.shixue) ? BERSERKER_NUMBERS.shixue.daxiMaxAbsorb : k.maxAbsorb;
    const grabbed = Math.min(maxAbsorb, world.countGrabbedBy(attacker.id));
    const damagePercent = k.basePct + ((k.maxPct - k.basePct) / maxAbsorb) * grabbed;
    return {
      ...spec,
      damagePercent,
      damageType: 'physical',
      grabTicks: 0,
      hitstopTicks: 7,
      hitstunTicks: 30,
      launchHeight: 85,
      knockbackDistance: 140,
      knockdownTicks: 45,
      superArmorBreak: 150,
    };
  },
  onHitLanded(_n: number, { attacker, target, castHitIndex }: HitContext, outcome: HitOutcome): void {
    if (outcome.missed || outcome.skipped || castHitIndex >= BERSERKER_NUMBERS.daxi.absorbHits) return;
    // 吸附段将范围内目标向狂战士身前落点拉拽聚拢
    const anchorX = attacker.pos.x + attacker.facing * (attacker.body.hw + target.body.hw + 8);
    target.pos.x += (anchorX - target.pos.x) * 0.45;
    target.pos.y += (attacker.pos.y - target.pos.y) * 0.45;
  },
};
