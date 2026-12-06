# 技能测试失败诊断报告（剑魂 / 狂战士）

> 基线：HEAD `d242d11`，`pnpm exec vitest run src/sim/skills` → 22 失败 / 112 通过。
> 只诊断，未改任何源码与测试；假设均用临时 scratch 用例跑过验证（已删除，`git status` 中只剩他人并行产生的 `scratch-diag/`，非本报告所建）。
> 文档依据：`docs/design/70/characters/swordmaster.md`、`berserker.md`、`formulas.md §2`（经 `src/sim/stats/damage.ts`、`panel.ts` 落地）。

## 1. 总表

| # | 用例（文件） | 分类 | 一句话根因 | 应改位置 |
|---|---|---|---|---|
| 1 | rules · 基础 3874% | A | 手算漏掉面板最终取整（物攻 = round(806×8.2)=6609，非 6609.2） | rules.test.ts:38 |
| 2 | rules · 破极兵刃 + 卡赞 | A | 同上取整；且卡赞那次 15% 暴击随机触发（1.5×） | rules.test.ts:46,50（并去掉 critAdd 或换 rng） |
| 3 | rules · 流心：狂只对流心系 | A | 测试只把 +31% 塞进 attackerEffects，实体身上没有 buff，实现按「实体 buff 回减」过滤 | rules.test.ts:56（先 add buff 再 aggregate） |
| 4 | rules · 斩铁式减防 | A | 同 #1 取整 | rules.test.ts:73 |
| 5 | rules · 精通倍率一致性 | A | applyHit 传 skill=null → rules.damage 回退默认公式，精通不参与 | rules.test.ts:94 |
| 6 | world · 换技能页 短剑 7 段 | **D** | 分段表 SM_MENGLONG_PHASES 不分武器：短剑 7 段仍套太刀 5 段表，第 5 段就浮空、第 5~7 段都是 1622%；目标被击退脱离 → 只中 5 段（测试还用 world.step 不走 drive，只中 3 段） | world.ts:73-77、weapons.ts:139、arts.ts:101-104；world.test.ts:44 |
| 7 | world · 斩铁式暴击叠层 | A | skill=null 不触发叠层；第 2 次命中只吃到 1 层（测试按 2 层算）；同 #1 取整 | world.test.ts:82,85,89,90 |
| 8 | arts · 破极兵刃 +252 | A | round(972×1.12)−round(720×1.12)=283，非 round(252×1.12)=282 | arts.test.ts:22 |
| 9 | arts · 猛龙断空斩 浮空 | A | drive 120 tick 后目标已落地倒地（tick 50 浮空、tick 83 倒地） | arts.test.ts:65-68 |
| 10 | arts · 幻影剑舞 'hit' | A | drive 220 tick 后硬直早结束（tick 117 回 idle） | arts.test.ts:96,99 |
| 11 | arts · 极限境界 剑舞影子 20 斩 | A | 预设面板下每斩 59968，木桩 100 万 HP 第 17 斩打死 | arts.test.ts:126,130（木桩改 ≥500 万 HP） |
| 12 | awakening · 斩龙击 264 tick | A | 命中在 tick 7，之后 6 tick 顿帧冻结 + 1 tick 正常流逝 → 剩 263 | awakening.test.ts:39 |
| 13 | awakening · 破空拔刀斩 ±2 | A | 同 #1 取整（差 14） | awakening.test.ts:56 |
| 14 | second · 破空斩 蓄力 | A | 蓄力 +45% 是独立乘区，作用于全部 6 段与爆炸固伤；测试第 32 行却断言前 5 段不变 | second.test.ts:32,35 |
| 15 | second · 流星落 42 段 | A | 预设面板下每段 29674 + 起跳固伤 13.2 万，木桩 100 万 HP 第 30 段打死 | second.test.ts:42（木桩 ≥500 万 HP），:54 状态时机 |
| 16 | guards · 后跳位移 | A | 用 world.step 不积分英雄位移（需 drive）；且改用 drive 后后跳 90px，原目标（身前 40px）脱离后跳斩 60 reach | guards.test.ts:49-50,43 |
| 17 | guards · 格挡 buff | A | 先挨一下进入 hit 硬直 6 tick + 顿帧 4，随后 tryCast 被 reject('state')，测试没检查施放结果 | guards.test.ts:77-78 |
| 18 | berserker · 魔狱血刹 特殊出血 | A | 血刹爆炸把木桩击退到 x≈333，普攻 reach 50 打不到，没命中自然没出血 | actives.test.ts:186-189 |
| 19 | berserker · 灭魂之手 喷发相等 | A | 目标出血 → 鲜血之忆力量 +71 → 固伤喷发也放大 ×1.02720（测试只对吸取段考虑了这点） | actives.test.ts:212 |
| 20 | berserker · 血气爆发 20 段 | A | short 只有 8 段，`short.slice(0,12)` 只得 8 → 期望数组 15 项 | actives.test.ts:232 |
| 21 | berserker · 浴血之怒 出血比例 | A | 手算写 1.15×X，实际是 (1.15+0.15)/1.15×X = 1.16119 | actives.test.ts:272 |
| 22 | berserker · 双刀 +26% | A | 伤害取整后比值 1.2599938，与 1.26 差 6.2e-6 > 精度 5 的 5e-6 | actives.test.ts:343 |

合计 22 条：**A 21 / B 0 / C 0 / D 1**。另外在排查中发现 2 个未被这批用例直接覆盖、但真实存在的逻辑问题，见 §8。

---

## 2. src/sim/skills/swordmaster/__tests__/rules.test.ts（5 条）

### #1 基础：物理 3874% × (720 × 1.12 精通 × 8.2 力量)
- 断言：`expect(result.amount).toBe(Math.round(38.74 * panelAtk))`，`panelAtk = Math.round(720 * 1.12) * (1 + 1800 / 250)` = 806 × 8.2 = 6609.2
- 实际：256033（测试算 256040）
- 根因：`computePanel`（panel.ts:131-134）先 `round(720×1.12)=806`，再 `round(806 × 8.2) = 6609`；测试少取一次整。
- 依据：formulas §1「面板 = 基础 × 力量倍率」，panel.ts:134 `physicalAtk = Math.round(weaponPhysicalAtk * strMult) + ignoreAtk`。
- 建议：`const panelAtk = Math.round(Math.round(720 * 1.12) * (1 + 1800 / 250));`（256033 ✓ 已验证）

### #2 破极兵刃 + 卡赞
- 断言：:47 `Math.round(38.74 * Math.round((720 + 252) * 1.12) * (1 + 1800 / 250))` = 345940；:51 同式换 1950 力量
- 实际：345948（= round(38.74 × 8930)）
- 根因：同 #1（round(1089×8.2)=8930）。**修完 :47 后 :51 仍会失败**：测试 ctx 带 `critAdd: 15`，同一个 `createRng(1)` 第二次结算掷出暴击 → 345948… 实测卡赞那次 = 556868 = 371245 × 1.5。
- 依据：damage.ts:138-140 暴击区 ×1.5。
- 建议：两处都套外层 `Math.round`；卡赞段用 `ctxOf({ attackerEffects: { ...EMPTY_EFFECTS, atkAdd: 252 } })`（critAdd 0）或新建 rng，期望 `Math.round(38.74 * Math.round(1089 * 8.8))` = 371245。

### #3 流心：狂只对流心系生效
- 断言：`badao.amount === base.amount`（:58）
- 实际：335403 = 256033 × 1.31
- 根因：`rules.filteredEffects`（rules.ts:154-161）是「聚合值 − 实体身上 sm_lx_kuang 的层数 × 表值」；测试只把 `damagePct: 31` 塞进 `attackerEffects`，实体没有 buff → 减 0。真实管线里 `ctx.attackerEffects = attacker.buffs.aggregate()`（combat.ts:563）与实体 buff 同源，不会出现这种不一致。
- 依据：swordmaster.md §3 sm_lx_kuang「LV19 流心系攻击 +31%」；buffs.ts:60。
- 建议：测试先 `ctx.attacker.buffs.add(BUFF_REGISTRY.get('sm_lx_kuang')!, ctx.attacker.id)`，再 `attackerEffects: ctx.attacker.buffs.aggregate(BUFF_REGISTRY)`（实测拔刀斩 256033 = 基础 ✓）。
- 备注（非失败原因）：实现用「回减」而不是「聚合时排除」，若以后有别的来源改动聚合 damagePct 会脆弱，可考虑在聚合层按技能族过滤。

### #4 斩铁式减防
- 断言：:74 128020、:75 按 `raw = 38.74 × 806 × 8.2` 手算
- 实际：128016
- 根因：同 #1；`raw` 应为 `38.74 × 6609`。
- 建议：`const raw = 38.74 * Math.round(Math.round(720 * 1.12) * (1 + 1800 / 250));`（128016 / 168712 ✓ 已验证）

### #5 精通倍率一致性
- 断言：:98 `withoutOugi = 11000`
- 实际：10000
- 根因：`rig.world.applyHit(hero, dummy, spec, null, …)` 的 skill 为 null → `rules.damage` 第一行 `!ctx.skill` 直接 `defaultDamage`（rules.ts:113），精通（masteryPct 层）完全没参与。
- 建议：第 4 参传 `swordmasterSkillRegistry().get('sm_badao')`。实测 run(0)=11000、run(1)=11200，比值 1.01818 = 1.12/1.1 ✓。

---

## 3. src/sim/skills/swordmaster/__tests__/world.test.ts（2 条）

### #6 换技能页：短剑猛龙 7 段（D）
- 断言：`expect(hits.length).toBe(7)`（:45）
- 实际：3
- 根因分两层：
  1. **测试层**：用 `rig.world.step()` 而不是 `drive()`，英雄位移不积分（combat.ts:8 约定由场景/测试在不能行动时调 stepBody），英雄停在 x=200，木桩被击退到 353 → 只中 3 段。
  2. **实现层（真 bug）**：改用 `drive()` 也只中 5 段。原因：
     - `SWORDMASTER_HIT_PHASES[sm_menglong] = SM_MENGLONG_PHASES`（world.ts:39）是太刀 5 段表 `[811×4, 1622 浮空]`，`resolveSwordmasterHitSpec` 按 `baseSkillIdOf` 取表（world.ts:71-77），**与武器无关**。短剑变体把 `frame.hits` 设为 7、每段 926.86%（weapons.ts:139，「6 段 + 终结，总百分比不变」= 6488%），但分段表覆盖后实际为 811×4 + 1622×3 = **8110%（+25%）**，且第 5 段（hitIndex 4）就套终结段 → 提前浮空。
     - 浮空 + 击退让目标脱离 reach 80 的判定框，hitIndex 5/6 落空。实测命中序列 `811,811,811,811,1622`。
- 验证（内存里临时把表改成 6 冲刺 + 1 终结）：冲刺段击退 50 仍只中 5 段；击退 ≤30 时 7 段全中，总伤 72664 = 6488% × 11.2 ✓。
- 依据：swordmaster.md §3 sm_menglong「每段 811%，最后一击 1622%；短剑冲刺 +2」；weapons.ts:139 注释。
- 修复方向：
  - 分段表按武器生成：`Array(hits−1)` 个冲刺段 + 1 个终结段（短剑 = 6×811 + 1622），或在 `resolveSwordmasterHitSpec` 用 `skill.frame.hits` 推导而不是查固定表；
  - 短剑冲刺段 `knockbackDistance` 降到 ≤30（※ 帧数据口径），否则单目标永远吃不满；
  - 测试改用 `drive(rig.world, rig.hero, 120)`。
- 同类隐患：其它有武器变体改 `hits` 的技能（`sm_jianwu@light` 24 斩、`sm_lx_ci@*`）若将来加入分段表会踩同一坑。

### #7 斩铁式暴击叠层
- 断言：:84 叠 1 层、:89/:90 伤害、:86 叠 2 层
- 实际：0 层
- 根因：`applyHit(…, null, …)` skill=null → world.ts:189 `swordmaster=false`，不进叠层分支（world.ts:196）。传 skill 后：
  - :84 → 1 ✓；:86 → 2 ✓
  - :89 期望 49569，实际 49568 → 同 #1 取整（`panelAtk` 外层套 round）
  - :90 期望按 **2 层**算，实际第 2 次命中时只有 **1 层**（第 2 层是这次暴击之后才叠的）→ 56366 = round(66090 × (1 − 10623/24623) × 1.5)
- 建议：传 `swordmasterSkillRegistry().get('sm_badao')`；`panelAtk = Math.round(Math.round(720 * 1.12) * 8.2)`；:90 用 `reduction(14000 - 3377)`。

---

## 4. src/sim/skills/swordmaster/__tests__/arts.test.ts（4 条）

### #8 破极兵刃 +252
- 断言：`after.weaponPhysicalAtk - before.weaponPhysicalAtk === Math.round(252 * 1.12)` = 282
- 实际：283
- 根因：面板各自取整：round(972×1.12)=1089，round(720×1.12)=806，差 283。
- 建议：改为 `Math.round(972 * 1.12) - Math.round(720 * 1.12)`。

### #9 猛龙断空斩 浮空
- 断言：drive 120 后 `dummy.state === 'airborne'`
- 实际：`down`
- 根因：第 5 段在 tick 50 命中并浮空，tick 83 落地转 down；120 tick 太长。
- 建议：drive 到 `hits.length === 5` 立刻断言（此时 targetState = airborne ✓），或接受 `['airborne','down']`。

### #10 幻影剑舞 'hit'
- 断言：drive 220 后 `dummy.state === 'hit'`
- 实际：`idle`
- 根因：20 斩在 tick ~110 前打完，硬直 10 tick 后 tick 117 回 idle。
- 建议：把状态断言移到 `drive(..., 20)`（霸体断言处）或 `hits.length === 20` 当拍。

### #11 极限境界 剑舞影子 20 斩
- 断言：`hitsA.length === 20`
- 实际：17
- 根因：预设面板下每斩 = 662% × 6609 + 1648 × 1.2 × 8.2 = 43752 + 16216 = 59968，17 斩 = 101.9 万 ≥ 木桩 100 万 HP → 木桩死亡。逐斩差值 max 0.32（≤1 ✓）说明追加固伤本身正确。
- 建议：木桩用 `{ stats: { hp: 5_000_000, maxHp: 5_000_000, defense: 0, level: 70 } }`（实测 20 斩 ✓）。

---

## 5. src/sim/skills/swordmaster/__tests__/awakening.test.ts（2 条）

### #12 破军斩龙击 眩晕剩余
- 断言：`remainingOf('sm_stun_long') === 264`
- 实际：263
- 根因：首段在 drive 第 7 tick 命中并上 buff；顿帧 6 tick（8~13）世界冻结（combat.ts:253-257 直接 return，buff 不倒计时），第 14 tick `tickTimers` 走一次 → 263。
- 建议：改 263，或只 drive 13 tick，或 `toBeGreaterThanOrEqual(263)`。

### #13 破空拔刀斩
- 断言：`|damage − expected| ≤ 2`，expected 用 `panelAtk = 806 × 8.2`
- 实际：922960，测试算 922974（差 14）
- 根因：同 #1 取整。
- 建议：`const panelAtk = Math.round(Math.round(720 * 1.12) * (1 + 1800 / 250));`（expected 922960 ✓）。

---

## 6. src/sim/skills/swordmaster/__tests__/second.test.ts（2 条）

### #14 极·神剑术（破空斩）蓄力
- 断言：:32 前 5 段 `full[i] === plain[i]`；:35 `full[5] ≈ round(plain[5] × 1.45 + explosion)`
- 实际：full = 160229 ×5 + 518070
- 根因：蓄力是独立乘区，乘在 (百分比 + 固伤) 整体上（damage.ts:130 `skillMult = (1+skill%)(1+charge%)`，:135 `main = ((percentBase + fixedBase) × … ) × skillMult`），所以 6 段全部 ×1.45，末段爆炸固伤也 ×1.45。测试注释写「作用在全部段」，第 32 行却断言前 5 段不变，自相矛盾。
- 依据：formulas §2.3（damage.ts:8 注释）。
- 建议：删掉 :32；:35 改 `Math.round((plain[5] + explosion) * 1.45)`（= 518072，与实际 518070 差 2 ≤ 3 ✓）。若设计上希望「追加爆炸不吃蓄力」，则属于口径变更，需在 world.ts:82 把 chargedFlat 放到蓄力乘区外——目前实现与公式文档一致，不建议动。

### #15 极·神剑术（流星落）42 段
- 断言：`hits.length === 42`
- 实际：30
- 根因：预设面板每段 29674，首段另加起跳固伤 13.2 万，30 段累计 ≈ 102 万 ≥ 木桩 HP → 第 30 段打死。区域本身没问题。
- 建议：木桩 ≥500 万 HP（实测 42 段、首末段固伤差 132447/794580 ✓）。注意 :54 `airborne`：214 tick 后目标已落地为 `down`，应在第 42 段命中当拍断言或接受 `down`。

---

## 7. src/sim/skills/swordmaster/__tests__/guards.test.ts（2 条）

### #16 后跳位移
- 断言：5 次 `world.step` 后 `hero.pos.x > 200`
- 实际：200
- 根因：位移由 `stepBody` 积分，测试直接 `world.step` 不走 `drive`，英雄 vel.x=540 但位置不动。改 `drive` 后 x = 209/218/227/236 ✓。
- 连带问题：原测试木桩在身前（x−40），后跳 90px 后距离 130 > 后跳斩 reach 60（+hw 16），:55 `dummy.hp < maxHp` 会失败。实测木桩放在 x+40/+60/+80（撤退方向）都能命中。
- 建议：:49 改 `drive(rig.world, rig.hero, 5)`；:43 木桩改到 `hero.pos.x + 60`。
- 附带发现：见 §8-1（冲刺取消后速度残留，英雄最终滑到 x=425）。

### #17 格挡 buff
- 断言：tryCast 后 `buffs.has('sm_block')`（:78）
- 实际：false
- 根因：:74 先让敌人打英雄一下 → 英雄 `hit` 硬直 6 tick、世界顿帧 4；:77 `tryCast` 被 `reject('state')`（combat.ts:205 canAct 为假），测试没检查施放结果。`selfBuffId` 本身在施放成功时立即生效（combat.ts:225；实测清场后施放 → buff 存在、剩余 30）。
- 建议：:74 之后 `drive(rig.world, rig.hero, 12)` 再施放，并加 `expect('rejected' in cast).toBe(false)`。

---

## 8. src/sim/skills/berserker/__tests__/actives.test.ts（5 条）

### #18 魔狱血刹 形态期间普攻附加特殊出血
- 断言：普攻后 `dummy.buffs.has(bleedSpecial)`（:189）
- 实际：false
- 根因：血刹末段爆炸 `knockbackDistance: 100`（berserker.ts:410）把木桩推到 x≈333，英雄在 200；普攻一式 reach 50 打不到 → 没有命中 → `onHitLanded` 不触发（basics.ts:17）。实现正确：在英雄身旁（x+30）新放一个木桩再普攻 → 特殊出血 ✓。
- 依据：berserker.md §3 bz_moyu_xuesha「特殊出血 2570」。
- 建议：:186 前把木桩放回英雄身边（`dummy.pos.x = hero.pos.x + 30`）或新 spawn 一个。

### #19 灭魂之手 喷发段
- 断言：`bleeding.damages[5] === calm.damages[5]`（:212）
- 实际：573861 vs 558663
- 根因：目标出血 → 鲜血之忆「800px 内每个出血敌 力量 +71」→ 固伤喷发也放大；比值 1.027204 = XIANXUE（测试自己在 :13 定义了这个系数并用于 :211，却没用于 :212）。
- 依据：berserker.md §3 bz_xianxue_zhiyi。
- 建议：`expect(bleeding.damages[5]).toBeCloseTo((calm.damages[5] as number) * XIANXUE, -6)` 或比较 `Math.round(calm × XIANXUE)`（= 573861 ✓）。

### #20 血气爆发 有嗜血 20 段
- 断言：`long.slice(0, 19)` toEqual `short.slice(0, 7).concat(short.slice(0, 12))`
- 实际：19 项 [125764×19] vs 期望 15 项
- 根因：short 只有 8 段，`slice(0, 12)` 仍为 8 → 7+8=15。实现正确（无嗜血 8 段、有嗜血 20 段、末段冲击波相等 ✓）。
- 建议：`expect(long.slice(0, 19)).toEqual(Array.from({ length: 19 }, () => short[0]))`。

### #21 浴血之怒 出血比例
- 断言：`toBeCloseTo(1.15 * XIANXUE, 5)` = 1.18128
- 实际：1.16119
- 根因：满血施放扣 10% HP → 已有 +15%（HP 增幅）；出血再加 +15% 是**加算**：1.30 / 1.15 = 1.1304，× XIANXUE = 1.16119。手算把出血当成乘算。
- 依据：damage.ts:28-31 `pct += vsBleedPct; pct += hpLost × 1.5`（同一 skillDamagePct 加算）。
- 建议：`toBeCloseTo((1.30 / 1.15) * XIANXUE, 5)`。

### #22 双刀 +26%
- 断言：`toBeCloseTo(1.26, 5)`
- 实际：1.259993789…（差 6.2e-6，阈值 5e-6）
- 根因：两边伤害各自取整：122376 × 1.26 = 154193.3 → 154193。纯容差问题。
- 建议：精度改 4，或 `expect(Math.abs(blade.damage - base.damage * 1.26)).toBeLessThanOrEqual(2)`。

---

## 9. 共性根因

| 根因 | 命中条数 | 条目 | 一次怎么修 |
|---|---|---|---|
| **面板 / 伤害取整口径**：`computePanel` 对武器物攻、面板物攻各取整一次，测试手算用浮点连乘 | 6 | #1 #2 #4 #7(:89) #8 #13 | 各测试统一写 `Math.round(Math.round(720 × 1.12) × (1 + str/250))`，或在 harness 导出一个 `presetPanelAtk(str = 1800)` 帮手 |
| **木桩 100 万 HP 不够预设面板打**（面板 6609 vs 扁平 1000） | 2 | #11 #15 | harness `spawnDummy` 加可选 hp 参数或把默认提到 500 万（狂战士 helpers 已是 5000 万） |
| **测试驱动方式 / 观测时机**：用 `world.step` 不积分位移；drive 过久导致状态已变迁；buff 剩余没算顿帧 | 5 | #6(测试层) #9 #10 #12 #16 | 统一用 `drive()`；状态类断言改成「drive 到 hits.length === N 当拍」 |
| **ctx 构造不完整**：skill=null 走默认公式 / 不触发 world 钩子；buff 不在实体上；被击后未清硬直就施放；木桩被击退出范围 | 5 | #3 #5 #7 #17 #18 | 构造 ctx 时传真实 SkillDef、先 add buff 再 aggregate、施放前 drive 到可行动、断言 cast 未被拒 |
| **测试手算公式错**：加算当乘算、slice 长度、容差 | 3 | #20 #21 #22 | 按各条建议改数字 |
| **蓄力乘区理解**：蓄力乘在 (百分比+固伤) 整体 | 1 | #14 | 删 :32，:35 整体 ×1.45 |
| **实现：分段表不分武器 + 击退过大致目标脱离**（唯一 D） | 1 | #6 | world.ts 分段表按 `frame.hits` / 武器生成；短剑冲刺段击退 ≤30 |

### 附带发现（不在本批失败断言内，但是真实问题）
1. **冲刺结束后速度残留**：核心只在 `dash.frames` 内赋 `vel.x`，不清零（combat.ts:336-338）；冲刺中取消到下一个技能时，整个后续施放期间英雄持续以冲刺速度滑行（后跳用例中英雄最终滑到 x=425，而位移设计只有 90）。狂战士 world 已在 berserker/world.ts:196 自己补了 `cast.frame >= dash.frames → vel.x = 0`，剑魂 world 与通用 CombatWorld 没有。建议把清零放进核心 `tickCasts`。
2. **#6 的分段表问题同样会让短剑猛龙总伤偏高 25%**（8110% vs 设计 6488%），即便测试不看段数也应修。

### 待确认（非 C 类，但修测试时需拍板）
- 流星落 :54 / 猛龙 :68 / 剑舞 :99 的「状态」断言：实现行为（浮空→落地→倒地→起身）符合 guards.test 的既有口径，建议测试改为命中当拍断言，而不是改实现。
- 破空斩蓄力爆炸是否吃蓄力乘区：当前实现与 formulas §2.3 一致（吃），按 A 处理。
