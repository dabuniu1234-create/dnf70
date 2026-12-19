/**
 * 一觉与 EX 主动 · P0（S01，高）。
 *
 * | 技能 | CD | MP | 满级 | 段数 |
 * | 极·鬼剑术（暴风式）一觉 | 145s | 200 | LV8 剑阵 272% / 剑乱舞 181% / 终结 1088% | 多段 / 范围持续；3 级全程无敌 |
 * | 破军斩龙击（60EX） | 30s | 80 | LV13 410% / 616% / 1026%，眩晕 4.4s Lv84 100% | 3 段突进：第 1 段眩晕、第 2 段聚怪、第 3 段浮空 |
 * | 破空拔刀斩（70EX） | 50s | 120 | LV8 1178%，剑气 独立×7.66，蓄力 +57% | 2 段 / 范围 + 投射（大拔刀） |
 *
 * 常量为 2026-12-08 重构规格 §2 的文档值（原 1173 / 781 / 4690、2116 / 3174 / 5290、7097 + 独立×46.13 等比缩放而来），
 * 进 HitSpec 时经 scaledPercent / independentFlat 乘 BOSS_HP_SCALE 折算到 Boss 10_000 血口径（见 common.ts）。
 * 暴风式：剑阵 ※2 次 + 剑乱舞 ※8 次 + 终结 1 次 = 11 段（原版各阶段段数未公开），以跟随施放者的区域每 6 tick 结算一次；
 * 各段伤害按 SM_BAOFENG_PHASES 由 world.ts 取用（本体 hit 为均摊回退口径）。
 * 破空拔刀斩：以穿透剑气投射为唯一判定（覆盖近身）；剑气固伤 独立×7.66 写在 damageFlat（k × 1000，按引擎固伤口径）。
 */

import type { HitSpec, SkillDef } from '../../combat/skills';
import { SM, independentFlat, perHit, scaledPercent, sec } from './common';

/** 暴风式各阶段次数（※ 设计值） */
export const BAOFENG_ZHEN_HITS = 2;
export const BAOFENG_WU_HITS = 8;
export const BAOFENG_FINISH_HITS = 1;
export const BAOFENG_ZHEN_PERCENT = 248;
export const BAOFENG_WU_PERCENT = 165;
export const BAOFENG_FINISH_PERCENT = 985;
export const BAOFENG_TOTAL_PERCENT = BAOFENG_ZHEN_PERCENT * BAOFENG_ZHEN_HITS + BAOFENG_WU_PERCENT * BAOFENG_WU_HITS + BAOFENG_FINISH_PERCENT * BAOFENG_FINISH_HITS;
export const BAOFENG_HITS = BAOFENG_ZHEN_HITS + BAOFENG_WU_HITS + BAOFENG_FINISH_HITS;

export const SM_BAOFENG: SkillDef = {
  id: SM.baofeng,
  name: '极·鬼剑术（暴风式）',
  type: 'area',
  frame: { startup: 12, active: 2, recovery: 168, cancelFrom: 180, cancelInto: ['jump'] },
  cooldownTicks: sec(145),
  mpCost: 200,
  area: { radius: 260, ticks: 154, hitInterval: 14, z0: 0, z1: 220, followCaster: true },
  superArmorTicks: 190,
  invulnerableTicks: 190,
  hit: { damagePercent: perHit(scaledPercent(BAOFENG_TOTAL_PERCENT), BAOFENG_HITS), damageType: 'physical', hitstopTicks: 4, hitstunTicks: 22, knockbackDistance: 0 },
  source: 'S01 极·鬼剑术（暴风式）LV8 剑阵 272% / 剑乱舞 181% / 终结 1088%（重构规格 §2 由 1173 / 781 / 4690 缩放；※2+8+1 段；3 级全程无敌；官方 3.6s 三段节奏）',
};

/** 暴风式分段：剑阵 2 × 272% → 剑乱舞 8 × 181% → 终结 1088%（浮空） */
export const SM_BAOFENG_PHASES: readonly Partial<HitSpec>[] = [
  ...Array.from({ length: BAOFENG_ZHEN_HITS }, () => ({ damagePercent: scaledPercent(BAOFENG_ZHEN_PERCENT) })),
  ...Array.from({ length: BAOFENG_WU_HITS }, () => ({ damagePercent: scaledPercent(BAOFENG_WU_PERCENT) })),
  { damagePercent: scaledPercent(BAOFENG_FINISH_PERCENT), hitstopTicks: 10, launchHeight: 110, knockdownTicks: 45, hitstunTicks: 26 },
];

/** 破军斩龙击：去程霸体突进聚怪 293%（眩晕）→ 回程掉头折返聚怪 440% → 终点巨型重斩 734%（总 1467%，占 Boss 2.20%，CD 10s） */
export const ZHANLONG_STUN_PERCENT = 293;
export const ZHANLONG_GATHER_PERCENT = 440;
export const ZHANLONG_LAUNCH_PERCENT = 734;
export const ZHANLONG_TOTAL_PERCENT = ZHANLONG_STUN_PERCENT + ZHANLONG_GATHER_PERCENT + ZHANLONG_LAUNCH_PERCENT;
export const ZHANLONG_TURN_FRAME = 19;
export const SM_ZHANLONG: SkillDef = {
  id: SM.zhanlong,
  name: '破军斩龙击',
  type: 'dash',
  frame: { startup: 6, active: 3, recovery: 16, hits: 3, hitInterval: 13, cancelFrom: 44, cancelInto: ['skill', 'jump'] },
  cooldownTicks: sec(10),
  mpCost: 80,
  dash: { distance: 440, frames: 36 },
  superArmorTicks: 54,
  hit: {
    damagePercent: perHit(scaledPercent(ZHANLONG_TOTAL_PERCENT), 3),
    damageType: 'physical',
    hitstopTicks: 7,
    hitstunTicks: 22,
    knockbackDistance: 40,
    launchHeight: 120,
    knockdownTicks: 45,
    debuffId: SM.stunLong,
  },
  range: { offset: -40, reach: 160, depth: 110, z0: 0, z1: 170 },
  source: 'S01 破军斩龙击 LV13 410% / 616% / 1026%，眩晕 4.4s Lv84 100%（来回突进两次聚怪 + 第 3 段终点巨型斩击高浮空）',
};

/** 破军斩龙击分段：410%（眩晕）→ 616%（聚怪）→ 1026%（浮空） */
export const SM_ZHANLONG_PHASES: readonly Partial<HitSpec>[] = [
  { damagePercent: scaledPercent(ZHANLONG_STUN_PERCENT), debuffId: SM.stunLong, launchHeight: 0, knockdownTicks: 0, hitstunTicks: 20, knockbackDistance: 40 },
  { damagePercent: scaledPercent(ZHANLONG_GATHER_PERCENT), debuffId: undefined, launchHeight: 0, knockdownTicks: 0, hitstunTicks: 20, knockbackDistance: 40 },
  { damagePercent: scaledPercent(ZHANLONG_LAUNCH_PERCENT), debuffId: undefined, launchHeight: 120, knockdownTicks: 45, hitstunTicks: 20, knockbackDistance: 60 },
];

/** 破空拔刀斩（大拔刀）：端游大圆圈居合拔刀，拔刀后自然扩散全屏（1020% + 独立×6.62，占 Boss 3.00%，全程霸体，蓄力 +57%） */
export const DABADAO_PERCENT = 1020;
export const DABADAO_SWORD_QI_INDEPENDENT = 6.62;
export const SM_DABADAO: SkillDef = {
  id: SM.dabadao,
  name: '破空拔刀斩',
  type: 'area',
  frame: { startup: 15, active: 4, recovery: 24, cancelFrom: 26, cancelInto: ['jump'] },
  cooldownTicks: sec(50),
  mpCost: 120,
  superArmorTicks: 46,
  charge: { maxTicks: 40, damageBonusPctPerTick: Math.round((57 / 40) * 1000) / 1000 },
  hit: { damagePercent: scaledPercent(DABADAO_PERCENT), damageFlat: independentFlat(DABADAO_SWORD_QI_INDEPENDENT), damageType: 'physical', hitstopTicks: 5, hitstunTicks: 24, knockbackDistance: 130 },
  // 与视觉全屏大圆圈（endRx: 780, aspect: 0.42）1:1 对齐：由 160px 扩散至 780px、覆盖全走廊纵深与高空
  area: { startRadius: 160, radius: 780, depthRatio: 0.45, ticks: 32, hitInterval: 2, z0: 0, z1: 240, followCaster: false, hitOncePerTarget: true },
  source: 'S01 破空拔刀斩 LV8 1178% + 独立×7.66，全程霸体，蓄力 +57%（端游大圆圈拔刀自然扩散全屏）',
};

export const SWORDMASTER_AWAKEN_SKILLS: readonly SkillDef[] = [SM_BAOFENG, SM_ZHANLONG, SM_DABADAO];
