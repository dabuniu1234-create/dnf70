# DNF70 风格横版动作游戏 · Web 原型

DNF 70 版本风格的 2.5D 横版动作游戏，第一期目标「三大支柱最小可玩版」：剑魂 / 狂战士 / 阿修罗二觉全技能、异界套 / 传承 / 强化 / 增幅 / 附魔、异界副本 / 海上列车 / 真野猪、版本化存档。

- 技术：Phaser 3 + TypeScript + Vite + vitest（pnpm）
- 美术：一期全部代码绘制的**原创灰盒**，不使用任何 DNF 官方素材，只借鉴玩法与数值
- 工程：按 OhMyGame 规范（iframe 自适应、调参面板、试玩桥），结构见 [docs/architecture.md](docs/architecture.md)

## 当前状态（脚手架）

- 规则层 `src/sim`：60Hz 固定步长、种子 RNG、事件总线、可改键输入映射、2.5D 移动 / 跳跃、三轴命中判定、调参解析
- 表现层 `src/phaser`：Boot / Preload / Menu / Game 场景，灰盒房间与人形，按纵深排序的 2.5D 投影
- DOM 覆盖层 `src/ui`：主菜单、HUD（血条 / 调试读数 / 按键提示）、触屏虚拟键
- 注册表 `src/data`：三个角色、五个地下城的占位条目（`stub: true`）
- 54 个 vitest 用例；`pnpm typecheck && pnpm test && pnpm build` 全过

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
| X | 攻击 |
| Esc | 返回菜单 |
| Enter / Space（菜单） | 开始 |

触屏设备会显示虚拟方向键与「跳 / 攻」按钮。

## 调参（OhMyGame Tune 面板）

`public/tuning.json` 里的 9 个参数（移速、跳跃高度、重力、顿帧、击退、镜头平滑……）可在运行时通过 `window.__OHMYGAME_TUNING__.set(id, value)` 修改并立即生效。

## 文档

- [docs/architecture.md](docs/architecture.md) — 分层、2.5D 坐标与判定、循环、事件、调参、存档、OhMyGame 契约
- [docs/design/70/](docs/design/70/) — 研究员整理的数值 / 机制（唯一数值依据）
- [canvas/documents/index.md](canvas/documents/index.md) — 主设计文档
- [AGENTS.md](AGENTS.md) — 工程约定
