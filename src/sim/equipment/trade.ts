/**
 * 交易：出售 / 购买 / 分解 / 修理 · 纯规则层（docs/design/npc-dialogue-spec.md §2.1–§2.2）。
 *
 * - 售价 sellPrice = 品级基础价 × max(1, level / 60)，四舍五入到 10 的倍数（※ 设计值：
 *   白 100 / 蓝 300 / 紫 900 / 粉 3000 / SS 10000 / 传承 1500 / 勇者 1200）；
 * - 买价 buyPrice = 售价 × 4（※）：所有 NPC 通用的「购买装备」蓝白装备商店，清单是数据表 src/data/equipment/shop-low.ts；
 * - 分解（林纳斯）disassembleYield → 无色小晶块：白 10 / 蓝 30 / 紫 80 / 粉 200 / SS 500 / 传承 120 / 勇者 60（※）；
 * - 修理repairCost = ceil(缺失耐久) × 10（※）；林纳斯免收武器修理费。
 *
 * 四个操作都是不可变风格：输入只读的背包切片 TradeBag（items + loadout）与 Wallet，返回新的 bag / wallet，输入对象不被修改；
 * 被拒绝时 ok=false、reason 给中文提示、bag / wallet 原样返回（与 enhance / amplify 的 preview + rejected 风格一致）。
 * 模板从 EquipmentRegistry 查；新实例的 uid 由调用方给（与 registry.ts 的 UidGenerator 约定一致，不依赖随机 / 时间）。
 * 身上穿着的装备不能出售 / 分解（先脱下）；材料不走装备交易（格兰蒂斯的材料商店另行接入）。
 * sim 层不反向依赖 data：商店清单的筛选 / 排序规则在这里（isShopLowEquipment / sortShopEquipment），数据表只调用它们。
 */

import { createInstance, getItem, withInstance, type EquipmentRegistry } from './registry';
import { EQUIP_SLOTS, SLOT_FAMILY } from './types';
import type { EquipSlot, ItemDef, ItemInstance, Loadout, Rarity, SlotFamily, Wallet } from './types';

// ———————————————————————— 价格表（※ 设计值） ————————————————————————

/** 品级基础售价（npc-dialogue-spec §2.1：白 100 / 蓝 300 / 紫 900 / 粉 3000 / SS 10000；传承 / 勇者为一期补的 ※） */
export const SELL_BASE_PRICE: Readonly<Record<Rarity, number>> = Object.freeze({
  white: 100,
  blue: 300,
  purple: 900,
  pink: 3000,
  ss: 10000,
  inherit: 1500,
  brave: 1200,
});

/** 买价 = 售价 × 4（※） */
export const BUY_PRICE_MULTIPLIER = 4;

/** 暂按紫色商品统一定价，独立卡价表待定。 */
export const ENCHANT_CARD_PRICE = SELL_BASE_PRICE.purple * BUY_PRICE_MULTIPLIER;

/** 分解 → 无色小晶块数量（※，林纳斯） */
export const DISASSEMBLE_YIELD: Readonly<Record<Rarity, number>> = Object.freeze({
  white: 10,
  blue: 30,
  purple: 80,
  pink: 200,
  ss: 500,
  inherit: 120,
  brave: 60,
});

/** 无色小晶块材料 id（数据表 src/data/equipment/materials.ts） */
export const MATERIAL_WUSE = 'mat_wuse';

/** 装备耐久上限：ItemInstance 没有 max 字段，createInstance 缺省 100（registry.ts），修理按它回满 */
export const MAX_DURABILITY = 100;

/** 每点缺失耐久的修理金币（※：缺失耐久 × 10） */
export const REPAIR_PRICE_PER_DURABILITY = 10;

/** 等级系数 = level / 60（60 级为 1；低于 60 级按 1 计，材料 level 0 也按 1） */
const LEVEL_SCALE_BASE = 60;

/** 四舍五入到 10 的倍数 */
function roundTo10(value: number): number {
  return Math.round(value / 10) * 10;
}

/** 售价 = 基础价 × max(1, level / 60)，取整到 10 */
export function sellPrice(def: ItemDef): number {
  const level = def.category === 'equipment' ? Math.max(0, def.level) : 0;
  const factor = def.progression ? level / LEVEL_SCALE_BASE : Math.max(1, level / LEVEL_SCALE_BASE);
  return roundTo10((SELL_BASE_PRICE[def.rarity] ?? 0) * factor);
}

/** 买价 = 售价 × 4 */
export function buyPrice(def: ItemDef): number {
  return sellPrice(def) * BUY_PRICE_MULTIPLIER;
}

/** 分解产出（无色小晶块个数） */
export function disassembleYield(def: ItemDef): number {
  const base = DISASSEMBLE_YIELD[def.rarity] ?? 0;
  return def.progression ? Math.round(base * Math.min(1, def.level / LEVEL_SCALE_BASE)) : base;
}

/** 修理费 = ceil(缺失耐久) × 10；满耐久 / 材料 = 0（传 def 时材料直接按 0，避免把 durability=0 的堆叠当成破损装备） */
export function repairCost(instance: ItemInstance, def?: ItemDef, options: RepairOptions = {}): number {
  if (options.free || (options.freeWeapons && def?.slot === 'weapon')) return 0;
  if (def?.category === 'material') return 0;
  const missing = MAX_DURABILITY - instance.durability;
  if (missing <= 0) return 0;
  return Math.ceil(missing) * REPAIR_PRICE_PER_DURABILITY;
}

// ———————————————————————— 背包切片与结果 ————————————————————————

/** 交易操作读取的背包切片（只读）：背包物品 + 身上装备。EquipmentBag.state / toJSON() 可直接传入 */
export interface TradeBag {
  readonly items: readonly ItemInstance[];
  readonly loadout: Loadout;
}

export interface SellResult {
  readonly ok: boolean;
  readonly reason?: string;
  readonly bag: TradeBag;
  readonly wallet: Wallet;
  /** 成交金币（= 售价；被拒绝时 0） */
  readonly gold: number;
}

export interface BuyResult {
  readonly ok: boolean;
  readonly reason?: string;
  readonly bag: TradeBag;
  readonly wallet: Wallet;
  /** 报价（= 买价；成功时已从 wallet 扣除） */
  readonly price: number;
  /** 新建的实例（成功时已在 bag.items 里；uid = 调用方给的 uid） */
  readonly instance: ItemInstance | undefined;
}

export interface DisassembleResult {
  readonly ok: boolean;
  readonly reason?: string;
  readonly bag: TradeBag;
  readonly wallet: Wallet;
  /** 本次获得的材料增量（key = 材料 id；wallet.materials 已合入） */
  readonly materials: Readonly<Record<string, number>>;
  /** 无色小晶块个数（= disassembleYield） */
  readonly amount: number;
}

export interface RepairOptions {
  /** 仅结算勾选的装备实例，省略时检查全部。 */
  readonly uids?: ReadonlySet<string>;
  /** 全部免费 */
  readonly free?: boolean;
  readonly freeWeapons?: boolean;
  /** 只修理这些部位族（缺省 = 全部装备） */
  readonly slots?: readonly SlotFamily[];
}

export interface RepairResult {
  readonly ok: boolean;
  readonly reason?: string;
  /** 修理费（成功时已从 wallet 扣除；free 时 0） */
  readonly cost: number;
  readonly bag: TradeBag;
  readonly wallet: Wallet;
  /** 修好的实例（耐久回满的新对象；bag / loadout 里已按 uid 替换） */
  readonly items: readonly ItemInstance[];
}

const NO_MATERIALS: Readonly<Record<string, number>> = Object.freeze({});
const NO_ITEMS: readonly ItemInstance[] = Object.freeze([]);

const isEquipment = (def: ItemDef): boolean => def.category === 'equipment';

const copyWallet = (gold: number, materials: Record<string, number>): Wallet => ({ gold, materials: { ...materials } });

function inBag(bag: TradeBag, uid: string): ItemInstance | undefined {
  return bag.items.find((item) => item.uid === uid);
}

function equippedSlot(bag: TradeBag, uid: string): EquipSlot | undefined {
  return EQUIP_SLOTS.find((slot) => bag.loadout[slot]?.uid === uid);
}

/** 背包里按 uid 移除一件（只动背包；身上穿的不在这里） */
function withoutItem(bag: TradeBag, uid: string): TradeBag {
  return { items: bag.items.filter((item) => item.uid !== uid), loadout: bag.loadout };
}

// ———————————————————————— 出售 ————————————————————————

/** 出售背包里的一件装备：移除物品、金币 += 售价。身上穿着 / 材料 / 不存在 → 拒绝 */
export function sellItem(bag: TradeBag, wallet: Wallet, uid: string, registry: EquipmentRegistry): SellResult {
  const fail = (reason: string): SellResult => ({ ok: false, reason, bag, wallet, gold: 0 });
  const instance = inBag(bag, uid);
  if (!instance) return fail(equippedSlot(bag, uid) ? '身上穿着的装备不能出售，请先脱下' : `背包里没有这件物品（${uid}）`);
  const def = getItem(registry, instance.itemId);
  if (!isEquipment(def)) return fail('材料请找格兰蒂斯出售');
  const gold = sellPrice(def);
  return { ok: true, bag: withoutItem(bag, uid), wallet: copyWallet(wallet.gold + gold, wallet.materials), gold };
}

/** 批量出售按实例结算。任一件失效时保留原背包和钱包。 */
export function sellItems(bag: TradeBag, wallet: Wallet, uids: readonly string[], registry: EquipmentRegistry): SellResult {
  const fail = (reason: string): SellResult => ({ ok: false, reason, bag, wallet, gold: 0 });
  const selected = new Set(uids);
  if (!selected.size) return fail('请选择要出售的装备');
  if (selected.size !== uids.length) return fail('装备重复，请重新选择');
  let gold = 0;
  const items = bag.items.filter(instance => {
    if (!selected.has(instance.uid)) return true;
    const def = registry.items.get(instance.itemId);
    if (!def || !isEquipment(def) || equippedSlot(bag, instance.uid)) return true;
    selected.delete(instance.uid);
    gold += sellPrice(def);
    return false;
  });
  if (selected.size) return fail('部分装备已不可出售，请重新选择');
  return { ok: true, bag: { ...bag, items }, wallet: copyWallet(wallet.gold + gold, wallet.materials), gold };
}

// ———————————————————————— 购买 ————————————————————————

/** 以买价（售价 × 4）买一件装备进背包；uid 由调用方给。金币不足 / 非装备 → 拒绝 */
export function buyItem(bag: TradeBag, wallet: Wallet, def: ItemDef, uid: string): BuyResult {
  const price = buyPrice(def);
  const fail = (reason: string): BuyResult => ({ ok: false, reason, bag, wallet, price, instance: undefined });
  if (!isEquipment(def)) return fail('材料请找格兰蒂斯购买');
  if (wallet.gold < price) return fail(`金币不足（需要 ${price.toLocaleString('en-US')}）`);
  const instance = createInstance(def, uid);
  return { ok: true, bag: { items: [...bag.items, instance], loadout: bag.loadout }, wallet: copyWallet(wallet.gold - price, wallet.materials), price, instance };
}

// ———————————————————————— 分解 ————————————————————————

/** 分解背包里的一件装备（林纳斯）：移除物品、无色小晶块 += 按品级产出。身上穿着 / 材料 / 不存在 → 拒绝 */
export function disassembleItem(bag: TradeBag, wallet: Wallet, uid: string, registry: EquipmentRegistry): DisassembleResult {
  const fail = (reason: string): DisassembleResult => ({ ok: false, reason, bag, wallet, materials: NO_MATERIALS, amount: 0 });
  const instance = inBag(bag, uid);
  if (!instance) return fail(equippedSlot(bag, uid) ? '身上穿着的装备不能分解，请先脱下' : `背包里没有这件物品（${uid}）`);
  const def = getItem(registry, instance.itemId);
  if (!isEquipment(def)) return fail('材料不能分解');
  const amount = disassembleYield(def);
  const materials: Record<string, number> = { [MATERIAL_WUSE]: amount };
  return {
    ok: true,
    bag: withoutItem(bag, uid),
    wallet: copyWallet(wallet.gold, { ...wallet.materials, [MATERIAL_WUSE]: (wallet.materials[MATERIAL_WUSE] ?? 0) + amount }),
    materials,
    amount,
  };
}

// ———————————————————————— 修理 ————————————————————————

function needsRepair(instance: ItemInstance, def: ItemDef, options: RepairOptions): boolean {
  if (options.uids && !options.uids.has(instance.uid)) return false;
  if (!isEquipment(def) || instance.durability >= MAX_DURABILITY) return false;
  return !options.slots || (def.slot !== undefined && options.slots.includes(def.slot));
}

/**
 * 修理全部（背包 + 身上装备，支持指定部位和武器免单）。
 * 只修耐久低于上限的装备；材料与注册表里查不到模板的实例跳过；没有要修的 / 金币不足 → 拒绝。
 */
export function repairAll(bag: TradeBag, wallet: Wallet, registry: EquipmentRegistry, options: RepairOptions = {}): RepairResult {
  const fail = (reason: string, cost = 0): RepairResult => ({ ok: false, reason, cost, bag, wallet, items: NO_ITEMS });
  const candidates: { instance: ItemInstance; def: ItemDef }[] = [];
  for (const instance of bag.items) {
    const def = registry.items.get(instance.itemId);
    if (def && needsRepair(instance, def, options)) candidates.push({ instance, def });
  }
  for (const slot of EQUIP_SLOTS) {
    const instance = bag.loadout[slot];
    if (!instance) continue;
    const def = registry.items.get(instance.itemId);
    if (def && needsRepair(instance, def, options)) candidates.push({ instance, def });
  }
  if (candidates.length === 0) return fail('没有需要修理的装备');
  const cost = candidates.reduce((sum, entry) => sum + repairCost(entry.instance, entry.def, options), 0);
  if (wallet.gold < cost) return fail(`金币不足（需要 ${cost.toLocaleString('en-US')}）`, cost);

  const repaired = candidates.map((entry) => withInstance(entry.instance, { durability: MAX_DURABILITY }));
  const byUid = new Map(repaired.map((item) => [item.uid, item] as const));
  const loadout: Partial<Record<EquipSlot, ItemInstance>> = { ...bag.loadout };
  for (const slot of EQUIP_SLOTS) {
    const current = bag.loadout[slot];
    const next = current ? byUid.get(current.uid) : undefined;
    if (next) loadout[slot] = next;
  }
  return {
    ok: true,
    cost,
    bag: { items: bag.items.map((item) => byUid.get(item.uid) ?? item), loadout: Object.freeze(loadout) },
    wallet: copyWallet(wallet.gold - cost, wallet.materials),
    items: repaired,
  };
}

// ———————————————————————— 蓝白装备商店（清单规则；数据见 src/data/equipment/shop-low.ts） ————————————————————————

/** 商店卖的品级：白 / 蓝（npc-dialogue-spec §2.1「60 级蓝装 / 55–60 白装」） */
export const SHOP_LOW_RARITIES: readonly Rarity[] = Object.freeze(['white', 'blue']);
export const SHOP_LOW_LEVEL_MIN = 55;
export const SHOP_LOW_LEVEL_MAX = 60;

/** 陈列的部位顺序（与 EQUIP_SLOTS 一致：武器 → 防具 5 件 → 首饰 → 辅助 → 魔法石 → 称号；手镯 / 戒指各算一族） */
export const SHOP_SLOT_ORDER: readonly SlotFamily[] = Object.freeze([...new Set(EQUIP_SLOTS.map((slot) => SLOT_FAMILY[slot]))]);

/** 旧货架保留原有 55–60 级蓝白装备，成长货架另收录 10–60 级蓝紫散件。 */
export function isShopLowEquipment(def: ItemDef): boolean {
  if (def.progression) return isEquipment(def) && def.level >= 10 && def.level <= 60 && (def.rarity === 'blue' || def.rarity === 'purple');
  return isEquipment(def) && SHOP_LOW_RARITIES.includes(def.rarity) && def.level >= SHOP_LOW_LEVEL_MIN && def.level <= SHOP_LOW_LEVEL_MAX;
}

function shopSlotRank(def: ItemDef): number {
  const index = def.slot ? SHOP_SLOT_ORDER.indexOf(def.slot) : -1;
  return index < 0 ? SHOP_SLOT_ORDER.length : index;
}

/** 按部位 → 等级 → id 排序（稳定、可复现） */
export function compareShopEquipment(a: ItemDef, b: ItemDef): number {
  const bySlot = shopSlotRank(a) - shopSlotRank(b);
  if (bySlot !== 0) return bySlot;
  if (a.level !== b.level) return a.level - b.level;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** 商店陈列顺序（返回新数组，不改入参） */
export function sortShopEquipment(defs: readonly ItemDef[]): ItemDef[] {
  return [...defs].sort(compareShopEquipment);
}
