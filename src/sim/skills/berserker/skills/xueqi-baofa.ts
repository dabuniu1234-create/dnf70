/**
 * 血气爆发（大怒气）· 行为：以自身为中心每 0.25s 一段「爆发 独立×6.31」，最后一段「冲击波 独立×28.39」；
 * 有嗜血时持续 5s（20 段），无嗜血时 ※ 2s（8 段）后不再结算。
 */

import { BERSERKER_NUMBERS, BZ, BZ_BUFF } from '../../../../data/characters/berserker';
import type { HitContext, SkillBehavior } from '../behavior';
import type { CombatEntity } from '../../../core/entity';

function maxPulses(attacker: CombatEntity): number {
  const k = BERSERKER_NUMBERS.xueqiBaofa;
  return attacker.buffs.has(BZ_BUFF.shixue) ? k.pulsesWithShixue : k.pulsesWithoutShixue;
}

export const xueqiBaofa: SkillBehavior = {
  skillId: BZ.xueqiBaofa,
  skipHit(n: number, { attacker }: HitContext): boolean {
    return n >= maxPulses(attacker);
  },
  hitSpecAt(n: number, { attacker, spec }: HitContext) {
    const k = BERSERKER_NUMBERS.xueqiBaofa;
    if (n !== maxPulses(attacker) - 1) return undefined;
    return { ...spec, damageFlat: k.finalFlat, hitstopTicks: 8, hitstunTicks: 24, knockbackDistance: 100 };
  },
};
