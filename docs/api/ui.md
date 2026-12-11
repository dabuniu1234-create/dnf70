# UI 流程 / HUD 接口（docs/api/ui.md）

> `src/ui/**`：DOM 覆盖层（标题 / 选角 / 城镇 / 战斗 HUD / 暂停 / 键盘设置 / 结算 / NPC 对话）、流程控制器、键位按角色存取、localStorage 适配器、样式。
> 分层硬规则：UI **不 import phaser**、不改规则状态；表现层场景通过 `flow.attach(SceneDriver)` 切场景、`flow.bindGame(GameHost)` 挂钩（`src/ui/layering.test.ts` 守护）。
> 键位规则层接口见 `docs/api/keybinds.md`；战斗接口见 `docs/api/combat.md`；NPC 对话系统见 §12。

---

## 1. 文件地图

| 文件 | 职责 | 纯 TS（可在 node 测） |
|---|---|---|
| `flow.ts` | 流程控制器单例 `flow`：页面切换、进本 / 回城、暂停 / 键盘设置 / 结算、键位表缓存、城镇随机 `seedRng` | 否（碰 DOM） |
| `flow-data.ts` | 流程占位数据：场景键、NPC（含站街台词 `barks`）、进本条目、疲劳上限、评分 / 掉落 stub | 是 |
| `run-stats.ts` | 一次进本的统计（连击 / 击倒 / 伤害 / 用时），只订阅规则事件 | 是 |
| `keys.ts` | 键位显示薄封装：键帽 / 提示 / 技能槽角标 / 改键分组（全部来自 `src/sim/keybinds` + `ACTION_LABELS`） | 是 |
| `keybind-store.ts` | 键位按角色存取（`KeybindStore`）：rebind / reset / setSlots / 订阅，持久化经 `storage.ts` | 是（StorageLike 注入） |
| `inventory-data.ts` | 背包 / 装备栏视图：`buildInventoryView(bag)` / `itemViewOf` / `describeLayer`（属性 key → 中文）/ `createStarterBag`（演示配装）/ `equipFromBagSafely` / `unequipSafely` | 是 |
| `npc-dialog-data.ts` | NPC 对话纯数据层（§12）：`NPC_ACTION_FOR_KIND`（选项 kind → 动作）/ `listSellable` `listAmplifiable` `listAssignRed` `listEnchantable` / `groupShopEquipment` / `repairPolicyFor` `previewRepair` / `applyTradeResult`（交易写回）/ `amplifyOutcomeText`（强化 / 扭曲红字相关函数已删） | 是 |
| `skill-window-data.ts` | 技能窗口视图：`buildSkillWindowData(characterId, slots, keybinds)`（技能栏预览 / 未放入的主动 / 被动）、`defaultSlotsFor`、`cooldownText` | 是 |
| `map-window-data.ts` | 状态窗口视图：`buildMapWindowData({ entries, current })`、`RoomState` | 是 |
| `storage.ts` | `StorageLike` / `MemoryStorage` / `browserStorage()` / `readJson` / `writeJson` | 是 |
| `overlay.ts` | 战斗 HUD `createHud(root, options)`：只读 `HudSnapshot` 画文字 / 条 / 槽 | 否 |
| `touch.ts` | 触屏虚拟键（粗指针设备显示）：方向 / 跳 / 攻 + 技能行（skill7–12 + command，键面 `touchSkillLabels`） | 否（`touchSkillLabel(s)` 纯函数） |
| `dom.ts` | `el / button / kbd / onKeydown（捕获）/ isConfirmKey / isEscapeKey / showFatal` | 否 |
| `screens/screen.ts` | 页面骨架 `mountScreen`（深色玻璃面板、限宽限高、入场动效、keydown 接管）+ `keyHintRow` | 否 |
| `screens/TitleScreen.ts` … `ResultScreen.ts` | 各页面：Title / Character / Town / Pause / Keybind / Result | 否 |
| `screens/InventoryScreen.ts` / `SkillWindowScreen.ts` / `MapWindowScreen.ts` / `WeaponCodexScreen.ts` | t13 面板：背包 / 装备栏（I）、技能窗口（K）、状态窗口 / 选图（M）、武器图鉴（J） | 否 |
| `codex-icon-bridge.ts` | 武器图鉴图标桥：`weaponIconURL(entry, 64 \| 128)`、`onWeaponIconRendererReady(listener)`、`registerWeaponIconRenderer(fn)`、`loadWeaponIconRenderer()`——用 `import.meta.glob` 惰性加载 `src/phaser/pixel/weapon-icon.ts` 的 `weaponIconDataURL`，未就绪 / 渲染失败时回占位（`placeholderWeaponIconURL`：纯色方块 + 名称首字） | 否（占位要画 canvas） |
| `screens/NpcDialogScreen.ts` | NPC 对话框（§12）：选项列表 + 出售 / 购买 / 增幅（选装备 → 增幅炉）/ 赋予红字 / 分解 / 修理 / 附魔面板，`.dialog-panel.npcdlg-panel` | 否 |
| `screens/AmplifyFurnaceScreen.ts` | 克伦特增幅炉（§12.6）：CSS 炉子 + 成功率大字 + 费用 / 期望材料 + 升温 / 金光 / 熄灭动效 + 自动增幅到 +N，`.screen-panel.amplf-panel[data-state]` | 否 |
| `style.css` | 深色玻璃 + 香槟金（仅菜单 / HUD）；响应式；`prefers-reduced-motion` | — |
| `panels.css` | t13 面板样式（`.inv-` / `.skillwin-` / `.mapwin-` / `.npcdlg-` / `.touch-skills`，独立前缀，不碰 HUD 皮肤；面板根规则用 `.screen-panel.xxx` 两级选择器，不依赖打包顺序） | — |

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
| `town` | `enterTown` → `driver.start('Town', { characterId, characterName })` | TownScreen（角色 / 疲劳 / 快捷图标 / 选图 / NPC 对话） | Town（NPC 可点、站街气泡） |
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
flow.openNpcDialog(id)                           // TownScene Space 走近 NPC / 点击 NPC → 打开该 NPC 对话（§12）；期间 flow.isTownModalOpen = true
flow.bindGame(host: GameHost): GameSession       // GameScene 在 create() 里调用（见 §4）
flow.keybindsFor(characterId): Keybinds          // 某角色当前键位表（稳定引用；改键后换新引用）
flow.bagFor(characterId): EquipmentBag            // 某角色背包（一期内存 + 演示配装；t14 接存档后换 backing）
flow.seedRng(seed)                               // 重置城镇随机（NPC 增幅用；TownScene 的试玩桥 setSeed 转到这里）
flow.openPanel(kind, { keyMode, current?, onTown? }) / closePanel() / togglePanel(kind, …)   // 背包 / 技能窗口 / 状态窗口 / 武器图鉴（§6.1）
flow.currentPanel: PanelKind | null               // 当前开着的面板（null = 没开）
flow.state / flow.currentScreen
```

`keybindsFor()` 给三处同一份引用：各页面的键位提示（标题 / 城镇 / 暂停）、GameScene 的键盘分发（`pressCode(state, code, keybinds)`）、HUD 快照的 `keybinds`。HUD 与页面只在引用变化才重画文字，所以不要每次 new 一份。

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
session.requestPanel(kind)      // 规则步里看到 inventory / skillPanel / map / codex 动作按下时调用 → 开 / 关对应 DOM 面板（战斗不暂停）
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
| TownScreen → `TownScreenHandle.openNpcDialog(id)` | `player fatigue keybinds? bag rng onEnterDungeon(entry) onBackTitle onOpenInventory? onOpenSkillWindow?` | `map` 动作的键（默认 M）开关选图、Esc 关弹层 / 返回标题、Enter 进入；NPC 对话开着时键盘全交给 NpcDialogScreen |
| PauseScreen | `stageName stageSubtitle pauseKeys? onResume onKeybinds onRestart onFinish onTown onTitle` | `pause` 动作的键 / Esc / Enter 继续 |
| KeybindScreen | `characterId characterName store onBack` | 见 §7 |
| ResultScreen | `result: RunResult onTown onRetry onTitle` | Enter / Esc 回城 |
| NpcDialogScreen（§12） | `npc dialogue bag rng nextShopUid onClose onOpenSkillWindow? onEnterTraining?` | ↑↓ / 数字 / Enter / Esc（见 §12） |

所有数值来自数据表与公开 API：地下城名称 / 等级 / 疲劳 / Boss 读 `src/data/dungeons`，职业卡读 `src/data/characters`，NPC 选项读 `src/data/npcs`，结算数字读 `RunStats` + `scoreRun()`；评分 / 掉落 / 通关击倒数为 ※ 占位（`flow-data.ts` 内注明来源与替换时机）。

### 6.1 面板：背包 / 装备栏（I）· 技能窗口（K）· 状态窗口 / 选图（M）· 武器图鉴（J）

| 面板 | 动作（默认键） | 页面 | 数据 | 一期能做什么 |
|---|---|---|---|---|
| 背包 / 装备栏 | `inventory`（I） | `showInventoryScreen` → `.screen-panel.inv-panel` | `buildInventoryView(flow.bagFor(characterId))`：14 部位（`EQUIP_SLOTS` / `SLOT_LABELS`）、背包容器、金币 / 材料（`wallet`）、穿戴汇总（`loadoutResult().layer`）、套装件数与已激活阈值、散件气息 / 未实装特效文字 | 点物品看详情；「穿戴」= `equipFromBagSafely`（缺省部位第一个槽位，已有装备互换回背包）、「脱下」= `unequipSafely`；失败原因（等级不够）显示在卡片里 |
| 技能窗口 | `skillPanel`（K） | `showSkillWindowScreen` → `.skillwin-panel` | `buildSkillWindowData(characterId, slots, keybinds)`：技能栏 14 格预览（角标 = 当前键位）、未放入技能栏的主动技能（形态 / 冷却 / MP / 学习等级）、被动（剑魂带预设等级与实装状态） | 只读。战斗中 `slots` = 场景当前技能栏（`GameHost.slots`），城镇里 = `defaultSlotsFor(characterId)`；技能表未接入的角色（阿修罗）显示空态说明，不写假数据 |
| 状态窗口 / 选图 | `map`（M） | `showMapWindowScreen` → `.mapwin-panel` | `buildMapWindowData({ entries: listDungeonEntries(), current })`：当前地下城（房间进度 / 目标来自 session）+ 全部条目（当前高亮） | 进本中只能看 + 「回城」（`onTown`）；城镇里 M 仍是 TownScreen 自己的选图列表（能进本） |
| 武器图鉴 | `codex`（J） | `showWeaponCodexScreen` → `.screen-panel.codex-panel` | `src/data/equipment/codex.ts`：`WEAPON_CODEX_TABS`（太刀 / 光剑 / 巨剑 / 短剑 / 钝器）、`codexByType(type)`、`WEAPON_CODEX_STUB`（占位角标）；数值口径 = `docs/design/70/weapons-55-70.md`，契约 = `docs/design/weapon-codex-contract.md` | 只读。顶部 5 页签（点击 / ← → / Q E），左列表（64×64 图标 + 名称 + 等级，品级色边框，↑ ↓ 选），右详情（128×128 大图 / 名称 / 等级·类型·品级 / 物攻·魔攻·属性攻击 / 特殊属性高亮框 / 附加属性 / 外观 / 来源与置信度）。某类型无数据 = 「暂无收录」。图标经 `codex-icon-bridge`（绘制模块未落地时占位，落地后自动重画） |

- **战斗中不暂停**（DNF 口径）：面板是 `.screen.gamepanel` 非模态层，战斗画面继续跑；键盘动作由 GameScene 的规则步转发到 `session.requestPanel()`（和 `pause` 一样只认动作名，改键后跟着变）。再按一次开关键 = 关闭；面板开着时 Esc / 菜单键 = 先关面板（`openPause` 里判断），不进暂停菜单。
- **城镇里**（`keyMode: 'dom'`）：TownScreen 把 `inventory` / `skillPanel` / `codex` 动作键和右上角快捷图标里的「背包」「技能」「图鉴」按钮接到 `flow.togglePanel(kind, { keyMode: 'dom' })`；面板自己监听开关键 / Esc，期间 TownScreen 通过 `overlayOpen()` 让出键盘（Esc 不会回标题）。流程切换页面（`show()`）会先 `closePanel()`。
- **武器图鉴的导航键**：← → / Q E 切页签、↑ ↓ 选武器，两种 keyMode 都由面板自己监听；某键若在当前角色键位表里绑了动作（例如把方向键改成移动），面板不抢、交给游戏（`actionForCode(keybinds, code)` 判断）。
- **背包存取**：`flow.bagFor(characterId)` 第一次调用时 `createStarterBag()`（blue60 预设穿在身上 + 几件数据表物品 + 材料 + 金币，全部 `※` 演示值），之后穿脱只改这份内存里的 `EquipmentBag`；t14 落地 `SaveData` 后换 backing，面板接口不变。穿脱后战斗实体的面板重算（`heroStatsFor` → 重新 spawn）由表现层 / 副本框架接，一期未接。
- **样式**：`panels.css`，前缀 `.inv-` / `.skillwin-` / `.mapwin-` / `.codex-` / `.gamepanel` / `.touch-skills`；面板根规则写成 `.screen-panel.inv-panel` 等两级选择器（该文件可能先于 `style.css` 打包，不能靠顺序压过 `.screen-panel` 的 560px）；响应式 ≤ 900px 背包改单列、技能栏 7 格一行；≤ 760px 图鉴改单列（列表限高内部滚动）。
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
- t13 面板（背包 / 技能窗口 / 状态窗口 / 触屏技能行 / NPC 对话框）样式在 `panels.css`，独立前缀（`.inv-` / `.skillwin-` / `.mapwin-` / `.npcdlg-` / `.gamepanel` / `.touch-skills`），不改 HUD 皮肤相关规则；面板根规则用 `.screen-panel.xxx` 两级选择器（见 §6.1）。

---

## 10. 测试

`pnpm exec vitest run src/ui`：`flow-data.test.ts`（条目 / 读参 / 评分 / 掉落）、`run-stats.test.ts`、`keys.test.ts`（分组覆盖、角标跟随改键、提示读键位表）、`keybind-store.test.ts`（默认 / 交换 / 持久化 / 坏档 / 只读存储）、`inventory-data.test.ts`（属性文字 / 演示配装来自数据表 / 穿脱互换 / 套装阈值 / 等级不够）、`npc-dialog-data.test.ts`（§12：kind → 动作映射完整、8 NPC 每个 kind 都有处理器、列表筛选与规则层一致、修理策略按 NPC、交易写回、增幅结果文案）、`skill-window-data.test.ts`（三角色来源 / 角标跟键位 / 空态）、`map-window-data.test.ts`、`touch.test.ts`（技能虚拟键键面）、`layering.test.ts`（不 import phaser；纯模块不碰 DOM）。
表现层验证：OhMyGame `game_use` 或本机 Chrome 无头 CDP 真实按键冒烟 `node tools/ui-smoke.mjs <dist 地址> [截图目录]`（零依赖，Node ≥ 22 自带 fetch / WebSocket；Chrome 路径用 `CHROME_PATH` 覆盖；退出码 0 = 全过）：标题 → 选角 → 城镇（背包穿戴 / 脱下、技能窗口、NPC 对话、选图）→ 战斗（HUD / I·K·M 面板不暂停与 Esc 先关面板 / 普攻命中 / 连击 / 技能冷却）→ 暂停 → 键盘设置改键 → 继续 → 结算 → 回城 → 地下城 → 返回标题；900×600 一遍另含手机模拟（触屏技能行 7 键、键面与 HUD 上行一致）；每一步量 `#ui-root` 内所有元素矩形，两种视口各跑一遍并把截图存进截图目录；键盘设置面板额外断言「无需内部滚动即可看全」。前置：`pnpm build && pnpm exec vite preview --port 4173 --strictPort --host 127.0.0.1`，测完关掉服务。
NPC 对话专用：`node tools/npc-shots.mjs <dist 地址> [截图目录]`（§12.5，同一套 CDP 做法）。

---

## 11. 后续接线点

| 位置 | 要做 | 任务 |
|---|---|---|
| NPC 对话 → 商店 / 材料商店 | `shop`（赛丽亚消耗品、罗莉安附魔卡片）与 `materials`（格兰蒂斯）一期是「即将开放」占位（§12.4）；消耗品 / 材料数据表落地后在 NpcDialogScreen 的 `placeholder-*` 分支接真面板 | 数据就绪后 |
| `flow.bagFor` backing | 换成 `SaveData.characters[].bag`（`EquipmentBag.fromJSON`）；`keybind-store.ts` 换成 `SaveData.characters[].keybinds / slots`；`flow.state`（角色 / 疲劳 / 通关记录）落盘 | t14 |
| 穿脱 → 战斗面板 | 换装后用 `heroStatsFor(characterId, loadout)` 重新 spawn / 重建实体（表现层 / 副本框架） | t9 / t14 |
| `flow-data.ts` stub | `STUB_CLEAR_KILLS` / 评分 / 掉落 → 副本框架通关条件与真实掉落表（掉落进背包 = `bag.add`） | t9 / t14 |
| 技能窗口 | SP 加点 / 拖放进技能栏（`bag` 无关；走 `SkillRuntime.setSlot` + 存档 `slots`） | t14+ |

---

## 12. NPC 对话系统

需求：`docs/design/npc-dialogue-spec.md`。数据：`src/data/npcs.ts`（`NPC_DIALOGUES[id]`：开场白 `openingLines` + 选项 `options[{ label, kind, hint? }]`）、`src/ui/flow-data.ts`（`TOWN_NPCS[*].barks` 站街台词 + `role` + 灰盒配色）、`src/data/equipment/shop-low.ts`（`SHOP_LOW_EQUIPMENT`）。规则层：`src/sim/equipment/{trade,amplify,enchant}.ts`（`enhance.ts` 规则层保留但不接面板；表现层不改 `src/sim`、`src/data`）。

### 12.1 站街气泡（`src/phaser/scenes/town/TownScene.ts`）

- 每个 NPC 一份 `BarkState`（Graphics 圆角底 + Text + 独立倒计时），**每 6–10 秒随机一句** `barks`（不与上一句重复；初始倒计时按 NPC 下标错开），**显示 2.5 秒后 0.6 秒渐隐**；配色与名牌一致（底 `#10141c` 0.86、描边 `#d8bf8c`、字 `#e9edf3`），带指向头顶的小尾巴，压在名牌上方。
- **玩家进入交互范围**（`nearbyTarget` = 该 NPC）时隐藏气泡，显示可点击的对话气泡图标，仍可按 Space 开启对话，走开后至少 6 秒再说；**NPC 离开视口**（按相机 scrollX ± 160px）时收起并冻结倒计时。气泡随机是纯视觉随机（`Math.random`），不走种子 Rng。
- 试玩桥：`snapshot().npcs[i].bark` = 该 NPC 此刻正在显示的台词（`null` = 没显示），截图脚本靠它等气泡出现。

### 12.2 对话框（`src/ui/screens/NpcDialogScreen.ts`）

`showNpcDialogScreen({ npc, dialogue, bag, rng, nextShopUid, onClose, onOpenSkillWindow?, onEnterTraining? })` 挂 `.screen.is-modal > .plate.screen-panel.dialog-panel.npcdlg-panel`（`data-npc` / `data-view` / `data-panel`），深色玻璃 + 香槟金，样式全部 `.npcdlg-` 前缀（panels.css）。

- 顶部：NPC 头像色块（`palette`）+ 名 + `role` + **每次打开随机一句** `openingLines`（`pickOpeningLine`，不与上一句重复）+ 金币 / 炉岩碳 / 矛盾的结晶体 / 无色小晶块；下面按 `NPC_DIALOGUES[id].options` 顺序列选项（数字键帽 + 文案 + 灰字 hint）。
- 键盘：**↑↓（或 W / S）选、数字 1–9 直达并确认、Enter 确认、Esc 关闭**；进了面板后 **Esc / Backspace = 先退回选项列表**（只关对话，不回标题）。鼠标：点选项 = 选中并进入；列表面板点行 = 选中、双击 = 确认、详情卡里有确认 / 返回按钮。Space 在对话框内一律拦掉（不重复打开；`flow.isTownModalOpen` 期间 TownScene 也不响应 Space / WASD）。
- 视图状态机：`options` → `list`（sell / buy / amplify / assignRed / disassemble / enchant-cards / enchant-items）→ `stat`（红字四选一）/ `repair` / `message`；换视图重画面板，换选中只切换行 class 与详情卡（不重播入场动效）。

### 12.3 选项 kind → 面板（`NPC_ACTION_FOR_KIND`，NpcDialogScreen 按 `NpcAction` 穷举分发）

| kind | 面板 | 数据 / 规则层调用 | 结果 |
|---|---|---|---|
| `sell` | 出售：背包装备（品级色），选中显示 `sellPrice` | `sellItem(bag.state, wallet, uid, EQUIPMENT_REGISTRY)` → `applyTradeResult` | 飘字 `+N 金币`，列表少一件，头部金币刷新 |
| `buy` | 购买：`SHOP_LOW_EQUIPMENT` 按部位分组（`groupShopEquipment`），显示 `buyPrice`（= 售价 × 4） | `buyItem(bag.state, wallet, def, nextShopUid())` → `applyTradeResult` | 飘字 `-N 金币`；金币不足显示规则层的 reason |
| `amplify` | 增幅：先列 `listAmplifiable`（只有红字装备；无则提示先赋予红字），详情给摘要（`amplifyForecast`）与「放入增幅炉 →」 | 进独立的 **增幅炉**（§12.6，`AmplifyFurnaceScreen`）执行 `bag.amplify(uid, rng)` | 炉内飘字 `增幅成功！+N` / `增幅失败…−1`（+0 失败仍 +0；永不破碎 / 归 0） |
| `assignRed` | 赋予红字：`listAssignRed`（55 级以上紫 / 粉、未强化、无红字）→ 四选一；详情显示费用 `assignRedCostText()`，不够时 `assignRedShortage(bag)` 给原因并禁用按钮 | `bag.assignRed(uid, redStat)`（amplify.ts `tryAssignRedStat`，扣 金币 200,000 + 矛盾的结晶体 ×2，返回 `{ ok, reason?, instance }`） | 飘字 `已赋予 异次元力量` 等；拒绝时飘字 reason（金币 / 矛盾不足、已有红字、已强化） |
| `disassemble` | 分解：背包装备，显示 `disassembleYield` | `disassembleItem` → `applyTradeResult` | 飘字 `获得无色小晶块 ×N` |
| `repair` | 一键修理：`repairPolicyFor(npc.id)` —— **赛丽亚 / 凯丽收费修全部**（金币 = Σ 缺失耐久 × 10）/ **林纳斯免费限武器**；`previewRepair` 列要修的装备与费用 | `repairAll(bag.state, wallet, registry, policy.options)` → `applyTradeResult` | 飘字 `-N 金币` / `免费修理完成`，结果页显示件数 |
| `enchant` | 附魔：先选卡片（`listApplicableCards`，按适用部位分组）→ 再选装备（`listEnchantable(bag, card)`） | `bag.enchant(uid, cardId)`（enchant.ts `applyEnchant`，覆盖旧附魔） | 飘字 `附魔成功：<卡片名>` |
| `shop` / `materials` | 一期占位 | — | 「商店即将开放 / 材料商店即将开放」 |
| `skillWindow` | 技能咨询 | 关对话 → `flow.togglePanel('skillPanel', { keyMode: 'dom' })`（现有技能窗口） | — |
| `training` | 修炼场 | 关对话 → TownScreen `enter(TRAINING_ENTRY)`（复用城镇选图进本，扣 0 疲劳） | — |
| `none` | 显示 hint 文字 | — | — |
| `leave` | 关闭 | — | — |

### 12.4 背包写回与边界

- 背包 = `flow.bagFor(characterId)` 的同一个 `EquipmentBag`（背包面板 / 对话框共享）。trade.ts 的出售 / 购买 / 分解 / 修理是**纯函数**（返回新 `bag` / `wallet`），页面用 `applyTradeResult(bag, result)` 写回 `bag.state`（items 换数组、loadout 换引用让 `loadoutResult()` 缓存失效、金币 / 材料覆盖）；增幅 / 红字 / 附魔直接调 `EquipmentBag` 的方法（它们自己扣费 + 替换实例）。
- 出售 / 分解只列**背包里**的装备（身上穿着的规则层会拒绝，文案「请先脱下」）；增幅 / 红字 / 附魔连身上穿着的一起列（标注「已装备」）。
- 购买的新实例 uid 由 `nextShopUid(characterId)` 给（`shop_<角色>_N`，与背包自己的 `bag_<角色>_N` 序列不冲突）。
- 增幅的随机 = 流程层持有的带种子 `townRng`（`createRng(Date.now())`，试玩桥 `setSeed(seed)` → `flow.seedRng(seed)` 可重置）。
- `assignRed` 收费由规则层 `ASSIGN_RED_COST`（金币 200,000 + 矛盾的结晶体 ×2，用户 2026-12-08 定）决定，UI 只显示 `assignRedCostText()` / `assignRedShortage(bag)`；「扭曲红字」已删除（`npcs.ts` 无 `twistRed` kind）。「强化」kind 与面板已按 `docs/design/amplify-rework-spec.md` §3 删除（规则层 `enhance.ts` 保留、不接线）：凯丽的专属选项改为「修理装备」（与赛丽亚同口径收费），增幅只在克伦特。

- 所有失败原因（金币 / 材料不足、部位不可、已到上限 …）都来自规则层 `reason`，显示在详情卡 `.npcdlg-reason`，不用 alert。

### 12.5 验证

`node tools/npc-shots.mjs <dist 地址> out/npc`（本机 Chrome 无头 + CDP，与 `ui-smoke.mjs` 同一套做法）：标题 → 进城 → 等任意 NPC 气泡（`snapshot().npcs[].bark`）→ 截 `01-town-barks.png` → 点击凯丽（装备修理商）→ `02-kiri-dialog.png` → 按 1 进修理面板 → `03-kiri-repair-panel.png` → 点击克伦特 → 2 赋予红字（费用 200,000 金币 · ×2 矛盾）→ `05-krent-assign-red.png` → Enter 赋予（飘字「已赋予 异次元智力」、金币 -200,000 / 矛盾 -2、列表少一件）→ 再点克伦特 → 1 增幅列表 → Enter 进增幅炉：`06-amplify-furnace-idle.png` → `setSeed(7)`（首 draw < 0.22）Enter → `06b-amplify-furnace-heating.png` → `07-amplify-furnace-success.png`（飘字「增幅成功！+1」、金币 -1,100）→ `setSeed(1)` Enter → `08-amplify-furnace-fail.png`（飘字「增幅失败…−1」、+1 → +0）→ 自动增幅到 +5（材料 / 金币耗尽自动停并给原因）→ Esc 回对话列表 → 走到赛丽亚旁（默认键位 WASD）按 Space 开对话、再按 Space 不重复 → 3 进出售面板 → `04-selia-sell-panel.png` → Enter 出售（`+3,000 金币`、列表 6→5）→ Esc 关闭；每步量 `#ui-root` 溢出。2026-12-08 本机 36/36 通过（成功 / 失败靠试玩桥 `setSeed` 定死：`flow.seedRng` 换序列后页面通过 `flow.rngView` 拿到的是新序列）。

### 12.6 克伦特增幅炉（`src/ui/screens/AmplifyFurnaceScreen.ts`，`docs/design/amplify-rework-spec.md` §3）

对话「装备增幅」列表里选中一件红字装备 → `NpcDialogScreen.openFurnace(entry)` 挂独立模态 `.screen.is-modal > .plate.screen-panel.amplf-panel`（`data-state` = idle / heating / success / fail；样式前缀 `.amplf-`，动画 CSS keyframes，`prefers-reduced-motion` 下关闭）；对话在炉子开着时不响应键盘（Enter / Esc 归炉子），炉子关掉后回到列表并刷新（装备 +N 跟着变）。

- **布局**：左 = 成功率大字（读规则层 `AMPLIFY_SUCCESS_RATE`，2026-12-11 起统一 50%）+ 本次费用（目标 / 矛盾 / 金币，不够标红）+ 「到 +N 期望材料」；中 = CSS 画的炉子（深色炉体 + 香槟金边 + 炉口发光，装备色块在炉口，头顶 +N 角标）；右 = 这件装备的红字 / 无视 / 效果前后值（武器 = 伤害乘区 `amplifyDamageMultiplier`，非武器 = 「该部位增幅提升防御 +200/级」）；底部「增 幅」大按钮（香槟金霓虹）、「自动增幅到 +N」下拉（+5 / +8 / +10 / +12 / +15 / +20 / +25；+20 / +25 为 2026-12-11 用户追加）+ 开始 / 停止、取消。
- **动效**：idle 炉火缓燃 → 点增幅（或 Enter）进 heating：炉口光效亮起 0.40s（`FURNACE_HEAT_MS = 400ms`，2026-12-11 提速为原 1/3；`amplf-heat` + 橙红→金粒子 `amplf-particle`），按钮禁用 → 结算 `bag.amplify`：success 金光爆发（`amplf-burst` 旋转光芒 + `amplf-gold`）+ 金色飘字「增幅成功！+N」+ 角标 / 装备跳动；fail 炉火熄灭灰暗（`amplf-dim` grayscale）+ 灰字「增幅失败…+N 不变」（冲 +7 及以下不掉级，状态行「增幅失败…仍是 +N」）或「增幅失败…−1」（冲 +8 起降 1 级、最低跌回 +6，状态行「增幅失败…现在是 +N」）；0.37s（`FURNACE_REVEAL_MS = 370ms`）后回 idle。
- **自动增幅**：`toggleAuto`（开始按钮 / A 键）→ 立即增幅一次，之后每 `AUTO_AMPLIFY_INTERVAL_MS`（0.47s / 470ms，2026-12-11 提速为原 1/3）一次；失败后继续（冲 +7 及以下不掉级，冲 +8 起降 1 级），直到 `current ≥ 目标`（「已达成 +N」）/ 材料或金币不足（规则层 reason）/ 手动停止（「已手动停止」）；期间目标下拉禁用、按钮变「停止」、提示「自动增幅中：目标 +N，每 0.47 秒一次」。
- **期望材料（如实显示）**：`expectedAttemptsPerLevel()` = 1/p（2026-12-11 起 50% → 每级至少 2 次，几何分布）；`expectedAttemptsForLevel(k)` 在 `k ≤ 6`（冲 +7 及以下，失败不掉级）恒为 `1/p`，从 `k = 7`（冲 +8 起，失败降 1 级要回爬）起按随机游走 `e_7 = 1/p + ((1-p)/p)·(1/p)`、`e_k = 1/p + ((1-p)/p)·e_{k-1}`；`amplifyPlan(def, from, to)` = Σ 每级 `e_k ×` 该级费用（`amplifyCost`）。50% 下冲 +7 以内每级 2 次，到 +5 = 10 次、到 +7 = 14 次、到 +10 = 7×2 + 4+6+8 = 32 次、到 +15 = 14 + (4+6+8+10+12+14+16+18) = 102 次、到 +20 = 222 次、到 +25（上限 `AMPLIFY_MAX`）= 392 次，面板用 `formatApprox`（万 / 亿 / 兆）排版并列出前 3 级费用，让用户有心理预期；已到上限时提示 `已到增幅上限 +${AMPLIFY_MAX}`。
- **纯数据**：`amplifyForecast(entry, bag)`（当前 / 目标 / 成功率 / 费用 / 持有 / ok + reason / 红字与无视前后值 / weapon / `effectNow` `effectNext`）、`amplifyEffectText` `amplifyEffectHint`、`amplifyOutcomeText`（炉内飘字文案），全部在 `src/ui/npc-dialog-data.ts`，vitest 覆盖（期望次数 / 回爬 / 费用 / 武器与非武器效果 / 材料不足原因）。
- **随机**：`flow.rngView`（始终转发到 `flow.townRng`）→ 试玩桥 `setSeed(seed)` 对已打开的炉子也生效，截图脚本据此定死成功 / 失败。

### 12.7 装备强化界面（`src/ui/screens/EnhanceScreen.ts`）

独立模态面板 `.screen.is-modal.gamepanel > .plate.screen-panel.enh-panel`（样式前缀 `.enh-`），持久化外框 + 局部更新，左侧「装备中 / 背包」页签筛选可强化装备（无红字且部位在 `ENHANCEABLE_SLOTS`），默认选中已装备武器。

- **规则口径（2026-12-11 起，与增幅同口径）**：成功率读规则层 `previewEnhance().rate`（统一 50%）；冲 +7 及以下失败不掉级，冲 +8 起失败只降 1 级（最低跌回 +6），装备永不破碎、永不归 0，无破碎确认弹窗、无保护券选项。
- **单步强化**：展示当前 → 下一级、成功率、金币 / 炉岩碳费用、无视防御攻击力前后值，点击「强化（+X → +Y）」（`data-action="start-enhance"`）播放 `ENHANCE_HEAT_MS`（320ms）读条动画后调用 `bag.enhance(uid, rng)` 结算，展示成功 / 失败（不掉级「强化失败，仍是 +N」或降级「强化失败，降到 +N」）结果 `ENHANCE_REVEAL_MS`（300ms）后回到 idle。
- **自动强化到 +N**：按钮下方提供 `.enh-auto` 目标下拉（`AUTO_ENHANCE_TARGETS`：+5 / +8 / +10 / +12 / +15 / +20 / +25，+20 / +25 为 2026-12-11 用户追加，`.enh-target`）与开始 / 停止按钮（`data-action="enhance-auto"`，`.enh-auto-btn`）。开始前若当前等级 ≥ 目标则不启动并提示；运行中禁用单步按钮与目标下拉、按钮切为「停止」（`.is-stop`），状态行 `.enh-notice` 显示「自动强化中：目标 +N，每 0.47 秒一次」；每步先查 `previewEnhance` 再走 320ms 动画 + 300ms 回 idle，间隔 `AUTO_ENHANCE_INTERVAL_MS`（0.47s / 470ms，2026-12-11 提速为原 1/3）继续下一轮，达标（`已达成 +N`）/ 材料或金币不足（规则层 `preview.reason`）/ 手动停止（`已手动停止`）/ 切换装备或页签（`已切换装备`）时立即停下，关闭面板时清理全部定时器。
- **期望材料面板（`.enh-plan`）**：复用 `enhancePlan(def, from, to)`、`planTitleText`、`planStepsNote` 与 `formatApprox`，实时按所选目标展示总期望次数 / 炉岩碳 / 金币及前 3 级单步明细（50% 下到 +5 = 10 次、+7 = 14 次、+10 = 32 次、+15 = 102 次、+20 = 222 次、+25 = 392 次）；已达标或满级（`+${ENHANCE_MAX}`，当前 +25）时直接提示。
