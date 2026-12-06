# 美术升级报告（t18 · 程序化像素风）

> 状态：**进行中**（2026-12-06 22:05 因额度耗尽暂停）。已完成 ① 场景舞台、② 像素小人与基础动画；③ 技能特效、④ HUD 皮肤未做。
> 所有画面均由代码绘制（`src/phaser/pixel/**`），不含任何图片 / 字体 / 音频文件，不使用 DNF 官方素材。

## 1. 截图对比（Chrome 无头 1280×720，`node tools/art-shots.mjs <目录> 1280 720`）

| 场景 | 升级前（灰盒） | 升级后（像素舞台 + 像素小人） |
|---|---|---|
| 标题 | out/art/before/1280-01-title.png | out/art/after-actors/1280-01-title.png |
| 城镇 | out/art/before/1280-03-town.png | out/art/after-actors/1280-03-town.png |
| 训练场·站立 | out/art/before/1280-04-training-idle.png | out/art/after-actors/1280-04-training-idle.png |
| 训练场·移动 | out/art/before/1280-05-training-move.png | out/art/after-actors/1280-05-training-move.png |
| 训练场·普攻 | out/art/before/1280-07-training-attack.png | out/art/after-actors/1280-07-training-attack.png |
| 训练场·技能 | out/art/before/1280-08-training-skill.png | out/art/after-actors/1280-08-training-skill.png |
| 幽灵列车 | out/art/before/1280-10-ghost-train.png | out/art/after-stage/1280-11-ghost-train-skill.png |

角色帧精灵表（放大 3 倍，离线生成）：out/art/preview/actor-preview-{swordmaster,berserker,asura}.png。

## 2. 已完成

### ① 程序化像素舞台（提交 765ad8a）
- `pixel/px.ts`：整数帧缓冲画笔（Bresenham 粗线、阶梯圆、Bayer 抖动渐变、光晕、无缝 wrapX、非预乘 alpha 混色），不走 canvas rotate 以免抗锯齿。
- `pixel/themes.ts`：8 套主题——修炼道场（暖灰木墙 + 障子窗）、幽灵列车（夜色冷蓝 + 暖灯笼 + 幽光拱门）、列车上的海贼（黄昏海面 + 桅杆 + 钢制车厢）、痛苦之村（瘟疫黄褐 + 残屋）、蠕动之城（青绿石壁 + 发光脉络）、哥布林王国（森林 + 栅栏 + 蘑菇）、城镇（店面 + 雨棚 + 灯笼 + 城市天际线）、标题（城门黄昏）。
- 天空（抖动渐变 + 星 / 月 / 云）、远景剪影（山脊 / 城市 / 森林 / 桅杆 / 丘陵 / 尖塔）、中景建筑、地面（7 行伪透视砖石 / 木板 / 钢板 / 泥地 + 后缘遮蔽 + 前沿高光 + 裙边）、前景雾带、暗角。
- `pixel/stage.ts` `PixelStage`：天空 0.03 · 远景 0.12 · 中景 0.4 · 地面 1.0 · 雾 1.25 五层视差，纹理按主题缓存，`groundY` 与原 RoomView 同公式；`render.pixelArt: true`。
- Game / Menu / Town 三个场景已接入；`docs/architecture.md` 新增 §7.8。

### ② 像素小人与基础动画（提交 da08129）
- `pixel/actor.ts`：头 / 躯干 / 双臂 / 双腿 / 武器分件，关节角度姿势；三职业配色与武器轮廓（剑魂白蓝太刀长光 + 头带腰带飘带、狂战士红黑巨剑红眼肩甲、阿修罗紫白短剑眼罩臂环）。
- 动画：idle 呼吸 4 帧、move 4 帧、jump / fall、attack 3 帧（起手 / 有效 / 收招按施放 phase 切换）、skill / cast 2 帧、hit、airborne、down / dead 躺姿；受击 3 tick 白闪、无敌闪烁。
- 非人形怪物体形 blob / ghost / pillar（按 MonsterDef.greybox 的 shape / 配色 / 缩放），训练木桩像素化，影子纹理。
- `pixel/actor-library.ts` 帧纹理缓存（只换键不重画）。

## 3. 未完成（下一步）

- ③ 技能特效：`fx/painters.ts`（弧线 / 拖尾 / 环 / 盘 / 法阵 / 能量柱 / 龙卷 / 新月 / 小剑 / 光球 / 闪电 / 血十字 / 裂纹 / 尘土 / 冰晶 / 火舌 / 巨剑的像素图形库）已写好但**未接入**。下一步：`fx/spec.ts` 按 docs/design/70/fx/{swordmaster,berserker,asura}.md 逐行登记表现定义（形状 / 三层色 / 范围 / 时长 / 置信度 TODO），`fx/combat-fx.ts` 订阅 skill:cast / combat:hit 播放，觉醒技全屏暗化 + 闪光，飘字像素描边（暴击金色 1.3×，持续伤害 0.7× 按异常配色）。优先 P0：拔刀斩 / 猛龙 / 剑舞 / 暴风式 / 万剑归宗；崩山击 / 血气爆发 / 怒气爆发 / 血魔弑天；邪光斩 / 冰刃 / 爆炎 / 不动明王阵 / 天雷波动剑；共通刀光弧 / 上挑 / 三段斩 / 卡赞红阵。
- ④ HUD 皮肤（src/ui/style.css）：技能栏像素边框 / 冷却遮罩 / 键帽角标、HP / MP 圆形液体球、小地图框、Boss 血条。
- 城镇 NPC 摊位道具、怪物视图接入 t9 的副本场景（`skinFromGreybox` 已备好）。
- 其他成员进行中的改动使主分支 typecheck 暂未全绿（sim/dungeon/autopilot.ts、ui/inventory-data.ts、ui/screens/*），美术验证构建走 `tools/vite.art.config.ts`。
