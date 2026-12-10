# 键位 / 技能槽 · 规则层接口与 UI 接线清单

> 对应 `docs/design/70/main-design.md` §3（键位，原版 DNF 默认）与 §7.1（2.11 slots / 2.12 keybinds 按角色存档）。
> 规则层实现：`src/sim/input.ts`、`src/sim/keybinds.ts`、`src/sim/combat/skills.ts`、`src/save/index.ts`。

## 1. 默认键位（`DEFAULT_KEYMAP`，与 §3.1 一致）

| 动作 Action | 默认键 | 中文标签 `ACTION_LABELS` |
|---|---|---|
| left / right / up / down | ← → ↑ ↓ | 左移 / 右移 / 后移 / 前移 |
| attack | X | 普通攻击 |
| jump | C | 跳跃 |
| recover | Space | 受身 |
| skill1 … skill6 | A S D F G H | 技能快捷栏 1 … 6 |
| skill7 … skill12 | Q W E R T Y | 技能快捷栏 7 … 12 |
| command | Z | 指令技能（第 13 个技能槽） |
| pet | V | 宠物攻击（一期预留，规则层无行为） |
| inventory | I | 背包 |
| skillPanel | K | 技能窗口 |
| map | M | 状态窗口 / 选图 |
| codex | J | 武器图鉴（只读；战斗与城镇都能开） |
| pause | Esc | 菜单 |
| confirm | Enter / NumpadEnter | 确认 |

药水栏 1–6（§3.1 备选）一期未绑定。

## 2. 技能槽（`src/sim/combat/skills.ts`）

- `SLOT_ACTIONS`（长度 **14** = `SLOT_COUNT`）：下标 0 = `attack`（X），1–6 = `skill1..6`（A S D F G H），7–12 = `skill7..12`（Q W E R T Y），13 = `command`（Z，`COMMAND_SLOT`）。
- `SLOT_KEYS` = `['X','A','S','D','F','G','H','Q','W','E','R','T','Y','Z']`，**只是默认值**；玩家改键后 HUD 必须用 `keyLabel(keybinds[SLOT_ACTIONS[i]][0])` 显示。
- `SkillRuntime` 构造：传入的 slots **超过** `SLOT_COUNT` 抛错；**不足自动补 null**（旧的 7 格数据 / 怪物技能表继续可用，下标不变）。
- 角色默认槽：`SWORDMASTER_SLOTS`（4 页，`loadouts.ts`）、`BERSERKER_SLOT_PAGES`（3 页）、`TEST_SLOTS` 均已改为 14 格；原 1–6 格技能位置不变，7–13 格为 `null`（角色文档无「默认键位」列，待角色成员填）。
- 文档口径提醒：main-design §7.1 2.11 写「长度 13」，但 §3.2 列出下标 0–13 共 14 个；代码按 **14** 实现（13 个技能槽 + 普攻），请文档负责人统一。

## 3. `src/sim/keybinds.ts` API

```ts
type Keybinds = Readonly<Record<Action, readonly string[]>>;   // 与 KeyMap 同构，可直接传给 pressCode(state, code, map)
defaultKeybinds(): Keybinds                                     // 原版默认，每次新对象
rebind(current, action, code): { next: Keybinds; swappedWith?: Action } // 冲突即交换；非法键码抛错；绑到已有键原样返回
validateKeybinds(k): string[]                                   // 空数组 = 合法
normalizeKeybinds(raw: unknown): Keybinds                       // 读档入口，永远返回合法对象
actionForCode(k, code): Action | undefined
isKeyCode(code): boolean
keyLabel(code): string                                          // KeyA→A、ArrowLeft→←、Space→Space、Numpad1→1、virtual:x:jump→jump
keyLabels(k, action): readonly string[]
```

改键面板推荐流程：监听 `keydown` 取 `event.code` → `Escape` 取消 → `rebind(current, action, code)` → 若 `swappedWith` 存在提示「已与〈动作〉交换」→ `validateKeybinds(next)` 为空再写入角色存档。恢复默认 = `defaultKeybinds()`。

## 4. 存档接线点（`src/save/index.ts`）

```ts
interface CharacterKeybindsSnapshot { characterId: string; keybinds: Keybinds; slots: readonly (string|null)[] }
defaultCharacterKeybinds(characterId, slots?)  // 新建角色
normalizeCharacterKeybinds(raw)                // 读档：slots 补齐 / 截断到 SLOT_COUNT，keybinds 过 normalizeKeybinds
```

存档成员（t14）实现 `SaveData` 时把这两项放进 `characters[].keybinds` / `characters[].slots`，**不要**放全局 `settings`；写盘走 `src/ui/storage.ts`。

## 5. UI 成员需要跟进的接线点

| 位置 | 现状 | 要做 |
|---|---|---|
| `src/ui/screens/KeybindScreen.ts` | 新文件，`import '../sim/input'` / `'../sim/keybinds'` 路径少一级，typecheck 报错 | 改为 `../../sim/input`、`../../sim/keybinds`；动作列表用 `ACTIONS` + `ACTION_LABELS` |
| `src/ui/flow.ts:226` | `PauseScreenOptions` 与实参不匹配（typecheck 报错） | UI 成员自行收口（非本任务改动） |
| `src/ui/keys.ts` | `keyLabel` 已改为从 `sim/keybinds` re-export；`battleHints()` 仍读 `DEFAULT_KEYMAP` | 让 `actionKeys` / `battleHints` 接收当前角色的 `Keybinds`（默认参数 `DEFAULT_KEYMAP`），换角色 / 改键后提示跟着变；HUD 技能提示建议分成「A S D F G H」「Q W E R T Y」两组并单列 Z 指令 |
| `src/phaser/scenes/GameScene.ts:212` | `for slot < SLOT_COUNT` 把所有槽的按下都 `tryCast` | 现在 SLOT_COUNT = 14，逻辑无需改；但第 323 行画 HUD 用 `SLOT_KEYS[i]`，应改为 `keyLabel(keybinds[SLOT_ACTIONS[i]][0])`，并按「普攻 + 栏1(6) + 栏2(6) + 指令(1)」分组排版 |
| `src/phaser/scenes/GameScene.ts` 输入分发 | 若直接用 `DEFAULT_KEYMAP` | 进本 / 换角色时把角色存档的 `keybinds` 传给 `pressCode(state, code, keybinds)`；`pet`(V) 一期无动作，按下忽略即可 |
| 键盘监听 | — | 改键界面打开时不要把 `Escape` 当 `pause`；用 `event.code` 不用 `key` |
| 菜单键 I / K / M / J | 动作名 `inventory` / `skillPanel` / `map` / `codex` 已在 ACTIONS | 在 DOM 覆盖层按动作名开对应窗口（M 窗口内含选图入口；J = 武器图鉴，`flow.openPanel('codex')`） |
| 触屏 `src/ui/touch.ts` | `pressAction(state, action)` 走 `virtual:touch:<action>` | 需要给 skill7..12 / command 补虚拟键或分页；键码格式已校验通过 |

## 6. 测试

`src/sim/input.test.ts`（默认键位、标签、SLOT 对齐）、`src/sim/keybinds.test.ts`（默认 / 交换冲突 / validate / normalize / keyLabel / 存档接线点）。
运行：`pnpm exec vitest run src/sim src/save src/data`。
