# 副本框架接口（docs/api/dungeon.md）

> 纯规则层 `src/sim/dungeon` + 数据表 `src/data/dungeons`、`src/data/monsters`。所有「帧」= 60Hz 规则 tick（1 秒 = 60 tick）。
> 机制依据 `docs/design/70/dungeons.md`；本文定接口，给后续副本（海贼 / 真野猪 / 异界）、表现层（DungeonScene / HUD / 小地图）、UI 流程复用。
> 已实装：**幽灵列车**（5 房 + 巨灵布鲁，自动试玩 8 种子全部通关）。

---

## 1. 一图看懂

```
DungeonDef(数据) ─┐
MonsterDef(数据) ─┼─► new DungeonRun(options) ──start()──► 进第 1 房 ──► 刷波次 ──► 清房开门 ──► 进门换房 ──► … ──► Boss 房 ──► 结算
机制 mechanic  ───┘          │ 每个规则步 step(dt, InputFrame)：
                             │   玩家(stepPlayer + tryCast) → 怪物大脑 MonsterBrain → BossController → 区域 → 环境(雾) → 副本机制
                             │   → 波次 / 清房 / 进门 → CombatWorld.step → 连击超时
                             └─ 只读状态 snapshot() + 事件 EventBus<DungeonEvents> ──► 表现层 / HUD
```

表现层只做四件事：建 `DungeonRun`、每个固定步 `run.step(dt, frame)`、读 `run.snapshot()` 画房间 / 实体、订阅事件放特效。
掉落只通过 `LootProvider` 回调（由掉落 / 存档成员实现），副本框架不写掉落表。

---

## 2. 数据结构（src/sim/dungeon/schema.ts）

### 2.1 副本 `DungeonDef`

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` / `name` / `subtitle` / `category` | string | `category`: `otherworld` 异界 / `ancient` 远古 / `normal`；**id 永不改** |
| `entryLevel` / `dungeonLevel` | number | 进入等级；怪物等级（物防公式分母、等级差都用它） |
| `difficulties` | `DungeonDifficulty[]` | `normal` 普通 / `adventure` 冒险 / `warrior` 勇士 / `king` 王者 / `hero` 勇者 |
| `gates` | `{level, fatigue, antiMagic?, ticket?}` 按难度 | 门槛；`antiMagic` 只给异界本（10 / 40 / 90 / 110） |
| `rooms` | `RoomDef[]` | 见 2.2；**数组顺序 = 流程顺序**，最后一间必须是 Boss 房 |
| `bossName` / `boss?` | string / `BossPlanDef` | Boss 计划见 2.3 |
| `mechanicId?` | string | 副本专属机制 id，在 `mechanics/index.ts` 的 `MECHANICS` 登记 |
| `greybox` | `{floor, wall, accent}` | 灰盒配色（0xRRGGBB） |
| `lootTableId` | string | 传给 `LootProvider` 的表 id |
| `scoring` | `ScoreThresholds` | `parTimeTicks` 目标时间 / `comboTarget` 满分连击 / `ranks` 等级阈值（降序） |

难度倍率表 `DIFFICULTY_TABLE`（怪物 HP / 攻击倍率，※ 设计值）：普通 1.0 / 冒险 1.25·1.15 / 勇士 1.6·1.35 / 王者 2.1·1.6 / 勇者 2.8·1.9。

### 2.2 房间 `RoomDef`

| 字段 | 说明 |
|---|---|
| `id` / `name` / `kind` | `kind`: `normal` / `elite`（绿名房）/ `boss` / `event` |
| `grid` | 小地图格子 `{col, row}`（只给表现层画，不参与规则） |
| `doors` | `DoorDef[]` 支持 `left`、`right`、`up`、`down`，`to` 为目标房间下标。清房后迷雾消散，在对应门区停留 `DOOR_DWELL_TICKS` 即传送。上下门位于地图横向中点。 |
| `waves` | `WaveDef[]`：`{spawns: SpawnDef[], delayTicks?}`；上一波死光（含假死再站起的）后 `delayTicks` 刷下一波 |
| `hazard?` | 环境危害，目前只有 `{type:'fog', pushTicks, breathTicks, suffocateHpPctPerSec, startAfterTicks?}` |
| `mechanic` / `telegraph` | 说明文字（UI / 文档用） |

`SpawnDef`：`{monsterId, x, y, facing?, elite?}`——`x` 0..1600、`y` 0..140；`elite: true` 强制按精英变体出（绿名默认就是）。

### 2.3 Boss 计划 `BossPlanDef`

```ts
{
  monsterId: 'gt_bru',
  phases: [{ name: '封印柱', untilHpPct: 50 }, { name: '狂暴', untilHpPct: 0 }],   // untilHpPct = 本阶段保持到的血量；最后一阶段填 0
  specials: [
    { id, name, cooldownTicks, firstDelayTicks?, telegraphTicks, invulnerableInTelegraph?, breakHits?, brokenStunTicks?,
      skillId?,            // 释放方式一：施放 Boss 技能槽里的技能
      effect?,             // 释放方式二：交给副本机制 onBossSpecial（如 summon_pillars / fist / shockwave）
      phases?: [0, 1] },   // 只在哪些阶段出（缺省全部）
  ],
  cubeSkillIds?: ['sm_jianwu', …], cubeCooldownTicks?: 1800,   // 无色感应：名单里的技能，或冷却 ≥ 它的技能
}
```

### 2.4 怪物 `MonsterDef`

| 字段 | 说明 |
|---|---|
| `archetype` | `melee` 追击近战 / `ranged` 保持距离施放 / `elite` 精英 / `boss` / `summon` 召唤物 |
| `grade` | `normal` / `named`（绿名，默认出精英变体）/ `boss` / `summon` |
| `stats` | `{hp, physicalAtk?, magicalAtk?, defense?, critChance?}`；表里攻击写旧基准值 × `MONSTER_ATK_SCALE`（0.8） |
| `ai` | `AiProfile`：`aggroRangeX/Y`、`attackRangeX/Y`、`preferredRangeX?`、`cooldownTicks`、`cooldownJitter?` |
| `skills` | 7 或 14 格技能槽，下标 0 = 普攻；id 在 `ALL_MONSTER_SKILLS` 里 |
| `behaviors?` / `behaviorParams?` | 行为标签 + 参数，见 §7.2 |
| `ailments?` / `resist?` | 普攻附带异常的概率（0..1）/ 异常被抗住的概率（0..1），key = `burn|freeze|slow|bleed|poison` |
| `elite?` | `{hpMult, atkMult, superArmorHits, skills?}` 精英变体覆盖 |
| `noLoot?` | 死亡不掉落、不计击杀（召唤物、自爆怪） |

英雄模板 `HeroTemplate`：`{name, slots, stats: EntityStats & {hp, maxHp}, body?}`——训练场 / 副本英雄生成直接用 `GRADUATION_STATS.swordmaster`（带 StatBlock 走全公式），`stats.weaponAmplify` 由建模板的一方从 Loadout 读出带上。

---

## 3. DungeonRun（src/sim/dungeon/dungeon-run.ts）

### 3.1 建 / 跑 / 读

```ts
import { DungeonRun, createMechanic, checkGate } from '../../sim/dungeon';
import { GHOST_TRAIN } from '../../data/dungeons/ghost-train';
import { MONSTER_REGISTRY, ALL_MONSTER_SKILLS, ALL_MONSTER_BUFFS } from '../../data/monsters';

const run = new DungeonRun({
  dungeon: GHOST_TRAIN, difficulty: 'warrior',
  hero: { name: '剑魂', slots, stats },                 // 角色模块给
  monsters: MONSTER_REGISTRY,                           // id → MonsterDef
  skills: new Map([...SKILL_REGISTRY, ...ALL_MONSTER_SKILLS].map(s => [s.id, s])),   // 角色 + 怪物技能
  buffs: [...BUFF_REGISTRY.values(), ...ALL_MONSTER_BUFFS],                           // 角色 + 怪物 + 异常 buff
  tuning: () => tuningStore.resolved(),                 // 每步重新取（Tune 面板热改立即生效）
  seed: 70, simEvents,                                  // 种子随机 / 战斗事件总线（特效用）
  loot: lootProvider,                                   // (LootRequest) => LootGrant[]；不传 = 不掉落
  mechanic: createMechanic(GHOST_TRAIN.mechanicId),     // 副本专属机制
  profile: { level: 70, fatigue: 6, antiMagic: 0 },     // 给了就先过门槛
  revivePolicy: { coins: 0, hpPct: 0.5, invulnerableTicks: 120 },
});
run.start();                                            // 门槛不过 → 停在 lobby，run.gate 有原因
// 每个固定步（顿帧期间 DungeonRun 自己只推进顿帧；调用方照常每步调）：
run.step(1 / 60, inputFrame);
const snap = run.snapshot();                            // 纯数据：phase / room / wave / enemies / boss / zones / fog / hero / result / gate / time
run.dispose();                                          // 场景销毁时取消订阅
```

### 3.2 生命周期

| `phase` | 含义 | 可做的事 |
|---|---|---|
| `lobby` | 还没开始 / 门槛没过 | 读 `snapshot().gate` 显示原因（`level` / `fatigue` / `unknownDifficulty`） |
| `room` | 房间内战斗 | 玩家可动；清空波次 → `roomClear` |
| `roomClear` | 已清房、门开 | 在门侧边缘停留 12 tick 进下一房；最后一房清空直接结算 |
| `dead` | 玩家死亡 | `reviveWithCoin()`（有复活币）/ `giveUp()` → `failed`；复活币缺省 0 |
| `cleared` / `failed` / `aborted` | 结算 | `run.result`（`RunResult`）；`abort()` 任何时候可回城 |

`step()` 内部顺序：玩家（能行动 `stepPlayer` + 普攻 / 技能槽；否则 `world.stepBody`）→ 怪物大脑 → Boss 控制器 → 区域 → 环境（雾）→ 副本机制 `onTick` → 波次 / 清房 / 进门 → `CombatWorld.step` → 连击超时（`COMBO_GAP_TICKS` = 180）。

### 3.3 公开方法

| 方法 / 属性 | 用途 |
|---|---|
| `world` / `hero` / `boss?.entity` / `monsters`（`MonsterRecord[]`）/ `zones` / `fog` | 规则状态（只读使用；`world` 就是 `CombatWorld`，攻击框 / 实体 / 投射物都在里面） |
| `snapshot()` | 给 HUD / 试玩桥的纯数据快照（`RunSnapshot`） |
| `spawnMonster(id, x, y, {elite?, summonedBy?, facing?})` | 机制 / 行为召唤怪；`summonedBy` ≠ undefined 的算召唤物 |
| `killEntity(id)` | 走死亡流程的「自毁」（封印柱崩碎、自爆怪消失）；无敌中的实体打不死 |
| `damageHeroDirect(amount, cause)` | 直接扣玩家 HP（窒息 / 地带外 / 后续黑水），不算被击；归零走死亡 |
| `addZone(spec)` / `tickZones` | 区域效果（见 §6） |
| `monstersOf(id)` / `countMonstersAlive(id)` / `recordOf(entityId)` | 查怪物 |
| `reviveWithCoin()` / `giveUp()` / `abort()` / `dispose()` | 死亡与回城 |
| `mechanicState` | 副本机制给表现层的中间状态（如 `safeZone`、`pillarTimer`），快照原样带出 |

规则常量（※ 设计值，都在 dungeon-run.ts）：`ROOM_ENTRY`（进房出生点 x=120）、`DOOR_DWELL_TICKS` 12、`ROOM_CLEAR_HEAL_PCT` 30（清房回 30% HP、MP 满、清异常）、`BOSS_SUPER_ARMOR_HITS` 8、精英破霸体硬直 60 / 重装 240、Boss 90 / 300。

---

## 4. 门槛 / 难度 / 结算

- **门槛 `checkGate(dungeon, difficulty, profile)`**（gate.ts）→ `{ok:true, antiMagicFactor}` 或 `{ok:false, reason, message}`（中文提示直接给 UI）。先查难度、再等级、再疲劳；**门票一期只展示不拦截**。
- **抗魔值**（异界本）：低于门槛不拒绝、只惩罚——最多 −70% 攻击 / HP；高于门槛最多 +20% 攻击（`antiMagicFactor` 与 `src/sim/stats/panel.ts` 同口径）。远古本（幽灵列车）没有门槛。扣疲劳由流程层（`src/ui/flow.ts`）负责，规则层只校验。
- **难度**：怪物 HP / 攻击按 `DIFFICULTY_TABLE` 倍率，怪物等级 = `dungeon.dungeonLevel`。
- **评分**（score.ts，※ 设计值）：`积分 = 基础 40 + 时间 40（≤ parTime 满分，2 倍 parTime 归零）+ 连击 30（达标满分）+ 被击 30 − 每被击 1 次 3 分（最低 0）` → 40~140；等级按 `scoring.ranks` 降序匹配（幽灵列车 SSS 125 / SS 110 / S 90 / A 70 / B 50）。被击只算 `combat:hit`，窒息 / 地带外不算。
- **`RunResult`**：`outcome`（clear / fail / abort）、`roomsCleared/Total`、`kills`、`ticks`、`maxCombo`、`hitsTaken`、`deaths`、`revives`、`reviveCoinsUsed`、`points`、`grade`（未通关 null）、`loot: LootGrant[]`、`seed`。

---

## 5. 事件（src/sim/dungeon/events.ts）

`run.events` 是独立的 `EventBus<DungeonEvents>`；战斗事件（`combat:hit` / `entity:died` / `buff:*` / `projectile:*` / `area:*` / `hitstop:*` / `skill:cast`）仍在 `run.simEvents`（见 docs/api/combat.md §7）。

| 事件 | 载荷 | 表现层用途 |
|---|---|---|
| `run:start` / `run:clear` / `run:fail` / `run:abort` | `{dungeonId, difficulty, seed}` / `{grade, points, ticks}` / `{roomIndex, ticks}` | 开场横幅、结算面板 |
| `room:enter` / `room:clear` / `room:leave` | `{index, name, kind, waves}` / `{index, ticks}` / `{index, next}` | 房间标题、过场、小地图高亮 |
| `room:wave` | `{index, wave, count}` | 「第 N 波」提示 |
| `door:open` | `{index, side}` | 门发光 / 箭头 |
| `combo:changed` | `{combo, max}` | 连击计数 |
| `hero:dead` / `hero:revive` / `hero:heal` / `hero:suffocate` | 位置 / `{coinsLeft}` 剩余复活币数 / `{amount, x, y, z}` / `{damage, x, y, z}` | 死亡演出、复活光、回复飘字、窒息飘字 + 呼吸条闪 |
| `monster:aggro` / `monster:blink` / `monster:summon` / `monster:revive` / `monster:armor` | `{id, monsterId, …}`（blink 带 from/to；armor 带 `broken`） | 感叹号、瞬移残影、召唤特效、假死起身、破霸体火花 |
| `boss:phase` / `boss:special` / `boss:heal` / `boss:telegraphHit` | `{id, phase, name, hpPct}` / `{id, specialId, specialName, state: telegraph\|fire\|broken, ticks}` / `{id, amount, sourceId}` / `{id, specialId, hits, needed}` | 阶段横幅、Boss 招式名 + 预警圈、回血数字、破招计数 |
| `zone:spawn` / `zone:end` | `{id, kind, x, y, radius, telegraphTicks, ticks, team}` | 红框预警（`telegraphTicks` > 0 时先画红框）、区域特效 |
| `ailment:applied` / `ailment:resisted` | `{id, status, buffId?}` | 异常图标 / 「抵抗」飘字 |
| `loot:grant` | `LootGrant & {x, y}` | 掉落物落地 |

---

## 6. 通用机制

### 6.1 房间流转

进房：英雄回 `ROOM_ENTRY`、旧房实体 / 区域 / 投射物清空、雾重置 → `pendingWave = 0`。清房判定 = **波次刷出的怪全部死亡且没有「假死再站起」中的**；召唤物（`summonedBy` ≠ undefined，如封印柱 / 自爆怪）**不阻塞清房**，清房时随主人消失（不发 `entity:died`、不计击杀、不掉落）。最后一房清空即结算。

### 6.2 区域效果（zones.ts）

`ZoneSpec`：`{kind, ownerId, team, x, y, radius, z0?, z1?, telegraphTicks?, ticks, hitInterval, hit: HitSpec, vx?, vy?, followOwnerId?, trackHeroTicks?}`。
预警（不结算；可跟随归属者或追踪玩家 N tick）→ 生效（每 `hitInterval` 对「异阵营且三轴重叠」的实体 `applyHit`）→ 结束。跳起可躲低矮区域（冲击波 z1 = 30），换纵深可躲拳头；玩家倒地时不吃区域伤害。`run.addZone(spec)` 会发 `zone:spawn`。

### 6.3 异常状态（status.ts + src/data/monsters/statuses.ts）

五种：灼烧 `ail_burn` / 冰冻 `ail_freeze`（眩晕）/ 减速 `ail_slow` / 流血 `ail_bleed` / 中毒 `ail_poison`。
- 怪 → 玩家：普攻命中按 `MonsterDef.ailments` 概率掷骰（`rollAilments` + `applyAilments`），技能自带 `hit.debuffId` 走 `CombatWorld.applyHit`；
- 玩家 → 怪：`buff:added` 时按 `MonsterDef.resist` 掷骰，抗住即移除并发 `ailment:resisted`。
持续伤害走 `core/buffs` 的 dot（固定值，TODO 按来源面板缩放）。

### 6.4 恶灵迷雾（hazard.ts）

`createFog(def)` / `tickFog(state, def, hero, roomTick, hooks)`：`startAfterTicks` 后雾前沿从 x = −80 匀速推到 x = 1680（`pushTicks`）；玩家在前沿左侧 = 在雾里：呼吸条每 tick −1（离开 +2 回复），归零后每秒掉 `suffocateHpPctPerSec`% 最大 HP（`onSuffocate` 每 15 tick 结算一次）。推完后整间房都是雾。

---

## 7. 怪物 AI（ai.ts）

### 7.1 每步决策

`MonsterBrain.tick(host, dt)`：死亡（假死计时）→ 计时器 → **Boss 忙时只站桩**（`brain.busy`）→ 行为标签 → 普通战斗：
- `melee` / `elite` / `boss`：发现（`aggroRangeX/Y`）→ 追到 `attackRangeX + 玩家半宽` 内、纵深对齐 → 冷却好就出手（先按 30% 概率放就绪的技能，再普攻）；玩家倒地 / 浮空时不追打。
- `ranged`：保持 `preferredRangeX`（近了后退、超出 `attackRangeX` 才靠近），进入射程即施放；起手帧就是给玩家的预警。
- 未发现且没有 `wander`：站着不动。

### 7.2 行为标签（`behaviors` + `behaviorParams`）

| 标签 | 参数 | 效果 |
|---|---|---|
| `wander` | — | 空闲时随机走动 |
| `blink` | `everyTicks` | 离玩家 > 180 px 时瞬移到身旁 60~110 px |
| `possess` | `everyTicks` / `possessEveryTicks` / `possessSkillId` | 贴近后施放附身技（长起手 = 预警） |
| `explode` | `fuseTicks` / `radius` / `damageFlat` / `z1` | 贴近后点燃引信（红框跟自己），生效后自毁；`noLoot` |
| `reviveOnce` | `hpPct` / `delayTicks` | 第一次死亡 `delayTicks` 后以 `hpPct` 血站起（期间不清房、不计击杀） |
| `corpseExplosion` | `radius` / `telegraphTicks` / `damageFlat` | 死亡原地红框后爆炸 |
| `corpseTornado` | `radius` / `ticks` / `vx` / `damageFlat` / `hitInterval` / `telegraphTicks` | 死亡生成移动龙卷 |
| `summonBombs` | `everyTicks` / `invulnTicks` / `counts`（'1,3,6'）/ `monsterId` | 周期无敌并召唤自爆怪 |
| `healBoss` | `everyTicks` / `hpPct` | 每秒给 Boss 回 `hpPct`%（同类在场分摊） |
| `stationary` | — | 不移动 |

### 7.3 霸体

绿名 / Boss / 站桩物出生带霸体（`superArmor`）和可破霸体值（`superArmorHits`）：霸体期间挨打不掉动作、不被击退；每次命中 −1，归零 → 硬直（精英 60 / Boss 90 tick）+ 霸体失效，`ELITE_ARMOR_REARM_TICKS` 240 / `BOSS_ARMOR_REARM_TICKS` 300 后重装（发 `monster:armor`）。

---

## 8. Boss 控制器（boss.ts）

`BossController(entity, plan, startTick, armorHits)`，由 `DungeonRun.spawnMonster` 在刷出 `boss.monsterId` 时自动建（`run.boss`）。

- **特殊技**：冷却 → 预警（`telegraphTicks`：Boss 刹车站桩、`busy`，可选无敌；发 `boss:special state:'telegraph'`）→ 释放（`skillId` = 施放 Boss 技能槽里的技能；`effect` = 调副本机制 `onBossSpecial`）→ 冷却（`firstDelayTicks` 只管第一轮）。
- **破招**：预警期被打中 `breakHits` 次 → 特殊技作废、Boss 硬直 `brokenStunTicks`、霸体暂时失效（`state:'broken'`）；预警期被破霸体打出硬直也算破招。`boss:telegraphHit` 带当前命中数 / 需要数。
- **阶段**：`untilHpPct` = 本阶段保持到的血量，到了就进下一阶段（发 `boss:phase`，调机制 `onBossPhase`，全部特殊技按 `firstDelayTicks` 重排；阶段外的不出）。
- **无色感应**：玩家施放 `cubeSkillIds` 里的技能、或冷却 ≥ `cubeCooldownTicks` 的技能 → 调机制 `onHeroCubeCast`；机制用 `boss.startBurrow(ticks, emerge)` 让 Boss 潜地（无敌、不可选中、大脑站桩），结束时 `emerge()` 决定从哪冒出、放什么。
- **Boss 死亡**：`release()` 作废进行中的预警 / 潜地，不再排新招。
- 给表现层的只读视图：`boss.telegraphView()`（只在真预警 / 潜地时非空）、`boss.specialView()`（预警 / 破招硬直 / 潜地）、`boss.busy` / `burrowed` / `phaseIndex` / `phaseName`；`run.snapshot().boss` 已带 `phase / phaseName / special / specialName / specialState / specialRemainingTicks / specialTotalTicks / burrowed / invulnerableTicks`。

---

## 9. 副本专属机制（mechanics/）

`DungeonMechanic`（mechanics/index.ts）是可选钩子的集合，`DungeonDef.mechanicId` → `MECHANICS[id]` 工厂：

```ts
interface DungeonMechanic {
  readonly id: string;
  onRunStart?(run)  onRoomEnter?(run, room, index)  onRoomClear?(run, room, index)  onTick?(run, room, index)
  onHeroCubeCast?(run, skillId)          // 玩家放了无色技
  onBossSpecial?(run, boss, special)     // effect 型特殊技
  onBossPhase?(run, boss, phase)         // 阶段切换
  onZoneFired?(run, zone)
}
```

机制只通过 `DungeonRun` 的公开方法影响世界（`addZone / spawnMonster / killEntity / damageHeroDirect / emit` + `boss.startBurrow`），给表现层看的中间状态写 `run.mechanicState`。

**幽灵列车 `GhostTrainMechanic`**（dungeons.md §6）：

| 机制 | 规则 |
|---|---|
| 恶灵迷雾 | 房间 `hazard` 驱动（§6.4）。非 Boss 房 45~105 s 推完（清房时长的硬倒计时）；车头 25 s 起雾、240 s 推满（软狂暴：2 分钟时才推到房间中段） |
| 车长安全地带 | `mechanicState.safeZone = {x, y, radius:150, active, ownerId}` 跟随船长；地带外每秒掉 2% 最大 HP（直接扣血，每 15 tick 结算） |
| 无色感应 → 潜地撕咬 | 玩家放无色技且 Boss 不忙 → 潜地 90 tick（无敌）→ 在玩家身旁 ±90 px 冒出 + 脚下撕咬红框（42 tick，前 10 tick 追踪，150% 伤害） |
| 封印柱（阶段 1） | 进房 90 tick 召唤 ×3（房间中央为轴各隔 260 px）；每秒合计回 Boss 0.5%（可打掉，430 血；清掉后约 25 s 再召唤）；进阶段 2 全部崩碎、不再召唤 |
| 追踪拳头 | Boss 特殊技 `fist`（CD 7 s）：脚下红框 44 tick（前 12 tick 追踪），150% 伤害 |
| 全屏冲击波（阶段 2） | Boss 特殊技 `shockwave`（CD 10 s）：预警 45 tick（可破招 4 次 → Boss 硬直 120 tick）；释放 = 全房间高度 30 的区域，跳起可躲，120% 伤害 |

---

## 10. 自动试玩（testing/autopilot.ts，只给测试 / 试玩桥用）

`autopilotFrame(run, options?)` 每 tick 返回一份 `InputFrame`，只读 `DungeonRun`，**不作弊**（不加属性 / 无敌 / 直接 killEntity）。规则优先级（高 → 低）：

1. 雾里 / 雾沿贴身（非 Boss 房）→ 一律向右出雾；雾前缓冲（< `fogPressure` 140 px）内不许往左走，身后的远程残怪原地对齐纵深用飞行技能点掉；
2. 地面威胁（红框 / 区域 / 读条中的区域技）：带余量逃离，低矮的（冲击波 / 自爆 / 尸爆）生效前起跳；
3. Boss 可破招预警：贴身普攻凑破招次数，收尾前起跳；Boss 潜地：走到房间中央等它冒出；
4. 侧移躲朝自己起手的近战 / 突进 / 投射物 / 飞来的投射物；船长安全地带外往里走；Boss 房贴墙先离墙、贴雾让位；
5. 打目标（封印柱绝对优先 → 远程小怪 → 最近）；起手前算锁身期间会不会挨打。

诊断开关（环境变量）：`SEEDS=1,2,3` 指定种子、`DBG_ROOM=4` 打印从该房起每次受击 / 窒息 / 区域 / Boss 招式。每跑完一个种子打印一行摘要：通关时间 / 车头用时 / 进二阶段用时 / 被击 / 各来源伤害 / Boss 机制计数 / 封印柱回血总量。

---

## 11. 校准口径与测试

| 项 | 口径 |
|---|---|
| 英雄 | 训练场同款毕业面板 `GRADUATION_STATS.swordmaster`（HP 18000 / 物攻 6150 / 物防 4320 / 光强 60 / 物暴 50%） |
| 测试技能 | `testing/fixtures.ts` 自带一套（不依赖角色技能表）：旧版剑魂文档值 × 1/208，**一套 ≈ 4000 = Boss 40%**（与现版本剑魂等价；`fixtures.test.ts` 守护） |
| 怪物 | 布鲁 10 000 血 / 物防 20 000（= 训练场木桩）；其余 HP 按旧表 ÷ 约 140；攻击 = 旧基准 × 0.8（战斗时长约原来的 1.5 倍，单发同步下调） |
| 结果 | 8 个种子全部通关：整本 2.9~3.7 分钟，车头 1.3~1.8 分钟、必进二阶段，受击 9~26 次，通关剩余 HP 67%~100% |

```bash
pnpm exec vitest run src/sim/dungeon src/data/dungeons     # 单测 + 无头回归（约 2 秒）
SEEDS=3 DBG_ROOM=4 pnpm exec vitest run src/sim/dungeon/debug.test.ts   # 诊断某个种子
```

| 文件 | 覆盖 |
|---|---|
| `dungeon-run.test.ts` | 房间流转 / 门 / 多波次、玩家驱动与连击、死亡 / 复活币 / 放弃、掉落接口、召唤物清房、Boss 死亡作废潜地、整本无头全程（两阶段 + 封印柱 + 拳头 + 冲击波破招 + 无色感应 + 假死 / 召唤） |
| `debug.test.ts` | 8 种子无头回归 + 摘要 |
| `gate.test.ts` / `score.test.ts` | 门槛（等级 / 疲劳 / 抗魔奖惩 / 难度倍率 / 接线）、评分（满分 / 线性 / 等级 / 结算） |
| `boss.test.ts` | 特殊技生命周期 / 破招 / 阶段 / 潜地 / 死亡作废 / 无色感应接线 / 大脑站桩 |
| `ai.test.ts` | 近战 / 远程 / 站桩 / 精英霸体、假死 / 自爆 / 尸爆 / 龙卷 / 召唤 / 瞬移附身 / 封印柱回血 / 安全区、异常状态接线 |
| `status.test.ts` / `hazard.test.ts` / `zones.test.ts` | 异常纯函数、雾推进 / 呼吸 / 窒息、区域三轴 / 阵营 / 追踪 / 位移 |
| `testing/fixtures.test.ts` | 一套 ≈ 4000 口径 |
| `src/data/dungeons/ghost-train.test.ts` | 副本 / 怪物数据自洽（引用闭合、房间流程、门槛 / 评分、Boss 计划、可玩登记表） |

---

## 12. 表现层 / UI 接线指南（DungeonScene 待做）

`src/data/dungeons/index.ts` 的 `getPlayableDungeon(launch.dungeonId)` 取完整定义（没实装返回 undefined → 走原训练场占位）；选图列表仍是 `DUNGEON_LIST`（stub），两边 id 一致。建议接法：

1. `GameScene.create` 里 `launch.mode === 'dungeon' && getPlayableDungeon(launch.dungeonId)` → `scene.start(SCENE_KEYS.dungeon, launch)`（场景键加进 `SCENE_KEYS`，`config.ts` 注册 `DungeonScene`）。
2. `DungeonScene`：像素舞台用 `themeForDungeon(launch.dungeonId)`；固定步循环里 `run.step(stepper.stepMs / 1000, readFrame(keys))`——顿帧期间照常调（`step` 自己只推进顿帧），输入边沿要保留到解冻；面板键（I / K / M）与暂停走 `flow.bindGame` 的 `session.requestPanel / requestPause`，小地图用 `session.setRoom(...)`，结算数字用 `run.result`。
3. HUD 要点：Boss 血条（`snapshot().boss`：血量 / 阶段名 / 当前招式名与预警剩余 `specialRemainingTicks / specialTotalTicks` / 潜地半透明）、小地图（`dungeon.rooms[].grid` + 当前房 + 门开 `doorsOpen`）、门箭头（`door:open` 的 side）、雾（`snapshot().fog.x` 左侧盖一层雾 + 在雾里显示呼吸条 `fog.breath`）、区域红框（`snapshot().zones`：`telegraph > 0` 画红框，按 `z1` 低矮的提示可跳）、船长安全地带（`snapshot().mechanicState.safeZone` 画圈）、怪物头顶血条 + 绿名 / Boss 品级色、破招计数（`boss:telegraphHit`）。
4. 掉落：`loot` 传 `LootProvider`（掉落成员实现，入包见 docs/api/save.md）；结算面板读 `run.result.loot`。
5. 死亡：`hero:dead` → 弹「复活币（`run.reviveCoinsLeft`）/ 重新开始（`scene.restart()`）/ 回城」；`reviveWithCoin()` 返回 false 表示没币。
6. 试玩桥 `window.__OHMYGAME_PLAYTEST__.snapshot()` 建议带 `run.snapshot()`；`step(ms)` 逐步调 `run.step`（可配 `autopilotFrame(run)` 做无头冒烟）。

---

## 13. 新增一本副本（海贼 / 真野猪 / 异界）

1. 数据：`src/data/dungeons/<id>.ts` 写 `DungeonDef`（房间按 dungeons.md 的表；最后一间 Boss 房；雾等 `hazard` 可选），怪物写进 `src/data/monsters/<id>.ts` 并在 `monsters/index.ts` 的 `ALL_MONSTERS` 登记，专属技能 / buff 同理。
2. 机制：有「不按机制就过不去」的部分就实现 `DungeonMechanic`，在 `mechanics/index.ts` 的 `MECHANICS` 登记，`DungeonDef.mechanicId` 指过去；没有就不填。
3. 登记：`src/data/dungeons/index.ts` 的 `PLAYABLE_DUNGEONS` 加一行（id 与选图注册表一致，**不改那边的 id**）。
4. 测试：复制 `src/data/dungeons/ghost-train.test.ts` 改数据；在 `debug.test.ts` / `dungeon-run.test.ts` 加无头全程（先跑 `DBG_ROOM` 看机器人死在哪，再调数值——数值全是 ※ 设计值，在数据文件头写清口径）。
5. 文档：本文 §9 加机制表；`docs/architecture.md` 如有新目录同步。

---

## 14. 已知简化 / TODO

- 房间是一维线性排列（门只有左右），没有分支 / 多层网格；`grid` 只给小地图画。
- 异常持续伤害是固定值，不随来源面板缩放；异常只有 5 种，没有「混乱 / 束缚 / 感电」。
- 无药水：清房回 30% HP；没有无敌药 / 霸体药 / 神圣水晶（停雾）/ NPC 道具（增肺活量）。
- 召唤物不阻塞清房、清房即消失（原版召唤物会留到被打死）。
- 没有组队 / 复活币以外的死亡处理；疲劳只校验不扣（流程层扣）。
- Phaser `DungeonScene` 未做（见 §12）；游戏内现在还只能用自动试玩无头跑整本。
- Boss 预警圈 / 撕咬红框的表现、音效都没有；`weaponAmplify` 以外的装备乘区靠 `DamageFunction` / `modifiers` 注入。
