/**
 * 元素师（大魔导师 → 元素圣灵）· 角色数据表。
 *
 * 定位：四系元素（火/冰/光/暗）中远程蓄力与阵地爆发魔法百分比法师（主智力、布甲）。
 *
 * 核心机制：
 * - 四段法球普攻（X）：火 → 冰 → 光 → 暗四系法球连射，第 4 段暗影裂爆击退；
 * - 四系小技能蓄力（移动施法/魔力记忆）：杰克爆弹(火)、冰霜雪人(冰)、光电鳗(光)、暗影夜猫(暗)；
 * - 元素点燃（Z / COMMAND_SLOT）：施放火/冰/光/暗技能点亮对应元素符文，每层加智力与技能伤害，四印全亮触发「四元素共振」额外增伤；
 * - 魔法秀（进图常驻/可手动）：提升施放速度并缩短主动技能冷却；
 * - 中高阶爆发：烈焰冲击、雷旋、杰克降临、极冰盛宴、湮灭黑洞（聚怪吸附 + 虚空引爆）；
 * - 觉醒：一觉「陨星幻灭」（四系陨星暴雨 + 终结大陨星）、二觉「第六元素」（2.5D 四元素魔法大阵聚能奇点爆发）；
 * - 数值定标：70 级 0 增幅毕业面板（INT 2350 / 魔攻 780 / 全属强 55 / 无 Buff / 暴击 0）打 70 级 20,000 防 Boss（HP 10,000），
 *   全套技能 + 4 段普攻 = 4,000 伤害（40.0% ± 2%）。
 *
 * 本文件纯数据：不得 import Phaser，也不得访问浏览器 API（src/sim/purity.test.ts 守护）。
 */

import { SLOT_COUNT, type SkillDef, type SkillSlots } from '../../sim/combat/skills';
import type { BuffDef } from '../../sim/core/buffs';
import { addLayers, createBlock, defineLayer, withLayer } from '../../sim/stats/block';
import { entityStatsFromBlock } from '../../sim/stats/panel';
import { growthLayer, type GraduationTemplate } from '../../sim/stats/growth';
import type { Element, StatBlock, StatLayer } from '../../sim/stats/types';
import type { CharacterBaseStats, CharacterDef } from './index';

const S = 60;

/** 端游逻辑视野宽度（960px） */
export const ELEMENTALIST_SCREEN_W = 960;
/** 全 Y 轴纵深判定宽度 */
export const ELEMENTALIST_FULL_Y_DEPTH = 460;
/** 人物 1 个身位宽度（px） */
export const ELEMENTALIST_BODY_STEP = 60;

// ---------------------------------------------------------------------------
// 技能 & Buff ID 常量（前缀 el_）
// ---------------------------------------------------------------------------

export const EL = {
  // 4 段法球普攻
  basic1: 'el_basic_1',
  basic2: 'el_basic_2',
  basic3: 'el_basic_3',
  basic4: 'el_basic_4',
  // 通用与位移
  backstep: 'el_backstep',
  phase: 'el_phase',
  shield: 'el_shield',
  // Buff 主动
  elementalBurn: 'el_elemental_burn',
  magicFestival: 'el_magic_festival',
  // 四系小技能（蓄力系）
  jackOLantern: 'el_jack_o_lantern',
  frostyHead: 'el_frosty_head',
  pluto: 'el_pluto',
  sunBurst: 'el_sun_burst',
  // 中高阶主动
  flameStrike: 'el_flame_strike',
  thunderVortex: 'el_thunder_vortex',
  halloweenBuster: 'el_halloween_buster',
  arcticFeast: 'el_arctic_feast',
  blackHole: 'el_black_hole',
  // 觉醒
  astralStorm: 'el_astral_storm',
  sixthElement: 'el_sixth_element',
  // 被动
  memorize: 'el_memorize',
  elementalMastery: 'el_elemental_mastery',
  transcendence: 'el_transcendence',
  clothMastery: 'el_cloth_mastery',
} as const;

export const EL_BUFF = {
  /** 元素点燃开关态（开启后施放四系技能点亮对应元素符文） */
  elementalBurn: 'el_buff_burn_stance',
  /** 四系元素符文（火/冰/光/暗） */
  runeFire: 'el_rune_fire',
  runeIce: 'el_rune_ice',
  runeLight: 'el_rune_light',
  runeDark: 'el_rune_dark',
  /** 魔法秀（施放速度 + 冷却缩减） */
  magicFestival: 'el_buff_festival',
  /** 魔法护盾 */
  shield: 'el_buff_shield',
  /** 替身草人脱身加速 */
  phaseHaste: 'el_buff_phase_haste',
  /** 敌方异常：灼伤 */
  burn: 'el_debuff_burn',
  /** 敌方异常：冰冻/减速 */
  freeze: 'el_debuff_freeze',
  /** 敌方异常：感电 */
  shock: 'el_debuff_shock',
  /** 敌方异常：暗抗/全属抗削减（元素集中） */
  elemShred: 'el_debuff_elem_shred',
} as const;

export type ElementalistRuneKey = 'fire' | 'ice' | 'light' | 'dark';

export const RUNE_BUFF_BY_ELEMENT: Readonly<Record<Element, string>> = {
  fire: EL_BUFF.runeFire,
  ice: EL_BUFF.runeIce,
  light: EL_BUFF.runeLight,
  dark: EL_BUFF.runeDark,
};

/**
 * 规则层与表现层 1:1 同源几何/数值常数
 */
export const ELEMENTALIST_NUMBERS = Object.freeze({
  /** 元素点燃系统 */
  burnSystem: {
    runeDurationTicks: 24 * S,
    intPerRune: 55,
    skillDmgPctPerRune: 3,
    fourRuneBonusPct: 12,
  },
  /** 魔法秀 */
  festival: {
    durationTicks: 20 * S,
    castSpeedAdd: 28,
    cooldownReductionPct: 20,
  },
  /** 元素集中（敌方减防/属抗） */
  elemMastery: {
    shredDurationTicks: 10 * S,
    shredDefPct: 8,
  },
  /** 杰克爆弹（火球蓄力） */
  lantern: {
    speed: 440,
    lifetimeTicks: 65,
    radius: 36,
    explodeRadius: 125,
    explodeDepthRatio: 0.72,
    chargeMaxTicks: 24,
    chargeBonusPctPerTick: 1.25, // 满蓄 +30%
    percent: 4.15,
  },
  /** 冰霜雪人（弹跳/滑行推进） */
  frosty: {
    speed: 310,
    lifetimeTicks: 75,
    radius: 34,
    hits: 3,
    hitIntervalTicks: 16,
    chargeMaxTicks: 24,
    chargeBonusPctPerTick: 1.25,
    hitPercent: 1.48, // 3段合 4.44%
  },
  /** 暗影夜猫（暗属性穿透冲刺） */
  pluto: {
    speed: 520,
    lifetimeTicks: 54,
    radius: 38,
    hits: 2,
    hitIntervalTicks: 14,
    chargeMaxTicks: 24,
    chargeBonusPctPerTick: 1.25,
    hitPercent: 2.25, // 2段合 4.50%
  },
  /** 光电鳗（光属性多球环绕前推） */
  sunBurst: {
    speed: 390,
    lifetimeTicks: 60,
    orbCount: 3,
    radius: 30,
    chargeMaxTicks: 24,
    chargeBonusPctPerTick: 1.25,
    orbPercent: 1.65, // 3球合 4.95%
  },
  /** 烈焰冲击（火山喷发火柱） */
  flameStrike: {
    offset: 170,
    radius: 135,
    depthRatio: 0.68,
    ticks: 36,
    scheduleTicks: [6, 16, 28] as readonly number[],
    hitPercent: 2.55, // 3段合 7.65%
  },
  /** 雷旋（周身雷电漩涡） */
  thunderVortex: {
    offset: 0,
    radius: 210,
    depthRatio: 0.65,
    ticks: 44,
    scheduleTicks: [4, 14, 24, 34] as readonly number[],
    hitPercent: 2.05, // 4段合 8.20%
  },
  /** 杰克降临（巨大火陨石从天砸落） */
  halloween: {
    offset: 230,
    radius: 220,
    depthRatio: 0.72,
    ticks: 66,
    /** 第 24 tick (400ms) 巨大南瓜触地重砸，第 34/46/58 tick 余波熔岩爆裂 */
    scheduleTicks: [24, 34, 46, 58] as readonly number[],
    impactPercent: 5.4,
    wavePercent: 1.95, // 5.4 + 3*1.95 = 11.25%
  },
  /** 极冰盛宴（4 波连续落冰阵） */
  arcticFeast: {
    offset: 220,
    radius: 230,
    depthRatio: 0.68,
    ticks: 96,
    scheduleTicks: [10, 28, 46, 64, 82] as readonly number[],
    hitPercent: 2.25, // 5段合 11.25%
  },
  /** 湮灭黑洞（聚怪吸附 + 引爆） */
  blackHole: {
    offset: 240,
    pullRadius: 340,
    explodeRadius: 235,
    depthRatio: 0.68,
    ticks: 96,
    /** 4 段吸附暗影绞杀 + 第 84 tick (1400ms) 剧烈黑洞引爆 */
    scheduleTicks: [16, 32, 48, 64, 84] as readonly number[],
    pullStrength: 0.24,
    pullPercent: 1.05,
    explodePercent: 6.55, // 4*1.05 + 6.55 = 10.75%
  },
  /** 一觉「陨星幻灭」（四系陨星暴雨 + 终结星爆） */
  astralStorm: {
    offset: 250,
    radius: 310,
    depthRatio: 0.72,
    ticks: 132,
    /** 6 颗四系陨星连续轰击 + 第 116 tick 终结巨型陨星撞击 */
    scheduleTicks: [16, 32, 48, 64, 80, 96, 116] as readonly number[],
    meteorPercent: 1.28,
    finalPercent: 4.12, // 6*1.28 + 4.12 = 11.80%
  },
  /** 二觉「第六元素」（四系聚能大阵 → 纯白星云奇点引爆） */
  sixthElement: {
    offset: 200,
    radius: 360,
    depthRatio: 0.68,
    ticks: 168,
    /** 第 24/48/72/96 tick 四元素球体汇聚震荡，第 144 tick (2400ms) 第六元素终极爆发 */
    scheduleTicks: [24, 48, 72, 96, 144] as readonly number[],
    convergePercent: 0.95,
    cataclysmPercent: 8.0, // 4*0.95 + 8.0 = 11.80%
  },
});

// ---------------------------------------------------------------------------
// 70 级毕业模板 & 属性块
// ---------------------------------------------------------------------------

export const ELEMENTALIST_BASE_STATS: CharacterBaseStats = {
  hp: 860,
  mp: 640,
  strength: 38,
  intellect: 84,
  vitality: 46,
  spirit: 66,
};

export const ELEMENTALIST_SEED = {
  str: 38,
  int: 84,
  vit: 46,
  spr: 66,
  hp: 860,
  mp: 640,
} as const;

export const ELEMENTALIST_PANEL_70: GraduationTemplate = {
  id: 'elementalist',
  name: '元素圣灵',
  level: 70,
  str: 680,
  int: 2350,
  vit: 420,
  spr: 620,
  hp: 15500,
  mp: 18500,
  weaponPhys: 520,
  weaponMag: 780,
  independent: 1350,
  ignoreAtk: 0,
  pcrit: 8,
  mcrit: 45,
  elStrong: { fire: 55, ice: 55, light: 55, dark: 55 },
  aspd: 10,
  cast: 45,
  mspd: 14,
  weaponElement: 'fire',
  source: '元素师 70 级 0 增幅毕业定标模板',
};

export const ELEMENTALIST_PASSIVE_LAYER: StatLayer = defineLayer({
  int: 75,
  mp: 650,
  mcrit: 12,
  cast: 18,
  mspd: 4,
});

const elBase = growthLayer(ELEMENTALIST_SEED, ELEMENTALIST_PANEL_70, 70);
const elEquip: StatLayer = defineLayer({
  str: Math.max(0, ELEMENTALIST_PANEL_70.str - (elBase.str ?? 0)),
  int: Math.max(0, ELEMENTALIST_PANEL_70.int - (elBase.int ?? 0) - (ELEMENTALIST_PASSIVE_LAYER.int ?? 0)),
  vit: Math.max(0, ELEMENTALIST_PANEL_70.vit - (elBase.vit ?? 0)),
  spr: Math.max(0, ELEMENTALIST_PANEL_70.spr - (elBase.spr ?? 0)),
  hp: Math.max(0, ELEMENTALIST_PANEL_70.hp - (elBase.hp ?? 0)),
  mp: Math.max(0, ELEMENTALIST_PANEL_70.mp - (elBase.mp ?? 0) - (ELEMENTALIST_PASSIVE_LAYER.mp ?? 0)),
  weaponPhys: ELEMENTALIST_PANEL_70.weaponPhys,
  weaponMag: ELEMENTALIST_PANEL_70.weaponMag,
  independent: ELEMENTALIST_PANEL_70.independent,
  pcrit: ELEMENTALIST_PANEL_70.pcrit,
  mcrit: Math.max(0, ELEMENTALIST_PANEL_70.mcrit - (ELEMENTALIST_PASSIVE_LAYER.mcrit ?? 0)),
  fireStrong: 55,
  iceStrong: 55,
  lightStrong: 55,
  darkStrong: 55,
  aspd: ELEMENTALIST_PANEL_70.aspd,
  cast: Math.max(0, ELEMENTALIST_PANEL_70.cast - (ELEMENTALIST_PASSIVE_LAYER.cast ?? 0)),
  mspd: ELEMENTALIST_PANEL_70.mspd,
});

export const ELEMENTALIST_BLOCK: StatBlock = withLayer(
  createBlock({ level: 70, base: elBase, equipment: elEquip }),
  'buff',
  addLayers(ELEMENTALIST_PASSIVE_LAYER),
);

// ---------------------------------------------------------------------------
// 被动 & Buff 定义
// ---------------------------------------------------------------------------

export interface ElementalistPassiveMeta {
  readonly id: string;
  readonly name: string;
  readonly learnLv: number;
  readonly maxLv: number;
  readonly effect: string;
}

export const ELEMENTALIST_PASSIVES: readonly ElementalistPassiveMeta[] = [
  { id: EL.memorize, name: '移动施法 / 魔力记忆', learnLv: 15, maxLv: 10, effect: '大幅缩短四系小技能蓄力时间并提高施放速度 +18%' },
  { id: EL.elementalMastery, name: '元素集中', learnLv: 48, maxLv: 13, effect: '四系技能命中目标时降低其全防御/属抗 8%，持续 10s' },
  { id: EL.transcendence, name: '圣灵符文', learnLv: 75, maxLv: 1, effect: '二觉被动：强化元素点燃四符文联动，全技能爆击与元素伤害提升' },
  { id: EL.clothMastery, name: '元素师布甲专精', learnLv: 18, maxLv: 1, effect: '布甲精通：智力 +75、MP 上限 +650、魔法暴击 +12%、施放速度 +18%' },
];

export const ELEMENTALIST_BUFFS: readonly BuffDef[] = [
  {
    id: EL_BUFF.elementalBurn,
    name: '元素点燃',
    durationTicks: 120 * S,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: {},
    source: '元素师核心 Buff：施放火/冰/光/暗技能分别点亮对应符文，每枚符文加智力与技能伤害，四印全亮额外 +12% 技攻',
  },
  {
    id: EL_BUFF.runeFire,
    name: '火之符文',
    durationTicks: ELEMENTALIST_NUMBERS.burnSystem.runeDurationTicks,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: { damagePct: ELEMENTALIST_NUMBERS.burnSystem.skillDmgPctPerRune },
    source: '元素点燃·火印',
  },
  {
    id: EL_BUFF.runeIce,
    name: '冰之符文',
    durationTicks: ELEMENTALIST_NUMBERS.burnSystem.runeDurationTicks,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: { damagePct: ELEMENTALIST_NUMBERS.burnSystem.skillDmgPctPerRune },
    source: '元素点燃·冰印',
  },
  {
    id: EL_BUFF.runeLight,
    name: '光之符文',
    durationTicks: ELEMENTALIST_NUMBERS.burnSystem.runeDurationTicks,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: { damagePct: ELEMENTALIST_NUMBERS.burnSystem.skillDmgPctPerRune },
    source: '元素点燃·光印',
  },
  {
    id: EL_BUFF.runeDark,
    name: '暗之符文',
    durationTicks: ELEMENTALIST_NUMBERS.burnSystem.runeDurationTicks,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: { damagePct: ELEMENTALIST_NUMBERS.burnSystem.skillDmgPctPerRune },
    source: '元素点燃·暗印',
  },
  {
    id: EL_BUFF.magicFestival,
    name: '魔法秀',
    durationTicks: ELEMENTALIST_NUMBERS.festival.durationTicks,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: { speedPct: 12 },
    source: '魔法秀：施放速度大幅提升、技能冷却时间缩短 20%',
  },
  {
    id: EL_BUFF.shield,
    name: '魔法护盾',
    durationTicks: 0,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: { defensePct: 22 },
    source: '元素师魔法护盾：常驻 22% 伤害减免',
  },
  {
    id: EL_BUFF.phaseHaste,
    name: '替身草人加速',
    durationTicks: 15 * S,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: { speedPct: 20 },
    source: '替身草人脱身后移速/攻速加成',
  },
  {
    id: EL_BUFF.burn,
    name: '灼伤',
    durationTicks: 4 * S,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: {},
    dotIntervalTicks: 40,
    dotDamage: 14,
    source: '火系魔法附加灼伤',
  },
  {
    id: EL_BUFF.freeze,
    name: '冰冻',
    durationTicks: 2 * S,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: { stun: true },
    source: '冰系魔法附加冰冻控制',
  },
  {
    id: EL_BUFF.shock,
    name: '感电',
    durationTicks: 5 * S,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: {},
    dotIntervalTicks: 60,
    dotDamage: 12,
    source: '光系魔法附加感电',
  },
  {
    id: EL_BUFF.elemShred,
    name: '元素集中',
    durationTicks: ELEMENTALIST_NUMBERS.elemMastery.shredDurationTicks,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: {},
    source: '元素集中：全防御/属抗削弱 8%',
  },
];

// ---------------------------------------------------------------------------
// 技能定义（ELEMENTALIST_SKILLS）
// ---------------------------------------------------------------------------

export const ELEMENTALIST_SKILLS: readonly SkillDef[] = [
  // —— 4 段四系法球普攻 ——
  {
    id: EL.basic1,
    name: '元素法球·火',
    type: 'projectile',
    frame: { startup: 4, active: 3, recovery: 8, cancelFrom: 6, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    scaleWithAspd: true,
    hit: { damagePercent: 1.2, damageType: 'magical', element: 'fire', hitstopTicks: 2, hitstunTicks: 12, knockbackDistance: 10 },
    projectile: { speed: 520, lifetimeTicks: 28, radius: 22 },
    comboNext: EL.basic2,
    airOk: true,
    source: '元素师普攻一段：发射火系魔弹',
  },
  {
    id: EL.basic2,
    name: '元素法球·冰',
    type: 'projectile',
    frame: { startup: 4, active: 3, recovery: 8, cancelFrom: 6, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    scaleWithAspd: true,
    hit: { damagePercent: 1.3, damageType: 'magical', element: 'ice', hitstopTicks: 2, hitstunTicks: 12, knockbackDistance: 10 },
    projectile: { speed: 540, lifetimeTicks: 28, radius: 22 },
    comboNext: EL.basic3,
    airOk: true,
    source: '元素师普攻二段：发射冰系魔弹',
  },
  {
    id: EL.basic3,
    name: '元素法球·光',
    type: 'projectile',
    frame: { startup: 4, active: 3, recovery: 8, cancelFrom: 6, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    scaleWithAspd: true,
    hit: { damagePercent: 1.5, damageType: 'magical', element: 'light', hitstopTicks: 2, hitstunTicks: 14, knockbackDistance: 14 },
    projectile: { speed: 560, lifetimeTicks: 30, radius: 24 },
    comboNext: EL.basic4,
    airOk: true,
    source: '元素师普攻三段：发射光系魔弹',
  },
  {
    id: EL.basic4,
    name: '元素法球·暗裂',
    type: 'projectile',
    frame: { startup: 6, active: 4, recovery: 12, cancelFrom: 9, cancelInto: ['skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    scaleWithAspd: true,
    hit: { damagePercent: 2.2, damageType: 'magical', element: 'dark', hitstopTicks: 3, hitstunTicks: 18, knockbackDistance: 52 },
    projectile: { speed: 500, lifetimeTicks: 34, radius: 30, pierce: true },
    airOk: true,
    source: '元素师普攻四段：暗影穿透裂爆弹，击退前方敌人',
  },

  // —— 通用 / 位移 / Buff ——
  {
    id: EL.backstep,
    name: '后跳',
    type: 'dash',
    frame: { startup: 2, active: 21, recovery: 9, cancelFrom: 25, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    dash: { distance: -90, frames: 22, hopTicks: 23 },
    invulnerableTicks: 16,
    source: '通用后跳',
  },
  {
    id: EL.elementalBurn,
    name: '元素点燃',
    type: 'buff',
    frame: { startup: 5, active: 4, recovery: 9, cancelFrom: 9, cancelInto: ['attack', 'skill', 'move', 'jump'] },
    cooldownTicks: 10 * S,
    mpCost: 45,
    selfBuffId: EL_BUFF.elementalBurn,
    source: '元素点燃：开启后施放四系元素技能点亮对应符文，叠加智力与技能伤害',
  },
  {
    id: EL.magicFestival,
    name: '魔法秀',
    type: 'buff',
    frame: { startup: 5, active: 4, recovery: 9, cancelFrom: 9, cancelInto: ['attack', 'skill', 'move', 'jump'] },
    cooldownTicks: 25 * S,
    mpCost: 60,
    selfBuffId: EL_BUFF.magicFestival,
    source: '魔法秀：20s 内施放速度 +28%、全技能冷却时间缩短 20%',
  },
  {
    id: EL.phase,
    name: '替身草人',
    type: 'dash',
    frame: { startup: 2, active: 6, recovery: 8, cancelFrom: 8, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 24 * S,
    mpCost: 20,
    dash: { distance: -140, frames: 6 },
    selfBuffId: EL_BUFF.phaseHaste,
    invulnerableTicks: 24,
    castWhileHit: true,
    onlyWhileHit: true,
    source: '替身草人：受击/倒地中瞬间后撤脱身并获得短暂无敌与加速',
  },
  {
    id: EL.shield,
    name: '魔法护盾',
    type: 'buff',
    frame: { startup: 4, active: 4, recovery: 8, cancelFrom: 8, cancelInto: ['attack', 'skill', 'move', 'jump'] },
    cooldownTicks: 5 * S,
    mpCost: 30,
    selfBuffId: EL_BUFF.shield,
    toggleSelfBuff: true,
    source: '魔法护盾：常驻减伤 22%',
  },

  // —— 四系蓄力小技能 ——
  {
    id: EL.jackOLantern,
    name: '杰克爆弹',
    type: 'projectile',
    frame: { startup: 6, active: 4, recovery: 10, cancelFrom: 10, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 2 * S,
    mpCost: 24,
    charge: { maxTicks: ELEMENTALIST_NUMBERS.lantern.chargeMaxTicks, damageBonusPctPerTick: ELEMENTALIST_NUMBERS.lantern.chargeBonusPctPerTick },
    hit: { damagePercent: ELEMENTALIST_NUMBERS.lantern.percent, damageType: 'magical', element: 'fire', hitstopTicks: 3, hitstunTicks: 18, knockbackDistance: 28, launchHeight: 28, debuffId: EL_BUFF.burn },
    range: { reach: 440, depth: 110, z0: 0, z1: 110 },
    source: '杰克爆弹（火系）：发射南瓜火弹，命中或飞至终点后大范围爆裂并附加灼伤',
  },
  {
    id: EL.frostyHead,
    name: '冰霜雪人',
    type: 'projectile',
    frame: { startup: 6, active: 4, recovery: 10, cancelFrom: 10, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 3 * S,
    mpCost: 28,
    charge: { maxTicks: ELEMENTALIST_NUMBERS.frosty.chargeMaxTicks, damageBonusPctPerTick: ELEMENTALIST_NUMBERS.frosty.chargeBonusPctPerTick },
    hit: { damagePercent: ELEMENTALIST_NUMBERS.frosty.hitPercent, damageType: 'magical', element: 'ice', hitstopTicks: 2, hitstunTicks: 18, knockbackDistance: 12, debuffId: EL_BUFF.freeze },
    range: { reach: 420, depth: 100, z0: 0, z1: 100 },
    source: '冰霜雪人（冰系）：召唤滑行弹跳雪人，多段冲击并冰冻目标',
  },
  {
    id: EL.pluto,
    name: '暗影夜猫',
    type: 'projectile',
    frame: { startup: 6, active: 4, recovery: 10, cancelFrom: 10, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 3 * S,
    mpCost: 30,
    charge: { maxTicks: ELEMENTALIST_NUMBERS.pluto.chargeMaxTicks, damageBonusPctPerTick: ELEMENTALIST_NUMBERS.pluto.chargeBonusPctPerTick },
    hit: { damagePercent: ELEMENTALIST_NUMBERS.pluto.hitPercent, damageType: 'magical', element: 'dark', hitstopTicks: 3, hitstunTicks: 18, knockbackDistance: 18, debuffId: EL_BUFF.elemShred },
    range: { reach: 520, depth: 110, z0: 0, z1: 100 },
    source: '暗影夜猫（暗系）：高速贯穿暗影夜猫往返穿刺，附加元素集中减防',
  },
  {
    id: EL.sunBurst,
    name: '光电鳗',
    type: 'projectile',
    frame: { startup: 6, active: 4, recovery: 10, cancelFrom: 10, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 4 * S,
    mpCost: 34,
    charge: { maxTicks: ELEMENTALIST_NUMBERS.sunBurst.chargeMaxTicks, damageBonusPctPerTick: ELEMENTALIST_NUMBERS.sunBurst.chargeBonusPctPerTick },
    hit: { damagePercent: ELEMENTALIST_NUMBERS.sunBurst.orbPercent, damageType: 'magical', element: 'light', hitstopTicks: 2, hitstunTicks: 16, knockbackDistance: 12, debuffId: EL_BUFF.shock },
    range: { reach: 460, depth: 160, z0: 0, z1: 110 },
    source: '光电鳗（光系）：释放 3 枚扇形追踪光球，附加感电',
  },

  // —— 中高阶核心爆发 ——
  {
    id: EL.flameStrike,
    name: '烈焰冲击',
    type: 'area',
    frame: { startup: 7, active: 4, recovery: 11, cancelFrom: 11, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 7 * S,
    mpCost: 48,
    superArmorTicks: 16,
    hit: { damagePercent: ELEMENTALIST_NUMBERS.flameStrike.hitPercent, damageType: 'magical', element: 'fire', hitstopTicks: 3, hitstunTicks: 22, knockbackDistance: 16, launchHeight: 72, knockdownTicks: 40, debuffId: EL_BUFF.burn },
    range: { reach: ELEMENTALIST_NUMBERS.flameStrike.radius * 2, depth: Math.round(ELEMENTALIST_NUMBERS.flameStrike.radius * 2 * ELEMENTALIST_NUMBERS.flameStrike.depthRatio), z0: 0, z1: 180 },
    source: '烈焰冲击（火系）：地面喷发炽烈火山火柱，高高击飞前方敌人',
  },
  {
    id: EL.thunderVortex,
    name: '雷旋',
    type: 'area',
    frame: { startup: 6, active: 5, recovery: 11, cancelFrom: 11, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 8 * S,
    mpCost: 54,
    superArmorTicks: 20,
    hit: { damagePercent: ELEMENTALIST_NUMBERS.thunderVortex.hitPercent, damageType: 'magical', element: 'light', hitstopTicks: 2, hitstunTicks: 20, knockbackDistance: 28, debuffId: EL_BUFF.shock },
    range: { reach: ELEMENTALIST_NUMBERS.thunderVortex.radius * 2, depth: Math.round(ELEMENTALIST_NUMBERS.thunderVortex.radius * 2 * ELEMENTALIST_NUMBERS.thunderVortex.depthRatio), z0: 0, z1: 150 },
    source: '雷旋（光系）：周身展开高速旋转电弧冲击波，击退近身敌人并感电',
  },
  {
    id: EL.halloweenBuster,
    name: '杰克降临',
    type: 'area',
    frame: { startup: 9, active: 5, recovery: 13, cancelFrom: 13, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 16 * S,
    mpCost: 88,
    superArmorTicks: 24,
    hit: { damagePercent: ELEMENTALIST_NUMBERS.halloween.impactPercent, damageType: 'magical', element: 'fire', hitstopTicks: 4, hitstunTicks: 24, knockbackDistance: 24, launchHeight: 54, superArmorBreak: 120, debuffId: EL_BUFF.burn },
    range: { reach: ELEMENTALIST_NUMBERS.halloween.radius * 2, depth: Math.round(ELEMENTALIST_NUMBERS.halloween.radius * 2 * ELEMENTALIST_NUMBERS.halloween.depthRatio), z0: 0, z1: 220 },
    source: '杰克降临（火系）：召唤巨大燃焰南瓜陨石砸落地面，引发熔岩冲击波',
  },
  {
    id: EL.arcticFeast,
    name: '极冰盛宴',
    type: 'area',
    frame: { startup: 9, active: 5, recovery: 13, cancelFrom: 13, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 18 * S,
    mpCost: 96,
    superArmorTicks: 24,
    hit: { damagePercent: ELEMENTALIST_NUMBERS.arcticFeast.hitPercent, damageType: 'magical', element: 'ice', hitstopTicks: 2, hitstunTicks: 22, knockbackDistance: 8, debuffId: EL_BUFF.freeze },
    range: { reach: ELEMENTALIST_NUMBERS.arcticFeast.radius * 2, depth: Math.round(ELEMENTALIST_NUMBERS.arcticFeast.radius * 2 * ELEMENTALIST_NUMBERS.arcticFeast.depthRatio), z0: 0, z1: 220 },
    source: '极冰盛宴（冰系）：脱手冰霜法阵降下 5 波巨型冰柱暴风雪，强力控场冰冻',
  },
  {
    id: EL.blackHole,
    name: '湮灭黑洞',
    type: 'area',
    frame: { startup: 9, active: 5, recovery: 13, cancelFrom: 13, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 22 * S,
    mpCost: 110,
    superArmorTicks: 24,
    hit: { damagePercent: ELEMENTALIST_NUMBERS.blackHole.explodePercent, damageType: 'magical', element: 'dark', hitstopTicks: 4, hitstunTicks: 24, knockbackDistance: 16, launchHeight: 42, superArmorBreak: 130, debuffId: EL_BUFF.elemShred },
    range: { reach: ELEMENTALIST_NUMBERS.blackHole.pullRadius * 2, depth: Math.round(ELEMENTALIST_NUMBERS.blackHole.pullRadius * 2 * ELEMENTALIST_NUMBERS.blackHole.depthRatio), z0: 0, z1: 220 },
    source: '湮灭黑洞（暗系）：强力引力黑洞将全屏敌人吸附至涡心后剧烈引爆',
  },

  // —— 一觉 & 二觉 ——
  {
    id: EL.astralStorm,
    name: '陨星幻灭',
    type: 'area',
    frame: { startup: 10, active: 4, recovery: 12, cancelFrom: 12, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 60 * S,
    mpCost: 180,
    superArmorTicks: 32,
    invulnerableTicks: 24,
    hit: { damagePercent: ELEMENTALIST_NUMBERS.astralStorm.finalPercent, damageType: 'magical', elements: ['fire', 'ice', 'light', 'dark'], hitstopTicks: 5, hitstunTicks: 26, knockbackDistance: 24, launchHeight: 62, superArmorBreak: 160, debuffId: EL_BUFF.elemShred },
    range: { reach: ELEMENTALIST_NUMBERS.astralStorm.radius * 2, depth: Math.round(ELEMENTALIST_NUMBERS.astralStorm.radius * 2 * ELEMENTALIST_NUMBERS.astralStorm.depthRatio), z0: 0, z1: 260 },
    source: '一觉·陨星幻灭：召唤火/冰/光/暗四系陨星暴雨轰击战场，末段巨型星陨终结',
  },
  {
    id: EL.sixthElement,
    name: '第六元素',
    type: 'area',
    frame: { startup: 10, active: 4, recovery: 12, cancelFrom: 12, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 150 * S,
    mpCost: 240,
    superArmorTicks: 36,
    invulnerableTicks: 28,
    hit: { damagePercent: ELEMENTALIST_NUMBERS.sixthElement.cataclysmPercent, damageType: 'magical', elements: ['fire', 'ice', 'light', 'dark'], hitstopTicks: 6, hitstunTicks: 30, knockbackDistance: 30, launchHeight: 74, superArmorBreak: 200, debuffId: EL_BUFF.elemShred },
    range: { reach: ELEMENTALIST_NUMBERS.sixthElement.radius * 2, depth: Math.round(ELEMENTALIST_NUMBERS.sixthElement.radius * 2 * ELEMENTALIST_NUMBERS.sixthElement.depthRatio), z0: 0, z1: 280 },
    source: '二觉·第六元素：展开 2.5D 四元素圣灵大阵，四色元素球聚合成纯白奇点引发全屏元素核爆',
  },
];

// ---------------------------------------------------------------------------
// 技能栏 & 角色出口
// ---------------------------------------------------------------------------

function slotPage(...rest: readonly (string | null)[]): SkillSlots {
  if (rest.length !== SLOT_COUNT) throw new Error(`elementalist: 技能栏应为 ${SLOT_COUNT} 格，实际 ${rest.length}`);
  if (rest[0] !== EL.basic1) throw new Error('elementalist: 技能栏第 0 格必须是普通攻击');
  return rest;
}

export const ELEMENTALIST_BASIC = EL.basic1;

/**
 * 14 格默认技能栏：
 * 0(X) 四段法球普攻 | 1(A) 杰克爆弹 | 2(S) 后跳 | 3(D) 冰霜雪人 | 4(F) 暗影夜猫 | 5(G) 光电鳗 | 6(H) 烈焰冲击
 * 7(Q) 雷旋 | 8(W) 杰克降临 | 9(E) 极冰盛宴 | 10(R) 湮灭黑洞 | 11(T) 一觉·陨星幻灭 | 12(Y) 二觉·第六元素 | 13(Z) 元素点燃
 */
export const ELEMENTALIST_SLOTS: SkillSlots = slotPage(
  EL.basic1,
  EL.jackOLantern,
  EL.backstep,
  EL.frostyHead,
  EL.pluto,
  EL.sunBurst,
  EL.flameStrike,
  EL.thunderVortex,
  EL.halloweenBuster,
  EL.arcticFeast,
  EL.blackHole,
  EL.astralStorm,
  EL.sixthElement,
  EL.elementalBurn,
);

export const ELEMENTALIST_OFF_PAGE_SKILL_IDS: readonly string[] = [
  EL.magicFestival,
  EL.phase,
  EL.shield,
];

export const ELEMENTALIST_SKILL_IDS: readonly string[] = [
  EL.basic1,
  EL.basic2,
  EL.basic3,
  EL.basic4,
  EL.backstep,
  EL.elementalBurn,
  EL.magicFestival,
  EL.phase,
  EL.shield,
  EL.jackOLantern,
  EL.frostyHead,
  EL.pluto,
  EL.sunBurst,
  EL.flameStrike,
  EL.thunderVortex,
  EL.halloweenBuster,
  EL.arcticFeast,
  EL.blackHole,
  EL.astralStorm,
  EL.sixthElement,
  ...ELEMENTALIST_PASSIVES.map((p) => p.id),
];

export interface ElementalistDef extends Omit<CharacterDef, 'stub' | 'baseStats' | 'id'> {
  readonly id: 'elementalist';
  readonly stub: false;
  readonly baseStats: CharacterBaseStats;
  readonly panel70: GraduationTemplate;
  readonly passiveIds: readonly string[];
}

export const ELEMENTALIST: ElementalistDef = {
  id: 'elementalist',
  name: '元素师',
  title: '魔法师（元素师）',
  awakening1Name: '大魔导师',
  awakening2Name: '元素圣灵',
  weapons: ['法杖', '魔杖', '棍棒', '矛', '扫把'],
  armorType: '布甲',
  greybox: { body: 0xb47cff, dark: 0x3b1f6b, accent: 0xffc864 },
  baseStats: ELEMENTALIST_BASE_STATS,
  skillIds: ELEMENTALIST_SKILL_IDS,
  stub: false,
  panel70: ELEMENTALIST_PANEL_70,
  passiveIds: ELEMENTALIST_PASSIVES.map((p) => p.id),
  notes: '四系元素蓄力与元素点燃循环法师（火/冰/光/暗四符文共振 + 湮灭黑洞聚怪引爆 + 一觉陨星幻灭 + 二觉第六元素）。',
};

export const ELEMENTALIST_TRAINING = {
  name: '元素师（元素圣灵·训练场）',
  slots: ELEMENTALIST_SLOTS,
  stats: entityStatsFromBlock(ELEMENTALIST_BLOCK),
} as const;
