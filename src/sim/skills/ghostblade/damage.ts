/**
 * 剑影（夜刀神 → 夜见罗刹）伤害函数（纯规则层，通过 CombatWorldOptions.damage 注入）。
 *
 * 核心规则：
 * 1. 二觉被动「夜见罗刹」：全技能自带暗属性（fallbackElement: 'dark'）；
 * 2. 幻鬼共鸣协同：场上存在活跃幻鬼时，本体技能伤害额外 +6%；
 * 3. 一觉被动「夜刀神之魂」：共鸣技能命中附带幽冥剑伤（gb_bleed）或浮空目标时额外 +10% 伤害。
 */

import { EMPTY_EFFECTS } from '../../core/buffs';
import type { CombatEntity } from '../../core/entity';
import { defaultDamage, panelOfEntity, withDefenseShredRatio, type DamageContext, type DamageFunction, type DamageResult } from '../../combat/damage';
import type { HitSpec, SkillDef } from '../../combat/skills';
import { EMPTY_WEAPON_DAMAGE_BONUS, resolveWeaponDamageBonus } from '../../combat/weapon-effects';
import { amplifyDamageMultiplier } from '../../stats/amplify-bonus';
import { computeDamage } from '../../stats/damage';
import type { DamageHit, Element } from '../../stats/types';
import { GB_BUFF } from '../../../data/characters/ghostblade';
import { hasActivePhantom, isGhostbladeResonanceSkill, type GhostbladeProfile } from './profile';

export function ghostbladeConditionalDamagePct(
  profile: GhostbladeProfile,
  target: CombatEntity,
  skill: SkillDef | null,
): number {
  let pct = 0;
  if (hasActivePhantom(profile)) {
    pct += 6;
  }
  if (skill && isGhostbladeResonanceSkill(skill.id) && (target.buffs.has(GB_BUFF.bleed) || target.pos.z > 0)) {
    pct += 10;
  }
  return pct;
}

function hitOf(spec: HitSpec): DamageHit {
  return {
    damageType: spec.damageType,
    percent: spec.damagePercent,
    flat: spec.damageFlat,
    fixedScale: spec.fixedScale,
    element: spec.element ?? 'dark',
    elements: spec.elements,
  };
}

export function createGhostbladeDamage(
  profiles: { get(entity: CombatEntity): GhostbladeProfile | undefined },
  fallback: DamageFunction = defaultDamage,
): DamageFunction {
  return (ctx: DamageContext): DamageResult => {
    const profile = profiles.get(ctx.attacker);
    if (!profile || !ctx.skill) return fallback(ctx);

    const wBonus = resolveWeaponDamageBonus(ctx);
    const hasBonus = wBonus !== EMPTY_WEAPON_DAMAGE_BONUS;
    const attackerPanel = panelOfEntity(ctx.attacker, ctx.attackerEffects, ctx.antiMagicThreshold, hasBonus ? wBonus.bonusLayer : undefined);
    const rawTargetPanel = panelOfEntity(ctx.target, EMPTY_EFFECTS, ctx.antiMagicThreshold);
    const targetPanel = wBonus.targetDefShredRatio > 0 ? withDefenseShredRatio(rawTargetPanel, wBonus.targetDefShredRatio) : rawTargetPanel;
    const buffSkillPct = ctx.attackerEffects.damagePct ?? 0;

    const result = computeDamage(
      { panel: attackerPanel },
      hitOf(ctx.hit),
      { panel: targetPanel },
      ctx.rng,
      {
        skillDamagePct:
          ctx.modifiers.damagePct +
          buffSkillPct +
          ghostbladeConditionalDamagePct(profile, ctx.target, ctx.skill) +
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
