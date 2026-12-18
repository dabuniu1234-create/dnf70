/**
 * 装备系统类型 · 纯规则层（docs/design/70/equipment.md、formulas.md §3 / §4 / §5、main-design §7.2）。
 *
 * 模型：
 * - ItemDef（模板，数据表）→ ItemInstance（实例：强化 / 增幅 / 红字 / 附魔 / 耐久，可存档）→ Loadout（13 个部位）；
 * - computeLoadout() 把一件件实例汇总成装备层 StatLayer（给 src/sim/stats 的 StatBlock.equipment）
 *   + 技能修改器（异界套 3/6/9、散件气息）+ 武器属性 + 套装件数；
 * - 强化 / 增幅 / 附魔是三个独立规则模块，只改 ItemInstance，不碰面板；穿脱后由属性层重算面板。
 */

import type { Element, StatLayer } from '../stats/types';

export type { Element };

/** 13 个装备部位（实例槽位；手镯 / 戒指各 2 个） */
export type EquipSlot = 'weapon' | 'top' | 'shoulder' | 'bottom' | 'shoes' | 'belt' | 'necklace' | 'bracelet1' | 'bracelet2' | 'ring1' | 'ring2' | 'support' | 'stone' | 'title';

/** 模板部位（手镯 / 戒指不分左右） */
export type SlotFamily = 'weapon' | 'top' | 'shoulder' | 'bottom' | 'shoes' | 'belt' | 'necklace' | 'bracelet' | 'ring' | 'support' | 'stone' | 'title';

export const EQUIP_SLOTS: readonly EquipSlot[] = ['weapon', 'top', 'shoulder', 'bottom', 'shoes', 'belt', 'necklace', 'bracelet1', 'bracelet2', 'ring1', 'ring2', 'support', 'stone', 'title'];

export const SLOT_FAMILY: Readonly<Record<EquipSlot, SlotFamily>> = Object.freeze({
  weapon: 'weapon',
  top: 'top',
  shoulder: 'shoulder',
  bottom: 'bottom',
  shoes: 'shoes',
  belt: 'belt',
  necklace: 'necklace',
  bracelet1: 'bracelet',
  bracelet2: 'bracelet',
  ring1: 'ring',
  ring2: 'ring',
  support: 'support',
  stone: 'stone',
  title: 'title',
});

export const SLOT_LABELS: Readonly<Record<SlotFamily, string>> = Object.freeze({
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

/** 可以强化的部位（凯丽）：武器 + 防具 5 件（formulas §3；首饰 / 辅助 / 魔法石只能增幅） */
export const ENHANCEABLE_SLOTS: readonly SlotFamily[] = ['weapon', 'top', 'shoulder', 'bottom', 'shoes', 'belt'];
/** 70 版本可附魔的部位（formulas §5.1；魔法石无附魔） */
export const ENCHANTABLE_SLOTS: readonly SlotFamily[] = ['weapon', 'top', 'shoulder', 'bottom', 'shoes', 'belt', 'necklace', 'bracelet', 'ring', 'support'];

/** 品级：白(普通) < 蓝(高级) < 紫(稀有) < 粉(神器) < 红(远古) < 黄(史诗)；传承（紫，套装） */
export type Rarity = 'white' | 'blue' | 'purple' | 'pink' | 'ss' | 'inherit' | 'brave';

export const RARITY_ORDER: readonly Rarity[] = ['white', 'blue', 'purple', 'inherit', 'brave', 'pink', 'ss'];

export const RARITY_LABELS: Readonly<Record<Rarity, string>> = Object.freeze({
  white: '普通',
  blue: '高级',
  purple: '稀有',
  pink: '神器',
  ss: '史诗',
  inherit: '传承',
  brave: '远古',
});

/** 品级颜色（0xRRGGBB）：白 / 蓝 / 紫(含传承) / 粉 / 红(远古) / 黄(史诗) */
export const RARITY_COLORS: Readonly<Record<Rarity, number>> = Object.freeze({
  white: 0xe2e8f0,
  blue: 0x4da3ff,
  purple: 0xb66dff,
  pink: 0xff6ec7,
  ss: 0xffd43b,
  inherit: 0xb66dff,
  brave: 0xff4d4f,
});

/** 强化 / 增幅金币费用的稀有度系数（formulas §3.4 ※：蓝 1.0 / 紫 1.5 / 粉 2.0 / SS 2.5 / 传承 2.2；白 0.8、勇者 1.5 为设计值） */
export const RARITY_COST_FACTOR: Readonly<Record<Rarity, number>> = Object.freeze({
  white: 0.8,
  blue: 1.0,
  purple: 1.5,
  inherit: 2.2,
  brave: 1.5,
  pink: 2.0,
  ss: 2.5,
});

export type RedStat = 'str' | 'int' | 'vit' | 'spr';

export const RED_STAT_LABELS: Readonly<Record<RedStat, string>> = Object.freeze({ str: '异次元力量', int: '异次元智力', vit: '异次元体力', spr: '异次元精神' });

export type SlayerWeaponType = '光剑' | '短剑' | '太刀' | '巨剑' | '钝器';
export type GunnerWeaponType = '左轮枪' | '手炮' | '自动手枪' | '步枪' | '手弩';
export type MageWeaponType = '法杖' | '魔杖' | '矛' | '棍棒' | '扫把';
export type FighterWeaponType = '手套' | '臂铠' | '爪' | '拳套' | '东方棍';
export type PriestWeaponType = '十字架' | '念珠' | '图腾' | '战斧' | '镰刀';

export type WeaponType = SlayerWeaponType | GunnerWeaponType | MageWeaponType | FighterWeaponType | PriestWeaponType;

export const WEAPON_TYPES: readonly WeaponType[] = [
  '光剑', '短剑', '太刀', '巨剑', '钝器',
  '左轮枪', '手炮', '自动手枪', '步枪', '手弩',
  '法杖', '魔杖', '矛', '棍棒', '扫把',
  '手套', '臂铠', '爪', '拳套', '东方棍',
  '十字架', '念珠', '图腾', '战斧', '镰刀',
];

/** 武器自带属性（光剑 = 光；其余无） */
export const WEAPON_ELEMENT: Readonly<Partial<Record<WeaponType, Element>>> = Object.freeze({ 光剑: 'light' });

/** 防具材质（鬼剑士通用三甲为 SlayerArmorType；布甲 / 皮甲供其他职业使用） */
export type SlayerArmorType = '轻甲' | '重甲' | '板甲';
export type ArmorType = '布甲' | '皮甲' | SlayerArmorType;

export const ARMOR_TYPES: readonly ArmorType[] = ['布甲', '皮甲', '轻甲', '重甲', '板甲'];

/** 材质的 ASCII 短名（物品 id 只用 ASCII：存档引用，永不改） */
export const ARMOR_TYPE_KEY: Readonly<Record<ArmorType, 'cloth' | 'leather' | 'light' | 'heavy' | 'plate'>> = Object.freeze({
  布甲: 'cloth',
  皮甲: 'leather',
  轻甲: 'light',
  重甲: 'heavy',
  板甲: 'plate',
});

export type ItemCategory = 'equipment' | 'material';

export type Confidence = 'high' | 'mid' | 'low' | 'tbc' | 'design';

/** 技能修改（散件气息 / 套装效果共用）。damagePct 与同一技能的其它 damagePct 乘算；其余加算 */
export interface SkillModSpec {
  /** 攻击 +%（乘算区，与同技能其它来源相乘；formulas §2.3「远古装备之间乘算」） */
  damagePct?: number;
  /** 冷却 −%（加算） */
  cooldownPct?: number;
  /** 冷却固定减少秒数（先减固定秒再乘百分比，formulas §2.3） */
  cooldownFixedSec?: number;
  /** MP −%（加算） */
  mpPct?: number;
  /** 多段 +N（绝对值） */
  hitsAdd?: number;
  /** 范围 ±%（加算） */
  rangePct?: number;
  /** 仅在持有该 buff 时生效（如「双刀下 …」= bz_xuezhi_kuangbao） */
  requiresBuff?: string;
}

/** 未实装的特殊特效（数据保留，UI 可显示文字；实现进度见 docs/api/equipment.md §8） */
export interface SpecialEffect {
  id: string;
  text: string;
}

export interface ItemDef {
  readonly bossDungeon?: string;
  /** 成长散件按等级分档出售和掉落。 */
  readonly progression?: boolean;
  readonly id: string;
  readonly name: string;
  readonly category: ItemCategory;
  /** 装备部位（材料为 undefined） */
  readonly slot: SlotFamily | undefined;
  readonly rarity: Rarity;
  /** 穿戴需求等级（材料为 0） */
  readonly level: number;
  /** 物品等级（强化 / 增幅费用用；缺省 = level） */
  readonly itemLevel?: number;
  readonly weaponType?: WeaponType;
  /** 防具材质（防具 5 件才有） */
  readonly armorType?: ArmorType;
  /** 自带属性攻击（光剑 / 史诗光属性等） */
  readonly weaponElement?: Element;
  /** 基础属性（StatLayer key） */
  readonly layer: StatLayer;
  readonly setId?: string;
  /** 本件自带的技能修改（散件气息 / 神之怒击）；key = 技能 id 或 '*'（全部技能） */
  readonly mods?: Readonly<Record<string, SkillModSpec>>;
  readonly specials?: readonly SpecialEffect[];
  /** 可堆叠材料的最大堆叠 */
  readonly maxStack?: number;
  readonly source: string;
  readonly confidence: Confidence;
  /** true = 数值为占位 / 待确认 */
  readonly stub?: boolean;
}

/** 套装效果：件数阈值 → 效果列表 */
export type SetEffect =
  | { readonly kind: 'stat'; readonly layer: StatLayer }
  | { readonly kind: 'skill'; readonly skillId: string; readonly mod: SkillModSpec }
  | { readonly kind: 'skillLevel'; readonly skillId: string; readonly add: number }
  | { readonly kind: 'special'; readonly id: string; readonly text: string };

export interface SetDef {
  readonly id: string;
  readonly name: string;
  /** 异界期数 */
  readonly tier?: 2 | 3;
  readonly character?: 'swordmaster' | 'berserker' | 'asura';
  /** 套装占用的部位（计数用：同部位只算一件） */
  readonly slots: readonly SlotFamily[];
  readonly effects: Readonly<Record<number, readonly SetEffect[]>>;
  readonly source: string;
  readonly confidence: Confidence;
  readonly stub?: boolean;
}

/** 附魔卡片（formulas §5.1 部位-可选附魔档位） */
export interface EnchantDef {
  readonly id: string;
  readonly name: string;
  readonly slots: readonly SlotFamily[];
  readonly tier: number;
  readonly layer: StatLayer;
  /** 属性攻击附魔（仅武器）：覆盖武器自带属性，无属性技能变为该属性 */
  readonly elementAttack?: Element;
  readonly source: string;
  readonly confidence: Confidence;
  readonly stub?: boolean;
}

/** 物品实例（main-design §7.2；所有养成状态都在这里，存档直接序列化） */
export interface ItemInstance {
  readonly uid: string;
  readonly itemId: string;
  /** 强化等级 0..ENHANCE_MAX（现 +25；红字装备为 0，走增幅） */
  readonly enhance: number;
  /** 每件装备独立累计，旧存档缺省为 0。 */
  readonly enhanceCharge?: number;
  /** 增幅等级 0..AMPLIFY_MAX（现 +25；仅红字装备） */
  readonly amplify: number;
  readonly redStat?: RedStat;
  /** 附魔 id（每部位最多 1 条） */
  readonly enchantId?: string;
  readonly durability: number;
  /** 可堆叠材料的数量 */
  readonly count: number;
  readonly bound: boolean;
}

/** 背包 + 仓库里的物品都是实例；角色面板 = 裸装基础层 + 装备层 */
export type Loadout = Readonly<Partial<Record<EquipSlot, ItemInstance>>>;

/**
 * 装备显示名（背包 / 对话框 / 掉落 / 飘字统一用它）：增幅或强化 > 0 时追加「 +N」，如「无影剑 +13」「千年之光 +12」。
 * 红色/金色角标 / 香槟金发光是 CSS 的事（inv-plus / inv-plus-glow），这里只给文字。
 */
export function itemDisplayName(instance: Pick<ItemInstance, 'amplify'> & Partial<Pick<ItemInstance, 'enhance'>>, def: Pick<ItemDef, 'name'>): string {
  const raw = instance.amplify > 0 ? instance.amplify : (instance.enhance ?? 0);
  const level = Math.max(0, Math.floor(raw));
  return level > 0 ? `${def.name} +${level}` : def.name;
}

/** 增幅 / 强化 ≥ 该等级的装备名加发光（inv-plus-glow）；0 = '' */
export const PLUS_GLOW_MIN_AMPLIFY = 10;

/** 装备名节点的 class：amplify 或 enhance ≥ 10 → 'inv-plus-glow'，否则 '' */
export function itemDisplayNameClass(instance: Pick<ItemInstance, 'amplify'> & Partial<Pick<ItemInstance, 'enhance'>>): string {
  const raw = instance.amplify > 0 ? instance.amplify : (instance.enhance ?? 0);
  return Math.max(0, Math.floor(raw)) >= PLUS_GLOW_MIN_AMPLIFY ? 'inv-plus-glow' : '';
}

/** 金币与材料（无色小晶块 / 炉岩碳 / 矛盾的结晶体 …，key = 材料 ItemDef id） */
export interface Wallet {
  gold: number;
  materials: Record<string, number>;
}

export type ModifierProviderFn = (skillId: string) => {
  damagePct: number;
  cooldownPct: number;
  mpPct: number;
  hitsPct: number;
  rangePct: number;
  hitstopPct: number;
};
