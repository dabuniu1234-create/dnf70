# 属性 / 面板 / 伤害公式接口（docs/api/stats.md）

> 纯规则层 `src/sim/stats/**`，统一从 `src/sim`（`../sim`）导入。数值依据 `docs/design/70/formulas.md`，算例对照与口径决定见 [formulas-impl.md](../design/70/formulas-impl.md)。
> UI / 装备 / 副本 / 角色成员只通过本文列出的 API 读写属性与伤害；不要在别处重写公式。

---

## 1. 一图看懂

```
StatLayer(base) ─┐
StatLayer(equipment) ─┼─ addLayers ─► computePanel(block, { antiMagicThreshold }) ─► StatPanel ─┐
StatLayer(buff) ─┘   （三层逐 key 相加）                                                     ├─► computeDamage(attacker, hit, defender, rng, options)
                                                                                                 └─► HUD / 调试面板显示
StatBlock = { level, base, equipment, buff, weaponElement }
```

- `StatLayer`：一张加算表，key 见 §2，单位为「点 / 百分点」（30 = 30%）。只写有值的 key。
- `StatBlock`：三层 + 等级 + 武器属性，不可变；换装备 = `withLayer(block, 'equipment', 新层)`。
- `StatPanel`：面板（整数），伤害公式与 UI 只读它。
- 实体通过 `EntityStats.block` 携带 `StatBlock`，`CombatWorld` 的默认伤害函数自动走全公式。

---

## 2. StatLayer 的 key

| 分组 | key | 含义 | 进面板的方式 |
|---|---|---|---|
| 四维 | `str` `int` `vit` `spr` | 力量 / 智力 / 体力 / 精神 | `strMultiplier = 1 + str/250`；HP = hp + vit×25（※）；MP = mp + spr×20（※） |
| HP / MP | `hp` `mp` | 体力 / 精神加成前的基础值 | 见上 |
| 物攻 | `weaponPhys` `enchantPhys` `otherPhys` `masteryPct` | 武器 / 附魔 / 其它基础物攻（如破极兵刃）/ 武器精通比率 % | `weaponPhysicalAtk = round((武器+附魔+其它) × (1+精通%))`；`physicalAtk = round(weaponPhysicalAtk × strMultiplier) + ignoreAtk` |
| 魔攻 | `weaponMag` `enchantMag` `otherMag` `masteryMagPct` | 同上（INT） | 同上 |
| 独立 / 无视 | `independent` `ignoreAtk` | 独立攻击；无视防御攻击力（强化 / 增幅，物魔通用） | 固伤 × independent/1000；`attack − ignoreAtk` 吃防御，`ignoreAtk` 不吃 |
| 暴击 | `pcrit` `mcrit` | 物理暴击 / 魔法暴击（百分点） | `clamp(pcrit/100, 0, 1)` |
| 属强 / 属抗 | `fireStrong` `iceStrong` `lightStrong` `darkStrong`；`fireResist` … `darkResist` | 四维属强 / 属抗 | 属强区 `1 + (属强 − 属抗)/220` |
| 防御 | `pdef` `mdef` | 物防 / 魔防 | 防御区 `1 − 防御/(防御 + 攻击方等级×200)` |
| 速度 | `aspd` `cast` `mspd` | 攻速 / 施放 / 移速（百分点） | `frameScale = 1/(1+aspd%)`、`castScale`、`moveSpeedMultiplier = 1+mspd%`（只算不接） |
| 命中 / 回避 | `hit` `evade` | 百分点 | `hitChance = clamp(0.95 + hit% − evade%, 0.05, 1)`（※，一期默认必中） |
| 黄字 / 白字 | `damagePct` `additionalPct` | 攻击类增幅 / 附加伤害（百分点，加算） | 伤害 × (1 + damagePct%)；白字独立结算 |
| 抗魔 | `antiMagic` | 抗魔值 | `computePanel(block, { antiMagicThreshold })` 时结算奖惩 |

`defineLayer()` 在数据表加载时校验（未知 key / 非数值抛错）。装备成员汇总装备时用 `addLayers(各件.layer)` 得到 `equipment` 层。

---

## 3. 核心 API

```ts
// 规则与函数：from '../sim'；毕业模板数据：from '../data/panels'
import { addLayers, combinePercentRegions, computeDamage, computePanel, createBlock, defineLayer, elementMultiplier,
         entityStatsFromBlock, hitChanceOf, independentRatio, layerFromBuffEffects, strengthGain, withLayer } from '../sim';
import { GRADUATION_BLOCKS, GRADUATION_STATS } from '../data/panels';

const block = createBlock({ level: 70, base: {...}, equipment: {...}, buff: {...}, weaponElement: 'light' });
const panel = computePanel(block, { antiMagicThreshold: 90 });           // → StatPanel（§4）
const stats = entityStatsFromBlock(block, { hpRatio: 1, mpRatio: 1, antiMagicThreshold: 90 }); // → EntityStats（带 block），world.spawn({ stats }) 直接用
const result = computeDamage({ panel }, hit, { panel: target.panel, resistMode: 'subtract' }, rng, options);
```

### computeDamage

```ts
interface DamageHit { damageType: 'physical'|'magical'|'fixed'|'true'; percent?; flat?; fixedScale?: 'str'|'int'; element?; elements? }
interface DamageOptions { skillDamagePct?; chargePct?; counter?; targetDefensePct?; mapReduction?; amplifyMultiplier?; alwaysHit? }
interface DamageBreakdown { amount; crit; missed; element; elementMultiplier; percentBase; fixedBase; ignoreBase;
  defenseReduction; defenseMultiplier; levelMultiplier; attackMultiplier; skillMultiplier; antiMagicMultiplier;
  targetDefenseMultiplier; mapMultiplier; critChance; counterMultiplier; amplifyMultiplier; main; white; whiteCrit; hitChance }
```

- `flat`：1000 独立基准下的固伤面板（「独立×k」→ k × 1000）；`fixedScale` 决定力量 / 智力、物防 / 魔防、物暴 / 魔暴。
- `skillDamagePct`：异界套技能增幅（乘算区），多件用 `combinePercentRegions(20, 30)` → 56 合并；`chargePct` 蓄力（独立乘区）。
- `counter`：破招 ×1.25；`alwaysHit` 缺省 true。
- `amplifyMultiplier`：武器增幅乘区（`stats/amplify-bonus.ts` `amplifyDamageMultiplier(weaponAmplify)`，amplify-rework-spec §2：+1~+10 每级 ×1.05 叠乘、+11~+15 每级 ×1.10，+10 ≈ 1.629 / +13 ≈ 2.168 / +15 ≈ 2.623）。乘在最终伤害上——所有乘区（暴击 / 破招）之后、白字之前；缺省 / ≤0 = 1。`defaultDamage` 与剑魂 / 狂战士的自定义伤害函数都从 `attacker.weaponAmplify`（`EntityStats.weaponAmplify`，出生方用 `equipment/loadout.ts weaponAmplifyOf(loadout)` 从武器部位读出）取值；非武器部位增幅不进伤害（只加物防）。
- 返回值冻结；`amount` = round(主伤害) + round(白字)，下限 1，miss = 0。

### 与 CombatWorld

```ts
const world = new CombatWorld({ …, antiMagicThreshold: 90 });   // 异界本传门槛；缺省不结算
const hero = world.spawn({ kind: 'player', stats: GRADUATION_STATS.swordmaster, skills: new SkillRuntime(SWORDMASTER_SLOTS), … });
```

默认伤害函数 `defaultDamage`（`src/sim/combat/damage.ts`）：`panelOfEntity(entity)` 有 `block` 走全公式（buff 层 = `block.buff` + 实体 BuffRuntime 聚合），没有则用扁平字段拼最小面板。`DamageResult.breakdown` 可直接给飘字 / 调试面板。

### 数据侧现成入口（src/data/panels.ts）

- `GRADUATION_TEMPLATES[id]`：§7 毕业模板；`GRADUATION_BLOCKS[id]`：拆成 base + equipment 的 `StatBlock`；`GRADUATION_STATS[id]`：可直接 `spawn` 的出生属性（满血满蓝）。
- `TRAINING_HERO.stats`（src/data/training.ts）= `GRADUATION_STATS.swordmaster`。

---

## 4. StatPanel 字段

`level, str, int, vit, spr, strMultiplier, intMultiplier, hp, mp, weaponPhysicalAtk, physicalAtk, weaponMagicalAtk, magicalAtk, ignoreAtk, independent, pcrit, mcrit, elStrong{fire,ice,light,dark}, elResist{…}, pdef, mdef, hitPct, evadePct, aspd, cast, mspd, frameScale, castScale, moveSpeedMultiplier, damagePct, additionalPct, antiMagic, antiMagicThreshold, antiMagicBonus, antiMagicPenalty, weaponElement`

显示建议：物攻显示 `physicalAtk`（面板，含无视），hover 再给 `weaponPhysicalAtk` / `ignoreAtk`；暴击显示 `pcrit` / `mcrit`（0..1 → 百分比）。

---

## 5. 带 Buff 的面板（UI 显示用）

```ts
const effects = hero.buffs.aggregate(BUFF_REGISTRY);
const shown = computePanel(withLayer(hero.block, 'buff', addLayers(hero.block.buff, layerFromBuffEffects(effects))), { antiMagicThreshold });
```

与伤害结算走同一条路（`panelOfEntity(entity, effects, threshold)` 已封装）。

---

## 6. 测试

`src/sim/stats/panel.test.ts`、`damage.test.ts`、`growth.test.ts`、`src/data/panels.test.ts`：公式单测按 formulas.md 算例逐条钉死（6136 / 13943 / 20915 / 300087 / 303240 / 332595 …），训练场默认种子 70 普攻一式第 4 步 = 13,943（非暴击）。
