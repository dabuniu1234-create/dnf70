/**
 * 装备数据统一出口 · 数据表装配（纯数据：不得 import Phaser，也不得访问浏览器 API）。
 *
 * - 目录（ALL_ITEMS / ALL_SETS / EQUIPMENT_REGISTRY / buildLoadout）在 ./catalog.ts（panels.ts 也从那里取注册表，避免循环引用），这里原样 re-export；
 * - itemId 永不改、永不复用（存档引用它）；新增装备只追加。
 * - LOADOUT_PRESETS：背包演示 / 测试用的几套配装（毕业那套 = 65 粉光剑「寒光幻影剑」+ 60 蓝，0 增幅，与 GRADUATION_LOADOUT 同处方）。
 * - heroStatsFor()：裸装成长层（GRADUATION_BLOCKS[id].base）+ 一套 Loadout → 实体出生属性，
 *   是训练场 / 副本「换装后面板变化」的唯一入口（换装 = 重新调用并 spawn / 重建实体）。
 */

import { computeLoadout, applyLoadout } from '../../sim/equipment';
import type { EntityStatsFromBlock } from '../../sim/stats/panel';
import { entityStatsFromBlock } from '../../sim/stats/panel';
import { createBlock } from '../../sim/stats/block';
import { GRADUATION_BLOCKS, GRADUATION_LOADOUT_SPEC, characterBaseOf } from '../panels';
import type { CharacterId } from '../characters';
import { EQUIPMENT_REGISTRY, buildLoadout } from './catalog';

export { ALL_ITEMS, ALL_SETS, EQUIPMENT_REGISTRY, buildLoadout, type LoadoutSpec } from './catalog';
import type { Loadout, LoadoutDeps, LoadoutResult } from '../../sim/equipment';

export { MATERIAL } from './materials';
/** 蓝白装备商店清单（所有 NPC 通用「购买装备」；价格 = buyPrice(def)，见 sim/equipment/trade.ts） */
export { SHOP_LOW_EQUIPMENT, SHOP_LOW_STUBS } from './shop-low';

// ———————————————————————— 预设配装 ————————————————————————

const armorSet = (prefix: string) => ({
  top: `${prefix}_top`,
  shoulder: `${prefix}_shoulder`,
  bottom: `${prefix}_bottom`,
  shoes: `${prefix}_shoes`,
  belt: `${prefix}_belt`,
});

/** 训练场 / 一期初始配装预设（全部来自真实数据表；数值见各表 ※）。红字装备只用 redStat + amplify（强化已下线，没有 enhance 字段） */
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
  /** 60 级真紫轻甲职业套 5 件 + 蓝首饰 + 红字 +10 增幅 60 紫克莱尔之颤光剑（武器力量 +30 附魔；可在克伦特增幅炉里继续增幅） */
  purple60: buildLoadout({
    ...armorSet('ar_purple60_light'),
    necklace: 'acc_blue60_necklace',
    bracelet1: 'acc_blue60_bracelet',
    ring1: 'acc_blue60_ring',
    support: 'sup_blue60',
    stone: 'stone_purple65',
    weapon: { itemId: 'wp_kelaier', redStat: 'str', amplify: 10, enchantId: 'ench_weapon_str_30' },
  }, 'purple'),
  /** 65 传承：摩羯守护神轻甲 5 件 + 红字 +12 增幅 65 粉血舞旋月刀 + 首饰光强 +12 附魔 */
  inherit65: buildLoadout({
    ...armorSet('inh_mojie_light'),
    necklace: { itemId: 'acc_blue60_necklace', enchantId: 'ench_acc_light_12' },
    bracelet1: { itemId: 'acc_blue60_bracelet', enchantId: 'ench_acc_light_12' },
    bracelet2: { itemId: 'acc_blue60_bracelet', enchantId: 'ench_acc_light_12' },
    ring1: { itemId: 'acc_blue60_ring', enchantId: 'ench_acc_light_12' },
    ring2: { itemId: 'acc_blue60_ring', enchantId: 'ench_acc_light_12' },
    support: { itemId: 'sup_blue60', enchantId: 'ench_support_ind_36' },
    stone: 'stone_purple65',
    weapon: { itemId: 'wp_xuewu', redStat: 'str', amplify: 12, enchantId: 'ench_weapon_light' },
    top: { itemId: 'inh_mojie_light_top', enchantId: 'ench_top_str_38' },
  }, 'inherit'),
  /** 剑魂 二期异界 Mr.根之源 9 件（抗魔 115）+ 红字 +12 增幅 65 SS 千年之光（※ 史诗按规则不可赋予红字，这里是演示预设直接带红字，增幅炉只看有没有红字） */
  otherverse: buildLoadout({
    ...armorSet('set_sm_genzhiyuan'),
    necklace: 'set_sm_genzhiyuan_necklace',
    bracelet1: 'set_sm_genzhiyuan_bracelet',
    ring1: 'set_sm_genzhiyuan_ring',
    support: 'set_sm_genzhiyuan_support',
    stone: 'stone_purple65',
    weapon: { itemId: 'ss_qiannian', redStat: 'str', amplify: 12 },
  }, 'ov'),
  /** 毕业（剑神，0 增幅）：65 粉光剑「寒光幻影剑」+ 60 蓝轻甲 5 件 + 60 蓝首饰 / 辅助 + 65 紫魔法石 —— 与 GRADUATION_LOADOUT.swordmaster 同处方，是「一套 = Boss 40% 血」的基准配装 */
  graduate65: buildLoadout(GRADUATION_LOADOUT_SPEC.swordmaster, 'graduate'),
  /** 毕业（鬼泣，0 增幅）：65 粉太刀「鬼冥魂灵刀」+ 60 蓝布甲 5 件 + 60 蓝首饰 / 辅助 + 65 紫魔法石 */
  graduate_soul_bender: buildLoadout({
    ...armorSet('growth_60_cloth'),
    necklace: 'acc_blue60_necklace',
    bracelet1: 'acc_blue60_bracelet',
    bracelet2: 'acc_blue60_bracelet',
    ring1: 'acc_blue60_ring',
    ring2: 'acc_blue60_ring',
    support: 'sup_blue60',
    stone: 'stone_purple65',
    weapon: 'wp_guiming',
  }, 'grad_sb'),
  /** 毕业（剑影，0 增幅）：65 粉太刀「冥影断魂刀」+ 60 蓝皮甲 5 件 + 60 蓝首饰 / 辅助 + 65 紫魔法石 */
  graduate_ghostblade: buildLoadout({
    ...armorSet('growth_60_leather'),
    necklace: 'acc_blue60_necklace',
    bracelet1: 'acc_blue60_bracelet',
    bracelet2: 'acc_blue60_bracelet',
    ring1: 'acc_blue60_ring',
    ring2: 'acc_blue60_ring',
    support: 'sup_blue60',
    stone: 'stone_purple65',
    weapon: 'wp_mingying',
  }, 'grad_gb'),
  /** 毕业（枪炮师，0 增幅）：65 粉手炮「炙炎重炮·祝融」+ 60 蓝重甲 5 件 + 60 蓝首饰 / 辅助 + 65 紫魔法石 */
  graduate_launcher: buildLoadout({
    ...armorSet('ar_blue60_heavy'),
    necklace: 'acc_blue60_necklace',
    bracelet1: 'acc_blue60_bracelet',
    bracelet2: 'acc_blue60_bracelet',
    ring1: 'acc_blue60_ring',
    ring2: 'acc_blue60_ring',
    support: 'sup_blue60',
    stone: 'stone_purple65',
    weapon: 'wp_zhurong',
  }, 'grad_ln'),
  /** 毕业（元素师，0 增幅）：65 粉法杖「星辰元素法杖」+ 60 蓝布甲 5 件 + 60 蓝首饰 / 辅助 + 65 紫魔法石 */
  graduate_elementalist: buildLoadout({
    ...armorSet('growth_60_cloth'),
    necklace: 'acc_blue60_necklace',
    bracelet1: 'acc_blue60_bracelet',
    bracelet2: 'acc_blue60_bracelet',
    ring1: 'acc_blue60_ring',
    ring2: 'acc_blue60_ring',
    support: 'sup_blue60',
    stone: 'stone_purple65',
    weapon: 'wp_xingchen',
  }, 'grad_el'),
});

export const GRADUATION_WEAPON_PRESETS = Object.freeze({
  'soul-bender': LOADOUT_PRESETS.graduate_soul_bender,
  ghostblade: LOADOUT_PRESETS.graduate_ghostblade,
  launcher: LOADOUT_PRESETS.graduate_launcher,
  elementalist: LOADOUT_PRESETS.graduate_elementalist,
});

export type LoadoutPresetName = keyof typeof LOADOUT_PRESETS;

// ———————————————————————— 换装 → 面板 ————————————————————————

/** 当前配装的汇总（含技能修改器 / 套装件数） */
export function loadoutResultOf(loadout: Loadout, deps: Pick<LoadoutDeps, 'skillInfoOf'> = {}): LoadoutResult {
  return computeLoadout(loadout, { registry: EQUIPMENT_REGISTRY, skillInfoOf: deps.skillInfoOf });
}

/**
 * 角色 + 配装 → 实体出生属性。未传等级时沿用毕业预设。
 * 换装后重新调用即得新面板（面板变化 = 由此派生的 physicalAtk / hp / pcrit … 不同）。
 */
export function heroStatsFor(characterId: CharacterId, loadout: Loadout, deps: Pick<LoadoutDeps, 'skillInfoOf'> & { level?: number } = {}, antiMagicThreshold?: number): EntityStatsFromBlock {
  const base = GRADUATION_BLOCKS[characterId];
  if (!base) throw new Error(`未知角色「${characterId}」`);
  const level = deps.level ?? base.level;
  const core = level === base.level ? { level, base: base.base, buff: base.buff } : { level, base: characterBaseOf(characterId, level) };
  const block = applyLoadout(createBlock(core), loadoutResultOf(loadout, deps));
  return entityStatsFromBlock(block, { antiMagicThreshold });
}
