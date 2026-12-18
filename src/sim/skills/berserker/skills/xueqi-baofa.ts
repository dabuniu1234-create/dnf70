/**
 * 血气爆发（70EX，大怒气）· 行为：
 * 重构规格 §2.2：嗜血已改为进图常驻，为避免“无嗜血 8 段 / 常驻嗜血 20 段”的 2.5 倍失控膨胀，
 * 统一以完整 20 段喷发（1.8402）+ 第 21 段终结冲击波（8.2796，高浮空重击飞）作为标准形态。
 */

import { BERSERKER_NUMBERS, BZ } from '../../../../data/characters/berserker';
import type { HitContext, SkillBehavior } from '../behavior';

export const xueqiBaofa: SkillBehavior = {
  skillId: BZ.xueqiBaofa,
  skipHit(n: number): boolean {
    return n >= BERSERKER_NUMBERS.xueqiBaofa.totalPulses;
  },
  hitSpecAt(n: number, { spec }: HitContext) {
    const k = BERSERKER_NUMBERS.xueqiBaofa;
    if (n === 0) {
      return { ...spec, hitstopTicks: 3, launchHeight: 45, knockbackDistance: 4 };
    }
    if (n !== k.totalPulses - 1) return undefined;
    return {
      ...spec,
      damageFlat: k.finalFlat,
      hitstopTicks: 5,
      hitstunTicks: 24,
      launchHeight: 75,
      knockbackDistance: 95,
      knockdownTicks: 45,
      superArmorBreak: 100,
    };
  },
};
