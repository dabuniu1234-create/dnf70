/**
 * 里·鬼剑术（普攻连段）· P0。
 *
 * S01：LV5 攻击力 +80%（LV1 0%，每级 +20% 加算）。二觉重做：使用中可强制释放任何剑术技能；
 * 各武器形态不同（swordmaster.md §4）：
 *   太刀（基础口径）4 连二刀流，第 4 下浮空；光剑 二刀流 4 下；巨剑 第 1 刀聚怪旋风、可蓄力；
 *   短剑 剑气三连 + 固伤剑气；钝器 第 4 下硬直大减。
 * 武器变体在 weapons.ts 以 `sm_basic_N@<weapon>` 派生。
 * 每式百分比 154 / 154 / 206 / 240（2026-12-08 重构规格 §2 文档值，原 180 / 180 / 240 / 280 × 0.857），进 HitSpec 时经 scaledPercent 折算到 Boss 10_000 血口径（见 common.ts）；帧数据 ※。
 * 连段手感（※）：每式像原版「里鬼」一样向前迈 BASIC_STEP_DISTANCE，dash 帧数 = 该式全部动作帧
 * （收招结束即停，不留残余速度）；一式击退 40 是战斗核心测试（combat.test.ts 击退 40px）的口径，
 * 二 / 三式不击退、二式 reach 60，保证贴身到 BASIC_COMBO_MAX_STANDOFF 的站位四段都连得上。
 */

import type { SkillDef } from '../../combat/skills';
import { SM, scaledPercent } from './common';

const SRC = 'S01 里·鬼剑术 LV5 +80%（※ 每式 154% / 154% / 206% / 240%，按 2026-12-08 重构规格 §2 由 180 / 180 / 240 / 280 缩放；帧数据 ※）';

/** 一式击退（t3 既有口径，combat.test.ts 以它验证核心击退 40px） */
export const BASIC_1_KNOCKBACK = 40;
/** 每式前进距离（※）：原版里鬼每一刀都向前迈一小步，四式合计约一个身位 */
export const BASIC_STEP_DISTANCE = 16;
/** 四式连段保证全中的最大站位（英雄中心到木桩中心，木桩 hw 18；单测逐档验证） */
export const BASIC_COMBO_MAX_STANDOFF = 56;

/** 全动作帧数（起手 + 有效 + 收招）内匀速前进，动作结束速度自然归零 */
const step = (startup: number, active: number, recovery: number) => ({ distance: BASIC_STEP_DISTANCE, frames: startup + active + recovery });

export const SM_BASIC_1: SkillDef = {
  id: SM.basic1,
  name: '里·鬼剑术·一式',
  type: 'melee',
  frame: { startup: 4, active: 3, recovery: 8, cancelFrom: 6, cancelInto: ['attack', 'skill', 'jump'] },
  cooldownTicks: 0,
  mpCost: 0,
  dash: step(4, 3, 8),
  scaleWithAspd: true,
  hit: { damagePercent: scaledPercent(109), damageType: 'physical', hitstopTicks: 4, hitstunTicks: 14, knockbackDistance: BASIC_1_KNOCKBACK },
  range: { offset: -20, reach: 68, depth: 64, z0: 0, z1: 80 },
  comboNext: SM.basic2,
  airOk: true,
  source: `${SRC}（※ 每式前进 ${BASIC_STEP_DISTANCE}px）`,
};

export const SM_BASIC_2: SkillDef = {
  id: SM.basic2,
  name: '里·鬼剑术·二式',
  type: 'melee',
  frame: { startup: 5, active: 3, recovery: 9, cancelFrom: 7, cancelInto: ['attack', 'skill', 'jump'] },
  cooldownTicks: 0,
  mpCost: 0,
  dash: step(5, 3, 9),
  scaleWithAspd: true,
  hit: { damagePercent: scaledPercent(109), damageType: 'physical', hitstopTicks: 4, hitstunTicks: 14, knockbackDistance: 0 },
  range: { offset: -20, reach: 80, depth: 64, z0: 0, z1: 80 },
  comboNext: SM.basic3,
  airOk: true,
  source: `${SRC}（※ 每式前进 ${BASIC_STEP_DISTANCE}px）`,
};

export const SM_BASIC_3: SkillDef = {
  id: SM.basic3,
  name: '里·鬼剑术·三式',
  type: 'melee',
  frame: { startup: 7, active: 4, recovery: 14, cancelFrom: 14, cancelInto: ['attack', 'skill', 'jump'] },
  cooldownTicks: 0,
  mpCost: 0,
  dash: step(7, 4, 14),
  scaleWithAspd: true,
  hit: { damagePercent: scaledPercent(146), damageType: 'physical', hitstopTicks: 6, hitstunTicks: 20, knockbackDistance: 0 },
  range: { offset: -20, reach: 80, depth: 68, z0: 0, z1: 84 },
  comboNext: SM.basic4,
  airOk: true,
  source: `${SRC}（※ 每式前进 ${BASIC_STEP_DISTANCE}px）`,
};

/** 第 4 式（太刀：浮空；光剑不浮空、钝器硬直大减、巨剑 / 短剑无第 4 式，见 weapons.ts） */
export const SM_BASIC_4: SkillDef = {
  id: SM.basic4,
  name: '里·鬼剑术·四式',
  type: 'melee',
  frame: { startup: 8, active: 4, recovery: 18, cancelFrom: 16, cancelInto: ['skill', 'jump'] },
  cooldownTicks: 0,
  mpCost: 0,
  dash: step(8, 4, 18),
  scaleWithAspd: true,
  hit: { damagePercent: scaledPercent(170), damageType: 'physical', hitstopTicks: 6, hitstunTicks: 20, knockbackDistance: 40, launchHeight: 70, knockdownTicks: 36 },
  range: { offset: -20, reach: 80, depth: 68, z0: 0, z1: 90 },
  airOk: true,
  source: `${SRC}；太刀第 4 下浮空（※ 浮空高度）`,
};

/** 普攻链（太刀 / 光剑 4 式） */
export const SWORDMASTER_BASIC_CHAIN: readonly SkillDef[] = [SM_BASIC_1, SM_BASIC_2, SM_BASIC_3, SM_BASIC_4];

/** 普攻链总百分比（4 式） */
export const SWORDMASTER_BASIC_TOTAL_PERCENT = SWORDMASTER_BASIC_CHAIN.reduce((sum, skill) => sum + (skill.hit?.damagePercent ?? 0), 0);
