/**
 * 掉落表数据守护：表 id 唯一且与注册表键一致、引用到的品级 / 材料 / 数量区间都有效、量级符合设计说明。
 */

import { describe, expect, it } from 'vitest';
import { EQUIPMENT_REGISTRY } from '../equipment/catalog';
import { MATERIAL } from '../equipment/materials';
import type { DungeonDifficulty } from '../../sim/dungeon/schema';
import { createRng } from '../../sim/rng';
import { GOLD_ITEM_ID, rollLoot, type LootCatalog, type LootEntry, type LootRoll, type LootTable } from '../../sim/loot/loot-table';
import { GOBLIN_KINGDOM_LOOT, GHOST_TRAIN_LOOT, LOOT_CATALOG, LOOT_TABLES, LOOT_TABLE_REGISTRY, MINI_LOOT, createDefaultLootProvider, lootPoolSizes } from './index';

const DIFFICULTIES: readonly DungeonDifficulty[] = ['normal', 'adventure', 'warrior', 'king', 'hero'];

function allRolls(table: LootTable): readonly LootRoll[] {
  return [...table.monster, ...table.boss, ...table.clear];
}

describe('掉落表数据（src/data/loot/tables.ts）', () => {
  it('表 id 唯一且等于注册表键；覆盖五本副本 + 测试夹具；每张表都有领主与翻牌组', () => {
    const ids: string[] = LOOT_TABLES.map((table) => table.id);
    expect(ids).toHaveLength(6);
    expect(new Set(ids).size).toBe(ids.length);
    for (const table of LOOT_TABLES) expect(LOOT_TABLE_REGISTRY.get(table.id)).toBe(table);
    expect([...ids].sort()).toEqual(['creeping-city', 'ghost-train', 'goblin-kingdom', 'mini', 'painful-village', 'pirates-train']);
    for (const table of LOOT_TABLES) {
      expect(table.monster.length, table.id).toBeGreaterThan(0);
      expect(table.boss.length, table.id).toBeGreaterThan(0);
      expect(table.clear.length, table.id).toBeGreaterThan(0);
    }
  });

  it('每条掷骰：概率在 0..1、权重 > 0、数量区间合法；材料 id 在目录里；装备品级在目录里有货', () => {
    const sizes = lootPoolSizes();
    const check = (entry: LootEntry, at: string): void => {
      expect(entry.weight, at).toBeGreaterThan(0);
      if (entry.count) expect(entry.count[0], at).toBeLessThanOrEqual(entry.count[1]);
      if (entry.kind === 'material') expect(EQUIPMENT_REGISTRY.items.get(entry.itemId ?? '')?.category, `${at} 材料 ${entry.itemId}`).toBe('material');
      if (entry.kind === 'equipment' && entry.rarity) expect(sizes[entry.rarity], `${at} 品级 ${entry.rarity}`).toBeGreaterThan(0);
    };
    for (const table of LOOT_TABLES) {
      for (const roll of allRolls(table)) {
        expect(roll.chance, `${table.id}/${roll.id}`).toBeGreaterThanOrEqual(0);
        expect(roll.chance, `${table.id}/${roll.id}`).toBeLessThanOrEqual(1);
        expect(roll.entries.length, `${table.id}/${roll.id}`).toBeGreaterThan(0);
        for (const entry of roll.entries) check(entry, `${table.id}/${roll.id}`);
        // 单条掷骰里不能把金币和物品混在一起（金币倍率只乘金币）
        const kinds = new Set(roll.entries.map((entry) => entry.kind));
        expect(kinds.has('gold') && kinds.size > 1, `${table.id}/${roll.id} 金币不能与物品混在一组`).toBe(false);
      }
      for (const difficulty of DIFFICULTIES) {
        const mult = table.difficulties[difficulty];
        if (!mult) continue;
        expect(mult.gold).toBeGreaterThan(0);
        expect(mult.rare).toBeGreaterThan(0);
      }
    }
    // 三种材料都会掉：无色 / 炉岩碳 / 矛盾（金币条目不写 itemId，规则层按 GOLD_ITEM_ID 结算）
    const dropped = new Set<string>();
    let goldRolls = 0;
    for (const table of LOOT_TABLES) for (const roll of allRolls(table)) for (const entry of roll.entries) {
      if (entry.kind === 'gold') goldRolls++;
      else if (entry.itemId) dropped.add(entry.itemId);
    }
    expect(goldRolls).toBeGreaterThan(0);
    for (const id of [MATERIAL.wuse, MATERIAL.luyan, MATERIAL.maodun]) expect(dropped.has(id), id).toBe(true);
    // 异界本掉异界部位（勇者），远古 / 普通本不掉
    expect(allRolls(GOBLIN_KINGDOM_LOOT).some((roll) => roll.entries.some((entry) => entry.rarity === 'brave'))).toBe(true);
    expect(allRolls(GHOST_TRAIN_LOOT).some((roll) => roll.entries.some((entry) => entry.rarity === 'brave'))).toBe(false);
  });

  it('测试夹具表只出固定金币：怪 100 / 领主 1000 / 翻牌 500', () => {
    const rng = createRng(1);
    for (const source of ['monster', 'boss', 'clear'] as const) {
      const grants = rollLoot(MINI_LOOT, { dungeonId: 'mini', lootTableId: 'mini', difficulty: 'hero', roomIndex: 0, source, rng, tick: 0 }, LOOT_CATALOG);
      expect(grants).toEqual([{ itemId: GOLD_ITEM_ID, count: { monster: 100, boss: 1000, clear: 500 }[source], source }]);
    }
  });

  it('幽灵列车 · 普通难度量级（※ 设计值，见 tables.ts 文件头）：一只怪平均金币 ≈ 165、一本（15 怪 + 领主 + 翻牌）≈ 7,400；蓝装约 0.9 件 / 本', () => {
    const N = 6000;
    let monsterGold = 0;
    let monsterBlue = 0;
    for (let seed = 1; seed <= N; seed++) {
      const grants = rollLoot(GHOST_TRAIN_LOOT, { dungeonId: 'ghost-train', lootTableId: 'ghost-train', difficulty: 'normal', roomIndex: 0, source: 'monster', grade: 'normal', rng: createRng(seed), tick: 0 }, LOOT_CATALOG);
      monsterGold += grants.filter((grant) => grant.itemId === GOLD_ITEM_ID).reduce((sum, grant) => sum + grant.count, 0);
      monsterBlue += grants.some((grant) => EQUIPMENT_REGISTRY.items.get(grant.itemId)?.rarity === 'blue') ? 1 : 0;
    }
    const perMonster = monsterGold / N;
    expect(perMonster).toBeGreaterThan(155);
    expect(perMonster).toBeLessThan(175);
    // 领主 2500~4200 取中 3350、翻牌 1200~2000 取中 1600
    const perRun = perMonster * 15 + 3350 + 1600;
    expect(perRun).toBeGreaterThan(6800);
    expect(perRun).toBeLessThan(8200);
    const bluePerRun = (monsterBlue / N) * 15 + 0.35 + 0.25;
    expect(bluePerRun).toBeGreaterThan(0.6);
    expect(bluePerRun).toBeLessThan(1.2);
    // 难度越高金币越多：勇者 = 普通 ×3
    const total = (difficulty: DungeonDifficulty): number => {
      let sum = 0;
      for (let seed = 1; seed <= 2000; seed++) {
        const grants = rollLoot(GHOST_TRAIN_LOOT, { dungeonId: 'ghost-train', lootTableId: 'ghost-train', difficulty, roomIndex: 0, source: 'boss', rng: createRng(seed), tick: 0 }, LOOT_CATALOG as LootCatalog);
        sum += grants.filter((grant) => grant.itemId === GOLD_ITEM_ID).reduce((s, grant) => s + grant.count, 0);
      }
      return sum;
    };
    expect(total('hero') / total('normal')).toBeGreaterThan(2.9);
    expect(total('hero') / total('normal')).toBeLessThan(3.1);
    // 默认 Provider 认得全部表
    const provider = createDefaultLootProvider();
    expect(provider({ dungeonId: 'goblin-kingdom', lootTableId: 'goblin-kingdom', difficulty: 'normal', roomIndex: 0, source: 'clear', rng: createRng(3), tick: 0 }).length).toBeGreaterThan(0);
  });
});
