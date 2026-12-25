/**
 * 剑影（夜刀神 → 夜见罗刹）· 角色数据表（Pure TS Data）。
 *
 * 定位：鬼剑士第五转职，物理百分比太刀高速刺客 / 双魂共鸣双线协同输出（主力量、皮甲、全技能由二觉/被动自带暗属性）。
 *
 * 核心机制：
 * - 鬼步（gb_guibu）：高速瞬步位移斩，施放后获得短暂「鬼步」霸体/增伤态，可立即取消接任意剑术/共鸣技能；
 * - 幻鬼系（幻鬼：连斩 / 幻鬼：回天 / 幻鬼：大回天）：独立脱手召唤幻鬼在目标区域持续斩击，本体零僵直自由行动；
 * - 共鸣系（共鸣：离魂一闪 / 共鸣：聚渊）：若场上存在活跃幻鬼，本体瞬移至幻鬼位置并肩夹击（无幻鬼时在前方召唤幻鬼后联动）；
 * - 冥灵断魂斩（gb_mingling）：拔刀突刺 + 多重残影十字斩爆；
 * - 一觉「鬼神：魂灭闪」（gb_yadaoshen）：召唤夜刀神幻鬼结界，5 段高速交错瞬斩 + 终结魂灭闪；
 * - 二觉「幽冥：裂魂乱舞」（gb_liehun）：夜见罗刹降临，6 段全屏幽冥裂魂乱舞 + 终结断魂斩爆。
 *
 * 数值定标：70 级 0 增幅毕业面板（STR 1850 / 物攻 720 / 暗强 60 / 无暴击）打 70 级 20,000 防 Boss（HP 10,000），
 * 全套核心输出 ≈ 4,000 伤害（40.0% ± 2%）。
 *
 * 本文件纯数据：不得 import Phaser，也不得访问浏览器 API（src/sim/purity.test.ts 守护）。
 */

import { SLOT_COUNT, type SkillDef, type SkillSlots } from '../../sim/combat/skills';
import type { BuffDef } from '../../sim/core/buffs';
import { graduationBlock, type CoreSeed, type GraduationTemplate } from '../../sim/stats/growth';
import { entityStatsFromBlock } from '../../sim/stats/panel';
import type { CharacterBaseStats, CharacterDef } from './index';

const S = 60;

/** 端游逻辑视野宽度（960px） */
export const GHOSTBLADE_SCREEN_W = 960;
/** 全 Y 轴纵深判定宽度 */
export const GHOSTBLADE_FULL_Y_DEPTH = 460;
/** 人物 1 个身位宽度（px） */
export const GHOSTBLADE_BODY_STEP = 60;

/** Boss 10,000 HP 40% 定标系数：将 DNF 原版百分比映射至本作 10,000 血 Boss 40%（≈ 4,000 伤）基准 */
export const GB_BOSS_SCALE = 0.0095;

export function gbPct(dnfPercent: number): number {
  return Math.round(dnfPercent * GB_BOSS_SCALE * 10000) / 10000;
}

export const GB = {
  // 普攻四段
  basic1: 'gb_basic_1',
  basic2: 'gb_basic_2',
  basic3: 'gb_basic_3',
  basic4: 'gb_basic_4',
  // 鬼剑士通用
  uppercut: 'gb_uppercut',
  backstep: 'gb_backstep',
  // 剑影核心位移 & 本体剑术
  guibu: 'gb_guibu',
  lianzhuan: 'gb_lianzhuan',
  shuangren: 'gb_shuangren',
  hunpo: 'gb_hunpo',
  mingling: 'gb_mingling',
  // 幻鬼系（独立脱手）
  huanguiLianzhan: 'gb_huangui_lianzhan',
  huanguiHuitian: 'gb_huangui_huitian',
  huanguiDahuitian: 'gb_huangui_dahuitian',
  // 共鸣系（瞬移联动）
  gongmingLihun: 'gb_gongming_lihun',
  gongmingJuyuan: 'gb_gongming_juyuan',
  // 一觉 & 二觉
  yadaoshen: 'gb_yadaoshen',
  liehun: 'gb_liehun',
  // 常驻 Buff / 被动
  shuanghun: 'gb_shuanghun',
  katanaMastery: 'gb_katana_mastery',
  blueblooded: 'gb_blueblooded',
  leatherMastery: 'gb_leather_mastery',
  yakshaPassive: 'gb_yaksha_passive',
  peerlessPassive: 'gb_peerless_passive',
  physcrit: 'gb_physcrit',
} as const;

export const GB_BUFF = {
  /** 双魂共鸣（进图常驻 Buff：物暴 +15%、技攻 +12%、移速/攻速 +8%） */
  shuanghun: 'gb_shuanghun',
  /** 鬼步瞬移残影态（施放鬼步后 2.5s 霸体护体 + 技攻 +8%） */
  guibu: 'gb_guibu_state',
  /** 幽冥剑伤（流血/暗蚀 debuff） */
  bleed: 'gb_bleed',
  /** 夜刀神一觉无敌霸体态 */
  yadaoshen: 'gb_yadaoshen_state',
  /** 夜见罗刹二觉无敌霸体态 */
  liehun: 'gb_liehun_state',
} as const;

/**
 * 规则层与表现层 1:1 同源几何/节奏常数。
 */
export const GHOSTBLADE_NUMBERS = Object.freeze({
  guibu: {
    distance: 220,
    frames: 12,
    buffTicks: Math.round(2.5 * S),
    reach: 240,
    depth: 100,
    dmgPct: gbPct(420),
  },
  lianzhuan: {
    reach: 165,
    depth: 96,
    hits: 2,
    hit1Pct: gbPct(250),
    hit2Pct: gbPct(310),
  },
  shuangren: {
    distance: 140,
    frames: 14,
    reach: 190,
    depth: 104,
    hits: 2,
    hitPct: gbPct(340),
  },
  hunpo: {
    reach: 280,
    depth: 130,
    hits: 3,
    scheduleTicks: [5, 11, 18] as readonly number[],
    hit1Pct: gbPct(240),
    hit2Pct: gbPct(290),
    hit3Pct: gbPct(390),
    totalTicks: 24,
  },
  huanguiLianzhan: {
    spawnOffset: 150,
    reach: 190,
    depth: 120,
    hits: 4,
    scheduleTicks: [6, 16, 26, 36] as readonly number[],
    durationTicks: 46,
    hitPct: gbPct(180),
  },
  huanguiHuitian: {
    spawnOffset: 180,
    radius: 175,
    depthRatio: 0.68,
    hits: 6,
    scheduleTicks: [6, 16, 26, 36, 46, 56] as readonly number[],
    durationTicks: 66,
    hitPct: gbPct(145),
    pullPerTick: 10,
  },
  huanguiDahuitian: {
    spawnOffset: 210,
    radius: 235,
    depthRatio: 0.72,
    hits: 4,
    scheduleTicks: [8, 22, 36, 52] as readonly number[],
    durationTicks: 64,
    slashPct: gbPct(240),
    finishPct: gbPct(360),
    pullPerTick: 14,
  },
  gongmingLihun: {
    fallbackOffset: 200,
    reach: 420,
    depth: 150,
    hits: 2,
    scheduleTicks: [4, 12] as readonly number[],
    totalTicks: 20,
    hit1Pct: gbPct(400),
    hit2Pct: gbPct(560),
  },
  gongmingJuyuan: {
    fallbackOffset: 190,
    radius: 220,
    depthRatio: 0.7,
    hits: 5,
    scheduleTicks: [5, 11, 17, 23, 34] as readonly number[],
    totalTicks: 42,
    tickPct: gbPct(165),
    finishPct: gbPct(480),
    pullPerTick: 18,
  },
  mingling: {
    dashDistance: 200,
    reach: 280,
    depth: 140,
    hits: 4,
    scheduleTicks: [6, 14, 22, 34] as readonly number[],
    totalTicks: 42,
    slashPct: gbPct(240),
    finishPct: gbPct(560),
  },
  yadaoshen: {
    radius: 300,
    depthRatio: 0.74,
    hits: 6,
    scheduleTicks: [10, 22, 34, 46, 58, 76] as readonly number[],
    totalTicks: 90,
    slashPct: gbPct(200),
    finishPct: gbPct(520),
  },
  liehun: {
    radius: 360,
    depthRatio: 0.78,
    hits: 7,
    scheduleTicks: [12, 24, 36, 48, 60, 74, 96] as readonly number[],
    totalTicks: 112,
    slashPct: gbPct(220),
    finishPct: gbPct(660),
  },
});

export const GHOSTBLADE_BASE_STATS: CharacterBaseStats = {
  hp: 1050,
  mp: 420,
  strength: 74,
  intellect: 40,
  vitality: 58,
  spirit: 44,
};

export const GHOSTBLADE_SEED: CoreSeed = {
  str: GHOSTBLADE_BASE_STATS.strength,
  int: GHOSTBLADE_BASE_STATS.intellect,
  vit: GHOSTBLADE_BASE_STATS.vitality,
  spr: GHOSTBLADE_BASE_STATS.spirit,
  hp: GHOSTBLADE_BASE_STATS.hp,
  mp: GHOSTBLADE_BASE_STATS.mp,
};

export const GHOSTBLADE_PANEL_TEMPLATE: GraduationTemplate = {
  id: 'swordmaster',
  name: '夜见罗刹',
  level: 70,
  str: 1850,
  int: 650,
  vit: 450,
  spr: 350,
  hp: 18000,
  mp: 9000,
  weaponPhys: 720,
  weaponMag: 540,
  independent: 1200,
  ignoreAtk: 0,
  pcrit: 50,
  mcrit: 10,
  elStrong: { dark: 60 },
  aspd: 30,
  cast: 10,
  mspd: 12,
  weaponElement: 'dark',
  source: '剑影 70 级 0 增幅毕业基准模板（※ 设计值）',
};

export const GHOSTBLADE_BLOCK = graduationBlock(GHOSTBLADE_SEED, GHOSTBLADE_PANEL_TEMPLATE);

export interface GhostbladePassiveMeta {
  readonly id: string;
  readonly name: string;
  readonly learnLv: number;
  readonly maxLv: number;
  readonly effect: string;
}

export const GHOSTBLADE_PASSIVES: readonly GhostbladePassiveMeta[] = [
  { id: GB.shuanghun, name: '双魂共鸣', learnLv: 15, maxLv: 20, effect: '进图常驻 Buff：物理暴击 +15%、技能攻击力 +12%、攻速/移速 +8%，强化幻鬼与本体协同' },
  { id: GB.katanaMastery, name: '剑影太刀精通', learnLv: 15, maxLv: 20, effect: '装备太刀时提升物理攻击力与命中率，普攻与鬼步斩击范围扩大' },
  { id: GB.blueblooded, name: '青血鬼剑士', learnLv: 20, maxLv: 20, effect: '鬼剑士与幻鬼融合之血，提升力量与物理暴击伤害' },
  { id: GB.leatherMastery, name: '剑影皮甲专精', learnLv: 18, maxLv: 1, effect: '皮甲精通：力量 +65、物理暴击 +8%、攻击速度 +10%' },
  { id: GB.yakshaPassive, name: '夜刀神之魂', learnLv: 48, maxLv: 13, effect: '一觉被动：共鸣系列命中附加幽冥剑伤并提升对异常/浮空目标伤害' },
  { id: GB.peerlessPassive, name: '夜见罗刹', learnLv: 75, maxLv: 1, effect: '二觉被动：全技能自带暗属性攻击，幻鬼存在期间本体技能伤害额外 +6%' },
  { id: GB.physcrit, name: '物理暴击', learnLv: 10, maxLv: 10, effect: '提高物理暴击率' },
];

export const GHOSTBLADE_BUFFS: readonly BuffDef[] = [
  {
    id: GB_BUFF.shuanghun,
    name: '双魂共鸣',
    durationTicks: 0,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: { critAdd: 15, damagePct: 12, speedPct: 8 },
    source: '剑影进图常驻核心 Buff：物理暴击 +15%、技攻 +12%、速度 +8%',
  },
  {
    id: GB_BUFF.guibu,
    name: '鬼步',
    durationTicks: GHOSTBLADE_NUMBERS.guibu.buffTicks,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: { damagePct: 8, speedPct: 15 },
    source: '施放鬼步后获得 2.5s 疾风霸体状态，技攻 +8%、速度 +15%',
  },
  {
    id: GB_BUFF.bleed,
    name: '幽冥剑伤',
    durationTicks: 4 * S,
    maxStacks: 3,
    stackMode: 'stack',
    effects: {},
    source: '剑影双刃/冥灵技能附加的幽冥暗蚀裂伤',
  },
  {
    id: GB_BUFF.yadaoshen,
    name: '鬼神：魂灭闪',
    durationTicks: GHOSTBLADE_NUMBERS.yadaoshen.totalTicks,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: { critAdd: 10 },
    source: '一觉释放期间无敌霸体保护',
  },
  {
    id: GB_BUFF.liehun,
    name: '幽冥：裂魂乱舞',
    durationTicks: GHOSTBLADE_NUMBERS.liehun.totalTicks,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: { critAdd: 15 },
    source: '二觉释放期间无敌霸体保护',
  },
];

export const GHOSTBLADE_SKILLS: readonly SkillDef[] = [
  // —— 普攻 4 段 ——
  {
    id: GB.basic1,
    name: '剑影·斩一式',
    type: 'melee',
    frame: { startup: 3, active: 3, recovery: 7, cancelFrom: 5, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    dash: { distance: 14, frames: 13 },
    scaleWithAspd: true,
    hit: { damagePercent: gbPct(120), damageType: 'physical', element: 'dark', hitstopTicks: 3, hitstunTicks: 14, knockbackDistance: 24 },
    range: { offset: -16, reach: 78, depth: 66, z0: 0, z1: 80 },
    comboNext: GB.basic2,
    airOk: true,
    source: '剑影太刀四段普攻一式',
  },
  {
    id: GB.basic2,
    name: '剑影·斩二式',
    type: 'melee',
    frame: { startup: 4, active: 3, recovery: 8, cancelFrom: 6, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    dash: { distance: 16, frames: 15 },
    scaleWithAspd: true,
    hit: { damagePercent: gbPct(120), damageType: 'physical', element: 'dark', hitstopTicks: 3, hitstunTicks: 14, knockbackDistance: 0 },
    range: { offset: -16, reach: 84, depth: 68, z0: 0, z1: 82 },
    comboNext: GB.basic3,
    airOk: true,
    source: '剑影太刀四段普攻二式',
  },
  {
    id: GB.basic3,
    name: '剑影·斩三式',
    type: 'melee',
    frame: { startup: 5, active: 4, recovery: 10, cancelFrom: 8, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    dash: { distance: 18, frames: 19 },
    scaleWithAspd: true,
    hit: { damagePercent: gbPct(150), damageType: 'physical', element: 'dark', hitstopTicks: 4, hitstunTicks: 18, knockbackDistance: 0 },
    range: { offset: -16, reach: 90, depth: 72, z0: 0, z1: 88 },
    comboNext: GB.basic4,
    airOk: true,
    source: '剑影太刀四段普攻三式',
  },
  {
    id: GB.basic4,
    name: '剑影·斩四式',
    type: 'melee',
    frame: { startup: 6, active: 4, recovery: 14, cancelFrom: 12, cancelInto: ['skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    dash: { distance: 22, frames: 24 },
    scaleWithAspd: true,
    hit: { damagePercent: gbPct(200), damageType: 'physical', element: 'dark', hitstopTicks: 5, hitstunTicks: 22, knockbackDistance: 36, launchHeight: 46, knockdownTicks: 40 },
    range: { offset: -12, reach: 98, depth: 76, z0: 0, z1: 96 },
    airOk: true,
    source: '剑影太刀四段普攻四式（挑飞）',
  },

  // —— 鬼剑士通用：上挑 / 后跳 ——
  {
    id: GB.uppercut,
    name: '上挑',
    type: 'melee',
    frame: { startup: 4, active: 4, recovery: 10, cancelFrom: 7, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 2 * S,
    mpCost: 10,
    superArmorTicks: 8,
    hit: { damagePercent: gbPct(140), damageType: 'physical', element: 'dark', hitstopTicks: 4, hitstunTicks: 20, launchHeight: 72, knockdownTicks: 42 },
    range: { offset: -10, reach: 78, depth: 68, z0: 0, z1: 96 },
    source: '鬼剑士通用上挑（Z 键）',
  },
  {
    id: GB.backstep,
    name: '后跳',
    type: 'dash',
    frame: { startup: 2, active: 21, recovery: 9, cancelFrom: 25, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    dash: { distance: -90, frames: 22, hopTicks: 23 },
    invulnerableTicks: 16,
    source: '鬼剑士通用后跳',
  },

  // —— 鬼步（核心位移斩，可瞬接技能） ——
  {
    id: GB.guibu,
    name: '鬼步',
    type: 'dash',
    frame: { startup: 2, active: 6, recovery: 4, cancelFrom: 6, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 4 * S,
    mpCost: 22,
    dash: { distance: GHOSTBLADE_NUMBERS.guibu.distance, frames: GHOSTBLADE_NUMBERS.guibu.frames },
    superArmorTicks: 14,
    invulnerableTicks: 10,
    selfBuffId: GB_BUFF.guibu,
    hit: { damagePercent: GHOSTBLADE_NUMBERS.guibu.dmgPct, damageType: 'physical', element: 'dark', hitstopTicks: 3, hitstunTicks: 18, knockbackDistance: 16 },
    range: { offset: -20, reach: GHOSTBLADE_NUMBERS.guibu.reach, depth: GHOSTBLADE_NUMBERS.guibu.depth, z0: 0, z1: 110 },
    source: '鬼步（Q）：高速瞬步斩击 220px，赋予 2.5s 鬼步态且可立即取消接任何技能',
  },

  // —— 剑影本体剑术 ——
  {
    id: GB.lianzhuan,
    name: '鬼连斩',
    type: 'multi',
    frame: { startup: 4, active: 3, recovery: 10, hits: 2, hitInterval: 6, cancelFrom: 10, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 5 * S,
    mpCost: 28,
    hit: { damagePercent: gbPct(280), damageType: 'physical', element: 'dark', hitstopTicks: 3, hitstunTicks: 18, knockbackDistance: 20 },
    range: { offset: -10, reach: GHOSTBLADE_NUMBERS.lianzhuan.reach, depth: GHOSTBLADE_NUMBERS.lianzhuan.depth, z0: 0, z1: 110 },
    source: '鬼连斩（A）：快速两段交叉幽冥斩',
  },
  {
    id: GB.shuangren,
    name: '双刃斩',
    type: 'dash',
    frame: { startup: 4, active: 4, recovery: 10, hits: 2, hitInterval: 6, cancelFrom: 11, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 7 * S,
    mpCost: 36,
    dash: { distance: GHOSTBLADE_NUMBERS.shuangren.distance, frames: GHOSTBLADE_NUMBERS.shuangren.frames },
    superArmorTicks: 14,
    hit: { damagePercent: GHOSTBLADE_NUMBERS.shuangren.hitPct, damageType: 'physical', element: 'dark', hitstopTicks: 4, hitstunTicks: 20, knockbackDistance: 24, debuffId: GB_BUFF.bleed },
    range: { offset: -20, reach: GHOSTBLADE_NUMBERS.shuangren.reach, depth: GHOSTBLADE_NUMBERS.shuangren.depth, z0: 0, z1: 120 },
    source: '双刃斩（D）：突进双刃交叉撕裂，附带幽冥剑伤',
  },
  {
    id: GB.hunpo,
    name: '魂破斩',
    type: 'area',
    frame: { startup: 6, active: 4, recovery: 14, cancelFrom: 14, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 10 * S,
    mpCost: 52,
    superArmorTicks: 20,
    hit: { damagePercent: GHOSTBLADE_NUMBERS.hunpo.hit2Pct, damageType: 'physical', element: 'dark', hitstopTicks: 4, hitstunTicks: 22, knockbackDistance: 36, launchHeight: 38, knockdownTicks: 40, debuffId: GB_BUFF.bleed },
    range: { reach: GHOSTBLADE_NUMBERS.hunpo.reach, depth: GHOSTBLADE_NUMBERS.hunpo.depth, z0: 0, z1: 140 },
    source: '魂破斩（F）：前方大范围 3 段幽冥剑气破空爆裂',
  },
  {
    id: GB.mingling,
    name: '冥灵断魂斩',
    type: 'area',
    frame: { startup: 6, active: 6, recovery: 16, cancelFrom: 22, cancelInto: ['skill', 'jump'] },
    cooldownTicks: 22 * S,
    mpCost: 95,
    superArmorTicks: 34,
    hit: { damagePercent: GHOSTBLADE_NUMBERS.mingling.finishPct, damageType: 'physical', element: 'dark', hitstopTicks: 6, hitstunTicks: 26, knockbackDistance: 30, launchHeight: 62, knockdownTicks: 45, superArmorBreak: 120, debuffId: GB_BUFF.bleed },
    range: { reach: GHOSTBLADE_NUMBERS.mingling.reach, depth: GHOSTBLADE_NUMBERS.mingling.depth, z0: 0, z1: 160 },
    source: '冥灵断魂斩（T）：高速突刺后多重残影十字斩爆',
  },

  // —— 幻鬼系（独立脱手） ——
  {
    id: GB.huanguiLianzhan,
    name: '幻鬼：连斩',
    type: 'area',
    frame: { startup: 3, active: 2, recovery: 6, cancelFrom: 5, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 8 * S,
    mpCost: 40,
    hit: { damagePercent: GHOSTBLADE_NUMBERS.huanguiLianzhan.hitPct, damageType: 'physical', element: 'dark', hitstopTicks: 1, hitstunTicks: 16, knockbackDistance: 8 },
    range: { reach: GHOSTBLADE_NUMBERS.huanguiLianzhan.reach, depth: GHOSTBLADE_NUMBERS.huanguiLianzhan.depth, z0: 0, z1: 130 },
    source: '幻鬼：连斩（W）：脱手召唤幻鬼打出 4 段高速连斩，本体零僵直',
  },
  {
    id: GB.huanguiHuitian,
    name: '幻鬼：回天',
    type: 'area',
    frame: { startup: 4, active: 2, recovery: 7, cancelFrom: 6, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 12 * S,
    mpCost: 58,
    hit: { damagePercent: GHOSTBLADE_NUMBERS.huanguiHuitian.hitPct, damageType: 'physical', element: 'dark', hitstopTicks: 1, hitstunTicks: 16, knockbackDistance: 0 },
    range: { reach: GHOSTBLADE_NUMBERS.huanguiHuitian.radius * 2, depth: Math.round(GHOSTBLADE_NUMBERS.huanguiHuitian.radius * 2 * GHOSTBLADE_NUMBERS.huanguiHuitian.depthRatio), z0: 0, z1: 140 },
    source: '幻鬼：回天（E）：脱手召唤幻鬼高速回旋大太刀 6 段聚怪切割',
  },
  {
    id: GB.huanguiDahuitian,
    name: '幻鬼：大回天',
    type: 'area',
    frame: { startup: 5, active: 2, recovery: 8, cancelFrom: 7, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 18 * S,
    mpCost: 78,
    hit: { damagePercent: GHOSTBLADE_NUMBERS.huanguiDahuitian.slashPct, damageType: 'physical', element: 'dark', hitstopTicks: 2, hitstunTicks: 20, knockbackDistance: 10, launchHeight: 36, knockdownTicks: 40 },
    range: { reach: GHOSTBLADE_NUMBERS.huanguiDahuitian.radius * 2, depth: Math.round(GHOSTBLADE_NUMBERS.huanguiDahuitian.radius * 2 * GHOSTBLADE_NUMBERS.huanguiDahuitian.depthRatio), z0: 0, z1: 160 },
    source: '幻鬼：大回天（R）：脱手召唤巨型幻鬼 4 段回旋巨斩 + 震地劈裂',
  },

  // —— 共鸣系（瞬移联动） ——
  {
    id: GB.gongmingLihun,
    name: '共鸣：离魂一闪',
    type: 'area',
    frame: { startup: 4, active: 4, recovery: 10, cancelFrom: 12, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 14 * S,
    mpCost: 66,
    superArmorTicks: 18,
    invulnerableTicks: 10,
    hit: { damagePercent: GHOSTBLADE_NUMBERS.gongmingLihun.hit2Pct, damageType: 'physical', element: 'dark', hitstopTicks: 5, hitstunTicks: 22, knockbackDistance: 24, superArmorBreak: 80, debuffId: GB_BUFF.bleed },
    range: { reach: GHOSTBLADE_NUMBERS.gongmingLihun.reach, depth: GHOSTBLADE_NUMBERS.gongmingLihun.depth, z0: 0, z1: 150 },
    source: '共鸣：离魂一闪（G）：瞬移至活跃幻鬼处并与幻鬼背靠背同步拔刀一闪',
  },
  {
    id: GB.gongmingJuyuan,
    name: '共鸣：聚渊',
    type: 'area',
    frame: { startup: 5, active: 4, recovery: 12, cancelFrom: 14, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 20 * S,
    mpCost: 84,
    superArmorTicks: 24,
    hit: { damagePercent: GHOSTBLADE_NUMBERS.gongmingJuyuan.finishPct, damageType: 'physical', element: 'dark', hitstopTicks: 5, hitstunTicks: 24, knockbackDistance: 12, launchHeight: 54, knockdownTicks: 44, superArmorBreak: 110, debuffId: GB_BUFF.bleed },
    range: { reach: GHOSTBLADE_NUMBERS.gongmingJuyuan.radius * 2, depth: Math.round(GHOSTBLADE_NUMBERS.gongmingJuyuan.radius * 2 * GHOSTBLADE_NUMBERS.gongmingJuyuan.depthRatio), z0: 0, z1: 160 },
    source: '共鸣：聚渊（H）：瞬移至幻鬼处展开幽冥剑渊聚怪，随后本体与幻鬼十字斩爆',
  },

  // —— 一觉 & 二觉 ——
  {
    id: GB.yadaoshen,
    name: '鬼神：魂灭闪',
    type: 'area',
    frame: { startup: 8, active: 4, recovery: 32, cancelFrom: 40, cancelInto: ['skill', 'jump'] },
    cooldownTicks: 50 * S,
    mpCost: 160,
    selfBuffId: GB_BUFF.yadaoshen,
    superArmorTicks: 88,
    invulnerableTicks: 88,
    hit: { damagePercent: GHOSTBLADE_NUMBERS.yadaoshen.finishPct, damageType: 'physical', element: 'dark', hitstopTicks: 7, hitstunTicks: 26, knockbackDistance: 28, launchHeight: 68, knockdownTicks: 46, superArmorBreak: 150, debuffId: GB_BUFF.bleed },
    range: { reach: GHOSTBLADE_NUMBERS.yadaoshen.radius * 2, depth: Math.round(GHOSTBLADE_NUMBERS.yadaoshen.radius * 2 * GHOSTBLADE_NUMBERS.yadaoshen.depthRatio), z0: 0, z1: 200 },
    source: '一觉「鬼神：魂灭闪」（Ctrl）：夜刀神幻鬼结界 6 段超高速交错瞬斩 + 终结魂灭闪',
  },
  {
    id: GB.liehun,
    name: '幽冥：裂魂乱舞',
    type: 'area',
    frame: { startup: 8, active: 4, recovery: 36, cancelFrom: 46, cancelInto: ['jump'] },
    cooldownTicks: 80 * S,
    mpCost: 220,
    selfBuffId: GB_BUFF.liehun,
    superArmorTicks: 112,
    invulnerableTicks: 112,
    hit: { damagePercent: GHOSTBLADE_NUMBERS.liehun.finishPct, damageType: 'physical', element: 'dark', hitstopTicks: 8, hitstunTicks: 28, knockbackDistance: 36, launchHeight: 86, knockdownTicks: 48, superArmorBreak: 180, debuffId: GB_BUFF.bleed },
    range: { reach: GHOSTBLADE_NUMBERS.liehun.radius * 2, depth: Math.round(GHOSTBLADE_NUMBERS.liehun.radius * 2 * GHOSTBLADE_NUMBERS.liehun.depthRatio), z0: 0, z1: 240 },
    source: '二觉「幽冥：裂魂乱舞」（Y）：夜见罗刹降临，7 段全屏幽冥乱舞 + 终结裂魂大斩爆',
  },
];

function slotPage(...rest: readonly (string | null)[]): SkillSlots {
  if (rest.length !== SLOT_COUNT) throw new Error(`ghostblade: 技能栏应为 ${SLOT_COUNT} 格，实际 ${rest.length}`);
  if (rest[0] !== GB.basic1) throw new Error('ghostblade: 技能栏第 0 格必须是普通攻击');
  return rest;
}

export const GHOSTBLADE_BASIC = GB.basic1;

/**
 * 14 格默认技能栏：
 * 0(X) 普攻 | 1(A) 鬼连斩 | 2(S) 后跳 | 3(D) 双刃斩 | 4(F) 魂破斩 | 5(G) 共鸣：离魂一闪 | 6(H) 共鸣：聚渊
 * 7(Q) 鬼步 | 8(W) 幻鬼：连斩 | 9(E) 幻鬼：回天 | 10(R) 幻鬼：大回天 | 11(T) 冥灵断魂斩 | 12(Y) 二觉 | 13(Ctrl) 一觉
 */
export const GHOSTBLADE_SLOTS: SkillSlots = slotPage(
  GB.basic1,
  GB.lianzhuan,
  GB.backstep,
  GB.shuangren,
  GB.hunpo,
  GB.gongmingLihun,
  GB.gongmingJuyuan,
  GB.guibu,
  GB.huanguiLianzhan,
  GB.huanguiHuitian,
  GB.huanguiDahuitian,
  GB.mingling,
  GB.liehun,
  GB.yadaoshen,
);

export const GHOSTBLADE_OFF_PAGE_SKILL_IDS: readonly string[] = [GB.uppercut];

export const GHOSTBLADE_SKILL_IDS: readonly string[] = [
  ...GHOSTBLADE_SKILLS.map((s) => s.id),
  ...GHOSTBLADE_PASSIVES.map((p) => p.id),
];

export interface GhostbladeDef extends Omit<CharacterDef, 'id' | 'stub' | 'baseStats'> {
  readonly id: 'ghostblade';
  readonly stub: false;
  readonly baseStats: CharacterBaseStats;
  readonly panel70: GraduationTemplate;
  readonly passiveIds: readonly string[];
}

export const GHOSTBLADE: GhostbladeDef = {
  id: 'ghostblade',
  name: '剑影',
  title: '鬼剑士（剑影）',
  awakening1Name: '夜刀神',
  awakening2Name: '夜见罗刹',
  weapons: ['太刀', '光剑', '短剑', '巨剑', '钝器'],
  armorType: '皮甲',
  greybox: { body: 0x314965, dark: 0x1b2738, accent: 0x88f0e2 },
  baseStats: GHOSTBLADE_BASE_STATS,
  skillIds: GHOSTBLADE_SKILL_IDS,
  stub: false,
  panel70: GHOSTBLADE_PANEL_TEMPLATE,
  passiveIds: GHOSTBLADE_PASSIVES.map((p) => p.id),
  notes: '鬼剑士第五转职：物理百分比太刀高速刺客，鬼步瞬步取消 + 幻鬼独立脱手 + 共鸣瞬移夹击 + 夜刀神/夜见罗刹双觉醒。',
};

export const GHOSTBLADE_TRAINING = {
  name: '剑影（夜见罗刹·训练场）',
  slots: GHOSTBLADE_SLOTS,
  stats: entityStatsFromBlock(GHOSTBLADE_BLOCK),
} as const;
