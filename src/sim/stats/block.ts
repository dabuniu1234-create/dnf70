/**
 * StatBlock · 分层属性源（纯规则层）。
 *
 * - 一层 = 一张加算表（StatLayer）；面板 = base + equipment + buff 逐 key 相加后按 formulas §1 换算；
 * - 层是不可变对象：换装备 = 用新的 equipment 层生成新的 StatBlock（withLayer），方便存档快照与重算校验；
 * - defineLayer() 在数据表加载时就拦住拼写错误 / 非数值，避免「属性悄悄不生效」。
 */

import { LEVEL_CAP, STAT_KEYS, type Element, type StatBlock, type StatKey, type StatLayer, type StatLayerName } from './types';

export const EMPTY_LAYER: StatLayer = Object.freeze({});

const KEY_SET: ReadonlySet<string> = new Set(STAT_KEYS);

/** 校验并冻结一层属性表：未知 key、非有限数值 → 抛错（数据表错误应当在加载期暴露）；值为 undefined 的 key 视为未填写 */
export function defineLayer(values: StatLayer): StatLayer {
  const out: Partial<Record<StatKey, number>> = {};
  for (const [key, value] of Object.entries(values)) {
    if (!KEY_SET.has(key)) throw new Error(`StatLayer: 未知属性「${key}」`);
    if (value === undefined) continue;
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`StatLayer: 属性「${key}」必须是有限数值，实际 ${String(value)}`);
    out[key as StatKey] = value;
  }
  return Object.freeze(out);
}

/** 逐 key 相加（跳过 undefined 层） */
export function addLayers(...layers: readonly (StatLayer | undefined)[]): StatLayer {
  const out: Partial<Record<StatKey, number>> = {};
  for (const layer of layers) {
    if (!layer) continue;
    for (const key of STAT_KEYS) {
      const value = layer[key];
      if (value !== undefined) out[key] = (out[key] ?? 0) + value;
    }
  }
  return Object.freeze(out);
}

/** 逐 key 相减（a − b）；用于「毕业模板 − 等级成长 = 装备层」这类拆分 */
export function subtractLayers(a: StatLayer, b: StatLayer): StatLayer {
  const out: Partial<Record<StatKey, number>> = {};
  for (const key of STAT_KEYS) {
    const va = a[key];
    const vb = b[key];
    if (va === undefined && vb === undefined) continue;
    out[key] = (va ?? 0) - (vb ?? 0);
  }
  return Object.freeze(out);
}

/** 把某一层数值整体缩放（成长曲线插值用） */
export function scaleLayer(layer: StatLayer, factor: number): StatLayer {
  const out: Partial<Record<StatKey, number>> = {};
  for (const key of STAT_KEYS) {
    const value = layer[key];
    if (value !== undefined) out[key] = value * factor;
  }
  return Object.freeze(out);
}

/** 建一个 StatBlock（缺省：70 级、全空层） */
export function createBlock(init: Partial<StatBlock> = {}): StatBlock {
  return Object.freeze({
    level: init.level ?? LEVEL_CAP,
    base: init.base ?? EMPTY_LAYER,
    equipment: init.equipment ?? EMPTY_LAYER,
    buff: init.buff ?? EMPTY_LAYER,
    weaponElement: init.weaponElement,
  });
}

/** 替换一层，返回新的 StatBlock（原对象不变） */
export function withLayer(block: StatBlock, name: StatLayerName, layer: StatLayer): StatBlock {
  return Object.freeze({
    level: block.level,
    base: name === 'base' ? layer : block.base,
    equipment: name === 'equipment' ? layer : block.equipment,
    buff: name === 'buff' ? layer : block.buff,
    weaponElement: block.weaponElement,
  });
}

export function withLevel(block: StatBlock, level: number): StatBlock {
  return Object.freeze({ ...block, level });
}

export function withWeaponElement(block: StatBlock, element: Element | undefined): StatBlock {
  return Object.freeze({ ...block, weaponElement: element });
}

/** 三层合计（面板计算的输入） */
export function totalLayer(block: StatBlock): StatLayer {
  return addLayers(block.base, block.equipment, block.buff);
}

/** buff 聚合结果里与面板相关的部分（与 core/buffs.ts 的 AggregatedEffects 结构兼容，stats 不依赖 core） */
export interface BuffPanelEffects {
  readonly damagePct?: number;
  readonly speedPct?: number;
  readonly atkAdd?: number;
  readonly critAdd?: number;
}

/**
 * BuffRuntime.aggregate() → buff 层。
 * - atkAdd（如破极兵刃 LV20 物攻 +252）→ otherPhys：武器物攻类加成，受 (1 + STR/250) 放大
 *   （口径：S01 原文「物攻 +252」是武器物攻类 Buff；见 formulas-impl.md §2）
 * - critAdd → pcrit 与 mcrit 同时加（暴击率类 Buff 不分物魔）
 * - damagePct → 黄字 damagePct；speedPct → mspd
 */
export function layerFromBuffEffects(effects: BuffPanelEffects | undefined): StatLayer {
  if (!effects) return EMPTY_LAYER;
  const out: Partial<Record<StatKey, number>> = {};
  if (effects.atkAdd) out.otherPhys = (out.otherPhys ?? 0) + effects.atkAdd;
  if (effects.critAdd) {
    out.pcrit = (out.pcrit ?? 0) + effects.critAdd;
    out.mcrit = (out.mcrit ?? 0) + effects.critAdd;
  }
  if (effects.damagePct) out.damagePct = (out.damagePct ?? 0) + effects.damagePct;
  if (effects.speedPct) out.mspd = (out.mspd ?? 0) + effects.speedPct;
  return Object.freeze(out);
}
