/**
 * 装备目录 · 数据表装配（纯数据：不得 import Phaser，也不得访问浏览器 API）。
 *
 * 从 index.ts 抽出，原因：src/data/panels.ts 要用 EQUIPMENT_REGISTRY 把毕业面板算出来（buildGraduationBlock），
 * 而 index.ts 的 heroStatsFor 又要读 panels.ts 的 GRADUATION_BLOCKS——两者互相引用会在模块加载期撞上 TDZ。
 * 规则：catalog.ts 只依赖同目录数据表与 src/sim/equipment，**不得** import ../panels；index.ts 再 re-export 这里的一切。
 *
 * - EQUIPMENT_REGISTRY：items / sets / enchants 三张表（UI / 存档 / 掉落都从这里取）；
 * - itemId 永不改、永不复用（存档引用它）；新增装备只追加。
 * - buildLoadout()：按 { slot: itemId | { itemId, amplify, redStat, enchantId } } 新建一套 Loadout（uid 按序号）。
 */

import { RELIC_ITEMS } from './relics';
import { computeLoadout, applyLoadout, createInstance, createRegistry, EQUIP_SLOTS, type EquipmentRegistry, type EquipSlot, type ItemInstance, type Loadout, type LoadoutDeps, type LoadoutResult } from '../../sim/equipment';
import { ARMOR_ITEMS, ARMOR_SETS } from './armor';
import { CODEX_WEAPON_ITEMS } from './codex';
import { ENCHANTS } from './enchants';
import { EPIC65_ITEMS, EPIC65_SETS } from './epic65';
import { MATERIALS } from './materials';
import { OTHERVERSE_ITEMS, OTHERVERSE_SETS } from './sets-otherverse';
import { SHOP_LOW_STUBS } from './shop-low';
import { EMBLEMS, MAGIC_JEWELRY } from './specialty';
import { WEAPONS } from './weapons';
import { PROGRESSION_ITEMS } from './progression';

export const ALL_ITEMS = Object.freeze([...MATERIALS, ...WEAPONS, ...CODEX_WEAPON_ITEMS, ...ARMOR_ITEMS, ...OTHERVERSE_ITEMS, ...SHOP_LOW_STUBS, ...EPIC65_ITEMS, ...EMBLEMS, ...MAGIC_JEWELRY, ...PROGRESSION_ITEMS, ...RELIC_ITEMS]);
export const ALL_SETS = Object.freeze([...ARMOR_SETS, ...OTHERVERSE_SETS, ...EPIC65_SETS]);

/** 装备注册表（只读；规则层函数都接它） */
export const EQUIPMENT_REGISTRY: EquipmentRegistry = Object.freeze(createRegistry(ALL_ITEMS, ALL_SETS, ENCHANTS));

export type LoadoutSpec = Readonly<Partial<Record<EquipSlot, string | { itemId: string; enhance?: number; amplify?: number; redStat?: ItemInstance['redStat']; enchantId?: string }>>>;

/** 新建一套 Loadout（uid 按序号；预设 / 测试 / 初始存档用） */
export function buildLoadout(spec: LoadoutSpec, uidPrefix = 'pre'): Loadout {
  const out: Partial<Record<EquipSlot, ItemInstance>> = {};
  let n = 1;
  for (const slot of EQUIP_SLOTS) {
    const entry = spec[slot];
    if (!entry) continue;
    const init = typeof entry === 'string' ? { itemId: entry } : entry;
    const def = EQUIPMENT_REGISTRY.items.get(init.itemId);
    if (!def) throw new Error(`预设配装：未知物品「${init.itemId}」`);
    const { itemId: _id, ...rest } = init;
    out[slot] = createInstance(def, `${uidPrefix}_${n++}`, rest);
  }
  return Object.freeze(out);
}

export { computeLoadout, applyLoadout };
export type { EquipmentRegistry, EquipSlot, ItemInstance, Loadout, LoadoutDeps, LoadoutResult };
