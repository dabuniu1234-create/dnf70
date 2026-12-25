/**
 * 枪炮师（狂暴者 → 毁灭者）伤害函数（纯规则层，通过 CombatWorldOptions.damage 注入）。
 */

import type { CombatEntity } from '../../core/entity';
import { EMPTY_EFFECTS } from '../../core/buffs';
import { defaultDamage, panelOfEntity, withDefenseShredRatio, type DamageContext, type DamageFunction, type DamageResult } from '../../combat/damage';
import { EMPTY_WEAPON_DAMAGE_BONUS, resolveWeaponDamageBonus } from '../../combat/weapon-effects';
import type { HitSpec, SkillDef } from '../../combat/skills';
import { amplifyDamageMultiplier } from '../../stats/amplify-bonus';
import { addLayers } from '../../stats/block';
import { computeDamage } from '../../stats/damage';
import type { DamageHit } from '../../stats/types';
import { LN, LN_BUFF } from '../../../data/characters/launcher';
import { launcherBaseSkillId, launcherDynamicLayer, launcherPanelOf, type LauncherProfile } from './profile';

function hitOf(spec: HitSpec): DamageHit {
  return {
    damageType: spec.damageType,
    percent: spec.damagePercent,
    flat: spec.damageFlat,
    fixedScale: spec.fixedScale ?? 'str',
    element: spec.element,
    elements: spec.elements,
  };
}

export function launcherConditionalDamagePct(_attacker: CombatEntity, target: CombatEntity, skill: SkillDef): number {
  const base = launcherBaseSkillId(skill.id);
  let pct = 0;
  if (target.buffs.has(LN_BUFF.shock) && (base === LN.laser || base === LN.x1Quantum || base === LN.satelliteBeam || base === LN.busterBeam)) {
    pct += 5;
  }
  return pct;
}

export function createLauncherDamage(
  profiles: { get(entity: CombatEntity): LauncherProfile | undefined },
  fallback: DamageFunction = defaultDamage,
): DamageFunction {
  return (ctx: DamageContext): DamageResult => {
    const profile = profiles.get(ctx.attacker);
    if (!profile || !ctx.skill) return fallback(ctx);
    const wBonus = resolveWeaponDamageBonus(ctx);
    const hasBonus = wBonus !== EMPTY_WEAPON_DAMAGE_BONUS;
    const dynLayer = launcherDynamicLayer(ctx.attacker);
    const combinedLayer = hasBonus ? addLayers(dynLayer, wBonus.bonusLayer) : dynLayer;
    const attackerPanel = launcherPanelOf(ctx.attacker, ctx.attackerEffects, combinedLayer, ctx.antiMagicThreshold);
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
          launcherConditionalDamagePct(ctx.attacker, ctx.target, ctx.skill) +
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
              fallbackElement: wBonus.fallbackElement ?? 'fire',
            }
          : { fallbackElement: 'fire' }),
      },
    );
    return { amount: result.amount, crit: result.crit, breakdown: result };
  };
}
