/**
 * 背包 / 装备栏数据（纯 TS：不碰 DOM、不 import phaser；layering.test.ts 守护）。
 *
 * 把规则层的 EquipmentBag / LoadoutResult 与数据表 src/data/equipment 整理成面板直接渲染的视图：
 * - 物品名称 / 品级 / 部位 / 数值 / 套装 / 技能修改全部来自数据表与公开 API（src/sim/equipment、SKILL_REGISTRY），
 *   这里只做「排版」：属性 key → 中文名与单位、固定显示顺序、把数字拼成一行行文字；
 * - 一期还没有存档（t14 接）：每个角色第一次打开背包时发一套演示配装（createStarterBag，物品全部来自数据表），
 *   穿脱只改内存里的 EquipmentBag；t14 落地后把背包换成 SaveData 里的那份，面板接口不变。
 */

import { NEW_CHARACTER_GOLD } from '../data/characters/creation';
import { ARMOR_TYPE_KEY } from '../sim/equipment/types';
import { STARTER_ARMOR_SLOTS } from '../data/equipment/armor';
import { BASE_PROFESSION_DEFS, isBaseProfessionId, type LegacyCharacterId, type CharacterId } from '../data/characters';
import { EQUIPMENT_REGISTRY, LOADOUT_PRESETS, MATERIAL } from '../data/equipment';
import { getSkill } from '../data/skills';
import {
  DEFAULT_BAG_CAPACITY,
  EquipmentBag,
  ENHANCEABLE_SLOTS,
  EQUIP_SLOTS,
  RARITY_LABELS,
  RED_STAT_LABELS,
  SLOT_FAMILY,
  SLOT_LABELS,
  WEAPON_ELEMENT,
  amplifyRedValue,
  getItem,
  itemDisplayName,
  itemDisplayNameClass,
  itemLayer,
  lookupEnchant,
  type Element,
  type EquipSlot,
  type ItemDef,
  type ItemInstance,
  type Rarity,
  type SkillModSpec,
  type SlotFamily,
} from '../sim/equipment';
import { STAT_KEYS, type StatLayer, type StatKey } from '../sim/stats/types';
import { keyLabel, type Keybinds } from '../sim/keybinds';
import { DEFAULT_KEYMAP } from '../sim/input';

// ---------------------------------------------------------------------------
// 属性文字
// ---------------------------------------------------------------------------

/** 属性 key 的中文名（UI 排版用；数值本身全部来自 StatLayer） */
export const STAT_LABELS: Readonly<Partial<Record<StatKey, string>>> = Object.freeze({
  str: '力量',
  int: '智力',
  vit: '体力',
  spr: '精神',
  hp: 'HP',
  mp: 'MP',
  weaponPhys: '武器物攻',
  enchantPhys: '附魔物攻',
  otherPhys: '其它物攻',
  masteryPct: '武器精通',
  weaponMag: '武器魔攻',
  enchantMag: '附魔魔攻',
  otherMag: '其它魔攻',
  masteryMagPct: '魔法精通',
  independent: '独立攻击力',
  ignoreAtk: '无视防御攻击力',
  pcrit: '物理暴击',
  mcrit: '魔法暴击',
  fireStrong: '火属性强化',
  iceStrong: '冰属性强化',
  lightStrong: '光属性强化',
  darkStrong: '暗属性强化',
  fireResist: '火属性抗性',
  iceResist: '冰属性抗性',
  lightResist: '光属性抗性',
  darkResist: '暗属性抗性',
  pdef: '物理防御',
  mdef: '魔法防御',
  aspd: '攻击速度',
  cast: '施放速度',
  mspd: '移动速度',
  hit: '命中',
  evade: '回避',
  damagePct: '伤害增加',
  additionalPct: '附加伤害',
  antiMagic: '抗魔值',
});

/** 单位是百分点的 key（StatLayer 里 30 = 30%） */
const PERCENT_KEYS: ReadonlySet<StatKey> = new Set<StatKey>([
  'masteryPct',
  'masteryMagPct',
  'pcrit',
  'mcrit',
  'aspd',
  'cast',
  'mspd',
  'hit',
  'evade',
  'damagePct',
  'additionalPct',
]);

export const ELEMENT_LABELS: Readonly<Record<Element, string>> = Object.freeze({ fire: '火', ice: '冰', light: '光', dark: '暗' });

/** 一层属性 → 一行行「名称 +N」/「名称 +N%」（按 STAT_KEYS 顺序，只列非 0 项） */
export function describeLayer(layer: StatLayer): string[] {
  const lines: string[] = [];
  for (const key of STAT_KEYS) {
    const value = layer[key];
    if (!value) continue;
    const label = STAT_LABELS[key] ?? key;
    const unit = PERCENT_KEYS.has(key) ? '%' : '';
    lines.push(`${label} ${value > 0 ? '+' : ''}${formatNumber(value)}${unit}`);
  }
  return lines;
}

/** 千分位（面板文字用；规则层数值不动） */
export function formatNumber(value: number): string {
  return Math.round(value).toLocaleString('zh-CN');
}

// ---------------------------------------------------------------------------
// 物品视图
// ---------------------------------------------------------------------------

export interface ItemView {
  uid: string;
  itemId: string;
  name: string;
  category: 'equipment' | 'material';
  rarity: Rarity;
  rarityLabel: string;
  /** 模板部位（材料为 undefined） */
  slot?: SlotFamily;
  slotLabel: string;
  level: number;
  /** 强化等级（0 = 不显示） */
  enhance: number;
  /** 增幅等级（0 = 不显示） */
  amplify: number;
  redStatLabel?: string;
  /** 增幅红字当前数值（红字装备且增幅 > 0 才有；Tooltip 红字行「异次元力量 +N（增幅 +N）」用） */
  redValue?: number;
  /** 装备名 class：amplify ≥ 10 → 'inv-plus-glow'（香槟金发光），否则 '' */
  nameClass: string;
  enchantName?: string;
  /** 武器类型 / 属性攻击 */
  weaponType?: string;
  elementLabel?: string;
  /** 属性文字（装备 = 基础 + 强化 + 增幅 + 附魔；材料为空） */
  lines: string[];
  setId?: string;
  setName?: string;
  /** 未实装特效的说明文字（数据表 specials） */
  specials: string[];
  /** 技能修改（散件气息） */
  mods: string[];
  count: number;
  bound: boolean;
  /** 数值为占位 / 待确认 */
  stub: boolean;
  source: string;
}

/** 技能修改 → 文字（damagePct 乘算、其余加算；只写数值，解释留给设计文档） */
export function describeSkillMod(mod: SkillModSpec): string[] {
  const out: string[] = [];
  if (mod.damagePct) out.push(`伤害 ${mod.damagePct > 0 ? '+' : ''}${mod.damagePct}%`);
  if (mod.cooldownPct) out.push(`冷却 ${mod.cooldownPct}%`);
  if (mod.cooldownFixedSec) out.push(`冷却 -${mod.cooldownFixedSec}s`);
  if (mod.mpPct) out.push(`MP ${mod.mpPct}%`);
  if (mod.hitsAdd) out.push(`多段 +${mod.hitsAdd}`);
  if (mod.rangePct) out.push(`范围 +${mod.rangePct}%`);
  return out;
}

export function skillNameOf(skillId: string): string {
  return skillId === '*' ? '全部技能' : (getSkill(skillId)?.name ?? skillId);
}

export function itemViewOf(instance: ItemInstance): ItemView {
  const def: ItemDef = getItem(EQUIPMENT_REGISTRY, instance.itemId);
  if (def.category === 'material') {
    return {
      uid: instance.uid,
      itemId: def.id,
      name: itemDisplayName(instance, def),
      nameClass: '',
      category: 'material',
      rarity: def.rarity,
      rarityLabel: RARITY_LABELS[def.rarity],
      slotLabel: '材料',
      level: 0,
      enhance: 0,
      amplify: 0,
      lines: [],
      specials: [],
      mods: [],
      count: instance.count,
      bound: instance.bound,
      stub: !!def.stub,
      source: def.source,
    };
  }
  const enchant = lookupEnchant(EQUIPMENT_REGISTRY, instance.enchantId);
  const element: Element | undefined = enchant?.elementAttack ?? def.weaponElement ?? (def.weaponType ? WEAPON_ELEMENT[def.weaponType] : undefined);
  const mods: string[] = [];
  for (const [skillId, mod] of Object.entries(def.mods ?? {})) {
    const parts = describeSkillMod(mod);
    if (parts.length) mods.push(`${skillNameOf(skillId)}：${parts.join(' / ')}`);
  }
  return {
    uid: instance.uid,
    itemId: def.id,
    name: itemDisplayName(instance, def),
    nameClass: itemDisplayNameClass(instance),
    category: 'equipment',
    rarity: def.rarity,
    rarityLabel: RARITY_LABELS[def.rarity],
    slot: def.slot,
    slotLabel: def.slot ? SLOT_LABELS[def.slot] : '',
    level: def.level,
    enhance: instance.enhance,
    amplify: instance.amplify,
    redStatLabel: instance.redStat ? RED_STAT_LABELS[instance.redStat] : undefined,
    redValue: instance.redStat && instance.amplify > 0 ? amplifyRedValue(instance.amplify, def.rarity) : undefined,
    enchantName: enchant?.name,
    weaponType: def.weaponType,
    elementLabel: element ? `${ELEMENT_LABELS[element]}属性攻击` : undefined,
    lines: describeLayer(itemLayer(instance, def, EQUIPMENT_REGISTRY)),
    setId: def.setId,
    setName: def.setId ? EQUIPMENT_REGISTRY.sets.get(def.setId)?.name : undefined,
    specials: (def.specials ?? []).map((effect) => effect.text),
    mods,
    count: instance.count,
    bound: instance.bound,
    stub: !!def.stub,
    source: def.source,
  };
}

// ---------------------------------------------------------------------------
// 背包视图
// ---------------------------------------------------------------------------

export interface EquipSlotView {
  slot: EquipSlot;
  label: string;
  /** 凯丽可强化（武器 + 防具 5 件）；首饰 / 辅助 / 魔法石只能增幅 */
  enhanceable: boolean;
  item: ItemView | null;
}

export interface SetView {
  id: string;
  name: string;
  count: number;
  /** 已激活的件数阈值（升序） */
  active: number[];
  /** 下一个未激活的阈值（null = 全部激活） */
  next: number | null;
}

export interface MaterialView {
  id: string;
  name: string;
  count: number;
  rarity: Rarity;
}

export interface InventoryView {
  gold: number;
  /** 背包容量 */
  capacity: { used: number; max: number };
  equipment: EquipSlotView[];
  bag: ItemView[];
  materials: MaterialView[];
  /** 当前穿戴汇总（装备层 StatLayer） */
  totals: string[];
  /** 武器属性（光剑 / 属性附魔） */
  weaponElement?: string;
  sets: SetView[];
  /** 套装技能效果 / 散件气息 / 未实装特效的文字 */
  effects: string[];
}

export function buildInventoryView(bag: EquipmentBag): InventoryView {
  const result = bag.loadoutResult();
  const equipment: EquipSlotView[] = EQUIP_SLOTS.map((slot) => {
    const family = SLOT_FAMILY[slot];
    const instance = bag.loadout[slot];
    return { slot, label: slotLabelOf(slot), enhanceable: ENHANCEABLE_SLOTS.includes(family), item: instance ? itemViewOf(instance) : null };
  });
  const bagItems = bag.list();
  const equipmentItems = bagItems.filter((item) => getItem(EQUIPMENT_REGISTRY, item.itemId).category === 'equipment').map(itemViewOf);
  const materials: MaterialView[] = [];
  for (const [id, count] of Object.entries(bag.wallet.materials)) {
    const def = EQUIPMENT_REGISTRY.items.get(id);
    const card = EQUIPMENT_REGISTRY.enchants.get(id);
    if (card && count > 0) materials.push({ id, name: card.name + '卡片', count, rarity: 'purple' });
    else if (def && count > 0) materials.push({ id, name: def.name, count, rarity: def.rarity });
  }
  for (const item of bagItems) {
    if (getItem(EQUIPMENT_REGISTRY, item.itemId).category !== 'material') continue;
    const view = itemViewOf(item);
    const existing = materials.find((entry) => entry.id === view.itemId);
    if (existing) existing.count += view.count;
    else materials.push({ id: view.itemId, name: view.name, count: view.count, rarity: view.rarity });
  }

  const sets: SetView[] = [];
  const equippedDefs = result.items.map((entry) => entry.def);
  const seenSets = new Set<string>();
  for (const def of equippedDefs) {
    if (!def.setId || seenSets.has(def.setId)) continue;
    seenSets.add(def.setId);
    const setDef = EQUIPMENT_REGISTRY.sets.get(def.setId);
    if (!setDef) continue;
    const count = result.setCounts[setDef.id] ?? 0;
    const thresholds = Object.keys(setDef.effects)
      .map(Number)
      .sort((a, b) => a - b);
    const active = thresholds.filter((threshold) => count >= threshold);
    const next = thresholds.find((threshold) => count < threshold) ?? null;
    sets.push({ id: setDef.id, name: setDef.name, count, active, next });
  }

  const effects: string[] = [];
  for (const set of sets) {
    for (const threshold of set.active) {
      const setDef = EQUIPMENT_REGISTRY.sets.get(set.id);
      for (const effect of setDef?.effects[threshold] ?? []) {
        if (effect.kind === 'stat') effects.push(`${set.name}（${threshold} 件）：${describeLayer(effect.layer).join('、')}`);
        else if (effect.kind === 'skill') effects.push(`${set.name}（${threshold} 件）：${skillNameOf(effect.skillId)} ${describeSkillMod(effect.mod).join(' / ')}`);
        else if (effect.kind === 'skillLevel') effects.push(`${set.name}（${threshold} 件）：${skillNameOf(effect.skillId)} Lv +${effect.add}`);
        else effects.push(`${set.name}（${threshold} 件）：${effect.text}`);
      }
    }
  }
  for (const contribution of result.contributions) {
    const parts = describeSkillMod(contribution.mod);
    if (parts.length) effects.push(`${contribution.source} → ${skillNameOf(contribution.skillId)}：${parts.join(' / ')}`);
  }
  for (const special of result.specials) effects.push(special.effect.text);

  return {
    gold: bag.wallet.gold,
    capacity: { used: bagItems.length, max: DEFAULT_BAG_CAPACITY },
    equipment,
    bag: equipmentItems,
    materials,
    totals: describeLayer(result.layer),
    weaponElement: result.weaponElement ? `${ELEMENT_LABELS[result.weaponElement]}属性攻击` : undefined,
    sets,
    effects,
  };
}

function slotLabelOf(slot: EquipSlot): string {
  const family = SLOT_FAMILY[slot];
  const base = SLOT_LABELS[family];
  return slot === 'bracelet1' ? `${base} 1` : slot === 'bracelet2' ? `${base} 2` : slot === 'ring1' ? `${base} 1` : slot === 'ring2' ? `${base} 2` : base;
}

/** 演示配装（※ 一期无存档时的初始背包；t14 接存档后由 SaveData 提供，此函数只给新角色默认值） */
export const STARTER_GOLD = 1_000_000;
export const STARTER_LOADOUT_PRESET = 'blue60' as const;
export const STARTER_BAG_ITEMS: readonly string[] = ['wp_tulu', 'ss_qiannian', 'inh_mojie_light_top', 'set_sm_genzhiyuan_top', 'acc_blue60_ring', 'stone_purple65'];
export const STARTER_MATERIALS: Readonly<Record<string, number>> = Object.freeze({ [MATERIAL.luyan]: 120, [MATERIAL.maodun]: 10, [MATERIAL.wuse]: 300 });

export function createStarterBag(characterId: CharacterId, saveId: string = characterId, gold = NEW_CHARACTER_GOLD): EquipmentBag {
  if (isBaseProfessionId(characterId)) {
    const bag = EquipmentBag.create(EQUIPMENT_REGISTRY, { characterLevel: 1 }, { gold, uidPrefix: `starter_${saveId}` });
    const armor = ARMOR_TYPE_KEY[BASE_PROFESSION_DEFS[characterId].armorType];
    bag.equipFromBag(bag.add(`wp_starter_${characterId}`).uid, 'weapon');
    for (const slot of STARTER_ARMOR_SLOTS) bag.equipFromBag(bag.add(`ar_starter_${armor}_${slot}`).uid, slot);
    bag.add('hp_potion', { count: 5 });
    bag.add('mp_potion', { count: 5 });
    return bag;
  }
  const bag = EquipmentBag.create(EQUIPMENT_REGISTRY, { characterLevel: 70 }, { gold: STARTER_GOLD, materials: { ...STARTER_MATERIALS }, uidPrefix: `bag_${characterId}` });
  for (const [slot, instance] of Object.entries(LOADOUT_PRESETS[STARTER_LOADOUT_PRESET])) {
    bag.state.items.push(instance);
    bag.equipFromBag(instance.uid, slot as EquipSlot);
  }
  for (const itemId of STARTER_BAG_ITEMS) bag.add(itemId);
  return bag;
}

/** +12 全身史诗毕业背包（用于个人信息 + 物品栏 / 强化界面默认配装） */
export const EPIC12_GOLD = 50_000_000;
export const EPIC12_MATERIALS: Readonly<Record<string, number>> = Object.freeze({
  [MATERIAL.luyan]: 500,
  [MATERIAL.wuse]: 1000,
  [MATERIAL.maodun]: 30,
  [MATERIAL.enhanceGuard]: 5,
});

const EPIC12_WEAPON_BY_CLASS: Readonly<Record<LegacyCharacterId, { itemId: string; enchantId: string }>> = Object.freeze({
  swordmaster: { itemId: 'ss_qiannian', enchantId: 'ench_weapon_light' },
  berserker: { itemId: 'ss_duanhun', enchantId: 'ench_weapon_str_30' },
  asura: { itemId: 'ss_wuying', enchantId: 'ench_weapon_light' },
  'soul-bender': { itemId: 'wp_guiming', enchantId: 'ench_top_int_38' },
  ghostblade: { itemId: 'wp_mingying', enchantId: 'ench_weapon_str_30' },
  launcher: { itemId: 'wp_zhurong', enchantId: 'ench_weapon_str_30' },
  elementalist: { itemId: 'wp_xingchen', enchantId: 'ench_top_int_38' },
});

const EPIC12_ARMOR_SLOTS: readonly { slot: EquipSlot; itemId: string; enchantId?: string }[] = [
  { slot: 'shoulder', itemId: 'ss_dawn_shoulder', enchantId: 'ench_shoulder_pcrit_5' },
  { slot: 'top', itemId: 'ss_dawn_top', enchantId: 'ench_top_str_38' },
  { slot: 'bottom', itemId: 'ss_dawn_bottom', enchantId: 'ench_top_int_38' },
  { slot: 'belt', itemId: 'ss_dawn_belt', enchantId: 'ench_belt_pcrit_5' },
  { slot: 'shoes', itemId: 'ss_dawn_shoes', enchantId: 'ench_shoes_pcrit_5' },
];

const EPIC12_EXTRA_SLOTS: readonly { slot: EquipSlot; itemId: string; enhance: number; enchantId?: string }[] = [
  { slot: 'necklace', itemId: 'ss_star_necklace', enhance: 12, enchantId: 'ench_acc_light_12' },
  { slot: 'bracelet1', itemId: 'ss_star_bracelet', enhance: 12, enchantId: 'ench_acc_light_12' },
  { slot: 'ring1', itemId: 'ss_star_ring', enhance: 12, enchantId: 'ench_acc_light_12' },
  { slot: 'support', itemId: 'ss_dawn_support', enhance: 12, enchantId: 'ench_support_ind_60' },
  { slot: 'stone', itemId: 'ss_dawn_stone', enhance: 12 },
  { slot: 'title', itemId: 'ss_dawn_title', enhance: 0 },
];

export const EPIC12_BAG_EXTRAS: readonly { itemId: string; enhance?: number; redStat?: ItemInstance['redStat']; amplify?: number }[] = [
  { itemId: 'ss_yueguang', enhance: 11 },
  { itemId: 'wp_hanguang', enhance: 10 },
  { itemId: 'wp_tulu', enhance: 12 },
  { itemId: 'wp_kelaier', redStat: 'str', amplify: 10 },
  { itemId: 'inh_mojie_light_top', enhance: 7 },
  { itemId: 'ar_purple60_light_top', enhance: 0 },
  { itemId: 'ar_blue60_heavy_top', enhance: 0 },
  { itemId: 'set_sm_genzhiyuan_necklace', enhance: 0 },
  { itemId: 'acc_blue60_ring', enhance: 0 },
  { itemId: 'stone_purple65', enhance: 0 },
];

export function createEpic12Bag(characterId: CharacterId, saveId = characterId as string, gold?: number): EquipmentBag {
  if (isBaseProfessionId(characterId)) return createStarterBag(characterId, saveId, gold ?? NEW_CHARACTER_GOLD);
  const bag = EquipmentBag.create(EQUIPMENT_REGISTRY, { characterLevel: 70 }, {
    gold: gold ?? EPIC12_GOLD,
    materials: { ...EPIC12_MATERIALS },
    uidPrefix: `ep12_${saveId}`,
  });
  const wp = EPIC12_WEAPON_BY_CLASS[characterId] ?? EPIC12_WEAPON_BY_CLASS.swordmaster;
  const weaponInst = bag.add(wp.itemId, { enhance: 12, enchantId: wp.enchantId, bound: true });
  bag.equipFromBag(weaponInst.uid, 'weapon');

  for (const entry of EPIC12_ARMOR_SLOTS) {
    const isIntClass = characterId === 'asura' || characterId === 'soul-bender' || characterId === 'elementalist';
    const enchantId = isIntClass && entry.slot === 'top' ? 'ench_top_int_38' : entry.enchantId;
    const inst = bag.add(entry.itemId, { enhance: 12, enchantId, bound: true });
    bag.equipFromBag(inst.uid, entry.slot);
  }
  for (const entry of EPIC12_EXTRA_SLOTS) {
    const inst = bag.add(entry.itemId, { enhance: entry.enhance, enchantId: entry.enchantId, bound: true });
    bag.equipFromBag(inst.uid, entry.slot);
  }
  for (const extra of EPIC12_BAG_EXTRAS) {
    bag.add(extra.itemId, extra);
  }
  return bag;
}

export interface ItemComparison {
  readonly score: number;
  readonly verdict: 'better' | 'worse' | 'equal' | 'none';
  readonly equippedName?: string;
  readonly scoreDelta: number;
  readonly diffs: readonly { label: string; delta: number; unit: string }[];
}

const COMPARE_KEYS: readonly StatKey[] = [
  'weaponPhys',
  'weaponMag',
  'independent',
  'ignoreAtk',
  'str',
  'int',
  'pcrit',
  'mcrit',
  'aspd',
  'cast',
  'mspd',
  'damagePct',
  'additionalPct',
  'lightStrong',
  'fireStrong',
  'iceStrong',
  'darkStrong',
  'pdef',
  'hp',
];

function quickItemScore(layer: StatLayer): number {
  return (
    (layer.weaponPhys ?? 0) * 2.4 +
    (layer.weaponMag ?? 0) * 2.4 +
    (layer.independent ?? 0) * 2.0 +
    (layer.ignoreAtk ?? 0) * 2.6 +
    (layer.str ?? 0) * 3.0 +
    (layer.int ?? 0) * 3.0 +
    (layer.damagePct ?? 0) * 35 +
    (layer.additionalPct ?? 0) * 35 +
    ((layer.pcrit ?? 0) + (layer.mcrit ?? 0)) * 24 +
    ((layer.lightStrong ?? 0) + (layer.fireStrong ?? 0) + (layer.iceStrong ?? 0) + (layer.darkStrong ?? 0)) * 12 +
    (layer.pdef ?? 0) * 0.12 +
    (layer.hp ?? 0) * 0.1
  );
}

/** 将背包里的某件装备与当前同部位已穿戴装备进行对比（返回升降标识与关键属性差值） */
export function compareItemWithEquipped(instance: ItemInstance, bag: EquipmentBag): ItemComparison {
  if (bag.whereIs(instance.uid) !== 'bag') return { verdict: 'none', score: 0, scoreDelta: 0, diffs: [] };
  return compareCandidateWithEquipped(instance, bag);
}

/** 只读对比，允许尚未购买的商店预览实例。 */
export function compareCandidateWithEquipped(instance: ItemInstance, bag: EquipmentBag): ItemComparison {
  const def = EQUIPMENT_REGISTRY.items.get(instance.itemId);
  if (!def || def.category !== 'equipment' || !def.slot) return { verdict: 'none', score: 0, scoreDelta: 0, diffs: [] };

  const targetSlot = EQUIP_SLOTS.find((slot) => SLOT_FAMILY[slot] === def.slot);
  const equipped = targetSlot ? bag.loadout[targetSlot] : undefined;
  const candLayer = itemLayer(instance, def, EQUIPMENT_REGISTRY);
  const candidateScore = quickItemScore(candLayer);
  if (!equipped) {
    const scoreDelta = Math.round(candidateScore);
    return {
      score: scoreDelta,
      verdict: scoreDelta > 0 ? 'better' : 'none',
      scoreDelta,
      diffs: COMPARE_KEYS.filter((k) => (candLayer[k] ?? 0) !== 0).slice(0, 6).map((k) => ({
        label: STAT_LABELS[k] ?? k,
        delta: candLayer[k] ?? 0,
        unit: PERCENT_KEYS.has(k) ? '%' : '',
      })),
    };
  }
  const eqDef = getItem(EQUIPMENT_REGISTRY, equipped.itemId);
  const eqLayer = itemLayer(equipped, eqDef, EQUIPMENT_REGISTRY);
  const diffs: { label: string; delta: number; unit: string }[] = [];
  for (const k of COMPARE_KEYS) {
    const delta = (candLayer[k] ?? 0) - (eqLayer[k] ?? 0);
    if (Math.abs(delta) >= 0.01) {
      diffs.push({ label: STAT_LABELS[k] ?? k, delta: Number.isInteger(delta) ? delta : Number(delta.toFixed(1)), unit: PERCENT_KEYS.has(k) ? '%' : '' });
    }
  }
  const scoreDelta = Math.round(candidateScore - quickItemScore(eqLayer));
  const verdict = scoreDelta > 15 ? 'better' : scoreDelta < -15 ? 'worse' : 'equal';
  return {
    verdict,
    score: Math.round(candidateScore),
    equippedName: itemDisplayName(equipped, eqDef),
    scoreDelta,
    diffs: diffs.slice(0, 6),
  };
}

/** 背包键帽（提示用；默认 I） */
export function inventoryKeyLabel(keybinds: Keybinds = DEFAULT_KEYMAP): string {
  const code = keybinds.inventory[0];
  return code ? keyLabel(code) : '';
}

export interface BagActionResult {
  ok: boolean;
  slot?: EquipSlot;
  /** 给玩家看的一句话（成功 = 穿上了什么 / 谁换回了背包；失败 = 规则层给的原因，如「需要等级 60」） */
  message: string;
}

/**
 * 穿上背包里的装备（面板用）：缺省部位 = 模板部位的第一个槽位（手镯 / 戒指优先空槽），
 * 该槽已有装备则互换回背包（规则层 equipFromBag 的行为）；失败不抛，把原因交给面板显示。
 */
export function equipFromBagSafely(bag: EquipmentBag, uid: string): BagActionResult {
  try {
    const instance = bag.find(uid);
    if (!instance) return { ok: false, message: '背包里没有这件物品' };
    const def = getItem(EQUIPMENT_REGISTRY, instance.itemId);
    const family = def.slot ?? 'title';
    const slot = bag.freeSlotFor(family) ?? EQUIP_SLOTS.find((entry) => SLOT_FAMILY[entry] === family);
    const result = bag.equipFromBag(uid, slot);
    const replacedInstance = result.replaced;
    const replaced = replacedInstance ? itemDisplayName(replacedInstance, getItem(EQUIPMENT_REGISTRY, replacedInstance.itemId)) : '';
    const name = itemDisplayName(instance, def);
    return { ok: true, slot: result.slot, message: replaced ? `已穿戴「${name}」，「${replaced}」换回背包` : `已穿戴「${name}」` };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
}

/** 脱下某部位的装备回背包（面板用）；失败不抛 */
export function unequipSafely(bag: EquipmentBag, slot: EquipSlot): BagActionResult {
  try {
    const removed = bag.unequipToBag(slot);
    if (!removed) return { ok: false, message: '该部位没有装备' };
    return { ok: true, slot, message: `已脱下「${itemDisplayName(removed, getItem(EQUIPMENT_REGISTRY, removed.itemId))}」` };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
}

/** 以未附加强化后缀的名称分组，组内按强化或增幅从高到低。 */
export function sortBagEquipment(items: ItemInstance[]): void {
  const rank: Record<Rarity, number> = { ss: 0, pink: 1, brave: 2, inherit: 3, purple: 4, blue: 5, white: 6 };
  const groups = new Map<string, { rank: number; items: ItemInstance[] }>();
  for (const item of items) {
    const def = EQUIPMENT_REGISTRY.items.get(item.itemId);
    const name = def?.name ?? item.itemId;
    const rarity = rank[def?.rarity ?? 'white'];
    const group = groups.get(name) ?? { rank: rarity, items: [] };
    group.rank = Math.min(group.rank, rarity);
    group.items.push(item);
    groups.set(name, group);
  }
  const level = (item: ItemInstance) => Math.max(item.enhance, item.amplify);
  const ordered = [...groups.values()];
  for (const group of ordered) group.items.sort((a, b) => level(b) - level(a));
  ordered.sort((a, b) => a.rank - b.rank || level(b.items[0]!) - level(a.items[0]!));
  items.splice(0, items.length, ...ordered.flatMap(group => group.items));
}
