/**
 * 枪炮师（狂暴者 → 毁灭者）· 角色数据表。
 *
 * 定位：中远距离纵深贯穿射线与重火力轰炸输出（主力量、重甲、物理百分比+固伤混合，火/光双属性核心）。
 *
 * 核心设计口径：
 * - 重火器拔击普攻 3 段（近身重炮拔击 + 震荡炮击）；
 * - 常驻增益（进图默认开启，基准定标可关闭）：潜能爆发（+技攻/命中/暴击）、重火器精通（-MP消耗/+重火器伤害）、卫星定位（一觉被动，+暴击/回避）、重火器奥义/集中火力（二觉被动，+技攻）；
 * - 14 格默认键位：
 *   0(X) 重火器拔击普攻 | 1(A) 反坦克炮 | 2(S) 后跳 | 3(D) M-137格林机枪 | 4(F) M-3喷火器 | 5(G) 激光炮(可蓄力) | 6(H) 聚焦喷火器
 *   7(Q) FM-31榴弹发射器 | 8(W) FM-92刺弹炮 | 9(E) 量子爆弹 | 10(R) X-1压缩量子炮 | 11(T) 一觉·卫星射线 | 12(Y) 二觉·毁灭射线 | 13(左Ctrl) BBQ(膝撞重炮)
 * - 1 组手搓指令：→+Space 潜能爆发（主动刷新/切换）；
 * - 数值定标：70 级 0 增幅毕业面板（STR 2170 / 物攻 7938 / 独立 1400 / 火光强 45 / 无 Buff / 暴击 0）打 70 级 20,000 防 Boss（HP 10,000），
 *   13 项核心输出全套 = 4,000 伤害（40.00% ± 2%）。
 *
 * 本文件纯数据：不得 import Phaser，也不得访问浏览器 API（src/sim/purity.test.ts 守护）。
 */

import { SLOT_COUNT, type SkillDef, type SkillSlots } from '../../sim/combat/skills';
import type { BuffDef } from '../../sim/core/buffs';
import { addLayers, defineLayer, withLayer } from '../../sim/stats/block';
import { graduationBlock, type CoreSeed, type GraduationTemplate } from '../../sim/stats/growth';
import { entityStatsFromBlock } from '../../sim/stats/panel';
import { LEVEL_CAP, type StatBlock, type StatLayer } from '../../sim/stats/types';
import type { CharacterBaseStats, CharacterDef, CharacterId } from './index';

const S = 60;

/** 端游逻辑视野宽度（960px，与 src/phaser/pixel/stage.ts GAMEPLAY_TARGET_WIDTH 1:1 对齐） */
export const LAUNCHER_SCREEN_W = 960;
/** 全 Y 轴纵深判定宽度 */
export const LAUNCHER_FULL_Y_DEPTH = 460;
/** 人物 1 个身位宽度（px） */
export const LAUNCHER_BODY_STEP = 60;

// ---------------------------------------------------------------------------
// 技能 ID 常量
// ---------------------------------------------------------------------------

export const LN = {
  // 重火器拔击普攻三段
  basic1: 'ln_basic_1',
  basic2: 'ln_basic_2',
  basic3: 'ln_basic_3',
  // 通用体术 & 起手
  backstep: 'ln_backstep',
  bbq: 'ln_bbq',
  // 核心重火器主动
  antiTank: 'ln_anti_tank',
  gatling: 'ln_gatling',
  flamethrower: 'ln_flamethrower',
  laser: 'ln_laser',
  focusedFlame: 'ln_focused_flame',
  grenade: 'ln_grenade',
  stinger: 'ln_stinger',
  quantum: 'ln_quantum',
  x1Quantum: 'ln_x1_quantum',
  // 觉醒主动
  satelliteBeam: 'ln_satellite_beam',
  busterBeam: 'ln_buster_beam',
  // 主动 Buff / 被动
  miracleVision: 'ln_miracle_vision',
  heavyMastery: 'ln_heavy_mastery',
  heavyTechnique: 'ln_heavy_technique',
  satelliteLock: 'ln_satellite_lock',
  focusedFire: 'ln_focused_fire',
  heavyArmor: 'ln_heavy_armor',
} as const;

export const LN_BUFF = {
  /** 潜能爆发（+技攻/暴击/命中） */
  miracleVision: 'ln_miracle_vision',
  /** 重火器精通（-MP消耗/+重火器技攻） */
  heavyMastery: 'ln_heavy_mastery',
  /** 卫星定位（+暴击/回避） */
  satelliteLock: 'ln_satellite_lock',
  /** 集中火力 / 重火器奥义（+技攻） */
  focusedFire: 'ln_focused_fire',
  /** 敌方异常：灼伤（喷火器/聚焦喷火器/刺弹炮附加） */
  burn: 'ln_burn',
  /** 敌方异常：感电（量子爆弹/卫星射线附加） */
  shock: 'ln_shock',
} as const;

/**
 * 规则层与表现层 1:1 同源几何/数值常数（修改范围必同时生效判定与特效）。
 */
export const LAUNCHER_NUMBERS = Object.freeze({
  /** 潜能爆发 & 精通数值 */
  buffs: {
    miracleDamagePct: 22,
    miracleCritAdd: 10,
    heavyMasteryDamagePct: 10,
    satelliteLockCritAdd: 10,
    focusedFireDamagePct: 12,
  },
  /** 重火器拔击普攻 */
  basic: {
    hit1Pct: 1.0,
    hit2Pct: 1.2,
    hit3Pct: 1.6,
    reach1: 110,
    reach2: 180,
    reach3: 240,
  },
  /** BBQ（膝撞重炮） */
  bbq: {
    kneePct: 1.1,
    shotHits: 5,
    shotPct: 0.58, // 1.1 + 5*0.58 = 4.0 → ~160
  },
  /** FM-31 反坦克炮：高速贯穿弹贴附后延时引爆 */
  antiTank: {
    speed: 960,
    lifetimeTicks: 42,
    radius: 26,
    stickDelayTicks: 18,
    impactPct: 1.6,
    explodeRadius: 135,
    explodePct: 3.9, // 1.6 + 3.9 = 5.5 → ~220
  },
  /** M-137 格林机枪：12 段高频扫射弹幕 */
  gatling: {
    reach: 680,
    depth: 96,
    hits: 12,
    intervalTicks: 4,
    totalTicks: 50,
    hitPct: 0.5, // 12 * 0.5 = 6.0 → ~240
  },
  /** M-3 喷火器：6 段持续火焰扇区 + 灼伤 */
  flamethrower: {
    reach: 400,
    depth: 120,
    hits: 6,
    intervalTicks: 7,
    totalTicks: 46,
    hitPct: 0.84, // 6 * 0.84 = 5.04 → ~200
  },
  /** 激光炮 / 蓄电激光：蓄力最多 30 tick，全长 0.9 屏 (864px) 贯穿光束 */
  laser: {
    reach: Math.round(LAUNCHER_SCREEN_W * 0.9), // 864
    depth: 128,
    chargeMaxTicks: 30,
    chargeBonusPerTick: 1.5, // 满蓄 +45%
    basePct: 5.9, // 蓄满 ×1.45 ≈ 8.55 → ~340
  },
  /** 聚焦喷火器：8 段高压远程灼烧柱 + 灼伤 */
  focusedFlame: {
    reach: 560,
    depth: 118,
    hits: 8,
    intervalTicks: 6,
    totalTicks: 52,
    hitPct: 0.88, // 8 * 0.88 = 7.04 → ~280
  },
  /** FM-31 榴弹发射器：4 发抛物线榴弹依次爆破 */
  grenade: {
    count: 4,
    fireIntervalTicks: 8,
    travelTicks: 18,
    baseOffset: 170,
    stepOffset: 85,
    explodeRadius: 125,
    hitPct: 1.65, // 4 * 1.65 = 6.6 → ~260
  },
  /** FM-92 刺弹炮：升空分裂 4 枚追踪弹头落地连环轰炸 */
  stinger: {
    warheadCount: 4,
    launchTicks: 18,
    dropIntervalTicks: 8,
    baseOffset: 240,
    stepOffset: 65,
    explodeRadius: 145,
    hitPct: 2.15, // 4 * 2.15 = 8.6 → ~340
  },
  /** 量子爆弹：目标定位后高空核弹轰炸 + 电磁感电 */
  quantum: {
    offset: 280,
    radius: 240,
    depthRatio: 0.72,
    dropDelayTicks: 22,
    shockwaveTicks: 36,
    impactPct: 6.2,
    shockwavePct: 3.4, // 6.2 + 3.4 = 9.6 → ~380
  },
  /** X-1 压缩量子炮：0.9s 引力黑洞吸附敌人 → 超高压压缩量子炮轰击 */
  x1Quantum: {
    offset: 260,
    pullRadius: 340,
    pullTicks: 54,
    pullIntervalTicks: 9, // 6 段吸附微伤
    pullSpeed: 190,
    blastReach: 780,
    blastDepth: 220,
    pullHitPct: 0.35, // 6 * 0.35 = 2.1
    blastPct: 9.0, // 2.1 + 9.0 = 11.1 → ~440
  },
  /** 卫星射线（一觉）：轨道定位 + 3.0s 持续追踪光柱 + 终结过载爆破 */
  satelliteBeam: {
    offset: 240,
    radius: 220,
    depthRatio: 0.72,
    totalTicks: 180,
    hits: 9,
    intervalTicks: 18,
    beamHitPct: 0.82, // 9 * 0.82 = 7.38
    finisherPct: 3.1, // 7.38 + 3.1 = 10.48 → ~480
  },
  /** 毁灭射线（二觉）：双炮架设 + 轨道增幅全屏 960px 毁灭射线三段爆破 */
  busterBeam: {
    reach: LAUNCHER_SCREEN_W, // 960
    depth: 280,
    scheduleTicks: [20, 44, 68, 92, 120] as readonly number[],
    beamHits: 4,
    beamHitPct: 1.8, // 4 * 1.8 = 7.2
    finisherPct: 4.8, // 7.2 + 4.8 = 12.0 → ~540
  },
});

export const LAUNCHER_BASE_STATS: CharacterBaseStats = {
  hp: 960,
  mp: 480,
  strength: 68,
  intellect: 50,
  vitality: 50,
  spirit: 46,
};

export const LAUNCHER_SEED: CoreSeed = {
  str: LAUNCHER_BASE_STATS.strength,
  int: LAUNCHER_BASE_STATS.intellect,
  vit: LAUNCHER_BASE_STATS.vitality,
  spr: LAUNCHER_BASE_STATS.spirit,
  hp: LAUNCHER_BASE_STATS.hp,
  mp: LAUNCHER_BASE_STATS.mp,
};

export const LAUNCHER_PANEL_70: GraduationTemplate = {
  id: 'launcher',
  name: '毁灭者',
  level: LEVEL_CAP,
  str: 2100,
  int: 750,
  vit: 460,
  spr: 380,
  hp: 20000,
  mp: 10000,
  weaponPhys: 820,
  weaponMag: 520,
  independent: 1400,
  ignoreAtk: 0,
  pcrit: 40,
  mcrit: 10,
  elStrong: { fire: 45, light: 45 },
  aspd: 18,
  cast: 12,
  mspd: 8,
  weaponElement: 'fire',
  source: '枪炮师 70 级毕业基准模板（※ 设计值）',
};

export const LAUNCHER_PASSIVE_LAYER: StatLayer = defineLayer({
  str: 70,
  pcrit: 8,
  aspd: 6,
});

const RAW_LAUNCHER_BLOCK = graduationBlock(LAUNCHER_SEED, LAUNCHER_PANEL_70);

export const LAUNCHER_BLOCK: StatBlock = withLayer(
  RAW_LAUNCHER_BLOCK,
  'buff',
  addLayers(RAW_LAUNCHER_BLOCK.buff, LAUNCHER_PASSIVE_LAYER),
);

export const LAUNCHER_STATS = entityStatsFromBlock(LAUNCHER_BLOCK);

export interface LauncherSkillMeta {
  readonly learnLv: number;
  readonly maxLv: number;
  readonly sp: number;
  readonly priority: 'P0' | 'P1' | 'P2';
}

export const LAUNCHER_SKILL_META: Readonly<Record<string, LauncherSkillMeta>> = {
  [LN.backstep]: { learnLv: 1, maxLv: 1, sp: 0, priority: 'P0' },
  [LN.bbq]: { learnLv: 10, maxLv: 31, sp: 20, priority: 'P0' },
  [LN.gatling]: { learnLv: 15, maxLv: 36, sp: 25, priority: 'P0' },
  [LN.flamethrower]: { learnLv: 20, maxLv: 33, sp: 25, priority: 'P0' },
  [LN.miracleVision]: { learnLv: 20, maxLv: 10, sp: 30, priority: 'P0' },
  [LN.antiTank]: { learnLv: 25, maxLv: 31, sp: 30, priority: 'P0' },
  [LN.grenade]: { learnLv: 25, maxLv: 31, sp: 30, priority: 'P0' },
  [LN.laser]: { learnLv: 30, maxLv: 28, sp: 30, priority: 'P0' },
  [LN.focusedFlame]: { learnLv: 35, maxLv: 26, sp: 35, priority: 'P0' },
  [LN.stinger]: { learnLv: 40, maxLv: 23, sp: 40, priority: 'P0' },
  [LN.quantum]: { learnLv: 45, maxLv: 21, sp: 50, priority: 'P0' },
  [LN.x1Quantum]: { learnLv: 45, maxLv: 21, sp: 50, priority: 'P0' },
  [LN.satelliteBeam]: { learnLv: 50, maxLv: 13, sp: 100, priority: 'P0' },
  [LN.busterBeam]: { learnLv: 85, maxLv: 1, sp: 500, priority: 'P0' },
};

export interface LauncherPassiveMeta {
  readonly id: string;
  readonly name: string;
  readonly learnLv: number;
  readonly maxLv: number;
  readonly effect: string;
}

export const LAUNCHER_PASSIVES: readonly LauncherPassiveMeta[] = [
  { id: LN.heavyTechnique, name: '重火器拔击', learnLv: 15, maxLv: 1, effect: '拔出重火器瞬间产生近身冲击波，普攻 3 段重炮拔击震退敌人' },
  { id: LN.heavyMastery, name: '重火器精通', learnLv: 18, maxLv: 10, effect: '重火器技能 MP 消耗 -15%，技能攻击力 +10%' },
  { id: LN.heavyArmor, name: '枪炮师重甲专精', learnLv: 18, maxLv: 1, effect: '装备重甲时力量 +70、物理暴击 +8%、攻速 +6%' },
  { id: LN.satelliteLock, name: '卫星定位', learnLv: 48, maxLv: 13, effect: '一觉被动：锁定敌人弱点，物理暴击 +10%、回避率提升' },
  { id: LN.focusedFire, name: '重火器奥义', learnLv: 75, maxLv: 6, effect: '二觉被动：强化重火器贯通与爆发，全技能攻击力 +12%' },
];

export const LAUNCHER_BUFFS: readonly BuffDef[] = [
  {
    id: LN_BUFF.miracleVision,
    name: '潜能爆发',
    durationTicks: 0,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: { damagePct: LAUNCHER_NUMBERS.buffs.miracleDamagePct, critAdd: LAUNCHER_NUMBERS.buffs.miracleCritAdd },
    source: '枪炮师核心常驻 Buff：技能攻击力 +22%、物理暴击 +10%',
  },
  {
    id: LN_BUFF.heavyMastery,
    name: '重火器精通',
    durationTicks: 0,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: { damagePct: LAUNCHER_NUMBERS.buffs.heavyMasteryDamagePct },
    source: '重火器精通：重火器技能攻击力 +10%',
  },
  {
    id: LN_BUFF.satelliteLock,
    name: '卫星定位',
    durationTicks: 0,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: { critAdd: LAUNCHER_NUMBERS.buffs.satelliteLockCritAdd },
    source: '一觉被动卫星定位：物理暴击 +10%',
  },
  {
    id: LN_BUFF.focusedFire,
    name: '重火器奥义',
    durationTicks: 0,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: { damagePct: LAUNCHER_NUMBERS.buffs.focusedFireDamagePct },
    source: '二觉被动重火器奥义：重火器技能攻击力 +12%',
  },
  {
    id: LN_BUFF.burn,
    name: '灼伤',
    durationTicks: 4 * S,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: {},
    dotIntervalTicks: 40,
    dotDamage: 14,
    source: '喷火器 / 聚焦喷火器 / 刺弹炮附加灼伤 DOT',
  },
  {
    id: LN_BUFF.shock,
    name: '感电',
    durationTicks: 5 * S,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: {},
    dotIntervalTicks: 60,
    dotDamage: 14,
    source: '量子爆弹 / 卫星射线附加电磁感电',
  },
];

// ---------------------------------------------------------------------------
// 技能定义表
// ---------------------------------------------------------------------------

export const LAUNCHER_SKILLS: readonly SkillDef[] = [
  // —— 重火器拔击普攻 3 段 ——
  {
    id: LN.basic1,
    name: '重火器拔击·一击',
    type: 'melee',
    frame: { startup: 4, active: 3, recovery: 8, cancelFrom: 6, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    hit: { damagePercent: LAUNCHER_NUMBERS.basic.hit1Pct, damageType: 'physical', hitstopTicks: 2, hitstunTicks: 12, knockbackDistance: 12 },
    range: { reach: LAUNCHER_NUMBERS.basic.reach1, depth: 56, z0: 0, z1: 80 },
    comboNext: LN.basic2,
    source: '重火器拔击普攻第一击（近身炮身拔击）',
  },
  {
    id: LN.basic2,
    name: '重火器拔击·二击',
    type: 'melee',
    frame: { startup: 4, active: 3, recovery: 9, cancelFrom: 7, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    hit: { damagePercent: LAUNCHER_NUMBERS.basic.hit2Pct, damageType: 'physical', element: 'fire', hitstopTicks: 2, hitstunTicks: 14, knockbackDistance: 18 },
    range: { reach: LAUNCHER_NUMBERS.basic.reach2, depth: 64, z0: 0, z1: 85 },
    comboNext: LN.basic3,
    source: '重火器拔击普攻第二击（中距散射炮击）',
  },
  {
    id: LN.basic3,
    name: '重火器拔击·终击',
    type: 'melee',
    frame: { startup: 5, active: 4, recovery: 12, cancelFrom: 10, cancelInto: ['skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    hit: { damagePercent: LAUNCHER_NUMBERS.basic.hit3Pct, damageType: 'physical', element: 'fire', hitstopTicks: 4, hitstunTicks: 18, knockbackDistance: 46, launchHeight: 24, knockdownTicks: 28 },
    range: { reach: LAUNCHER_NUMBERS.basic.reach3, depth: 76, z0: 0, z1: 95 },
    source: '重火器拔击普攻第三击（重炮轰击震退）',
  },

  // —— 后跳 ——
  {
    id: LN.backstep,
    name: '后跳',
    type: 'dash',
    frame: { startup: 1, active: 14, recovery: 4, cancelFrom: 12, cancelInto: ['skill', 'attack'] },
    cooldownTicks: 1 * S,
    mpCost: 0,
    dash: { distance: -96, frames: 14, hopTicks: 16 },
    airOk: false,
    source: '枪炮师通用后跳回避',
  },

  // —— BBQ（膝撞重炮，左 Ctrl） ——
  {
    id: LN.bbq,
    name: 'BBQ（膝撞重炮）',
    type: 'grab',
    frame: { startup: 5, active: 4, recovery: 18, hits: 6, hitInterval: 4, cancelFrom: 24, cancelInto: ['skill', 'jump'] },
    cooldownTicks: 6 * S,
    mpCost: 24,
    superArmorTicks: 18,
    hit: {
      damagePercent: LAUNCHER_NUMBERS.bbq.shotPct,
      damageType: 'physical',
      hitstopTicks: 2,
      hitstunTicks: 18,
      knockbackDistance: 20,
      launchHeight: 105,
      knockdownTicks: 40,
      grabTicks: 24,
    },
    range: { reach: 82, depth: 52, z0: 0, z1: 90 },
    source: '膝撞顶飞后格林机枪连射追击',
  },

  // —— FM-31 反坦克炮（A） ——
  {
    id: LN.antiTank,
    name: 'FM-31反坦克炮',
    type: 'area',
    frame: { startup: 5, active: 4, recovery: 11, cancelFrom: 10, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 5 * S,
    mpCost: 28,
    hit: {
      damagePercent: LAUNCHER_NUMBERS.antiTank.explodePct,
      damageType: 'physical',
      element: 'fire',
      hitstopTicks: 4,
      hitstunTicks: 20,
      knockbackDistance: 36,
      launchHeight: 28,
      knockdownTicks: 30,
      superArmorBreak: 80,
    },
    range: { reach: 640, depth: 96, z0: 0, z1: 110 },
    source: '发射高速反坦克穿甲弹，命中目标后短暂延迟引爆破片',
  },

  // —— M-137 格林机枪（D） ——
  {
    id: LN.gatling,
    name: 'M-137格林机枪',
    type: 'area',
    frame: { startup: 5, active: 4, recovery: 14, cancelFrom: 12, cancelInto: ['skill', 'jump'] },
    cooldownTicks: 6 * S,
    mpCost: 34,
    superArmorTicks: 20,
    hit: {
      damagePercent: LAUNCHER_NUMBERS.gatling.hitPct,
      damageType: 'physical',
      hitstopTicks: 1,
      hitstunTicks: 12,
      knockbackDistance: 6,
    },
    range: { reach: LAUNCHER_NUMBERS.gatling.reach, depth: LAUNCHER_NUMBERS.gatling.depth, z0: 0, z1: 110 },
    source: '架起 M-137 六管格林机枪向前方倾泻 12 段高速弹幕',
  },

  // —— M-3 喷火器（F） ——
  {
    id: LN.flamethrower,
    name: 'M-3喷火器',
    type: 'area',
    frame: { startup: 5, active: 4, recovery: 13, cancelFrom: 12, cancelInto: ['skill', 'jump'] },
    cooldownTicks: 7 * S,
    mpCost: 36,
    superArmorTicks: 18,
    hit: {
      damagePercent: LAUNCHER_NUMBERS.flamethrower.hitPct,
      damageType: 'physical',
      element: 'fire',
      hitstopTicks: 1,
      hitstunTicks: 14,
      knockbackDistance: 8,
      debuffId: LN_BUFF.burn,
    },
    range: { reach: LAUNCHER_NUMBERS.flamethrower.reach, depth: LAUNCHER_NUMBERS.flamethrower.depth, z0: 0, z1: 105 },
    source: '喷射扇形高热火柱持续灼烧前方敌人并附加灼伤',
  },

  // —— 激光炮 / 蓄电激光（G） ——
  {
    id: LN.laser,
    name: '激光炮',
    type: 'area',
    frame: { startup: 7, active: 5, recovery: 15, cancelFrom: 14, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 8 * S,
    mpCost: 48,
    superArmorTicks: 24,
    charge: { maxTicks: LAUNCHER_NUMBERS.laser.chargeMaxTicks, damageBonusPctPerTick: LAUNCHER_NUMBERS.laser.chargeBonusPerTick },
    hit: {
      damagePercent: LAUNCHER_NUMBERS.laser.basePct,
      damageType: 'physical',
      element: 'light',
      hitstopTicks: 5,
      hitstunTicks: 24,
      knockbackDistance: 44,
      superArmorBreak: 110,
    },
    range: { reach: LAUNCHER_NUMBERS.laser.reach, depth: LAUNCHER_NUMBERS.laser.depth, z0: 0, z1: 130 },
    source: '发射贯穿 0.9 屏的光属性高能激光炮；长按蓄电可大幅提升光束威力与宽度',
  },

  // —— 聚焦喷火器（H） ——
  {
    id: LN.focusedFlame,
    name: '聚焦喷火器',
    type: 'area',
    frame: { startup: 6, active: 5, recovery: 14, cancelFrom: 14, cancelInto: ['skill', 'jump'] },
    cooldownTicks: 12 * S,
    mpCost: 54,
    superArmorTicks: 26,
    hit: {
      damagePercent: LAUNCHER_NUMBERS.focusedFlame.hitPct,
      damageType: 'physical',
      element: 'fire',
      hitstopTicks: 2,
      hitstunTicks: 16,
      knockbackDistance: 10,
      debuffId: LN_BUFF.burn,
    },
    range: { reach: LAUNCHER_NUMBERS.focusedFlame.reach, depth: LAUNCHER_NUMBERS.focusedFlame.depth, z0: 0, z1: 115 },
    source: '将喷火口聚束加压，喷射 560px 超远程炽白火柱 8 段连灼',
  },

  // —— FM-31 榴弹发射器（Q） ——
  {
    id: LN.grenade,
    name: 'FM-31榴弹发射器',
    type: 'area',
    frame: { startup: 6, active: 4, recovery: 13, cancelFrom: 12, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 9 * S,
    mpCost: 44,
    superArmorTicks: 18,
    hit: {
      damagePercent: LAUNCHER_NUMBERS.grenade.hitPct,
      damageType: 'physical',
      element: 'fire',
      hitstopTicks: 3,
      hitstunTicks: 18,
      knockbackDistance: 18,
      launchHeight: 42,
      knockdownTicks: 30,
    },
    range: { reach: 540, depth: 150, z0: 0, z1: 140 },
    source: '连续发射 4 枚抛物线高爆榴弹，在前方纵深依次炸开',
  },

  // —— FM-92 刺弹炮（W） ——
  {
    id: LN.stinger,
    name: 'FM-92刺弹炮',
    type: 'area',
    frame: { startup: 7, active: 5, recovery: 14, cancelFrom: 14, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 16 * S,
    mpCost: 68,
    superArmorTicks: 22,
    hit: {
      damagePercent: LAUNCHER_NUMBERS.stinger.hitPct,
      damageType: 'physical',
      element: 'fire',
      hitstopTicks: 4,
      hitstunTicks: 20,
      knockbackDistance: 16,
      launchHeight: 54,
      knockdownTicks: 34,
      debuffId: LN_BUFF.burn,
    },
    range: { reach: 600, depth: 200, z0: 0, z1: 180 },
    source: '向高空发射母弹并分裂为 4 枚追踪子母弹头倾泻轰炸',
  },

  // —— 量子爆弹（E） ——
  {
    id: LN.quantum,
    name: '量子爆弹',
    type: 'area',
    frame: { startup: 8, active: 5, recovery: 14, cancelFrom: 14, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 20 * S,
    mpCost: 84,
    superArmorTicks: 28,
    hit: {
      damagePercent: LAUNCHER_NUMBERS.quantum.impactPct,
      damageType: 'physical',
      element: 'light',
      hitstopTicks: 6,
      hitstunTicks: 26,
      knockbackDistance: 24,
      launchHeight: 68,
      knockdownTicks: 40,
      superArmorBreak: 150,
      debuffId: LN_BUFF.shock,
    },
    range: { reach: 560, depth: 260, z0: 0, z1: 220 },
    source: '锁定前方坐标投下战术量子核弹，引发强电磁冲击波与感电',
  },

  // —— X-1 压缩量子炮（R） ——
  {
    id: LN.x1Quantum,
    name: 'X-1压缩量子炮',
    type: 'area',
    frame: { startup: 8, active: 6, recovery: 16, cancelFrom: 16, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 30 * S,
    mpCost: 110,
    superArmorTicks: 40,
    hit: {
      damagePercent: LAUNCHER_NUMBERS.x1Quantum.blastPct,
      damageType: 'physical',
      element: 'light',
      hitstopTicks: 7,
      hitstunTicks: 28,
      knockbackDistance: 56,
      launchHeight: 58,
      knockdownTicks: 42,
      superArmorBreak: 180,
    },
    range: { reach: LAUNCHER_NUMBERS.x1Quantum.blastReach, depth: LAUNCHER_NUMBERS.x1Quantum.blastDepth, z0: 0, z1: 180 },
    source: '释放引力压缩核心将周围敌人吸附聚集后，发射超高能压缩量子炮轰碎目标',
  },

  // —— 一觉：卫星射线（T） ——
  {
    id: LN.satelliteBeam,
    name: '卫星射线',
    type: 'area',
    frame: { startup: 10, active: 6, recovery: 18, cancelFrom: 18, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 50 * S,
    mpCost: 150,
    superArmorTicks: 45,
    invulnerableTicks: 24,
    hit: {
      damagePercent: LAUNCHER_NUMBERS.satelliteBeam.finisherPct,
      damageType: 'physical',
      element: 'light',
      hitstopTicks: 6,
      hitstunTicks: 26,
      knockbackDistance: 18,
      launchHeight: 46,
      knockdownTicks: 38,
      superArmorBreak: 200,
      debuffId: LN_BUFF.shock,
    },
    range: { reach: 640, depth: 280, z0: 0, z1: 240 },
    source: '一觉觉醒技：呼叫轨道卫星持续照射金青色高能射线 3 秒并引爆末段过载',
  },

  // —— 二觉：毁灭射线（Y） ——
  {
    id: LN.busterBeam,
    name: '毁灭射线',
    type: 'area',
    frame: { startup: 12, active: 8, recovery: 22, cancelFrom: 22, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 65 * S,
    mpCost: 200,
    superArmorTicks: 60,
    invulnerableTicks: 36,
    hit: {
      damagePercent: LAUNCHER_NUMBERS.busterBeam.finisherPct,
      damageType: 'physical',
      elements: ['fire', 'light'],
      hitstopTicks: 8,
      hitstunTicks: 30,
      knockbackDistance: 64,
      launchHeight: 62,
      knockdownTicks: 46,
      superArmorBreak: 260,
      debuffId: LN_BUFF.burn,
    },
    range: { reach: LAUNCHER_NUMBERS.busterBeam.reach, depth: LAUNCHER_NUMBERS.busterBeam.depth, z0: 0, z1: 220 },
    source: '二觉觉醒技：双联装重炮与轨道卫星同步过载，射出横贯全屏的火光毁灭射线',
  },

  // —— 手搓增益：潜能爆发 ——
  {
    id: LN.miracleVision,
    name: '潜能爆发',
    type: 'buff',
    frame: { startup: 6, active: 2, recovery: 10, cancelFrom: 10, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 10 * S,
    mpCost: 40,
    selfBuffId: LN_BUFF.miracleVision,
    source: '枪炮师核心增益：提升重火器技能攻击力与物理暴击率',
  },
];

function slotPage(...rest: readonly (string | null)[]): SkillSlots {
  if (rest.length !== SLOT_COUNT) throw new Error(`launcher: 技能栏应为 ${SLOT_COUNT} 格，实际 ${rest.length}`);
  if (rest[0] !== LN.basic1) throw new Error('launcher: 技能栏第 0 格必须是普通攻击');
  return rest;
}

export const LAUNCHER_BASIC = LN.basic1;

/**
 * 14 格默认技能栏：
 * 0(X) 普攻 | 1(A) 反坦克炮 | 2(S) 后跳 | 3(D) 格林机枪 | 4(F) M-3喷火器 | 5(G) 激光炮 | 6(H) 聚焦喷火器
 * 7(Q) FM-31榴弹 | 8(W) FM-92刺弹炮 | 9(E) 量子爆弹 | 10(R) X-1压缩量子炮 | 11(T) 卫星射线 | 12(Y) 毁灭射线 | 13(左Ctrl) BBQ
 */
export const LAUNCHER_SLOTS: SkillSlots = slotPage(
  LN.basic1,
  LN.antiTank,
  LN.backstep,
  LN.gatling,
  LN.flamethrower,
  LN.laser,
  LN.focusedFlame,
  LN.grenade,
  LN.stinger,
  LN.quantum,
  LN.x1Quantum,
  LN.satelliteBeam,
  LN.busterBeam,
  LN.bbq,
);

/** 不占快捷栏、通过手搓或进图常驻使用的技能 */
export const LAUNCHER_OFF_PAGE_SKILL_IDS: readonly string[] = [
  LN.miracleVision,
];

export const LAUNCHER_SKILL_IDS: readonly string[] = [
  LN.basic1,
  LN.basic2,
  LN.basic3,
  ...Object.keys(LAUNCHER_SKILL_META),
  ...LAUNCHER_PASSIVES.map((p) => p.id),
];

export interface LauncherDef extends Omit<CharacterDef, 'stub' | 'baseStats'> {
  readonly stub: false;
  readonly baseStats: CharacterBaseStats;
  readonly panel70: GraduationTemplate;
  readonly passiveIds: readonly string[];
}

export const LAUNCHER: LauncherDef = {
  id: 'launcher' as CharacterId,
  name: '枪炮师',
  title: '神枪手（枪炮师）',
  awakening1Name: '狂暴者',
  awakening2Name: '毁灭者',
  weapons: ['手炮', '步枪', '左轮枪', '自动手枪', '手弩'],
  armorType: '重甲',
  greybox: { body: 0xc28a3d, dark: 0x3b2d1b, accent: 0x57d4ff },
  baseStats: LAUNCHER_BASE_STATS,
  skillIds: LAUNCHER_SKILL_IDS,
  stub: false,
  panel70: LAUNCHER_PANEL_70,
  passiveIds: LAUNCHER_PASSIVES.map((p) => p.id),
  notes: '中远距离重火器贯穿射线与轰炸输出（手炮拔击普攻 + 格林/喷火/反坦克/蓄电激光/榴弹/刺弹/量子爆弹/X-1压缩/卫星射线/毁灭射线）。',
};

export const LAUNCHER_TRAINING = {
  name: '枪炮师（毁灭者·训练场）',
  slots: LAUNCHER_SLOTS,
  stats: LAUNCHER_STATS,
} as const;
