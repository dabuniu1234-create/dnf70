/**
 * 鬼剑士共通技能（剑魂口径）+ 后跳斩 · swordmaster.md §2。
 *
 * | 技能 | CD | MP | 数值 | 一期 |
 * | 上挑（文档 cb_uppercut，代码保留既有 id sm_uppercut） | 2s | 15 | ※ 207% + 浮空 | P0 |
 * | 三段斩（cb_triple，sm_triple） | 4s | 20 | ※ 3×120%，近战位移，可强制 | P0 |
 * | 后跳（cb_backstep） | 0s | 0 | 后跳，无敌 0.3s ※ | P0 |
 * | 格挡（cb_block） | 2s | 10 | ※ 格挡成功减伤 90% | P1 |
 * | 银光落刃（cb_silver） | 5s | 25 | ※ 跳斩 256% | P1 |
 * | 鬼斩（cb_ghostslash） | 6s | 20 | ※ 232% | P1 |
 * | 裂波斩（cb_wave） | 7s | 25 | 上斩 145% / 下斩 217%，波动 174% + 固伤 独立×5.4 | P1 |
 * | 刀魂之卡赞（cb_kazan） | — | — | ※ 阵内力量 / 智力 +150，20s（常驻：出生自动施加、到期自动续，不在技能页） | P1 |
 * 共通技能在代码里统一 sm_ 前缀，避免与其它角色注册表撞 id（文档 id 写在 source）。
 * 百分比 / 固伤按 2026-12-08 重构规格 §2 缩放（原 300 / 200 / 400 / 350 / 526+788+630 / 独立×19.7）。
 */

import type { FrameData } from '../../core/frame-data';
import type { SkillDef } from '../../combat/skills';
import { S, SM, perHit, scaledPercent, sec } from './common';
import { KAZAN_STRENGTH } from './buffs';

/** 上挑：浮空起手（数值 ※） */
export const SM_UPPERCUT: SkillDef = {
  id: SM.uppercut,
  name: '上挑',
  type: 'melee',
  frame: { startup: 5, active: 3, recovery: 14, cancelFrom: 10, cancelInto: ['skill', 'jump'] },
  cooldownTicks: sec(2),
  mpCost: 15,
  hit: { damagePercent: scaledPercent(207), damageType: 'physical', hitstopTicks: 5, hitstunTicks: 20, knockbackDistance: 20, launchHeight: 90, knockdownTicks: 40 },
  range: { offset: -24, reach: 88, depth: 76, z0: 0, z1: 140 },
  source: 'S01 提及 上挑（文档 cb_uppercut）※ 满级 207%（重构规格 §2，原 300%）+ 浮空 / CD 2s / MP 15',
};

/** 五段斩每段击退（剑魂专属逐段可控方向跑图位移，轻擦而过不卡怪） */
export const TRIPLE_KNOCKBACK = 20;
/** 剑魂五段斩：5 段逐段斩击（支持按住连发 + 方向键实时转向 + 攻速挂钩），单段 285px × 5 = 1425px 横跨整图，CD 5s */
export const TRIPLE_HITS = 5;
export const TRIPLE_MAX_STAGES = 5;
export const TRIPLE_PERCENT_PER_HIT = 72;
export const TRIPLE_STAGE_DISTANCE = 285;
/** 单段结束后的连段等待窗（0.6s = 36 tick），窗内续按或副本按住连发可转向接下一段，超时自动进 5s CD */
export const TRIPLE_CHAIN_WINDOW_TICKS = 36;
export const TRIPLE_FRAME = { startup: 12, active: 9, recovery: 24, hits: 1, cancelFrom: 39, cancelInto: ['attack', 'skill', 'jump'] } as const satisfies FrameData;
export const TRIPLE_DASH = { distance: TRIPLE_STAGE_DISTANCE, frames: 39 } as const;

/** 五段斩（剑魂专属强化版三段斩）：每段 72%（5 段合计 360% 非主力伤害），可按住连发并随时按方向键转向，攻速挂钩，CD 5s */
export const SM_TRIPLE: SkillDef = {
  id: SM.triple,
  name: '五段斩',
  type: 'dash',
  frame: TRIPLE_FRAME,
  cooldownTicks: sec(5),
  mpCost: 20,
  dash: TRIPLE_DASH,
  scaleWithAspd: true,
  hit: { damagePercent: scaledPercent(TRIPLE_PERCENT_PER_HIT), damageType: 'physical', hitstopTicks: 2, hitstunTicks: 10, knockbackDistance: TRIPLE_KNOCKBACK },
  range: { offset: -36, reach: 136, depth: 92, z0: 0, z1: 120 },
  source: '剑魂专属五段斩（文档 cb_triple 强化）：5×72%（总 360% 非主力位移技）/ 逐段 285px×5 横跨整图 / 攻速挂钩+方向键转向+副本连发 / CD 5s / MP 20',
};

/** 后跳：全职业统一抛物线跳跃+后移（90px / 22 帧 / 滞空 23 帧，速度加快 1/4），无敌 0.3s ※；取消窗内按攻击接后跳斩 */
export const SM_BACKSTEP: SkillDef = {
  id: SM.backstep,
  name: '后跳',
  type: 'dash',
  frame: { startup: 2, active: 21, recovery: 9, cancelFrom: 4, cancelInto: ['attack', 'skill', 'jump'] },
  cooldownTicks: 0,
  mpCost: 0,
  dash: { distance: -90, frames: 22, hopTicks: 23 },
  invulnerableTicks: Math.round(0.3 * S),
  comboNext: SM.backstepSlash,
  source: '常识 后跳（文档 cb_backstep）CD 0s / MP 0（全职业统一跳跃+后移 90px / 滞空 23 帧 / 无敌 0.3s）',
};

/**
 * 后跳斩：后跳取消窗内按攻击接的斩击（基础伤害 ※ 300%，文档无数值）。
 * 二觉被动极限境界「后跳斩射剑气 独立×6.5」在 rules.ts 以固伤追加，不在这里。
 */
export const SM_BACKSTEP_SLASH: SkillDef = {
  id: SM.backstepSlash,
  name: '后跳斩',
  type: 'melee',
  frame: { startup: 4, active: 3, recovery: 10, cancelFrom: 8, cancelInto: ['skill', 'jump'] },
  cooldownTicks: 0,
  mpCost: 0,
  hit: { damagePercent: scaledPercent(300), damageType: 'physical', hitstopTicks: 4, hitstunTicks: 14, knockbackDistance: 60 },
  range: { offset: -24, reach: 118, depth: 80, z0: 0, z1: 120 },
  airOk: true,
  source: '极限境界「后跳斩」（S01）※ 斩击 300% 待确认（宽弧 90 覆盖后跳前的位置）；剑气 独立×6.5 见 world.ts',
  stub: true,
};

/** 格挡：0.5s 减伤 90%（引擎无格挡判定，简化为短窗减伤 buff） */
export const SM_BLOCK: SkillDef = {
  id: SM.block,
  name: '格挡',
  type: 'buff',
  frame: { startup: 1, active: 1, recovery: 6 },
  cooldownTicks: sec(2),
  mpCost: 10,
  selfBuffId: SM.block,
  source: '常识 格挡（文档 cb_block）※ 格挡成功减伤 90% / CD 2s / MP 10（※ 简化为 0.5s 减伤窗）',
};

/** 银光落刃：跳斩范围攻击，空中可用 */
export const SM_SILVER: SkillDef = {
  id: SM.silver,
  name: '银光落刃',
  type: 'melee',
  frame: { startup: 8, active: 3, recovery: 12, cancelFrom: 12, cancelInto: ['skill', 'jump'] },
  cooldownTicks: sec(5),
  mpCost: 25,
  hit: { damagePercent: scaledPercent(256), damageType: 'physical', hitstopTicks: 5, hitstunTicks: 18, knockbackDistance: 50 },
  range: { offset: -48, reach: 150, depth: 120, z0: 0, z1: 140 },
  airOk: true,
  source: '常识 银光落刃（文档 cb_silver）※ 满级跳斩 256%（重构规格 §2，原 400%）/ CD 5s / MP 25',
  stub: true,
};

/** 鬼斩：上挑式斩击（※ 小浮空） */
export const SM_GHOSTSLASH: SkillDef = {
  id: SM.ghostslash,
  name: '鬼斩',
  type: 'melee',
  frame: { startup: 6, active: 3, recovery: 10, cancelFrom: 10, cancelInto: ['skill', 'jump'] },
  cooldownTicks: sec(6),
  mpCost: 20,
  hit: { damagePercent: scaledPercent(232), damageType: 'physical', hitstopTicks: 5, hitstunTicks: 16, knockbackDistance: 20, launchHeight: 50, knockdownTicks: 30 },
  range: { offset: -24, reach: 100, depth: 82, z0: 0, z1: 130 },
  source: '常识 鬼斩（文档 cb_ghostslash）※ 满级 232%（重构规格 §2，原 350%）/ CD 6s / MP 20',
  stub: true,
};

/** 裂波斩三段：上斩 145% / 下斩 217% / 波动 174%（重构规格 §2，原 526 / 788 / 630）→ 均摊 */
export const WAVE_TOTAL_PERCENT = 145 + 217 + 174;
/**
 * 裂波斩固伤（重构规格 §2 写作「独立×19.7 → 独立×5.4」，系数 0.274 与百分比段 0.276 一致）。
 * 旧代码按「1970 字面值」结算（非 k × 1000 口径，见原注释「待确认」），规格 §1 的 4.35% 实测基线即含此值；
 * 为与 §1 目标 1.2% 对齐，这里沿用同一字面口径并按系数等比缩放：1970 × 0.276 ≈ 544（三段均摊，见 hit.damageFlat）。
 */
export const WAVE_FLAT_LEGACY = 1970;
/** 文档口径固伤（字面值 544，见上）；进 HitSpec 时乘 BOSS_HP_SCALE 折算到 Boss 10_000 血口径 */
export const WAVE_FLAT = 544;
export const WAVE_FLAT_SCALED = scaledPercent(WAVE_FLAT);
export const SM_WAVE: SkillDef = {
  id: SM.wave,
  name: '裂波斩',
  type: 'multi',
  frame: { startup: 6, active: 2, recovery: 10, hits: 3, hitInterval: 3, cancelFrom: 12, cancelInto: ['skill', 'jump'] },
  cooldownTicks: sec(7),
  mpCost: 25,
  hit: {
    damagePercent: perHit(scaledPercent(WAVE_TOTAL_PERCENT), 3),
    damageFlat: Math.round((WAVE_FLAT_SCALED / 3) * 10_000) / 10_000,
    damageType: 'physical',
    hitstopTicks: 4,
    hitstunTicks: 14,
    knockbackDistance: 20,
    launchHeight: 60,
    knockdownTicks: 36,
  },
  range: { offset: -24, reach: 112, depth: 88, z0: 0, z1: 140 },
  source: 'S03 裂波斩 38 级 上斩 145% / 下斩 217% / 波动 174% + 独立×5.4（重构规格 §2 由 526 / 788 / 630 + 独立×19.7 缩放；※ 三段均摊；刻印为阿修罗机制，剑魂不生成）',
};

/**
 * 刀魂之卡赞：红阵，阵内力量 / 智力 +150（简化为自身 20s buff，面板物攻 +432）。
 * 重构规格 §4：不再是技能格技能 —— 玩家出生时由 world.ts 自动施加并在到期前自动续；SkillDef 保留供注册表 / 技能窗口展示。
 */
export const SM_KAZAN: SkillDef = {
  id: SM.kazan,
  name: '刀魂之卡赞',
  type: 'buff',
  frame: { startup: 10, active: 1, recovery: 10 },
  cooldownTicks: sec(30),
  mpCost: 40,
  selfBuffId: SM.kazan,
  source: `S01 刀魂之卡赞（文档 cb_kazan）※ 阵内力量 / 智力 +${KAZAN_STRENGTH} / 20s（※ 阵内简化为自身 buff；力量 / 智力进面板见 rules.ts；重构规格 §4 常驻：出生自动施加、到期自动续，不在技能页）`,
};

export const SWORDMASTER_GUARD_SKILLS: readonly SkillDef[] = [
  SM_UPPERCUT,
  SM_TRIPLE,
  SM_BACKSTEP,
  SM_BACKSTEP_SLASH,
  SM_BLOCK,
  SM_SILVER,
  SM_GHOSTSLASH,
  SM_WAVE,
  SM_KAZAN,
];
