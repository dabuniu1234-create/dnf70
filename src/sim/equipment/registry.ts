/**
 * 装备注册表与实例工具（纯规则层）。
 *
 * 注册表由数据表（src/data/equipment）装配：items / sets / enchants 三张 Map；规则层只读它。
 * 实例 uid 由调用方给的序列器生成（不依赖随机 / 时间，保证存档与测试可复现）。
 */

import type { ItemDef, ItemInstance, SetDef, EnchantDef, Loadout, EquipSlot, RedStat } from './types';

export interface EquipmentRegistry {
  readonly items: ReadonlyMap<string, ItemDef>;
  readonly sets: ReadonlyMap<string, SetDef>;
  readonly enchants: ReadonlyMap<string, EnchantDef>;
}

export function createRegistry(items: readonly ItemDef[], sets: readonly SetDef[], enchants: readonly EnchantDef[]): EquipmentRegistry {
  return Object.freeze({
    items: new Map(items.map((item) => [item.id, item] as const)),
    sets: new Map(sets.map((set) => [set.id, set] as const)),
    enchants: new Map(enchants.map((card) => [card.id, card] as const)),
  });
}

export function getItem(registry: EquipmentRegistry, id: string): ItemDef {
  const item = registry.items.get(id);
  if (!item) throw new Error(`装备注册表：未知物品「${id}」`);
  return item;
}

export function getSet(registry: EquipmentRegistry, id: string): SetDef {
  const set = registry.sets.get(id);
  if (!set) throw new Error(`装备注册表：未知套装「${id}」`);
  return set;
}

export function getEnchant(registry: EquipmentRegistry, id: string): EnchantDef {
  const card = registry.enchants.get(id);
  if (!card) throw new Error(`装备注册表：未知附魔「${id}」`);
  return card;
}

export const lookupEnchant = (registry: EquipmentRegistry, id: string | undefined): EnchantDef | undefined => (id ? registry.enchants.get(id) : undefined);

/** 单调递增的实例 uid（每个角色 / 存档一份；不依赖时间与随机） */
export type UidGenerator = () => string;

export function createUidGenerator(prefix = 'it', start = 1): UidGenerator {
  let next = start;
  return () => `${prefix}_${next++}`;
}

export function createInstance(def: ItemDef, uid: string, init: Partial<ItemInstance> = {}): ItemInstance {
  if (def.category === 'material') {
    return Object.freeze({ uid, itemId: def.id, enhance: 0, amplify: 0, durability: 0, count: init.count ?? 1, bound: init.bound ?? false });
  }
  return Object.freeze({
    uid,
    itemId: def.id,
    enhance: init.enhance ?? 0,
    ...(init.enhanceCharge ? { enhanceCharge: init.enhanceCharge } : {}),
    amplify: init.amplify ?? 0,
    redStat: init.redStat,
    enchantId: init.enchantId,
    durability: init.durability ?? 100,
    count: 1,
    bound: init.bound ?? false,
  });
}

/** 复制实例并覆盖字段（实例不可变：强化 / 附魔等都返回新实例） */
export function withInstance(instance: ItemInstance, patch: Partial<ItemInstance>): ItemInstance {
  const out: Record<string, unknown> = { ...instance };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) delete out[key];
    else out[key] = value;
  }
  return Object.freeze(out) as unknown as ItemInstance;
}

export const EMPTY_LOADOUT: Loadout = Object.freeze({});

export function instanceAt(loadout: Loadout, slot: EquipSlot): ItemInstance | undefined {
  return loadout[slot];
}

/** 红字属性类型对应的 StatLayer key */
export const RED_STAT_KEY: Readonly<Record<RedStat, 'str' | 'int' | 'vit' | 'spr'>> = Object.freeze({ str: 'str', int: 'int', vit: 'vit', spr: 'spr' });
