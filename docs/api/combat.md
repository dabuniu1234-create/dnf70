# 战斗核心接口（docs/api/combat.md）

> 纯规则层 `src/sim/core` + `src/sim/combat`。所有「帧」= 60Hz 规则 tick（1 秒 = 60 tick）。
> 坐标：x 横向、y 纵深（0 后 → 前）、z 高度。命中 = 横向重叠 ∧ 纵深重叠 ∧ 高度重叠。
> 数值依据 `docs/design/70/formulas.md`、`characters/*.md`；本文只定接口。

---

## 1. 一图看懂

```
InputFrame ──tryCast(slot)──► ActiveCast ──每 tick tickCasts()──► 攻击框 boxesOverlap(受击框)
                                     │                                   │ 命中
                                     │                                   ▼
                              phaseAt(frame, tick)              applyHit(attacker, target, HitSpec, …)
                                     │                                   │
                                     ▼                                   ├─ 伤害（DamageFunction，可注入）
                              idle / jump                          ├─ 顿帧 hitStopTicks（全世界冻结）
                                                                     ├─ 霸体 / 无敌判定
                                                                     ├─ 击退 / 浮空 / 倒地 / 硬直 / 抓取
                                                                     └─ debuff → 事件 combat:hit（飘字 / 震屏）
```

表现层只做三件事：把输入动作交给 `tryCast`，每 tick 调 `world.step(dt, held)`，订阅事件播放特效。

---

## 2. 实体（core/entity.ts）

```ts
interface CombatEntity {
  id; kind: 'player'|'enemy'|'dummy'; team: 'player'|'enemy'; motion: 'external'|'world';
  pos: Vec3; vel: Vec3; facing: 1|-1; onGround: boolean;
  hp; maxHp; mp; maxMp; level; physicalAtk; magicalAtk; critChance; defense;
  state: EntityState; stateTicks;        // idle | move | jump | attack | skill | hit | airborne | down | dead
  hitstunTicks; knockdownTicks;          // 受击硬直 / 倒地计时
  invulnerableTicks;                     // 无敌帧（命中记 miss，不掉血不打断）
  superArmor; superArmorBase; superArmorHits?;   // 霸体 = 固有 ∨ buff ∨ 技能施放；霸体值可被 superArmorBreak 扣破
  grabbedById?;                          // 被抓取时跟随抓取者
  body: { hw; hd; z0; z1 };              // 受击框（脚底原点）
  buffs: BuffRuntime; skills?: SkillRuntime;
}
```

- `motion = 'external'`（玩家）：场景在它能行动时用 `stepPlayer`，不能行动时用 `world.stepBody()`。
- `motion = 'world'`（怪 / 木桩）：`world.step()` 自动积分（重力 / 地面 / 边界 / 击退摩擦）。
- `canAct(e)`：受控状态 ∧ 无硬直 ∧ 未被抓取 ∧ 存活。

### 状态机（core/state-machine.ts）

| 状态 | 进入 | 离开 |
|---|---|---|
| idle / move / jump | 受控 | 施放、受击、死亡 |
| attack / skill | `tryCast` 成功 | 动作结束 → idle（空中 → jump）；受击（非霸体）→ hit |
| hit | 被击中（有硬直） | `hitstunTicks` 归零 → idle |
| airborne | 浮空（`launchHeight`） | 落地 → down |
| down | 倒地（`knockdownTicks`） | 归零 → idle + **起身无敌 60 tick** |
| dead | hp = 0 | 不可逆 |

---

## 3. 帧数据（core/frame-data.ts）

```ts
interface FrameData {
  startup: number;      // 起手
  active: number;       // 每段有效帧
  recovery: number;     // 收招
  hits?: number;        // 段数（默认 1）
  hitInterval?: number; // 多段间隔
  cancelFrom?: number;  // 从第几帧起可取消（缺省 = 最后一段有效帧结束）
  cancelInto?: ('attack'|'skill'|'jump'|'move')[];   // 可取消到哪些，缺省全部
}
phaseAt(frame, tick, hits?) → { phase: 'startup'|'active'|'recovery'|'done', hitIndex }
```

第 i 段有效帧起点 = `startup + i·(active + hitInterval)`。有效帧内**每帧**做判定，同一目标同一段只结算一次（目标在有效帧内走进攻击框也会被打到）。

---

## 4. 技能（combat/skills.ts）

```ts
interface SkillDef {
  id; name; type: 'melee'|'multi'|'projectile'|'area'|'sustained'|'dash'|'grab'|'buff';
  frame: FrameData; cooldownTicks; mpCost;
  hit?: HitSpec;                       // 命中效果
  range?: { reach; depth; z0; z1; offset? };   // 攻击框：从身体前缘向前伸 reach
  dash?: { distance; frames };         // 位移
  projectile?: { speed; lifetimeTicks; radius; count?; spreadDepth?; pierce?; gravity? };
  area?: { radius; ticks; hitInterval; z0?; z1?; followCaster? };
  selfBuffId?: string;                 // 施放时给自己上的 buff
  charge?: { maxTicks; damageBonusPctPerTick };  // 按住技能键蓄力（每 tick +伤害%）
  superArmorTicks?; invulnerableTicks?; airOk?; comboNext?;   // 普攻连段 = comboNext
}

interface HitSpec {
  damagePercent?; damageFlat?; damageType: 'physical'|'magical'|'fixed'|'true';
  fixedScale?: 'str'|'int';   // 固伤按力量 / 智力加成（默认 str），决定物防 / 魔防与物暴 / 魔暴
  element?; elements?;        // 技能自带属性；缺省继承武器属性；多重属性取目标最低属抗
  hitstopTicks?;          // 缺省 = 调参 combat.hitStopMs
  hitstunTicks;           // 受击硬直
  knockbackDistance?;     // 沿攻击者朝向；缺省 = 调参 combat.knockbackDistance；0 = 不退
  knockbackDepth?;        // 纵深击退
  launchHeight?;          // > 0 浮空（按高度反推起跳速度）
  knockdownTicks?;        // 直接倒地 / 浮空落地后的倒地时长
  superArmorBreak?;       // 霸体值扣除
  debuffId?; grabTicks?;
}

/** 装备（异界套）注入点：全部百分比加算 */
interface SkillModifiers { damagePct; cooldownPct; mpPct; hitsPct; rangePct; hitstopPct }
```

### 技能槽

`SkillRuntime(slots)`：`slots[0]` = 普攻，`slots[1..6]` = Z A S D F G（`SLOT_ACTIONS` / `SLOT_KEYS`）。每个实体一份：槽位 + 冷却表。

---

## 5. CombatWorld（combat/combat.ts）

```ts
const world = new CombatWorld({ tuning, rng, skills: SKILL_REGISTRY, events, buffs: BUFF_REGISTRY, damage?, modifiers? });

world.spawn({ kind, name, pos, stats, skills?, body?, superArmor?, superArmorHits? })   // → CombatEntity
world.tryCast(casterId, slot)   // → ActiveCast | { rejected: 'noSkill'|'unknown'|'cooldown'|'mp'|'state'|'busy' }
world.step(dt, heldActions?)    // 每 tick 调一次（held 用于蓄力判定）
world.stepBody(entity, dt, friction?)   // external 实体不能行动时由场景调用
world.attackBoxOf(caster, def, mods)    // 调试 / 判定复用
world.applyHit(attacker, target, spec, skill, mods, chargeBonusPct, hitIndex, knockDir?)  // → HitOutcome
world.reseed(seed)
```

### tryCast 规则

1. 施放者受控（或处于可取消窗口）→ 2. 技能存在、`airOk` 满足 → 3. 冷却为 0 → 4. MP ≥ `mpCost·(1+mpPct%)`
→ 扣 MP、进冷却（`cooldownTicks·(1+cooldownPct%)`）、状态置 attack/skill、霸体 / 无敌 / 自身 buff、建 `ActiveCast`、发 `skill:cast`。
普攻连段：施放中再按攻击，若 `frame ≥ cancelFrom` 且当前技能有 `comboNext`，则接下一段（普攻无冷却）。

### step(dt) 每帧顺序

1. `hitStopTicks > 0` → 只递减并返回（**全世界冻结**：施放帧、冷却、buff、硬直都停）；
2. 计时：冷却、buff（到期 / 持续伤害）、无敌帧、硬直 / 倒地归零、霸体重算；
3. 施放推进：蓄力停留 → 帧 +1 → 技能霸体 / 无敌 → 位移速度 → 首个有效帧生成投射物 / 区域 → 有效帧判定；
4. 投射物飞行与命中（穿透可连中）；5. 区域按 `hitInterval` 结算；6. world 实体运动、抓取跟随。

### applyHit 结算顺序

无敌（→ `combat:miss`）→ 伤害（`DamageFunction`）→ 顿帧（取较大者，`hitstop:start`）→ 霸体（扣霸体值，归零破除）→
非霸体：击退速度（`knockbackVelocityFor`，总位移 = 距离）→ 浮空 / 追打 / 倒地 / 硬直 → 抓取 → debuff → 死亡（`entity:died`）→ `combat:hit`。

### 伤害接口（combat/damage.ts）

```ts
type DamageFunction = (ctx: { attacker; target; skill; hit; modifiers; chargeBonusPct; targetDefensePct;
  attackerEffects: AggregatedEffects; antiMagicThreshold?: number; rng }) => { amount; crit; breakdown? };
```

默认实现 `defaultDamage` 现在是**属性 / 公式层的适配器**（接口见 [docs/api/stats.md](stats.md)，算例见 [formulas-impl.md](../design/70/formulas-impl.md)）：
`panelOfEntity(entity)` 把实体换成 `StatPanel`（有 `entity.block` 走 formulas.md 全公式：属强 / 无视拆分 / 固伤 / 等级差 / 暴击 / 破招 / 白字 / 抗魔；没有 block 则用扁平字段 `physicalAtk / magicalAtk / critChance / defense` 拼最小面板，旧行为不变）→ `computeDamage()`。
`breakdown` 带每个乘区的取值。`CombatWorldOptions.antiMagicThreshold` 为地下城抗魔门槛；`HitSpec` 新增 `fixedScale` / `element` / `elements`，`damageFlat` = 1000 独立基准的固伤面板（「独立×k」→ k×1000）。

---

## 6. 事件（sim/events.ts · SimEvents）

| 事件 | 载荷 | 表现层用途 |
|---|---|---|
| `skill:cast` | id, skillId, slot | 起手弧光、音效 |
| `skill:rejected` | id, skillId, reason | 冷却 / 无 MP 提示 |
| `combat:hit` | attackerId, targetId, skillId, hitIndex, tick, x/y/z, damage, crit, killed, hitstopTicks, targetState | 飘字、白闪、震屏 |
| `combat:miss` | attackerId, targetId, skillId, x/y/z | 「无敌」飘字 |
| `hitstop:start` / `hitstop:end` | ticks | 顿帧表现（可选） |
| `entity:state` | id, from, to | 动画切换 |
| `entity:died` | id, kind, x/y/z | 死亡表现、重生 |
| `projectile:spawn` / `projectile:end` | id, ownerId, skillId, 位置 / 速度 / 半径 | 剑气飞行 |
| `area:spawn` / `area:end` | id, ownerId, skillId, 位置, 半径, ticks | 剑阵 |
| `buff:added` / `buff:ended` / `buff:tick` | id, buffId, stacks / damage | buff 图标、跳伤飘字 |

---

## 7. buff / debuff（core/buffs.ts）

```ts
interface BuffDef { id; name; durationTicks (<=0 永久); maxStacks; stackMode: 'refresh'|'stack'|'independent';
  effects: { damagePct?; defensePct?; speedPct?; atkAdd?; critAdd?; superArmor?; stun? };
  dotIntervalTicks?; dotDamage? }
```

- refresh：刷新时长不叠层；stack：每次 +1 层至上限；independent：每个来源一份。
- 聚合 `aggregate()`：数值按层相加（防御减伤上限 90%），标记取或；每 tick 由 world 重算 `entity.superArmor`。
- 数据表 `src/data/buffs.ts`（破极兵刃 / 出血 / 流心霸体）。

---

## 8. 场景接入清单（以 GameScene 为例）

1. `create()`：建世界、`spawn` 玩家（`motion` 默认 external、`skills: new SkillRuntime(SWORDMASTER_SLOTS)`）与木桩；订阅事件；`setPlaytestTarget(this)`。
2. 每个固定步 `simStep()`：
   - 顿帧中只调 `world.step(dt)`；
   - 否则读 `InputFrame` → 能行动则 `stepPlayer(hero, frame, …)`（并把 idle/move/jump 反映到 `hero.state`），否则 `world.stepBody(hero, dt, 受击 ? 摩擦 : undefined)`；
   - `pressed` 里有 attack / skill1..6 → `world.tryCast(hero.id, slot)`；`endStep`；`world.step(dt, frame.held)`。
3. 表现：`HeroView` / `DummyView` 按纵深投影，`CombatEffects` 订阅事件（飘字 / 弧光 / 震屏 / 投射物 / 区域），HUD 技能槽读 `hero.skills.remaining(id)`。

---

## 9. 新增一个技能

1. 在 `src/data/skills/<character>.ts` 追加 `SkillDef`（% / CD 取 `docs/design/70`，帧数据标 ※）；放进 `ALL_SKILLS`。
2. 把 id 放进该角色的 `SkillSlots`。
3. 若是新形态（例如抓取）且现有 `HitSpec` 表达不了，先在 `HitSpec` 加字段并补 `combat.test.ts`，再写数据。
4. 异界套效果：实现一个 `ModifierProvider`（技能 id → `SkillModifiers`），建世界时传入。

---

## 10. 已知简化

- 攻击框是矩形（横向 × 纵深 × 高度），没有扇形 / 圆形近战判定（区域效果是圆形）。
- 追打只做「保持浮空 + 小上抛」，没有空中连击计数 / 保护（DNF 的空中受击保护待补）。
- 投射物不带高度下坠攻击判定（gravity 只影响轨迹），穿透按命中顺序结算。
- 没有格挡 / 受身蹲伏的规则实现（键位已预留：Space = recover）。
