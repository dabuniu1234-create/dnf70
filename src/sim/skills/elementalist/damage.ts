/**
 * 元素师（元素圣灵）伤害函数（纯规则层，通过 CombatWorldOptions.damage 注入）。
 *
 * 核心规则：
 * 1. 动态面板叠加：元素点燃四符文（每枚 +55 INT & +3% 技攻）+ 魔法秀施放速度；
 * 2. 四元素共振：点亮全部 4 枚符文时额外 +12% 技能伤害；
 * 3. 元素集中：目标持有 el_debuff_elem_shred 时，防御视同降低 8%；
 * 4. 蓄力增伤：四系小技能蓄力至满可获得 +30% 独立乘区加成。
 */

import type { CombatEntity } from '../../core/entity';
import { EMPTY_EFFECTS } from '../../core/buffs';
import { defaultDamage, panelOfEntity, withDefenseShredRatio, type DamageContext, type DamageFunction, type DamageResult } from '../../combat/damage';
import { EMPTY_WEAPON_DAMAGE_BONUS, resolveWeaponDamageBonus } from '../../combat/weapon-effects';
import type { HitSpec } from '../../combat/skills';
import { amplifyDamageMultiplier } from '../../stats/amplify-bonus';
import { addLayers } from '../../stats/block';
import { computeDamage } from '../../stats/damage';
import type { DamageHit } from '../../stats/types';
import { EL_BUFF, ELEMENTALIST_NUMBERS } from '../../../data/characters/elementalist';
import { activeRunesOf, elementalistDynamicLayer, elementalistPanelOf, type ElementalistProfile } from './profile';

export function elementalistConditionalDamagePct(attacker: CombatEntity): number {
  const runes = activeRunesOf(attacker);
  return runes.count >= 4 ? ELEMENTALIST_NUMBERS.burnSystem.fourRuneBonusPct : 0;
}

function hitOf(spec: HitSpec): DamageHit {
  return {
    damageType: spec.damageType,
    percent: spec.damagePercent,
    flat: spec.damageFlat,
    fixedScale: spec.fixedScale ?? 'int',
    element: spec.element,
    elements: spec.elements,
  };
}

export function createElementalistDamage(
  profiles: { get(entity: CombatEntity): ElementalistProfile | undefined },
  fallback: DamageFunction = defaultDamage,
): DamageFunction {
  return (ctx: DamageContext): DamageResult => {
    const profile = profiles.get(ctx.attacker);
    if (!profile || !ctx.skill) return fallback(ctx);
    const wBonus = resolveWeaponDamageBonus(ctx);
    const hasBonus = wBonus !== EMPTY_WEAPON_DAMAGE_BONUS;
    const dynLayer = elementalistDynamicLayer(ctx.attacker, false);
    const combinedLayer = hasBonus ? addLayers(dynLayer, wBonus.bonusLayer) : dynLayer;
    const attackerPanel = elementalistPanelOf(ctx.attacker, ctx.attackerEffects, combinedLayer, ctx.antiMagicThreshold);
    const rawTargetPanel = panelOfEntity(ctx.target, EMPTY_EFFECTS, ctx.antiMagicThreshold);
    const shredRatio = ctx.target.buffs.has(EL_BUFF.elemShred) ? ELEMENTALIST_NUMBERS.elemMastery.shredDefPct / 100 : 0;
    const totalShred = Math.min(0.6, shredRatio + wBonus.targetDefShredRatio);
    const targetPanel = totalShred > 0 ? withDefenseShredRatio(rawTargetPanel, totalShred) : rawTargetPanel;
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
          elementalistConditionalDamagePct(ctx.attacker) +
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
              fallbackElement: wBonus.fallbackElement,
            }
          : {}),
      },
    );
    return { amount: result.amount, crit: result.crit, breakdown: result };
  };
}
