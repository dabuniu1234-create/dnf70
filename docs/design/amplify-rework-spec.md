# 增幅系统重做规格（2026-12-08 用户确认）

> 用户规则：① 装备养成只保留**增幅**（删除强化、删除扭曲红字）；② **成功率固定 50%（2026-12-11 改；原为 22% = 原版克伦特增幅 + 宠物口径），失败率 50%**；③ **失败只降一级，装备永不破碎**；④ 增幅对伤害的提升：**+1~+10 每级 ×1.05（叠乘），+11~+15 每级 ×1.10**；⑤ **仅武器增幅提升伤害**，其他部位增幅只加防御；⑥ 做出原版增幅炉的感觉（克伦特）；⑦ **（2026-12-11 追加）强化同口径**：成功率固定 50%（原版 §3.1 逐级表不采用）、失败只降 1 级、永不归 0 / 破碎（原版 §3.2 的归 0 / 破碎不采用）

## 1. 规则层（src/sim/equipment/amplify.ts）

```ts
export const AMPLIFY_SUCCESS_RATE = 50;            // 固定成功率 50%（2026-12-11 改；原为 22%，失败率 50%，失败只降一级）
export function amplifySuccessRate(_target: number): number { return 50; }
export function amplifyFailureRule(_target: number): AmplifyFailureRule { return 'drop'; }  // 失败降 1 级（+0 失败仍 +0）
```
- 删除 `TWIST_COST_GOLD`（已删）、`enhance.ts` 的强化流程从 UI 移除（文件保留，不接面板；`enhanceIgnoreAtk` 表仍被增幅引用，保留）
- 费用：沿用 `amplifyCost`（矛盾 + 金币随等级递增；金币自 2026-12-11 起随强化公式 ÷ 100，`ENHANCE_GOLD_SCALE`，用户定）

## 2. 增幅伤害乘区（src/sim/stats/damage.ts 或 swordmaster/rules.ts）

新增纯函数：
```ts
/** 武器增幅对总伤害的乘区：+1~+10 每级 ×1.05 叠乘；+11~+15 每级 ×1.10 叠乘 */
export function amplifyDamageMultiplier(weaponAmplify: number): number {
  const a = Math.max(0, Math.min(15, Math.floor(weaponAmplify)));
  const low = Math.min(a, 10), high = Math.max(0, a - 10);
  return Math.pow(1.05, low) * Math.pow(1.10, high);
}
```
- 乘在**最终伤害**上（所有乘区之后、白字之前），只读**武器部位**的 `amplify`；非武器部位增幅不进伤害
- 接入点：`src/sim/combat/damage.ts defaultDamage` 取 attacker 装备层里武器的 amplify（规则层目前用 StatBlock，不含装备实例；需要 combat 层能拿到武器 amplify——方案：`CombatWorld.spawn` 时 stats 新增可选字段 `weaponAmplify?: number`，由 GameScene/副本从 Loadout 读出传入；`defaultDamage` 读 `attacker.weaponAmplify`）
- 非武器部位增幅：每级 +200 物防（※），进 `loadout.itemLayer`（已有 `amplifyRedValue` 加四维，再加 `pdef: 200×level`）

## 3. 增幅炉 UI（NpcDialogScreen 的 amplify 面板 → 独立「增幅炉」面板）

原版克伦特增幅炉的感觉：
- **布局**：中间是一个炉子图形（CSS 画：深色炉体 + 香槟金边 + 炉口发光），武器图标放炉口；左右是材料栏（矛盾 ×N、金币）与成功率 **50%** 大字；底部「增幅」大按钮（香槟金霓虹）与「取消」
- **动效**：点增幅 → 炉口光效亮起 1.2s（火焰粒子 CSS animation，橙红→金），期间按钮禁用；结果揭示：
  - 成功：金光爆发 + 「增幅成功！+N」（金色飘字），武器 +N 角标跳动
  - 失败：炉火熄灭（灰暗）+ 「增幅失败…−1」（灰字），+N 角标掉一级
- **连续增幅**：勾选「自动增幅到 +N」（下拉 +5/+8/+10/+12/+15），失败降级后自动继续，直到达标或材料耗尽；每步间隔 1.4s
- **预期统计**：面板显示「到 +N 期望材料」，如实算：成功率 50% → 每级至少 1/0.5 = 2 次；失败只降一级还要回爬，UI 按随机游走 e_k = 1/p + ((1-p)/p)·e_{k-1}（e_0 = 1/p）算每级期望次数再乘该级费用（到 +5 = 30 次、+10 = 110 次、+15 = 240 次），让用户有心理预期
- 删除强化面板（enhance）、扭曲红字（已删）；凯丽的选项改为「装备增幅」？——不，按原版：增幅只在克伦特。凯丽保留出售/购买/修理；她的「装备强化」选项删除（规则层 enhance 保留但不接）

## 4. 平衡预期（0 强化 → 现在叫「0 增幅」）

| 武器增幅 | 乘区 | 一套打 Boss（基准 40.0%） |
|---|---|---|
| +0 | 1.000 | 40.0% |
| +10 | 1.629 | 65.2% |
| +13 | 2.168 | 86.8% |
| +15 | 2.624 | 105.0% |

## 5. 测试
- `amplify.test.ts`：成功率恒 50、失败规则恒 drop、+0 失败仍 +0、费用递增、`amplifyDamageMultiplier` 各级数值（+5 1.276、+10 1.629、+11 1.792、+13 2.168、+15 2.624）
- `balance.test.ts` 新增：weaponAmplify 10/13 时一套占比 = 40.0% × 乘区 ±0.5%
- 非武器增幅加防御：loadout 测试
