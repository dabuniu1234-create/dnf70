/**
 * 普攻四段（bz_basic_1..4）· 行为。
 * 魔狱血刹形态期间，普攻命中附加「特殊出血」（S02：特殊出血 2570）。
 * 汲血之力对普攻的追加固伤（地面 / 空中不同）在伤害函数之后由 BerserkerCombatWorld.applyHit 追加，
 * 见 world.ts 的 basicBonusFixed。
 */

import type { HitOutcome } from '../../../combat/combat';
import { BERSERKER_NUMBERS, BZ, BZ_BUFF } from '../../../../data/characters/berserker';
import type { HitContext, SkillBehavior } from '../behavior';

function onBasicHit(_n: number, ctx: HitContext, outcome: HitOutcome): void {
  if (outcome.missed || outcome.skipped) return;
  if (!ctx.attacker.buffs.has(BZ_BUFF.moyuXuesha)) return;
  ctx.world.applyBuff(ctx.target, ctx.attacker, BERSERKER_NUMBERS.moyu.specialBleedBuffId);
}

export const basicBehaviors: readonly SkillBehavior[] = [BZ.basic1, BZ.basic2, BZ.basic3, BZ.basic4].map((skillId) => ({ skillId, onHitLanded: onBasicHit }));
