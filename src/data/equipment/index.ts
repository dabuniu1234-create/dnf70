/**
 * 装备数据统一出口 · 数据表装配（纯数据：不得 import Phaser，也不得访问浏览器 API）。
 *
 * - EQUIPMENT_REGISTRY：items / sets / enchants 三张表（UI / 存档 / 掉落都从这里取）；
 * - itemId 永不改、永不复用（存档引用它）；新增装备只追加。
 * - heroStatsFor()：裸装成长层（GRADUATION_BLOCKS[id].base）+ 一套 Loadout → 实体出生属性，
 *   是训练场 / 副本「换装后面板变化」的唯一入口（换装 = 重新调用并 spawn / 重建实体）。
 */

import { computeLoadout, applyLoadout, createInstance, createRegistry, EQUIP_SLOTS, type EquipmentRegistry, type EquipSlot, type ItemInstance, type Loadout, type LoadoutDeps, type LoadoutResult } from '../../sim/equipment';
import type { EntityStatsFromBlock } from '../../sim/stats/panel';
import { entityStatsFromBlock } from '../../sim/stats/panel';
import { createBlock } from '../../sim/stats/block';
import { GRADUATION_BLOCKS } from '../panels';
import type { CharacterId } from '../characters';
import { ARMOR_ITEMS, ARMOR_SETS } from './armor';
import { ENCHANTS } from './enchants';
import { MATERIALS } from './materials';
import { OTHERVERSE_ITEMS, OTHERVERSE_SETS } from './sets-otherverse';
import { SHOP_LOW_STUBS } from './shop-low';
import { WEAPONS } from './weapons';

export const ALL_ITEMS = Object.freeze([...MATERIALS, ...WEAPONS, ...ARMOR_ITEMS, ...OTHERVERSE_ITEMS, ...SHOP_LOW_STUBS]);
export const ALL_SETS = Object.freeze([...ARMOR_SETS, ...OTHERVERSE_SETS]);

/** 装备注册表（只读；规则层函数都接它） */
export const EQUIPMENT_REGISTRY: EquipmentRegistry = Object.freeze(createRegistry(ALL_ITEMS, ALL_SETS, ENCHANTS));

export { MATERIAL } from './materials';
/** 蓝白装备商店清单（所有 NPC 通用「购买装备」；价格 = buyPrice(def)，见 sim/equipment/trade.ts） */
export { SHOP_LOW_EQUIPMENT, SHOP_LOW_STUBS } from './shop-low';

// ———————————————————————— 预设配装 ————————————————————————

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

const armorSet = (prefix: string): LoadoutSpec => ({
  top: `${prefix}_top`,
  shoulder: `${prefix}_shoulder`,
  bottom: `${prefix}_bottom`,
  shoes: `${prefix}_shoes`,
  belt: `${prefix}_belt`,
});

/** 训练场 / 一期初始配装预设（全部来自真实数据表；数值见各表 ※） */
export const LOADOUT_PRESETS = Object.freeze({
  /** 裸装（只有成长层） */
  bare: Object.freeze({}) as Loadout,
  /** 过渡：60 级蓝重甲 5 件 + 蓝首饰 3 件 + 60 级蓝辅助 + 55 紫 万仞圣光剑 */
  blue60: buildLoadout({
    ...armorSet('ar_blue60_heavy'),
    necklace: 'acc_blue60_necklace',
    bracelet1: 'acc_blue60_bracelet',
    ring1: 'acc_blue60_ring',
    support: 'sup_blue60',
    stone: 'stone_purple65',
    weapon: 'wp_wanren',
  }, 'blue'),
  /** 60 级真紫轻甲职业套 5 件 + 蓝首饰 + 红字 +10 增幅 克莱尔之颤光剑（武器力量 +30 附魔；强化已下线，预设改走增幅，可在克伦特增幅炉里继续增幅） */
  purple60: buildLoadout({
    ...armorSet('ar_purple60_light'),
    necklace: 'acc_blue60_necklace',
    bracelet1: 'acc_blue60_bracelet',
    ring1: 'acc_blue60_ring',
    support: 'sup_blue60',
    stone: 'stone_purple65',
    weapon: { itemId: 'wp_kelaier', redStat: 'str', amplify: 10, enchantId: 'ench_weapon_str_30' },
  }, 'purple'),
  /** 65 传承：摩羯守护神轻甲 5 件 + 红字 +12 增幅 屠戮之刃 + 首饰光强 +12 附魔 */
  inherit65: buildLoadout({
    ...armorSet('inh_mojie_light'),
    necklace: { itemId: 'acc_blue60_necklace', enchantId: 'ench_acc_light_12' },
    bracelet1: { itemId: 'acc_blue60_bracelet', enchantId: 'ench_acc_light_12' },
    bracelet2: { itemId: 'acc_blue60_bracelet', enchantId: 'ench_acc_light_12' },
    ring1: { itemId: 'acc_blue60_ring', enchantId: 'ench_acc_light_12' },
    ring2: { itemId: 'acc_blue60_ring', enchantId: 'ench_acc_light_12' },
    support: { itemId: 'sup_blue60', enchantId: 'ench_support_ind_36' },
    stone: 'stone_purple65',
    weapon: { itemId: 'wp_tulu', redStat: 'str', amplify: 12, enchantId: 'ench_weapon_light' },
    top: { itemId: 'inh_mojie_light_top', enchantId: 'ench_top_str_38' },
  }, 'inherit'),
  /** 剑魂 二期异界 Mr.根之源 9 件（抗魔 115）+ 红字 +12 增幅 千年之光（※ 史诗按规则不可赋予红字，这里是演示预设直接带红字，增幅炉只看有没有红字） */
  otherverse: buildLoadout({
    ...armorSet('set_sm_genzhiyuan'),
    necklace: 'set_sm_genzhiyuan_necklace',
    bracelet1: 'set_sm_genzhiyuan_bracelet',
    ring1: 'set_sm_genzhiyuan_ring',
    support: 'set_sm_genzhiyuan_support',
    stone: 'stone_purple65',
    weapon: { itemId: 'ss_qiannian', redStat: 'str', amplify: 12 },
  }, 'ov'),
});

export type LoadoutPresetName = keyof typeof LOADOUT_PRESETS;

// ———————————————————————— 换装 → 面板 ————————————————————————

/** 当前配装的汇总（含技能修改器 / 套装件数） */
export function loadoutResultOf(loadout: Loadout, deps: Pick<LoadoutDeps, 'skillInfoOf'> = {}): LoadoutResult {
  return computeLoadout(loadout, { registry: EQUIPMENT_REGISTRY, skillInfoOf: deps.skillInfoOf });
}

/**
 * 角色 + 配装 → 实体出生属性：base = 该角色 70 级成长层（GRADUATION_BLOCKS[id].base），equipment = 配装汇总。
 * 换装后重新调用即得新面板（面板变化 = 由此派生的 physicalAtk / hp / pcrit … 不同）。
 */
export function heroStatsFor(characterId: CharacterId, loadout: Loadout, deps: Pick<LoadoutDeps, 'skillInfoOf'> = {}, antiMagicThreshold?: number): EntityStatsFromBlock {
  const base = GRADUATION_BLOCKS[characterId];
  if (!base) throw new Error(`未知角色「${characterId}」`);
  const block = applyLoadout(createBlock({ level: base.level, base: base.base, buff: base.buff }), loadoutResultOf(loadout, deps));
  return entityStatsFromBlock(block, { antiMagicThreshold });
}
