/**
 * 流心系 · P0（S01，高）。
 *
 * | 技能 | CD | MP | 满级 | 说明 |
 * | 流心 | 1s | 10 | 姿态：流心系技能 100% 威力 | 可强制取消普攻 / 里鬼 / 三段斩 / 连突刺 / 逆转反击；直接放流心系技能威力降低（※ −20%） |
 * | 流心：刺 | 5.9−0.1×(Lv−1) → LV33 2.7s | 30 | 692% | 光 / 太刀 4 刺 ×70%；巨 / 短剑追加上斩（短剑下斩固伤）；钝器眩晕 85% 3s |
 * | 流心：跃 | 6.6−0.1×(Lv−1) → LV31 3.6s | 30 | 2192% | 跳跃斩；钝器冲击波范围 141%、冲击波 独立×19.73 |
 * | 流心：升 | 8.7−0.1×(Lv−1) → LV28 6.0s | 35 | 1856% | 对空；太 / 光剑 2 HIT；钝 / 巨 / 短剑对浮空敌 ×2.2 |
 * | 流心：狂 | 30s | 50 | 流心系攻击 +31%，暴击 +9.8% | 持续 30s |
 *
 * 姿态 / 流心：狂 / 极限境界对伤害的影响在 rules.ts；这里只放技能本体。
 * ※ 解释：「692%」为刺击每段伤害；光 / 太刀 4 刺各 70%（484.4%），巨 / 短剑 刺 + 上斩各 692%（上斩数值待确认，按刺取值）。
 */

import type { SkillDef } from '../../combat/skills';
import { LIUXIN_FAMILY_IDS, SM, perHit, sec } from './common';

const SRC = 'S01 流心系（高）';

/** 流心：刺 · 每刺 70% */
export const LX_CI_STAB_PERCENT = 692;
export const LX_CI_STAB_MULTIPLIER = 0.7;
export const LX_CI_STAB_PERCENT_LIGHT_KATANA = perHit(LX_CI_STAB_PERCENT * LX_CI_STAB_MULTIPLIER * 4, 4);

/** 流心：狂只对流心系生效的攻击 / 暴击加成（buff 表里也有一份，供 HUD 展示） */
export const SWORDMASTER_LIUXIN_FAMILY: readonly string[] = LIUXIN_FAMILY_IDS;

/** 流心（姿态） */
export const SM_LIUXIN: SkillDef = {
  id: SM.liuxin,
  name: '流心',
  type: 'buff',
  frame: { startup: 2, active: 1, recovery: 4, cancelFrom: 3, cancelInto: ['attack', 'skill', 'jump'] },
  cooldownTicks: sec(1),
  mpCost: 10,
  selfBuffId: SM.liuxinStance,
  source: `${SRC} 流心 姿态：流心系技能 100% 威力，可强制取消普攻 / 里鬼 / 三段斩（※ 帧数据 / 姿态 5s）`,
};

/** 流心：刺（太刀 / 光剑口径：4 刺 × 70%） */
export const SM_LX_CI: SkillDef = {
  id: SM.lxCi,
  name: '流心：刺',
  type: 'multi',
  frame: { startup: 5, active: 2, recovery: 10, hits: 4, hitInterval: 3, cancelFrom: 12, cancelInto: ['skill', 'jump'] },
  cooldownTicks: sec(5.9 - 0.1 * (33 - 1)),
  mpCost: 30,
  dash: { distance: 24, frames: 29 },
  selfBuffId: SM.liuxinArmor,
  hit: { damagePercent: LX_CI_STAB_PERCENT_LIGHT_KATANA, damageType: 'physical', hitstopTicks: 3, hitstunTicks: 14, knockbackDistance: 0 },
  range: { reach: 64, depth: 44, z0: 0, z1: 70 },
  source: `${SRC} 流心：刺 LV33 692%；光 / 太刀 4 刺 ×70% → 每刺 ${LX_CI_STAB_PERCENT_LIGHT_KATANA}%（※ 解释，帧数据 / 突进距离）`,
};

/** 流心：跃 */
export const SM_LX_YUE: SkillDef = {
  id: SM.lxYue,
  name: '流心：跃',
  type: 'dash',
  frame: { startup: 7, active: 3, recovery: 12, cancelFrom: 12, cancelInto: ['skill', 'jump'] },
  cooldownTicks: sec(6.6 - 0.1 * (31 - 1)),
  mpCost: 30,
  dash: { distance: 40, frames: 21 },
  selfBuffId: SM.liuxinArmor,
  hit: { damagePercent: 2192, damageType: 'physical', hitstopTicks: 6, hitstunTicks: 20, knockbackDistance: 60, knockdownTicks: 36 },
  range: { reach: 76, depth: 60, z0: 0, z1: 90 },
  source: `${SRC} 流心：跃 LV31 2192%（※ 帧数据 / 突进；钝器冲击波变体见 weapons.ts）`,
};

/** 流心：升（太刀 / 光剑 2 HIT） */
export const SM_LX_SHENG: SkillDef = {
  id: SM.lxSheng,
  name: '流心：升',
  type: 'multi',
  frame: { startup: 5, active: 3, recovery: 12, hits: 2, hitInterval: 4, cancelFrom: 12, cancelInto: ['skill', 'jump'] },
  cooldownTicks: sec(8.7 - 0.1 * (28 - 1)),
  mpCost: 35,
  selfBuffId: SM.liuxinArmor,
  hit: { damagePercent: perHit(1856, 2), damageType: 'physical', hitstopTicks: 4, hitstunTicks: 18, knockbackDistance: 10, launchHeight: 110, knockdownTicks: 40 },
  range: { reach: 60, depth: 44, z0: 0, z1: 140 },
  source: `${SRC} 流心：升 LV28 1856%，太 / 光剑 2 HIT（※ 对空浮空高度 / 帧数据；钝 / 巨 / 短剑对浮空 ×2.2 待 engine 支持）`,
};

/** 流心：狂 */
export const SM_LX_KUANG: SkillDef = {
  id: SM.lxKuang,
  name: '流心：狂',
  type: 'buff',
  frame: { startup: 6, active: 1, recovery: 10 },
  cooldownTicks: sec(30),
  mpCost: 50,
  selfBuffId: SM.lxKuang,
  source: `${SRC} 流心：狂 LV19 流心系攻击 +31% / 暴击 +9.8% / 30s（※ 原版需蓄力后生效，这里直接生效）`,
};

export const SWORDMASTER_STANCE_SKILLS: readonly SkillDef[] = [SM_LIUXIN, SM_LX_CI, SM_LX_YUE, SM_LX_SHENG, SM_LX_KUANG];
