# 架构（docs/architecture.md）

> DNF 70 版本风格横版动作游戏 · Web 期（Phaser 3 + TypeScript + Vite）。
> 本文件是工程结构的唯一依据；数值与机制的依据是 `docs/design/70/*.md`。
> 最后更新：副本框架（t9）。改动结构时同步更新本文件。

---

## 1. 一句话

`src/sim/**` 是纯规则层（固定 60Hz 步进、种子随机、可单测），`src/phaser/**` 只做表现（读规则状态 → 画面），
`src/ui/**` 是 DOM 覆盖层（HUD / 菜单 / 触屏 / localStorage 适配器），`src/data/**` 是数据表，`src/save/**` 是版本化存档规则。
规则层与表现层之间只通过「状态只读」+「事件总线」两条单向通道连接。

---

## 2. 目录与分层硬规则

```
D:\nxdnf
├─ index.html              # 全屏容器 #game-root + DOM 覆盖层挂载点 #ui-root
├─ public/tuning.json      # OhMyGame Tune 面板读写的调参文件（用 fetch，不要 import）
├─ canvas/                 # OhMyGame 画布（documents/index.md = 主设计文档）
├─ docs/
│  ├─ architecture.md      # 本文件
│  ├─ api/combat.md        # 战斗接口文档（战斗任务产出）
│  ├─ api/dungeon.md        # 副本框架接口（房间 / 门槛 / AI / Boss / 机制 / 自动试玩 / 接线指南）
│  ├─ api/stats.md         # 属性 / 伤害公式接口
│  ├─ api/keybinds.md      # 键位 / 技能槽规则层接口 + UI 接线清单
│  ├─ api/ui.md            # UI 流程 / HUD / 键位存取接口
│  └─ design/70/*.md       # 研究员整理的数值 / 机制（唯一数值依据）
└─ src/
   ├─ sim/                 # ★ 纯规则层（loop / rng / input / keybinds / player / hitbox / tuning；core/ combat/ stats/ 属性·面板·伤害公式）
   ├─ data/                # ★ 纯数据表（characters / dungeons / skills / buffs / training / panels；后续 equipment / monsters / items）
   ├─ save/                # ★ 纯存档规则（版本化、迁移链）
   ├─ phaser/              # 表现层（唯一允许 import phaser 的地方）：scenes / combat-view / pixel（程序化像素舞台，§7.8）
   ├─ ui/                  # DOM 覆盖层（唯一允许直接碰 DOM 的地方）：flow 流程控制器 / screens 页面 / overlay HUD / keys + keybind-store 键位 / storage 适配器
   ├─ tuning.ts            # 浏览器侧：fetch tuning.json + window.__OHMYGAME_TUNING__
   ├─ playtest.ts          # 浏览器侧：window.__OHMYGAME_PLAYTEST__
   ├─ dev-grant.ts         # 浏览器侧（仅 dev 构建）：?devgrant=<数量> / ?devplus=<等级> / window.__DNF70_DEV__ —— 测试补给（金币 / 点券 / 炉岩碳 / 矛盾设为给定值；身上装备设为 +N），生产构建摇掉
   └─ main.ts              # 入口
```

| 层 | 允许 | 禁止 | 守护 |
|---|---|---|---|
| `src/sim`, `src/data`, `src/save` | 纯 TS、纯函数、类型、常量 | `import phaser`；访问 `window/document/navigator/localStorage/fetch/requestAnimationFrame` | `src/sim/purity.test.ts` 扫描源码 |
| `src/phaser` | import phaser + sim（只读状态、emit 事件） | 改规则状态；写 DOM（HUD 走 src/ui） | 评审 |
| `src/ui` | DOM、CSS、localStorage 适配器、读 sim 类型 | 改规则状态；import phaser | 评审 |
| `src/*.ts`（tuning/playtest/main） | 浏览器胶水：fetch、window 桥、创建 Phaser.Game | 游戏逻辑 | — |

**依赖方向**：`phaser → sim ← ui`，`data/save → sim`（类型）。`sim` 不依赖任何上层。

---

## 3. 运行时数据流

```
键盘 / 触屏 ──► InputState(src/sim/input.ts) ──readFrame()──► InputFrame
                                                            │
Phaser update(time, delta) ──► FixedStepper.advance(delta) ─┤  每步：
                                                            │  stepPlayer(player, frame, tuning, dt, bounds, events)
                                                            │  endStep(input)
                                                            ▼
                                           SimEventBus.emit('player:land' | 'player:attack' | ...)
                                                            │
HUD(src/ui) ◄── 只读 player / stepper 状态      表现层订阅事件 → 粒子 / 弧光 / 音效 / 飘字
```

- 规则推进只发生在 `GameScene.simStep()`，一帧可能执行 0~5 步。
- 表现层 `syncView()` 只读规则状态做投影与镜头，**不写**规则状态。
- 场景重启（`scene.restart()`）= 新建 `PlayerState` + `stepper.reset()` + 新种子 RNG，规则状态不跨场景存活。
  需要跨场景 / 跨会话存活的东西（等级、装备、通关记录）走 `src/save`。
- 贴图按场景加入 Phaser 加载队列（`src/phaser/scene-assets.ts`）。启动只加载标题舞台和剑魂图集，进城和进图分别加载各自的资源；角色列表和创建页通过 DOM 加载预览。`index.html` 在入口脚本下载前显示底部加载动画，`src/ui/loading.ts` 根据队列事件更新进度条。
- 标题进入五槽角色列表，空槽进入创建页。浏览器 `localStorage` 主档 `dnf70.save.v2` 中，`characters[].id` 是角色实例 ID，`classId` 是职业 ID。流程用实例 ID 定位角色的背包、键位、技能、任务、衣柜和通关记录，Phaser 仍用职业 ID 选取表现和战斗数据。首次读到 `dnf70.save.v1` 时保留原档，把职业 ID 同时作为旧角色的实例 ID 和职业 ID 迁移到新档。
- 基础职业与转职目录在 `src/data/characters/careers.ts`。创建页先选基础职业，再预览其转职；有 `combatId` 的转职可以进入独立道场试玩或正式创建。试玩使用临时背包、键位和衣柜，退出后还原创建表单。角色列表从 `classId` 反查职业归属，已有角色继续使用原存档 ID。
- 创建页和角色列表通过 `character-motion-preview.ts` 绘制同一套角色预览。已有三职与全部 25 个新增职业（`ROSTER_MOTION_ART_IDS`，合计 28/28 全职业）均直接读取 4 帧 `idle / walk / move` 精灵表并预热动作切换；`career-rig.ts` 仅在图集加载失败时作为兜底绘制，退出界面时停止预览动画。

---

## 4. 固定步长循环（src/sim/loop.ts）

```ts
const stepper = createFixedStepper({ hz: 60, maxCatchUp: 5, maxFrameMs: 250 });
const steps = stepper.advance(deltaMs);   // 本帧应执行的步数
for (let i = 0; i < steps; i++) simStep(); // dt = stepper.stepMs / 1000
stepper.tick        // 累计步数（帧数据 / 冷却都用它计时，不用真实时间）
stepper.alpha       // accumulatorMs / stepMs，渲染插值用（预留）
```

- 一律用 `tick`（步数）表示游戏内时间：帧数据「起手 6 帧」= 6 步 = 100ms。
- 卡顿后只补 ≤5 步，多余时间丢弃 → 不会死亡螺旋；切后台再回来最多走 5 步。
- **顿帧（hit stop）**：由战斗核心实现（`CombatWorld.hitStopTicks`）。命中后全世界冻结 N tick（施放帧、冷却、buff、硬直都停），
  表现层照常渲染；场景在顿帧期间不要推进 `stepPlayer`，输入边沿保留到解冻（相当于输入缓冲）。
- 规则层的所有计时（冷却、 buff、无敌帧）都用 tick，不用 `Date.now()`。

---

## 5. 2.5D 坐标约定与三轴判定

```
        z (高度, 像素, 地面 = 0)
        ▲
        │     ┌──┐
        │     │人│  ← screenY = groundY + y - z
        │     └──┘
        └──────────────► x (横向, 像素, 右为正)
       /
      ▼ y (纵深, 像素, 0 = 后(远离镜头) → ROOM.depth = 前(靠近镜头))
```

| 轴 | 含义 | 范围 | 说明 |
|---|---|---|---|
| x | 横向 | `bounds.minX .. maxX`（房间宽 1600，内缩 60） | 左右键 |
| y | 纵深 | `0 .. 140` | ↑ 减小（向后）、↓ 增大（向前） |
| z | 高度 | `≥ 0` | 跳跃只改 z；z=0 即在地面 |

单位统一是**像素 / 秒**（移速 320 ≈ 1 秒走 5 个身位）。

### 命中 = 横向重叠 ∧ 纵深重叠 ∧ 高度重叠（src/sim/hitbox.ts）

```ts
interface Box3 { cx; cy; hw; hd; z0; z1 }        // 中心 + 半宽 / 半深 + 底 / 顶高度
boxesOverlap(a, b)  // |Δx| < a.hw+b.hw && |Δy| < a.hd+b.hd && a.z0 < b.z1 && b.z0 < a.z1
facingBox(attacker, facing, reach, z0, z1)        // 从身体前缘向朝向侧伸出 reach 的攻击框
```

- 攻击框：白色描边；受击框：绿色；预警：红；无敌：半透明（调试开关后期加）。
- 跳跃能躲掉低矮攻击（z 不重叠），站在另一条纵深上打不到（y 不重叠）——这是 DNF 手感的核心，别退化成 2D 矩形。

### 渲染投影（src/phaser/ysort.ts · StageProjection）

- **位置**：`screenX = x`，`screenY = groundY + y - z`（`groundY` = 地面后缘在屏幕上的 y，随视口高度变化，见 `room.ts`）。
- **排序**：按纵深 `y` 升序（Phaser `depth = round(y)`），**与 z 无关**——跳跃不改变遮挡关系；影子 `depth - 0.5` 永远压在自己脚下。
- 角色图形一律以「脚底中心」为原点绘制（`greybox.drawActor`），方便投影。

---

## 6. 输入（src/sim/input.ts）

```ts
type Action = 'left'|'right'|'up'|'down'|'attack'|'jump'|'recover'|'skill1'..'skill12'|'command'|'pet'|'inventory'|'skillPanel'|'map'|'codex'|'pause'|'confirm'
type KeyMap = Record<Action, readonly string[]>   // 动作 → 多个 KeyboardEvent.code（或触屏 virtual:<来源>:<动作>）
pressCode(state, 'KeyC', keymap) / releaseCode(state, 'KeyC')       // 键盘：第三个参数 = 当前角色键位表（缺省默认）
pressAction(state, 'jump') / releaseAction(state, 'jump')           // 触屏 / 手柄虚拟键
readFrame(state) → { moveX, moveY, held, pressed }                 // 规则步用
endStep(state)                                                       // 清空 pressed（边沿）
```

默认键位 = `docs/design/70/main-design.md §3`（原版 DNF 默认）：方向键移动、X 攻击、C 跳跃、A S D F G H 快捷栏 1、
Q W E R T Y 快捷栏 2、Z 指令技能、V 宠物（预留）、Space 受身、I 背包、K 技能窗口、M 状态窗口 / 选图、J 武器图鉴、Esc 菜单。
改键走 `src/sim/keybinds.ts`（`rebind` 冲突即交换、`normalize` 读档修正），键位表**按角色**存档（`characters[].keybinds`，不是全局 settings）；
UI 侧读写入口 `src/ui/keybind-store.ts`，改键面板在暂停菜单（接口见 `docs/api/keybinds.md` / `docs/api/ui.md`）。

---

## 7. 事件总线（src/sim/events.ts）

```ts
const events = createEventBus<SimEvents>();
events.on('combat:hit', (hit) => damageText(hit));   // 表现层订阅，返回取消函数
events.emit('combat:hit', { ... });                   // 规则层只发事实
```

事件目录 `SimEvents`（src/sim/events.ts）：移动类 `player:jump / player:land`；战斗类 `skill:cast / skill:rejected / combat:hit / combat:miss /
hitstop:start / hitstop:end / entity:state / entity:died / projectile:spawn|end / area:spawn|end / buff:added|ended|tick / sim:tick`。
新增事件先在 `SimEvents` 登记类型再 emit。表现层不得通过事件总线往规则层传指令。

---

## 7.5 战斗核心（src/sim/core、src/sim/combat）

接口文档见 **docs/api/combat.md**。要点：

- `CombatEntity` = 位置 / 速度 / 状态机（idle·move·jump·attack·skill·hit·airborne·down·dead）/ 霸体 / 无敌 / 受击框 / buff / 技能槽。
- `FrameData`（startup / active / recovery / 段数 / 间隔 / 取消窗口）驱动施放；有效帧内三轴判定，同段同目标只结算一次。
- `CombatWorld.step(dt)`：顿帧冻结 → 计时 → 施放推进 → 投射物 / 区域 → 实体运动；`applyHit()`：无敌 → 伤害接口 → 顿帧 → 霸体 → 击退 / 浮空 / 倒地 / 硬直 / 抓取 → debuff → 死亡。
- 伤害公式可注入（`DamageFunction`），异界套通过 `SkillModifiers` 注入（伤害% / CD% / MP% / 段数% / 范围%）。
- 技能数据在 `src/data/skills/*`，buff 在 `src/data/buffs.ts`；训练场配置在 `src/data/training.ts`。
- 玩家实体 `motion = 'external'`：能行动时用 `stepPlayer`，否则 `world.stepBody()`。
- 伤害接口的默认实现是属性 / 公式层的适配器（见 §7.6）：有 `entity.block` 走全公式，没有则用扁平字段。

---

## 7.6 属性模型与伤害公式（src/sim/stats）

接口见 **docs/api/stats.md**，算例与口径见 **docs/design/70/formulas-impl.md**。要点：

- `StatBlock`：base（等级成长）/ equipment（部位 + 附魔 + 强化 / 增幅 + 套装）/ buff 三层 `StatLayer`（逐 key 加算）+ 等级 + 武器属性；不可变，换装备 = `withLayer()`。
- `computePanel(block, { antiMagicThreshold })` → `StatPanel`：四维倍率（1 + STR/250）、面板物魔攻（基础 × 倍率 + 无视）、独立、暴击、属强属抗、物魔防、速度、抗魔奖惩。
- `computeDamage(attacker, hit, defender, rng, options)`：百分比 / 固伤 / 属强区 / 防御区 / 等级差 / 异界套乘算 / 黄字 / 暴击 / 破招 / 抗魔 / 白字，返回带各乘区的 `breakdown`。
- 实体通过 `EntityStats.block` 携带 `StatBlock`；`GRADUATION_STATS[id]`（src/data/panels.ts）= §7 毕业模板的出生属性；训练场英雄与木桩都走这条路径。
- `src/sim/stats` 不依赖 `combat` / `core`；依赖方向 `combat → stats ← data`。

---

## 7.7 流程与 DOM 覆盖层（src/ui）

接口见 **docs/api/ui.md**（键位接线见 docs/api/keybinds.md）。要点：

- `src/ui` 是唯一碰 DOM 的层，**不 import phaser**（`src/ui/layering.test.ts` 守护）；表现层 → UI 单向依赖。
- 流程控制器 `flow`（`src/ui/flow.ts`，单例）：`title → select → town → game ⇄ pause ⇄ keybinds → result → town`，只管页面与会话状态
  （当前角色 / 疲劳 / 上局结果），不含游戏规则。切场景通过 `SceneDriver`（场景 `create()` 里 `flow.attach({ start })`），
  战斗场景通过 `flow.bindGame({ events, heroId, launch, slots, controls })` 拿到 `GameSession`（`setTick / requestPause / requestPanel / setRoom / dispose`）。
- 面板（t13）：背包 / 装备栏（I）、技能窗口（K）、状态窗口 / 选图（M）、武器图鉴（J）由 `flow.openPanel / togglePanel` 挂成非模态层——战斗中不暂停，动作由战斗场景的规则步
  转发到 `session.requestPanel()`（面板开着时 Esc = 先关面板）；城镇里 TownScreen 把动作键 / 右上角快捷图标接到 `flow.togglePanel`。数据经纯模块整理
  （`inventory-data` 读 `EquipmentBag` + 装备注册表、`skill-window-data` 读 `SKILL_REGISTRY` + 角色被动表、`map-window-data` 读地下城表 + session），
  背包按角色存内存（一期演示配装，t14 换 SaveData）。样式在 `panels.css`，独立前缀，不碰 HUD 皮肤。
- 武器图鉴（契约 `docs/design/weapon-codex-contract.md`）：数据 `src/data/equipment/codex.ts`（`WEAPON_CODEX` / `codexByType`，纯数据，
  数值口径 = `docs/design/70/weapons-55-70.md`）；面板 `screens/WeaponCodexScreen.ts`（5 页签 + 左列表 + 右详情，`.codex-` 前缀，只读）。
  像素图标经 `src/ui/codex-icon-bridge.ts` 用 `import.meta.glob` 惰性加载 `src/phaser/pixel/weapon-icon.ts` 的 `weaponIconDataURL(spec, 64 | 128)`：
  绘制模块未落地 / 渲染失败时用占位（纯色方块 + 名称首字），落地后下一次构建自动接上、已打开的面板自动重画——`src/ui` 仍不直接 import phaser。
- NPC 对话（docs/api/ui.md §12）：`src/data/npcs.ts` 给选项 kind，`src/ui/npc-dialog-data.ts` 把 kind 翻成动作并整理列表 / 修理策略 / 交易写回，
  `screens/NpcDialogScreen.ts` 承接出售 / 购买 / 增幅 / 红字 / 分解 / 修理 / 附魔面板（强化面板已按 amplify-rework-spec §3 删除，规则层 `enhance.ts` 保留不接线）（直接改 `flow.bagFor` 的 EquipmentBag，随机用流程的带种子 townRng）；
  TownScene 画站街气泡（每 NPC 独立计时，每 6–10 秒一句 `TOWN_NPCS[].barks`），靠近 NPC 显示对话图标，点击图标或按 Space → `flow.openNpcDialog(id)`，对话期间 `isTownModalOpen` 让场景停响应按键。
- 城镇头像固定在左上角，点击打开 `CharacterStatusScreen`（窗口固定尺寸；顶部支持 `角色 / 装扮 / 宠物` 三分页切换；`角色` 页以人物为中心环绕排布武器、头盔、上衣、腰带、下装、鞋子、项链、手镯、戒指 9 部位高精像素装备槽并按白/蓝/紫/粉/红远古/黄史诗六阶品级显示外框色；右侧上方展示角色名称、称号、经验值与战斗力，下方分 `基础属性` 与 `高级属性` 满宽两分页且逐项附带语义图标），装备部位读当前角色的 `EquipmentBag`，属性用 `heroStatsFor` / `computePanel` 计算。头像下显示等级，头像右侧显示角色名，名字右上角显示装备称号，下面显示四条状态条，称号槽为空时显示职业称号，状态条具体数值可悬停查看。右上角入口打开背包、技能窗口、现有金币装备商店、角色键盘设置或标题页，图标使用 `public/assets/ui/town-*.png`。背包装备与材料点击后显示对应详情。头像、角色图与装备图标由 UI 层的 `panel-art.ts`（9 部位使用 `public/assets/ui/equip/*.png`）与 `stat-icons.ts` 绘制。
- 页面 = `mountScreen()` 挂出的深色玻璃面板（`.plate.screen-panel`，限宽 `calc(100vw - 24px)`，内部滚动，不横向溢出）；
  场景暂停期间 Phaser 收不到键盘事件，页面在 `window` 捕获阶段用 `event.code` 接管 Enter / Esc / 菜单键。
- HUD（`overlay.ts`）只读 `HudSnapshot`（表现层 ~10Hz 刷新），不持有游戏状态；技能槽按 `SLOT_COUNT` 画满（普攻 + 两排快捷栏 + 指令，两行各 7 格），
  角标 / 提示 / 暂停键从 `snapshot.keybinds`（`flow.keybindsFor(characterId)`，稳定引用）算。
- 通关 / 死亡判定在 `run-stats.ts`（只订阅 `combat:hit` / `entity:died`），结算数字来自 `RunStats` + `scoreRun()`；评分 / 掉落 / 通关击倒数为 ※ 占位（`flow-data.ts`）。
- 键位按角色存取：`keybind-store.ts`（`StorageLike` 注入，localStorage 不可用退回内存）+ 暂停菜单「键盘设置」面板；存档任务落地后把 backing 换成 `SaveData.characters[].keybinds`。
- 视觉：深色玻璃 + 香槟金 `#d8bf8c` 唯一强调色，只用于菜单 / HUD；战斗画面以清晰可读为先。

---

## 7.8 像素舞台与程序化美术（src/phaser/pixel · src/phaser/assets.ts）

> 美术升级（t18 + 阶段二高精像素资产接入）。**不使用 DNF 官方素材**：未接入外部资产的职业 / 怪物 / 副本继续由程序化像素帧缓冲生成；已定稿接入的高精原创像素图集与无人物分层视差图放于 `public/assets/`（经 `src/phaser/assets.ts` 清单与 `PreloadScene` 统一预加载，`./assets/...` 相对路径）。

| 文件 | 职责 |
|---|---|
| `src/phaser/assets.ts` | 外部高精像素资源清单：剑魂方案 C 图集（`public/assets/actors/swordmaster-c.png`，192×144 × 20 帧，底中锚点 `(96, 134)`，光剑已加长并按技能 ID 映射到上挑 / 突刺 / 拔刀大横斩 / 施法 / 4 段普攻）、狂战士/阿修罗及全 25 个扩充职业（`ROSTER_MOTION_ART_IDS`，覆盖鬼剑士 / 神枪手女 / 魔法师女 / 格斗家男 / 圣职者男全部基础与转职，共 75 张新图集）2× 高清 4 帧待机、走动与奔跑图集（`public/assets/actors/{id}-{idle,walk,move}.png`，384×288 × 4 帧，底中锚点 `(192, 268)`，狂战士采用肩扛巨剑站姿与走姿；剑魂走动图集 `swordmaster-walk.png`，192×144 × 4 帧；城镇/副本支持单击走动、双击跑动步态切换）、城镇 8 位 NPC 4 帧待机图集（`public/assets/actors/npc-{selia,kiri,krent,linus,gsd,lorien,daphne,grandis}.png`，128×144 × 4 帧，底中锚点 `(64, 134)`）及三大核心场景图层（`training` / `ghost-train` / `town`） |
| `pixel/px.ts` | 像素画笔 `Px`：整数帧缓冲（Uint32 ABGR）上的 rect / line（Bresenham 方形笔刷，不用 canvas rotate 以免抗锯齿）/ circle / Bayer 抖动 / 竖向渐变 / 光晕 / 撒点 / 横向无缝 `wrapX`；带 alpha 的落笔在缓冲内做非预乘源 over |
| `pixel/themes.ts` | 每副本一套 `StageTheme`（天空 / 远景 / 中景 / 地面 / 前景雾 / 种子）：训练场 · 幽灵列车 · 海上列车 · 真野猪 · 蠕动之城 · 哥布林王国 · 城镇 · 标题；`themeForDungeon(dungeonId)` |
| `pixel/sky.ts` | 天空（抖动渐变 + 星 / 月 / 云）与远景剪影（山脊 / 城市 / 森林 / 桅杆 / 丘陵废墟 / 尖塔），周期函数按纹理宽度取整保证无缝 |
| `pixel/mid.ts` | 中景建筑（站台 / 车厢 / 道场 / 残屋 / 异界石壁 / 森林 / 店面 / 城门），底边贴地面后缘 |
| `pixel/floor.ts` | 地面：7 行伪透视砖石 / 木板 / 钢板 / 泥地 + 后缘遮蔽暗带 + 前沿高光 + 裙边 |
| `pixel/fog.ts` | 前景雾带（角色之上漂移）与暗角遮罩 |
| `pixel/stage.ts` | `PixelStage`：优先挂载 `public/assets/stages/<id>/{backdrop,floor}.png` 高精无缝层。城镇铁匠街与集市街的插画共宽 3100px，房屋用原始像素高度，`town/sky.png` 补上高视口露出的区域，城镇天空、房屋和石板路面共用横向偏移，禁用抖动暗角；城镇最右端（`x = 2990`）挂载高精像素地下城传送阵 `town/portal.png`。其他主题仍按原系数滚动，缺素材时回退程序化舞台。 |
| `pixel/actor-view.ts` | `ActorSprite` / `IdleActor`：剑魂优先使用 `actor:swordmaster-c` 高精精灵表，狂战士 / 阿修罗使用 `actor:<id>-idle` 与 `actor:<id>-move` 4 帧精灵表，8 位城镇 NPC 使用 `actor:npc-<id>` 4 帧待机精灵表，其余怪物保持 `ActorLibrary` 回退 |
| `fx/{palettes,library,swordmaster-fx}.ts` | 像素技能特效引擎：将 `painters.ts` 三层帧缓冲刀光、直线拖尾、新月剑气、旋转法阵、飞剑与爆炸盘按规格键缓存并驱动剑魂 24 招表现、暴击火花及觉醒背景压暗 |
| `combat-view/effects.ts` | 战斗特效视图：订阅 `combat:hit` / `projectile:spawn` / `area:spawn` 等事件，统一调度 `SwordmasterFxController`、旋转像素法阵、飞行剑气精灵与暴击弹跳飘字 |

- 渲染配置 `render.pixelArt: true`（最近邻采样 + 整数像素），生成的纹理 1 texel = 1 屏幕像素。
- 场景只做两件事：`new PixelStage(scene, themeId)` 与每帧 `stage.sync(camera.scrollX, delta)`；视口 resize 时 `stage.layout()`。
- 旧的灰盒工具 `greybox.ts` / `room.ts` 保留给尚未迁移的调用方（怪物视图等），新代码不要再引用。

---

## 7.9 副本框架（src/sim/dungeon · src/data/dungeons · src/data/monsters）

接口文档见 **docs/api/dungeon.md**。要点：

- `DungeonDef`（数据）= 门槛 / 难度 / 房间（门 + 波次 + 环境危害）/ Boss 计划 / 评分阈值 / 机制 id；`MonsterDef` = AI 原型 + 技能槽 + 行为标签 + 异常概率 / 抗性。
- `DungeonRun`（dungeon-run.ts）是一次挑战的完整规则：门槛 → 建世界（`CombatWorld` 子类 / 实例）→ 房间流转（刷波次 / 清空开门 / 进门换房）→ 每步推进（玩家 / 怪物大脑 / Boss 控制器 / 区域 / 迷雾 / 副本机制 / 战斗世界）→ 连击 / 被击 / 死亡 / 复活 → 评分 + 掉落接口 → `RunResult`。可无头运行（自动试玩 `testing/autopilot.ts`）。
- 通用与专属分离：房间流转 / AI / Boss 阶段·预警·破招·潜地 / 异常 / 区域 / 雾是通用规则；每本副本「不按机制就过不去」的部分实现 `DungeonMechanic`（`mechanics/index.ts` 登记表），只通过 `DungeonRun` 的公开方法影响世界。
- 掉落只通过 `LootProvider` 回调（掉落 / 存档成员实现），副本框架不写掉落表。
- 登记：选图列表 `src/data/dungeons/index.ts` 的 `DUNGEON_LIST` 仍是 stub 占位；实装的完整定义在同文件 `PLAYABLE_DUNGEONS`（`getPlayableDungeon(id)`）另行登记，id 一致。已实装：幽灵列车（5 房 + 巨灵布鲁）。
- 校准口径：Boss 10 000 血 / 毕业面板一套 = 40%；怪物表攻击 = 旧基准 × 0.8；自动试玩 8 种子整本 3~4 分钟全部通关（`src/sim/dungeon/debug.test.ts` 守护）。
- Phaser `DungeonScene` 尚未接线（`GameScene` / `flow` 归 UI 成员），接线步骤见 docs/api/dungeon.md §12。

---

## 8. 调参（OhMyGame Tune 面板）

| 文件 | 职责 |
|---|---|
| `public/tuning.json` | 人可读的调参文件（`{ schemaVersion: 1, values: [{ id, label, value, min, max, step }] }`），Tune 面板「保存」写回这里 |
| `src/sim/tuning.ts` | 纯规则侧：`DEFAULT_TUNING_DEFINITIONS`（默认值镜像 tuning.json）、`parseTuningFile`、`resolveTuning` → 具名 `ResolvedTuning` |
| `src/tuning.ts` | 浏览器侧：`loadTuning()` 用 **fetch**（不能 import：dev server 会整页刷新丢状态）→ `TuningStore`；`installTuningBridge` 暴露 `window.__OHMYGAME_TUNING__.set(id, value)` |

规则层每次使用都重新 `store.resolved()`，所以拖滑块立即生效；必须复制一次的值（如物理世界的重力）要在 `onChange` 里重新应用。
新增调参项：三处同步（tuning.json、DEFAULT_TUNING_DEFINITIONS、ResolvedTuning 字段）。当前 9 项：移速、纵深移速、跳跃高度、重力、加速度、顿帧（预留）、击退（预留）、镜头平滑、调试读数。

---

## 9. 种子随机（src/sim/rng.ts）

`createRng(seed)` → mulberry32：`next / range / int / chance / pick`。掉落、刷怪位置、AI 抖动等影响结果的随机必须走它，并在快照里暴露 `seed`（试玩桥 `setSeed` 可复现）。纯视觉随机（粒子）不受此限。

---

## 10. 存档层（src/save）

- 位置：`src/save/**`，**纯规则层**（同 sim 约束，purity 测试守护）；localStorage 的实际读写放在浏览器适配器 `src/ui/storage.ts`。
- 常量已定：`SAVE_SCHEMA_VERSION = 1`、`SAVE_STORAGE_KEY = 'dnf70.save.v1'`、`SAVE_BACKUP_KEY = 'dnf70.save.backup'`。
- 数据清单（角色 / 技能等级 / 装备实例 / 背包 / 金币 / 材料 / 通关记录 / 设置）、写入时机、迁移原则（只升不降、迁移前备份、失败不覆盖）见 `docs/design/70/main-design.md §7`。
- 存档结构 `SaveData` 与迁移链 `migrate_vN_to_vN+1()` 由存档任务实现；Godot 版沿用同一 JSON 结构。
- 已落地的一角：**键位按角色存档**（`characters[].keybinds / slots`，`src/save` 的 `defaultCharacterKeybinds / normalizeCharacterKeybinds`），
  Web 期先由 `src/ui/keybind-store.ts` 用独立 key `dnf70.keybinds.v1` 持久化；SaveData 落地后并入主档。

---

## 11. 注册表（src/data）

- `characters/index.ts`：`CHARACTERS`、`getCharacter(id)`、`CHARACTER_LIST`；id 固定 `swordmaster | berserker | asura`。
- `dungeons/index.ts`：`DUNGEONS`、`getDungeon(id)`、`DUNGEON_LIST`；id 固定 `ghost-train | pirates-train | painful-village | creeping-city | goblin-kingdom`。
- 条目带 `stub: true` 表示占位；成员替换内容后把 `stub` 改为 `false`。**id 永不改、永不复用**（存档引用它）。

---

## 12. OhMyGame 契约

| 项 | 我们要做的 |
|---|---|
| 预览 | OhMyGame 自己执行 `pnpm dev`（注入 HOST/PORT）。**不要自己留着 dev server**；需要验证就跑 `pnpm build` 一次性命令 |
| 发布 | `pnpm build` 产 `dist/`，`base: './'` 相对路径，任何静态托管可用 |
| iframe | 画布 `Scale.RESIZE` 铺满 `#game-root`（fixed inset 0）；`#ui-root` overflow hidden；面板 `max-width: calc(100vw - 24px)`；无横向溢出 |
| 输入 | 键盘 + 指针（菜单按钮）+ 触屏虚拟键（`(pointer: coarse)` 显示） |
| 调参 | `public/tuning.json` + `window.__OHMYGAME_TUNING__.set` |
| 试玩桥 | `window.__OHMYGAME_PLAYTEST__`：`snapshot()` 纯数据、`reset()` 重开场景、`setSeed(seed)`、`step(ms)` 推进规则；**合并不替换**已有对象；正常玩法不依赖它 |
| 画布 | `canvas/index.json` 登记看板与主文档 `canvas/documents/index.md`；看板改动用 OhMyGame `canvas_edit`，不要手写 boards 文件 |
| 文件 | 中文只用 write/edit 工具写（UTF-8 无 BOM），禁止 PowerShell `Set-Content` 写源码 |

---

## 13. 测试与验证

```bash
pnpm typecheck && pnpm test && pnpm build     # 提交前必跑
pnpm sim                                      # 只跑规则层测试（src/sim）
```

- 规则层新逻辑必须带 vitest（纯函数好测）；表现层靠 `game_use` 试玩 + 截图。
- `purity.test.ts` 守护分层；`registries.test.ts` 守护 id 稳定。
- 用例：循环步进、输入映射、玩家物理、三轴判定、RNG、调参解析、注册表、分层守卫、帧时序、状态机、buff 叠加、顿帧、多段、击退 / 浮空 / 倒地、霸体、冷却 / MP、连段取消、蓄力、投射物、区域、抓取、修改器（t2 / t3，93 个）；属性分层 / 面板 / 防御 / 等级差 / 抗魔 / 提升率、伤害公式各乘区、基准成长、§7 预设面板与训练场手算（t4，51 个）；其余成员的用例随任务增加。

---

## 14. 已知简化（后续任务处理）

- 渲染不做插值（`alpha` 已预留）；镜头只横向跟随，纵向固定地面带。
- 没有音频；训练场只有木桩（不会动的怪由怪物任务加）；没有房间切换 / 波次。
- 战斗：矩形攻击框、无空中受击保护、无格挡 / 受身规则（见 docs/api/combat.md §10）。

### 海贼列车分支

战斗场景沿用 `src/sim/dungeon-run.ts` 的房间计划。`pirate-route.ts` 定义六间的网格、主题和有向出口，选图、小地图与场景共享。`roomExits` 返回可用入口，`advanceDungeonRoom` 校验目标、记录已完成房间。支线返回后恢复主线掉落，不重复刷怪。完成集合、暂存掉落和半血阶段均只在当次挑战有效。

`pirate-combat.ts` 管理海贼招式、首领半血与两条支线的联动。战斗世界统一处理阶段血量下限、正面减伤和护盾。Phaser 按 AI 的 tick 显示范围预警、动作帧和护盾。

### 痛苦之村

战斗场景读取 `src/sim/village-route.ts` 的七房路线，沿用分支回程和掉落暂存逻辑。副首领具有 boss 战斗阶级和掉落，只有房间标记 isBoss 时才进入通关结算。`src/sim/village-combat.ts` 按固定步推进招式、风向、瘟疫和支线效果，`src/phaser/combat-view/village-fx.ts` 读取同一组计时器绘制预警与攻击。

### 蠕动之城与哥布林王国

两座异界地下城使用与痛苦之村相同的实战入口 `createDungeonRun`。`src/sim/otherworld.ts` 提供房名、场景后缀和编队，`dungeon-run.ts` 分配站位，`dungeon-layout.ts` 统一计算曲折路线与出口。每张图有五间战斗房和一个领主房。

`src/sim/rift-combat.ts` 每步先处理房间联动，再推进个体行动。按单人模式调整了组队机制。白鳞枪卫在其他龙人倒下后解除锁血，人偶师依次解锁，真身存活时幻象免伤，三位骑士在 1 HP 封印十秒，全员封印即解除锁血。巨花和工坊以击败守军计数，分别需要十名与七名。技能表暂无无色消耗字段，使用冷却至少 600 tick 的技能触发感应。召唤物同场最多四个，不重复计入掉落。

贝里斯克与高格分别在 50% 和 60% 血量切换阶段。弹体使用战斗世界的三轴投射物，`rift-fx.ts` 绘制出手和预警，`effects.ts` 共享飞行和命中特效。运行 `python tools/render-rift-stages.py` 和 `python tools/render-rift-sprites.py` 可用 Pillow 重新绘制场景及 4×3 透明图集。游戏直接读取生成的 PNG。
