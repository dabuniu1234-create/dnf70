/**
 * 防具 / 首饰 / 辅助装备 / 魔法石 · 数据表（docs/design/70/equipment.md §1 / §5 / §6）。
 *
 * | 表 | 来源 | 置信度 |
 * |---|---|---|
 * | 60 级蓝散件（ar_blue60）「力量/智力 +20，体力/精神 +15，HP +300」 | equipment.md §6 ※ 设计 | design |
 * | 60 级真紫职业套（ar_purple60）「套装 力量/智力 +60，攻速 +2%，HP +250，1 级核心 Buff」 | equipment.md §6 ※ 设计 | design |
 * | 65 传承摩羯守护神（set_inherit_mojie_*）「力量/智力 +110，体力/精神 +60，HP +400，MP +600，攻速 +4%，移速 +4%，施放 +6%，回避 +3.5%，全抗 +12；剑魂 破极兵刃 +1、狂战 暴走 +2、阿修罗 杀意波动 +2」 | equipment.md §5 ※ 设计（段名 S30 中；单件参考 55~60 神圣控魂女神 S29） | design |
 * | 黑色瘟疫套装（真野猪套，ar_heisewenyi）「分职业套装，全文待确认」 | equipment.md §6 | tbc（stub） |
 *
 * 单件数值除 S29 给出的「55~60 护肩：抗魔 +23、HP +350、攻速 +3%、力量 +20、体力 +18、智力 +11」外均为 ※ 设计值；
 * 物防按 60 级防具常见量级给 ※（公式只吃防御 / (防御 + 攻击方等级×200)）。
 * 本目录是纯数据：不得 import Phaser，也不得访问浏览器 API（有测试守护）。
 */

import type { ItemDef, SetDef, SetEffect, SlotFamily } from '../../sim/equipment/types';
import { ARMOR_TYPE_KEY, type ArmorType, type SlayerArmorType } from '../../sim/equipment/types';
import type { StatLayer } from '../../sim/stats/types';

const SLAYER_ARMOR_TYPES: readonly SlayerArmorType[] = ['轻甲', '重甲', '板甲'];

const DESIGN = 'equipment.md §6 ※ 设计值';
const ARMOR_SLOTS: readonly SlotFamily[] = ['top', 'shoulder', 'bottom', 'shoes', 'belt'];
const ACCESSORY_SLOTS: readonly SlotFamily[] = ['necklace', 'bracelet', 'ring'];
/** 材质在 id 里的短名 */
const key = (armor: ArmorType): string => ARMOR_TYPE_KEY[armor];

/** 部位中文名 */
export const SLOT_NAMES: Readonly<Record<SlotFamily, string>> = Object.freeze({
  weapon: '武器',
  top: '上衣',
  shoulder: '头肩',
  bottom: '下装',
  shoes: '鞋',
  belt: '腰带',
  necklace: '项链',
  bracelet: '手镯',
  ring: '戒指',
  support: '辅助装备',
  stone: '魔法石',
  title: '称号',
});

/** 防具部位权重（上衣 > 下装 > 头肩 > 腰带 > 鞋）※ */
const SLOT_WEIGHT: Readonly<Partial<Record<SlotFamily, number>>> = Object.freeze({ top: 1.4, shoulder: 1, bottom: 1.3, shoes: 0.8, belt: 0.9 });

/** 材质修正：重甲力量 / 体力 / HP 偏高；板甲智力 / 精神 / HP 偏高（鬼剑士甲精通 ※） */
function armorLayer(slot: SlotFamily, armor: ArmorType, base: Readonly<Record<'str' | 'int' | 'vit' | 'spr' | 'hp' | 'mp', number>>): StatLayer {
  const w = SLOT_WEIGHT[slot] ?? 1;
  const r = (v: number): number => Math.round(v);
  const out: Record<string, number> = {};
  let str = base.str * w;
  let int = base.int * w;
  let vit = base.vit * w;
  let spr = base.spr * w;
  let hp = base.hp * w;
  let mp = (base.mp ?? 0) * w;
  if (armor === '布甲') {
    int *= 1.15;
    spr *= 1.15;
    mp *= 1.3;
    str *= 0.85;
    vit *= 0.85;
  } else if (armor === '皮甲') {
    str *= 1.05;
    int *= 1.05;
    hp *= 0.95;
  } else if (armor === '重甲') {
    str *= 1.15;
    vit *= 1.1;
    hp *= 1.25;
    int *= 0.9;
    spr *= 0.9;
  } else if (armor === '板甲') {
    int *= 1.15;
    spr *= 1.1;
    hp *= 1.1;
    mp *= 1.3;
    str *= 0.9;
    vit *= 0.9;
  }
  out.str = r(str);
  out.int = r(int);
  out.vit = r(vit);
  out.spr = r(spr);
  out.hp = r(hp);
  if (mp > 0) out.mp = r(mp);
  return out;
}

/** 防具物防（※：60 级蓝 = 800 × 部位权重；传承 ×1.4；紫 ×1.5；粉 ×1.8） */
function armorDefense(slot: SlotFamily, scale: number): { pdef: number; mdef: number } {
  const w = SLOT_WEIGHT[slot] ?? 1;
  const pdef = Math.round(800 * w * scale);
  return { pdef, mdef: Math.round(pdef * 0.6) };
}

// ———————————————————————— 60 级蓝散件 ————————————————————————

export function blueArmorLayer(slot: SlotFamily, armor: ArmorType): StatLayer {
  return { ...armorLayer(slot, armor, { str: 20, int: 20, vit: 15, spr: 15, hp: 300, mp: 0 }), ...armorDefense(slot, 1) };
}

export const BLUE60_ITEMS: readonly ItemDef[] = SLAYER_ARMOR_TYPES.flatMap((armor) =>
  ARMOR_SLOTS.map((slot) => {
    const layer = blueArmorLayer(slot, armor);
    return {
      id: `ar_blue60_${key(armor)}_${slot}`,
      name: `60 级蓝${armor}·${SLOT_NAMES[slot]}`,
      category: 'equipment' as const,
      slot,
      rarity: 'blue' as const,
      level: 60,
      armorType: armor,
      layer,
      source: `${DESIGN}（${armor}${SLOT_NAMES[slot]}：力量/智力 +20，体力/精神 +15，HP +300；物防 ※）`,
      confidence: 'design' as const,
      stub: true,
    };
  }),
);

/** 60 级蓝首饰（※：HP/MP +150，体力/精神 +5） */
export const BLUE60_ACCESSORIES: readonly ItemDef[] = ACCESSORY_SLOTS.map((slot) => ({
  id: `acc_blue60_${slot}`,
  name: `60 级蓝·${SLOT_NAMES[slot]}`,
  category: 'equipment' as const,
  slot,
  rarity: 'blue' as const,
  level: 60,
  layer: { hp: 150, mp: 150, vit: 5, spr: 5 },
  source: `${DESIGN}（首饰 ※）`,
  confidence: 'design' as const,
  stub: true,
}));

/** 60 级蓝辅助装备（※：独立 +40）与 65 级紫魔法石（※：独立 +30，HP +150） */
export const BLUE60_SUPPORT: ItemDef = {
  id: 'sup_blue60',
  name: '60 级蓝·辅助装备',
  category: 'equipment',
  slot: 'support',
  rarity: 'blue',
  level: 60,
  layer: { independent: 40, str: 10, int: 10 },
  source: `${DESIGN}（辅助装备 60 级任务开启，equipment.md §1 待确认）`,
  confidence: 'design',
  stub: true,
};

export const PURPLE65_STONE: ItemDef = {
  id: 'stone_purple65',
  name: '65 级紫·魔法石',
  category: 'equipment',
  slot: 'stone',
  rarity: 'purple',
  level: 65,
  layer: { independent: 30, hp: 150 },
  source: `${DESIGN}（魔法石 65 级任务开启，equipment.md §1 待确认；70 版本无附魔）`,
  confidence: 'design',
  stub: true,
};

// ———————————————————————— 60 级真紫职业套 ————————————————————————

/** 各材质职业套的「1 级核心 Buff」：轻甲 = 剑魂 破极兵刃，重甲 = 狂战士 暴走，板甲 = 阿修罗 杀意波动（※ 对应关系） */
export const CORE_BUFF_OF_ARMOR: Readonly<Record<SlayerArmorType, { skillId: string; label: string }>> = Object.freeze({
  轻甲: { skillId: 'sm_poji', label: '破极兵刃 +1' },
  重甲: { skillId: 'bz_baozou', label: '暴走 +1' },
  板甲: { skillId: 'as_shayi', label: '杀意波动 +1' },
});

const purpleSet = (armor: SlayerArmorType): SetDef => ({
  id: `set_purple60_${key(armor)}`,
  name: `60 级真紫·${armor}职业套`,
  slots: ARMOR_SLOTS,
  effects: {
    5: [
      { kind: 'stat', layer: { str: 60, int: 60, aspd: 2, hp: 250 } },
      { kind: 'skillLevel', skillId: CORE_BUFF_OF_ARMOR[armor].skillId, add: 1 },
    ] satisfies SetEffect[],
  },
  source: `${DESIGN}（60 级真紫套：套装 力量/智力 +60，攻速 +2%，HP +250，1 级核心 Buff ${CORE_BUFF_OF_ARMOR[armor].label}）`,
  confidence: 'design',
  stub: true,
});

export const PURPLE60_SETS: readonly SetDef[] = SLAYER_ARMOR_TYPES.map(purpleSet);

/** 真红单件（※：蓝件 ×1.5，另 +物防） */
export const PURPLE60_ITEMS: readonly ItemDef[] = SLAYER_ARMOR_TYPES.flatMap((armor) =>
  ARMOR_SLOTS.map((slot) => {
    const layer: StatLayer = { ...armorLayer(slot, armor, { str: 30, int: 30, vit: 25, spr: 25, hp: 500, mp: 0 }), ...armorDefense(slot, 1.5) };
    return {
      id: `ar_purple60_${key(armor)}_${slot}`,
      name: `60 级真紫${armor}·${SLOT_NAMES[slot]}`,
      category: 'equipment' as const,
      slot,
      rarity: 'purple' as const,
      level: 60,
      armorType: armor,
      layer,
      setId: `set_purple60_${key(armor)}`,
      source: `${DESIGN}（${armor}${SLOT_NAMES[slot]}）`,
      confidence: 'design' as const,
      stub: true,
    };
  }),
);

// ———————————————————————— 65 传承：摩羯守护神 ————————————————————————

/** 传承 5 件套效果（equipment.md §5 ※：在 55~60 基础上） */
const INHERIT_FULL: StatLayer = { str: 110, int: 110, vit: 60, spr: 60, hp: 400, mp: 600, aspd: 4, mspd: 4, cast: 6, evade: 3.5, fireResist: 12, iceResist: 12, lightResist: 12, darkResist: 12 };
/** 传承 3 件套效果（※ 设计：5 件的一半，四维取整） */
const INHERIT_PARTIAL: StatLayer = { str: 55, int: 55, vit: 30, spr: 30, hp: 200, mp: 300, aspd: 2, mspd: 2, cast: 3, evade: 1.5, fireResist: 6, iceResist: 6, lightResist: 6, darkResist: 6 };
const INHERIT_SKILLS: readonly SetEffect[] = [
  { kind: 'skillLevel', skillId: 'sm_poji', add: 1 },
  { kind: 'skillLevel', skillId: 'bz_baozou', add: 2 },
  { kind: 'skillLevel', skillId: 'as_shayi', add: 2 },
];

const inheritSet = (armor: SlayerArmorType): SetDef => ({
  id: `set_inherit_mojie_${key(armor)}`,
  name: `传承：摩羯守护神的${armor}套装`,
  slots: ARMOR_SLOTS,
  effects: {
    3: [{ kind: 'stat', layer: INHERIT_PARTIAL }],
    5: [{ kind: 'stat', layer: INHERIT_FULL }, ...INHERIT_SKILLS],
  },
  source: 'equipment.md §5 65 摩羯守护神（※ 设计：段名 S30 中；3 件为一期补的过渡档 ※）',
  confidence: 'design',
  stub: true,
});

export const INHERIT_SETS: readonly SetDef[] = SLAYER_ARMOR_TYPES.map(inheritSet);

/** 传承单件：S29「55~60 护肩 抗魔 +23、HP +350、攻速 +3%、力量 +20、体力 +18、智力 +11」× 1.15（※ 65 级） */
const INHERIT_SHOULDER_BASE = { str: 23, int: 13, vit: 21, spr: 9, hp: 400, mp: 60 } as const;
const INHERIT_ANTI_MAGIC = 26;

export const INHERIT_ITEMS: readonly ItemDef[] = SLAYER_ARMOR_TYPES.flatMap((armor) =>
  ARMOR_SLOTS.map((slot) => {
    const layer: StatLayer = {
      ...armorLayer(slot, armor, INHERIT_SHOULDER_BASE),
      ...armorDefense(slot, 1.4),
      ...(slot === 'shoulder' ? { aspd: 3 } : {}),
      antiMagic: slot === 'shoulder' ? INHERIT_ANTI_MAGIC : Math.round(INHERIT_ANTI_MAGIC * (SLOT_WEIGHT[slot] ?? 1)),
    };
    return {
      id: `inh_mojie_${key(armor)}_${slot}`,
      name: `传承：摩羯守护神的${SLOT_NAMES[slot]}（${armor}）`,
      category: 'equipment' as const,
      slot,
      rarity: 'inherit' as const,
      level: 65,
      itemLevel: 65,
      armorType: armor,
      layer,
      setId: `set_inherit_mojie_${key(armor)}`,
      source: 'equipment.md §5 传承 60~65 摩羯守护神（S30 中）；单件参考 55~60 神圣控魂女神护肩（S29 中）× 1.15 ※',
      confidence: 'design' as const,
      stub: true,
    };
  }),
);

// ———————————————————————— 黑色瘟疫套装（真野猪套，占位） ————————————————————————

export const HEISEWENYI_SET: SetDef = {
  id: 'set_heisewenyi',
  name: '黑色瘟疫套装（真野猪套）',
  slots: ARMOR_SLOTS,
  effects: { 5: [{ kind: 'special', id: 'heisewenyi_full', text: '分职业套装效果（全文待确认，S15 提及）' }] },
  source: 'equipment.md §6 ar_heisewenyi（真野猪材料兑换，分职业套装，全文待确认）',
  confidence: 'tbc',
  stub: true,
};

/** 真野猪单件（※ 占位：粉 68，数值待全文确认；暂按真紫 ×1.3） */
export const HEISEWENYI_ITEMS: readonly ItemDef[] = ARMOR_SLOTS.map((slot) => {
  const layer: StatLayer = { ...armorLayer(slot, '重甲', { str: 40, int: 40, vit: 30, spr: 30, hp: 650, mp: 0 }), ...armorDefense(slot, 1.8) };
  return {
    id: `ar_heisewenyi_${slot}`,
    name: `黑色瘟疫·${SLOT_NAMES[slot]}`,
    category: 'equipment',
    slot,
    rarity: 'pink',
    level: 68,
    armorType: '重甲',
    layer,
    setId: HEISEWENYI_SET.id,
    source: 'equipment.md §6 ar_heisewenyi（全文待确认；单件数值 ※ 占位）',
    confidence: 'tbc',
    stub: true,
  };
});

export const ARMOR_SETS: readonly SetDef[] = [...PURPLE60_SETS, ...INHERIT_SETS, HEISEWENYI_SET];
export const STARTER_ARMOR_SLOTS = ['top', 'shoulder', 'bottom', 'belt', 'shoes'] as const;
const starterMaterials = ['轻甲', '布甲', '皮甲', '板甲'] as const;
export const ARMOR_ITEMS: readonly ItemDef[] = [
  ...starterMaterials.flatMap((armor) => STARTER_ARMOR_SLOTS.map((slot): ItemDef => ({
    id: `ar_starter_${key(armor)}_${slot}`, name: `练习${armor}·${SLOT_NAMES[slot]}`,
    category: 'equipment', slot, rarity: 'white', level: 1, armorType: armor, layer: armorDefense(slot, 0.01),
    source: '基础职业新手装备 ※ 暂定值', confidence: 'design',
  }))),
  ...BLUE60_ITEMS,
  ...PURPLE60_ITEMS,
  ...INHERIT_ITEMS,
  ...HEISEWENYI_ITEMS,
  ...BLUE60_ACCESSORIES,
  BLUE60_SUPPORT,
  PURPLE65_STONE,
];
