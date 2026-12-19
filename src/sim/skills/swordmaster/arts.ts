/**
 * 剑魂核心剑术 · P0（S01，高）。
 *
 * | 技能 | CD | MP | 满级 | 段数 |
 * | 破极兵刃 | 30s | 60 | LV20 物攻 +252，暴击 +15%，持续 120s | Buff（重构规格 §4 常驻：出生自动施加、到期自动续，不在技能页） |
 * | 破军升龙击 | 10s | 40 | 肩撞 230%×2 / 上挑 346% | 全程霸体前冲 300px（≈ 地图 1/5）+ 升龙浮空 |
 * | 拔刀斩 | 15s | 50 | 1542% | 0.5s 居合双段范围斩，可蓄力 |
 * | 猛龙断空斩 | 20s | 60 | 450% / 550% / 609%（总 1609%） | 三段手动可控方向霸体穿怪冲击（单段 480px ≈ 半屏，1s 连段窗） |
 * | 幻影剑舞 | 45s | 100 | 斩击 85%，剑气 170%~204%，钝器冲击波 915% | 光剑 24 斩 / 太刀 20 斩 / 短剑剑气 10 次 / 钝器 1 次冲击波 |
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

/** 破军升龙击：肩撞 148% ×2 + 上挑 222%（总 518% + 极限境界固伤 ≈ 占 Boss 1.10%），全程霸体前冲 200px + 升龙浮空 */
export const POJUN_SHOULDER_PERCENT = 148;
export const POJUN_UPPERCUT_PERCENT = 222;
export const POJUN_TOTAL_PERCENT = POJUN_SHOULDER_PERCENT * 2 + POJUN_UPPERCUT_PERCENT;
export const POJUN_DASH_DISTANCE = 200;
export const SM_POJUN: SkillDef = {
  id: SM.pojun,
  name: '破军升龙击',
  type: 'dash',
  frame: { startup: 3, active: 2, recovery: 12, hits: 3, hitInterval: 3, cancelFrom: 18, cancelInto: ['skill', 'jump'] },
  cooldownTicks: sec(3),
  mpCost: 40,
  dash: { distance: POJUN_DASH_DISTANCE, frames: 14 },
  superArmorTicks: 26,
  hit: {
    damagePercent: perHit(scaledPercent(POJUN_TOTAL_PERCENT), 3),
    damageType: 'physical',
    hitstopTicks: 5,
    hitstunTicks: 20,
    knockbackDistance: 56,
    launchHeight: 120,
    knockdownTicks: 40,
  },
  range: { offset: -36, reach: 150, depth: 100, z0: 0, z1: 170 },
  source: 'S01 破军升龙击 LV28 肩撞 230%×2 + 上挑 346%（全程霸体前冲 300px ≈ 地图 1/5，末段升龙浮空）',
};

/** 破军升龙击分段：肩撞 2 HIT（霸体顶推）→ 上挑 1 HIT（高浮空） */
export const SM_POJUN_PHASES: readonly Partial<HitSpec>[] = [
  { damagePercent: scaledPercent(POJUN_SHOULDER_PERCENT), launchHeight: 0, knockdownTicks: 0, hitstunTicks: 18, knockbackDistance: 56 },
  { damagePercent: scaledPercent(POJUN_SHOULDER_PERCENT), launchHeight: 0, knockdownTicks: 0, hitstunTicks: 18, knockbackDistance: 56 },
  { damagePercent: scaledPercent(POJUN_UPPERCUT_PERCENT), launchHeight: 120, knockdownTicks: 40, hitstunTicks: 20, knockbackDistance: 64 },
];

/** 拔刀斩：利落 0.5s 居合双段斩（主刀 845% + 返手追击 422% = 1267%，占 Boss 1.90%，可蓄力 +60%） */
export const BADAO_PERCENT = 1267;
export const BADAO_FIRST_PERCENT = 845;
export const BADAO_SECOND_PERCENT = 422;
export const BADAO_HITS = 2;
export const SM_BADAO: SkillDef = {
  id: SM.badao,
  name: '拔刀斩',
  type: 'melee',
  frame: { startup: 9, active: 2, recovery: 12, hits: BADAO_HITS, hitInterval: 4, cancelFrom: 18, cancelInto: ['jump'] },
  cooldownTicks: sec(7),
  mpCost: 50,
  superArmorTicks: 24,
  charge: { maxTicks: 40, damageBonusPctPerTick: 1.5 },
  hit: { damagePercent: perHit(scaledPercent(BADAO_PERCENT), BADAO_HITS), damageType: 'physical', hitstopTicks: 6, hitstunTicks: 24, knockbackDistance: 140 },
  // 与视觉圆圈（第 1 刀半径 280px / 第 2 刀半径 315px，直径 630px）1:1 对齐：以角色为中心对称覆盖 660px 宽 × 280px 全走廊纵深 × 220px 浮空高度
  range: { offset: -330, reach: 660, depth: 280, z0: 0, z1: 220 },
  source: 'S01 拔刀斩 LV26 1542%（0.5s 居合双段斩，全程霸体防打断：主斩 1028% + 返手追击 514%；重构规格 §2 由 3874% 缩放；※ 蓄力 +1.5%/tick）',
};

/** 拔刀斩分段：主斩 1028%（短硬直留人）→ 返手追击 514%（大击退重顿帧） */
export const SM_BADAO_PHASES: readonly Partial<HitSpec>[] = [
  { damagePercent: scaledPercent(BADAO_FIRST_PERCENT), hitstopTicks: 5, hitstunTicks: 20, knockbackDistance: 16 },
  { damagePercent: scaledPercent(BADAO_SECOND_PERCENT), hitstopTicks: 7, hitstunTicks: 24, knockbackDistance: 160 },
];

/**
 * 猛龙断空斩：三段式手动可控方向霸体穿怪冲击（总 1609% = 450% + 550% + 609%，与原平衡基准一致）。
 * - 单段位移 480px（≈ 1/2 屏幕），全程霸体、穿透怪物不推飞；
 * - 第 1 段起手即刻进入 9 秒冷却；第 1 / 2 段结束后开启 1 秒（60 tick）等待窗，期间再次按键可结合方向键转向发出下一段（不重置已开始的冷却）。
 */
export const MENGLONG_STAGE_PERCENTS = [230, 282, 320] as const;
export const MENGLONG_SHORTSWORD_STAGE_PERCENTS = [230, 282, 282, 310] as const;
/** 猛龙每段生成的巨型白色追踪龙卷风：宽度 +50%，移速/攻速翻倍（持续 150 tick / 每 15 tick 1 跳，共 10 跳） */
export const MENGLONG_TORNADO_TICK_PERCENT = 16;
export const MENGLONG_TORNADO_LIFETIME_TICKS = 150;
export const MENGLONG_TORNADO_HIT_INTERVAL = 15;
export const MENGLONG_TORNADO_RADIUS = 192;
export const MENGLONG_TORNADO_PULL_RADIUS = 262;
export const MENGLONG_TORNADO_SPEED = 330;
export const MENGLONG_DASH_PERCENT = 230;
export const MENGLONG_FINISH_PERCENT = 320;
export const MENGLONG_DASH_HITS = 2;
export const MENGLONG_MAX_STAGES = 3;
export const MENGLONG_SHORTSWORD_STAGES = 4;
export const MENGLONG_SHORTSWORD_DASH_HITS = 3;
export const MENGLONG_CHAIN_WINDOW_TICKS = sec(1);
export const MENGLONG_DASH_DISTANCE = 480;
export const MENGLONG_TOTAL_PERCENT = MENGLONG_STAGE_PERCENTS.reduce((a, b) => a + b, 0);
export const MENGLONG_DASH_KNOCKBACK = 0;

export const SM_MENGLONG: SkillDef = {
  id: SM.menglong,
  name: '猛龙断空斩',
  type: 'dash',
  frame: { startup: 3, active: 14, recovery: 5, hits: 1, cancelFrom: 18, cancelInto: ['skill', 'jump'] },
  cooldownTicks: sec(9),
  mpCost: 60,
  dash: { distance: MENGLONG_DASH_DISTANCE, frames: 18 },
  superArmorTicks: 24,
  hit: {
    damagePercent: scaledPercent(MENGLONG_STAGE_PERCENTS[0]),
    damageType: 'physical',
    hitstopTicks: 2,
    hitstunTicks: 18,
    knockbackDistance: MENGLONG_DASH_KNOCKBACK,
  },
  // 包裹苍蓝剑气巨龙高速穿刺，穿透沿途怪物（大幅拓宽纵深与浮空高度与龙身视觉对齐）
  range: { offset: -48, reach: 136, depth: 116, z0: 0, z1: 150 },
  source: 'S01 猛龙断空斩：三段手动可控方向霸体穿怪冲击 + 追踪大龙卷；单段 480px（半屏），释放第 1 段即进入 9s 冷却，1s 连段窗内按方向键可续放后续段',
};

/** 猛龙断空斩分段表（按第 1 / 2 / 3 段冲刺取用；末段升龙浮空） */
export const SM_MENGLONG_PHASES: readonly Partial<HitSpec>[] = [
  { damagePercent: scaledPercent(MENGLONG_STAGE_PERCENTS[0]), launchHeight: 0, knockdownTicks: 0, hitstunTicks: 18, knockbackDistance: 0 },
  { damagePercent: scaledPercent(MENGLONG_STAGE_PERCENTS[1]), launchHeight: 0, knockdownTicks: 0, hitstunTicks: 18, knockbackDistance: 0 },
  { damagePercent: scaledPercent(MENGLONG_STAGE_PERCENTS[2]), launchHeight: 85, knockdownTicks: 40, hitstunTicks: 22, knockbackDistance: 24 },
];

/** 短剑变体猛龙 4 段表（总 2145%） */
export const SM_MENGLONG_SHORTSWORD_PHASES: readonly Partial<HitSpec>[] = [
  { damagePercent: scaledPercent(MENGLONG_SHORTSWORD_STAGE_PERCENTS[0]), launchHeight: 0, knockdownTicks: 0, hitstunTicks: 18, knockbackDistance: 0 },
  { damagePercent: scaledPercent(MENGLONG_SHORTSWORD_STAGE_PERCENTS[1]), launchHeight: 0, knockdownTicks: 0, hitstunTicks: 18, knockbackDistance: 0 },
  { damagePercent: scaledPercent(MENGLONG_SHORTSWORD_STAGE_PERCENTS[2]), launchHeight: 0, knockdownTicks: 0, hitstunTicks: 18, knockbackDistance: 0 },
  { damagePercent: scaledPercent(MENGLONG_SHORTSWORD_STAGE_PERCENTS[3]), launchHeight: 85, knockdownTicks: 40, hitstunTicks: 22, knockbackDistance: 24 },
];

/** 幻影剑舞（太刀口径：20 斩 × 67% = 1340% + 极限境界影子固伤 ≈ 占 Boss 3.00%） */
export const JIANWU_SLASH_PERCENT = 67;
export const JIANWU_HITS_KATANA = 20;
/** 短剑剑气：134% × 10 = 1340% */
export const JIANWU_SHORTSWORD_QI_PERCENT = 134;
/** 钝器冲击波 */
export const JIANWU_BLUNT_SHOCKWAVE_PERCENT = 720;
export const SM_JIANWU: SkillDef = {
  id: SM.jianwu,
  name: '幻影剑舞',
  type: 'sustained',
  frame: { startup: 12, active: 2, recovery: 30, hits: JIANWU_HITS_KATANA, hitInterval: 2 },
  cooldownTicks: sec(45),
  mpCost: 100,
  superArmorTicks: 130,
  hit: { damagePercent: scaledPercent(JIANWU_SLASH_PERCENT), damageType: 'physical', hitstopTicks: 2, hitstunTicks: 14, knockbackDistance: 0 },
  // 与视觉剑芒（中心前方 64px、放射半径 165px）1:1 对齐，不漏贴脸/错身位/浮空目标
  range: { offset: -64, reach: 260, depth: 180, z0: 0, z1: 180 },
  source: 'S01/S46 幻影剑舞 LV21 斩击 85%（太刀 20 斩；重构规格 §2 由 662% 缩放，剑气 1326~1591 → 170~204、钝器冲击波 7160 → 915 见 weapons.ts；※ 帧数据）',
};

export const SWORDMASTER_ART_SKILLS: readonly SkillDef[] = [SM_POJI, SM_POJUN, SM_BADAO, SM_MENGLONG, SM_JIANWU];
