/**
 * 附魔卡片 · 数据表（docs/design/70/formulas.md §5.1「部位-可选附魔（70 版本末期档位，S02 高）」）。
 *
 * | 部位 | 可附魔 | 档位 |
 * | 武器 | 力量 / 属性攻击（火·冰·光·暗） | 力量 15/20/25/30（※具体卡待确认） |
 * | 上衣、下装 | 力量 / 智力 | 30 / 35 / 38 |
 * | 头肩、腰带、鞋 | 物理暴击（腰带/鞋另有 HP/移速类，待确认） | 物爆 3%/4%/5%（※） |
 * | 项链、手镯、戒指 | 属性强化 / 独立攻击 | 属强 3/6/9/11/12；独立 11/23/35/40/46 |
 * | 辅助装备 | 独立攻击 / 力量 / 智力（※待确认） | 独立 20/36/60（※） |
 * | 魔法石 | 70 版本无附魔（待确认） | — |
 *
 * 本目录是纯数据：不得 import Phaser，也不得访问浏览器 API（有测试守护）。
 */

import type { EnchantDef } from '../../sim/equipment/types';
import type { Element, StatKey, StatLayer } from '../../sim/stats/types';

const ELEMENT_NAMES: Readonly<Record<Element, string>> = Object.freeze({ fire: '火', ice: '冰', light: '光', dark: '暗' });
const ELEMENT_KEY: Readonly<Record<Element, StatKey>> = Object.freeze({ fire: 'fireStrong', ice: 'iceStrong', light: 'lightStrong', dark: 'darkStrong' });

function card(id: string, name: string, slots: readonly EnchantDef['slots'][number][], tier: number, layer: StatLayer, source: string, confidence: EnchantDef['confidence'], extra: Partial<EnchantDef> = {}): EnchantDef {
  return { id, name, slots, tier, layer, source, confidence, ...extra };
}

const ENCHANTS_LIST: EnchantDef[] = [];

// —— 武器：力量 15/20/25/30（※） ——
for (const value of [15, 20, 25, 30]) {
  ENCHANTS_LIST.push(card(`ench_weapon_str_${value}`, `力量 +${value}（武器）`, ['weapon'], value, { str: value }, 'formulas §5.1 武器力量档位（※）', 'design', { stub: true }));
}
// —— 武器：属性攻击（火 / 冰 / 光 / 暗） ——
for (const element of ['fire', 'ice', 'light', 'dark'] as const) {
  ENCHANTS_LIST.push(card(`ench_weapon_${element}`, `${ELEMENT_NAMES[element]}属性攻击（武器）`, ['weapon'], 1, {}, 'formulas §5「武器附魔属性攻击后，普通攻击与无属性技能变为该属性」（S02 高）', 'high', { elementAttack: element }));
}
// —— 上衣 / 下装：力量 / 智力 30/35/38 ——
for (const [key, label] of [['str', '力量'], ['int', '智力']] as const) {
  for (const value of [30, 35, 38]) {
    ENCHANTS_LIST.push(card(`ench_top_${key}_${value}`, `${label} +${value}（上衣/下装）`, ['top', 'bottom'], value, { [key]: value }, 'formulas §5.1 上衣/下装档位（S02 高）', 'high'));
  }
}
// —— 头肩 / 腰带 / 鞋：物理暴击 3%/4%/5%（※） ——
for (const slot of ['shoulder', 'belt', 'shoes'] as const) {
  for (const value of [3, 4, 5]) {
    ENCHANTS_LIST.push(card(`ench_${slot}_pcrit_${value}`, `物理暴击 +${value}%（${slot === 'shoulder' ? '头肩' : slot === 'belt' ? '腰带' : '鞋'}）`, [slot], value, { pcrit: value }, 'formulas §5.1 物爆档位（※）', 'design', { stub: true }));
  }
}
// —— 腰带 / 鞋 的 HP / 移速类（待确认，※ 设计值） ——
ENCHANTS_LIST.push(card('ench_belt_hp_250', 'HP +250（腰带）', ['belt'], 2, { hp: 250 }, 'formulas §5.1「腰带/鞋另有 HP/移速类，待确认」（※）', 'design', { stub: true }));
ENCHANTS_LIST.push(card('ench_shoes_mspd_1', '移动速度 +1%（鞋）', ['shoes'], 2, { mspd: 1 }, 'formulas §5.1「腰带/鞋另有 HP/移速类，待确认」（※）', 'design', { stub: true }));
// —— 首饰：属强 3/6/9/11/12 × 四属性 ——
for (const element of ['fire', 'ice', 'light', 'dark'] as const) {
  for (const value of [3, 6, 9, 11, 12]) {
    ENCHANTS_LIST.push(card(`ench_acc_${element}_${value}`, `${ELEMENT_NAMES[element]}属性强化 +${value}（首饰）`, ['necklace', 'bracelet', 'ring'], value, { [ELEMENT_KEY[element]]: value }, 'formulas §5.1 首饰属强档位（S02 高）', 'high'));
  }
}
// —— 首饰：独立 11/23/35/40/46 ——
for (const value of [11, 23, 35, 40, 46]) {
  ENCHANTS_LIST.push(card(`ench_acc_ind_${value}`, `独立攻击 +${value}（首饰）`, ['necklace', 'bracelet', 'ring'], value, { independent: value }, 'formulas §5.1 首饰独立档位（S02 高）', 'high'));
}
// —— 辅助装备：独立 20/36/60（※） ——
for (const value of [20, 36, 60]) {
  ENCHANTS_LIST.push(card(`ench_support_ind_${value}`, `独立攻击 +${value}（辅助装备）`, ['support'], value, { independent: value }, 'formulas §5.1 辅助装备档位（※待确认）', 'design', { stub: true }));
}

export const ENCHANTS: readonly EnchantDef[] = ENCHANTS_LIST;

export const ENCHANT_REGISTRY: ReadonlyMap<string, EnchantDef> = new Map(ENCHANTS.map((c) => [c.id, c] as const));

export function getEnchantCard(id: string): EnchantDef | undefined {
  return ENCHANT_REGISTRY.get(id);
}
