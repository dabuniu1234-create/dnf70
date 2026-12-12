/**
 * 剑魂核心剑术 · P0（S01，高）。
 *
 * | 技能 | CD | MP | 满级 | 段数 |
 * | 破极兵刃 | 30s | 60 | LV20 物攻 +252，暴击 +15%，持续 120s | Buff（重构规格 §4 常驻：出生自动施加、到期自动续，不在技能页） |
 * | 破军升龙击 | 10s | 40 | 肩撞 230% / 上挑 346% | 肩撞 2 HIT + 上挑 1 HIT，突进，全程霸体 |
 * | 拔刀斩 | 15s | 50 | 1542% | 1 段范围近战，可蓄力 |
 * | 猛龙断空斩 | 20s | 60 | 每段 268%，最后一击 537% | ※4 段突进 + 终结，有霸体空隙 |
 * | 幻影剑舞 | 45s | 100 | 斩击 85%，剑气 170%~204%，钝器冲击波 915% | 光剑 24 斩 / 太刀 20 斩 / 短剑剑气 10 次 / 钝器 1 次冲击波 |
 *
 * 常量为 2026-12-08 重构规格 §2 的文档值（原 1092 / 1639、3874、811 / 1622、662 / 1326~1591 / 7160 等比缩放而来），
 * 进 HitSpec 时经 scaledPercent / independentFlat 乘 BOSS_HP_SCALE 折算到 Boss 10_000 血口径（一套 = 40%，见 common.ts）。
 * 多阶段技能按段数各给一份 HitSpec（SM_*_PHASES，由 world.ts 的 applyHit 按命中序号取用）；
 * 技能本体的 hit 是「总百分比均摊」的回退口径（直接用 CombatWorld 时仍保持总伤害不变）。
 */

import type { HitSpec, SkillDef } from '../../combat/skills';
import { SM, perHit, scaledPercent, sec } from './common';

/** 破极兵刃（buff 本体在 src/data/buffs.ts：atkAdd 252 / critAdd 15 / 120s）。重构规格 §4：常驻，出生自动施加 + 自动续；SkillDef 保留供注册表 / 技能窗口展示 */
export const SM_POJI: SkillDef = {
  id: SM.poji,
  name: '破极兵刃',
  type: 'buff',
  frame: { startup: 8, active: 1, recovery: 12 },
  cooldownTicks: sec(30),
  mpCost: 60,
  selfBuffId: SM.poji,
  source: 'S01 破极兵刃 LV20 物攻 +252 / 暴击 +15% / 武器耐久消耗 +200% / 持续 120s / CD 30s / MP 60（※ 帧数据；重构规格 §4 常驻：出生自动施加、到期自动续，不在技能页）',
};

/** 破军升龙击：肩撞 230% ×2 + 上挑 346% */
export const POJUN_SHOULDER_PERCENT = 230;
export const POJUN_UPPERCUT_PERCENT = 346;
export const POJUN_TOTAL_PERCENT = POJUN_SHOULDER_PERCENT * 2 + POJUN_UPPERCUT_PERCENT;
export const SM_POJUN: SkillDef = {
  id: SM.pojun,
  name: '破军升龙击',
  type: 'dash',
  frame: { startup: 7, active: 3, recovery: 16, hits: 3, hitInterval: 7, cancelFrom: 28, cancelInto: ['skill', 'jump'] },
  cooldownTicks: sec(10),
  mpCost: 40,
  dash: { distance: 36, frames: 38 },
  superArmorTicks: 48,
  hit: {
    damagePercent: perHit(scaledPercent(POJUN_TOTAL_PERCENT), 3),
    damageType: 'physical',
    hitstopTicks: 6,
    hitstunTicks: 20,
    knockbackDistance: 36,
    launchHeight: 110,
    knockdownTicks: 40,
  },
  range: { reach: 72, depth: 48, z0: 0, z1: 110 },
  source: 'S01 破军升龙击 LV28 肩撞 230% / 上挑 346%（肩撞 2 HIT + 上挑 1 HIT；全程霸体；※ 帧数据 / 突进；重构规格 §2 由 1092 / 1639 缩放）',
};

/** 破军升龙击分段：肩撞 2 HIT（硬直）→ 上挑 1 HIT（浮空） */
export const SM_POJUN_PHASES: readonly Partial<HitSpec>[] = [
  { damagePercent: scaledPercent(POJUN_SHOULDER_PERCENT), launchHeight: 0, knockdownTicks: 0, hitstunTicks: 16, knockbackDistance: 24 },
  { damagePercent: scaledPercent(POJUN_SHOULDER_PERCENT), launchHeight: 0, knockdownTicks: 0, hitstunTicks: 16, knockbackDistance: 24 },
  { damagePercent: scaledPercent(POJUN_UPPERCUT_PERCENT), launchHeight: 110, knockdownTicks: 40, hitstunTicks: 20, knockbackDistance: 60 },
];

/** 拔刀斩：利落 0.5s 居合双段斩（主刀 1028% + 返手追击 514% = 1542%，可蓄力 +60%） */
export const BADAO_PERCENT = 1542;
export const BADAO_FIRST_PERCENT = 1028;
export const BADAO_SECOND_PERCENT = 514;
export const BADAO_HITS = 2;
export const SM_BADAO: SkillDef = {
  id: SM.badao,
  name: '拔刀斩',
  type: 'melee',
  frame: { startup: 9, active: 2, recovery: 12, hits: BADAO_HITS, hitInterval: 4, cancelFrom: 18, cancelInto: ['jump'] },
  cooldownTicks: sec(15),
  mpCost: 50,
  charge: { maxTicks: 40, damageBonusPctPerTick: 1.5 },
  hit: { damagePercent: perHit(scaledPercent(BADAO_PERCENT), BADAO_HITS), damageType: 'physical', hitstopTicks: 6, hitstunTicks: 24, knockbackDistance: 140 },
  // 360° 银白水墨环形满月刀幕：前后环绕大范围清场
  range: { offset: -110, reach: 260, depth: 150, z0: 0, z1: 95 },
  source: 'S01 拔刀斩 LV26 1542%（0.5s 居合双段斩：主斩 1028% + 返手追击 514%；重构规格 §2 由 3874% 缩放；※ 蓄力 +1.5%/tick）',
};

/** 拔刀斩分段：主斩 1028%（短硬直留人）→ 返手追击 514%（大击退重顿帧） */
export const SM_BADAO_PHASES: readonly Partial<HitSpec>[] = [
  { damagePercent: scaledPercent(BADAO_FIRST_PERCENT), hitstopTicks: 5, hitstunTicks: 20, knockbackDistance: 16 },
  { damagePercent: scaledPercent(BADAO_SECOND_PERCENT), hitstopTicks: 7, hitstunTicks: 24, knockbackDistance: 160 },
];

/** 猛龙断空斩：※4 段 × 268% + 终结 537% */
export const MENGLONG_DASH_PERCENT = 268;
export const MENGLONG_FINISH_PERCENT = 537;
export const MENGLONG_DASH_HITS = 4;
export const MENGLONG_TOTAL_PERCENT = MENGLONG_DASH_PERCENT * MENGLONG_DASH_HITS + MENGLONG_FINISH_PERCENT;
/** 短剑变体：冲刺 +2 → 6 段突进 + 终结（weapons.ts；分段表按 world.ts phaseSpecForHit 取用） */
export const MENGLONG_SHORTSWORD_DASH_HITS = MENGLONG_DASH_HITS + 2;
export const SM_MENGLONG: SkillDef = {
  id: SM.menglong,
  name: '猛龙断空斩',
  type: 'dash',
  frame: { startup: 7, active: 2, recovery: 16, hits: MENGLONG_DASH_HITS + 1, hitInterval: 9, cancelFrom: 44, cancelInto: ['skill', 'jump'] },
  cooldownTicks: sec(20),
  mpCost: 60,
  dash: { distance: 60, frames: 56 },
  superArmorTicks: 40,
  hit: {
    damagePercent: perHit(scaledPercent(MENGLONG_TOTAL_PERCENT), MENGLONG_DASH_HITS + 1),
    damageType: 'physical',
    hitstopTicks: 5,
    hitstunTicks: 18,
    knockbackDistance: 60,
    launchHeight: 70,
    knockdownTicks: 40,
  },
  // 包裹苍蓝剑气巨龙高速穿刺轨迹，配合方向键转向来回前窜
  range: { offset: -40, reach: 145, depth: 72, z0: 0, z1: 90 },
  source: 'S01 猛龙断空斩 LV23 每段 268% / 最后一击 537%（重构规格 §2 由 811 / 1622 缩放；※4 段突进 + 终结；霸体仅前 20 tick ≈ 霸体空隙；光剑感电 / 短剑冲刺 +2 见 weapons.ts）',
};

/**
 * 猛龙断空斩分段：4 段突进各 268%（硬直）→ 终结 537%（浮空）。
 * 突进段击退 ※ 30：英雄突进每段只前进约 6px，击退再大目标就会在第 5 段（短剑第 6、7 段）前脱离 reach 80 的判定框。
 * 短剑变体（7 段）由 world.ts phaseSpecForHit 取「6 × 首段 + 终结」= 268% × 6 + 537%。
 */
export const MENGLONG_DASH_KNOCKBACK = 30;
export const SM_MENGLONG_PHASES: readonly Partial<HitSpec>[] = [
  ...Array.from({ length: MENGLONG_DASH_HITS }, () => ({ damagePercent: scaledPercent(MENGLONG_DASH_PERCENT), launchHeight: 0, knockdownTicks: 0, hitstunTicks: 14, knockbackDistance: MENGLONG_DASH_KNOCKBACK })),
  { damagePercent: scaledPercent(MENGLONG_FINISH_PERCENT), launchHeight: 70, knockdownTicks: 40, hitstunTicks: 20, knockbackDistance: 60 },
];

/** 幻影剑舞（太刀口径：20 斩 × 85%） */
export const JIANWU_SLASH_PERCENT = 85;
export const JIANWU_HITS_KATANA = 20;
/** 短剑剑气：170%~204% 取中值（重构规格 §2） */
export const JIANWU_SHORTSWORD_QI_PERCENT = 187;
/** 钝器冲击波（重构规格 §2，原 7160） */
export const JIANWU_BLUNT_SHOCKWAVE_PERCENT = 915;
export const SM_JIANWU: SkillDef = {
  id: SM.jianwu,
  name: '幻影剑舞',
  type: 'sustained',
  frame: { startup: 12, active: 2, recovery: 30, hits: JIANWU_HITS_KATANA, hitInterval: 2 },
  cooldownTicks: sec(45),
  mpCost: 100,
  superArmorTicks: 130,
  hit: { damagePercent: scaledPercent(JIANWU_SLASH_PERCENT), damageType: 'physical', hitstopTicks: 2, hitstunTicks: 14, knockbackDistance: 0 },
  range: { reach: 82, depth: 56, z0: 0, z1: 84 },
  source: 'S01/S46 幻影剑舞 LV21 斩击 85%（太刀 20 斩；重构规格 §2 由 662% 缩放，剑气 1326~1591 → 170~204、钝器冲击波 7160 → 915 见 weapons.ts；※ 帧数据）',
};

export const SWORDMASTER_ART_SKILLS: readonly SkillDef[] = [SM_POJI, SM_POJUN, SM_BADAO, SM_MENGLONG, SM_JIANWU];
