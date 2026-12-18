/**
 * 血气之刃（血剑）· 行为：
 * - 前冲刺击 2 段（2.8656 × 2，低击退锁住目标）；
 * - 核心硬规则（重构规格 §3.1）：无论刺击是否碰到敌人，到达突进终点（autoExplodeFrame）、
 *   动作结束兜底或玩家二次按键主动引爆时，均必然在剑尖触发全额血爆（30.8236，高浮空重击飞）。
 */

import type { ActiveCast } from '../../../combat/skills';
import type { CombatEntity } from '../../../core/entity';
import type { Action } from '../../../input';
import { BERSERKER_NUMBERS, BZ } from '../../../../data/characters/berserker';
import type { CastFinishedInfo, SkillBehavior } from '../behavior';
import type { BerserkerCombatWorld } from '../world';

export const xuejian: SkillBehavior = {
  skillId: BZ.xuejian,
  onCast(world: BerserkerCombatWorld, entity: CombatEntity): void {
    const profile = world.profileOf(entity);
    if (profile) profile.xuejianExploded = false;
  },
  onCastFrame(world: BerserkerCombatWorld, entity: CombatEntity, cast: ActiveCast, _held: ReadonlySet<Action> | undefined): void {
    const profile = world.profileOf(entity);
    if (!profile || profile.xuejianExploded) return;
    if (cast.frame >= BERSERKER_NUMBERS.xuejian.autoExplodeFrame) {
      world.triggerXuejianExplosion(entity, cast);
    }
  },
  onCastFinished(world: BerserkerCombatWorld, entity: CombatEntity, info: CastFinishedInfo): void {
    const profile = world.profileOf(entity);
    if (!profile || profile.xuejianExploded) return;
    world.triggerXuejianExplosion(entity, info.cast);
  },
};
