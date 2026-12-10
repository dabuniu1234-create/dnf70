# 掉落接口（docs/api/loot.md）

> 副本框架（`src/sim/dungeon`）只在怪物死亡 / 通关时调用 `LootProvider`，不认识掉落表；掉落表与掷骰在 `src/sim/loot/loot-table.ts`（纯规则层）+ `src/data/loot/tables.ts`（数据）。
> 依据 `docs/design/70/dungeons.md` §1「主要掉落」；**掉率与数量全部是 ※ 设计值**（原版掉率未公开），集中在 `tables.ts`，改数值只改那里。

## 1. 接口

```ts
// src/sim/dungeon/schema.ts（副本框架已定义，这里只是实现）
interface LootRequest { dungeonId; lootTableId; difficulty: DungeonDifficulty; roomIndex; source: 'monster'|'boss'|'clear'; monsterId?; grade?: MonsterGrade; rng: Rng; tick }
interface LootGrant  { itemId: string; count: number; source: LootRequest['source'] }   // 金币：itemId = 'gold'
type LootProvider = (request: LootRequest) => LootGrant[];

// src/sim/loot/loot-table.ts
GOLD_ITEM_ID = 'gold'
interface LootEntry { kind: 'gold'|'material'|'equipment'; weight; itemId?; rarity?; slot?; count?: [min, max] }
interface LootRoll  { id; chance: 0..1; entries: LootEntry[] }          // 每条独立判定概率，命中后按权重抽一条
interface LootTable { id; name; source; difficulties: Partial<Record<DungeonDifficulty, { gold; rare }>>; namedRareMult; monster: LootRoll[]; boss: LootRoll[]; clear: LootRoll[] }
rollLoot(table, request, catalog = [])                        // 一个来源一次（一只怪 / 领主 / 通关）；随机全走 request.rng → 同种子同掉落
createLootProvider(tables: Map<string, LootTable>, catalog, fallback?)  // 按 lootTableId 查表；不认识的表不掉落
applyLoot(bag, grants, registry)                              // 入包：金币 → wallet.gold；材料 → wallet.materials 堆叠；装备 → bag.add（每件一个新实例）；目录里没有的 id → skipped
groupGrants(grants) / sourceOfGrade(grade) / poolOf(catalog, entry)

// src/data/loot/tables.ts
LOOT_TABLES / LOOT_TABLE_REGISTRY   // 'ghost-train' / 'pirates-train' / 'painful-village' / 'goblin-kingdom' / 'creeping-city' / 'mini'（测试夹具）
LOOT_CATALOG                        // 掉落用的物品目录 = 装备目录（不含材料）
createDefaultLootProvider()         // 游戏里用这个
```

## 2. 结算规则

- **来源**：怪死亡（`grade` ≠ boss）→ `monster` 组；领主死亡 → `boss` 组；通关翻牌 → `clear` 组。`noLoot` 的召唤物不调用（副本框架已处理）。
- **概率**：每条 `LootRoll` 独立判定 `chance`。难度乘数两个：`gold`（只乘金币数量）、`rare`（乘非金币条目的概率）；绿名 / 精英（`grade = 'named'`）再乘 `namedRareMult`；概率封顶 1。例：幽灵列车王者难度领主的蓝装 = 0.35 × 3.2 → 必掉。
- **数量**：`count: [min, max]` 闭区间取整；金币再乘难度 `gold` 倍率（四舍五入，至少 1）。
- **装备池**：`rarity`（白 / 蓝 / 紫 / 粉 / SS / 勇者 = 异界部位）+ 可选 `slot`，从 `LOOT_CATALOG` 等概率抽一件；池子为空则这条不出。
- **可复现**：调用顺序固定（每条掷骰先消耗一次随机判概率，命中才抽条目 / 数量 / 池），`rng` 来自副本的带种子随机。

## 3. 掉落表（※ 设计值；量级见 `tables.ts` 文件头）

| 表 | 怪物 | 领主 | 通关翻牌 | 难度乘数（普通 → 勇者） |
|---|---|---|---|---|
| `ghost-train` / `pirates-train` / `painful-village`（远古 / 普通本） | 金币 55% [180, 420]；无色 22%；白 5% / 蓝 2.5% / 紫 0.4% / 粉 0.06% / SS 0.012% | 金币 [2500, 4200]；无色；炉岩碳 60%；蓝 35% / 紫 12% / 粉 2% / SS 0.4% | 金币 [1200, 2000]；无色；矛盾 5%；蓝 25% / 紫 8% / 粉 1.2% / SS 0.2% | 金币 1 → 3；稀有 1 → 4.5 |
| `goblin-kingdom` / `creeping-city`（异界本） | 金币 50% [220, 480]；无色 25%；蓝 3% / 紫 0.5% / **勇者 0.15%** | 金币 [3000, 5000]；无色；矛盾 25%；蓝 40% / 紫 14% / **勇者 2.5%** / SS 0.5% | 金币 [1600, 2600]；无色；矛盾 12%；蓝 30% / 紫 10% / **勇者 3%** / SS 0.3% | 金币 1.2 → 3.5；稀有 1.2 → 5 |
| `mini`（`src/sim/dungeon/testing/fixtures.ts` 的夹具本） | 金币 100 | 金币 1000 | 金币 500 | 无 |

- 量级（普通难度一本，`tables.test.ts` 守护）：幽灵列车 ≈ 7,400 金币、蓝装 ≈ 0.9 件、紫装 ≈ 0.25 件、粉装 ≈ 0.05 件、SS ≈ 0.01 件；对照经济：60 级蓝装买价 1,200、修理 10 金币 / 点耐久、赋予红字 20 万。
- 绿名倍率 1.5（※）。各本「主要掉落」来源：dungeons.md §1（幽灵列车 / 海贼 / 真野猪待确认；哥布林王国 = 远古 2 套装 + 矛盾 + 金币；蠕动之城 = 异界套装）。

## 4. 接线

```ts
import { createDefaultLootProvider, LOOT_CATALOG } from '../data/loot';
import { applyLoot } from '../sim/loot';
const run = makeRun(dungeon, { loot: createDefaultLootProvider() });        // DungeonRunOptions.loot
// 结算：
const result = applyLoot(flow.bagFor(characterId), run.result.loot, EQUIPMENT_REGISTRY);   // → { gold, materials, items, skipped }
flow.save.flush();
```

- 新副本：在 `tables.ts` 加一张 `LootTable`（`ancientTable(...)` / `otherworldTable(...)` 可复用形态），副本数据的 `lootTableId` 填它的 id；`tables.test.ts` 会检查表 id、品级池、材料 id。
- 结算页目前用 `flow-data.rollDrops()` 的展示占位（不产生实例）；接 DungeonScene 时换成 `run.result.loot` + `applyLoot`。
- 材料进 `EquipmentBag.wallet.materials`（强化 / 增幅 / 分解读写的那张表），装备进背包实例。

## 5. 测试

`src/sim/loot/loot-table.test.ts`（6）：同种子复现、概率 / 数量 / 难度 / 绿名倍率、权重与装备池、入包、接进真实 `DungeonRun`（mini 夹具本）。
`src/data/loot/tables.test.ts`（4）：表完整性、每条掷骰合法、夹具表固定金币、幽灵列车量级抽样。
运行：`pnpm exec vitest run src/sim/loot src/data/loot`。
