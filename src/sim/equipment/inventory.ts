/**
 * 背包 / 仓库模型 · 纯规则层（main-design §7.1：items[] / inventory[] / equipment{} / gold / materials）。
 *
 * EquipmentBag 持有：物品实例列表（背包 + 仓库合一，一期无仓库页）、13 部位 Loadout、金币与材料。
 * - 所有养成操作（强化 / 增幅 / 附魔）在这里「扣费用 + 替换实例」，规则本身在 enhance / amplify / enchant 模块；
 * - 穿脱只移动实例引用，不复制；面板由 loadoutResult() → applyLoadout() → computePanel() 重算；
 * - toJSON() 输出纯数据（ItemInstance 符合 main-design §7.2），由存档任务（t14）落盘；purity 守护：不碰任何浏览器 API。
 */

import { ENCHANT_CARD_PRICE } from './trade';
import type { Rng } from '../rng';
import { tryAssignRedStat, tryAmplify, MATERIAL_MAODUN } from './amplify';
import { applyEnchant, removeEnchant as removeEnchantRule } from './enchant';
import { ENHANCE_MAX, MATERIAL_LUYAN, MATERIAL_LUCK, MATERIAL_GUARD, tryEnhance, type EnhanceOptions, type EnhanceResult } from './enhance';
import { computeLoadout, equip as equipTo, unequip as unequipFrom, type LoadoutDeps, type LoadoutResult } from './loadout';
import { createInstance, getItem, getEnchant, withInstance, type EquipmentRegistry } from './registry';
import { EQUIP_SLOTS, SLOT_FAMILY } from './types';
import type { EquipSlot, ItemInstance, Loadout, RedStat, SlotFamily, Wallet } from './types';

export interface BagState {
  items: ItemInstance[];
  loadout: Loadout;
  gold: number;
  materials: Record<string, number>;
  nextUid: number;
}

export interface BagDeps {
  skillInfoOf?: LoadoutDeps['skillInfoOf'];
  /** 角色等级（穿戴需求校验；缺省 70） */
  characterLevel?: number;
}

export const BAG_PAGE_SIZE = 6 * 7;
export const BAG_PAGE_COUNT = 4;
export const DEFAULT_BAG_CAPACITY = BAG_PAGE_SIZE * BAG_PAGE_COUNT;

/** setEquippedPlus 的一件改动：部位、实例、改的是强化还是增幅、前后等级 */
export interface EquippedPlusChange {
  readonly slot: EquipSlot;
  readonly uid: string;
  readonly field: 'enhance' | 'amplify';
  readonly from: number;
  readonly to: number;
}

export class EquipmentBag {
  state: BagState;
  private readonly registry: EquipmentRegistry;
  private deps: BagDeps;
  private readonly uidPrefix: string;
  private cached: { loadout: Loadout; result: LoadoutResult } | undefined;

  constructor(state: BagState, registry: EquipmentRegistry, deps: BagDeps = {}, uidPrefix = 'it') {
    this.state = state;
    this.registry = registry;
    this.deps = deps;
    this.uidPrefix = uidPrefix;
  }

  static create(registry: EquipmentRegistry, deps: BagDeps = {}, init: Partial<{ gold: number; materials: Record<string, number>; uidPrefix: string }> = {}): EquipmentBag {
    return new EquipmentBag({ items: [], loadout: {}, gold: init.gold ?? 0, materials: { ...(init.materials ?? {}) }, nextUid: 1 }, registry, deps, init.uidPrefix ?? 'it');
  }

  /** 新实例的 uid：前缀 + 单调递增序号（进存档，重进不重复） */
  private nextUid(): string {
    const id = `${this.uidPrefix}_${this.state.nextUid}`;
    this.state.nextUid++;
    return id;
  }

  // ---------- 查询 ----------

  list(): readonly ItemInstance[] {
    return this.state.items;
  }

  find(uid: string): ItemInstance | undefined {
    for (const item of this.state.items) if (item.uid === uid) return item;
    for (const slot of EQUIP_SLOTS) {
      const item = this.state.loadout[slot];
      if (item?.uid === uid) return item;
    }
    return undefined;
  }

  whereIs(uid: string): 'bag' | EquipSlot | undefined {
    if (this.state.items.some((item) => item.uid === uid)) return 'bag';
    for (const slot of EQUIP_SLOTS) if (this.state.loadout[slot]?.uid === uid) return slot;
    return undefined;
  }

  countOf(itemId: string): number {
    return this.state.items.filter((item) => item.itemId === itemId).reduce((sum, item) => sum + item.count, 0);
  }

  get wallet(): Wallet {
    return { gold: this.state.gold, materials: this.state.materials };
  }

  get loadout(): Loadout {
    return this.state.loadout;
  }

  /** 当前穿戴的汇总（按 loadout 身份缓存） */
  loadoutResult(): LoadoutResult {
    if (!this.cached || this.cached.loadout !== this.state.loadout) {
      this.cached = { loadout: this.state.loadout, result: computeLoadout(this.state.loadout, { registry: this.registry, skillInfoOf: this.deps.skillInfoOf }) };
    }
    return this.cached.result;
  }

  // ---------- 物品 ----------

  /** 新建一件物品并放入背包（材料可堆叠：同 id 合并） */
  add(itemId: string, init: Partial<ItemInstance> = {}): ItemInstance {
    const def = getItem(this.registry, itemId);
    const instance = createInstance(def, this.nextUid(), init);
    if (def.category === 'material') {
      const stack = this.state.items.find((item) => item.itemId === itemId && item.count < (def.maxStack ?? 999));
      if (stack) {
        const room = (def.maxStack ?? 999) - stack.count;
        const put = Math.min(room, instance.count);
        this.replaceIn('bag', stack.uid, withInstance(stack, { count: stack.count + put }));
        if (instance.count - put > 0) this.state.items.push(withInstance(instance, { count: instance.count - put }));
        return this.find(stack.uid)!;
      }
    }
    this.state.items.push(instance);
    return instance;
  }

  remove(uid: string, count = 1): ItemInstance | undefined {
    const index = this.state.items.findIndex((item) => item.uid === uid);
    if (index < 0) return undefined;
    const item = this.state.items[index]!;
    if (item.count > count) {
      this.state.items[index] = withInstance(item, { count: item.count - count });
      return withInstance(item, { count });
    }
    this.state.items.splice(index, 1);
    return item;
  }

  // ---------- 穿脱 ----------

  /** 第一个空着的该部位槽位（手镯 / 戒指各有两个） */
  freeSlotFor(family: SlotFamily): EquipSlot | undefined {
    return EQUIP_SLOTS.find((slot) => SLOT_FAMILY[slot] === family && !this.state.loadout[slot]);
  }

  /** 从背包穿到身上（缺省部位 = 模板部位，优先空槽；槽位已有装备则互换回背包） */
  equipFromBag(uid: string, slot?: EquipSlot): { slot: EquipSlot; replaced: ItemInstance | undefined } {
    const index = this.state.items.findIndex((item) => item.uid === uid);
    if (index < 0) throw new Error('背包里没有这件物品');
    const instance = this.state.items[index]!;
    const def = getItem(this.registry, instance.itemId);
    const target = slot ?? this.freeSlotFor(def.slot ?? 'title');
    if (!target) throw new Error(`${def.slot ? def.slot : '该部位'}没有空槽位`);
    const { loadout, replaced } = equipTo(this.state.loadout, instance, def, target, this.deps.characterLevel ?? 70);
    this.state.items.splice(index, 1);
    if (replaced) this.state.items.push(replaced);
    this.state.loadout = loadout;
    return { slot: target, replaced };
  }

  unequipToBag(slot: EquipSlot): ItemInstance | undefined {
    const { loadout, removed } = unequipFrom(this.state.loadout, slot);
    if (!removed) return undefined;
    this.state.loadout = loadout;
    this.state.items.push(removed);
    return removed;
  }

  // ---------- 养成（扣费 + 替换实例） ----------

  /** 强化一次（失败只降 1 级，装备不碎）：扣炉岩碳与金币，成功 / 失败都用新实例替换原实例 */
  enhance(uid: string, rng: Rng, options: EnhanceOptions = {}): EnhanceResult {
    const instance = this.require(uid);
    const def = getItem(this.registry, instance.itemId);
    const result = tryEnhance(instance, def, this.wallet, rng, options);
    this.applyCost({ gold: result.spent.gold }, { [MATERIAL_LUYAN]: result.spent.luyan,
      [MATERIAL_LUCK]: result.spent.lucky ?? 0, [MATERIAL_GUARD]: result.spent.guard ?? 0 });
    if (result.outcome !== 'rejected') this.commit(uid, result.instance);
    return result;
  }

  amplify(uid: string, rng: Rng): ReturnType<typeof tryAmplify> {
    const instance = this.require(uid);
    const def = getItem(this.registry, instance.itemId);
    const result = tryAmplify(instance, def, this.wallet, rng);
    this.applyCost({ gold: result.spent.gold }, { [MATERIAL_MAODUN]: result.spent.maodun });
    if (result.outcome !== 'rejected') this.commit(uid, result.instance);
    return result;
  }

  assignRed(uid: string, redStat: RedStat): { ok: boolean; reason?: string; instance: ItemInstance } {
    const instance = this.require(uid);
    const def = getItem(this.registry, instance.itemId);
    const result = tryAssignRedStat(instance, def, this.wallet, redStat);
    if (!result.ok) return { ok: false, reason: result.reason, instance };
    this.applyCost({ gold: result.spent.gold }, { [MATERIAL_MAODUN]: result.spent.maodun });
    this.commit(uid, result.instance);
    return { ok: true, instance: result.instance };
  }

  buyEnchantCard(cardId: string): boolean {
    const card = getEnchant(this.registry, cardId);
    if (!this.spendGold(ENCHANT_CARD_PRICE)) return false;
    this.addMaterial(card.id, 1);
    return true;
  }

  enchant(uid: string, cardId: string): ItemInstance {
    const instance = this.require(uid);
    const def = getItem(this.registry, instance.itemId);
    const next = applyEnchant(instance, def, getEnchant(this.registry, cardId));
    if (instance.enchantId === cardId) throw new Error('已附魔该卡片');
    if (!this.spendMaterial(cardId, 1)) throw new Error('附魔卡不足，请前往魔法饰品商城购买');
    this.commit(uid, next);
    return next;
  }

  removeEnchant(uid: string): ItemInstance {
    const next = removeEnchantRule(this.require(uid));
    this.commit(uid, next);
    return next;
  }

  /**
   * 测试补给，仅 dev 入口调用（`?devplus=<N>` / `__DNF70_DEV__.maxGear(N)`）。
   * 把身上穿戴的装备一律设为 +N（level 夹到 0..ENHANCE_MAX 并取整；空槽与 title 跳过；带红字或已有增幅走 amplify，其余走 enhance；
   * 已经等于目标的不改；不扣费、不做部位 / 品级校验；背包里没穿戴的不动）。返回按 EQUIP_SLOTS 排序的改动列表。
   */
  setEquippedPlus(level: number): readonly EquippedPlusChange[] {
    const target = Number.isNaN(level) ? 0 : Math.max(0, Math.min(ENHANCE_MAX, Math.floor(level)));
    const changes: EquippedPlusChange[] = [];
    for (const slot of EQUIP_SLOTS) {
      if (slot === 'title') continue;
      const item = this.state.loadout[slot];
      if (!item) continue;
      const field: 'enhance' | 'amplify' = item.redStat || item.amplify > 0 ? 'amplify' : 'enhance';
      const from = item[field];
      if (from === target) continue;
      const next = withInstance(item, field === 'amplify' ? { amplify: target } : { enhance: target });
      this.replaceIn(slot, item.uid, next);
      changes.push({ slot, uid: item.uid, field, from, to: target });
    }
    return changes;
  }

  get characterLevel(): number {
    return this.deps.characterLevel ?? 70;
  }

  /** 角色升级后同步背包穿戴等级校验上限（如使用满级胶囊） */
  setCharacterLevel(level: number): void {
    this.deps = { ...this.deps, characterLevel: Math.max(1, Math.floor(level)) };
  }

  // ---------- 金币 / 材料 ----------

  addGold(amount: number): void {
    this.state.gold += Math.max(0, Math.round(amount));
  }

  spendGold(amount: number): boolean {
    const value = Math.max(0, Math.round(amount));
    if (this.state.gold < value) return false;
    this.state.gold -= value;
    return true;
  }

  addMaterial(itemId: string, count: number): void {
    if (count > 0) this.state.materials[itemId] = (this.state.materials[itemId] ?? 0) + Math.round(count);
  }

  spendMaterial(itemId: string, count: number): boolean {
    const have = this.state.materials[itemId] ?? 0;
    if (have < count) return false;
    if (have - count <= 0) delete this.state.materials[itemId];
    else this.state.materials[itemId] = have - count;
    return true;
  }

  // ---------- 存档 ----------

  toJSON(): BagState {
    return { items: this.state.items.map((item) => ({ ...item })), loadout: { ...this.state.loadout }, gold: this.state.gold, materials: { ...this.state.materials }, nextUid: this.state.nextUid };
  }

  static fromJSON(state: BagState, registry: EquipmentRegistry, deps: BagDeps = {}, uidPrefix = 'it'): EquipmentBag {
    return new EquipmentBag({ items: [...state.items], loadout: { ...state.loadout }, gold: state.gold, materials: { ...state.materials }, nextUid: state.nextUid }, registry, deps, uidPrefix);
  }

  // ---------- 内部 ----------

  private require(uid: string): ItemInstance {
    const instance = this.find(uid);
    if (!instance) throw new Error(`找不到物品实例 ${uid}`);
    return instance;
  }

  private replaceIn(where: 'bag' | EquipSlot, uid: string, next: ItemInstance): void {
    if (where === 'bag') {
      const index = this.state.items.findIndex((item) => item.uid === uid);
      if (index >= 0) this.state.items[index] = next;
      return;
    }
    this.state.loadout = Object.freeze({ ...this.state.loadout, [where]: next });
  }

  /** 用新实例替换（强化 / 增幅永不破碎，所以总是有新实例） */
  private commit(uid: string, next: ItemInstance): void {
    const where = this.whereIs(uid);
    if (where) this.replaceIn(where, uid, next);
  }

  private applyCost(gold: { gold: number }, materials: Record<string, number>): void {
    if (gold.gold > 0) this.spendGold(gold.gold);
    for (const [itemId, count] of Object.entries(materials)) if (count > 0) this.spendMaterial(itemId, count);
  }
}
