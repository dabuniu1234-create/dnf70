/**
 * 伤害接口（纯规则层）—— 战斗核心与属性 / 公式层（src/sim/stats）之间的适配器。
 *
 * CombatWorld 不内置公式：通过 DamageFunction 注入。默认实现 defaultDamage：
 *   1. 实体 → 面板：有 StatBlock（entity.block）走 formulas.md 全公式；没有则由扁平字段拼最小面板（简化公式，向后兼容）；
 *   2. 面板 + HitSpec + 异界套修改器 + 蓄力 + 目标 buff 减伤 + 抗魔门槛 + 武器强化 / 增幅乘区（attacker.weaponAmplify → amplifyDamageMultiplier）
 *      → computeDamage()（src/sim/stats/damage.ts）；
 *   3. 返回 { amount, crit, breakdown }，combat 只读 amount / crit，breakdown 供飘字 / 调试 / 测试对照手算。
 * 公式与算例：docs/design/70/formulas-impl.md；接口：docs/api/stats.md。
 */

import { EMPTY_EFFECTS, type AggregatedEffects } from '../core/buffs';
import type { CombatEntity } from '../core/entity';
import type { Rng } from '../rng';
import { addLayers, createBlock, defineLayer, layerFromBuffEffects, withLayer } from '../stats/block';
import { amplifyDamageMultiplier } from '../stats/amplify-bonus';
import { computeDamage, type DamageBreakdown } from '../stats/damage';
import { computePanel } from '../stats/panel';
import type { DamageHit, StatLayer, StatPanel } from '../stats/types';
import type { HitSpec, SkillDef, SkillModifiers } from './skills';
import { EMPTY_WEAPON_DAMAGE_BONUS, resolveWeaponDamageBonus } from './weapon-effects';

export interface DamageContext {
  attacker: CombatEntity;
  target: CombatEntity;
  skill: SkillDef | null;
  hit: HitSpec;
  modifiers: SkillModifiers;
  /** 蓄力加成（%） */
  chargeBonusPct: number;
  /** 目标 buff 聚合后的防御性减伤（%） */
  targetDefensePct: number;
  /** 攻击者 buff 聚合：atkAdd → 武器物攻类（受力量放大）、critAdd → 暴击、damagePct → 黄字 */
  attackerEffects: AggregatedEffects;
  /** 地下城抗魔门槛（formulas §6）；undefined = 不结算 */
  antiMagicThreshold?: number;
  /** 破招（由 CombatWorld 按 counterHits 判定后给出；缺省 = 目标出手中） */
  counter: boolean;
  rng: Rng;
}

export interface DamageResult {
  amount: number;
  crit: boolean;
  /** 结算明细（各乘区取值） */
  breakdown?: DamageBreakdown;
}

export type DamageFunction = (ctx: DamageContext) => DamageResult;

/** 默认破招判定（一期简化 ※）：目标正处于攻击 / 技能动作中 → ×1.25。CombatWorldOptions.counterHits 可关闭或替换 */
export function isCounterHit(target: CombatEntity): boolean {
  return target.state === 'attack' || target.state === 'skill';
}

/**
 * 实体 → 面板。
 * - 有 block：buff 层 = block.buff（常驻）+ 实体 BuffRuntime 聚合（动态），按 formulas 全公式换算；
 * - 无 block：扁平字段拼最小面板——物攻 / 魔攻即面板（四维 0 → 倍率 1）、暴击同值、物魔防同值、属强属抗 0。
 */
export function panelOfEntity(
  entity: CombatEntity,
  effects: AggregatedEffects = EMPTY_EFFECTS,
  antiMagicThreshold?: number,
  extraLayer?: StatLayer,
): StatPanel {
  const baseDynamic = layerFromBuffEffects(effects);
  const dynamic = extraLayer ? addLayers(baseDynamic, extraLayer) : baseDynamic;
  const block = entity.block
    ? withLayer(entity.block, 'buff', addLayers(entity.block.buff, dynamic))
    : createBlock({
        level: entity.level,
        base: addLayers(
          defineLayer({
            hp: entity.maxHp,
            mp: entity.maxMp,
            weaponPhys: entity.physicalAtk,
            weaponMag: entity.magicalAtk,
            pcrit: entity.critChance * 100,
            mcrit: entity.critChance * 100,
            pdef: entity.defense,
            mdef: entity.defense,
          }),
          dynamic,
        ),
      });
  return computePanel(block, { antiMagicThreshold });
}

/** 按比例削减目标双防（武器破甲 / 诅咒） */
export function withDefenseShredRatio(panel: StatPanel, ratio: number): StatPanel {
  if (!(ratio > 0)) return panel;
  const keep = Math.max(0, 1 - Math.min(0.9, ratio));
  return { ...panel, pdef: Math.round(panel.pdef * keep), mdef: Math.round(panel.mdef * keep) };
}

function hitOf(spec: HitSpec): DamageHit {
  return {
    damageType: spec.damageType,
    percent: spec.damagePercent,
    flat: spec.damageFlat,
    fixedScale: spec.fixedScale,
    element: spec.element,
    elements: spec.elements,
  };
}

/** 默认伤害函数：formulas.md §2 全公式（面板来自实体的 StatBlock；没有 block 时退化为扁平字段）+ 武器增幅乘区 + 武器特殊效果 */
export const defaultDamage: DamageFunction = (ctx) => {
  const wBonus = resolveWeaponDamageBonus(ctx);
  const hasBonus = wBonus !== EMPTY_WEAPON_DAMAGE_BONUS;
  const attackerPanel = panelOfEntity(ctx.attacker, ctx.attackerEffects, ctx.antiMagicThreshold, hasBonus ? wBonus.bonusLayer : undefined);
  const rawTargetPanel = panelOfEntity(ctx.target, EMPTY_EFFECTS, ctx.antiMagicThreshold);
  const targetPanel = wBonus.targetDefShredRatio > 0 ? withDefenseShredRatio(rawTargetPanel, wBonus.targetDefShredRatio) : rawTargetPanel;
  const result = computeDamage(
    { panel: attackerPanel },
    hitOf(ctx.hit),
    { panel: targetPanel },
    ctx.rng,
    {
      skillDamagePct: ctx.modifiers.damagePct + wBonus.skillDamagePct,
      chargePct: ctx.chargeBonusPct,
      counter: ctx.counter,
      targetDefensePct: ctx.targetDefensePct,
      // 武器增幅：最终伤害 × 乘区（所有乘区之后、白字之前）；只读攻击者的武器部位增幅（amplify-rework-spec §2）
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
