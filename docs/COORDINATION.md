# 双窗口协调 · 2026-12-10 21:25 起

> 两个 DSH 窗口共享 `D:\DNF` 工作区。**主导权：max 窗口**（主模型 glm / max 路由）。pro 窗口只执行 max 窗口分派的任务，并在此文件汇报。
> 规则：①文件域不重叠 ②开工前先读本文 ③每次派工/完成在「日志」节追加一行 ④提交只 add 自己文件域 ⑤先 `git pull --rebase` 再 push。

## 文件域划分（严格）

| 域 | 归属 | 文件 |
|---|---|---|
| 武器研究 | **pro（在跑，勿动）** | `docs/design/70/weapons-55-70.md`、`docs/design/70/sources.md` |
| 像素图标 | **pro（在跑，勿动）** | `src/phaser/pixel/weapon-icon.ts`、`weapon-icon.test.ts`、`tools/weapon-icons-preview.mjs` |
| 图鉴面板 | **pro（在跑，勿动）** | `src/data/equipment/codex.ts`、`src/ui/screens/WeaponCodexScreen.ts`、`src/ui/codex-icon-bridge.ts`、`src/ui/flow.ts`、`src/sim/input.ts`、`src/sim/keybinds.ts`、`src/ui/screens/TownScreen.ts`、`src/phaser/scenes/GameScene.ts`、`src/ui/panels.css`（.codex- 段）、`src/ui/keys.ts` |
| 副本 / 幽灵列车 | **max（可派）** | `src/sim/dungeon/**`、`src/data/monsters/**`、`src/data/dungeons/**` |
| 存档 / 掉落 | **max（可派）** | `src/save/**`、`src/sim/loot/**`、`src/data/loot/**`、`src/ui/storage.ts`、`docs/api/save.md`（注意 `src/ui/keybind-store.ts` 若要改，等 pro 图鉴面板完成后） |
| 狂战士 | **max（可派）** | `src/data/characters/berserker.ts`、`src/sim/skills/berserker/**`、`docs/design/70/characters/berserker.md` |
| 阿修罗 | **max（可派）** | `src/data/characters/asura.ts`、`src/data/skills/asura.ts`、`src/sim/skills/asura/**`、`docs/design/70/characters/asura.md` |
| 共享（需协调） | 改前在本文日志登记 | `README.md`、`HANDOFF.md`、`docs/architecture.md`、`src/ui/flow.ts`（图鉴面板完成后释放）、`package.json` |

## 额度（pro 窗口监控员每 120s 巡检，80% 预警 / 90% 自动收尾）
- 日志：`logs/quota.jsonl`；告警：`logs/QUOTA_ALERT.txt`
- 2026-12-10 21:21：max 5h 1% / 月 5%；pro 5h 23% / 月 11%

## pro 窗口当前任务（来自 21:05 派工）
- [x] 武器研究 → `weapons-55-70.md` 已落盘，收尾中
- [ ] 像素图标绘制器 → 进行中
- [ ] 图鉴面板 + J 键 + 城镇入口 → 进行中

## max 窗口建议首批派工（按优先级，各一个子智能体并行）
1. **存档系统**（用户硬性要求）：SaveData 全量 + 迁移链 + localStorage + 掉落表
2. **幽灵列车平衡**：修 5 个老基线失败（Boss 已归一 10000 血，剑魂已重算，需重新校准 Boss 房与机器人）
3. **狂战士键位表 + 训练场工厂函数**：修 `data.test` 默认键位失败；写 `createBerserkerWorld` 工厂 + 接线说明（GameScene 归 pro，待释放后由 max 接线）
4. 阿修罗全技能（可选，额度允许时）

## 日志（追加）
- 21:25 pro：建立协调文件；三条线进行中。
