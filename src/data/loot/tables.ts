/**
 * 掉落表 · 数据表（纯数据：不得 import Phaser，也不得访问浏览器 API，有测试守护）。
 *
 * 依据 docs/design/70/dungeons.md §1（各本「主要掉落」）与 formulas / equipment 的品级；**掉率与数量全部是 ※ 设计值**
 * （原版掉率未公开，来源页只列掉落物），每条表都写明量级，调整时只改这里。
 * - 物品目录：LOOT_CATALOG = 装备目录（ALL_ITEMS 里的 equipment，不含材料）——按品级 / 部位抽；
 *   异界部位 = 勇者（brave）散件（src/data/equipment/sets-otherverse.ts 生成的各套 9 部位）；
 * - 金币量级（※）：以普通难度一本为参照——
 *   幽灵列车（5 房，约 15 只怪 + 领主 + 翻牌）：金币 ≈ 7,500 / 本，蓝装 ≈ 0.9 件、紫装 ≈ 0.25 件、粉装 ≈ 0.05 件、SS ≈ 0.01 件；
 *   对照经济：60 级蓝装买价 1,200 / 修理 10 金币每点耐久 / 赋予红字 20 万（npc-dialogue-spec）。
 * - 难度：金币倍率 / 稀有掉率倍率两列（※）；
 * - 材料掉落直接进 wallet.materials（无色小晶块 / 炉岩碳 / 矛盾的结晶体），装备掉落进背包（每件新实例）。
 * 表 id = 副本数据里的 lootTableId（src/data/dungeons/ghost-train.ts、副本夹具 'mini'）。
 */

import type { DungeonDifficulty } from '../../sim/dungeon/schema';
import { GOLD_ITEM_ID, createLootProvider, type DifficultyLootMult, type LootCatalog, type LootRoll, type LootTable, type LootProvider } from '../../sim/loot/loot-table';
import type { Rarity, SlotFamily } from '../../sim/equipment/types';
import { ALL_ITEMS } from '../equipment/catalog';
import { MATERIAL } from '../equipment/materials';

// ---------------------------------------------------------------------------
// 构造器
// ---------------------------------------------------------------------------

type Range = readonly [number, number];

const gold = (count: Range, chance = 1): LootRoll => ({ id: 'gold', chance, entries: [{ kind: 'gold', weight: 1, itemId: GOLD_ITEM_ID, count }] });
const material = (itemId: string, count: Range, chance = 1): LootRoll => ({ id: `mat:${itemId}`, chance, entries: [{ kind: 'material', weight: 1, itemId, count }] });
const equipment = (rarity: Rarity, chance: number, slot?: SlotFamily): LootRoll => ({ id: `equip:${rarity}${slot ? `:${slot}` : ''}`, chance, entries: [{ kind: 'equipment', weight: 1, rarity, slot }] });
const difficulty = (goldMult: number, rareMult: number): DifficultyLootMult => ({ gold: goldMult, rare: rareMult });

/** 远古 / 普通本的五档难度乘数（※）：普通 1 → 勇者（远古最高档）金币 ×3、稀有 ×4.5 */
const ANCIENT_DIFFICULTIES: Readonly<Partial<Record<DungeonDifficulty, DifficultyLootMult>>> = Object.freeze({
  normal: difficulty(1, 1),
  adventure: difficulty(1.3, 1.5),
  warrior: difficulty(1.7, 2.2),
  king: difficulty(2.2, 3.2),
  hero: difficulty(3, 4.5),
});

/** 异界本的五档难度乘数（※）：第四档叫地狱（dungeons.md §1），这里沿用 hero 档位 */
const OTHERWORLD_DIFFICULTIES: Readonly<Partial<Record<DungeonDifficulty, DifficultyLootMult>>> = Object.freeze({
  normal: difficulty(1.2, 1.2),
  adventure: difficulty(1.6, 1.8),
  warrior: difficulty(2.1, 2.6),
  king: difficulty(2.7, 3.6),
  hero: difficulty(3.5, 5),
});

/** 绿名 / 精英的稀有掉率倍率（※） */
const NAMED_RARE_MULT = 1.5;

// ---------------------------------------------------------------------------
// 表
// ---------------------------------------------------------------------------

/** 远古 / 普通本的通用掉落（幽灵列车、列车上的海贼、痛苦之村列瑟芬共用形态；各本差异只在名称与来源） */
function ancientTable(id: string, name: string, source: string): LootTable {
  return {
    id,
    name,
    source,
    difficulties: ANCIENT_DIFFICULTIES,
    namedRareMult: NAMED_RARE_MULT,
    monster: [gold([180, 420], 0.55), material(MATERIAL.wuse, [3, 9], 0.22), equipment('white', 0.05), equipment('blue', 0.025), equipment('purple', 0.004), equipment('pink', 0.0006), equipment('ss', 0.00012)],
    boss: [gold([2500, 4200]), material(MATERIAL.wuse, [20, 40]), material(MATERIAL.luyan, [5, 12], 0.6), equipment('blue', 0.35), equipment('purple', 0.12), equipment('pink', 0.02), equipment('ss', 0.004)],
    clear: [gold([1200, 2000]), material(MATERIAL.wuse, [15, 30]), material(MATERIAL.maodun, [1, 2], 0.05), equipment('blue', 0.25), equipment('purple', 0.08), equipment('pink', 0.012), equipment('ss', 0.002)],
  };
}

/** 异界本（蠕动之城 / 哥布林王国）：金币更多、必掉材料，领主与翻牌可出异界部位（勇者散件） */
function otherworldTable(id: string, name: string, source: string): LootTable {
  return {
    id,
    name,
    source,
    difficulties: OTHERWORLD_DIFFICULTIES,
    namedRareMult: NAMED_RARE_MULT,
    monster: [gold([220, 480], 0.5), material(MATERIAL.wuse, [4, 10], 0.25), equipment('blue', 0.03), equipment('purple', 0.005), equipment('brave', 0.0015)],
    boss: [gold([3000, 5000]), material(MATERIAL.wuse, [25, 45]), material(MATERIAL.maodun, [1, 2], 0.25), equipment('blue', 0.4), equipment('purple', 0.14), equipment('brave', 0.025), equipment('ss', 0.005)],
    clear: [gold([1600, 2600]), material(MATERIAL.wuse, [20, 35]), material(MATERIAL.maodun, [1, 2], 0.12), equipment('blue', 0.3), equipment('purple', 0.1), equipment('brave', 0.03), equipment('ss', 0.003)],
  };
}

export const GHOST_TRAIN_LOOT: LootTable = ancientTable('ghost-train', '幽灵列车', 'dungeons.md §1 / §6（S13/S14）：主要掉落待确认（灵魂猎者项链获取途径待确认）；掉率 ※ 设计值');
export const PIRATES_TRAIN_LOOT: LootTable = ancientTable('pirates-train', '列车上的海贼', 'dungeons.md §1 / §7（S17）：主要掉落待确认；掉率 ※ 设计值');
export const PAINFUL_VILLAGE_LOOT: LootTable = ancientTable('painful-village', '痛苦之村列瑟芬', 'dungeons.md §1 / §8（S15/S16/S40）：主要掉落待确认；掉率 ※ 设计值');
export const GOBLIN_KINGDOM_LOOT: LootTable = otherworldTable('goblin-kingdom', '哥布林王国', 'dungeons.md §1 / §2（S11/S18/S19）：远古 2 套装、矛盾的结晶体、金币；掉率 ※ 设计值');
export const CREEPING_CITY_LOOT: LootTable = otherworldTable('creeping-city', '蠕动之城', 'dungeons.md §1 / §3（S12/S18）：异界套装；掉率 ※ 设计值');

/** 副本夹具用（src/sim/dungeon/testing/fixtures.ts 的 lootTableId 'mini'）：只有固定金币，便于断言 */
export const MINI_LOOT: LootTable = {
  id: 'mini',
  name: '测试夹具',
  source: 'src/sim/dungeon/testing/fixtures.ts（测试用，不是游戏内容）',
  difficulties: {},
  namedRareMult: 1,
  monster: [gold([100, 100])],
  boss: [gold([1000, 1000])],
  clear: [gold([500, 500])],
};

export const LOOT_TABLES: readonly LootTable[] = [GHOST_TRAIN_LOOT, PIRATES_TRAIN_LOOT, PAINFUL_VILLAGE_LOOT, GOBLIN_KINGDOM_LOOT, CREEPING_CITY_LOOT, MINI_LOOT];

export const LOOT_TABLE_REGISTRY: ReadonlyMap<string, LootTable> = new Map(LOOT_TABLES.map((table) => [table.id, table] as const));

// ---------------------------------------------------------------------------
// 物品目录 + 默认 Provider
// ---------------------------------------------------------------------------

/** 掉落用的物品目录：全部装备模板（不含材料） */
export const LOOT_CATALOG: LootCatalog = Object.freeze(ALL_ITEMS.filter((def) => def.category === 'equipment' && !def.bossDungeon));

/** 各品级在目录里的件数（测试守护用：掉落表引用到的品级必须有货） */
export function lootPoolSizes(): Record<Rarity, number> {
  const out = { white: 0, blue: 0, purple: 0, inherit: 0, brave: 0, pink: 0, ss: 0 } as Record<Rarity, number>;
  for (const def of LOOT_CATALOG) out[def.rarity] += 1;
  return out;
}

/** 默认掉落实现：按副本数据的 lootTableId 查表；不认识的表不掉落（副本框架的 NO_LOOT 语义） */
export function createDefaultLootProvider(): LootProvider {
  return createLootProvider(LOOT_TABLE_REGISTRY, LOOT_CATALOG);
}
