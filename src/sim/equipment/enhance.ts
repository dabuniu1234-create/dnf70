/**
 * 强化（凯丽）· 纯规则层（docs/design/70/formulas.md §3）。
 *
 * - 基础成功率 50%，幸运符提升至 55%，失败累计充能，满值下次必成；
 * - 冲 +7 及以下失败保留等级，冲 +8 起失败降 1 级，保护券可抵消掉级。
 * - 无视防御攻击力 §3.3：原版待确认，用本项目 ※ 表（+12 = 232，与 §7「无视（+12 强化）232」一致；+16~+25 为项目 ※ 设计值，线性外推 +15 的每级 +90 增量）；
 * - 费用 §3.4：炉岩碳 = 目标等级 N 个；金币 ※ = 等级 × 稀有度系数 × 目标等级² × 1000 × ENHANCE_GOLD_SCALE（2026-12-11 起 ÷ 100）。
 * 强化同时增加物攻 / 魔攻的无视部分（面板里 ignoreAtk 物魔通用）；首饰 / 辅助 / 魔法石不能强化，红字装备只能增幅。
 */

import type { Rng } from '../rng';
import { withInstance } from './registry';
import type { ItemDef, ItemInstance, Wallet } from './types';
import { ENHANCEABLE_SLOTS, RARITY_COST_FACTOR } from './types';

/** 强化上限：+25（2026-12-11 用户要求上限扩到 +25；原 +15 为 §3.3 ※ 表上界，+16~+25 按 +15 增量线性外推） */
export const ENHANCE_MAX = 25;

/** 固定成功率（%）：50%（用户 2026-12-11 定，与增幅同口径；原版 §3.1 逐级表不采用） */
export const ENHANCE_SUCCESS_RATE = 50;

/**
 * 强化等级 → 无视防御攻击力（下标 0..25）：
 * - +0~+15：§3.3 ※ 设计表（+12 = 232，+15 = 456）；
 * - +16~+25 为项目 ※ 设计值（2026-12-11 用户要求上限扩到 +25；线性外推 +15 的增量，每级 +90）。
 */
export const ENHANCE_IGNORE_ATK: readonly number[] = Object.freeze([
  0, 6, 12, 20, 30, 42, 56, 72, 92, 116, 146, 184, 232, 292, 366, 456, 546, 636, 726, 816, 906, 996, 1086, 1176, 1266, 1356,
]);

export function enhanceIgnoreAtk(level: number): number {
  const index = Math.max(0, Math.min(ENHANCE_MAX, Math.floor(level)));
  return ENHANCE_IGNORE_ATK[index] ?? 0;
}

/** 成功率：固定 50%（用户 2026-12-11 定），与目标等级无关 */
export function enhanceSuccessRate(_target: number): number {
  return ENHANCE_SUCCESS_RATE;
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

/** 失败不掉级的最高目标等级：冲 +7 及以下失败等级不变，冲 +8 起失败只降 1 级（永不归 0 / 破碎）。用户 2026-12-11 定 */
export const ENHANCE_KEEP_TARGET_MAX = 7;

export type EnhanceFailureRule = 'keep' | 'drop';

export function enhanceFailureRule(target: number): EnhanceFailureRule {
  return target <= ENHANCE_KEEP_TARGET_MAX ? 'keep' : 'drop';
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
export const MATERIAL_LUCK = 'mat_enhance_luck';
export const MATERIAL_GUARD = 'mat_enhance_guard';
export const ENHANCE_CHARGE_GAIN = 15;
export const ENHANCE_LUCK_BONUS = 5;
export interface EnhanceOptions { lucky?: boolean; protect?: boolean }

/** 能否强化：部位可强化、非红字、未到上限、材料与金币足够 */
export function previewEnhance(instance: ItemInstance, def: ItemDef, wallet: Wallet, options: EnhanceOptions = {}): EnhancePreview {
  const target = instance.enhance + 1;
  const guaranteed = (instance.enhanceCharge ?? 0) >= 100;
  const rate = guaranteed ? 100 : enhanceSuccessRate(target) + (options.lucky ? ENHANCE_LUCK_BONUS : 0);
  const failure = options.protect ? 'keep' as const : enhanceFailureRule(target);
  const base = { target, ignoreNow: enhanceIgnoreAtk(instance.enhance), ignoreNext: enhanceIgnoreAtk(target), cost: enhanceCost(def, target), failure, rate };
  const reject = (reason: string): EnhancePreview => ({ ...base, ok: false, reason });
  if (def.category !== 'equipment' || !def.slot || !ENHANCEABLE_SLOTS.includes(def.slot)) return reject('该部位不能强化（首饰 / 辅助装备 / 魔法石只能增幅）');
  if (instance.redStat || instance.amplify > 0) return reject('红字装备只能找克伦特增幅');
  if (instance.enhance >= ENHANCE_MAX) return reject(`已到强化上限 +${ENHANCE_MAX}`);
  if (!guaranteed && options.lucky && (wallet.materials[MATERIAL_LUCK] ?? 0) < 1) return reject('幸运符不足');
  if (!guaranteed && options.protect && enhanceFailureRule(target) === 'drop' && (wallet.materials[MATERIAL_GUARD] ?? 0) < 1) return reject('强化保护券不足');
  if ((wallet.materials[MATERIAL_LUYAN] ?? 0) < base.cost.luyan) return reject(`炉岩碳不足（需要 ${base.cost.luyan}）`);
  if (wallet.gold < base.cost.gold) return reject(`金币不足（需要 ${base.cost.gold.toLocaleString('en-US')}）`);
  return { ...base, ok: true };
}

export interface EnhanceResult {
  readonly preview: EnhancePreview;
  readonly outcome: 'success' | EnhanceFailureRule | 'rejected';
  /** 失败也会更新充能，只有被拒绝时保留原实例。 */
  readonly instance: ItemInstance;
  readonly spent: { readonly luyan: number; readonly gold: number; readonly lucky?: number; readonly guard?: number };
}

/**
 * 执行一次强化。材料与金币先扣（失败不退，§3）；rng 决定成功与否。
 * 失败累计充能，保护券只在实际拦截掉级时消耗。满充能不消耗辅助道具。
 * 调用方拿到 result 后应把 spent 应用到钱包（见 inventory.ts 的 applyCost）。
 */
export function tryEnhance(instance: ItemInstance, def: ItemDef, wallet: Wallet, rng: Rng, options: EnhanceOptions = {}): EnhanceResult {
  const preview = previewEnhance(instance, def, wallet, options);
  if (!preview.ok) return { preview, outcome: 'rejected', instance, spent: { luyan: 0, gold: 0 } };
  const spent = { ...preview.cost, ...(options.lucky && preview.rate < 100 ? { lucky: 1 } : {}) };
  if (preview.rate === 100 || rng.chance(preview.rate / 100)) {
    return { preview, outcome: 'success', instance: withInstance(instance, { enhance: preview.target, enhanceCharge: undefined }), spent };
  }
  const enhanceCharge = Math.min(100, (instance.enhanceCharge ?? 0) + ENHANCE_CHARGE_GAIN);
  const guard = options.protect && enhanceFailureRule(preview.target) === 'drop';
  const enhance = preview.failure === 'drop' ? instance.enhance - 1 : instance.enhance;
  return { preview, outcome: preview.failure, instance: withInstance(instance, { enhance, enhanceCharge }),
    spent: guard ? { ...spent, guard: 1 } : spent };
}
