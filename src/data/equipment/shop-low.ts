/**
 * 蓝白装备商店清单 · 数据表（docs/design/npc-dialogue-spec.md §2.1「购买装备」：所有 NPC 通用）。
 *
 * 清单 = 本目录现有数据里 rarity blue / white、level 55–60 的装备（60 级蓝防具 15 件 / 蓝首饰 3 件 / 蓝辅助 1 件）
 * + 6 件 ※ 占位（SHOP_LOW_STUBS）：现有数据没有蓝 / 白武器、也没有任何白装，
 *   补鬼剑士 5 类 60 级蓝武器 + 55 级白上衣；数值为 ※ 设计值（stub: true，待原版数据替换；id 永不改）。
 * 价格不在表里：买价 = buyPrice(def) = 售价 × 4（src/sim/equipment/trade.ts）。
 * 筛选 / 排序规则在 trade.ts（isShopLowEquipment / sortShopEquipment），sim 层不反向依赖 data。
 * 本目录是纯数据：不得 import Phaser，也不得访问浏览器 API（有测试守护）。
 */

import { isShopLowEquipment, sortShopEquipment } from '../../sim/equipment';
import type { ItemDef } from '../../sim/equipment/types';
import { ARMOR_ITEMS } from './armor';
import { MATERIALS } from './materials';
import { OTHERVERSE_ITEMS } from './sets-otherverse';
import { WEAPONS } from './weapons';

const DESIGN = 'npc-dialogue-spec §2.1 蓝白商店 ※ 占位';

/**
 * 蓝武器按鬼剑士五类各一把：60 级蓝应低于 55 紫万仞圣光剑（480 / 430 / 300），
 * 光剑带光属性 + 攻速、短剑偏魔攻、太刀均衡、巨剑 / 钝器物攻高（※ 设计值）。
 */
export const SHOP_LOW_STUBS: readonly ItemDef[] = [
  {
    id: 'wp_blue60_lightsaber',
    name: '60 级蓝·光剑',
    category: 'equipment',
    slot: 'weapon',
    rarity: 'blue',
    level: 60,
    weaponType: '光剑',
    weaponElement: 'light',
    layer: { weaponPhys: 400, weaponMag: 360, independent: 250, aspd: 3 },
    source: `${DESIGN}：光剑 物攻 400 / 魔攻 360 / 独立 250 / 攻速 +3%（低于 55 紫万仞圣光剑）`,
    confidence: 'design',
    stub: true,
  },
  {
    id: 'wp_blue60_shortsword',
    name: '60 级蓝·短剑',
    category: 'equipment',
    slot: 'weapon',
    rarity: 'blue',
    level: 60,
    weaponType: '短剑',
    layer: { weaponPhys: 360, weaponMag: 420, independent: 250, mcrit: 2 },
    source: `${DESIGN}：短剑 物攻 360 / 魔攻 420 / 独立 250 / 魔暴 +2%（偏魔法，阿修罗过渡）`,
    confidence: 'design',
    stub: true,
  },
  {
    id: 'wp_blue60_katana',
    name: '60 级蓝·太刀',
    category: 'equipment',
    slot: 'weapon',
    rarity: 'blue',
    level: 60,
    weaponType: '太刀',
    layer: { weaponPhys: 390, weaponMag: 400, independent: 250, aspd: 2 },
    source: `${DESIGN}：太刀 物攻 390 / 魔攻 400 / 独立 250 / 攻速 +2%（物魔均衡）`,
    confidence: 'design',
    stub: true,
  },
  {
    id: 'wp_blue60_greatsword',
    name: '60 级蓝·巨剑',
    category: 'equipment',
    slot: 'weapon',
    rarity: 'blue',
    level: 60,
    weaponType: '巨剑',
    layer: { weaponPhys: 460, weaponMag: 340, independent: 280, str: 10 },
    source: `${DESIGN}：巨剑 物攻 460 / 魔攻 340 / 独立 280 / 力量 +10（高物攻慢速）`,
    confidence: 'design',
    stub: true,
  },
  {
    id: 'wp_blue60_club',
    name: '60 级蓝·钝器',
    category: 'equipment',
    slot: 'weapon',
    rarity: 'blue',
    level: 60,
    weaponType: '钝器',
    layer: { weaponPhys: 440, weaponMag: 320, independent: 280, str: 12 },
    source: `${DESIGN}：钝器 物攻 440 / 魔攻 320 / 独立 280 / 力量 +12（高物攻慢速）`,
    confidence: 'design',
    stub: true,
  },
  {
    id: 'ar_white55_top',
    name: '55 级白·上衣',
    category: 'equipment',
    slot: 'top',
    rarity: 'white',
    level: 55,
    layer: { str: 12, int: 12, vit: 8, spr: 8, hp: 150, pdef: 600, mdef: 360 },
    source: `${DESIGN}：55 级白上衣 四维 +12/12/8/8、HP +150、物防 600 / 魔防 360（低于 60 级蓝上衣）`,
    confidence: 'design',
    stub: true,
  },
];

/** 蓝白装备商店陈列清单（按部位 → 等级 → id 排序）；每件都在 EQUIPMENT_REGISTRY 里（同一对象引用） */
export const SHOP_LOW_EQUIPMENT: readonly ItemDef[] = Object.freeze(
  sortShopEquipment([...MATERIALS, ...WEAPONS, ...ARMOR_ITEMS, ...OTHERVERSE_ITEMS, ...SHOP_LOW_STUBS].filter(isShopLowEquipment)),
);
