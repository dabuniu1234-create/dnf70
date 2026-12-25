/**
 * 鬼泣（弑魂 → 黑暗君主）· 角色数据表。
 *
 * 定位：中近距离鬼阵控场 + 暗属性魔法爆发职业（主智力、布甲、全鬼神/暗影技自带暗属性，冰霜之萨亚为冰属性）。
 *
 * 核心设计口径：
 * - 4 段普攻（暗影鬼剑连斩，冥炎之卡洛期间额外释放黑炎三连剑气波）；
 * - 四大经典鬼阵持续域：
 *   - 刀魂之卡赞（红阵，F）：20s 智力/力量 +180 光环；
 *   - 侵蚀之普戾蒙（绿阵，G）：20s 削减敌方魔防 18%；
 *   - 冰霜之萨亚（冰阵，H）：10s 周期性冰属性伤害 + 冰冻控制；
 *   - 瘟疫之罗刹（紫阵，W）：12s 周期性暗属性伤害 + 诅咒减速；
 * - 残影之凯贾（鬼影步，进图常驻 / 可手动开关）：提升闪避/减伤，解锁「鬼影闪（E）」与强化「鬼斩（A）」；
 * - 死亡墓碑（R）：持续 2.4s 坠落多根暗属性墓碑轰击目标区域；
 * - 冥炎之卡洛（T）：30s 变身黑炎形态，普攻/前冲发射黑炎剑气波并附加黑炎灼烧，再按 T 释放终结「冥炎剑」；
 * - 一觉「第七鬼神：邪神之怖拉修」（手搓 / tryCast）：深渊沼泽聚怪减速 + 吞噬场上鬼阵增伤 + 怖拉修巨颚咬碎；
 * - 二觉「降临：吉格」（Y）：召唤吉格降临，深渊震荡波 + 终结冥界咆哮全屏爆发。
 *
 * 本文件纯数据：不得 import Phaser，也不得访问浏览器 API（src/sim/purity.test.ts 守护）。
 */

import { SLOT_COUNT, type SkillDef, type SkillSlots } from '../../sim/combat/skills';
import type { BuffDef } from '../../sim/core/buffs';
import { addLayers, defineLayer, withLayer } from '../../sim/stats/block';
import { graduationBlock, type CoreSeed, type GraduationTemplate } from '../../sim/stats/growth';
import { entityStatsFromBlock } from '../../sim/stats/panel';
import type { StatBlock, StatLayer } from '../../sim/stats/types';
import type { CharacterBaseStats, CharacterDef } from './index';

const S = 60;

export const SB_SCREEN_W = 960;
export const SB_FULL_Y_DEPTH = 460;
export const SB_BODY_STEP = 60;

// ---------------------------------------------------------------------------
// 技能 ID 常量
// ---------------------------------------------------------------------------

export const SB = {
  // 普攻四段
  basic1: 'sb_basic_1',
  basic2: 'sb_basic_2',
  basic3: 'sb_basic_3',
  basic4: 'sb_basic_4',
  // 鬼剑士通用主动
  uppercut: 'sb_uppercut',
  backstep: 'sb_backstep',
  triple: 'sb_triple',
  // 鬼泣核心主动
  ghostSlash: 'sb_ghost_slash',
  moonlight: 'sb_moonlight',
  kazan: 'sb_kazan',
  bremen: 'sb_bremen',
  saya: 'sb_saya',
  rasa: 'sb_rasa',
  ghostFlash: 'sb_ghost_flash',
  tombstone: 'sb_tombstone',
  kalla: 'sb_kalla',
  zig: 'sb_zig',
  // 页外 / 手搓技能
  keiGa: 'sb_kei_ga',
  blache: 'sb_blache',
  ghostWhip: 'sb_ghost_whip',
  // 被动
  darkMoon: 'sb_dark_moon',
  fear: 'sb_fear',
  ghostCommand: 'sb_ghost_command',
  clothMastery: 'sb_cloth_mastery',
} as const;

export const SB_BUFF = {
  /** 残影之凯贾（鬼影步：减伤 + 移速 + 解锁鬼影闪） */
  keiGa: 'sb_kei_ga',
  /** 冥炎之卡洛（30s 黑炎变身：普攻/前冲附带黑炎剑气波） */
  kalla: 'sb_kalla',
  /** 刀魂之卡赞红阵增益（智力/力量 +180） */
  kazan: 'sb_kazan',
  /** 侵蚀之普戾蒙绿阵减益（魔防降低 18%） */
  bremen: 'sb_bremen_debuff',
  /** 冰霜之萨亚冰冻 */
  freeze: 'sb_freeze',
  /** 瘟疫之罗刹 / 墓碑诅咒与减速 */
  curse: 'sb_curse',
  /** 冥炎之卡洛黑炎灼烧 DOT */
  blackFlame: 'sb_black_flame',
  /** 恐慌光环（暗抗/魔防削弱标记） */
  fear: 'sb_fear_aura',
} as const;

/**
 * 规则层与表现层 1:1 同源几何/数值常数。
 */
export const SOUL_BENDER_NUMBERS = Object.freeze({
  /** 鬼阵通用 */
  kazan: {
    radius: 220,
    depthRatio: 0.44,
    durationTicks: 20 * S,
    intAdd: 180,
    strAdd: 180,
  },
  bremen: {
    radius: 230,
    depthRatio: 0.44,
    durationTicks: 20 * S,
    pulseIntervalTicks: 20,
    mdefShredRatio: 0.18,
  },
  saya: {
    radius: 220,
    depthRatio: 0.44,
    durationTicks: 10 * S,
    pulses: 10,
    intervalTicks: 60,
    pulseFlat: 2.6,
    freezeChance: 0.6,
  },
  rasa: {
    radius: 225,
    depthRatio: 0.44,
    durationTicks: 12 * S,
    pulses: 12,
    intervalTicks: 60,
    pulseFlat: 2.0,
  },
  ghostSlash: {
    reach: 185,
    depth: 105,
    slashFlat: 19.5,
    keigaDriveBonusPct: 25,
  },
  moonlight: {
    reach: 165,
    depth: 96,
    hit1Flat: 9.0,
    hit2Flat: 11.5,
  },
  ghostWhip: {
    reach: 300,
    depth: 110,
    whipFlat: 17.0,
    pullDistance: 120,
  },
  ghostFlash: {
    dashDistance: 380,
    reach: 420,
    depth: 160,
    holdTicks: 48,
    detonateDelayTicks: 26,
    flashFlat: 42.0,
  },
  tombstone: {
    radius: 210,
    depthRatio: 0.46,
    centerOffset: 150,
    pulses: 8,
    intervalTicks: 18,
    hitFlat: 5.2,
  },
  kalla: {
    durationTicks: 30 * S,
    waveRange: 440,
    waveDepth: 110,
    waveFlat: 6.5,
    finisherReach: 280,
    finisherDepth: 150,
    finisherFlat: 35.0,
  },
  blache: {
    swampRadius: 270,
    depthRatio: 0.44,
    swampTicks: 72,
    swampPulses: 4,
    swampPulseInterval: 18,
    swampPulseFlat: 6.2,
    devourFlat: 43.0,
    perCircleBonusPct: 12,
  },
  zig: {
    radius: 340,
    depthRatio: 0.44,
    durationTicks: 150,
    pulses: 4,
    pulseIntervalTicks: 24,
    pulseFlat: 8.5,
    screamFlat: 56.0,
  },
  darkMoon: {
    shadowBonusPct: 10,
  },
  fear: {
    radius: 260,
    shadowBonusPct: 6,
  },
});

// ---------------------------------------------------------------------------
// 70 级面板 & 属性分层（与阿修罗同档 0 增幅毕业基准）
// ---------------------------------------------------------------------------

export const SOUL_BENDER_BASE_STATS: CharacterBaseStats = {
  hp: 960,
  mp: 560,
  strength: 45,
  intellect: 78,
  vitality: 52,
  spirit: 64,
};

export const SOUL_BENDER_SEED: CoreSeed = {
  str: SOUL_BENDER_BASE_STATS.strength,
  int: SOUL_BENDER_BASE_STATS.intellect,
  vit: SOUL_BENDER_BASE_STATS.vitality,
  spr: SOUL_BENDER_BASE_STATS.spirit,
  hp: SOUL_BENDER_BASE_STATS.hp,
  mp: SOUL_BENDER_BASE_STATS.mp,
};

export const SOUL_BENDER_PANEL70: GraduationTemplate = {
  id: 'soul-bender',
  name: '黑暗君主',
  level: 70,
  str: 860,
  int: 2300,
  vit: 430,
  spr: 620,
  hp: 16500,
  mp: 17000,
  weaponPhys: 540,
  weaponMag: 780,
  independent: 1420,
  ignoreAtk: 0,
  pcrit: 10,
  mcrit: 45,
  elStrong: { dark: 65, ice: 25 },
  aspd: 18,
  cast: 38,
  mspd: 14,
  weaponElement: 'dark',
  source: '鬼泣（黑暗君主）70 级 0 增幅毕业模板',
};

const BASE_SB_BLOCK: StatBlock = graduationBlock(SOUL_BENDER_SEED, SOUL_BENDER_PANEL70);

/** 鬼泣布甲专精常驻层（INT +60，施放 +20，魔暴 +10） */
export const SOUL_BENDER_PASSIVE_LAYER: StatLayer = defineLayer({
  int: 60,
  cast: 20,
  mcrit: 10,
  evade: 12,
});

export function soulBenderPassiveLayer(): StatLayer {
  return SOUL_BENDER_PASSIVE_LAYER;
}

export const SOUL_BENDER_BLOCK: StatBlock = withLayer(
  BASE_SB_BLOCK,
  'buff',
  addLayers(BASE_SB_BLOCK.buff, SOUL_BENDER_PASSIVE_LAYER),
);

// ---------------------------------------------------------------------------
// Buff 定义表
// ---------------------------------------------------------------------------

export const SOUL_BENDER_BUFFS: readonly BuffDef[] = [
  {
    id: SB_BUFF.keiGa,
    name: '残影之凯贾',
    durationTicks: 0,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: { defensePct: 22, speedPct: 12, damagePct: 10 },
    source: '鬼影步（减伤 22%、移速 +12%、鬼斩/鬼影闪解锁与强化）',
  },
  {
    id: SB_BUFF.kalla,
    name: '冥炎之卡洛',
    durationTicks: SOUL_BENDER_NUMBERS.kalla.durationTicks,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: { damagePct: 15, speedPct: 10, critAdd: 10 },
    source: '召唤卡洛黑炎缠身 30s：普攻/前冲释放黑炎剑气波，再按释放冥炎剑终结',
  },
  {
    id: SB_BUFF.kazan,
    name: '刀魂之卡赞',
    durationTicks: 40,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: {},
    source: '卡赞红阵光环：智力/力量 +180',
  },
  {
    id: SB_BUFF.bremen,
    name: '侵蚀之普戾蒙',
    durationTicks: 60,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: {},
    source: '普戾蒙绿阵侵蚀：魔法防御力降低 18%',
  },
  {
    id: SB_BUFF.freeze,
    name: '萨亚冰冻',
    durationTicks: Math.round(2.0 * S),
    maxStacks: 1,
    stackMode: 'refresh',
    effects: { stun: true },
    source: '冰霜之萨亚附加冰冻定身 2.0s',
  },
  {
    id: SB_BUFF.curse,
    name: '罗刹瘟疫',
    durationTicks: 4 * S,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: { speedPct: -35 },
    dotIntervalTicks: 60,
    dotDamage: 12,
    source: '瘟疫之罗刹 / 死亡墓碑附加诅咒减速与暗蚀 DOT',
  },
  {
    id: SB_BUFF.blackFlame,
    name: '冥炎灼烧',
    durationTicks: 4 * S,
    maxStacks: 3,
    stackMode: 'stack',
    effects: {},
    dotIntervalTicks: 45,
    dotDamage: 16,
    source: '冥炎之卡洛黑炎剑气附加暗属性黑炎灼烧',
  },
  {
    id: SB_BUFF.fear,
    name: '恐慌侵蚀',
    durationTicks: 60,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: {},
    source: '恐慌被动光环：附近敌人受暗属性伤害 +6%',
  },
];

// ---------------------------------------------------------------------------
// 技能定义表
// ---------------------------------------------------------------------------

export const SOUL_BENDER_SKILLS: readonly SkillDef[] = [
  // —— 普攻四段（鬼剑四连斩） ——
  {
    id: SB.basic1,
    name: '鬼影斩·一式',
    type: 'melee',
    scaleWithAspd: true,
    frame: { startup: 4, active: 3, recovery: 11, cancelFrom: 4, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    dash: { distance: 10, frames: 4 },
    hit: { damageFlat: 2.6, damageType: 'fixed', fixedScale: 'int', element: 'dark', hitstopTicks: 2, hitstunTicks: 14, knockbackDistance: 8 },
    range: { reach: 80, depth: 56, z0: 0, z1: 72 },
    comboNext: SB.basic2,
    airOk: true,
    source: '鬼泣普攻一段',
  },
  {
    id: SB.basic2,
    name: '鬼影斩·二式',
    type: 'melee',
    scaleWithAspd: true,
    frame: { startup: 4, active: 3, recovery: 11, cancelFrom: 4, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    dash: { distance: 12, frames: 4 },
    hit: { damageFlat: 2.9, damageType: 'fixed', fixedScale: 'int', element: 'dark', hitstopTicks: 2, hitstunTicks: 14, knockbackDistance: 10 },
    range: { reach: 84, depth: 58, z0: 0, z1: 72 },
    comboNext: SB.basic3,
    airOk: true,
    source: '鬼泣普攻二段',
  },
  {
    id: SB.basic3,
    name: '鬼影斩·三式',
    type: 'melee',
    scaleWithAspd: true,
    frame: { startup: 4, active: 3, recovery: 11, cancelFrom: 4, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    dash: { distance: 14, frames: 4 },
    hit: { damageFlat: 3.3, damageType: 'fixed', fixedScale: 'int', element: 'dark', hitstopTicks: 2, hitstunTicks: 15, knockbackDistance: 14 },
    range: { reach: 90, depth: 60, z0: 0, z1: 76 },
    comboNext: SB.basic4,
    airOk: true,
    source: '鬼泣普攻三段',
  },
  {
    id: SB.basic4,
    name: '鬼影斩·四式',
    type: 'melee',
    scaleWithAspd: true,
    frame: { startup: 5, active: 4, recovery: 13, cancelFrom: 9, cancelInto: ['skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    dash: { distance: 16, frames: 5 },
    hit: { damageFlat: 4.5, damageType: 'fixed', fixedScale: 'int', element: 'dark', hitstopTicks: 4, hitstunTicks: 18, knockbackDistance: 42, launchHeight: 38 },
    range: { reach: 102, depth: 64, z0: 0, z1: 78 },
    airOk: true,
    source: '鬼泣普攻四段（收招重斩浮空击退）',
  },

  // —— 鬼剑士通用主动 ——
  {
    id: SB.uppercut,
    name: '上挑',
    type: 'melee',
    frame: { startup: 4, active: 4, recovery: 10, cancelFrom: 8, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 2 * S,
    mpCost: 10,
    superArmorTicks: 8,
    hit: { damageFlat: 6.5, damageType: 'fixed', fixedScale: 'int', element: 'dark', hitstopTicks: 3, hitstunTicks: 20, launchHeight: 68, knockbackDistance: 16 },
    range: { reach: 86, depth: 60, z0: 0, z1: 88 },
    source: '鬼剑士通用上挑（Z 键，起手霸体浮空）',
  },
  {
    id: SB.backstep,
    name: '后跳',
    type: 'dash',
    frame: { startup: 2, active: 21, recovery: 9, cancelFrom: 25, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    dash: { distance: -90, frames: 22, hopTicks: 23 },
    invulnerableTicks: 16,
    source: '全职业通用后跳',
  },
  {
    id: SB.triple,
    name: '三段斩',
    type: 'dash',
    frame: { startup: 3, active: 8, recovery: 8, cancelFrom: 8, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 5 * S,
    mpCost: 22,
    dash: { distance: 110, frames: 8 },
    hit: { damageFlat: 5.5, damageType: 'fixed', fixedScale: 'int', element: 'dark', hitstopTicks: 2, hitstunTicks: 16, knockbackDistance: 18 },
    range: { reach: 98, depth: 62, z0: 0, z1: 76 },
    source: '三段斩（3 段突进斩击）',
  },

  // —— 鬼泣核心技能 ——
  {
    id: SB.ghostSlash,
    name: '鬼斩',
    type: 'melee',
    frame: { startup: 6, active: 5, recovery: 12, cancelFrom: 11, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 4 * S,
    mpCost: 28,
    superArmorTicks: 12,
    hit: {
      damageFlat: SOUL_BENDER_NUMBERS.ghostSlash.slashFlat,
      damageType: 'fixed',
      fixedScale: 'int',
      element: 'dark',
      hitstopTicks: 4,
      hitstunTicks: 22,
      knockbackDistance: 46,
      launchHeight: 28,
      knockdownTicks: 34,
    },
    range: { reach: SOUL_BENDER_NUMBERS.ghostSlash.reach, depth: SOUL_BENDER_NUMBERS.ghostSlash.depth, z0: 0, z1: 110 },
    source: '鬼斩（噬灵鬼斩：挥出大型暗紫鬼气月牙斩，凯贾状态下伤害 +25%）',
  },
  {
    id: SB.moonlight,
    name: '月光斩',
    type: 'multi',
    frame: { startup: 5, active: 10, recovery: 10, hits: 2, hitInterval: 5, cancelFrom: 13, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 5 * S,
    mpCost: 34,
    dash: { distance: 26, frames: 10 },
    hit: {
      damageFlat: SOUL_BENDER_NUMBERS.moonlight.hit1Flat,
      damageType: 'fixed',
      fixedScale: 'int',
      element: 'dark',
      hitstopTicks: 3,
      hitstunTicks: 20,
      knockbackDistance: 22,
      launchHeight: 42,
    },
    range: { reach: SOUL_BENDER_NUMBERS.moonlight.reach, depth: SOUL_BENDER_NUMBERS.moonlight.depth, z0: 0, z1: 110 },
    source: '月光斩（满月斩：上挑+斜劈两段银紫月弧斩击）',
  },
  {
    id: SB.kazan,
    name: '刀魂之卡赞',
    type: 'area',
    frame: { startup: 8, active: 4, recovery: 10, cancelFrom: 12, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 16 * S,
    mpCost: 48,
    area: { radius: SOUL_BENDER_NUMBERS.kazan.radius, ticks: 12, hitInterval: 12, depthRatio: SOUL_BENDER_NUMBERS.kazan.depthRatio },
    source: '刀魂之卡赞（红阵：持续 20s 绯红鬼阵，阵内智力/力量 +180）',
  },
  {
    id: SB.bremen,
    name: '侵蚀之普戾蒙',
    type: 'area',
    frame: { startup: 8, active: 4, recovery: 10, cancelFrom: 12, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 16 * S,
    mpCost: 54,
    area: { radius: SOUL_BENDER_NUMBERS.bremen.radius, ticks: 12, hitInterval: 12, depthRatio: SOUL_BENDER_NUMBERS.bremen.depthRatio },
    source: '侵蚀之普戾蒙（绿阵：持续 20s 青绿鬼阵，削减阵内敌人 18% 魔防）',
  },
  {
    id: SB.saya,
    name: '冰霜之萨亚',
    type: 'area',
    frame: { startup: 9, active: 4, recovery: 11, cancelFrom: 13, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 14 * S,
    mpCost: 68,
    hit: {
      damageFlat: SOUL_BENDER_NUMBERS.saya.pulseFlat,
      damageType: 'fixed',
      fixedScale: 'int',
      element: 'ice',
      hitstopTicks: 1,
      hitstunTicks: 14,
      knockbackDistance: 4,
      debuffId: SB_BUFF.freeze,
    },
    range: { reach: SOUL_BENDER_NUMBERS.saya.radius * 2, depth: Math.round(SOUL_BENDER_NUMBERS.saya.radius * 2 * SOUL_BENDER_NUMBERS.saya.depthRatio), z0: 0, z1: 120 },
    source: '冰霜之萨亚（冰阵：持续 10s 寒霜领域，每 1s 造成冰伤并附加冰冻）',
  },
  {
    id: SB.rasa,
    name: '瘟疫之罗刹',
    type: 'area',
    frame: { startup: 9, active: 4, recovery: 11, cancelFrom: 13, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 16 * S,
    mpCost: 72,
    hit: {
      damageFlat: SOUL_BENDER_NUMBERS.rasa.pulseFlat,
      damageType: 'fixed',
      fixedScale: 'int',
      element: 'dark',
      hitstopTicks: 1,
      hitstunTicks: 12,
      knockbackDistance: 2,
      debuffId: SB_BUFF.curse,
    },
    range: { reach: SOUL_BENDER_NUMBERS.rasa.radius * 2, depth: Math.round(SOUL_BENDER_NUMBERS.rasa.radius * 2 * SOUL_BENDER_NUMBERS.rasa.depthRatio), z0: 0, z1: 120 },
    source: '瘟疫之罗刹（紫阵：持续 12s 疫病领域，减速诅咒与持续暗伤）',
  },
  {
    id: SB.ghostFlash,
    name: '鬼影闪',
    type: 'dash',
    frame: { startup: 4, active: 10, recovery: 12, cancelFrom: 16, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 18 * S,
    mpCost: 85,
    superArmorTicks: 24,
    invulnerableTicks: 22,
    hit: {
      damageFlat: SOUL_BENDER_NUMBERS.ghostFlash.flashFlat,
      damageType: 'fixed',
      fixedScale: 'int',
      element: 'dark',
      hitstopTicks: 5,
      hitstunTicks: 32,
      knockbackDistance: 12,
      superArmorBreak: 120,
    },
    range: { reach: SOUL_BENDER_NUMBERS.ghostFlash.reach, depth: SOUL_BENDER_NUMBERS.ghostFlash.depth, z0: 0, z1: 140 },
    source: '鬼影闪（高速穿梭一闪定身敌人，延迟后爆裂暗紫剑气）',
  },
  {
    id: SB.tombstone,
    name: '死亡墓碑',
    type: 'area',
    frame: { startup: 8, active: 6, recovery: 12, cancelFrom: 14, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 18 * S,
    mpCost: 92,
    superArmorTicks: 22,
    hit: {
      damageFlat: SOUL_BENDER_NUMBERS.tombstone.hitFlat,
      damageType: 'fixed',
      fixedScale: 'int',
      element: 'dark',
      hitstopTicks: 2,
      hitstunTicks: 16,
      knockbackDistance: 8,
      debuffId: SB_BUFF.curse,
    },
    range: { reach: SOUL_BENDER_NUMBERS.tombstone.radius * 2, depth: Math.round(SOUL_BENDER_NUMBERS.tombstone.radius * 2 * SOUL_BENDER_NUMBERS.tombstone.depthRatio), z0: 0, z1: 180 },
    source: '死亡墓碑（前方持续坠落 8 轮暗影墓碑轰击并附加诅咒）',
  },
  {
    id: SB.kalla,
    name: '冥炎之卡洛',
    type: 'buff',
    frame: { startup: 8, active: 4, recovery: 10, cancelFrom: 12, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 35 * S,
    mpCost: 120,
    selfBuffId: SB_BUFF.kalla,
    superArmorTicks: 20,
    hit: {
      damageFlat: SOUL_BENDER_NUMBERS.kalla.finisherFlat,
      damageType: 'fixed',
      fixedScale: 'int',
      element: 'dark',
      hitstopTicks: 5,
      hitstunTicks: 26,
      knockbackDistance: 36,
      launchHeight: 45,
      superArmorBreak: 140,
      debuffId: SB_BUFF.blackFlame,
    },
    range: { reach: SOUL_BENDER_NUMBERS.kalla.finisherReach, depth: SOUL_BENDER_NUMBERS.kalla.finisherDepth, z0: 0, z1: 150 },
    source: '冥炎之卡洛（30s 黑炎变身，普攻释放黑炎剑气波；再按释放终结「冥炎剑」）',
  },
  {
    id: SB.zig,
    name: '降临：吉格',
    type: 'area',
    frame: { startup: 12, active: 8, recovery: 16, cancelFrom: 20, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 60 * S,
    mpCost: 220,
    superArmorTicks: 60,
    invulnerableTicks: 36,
    hit: {
      damageFlat: SOUL_BENDER_NUMBERS.zig.screamFlat,
      damageType: 'fixed',
      fixedScale: 'int',
      element: 'dark',
      hitstopTicks: 6,
      hitstunTicks: 32,
      knockbackDistance: 40,
      launchHeight: 55,
      superArmorBreak: 200,
      debuffId: SB_BUFF.curse,
    },
    range: { reach: SOUL_BENDER_NUMBERS.zig.radius * 2, depth: Math.round(SOUL_BENDER_NUMBERS.zig.radius * 2 * SOUL_BENDER_NUMBERS.zig.depthRatio), z0: 0, z1: 240 },
    source: '二觉「降临：吉格」（召唤吉格降临，深渊震荡波 + 终结冥界咆哮全屏爆发）',
  },

  // —— 页外 / 手搓技能 ——
  {
    id: SB.keiGa,
    name: '残影之凯贾',
    type: 'buff',
    frame: { startup: 6, active: 4, recovery: 8, cancelFrom: 10, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 10 * S,
    mpCost: 45,
    selfBuffId: SB_BUFF.keiGa,
    toggleSelfBuff: true,
    source: '鬼影步（常驻/开关 Buff：减伤 +22%，移速 +12%，强化鬼斩与鬼影闪）',
  },
  {
    id: SB.blache,
    name: '第七鬼神：邪神之怖拉修',
    type: 'area',
    frame: { startup: 12, active: 8, recovery: 16, cancelFrom: 20, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 50 * S,
    mpCost: 180,
    superArmorTicks: 48,
    invulnerableTicks: 28,
    hit: {
      damageFlat: SOUL_BENDER_NUMBERS.blache.devourFlat,
      damageType: 'fixed',
      fixedScale: 'int',
      element: 'dark',
      hitstopTicks: 6,
      hitstunTicks: 30,
      knockbackDistance: 24,
      launchHeight: 64,
      superArmorBreak: 180,
      debuffId: SB_BUFF.curse,
    },
    range: { reach: SOUL_BENDER_NUMBERS.blache.swampRadius * 2, depth: Math.round(SOUL_BENDER_NUMBERS.blache.swampRadius * 2 * SOUL_BENDER_NUMBERS.blache.depthRatio), z0: 0, z1: 240 },
    source: '一觉「第七鬼神：邪神之怖拉修」（深渊沼泽聚怪并吞噬鬼阵增伤，怖拉修巨颚咬碎）',
  },
  {
    id: SB.ghostWhip,
    name: '鬼影鞭',
    type: 'melee',
    frame: { startup: 6, active: 5, recovery: 10, cancelFrom: 11, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 7 * S,
    mpCost: 38,
    hit: {
      damageFlat: SOUL_BENDER_NUMBERS.ghostWhip.whipFlat,
      damageType: 'fixed',
      fixedScale: 'int',
      element: 'dark',
      hitstopTicks: 3,
      hitstunTicks: 20,
      knockbackDistance: -80,
    },
    range: { reach: SOUL_BENDER_NUMBERS.ghostWhip.reach, depth: SOUL_BENDER_NUMBERS.ghostWhip.depth, z0: 0, z1: 110 },
    source: '鬼影鞭（挥出暗影鬼鞭将前方敌人拉向身前）',
  },
];

export const SOUL_BENDER_PASSIVES = [
  { id: SB.darkMoon, name: '暗月降临', source: '暗属性伤害 +10%，全鬼神技能暗属性强化' },
  { id: SB.fear, name: '恐慌', source: '周围敌人暗属性抗性削弱（暗伤 +6%）' },
  { id: SB.ghostCommand, name: '鬼神诏令', source: '二觉被动：强化鬼阵与吉格共鸣' },
  { id: SB.clothMastery, name: '布甲专精', source: '智力 +60、施放速度 +20%、魔暴 +10%' },
] as const;

function slotPage(...rest: readonly (string | null)[]): SkillSlots {
  if (rest.length !== SLOT_COUNT) throw new Error(`soul-bender: 技能栏应为 ${SLOT_COUNT} 格，实际 ${rest.length}`);
  if (rest[0] !== SB.basic1) throw new Error('soul-bender: 技能栏第 0 格必须是普通攻击');
  return rest;
}

export const SOUL_BENDER_BASIC = SB.basic1;

/**
 * 14 格默认技能栏：
 * 0(X) 普攻4段 | 1(A) 鬼斩 | 2(S) 后跳 | 3(D) 月光斩 | 4(F) 卡赞(红阵) | 5(G) 普戾蒙(绿阵) | 6(H) 萨亚(冰阵)
 * 7(Q) 三段斩 | 8(W) 罗刹(紫阵) | 9(E) 鬼影闪 | 10(R) 死亡墓碑 | 11(T) 冥炎之卡洛 | 12(Y) 二觉降临吉格 | 13(Z) 上挑
 */
export const SOUL_BENDER_SLOTS: SkillSlots = slotPage(
  SB.basic1,
  SB.ghostSlash,
  SB.backstep,
  SB.moonlight,
  SB.kazan,
  SB.bremen,
  SB.saya,
  SB.triple,
  SB.rasa,
  SB.ghostFlash,
  SB.tombstone,
  SB.kalla,
  SB.zig,
  SB.uppercut,
);

/** 不占快捷栏、通过手搓 / 常驻 / K 窗口使用的技能 */
export const SOUL_BENDER_OFF_PAGE_SKILL_IDS: readonly string[] = [
  SB.keiGa,
  SB.blache,
  SB.ghostWhip,
];

export const SOUL_BENDER_SKILL_IDS: readonly string[] = [
  SB.basic1,
  SB.basic2,
  SB.basic3,
  SB.basic4,
  SB.uppercut,
  SB.backstep,
  SB.triple,
  SB.ghostSlash,
  SB.moonlight,
  SB.kazan,
  SB.bremen,
  SB.saya,
  SB.rasa,
  SB.ghostFlash,
  SB.tombstone,
  SB.kalla,
  SB.zig,
  SB.keiGa,
  SB.blache,
  SB.ghostWhip,
  ...SOUL_BENDER_PASSIVES.map((p) => p.id),
];

export interface SoulBenderDef extends Omit<CharacterDef, 'id' | 'stub' | 'baseStats'> {
  readonly id: 'soul-bender';
  readonly stub: false;
  readonly baseStats: CharacterBaseStats;
  readonly panel70: GraduationTemplate;
  readonly passiveIds: readonly string[];
}

export const SOUL_BENDER: SoulBenderDef = {
  id: 'soul-bender',
  name: '鬼泣',
  title: '鬼剑士（鬼泣）',
  awakening1Name: '弑魂',
  awakening2Name: '黑暗君主',
  weapons: ['太刀', '短剑', '钝器', '巨剑', '光剑'],
  armorType: '布甲',
  greybox: { body: 0x7b4dff, dark: 0x1e1338, accent: 0xc896ff },
  baseStats: SOUL_BENDER_BASE_STATS,
  skillIds: SOUL_BENDER_SKILL_IDS,
  stub: false,
  panel70: SOUL_BENDER_PANEL70,
  passiveIds: SOUL_BENDER_PASSIVES.map((p) => p.id),
  notes: '暗属性魔法鬼阵控场与爆发职业（卡赞/普戾蒙/萨亚/罗刹四阵持续域 + 残影之凯贾鬼影闪 + 死亡墓碑 + 冥炎之卡洛 + 第七鬼神怖拉修 + 降临吉格）。',
};

export const SOUL_BENDER_TRAINING = {
  name: '鬼泣（黑暗君主·训练场）',
  slots: SOUL_BENDER_SLOTS,
  stats: entityStatsFromBlock(SOUL_BENDER_BLOCK),
} as const;
