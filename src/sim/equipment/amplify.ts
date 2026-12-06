/**
 * 增幅（克伦特）· 纯规则层（docs/design/70/formulas.md §4）。
 *
 * - 只有 55 级以上紫色 / 粉色装备可以带红字（异次元力量 / 智力 / 体力 / 精神）；「扭曲书」可改属性（强扭 1359W 金币，S22）；
 * - 增幅同时增加「无视防御攻击力」，与强化同表（§4.1），所以红字装备不能去凯丽强化；
 * - 红字数值表 §4.2（本项目 ※，每件按 60 粉基准；紫色 ×0.8 为设计值）；
 * - 成功率与强化表相同（§4.3）；失败：目标 +1~+4 必成，+5~+7 失败降 1 级，+8~+10 失败归 0，+11 以上碎（§4.1）；
 * - 费用：矛盾的结晶体 = 目标等级 N 个；金币沿用强化公式 ※（原版增幅更贵，待确认）。
 */

import type { Rng } from '../rng';
import { withInstance } from './registry';
import { ENHANCE_IGNORE_ATK, ENHANCE_MAX, ENHANCE_SUCCESS_RATE, enhanceCost } from './enhance';
import type { ItemDef, ItemInstance, Rarity, RedStat, Wallet } from './types';

/** 矛盾的结晶体材料 id */
export const MATERIAL_MAODUN = 'mat_maodun';

export const AMPLIFY_MAX = 15;

/** 扭曲书（强扭）费用（S22：1359W） */
export const TWIST_COST_GOLD = 13_590_000;

/** 可带红字的品级 */
export const RED_RARITIES: readonly Rarity[] = ['purple', 'pink'];
/** 可带红字的最低等级 */
export const RED_MIN_LEVEL = 55;

/** 红字数值（§4.2 ※，60 粉基准）：下标 = 增幅等级 0..15 */
export const AMPLIFY_RED_VALUE: readonly number[] = Object.freeze([6, 7, 8, 9, 10, 12, 14, 16, 19, 23, 28, 36, 45, 56, 70, 87]);

/** 品级系数：神器 1.0，稀有 0.8（※ 设计值，「装备等级越高、品级越高，每级加成越多」S23 中） */
const RED_RARITY_SCALE: Readonly<Partial<Record<Rarity, number>>> = Object.freeze({ purple: 0.8, pink: 1 });

/** 红字数值（取整，至少 1） */
export function amplifyRedValue(level: number, rarity: Rarity): number {
  const index = Math.max(0, Math.min(AMPLIFY_MAX, Math.floor(level)));
  return Math.max(1, Math.round((AMPLIFY_RED_VALUE[index] ?? 0) * (RED_RARITY_SCALE[rarity] ?? 1)));
}

/** 增幅的无视防御攻击力：与强化同表 */
export const amplifyIgnoreAtk = (level: number): number => ENHANCE_IGNORE_ATK[Math.max(0, Math.min(ENHANCE_MAX, Math.floor(level)))] ?? 0;

export function amplifySuccessRate(target: number): number {
  return target <= 4 ? 100 : (ENHANCE_SUCCESS_RATE[target] ?? 0);
}

export type AmplifyFailureRule = 'keep' | 'drop' | 'reset' | 'break';

/** 失败规则按目标等级（§4.1）：+5~+7 降 1 级，+8~+10 归 0，+11 以上碎；+1~+4 必成 */
export function amplifyFailureRule(target: number): AmplifyFailureRule {
  if (target <= 4) return 'keep';
  if (target <= 7) return 'drop';
  if (target <= 10) return 'reset';
  return 'break';
}

export function amplifyCost(def: ItemDef, target: number): { maodun: number; gold: number } {
  const c = enhanceCost(def, target);
  return { maodun: c.luyan, gold: c.gold };
}

export function canHaveRedStat(def: ItemDef): boolean {
  return def.category === 'equipment' && def.slot !== undefined && def.slot !== 'title' && def.level >= RED_MIN_LEVEL && RED_RARITIES.includes(def.rarity);
}

/** 赋予红字（克伦特「异次元气息」）：只能给未强化的可红字装备 */
export function assignRedStat(instance: ItemInstance, def: ItemDef, redStat: RedStat): ItemInstance {
  if (!canHaveRedStat(def)) throw new Error(`装备「${def.name}」不能带红字（需 55 级以上紫色 / 粉色装备）`);
  if (instance.enhance > 0) throw new Error('已强化装备不能赋予红字（请先到克伦特）');
  return withInstance(instance, { redStat, amplify: 0 });
}

/** 扭曲书：改变红字属性类型（增幅等级保留） */
export function twistRedStat(instance: ItemInstance, _def: ItemDef, wallet: Wallet, redStat: RedStat): { ok: boolean; reason?: string; instance: ItemInstance; gold: number } {
  if (!instance.redStat) return { ok: false, reason: '该装备没有红字', instance, gold: 0 };
  if (instance.redStat === redStat) return { ok: false, reason: '红字属性已相同', instance, gold: 0 };
  if (wallet.gold < TWIST_COST_GOLD) return { ok: false, reason: `金币不足（需要 ${TWIST_COST_GOLD.toLocaleString('en-US')}）`, instance, gold: 0 };
  return { ok: true, instance: withInstance(instance, { redStat }), gold: TWIST_COST_GOLD };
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
  readonly instance: ItemInstance | undefined;
  readonly spent: { maodun: number; gold: number };
}

export function tryAmplify(instance: ItemInstance, def: ItemDef, wallet: Wallet, rng: Rng): AmplifyResult {
  const preview = previewAmplify(instance, def, wallet);
  if (!preview.ok) return { preview, outcome: 'rejected', instance, spent: { maodun: 0, gold: 0 } };
  const spent = preview.cost;
  if (rng.chance(preview.rate / 100)) return { preview, outcome: 'success', instance: withInstance(instance, { amplify: preview.target }), spent };
  if (preview.failure === 'drop') return { preview, outcome: 'drop', instance: withInstance(instance, { amplify: Math.max(0, instance.amplify - 1) }), spent };
  if (preview.failure === 'reset') return { preview, outcome: 'reset', instance: withInstance(instance, { amplify: 0 }), spent };
  if (preview.failure === 'break') return { preview, outcome: 'break', instance: undefined, spent };
  return { preview, outcome: 'keep', instance, spent };
}
