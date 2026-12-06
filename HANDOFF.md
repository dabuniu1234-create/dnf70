# DNF 风格横版动作游戏 · 项目交接

> 2026-12-06 建立；当晚由 AI 团队（AgentTeams，8 角色）完成一期大部分基础。本文给接手的人（包括协作者）看，读完即可开工。当前状态表见 [README.md](README.md)。

## 1. 目标

做一款**自己的** DNF 70 版本风格 2.5D 横版动作游戏，单机离线可玩。核心体验：连招、技能、打击判定、刷图。用户是十多年 DNF 老玩家，主要靠 AI 写代码，节奏小步快跑：每一步都做出能玩的东西。

**版本口径**（用户 2026-12-06 确认）：世界观 / 装备 / 副本 / 等级上限 = 70 版本末期；技能 = 二觉完全体（剑神 / 帝血弑天 / 天帝，数值取 85 版本公开数据）。因为二觉在史实上是 85 版本才实装的，70 版本只有一觉——这是刻意混合。

**当前聚焦**（用户 2026-12-06 晚决定）：**先把剑魂做到完整可玩、用户验收通过**，狂战士 / 阿修罗暂停。

## 2. 硬约束（不可违反）

- **不使用任何 DNF 官方素材**（贴图 / 音乐 / 动画 / 图标 / 字体 / 截图裁切）。美术全部程序化像素绘制（代码生成）；只借鉴玩法、数值与技能视觉特征（文字描述）。
- 不涉及破解 DNF 客户端、逆向官方协议或架设私服，不下载泄露客户端。
- 数值 / 机制唯一依据 `docs/design/70/*.md`（每条带来源与置信度）；文档没有的标 ※ 设计值，不要凭空编。

## 3. 用户明确要求的功能

- **存档是最终版本硬性要求**：等级 / 属性 / 技能 / 装备等进度必须持久化，退出重进不丢。Web 期用 localStorage 版本化存档即可；Godot 版本需文件存档 + 迁移。清单见 `docs/design/70/main-design.md §7`。
- **键位按原版 DNF 默认**：X 攻击 / C 跳跃 / Z 指令技能 / 快捷栏 1 = ASDFGH / 快捷栏 2 = QWERTY / I 背包 / K 技能窗口 / M 状态窗口（含选图）/ Space 受身 / Esc 菜单。可自定义（冲突交换），**按角色保存**，不因重启重置。已实现（`src/sim/keybinds.ts`、`src/ui/keybind-store.ts`）。
- **画面要对得起原版**：用户看过色块灰盒后明确不满意；正在做程序化像素风升级（场景 / 角色动画 / 技能特效 / HUD 皮肤），技能效果按 `docs/design/70/fx/*.md` 视觉规格表实现，用户会逐条核对像不像。
- 先 Web（用户要实时在浏览器测试），后期沉淀到 Godot 4。

## 4. 技术栈与结构

Phaser 3.90 + TypeScript（strict）+ Vite 7 + vitest 3，pnpm 12，Node v26。分层硬规则（有纯度测试守护）：

| 目录 | 职责 |
|---|---|
| `src/sim/` | 规则层纯 TS：禁止 import phaser / DOM。`core` 战斗核心 · `combat` 技能运行时 · `stats` 属性与伤害公式 · `skills/<角色>` 角色行为 · `equipment` 装备 · `dungeon` 副本 · `keybinds` 键位 |
| `src/data/` | 数据表：角色 / 技能 / 装备 / 副本 / 怪物 / buff |
| `src/phaser/` | 表现层：只读规则状态、订阅事件。`pixel/` 像素舞台与小人物 · `fx/` 技能特效 |
| `src/ui/` | DOM 覆盖层（唯一碰 DOM 的地方）：HUD / 菜单 / 面板 / 键盘设置 / 触屏 |
| `src/save/` | 版本化存档规则（结构 / 校验 / 迁移链） |
| `docs/` | `architecture.md` · `api/*` 接口 · `design/70/` 数值与机制 · `reports/` |

坐标：x 横向、y 纵深、z 高度；命中 = 三轴重叠；时间一律 tick（60Hz）。详见 `docs/architecture.md`、`AGENTS.md`。

## 5. 现在能玩什么

`pnpm dev` 后：标题 → 选角 → 城镇（赛丽亚 / 凯丽 / 克伦特）→ M 选图 → 训练场 / 幽灵列车 → 战斗 → Esc 暂停 / 键盘设置 → 结算 → 回城。

训练场（剑魂）：X 普攻四段、ASDFGH + QWERTY + Z 十三格技能、**Tab / 1–4 切 4 页技能栏、F1–F5 换武器（光 / 太 / 巨 / 短 / 钝变体）、Space 受身**。操作说明见 `docs/api/ui.md §5.1`。

## 6. 各模块进度与接手清单（2026-12-06 22:05）

| 模块 | 状态 | 接手要做 |
|---|---|---|
| 资料 / 公式 / 战斗核心 / UI 流程 | ✅ 完成 | — |
| **剑魂** | ✅ 规则层 + 训练场接线完成（`79f0367`） | 等用户试玩验收；按反馈调手感 |
| 狂战士 | ✅ 规则层，**暂停** | 训练场未接线（GameScene 按 launch.character 选世界；berserker.md §6.5 有接法） |
| 阿修罗 | ⏸ 仅资料 | 按剑魂目录结构实现（`docs/design/70/characters/asura.md`） |
| 装备系统 | 🔧 80% | 防具数据 / 注册表 / 单测半成品已入库；收口 + `docs/api/equipment.md`；强化 / 增幅 / 附魔面板接 UI |
| 副本框架 + 幽灵列车 | 🔧 70% | 无头试玩 Boss 房平衡（最后两处改动未验证：先跑 `pnpm exec vitest run src/sim/dungeon/debug.test.ts`）；补单测；`docs/api/dungeon.md`；DungeonScene + 在 `config.ts` 注册、`GameScene.create` 按 `launch.mode==='dungeon'` 转发 |
| 其余 4 本副本 | ⏳ stub | 海贼 / 真野猪 / 蠕动之城 / 哥布林王国 |
| 背包 / 技能窗 / 选图 | ✅ 骨架 | 强化增幅附魔面板；穿脱后面板重算（表现层 heroStatsFor 重 spawn） |
| 存档 + 掉落 | 🔧 | 键位已按角色存；SaveData 全量结构（§7.1）、迁移链、loot 表待做 |
| 像素美术 | 🔧 | 舞台 + 小人已上线；技能特效 `src/phaser/fx/` 进行中，按 `fx/*.md` 规格表 |
| 集成 / 还原度审查 | ⏳ | `pnpm sim` 无头模拟、交付报告、对照设计文档逐项核对 |

**已知核心遗留**：无。`combat.ts` 冲刺残留已修。测试基线：typecheck 0 错、build 通过、462 用例 3 失败（幽灵列车无头平衡）。

## 7. 本机环境（Windows 11，中文）

- Node v26.13.1（`E:\Tools\Node.js`）、pnpm 12、Git 2.56、Python 3.13。
- npm 只走 npmmirror（`.npmrc`）；本机代理 karing（127.0.0.1:3067）经常没开，访问 GitHub / npmjs 会立刻失败，国内站点直连。
- **DSH 的 pwsh 是 Windows PowerShell 5.1**：`Invoke-WebRequest` 加 `-UseBasicParsing`；读中文加 `-Encoding UTF8`；**不要用 `Set-Content -Encoding UTF8` 写含中文文件**（会带 BOM），用编辑器或 `[IO.File]::WriteAllText`。
- OhMyGame 已装（`D:\onmygame\OhMyGame\`），其 MCP 已接入 DSH（捆绑包在 `tools/dsh-ohmygame-studio-mcp/`，不入库）；但尚未在 OhMyGame 里建项目指向本目录。

## 8. 用户偏好

- 中文交流，直接说结论。安装任何软件前先问装到哪个目录（开发工具统一 `E:\Tools\<名称>`）。
- UI 审美：深色玻璃拟态 + 香槟金强调（全局 skill `hao-glass-ui`）；游戏菜单 / HUD 可参考，战斗画面以清晰可读为先。
- 额度：两条智谱路由，max 账号 ≈ pro 的 2.2 倍，以 max 为主；多智能体并行时曾两次撞限额（1308 额度耗尽、1302 速率限制），监控脚本见 git 历史（`tools/quota_monitor.py`，已移出库）。
