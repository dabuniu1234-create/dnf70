/**
 * 狂战士被动（纯规则层）：血气唤醒 / 鲜血之忆（每步重算）、汲血之力（吸血）、暴走（被击叠怒气）。
 * 血气旺盛 / 重甲专精 / 巨剑精通 是纯数据：出血 debuff 直接挂在技能上，专精进画像面板。
 */

import { isAlive, type CombatEntity } from '../../core/entity';
import { BERSERKER_NUMBERS, BZ, BZ_BUFF, berserkerPassiveValue } from '../../../data/characters/berserker';
import { berserkerStats, hpPctOf, isBleeding, lifestealCapOf, type BerserkerProfile, type BerserkerStats } from './profile';
import type { BerserkerCombatWorld } from './world';

function passiveNumber(id: string, key: string): number {
  return berserkerPassiveValue(id, key);
}

function lerp(min: number, max: number, t: number): number {
  return min + (max - min) * t;
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

/** 每步重算：血气唤醒（HP < 40%：力量 / 攻移速 / 回避随失血线性增强）与鲜血之忆（800px 内每个出血敌 力量 +71、命中 +1.4%，叠 5） */
export function updatePassives(world: BerserkerCombatWorld, entity: CombatEntity, profile: BerserkerProfile): void {
  const p = profile.passives;
  const hp = hpPctOf(entity);

  if (profile.learned.has(BZ.xueqiHuanxing)) {
    const threshold = passiveNumber(BZ.xueqiHuanxing, 'thresholdHpPct');
    if (hp < threshold) {
      const t = clamp01((threshold - hp) / threshold);
      p.huanxingStr = lerp(passiveNumber(BZ.xueqiHuanxing, 'strMin'), passiveNumber(BZ.xueqiHuanxing, 'strMax'), t);
      p.huanxingSpeedPct = lerp(passiveNumber(BZ.xueqiHuanxing, 'speedMin'), passiveNumber(BZ.xueqiHuanxing, 'speedMax'), t);
      p.huanxingAvoidPct = lerp(passiveNumber(BZ.xueqiHuanxing, 'avoidMin'), passiveNumber(BZ.xueqiHuanxing, 'avoidMax'), t);
      p.huanxingActive = true;
    } else {
      p.huanxingStr = 0;
      p.huanxingSpeedPct = 0;
      p.huanxingAvoidPct = 0;
      p.huanxingActive = false;
    }
  }
  const marked = entity.buffs.has(BZ_BUFF.huanxing);
  if (p.huanxingActive && !marked) world.applyBuff(entity, entity, BZ_BUFF.huanxing);
  else if (!p.huanxingActive && marked) entity.buffs.remove(BZ_BUFF.huanxing);

  let bleeding = 0;
  if (profile.learned.has(BZ.xianxueZhiyi)) {
    const radius = passiveNumber(BZ.xianxueZhiyi, 'radius');
    for (const other of world.entities) {
      if (other.team === entity.team || !isAlive(other) || !isBleeding(other)) continue;
      if (Math.hypot(other.pos.x - entity.pos.x, other.pos.y - entity.pos.y) <= radius) bleeding++;
    }
  }
  p.xianxueBleedingTargets = bleeding;
  const stacks = Math.min(passiveNumber(BZ.xianxueZhiyi, 'maxStacks'), bleeding);
  p.xianxueStr = passiveNumber(BZ.xianxueZhiyi, 'strPerTarget') * stacks;
  p.xianxueHitPct = passiveNumber(BZ.xianxueZhiyi, 'hitPerTarget') * stacks;

  // 面板物攻同步（HUD / 其它系统读 physicalAtk）
  entity.physicalAtk = berserkerStats(entity, profile, world.buffs).panel.physicalAtk;
}

/** 汲血之力：按伤害比例吸血（非双刀 26% / 双刀 53%）+ 嗜血固定值；单次不超过 ※ 最大 HP 的 2%。返回实际回复量。 */
export function applyLifesteal(entity: CombatEntity, profile: BerserkerProfile, stats: BerserkerStats, damage: number): number {
  if (stats.lifestealPct <= 0 && stats.lifestealFlat <= 0) return 0;
  const raw = Math.round((damage * stats.lifestealPct) / 100 + stats.lifestealFlat);
  const heal = Math.min(lifestealCapOf(entity), raw);
  if (heal <= 0 || entity.hp <= 0 || entity.hp >= entity.maxHp) return 0;
  const real = Math.min(heal, entity.maxHp - entity.hp);
  entity.hp += real;
  profile.stats.lifestealHealed += real;
  return real;
}

/** 暴走期间被击：叠一层「暴走·怒气」（力量 +98，15s，最多 5） */
export function applyBaozouRage(world: BerserkerCombatWorld, target: CombatEntity): void {
  if (!target.buffs.has(BZ_BUFF.baozou)) return;
  world.applyBuff(target, target, BERSERKER_NUMBERS.baozou.rageBuffId);
}
