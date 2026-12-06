/**
 * 里·鬼剑术（普攻连段）· P0。
 *
 * S01：LV5 攻击力 +80%（LV1 0%，每级 +20% 加算）。二觉重做：使用中可强制释放任何剑术技能；
 * 各武器形态不同（swordmaster.md §4）：
 *   太刀（基础口径）4 连二刀流，第 4 下浮空；光剑 二刀流 4 下；巨剑 第 1 刀聚怪旋风、可蓄力；
 *   短剑 剑气三连 + 固伤剑气；钝器 第 4 下硬直大减。
 * 武器变体在 weapons.ts 以 `sm_basic_N@<weapon>` 派生。
 * 每式百分比 180 / 180 / 240 / 280（※）= 基础 100% × (1 + 80%) 的设计拆分；帧数据 ※。
 * 击退：一式 40（t3 既有口径），二 / 三式不退，保证四式连段能把目标留在攻击框内。
 */

import type { SkillDef } from '../../combat/skills';
import { SM } from './common';

const SRC = 'S01 里·鬼剑术 LV5 +80%（※ 每式 180% / 180% / 240% / 280%，帧数据 ※）';

export const SM_BASIC_1: SkillDef = {
  id: SM.basic1,
  name: '里·鬼剑术·一式',
  type: 'melee',
  frame: { startup: 4, active: 3, recovery: 8, cancelFrom: 6, cancelInto: ['attack', 'skill', 'jump'] },
  cooldownTicks: 0,
  mpCost: 0,
  hit: { damagePercent: 180, damageType: 'physical', hitstopTicks: 4, hitstunTicks: 14, knockbackDistance: 40 },
  range: { reach: 48, depth: 40, z0: 0, z1: 60 },
  comboNext: SM.basic2,
  airOk: true,
  source: SRC,
};

export const SM_BASIC_2: SkillDef = {
  id: SM.basic2,
  name: '里·鬼剑术·二式',
  type: 'melee',
  frame: { startup: 5, active: 3, recovery: 9, cancelFrom: 7, cancelInto: ['attack', 'skill', 'jump'] },
  cooldownTicks: 0,
  mpCost: 0,
  hit: { damagePercent: 180, damageType: 'physical', hitstopTicks: 4, hitstunTicks: 14, knockbackDistance: 0 },
  range: { reach: 50, depth: 40, z0: 0, z1: 60 },
  comboNext: SM.basic3,
  airOk: true,
  source: SRC,
};

export const SM_BASIC_3: SkillDef = {
  id: SM.basic3,
  name: '里·鬼剑术·三式',
  type: 'melee',
  frame: { startup: 7, active: 4, recovery: 14, cancelFrom: 14, cancelInto: ['attack', 'skill', 'jump'] },
  cooldownTicks: 0,
  mpCost: 0,
  hit: { damagePercent: 240, damageType: 'physical', hitstopTicks: 6, hitstunTicks: 20, knockbackDistance: 0 },
  range: { reach: 56, depth: 44, z0: 0, z1: 64 },
  comboNext: SM.basic4,
  airOk: true,
  source: SRC,
};

/** 第 4 式（太刀：浮空；光剑不浮空、钝器硬直大减、巨剑 / 短剑无第 4 式，见 weapons.ts） */
export const SM_BASIC_4: SkillDef = {
  id: SM.basic4,
  name: '里·鬼剑术·四式',
  type: 'melee',
  frame: { startup: 8, active: 4, recovery: 18, cancelFrom: 16, cancelInto: ['skill', 'jump'] },
  cooldownTicks: 0,
  mpCost: 0,
  hit: { damagePercent: 280, damageType: 'physical', hitstopTicks: 6, hitstunTicks: 20, knockbackDistance: 40, launchHeight: 70, knockdownTicks: 36 },
  range: { reach: 60, depth: 44, z0: 0, z1: 72 },
  airOk: true,
  source: `${SRC}；太刀第 4 下浮空（※ 280% / 浮空高度）`,
};

/** 普攻链（太刀 / 光剑 4 式） */
export const SWORDMASTER_BASIC_CHAIN: readonly SkillDef[] = [SM_BASIC_1, SM_BASIC_2, SM_BASIC_3, SM_BASIC_4];

/** 普攻链总百分比（4 式） */
export const SWORDMASTER_BASIC_TOTAL_PERCENT = SWORDMASTER_BASIC_CHAIN.reduce((sum, skill) => sum + (skill.hit?.damagePercent ?? 0), 0);
