# DNF70 横版动作 · 主设计文档（一期「三大支柱最小可玩版」）

> 画布主文档。方向 / 范围 / 键位 / 存档清单以 `docs/design/70/main-design.md` 为准，本文是它在 OhMyGame 画布上的入口与摘要；
> 工程结构见 `docs/architecture.md`。全部美术为 100% 原创资产（AI 高精复古像素精灵图集 + 多层像素场景，结合程序化特效/回退层），不使用任何 DNF 官方素材。

## 1. 玩家幻想与核心动词

「我是阿拉德最强的鬼剑士」：剑神万剑归宗、帝血弑天化身血魔、天帝召雷神审判。
核心动词：**走位（横向 + 纵深）→ 连招（普攻三段）→ 技能（六格栏 + 一觉 / 二觉）→ 打击反馈（顿帧 / 击退 / 飘字）**。
三支柱：角色（二觉全技能）、装备（异界套 / 65 传承 / 蓝白紫粉 / SS，强化 · 增幅 · 附魔）、副本（异界 / 海上列车 / 真野猪）。

## 2. 核心循环

选图(M) → 进本 → 清房（连招 / 技能 / 走位）→ Boss（机制 / 破招）→ 结算（掉落 / 金币 / 材料）→ 回城修理 / 强化 / 增幅 / 附魔 → 再进本。
单次 8–15 分钟一本。

| 事件 | 判定 | 反馈 |
|---|---|---|
| 成功 | Boss 房清空 | 结算：掉落列表、金币、材料，通关记录写存档 |
| 失败 | 角色 HP=0（一期无复活币） | 结算：保留一半金币（设计 ※），记录「失败于第 N 房」 |
| 重开 | 结算界面「再来一次」 | 回到第 1 房，Buff / CD 清空，属性回滚 |

## 3. 相机与输入模型

- 2.5D 地面带：x 横向、y 纵深（0 后 → 前）、z 高度；镜头只横向跟随，地面带固定在视口下方，任意 iframe 尺寸都完整可见。
- 键位（main-design §3）：方向键移动，X 攻击，C 跳跃，Z A S D F G 六格技能，Space 受身，I 背包，K 技能面板，M 选图，Esc 菜单。可改键并存档。
- 触屏：虚拟方向键 + 跳 / 攻（粗指针设备显示）。菜单 / 对话框打开时屏蔽战斗输入。

## 4. 模拟与渲染归属

- `src/sim`：60Hz 固定步长、种子 RNG、输入映射、三轴判定、帧数据、掉落；时间一律用 tick。
- `src/phaser`：只读规则状态做投影（`screenY = groundY + y - z`，按纵深排序），订阅事件播放特效。
- `src/ui`：DOM 的 HUD / 菜单 / 背包 / 结算；localStorage 适配器。
- 命中 = 横向重叠 ∧ 纵深重叠 ∧ 高度重叠；攻击框白、受击框绿、预警红、无敌半透明。

## 5. 资源组织

- **视觉定调图（已落地概念基准）**：存放在 `canvas/assets/concepts/`：
  - `canvas/assets/concepts/swordmaster-v1-silver-wanderer.png`：光剑剑圣候选方案 A「白银流浪剑豪」（已就绪）
  - `canvas/assets/concepts/swordmaster-v2-celestial-sovereign.png`：光剑剑圣候选方案 B「苍穹剑神」（已就绪）
  - `canvas/assets/concepts/swordmaster-v3-shadow-duelist.png`：光剑剑圣候选方案 C「暗夜孤影」（已就绪，通过本机 Codex 内置 `image_gen` 生成）
  - `canvas/assets/concepts/swordmaster-character-sheet.png`：初版太刀参考图（已更正为以光剑为主武器）
  - `canvas/assets/concepts/scene-training-dojo.png`：修炼道场 2.5D 地面带与暖灰暮色木构道场定调图
  - `canvas/assets/concepts/scene-ghost-train.png`：幽灵列车 2.5D 哥特月台与冷暖对比氛围定调图
  - `canvas/assets/concepts/scene-town.png`：城镇街道黄昏集市与 NPC 体型比例定调图
- **二期正式生产资产管线**：
  - 外部原创像素图集与视差背景图层统一落盘到 `public/assets/`（带稳定 manifest key），由 `PreloadScene` 集中预加载（`render.pixelArt: true` 最近邻采样）。
  - **回退层**：现有 `src/phaser/pixel/` 程序化 `PixelStage` 与 `ActorLibrary` 保留作为尚未覆盖副本/怪物/职业的平滑回退层，待各资产就绪后逐个替换升级。

## 6. HUD 与菜单

- 战斗 HUD 只占边角：左上 HP / MP 条 + Buff 图标，下方六格技能栏（冷却遮罩），底部按键提示；右上可开关的调试读数。
- 菜单 / 背包 / 技能面板 / 选图 / 结算全部 DOM（深色玻璃 + 香槟金强调），战斗画面保持高对比、可读优先。

## 7. 存档、调试与性能

- 版本化存档（`src/save`，schemaVersion + 迁移链，localStorage key `dnf70.save.v1`）：等级 / 属性 / 技能等级 / 装备实例 / 背包 / 金币 / 材料 / 通关记录 / 设置。
- 调参：`public/tuning.json`（移速、跳跃高度、重力、顿帧、击退、镜头平滑…）+ `window.__OHMYGAME_TUNING__.set`。
- 试玩桥：`window.__OHMYGAME_PLAYTEST__` snapshot / reset / setSeed / step；调试探针可整体关闭。
- 性能：灰盒 Graphics 静态绘制一次、按需重绘；粒子池化；单房间 ≤ 20 实体。

## 8. 美术方向

- **已确立核心画风（高精 32-bit 复古街机像素风）**：锐利手绘像素轮廓、深色 1–2px 像素描边、层次分明的明暗抖动着色（无抗锯齿涂抹、无 3D 渲染感）。
- **角色设计锚点（剑魂已定稿：方案 C 暗夜孤影）**：修长 6 头身东方奇幻流浪剑士，默认主武器为**直刃发光电光青光剑（Lightsabre `#5CE1FF`，无传统刀鞘）**，并支持 F1–F5 切换五系武器。碎银短发、高领炭黑短战衣、灰黑飘带尾摆、香槟金扣斜跨皮带与左臂暗曜石黑金符文护臂；统一 `192×144` 单元格与底中脚底锚点 `(96, 134)`（`originX = 0.5`）。
  - 资产生产链路：已验证通过本机 Codex CLI 内置 `image_gen` + Pillow 归一化工具链（`tools/normalize-sprites.py`、`tools/normalize-stages.py`）生产并接入 `public/assets/`。
- **2.5D 舞台与可读性**：严格保留上方 ~60% 视差背景（天空 / 远景 / 中景）+ 下方 ~40% 平坦横向可行走地面带，确保人物/刀光与背景保持高对比度，HUD 采用深色玻璃 + 香槟金 `#d8bf8c` 强调并让出中央战斗视野。

## 9. 资产清单（玩法角色 / 场景 → 概念基准 → 二期生产资产）

| 类别 | 概念定调基准 | 二期正式生产规格与运行时去向 | 来源 / 状态 |
|---|---|---|---|
| **剑魂（人物与动作）** | 已定稿方案 C：`swordmaster-v3-shadow-duelist.png` | `public/assets/actors/swordmaster-c.png`（`192×144` × 20 帧透明底图集，锚点 `(96, 134)`：`idle` / `run` / `attack` 4 帧 / `uppercut` / `thrust` / `drawSlash` / `cast` / `jump` / `fall` / `hit` / `down`），经 `PreloadScene` → `ActorSprite` 接入 | ✅ 已生产并接入 |
| **狂战士 / 阿修罗** | 延后（待剑魂验收通过） | 延用同规格精灵表；当前保留 `ActorLibrary` 程序化像素小人回退 | 程序化回退中 |
| **修炼道场（训练场）** | `canvas/assets/concepts/scene-training-dojo.png` | `public/assets/stages/training/{backdrop,floor}.png`（横向镜像无缝视差图层），经 `PixelStage` 接入 | ✅ 已切图并接入 |
| **幽灵列车（核心副本）** | `canvas/assets/concepts/scene-ghost-train.png` | `public/assets/stages/ghost-train/{backdrop,floor}.png`（横向镜像无缝视差图层 + 保留青雾），经 `PixelStage` 接入 | ✅ 已切图并接入 |
| **城镇街道（主城）** | `canvas/assets/concepts/scene-town.png` | `public/assets/stages/town/{backdrop,floor}.png`（横向镜像无缝视差图层），经 `PixelStage` 接入 | ✅ 已切图并接入 |
| **技能特效与 HUD** | `docs/design/70/fx/swordmaster.md` | 刀光/剑气/法阵结合 `src/phaser/fx/` 像素特效与主题化 DOM HUD 皮肤 | 二期联调 |

## 10. 一期范围与非目标

- 做：三角色二觉全技能、装备与养成三线、三本完整副本 + 两本精简、版本化存档、Web 预览。
- 不做：升级经验表、SP / TP 加点、仓库扩展、交易、任务链、多人。

## 11. 文档索引

- `docs/design/70/main-design.md`（方向 / 键位 / 流程 / 存档清单）、`formulas.md`、`characters/*.md`、`dungeons.md`、`equipment.md`、`sources.md`
- `docs/architecture.md`（分层、坐标、循环、事件、调参、存档、OhMyGame 契约）
- `HANDOFF.md`（项目背景与约束）、`AGENTS.md`（工程约定）
