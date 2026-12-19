/**
 * UI 流程数据（占位 / stub）。
 *
 * 规则：UI 显示的名称 / 数值一律来自数据表与公开 API，不在 UI 里写死数值。
 * 这里只放「还没有数据表承接」的条目，并标明来源与替换时机：
 * - NPC / 商店 / 强化 / 增幅 → 任务 t13（背包 / 装备栏 / 强化面板）接入真实服务；
 * - 掉落 → 任务 t14（掉落表 / 翻牌）；
 * - 评分 / 疲劳上限 / 通关条件 → 设计建议值 ※，待 docs/design/70 确认。
 * 地下城名称 / 等级 / 疲劳 / Boss 全部读 src/data/dungeons（不在 UI 复制）。
 *
 * 本文件是纯 TS：不碰 DOM、不 import phaser，可在 vitest（node）里直接测。
 */

import { getCharacter, isCharacterId, type CharacterId } from '../data/characters';
import { createDungeonRun } from '../sim/dungeon-run';
import { pickBalancedEquipment } from '../sim/loot';
import { evaluate } from '../sim/dungeon/score';
import { DUNGEON_LIST, getPlayableDungeon, type DungeonDef } from '../data/dungeons';
import type { EquipmentBag, EquipmentRegistry, ItemDef, Rarity as EquipRarity } from '../sim/equipment';
import type { Rng } from '../sim/rng';

// ---------------------------------------------------------------------------
// 场景键（Phaser config 用同一份常量，避免 UI 与表现层各写一份字符串）
// ---------------------------------------------------------------------------

export const FLOW_SCENE = {
  menu: 'Menu',
  town: 'Town',
  game: 'Game',
} as const;

export type FlowSceneKey = (typeof FLOW_SCENE)[keyof typeof FLOW_SCENE];

// ---------------------------------------------------------------------------
// 城镇 NPC（stub）
// ---------------------------------------------------------------------------

export type NpcService = 'quest' | 'enhance' | 'amplify' | 'forge' | 'mentor' | 'alchemy' | 'emblem' | 'epic';

export interface TownNpc {
  id: string;
  name: string;
  role: string;
  blurb: string;
  service: NpcService;
  /** 灰盒配色（0xRRGGBB），表现层画方块用 */
  palette: { body: number; dark: number; accent: number };
  /** 站街台词（头顶气泡每隔 6–10 秒随机一句；npc-dialogue-spec §1，来源百度百科 / 资料站 S86+） */
  barks: readonly string[];
}

const FACILITY_LABELS: Readonly<Partial<Record<string, string>>> = {
  kiri: '装备强化',
  krent: '装备增幅',
};

/** 城镇设施使用功能名称，角色对白与任务仍可引用原有角色名。 */
export function townFacilityLabel(npc: TownNpc): string | undefined {
  return FACILITY_LABELS[npc.id];
}

export const TOWN_NPCS: readonly TownNpc[] = [
  {
    id: 'selia',
    name: '赛丽亚',
    role: '任务指引',
    blurb: '接取任务、查看进度和领取奖励。',
    service: 'quest',
    palette: { body: 0x86dcb4, dark: 0x2f6b52, accent: 0xd8bf8c },
    barks: ['冒险累了就回来歇歇吧', '来看看今天的任务吧', '今天也要平安归来哦', '我随时都在'],
  },
  {
    id: 'kiri',
    name: '凯丽',
    role: '装备强化',
    blurb: '提升装备强化等级。',
    service: 'enhance',
    palette: { body: 0xff9c7a, dark: 0x7a3a2a, accent: 0xffe2a8 },
    barks: ['想强化装备吗？', '炉火正旺！', '来试试手气吧！'],
  },
  {
    id: 'krent',
    name: '克伦特',
    role: '增幅商人',
    blurb: '红字装备增幅（材料：矛盾的结晶体 + 金币）。增幅面板随装备任务（t13）开放。',
    service: 'amplify',
    palette: { body: 0xb48cff, dark: 0x4a3a7a, accent: 0xd8bf8c },
    barks: ['增幅便宜啦～', '红字装备？拿来吧', '矛盾的结晶体，带了吗？', '异次元的力量，想要吗？'],
  },
  {
    id: 'linus',
    name: '林纳斯',
    role: '商店与修理',
    blurb: '购买、出售、修理、强化和分解装备。',
    service: 'forge',
    palette: { body: 0xe2955a, dark: 0x6a3c20, accent: 0xffd28a },
    barks: ['武器钝了？拿来！', '好钢要配好汉', '铁匠铺永远欢迎你', '这把剑，有点意思'],
  },
  {
    id: 'gsd',
    name: 'G.S.D',
    role: '鬼剑导师',
    blurb: '鬼剑士转职引导与觉醒试炼。波动与剑意修行试炼将在后续导师任务接入。',
    service: 'mentor',
    palette: { body: 0x7ea6c8, dark: 0x2e455c, accent: 0x9fe8ff },
    barks: ['剑意，需千锤百炼', '你的剑，还不够静', '波动之道，欲速则不达', '来，出剑吧'],
  },
  {
    id: 'lorien',
    name: '罗莉安',
    role: '魔法饰品商',
    blurb: '装备附魔与附魔卡片购买。',
    service: 'alchemy',
    palette: { body: 0xf494b8, dark: 0x73324d, accent: 0xffe1a8 },
    barks: ['附魔卷轴，要吗？', '别乱碰我的药剂！', '秘银饰品，可不多哦', '哼，眼光不错嘛'],
  },
  {
    id: 'daphne',
    name: '达芙妮',
    role: '徽章商人',
    blurb: '出售可穿戴在辅助装备槽的徽章。',
    service: 'emblem',
    palette: { body: 0x68d4dc, dark: 0x245d66, accent: 0xfff0b4 },
    barks: ['挑枚适合你的徽章吧！', '赤焰还是潮汐？', '新徽章到店啦！'],
  },
  {
    id: 'grandis',
    name: '歌兰蒂斯',
    role: '圣职使者',
    blurb: '深渊派对邀请函兑换与史诗灵魂保管。深渊商店与跨界服务将在后期开放。',
    service: 'epic',
    palette: { body: 0xf0d68a, dark: 0x7a5c28, accent: 0xfff8df },
    barks: ['什么我都收，什么我都卖', '分解机？在后面', '无色小晶块，低价出', '吃亏是福，买吧'],
  },
];

// ---------------------------------------------------------------------------
// 进本条目：训练场（UI 自带的入口）+ 地下城表
// ---------------------------------------------------------------------------

export type DungeonCategory = 'training' | 'normal' | 'otherworld';

export interface DungeonEntry {
  id: string;
  name: string;
  subtitle: string;
  category: DungeonCategory;
  recommendedLevel: number;
  fatigue: number;
  bossName?: string;
  /** 与战斗场景使用同一份房间计划 */
  roomCount: number;
  /** 一期占位通关条件：击倒多少个敌人（※，副本框架落地后替换为「Boss 房清空」） */
  clearKills: number;
}

/** 训练场：不消耗疲劳、木桩无限重生，击倒数达到目标即「训练完成」 */
export const TRAINING_ENTRY: DungeonEntry = {
  id: 'training',
  name: '修炼道场',
  subtitle: '训练场 · 木桩',
  category: 'training',
  recommendedLevel: 1,
  fatigue: 0,
  roomCount: 1,
  clearKills: 10,
};

/** 占位通关击倒数（※）：副本框架（t9）落地前所有条目共用 */
export const STUB_CLEAR_KILLS = 10;

export function listDungeonEntries(): readonly DungeonEntry[] {
  return [TRAINING_ENTRY, ...DUNGEON_LIST.map(dungeonEntryFrom)];
}

export function getDungeonEntry(id: string): DungeonEntry | undefined {
  return listDungeonEntries().find((entry) => entry.id === id);
}

function dungeonEntryFrom(dungeon: DungeonDef): DungeonEntry {
  return {
    id: dungeon.id,
    name: dungeon.name,
    subtitle: dungeon.subtitle,
    category: dungeon.category,
    recommendedLevel: dungeon.recommendedLevel,
    fatigue: dungeon.fatigue,
    bossName: dungeon.bossName,
    roomCount: createDungeonRun(dungeon.id).rooms.length,
    clearKills: STUB_CLEAR_KILLS,
  };
}

// ---------------------------------------------------------------------------
// 疲劳（※ 70 版本疲劳上限；一期单机不做疲劳惩罚，只显示不拦截）
// ---------------------------------------------------------------------------

export const MAX_FATIGUE = 156;

// ---------------------------------------------------------------------------
// 进本参数：城镇 → 战斗场景（scene.start 的 data）
// ---------------------------------------------------------------------------

export interface GameLaunch {
  characterId: CharacterId;
  modelId?: string;
  characterName: string;
  mode: 'training' | 'dungeon';
  dungeonId: string;
  dungeonName: string;
  subtitle: string;
  category: DungeonCategory;
  roomCount: number;
  /** 当前房间下标（stub：副本框架落地前固定第 1 间） */
  roomIndex: number;
  clearKills: number;
  objective: string;
  fatigueCost: number;
}

export const DEFAULT_CHARACTER_ID: CharacterId = 'swordmaster';

export const TRAINING_LAUNCH: GameLaunch = {
  characterId: DEFAULT_CHARACTER_ID,
  characterName: '剑魂',
  mode: 'training',
  dungeonId: TRAINING_ENTRY.id,
  dungeonName: TRAINING_ENTRY.name,
  subtitle: TRAINING_ENTRY.subtitle,
  category: 'training',
  roomCount: TRAINING_ENTRY.roomCount,
  roomIndex: 0,
  clearKills: TRAINING_ENTRY.clearKills,
  objective: objectiveFor(TRAINING_ENTRY),
  fatigueCost: 0,
};

export function objectiveFor(entry: DungeonEntry): string {
  return entry.category === 'training' ? `击倒 ${entry.clearKills} 个木桩` : `清空房间（占位：击倒 ${entry.clearKills} 个敌人）`;
}

/** 由条目生成进本参数（疲劳在流程层扣，这里只记录消耗） */
export function launchFor(entry: DungeonEntry, characterId: CharacterId, characterName: string, modelId?: string): GameLaunch {
  return {
    characterId,
    ...(modelId ? { modelId } : {}),
    characterName,
    mode: entry.category === 'training' ? 'training' : 'dungeon',
    dungeonId: entry.id,
    dungeonName: entry.name,
    subtitle: entry.subtitle,
    category: entry.category,
    roomCount: entry.roomCount,
    roomIndex: 0,
    clearKills: entry.clearKills,
    objective: objectiveFor(entry),
    fatigueCost: entry.fatigue,
  };
}

/** 读场景启动参数；缺字段 / 非法值回退到训练场 + 剑魂（直接 scene.start('Game') 也能跑） */
export function readGameLaunch(data: unknown): GameLaunch {
  if (!data || typeof data !== 'object') return TRAINING_LAUNCH;
  const raw = data as Partial<Record<keyof GameLaunch, unknown>>;
  const characterId: CharacterId = isCharacterId(raw.characterId) ? raw.characterId : DEFAULT_CHARACTER_ID;
  const entry = typeof raw.dungeonId === 'string' ? getDungeonEntry(raw.dungeonId) : undefined;
  const fallback = entry ? launchFor(entry, characterId, typeof raw.characterName === 'string' && raw.characterName ? raw.characterName : characterNameOf(characterId)) : TRAINING_LAUNCH;
  const num = (value: unknown, fallbackValue: number): number => (typeof value === 'number' && Number.isFinite(value) ? value : fallbackValue);
  const text = (value: unknown, fallbackValue: string): string => (typeof value === 'string' && value ? value : fallbackValue);
  return {
    characterId,
    ...(typeof raw.modelId === 'string' && raw.modelId ? { modelId: raw.modelId } : {}),
    characterName: text(raw.characterName, fallback.characterName),
    mode: raw.mode === 'dungeon' || raw.mode === 'training' ? raw.mode : fallback.mode,
    dungeonId: entry?.id ?? fallback.dungeonId,
    dungeonName: text(raw.dungeonName, fallback.dungeonName),
    subtitle: text(raw.subtitle, fallback.subtitle),
    category: isDungeonCategory(raw.category) ? raw.category : fallback.category,
    roomCount: Math.max(1, Math.round(num(raw.roomCount, fallback.roomCount))),
    roomIndex: Math.max(0, Math.round(num(raw.roomIndex, fallback.roomIndex))),
    clearKills: Math.max(1, Math.round(num(raw.clearKills, fallback.clearKills))),
    objective: text(raw.objective, fallback.objective),
    fatigueCost: Math.max(0, num(raw.fatigueCost, fallback.fatigueCost)),
  };
}

function characterNameOf(id: CharacterId): string {
  return getCharacter(id)?.name ?? DEFAULT_CHARACTER_ID;
}

function isDungeonCategory(value: unknown): value is DungeonCategory {
  return value === 'training' || value === 'normal' || value === 'otherworld';
}

// ---------------------------------------------------------------------------
// 评分（※ 设计建议值；无官方依据，仅做结算面板演示）
// ---------------------------------------------------------------------------

export type Grade = 'S' | 'A' | 'B' | 'C' | 'F';

export interface ScoreLine {
  label: string;
  value: number;
}

export interface ScoreResult {
  grade: Grade;
  total: number;
  lines: readonly ScoreLine[];
}

export interface ScoreInput {
  cleared: boolean;
  elapsedTicks: number;
  maxCombo: number;
}

/** 副本展示评级独立于翻牌掉落档位。未配置专用评分表的副本沿用百分制。 */
export function resultGrade(dungeonId: string, score: ScoreResult, stats: { elapsedTicks: number; maxCombo: number; hitsTaken: number }): Grade | 'SS' | 'SSS' {
  if (score.grade === 'F' || dungeonId === 'training') return score.grade;
  const scoring = getPlayableDungeon(dungeonId)?.scoring;
  if (scoring) return evaluate({ ticks: stats.elapsedTicks, maxCombo: stats.maxCombo, hitsTaken: stats.hitsTaken }, scoring).grade;
  return score.total === 100 ? 'SSS' : score.total >= 95 ? 'SS' : score.grade;
}

export function scoreRun(input: ScoreInput): ScoreResult {
  const seconds = Math.max(0, Math.round(input.elapsedTicks / 60));
  const lines: ScoreLine[] = [{ label: input.cleared ? '通关' : '未通关', value: input.cleared ? 50 : 0 }];
  lines.push({ label: `用时 ${formatDuration(input.elapsedTicks)}`, value: seconds <= 60 ? 30 : seconds <= 120 ? 20 : seconds <= 240 ? 10 : 0 });
  lines.push({ label: `最高连击 ${input.maxCombo}`, value: input.maxCombo >= 30 ? 20 : input.maxCombo >= 15 ? 12 : input.maxCombo >= 5 ? 6 : 0 });
  const total = lines.reduce((sum, line) => sum + line.value, 0);
  const grade: Grade = !input.cleared ? 'F' : total >= 90 ? 'S' : total >= 75 ? 'A' : total >= 60 ? 'B' : 'C';
  return { grade, total, lines };
}

/** tick → m:ss */
export function formatDuration(ticks: number): string {
  const total = Math.max(0, Math.floor(ticks / 60));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

// ---------------------------------------------------------------------------
// 掉落（stub；真实掉落表 / 翻牌由 t14 提供）
// ---------------------------------------------------------------------------

export type Rarity = 'common' | 'advanced' | 'rare' | 'artifact' | 'unique';

export interface DropItem {
  id: string;
  name: string;
  rarity: Rarity;
  count: number;
  /** 真实物品目录 id（通关翻牌奖励可据此直接入包） */
  itemId?: string;
  kind?: 'material' | 'equipment';
}

/** 品级中文名（main-design §5：蓝 / 紫 / 粉 / SS 橙） */
export const RARITY_LABEL: Readonly<Record<Rarity, string>> = {
  common: '普通',
  advanced: '高级',
  rare: '稀有',
  artifact: '神器',
  unique: '史诗',
};

const STUB_DROPS: Readonly<Record<DungeonCategory, readonly DropItem[]>> = {
  training: [
    { id: 'stub_training_note', name: '修炼心得', rarity: 'common', count: 3 },
  ],
  normal: [
    { id: 'stub_carbon', name: '炉岩碳', rarity: 'advanced', count: 5 },
    { id: 'stub_cube', name: '无色小晶块', rarity: 'common', count: 20 },
  ],
  otherworld: [
    { id: 'stub_contradiction', name: '矛盾的结晶体', rarity: 'rare', count: 1 },
    { id: 'stub_carbon', name: '炉岩碳', rarity: 'advanced', count: 10 },
  ],
};

/** 按评级翻倍数量：失败无掉落（「保留一半金币」※ 等金币系统） */
export function rollDrops(category: DungeonCategory, grade: Grade): readonly DropItem[] {
  if (grade === 'F') return [];
  const multiplier = grade === 'S' ? 3 : grade === 'A' ? 2 : 1;
  return STUB_DROPS[category].map((item) => ({ ...item, count: item.count * multiplier }));
}

function toUiRarity(rarity: EquipRarity): Rarity {
  if (rarity === 'ss') return 'unique';
  if (rarity === 'pink' || rarity === 'brave') return 'artifact';
  if (rarity === 'purple' || rarity === 'inherit') return 'rare';
  if (rarity === 'blue') return 'advanced';
  return 'common';
}

/** 通关翻牌装备品级权重：普通图粉低 SS 极低；异界图大幅提高异界装（其中 75% 为防具） */
const CLEAR_NORMAL_RARITY_WEIGHTS: Readonly<Partial<Record<EquipRarity, number>>> = {
  blue: 25,
  purple: 52,
  inherit: 8,
  brave: 8,
  pink: 6,
  ss: 1,
};

const CLEAR_OTHERWORLD_RARITY_WEIGHTS: Readonly<Partial<Record<EquipRarity, number>>> = {
  purple: 28,
  brave: 64,
  pink: 6.5,
  ss: 1.5,
};

/**
 * 真实随机通关翻牌奖励（养成材料 + 0~2 件平衡品级与部位的随机装备）。
 * 普通图粉/SS 保持低爆率，异界图高概率翻出异界防具/散件。
 * 返回的每条均带 itemId / kind，结算时直接写入玩家背包。
 */
export function rollClearRewards(
  category: DungeonCategory,
  grade: Grade,
  rng: Rng,
  registry: EquipmentRegistry,
  characterId?: string,
): readonly DropItem[] {
  if (grade === 'F') return [];
  if (category === 'training') {
    const count = grade === 'S' ? 12 : grade === 'A' ? 8 : 5;
    return [{ id: 'clear_mat_wuse', itemId: 'mat_wuse', kind: 'material', name: '无色小晶块', rarity: 'common', count }];
  }

  const out: DropItem[] = [];
  const gradeBoost = grade === 'S' ? 1.35 : grade === 'A' ? 1.15 : 1;

  // 1. 随机 1~2 种养成材料，数量随评级与随机骰波动
  const matPool =
    category === 'otherworld'
      ? (['mat_maodun', 'mat_luyan', 'mat_wuse'] as const)
      : (['mat_luyan', 'mat_wuse', 'mat_maodun'] as const);
  const pickedMats = new Set<string>();
  const matKinds = rng.chance(0.65) ? 2 : 1;
  for (let i = 0; i < matKinds; i++) {
    const avail = matPool.filter((id) => !pickedMats.has(id));
    const matId = avail.length > 0 ? rng.pick(avail) : matPool[0]!;
    pickedMats.add(matId);
    const def = registry.items.get(matId);
    const base = matId === 'mat_wuse' ? rng.int(18, 42) : matId === 'mat_luyan' ? rng.int(6, 16) : rng.int(2, 6);
    out.push({
      id: `clear_${matId}_${i}`,
      itemId: matId,
      kind: 'material',
      name: def?.name ?? matId,
      rarity: def ? toUiRarity(def.rarity) : 'common',
      count: Math.max(1, Math.round(base * gradeBoost)),
    });
  }

  // 2. 通关翻牌装备：第 1 件 55%~75%，极低概率（6%）触发第 2 件；按品级权重 + 部位比例抽取
  const allEquip = [...registry.items.values()].filter((it) => it.category === 'equipment' && it.slot !== 'title' && !it.bossDungeon && !it.progression);
  const rarityWeights = category === 'otherworld' ? CLEAR_OTHERWORLD_RARITY_WEIGHTS : CLEAR_NORMAL_RARITY_WEIGHTS;
  const firstChance = grade === 'S' ? 0.75 : grade === 'A' ? 0.65 : 0.55;
  const chainChances = [firstChance, 0.06] as const;
  const pickedEquipIds = new Set<string>();

  for (let i = 0; i < chainChances.length; i++) {
    if (!rng.chance(chainChances[i]!)) break;
    const chosen: ItemDef | undefined = pickBalancedEquipment(rng, allEquip, rarityWeights, registry, pickedEquipIds, characterId);
    if (!chosen) break;
    pickedEquipIds.add(chosen.id);
    out.push({
      id: `clear_${chosen.id}_${i}`,
      itemId: chosen.id,
      kind: 'equipment',
      name: chosen.name,
      rarity: toUiRarity(chosen.rarity),
      count: 1,
    });
  }

  return out;
}

/** 每张牌独立使用原通关掉落表。仅在选牌时发放一次，训练场直接发放。 */
export function prepareClearRewards(
  category: DungeonCategory,
  grade: Grade,
  rng: Rng,
  registry: EquipmentRegistry,
  characterId?: string,
) {
  const count = grade === 'F' ? 0 : category === 'training' ? 1 : 4;
  const cards = Array.from({ length: count }, () => rollClearRewards(category, grade, rng, registry, characterId));
  let claimed = false;
  return {
    count,
    claim(index: number, bag: Pick<EquipmentBag, 'add' | 'addMaterial'>): readonly DropItem[] {
      const rewards = cards[index];
      if (claimed || !Number.isInteger(index) || !rewards) return [];
      claimed = true;
      for (const item of rewards) {
        if (!item.itemId) continue;
        if (item.kind === 'material') bag.addMaterial(item.itemId, item.count);
        else if (item.kind === 'equipment') {
          for (let i = 0; i < item.count; i++) bag.add(item.itemId);
        }
      }
      return rewards;
    },
  };
}
