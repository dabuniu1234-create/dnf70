/**
 * 增幅（克伦特）· 纯规则层（docs/design/amplify-rework-spec.md §1，用户 2026-12-08 确认；红字数值表 formulas.md §4.2）。
 *
 * - 只有 55 级以上紫色 / 粉色装备可以带红字（异次元力量 / 智力 / 体力 / 精神）；赋予红字收 20 万金币 + 2 矛盾（扭曲书已删）；
 * - 成功率固定 50%（用户 2026-12-11 定；原为 22%，`AMPLIFY_SUCCESS_RATE`），与目标等级无关；
 * - 失败规则：冲 +7 及以下（目标等级 ≤ 7）失败等级不变，冲 +8 起失败只降 1 级（最低跌回 +6），装备永不破碎、永不归 0（用户 2026-12-11 定，与强化同口径）；
 * - 费用：矛盾的结晶体 = 目标等级 N 个；金币沿用强化公式 ※（amplifyCost，随目标等级递增；含 ENHANCE_GOLD_SCALE ÷ 100，用户 2026-12-11 定）；
 * - 增幅同时增加「无视防御攻击力」，与强化同表（§4.1，`ENHANCE_IGNORE_ATK`）；
 * - 增幅对伤害的提升只看**武器部位**：乘区见 src/sim/stats/amplify-bonus.ts；非武器部位每级 +200 物防（※ 设计值，
 *   `AMPLIFY_PDEF_PER_LEVEL`，进 loadout.itemLayer）。
 */

import type { Rng } from '../rng';
import { withInstance } from './registry';
import { ENHANCE_IGNORE_ATK, ENHANCE_MAX, enhanceCost } from './enhance';
import type { ItemDef, ItemInstance, Rarity, RedStat, Wallet } from './types';

/** 矛盾的结晶体材料 id */
export const MATERIAL_MAODUN = 'mat_maodun';

/** 增幅上限：+25（2026-12-11 用户要求上限扩到 +25；与强化 ENHANCE_MAX 一致） */
export const AMPLIFY_MAX = 25;

/** 固定成功率（%）：固定 50%（用户 2026-12-11 定；原为 22%；失败率 50%，冲 +7 及以下不掉级、冲 +8 起降 1 级） */
export const AMPLIFY_SUCCESS_RATE = 50;

/** 非武器部位每级增幅加的物理防御（※ 设计值，amplify-rework-spec §2） */
export const AMPLIFY_PDEF_PER_LEVEL = 200;

/** 赋予红字（克伦特「异次元气息」）费用：20 万金币 + 2 个矛盾的结晶体（用户 2026-12-08 定） */
export const ASSIGN_RED_COST = { gold: 200_000, maodun: 2 } as const;

/** 可带红字的品级：粉色（神器）及以上（粉 / 史诗），不分等级 */
export const RED_RARITIES: readonly Rarity[] = ['pink', 'ss'];
/** 可带红字的最低等级（1 = 不限等级） */
export const RED_MIN_LEVEL = 1;

/**
 * 红字数值（60 粉基准）：下标 = 增幅等级 0..25。
 * - +0~+15：§4.2 ※ 设计表（+10 = 28，+15 = 87）；
 * - +16~+25 为项目 ※ 设计值（2026-12-11 用户要求上限扩到 +25；线性外推 +15 的增量，每级 +17）。
 */
export const AMPLIFY_RED_VALUE: readonly number[] = Object.freeze([
  6, 7, 8, 9, 10, 12, 14, 16, 19, 23, 28, 36, 45, 56, 70, 87, 104, 121, 138, 155, 172, 189, 206, 223, 240, 257,
]);

/** 品级系数：神器 1.0，稀有 0.8（※ 设计值，「装备等级越高、品级越高，每级加成越多」S23 中） */
const RED_RARITY_SCALE: Readonly<Partial<Record<Rarity, number>>> = Object.freeze({ purple: 0.8, pink: 1 });

/** 红字数值（取整，至少 1） */
export function amplifyRedValue(level: number, rarity: Rarity): number {
  const index = Math.max(0, Math.min(AMPLIFY_MAX, Math.floor(level)));
  return Math.max(1, Math.round((AMPLIFY_RED_VALUE[index] ?? 0) * (RED_RARITY_SCALE[rarity] ?? 1)));
}

/** 增幅的无视防御攻击力：与强化同表 */
export const amplifyIgnoreAtk = (level: number): number => ENHANCE_IGNORE_ATK[Math.max(0, Math.min(ENHANCE_MAX, Math.floor(level)))] ?? 0;

/** 成功率：固定 50%（用户 2026-12-11 定；原为 22%），与目标等级无关 */
export function amplifySuccessRate(_target: number): number {
  return AMPLIFY_SUCCESS_RATE;
}

/** 失败不掉级的最高目标等级：冲 +7 及以下失败等级不变，冲 +8 起失败只降 1 级（永不归 0 / 破碎）。用户 2026-12-11 定 */
export const AMPLIFY_KEEP_TARGET_MAX = 7;

export type AmplifyFailureRule = 'keep' | 'drop';

export function amplifyFailureRule(target: number): AmplifyFailureRule {
  return target <= AMPLIFY_KEEP_TARGET_MAX ? 'keep' : 'drop';
}

export function amplifyCost(def: ItemDef, target: number): { maodun: number; gold: number } {
  const c = enhanceCost(def, target);
  return { maodun: c.luyan, gold: c.gold };
}

export function canHaveRedStat(def: ItemDef): boolean {
  return def.category === 'equipment' && def.slot !== undefined && def.slot !== 'title' && RED_RARITIES.includes(def.rarity);
}

/** 赋予红字（克伦特「异次元气息」）：只能给未强化的粉色及以上品级装备（不限等级）；收费 20 万金币 + 2 矛盾 */
export function tryAssignRedStat(instance: ItemInstance, def: ItemDef, wallet: Wallet, redStat: RedStat): { ok: boolean; reason?: string; instance: ItemInstance; spent: { gold: number; maodun: number } } {
  const spent = { gold: 0, maodun: 0 };
  if (!canHaveRedStat(def)) return { ok: false, reason: `装备「${def.name}」不能带红字（需粉色及以上品级装备）`, instance, spent };
  if (instance.redStat) return { ok: false, reason: '该装备已有红字', instance, spent };
  if (instance.enhance > 0) return { ok: false, reason: '已强化装备不能赋予红字', instance, spent };
  if ((wallet.materials[MATERIAL_MAODUN] ?? 0) < ASSIGN_RED_COST.maodun) return { ok: false, reason: `矛盾的结晶体不足（需要 ${ASSIGN_RED_COST.maodun}）`, instance, spent };
  if (wallet.gold < ASSIGN_RED_COST.gold) return { ok: false, reason: `金币不足（需要 ${ASSIGN_RED_COST.gold.toLocaleString('en-US')}）`, instance, spent };
  return { ok: true, instance: withInstance(instance, { redStat, amplify: 0 }), spent: { ...ASSIGN_RED_COST } };
}

export interface AmplifyPreview {
  readonly ok: boolean;
  readonly reason?: string;
  readonly target: number;
  readonly rate: number;
  readonly cost: { maodun: number; gold: number };
  readonly redNow: number;
  readonly redNext: number;
  readonly ignoreNow: number;
  readonly ignoreNext: number;
  readonly failure: AmplifyFailureRule;
}

export function previewAmplify(instance: ItemInstance, def: ItemDef, wallet: Wallet): AmplifyPreview {
  const target = instance.amplify + 1;
  const base = {
    target,
    rate: amplifySuccessRate(target),
    cost: amplifyCost(def, target),
    redNow: amplifyRedValue(instance.amplify, def.rarity),
    redNext: amplifyRedValue(target, def.rarity),
    ignoreNow: amplifyIgnoreAtk(instance.amplify),
    ignoreNext: amplifyIgnoreAtk(target),
    failure: amplifyFailureRule(target),
  };
  const reject = (reason: string): AmplifyPreview => ({ ...base, ok: false, reason });
  if (!instance.redStat) return reject('该装备没有红字（先赋予异次元气息）');
  if (instance.amplify >= AMPLIFY_MAX) return reject(`已到增幅上限 +${AMPLIFY_MAX}`);
  if ((wallet.materials[MATERIAL_MAODUN] ?? 0) < base.cost.maodun) return reject(`矛盾的结晶体不足（需要 ${base.cost.maodun}）`);
  if (wallet.gold < base.cost.gold) return reject(`金币不足（需要 ${base.cost.gold.toLocaleString('en-US')}）`);
  return { ...base, ok: true };
}

export interface AmplifyResult {
  readonly preview: AmplifyPreview;
  readonly outcome: 'success' | AmplifyFailureRule | 'rejected';
  /** 成功 / 降级后的新实例（永不破碎）；失败不掉级（keep）或被拒绝时原样返回原实例 */
  readonly instance: ItemInstance;
  readonly spent: { maodun: number; gold: number };
}

/**
 * 执行一次增幅。材料与金币先扣（失败不退）；rng 决定成功与否。
 * 失败规则：冲 +7 及以下（keep）等级不变、原样返回原实例；冲 +8 起（drop）只降 1 级（最低跌回 +6），装备永不破碎、永不归 0。
 * 调用方拿到 result 后应把 spent 应用到钱包（见 inventory.ts 的 applyCost）。
 */
export function tryAmplify(instance: ItemInstance, def: ItemDef, wallet: Wallet, rng: Rng): AmplifyResult {
  const preview = previewAmplify(instance, def, wallet);
  if (!preview.ok) return { preview, outcome: 'rejected', instance, spent: { maodun: 0, gold: 0 } };
  const spent = preview.cost;
  if (rng.chance(preview.rate / 100)) return { preview, outcome: 'success', instance: withInstance(instance, { amplify: preview.target }), spent };
  if (preview.failure === 'keep') return { preview, outcome: 'keep', instance, spent };
  return { preview, outcome: 'drop', instance: withInstance(instance, { amplify: Math.max(0, instance.amplify - 1) }), spent };
}
