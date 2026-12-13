/**
 * 副本框架 · 数据结构（纯规则层类型 + 少量常量）。
 *
 * 机制与门槛依据 docs/design/70/dungeons.md；标 ※ 的为本项目设计值（原版无公开数据）。
 * 数据表（src/data/dungeons/*.ts、src/data/monsters/*.ts）只填这里的结构；
 * 房间流转 / 门槛 / 评分 / 刷怪 / AI / Boss 在同目录其它文件里。
 *
 * 坐标与战斗核心一致：x 横向（0..ROOM.width）、y 纵深（0..ROOM.depth）、z 高度；时间一律 tick（60Hz）。
 */

import type { BodySize, EntityStats } from '../core/entity';
import type { BuffDef } from '../core/buffs';
import type { HitSpec, SkillSlots } from '../combat/skills';
import type { Vec3 } from '../core/body';
import type { Rng } from '../rng';

// ———————————————————————————————— 难度 ————————————————————————————————

/** 难度档：普通 / 冒险 / 勇士 / 王者 / 勇者（dungeons.md §1「勇者级」；异界本第四档叫「地狱」） */
export type DungeonDifficulty = 'normal' | 'adventure' | 'warrior' | 'king' | 'hero';

export const DUNGEON_DIFFICULTIES: readonly DungeonDifficulty[] = ['normal', 'adventure', 'warrior', 'king', 'hero'];

export const DIFFICULTY_NAMES: Readonly<Record<DungeonDifficulty, string>> = {
  normal: '普通',
  adventure: '冒险',
  warrior: '勇士',
  king: '王者',
  hero: '勇者',
};

/** 难度倍率（※ 设计值：原版各档怪物 HP / 攻击倍率未公开） */
export interface DifficultyDef {
  readonly id: DungeonDifficulty;
  readonly name: string;
  /** 怪物 HP 倍率 */
  readonly hpMult: number;
  /** 怪物攻击倍率 */
  readonly atkMult: number;
  /** 异界本：该难度抗魔门槛（formulas §6）；远古 / 普通本无 */
  readonly antiMagic?: number;
}

export const DIFFICULTY_TABLE: Readonly<Record<DungeonDifficulty, DifficultyDef>> = {
  normal: { id: 'normal', name: '普通', hpMult: 1.0, atkMult: 1.0 },
  adventure: { id: 'adventure', name: '冒险', hpMult: 1.25, atkMult: 1.15 },
  warrior: { id: 'warrior', name: '勇士', hpMult: 1.6, atkMult: 1.35 },
  king: { id: 'king', name: '王者', hpMult: 2.1, atkMult: 1.6 },
  hero: { id: 'hero', name: '勇者', hpMult: 2.8, atkMult: 1.9 },
};

// ———————————————————————————————— 入场门槛 ————————————————————————————————

/** 玩家侧档案（由存档 / 角色模块提供；这里只读） */
export interface GateProfile {
  level: number;
  /** 当前剩余疲劳 */
  fatigue: number;
  /** 抗魔值（异界本用；缺省 0） */
  antiMagic?: number;
  /** 持有的门票道具 id（一期远古本不做道具校验，仅展示） */
  items?: readonly string[];
}

export type GateRejection = 'unknownDifficulty' | 'level' | 'fatigue' | 'antiMagic' | 'ticket';

export type GateResult = { readonly ok: true; readonly antiMagicFactor: AntiMagicFactor } | { readonly ok: false; readonly reason: GateRejection; readonly message: string };

/** 抗魔值奖惩（formulas §6）：高于门槛最多 +20% 攻击 / 四维，低于门槛最多 −70% 攻击 / HP / MP */
export interface AntiMagicFactor {
  /** 玩家攻击倍率 */
  readonly atkMult: number;
  /** 玩家 HP / MP 倍率 */
  readonly hpMult: number;
}

// ———————————————————————————————— 房间 ————————————————————————————————

export type RoomKind = 'normal' | 'elite' | 'boss' | 'event';

export type DoorSide = 'left' | 'right' | 'up' | 'down';

/** 门：清空房间后开启；玩家走进对应的门区即去往 to 房间 */
export interface DoorDef {
  readonly side: DoorSide;
  /** 目标房间下标 */
  readonly to: number;
}

/** 刷怪点：x 为房间像素横向（0..ROOM.width），y 为纵深像素 */
export interface SpawnDef {
  readonly monsterId: string;
  readonly x: number;
  readonly y: number;
  readonly facing?: 1 | -1;
  /** true = 以精英变体出现（霸体 + 精英技能 + 倍率） */
  readonly elite?: boolean;
}

/** 一波怪：全部死亡后刷下一波 */
export interface WaveDef {
  readonly spawns: readonly SpawnDef[];
  /** 进入本波前的延迟 tick（缺省 0） */
  readonly delayTicks?: number;
}

/** 房间环境危害（判别联合；后续副本在此扩展，例如真野猪黑水） */
export type HazardDef = FogHazardDef;

/** 恶灵迷雾（幽灵列车 §6）：从左侧向右推进，进入后呼吸条下降，归零窒息掉血 */
export interface FogHazardDef {
  readonly type: 'fog';
  /** 雾推完整个房间所需 tick（※ 20s = 1200） */
  readonly pushTicks: number;
  /** 呼吸容量 tick（满条可撑多久）※ */
  readonly breathTicks: number;
  /** 窒息时每秒掉最大 HP 的百分比 ※ */
  readonly suffocateHpPctPerSec: number;
  /** 进房后多少 tick 开始推雾 ※ */
  readonly startAfterTicks?: number;
}

export interface RoomDef {
  readonly id: string;
  readonly name: string;
  readonly kind: RoomKind;
  /** 小地图网格位置（列、行） */
  readonly grid: { readonly col: number; readonly row: number };
  readonly doors: readonly DoorDef[];
  readonly waves: readonly WaveDef[];
  readonly hazard?: HazardDef;
  /** 机制说明（UI / 文档用） */
  readonly mechanic?: string;
  /** 预警 / 破招说明 */
  readonly telegraph?: string;
}

// ———————————————————————————————— Boss 计划 ————————————————————————————————

export interface BossPhaseDef {
  readonly name: string;
  /** HP 比例 ≤ 此值时进入下一阶段（最后一阶段填 0） */
  readonly untilHpPct: number;
}

export interface BossSpecialDef {
  readonly id: string;
  readonly name: string;
  /** 两次释放之间的 tick */
  readonly cooldownTicks: number;
  /** 首次释放前的延迟 tick（缺省 = 冷却的一半） */
  readonly firstDelayTicks?: number;
  /** 预警 tick（红色提示；期间 Boss 停下） */
  readonly telegraphTicks: number;
  /** 预警期间是否无敌 */
  readonly invulnerableInTelegraph?: boolean;
  /** 破招：预警期间被打中 ≥ N 次则打断 */
  readonly breakHits?: number;
  /** 被打断后的硬直 tick */
  readonly brokenStunTicks?: number;
  /** 释放方式一：施放 Boss 技能槽里的技能 */
  readonly skillId?: string;
  /** 释放方式二：交给副本机制处理的效果 id（如 shockwave / fist / summon_pillars） */
  readonly effect?: string;
  /** 在哪些阶段可用（下标；缺省全部） */
  readonly phases?: readonly number[];
}

export interface BossPlanDef {
  readonly monsterId: string;
  readonly phases: readonly BossPhaseDef[];
  readonly specials: readonly BossSpecialDef[];
  /** 无色感应：视为「无色技」的技能 id（※ 另有兜底规则：CD ≥ cubeCooldownTicks 也算） */
  readonly cubeSkillIds?: readonly string[];
  readonly cubeCooldownTicks?: number;
}

// ———————————————————————————————— 副本 ————————————————————————————————

export type DungeonCategory = 'otherworld' | 'ancient' | 'normal';

export interface GateRequirement {
  readonly level: number;
  readonly fatigue: number;
  /** 覆盖难度表的抗魔门槛（缺省用难度表） */
  readonly antiMagic?: number;
  /** 门票描述（一期只展示） */
  readonly ticket?: string;
}

export interface ScoreThresholds {
  /** 目标通关 tick（≤ 得满分）※ */
  readonly parTimeTicks: number;
  /** 满分连击数 ※ */
  readonly comboTarget: number;
  /** 各等级所需积分（降序匹配）※ */
  readonly ranks: readonly { readonly grade: Grade; readonly points: number }[];
}

export type Grade = 'C' | 'B' | 'A' | 'S' | 'SS' | 'SSS';

export interface DungeonDef {
  readonly id: string;
  readonly name: string;
  readonly subtitle: string;
  readonly category: DungeonCategory;
  /** 进入等级（70 版本口径） */
  readonly entryLevel: number;
  /** 地下城等级（怪物等级） */
  readonly dungeonLevel: number;
  /** 可选难度（按 dungeons.md §1 难度档列） */
  readonly difficulties: readonly DungeonDifficulty[];
  /** 各难度门槛（等级 / 疲劳 / 抗魔） */
  readonly gates: Readonly<Partial<Record<DungeonDifficulty, GateRequirement>>>;
  readonly rooms: readonly RoomDef[];
  readonly bossName: string;
  readonly boss?: BossPlanDef;
  /** 副本专属机制的 id（src/sim/dungeon/mechanics 里登记） */
  readonly mechanicId?: string;
  /** 灰盒配色（0xRRGGBB） */
  readonly greybox: { readonly floor: number; readonly wall: number; readonly accent: number };
  /** 传给掉落接口的掉落表 id（掉落表由 systems 成员实现，这里不写） */
  readonly lootTableId: string;
  readonly scoring: ScoreThresholds;
  readonly source?: string;
  readonly notes?: string;
}

// ———————————————————————————————— 怪物 ————————————————————————————————

/** 怪物 AI 原型 */
export type MonsterArchetype = 'melee' | 'ranged' | 'elite' | 'boss' | 'summon';

/** 品级 → 灰盒描边色（蓝 / 紫 / 粉 / 橙，main-design §5） */
export type MonsterGrade = 'normal' | 'named' | 'boss' | 'summon';

/**
 * 行为标签（通用、数据驱动；参数放 behaviorParams）：
 * - wander          空闲时随机走动
 * - blink           周期瞬移到目标附近（params.everyTicks）
 * - possess         周期施放附身技（params.everyTicks / skillId）——长起手 = 预警
 * - explode         自爆：贴近后点燃引信（params.fuseTicks / radius）爆炸
 * - reviveOnce      假死再站起（params.hpPct / delayTicks）
 * - corpseExplosion 死后原地爆炸（params.radius / telegraphTicks / damageFlat）
 * - corpseTornado   死后生成移动龙卷（params.radius / ticks / vx / damageFlat）
 * - summonBombs     周期无敌并召唤自爆怪（params.everyTicks / invulnTicks / counts / monsterId）
 * - healBoss        周期给 Boss 回血（params.everyTicks / hpPct）
 * - stationary      不移动（只出手 / 只站桩）
 */
export type BehaviorId =
  | 'wander'
  | 'blink'
  | 'possess'
  | 'explode'
  | 'reviveOnce'
  | 'corpseExplosion'
  | 'corpseTornado'
  | 'summonBombs'
  | 'healBoss'
  | 'stationary';

export interface AiProfile {
  /** 横向发现玩家的距离 */
  readonly aggroRangeX: number;
  /** 纵深发现距离 */
  readonly aggroRangeY: number;
  /** 进入此横向距离即出手（近战 = 攻击距离；远程 = 最大射程） */
  readonly attackRangeX: number;
  /** 纵深对齐容差（|dy| ≤ 此值才出手） */
  readonly attackRangeY: number;
  /** 远程：期望保持的距离（近了后退） */
  readonly preferredRangeX?: number;
  /** 两次出手间隔 tick */
  readonly cooldownTicks: number;
  /** 间隔随机抖动 tick */
  readonly cooldownJitter?: number;
}

export interface MonsterStats {
  readonly hp: number;
  readonly physicalAtk?: number;
  readonly magicalAtk?: number;
  readonly defense?: number;
  readonly critChance?: number;
}

export interface GreyboxLook {
  readonly width: number;
  readonly height: number;
  readonly body: number;
  readonly dark: number;
  readonly accent: number;
  /** 圆头 / 大块头等形状提示（表现层自定解释） */
  readonly shape?: 'humanoid' | 'blob' | 'pillar' | 'ghost';
}

export type StatusId = 'burn' | 'freeze' | 'slow' | 'bleed' | 'poison';

export interface MonsterDef {
  readonly id: string;
  readonly name: string;
  readonly archetype: MonsterArchetype;
  readonly grade: MonsterGrade;
  readonly level: number;
  readonly stats: MonsterStats;
  readonly body?: Partial<BodySize>;
  readonly greybox: GreyboxLook;
  /** 移速（像素 / 秒） */
  readonly speed: { readonly x: number; readonly y: number };
  readonly ai: AiProfile;
  /** 技能槽（下标 0 = 普攻；技能 id 在技能注册表里） */
  readonly skills: SkillSlots;
  readonly behaviors?: readonly BehaviorId[];
  readonly behaviorParams?: Readonly<Record<string, number | string>>;
  /** 普通攻击附带异常（命中后按概率施加；key = StatusId） */
  readonly ailments?: Readonly<Partial<Record<StatusId, number>>>;
  /** 异常抗性（0..1 被抗住的概率）※ */
  readonly resist?: Readonly<Partial<Record<StatusId, number>>>;
  /** 精英变体（SpawnDef.elite = true 时套用） */
  readonly elite?: { readonly hpMult: number; readonly atkMult: number; readonly superArmorHits: number; readonly skills?: SkillSlots };
  /** 死亡不掉落 / 不计击杀（召唤物、自爆怪） */
  readonly noLoot?: boolean;
  readonly stub?: boolean;
  readonly source?: string;
}

/**
 * 玩家模板：由角色 / 存档模块提供；一期用训练场面板（stats 与 CombatWorld.spawn 的 EntityStats 同形，maxHp 必填）。
 * stats.weaponAmplify（武器部位增幅等级）由建模板的一方从 Loadout 读出（loadout.weaponAmplifyOf）带上，进副本后就是英雄的增幅伤害乘区。
 */
export interface HeroTemplate {
  readonly name: string;
  readonly slots: SkillSlots;
  readonly stats: EntityStats & { readonly hp: number; readonly maxHp: number };
  readonly body?: Partial<BodySize>;
}

// ———————————————————————————————— 区域 / 掉落 / 结算 ————————————————————————————————

/** 区域效果（爆炸 / 龙卷 / 冲击波 / 追踪拳头 / 黑水…）：由副本规则层结算，走 CombatWorld.applyHit */
export interface ZoneSpec {
  readonly kind: string;
  /** 归属实体（伤害按它的面板算） */
  readonly ownerId: number;
  readonly team: 'player' | 'enemy';
  x: number;
  y: number;
  readonly radius: number;
  readonly z0?: number;
  readonly z1?: number;
  /** 预警 tick（>0 时先显示红框再生效） */
  readonly telegraphTicks?: number;
  /** 生效 tick */
  readonly ticks: number;
  readonly hitInterval: number;
  readonly hit: HitSpec;
  /** 生效期间移动速度（像素 / 秒） */
  readonly vx?: number;
  readonly vy?: number;
  /** 预警期间跟随某实体（如自爆怪引信） */
  readonly followOwnerId?: number;
  /** 预警期间跟随玩家 N tick 后锁定（追踪拳头） */
  readonly trackHeroTicks?: number;
}

export interface ActiveZone extends ZoneSpec {
  readonly id: number;
  /** 预警 tick（已解析为 ≥ 0 的整数） */
  readonly telegraphTicks: number;
  remainingTicks: number;
  telegraphRemaining: number;
  counter: number;
  hitIndex: number;
  readonly hitRegistered: Set<number>;
  trackedTicks: number;
}

/** 掉落接口：由 systems 成员实现；副本框架只调用，不写掉落表 */
export interface LootRequest {
  readonly dungeonId: string;
  readonly lootTableId: string;
  readonly difficulty: DungeonDifficulty;
  readonly roomIndex: number;
  readonly source: 'monster' | 'boss' | 'clear';
  readonly monsterId?: string;
  readonly grade?: MonsterGrade;
  readonly rng: Rng;
  readonly tick: number;
}

export interface LootGrant {
  readonly itemId: string;
  readonly count: number;
  readonly source: LootRequest['source'];
}

export type LootProvider = (request: LootRequest) => LootGrant[];

/** 不接掉落时的空实现 */
export const NO_LOOT: LootProvider = () => [];

export type RunOutcome = 'clear' | 'fail' | 'abort';

export interface RunResult {
  readonly outcome: RunOutcome;
  readonly dungeonId: string;
  readonly dungeonName: string;
  readonly difficulty: DungeonDifficulty;
  readonly roomsCleared: number;
  readonly roomsTotal: number;
  readonly kills: number;
  readonly ticks: number;
  readonly maxCombo: number;
  readonly hitsTaken: number;
  readonly deaths: number;
  readonly revives: number;
  readonly points: number;
  /** 未通关为 null */
  readonly grade: Grade | null;
  readonly loot: readonly LootGrant[];
  readonly reviveCoinsUsed: number;
  readonly seed: number;
}

/** 复活策略（一期 main-design §4.3：复活币 0 → 只能重开 / 回城） */
export interface RevivePolicy {
  /** 可用复活币数量 */
  readonly coins: number;
  /** 复活后 HP 比例 ※ */
  readonly hpPct: number;
  /** 复活无敌 tick ※ */
  readonly invulnerableTicks: number;
}

export const DEFAULT_REVIVE_POLICY: RevivePolicy = { coins: 0, hpPct: 0.5, invulnerableTicks: 120 };

export type { BuffDef, Vec3 };
