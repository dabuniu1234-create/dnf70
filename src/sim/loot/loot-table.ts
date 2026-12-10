/**
 * 掉落规则 · 纯规则层。
 *
 * 副本框架（src/sim/dungeon）只在怪物死亡 / 通关时调用 LootProvider（见 dungeon/schema.ts 的 LootRequest / LootGrant），
 * 不认识掉落表；这里实现「掉落表 + 掷骰」：
 * - LootTable：按来源分三组掷骰（monster 普通怪 / boss 领主 / clear 通关翻牌），每条 LootRoll 独立判定概率，
 *   命中后按权重从 entries 里抽一条（金币 / 材料 / 装备池）；难度给「金币倍率」和「稀有倍率」两个乘数；
 * - 全部随机走 LootRequest.rng（副本带来的种子随机）→ 同种子同掉落，可单测；
 * - 装备池按品级（白 / 蓝 / 紫 / 粉 / SS / 勇者）+ 可选部位从物品目录里抽（目录 = 数据表里的 ItemDef，由调用方注入）；
 * - applyLoot()：把 LootGrant 入包（金币 → wallet.gold、材料 → wallet.materials 堆叠、装备 → EquipmentBag.add 新实例）。
 * 掉率与数量全部是 ※ 设计值（原版掉率未公开），写在数据表 src/data/loot/tables.ts，并注明依据。
 */

import type { DungeonDifficulty, LootGrant, LootProvider, LootRequest, MonsterGrade } from '../dungeon/schema';
import type { EquipmentRegistry } from '../equipment/registry';
import type { EquipmentBag } from '../equipment/inventory';
import type { ItemDef, ItemInstance, Rarity, SlotFamily } from '../equipment/types';

export type { LootGrant, LootProvider, LootRequest };

/** 金币在 LootGrant 里的物品 id（副本夹具与结算页都用它） */
export const GOLD_ITEM_ID = 'gold';

export type LootSource = LootRequest['source'];
export type LootEntryKind = 'gold' | 'material' | 'equipment';

export interface LootEntry {
  readonly kind: LootEntryKind;
  /** 权重（同一条 LootRoll 内按权重抽） */
  readonly weight: number;
  /** 材料 / 指定物品的 id（equipment 可不填：按 rarity [+ slot] 从目录抽） */
  readonly itemId?: string;
  readonly rarity?: Rarity;
  readonly slot?: SlotFamily;
  /** 数量区间 [min, max]（闭区间；缺省 [1, 1]） */
  readonly count?: readonly [number, number];
}

export interface LootRoll {
  /** 给数据表 / 测试 / 日志认的名字，如 'gold' / 'blue' */
  readonly id: string;
  /** 命中概率 0..1（※；难度稀有倍率与绿名倍率只乘在「非金币」的条目上） */
  readonly chance: number;
  readonly entries: readonly LootEntry[];
}

export interface DifficultyLootMult {
  /** 金币数量倍率 */
  readonly gold: number;
  /** 装备 / 稀有材料掉率倍率 */
  readonly rare: number;
}

export interface LootTable {
  readonly id: string;
  readonly name: string;
  readonly source: string;
  /** 各难度的乘数（缺省 1 / 1） */
  readonly difficulties: Readonly<Partial<Record<DungeonDifficulty, DifficultyLootMult>>>;
  /** 绿名 / 精英的稀有掉率倍率（※） */
  readonly namedRareMult: number;
  /** 普通怪死亡（grade normal / named） */
  readonly monster: readonly LootRoll[];
  /** 领主死亡 */
  readonly boss: readonly LootRoll[];
  /** 通关翻牌 */
  readonly clear: readonly LootRoll[];
}

export type LootCatalog = readonly ItemDef[];

/** 掷骰用到的请求（LootRequest 本身；单测可以只造 RollLoot 真正读到的字段：lootTableId / difficulty / source / rng [+ grade]） */
export type LootRollRequest = LootRequest;

const NO_MULT: DifficultyLootMult = Object.freeze({ gold: 1, rare: 1 });

function isGold(roll: LootRoll): boolean {
  return roll.entries.every((entry) => entry.kind === 'gold');
}

/** 品级 → 目录里的候选（只收装备；可按部位族过滤） */
export function poolOf(catalog: LootCatalog, entry: LootEntry): readonly ItemDef[] {
  return catalog.filter((def) => def.category === 'equipment' && (entry.rarity === undefined || def.rarity === entry.rarity) && (entry.slot === undefined || def.slot === entry.slot));
}

function pickWeighted(entries: readonly LootEntry[], roll: number): LootEntry | undefined {
  const total = entries.reduce((sum, entry) => sum + Math.max(0, entry.weight), 0);
  if (total <= 0) return entries[0];
  let cursor = roll * total;
  for (const entry of entries) {
    cursor -= Math.max(0, entry.weight);
    if (cursor < 0) return entry;
  }
  return entries[entries.length - 1];
}

/**
 * 按掉落表掷一次骰（一个来源一次：一只怪 / 领主 / 通关）。
 * 调用顺序固定：每条 LootRoll 先掷概率（必消耗 1 次随机），命中才再抽条目与数量 → 同种子结果确定。
 */
export function rollLoot(table: LootTable, request: LootRollRequest, catalog: LootCatalog = []): LootGrant[] {
  const mult = table.difficulties[request.difficulty] ?? NO_MULT;
  const namedMult = request.grade === 'named' ? table.namedRareMult : 1;
  const group = request.source === 'boss' ? table.boss : request.source === 'clear' ? table.clear : table.monster;
  const grants: LootGrant[] = [];
  for (const roll of group) {
    const gold = isGold(roll);
    const chance = Math.min(1, roll.chance * (gold ? 1 : mult.rare * namedMult));
    if (!(roll.chance > 0) || !request.rng.chance(chance)) continue;
    const entry = pickWeighted(roll.entries, request.rng.next());
    if (!entry) continue;
    const [min, max] = entry.count ?? [1, 1];
    const base = request.rng.int(Math.max(1, Math.ceil(min)), Math.max(1, Math.ceil(max)));
    const count = gold ? Math.max(1, Math.round(base * mult.gold)) : base;
    let itemId = gold ? GOLD_ITEM_ID : entry.itemId;
    if (entry.kind === 'equipment' && !itemId) {
      const pool = poolOf(catalog, entry);
      if (pool.length === 0) continue;
      itemId = request.rng.pick(pool).id;
    }
    if (!itemId) continue;
    grants.push({ itemId, count, source: request.source });
  }
  return grants;
}

/** LootProvider 工厂：按 lootTableId 查表；不认识的表用 fallback（缺省空实现 = 不掉落） */
export function createLootProvider(tables: ReadonlyMap<string, LootTable>, catalog: LootCatalog = [], fallback?: LootTable): LootProvider {
  return (request) => {
    const table = tables.get(request.lootTableId) ?? fallback;
    return table ? rollLoot(table, request, catalog) : [];
  };
}

export interface LootApplyResult {
  readonly gold: number;
  readonly materials: Readonly<Record<string, number>>;
  readonly items: readonly ItemInstance[];
  /** 没能入包的掉落（itemId + 原因），给结算页 / 日志看 */
  readonly skipped: readonly { readonly itemId: string; readonly count: number; readonly reason: string }[];
}

/**
 * 掉落入包（纯过程函数：只改传入的 EquipmentBag）：
 * 金币 → bag.addGold；材料 → bag.addMaterial（堆叠进 wallet.materials）；装备 → bag.add（每件一个新实例）。
 * 注册表里没有的 itemId 不入包、不抛错，记进 skipped（数据表补上后即可正常掉落）。
 */
export function applyLoot(bag: EquipmentBag, grants: readonly LootGrant[], registry: EquipmentRegistry): LootApplyResult {
  let gold = 0;
  const materials: Record<string, number> = {};
  const items: ItemInstance[] = [];
  const skipped: LootApplyResult['skipped'][number][] = [];
  for (const grant of grants) {
    if (grant.count <= 0) continue;
    if (grant.itemId === GOLD_ITEM_ID) {
      bag.addGold(grant.count);
      gold += grant.count;
      continue;
    }
    const def = registry.items.get(grant.itemId);
    if (!def) {
      skipped.push({ itemId: grant.itemId, count: grant.count, reason: '物品目录里没有这个 id' });
      continue;
    }
    if (def.category === 'material') {
      bag.addMaterial(def.id, grant.count);
      materials[def.id] = (materials[def.id] ?? 0) + grant.count;
      continue;
    }
    for (let i = 0; i < grant.count; i++) items.push(bag.add(def.id));
  }
  return { gold, materials, items, skipped };
}

/** 按来源归类（结算页展示用） */
export function groupGrants(grants: readonly LootGrant[]): Record<LootSource, LootGrant[]> {
  const out: Record<LootSource, LootGrant[]> = { monster: [], boss: [], clear: [] };
  for (const grant of grants) out[grant.source].push(grant);
  return out;
}

/** 怪物品级 → 来源（与 dungeon-run.ts 的判定一致：boss → 'boss'，其余 → 'monster'） */
export function sourceOfGrade(grade: MonsterGrade | undefined): LootSource {
  return grade === 'boss' ? 'boss' : 'monster';
}
