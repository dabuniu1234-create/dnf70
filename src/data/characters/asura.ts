/**
 * 阿修罗（大暗黑天 → 天帝）· 角色数据表（参考 dawnbreak sword_asura 技能体系，适配 dnf70 70级 60Hz 规则层）。
 *
 * 固伤魔法职业（主智力、光/冰/火全属强波动）：
 * - 普攻：波动剑气三段斩（as_basic_1..3）
 * - 主动技能（14 格技能栏全配置）：地裂·波动剑 / 鬼印珠 / 邪光斩 / 波动爆发 / 冰刃·波动剑 / 爆炎·波动剑 /
 *   波动刻印 / 无双波 / 邪光波动阵 / 不动明王阵 / 天雷·波动剑 / 极冰·裂波剑 / 暗天波动眼 / 雷神降世·裁决
 * - 本文件纯数据：不得 import Phaser，也不得访问浏览器 API。
 */

import { SLOT_COUNT, type SkillDef, type SkillSlots } from '../../sim/combat/skills';
import type { BuffDef } from '../../sim/core/buffs';
import { defineLayer } from '../../sim/stats/block';
import type { StatLayer } from '../../sim/stats/types';
import type { CharacterBaseStats, CharacterDef } from './index';

const S = 60;
/** 独立 × k → damageFlat（1000 独立基准） */
const fx = (k: number): number => Math.round(k * 1000);

export const AS = {
  basic1: 'as_basic_1',
  basic2: 'as_basic_2',
  basic3: 'as_basic_3',
  wave: 'as_wave',
  orb: 'as_orb',
  evil: 'as_evil',
  burst: 'as_burst',
  ice: 'as_ice',
  fire: 'as_fire',
  mark: 'as_mark',
  musou: 'as_musou',
  array: 'as_array',
  fudo: 'as_fudo',
  thunder: 'as_thunder',
  ice2: 'as_ice2',
  awaken: 'as_awaken',
  awaken3: 'as_awaken3',
  // 被动
  sense: 'as_sense',
  will: 'as_will',
  mind: 'as_mind',
  mindEye: 'as_eye',
} as const;

export const ASURA_BASE_STATS: CharacterBaseStats = {
  hp: 1000,
  mp: 520,
  strength: 50,
  intellect: 75,
  vitality: 55,
  spirit: 60,
};

export interface AsuraSkillMeta {
  readonly learnLv: number;
}

export const ASURA_SKILL_META: Readonly<Record<string, AsuraSkillMeta>> = {
  [AS.wave]: { learnLv: 15 },
  [AS.orb]: { learnLv: 15 },
  [AS.mark]: { learnLv: 15 },
  [AS.evil]: { learnLv: 16 },
  [AS.burst]: { learnLv: 20 },
  [AS.ice]: { learnLv: 25 },
  [AS.fire]: { learnLv: 30 },
  [AS.musou]: { learnLv: 35 },
  [AS.array]: { learnLv: 40 },
  [AS.fudo]: { learnLv: 45 },
  [AS.awaken]: { learnLv: 50 },
  [AS.ice2]: { learnLv: 60 },
  [AS.thunder]: { learnLv: 70 },
  [AS.awaken3]: { learnLv: 70 },
};

export interface AsuraPassiveMeta {
  readonly id: string;
  readonly name: string;
  readonly learnLv: number;
  readonly maxLv: number;
  readonly effect: string;
}

export const ASURA_PASSIVES: readonly AsuraPassiveMeta[] = [
  { id: AS.sense, name: '绝对感知', learnLv: 16, maxLv: 1, effect: '以波动感知周围敌踪：免疫失明，背后回避提高' },
  { id: AS.will, name: '挫折意志', learnLv: 17, maxLv: 10, effect: '受击或施放波动技后提高智力与魔法伤害' },
  { id: AS.mind, name: '杀意波动', learnLv: 25, maxLv: 10, effect: '常驻波动气场：物理/魔法暴击率与技能攻击力提高' },
  { id: AS.mindEye, name: '心眼', learnLv: 48, maxLv: 10, effect: '暴击率与闪避提升，强化暗天波动眼与蓄力邪光斩' },
];

export const ASURA_BUFFS: readonly BuffDef[] = [
  {
    id: AS.mark,
    name: '波动刻印',
    durationTicks: 120 * S,
    maxStacks: 5,
    stackMode: 'stack',
    effects: { atkAdd: 110, critAdd: 3, damagePct: 6 },
    source: '阿修罗波动刻印（每层提高魔法/独立伤害与暴击）',
  },
  {
    id: AS.mind,
    name: '杀意波动',
    durationTicks: 0,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: { damagePct: 12, critAdd: 10 },
    source: '阿修罗常驻波动气场：物理/魔法暴击率 +10%、技能攻击力 +12%（永久）',
  },
  {
    id: AS.awaken,
    name: '暗天波动眼',
    durationTicks: 30 * S,
    maxStacks: 1,
    stackMode: 'refresh',
    effects: { damagePct: 24, speedPct: 15, critAdd: 12 },
    source: '阿修罗一觉·暗天波动眼（波动领域增伤与提速）',
  },
];

/** 阿修罗进图自动生效的被动属性层（挫折意志 + 心眼 + 绝对感知） */
export function asuraPassiveLayer(): StatLayer {
  return defineLayer({
    int: 180,
    independent: 120,
    damagePct: 8,
    mcrit: 8,
    pcrit: 8,
    hit: 5,
    evade: 10,
  });
}

export const ASURA_SKILLS: readonly SkillDef[] = [
  // —— 普攻三段 ——
  {
    id: AS.basic1,
    name: '波动斩·一式',
    type: 'melee',
    frame: { startup: 4, active: 3, recovery: 8, cancelFrom: 6, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    dash: { distance: 14, frames: 4 },
    hit: { damageFlat: fx(2.4), damageType: 'fixed', fixedScale: 'int', element: 'light', hitstopTicks: 3, hitstunTicks: 12, knockbackDistance: 12 },
    range: { reach: 56, depth: 42, z0: 0, z1: 66 },
    comboNext: AS.basic2,
    airOk: true,
    source: 'dawnbreak sword_asura 普攻一段',
  },
  {
    id: AS.basic2,
    name: '波动斩·二式',
    type: 'melee',
    frame: { startup: 4, active: 3, recovery: 9, cancelFrom: 6, cancelInto: ['attack', 'skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    dash: { distance: 14, frames: 4 },
    hit: { damageFlat: fx(2.7), damageType: 'fixed', fixedScale: 'int', element: 'light', hitstopTicks: 3, hitstunTicks: 12, knockbackDistance: 14 },
    range: { reach: 58, depth: 42, z0: 0, z1: 66 },
    comboNext: AS.basic3,
    airOk: true,
    source: 'dawnbreak sword_asura 普攻二段',
  },
  {
    id: AS.basic3,
    name: '波动斩·三式',
    type: 'melee',
    frame: { startup: 6, active: 4, recovery: 14, cancelFrom: 11, cancelInto: ['skill', 'jump'] },
    cooldownTicks: 0,
    mpCost: 0,
    hit: { damageFlat: fx(3.6), damageType: 'fixed', fixedScale: 'int', element: 'light', hitstopTicks: 5, hitstunTicks: 18, knockbackDistance: 64, launchHeight: 72 },
    range: { reach: 66, depth: 48, z0: 0, z1: 72 },
    airOk: true,
    source: 'dawnbreak sword_asura 普攻三段',
  },

  // —— 1-6 快捷栏 1（A S D F G H）——
  {
    id: AS.wave,
    name: '地裂·波动剑',
    type: 'projectile',
    frame: { startup: 6, active: 4, recovery: 12, cancelFrom: 12, cancelInto: ['skill', 'jump'] },
    cooldownTicks: 3 * S,
    mpCost: 18,
    projectile: { speed: 460, lifetimeTicks: 26, radius: 34, pierce: true },
    hit: { damageFlat: fx(9.8), damageType: 'fixed', fixedScale: 'int', element: 'light', hitstopTicks: 3, hitstunTicks: 16, knockbackDistance: 46, launchHeight: 45 },
    range: { reach: 76, depth: 48, z0: 0, z1: 72 },
    source: 'dawnbreak as_wave（快速直线贴地波动剑气）',
  },
  {
    id: AS.orb,
    name: '鬼印珠',
    type: 'projectile',
    frame: { startup: 8, active: 5, recovery: 14, cancelFrom: 14, cancelInto: ['skill', 'jump'] },
    cooldownTicks: 6 * S,
    mpCost: 26,
    projectile: { speed: 185, lifetimeTicks: 75, radius: 42, pierce: true },
    hit: { damageFlat: fx(14.5), damageType: 'fixed', fixedScale: 'int', element: 'light', hitstopTicks: 4, hitstunTicks: 20, knockbackDistance: 12 },
    range: { reach: 70, depth: 48, z0: 0, z1: 88 },
    source: 'dawnbreak as_orb（低速穿透波动灵珠）',
  },
  {
    id: AS.evil,
    name: '邪光斩',
    type: 'projectile',
    frame: { startup: 8, active: 5, recovery: 14, cancelFrom: 15, cancelInto: ['skill', 'jump'] },
    cooldownTicks: 8 * S,
    mpCost: 34,
    charge: { maxTicks: 18, damageBonusPctPerTick: 2.8 },
    projectile: { speed: 520, lifetimeTicks: 36, radius: 52, pierce: true },
    hit: { damageFlat: fx(18.6), damageType: 'fixed', fixedScale: 'int', element: 'light', hitstopTicks: 5, hitstunTicks: 22, knockbackDistance: 96, launchHeight: 54 },
    range: { reach: 90, depth: 60, z0: 0, z1: 110 },
    source: 'dawnbreak as_evil（巨大月牙波动剑气，可蓄力）',
  },
  {
    id: AS.burst,
    name: '波动爆发',
    type: 'area',
    frame: { startup: 5, active: 5, recovery: 12, cancelFrom: 12, cancelInto: ['skill', 'jump'] },
    cooldownTicks: 7 * S,
    mpCost: 24,
    superArmorTicks: 18,
    selfBuffId: AS.mark,
    area: { radius: 135, ticks: 8, hitInterval: 8, z0: 0, z1: 110 },
    hit: { damageFlat: fx(13.2), damageType: 'fixed', fixedScale: 'int', element: 'light', hitstopTicks: 4, hitstunTicks: 20, knockbackDistance: 110, launchHeight: 85, superArmorBreak: 1 },
    range: { reach: 125, depth: 90, z0: 0, z1: 100 },
    source: 'dawnbreak as_burst（周身波动冲击，叠 1 层波动刻印）',
  },
  {
    id: AS.ice,
    name: '冰刃·波动剑',
    type: 'area',
    frame: { startup: 8, active: 4, recovery: 14, cancelFrom: 14, cancelInto: ['skill', 'jump'] },
    cooldownTicks: 8 * S,
    mpCost: 38,
    area: { radius: 150, ticks: 36, hitInterval: 9, z0: 0, z1: 100 },
    hit: { damageFlat: fx(6.2), damageType: 'fixed', fixedScale: 'int', element: 'ice', hitstopTicks: 2, hitstunTicks: 16, knockbackDistance: 14 },
    range: { reach: 140, depth: 80, z0: 0, z1: 96 },
    source: 'dawnbreak as_ice（前方连续喷发冰柱波动）',
  },
  {
    id: AS.fire,
    name: '爆炎·波动剑',
    type: 'area',
    frame: { startup: 9, active: 5, recovery: 16, cancelFrom: 16, cancelInto: ['skill', 'jump'] },
    cooldownTicks: 10 * S,
    mpCost: 44,
    area: { radius: 165, ticks: 28, hitInterval: 9, z0: 0, z1: 120 },
    hit: { damageFlat: fx(8.8), damageType: 'fixed', fixedScale: 'int', element: 'fire', hitstopTicks: 4, hitstunTicks: 18, knockbackDistance: 36, launchHeight: 75 },
    range: { reach: 155, depth: 86, z0: 0, z1: 110 },
    source: 'dawnbreak as_fire（前方连续火焰爆炸波动）',
  },

  // —— 7-12 快捷栏 2（Q W E R T Y）——
  {
    id: AS.mark,
    name: '波动刻印',
    type: 'buff',
    frame: { startup: 8, active: 4, recovery: 10, cancelFrom: 12 },
    cooldownTicks: 4 * S,
    mpCost: 20,
    selfBuffId: AS.mark,
    source: 'dawnbreak as_mark（叠加波动刻印提升魔攻/暴击/技攻）',
  },
  {
    id: AS.musou,
    name: '无双波',
    type: 'area',
    frame: { startup: 8, active: 6, recovery: 16, cancelFrom: 16 },
    cooldownTicks: 15 * S,
    mpCost: 58,
    superArmorTicks: 28,
    area: { radius: 195, ticks: 24, hitInterval: 8, z0: 0, z1: 120 },
    hit: { damageFlat: fx(11.4), damageType: 'fixed', fixedScale: 'int', element: 'light', hitstopTicks: 4, hitstunTicks: 20, knockbackDistance: 28, superArmorBreak: 1 },
    range: { reach: 170, depth: 110, z0: 0, z1: 115 },
    source: 'dawnbreak as_musou（大范围聚怪波动震爆）',
  },
  {
    id: AS.array,
    name: '邪光波动阵',
    type: 'area',
    frame: { startup: 10, active: 6, recovery: 18, cancelFrom: 18 },
    cooldownTicks: 20 * S,
    mpCost: 75,
    superArmorTicks: 30,
    area: { radius: 210, ticks: 48, hitInterval: 10, z0: 0, z1: 130 },
    hit: { damageFlat: fx(8.4), damageType: 'fixed', fixedScale: 'int', element: 'light', hitstopTicks: 2, hitstunTicks: 24, knockbackDistance: 6 },
    range: { reach: 180, depth: 110, z0: 0, z1: 120 },
    source: 'dawnbreak as_array（六芒波动法阵压制并连续震击）',
  },
  {
    id: AS.fudo,
    name: '不动明王阵',
    type: 'sustained',
    frame: { startup: 12, active: 8, recovery: 20, hits: 6, hitInterval: 12, cancelFrom: 90 },
    cooldownTicks: 32 * S,
    mpCost: 110,
    superArmorTicks: 84,
    area: { radius: 220, ticks: 72, hitInterval: 12, z0: 0, z1: 140 },
    hit: { damageFlat: fx(9.6), damageType: 'fixed', fixedScale: 'int', element: 'light', hitstopTicks: 3, hitstunTicks: 22, knockbackDistance: 10, launchHeight: 50, superArmorBreak: 2 },
    range: { reach: 190, depth: 120, z0: 0, z1: 130 },
    source: 'dawnbreak as_fudo（明王大阵持续旋转爆裂）',
  },
  {
    id: AS.ice2,
    name: '极冰·裂波剑',
    type: 'area',
    frame: { startup: 10, active: 6, recovery: 18, cancelFrom: 20 },
    cooldownTicks: 26 * S,
    mpCost: 92,
    superArmorTicks: 28,
    area: { radius: 210, ticks: 40, hitInterval: 10, z0: 0, z1: 130 },
    hit: { damageFlat: fx(10.8), damageType: 'fixed', fixedScale: 'int', element: 'ice', hitstopTicks: 3, hitstunTicks: 24, knockbackDistance: 14 },
    range: { reach: 185, depth: 110, z0: 0, z1: 120 },
    source: 'dawnbreak as_ice2（寒冰大阵冻结穿刺）',
  },
  {
    id: AS.thunder,
    name: '天雷·波动剑',
    type: 'area',
    frame: { startup: 12, active: 6, recovery: 20, cancelFrom: 22 },
    cooldownTicks: 35 * S,
    mpCost: 125,
    superArmorTicks: 36,
    area: { radius: 230, ticks: 56, hitInterval: 11, z0: 0, z1: 160 },
    hit: { damageFlat: fx(11.6), damageType: 'fixed', fixedScale: 'int', element: 'light', hitstopTicks: 3, hitstunTicks: 20, knockbackDistance: 12, superArmorBreak: 2 },
    range: { reach: 205, depth: 120, z0: 0, z1: 150 },
    source: 'dawnbreak as_thunder（天降雷电波动轰击）',
  },

  // —— 13 指令槽（Z）：觉醒终结 ——
  {
    id: AS.awaken,
    name: '暗天波动眼',
    type: 'area',
    frame: { startup: 14, active: 8, recovery: 24, hits: 4, hitInterval: 14, cancelFrom: 80 },
    cooldownTicks: 50 * S,
    mpCost: 180,
    superArmorTicks: 90,
    selfBuffId: AS.awaken,
    area: { radius: 260, ticks: 72, hitInterval: 14, z0: 0, z1: 170 },
    hit: { damageFlat: fx(15.2), damageType: 'fixed', fixedScale: 'int', elements: ['light', 'dark'], hitstopTicks: 4, hitstunTicks: 24, knockbackDistance: 24, launchHeight: 72, superArmorBreak: 3 },
    range: { reach: 230, depth: 130, z0: 0, z1: 160 },
    source: 'dawnbreak as_awaken（开启波动眼领域并降下审判天雷）',
  },
];

function slotPage(...rest: readonly (string | null)[]): SkillSlots {
  if (rest.length !== SLOT_COUNT) throw new Error(`asura: 技能栏应为 ${SLOT_COUNT} 格，实际 ${rest.length}`);
  if (rest[0] !== AS.basic1) throw new Error('asura: 技能栏第 0 格必须是普通攻击');
  return rest;
}

export const ASURA_BASIC = AS.basic1;
export const ASURA_SLOTS: SkillSlots = slotPage(
  AS.basic1,
  AS.wave,
  AS.orb,
  AS.evil,
  AS.burst,
  AS.ice,
  AS.fire,
  AS.mark,
  AS.musou,
  AS.array,
  AS.fudo,
  AS.ice2,
  AS.thunder,
  AS.awaken,
);

export const ASURA_SKILL_IDS: readonly string[] = [
  ...ASURA_SKILLS.map((skill) => skill.id),
  ...ASURA_PASSIVES.map((passive) => passive.id),
];

export const ASURA: Omit<CharacterDef, 'stub'> & { readonly stub: false } = {
  id: 'asura',
  name: '阿修罗',
  title: '鬼剑士（阿修罗）',
  awakening1Name: '大暗黑天',
  awakening2Name: '天帝',
  weapons: ['短剑', '太刀', '巨剑', '钝器', '光剑'],
  armorType: '板甲',
  greybox: { body: 0x8b7cf6, dark: 0x3d3578, accent: 0xd4b46a },
  baseStats: ASURA_BASE_STATS,
  skillIds: ASURA_SKILL_IDS,
  stub: false,
  notes: '参考 dawnbreak sword_asura 技能体系补齐完整可玩技能组与 14 格技能栏。',
};
