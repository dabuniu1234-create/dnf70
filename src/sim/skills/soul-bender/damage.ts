/**
 * 鬼泣（黑暗君主）伤害函数（纯规则层，通过 CombatWorldOptions.damage 注入）。
 *
 * 核心规则：
 * 1. 刀魂之卡赞红阵：动态叠加智力/力量 +180；
 * 2. 侵蚀之普戾蒙绿阵：削减目标魔法防御 18%（withDefenseShredRatio）；
 * 3. 被动「暗月降临」+10% 暗属性伤害、「恐慌」+6% 暗伤；
 * 4. 残影之凯贾状态下「鬼斩」+25% 伤害；
 * 5. 一觉「第七鬼神：邪神之怖拉修」吞噬鬼阵每阵 +12% 伤害。
 */

import type { CombatEntity } from '../../core/entity';
import { EMPTY_EFFECTS } from '../../core/buffs';
import {
  defaultDamage,
  panelOfEntity,
  withDefenseShredRatio,
  type DamageContext,
  type DamageFunction,
  type DamageResult,
} from '../../combat/damage';
import { EMPTY_WEAPON_DAMAGE_BONUS, resolveWeaponDamageBonus } from '../../combat/weapon-effects';
import type { HitSpec, SkillDef } from '../../combat/skills';
import { amplifyDamageMultiplier } from '../../stats/amplify-bonus';
import { addLayers } from '../../stats/block';
import { computeDamage } from '../../stats/damage';
import type { DamageHit, Element } from '../../stats/types';
import { SB, SB_BUFF, SOUL_BENDER_NUMBERS } from '../../../data/characters/soul-bender';
import { soulBenderBaseSkillId, soulBenderDynamicLayer, soulBenderPanelOf, type SoulBenderProfile } from './profile';

export function soulBenderConditionalDamagePct(
  attacker: CombatEntity,
  target: CombatEntity,
  skill: SkillDef,
  hit: HitSpec,
  profile: SoulBenderProfile,
): number {
  const base = soulBenderBaseSkillId(skill.id);
  let pct = 0;

  const isShadow = hit.element === 'dark' || (hit.elements?.includes('dark') ?? false) || (!hit.element && !hit.elements);
  if (isShadow) {
    pct += SOUL_BENDER_NUMBERS.darkMoon.shadowBonusPct;
    if (target.buffs.has(SB_BUFF.fear)) {
      pct += SOUL_BENDER_NUMBERS.fear.shadowBonusPct;
    }
  }
  if (base === SB.ghostSlash && attacker.buffs.has(SB_BUFF.keiGa)) {
    pct += SOUL_BENDER_NUMBERS.ghostSlash.keigaDriveBonusPct;
  }
  if (base === SB.blache && profile.pendingBlacheBonusPct > 0) {
    pct += profile.pendingBlacheBonusPct;
  }
  return pct;
}

function hitOf(spec: HitSpec, scale: number): DamageHit {
  return {
    damageType: spec.damageType,
    percent: spec.damagePercent !== undefined ? spec.damagePercent * scale : undefined,
    flat: spec.damageFlat !== undefined ? spec.damageFlat * scale : undefined,
    fixedScale: spec.fixedScale ?? 'int',
    element: spec.element ?? 'dark',
    elements: spec.elements,
  };
}

export function createSoulBenderDamage(
  profiles: { get(entity: CombatEntity): SoulBenderProfile | undefined },
  fallback: DamageFunction = defaultDamage,
): DamageFunction {
  return (ctx: DamageContext): DamageResult => {
    const profile = profiles.get(ctx.attacker);
    if (!profile || !ctx.skill) return fallback(ctx);
    const wBonus = resolveWeaponDamageBonus(ctx);
    const hasBonus = wBonus !== EMPTY_WEAPON_DAMAGE_BONUS;
    const dynLayer = soulBenderDynamicLayer(ctx.attacker, false);
    const combinedLayer = hasBonus ? addLayers(dynLayer, wBonus.bonusLayer) : dynLayer;
    const attackerPanel = soulBenderPanelOf(ctx.attacker, ctx.attackerEffects, combinedLayer, ctx.antiMagicThreshold);

    const rawTargetPanel = panelOfEntity(ctx.target, EMPTY_EFFECTS, ctx.antiMagicThreshold);
    const bremenShred = ctx.target.buffs.has(SB_BUFF.bremen) ? SOUL_BENDER_NUMBERS.bremen.mdefShredRatio : 0;
    const totalShred = Math.min(0.6, bremenShred + wBonus.targetDefShredRatio);
    const targetPanel = totalShred > 0 ? withDefenseShredRatio(rawTargetPanel, totalShred) : rawTargetPanel;

    const scale = profile.activeDamageScale > 0 ? profile.activeDamageScale : 1;
    const buffSkillPct = ctx.attackerEffects.damagePct ?? 0;

    const result = computeDamage(
      { panel: attackerPanel },
      hitOf(ctx.hit, scale),
      { panel: targetPanel },
      ctx.rng,
      {
        skillDamagePct:
          ctx.modifiers.damagePct +
          buffSkillPct +
          soulBenderConditionalDamagePct(ctx.attacker, ctx.target, ctx.skill, ctx.hit, profile) +
          wBonus.skillDamagePct,
        chargePct: ctx.chargeBonusPct,
        counter: ctx.counter,
        targetDefensePct: ctx.targetDefensePct,
        amplifyMultiplier: amplifyDamageMultiplier(ctx.attacker.weaponAmplify ?? 0),
        alwaysHit: true,
        ...(hasBonus
          ? {
              critDamageBonusPct: wBonus.critDamageBonusPct,
              counterDamageBonusPct: wBonus.counterDamageBonusPct,
              extraDamagePct: wBonus.extraDamagePct,
              extraAdditionalPct: wBonus.extraAdditionalPct,
              extraAdditionalFlat: wBonus.extraAdditionalFlat,
              fallbackElement: wBonus.fallbackElement ?? 'dark',
            }
          : { fallbackElement: 'dark' as Element }),
      },
    );
    return { amount: result.amount, crit: result.crit, breakdown: result };
  };
}
