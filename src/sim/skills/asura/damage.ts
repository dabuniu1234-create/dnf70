/**
 * 阿修罗（天帝）伤害函数（纯规则层，通过 CombatWorldOptions.damage 注入）。
 *
 * 核心规则：
 * 1. 二觉被动「雷神之息」：阿修罗全部技能自动自带光属性（冰/火技能走 ['ice','light'] / ['fire','light'] 双属性，其余强制 'light'）；
 * 2. 面板动态叠加：波动刻印智力、刀魂之卡赞红阵智力/力量、挫折意志智力；
 * 3. 条件增伤：
 *    - 感电增伤（目标持有 as_shock 时 +8%）；
 *    - 破冰增伤（大小爆炎命中 as_freeze 冰冻目标时 +20%）；
 *    - 一觉暗天波动眼变身形态（光翼/天照/闪枪）额外增伤；
 *    - 鬼印珠 / 不动明王阵按实际消耗波动刻印数缩放（5 印 = 1.00×，大地 7 印 = 1.22×）。
 */

import type { CombatEntity } from '../../core/entity';
import { EMPTY_EFFECTS } from '../../core/buffs';
import { defaultDamage, panelOfEntity, withDefenseShredRatio, type DamageContext, type DamageFunction, type DamageResult } from '../../combat/damage';
import { EMPTY_WEAPON_DAMAGE_BONUS, resolveWeaponDamageBonus } from '../../combat/weapon-effects';
import type { HitSpec, SkillDef } from '../../combat/skills';
import { amplifyDamageMultiplier } from '../../stats/amplify-bonus';
import { addLayers } from '../../stats/block';
import { computeDamage } from '../../stats/damage';
import type { DamageHit, Element } from '../../stats/types';
import { AS, AS_BUFF, ASURA_NUMBERS } from '../../../data/characters/asura';
import { asuraBaseSkillId, asuraDynamicLayer, asuraPanelOf, type AsuraProfile } from './profile';

/** 二觉被动「雷神之息」：确保阿修罗全部技能具备光属性（冰/火保留双属性） */
export function withLeishenLightElement(spec: HitSpec): { element?: Element; elements?: readonly Element[] } {
  if (spec.elements && spec.elements.length > 0) {
    if (spec.elements.includes('light')) return { elements: spec.elements };
    return { elements: [...spec.elements, 'light'] };
  }
  if (spec.element && spec.element !== 'light') {
    return { elements: [spec.element, 'light'] };
  }
  return { element: 'light' };
}

/** 阿修罗条件增伤 %（感电 / 破冰 / 一觉变身形态 / 杀意与刻印 Buff 技能攻击力） */
export function asuraConditionalDamagePct(_attacker: CombatEntity, target: CombatEntity, skill: SkillDef): number {
  const base = asuraBaseSkillId(skill.id);
  let pct = 0;
  if (target.buffs.has(AS_BUFF.shock)) {
    pct += ASURA_NUMBERS.leishen.shockBonusPct;
  }
  if (target.buffs.has(AS_BUFF.freeze) && (base === AS.baoyan || base === AS.jiyan)) {
    pct += ASURA_NUMBERS.fire.vsFreezeBonusPct;
  }
  if (skill.id.endsWith('_eye')) {
    pct += ASURA_NUMBERS.antian.eyeVariantBonusPct;
  }
  return pct;
}

function hitOf(spec: HitSpec, markScale: number): DamageHit {
  const el = withLeishenLightElement(spec);
  const scaledFlat = spec.damageFlat !== undefined ? spec.damageFlat * markScale : undefined;
  const scaledPct = spec.damagePercent !== undefined ? spec.damagePercent * markScale : undefined;
  return {
    damageType: spec.damageType,
    percent: scaledPct,
    flat: scaledFlat,
    fixedScale: spec.fixedScale ?? 'int',
    element: el.element,
    elements: el.elements,
  };
}

export function createAsuraDamage(
  profiles: { get(entity: CombatEntity): AsuraProfile | undefined },
  fallback: DamageFunction = defaultDamage,
): DamageFunction {
  return (ctx: DamageContext): DamageResult => {
    const profile = profiles.get(ctx.attacker);
    if (!profile || !ctx.skill) return fallback(ctx);
    const wBonus = resolveWeaponDamageBonus(ctx);
    const hasBonus = wBonus !== EMPTY_WEAPON_DAMAGE_BONUS;
    const dynLayer = asuraDynamicLayer(ctx.attacker, false);
    const combinedLayer = hasBonus ? addLayers(dynLayer, wBonus.bonusLayer) : dynLayer;
    const attackerPanel = asuraPanelOf(ctx.attacker, ctx.attackerEffects, combinedLayer, ctx.antiMagicThreshold);
    const rawTargetPanel = panelOfEntity(ctx.target, EMPTY_EFFECTS, ctx.antiMagicThreshold);
    const targetPanel = wBonus.targetDefShredRatio > 0 ? withDefenseShredRatio(rawTargetPanel, wBonus.targetDefShredRatio) : rawTargetPanel;
    const markScale = profile.activeMarkScale > 0 ? profile.activeMarkScale : 1;
    const buffSkillPct = ctx.attackerEffects.damagePct ?? 0;
    const result = computeDamage(
      { panel: attackerPanel },
      hitOf(ctx.hit, markScale),
      { panel: targetPanel },
      ctx.rng,
      {
        skillDamagePct:
          ctx.modifiers.damagePct +
          buffSkillPct +
          asuraConditionalDamagePct(ctx.attacker, ctx.target, ctx.skill) +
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
              fallbackElement: wBonus.fallbackElement ?? 'light',
            }
          : { fallbackElement: 'light' as Element }),
      },
    );
    return { amount: result.amount, crit: result.crit, breakdown: result };
  };
}
