/**
 * 强化（凯丽）· 纯规则层（docs/design/70/formulas.md §3）。
 *
 * - 成功率表 §3.1（S21 高，两处来源一致）；+1~+3 100%，之后逐级下降；
 * - 失败规则 §3.2：目标 +1~+7 等级不变（取多数说），目标 +8~+10 归 0，目标 +11 以上破碎；
 * - 无视防御攻击力 §3.3：原版待确认，用本项目 ※ 表（+12 = 232，与 §7「无视（+12 强化）232」一致）；
 * - 费用 §3.4：炉岩碳 = 目标等级 N 个；金币 ※ = 等级 × 稀有度系数 × 目标等级² × 1000 × ENHANCE_GOLD_SCALE（2026-12-11 起 ÷ 100）。
 * 强化同时增加物攻 / 魔攻的无视部分（面板里 ignoreAtk 物魔通用）；首饰 / 辅助 / 魔法石不能强化，红字装备只能增幅。
 */

import type { Rng } from '../rng';
import { withInstance } from './registry';
import type { ItemDef, ItemInstance, Wallet } from './types';
import { ENHANCEABLE_SLOTS, RARITY_COST_FACTOR } from './types';

/** 无视表到 +15（§3.3 ※），成功率表到 +15→+16 但无视无数据，故上限 +15 */
export const ENHANCE_MAX = 15;

/** 目标等级 → 成功率（%）（§3.1） */
export const ENHANCE_SUCCESS_RATE: Readonly<Record<number, number>> = Object.freeze({
  1: 100,
  2: 100,
  3: 100,
  4: 95,
  5: 90,
  6: 80,
  7: 75,
  8: 62.1,
  9: 53.7,
  10: 41.4,
  11: 33.9,
  12: 28,
  13: 20.7,
  14: 17.3,
  15: 13.6,
});

/** 强化等级 → 无视防御攻击力（§3.3 ※ 设计表：+10 以上每级增量约为上一级的 70%） */
export const ENHANCE_IGNORE_ATK: readonly number[] = Object.freeze([0, 6, 12, 20, 30, 42, 56, 72, 92, 116, 146, 184, 232, 292, 366, 456]);

export function enhanceIgnoreAtk(level: number): number {
  const index = Math.max(0, Math.min(ENHANCE_MAX, Math.floor(level)));
  return ENHANCE_IGNORE_ATK[index] ?? 0;
}

export function enhanceSuccessRate(target: number): number {
  return ENHANCE_SUCCESS_RATE[target] ?? 0;
}

/**
 * 强化 / 增幅金币费用的缩放（用户 2026-12-11 定：÷ 100）。
 * §3.4 的 ※ 公式「等级 × 稀有度系数 × 目标等级² × 1000」是照原版后期经济量级估的：65 级 SS +12 → +13 一次要 2,746 万金币，
 * 而一期角色手里只有 100 ~ 5,000 万金币，强化 / 增幅根本点不动。缩放后同一次 27.5 万。
 * 公式形状（随装备等级、稀有度、目标等级平方上升）不变；要再调贵 / 调便宜只改这一个常量（增幅金币沿用本函数，一并生效）。
 */
export const ENHANCE_GOLD_SCALE = 0.01;

/** 目标等级 N 的材料与金币（§3.4；金币 = ※ 公式 × ENHANCE_GOLD_SCALE） */
export function enhanceCost(def: ItemDef, target: number): { luyan: number; gold: number } {
  const itemLevel = Math.max(1, def.itemLevel ?? def.level);
  const t = Math.max(1, target);
  const baseGold = Math.round(itemLevel * (RARITY_COST_FACTOR[def.rarity] ?? 1) * t * t * 1000);
  return { luyan: t, gold: Math.round(baseGold * ENHANCE_GOLD_SCALE) };
}

/** 失败规则（§3.2）按目标等级 */
export type EnhanceFailureRule = 'keep' | 'reset' | 'break';

export function enhanceFailureRule(target: number): EnhanceFailureRule {
  if (target <= 7) return 'keep';
  if (target <= 10) return 'reset';
  return 'break';
}

export interface EnhancePreview {
  readonly ok: boolean;
  readonly reason?: string;
  readonly target: number;
  readonly rate: number;
  readonly cost: { luyan: number; gold: number };
  readonly ignoreNow: number;
  readonly ignoreNext: number;
  readonly failure: EnhanceFailureRule;
}

/** 炉岩碳材料 id（数据表 src/data/equipment/materials.ts） */
export const MATERIAL_LUYAN = 'mat_luyan';
/** 装备强化保护券材料 id（+11 及以上强化失败防破碎） */
export const MATERIAL_ENHANCE_GUARD = 'mat_enhance_guard';

export interface EnhanceOptions {
  /** 是否使用装备强化保护券（仅当 failure === 'break' 且持有 ≥ 1 时生效） */
  useProtection?: boolean;
}

/** 能否强化：部位可强化、非红字、未到上限、材料与金币足够 */
export function previewEnhance(instance: ItemInstance, def: ItemDef, wallet: Wallet): EnhancePreview {
  const target = instance.enhance + 1;
  const base = { target, ignoreNow: enhanceIgnoreAtk(instance.enhance), ignoreNext: enhanceIgnoreAtk(target), cost: enhanceCost(def, target), failure: enhanceFailureRule(target), rate: enhanceSuccessRate(target) };
  const reject = (reason: string): EnhancePreview => ({ ...base, ok: false, reason });
  if (def.category !== 'equipment' || !def.slot || !ENHANCEABLE_SLOTS.includes(def.slot)) return reject('该部位不能强化（首饰 / 辅助装备 / 魔法石只能增幅）');
  if (instance.redStat || instance.amplify > 0) return reject('红字装备只能找克伦特增幅');
  if (instance.enhance >= ENHANCE_MAX) return reject(`已到强化上限 +${ENHANCE_MAX}`);
  if ((wallet.materials[MATERIAL_LUYAN] ?? 0) < base.cost.luyan) return reject(`炉岩碳不足（需要 ${base.cost.luyan}）`);
  if (wallet.gold < base.cost.gold) return reject(`金币不足（需要 ${base.cost.gold.toLocaleString('en-US')}）`);
  return { ...base, ok: true };
}

export interface EnhanceResult {
  readonly preview: EnhancePreview;
  readonly outcome: 'success' | EnhanceFailureRule | 'protected' | 'rejected';
  /** 成功 / 不变 / 归 0 后的新实例；破碎为 undefined；被拒绝时为原实例 */
  readonly instance: ItemInstance | undefined;
  readonly spent: { readonly luyan: number; readonly gold: number; readonly guard?: number };
}

/**
 * 执行一次强化。材料与金币先扣（失败不退，§3）；rng 决定成功与否。
 * 若失败本应破碎（+11 及以上）且勾选了 useProtection 并持有保护券，则消耗 1 张保护券保底保留装备（等级归 0）。
 * 调用方拿到 result 后应把 spent 应用到钱包（见 inventory.ts 的 applyCost）。
 */
export function tryEnhance(instance: ItemInstance, def: ItemDef, wallet: Wallet, rng: Rng, options?: EnhanceOptions): EnhanceResult {
  const preview = previewEnhance(instance, def, wallet);
  if (!preview.ok) return { preview, outcome: 'rejected', instance, spent: { luyan: 0, gold: 0 } };
  const spent = preview.cost;
  const success = rng.chance(preview.rate / 100);
  if (success) return { preview, outcome: 'success', instance: withInstance(instance, { enhance: preview.target }), spent };
  if (preview.failure === 'reset') return { preview, outcome: 'reset', instance: withInstance(instance, { enhance: 0 }), spent };
  if (preview.failure === 'break') {
    const hasGuard = (wallet.materials[MATERIAL_ENHANCE_GUARD] ?? 0) >= 1;
    if (options?.useProtection && hasGuard) {
      return {
        preview,
        outcome: 'protected',
        instance: withInstance(instance, { enhance: 0 }),
        spent: { ...spent, guard: 1 },
      };
    }
    return { preview, outcome: 'break', instance: undefined, spent };
  }
  return { preview, outcome: 'keep', instance, spent };
}
