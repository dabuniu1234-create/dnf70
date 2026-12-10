# 存档接口（docs/api/save.md）

> 对应 `docs/design/70/main-design.md` §7（必须持久化的数据清单 / 写入时机 / 迁移原则）。t19（2026-12-10）落地。
> 分层：`src/save/**` 纯规则层（结构 / 校验 / 修补 / 迁移 / 与游戏模型互转，不碰浏览器 API，`purity.test.ts` 守护）；
> `src/ui/storage.ts` 是唯一读写持久化存储的地方（loadSave / writeSave / clearSave + 内存主档 SaveStore）。
> 玩家可见的结果：**背包 / 装备 / 金币 / 材料 / 键位 / 技能槽 / 疲劳 / 通关记录退出重进不丢**（已接进 `src/ui/flow.ts`，见 §4）。

## 1. 存档结构（SaveData v1）

```ts
interface SaveDataV1 {
  schemaVersion: 1;
  characters: CharacterSave[];   // 每角色一条（剑魂 / 狂战士 / 阿修罗），按 id 查
  items: ItemInstance[];          // 全局物品实例表（强化 / 增幅 / 红字 / 附魔 / 耐久全在实例上）；角色只存 uid
  settings: { volume: number; quality: 'low'|'medium'|'high'; showDamage: boolean };
  meta: { createdAt; lastSavedAt; playTimeSeconds; legacyKeybindsImported?: boolean };
  _legacy?: Record<string, unknown>;   // 迁移时无法映射的字段原样保留
}
interface CharacterSave {
  id: string; name: string;
  level: number; exp: number; sp: number; tp: number;
  stats: SavedStats;              // 面板快照 {str,int,vit,spr,hp,mp,physAtk,magAtk,independent,pCrit,mCrit}（重进后按装备重算校验）
  skillLevels: Record<string, number>;
  equipment: Partial<Record<EquipSlot, string>>;   // 13 个部位 → 实例 uid
  inventory: string[];            // 背包实例 uid（顺序 = 背包格顺序）
  gold: number; materials: Record<string, number>;
  dungeonRecords: Record<string, { clearCount; bestTimeTicks; difficultiesCleared: DungeonDifficulty[] }>;
  fatigue: number;                // ※ 一期扩展：疲劳按角色存
  slots: (string | null)[];       // 14 格技能槽
  keybinds: Keybinds;             // 按角色保存（main-design §2.12）
  nextUid: number;                // 该角色背包的实例 uid 序列（防重进后撞号）
}
```

| main-design §7.1 | 落点 | 备注 |
|---|---|---|
| 2.1 level / exp | `characters[].level / exp` | 一期固定 70 / 0，等级系统落地后由角色模块写 |
| 2.2 stats | `characters[].stats` + `statsFromPanel()` / `reconcileStats()` | 快照只做校验：读档后用装备重算，不一致以重算为准 |
| 2.3 sp / tp、2.4 skillLevels | `characters[].sp / tp / skillLevels` | 一期预设（sp/tp = 0） |
| 2.5 equipment、2.6 inventory、#3 items | `equipment` / `inventory` / `items[]` | `EquipmentBag` 的 BagState 与之互转（§2 serialize） |
| 2.7 warehouse | 未做（一期无仓库页） | 实例表支持孤儿实例（没被任何角色引用的保留在 items 里） |
| 2.8 gold、2.9 materials | `characters[].gold / materials` | = `EquipmentBag.wallet` |
| 2.10 dungeonRecords | `characters[].dungeonRecords` | `recordDungeonAttempt()` |
| 2.11 slots、2.12 keybinds | `characters[].slots / keybinds` | `keybind-store.ts` 的 backing 直接读写这里 |
| 4 settings、5 meta | `settings` / `meta` | |

## 2. 规则层 API（`src/save/**`，统一出口 `src/save/index.ts`）

| 函数 | 作用 |
|---|---|
| `validateSaveData(unknown)` | **结构校验，不修补**：`{ ok: true, data }` 或 `{ ok: false, reason, errors }`（引用完整性、uid / 角色 id 重复、键位合法性、技能槽长度…） |
| `normalizeSaveData(raw)` | **读档修补，永不抛错**：不是 v1 对象返回 null；否则逐字段补默认、删悬空引用、同一实例只保留先出现的那处引用、孤儿实例归还第一个角色背包、`nextUid` 抬到前缀最大序号 + 1、未知字段进 `_legacy`；返回 `{ data, warnings }`。注册表里查不到 itemId 的实例**保留不删** |
| `detectSaveVersion(raw)` | 数字 `schemaVersion`；旧键位档（`characters` 是 Record、没有 `items`）= 0；认不出 = null |
| `MIGRATIONS` / `migrateV0ToV1` | vN → vN+1 纯函数表（键 = 起始版本）。现在只有 v0（旧键位档）→ v1 |
| `migrateSave(rawText, hooks?)` | 原档文本 → 当前版本：`{ ok: true, data, fromVersion, migrated, warnings }` 或 `{ ok: false, reason, fromVersion, overwriteAllowed }`。只升不降；`hooks.backup(rawText)` 返回 false = 迁移前备份失败 → 中止；迁移抛错 / 高于当前版本 → `overwriteAllowed: false`；`hooks.migrations` 可注入自定义链（单测用） |
| `importLegacyKeybinds(data, legacyRaw)` | 把旧键位档并进一份已有存档（只导一次：`meta.legacyKeybindsImported`） |
| `toSaveData({ characters, settings?, meta?, legacy? })` | 角色进度 + BagState → SaveData（实例表 = 各角色「身上装备 + 背包物品」去重；可选字段去掉 undefined，与 JSON 往返同形）。`toSaveDataDetailed` 另返回被丢弃的重复 uid |
| `bagStateFromSave(data, id)` / `bagFromSave(data, id, registry, deps?)` | SaveData → `BagState` / `EquipmentBag`（uid 前缀 `bag_<角色 id>`，新增实例不撞号） |
| `characterProgressFromSave(data, id)` / `characterRuntimeFromSave(data, id)` | 角色进度（不含背包）/ 完整运行时形状 |
| `createNewSaveData(specs, now, settings?)` | 新档：每个 spec 一条角色（缺省 70 级、满疲劳、默认键位；可给初始背包 / 技能槽 / 面板快照） |
| `upsertCharacter(data, runtime)` | 把一个角色的最新进度写回存档（原位替换；实例表增删，别的角色的实例与孤儿保留） |
| `recordDungeonAttempt(record, { difficulty, ticks, cleared })` | 通关 → clearCount +1 / 最快用时 / 难度档；失败或退出不改记录 |
| `spendFatigue(fatigue, cost)` | 扣疲劳，不低于 0 |
| `statsFromPanel(panel)` / `reconcileStats(saved, recomputed)` | 面板 → 快照；读档校验（容差：相对 2% 或绝对 1），以重算为准 |
| `defaultCharacterKeybinds(id, slots?)` / `normalizeCharacterKeybinds(raw)` | 键位快照（不变，见 docs/api/keybinds.md §4） |
| `SAVE_SCHEMA_VERSION` / `SAVE_STORAGE_KEY` / `SAVE_BACKUP_KEY` | `1` / `dnf70.save.v1` / `dnf70.save.backup` |

规则层模块：`schema.ts`（结构 + 校验 + 快照）、`normalize.ts`（修补）、`migrations.ts`（迁移链）、`serialize.ts`（互转 / 记录）。

## 3. 适配器 API（`src/ui/storage.ts`）

| 函数 / 类 | 作用 |
|---|---|
| `browserStorage()` / `setBrowserStorage()` / `MemoryStorage` / `StorageLike` | 持久化存储探测（隐私模式 / iframe 禁用 → null）、注入、内存实现 |
| `loadSave(storage?, { legacyKeybindsKey?, now? })` | 读档，永不抛错：`{ status: 'loaded' \| 'empty' \| 'corrupt' \| 'newer-version' \| 'unavailable', data, reason?, fromVersion, migrated, repaired, recoveredFromBackup, importedLegacyKeybinds }` |
| `writeSave(data, storage?, now?)` | 写档：① `validateSaveData` 不过不写；② 现有主档**原文先进备份 key**（备份失败 → 不写）；③ 现有主档损坏 → 原文隔离到 `dnf70.save.corrupt`（好备份不动）；来自更新版本 → 拒绝覆盖；④ 写主档（失败 → 原档不变）。返回 `{ ok, reason?, backupWritten, data }` |
| `clearSave(storage?)` | 删主档 / 备份 / 隔离档（旧键位档不动） |
| `SaveStore`（`new SaveStore({ storage?, registry, bagDeps?, newCharacter?, defaultSlots?, legacyKeybindsKey?, now? })`） | 内存主档，流程层唯一入口：`data` / `load` / `persistent` / `isDirty`；`bagFor(id)`、`ensureCharacter(id, name?)`、`progressOf(id)`、`patch(id, changes)`、`getKeybinds / setKeybinds`（= `KeybindBacking`：`get / set`）、`subscribe`、`setFatigue`、`recordDungeonRun`、`patchSettings`、`markDirty`、`sync`、`flush`、`flushIfDirty`、`startNewGame` |

`loadSave` 的流程：主档 → `migrateSave`（迁移前备份原档）→ 成功即用；主档不可用时，来自更新版本 → `newer-version`（原档不动），损坏 → 试备份档（成功 = `recoveredFromBackup: true`），都不行 → `corrupt`（**不会当成空档覆盖**）。主档不存在 → 看旧键位档（`dnf70.keybinds.v2`）：有就 v0 → v1 迁移 + 备份旧档原文 + 写新主档（`importedLegacyKeybinds`），没有 → `empty`。

存储 key：`dnf70.save.v1`（主档，随 schemaVersion 换 key，旧档保留）、`dnf70.save.backup`（上一份主档原文）、`dnf70.save.corrupt`（损坏主档原文隔离）、`dnf70.keybinds.v2`（旧键位档；接了 backing 后不再写入，首次启动并入主档）。

## 4. 已接入流程层（`src/ui/flow.ts`，2026-12-10，COORDINATION 已登记）

| 时机 | 做了什么 |
|---|---|
| 启动 | `flow.save`（`SaveStore`）：`loadSave` → 主档；`flow.saveNotice`（null = 正常）给出「存档损坏 / 来自更新版本 / 浏览器禁用存储」的文字 |
| 新角色 | `flow.bagFor(id)` 第一次取用时：`ensureCharacter` 建角色记录 + 演示配装（`createStarterBag`）作为初始装备 → 立即可存 |
| 背包 / 装备 / 金币 / 材料 | 各面板（背包、NPC 对话、增幅炉）直接改 `flow.bagFor(id)` 的 `EquipmentBag`；`SaveStore.flush()` 把它同步回存档 |
| 键位 / 技能槽 | `createKeybindStore({ backing: flow.save })`：改键 / 摆槽直接进 `characters[].keybinds / slots`（旧 key 不再写） |
| 疲劳 | 进本扣疲劳 → `setFatigue` + `flush`；选角进城镇时从存档读回该角色疲劳 |
| 通关记录 | 结算时 `recordDungeonRun`（训练场不计；难度暂记 `normal`，`GameLaunch` 还没有难度字段） |
| 写盘时机 | 切页（`setScreen`）、关面板（`closePanel`）、进本、结算；兜底：每 3 秒 + `pagehide` / `visibilitychange`（`attach()` 时启动） |
| 损坏 / 新版本档 | `SaveStore.persistent = false`：本局照常玩（内存主档），**不覆盖坏档 / 新档** |

## 5. 接线清单（给 lead / 后续成员，按优先级）

1. **标题页提示**：`TitleScreen` 显示 `flow.saveNotice`（非 null 时）；玩家确认后调 `flow.save.startNewGame()`（清盘并新建）→ 再刷新提示。目前只有 `console` 可查、没有可见入口。
2. **设置页**：音量 / 画质 / 飘字开关 → `flow.save.patchSettings({ volume, quality, showDamage })`；读 `flow.save.data.settings`。
3. **等级 / 经验 / SP·TP / 面板快照**（角色系统落地时）：战斗 / 结算里 `flow.save.patch(id, { level, exp, sp, tp, stats: statsFromPanel(panel), skillLevels })`；读档后用 `reconcileStats(saved, statsFromPanel(heroStatsFor(...)))` 校验，以重算为准。
4. **副本结算的真实掉落**：`DungeonScene` 接入后 `makeRun(dungeon, { loot: createDefaultLootProvider() })`；结算 `applyLoot(flow.bagFor(characterId), result.loot, EQUIPMENT_REGISTRY)` → `flow.save.flush()`。`flow-data.rollDrops()` 是展示用的占位（不产生实例），接入真实掉落后替换。`GameLaunch` 加 `difficulty` 字段后，把 `recordDungeonRun` 里的 `'normal'` 换成真实难度。
5. **背包面板文案**：`InventoryScreen` 头部仍写「一期无存档，背包为演示配装」，改掉。
6. **旧键位档清理**：确认所有调用方都用 backing 后，可以不再读 `dnf70.keybinds.v2`（现在只在首次启动并入时读）。

## 6. 测试

`src/save/save.test.ts`（16）：校验 / 修补 / 迁移 / 旧键位档并入 / 序列化往返 / `upsertCharacter` / 通关记录 / 面板快照。
`src/ui/storage.test.ts`（12）：写入顺序、备份失败与写失败不覆盖、损坏隔离、新版本拒绝、从备份恢复、旧键位档只导一次、`SaveStore` 往返、键位 backing、损坏不覆盖 + 重开、存储不可用。
运行：`pnpm exec vitest run src/save src/ui/storage.test.ts src/ui/keybind-store.test.ts src/sim/purity.test.ts`。
