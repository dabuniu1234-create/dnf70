# UI 流程 / HUD 接口（docs/api/ui.md）

> `src/ui/**`：DOM 覆盖层（标题 / 选角 / 城镇 / 战斗 HUD / 暂停 / 键盘设置 / 结算）、流程控制器、键位按角色存取、localStorage 适配器、样式。
> 分层硬规则：UI **不 import phaser**、不改规则状态；表现层场景通过 `flow.attach(SceneDriver)` 切场景、`flow.bindGame(GameHost)` 挂钩（`src/ui/layering.test.ts` 守护）。
> 键位规则层接口见 `docs/api/keybinds.md`；战斗接口见 `docs/api/combat.md`。

---

## 1. 文件地图

| 文件 | 职责 | 纯 TS（可在 node 测） |
|---|---|---|
| `flow.ts` | 流程控制器单例 `flow`：页面切换、进本 / 回城、暂停 / 键盘设置 / 结算、键位表缓存 | 否（碰 DOM） |
| `flow-data.ts` | 流程占位数据：场景键、NPC、进本条目、疲劳上限、评分 / 掉落 stub | 是 |
| `run-stats.ts` | 一次进本的统计（连击 / 击倒 / 伤害 / 用时），只订阅规则事件 | 是 |
| `keys.ts` | 键位显示薄封装：键帽 / 提示 / 技能槽角标 / 改键分组（全部来自 `src/sim/keybinds` + `ACTION_LABELS`） | 是 |
| `keybind-store.ts` | 键位按角色存取（`KeybindStore`）：rebind / reset / setSlots / 订阅，持久化经 `storage.ts` | 是（StorageLike 注入） |
| `inventory-data.ts` | 背包 / 装备栏视图：`buildInventoryView(bag)` / `itemViewOf` / `describeLayer`（属性 key → 中文）/ `createStarterBag`（演示配装）/ `equipFromBagSafely` / `unequipSafely` | 是 |
| `skill-window-data.ts` | 技能窗口视图：`buildSkillWindowData(characterId, slots, keybinds)`（技能栏预览 / 未放入的主动 / 被动）、`defaultSlotsFor`、`cooldownText` | 是 |
| `map-window-data.ts` | 状态窗口视图：`buildMapWindowData({ entries, current })`、`RoomState` | 是 |
| `storage.ts` | `StorageLike` / `MemoryStorage` / `browserStorage()` / `readJson` / `writeJson` | 是 |
| `overlay.ts` | 战斗 HUD `createHud(root, options)`：只读 `HudSnapshot` 画文字 / 条 / 槽 | 否 |
| `touch.ts` | 触屏虚拟键（粗指针设备显示）：方向 / 跳 / 攻 + 技能行（skill7–12 + command，键面 `touchSkillLabels`） | 否（`touchSkillLabel(s)` 纯函数） |
| `dom.ts` | `el / button / kbd / onKeydown（捕获）/ isConfirmKey / isEscapeKey / showFatal` | 否 |
| `screens/screen.ts` | 页面骨架 `mountScreen`（深色玻璃面板、限宽限高、入场动效、keydown 接管）+ `keyHintRow` | 否 |
| `screens/TitleScreen.ts` … `ResultScreen.ts` | 各页面：Title / Character / Town / Pause / Keybind / Result | 否 |
| `screens/InventoryScreen.ts` / `SkillWindowScreen.ts` / `MapWindowScreen.ts` | t13 面板：背包 / 装备栏（I）、技能窗口（K）、状态窗口 / 选图（M） | 否 |
| `style.css` | 深色玻璃 + 香槟金（仅菜单 / HUD）；响应式；`prefers-reduced-motion` | — |
| `panels.css` | t13 面板样式（`.inv-` / `.skillwin-` / `.mapwin-` / `.touch-skills`，独立前缀，不碰 HUD 皮肤；面板根规则用 `.screen-panel.xxx` 两级选择器，不依赖打包顺序） | — |

---

## 2. 流程状态机（`FlowScreen`）

```
boot ─► title ─► select ─► town ─► game ⇄ pause ⇄ keybinds
                      ▲        │       │       │
                      │        │       │       └─ 返回 → pause（场景保持暂停）
                      └────────┴───────┴── result（clear / failed / quit）─► 回城 town / 再来一次 game / 标题 menu
```

| 页面 | 触发 | DOM 页面 | Phaser 场景 |
|---|---|---|---|
| `title` | MenuScene `create()` → `flow.showTitle()` | TitleScreen（Enter / Space / 点击开始） | Menu（灰盒房间背景） |
| `select` | 标题「开始」 | CharacterScreen（三职业卡 + 角色名） | Menu |
| `town` | `enterTown` → `driver.start('Town', { characterId, characterName })` | TownScreen（角色 / 疏劳 / NPC dock / 选图） | Town（NPC 可点） |
| `game` | 城镇选图 → `driver.start('Game', GameLaunch)` | HUD（`createHud`） | Game（`flow.bindGame`） |
| `pause` | HUD 暂停按钮 / 规则步里 `pressed.has('pause')` → `session.requestPause()` | PauseScreen | Game 已 `scene.pause()` |
| `keybinds` | 暂停菜单「键盘设置」 | KeybindScreen | Game 仍暂停 |
| `result` | `run-stats` 的 onClear / onDeath，或暂停菜单「结束并结算」 | ResultScreen | Game 已暂停 |

- `flow.state`：`screen / characterId / characterName / fatigue / lastResult`（会话状态，不落盘；一期存档由 t14 接）。
- `flow.currentScreen`：试玩桥快照用（`window.__OHMYGAME_PLAYTEST__().snapshot().screen`）。
- 容器：`.flow-root`（`.flow-root[data-screen]`）挂在 `#ui-root`；页面切换先 `dispose` 旧页面再挂新页面。

---

## 3. 流程控制器（`flow`）

```ts
flow.attach(driver: SceneDriver)                 // 场景 create() 调用：{ start(key: 'Menu'|'Town'|'Game', data?) }
flow.showTitle() / flow.showTown()               // MenuScene / TownScene 在 create() 里调用
flow.openNpc(id)                                 // TownScene 点中 NPC 方块 → 打开该 NPC 对话
flow.bindGame(host: GameHost): GameSession       // GameScene 在 create() 里调用（见 §4）
flow.keybindsFor(characterId): Keybinds          // 某角色当前键位表（稳定引用；改键后换新引用）
flow.bagFor(characterId): EquipmentBag            // 某角色背包（一期内存 + 演示配装；t14 接存档后换 backing）
flow.openPanel(kind, { keyMode, current?, onTown? }) / closePanel() / togglePanel(kind, …)   // 背包 / 技能窗口 / 状态窗口（§6.1）
flow.currentPanel: PanelKind | null               // 当前开着的面板（null = 没开）
flow.state / flow.currentScreen
```

`keybindsFor()` 给三处同一份引用：各页面的键位提示（标题 / 城镇 / 暂停）、GameScene 的键盘分发（`pressCode(state, code, keybinds)`）、HUD 快照的 `keybinds`。HUD 与页面只在引用变化时重画文字，所以不要每次 new 一份。

---

## 4. 战斗挂钩：`bindGame()`

表现层（GameScene / 未来的副本场景）只做四件事：

```ts
const session = flow.bindGame({
  events: simEventBus,          // SimEventBus：run-stats 订阅 combat:hit / entity:died 判定通关 / 死亡
  heroId: hero.id,
  launch,                       // readGameLaunch(scene.settings.data)
  slots: hero.skills.slots,     // 场景当前技能栏（技能窗口预览；下标 0 普攻 … 13 指令）
  controls: { pause, resume, restart, toTown, toTitle },   // 流程调用：场景 pause / resume / restart / 切场景
});
session.setTick(world.tick)     // 每次 HUD 刷新：用时与连击间隔
session.requestPause()          // 规则步里看到 pause 动作按下时调用 → controls.pause() + 暂停菜单（面板开着时 = 先关面板）
session.requestPanel(kind)      // 规则步里看到 inventory / skillPanel / map 动作按下时调用 → 开 / 关对应 DOM 面板（战斗不暂停）
session.setRoom(index, rooms, objective?)   // 副本框架推进房间（小地图 / 目标文案 / 状态窗口刷新）
session.dispose()               // 场景 SHUTDOWN 时调用
```

`controls.resume()` 前应 `releaseAll(input)`（暂停期间收不到 keyup，避免粘键）。

暂停期间 Phaser 场景已 `pause()`，键盘事件由 DOM 页面在 `window` 捕获阶段接管（`onKeydown`），不会串到场景。

---

## 5. 战斗 HUD（`createHud(root, { showReadout, onPause? })`）

`Hud.update(snapshot)` 由表现层节流到 ~10Hz 调用；HUD 不持有游戏状态，所有名称 / 数值都来自快照：

| 字段 | 画在哪 | 来源 |
|---|---|---|
| `name / hp / maxHp / mp / maxMp` | 左上角色卡（HP 条 + 数值、MP 条） | 实体 |
| `fatigue?` | 左上疲劳条 | `flow.state.fatigue` / `MAX_FATIGUE` |
| `buffs?` `{ id, name, remainingTicks, durationTicks, stacks }[]` | 左上 buff 图标（首字 + 剩余时间 + 层数，≤3s 闪烁） | `entity.buffs.all()` + BUFF_REGISTRY |
| `stage?` `{ name, subtitle, objective }` | 顶部中央 | `session.launch` / `session.objective` |
| `boss?` `{ name, hp, maxHp }` | 顶部中央 Boss 血条 | 副本框架 |
| `map?` `{ rooms: ('done'|'current'|'next')[], index }` | 右上小地图 | `session.rooms` / `session.roomIndex` |
| `combo?` `{ count, idleTicks, windowTicks }` | 右侧中部连击数（≥2 且在窗口内才显示） | `session.stats` |
| `skills` `HudSkill[]` | 底部技能槽（按下标 0..SLOT_COUNT-1 对齐） | `hero.skills.slots` + SKILL_REGISTRY |
| `loadoutLine?` | 顶部中央目标下方一行（剑魂训练场：技能页 N/4 · 页名 · 武器） | `GameScene.loadoutState()` |
| `extraHints?` `KeyHint[]` | 追加在左下按键提示之后（剑魂：切页 / 选页、换武器、受身）；引用变化才重画 | `GameScene.swordmasterHints()` |
| `keybinds?` | 技能槽角标 / 左下按键提示 / 暂停键名 | `flow.keybindsFor(characterId)` |
| `x y z onGround fps tick extraLine?` | 右上调试读数（`showReadout` 调参开关） | 实体 / 循环 |

```ts
interface HudSkill { name; assigned?: boolean; cooldownTicks; cooldownMaxTicks; affordable }
```

- 技能槽按 **`SLOT_COUNT`（14）** 画满：0 普攻 · 1–6 快捷栏 1 · 7–12 快捷栏 2 · 13 指令，CSS 排成两行各 7 格（上行 栏 2 + Z，下行 X + 栏 1）；普攻 / 指令槽香槟金描边，空槽（`assigned: false`）变淡但角标照常显示键位。
- 角标 = `keyLabel(keybinds[SLOT_ACTIONS[i]][0])`（`keys.slotKeyLabel`），**不再用 `SLOT_KEYS` 常量**；改键后下一次刷新即生效。
- 冷却遮罩显示剩余秒（>10s 取整）；MP 不够且不在冷却 → `no-mp`。

### 5.1 训练场（剑魂）：切页 / 换武器 / 放技能

进法：标题 Enter → 选角（默认剑魂）确认 → 城镇按 **M** → 选「修炼道场」→ Enter。
剑魂在战斗场景里走 `createSwordmasterWorld`（`src/sim/skills/swordmaster`）：分段伤害、被动、武器变体、技能页都在规则层结算；其它角色仍是通用 `CombatWorld`。

| 操作 | 键 | 效果 |
|---|---|---|
| 普攻连段 | **X** 连按 | 里·鬼剑术 一→二→三→四式（第 4 式浮空），每式向前迈一小步 |
| 技能 | **A S D F G H**（快捷栏 1）· **Q W E R T Y**（快捷栏 2）· **Z**（指令槽） | 按当前技能页槽位施放；蓄力技（拔刀斩 F、破空拔刀斩 H）**按住**蓄力、松手释放 |
| 切技能页 | **Tab**（下一页，Shift+Tab 上一页）或 **1 / 2 / 3 / 4** 直接选页 | 4 页：基础页 / 觉醒页 / 二觉页 / 共通页；技能槽与 HUD 立即换页，冷却按技能各自保留 |
| 换武器 | **F1** 光剑 · **F2** 太刀 · **F3** 巨剑 · **F4** 短剑 · **F5** 钝器 | 当前页技能换成该武器的变体（如 短剑 猛龙断空斩 7 段、光剑 幻影剑舞 24 斩、钝器 流心：刺 眩晕）；切到不同种类武器触发疾影手 Buff |
| 受身 | **Space**（`recover` 动作，可改键） | 倒地时立即起身并获得起身无敌 |

- HUD 顶部中央显示「技能页 N/4 · 页名 · 武器」，左下多出「Tab 1–4 切页 / 选页」「F1–F5 换武器」「Space 受身」提示；左上 buff 图标能看到 破极兵刃 / 流心姿态 / 流心：狂 / 疾影手 / 斩铁式 等。
- 4 页技能一览（`SWORDMASTER_LOADOUTS`，第 7–13 格暂空）：
  - 基础页：上挑 · 三段斩 · 流心：刺 · 拔刀斩 · 幻影剑舞 · 破空拔刀斩
  - 觉醒页：流心 · 流心：狂 · 破军升龙击 · 猛龙断空斩 · 极·鬼剑术（暴风式）· 万剑归宗
  - 二觉页：流心：升 · 流心：跃 · 破军斩龙击 · 破极兵刃 · 极·神剑术（破空斩）· 极·神剑术（流星落）
  - 共通页：后跳（取消窗内按 X 接后跳斩）· 银光落刃 · 鬼斩 · 裂波斩 · 刀魂之卡赞 · 格挡
- 试玩桥 `snapshot().loadout = { id, index, count, name, weapon, weaponName }`（非剑魂为 `null`），可直接断言换页 / 换武器是否生效。
- 这些键不走动作 / 改键系统（Tab、数字、F 键固定），只在战斗画面且角色为剑魂时被场景接管；暂停 / 改键面板打开时场景已暂停，不会串键。

---

## 6. 页面骨架与各页

```ts
mountScreen({ parent, className?, panelClassName? }): ScreenMount   // .screen > .plate.screen-panel
  wrap / panel / stagger() / addCleanup(fn) / addKeyHandler(fn) / dispose()
keyHintRow(keys, label)                                            // 「键 + 说明」行（<kbd>）
```

- 面板 `max-width: calc(100vw - 24px)`、`max-height: calc(100vh - 24px)`，内容多时内部滚动，**绝不横向溢出**；`is-modal` 加暗色遮罩并接收点击。
- `addKeyHandler` 在 `window` 捕获阶段监听 keydown；页面只认 `event.code`。

| 页面 | Options（回调） | 键盘 |
|---|---|---|
| TitleScreen | `title kicker subtitle version keybinds? onStart` | Enter / Space 开始 |
| CharacterScreen | `initialId? initialName? onConfirm({ characterId, name }) onBack` | ← → 切职业、Enter 确认、Esc 返回 |
| TownScreen → `TownScreenHandle.openNpc(id)` | `player fatigue keybinds? onEnterDungeon(entry) onBackTitle` | `map` 动作的键（默认 M）开关选图、Esc 关弹层 / 返回标题、Enter 进入 |
| PauseScreen | `stageName stageSubtitle pauseKeys? onResume onKeybinds onRestart onFinish onTown onTitle` | `pause` 动作的键 / Esc / Enter 继续 |
| KeybindScreen | `characterId characterName store onBack` | 见 §7 |
| ResultScreen | `result: RunResult onTown onRetry onTitle` | Enter / Esc 回城 |

所有数值来自数据表与公开 API：地下城名称 / 等级 / 疲劳 / Boss 读 `src/data/dungeons`，职业卡读 `src/data/characters`，结算数字读 `RunStats` + `scoreRun()`；评分 / 掉落 / 通关击倒数为 ※ 占位（`flow-data.ts` 内注明来源与替换时机）。

### 6.1 面板：背包 / 装备栏（I）· 技能窗口（K）· 状态窗口 / 选图（M）

| 面板 | 动作（默认键） | 页面 | 数据 | 一期能做什么 |
|---|---|---|---|---|
| 背包 / 装备栏 | `inventory`（I） | `showInventoryScreen` → `.screen-panel.inv-panel` | `buildInventoryView(flow.bagFor(characterId))`：14 部位（`EQUIP_SLOTS` / `SLOT_LABELS`）、背包容器、金币 / 材料（`wallet`）、穿戴汇总（`loadoutResult().layer`）、套装件数与已激活阈值、散件气息 / 未实装特效文字 | 点物品看详情；「穿戴」= `equipFromBagSafely`（缺省部位第一个槽位，已有装备互换回背包）、「脱下」= `unequipSafely`；失败原因（等级不够）显示在卡片里 |
| 技能窗口 | `skillPanel`（K） | `showSkillWindowScreen` → `.skillwin-panel` | `buildSkillWindowData(characterId, slots, keybinds)`：技能栏 14 格预览（角标 = 当前键位）、未放入技能栏的主动技能（形态 / 冷却 / MP / 学习等级）、被动（剑魂带预设等级与实装状态） | 只读。战斗中 `slots` = 场景当前技能栏（`GameHost.slots`），城镇里 = `defaultSlotsFor(characterId)`；技能表未接入的角色（阿修罗）显示空态说明，不写假数据 |
| 状态窗口 / 选图 | `map`（M） | `showMapWindowScreen` → `.mapwin-panel` | `buildMapWindowData({ entries: listDungeonEntries(), current })`：当前地下城（房间进度 / 目标来自 session）+ 全部条目（当前高亮） | 进本中只能看 + 「回城」（`onTown`）；城镇里 M 仍是 TownScreen 自己的选图列表（能进本） |

- **战斗中不暂停**（DNF 口径）：面板是 `.screen.gamepanel` 非模态层，战斗画面继续跑；键盘动作由 GameScene 的规则步转发到 `session.requestPanel()`（和 `pause` 一样只认动作名，改键后跟着变）。再按一次开关键 = 关闭；面板开着时 Esc / 菜单键 = 先关面板（`openPause` 里判断），不进暂停菜单。
- **城镇里**（`keyMode: 'dom'`）：TownScreen 把 `inventory` / `skillPanel` 动作键和 dock 上的「背包」「技能」按钮接到 `flow.togglePanel(kind, { keyMode: 'dom' })`；面板自己监听开关键 / Esc，期间 TownScreen 通过 `overlayOpen()` 让出键盘（Esc 不会回标题）。流程切换页面（`show()`）会先 `closePanel()`。
- **背包存取**：`flow.bagFor(characterId)` 第一次调用时 `createStarterBag()`（blue60 预设穿在身上 + 几件数据表物品 + 材料 + 金币，全部 `※` 演示值），之后穿脱只改这份内存里的 `EquipmentBag`；t14 落地 `SaveData` 后换 backing，面板接口不变。穿脱后战斗实体的面板重算（`heroStatsFor` → 重新 spawn）由表现层 / 副本框架接，一期未接。
- **样式**：`panels.css`，前缀 `.inv-` / `.skillwin-` / `.mapwin-` / `.gamepanel` / `.touch-skills`；面板根规则写成 `.screen-panel.inv-panel` 等两级选择器（该文件可能先于 `style.css` 打包，不能靠顺序压过 `.screen-panel` 的 560px）；响应式 ≤ 900px 背包改单列、技能栏 7 格一行。
- **触屏**：`mountTouchControls(root, handlers, { labels, empty })` 在跳 / 攻上方加一行 7 个技能键（`TOUCH_SKILL_ACTIONS` = skill7–12 + command，与 HUD 上行同一批技能），键面 = `touchSkillLabels(slots, nameOf)` 给的技能名前 2 字，空槽变淡；表现层在 `mountTouch()` 里传入。

---

## 7. 键位：显示、改绑、存档

| 层 | 文件 | 要点 |
|---|---|---|
| 规则 | `src/sim/keybinds.ts`、`src/sim/input.ts` | `defaultKeybinds / rebind（冲突即交换）/ validate / normalize / keyLabel / ACTION_LABELS / DEFAULT_KEYMAP` |
| UI 纯逻辑 | `src/ui/keys.ts` | `actionKeys / actionKey / keybindsHave / slotKeyLabel(s) / KEYBIND_GROUPS / battleHints / titleHints`；转出 `keyLabel` |
| 存取 | `src/ui/keybind-store.ts` | `createKeybindStore({ storage: StorageLike \| null, defaultSlots? })`：`get / rebind / setSlots / resetKeybinds / subscribe`；落盘 key `dnf70.keybinds.v1`（`{ schemaVersion: 1, characters: { [id]: CharacterKeybindsSnapshot } }`） |
| 面板 | `src/ui/screens/KeybindScreen.ts` | 列全部动作（`KEYBIND_GROUPS` 恰好覆盖 ACTIONS）→ 点击 → 按下新键即 `store.rebind`；`swappedWith` 存在时提示「已与〈动作〉交换」；非法键码提示不能绑定；「恢复默认」= `resetKeybinds(characterId)` |

- **按角色存档**：键位表挂在角色 id 上，不进全局设置；读入一律经 `normalizeCharacterKeybinds`（`src/save`），坏档自动修正。
- **Esc 固定为「取消 / 返回」**：改键面板里不可绑定；其它页面里 Esc 也永远是返回 / 继续。
- `storage: null`（隐私模式 / iframe 禁用）时退回内存：本局可改键，重启回默认；写盘失败不抛异常。
- 存档任务（t14）落地完整 `SaveData` 后，把 `createKeybindStore` 的 backing 换成 `SaveData.characters[].keybinds` 即可，接口不变。

---

## 8. 存储适配器（`storage.ts`）

```ts
interface StorageLike { getItem; setItem; removeItem }
class MemoryStorage implements StorageLike          // 测试 / 注入
browserStorage(): StorageLike | null                // 探测 localStorage 可写；不可用返回 null
setBrowserStorage(storage | null)                   // 测试注入
readJson(storage, key): unknown / writeJson(storage, key, value): boolean   // 坏 JSON 当不存在、写失败返回 false
```

---

## 9. 样式与响应式约定（`style.css`）

- 主题变量在 `:root`：`--glass / --glass-strong / --glass-border / --glass-hi / --text / --muted / --gold(#d8bf8c)`；表面一律用黑 / 白 alpha 层，换任何背景自适应；`.plate` = 深色玻璃卡片（细描边 + 上 / 左 1px 高光 + 10px 模糊），按钮胶囊 `.btn / .btn-primary / .btn-ghost`。
- 只用于菜单 / HUD；战斗画面（Phaser 灰盒）不被大面积面板或模糊遮盖：HUD 只占边角与底边，次要信息进暂停菜单。
- 文本密集的 HUD / 菜单全在 DOM；`#ui-root` 不横向溢出：面板 `max-width: calc(100vw - 24px)`，技能栏 2 行 × 7 格（≈ 400px），≤ 480px 缩放 0.82；粗指针设备显示触屏虚拟键并把技能栏挪到顶部 HUD 下方（手机竖屏）或虚拟键之上。
- `prefers-reduced-motion` 关闭入场 / 闪烁 / 过渡动画。
- t13 面板（背包 / 技能窗口 / 状态窗口 / 触屏技能行）样式在 `panels.css`，独立前缀（`.inv-` / `.skillwin-` / `.mapwin-` / `.gamepanel` / `.touch-skills`），不改 HUD 皮肤相关规则；面板根规则用 `.screen-panel.xxx` 两级选择器（见 §6.1）。

---

## 10. 测试

`pnpm exec vitest run src/ui`：`flow-data.test.ts`（条目 / 读参 / 评分 / 掉落）、`run-stats.test.ts`、`keys.test.ts`（分组覆盖、角标跟随改键、提示读键位表）、`keybind-store.test.ts`（默认 / 交换 / 持久化 / 坏档 / 只读存储）、`inventory-data.test.ts`（属性文字 / 演示配装来自数据表 / 穿脱互换 / 套装阈值 / 等级不够）、`skill-window-data.test.ts`（三角色来源 / 角标跟键位 / 空态）、`map-window-data.test.ts`、`touch.test.ts`（技能虚拟键键面）、`layering.test.ts`（不 import phaser；纯模块不碰 DOM）。
表现层验证：OhMyGame `game_use` 或本机 Chrome 无头 CDP 真实按键冒烟 `node tools/ui-smoke.mjs <dist 地址> [截图目录]`（零依赖，Node ≥ 22 自带 fetch / WebSocket；Chrome 路径用 `CHROME_PATH` 覆盖；退出码 0 = 全过）：标题 → 选角 → 城镇（背包穿戴 / 脱下、技能窗口、NPC 对话、选图）→ 战斗（HUD / I·K·M 面板不暂停与 Esc 先关面板 / 普攻命中 / 连击 / 技能冷却）→ 暂停 → 键盘设置改键 → 继续 → 结算 → 回城 → 地下城 → 返回标题；900×600 一遍另含手机模拟（触屏技能行 7 键、键面与 HUD 上行一致）；每一步量 `#ui-root` 内所有元素矩形，两种视口各跑一遍并把截图存进截图目录；键盘设置面板额外断言「无需内部滚动即可看全」。前置：`pnpm build && pnpm exec vite preview --port 4173 --strictPort --host 127.0.0.1`，测完关掉服务。

---

## 11. 后续接线点

| 位置 | 要做 | 任务 |
|---|---|---|
| TownScreen NPC 对话 → 商店 / 强化 / 增幅 / 附魔面板 | 对接 `docs/api/equipment.md`（定稿后），从 NPC 对话进面板：凯丽 = `bag.enhance(uid, rng)`、克伦特 = `bag.amplify / assignRed / twist`、附魔 = `bag.enchant`；替换 `TOWN_NPCS[].blurb` 占位说明；面板骨架可直接复用 `.gamepanel` + 背包的物品选择 | t13（等 equipment.md） |
| `flow.bagFor` backing | 换成 `SaveData.characters[].bag`（`EquipmentBag.fromJSON`）；`keybind-store.ts` 换成 `SaveData.characters[].keybinds / slots`；`flow.state`（角色 / 疲劳 / 通关记录）落盘 | t14 |
| 穿脱 → 战斗面板 | 换装后用 `heroStatsFor(characterId, loadout)` 重新 spawn / 重建实体（表现层 / 副本框架） | t9 / t14 |
| `flow-data.ts` stub | `STUB_CLEAR_KILLS` / 评分 / 掉落 → 副本框架通关条件与真实掉落表（掉落进背包 = `bag.add`） | t9 / t14 |
| 技能窗口 | SP 加点 / 拖放进技能栏（`bag` 无关；走 `SkillRuntime.setSlot` + 存档 `slots`） | t14+ |
