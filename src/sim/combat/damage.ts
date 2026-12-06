/**
 * 伤害接口（纯规则层）。
 *
 * CombatWorld 不内置公式：通过 DamageFunction 注入。默认实现按 docs/design/70/formulas.md：
 *   基础 = 固定伤害 + 技能% × 面板攻击（物理 / 魔法）/ 100
 *   最终 = 基础 × (1 + 修改器伤害% + 蓄力加成%) × (1 − 防御减伤) × (暴击 1.5)
 *   防御减伤 = 防御 / (防御 + 攻击方等级 × 200)
 * 后续 formulas.ts（属强 / 黄字 / 白字 / 破招 / 抗魔）在这里替换即可。
 */

import type { CombatEntity } from '../core/entity';
import type { Rng } from '../rng';
import type { HitSpec, SkillDef, SkillModifiers } from './skills';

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
  rng: Rng;
}

export interface DamageResult {
  amount: number;
  crit: boolean;
}

export type DamageFunction = (ctx: DamageContext) => DamageResult;

/** 防御减伤率（formulas §2.3）：1 − 防御/(防御 + 等级×200) 中的减伤部分 */
export function defenseReduction(defense: number, attackerLevel: number): number {
  if (!(defense > 0)) return 0;
  return defense / (defense + Math.max(1, attackerLevel) * 200);
}

export const defaultDamage: DamageFunction = (ctx) => {
  const atk = ctx.hit.damageType === 'magical' ? ctx.attacker.magicalAtk : ctx.attacker.physicalAtk;
  const base = (ctx.hit.damageFlat ?? 0) + ((ctx.hit.damagePercent ?? 0) / 100) * atk;
  const crit = ctx.rng.chance(ctx.attacker.critChance);
  let amount = base * (1 + (ctx.modifiers.damagePct + ctx.chargeBonusPct) / 100);
  if (ctx.hit.damageType !== 'true') amount *= 1 - defenseReduction(ctx.target.defense, ctx.attacker.level);
  amount *= 1 - ctx.targetDefensePct / 100;
  if (crit) amount *= 1.5;
  return { amount: Math.max(1, Math.round(amount)), crit };
};
