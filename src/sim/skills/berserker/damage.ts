/**
 * 狂战士伤害函数（纯规则层，通过 CombatWorldOptions.damage 注入）。
 *
 * 非狂战士攻击者 → 回退默认公式（剑魂等不受影响）。
 * 狂战士攻击者：公式仍是 src/sim/stats 的 computeDamage，补充三项狂战士机制：
 *   1. 面板：buff 力量 / 命中 / 物攻与被动实时数值（血气唤醒 / 鲜血之忆）叠进 buff 层；
 *   2. 固伤追加：汲血之力对普攻 / 崩山击 / 三段斩 / 银光落刃追加 Boss 10,000 血缩放固伤；
 *   3. 条件增幅 %：双刀变体 +26%；嗜血对出血目标（怒气 / 大蹦 / 血剑）；浴血之怒（出血 +15%、HP 每降 1% +1.5%）。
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
import { FORMULA } from '../../stats/types';
import { BERSERKER_NUMBERS, BZ, BZ_BUFF, berserkerPassiveValue } from '../../../data/characters/berserker';
import { baseSkillId, berserkerDynamicParts, berserkerPanelOf, hpPctOf, isBleeding, type BerserkerProfile } from './profile';

/** 条件增幅 %（按技能 / 目标状态 / 自身 HP） */
export function conditionalDamagePct(attacker: CombatEntity, target: CombatEntity, skill: SkillDef): number {
  const base = baseSkillId(skill.id);
  let pct = 0;
  if (base !== skill.id) pct += BERSERKER_NUMBERS.doubleBlade.damagePct;
  const bleeding = isBleeding(target);
  if (bleeding && attacker.buffs.has(BZ_BUFF.shixue)) pct += BERSERKER_NUMBERS.shixue.vsBleed[base] ?? 0;
  if (base === BZ.yuxueZhinu) {
    if (bleeding) pct += BERSERKER_NUMBERS.yuxue.vsBleedPct;
    pct += Math.max(0, 100 - hpPctOf(attacker)) * BERSERKER_NUMBERS.yuxue.pctPerHpLost;
  }
  return pct;
}

/** 汲血之力追加固伤基准（Boss 10,000 血口径，直接叠加到 HitSpec.damageFlat） */
export function jixueBonusFlat(attacker: CombatEntity, skill: SkillDef, profile: BerserkerProfile): number {
  if (!profile.learned.has(BZ.jixueZhili)) return 0;
  const base = baseSkillId(skill.id);
  const value = (key: string): number => berserkerPassiveValue(BZ.jixueZhili, key);
  if (base === BZ.bengshan) return value('bonusBengshanFlat');
  if (base === BZ.triple) return value('bonusTripleFlat');
  if (base === BZ.silver) return value('bonusSilverFlat');
  if (base.startsWith('bz_basic')) return attacker.onGround ? value('bonusBasicGroundFlat') : value('bonusBasicAirFlat');
  return 0;
}

/** 兼容旧导出名：等效独立倍率 k = jixueBonusFlat / 1000 */
export function jixueBonusK(attacker: CombatEntity, skill: SkillDef, profile: BerserkerProfile): number {
  return jixueBonusFlat(attacker, skill, profile) / FORMULA.INDEPENDENT_BASE;
}

function hitOf(attacker: CombatEntity, skill: SkillDef, spec: HitSpec, profile: BerserkerProfile): DamageHit {
  const bonusFlat = jixueBonusFlat(attacker, skill, profile);
  return {
    damageType: spec.damageType,
    percent: spec.damagePercent,
    flat: (spec.damageFlat ?? 0) + bonusFlat,
    fixedScale: spec.fixedScale,
    element: spec.element,
    elements: spec.elements,
  };
}

/** 狂战士伤害函数工厂；profiles 由 BerserkerCombatWorld 持有（WeakMap 即可） */
export function createBerserkerDamage(profiles: { get(entity: CombatEntity): BerserkerProfile | undefined }, fallback: DamageFunction = defaultDamage): DamageFunction {
  return (ctx: DamageContext): DamageResult => {
    const profile = profiles.get(ctx.attacker);
    if (!profile || !ctx.skill) return fallback(ctx);
    const wBonus = resolveWeaponDamageBonus(ctx);
    const hasBonus = wBonus !== EMPTY_WEAPON_DAMAGE_BONUS;
    const rawParts = berserkerDynamicParts(ctx.attacker, profile);
    const parts = hasBonus ? { ...rawParts, layer: addLayers(rawParts.layer, wBonus.bonusLayer) } : rawParts;
    const attackerPanel = berserkerPanelOf(ctx.attacker, ctx.attackerEffects, parts, ctx.antiMagicThreshold);
    const rawTargetPanel = panelOfEntity(ctx.target, EMPTY_EFFECTS, ctx.antiMagicThreshold);
    const targetPanel = wBonus.targetDefShredRatio > 0 ? withDefenseShredRatio(rawTargetPanel, wBonus.targetDefShredRatio) : rawTargetPanel;
    const result = computeDamage(
      { panel: attackerPanel },
      hitOf(ctx.attacker, ctx.skill, ctx.hit, profile),
      { panel: targetPanel },
      ctx.rng,
      {
        skillDamagePct: ctx.modifiers.damagePct + conditionalDamagePct(ctx.attacker, ctx.target, ctx.skill) + wBonus.skillDamagePct,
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
