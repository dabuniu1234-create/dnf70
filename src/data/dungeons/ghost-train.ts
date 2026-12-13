/**
 * 幽灵列车 · 副本数据（副本框架 schema：src/sim/dungeon/schema.ts）。
 *
 * 依据 docs/design/70/dungeons.md §6（S13/S14，高）：房间流程 / 怪物 / 机制照搬；
 * 标 ※ 的为设计值（雾起雾 / 推雾时长、呼吸容量、窒息掉血、刷怪坐标、Boss 阶段阈值以外的冷却、评分阈值）。
 * 怪物定义见 src/data/monsters/ghost-train.ts；机制实现见 src/sim/dungeon/mechanics/ghost-train.ts；
 * 接口文档 docs/api/dungeon.md。
 *
 * 登记方式：本文件不改上面的选图占位注册表，而是在 src/data/dungeons/index.ts 的 PLAYABLE_DUNGEONS 里按 id 'ghost-train'
 * 另行登记（getPlayableDungeon）；两边名称 / 等级 / 疲劳 / Boss 保持一致（ghost-train.test.ts 守护）。
 *
 * 七房路线：首房热身，后续各房含精英，车头为领主房。整本时长见 src/sim/dungeon/debug.test.ts。
 */

import type { DungeonDef } from '../../sim/dungeon/schema';
import { BOSS_SPAWN_X, exitDirection, roomGrid } from '../../sim/dungeon-layout';

const S = 60;

/** 各难度门槛：等级 65、疲劳 6（dungeons.md §1）；远古本无抗魔门槛（※） */
const GATES: DungeonDef['gates'] = {
  normal: { level: 65, fatigue: 6, ticket: '任务道具 ×5 + 门票材料（蓝色 40，待确认）' },
  adventure: { level: 65, fatigue: 6, ticket: '任务道具 ×5 + 门票材料（蓝色 40，待确认）' },
  warrior: { level: 65, fatigue: 6, ticket: '任务道具 ×5 + 门票材料（蓝色 40，待确认）' },
  king: { level: 65, fatigue: 6, ticket: '任务道具 ×5 + 门票材料（蓝色 40，待确认）' },
  hero: { level: 65, fatigue: 6, ticket: '任务道具 ×5 + 门票材料（蓝色 40，待确认）' },
};

export const GHOST_TRAIN: DungeonDef = {
  id: 'ghost-train',
  name: '幽灵列车',
  subtitle: '海上列车（远古）',
  category: 'ancient',
  entryLevel: 65,
  dungeonLevel: 65,
  difficulties: ['normal', 'adventure', 'warrior', 'king', 'hero'],
  gates: GATES,
  rooms: [
    {
      id: 'gt_car_1',
      name: '1 号车厢 · 幽灵士兵',
      kind: 'normal',
      grid: roomGrid(0),
      doors: [{ side: exitDirection(0), to: 1 }],
      waves: [
        {
          spawns: [
            { monsterId: 'gt_ghost_soldier', x: 760, y: 40 },
            { monsterId: 'gt_ghost_soldier', x: 980, y: 100 },
            { monsterId: 'gt_ghost_soldier', x: 1180, y: 70 },
            { monsterId: 'gt_ghost_guard', x: 1320, y: 30 },
          ],
        },
      ],
      hazard: { type: 'fog', pushTicks: 45 * S, breathTicks: 180, suffocateHpPctPerSec: 3, startAfterTicks: 150 },
      mechanic: '恶灵迷雾从左侧推进：进入雾中呼吸条下降，归零后窒息快速掉血；清完怪开门向右走',
    },
    {
      id: 'gt_car_2',
      name: '2 号车厢 · 石棺',
      kind: 'elite',
      grid: roomGrid(1),
      doors: [{ side: exitDirection(1), to: 2 }],
      waves: [
        {
          spawns: [
            { monsterId: 'gt_sarcophagus_nen', x: 820, y: 24 },
            { monsterId: 'gt_sarcophagus_slayer', x: 1040, y: 70 },
            { monsterId: 'gt_sarcophagus_loli', x: 1260, y: 110 },
            { monsterId: 'gt_sarcophagus_fourth', x: 1450, y: 40 },
            { monsterId: 'gt_ghost_wisp', x: 700, y: 120 },
            { monsterId: 'gt_ghost_wisp', x: 1150, y: 20 },
          ],
        },
        {
          delayTicks: 90,
          spawns: [
            { monsterId: 'gt_ghost_wisp', x: 600, y: 60 },
            { monsterId: 'gt_ghost_wisp', x: 1300, y: 100 },
            { monsterId: 'gt_ghost_soldier', x: 1000, y: 40 },
          ],
        },
      ],
      hazard: { type: 'fog', pushTicks: 90 * S, breathTicks: 180, suffocateHpPctPerSec: 3, startAfterTicks: 120 },
      mechanic: '四个石棺人形怪：气功（罩子 / 金刚碎 / 死后莲花爆炸）、鬼泣（冰阵 / 假死再站起）、魔法师（吸附 / 死后龙卷风）；先清干扰的小怪',
      telegraph: '尸体爆炸 / 龙卷 / 冰阵都是红框预警，走开或跳起',
    },
    {
      id: 'gt_car_3',
      name: '3 号车厢 · 梦幻列车长',
      kind: 'elite',
      grid: roomGrid(2),
      doors: [{ side: exitDirection(2), to: 3 }],
      waves: [
        {
          spawns: [
            { monsterId: 'gt_dark_spirit', x: 700, y: 40 },
            { monsterId: 'gt_dark_spirit', x: 1000, y: 100 },
            { monsterId: 'gt_dark_spirit', x: 1300, y: 70 },
          ],
        },
        {
          delayTicks: 120,
          spawns: [
            { monsterId: 'gt_captain', x: 1250, y: 70 },
            { monsterId: 'gt_dark_spirit', x: 900, y: 30 },
          ],
        },
      ],
      hazard: { type: 'fog', pushTicks: 105 * S, breathTicks: 180, suffocateHpPctPerSec: 3, startAfterTicks: 120 },
      mechanic: '前半黑暗恶灵瞬移附身（长起手 = 预警，走开即可；被附身必流血）；后半船长拉宾特：安全地带跟随船长，地带外快速掉血；船长周期无敌并召唤自爆恶灵 1→3→6（跳起 / 离开红框）',
      telegraph: '附身起手 40 tick；自爆引信 30 tick 红框；船长无敌时身上有金框',
    },
    {
      id: 'gt_car_4',
      name: '4 号车厢 · 食灵者',
      kind: 'elite',
      grid: roomGrid(3),
      doors: [{ side: exitDirection(3), to: 4 }],
      waves: [
        {
          spawns: [
            { monsterId: 'gt_spirit_eater', x: 800, y: 40 },
            { monsterId: 'gt_spirit_eater', x: 1050, y: 100 },
            { monsterId: 'gt_spirit_eater', x: 1300, y: 70 },
          ],
        },
        {
          delayTicks: 90,
          spawns: [{ monsterId: 'gt_spirit_eater', x: 1200, y: 70, elite: true }],
        },
      ],
      hazard: { type: 'fog', pushTicks: 75 * S, breathTicks: 180, suffocateHpPctPerSec: 3, startAfterTicks: 120 },
      mechanic: '※ 食灵者车厢（dungeons.md §6 第 4 房「待确认」）：远程吐息带中毒，二波一只霸体精英',
    },
    {
      id: 'gt_car_5',
      name: '5 号车厢 · 鬼火围猎',
      kind: 'elite',
      grid: roomGrid(4),
      doors: [{ side: exitDirection(4), to: 5 }],
      waves: [{ spawns: [
        { monsterId: 'gt_ghost_wisp', x: 750, y: 30 },
        { monsterId: 'gt_ghost_wisp', x: 990, y: 70, elite: true },
        { monsterId: 'gt_ghost_wisp', x: 1200, y: 110 },
      ] }],
      hazard: { type: 'fog', pushTicks: 60 * S, breathTicks: 180, suffocateHpPctPerSec: 3, startAfterTicks: 120 },
    },
    {
      id: 'gt_car_6',
      name: '6 号车厢 · 车头近卫',
      kind: 'elite',
      grid: roomGrid(5),
      doors: [{ side: exitDirection(5), to: 6 }],
      waves: [{ spawns: [
        { monsterId: 'gt_ghost_soldier', x: 760, y: 40 },
        { monsterId: 'gt_ghost_guard', x: 1050, y: 70, elite: true },
        { monsterId: 'gt_spirit_eater', x: 1250, y: 105 },
      ] }],
      hazard: { type: 'fog', pushTicks: 75 * S, breathTicks: 180, suffocateHpPctPerSec: 3, startAfterTicks: 120 },
    },
    {
      id: 'gt_locomotive',
      name: '车头 · 巨灵布鲁',
      kind: 'boss',
      grid: roomGrid(6),
      doors: [],
      waves: [{ spawns: [
        { monsterId: 'gt_bru', x: BOSS_SPAWN_X, y: 70, facing: -1 },
        { monsterId: 'gt_ghost_guard', x: 900, y: 40, elite: true },
      ] }],
      // 软狂暴计时（※）：25s 起雾、240s 推满——按「一套 = Boss 40%、Boss 房约 1.5~2 分钟」的新口径定，
      // 2 分钟时雾才推到房间中段；站在雾里 4s 后开始窒息
      hazard: { type: 'fog', pushTicks: 240 * S, breathTicks: 240, suffocateHpPctPerSec: 3, startAfterTicks: 25 * S },
      mechanic: '阶段 1（HP>50%）：封印柱 ×3 持续给布鲁回血（可打掉，清掉后一段时间再召唤）+ 追踪拳头（脚下红框）；阶段 2（HP≤50%）：全屏冲击波（预警 45 tick，跳起可躲；预警期打中 4 次破招）；全程：无色技 → 潜地 → 追踪撕咬',
      telegraph: '冲击波预警 = Boss 周身红色扩散圈；拳头 / 撕咬 = 脚下红框；潜地时 Boss 半透明且无敌',
    },
  ],
  bossName: '巨灵布鲁',
  boss: {
    monsterId: 'gt_bru',
    phases: [
      { name: '封印柱', untilHpPct: 50 },
      { name: '狂暴', untilHpPct: 0 },
    ],
    specials: [
      { id: 'pillars', name: '封印柱', cooldownTicks: 30 * S, telegraphTicks: 0, effect: 'summon_pillars', phases: [0], firstDelayTicks: 90 },
      { id: 'fist', name: '追踪拳头', cooldownTicks: 7 * S, telegraphTicks: 0, effect: 'fist', phases: [0, 1], firstDelayTicks: 4 * S },
      { id: 'shockwave', name: '全屏冲击波', cooldownTicks: 10 * S, telegraphTicks: 45, breakHits: 4, brokenStunTicks: 120, effect: 'shockwave', phases: [1], firstDelayTicks: 3 * S },
    ],
    cubeSkillIds: ['sm_jianwu', 'sm_dabadao'],
    cubeCooldownTicks: 30 * S,
  },
  mechanicId: 'ghost-train',
  greybox: { floor: 0x262a35, wall: 0x14171f, accent: 0x7fd1c8 },
  lootTableId: 'ghost-train',
  scoring: {
    /** 目标通关时间 8 分钟（※）：≤ 它时间项满分，2 倍归零 */
    parTimeTicks: 8 * 60 * S,
    /** 满分连击数 ※ */
    comboTarget: 30,
    // 积分上限 140（基础 40 + 时间 40 + 连击 30 + 被击 30）：SSS = 被击 ≤ 5 且时间 / 连击满分 ※
    ranks: [
      { grade: 'SSS', points: 125 },
      { grade: 'SS', points: 110 },
      { grade: 'S', points: 90 },
      { grade: 'A', points: 70 },
      { grade: 'B', points: 50 },
    ],
  },
  source: 'dungeons.md §6（S13/S14，机制高；数值 ※）',
  notes: '第 4 房与部分数值待确认；神圣水晶 / NPC 道具（停雾 / 增肺活量）一期未做。',
};
