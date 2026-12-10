/**
 * 地下城注册表 · 数据表。
 *
 * ⚠ 五个条目目前都是脚手架占位（stub: true）：房间流程 / 怪物 / 机制由地下城成员按
 *    docs/design/70/dungeons.md 替换，**不要改 id**。
 *    名称 / 等级 / 疲劳 / Boss 已按 dungeons.md §1 总表填写（来源编号见该文件）。
 *    实装后的完整定义在文件下方的 PLAYABLE_DUNGEONS 另行登记（幽灵列车已实装），两边 id 一致。
 *
 * 本目录是纯数据：不得 import Phaser，也不得访问浏览器 API（有测试守护）。
 */

import { GHOST_TRAIN } from './ghost-train';
import type { DungeonDef as PlayableDungeonDef } from '../../sim/dungeon/schema';

export type DungeonId = 'ghost-train' | 'pirates-train' | 'painful-village' | 'creeping-city' | 'goblin-kingdom';

/** otherworld = 异界（需异界套/抗魔），normal = 普通 / 远古地下城 */
export type DungeonCategory = 'otherworld' | 'normal';

export interface DungeonRoom {
  id: string;
  name: string;
  /** 房间内刷的怪物 id（怪物表由怪物成员提供） */
  enemies: readonly string[];
  boss?: boolean;
}

export interface DungeonGreybox {
  floor: number;
  wall: number;
  accent: number;
}

export interface DungeonDef {
  id: DungeonId;
  name: string;
  /** 副标题（区域 / 别名） */
  subtitle: string;
  category: DungeonCategory;
  /** 进入等级（70 版本口径） */
  recommendedLevel: number;
  /** 一本消耗疲劳 */
  fatigue: number;
  rooms: readonly DungeonRoom[];
  bossName?: string;
  greybox: DungeonGreybox;
  /** true = 占位条目，等待对应成员替换 */
  stub: true;
  notes?: string;
}

const DUNGEONS: Record<DungeonId, DungeonDef> = {
  'ghost-train': {
    id: 'ghost-train',
    name: '幽灵列车',
    subtitle: '海上列车（远古）',
    category: 'normal',
    recommendedLevel: 65,
    fatigue: 6,
    rooms: [],
    bossName: '巨灵布鲁',
    greybox: { floor: 0x262a35, wall: 0x14171f, accent: 0x7fd1c8 },
    stub: true,
    notes: 'dungeons.md §6（S13/S14）。房间流程待地下城成员填充。',
  },
  'pirates-train': {
    id: 'pirates-train',
    name: '列车上的海贼',
    subtitle: '海上列车',
    category: 'normal',
    recommendedLevel: 65,
    fatigue: 8,
    rooms: [],
    bossName: '黑鳞莫贝尼',
    greybox: { floor: 0x2a2a30, wall: 0x181820, accent: 0xd4b46a },
    stub: true,
    notes: 'dungeons.md §7（S17）。房间流程待地下城成员填充。',
  },
  'painful-village': {
    id: 'painful-village',
    name: '痛苦之村列瑟芬（真野猪）',
    subtitle: '诺斯玛尔（远古）',
    category: 'normal',
    recommendedLevel: 68,
    fatigue: 6,
    rooms: [],
    bossName: '黑色瘟疫狄瑞吉',
    greybox: { floor: 0x2b2622, wall: 0x1a1512, accent: 0xd98c5f },
    stub: true,
    notes: 'dungeons.md §8（S15/S16/S40）。风向机制与房间流程待地下城成员填充。',
  },
  'creeping-city': {
    id: 'creeping-city',
    name: '蠕动之城',
    subtitle: '异界',
    category: 'otherworld',
    recommendedLevel: 70,
    fatigue: 6,
    rooms: [],
    bossName: '贝里斯克',
    greybox: { floor: 0x232a2b, wall: 0x121a1a, accent: 0x7fd1a8 },
    stub: true,
    notes: 'dungeons.md §3（S12/S18）。献祭机制与房间流程待地下城成员填充。',
  },
  'goblin-kingdom': {
    id: 'goblin-kingdom',
    name: '哥布林王国',
    subtitle: '异界（格兰之森·异次元裂缝）',
    category: 'otherworld',
    recommendedLevel: 70,
    fatigue: 6,
    rooms: [],
    bossName: '哥布林王高格',
    greybox: { floor: 0x28301f, wall: 0x141a10, accent: 0xc9d96a },
    stub: true,
    notes: 'dungeons.md §2（S11）。进入等级 60→70 待确认。房间流程待地下城成员填充。',
  },
};

export const DUNGEON_LIST: readonly DungeonDef[] = [
  DUNGEONS['ghost-train'],
  DUNGEONS['pirates-train'],
  DUNGEONS['painful-village'],
  DUNGEONS['creeping-city'],
  DUNGEONS['goblin-kingdom'],
];

export function isDungeonId(value: unknown): value is DungeonId {
  return typeof value === 'string' && value in DUNGEONS;
}

export function getDungeon(id: string): DungeonDef | undefined {
  return isDungeonId(id) ? DUNGEONS[id] : undefined;
}

// ———————————————————————————————— 可玩副本（副本框架） ————————————————————————————————
// 上面的 DUNGEONS 是城镇「选图列表」的占位注册表（stub: true，只有名字 / 等级 / 疲劳 / Boss）。
// 已经按副本框架实装（src/sim/dungeon/schema.ts 的 DungeonDef：房间 / 波次 / 门 / 门槛 / 难度 / Boss 计划 / 机制）的副本，
// 在这里按同一个 id 另外登记：战斗场景 / 选图窗口用 getPlayableDungeon(launch.dungeonId) 取定义去建 DungeonRun。
// 没实装的副本不在这里（返回 undefined → 场景按占位处理）。id 与上面一致，永不改。

/** 可玩副本登记表（id → 副本框架定义）。新增一本：数据文件写好后在这里加一行 */
export const PLAYABLE_DUNGEONS: Readonly<Record<string, PlayableDungeonDef>> = {
  'ghost-train': GHOST_TRAIN,
};

/** 取可玩副本的完整定义；没实装的返回 undefined */
export function getPlayableDungeon(id: string): PlayableDungeonDef | undefined {
  return PLAYABLE_DUNGEONS[id];
}
