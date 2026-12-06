# AGENTS.md · 本项目的工程约定（所有成员与 AI 代理必读）

> 一句话：DNF 70 版本风格横版动作游戏的 Web 期实现，Phaser 3 + TypeScript + Vite + vitest，原创灰盒美术，按 OhMyGame 工程规范搭建。
> 结构依据 `docs/architecture.md`；数值 / 机制依据 `docs/design/70/*.md`；交接背景见 `HANDOFF.md`。

## 1. 命令

```bash
pnpm install                 # 依赖（registry 已指向 npmmirror）
pnpm dev                     # 本地开发（只给人手动用；代理不要留着 dev server）
pnpm typecheck               # tsc --noEmit（strict）
pnpm test                    # vitest run（93 个用例）
pnpm sim                     # 只跑规则层测试
pnpm build                   # typecheck + vite build → dist/（相对路径，可直接静态托管）
pnpm preview                 # 预览 dist/
```

提交前必过：`pnpm typecheck && pnpm test && pnpm build`。
OhMyGame 预览 / 发布由 OhMyGame 自己执行 `dev`（注入 HOST / PORT）与 `build`，**代理不要启动或遗留 dev server**，需要验证就跑一次性命令。

## 2. 目录约定

| 路径 | 放什么 | 硬规则 |
|---|---|---|
| `src/sim/` | 规则层：循环、RNG、事件、输入映射、玩家、判定、调参解析；`core/`（实体 / 状态机 / 帧数据 / buff / 刚体）与 `combat/`（技能运行时 / 命中结算 / 顿帧 / 投射物 / 区域） | **禁止** import phaser；**禁止** 访问 window / document / localStorage / fetch（`purity.test.ts` 守护）；接口见 `docs/api/combat.md` |
| `src/data/` | 数据表：角色、地下城、技能（`skills/`）、buff、训练场配置（后续：装备、怪物、物品） | 同上；id 永不改 |
| `src/save/` | 版本化存档规则（结构、校验、迁移链） | 同上；localStorage 读写放 `src/ui/storage.ts` |
| `src/phaser/` | 表现层：场景、灰盒绘制、2.5D 投影、特效 | 只读规则状态、只订阅事件；不写 DOM |
| `src/ui/` | DOM 覆盖层：HUD、菜单、触屏、样式、存储适配器 | 唯一能直接碰 DOM 的地方；不 import phaser |
| `src/tuning.ts` / `src/playtest.ts` / `src/main.ts` | 浏览器胶水 | 不写游戏逻辑 |
| `public/tuning.json` | 调参文件 | 用 fetch 读，别 import |
| `docs/` | 架构、接口、研究员数值文档 | 改结构必须同步 `docs/architecture.md` |
| `canvas/` | OhMyGame 画布（主设计文档 `canvas/documents/index.md`） | 看板用 OhMyGame `canvas_edit` 改，不手写 boards |

规则层时间一律用 **tick**（60Hz 步数），不用真实时间。坐标：x 横向、y 纵深（0 后 → 前）、z 高度；命中 = 三轴同时重叠；渲染 `screenY = groundY + y - z`，按 y 排序。
战斗：技能只填 `SkillDef` 数据（`src/data/skills/*`），施放 / 判定 / 结算全在 `CombatWorld`；新技能先看 `docs/api/combat.md` §9。

## 3. OhMyGame 契约

- 游戏跑在任意尺寸的 iframe 里：画布铺满 `#game-root`（fixed），随尺寸重排；**不得横向溢出**；面板用 `max-width: calc(100vw - …)`。
- 支持键盘 + 指针 + 触屏（`src/ui/touch.ts` 在粗指针设备显示）。
- `public/tuning.json` + `window.__OHMYGAME_TUNING__.set(id, value)`：调参新值必须立即生效（每次使用重新 `resolved()`）。
- `window.__OHMYGAME_PLAYTEST__`（`src/playtest.ts`）：`snapshot()` 返回纯数据、`reset()`、`setSeed(seed)`、`step(ms)`；合并不替换已有对象；正常玩法不得依赖它。
- `build` 产物 `dist/` 使用相对路径（`base: './'`）。
- **不要留下运行中的 dev server 或后台进程。**

## 4. 内容约束

- **不使用任何 DNF 官方素材**（贴图 / 音乐 / 动画 / 图标 / 字体）。一期全部代码绘制灰盒，只借鉴玩法与数值。
- 数值与机制唯一依据 `docs/design/70/*.md`；文档未就绪处做机制骨架、数值留接口并标注。
- 注册表（`src/data/characters`、`src/data/dungeons`）里 `stub: true` 的条目由对应成员替换内容，**id 不改**。

## 5. 写文件与提交

- 中文文件只用 write / edit 工具写（UTF-8 无 BOM）；**禁止** PowerShell `Set-Content` 写含中文的源码。
- 小步 git 提交，提交信息中文、动词开头（feat / fix / chore / docs）。
- 只改自己任务范围内的路径；需要改公共文件时在任务输出里记录原因与改动。
- 测试：新增规则逻辑必须带 vitest；表现层改动用 OhMyGame `game_use` 真实输入 + 截图验证，不要凭 build 成功就宣称「已验证」。

## 6. 环境备忘

Node v26（`E:\Tools\Node.js`）、pnpm 12（设置在 `pnpm-workspace.yaml`）、npm 只走 npmmirror（`.npmrc`）。
本机代理 karing 常没开，访问 GitHub / npmjs 会立刻失败；镜像直连可用。
