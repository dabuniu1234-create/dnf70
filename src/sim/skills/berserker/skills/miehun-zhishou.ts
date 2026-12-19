/**
 * 灭魂之手（大抓头 / 60EX）· 行为：
 * - 无论是否抓到敌人动作均完整执行 + 1s 无敌（SkillDef.invulnerableTicks = 60）+ 全程霸体；
 * - 第 5..25 帧快速吸取 5 段（1.8897，对出血 2.8328）；
 * - 第 26 帧松手并向前方生成持续 1.3 秒（78 tick）的黑墨白浪爆焰喷发区域（13 段：前 12 段原地压制不浮空 + 末段沿抓头方向水平前冲 100px 不浮空）；
 * - 力量 +330（10s）由 BERSERKER_CAST_RULES.buffOnFinish 施加。
 */

import type { ActiveCast } from '../../../combat/skills';
import type { CombatEntity } from '../../../core/entity';
import { BERSERKER_NUMBERS, BZ } from '../../../../data/characters/berserker';
import type { HitContext, SkillBehavior } from '../behavior';
import { isBleeding } from '../profile';
import type { BerserkerCombatWorld } from '../world';

export const miehunZhishou: SkillBehavior = {
  skillId: BZ.miehunZhishou,
  onCastFrame(world: BerserkerCombatWorld, entity: CombatEntity, cast: ActiveCast): void {
    const k = BERSERKER_NUMBERS.miehun;
    if (cast.frame === k.sprayFrame) {
      // 结束抓取锁定，立即向前方持续喷发 1.3 秒黑墨白浪爆焰
      for (const other of world.entities) {
        if (other.grabbedById === entity.id) other.grabbedById = undefined;
      }
      world.spawnMiehunSpray(entity);
    }
  },
  hitSpecAt(index: number, { target, spec }: HitContext) {
    const k = BERSERKER_NUMBERS.miehun;
    if (index < k.absorbHits) return { ...spec, damageFlat: isBleeding(target) ? k.absorbFlatVsBleed : k.absorbFlat };
    const sprayIdx = index - k.absorbHits;
    const last = sprayIdx >= k.sprayHits - 1;
    return {
      ...spec,
      damageFlat: last ? k.sprayFinalFlat : k.sprayFlat,
      grabTicks: 0,
      hitstopTicks: last ? 6 : 0,
      hitstunTicks: last ? 26 : 16,
      launchHeight: 0,
      knockbackDistance: last ? 100 : 0,
      knockdownTicks: 0,
      superArmorBreak: last ? 100 : 40,
    };
  },
  onHitLanded(index: number, { target }: HitContext) {
    const k = BERSERKER_NUMBERS.miehun;
    if (index >= k.absorbHits && target.vel.z > 0) {
      // 喷发全程与终结均只向前水平冲击，不造成浮空
      target.vel.z = 0;
    }
  },
};
