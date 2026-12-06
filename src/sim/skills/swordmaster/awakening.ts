/**
 * 一觉与 EX 主动 · P0（S01，高）。
 *
 * | 技能 | CD | MP | 满级 | 段数 |
 * | 极·鬼剑术（暴风式）一觉 | 145s | 200 | LV8 剑阵 1173% / 剑乱舞 781% / 终结 4690% | 多段 / 范围持续；3 级全程无敌 |
 * | 破军斩龙击（60EX） | 30s | 80 | LV13 2116% / 3174% / 5290%，眩晕 4.4s Lv84 100% | 3 段突进：第 1 段眩晕、第 2 段聚怪、第 3 段浮空 |
 * | 破空拔刀斩（70EX） | 50s | 120 | LV8 7097%，剑气 独立×46.13，蓄力 +57% | 2 段 / 范围 + 投射（大拔刀） |
 *
 * 暴风式：剑阵 ※2 次 + 剑乱舞 ※8 次 + 终结 1 次 = 11 段（原版各阶段段数未公开），以跟随施放者的区域每 6 tick 结算一次；
 * 各段伤害按 SM_BAOFENG_PHASES 由 world.ts 取用（本体 hit 为均摊回退口径）。
 * 破空拔刀斩：以穿透剑气投射为唯一判定（覆盖近身）；剑气固伤 独立×46.13 写在 damageFlat（k × 1000，按引擎固伤口径）。
 */

import type { HitSpec, SkillDef } from '../../combat/skills';
import { SM, independentFlat, perHit, sec } from './common';

/** 暴风式各阶段次数（※ 设计值） */
export const BAOFENG_ZHEN_HITS = 2;
export const BAOFENG_WU_HITS = 8;
export const BAOFENG_FINISH_HITS = 1;
export const BAOFENG_TOTAL_PERCENT = 1173 * BAOFENG_ZHEN_HITS + 781 * BAOFENG_WU_HITS + 4690 * BAOFENG_FINISH_HITS;
export const BAOFENG_HITS = BAOFENG_ZHEN_HITS + BAOFENG_WU_HITS + BAOFENG_FINISH_HITS;

export const SM_BAOFENG: SkillDef = {
  id: SM.baofeng,
  name: '极·鬼剑术（暴风式）',
  type: 'area',
  frame: { startup: 8, active: 2, recovery: 70, cancelFrom: 78, cancelInto: ['jump'] },
  cooldownTicks: sec(145),
  mpCost: 200,
  area: { radius: 150, ticks: 66, hitInterval: 6, z0: 0, z1: 140, followCaster: true },
  superArmorTicks: 80,
  invulnerableTicks: 80,
  hit: { damagePercent: perHit(BAOFENG_TOTAL_PERCENT, BAOFENG_HITS), damageType: 'physical', hitstopTicks: 3, hitstunTicks: 16, knockbackDistance: 0 },
  source: 'S01 极·鬼剑术（暴风式）LV8 剑阵 1173% / 剑乱舞 781% / 终结 4690%（※2+8+1 段；3 级全程无敌；6 级暴击率 / 9 级被动觉醒数值待确认）',
};

/** 暴风式分段：剑阵 2 × 1173% → 剑乱舞 8 × 781% → 终结 4690%（浮空） */
export const SM_BAOFENG_PHASES: readonly Partial<HitSpec>[] = [
  ...Array.from({ length: BAOFENG_ZHEN_HITS }, () => ({ damagePercent: 1173 })),
  ...Array.from({ length: BAOFENG_WU_HITS }, () => ({ damagePercent: 781 })),
  { damagePercent: 4690, launchHeight: 90, knockdownTicks: 40, hitstunTicks: 20 },
];

/** 破军斩龙击：2116% / 3174% / 5290% */
export const ZHANLONG_TOTAL_PERCENT = 2116 + 3174 + 5290;
export const SM_ZHANLONG: SkillDef = {
  id: SM.zhanlong,
  name: '破军斩龙击',
  type: 'dash',
  frame: { startup: 7, active: 3, recovery: 14, hits: 3, hitInterval: 6, cancelFrom: 20, cancelInto: ['skill', 'jump'] },
  cooldownTicks: sec(30),
  mpCost: 80,
  dash: { distance: 60, frames: 39 },
  superArmorTicks: 40,
  hit: {
    damagePercent: perHit(ZHANLONG_TOTAL_PERCENT, 3),
    damageType: 'physical',
    hitstopTicks: 6,
    hitstunTicks: 20,
    knockbackDistance: 60,
    launchHeight: 120,
    knockdownTicks: 45,
    debuffId: SM.stunLong,
  },
  range: { reach: 76, depth: 50, z0: 0, z1: 110 },
  source: 'S01 破军斩龙击 LV13 2116% / 3174% / 5290%，眩晕 4.4s Lv84 100%（第 1 段眩晕、第 2 段聚怪、第 3 段浮空；聚怪待 engine 支持）',
};

/** 破军斩龙击分段：2116%（眩晕）→ 3174%（聚怪）→ 5290%（浮空） */
export const SM_ZHANLONG_PHASES: readonly Partial<HitSpec>[] = [
  { damagePercent: 2116, debuffId: SM.stunLong, launchHeight: 0, knockdownTicks: 0, hitstunTicks: 20, knockbackDistance: 40 },
  { damagePercent: 3174, debuffId: undefined, launchHeight: 0, knockdownTicks: 0, hitstunTicks: 20, knockbackDistance: 40 },
  { damagePercent: 5290, debuffId: undefined, launchHeight: 120, knockdownTicks: 45, hitstunTicks: 20, knockbackDistance: 60 },
];

/** 破空拔刀斩（大拔刀）：7097% + 剑气 独立×46.13，蓄力 +57%（40 tick × 1.425% ※） */
export const DABADAO_PERCENT = 7097;
export const DABADAO_SWORD_QI_INDEPENDENT = 46.13;
export const SM_DABADAO: SkillDef = {
  id: SM.dabadao,
  name: '破空拔刀斩',
  type: 'projectile',
  frame: { startup: 12, active: 4, recovery: 20, cancelFrom: 18, cancelInto: ['jump'] },
  cooldownTicks: sec(50),
  mpCost: 120,
  charge: { maxTicks: 40, damageBonusPctPerTick: Math.round((57 / 40) * 1000) / 1000 },
  hit: { damagePercent: DABADAO_PERCENT, damageFlat: independentFlat(DABADAO_SWORD_QI_INDEPENDENT), damageType: 'physical', hitstopTicks: 8, hitstunTicks: 20, knockbackDistance: 120 },
  projectile: { speed: 900, lifetimeTicks: 40, radius: 18, pierce: true },
  source: 'S01 破空拔刀斩 LV8 7097%，剑气 独立×46.13，蓄力 +57%（※ 蓄力 40 tick × 1.425%；剑气固伤 = 46.13 × 1000 基准，按独立 / 力量放大）',
};

export const SWORDMASTER_AWAKEN_SKILLS: readonly SkillDef[] = [SM_BAOFENG, SM_ZHANLONG, SM_DABADAO];
