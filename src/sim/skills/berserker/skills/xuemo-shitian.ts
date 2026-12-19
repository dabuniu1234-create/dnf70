/**
 * 血魔·弑天（85 二觉）· 行为：
 * - 阶段一（frame 0..32）：角色化身原版黑红血魔巨兽向前高速扑咬 360px，
 *   全 Y 轴（整个走廊纵深）捕获并强行拖带路径上的所有非无敌敌人集中汇聚到落点；
 * - 阶段二（frame 32）：落地化作血红蓄能球并瞬间引爆 1.5 秒 30 段高频全屏核爆（半径 680px，对标浴血之怒），
 *   前 29 段零顿帧高频狂轰、第 30 段强浮空 + 2 秒眩晕收尾。
 */

import type { ActiveCast } from '../../../combat/skills';
import type { CombatEntity } from '../../../core/entity';
import { BERSERKER_NUMBERS, BZ, BZ_BUFF } from '../../../../data/characters/berserker';
import type { HitContext, SkillBehavior } from '../behavior';
import type { BerserkerCombatWorld } from '../world';

export const xuemoShitian: SkillBehavior = {
  skillId: BZ.xuemoShitian,
  onCast(world: BerserkerCombatWorld, entity: CombatEntity): void {
    const profile = world.profileOf(entity);
    if (profile) profile.xuemoNukeSpawned = false;
    world.resetXuemoCarry(entity.id);
  },
  onCastFrame(world: BerserkerCombatWorld, entity: CombatEntity, cast: ActiveCast): void {
    const k = BERSERKER_NUMBERS.xuemo;
    const profile = world.profileOf(entity);
    if (cast.frame >= 2 && cast.frame < k.nukeFrame) {
      world.tickXuemoCarry(entity);
    }
    if (profile && !profile.xuemoNukeSpawned && cast.frame >= k.nukeFrame) {
      profile.xuemoNukeSpawned = true;
      // 落地瞬间把全部卷带敌人精准定格在核爆落点中心，再释放 1.5s 30 段全屏核爆
      world.settleXuemoCarryToCenter(entity);
      world.spawnXuemoNuke(entity, cast);
    }
  },
  onCastFinished(world: BerserkerCombatWorld, entity: CombatEntity): void {
    world.resetXuemoCarry(entity.id);
  },
  hitSpecAt(index: number, { spec, castHitIndex }: HitContext) {
    const k = BERSERKER_NUMBERS.xuemo;
    // 前 5 段为突进卷怪近战段
    if (index < k.dashHits) {
      return {
        ...spec,
        damageFlat: k.dashFlat,
        hitstopTicks: 0,
        hitstunTicks: 22,
        knockbackDistance: 0,
        superArmorBreak: 80,
      };
    }
    // 核爆区域 30 段（0..28 高频 0 顿帧狂轰；第 29 段终结重爆 + 浮空 + 2s 眩晕）
    const isFinal = castHitIndex >= k.nukeHits - 1;
    return {
      ...spec,
      damageFlat: isFinal ? k.nukeFinalFlat : k.nukePulseFlat,
      hitstopTicks: isFinal ? 6 : 0,
      hitstunTicks: isFinal ? 120 : 18,
      launchHeight: isFinal ? 110 : 0,
      knockbackDistance: isFinal ? 95 : 0,
      knockdownTicks: isFinal ? 45 : 0,
      superArmorBreak: isFinal ? 200 : 40,
      debuffId: isFinal ? BZ_BUFF.stun : undefined,
    };
  },
};
