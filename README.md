# DNF70 风格横版动作游戏 · Web 原型

DNF 70 版本风格的 2.5D 横版动作游戏，单机离线可玩。目标「完美还原 70 版本末期」：剑魂 / 狂战士 / 阿修罗二觉全技能、异界套 / 65 传承 / 蓝白紫粉 / SS 装备与强化 / 增幅 / 附魔、异界 / 海上列车 / 真野猪副本、等级与装备等进度可存档。

- **技术**：Phaser 3 + TypeScript + Vite + vitest（pnpm）
- **美术**：100% 原创高精复古像素图集 + 多层视差场景 + 程序化像素特效 / 回退层，不使用任何 DNF 官方素材，只借鉴玩法、数值与技能视觉特征
- **口径**：世界观 / 装备 / 副本 / 等级上限 = 70 版本；技能 = 二觉完全体（数值取 85 版本公开数据），详见 [docs/design/70/main-design.md §0](docs/design/70/main-design.md)
- **工程**：按 OhMyGame 规范搭建（iframe 自适应、Tune 调参面板、试玩桥），结构见 [docs/architecture.md](docs/architecture.md)，约定见 [AGENTS.md](AGENTS.md)

## 快速开始

```bash
pnpm install                                # 依赖（.npmrc 已指向 npmmirror；Node ≥ 20.19，pnpm ≥ 12）
pnpm dev                                    # 开发服务器（默认 http://127.0.0.1:5173/）
pnpm typecheck && pnpm test && pnpm build   # 提交前校验
pnpm sim                                    # 只跑规则层测试
pnpm preview                                # 预览 dist/ 构建产物（默认 http://127.0.0.1:4173/）
node tools/ui-smoke.mjs                     # 可选：Chrome 无头全流程冒烟（零依赖）
```

## 操作（当前默认键位，Esc → 键盘设置 可改键并按角色保存）

| 键 | 功能 |
|---|---|
| W A S D | 移动（W/S 为纵深移动，DNF 式 2.5D 地面带） |
| X | 普通攻击（连按） |
| C | 跳跃 |
| **1 2 3 4 5 6** | 技能快捷栏 1（6 格） |
| **7 8 9 0 - =** | 技能快捷栏 2（6 格） |
| Z | 指令技能槽 |
| Space | 受身 / 倒地起身（城镇中与附近 NPC 或传送阵交互） |
| Tab / Shift+Tab | 剑魂训练场切换技能页（共 2 页：基础 / 觉醒） |
| F1 – F5 | 剑魂训练场切换五系武器（光剑 / 太刀 / 巨剑 / 短剑 / 钝器） |
| I / K / M | 背包装备栏 / 技能窗口 / 状态窗口·选图 |
| Esc | 暂停菜单（含键盘设置） |

## 当前状态（2026-12-08）

| 模块 | 状态 | 说明 |
|---|---|---|
| 资料研究 | ✅ | [docs/design/70/](docs/design/70/)：三角色 / 装备 / 副本 / 公式 / 存档清单 / 技能视觉规格表，每条带来源与置信度 |
| 脚手架 + 战斗核心 | ✅ | 60Hz 固定步长、状态机、帧数据、三轴判定、顿帧 / 击退 / 浮空 / 霸体、技能运行时、buff、修改器（[docs/api/combat.md](docs/api/combat.md)） |
| 属性与伤害公式 | ✅ | 70 版本面板 / 伤害公式逐乘区 breakdown（[docs/api/stats.md](docs/api/stats.md)、[formulas-impl.md](docs/design/70/formulas-impl.md)） |
| 剑魂（剑神） | ✅ 核心与训练场可玩 | 15 主动 + 普攻四段；流心系列已删；Buff 常驻；数值按 Boss 40% 方案（[swordmaster-rebalance-spec.md](docs/design/70/swordmaster-rebalance-spec.md)，Boss 10 000 血口径，技能栏两页）；高精精灵表 `swordmaster-c.png`（20 帧）与像素技能特效引擎（`src/phaser/fx/`）已接入训练场 |
| 狂战士（帝血弑天） | 🔧 规则层 + 高清行走/待机 | 22 项技能 + 血气机制规则层已完成，2× 高清 4 帧待机与奔跑图集已落地；训练场 / 攻击动作 / 特效待接线 |
| 阿修罗（天帝） | 🔧 高清行走/待机 | 已有资料与视觉规格表，2× 高清 4 帧待机与奔跑图集已落地；规则层仍为 `stub: true` 占位 |
| 装备系统 | 🔧 80% | 品级 / 异界套 / 传承 / SS / 强化 / 增幅 / 附魔 / 背包规则层与测试已写，部分防具 / 武器 / 异界套 / 附魔卡片条目仍标 `stub: true`，待收口并接 UI |
| 副本框架 + 幽灵列车 | 🔧 70% | 房间流转 / 门槛 / 评分 / 怪物 AI / Boss 控制器 / 无头机器人已有；Boss 房无头平衡（3 条基线用例）与实机 `DungeonScene` 待收口 |
| 其余 4 本副本 | ⏳ | 海贼（海上列车）/ 真野猪 / 蠕动之城 / 哥布林王国（数据表 `stub: true`） |
| UI 流程与城镇 | ✅ | 标题 → 选角（含随机命名）→ 可横向卷轴城镇（8 位 NPC：赛丽亚 / 凯丽 / 克伦特 / 林纳斯 / G.S.D / 罗莉安 / 达芙妮 / 歌兰蒂斯 + 右侧传送阵）→ 进本 → HUD 14 格 → 暂停 / 改键 → 结算 |
| 背包 / 技能窗 / 选图 | ✅ 骨架 | 可穿脱 / 查看 / 选图；穿脱重算面板与强化 / 增幅 / 附魔操作面板待接入 |
| 存档 + 掉落 | 🔧 | 键位已按角色存 localStorage；`src/save/` 全量 `SaveData` 结构、迁移链与掉落入包持久化待补全 |
| 像素美术与资产管线 | 🔧 | 二期高精像素图集（剑魂方案 C、狂战/阿修罗 2× 待机与奔跑、8 位城镇 NPC、三大核心场景视差层）与概念基准已接入，未覆盖职业 / 怪物 / 副本保留程序化像素回退层 |

## 接下来需要完成的内容（待办路线图）

### P0 · 近期收口与缺陷修复
1. **同步默认键位单元测试**：修复 [src/sim/skills/berserker/\_\_tests\_\_/data.test.ts](src/sim/skills/berserker/__tests__/data.test.ts) 中仍断言旧版 `A..Y` 键位的用例，使其匹配当前 `WASD` + `1..=` 默认键位表。
2. **幽灵列车无头平衡收口**：调优幽灵列车 Boss 房怪物机制与自动试玩 AI，使 `src/sim/dungeon/debug.test.ts`（seed 1 / 11）与 `src/sim/dungeon/dungeon-run.test.ts` 全程通过。
3. **剑魂实机手感和特效验收**：逐条对照 [docs/design/70/fx/swordmaster.md](docs/design/70/fx/swordmaster.md) 验收 15 主动 + 普攻四段的像素刀光 / 剑气 / 法阵 / 觉醒压暗与五系武器切换手感。

### P1 · 核心玩法闭环（副本实机 + 装备养成 + 全量存档）
1. **副本实机化**：实现 `DungeonScene` 并在 `src/phaser/config.ts` 注册，`GameScene` 按 `launch.mode === 'dungeon'` 分流进入副本；接入怪物 / Boss 表现、破招与机制预警提示，并补齐 `docs/api/dungeon.md`。
2. **装备数据收口与城镇养成面板**：补齐 `src/data/equipment/`（`armor.ts`、`weapons.ts`、`sets-otherverse.ts`、`enchants.ts`）中 `stub: true` 条目与 `docs/api/equipment.md`；穿脱装备后实时重算角色面板；落地凯丽强化 / 克伦特增幅 / 附魔 / 商店与修理分解操作界面（及新增 5 位 NPC 对应功能入口）。
3. **全量存档与掉落持久化**：在 [src/save/](src/save/) 完成完整 `SaveData` 结构、校验与版本迁移链（依据 [docs/design/70/main-design.md §7](docs/design/70/main-design.md)），接入 `LootProvider` 掉落表与通关结算金币 / 材料 / 装备入包落盘。

### P2 · 多职业、多副本与视听扩展
1. **狂战士实机接入**：将狂战士规则世界接入训练场与副本流程，补齐攻击 / 技能动作图集与血气像素特效（依据 `docs/design/70/characters/berserker.md`）。
2. **阿修罗实装**：替换 `src/data/characters/index.ts` 中的 `stub: true`，完成阿修罗规则层技能（`docs/design/70/characters/asura.md`）、动作图集与波动像素特效。
3. **其余 4 本 70 版本副本**：依次实装海上列车、痛苦之村列瑟芬（真野猪）、蠕动之城、哥布林王国的数据、怪物 AI、机制与场景视差图层。
4. **怪物资产与视听打磨**：补充怪物 / Boss 专属高精像素图集，补齐原创打击音效与 BGM，细化触屏虚拟键位与任意尺寸 iframe 响应式体验。

### P3 · 集成验收与后期规划
1. **全链路集成与还原度审查**：跑通 `pnpm sim` 全量规则回归，对照 `docs/design/70/*.md` 逐项核对数值 / 机制 / 视觉还原度并输出交付报告。
2. **跨端演进预留**：Web 版核心体验与存档协议稳定后，视需要按相同分层沉淀到 Godot 4。

**已知差距（一期有意留白）**：升级 / 经验表（固定 70 级）、SP / TP 加点、仓库扩展、玩家交易、主线任务链、多人联机。

## 目录

```
src/sim/      规则层（纯 TS，禁止 import phaser / DOM）：core 战斗核心 · combat 技能运行时 · stats 属性公式 · skills/<角色> 角色行为 · equipment 装备 · dungeon 副本 · keybinds 键位
src/data/     数据表：characters 角色 · skills 技能 · equipment 装备 · dungeons 副本 · monsters 怪物 · buffs
src/phaser/   表现层：assets 清单 · scenes 场景 · pixel/ 像素舞台与小人 · fx/ 像素技能特效
src/ui/       DOM 覆盖层：HUD · 菜单 · 面板 · 键盘设置 · 触屏 · 存储适配器
src/save/     版本化存档规则
public/       静态资产（public/assets/{actors,stages}/ 高精像素图集与视差图层 · tuning.json）
canvas/       OhMyGame 画布主设计文档与概念定调图（canvas/assets/concepts/）
docs/         architecture 架构 · api/* 接口 · design/70 数值与机制（唯一依据）· reports 诊断与报告
tools/        像素切图归一化脚本（normalize-*.py）、无头冒烟与美术检查脚本
```

## 协作约定

- 数值 / 机制唯一依据是 `docs/design/70/*.md`；文档没有的标 ※ 设计值，不要凭空编
- 规则层与表现层严格分离（有纯度测试守护）；时间一律用 tick（60Hz）
- 中文文件只用编辑器写（UTF-8 无 BOM）；提交信息中文、动词开头
- 不使用 DNF 官方素材（贴图 / 音乐 / 动画 / 图标 / 字体 / 截图裁切）
- 详见 [AGENTS.md](AGENTS.md)

## 文档索引

- [docs/architecture.md](docs/architecture.md) — 分层、坐标与判定、循环、事件、调参、存档、OhMyGame 契约
- [docs/api/](docs/api/) — combat / stats / keybinds / ui 接口
- [docs/design/70/](docs/design/70/) — 总设计、公式、三角色 / 装备 / 副本数值表、技能视觉规格表、来源
- [docs/reports/](docs/reports/) — 测试失败诊断、美术升级报告
- [HANDOFF.md](HANDOFF.md) — 项目交接背景
