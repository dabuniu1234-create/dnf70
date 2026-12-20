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

- 借鉴官方玩法与数值。
- 数值与机制唯一依据 `docs/design/70/*.md`；文档未就绪处做机制骨架、数值留接口并标注。
- 注册表（`src/data/characters`、`src/data/dungeons`）里 `stub: true` 的条目由对应成员替换内容，**id 不改**。
- **新角色 / 新职业技能图标规范（硬规则）**：所有职业的专有主动、Buff、被动以及快捷栏共用技能图标，**一律 1:1 采用 DNF 端游原版技能图标还原**，禁止使用无法辨认的自绘/通用占位图：
  - 优先从 DFO Wiki（`wiki.dfo-world.com`）按 MediaWiki MD5 直链规则（`images/<md5[0]>/<md5[0:2]>/<Filename>`）拉取原版 `28×28` 图标，清理边角 `1px` 亮白杂点后以 `NearestNeighbor` 精确 2× 放大至 `56×56` PNG；
  - 存放到 `public/assets/icons/skills/<职业前缀>_dnf_<技能>.png`（独立前缀，**不得覆写**其他职业共用旧文件），并在 `src/data/icons.ts` 全量映射；交付前必须生成中文标签对照表肉眼核验无错配、无缺失。
- **全局默认键位铁律**：鬼剑士全职业公共默认键位固定为 `X` 普攻、`Z` 上挑（`COMMAND_SLOT = 13`）、`C` 跳跃，**禁止修改**公共 `DEFAULT_KEYMAP.command`、`SLOT_KEYS[13]` 或在 `normalizeKeybinds` 中强迁 `KeyZ`；单职业个性化键位仅写入 `public/personal-preset.local.json` 对应职业条目。
- **职业立绘 / 觉醒插画（Cut-in）统一布局铁律**：
  - 所有职业的进图 Buff、主动 Buff、一觉 / 二觉等 Cut-in 立绘插画，**一律统一放置在左下角血条（HP/MP 球）正上方安全区域（不要贴边，立绘中心对齐血球上方约 `x ≈ 14%~15%`、底边留出与血球顶部的缓冲间距，缩放到紧凑不遮挡血球与中央主战斗/大招演出视野）**，技能名印记紧跟立绘底部（血球正上方）；
  - **禁止**将任何职业的 Cut-in 插画摆放在画面正中央或大招演出中心，避免遮挡角色本体与技能特效。
- **全职业技能视觉 1:1 高清美术绘制标准（硬规则，所有职业统一遵守；完整标杆拆解与体检自查清单见 [vfx-gold-standard.md](docs/design/70/vfx-gold-standard.md)）**：
  1. **严禁廉价 Canvas 几何涂鸦替代核心特效**：凡具象技能特效（月牙斩、火焰波浪/烈焰墙、冰刺/冰霜爆炸、法阵、能量漩涡、球形护罩、天雷光柱、雷球、法身/召唤物、邪眼、武器坠击等），一律使用高清透明美术 PNG（`public/assets/fx/<职业前缀>_*.png`，注册于 `src/phaser/assets.ts`），禁止用 Canvas 2D 线条/折线/圆形/梯形硬画代替美术资产；
  2. **端游参考拆帧 + 纯黑底生成 + 发光反预乘抠图**：先对端游参考视频/GIF 抽帧比对，再在纯黑底（`#000000`，四周留足安全边距防裁切）批量生成高清 2D 街机特效原图；发光能量类采用「最大通道亮度平滑映射 Alpha + RGB 反预乘提亮 + 边缘羽化」抠图，实色/深轮廓类（如写实魔眼、水墨法身、武器）保留暗部细节仅去黑底；新资产须叠在模拟实战木地板暖棕底色上拼接触表**逐张肉眼审图**，不合格当场返工；
  3. **2.5D 地面法阵防翘起结构**：地面圆形法阵、漩涡、冲击环在旋转时，禁止直接对压扁（`scaleY < scaleX`）的 `Image` 施加 `angle` 旋转；统一使用「外层 `Container` 固定 `scaleY ≈ 0.40~0.44` 透视压扁 + 内层正圆 `Image` 自由自转」；
  4. **大型法身 / 召唤物水墨高对比 + 2D 分体骨骼**：叠在高亮法阵/雷光上方的大型法身/巨人，须压深玄墨主体轮廓并保留锐利高光描边，以 `NORMAL` 实色混合渲染（禁止无脑 `ADD` 导致过曝泛白糊屏）；凡有明显肢体动作（张臂聚怪、合拳抱拳、挥斩重砸）的大型法身，**禁止**非等比拉伸 `scaleX / scaleY` 压扁变形，须按关节拆分为「躯干 + 独立左/右臂」等分体透明 PNG（关节处保留柔和重叠防断缝），放进 `Container` 等比缩放并绕肩/肘关节真实旋转；
  5. **规则与表现同源 + 实机逐帧截屏验收**：范围、速度、多段节奏、聚怪与浮空轨道从 `src/data/` 同源驱动规则层与特效层；改完必过 `typecheck + test + build`，并在修炼场实机触发每个改动技能的高潮帧截屏拼图**亲眼复核**（Console 0 报错、Network 0 个 404）后方可交付。

## 5. 写文件与提交

- 中文文件只用 write / edit 工具写（UTF-8 无 BOM）；**禁止** PowerShell `Set-Content` 写含中文的源码。
- 小步 git 提交，提交信息中文、动词开头（feat / fix / chore / docs）。
- 只改自己任务范围内的路径；需要改公共文件时在任务输出里记录原因与改动。
- 测试：新增规则逻辑必须带 vitest；表现层改动用 OhMyGame `game_use` 真实输入 + 截图验证，不要凭 build 成功就宣称「已验证」。

## 6. 环境备忘

Node v26（`E:\Tools\Node.js`）、pnpm 12（设置在 `pnpm-workspace.yaml`）、npm 只走 npmmirror（`.npmrc`）。
本机代理 karing 常没开，访问 GitHub / npmjs 会立刻失败；镜像直连可用。

## 7. 工作区空间与临时缓存清理硬机制（防止工作区无限膨胀）

为避免本地工作区反复膨胀到 2GB+，所有代理与脚本必须遵守以下 4 条防膨胀规则：

1. **禁止在工作区 `out/` 下创建 Chrome 用户目录（`--user-data-dir`）**：
   - 验证脚本（Playwright / CDP / Headless Chrome）必须将 `--user-data-dir` 指向系统临时目录（`os.tmpdir()` / `%TEMP%`），并追加 `--disable-component-update --disable-background-networking`（阻止 Chrome 自动下载 35MB 的 `optimization_guide_model_store/model.tflite`）；
   - Windows 下结束 Chrome 进程后须等待 `500~1000ms`（待 GPU/Crashpad 子进程释放文件锁）再 `rmSync(..., { recursive: true, force: true, maxRetries: 5, retryDelay: 250 })`，禁止用空 `catch {}` 静默遗留 40~76MB 的 `out/chrome-*` 垃圾目录。
2. **一次性验证产物用完即清（`out/` 零残留）**：
   - 临时截屏、录屏、GIF、接触表优先写入代理会话 `scratch/` 目录，不堆在工作区 `out/`；
   - 若脚本必须在 `out/` 产出临时文件或根目录临时日志（`out-*.txt`），验收完成交付前**必须清理**，避免 `out/` 长期留存上百 MB 历史验证截图。
3. **`dist/` 按需保留，禁止当作长期缓存堆积**：
   - `vite build` 会将整份 `public/assets/`（约 200MB）完整复制进 `dist/`；日常跑 `pnpm dev` 不依赖 `dist/`。仅在需要发布静态包或 `pnpm preview` 时保留 `dist/`，其余验证构建后可按需清理。
4. **Git 中断废包定期巡检（`.git/objects/pack/tmp_pack_*`）**：
   - 本机若遇网络波动或进程中断，`git` 会在 `.git/objects/pack/` 残留带 Windows 只读属性的 `tmp_pack_*` 废包（几十 MB 且不会自动回收）；当 `.git` 异常膨胀时，确认无并发 Git 写入后去掉只读位清理陈旧 `tmp_pack_*` 或执行 `git gc`。
