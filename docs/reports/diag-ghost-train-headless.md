# 诊断：幽灵列车无头全程（自动试玩）失败

> 范围：只诊断，不改口径、不改源码。所有实验脚本写在临时目录 `scratch-diag/`，已删除；`git status` 干净。
> 复现命令：`pnpm exec vitest run src/sim/dungeon/dungeon-run.test.ts`（9 用例 1 失败，与任务描述一致）。

## 1. 结论

**A 机器人策略问题（主因）+ B 数值问题（次因，Boss 房专属 ※ 设计值）**；C、D 排除。

一句话：英雄不是死在「第 4 房」，而是死在 **Boss 房（roomIndex=4，`roomsCleared=4` 表示前 4 房已清）**；死时 **布鲁 HP 100%**。机器人被布鲁逼到左墙，躲拳头时刚出红框就折返走回去（无滞回）、在爪距内读长技能被锁死，8 次被击（4 拳头 + 4 爪）共 16065 伤害打空 18000 HP。即使把生存问题拿掉，封印柱每根每秒回 1.5%（3 根 = 72000/s）也高于英雄对布鲁的理论 DPS（≈46000/s），Boss 永远打不进二阶段——所以**只修机器人测试也过不了**。

## 2. 证据链

### 2.1 死在哪：Boss 房，不是第 4 号车厢

- `src/sim/dungeon/dungeon-run.test.ts:275` 断言信息 `room=4`；`src/sim/dungeon/dungeon-run.ts:745` `roomsCleared: outcome==='clear' ? 5 : this.roomIndex` → `roomsCleared:4` 即 roomIndex=4。
- `src/data/dungeons/ghost-train.ts:133-142`：rooms[4] = `gt_locomotive` 车头·巨灵布鲁。食灵者车厢是 rooms[3]（:110-131），对应 `docs/design/70/dungeons.md:76`「4 | 待确认 | ※ 食灵者车厢」。
- 实测各房清空时 HP：r0 18000 → r1 17405 → r2 18000 → r3 16700（t=3951 清空，+30% 回满 18000 进 Boss 房，`dungeon-run.ts:71`）。**前 4 房机器人都能过**，迷雾只在 r1 咬了 54 点。

### 2.2 Boss 房逐次受击（seed 70，t=4078 进房，t=6070 死亡，共 1992 tick ≈ 33 s）

| t | 伤害 | 来源 | 受击前状态 | 说明 |
|---|---|---|---|---|
| 4783 | 2295 | 追踪拳头（区域，skillId=null） | down | 拳头 t=4739 落脚下，t=4783 生效 |
| 4890 | 2295 | 巨爪（暴击 1530×1.5） | hit | 4863 同 tick 起手：英雄读 t_bolt(23f) vs 爪起手 24f |
| 4998 | 1530 | 巨爪 | hit | 4973 读 t_freeze_nova(18f)，4975 爪起手 |
| 5105 | 1530 | 巨爪 | hit | 5070 读 t_basic_3(25f)，5082 爪起手 |
| 5203 | 2295 | 拳头 | down | 拳头 5159 落脚下 |
| 5217 | 1530 | 巨爪（打倒地英雄） | hit | 5193 爪起手，拳头击倒后补刀 |
| 5650 | 2295 | 拳头 | down | 拳头 5606 |
| 6070 | 2295 | 拳头 | — | 拳头 6026，致死 |

- 拳头 4/4 全中（9180，占 57%），爪 4 次（6885）。注意 `combat:hit` 里区域伤害 `skillId=null`，日志里会显示成 `basic`，不要误读为普攻暴击。
- 同期英雄对布鲁只打出 1 次 6564（暴击普攻）+ 若干 1 点（t_freeze_nova 是魔法伤害，英雄魔攻 0 → `Math.max(1, …)`），布鲁 HP 1600000 → 1593436 → 被封印柱回满。
- 8 个种子（1/2/3/4/5/11/42/70）复跑：到达 Boss 房的 7 个全部 Boss HP 95–100% 死亡；seed 3 在 r2 w1（黑暗恶灵附身）就死。

### 2.3 为什么拳头必中（机器人无滞回）

逐 tick 轨迹（拳头 #1）：
- t=4740 拳头落在英雄脚下，英雄正在读 t_basic_1（f5）；拳头追踪 12 tick 后锁在 (60,40)（`src/sim/dungeon/mechanics/ghost-train.ts:104-118`：radius 60、trackHeroTicks 12、telegraph 44、150%）。
- t=4749–4771 机器人规则 1 输出 `my=1` 逃离，英雄 y 35 → 110（距区域中心 70）。
- **t=4772 起输入翻成 `my=-1`**：`src/sim/dungeon/testing/autopilot.ts:211-212` `dangerZone()` 用命中判定半径 `radius + hd = 68` 判「是否覆盖」，英雄刚离开 1 px 就不再视为危险，落回规则 5「打最近的怪」→ `ady>6 → moveY 朝布鲁的 y（45）`，而拳头锁定的 y=40 就在那里。英雄从 118 走回 108（距 68）时生效，命中。
- 期间 `mx` 一直 0，英雄全程贴在 x=60（`DEFAULT_BOUNDS.minX`）：规则 1 高区域分支 `autopilot.ts:66` 用 `dzx` 的正负选方向，拳头正好在脚下时 `dzx=0`，`flipX(1)` 在墙边归零；英雄没有横向离开拳头/爪距。

### 2.4 为什么爪必中（读条被锁 + 墙角）

- `src/sim/combat/combat.ts` 全文无 cancel 实现（`cancelFrom/cancelInto` 数据未被使用）；`dungeon-run.ts:351` 施放中 `acting=false`，输入被忽略。测试技能时长 15–32 tick，爪起手 24 tick（`src/data/monsters/ghost-train.ts:117-120`）。
- 布鲁 ai `attackRangeX 110`（`ghost-train.ts:359`）+ 英雄半宽 16 → 停在距英雄 125–126 px（`src/sim/dungeon/ai.ts:369`）；爪 reach 110 从身体前缘伸出（`combat.ts:177`），覆盖到 186 px。英雄普攻 reach 52 + 半宽 16 → 128 px。即：**英雄要打到布鲁必须站在爪距里**，唯一躲法是起手 24 tick 内沿纵深拉开 >33 px（爪深 50/2 + hd 8）。
- 机器人 `inRange = adx <= target.hw + 44 + 16 = 120`（`autopilot.ts:33,119-120`），而布鲁停在 126 → 机器人永远认为自己「够不着」，只前进不普攻（仅 `trySkills` 的 260 px 远放路径会放技能）。实测把 reach 调到 46–70 都仍失败（Boss 85–100%），说明这不是单一参数问题。
- 轨迹 #2：英雄在 y=0（纵深墙）读 t_bolt，布鲁贴到 y=6，`pickSide`（`autopilot.ts:254-259`）在墙边只能反向（朝布鲁），无路可躲。

### 2.5 英雄面板（排除 C）

- `src/sim/dungeon/testing/fixtures.ts:132-137` `TEST_HERO`：HP 18000 / MP 9000 / 物攻 5904 / 暴击 50% / **defense 0**，level 70，无 block。
- `panelOfEntity` 实测：`{hp:18000, physicalAtk:5904, pcrit:0.5, pdef:0, mdef:0}`，走 `src/sim/combat/damage.ts:62-77` 扁平字段拼最小面板路径（设计如此，训练场英雄同款 `src/data/panels.ts:27`、`defense 0`）。
- 与 `docs/design/70/formulas.md:177-184` §7 剑神预设一致：HP 18000、武器物攻 720 × (1+1800/250) = 5904、物暴 50%。§7 没有物防项 → pdef 0。**不是 1 级占位，也没有接线错误。**

### 2.6 单次伤害手算（排除「伤害公式异常」）

- 布鲁物攻 1700（dungeonLevel 65）、巨爪 100%：`computeDamage` → 1530 = 1700 × 1.0 × 等级差 0.9（怪 65 级打 70 级英雄，−2%×5，`src/sim/stats/panel.ts:68`）；暴击 2295。拳头/撕咬 150% → 2295 / 3443。
- 英雄 pdef 若为 20000/30000/53000 → 爪 100% 变 603/463/301（分母 65×200=13000）。即 **pdef 0 让每爪 = 12.75% HP、每拳 = 12.75–19% HP**，7–8 次即死。

### 2.7 排除 D（counterHits）

- `src/sim/dungeon/dungeon-run.ts:238`：默认 `counterHits = (target) => target.team==='enemy' && (state==='attack'||'skill')`，只对怪物生效，怪打读条中的英雄**不**吃 1.25。
- 实验：`makeRun(GHOST_TRAIN,{counterHits:false})` 结果逐字节相同（ticks 6548、hits 20、deaths 1）。受击时英雄 state=hit/down/skill 的伤害与手算一致，无 1.25 痕迹。

### 2.8 B：Boss 房数值让「通关」在数学上不可达

- 封印柱回血 `src/sim/dungeon/ai.ts:334-342` + `src/data/monsters/ghost-train.ts:344` `hpPct 1.5, everyTicks 60`，**每根**柱子每秒回 1.5% × 1.6M = 24000，3 根 = **72000/s**（注释「每秒给布鲁回 1.5%」看起来 intended 是总量）。
- 英雄对布鲁理论 DPS（布鲁物防 20000 → 减免 58.8%）：普攻 4376/暴击 6564，50% 暴击均值 5470，≈15 tick 一刀 → 21880/s；拔刀 94179/15s + 剑舞 321872/45s + 剑气 172532/50s + 剑气弹 21880/8s → 24521/s；合计 **≈46400/s < 72000/s**。柱子清掉后 15 s（`mechanics/ghost-train.ts:24`）再召唤，期间最多打 70 万（44%），然后被 72k/s 回满。
- 实验：给英雄 10M HP + 20 万物防（生存不再是限制），原机器人在 Boss 房 154 s：对布鲁 337k–615k，柱子实际回血 8.4–8.7M（≈55k/s），布鲁最低 76–84%，`phaseIndex` 始终 0（二阶段 / 冲击波 / 破招从未触发）。
- `docs/design/70/dungeons.md:77` 只写机制（封印柱回血可打掉、两阶段 50%），**没有任何怪物数值**；`src/data/monsters/ghost-train.ts:4-6` 自述「全部 ※ 设计值，按机器人无头试玩校准：Boss 约 2~3 分钟」——该校准对 Boss 房不成立（整个副本框架在 `605af80` 一次 WIP 快照入库，该测试在 git 历史里从未绿过，不是 t4 公式接入的回归）。

## 3. 建议修法（最小）

按优先级：

1. **B · 封印柱回血改为总量 1.5%/s**（二选一，都是 ※ 设计值，由副本/怪物负责人定）：
   - `src/data/monsters/ghost-train.ts:344` `hpPct: 1.5` → `hpPct: 0.5`（最小改动，1 行）；或
   - `src/sim/dungeon/ai.ts:337` 金额除以存活柱数（需要 host 侧新增计数，改动更大）。
   改后 24000/s < 46400/s，Boss 理论可在 1–2 分钟内打进二阶段，符合数据文件自述的「2~3 分钟」。
2. **A · 机器人三处（`src/sim/dungeon/testing/autopilot.ts`）**：
   - `dangerZone()`（:204-216）：覆盖判定加滞回余量（如 `radius + hurt.hw + 24`），且区域未结束前保持逃离方向，避免刚出红框就折返。
   - 高区域分支（:58-72）：`dzx≈0` 时横向方向改用「远离最近敌人」而不是 `dzx` 的正负；墙边（x≤minX+40）时优先沿纵深拉开到 ≥ radius+hd+24 再考虑输出。
   - `inRange`（:119-120）：`reach` 改为从英雄普攻 `range.reach`（`run.skills.get(hero.skills.slots[0])`）取，而不是常量 44；另在近战怪处于自身 reach 内且未在施放时，不要起手总帧数 > 20 tick 的技能（`trySkills` :164-179 加一条时长过滤）。
3. **测试侧（不改口径的替代方案）**：如果本期只想让无头用例验证 Boss 机制，可以在 `dungeon-run.test.ts:250` 用 `makeRun(GHOST_TRAIN, { hero: {...TEST_HERO, stats: {...TEST_HERO.stats, defense: 30000}} })`——实验显示单这样**不够**（Boss 仍 100%，见 2.8），所以必须配合第 1 条。`counterHits` 不要动，它不是原因。

## 4. 验证方式

1. `pnpm exec vitest run src/sim/dungeon/dungeon-run.test.ts`：期望 `[ghost-train headless] … phase=cleared`，`roomsCleared:5`，`grade` 非 null，且 `boss:phase` 仍为 `[1]`、`shockwave … broken` 仍出现。
2. 临时 scratch（同本诊断做法）：对 seed 1/2/3/4/5/11/42/70 各跑一遍，统计 Boss 房「拳头命中数 / 爪命中数 / 布鲁最低 HP% / 进二阶段时间」；修好后拳头命中应 ≤1、布鲁最低 HP 应 <50%。
3. 回归：`pnpm typecheck && pnpm test`；`git status` 干净后再提交（本报告未提交）。

## 5. 附：实验设置

- 临时目录 `scratch-diag/`（自带 vitest.config，include 该目录），用 `makeRun(GHOST_TRAIN, …)` + `autopilotFrame` 复现，订阅 `combat:hit / skill:cast / zone:spawn / boss:*` 记录；手算用 `panelOfEntity` + `computeDamage`。
- 实验：默认 / `counterHits:false` / reach 44–70 扫描 / 8 个种子 / 英雄 pdef 14000–30000 / 10M HP 坦克 / 自写「打带跑」机器人（仍失败，进一步说明需要滞回 + 读条时长控制而非单一参数）。
- 全部已删除，`git status --short` 无输出；`src/**` 未改动。
