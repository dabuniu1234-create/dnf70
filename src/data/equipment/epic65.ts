/**
 * 65 级史诗全套装备（参考 Dawnbreak 毕业史诗设计，纯数据：不得 import Phaser / DOM）。
 *
 * - 防具 5 件套 `set_ss_dawn_armor`（「破晓星辉」战甲套装，3/5 件套效果）
 * - 首饰 3 件套 `set_ss_star_acc`（「苍穹星陨」首饰套装，3 件套效果）
 * - 65 史诗巨剑 `ss_duanhun`（「断魂血刃」）、左槽 `ss_dawn_support`、右槽 `ss_dawn_stone`、称号 `ss_dawn_title`
 */

import type { ItemDef, SetDef, SlotFamily } from '../../sim/equipment/types';
import { standardWeaponLayer } from './weapon-curve';

const SRC = 'dawnbreak 毕业史诗参考（设计值）';

const ARMOR_SLOTS: readonly SlotFamily[] = ['top', 'shoulder', 'bottom', 'shoes', 'belt'];
const ACC_SLOTS: readonly SlotFamily[] = ['necklace', 'bracelet', 'ring'];

export const EPIC65_SETS: readonly SetDef[] = [
  {
    id: 'set_ss_dawn_armor',
    name: '星辉战甲',
    slots: ARMOR_SLOTS,
    effects: {
      3: [
        { kind: 'stat', layer: { str: 85, int: 85, pcrit: 5, mcrit: 5, aspd: 4, cast: 6 } },
        { kind: 'special', id: 'dawn_armor_3', text: '3 件套：攻击时额外增加 12% 暴击伤害' },
      ],
      5: [
        { kind: 'stat', layer: { str: 140, int: 140, vit: 80, spr: 80, hp: 900, mp: 900, damagePct: 18, fireStrong: 18, iceStrong: 18, lightStrong: 18, darkStrong: 18 } },
        { kind: 'special', id: 'dawn_armor_5', text: '5 件套：攻击时伤害 +18%，全属性强化 +18' },
      ],
    },
    source: SRC,
    confidence: 'design',
  },
  {
    id: 'set_ss_star_acc',
    name: '苍穹星陨',
    slots: ACC_SLOTS,
    effects: {
      3: [
        { kind: 'stat', layer: { str: 65, int: 65, additionalPct: 15, fireStrong: 22, iceStrong: 22, lightStrong: 22, darkStrong: 22, aspd: 5, mspd: 5, cast: 7 } },
        { kind: 'special', id: 'star_acc_3', text: '3 件套：攻击时附加 15% 白字伤害，全属性强化 +22' },
      ],
    },
    source: SRC,
    confidence: 'design',
  },
];

export const EPIC65_ITEMS: readonly ItemDef[] = [
  {
    id: 'ss_duanhun',
    name: '断魂血刃',
    category: 'equipment',
    slot: 'weapon',
    rarity: 'ss',
    level: 65,
    weaponType: '巨剑',
    weaponElement: 'fire',
    layer: standardWeaponLayer('巨剑', 'ss', 65, { pcrit: 5, fireStrong: 24, damagePct: 12 }),
    specials: [{ id: 'duanhun_bleed', text: '攻击出血状态敌人时附加 25% 伤害' }],
    source: SRC,
    confidence: 'design',
  },
  // —— 星辉战甲 5 件防具 ——
  {
    id: 'ss_dawn_shoulder',
    name: '星辉战甲护肩',
    category: 'equipment',
    slot: 'shoulder',
    rarity: 'ss',
    level: 65,
    armorType: '重甲',
    setId: 'set_ss_dawn_armor',
    layer: { str: 62, int: 58, vit: 42, spr: 36, hp: 520, pdef: 1560, mdef: 920, aspd: 4, pcrit: 4, mcrit: 4, antiMagic: 28 },
    specials: [{ id: 'dawn_shoulder_sp', text: '物理 / 魔法暴击率 +4%，攻击速度 +4%' }],
    source: SRC,
    confidence: 'design',
  },
  {
    id: 'ss_dawn_top',
    name: '星辉战甲胸甲',
    category: 'equipment',
    slot: 'top',
    rarity: 'ss',
    level: 65,
    armorType: '重甲',
    setId: 'set_ss_dawn_armor',
    layer: { str: 78, int: 72, vit: 52, spr: 44, hp: 760, pdef: 2180, mdef: 1280, damagePct: 8, antiMagic: 30 },
    specials: [{ id: 'dawn_top_sp', text: '伤害增加 +8%' }],
    source: SRC,
    confidence: 'design',
  },
  {
    id: 'ss_dawn_bottom',
    name: '星辉战甲护腿',
    category: 'equipment',
    slot: 'bottom',
    rarity: 'ss',
    level: 65,
    armorType: '重甲',
    setId: 'set_ss_dawn_armor',
    layer: { str: 74, int: 68, vit: 48, spr: 40, hp: 680, pdef: 1980, mdef: 1160, pcrit: 3, mcrit: 3, antiMagic: 28 },
    specials: [{ id: 'dawn_bottom_sp', text: 'Lv 45 主动技能攻击力 +12%' }],
    source: SRC,
    confidence: 'design',
  },
  {
    id: 'ss_dawn_belt',
    name: '星辉战甲腰带',
    category: 'equipment',
    slot: 'belt',
    rarity: 'ss',
    level: 65,
    armorType: '重甲',
    setId: 'set_ss_dawn_armor',
    layer: { str: 56, int: 52, vit: 38, spr: 34, hp: 460, pdef: 1380, mdef: 840, cast: 5, evade: 3, antiMagic: 26 },
    specials: [{ id: 'dawn_belt_sp', text: '施放速度 +5%，回避率 +3%' }],
    source: SRC,
    confidence: 'design',
  },
  {
    id: 'ss_dawn_shoes',
    name: '星辉战甲战靴',
    category: 'equipment',
    slot: 'shoes',
    rarity: 'ss',
    level: 65,
    armorType: '重甲',
    setId: 'set_ss_dawn_armor',
    layer: { str: 54, int: 50, vit: 36, spr: 32, hp: 440, pdef: 1290, mdef: 790, mspd: 8, antiMagic: 26 },
    specials: [{ id: 'dawn_shoes_sp', text: '移动速度 +8%' }],
    source: SRC,
    confidence: 'design',
  },
  // —— 苍穹星陨 3 件首饰 ——
  {
    id: 'ss_star_necklace',
    name: '苍穹星陨项链',
    category: 'equipment',
    slot: 'necklace',
    rarity: 'ss',
    level: 65,
    setId: 'set_ss_star_acc',
    layer: { str: 46, int: 46, spr: 62, mdef: 2450, damagePct: 10, antiMagic: 26 },
    specials: [{ id: 'star_neck_sp', text: '攻击时伤害增加 +10%（灵魂猎者级）' }],
    source: SRC,
    confidence: 'design',
  },
  {
    id: 'ss_star_bracelet',
    name: '苍穹星陨手镯',
    category: 'equipment',
    slot: 'bracelet',
    rarity: 'ss',
    level: 65,
    setId: 'set_ss_star_acc',
    layer: { str: 44, int: 44, vit: 58, mdef: 1960, pcrit: 6, mcrit: 6, antiMagic: 24 },
    specials: [{ id: 'star_brace_sp', text: '物理 / 魔法暴击 +6%' }],
    source: SRC,
    confidence: 'design',
  },
  {
    id: 'ss_star_ring',
    name: '苍穹星陨之戒',
    category: 'equipment',
    slot: 'ring',
    rarity: 'ss',
    level: 65,
    setId: 'set_ss_star_acc',
    layer: { str: 52, int: 52, mdef: 1720, otherPhys: 65, otherMag: 65, independent: 95, antiMagic: 26 },
    specials: [{ id: 'star_ring_sp', text: '三攻基础大幅提升（骨戒级参考）' }],
    source: SRC,
    confidence: 'design',
  },
  // —— 史诗左右槽 + 史诗称号 ——
  {
    id: 'ss_dawn_support',
    name: '王权圣辉徽章',
    category: 'equipment',
    slot: 'support',
    rarity: 'ss',
    level: 65,
    layer: { str: 58, int: 58, vit: 46, spr: 46, otherPhys: 82, otherMag: 82, independent: 120, antiMagic: 32 },
    specials: [{ id: 'dawn_support_sp', text: '觉醒主动技能等级 +1' }],
    source: SRC,
    confidence: 'design',
  },
  {
    id: 'ss_dawn_stone',
    name: '星辰泪石',
    category: 'equipment',
    slot: 'stone',
    rarity: 'ss',
    level: 65,
    layer: { str: 42, int: 42, vit: 42, spr: 42, fireStrong: 38, iceStrong: 38, lightStrong: 38, darkStrong: 38, antiMagic: 34 },
    specials: [{ id: 'dawn_stone_sp', text: '全属性强化 +38' }],
    source: SRC,
    confidence: 'design',
  },
  {
    id: 'ss_dawn_title',
    name: '天界圣光',
    category: 'equipment',
    slot: 'title',
    rarity: 'ss',
    level: 60,
    layer: { str: 48, int: 48, vit: 35, spr: 35, hp: 380, mp: 380, otherPhys: 36, otherMag: 36, independent: 55, pcrit: 5, mcrit: 5, aspd: 3, cast: 3, mspd: 3, fireStrong: 15, iceStrong: 15, lightStrong: 15, darkStrong: 15 },
    specials: [{ id: 'dawn_title_sp', text: '攻击时 5% 几率增加 30 点四维与 3% 三速' }],
    source: SRC,
    confidence: 'design',
  },
];
