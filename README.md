# DNF70 风格横版动作游戏 · Web 原型

DNF 70 版本风格的 2.5D 横版动作游戏，单机离线可玩。目标「完美还原 70 版本末期」：剑魂 / 狂战士 / 阿修罗二觉全技能、异界套 / 65 传承 / 蓝白紫粉 / SS 装备与强化 / 增幅 / 附魔、异界 / 海上列车 / 真野猪副本、等级与装备等进度可存档。

- **技术**：Phaser 3 + TypeScript + Vite + vitest（pnpm）
- **美术**：全部**程序化像素绘制**（代码生成，不含任何外部图片），不使用 DNF 官方素材，只借鉴玩法、数值与技能视觉特征
- **口径**：世界观 / 装备 / 副本 / 等级上限 = 70 版本；技能 = 二觉完全体（数值取 85 版本公开数据），详见 [docs/design/70/main-design.md §0](docs/design/70/main-design.md)
- **工程**：按 OhMyGame 规范搭建（iframe 自适应、Tune 调参面板、试玩桥），结构见 [docs/architecture.md](docs/architecture.md)，约定见 [AGENTS.md](AGENTS.md)

## 快速开始

```bash
pnpm install          # 依赖（.npmrc 已指向 npmmirror；Node ≥ 22，pnpm ≥ 10）
pnpm dev              # 开发服务器 → 浏览器打开提示的地址
pnpm typecheck && pnpm test && pnpm build   # 提交前必过
pnpm preview          # 本地预览 dist/
node tools/ui-smoke.mjs   # 可选：Chrome 无头全流程冒烟（零依赖）
```

## 操作（原版 DNF 默认键位，Esc → 键盘设置 可改键，按角色保存）

| 键 | 功能 |
|---|---|
| ← → ↑ ↓ | 移动（↑↓ 为纵深，DNF 式 2.5D 地面带） |
| X | 普通攻击（连按） |
| C | 跳跃 |
| **A S D F G H** | 技能快捷栏 1（6 格） |
| **Q W E R T Y** | 技能快捷栏 2（6 格） |
| Z | 指令技能槽 |
| Space | 受身 / 倒地起身 |
| I / K / M | 背包装备栏 / 技能窗口 / 状态窗口·选图 |
| Esc | 暂停菜单（含键盘设置） |

## 当前状态（2026-12-06 晚，一期进行中）

| 模块 | 状态 | 说明 |
|---|---|---|
| 资料研究 | ✅ | [docs/design/70/](docs/design/70/)：三角色 / 装备 / 副本 / 公式 / 存档清单 / 技能视觉规格表，每条带来源与置信度 |
| 脚手架 + 战斗核心 | ✅ | 60Hz 固定步长、状态机、帧数据、三轴判定、顿帧 / 击退 / 浮空 / 霸体、技能运行时、buff、修改器（[docs/api/combat.md](docs/api/combat.md)） |
| 属性与伤害公式 | ✅ | 70 版本面板 / 伤害公式逐乘区 breakdown（[docs/api/stats.md](docs/api/stats.md)、[formulas-impl.md](docs/design/70/formulas-impl.md)） |
| 剑魂（剑神） | ✅ 规则层 | 24 主动 + 9 被动 + 5 武器变体 + 4 页技能栏；96 用例；训练场接线进行中 |
| 狂战士（帝血弑天） | ✅ 规则层 | 22 项技能 + 血气机制；47 用例；训练场未接线（**暂停**） |
| 阿修罗（天帝） | ⏸ 暂停 | 仅有资料与视觉规格表 |
| 装备系统 | 🔧 80% | 品级 / 异界套 / 传承 / SS / 强化 / 增幅 / 附魔 / 背包规则层已写，缺防具数据与单测收口 |
| 副本框架 + 幽灵列车 | 🔧 70% | 房间流转 / 门槛 / 评分 / 怪物 AI / Boss 控制器 / 无头机器人已有；Boss 房平衡与 DungeonScene 待收口 |
| 其余 4 本副本 | ⏳ | 海贼 / 真野猪 / 蠕动之城 / 哥布林王国（数据表 stub） |
| UI 流程 | ✅ | 标题 → 选角 → 城镇 → 进本 → HUD 14 格 → 暂停 / 键盘设置 → 结算；61/61 冒烟 |
| 背包 / 技能窗 / 选图 | ✅ 骨架 | 可穿脱 / 查看 / 选图；强化增幅附魔面板待接 |
| 存档 + 掉落 | 🔧 | 键位已按角色存 localStorage；SaveData 全量结构进行中 |
| 像素美术 | 🔧 | 程序化舞台（8 套主题视差）+ 像素小人绘制器已上线；技能特效按规格表实现中 |
| 集成 / 还原度审查 | ⏳ | 等 t8–t14 |

**已知差距（一期有意留白）**：升级 / 经验（固定 70 级）、TP / EX 技能、PVP、交易、其余异界本。

## 目录

```
src/sim/      规则层（纯 TS，禁止 import phaser / DOM）：core 战斗核心 · combat 技能运行时 · stats 属性公式 · skills/<角色> 角色行为 · equipment 装备 · dungeon 副本 · keybinds 键位
src/data/     数据表：characters 角色 · skills 技能 · equipment 装备 · dungeons 副本 · monsters 怪物 · buffs
src/phaser/   表现层：场景 · pixel/ 像素舞台与小人 · fx/ 特效
src/ui/       DOM 覆盖层：HUD · 菜单 · 面板 · 键盘设置 · 触屏
src/save/     版本化存档规则
docs/         architecture 架构 · api/* 接口 · design/70 数值与机制（唯一依据）· reports 诊断与报告
tools/        冒烟脚本、截图工具
```

## 协作约定

- 数值 / 机制唯一依据是 `docs/design/70/*.md`；文档没有的标 ※ 设计值，不要凭空编
- 规则层与表现层严格分离（有纯度测试守护）；时间一律用 tick（60Hz）
- 中文文件只用编辑器写（UTF-8 无 BOM）；提交信息中文、动词开头
- 不使用 DNF 官方素材（贴图 / 音乐 / 动画 / 图标 / 字体 / 截图裁切）
- 详见 [AGENTS.md](AGENTS.md)

## 文档索引

- [docs/architecture.md](docs/architecture.md) — 分层、坐标与判定、循环、事件、调参、存档、OhMyGame 契约
- [docs/api/](docs/api/) — combat / stats / keybinds / ui / dungeon / equipment 接口
- [docs/design/70/](docs/design/70/) — 总设计、公式、三角色 / 装备 / 副本数值表、技能视觉规格表、来源
- [docs/reports/](docs/reports/) — 测试失败诊断、美术升级对比
- [HANDOFF.md](HANDOFF.md) — 项目交接背景
