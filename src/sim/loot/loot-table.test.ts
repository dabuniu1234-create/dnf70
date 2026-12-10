/**
 * 掉落规则单测（纯规则层）：同种子可复现、概率 / 数量 / 难度倍率 / 绿名倍率、装备池、入包，以及接进真实副本框架（DungeonRun）。
 */

import { describe, expect, it } from 'vitest';
import { EQUIPMENT_REGISTRY, MATERIAL } from '../../data/equipment';
import { LOOT_CATALOG, LOOT_TABLE_REGISTRY, MINI_LOOT, createDefaultLootProvider } from '../../data/loot';
import { EquipmentBag } from '../equipment/inventory';
import type { ItemDef } from '../equipment/types';
import { createRng } from '../rng';
import type { DungeonDifficulty, LootGrant, LootProvider, LootRequest, MonsterGrade } from '../dungeon/schema';
import { DT, MINI_DUNGEON, makeRun } from '../dungeon/testing/fixtures';
import { GOLD_ITEM_ID, applyLoot, createLootProvider, groupGrants, poolOf, rollLoot, type LootRoll, type LootTable } from './loot-table';

function request(seed: number, source: LootRequest['source'], difficulty: DungeonDifficulty = 'normal', grade: MonsterGrade = 'normal', lootTableId = 'ghost-train'): LootRequest {
  return { dungeonId: lootTableId, lootTableId, difficulty, roomIndex: 0, source, grade, rng: createRng(seed), tick: 0 };
}

const GHOST = LOOT_TABLE_REGISTRY.get('ghost-train')!;

/** 单条掷骰的测试表 */
const TABLE: LootTable = {
  id: 'test',
  name: '测试表',
  source: '测试',
  difficulties: { normal: { gold: 1, rare: 1 }, king: { gold: 2, rare: 4 } },
  namedRareMult: 2,
  monster: [
    { id: 'gold', chance: 0.5, entries: [{ kind: 'gold', weight: 1, count: [10, 20] }] },
    { id: 'blue-weapon', chance: 0.1, entries: [{ kind: 'equipment', weight: 1, rarity: 'pink', slot: 'weapon' }] },
    { id: 'mix', chance: 1, entries: [
      { kind: 'material', weight: 1, itemId: 'mat_wuse', count: [1, 3] },
      { kind: 'material', weight: 3, itemId: 'mat_luyan', count: [5, 5] },
    ] },
    { id: 'never', chance: 0, entries: [{ kind: 'gold', weight: 1, count: [999, 999] }] },
  ],
  boss: [{ id: 'gold', chance: 1, entries: [{ kind: 'gold', weight: 1, count: [1000, 1000] }] }],
  clear: [],
};

describe('rollLoot · 掉落表掷骰', () => {
  it('同种子同结果；不同来源取各自的组（monster / boss / clear）', () => {
    const a = rollLoot(GHOST, request(7, 'monster'), LOOT_CATALOG);
    const b = rollLoot(GHOST, request(7, 'monster'), LOOT_CATALOG);
    expect(a).toEqual(b);
    expect(rollLoot(GHOST, request(8, 'monster'), LOOT_CATALOG)).not.toEqual(a);
    expect(rollLoot(TABLE, request(1, 'boss'), []).map((grant) => `${grant.itemId}×${grant.count}`)).toEqual(['gold×1000']);
    expect(rollLoot(TABLE, request(1, 'clear'), [])).toEqual([]);
    expect(rollLoot(TABLE, request(1, 'monster'), []).every((grant) => grant.source === 'monster')).toBe(true);
  });

  it('概率、数量区间、难度倍率（金币 ×、稀有 ×）、绿名倍率；必掉与永不掉', () => {
    const N = 4000;
    let gold = 0;
    let never = 0;
    const goldCounts: number[] = [];
    for (let seed = 1; seed <= N; seed++) {
      const grants = rollLoot(TABLE, request(seed, 'monster'), []);
      for (const grant of grants) {
        if (grant.itemId === 'gold') {
          gold++;
          goldCounts.push(grant.count);
        } else if (grant.count === 999) never++;
      }
    }
    expect(gold / N).toBeGreaterThan(0.46);
    expect(gold / N).toBeLessThan(0.54);
    expect(Math.min(...goldCounts)).toBeGreaterThanOrEqual(10);
    expect(Math.max(...goldCounts)).toBeLessThanOrEqual(20);
    expect(never).toBe(0);

    // 王者难度：金币 ×2 → [20, 40]；稀有 ×4：粉装 0.1 × 4 = 0.4；绿名再 ×2 → 0.8
    const kingGold: number[] = [];
    let kingPink = 0;
    let kingNamedPink = 0;
    for (let seed = 1; seed <= N; seed++) {
      const grants = rollLoot(TABLE, request(seed, 'monster', 'king'), LOOT_CATALOG);
      kingGold.push(...grants.filter((grant) => grant.itemId === 'gold').map((grant) => grant.count));
      kingPink += grants.some((grant) => grant.itemId !== 'gold' && grant.itemId !== 'mat_wuse' && grant.itemId !== 'mat_luyan') ? 1 : 0;
      const named = rollLoot(TABLE, request(seed, 'monster', 'king', 'named'), LOOT_CATALOG);
      kingNamedPink += named.some((grant) => grant.itemId !== 'gold' && grant.itemId !== 'mat_wuse' && grant.itemId !== 'mat_luyan') ? 1 : 0;
    }
    expect(Math.min(...kingGold)).toBeGreaterThanOrEqual(20);
    expect(Math.max(...kingGold)).toBeLessThanOrEqual(40);
    expect(kingPink / N).toBeGreaterThan(0.36);
    expect(kingPink / N).toBeLessThan(0.44);
    expect(kingNamedPink / N).toBeGreaterThan(0.76);
    expect(kingNamedPink / N).toBeLessThan(0.84);
    // 概率封顶 1：勇者难度 boss 的蓝装必掉
    for (let seed = 1; seed <= 50; seed++) {
      const grants = rollLoot(GHOST, request(seed, 'boss', 'hero'), LOOT_CATALOG);
      expect(grants.some((grant) => EQUIPMENT_REGISTRY.items.get(grant.itemId)?.rarity === 'blue'), `seed ${seed}`).toBe(true);
    }
  });

  it('权重抽取与装备池：按品级 + 部位从目录抽；池子为空则跳过；不认识的表不掉落', () => {
    const pick = (seed: number): string[] => rollLoot(TABLE, request(seed, 'monster'), []).filter((grant) => grant.itemId.startsWith('mat_')).map((grant) => grant.itemId);
    let luyan = 0;
    let wuse = 0;
    for (let seed = 1; seed <= 3000; seed++) {
      const ids = pick(seed);
      if (ids.includes('mat_luyan')) luyan++;
      if (ids.includes('mat_wuse')) wuse++;
    }
    expect(luyan / (luyan + wuse)).toBeGreaterThan(0.72);
    expect(luyan / (luyan + wuse)).toBeLessThan(0.78);

    const weaponPool = poolOf(LOOT_CATALOG, { kind: 'equipment', weight: 1, rarity: 'pink', slot: 'weapon' });
    expect(weaponPool.length).toBeGreaterThan(0);
    for (let seed = 1; seed <= 200; seed++) {
      for (const grant of rollLoot(TABLE, request(seed, 'monster'), LOOT_CATALOG)) {
        if (grant.itemId.startsWith('mat_') || grant.itemId === 'gold') continue;
        const def = EQUIPMENT_REGISTRY.items.get(grant.itemId)!;
        expect(def.rarity).toBe('pink');
        expect(def.slot).toBe('weapon');
      }
    }
    // 传承魔法石目录里没有 → 这条掷骰永远不出东西
    const emptyTable: LootTable = { ...TABLE, monster: [{ id: 'none', chance: 1, entries: [{ kind: 'equipment', weight: 1, rarity: 'inherit', slot: 'stone' }] }] };
    expect(poolOf(LOOT_CATALOG, { kind: 'equipment', weight: 1, rarity: 'inherit', slot: 'stone' })).toHaveLength(0);
    expect(rollLoot(emptyTable, request(3, 'monster'), LOOT_CATALOG)).toEqual([]);

    const provider = createLootProvider(LOOT_TABLE_REGISTRY, LOOT_CATALOG);
    expect(provider(request(1, 'boss', 'normal', 'boss', 'no-such-table'))).toEqual([]);
    expect(groupGrants([{ itemId: 'gold', count: 1, source: 'monster' }, { itemId: 'gold', count: 2, source: 'clear' }])).toEqual({ monster: [{ itemId: 'gold', count: 1, source: 'monster' }], boss: [], clear: [{ itemId: 'gold', count: 2, source: 'clear' }] });
  });
});

describe('applyLoot · 掉落入包', () => {
  it('金币进 wallet、材料堆叠、装备每件一个新实例；目录里没有的 id 跳过并报告', () => {
    const bag = EquipmentBag.create(EQUIPMENT_REGISTRY, { characterLevel: 70 }, { gold: 100, materials: { mat_wuse: 5 } });
    const result = applyLoot(bag, [
      { itemId: GOLD_ITEM_ID, count: 250, source: 'clear' },
      { itemId: MATERIAL.wuse, count: 7, source: 'monster' },
      { itemId: 'acc_blue60_ring', count: 2, source: 'boss' },
      { itemId: 'wp_from_future_patch', count: 1, source: 'boss' },
      { itemId: GOLD_ITEM_ID, count: 0, source: 'clear' },
    ], EQUIPMENT_REGISTRY);
    expect(bag.wallet.gold).toBe(350);
    expect(bag.wallet.materials[MATERIAL.wuse]).toBe(12);
    expect(result).toMatchObject({ gold: 250, materials: { [MATERIAL.wuse]: 7 } });
    expect(result.items.map((item) => item.itemId)).toEqual(['acc_blue60_ring', 'acc_blue60_ring']);
    expect(new Set(result.items.map((item) => item.uid)).size).toBe(2);
    expect(result.skipped).toEqual([{ itemId: 'wp_from_future_patch', count: 1, reason: expect.stringContaining('没有这个 id') }]);
  });
});

/** 走完 mini 夹具本：1 号房 2 只怪 → 清房开门 → 走到右门 → 2 号房 1 只怪 → 清房即通关（与 dungeon-run.test 同一套驱动） */
function playMini(loot: LootProvider): LootGrant[] {
  const idle = { moveX: 0 as const, moveY: 0 as const, held: new Set<never>(), pressed: new Set<never>() };
  const run = makeRun(MINI_DUNGEON, { loot });
  run.start();
  run.step(DT, idle);
  for (const record of run.monsters) run.killEntity(record.entity.id);
  run.step(DT, idle);
  run.step(DT, idle);
  run.hero.pos.x = 1539;
  for (let i = 0; i < 20; i++) run.step(DT, { ...idle, moveX: 1 });
  run.step(DT, idle);
  for (const record of run.monsters) run.killEntity(record.entity.id);
  run.step(DT, idle);
  run.step(DT, idle);
  expect(run.phase).toBe('cleared');
  return [...(run.result?.loot ?? [])];
}

const text = (grants: readonly LootGrant[]): string[] => grants.map((grant) => `${grant.itemId}×${grant.count}`);

describe('接进副本框架（DungeonRun 的 LootProvider）', () => {
  it('mini 夹具本：3 只怪 + 通关 → gold×100 ×3 + gold×500；入包后金币 = 800', () => {
    const grants = playMini(createDefaultLootProvider());
    expect(text(grants)).toEqual(['gold×100', 'gold×100', 'gold×100', 'gold×500']);
    const bag = EquipmentBag.create(EQUIPMENT_REGISTRY, { characterLevel: 70 });
    expect(applyLoot(bag, grants, EQUIPMENT_REGISTRY).gold).toBe(800);
    expect(bag.wallet.gold).toBe(800);
  });

  it('同种子整本掉落可复现（副本自带的 rng）', () => {
    expect(text(playMini((req) => rollLoot(MINI_LOOT, req)))).toEqual(text(playMini((req) => rollLoot(MINI_LOOT, req))));
  });
});

/** 类型占位：确保 ItemDef / LootRoll 在类型层与规则层一致（防止目录形状悄悄改了） */
const _typeCheck: readonly ItemDef[] = LOOT_CATALOG;
const _rollCheck: LootRoll = TABLE.monster[0]!;
void _typeCheck;
void _rollCheck;
