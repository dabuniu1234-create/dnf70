# DNF70 风格横版动作游戏 · Web 原型

DNF 70 版本风格的 2.5D 横版动作游戏，第一期目标「三大支柱最小可玩版」：剑魂 / 狂战士 / 阿修罗二觉全技能、异界套 / 传承 / 强化 / 增幅 / 附魔、异界副本 / 海上列车 / 真野猪、版本化存档。

- 技术：Phaser 3 + TypeScript + Vite + vitest（pnpm）
- 美术：一期全部代码绘制的**原创灰盒**，不使用任何 DNF 官方素材，只借鉴玩法与数值
- 工程：按 OhMyGame 规范（iframe 自适应、调参面板、试玩桥），结构见 [docs/architecture.md](docs/architecture.md)

## 当前状态（脚手架 + 战斗核心）

- 规则层 `src/sim`：60Hz 固定步长、种子 RNG、事件总线、可改键输入映射、2.5D 移动 / 跳跃、三轴命中判定、调参解析
- 战斗核心 `src/sim/core` + `src/sim/combat`：实体状态机、帧数据（起手 / 有效 / 收招 / 多段 / 取消窗）、技能运行时（冷却 / MP / 蓄力 / 位移 / 投射物 / 区域 / 抓取 / Buff）、命中结算（伤害接口 / 顿帧 / 击退 / 浮空 / 倒地 / 起身无敌 / 霸体破除）、buff 运行时、异界套修改器接口——接口见 [docs/api/combat.md](docs/api/combat.md)
- 表现层 `src/phaser`：Boot / Preload / Menu / Game，Game 现在是**训练场**：剑魂 stub（普攻三段 + Z 上挑 / A 三段斩 / S 流心刺 / D 拔刀斩 / F 幻影剑舞 / G 破空拔刀斩）打木桩，有飘字、顿帧、击退、镜头震动、冷却遮罩
- DOM 覆盖层 `src/ui`：主菜单、HUD（HP / MP / 7 格技能槽 / 调试读数）、触屏虚拟键
- 数据 `src/data`：角色 3、地下城 5、剑魂技能 9、buff 3（占位，`stub` 标记）
- 93 个 vitest 用例；`pnpm typecheck && pnpm test && pnpm build` 全过

## 运行

```bash
pnpm install
pnpm dev          # 开发服务器（手动调试用）
pnpm test         # 规则层测试
pnpm build        # 产 dist/，任意静态托管可预览
pnpm preview      # 本地预览 dist/
```

## 操作（默认键位，可在设置中改键）

| 键 | 功能 |
|---|---|
| ← → | 横向移动 |
| ↑ ↓ | 纵深移动（DNF 式地面带） |
| C | 跳跃 |
| X | 普攻（连按三段） |
| Z A S D F G | 技能栏：上挑 / 三段斩 / 流心：刺 / 拔刀斩（按住蓄力）/ 幻影剑舞 / 破空拔刀斩 |
| Esc | 返回菜单 |
| Enter / Space（菜单） | 开始 |

触屏设备会显示虚拟方向键与「跳 / 攻」按钮。

## 调参（OhMyGame Tune 面板）

`public/tuning.json` 里的 9 个参数（移速、跳跃高度、重力、顿帧、击退、镜头平滑……）可在运行时通过 `window.__OHMYGAME_TUNING__.set(id, value)` 修改并立即生效。

## 文档

- [docs/architecture.md](docs/architecture.md) — 分层、2.5D 坐标与判定、循环、事件、调参、存档、OhMyGame 契约
- [docs/api/combat.md](docs/api/combat.md) — 战斗核心接口：实体 / 状态机 / 帧数据 / 技能 / 命中结算 / 事件 / 场景接入
- [docs/design/70/](docs/design/70/) — 研究员整理的数值 / 机制（唯一数值依据）
- [canvas/documents/index.md](canvas/documents/index.md) — 主设计文档
- [AGENTS.md](AGENTS.md) — 工程约定
